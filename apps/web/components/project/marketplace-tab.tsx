'use client';
/**
 * Project → Marketplace (docs/MARKETPLACE.md). Build an audience on this project and see SampTrek's estimated CPI and
 * feasibility per market, as the user works.
 *
 * - Countries, completes, LOI and IR are the project's own markets (Overview tab); nothing is copied here.
 * - Attributes show their short name and answers only. The original panel question is never sent to this page.
 * - Every number is an estimate from SampTrek's own model; nothing here is a live count.
 * - The audience, quotas and own price are saved as you go. A confirmed price is frozen (approval snapshot); below the
 *   minimum it waits for an Admin. An approved price launches full, soft or batch as one sample request for Supply360.
 */
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2, Plus, Search, Sparkles, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { api, get } from '@/lib/api';
import { countryName, flag } from '@/lib/countries';

type Panel = 't2o' | 'mfr' | 'mho';
type Audience = 'cons' | 'b2b' | 'teen' | 'hcp' | 'pt' | 'cg' | 'tpt';
type QMode = 'target' | 'soft' | 'hard';
interface Sel { panel: Panel; key: string; chosen: string[]; name?: string | null; offered?: boolean; mode?: QMode; targets?: Record<string, number>; min?: Record<string, number>; max?: Record<string, number> }
interface Price { mode: 'auto' | 'manual'; cpi: Record<string, number> }
interface Market { id: string; countryCode: string; language: string; targetGroup: string | null; status: string; loi: number; ir: number; completes: number; included: boolean }
interface Tab { project: { id: string; name: string; projectCode: string; status: string }; markets: Market[]; draft: { audience: Audience; selections: Sel[]; excludedCountryIds: string[]; price: Price; updatedAt: string | null; nested?: Nested | null; template?: { id: string; name: string; edited: boolean } | null } }
/** Nested quotas: 2-3 exact-number attributes combined; cells = % per combination ("a:x|b:y", in keys order). */
interface Nested { keys: string[]; cells?: Record<string, number> }
interface ReadyMade { id: string; name: string; blurb: string; group: 'consumer' | 'b2b' | 'teen' | 'health'; audience: Audience; audienceName: string; restricted: boolean; locked: boolean; attributes: { name: string; restricted: boolean; answers: string[]; quota: string | null }[] }
interface AttrRow { panel: Panel; key: string; name: string; category: string; multiple: boolean; optionCount: number; restricted: boolean }
interface Answers { panel: Panel; key: string; name: string; category: string; multiple: boolean; list: boolean; total: number; byCountry: boolean; options: { label: string; value: string; sharePct: number }[] }
interface Line { label: string; amount: number }
interface QMarket { id: string; countryCode: string; completes: number; loi: number; ir: number; error: string | null; market?: string; recommendedCpi?: number; minimumCpi?: number; feasible?: number; status?: 'ok' | 'edge' | 'over' | 'none'; fieldDays?: number | null; targeting?: { key: string; name: string; incidencePct: number }[]; missing?: string[]; lines?: Line[]; warnings?: string[]; cpi?: number; belowMinimum?: boolean; cells?: { key: string; kind: 'hard' | 'soft'; label: string; target: number | null; capacity: number; ok: boolean }[] }
type Change = { kind: 'add_answer'; panel: Panel; key: string; value: string } | { kind: 'remove'; panel: Panel; key: string };
interface Quote {
  currency: string; rateCardVersion: number;
  totals: { completes: number; total: number; recommendedTotal: number; minimumTotal: number; averageCpi: number; averageRecommendedCpi: number; averageMinimumCpi: number; feasible: number; fieldDays: number | null; short: string[] };
  priceMode: 'auto' | 'manual'; approval: { needed: boolean; reasons: string[]; belowMinimum: string[] };
  launchSettings: { softDefaultPct: number; softNeedsApproval: boolean; requireSoftFirst: boolean; maxBatches: number; minBatch: number };
  markets: QMarket[];
  focus: { countryId: string; countryCode: string; funnel: { label: string; feasible: number }[]; tips: { text: string; gain: number; change: Change }[] } | null;
}

/** Colour per presentation category: background tint, ink and the gradient used on its badge. */
const CAT: Record<string, [string, string, string]> = {
  'Basic Profile': ['bg-indigo-50 dark:bg-indigo-500/15', 'text-indigo-700 dark:text-indigo-300', 'from-indigo-500 to-violet-500'],
  Demographics: ['bg-blue-50 dark:bg-blue-500/15', 'text-blue-700 dark:text-blue-300', 'from-blue-500 to-cyan-400'],
  Geography: ['bg-teal-50 dark:bg-teal-500/15', 'text-teal-700 dark:text-teal-300', 'from-teal-500 to-emerald-400'],
  Household: ['bg-emerald-50 dark:bg-emerald-500/15', 'text-emerald-700 dark:text-emerald-300', 'from-emerald-500 to-lime-400'],
  Education: ['bg-sky-50 dark:bg-sky-500/15', 'text-sky-700 dark:text-sky-300', 'from-sky-500 to-indigo-400'],
  Employment: ['bg-violet-50 dark:bg-violet-500/15', 'text-violet-700 dark:text-violet-300', 'from-violet-500 to-fuchsia-400'],
  Income: ['bg-amber-50 dark:bg-amber-500/15', 'text-amber-700 dark:text-amber-300', 'from-amber-500 to-orange-400'],
  'Business & Professional': ['bg-purple-50 dark:bg-purple-500/15', 'text-purple-700 dark:text-purple-300', 'from-purple-500 to-indigo-500'],
  Industry: ['bg-fuchsia-50 dark:bg-fuchsia-500/15', 'text-fuchsia-700 dark:text-fuchsia-300', 'from-fuchsia-500 to-pink-400'],
  Lifestyle: ['bg-orange-50 dark:bg-orange-500/15', 'text-orange-700 dark:text-orange-300', 'from-orange-500 to-amber-400'],
  'Technology & Devices': ['bg-cyan-50 dark:bg-cyan-500/15', 'text-cyan-700 dark:text-cyan-300', 'from-cyan-500 to-blue-500'],
  Healthcare: ['bg-rose-50 dark:bg-rose-500/15', 'text-rose-700 dark:text-rose-300', 'from-rose-500 to-pink-400'],
  'Patient Profile': ['bg-pink-50 dark:bg-pink-500/15', 'text-pink-700 dark:text-pink-300', 'from-pink-500 to-rose-400'],
  'Caregiver Profile': ['bg-red-50 dark:bg-red-500/15', 'text-red-700 dark:text-red-300', 'from-red-500 to-orange-400'],
  'Teen Profile': ['bg-lime-50 dark:bg-lime-500/15', 'text-lime-700 dark:text-lime-300', 'from-lime-500 to-emerald-400'],
  Other: ['bg-slate-100 dark:bg-slate-500/15', 'text-slate-700 dark:text-slate-300', 'from-slate-500 to-slate-400'],
};
const cat = (c: string) => CAT[c] ?? CAT.Other!;
const STATUS: Record<string, [string, string]> = {
  ok: ['On track', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'],
  edge: ['Tight', 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200'],
  over: ['Not enough people', 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'],
  none: ['Too narrow', 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'],
};
const AUD_ICON: Record<Audience, string> = { cons: '🛒', b2b: '💼', teen: '🎧', hcp: '🩺', pt: '💊', cg: '🤝', tpt: '🧸' };
const money = (v: number, c = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: v >= 1000 ? 0 : 2 }).format(v);
const int = (v: number) => Math.round(v).toLocaleString('en-US');

/** Animates a number towards its new value (off when the person or the app asks for less motion). */
function useCountUp(value: number) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const still = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'essential');
    if (still || from.current === value) { from.current = value; setShown(value); return; }
    const start = performance.now(), a = from.current, b = value, ms = 650;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms), e = 1 - Math.pow(1 - k, 3);
      setShown(a + (b - a) * e);
      if (k < 1) raf = requestAnimationFrame(step); else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); from.current = b; };
  }, [value]);
  return shown;
}

function Kpi({ label, value, format, note, tone }: { label: string; value: number | null; format: (v: number) => string; note: string; tone?: 'ok' | 'warn' }) {
  const v = useCountUp(value ?? 0);
  return (
    <div className="mk-glass mk-tilt rounded-2xl p-4">
      <div className="text-xs text-blue-100/90">{label}</div>
      <div className="mt-1 text-[28px] font-extrabold leading-tight tracking-tight tabular-nums">{value == null ? '—' : format(v)}</div>
      <div className={clsx('text-xs', tone === 'ok' ? 'font-semibold text-emerald-300' : tone === 'warn' ? 'font-semibold text-amber-300' : 'text-blue-100/80')}>{note}</div>
    </div>
  );
}

function StepNo({ n }: { n: number }) {
  return <span className="mr-3 inline-grid h-7 w-7 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-cyan-400 text-xs font-bold text-white shadow-md shadow-blue-500/30">{n}</span>;
}

