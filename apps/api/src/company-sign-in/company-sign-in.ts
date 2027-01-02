/**
 * Signing in with a Sampledge account, through the company's own identity server (docs/COMPANY_SIGN_IN.md). A person is the
 * server's issuer and subject, never just an email. Nothing is created here: who has no SampTrek account is told so.
 */
import { SwitchedOff } from '../switches/switches';
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Header, HttpCode, HttpException, HttpStatus, Injectable, Logger, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { passwordBlocked } from '../auth/auth.controller';
import { AuthUser } from '../auth/auth.types';
import { AllowWithoutMfa, CurrentUser, Public, Roles } from '../auth/decorators';
import { OidcError, pkce, verifyIdToken } from '../auth/oidc';
import { personId, SAMPLEDGE_SUSPENDED, unlinkSampledge } from '../auth/sampledge';
import { SessionService } from '../auth/session.service';
import { encryptSecret } from '../auth/totp';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { ZodPipe } from '../common/zod.pipe';
import { MailService } from '../mail/mail.service';
import { OidcButton } from '../master/oidc';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { CompanyOidcService, companyRedirectUri, SignInRefused } from './company-oidc';
import { Account, IdentityService } from './identity';

const COOKIE = 'samptrek_company';
const PATH = '/api/v1/auth/company';
const STEP_MS = 10 * 60_000;
const MAX_TRIES = 5;
const web = () => config.webOrigins[0] ?? '';
/** The common registration form of every application. */
const registerUrl = () => `${(process.env.SAMPLEDGE_WEBSITE_URL || 'https://www.sampledge.com').replace(/\/$/, '')}/register?product=samptrek`;
export const companyLimiter = new RateLimiter(60, 15 * 60_000);
const logoutLimiter = new RateLimiter(3000, 15 * 60_000);

/** `email` is null unless the server confirmed it. `session` is the SampledgeSession that started with this sign-in. */
interface Who { issuer: string; subject: string; person: string; email: string | null; button: string | null; session: string }
/** What the sign-in is for, when not just for signing in: connect an account under its profile, or accept an invitation. */
interface Purpose { connect?: string; invitation?: string; returnTo?: string | null; hint?: string | null }
/** attempt: gone to the server. accounts: came back and chooses or proves one. unknown: has none. */
type Step = ({ kind: 'attempt'; state: string; nonce: string; verifier: string; button: string | null } & Omit<Purpose, 'hint'>) | { kind: 'accounts'; who: Who } | { kind: 'unknown'; email: string | null };
type Attempt = Extract<Step, { kind: 'attempt' }>;
type WithCookies = Request & { cookies?: Record<string, string> };

/** Only a page of SampTrek itself. */
export function ownPath(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 500 || !/^\/(?![/\\])[\x21-\x7e]*$/.test(v) || v.includes('\\')) return null;
  const u = new URL(v, 'https://own.invalid');
  return u.origin === 'https://own.invalid' && !u.pathname.startsWith('//') ? u.pathname + u.search + u.hash : null;
}
const needsProof = (u: Account) => !u.sampledge && !u.emailVerifiedAt;

