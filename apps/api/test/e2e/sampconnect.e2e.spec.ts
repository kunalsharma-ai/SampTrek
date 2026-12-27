import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '../../src/prisma/client';
import { IntegrationsHttp, IntegrationsService } from '../../src/integrations/integrations.service';
import { SampConnectService } from '../../src/sampconnect/sampconnect';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

const KEY = 'pk_samptrek_test';
type Call = { method: string; path: string; key: string; body: any };

/** Stands in for SampConnect: the partner API and the launch, as docs/samptrek-partner.md there describes them. */
class FakeConnect {
  calls: Call[] = [];
  product = 'samptrek';
  origins = ['http://localhost:3000'];
  prefix = '/api';
  orgs = new Map<string, { tenantId: string; key: string }>();
  fail: ((c: Call) => { status: number; body: unknown } | null) | null = null;
  private n = 0;

  http: IntegrationsHttp = async (url, init) => {
    const u = new URL(url);
    const c: Call = { method: init?.method ?? 'GET', path: u.pathname, key: (init?.headers?.Authorization ?? '').replace('Bearer ', ''), body: init?.body ? JSON.parse(init.body) : null };
    this.calls.push(c);
    const a = this.answer(c);
    return { status: a.status, text: async () => (typeof a.body === 'string' ? a.body : JSON.stringify(a.body)) };
  };

  private answer(c: Call): { status: number; body: unknown } {
    const failed = this.fail?.(c);
    if (failed) return failed;
    if (!c.path.startsWith(`${this.prefix}/v1/`)) return { status: 200, body: '<html></html>' };
    const path = c.path.slice(this.prefix.length + 3);
    if (path === '/integration/launch') {
      return [...this.orgs.values()].some((o) => o.key === c.key) ? { status: 200, body: { url: `https://connect.test/enter#${c.body.user.externalUserId}` } } : { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'no' } } };
    }
    if (c.key !== KEY) return { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'no' } } };
    if (path === '/partner/me') return { status: 200, body: { product: this.product, origins: this.origins, webUrl: 'https://connect.test' } };
    const [, , , id, what] = path.split('/');
    if (what === 'plan') return { status: 200, body: {} };
    if (what === 'people') return { status: 200, body: { results: c.body.people.map((p: any) => ({ externalUserId: p.externalUserId, userId: `c-${p.externalUserId}`, outcome: 'created', error: null })) } };
    const had = this.orgs.get(id!);
    const fresh = !had || c.body.issueModuleKey;
    const org = fresh ? { tenantId: had?.tenantId ?? `t-${id}`, key: `sk_samptrek_${++this.n}` } : had;
    this.orgs.set(id!, org);
    return { status: 200, body: { tenantId: org.tenantId, created: !had, moduleKey: fresh ? { connectApiKey: org.key, signingSecret: 'x' } : null } };
  }

  of(id: string, what = '') { return this.calls.filter((c) => c.method === 'PUT' && c.path === `${this.prefix}/v1/partner/orgs/${id}${what}`); }
}

