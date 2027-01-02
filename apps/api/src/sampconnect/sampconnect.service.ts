/**
 * SampConnect chat (docs/SAMPCONNECT_CHAT.md). SampConnect is the only team chat: every message, call,
 * meeting and file lives there. SampTrek is only the source of truth for who people are, and it opens
 * SampConnect already signed in inside its own pages with a one-use code.
 *
 *  - Every minute: make each organisation's SampConnect organisation (newest first, 25 a tick, back-off on
 *    failure), then compare its people and send only the ones that changed, and its plan dates.
 *  - Launch: the eight checks of the spec, in order, then a one-use code from SampConnect.
 *  - Nothing here reads, stores or returns message content.
 */
import { HttpException, HttpStatus, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { SampConnectState } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { decryptSecret, encryptSecret } from '../auth/totp';
import { STAFF } from '../auth/decorators';
import { config } from '../common/config';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { decodeConnectionCode, INCOMPLETE_CODE, ownOrigins, PersonBody, PlanBody, SampConnectClient, SampConnectError, testConnection } from './client';
import { legalView, SampConnectLegal } from './legal';
import { switches } from '../switches/switches';

const ROLE_LABEL: Record<string, string> = { ADMIN: 'Admin', PROJECT_MANAGER: 'Project manager', SALES: 'Sales', VIEWER: 'Viewer' };
const ORGS_PER_TICK = 25;
const PEOPLE_EVERY_MS = 60_000;
const BATCH = 100;
const LOG_DAYS = 90;
const LOCK_MS = 120_000;
const sealKey = () => `sampconnect:${config.integrationsEncryptionKey}`;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);
const EXTERNAL_ID = /^[A-Za-z0-9._:@-]{1,128}$/;
/** Bumped with master prompt v2.0: every organisation is sent once more, so SampConnect can put old doubles together. */
const ORG_HASH_VERSION = 2;
const FRAME_CACHE_MS = 5 * 60_000;
const LEGAL_CACHE_MS = 60_000;
/** PUT /v1/partner/me/open is sent again this often after it failed (e.g. a SampConnect not updated yet). */
const OPEN_RETRY_MS = 30 * 60_000;
/** Not proved yet. On MongoDB a field older rows never had is "unset", not null. */
const UNPROVED = { OR: [{ emailVerifiedAt: null }, { emailVerifiedAt: { isSet: false } }] };

export type ChatState = 'OFF' | 'PENDING' | 'READY' | 'FAILED';
export type AccountState = 'NONE' | 'PENDING' | 'READY' | 'FAILED';

interface Settings { client: SampConnectClient; key: string; url: string }
type Person = PersonBody & { guest: boolean };

export class SampConnectHttpError extends HttpException {
  constructor(status: HttpStatus, code: string, message: string) {
    super({ statusCode: status, code, message }, status);
  }
}

/** Has this organisation moved to SampConnect? Then the old team chat is read-only (chat/chat.ts). */
export async function teamChatMoved(prisma: PrismaService, organizationId: string): Promise<boolean> {
  const s = await prisma.sampConnectState.findUnique({ where: { organizationId }, select: { provisionStatus: true, given: true } });
  return !!s && s.given && s.provisionStatus === 'READY';
}

