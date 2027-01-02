/** What the identity server and the Master Console tell or ask SampTrek about a person (docs/COMPANY_SIGN_IN.md). */
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma, User } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { passwordBlocked } from '../auth/auth.controller';
import { AuthUser } from '../auth/auth.types';
import { OidcError, verifyJwt } from '../auth/oidc';
import { personId, SAMPLEDGE_SUSPENDED } from '../auth/sampledge';
import { sha256 } from '../common/crypto';
import { identityAccountsSchema, identityFindSchema, identityStateSchema, Person } from '../master/identity';
import { PrismaService } from '../prisma/prisma.service';
import { CompanyOidcService } from './company-oidc';

const LOGOUT_EVENT = 'http://schemas.openid.net/event/backchannel-logout';
const MAX_AGE = 120;
/** Someone found by SampTrek for a person: never a Super Admin, and never linked to another person. */
export type Account = Prisma.UserGetPayload<{ include: { organization: true; sampledge: true } }>;

@Injectable()
export class IdentityService {
  constructor(private readonly prisma: PrismaService, private readonly oidc: CompanyOidcService, private readonly audit: AuditService) {}

  /** The accounts linked to this person, and those with their confirmed email that are linked to nobody. */
  async accounts(person: string, email: string | null): Promise<Account[]> {
    const users = await this.prisma.user.findMany({
      where: { superAdmin: false, OR: [{ sampledge: { is: { person } } }, ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : [])] },
      include: { organization: true, sampledge: true }, orderBy: { createdAt: 'asc' }, take: 50,
    });
    return users.filter((u) => !u.sampledge || u.sampledge.person === person);
  }

  private async known(issuer: string) {
    if ((await this.oidc.row())?.issuer !== issuer) throw new BadRequestException('SampTrek is not connected to this identity server.');
  }

  async find(b: z.infer<typeof identityFindSchema>): Promise<z.infer<typeof identityAccountsSchema>> {
    await this.known(b.issuer);
    const person = personId(b.issuer, b.sub);
    const blocked = !!(await this.prisma.sampledgePerson.findUnique({ where: { id: person } }))?.blocked;
    return {
      accounts: (await this.accounts(person, b.email)).filter((u) => u.organization.status !== 'PENDING' && !passwordBlocked(u)).map((u) => ({
        id: u.id, client: u.organization.platformOwner ? null : { id: u.organization.id, name: u.organization.name },
        status: u.active && !blocked && (u.organization.platformOwner || u.organization.status === 'ACTIVE') ? 'active' as const : 'suspended' as const, linked: !!u.sampledge,
      })),
    };
  }

  /** Suspends someone everywhere, or lifts that. Whoever SampTrek itself deactivated stays so. */
  async state(by: AuthUser, b: z.infer<typeof identityStateSchema>) {
    await this.known(b.issuer);
    const id = personId(b.issuer, b.sub);
    const at = new Date(b.at);
    const before = await this.prisma.sampledgePerson.findUnique({ where: { id } });
    // The same message may come again after a lost answer, so an equal time counts too.
    const newest = async () => (await this.prisma.sampledgePerson.updateMany({ where: { id, at: { lte: at } }, data: { blocked: !b.active, at } })).count === 1;
    let applied = await newest();
    if (!applied && !before) {
      try { await this.prisma.sampledgePerson.create({ data: { id, blocked: !b.active, at } }); applied = true; } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
        applied = await newest();
      }
    }
    const links = await this.prisma.sampledgeLink.findMany({ where: { person: id }, select: { userId: true, user: { select: { organizationId: true } } } });
    if (applied) {
      // The block is saved first: a sign-in that did not see it yet is older than the time set here.
      if (!b.active) await this.end(id, links.map((l) => l.userId));
      if (!!before?.blocked === b.active) {
        for (const l of links) await this.audit.record({ organizationId: l.user.organizationId, actorId: by.id, action: b.active ? 'sampledge.reactivated' : 'sampledge.suspended', entityType: 'User', entityId: l.userId, detail: { byConsole: by.name } });
      }
    }
    return { ok: true as const, accounts: links.length };
  }

  private async end(person: string, userIds: string[]) {
    await this.prisma.sampledgeSession.deleteMany({ where: { person } });
    if (userIds.length) await this.prisma.user.updateMany({ where: { id: { in: userIds } }, data: { sessionsValidAfter: new Date() } });
  }

  /** The identity server says that a session, or all sessions of a person, ended. Throws when the message is not to be believed. */
  async loggedOut(token: string): Promise<void> {
    const row = await this.oidc.row();
    if (!row) throw new OidcError('Not set up');
    const c = verifyJwt(token, await this.oidc.keysFor(row.issuer, token), { issuer: row.issuer, audience: row.clientId }) as unknown as Record<string, unknown>;
    const now = Date.now() / 1000;
    if (typeof c.iat !== 'number' || c.iat < now - MAX_AGE || c.iat > now + MAX_AGE) throw new OidcError('Too old');
    if (!c.events || typeof (c.events as Record<string, unknown>)[LOGOUT_EVENT] !== 'object') throw new OidcError('Not a logout message');
    if ('nonce' in c) throw new OidcError('Not a logout message');
    if (typeof c.jti !== 'string' || !c.jti) throw new OidcError('No number');
    const sid = typeof c.sid === 'string' && c.sid ? c.sid : null;
    const sub = typeof c.sub === 'string' && c.sub ? c.sub : null;
    if (!sid && !sub) throw new OidcError('Names nobody');
    try { await this.prisma.companyOidcStep.create({ data: { id: `logout:${sha256(c.jti)}`, data: {}, expiresAt: new Date(Date.now() + 10 * 60_000) } }); } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new OidcError('Used before');
      throw e;
    }
    await this.prisma.sampledgeSession.deleteMany({ where: { ...(sid ? { sid } : {}), ...(sub ? { person: personId(row.issuer, sub) } : {}) } });
  }

  // ───────────── A free trial that starts with a Sampledge account ─────────────

  /** undefined: start the trial the usual way, with a password, because nobody can come in with a Sampledge account yet. */
  async person(p: Person | undefined): Promise<Person | { refused: string } | undefined> {
    const row = p && (await this.oidc.row());
    if (!p || !row?.enabled) return undefined;
    if (row.issuer !== p.issuer) return { refused: 'SampTrek is connected to another identity server than this person comes from.' };
    if ((await this.prisma.sampledgePerson.findUnique({ where: { id: personId(p.issuer, p.sub) } }))?.blocked) return { refused: SAMPLEDGE_SUSPENDED };
    return p;
  }

  async linkNew(tx: Prisma.TransactionClient, p: Person, u: Pick<User, 'id' | 'organizationId' | 'email'>) {
    await tx.sampledgeLink.create({ data: { userId: u.id, person: personId(p.issuer, p.sub), issuer: p.issuer, subject: p.sub, email: u.email } });
    await tx.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'sso.link', entityType: 'User', entityId: u.id, detail: { provider: 'sampledge', email: u.email, how: 'trial' } }, tx);
  }
}
