/**
 * SampConnect, the chat the Samp apps share (docs/SAMPCONNECT.md). Keeps each organisation, its staff and its plan dates
 * there in line with SampTrek, and opens it for a signed-in person with a one-use address. SampTrek never receives a message.
 */
import { Body, Controller, Get, HttpCode, HttpException, Injectable, Logger, Module, Post } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import type { ConnectOrg, Role } from '@prisma/client';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, STAFF } from '../auth/decorators';
import { decryptSecret, encryptSecret } from '../auth/totp';
import { config } from '../common/config';
import { sha256 } from '../common/crypto';
import { ZodPipe } from '../common/zod.pipe';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { subscriptionLive } from '../super-admin/entitlements';
import { ConnectError, connectRequest, findConnect, originOf, PartnerOrg, PartnerPerson, PartnerPersonResult } from './partner';

const MINUTE = 60_000;
const LEASE_MS = MINUTE;
const ORGS_PER_TICK = 50;
const PEOPLE_PER_CALL = 100;
const RETRY_PERSON_MS = 10 * MINUTE;
const FOUND_FOR_MS = 5 * MINUTE;
const TITLE: Partial<Record<Role, string>> = { ADMIN: 'Admin', PROJECT_MANAGER: 'Project manager', SALES: 'Sales', VIEWER: 'Viewer' };

const hash = (x: unknown) => sha256(JSON.stringify(x));
const sealKey = () => `integrations:${config.integrationsEncryptionKey}`;
const refuse = (status: number, code: string, message: string) => new HttpException({ statusCode: status, code, message }, status);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `link` names this address and key: another one means another SampConnect, so everything is sent again. */
interface Ready { base: string; key: string; link: string }

export const launchSchema = z.object({ view: z.enum(['embed', 'tab']) }).strict();

