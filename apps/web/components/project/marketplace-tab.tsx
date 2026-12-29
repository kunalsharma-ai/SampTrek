'use client';
/**
 * Project → Marketplace (docs/MARKETPLACE.md). Build an audience on this project and see SampTrek's estimated CPI and
 * feasibility per market, as the user works.
 *
 * - Countries, completes, LOI and IR are the project's own markets (Overview tab); nothing is copied here.
 * - Attributes show their short name and answers only. The original panel question is never sent to this page.
 * - Every number is an estimate from SampTrek's own model; nothing here is a live count.
 * - The audience and targeting are saved as you go. Quotas, own price with approval and launch follow in later updates.
 */
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2, Lock, Plus, Search, Sparkles, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { api, get } from '@/lib/api';
import { countryName, flag } from '@/lib/countries';

type Panel = 't2o' | 'mfr' | 'mho';
type Audience = 'cons' | 'b2b' | 'teen' | 'hcp' | 'pt' | 'cg' | 'tpt';
interface Sel { panel: Panel; key: string; chosen: string[]; name?: string | null; offered?: boolean }
interface Market { id: string; countryCode: string; language: string; targetGroup: string | null; status: string; loi: number; ir: number; completes: number; included: boolean }
interface Tab { project: { id: string; name: string; projectCode: string; status: string }; markets: Market[]; draft: { audience: Audience; selections: Sel[]; excludedCountryIds: string[]; updatedAt: string | null } }
interface AttrRow { panel: Panel; key: string; name: string; category: string; multiple: boolean; optionCount: number; restricted: boolean }
interface Answers { panel: Panel; key: string; name: string; category: string; multiple: boolean; list: boolean; total: number; byCountry: boolean; options: { label: string; value: string; sharePct: number }[] }
interface Line { label: string; amount: number }
interface QMarket { id: string; countryCode: string; completes: number; loi: number; ir: number; error: string | null; market?: string; recommendedCpi?: number; minimumCpi?: number; feasible?: number; status?: 'ok' | 'edge' | 'over' | 'none'; fieldDays?: number | null; targeting?: { key: string; name: string; incidencePct: number }[]; missing?: string[]; lines?: Line[]; warnings?: string[] }
type Change = { kind: 'add_answer'; panel: Panel; key: string; value: string } | { kind: 'remove'; panel: Panel; key: string };
interface Quote {
  currency: string; rateCardVersion: number;
  totals: { completes: number; total: number; minimumTotal: number; averageCpi: number; averageMinimumCpi: number; feasible: number; fieldDays: number | null; short: string[] };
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
  const [answers, setAnswers] = useState<Record<string, Answers>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [step, setStep] = useState<'audience' | 'price'>('audience');
  const [error, setError] = useState<unknown>(null);
  const [quoteError, setQuoteError] = useState<unknown>(null);
  const loaded = useRef(false);
  const asking = useRef(new Set<string>());

  useEffect(() => {
    Promise.all([get<Tab>(`/projects/${projectId}/marketplace`), get<{ audiences: typeof audiences; rateCard: boolean }>('/marketplace/audiences')])
      .then(([t, a]) => {
        setTab(t); setAudiences(a.audiences); setRateCard(a.rateCard);
        setAudience(t.draft.audience); setSels(t.draft.selections.filter((s) => s.offered !== false)); setExcluded(t.draft.excludedCountryIds);
        loaded.current = true;
      })
      .catch(setError);
  }, [projectId]);

  const body = useMemo(() => ({ audience, selections: sels.map(({ panel, key, chosen }) => ({ panel, key, chosen })), excludedCountryIds: excluded }), [audience, sels, excluded]);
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
      api(`/projects/${projectId}/marketplace`, { method: 'PUT', json: body }).then(() => setSaving('saved')).catch((e) => { setSaving('idle'); setError(e); });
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
                <h3 className="flex items-center text-lg font-bold"><StepNo n={3} />Who exactly? <span className="ml-2 text-sm font-normal text-muted">(optional)</span></h3>
                <div className="mt-4 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-indigo-50 to-cyan-50 p-4 dark:border-blue-500/30 dark:from-blue-500/10 dark:via-indigo-500/10 dark:to-cyan-500/10">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-blue-800 dark:text-blue-300">In simple words</div>
                  <div className="mt-1 text-[15px] leading-relaxed">{summary}</div>
                </div>