@Injectable()
export class CompanySignInService {
  private readonly log = new Logger(CompanySignInService.name);
  constructor(
    private readonly oidc: CompanyOidcService,
    private readonly identity: IdentityService,
    private readonly prisma: PrismaService,
    private readonly session: SessionService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** What the sign-in page shows: nothing until this is switched on. */
  async options(): Promise<{ buttons: OidcButton[]; registerUrl: string | null }> {
    const row = await this.oidc.row();
    if (!row?.enabled) return { buttons: [], registerUrl: null };
    const list = row.buttons as unknown as OidcButton[];
    return { buttons: list.length ? list : [{ id: '', name: 'Sampledge account' }], registerUrl: registerUrl() };
  }

  // ───────────── One step of one browser ─────────────

  private async put(res: Response, data: Step) {
    const id = randomToken(32);
    await this.prisma.companyOidcStep.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.companyOidcStep.create({ data: { id: sha256(id), data: data as unknown as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + STEP_MS) } });
    res.cookie(COOKIE, id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: STEP_MS, path: PATH });
  }
  private async peek(req: Request) {
    const id = (req as WithCookies).cookies?.[COOKIE];
    const row = id ? await this.prisma.companyOidcStep.findUnique({ where: { id: sha256(id) } }) : null;
    return row && row.expiresAt > new Date() ? { id: row.id, step: row.data as unknown as Step } : null;
  }
  /** Deleting the row is what uses it, so of two requests at once only one goes on. */
  private async take(id: string) {
    return (await this.prisma.companyOidcStep.deleteMany({ where: { id } })).count === 1;
  }
  private done(res: Response) {
    res.clearCookie(COOKIE, { path: PATH });
  }

  // ───────────── To the server and back ─────────────

  async start(button: string, res: Response, { hint, ...purpose }: Purpose = {}) {
    const row = await this.oidc.row();
    if (!row?.enabled) throw new SignInRefused('This way to sign in is switched off.');
    if (button && !(await this.options()).buttons.some((b) => b.id === button)) throw new SignInRefused('This way to sign in is not offered.');
    const d = await this.oidc.discover(row.issuer);
    const { verifier, challenge } = pkce();
    const a: Attempt = { kind: 'attempt', state: randomToken(24), nonce: randomToken(24), verifier, button: button || null, ...purpose };
    await this.put(res, a);
    const to = new URL(d.authorization_endpoint);
    const q = { response_type: 'code', client_id: row.clientId, redirect_uri: companyRedirectUri(), scope: 'openid email profile', state: a.state, nonce: a.nonce, code_challenge: challenge, code_challenge_method: 'S256', ...(button ? { kc_idp_hint: button } : {}), ...(hint ? { login_hint: hint } : {}) };
    for (const [k, v] of Object.entries(q)) to.searchParams.set(k, v);
    return to.toString();
  }

  async callback(q: Record<string, string | undefined>, req: Request, res: Response): Promise<string> {
    let who: Who | null = null;
    let a: Attempt | null = null;
    try {
      const found = await this.peek(req);
      this.done(res);
      if (!found || found.step.kind !== 'attempt' || !(await this.take(found.id)) || !q.state || q.state !== found.step.state) throw new SignInRefused('This sign-in took too long or was started in another browser. Try again.');
      a = found.step;
      who = await this.identify(q, a);
      if ((await this.prisma.sampledgePerson.findUnique({ where: { id: who.person } }))?.blocked) throw new SignInRefused(SAMPLEDGE_SUSPENDED);
      if (a.connect) return await this.connect(a.connect, who);
      if (a.invitation) return await this.accept(a.invitation, who, res);

      const all = await this.identity.accounts(who.person, who.email);
      const usable = all.filter((u) => !this.problem(u));
      if (!usable.length && all[0]) throw new SignInRefused(this.problem(all[0])!);
      if (usable.length === 1 && !needsProof(usable[0]!)) return await this.enter(usable[0]!, who, res, true);
      if (!usable.length) {
        if (!who.email) throw new SignInRefused('Your email address is not confirmed yet. Confirm it in your Sampledge account first.');
        await this.forget(who);
        await this.oidc.note('refused', who, 'Has no SampTrek account');
        await this.put(res, { kind: 'unknown', email: who.email });
      } else await this.put(res, { kind: 'accounts', who });
      return `${web()}/login/company`;
    } catch (e) {
      const message = encodeURIComponent(await this.refused(e, who));
      return a?.connect ? `${web()}${await this.profile(a.connect)}?sampledge_error=${message}` : `${web()}/login?sso_error=${message}`;
    }
  }

  private async refused(e: unknown, who: Who | null) {
    const known = e instanceof SignInRefused || e instanceof SwitchedOff || e instanceof UnauthorizedException;
    const message = known ? (e as Error).message : e instanceof OidcError ? 'The answer of the sign-in server is not valid. Try again.' : 'Sign-in failed. Try again, or use your email and password.';
    if (!known) this.log.warn(`Sampledge sign-in failed: ${(e as Error).message}`);
    if (who) await this.forget(who);
    await this.oidc.note('refused', who, message);
    return message;
  }
  private forget(who: Who) {
    return this.prisma.sampledgeSession.deleteMany({ where: { id: who.session } });
  }

  /** Every check of the server's answer. Nothing about the person is believed before all of them have passed. */
  private async identify(q: Record<string, string | undefined>, a: Attempt): Promise<Who> {
    const row = await this.oidc.row();
    if (!row?.enabled) throw new SignInRefused('This way to sign in is switched off.');
    if (!q.code) throw new SignInRefused('The sign-in was cancelled.');
    const d = await this.oidc.discover(row.issuer);
    const { id_token } = await this.oidc.token(row, d, q.code, a.verifier);
    if (!id_token) throw new SignInRefused('The sign-in server did not confirm the sign-in. Try again.');
    const c = verifyIdToken(id_token, await this.oidc.keys(d), { issuer: row.issuer, audience: row.clientId, nonce: a.nonce });
    const person = personId(row.issuer, c.sub);
    await this.prisma.sampledgeSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const { id } = await this.prisma.sampledgeSession.create({
      data: { person, sid: typeof c.sid === 'string' ? c.sid : null, idToken: encryptSecret(id_token, config.mfaEncryptionKey), logoutUrl: d.end_session_endpoint ?? null, returnTo: a.returnTo ?? null, expiresAt: new Date(Date.now() + 2 * STEP_MS) },
    });
    return { issuer: row.issuer, subject: c.sub, person, email: typeof c.email === 'string' && c.email_verified === true ? c.email.trim().toLowerCase().slice(0, 200) : null, button: a.button, session: id };
  }

  // ───────────── Which account ─────────────

  /** What guards the ordinary sign-in also guards this one. */
  private problem(u: Account): string | null {
    if (u.organization.status === 'PENDING') return 'Your registration is waiting for approval. You will get an email when it is ready.';
    if (!u.active) return 'Your SampTrek account is not active.';
    if (!u.organization.platformOwner && u.organization.status !== 'ACTIVE') return `${u.organization.name} is paused. Ask the SampTrek team.`;
    if (passwordBlocked(u)) return `${u.organization.name} signs in with its own Google, Microsoft or Zoho sign-in. Use those buttons.`;
    return null;
  }

  private async enter(u: Account, who: Who, res: Response, tell = false) {
    const r = await this.open(u, who, res, tell);
    return 'mfaRequired' in r ? `${web()}/login?step=code` : `${web()}${r.home}`;
  }

  /** Links the person to the account the first time, then the normal session or the authenticator code. */
  private async open(u: Account, who: Who, res: Response, tell: boolean) {
    await this.link(u, who, tell);
    if (u.mfaEnabledAt) {
      this.session.setMfaCookie(res, await this.session.mfaToken(u.id, 'sampledge', who.session));
      await this.oidc.note('signed-in', who, 'Went on to the authenticator code');
      return { mfaRequired: true as const };
    }
    const { home } = await this.session.start(u, res, { method: 'sampledge', sampledge: who.session });
    await this.oidc.note('signed-in', who);
    return { home };
  }

  private async link(u: User, who: Who, tell: boolean) {
    const data = { email: who.email, lastUsedAt: new Date() };
    if ((await this.prisma.sampledgeLink.updateMany({ where: { userId: u.id, person: who.person }, data })).count) return;
    try { await this.prisma.sampledgeLink.create({ data: { userId: u.id, person: who.person, issuer: who.issuer, subject: who.subject, ...data } }); } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e;
      // Linked a moment ago: by this person in another tab, or by someone else.
      if ((await this.prisma.sampledgeLink.findUnique({ where: { userId: u.id } }))?.person !== who.person) throw new SignInRefused('This SampTrek account is already connected to another Sampledge account.');
      return;
    }
    if (!u.emailVerifiedAt && u.email.toLowerCase() === who.email) await this.prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'sso.link', entityType: 'User', entityId: u.id, detail: { provider: 'sampledge', email: who.email } });
    if (tell) {
      void this.mail.send({
        account: true,
        organizationId: u.organizationId, to: [u.email], subject: 'Your SampTrek account is connected to your Sampledge account',
        text: `Hello ${u.name},\n\nYou can now open SampTrek with your Sampledge account. Your SampTrek password keeps working too.\n\nWas this not you? Choose a new SampTrek password and disconnect the account under Account security: ${web()}/account/security\n`,
        html: `<p>Hello ${u.name.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)},</p><p>You can now open SampTrek with your Sampledge account. Your SampTrek password keeps working too.</p><p>Was this not you? Choose a new SampTrek password and disconnect the account under <a href="${web()}/account/security">Account security</a>.</p>`,
      }).catch((e) => this.log.warn(`Notice about a connected account not sent: ${(e as Error).message}`));
    }
  }

  // ───────────── The page after the server: choose or prove an account ─────────────

  async state(req: Request) {
    const found = await this.peek(req);
    if (!found || found.step.kind === 'attempt') return { kind: 'none' as const };
    if (found.step.kind === 'unknown') return { kind: 'unknown' as const, email: found.step.email, registerUrl: registerUrl() };
    const { who } = found.step;
    const accounts = (await this.identity.accounts(who.person, who.email)).filter((u) => !this.problem(u));
    return { kind: 'accounts' as const, email: who.email, accounts: accounts.map((u) => ({ id: u.id, organization: u.organization.name, name: u.name, password: needsProof(u) })) };
  }

  async choose(req: Request, res: Response, b: z.infer<typeof chooseSchema>) {
    const found = await this.peek(req);
    if (!found || found.step.kind !== 'accounts') throw new UnauthorizedException('This sign-in took too long. Start again.');
    if (!(await this.oidc.row())?.enabled) throw new UnauthorizedException('This way to sign in is switched off.');
    const { id, step: { who } } = found as { id: string; step: Extract<Step, { kind: 'accounts' }> };
    // Looked up again: only this person's own, as they are now.
    const u = (await this.identity.accounts(who.person, who.email)).find((x) => x.id === b.account);
    if (!u) throw new UnauthorizedException('This account is not yours to open.');
    if (needsProof(u)) {
      // Counted before the password is looked at, so many tries at once do not get past the limit.
      const { count } = await this.prisma.companyOidcStep.updateMany({ where: { id, tries: { lt: MAX_TRIES } }, data: { tries: { increment: 1 } } });
      if (!count) { await this.take(id); this.done(res); throw new UnauthorizedException('Too many wrong passwords. Start the sign-in again.'); }
      if (!b.password || !(await bcrypt.compare(b.password, u.passwordHash))) throw new UnauthorizedException('Wrong password');
    }
    try {
      const problem = this.problem(u);
      if (problem) throw new SignInRefused(problem);
      if (!(await this.take(id))) throw new SignInRefused('This sign-in was already used. Start again.');
      this.done(res);
      return await this.open(u, who, res, !needsProof(u));
    } catch (e) { throw new UnauthorizedException(await this.refused(e, who)); }
  }

  // ───────────── An invitation, and connecting under the profile ─────────────

  /** From the page of an invitation link: the link proves the email, so this connects at once if the emails are the same. */
  private async accept(tokenHash: string, who: Who, res: Response) {
    const t = await this.prisma.passwordToken.findUnique({ where: { tokenHash }, include: { user: { include: { organization: true, sampledge: true } } } });
    if (!t || t.usedAt || t.expiresAt < new Date() || t.user.superAdmin) throw new SignInRefused('This invitation has expired or was already used. Ask for a new one.');
    const problem = this.problem(t.user);
    if (problem) throw new SignInRefused(problem);
    if (t.user.email.toLowerCase() !== who.email) throw new SignInRefused(`The invitation is for ${t.user.email}. Sign in with that Sampledge account, or open the invitation again and choose a password.`);
    if ((await this.prisma.passwordToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } })).count !== 1) throw new SignInRefused('This invitation has expired or was already used. Ask for a new one.');
    return this.enter(t.user, who, res);
  }

  private async profile(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    return u?.role === 'CLIENT_USER' || u?.role === 'VENDOR_USER' ? '/portal/account' : '/account/security';
  }

  private async connect(userId: string, who: Who) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, include: { organization: true, sampledge: true } });
    const problem = !u || u.superAdmin ? 'This account signs in with its own password.' : this.problem(u);
    if (problem) throw new SignInRefused(problem);
    await this.link(u!, who, true);
    await this.forget(who); // the session that is open goes on as it is
    return `${web()}${await this.profile(userId)}?sampledge=connected`;
  }

  async own(u: AuthUser) {
    const [row, link, user] = await Promise.all([this.oidc.row(), this.prisma.sampledgeLink.findUnique({ where: { userId: u.id } }), this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { passwordSetAt: true } })]);
    return { offered: !!row?.enabled && !u.superAdmin, linked: link ? { email: link.email, since: link.createdAt } : null, hasPassword: !!user.passwordSetAt };
  }

  /** Asks for the password first: whoever finds an open browser must not leave with a way in of their own. */
  async begin(u: AuthUser, password: string | undefined, res: Response) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, include: { organization: true, sampledge: true } });
    const problem = user.superAdmin ? 'This account signs in with its own password.' : user.sampledge ? 'This account is already connected.' : this.problem(user);
    if (problem) throw new ForbiddenException(problem);
    if (user.passwordSetAt && !(await bcrypt.compare(password ?? '', user.passwordHash))) throw new BadRequestException('Your password is not right');
    return this.start('', res, { connect: u.id, hint: u.email });
  }

  unlink(u: AuthUser) {
    return unlinkSampledge(this.prisma, this.audit, { userId: u.id, organizationId: u.organizationId, by: u.id });
  }
}