@Injectable()
export class SampConnectService implements OnApplicationBootstrap {
  private readonly log = new Logger(SampConnectService.name);
  /** The last time SampConnect was told our one-click open address, and whether it took it. */
  private openReported: { at: number; key: string; ok: boolean } | null = null;
  private running = false;
  private lastCleanup = 0;
  private provedBackfilled = false;
  private frame: { at: number; key: string; origin: string | null } | null = null;
  private legalCache: { at: number; url: string; legal: SampConnectLegal | null } | null = null;
  static launchLimiter = new RateLimiter(30, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Settings ─────────────

  /** The server's SampConnect connection, or null when it is not set up or switched off for everyone. */
  async settings(): Promise<Settings | null> {
    const env = (await this.integrations.resolve(null, 'sampconnect')).env;
    const url = env.SAMPCONNECT_PARTNER_URL?.trim();
    const key = env.SAMPCONNECT_PARTNER_KEY?.trim();
    if (!url || !key || (env.SAMPCONNECT_ENABLED ?? 'on').trim() === 'off') return null;
    return { client: new SampConnectClient(url), key, url };
  }

  /** When the server starts: tell SampConnect where "My applications" opens SampTrek (docs/SAMPCONNECT_OPEN.md). */
  onApplicationBootstrap() {
    if (config.sampconnectSyncEnabled) void this.reportOpenUrl().catch(() => undefined);
  }

  /** This SampTrek's own one-click open address, from its public web address (WEB_ORIGIN). Nobody types it. */
  openUrl(): string | null {
    const w = ownOrigins(config.webOrigins)[0];
    return w ? `${w}/sampconnect/open` : null;
  }

  /**
   * PUT /v1/partner/me/open with our open address. A SampConnect that does not have the route yet (404) or cannot
   * be reached is logged and asked again later by the minute job. Never throws and never touches the chat connection.
   */
  async reportOpenUrl(cfg?: Settings | null): Promise<{ ok: boolean; message: string }> {
    const c = cfg === undefined ? await this.settings() : cfg;
    const openUrl = this.openUrl();
    if (!c) return { ok: false, message: 'not connected' };
    if (!openUrl) return { ok: false, message: 'SampTrek has no web address set (WEB_ORIGIN), so one-click opening from SampConnect is off.' };
    const key = `${c.url}|${c.key.slice(-6)}|${openUrl}`;
    try {
      await c.client.putOpen(c.key, openUrl);
      this.openReported = { at: Date.now(), key, ok: true };
      return { ok: true, message: 'One-click opening from SampConnect My applications is on.' };
    } catch (e) {
      const err = e as SampConnectError;
      this.openReported = { at: Date.now(), key, ok: false };
      const message = err.missingRoute || err.status === 404
        ? 'This SampConnect does not have one-click opening yet; SampTrek will tell it again later.'
        : `SampConnect did not take the one-click open address yet (${err.message.slice(0, 160)}); SampTrek will try again later.`;
      this.log.warn(`SampConnect open address: ${message}`);
      return { ok: false, message };
    }
  }

  /** Minute job: send the open address when it was never sent, failed 30 minutes ago, or changed. */
  private async reportOpenUrlIfDue(cfg: Settings) {
    const openUrl = this.openUrl();
    const key = `${cfg.url}|${cfg.key.slice(-6)}|${openUrl}`;
    const r = this.openReported;
    if (r && r.key === key && (r.ok || Date.now() - r.at < OPEN_RETRY_MS)) return;
    await this.reportOpenUrl(cfg);
  }

  private async state(organizationId: string): Promise<SampConnectState> {
    return this.prisma.sampConnectState.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
  }

  private async writeLog(organizationId: string, area: 'CONNECTION' | 'PEOPLE', action: string, status: 'OK' | 'FAILED' | 'SKIPPED' | 'WAITING', message: string) {
    await this.prisma.sampConnectLog.create({ data: { organizationId, area, action, status, message: message.slice(0, 500) } });
  }

  private moduleKey(s: SampConnectState): string | null {
    if (!s.moduleKey) return null;
    try {
      return (JSON.parse(decryptSecret(s.moduleKey, sealKey())) as { connectApiKey: string }).connectApiKey;
    } catch {
      this.log.error(`Could not read the SampConnect module key of organisation ${s.organizationId}. Was MFA_ENCRYPTION_KEY changed?`);
      return null;
    }
  }

  /** Claim an organisation for a while so two API processes never work on it at once. */
  private async claim(organizationId: string, now = new Date()): Promise<boolean> {
    const r = await this.prisma.sampConnectState.updateMany({
      where: { organizationId, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { lockedUntil: new Date(now.getTime() + LOCK_MS) },
    });
    return r.count > 0;
  }
  private release(organizationId: string) {
    return this.prisma.sampConnectState.updateMany({ where: { organizationId }, data: { lockedUntil: null } });
  }

  // ───────────── Organisations ─────────────

  /** The organisation's owner in SampConnect: its oldest active admin. */
  private async owner(organizationId: string) {
    return this.prisma.user.findFirst({ where: { organizationId, role: 'ADMIN', active: true }, orderBy: { createdAt: 'asc' }, select: { id: true, email: true, name: true, emailVerifiedAt: true } });
  }

  /**
   * Create or update the organisation in SampConnect. `force` ignores the back-off and the hash (launch and Retry).
   * Never throws: failures are saved on the state and in the log.
   */
  async provisionOrg(organizationId: string, opts: { force?: boolean; settings?: Settings | null } = {}, now = new Date()): Promise<SampConnectState> {
    const cfg = opts.settings === undefined ? await this.settings() : opts.settings;
    let s = await this.state(organizationId);
    if (!cfg) return s;
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, status: true } });
    if (!org || org.status === 'PENDING') return s;
    // Never made and not given: nothing to do.
    if (!s.given && s.provisionStatus !== 'READY') return s;
    if (!opts.force && s.provisionStatus === 'FAILED' && (!s.provisionNextAt || s.provisionNextAt > now)) return s;

