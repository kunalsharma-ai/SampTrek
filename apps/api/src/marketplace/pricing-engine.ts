/**
 * SampTrek's own CPI and feasibility model (docs/MARKETPLACE_RATE_CARD.md). Pure: everything it needs is passed in.
 *
 * The method is the rate card's DIY quote builder, unchanged where the rate card defines it:
 *  - base CPI = price grid [LOI band][IR band] × market multiplier (professional multiplier for B2B / HCP / patients)
 *  - targeting lowers the incidence that is priced (dampened by irTargetingWeight) and adds a capped uplift per attribute
 *  - quotas add a capped uplift and lower feasibility by their efficiency factor
 *  - feasibility = the panel's universe curve at the targeted incidence × market feasibility × LOI factor
 *  - pricing rules, then the benchmark minimum (percent of grid, global floor, maximum discount, maximum CPI)
 *
 * Feasibility is a model estimate. SampTrek takes no live counts from anyone (Kunal, 2026-12-29); every result says so.
 */
import { irIndex, loiIndex, MarketRow, PricingRule, RateCardData } from './rate-card-import';

/** Marketplace audience keys (the rate card's DIY audiences) and the catalogue audiences each one targets. */
/** `share` = part of the panel tab's universe the audience is (the rate card's presets: teens 30% of consumers, teen patients 20% of patients). */
export const MARKETPLACE_AUDIENCES: Record<'cons' | 'b2b' | 'teen' | 'hcp' | 'pt' | 'cg' | 'tpt', { name: string; share?: number; segment: string; tab: string; catalogue: readonly string[]; panels: readonly string[] }> = {
  cons: { name: 'Consumers 18+', segment: 'consumer', tab: 'cn', catalogue: ['adult'], panels: ['t2o', 'mfr'] },
  b2b: { name: 'Business professionals', segment: 'business_professional', tab: 'b2b', catalogue: ['adult'], panels: ['t2o', 'mfr'] },
  teen: { name: 'Teens 13–17', share: 0.3, segment: 'teen', tab: 'cn', catalogue: ['teen'], panels: ['t2o', 'mfr'] },
  hcp: { name: 'Healthcare professionals', segment: 'healthcare_professional', tab: 'hc', catalogue: ['hcp'], panels: ['mho'] },
  pt: { name: 'Patients', segment: 'patient', tab: 'pt', catalogue: ['patient'], panels: ['mho'] },
  cg: { name: 'Caregivers', segment: 'caregiver', tab: 'cg', catalogue: ['caregiver'], panels: ['mho'] },
  tpt: { name: 'Teen patients', share: 0.2, segment: 'patient', tab: 'pt', catalogue: ['teen_patient'], panels: ['mho'] },
};
export type MarketplaceAudience = keyof typeof MARKETPLACE_AUDIENCES;
export const AUDIENCE_KEYS = Object.keys(MARKETPLACE_AUDIENCES) as MarketplaceAudience[];

