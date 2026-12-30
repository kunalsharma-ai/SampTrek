import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { mhoWorkbook, t2oWorkbook } from './catalogue-fixture';
import { api, createApp, login, makeOrg, resetDb } from './helpers';
import { rateCardHtml } from './rate-card-fixture';
import { MarketplaceQuotesService } from '../../src/marketplace/marketplace-quotes.service';

/**
 * Marketplace tab of a project (docs/MARKETPLACE.md): works on the project's own markets, shows short names and
 * answers only, offers every attribute to everyone with the Marketplace, and prices every market as an estimate.
 */
describe('Marketplace project tab (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof api>;
  let pm: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let projectId: string;
  let usId: string;
  let inId: string;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all([prisma.marketplaceDraft.deleteMany(), prisma.rateCardVersion.deleteMany(), prisma.audienceModelAttribute.deleteMany(), prisma.audienceModelOption.deleteMany(), prisma.catalogueOption.deleteMany(), prisma.catalogueAttribute.deleteMany(), prisma.catalogueImport.deleteMany(), prisma.attributeSetting.deleteMany()]);
    const owner = await makeOrg(prisma, 'mk-owner');
    tenant = await makeOrg(prisma, 'mk-tenant');
    const stranger = await makeOrg(prisma, 'mk-other');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    const saToken = await login(app, owner.users.ADMIN.email);
    const up = (path: string, buf: Buffer, name: string) => request(app.getHttpServer()).post(`/api/v1/super-admin/marketplace/${path}`).set('Authorization', `Bearer ${saToken}`).attach('file', buf, name);
    await up('catalogue/import', t2oWorkbook(), 'Turn2Opinion attributes and options.xlsx').expect(201);
    await up('catalogue/import', mhoWorkbook(), 'MyHealthOpinions attributes and options.xlsx').expect(201);
    const rc = await up('rate-cards/import', Buffer.from(rateCardHtml()), 'Rate_Card_PREVIEW.html').expect(201);
    await api(app, saToken).post(`/super-admin/marketplace/rate-cards/${rc.body.version.id}/activate`).expect(201);

    admin = api(app, await login(app, tenant.users.ADMIN.email));
    pm = api(app, await login(app, tenant.users.PROJECT_MANAGER.email));
    other = api(app, await login(app, stranger.users.ADMIN.email));
    const client = await prisma.client.create({ data: { organizationId: tenant.org.id, name: 'Northfield', code: 'NF', s2sSecret: 'x'.repeat(32) } });
    const p = await prisma.project.create({
      data: {
        organizationId: tenant.org.id, projectCode: 'MK1', name: 'Pet food study', category: 'B2C', clientId: client.id, projectManagerId: tenant.users.PROJECT_MANAGER.id, devices: {}, security: {},
        countries: { create: [
          { countryCode: 'US', language: 'en', loiMinutes: 15, irPercent: 30, cpi: 4, targetCompletes: 200 },
          { countryCode: 'IN', language: 'en', loiMinutes: 15, irPercent: 30, cpi: 2, targetCompletes: 100 },
        ] },
      },
      include: { countries: true },
    });
    projectId = p.id;
    usId = p.countries.find((c) => c.countryCode === 'US')!.id;
    inId = p.countries.find((c) => c.countryCode === 'IN')!.id;
  });
  afterAll(() => app.close());

  it('is for admins until the Admin gives it to others, and never crosses organisations', async () => {
    const a = (await admin.get('/marketplace/audiences').expect(200)).body;
    expect(a.rateCard).toBe(true);
    expect(a.audiences.find((x: { key: string }) => x.key === 'cons')).toMatchObject({ name: 'Consumers 18+', available: true });
    // New features start admins-only (docs/FEATURE_ACCESS.md).
    expect((await pm.get('/marketplace/audiences').expect(403)).body.code).toBe('FEATURE_DISABLED');
    await prisma.organization.update({ where: { id: tenant.org.id }, data: { featureAccess: { marketplace: { mode: 'everyone', people: [] } } } });
    await pm.get('/marketplace/audiences').expect(200);
    await other.get(`/projects/${projectId}/marketplace`).expect(404);
  });

  it('lists short names, never the question or contact details, and offers every attribute to everyone with the Marketplace', async () => {
    const r = (await admin.get('/marketplace/attributes?audience=cons&pageSize=100').expect(200)).body;
    const names = r.items.map((x: { name: string }) => x.name);
    expect(names).toEqual(expect.arrayContaining(['Gender', 'Household income', 'Employment status', 'Ethnicity']));
    const body = JSON.stringify(r);
    expect(body).not.toMatch(/What is your current household income\?/);
    expect(names).not.toEqual(expect.arrayContaining(['First Name', 'Email']));
    expect(r.items.every((x: Record<string, unknown>) => !('label' in x))).toBe(true);
    expect(r.categories.length).toBeGreaterThan(0);

    // No sensitive / restricted attributes (Kunal, 30 Dec 2026): the project manager sees the same list.
    const pmList = (await pm.get('/marketplace/attributes?audience=cons&pageSize=100').expect(200)).body;
    expect(pmList.items.map((x: { name: string }) => x.name)).toContain('Ethnicity');
    expect(pmList.items.every((x: { restricted: boolean }) => !x.restricted)).toBe(true);
    await pm.get('/marketplace/attributes/t2o/ethnicity?audience=cons').expect(200);

    const search = (await admin.get('/marketplace/attributes?audience=cons&q=income').expect(200)).body;
    expect(search.items[0].name).toBe('Household income');

    const ans = (await admin.get('/marketplace/attributes/t2o/gender?audience=cons&country=US').expect(200)).body;
    expect(ans).toMatchObject({ name: 'Gender', multiple: false });
    expect(ans.options.map((o: { value: string }) => o.value)).toEqual(['Male', 'Female', 'Other']);
    expect(ans.options.reduce((s: number, o: { sharePct: number }) => s + o.sharePct, 0)).toBeCloseTo(100, 0);
    expect(JSON.stringify(ans)).not.toMatch(/self-reported/);
  });

  it('uses the project’s own markets and saves only the audience and targeting', async () => {
    const t = (await pm.get(`/projects/${projectId}/marketplace`).expect(200)).body;
    expect(t.markets.map((m: { countryCode: string; completes: number; loi: number; ir: number }) => [m.countryCode, m.completes, m.loi, m.ir])).toEqual([['IN', 100, 15, 30], ['US', 200, 15, 30]]);
    expect(t.draft).toMatchObject({ audience: 'cons', selections: [] });

    const draft = { audience: 'cons', selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }], excludedCountryIds: [inId] };
    const saved = (await pm.put(`/projects/${projectId}/marketplace`, draft).expect(200)).body;
    expect(saved.draft.selections).toEqual([{ panel: 't2o', key: 'gender', chosen: ['Female'], name: 'Gender', offered: true }]);
    expect(saved.markets.find((m: { id: string }) => m.id === inId).included).toBe(false);
    // Nothing about the project is copied: the markets are still the project's own.
    expect(await prisma.projectCountry.count({ where: { projectId } })).toBe(2);

    await pm.put(`/projects/${projectId}/marketplace`, { ...draft, selections: [{ panel: 't2o', key: 'mail', chosen: ['x'] }] }).expect(400);
    // Not restricted any more (Kunal, 30 Dec 2026): saved like any attribute, then put back.
    await pm.put(`/projects/${projectId}/marketplace`, { ...draft, selections: [{ panel: 't2o', key: 'ethnicity', chosen: ['White'] }] }).expect(200);
    await pm.put(`/projects/${projectId}/marketplace`, draft).expect(200);
    await pm.put(`/projects/${projectId}/marketplace`, { ...draft, excludedCountryIds: ['nope'] }).expect(400);
    await pm.put(`/projects/${projectId}/marketplace`, { ...draft, selections: [{ panel: 't2o', key: 'gender', chosen: [], label: 'x' }] }).expect(400);
  });

  it('prices each market as an estimate, shows how the audience narrows and what reaches more people', async () => {
    const q = (await pm.post(`/projects/${projectId}/marketplace/quote`, { audience: 'cons', selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }, { panel: 't2o', key: 'empstat', chosen: ['Student'] }], excludedCountryIds: [] }).expect(201)).body;
    expect(q).toMatchObject({ basis: 'estimate', currency: 'USD', rateCardVersion: 1 });
    expect(q.markets).toHaveLength(2);
    const us = q.markets.find((m: { countryCode: string }) => m.countryCode === 'US');
    expect(us).toMatchObject({ completes: 200, error: null, market: 'United States' });
    expect(us.recommendedCpi).toBeGreaterThan(2.34);
    expect(us.targeting.map((t: { name: string }) => t.name)).toEqual(['Gender', 'Employment status']);
    expect(q.totals.completes).toBe(300);
    expect(q.totals.total).toBeCloseTo(q.markets.reduce((s: number, m: { recommendedCpi: number; completes: number }) => s + m.recommendedCpi * m.completes, 0), 1);
    expect(q.focus.funnel.map((f: { label: string }) => f.label)).toEqual(['All consumers 18+', 'Gender', 'Employment status']);
    const f = q.focus.funnel.map((x: { feasible: number }) => x.feasible);
    expect(f[0]).toBeGreaterThanOrEqual(f[1]);
    expect(f[1]).toBeGreaterThanOrEqual(f[2]);
    expect(q.focus.tips.length).toBeGreaterThan(0);
    expect(q.focus.tips[0].gain).toBeGreaterThan(0);

    // Leaving a market out prices only the rest; nothing is saved by a quote.
    const one = (await pm.post(`/projects/${projectId}/marketplace/quote`, { audience: 'cons', selections: [], excludedCountryIds: [inId] }).expect(201)).body;
    expect(one.markets.map((m: { id: string }) => m.id)).toEqual([usId]);
    expect((await prisma.marketplaceDraft.findUniqueOrThrow({ where: { projectId } })).selections).toEqual([{ panel: 't2o', key: 'gender', chosen: ['Female'] }]);

    // Healthcare audiences come from the MHO catalogue.
    const hcp = (await admin.post(`/projects/${projectId}/marketplace/quote`, { audience: 'hcp', selections: [{ panel: 'mho', key: 'specialty', chosen: ['cardiology'] }], excludedCountryIds: [inId] }).expect(201)).body;
    expect(hcp.markets[0].targeting[0].name).toBeTruthy();
    await admin.post(`/projects/${projectId}/marketplace/quote`, { audience: 'hcp', selections: [{ panel: 't2o', key: 'gender', chosen: ['Male'] }], excludedCountryIds: [] }).expect(400);
  });

  it('quotas change price and feasibility; own price below the minimum waits for an Admin', async () => {
    const hard = { panel: 't2o', key: 'gender', chosen: ['Male', 'Female'], mode: 'hard', targets: { Male: 50, Female: 50 } };
    const q = (await pm.post(`/projects/${projectId}/marketplace/quote`, { audience: 'cons', selections: [hard], excludedCountryIds: [inId] }).expect(201)).body;
    expect(q.markets[0].cells.map((c: { label: string }) => c.label)).toEqual(['Gender: Male', 'Gender: Female']);
    expect(q.approval.needed).toBe(true); // the invented rate card asks an Admin to approve exact-number quotas
    const plain = (await pm.post(`/projects/${projectId}/marketplace/quote`, { audience: 'cons', selections: [], excludedCountryIds: [inId] }).expect(201)).body;
    expect(q.markets[0].recommendedCpi).toBeGreaterThan(plain.markets[0].recommendedCpi);

    // Own price at the recommended price: approved at once, frozen as quote 1.
    const rec = plain.markets[0].recommendedCpi;
    await pm.put(`/projects/${projectId}/marketplace`, { audience: 'cons', selections: [], excludedCountryIds: [inId], price: { mode: 'manual', cpi: { [usId]: rec } } }).expect(200);
    const q1 = (await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(201)).body;
    expect(q1).toMatchObject({ number: 1, status: 'APPROVED', needsApproval: false, rateCardVersion: 1, priceMode: 'manual' });

    // Below the minimum: waits; the project manager cannot approve it; quote 1 is superseded.
    await pm.put(`/projects/${projectId}/marketplace`, { audience: 'cons', selections: [], excludedCountryIds: [inId], price: { mode: 'manual', cpi: { [usId]: 0.5 } } }).expect(200);
    const q2 = (await pm.post(`/projects/${projectId}/marketplace/quotes`, { note: 'Key client' }).expect(201)).body;
    expect(q2).toMatchObject({ number: 2, status: 'PENDING_APPROVAL', needsApproval: true });
    expect(q2.markets[0]).toMatchObject({ cpi: 0.5, belowMinimum: true });
    await pm.post(`/projects/${projectId}/marketplace/quotes/${q2.id}/approve`, {}).expect(403);
    await pm.post(`/projects/${projectId}/marketplace/quotes/${q2.id}/launch`, { type: 'full' }).expect(409);
    const list = (await pm.get(`/projects/${projectId}/marketplace/quotes`).expect(200)).body;
    expect(list.quotes.map((x: { number: number; status: string }) => [x.number, x.status])).toEqual([[2, 'PENDING_APPROVAL'], [1, 'SUPERSEDED']]);
    expect(list.canApprove).toBe(false);

    // A new rate card does not change the frozen quote.
    await prisma.marketplaceQuote.findUniqueOrThrow({ where: { id: q2.id } }).then((r) => expect(r.rateCardVersion).toBe(1));
    const ok = (await admin.post(`/projects/${projectId}/marketplace/quotes/${q2.id}/approve`, { note: 'Fine' }).expect(201)).body;
    expect(ok).toMatchObject({ status: 'APPROVED', decisionNote: 'Fine' });
  });

  it('launches an approved quote once, releases soft-launch waves, and Supply360 reads it', async () => {
    const quotes = (await pm.get(`/projects/${projectId}/marketplace/quotes`).expect(200)).body.quotes;
    const q = quotes.find((x: { status: string }) => x.status === 'APPROVED');
    const l = (await pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'soft', softPct: 10 }).expect(201)).body;
    expect(l).toMatchObject({ code: 'SR-MK1-01', type: 'soft', softPct: 10, released: 1, status: 'OPEN' });
    expect(l.waves[0].completes[usId]).toBe(20); // 10% of 200, within the rate card's soft-launch limits
    await pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'full' }).expect(409);
    // The rate card says an Admin releases the rest after a soft launch.
    await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/release`, {}).expect(403);
    const r = (await admin.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/release`, {}).expect(201)).body;
    expect(r.released).toBe(2);
    expect(r.waves[1].completes[usId]).toBe(180);
    await admin.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/release`, {}).expect(409);

    const key = (await admin.post('/api-keys', { name: 'Supply360', scopes: ['marketplace:read'] }).expect(201)).body.key;
    const pub = (p: string) => request(app.getHttpServer()).get(`/api/v1/public${p}`).set('Authorization', `Bearer ${key}`);
    const list = (await pub('/sample-requests').expect(200)).body;
    expect(list.data).toHaveLength(1);
    const sr = (await pub('/sample-requests/SR-MK1-01').expect(200)).body;
    expect(sr).toMatchObject({ code: 'SR-MK1-01', status: 'OPEN', type: 'soft', audience: { key: 'cons', segment: 'consumer' }, project: { projectCode: 'MK1', title: 'Survey MK1' } });
    expect(sr.markets).toEqual([expect.objectContaining({ countryCode: 'US', completes: 200, released: 200, cpi: 0.5, currency: 'USD' })]);
    expect(JSON.stringify(sr)).not.toMatch(/Pet food study/); // vendors' title, not the internal name
    const otherKey = (await admin.post('/api-keys', { name: 'x', scopes: ['projects:read'] }).expect(201)).body.key;
    await request(app.getHttpServer()).get('/api/v1/public/sample-requests').set('Authorization', `Bearer ${otherKey}`).expect(403);

    await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/cancel`, {}).expect(201);
    expect((await pub('/sample-requests/SR-MK1-01').expect(200)).body.status).toBe('CANCELLED');
  });

  it('keeps the batch sizes the user typed, and Supply360 sees the same batches', async () => {
    const q = (await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(201)).body;
    if (q.status === 'PENDING_APPROVAL') await admin.post(`/projects/${projectId}/marketplace/quotes/${q.id}/approve`, {}).expect(201);
    const launch = (plan: Record<string, number>[]) => pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'batch', plan });
    expect((await launch([{ [usId]: 50 }, { [usId]: 100 }]).expect(400)).body.code).toBe('BATCH_SIZES'); // 150, not 200
    expect((await launch([{ [usId]: 5 }, { [usId]: 195 }]).expect(400)).body.code).toBe('BATCH_TOO_SMALL'); // rate card minimum 10
    const sizes = [40, 60, 30, 50, 20];
    const l = (await launch(sizes.map((n) => ({ [usId]: n }))).expect(201)).body;
    expect(l).toMatchObject({ code: 'SR-MK1-02', type: 'batch', batches: 5, released: 1 });
    expect(l.waves[0].completes[usId]).toBe(40);
    for (const n of sizes.slice(1, 3)) expect((await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/release`, {}).expect(201)).body.waves.at(-1).completes[usId]).toBe(n);

    const key = (await admin.post('/api-keys', { name: 'Supply360 b', scopes: ['marketplace:read'] }).expect(201)).body.key;
    const sr = (await request(app.getHttpServer()).get('/api/v1/public/sample-requests/SR-MK1-02').set('Authorization', `Bearer ${key}`).expect(200)).body;
    expect(sr.plan.map((p: { wave: number; released: boolean; markets: { countryCode: string; completes: number }[] }) => [p.wave, p.released, p.markets[0]!.completes])).toEqual([[1, true, 40], [2, true, 60], [3, true, 30], [4, false, 50], [5, false, 20]]);
    expect(sr.markets[0]).toMatchObject({ countryCode: 'US', completes: 200, released: 130 });
    await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/cancel`, {}).expect(201);
  });

  it('releases the next batch by itself: after a time, or once a share of the last batch is complete', async () => {
    const svc = app.get(MarketplaceQuotesService);
    const q = (await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(201)).body;
    if (q.status === 'PENDING_APPROVAL') await admin.post(`/projects/${projectId}/marketplace/quotes/${q.id}/approve`, {}).expect(201);
    const launch = (autoRelease: unknown) => pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'batch', plan: [{ [usId]: 50 }, { [usId]: 50 }, { [usId]: 100 }], autoRelease });
    await launch({ mode: 'interval', minutes: 2 }).expect(400); // at least 5 minutes
    const l = (await launch({ mode: 'interval', minutes: 120 }).expect(201)).body;
    expect(await svc.releaseDue(new Date(Date.now() + 60 * 60_000))).toEqual([]); // 1 hour: not yet
    expect(await svc.releaseDue(new Date(Date.now() + 121 * 60_000))).toEqual([l.code]);
    await prisma.marketplaceLaunch.update({ where: { id: l.id }, data: { autoRelease: { mode: 'percent', pct: 50 } } });
    await prisma.projectCountry.update({ where: { id: usId }, data: { completes: 50 + 20 } }); // 20 of batch 2's 50: 40%
    expect(await svc.releaseDue()).toEqual([]);
    await prisma.projectCountry.update({ where: { id: usId }, data: { completes: 50 + 25 } }); // 50%
    expect(await svc.releaseDue()).toEqual([l.code]);
    const row = await prisma.marketplaceLaunch.findUniqueOrThrow({ where: { id: l.id } });
    expect(row.released).toBe(3);
    expect((row.waves as { completes: Record<string, number>; releasedById: string }[]).map((w) => [w.completes[usId], w.releasedById === 'automatic'])).toEqual([[50, false], [50, true], [100, true]]);
    expect(await svc.releaseDue(new Date(Date.now() + 999 * 60_000))).toEqual([]); // nothing left
    await prisma.projectCountry.update({ where: { id: usId }, data: { completes: 0 } });
    await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/cancel`, {}).expect(201);
  });

  it("gives Supply360 its own live entry link, only when it asks by its vendor code", async () => {
    const v = await prisma.vendor.create({ data: { organizationId: tenant.org.id, name: 'Supply360', code: 'S360', callbackSecret: 'y'.repeat(32) } });
    const o = await prisma.vendor.create({ data: { organizationId: tenant.org.id, name: 'Other', code: 'OTH', callbackSecret: 'z'.repeat(32) } });
    await prisma.vendorAllocation.create({ data: { projectCountryId: usId, vendorId: v.id, cpi: 3, targetCompletes: 200, entryCode: 'S360ENTRY', testEntryCode: 'S360TEST' } });
    await prisma.vendorAllocation.create({ data: { projectCountryId: usId, vendorId: o.id, cpi: 3, targetCompletes: 10, entryCode: 'OTHENTRY', testEntryCode: 'OTHTEST' } });
    const key = (await admin.post('/api-keys', { name: 'S360 projects', scopes: ['projects:read'] }).expect(201)).body.key;
    const get = (q: string) => request(app.getHttpServer()).get(`/api/v1/public/projects/MK1${q}`).set('Authorization', `Bearer ${key}`).expect(200);
    const links = (b: { markets: { countryCode: string; vendorLinks: { vendor: { code: string }; entryLink?: string | null }[] }[] }) => b.markets.find((m) => m.countryCode === 'US')!.vendorLinks.map((x) => [x.vendor.code, x.entryLink]);
    expect(links((await get('')).body)).toEqual([['S360', undefined], ['OTH', undefined]]);
    const own = links((await get('?vendor=S360')).body);
    expect(own[0]![1]).toMatch(/\/s\/S360ENTRY\?uid=\[UID\]$/);
    expect(own[1]![1]).toBeUndefined();
    expect(JSON.stringify((await get('?vendor=S360')).body)).not.toContain('OTHENTRY');

    // Exact quotas of the open launch are quota cells Supply360 reads, one per answer.
    const hard = { panel: 't2o', key: 'gender', chosen: ['Male', 'Female'], mode: 'hard', targets: { Male: 60, Female: 40 } };
    await pm.put(`/projects/${projectId}/marketplace`, { audience: 'cons', selections: [hard], excludedCountryIds: [inId], price: { mode: 'auto', cpi: {} } }).expect(200);
    const q = (await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(201)).body;
    if (q.status === 'PENDING_APPROVAL') await admin.post(`/projects/${projectId}/marketplace/quotes/${q.id}/approve`, {}).expect(201);
    await pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'full' }).expect(201);
    const qkey = (await admin.post('/api-keys', { name: 'S360 quotas', scopes: ['quotas:read'] }).expect(201)).body.key;
    const quotas = (await request(app.getHttpServer()).get('/api/v1/public/projects/MK1/quotas').set('Authorization', `Bearer ${qkey}`).expect(200)).body;
    const us = quotas.markets.find((m: { countryCode: string }) => m.countryCode === 'US');
    expect(us.cells.map((c: { group: string; name: string; target: number; conditions: { key: string; values: string[] }[] }) => [c.group, c.name, c.target, c.conditions[0]!.key, c.conditions[0]!.values])).toEqual([
      ['Gender', 'Male', 120, 'gender', ['Male']],
      ['Gender', 'Female', 80, 'gender', ['Female']],
    ]);
    expect(us.cells[0].id).toMatch(/^mk-[0-9a-f]{20}$/);
  });

  it('nests exact quotas: one cell per combination, with own numbers, and Supply360 gets every combination', async () => {
    const open = await prisma.marketplaceLaunch.findFirst({ where: { projectId, status: 'OPEN' } });
    if (open) await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${open.id}/cancel`, {}).expect(201);
    const gender = { panel: 't2o', key: 'gender', chosen: ['Male', 'Female'], mode: 'hard', targets: { Male: 60, Female: 40 } };
    const emp = { panel: 't2o', key: 'empstat', chosen: ['Employed full-time', 'Student'], mode: 'hard', targets: { 'Employed full-time': 75, Student: 25 } };
    const base = { audience: 'cons', selections: [gender, emp], excludedCountryIds: [inId], price: { mode: 'auto', cpi: {} } };

    const separate = (await pm.post(`/projects/${projectId}/marketplace/quote`, base).expect(201)).body;
    expect(separate.markets[0].cells).toHaveLength(4);
    const nestedQ = (await pm.post(`/projects/${projectId}/marketplace/quote`, { ...base, nested: { keys: ['gender', 'empstat'] } }).expect(201)).body;
    expect(nestedQ.markets[0].cells.map((c: { label: string; target: number }) => [c.label, c.target])).toEqual([
      ['Gender: Male × Employment status: Employed full-time', 90], ['Gender: Male × Employment status: Student', 30],
      ['Gender: Female × Employment status: Employed full-time', 60], ['Gender: Female × Employment status: Student', 20],
    ]);
    expect(nestedQ.markets[0].recommendedCpi).toBeGreaterThan(separate.markets[0].recommendedCpi); // nesting is harder to fill

    // Only attributes with exact numbers can be nested.
    expect((await pm.put(`/projects/${projectId}/marketplace`, { ...base, selections: [gender, { ...emp, mode: undefined, targets: undefined }], nested: { keys: ['gender', 'empstat'] } }).expect(400)).body.code).toBe('NESTED_INVALID');

    // Own numbers per combination must add up to 100% before the price is confirmed.
    const cells = { 'gender:Male|empstat:Employed full-time': 50, 'gender:Male|empstat:Student': 10, 'gender:Female|empstat:Employed full-time': 30, 'gender:Female|empstat:Student': 5 };
    const saved = (await pm.put(`/projects/${projectId}/marketplace`, { ...base, nested: { keys: ['gender', 'empstat'], cells } }).expect(200)).body;
    expect(saved.draft.nested).toEqual({ keys: ['gender', 'empstat'], cells });
    expect((await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(400)).body.message).toMatch(/Nested quotas must add up to 100%. They add up to 95%/);
    const fixed = { ...cells, 'gender:Female|empstat:Student': 10 };
    await pm.put(`/projects/${projectId}/marketplace`, { ...base, nested: { keys: ['gender', 'empstat'], cells: fixed } }).expect(200);
    const q = (await pm.post(`/projects/${projectId}/marketplace/quotes`, {}).expect(201)).body;
    if (q.status === 'PENDING_APPROVAL') await admin.post(`/projects/${projectId}/marketplace/quotes/${q.id}/approve`, {}).expect(201);
    const l = (await pm.post(`/projects/${projectId}/marketplace/quotes/${q.id}/launch`, { type: 'full' }).expect(201)).body;

    const key = (await admin.post('/api-keys', { name: 'S360 nested', scopes: ['quotas:read', 'marketplace:read'] }).expect(201)).body.key;
    const pub = (path: string) => request(app.getHttpServer()).get(`/api/v1/public${path}`).set('Authorization', `Bearer ${key}`).expect(200);
    const us = (await pub('/projects/MK1/quotas')).body.markets.find((m: { countryCode: string }) => m.countryCode === 'US');
    expect(us.cells.map((c: { group: string; name: string; target: number; conditions: { key: string; values: string[] }[] }) => [c.group, c.name, c.target, c.conditions.map((x) => `${x.key}=${x.values[0]}`).join('&')])).toEqual([
      ['Gender × Employment status', 'Male · Employed full-time', 100, 'gender=Male&empstat=Employed full-time'],
      ['Gender × Employment status', 'Male · Student', 20, 'gender=Male&empstat=Student'],
      ['Gender × Employment status', 'Female · Employed full-time', 60, 'gender=Female&empstat=Employed full-time'],
      ['Gender × Employment status', 'Female · Student', 20, 'gender=Female&empstat=Student'],
    ]);
    const sr = (await pub(`/sample-requests/${l.code}`)).body;
    expect(sr.nested).toEqual({ keys: ['gender', 'empstat'], cells: [
      { values: { gender: 'Male', empstat: 'Employed full-time' }, pct: 50 }, { values: { gender: 'Male', empstat: 'Student' }, pct: 10 },
      { values: { gender: 'Female', empstat: 'Employed full-time' }, pct: 30 }, { values: { gender: 'Female', empstat: 'Student' }, pct: 10 },
    ] });
    await pm.post(`/projects/${projectId}/marketplace/quotes/launches/${l.id}/cancel`, {}).expect(201);

    // Back to "any mix" on one of them: the nesting goes away by itself.
    const back = (await pm.put(`/projects/${projectId}/marketplace`, { ...base, selections: [gender, { ...emp, mode: 'target', targets: undefined }], nested: null }).expect(200)).body;
    expect(back.draft.nested).toBeNull();
  });

  it('says plainly when pricing is not set up', async () => {
    await prisma.rateCardVersion.updateMany({ data: { status: 'RETIRED' } });
    const r = await pm.post(`/projects/${projectId}/marketplace/quote`, { audience: 'cons', selections: [], excludedCountryIds: [] }).expect(409);
    expect(r.body.code).toBe('NO_ACTIVE_RATE_CARD');
  });
});
