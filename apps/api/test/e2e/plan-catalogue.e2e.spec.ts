import { INestApplication } from '@nestjs/common';
import { generateKeyPairSync } from 'crypto';
import request from 'supertest';
import { manifest, scopeOf } from '../../src/master/manifest';
import { PlanEdit, PlansChange, plansSaveResultSchema, PlansStatus, plansStatusSchema, PublicPlans, publicPlansSchema } from '../../src/master/plans';
import { signRequest } from '../../src/master/signing';
import { PrismaClient } from '../../src/prisma/client';
import { manifestSchema } from './master-contract';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

const master = generateKeyPairSync('ed25519');

/** Plans, features and prices: changed in the Master Samp Console, shown on SampTrek's own website (docs/PLANS_AND_PRICES.md). */
describe('Plans from the Master Samp Console (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let client: Awaited<ReturnType<typeof makeOrg>>;
  let sa: ReturnType<typeof api>;
  let admin: ReturnType<typeof api>;
  const http = () => request(app.getHttpServer());
  const call = (method: 'GET' | 'POST', path: string, data?: object, scope = scopeOf(method, path) ?? 'x') => {
    const body = data ? JSON.stringify(data) : '';
    const auth = signRequest({ privateKey: master.privateKey, keyId: 'k', app: 'samptrek', actor: { id: 'm1', name: 'Master Person' }, scope, method, path: `/api/v1/master/v1/${path}`, body });
    const r = (method === 'GET' ? http().get(`/api/v1/master/v1/${path}`) : http().post(`/api/v1/master/v1/${path}`).set('Content-Type', 'application/json')).set('Authorization', `Bearer ${auth}`);
    return body ? r.send(body) : r;
  };
  const status = async (): Promise<PlansStatus> => plansStatusSchema.parse((await call('GET', 'plan-catalogue').expect(200)).body);
  const save = async (change: PlansChange, baseVersion?: string) => plansSaveResultSchema.parse((await call('POST', 'plan-catalogue', { baseVersion: baseVersion ?? (await status()).version, change }).expect(200)).body);
  const site = async (): Promise<PublicPlans> => publicPlansSchema.strict().parse((await http().get('/api/v1/public/plans').expect(200)).body);
  const plan = async (name: string) => (await status()).plans.find((p) => p.name === name)!;
  const edit = async (name: string, p: PlanEdit) => save({ kind: 'change', id: (await plan(name)).id, plan: p });
  const applied = async (r: ReturnType<typeof save>) => { const x = await r; expect(x).toMatchObject({ outcome: 'applied' }); return x; };
  const signUp = async () => (await http().get('/api/v1/public/register').expect(200)).body.plans as { name: string; priceMonthly: number | null }[];

  beforeAll(async () => {
    process.env.MASTER_CONSOLE_KEYS = `k=${master.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1]}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await prisma.automationRule.deleteMany();
    await prisma.plan.deleteMany();
    owner = await makeOrg(prisma, 'pl-owner');
    client = await makeOrg(prisma, 'pl-client');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true, platformSettings: { registrationOpen: true } } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    sa = api(app, await login(app, owner.users.ADMIN.email));
    admin = api(app, await login(app, client.users.ADMIN.email));
    await status(); // makes the first plans
    await sa.put(`/super-admin/organizations/${client.org.id}/subscription`).send({ planCode: 'starter', status: 'ACTIVE' }).expect(200);
  });
  afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await prisma.plan.deleteMany({ where: { subscriptions: { none: {} } } }); await app.close(); });

  it('offers its plans as the contract asks', async () => {
    expect(manifestSchema.parse(manifest()).plans).toEqual({ readScope: 'plans.read', writeScope: 'plans.write' });
    await call('POST', 'plan-catalogue', { baseVersion: 'x', change: { kind: 'order', ids: [] } }, 'plans.read').expect(403);
    const s = await status();
    expect(s.plans.map((p) => p.name)).toEqual(['Starter', 'Professional', 'Enterprise']);
    expect(s.plans[0]).toMatchObject({ subscribers: 1, public: true, active: true, prices: [] });
    const listed = (await call('GET', 'plans').expect(200)).body.items as { id: string }[];
    expect(listed.map((p) => p.id)).toEqual(s.plans.map((p) => p.id));
  });

  it('reads a plan saved before these columns existed', async () => {
    const { id } = await plan('Enterprise');
    await prisma.$runCommandRaw({ update: 'Plan', updates: [{ q: { _id: id }, u: { $unset: { public: '', highlighted: '', points: '' } } }] });
    expect(await plan('Enterprise')).toMatchObject({ public: true, highlighted: false, points: [] });
    expect((await site()).plans.map((p) => p.name)).toContain('Enterprise');
  });

  it('charges the new price, and the website and sign-up show the same one', async () => {
    await applied(edit('Starter', { prices: [{ currency: 'INR', every: 'month', amount: 1999.5 }, { currency: 'INR', every: 'year', amount: 19990 }], highlighted: true, points: ['Help by email'] }));
    await applied(edit('Starter', { prices: [{ currency: 'INR', every: 'month', amount: 2499 }] }));
    const shown = (await site()).plans[0];
    expect(shown).toMatchObject({ name: 'Starter', prices: [{ currency: 'INR', every: 'month', amount: 2499 }], highlighted: true, points: ['Help by email'] });
    expect((await signUp())[0]).toMatchObject({ name: 'Starter', priceMonthly: 2499 });
    const invoice = (await admin.post('/billing/offline').send({ planCode: 'starter', interval: 'MONTHLY', method: 'bank_transfer', paidOn: '2026-12-30', reference: 'UTR-1' })).body;
    expect(invoice).toMatchObject({ currency: 'INR' });
    expect(Number(invoice.amount)).toBe(2499);
    const entry = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'superadmin.plan_update' }, orderBy: { createdAt: 'desc' } });
    expect(entry).toMatchObject({ actorId: 'master:m1', detail: { byConsole: 'Master Person', changed: { priceMonthly: { from: 1999.5, to: 2499 }, priceYearly: { from: 19990, to: null } } } });
  });

  it('adds a plan that stays hidden until it is public, and shows the order', async () => {
    await applied(save({ kind: 'add', plan: { name: 'Growth Plus', text: 'For growing teams', features: ['projects', 'phone-app', 'phone-app:projects'], limits: { users: 12 } } }));
    await applied(save({ kind: 'add', plan: { name: 'Growth plus' } }));
    const s = await status();
    expect(s.plans.map((p) => p.name)).toEqual(['Starter', 'Professional', 'Enterprise', 'Growth Plus', 'Growth plus']);
    expect(s.plans[3]).toMatchObject({ public: false, active: true, features: ['projects', 'phone-app', 'phone-app:projects'], limits: { users: 12, projects: null } });
    expect((await prisma.plan.findMany({ where: { name: { startsWith: 'Growth' } }, orderBy: { sortOrder: 'asc' } })).map((p) => p.code)).toEqual(['growth-plus', 'growth-plus-2']);
    const names = async () => [(await site()).plans.map((p) => p.name), (await signUp()).map((p) => p.name)];
    expect(await names()).toEqual([['Starter', 'Professional', 'Enterprise'], ['Starter', 'Professional', 'Enterprise']]);
    const text = JSON.stringify(await site());
    expect(text).not.toMatch(/Growth|subscribers/);
    await applied(edit('Growth Plus', { public: true, prices: [{ currency: 'INR', every: 'month', amount: 10 }] }));
    const ids = (await status()).plans.map((p) => p.id);
    await applied(save({ kind: 'order', ids: [ids[3], ids[0], ids[1], ids[2], ids[4]] }));
    expect((await names())[0]).toEqual(['Growth Plus', 'Starter', 'Professional', 'Enterprise']);
    expect((await names())[1]).toEqual(['Growth Plus', 'Starter', 'Professional', 'Enterprise']);
    expect(await save({ kind: 'order', ids: ids.slice(1) })).toMatchObject({ outcome: 'refused' });
  });

  it('a feature switched off in a plan is refused to its clients', async () => {
    await admin.get('/clients').expect(200);
    const features = (await plan('Starter')).features;
    await applied(edit('Starter', { features: features.filter((f) => f !== 'clients') }));
    await admin.get('/clients').expect(403);
    expect((await site()).plans.find((p) => p.name === 'Starter')!.features.find((f) => f.name === 'Clients' && f.group === 'Partners')).toMatchObject({ included: false });
    await applied(edit('Starter', { features }));
    await admin.get('/clients').expect(200);
    // The phone app goes off as a whole, and keeps its choice for later.
    const before = await prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } });
    await applied(edit('Starter', { features: features.filter((f) => !f.startsWith('phone-app')) }));
    expect(await prisma.plan.findUniqueOrThrow({ where: { code: 'starter' } })).toMatchObject({ mobileEnabled: false, mobileFeatures: before.mobileFeatures });
    await applied(edit('Starter', { features }));
    expect((await plan('Starter')).features).toEqual(features);
  });

  it('limits count at once, and one that is left out stays', async () => {
    await applied(edit('Starter', { limits: { clients: 0 } }));
    expect((await plan('Starter')).limits).toMatchObject({ clients: 0, vendors: 25, users: 5, completesPerMonth: 5000 });
    expect((await admin.post('/clients').send({ name: 'One too many', code: 'ONE' }).expect(403)).body.message).toContain('Your plan allows 0 clients');
    await applied(edit('Starter', { limits: { clients: null } }));
    await admin.post('/clients').send({ name: 'Fine now', code: 'FINE' }).expect(201);
  });

  it('a plan that is off or hidden cannot be chosen, and its clients keep working', async () => {
    const buy = (planCode: string) => admin.post('/billing/offline').send({ planCode, interval: 'MONTHLY', method: 'bank_transfer', paidOn: '2026-12-30', reference: 'UTR-2' });
    const offered = async () => ((await admin.get('/billing').expect(200)).body.plans as { name: string }[]).map((p) => p.name);
    expect(await offered()).toContain('Growth Plus');
    await applied(edit('Growth Plus', { public: false }));
    expect(await offered()).not.toContain('Growth Plus');
    expect((await buy('growth-plus').expect(400)).body.message).toBe('That plan is not offered');
    await applied(edit('Growth Plus', { public: true, active: false }));
    expect((await buy('growth-plus').expect(400)).body.message).toBe('That plan is not offered');
    await applied(edit('Starter', { active: false }));
    await admin.get('/projects').expect(200);
    expect((await site()).plans.map((p) => p.name)).toEqual(['Professional', 'Enterprise']);
    expect((await signUp()).map((p) => p.name)).toEqual(['Professional', 'Enterprise']);
    await applied(edit('Starter', { active: true }));
  });

  it('notices a newer change, and marks what it cannot save', async () => {
    const old = await status();
    const id = old.plans.find((p) => p.name === 'Starter')!.id;
    await sa.patch(`/super-admin/plans/${id}`).send({ description: 'Changed in SampTrek' }).expect(200);
    expect(await save({ kind: 'change', id, plan: { name: 'Lost' } }, old.version)).toMatchObject({ outcome: 'conflict', status: { version: (await status()).version } });
    // Two at the same moment from one version: one counts.
    const v = (await status()).version;
    const other = old.plans.find((p) => p.name === 'Professional')!.id;
    const both = await Promise.all([save({ kind: 'change', id, plan: { text: 'One' } }, v), save({ kind: 'change', id: other, plan: { text: 'Two' } }, v)]);
    expect(both.map((r) => r.outcome).sort()).toEqual(['applied', 'conflict']);
    const bad = async (p: PlanEdit, field: string) => { const before = (await status()).version; const r = await save({ kind: 'change', id, plan: p }); expect(r.outcome).toBe('refused'); expect(Object.keys(r.fields ?? {})).toEqual([field]); expect(r.status.version).toBe(before); };
    await bad({ prices: [{ currency: 'INR', every: 'month', amount: 1 }, { currency: 'USD', every: 'year', amount: 1 }] }, 'prices');
    await bad({ prices: [{ currency: 'INR', every: 'quarter', amount: 1 }] }, 'prices');
    await bad({ prices: [{ currency: 'INR', every: 'month', amount: 500_000_000 }] }, 'prices');
    await bad({ features: ['flying'] }, 'features.flying');
    await bad({ features: ['phone-app:projects'] }, 'features.phone-app');
    await bad({ limits: { users: 1.5 } }, 'limits.users');
    await bad({ limits: { rockets: 1 } }, 'limits.rockets');
    expect(await save({ kind: 'subscriptions', on: false })).toMatchObject({ outcome: 'refused' });
    expect(await save({ kind: 'change', id: 'gone', plan: { name: 'X' } })).toMatchObject({ outcome: 'refused' });
  });
});