export interface EngineOption { label: string; savedValue: string }
export interface EngineSelection {
  /** Catalogue attribute (original panel key). */
  panel: string; sourceKey: string; label: string; answerType: string; category: string;
  /** Options a respondent in this market could give (already narrowed by country / earlier answer). */
  options: EngineOption[];
  /** How many options the list really has, when only some are passed (city / state lists). */
  optionCount?: number;
  /** Console Admin's own share (0–1) of respondents per saved value; replaces the prebuilt share. */
  shares?: Record<string, number>;
  /** Console Admin's own targeting uplift (% of CPI) for this attribute; replaces the category uplift. */
  upliftPct?: number | null;
  /** Saved values chosen. */
  chosen: string[];
  mode?: 'target' | 'soft' | 'hard';
  /** Hard quota: completes per chosen saved value (any unit; shares are what count). */
  targets?: Record<string, number>;
  /** Soft quota: min / max % per chosen saved value. */
  min?: Record<string, number>; max?: Record<string, number>;
}
export interface EngineInput {
  countryCode: string;
  audience: MarketplaceAudience;
  /** A rate-card segment of the audience's panel tab (e.g. "Information Technology Department"), priced on its own grid. */
  rateSegment?: string | null;
  loi: number; ir: number; n: number;
  selections?: EngineSelection[];
  custom?: { name: string; sharePct: number }[];
  interlock?: boolean;
  /** Which exact-number quotas are combined (nested), in this order; default all of them. */
  interlockKeys?: string[];
  /** Own share per combined cell (key "a:x|b:y" in interlockKeys order); default the product of each quota's shares. */
  interlockTargets?: Record<string, number>;
  currency?: string;
  now?: number;
}
export interface PriceLine { label: string; amount: number }
export interface QuotaCellResult { key: string; kind: 'hard' | 'soft'; label: string; target: number | null; min: number | null; max: number | null; capacity: number; ok: boolean }
export interface EngineResult {
  basis: 'estimate';
  rateCardDataVersion: string;
  countryCode: string; market: string; region: string; marketOnRateCard: boolean;
  audience: MarketplaceAudience; rateSegment: string | null; priceGrid: string;
  n: number; loi: number; irEntered: number; irEstimated: number; irPricing: number;
  /** Achievable completes in the model; 0 when the targeting is too narrow. */
  feasible: number;
  status: 'ok' | 'edge' | 'over' | 'none';
  fieldDays: number | null;
  cells: QuotaCellResult[];
  /** Each attribute's share of the audience with the chosen answers (%), in the order chosen. */
  targeting: { panel: string; sourceKey: string; label: string; incidencePct: number }[];
  lines: PriceLine[];
  baseCpi: number;
  recommendedCpi: number;
  minimumCpi: number;
  minimumSteps: { label: string; result: number }[];
  currency: string;
  /** recommended / minimum in the requested currency (rate from the rate card). */
  converted: { recommendedCpi: number; minimumCpi: number; rate: number } | null;
  warnings: string[];
}

export class EngineError extends Error {}

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
/** The rate card's rounding of feasible completes. */
const roundCompletes = (v: number) => (v >= 1000 ? Math.round(v / 50) * 50 : v >= 100 ? Math.round(v / 10) * 10 : v >= 30 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v)));