    const owner = await this.owner(organizationId);
    if (!owner) {
      const msg = 'The organisation has no owner yet: it needs an active admin.';
      s = await this.fail(s, msg, now, false);
      await this.writeLog(organizationId, 'CONNECTION', 'organization', 'FAILED', msg);
      return s;
    }
    const status: 'active' | 'suspended' = org.status === 'SUSPENDED' || !s.given ? 'suspended' : 'active';
    // emailProved (v2, section 5.2) is what lets SampConnect use the company's existing organisation and accounts.
    const body = { name: org.name, owner: { externalUserId: owner.id, email: owner.email, name: owner.name, emailProved: !!owner.emailVerifiedAt }, status };
    const needKey = !s.moduleKey;
    const h = hash({ v: ORG_HASH_VERSION, ...body });
    if (!opts.force && s.provisionStatus === 'READY' && s.provisionHash === h && !needKey) return s;
    try {
      let a = await cfg.client.putOrg(cfg.key, organizationId, { ...body, issueModuleKey: needKey && s.provisionStatus === 'READY' });
      // The organisation already existed there (made earlier, joined or put together) and we hold no module key:
      // ask for a new one at once, so the first click works. A key we already hold is kept.
      if (!a.moduleKey && needKey) a = await cfg.client.putOrg(cfg.key, organizationId, { ...body, issueModuleKey: true });
      const sealed = a.moduleKey ? encryptSecret(JSON.stringify(a.moduleKey), sealKey()) : s.moduleKey;
      s = await this.prisma.sampConnectState.update({
        where: { id: s.id },
        data: {
          provisionStatus: 'READY', connectTenantId: a.tenantId ?? s.connectTenantId, moduleKey: sealed, provisionHash: h,
          provisionedAt: s.provisionedAt ?? now, provisionError: null, provisionAttempts: 0, provisionNextAt: null,
        },
      });
      const what = a.created ? 'SampConnect organisation made' : status === 'suspended' ? 'SampConnect organisation suspended' : 'SampConnect organisation brought up to date';
      await this.writeLog(organizationId, 'CONNECTION', 'organization', 'OK', `${what}.${sealed ? '' : ' SampConnect did not hand over a module key: press Retry.'}`);
      await this.sendPlan(organizationId, cfg, true);
    } catch (e) {
      const err = e as SampConnectError;
      const closed = err.status === 409 && (err.reason === 'archived' || err.reason === 'closed_by_sampconnect');
      // The same company may already use SampConnect through SampForce, SampBidx or SampCrew: nothing is made until a
      // Console Admin answers "Same company?" there (SampConnect docs/company-chat.md). Ask again every 2 minutes.
      const confirm = err.status === 409 && err.reason === 'company_confirmation';
      const msg = closed
        ? `SampConnect Console closed this organisation (${err.reason}). Only SampConnect can reopen it.`
        : confirm
          ? 'Waiting for the SampConnect Console: Partner links → Same company? (this company may already use SampConnect through another Samp app).'
          : err.message;
      s = await this.fail(s, msg, now, !closed, confirm ? 2 : undefined);
      await this.writeLog(organizationId, 'CONNECTION', 'organization', confirm ? 'WAITING' : 'FAILED', msg);
    }
    return s;
  }

  private async fail(s: SampConnectState, message: string, now: Date, retry: boolean, everyMinutes?: number) {
    const attempts = s.provisionAttempts + 1;
    const minutes = everyMinutes ?? Math.min(60, 2 ** (attempts - 1));
    return this.prisma.sampConnectState.update({
      where: { id: s.id },
      data: {
        // A failed update of an organisation that already works keeps it working.
        provisionStatus: s.provisionStatus === 'READY' ? 'READY' : 'FAILED',
        provisionError: message, provisionAttempts: attempts, provisionNextAt: retry ? new Date(now.getTime() + minutes * 60_000) : null,
        lastError: message, lastErrorAt: now,
      },
    });
  }

  // ───────────── Plan ─────────────

  /** The plan name and dates SampConnect locks by (spec section 9). */
  async planFor(organizationId: string): Promise<PlanBody> {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { platformOwner: true, subscription: { include: { plan: { select: { name: true } } } } } });
    const s = org.subscription;
    if (org.platformOwner || !s) return { planName: 'SampTrek', endsAt: null };
    const end = s.status === 'TRIAL' ? (s.trialEndsAt ?? s.endsAt) : s.endsAt;
    if (!end) return { planName: s.plan.name, endsAt: null };
    if (s.status === 'EXPIRED' || s.status === 'CANCELLED') return { planName: s.plan.name, endsAt: end.toISOString(), graceEndsAt: end.toISOString() };
    // SampTrek's own grace: the automation that expires a subscription N days after its end date.
    const rules = await this.prisma.automationRule.findMany({ where: { enabled: true, trigger: 'subscription.ended' }, select: { triggerConfig: true, actions: true } });
    const days = Math.max(
      0,
      ...rules
        .filter((r) => Array.isArray(r.actions) && (r.actions as { type?: string; status?: string }[]).some((a) => a?.type === 'set_subscription_status' && a.status === 'EXPIRED'))
        .map((r) => Number((r.triggerConfig as { days?: number } | null)?.days ?? 0) || 0),
    );
    return { planName: s.plan.name, endsAt: end.toISOString(), ...(days > 0 ? { graceEndsAt: new Date(end.getTime() + days * 86_400_000).toISOString() } : {}) };
  }

  async sendPlan(organizationId: string, cfg: Settings, force = false) {
    const plan = await this.planFor(organizationId);
    const h = hash(plan);
    const s = await this.state(organizationId);
    if (s.provisionStatus !== 'READY' || (!force && s.planHash === h)) return;
    try {
      const a = await cfg.client.putPlan(cfg.key, organizationId, plan);
      await this.prisma.sampConnectState.update({ where: { id: s.id }, data: { planHash: h } });
      await this.writeLog(organizationId, 'CONNECTION', 'plan', 'OK', `Plan ${plan.planName} sent (${plan.endsAt ? `ends ${plan.endsAt.slice(0, 10)}` : 'no end date'}); SampConnect says ${a?.stage ?? 'ok'}.`);
    } catch (e) {
      const err = e as SampConnectError;
      if (err.missingRoute) {
        await this.prisma.sampConnectState.update({ where: { id: s.id }, data: { planHash: h } });
        await this.writeLog(organizationId, 'CONNECTION', 'plan', 'SKIPPED', 'This SampConnect has no plan expiry yet, so the plan dates were not sent.');
      } else await this.writeLog(organizationId, 'CONNECTION', 'plan', 'FAILED', `Plan dates not sent: ${err.message}`);
    }
  }

  // ───────────── People ─────────────

  /** Everyone who should have a SampConnect account in the organisation, as SampConnect wants them. */
  async desiredPeople(organizationId: string): Promise<Person[]> {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { platformOwner: true } });
    const users = await this.prisma.user.findMany({
      where: { organizationId, role: { in: STAFF } },
      select: { id: true, email: true, name: true, role: true, active: true, sampconnectOff: true, emailVerifiedAt: true },
      orderBy: { createdAt: 'asc' },
    });
    const out: Person[] = users
      .filter((u) => EXTERNAL_ID.test(u.id))
      .map((u) => ({
        externalUserId: u.id, email: u.email, name: u.name, emailProved: !!u.emailVerifiedAt, title: ROLE_LABEL[u.role] ?? u.role,
        role: u.role === 'ADMIN' ? 'admin' : 'member', status: u.active && !u.sampconnectOff ? 'active' : 'deactivated', guest: false,
      }));
    // The Super Admins join every other organisation as guests: they see only their own chats.
    if (!org.platformOwner) {
      const admins = users.filter((u) => u.role === 'ADMIN' && u.active && !u.sampconnectOff).map((u) => u.id);
      const emails = new Set(users.map((u) => u.email.toLowerCase()));
      const operators = await this.prisma.user.findMany({ where: { superAdmin: true, organization: { platformOwner: true } }, select: { id: true, email: true, name: true, active: true, emailVerifiedAt: true } });
      for (const o of operators) {
        if (emails.has(o.email.toLowerCase())) continue;
        out.push({
          externalUserId: `operator:${o.id}`, email: o.email, name: `${o.name} (SampTrek Console)`.slice(0, 120), emailProved: !!o.emailVerifiedAt, title: 'SampTrek Console',
          role: 'guest', status: o.active ? 'active' : 'deactivated', dmWith: admins, guest: true,
        });
      }
    }
    return out;
  }

  /**
   * Send the people who changed (all of them, or only `only`) in batches of 100, and the ones who left as removed.
   * Returns a plain summary. Never throws.
   */
  async syncPeople(organizationId: string, cfg: Settings, only?: string[]): Promise<{ sent: number; failed: number }> {
    const s = await this.state(organizationId);
    if (s.provisionStatus !== 'READY') return { sent: 0, failed: 0 };
    const desired = (await this.desiredPeople(organizationId)).filter((p) => !only || only.includes(p.externalUserId));
    const links = new Map((await this.prisma.sampConnectLink.findMany({ where: { organizationId } })).map((l) => [l.userId, l]));
    const send: { body: PersonBody; hash: string; guest: boolean }[] = [];
    for (const p of desired) {
      const { guest, ...body } = p;
      const h = hash(body);
      const l = links.get(p.externalUserId);
      if (l && l.provisionHash === h && l.status !== 'ERROR') continue;
      // Someone switched off before they ever had an account needs none.
      if (!l && p.status === 'deactivated') continue;
      send.push({ body, hash: h, guest });
    }
    if (!only) {
      const keep = new Set(desired.map((p) => p.externalUserId));
      for (const l of links.values()) {
        if (keep.has(l.userId) || !l.connectEmail) continue;
        send.push({ body: { externalUserId: l.userId, email: l.connectEmail, name: l.displayName ?? l.connectEmail, role: l.guest ? 'guest' : 'member', status: 'removed' }, hash: 'removed', guest: l.guest });
      }
    }
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < send.length; i += BATCH) {
      const batch = send.slice(i, i + BATCH);
      try {
        const r = await cfg.client.putPeople(cfg.key, organizationId, batch.map((b) => b.body));
        const results = new Map((r?.results ?? []).map((x) => [x.externalUserId, x]));
        for (const b of batch) {
          const x = results.get(b.body.externalUserId);
          if (b.body.status === 'removed' && x && x.outcome !== 'failed') {
            await this.prisma.sampConnectLink.deleteMany({ where: { organizationId, userId: b.body.externalUserId } });
            ok++;
            continue;
          }
          const bad = !x || x.outcome === 'failed';
          if (bad) failed++;
          else ok++;
          const data = {
            connectUserId: x?.userId ?? links.get(b.body.externalUserId)?.connectUserId ?? null, connectEmail: b.body.email, displayName: b.body.name,
            status: bad ? 'ERROR' : 'LINKED', error: bad ? (x?.error ?? 'SampConnect did not answer for this person.').slice(0, 300) : null, outcome: x?.outcome ?? 'failed',
            provisionHash: bad ? null : b.hash, deactivated: b.body.status !== 'active', guest: b.guest, ...(bad ? {} : { linkedAt: links.get(b.body.externalUserId)?.linkedAt ?? new Date() }),
          };
          await this.prisma.sampConnectLink.upsert({ where: { organizationId_userId: { organizationId, userId: b.body.externalUserId } }, create: { organizationId, userId: b.body.externalUserId, ...data }, update: data });
        }
      } catch (e) {
        failed += batch.length;
        const msg = (e as Error).message;
        for (const b of batch) {
          if (b.body.status === 'removed') continue;
          await this.prisma.sampConnectLink.upsert({
            where: { organizationId_userId: { organizationId, userId: b.body.externalUserId } },
            create: { organizationId, userId: b.body.externalUserId, connectEmail: b.body.email, displayName: b.body.name, status: 'ERROR', error: msg.slice(0, 300), guest: b.guest },
            update: { status: 'ERROR', error: msg.slice(0, 300) },
          });
        }
        await this.prisma.sampConnectState.update({ where: { id: s.id }, data: { lastError: msg, lastErrorAt: new Date() } });
      }
    }
    if (send.length) {
      const msg = `${ok} account${ok === 1 ? '' : 's'} made or brought up to date${failed ? `, ${failed} failed` : ''}.`;
      await this.writeLog(organizationId, 'PEOPLE', 'accounts', failed ? 'FAILED' : 'OK', msg);
    }
    if (!only) await this.prisma.sampConnectState.update({ where: { id: s.id }, data: { peopleCheckedAt: new Date() } });
    return { sent: ok, failed };
  }

  // ───────────── The minute job ─────────────

  @Interval(60_000)
  async tick() {
    if (switches.closed) return;
    if (!config.sampconnectSyncEnabled || this.running) return;
    this.running = true;
    try {
      await this.runOnce();
    } catch (e) {
      this.log.error(`SampConnect sync failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** One pass: new and failed organisations first (newest first, 25 at most), then people of ready ones. */
  async runOnce(now = new Date()): Promise<{ provisioned: number; peopleChecked: number }> {
    if (Date.now() - this.lastCleanup > 3_600_000) {
      this.lastCleanup = Date.now();
      await this.prisma.sampConnectLog.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - LOG_DAYS * 86_400_000) } } });
    }
    const cfg = await this.settings();
    if (!cfg) return { provisioned: 0, peopleChecked: 0 };
    await this.reportOpenUrlIfDue(cfg);
    if (!this.provedBackfilled) {
      await this.backfillProved();
      this.provedBackfilled = true;
    }
    const orgs = await this.prisma.organization.findMany({ where: { status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { id: true, sampconnectState: true }, orderBy: { createdAt: 'desc' } });
    const due = orgs.filter((o) => {
      const s = o.sampconnectState;
      if (!s) return true;
      if (!s.given) return false;
      return s.provisionStatus === 'NONE' || (s.provisionStatus === 'FAILED' && !!s.provisionNextAt && s.provisionNextAt <= now);
    });
    let provisioned = 0;
    for (const o of due.slice(0, ORGS_PER_TICK)) {
      await this.state(o.id);
      if (!(await this.claim(o.id, now))) continue;
      try {
        const s = await this.provisionOrg(o.id, { settings: cfg }, now);
        if (s.provisionStatus === 'READY') {
          provisioned++;
          await this.syncPeople(o.id, cfg);
        }
      } finally {
        await this.release(o.id);
      }
    }
    const ready = orgs
      .filter((o) => o.sampconnectState?.provisionStatus === 'READY' && (!o.sampconnectState.peopleCheckedAt || now.getTime() - o.sampconnectState.peopleCheckedAt.getTime() >= PEOPLE_EVERY_MS - 5_000))
      .sort((a, b) => (a.sampconnectState!.peopleCheckedAt?.getTime() ?? 0) - (b.sampconnectState!.peopleCheckedAt?.getTime() ?? 0));
    let peopleChecked = 0;
    for (const o of ready.slice(0, 200)) {
      if (!(await this.claim(o.id, now))) continue;
      try {
        // Picks up renames, owner changes, suspension and the Console taking it away (unchanged ones skip by hash).
        await this.provisionOrg(o.id, { settings: cfg }, now);
        await this.syncPeople(o.id, cfg);
        await this.sendPlan(o.id, cfg);
        peopleChecked++;
      } finally {
        await this.release(o.id);
      }
    }
    return { provisioned, peopleChecked };
  }

  // ───────────── What a signed-in person sees ─────────────

  private async offReason(u: AuthUser): Promise<string | null> {
    if (!STAFF.includes(u.role)) return 'SampConnect is for staff only.';
    if (u.loginAsBy) return 'SampConnect does not open while you are logged in as someone else.';
    if (u.observing) return 'SampConnect does not open while you observe an organisation.';
    return null;
  }

  async status(u: AuthUser) {
    const cfg = await this.settings();
    const base = { teamChatOpen: true };
    if (!cfg) return { ...base, state: 'OFF' as ChatState, account: 'NONE' as AccountState, message: 'SampConnect is not set up on this SampTrek yet.' };
    const reason = await this.offReason(u);
    if (reason) return { ...base, state: 'OFF' as ChatState, account: 'NONE' as AccountState, message: reason };
    const [s, me, link] = await Promise.all([
      this.prisma.sampConnectState.findUnique({ where: { organizationId: u.organizationId } }),
      this.prisma.user.findUnique({ where: { id: u.id }, select: { sampconnectOff: true } }),
      this.prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId: u.organizationId, userId: u.id } } }),
    ]);
    if (s && !s.given) return { ...base, state: 'OFF' as ChatState, account: 'NONE' as AccountState, message: 'SampConnect is not part of your organisation’s access.' };
    if (me?.sampconnectOff) return { ...base, state: 'OFF' as ChatState, account: 'NONE' as AccountState, message: 'Your admin has turned SampConnect off for you.' };
    const state: ChatState = s?.provisionStatus === 'READY' ? 'READY' : s?.provisionStatus === 'FAILED' ? 'FAILED' : 'PENDING';
    const account: AccountState = !link ? (state === 'READY' ? 'PENDING' : 'NONE') : link.status === 'ERROR' ? 'FAILED' : 'READY';
    const message = state === 'FAILED' ? (s?.provisionError ?? 'SampConnect could not be set up yet.') : account === 'FAILED' ? (link?.error ?? 'Your SampConnect account could not be made.') : state === 'PENDING' ? 'SampConnect is being set up for your organisation.' : null;
    return { teamChatOpen: state !== 'READY', state, account, message };
  }

  /** The eight launch checks of the spec (section 6.4), then a one-use code. Returns only { url, origin }. */
  async launch(u: AuthUser, b: { view: 'embed' | 'tab'; conversationId?: string; withUserId?: string }) {
    if (!SampConnectService.launchLimiter.hit(u.id).ok) throw new SampConnectHttpError(HttpStatus.TOO_MANY_REQUESTS, 'SAMPCONNECT_TOO_MANY', 'Too many tries. Wait a minute and try again.');
    // 1. Not set up.
    const cfg = await this.settings();
    if (!cfg) throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_OFF', 'SampConnect is not set up on this SampTrek yet. Ask your SampTrek provider to add it.');
    const reason = await this.offReason(u);
    if (reason) throw new SampConnectHttpError(HttpStatus.FORBIDDEN, 'SAMPCONNECT_OFF_FOR_YOU', reason);
    // 2. The colleague: an active member of the same organisation with SampConnect on, and not yourself.
    if (b.withUserId) {
      const w = await this.prisma.user.findFirst({ where: { id: b.withUserId, organizationId: u.organizationId, active: true, sampconnectOff: false, role: { in: STAFF } }, select: { id: true } });
      if (!w || w.id === u.id) throw new SampConnectHttpError(HttpStatus.FORBIDDEN, 'SAMPCONNECT_PERSON_UNAVAILABLE', 'This person cannot be messaged in SampConnect.');
    }
    // 3. Not given to this organisation.
    let s = await this.state(u.organizationId);
    if (!s.given) throw new SampConnectHttpError(HttpStatus.FORBIDDEN, 'SAMPCONNECT_NOT_GIVEN', 'SampConnect is not part of your organisation’s access.');
    // 4. Off for this person.
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { sampconnectOff: true } });
    if (me?.sampconnectOff) throw new SampConnectHttpError(HttpStatus.FORBIDDEN, 'SAMPCONNECT_OFF_FOR_YOU', 'Your admin has turned SampConnect off for you.');
    // 5. Make the organisation now if it is not ready.
    if (s.provisionStatus !== 'READY' || !s.moduleKey) {
      s = await this.provisionOrg(u.organizationId, { force: true, settings: cfg });
      if (s.provisionStatus !== 'READY' || !s.moduleKey) throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_NOT_READY', s.provisionError ?? 'SampConnect is not ready for your organisation yet. Try again in a minute.');
    }
    // 6. This person (and the colleague) now, so the first click works before the minute job runs.
    await this.syncPeople(u.organizationId, cfg, [u.id, ...(b.withUserId ? [b.withUserId] : [])]);
    // 7. The account could not be made.
    const link = await this.prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId: u.organizationId, userId: u.id } } });
    if (!link || link.status === 'ERROR') throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_ACCOUNT_FAILED', link?.error ?? 'Your SampConnect account could not be made yet. Try again in a minute.');
    // 8. The one-use code.
    return this.code(u.organizationId, s, u.id, b);
  }

  private async code(organizationId: string, s: SampConnectState, externalUserId: string, b: { view: 'embed' | 'tab'; conversationId?: string; withUserId?: string }) {
    const key = this.moduleKey(s);
    const cfg = await this.settings();
    if (!key || !cfg) throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_NOT_READY', 'SampConnect is not ready for your organisation yet. The Super Admin can press Retry.');
    const body = {
      user: { externalUserId }, view: b.view,
      ...(b.view === 'embed' ? { mode: 'communication' as const } : {}),
      ...(b.conversationId ? { conversationId: b.conversationId } : b.withUserId ? { withUser: { externalUserId: b.withUserId } } : {}),
    };
    let a;
    try {
      try {
        a = await cfg.client.launch(key, body);
      } catch (e) {
        // An older SampConnect does not know `mode`: try once without it.
        if ((e as SampConnectError).status !== 400 || !('mode' in body)) throw e;
        const { mode: _mode, ...rest } = body;
        a = await cfg.client.launch(key, rest);
      }
    } catch (e) {
      await this.writeLog(organizationId, 'PEOPLE', 'launch', 'FAILED', `Could not open SampConnect: ${(e as Error).message}`);
      throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_LAUNCH_FAILED', `SampConnect did not open: ${(e as Error).message}`);
    }
    let origin: string;
    try {
      const url = new URL(a.url);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && process.env.NODE_ENV !== 'production')) throw new Error('not https');
      origin = url.origin;
    } catch {
      throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_LAUNCH_FAILED', 'SampConnect sent back an address SampTrek cannot open.');
    }
    return { url: a.url, origin };
  }

  /** On sign-out: ends the SampConnect sessions SampTrek opened for this person. Their own sign-ins stay. Never throws. */
  async signOut(userId: string, organizationId: string) {
    try {
      const cfg = await this.settings();
      const s = cfg && (await this.prisma.sampConnectState.findUnique({ where: { organizationId } }));
      if (!cfg || !s || s.provisionStatus !== 'READY') return;
      const link = await this.prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId, userId } } });
      if (!link || link.status !== 'LINKED') return;
      await cfg.client.signOut(cfg.key, organizationId, userId);
    } catch (e) {
      this.log.warn(`SampConnect sign-out for ${userId} failed: ${(e as Error).message}`);
    }
  }

  // ───────────── Admin: who has SampConnect (Settings → SampConnect) ─────────────

  async access(u: AuthUser) {
    const [users, links, s] = await Promise.all([
      this.prisma.user.findMany({ where: { organizationId: u.organizationId, role: { in: STAFF } }, select: { id: true, name: true, email: true, role: true, active: true, sampconnectOff: true }, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
      this.prisma.sampConnectLink.findMany({ where: { organizationId: u.organizationId, guest: false } }),
      this.prisma.sampConnectState.findUnique({ where: { organizationId: u.organizationId } }),
    ]);
    const byUser = new Map(links.map((l) => [l.userId, l]));
    const cfg = await this.settings();
    return {
      configured: !!cfg,
      given: s?.given ?? true,
      state: s?.provisionStatus === 'READY' ? 'READY' : s?.provisionStatus === 'FAILED' ? 'FAILED' : 'PENDING',
      message: s?.provisionStatus === 'FAILED' ? s.provisionError : null,
      people: users.map((p) => {
        const l = byUser.get(p.id);
        const account: AccountState = p.sampconnectOff || !p.active ? 'NONE' : !l ? 'PENDING' : l.status === 'ERROR' ? 'FAILED' : 'READY';
        return { id: p.id, name: p.name, email: p.email, role: p.role, active: p.active, on: !p.sampconnectOff, account, error: l?.status === 'ERROR' ? l.error : null };
      }),
    };
  }

  /** Switch SampConnect off or on for people. Off people are sent as deactivated at once; nothing is deleted. */
  async setAccess(u: AuthUser, userIds: string[], on: boolean) {
    const found = await this.prisma.user.findMany({ where: { id: { in: userIds }, organizationId: u.organizationId, role: { in: STAFF } }, select: { id: true, name: true } });
    if (!found.length) throw new SampConnectHttpError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'No such people in your organisation.');
    await this.prisma.user.updateMany({ where: { id: { in: found.map((f) => f.id) } }, data: { sampconnectOff: !on } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: on ? 'sampconnect.access_on' : 'sampconnect.access_off', entityType: 'User', entityId: found.map((f) => f.id).join(',').slice(0, 200), detail: { people: found.map((f) => f.name) } });
    const cfg = await this.settings();
    if (cfg) {
      const ids = found.map((f) => f.id);
      // The Console guests' direct chats follow who the admins are.
      const s = await this.prisma.sampConnectState.findUnique({ where: { organizationId: u.organizationId } });
      if (s?.provisionStatus === 'READY') await this.syncPeople(u.organizationId, cfg, ids);
    }
    return this.access(u);
  }


  // ───────────── Proved emails (v2, section 5.2) ─────────────

  /**
   * Once per process: people who opened an invitation or reset link, or signed in with single sign-on for their own
   * address, before SampTrek kept emailVerifiedAt. Their email is proved too.
   */
  async backfillProved() {
    const tokens = await this.prisma.passwordToken.findMany({ where: { usedAt: { not: null }, user: { is: UNPROVED } }, select: { userId: true, usedAt: true }, orderBy: { usedAt: 'asc' } });
    const first = new Map<string, Date>();
    for (const t of tokens) if (t.usedAt && !first.has(t.userId)) first.set(t.userId, t.usedAt);
    for (const [id, at] of first) await this.prisma.user.updateMany({ where: { id, ...UNPROVED }, data: { emailVerifiedAt: at } });
    const sso = await this.prisma.ssoIdentity.findMany({ where: { user: { is: UNPROVED } }, select: { userId: true, email: true, createdAt: true, user: { select: { email: true } } } });
    for (const i of sso) {
      if (i.email && i.email.toLowerCase() === i.user.email.toLowerCase()) await this.prisma.user.updateMany({ where: { id: i.userId, ...UNPROVED }, data: { emailVerifiedAt: i.createdAt } });
    }
  }

  // ───────────── The connection (Super Admin → SampConnect, v2 section 5.1) ─────────────

  /** One connection code (or, under Advanced, the address and the key), sealed, then tested at once. */
  async saveConnection(actor: AuthUser, b: { code?: string; url?: string; key?: string }) {
    let url: string;
    let key: string;
    if (b.code?.trim()) {
      const d = decodeConnectionCode(b.code);
      if (!d) throw new SampConnectHttpError(HttpStatus.BAD_REQUEST, 'SAMPCONNECT_CODE_INCOMPLETE', INCOMPLETE_CODE);
      ({ url, key } = d);
    } else {
      url = b.url?.trim() ?? '';
      key = b.key?.trim() ?? '';
      if (!/^https?:\/\/[^\s/]/i.test(url)) throw new SampConnectHttpError(HttpStatus.BAD_REQUEST, 'SAMPCONNECT_CODE_INCOMPLETE', 'Enter the SampConnect address, starting with https://.');
      if (!key.startsWith('pk_')) throw new SampConnectHttpError(HttpStatus.BAD_REQUEST, 'SAMPCONNECT_CODE_INCOMPLETE', 'Enter the SampTrek key from SampConnect (it starts with pk_).');
    }
    await this.integrations.storePlatform('sampconnect', { SAMPCONNECT_PARTNER_URL: url }, { SAMPCONNECT_PARTNER_KEY: key }, actor);
    this.frame = null;
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: 'sampconnect.connection_saved', entityType: 'IntegrationSetting', entityId: 'sampconnect', detail: { address: url, how: b.code?.trim() ? 'connection code' : 'address and key' } });
    return { saved: true, test: await this.testConnection(actor) };
  }

  /** GET /v1/partner/me, then PUT /v1/partner/me/origins with this SampTrek's own web addresses. */
  async testConnection(actor: AuthUser) {
    const env = (await this.integrations.resolve(null, 'sampconnect')).env;
    const r = await testConnection(env, config.webOrigins);
    // One-click opening from "My applications" (docs/SAMPCONNECT_OPEN.md): a SampConnect without it still connects.
    if (r.ok) {
      const url = env.SAMPCONNECT_PARTNER_URL?.trim();
      const key = env.SAMPCONNECT_PARTNER_KEY?.trim();
      if (url && key) r.message = `${r.message} ${(await this.reportOpenUrl({ client: new SampConnectClient(url), key, url })).message}`;
    }
    await this.integrations.recordPlatformTest('sampconnect', r.ok, r.message);
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: 'integration.tested', entityType: 'IntegrationSetting', entityId: 'sampconnect', detail: { kind: 'sampconnect', ok: r.ok } });
    this.frame = null;
    return { ok: r.ok, message: r.message };
  }

  /** SampConnect for everyone, on or off. Nothing is deleted. */
  async setEnabled(actor: AuthUser, on: boolean) {
    const env = (await this.integrations.resolve(null, 'sampconnect')).env;
    if (!env.SAMPCONNECT_PARTNER_URL?.trim()) throw new SampConnectHttpError(HttpStatus.BAD_REQUEST, 'SAMPCONNECT_OFF', 'Paste the connection code first.');
    await this.integrations.storePlatform('sampconnect', { SAMPCONNECT_ENABLED: on ? 'on' : 'off' }, null, actor);
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: on ? 'sampconnect.enabled' : 'sampconnect.disabled', entityType: 'IntegrationSetting', entityId: 'sampconnect' });
    return this.overview();
  }

  /**
   * SampConnect's web origin, for the web app's frame-src (GET /public/sampconnect-frame). From `webUrl` of
   * /v1/partner/me, kept 5 minutes. Fails closed: null when it is not set up or SampConnect cannot be asked.
   */
  async frameOrigin(now = Date.now(), fresh = false): Promise<string | null> {
    const cfg = await this.settings();
    if (!cfg) return null;
    const cacheKey = `${cfg.url}|${cfg.key.slice(-6)}`;
    if (!fresh && this.frame && this.frame.key === cacheKey && now - this.frame.at < FRAME_CACHE_MS) return this.frame.origin;
    let origin: string | null = null;
    try {
      const me = await cfg.client.me(cfg.key);
      if (me.webUrl) {
        const u = new URL(me.webUrl);
        if (u.protocol === 'https:' || (u.protocol === 'http:' && process.env.NODE_ENV !== 'production')) origin = u.origin;
      }
    } catch {
      origin = null;
    }
    this.frame = { at: now, key: cacheKey, origin };
    return origin;
  }

  /**
   * SampConnect's terms and consent words for the register and sign-in pages, kept a minute. null when
   * SampConnect is not connected or switched off (then SampTrek has nothing of it to agree to). When it
   * cannot be asked, the last words it gave stay; a server that never got any shows none.
   */
  async legal(now = Date.now()): Promise<SampConnectLegal | null> {
    const cfg = await this.settings();
    if (!cfg) return null;
    const kept = this.legalCache?.url === cfg.url ? this.legalCache : null;
    if (kept && now - kept.at < LEGAL_CACHE_MS) return kept.legal;
    let legal = kept?.legal ?? null;
    try {
      const [answer, web] = await Promise.all([cfg.client.legal(), this.frameOrigin(now)]);
      legal = legalView(answer, web ?? new URL(cfg.url).origin);
    } catch (e) {
      this.log.warn(`Could not read SampConnect's terms: ${(e as Error).message.slice(0, 200)}`);
    }
    this.legalCache = { at: now, url: cfg.url, legal };
    return legal;
  }

  /** This SampTrek's own web addresses, as sent to SampConnect. */
  ownOrigins() {
    return ownOrigins(config.webOrigins);
  }

  // ───────────── Super Admin (Super Admin → SampConnect) ─────────────

  /** Counts and errors only, never messages. */
  async overview() {
    const cfg = await this.settings();
    const env = (await this.integrations.resolve(null, 'sampconnect'));
    const [orgs, links, errors] = await Promise.all([
      this.prisma.organization.findMany({ select: { id: true, name: true, status: true, platformOwner: true, sampconnectState: true, _count: { select: { users: { where: { role: { in: STAFF } } } } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.sampConnectLink.groupBy({ by: ['organizationId', 'status', 'deactivated', 'guest'], _count: { _all: true } }),
      this.prisma.sampConnectLog.findMany({ where: { status: 'FAILED' }, orderBy: { createdAt: 'desc' }, take: 30, select: { organizationId: true, area: true, action: true, message: true, createdAt: true } }),
    ]);
    const offCounts = await this.prisma.user.groupBy({ by: ['organizationId'], where: { sampconnectOff: true, role: { in: STAFF } }, _count: { _all: true } });
    const off = new Map(offCounts.map((o) => [o.organizationId, o._count._all]));
    const count = (orgId: string, f: (l: (typeof links)[number]) => boolean) => links.filter((l) => l.organizationId === orgId && !l.guest && f(l)).reduce((n, l) => n + l._count._all, 0);
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    const rows = orgs.map((o) => {
      const s = o.sampconnectState;
      const state = o.status === 'PENDING' ? 'WAITING_APPROVAL' : !(s?.given ?? true) ? 'TAKEN_AWAY' : s?.provisionStatus === 'READY' ? 'READY' : s?.provisionStatus === 'FAILED' ? 'FAILED' : 'PENDING';
      return {
        id: o.id, name: o.name, status: o.status, platformOwner: o.platformOwner, given: s?.given ?? true, state, error: s?.provisionStatus === 'FAILED' ? s.provisionError : null,
        nextTryAt: s?.provisionNextAt ?? null, provisionedAt: s?.provisionedAt ?? null, staff: o._count.users, connectOrgId: s?.connectTenantId ?? null,
        accounts: { ready: count(o.id, (l) => l.status === 'LINKED' && !l.deactivated), failed: count(o.id, (l) => l.status === 'ERROR'), turnedOff: off.get(o.id) ?? 0 },
      };
    });
    const sum = (k: keyof (typeof rows)[number]['accounts']) => rows.reduce((n, r) => n + r.accounts[k], 0);
    return {
      configured: !!cfg,
      saved: env.source === 'app',
      enabled: (env.env.SAMPCONNECT_ENABLED ?? 'on').trim() !== 'off',
      address: env.env.SAMPCONNECT_PARTNER_URL ?? null,
      origins: this.ownOrigins(),
      lastTest: env.row ? { at: env.row.lastTestAt, ok: env.row.lastTestOk, message: env.row.lastTestMessage } : null,
      totals: {
        organizations: { ready: rows.filter((r) => r.state === 'READY').length, waiting: rows.filter((r) => r.state === 'PENDING' || r.state === 'WAITING_APPROVAL').length, failed: rows.filter((r) => r.state === 'FAILED').length, takenAway: rows.filter((r) => r.state === 'TAKEN_AWAY').length },
        accounts: { ready: sum('ready'), waiting: Math.max(0, rows.filter((r) => r.state === 'READY').reduce((n, r) => n + r.staff, 0) - sum('ready') - sum('failed') - sum('turnedOff')), failed: sum('failed'), turnedOff: sum('turnedOff') },
      },
      organizations: rows,
      errors: errors.map((e) => ({ ...e, organization: names.get(e.organizationId) ?? null })),
    };
  }

  async give(actor: AuthUser, organizationId: string, given: boolean) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true } });
    if (!org) throw new SampConnectHttpError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Organisation not found');
    await this.state(organizationId);
    await this.prisma.sampConnectState.update({ where: { organizationId }, data: { given, ...(given ? { provisionNextAt: null, provisionAttempts: 0 } : {}) } });
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: given ? 'sampconnect.given' : 'sampconnect.taken_away', entityType: 'Organization', entityId: organizationId, detail: { name: org.name } });
    // Suspend or resume it in SampConnect straight away.
    await this.provisionOrg(organizationId, { force: true });
    return this.overview();
  }

  async retry(actor: AuthUser, organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
    if (!org) throw new SampConnectHttpError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Organisation not found');
    await this.state(organizationId);
    await this.prisma.sampConnectState.update({ where: { organizationId }, data: { provisionAttempts: 0, provisionNextAt: null } });
    const cfg = await this.settings();
    if (!cfg) throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_OFF', 'Paste the SampConnect connection code in Super Admin → SampConnect first.');
    const s = await this.provisionOrg(organizationId, { force: true, settings: cfg });
    if (s.provisionStatus === 'READY') await this.syncPeople(organizationId, cfg);
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: 'sampconnect.retry', entityType: 'Organization', entityId: organizationId });
    return this.overview();
  }

  /** The Super Admin opens SampConnect in a new tab as a guest of that organisation (or as themselves in their own). */
  async consoleChat(actor: AuthUser, organizationId: string) {
    const cfg = await this.settings();
    if (!cfg) throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_OFF', 'Paste the SampConnect connection code in Super Admin → SampConnect first.');
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true, name: true, platformOwner: true } });
    if (!org) throw new SampConnectHttpError(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Organisation not found');
    let s = await this.state(organizationId);
    if (!s.given) throw new SampConnectHttpError(HttpStatus.FORBIDDEN, 'SAMPCONNECT_NOT_GIVEN', 'You took SampConnect away from this organisation. Give it back first.');
    if (s.provisionStatus !== 'READY' || !s.moduleKey) s = await this.provisionOrg(organizationId, { force: true, settings: cfg });
    if (s.provisionStatus !== 'READY') throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_NOT_READY', s.provisionError ?? 'SampConnect is not ready for this organisation yet.');
    const own = org.platformOwner && actor.organizationId === organizationId;
    const externalUserId = own ? actor.id : `operator:${actor.id}`;
    await this.syncPeople(organizationId, cfg, [externalUserId]);
    const link = await this.prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId, userId: externalUserId } } });
    if (!link || link.status === 'ERROR') throw new SampConnectHttpError(HttpStatus.SERVICE_UNAVAILABLE, 'SAMPCONNECT_ACCOUNT_FAILED', link?.error ?? 'Your guest account in this organisation could not be made yet.');
    await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: 'sampconnect.console_chat_opened', entityType: 'Organization', entityId: organizationId, detail: { name: org.name } });
    return this.code(organizationId, s, externalUserId, { view: 'tab' });
  }
}

