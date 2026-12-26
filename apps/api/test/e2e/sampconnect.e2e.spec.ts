import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '../../src/prisma/client';
import { SampConnectService } from '../../src/sampconnect/sampconnect.service';
import { api, createApp, login, makeOrg, resetDb, saveIntegration } from './helpers';
import { FakeSampConnect } from './sampconnect-fixture';

describe('SampConnect chat (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let svc: SampConnectService;
  const fake = new FakeSampConnect();
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  let superAdmin: ReturnType<typeof api>;
  let tAdmin: ReturnType<typeof api>;
  let tPm: ReturnType<typeof api>;
  let tViewer: ReturnType<typeof api>;

  const configure = (values: Record<string, string> = {}) =>
    saveIntegration(prisma, owner.org.id, 'sampconnect', { SAMPCONNECT_PARTNER_URL: fake.base, SAMPCONNECT_PARTNER_KEY: 'pk_samptrek_test', SAMPCONNECT_ENABLED: 'on', ...values });

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    svc = app.get(SampConnectService);
    fake.install();
    await resetDb(prisma);
    owner = await makeOrg(prisma, 'sc-owner');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true, name: 'Ravi' } });
    tenant = await makeOrg(prisma, 'sc-tenant');
    superAdmin = api(app, await login(app, owner.users.ADMIN.email));
    tAdmin = api(app, await login(app, tenant.users.ADMIN.email));
    tPm = api(app, await login(app, tenant.users.PROJECT_MANAGER.email));
    tViewer = api(app, await login(app, tenant.users.VIEWER.email));
  });
  afterAll(async () => {
    fake.uninstall();
    await app.close();
  });
  beforeEach(() => SampConnectService.launchLimiter.reset());

  it('without the server setting the chat is OFF and launch says so plainly', async () => {
    expect((await tPm.get('/sampconnect/chat/status').expect(200)).body).toMatchObject({ state: 'OFF', message: 'SampConnect is not set up on this SampTrek yet.' });
    const r = await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(503);
    expect(r.body.code).toBe('SAMPCONNECT_OFF');
    expect(fake.calls).toHaveLength(0);
  });

  it('the setting is server-only and Test asks SampConnect who the key belongs to', async () => {
    await tAdmin.put('/integrations/settings/sampconnect', { values: { SAMPCONNECT_PARTNER_URL: fake.base, SAMPCONNECT_PARTNER_KEY: 'x' } }).expect(403);
    await superAdmin.put('/integrations/settings/sampconnect', { values: { SAMPCONNECT_PARTNER_URL: fake.base, SAMPCONNECT_PARTNER_KEY: 'pk_samptrek_test' } }).expect(200);
    const t = (await superAdmin.post('/integrations/settings/sampconnect/test').expect(200)).body;
    expect(t).toMatchObject({ ok: true });
    expect(t.message).toContain('Connected to SampConnect');
    // The key is sealed and never shown again.
    const list = (await superAdmin.get('/integrations/settings').expect(200)).body;
    expect(JSON.stringify(list)).not.toContain('pk_samptrek_test');
  });

  it('the minute job makes each organisation once, seals the module key and is idempotent', async () => {
    fake.reset();
    await configure();
    const first = await svc.runOnce();
    expect(first.provisioned).toBe(2);
    expect(fake.orgs.get(tenant.org.id)).toMatchObject({ name: 'sc-tenant', status: 'active', owner: tenant.users.ADMIN.id });
    const s = await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: tenant.org.id } });
    expect(s.provisionStatus).toBe('READY');
    expect(s.moduleKey).toBeTruthy();
    expect(s.moduleKey).not.toContain('sk_samptrek_');
    // Owner and staff got accounts; the Super Admin joined the tenant as a guest with a direct chat to its admin.
    const people = fake.orgs.get(tenant.org.id)!.people;
    expect(people.get(tenant.users.ADMIN.id)).toMatchObject({ role: 'admin', status: 'active', title: 'Admin' });
    expect(people.get(tenant.users.PROJECT_MANAGER.id)).toMatchObject({ role: 'member', title: 'Project manager' });
    expect(people.get(`operator:${owner.users.ADMIN.id}`)).toMatchObject({ role: 'guest', name: 'Ravi (SampTrek Console)', title: 'SampTrek Console', dmWith: [tenant.users.ADMIN.id] });
    // No guests in the server owner's own organisation: the Super Admin is a member there.
    expect(fake.orgs.get(owner.org.id)!.people.get(`operator:${owner.users.ADMIN.id}`)).toBeUndefined();
    expect(fake.orgs.get(owner.org.id)!.people.get(owner.users.ADMIN.id)).toMatchObject({ role: 'admin' });
    // Plan dates went with it (no subscription = no end date).
    expect(fake.orgs.get(tenant.org.id)!.plan).toEqual({ planName: 'SampTrek', endsAt: null });

    // A second pass a minute later sends nothing that did not change.
    const calls = fake.calls.length;
    await svc.runOnce(new Date(Date.now() + 61_000));
    expect(fake.calls.slice(calls).filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('a failure backs off 1, 2, 4 … minutes and Retry tries again at once', async () => {
    const extra = await makeOrg(prisma, 'sc-failing');
    fake.failures.push({ re: new RegExp(`/v1/partner/orgs/${extra.org.id}$`), status: 500, body: { error: { code: 'INTERNAL', message: 'SampConnect is down' } } });
    const now = new Date();
    await svc.runOnce(now);
    let s = await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: extra.org.id } });
    expect(s).toMatchObject({ provisionStatus: 'FAILED', provisionAttempts: 1, provisionError: 'SampConnect is down' });
    expect(s.provisionNextAt!.getTime() - now.getTime()).toBe(60_000);
    await svc.runOnce(new Date(now.getTime() + 30_000)); // not due yet
    expect((await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: extra.org.id } })).provisionAttempts).toBe(1);
    await svc.runOnce(new Date(now.getTime() + 61_000));
    s = await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: extra.org.id } });
    expect(s.provisionAttempts).toBe(2);
    expect(s.provisionNextAt!.getTime() - (now.getTime() + 61_000)).toBe(120_000);
    // The Console sees the error, and Retry works once SampConnect is back.
    const o = (await superAdmin.get('/super-admin/sampconnect').expect(200)).body;
    expect(o.organizations.find((x: { id: string }) => x.id === extra.org.id)).toMatchObject({ state: 'FAILED', error: 'SampConnect is down' });
    expect(o.errors[0].message).toBe('SampConnect is down');
    fake.failures = [];
    const after = (await superAdmin.post(`/super-admin/sampconnect/organizations/${extra.org.id}/retry`).expect(200)).body;
    expect(after.organizations.find((x: { id: string }) => x.id === extra.org.id)).toMatchObject({ state: 'READY' });
    await tAdmin.post(`/super-admin/sampconnect/organizations/${extra.org.id}/retry`).expect(403);
  });

  it('an organisation SampConnect closed is not retried by itself', async () => {
    const closed = await makeOrg(prisma, 'sc-closed');
    fake.failures.push({ re: new RegExp(`/v1/partner/orgs/${closed.org.id}$`), status: 409, body: { error: { code: 'CONFLICT', message: 'Closed', details: { reason: 'closed_by_sampconnect' } } } });
    await svc.runOnce();
    const s = await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: closed.org.id } });
    expect(s.provisionStatus).toBe('FAILED');
    expect(s.provisionNextAt).toBeNull();
    expect(s.provisionError).toContain('Only SampConnect can reopen it');
    fake.failures = [];
  });

  it('a company waiting for "Same company?" in SampConnect is asked again every 2 minutes', async () => {
    const waiting = await makeOrg(prisma, 'sc-same-company');
    fake.failures.push({ re: new RegExp(`/v1/partner/orgs/${waiting.org.id}$`), status: 409, body: { error: { code: 'CONFLICT', message: 'Waiting', details: { reason: 'company_confirmation' } } } });
    const before = Date.now();
    await svc.runOnce();
    const s = await prisma.sampConnectState.findUniqueOrThrow({ where: { organizationId: waiting.org.id } });
    expect(s.provisionStatus).toBe('FAILED');
    expect(s.provisionError).toContain('Same company?');
    expect(s.provisionNextAt!.getTime() - before).toBeGreaterThanOrEqual(120_000);
    expect(s.provisionNextAt!.getTime() - before).toBeLessThan(180_000);
    fake.failures = [];
  });

  it('people: only changes are sent, leavers removed, switched-off and inactive deactivated, failures kept with the reason', async () => {
    const people = fake.orgs.get(tenant.org.id)!.people;
    fake.calls = [];
    // A rename is sent alone.
    await prisma.user.update({ where: { id: tenant.users.VIEWER.id }, data: { name: 'Meera Shah' } });
    const cfg = (await svc.settings())!;
    await svc.syncPeople(tenant.org.id, cfg);
    const sent = fake.calls.filter((c) => /\/people$/.test(c.path)).flatMap((c) => (c.body as { people: { externalUserId: string }[] }).people.map((p) => p.externalUserId));
    expect(sent).toEqual([tenant.users.VIEWER.id]);
    // The admin switches the viewer off: deactivated at once, launcher gone, launch refused.
    const acc = (await tAdmin.put('/sampconnect/access', { userIds: [tenant.users.VIEWER.id], on: false }).expect(200)).body;
    expect(acc.people.find((p: { id: string }) => p.id === tenant.users.VIEWER.id)).toMatchObject({ on: false, account: 'NONE' });
    expect(people.get(tenant.users.VIEWER.id)).toMatchObject({ status: 'deactivated' });
    expect((await tViewer.get('/sampconnect/chat/status').expect(200)).body).toMatchObject({ state: 'OFF', message: 'Your admin has turned SampConnect off for you.' });
    expect((await tViewer.post('/sampconnect/chat/launch', { view: 'embed' }).expect(403)).body.code).toBe('SAMPCONNECT_OFF_FOR_YOU');
    await tPm.put('/sampconnect/access', { userIds: [tenant.users.VIEWER.id], on: true }).expect(403);
    await tAdmin.put('/sampconnect/access', { userIds: [tenant.users.VIEWER.id], on: true }).expect(200);
    expect(people.get(tenant.users.VIEWER.id)).toMatchObject({ status: 'active' });

    // A new person SampConnect refuses: the reason is stored and shown.
    const bad = await prisma.user.create({ data: { organizationId: tenant.org.id, email: 'new@sc-tenant.test', name: 'New', role: 'SALES', passwordHash: 'x' } });
    fake.refuse.set(bad.id, 'email is not verified yet');
    await svc.syncPeople(tenant.org.id, cfg);
    expect(await prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId: tenant.org.id, userId: bad.id } } })).toMatchObject({ status: 'ERROR', error: 'email is not verified yet' });
    expect((await tAdmin.get('/sampconnect/access').expect(200)).body.people.find((p: { id: string }) => p.id === bad.id)).toMatchObject({ account: 'FAILED', error: 'email is not verified yet' });
    // Deactivated in SampTrek → deactivated; deleted → removed. Messages are SampConnect's: nothing is deleted there.
    fake.refuse.clear();
    await prisma.user.update({ where: { id: bad.id }, data: { active: false } });
    await svc.syncPeople(tenant.org.id, cfg);
    expect(people.get(bad.id)).toMatchObject({ status: 'deactivated' });
    await prisma.user.delete({ where: { id: bad.id } });
    await svc.syncPeople(tenant.org.id, cfg);
    expect(people.get(bad.id)).toMatchObject({ status: 'removed' });
    expect(await prisma.sampConnectLink.findUnique({ where: { organizationId_userId: { organizationId: tenant.org.id, userId: bad.id } } })).toBeNull();
  });

  it('people go in batches of 100', async () => {
    const big = await makeOrg(prisma, 'sc-big');
    await prisma.user.createMany({ data: Array.from({ length: 150 }, (_, i) => ({ organizationId: big.org.id, email: `p${i}@sc-big.test`, name: `Person ${i}`, role: 'VIEWER' as const, passwordHash: 'x' })) });
    fake.calls = [];
    await svc.runOnce();
    const batches = fake.calls.filter((c) => c.path === `/v1/partner/orgs/${big.org.id}/people`).map((c) => (c.body as { people: unknown[] }).people.length);
    expect(batches).toEqual([100, 54]); // 153 staff + 1 Console guest
    // Guests are not counted in the organisation's accounts.
    const o = (await superAdmin.get('/super-admin/sampconnect').expect(200)).body;
    expect(o.organizations.find((x: { id: string }) => x.id === big.org.id).accounts.ready).toBe(153);
  });

  it('a disabled Super Admin is deactivated as a guest on the next sync', async () => {
    const second = await prisma.user.create({ data: { organizationId: owner.org.id, email: 'ops2@sc-owner.test', name: 'Ops Two', role: 'ADMIN', passwordHash: 'x', superAdmin: true } });
    const cfg = (await svc.settings())!;
    await svc.syncPeople(tenant.org.id, cfg);
    const people = fake.orgs.get(tenant.org.id)!.people;
    expect(people.get(`operator:${second.id}`)).toMatchObject({ role: 'guest', status: 'active' });
    await prisma.user.update({ where: { id: second.id }, data: { active: false } });
    await svc.syncPeople(tenant.org.id, cfg);
    expect(people.get(`operator:${second.id}`)).toMatchObject({ status: 'deactivated' });
  });

  it('launch: opens signed in with a one-use code in the fragment, and only { url, origin } reach the browser', async () => {
    fake.calls = [];
    const r = (await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(200)).body;
    expect(Object.keys(r).sort()).toEqual(['origin', 'url']);
    expect(r.origin).toBe(fake.web);
    expect(r.url).toMatch(/^https:\/\/connect-web\.test\/launch#code=one-use&u=.+&embed=1$/);
    const call = fake.calls.find((c) => c.path === '/v1/integration/launch')!;
    expect(call.body).toEqual({ user: { externalUserId: tenant.users.PROJECT_MANAGER.id }, view: 'embed', mode: 'communication' });
    expect(call.auth).toMatch(/^Bearer sk_samptrek_/);
    // A tab launch has no mode; a direct chat with a colleague.
    await tPm.post('/sampconnect/chat/launch', { view: 'tab', withUserId: tenant.users.ADMIN.id }).expect(200);
    expect(fake.calls.filter((c) => c.path === '/v1/integration/launch').pop()!.body).toEqual({ user: { externalUserId: tenant.users.PROJECT_MANAGER.id }, view: 'tab', withUser: { externalUserId: tenant.users.ADMIN.id } });
  });

  it('launch: an older SampConnect that refuses mode is asked once more without it', async () => {
    fake.noMode = true;
    const before = fake.count(/\/v1\/integration\/launch/);
    await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(200);
    expect(fake.count(/\/v1\/integration\/launch/) - before).toBe(2);
    fake.noMode = false;
  });

  it('launch: each refusal in order, with a plain message', async () => {
    // A colleague from another organisation, or yourself.
    expect((await tPm.post('/sampconnect/chat/launch', { view: 'embed', withUserId: owner.users.VIEWER.id }).expect(403)).body.code).toBe('SAMPCONNECT_PERSON_UNAVAILABLE');
    expect((await tPm.post('/sampconnect/chat/launch', { view: 'embed', withUserId: tenant.users.PROJECT_MANAGER.id }).expect(403)).body.code).toBe('SAMPCONNECT_PERSON_UNAVAILABLE');
    // Taken away by the Console: suspended in SampConnect, refused here, gone from the launcher.
    await superAdmin.put(`/super-admin/sampconnect/organizations/${tenant.org.id}`, { given: false }).expect(200);
    expect(fake.orgs.get(tenant.org.id)!.status).toBe('suspended');
    expect((await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(403)).body.code).toBe('SAMPCONNECT_NOT_GIVEN');
    expect((await tPm.get('/sampconnect/chat/status').expect(200)).body.state).toBe('OFF');
    await superAdmin.put(`/super-admin/sampconnect/organizations/${tenant.org.id}`, { given: true }).expect(200);
    expect(fake.orgs.get(tenant.org.id)!.status).toBe('active');
    // A person whose account SampConnect refuses.
    const sales = await prisma.user.create({ data: { organizationId: tenant.org.id, email: 'sales@sc-tenant.test', name: 'Sales', role: 'SALES', passwordHash: (await prisma.user.findUniqueOrThrow({ where: { id: tenant.users.PROJECT_MANAGER.id } })).passwordHash, passwordSetAt: new Date() } });
    fake.refuse.set(sales.id, 'Seat limit reached');
    const salesApi = api(app, await login(app, sales.email));
    const r = (await salesApi.post('/sampconnect/chat/launch', { view: 'embed' }).expect(503)).body;
    expect(r).toMatchObject({ code: 'SAMPCONNECT_ACCOUNT_FAILED', message: 'Seat limit reached' });
    fake.refuse.clear();
    // Client and vendor portal users never get it.
    await prisma.user.update({ where: { id: sales.id }, data: { role: 'CLIENT_USER' } });
    await salesApi.get('/sampconnect/chat/status').expect(403);
  });

  it('launch: the first click works before the minute job, and is throttled at 30 a minute', async () => {
    const fresh = await makeOrg(prisma, 'sc-fresh');
    const pm = api(app, await login(app, fresh.users.PROJECT_MANAGER.email));
    expect((await pm.get('/sampconnect/chat/status').expect(200)).body).toMatchObject({ state: 'PENDING' });
    await pm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(200);
    expect(fake.orgs.get(fresh.org.id)!.people.get(fresh.users.PROJECT_MANAGER.id)).toMatchObject({ status: 'active' });
    expect((await pm.get('/sampconnect/chat/status').expect(200)).body).toMatchObject({ state: 'READY', account: 'READY', teamChatOpen: false });
    SampConnectService.launchLimiter.reset();
    for (let i = 0; i < 30; i++) await pm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(200);
    expect((await pm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(429)).body.code).toBe('SAMPCONNECT_TOO_MANY');
  });

  it('works with no plan features: the chat feature switched off does not hide SampConnect', async () => {
    await tAdmin.put('/feature-access/chat', { mode: 'off' }).expect(200);
    await tPm.get('/chat/channels').expect(403);
    await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(200);
  });

  it('the old team chat turns read-only once the organisation is on SampConnect', async () => {
    await tAdmin.put('/feature-access/chat', { mode: 'everyone' }).expect(200);
    await tAdmin.put('/feature-access/chat.groups', { mode: 'everyone' }).expect(200);
    const me = (await tAdmin.get('/chat/me').expect(200)).body;
    expect(me.moved).toBe(true);
    const list = (await tAdmin.get('/chat/channels').expect(200)).body;
    const general = list.find((c: { kind: string }) => c.kind === 'GENERAL');
    const r = await tAdmin.post(`/chat/channels/${general.id}/messages`, { body: 'Hello' }).expect(409);
    expect(r.body.code).toBe('TEAM_CHAT_MOVED');
    await tAdmin.post('/chat/groups', { name: 'Ops', userIds: [tenant.users.PROJECT_MANAGER.id] }).expect(409);
    // Reading still works.
    await tAdmin.get(`/chat/channels/${general.id}/messages`).expect(200);
  });

  it('plan dates follow the subscription, with SampTrek’s grace; a SampConnect without plan expiry is tolerated', async () => {
    const plan = await prisma.plan.create({ data: { code: 'sc-pro', name: 'Pro', features: ['projects'] } });
    const ends = new Date(Date.now() + 30 * 86_400_000);
    await prisma.subscription.create({ data: { organizationId: tenant.org.id, planId: plan.id, status: 'ACTIVE', endsAt: ends } });
    await prisma.automationRule.create({ data: { name: 'Expire', trigger: 'subscription.ended', triggerConfig: { days: 7 }, actions: [{ type: 'set_subscription_status', status: 'EXPIRED' }] } });
    const cfg = (await svc.settings())!;
    await svc.sendPlan(tenant.org.id, cfg);
    expect(fake.orgs.get(tenant.org.id)!.plan).toEqual({ planName: 'Pro', endsAt: ends.toISOString(), graceEndsAt: new Date(ends.getTime() + 7 * 86_400_000).toISOString() });
    // Unchanged: not sent again.
    const n = fake.count(/\/plan$/);
    await svc.sendPlan(tenant.org.id, cfg);
    expect(fake.count(/\/plan$/)).toBe(n);
    // A trial ends at its trial end.
    const trialEnd = new Date(Date.now() + 5 * 86_400_000);
    await prisma.subscription.update({ where: { organizationId: tenant.org.id }, data: { status: 'TRIAL', trialEndsAt: trialEnd } });
    fake.noPlanRoute = true;
    await svc.sendPlan(tenant.org.id, cfg);
    const log = await prisma.sampConnectLog.findFirst({ where: { organizationId: tenant.org.id, action: 'plan' }, orderBy: { createdAt: 'desc' } });
    expect(log).toMatchObject({ status: 'SKIPPED' });
    fake.noPlanRoute = false;
    await prisma.automationRule.deleteMany({});
  });

  it('the Console overview has counts and errors, never messages; the Console chat opens as a guest and is audited', async () => {
    const o = (await superAdmin.get('/super-admin/sampconnect').expect(200)).body;
    expect(o).toMatchObject({ configured: true, enabled: true });
    expect(o.totals.organizations.ready).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(o)).not.toMatch(/"(body|messages|conversation)"/);
    await tAdmin.get('/super-admin/sampconnect').expect(403);
    fake.calls = [];
    const r = (await superAdmin.post(`/super-admin/sampconnect/organizations/${tenant.org.id}/chat`).expect(200)).body;
    expect(r.origin).toBe(fake.web);
    expect(fake.calls.find((c) => c.path === '/v1/integration/launch')!.body).toEqual({ user: { externalUserId: `operator:${owner.users.ADMIN.id}` }, view: 'tab' });
    expect(await prisma.auditEvent.findFirst({ where: { action: 'sampconnect.console_chat_opened', entityId: tenant.org.id } })).toBeTruthy();
  });

  it('signing out of SampTrek ends the SampConnect sessions SampTrek opened', async () => {
    const token = await login(app, tenant.users.PROJECT_MANAGER.email);
    fake.calls = [];
    await api(app, token).post('/auth/logout').expect(200);
    await new Promise((r) => setTimeout(r, 200));
    expect(fake.calls.find((c) => c.path.endsWith('/sign-out'))?.path).toBe(`/v1/partner/orgs/${tenant.org.id}/people/${tenant.users.PROJECT_MANAGER.id}/sign-out`);
  });

  it('switched off for everyone hides it again', async () => {
    await configure({ SAMPCONNECT_ENABLED: 'off' });
    expect((await tPm.get('/sampconnect/chat/status').expect(200)).body.state).toBe('OFF');
    await tPm.post('/sampconnect/chat/launch', { view: 'embed' }).expect(503);
  });
});