describe('SampConnect (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let connect: SampConnectService;
  let fake: FakeConnect;
  let admin: ReturnType<typeof api>;
  let pm: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let ownerOrg: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;

  const save = () => admin.put('/integrations/settings/sampconnect', { values: { SAMPCONNECT_URL: 'https://connect.test', SAMPCONNECT_PARTNER_KEY: KEY } }).expect(200);
  /** The worker looks at an organisation once a minute; here it is always time. */
  const tick = async () => {
    await prisma.connectOrg.updateMany({ data: { checkedAt: null, nextTryAt: null } });
    await connect.tick();
  };

  beforeAll(async () => { ({ app, prisma } = await createApp()); });
  afterAll(async () => { await app.close(); });

  beforeEach(async () => {
    await resetDb(prisma);
    ownerOrg = await makeOrg(prisma, 'owner');
    await prisma.organization.update({ where: { id: ownerOrg.org.id }, data: { platformOwner: true } });
    tenant = await makeOrg(prisma, 'tenant');
    fake = new FakeConnect();
    app.get(IntegrationsService).http = fake.http;
    connect = app.get(SampConnectService);
    Object.assign(connect, { pausedUntil: 0, found: null });
    admin = api(app, await login(app, 'admin@owner.test'));
    pm = api(app, await login(app, 'project_manager@tenant.test'));
    other = api(app, await login(app, 'admin@tenant.test'));
  });

  it('is set up only by the server owner, and the key never comes back', async () => {
    await other.put('/integrations/settings/sampconnect', { values: {} }).expect(403);
    expect((await other.get('/integrations/settings').expect(200)).body.integrations.some((i: any) => i.kind === 'sampconnect')).toBe(false);
    expect((await pm.get('/sampconnect/status').expect(200)).body).toEqual({ on: false });
    expect((await pm.post('/sampconnect/launch', { view: 'embed' }).expect(503)).body.code).toBe('SAMPCONNECT_OFF');
    await connect.tick();
    expect(fake.calls).toHaveLength(0);

    const saved = await save();
    expect(JSON.stringify(saved.body)).not.toContain(KEY);
    expect((await pm.get('/sampconnect/status').expect(200)).body).toEqual({ on: true });
  });

  it('tests the address and key, and says when this SampTrek is not listed', async () => {
    await save();
    const test = async () => (await admin.post('/integrations/settings/sampconnect/test').expect(200)).body;
    expect(await test()).toMatchObject({ ok: true });
    fake.origins = [];
    expect((await test()).message).toContain('does not list http://localhost:3000');
    fake.product = 'sampbidx';
    expect((await test()).message).toContain('another Sampledge app');
    fake.fail = () => ({ status: 401, body: {} });
    expect(await test()).toMatchObject({ ok: false, message: expect.stringContaining('did not accept the key') });
  });

  it('sends organisations and staff once, then only what changed', async () => {
    const client = await prisma.client.create({ data: { organizationId: tenant.org.id, name: 'Portal client', code: 'PC', s2sSecret: 'x' } });
    await prisma.user.create({ data: { organizationId: tenant.org.id, email: 'portal@tenant.test', name: 'Portal', role: 'CLIENT_USER', clientId: client.id, passwordHash: 'x' } });
    await save();
    await tick();
    const id = tenant.org.id;
    expect(fake.of(id)[0]!.body).toMatchObject({ name: 'tenant', status: 'active', owner: { externalUserId: tenant.users.ADMIN!.id } });
    expect(fake.of(id, '/plan')[0]!.body).toEqual({ planName: 'SampTrek', endsAt: null });
    const people = fake.of(id, '/people')[0]!.body.people;
    expect(people.map((p: any) => [p.email, p.role, p.status])).toEqual([['admin@tenant.test', 'admin', 'active'], ['project_manager@tenant.test', 'member', 'active'], ['viewer@tenant.test', 'member', 'active']]);
    expect((await prisma.connectOrg.findUniqueOrThrow({ where: { organizationId: id } })).keySealed).not.toContain('sk_samptrek');

    fake.calls = [];
    await tick();
    expect(fake.calls.filter((c) => c.method === 'PUT')).toHaveLength(0);

    await prisma.user.update({ where: { id: tenant.users.VIEWER!.id }, data: { active: false } });
    await prisma.user.delete({ where: { id: tenant.users.PROJECT_MANAGER!.id } });
    await tick();
    expect(fake.of(id, '/people')).toHaveLength(1);
    expect(fake.of(id, '/people')[0]!.body.people.map((p: any) => [p.email, p.status])).toEqual([['viewer@tenant.test', 'deactivated'], ['project_manager@tenant.test', 'removed']]);

    fake.calls = [];
    await prisma.organization.update({ where: { id }, data: { status: 'SUSPENDED' } });
    await tick();
    expect(fake.of(id)[0]!.body.status).toBe('suspended');
  });

  it('sends the end of the plan, also when it was ended by hand', async () => {
    const plan = await prisma.plan.create({ data: { code: 'connect-test', name: 'Team', features: [], mobileFeatures: [] } });
    const endsAt = new Date(Date.now() + 86_400_000 * 30);
    await prisma.subscription.create({ data: { organizationId: tenant.org.id, planId: plan.id, endsAt } });
    await save();
    await tick();
    expect(fake.of(tenant.org.id, '/plan')[0]!.body).toEqual({ planName: 'Team', endsAt: endsAt.toISOString() });
    await prisma.subscription.update({ where: { organizationId: tenant.org.id }, data: { status: 'CANCELLED' } });
    await tick();
    expect(Date.parse(fake.of(tenant.org.id, '/plan')[1]!.body.endsAt)).toBeLessThanOrEqual(Date.now());
    await prisma.subscription.deleteMany({});
    await prisma.plan.delete({ where: { id: plan.id } });
  });

  it('opens for a person at once, before the worker has run', async () => {
    await save();
    const r = (await pm.post('/sampconnect/launch', { view: 'embed' }).expect(200)).body;
    expect(r).toEqual({ url: `https://connect.test/enter#${tenant.users.PROJECT_MANAGER!.id}`, origin: 'https://connect.test' });
    expect(fake.of(tenant.org.id, '/people')[0]!.body.people).toHaveLength(1);
    expect(fake.calls.at(-1)).toMatchObject({ path: '/api/v1/integration/launch', body: { view: 'embed', mode: 'communication' } });
    // The worker still sends everybody else
    await connect.tick();
    expect(fake.of(tenant.org.id, '/people')[1]!.body.people).toHaveLength(2);
  });

  it('gets a new organisation key when the old one was replaced', async () => {
    await save();
    await pm.post('/sampconnect/launch', { view: 'tab' }).expect(200);
    fake.orgs.get(tenant.org.id)!.key = 'replaced';
    await pm.post('/sampconnect/launch', { view: 'tab' }).expect(200);
    expect(fake.of(tenant.org.id).some((c) => c.body.issueModuleKey)).toBe(true);
  });

  it('says when a company waits for confirmation, and goes on by itself afterwards', async () => {
    await save();
    fake.fail = (c) => (c.method === 'PUT' && /orgs\/[^/]+$/.test(c.path) ? { status: 409, body: { error: { code: 'CONFLICT', message: 'x', details: { reason: 'company_confirmation' } } } } : null);
    const r = await pm.post('/sampconnect/launch', { view: 'embed' }).expect(503);
    expect(r.body.message).toContain('Same company?');
    fake.fail = null;
    await pm.post('/sampconnect/launch', { view: 'embed' }).expect(200);
  });

  it('one wrong person does not stop the others', async () => {
    await save();
    fake.fail = (c) => (c.path.endsWith('/people') && c.body.people.some((p: any) => p.email.startsWith('viewer')) ? { status: 400, body: { error: { code: 'VALIDATION', message: 'Bad email' } } } : null);
    await tick();
    const rows = await prisma.connectPerson.findMany({ where: { organizationId: tenant.org.id }, orderBy: { email: 'asc' } });
    expect(rows.map((x) => x.error)).toEqual([null, null, 'Bad email']);
  });

  it('never opens for portal users, an observing Super Admin or a "login as" session', async () => {
    await save();
    const client = await prisma.client.create({ data: { organizationId: tenant.org.id, name: 'Portal client', code: 'PC', s2sSecret: 'x' } });
    const staff = await prisma.user.findUniqueOrThrow({ where: { id: tenant.users.ADMIN!.id } });
    await prisma.user.create({ data: { organizationId: tenant.org.id, email: 'portal@tenant.test', name: 'Portal', role: 'CLIENT_USER', clientId: client.id, passwordHash: staff.passwordHash, passwordSetAt: new Date() } });
    const portal = api(app, await login(app, 'portal@tenant.test'));
    await portal.get('/sampconnect/status').expect(403);
    await portal.post('/sampconnect/launch', { view: 'embed' }).expect(403);
    const u = { id: tenant.users.ADMIN!.id, organizationId: tenant.org.id, role: 'ADMIN' as const, email: 'a', name: 'a' };
    for (const x of [{ ...u, loginAsBy: 'someone' }, { ...u, observing: { organizationId: 'x', name: 'x', homeOrganizationId: 'y' } }]) {
      expect(await connect.status(x)).toEqual({ on: false });
      await expect(connect.launch(x, 'embed')).rejects.toMatchObject({ status: 403 });
    }
  });
});
