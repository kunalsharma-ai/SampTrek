/**
 * SampBidx connection (docs/SAMPBIDX_INTEGRATION.md): SampBidx creates one draft project per won bid
 * with an API key, then reads status and progress in its own format. Everything here is scoped to
 * the key's organisation. The old signed `bid.won` entry (won-bids.controller.ts) keeps working.
 */
import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { randomToken } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { createProjectSchema } from '../projects/projects.schemas';
import { ProjectsService } from '../projects/projects.service';
import type { ApiKeyContext } from '../public-api/api-key.guard';
import { BidMarket, bidMarket, missingOf, needsAttention, projectView, STATUS_LIST, statusWord, VIEW_SELECT, ViewProject } from './mapping';
import { WITH_BIN } from './sampbidx-outbox';

const text = (max: number) => z.preprocess((v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() || null : v), z.string().max(max).nullish());
const day = z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 10) : null), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullish());

/** Body of POST /public/sampbidx/projects (specification part 7). Unknown fields are ignored. */
export const createBodySchema = z.object({
  sampbidx_bid_id: z.preprocess((v) => (typeof v === 'number' ? String(v) : v), z.string().trim().min(1, 'sampbidx_bid_id is required').max(100)),
  bid_ref: text(100),
  rfq_ref: text(100),
  rfq_external_id: text(100),
  client_id: text(100),
  client_name: z.string().trim().min(1, 'client_name is required').max(300),
  client_external_id: text(100),
  project_name: z.string().trim().min(1, 'project_name is required').max(300),
  project_description: text(20000),
  awarded_contract_value: z.preprocess((v) => (v === null || v === undefined || v === '' ? null : Number(v)), z.number().min(0).max(1e12).nullish()),
  currency: z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() || null : v), z.string().regex(/^[A-Z]{3}$/, 'currency must be a 3-letter code').nullish()),
  project_start_date: day,
  expected_completion_date: day,
  project_owner: z.object({ sampbidx_user_id: text(100), name: text(200), email: text(320) }).passthrough().nullish(),
  project_location: text(500),
  category: text(100),
  industry: text(200),
  countries: z.array(z.record(z.string(), z.unknown())).max(200).nullish(),
  documents: z.array(z.object({ type: text(60), url: text(2000) }).passthrough()).max(50).nullish(),
  quotation_url: text(2000),
}).passthrough();
export type CreateBody = z.infer<typeof createBodySchema>;

/** Errors in the shape of specification part 11; `message` stays at the top too for older readers. */
export function apiError(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  const request_id = `req_${randomToken(6)}`;
  return new HttpException({ statusCode: status, message, ...extra, error: { code, message, request_id } }, status);
}

const https = (v: string | null | undefined) => (v && /^https:\/\/[^\s]+$/i.test(v) ? v.slice(0, 1000) : null);
const QUALITATIVE = /qual/i;

