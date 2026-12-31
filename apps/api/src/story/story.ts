import { Controller, Get, Injectable, Module, NotFoundException, Param } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { aggregate, countIf, dateOut, mdate, numOut } from '../prisma/agg';
import { LOGO_SELECT, withLogoUrl } from '../parties/logos';
import { cachesOn, reportEpoch } from '../prisma/report-epoch';
import { SECURITY_DEFAULT_ON, SECURITY_KEYS } from '../projects/projects.schemas';

/**
 * Story dashboards (docs/STORY_DASHBOARDS.md): one call per client, vendor, project and the home page,
 * each built only from records in the database. Nothing here is a sample or an estimate.
 *
 * Quality score (0-100): how clean and accepted the traffic was.
 *   clean      = share of clicks NOT rejected by quality, duplicate or security checks
 *   acceptance = approved completes / (approved + rejected) after client reconciliation (needs 10 decided)
 *   score      = 60% clean + 40% acceptance, or clean alone while fewer than 10 completes are decided.
 *   Fewer than 30 clicks: no score, the counts still show.
 * Security score (0-100): share of the respondent protections switched on, averaged over the projects
 *   that are in test, live or on hold (all projects when none are running). The protections are the
 *   SECURITY_KEYS minus gate survey, prescreening and URL protection, which are survey design choices.
 */

const QUALITY = ['QUALITY_FAIL', 'DUPLICATE', 'SECURITY_REJECT'];
const DROPS = ['PARTIAL', 'TECHNICAL_ERROR'];
export const PROTECTIONS = SECURITY_KEYS.filter((k) => !['gateSurvey', 'prescreening', 'urlProtection'].includes(k));
const MIN_CLICKS = 30;
const WEEKS = 12;
const RUNNING = ['TEST', 'LIVE', 'HOLD'];

export interface Totals {
  clicks: number; completes: number; terminates: number; quotaFull: number; quality: number; drops: number; started: number;
  approved: number; rejected: number; pending: number; revenue: number; payout: number;
}

const groupStage = {
  clicks: { $sum: 1 },
  completes: countIf({ $eq: ['$status', 'COMPLETE'] }),
  terminates: countIf({ $eq: ['$status', 'TERMINATE'] }),
  quotaFull: countIf({ $eq: ['$status', 'QUOTA_FULL'] }),
  quality: countIf({ $in: ['$status', QUALITY] }),
  drops: countIf({ $in: ['$status', DROPS] }),
  started: countIf({ $eq: ['$status', 'STARTED'] }),
  approved: countIf({ $and: [{ $eq: ['$status', 'COMPLETE'] }, { $eq: ['$approval', 'APPROVED'] }] }),
  rejected: countIf({ $and: [{ $eq: ['$status', 'COMPLETE'] }, { $eq: ['$approval', 'REJECTED'] }] }),
  pending: countIf({ $and: [{ $eq: ['$status', 'COMPLETE'] }, { $eq: ['$approval', 'PENDING'] }] }),
  revenue: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETE'] }, { $ifNull: ['$revenue', 0] }, 0] } },
  payout: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETE'] }, { $ifNull: ['$payout', 0] }, 0] } },
};

function totalsOut(r: Record<string, unknown> | undefined): Totals {
  const n = (k: string) => numOut(r?.[k]);
  return { clicks: n('clicks'), completes: n('completes'), terminates: n('terminates'), quotaFull: n('quotaFull'), quality: n('quality'), drops: n('drops'), started: n('started'), approved: n('approved'), rejected: n('rejected'), pending: n('pending'), revenue: Math.round(n('revenue') * 100) / 100, payout: Math.round(n('payout') * 100) / 100 };
}

const emptyTotals = (): Totals => totalsOut(undefined);

export function qualityOf(t: Totals) {
  const clean = t.clicks ? 1 - t.quality / t.clicks : null;
  const decided = t.approved + t.rejected;
  const acceptance = decided >= 10 ? t.approved / decided : null;
  const conversion = t.completes + t.terminates ? t.completes / (t.completes + t.terminates) : null;
  const score = t.clicks < MIN_CLICKS || clean === null ? null : Math.round(100 * (acceptance === null ? clean : 0.6 * clean + 0.4 * acceptance));
  const band = score === null ? null : score >= 90 ? 'Excellent' : score >= 75 ? 'Good' : score >= 60 ? 'Fair' : 'Needs attention';
  return { score, band, clean, acceptance, conversion, decided, minClicks: MIN_CLICKS };
}

