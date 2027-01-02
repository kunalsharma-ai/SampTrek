/**
 * Sign-in of the Console Admin (docs/CONSOLE_ADMIN.md). A Super Admin opens it with their SampTrek session and gets an
 * account linked to them; other people get a console account with its own password. The console's cookie and signing key
 * are its own, and a console session opens nothing in a workspace.
 */
import {
  BadRequestException, CanActivate, ConflictException, createParamDecorator, ExecutionContext, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConsoleAdmin, ConsoleRole, ConsoleSettings } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import * as QRCode from 'qrcode';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { decryptSecret, encryptSecret, hashRecoveryCode, newRecoveryCodes, newTotpSecret, otpauthUrl, verifyTotp } from '../auth/totp';
import { config } from '../common/config';
import { randomToken, sha256 } from '../common/crypto';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { needForRoute, Permission, PERMISSION_KEYS, permissionsOf, ROLE_DEFAULTS, withNeeded } from './permissions';

export const CONSOLE_COOKIE = 'samptrek_console';
export const SETTINGS_ID = 'console';
const sessionSecret = () => `${config.jwtSecret}:console`;
const codeSecret = () => `${config.jwtSecret}:console-code`;
const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60_000;
const INVITE_HOURS = 72;
const LAUNCH_MS = 60_000;
const DUMMY_HASH = bcrypt.hashSync('nobody-has-this-password', 10);

/** Sign-in and link tries per network address; the account lock covers many addresses trying one account. */
export const consoleLimiter = new RateLimiter(30, 15 * 60_000);

export interface ConsoleUser { id: string; name: string; email: string; role: ConsoleRole; owner: boolean; superAdmin: boolean; twoStep: boolean; /** Came in through the Master Samp Console, where two-step sign-in was done. */ fromMaster: boolean; permissions: Permission[]; actor: AuthUser }
type Need = Permission | 'self' | 'any' | 'owner' | 'superAdmin';
type ConsoleRequest = Request & { consoleAdmin?: ConsoleUser; cookies?: Record<string, string> };

/** An entry in the audit log made from the console has this actor id. */
export const consoleActorId = (id: string) => (id.startsWith('master:') ? id : `console:${id}`);

const NEEDS = 'consoleNeeds';
/** The permission a console route needs; 'self' = any signed-in console admin, also before two-step setup; 'owner' = Owners only. */
export const ConsoleNeeds = (need: Exclude<Need, 'superAdmin'>) => SetMetadata(NEEDS, need);
export const CurrentConsoleAdmin = createParamDecorator((_d: unknown, ctx: ExecutionContext): ConsoleUser => ctx.switchToHttp().getRequest<ConsoleRequest>().consoleAdmin!);

