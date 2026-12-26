import { ForbiddenException, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hmacSha256 } from '../../src/common/crypto';
import { PrismaClient } from '../../src/prisma/client';
import { ApiKeyGuard } from '../../src/public-api/api-key.guard';
import { SampbidxOutbox } from '../../src/sampbidx/sampbidx-outbox';
import { EntitlementsService } from '../../src/super-admin/entitlements';
import { WebhooksService } from '../../src/webhooks/webhooks.service';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

/** SampBidx connection, docs/SAMPBIDX_INTEGRATION.md (chapter 11 changes 1 to 14). */
describe('SampBidx API: won bids become draft projects (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof api>;
  let pm: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let org: Awaited<ReturnType<typeof makeOrg>>;
  let key: string;
  let readKey: string;
  let otherKey: string;
  let outbox: SampbidxOutbox;
  const sent: { url: string; headers: Record<string, string>; body: string }[] = [];
  let reply = 200;
  const http = () => request(app.getHttpServer());
  /** Pretends the last change of the project was 31 seconds ago, past the window that joins changes. */
  const age = async (id: string) => {
    const at = new Date(Date.now() - 31_000);
    await prisma.project.update({ where: { id }, data: { syncChangedAt: at } });
    await prisma.sampbidxConnection.updateMany({ where: { organizationId: org.org.id }, data: { eventsCursor: new Date(at.getTime() - 1000) } });
  };
  const sbx = (k: string) => ({
    get: (p: string) => http().get(`/api/v1/public/sampbidx${p}`).set('Authorization', `Bearer ${k}`),
    post: (p: string, body: object, idem?: string) => {
      const r = http().post(`/api/v1/public/sampbidx${p}`).set('X-API-Key', k);
      return (idem ? r.set('Idempotency-Key', idem) : r).send(body);
    },
  });
  let n = 0;
  const bid = (over: Record<string, unknown> = {}) => {
    const id = `bid-${++n}-${Math.random().toString(36).slice(2, 8)}`;
    return {
      sampbidx_bid_id: id, bid_ref: `BID-2027-${String(n).padStart(4, '0')}`, rfq_external_id: `rfq-${n}`, client_id: 'sbx-client-1', client_name: 'Example Foods', client_external_id: 'sf-client-1',
      project_name: `Coffee habits ${n}`, project_description: null, awarded_contract_value: '24500.00', currency: 'EUR', project_start_date: '2027-01-15', expected_completion_date: '2027-02-28',
      project_owner: { sampbidx_user_id: 'u1', name: 'Rita Example', email: org.users.PROJECT_MANAGER.email.toUpperCase() },
      project_location: 'DE, SE', category: 'quantitative', industry: 'Food and beverages',
      countries: [{ country: 'DE', spec: { sampleSize: 500, loi: 15, ir: 40, languages: 'German' } }, { country: 'SE', spec: { sample: 300 } }],
      documents: [{ type: 'contract', url: 'https://files.example.com/c.pdf' }], quotation_url: `https://bidx.example.com/bids/${id}`,
      ...over,
    };
  };

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    org = await makeOrg(prisma, 'sbx');
    const b = await makeOrg(prisma, 'sbx-other');
    admin = api(app, await login(app, org.users.ADMIN.email));
    pm = api(app, await login(app, org.users.PROJECT_MANAGER.email));
    other = api(app, await login(app, b.users.ADMIN.email));
    outbox = app.get(SampbidxOutbox);
    outbox.fetcher = async (url, init) => {
      sent.push({ url, headers: init.headers, body: init.body });
      if (reply === 0) throw new Error('connect ECONNREFUSED');
      return { status: reply };
    };
    app.get(WebhooksService).fetcher = async () => ({ status: 200 });
    key = (await admin.post('/integrations/sampbidx/key').expect(201)).body.key;
    readKey = (await admin.post('/api-keys', { name: 'read only', scopes: ['projects:read'] }).expect(201)).body.key;
    otherKey = (await other.post('/integrations/sampbidx/key').expect(201)).body.key;
  });
  beforeEach(() => ApiKeyGuard.limiter.reset());
  afterAll(() => app.close());

  it('checks the key: wrong key 401, missing permission 403, health lists the permissions', async () => {
    await sbx('pjx_wrongwrongwrongwrongwrong').get('/health').expect(401);
    await http().get('/api/v1/public/sampbidx/health').expect(401);
    const h = (await sbx(key).get('/health').expect(200)).body;
    expect(h).toMatchObject({ ok: true, organisation: org.org.name, missing_permissions: [] });
    expect(h.permissions).toEqual(expect.arrayContaining(['projects:read', 'projects:create']));
    expect((await sbx(readKey).get('/health').expect(200)).body.missing_permissions).toEqual(['projects:create']);
    await sbx(readKey).post('/projects', bid()).expect(403);
    // Only admins make the SampBidx key.
    await pm.post('/integrations/sampbidx/key').expect(403);
  });

  it('creates one draft project at once, with what is missing listed, and answers a repeat with the same project', async () => {
    const body = bid();
    const r = await sbx(key).post('/projects', body, `sbx-project-${body.sampbidx_bid_id}`).expect(201);
    expect(r.body).toMatchObject({ project_name: body.project_name, client_name: 'Example Foods', sampbidx_bid_id: body.sampbidx_bid_id, bid_ref: body.bid_ref, status: 'new', start_date: '2027-01-15', expected_completion_date: '2027-02-28', duplicate: false });
    expect(r.body.project_id).toBeTruthy();
    expect(r.body.project_code).toMatch(/^PRX/);
    expect(r.body.project_url).toMatch(new RegExp(`/projects/${r.body.project_id}$`));
    // SampBidx sends no CPI per country; SE also has no LOI, IR or language. Nothing is invented.
    expect(r.body.needs_attention).toEqual(['DE: CPI is missing', 'SE: language, LOI, IR, CPI are missing']);

    const p = await prisma.project.findUniqueOrThrow({ where: { id: r.body.project_id }, include: { countries: true, client: true, wonBid: true } });
    expect(p).toMatchObject({ status: 'DRAFT', sampbidxBidId: body.sampbidx_bid_id, rfqExternalId: body.rfq_external_id, contractValue: 24500, contractCurrency: 'EUR', projectManagerId: org.users.PROJECT_MANAGER.id, sampbidxUrl: body.quotation_url });
    expect(p.countries).toHaveLength(0);
    expect(p.client).toMatchObject({ name: 'Example Foods', status: 'ACTIVE', createdFrom: 'SAMPBIDX', sampbidxClientId: 'sbx-client-1', sampforceClientId: 'sf-client-1' });
    expect(p.wonBid).toMatchObject({ status: 'NEEDS_COMPLETION', bidNumber: body.bid_ref });
    expect((p.wonBid!.countries as { countryCode: string; language?: string; sampleSize?: number }[])[0]).toMatchObject({ countryCode: 'DE', language: 'de', sampleSize: 500, loiMinutes: 15, incidencePct: 40 });

    const again = await sbx(key).post('/projects', body, `sbx-project-${body.sampbidx_bid_id}`).expect(200);
    expect(again.body).toMatchObject({ project_id: r.body.project_id, duplicate: true });
    await sbx(key).post('/projects', body, 'sbx-project-another-bid').expect(400);
    expect(await prisma.project.count({ where: { sampbidxBidId: body.sampbidx_bid_id } })).toBe(1);

    // The draft cannot be tested or launched before the markets are complete.
    const t = await pm.patch(`/projects/${r.body.project_id}`, { status: 'TEST' }).expect(400);
    expect(t.body.code).toBe('NEEDS_COMPLETION');

    // Complete project from Won bids: DE with its CPI, SE with all values; then the bid is done.
    const half = (await pm.post(`/won-bids/${p.wonBid!.id}/complete`, { markets: [{ countryCode: 'DE', language: 'de', targetCompletes: 500, loiMinutes: 15, irPercent: 40, cpi: 6.5 }] }).expect(200)).body;
    expect(half).toMatchObject({ done: false, needsAttention: ['SE: language, LOI, IR, CPI are missing'] });
    const done = (await pm.post(`/won-bids/${p.wonBid!.id}/complete`, { markets: [{ countryCode: 'SE', language: 'sv', targetCompletes: 300, loiMinutes: 15, irPercent: 30, cpi: 7 }] }).expect(200)).body;
    expect(done).toMatchObject({ done: true, needsAttention: [] });
    expect((await prisma.wonBid.findUniqueOrThrow({ where: { id: p.wonBid!.id } })).status).toBe('PROJECT_CREATED');
    expect(await prisma.projectCountry.count({ where: { projectId: r.body.project_id } })).toBe(2);
    expect((await pm.get(`/won-bids?status=NEEDS_COMPLETION`).expect(200)).body.items.some((w: { id: string }) => w.id === p.wonBid!.id)).toBe(false);
  });

  it('ten equal requests at the same time create exactly one project', async () => {
    const body = bid();
    const rs = await Promise.all(Array.from({ length: 10 }, () => sbx(key).post('/projects', body, `sbx-project-${body.sampbidx_bid_id}`)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 200, 200, 200, 200, 201]);
    expect(new Set(rs.map((r) => r.body.project_id)).size).toBe(1);
    expect(await prisma.project.count({ where: { sampbidxBidId: body.sampbidx_bid_id } })).toBe(1);
  });

  it('finds the client by its SampBidx id after a rename, never by a similar name, and can refuse unknown clients', async () => {
    const c = await prisma.client.findFirstOrThrow({ where: { organizationId: org.org.id, sampbidxClientId: 'sbx-client-1' } });
    await pm.patch(`/clients/${c.id}`, { name: 'Example Foods GmbH' }).expect(200);
    const r = (await sbx(key).post('/projects', bid({ client_name: 'Example Foods (renamed in SampBidx)' })).expect(201)).body;
    expect(r.client_name).toBe('Example Foods GmbH');
    // A similar name with no id is a new client, marked as made from SampBidx.
    const s = (await sbx(key).post('/projects', bid({ client_id: 'sbx-client-2', client_external_id: null, client_name: 'Example Food' })).expect(201)).body;
    expect(s.client_name).toBe('Example Food');
    expect(await prisma.client.count({ where: { organizationId: org.org.id } })).toBe(2);
    // An exact name (letter case ignored) is the same client, and learns the id.
    const x = (await sbx(key).post('/projects', bid({ client_id: 'sbx-client-3', client_external_id: null, client_name: 'example food' })).expect(201)).body;
    expect(x.client_name).toBe('Example Food');
    expect(await prisma.client.count({ where: { organizationId: org.org.id } })).toBe(2);
    // Admin switched off creating clients.
    await admin.put('/integrations/sampbidx/connection', { createClients: false }).expect(200);
    const refused = await sbx(key).post('/projects', bid({ client_id: 'nobody', client_external_id: null, client_name: 'Unknown Ltd' })).expect(422);
    expect(refused.body.error).toMatchObject({ code: 'unknown_client' });
    expect(refused.body.error.message).toContain('Unknown Ltd');
    await admin.put('/integrations/sampbidx/connection', { createClients: true }).expect(200);
  });

  it('a qualitative bid arrives as a QUALITATIVE draft and needs no IR or CPI; complete values become markets at once', async () => {
    const q = (await sbx(key).post('/projects', bid({ category: 'qualitative', countries: [{ country: 'GB', spec: { sample: 10, loi: 90, languages: ['English'] } }, { country: 'FR', spec: { sample: 8 } }] })).expect(201)).body;
    expect(q.needs_attention).toEqual(['FR: language, LOI are missing']);
    const p = await prisma.project.findUniqueOrThrow({ where: { id: q.project_id }, include: { countries: true } });
    expect(p.type).toBe('QUALITATIVE');
    expect(p.countries).toHaveLength(1);
    expect(p.countries[0]).toMatchObject({ countryCode: 'GB', language: 'en', targetCompletes: 10, loiMinutes: 90, currency: 'EUR' });

    // A quantitative bid with everything (SampBidx sends the CPI) has nothing to complete.
    const full = (await sbx(key).post('/projects', bid({ countries: [{ country: 'US', spec: { sampleSize: 200, loi: 10, ir: 50, cpi: 4.25, language: 'en' } }] })).expect(201)).body;
    expect(full.needs_attention).toEqual([]);
    expect((await prisma.wonBid.findFirstOrThrow({ where: { projectId: full.project_id } })).status).toBe('PROJECT_CREATED');
    expect(await prisma.projectCountry.findFirstOrThrow({ where: { projectId: full.project_id } })).toMatchObject({ cpi: 4.25, irPercent: 50, targetCompletes: 200 });
  });

  it('a full plan answers 409 with a sentence, and bad data 400 with the field', async () => {
    const ent = app.get(EntitlementsService);
    const spy = jest.spyOn(ent, 'assertProjectRoom').mockRejectedValueOnce(new ForbiddenException({ statusCode: 403, code: 'PLAN_LIMIT', limit: 'projects', max: 3, used: 3, message: 'Your plan allows 3 projects.' }));
    const body = bid();
    const r = await sbx(key).post('/projects', body).expect(409);
    expect(r.body.error).toMatchObject({ code: 'plan_limit' });
    expect(r.body.message).toContain('Your plan allows 3 projects.');
    expect(r.body.error.request_id).toMatch(/^req_/);
    spy.mockRestore();
    // The bid is free again: the next try creates the project.
    await sbx(key).post('/projects', body).expect(201);
    const bad = await sbx(key).post('/projects', { ...bid(), client_name: '' }).expect(400);
    expect(bad.body.error.code).toBe('invalid_body');
    expect(bad.body.message).toContain('client_name');
  });

  it('a key of one organisation never sees the projects of another', async () => {
    const mine = (await sbx(key).get('/projects').expect(200)).body.data;
    expect(mine.length).toBeGreaterThan(0);
    const theirs = (await sbx(otherKey).get('/projects').expect(200)).body;
    expect(theirs).toEqual({ data: [], next_cursor: null, has_more: false });
    await sbx(otherKey).get(`/projects/${mine[0].project_id}`).expect(404);
    const dup = await sbx(otherKey).post('/projects', { ...bid(), sampbidx_bid_id: mine[0].sampbidx_bid_id }).expect(201);
    expect(dup.body.project_id).not.toBe(mine[0].project_id);
  });

  it('lists 450 projects in three pages without a gap or a duplicate, and counts by status', async () => {
    const client = await prisma.client.findFirstOrThrow({ where: { organizationId: org.org.id } });
    const before = await prisma.project.count({ where: { organizationId: org.org.id } });
    const base = Date.now() - 86_400_000;
    await prisma.project.createMany({
      data: Array.from({ length: 450 - before }, (_, i) => ({
        organizationId: org.org.id, projectCode: `BULK${i}`, name: `Bulk ${i}`, category: 'B2B', clientId: client.id, projectManagerId: org.users.PROJECT_MANAGER.id,
        devices: {}, security: {}, status: i % 3 === 0 ? 'LIVE' : 'DRAFT', createdAt: new Date(base + Math.floor(i / 2) * 1000), syncChangedAt: new Date(base),
      })),
    });
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const r: { body: { data: { project_id: string }[]; next_cursor: string | null; has_more: boolean } } = await sbx(key).get(`/projects?limit=200${cursor ? `&cursor=${cursor}` : ''}`).expect(200);
      seen.push(...r.body.data.map((x) => x.project_id));
      cursor = r.body.next_cursor;
      expect(r.body.has_more).toBe(!!cursor);
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(450);
    expect(new Set(seen).size).toBe(450);
    const sum = (await sbx(key).get('/projects/status-summary').expect(200)).body;
    expect(sum.total).toBe(450);
    expect(sum.data.in_progress + sum.data.new).toBe(450);
    await sbx(key).get('/projects?limit=500').expect(400);
  });

  it('maps statuses and dates, notices progress, deletion and the invoice (changes 7, 8, 10, 13)', async () => {
    const r = (await sbx(key).post('/projects', bid({ countries: [{ country: 'US', spec: { sampleSize: 200, loi: 10, ir: 50, cpi: 4, language: 'en' } }] })).expect(201)).body;
    const id = r.project_id;
    const market = await prisma.projectCountry.findFirstOrThrow({ where: { projectId: id } });
    const mark = new Date();
    await new Promise((x) => setTimeout(x, 20));
    // 90 of 200 completes: 45 %. The scan notices the new whole percentage.
    await prisma.projectCountry.updateMany({ where: { id: market.id }, data: { completes: 90 } });
    await outbox.scanProgress(mark);
    const changed = (await sbx(key).get(`/projects/updated-since?since=${mark.toISOString()}`).expect(200)).body.data;
    expect(changed.find((x: { project_id: string }) => x.project_id === id)).toMatchObject({ completion_percent: 45 });
    // The same percentage again is no change.
    const mark2 = new Date();
    await new Promise((x) => setTimeout(x, 20));
    await prisma.projectCountry.updateMany({ where: { id: market.id }, data: { completes: 91 } });
    await outbox.scanProgress(mark2);
    expect((await sbx(key).get(`/projects/updated-since?since=${mark2.toISOString()}`).expect(200)).body.data.some((x: { project_id: string }) => x.project_id === id)).toBe(false);
    await sbx(key).get('/projects/updated-since?since=yesterday').expect(400);

    await prisma.project.update({ where: { id }, data: { status: 'LIVE' } });
    await pm.patch(`/projects/${id}`, { status: 'HOLD' }).expect(200);
    expect((await sbx(key).get(`/projects/${id}`).expect(200)).body.status).toBe('on_hold');
    await pm.patch(`/projects/${id}`, { status: 'CLOSED' }).expect(200);
    const closed = (await sbx(key).get(`/projects/${id}`).expect(200)).body;
    expect(closed).toMatchObject({ status: 'completed', closure_date: null });
    expect(closed.actual_completion_date).toBe(new Date().toISOString().slice(0, 10));

    // Sending the invoice of the closed project: INVOICED, closure date, and one status event.
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    const inv = await prisma.invoice.create({ data: { organizationId: org.org.id, projectId: id, clientId: p.clientId, number: `INV-T-${id.slice(-6)}`, currency: 'EUR', lines: [], completes: 0, subtotal: 100, total: 100 } });
    const emitted = jest.spyOn(app.get(WebhooksService), 'emit');
    await admin.patch(`/invoices/${inv.id}`, { status: 'SENT' }).expect(200);
    expect(emitted.mock.calls.filter((c) => c[1] === 'project.status_changed')).toEqual([[org.org.id, 'project.status_changed', expect.objectContaining({ from: 'CLOSED', to: 'INVOICED' })]]);
    emitted.mockRestore();
    expect(await prisma.auditEvent.count({ where: { entityId: id, action: 'project.update' } })).toBeGreaterThan(0);
    const invoiced = (await sbx(key).get(`/projects/${id}`).expect(200)).body;
    expect(invoiced).toMatchObject({ status: 'closed', closure_date: new Date().toISOString().slice(0, 10) });

    // Opened again: not Closed any more, and the dates are cleared.
    await admin.patch(`/projects/${id}`, { status: 'HOLD' }).expect(200);
    expect((await sbx(key).get(`/projects/${id}`).expect(200)).body).toMatchObject({ status: 'on_hold', closure_date: null, actual_completion_date: null });

    // Cancel with a reason, then delete another: both are cancelled for SampBidx, also in updated-since.
    await pm.post(`/projects/${id}/cancel`, { reason: 'Client withdrew' }).expect(200);
    expect((await sbx(key).get(`/projects/${id}`).expect(200)).body).toMatchObject({ status: 'cancelled', cancel_reason: 'Client withdrew' });
    const mark3 = new Date();
    await new Promise((x) => setTimeout(x, 20));
    const gone = (await sbx(key).post('/projects', bid()).expect(201)).body.project_id;
    await admin.delete(`/projects/${gone}`).expect(200);
    const since = (await sbx(key).get(`/projects/updated-since?since=${mark3.toISOString()}`).expect(200)).body.data;
    expect(since.find((x: { project_id: string }) => x.project_id === gone)).toMatchObject({ status: 'cancelled', samptrek_status: 'DELETED' });

    // bidReference is editable by admins only.
    await pm.patch(`/projects/${id}`, { bidReference: 'BID-X' }).expect(403);
    await admin.patch(`/projects/${id}`, { bidReference: 'BID-X' }).expect(200);
    expect((await sbx(key).get(`/projects/${id}`).expect(200)).body.bid_ref).toBe('BID-X');
  });

  it('sends signed events to SampBidx, one per burst, keeps the event id on repeats, and payment status after an invoice (changes 9, 11)', async () => {
    const secret = 'whsec_sampbidx_made_this_secret_1234';
    await admin.put('/integrations/sampbidx/connection', { eventsUrl: 'https://bidx.example.com/api/hooks/samptrek/sbx', secret, eventsOn: true }).expect(200);
    const conn = (await admin.get('/integrations/sampbidx/connection').expect(200)).body;
    expect(conn).toMatchObject({ hasSecret: true, eventsUrl: 'https://bidx.example.com/api/hooks/samptrek/sbx' });
    expect(JSON.stringify(conn)).not.toContain(secret);

    sent.length = 0;
    const test = (await admin.post('/integrations/sampbidx/test').expect(200)).body;
    expect(test.ok).toBe(true);
    expect(JSON.parse(sent[0]!.body).event).toBe('samptrek.ping');

    const r = (await sbx(key).post('/projects', bid({ countries: [{ country: 'US', spec: { sampleSize: 100, loi: 10, ir: 50, cpi: 4, language: 'en' } }] })).expect(201)).body;
    await pm.patch(`/projects/${r.project_id}`, { name: 'Renamed once' }).expect(200);
    await pm.patch(`/projects/${r.project_id}`, { name: 'Renamed twice' }).expect(200);
    sent.length = 0;
    // Inside the 30 seconds nothing is queued for this project yet.
    expect(await prisma.sampbidxEvent.count({ where: { projectId: r.project_id } })).toBe(0);
    await age(r.project_id);
    await outbox.queueChanges();
    await outbox.processDue(1000);
    const mine = sent.filter((s) => JSON.parse(s.body).data.project_id === r.project_id);
    expect(mine).toHaveLength(1);
    const ev = mine[0]!;
    const body = JSON.parse(ev.body);
    expect(body).toMatchObject({ event: 'project.created', data: { project_id: r.project_id, project_name: 'Renamed twice', sampbidx_bid_id: r.sampbidx_bid_id, status: 'new' } });
    expect(ev.headers['X-Samp-Signature']).toBe(`sha256=${hmacSha256(secret, `${ev.headers['X-Samp-Timestamp']}.${ev.body}`)}`);
    expect(ev.headers['X-Samp-Event-Id']).toMatch(/^evt_/);

    // SampBidx not reachable: tried again later with the same event id and body.
    reply = 0;
    sent.length = 0;
    await pm.patch(`/projects/${r.project_id}`, { name: 'Third name' }).expect(200);
    await age(r.project_id);
    await outbox.queueChanges();
    await outbox.processDue(1000);
    const first = sent.find((s) => JSON.parse(s.body).data.project_id === r.project_id)!;
    expect(JSON.parse(first.body).event).toBe('project.updated');
    const row = await prisma.sampbidxEvent.findFirstOrThrow({ where: { projectId: r.project_id, event: 'project.updated' } });
    expect(row).toMatchObject({ state: 'RETRY_SCHEDULED', attempts: 1 });
    expect((await admin.get('/integrations/sampbidx/connection').expect(200)).body.lastError).toContain('ECONNREFUSED');
    reply = 200;
    sent.length = 0;
    await prisma.sampbidxEvent.update({ where: { id: row.id }, data: { dueAt: new Date() } });
    await outbox.processDue(1000);
    const repeat = sent.find((s) => s.headers['X-Samp-Event-Id'] === first.headers['X-Samp-Event-Id'])!;
    expect(repeat.body).toBe(first.body);
    expect((await prisma.sampbidxEvent.findUniqueOrThrow({ where: { id: row.id } })).state).toBe('DELIVERED');

    // Payment: an invoice sent, then paid.
    const p = await prisma.project.findUniqueOrThrow({ where: { id: r.project_id } });
    const inv = await prisma.invoice.create({ data: { organizationId: org.org.id, projectId: p.id, clientId: p.clientId, number: `INV-P-${p.id.slice(-6)}`, currency: 'EUR', lines: [], completes: 0, subtotal: 24500, total: 24500 } });
    await admin.patch(`/invoices/${inv.id}`, { status: 'SENT' }).expect(200);
    await admin.patch(`/invoices/${inv.id}`, { status: 'PAID' }).expect(200);
    await prisma.sampbidxEvent.updateMany({ where: { projectId: p.id, event: 'project.payment_updated' }, data: { dueAt: new Date() } });
    sent.length = 0;
    await outbox.processDue(1000);
    const pay = sent.map((s) => JSON.parse(s.body)).find((b) => b.event === 'project.payment_updated');
    expect(pay.data).toMatchObject({ project_id: p.id, payment_status: 'paid', total_project_value: 24500, amount_received: 24500, outstanding_amount: 0, currency: 'EUR' });

    const log = (await admin.get('/integrations/sampbidx/log').expect(200)).body;
    expect(log.some((l: { direction: string; action: string }) => l.direction === 'IN' && l.action === 'create_project')).toBe(true);
    expect(JSON.stringify(log)).not.toContain(key);
  });

  it('keeps the old signed bid.won entry working next to the new one', async () => {
    const secret = (await admin.post('/integrations/sampbidx/secret').expect(200)).body.secret;
    const raw = JSON.stringify({ event: 'bid.won', eventId: 'e1', occurredAt: new Date().toISOString(), bid: { id: 'legacy-1', bidNumber: 'BID-OLD-1', projectName: 'Old way', currency: 'USD', client: { name: 'Example Food' }, countries: [{ countryCode: 'US', sampleSize: 100, loiMinutes: 10, incidencePct: 50 }] } });
    const ts = Math.floor(Date.now() / 1000).toString();
    await http().post('/api/v1/integrations/sampbidx/events').set('Content-Type', 'application/json').set('X-SampBidx-Tenant', 'sbx').set('X-SampBidx-Timestamp', ts).set('X-SampBidx-Signature', `sha256=${hmacSha256(secret, `${ts}.${raw}`)}`).send(raw).expect(202);
    // The same bid sent through the API later becomes its draft project, once.
    const r = (await sbx(key).post('/projects', bid({ sampbidx_bid_id: 'legacy-1', bid_ref: 'BID-OLD-1', client_name: 'Example Food', client_id: null })).expect(201)).body;
    const w = await prisma.wonBid.findFirstOrThrow({ where: { organizationId: org.org.id, externalId: 'legacy-1' } });
    expect(w.projectId).toBe(r.project_id);
    expect(await prisma.wonBid.count({ where: { organizationId: org.org.id, externalId: 'legacy-1' } })).toBe(1);
  });
});