type SecurityJson = Record<string, unknown> | null | undefined;
const isOn = (s: SecurityJson, k: string) => (s && typeof s[k] === 'boolean' ? (s[k] as boolean) : SECURITY_DEFAULT_ON.includes(k));

/** Security score over projects: running ones when there are any, otherwise all of them. */
export function securityOf(projects: { status: string; security: unknown }[]) {
  const running = projects.filter((p) => RUNNING.includes(p.status));
  const set = running.length ? running : projects;
  const checks = PROTECTIONS.map((key) => ({ key, on: set.filter((p) => isOn(p.security as SecurityJson, key)).length, of: set.length }));
  const score = set.length ? Math.round((100 * checks.reduce((a, c) => a + c.on, 0)) / (checks.length * set.length)) : null;
  return { score, projects: set.length, scope: running.length ? 'running' : 'all', checks };
}

const PROJECT_SELECT = {
    id: true, projectCode: true, name: true, status: true, category: true, security: true, fieldStartAt: true, fieldEndAt: true, createdAt: true, completedAt: true, closedAt: true, clientId: true,
    projectManager: { select: { id: true, name: true } }, salesPerson: { select: { id: true, name: true } },
    countries: { select: { id: true, countryCode: true, targetCompletes: true, completes: true, currency: true, status: true, cpi: true, loiMinutes: true, irPercent: true } },
    _count: { select: { tasks: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } } } },
} satisfies Prisma.ProjectSelect;

