/**
 * The Marketplace tab of a project (docs/MARKETPLACE.md): pick an audience, add targeting from the panel catalogue,
 * see SampTrek's estimated CPI and feasibility for each of the project's own markets.
 *
 * - The project record is the one source of project information: countries, completes, LOI and IR are read from
 *   ProjectCountry and never copied. The draft keeps only the audience, the targeting and which markets are left out.
 * - Users see each attribute's short name and its answers. The original question is never returned (Super Admin only).
 * - Attributes that are switched off, can never be filters (contact details, typed text) or are sensitive without the
 *   "Marketplace: sensitive attributes" permission are not listed and are refused in a quote.
 * - Every number is the model's estimate (pricing-engine.ts). SampTrek takes no live counts from anyone.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { EntitlementsService, userFeatures } from '../super-admin/entitlements';
import { AudienceModelService } from './audience-model.service';
import { Panel, PRESENTATION_CATEGORIES } from './catalogue-rules';
import { settingErrors } from './catalogue.service';
import { EngineError, EngineResult, EngineSelection, estimate, MARKETPLACE_AUDIENCES, MarketplaceAudience } from './pricing-engine';
import { RateCardService } from './rate-card.service';

/** mode: target = any mix; soft = at least / at most (min, max); hard = exact numbers (targets). All in % of completes. */
export interface DraftSelection { panel: Panel; key: string; chosen: string[]; mode?: 'target' | 'soft' | 'hard'; targets?: Record<string, number>; min?: Record<string, number>; max?: Record<string, number> }
export interface DraftPrice { mode: 'auto' | 'manual'; cpi: Record<string, number> }
/** Nested quotas: 2-3 exact-number attributes combined; cells = own % per combination ("a:x|b:y", in keys order). */
export interface DraftNested { keys: string[]; cells?: Record<string, number> }
export interface DraftBody { audience: MarketplaceAudience; selections: DraftSelection[]; excludedCountryIds: string[]; price?: DraftPrice | null; nested?: DraftNested | null }

export const MAX_NESTED = 3;
/** Every combination key of nested quotas, in keys order. */
export function nestedCombos(sels: DraftSelection[], keys: string[]): string[] {
  return keys.reduce<string[]>((acc, k) => {
    const s = sels.find((x) => x.key === k);
    return s ? acc.flatMap((a) => s.chosen.map((v) => (a ? `${a}|` : '') + `${k}:${v}`)) : acc;
  }, ['']).filter(Boolean);
}
/** Nested quotas that still fit the selections (exact numbers, chosen answers), or null; unknown cells dropped. */
export function cleanNested(sels: DraftSelection[], n?: DraftNested | null): DraftNested | null {
  if (!n) return null;
  const keys = [...new Set(n.keys)].filter((k) => sels.some((s) => s.key === k && s.mode === 'hard' && s.chosen.length)).slice(0, MAX_NESTED);
  if (keys.length < 2) return null;
  const combos = new Set(nestedCombos(sels, keys));
  const cells = n.cells ? Object.fromEntries(Object.entries(n.cells).filter(([k, v]) => combos.has(k) && Number.isFinite(v) && v >= 0)) : undefined;
  return { keys, ...(cells && Object.keys(cells).length ? { cells } : {}) };
}

/** What each audience card says. */
export const AUDIENCE_CARDS: Record<MarketplaceAudience, string> = {
  cons: 'General population', b2b: 'Job role, company size, industry', teen: 'Ages 13–17, with parent consent',
  hcp: 'Doctors, nurses, specialists', pt: 'By condition and treatment', cg: 'Caring for a family member', tpt: 'Teens with a condition',
};

