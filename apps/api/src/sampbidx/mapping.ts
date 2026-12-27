/**
 * How SampTrek projects look to SampBidx (docs/SAMPBIDX_INTEGRATION.md, "SampTrek Integration
 * Specification 1.0" parts 7 and 8). Pure functions, shared by the API answers and the events.
 */
import { config } from '../common/config';

/** SampTrek status → the word SampBidx groups by. CLOSED is "completed": closed only after the invoice. */
export const STATUS_WORDS: Record<string, string> = {
  DRAFT: 'new',
  TEST: 'testing',
  LIVE: 'in_progress',
  HOLD: 'on_hold',
  CLOSED: 'completed',
  INVOICED: 'closed',
};
export const STATUS_LIST = ['new', 'testing', 'in_progress', 'on_hold', 'completed', 'closed', 'cancelled'] as const;

export interface ViewProject {
  id: string;
  projectCode: string;
  name: string;
  status: string;
  bidReference: string | null;
  sampbidxBidId: string | null;
  sampbidxUrl?: string | null;
  rfqExternalId?: string | null;
  createdAt: Date;
  updatedAt: Date;
  syncChangedAt: Date | null;
  fieldStartAt: Date | null;
  fieldEndAt: Date | null;
  completedAt: Date | null;
  closedAt: Date | null;
  closureRemarks: string | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  deletedAt: Date | null;
  client: { name: string };
  projectManager: { name: string };
  countries: { targetCompletes: number; completes: number }[];
}

/** Fields to select for projectView. */
export const VIEW_SELECT = {
  id: true, projectCode: true, name: true, status: true, bidReference: true, sampbidxBidId: true, sampbidxUrl: true, rfqExternalId: true,
  createdAt: true, updatedAt: true, syncChangedAt: true, fieldStartAt: true, fieldEndAt: true,
  completedAt: true, closedAt: true, closureRemarks: true, cancelledAt: true, cancelReason: true, deletedAt: true,
  client: { select: { name: true } },
  projectManager: { select: { name: true } },
  countries: { select: { targetCompletes: true, completes: true } },
} as const;

/** Sum of completes over sum of targets, 0 to 100 (whole numbers). Null when there is no target. */
export function completionPercent(countries: { targetCompletes: number; completes: number }[]): number | null {
  const target = countries.reduce((a, c) => a + c.targetCompletes, 0);
  if (target <= 0) return null;
  const done = countries.reduce((a, c) => a + Math.min(c.completes, c.targetCompletes), 0);
  return Math.max(0, Math.min(100, Math.floor((done / target) * 100)));
}

export function statusWord(p: Pick<ViewProject, 'status' | 'cancelledAt' | 'deletedAt'>): string {
  if (p.cancelledAt || p.deletedAt) return 'cancelled';
  return STATUS_WORDS[p.status] ?? 'in_progress';
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function projectUrl(id: string) {
  return `${(config.webOrigins[0] ?? '').replace(/\/$/, '')}/projects/${id}`;
}

/** One project as SampBidx reads it (lists, single project and events). Empty dates are null. */
export function projectView(p: ViewProject) {
  const percent = completionPercent(p.countries);
  return {
    project_id: p.id,
    project_code: p.projectCode,
    project_name: p.name,
    client_name: p.client.name,
    sampbidx_bid_id: p.sampbidxBidId,
    bid_ref: p.bidReference,
    rfq_external_id: p.rfqExternalId ?? null,
    project_manager: { name: p.projectManager.name },
    created_at: p.createdAt.toISOString(),
    start_date: day(p.fieldStartAt),
    expected_completion_date: day(p.fieldEndAt),
    actual_completion_date: day(p.completedAt),
    status: statusWord(p),
    samptrek_status: p.deletedAt ? 'DELETED' : p.status,
    ...(percent === null ? {} : { completion_percent: percent }),
    closure_date: day(p.closedAt),
    closure_remarks: p.closureRemarks,
    cancelled_at: p.cancelledAt?.toISOString() ?? (p.deletedAt ? p.deletedAt.toISOString() : null),
    cancel_reason: p.cancelReason ?? (p.deletedAt ? 'Deleted in SampTrek' : null),
    project_url: projectUrl(p.id),
    updated_at: (p.syncChangedAt && p.syncChangedAt > p.createdAt ? p.syncChangedAt : p.createdAt).toISOString(),
  };
}
export type ProjectView = ReturnType<typeof projectView>;

// ---- Won bid body (specification part 7) ------------------------------------------------------

/** Language names SampBidx may send, to ISO 639-1 codes. A two-letter code is taken as it is. */
const LANGUAGES: Record<string, string> = {
  english: 'en', german: 'de', deutsch: 'de', french: 'fr', 'français': 'fr', spanish: 'es', 'español': 'es', italian: 'it', portuguese: 'pt',
  dutch: 'nl', swedish: 'sv', danish: 'da', norwegian: 'no', finnish: 'fi', polish: 'pl', czech: 'cs', slovak: 'sk', hungarian: 'hu', romanian: 'ro',
  bulgarian: 'bg', greek: 'el', turkish: 'tr', russian: 'ru', ukrainian: 'uk', arabic: 'ar', hebrew: 'he', hindi: 'hi', bengali: 'bn', tamil: 'ta',
  telugu: 'te', marathi: 'mr', gujarati: 'gu', kannada: 'kn', malayalam: 'ml', punjabi: 'pa', urdu: 'ur', chinese: 'zh', mandarin: 'zh', cantonese: 'zh',
  japanese: 'ja', korean: 'ko', thai: 'th', vietnamese: 'vi', indonesian: 'id', malay: 'ms', filipino: 'tl', tagalog: 'tl', croatian: 'hr', serbian: 'sr',
  slovenian: 'sl', estonian: 'et', latvian: 'lv', lithuanian: 'lt', persian: 'fa', farsi: 'fa', swahili: 'sw', afrikaans: 'af',
};
export function languageCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (/^[a-z]{2}(-[a-z]{2})?$/.test(s)) return s.slice(0, 2);
  return LANGUAGES[s] ?? LANGUAGES[s.split(/[\s(,/]/)[0] ?? ''] ?? null;
}

/** A market of a won bid, as stored on WonBid.countries. Missing values stay missing (never invented). */
export interface BidMarket {
  countryCode: string;
  sampleSize?: number;
  loiMinutes?: number;
  incidencePct?: number;
  cpi?: number;
  language?: string;
  languageName?: string;
  /** The market exists on the project. */
  created?: boolean;
}

const pick = (o: Record<string, unknown>, keys: string[]) => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return undefined;
};
const asNum = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v.replace(/[%,\s]/g, '')) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * Reads one country of the body. SampBidx sends `{ country, spec: { … } }` where spec holds the bid
 * form's values (sampleSize, loi, ir, languages, …); older and simpler shapes are accepted too.
 */
