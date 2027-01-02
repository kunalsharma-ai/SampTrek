import { INestApplication } from '@nestjs/common';
import { generateKeyPairSync } from 'node:crypto';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { Mail, MailService } from '../../src/mail/mail.service';
import { emailStatusSchema } from '../../src/master/email';
import { LISTS, manifest, scopeOf } from '../../src/master/manifest';
import { masterKeys } from '../../src/master/master.guard';
import { signRequest } from '../../src/master/signing';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

const key = generateKeyPairSync('ed25519');
const line = key.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1];
const BASE = '/api/v1/master/v1';

describe('Connection to the Master Samp Console (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  const sent: Mail[] = [];

  const sign = (method: string, path: string, body = '', o: Partial<Parameters<typeof signRequest>[0]> = {}) =>
    signRequest({ privateKey: key.privateKey, keyId: 'k_test', app: 'samptrek', actor: { id: 'adm1', name: 'Master Person' }, scope: scopeOf(method, path.split('?')[0]) ?? 'x', method, path: `${BASE}/${path}`, body, ...o });
  const get = (path: string, o: Partial<Parameters<typeof signRequest>[0]> = {}) => request(app.getHttpServer()).get(`${BASE}/${path}`).set('Authorization', `Bearer ${sign('GET', path, '', o)}`);
  const post = (path: string, data: object) => {
    const body = JSON.stringify(data);
    return request(app.getHttpServer()).post(`${BASE}/${path}`).set('Authorization', `Bearer ${sign('POST', path, body)}`).set('Content-Type', 'application/json').send(body);
  };

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${line}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all(['ConsoleAdmin', 'ConsoleSettings', 'SupportTicket', 'SupportMessage', 'WebsiteEnquiry', 'ClientInvitation'].map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
    await prisma.plan.deleteMany();
    owner = await makeOrg(prisma, 'm-owner');
    tenant = await makeOrg(prisma, 'm-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    await prisma.organization.create({ data: { name: 'Waiting Ltd', slug: 'waiting', status: 'PENDING', registration: { contactName: 'W' }, users: { create: { email: 'w@waiting.test', name: 'W', role: 'ADMIN', active: false, passwordHash: 'x' } } } });
    const plan = await prisma.plan.create({ data: { code: 'gold', name: 'Gold', features: ['projects'], mobileFeatures: [], priceMonthly: 100 } });
    await prisma.subscription.create({ data: { organizationId: tenant.org.id, planId: plan.id, status: 'TRIAL', trialEndsAt: new Date(Date.now() + 5 * 86_400_000) } });
    app.get(MailService).transport = async (_from, m) => { sent.push(m); return { messageId: 'x' }; };
  });
  afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await app.close(); });

  it('does not exist while it is switched off', async () => {
    delete process.env.MASTER_CONSOLE_KEYS;
    const off = await createApp();
    await request(off.app.getHttpServer()).get(`${BASE}/manifest`).expect(404);
    await off.app.close();
    expect(() => masterKeys('nonsense')).toThrow();
    expect(masterKeys('')).toEqual({});
  });

  it('answers only requests signed for it, once, for this route, scope and minute', async () => {
    await request(app.getHttpServer()).get(`${BASE}/manifest`).expect(401);
    const once = sign('GET', 'manifest');
    await request(app.getHttpServer()).get(`${BASE}/manifest`).set('Authorization', `Bearer ${once}`).expect(200);
    await request(app.getHttpServer()).get(`${BASE}/manifest`).set('Authorization', `Bearer ${once}`).expect(401);
    await request(app.getHttpServer()).get(`${BASE}/users`).set('Authorization', `Bearer ${sign('GET', 'plans')}`).expect(401);
    await get('users', { app: 'sampcrew' }).expect(401);
    await get('users', { now: Date.now() - 120_000 }).expect(401);
    await get('users', { privateKey: generateKeyPairSync('ed25519').privateKey }).expect(401);
    await get('users', { scope: 'plans.read' }).expect(403);
    await get('nothing').expect(404);
    const body = JSON.stringify({ to: 'a@b.test' });
    await request(app.getHttpServer()).post(`${BASE}/email/test`).set('Authorization', `Bearer ${sign('POST', 'email/test', body)}`).send({ to: 'x@y.test' }).expect(401);
    // Nor does a workspace session open it, or a signed request open anything else.
    await api(app, await login(app, owner.users.ADMIN.email)).get('/master/v1/users').expect(401);
    await request(app.getHttpServer()).get('/api/v1/super-admin/overview').set('Authorization', `Bearer ${sign('GET', 'manifest')}`).expect(401);
  });

  it('lists clients without the organisation that runs SampTrek, and its counts match its lists', async () => {
    const m = (await get('manifest').expect(200)).body;
    expect(m).toEqual(JSON.parse(JSON.stringify(manifest())));
    const s = (await get('stats').expect(200)).body;
    expect(s).toMatchObject({ clientsTotal: 1, clientsActive: 1, clientsTrial: 1, clientsSuspended: 0, clientsInactive: 0, clientsPendingApproval: 1, usersTotal: 3, subscriptionsActive: 0, subscriptionsExpiringSoon: 1, subscriptionsExpired: 0, ticketsOpen: 0 });
    expect((await get('health').expect(200)).body.status).toBe('ok');
    const counts: Record<string, number> = {};
    for (const l of LISTS) {
      const r = (await get(`${l.resource}?limit=100`).expect(200)).body;
      if (r.total !== undefined) { counts[l.resource] = r.total; expect(r.items.length).toBe(Math.min(100, r.total)); }
      for (const row of r.items) expect(Object.keys(row.fields)).toEqual(expect.arrayContaining(l.columns.map((c) => c.key)));
    }
    expect(counts).toMatchObject({ organisations: 1, users: 3, registrations: 1, admins: 1, plans: 1, tickets: 0 });
    const org = (await get('organisations?q=m-ten').expect(200)).body.items[0];
    // Typed text, never a pattern.
    for (const q of ['(', '.*', '(a)*']) expect((await get(`organisations?q=${encodeURIComponent(q)}`).expect(200)).body.items).toEqual([]);
    expect(org.fields).toMatchObject({ name: 'm-tenant', plan: 'Gold', subscription: 'Trial', users: 3 });
    const p1 = (await get('users?limit=2').expect(200)).body;
    const p2 = (await get(`users?limit=2&after=${p1.next}`).expect(200)).body;
    expect([...p1.items, ...p2.items].map((r: { id: string }) => r.id).sort()).toEqual(Object.values(tenant.users).map((u) => u.id).sort());
    expect(p2.next).toBeNull();
  });

  it('sets up email, records who did it, and never gives the password away', async () => {
    const settings = { host: 'smtp.example.com', port: 587, security: 'starttls', username: 'hi@example.com', password: 'master-secret-9', fromName: 'SampTrek', fromEmail: 'hi@example.com', replyTo: null, automatic: { 'client.invitation': true } };
    const before = (await get('email').expect(200)).body;
    expect(before.locked).toMatch(/Console Admin/);
    expect((await post('email', { baseVersion: before.version, settings }).expect(200)).body.outcome).toBe('refused');
    await api(app, await login(app, owner.users.ADMIN.email)).post('/super-admin/console/open').expect(200);

    const saved = (await post('email', { baseVersion: before.version, settings }).expect(200)).body;
    expect(saved.outcome).toBe('applied');
    expect(emailStatusSchema.parse(saved.status)).toMatchObject({ configured: true, security: 'starttls', port: 587, locked: null });
    expect((await post('email', { baseVersion: before.version, settings }).expect(200)).body.outcome).toBe('conflict');
    const { password: _, ...without } = settings;
    expect((await post('email', { baseVersion: saved.status.version, settings: { ...without, host: 'smtp.other.example' } }).expect(200)).body).toMatchObject({ outcome: 'refused', fields: { password: expect.any(String) } });
    expect((await post('email/test', { to: 'me@example.com' }).expect(200)).body).toMatchObject({ ok: true });
    expect(sent.at(-1)!.to).toEqual(['me@example.com']);

    const audit = (await get('audit').expect(200)).body;
    expect(audit.items[0].fields).toMatchObject({ who: 'Master Person (Master Console)', from: 'Master Console', what: 'Email test' });
    expect(JSON.stringify([saved, audit, await prisma.auditEvent.findMany()])).not.toContain('master-secret-9');
  });

  it('opens the console signed in as one chosen account, once, with that account\'s own rights', async () => {
    const http = app.getHttpServer();
    const launch = async (admin: string) => (await post('launch', { admin }).expect(200)).body as { outcome: string; url?: string };
    const use = (url: string) => request(http).post('/api/v1/console/open').send({ code: url.split('#')[1] });
    const me = (res: request.Response) => request(http).get('/api/v1/console/me').set('Cookie', res.headers['set-cookie']);

    // A Super Admin who never opened the console gets the account that the button in SampTrek makes too.
    const first = await launch(owner.users.ADMIN.id);
    expect(first.url).toMatch(/\/console\/open#[\w-]{40,}$/);
    const opened = await use(first.url!).expect(200);
    expect((await me(opened).expect(200)).body).toMatchObject({ email: owner.users.ADMIN.email, superAdmin: true, role: 'OWNER' });
    await use(first.url!).expect(401);
    expect(await prisma.consoleLaunch.count()).toBe(0);

    // A limited account stays limited, and two-step sign-in was already done in the Master Console.
    const viewer = await prisma.consoleAdmin.create({ data: { name: 'Vera', email: 'vera@x.test', role: 'VIEWER', permissions: ['clients.view'], passwordHash: 'x' } });
    await prisma.consoleSettings.update({ where: { id: 'console' }, data: { twoStepRequired: true } });
    const asVera = await use((await launch(viewer.id)).url!).expect(200);
    expect((await me(asVera).expect(200)).body).toMatchObject({ role: 'VIEWER', twoStep: { on: false, required: false } });
    await request(http).get('/api/v1/console/overview').set('Cookie', asVera.headers['set-cookie']).expect(200);
    await request(http).get('/api/v1/console/admins').set('Cookie', asVera.headers['set-cookie']).expect(403);
    await prisma.consoleSettings.update({ where: { id: 'console' }, data: { twoStepRequired: false } });

    // Too old, unknown, not an admin, or deactivated before the code is used.
    const late = await launch(viewer.id);
    await prisma.consoleLaunch.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    await use(late.url!).expect(401);
    for (const id of ['nobody', tenant.users.ADMIN.id, owner.users.SALES?.id ?? 'x']) expect((await launch(id)).outcome).toBe('refused');
    const soon = await launch(viewer.id);
    await prisma.consoleAdmin.update({ where: { id: viewer.id }, data: { active: false } });
    await use(soon.url!).expect(401);
    expect((await launch(viewer.id)).outcome).toBe('refused');

    const log = await prisma.auditEvent.findMany({ where: { action: { in: ['console.launch_asked', 'console.launch_opened'] } } });
    expect(log.filter((e) => e.action === 'console.launch_opened')).toHaveLength(2);
    expect(log.every((e) => (e.detail as { byConsole: string }).byConsole === 'Master Console: Master Person')).toBe(true);
    await prisma.consoleAdmin.deleteMany({ where: { id: viewer.id } });
  });
});
