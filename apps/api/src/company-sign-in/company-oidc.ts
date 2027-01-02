/**
 * Settings of the company's own OpenID Connect server (docs/COMPANY_SIGN_IN.md): one connection for the whole of SampTrek,
 * set up in the Console Admin or the Master Samp Console. Each organisation's Google, Microsoft and Zoho sign-in
 * (auth/sso.service.ts) is separate and not touched here.
 */
import { Injectable } from '@nestjs/common';
import { CompanyOidc, Prisma } from '@prisma/client';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { Discovery, Http } from '../auth/oidc';
import { companyUrl } from '../auth/sampledge';
import { decryptSecret, encryptSecret } from '../auth/totp';
import { config } from '../common/config';
import { ConsoleAuthService } from '../console/console-auth';
import { isPrivateAddress } from '../integrations/integrations.service';
import { needsClientSecret, OidcButton, OidcSaveResult, OidcSettings, OidcStatus, OidcTestResult } from '../master/oidc';
import { PrismaService } from '../prisma/prisma.service';

const ID = 'company';
const RECENT = 20;
const KEYS_MS = 10 * 60_000;
export const companyRedirectUri = () => companyUrl('callback');
const production = () => process.env.NODE_ENV === 'production';

/** A reason that may be shown to the person. */
export class SignInRefused extends Error {}