export function bidMarket(raw: Record<string, unknown>): BidMarket | null {
  const cc = String(pick(raw, ['country', 'countryCode', 'country_code']) ?? '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  const spec = { ...raw, ...((typeof raw.spec === 'object' && raw.spec) || (typeof raw.values === 'object' && raw.values) || {}) } as Record<string, unknown>;
  const langRaw = pick(spec, ['language', 'languageCode', 'language_code', 'languages', 'lang']);
  const langName = Array.isArray(langRaw) ? langRaw[0] : typeof langRaw === 'string' ? langRaw.split(/[,;/]/)[0] : undefined;
  const sample = asNum(pick(spec, ['sampleSize', 'sample_size', 'sample', 'n', 'completes', 'targetCompletes']));
  const loi = asNum(pick(spec, ['loi', 'loiMinutes', 'loi_minutes']));
  const ir = asNum(pick(spec, ['ir', 'irPercent', 'incidence', 'incidencePct', 'incidence_rate']));
  const cpi = asNum(pick(spec, ['cpi', 'sellCpi', 'sell_cpi', 'price', 'salesPrice']));
  const m: BidMarket = { countryCode: cc };
  if (sample) m.sampleSize = Math.round(sample);
  if (loi) m.loiMinutes = Math.max(1, Math.round(loi));
  if (ir) m.incidencePct = Math.min(100, Math.max(1, Math.round(ir)));
  if (cpi) m.cpi = Math.round(cpi * 100) / 100;
  const code = languageCode(langName);
  if (code) m.language = code;
  if (typeof langName === 'string' && langName.trim()) m.languageName = langName.trim().slice(0, 60);
  return m;
}

/** What a market still needs before it can exist on the project. Qualitative bids do not need IR or CPI. */
export function missingOf(m: BidMarket, qualitative: boolean): string[] {
  const out: string[] = [];
  if (!m.language) out.push(m.languageName ? `language (“${m.languageName}” not recognised)` : 'language');
  if (!m.sampleSize) out.push('sample size');
  if (!m.loiMinutes) out.push('LOI');
  if (!qualitative && !m.incidencePct) out.push('IR');
  if (!qualitative && m.cpi === undefined) out.push('CPI');
  return out;
}

export function needsAttention(markets: BidMarket[], qualitative: boolean): string[] {
  return markets.filter((m) => !m.created).flatMap((m) => {
    const miss = missingOf(m, qualitative);
    return miss.length ? [`${m.countryCode}: ${miss.join(', ')} ${miss.length === 1 ? 'is' : 'are'} missing`] : [];
  });
}
