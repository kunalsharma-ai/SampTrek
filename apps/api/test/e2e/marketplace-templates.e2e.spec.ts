import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '../../src/prisma/client';
import { mhoWorkbook, t2oWorkbook } from './catalogue-fixture';
import { api, createApp, login, makeOrg, resetDb } from './helpers';
import { rateCardHtml } from './rate-card-fixture';

/**
 * Ready-made audiences (docs/MARKETPLACE.md "Ready-made audiences"): the Super Admin makes them from the
 * Marketplace's offered attributes, shows them to all companies, some plans or some companies, and a project copies
 * one into its own draft.
 */
describe('Marketplace ready-made audiences (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let sa: ReturnType<typeof api>;
  let saToken: string;
  let admin: ReturnType<typeof api>;
  let pm: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let tenant: Awaited<ReturnType<typeof makeOrg>>;
  let stranger: Awaited<ReturnType<typeof makeOrg>>;
  let projectId: string;
  let inId: string;

  const women = {
    name: 'Working women', blurb: 'Women in full-time work or self-employed', group: 'consumer', audience: 'cons', visibility: 'all',
    selections: [
      { panel: 't2o', key: 'gender', chosen: ['Female'] },
      { panel: 't2o', key: 'empstat', chosen: ['Employed full-time', 'Self-employed'], mode: 'hard', targets: { 'Employed full-time': 70, 'Self-employed': 30 } },
    ],
  };

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all([prisma.marketplaceTemplate.deleteMany(), prisma.marketplaceDraft.deleteMany(), prisma.rateCardVersion.deleteMany(), prisma.audienceModelAttribute.deleteMany(), prisma.audienceModelOption.deleteMany(), prisma.catalogueOption.deleteMany(), prisma.catalogueAttribute.deleteMany(), prisma.catalogueImport.deleteMany(), prisma.attributeSetting.deleteMany()]);
    const owner = await makeOrg(prisma, 'tpl-owner');
    tenant = await makeOrg(prisma, 'tpl-tenant');
    stranger = await makeOrg(prisma, 'tpl-other');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    saToken = await login(app, owner.users.ADMIN.email);
    sa = api(app, saToken);
    const up = (path: string, buf: Buffer, name: string) => request(app.getHttpServer()).post(`/api/v1/super-admin/marketplace/${path}`).set('Authorization', `Bearer ${saToken}`).attach('file', buf, name);
    await up('catalogue/import', t2oWorkbook(), 'Turn2Opinion attributes and options.xlsx').expect(201);
    await up('catalogue/import', mhoWorkbook(), 'MyHealthOpinions attributes and options.xlsx').expect(201);
    const rc = await up('rate-cards/import', Buffer.from(rateCardHtml()), 'Rate_Card_PREVIEW.html').expect(201);
    await sa.post(`/super-admin/marketplace/rate-cards/${rc.body.version.id}/activate`).expect(201);

    admin = api(app, await login(app, tenant.users.ADMIN.email));
    pm = api(app, await login(app, tenant.users.PROJECT_MANAGER.email));
    other = api(app, await login(app, stranger.users.ADMIN.email));
    await prisma.organization.update({ where: { id: tenant.org.id }, data: { featureAccess: { marketplace: { mode: 'everyone', people: [] } } } });
    const client = await prisma.client.create({ data: { organizationId: tenant.org.id, name: 'Northfield', code: 'NF', s2sSecret: 'x'.repeat(32) } });
    const p = await prisma.project.create({
      data: {
        organizationId: tenant.org.id, projectCode: 'TPL1', name: 'Snack study', category: 'B2C', clientId: client.id, projectManagerId: tenant.users.PROJECT_MANAGER.id, devices: {}, security: {},
        countries: { create: [
          { countryCode: 'US', language: 'en', loiMinutes: 10, irPercent: 50, cpi: 4, targetCompletes: 200 },
          { countryCode: 'IN', language: 'en', loiMinutes: 10, irPercent: 50, cpi: 2, targetCompletes: 100 },
        ] },
      },
      include: { countries: true },
    });
    projectId = p.id;
    inId = p.countries.find((c) => c.countryCode === 'IN')!.id;
  });
  afterAll(() => app.close());

  it('is made by the Super Admin only, from offered attributes and real answers, never contact details', async () => {
    await admin.get('/super-admin/marketplace/templates').expect(403);
    await admin.post('/super-admin/marketplace/templates', women).expect(403);

    await sa.post('/super-admin/marketplace/templates', { ...women, selections: [{ panel: 't2o', key: 'mail', chosen: ['x'] }] }).expect(400);
    await sa.post('/super-admin/marketplace/templates', { ...women, selections: [{ panel: 't2o', key: 'gender', chosen: ['Martian'] }] }).expect(400);
    await sa.post('/super-admin/marketplace/templates', { ...women, selections: [{ panel: 't2o', key: 'gender', chosen: ['Female'] }, { panel: 't2o', key: 'gender', chosen: ['Male'] }] }).expect(400);
    await sa.post('/super-admin/marketplace/templates', { ...women, selections: [{ panel: 'mho', key: 'gender', chosen: ['Female'] }] }).expect(400);
    // No price can be stored on a template: the CPI always comes from the rate card.
    await sa.post('/super-admin/marketplace/templates', { ...women, cpi: 3 }).expect(400);

    const t = (await sa.post('/super-admin/marketplace/templates', women).expect(201)).body;
    expect(t).toMatchObject({ name: 'Working women', status: 'DRAFT', audienceName: 'Consumers 18+', restricted: false, missing: 0 });
    expect(t.attributes.map((a: { name: string }) => a.name)).toEqual(['Gender', 'Employment status']);
    expect(t.attributes[1].quota).toBe('Employed full-time 70% · Self-employed 30%');
    expect(JSON.stringify(t)).not.toMatch(/What is your current employment status\?/);

    // Names are unique, whatever the case.
    expect((await sa.post('/super-admin/marketplace/templates', { ...women, name: 'working WOMEN' }).expect(409)).body.code).toBe('NAME_TAKEN');
  });

  it('shows only LIVE templates, to the companies they are for, and never the original question', async () => {
    const id = (await sa.get('/super-admin/marketplace/templates').expect(200)).body.items[0].id;
    expect((await admin.get('/marketplace/templates').expect(200)).body.items).toEqual([]);
    await sa.post(`/super-admin/marketplace/templates/${id}/status`, { status: 'LIVE' }).expect(201);

    const cards = (await pm.get('/marketplace/templates').expect(200)).body.items;
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id, name: 'Working women', locked: false, attributes: [{ name: 'Gender', answers: ['Female'] }, { name: 'Employment status', answers: ['Employed full-time', 'Self-employed'] }] });
    expect(JSON.stringify(cards)).not.toMatch(/\?|cpi|price/i);

    // Only for some companies: the stranger no longer sees it.
    await sa.put(`/super-admin/marketplace/templates/${id}`, { ...women, visibility: 'orgs', organizationIds: [tenant.org.id] }).expect(200);
    expect((await other.get('/marketplace/templates').expect(200)).body.items).toEqual([]);
    expect((await admin.get('/marketplace/templates').expect(200)).body.items).toHaveLength(1);

    // Only for some plans.
    const plan = await prisma.plan.upsert({ where: { code: 'tpl-pro' }, create: { code: 'tpl-pro', name: 'Pro', features: ['marketplace', 'marketplace.sensitive'] }, update: {} });
    await sa.put(`/super-admin/marketplace/templates/${id}`, { ...women, visibility: 'plans', planIds: [plan.id] }).expect(200);
    expect((await admin.get('/marketplace/templates').expect(200)).body.items).toEqual([]);
    await prisma.subscription.create({ data: { organizationId: tenant.org.id, planId: plan.id } });
    expect((await admin.get('/marketplace/templates').expect(200)).body.items).toHaveLength(1);
    await prisma.subscription.delete({ where: { organizationId: tenant.org.id } });
    await sa.put(`/super-admin/marketplace/templates/${id}`, women).expect(200);
  });

  it('copies the template into the project draft, keeping the project’s markets; edits mark the copy as edited', async () => {
    const id = (await pm.get('/marketplace/templates').expect(200)).body.items[0].id;
    await pm.put(`/projects/${projectId}/marketplace`, { audience: 'cons', selections: [], excludedCountryIds: [inId] }).expect(200);

    const t = (await pm.post(`/projects/${projectId}/marketplace/template`, { templateId: id }).expect(201)).body;
    expect(t.leftOut).toEqual([]);
    expect(t.draft.template).toEqual({ id, name: 'Working women', edited: false });
    expect(t.draft.selections.map((s: { key: string; chosen: string[] }) => [s.key, s.chosen])).toEqual([['gender', ['Female']], ['empstat', ['Employed full-time', 'Self-employed']]]);
    expect(t.draft.selections[1]).toMatchObject({ mode: 'hard', targets: { 'Employed full-time': 70, 'Self-employed': 30 } });
    // The project's own markets stay as they were; nothing about the project is copied.
    expect(t.draft.excludedCountryIds).toEqual([inId]);
    expect(t.markets).toHaveLength(2);

    // Saved again unchanged: still the template. Changed: "(edited)".
    const body = { audience: 'cons', selections: t.draft.selections.map(({ panel, key, chosen, mode, targets }: Record<string, unknown>) => ({ panel, key, chosen, mode, targets })), excludedCountryIds: [inId] };
    expect((await pm.put(`/projects/${projectId}/marketplace`, body).expect(200)).body.draft.template.edited).toBe(false);
    const edited = (await pm.put(`/projects/${projectId}/marketplace`, { ...body, selections: [body.selections[0]] }).expect(200)).body;
    expect(edited.draft.template).toEqual({ id, name: 'Working women', edited: true });

    // A later change to the template never alters the project's copy.
    await sa.put(`/super-admin/marketplace/templates/${id}`, { ...women, selections: [women.selections[0]] }).expect(200);
    const after = (await pm.get(`/projects/${projectId}/marketplace`).expect(200)).body;
    expect(after.draft.selections.map((s: { key: string }) => s.key)).toEqual(['gender']);
    await sa.put(`/super-admin/marketplace/templates/${id}`, women).expect(200);

    // Another company cannot use it on this project, and a draft or switched-off template cannot be used.
    await other.post(`/projects/${projectId}/marketplace/template`, { templateId: id }).expect(404);
    await sa.post(`/super-admin/marketplace/templates/${id}/status`, { status: 'OFF' }).expect(201);
    await pm.post(`/projects/${projectId}/marketplace/template`, { templateId: id }).expect(404);
    // Used by a project: turned off, not deleted.
    await sa.post(`/super-admin/marketplace/templates/${id}/status`, { status: 'DRAFT' }).expect(201);
    expect((await sa.delete(`/super-admin/marketplace/templates/${id}`).expect(409)).body.code).toBe('TEMPLATE_IN_USE');
    expect((await sa.get('/super-admin/marketplace/templates').expect(200)).body.items[0].uses).toBe(1);
    await sa.post(`/super-admin/marketplace/templates/${id}/status`, { status: 'LIVE' }).expect(201);
  });

  it('locks a template with sensitive answers for people without the permission', async () => {
    const s = (await sa.post('/super-admin/marketplace/templates', { name: 'Asian adults', group: 'consumer', audience: 'cons', visibility: 'all', status: 'LIVE', selections: [{ panel: 't2o', key: 'ethnicity', chosen: ['Asian'] }] }).expect(201)).body;
    expect(s.restricted).toBe(true);
    const forPm = (await pm.get('/marketplace/templates').expect(200)).body.items.find((x: { id: string }) => x.id === s.id);
    expect(forPm).toMatchObject({ restricted: true, locked: true });
    expect((await pm.post(`/projects/${projectId}/marketplace/template`, { templateId: s.id }).expect(403)).body.code).toBe('SENSITIVE_NOT_ALLOWED');
    // The Admin has "Marketplace: sensitive attributes" by default.
    expect((await admin.get('/marketplace/templates').expect(200)).body.items.find((x: { id: string }) => x.id === s.id).locked).toBe(false);
    await admin.post(`/projects/${projectId}/marketplace/template`, { templateId: s.id }).expect(201);
  });

  it('copies, deletes an unused draft, and says what a new catalogue version dropped', async () => {
    const list = (await sa.get('/super-admin/marketplace/templates').expect(200)).body.items;
    const w = list.find((x: { name: string }) => x.name === 'Working women');
    const c = (await sa.post(`/super-admin/marketplace/templates/${w.id}/copy`).expect(201)).body;
    expect(c).toMatchObject({ name: 'Working women (copy)', status: 'DRAFT' });
    await sa.delete(`/super-admin/marketplace/templates/${c.id}`).expect(200);

    const js = (await sa.post('/super-admin/marketplace/templates', { name: 'Job seekers', group: 'consumer', audience: 'cons', visibility: 'all', status: 'LIVE', selections: [{ panel: 't2o', key: 'gender', chosen: ['Male'] }, { panel: 't2o', key: 'jobseeker', chosen: ['Yes'] }] }).expect(201)).body;
    await request(app.getHttpServer()).post('/api/v1/super-admin/marketplace/catalogue/import').set('Authorization', `Bearer ${saToken}`).attach('file', t2oWorkbook({ dropJobseeker: true }), 'Turn2Opinion attributes and options.xlsx').expect(201);
    const after = (await sa.get(`/super-admin/marketplace/templates/${js.id}`).expect(200)).body;
    expect(after.missing).toBe(1);
    expect(after.attributes.find((a: { key: string }) => a.key === 'jobseeker').offered).toBe(false);
    // Users see and copy what is still offered, and are told what was left out; nothing is swapped in.
    const card = (await pm.get('/marketplace/templates').expect(200)).body.items.find((x: { id: string }) => x.id === js.id);
    expect(card.attributes.map((a: { name: string }) => a.name)).toEqual(['Gender']);
    const used = (await pm.post(`/projects/${projectId}/marketplace/template`, { templateId: js.id }).expect(201)).body;
    expect(used.draft.selections.map((s: { key: string }) => s.key)).toEqual(['gender']);
    expect(used.leftOut).toEqual(['jobseeker']);
    // It cannot be published again until fixed.
    await sa.post(`/super-admin/marketplace/templates/${js.id}/status`, { status: 'DRAFT' }).expect(201);
    expect((await sa.post(`/super-admin/marketplace/templates/${js.id}/status`, { status: 'LIVE' }).expect(400)).body.code).toBe('TEMPLATE_OUTDATED');
  });
});
