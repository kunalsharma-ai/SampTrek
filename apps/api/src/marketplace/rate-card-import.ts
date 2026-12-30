/**
 * Reads a rate card into SampTrek's own format (docs/MARKETPLACE_RATE_CARD.md).
 *
 * Two inputs are accepted:
 * - the "Rate Cards" preview page (one self-contained .html file) that the pricing team exports, and
 * - a rate card .json exported from SampTrek (Super Admin → Marketplace → Rate card → Download).
 *
 * The HTML page is never run. Its script is parsed (acorn) and only plain literal values are read: numbers,
 * strings, arrays, objects and JSON.parse('…') of a string. Anything else in the file is ignored.
 */
import * as acorn from 'acorn';

export class RateCardFormatError extends Error {}

/** [name, region, consumer multiplier, professional multiplier, feasibility factor] */
export type MarketRow = [string, string, number, number, number];
export interface PriceTabSegment { n: string; d: string | null; k: string; f?: [number, number, number] }
export interface PriceTab { id: string; name: string; sub?: string; s: PriceTabSegment[]; f: [number, number, number] }
export interface DiyAudience { name: string; universe: number; pool: string; pro: boolean; premium: number; panels: string }

export interface RateCardSettings {
  benchmark: { percentOfGrid: number; targetingWeight: number; globalFloor: number; maxDiscount: number; maxCpi: number; showToClients: boolean };
  quota: { softEfficiency: number; hardEfficiency: number; interlockEfficiency: number; softUplift: number; hardUplift: number; interlockUplift: number; quotaUpliftCap: number; customUplift: number; maxTargetingUplift: number; maxAttributes: number; maxCells: number; irTargetingWeight: number };
  loi: { min: number; max: number; default: number };
  ir: { min: number; max: number; default: number };
  feasibility: { edgeRatio: number; belowOnePctUplift: number; pressureAt: number; pressureUplift: number; overUplift: number; maxDays: number; lowWarnBelow: number; minDays: number; setupDays: number; daysToReachAll: number; lowIrBelow: number; lowIrExtraDays: number };
  launch: { softMin: number; softMax: number; softDefaultPct: number; softNeedsApproval: boolean; hardNeedsApproval: boolean; requireSoftFirst: boolean; maxBatches: number; minBatch: number; autoReleasePct: number };
  currencies: { code: string; symbol: string; rate: number; active: boolean }[];
  rules: PricingRule[];
  /** SampTrek: targeting uplift (% of CPI) per catalogue presentation category, and per panel attribute. */
  categoryUplift: Record<string, number>;
  attributeUplift: Record<string, number>;
}

export interface PricingRule {
  id: string; name: string;
  level: 'global' | 'country' | 'panel' | 'segment' | 'attribute' | 'quota' | 'currency' | 'exception';
  applies: 'minimum' | 'recommended' | 'both';
  method: 'add' | 'percent' | 'floor' | 'override';
  value: number; priority?: number; active?: boolean; expires?: string | null;
  when?: { country?: string; segment?: string; attribute?: string; option?: string; currency?: string; loiMin?: number; loiMax?: number; irMin?: number; irMax?: number };
}

export interface RateCardData {
  dataVersion: string;
  currency: string;
  irBands: string[];
  irMidpoints: number[];
  loiFactor: number[];
  proTabs: string[];
  markets: MarketRow[];
  iso: Record<string, string>;
  tabs: PriceTab[];
  /** Price grids: key → rows [loiLabel, price per IR band…]. */
  pools: Record<string, (string | number)[][]>;
  priceFactorApplied: { factor: number; date: string; note: string } | null;
  audiences: Record<string, DiyAudience>;
  settings: RateCardSettings;
  /** What the import could not carry over, for the Console Admin. */
  notes?: string[];
}

