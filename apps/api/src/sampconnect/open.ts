/**
 * One-click opening from SampConnect's "My applications" (docs/SAMPCONNECT_OPEN.md).
 *
 *  1. SampConnect's page form-POSTs a one-time `code` to <web address>/sampconnect/open (the web server passes it
 *     here, next.config.mjs). We check the Origin, swap the code ONCE with SampConnect using the saved partner key,
 *     check the account, and keep the answer for 60 seconds behind a random single-use reference in a cookie.
 *  2. GET /api/v1/sampconnect/open/finish (on the API address, where the session cookie lives) uses the reference,
 *     sees who is already signed in, and starts the normal session, keeps it, or asks "Continue as B?".
 *
 * The account is found by SampConnect's externalOrgId + externalUserId only (the ids SampTrek sends it), never by
 * email, and never made here. The code, the reference and the key are never logged or put in an address.
 */
import { switches } from '../switches/switches';
import { Body, Controller, Get, HttpCode, Injectable, Logger, Post, Req, Res } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Organization, Prisma, User } from '@prisma/client';
import { CookieOptions, Request, Response } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { Public, STAFF } from '../auth/decorators';
import { sampledgeEnded } from '../auth/sampledge';
import { homeOf, SessionService } from '../auth/session.service';
import { config } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { OpenAnswer, SampConnectError } from './client';
import { SampConnectService } from './sampconnect.service';

/** Cookie with the 60-second reference between the POST and /finish. */
export const OPEN_COOKIE = 'samptrek_sc_open';
/** Cookie with the reference of the "Continue as B?" question (API address only). */
export const CONFIRM_COOKIE = 'samptrek_sc_confirm';
const FINISH_MS = 60_000;
const CONFIRM_MS = 5 * 60_000;
const CONFIRM_PATH = '/api/v1/sampconnect/open';

/**
 * Why a click did not sign in. The first four are the messages of the spec; the web page
 * (apps/web/app/sampconnect/open/message) shows the words for each.
 */
export type OpenReason = 'expired' | 'inactive' | 'not_found' | 'unreachable' | 'own_login' | 'busy';

type Account = User & { organization: Organization };
interface Saved { externalOrgId: string; externalUserId: string; sampconnectUserId: string | null; email: string | null; twoStep: boolean }

const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const secure = () => process.env.NODE_ENV === 'production';
const web = () => (config.webOrigins[0] ?? '').replace(/\/+$/, '');
const apiBase = () => `${config.publicBaseUrl}/api/v1`;
const EXTERNAL_ID = /^[A-Za-z0-9._:@-]{1,128}$/;

/**
 * The cookie domain that lets the reference set on the web address reach the API address. Same host: none (a
 * host-only cookie; ports do not matter). API on a sub-address of the web address (api.samptrek.example.com under
 * samptrek.example.com): the web address. Otherwise the longest shared parent of at least two labels
 * (app.example.com + api.example.com → example.com). No shared parent: none, and the web and API addresses must
 * then be the same host (one domain behind nginx).
 */
export function openCookieDomain(webHost: string, apiHost: string): string | undefined {
  const w = webHost.toLowerCase();
  const a = apiHost.toLowerCase();
  if (!w || !a || w === a) return undefined;
  if (/^[\d.]+$/.test(w) || w.includes(':')) return undefined; // an IP address: host-only
  if (a.endsWith(`.${w}`)) return w;
  const wl = w.split('.');
  const al = a.split('.');
  const shared: string[] = [];
  while (wl.length && al.length && wl[wl.length - 1] === al[al.length - 1]) {
    shared.unshift(wl.pop()!);
    al.pop();
  }
  return shared.length >= 2 ? shared.join('.') : undefined;
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
};

const noStore = (res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
};

const sameToken = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

