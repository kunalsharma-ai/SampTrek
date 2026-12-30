import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { isDirectIdentifier, sensitivityFor, shortLabel, withTopic } from '../../src/marketplace/catalogue-rules';
import { PrismaClient } from '../../src/prisma/client';
import { makeWorkbook, mhoWorkbook, t2oWorkbook } from './catalogue-fixture';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

/**
 * Marketplace phase 2 (docs/MARKETPLACE_CATALOGUE.md): panel workbooks are imported with their original keys,
 * personal data never becomes a filter, nothing is restricted (Kunal, 30 Dec 2026), and long lists are searched on the
 * server. SampTrek has no MADP connection: Supply360 matches launched attributes to MADP itself.
 */
describe('Marketplace attribute catalogue (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let token: string;
  let sa: ReturnType<typeof api>;
  let tenantAdmin: ReturnType<typeof api>;
  const upload = (buf: Buffer, name = 'Turn2Opinion attributes and options.xlsx') =>
    request(app.getHttpServer()).post('/api/v1/super-admin/marketplace/catalogue/import').set('Authorization', `Bearer ${token}`).attach('file', buf, name);

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all([prisma.catalogueOption.deleteMany(), prisma.catalogueAttribute.deleteMany(), prisma.catalogueImport.deleteMany(), prisma.attributeSetting.deleteMany()]);
    const owner = await makeOrg(prisma, 'mkt-owner');
    const tenant = await makeOrg(prisma, 'mkt-tenant');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    token = await login(app, owner.users.ADMIN.email);
    sa = api(app, token);
    tenantAdmin = api(app, await login(app, tenant.users.ADMIN.email));
  });
  afterAll(() => app.close());

  it('imports a panel workbook with its original keys, and the same file again changes nothing', async () => {
    const res = await upload(t2oWorkbook()).expect(201);
    expect(res.body.duplicate).toBe(false);
    expect(res.body.import).toMatchObject({ panel: 't2o', version: 1, status: 'ACTIVE' });
    expect(res.body.import.counts).toMatchObject({ attributes: 13, audiences: { adult: 12, teen: 1 }, lists: { 'City list': 3, 'State list': 3 } });
    expect(res.body.import.warnings.join(' ')).toMatch(/teen automobile/i);

    const again = await upload(t2oWorkbook()).expect(201);
    expect(again.body).toMatchObject({ duplicate: true, import: { id: res.body.import.id } });
    expect(await prisma.catalogueImport.count()).toBe(1);

    const attrs = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&audience=adult&pageSize=200').expect(200)).body;
    expect(attrs.items.map((a: { sourceKey: string }) => a.sourceKey)).toEqual(['firstname', 'mail', 'dob', 'gender', 'country', 'state', 'city', 'ethnicity', 'household-income', 'empstat', 'jobseeker', 'consoles']);
    const by = (k: string) => attrs.items.find((a: { sourceKey: string }) => a.sourceKey === k);
    expect(by('jobseeker')).toMatchObject({ label: 'Are you seeking a job?', shownOnlyAfter: 'What is your current employment status?', parentKey: 'empstat', presentationCategory: 'Employment' });
    expect(by('city')).toMatchObject({ listName: 'City list', parentKey: 'state', presentationCategory: 'Geography' });
    expect(by('household-income').presentationCategory).toBe('Income');
    expect(by('consoles').presentationCategory).toBe('Technology & Devices');
  });

  it('keeps names, contact details and date of birth out of targeting, and marks sensitive answers', async () => {
    const attrs = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&audience=adult&pageSize=200').expect(200)).body.items;
    const by = (k: string) => attrs.find((a: { sourceKey: string }) => a.sourceKey === k);
    for (const k of ['firstname', 'mail', 'dob']) expect(by(k).directIdentifier).toBe(true);
    expect(by('gender').directIdentifier).toBe(false);
    expect(by('ethnicity').sensitivity).toBe('special_category');
    const filterable = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&audience=adult&filterable=true&pageSize=200').expect(200)).body.items.map((a: { sourceKey: string }) => a.sourceKey);
    expect(filterable).not.toEqual(expect.arrayContaining(['firstname']));
    expect(filterable).not.toContain('mail');
    expect(filterable).not.toContain('dob');
    expect(filterable).toContain('ethnicity');
    expect(filterable).toContain('gender');

    await upload(mhoWorkbook(), 'MyHealthOpinions attributes and options.xlsx').expect(201);
    const mho = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=mho&pageSize=200').expect(200)).body.items;
    expect(mho.find((a: { sourceKey: string }) => a.sourceKey === 'diabetes').sensitivity).toBe('special_category');
    expect(mho.find((a: { sourceKey: string }) => a.sourceKey === 'specialty').sensitivity).toBe('standard');
    expect(mho.find((a: { sourceKey: string; audience: string }) => a.sourceKey === 'gender' && a.audience === 'patient').sensitivity).toBe('standard');
    // A choice question that mentions a phone asks for no identifier; a typed address does.
    expect(isDirectIdentifier('d004', 'Which brand is your phone?', 'Single choice')).toBe(false);
    expect(isDirectIdentifier('address-line1', 'Home street address', 'Typed text')).toBe(true);
    // Plain demographics asked in MHO are not health data; health answers are.
    expect(sensitivityFor('mho', 'age', ['patient'], 'Age')).toBe('standard');
    expect(sensitivityFor('mho', 'administrative-emp-status', ['caregiver'], 'Current employment status')).toBe('standard');
    expect(sensitivityFor('mho', 'asthma-age', ['patient'], 'When were you first diagnosed with asthma?')).toBe('special_category');
  });

  it('answers options from the server, searched, paged and narrowed by the earlier answer', async () => {
    const states = (await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=state&parent=US').expect(200)).body;
    expect(states.listName).toBe('State list');
    expect(states.items.map((o: { savedValue: string }) => o.savedValue)).toEqual(['US-CA', 'US-TX']);
    const cities = (await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=city&parent=US-TX').expect(200)).body;
    expect(cities.items.map((o: { label: string }) => o.label)).toEqual(['Austin']);
    const income = (await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=household-income&parent=US').expect(200)).body;
    expect(income.total).toBe(2);
    // "Shown only when" may list several earlier answers.
    expect((await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=jobseeker&parent=Student').expect(200)).body.total).toBe(2);
    expect((await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=jobseeker&parent=Employed%20full-time').expect(200)).body.total).toBe(0);
    expect((await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=gender&q=fem').expect(200)).body.items).toEqual([{ label: 'Female', savedValue: 'Female', parentValue: null, askedOf: 'Adults, Teens' }]);
    await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=nope').expect(404);
  });

  it('a new version of the panel file replaces the old one and says what changed', async () => {
    const res = await upload(t2oWorkbook({ dropJobseeker: true, note: 'Test export, 26 Dec 2026.' })).expect(201);
    expect(res.body.import).toMatchObject({ version: 2, status: 'ACTIVE' });
    expect(res.body.import.diff.totals).toEqual({ added: 0, removed: 1, changed: 0 });
    expect(res.body.import.diff.removed).toEqual(['adult:jobseeker:professional']);
    const t2o = (await sa.get('/super-admin/marketplace/catalogue').expect(200)).body.panels.find((p: { panel: string }) => p.panel === 't2o');
    expect(t2o.active.version).toBe(2);
    expect(t2o.history.map((h: { version: number; status: string }) => `${h.version}:${h.status}`)).toEqual(['2:ACTIVE', '1:RETIRED']);
    const keys = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&pageSize=200').expect(200)).body.items.map((a: { sourceKey: string }) => a.sourceKey);
    expect(keys).not.toContain('jobseeker');
  });

  it('refuses a file that is not a panel workbook, with the reason', async () => {
    expect((await upload(Buffer.from('not a zip')).expect(400)).body.message).toMatch(/not an excel/i);
    expect((await upload(makeWorkbook({ Sheet1: [['a']] })).expect(400)).body.message).toMatch(/Read me/);
    expect((await upload(makeWorkbook({ 'Read me': [['Some other panel: attributes and options']] })).expect(400)).body.message).toMatch(/does not name/);
    const badColumns = makeWorkbook({ 'Read me': [['Turn2Opinion: attributes and options']], 'Adult attributes': [['Attribute', 'Key']] });
    expect((await upload(badColumns).expect(400)).body.message).toMatch(/expected columns/);
  });

  it('offers every attribute except personal data and free text, with no restricted ones; the Console Admin can switch any off', async () => {
    const list = (await sa.get('/super-admin/marketplace/attributes?panel=t2o&pageSize=200').expect(200)).body.items;
    const m = (k: string) => list.find((x: { sourceKey: string }) => x.sourceKey === k);
    expect(m('gender')).toMatchObject({ marketplaceEnabled: true, restricted: false, validationErrors: [], label: 'Gender', audiences: ['adult', 'teen'] });
    expect(m('consoles')).toMatchObject({ marketplaceEnabled: true, validationErrors: [] });
    expect(m('dob')).toMatchObject({ marketplaceEnabled: false });
    expect(m('dob').validationErrors).toContain('DIRECT_IDENTIFIER');
    // Kunal, 30 Dec 2026: no sensitive / restricted attributes.
    expect(m('ethnicity')).toMatchObject({ marketplaceEnabled: true, restricted: false });
    // Nothing about MADP is stored or asked for.
    expect(Object.keys(m('gender'))).not.toEqual(expect.arrayContaining(['madpAttributeKey']));

    const refused = await sa.put(`/super-admin/marketplace/attributes/${m('dob').id}`, { marketplaceEnabled: true }).expect(409);
    expect(refused.body).toMatchObject({ code: 'ATTRIBUTE_NOT_USABLE', errors: expect.arrayContaining(['DIRECT_IDENTIFIER']) });

    const off = await sa.put(`/super-admin/marketplace/attributes/${m('consoles').id}`, { marketplaceEnabled: false }).expect(200);
    expect(off.body).toMatchObject({ marketplaceEnabled: false, manuallySet: true });
    expect((await sa.get('/super-admin/marketplace/attributes?panel=t2o&state=off').expect(200)).body.items.map((x: { sourceKey: string }) => x.sourceKey)).toEqual(['consoles']);
    expect((await sa.get('/super-admin/marketplace/attributes?panel=t2o&state=restricted').expect(200)).body.items).toEqual([]);

    // A new workbook version keeps the Console Admin's choice.
    await upload(t2oWorkbook({ note: 'Test export, 27 Dec 2026.' })).expect(201);
    expect(await prisma.attributeSetting.findUnique({ where: { panel_sourceKey: { panel: 't2o', sourceKey: 'consoles' } } })).toMatchObject({ marketplaceEnabled: false });
    expect(await prisma.attributeSetting.findUnique({ where: { panel_sourceKey: { panel: 't2o', sourceKey: 'gender' } } })).toMatchObject({ marketplaceEnabled: true });
  });

  it('groups questions by category for the simple view, and switches a whole group at once', async () => {
    const groups = (await sa.get('/super-admin/marketplace/groups?panel=t2o').expect(200)).body.groups as { category: string; total: number; offered: number; examples: string[] }[];
    const tech = groups.find((g) => g.category === 'Technology & Devices')!;
    expect(tech.total).toBeGreaterThan(0);
    expect(tech.examples.length).toBeGreaterThan(0);
    // Personal data is never counted: it can never be offered.
    expect(groups.reduce((a, g) => a + g.total, 0)).toBeLessThan((await sa.get('/super-admin/marketplace/attributes?panel=t2o&pageSize=200').expect(200)).body.total);

    const off = await sa.put('/super-admin/marketplace/attributes', { filter: { panel: 't2o', category: 'Technology & Devices' }, marketplaceEnabled: false }).expect(200);
    expect(off.body.matched).toBe(tech.total);
    const after = (await sa.get('/super-admin/marketplace/groups?panel=t2o').expect(200)).body.groups as typeof groups;
    expect(after.find((g) => g.category === 'Technology & Devices')!.offered).toBe(0);
    expect(after.find((g) => g.category === 'Income')!.offered).toBeGreaterThan(0);
    const model = (await sa.get(`/super-admin/marketplace/model/attributes?panel=t2o&category=${encodeURIComponent('Technology & Devices')}`).expect(200)).body.items;
    expect(model.length).toBe(tech.total);
    expect(model.every((r: { offered: boolean; settingId: string | null }) => !r.offered && r.settingId)).toBe(true);
    await sa.put('/super-admin/marketplace/attributes', { filter: { panel: 't2o', category: 'Technology & Devices' }, marketplaceEnabled: true }).expect(200);
  });

  it('gives every question a short name for filters, which the Console Admin can change', async () => {
    const attrs = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&audience=adult&pageSize=200').expect(200)).body.items;
    const by = (k: string) => attrs.find((a: { sourceKey: string }) => a.sourceKey === k);
    expect(by('household-income')).toMatchObject({ shortLabel: 'Household income', displayName: 'Household income', label: 'What is your current household income?' });
    expect(by('jobseeker').displayName).toBe('Seeking a job');
    expect((await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&q=household%20income').expect(200)).body.items[0].sourceKey).toBe('household-income');

    const list = (await sa.get('/super-admin/marketplace/attributes?panel=t2o&q=household%20income').expect(200)).body.items;
    expect(list.map((x: { sourceKey: string }) => x.sourceKey)).toEqual(['household-income']);
    await sa.put(`/super-admin/marketplace/attributes/${list[0].id}`, { displayName: 'Household income (yearly)' }).expect(200);
    expect((await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&q=yearly').expect(200)).body.items.map((a: { displayName: string }) => a.displayName)).toEqual([]);
    expect(by('household-income').sourceKey).toBe('household-income');
    const after = (await sa.get('/super-admin/marketplace/catalogue/attributes?panel=t2o&audience=adult&pageSize=200').expect(200)).body.items.find((a: { sourceKey: string }) => a.sourceKey === 'household-income');
    expect(after.displayName).toBe('Household income (yearly)');
    expect((await sa.get('/super-admin/marketplace/attributes?panel=t2o&q=yearly').expect(200)).body.items.map((x: { sourceKey: string }) => x.sourceKey)).toEqual(['household-income']);
    // Empty = back to the automatic short name.
    await sa.put(`/super-admin/marketplace/attributes/${list[0].id}`, { displayName: '' }).expect(200);
    expect((await sa.get('/super-admin/marketplace/attributes?panel=t2o&q=household%20income').expect(200)).body.items[0]).toMatchObject({ displayName: null, name: 'Household income' });
    await sa.put(`/super-admin/marketplace/attributes/${list[0].id}`, {}).expect(400);

    // The rules on real panel wording.
    const cases: [string, string, string][] = [
      ['How many children under 18 live in your home?', 'h002', 'Number of children under 18 in household'],
      ['Which of the following hot drinks do you regularly consume? (Select all that apply)', 'cg-hot-drink', 'Hot drinks'],
      ['Are you currently receiving treatment for your dental condition?', 'dental-treatment', 'Currently receiving treatment for dental condition'],
      ['Would you be willing to test a new pet food or treat with your pet?', 'pets20', 'Willing to test new pet food'],
      ['What type of treatment are you using?', 'blood-condition-treatment-category', 'Blood: treatment type'],
      ['Country', 'country', 'Country'],
    ];
    for (const [label, key, want] of cases) expect(withTopic(shortLabel(label, key), key)).toBe(want);
  });

  it('is for the Super Admin only', async () => {
    await tenantAdmin.get('/super-admin/marketplace/catalogue').expect(403);
    await tenantAdmin.get('/super-admin/marketplace/attributes').expect(403);
  });

  it('searches a 130,000-row city list on the server without sending it', async () => {
    const res = await upload(t2oWorkbook({ cities: 130_000, note: 'Large list test.' })).expect(201);
    expect(res.body.import.counts.lists['City list']).toBe(130_000);
    const t = Date.now();
    const found = (await sa.get('/super-admin/marketplace/catalogue/options?panel=t2o&key=city&parent=US-TX&q=town%201299&pageSize=20').expect(200)).body;
    const ms = Date.now() - t;
    expect(found.items.length).toBeLessThanOrEqual(20);
    expect(found.items[0].label).toMatch(/^Town 1299/);
    expect(ms).toBeLessThan(2000);
  }, 120_000);
});