/** SampTrek's defaults for what the preview file does not carry (the preview's own defaults where it has them). */
export const DEFAULT_CATEGORY_UPLIFT: Record<string, number> = {
  'Basic Profile': 1, Demographics: 1, Geography: 1, Household: 1.5, Education: 1.5, Employment: 2.5, Income: 2,
  'Business & Professional': 2.5, Industry: 2.5, Lifestyle: 1.5, 'Technology & Devices': 1.5, Healthcare: 5,
  'Patient Profile': 4, 'Caregiver Profile': 3, 'Teen Profile': 1.5, Other: 1.5,
};
export const DEFAULT_SETTINGS: Omit<RateCardSettings, 'categoryUplift' | 'attributeUplift'> = {
  benchmark: { percentOfGrid: 72, targetingWeight: 100, globalFloor: 2, maxDiscount: 35, maxCpi: 500, showToClients: false },
  quota: { softEfficiency: 0.9, hardEfficiency: 0.75, interlockEfficiency: 0.65, softUplift: 1, hardUplift: 3, interlockUplift: 5, quotaUpliftCap: 15, customUplift: 4, maxTargetingUplift: 40, maxAttributes: 15, maxCells: 200, irTargetingWeight: 25 },
  loi: { min: 1, max: 60, default: 15 },
  ir: { min: 1, max: 100, default: 30 },
  feasibility: { edgeRatio: 1.25, belowOnePctUplift: 1.3, pressureAt: 70, pressureUplift: 8, overUplift: 15, maxDays: 45, lowWarnBelow: 30, minDays: 2, setupDays: 2, daysToReachAll: 12, lowIrBelow: 10, lowIrExtraDays: 3 },
  launch: { softMin: 10, softMax: 100, softDefaultPct: 10, softNeedsApproval: true, hardNeedsApproval: true, requireSoftFirst: false, maxBatches: 12, minBatch: 10, autoReleasePct: 80 },
  currencies: [{ code: 'USD', symbol: '$', rate: 1, active: true }],
  rules: [],
};

type Node = acorn.Node & Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const SKIP = Symbol('not a literal');

/** The value of a literal expression, or SKIP. Never runs code. */
function literal(n: Node | null | undefined): unknown {
  if (!n) return SKIP;
  switch (n.type) {
    case 'Literal': return n.regex ? SKIP : n.value;
    case 'TemplateLiteral': return n.expressions.length ? SKIP : n.quasis.map((q: Node) => q.value.cooked).join('');
    case 'UnaryExpression': {
      const v = literal(n.argument);
      if (n.operator === '!' && typeof v === 'number') return !v; // minifiers write true/false as !0 / !1
      if (n.operator === '-' && typeof v === 'number') return -v;
      return SKIP;
    }
    case 'ArrayExpression': {
      const out: unknown[] = [];
      for (const e of n.elements) { const v = literal(e); if (v === SKIP) return SKIP; out.push(v); }
      return out;
    }
    case 'ObjectExpression': {
      const out: Record<string, unknown> = {};
      for (const p of n.properties) {
        if (p.type !== 'Property' || p.computed || p.kind !== 'init') return SKIP;
        const key = p.key.type === 'Identifier' ? p.key.name : String(p.key.value);
        const v = literal(p.value);
        if (v === SKIP) return SKIP;
        out[key] = v;
      }
      return out;
    }
    case 'CallExpression': {
      // JSON.parse('…') / JSON.parse(`…`) of a constant string.
      const c = n.callee;
      if (c.type === 'MemberExpression' && c.object.name === 'JSON' && c.property.name === 'parse' && n.arguments.length === 1) {
        const s = literal(n.arguments[0]);
        if (typeof s !== 'string') return SKIP;
        try { return JSON.parse(s); } catch { return SKIP; }
      }
      return SKIP;
    }
    default: return SKIP;
  }
}

/** Every top-level `const a = <literal>` (and object/array members referring to other names are skipped). */
function topLevelLiterals(code: string): { name: string; value: unknown; node: Node }[] {
  let ast: Node;
  try { ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'module' }) as Node; } catch { throw new RateCardFormatError('The page’s script could not be read.'); }
  const out: { name: string; value: unknown; node: Node }[] = [];
  for (const st of ast.body as Node[]) {
    if (st.type !== 'VariableDeclaration') continue;
    for (const d of st.declarations as Node[]) {
      if (d.id.type !== 'Identifier' || !d.init) continue;
      const value = literal(d.init);
      out.push({ name: d.id.name, value, node: d.init });
    }
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v); // eslint-disable-line @typescript-eslint/no-explicit-any
const num = (v: unknown, what: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new RateCardFormatError(`${what} is not a number.`);
  return v;
};