@Injectable()
export class CompanyOidcService {
  /** Replaced in tests. Never follows a redirect, so an address cannot lead somewhere that was not checked. */
  http: Http = (url, init) => fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(6_000) });
  resolve: (host: string) => Promise<string[]> = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly console: ConsoleAuthService,
  ) {}

  row() {
    return this.prisma.companyOidc.findUnique({ where: { id: ID } });
  }
  secret(row: CompanyOidc) {
    return decryptSecret(row.clientSecret, config.mfaEncryptionKey);
  }

  async status(): Promise<OidcStatus> {
    const [row, recent] = await Promise.all([this.row(), this.prisma.companyOidcEvent.findMany({ orderBy: [{ at: 'desc' }, { id: 'desc' }], take: RECENT })]);
    return {
      version: `${row?.rev ?? 0}`,
      live: !!row?.enabled, enabled: !!row?.enabled, source: row ? 'saved' : 'none', locked: null,
      issuer: row?.issuer ?? null, clientId: row?.clientId ?? null, hasSecret: !!row, buttons: (row?.buttons ?? []) as unknown as OidcButton[], buttonsFromServer: false,
      newAccounts: 'off',
      newAccountChoices: [{ value: 'off', label: 'Existing accounts only', description: 'Someone without a SampTrek account is sent to the registration form of the Sampledge website. Nothing is created here.' }],
      redirectUris: [companyRedirectUri()],
      lastTest: row?.lastTestAt && row.lastTestOk !== null ? { at: row.lastTestAt.toISOString(), ok: row.lastTestOk, message: row.lastTestMessage ?? '' } : null,
      recent: recent.map((e) => ({ at: e.at.toISOString(), email: e.email, button: e.button, result: e.result as 'refused', detail: e.detail })),
    };
  }

  async save(by: AuthUser, baseVersion: string, s: OidcSettings): Promise<OidcSaveResult> {
    const conflict = async (): Promise<OidcSaveResult> => ({ outcome: 'conflict', message: 'Someone changed the sign-in settings in the meantime. Check them and save again.', status: await this.status() });
    const now = await this.status();
    if (now.version !== baseVersion) return conflict();
    const fields: Record<string, string> = {};
    if (production() && !s.issuer.startsWith('https://')) fields.issuer = 'Enter an address that starts with https://';
    if (needsClientSecret(now, s)) fields.clientSecret = now.hasSecret ? 'Enter the client secret again, because the server or client ID changed' : 'Enter the client secret';
    if (!now.newAccountChoices.some((c) => c.value === s.newAccounts)) fields.newAccounts = 'New accounts are made through the Sampledge website';
    if (Object.keys(fields).length) return { outcome: 'refused', message: 'Check the marked fields.', fields, status: now };

    const before = await this.row();
    const other = !!s.clientSecret || before?.issuer !== s.issuer || before?.clientId !== s.clientId;
    const data = {
      enabled: s.enabled, issuer: s.issuer, clientId: s.clientId, buttons: s.buttons as unknown as Prisma.InputJsonValue,
      ...(s.clientSecret ? { clientSecret: encryptSecret(s.clientSecret, config.mfaEncryptionKey) } : {}), ...(other ? { lastTestAt: null, lastTestOk: null, lastTestMessage: null } : {}),
    };
    if (before) {
      // Of two saves at once, the second finds a newer number.
      if (!(await this.prisma.companyOidc.updateMany({ where: { id: ID, rev: before.rev }, data: { ...data, rev: { increment: 1 } } })).count) return conflict();
    } else {
      try { await this.prisma.companyOidc.create({ data: { id: ID, ...data, clientSecret: data.clientSecret! } }); } catch (e) { if ((e as { code?: string }).code === 'P2002') return conflict(); throw e; }
    }
    // Anyone half-way through a sign-in with the earlier server starts again.
    if (other) await this.prisma.companyOidcStep.deleteMany({});
    const changed = (['enabled', 'issuer', 'clientId'] as const).filter((k) => (before ? before[k] : undefined) !== s[k]) as string[];
    if (JSON.stringify(now.buttons) !== JSON.stringify(s.buttons)) changed.push('buttons');
    if (s.clientSecret) changed.push('clientSecret');
    await this.record(by, 'oidc_settings', { changed });
    return { outcome: 'applied', message: 'Saved.', status: await this.status() };
  }

  /** Address and keys of the server, then a made-up code: a server that knows the client complains about the code, and otherwise about the client. */
  async test(by: AuthUser): Promise<OidcTestResult> {
    const row = await this.row();
    if (!row) return { ok: false, message: 'Nothing is set up yet. Save the settings first.', status: await this.status() };
    let ok = true;
    let message = 'The server answers and accepts the client ID and secret.';
    try {
      const d = await this.discover(row.issuer);
      if (!(await this.keys(d)).length) throw new SignInRefused('The server publishes no signing keys.');
      const { error } = await this.token(row, d, 'check', 'samptrek-connection-check-samptrek-connection-check');
      if (error !== 'invalid_grant') throw new SignInRefused('The server did not accept the client ID or the client secret.');
    } catch (e) {
      ok = false;
      message = e instanceof SignInRefused ? e.message : 'The check did not work. Try again.';
    }
    // Only while the settings are still the ones that were tested.
    await this.prisma.companyOidc.updateMany({ where: { id: ID, rev: row.rev }, data: { lastTestAt: new Date(), lastTestOk: ok, lastTestMessage: message } });
    await this.record(by, 'oidc_test', { ok });
    return { ok, message, status: await this.status() };
  }

  async note(result: OidcStatus['recent'][number]['result'], who: { email: string | null; button: string | null } | null, detail: string | null = null) {
    await this.prisma.companyOidcEvent.create({ data: { result, email: who?.email?.slice(0, 254), button: who?.button, detail: detail?.slice(0, 500) } });
    const old = await this.prisma.companyOidcEvent.findMany({ orderBy: [{ at: 'desc' }, { id: 'desc' }], skip: RECENT, take: 200, select: { id: true } });
    if (old.length) await this.prisma.companyOidcEvent.deleteMany({ where: { id: { in: old.map((e) => e.id) } } });
  }

  // ───────────── Talking to the server ─────────────

  private async fetch(url: string, init?: Parameters<Http>[1]) {
    const u = URL.canParse(url) ? new URL(url) : null;
    if (!u || (u.protocol !== 'https:' && (production() || u.protocol !== 'http:'))) throw new SignInRefused('The server uses an address that does not start with https://.');
    if (production()) {
      const host = u.hostname.replace(/^\[|\]$/g, '');
      const ips = isIP(host) ? [host] : await this.resolve(host).catch(() => [] as string[]);
      if (!ips.length) throw new SignInRefused('The server could not be found. Check its address.');
      if (ips.some(isPrivateAddress)) throw new SignInRefused('The server uses a private network address. Use a public one.');
    }
    return this.http(url, init).catch(() => { throw new SignInRefused('The server could not be reached.'); });
  }

  /** An address the browser may be sent to. */
  private sendable(url: unknown) {
    const p = typeof url === 'string' && URL.canParse(url) ? new URL(url).protocol : '';
    return p === 'https:' || (p === 'http:' && !production());
  }

  async discover(issuer: string): Promise<Discovery> {
    const r = await this.fetch(`${issuer.replace(/\/$/, '')}/.well-known/openid-configuration`);
    const d = (r.status < 400 ? await r.json().catch(() => null) : null) as Partial<Discovery> | null;
    if (!d?.authorization_endpoint || !d.token_endpoint || !d.jwks_uri) throw new SignInRefused('There is no OpenID Connect server at this address. Check the issuer address.');
    if (d.issuer !== issuer) throw new SignInRefused(`The server calls itself ${String(d.issuer).slice(0, 200)}. Enter exactly that address.`);
    if (!this.sendable(d.authorization_endpoint)) throw new SignInRefused('The server uses an address that does not start with https://.');
    return { ...(d as Discovery), end_session_endpoint: this.sendable(d.end_session_endpoint) ? d.end_session_endpoint : undefined };
  }

  async keys(d: Discovery): Promise<Record<string, unknown>[]> {
    const r = await this.fetch(d.jwks_uri);
    const body = (r.status < 400 ? await r.json().catch(() => null) : null) as { keys?: Record<string, unknown>[] } | null;
    return Array.isArray(body?.keys) ? body.keys : [];
  }

  private cached: { issuer: string; at: number; keys: Record<string, unknown>[] } | null = null;
  /** For messages anyone could send: the server is asked at most every 30 seconds, and only when the key is not known. */
  async keysFor(issuer: string, token: string): Promise<Record<string, unknown>[]> {
    let kid: unknown;
    try { kid = (JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString()) as { kid?: unknown }).kid; } catch { return []; }
    const c = this.cached?.issuer === issuer ? this.cached : null;
    const age = c ? Date.now() - c.at : Infinity;
    if (c && (age < 30_000 || (age < KEYS_MS && c.keys.some((k) => k.kid === kid)))) return c.keys;
    const keys = await this.keys(await this.discover(issuer));
    this.cached = { issuer, at: Date.now(), keys };
    return keys;
  }

  async token(row: CompanyOidc, d: Discovery, code: string, verifier: string): Promise<{ id_token?: string; error?: string }> {
    const r = await this.fetch(d.token_endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${encodeURIComponent(row.clientId)}:${encodeURIComponent(this.secret(row))}`).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: companyRedirectUri(), code_verifier: verifier }).toString(),
    });
    return ((await r.json().catch(() => null)) ?? {}) as { id_token?: string; error?: string };
  }

  private async record(by: AuthUser, action: string, detail: object) {
    await this.audit.record({ organizationId: await this.console.ownerOrg(), actorId: by.id, action: `console.${action}`, entityType: 'CompanyOidc', entityId: ID, detail: { ...detail, byConsole: by.name } });
  }
}