@Injectable()
export class StoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Outcome totals for sessions matching `match`, plus totals per `by` field when given. */
  async totals(org: string, match: Record<string, unknown>, by?: string) {
    const rows = await this.kept(`t|${org}|${by ?? ''}|${JSON.stringify(match)}`, () => {
      const base = { organizationId: org, isTest: false, ...match };
      return aggregate<Record<string, unknown>>(this.prisma.respondentSession, [{ $match: base }, { $group: { _id: by ? `$${by}` : null, ...groupStage } }]);
    });
    // One pass: the overall totals are the sum of the groups (every field of groupStage is a sum).
    const sum: Record<string, number> = {};
    for (const g of rows) for (const k of Object.keys(groupStage)) sum[k] = (sum[k] ?? 0) + numOut(g[k]);
    const per = new Map<string, Totals>(by ? rows.map((g) => [String(g._id), totalsOut(g)]) : []);
    return { all: totalsOut(rows.length ? sum : undefined), per };
  }

  /**
   * Session totals behind the dashboards, kept 30 s and then shown while read again in the background
   * for up to 2 minutes (speed work 2026-12-31: home 2.5 s, client 2.3 s with 420,000 sessions, each
   * reading every session). An approval, money or test change reads them again at once (report-epoch).
   */
  private readonly cache = new Map<string, { at: number; epoch: number; p: Promise<Record<string, unknown>[]> }>();
  private kept(key: string, read: () => Promise<Record<string, unknown>[]>): Promise<Record<string, unknown>[]> {
    if (!cachesOn()) return read();
    const hit = this.cache.get(key);
    const age = hit ? Date.now() - hit.at : Infinity;
    if (hit && hit.epoch === reportEpoch() && age < 120_000) {
      if (age >= 30_000 && !this.refreshing.has(key)) {
        this.refreshing.add(key);
        const epoch = reportEpoch();
        const p = read();
        p.then(() => this.cache.set(key, { at: Date.now(), epoch, p })).catch(() => undefined).finally(() => this.refreshing.delete(key));
      }
      return hit.p;
    }
    if (this.cache.size > 2000) this.cache.clear();
    const p = read();
    this.cache.set(key, { at: Date.now(), epoch: reportEpoch(), p });
    p.catch(() => {
      if (this.cache.get(key)?.p === p) this.cache.delete(key);
    });
    return p;
  }
  private readonly refreshing = new Set<string>();

  /** Clicks, completes and quality rejects per week for the last 12 weeks (weeks start on Monday, UTC). */
  async weekly(org: string, match: Record<string, unknown>) {
    const since = new Date(Date.now() - WEEKS * 7 * 86_400_000);
    const rows = (await this.kept(`w|${org}|${JSON.stringify(match)}`, () => aggregate(this.prisma.respondentSession, [
      { $match: { organizationId: org, isTest: false, ...match, startedAt: { $gte: mdate(since) } } },
      { $group: { _id: { $dateTrunc: { date: '$startedAt', unit: 'week', startOfWeek: 'monday' } }, clicks: { $sum: 1 }, completes: countIf({ $eq: ['$status', 'COMPLETE'] }), quality: countIf({ $in: ['$status', QUALITY] }) } },
    ]))) as { _id: unknown; clicks: unknown; completes: unknown; quality: unknown }[];
    const byWeek = new Map(rows.map((r) => [dateOut(r._id)!.toISOString().slice(0, 10), r]));
    const start = new Date(since);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const out = [];
    for (let d = new Date(start); d.getTime() <= Date.now(); d = new Date(d.getTime() + 7 * 86_400_000)) {
      const key = d.toISOString().slice(0, 10);
      const r = byWeek.get(key);
      const clicks = numOut(r?.clicks), quality = numOut(r?.quality);
      out.push({ week: key, clicks, completes: numOut(r?.completes), quality, clean: clicks ? Math.round(1000 * (1 - quality / clicks)) / 10 : null });
    }
    return out.slice(-WEEKS);
  }

  /** Real milestones of these projects: created, status changes, cancelled, reconciled, invoices issued and paid. */
  async milestones(org: string, projectIds: string[], names: Map<string, { code: string; name: string }>, limit = 14) {
    if (!projectIds.length) return [];
    const [events, invoices] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where: { organizationId: org, entityType: 'Project', entityId: { in: projectIds }, action: { in: ['project.create', 'project.clone', 'project.update', 'project.cancel', 'project.reconcile', 'project.restore'] } },
        orderBy: { createdAt: 'desc' }, take: 400, select: { action: true, entityId: true, detail: true, createdAt: true },
      }),
      this.prisma.invoice.findMany({ where: { organizationId: org, projectId: { in: projectIds }, OR: [{ issuedAt: { not: null } }, { paidAt: { not: null } }] }, orderBy: { createdAt: 'desc' }, take: 40, select: { number: true, projectId: true, issuedAt: true, paidAt: true, total: true, currency: true } }),
    ]);
    const STATUS: Record<string, string> = { TEST: 'Moved to test', LIVE: 'Went live', HOLD: 'Put on hold', CLOSED: 'Fieldwork closed', INVOICED: 'Marked invoiced', DRAFT: 'Moved back to draft' };
    const out: { at: Date; kind: string; title: string; projectId: string; project: string }[] = [];
    for (const e of events) {
      const p = names.get(e.entityId);
      const label = p ? `${p.code} ${p.name}` : '';
      const status = (e.detail as { status?: string } | null)?.status;
      const kind = e.action === 'project.update' ? (status ? status.toLowerCase() : null) : e.action.split('.')[1]!;
      if (!kind) continue;
      const title = e.action === 'project.update' ? STATUS[status!] ?? `Status ${status}` : e.action === 'project.cancel' ? 'Project cancelled' : e.action === 'project.reconcile' ? 'Completes reconciled' : e.action === 'project.restore' ? 'Restored from the recycle bin' : 'Project created';
      out.push({ at: e.createdAt, kind, title, projectId: e.entityId, project: label });
    }
    for (const i of invoices) {
      const p = names.get(i.projectId);
      const label = p ? `${p.code} ${p.name}` : '';
      if (i.paidAt) out.push({ at: i.paidAt, kind: 'paid', title: `Invoice ${i.number} paid · ${i.currency} ${i.total.toFixed(2)}`, projectId: i.projectId, project: label });
      if (i.issuedAt) out.push({ at: i.issuedAt, kind: 'issued', title: `Invoice ${i.number} issued · ${i.currency} ${i.total.toFixed(2)}`, projectId: i.projectId, project: label });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  }


  private projectRow(p: Awaited<ReturnType<StoryService['loadProjects']>>[number], t: Totals | undefined) {
    const target = p.countries.reduce((a, c) => a + c.targetCompletes, 0);
    const done = p.countries.reduce((a, c) => a + c.completes, 0);
    const now = Date.now();
    const overdue = !!p.fieldEndAt && p.fieldEndAt.getTime() < now && RUNNING.includes(p.status) && done < target;
    return {
      id: p.id, code: p.projectCode, name: p.name, status: p.status, category: p.category,
      manager: p.projectManager, sales: p.salesPerson,
      fieldStartAt: p.fieldStartAt, fieldEndAt: p.fieldEndAt, createdAt: p.createdAt, closedAt: p.closedAt,
      target, completes: done, progress: target ? Math.min(1, done / target) : null, overdue,
      markets: p.countries.map((c) => c.countryCode), currency: p.countries[0]?.currency ?? null,
      openTasks: p._count.tasks,
      quality: qualityOf(t ?? emptyTotals()).score, clicks: t?.clicks ?? 0,
      security: securityOf([{ status: p.status, security: p.security }]).score,
    };
  }

  private loadProjects(where: Prisma.ProjectWhereInput) {
    return this.prisma.project.findMany({ where: { deletedAt: null, ...where }, orderBy: { createdAt: 'desc' }, select: PROJECT_SELECT });
  }

  private statusCounts(rows: { status: string }[]) {
    const c: Record<string, number> = { DRAFT: 0, TEST: 0, LIVE: 0, HOLD: 0, CLOSED: 0, INVOICED: 0 };
    for (const r of rows) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }

  async client(org: string, id: string) {
    const c = await this.prisma.client.findFirst({
      where: { id, organizationId: org },
      select: { id: true, name: true, code: true, status: true, category: true, website: true, billingAddress: true, taxId: true, createdAt: true, createdFrom: true, contacts: { orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, phone: true } }, ...LOGO_SELECT },
    });
    if (!c) throw new NotFoundException();
    const projects = await this.loadProjects({ organizationId: org, clientId: id });
    const ids = projects.map((p) => p.id);
    const [stats, trend, allocs, tickets, files, invoices] = await Promise.all([
      this.totals(org, { projectId: { $in: ids } }, 'projectId'),
      this.weekly(org, { projectId: { $in: ids } }),
      this.prisma.vendorAllocation.findMany({ where: { projectCountry: { projectId: { in: ids } } }, select: { id: true, completes: true, targetCompletes: true, vendor: { select: { id: true, name: true, code: true, status: true, ...LOGO_SELECT } }, projectCountry: { select: { projectId: true } } } }),
      this.prisma.ticket.findMany({ where: { organizationId: org, clientId: id, status: { not: 'CLOSED' } }, orderBy: { lastMessageAt: 'desc' }, take: 8, select: { id: true, number: true, subject: true, status: true, kind: true, lastMessageAt: true } }),
      this.prisma.sharedFile.findMany({ where: { organizationId: org, clientId: id }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, name: true, kind: true, size: true, createdAt: true } }),
      this.prisma.invoice.groupBy({ by: ['status', 'currency'], where: { organizationId: org, clientId: id }, _sum: { total: true }, _count: true }),
    ]);
    const [invoiceList, followUps] = await Promise.all([
      this.prisma.invoice.findMany({ where: { organizationId: org, clientId: id }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, number: true, status: true, currency: true, total: true, completes: true, issuedAt: true, dueAt: true, paidAt: true, createdAt: true, projectId: true } }),
      ids.length ? this.prisma.task.findMany({ where: { organizationId: org, projectId: { in: ids }, status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: [{ dueAt: 'asc' }], take: 10, select: { id: true, title: true, status: true, priority: true, dueAt: true, projectId: true, assignee: { select: { id: true, name: true } } } }) : Promise.resolve([]),
    ]);
    const vendorTotals = await this.totals(org, { vendorAllocationId: { $in: allocs.map((a) => a.id) } }, 'vendorAllocationId');
    const vendors = new Map<string, { id: string; name: string; code: string; status: string; logoUrl: string | null; projects: Set<string>; completes: number; t: Totals }>();
    for (const a of allocs) {
      const v = vendors.get(a.vendor.id) ?? { ...withLogoUrl('vendor', a.vendor), projects: new Set<string>(), completes: 0, t: emptyTotals() };
      v.projects.add(a.projectCountry.projectId);
      v.completes += a.completes;
      const t = vendorTotals.per.get(a.id);
      if (t) for (const k of Object.keys(v.t) as (keyof Totals)[]) v.t[k] += t[k];
      vendors.set(a.vendor.id, v);
    }
    const managers = new Map<string, { id: string; name: string; projects: number; role: string }>();
    for (const p of projects) {
      const m = managers.get(p.projectManager.id) ?? { ...p.projectManager, projects: 0, role: 'Project manager' };
      m.projects++;
      managers.set(m.id, m);
    }
    const names = new Map(projects.map((p) => [p.id, { code: p.projectCode, name: p.name }]));
    return {
      client: withLogoUrl('client', c),
      counts: this.statusCounts(projects),
      projects: projects.map((p) => this.projectRow(p, stats.per.get(p.id))),
      managers: [...managers.values()].sort((a, b) => b.projects - a.projects),
      vendors: [...vendors.values()].map(({ t, projects: ps, ...v }) => ({ ...v, projects: ps.size, clicks: t.clicks, quality: qualityOf(t).score })).sort((a, b) => b.completes - a.completes),
      totals: stats.all,
      quality: qualityOf(stats.all),
      security: securityOf(projects),
      trend,
      milestones: await this.milestones(org, ids, names),
      tickets,
      files,
      invoices: invoices.map((i) => ({ status: i.status, currency: i.currency, count: i._count, total: Math.round((i._sum.total ?? 0) * 100) / 100 })),
      invoiceList: invoiceList.map((i) => ({ ...i, total: Math.round(i.total * 100) / 100, project: names.get(i.projectId)?.code ?? null })),
      followUps: followUps.map((t) => ({ ...t, project: t.projectId ? names.get(t.projectId)?.code ?? null : null })),
    };
  }

  async vendor(org: string, id: string) {
    const v = await this.prisma.vendor.findFirst({
      where: { id, organizationId: org },
      select: { id: true, name: true, code: true, status: true, category: true, uidParam: true, portalHidePayout: true, website: true, contactName: true, contactEmail: true, contactPhone: true, payoutSharePercent: true, autoAssign: true, securityOverrides: true, createdAt: true, capacity: { select: { countryCode: true } }, ...LOGO_SELECT },
    });
    if (!v) throw new NotFoundException();
    const allocs = await this.prisma.vendorAllocation.findMany({
      where: { vendorId: id, projectCountry: { project: { organizationId: org, deletedAt: null } } },
      select: { id: true, status: true, cpi: true, targetCompletes: true, completes: true, createdAt: true, projectCountry: { select: { countryCode: true, currency: true, projectId: true } } },
    });
    const ids = [...new Set(allocs.map((a) => a.projectCountry.projectId))];
    const projects = await this.loadProjects({ organizationId: org, id: { in: ids } });
    const [stats, trend, tickets, files, bills, clients] = await Promise.all([
      this.totals(org, { vendorAllocationId: { $in: allocs.map((a) => a.id) } }, 'projectId'),
      this.weekly(org, { vendorAllocationId: { $in: allocs.map((a) => a.id) } }),
      this.prisma.ticket.findMany({ where: { organizationId: org, vendorId: id, status: { not: 'CLOSED' } }, orderBy: { lastMessageAt: 'desc' }, take: 8, select: { id: true, number: true, subject: true, status: true, kind: true, lastMessageAt: true } }),
      this.prisma.sharedFile.findMany({ where: { organizationId: org, vendorId: id }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, name: true, kind: true, size: true, createdAt: true } }),
      this.prisma.vendorBill.groupBy({ by: ['status', 'currency'], where: { organizationId: org, vendorId: id }, _sum: { total: true }, _count: true }),
      this.prisma.client.findMany({ where: { organizationId: org, id: { in: [...new Set(projects.map((p) => p.clientId))] } }, select: { id: true, name: true, code: true, ...LOGO_SELECT } }),
    ]);
    const [billList, portalUsers] = await Promise.all([
      this.prisma.vendorBill.findMany({ where: { organizationId: org, vendorId: id }, orderBy: { createdAt: 'desc' }, take: 60, select: { id: true, number: true, status: true, currency: true, total: true, completes: true, approvedAt: true, dueAt: true, paidAt: true, createdAt: true, paymentMode: true } }),
      this.prisma.user.count({ where: { organizationId: org, vendorId: id } }).catch(() => 0),
    ]);
    // Rate card: the payout per complete this vendor has been given, per market and currency.
    const rates = new Map<string, { countryCode: string; currency: string; min: number; max: number; sum: number; n: number; completes: number }>();
    for (const a of allocs) {
      const k = `${a.projectCountry.countryCode}|${a.projectCountry.currency}`;
      const r = rates.get(k) ?? { countryCode: a.projectCountry.countryCode, currency: a.projectCountry.currency, min: a.cpi, max: a.cpi, sum: 0, n: 0, completes: 0 };
      r.min = Math.min(r.min, a.cpi); r.max = Math.max(r.max, a.cpi); r.sum += a.cpi; r.n++; r.completes += a.completes;
      rates.set(k, r);
    }
    const perProject = new Map<string, { target: number; completes: number; links: number; active: number }>();
    for (const a of allocs) {
      const r = perProject.get(a.projectCountry.projectId) ?? { target: 0, completes: 0, links: 0, active: 0 };
      r.target += a.targetCompletes; r.completes += a.completes; r.links++; if (a.status === 'ACTIVE') r.active++;
      perProject.set(a.projectCountry.projectId, r);
    }
    const clientMap = new Map(clients.map((c) => [c.id, withLogoUrl('client', c)]));
    const byClient = new Map<string, number>();
    for (const p of projects) byClient.set(p.clientId, (byClient.get(p.clientId) ?? 0) + 1);
    const names = new Map(projects.map((p) => [p.id, { code: p.projectCode, name: p.name }]));
    const overrides = (v.securityOverrides ?? {}) as Record<string, unknown>;
    return {
      vendor: { ...withLogoUrl('vendor', v), markets: v.capacity.map((c) => c.countryCode).sort(), securityOverrides: Object.keys(overrides).length },
      counts: this.statusCounts(projects),
      assignments: { active: allocs.filter((a) => a.status === 'ACTIVE').length, paused: allocs.filter((a) => a.status === 'PAUSED').length, closed: allocs.filter((a) => a.status === 'CLOSED').length },
      projects: projects.map((p) => {
        const mine = perProject.get(p.id)!;
        const row = this.projectRow(p, stats.per.get(p.id));
        return { ...row, client: clientMap.get(p.clientId) ?? null, target: mine.target, completes: mine.completes, progress: mine.target ? Math.min(1, mine.completes / mine.target) : null, links: mine.links, activeLinks: mine.active };
      }),
      clients: [...byClient.entries()].map(([cid, n]) => ({ ...(clientMap.get(cid) ?? { id: cid, name: 'Client', code: '', logoUrl: null }), projects: n })).sort((a, b) => b.projects - a.projects),
      totals: stats.all,
      quality: qualityOf(stats.all),
      security: securityOf(projects),
      trend,
      milestones: await this.milestones(org, ids, names),
      tickets,
      files,
      bills: bills.map((b) => ({ status: b.status, currency: b.currency, count: b._count, total: Math.round((b._sum.total ?? 0) * 100) / 100 })),
      billList: billList.map((b) => ({ ...b, total: Math.round(b.total * 100) / 100 })),
      rateCard: [...rates.values()].map(({ sum, n, ...r }) => ({ ...r, avg: Math.round((sum / n) * 100) / 100, links: n })).sort((a, b) => b.completes - a.completes),
      portalUsers,
    };
  }

  async project(org: string, id: string) {
    const [p] = await this.loadProjects({ organizationId: org, id });
    if (!p) throw new NotFoundException();
    const [stats, trend, allocs, tasks, client, approvals, team] = await Promise.all([
      this.totals(org, { projectId: id }, 'vendorAllocationId'),
      this.weekly(org, { projectId: id }),
      this.prisma.vendorAllocation.findMany({ where: { projectCountry: { projectId: id } }, select: { id: true, status: true, targetCompletes: true, completes: true, projectCountry: { select: { countryCode: true } }, vendor: { select: { id: true, name: true, code: true, ...LOGO_SELECT } } } }),
      this.prisma.task.findMany({ where: { organizationId: org, projectId: id }, orderBy: [{ status: 'asc' }, { dueAt: 'asc' }], take: 60, select: { id: true, title: true, status: true, priority: true, dueAt: true, createdAt: true, completedAt: true, assignee: { select: { id: true, name: true } } } }),
      this.prisma.client.findFirst({ where: { id: p.clientId, organizationId: org }, select: { id: true, name: true, code: true, website: true, ...LOGO_SELECT } }),
      this.prisma.respondentSession.count({ where: { organizationId: org, projectId: id, isTest: false, status: 'COMPLETE', approval: 'PENDING' } }),
      this.prisma.projectComment.findMany({ where: { projectId: id }, select: { authorId: true }, distinct: ['authorId'], take: 20 }).catch(() => [] as { authorId: string }[]),
    ]);
    const vendors = new Map<string, { id: string; name: string; code: string; logoUrl: string | null; markets: string[]; target: number; completes: number; t: Totals; active: number }>();
    for (const a of allocs) {
      const v = vendors.get(a.vendor.id) ?? { ...withLogoUrl('vendor', a.vendor), markets: [], target: 0, completes: 0, t: emptyTotals(), active: 0 };
      v.markets.push(a.projectCountry.countryCode); v.target += a.targetCompletes; v.completes += a.completes; if (a.status === 'ACTIVE') v.active++;
      const t = stats.per.get(a.id);
      if (t) for (const k of Object.keys(v.t) as (keyof Totals)[]) v.t[k] += t[k];
      vendors.set(a.vendor.id, v);
    }
    // Money per currency: budget = client CPI × target per market; earned and vendor cost from the completes.
    const byCountry = await this.totals(org, { projectId: id }, 'projectCountryId');
    const money = new Map<string, { currency: string; budget: number; revenue: number; cost: number; vendorBudget: number }>();
    for (const c of p.countries) {
      const m = money.get(c.currency) ?? { currency: c.currency, budget: 0, revenue: 0, cost: 0, vendorBudget: 0 };
      m.budget += c.cpi * c.targetCompletes;
      const t = byCountry.per.get(c.id);
      if (t) { m.revenue += t.revenue; m.cost += t.payout; }
      money.set(c.currency, m);
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const memberIds = [...new Set([...team.map((t) => t.authorId), ...tasks.map((t) => t.assignee?.id).filter(Boolean) as string[]])].filter((x) => x !== p.projectManager.id && x !== p.salesPerson?.id);
    const members = memberIds.length ? await this.prisma.user.findMany({ where: { id: { in: memberIds }, organizationId: org }, select: { id: true, name: true, role: true } }) : [];
    const now = Date.now();
    const row = this.projectRow(p, stats.all);
    const security = securityOf([{ status: p.status, security: p.security }]);
    return {
      project: { ...row, client: client ? withLogoUrl('client', client) : null },
      totals: stats.all,
      quality: qualityOf(stats.all),
      security: { ...security, scope: 'project' },
      trend,
      markets: p.countries.map((c) => ({ countryCode: c.countryCode, status: c.status, target: c.targetCompletes, completes: c.completes, progress: c.targetCompletes ? Math.min(1, c.completes / c.targetCompletes) : null, loi: c.loiMinutes, ir: c.irPercent })),
      money: [...money.values()].map((m) => ({ currency: m.currency, budget: r2(m.budget), revenue: r2(m.revenue), cost: r2(m.cost), profit: r2(m.revenue - m.cost) })),
      vendors: [...vendors.values()].map(({ t, ...v }) => ({ ...v, clicks: t.clicks, quality: qualityOf(t).score, conversion: qualityOf(t).conversion })).sort((a, b) => b.completes - a.completes),
      tasks: {
        open: tasks.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length,
        done: tasks.filter((t) => t.status === 'DONE').length,
        overdue: tasks.filter((t) => (t.status === 'OPEN' || t.status === 'IN_PROGRESS') && t.dueAt && t.dueAt.getTime() < now).length,
        upcoming: tasks.filter((t) => (t.status === 'OPEN' || t.status === 'IN_PROGRESS')).slice(0, 6),
        all: tasks.filter((t) => t.status !== 'CANCELLED').slice(0, 24),
      },
      team: { manager: p.projectManager, sales: p.salesPerson, members },
      approvals,
      milestones: await this.milestones(org, [id], new Map([[id, { code: p.projectCode, name: p.name }]]), 20),
    };
  }

  async home(org: string) {
    const projects = await this.loadProjects({ organizationId: org });
    const [stats, trend, clients, vendors, approvals] = await Promise.all([
      this.totals(org, {}, 'projectId'),
      this.weekly(org, {}),
      this.prisma.client.findMany({ where: { organizationId: org }, select: { id: true, name: true, code: true, status: true, ...LOGO_SELECT } }),
      this.prisma.vendor.findMany({ where: { organizationId: org }, select: { id: true, name: true, code: true, status: true, ...LOGO_SELECT } }),
      this.prisma.respondentSession.count({ where: { organizationId: org, isTest: false, status: 'COMPLETE', approval: 'PENDING' } }),
    ]);
    const vendorStats = await this.totals(org, {}, 'vendorAllocationId');
    const allocs = await this.prisma.vendorAllocation.findMany({ where: { vendor: { organizationId: org } }, select: { id: true, vendorId: true } });
    const perVendor = new Map<string, Totals>();
    for (const a of allocs) {
      const t = vendorStats.per.get(a.id);
      if (!t) continue;
      const acc = perVendor.get(a.vendorId) ?? emptyTotals();
      for (const k of Object.keys(acc) as (keyof Totals)[]) acc[k] += t[k];
      perVendor.set(a.vendorId, acc);
    }
    const perClient = new Map<string, { t: Totals; projects: number; live: number }>();
    for (const p of projects) {
      const acc = perClient.get(p.clientId) ?? { t: emptyTotals(), projects: 0, live: 0 };
      acc.projects++; if (p.status === 'LIVE') acc.live++;
      const t = stats.per.get(p.id);
      if (t) for (const k of Object.keys(acc.t) as (keyof Totals)[]) acc.t[k] += t[k];
      perClient.set(p.clientId, acc);
    }
    const now = Date.now();
    const rows = projects.map((p) => this.projectRow(p, stats.per.get(p.id)));
    const names = new Map(projects.map((p) => [p.id, { code: p.projectCode, name: p.name }]));
    return {
      counts: { ...this.statusCounts(projects), total: projects.length, clients: clients.length, activeClients: clients.filter((c) => c.status === 'ACTIVE').length, vendors: vendors.length, activeVendors: vendors.filter((v) => v.status === 'ACTIVE').length },
      totals: stats.all,
      quality: qualityOf(stats.all),
      security: securityOf(projects),
      trend,
      approvals,
      projects: rows.filter((r) => RUNNING.includes(r.status)).sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0)).slice(0, 8),
      deadlines: rows.filter((r) => r.fieldEndAt && RUNNING.includes(r.status) && r.fieldEndAt.getTime() > now - 7 * 86_400_000).sort((a, b) => a.fieldEndAt!.getTime() - b.fieldEndAt!.getTime()).slice(0, 6),
      clients: clients.map((c) => {
        const s = perClient.get(c.id);
        return { ...withLogoUrl('client', c), projects: s?.projects ?? 0, live: s?.live ?? 0, completes: s?.t.completes ?? 0, quality: s ? qualityOf(s.t).score : null };
      }).filter((c) => c.projects).sort((a, b) => b.completes - a.completes).slice(0, 6),
      vendors: vendors.map((v) => {
        const t = perVendor.get(v.id);
        return { ...withLogoUrl('vendor', v), clicks: t?.clicks ?? 0, completes: t?.completes ?? 0, quality: t ? qualityOf(t).score : null, conversion: t ? qualityOf(t).conversion : null };
      }).filter((v) => v.clicks).sort((a, b) => b.completes - a.completes).slice(0, 6),
      milestones: await this.milestones(org, projects.map((p) => p.id), names, 8),
    };
  }
}

@Controller('story')
export class StoryController {
  constructor(private readonly story: StoryService) {}

  @Get('home') home(@CurrentUser() u: AuthUser) { return this.story.home(u.organizationId); }
  @Get('clients/:id') client(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.story.client(u.organizationId, id); }
  @Get('vendors/:id') vendor(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.story.vendor(u.organizationId, id); }
  @Get('projects/:id') project(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.story.project(u.organizationId, id); }
}

@Module({ controllers: [StoryController], providers: [StoryService] })
export class StoryModule {}