/** Reads the preview page. */
export function parseRateCardHtml(html: string): RateCardData {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!).sort((a, b) => b.length - a.length);
  if (!scripts.length) throw new RateCardFormatError('This page has no rate card in it.');
  const all = topLevelLiterals(scripts[0]!).filter((x) => x.value !== SKIP);
  const find = <T>(test: (v: unknown) => boolean): T | undefined => all.find((x) => test(x.value))?.value as T | undefined;

  const dataVersion = find<string>((v) => typeof v === 'string' && /^20\d\d\.\d{1,2}$/.test(v));
  const feasibility = find<{ irMidpoints: number[]; loiFactor: number[] }>((v) => isObj(v) && Array.isArray(v.irMidpoints) && Array.isArray(v.loiFactor));
  const markets = find<MarketRow[]>((v) => Array.isArray(v) && Array.isArray(v[0]) && v[0][0] === 'Global baseline');
  const tabs = find<PriceTab[]>((v) => Array.isArray(v) && v.length > 0 && v.every((t) => isObj(t) && typeof t.id === 'string' && Array.isArray(t.s) && Array.isArray(t.f)));
  const pools = find<Record<string, (string | number)[][]>>((v) => isObj(v) && Object.keys(v).length > 3 && Object.keys(v).every((k) => /^[0-9a-f]{6}$/.test(k)) && Object.values(v).every((g) => Array.isArray(g) && Array.isArray(g[0]) && typeof g[0][0] === 'string'));
  const irBands = find<string[]>((v) => Array.isArray(v) && v.length >= 5 && v.every((x) => typeof x === 'string' && /^\d+-\d+%$/.test(x)));
  const factor = find<{ factor: number; date: string; note: string }>((v) => isObj(v) && typeof v.factor === 'number' && typeof v.date === 'string');
  const diy = find<{ audiences: Record<string, DiyAudience>; iso: Record<string, string> }>((v) => isObj(v) && isObj(v.audiences) && isObj(v.iso));
  const settings = find<Record<string, any>>((v) => isObj(v) && isObj(v.benchmark) && isObj(v.quota) && isObj(v.feasibility) && isObj(v.launch)); // eslint-disable-line @typescript-eslint/no-explicit-any
  const proTabs = find<string[]>((v) => Array.isArray(v) && v.length > 0 && v.length <= 6 && v.every((x) => typeof x === 'string' && tabs?.some((t) => t.id === x)));
  const currency = find<string>((v) => typeof v === 'string' && /^[A-Z]{3}$/.test(v)) ?? 'USD';

  const missing = [
    !dataVersion && 'data version', !feasibility && 'IR midpoints and LOI factors', !markets && 'markets', !tabs && 'panels and segments',
    !pools && 'price grids', !irBands && 'IR bands', !diy && 'DIY audiences',
  ].filter(Boolean);
  if (missing.length) throw new RateCardFormatError(`This page is not a rate card SampTrek can read: no ${missing.join(', ')} found.`);

  // The preview's rules name its own attribute ids and panels, which SampTrek's catalogue does not use; only
  // rules on country, currency, LOI and IR carry over.
  const portable = new Set(['country', 'currency', 'loiMin', 'loiMax', 'irMin', 'irMax']);
  const rules = (Array.isArray(settings?.rules) ? settings!.rules : []) as PricingRule[];
  const kept = rules.filter((r) => Object.keys(r.when ?? {}).every((k) => portable.has(k)));
  const notes = rules.length > kept.length ? [`${rules.length - kept.length} pricing rule(s) in the file name the preview's own panels or attributes and were not imported: ${rules.filter((r) => !kept.includes(r)).map((r) => r.name).join('; ')}.`] : [];
  if (!settings) notes.push('The file has no benchmark, quota or launch settings; SampTrek defaults were used.');
  return normalise({
    notes,
    dataVersion: dataVersion!, currency, irBands: irBands!, irMidpoints: feasibility!.irMidpoints, loiFactor: feasibility!.loiFactor,
    proTabs: proTabs ?? ['b2b', 'hc', 'pt'], markets: markets!, iso: diy!.iso, tabs: tabs!, pools: pools!, priceFactorApplied: factor ?? null,
    audiences: diy!.audiences,
    settings: { ...DEFAULT_SETTINGS, ...pick(settings ?? {}, Object.keys(DEFAULT_SETTINGS)), rules: kept, categoryUplift: { ...DEFAULT_CATEGORY_UPLIFT }, attributeUplift: {} } as RateCardSettings,
  });
}