const chooseSchema = z.object({ account: z.string().min(1).max(100), password: z.string().max(200).optional() }).strict();
const invitationSchema = z.object({ token: z.string().min(20).max(200) }).strict();
const connectSchema = z.object({ password: z.string().max(200).optional() }).strict();
const reason = (e: unknown) => (e instanceof SignInRefused || e instanceof SwitchedOff ? e.message : 'Could not reach the sign-in server. Try again.');
const limit = (req: Request) => { if (!companyLimiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many tries from your network. Wait 15 minutes, then try again.', HttpStatus.TOO_MANY_REQUESTS); };

@Controller('auth/company')
@Public()
@AllowWithoutMfa()
export class CompanySignInController {
  constructor(private readonly svc: CompanySignInService, private readonly identity: IdentityService) {}

  @Get('options') options() { return this.svc.options(); }

  /** Starts at once. The Sampledge website links here, with `return` and `login_hint`. */
  @Get('start')
  async start(@Query() q: Record<string, unknown>, @Req() req: Request, @Res() res: Response) {
    limit(req);
    const hint = z.string().trim().max(254).email().safeParse(q.login_hint);
    try { res.redirect(302, await this.svc.start(typeof q.button === 'string' ? q.button : '', res, { returnTo: ownPath(q.return), hint: hint.success ? hint.data : null })); } catch (e) {
      res.redirect(302, `${web()}/login?sso_error=${encodeURIComponent(reason(e))}`);
    }
  }

  @Get('callback')
  async callback(@Query() q: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    res.redirect(302, await this.svc.callback(q, req, res));
  }

  @Get('step') @Header('Cache-Control', 'no-store') step(@Req() req: Request) { return this.svc.state(req); }
  @Post('choose') @HttpCode(200)
  choose(@Body(new ZodPipe(chooseSchema)) b: z.infer<typeof chooseSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) { limit(req); return this.svc.choose(req, res, b); }

  @Post('invitation') @HttpCode(200)
  async invitation(@Body(new ZodPipe(invitationSchema)) b: z.infer<typeof invitationSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    limit(req);
    try { return { url: await this.svc.start('', res, { invitation: sha256(b.token) }) }; } catch (e) { throw new BadRequestException(reason(e)); }
  }

  /** From the identity server, without a session: someone logged out, got a new password or was suspended. */
  @Post('backchannel') @HttpCode(200) @Header('Cache-Control', 'no-store')
  async backchannel(@Body() b: { logout_token?: unknown } | undefined, @Req() req: Request) {
    if (!logoutLimiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    if (typeof b?.logout_token !== 'string' || b.logout_token.length > 20_000) throw new BadRequestException('No logout_token');
    try { await this.identity.loggedOut(b.logout_token); } catch (e) {
      if (e instanceof OidcError || e instanceof SignInRefused || e instanceof SyntaxError) throw new BadRequestException('This logout_token is not valid');
      throw e;
    }
    return {};
  }
}

/** Account security: connect or disconnect one's own account. */
@Controller('auth/company')
@AllowWithoutMfa()
@Roles('ADMIN', 'PROJECT_MANAGER', 'SALES', 'VIEWER', 'CLIENT_USER', 'VENDOR_USER')
export class CompanyLinkController {
  constructor(private readonly svc: CompanySignInService) {}
  @Get('link') own(@CurrentUser() u: AuthUser) { return this.svc.own(u); }
  @Post('connect') @HttpCode(200)
  async connect(@CurrentUser() u: AuthUser, @Body(new ZodPipe(connectSchema)) b: z.infer<typeof connectSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    limit(req);
    try { return { url: await this.svc.begin(u, b.password, res) }; } catch (e) { throw e instanceof HttpException ? e : new BadRequestException(reason(e)); }
  }
  @Delete('link') async unlink(@CurrentUser() u: AuthUser) { await this.svc.unlink(u); return { ok: true }; }
}
