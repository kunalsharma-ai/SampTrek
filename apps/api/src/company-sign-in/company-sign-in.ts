/**
 * Signing in through the company's own OpenID Connect server (docs/COMPANY_SIGN_IN.md). A person is the server's issuer and
 * subject, never just an email. Without a linked account the person gets an account only through the public registration.
 */
import { Body, Controller, Get, HttpCode, HttpException, HttpStatus, Injectable, Logger, Post, Query, Req, Res, UnauthorizedException } from '@nestjs/common';
import { Organization, Prisma, User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { passwordBlocked } from '../auth/auth.controller';
import { AllowWithoutMfa, Public } from '../auth/decorators';
import { OidcError, pkce, verifyIdToken } from '../auth/oidc';
import { SessionService } from '../auth/session.service';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { ZodPipe } from '../common/zod.pipe';
import { OidcButton } from '../master/oidc';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { RegistrationService } from '../super-admin/registration';
import { registerLimiter } from '../super-admin/super-admin.controller';
import { CompanyOidcService, companyRedirectUri, SignInRefused } from './company-oidc';

const COOKIE = 'samptrek_company';
const PATH = '/api/v1/auth/company';
const STEP_MS = 10 * 60_000;
const MAX_TRIES = 5;
const PROVIDER = 'oidc';
const web = () => config.webOrigins[0] ?? '';
export const companyLimiter = new RateLimiter(60, 15 * 60_000);

interface Who { subject: string; email: string; name: string; button: string | null }
/** attempt: gone to the server. link: has accounts with this email and proves one. register: has none and may ask for one. */
type Step = { kind: 'attempt'; state: string; nonce: string; verifier: string; button: string | null; org: string | null } | { kind: 'link' | 'register'; who: Who };
type Account = User & { organization: Organization };
type WithCookies = Request & { cookies?: Record<string, string> };

@Injectable()
export class CompanySignInService {
  private readonly log = new Logger(CompanySignInService.name);
  constructor(
    private readonly oidc: CompanyOidcService,
    private readonly prisma: PrismaService,
    private readonly session: SessionService,
    private readonly audit: AuditService,
    private readonly registration: RegistrationService,
  ) {}

  async buttons(): Promise<OidcButton[]> {
    const row = await this.oidc.row();
    if (!row?.enabled) return [];
    const list = row.buttons as unknown as OidcButton[];
    return list.length ? list : [{ id: '', name: 'your company account' }];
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

  async start(button: string, org: string | null, res: Response) {
    const row = await this.oidc.row();
    if (!row?.enabled) throw new SignInRefused('This way to sign in is switched off.');
    if (!(await this.buttons()).some((b) => b.id === button)) throw new SignInRefused('This way to sign in is not offered.');
    const d = await this.oidc.discover(row.issuer);
    const { verifier, challenge } = pkce();
    const a = { kind: 'attempt' as const, state: randomToken(24), nonce: randomToken(24), verifier, button: button || null, org };
    await this.put(res, a);
    const to = new URL(d.authorization_endpoint);
    const q = { response_type: 'code', client_id: row.clientId, redirect_uri: companyRedirectUri(), scope: 'openid email profile', state: a.state, nonce: a.nonce, code_challenge: challenge, code_challenge_method: 'S256', ...(button ? { kc_idp_hint: button } : {}) };
    for (const [k, v] of Object.entries(q)) to.searchParams.set(k, v);
    return to.toString();
  }

  async callback(q: Record<string, string | undefined>, req: Request, res: Response): Promise<string> {
    let who: Who | null = null;
    try {
      const found = await this.peek(req);
      this.done(res);
      if (!found || found.step.kind !== 'attempt' || !(await this.take(found.id)) || !q.state || q.state !== found.step.state) throw new SignInRefused('This sign-in took too long or was started in another browser. Try again.');
      const a = found.step;
      who = await this.identify(q, a);
      const user = await this.find(who, a.org);
      if (user === 'prove') { await this.put(res, { kind: 'link', who }); return `${web()}/login/company`; }
      if (user) return await this.enter(user, who, res);
      if ((await this.oidc.newAccounts((await this.oidc.row())!)) === 'off') throw new SignInRefused(`There is no SampTrek account for ${who.email}. Ask your admin to add you.`);
      await this.put(res, { kind: 'register', who });
      return `${web()}/login/company`;
    } catch (e) {
      return `${web()}/login?sso_error=${encodeURIComponent(await this.refused(e, who))}`;
    }
  }

  private async refused(e: unknown, who: Who | null) {
    const known = e instanceof SignInRefused || e instanceof UnauthorizedException;
    const message = known ? (e as Error).message : e instanceof OidcError ? 'The answer of the sign-in server is not valid. Try again.' : 'Sign-in failed. Try again, or use your email and password.';
    if (!known) this.log.warn(`Company sign-in failed: ${(e as Error).message}`);
    await this.oidc.note('refused', who, message);
    return message;
  }

  /** Every check of the server's answer. Nothing about the person is believed before all of them have passed. */
  private async identify(q: Record<string, string | undefined>, a: Extract<Step, { kind: 'attempt' }>): Promise<Who> {
    const row = await this.oidc.row();
    if (!row?.enabled) throw new SignInRefused('This way to sign in is switched off.');
    if (!q.code) throw new SignInRefused('The sign-in was cancelled.');
    const d = await this.oidc.discover(row.issuer);
    const { id_token } = await this.oidc.token(row, d, q.code, a.verifier);
    if (!id_token) throw new SignInRefused('The sign-in server did not confirm the sign-in. Try again.');
    const c = verifyIdToken(id_token, await this.oidc.keys(d), { issuer: row.issuer, audience: row.clientId, nonce: a.nonce });
    if (typeof c.email !== 'string' || c.email_verified !== true) throw new SignInRefused('Your email address is not confirmed yet. Confirm it with the provider first.');
    return { subject: `${row.issuer}|${c.sub}`, email: c.email.trim().toLowerCase().slice(0, 200), name: typeof c.name === 'string' ? c.name.slice(0, 120) : '', button: a.button };
  }

  // ───────────── Which account ─────────────

  /** What guards the ordinary sign-in also guards this one. The people who run SampTrek never come in this way. */
  private check(u: Account) {
    if (u.superAdmin) throw new SignInRefused('This account signs in with its own password.');
    if (u.organization.status === 'PENDING') throw new SignInRefused('Your registration is waiting for approval. You will get an email when it is ready.');
    if (!u.active) throw new SignInRefused('Your SampTrek account is not active.');
    if (passwordBlocked(u)) throw new SignInRefused(`${u.organization.name} signs in with its own Google, Microsoft or Zoho sign-in. Use those buttons.`);
  }

  private async byEmail(email: string, org?: string | null): Promise<Account[]> {
    return this.prisma.user.findMany({ where: { email, ...(org ? { organization: { slug: org } } : {}), OR: [{ active: true }, { organization: { status: 'PENDING' } }] }, include: { organization: true }, take: 50 });
  }

  /** The linked account; or the only one with this email, when its address was confirmed before; or 'prove' to ask for a password once. */
  private async find(who: Who, org: string | null): Promise<Account | 'prove' | null> {
    const linked = await this.prisma.ssoIdentity.findUnique({ where: { provider_subject: { provider: PROVIDER, subject: who.subject } }, include: { user: { include: { organization: true } } } });
    if (linked) { this.check(linked.user); return linked.user; }
    const users = await this.byEmail(who.email, org);
    if (!users.length) return org && (await this.byEmail(who.email)).length ? 'prove' : null;
    if (users.length === 1) {
      this.check(users[0]!);
      if (users[0]!.emailVerifiedAt) return users[0]!;
    }
    return 'prove';
  }

  private async enter(u: Account, who: Who, res: Response) {
    const r = await this.open(u, who, res);
    return 'mfaRequired' in r ? `${web()}/login?step=code` : `${web()}${r.home}`;
  }

  /** Links the person to the account the first time, then the normal session or the authenticator code. */
  private async open(u: Account, who: Who, res: Response) {
    this.check(u);
    const where = { provider_subject: { provider: PROVIDER, subject: who.subject } };
    const old = await this.prisma.ssoIdentity.findUnique({ where });
    if (!old) await this.link(u, who);
    else if (old.userId !== u.id) throw new SignInRefused('This sign-in already belongs to another SampTrek account.');
    else await this.prisma.ssoIdentity.update({ where, data: { lastUsedAt: new Date(), email: who.email } });
    if (u.mfaEnabledAt) {
      this.session.setMfaCookie(res, await this.session.mfaToken(u.id, 'company'));
      await this.oidc.note('signed-in', who, 'Went on to the authenticator code');
      return { mfaRequired: true as const };
    }
    const { home } = await this.session.start(u, res, { method: 'company' });
    await this.oidc.note('signed-in', who);
    return { home };
  }

  private async link(u: Pick<User, 'id' | 'organizationId' | 'email' | 'emailVerifiedAt'>, who: Who) {
    try { await this.prisma.ssoIdentity.create({ data: { userId: u.id, provider: PROVIDER, subject: who.subject, email: who.email } }); } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e;
      const now = await this.prisma.ssoIdentity.findUnique({ where: { provider_subject: { provider: PROVIDER, subject: who.subject } } });
      if (now?.userId !== u.id) throw new SignInRefused('This sign-in already belongs to another SampTrek account.');
    }
    if (!u.emailVerifiedAt && u.email.toLowerCase() === who.email) await this.prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'sso.link', entityType: 'User', entityId: u.id, detail: { provider: 'company', email: who.email } });
  }

  // ───────────── The page after the server: prove an account, or register a company ─────────────

  private async second(req: Request, kind: 'link' | 'register') {
    const found = await this.peek(req);
    if (!found || found.step.kind !== kind) throw new UnauthorizedException('This sign-in took too long. Start again.');
    if (!(await this.oidc.row())?.enabled) throw new UnauthorizedException('This way to sign in is switched off.');
    return { id: found.id, who: found.step.who };
  }

  async state(req: Request) {
    const found = await this.peek(req);
    if (!found || found.step.kind === 'attempt') return { kind: 'none' as const };
    const { kind, who } = found.step;
    if (kind === 'link') return { kind, email: who.email, several: (await this.byEmail(who.email)).length > 1 };
    return { kind, email: who.email, name: who.name, plans: await this.registration.plans() };
  }

  async prove(req: Request, res: Response, b: { password: string; organization?: string }) {
    const { id, who } = await this.second(req, 'link');
    // Counted before the password is looked at, so many tries at once do not get past the limit.
    const { tries } = await this.prisma.companyOidcStep.update({ where: { id }, data: { tries: { increment: 1 } } });
    if (tries > MAX_TRIES) { await this.take(id); this.done(res); throw new UnauthorizedException('Too many wrong passwords. Start the sign-in again.'); }
    const users = await this.byEmail(who.email, b.organization?.trim().toLowerCase());
    if (users.length > 1) throw new UnauthorizedException('Enter your organization too');
    if (!users[0] || !(await bcrypt.compare(b.password, users[0].passwordHash))) throw new UnauthorizedException('Wrong password');
    try {
      this.check(users[0]);
      if (!(await this.take(id))) throw new SignInRefused('This sign-in was already used. Start again.');
      this.done(res);
      return await this.open(users[0], who, res);
    } catch (e) { throw new UnauthorizedException(await this.refused(e, who)); }
  }

  async register(req: Request, res: Response, b: z.infer<typeof registerSchema>) {
    const { id, who } = await this.second(req, 'register');
    // The setting, or an account made in another tab, may have changed while the form was open.
    if ((await this.oidc.newAccounts((await this.oidc.row())!)) === 'off') throw new UnauthorizedException('New accounts cannot be asked for at the moment.');
    if (!registerLimiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many registrations from your network; try again in an hour', HttpStatus.TOO_MANY_REQUESTS);
    // One at a time for one person: two tabs give one registration.
    const claim = `claim:${sha256(who.email)}`;
    await this.prisma.companyOidcStep.deleteMany({ where: { id: claim, expiresAt: { lt: new Date() } } });
    try { await this.prisma.companyOidcStep.create({ data: { id: claim, data: {}, expiresAt: new Date(Date.now() + 60_000) } }); } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new UnauthorizedException('This registration is already being sent.');
      throw e;
    }
    try {
      if ((await this.find(who, null).catch(() => 'prove' as const)) !== null) { await this.take(id); this.done(res); throw new UnauthorizedException('There is already an account or a registration for this email. Go back to sign in.'); }
      const adminId = await this.registration.submit({ ...b, email: who.email });
      if (!adminId) throw new UnauthorizedException('There is already a registration for this email. You will get an email when it is ready.');
      await this.take(id);
      this.done(res);
      const user = await this.prisma.user.findUniqueOrThrow({ where: { id: adminId }, include: { organization: true } });
      await this.link(user, who);
      // Automation may have approved it at once.
      if (user.active && user.organization.status === 'ACTIVE') {
        await this.oidc.note('account-created', who);
        const { home } = await this.session.start(user, res, { method: 'company' });
        return { home };
      }
      await this.oidc.note('approval-requested', who);
      return { waiting: true };
    } finally { await this.prisma.companyOidcStep.deleteMany({ where: { id: claim } }); }
  }
}

