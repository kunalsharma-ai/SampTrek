/**
 * Marketplace quotes and launches (docs/MARKETPLACE.md "Approval and launch").
 *
 * Submit: the saved draft is priced on the active rate card and frozen as a MarketplaceQuote (the approval snapshot).
 * It is approved at once unless an own price is below the minimum or the rate card asks an Admin to approve
 * exact-number quotas; then it waits for an Admin of the organisation, who is emailed. A later rate card or a change to
 * the draft never changes a submitted quote: submit again for new numbers (the older open quote is superseded).
 *
 * Launch: only an approved quote; full, soft or batch. A launch is the sample request Supply360 reads (public API,
 * scope marketplace:read). A project has at most one open launch, so a sample request is never sent twice.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { cleanNested, DraftBody, DraftNested, DraftPrice, DraftSelection, MarketplaceService, nestedCombos } from './marketplace.service';
import { MARKETPLACE_AUDIENCES, MarketplaceAudience } from './pricing-engine';
import { RateCardData } from './rate-card-import';
import { switches } from '../switches/switches';

const json = (v: unknown) => v as Prisma.InputJsonValue;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
type LaunchType = 'full' | 'soft' | 'batch';
export interface AutoRelease { mode: 'manual' | 'interval' | 'percent'; minutes?: number; pct?: number }
interface SnapMarket { countryId: string; countryCode: string; completes: number; loi: number; ir: number; recommendedCpi: number; minimumCpi: number; cpi: number; belowMinimum: boolean; feasible: number; status: string; fieldDays: number | null; cells: unknown[]; error?: string | null }
interface Wave { wave: number; completes: Record<string, number>; releasedAt: string; releasedById: string }

@Injectable()
export class MarketplaceQuotesService {
  private readonly log = new Logger('Marketplace');
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly mail: MailService, private readonly marketplace: MarketplaceService) {}

  private async project(u: AuthUser, id: string) {
    const p = await this.prisma.project.findFirst({ where: { id, organizationId: u.organizationId }, select: { id: true, name: true, projectCode: true, marketplaceDraft: true } });
    if (!p) throw new NotFoundException('Project not found');
    return p;
  }

  private async quoteRow(u: AuthUser, projectId: string, quoteId: string) {
    const q = await this.prisma.marketplaceQuote.findFirst({ where: { id: quoteId, projectId, organizationId: u.organizationId }, include: { launches: { orderBy: { createdAt: 'asc' } } } });
    if (!q) throw new NotFoundException('Quote not found');
    return q;
  }

  async list(u: AuthUser, projectId: string) {
    await this.project(u, projectId);
    const rows = await this.prisma.marketplaceQuote.findMany({ where: { projectId, organizationId: u.organizationId }, orderBy: { number: 'desc' }, include: { launches: { orderBy: { createdAt: 'asc' } } } });
    const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.decidedById, ...r.launches.map((l) => l.createdById)]).filter(Boolean) as string[])];
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const progress = await this.prisma.projectCountry.findMany({ where: { projectId }, select: { id: true, completes: true } });
    const done = new Map(progress.map((c) => [c.id, c.completes]));
    return {
      canApprove: u.role === 'ADMIN',
      quotes: rows.map((r) => ({
        ...r,
        requestedBy: names.get(r.requestedById) ?? null, decidedBy: r.decidedById ? names.get(r.decidedById) ?? null : null,
        launches: r.launches.map((l) => ({ ...l, createdBy: names.get(l.createdById) ?? null, completes: Object.fromEntries((r.markets as unknown as SnapMarket[]).map((m) => [m.countryId, done.get(m.countryId) ?? 0])) })),
      })),
    };
  }

  /** Prices the saved draft and freezes it. */
  async submit(u: AuthUser, projectId: string, note?: string) {
    const p = await this.project(u, projectId);
    const d = p.marketplaceDraft;
    if (!d) throw new BadRequestException('Build the audience first: nothing is saved on the Marketplace tab yet.');
    const body: DraftBody = { audience: d.audience as MarketplaceAudience, selections: d.selections as unknown as DraftSelection[], excludedCountryIds: d.excludedCountryIds, price: (d.price as unknown as DraftPrice | null) ?? { mode: 'auto', cpi: {} } };
    body.nested = cleanNested(body.selections, d.nested as unknown as DraftNested | null);
    const q = await this.marketplace.quote(u, projectId, body);
    const priced = q.markets.filter((m) => !m.error);
    if (!priced.length) throw new BadRequestException(q.markets[0]?.error ?? 'Include at least one market.');
    if (q.markets.some((m) => m.error)) throw new BadRequestException(`${q.markets.filter((m) => m.error).map((m) => `${m.countryCode}: ${m.error}`).join(' · ')}`);
    for (const s of body.selections.filter((x) => x.mode === 'hard')) {
      const sum = s.chosen.reduce((a, v) => a + (+(s.targets?.[v] ?? 0)), 0);
      if (Math.round(sum) !== 100) throw new BadRequestException(`Exact-number quotas must add up to 100%. They add up to ${Math.round(sum)}%.`);
    }
    if (body.nested?.cells) {
      const sum = Object.values(body.nested.cells).reduce((a, v) => a + v, 0);
      if (Math.round(sum) !== 100) throw new BadRequestException(`Nested quotas must add up to 100%. They add up to ${Math.round(sum)}%.`);
    }
    if (q.totals.short.length) throw new BadRequestException({ code: 'NOT_FEASIBLE', message: 'Some markets may not have enough people. Widen the audience or lower the completes first.' });
    const needsApproval = q.approval.needed;
    const last = await this.prisma.marketplaceQuote.findFirst({ where: { projectId }, orderBy: { number: 'desc' }, select: { number: true } });
    const markets: SnapMarket[] = priced.map((m) => ({
      countryId: m.id, countryCode: m.countryCode, completes: m.completes, loi: m.loi, ir: m.ir, recommendedCpi: m.recommendedCpi!, minimumCpi: m.minimumCpi!, cpi: m.cpi!, belowMinimum: !!m.belowMinimum,
      feasible: m.feasible!, status: m.status!, fieldDays: m.fieldDays ?? null, cells: m.cells ?? [],
    }));
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.marketplaceQuote.updateMany({ where: { projectId, status: { in: ['PENDING_APPROVAL', 'APPROVED'] } }, data: { status: 'SUPERSEDED' } });
      return tx.marketplaceQuote.create({
        data: {
          organizationId: u.organizationId, projectId, number: (last?.number ?? 0) + 1, status: needsApproval ? 'PENDING_APPROVAL' : 'APPROVED',
          rateCardId: q.rateCardId, rateCardVersion: q.rateCardVersion, rateCardDataVersion: q.rateCardDataVersion, currency: q.currency,
          audience: body.audience, selections: json(body.selections), nested: body.nested ? json(body.nested) : undefined, priceMode: q.priceMode, markets: json(markets),
          totals: json({ completes: q.totals.completes, total: q.totals.total, averageCpi: q.totals.averageCpi, recommendedTotal: q.totals.recommendedTotal, feasible: q.totals.feasible, fieldDays: q.totals.fieldDays, approvalReasons: q.approval.reasons }),
          needsApproval, requestedById: u.id, requestNote: note ?? null,
          ...(needsApproval ? {} : { decidedAt: new Date() }),
        },
      });
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: needsApproval ? 'marketplace.quote_submitted' : 'marketplace.quote_approved', entityType: 'Project', entityId: projectId, detail: { quote: row.number, total: q.totals.total, rateCardVersion: q.rateCardVersion, reasons: q.approval.reasons } });
    if (needsApproval) await this.askAdmins(u, p, row.number, q.totals.total, q.currency, q.approval.reasons, note);
    return row;
  }

  private async askAdmins(u: AuthUser, p: { id: string; name: string; projectCode: string }, number: number, total: number, currency: string, reasons: string[], note?: string) {
    const admins = await this.prisma.user.findMany({ where: { organizationId: u.organizationId, role: 'ADMIN', active: true, id: { not: u.id } }, select: { email: true } });
    if (!admins.length) return;
    const web = (process.env.WEB_URL ?? process.env.APP_URL ?? '').replace(/\/$/, '');
    const link = web ? `${web}/projects/${p.id}?tab=marketplace` : null;
    const lines = [`${u.name} asks you to approve Marketplace quote ${number} on ${p.projectCode} ${p.name}: ${total.toFixed(2)} ${currency}.`, ...reasons, ...(note ? [`Note: ${note}`] : []), link ? `Open: ${link}` : 'Open the project → Marketplace tab.'];
    await this.mail.send({ organizationId: u.organizationId, to: admins.map((a) => a.email), subject: `Approve Marketplace price: ${p.projectCode}`, text: lines.join('\n'), html: lines.map((l) => `<p>${esc(l)}</p>`).join('') })
      .catch((e) => this.log.warn(`Approval email not sent: ${e instanceof Error ? e.message : e}`));
  }

  async decide(u: AuthUser, projectId: string, quoteId: string, approve: boolean, note?: string) {
    if (u.role !== 'ADMIN') throw new ForbiddenException('Only an Admin can approve or reject a Marketplace price.');
    const q = await this.quoteRow(u, projectId, quoteId);
    if (q.status !== 'PENDING_APPROVAL') throw new ConflictException({ code: 'QUOTE_NOT_PENDING', message: 'This quote is not waiting for approval.' });
    const row = await this.prisma.marketplaceQuote.update({ where: { id: q.id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: u.id, decidedAt: new Date(), decisionNote: note ?? null } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: approve ? 'marketplace.quote_approved' : 'marketplace.quote_rejected', entityType: 'Project', entityId: projectId, detail: { quote: q.number, note: note ?? null } });
    return row;
  }

  /** Completes per market for one wave of a launch (the default split). */
  private wave(type: LaunchType, markets: SnapMarket[], wave: number, opts: { softPct: number; batches: number }, rc: RateCardData['settings']['launch'], released: Record<string, number>) {
    const out: Record<string, number> = {};
    for (const m of markets) {
      const left = m.completes - (released[m.countryId] ?? 0);
      let n = left;
      if (type === 'soft' && wave === 1) n = Math.min(m.completes, Math.max(rc.softMin, Math.min(rc.softMax, Math.ceil((m.completes * opts.softPct) / 100))));
      if (type === 'batch' && wave < opts.batches) n = Math.min(left, Math.max(rc.minBatch, Math.ceil(m.completes / opts.batches)));
      out[m.countryId] = Math.max(0, n);
    }
    return out;
  }

  /** Every wave of a launch, fixed up front: the default split, or the batch sizes the user typed (checked). */
  private plan(type: LaunchType, markets: SnapMarket[], opts: { softPct: number; batches: number }, rc: RateCardData['settings']['launch'], custom?: Record<string, number>[]): Record<string, number>[] {
    if (type === 'batch' && custom) {
      if (custom.length < 2 || custom.length > rc.maxBatches) throw new BadRequestException(`Choose 2 to ${rc.maxBatches} batches.`);
      for (const m of markets) {
        const sizes = custom.map((b) => b[m.countryId] ?? 0);
        if (sizes.some((n) => !Number.isInteger(n) || n < 0)) throw new BadRequestException(`Batch sizes for ${m.countryCode} must be whole numbers.`);
        const sum = sizes.reduce((a, n) => a + n, 0);
        if (sum !== m.completes) throw new BadRequestException({ code: 'BATCH_SIZES', message: `Batches for ${m.countryCode} add up to ${sum}, not ${m.completes}.` });
        let left = m.completes;
        for (const n of sizes) { if (n > 0 && n < rc.minBatch && n !== left) throw new BadRequestException({ code: 'BATCH_TOO_SMALL', message: `A batch in ${m.countryCode} is smaller than ${rc.minBatch} (rate card minimum).` }); left -= n; }
      }
      if (custom.some((b) => markets.every((m) => !(b[m.countryId] ?? 0)))) throw new BadRequestException('Every batch needs at least one complete.');
      return custom.map((b) => Object.fromEntries(markets.map((m) => [m.countryId, b[m.countryId] ?? 0])));
    }
    const waves = type === 'full' ? 1 : type === 'soft' ? 2 : opts.batches;
    const out: Record<string, number>[] = [];
    const released: Record<string, number> = {};
    for (let w = 1; w <= waves; w++) {
      const n = this.wave(type, markets, w, opts, rc, released);
      for (const [k, v] of Object.entries(n)) released[k] = (released[k] ?? 0) + v;
      out.push(n);
    }
    return out;
  }

  private async launchSettings(rateCardId: string) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id: rateCardId }, select: { data: true } });
    return (v?.data as unknown as RateCardData).settings.launch;
  }

  async launch(u: AuthUser, projectId: string, quoteId: string, b: { type: LaunchType; softPct?: number; batches?: number; plan?: Record<string, number>[]; autoRelease?: AutoRelease }) {
    const p = await this.project(u, projectId);
    const q = await this.quoteRow(u, projectId, quoteId);
    if (q.status !== 'APPROVED') throw new ConflictException({ code: 'QUOTE_NOT_APPROVED', message: q.status === 'PENDING_APPROVAL' ? 'This price is waiting for an Admin’s approval.' : 'Only an approved quote can be launched.' });
    const open = await this.prisma.marketplaceLaunch.findFirst({ where: { projectId, status: 'OPEN' } });
    if (open) throw new ConflictException({ code: 'LAUNCH_OPEN', message: `Sample request ${open.code} is already open for this project.` });
    const rc = await this.launchSettings(q.rateCardId);
    if (b.type === 'full' && rc.requireSoftFirst) throw new BadRequestException('The rate card asks for a soft launch first.');
    const softPct = Math.min(100, Math.max(1, Math.round(b.softPct ?? rc.softDefaultPct)));
    const auto = b.autoRelease && b.autoRelease.mode !== 'manual' && b.type !== 'full' ? b.autoRelease : null;
    if (auto && b.type === 'soft' && rc.softNeedsApproval) throw new BadRequestException('Your rate card asks an Admin to release the rest after a soft launch, so it cannot go by itself.');
    if (auto?.mode === 'interval' && !(auto.minutes && auto.minutes >= 5)) throw new BadRequestException('Choose at least 5 minutes between batches.');
    if (auto?.mode === 'percent' && !(auto.pct && auto.pct >= 1 && auto.pct <= 100)) throw new BadRequestException('Choose 1 to 100% of the last batch.');
    const batches = b.type === 'batch' && b.plan ? b.plan.length : Math.min(rc.maxBatches, Math.max(2, Math.round(b.batches ?? 3)));
    const markets = q.markets as unknown as SnapMarket[];
    const plan = this.plan(b.type, markets, { softPct, batches }, rc, b.type === 'batch' ? b.plan : undefined);
    const first = plan[0]!;
    const count = await this.prisma.marketplaceLaunch.count({ where: { projectId } });
    const code = `SR-${p.projectCode}-${String(count + 1).padStart(2, '0')}`;
    const row = await this.prisma.$transaction(async (tx) => {
      const l = await tx.marketplaceLaunch.create({
        data: {
          organizationId: u.organizationId, projectId, quoteId: q.id, code, type: b.type, softPct: b.type === 'soft' ? softPct : null, batches: b.type === 'batch' ? batches : null,
          released: 1, status: 'OPEN', waves: json([{ wave: 1, completes: first, releasedAt: new Date().toISOString(), releasedById: u.id }]), plan: json(plan.map((completes) => ({ completes }))), autoRelease: auto ? json(auto) : undefined, createdById: u.id,
        },
      });
      await tx.marketplaceQuote.update({ where: { id: q.id }, data: { status: 'LAUNCHED' } });
      return l;
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.launched', entityType: 'Project', entityId: projectId, detail: { code, type: b.type, quote: q.number, softPct: row.softPct, batches: row.batches } });
    return row;
  }

  /** The next wave: the rest after a soft launch (an Admin, when the rate card says so), or the next batch. */
  async release(u: AuthUser, projectId: string, launchId: string) {
    const l = await this.prisma.marketplaceLaunch.findFirst({ where: { id: launchId, projectId, organizationId: u.organizationId }, include: { quote: true } });
    if (!l) throw new NotFoundException('Launch not found');
    if (l.status !== 'OPEN') throw new ConflictException('This sample request is closed.');
    const rc = await this.launchSettings(l.quote.rateCardId);
    if (l.type === 'soft' && rc.softNeedsApproval && u.role !== 'ADMIN') throw new ForbiddenException('An Admin releases the rest after a soft launch (rate card setting).');
    const row = await this.releaseNext(l, rc, u.id);
    if (!row) throw new ConflictException('Everything is already released.');
    return row;
  }

  /** Releases the next planned wave; null when nothing is left or someone else just released it. */
  private async releaseNext(l: Prisma.MarketplaceLaunchGetPayload<{ include: { quote: true } }>, rc: RateCardData['settings']['launch'], actorId: string | null) {
    const last = l.type === 'full' ? 1 : l.type === 'soft' ? 2 : l.batches!;
    if (l.released >= last) return null;
    const waves = l.waves as unknown as Wave[];
    const released: Record<string, number> = {};
    for (const w of waves) for (const [k, v] of Object.entries(w.completes)) released[k] = (released[k] ?? 0) + v;
    const planned = (l.plan as { completes: Record<string, number> }[] | null)?.[l.released]?.completes;
    const next = planned ?? this.wave(l.type as LaunchType, l.quote.markets as unknown as SnapMarket[], l.released + 1, { softPct: l.softPct ?? 10, batches: l.batches ?? 2 }, rc, released);
    const claimed = await this.prisma.marketplaceLaunch.updateMany({
      where: { id: l.id, status: 'OPEN', released: l.released },
      data: { released: l.released + 1, waves: json([...waves, { wave: l.released + 1, completes: next, releasedAt: new Date().toISOString(), releasedById: actorId ?? 'automatic' }]) },
    });
    if (!claimed.count) return null;
    await this.audit.record({ organizationId: l.organizationId, actorId, action: 'marketplace.released', entityType: 'Project', entityId: l.projectId, detail: { code: l.code, wave: l.released + 1, automatic: !actorId } });
    return this.prisma.marketplaceLaunch.findUniqueOrThrow({ where: { id: l.id } });
  }

  /** Every minute: releases the next wave of launches whose rule says it is time (interval, or % of the last wave complete). */
  @Interval(60_000)
  async tick() {
    if (switches.closed) return;
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.releaseDue();
    } catch (e) {
      this.log.error(`Automatic batch release failed: ${(e as Error).message}`);
    } finally {
      this.ticking = false;
    }
  }
  private ticking = false;

  async releaseDue(now = new Date()): Promise<string[]> {
    const open = await this.prisma.marketplaceLaunch.findMany({ where: { status: 'OPEN' }, include: { quote: true }, take: 500 });
    const out: string[] = [];
    for (const l of open) {
      const rule = l.autoRelease as AutoRelease | null;
      if (!rule || rule.mode === 'manual') continue;
      const waves = l.waves as unknown as Wave[];
      const lastWave = waves[waves.length - 1];
      if (!lastWave) continue;
      let due = false;
      if (rule.mode === 'interval') due = now.getTime() - Date.parse(lastWave.releasedAt) >= (rule.minutes ?? 60) * 60_000;
      if (rule.mode === 'percent') {
        const before: Record<string, number> = {};
        for (const w of waves.slice(0, -1)) for (const [k, v] of Object.entries(w.completes)) before[k] = (before[k] ?? 0) + v;
        const ids = Object.keys(lastWave.completes).filter((k) => lastWave.completes[k]! > 0);
        const done = new Map((await this.prisma.projectCountry.findMany({ where: { id: { in: ids } }, select: { id: true, completes: true } })).map((c) => [c.id, c.completes]));
        due = ids.length > 0 && ids.every((k) => (done.get(k) ?? 0) - (before[k] ?? 0) >= Math.ceil((lastWave.completes[k]! * (rule.pct ?? 100)) / 100));
      }
      if (!due) continue;
      const rc = await this.launchSettings(l.quote.rateCardId);
      if (l.type === 'soft' && rc.softNeedsApproval) continue;
      if (await this.releaseNext(l, rc, null)) out.push(l.code);
    }
    return out;
  }

  async cancel(u: AuthUser, projectId: string, launchId: string) {
    const l = await this.prisma.marketplaceLaunch.findFirst({ where: { id: launchId, projectId, organizationId: u.organizationId } });
    if (!l) throw new NotFoundException('Launch not found');
    if (l.status !== 'OPEN') throw new ConflictException('This sample request is already closed.');
    const row = await this.prisma.marketplaceLaunch.update({ where: { id: l.id }, data: { status: 'CANCELLED', cancelledById: u.id, cancelledAt: new Date() } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.launch_cancelled', entityType: 'Project', entityId: projectId, detail: { code: l.code } });
    return row;
  }

  // ─── For Supply360 (public API) ───

  /**
   * Exact quotas of the project's open Marketplace launch as quota cells per market (`GET /projects/:ref/quotas`):
   * one cell per chosen answer, its target that share of the market's completes. Conditions carry the panel key and
   * saved value, so Supply360 gives each cell its own MADP filter.
   */
  async quotaCells(organizationId: string, projectId: string) {
    type Cell = { id: string; group: string; name: string; conditions: unknown; target: number; completes: number; isOpen: boolean };
    const out = new Map<string, Cell[]>();
    const l = await this.prisma.marketplaceLaunch.findFirst({ where: { organizationId, projectId, status: 'OPEN' }, include: { quote: true } });
    if (!l) return out;
    const sels = (l.quote.selections as unknown as DraftSelection[]).filter((x) => x.mode === 'hard' && x.targets && x.chosen.length);
    if (!sels.length) return out;
    const names = await this.marketplace.names(organizationId, l.quote.audience as MarketplaceAudience, sels);
    const cellId = (key: string, value: string) => `mk-${createHash('sha1').update(`${key}\u0000${value}`).digest('hex').slice(0, 20)}`;
    // Largest remainder, so the cells add up to the market.
    const split = (total: number, shares: number[]) => {
      const sum = shares.reduce((a, b) => a + b, 0) || 1;
      const raw = shares.map((x) => (total * x) / sum);
      const base = raw.map(Math.floor);
      let left = total - base.reduce((a, b) => a + b, 0);
      raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left-- > 0) base[i]!++; });
      return base;
    };
    // Nested quotas: one cell per combination, with every attribute of it as a condition.
    const nested = cleanNested(sels, l.quote.nested as unknown as DraftNested | null);
    const combos = nested ? nestedCombos(sels, nested.keys) : [];
    const parts = (combo: string) => combo.split('|').map((x) => { const i = x.indexOf(':'); return { key: x.slice(0, i), value: x.slice(i + 1) }; });
    const comboShare = (combo: string) => nested!.cells
      ? nested!.cells[combo] ?? 0
      : parts(combo).reduce((a, { key, value }) => { const s = sels.find((x) => x.key === key)!; const t = s.chosen.reduce((y, v) => y + (s.targets![v] ?? 0), 0) || 1; return a * ((s.targets![value] ?? 0) / t); }, 1);
    for (const m of l.quote.markets as unknown as SnapMarket[]) {
      const cells: Cell[] = [];
      if (nested) {
        const base = split(m.completes, combos.map(comboShare));
        combos.forEach((combo, i) => {
          const ps = parts(combo);
          cells.push({
            id: cellId(nested.keys.join('+'), combo), group: nested.keys.map((k) => names[k] ?? k).join(' × '), name: ps.map((x) => x.value).join(' · '),
            conditions: ps.map(({ key, value }) => ({ source: 'marketplace', sampleRequest: l.code, panel: sels.find((x) => x.key === key)!.panel, key, values: [value] })),
            target: base[i]!, completes: 0, isOpen: true,
          });
        });
      }
      for (const s of sels.filter((x) => !nested?.keys.includes(x.key))) {
        const base = split(m.completes, s.chosen.map((v) => s.targets![v] ?? 0));
        s.chosen.forEach((v, i) => cells.push({
          id: cellId(s.key, v), group: names[s.key] ?? s.key, name: v,
          conditions: [{ source: 'marketplace', sampleRequest: l.code, panel: s.panel, key: s.key, values: [v] }],
          target: base[i]!, completes: 0, isOpen: true,
        }));
      }
      out.set(m.countryId, cells);
    }
    return out;
  }

  /** Sample requests for an organisation, newest change first; what Supply360 needs to find and invite the audience. */
  async sampleRequests(organizationId: string, q: { updatedSince?: Date; status?: string; limit: number; cursor?: string }) {
    const rows = await this.prisma.marketplaceLaunch.findMany({
      where: { organizationId, ...(q.status ? { status: q.status } : {}), ...(q.updatedSince ? { updatedAt: { gte: q.updatedSince } } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      include: { quote: true },
    });
    const more = rows.length > q.limit;
    const page = more ? rows.slice(0, q.limit) : rows;
    return { data: await Promise.all(page.map((l) => this.publicShape(l))), nextCursor: more ? page[page.length - 1]!.id : null };
  }

  async sampleRequest(organizationId: string, code: string) {
    const l = await this.prisma.marketplaceLaunch.findFirst({ where: { organizationId, code }, include: { quote: true } });
    if (!l) throw new NotFoundException('Sample request not found');
    return this.publicShape(l);
  }

  private async publicShape(l: Prisma.MarketplaceLaunchGetPayload<{ include: { quote: true } }>) {
    const q = l.quote;
    const project = await this.prisma.project.findUnique({ where: { id: l.projectId }, select: { id: true, projectCode: true, name: true, vendorTitle: true, countries: { select: { id: true, language: true, targetGroup: true } } } });
    const markets = q.markets as unknown as SnapMarket[];
    const waves = l.waves as unknown as Wave[];
    const released: Record<string, number> = {};
    for (const w of waves) for (const [k, v] of Object.entries(w.completes)) released[k] = (released[k] ?? 0) + v;
    const sels = q.selections as unknown as DraftSelection[];
    const planned = (l.plan as { completes: Record<string, number> }[] | null) ?? waves.map((w) => ({ completes: w.completes }));
    const code = (countryId: string) => markets.find((m) => m.countryId === countryId)?.countryCode ?? countryId;
    const names = await this.marketplace.names(l.organizationId, q.audience as MarketplaceAudience, sels);
    const aud = MARKETPLACE_AUDIENCES[q.audience as MarketplaceAudience];
    return {
      code: l.code, status: l.status, type: l.type, softPct: l.softPct, batches: l.batches, released: l.released, waves,
      // Every wave with its size per market, as the user planned it; Supply360 shows the same batches.
      plan: planned.map((p, i) => ({ wave: i + 1, released: i < l.released, releasedAt: waves[i]?.releasedAt ?? null, markets: Object.entries(p.completes).map(([id, n]) => ({ countryCode: code(id), completes: n })) })),
      createdAt: l.createdAt, updatedAt: l.updatedAt,
      project: project ? { id: project.id, projectCode: project.projectCode, title: project.vendorTitle ?? `Survey ${project.projectCode}` } : null,
      // The segment and panel attribute keys exactly as the panels store them; Supply360 matches them to MADP.
      audience: { key: q.audience, segment: aud?.segment ?? q.audience, name: aud?.name ?? q.audience },
      attributes: sels.filter((s) => s.chosen.length).map((s) => ({ panel: s.panel, key: s.key, name: names[s.key] ?? s.key, values: s.chosen, quota: s.mode ?? 'target', targets: s.targets ?? null, min: s.min ?? null, max: s.max ?? null })),
      // Nested quotas: the combined attributes and each combination's share (%) of every market's completes.
      nested: (() => {
        const n = cleanNested(sels, q.nested as unknown as DraftNested | null);
        if (!n) return null;
        const combos = nestedCombos(sels, n.keys);
        const share = (c: string) => n.cells ? n.cells[c] ?? 0 : c.split('|').reduce((a, x) => { const i = x.indexOf(':'); const s = sels.find((y) => y.key === x.slice(0, i))!; const t = s.chosen.reduce((y, v) => y + (s.targets?.[v] ?? 0), 0) || 1; return a * (((s.targets?.[x.slice(i + 1)] ?? 0) / t) * 100) / 100; }, 1) * 100;
        return { keys: n.keys, cells: combos.map((c) => ({ values: Object.fromEntries(c.split('|').map((x) => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; })), pct: Math.round(share(c) * 100) / 100 })) };
      })(),
      markets: markets.map((m) => {
        const c = project?.countries.find((x) => x.id === m.countryId);
        return { countryCode: m.countryCode, language: c?.language ?? null, targetGroup: c?.targetGroup ?? null, completes: m.completes, released: released[m.countryId] ?? 0, loi: m.loi, ir: m.ir, cpi: m.cpi, currency: q.currency };
      }),
      quote: { number: q.number, rateCardVersion: q.rateCardVersion, total: (q.totals as { total?: number }).total ?? null },
    };
  }
}