export function MarketplaceTab({ projectId, editable, openOverview }: { projectId: string; editable: boolean; openOverview: () => void }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const [audiences, setAudiences] = useState<{ key: Audience; name: string; description: string; available: boolean }[]>([]);
  const [rateCard, setRateCard] = useState(true);
  const [audience, setAudience] = useState<Audience>('cons');
  const [sels, setSels] = useState<Sel[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [price, setPrice] = useState<Price>({ mode: 'auto', cpi: {} });
  const [nested, setNested] = useState<Nested | null>(null);
  const [answers, setAnswers] = useState<Record<string, Answers>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [step, setStep] = useState<'audience' | 'price'>('audience');
  const [error, setError] = useState<unknown>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const loaded = useRef(false);
  const asking = useRef(new Set<string>());
  const [ready, setReady] = useState<ReadyMade[]>([]);
  const [fromTpl, setFromTpl] = useState<{ id: string; name: string; edited: boolean } | null>(null);
  const [leftOut, setLeftOut] = useState<string[]>([]);

  useEffect(() => {
    Promise.all([get<Tab>(`/projects/${projectId}/marketplace`), get<{ audiences: typeof audiences; rateCard: boolean }>('/marketplace/audiences')])
      .then(([t, a]) => {
        setTab(t); setAudiences(a.audiences); setRateCard(a.rateCard);
        setAudience(t.draft.audience); setSels(t.draft.selections.filter((s) => s.offered !== false)); setExcluded(t.draft.excludedCountryIds); setPrice(t.draft.price ?? { mode: 'auto', cpi: {} });
        setNested(t.draft.nested ?? null);
        setFromTpl(t.draft.template ?? null);
        loaded.current = true;
      })
      .catch(setError);
    get<{ items: ReadyMade[] }>('/marketplace/templates').then((x) => setReady(x.items)).catch(() => setReady([]));
  }, [projectId]);

  /** "Use this audience": the server copies the ready-made audience into this project's draft; the page takes the copy. */
  const applyReady = async (r: ReadyMade) => {
    if (sels.length && !confirm(`Replace the attributes you picked with "${r.name}"? Your markets and price stay.`)) return false;
    try {
      const t = await api<Tab & { leftOut: string[] }>(`/projects/${projectId}/marketplace/template`, { method: 'POST', json: { templateId: r.id } });
      setAudience(t.draft.audience); setSels(t.draft.selections.filter((s) => s.offered !== false)); setFromTpl(t.draft.template ?? null); setLeftOut(t.leftOut); setNested(t.draft.nested ?? null);
      return true;
    } catch (e) { setError(e); return false; }
  };

  const body = useMemo(() => ({ audience, selections: sels.map(({ panel, key, chosen, mode, targets, min, max }) => ({ panel, key, chosen, mode, targets, min, max })), excludedCountryIds: excluded, price, nested: fitNested(sels, nested) }), [audience, sels, excluded, price, nested]);
  const included = tab?.markets.filter((m) => !excluded.includes(m.id)) ?? [];
  const firstCountry = included[0]?.countryCode;

  // Answers of each chosen attribute per country: some differ by country (income bands), and are picked per market.
  const loadAnswers = useCallback((s: { panel: Panel; key: string }, country?: string, q?: string) => {
    const p = new URLSearchParams({ audience });
    if (country) p.set('country', country);
    if (q) p.set('q', q);
    return get<Answers>(`/marketplace/attributes/${s.panel}/${encodeURIComponent(s.key)}?${p}`).then((a) => { if (!q) setAnswers((x) => ({ ...x, [`${s.panel}:${s.key}:${country ?? ''}`]: a })); return a; });
  }, [audience]);
  useEffect(() => {
    sels.forEach((s) => {
      const k = `${s.panel}:${s.key}:${firstCountry ?? ''}`;
      if (!answers[k] && !asking.current.has(k)) { asking.current.add(k); loadAnswers(s, firstCountry).catch(() => asking.current.delete(k)); }
    });
  }, [sels, answers, loadAnswers, firstCountry]);
  useEffect(() => { setAnswers({}); asking.current.clear(); }, [audience]);

  // Live price as the user works, and the draft saved shortly after each change.
  useEffect(() => {
    if (!loaded.current) return;
    if (!rateCard || !included.length) { setQuote(null); return; }
    setQuoting(true);
    const t = setTimeout(() => {
      api<Quote>(`/projects/${projectId}/marketplace/quote`, { method: 'POST', json: body })
        .then((q) => { setQuote(q); setQuoteError(null); }).catch(setQuoteError).finally(() => setQuoting(false));
    }, 350);
    return () => clearTimeout(t);
  }, [body, projectId, rateCard, included.length]);
  useEffect(() => {
    if (!loaded.current || !editable) return;
    setSaving('saving');
    const t = setTimeout(() => {
      api<Tab>(`/projects/${projectId}/marketplace`, { method: 'PUT', json: body }).then((t) => { setSaving('saved'); setFromTpl(t.draft.template ?? null); }).catch((e) => { setSaving('idle'); setError(e); });
    }, 800);
    return () => clearTimeout(t);
  }, [body, projectId, editable]);

  if (error && !tab) return <ErrorBox error={error} />;
  if (!tab) return <Loading label="Opening the Marketplace" />;

  const audName = audiences.find((a) => a.key === audience)?.name ?? '';
  const toggle = (s: Sel, value: string) => setSels((all) => all.map((x) => (x === s ? { ...x, chosen: x.chosen.includes(value) ? x.chosen.filter((v) => v !== value) : [...x.chosen, value] } : x)));
  const add = (a: { panel: Panel; key: string; name: string }) => setSels((all) => (all.some((x) => x.key === a.key) ? all : [...all, { panel: a.panel, key: a.key, chosen: [], name: a.name }]));
  const remove = (key: string) => setSels((all) => all.filter((x) => x.key !== key));
  const apply = (c: Change) => {
    if (c.kind === 'remove') remove(c.key);
    else setSels((all) => all.map((x) => (x.key === c.key ? { ...x, chosen: [...new Set([...x.chosen, c.value])] } : x)));
  };
  const totals = quote?.totals;
  const short = totals?.short.length ?? 0;
  const labelOf = (s: Sel, v: string) => Object.entries(answers).filter(([k]) => k.startsWith(`${s.panel}:${s.key}:`)).flatMap(([, a]) => a.options).find((o) => o.value === v)?.label ?? v;
  const filters = sels.filter((s) => s.chosen.length);
  const summary = `${int(included.reduce((a, m) => a + m.completes, 0))} ${audName.toLowerCase() || 'people'} in ${included.map((m) => countryName(m.countryCode)).join(', ').replace(/, ([^,]*)$/, ' and $1') || 'no market yet'}${filters.length ? `, where ${filters.map((s) => `${(s.name ?? s.key).toLowerCase()} is ${s.chosen.map((v) => labelOf(s, v)).join(' or ')}`).join(', and ')}` : ', anyone in this audience'}.`;

  return (
    <div className="mk-root -mx-1 space-y-5">
      {/* Hero: the live numbers for the whole project. */}
      <section className="mk-hero relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-blue-900/20">
        <span aria-hidden className="mk-orb left-[-60px] top-[-80px] h-56 w-56 bg-cyan-400/40" />
        <span aria-hidden className="mk-orb mk-orb-2 bottom-[-90px] right-[12%] h-64 w-64 bg-violet-500/40" />
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-100"><Sparkles className="h-4 w-4" /> Marketplace</div>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Build your audience</h2>
            <p className="mt-1 max-w-xl text-sm text-blue-100/90">Pick who you want, see the price and how many people you can likely reach, straight away.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-blue-100" aria-live="polite">
            {quoting ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Updating</> : saving === 'saving' ? 'Saving…' : saving === 'saved' ? <><Check className="h-3.5 w-3.5" /> Saved</> : null}
          </div>
        </div>
        <div className="relative mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Total" value={totals ? totals.total : null} format={(v) => money(v, quote?.currency)} note={`${int(totals?.completes ?? 0)} completes`} />
          <Kpi label="Price per complete (CPI)" value={totals ? totals.averageCpi : null} format={(v) => money(v, quote?.currency)} note="SampTrek recommended" />
          <Kpi label="People we can likely reach" value={totals ? totals.feasible : null} format={int} note={!totals ? 'Estimate' : short ? `${short} ${short === 1 ? 'market is' : 'markets are'} tight` : 'Enough people in every market'} tone={!totals ? undefined : short ? 'warn' : 'ok'} />
          <Kpi label="Field time" value={totals?.fieldDays ?? null} format={(v) => `~${Math.round(v)} days`} note="Estimate, not a live count" />
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Steps">
          {([['audience', '1', 'Audience'], ['price', '2', 'Price & launch']] as const).map(([k, n, l]) => (
            <button key={k} role="tab" aria-selected={step === k} onClick={() => setStep(k)} className={clsx('flex min-h-[40px] items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-sm font-semibold transition', step === k ? 'bg-white text-blue-900 shadow-lg' : 'bg-white/10 text-blue-50 hover:bg-white/20')}>
              <span className={clsx('grid h-7 w-7 place-items-center rounded-full text-xs', step === k ? 'bg-blue-600 text-white' : 'bg-white/20')}>{n}</span>{l}
            </button>
          ))}
        </div>
      </section>

      {!rateCard && <div role="alert" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">Pricing is not set up yet: the Super Admin has not activated a rate card. You can still build the audience.</div>}
      {!!quoteError && <ErrorBox error={quoteError} />}
      {!!error && <ErrorBox error={error} />}

      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[999_1_560px] space-y-5">
          {step === 'audience' ? (
            <>
              {editable && !!ready.length && <ReadyMadePicker items={ready} current={fromTpl} onUse={applyReady} />}
              {fromTpl && (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm text-violet-900 dark:border-violet-500/30 dark:bg-violet-500/10 dark:text-violet-200">
                  <Sparkles className="h-4 w-4" /> From: <strong>{fromTpl.name}</strong>{fromTpl.edited && <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs font-semibold dark:bg-white/10">edited</span>}
                  <span className="text-xs opacity-80">This project has its own copy. Change anything below.</span>
                  {!!leftOut.length && <span className="w-full text-xs text-amber-800 dark:text-amber-300">Not offered any more, so left out: {leftOut.join(', ')}</span>}
                </div>
              )}
              <section className="mk-card mk-rise p-5">
                <h3 className="flex items-center text-lg font-bold"><StepNo n={1} />Who do you want to reach?</h3>
                <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2.5">
                  {audiences.map((a) => (
                    <button key={a.key} disabled={!editable || !a.available} onClick={() => { if (a.key !== audience) { setAudience(a.key); setSels([]); } }}
                      className={clsx('mk-tilt group rounded-2xl border-2 p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50', audience === a.key ? 'border-blue-600 bg-gradient-to-br from-blue-50 to-cyan-50 shadow-lg shadow-blue-500/15 dark:from-blue-500/15 dark:to-cyan-500/10' : 'border-line bg-panel hover:border-blue-400')}>
                      <div className="flex items-center gap-2"><span aria-hidden className="text-lg">{AUD_ICON[a.key]}</span><span className="text-sm font-bold">{a.name}</span>{audience === a.key && <Check className="ml-auto h-4 w-4 text-blue-600" />}</div>
                      <div className="mt-1 text-xs text-muted">{a.available ? a.description : 'Not set up yet'}</div>
                    </button>
                  ))}
                </div>
              </section>

              <section className="mk-card mk-rise p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center text-lg font-bold"><StepNo n={2} />Where, and how many people?</h3>
                  <button className="text-sm font-medium text-brand hover:underline" onClick={openOverview}>Change countries, completes, LOI or IR in Overview</button>
                </div>
                <p className="mt-1 text-xs text-muted">These are this project&apos;s own markets. Untick a market to leave it out of the Marketplace.</p>
                {!tab.markets.length ? (
                  <div className="mt-4 rounded-xl bg-sunken p-4 text-sm">This project has no markets yet. <button className="font-medium text-brand hover:underline" onClick={openOverview}>Add one in Overview</button>.</div>
                ) : (
                  <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
                    {tab.markets.map((m) => {
                      const on = !excluded.includes(m.id);
                      const q = quote?.markets.find((x) => x.id === m.id);
                      return (
                        <label key={m.id} className={clsx('mk-tilt block cursor-pointer rounded-2xl border-2 p-3 transition', on ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-500/10' : 'border-line bg-panel opacity-80')}>
                          <div className="flex items-center gap-2 text-sm font-semibold">
                            <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={on} disabled={!editable} onChange={() => setExcluded((x) => (on ? [...x, m.id] : x.filter((y) => y !== m.id)))} />
                            <span className="flag mr-0.5" aria-hidden>{flag(m.countryCode)}</span>{countryName(m.countryCode)}
                          </div>
                          {(m.targetGroup || tab.markets.filter((x) => x.countryCode === m.countryCode).length > 1) && <div className="mt-0.5 text-xs text-muted">{[m.language, m.targetGroup].filter(Boolean).join(' · ')}</div>}
                          <div className="mt-2 grid grid-cols-3 gap-1 text-center text-xs">
                            <div className="rounded-lg bg-panel/80 p-1.5"><div className="font-bold tabular-nums">{int(m.completes)}</div><div className="text-muted">completes</div></div>
                            <div className="rounded-lg bg-panel/80 p-1.5"><div className="font-bold">{m.loi} min</div><div className="text-muted">length</div></div>
                            <div className="rounded-lg bg-panel/80 p-1.5"><div className="font-bold">{m.ir}%</div><div className="text-muted">qualify</div></div>
                          </div>
                          {on && q && <div className="mt-2 flex items-center justify-between text-xs">{q.error ? <span className="text-bad">{q.error}</span> : <><span className={clsx('rounded-full px-2 py-0.5 font-semibold', STATUS[q.status ?? 'ok']![1])}>{STATUS[q.status ?? 'ok']![0]}</span><span className="font-semibold tabular-nums">{money(q.recommendedCpi ?? 0, quote?.currency)} each</span></>}</div>}
                          {on && !!q?.missing?.length && <div className="mt-1.5 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-200">No answer picked here for {q.missing.join(', ')}</div>}
                        </label>
                      );
                    })}
                  </div>
                )}
                <p className="mt-3 text-xs text-muted">Length = how long one person takes (LOI). Qualify = of 100 people who start, how many qualify (IR).</p>
              </section>

              <section className="mk-card mk-rise p-5">
                <h3 id="mk-who-exactly" className="flex scroll-mt-4 items-center text-lg font-bold"><StepNo n={3} />Who exactly? <span className="ml-2 text-sm font-normal text-muted">(optional)</span></h3>
                <div className="mt-4 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-indigo-50 to-cyan-50 p-4 dark:border-blue-500/30 dark:from-blue-500/10 dark:via-indigo-500/10 dark:to-cyan-500/10">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">In simple words</div>
                  <div className="mt-1 text-[15px] leading-relaxed">{summary}</div>
                </div>

                {sels.map((s) => <Chosen key={s.key} s={s} update={(next) => setSels((all) => all.map((x) => (x.key === s.key ? next : x)))} answers={answers} countries={[...new Set(included.map((m) => m.countryCode))]} editable={editable} toggle={toggle} remove={remove} load={loadAnswers} reach={quote?.markets.find((m) => m.countryCode === firstCountry)?.targeting?.find((t) => t.key === s.key)?.incidencePct} />)}

                {sels.filter((s) => s.mode === 'hard' && s.chosen.length).length >= 2 && (
                  <NestedQuotas sels={sels} nested={fitNested(sels, nested)} setNested={setNested} labelOf={labelOf} editable={editable} completes={included.reduce((a, m) => a + m.completes, 0)} />
                )}

                {editable && <Browser audience={audience} chosen={sels.map((s) => s.key)} add={add} />}
              </section>
            </>
          ) : (
            <PriceStep quote={quote} tab={tab} excluded={excluded} price={price} setPrice={setPrice} editable={editable} flush={() => api(`/projects/${projectId}/marketplace`, { method: 'PUT', json: body })} />
          )}

          {/* Always in view: the total, the state of the audience and the next step. */}
          <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-4 rounded-2xl bg-slate-900/95 px-5 py-3 text-white shadow-2xl shadow-slate-900/30 backdrop-blur">
            {step === 'price' && <button onClick={() => setStep('audience')} className="flex min-h-[44px] items-center gap-1 rounded-xl border border-white/25 px-3 text-sm hover:bg-white/10"><ArrowLeft className="h-4 w-4" /> Back</button>}
            <div className="min-w-[200px] flex-1">
              <div className="text-lg font-extrabold tabular-nums">{totals ? money(totals.total, quote?.currency) : '—'} <span className="text-sm font-medium text-slate-300">· {int(totals?.completes ?? 0)} completes · {totals ? money(totals.averageCpi, quote?.currency) : '—'} each</span></div>
              <div className={clsx('text-xs font-semibold', short ? 'text-amber-300' : 'text-emerald-300')}>{!totals ? 'Pick an audience to see the price' : short ? `Heads up: ${totals.short.map((id) => countryName(tab.markets.find((m) => m.id === id)?.countryCode ?? '')).join(' and ')} may not have enough people` : `Looks good: enough people in every market${totals.fieldDays ? ` · about ${totals.fieldDays} days` : ''}`}</div>
            </div>
            {step === 'audience'
              ? <button onClick={() => setStep('price')} className="flex min-h-[44px] items-center gap-2 rounded-xl bg-white px-5 text-sm font-bold text-blue-900 shadow-lg transition hover:-translate-y-0.5">Next: Price &amp; launch <ArrowRight className="h-4 w-4" /></button>
              : <span className="text-xs text-slate-300">Confirm the price and launch below</span>}
          </div>
        </div>

        <aside className="flex min-w-0 max-w-[420px] flex-[1_1_320px] flex-col gap-4">
          <Funnel quote={quote} audience={audName} />
          {!!quote?.focus?.tips.length && (
            <section className="mk-card mk-rise border-blue-200 bg-gradient-to-b from-blue-50/80 to-panel p-4 dark:border-blue-500/30 dark:from-blue-500/10">
              <h3 className="flex items-center gap-2 text-sm font-bold"><Users className="h-4 w-4 text-blue-600" />Need more people? Try this</h3>
              <ul className="mt-3 space-y-2">
                {quote.focus.tips.map((t) => (
                  <li key={t.text} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3">
                    <div className="text-sm">{t.text}<div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">+{int(t.gain)} in {countryName(quote.focus!.countryCode)}</div></div>
                    {editable && <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={() => apply(t.change)}>Apply</button>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {quote?.focus && <PriceBuild m={quote.markets.find((x) => x.id === quote.focus!.countryId)} currency={quote.currency} />}
          <p className="px-1 text-xs text-muted">All numbers are SampTrek&apos;s estimates (rate card version {quote?.rateCardVersion ?? '—'}), not live panel counts.</p>
        </aside>
      </div>
    </div>
  );
}

/** One chosen attribute: its answers as pills with the share of people giving each. */
function Chosen({ s, update, answers, countries, editable, toggle, remove, load, reach }: { s: Sel; update: (s: Sel) => void; answers: Record<string, Answers>; countries: string[]; editable: boolean; toggle: (s: Sel, v: string) => void; remove: (k: string) => void; load: (s: { panel: Panel; key: string }, country?: string, q?: string) => Promise<Answers>; reach?: number }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Answers['options'] | null>(null);
  const [country, setCountry] = useState<string | undefined>(countries[0]);
  useEffect(() => { if (!country || !countries.includes(country)) setCountry(countries[0]); }, [countries, country]);
  const first = answers[`${s.panel}:${s.key}:${countries[0] ?? ''}`];
  const a = answers[`${s.panel}:${s.key}:${country ?? ''}`] ?? first;
  // Answers that differ by country are read for every market at once, so a pick made in one shows only there.
  const asked = useRef(new Set<string>());
  useEffect(() => { if (first?.byCountry) countries.forEach((c) => { if (!answers[`${s.panel}:${s.key}:${c}`] && !asked.current.has(c)) { asked.current.add(c); load(s, c).catch(() => asked.current.delete(c)); } }); }, [first?.byCountry, countries, answers, s, load]);
  const tint = cat(a?.category ?? 'Other');
  useEffect(() => {
    if (!a?.list || !q.trim()) { setFound(null); return; }
    const t = setTimeout(() => load(s, country, q.trim()).then((r) => setFound(r.options)).catch(() => setFound([])), 300);
    return () => clearTimeout(t);
  }, [q, a?.list, s, load, country]);
  const [sort, setSort] = useState<'file' | 'az' | 'share'>('file');
  const [all, setAll] = useState(false);
  const FIRST = 12;
  const shown = found ?? a?.options.slice(0, a.list ? 24 : 1000) ?? [];
  // Short lists are searched here; long lists (cities, job roles) on the server.
  const needle = q.trim().toLowerCase();
  const visible = useMemo(() => {
    let v = a?.list ? shown : shown.filter((o) => !needle || o.label.toLowerCase().includes(needle));
    if (sort === 'az') v = [...v].sort((x, y) => x.label.localeCompare(y.label));
    if (sort === 'share') v = [...v].sort((x, y) => y.sharePct - x.sharePct);
    return v;
  }, [shown, needle, sort, a?.list]);
  const list = all || needle ? visible : visible.slice(0, FIRST);
  const rest = all || needle ? 0 : visible.length - list.length;
  // A share is worth showing only when answers differ; the same % on every answer is noise.
  const shares = shown.map((o) => Math.round(o.sharePct));
  const showShare = shares.length > 1 && Math.max(...shares) - Math.min(...shares) >= 2;
  const labelOf = (v: string) => [...shown, ...Object.values(answers).flatMap((x) => x.options)].find((o) => o.value === v)?.label ?? v;
  // Answers picked in another country's list are kept, and shown only there.
  const elsewhere = first?.byCountry ? new Set(Object.entries(answers).filter(([k]) => k.startsWith(`${s.panel}:${s.key}:`) && !k.endsWith(`:${country ?? ''}`)).flatMap(([, x]) => x.options.map((o) => o.value))) : new Set<string>();
  // Ticked answers for the market on screen (answers picked in another country's list stay, shown there).
  const chips = s.chosen.filter((v) => !elsewhere.has(v) || shown.some((o) => o.value === v));
  const pickedIn = (c: string) => { const x = answers[`${s.panel}:${s.key}:${c}`]; return x ? s.chosen.filter((v) => x.options.some((o) => o.value === v)).length : null; };
  return (
    <div className="mk-rise mt-4 border-t border-line pt-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden className={clsx('grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br text-sm font-extrabold text-white shadow-md', tint[2])}>{(s.name ?? a?.name ?? s.key)[0]?.toUpperCase()}</span>
          <div><div className="font-bold">{s.name ?? a?.name ?? s.key}</div><div className="text-xs text-muted">{a ? `${a.total.toLocaleString('en-US')} answers · ${a.multiple ? 'people with any one you tick count' : 'tick one or more'}` : 'Loading answers…'}</div></div>
        </div>
        <div className="flex items-center gap-2">
          {reach != null && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">{Math.round(reach)}% match</span>}
          {editable && <button onClick={() => remove(s.key)} aria-label={`Remove ${s.name ?? s.key}`} className="grid h-9 w-9 place-items-center rounded-xl bg-sunken text-muted hover:text-ink"><X className="h-4 w-4" /></button>}
        </div>
      </div>
      {first?.byCountry && countries.length > 1 && (
        <div className="mt-3">
          <div className="text-xs text-muted">The answers differ by country. Pick them for each market:</div>
          <div className="mt-1.5 flex flex-wrap gap-1.5" role="tablist" aria-label={`${s.name} by country`}>
            {countries.map((c) => {
              const n = pickedIn(c);
              return (
                <button key={c} role="tab" aria-selected={country === c} onClick={() => setCountry(c)} className={clsx('flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold', country === c ? 'border-blue-600 bg-blue-600 text-white' : 'border-line bg-panel')}>
                  <span className="flag" aria-hidden>{flag(c)}</span>{countryName(c)}
                  {n === 0 && s.chosen.length > 0 ? <span className="rounded-full bg-amber-400 px-1.5 text-[10px] text-amber-950">pick</span> : n ? <span className={clsx('rounded-full px-1.5 text-[10px]', country === c ? 'bg-white/25' : 'bg-blue-100 text-blue-800')}>{n}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {a && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <input className="input pl-9" placeholder={`Search ${a.total.toLocaleString('en-US')} answers`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${s.name} answers`} />
          </div>
          {!a.list && <div role="radiogroup" aria-label="Sort answers" className="flex overflow-hidden rounded-xl border border-line text-xs font-semibold">
            {([['file', 'As asked'], ['az', 'A–Z'], ['share', 'Most people']] as const).map(([k, l]) => <button key={k} role="radio" aria-checked={sort === k} onClick={() => setSort(k)} className={clsx('min-h-[36px] px-3', sort === k ? 'bg-blue-600 text-white' : 'bg-panel hover:bg-sunken')}>{l}</button>)}
          </div>}
          {editable && !a.list && visible.length > 1 && <button className="min-h-[36px] rounded-xl px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10" onClick={() => update({ ...s, chosen: [...new Set([...s.chosen, ...visible.map((o) => o.value)])] })}>Select all{q ? ' shown' : ''}</button>}
          {editable && chips.length > 0 && <button className="min-h-[36px] rounded-xl px-3 text-xs font-semibold text-muted hover:bg-sunken hover:text-ink" onClick={() => update({ ...s, chosen: chips.length === s.chosen.length ? [] : s.chosen.filter((v) => !chips.includes(v)) })}>Clear</button>}
          <span className="ml-auto text-xs font-semibold text-muted">{chips.length ? `${chips.length} selected` : 'Nothing ticked = everyone'}</span>
        </div>
      )}
      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Selected answers">
          {chips.map((v) => (
            <span key={v} className="inline-flex max-w-full items-center gap-1 rounded-full bg-blue-600 py-1 pl-3 pr-1 text-xs font-semibold text-white">
              <span className="truncate">{labelOf(v)}</span>
              {editable && <button onClick={() => toggle(s, v)} aria-label={`Remove ${labelOf(v)}`} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/25"><X className="h-3 w-3" /></button>}
            </span>
          ))}
        </div>
      )}
      <div className={clsx('mt-3 grid gap-1 sm:grid-cols-2 lg:grid-cols-3', all && 'max-h-[420px] overflow-y-auto pr-1')}>
        {list.map((o) => {
          const on = s.chosen.includes(o.value);
          return (
            <label key={o.value} className={clsx('flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm transition', on ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10' : 'border-transparent hover:bg-sunken', !editable && 'cursor-default')}>
              <input type="checkbox" className="h-4 w-4 flex-none accent-blue-600" checked={on} disabled={!editable} onChange={() => toggle(s, o.value)} />
              <span className="min-w-0 flex-1 leading-snug">{o.label}</span>
              {showShare && <span className="flex-none text-xs tabular-nums text-muted" title="Share of people in this audience">{o.sharePct < 1 ? '<1' : Math.round(o.sharePct)}%</span>}
            </label>
          );
        })}
      </div>
      {a && !list.length && <div className="mt-3 text-sm text-muted">{q ? 'No answer matches. Try another word.' : 'No answers.'}</div>}
      {rest > 0 && <button className="mt-2 text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300" onClick={() => setAll(true)}>Show all {visible.length.toLocaleString('en-US')} answers</button>}
      {all && visible.length > FIRST && <button className="mt-2 text-sm font-semibold text-muted hover:underline" onClick={() => setAll(false)}>Show fewer</button>}
      {s.chosen.length > 1 && <Quota s={s} update={update} editable={editable} labelOf={labelOf} />}
    </div>
  );
}

/** How the completes split over the chosen answers, in plain words. */
function Quota({ s, update, editable, labelOf }: { s: Sel; update: (s: Sel) => void; editable: boolean; labelOf: (v: string) => string }) {
  const mode = s.mode ?? 'target';
  const even = Math.round(100 / s.chosen.length);
  const set = (m: QMode) => update({ ...s, mode: m, targets: m === 'hard' ? Object.fromEntries(s.chosen.map((v, i) => [v, s.targets?.[v] ?? (i === s.chosen.length - 1 ? 100 - even * (s.chosen.length - 1) : even)])) : s.targets, min: m === 'soft' ? s.min ?? {} : s.min, max: m === 'soft' ? s.max ?? {} : s.max });
  const sum = s.chosen.reduce((a, v) => a + (+(s.targets?.[v] ?? 0)), 0);
  const MODES: [QMode, string, string][] = [['target', 'Any mix', 'Anyone who matches counts. Fastest and cheapest.'], ['soft', 'At least / at most', 'A range per answer.'], ['hard', 'Exact numbers', 'Fixed share per answer. Adds to the price.']];
  return (
    <div className="mt-3 rounded-2xl bg-sunken/70 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-muted">How should the completes split?</span>
        <div role="radiogroup" aria-label={`Quota for ${s.name}`} className="flex overflow-hidden rounded-xl border border-line">
          {MODES.map(([k, l, d]) => <button key={k} role="radio" aria-checked={mode === k} title={d} disabled={!editable} onClick={() => set(k)} className={clsx('min-h-[36px] px-3 text-xs font-semibold', mode === k ? 'bg-blue-600 text-white' : 'bg-panel text-ink hover:bg-sunken')}>{l}</button>)}
        </div>
        <span className="text-xs text-muted">{MODES.find((m) => m[0] === mode)?.[2]}</span>
      </div>
      {mode === 'hard' && (
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {s.chosen.map((v) => <label key={v} className="w-36 text-xs text-muted">{labelOf(v)} (%)<input type="number" min={0} max={100} className="input mt-1" disabled={!editable} value={s.targets?.[v] ?? ''} onChange={(e) => update({ ...s, targets: { ...s.targets, [v]: Number(e.target.value) } })} /></label>)}
          <span className={clsx('pb-2 text-xs font-bold', Math.round(sum) === 100 ? 'text-emerald-600' : 'text-rose-600')}>Total {Math.round(sum)}%{Math.round(sum) === 100 ? ' ✓' : ' (must be 100%)'}</span>
        </div>
      )}
      {mode === 'soft' && (
        <div className="mt-3 flex flex-wrap gap-3">
          {s.chosen.map((v) => (
            <div key={v} className="text-xs text-muted"><div className="mb-1 font-semibold text-ink">{labelOf(v)}</div>
              <div className="flex gap-1.5">
                <input type="number" min={0} max={100} placeholder="at least %" aria-label={`${labelOf(v)} at least %`} className="input w-24" disabled={!editable} value={s.min?.[v] ?? ''} onChange={(e) => update({ ...s, min: { ...s.min, [v]: Number(e.target.value) } })} />
                <input type="number" min={0} max={100} placeholder="at most %" aria-label={`${labelOf(v)} at most %`} className="input w-24" disabled={!editable} value={s.max?.[v] ?? ''} onChange={(e) => update({ ...s, max: { ...s.max, [v]: Number(e.target.value) } })} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Find attributes: search across all of them, or browse by colourful category. */
function Browser({ audience, chosen, add }: { audience: Audience; chosen: string[]; add: (a: AttrRow) => void }) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [data, setData] = useState<{ items: AttrRow[]; total: number; categories: { name: string; count: number }[] } | null>(null);
  const [more, setMore] = useState(1);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setMore(1); }, [dq, category, audience]);
  useEffect(() => {
    const p = new URLSearchParams({ audience, pageSize: String(Math.min(100, 12 * more)) });
    if (dq) p.set('q', dq); else if (category) p.set('category', category);
    get<{ items: AttrRow[]; total: number; categories: { name: string; count: number }[] }>(`/marketplace/attributes?${p}`).then((d) => {
      setData(d);
      if (!category && !dq && d.categories[0]) setCategory(d.categories[0].name);
    }).catch(() => setData({ items: [], total: 0, categories: [] }));
  }, [audience, dq, category, more]);
  const items = data?.items.filter((a) => !chosen.includes(a.key)) ?? [];
  return (
    <div className="mt-5 border-t border-line pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 font-bold"><Plus className="h-4 w-4 text-blue-600" /> Add a filter</div>
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input className="input pl-9" placeholder="Type anything: income, car, diabetes…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search filters" />
        </div>
      </div>
      {!dq && (
        <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Categories">
          {data?.categories.map((c) => (
            <button key={c.name} role="tab" aria-selected={category === c.name} onClick={() => setCategory(c.name)} className={clsx('min-h-[36px] rounded-full px-3 text-xs font-semibold transition', category === c.name ? `bg-gradient-to-r text-white shadow-md ${cat(c.name)[2]}` : `${cat(c.name)[0]} ${cat(c.name)[1]} hover:brightness-95`)}>
              {c.name} <span className="opacity-70">{c.count}</span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5">
        {items.map((a) => (
          <button key={a.key} onClick={() => add(a)} className="mk-tilt flex min-h-[60px] items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left transition hover:border-blue-500 hover:shadow-lg hover:shadow-blue-500/10">
            <span aria-hidden className={clsx('grid h-9 w-9 flex-none place-items-center rounded-xl text-sm font-extrabold', cat(a.category)[0], cat(a.category)[1])}>{a.name[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1"><span className="line-clamp-2 block text-sm font-semibold leading-snug" title={a.name}>{a.name}</span><span className="block text-xs text-muted">{a.optionCount ? `${a.optionCount.toLocaleString('en-US')} answers` : a.category}</span></span>
            <Plus className="h-4 w-4 flex-none text-blue-600" />
          </button>
        ))}
      </div>
      {data && !items.length && <div className="mt-3 text-sm text-muted">{dq ? 'Nothing found. Try another word.' : 'Everything in this category is already added.'}</div>}
      {data && data.total > data.items.length && data.items.length < 100 && <button className="mt-3 text-sm font-medium text-brand hover:underline" onClick={() => setMore((m) => m + 1)}>Show more ({int(data.total - data.items.length)} more)</button>}
    </div>
  );
}

/** How the audience narrows, filter by filter, in the market that most needs attention. */
function Funnel({ quote, audience }: { quote: Quote | null; audience: string }) {
  const f = quote?.focus;
  const m = f ? quote!.markets.find((x) => x.id === f.countryId) : undefined;
  const top = Math.sqrt(Math.max(1, f?.funnel[0]?.feasible ?? 1));
  const need = m?.completes ?? 0, have = m?.feasible ?? 0;
  const load = have ? need / have : 2;
  return (
    <section className="mk-card mk-rise p-4">
      <div className="flex items-baseline justify-between gap-2"><h3 className="text-sm font-bold">How many people match</h3><span className="text-xs text-muted">{f ? countryName(f.countryCode) : audience} · estimate</span></div>
      {!f ? <p className="mt-3 text-sm text-muted">Choose an audience and a market to see this.</p> : (
        <>
          <ul className="mt-3 space-y-2.5">
            {f.funnel.map((s, i) => (
              <li key={i}>
                <div className="flex justify-between text-xs"><span className="text-muted">{i ? `+ ${s.label}` : s.label}</span><strong className="tabular-nums">{int(s.feasible)}</strong></div>
                <div className="mt-1 h-3 overflow-hidden rounded-full bg-sunken"><div className={clsx('mk-grow h-full rounded-full', i === f.funnel.length - 1 ? 'bg-gradient-to-r from-blue-600 to-cyan-400' : 'bg-blue-300 dark:bg-blue-500/60')} style={{ width: `${Math.max(3, Math.round((Math.sqrt(s.feasible) / top) * 100))}%` }} /></div>
              </li>
            ))}
          </ul>
          <div className="mt-4">
            <div className="flex justify-between text-xs"><span className="text-muted">You need {int(need)} of {int(have)}</span><strong className={load <= 0.7 ? 'text-emerald-600' : load <= 1 ? 'text-amber-600' : 'text-rose-600'}>{load <= 0.7 ? 'Comfortable' : load <= 1 ? 'Tight' : 'Not enough people'}</strong></div>
            <div className="relative mt-1.5 h-3 rounded-full bg-[linear-gradient(90deg,#bbf7d0_0%,#bbf7d0_56%,#fde68a_56%,#fde68a_80%,#fecaca_80%)]"><span className="mk-slide absolute -top-1 h-5 w-1 rounded bg-slate-900 dark:bg-white" style={{ left: `${Math.min(98, Math.max(2, (Math.min(load, 1.25) / 1.25) * 100))}%` }} /></div>
          </div>
        </>
      )}
    </section>
  );
}

function PriceBuild({ m, currency }: { m?: QMarket; currency: string }) {
  if (!m?.lines) return null;
  return (
    <details className="mk-card p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-bold">How is the price worked out? <ChevronDown className="h-4 w-4 text-muted" /></summary>
      <div className="mt-1 text-xs text-muted">{countryName(m.countryCode)}</div>
      <table className="mt-2 w-full text-xs"><tbody>
        {m.lines.map((l, i) => <tr key={i} className="border-b border-line/60"><td className="py-1.5 pr-2">{l.label}</td><td className="py-1.5 text-right font-semibold tabular-nums">{i ? (l.amount >= 0 ? '+ ' : '− ') : ''}{money(Math.abs(l.amount), currency)}</td></tr>)}
        <tr><td className="pt-2 font-bold">Recommended CPI</td><td className="pt-2 text-right font-extrabold text-blue-700 dark:text-blue-300">{money(m.recommendedCpi ?? 0, currency)}</td></tr>
      </tbody></table>
      {!!m.warnings?.length && <ul className="mt-2 list-disc pl-4 text-xs text-amber-700 dark:text-amber-300">{m.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
    </details>
  );
}

interface QuoteRow {
  id: string; number: number; status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUPERSEDED' | 'LAUNCHED'; currency: string; rateCardVersion: number; priceMode: string; needsApproval: boolean;
  markets: { countryId: string; countryCode: string; completes: number; cpi: number; recommendedCpi: number; minimumCpi: number; belowMinimum: boolean }[];
  totals: { completes: number; total: number; averageCpi: number; approvalReasons?: string[] };
  requestedBy: string | null; decidedBy: string | null; requestNote: string | null; decisionNote: string | null; createdAt: string; decidedAt: string | null;
  launches: { id: string; code: string; type: 'full' | 'soft' | 'batch'; softPct: number | null; batches: number | null; released: number; status: string; waves: { wave: number; completes: Record<string, number>; releasedAt: string }[]; plan: { completes: Record<string, number> }[] | null; autoRelease: { mode: 'manual' | 'interval' | 'percent'; minutes?: number; pct?: number } | null; createdBy: string | null; createdAt: string; completes: Record<string, number> }[];
}
/** The default batch split, the same as SampTrek's API: equal parts (at least the rate card minimum), the rest last. */
function splitBatches(markets: { countryId: string; completes: number }[], n: number, minBatch: number) {
  const left = Object.fromEntries(markets.map((m) => [m.countryId, m.completes]));
  return Array.from({ length: n }, (_, i) => Object.fromEntries(markets.map((m) => {
    const v = i < n - 1 ? Math.min(left[m.countryId]!, Math.max(minBatch, Math.ceil(m.completes / n))) : left[m.countryId]!;
    left[m.countryId] = left[m.countryId]! - v;
    return [m.countryId, Math.max(0, v)];
  })));
}

/** Batch sizes per market, typed by the user; each market's batches must add up to its completes. */
function BatchPlan({ markets, sizes, setSizes, min, max, minBatch }: { markets: { countryId: string; countryCode: string; completes: number }[]; sizes: Record<string, number>[]; setSizes: (s: Record<string, number>[]) => void; min: number; max: number; minBatch: number }) {
  const sum = (id: string) => sizes.reduce((a, b) => a + (b[id] ?? 0), 0);
  return (
    <div className="mt-3 rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <label className="flex items-center gap-2">Number of batches <input type="number" min={min} max={max} className="input w-20" value={sizes.length} onChange={(e) => { const n = Math.min(max, Math.max(min, Number(e.target.value) || min)); setSizes(splitBatches(markets, n, minBatch)); }} /></label>
        <button type="button" className="btn-ghost" onClick={() => setSizes(splitBatches(markets, sizes.length, minBatch))}>Split equally</button>
        <span>Type your own size for any batch. Supply360 shows exactly these batches.</span>
      </div>
      <div className="mt-3 overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 pr-3">Batch</th>{markets.map((m) => <th key={m.countryId} className="px-2"><span className="flag mr-1" aria-hidden>{flag(m.countryCode)}</span>{m.countryCode}</th>)}<th className="px-2">Total</th></tr></thead>
        <tbody>
          {sizes.map((b, i) => (
            <tr key={i} className="border-t border-line">
              <td className="py-1.5 pr-3 font-semibold">Batch {i + 1}</td>
              {markets.map((m) => <td key={m.countryId} className="px-2"><input type="number" min={0} aria-label={`Batch ${i + 1} ${m.countryCode}`} className="input w-24 tabular-nums" value={b[m.countryId] ?? 0} onChange={(e) => setSizes(sizes.map((x, j) => j === i ? { ...x, [m.countryId]: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x))} /></td>)}
              <td className="px-2 tabular-nums">{int(markets.reduce((a, m) => a + (b[m.countryId] ?? 0), 0))}</td>
            </tr>
          ))}
          <tr className="border-t border-line text-xs">
            <td className="py-1.5 pr-3 text-muted">Adds up to</td>
            {markets.map((m) => { const ok = sum(m.countryId) === m.completes; return <td key={m.countryId} className={clsx('px-2 font-semibold tabular-nums', ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300')}>{int(sum(m.countryId))} / {int(m.completes)}</td>; })}
            <td />
          </tr>
        </tbody>
      </table></div>
    </div>
  );
}

const Q_STATUS: Record<QuoteRow['status'], [string, string]> = {
  PENDING_APPROVAL: ['Waiting for Admin approval', 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200'],
  APPROVED: ['Approved, ready to launch', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'],
  REJECTED: ['Not approved', 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'],
  SUPERSEDED: ['Replaced by a newer quote', 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300'],
  LAUNCHED: ['Launched', 'bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-200'],
};

function PriceStep({ quote, tab, excluded, price, setPrice, editable, flush }: { quote: Quote | null; tab: Tab; excluded: string[]; price: Price; setPrice: (p: Price) => void; editable: boolean; flush: () => Promise<unknown> }) {
  const [rows, setRows] = useState<{ canApprove: boolean; quotes: QuoteRow[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [note, setNote] = useState('');
  const [type, setType] = useState<'full' | 'soft' | 'batch'>('soft');
  const [softPct, setSoftPct] = useState(10);
  const [sizes, setSizes] = useState<Record<string, number>[]>([]);
  const [auto, setAuto] = useState<{ mode: 'manual' | 'interval' | 'percent'; every: number; unit: 'minutes' | 'hours'; pct: number }>({ mode: 'manual', every: 2, unit: 'hours', pct: 50 });
  // A soft launch on a rate card that needs an Admin to release the rest never goes by itself, whatever was picked under Batch.
  const autoMode = type === 'soft' && quote?.launchSettings.softNeedsApproval ? 'manual' : auto.mode;
  const [party, setParty] = useState(false);
  const load = useCallback(() => get<{ canApprove: boolean; quotes: QuoteRow[] }>(`/projects/${tab.project.id}/marketplace/quotes`).then(setRows).catch(setErr), [tab.project.id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (quote?.launchSettings) setSoftPct(quote.launchSettings.softDefaultPct); }, [quote?.launchSettings]);
  const approvedQuote = rows?.quotes[0]?.status === 'APPROVED' ? rows.quotes[0] : null;
  useEffect(() => { if (approvedQuote && quote?.launchSettings) setSizes(splitBatches(approvedQuote.markets, Math.min(3, quote.launchSettings.maxBatches), quote.launchSettings.minBatch)); }, [approvedQuote?.id, quote?.launchSettings]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (label: string, f: () => Promise<unknown>) => { setBusy(label); setErr(null); try { await f(); await load(); } catch (e) { setErr(e); } finally { setBusy(null); } };
  if (!quote) return <section className="mk-card p-5 text-sm text-muted">The price shows here once pricing is set up and at least one market is included.</section>;
  const cur = quote.currency;
  const markets = tab.markets.filter((m) => !excluded.includes(m.id));
  const latest = rows?.quotes[0];
  const open = rows?.quotes.flatMap((q) => q.launches.map((l) => ({ q, l }))).filter((x) => x.l.status === 'OPEN') ?? [];
  const setAll = (v: number) => setPrice({ mode: 'manual', cpi: Object.fromEntries(markets.map((m) => [m.id, v])) });
  return (
    <>
      <section className="mk-card mk-rise p-5">
        <h3 className="text-lg font-bold">Price per complete</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button disabled={!editable} onClick={() => setPrice({ mode: 'auto', cpi: price.cpi })} className={clsx('mk-tilt rounded-2xl border-2 p-4 text-left', price.mode === 'auto' ? 'border-blue-600 bg-gradient-to-br from-blue-50 to-cyan-50 shadow-lg shadow-blue-500/10 dark:from-blue-500/15 dark:to-cyan-500/10' : 'border-line bg-panel')}>
            <div className="flex items-center gap-2 text-sm text-muted">SampTrek price <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">Recommended</span></div>
            <div className="mt-1 text-3xl font-extrabold text-blue-900 dark:text-blue-200">{money(quote.totals.averageRecommendedCpi, cur)}</div>
            <div className="text-xs text-muted">Average over the included markets. No approval needed.</div>
          </button>
          <button disabled={!editable} onClick={() => setPrice({ mode: 'manual', cpi: Object.keys(price.cpi).length ? price.cpi : Object.fromEntries(quote.markets.filter((m) => !m.error).map((m) => [m.id, m.recommendedCpi!])) })} className={clsx('mk-tilt rounded-2xl border-2 p-4 text-left', price.mode === 'manual' ? 'border-blue-600 bg-gradient-to-br from-violet-50 to-blue-50 shadow-lg shadow-violet-500/10 dark:from-violet-500/15 dark:to-blue-500/10' : 'border-line bg-panel')}>
            <div className="text-sm text-muted">I want to set my own price</div>
            <div className="mt-1 text-3xl font-extrabold">{price.mode === 'manual' ? money(quote.totals.averageCpi, cur) : '—'}</div>
            <div className="text-xs text-muted">Below {money(quote.totals.averageMinimumCpi, cur)} needs your Admin&apos;s approval.</div>
          </button>
        </div>
        {price.mode === 'manual' && (
          <div className="mt-4 space-y-3">
            {markets.length > 1 && <label className="flex items-center gap-2 text-xs text-muted">Same price everywhere <input type="number" min={0.01} step={0.05} className="input w-28" disabled={!editable} placeholder="e.g. 5.00" onChange={(e) => e.target.value && setAll(Number(e.target.value))} /></label>}
            {markets.map((m) => {
              const q = quote.markets.find((x) => x.id === m.id);
              if (!q || q.error) return null;
              const v = price.cpi[m.id] ?? q.recommendedCpi!;
              const pos = Math.max(2, Math.min(98, v < q.minimumCpi! ? (v / q.minimumCpi!) * 35 : v < q.recommendedCpi! ? 35 + ((v - q.minimumCpi!) / Math.max(0.01, q.recommendedCpi! - q.minimumCpi!)) * 30 : 65 + Math.min(1, (v - q.recommendedCpi!) / q.recommendedCpi!) * 33));
              return (
                <div key={m.id} className="grid items-center gap-3 rounded-2xl border border-line p-3 sm:grid-cols-[180px_120px_1fr]">
                  <div className="text-sm font-semibold"><span className="flag mr-1" aria-hidden>{flag(m.countryCode)}</span>{countryName(m.countryCode)}</div>
                  <input type="number" min={0.01} step={0.05} className="input" aria-label={`Price per complete in ${countryName(m.countryCode)}`} disabled={!editable} value={v} onChange={(e) => setPrice({ mode: 'manual', cpi: { ...price.cpi, [m.id]: Number(e.target.value) } })} />
                  <div>
                    <div className="relative h-3 rounded-full bg-[linear-gradient(90deg,#fecaca_0%,#fecaca_35%,#fde68a_35%,#fde68a_65%,#bbf7d0_65%)]"><span className="mk-slide absolute -top-1 h-5 w-1 rounded bg-slate-900 dark:bg-white" style={{ left: `${pos}%` }} /></div>
                    <div className="mt-1 flex justify-between text-[11px] text-muted"><span>Needs approval</span><span>Min {money(q.minimumCpi!, cur)}</span><span>Recommended {money(q.recommendedCpi!, cur)}</span></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {quote.approval.needed && <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"><strong>Needs your Admin&apos;s approval:</strong> {quote.approval.reasons.join(' ')}</div>}
      </section>

      <section className="mk-card mk-rise overflow-x-auto p-5">
        <h3 className="text-lg font-bold">By market</h3>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-medium">Market</th><th className="font-medium">Completes</th><th className="font-medium">CPI</th><th className="font-medium">Total</th><th className="font-medium">Can likely reach</th><th className="font-medium">Status</th></tr></thead>
          <tbody>
            {markets.map((m) => {
              const q = quote.markets.find((x) => x.id === m.id);
              return (
                <tr key={m.id} className="border-t border-line">
                  <td className="py-2.5 font-semibold"><span className="flag mr-1" aria-hidden>{flag(m.countryCode)}</span>{countryName(m.countryCode)}</td>
                  <td className="tabular-nums">{int(m.completes)}</td>
                  {q?.error ? <td colSpan={4} className="text-bad">{q.error}</td> : <>
                    <td className={clsx('font-semibold tabular-nums', q?.belowMinimum && 'text-amber-600')}>{money(q?.cpi ?? 0, cur)}</td>
                    <td className="tabular-nums">{money((q?.cpi ?? 0) * m.completes, cur)}</td>
                    <td className="tabular-nums">{int(q?.feasible ?? 0)}</td>
                    <td><span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[q?.status ?? 'ok']![1])}>{STATUS[q?.status ?? 'ok']![0]}</span></td>
                  </>}
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="border-t-2 border-line font-bold"><td className="py-2.5">Total</td><td className="tabular-nums">{int(quote.totals.completes)}</td><td className="tabular-nums">{money(quote.totals.averageCpi, cur)}</td><td className="tabular-nums">{money(quote.totals.total, cur)}</td><td className="tabular-nums">{int(quote.totals.feasible)}</td><td /></tr></tfoot>
        </table>
        {quote.markets.some((m) => m.cells?.length) && (
          <div className="mt-4">
            <div className="text-sm font-bold">Quota cells</div>
            <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
              {quote.markets.flatMap((m) => (m.cells ?? []).map((c) => (
                <div key={`${m.id}${c.key}`} className={clsx('rounded-xl border p-2.5 text-xs', c.ok ? 'border-line' : 'border-rose-300 bg-rose-50 dark:bg-rose-500/10')}>
                  <div className="font-semibold">{countryName(m.countryCode)} · {c.label}</div>
                  <div className="text-muted">{c.target != null ? `${int(c.target)} needed · ` : ''}about {int(c.capacity)} available{c.ok ? '' : ' · too few'}</div>
                </div>
              )))}
            </div>
          </div>
        )}
      </section>

      {!!err && <ErrorBox error={err} />}

      {party && (
        <div role="status" className="mk-party relative overflow-hidden rounded-3xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 p-5 text-white shadow-xl">
          {Array.from({ length: 18 }).map((_, i) => <span key={i} aria-hidden className="mk-confetti" style={{ left: `${(i * 53) % 100}%`, animationDelay: `${(i % 6) * 0.12}s`, background: ['#fde047', '#f472b6', '#a78bfa', '#ffffff', '#38bdf8'][i % 5] }} />)}
          <div className="relative flex items-center gap-3"><span className="mk-pop grid h-11 w-11 place-items-center rounded-full bg-white/25"><Check className="h-6 w-6" /></span><div><div className="text-lg font-extrabold">Launched!</div><div className="text-sm text-white/90">The sample request is in Supply360&apos;s queue. Completes arrive in this project.</div></div></div>
        </div>
      )}

      {/* Open launches: progress per market, next wave, cancel. */}
      {open.map(({ q, l }) => {
        const last = l.type === 'full' ? 1 : l.type === 'soft' ? 2 : l.batches ?? 1;
        const released: Record<string, number> = {};
        l.waves.forEach((w) => Object.entries(w.completes).forEach(([k, v]) => { released[k] = (released[k] ?? 0) + v; }));
        return (
          <section key={l.id} className="mk-card mk-rise p-5">
            <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-bold">Live in field · {l.code}</h3><span className="text-xs text-muted">{l.type === 'full' ? 'Full launch' : l.type === 'soft' ? `Soft launch ${l.softPct}%` : `Batch launch, ${l.batches} batches`} · wave {l.released} of {last}{l.autoRelease && l.autoRelease.mode !== 'manual' && l.released < last ? ` · next goes by itself ${l.autoRelease.mode === 'interval' ? `every ${(l.autoRelease.minutes ?? 0) % 60 === 0 ? `${(l.autoRelease.minutes ?? 0) / 60} h` : `${l.autoRelease.minutes} min`}` : `at ${l.autoRelease.pct}% of the last batch complete`}` : ''}</span></div>
            <ol className="mt-4 grid gap-2 sm:grid-cols-4">
              {[['Request saved', 'Audience, quotas and price saved with the project.'], ['Ready for Supply360', 'Supply360 picks it up over your API key.'], ['Matched in Supply360', 'Attributes matched to panel members.'], ['Completes arriving', 'Each complete lands in this project.']].map(([t, d], i) => (
                <li key={t} className={clsx('rounded-2xl p-3', i < 2 ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'bg-sunken')}><div className="text-[11px] font-bold opacity-80">STEP {i + 1}</div><div className="text-sm font-bold">{t}</div><div className="mt-0.5 text-[11px] opacity-85">{d}</div></li>
              ))}
            </ol>
            {l.type !== 'full' && (
              <div className="mt-4 flex flex-wrap gap-2" aria-label="Plan">
                {(l.plan ?? l.waves.map((w) => ({ completes: w.completes }))).map((p, i) => (
                  <div key={i} className={clsx('rounded-xl px-3 py-2 text-xs', i < l.released ? 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white' : 'border border-line bg-sunken')}>
                    <div className="font-bold">{l.type === 'soft' ? (i === 0 ? 'Soft part' : 'The rest') : `Batch ${i + 1}`} {i < l.released ? '· released' : ''}</div>
                    <div className="tabular-nums opacity-90">{q.markets.map((m) => `${m.countryCode} ${int(p.completes[m.countryId] ?? 0)}`).join(' · ')}</div>
                  </div>
                ))}
              </div>
            )}
            <table className="mt-4 w-full text-sm"><tbody>
              {q.markets.map((m) => {
                const done = l.completes[m.countryId] ?? 0, rel = released[m.countryId] ?? 0;
                return (
                  <tr key={m.countryId} className="border-t border-line">
                    <td className="w-40 py-2.5 font-semibold"><span className="flag mr-1" aria-hidden>{flag(m.countryCode)}</span>{countryName(m.countryCode)}</td>
                    <td className="px-3"><div className="relative h-3 overflow-hidden rounded-full bg-sunken"><div className="absolute inset-y-0 left-0 rounded-full bg-blue-200 dark:bg-blue-500/40" style={{ width: `${Math.min(100, (rel / m.completes) * 100)}%` }} /><div className="mk-grow absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" style={{ width: `${Math.min(100, (done / m.completes) * 100)}%` }} /></div></td>
                    <td className="w-48 text-xs tabular-nums text-muted">{int(done)} done · {int(rel)} released of {int(m.completes)}</td>
                  </tr>
                );
              })}
            </tbody></table>
            {editable && (
              <div className="mt-4 flex flex-wrap gap-2">
                {l.released < last && <button className="btn-primary" disabled={!!busy || (l.type === 'soft' && quote.launchSettings.softNeedsApproval && !rows?.canApprove)} title={l.type === 'soft' && quote.launchSettings.softNeedsApproval && !rows?.canApprove ? 'An Admin releases the rest after a soft launch' : undefined} onClick={() => act('release', () => api(`/projects/${tab.project.id}/marketplace/quotes/launches/${l.id}/release`, { method: 'POST', json: {} }))}>{l.type === 'soft' ? 'Release the rest' : `Release batch ${l.released + 1}`}</button>}
                <button className="btn-ghost" disabled={!!busy} onClick={() => act('cancel', () => api(`/projects/${tab.project.id}/marketplace/quotes/launches/${l.id}/cancel`, { method: 'POST', json: {} }))}>Stop this sample request</button>
              </div>
            )}
          </section>
        );
      })}

      {/* Price agreement: submit, approve, launch. */}
      {!open.length && (
        <section className="mk-card mk-rise p-5">
          <h3 className="text-lg font-bold">Confirm the price and launch</h3>
          {latest && latest.status !== 'SUPERSEDED' && latest.status !== 'LAUNCHED' && (
            <div className="mt-3 rounded-2xl border border-line p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm"><strong>Quote {latest.number}</strong> · {money(latest.totals.total, latest.currency)} · {int(latest.totals.completes)} completes · rate card version {latest.rateCardVersion}</div>
                <span className={clsx('rounded-full px-2.5 py-1 text-xs font-bold', Q_STATUS[latest.status][1])}>{Q_STATUS[latest.status][0]}</span>
              </div>
              <div className="mt-1 text-xs text-muted">Asked by {latest.requestedBy ?? '—'}{latest.requestNote ? `: “${latest.requestNote}”` : ''}{latest.decidedBy ? ` · ${latest.status === 'REJECTED' ? 'not approved' : 'approved'} by ${latest.decidedBy}${latest.decisionNote ? `: “${latest.decisionNote}”` : ''}` : ''}. This price is frozen; later rate card changes do not touch it.</div>
              {latest.status === 'PENDING_APPROVAL' && rows?.canApprove && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <input className="input max-w-xs" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Approval note" />
                  <button className="btn-primary" disabled={!!busy} onClick={() => act('approve', () => api(`/projects/${tab.project.id}/marketplace/quotes/${latest.id}/approve`, { method: 'POST', json: note ? { note } : {} }))}>Approve price</button>
                  <button className="btn-ghost" disabled={!!busy} onClick={() => act('reject', () => api(`/projects/${tab.project.id}/marketplace/quotes/${latest.id}/reject`, { method: 'POST', json: note ? { note } : {} }))}>Do not approve</button>
                </div>
              )}
            </div>
          )}

          {editable && (!latest || latest.status !== 'APPROVED') && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {quote.approval.needed && <input className="input max-w-sm" placeholder="Why this price? (for your Admin)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note for your Admin" />}
              <button className="btn-primary" disabled={!!busy || !!quote.totals.short.length} title={quote.totals.short.length ? 'Some markets may not have enough people' : undefined}
                onClick={() => act('submit', async () => { await flush(); await api(`/projects/${tab.project.id}/marketplace/quotes`, { method: 'POST', json: note ? { note } : {} }); setNote(''); })}>
                {busy === 'submit' && <Loader2 className="h-4 w-4 animate-spin" />}{quote.approval.needed ? 'Send to my Admin for approval' : latest?.status === 'PENDING_APPROVAL' ? 'Replace with this price' : 'Confirm this price'}
              </button>
              {!!quote.totals.short.length && <span className="text-xs text-amber-700 dark:text-amber-300">Widen the audience or lower the completes first: some markets may not have enough people.</span>}
            </div>
          )}

          {latest?.status === 'APPROVED' && (
            <>
              <div className="mt-4 text-sm font-semibold">How should it start?</div>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                {([['full', 'Full launch', 'Everything goes to field at once. Fastest.', [70]], ['soft', 'Soft launch', `A small part first (${softPct}%). Check the data, then release the rest.`, [14, 56]], ['batch', 'Batch launch', `In ${sizes.length || 3} parts, one after another. You choose the size of each.`, [12, 12, 12, 12, 12]]] as const).map(([k, name, desc, bars]) => {
                  const blocked = k === 'full' && quote.launchSettings.requireSoftFirst;
                  return (
                    <button key={k} disabled={!editable || blocked} onClick={() => setType(k)} className={clsx('mk-tilt rounded-2xl border-2 p-4 text-left disabled:opacity-50', type === k ? 'border-blue-600 bg-blue-50/60 shadow-lg shadow-blue-500/10 dark:bg-blue-500/10' : 'border-line bg-panel')}>
                      <div className="flex h-11 items-end gap-1" aria-hidden>{bars.map((w, j) => <span key={j} className={clsx('rounded-md', j === 0 ? 'bg-gradient-to-t from-blue-600 to-cyan-400' : 'bg-blue-200 dark:bg-blue-500/40')} style={{ width: w, height: k === 'soft' && j === 0 ? 14 : 40 }} />)}</div>
                      <div className="mt-3 font-extrabold">{name} {k === 'soft' && <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 align-middle text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">Recommended</span>}</div>
                      <div className="mt-1 text-xs leading-relaxed text-muted">{blocked ? 'Your rate card asks for a soft launch first.' : desc}</div>
                    </button>
                  );
                })}
              </div>
              {type === 'soft' && <label className="mt-3 flex items-center gap-2 text-xs text-muted">Soft launch size <input type="number" min={1} max={100} className="input w-20" value={softPct} onChange={(e) => setSoftPct(Number(e.target.value) || 10)} />% of completes</label>}
              {type !== 'full' && (
                <div className="mt-3 rounded-2xl border border-line p-4">
                  <div className="text-sm font-semibold">When does the next {type === 'soft' ? 'part' : 'batch'} go?</div>
                  {type === 'soft' && quote.launchSettings.softNeedsApproval ? (
                    <p className="mt-1 text-xs text-muted">Your rate card asks an Admin to release the rest after a soft launch.</p>
                  ) : (
                    <div className="mt-2 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Next batch">
                      {([['manual', 'When I release it', 'A button in the tracker below.'], ['interval', 'After a set time', 'Every few minutes or hours.'], ['percent', 'When enough are complete', 'Once a share of the last batch is done.']] as const).map(([k, t, d]) => (
                        <button key={k} type="button" role="radio" aria-checked={auto.mode === k} onClick={() => setAuto({ ...auto, mode: k })} className={clsx('rounded-xl border-2 p-3 text-left text-xs', auto.mode === k ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-500/10' : 'border-line bg-panel')}>
                          <div className="text-sm font-bold">{t}</div><div className="mt-0.5 text-muted">{d}</div>
                        </button>
                      ))}
                    </div>
                  )}
                  {autoMode === 'interval' && <label className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">Next batch every <input type="number" min={auto.unit === 'minutes' ? 5 : 1} className="input w-20" value={auto.every} onChange={(e) => setAuto({ ...auto, every: Math.max(1, Number(e.target.value) || 1) })} aria-label="Every" /><select className="input w-28" value={auto.unit} onChange={(e) => setAuto({ ...auto, unit: e.target.value as 'minutes' | 'hours' })} aria-label="Unit"><option value="minutes">minutes</option><option value="hours">hours</option></select>after the last one</label>}
                  {autoMode === 'percent' && <label className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted">Next batch when <input type="number" min={1} max={100} className="input w-20" value={auto.pct} onChange={(e) => setAuto({ ...auto, pct: Math.min(100, Math.max(1, Number(e.target.value) || 50)) })} aria-label="Percent" />% of the last batch is complete in every country</label>}
                </div>
              )}
              {type === 'batch' && <BatchPlan markets={latest.markets} sizes={sizes} setSizes={setSizes} min={2} max={quote.launchSettings.maxBatches} minBatch={quote.launchSettings.minBatch} />}
              {editable && (
                <button className="mt-4 flex min-h-[48px] items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-6 text-base font-bold text-white shadow-lg shadow-blue-500/30 transition hover:-translate-y-0.5 disabled:opacity-60" disabled={!!busy || (type === 'batch' && latest.markets.some((m) => sizes.reduce((a, b) => a + (b[m.countryId] ?? 0), 0) !== m.completes))}
                  onClick={() => act('launch', async () => { await api(`/projects/${tab.project.id}/marketplace/quotes/${latest.id}/launch`, { method: 'POST', json: { type, ...(type === 'soft' ? { softPct } : {}), ...(type === 'batch' ? { plan: sizes } : {}), ...(type !== 'full' && autoMode !== 'manual' ? { autoRelease: auto.mode === 'interval' ? { mode: 'interval', minutes: Math.max(5, auto.unit === 'hours' ? auto.every * 60 : auto.every) } : { mode: 'percent', pct: auto.pct } } : {}) } }); setParty(true); setTimeout(() => setParty(false), 6000); })}>
                  {busy === 'launch' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />} Launch · {money(latest.totals.total, latest.currency)}
                </button>
              )}
              <p className="mt-2 text-xs text-muted">Launching sends one sample request to Supply360, which finds and invites the matching panel members.</p>
            </>
          )}
        </section>
      )}
    </>
  );
}

const READY_GROUPS: ['all' | ReadyMade['group'], string][] = [['all', 'All'], ['consumer', 'Consumer'], ['b2b', 'B2B'], ['teen', 'Teen'], ['health', 'Health']];
const READY_TINT: Record<ReadyMade['group'], string> = {
  consumer: 'from-blue-500 to-cyan-400', b2b: 'from-violet-500 to-fuchsia-400', teen: 'from-lime-500 to-emerald-400', health: 'from-rose-500 to-pink-400',
};

/** Ready-made audiences made by the Super Admin: pick one, see what is inside, use it as it is or as a start. */
function ReadyMadePicker({ items, current, onUse }: { items: ReadyMade[]; current: { id: string } | null; onUse: (r: ReadyMade) => Promise<boolean> }) {
  const [group, setGroup] = useState<'all' | ReadyMade['group']>('all');
  const [open, setOpen] = useState<ReadyMade | null>(null);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const groups = READY_GROUPS.filter(([k]) => k === 'all' || items.some((i) => i.group === k));
  const shown = items.filter((i) => group === 'all' || i.group === group);
  const go = async (r: ReadyMade, scroll: boolean) => {
    setBusy(true);
    const ok = await onUse(r);
    setBusy(false);
    if (ok) { setOpen(null); if (scroll) setTimeout(() => document.getElementById('mk-who-exactly')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
  };
  if (hidden) return <button className="text-sm font-medium text-brand hover:underline" onClick={() => setHidden(false)}>Show ready-made audiences ({items.length})</button>;
  return (
    <section className="mk-card mk-rise p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-lg font-bold"><Sparkles className="h-5 w-5 text-violet-500" />Start from a ready-made audience <span className="text-sm font-normal text-muted">(optional)</span></h3>
        <button className="text-xs text-muted hover:underline" onClick={() => setHidden(true)}>Hide</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Ready-made groups">
        {groups.map(([k, l]) => <button key={k} role="tab" aria-selected={group === k} onClick={() => setGroup(k)} className={clsx('rounded-full px-3 py-1 text-xs font-semibold transition', group === k ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-sunken text-muted hover:text-ink')}>{l}</button>)}
      </div>
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
        {shown.map((r) => (
          <button key={r.id} onClick={() => setOpen(open?.id === r.id ? null : r)} aria-expanded={open?.id === r.id}
            className={clsx('mk-tilt group relative overflow-hidden rounded-2xl border-2 p-3 text-left transition', open?.id === r.id ? 'border-violet-500 shadow-lg shadow-violet-500/15' : current?.id === r.id ? 'border-violet-300' : 'border-line hover:border-violet-400', r.locked && 'opacity-70')}>
            <span aria-hidden className={clsx('absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r', READY_TINT[r.group])} />
            <div className="mt-1 flex items-start gap-2"><span className="text-sm font-bold leading-snug">{r.name}</span>{current?.id === r.id && <Check className="ml-auto h-4 w-4 shrink-0 text-violet-600" />}</div>
            <div className="mt-0.5 line-clamp-2 text-xs text-muted">{r.blurb || r.audienceName}</div>
            <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
              <span className="rounded-full bg-sunken px-2 py-0.5">{r.audienceName}</span>
              <span className="rounded-full bg-sunken px-2 py-0.5">{r.attributes.length} {r.attributes.length === 1 ? 'filter' : 'filters'}</span>
              {r.locked && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">Needs permission</span>}
            </div>
          </button>
        ))}
      </div>
      {open && (
        <div className="mt-4 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 to-blue-50 p-4 dark:border-violet-500/30 dark:from-violet-500/10 dark:to-blue-500/10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><div className="text-[11px] font-bold uppercase tracking-wider text-violet-700 dark:text-violet-300">What&apos;s inside</div><div className="text-base font-bold">{open.name}</div></div>
            <button className="text-muted hover:text-ink" onClick={() => setOpen(null)} aria-label="Close"><X className="h-4 w-4" /></button>
          </div>
          <ul className="mt-3 space-y-2">
            {open.attributes.map((a) => (
              <li key={a.name} className="rounded-xl bg-panel/80 p-2.5 text-sm">
                <div className="font-semibold">{a.name}</div>
                <div className="mt-1 flex flex-wrap gap-1">{a.answers.map((x) => <span key={x} className="rounded-full bg-violet-100 px-2 py-0.5 text-xs text-violet-800 dark:bg-violet-500/20 dark:text-violet-200">{x}</span>)}</div>
                {a.quota && <div className="mt-1 text-xs text-muted">Quota: {a.quota}</div>}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted">Your project&apos;s countries, completes, LOI and IR stay as they are. The price comes from SampTrek&apos;s rate card, as for any audience.</p>
          {open.locked ? (
            <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">This audience uses sensitive answers. Ask your Admin for &quot;Marketplace: sensitive attributes&quot; to use it.</div>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              <button disabled={busy} onClick={() => go(open, false)} className="flex min-h-[40px] items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 text-sm font-bold text-white shadow-lg shadow-violet-500/25 transition hover:-translate-y-0.5 disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Use this audience</button>
              <button disabled={busy} onClick={() => go(open, true)} className="min-h-[40px] rounded-xl border border-violet-300 bg-panel px-4 text-sm font-semibold text-violet-800 hover:bg-violet-50 dark:text-violet-200 dark:hover:bg-violet-500/10">Use it and change a few things</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Every combination key, in keys order ("gender:Male|age:age:18-34"). */
function combosOf(sels: Sel[], keys: string[]): string[] {
  return keys.reduce<string[]>((acc, k) => {
    const s = sels.find((x) => x.key === k);
    return s ? acc.flatMap((a) => s.chosen.map((v) => (a ? `${a}|` : '') + `${k}:${v}`)) : acc;
  }, ['']).filter(Boolean);
}
/** The nested quotas that still fit (attributes with exact numbers, chosen answers), or null. Same rule as the server. */
function fitNested(sels: Sel[], n: Nested | null): Nested | null {
  if (!n) return null;
  const keys = [...new Set(n.keys)].filter((k) => sels.some((s) => s.key === k && s.mode === 'hard' && s.chosen.length)).slice(0, 3);
  if (keys.length < 2) return null;
  const combos = new Set(combosOf(sels, keys));
  const cells = n.cells ? Object.fromEntries(Object.entries(n.cells).filter(([k]) => combos.has(k))) : undefined;
  return { keys, ...(cells && Object.keys(cells).length ? { cells } : {}) };
}
/** Each combination's share from the single quotas (Male 60% × Student 25% = 15%), to one decimal, adding up to 100. */
function splitBySingles(sels: Sel[], keys: string[]): Record<string, number> {
  const combos = combosOf(sels, keys);
  const share = (c: string) => c.split('|').reduce((a, part) => {
    const i = part.indexOf(':'); const s = sels.find((x) => x.key === part.slice(0, i))!;
    const t = s.chosen.reduce((y, v) => y + (s.targets?.[v] ?? 0), 0) || 1;
    return a * ((s.targets?.[part.slice(i + 1)] ?? 0) / t);
  }, 1);
  const out = Object.fromEntries(combos.map((c) => [c, Math.round(share(c) * 1000) / 10]));
  const diff = Math.round((100 - Object.values(out).reduce((a, b) => a + b, 0)) * 10) / 10;
  if (combos.length && diff) out[combos[0]!] = Math.round((out[combos[0]!]! + diff) * 10) / 10;
  return out;
}

/** Combine exact quotas: a number for every mix (Male 18-34, Female 35+, …) instead of each quota on its own. */
function NestedQuotas({ sels, nested, setNested, labelOf, editable, completes }: { sels: Sel[]; nested: Nested | null; setNested: (n: Nested | null) => void; labelOf: (s: Sel, v: string) => string; editable: boolean; completes: number }) {
  const hard = sels.filter((s) => s.mode === 'hard' && s.chosen.length);
  const on = !!nested;
  const keys = nested?.keys ?? [];
  const cells = nested?.cells ?? (on ? splitBySingles(sels, keys) : {});
  const combos = on ? combosOf(sels, keys) : [];
  const total = Math.round(combos.reduce((a, c) => a + (cells[c] ?? 0), 0) * 10) / 10;
  const nameOf = (k: string) => { const s = sels.find((x) => x.key === k); return s?.name ?? k; };
  const valueLabel = (k: string, v: string) => { const s = sels.find((x) => x.key === k); return s ? labelOf(s, v) : v; };
  const start = (ks: string[]) => setNested(ks.length >= 2 ? { keys: ks, cells: splitBySingles(sels, ks) } : null);
  const toggleKey = (k: string) => start(keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k].slice(0, 3));
  const setCell = (c: string, v: number) => setNested({ keys, cells: { ...cells, [c]: Math.max(0, Math.min(100, v)) } });
  const [a, b] = keys.map((k) => sels.find((s) => s.key === k)!);
  const input = (c: string) => (
    <div className="flex items-center justify-center gap-1">
      <input type="number" min={0} max={100} step={0.5} disabled={!editable} aria-label={`Share of ${c.split('|').map((x) => { const i = x.indexOf(':'); return valueLabel(x.slice(0, i), x.slice(i + 1)); }).join(' and ')}`}
        className="w-16 rounded-lg border border-line bg-panel px-1.5 py-1 text-right text-sm tabular-nums" value={cells[c] ?? 0} onChange={(e) => setCell(c, Number(e.target.value))} />
      <span className="text-xs text-muted">%</span>
      {completes > 0 && <span className="w-10 text-right text-[11px] tabular-nums text-muted">{Math.round((completes * (cells[c] ?? 0)) / 100)}</span>}
    </div>
  );
  return (
    <div className="mt-4 rounded-2xl border-2 border-dashed border-violet-300 bg-violet-50/50 p-4 dark:border-violet-500/40 dark:bg-violet-500/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-sm font-bold">Combine quotas (nested)</div>
          <p className="mt-0.5 max-w-xl text-xs text-muted">Off: each exact quota is filled on its own, so the mix can be anything. On: you set a number for every mix, such as {hard.slice(0, 2).map((s) => labelOf(s, s.chosen[0]!)).join(' + ')}. It costs a little more and may need more field time.</p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
          <input type="checkbox" className="h-4 w-4 accent-violet-600" disabled={!editable} checked={on} onChange={(e) => start(e.target.checked ? hard.slice(0, 2).map((s) => s.key) : [])} />Combine
        </label>
      </div>
      {on && (
        <>
          {hard.length > 2 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted">Combine (2 or 3):</span>
              {hard.map((s) => <button key={s.key} disabled={!editable} onClick={() => toggleKey(s.key)} className={clsx('rounded-full border px-2.5 py-1 font-semibold', keys.includes(s.key) ? 'border-violet-500 bg-violet-600 text-white' : 'border-line bg-panel')}>{nameOf(s.key)}</button>)}
            </div>
          )}
          <div className="mt-3 overflow-x-auto">
            {keys.length === 2 && a && b ? (
              <table className="text-sm">
                <thead><tr><th className="px-2 py-1 text-left text-xs text-muted">{nameOf(a.key)} ↓ · {nameOf(b.key)} →</th>{b.chosen.map((v) => <th key={v} className="px-2 py-1 text-center text-xs font-semibold">{labelOf(b, v)}</th>)}</tr></thead>
                <tbody>{a.chosen.map((va) => <tr key={va} className="border-t border-line/60"><td className="px-2 py-1.5 text-xs font-semibold">{labelOf(a, va)}</td>{b.chosen.map((vb) => <td key={vb} className="px-2 py-1.5">{input(`${a.key}:${va}|${b.key}:${vb}`)}</td>)}</tr>)}</tbody>
              </table>
            ) : (
              <div className="grid gap-1.5">
                {combos.map((c) => (
                  <div key={c} className="flex items-center justify-between gap-3 rounded-lg bg-panel/70 px-2 py-1.5 text-sm">
                    <span>{c.split('|').map((x) => { const i = x.indexOf(':'); return valueLabel(x.slice(0, i), x.slice(i + 1)); }).join(' · ')}</span>{input(c)}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
            <span className={clsx('rounded-full px-2 py-0.5 font-semibold', Math.round(total) === 100 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200' : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200')}>Total {total}%{Math.round(total) === 100 ? '' : ' (must be 100%)'}</span>
            {editable && <button className="font-medium text-brand hover:underline" onClick={() => start(keys)}>Fill from the single quotas</button>}
            {completes > 0 && <span className="text-muted">Grey numbers: completes across the chosen markets.</span>}
          </div>
        </>
      )}
    </div>
  );
}
