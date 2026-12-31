import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '../../src/prisma/client';
import { AutoLogoService } from '../../src/parties/auto-logo';
import { api, createApp, login, makeOrg, resetDb, saveIntegration } from './helpers';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000b4000000b40806000000' + '00'.repeat(80), 'hex');

describe('Master data, custom fields and automatic logos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let pm: ReturnType<typeof api>;
  let viewer: ReturnType<typeof api>;
  let admin: ReturnType<typeof api>;
  let orgId: string;
  let logos: AutoLogoService;
  const fetched: string[] = [];

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    const a = await makeOrg(prisma, 'md');
    orgId = a.org.id;
    pm = api(app, await login(app, a.users.PROJECT_MANAGER.email));
    viewer = api(app, await login(app, a.users.VIEWER.email));
    admin = api(app, await login(app, a.users.ADMIN.email));
    logos = app.get(AutoLogoService);
    // A pretend internet: acme.com publishes an apple-touch-icon; nothing else answers.
    logos.resolve = async () => ['93.184.216.34'];
    logos.fetcher = async (url) => {
      fetched.push(url);
      if (url === 'https://acme.com/') return new Response('<html><head><link rel="apple-touch-icon" href="/touch.png"></head></html>', { status: 200, headers: { 'content-type': 'text/html' } });
      if (url === 'https://acme.com/touch.png') return new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } });
      return new Response('no', { status: 404 });
    };
  });
  afterAll(async () => {
    await app.close();
  });

  it('hides a standard value, brings it back, and refuses duplicates', async () => {
    await viewer.post('/custom-options/hide', { field: 'clientCategory', value: 'Agency' }).expect(403);
    await pm.post('/custom-options/hide', { field: 'clientCategory', value: 'Agency' }).expect(201);
    let rows = (await pm.get('/custom-options?field=clientCategory').expect(200)).body;
    expect(rows).toEqual([expect.objectContaining({ value: 'Agency', hidden: true })]);
    // Adding it again (any case) un-hides the same row instead of making a second one.
    await pm.post('/custom-options', { field: 'clientCategory', value: 'agency' }).expect(201);
    rows = (await pm.get('/custom-options?field=clientCategory').expect(200)).body;
    expect(rows).toHaveLength(1);
    expect(rows[0].hidden).toBe(false);
  });

  it('renames a value everywhere it is used and counts where it is used', async () => {
    const c = (await pm.post('/clients', { name: 'Helth Co', code: 'HC', category: 'Helthcare' }).expect(201)).body;
    await pm.post('/clients', { name: 'Other Co', code: 'OC', category: 'Retail' }).expect(201);
    const opt = (await pm.post('/custom-options', { field: 'clientCategory', value: 'Helthcare' }).expect(201)).body;
    const usage = (await pm.get('/custom-options/usage?field=clientCategory').expect(200)).body;
    expect(usage.counts).toMatchObject({ Helthcare: 1, Retail: 1 });
    expect(usage.where.length).toBeGreaterThan(0);

    const r = (await pm.patch(`/custom-options/${opt.id}`, { value: 'Healthcare', everywhere: true }).expect(200)).body;
    expect(r.renamed).toBe(1);
    expect((await pm.get(`/clients/${c.id}`).expect(200)).body.category).toBe('Healthcare');

    // A standard value, saved on records but not in the table, renamed by value.
    expect((await pm.post('/custom-options/rename-value', { field: 'clientCategory', from: 'Retail', to: 'Retail & FMCG', everywhere: true }).expect(201)).body.renamed).toBe(1);
    expect((await pm.get('/custom-options/usage?field=clientCategory').expect(200)).body.counts).toMatchObject({ Healthcare: 1, 'Retail & FMCG': 1 });
  });

  it('never rewrites live links when a link variable is renamed', async () => {
    const opt = (await pm.post('/custom-options', { field: 'uidParam', value: 'rid' }).expect(201)).body;
    expect((await pm.patch(`/custom-options/${opt.id}`, { value: 'respid', everywhere: true }).expect(200)).body.renamed ?? 0).toBe(0);
  });

  it('adds custom fields and checks values on save', async () => {
    await viewer.post('/custom-fields', { module: 'client', label: 'Region', type: 'text' }).expect(403);
    await pm.post('/custom-fields', { module: 'client', label: 'Tier', type: 'select', options: [] }).expect(400);
    const tier = (await pm.post('/custom-fields', { module: 'client', label: 'Tier', type: 'select', options: ['Gold', 'Silver'], required: true }).expect(201)).body;
    expect(tier.key).toBe('tier');
    await pm.post('/custom-fields', { module: 'client', label: 'tier', type: 'text' }).expect(409);
    await pm.post('/custom-fields', { module: 'client', label: 'Account email', type: 'email' }).expect(201);
    await pm.patch(`/custom-fields/${tier.id}`, { type: 'text' }).expect(400);

    // Quick add without custom fields still works; a form that sends them must fill the required ones.
    await pm.post('/clients', { name: 'Quick Co', code: 'QC' }).expect(201);
    await pm.post('/clients', { name: 'Form Co', code: 'FC', customFields: { account_email: 'a@formco.com' } }).expect(400);
    await pm.post('/clients', { name: 'Form Co', code: 'FC', customFields: { tier: 'Bronze' } }).expect(400);
    const c = (await pm.post('/clients', { name: 'Form Co', code: 'FC', customFields: { tier: 'Gold', account_email: 'A@FormCo.com' } }).expect(201)).body;
    expect((await pm.get(`/clients/${c.id}`).expect(200)).body.customFields).toEqual({ tier: 'Gold', account_email: 'a@formco.com' });
    // A partial update keeps the other values.
    await pm.patch(`/clients/${c.id}`, { customFields: { account_email: null } }).expect(200);
    expect((await pm.get(`/clients/${c.id}`).expect(200)).body.customFields).toEqual({ tier: 'Gold' });

    const usage = (await pm.get('/custom-fields/usage?module=client').expect(200)).body;
    expect(JSON.stringify(usage)).toContain('tier');
    await pm.delete(`/custom-fields/${tier.id}`).expect(200);
  });

  it('lets the Super Admin switch Master data off: options can still be read, not changed', async () => {
    const off = await prisma.featureOverride.create({ data: { organizationId: orgId, feature: 'master_data', channel: 'web', enabled: false } });
    await pm.post('/custom-options', { field: 'quotaGroup', value: 'Pets owned' }).expect(403);
    await pm.post('/custom-fields', { module: 'vendor', label: 'Region', type: 'text' }).expect(403);
    await pm.get('/custom-options?field=quotaGroup').expect(200);
    await pm.get('/custom-fields?module=client').expect(200);
    await prisma.featureOverride.delete({ where: { id: off.id } });
    expect((await pm.post('/custom-options', { field: 'quotaGroup', value: 'Pets owned' }).expect(201)).body.value).toBe('Pets owned');
    expect((await pm.get('/custom-options/usage?field=quotaGroup').expect(200)).body.where).toBe('quota cells');
  });

  it('saves department and designation for team members', async () => {
    const r = (await admin.post('/team', { name: 'New PM', email: 'new.pm@md.example.com', role: 'PROJECT_MANAGER', department: 'Operations', designation: 'Project Manager' }).expect(201)).body;
    const list = (await admin.get('/team').expect(200)).body;
    const row = (Array.isArray(list) ? list : list.users ?? list.members).find((u: { id: string }) => u.id === r.id);
    expect(row).toMatchObject({ department: 'Operations', designation: 'Project Manager' });
  });

  it('gets a client logo from the company website and keeps uploaded logos', async () => {
    const c = (await pm.post('/clients', { name: 'Acme', code: 'ACM', website: 'https://www.acme.com/about' }).expect(201)).body;
    const r = (await pm.post(`/clients/${c.id}/logo/auto`, {}).expect(201)).body;
    expect(r).toMatchObject({ ok: true, domain: 'acme.com', source: 'https://acme.com/touch.png' });
    const saved = await prisma.partyLogo.findFirst({ where: { clientId: c.id } });
    expect(saved).toMatchObject({ source: 'auto', contentType: 'image/png', sourceUrl: 'https://acme.com/touch.png' });

    await prisma.partyLogo.update({ where: { id: saved!.id }, data: { source: 'upload' } });
    expect((await pm.post(`/clients/${c.id}/logo/auto`, {}).expect(201)).body).toMatchObject({ ok: false, reason: expect.stringMatching(/uploaded/) });
    expect((await pm.post(`/clients/${c.id}/logo/auto`, { replaceUploaded: true }).expect(201)).body.ok).toBe(true);

    // A site with no usable icon fails gracefully and saves nothing.
    const none = (await pm.post('/clients', { name: 'Nada', code: 'NAD', website: 'nada.org' }).expect(201)).body;
    expect((await pm.post(`/clients/${none.id}/logo/auto`, {}).expect(201)).body).toMatchObject({ ok: false, reason: expect.stringMatching(/No logo found/) });
    expect(await prisma.partyLogo.count({ where: { clientId: none.id } })).toBe(0);

    const sum = (await pm.get('/logos/summary').expect(200)).body;
    expect(sum.clients).toMatchObject({ withLogo: 1, auto: 1 });
  });

  it('refuses private addresses and can be switched off', async () => {
    const old = logos.resolve;
    logos.resolve = async () => ['10.0.0.5'];
    const c = (await pm.post('/clients', { name: 'Inside', code: 'INS', website: 'acme.com' }).expect(201)).body;
    expect((await pm.post(`/clients/${c.id}/logo/auto`, {}).expect(201)).body.ok).toBe(false);
    logos.resolve = old;

    await saveIntegration(prisma, orgId, 'company_logos', { AUTO_LOGOS: 'off' });
    expect((await pm.get('/logos/settings').expect(200)).body).toEqual({ on: false, suggest: false });
    expect(await logos.fill(orgId, 'client', c.id)).toMatchObject({ ok: false, reason: expect.stringMatching(/off/) });
  });
});