const pick = (o: Record<string, unknown>, keys: string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

/** Reads a SampTrek rate card export. */
export function parseRateCardJson(text: string): RateCardData {
  let v: unknown;
  try { v = JSON.parse(text); } catch { throw new RateCardFormatError('The file is not valid JSON.'); }
  const d = isObj(v) && isObj(v.data) ? v.data : v;
  if (!isObj(d) || d.format !== undefined && d.format !== 'samptrek-rate-card') throw new RateCardFormatError('The file is not a SampTrek rate card.');
  return normalise(d as unknown as RateCardData);
}

/** Settings added after a version was saved get their default (stored versions are never rewritten). */
export function withDefaults(d: RateCardData): RateCardData {
  const s = d.settings;
  const sections = ['benchmark', 'quota', 'loi', 'ir', 'feasibility', 'launch'] as const;
  if (sections.every((k) => Object.keys(DEFAULT_SETTINGS[k]).every((f) => f in ((s?.[k] ?? {}) as object)))) return d;
  return { ...d, settings: { ...s, ...Object.fromEntries(sections.map((k) => [k, { ...DEFAULT_SETTINGS[k], ...(s?.[k] ?? {}) }])) } as RateCardSettings };
}

/** Checks shape and numbers, fills defaults. Throws RateCardFormatError with the first problem. */
export function normalise(d: RateCardData): RateCardData {
  if (typeof d.dataVersion !== 'string' || !d.dataVersion.trim()) throw new RateCardFormatError('The rate card has no data version.');
  if (!Array.isArray(d.irBands) || !Array.isArray(d.irMidpoints) || d.irBands.length !== d.irMidpoints.length) throw new RateCardFormatError('IR bands and IR midpoints do not match.');
  d.irMidpoints.forEach((x, i) => num(x, `IR midpoint ${i + 1}`));
  if (!Array.isArray(d.loiFactor) || !d.loiFactor.length) throw new RateCardFormatError('The rate card has no LOI factors.');
  d.loiFactor.forEach((x, i) => num(x, `LOI factor ${i + 1}`));
  if (!Array.isArray(d.markets) || !d.markets.length) throw new RateCardFormatError('The rate card has no markets.');
  for (const m of d.markets) {
    if (!Array.isArray(m) || m.length < 5 || typeof m[0] !== 'string') throw new RateCardFormatError('A market row is not [name, region, multiplier, professional multiplier, feasibility].');
    num(m[2], `${m[0]} multiplier`); num(m[3], `${m[0]} professional multiplier`); num(m[4], `${m[0]} feasibility factor`);
  }
  if (!isObj(d.pools) || !Object.keys(d.pools).length) throw new RateCardFormatError('The rate card has no price grids.');
  for (const [k, g] of Object.entries(d.pools)) {
    if (g.length !== d.loiFactor.length) throw new RateCardFormatError(`Price grid ${k} has ${g.length} LOI rows; the rate card has ${d.loiFactor.length} LOI bands.`);
    for (const row of g) {
      if (row.length !== d.irBands.length + 1) throw new RateCardFormatError(`Price grid ${k}, row "${row[0]}": ${row.length - 1} prices for ${d.irBands.length} IR bands.`);
      row.slice(1).forEach((p) => num(p, `Price grid ${k}, row "${row[0]}"`));
    }
  }
  if (!Array.isArray(d.tabs) || !d.tabs.length) throw new RateCardFormatError('The rate card has no panels.');
  for (const t of d.tabs) for (const s of t.s) if (!d.pools[s.k]) throw new RateCardFormatError(`${t.name} · ${s.n} uses price grid ${s.k}, which is not in the file.`);
  if (!isObj(d.audiences) || !Object.keys(d.audiences).length) throw new RateCardFormatError('The rate card has no DIY audiences.');
  for (const [k, a] of Object.entries(d.audiences)) {
    if (!d.pools[a.pool]) throw new RateCardFormatError(`Audience ${a.name ?? k} uses price grid ${a.pool}, which is not in the file.`);
    num(a.universe, `${a.name ?? k} universe`);
  }
  const s = (d.settings ?? {}) as Partial<RateCardSettings>;
  d.settings = {
    ...DEFAULT_SETTINGS, ...s,
    benchmark: { ...DEFAULT_SETTINGS.benchmark, ...s.benchmark }, quota: { ...DEFAULT_SETTINGS.quota, ...s.quota },
    loi: { ...DEFAULT_SETTINGS.loi, ...s.loi }, ir: { ...DEFAULT_SETTINGS.ir, ...s.ir },
    feasibility: { ...DEFAULT_SETTINGS.feasibility, ...s.feasibility }, launch: { ...DEFAULT_SETTINGS.launch, ...s.launch },
    currencies: s.currencies?.length ? s.currencies : DEFAULT_SETTINGS.currencies,
    rules: Array.isArray(s.rules) ? s.rules : [],
    categoryUplift: { ...DEFAULT_CATEGORY_UPLIFT, ...s.categoryUplift }, attributeUplift: { ...s.attributeUplift },
  };
  d.iso = isObj(d.iso) ? d.iso : {};
  d.proTabs = Array.isArray(d.proTabs) ? d.proTabs : ['b2b', 'hc', 'pt'];
  d.currency = d.currency || 'USD';
  return d;
}

/** The LOI band index for a length of interview (minutes): 1-3, 4-6, 7-10, 11-15, … 56-60. */
export const loiIndex = (loi: number) => (loi <= 3 ? 0 : loi <= 6 ? 1 : Math.min(12, 2 + Math.ceil((Math.max(loi, 10) - 10) / 5)));
/** The IR band index for an incidence (%), bands 100-75 … 2-1. */
export const irIndex = (ir: number) => [75, 50, 30, 20, 15, 10, 7, 5, 3, 0].findIndex((t) => ir >= t);