@Injectable()
export class ConsoleAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly integrations: IntegrationsService,
  ) {}

  settings(): Promise<ConsoleSettings | null> {
    return this.prisma.consoleSettings.findUnique({ where: { id: SETTINGS_ID } });
  }

  async saveSupport(by: { id: string; name: string }, b: { ticketsOpen?: boolean; enquiriesOpen?: boolean; notifyEmail?: string | null }) {
    if (!(await this.settings())) throw new BadRequestException('A Super Admin has to open the Console Admin once first.');
    await this.prisma.consoleSettings.update({ where: { id: SETTINGS_ID }, data: b });
    await this.record(by, 'support_settings', 'ConsoleSettings', SETTINGS_ID, b);
    return { ok: true };
  }

  async ownerOrg(): Promise<string> {
    const id = await this.integrations.ownerId();
    if (!id) throw new NotFoundException('No organisation runs this server yet');
    return id;
  }

  /** The console's own actions go to the log of the organisation that runs the server, as Super Admin ones do. */
  async record(by: { id: string; name: string }, action: string, entityType: string, entityId: string, detail: object = {}) {
    await this.audit.record({ organizationId: await this.ownerOrg(), actorId: consoleActorId(by.id), action: `console.${action}`, entityType, entityId, detail: { ...detail, byConsole: by.name } });
  }

  // ───────────── Super Admins ─────────────

  /**
   * A signed-in Super Admin opens the console. The first time makes their account, as Owner; an invited account with the
   * same email becomes theirs, so nobody has two.
   */
  async open(by: AuthUser, res: Response) {
    return this.start(await this.linked(by), res);
  }
  private async linked(by: Pick<AuthUser, 'id' | 'name' | 'email'>): Promise<ConsoleAdmin> {
    // Of two first visits at once, the second finds the row already there.
    await this.prisma.consoleSettings.create({ data: { id: SETTINGS_ID } }).catch((e: { code?: string }) => { if (e.code !== 'P2002') throw e; });
    let a = await this.prisma.consoleAdmin.findUnique({ where: { userId: by.id } });
    if (!a) {
      const owner = { userId: by.id, role: 'OWNER' as const, permissions: PERMISSION_KEYS };
      const same = await this.prisma.consoleAdmin.findUnique({ where: { email: by.email } });
      if (same && (!same.active || same.userId)) throw new ForbiddenException('The console account with your email is not active. Ask another Owner.');
      a = same
        ? await this.prisma.consoleAdmin.update({ where: { id: same.id }, data: { ...owner, passwordHash: null, inviteHash: null, mfaSecret: null, mfaEnabledAt: null, mfaRecoveryCodes: [] } })
        : await this.prisma.consoleAdmin.create({ data: { ...owner, name: by.name, email: by.email } });
      await this.record(a, 'super_admin_linked', 'ConsoleAdmin', a.id, { email: a.email });
    }
    if (!a.active) throw new ForbiddenException('Your console account is not active. Ask another Owner.');
    return a;
  }

  // ───────────── Opened from the Master Samp Console (docs/MASTER_CONSOLE.md) ─────────────

  /** The Super Admin or console admin with this id, if they may open the console now. */
  private async launchAccount(id: string) {
    const a = await this.prisma.consoleAdmin.findFirst({ where: { id, userId: null } });
    if (a) return a.active ? { name: a.name, admin: () => Promise.resolve(a) } : null;
    const u = await this.prisma.user.findUnique({ where: { id }, include: { organization: { select: { platformOwner: true } } } });
    if (!u || !u.active || !u.superAdmin || !u.organization.platformOwner) return null;
    const own = await this.prisma.consoleAdmin.findFirst({ where: { OR: [{ userId: u.id }, { email: u.email }] } });
    return own && !own.active ? null : { name: u.name, admin: () => this.linked(u) };
  }

  /** An address that opens the console as this account, once, within a minute. */
  async launch(account: string, by: { id: string; name: string }): Promise<{ outcome: 'ready'; url: string } | { outcome: 'refused'; message: string }> {
    const found = await this.launchAccount(account);
    if (!found) return { outcome: 'refused', message: 'This account does not exist or is not active in SampTrek.' };
    const code = randomToken(32);
    await this.prisma.consoleLaunch.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.consoleLaunch.create({ data: { id: sha256(code), account, openedBy: by.name, expiresAt: new Date(Date.now() + LAUNCH_MS) } });
    await this.recordMaster(by.id, 'launch_asked', account, `Master Console: ${by.name}`, found.name);
    return { outcome: 'ready', url: `${config.webOrigins[0] ?? ''}/console/open#${code}` };
  }

  async useLaunch(code: string, res: Response) {
    const id = sha256(code);
    const row = await this.prisma.consoleLaunch.findUnique({ where: { id } });
    // Deleting it is what uses it, so of two tries at once only one goes on.
    const used = row && (await this.prisma.consoleLaunch.deleteMany({ where: { id } })).count === 1 && row.expiresAt.getTime() > Date.now();
    const found = used ? await this.launchAccount(row.account) : null;
    if (!row || !found) throw new UnauthorizedException('This address was already used or is older than a minute. Open the console again from the Master Console.');
    const a = await found.admin();
    await this.recordMaster('launch', 'launch_opened', a.id, `Master Console: ${row.openedBy}`, a.name);
    return this.start(a, res, true);
  }

  private async recordMaster(id: string, action: string, entityId: string, byConsole: string, account: string) {
    await this.audit.record({ organizationId: await this.ownerOrg(), actorId: `master:${id}`, action: `console.${action}`, entityType: 'ConsoleAdmin', entityId, detail: { account, byConsole } });
  }

  // ───────────── Signing in ─────────────

  limit(ip: string | undefined) {
    if (!consoleLimiter.hit(ip ?? '?').ok) throw new HttpException('Too many tries from your network. Wait 15 minutes, then try again.', HttpStatus.TOO_MANY_REQUESTS);
  }

  private async failed(a: ConsoleAdmin, message: string): Promise<never> {
    const { failures } = await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { failures: { increment: 1 } } });
    if (failures >= MAX_FAILURES) {
      await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { failures: 0, lockedUntil: new Date(Date.now() + LOCK_MS) } });
      await this.record(a, 'locked', 'ConsoleAdmin', a.id);
    }
    throw new UnauthorizedException(message);
  }
  private assertUnlocked(a: ConsoleAdmin) {
    if (a.lockedUntil && a.lockedUntil.getTime() > Date.now()) throw new UnauthorizedException('Too many wrong tries. This account is locked for up to 15 minutes.');
  }

  async login(email: string, password: string, res: Response) {
    const a = await this.prisma.consoleAdmin.findUnique({ where: { email } });
    const ok = await bcrypt.compare(password, a?.passwordHash ?? DUMMY_HASH);
    if (!a || !a.active || !a.passwordHash) throw new UnauthorizedException('Wrong email or password');
    this.assertUnlocked(a);
    if (!ok) return this.failed(a, 'Wrong email or password');
    if (a.mfaEnabledAt) return { codeRequired: true, token: await this.jwt.signAsync({ sub: a.id, at: Date.now() }, { secret: codeSecret(), expiresIn: '5m' }) };
    return this.start(a, res);
  }

  async loginCode(token: string, input: { code?: string; recoveryCode?: string }, res: Response) {
    const p = await this.jwt.verifyAsync<{ sub: string; at: number }>(token, { secret: codeSecret() }).catch(() => null);
    const a = p && (await this.prisma.consoleAdmin.findUnique({ where: { id: p.sub } }));
    if (!p || !a || !a.active || (a.sessionsValidAfter && p.at <= a.sessionsValidAfter.getTime())) throw new UnauthorizedException('This sign-in took too long. Sign in again.');
    await this.checkCode(a, input);
    return this.start(a, res);
  }

  /** Codes and recovery codes each work once; wrong ones count towards the lock. */
  async checkCode(a: ConsoleAdmin, input: { code?: string; recoveryCode?: string }) {
    this.assertUnlocked(a);
    if (!a.mfaSecret) throw new BadRequestException('Two-step sign-in is not on');
    if (input.code) {
      const step = verifyTotp(decryptSecret(a.mfaSecret, config.mfaEncryptionKey), input.code, a.mfaLastStep);
      if (step !== null && (await this.prisma.consoleAdmin.updateMany({ where: { id: a.id, OR: [{ mfaLastStep: null }, { mfaLastStep: { lt: step } }] }, data: { mfaLastStep: step } })).count) return;
    } else if (input.recoveryCode) {
      const h = hashRecoveryCode(input.recoveryCode);
      const codes = a.mfaRecoveryCodes;
      if (codes.includes(h) && (await this.prisma.consoleAdmin.updateMany({ where: { id: a.id, mfaRecoveryCodes: { equals: codes } }, data: { mfaRecoveryCodes: codes.filter((c) => c !== h) } })).count) return;
    }
    await this.failed(a, 'That code is not right, or it was already used.');
  }

  private async start(a: ConsoleAdmin, res: Response, fromMaster = false) {
    const hours = (await this.settings())?.sessionHours ?? 12;
    const token = await this.jwt.signAsync({ sub: a.id, at: Date.now(), ...(fromMaster ? { fromMaster } : {}) }, { secret: sessionSecret(), expiresIn: `${hours}h` });
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { lastLoginAt: new Date(), failures: 0, lockedUntil: null } });
    await this.record(a, 'sign_in', 'ConsoleAdmin', a.id);
    res.cookie(CONSOLE_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: hours * 3_600_000, path: '/' });
    return { ok: true };
  }
  signOut(res: Response) {
    res.clearCookie(CONSOLE_COOKIE, { path: '/' });
    return { ok: true };
  }

  async read(req: ConsoleRequest): Promise<ConsoleUser> {
    const token = req.cookies?.[CONSOLE_COOKIE];
    const p = token ? await this.jwt.verifyAsync<{ sub: string; at: number; fromMaster?: boolean }>(token, { secret: sessionSecret() }).catch(() => null) : null;
    // Loaded each time, so a deactivated admin or a changed permission counts at once.
    const a = p && (await this.prisma.consoleAdmin.findUnique({ where: { id: p.sub } }));
    const ended = () => new UnauthorizedException('Sign in to the Console Admin');
    if (!p || !a || !a.active || (a.sessionsValidAfter && p.at <= a.sessionsValidAfter.getTime())) throw ended();
    const organizationId = await this.ownerOrg();
    let twoStep = !!a.mfaEnabledAt;
    let actorId = consoleActorId(a.id);
    if (a.userId) {
      // Signed out everywhere, deactivated or no longer Super Admin in SampTrek: the console closes too.
      const x = await this.prisma.user.findUnique({ where: { id: a.userId }, include: { organization: { select: { platformOwner: true } } } });
      if (!x || !x.active || !x.superAdmin || !x.organization.platformOwner || (x.sessionsValidAfter && p.at <= x.sessionsValidAfter.getTime())) throw ended();
      twoStep = !!x.mfaEnabledAt;
      actorId = x.id;
    }
    const actor: AuthUser = { id: actorId, organizationId, role: 'ADMIN', email: a.email, name: a.name, superAdmin: true };
    return { id: a.id, name: a.name, email: a.email, role: a.role, owner: a.role === 'OWNER', superAdmin: !!a.userId, twoStep, fromMaster: !!p.fromMaster, permissions: permissionsOf(a), actor };
  }

  /** Signed in, two-step sign-in where it is required, and the permission. */
  async check(req: ConsoleRequest, need: Need): Promise<ConsoleUser> {
    const user = await this.read(req);
    if (need === 'self') return user;
    if (!user.twoStep && !user.fromMaster && (await this.settings())?.twoStepRequired) throw new ForbiddenException({ statusCode: 403, code: 'CONSOLE_TWO_STEP', message: 'Turn on two-step sign-in to continue.' });
    const ok = need === 'any' || (need === 'owner' ? user.owner : need === 'superAdmin' ? user.superAdmin : user.permissions.includes(need));
    if (!ok) throw new ForbiddenException(need === 'superAdmin' ? 'Only a Super Admin of SampTrek can do this' : 'Your console access does not include this');
    return user;
  }

  /**
   * A Super Admin route reached through the console (bootstrap.ts sends /console/manage/* there), called by auth.guard.ts.
   * The same controllers and services answer, with the permission each route needs.
   */
  async allowManage(req: ConsoleRequest & { user?: AuthUser }, routePath: string): Promise<true> {
    const need = needForRoute(req.method, routePath);
    const user = await this.check(req, need);
    // The people who run SampTrek are managed only by its Super Admins, so console access can never become Super Admin access.
    if (!user.superAdmin && !['GET', 'HEAD'].includes(req.method)) {
      if (req.body && typeof req.body === 'object' && 'superAdmin' in req.body) throw new ForbiddenException('Only a Super Admin of SampTrek can do this');
      const id = req.params.id as string | undefined;
      const orgId = !id ? null : /\/organizations\/:id/.test(routePath) ? id : /\/users\/:id/.test(routePath) ? (await this.prisma.user.findUnique({ where: { id }, select: { organizationId: true } }))?.organizationId : null;
      if (orgId && orgId === user.actor.organizationId) throw new ForbiddenException('The organisation that runs SampTrek is managed by its Super Admins');
    }
    req.user = user.actor;
    return true;
  }

  // ───────────── My account ─────────────

  /** A Super Admin has no second password or authenticator here: both are the ones of their SampTrek account. */
  private async own(u: ConsoleUser) {
    if (u.superAdmin) throw new BadRequestException('You sign in with your SampTrek account. Change your password and two-step sign-in there.');
    return this.prisma.consoleAdmin.findUniqueOrThrow({ where: { id: u.id } });
  }

  async changePassword(u: ConsoleUser, current: string, next: string, res: Response) {
    const a = await this.own(u);
    this.assertUnlocked(a);
    if (!a.passwordHash || !(await bcrypt.compare(current, a.passwordHash))) return this.failed(a, 'Your current password is not right');
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { passwordHash: await bcrypt.hash(next, 10), sessionsValidAfter: new Date(Date.now() - 1) } });
    await this.record(a, 'password_changed', 'ConsoleAdmin', a.id);
    return this.start(a, res);
  }

  async twoStepSetup(u: ConsoleUser) {
    const a = await this.own(u);
    if (a.mfaEnabledAt) throw new BadRequestException('Two-step sign-in is already on');
    const secret = newTotpSecret();
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { mfaPendingSecret: encryptSecret(secret, config.mfaEncryptionKey) } });
    return { secret, qrSvg: await QRCode.toString(otpauthUrl(secret, a.email, 'SampTrek Console'), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
  }
  async twoStepEnable(u: ConsoleUser, code: string) {
    const a = await this.own(u);
    if (a.mfaEnabledAt || !a.mfaPendingSecret) throw new BadRequestException('Start the setup first');
    const step = verifyTotp(decryptSecret(a.mfaPendingSecret, config.mfaEncryptionKey), code);
    if (step === null) throw new BadRequestException('That code is not right. Check the time on your phone and try the newest code.');
    const codes = newRecoveryCodes();
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { mfaSecret: a.mfaPendingSecret, mfaPendingSecret: null, mfaEnabledAt: new Date(), mfaLastStep: step, mfaRecoveryCodes: codes.map(hashRecoveryCode) } });
    await this.record(a, 'two_step_on', 'ConsoleAdmin', a.id);
    return { recoveryCodes: codes };
  }
  async twoStepDisable(u: ConsoleUser, body: { password: string; code: string }) {
    const a = await this.own(u);
    if ((await this.settings())?.twoStepRequired) throw new BadRequestException('Everyone in the Console Admin must use two-step sign-in, so it cannot be turned off');
    this.assertUnlocked(a);
    if (!a.passwordHash || !(await bcrypt.compare(body.password, a.passwordHash))) return this.failed(a, 'Your password is not right');
    await this.checkCode(a, { code: body.code });
    await this.clearTwoStep(a.id);
    await this.record(a, 'two_step_off', 'ConsoleAdmin', a.id);
    return { ok: true };
  }
  private clearTwoStep(id: string) {
    return this.prisma.consoleAdmin.update({ where: { id }, data: { mfaSecret: null, mfaPendingSecret: null, mfaEnabledAt: null, mfaLastStep: null, mfaRecoveryCodes: [] } });
  }

  // ───────────── Admins (Owners only) ─────────────

  async admins() {
    const rows = await this.prisma.consoleAdmin.findMany({ orderBy: [{ active: 'desc' }, { name: 'asc' }] });
    const linked = await this.prisma.user.findMany({ where: { id: { in: rows.map((a) => a.userId).filter((x): x is string => !!x) }, mfaEnabledAt: { not: null } }, select: { id: true } });
    const mfa = new Set(linked.map((x) => x.id));
    return rows.map((a) => ({
      id: a.id, name: a.name, email: a.email, role: a.role, permissions: permissionsOf(a), active: a.active, superAdmin: !!a.userId, invited: !a.userId && !a.passwordHash, twoStep: a.userId ? mfa.has(a.userId) : !!a.mfaEnabledAt, lastLoginAt: a.lastLoginAt, createdAt: a.createdAt,
    }));
  }

  private async newLink(id: string) {
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + INVITE_HOURS * 3_600_000);
    await this.prisma.consoleAdmin.update({ where: { id }, data: { inviteHash: sha256(token), inviteExpiresAt: expiresAt } });
    return { url: `${config.webOrigins[0] ?? ''}/console/welcome#${token}`, expiresAt };
  }

  async invite(u: ConsoleUser, b: { name: string; email: string; role: ConsoleRole; permissions?: Permission[] }) {
    if (await this.prisma.consoleAdmin.findUnique({ where: { email: b.email } })) throw new ConflictException('There is already a console admin with that email');
    const a = await this.prisma.consoleAdmin.create({ data: { name: b.name, email: b.email, role: b.role, permissions: withNeeded(b.role === 'OWNER' ? PERMISSION_KEYS : b.permissions ?? ROLE_DEFAULTS[b.role]) } });
    await this.record(u, 'admin_invite', 'ConsoleAdmin', a.id, { email: a.email, role: a.role });
    return { id: a.id, link: await this.newLink(a.id) };
  }

  /** A new one-time link, for someone who lost their password or phone: two-step sign-in starts again too. */
  async resetAccess(u: ConsoleUser, id: string) {
    const a = await this.other(u, id);
    if (a.userId) throw new BadRequestException('This Super Admin signs in with their SampTrek account. Reset their access there.');
    await this.clearTwoStep(a.id);
    await this.prisma.consoleAdmin.update({ where: { id }, data: { passwordHash: null, sessionsValidAfter: new Date(), failures: 0, lockedUntil: null } });
    await this.record(u, 'admin_reset', 'ConsoleAdmin', id, { email: a.email });
    return { name: a.name, email: a.email, link: await this.newLink(id) };
  }

  private async other(u: ConsoleUser, id: string) {
    const a = await this.prisma.consoleAdmin.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Console admin not found');
    if (a.id === u.id) throw new BadRequestException('Another Owner has to change your own access');
    return a;
  }

  /** Nobody can change their own access, so the Owner making the change always remains. */
  async updateAdmin(u: ConsoleUser, id: string, b: { name?: string; role?: ConsoleRole; permissions?: Permission[]; active?: boolean }) {
    const a = await this.other(u, id);
    if (a.userId && !u.superAdmin) throw new ForbiddenException('Only a Super Admin of SampTrek can change the access of a Super Admin');
    const role = b.role ?? a.role;
    const permissions = withNeeded(role === 'OWNER' ? PERMISSION_KEYS : b.permissions ?? (b.role && b.role !== a.role ? ROLE_DEFAULTS[role] : permissionsOf(a)));
    await this.prisma.consoleAdmin.update({ where: { id }, data: { name: b.name, role, permissions, active: b.active, ...(b.active === false ? { sessionsValidAfter: new Date(), inviteHash: null } : {}) } });
    await this.record(u, 'admin_update', 'ConsoleAdmin', id, { email: a.email, ...b, previous: { role: a.role, permissions: permissionsOf(a), active: a.active } });
    return { ok: true };
  }

  async acceptInvite(token: string, password: string, res: Response) {
    const passwordHash = await bcrypt.hash(password, 10);
    const inviteHash = sha256(token);
    const a = await this.prisma.consoleAdmin.findFirst({ where: { inviteHash, active: true, inviteExpiresAt: { gt: new Date() } } });
    // Written only while the link is still unused, so it works once.
    if (!a || !(await this.prisma.consoleAdmin.updateMany({ where: { id: a.id, inviteHash }, data: { passwordHash, inviteHash: null, inviteExpiresAt: null } })).count) throw new BadRequestException('This link was already used or is too old. Ask an Owner for a new one.');
    await this.record(a, 'password_chosen', 'ConsoleAdmin', a.id);
    return this.start(a, res);
  }
}

/** Every route of the console passes here. A route without @ConsoleNeeds is refused. */
@Injectable()
export class ConsoleGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: ConsoleAuthService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const need = this.reflector.getAllAndOverride<Need | undefined>(NEEDS, [ctx.getHandler(), ctx.getClass()]);
    if (!need) throw new ForbiddenException('This is not open to console admins');
    const req = ctx.switchToHttp().getRequest<ConsoleRequest>();
    req.consoleAdmin = await this.auth.check(req, need);
    return true;
  }
}
