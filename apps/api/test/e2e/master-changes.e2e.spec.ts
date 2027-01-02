import { INestApplication } from '@nestjs/common';
import { generateKeyPairSync } from 'node:crypto';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { Mail, MailService } from '../../src/mail/mail.service';
import { COMMANDS } from '../../src/master/commands';
import { LISTS, manifest, scopeOf } from '../../src/master/manifest';
import { signRequest } from '../../src/master/signing';
import { trialSaveResultSchema, trialStartResultSchema, trialStatusSchema } from '../../src/master/trial';
import { mhoWorkbook, t2oWorkbook } from './catalogue-fixture';
import { api, createApp, login, makeOrg, PASSWORD, resetDb } from './helpers';
import { commandResultSchema, detailSchema, manifestSchema, pageSchema, Row } from './master-contract';
import { rateCardHtml } from './rate-card-fixture';

const key = generateKeyPairSync('ed25519');
const line = key.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1];
const BASE = '/api/v1/master/v1';

/** What the Master Samp Console can change in SampTrek, and the free trials it starts (docs/MASTER_CONSOLE.md). */
describe('Changes from the Master Samp Console (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  let plans: { basic: string; pro: string };
  let n = 0;
  const sent: Mail[] = [];
  const done = new Set<string>();

  const sign = (method: string, path: string, scope: string, body = '') => signRequest({ privateKey: key.privateKey, keyId: 'k_test', app: 'samptrek', actor: { id: 'adm1', name: 'Master Person' }, scope, method, path: `${BASE}/${path}`, body });
  const get = (path: string) => request(app.getHttpServer()).get(`${BASE}/${path}`).set('Authorization', `Bearer ${sign('GET', path, scopeOf('GET', decodeURIComponent(path.split('?')[0])) ?? 'x')}`);
  const post = (path: string, data: object, scope = scopeOf('POST', path, data) ?? 'x') => {
    const body = JSON.stringify(data);
    return request(app.getHttpServer()).post(`${BASE}/${path}`).set('Authorization', `Bearer ${sign('POST', path, scope, body)}`).set('Content-Type', 'application/json').send(body);
  };
  const rows = async (list: string, query = ''): Promise<Row[]> => pageSchema.parse((await get(`${list}?limit=100${query}`).expect(200)).body).items;
  const row = async (list: string, label: string | RegExp, query = '') => {
    const r = (await rows(list, query)).find((x) => (typeof label === 'string' ? x.label === label : label.test(x.label)));
    if (!r) throw new Error(`No ${label} in ${list}`);
    return r;
  };
  const send = async (body: object) => commandResultSchema.parse((await post('commands', body).expect(200)).body);
  const hash = async () => {
    const r = (await prisma.$runCommandRaw({ dbHash: 1 })) as { collections: Record<string, string> };
    const { MasterRequestId: _m, UptimeCheck: _u, ...rest } = r.collections;
    return rest;
  };
  /** Previews (which must leave the database as it was), then makes the change, then sends it again. */
  const change = async (type: string, target: Row | null, params: Record<string, unknown> = {}) => {
    const id = `cmd-${String(++n).padStart(8, '0')}`;
    const outside = COMMANDS.find((c) => c.type === type)!.outside;
    const body = { id, type, targetId: target?.id ?? null, params, baseVersion: target?.version ?? null };
    const mails = sent.length;
    const before = await hash();
    const preview = await send({ ...body, mode: 'preview' });
    expect({ type, ...preview }).toMatchObject({ type, outcome: 'preview' });
    expect(await hash()).toEqual(before);
    expect(sent.length).toBe(mails);
    const result = await send({ ...body, mode: 'execute' });
    expect({ type, ...result }).toMatchObject({ type, outcome: 'applied' });
    if (!outside) expect(result.changes.map((c) => c.label)).toEqual(preview.changes.map((c) => c.label));
    expect(await send({ ...body, mode: 'execute' })).toEqual(result);
    done.add(type);
    return { ...result, warnings: preview.warnings };
  };
  const audit = (action: string) => prisma.auditEvent.findFirst({ where: { action, actorId: 'master:adm1' }, orderBy: { createdAt: 'desc' } });

  /** Collections no organisation owns, so resetDb leaves them: emptied before and after, for the test files that follow. */
  const empty = () => Promise.all(['ConsoleAdmin', 'ConsoleSettings', 'SupportTicket', 'SupportMessage', 'WebsiteEnquiry', 'ClientInvitation', 'MasterCommand', 'Plan', 'AutomationRule', 'AutomationRun', 'StatusIncident', 'Backup', 'MarketplaceTemplate', 'RateCardVersion', 'CatalogueOption', 'CatalogueAttribute', 'CatalogueImport', 'AttributeSetting'].map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k_test=${line}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await empty();
    owner = await makeOrg(prisma, 'mc-owner');
    tenant = await makeOrg(prisma, 'mc-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    const basic = await prisma.plan.create({ data: { code: 'basic', name: 'Basic', features: ['projects', 'dashboard'], mobileFeatures: ['dashboard'], maxUsers: 5, limits: { clients: 10 }, priceMonthly: 100, sortOrder: 1 } });
    const pro = await prisma.plan.create({ data: { code: 'pro', name: 'Pro', features: ['projects', 'dashboard', 'tasks', 'reports'], mobileFeatures: ['dashboard', 'tasks'], priceMonthly: 300, sortOrder: 2 } });
    plans = { basic: basic.id, pro: pro.id };
    app.get(MailService).transport = async (_from, m) => { sent.push(m); return { messageId: 'x' }; };
    // The Console Admin has been opened once, as its support desk needs.
    const sa = api(app, await login(app, owner.users.ADMIN.email));
    await sa.post('/super-admin/console/open').expect(200);
  });
  afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await empty(); await app.close(); });

  it('describes itself as the contract asks, without a secret in any form', () => {
    const m = manifestSchema.parse(JSON.parse(JSON.stringify(manifest())));
    expect(m.commands).toHaveLength(COMMANDS.length);
    for (const c of m.commands) for (const f of c.fields) expect(`${c.type} ${f.key} ${f.label}`).not.toMatch(/password|secret|token/i);
  });

  it('creates, changes, pauses and ends a client', async () => {
    const made = await change('client.create', null, { name: 'Acme Research', adminName: 'Asha', adminEmail: 'asha@acme.test', plan: plans.basic, trialDays: 10 });
    expect(made).toMatchObject({ targetLabel: 'Acme Research', client: { name: 'Acme Research' }, message: 'The client is ready and the invitation has been sent.' });
    expect(JSON.stringify(made)).not.toMatch(/reset-password|token|#/);
    expect(sent.filter((m) => m.to.includes('asha@acme.test'))).toHaveLength(1);
    let acme = await row('organisations', 'Acme Research');
    expect(acme.fields).toMatchObject({ plan: 'Basic', subscription: 'Trial' });
    const firstEnd = Date.parse(String(acme.fields.endsAt));
    await change('client.extend', acme, { days: 5 });
    acme = await row('organisations', 'Acme Research');
    expect(Date.parse(String(acme.fields.endsAt)) - firstEnd).toBe(5 * 86_400_000);
    await change('client.limits', acme, { limit_users: 9, limit_clients: 0, trafficAction: 'warn' });
    const end = '2099-01-31';
    const moved = await change('client.plan', await row('organisations', 'Acme Research'), { plan: plans.pro, status: 'ACTIVE', termEnds: end, phoneApp: false, notes: 'Agreed by phone' });
    expect(moved.changes).toEqual(expect.arrayContaining([{ field: 'plan', label: 'Plan', from: 'Basic', to: 'Pro' }]));
    const s = await prisma.subscription.findFirstOrThrow({ where: { organization: { name: 'Acme Research' } } });
    expect(s).toMatchObject({ status: 'ACTIVE', maxUsers: 9, limits: { clients: 0, trafficAction: 'warn' }, mobileEnabled: false, notes: 'Agreed by phone' });
    await change('client.rename', await row('organisations', 'Acme Research'), { name: 'Acme Insights' });
    await change('client.suspend', await row('organisations', 'Acme Insights'));
    acme = await row('organisations', 'Acme Insights');
    expect(acme.commands).toContain('client.activate');
    expect(acme.commands).not.toContain('client.suspend');
    await change('client.activate', acme);
    await prisma.billingInvoice.create({ data: { number: 'SUB-T-1', organizationId: s.organizationId, planId: plans.pro, interval: 'MONTHLY', currency: 'INR', amount: 300, total: 300, status: 'PAID', method: 'stripe', periodEnd: new Date(Date.now() + 86_400_000) } });
    expect((await change('client.end', await row('organisations', 'Acme Insights'))).warnings[0]).toMatch(/paid online \(SUB-T-1\)/);
    expect((await row('organisations', 'Acme Insights')).fields.subscription).toBe('Cancelled');
    await change('client.no-plan', await row('organisations', 'Acme Insights'));
    expect((await audit('superadmin.subscription_remove'))?.detail).toMatchObject({ bySuperAdmin: 'Master Person (Master Console)' });
  });

  it('switches features of one client, which then really count', async () => {
    await prisma.subscription.create({ data: { organizationId: tenant.org.id, planId: plans.pro, status: 'ACTIVE' } });
    const client = api(app, await login(app, tenant.users.ADMIN.email));
    await client.get('/tasks').expect(200);
    await change('client.feature', await row('client-features', /^Tasks of/, `&parent=${tenant.org.id}`), { web: 'off', phone: 'off' });
    await client.get('/tasks').expect(403);
    expect((await row('client-features', /^Tasks of/, `&parent=${tenant.org.id}`)).fields).toMatchObject({ web: false, webRule: 'Always off', inPlan: true });
    expect(await rows('client-features', `&parent=${owner.org.id}`)).toEqual([]);
    for (const id of [tenant.org.id]) expect(detailSchema.parse((await get(`organisations/${id}`).expect(200)).body).sections.length).toBeGreaterThan(3);
  });

  it('answers registrations', async () => {
    const waiting = (name: string, slug: string) => prisma.organization.create({ data: { name, slug, status: 'PENDING', registration: { contactName: 'W', requestedPlan: 'basic' }, users: { create: { email: `w@${slug}.test`, name: 'W', role: 'ADMIN', active: false, passwordHash: 'x' } } } });
    await waiting('Yes Ltd', 'yes-ltd'); await waiting('No Ltd', 'no-ltd');
    await change('registration.approve', await row('registrations', 'Yes Ltd'), { plan: plans.basic, trialDays: 7 });
    expect((await row('organisations', 'Yes Ltd')).fields).toMatchObject({ plan: 'Basic', subscription: 'Trial' });
    expect(sent.filter((m) => m.to.includes('w@yes-ltd.test'))).toHaveLength(1);
    expect((await change('registration.reject', await row('registrations', 'No Ltd'))).changes).toEqual([{ field: 'record', label: 'Record', from: 'No Ltd', to: null }]);
    expect(await rows('registrations')).toEqual([]);
  });

  it('changes what people of clients can do', async () => {
    const user = (role: string) => rows('users', `&q=${encodeURIComponent(`${role}@mc-tenant.test`)}`).then((r) => r[0]);
    await change('user.access', await user('viewer'), { phoneApp: false, featuresOff: 'tasks,reports' });
    expect(await prisma.user.findUnique({ where: { id: tenant.users.VIEWER.id } })).toMatchObject({ mobileAccess: false, featuresOff: ['tasks', 'reports'], mobileFeaturesOff: [] });
    await change('user.sign-out', await user('viewer'));
    await change('user.block', await user('viewer'));
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ email: 'viewer@mc-tenant.test', password: PASSWORD }).expect(401);
    await change('user.unblock', await user('viewer'));
    // People of the organisation that runs SampTrek are not reached.
    expect(await send({ id: 'cmd-owner-1', type: 'user.block', mode: 'execute', targetId: owner.users.PROJECT_MANAGER.id, params: {}, baseVersion: 'x' })).toMatchObject({ outcome: 'refused' });
    expect(await send({ id: 'cmd-owner-2', type: 'client.suspend', mode: 'execute', targetId: owner.org.id, params: {}, baseVersion: 'x' })).toMatchObject({ outcome: 'refused' });
  });

  it('makes and changes plans, and refuses to delete one in use', async () => {
    await change('plan.create', null, { code: 'mini', name: 'Mini', priceMonthly: 10, currency: 'inr', features: 'projects' });
    await change('plan.change', await row('plans', 'Mini'), { name: 'Mini plus', priceYearly: 99, currency: 'INR' });
    await change('plan.features', await row('plans', 'Mini plus'), { features: 'projects,tasks', phoneApp: true, phoneFeatures: 'tasks' });
    await change('plan.limits', await row('plans', 'Mini plus'), { limit_users: 3, limit_clients: 4, trafficAction: 'stop' });
    expect(await prisma.plan.findUnique({ where: { code: 'mini' } })).toMatchObject({ name: 'Mini plus', priceMonthly: null, priceYearly: 99, features: ['projects', 'tasks'], maxUsers: 3, limits: { clients: 4, trafficAction: 'stop' } });
    await change('plan.off', await row('plans', 'Mini plus'));
    await change('plan.on', await row('plans', 'Mini plus'));
    await change('plan.delete', await row('plans', 'Mini plus'));
    const pro = await row('plans', 'Pro');
    expect(await send({ id: 'cmd-plan-used', type: 'plan.delete', mode: 'preview', targetId: pro.id, params: {}, baseVersion: pro.version })).toMatchObject({ outcome: 'refused' });
    detailSchema.parse((await get(`plans/${pro.id}`).expect(200)).body);
  });

  it('records, confirms, turns down and cancels payments without using up an invoice number in a preview', async () => {
    const first = await change('invoice.record', null, { client: tenant.org.id, plan: plans.pro, interval: 'YEARLY', amount: 3000, method: 'bank_transfer', reference: 'UTR 1' });
    const second = await change('invoice.record', null, { client: tenant.org.id, plan: plans.pro, interval: 'MONTHLY', method: 'cash' });
    expect(Number(second.targetLabel!.slice(-5)) - Number(first.targetLabel!.slice(-5))).toBe(1);
    expect(await send({ id: 'cmd-pay-owner', type: 'invoice.record', mode: 'preview', targetId: null, params: { client: owner.org.id, plan: plans.pro, interval: 'MONTHLY', method: 'cash' }, baseVersion: null })).toMatchObject({ outcome: 'refused' });
    const invoice = (number: string, status: 'OPEN' | 'PENDING_REVIEW') => prisma.billingInvoice.create({ data: { number, status, organizationId: tenant.org.id, planId: plans.pro, interval: 'MONTHLY', currency: 'INR', amount: 300, total: 300, method: 'upi' } });
    await Promise.all([invoice('T-1', 'PENDING_REVIEW'), invoice('T-2', 'PENDING_REVIEW'), invoice('T-3', 'OPEN')]);
    await change('invoice.confirm', await row('invoices', 'T-1'), { note: 'Seen' });
    await change('invoice.reject', await row('invoices', 'T-2'), { note: 'Not on our account' });
    await change('invoice.cancel', await row('invoices', 'T-3'));
    expect((await row('invoices', 'T-1')).fields.status).toBe('Paid');
    detailSchema.parse((await get(`invoices/${(await row('invoices', 'T-1')).id}`).expect(200)).body);
  });

  it('answers tickets and enquiries under the admin\'s own name', async () => {
    await change('settings.support', await row('settings', 'Tickets and enquiries'), { ticketsOpen: true, enquiriesOpen: true, notifyEmail: 'team@mc-owner.test' });
    await prisma.supportTicket.create({ data: { number: 501, organizationId: tenant.org.id, createdById: tenant.users.ADMIN.id, createdByName: 'Admin', createdByEmail: 'admin@mc-tenant.test', category: 'Other', subject: 'Help', messages: { create: { fromTeam: false, authorName: 'Admin', body: 'Please help' } } } });
    await change('ticket.answer', await row('tickets', /Help/), { body: 'Done, try again.' });
    expect(sent.at(-1)).toMatchObject({ to: ['admin@mc-tenant.test'] });
    await change('ticket.note', await row('tickets', /Help/), { body: 'Only for us' });
    const t = await row('tickets', /Help/);
    const page = detailSchema.parse((await get(`tickets/${t.id}`).expect(200)).body);
    expect(page.sections[1]).toMatchObject({ kind: 'messages', messages: [{ who: 'Admin' }, { who: 'Master Person', text: 'Done, try again.' }, { note: 'Internal note' }] });
    const boss = (await rows('admins')).find((a) => a.fields.role === 'Super Admin')!;
    await change('ticket.change', t, { status: 'RESOLVED', priority: 'HIGH', assignee: boss.id });
    expect((await row('tickets', /Help/)).fields).toMatchObject({ status: 'Resolved', assigneeId: boss.id });
    await prisma.websiteEnquiry.create({ data: { name: 'Vi', company: 'Visitor Ltd', email: 'vi@visitor.test', topic: 'Prices', message: 'How much?' } });
    await change('enquiry.change', await row('enquiries', /Visitor/), { status: 'CONTACTED', notes: 'Called' });
    detailSchema.parse((await get(`enquiries/${(await row('enquiries', /Visitor/)).id}`).expect(200)).body);
  });

  it('manages integrations, SampConnect and the marketplace', async () => {
    await prisma.integrationSetting.create({ data: { organizationId: tenant.org.id, kind: 'smtp', secrets: 'sealed' } });
    expect(JSON.stringify(await rows('integrations'))).not.toContain('sealed');
    await change('integration.remove', (await rows('integrations'))[0]);
    await change('sampconnect.take', await row('sampconnect', 'mc-tenant'));
    expect((await row('sampconnect', 'mc-tenant')).fields.status).toBe('Taken away');
    await change('sampconnect.give', await row('sampconnect', 'mc-tenant'));

    const token = await login(app, owner.users.ADMIN.email);
    const up = (path: string, buf: Buffer, name: string) => request(app.getHttpServer()).post(`/api/v1/super-admin/marketplace/${path}`).set('Authorization', `Bearer ${token}`).attach('file', buf, name);
    await up('catalogue/import', t2oWorkbook(), 'Turn2Opinion attributes and options.xlsx').expect(201);
    await up('catalogue/import', mhoWorkbook(), 'MyHealthOpinions attributes and options.xlsx').expect(201);
    await up('rate-cards/import', Buffer.from(rateCardHtml()), 'Rate_Card_PREVIEW.html').expect(201);
    await change('rate-card.activate', await row('rate-cards', /^Version 1/));
    await change('rate-card.copy', await row('rate-cards', /^Version 1/));
    await change('rate-card.label', await row('rate-cards', /^Version 2/), { label: 'Spring' });
    await change('rate-card.delete', await row('rate-cards', /^Version 2/));
    const gender = async () => (await rows('attributes', '&q=gender'))[0];
    await change('attribute.off', await gender());
    await change('attribute.on', await gender());
    await change('attribute.rename', await gender(), { name: 'Sex' });
    await api(app, token).post('/super-admin/marketplace/templates').send({ name: 'Women', group: 'consumer', audience: 'cons', visibility: 'all', selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }] }).expect(201);
    await change('audience.change', await row('audiences', 'Women'), { name: 'Women 18+', about: 'All women' });
    await change('audience.publish', await row('audiences', 'Women 18+'));
    await change('audience.off', await row('audiences', 'Women 18+'));
    await change('audience.copy', await row('audiences', 'Women 18+'));
    await change('audience.delete', await row('audiences', 'Women 18+ (copy)'));
  });

  it('manages automatic rules and says whom a run would reach', async () => {
    await change('automation.ready-made', null, { rule: 'welcome' });
    expect(await audit('console.automation_ready_made')).toBeTruthy();
    await change('automation.create', null, { name: 'Trials', trigger: 'trial.ending', days: 30, action: 'email_org_admins', subject: 'Soon', message: 'Your trial ends on {{date}}' });
    await change('automation.change', await row('automations', 'Trials'), { name: 'Trials ending', days: 40 });
    const ran = await change('automation.run', await row('automations', 'Trials ending'));
    expect(ran.warnings[0]).toMatch(/^It fits 1: Yes Ltd/);
    expect(ran.message).toBe('Done for 1 client.');
    expect(await rows('automation-runs')).toHaveLength(1);
    detailSchema.parse((await get(`automations/${(await row('automations', 'Trials ending')).id}`).expect(200)).body);
    await change('automation.off', await row('automations', 'Trials ending'));
    await change('automation.on', await row('automations', 'Trials ending'));
    await change('automation.delete', await row('automations', 'Trials ending'));
  });

  it('changes the website and the status page', async () => {
    await change('page.change', await row('website-pages', 'Home'), { title: 'SampTrek for research', hidden: false });
    await change('redirect.add', null, { from: '/old', to: '/home' });
    await change('settings.website', await row('settings', 'Website identity'), { orgName: 'Sampledge', orgCountry: 'IN' });
    const web = (await request(app.getHttpServer()).get('/api/v1/public/website').expect(200)).body;
    expect(web).toMatchObject({ pages: { home: { title: 'SampTrek for research' } }, redirects: [{ from: '/old', to: '/home' }], organization: { name: 'Sampledge', country: 'IN' } });
    await change('redirect.remove', await row('redirects', '/old'));
    await change('settings.status', await row('settings', 'Public status page'), { enabled: true, title: 'Status', intro: '', components: 'app,links' });
    await change('incident.create', null, { title: 'Slow links', impact: 'minor', components: 'links', message: 'We are looking' });
    await change('incident.update', await row('incidents', 'Slow links'), { state: 'resolved', message: 'Solved', title: 'Slow links', components: 'links' });
    detailSchema.parse((await get(`incidents/${(await row('incidents', 'Slow links')).id}`).expect(200)).body);
    await change('incident.delete', await row('incidents', 'Slow links'));
    await change('incident.create', null, { title: 'Update', impact: 'maintenance', message: 'Planned', endsAt: '2099-01-01' });
    await change('maintenance.update', await row('incidents', 'Update'), { state: 'in_progress', title: 'Update' });
    expect((await rows('uptime')).map((r) => r.id)).toEqual(['links', 'app'].sort((a) => (a === 'app' ? -1 : 1)));
  });

  it('changes settings and console admins, and never shows a link', async () => {
    await change('settings.registration', await row('settings', 'Registration and trials'), { registrationOpen: true, trialDays: 21, plan: plans.basic });
    await change('settings.billing', await row('settings', 'Payments and invoices'), { onlineEnabled: true, offlineEnabled: true, offlineMethods: 'upi,cash', taxName: 'GST', taxPercent: 18 });
    await change('settings.backups', await row('settings', 'Backup schedule'), { schedule: 'off', hour: 3, weekday: '1', keep: 9, notifyOnFailure: true });
    const made = await change('admin.invite', null, { name: 'Sup Port', email: 'sup@mc-owner.test', role: 'SUPPORT' });
    expect(made.message).toBe('The link has been sent by email.');
    const link = /console\/welcome#([\w-]+)/.exec(sent.at(-1)!.text)![1];
    expect(JSON.stringify(await prisma.masterCommand.findMany())).not.toContain(link);
    await change('admin.change', await row('admins', 'Sup Port'), { name: 'Sup Port', role: 'VIEWER' });
    await change('admin.reset', await row('admins', 'Sup Port'));
    await change('admin.deactivate', await row('admins', 'Sup Port'));
    await change('admin.activate', await row('admins', 'Sup Port'));
    expect((await rows('admins')).find((a) => a.fields.role === 'Super Admin')!.commands).toEqual([]);
  });

  it('says no in SampTrek\'s own words, asks for the right permission, and notices a newer change', async () => {
    const org = await row('organisations', 'mc-tenant');
    const base = { type: 'client.rename', targetId: org.id, params: { name: 'New name' }, baseVersion: org.version };
    expect((await post('commands', { ...base, id: 'cmd-scope-1', mode: 'preview' }, 'plans.write')).status).toBe(403);
    expect((await post('commands', { ...base, type: 'client.nothing', id: 'cmd-scope-2', mode: 'preview' })).status).toBe(404);
    expect(await send({ ...base, params: {}, id: 'cmd-param-1', mode: 'preview' })).toMatchObject({ outcome: 'refused', message: 'Organisation is required.' });
    expect(await send({ ...base, params: { name: 'x', status: 'SUSPENDED' }, id: 'cmd-param-2', mode: 'execute' })).toMatchObject({ outcome: 'refused' });
    expect(await send({ ...base, params: { name: 'x' }, id: 'cmd-param-3', mode: 'preview' })).toMatchObject({ outcome: 'refused' });
    await prisma.organization.update({ where: { id: org.id }, data: { name: 'Changed here' } });
    expect(await send({ ...base, id: 'cmd-old-1', mode: 'execute' })).toMatchObject({ outcome: 'conflict' });
    const now = await row('organisations', 'Changed here');
    // The same command twice at the same moment is made once.
    const twice = { ...base, baseVersion: now.version, id: 'cmd-twice-1', mode: 'execute' };
    await Promise.all([send(twice), send(twice)]);
    expect(await prisma.auditEvent.count({ where: { action: 'superadmin.org_update', organizationId: org.id } })).toBe(1);
    await get('users/whatever').expect(404);
    const log = (await rows('audit')).map((r) => r.fields);
    expect(log.every((f) => f.who !== 'Removed user')).toBe(true);
    expect(log.some((f) => f.from === 'Master Console' && f.who === 'Master Person (Master Console)')).toBe(true);
  });

  it('has every change covered by a test here', () => {
    // These need another system: SampConnect, or a place for backups.
    const elsewhere = ['sampconnect.retry', 'settings.sampconnect-on', 'settings.sampconnect-off', 'settings.sampconnect-test', 'backup.start', 'backup.verify'];
    expect(COMMANDS.map((c) => c.type).filter((t) => !done.has(t)).sort()).toEqual(elsewhere.sort());
    expect(LISTS.length).toBe(24);
  });

  describe('free trials from a website', () => {
    const person = { company: 'Trial Co', name: 'Tia', email: 'tia@trial.test', phone: null, country: 'IN', source: 'sampledge.com' };
    const start = async (b: object) => trialStartResultSchema.parse((await post('trial/start', b).expect(200)).body);
    const status = async () => trialStatusSchema.parse((await get('trial').expect(200)).body);
    const save = async (settings: object, baseVersion?: string) => trialSaveResultSchema.parse((await post('trial', { baseVersion: baseVersion ?? (await status()).version, settings }).expect(200)).body);

    it('offers what a Master admin chose, and leaves the trial of the registration form alone', async () => {
      const first = await status();
      expect(first).toMatchObject({ blocked: null, appliesTo: 'new', days: 21, plan: 'basic' });
      expect(first.features.find((f) => f.key === 'tasks')!.included).toBe(false);
      const r = await save({ days: 10, plan: 'basic', features: { tasks: true, projects: false }, limits: { users: 2, clients: 1 } });
      expect(r.outcome).toBe('applied');
      expect(r.status).toMatchObject({ days: 10 });
      expect(r.status.limits.find((l) => l.key === 'users')!.value).toBe(2);
      expect((await save({ days: 3, plan: 'basic', features: {}, limits: {} }, first.version)).outcome).toBe('conflict');
      expect(await save({ days: 3, plan: 'none', features: { nope: true }, limits: { clients: 1.5 } })).toMatchObject({ outcome: 'refused', fields: { plan: expect.any(String), nope: expect.any(String), clients: expect.any(String) } });
      expect((await prisma.organization.findUniqueOrThrow({ where: { id: owner.org.id } })).platformSettings).toMatchObject({ trialDays: 21, registrationOpen: true });
    });

    it('starts one trial for an id, also when asked twice at once, with one email and the chosen features', async () => {
      const mails = sent.length;
      const [a, b] = await Promise.all([start({ id: 'trial-0001', ...person }), start({ id: 'trial-0001', ...person })]);
      expect(a).toEqual(b);
      expect(a.outcome).toBe('started');
      expect(await start({ id: 'trial-0001', ...person })).toEqual(a);
      const orgs = await prisma.organization.findMany({ where: { name: 'Trial Co' }, include: { subscription: true, users: true, featureOverrides: true } });
      expect(orgs).toHaveLength(1);
      expect(orgs[0]).toMatchObject({ id: a.outcome === 'started' && a.client.id, subscription: { status: 'TRIAL', maxUsers: 2, limits: { clients: 1 } }, users: [{ email: 'tia@trial.test', role: 'ADMIN', passwordSetAt: null }] });
      expect(sent.slice(mails).filter((m) => m.to.includes('tia@trial.test') && m.text.includes('/set-password?token='))).toHaveLength(1);
      expect((await audit('superadmin.org_create'))?.detail).toMatchObject({ source: 'sampledge.com', bySuperAdmin: 'Master Person (Master Console)' });
      // Really enforced: tasks are in although Basic has none, projects are out although Basic has them.
      await prisma.user.update({ where: { id: orgs[0].users[0].id }, data: { passwordHash: (await prisma.user.findUniqueOrThrow({ where: { id: tenant.users.ADMIN.id } })).passwordHash, passwordSetAt: new Date() } });
      const tia = api(app, await login(app, 'tia@trial.test'));
      await tia.get('/tasks').expect(200);
      await tia.get('/projects').expect(403);
      expect((await row('organisations', 'Trial Co')).fields).toMatchObject({ subscription: 'Trial', plan: 'Basic' });
    });

    it('creates nothing for a known email, without email, or when something fails halfway', async () => {
      const count = () => Promise.all([prisma.organization.count(), prisma.user.count(), prisma.clientInvitation.count(), prisma.subscription.count()]);
      const before = await count();
      const mails = sent.length;
      expect((await start({ id: 'trial-0002', ...person, email: 'TIA@trial.test' })).outcome).toBe('exists');
      const two = await Promise.all([start({ id: 'trial-0003', ...person, company: 'Twin A', email: 'twin@trial.test' }), start({ id: 'trial-0004', ...person, company: 'Twin B', email: 'twin@trial.test' })]);
      expect(two.map((r) => r.outcome).sort()).toEqual(['exists', 'started']);
      expect(await count()).toEqual(before.map((x) => x + 1));
      expect(sent.slice(mails).filter((m) => m.text.includes('/set-password?token='))).toHaveLength(1);

      await prisma.consoleSettings.update({ where: { id: 'console' }, data: { clientInvitation: false } });
      expect((await status()).blocked).toMatch(/switched off/);
      expect((await start({ id: 'trial-0005', ...person, email: 'late@trial.test' })).outcome).toBe('refused');
      await prisma.consoleSettings.update({ where: { id: 'console' }, data: { clientInvitation: true } });

      // An answer that cannot be saved takes the whole client with it.
      const middle = await count();
      await prisma.$runCommandRaw({ collMod: 'MasterCommand', validator: { type: { $ne: 'trial.start' } } });
      await post('trial/start', { id: 'trial-0006', ...person, email: 'half@trial.test' }).expect(500);
      await prisma.$runCommandRaw({ collMod: 'MasterCommand', validator: {} });
      expect(await count()).toEqual(middle);
      expect((await start({ id: 'trial-0006', ...person, company: 'Half', email: 'half@trial.test' })).outcome).toBe('started');
    });
  });
});
