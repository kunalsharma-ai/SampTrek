import { INestApplication } from '@nestjs/common';
import { generateKeyPairSync } from 'node:crypto';
import { AddressInfo } from 'node:net';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { Mail, MailNotConfigured, MailService } from '../../src/mail/mail.service';
import { controlResultSchema, controlsStatusSchema } from '../../src/master/controls';
import { manifest, scopeOf } from '../../src/master/manifest';
import { signRequest } from '../../src/master/signing';
import { PushService } from '../../src/push/push';
import { SchedulesService } from '../../src/schedules/schedules.service';
import { switches, USUAL } from '../../src/switches/switches';
import { api, createApp, login, makeOrg, PASSWORD, removeIntegration, resetDb, saveIntegration } from './helpers';
import { manifestSchema } from './master-contract';

const key = generateKeyPairSync('ed25519');
const BASE = '/api/v1/master/v1';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('Switches for the whole of SampTrek (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  let apiKey: string;
  let consoleCookie: string;
  const sent: Mail[] = [];

  const sign = (method: string, path: string, body = '') => signRequest({ privateKey: key.privateKey, keyId: 'k_test', app: 'samptrek', actor: { id: 'adm1', name: 'Master Person' }, scope: scopeOf(method, path) ?? 'x', method, path: `${BASE}/${path}`, body });
  const http = () => request(app.getHttpServer());
  const get = (path: string) => http().get(`${BASE}/${path}`).set('Authorization', `Bearer ${sign('GET', path)}`);
  const post = (data: object) => {
    const body = JSON.stringify(data);
    return http().post(`${BASE}/controls`).set('Authorization', `Bearer ${sign('POST', 'controls', body)}`).set('Content-Type', 'application/json').send(body);
  };
  const status = async () => controlsStatusSchema.parse((await get('controls').expect(200)).body);
  const isOn = async (k: string) => (await status()).controls.find((c) => c.key === k)!.on;
  const change = async (k: string, on: boolean, o: { baseVersion?: string | null; reason?: string; message?: string } = {}) =>
    controlResultSchema.parse((await post({ key: k, on, baseVersion: null, ...o }).expect(200)).body);
  const set = async (k: string, on: boolean, o = {}) => { const r = await change(k, on, o); expect(r.outcome).toBe('applied'); expect(await isOn(k)).toBe(on); };
  const signIn = (email: string) => http().post('/api/v1/auth/login').send({ email, password: PASSWORD });
  const clean = async () => { await prisma.platformSwitches.deleteMany(); switches.use(USUAL); };

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${key.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1]}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await clean();
    await Promise.all(['ConsoleAdmin', 'ConsoleSettings'].map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
    owner = await makeOrg(prisma, 'sw-owner');
    tenant = await makeOrg(prisma, 'sw-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    app.get(MailService).transport = async (_from, m) => { sent.push(m); return { messageId: 'x' }; };
    await saveIntegration(prisma, owner.org.id, 'smtp', { SMTP_HOST: 'mail.test', SMTP_PORT: '465', SMTP_USER: 'a@mail.test', SMTP_PASSWORD: 'x', SMTP_FROM: 'a@mail.test' }, { serverDefault: true });
    apiKey = (await api(app, await login(app, tenant.users.ADMIN.email)).post('/api-keys', { name: 'K', scopes: ['projects:read'] }).expect(201)).body.key;
    const opened = await api(app, await login(app, owner.users.ADMIN.email)).post('/super-admin/console/open').expect(200);
    consoleCookie = ([] as string[]).concat(opened.headers['set-cookie'] as never).map((c) => c.split(';')[0]).join('; ');
  });
  afterEach(clean);
  afterAll(async () => { await clean(); delete process.env.MASTER_CONSOLE_KEYS; await app.close(); });

  const withKey = () => http().get('/api/v1/public/projects').set('Authorization', `Bearer ${apiKey}`);
  /** The Master Console, the Console Admin and the health check in every state. */
  const stillRuns = async () => {
    expect((await get('health').expect(200)).body.status).toBe('ok');
    await get('organisations').expect(200);
    await http().get('/api/v1/console/me').set('Cookie', consoleCookie).expect(200);
    await http().get('/api/v1/console/manage/organizations').set('Cookie', consoleCookie).expect(200);
    await http().get('/api/v1/public/status/ping').expect(200);
  };

  it('starts with everything as it is today, and follows the contract', async () => {
    const m = manifestSchema.parse(JSON.parse(JSON.stringify(manifest())));
    expect(m.controls).toEqual({ readScope: 'controls.read', writeScope: 'controls.write' });
    const s = await status();
    for (const c of s.controls) expect([c.key, c.on]).toEqual([c.key, c.key === 'registration' ? (await http().get('/api/v1/public/register')).body.open : c.key !== 'maintenance']);
    for (const c of s.controls) if (c.key.includes('.')) expect(c.label).toBeTruthy();
    expect(s.controls.map((c) => c.key)).toEqual(expect.arrayContaining(['application', 'maintenance', 'login', 'registration', 'client-access', 'admin-access', 'notifications', 'feature.projects']));
    expect(s.controls.some((c) => c.key === 'super-admin-access' || c.key === 'integration.sampconnect')).toBe(false);
    expect((await http().get('/api/v1/public/state').expect(200)).body).toEqual({ state: 'open', message: null });
    // Not without a signed request, and not for a workspace session.
    await http().get(`${BASE}/controls`).expect(401);
    await api(app, await login(app, owner.users.ADMIN.email)).get('/master/v1/controls').expect(401);
  });

  it('application off: everybody out, nothing answers but the consoles; on again brings it back', async () => {
    const token = await login(app, tenant.users.VIEWER.email);
    await withKey().expect(200);
    await set('application', false, { message: 'Back on Monday <b>& later</b>', reason: 'Fire drill' });
    const r = await api(app, token).get('/projects').expect(503);
    expect(r.body).toMatchObject({ code: 'APP_CLOSED', message: 'Back on Monday <b>& later</b>' });
    expect((await signIn(tenant.users.VIEWER.email).expect(503)).body.code).toBe('APP_CLOSED');
    await withKey().expect(503);
    await http().get('/api/v1/public/website').expect(503);
    await http().post('/api/v1/auth/password/forgot').send({ email: 'a@b.test' }).expect(503);
    const page = await http().get('/r/anything').expect(503);
    expect(page.text).toContain('Back on Monday &lt;b&gt;&amp; later&lt;/b&gt;');
    expect((await http().get('/api/v1/public/state').expect(200)).body.state).toBe('closed');
    await stillRuns();
    // The person who runs SampTrek can come in, to open the Console Admin.
    await api(app, await login(app, owner.users.ADMIN.email)).get('/auth/me').expect(200);
    // Kept over a restart.
    switches.use(USUAL);
    const again = await createApp();
    await request(again.app.getHttpServer()).get('/api/v1/public/website').expect(503);
    await again.app.close();

    await set('application', true);
    await api(app, token).get('/projects').expect(401); // signed out
    await withKey().expect(200);
    await wait(5);
    await api(app, await login(app, tenant.users.VIEWER.email)).get('/projects').expect(200);
  });

  it('maintenance: nobody can work, the website and survey links stay', async () => {
    const token = await login(app, tenant.users.VIEWER.email);
    await set('maintenance', true);
    expect((await api(app, token).get('/projects').expect(503)).body).toMatchObject({ code: 'MAINTENANCE', message: expect.stringContaining('maintenance') });
    await signIn(tenant.users.VIEWER.email).expect(503);
    await withKey().expect(503);
    await http().get('/api/v1/public/website').expect(200);
    await stillRuns();
    await set('maintenance', false);
    await api(app, token).get('/projects').expect(200); // the session went on
    await withKey().expect(200);
  });

  it('login off: nobody new, open sessions go on', async () => {
    const token = await login(app, tenant.users.PROJECT_MANAGER.email);
    await set('login', false);
    expect((await signIn(tenant.users.VIEWER.email).expect(401)).body.code).toBe('LOGIN_OFF');
    await api(app, token).get('/projects').expect(200);
    await signIn(owner.users.ADMIN.email).expect(200);
    await stillRuns();
    await set('login', true);
    await signIn(tenant.users.VIEWER.email).expect(200);
  });

  it('client access and admin access: signed out and refused, only those people', async () => {
    const [admin, viewer, ownStaff] = await Promise.all([tenant.users.ADMIN.email, tenant.users.VIEWER.email, owner.users.VIEWER.email].map((e) => login(app, e)));
    await set('admin-access', false);
    await api(app, admin!).get('/projects').expect(401);
    await signIn(tenant.users.ADMIN.email).expect(401);
    await api(app, viewer!).get('/projects').expect(200);
    await set('client-access', false);
    await api(app, viewer!).get('/projects').expect(401);
    await signIn(tenant.users.VIEWER.email).expect(401);
    await withKey().expect(401);
    await api(app, ownStaff!).get('/projects').expect(200);
    await stillRuns();
    await set('client-access', true);
    await set('admin-access', true);
    await api(app, admin!).get('/projects').expect(401);
    await api(app, viewer!).get('/projects').expect(401);
    await wait(5);
    await api(app, await login(app, tenant.users.ADMIN.email)).get('/projects').expect(200);
    await withKey().expect(200);
  });

  it('a feature off is refused for every client and comes back as the plan and the client had it', async () => {
    const before = await prisma.organization.findUniqueOrThrow({ where: { id: tenant.org.id } });
    const c = api(app, await login(app, tenant.users.ADMIN.email));
    const granted = (await c.get('/auth/me').expect(200)).body;
    await c.get('/projects').expect(200);
    await set('feature.projects', false);
    expect((await c.get('/projects').expect(403)).body.code).toBe('FEATURE_DISABLED');
    await withKey().expect(403);
    await api(app, await login(app, owner.users.ADMIN.email)).get('/projects').expect(200);
    await set('feature.projects', true);
    await c.get('/projects').expect(200);
    await withKey().expect(200);
    expect((await c.get('/auth/me').expect(200)).body).toEqual(granted);
    expect(await prisma.organization.findUniqueOrThrow({ where: { id: tenant.org.id } })).toEqual(before);
  });

  it('registration and SampConnect are the settings SampTrek already has', async () => {
    await set('registration', false);
    expect((await http().get('/api/v1/public/register').expect(200)).body.open).toBe(false);
    await set('registration', true);
    expect((await http().get('/api/v1/public/register').expect(200)).body.open).toBe(true);

    await saveIntegration(prisma, owner.org.id, 'sampconnect', { SAMPCONNECT_PARTNER_URL: 'https://connect.test', SAMPCONNECT_PARTNER_KEY: 'pk_x', SAMPCONNECT_ENABLED: 'on' });
    const row = () => prisma.integrationSetting.findFirstOrThrow({ where: { kind: 'sampconnect' } });
    const before = await row();
    await set('integration.sampconnect', false);
    expect(await row()).toMatchObject({ values: { SAMPCONNECT_ENABLED: 'off', SAMPCONNECT_PARTNER_URL: 'https://connect.test' } });
    await set('integration.sampconnect', true);
    expect((await row()).values).toEqual(before.values);
    await removeIntegration(prisma, 'sampconnect');
  });

  it('notifications off: notices wait, emails about accounts go out', async () => {
    const mail = app.get(MailService);
    const m = { organizationId: tenant.org.id, to: ['x@y.test'], subject: 'S', text: 't', html: 't' };
    await mail.send(m);
    expect(sent.splice(0)).toHaveLength(1);
    await set('notifications', false);
    await expect(mail.send(m)).rejects.toThrow(MailNotConfigured);
    expect(await app.get(PushService).notify([tenant.users.ADMIN.id], 'tasks' as never, { title: 'x', body: 'y', path: '/' })).toBe(0);
    await app.get(SchedulesService).tick();
    expect(sent).toHaveLength(0);
    await http().post('/api/v1/auth/password/forgot').send({ email: tenant.users.VIEWER.email });
    for (let i = 0; i < 40 && !sent.length; i++) await wait(50);
    expect(sent.splice(0)).toHaveLength(1);
    await set('notifications', true);
    await mail.send(m);
    expect(sent.splice(0)).toHaveLength(1);
  });

  it('the same state twice, an old version, and no version', async () => {
    const first = (await status()).version;
    const off = await change('login', false, { baseVersion: first, reason: 'Test reason' });
    expect(off.outcome).toBe('applied');
    expect(off.status.version).not.toBe(first);
    expect((await change('login', false, { baseVersion: off.status.version })).outcome).toBe('applied');
    expect((await status()).version).toBe(off.status.version);
    expect((await change('login', true, { baseVersion: first })).outcome).toBe('conflict');
    expect(await isOn('login')).toBe(false);
    expect((await change('login', true, { baseVersion: null })).outcome).toBe('applied');
    expect((await change('super-admin-access', false)).outcome).toBe('refused');
    await post({ key: 'login', on: 'no', baseVersion: null }).expect(400);
    // Once per change, with who and why.
    const log = await prisma.auditEvent.findMany({ where: { entityType: 'PlatformSwitches', entityId: 'login' }, orderBy: { createdAt: 'desc' }, take: 2 });
    expect(log.map((l) => l.action)).toEqual(['console.switch_on', 'console.switch_off']);
    expect(JSON.stringify(log[1])).toContain('Test reason');
    expect(JSON.stringify(log[1])).toContain('Master Person');
  });

  it('two changes at the same moment are both kept', async () => {
    const r = await Promise.all(['login', 'notifications', 'feature.reports'].map((k) => change(k, false)));
    expect(r.map((x) => x.outcome)).toEqual(['applied', 'applied', 'applied']);
    expect((await status()).controls.filter((c) => !c.on && c.key !== 'maintenance').map((c) => c.key).sort()).toEqual(['feature.reports', 'login', 'notifications']);
  });

  it('follows a change of another server process within 10 seconds, and ends open live connections', async () => {
    const token = await login(app, tenant.users.ADMIN.email);
    const server = app.getHttpServer();
    if (!server.address()) await new Promise<void>((r) => server.listen(0, r));
    const live = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/chat/stream`, { headers: { Authorization: `Bearer ${token}` } });
    expect(live.status).toBe(200);
    const ended = (async () => { for await (const _ of live.body as never as AsyncIterable<Uint8Array>); return 'ended'; })();
    await prisma.platformSwitches.create({ data: { id: 'samptrek', revision: 1, state: { set: { maintenance: { by: 'x', at: new Date().toISOString(), message: '' } }, ended: {} } } });
    expect(await Promise.race([ended, wait(10_000)])).toBe('ended');
    await api(app, token).get('/projects').expect(503);
  }, 20_000);

  it('shows the contact email of a client and who was active in the last 30 days', async () => {
    expect((await get('organisations').expect(200)).body.items[0].fields.email).toBe(tenant.users.ADMIN.email);
    await prisma.user.updateMany({ where: { organizationId: tenant.org.id }, data: { lastSeenAt: new Date(Date.now() - 40 * 86_400_000) } });
    await prisma.user.update({ where: { id: tenant.users.VIEWER.id }, data: { lastSeenAt: new Date() } });
    expect((await get('stats').expect(200)).body).toMatchObject({ usersTotal: 3, usersActive: 1 });
  });
});