const NON_ANSWER = /^(prefer not|rather not|none|not applicable|n\/a|don'?t know|do not know|not sure|other|others|no answer)/i;
const HEALTH = /health|condition|diagnos|symptom|treatment|medication|disease|illness|patient|clinical|hospital|medical/i;
const isMulti = (answerType: string) => /multiple/i.test(answerType);

/**
 * Share of respondents giving each option (the rate card's own heuristic when the panel has no weights): gender
 * splits evenly, yes/no leans to no for health questions, "don't know" style answers are small, long lists are
 * skewed, multiple choice uses a per-option likelihood.
 */
export function optionShares(sel: Pick<EngineSelection, 'label' | 'answerType' | 'options' | 'optionCount'>): Record<string, number> {
  const opts = sel.options;
  const out: Record<string, number> = {};
  const n = Math.max(opts.length, sel.optionCount ?? 0);
  if (!opts.length) return out;
  const text = (o: EngineOption) => o.label.trim();
  if (isMulti(sel.answerType)) {
    const f = Math.min(0.5, Math.max(0.04, 1.6 / n));
    for (const o of opts) out[o.savedValue] = NON_ANSWER.test(text(o)) ? 0.04 : f;
    return out;
  }
  const name = sel.label.toLowerCase();
  const ages = /\bage\b/.test(name) ? ageShares(opts) : null;
  if (ages) return ages;
  if (/gender/.test(name)) {
    for (const o of opts) { const t = text(o).toLowerCase(); out[o.savedValue] = t.startsWith('male') || t.startsWith('female') ? 0.49 : 0.02; }
  } else if (n === 2 && opts.some((o) => /^yes/i.test(text(o))) && opts.some((o) => /^no/i.test(text(o)))) {
    const yes = HEALTH.test(name) ? 0.15 : 0.4;
    for (const o of opts) out[o.savedValue] = /^yes/i.test(text(o)) ? yes : 1 - yes;
  } else {
    const small = opts.filter((o) => NON_ANSWER.test(text(o)));
    const each = Math.min(0.04, 0.25 / Math.max(1, small.length));
    const real = n - small.length;
    const long = real > 12;
    const share = real ? (long ? Math.min(0.5, 2 / real) : (1 - each * small.length) / real) : 0;
    for (const o of opts) out[o.savedValue] = small.includes(o) ? each : share;
    if (long) return out;
  }
  const total = Object.values(out).reduce((a, b) => a + b, 0) || 1;
  for (const k of Object.keys(out)) out[k]! /= total;
  return out;
}

/**
 * Age bands (18-24, 25-34 … 65+): shares of an online adult panel, by year of age (SampTrek prebuilt, editable).
 * Null when the options are not age ranges.
 */
const AGE_WEIGHT = (a: number) => (a < 13 ? 0 : a < 18 ? 1.0 : a < 25 ? 1.9 : a < 35 ? 2.1 : a < 45 ? 1.9 : a < 55 ? 1.7 : a < 65 ? 1.5 : a < 75 ? 1.0 : a < 100 ? 0.4 : 0);
function ageShares(opts: EngineOption[]): Record<string, number> | null {
  const ranges = opts.map((o) => {
    const t = o.label.replace(/years?|yrs?|old|aged/gi, '').trim();
    if (/^\d{1,2}$/.test(t)) return [+t, +t] as const;
    let m = t.match(/^(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})$/);
    if (m) return [+m[1]!, +m[2]!] as const;
    m = t.match(/^(\d{1,2})\s*\+$|^(\d{1,2})\s*(?:and|or)\s*(?:over|above|older)$/i);
    if (m) return [+(m[1] ?? m[2])!, 99] as const;
    m = t.match(/^(?:under|below|less than)\s*(\d{1,2})$/i);
    if (m) return [13, +m[1]! - 1] as const;
    return NON_ANSWER.test(o.label) ? null : undefined;
  });
  if (ranges.some((r) => r === undefined) || ranges.filter(Boolean).length < 2) return null;
  const w = ranges.map((r) => { if (!r) return 0.2; let x = 0; for (let a = r[0]; a <= r[1]; a++) x += AGE_WEIGHT(a); return x; });
  const total = w.reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(opts.map((o, i) => [o.savedValue, w[i]! / total]));
}

/** Share of the audience who qualify on one attribute given the chosen options. */
export function incidenceOf(sel: Pick<EngineSelection, 'answerType'>, shares: Record<string, number>, chosen: string[]): number {
  const c = chosen.filter((k) => shares[k] != null);
  if (!c.length) return 0;
  return isMulti(sel.answerType) ? 1 - c.reduce((p, k) => p * (1 - shares[k]!), 1) : Math.min(1, c.reduce((p, k) => p + shares[k]!, 0));
}

interface RuleContext { code: string; segment: string; currency: string; loi: number; ir: number; now: number; selections: { attribute: string; labels: string[] }[] }
const LEVELS = ['global', 'country', 'panel', 'segment', 'attribute', 'quota', 'currency', 'exception'] as const;

function ruleMatches(r: PricingRule, c: RuleContext) {
  if (r.active === false) return false;
  if (r.expires && Date.parse(r.expires) + 86_400_000 < c.now) return false;
  const w = r.when ?? {};
  if (w.country && w.country !== c.code) return false;
  if (w.segment && w.segment !== c.segment) return false;
  if (w.attribute) {
    const s = c.selections.find((x) => x.attribute === w.attribute);
    if (!s || (w.option && !s.labels.some((l) => l.toLowerCase() === String(w.option).toLowerCase()))) return false;
  }
  if (w.currency && w.currency !== c.currency) return false;
  if (w.loiMin != null && c.loi < +w.loiMin) return false;
  if (w.loiMax != null && c.loi > +w.loiMax) return false;
  if (w.irMin != null && c.ir < +w.irMin) return false;
  if (w.irMax != null && c.ir > +w.irMax) return false;
  return true;
}