const proveSchema = z.object({ password: z.string().min(1).max(200), organization: z.string().trim().max(100).optional() }).strict();
const registerSchema = z.object({
  companyName: z.string().trim().min(2).max(160), contactName: z.string().trim().min(2).max(120), phone: z.string().trim().max(40).optional(), website: z.string().trim().max(300).optional(),
  message: z.string().trim().max(3000).optional(), plan: z.string().max(40).optional(), sampconnectTerms: z.number().int().min(1).optional(),
}).strict();

@Controller('auth/company')
@Public()
@AllowWithoutMfa()
export class CompanySignInController {
  constructor(private readonly svc: CompanySignInService) {}
  private limit(req: Request) { if (!companyLimiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many tries from your network. Wait 15 minutes, then try again.', HttpStatus.TOO_MANY_REQUESTS); }

  @Get('buttons') buttons() { return this.svc.buttons(); }

  @Get('start')
  async start(@Query('button') button: string | undefined, @Query('org') org: string | undefined, @Req() req: Request, @Res() res: Response) {
    this.limit(req);
    try { res.redirect(302, await this.svc.start(String(button ?? ''), org ? String(org).trim().toLowerCase().slice(0, 100) : null, res)); } catch (e) {
      res.redirect(302, `${web()}/login?sso_error=${encodeURIComponent(e instanceof SignInRefused ? e.message : 'Could not reach the sign-in server. Try again.')}`);
    }
  }

  @Get('callback')
  async callback(@Query() q: Record<string, string>, @Req() req: Request, @Res() res: Response) {
    res.redirect(302, await this.svc.callback(q, req, res));
  }

  @Get('step') step(@Req() req: Request) { return this.svc.state(req); }
  @Post('prove') @HttpCode(200)
  prove(@Body(new ZodPipe(proveSchema)) b: z.infer<typeof proveSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) { this.limit(req); return this.svc.prove(req, res, b); }
  @Post('register') @HttpCode(200)
  register(@Body(new ZodPipe(registerSchema)) b: z.infer<typeof registerSchema>, @Req() req: Request, @Res({ passthrough: true }) res: Response) { this.limit(req); return this.svc.register(req, res, b); }
}
