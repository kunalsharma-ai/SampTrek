import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Organization, User } from '@prisma/client';
import { Request, Response } from 'express';
import { config } from '../common/config';
import { PrismaService } from '../prisma/prisma.service';
import { BLOCK_MESSAGE } from '../super-admin/entitlements';
import { SAMPLEDGE_SUSPENDED, sampledgeBlocked } from './sampledge';
import { switches } from '../switches/switches';

/** Cookie that carries the in-between token when sign-in came back from Google, Microsoft or Zoho. */
export const MFA_COOKIE = 'projexa_mfa';
/** The short-lived token between the first step and the code uses its own key, so it can never pass as a session. */
const mfaTokenSecret = () => `${config.jwtSecret}:mfa-step`;
const secure = () => process.env.NODE_ENV === 'production';

export const homeOf = (role: string) => (role === 'CLIENT_USER' ? '/portal/client' : role === 'VENDOR_USER' ? '/portal/vendor' : '/');

@Injectable()
export class SessionService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * `method` is recorded with the sign-in in the audit log (e.g. "sampconnect" for one-click opening).
   * `renew` is for someone who is signed in already.
   * `sampledge` is the SampledgeSession this one belongs to and ends with.
   */
  async start(user: User & { organization: Organization }, res: Response, opts: { method?: string; sampledge?: string; renew?: boolean } = {}) {
    // Taken before the checks, so whatever ends this person's sessions in the meantime ends this one too.
    const at = Date.now();
    // Super Admin: organisations waiting for approval or paused cannot sign in (docs/SUPER_ADMIN.md).
    if (!user.organization.platformOwner && user.organization.status !== 'ACTIVE') {
      throw new UnauthorizedException(user.organization.status === 'PENDING' ? BLOCK_MESSAGE.ORG_PENDING : BLOCK_MESSAGE.ORG_SUSPENDED);
    }
    // The switches of the Master Console. A fresh session for someone who is signed in is no new sign-in.
    if (!opts.renew) switches.refuseSignIn(user);
    if (await sampledgeBlocked(this.prisma, user.id)) throw new UnauthorizedException(SAMPLEDGE_SUSPENDED);
    let returnTo: string | null = null;
    if (opts.sampledge) {
      const where = { id: opts.sampledge, expiresAt: { gt: new Date() } };
      const { count } = await this.prisma.sampledgeSession.updateMany({ where, data: { userId: user.id, expiresAt: new Date(at + 12 * 3600 * 1000) } });
      const row = count ? await this.prisma.sampledgeSession.findUnique({ where: { id: opts.sampledge } }) : null;
      if (!row) throw new UnauthorizedException('This sign-in took too long or has ended. Sign in again.');
      returnTo = row.returnTo;
    }
    // `at` is the sign-in time in milliseconds: `iat` only has seconds, so a session started in the
    // same second as "sign out everywhere" or a suspension would otherwise survive it.
    const token = await this.jwt.signAsync({ sub: user.id, org: user.organizationId, at, ...(opts.sampledge ? { sl: opts.sampledge } : {}) }, { secret: config.jwtSecret, expiresIn: '12h' });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), previousLoginAt: user.lastLoginAt ?? new Date(0) } });
    // Super Admin → Activity shows sign-ins too.
    await this.prisma.auditEvent.create({ data: { organizationId: user.organizationId, actorId: user.id, action: 'auth.sign_in', entityType: 'User', entityId: user.id, ...(opts.method ? { detail: { method: opts.method } } : {}) } });
    res.cookie(config.cookieName, token, { httpOnly: true, sameSite: 'lax', secure: secure(), maxAge: 12 * 3600 * 1000, path: '/' });
    res.clearCookie(MFA_COOKIE, { path: '/' });
    return {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      home: returnTo ?? homeOf(user.role),
      organization: { id: user.organization.id, name: user.organization.name, slug: user.organization.slug },
    };
  }

  /** The SampledgeSession of a signed-in request, so a fresh session after a password change still ends with it. */
  async sampledgeOf(req: Request): Promise<string | undefined> {
    const token = req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : (req as Request & { cookies?: Record<string, string> }).cookies?.[config.cookieName];
    return (await this.jwt.verifyAsync<{ sl?: string }>(token ?? '', { secret: config.jwtSecret }).catch(() => null))?.sl;
  }

  /** `via` carries how the first step happened (e.g. "sampconnect") to the sign-in after the code. */
  mfaToken(userId: string, via?: string, sampledge?: string) {
    return this.jwt.signAsync({ sub: userId, purpose: 'mfa', ...(via ? { via } : {}), ...(sampledge ? { sl: sampledge } : {}) }, { secret: mfaTokenSecret(), expiresIn: '5m' });
  }

  /** For SSO: the code step continues on the sign-in page, which sends this cookie back. */
  setMfaCookie(res: Response, token: string) {
    res.cookie(MFA_COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: secure(), maxAge: 5 * 60 * 1000, path: '/' });
  }

  async readMfaToken(token: string | undefined): Promise<string> {
    return (await this.readMfaStep(token)).sub;
  }

  async readMfaStep(token: string | undefined): Promise<{ sub: string; via?: string; sl?: string }> {
    try {
      if (!token) throw new Error('missing');
      const p = await this.jwt.verifyAsync<{ sub: string; purpose?: string; via?: string; sl?: string }>(token, { secret: mfaTokenSecret() });
      if (p.purpose !== 'mfa') throw new Error('wrong token');
      return { sub: p.sub, ...(typeof p.via === 'string' ? { via: p.via } : {}), ...(typeof p.sl === 'string' ? { sl: p.sl } : {}) };
    } catch {
      throw new UnauthorizedException('This sign-in took too long. Sign in again.');
    }
  }
}