@Injectable()
export class SampbidxService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly audit: AuditService,
  ) {}

  async log(organizationId: string, e: { action: string; ok: boolean; httpStatus?: number; bidNumber?: string | null; projectId?: string | null; message?: string }) {
    await this.prisma.sampbidxLog.create({ data: { organizationId, direction: 'IN', action: e.action, ok: e.ok, httpStatus: e.httpStatus ?? null, bidNumber: e.bidNumber?.slice(0, 100) ?? null, projectId: e.projectId ?? null, message: e.message?.slice(0, 500) ?? null } }).catch(() => undefined);
  }

  // ---- reading ----

  async view(organizationId: string, ref: string) {
    const p = await this.prisma.project.findFirst({ where: { organizationId, OR: [{ id: ref }, { projectCode: ref.toUpperCase() }], ...WITH_BIN }, select: VIEW_SELECT });
    if (!p) throw apiError(404, 'not_found', `Project ${ref} not found`);
    return projectView(p as unknown as ViewProject);
  }

  /** All projects, oldest first, so the order stays the same while the pages are read. */
  async list(organizationId: string, limit: number, cursor?: string) {
    const where = { organizationId, ...WITH_BIN };
    if (cursor && !(await this.prisma.project.count({ where: { ...where, id: cursor } }))) throw apiError(400, 'invalid_cursor', 'cursor is not a project of this list');
    const rows = await this.prisma.project.findMany({ where, select: VIEW_SELECT, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    return this.page(rows, limit);
  }

  /** Projects changed at or after `since`, including deleted ones (sent as cancelled), in order of change. */
  async updatedSince(organizationId: string, since: Date, limit: number, cursor?: string) {
    const where = { organizationId, syncChangedAt: { gte: since }, ...WITH_BIN };
    if (cursor && !(await this.prisma.project.count({ where: { ...where, id: cursor } }))) throw apiError(400, 'invalid_cursor', 'cursor is not a project of this list');
    const rows = await this.prisma.project.findMany({ where, select: VIEW_SELECT, orderBy: [{ syncChangedAt: 'asc' }, { id: 'asc' }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    return this.page(rows, limit);
  }

  private page(rows: unknown[], limit: number) {
    const more = rows.length > limit;
    const data = (more ? rows.slice(0, limit) : rows).map((r) => projectView(r as ViewProject));
    return { data, next_cursor: more ? data[data.length - 1]!.project_id : null, has_more: more };
  }

  async statusSummary(organizationId: string) {
    const rows = await this.prisma.project.findMany({ where: { organizationId, ...WITH_BIN }, select: { status: true, cancelledAt: true, deletedAt: true } });
    const data = Object.fromEntries(STATUS_LIST.map((s) => [s, 0])) as Record<string, number>;
    for (const r of rows) data[statusWord(r)] = (data[statusWord(r)] ?? 0) + 1;
    return { data, total: rows.length };
  }

  // ---- creating (changes 3 to 6) ----

  /** The admin or PM who made the key; writes act as this person (as on the public API). */
  private async actor(key: ApiKeyContext): Promise<AuthUser> {
    const u = await this.prisma.user.findUnique({ where: { id: key.createdById } });
    if (!u || !u.active || u.organizationId !== key.organizationId || !['ADMIN', 'PROJECT_MANAGER'].includes(u.role)) {
      throw apiError(403, 'key_owner_inactive', 'The person who created this API key can no longer create projects. Create a new key in SampTrek.');
    }
    return { id: u.id, organizationId: u.organizationId, role: u.role, email: u.email, name: u.name };
  }

  /** The bid owner when they are an active Admin or PM here; else the standard person from the settings; else the key's owner. */
  private async projectManager(organizationId: string, email: string | null | undefined, fallback: string) {
    const ok = { organizationId, active: true, role: { in: ['ADMIN', 'PROJECT_MANAGER'] as ('ADMIN' | 'PROJECT_MANAGER')[] } };
    if (email) {
      const u = await this.prisma.user.findFirst({ where: { ...ok, email: { equals: email.trim(), mode: 'insensitive' } }, select: { id: true } });
      if (u) return { id: u.id, fromOwner: true };
    }
    const conn = await this.prisma.sampbidxConnection.findUnique({ where: { organizationId }, select: { defaultPmId: true } });
    if (conn?.defaultPmId && (await this.prisma.user.count({ where: { ...ok, id: conn.defaultPmId } }))) return { id: conn.defaultPmId, fromOwner: false };
    return { id: fallback, fromOwner: false };
  }

  /**
   * By SampBidx id, then SampForce id, then exactly the same name (letter case ignored). A client
   * found by name learns the ids, so a later rename does not split it. Similar names are never joined.
   */
  async client(u: AuthUser, b: CreateBody): Promise<{ id: string; created: boolean }> {
    const org = u.organizationId;
    const byId = b.client_id ? await this.prisma.client.findFirst({ where: { organizationId: org, sampbidxClientId: b.client_id } }) : null;
    const byForce = !byId && b.client_external_id ? await this.prisma.client.findFirst({ where: { organizationId: org, sampforceClientId: b.client_external_id } }) : null;
    const byName = !byId && !byForce ? await this.prisma.client.findFirst({ where: { organizationId: org, name: { equals: b.client_name.trim(), mode: 'insensitive' } } }) : null;
    const found = byId ?? byForce ?? byName;
    if (found) {
      const learn: Prisma.ClientUpdateInput = {};
      if (b.client_id && !found.sampbidxClientId) learn.sampbidxClientId = b.client_id;
      if (b.client_external_id && !found.sampforceClientId) learn.sampforceClientId = b.client_external_id;
      if (Object.keys(learn).length) await this.prisma.client.update({ where: { id: found.id }, data: learn });
      if (found.status !== 'ACTIVE') throw apiError(422, 'client_inactive', `The client ${found.name} is inactive in SampTrek. Ask a SampTrek admin to make it active, then send the bid again.`);
      return { id: found.id, created: false };
    }
    const conn = await this.prisma.sampbidxConnection.findUnique({ where: { organizationId: org }, select: { createClients: true } });
    if (conn && !conn.createClients) throw apiError(422, 'unknown_client', `${b.client_name} is not a client in SampTrek. Add the client in SampTrek, then send the bid again.`);
    const code = await this.freeCode(org, b.client_name);
    try {
      const c = await this.prisma.client.create({
        data: { organizationId: org, name: b.client_name.trim(), code, status: 'ACTIVE', s2sSecret: randomToken(32), sampbidxClientId: b.client_id ?? null, sampforceClientId: b.client_external_id ?? null, createdFrom: 'SAMPBIDX' },
      });
      await this.audit.record({ organizationId: org, actorId: u.id, action: 'client.create', entityType: 'Client', entityId: c.id, detail: { from: 'SampBidx', name: c.name } });
      return { id: c.id, created: true };
    } catch (e) {
      // A parallel request for another bid of the same client created it first.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return this.client(u, b);
      throw e;
    }
  }

  private async freeCode(org: string, name: string) {
    const base = (name.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || 'CLIENT');
    const taken = new Set((await this.prisma.client.findMany({ where: { organizationId: org, code: { startsWith: base } }, select: { code: true } })).map((c) => c.code));
    if (!taken.has(base)) return base;
    for (let i = 2; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
  }

  private async existing(organizationId: string, bidId: string) {
    const p = await this.prisma.project.findFirst({ where: { organizationId, sampbidxBidId: bidId, ...WITH_BIN }, select: { id: true } });
    if (p) return p.id;
    // Made earlier from the signed bid.won entry or by hand from Won bids: link it now.
    const w = await this.prisma.wonBid.findFirst({ where: { organizationId, source: 'BIDZO', externalId: bidId, projectId: { not: null } }, select: { projectId: true } });
    if (!w?.projectId) return null;
    await this.prisma.project.updateMany({ where: { id: w.projectId, ...WITH_BIN, OR: [{ sampbidxBidId: null }, { sampbidxBidId: { isSet: false } }] }, data: { sampbidxBidId: bidId, syncChangedAt: new Date() } });
    return w.projectId;
  }

  private async answer(organizationId: string, projectId: string) {
    const [view, bid] = await Promise.all([this.view(organizationId, projectId), this.prisma.wonBid.findFirst({ where: { projectId }, select: { needsAttention: true } })]);
    return { ...view, needs_attention: bid?.needsAttention ?? [] };
  }

  /**
   * One draft project per bid. A repeat (same bid, or the same Idempotency-Key after a lost answer)
   * gets the first project with 200. Parallel repeats wait for the request that creates it.
   */
  async create(key: ApiKeyContext, raw: unknown, idempotencyKey?: string): Promise<{ status: 200 | 201; body: Record<string, unknown> }> {
    const org = key.organizationId;
    const parsed = createBodySchema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`);
      await this.log(org, { action: 'create_project', ok: false, httpStatus: 400, message: issues.join('; ') });
      throw apiError(400, 'invalid_body', issues[0] ?? 'The body cannot be used', { issues });
    }
    const b = parsed.data;
    const bidNumber = b.bid_ref ?? b.sampbidx_bid_id;
    const key2 = idempotencyKey?.trim();
    if (key2 && /^sbx-project-/.test(key2) && key2 !== `sbx-project-${b.sampbidx_bid_id}`) {
      throw apiError(400, 'idempotency_mismatch', 'Idempotency-Key names another bid than sampbidx_bid_id');
    }

    const known = await this.existing(org, b.sampbidx_bid_id);
    if (known) {
      await this.log(org, { action: 'create_project', ok: true, httpStatus: 200, bidNumber, projectId: known, message: 'Repeat: the bid has this project already' });
      return { status: 200, body: { ...(await this.answer(org, known)), duplicate: true } };
    }

    const u = await this.actor(key);
    const qualitative = QUALITATIVE.test(b.category ?? '');
    const markets: BidMarket[] = [];
    for (const c of b.countries ?? []) {
      const m = bidMarket(c);
      if (m && !markets.some((x) => x.countryCode === m.countryCode && x.language === m.language)) markets.push(m);
    }
    const ready = markets.filter((m) => !missingOf(m, qualitative).length);
    for (const m of ready) m.created = true;
    const needs = needsAttention(markets, qualitative);
    if (!markets.length) needs.push('No market was sent: add the countries in SampTrek');

    // The waiting bid, shared with the signed bid.won entry (same source and SampBidx id).
    const wonData = {
      bidNumber,
      projectName: b.project_name,
      description: b.project_description ?? null,
      projectType: b.industry ?? null,
      projectCategory: b.category ?? null,
      clientName: b.client_name,
      clientExternalId: b.client_id ?? null,
      contactName: b.project_owner?.name ?? null,
      contactEmail: b.project_owner?.email ?? null,
      bidderName: b.project_owner?.name ?? null,
      currency: b.currency ?? 'USD',
      totalAmount: b.awarded_contract_value ?? null,
      countries: markets as unknown as Prisma.InputJsonValue,
      needsAttention: needs,
      sampbidxUrl: https(b.quotation_url),
      lastEventId: key2?.slice(0, 200) ?? null,
      payload: { ...b, received: 'api' } as unknown as Prisma.InputJsonValue,
    };
    const where = { organizationId_source_externalId: { organizationId: org, source: 'BIDZO', externalId: b.sampbidx_bid_id } };
    let bid = await this.prisma.wonBid.findUnique({ where });
    if (!bid) {
      try {
        bid = await this.prisma.wonBid.create({ data: { organizationId: org, source: 'BIDZO', externalId: b.sampbidx_bid_id, wonAt: new Date(), ...wonData } });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
        bid = await this.prisma.wonBid.findUniqueOrThrow({ where });
      }
    }

    // Claim the bid; whoever does not get it waits for the project of the one who did.
    const stale = new Date(Date.now() - 120_000);
    const claim = await this.prisma.wonBid.updateMany({
      where: { id: bid.id, OR: [{ projectId: null }, { projectId: { isSet: false } }], AND: [{ OR: [{ claimedAt: null }, { claimedAt: { isSet: false } }, { claimedAt: { lt: stale } }] }] },
      data: { claimedAt: new Date(), status: 'NEW', ...wonData, deliveries: { increment: 1 } },
    });
    if (!claim.count) {
      for (let i = 0; i < 60; i++) {
        const w = await this.prisma.wonBid.findUnique({ where: { id: bid.id }, select: { projectId: true, claimedAt: true } });
        if (w?.projectId) return { status: 200, body: { ...(await this.answer(org, w.projectId)), duplicate: true } };
        if (!w?.claimedAt) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      throw apiError(409, 'in_progress', `The project for ${bidNumber} is being created at this moment. Try again in a minute; no second project will be made.`);
    }

    try {
      const client = await this.client(u, b);
      const pm = await this.projectManager(org, b.project_owner?.email, u.id);
      const start = b.project_start_date ?? undefined;
      let end = b.expected_completion_date ?? undefined;
      if (start && end && end < start) {
        needs.push(`Expected completion ${end} is before the start ${start}: check the dates`);
        end = undefined;
      }
      const countries = ready.map((m) => ({
        countryCode: m.countryCode, language: m.language!, targetCompletes: m.sampleSize!, loiMinutes: Math.min(240, m.loiMinutes!),
        irPercent: m.incidencePct ?? 100, cpi: m.cpi ?? 0,
      }));
      const input = createProjectSchema.parse({
        name: b.project_name,
        bidReference: bidNumber.slice(0, 100),
        wonBidId: bid.id,
        type: qualitative ? 'QUALITATIVE' : 'AD_HOC',
        category: (b.category ? b.category.charAt(0).toUpperCase() + b.category.slice(1) : 'SampBidx').slice(0, 100),
        clientId: client.id,
        projectManagerId: pm.id,
        description: [b.project_description, b.industry && `Industry: ${b.industry}`, b.project_location && `Location: ${b.project_location}`, ...(b.documents ?? []).filter((d) => https(d.url)).map((d) => `${d.type ?? 'Document'}: ${d.url}`)].filter(Boolean).join('\n').slice(0, 20000) || undefined,
        ...(b.currency ? { currency: b.currency } : {}),
        fieldStartAt: start,
        fieldEndAt: end,
        autoAssignVendors: false,
        countries: countries.length ? countries : [{ countryCode: 'ZZ' }],
      });
      if (!countries.length) input.countries = [];
      const created = await this.projects.create(u, input, {
        project: {
          sampbidxBidId: b.sampbidx_bid_id,
          sampbidxUrl: https(b.quotation_url),
          rfqExternalId: b.rfq_external_id ?? null,
          contractValue: b.awarded_contract_value ?? null,
          contractCurrency: b.awarded_contract_value != null ? b.currency ?? 'USD' : null,
        },
        wonBidStatus: needs.length ? 'NEEDS_COMPLETION' : 'PROJECT_CREATED',
      });
      await this.prisma.wonBid.update({ where: { id: bid.id }, data: { needsAttention: needs } });
      await this.audit.record({ organizationId: org, actorId: u.id, action: 'sampbidx.project-created', entityType: 'Project', entityId: created.id, detail: { bidNumber, client: client.created ? 'created' : 'found', projectManager: pm.fromOwner ? 'bid owner' : 'standard person', needsAttention: needs } });
      await this.log(org, { action: 'create_project', ok: true, httpStatus: 201, bidNumber, projectId: created.id, message: `${created.projectCode} created as draft${needs.length ? `; ${needs.length} thing${needs.length === 1 ? '' : 's'} to complete` : ''}${client.created ? '; new client' : ''}` });
      return { status: 201, body: { ...(await this.answer(org, created.id)), duplicate: false } };
    } catch (e) {
      await this.prisma.wonBid.updateMany({ where: { id: bid.id, OR: [{ projectId: null }, { projectId: { isSet: false } }] }, data: { claimedAt: null } });
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const again = await this.existing(org, b.sampbidx_bid_id);
        if (again) return { status: 200, body: { ...(await this.answer(org, again)), duplicate: true } };
      }
      const err = this.translate(e);
      await this.log(org, { action: 'create_project', ok: false, httpStatus: err.getStatus(), bidNumber, message: (err.getResponse() as { message?: string }).message });
      throw err;
    }
  }

  /** SampTrek's own errors in SampBidx's words: a full plan is 409, wrong data 422. */
  private translate(e: unknown): HttpException {
    if (!(e instanceof HttpException)) return apiError(500, 'server_error', 'SampTrek could not create the project. It will work when tried again; if not, tell the SampTrek admin.');
    const r = e.getResponse() as { message?: string | string[]; code?: string; issues?: string[]; error?: unknown } | string;
    if (typeof r === 'object' && r.error && typeof r.error === 'object') return e; // already in our shape
    const message = typeof r === 'string' ? r : Array.isArray(r.message) ? r.message.join('; ') : r.message ?? e.message;
    const code = typeof r === 'object' ? r.code : undefined;
    if (code === 'PLAN_LIMIT') return apiError(409, 'plan_limit', `SampTrek cannot create more projects on its current plan: ${message}`);
    if (e instanceof ForbiddenException) return apiError(403, 'forbidden', message);
    if (e instanceof ConflictException) return apiError(409, 'conflict', message);
    if (e instanceof NotFoundException) return apiError(404, 'not_found', message);
    if (e instanceof BadRequestException) return apiError(422, (code ?? 'invalid_data').toLowerCase(), message, typeof r === 'object' && r.issues ? { issues: r.issues } : {});
    return apiError(e.getStatus(), 'error', message);
  }

  // ---- completing a draft (change 6 and 12) ----

  /** Adds the markets the project manager completed; the bid is done once nothing is missing. */
  async complete(u: AuthUser, wonBidId: string, markets: { countryCode: string; language: string; targetCompletes: number; loiMinutes: number; irPercent?: number; cpi?: number; targetGroup?: string }[]) {
    const bid = await this.prisma.wonBid.findFirst({ where: { id: wonBidId, organizationId: u.organizationId } });
    if (!bid) throw new NotFoundException('Won bid not found');
    if (!bid.projectId) throw new BadRequestException('This bid has no project yet. Use Set up project.');
    const project = await this.prisma.project.findFirst({ where: { id: bid.projectId, organizationId: u.organizationId }, select: { id: true, type: true } });
    if (!project) throw new NotFoundException('The project of this bid was deleted');
    const qualitative = project.type === 'QUALITATIVE';
    const lines = ((bid.countries as unknown as BidMarket[]) ?? []).map((m) => ({ ...m }));
    const problems: string[] = [];
    for (const m of markets) {
      if (!qualitative && (m.irPercent === undefined || m.cpi === undefined)) {
        problems.push(`${m.countryCode}: IR and CPI are needed`);
        continue;
      }
      try {
        await this.projects.addCountry(u, project.id, { countryCode: m.countryCode, language: m.language, targetCompletes: m.targetCompletes, loiMinutes: m.loiMinutes, irPercent: m.irPercent ?? 100, cpi: m.cpi ?? 0, targetGroup: m.targetGroup, copyVendors: false });
        const line = lines.find((l) => l.countryCode === m.countryCode && !l.created);
        if (line) Object.assign(line, { created: true, language: m.language, sampleSize: m.targetCompletes, loiMinutes: m.loiMinutes, incidencePct: m.irPercent, cpi: m.cpi });
        else lines.push({ countryCode: m.countryCode, language: m.language, sampleSize: m.targetCompletes, loiMinutes: m.loiMinutes, incidencePct: m.irPercent, cpi: m.cpi, created: true });
      } catch (e) {
        const r = (e as { getResponse?: () => unknown }).getResponse?.() as { message?: string } | string | undefined;
        problems.push(`${m.countryCode}: ${typeof r === 'string' ? r : r?.message ?? (e as Error).message}`);
      }
    }
    const left = needsAttention(lines, qualitative).concat(lines.length ? [] : ['No market yet: add at least one']);
    await this.prisma.wonBid.update({ where: { id: bid.id }, data: { countries: lines as unknown as Prisma.InputJsonValue, needsAttention: left, status: left.length ? 'NEEDS_COMPLETION' : 'PROJECT_CREATED' } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'won-bid.completed', entityType: 'WonBid', entityId: bid.id, detail: { added: markets.length - problems.length, left } });
    return { problems, needsAttention: left, done: !left.length, projectId: project.id };
  }

  /** The PM decides the project is complete as it is (e.g. a market of the bid will not run). */
  async markComplete(u: AuthUser, wonBidId: string) {
    const r = await this.prisma.wonBid.updateMany({ where: { id: wonBidId, organizationId: u.organizationId, status: 'NEEDS_COMPLETION' }, data: { status: 'PROJECT_CREATED', needsAttention: [] } });
    if (!r.count) throw new BadRequestException('Only bids with a draft to complete can be marked complete');
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'won-bid.marked-complete', entityType: 'WonBid', entityId: wonBidId });
    return { done: true };
  }

  // ---- cancelling (change 10) ----

  async cancel(u: AuthUser, projectId: string, reason: string) {
    const p = await this.prisma.project.findFirst({ where: { id: projectId, organizationId: u.organizationId }, select: { id: true, projectCode: true, status: true, cancelledAt: true } });
    if (!p) throw new NotFoundException('Project not found');
    if (p.cancelledAt) throw new BadRequestException('This project is cancelled already');
    if (p.status === 'LIVE') throw new BadRequestException({ message: `${p.projectCode} is live. Put it on hold or close it before cancelling it.`, code: 'PROJECT_LIVE' });
    await this.prisma.project.update({ where: { id: p.id }, data: { cancelledAt: new Date(), cancelReason: reason, syncChangedAt: new Date() } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'project.cancel', entityType: 'Project', entityId: p.id, detail: { projectCode: p.projectCode, reason } });
    return { cancelled: true };
  }

  async uncancel(u: AuthUser, projectId: string) {
    const r = await this.prisma.project.updateMany({ where: { id: projectId, organizationId: u.organizationId, cancelledAt: { not: null } }, data: { cancelledAt: null, cancelReason: null, syncChangedAt: new Date() } });
    if (!r.count) throw new BadRequestException('This project is not cancelled');
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'project.uncancel', entityType: 'Project', entityId: projectId });
    return { cancelled: false };
  }

  /** Closing remarks SampBidx shows with a closed project. */
  async closureRemarks(u: AuthUser, projectId: string, remarks: string | null) {
    const r = await this.prisma.project.updateMany({ where: { id: projectId, organizationId: u.organizationId }, data: { closureRemarks: remarks, syncChangedAt: new Date() } });
    if (!r.count) throw new NotFoundException('Project not found');
    return { closureRemarks: remarks };
  }

  static readonly httpStatus = HttpStatus;
}