@Injectable()
export class SampConnectOpenService {
  private readonly log = new Logger('SampConnectOpen');
  static limiter = new RateLimiter(30, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sampconnect: SampConnectService,
    private readonly session: SessionService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  private openCookie(): CookieOptions {
    const domain = openCookieDomain(hostOf(web()), hostOf(config.publicBaseUrl));
    return { httpOnly: true, secure: secure(), sameSite: 'lax', path: '/', ...(domain ? { domain } : {}) };
  }
  private confirmCookie(): CookieOptions {
    return { httpOnly: true, secure: secure(), sameSite: 'lax', path: CONFIRM_PATH };
  }

  /** To the web page with the plain message. Only the reason word goes in the address. */
  private refuse(res: Response, reason: OpenReason) {
    res.redirect(303, `${web()}/sampconnect/open/message?r=${reason}`);
  }

  /** Every success and refusal: person, company, time (createdAt) and reason. */
  private async record(action: 'sampconnect.open' | 'sampconnect.open_refused', who: Partial<Saved>, detail: Record<string, unknown>, organizationId?: string | null, actorId?: string | null) {
    try {
      let orgId = organizationId ?? null;
      if (!orgId && who.externalOrgId) orgId = (await this.prisma.organization.findUnique({ where: { id: who.externalOrgId }, select: { id: true } }).catch(() => null))?.id ?? null;
      // Unknown company: the server owner's log (Super Admin → Activity) keeps it.
      if (!orgId) orgId = (await this.prisma.organization.findFirst({ where: { platformOwner: true }, select: { id: true } }))?.id ?? null;
      if (!orgId) return this.log.warn(`SampConnect open ${action}: ${JSON.stringify(detail)}`);
      await this.audit.record({
        organizationId: orgId, actorId: actorId ?? null, action, entityType: 'User', entityId: String(who.externalUserId ?? 'unknown').slice(0, 128),
        detail: { method: 'sampconnect', externalOrgId: who.externalOrgId ?? null, externalUserId: who.externalUserId ?? null, sampconnectUserId: who.sampconnectUserId ?? null, email: who.email ?? null, ...detail } as Prisma.InputJsonValue,
      });
    } catch (e) {
      this.log.warn(`Could not write the SampConnect open audit entry: ${(e as Error).message}`);
    }
  }

  /** The account for SampConnect's answer, by the two ids only, or why it may not open. */
  async check(s: Partial<Saved>): Promise<{ user: Account } | { reason: OpenReason; why: string }> {
    const orgId = typeof s.externalOrgId === 'string' ? s.externalOrgId : '';
    const userId = typeof s.externalUserId === 'string' ? s.externalUserId : '';
    if (!EXTERNAL_ID.test(orgId) || !EXTERNAL_ID.test(userId)) return { reason: 'not_found', why: 'bad_ids' };
    // The SampTrek Console's guest accounts in SampConnect (operator:<id>) use SampTrek's own sign-in.
    if (userId.startsWith('operator:') || orgId.startsWith('operator:')) return { reason: 'own_login', why: 'operator' };
    const org = await this.prisma.organization.findUnique({ where: { id: orgId } }).catch(() => null);
    if (!org) return { reason: 'not_found', why: 'company_not_found' };
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { organization: true } }).catch(() => null);
    if (!user) return { reason: 'not_found', why: 'user_not_found' };
    if (user.organizationId !== org.id) return { reason: 'not_found', why: 'user_not_in_company' };
    if (user.superAdmin) return { reason: 'own_login', why: 'platform_operator' };
    // Only staff have SampConnect accounts (portal users are never sent to it).
    if (!STAFF.includes(user.role)) return { reason: 'own_login', why: 'not_staff' };
    if (!user.active) return { reason: 'inactive', why: 'user_inactive' };
    // The same rule as every sign-in (session.service.ts): a company waiting for approval or paused cannot sign in.
    if (!org.platformOwner && org.status !== 'ACTIVE') return { reason: 'inactive', why: `company_${org.status.toLowerCase()}` };
    return { user };
  }

  /** SampConnect's web origin (webUrl of GET /v1/partner/me). A cached miss is asked again at once. */
  private async sampconnectOrigin(): Promise<string | null> {
    return (await this.sampconnect.frameOrigin()) ?? (await this.sampconnect.frameOrigin(Date.now(), true));
  }

  // ───────────── 1. POST /sampconnect/open ─────────────

  async open(req: Request, res: Response, code: unknown) {
    noStore(res);
    if (!SampConnectOpenService.limiter.hit(req.ip ?? 'unknown').ok) {
      await this.record('sampconnect.open_refused', {}, { reason: 'busy', why: 'rate_limited' });
      return this.refuse(res, 'busy');
    }
    const cfg = await this.sampconnect.settings();
    if (!cfg) {
      await this.record('sampconnect.open_refused', {}, { reason: 'unreachable', why: 'not_connected' });
      return this.refuse(res, 'unreachable');
    }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const expected = await this.sampconnectOrigin();
    if (!expected) {
      await this.record('sampconnect.open_refused', {}, { reason: 'unreachable', why: 'sampconnect_web_address_unknown' });
      return this.refuse(res, 'unreachable');
    }
    if (!origin || origin !== expected) {
      await this.record('sampconnect.open_refused', {}, { reason: 'expired', why: origin ? 'wrong_origin' : 'missing_origin', origin: origin.slice(0, 200) || null });
      return this.refuse(res, 'expired');
    }
    if (typeof code !== 'string' || !code.trim() || code.length > 1024) {
      await this.record('sampconnect.open_refused', {}, { reason: 'expired', why: 'no_code' });
      return this.refuse(res, 'expired');
    }

    // Once, from the server, 10 seconds at most (client.ts). Never retried.
    let a: OpenAnswer;
    try {
      a = await cfg.client.openExchange(cfg.key, code.trim());
    } catch (e) {
      const err = e as SampConnectError;
      const down = err.status === 0 || err.status >= 500 || err.missingRoute;
      await this.record('sampconnect.open_refused', {}, { reason: down ? 'unreachable' : 'expired', why: down ? (err.missingRoute ? 'sampconnect_not_updated' : 'sampconnect_unreachable') : `exchange_${err.status}${err.code ? `_${err.code}` : ''}` });
      return this.refuse(res, down ? 'unreachable' : 'expired');
    }
    const saved: Saved = {
      externalOrgId: String(a?.externalOrgId ?? ''), externalUserId: String(a?.externalUserId ?? ''),
      sampconnectUserId: typeof a?.sampconnectUserId === 'string' ? a.sampconnectUserId.slice(0, 128) : null,
      email: typeof a?.email === 'string' ? a.email.slice(0, 200) : null, twoStep: a?.twoStep === true,
    };
    const c = await this.check(saved);
    if ('reason' in c) {
      await this.record('sampconnect.open_refused', saved, { reason: c.reason, why: c.why });
      return this.refuse(res, c.reason);
    }
    // No session here: SameSite=Lax cookies are not sent with SampConnect's cross-site POST, so we cannot see who is
    // signed in. Keep the answer for 60 seconds behind a single-use reference and continue with a plain GET.
    const ref = randomBytes(32).toString('base64url');
    await this.prisma.sampConnectOpen.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.sampConnectOpen.create({ data: { refHash: sha(ref), kind: 'FINISH', data: saved as unknown as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + FINISH_MS) } });
    res.cookie(OPEN_COOKIE, ref, { ...this.openCookie(), maxAge: FINISH_MS });
    res.redirect(303, `${apiBase()}/sampconnect/open/finish`);
  }

  /** Uses a reference once: the row is deleted by whoever gets it first, also when two requests race. */
  private async take(ref: unknown, kind: 'FINISH' | 'CONFIRM') {
    if (typeof ref !== 'string' || !ref || ref.length > 200) return null;
    const row = await this.prisma.sampConnectOpen.findUnique({ where: { refHash: sha(ref) } });
    if (!row || row.kind !== kind) return null;
    const gone = await this.prisma.sampConnectOpen.deleteMany({ where: { id: row.id } });
    if (gone.count !== 1 || row.expiresAt.getTime() <= Date.now()) return null;
    return row;
  }

  /** Who is signed in to SampTrek in this browser (the normal session cookie), checked like auth.guard.ts. */
  private async signedIn(req: Request): Promise<Account | null> {
    const token = (req as Request & { cookies?: Record<string, string> }).cookies?.[config.cookieName];
    if (!token) return null;
    const p = await this.jwt.verifyAsync<{ sub: string; purpose?: string; as?: string; at?: number; iat?: number; sl?: string }>(token, { secret: config.jwtSecret }).catch(() => null);
    if (!p?.sub || p.purpose || p.as) return null;
    const u = await this.prisma.user.findUnique({ where: { id: p.sub }, include: { organization: true } });
    if (!u || !u.active) return null;
    const issuedAt = typeof p.at === 'number' ? p.at : (p.iat ?? 0) * 1000;
    if (u.sessionsValidAfter && issuedAt <= u.sessionsValidAfter.getTime()) return null;
    if (await sampledgeEnded(this.prisma, p)) return null;
    return u;
  }

  /** Ends the signed-in person's session in this browser, as sign-out does. */
  private async endSession(current: Account, res: Response, next: Saved) {
    res.clearCookie(config.cookieName, { path: '/' });
    void this.sampconnect.signOut(current.id, current.organizationId);
    await this.audit.record({ organizationId: current.organizationId, actorId: current.id, action: 'auth.sign_out', entityType: 'User', entityId: current.id, detail: { reason: 'sampconnect_switch', nextUserId: next.externalUserId } }).catch(() => undefined);
  }

  /** The normal session for this person (or this app's own code first), then the home page. */
  private async startFor(user: Account, saved: Saved, res: Response, outcome: string) {
    // A switch of the Master Console (docs/MASTER_CONSOLE.md): the sign-in page says so.
    try { switches.refuseSignIn(user); } catch (e) { return res.redirect(303, `${web()}/login?sso_error=${encodeURIComponent((e as Error).message)}`); }
    if (user.mfaEnabledAt && !saved.twoStep) {
      // Their two-step sign-in here, as after Google, Microsoft or Zoho: the sign-in page asks for the code.
      this.session.setMfaCookie(res, await this.session.mfaToken(user.id, 'sampconnect'));
      await this.record('sampconnect.open', saved, { outcome: `${outcome}_code_asked` }, user.organizationId, user.id);
      return res.redirect(303, `${web()}/login?step=code`);
    }
    const out = await this.session.start(user, res, { method: 'sampconnect' });
    await this.record('sampconnect.open', saved, { outcome }, user.organizationId, user.id);
    res.redirect(303, `${web()}${out.home}`);
  }

  // ───────────── 2. GET /api/v1/sampconnect/open/finish ─────────────

  async finish(req: Request, res: Response) {
    noStore(res);
    const ref = (req as Request & { cookies?: Record<string, string> }).cookies?.[OPEN_COOKIE];
    res.clearCookie(OPEN_COOKIE, this.openCookie());
    const row = await this.take(ref, 'FINISH');
    if (!row) {
      await this.record('sampconnect.open_refused', {}, { reason: 'expired', why: ref ? 'reference_used_or_expired' : 'no_reference' });
      return this.refuse(res, 'expired');
    }
    const saved = row.data as unknown as Saved;
    // Checked again: the account may have changed in the last minute.
    const c = await this.check(saved);
    if ('reason' in c) {
      await this.record('sampconnect.open_refused', saved, { reason: c.reason, why: c.why });
      return this.refuse(res, c.reason);
    }
    const next = c.user;
    const current = await this.signedIn(req);
    if (!current) return this.startFor(next, saved, res, 'signed_in');
    if (current.id === next.id) {
      // The same person in the same company: their session stays.
      await this.record('sampconnect.open', saved, { outcome: 'already_signed_in' }, next.organizationId, next.id);
      return res.redirect(303, `${web()}${homeOf(next.role)}`);
    }
    if (current.email.toLowerCase() === next.email.toLowerCase() && current.organizationId !== next.organizationId) {
      // The same person in another company: SampTrek has one account per company, so moving company is a new
      // session for that company's account (as signing in to it would be). The account itself was found by its ids.
      await this.endSession(current, res, saved);
      return this.startFor(next, saved, res, 'moved_company');
    }
    // Someone else is signed in: ask first. Nothing changes until Yes.
    const confirmRef = randomBytes(32).toString('base64url');
    const csrf = randomBytes(24).toString('base64url');
    await this.prisma.sampConnectOpen.create({
      data: { refHash: sha(confirmRef), kind: 'CONFIRM', data: saved as unknown as Prisma.InputJsonValue, currentUserId: current.id, csrf, expiresAt: new Date(Date.now() + CONFIRM_MS) },
    });
    res.cookie(CONFIRM_COOKIE, confirmRef, { ...this.confirmCookie(), maxAge: CONFIRM_MS });
    await this.record('sampconnect.open', saved, { outcome: 'question_asked', signedInUserId: current.id }, next.organizationId, next.id);
    res.redirect(303, `${web()}/sampconnect/open/confirm`);
  }

  // ───────────── 3. The question "You are signed in as A. Continue as B?" ─────────────

  private async pending(req: Request) {
    const ref = (req as Request & { cookies?: Record<string, string> }).cookies?.[CONFIRM_COOKIE];
    if (typeof ref !== 'string' || !ref || ref.length > 200) return null;
    const row = await this.prisma.sampConnectOpen.findUnique({ where: { refHash: sha(ref) } });
    if (!row || row.kind !== 'CONFIRM' || row.expiresAt.getTime() <= Date.now()) return null;
    return { ref, row };
  }

  /** For the web page: the two names and the token its Yes button sends back. Read with the browser's cookies (CORS). */
  async question(req: Request, res: Response) {
    noStore(res);
    const p = await this.pending(req);
    const current = p ? await this.signedIn(req) : null;
    if (!p || !current || current.id !== p.row.currentUserId) return { state: 'expired' as const };
    const saved = p.row.data as unknown as Saved;
    const next = await this.prisma.user.findUnique({ where: { id: saved.externalUserId }, select: { name: true, email: true, organization: { select: { name: true } } } });
    if (!next) return { state: 'expired' as const };
    return {
      state: 'ask' as const,
      current: { name: current.name, email: current.email, organization: current.organization.name },
      next: { name: next.name, email: next.email, organization: next.organization.name },
      csrf: p.row.csrf,
      action: `${apiBase()}/sampconnect/open/switch`,
      cancel: `${apiBase()}/sampconnect/open/cancel`,
    };
  }

  /** Only our own web pages may press Yes or No (the form is on the web address). */
  private fromOurPage(req: Request) {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    const ours = new Set(config.webOrigins.map((o) => (hostOf(o) ? new URL(o).origin : '')).filter(Boolean));
    return !!origin && ours.has(origin);
  }

  /** Yes: end A's session, then start B's. Protected by the Origin, the HttpOnly reference and the form token. */
  async switch(req: Request, res: Response, csrf: unknown) {
    noStore(res);
    const ref = (req as Request & { cookies?: Record<string, string> }).cookies?.[CONFIRM_COOKIE];
    if (!this.fromOurPage(req) || typeof csrf !== 'string' || !csrf) {
      await this.record('sampconnect.open_refused', {}, { reason: 'expired', why: 'switch_without_our_page_or_token' });
      return this.refuse(res, 'expired');
    }
    const p = await this.pending(req);
    if (!p || !p.row.csrf || !sameToken(p.row.csrf, csrf)) {
      await this.record('sampconnect.open_refused', {}, { reason: 'expired', why: 'switch_token_mismatch_or_expired' });
      return this.refuse(res, 'expired');
    }
    res.clearCookie(CONFIRM_COOKIE, this.confirmCookie());
    const row = await this.take(ref, 'CONFIRM');
    if (!row) return this.refuse(res, 'expired');
    const saved = row.data as unknown as Saved;
    const current = await this.signedIn(req);
    // Who is signed in changed since the question (signed out, or another person): ask again from SampConnect.
    if (!current || current.id !== row.currentUserId) {
      await this.record('sampconnect.open_refused', saved, { reason: 'expired', why: 'signed_in_person_changed' });
      return this.refuse(res, 'expired');
    }
    const c = await this.check(saved);
    if ('reason' in c) {
      await this.record('sampconnect.open_refused', saved, { reason: c.reason, why: c.why });
      return this.refuse(res, c.reason);
    }
    await this.endSession(current, res, saved);
    return this.startFor(c.user, saved, res, 'switched');
  }

  /** No: nothing changes, A stays signed in. */
  async cancel(req: Request, res: Response, csrf: unknown) {
    noStore(res);
    const ref = (req as Request & { cookies?: Record<string, string> }).cookies?.[CONFIRM_COOKIE];
    const p = await this.pending(req);
    if (p && this.fromOurPage(req) && typeof csrf === 'string' && p.row.csrf && sameToken(p.row.csrf, csrf)) {
      res.clearCookie(CONFIRM_COOKIE, this.confirmCookie());
      const row = await this.take(ref, 'CONFIRM');
      if (row) await this.record('sampconnect.open_refused', row.data as unknown as Saved, { reason: 'declined', why: 'kept_signed_in_person' });
    }
    res.redirect(303, `${web()}/`);
  }
}

/** The public routes. Rate limited in the service; the web server passes POST /sampconnect/open here. */
@Controller('sampconnect/open')
@Public()
export class SampConnectOpenController {
  constructor(private readonly svc: SampConnectOpenService) {}

  @Post()
  @HttpCode(303)
  open(@Req() req: Request, @Res() res: Response, @Body() body: Record<string, unknown> | undefined) {
    return this.svc.open(req, res, body?.code);
  }

  @Get('finish')
  finish(@Req() req: Request, @Res() res: Response) {
    return this.svc.finish(req, res);
  }

  @Get('question')
  question(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.svc.question(req, res);
  }

  @Post('switch')
  @HttpCode(303)
  switch(@Req() req: Request, @Res() res: Response, @Body() body: Record<string, unknown> | undefined) {
    return this.svc.switch(req, res, body?.csrf);
  }

  @Post('cancel')
  @HttpCode(303)
  cancel(@Req() req: Request, @Res() res: Response, @Body() body: Record<string, unknown> | undefined) {
    return this.svc.cancel(req, res, body?.csrf);
  }
}