                {sels.map((s) => <Chosen key={s.key} s={s} answers={answers} countries={[...new Set(included.map((m) => m.countryCode))]} editable={editable} toggle={toggle} remove={remove} load={loadAnswers} reach={quote?.markets.find((m) => m.countryCode === firstCountry)?.targeting?.find((t) => t.key === s.key)?.incidencePct} />)}

                {editable && <Browser audience={audience} chosen={sels.map((s) => s.key)} add={add} />}
              </section>
            </>
          ) : (
            <PriceStep quote={quote} tab={tab} excluded={excluded} />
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
              : <button disabled title="Launching from the Marketplace comes in the next update" className="flex min-h-[44px] cursor-not-allowed items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-5 text-sm font-bold opacity-60"><Lock className="h-4 w-4" /> Launch (coming soon)</button>}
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
function Chosen({ s, answers, countries, editable, toggle, remove, load, reach }: { s: Sel; answers: Record<string, Answers>; countries: string[]; editable: boolean; toggle: (s: Sel, v: string) => void; remove: (k: string) => void; load: (s: { panel: Panel; key: string }, country?: string, q?: string) => Promise<Answers>; reach?: number }) {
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
  const shown = found ?? a?.options.slice(0, a.list ? 24 : 80) ?? [];
  // Answers picked in another country's list are kept, and shown only there.
  const elsewhere = first?.byCountry ? new Set(Object.entries(answers).filter(([k]) => k.startsWith(`${s.panel}:${s.key}:`) && !k.endsWith(`:${country ?? ''}`)).flatMap(([, x]) => x.options.map((o) => o.value))) : new Set<string>();
  const extra = s.chosen.filter((v) => !shown.some((o) => o.value === v) && !elsewhere.has(v));
  const pickedIn = (c: string) => { const x = answers[`${s.panel}:${s.key}:${c}`]; return x ? s.chosen.filter((v) => x.options.some((o) => o.value === v)).length : null; };
  return (
    <div className="mk-rise mt-4 border-t border-line pt-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span aria-hidden className={clsx('grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br text-sm font-extrabold text-white shadow-md', tint[2])}>{(s.name ?? a?.name ?? s.key)[0]?.toUpperCase()}</span>
          <div><div className="font-bold">{s.name ?? a?.name ?? s.key}</div><div className="text-xs text-muted">{a ? (a.multiple ? 'Pick any: people with at least one count' : 'Pick one or more') : 'Loading answers…'}</div></div>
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
      {a?.list && (
        <div className="relative mt-3 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input className="input pl-9" placeholder={`Search ${a.total.toLocaleString('en-US')} answers`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${s.name} answers`} />
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {extra.map((v) => <button key={v} disabled={!editable} onClick={() => toggle(s, v)} className="mk-pill mk-pill-on"><span><Check className="mr-1 inline h-3 w-3" />{v}</span></button>)}
        {shown.map((o) => {
          const on = s.chosen.includes(o.value);
          return (
            <button key={o.value} disabled={!editable} onClick={() => toggle(s, o.value)} aria-pressed={on} className={clsx('mk-pill', on && 'mk-pill-on')}>
              <span>{on && <Check className="mr-1 inline h-3 w-3" />}{o.label}</span>
              <small>{o.sharePct < 1 ? '<1' : Math.round(o.sharePct)}% of people</small>
            </button>
          );
        })}
      </div>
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
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
        {items.map((a) => (
          <button key={a.key} onClick={() => add(a)} className="mk-tilt flex min-h-[60px] items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left transition hover:border-blue-500 hover:shadow-lg hover:shadow-blue-500/10">
            <span aria-hidden className={clsx('grid h-9 w-9 flex-none place-items-center rounded-xl text-sm font-extrabold', cat(a.category)[0], cat(a.category)[1])}>{a.name[0]?.toUpperCase()}</span>
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{a.name}</span><span className="block text-xs text-muted">{a.category}{a.optionCount ? ` · ${a.optionCount.toLocaleString('en-US')} answers` : ''}{a.restricted ? ' · sensitive' : ''}</span></span>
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

function PriceStep({ quote, tab, excluded }: { quote: Quote | null; tab: Tab; excluded: string[] }) {
  if (!quote) return <section className="mk-card p-5 text-sm text-muted">The price shows here once pricing is set up and at least one market is included.</section>;
  return (
    <>
      <section className="mk-card mk-rise p-5">
        <h3 className="text-lg font-bold">Price per complete</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="mk-tilt rounded-2xl border-2 border-blue-600 bg-gradient-to-br from-blue-50 to-cyan-50 p-4 shadow-lg shadow-blue-500/10 dark:from-blue-500/15 dark:to-cyan-500/10">
            <div className="flex items-center gap-2 text-sm text-muted">SampTrek price <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">Recommended</span></div>
            <div className="mt-1 text-3xl font-extrabold text-blue-900 dark:text-blue-200">{money(quote.totals.averageCpi, quote.currency)}</div>
            <div className="text-xs text-muted">Average over the included markets. Launches without approval.</div>
          </div>
          <div className="rounded-2xl border-2 border-dashed border-line p-4">
            <div className="flex items-center gap-2 text-sm text-muted"><Lock className="h-3.5 w-3.5" /> Your own price</div>
            <div className="mt-1 text-3xl font-extrabold text-muted">{money(quote.totals.averageMinimumCpi, quote.currency)}<span className="text-sm font-medium"> lowest without approval</span></div>
            <div className="text-xs text-muted">Setting your own price, with your Admin&apos;s approval below this, comes in the next update.</div>
          </div>
        </div>
      </section>
      <section className="mk-card mk-rise overflow-x-auto p-5">
        <h3 className="text-lg font-bold">By market</h3>
        <table className="mt-3 w-full text-sm">
          <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-medium">Market</th><th className="font-medium">Completes</th><th className="font-medium">CPI</th><th className="font-medium">Total</th><th className="font-medium">Can likely reach</th><th className="font-medium">Status</th></tr></thead>
          <tbody>
            {tab.markets.filter((m) => !excluded.includes(m.id)).map((m) => {
              const q = quote.markets.find((x) => x.id === m.id);
              return (
                <tr key={m.id} className="border-t border-line">
                  <td className="py-2.5 font-semibold"><span className="flag mr-1" aria-hidden>{flag(m.countryCode)}</span>{countryName(m.countryCode)}</td>
                  <td className="tabular-nums">{int(m.completes)}</td>
                  {q?.error ? <td colSpan={4} className="text-bad">{q.error}</td> : <>
                    <td className="font-semibold tabular-nums">{money(q?.recommendedCpi ?? 0, quote.currency)}</td>
                    <td className="tabular-nums">{money((q?.recommendedCpi ?? 0) * m.completes, quote.currency)}</td>
                    <td className="tabular-nums">{int(q?.feasible ?? 0)}</td>
                    <td><span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[q?.status ?? 'ok']![1])}>{STATUS[q?.status ?? 'ok']![0]}</span></td>
                  </>}
                </tr>
              );
            })}
          </tbody>
          <tfoot><tr className="border-t-2 border-line font-bold"><td className="py-2.5">Total</td><td className="tabular-nums">{int(quote.totals.completes)}</td><td className="tabular-nums">{money(quote.totals.averageCpi, quote.currency)}</td><td className="tabular-nums">{money(quote.totals.total, quote.currency)}</td><td className="tabular-nums">{int(quote.totals.feasible)}</td><td /></tr></tfoot>
        </table>
      </section>
      <section className="mk-card mk-rise p-5">
        <h3 className="text-lg font-bold">How should it start?</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {([['Full launch', 'Everything goes to field at once. Fastest.', [70]], ['Soft launch', 'A small part first. Check the data, then release the rest.', [14, 56]], ['Batch launch', 'In parts, one after another, spread over days.', [12, 12, 12, 12, 12]]] as const).map(([name, desc, bars], i) => (
            <div key={name} className={clsx('rounded-2xl border-2 p-4 opacity-80', i === 1 ? 'border-blue-300 bg-blue-50/50 dark:bg-blue-500/10' : 'border-line')}>
              <div className="flex h-11 items-end gap-1" aria-hidden>{bars.map((w, j) => <span key={j} className={clsx('rounded-md', j === 0 ? 'bg-gradient-to-t from-blue-600 to-cyan-400' : 'bg-blue-200 dark:bg-blue-500/40')} style={{ width: w, height: name === 'Soft launch' && j === 0 ? 14 : 40 }} />)}</div>
              <div className="mt-3 font-extrabold">{name} {i === 1 && <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 align-middle text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">Recommended</span>}</div>
              <div className="mt-1 text-xs leading-relaxed text-muted">{desc}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">Launching from the Marketplace, with the launch going to Supply360, comes in the next update.</p>
      </section>
    </>
  );
}