/** Applies pricing rules level by level: override, then percentages (on the level's start), then amounts, then floors. */
export function applyRules(start: number, rules: PricingRule[], applies: 'minimum' | 'recommended', c: RuleContext) {
  let v = start;
  const steps: { label: string; level: string; amount: number; result: number }[] = [];
  const active = rules.filter((r) => (r.applies === applies || r.applies === 'both') && ruleMatches(r, c));
  for (const level of LEVELS) {
    const here = active.filter((r) => r.level === level);
    if (!here.length) continue;
    const step = (r: PricingRule, next: number) => { steps.push({ label: r.name, level, amount: round2(next - v), result: round2(next) }); v = next; };
    const ov = here.filter((r) => r.method === 'override').sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0];
    if (ov) step(ov, +ov.value);
    const base = v;
    here.filter((r) => r.method === 'percent').forEach((r) => step(r, v + (base * r.value) / 100));
    here.filter((r) => r.method === 'add').forEach((r) => step(r, v + +r.value));
    here.filter((r) => r.method === 'floor').sort((a, b) => a.value - b.value).forEach((r) => { if (+r.value > v) step(r, +r.value); });
  }
  return { value: v, steps };
}

export function findMarket(rc: RateCardData, code: string): { row: MarketRow; onCard: boolean } {
  const row = rc.markets.find((m) => rc.iso[m[0]] === code.toUpperCase());
  if (row) return { row, onCard: true };
  const base = rc.markets.find((m) => m[0] === 'Global baseline') ?? rc.markets[0]!;
  return { row: base, onCard: false };
}

