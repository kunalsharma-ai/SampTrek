import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { totp } from '../../src/auth/totp';
import { Mail, MailService } from '../../src/mail/mail.service';
import { ClientInvitations } from '../../src/super-admin/client-invitations';
import { consoleLimiter } from '../../src/console/console-auth';
import { contactLimiter } from '../../src/console/console.controller';
import { needForRoute } from '../../src/console/permissions';
import { api, createApp, login, makeOrg, PASSWORD, resetDb, saveIntegration } from './helpers';

const CONSOLE = ['ConsoleAdmin', 'ConsoleSettings', 'SupportTicket', 'SupportMessage', 'WebsiteEnquiry', 'ClientInvitation'];
const SMTP = { SMTP_HOST: 'smtp.example.com', SMTP_PORT: '465', SMTP_USER: 'hello@example.com', SMTP_PASS: 'mail-secret-1' };

describe('Console Admin (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  let sa: ReturnType<typeof api>;
  let tenantAdmin: ReturnType<typeof api>;
  let tenantPm: ReturnType<typeof api>;
  let boss: ReturnType<typeof consoleApi>;
  let sent: Mail[] = [];
  let mailError: Error | null = null;
  const http = () => request(app.getHttpServer());

  const cookieOf = (r: request.Response) => (r.headers['set-cookie'] as unknown as string[] | undefined)?.find((c) => c.startsWith('samptrek_console='))?.split(';')[0] ?? '';
  const consoleApi = (cookie: string) => {
    const call = (m: 'get' | 'post' | 'put' | 'patch' | 'delete') => (path: string) => http()[m](`/api/v1/console${path}`).set('Cookie', cookie);
    return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') };
  };
  /** Invites someone and signs them in with their link. */
  const join = async (email: string, role: string, permissions?: string[]) => {
    const r = await boss.post('/admins').send({ name: email.split('@')[0], email, role, ...(permissions ? { permissions } : {}) }).expect(201);
    const token = (r.body.link.url as string).split('#')[1];
    const s = await http().post('/api/v1/console/accept-invite').send({ token, password: 'a-long-console-pass-1' }).expect(200);
    return { id: r.body.id as string, api: consoleApi(cookieOf(s)) };
  };

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all(CONSOLE.map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
    await prisma.plan.deleteMany();
    owner = await makeOrg(prisma, 'c-owner');
    tenant = await makeOrg(prisma, 'c-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    app.get(MailService).transport = async (_from, m) => { if (mailError) throw mailError; sent.push(m); return { messageId: 'x' }; };
    sa = api(app, await login(app, owner.users.ADMIN.email));
    tenantAdmin = api(app, await login(app, tenant.users.ADMIN.email));
    tenantPm = api(app, await login(app, tenant.users.PROJECT_MANAGER.email));
  });
  beforeEach(() => { sent = []; mailError = null; consoleLimiter.reset(); contactLimiter.reset(); });
  afterAll(async () => { await app.close(); });

  it('shows nothing new until a Super Admin opens it', async () => {
    expect((await http().get('/api/v1/public/contact').expect(200)).body).toEqual({ open: false });
    expect((await tenantAdmin.get('/support/tickets').expect(200)).body.open).toBe(false);
    await http().get('/api/v1/console/me').expect(401);
    await http().get('/api/v1/console/manage/organizations').expect(401);
    await tenantAdmin.post('/super-admin/console/open').expect(403);
  });

  it('a Super Admin opens it with their SampTrek session, as Owner, once', async () => {
    const r = await sa.post('/super-admin/console/open').expect(200);
    boss = consoleApi(cookieOf(r));
    expect((await boss.get('/me').expect(200)).body).toMatchObject({ role: 'OWNER', superAdmin: true, email: owner.users.ADMIN.email });
    await sa.post('/super-admin/console/open').expect(200);
    expect(await prisma.consoleAdmin.count()).toBe(1);
    // A workspace session opens nothing in the console, and the other way round.
    await sa.get('/console/me').expect(401);
    await http().get('/api/v1/super-admin/overview').set('Cookie', cookieOf(r)).expect(401);
    await boss.post('/me/password').send({ current: PASSWORD, next: 'another-long-pass-1' }).expect(400);
  });

  it('works on the same records as the Super Admin pages', async () => {
    const list = await boss.get('/manage/organizations').expect(200);
    expect(list.body).toEqual((await sa.get('/super-admin/organizations').expect(200)).body);
    await boss.patch(`/manage/organizations/${tenant.org.id}`).send({ name: 'Renamed Ltd' }).expect(200);
    expect((await sa.get(`/super-admin/organizations/${tenant.org.id}`).expect(200)).body.name).toBe('Renamed Ltd');
    await boss.get('/manage/plans').expect(200);
    await boss.get('/manage/billing').expect(200);
    await boss.get('/manage/catalog').expect(200);
    const o = await boss.get('/overview').expect(200);
    expect(o.body.clients.counts.organizations).toBe(2);
    expect(o.body.tickets.open).toBe(0);
  });

  it('gives each person only what their permissions say', async () => {
    const viewer = await join('viewer@team.test', 'VIEWER', ['clients.view']);
    await viewer.api.get('/manage/organizations').expect(200);
    await viewer.api.patch(`/manage/organizations/${tenant.org.id}`).send({ name: 'No' }).expect(403);
    for (const p of ['/manage/plans', '/manage/activity', '/manage/billing', '/manage/backups', '/manage/overview', '/tickets', '/enquiries', '/admins', '/settings', '/settings/email']) await viewer.api.get(p).expect(403);
    const o = (await viewer.api.get('/overview').expect(200)).body;
    expect(o).toMatchObject({ tickets: null, enquiries: null });
    expect(o.clients.recentActivity).toBeNull();

    // Taken away at once, without a new sign-in.
    await boss.patch(`/admins/${viewer.id}`).send({ active: false }).expect(200);
    await viewer.api.get('/me').expect(401);
  });

  it('console access never becomes Super Admin access', async () => {
    const other = await join('owner2@team.test', 'OWNER');
    await other.api.patch(`/manage/users/${owner.users.PROJECT_MANAGER.id}`).send({ active: false }).expect(403);
    await other.api.patch(`/manage/organizations/${owner.org.id}`).send({ name: 'Mine' }).expect(403);
    await other.api.patch(`/manage/users/${tenant.users.ADMIN.id}`).send({ superAdmin: true }).expect(403);
    await other.api.post(`/manage/organizations/${tenant.org.id}/observe`).expect(403);
    const linked = await prisma.consoleAdmin.findUniqueOrThrow({ where: { userId: owner.users.ADMIN.id } });
    await other.api.patch(`/admins/${linked.id}`).send({ active: false }).expect(403);
    await other.api.post('/manage/console/open').expect(403);
    await other.api.patch(`/manage/users/${tenant.users.VIEWER.id}`).send({ active: false }).expect(200);
    const log = (await sa.get('/super-admin/activity?limit=5').expect(200)).body.items;
    expect(log.find((x: { action: string }) => x.action === 'superadmin.user_update').actor.name).toBe('owner2 (Console Admin)');
  });

  it('knows what every Super Admin route needs, and leaves unknown ones to Owners', () => {
    const router = (app.getHttpAdapter().getInstance() as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } }).router;
    const routes = router.stack.filter((l) => l.route?.path.startsWith('/api/v1/super-admin')).flatMap((l) => Object.keys(l.route!.methods).map((m) => [m.toUpperCase(), l.route!.path] as const));
    expect(routes.length).toBeGreaterThan(80);
    const ownerOnly = [...new Set(routes.filter(([m, p]) => needForRoute(m, p) === 'owner').map(([, p]) => p.split('/')[4]))].sort();
    expect(ownerOnly).toEqual(['backups', 'overview']);
    // Nothing that changes something is open with a permission to look.
    expect(routes.filter(([m, p]) => m !== 'GET' && (/\.view$/.test(needForRoute(m, p)) || needForRoute(m, p) === 'any'))).toEqual([]);
    expect(needForRoute('DELETE', '/api/v1/super-admin/something-new')).toBe('owner');
  });

  it('ends with the Super Admin role, a deactivated account and a sign-out everywhere', async () => {
    const open = async () => consoleApi(cookieOf(await sa.post('/super-admin/console/open').expect(200)));
    const mine = await open();
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: false } });
    await mine.get('/me').expect(401);
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true, active: false } });
    await mine.get('/manage/organizations').expect(401);
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { active: true } });
    await mine.get('/me').expect(200);
  });

  it('locks an account after ten wrong passwords and asks for a code when two-step sign-in is on', async () => {
    const a = await join('mfa@team.test', 'SUPPORT');
    const setup = (await a.api.post('/me/two-step/setup').expect(200)).body;
    await a.api.post('/me/two-step/enable').send({ code: totp(setup.secret, Date.now() - 30_000) }).expect(200);
    const first = (await http().post('/api/v1/console/login').send({ email: 'mfa@team.test', password: 'a-long-console-pass-1' }).expect(200)).body;
    expect(first.codeRequired).toBe(true);
    await http().post('/api/v1/console/login/code').send({ token: first.token, code: '000000' }).expect(401);
    const ok = await http().post('/api/v1/console/login/code').send({ token: first.token, code: totp(setup.secret) }).expect(200);
    await consoleApi(cookieOf(ok)).get('/tickets').expect(200);

    for (let i = 0; i < 10; i++) await http().post('/api/v1/console/login').send({ email: 'owner2@team.test', password: 'wrong' }).expect(401);
    expect((await http().post('/api/v1/console/login').send({ email: 'owner2@team.test', password: 'a-long-console-pass-1' }).expect(401)).body.message).toMatch(/locked/);
  });

  it('a client writes a ticket, the team answers, and nobody else reads it', async () => {
    const t = (await tenantPm.post('/support/tickets').send({ category: 'Problem', subject: 'Links do not open', message: 'They show an error.' }).expect(201)).body;
    expect(t.ref).toMatch(/^ST-\d+$/);
    const stranger = api(app, await login(app, owner.users.PROJECT_MANAGER.email));
    await stranger.get(`/support/tickets/${t.id}`).expect(404);
    expect((await boss.get('/tickets?status=open').expect(200)).body.items[0]).toMatchObject({ id: t.id, organization: { name: 'Renamed Ltd' } });
    await boss.post(`/tickets/${t.id}/messages`).send({ body: 'Only for us', internal: true }).expect(201);
    await boss.post(`/tickets/${t.id}/messages`).send({ body: 'Fixed now.' }).expect(201);
    const seen = (await tenantPm.get(`/support/tickets/${t.id}`).expect(200)).body;
    expect(seen.messages.map((m: { body: string }) => m.body)).toEqual(['They show an error.', 'Fixed now.']);
    expect(seen.status).toBe('WAITING_FOR_CLIENT');
    expect(sent.map((m) => m.to)).toEqual([[tenant.users.PROJECT_MANAGER.email]]);
    await tenantPm.post(`/support/tickets/${t.id}/messages`).send({ body: 'Thanks' }).expect(201);
    await boss.patch(`/tickets/${t.id}`).send({ status: 'CLOSED', priority: 'HIGH' }).expect(200);
    await tenantPm.post(`/support/tickets/${t.id}/messages`).send({ body: 'More' }).expect(400);
  });

  it('a website enquiry reaches the team', async () => {
    const form = (await http().get('/api/v1/public/contact').expect(200)).body;
    const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    const [, a, op, b] = /What is (\w+) (plus|minus) (\w+)\?/.exec(form.challenge.question)!;
    const answer = String(op === 'plus' ? words.indexOf(a) + words.indexOf(b) : words.indexOf(a) - words.indexOf(b));
    const body = { name: 'Asha', company: 'Acme', email: 'asha@acme.test', topic: 'Demo', message: 'Please show us SampTrek.', challenge: form.challenge.token };
    await http().post('/api/v1/public/contact').send({ ...body, answer: '99' }).expect(400);
    await new Promise((r) => setTimeout(r, 3100)); // the form refuses answers quicker than a person
    await http().post('/api/v1/public/contact').send({ ...body, answer }).expect(200);
    const e = (await boss.get('/enquiries').expect(200)).body.items[0];
    expect(e).toMatchObject({ company: 'Acme', status: 'NEW' });
    await boss.patch(`/enquiries/${e.id}`).send({ status: 'CONTACTED', notes: 'Called' }).expect(200);
    await boss.put('/settings/support').send({ enquiriesOpen: false, ticketsOpen: false }).expect(200);
    expect((await http().get('/api/v1/public/contact').expect(200)).body).toEqual({ open: false });
    await tenantPm.post('/support/tickets').send({ category: 'Problem', subject: 'Closed', message: 'x' }).expect(400);
  });

  describe('email', () => {
    const base = { host: 'smtp.example.com', port: 465, security: 'tls', username: 'hello@example.com', fromName: 'SampTrek, Team', fromEmail: 'hello@example.com', replyTo: 'help@example.com', automatic: {} };
    const save = (settings: object, baseVersion?: string) => boss.get('/settings/email').then((r) => boss.put('/settings/email').send({ baseVersion: baseVersion ?? r.body.version, settings: { ...base, ...settings } }).expect(200));

    it('saves the settings of Settings → Integrations, keeps the password secret and bound to its server', async () => {
      expect((await boss.get('/settings/email').expect(200)).body).toMatchObject({ source: 'none', configured: false, hasPassword: false });
      expect((await save({})).body).toMatchObject({ outcome: 'refused', fields: { password: 'Enter the password' } });
      const r = await save({ password: 'mail-secret-1' });
      expect(r.body).toMatchObject({ outcome: 'applied', status: { configured: true, hasPassword: true, security: 'tls', fromName: 'SampTrek, Team', fromEmail: 'hello@example.com', replyTo: 'help@example.com' } });
      const inSettings = (await sa.get('/integrations/settings').expect(200)).body.integrations.find((i: { kind: string }) => i.kind === 'smtp');
      expect(inSettings.values).toMatchObject({ SMTP_HOST: 'smtp.example.com', SMTP_USER: 'hello@example.com' });

      expect((await save({ host: 'smtp.evil.example' })).body).toMatchObject({ outcome: 'refused', fields: { password: expect.any(String) } });
      expect((await save({ port: 2525, password: 'x' })).body.fields.port).toBeDefined();
      expect((await save({ fromName: 'Other' }, '0')).body.outcome).toBe('conflict');
      expect((await save({ fromName: 'Other' })).body.outcome).toBe('applied');
      const everything = JSON.stringify([r.body, await prisma.auditEvent.findMany(), (await boss.get('/settings/email')).body]);
      expect(everything).not.toContain('mail-secret-1');
    });

    it('tests with a real send and says what went wrong in its own words', async () => {
      expect((await boss.post('/settings/email/test').send({ to: 'me@example.com' }).expect(200)).body).toMatchObject({ ok: true, message: 'Accepted by smtp.example.com', status: { lastTest: { ok: true } } });
      expect(sent[0].to).toEqual(['me@example.com']);
      mailError = Object.assign(new Error('535 bad login mail-secret-1'), { code: 'EAUTH' });
      const bad = (await boss.post('/settings/email/test').send({ to: 'me@example.com' }).expect(200)).body;
      expect(bad).toMatchObject({ ok: false, message: 'The mail server did not accept the user name or password.' });
      expect(JSON.stringify(bad)).not.toContain('mail-secret-1');
    });

    const create = (n: string) => boss.post('/manage/organizations').send({ name: `Client ${n}`, adminName: 'New Admin', adminEmail: `admin@${n}.test` });

    it('invites each new client once, never an existing one', async () => {
      await save({ automatic: { 'client.invitation': false } });
      const off = (await create('inv-off').expect(201)).body;
      expect(off.invite).toMatchObject({ emailed: false, inviteUrl: expect.stringContaining('/set-password?token=') });
      await save({ automatic: { 'client.invitation': true } });
      await app.get(ClientInvitations).retryDue(new Date(Date.now() + 86_400_000));
      expect(sent).toEqual([]);

      const on = (await create('inv-on').expect(201)).body;
      expect(on.invite.emailed).toBe(true);
      await app.get(ClientInvitations).retryDue(new Date(Date.now() + 86_400_000));
      expect(sent.map((m) => m.to)).toEqual([['admin@inv-on.test']]);
      expect(sent[0].text).toContain(on.invite.inviteUrl);
      expect((await boss.get('/settings/email')).body.recent.map((r: { to: string; status: string }) => [r.to, r.status])).toEqual([['admin@inv-on.test', 'sent'], ['admin@inv-off.test', 'skipped']]);
    });

    it('makes the client even when the mail server is down, and sends the same link later', async () => {
      mailError = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ESOCKET' });
      const r = (await create('inv-late').expect(201)).body;
      expect(r.invite.emailed).toBe(false);
      expect(await prisma.clientInvitation.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: 'QUEUED', detail: 'The mail server could not be reached.' });
      mailError = null;
      const later = new Date(Date.now() + 86_400_000);
      expect((await Promise.all([1, 2, 3].map(() => app.get(ClientInvitations).retryDue(later)))).reduce((a, b) => a + b)).toBe(1);
      expect(sent).toHaveLength(1);
      expect(sent[0].text).toContain(r.invite.inviteUrl);
      expect(await prisma.clientInvitation.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ status: 'SENT', link: null });
    });

    it('leaves the mail servers of other organisations alone', async () => {
      await saveIntegration(prisma, tenant.org.id, 'smtp', SMTP);
      await save({ fromName: 'Changed', password: 'mail-secret-2' });
      const row = await prisma.integrationSetting.findUniqueOrThrow({ where: { organizationId_kind: { organizationId: tenant.org.id, kind: 'smtp' } } });
      expect(row.values).toMatchObject({ SMTP_HOST: 'smtp.example.com' });
      expect((row.values as Record<string, string>).MAIL_REPLY_TO).toBeUndefined();
    });
  });

});
