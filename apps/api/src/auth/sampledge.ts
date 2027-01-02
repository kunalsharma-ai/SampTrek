/** What the ordinary sign-in has to know about Sampledge accounts (docs/COMPANY_SIGN_IN.md). Signing in with one is in src/company-sign-in. */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { config } from '../common/config';
import { sha256 } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { decryptSecret } from './totp';

export const SAMPLEDGE_SUSPENDED = 'Your Sampledge account is suspended, so you cannot sign in. Ask Sampledge support for help.';
/** A person is the identity server's address and their number there, never an email. */
export const personId = (issuer: string, sub: string) => sha256(JSON.stringify([issuer, sub]));
export const companyUrl = (path: string) => `${config.publicBaseUrl}/api/v1/auth/company/${path}`;
/** Opens SampTrek with a Sampledge account, without a question when the person is signed in there. */
export const companyStartUrl = (email?: string) => `${companyUrl('start')}${email ? `?${new URLSearchParams({ login_hint: email })}` : ''}`;

/** Suspended in all applications at once: no way of signing in works, also not an old password. */
export async function sampledgeBlocked(db: PrismaService | Prisma.TransactionClient, userId: string): Promise<boolean> {
  const link = await db.sampledgeLink.findUnique({ where: { userId }, select: { person: true } });
  return !!link && !!(await db.sampledgePerson.findUnique({ where: { id: link.person } }))?.blocked;
}

/** Whether the session behind this token came from a Sampledge account and has ended there. */
export async function sampledgeEnded(prisma: PrismaService, token: { sl?: unknown }): Promise<boolean> {
  return typeof token.sl === 'string' && !(await prisma.sampledgeSession.findUnique({ where: { id: token.sl }, select: { id: true } }));
}

/** Ends the session here and gives the address that ends it on the identity server, or null. */
export async function endSampledgeSession(prisma: PrismaService, id: string): Promise<string | null> {
  const s = await prisma.sampledgeSession.findUnique({ where: { id } });
  await prisma.sampledgeSession.deleteMany({ where: { id } });
  if (!s?.logoutUrl) return null;
  const to = new URL(s.logoutUrl);
  to.searchParams.set('id_token_hint', decryptSecret(s.idToken, config.mfaEncryptionKey));
  to.searchParams.set('post_logout_redirect_uri', `${config.webOrigins[0] ?? ''}/login`);
  return to.toString();
}

export async function unlinkSampledge(prisma: PrismaService, audit: AuditService, o: { userId: string; organizationId: string; by: string }) {
  const user = await prisma.user.findFirst({ where: { id: o.userId, organizationId: o.organizationId }, include: { sampledge: true } });
  if (!user?.sampledge) throw new NotFoundException();
  if (!user.passwordSetAt) throw new BadRequestException('This account has no password of its own yet. Choose one first with “Forgot password?” on the sign-in page.');
  if (await sampledgeBlocked(prisma, user.id)) throw new BadRequestException('This person is suspended. The account cannot be disconnected until that ends.');
  await prisma.sampledgeLink.delete({ where: { userId: user.id } });
  await prisma.sampledgeSession.deleteMany({ where: { userId: user.id } });
  await audit.record({ organizationId: user.organizationId, actorId: o.by, action: 'sso.unlink', entityType: 'User', entityId: user.id, detail: { provider: 'sampledge', email: user.sampledge.email } });
}