/** Only the fields a selection may carry, quota numbers only for chosen answers. */
export function cleanSelection(s: DraftSelection): DraftSelection {
  const chosen = [...new Set(s.chosen)];
  const pick = (m?: Record<string, number>) => (m ? Object.fromEntries(Object.entries(m).filter(([k, v]) => chosen.includes(k) && Number.isFinite(v))) : undefined);
  const mode = s.mode && s.mode !== 'target' ? s.mode : undefined;
  return { panel: s.panel, key: s.key, chosen, ...(mode ? { mode } : {}), ...(mode === 'hard' ? { targets: pick(s.targets) } : {}), ...(mode === 'soft' ? { min: pick(s.min), max: pick(s.max) } : {}) };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round = (v: number) => Math.round(v * 100) / 100;
const MAX_TIPS = 3;

export interface Offered { panel: Panel; importId: string; keys: Map<string, { name: string; category: string; answerType: string; optionCount: number; restricted: boolean; rowOrder: number }> }

@Injectable()
export class MarketplaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly model: AudienceModelService,
    private readonly rateCards: RateCardService,
  ) {}

  /** May this person target sensitive answers? A feature the Admin gives in Settings → Features & access. */
  private async sensitiveAllowed(u: AuthUser): Promise<boolean> {
    const [org, user] = await Promise.all([
      this.entitlements.loadOrg(u.organizationId),
      this.prisma.user.findUnique({ where: { id: u.id }, select: { id: true, role: true, superAdmin: true, mobileAccess: true, featuresOff: true, mobileFeaturesOff: true } }),
    ]);
    return !!user && !!userFeatures(org, user).web['marketplace.sensitive'];
  }

  /** The panel an audience is built from: the first of its panels with a catalogue (T2O before MFR for consumers). */
  private async panelFor(audience: MarketplaceAudience): Promise<{ panel: Panel; importId: string } | null> {
    for (const panel of MARKETPLACE_AUDIENCES[audience].panels as readonly Panel[]) {
      const imp = await this.prisma.catalogueImport.findFirst({ where: { panel, status: 'ACTIVE' }, orderBy: { version: 'desc' }, select: { id: true } });
      if (imp) return { panel, importId: imp.id };
    }
    return null;
  }

  /** Every attribute this person may target for an audience, by key, with its short name. */
  async offered(u: AuthUser, audience: MarketplaceAudience, sensitive?: boolean): Promise<Offered | null> {
    const src = await this.panelFor(audience);
    if (!src) return null;
    const allowSensitive = sensitive ?? (await this.sensitiveAllowed(u));
    const [rows, settings] = await Promise.all([
      this.prisma.catalogueAttribute.findMany({
        where: { importId: src.importId, audience: { in: [...MARKETPLACE_AUDIENCES[audience].catalogue] }, directIdentifier: false },
        select: { sourceKey: true, shortLabel: true, label: true, presentationCategory: true, answerType: true, optionCount: true, directIdentifier: true, rowOrder: true, sensitivity: true },
        orderBy: { rowOrder: 'asc' },
      }),
      this.prisma.attributeSetting.findMany({ where: { panel: src.panel }, select: { sourceKey: true, displayName: true, validationErrors: true, marketplaceEnabled: true, restricted: true } }),
    ]);
    const set = new Map(settings.map((x) => [x.sourceKey, x]));
    const keys: Offered['keys'] = new Map();
    for (const r of rows) {
      if (keys.has(r.sourceKey)) continue;
      const s = set.get(r.sourceKey);
      if (s?.validationErrors.length || settingErrors([r]).length) continue;
      if (s && !s.marketplaceEnabled) continue;
      const restricted = s ? s.restricted : r.sensitivity !== 'standard';
      if (restricted && !allowSensitive) continue;
      keys.set(r.sourceKey, { name: s?.displayName || r.shortLabel || r.sourceKey, category: r.presentationCategory, answerType: r.answerType, optionCount: r.optionCount, restricted, rowOrder: r.rowOrder });
    }
    return { ...src, keys };
  }

  /** Short names of attributes (for Supply360 and emails): the Console Admin's name, else the automatic one. Never the question. */
  async names(_organizationId: string, audience: MarketplaceAudience, sels: { panel: string; key: string }[]): Promise<Record<string, string>> {
    const src = await this.panelFor(audience);
    if (!src || !sels.length) return {};
    const keys = sels.map((s) => s.key);
    const [rows, settings] = await Promise.all([
      this.prisma.catalogueAttribute.findMany({ where: { importId: src.importId, sourceKey: { in: keys } }, select: { sourceKey: true, shortLabel: true }, orderBy: { rowOrder: 'asc' } }),
      this.prisma.attributeSetting.findMany({ where: { panel: src.panel, sourceKey: { in: keys } }, select: { sourceKey: true, displayName: true } }),
    ]);
    const out: Record<string, string> = {};
    for (const r of rows) if (!out[r.sourceKey]) out[r.sourceKey] = r.shortLabel || r.sourceKey;
    for (const x of settings) if (x.displayName) out[x.sourceKey] = x.displayName;
    return out;
  }

  async audiences() {
    const out = [];
    for (const [key, a] of Object.entries(MARKETPLACE_AUDIENCES) as [MarketplaceAudience, (typeof MARKETPLACE_AUDIENCES)[MarketplaceAudience]][]) {
      const src = await this.panelFor(key);
      out.push({ key, name: a.name, description: AUDIENCE_CARDS[key], available: !!src });
    }
    const active = await this.prisma.rateCardVersion.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } });
    return { audiences: out, rateCard: !!active };
  }

  /** The attribute browser: short names only, search ranks exact and starting matches first. */
  async attributes(u: AuthUser, q: { audience: MarketplaceAudience; category?: string; q?: string; page: number; pageSize: number }) {
    const o = await this.offered(u, q.audience);
    if (!o) return { items: [], total: 0, categories: [], page: q.page, pageSize: q.pageSize };
    const all = [...o.keys.entries()].map(([key, a]) => ({ key, ...a }));
    const counts = new Map<string, number>();
    for (const a of all) counts.set(a.category, (counts.get(a.category) ?? 0) + 1);
    const categories = PRESENTATION_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({ name: c, count: counts.get(c)! }));
    let list = all;
    if (q.q) {
      const t = q.q.toLowerCase();
      const re = new RegExp(`\\b${escapeRe(t)}`, 'i');
      list = all.filter((a) => re.test(a.name)).map((a, i) => ({ a, i, r: a.name.toLowerCase() === t ? 0 : a.name.toLowerCase().startsWith(t) ? 1 : 2 }))
        .sort((x, y) => x.r - y.r || x.i - y.i).map((x) => x.a);
    } else if (q.category) list = all.filter((a) => a.category === q.category);
    const page = list.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    return {
      items: page.map((a) => ({ panel: o.panel, key: a.key, name: a.name, category: a.category, multiple: /multiple/i.test(a.answerType), optionCount: a.optionCount, restricted: a.restricted })),
      total: list.length, categories, page: q.page, pageSize: q.pageSize,
    };
  }

  /** One attribute's answers with the share of people giving each (the model's number, % of the audience). */
  async options(u: AuthUser, q: { audience: MarketplaceAudience; panel: Panel; key: string; country?: string; q?: string }) {
    const o = await this.offered(u, q.audience);
    const a = o?.panel === q.panel ? o.keys.get(q.key) : undefined;
    if (!o || !a) throw new NotFoundException({ code: 'ATTRIBUTE_NOT_OFFERED', message: 'This attribute is not offered for this audience.' });
    const attr = await this.prisma.catalogueAttribute.findFirst({ where: { importId: o.importId, sourceKey: q.key, audience: { in: [...MARKETPLACE_AUDIENCES[q.audience].catalogue] } }, orderBy: { rowOrder: 'asc' } });
    if (!attr) throw new NotFoundException('Attribute not found.');
    const { options, total, list } = await this.model.options(attr, q.country ?? null, { q: q.q });
    const pre = this.model.prebuilt(attr, options, total, list);
    const own = await this.model.overrides(q.panel, q.key);
    const seen = new Set<string>();
    const out = [];
    for (const opt of options) {
      if (seen.has(opt.savedValue)) continue;
      seen.add(opt.savedValue);
      const share = own.shares[opt.savedValue] ?? pre.get(`${opt.country}|${opt.savedValue}`) ?? 0;
      out.push({ label: opt.label, value: opt.savedValue, sharePct: round(share * 100) });
    }
    // byCountry: the answers differ by country (income bands), so the user picks them per market.
    return { panel: q.panel, key: q.key, name: a.name, category: a.category, multiple: /multiple/i.test(a.answerType), list, total, byCountry: options.some((x) => x.country), options: out };
  }

  private async project(u: AuthUser, id: string) {
    const p = await this.prisma.project.findFirst({
      where: { id, organizationId: u.organizationId },
      select: {
        id: true, name: true, projectCode: true, status: true,
        countries: { select: { id: true, countryCode: true, language: true, targetGroup: true, status: true, loiMinutes: true, irPercent: true, targetCompletes: true, currency: true }, orderBy: [{ countryCode: 'asc' }, { createdAt: 'asc' }] },
        marketplaceDraft: true,
      },
    });
    if (!p) throw new NotFoundException('Project not found');
    return p;
  }

  /** The tab: the project's markets (read from the project) and the saved audience and targeting. */
  async get(u: AuthUser, projectId: string) {
    const p = await this.project(u, projectId);
    const d = p.marketplaceDraft;
    const audience = (d?.audience ?? 'cons') as MarketplaceAudience;
    const selections = ((d?.selections as unknown as DraftSelection[] | undefined) ?? []);
    const o = await this.offered(u, audience);
    return {
      project: { id: p.id, name: p.name, projectCode: p.projectCode, status: p.status },
      markets: p.countries.map((c) => ({ id: c.id, countryCode: c.countryCode, language: c.language, targetGroup: c.targetGroup, status: c.status, loi: c.loiMinutes, ir: c.irPercent, completes: c.targetCompletes, included: !d?.excludedCountryIds.includes(c.id) })),
      draft: {
        audience,
        // A selection whose attribute was switched off since is shown as gone, not silently dropped.
        selections: selections.map((s) => ({ ...s, name: o?.panel === s.panel ? o.keys.get(s.key)?.name ?? null : null, offered: o?.panel === s.panel && o.keys.has(s.key) })),
        excludedCountryIds: d?.excludedCountryIds ?? [],
        price: (d?.price as unknown as DraftPrice | null) ?? { mode: 'auto', cpi: {} },
        updatedAt: d?.updatedAt ?? null,
        nested: cleanNested(selections, d?.nested as unknown as DraftNested | null),
        template: d?.templateId ? { id: d.templateId, name: d.templateName ?? '', edited: !!d.templateEdited } : null,
      },
    };
  }

  /** Checks a draft against what this person may target: offered attributes only, each once, the project's own markets. */
  private async check(u: AuthUser, p: Awaited<ReturnType<MarketplaceService['project']>>, b: DraftBody) {
    const o = await this.offered(u, b.audience);
    if (!o) throw new BadRequestException({ code: 'NO_CATALOGUE', message: `No attribute catalogue is set up for ${MARKETPLACE_AUDIENCES[b.audience].name} yet.` });
    const seen = new Set<string>();
    for (const s of b.selections) {
      if (seen.has(s.key)) throw new BadRequestException(`${o.keys.get(s.key)?.name ?? s.key} is chosen twice.`);
      seen.add(s.key);
      if (s.panel !== o.panel || !o.keys.has(s.key)) throw new BadRequestException({ code: 'ATTRIBUTE_NOT_OFFERED', message: 'One of the attributes is not offered for this audience any more. Remove it and try again.' });
    }
    if (b.nested) {
      const keys = [...new Set(b.nested.keys)];
      if (keys.length < 2 || keys.length > MAX_NESTED || keys.some((k) => !b.selections.some((s) => s.key === k && s.mode === 'hard' && s.chosen.length)))
        throw new BadRequestException({ code: 'NESTED_INVALID', message: `Nested quotas combine 2 or ${MAX_NESTED} attributes that have exact numbers.` });
    }
    const ids = new Set(p.countries.map((c) => c.id));
    if (b.excludedCountryIds.some((x) => !ids.has(x))) throw new BadRequestException('A market is not part of this project.');
    return o;
  }

  async save(u: AuthUser, projectId: string, b: DraftBody) {
    const p = await this.project(u, projectId);
    await this.check(u, p, b);
    const data = { audience: b.audience, selections: b.selections.map(cleanSelection) as unknown as Prisma.InputJsonValue, excludedCountryIds: b.excludedCountryIds, price: (b.price ?? { mode: 'auto', cpi: {} }) as unknown as Prisma.InputJsonValue, nested: (cleanNested(b.selections, b.nested) ?? null) as unknown as Prisma.InputJsonValue, updatedById: u.id };
    const first = !p.marketplaceDraft;
    // From a ready-made audience: note whether the copy still matches it ("From: X" or "From: X (edited)").
    const tplId = p.marketplaceDraft?.templateId;
    if (tplId) {
      const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id: tplId }, select: { audience: true, selections: true } });
      const same = (x: DraftSelection[]) => JSON.stringify(x.map(cleanSelection).map((y) => ({ ...y, chosen: [...y.chosen].sort() })).sort((a, b) => a.key.localeCompare(b.key)));
      Object.assign(data, { templateEdited: !t || t.audience !== b.audience || same(t.selections as unknown as DraftSelection[]) !== same(b.selections) });
    }
    await this.prisma.marketplaceDraft.upsert({ where: { projectId }, create: { organizationId: u.organizationId, projectId, ...data }, update: data });
    if (first || p.marketplaceDraft!.audience !== b.audience) {
      await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.draft_saved', entityType: 'Project', entityId: projectId, detail: { audience: b.audience, attributes: b.selections.length } });
    }
    return this.get(u, projectId);
  }

  /**
   * Estimated CPI and feasibility for every included market, on the active rate card, plus what helps the user:
   * how the audience narrows attribute by attribute, and changes that reach more people where a market is short.
   */
  async quote(u: AuthUser, projectId: string, b: DraftBody) {
    const p = await this.project(u, projectId);
    await this.check(u, p, b);
    const rc = await this.rateCards.activeData().catch((e) => {
      if (e instanceof ConflictException || e instanceof NotFoundException) throw new ConflictException({ code: 'NO_ACTIVE_RATE_CARD', message: 'Pricing is not set up yet: the Super Admin has not activated a rate card.' });
      throw e;
    });
    const sels = b.selections.filter((s) => s.chosen.length);
    const markets = p.countries.filter((c) => !b.excludedCountryIds.includes(c.id));
    const nested = cleanNested(b.selections, b.nested);
    const run = (sel: EngineSelection[], c: (typeof markets)[number], over?: Partial<{ ir: number }>) =>
      estimate(rc.data, {
        countryCode: c.countryCode, audience: b.audience, loi: c.loiMinutes, ir: over?.ir ?? c.irPercent, n: Math.max(1, c.targetCompletes), selections: sel,
        ...(nested ? { interlock: true, interlockKeys: nested.keys, interlockTargets: nested.cells } : {}),
      });

    const rows: { market: (typeof markets)[number]; resolved: EngineSelection[]; r: EngineResult | null; error: string | null }[] = [];
    for (const c of markets) {
      const resolved = await this.rateCards.resolveSelections(b.audience, c.countryCode, sels.map(cleanSelection));
      try { rows.push({ market: c, resolved, r: run(resolved, c), error: null }); }
      catch (e) { if (e instanceof EngineError) rows.push({ market: c, resolved, r: null, error: e.message }); else throw e; }
    }
    const priced = rows.filter((x) => x.r);
    const own = b.price?.mode === 'manual' ? b.price.cpi : {};
    const cpiOf = (x: (typeof rows)[number]) => (own[x.market.id] != null ? round(own[x.market.id]!) : x.r!.recommendedCpi);
    const n = priced.reduce((a, x) => a + x.market.targetCompletes, 0);
    const total = priced.reduce((a, x) => a + cpiOf(x) * x.market.targetCompletes, 0);
    const recTotal = priced.reduce((a, x) => a + x.r!.recommendedCpi * x.market.targetCompletes, 0);
    const below = priced.filter((x) => cpiOf(x) < x.r!.minimumCpi).map((x) => x.market.id);
    const hardQuotas = sels.some((s) => s.mode === 'hard');
    const approval: string[] = [];
    if (below.length) approval.push('An own price is below the minimum.');
    if (hardQuotas && rc.data.settings.launch.hardNeedsApproval) approval.push('Exact-number quotas need an Admin’s approval (rate card setting).');
    const minTotal = priced.reduce((a, x) => a + x.r!.minimumCpi * x.market.targetCompletes, 0);

    // Funnel and suggestions for the market that most needs help (else the first one).
    const focus = priced.find((x) => x.r!.status !== 'ok') ?? priced[0];
    let funnel: { label: string; feasible: number }[] = [];
    const tips: { text: string; gain: number; change: { kind: 'add_answer'; panel: Panel; key: string; value: string } | { kind: 'remove'; panel: Panel; key: string } }[] = [];
    if (focus) {
      const sel = focus.resolved.filter((s) => s.chosen.length);
      funnel = [{ label: `All ${MARKETPLACE_AUDIENCES[b.audience].name.toLowerCase()}`, feasible: run([], focus.market).feasible }];
      sel.forEach((s, i) => funnel.push({ label: s.label, feasible: run(sel.slice(0, i + 1), focus.market).feasible }));
      const base = focus.r!.feasible;
      for (const s of sel.slice(0, 10)) {
        const t = focus.r!.targeting.find((x) => x.sourceKey === s.sourceKey);
        const rest = s.options.filter((o) => !s.chosen.includes(o.savedValue));
        if (rest.length && rest.length <= 40) {
          const trial = rest.map((o) => {
            const next = sel.map((x) => (x === s ? { ...x, chosen: [...x.chosen, o.savedValue] } : x));
            return { o, gain: run(next, focus.market).feasible - base };
          }).sort((x, y) => y.gain - x.gain)[0];
          if (trial && trial.gain > 0) tips.push({ text: `Add “${trial.o.label}” to ${s.label}`, gain: trial.gain, change: { kind: 'add_answer', panel: s.panel as Panel, key: s.sourceKey, value: trial.o.savedValue } });
        }
        if (t && t.incidencePct < 50) {
          const gain = run(sel.filter((x) => x !== s), focus.market).feasible - base;
          if (gain > 0) tips.push({ text: `Remove ${s.label}`, gain, change: { kind: 'remove', panel: s.panel as Panel, key: s.sourceKey } });
        }
      }
      tips.sort((x, y) => y.gain - x.gain);
    }

    return {
      basis: 'estimate', currency: rc.data.currency, rateCardVersion: rc.version, rateCardDataVersion: rc.data.dataVersion,
      totals: {
        completes: n, total: round(total), recommendedTotal: round(recTotal), minimumTotal: round(minTotal), averageCpi: n ? round(total / n) : 0, averageRecommendedCpi: n ? round(recTotal / n) : 0, averageMinimumCpi: n ? round(minTotal / n) : 0,
        feasible: priced.reduce((a, x) => a + x.r!.feasible, 0), fieldDays: priced.reduce<number | null>((a, x) => (x.r!.fieldDays == null ? a : Math.max(a ?? 0, x.r!.fieldDays)), null),
        short: priced.filter((x) => x.r!.status !== 'ok').map((x) => x.market.id),
      },
      priceMode: b.price?.mode === 'manual' ? 'manual' : 'auto',
      approval: { needed: approval.length > 0, reasons: approval, belowMinimum: below },
      launchSettings: rc.data.settings.launch,
      rateCardId: rc.id,
      markets: rows.map((x) => ({
        id: x.market.id, countryCode: x.market.countryCode, completes: x.market.targetCompletes, loi: x.market.loiMinutes, ir: x.market.irPercent, error: x.error,
        ...(x.r ? {
          market: x.r.market, recommendedCpi: x.r.recommendedCpi, minimumCpi: x.r.minimumCpi, cpi: cpiOf(x), belowMinimum: below.includes(x.market.id),
          cells: x.r.cells, feasible: x.r.feasible, status: x.r.status, fieldDays: x.r.fieldDays,
          targeting: x.r.targeting.map((t) => ({ key: t.sourceKey, name: t.label, incidencePct: t.incidencePct })),
          // Answers picked for another country are expected with country-specific answers; an attribute with no answer
          // for this market is named instead, because it then does not narrow this market at all.
          missing: x.resolved.filter((s) => s.chosen.length && !s.options.some((o) => s.chosen.includes(o.savedValue))).map((s) => s.label),
          lines: x.r.lines, warnings: x.r.warnings.filter((w) => !/do not apply in/.test(w)),
        } : {}),
      })),
      focus: focus ? { countryId: focus.market.id, countryCode: focus.market.countryCode, funnel, tips: tips.slice(0, MAX_TIPS) } : null,
    };
  }
}