export function estimate(rc: RateCardData, input: EngineInput): EngineResult {
  const s = rc.settings;
  const aud = MARKETPLACE_AUDIENCES[input.audience];
  const diy = rc.audiences[input.audience];
  if (!aud || !diy) throw new EngineError(`Unknown audience "${input.audience}".`);
  const loi = Math.round(input.loi), ir = input.ir, n = Math.round(input.n);
  if (!(loi >= s.loi.min && loi <= s.loi.max)) throw new EngineError(`LOI must be between ${s.loi.min} and ${s.loi.max} minutes.`);
  if (!(ir >= s.ir.min && ir <= s.ir.max)) throw new EngineError(`IR must be between ${s.ir.min} and ${s.ir.max}%.`);
  if (!(n >= 1 && n <= 1_000_000)) throw new EngineError('Sample size must be at least 1.');
  const selections = (input.selections ?? []).filter((x) => x.chosen.length);
  if (selections.length > s.quota.maxAttributes) throw new EngineError(`At most ${s.quota.maxAttributes} attributes per audience.`);

  const warnings: string[] = [];
  const { row: market, onCard } = findMarket(rc, input.countryCode);
  if (!onCard) warnings.push(`${input.countryCode} is not on rate card ${rc.dataVersion}; the global baseline is used.`);
  const tab = rc.tabs.find((t) => t.id === aud.tab);
  if (!tab) throw new EngineError(`The rate card has no ${aud.tab} panel.`);
  const seg = input.rateSegment ? tab.s.find((x) => x.n === input.rateSegment) : null;
  if (input.rateSegment && !seg) throw new EngineError(`"${input.rateSegment}" is not a segment of the ${tab.name} rate card.`);
  const priceKey = seg?.k ?? diy.pool;
  const curve = seg?.f ?? tab.f;
  const pro = !!diy.pro;
  const mult = market[pro ? 3 : 2];
  const li = loiIndex(loi);

  // Targeting: each attribute's incidence among the audience, multiplied.
  const picked = selections.map((sel) => {
    const valid = new Set(sel.options.map((o) => o.savedValue));
    const chosen = sel.chosen.filter((v) => valid.has(v));
    const shares = { ...optionShares(sel), ...(sel.shares ?? {}) };
    const total = chosen.reduce((a, k) => a + (shares[k] ?? 0), 0) || 1;
    const natural = Object.fromEntries(chosen.map((k) => [k, (shares[k] ?? 0) / total]));
    if (chosen.length < sel.chosen.length) warnings.push(`${sel.label}: ${sel.chosen.length - chosen.length} chosen answer(s) do not apply in ${input.countryCode} and were ignored.`);
    return { sel, chosen, shares, natural, inc: incidenceOf(sel, shares, chosen), mode: sel.mode ?? 'target' };
  }).filter((p) => p.chosen.length);
  const custom = (input.custom ?? []).map((c) => ({ name: c.name, share: Math.min(1, Math.max(0.01, c.sharePct / 100)) }));
  const targeted = [...picked.map((p) => p.inc), ...custom.map((c) => c.share)].reduce((a, b) => a * b, 1);
  const irEstimated = targeted * 100;
  const irEffective = Math.max(0.1, Math.min(ir, irEstimated));
  const irPricing = Math.max(0.1, ir * Math.pow(irEffective / ir, s.quota.irTargetingWeight / 100));

  // Feasibility: the panel's universe curve between the top and bottom IR bands.
  const mids = rc.irMidpoints;
  const [top, , bottom] = curve;
  const universe = top * Math.pow(Math.min(irEffective, mids[0]!) / mids[0]!, Math.log(bottom / top) / Math.log(mids[mids.length - 1]! / mids[0]!)) * market[4] * rc.loiFactor[li]! * (aud.share ?? 1);

  // Quotas.
  const hard = picked.filter((p) => p.mode === 'hard');
  const soft = picked.filter((p) => p.mode === 'soft');
  const targetShare = (p: (typeof picked)[number], k: string) => {
    const t = p.chosen.reduce((a, c) => a + Math.max(0, +(p.sel.targets?.[c] ?? 0)), 0);
    return t > 0 ? Math.max(0, +(p.sel.targets?.[k] ?? 0)) / t : p.natural[k]!;
  };
  const optLabel = (p: (typeof picked)[number], k: string) => p.sel.options.find((o) => o.savedValue === k)?.label ?? k;
  const nest = input.interlockKeys?.length ? input.interlockKeys.map((k) => hard.find((p) => p.sel.sourceKey === k)).filter((p): p is (typeof hard)[number] => !!p) : hard;
  const interlocked = !!input.interlock && nest.length >= 2;
  let rawCells: { kind: 'hard' | 'soft'; key: string; label: string; nat: number; tgt?: number; min?: number | null; max?: number | null }[] = [];
  const separate = interlocked ? hard.filter((p) => !nest.includes(p)) : hard;
  if (interlocked) {
    const combos = nest.reduce<[typeof picked[number], string][][]>((acc, p) => acc.flatMap((c) => p.chosen.map((k) => [...c, [p, k] as [typeof picked[number], string]])), [[]]);
    if (combos.length > s.quota.maxCells) throw new EngineError(`Interlocking makes ${combos.length} cells; the limit is ${s.quota.maxCells}.`);
    const keyOf = (c: [typeof picked[number], string][]) => c.map(([p, k]) => `${p.sel.sourceKey}:${k}`).join('|');
    const own = input.interlockTargets ?? null;
    const ownSum = own ? combos.reduce((a, c) => a + Math.max(0, +(own[keyOf(c)] ?? 0)), 0) : 0;
    rawCells = combos.map((c) => ({
      kind: 'hard', key: keyOf(c), label: c.map(([p, k]) => `${p.sel.label}: ${optLabel(p, k)}`).join(' × '),
      nat: c.reduce((a, [p, k]) => a * p.natural[k]!, 1),
      tgt: own && ownSum > 0 ? Math.max(0, +(own[keyOf(c)] ?? 0)) / ownSum : c.reduce((a, [p, k]) => a * targetShare(p, k), 1),
    }));
  }
  rawCells.push(...separate.flatMap((p) => p.chosen.map((k) => ({ kind: 'hard' as const, key: `${p.sel.sourceKey}:${k}`, label: `${p.sel.label}: ${optLabel(p, k)}`, nat: p.natural[k]!, tgt: targetShare(p, k) }))));
  rawCells.push(...soft.flatMap((p) => p.chosen.map((k) => ({ kind: 'soft' as const, key: `${p.sel.sourceKey}:${k}`, label: `${p.sel.label}: ${optLabel(p, k)}`, nat: p.natural[k]!, min: p.sel.min?.[k] ?? null, max: p.sel.max?.[k] ?? null }))));
  const efficiency = interlocked ? s.quota.interlockEfficiency : hard.length ? s.quota.hardEfficiency : soft.length ? s.quota.softEfficiency : 1;
  let limit = universe;
  for (const c of rawCells) if (c.kind === 'hard' && c.tgt! > 0) limit = Math.min(limit, (universe * c.nat) / c.tgt!);
  const capacity = limit * efficiency;
  const feasible = capacity >= 1 ? Math.floor(roundCompletes(capacity)) : 0;
  const cells: QuotaCellResult[] = rawCells.map((c) => {
    const cap = Math.floor(universe * c.nat * efficiency);
    const target = c.kind === 'hard' ? Math.round(n * c.tgt!) : null;
    const need = c.kind === 'hard' ? target! : c.min != null ? Math.ceil((n * c.min) / 100) : 0;
    return { key: c.key, kind: c.kind, label: c.label, target, min: c.min ?? null, max: c.max ?? null, capacity: cap, ok: need <= cap };
  });
  const status: EngineResult['status'] = !feasible ? 'none' : n <= feasible && cells.every((c) => c.ok) ? 'ok' : n <= feasible * s.feasibility.edgeRatio ? 'edge' : 'over';

  // Price.
  const grid = rc.pools[priceKey]![li]!;
  const base = grid[irIndex(ir) + 1] as number;
  const priced = grid[irIndex(irPricing) + 1] as number;
  const lowIr = irPricing < 1 ? s.feasibility.belowOnePctUplift : 1;
  const lines: PriceLine[] = [{ label: `Base CPI · ${grid[0]} · IR ${ir}%`, amount: base }];
  let cpi = base;
  const add = (label: string, amount: number) => { if (Math.abs(amount) >= 0.005) { lines.push({ label, amount: round2(amount) }); cpi += amount; } };
  add(`Market adjustment ${market[0]} (${mult.toFixed(2)}×)`, cpi * mult - cpi);
  add(`Lower incidence from targeting (priced at IR ${irPricing < 10 ? irPricing.toFixed(1) : Math.round(irPricing)}%)`, priced * lowIr * mult - base * mult);
  add(`Audience premium · ${diy.name}`, cpi * ((diy.premium || 1) - 1));
  const beforeTargeting = cpi;
  let used = 0;
  const cap = s.quota.maxTargetingUplift;
  const uplift = (label: string, pct: number) => {
    const want = (beforeTargeting * pct) / 100;
    const room = (beforeTargeting * cap) / 100 - used;
    const got = Math.max(0, Math.min(want, room));
    used += got;
    if (want > 0) lines.push({ label: got < want - 0.004 ? `${label} (limited by the ${cap}% targeting cap)` : label, amount: round2(got) });
    cpi += got;
  };
  for (const p of picked) {
    const pct = p.sel.upliftPct ?? s.attributeUplift[`${p.sel.panel}:${p.sel.sourceKey}`] ?? s.categoryUplift[p.sel.category] ?? s.categoryUplift.Other ?? 1.5;
    uplift(`Targeting · ${p.sel.label} (${p.chosen.length} selected)`, pct);
  }
  for (const c of custom) uplift(`Custom criterion · ${c.name}`, s.quota.customUplift);
  const quotaPct = picked.reduce((a, p) => a + (p.mode === 'hard' ? s.quota.hardUplift : p.mode === 'soft' ? s.quota.softUplift : 0), 0) + (interlocked ? s.quota.interlockUplift : 0);
  add(`Quota complexity (${hard.length} hard, ${soft.length} soft${interlocked ? ', interlocked' : ''})`, (beforeTargeting * Math.min(quotaPct, s.quota.quotaUpliftCap)) / 100);
  const afterTargeting = cpi;
  const pressure = feasible ? n / feasible : 2;
  if (pressure > 1) add('Sample above estimated feasibility', (beforeTargeting * s.feasibility.overUplift) / 100);
  else if (pressure > s.feasibility.pressureAt / 100) add('High sample requirement', (beforeTargeting * s.feasibility.pressureUplift) / 100);

  const ctx: RuleContext = {
    code: input.countryCode.toUpperCase(), segment: input.audience, currency: input.currency ?? rc.currency, loi, ir: irPricing, now: input.now ?? Date.now(),
    selections: picked.map((p) => ({ attribute: `${p.sel.panel}:${p.sel.sourceKey}`, labels: p.chosen.map((k) => optLabel(p, k)) })),
  };
  const rec = applyRules(cpi, s.rules, 'recommended', ctx);
  rec.steps.forEach((st) => lines.push({ label: `Rule · ${st.label}`, amount: st.amount }));

  // Benchmark minimum.
  const b = s.benchmark;
  const gridMin = (priced * lowIr * mult * (diy.premium || 1) * b.percentOfGrid) / 100;
  const tw = beforeTargeting > 0 ? (((afterTargeting - beforeTargeting) / beforeTargeting) * b.targetingWeight) / 100 : 0;
  const minimumSteps = [{ label: `${b.percentOfGrid}% of the rate-card grid (market and IR adjusted)`, result: round2(gridMin) }];
  let min = gridMin * (1 + tw);
  if (tw) minimumSteps.push({ label: 'Targeting and quota adjustment', result: round2(min) });
  if (min < b.globalFloor) { min = b.globalFloor; minimumSteps.push({ label: 'Global minimum', result: round2(min) }); }
  const minRules = applyRules(min, s.rules, 'minimum', ctx);
  min = minRules.value;
  minRules.steps.forEach((st) => minimumSteps.push({ label: `Rule · ${st.label}`, result: st.result }));
  const maxDiscount = rec.value * (1 - b.maxDiscount / 100);
  if (!minRules.steps.some((st) => st.level === 'exception') && min < maxDiscount) { min = maxDiscount; minimumSteps.push({ label: `Maximum discount ${b.maxDiscount}% below recommended`, result: round2(min) }); }
  min = Math.min(round2(min), b.maxCpi);
  let recommended = Math.min(round2(rec.value), b.maxCpi);
  if (recommended < min) { lines.push({ label: 'Raised to the minimum', amount: round2(min - recommended) }); recommended = min; }
  if (round2(rec.value) > b.maxCpi) warnings.push(`Capped at the maximum CPI of ${b.maxCpi} ${rc.currency}.`);

  // Field time (days): set-up days + the sample's share of the reachable people × days to reach all of them,
  // plus extra days at low incidence; between the shortest and longest field time. All editable on the rate card.
  const fs = s.feasibility;
  const fieldDays = status === 'over' || status === 'none' ? null : Math.min(fs.maxDays, Math.max(fs.minDays, Math.ceil(fs.setupDays + (fs.daysToReachAll * n) / feasible + (irEffective < fs.lowIrBelow ? fs.lowIrExtraDays : 0))));
  if (feasible && feasible < s.feasibility.lowWarnBelow) warnings.push(`Only about ${feasible} completes are estimated for this audience.`);

  const currency = input.currency ?? rc.currency;
  const fx = s.currencies.find((c) => c.code === currency && c.active);
  if (currency !== rc.currency && !fx) throw new EngineError(`${currency} is not an active currency on this rate card.`);
  return {
    basis: 'estimate', rateCardDataVersion: rc.dataVersion,
    countryCode: input.countryCode.toUpperCase(), market: market[0], region: market[1], marketOnRateCard: onCard,
    audience: input.audience, rateSegment: seg?.n ?? null, priceGrid: priceKey,
    n, loi, irEntered: ir, irEstimated: round2(irEstimated), irPricing: round2(irPricing),
    feasible, status, fieldDays, cells, targeting: picked.map((p) => ({ panel: p.sel.panel, sourceKey: p.sel.sourceKey, label: p.sel.label, incidencePct: round2(p.inc * 100) })), lines, baseCpi: round2(base * mult), recommendedCpi: recommended, minimumCpi: min, minimumSteps,
    currency, converted: fx && currency !== rc.currency ? { recommendedCpi: round2(recommended * fx.rate), minimumCpi: round2(min * fx.rate), rate: fx.rate } : null,
    warnings,
  };
}