@Injectable()
export class SampConnectService {
  private readonly log = new Logger(SampConnectService.name);
  private running = false;
  private pausedUntil = 0;
  private found: { link: string; at: number; base: string } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
  ) {}

  private http: IntegrationsService['http'] = (url, init) => this.integrations.http(url, init);

  // ───────────── Connection ─────────────

  private async saved(): Promise<{ address: string; key: string; link: string } | null> {
    const { env } = await this.integrations.resolve(null, 'sampconnect');
    const address = env.SAMPCONNECT_URL?.trim();
    const key = env.SAMPCONNECT_PARTNER_KEY?.trim();
    return address && key ? { address, key, link: hash([address, key]) } : null;
  }

  private async ready(): Promise<Ready | null> {
    const s = await this.saved();
    if (!s) return null;
    if (this.found?.link !== s.link || Date.now() - this.found.at > FOUND_FOR_MS) {
      const { base } = await findConnect(this.http, s.address, s.key);
      this.found = { link: s.link, at: Date.now(), base };
    }
    return { base: this.found.base, key: s.key, link: s.link };
  }

  private call<T>(r: Ready, method: 'GET' | 'PUT' | 'POST', org: string, path: string, body?: unknown) {
    return connectRequest<T>(this.http, r.base, r.key, method, `/v1/partner/orgs/${encodeURIComponent(org)}${path}`, body);
  }

  // ───────────── Organisation, plan dates and people ─────────────

  private state(organizationId: string) {
    return this.prisma.connectOrg.upsert({ where: { organizationId }, create: { organizationId }, update: {} });
  }

  /** One server at a time looks after an organisation. Waits up to `patience` for its turn. */
  private async lease(organizationId: string, patience: number, run: () => Promise<void>) {
    const until = Date.now() + patience;
    for (;;) {
      const now = new Date();
      const got = await this.prisma.connectOrg.updateMany({ where: { organizationId, busyUntil: { lt: now } }, data: { busyUntil: new Date(now.getTime() + LEASE_MS) } });
      if (got.count) break;
      if (Date.now() >= until) return;
      await wait(200);
    }
    try {
      await run();
    } finally {
      await this.prisma.connectOrg.updateMany({ where: { organizationId }, data: { busyUntil: new Date(0) } });
    }
  }

  /** Sends what changed about this organisation. `person` limits people to one, and tries that one again at once. */
  async sync(organizationId: string, r: Ready, o: { person?: string; patience?: number } = {}): Promise<ConnectOrg> {
    await this.state(organizationId);
    await this.lease(organizationId, o.patience ?? 0, async () => {
      const s = await this.state(organizationId);
      if (!o.person && s.nextTryAt && s.nextTryAt > new Date()) return;
      try {
        const active = await this.sendOrg(s, r);
        if (active) {
          await this.sendPlan(organizationId, r);
          await this.sendPeople(organizationId, r, o.person);
        }
        await this.prisma.connectOrg.update({ where: { organizationId }, data: { ...(o.person ? {} : { checkedAt: new Date() }), attempts: 0, nextTryAt: null, error: null } });
      } catch (e) {
        if (!(e instanceof ConnectError)) throw e;
        if (e.status === 401) this.pausedUntil = Date.now() + 5 * MINUTE;
        const confirm = e.reason === 'company_confirmation';
        const error = confirm ? 'Waiting for a yes in the SampConnect Console: another Samp app has a company that looks the same (Partner links → Same company?).' : e.message;
        const attempts = s.attempts + 1;
        const minutes = confirm ? 2 : Math.min(60, 2 ** Math.min(attempts - 1, 6));
        if (s.error !== error) this.log.warn(`Organisation ${organizationId}: ${error}`);
        await this.prisma.connectOrg.update({ where: { organizationId }, data: { checkedAt: new Date(), attempts, nextTryAt: new Date(Date.now() + minutes * MINUTE), error } });
      }
    });
    return this.state(organizationId);
  }

  /** Makes the organisation in SampConnect or brings it up to date. False when it may not use SampConnect. */
  private async sendOrg(s: ConnectOrg, r: Ready): Promise<boolean> {
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: s.organizationId }, select: { name: true, status: true, platformOwner: true } });
    const active = org.platformOwner || org.status === 'ACTIVE';
    const same = s.link === r.link;
    if (!active && !(same && s.connectTenantId)) return false;
    const owner = await this.prisma.user.findFirst({ where: { organizationId: s.organizationId, role: 'ADMIN', ...(active ? { active: true } : {}) }, orderBy: { createdAt: 'asc' }, select: { id: true, email: true, name: true } });
    if (!owner) throw new ConnectError('The organisation has no active admin yet.');
    const body = {
      name: org.name.trim().slice(0, 120).padEnd(2, '.'),
      owner: { externalUserId: owner.id, email: owner.email, name: owner.name.trim().slice(0, 120) || owner.email },
      status: active ? 'active' : 'suspended',
    };
    const h = hash(body);
    if (same && s.orgHash === h && s.keySealed) return active;
    let made = await this.call<PartnerOrg>(r, 'PUT', s.organizationId, '', body);
    // The key comes only once. Without one that belongs to this organisation, ask for a new one.
    if (!made.moduleKey && !(same && s.keySealed && s.connectTenantId === made.tenantId)) made = await this.call<PartnerOrg>(r, 'PUT', s.organizationId, '', { ...body, issueModuleKey: true });
    await this.prisma.connectOrg.update({
      where: { organizationId: s.organizationId },
      data: { link: r.link, connectTenantId: made.tenantId, orgHash: h, ...(made.moduleKey ? { keySealed: encryptSecret(made.moduleKey.connectApiKey, sealKey()) } : {}), ...(same ? {} : { planHash: null }) },
    });
    if (!same) await this.prisma.connectPerson.updateMany({ where: { organizationId: s.organizationId }, data: { hash: '' } });
    return active;
  }

  private async sendPlan(organizationId: string, r: Ready) {
    const [s, sub] = await Promise.all([this.state(organizationId), this.prisma.subscription.findUnique({ where: { organizationId }, include: { plan: { select: { name: true } }, organization: { select: { platformOwner: true } } } })]);
    let endsAt: Date | null = null;
    if (sub && !sub.organization.platformOwner) {
      endsAt = sub.status === 'TRIAL' ? sub.trialEndsAt : sub.status === 'PAST_DUE' ? null : sub.endsAt;
      // Ended by hand before its date
      if (!subscriptionLive(sub) && (!endsAt || endsAt > new Date())) endsAt = sub.updatedAt;
    }
    const plan = { planName: (sub?.plan.name.trim() || 'SampTrek').slice(0, 80), endsAt: endsAt?.toISOString() ?? null };
    const h = hash(plan);
    if (s.planHash === h) return;
    await this.call(r, 'PUT', organizationId, '/plan', plan);
    await this.prisma.connectOrg.update({ where: { organizationId }, data: { planHash: h } });
  }

  /** Staff only: client and vendor portal users never get an account. */
  private async sendPeople(organizationId: string, r: Ready, only?: string) {
    const [users, known] = await Promise.all([
      this.prisma.user.findMany({ where: { organizationId, role: { in: STAFF }, ...(only ? { id: only } : {}) }, select: { id: true, email: true, name: true, role: true, active: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.connectPerson.findMany({ where: { organizationId, ...(only ? { userId: only } : {}) } }),
    ]);
    const before = new Map(known.map((k) => [k.userId, k]));
    const people = users.map((u): PartnerPerson => ({ externalUserId: u.id, email: u.email, name: u.name.trim().slice(0, 120) || u.email, title: TITLE[u.role] ?? null, role: u.role === 'ADMIN' ? 'admin' : 'member', status: u.active ? 'active' : 'deactivated' }));
    const here = new Set(users.map((u) => u.id));
    // Deleted here, or no longer staff
    for (const k of known) if (!here.has(k.userId)) people.push({ externalUserId: k.userId, email: k.email, name: k.name, title: null, role: 'member', status: 'removed' });
    const due = people.filter((p) => {
      const k = before.get(p.externalUserId);
      if (!k) return p.status === 'active';
      return k.hash !== hash(p) || (!!k.error && (!!only || Date.now() - k.updatedAt.getTime() > RETRY_PERSON_MS));
    });
    for (let i = 0; i < due.length; i += PEOPLE_PER_CALL) await this.sendSome(organizationId, r, due.slice(i, i + PEOPLE_PER_CALL));
  }

  private async sendSome(organizationId: string, r: Ready, people: PartnerPerson[]): Promise<void> {
    let results: PartnerPersonResult[];
    try {
      results = (await this.call<{ results?: PartnerPersonResult[] }>(r, 'PUT', organizationId, '/people', { people })).results ?? [];
    } catch (e) {
      // One wrong entry makes SampConnect refuse the whole list: send them one by one, so only that person fails.
      if (!(e instanceof ConnectError && e.status === 400)) throw e;
      if (people.length > 1) {
        for (const p of people) await this.sendSome(organizationId, r, [p]);
        return;
      }
      results = [{ externalUserId: people[0]!.externalUserId, userId: null, outcome: 'failed', error: e.message }];
    }
    const answers = new Map(results.map((x) => [x.externalUserId, x]));
    for (const p of people) {
      const a = answers.get(p.externalUserId);
      const error = a && a.outcome !== 'failed' ? null : (a?.error ?? 'SampConnect did not answer for this person.').slice(0, 300);
      const data = { email: p.email, name: p.name, hash: hash(p), error };
      await this.prisma.connectPerson.upsert({ where: { organizationId_userId: { organizationId, userId: p.externalUserId } }, create: { organizationId, userId: p.externalUserId, ...data }, update: data });
    }
  }

  // ───────────── Worker ─────────────

  @Interval(15_000)
  async scheduled() {
    if (process.env.SAMPCONNECT_SYNC_ENABLED === 'false') return;
    await this.tick().catch((e: Error) => this.log.warn(`SampConnect: ${e.message}`));
  }

  async tick() {
    if (this.running || Date.now() < this.pausedUntil) return;
    this.running = true;
    try {
      const r = await this.ready();
      if (!r) return;
      const states = new Map((await this.prisma.connectOrg.findMany({ select: { organizationId: true, checkedAt: true } })).map((s) => [s.organizationId, s.checkedAt]));
      const orgs = await this.prisma.organization.findMany({ select: { id: true, status: true, platformOwner: true } });
      const due = orgs
        .filter((o) => states.has(o.id) || o.platformOwner || o.status === 'ACTIVE')
        .map((o) => ({ id: o.id, at: states.get(o.id)?.getTime() ?? 0 }))
        .filter((o) => Date.now() - o.at >= MINUTE)
        .sort((a, b) => a.at - b.at)
        .slice(0, ORGS_PER_TICK);
      for (const o of due) {
        if (Date.now() < this.pausedUntil) break;
        await this.sync(o.id, r).catch((e: Error) => this.log.warn(`Organisation ${o.id}: ${e.message}`));
      }
    } finally {
      this.running = false;
    }
  }

  // ───────────── For people ─────────────

  /** Whether the button shows. An observing Super Admin and a "login as" session never see somebody else's chat. */
  async status(u: AuthUser) {
    return { on: !u.observing && !u.loginAsBy && !!(await this.saved()) };
  }

  async launch(u: AuthUser, view: 'embed' | 'tab'): Promise<{ url: string; origin: string }> {
    if (u.observing || u.loginAsBy) throw refuse(403, 'SAMPCONNECT_OWN_ONLY', 'SampConnect opens only for the person who signed in.');
    let r: Ready | null;
    try {
      r = await this.ready();
    } catch (e) {
      throw refuse(503, 'SAMPCONNECT_NOT_READY', (e as Error).message);
    }
    if (!r) throw refuse(503, 'SAMPCONNECT_OFF', 'SampConnect is not set up on this SampTrek yet.');
    // The first click works before the worker has run.
    const s = await this.sync(u.organizationId, r, { person: u.id, patience: 20_000 });
    const me = await this.prisma.connectPerson.findUnique({ where: { organizationId_userId: { organizationId: u.organizationId, userId: u.id } } });
    if (s.link !== r.link || !s.keySealed || !me || me.error || !me.hash) throw refuse(503, 'SAMPCONNECT_NOT_READY', me?.error ?? s.error ?? 'SampConnect is still being prepared for your organisation. Try again in a minute.');
    let url: string;
    try {
      ({ url } = await this.ticket(r, s, u.id, view));
    } catch (e) {
      if (!(e instanceof ConnectError)) throw e;
      throw refuse(503, 'SAMPCONNECT_NOT_READY', e.message);
    }
    const origin = originOf(url);
    if (!origin || !(origin.startsWith('https://') || (config.allowHttpRedirects && origin.startsWith('http://')))) throw refuse(503, 'SAMPCONNECT_NOT_READY', 'SampConnect did not return a valid address. Its administrator must set its public web address.');
    return { url, origin };
  }

  private async ticket(r: Ready, s: ConnectOrg, person: string, view: 'embed' | 'tab', again = false): Promise<{ url: string }> {
    const body = { user: { externalUserId: person }, view, deviceName: view === 'embed' ? 'SampTrek (inside the app)' : 'SampTrek', ...(view === 'embed' ? { mode: 'communication' } : {}) };
    try {
      return await connectRequest<{ url: string }>(this.http, r.base, decryptSecret(s.keySealed!, sealKey()), 'POST', '/v1/integration/launch', body);
    } catch (e) {
      // The organisation's key was replaced in SampConnect: ask for a new one, once.
      if (!(e instanceof ConnectError && e.status === 401) || again) throw e;
      await this.prisma.connectOrg.update({ where: { organizationId: s.organizationId }, data: { keySealed: null } });
      const fresh = await this.sync(s.organizationId, r, { person, patience: 20_000 });
      if (!fresh.keySealed) throw e;
      return this.ticket(r, fresh, person, view, true);
    }
  }
}

@Controller('sampconnect')
export class SampConnectController {
  constructor(private readonly connect: SampConnectService) {}

  @Get('status')
  status(@CurrentUser() u: AuthUser) {
    return this.connect.status(u);
  }

  @Post('launch')
  @HttpCode(200)
  launch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(launchSchema)) b: z.infer<typeof launchSchema>) {
    return this.connect.launch(u, b.view);
  }
}

@Module({ providers: [SampConnectService], controllers: [SampConnectController] })
export class SampConnectModule {}
