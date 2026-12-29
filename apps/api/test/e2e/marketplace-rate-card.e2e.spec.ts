import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { mhoWorkbook, t2oWorkbook } from './catalogue-fixture';
import { api, createApp, login, makeOrg, resetDb } from './helpers';
import { rateCardHtml } from './rate-card-fixture';
import { optionShares } from '../../src/marketplace/pricing-engine';
import { ageBands } from '../../src/marketplace/catalogue-rules';
import { settingErrors } from '../../src/marketplace/catalogue.service';

/**
 * Marketplace phase 3 (docs/MARKETPLACE_RATE_CARD.md): rate card versions in the Console Admin and SampTrek's own
 * CPI and feasibility model on catalogue attributes. Feasibility is always an estimate; no counts come from anyone.
 * The rate card here is invented (test/e2e/rate-card-fixture.ts).
 */
describe('Marketplace rate card and simulator (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let token: string;
  let sa: ReturnType<typeof api>;
  let tenantAdmin: ReturnType<typeof api>;
  let v1: string;
  const upload = (path: string, buf: Buffer, name: string) =>
    request(app.getHttpServer()).post(`/api/v1/super-admin/marketplace/${path}`).set('Authorization', `Bearer ${token}`).attach('file', buf, name);
  const base = { countryCode: 'US', audience: 'cons', loi: 15, ir: 30, n: 200 };

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all([prisma.rateCardVersion.deleteMany(), prisma.audienceModelAttribute.deleteMany(), prisma.audienceModelOption.deleteMany(), prisma.catalogueOption.deleteMany(), prisma.catalogueAttribute.deleteMany(), prisma.catalogueImport.deleteMany(), prisma.attributeSetting.deleteMany()]);
    const owner = await makeOrg(prisma, 'rc-owner');
    const tenant = await makeOrg(prisma, 'rc-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    token = await login(app, owner.users.ADMIN.email);
    sa = api(app, token);
    tenantAdmin = api(app, await login(app, tenant.users.ADMIN.email));
    await upload('catalogue/import', t2oWorkbook(), 'Turn2Opinion attributes and options.xlsx').expect(201);
    await upload('catalogue/import', mhoWorkbook(), 'MyHealthOpinions attributes and options.xlsx').expect(201);
  });
  afterAll(() => app.close());

  it('imports the pricing team’s preview page as a draft, without running it, and only once', async () => {
    const res = await upload('rate-cards/import', Buffer.from(rateCardHtml()), 'Rate_Card_PREVIEW.html').expect(201);
    expect(res.body).toMatchObject({ duplicate: false, version: { version: 1, dataVersion: '2099.02', status: 'DRAFT', source: 'html' } });
    // The preview's rule on its own panel ids cannot apply to SampTrek's catalogue: left out, and said so.
    expect(res.body.version.notes.join(' ')).toMatch(/Preview panel rule/);
    v1 = res.body.version.id;
    const full = (await sa.get(`/super-admin/marketplace/rate-cards/${v1}`).expect(200)).body;
    expect(full.summary).toMatchObject({ markets: 3, priceGrids: 5, audiences: 7, loiBands: 13, irBands: 10, rules: 1 });
    expect(full.data.settings.rules.map((r: { name: string }) => r.name)).toEqual(['India floor']);

    const again = await upload('rate-cards/import', Buffer.from(rateCardHtml()), 'copy.html').expect(201);
    expect(again.body).toMatchObject({ duplicate: true, version: { id: v1 } });
    const bad = await upload('rate-cards/import', Buffer.from('<html><script>const a = 1</script></html>'), 'x.html').expect(400);
    expect(bad.body.code).toBe('RATE_CARD_FORMAT');

    await tenantAdmin.get('/super-admin/marketplace/rate-cards').expect(403);
    await tenantAdmin.post('/super-admin/marketplace/simulate').send(base).expect(403);
  });

  it('prices only on an active version, and shows CPI and feasibility as an estimate', async () => {
    expect((await sa.post('/super-admin/marketplace/simulate').send(base).expect(409)).body.code).toBe('NO_ACTIVE_RATE_CARD');
    await sa.post(`/super-admin/marketplace/rate-cards/${v1}/activate`).expect(201);

    const r = (await sa.post('/super-admin/marketplace/simulate').send(base).expect(201)).body;
    // grid 1.00 × (1 + 0.1·3) LOI 11-15 × (1 + 0.25·2) IR 30-49% = 1.95, × 1.2 United States = 2.34
    expect(r).toMatchObject({ basis: 'estimate', rateCardId: v1, rateCardVersion: 1, market: 'United States', baseCpi: 2.34, recommendedCpi: 2.34, status: 'ok' });
    expect(r.minimumCpi).toBeCloseTo(2.34 * 0.7, 1);
    expect(r.feasible).toBeGreaterThan(200);
    expect(r.fieldDays).toBeGreaterThan(1);

    const unknown = (await sa.post('/super-admin/marketplace/simulate').send({ ...base, countryCode: 'FR' }).expect(201)).body;
    expect(unknown).toMatchObject({ marketOnRateCard: false, market: 'Global baseline' });
    expect(unknown.warnings.join(' ')).toMatch(/global baseline/);

    const inr = (await sa.post('/super-admin/marketplace/simulate').send({ ...base, currency: 'INR' }).expect(201)).body;
    expect(inr.converted).toEqual({ recommendedCpi: 187.2, minimumCpi: expect.any(Number), rate: 80 });
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, currency: 'EUR' }).expect(400)).body.code).toBe('SIMULATION_INVALID');
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, loi: 90 }).expect(400)).body.code).toBe('SIMULATION_INVALID');
  });

  it('targets on catalogue attributes by their original keys, named by short name only', async () => {
    const plain = (await sa.post('/super-admin/marketplace/simulate').send(base).expect(201)).body;
    const r = (await sa.post('/super-admin/marketplace/simulate').send({
      ...base,
      selections: [
        { panel: 't2o', key: 'gender', chosen: ['Female'] },
        { panel: 't2o', key: 'household-income', chosen: ['up to 30000'], mode: 'hard', targets: { 'up to 30000': 200 } },
        { panel: 't2o', key: 'state', chosen: ['US-CA'] },
      ],
    }).expect(201)).body;
    expect(r.irEstimated).toBeLessThan(30);
    expect(r.recommendedCpi).toBeGreaterThan(plain.recommendedCpi);
    expect(r.feasible).toBeLessThan(plain.feasible);
    const text = r.lines.map((l: { label: string }) => l.label).join(' | ');
    expect(text).toMatch(/Targeting · Gender \(1 selected\)/);
    expect(text).toMatch(/Targeting · Household income/);
    expect(text).not.toMatch(/What is your current household income/);
    expect(r.cells).toEqual([expect.objectContaining({ kind: 'hard', label: 'Household income: up to 30000', target: 200 })]);

    // Personal data is never a filter; a switched-off attribute is not offered; an attribute must be asked of the audience.
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, selections: [{ panel: 't2o', key: 'mail', chosen: ['x'] }] }).expect(400)).body.code).toBe('ATTRIBUTE_NOT_USABLE');
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, selections: [{ panel: 'mho', key: 'diabetes', chosen: ['yes'] }] }).expect(400)).body.message).toMatch(/not on the MHO panel/);
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, audience: 'hcp', selections: [{ panel: 'mho', key: 'diabetes', chosen: ['yes'] }] }).expect(400)).body.code).toBe('ATTRIBUTE_NOT_IN_AUDIENCE');
    const consoles = await prisma.attributeSetting.findUniqueOrThrow({ where: { panel_sourceKey: { panel: 't2o', sourceKey: 'consoles' } } });
    await sa.put(`/super-admin/marketplace/attributes/${consoles.id}`).send({ marketplaceEnabled: false }).expect(200);
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, selections: [{ panel: 't2o', key: 'consoles', chosen: ['Xbox'] }] }).expect(400)).body.code).toBe('ATTRIBUTE_OFF');
    await sa.put(`/super-admin/marketplace/attributes/${consoles.id}`).send({ marketplaceEnabled: true }).expect(200);

    const pt = (await sa.post('/super-admin/marketplace/simulate').send({ countryCode: 'IN', audience: 'pt', loi: 10, ir: 20, n: 50, selections: [{ panel: 'mho', key: 'diabetes', chosen: ['yes'] }] }).expect(201)).body;
    expect(pt).toMatchObject({ basis: 'estimate', market: 'India' });
    expect(pt.irEstimated).toBe(15); // yes/no health question: 15% say yes in the model
  });

  it('never changes an active version: copy, edit, activate; earlier quotes keep their version', async () => {
    const locked = await sa.put(`/super-admin/marketplace/rate-cards/${v1}`).send({ settings: { benchmark: { maxDiscount: 10 } } }).expect(409);
    expect(locked.body.code).toBe('RATE_CARD_LOCKED');

    const copy = (await sa.post(`/super-admin/marketplace/rate-cards/${v1}/copy`).expect(201)).body;
    expect(copy).toMatchObject({ version: 2, status: 'DRAFT', source: 'copy', copiedFromId: v1 });
    await sa.put(`/super-admin/marketplace/rate-cards/${copy.id}`).send({ label: 'US +10%', markets: [['United States', 'North America', 1.32, 1.43, 1.5]], settings: { benchmark: { maxDiscount: 20 } } }).expect(200);
    await sa.put(`/super-admin/marketplace/rate-cards/${copy.id}`).send({ markets: [['Atlantis', '', 1, 1, 1]] }).expect(400);
    await sa.put(`/super-admin/marketplace/rate-cards/${copy.id}`).send({ settings: { benchmark: { maxDiscount: 120 } } }).expect(400);

    // The draft can be tried in the simulator before it is active.
    const tried = (await sa.post('/super-admin/marketplace/simulate').send({ ...base, rateCardId: copy.id }).expect(201)).body;
    expect(tried).toMatchObject({ rateCardVersion: 2, baseCpi: 2.57 });

    await sa.post(`/super-admin/marketplace/rate-cards/${copy.id}/activate`).expect(201);
    const list = (await sa.get('/super-admin/marketplace/rate-cards').expect(200)).body;
    expect(list.activeId).toBe(copy.id);
    expect(list.items.map((v: { version: number; status: string }) => [v.version, v.status])).toEqual([[2, 'ACTIVE'], [1, 'RETIRED']]);
    expect((await sa.post('/super-admin/marketplace/simulate').send(base).expect(201)).body).toMatchObject({ rateCardVersion: 2, baseCpi: 2.57 });
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, rateCardId: v1 }).expect(201)).body).toMatchObject({ rateCardVersion: 1, baseCpi: 2.34 });

    await sa.delete(`/super-admin/marketplace/rate-cards/${v1}`).expect(409);
    const exported = (await sa.get(`/super-admin/marketplace/rate-cards/${copy.id}/export`).expect(200)).body;
    expect(exported).toMatchObject({ format: 'samptrek-rate-card', version: 2 });
    const back = (await upload('rate-cards/import', Buffer.from(JSON.stringify(exported)), 'rate-card-v2.json').expect(201)).body;
    expect(back.version).toMatchObject({ version: 3, status: 'DRAFT', source: 'json' });
    expect((await sa.get(`/super-admin/marketplace/rate-cards/${back.version.id}`).expect(200)).body.data.markets[1]).toEqual(['United States', 'North America', 1.32, 1.43, 1.5]);
    await sa.delete(`/super-admin/marketplace/rate-cards/${back.version.id}`).expect(200);

    const actions = (await prisma.auditEvent.findMany({ where: { action: { startsWith: 'marketplace.rate_card' } }, orderBy: { createdAt: 'asc' } })).map((a) => a.action);
    expect(actions).toEqual(['marketplace.rate_card_imported', 'marketplace.rate_card_activated', 'marketplace.rate_card_copied', 'marketplace.rate_card_edited', 'marketplace.rate_card_activated', 'marketplace.rate_card_imported', 'marketplace.rate_card_deleted']);
  });
  it('prebuilds an uplift and option shares for every attribute, which the Console Admin can change and reset', async () => {
    const list = (await sa.get('/super-admin/marketplace/model/attributes?panel=t2o&pageSize=100').expect(200)).body;
    const keys = list.items.map((a: { sourceKey: string }) => a.sourceKey);
    expect(keys).toEqual(expect.arrayContaining(['gender', 'household-income', 'consoles', 'state']));
    expect(keys).not.toContain('mail'); // personal data has no model
    const g = list.items.find((a: { sourceKey: string }) => a.sourceKey === 'gender');
    expect(g).toMatchObject({ name: 'Gender', uplift: { prebuilt: 1, value: 1, changed: false }, changedShares: 0 });

    const detail = (await sa.get('/super-admin/marketplace/model/attributes/t2o/gender').expect(200)).body;
    expect(detail.options.map((o: { label: string; prebuiltPct: number }) => [o.label, o.prebuiltPct])).toEqual([['Male', 49], ['Female', 49], ['Other', 2]]);
    const income = (await sa.get('/super-admin/marketplace/model/attributes/t2o/household-income?country=US').expect(200)).body;
    expect(income).toMatchObject({ byCountry: true, options: [expect.objectContaining({ country: 'US', prebuiltPct: 50 }), expect.objectContaining({ country: 'US', prebuiltPct: 50 })] });

    const before = (await sa.post('/super-admin/marketplace/simulate').send({ ...base, ir: 80, selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }] }).expect(201)).body;
    expect(before.irEstimated).toBe(49);
    const changed = (await sa.put('/super-admin/marketplace/model/attributes/t2o/gender').send({ upliftPct: 10, shares: { Female: 30 } }).expect(200)).body;
    expect(changed.uplift).toEqual({ prebuilt: 1, value: 10, changed: true });
    expect(changed.options.find((o: { label: string }) => o.label === 'Female')).toMatchObject({ prebuiltPct: 49, sharePct: 30, changed: true });
    await sa.put('/super-admin/marketplace/model/attributes/t2o/gender').send({ shares: { Robot: 5 } }).expect(400);
    await sa.put('/super-admin/marketplace/model/attributes/t2o/mail').send({ upliftPct: 5 }).expect(400);

    const after = (await sa.post('/super-admin/marketplace/simulate').send({ ...base, ir: 80, selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }] }).expect(201)).body;
    expect(after.irEstimated).toBe(30);
    expect(after.feasible).toBeLessThan(before.feasible);
    const line = (r: { lines: { label: string; amount: number }[] }) => r.lines.find((l) => l.label.startsWith('Targeting · Gender'))!.amount;
    expect(line(after)).toBeGreaterThan(line(before) * 5);
    expect((await sa.get('/super-admin/marketplace/model/attributes?panel=t2o&changed=true').expect(200)).body.items.map((a: { sourceKey: string }) => a.sourceKey)).toEqual(['gender']);

    await sa.delete('/super-admin/marketplace/model/attributes/t2o/gender').expect(200);
    expect((await sa.post('/super-admin/marketplace/simulate').send({ ...base, selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }] }).expect(201)).body.irEstimated).toBe(49);
    expect((await prisma.auditEvent.count({ where: { action: { in: ['marketplace.model_changed', 'marketplace.model_reset'] } } }))).toBe(2);

    // Age bands follow an online adult panel, not an even split.
    const ages = optionShares({ label: 'Age', answerType: 'Single choice', options: ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'].map((l) => ({ label: l, savedValue: l })) });
    expect(ages['25-34']!).toBeGreaterThan(ages['65+']!);
    expect(Object.values(ages).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 5);
    // The typed age question is offered as age bands, not refused as free text; other typed answers still are.
    expect(settingErrors([{ sourceKey: 'age', label: 'Age', answerType: 'Typed text', optionCount: 0, directIdentifier: false }])).toEqual([]);
    expect(settingErrors([{ sourceKey: 'asthma-age', label: 'Age at diagnosis', answerType: 'Typed text', optionCount: 0, directIdentifier: false }])).toEqual(['FREE_TEXT']);
    expect(ageBands('adult').map((b) => b.savedValue)).toEqual(['age:18-24', 'age:25-34', 'age:35-44', 'age:45-54', 'age:55-64', 'age:65+']);
    const teen = optionShares({ label: 'Age', answerType: 'Single choice', options: ageBands('teen') });
    expect(Object.values(teen).every((v) => Math.abs(v - 0.2) < 1e-9)).toBe(true);
  });
});

