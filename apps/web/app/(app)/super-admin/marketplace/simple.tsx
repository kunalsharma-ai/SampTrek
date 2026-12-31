'use client';
/**
 * Console Admin → Marketplace, the simple view (docs/MARKETPLACE_SIMPLE_ADMIN.md): four big cards instead of six
 * tabs. Every change waits in one bar at the bottom and is saved together. Rate card changes make a copy of the
 * active version, change the copy and activate it, so the old version stays in the history. Users of this view
 * never see the words "uplift", "grid" or "feasibility factor": the same numbers are asked as plain questions.
 */
import clsx from 'clsx';
import { ArrowLeft, Check, ChevronRight, Loader2, RotateCcw, Search, X } from 'lucide-react';
import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { api, get } from '@/lib/api';
import { Select } from '@/components/form/select';

type Panel = 't2o' | 'mfr' | 'mho';
type View = 'home' | 'prices' | 'targets' | 'reach' | 'check';
type MarketRow = [string, string, number, number, number];
const PANELS: [Panel | '', string][] = [['', 'All panels'], ['t2o', 'Turn2Opinion'], ['mfr', 'MyFrequentRewards'], ['mho', 'MyHealthOpinions']];

interface Settings {
  benchmark: Record<string, number | boolean>; feasibility: Record<string, number>; launch: Record<string, number | boolean>;
  categoryUplift: Record<string, number>; currencies: { code: string; active: boolean }[];
}
interface CardData { markets: MarketRow[]; iso: Record<string, string>; settings: Settings }
interface Card { id: string; version: number; status: string; data: CardData }
interface Example { minimumCpi: number; recommendedCpi: number; feasible: number; fieldDays: number | null; status: string; currency: string; market: string }
interface Group { category: string; total: number; offered: number; examples: string[]; panels: Panel[] }
interface Uplift { prebuilt: number; value: number; changed: boolean }
interface Question { panel: Panel; settingId: string | null; sourceKey: string; name: string; category: string; offered: boolean; uplift: Uplift; changedShares: number }
interface Answer { label: string; savedValue: string; country: string | null; prebuiltPct: number; sharePct: number; changed: boolean }

/** Everything changed on screen and not saved yet. */
interface Pending {
  settings: { benchmark?: Record<string, number>; feasibility?: Record<string, number>; launch?: Record<string, number>; categoryUplift?: Record<string, number> };
  markets: Record<string, number>;
  groups: Record<string, boolean>;
  questions: Record<string, boolean>;
  uplift: Record<string, number>;
  shares: Record<string, Record<string, number | null>>;
}
const EMPTY: Pending = { settings: {}, markets: {}, groups: {}, questions: {}, uplift: {}, shares: {} };
const count = (p: Pending) =>
  Object.values(p.settings).reduce((a, s) => a + Object.keys(s ?? {}).length, 0) + Object.keys(p.markets).length + Object.keys(p.groups).length +
  Object.keys(p.questions).length + Object.keys(p.uplift).length + Object.values(p.shares).reduce((a, s) => a + Object.keys(s).length, 0);

const money = (v: number) => `$${v.toFixed(2)}`;
const fmt = (v: number) => Math.round(v).toLocaleString();
const EXAMPLE = { country: 'US', audience: 'cons', loi: 15, ir: 30, n: 500 };

/** The six price questions: which rate card number each one changes, and its slider. */
const PRICE_QUESTIONS: { section: 'benchmark' | 'feasibility' | 'launch'; key: string; title: string; min: number; max: number; step: number; unit: '%' | '$' | 'days' }[] = [
  { section: 'benchmark', key: 'percentOfGrid', title: 'Lowest price a user can choose, as % of the normal price', min: 40, max: 100, step: 1, unit: '%' },
  { section: 'benchmark', key: 'globalFloor', title: 'No price below this, in any country', min: 0.5, max: 10, step: 0.25, unit: '$' },
  { section: 'feasibility', key: 'setupDays', title: 'Days before the first complete comes in', min: 0, max: 10, step: 1, unit: 'days' },
  { section: 'feasibility', key: 'daysToReachAll', title: 'Days to reach everyone who fits', min: 3, max: 40, step: 1, unit: 'days' },
  { section: 'feasibility', key: 'maxDays', title: 'Never show more than this many field days', min: 10, max: 90, step: 1, unit: 'days' },
  { section: 'launch', key: 'softDefaultPct', title: 'Soft launch size', min: 5, max: 50, step: 1, unit: '%' },
];
const show = (v: number, unit: string) => (unit === '$' ? money(v) : unit === '%' ? `${v}%` : `${v} day${v === 1 ? '' : 's'}`);

/** Field time, the same formula as the pricing engine (docs/MARKETPLACE_RATE_CARD.md "Field time"). */
function fieldDays(f: Record<string, number>, n: number, feasible: number, ir: number) {
  if (!feasible) return null;
  const raw = Math.ceil((f.setupDays ?? 2) + (f.daysToReachAll ?? 12) * (n / feasible) + (ir < (f.lowIrBelow ?? 10) ? f.lowIrExtraDays ?? 0 : 0));
  return Math.min(f.maxDays ?? 45, Math.max(f.minDays ?? 1, raw));
}

/** Saves a rate card change: a draft is changed in place, the active version is copied, changed and activated. */
async function saveRateCard(card: Card, body: { settings?: Pending['settings']; markets?: MarketRow[] }) {
  let id = card.id;
  if (card.status !== 'DRAFT') id = (await api<{ id: string }>(`/super-admin/marketplace/rate-cards/${card.id}/copy`, { method: 'POST' })).id;
  await api(`/super-admin/marketplace/rate-cards/${id}`, { method: 'PUT', json: body });
  await api(`/super-admin/marketplace/rate-cards/${id}/activate`, { method: 'POST' });
}

export function SimpleMarketplace({ onExpert }: { onExpert: (tab: 'catalogue' | 'rate-card' | 'templates' | 'simulator') => void }) {
  const [view, setView] = useState<View>('home');
  const [card, setCard] = useState<Card | null>(null);
  const [noCard, setNoCard] = useState(false);
  const [example, setExample] = useState<Example | null>(null);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [pending, setPending] = useState<Pending>(EMPTY);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const list = await get<{ items: { id: string }[]; activeId: string | null }>('/super-admin/marketplace/rate-cards');
      if (!list.activeId) { setNoCard(true); setCard(null); } else {
        setNoCard(false);
        const c = await get<Card>(`/super-admin/marketplace/rate-cards/${list.activeId}`);
        setCard(c);
        api<Example>('/super-admin/marketplace/simulate', { method: 'POST', json: { rateCardId: c.id, countryCode: EXAMPLE.country, audience: EXAMPLE.audience, loi: EXAMPLE.loi, ir: EXAMPLE.ir, n: EXAMPLE.n } })
          .then(setExample).catch(() => setExample(null));
      }
      setGroups((await get<{ groups: Group[] }>('/super-admin/marketplace/groups')).groups);
    } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const changes = count(pending);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const s = pending.settings;
      const hasSettings = Object.values(s).some((x) => x && Object.keys(x).length);
      const marketNames = Object.keys(pending.markets);
      if (card && (hasSettings || marketNames.length)) {
        const markets = marketNames.length ? card.data.markets.filter((m) => m[0] in pending.markets).map((m) => [m[0], m[1], m[2], m[3], pending.markets[m[0]]!] as MarketRow) : undefined;
        await saveRateCard(card, { ...(hasSettings ? { settings: s } : {}), ...(markets ? { markets } : {}) });
      }
      for (const [k, on] of Object.entries(pending.groups)) {
        const [panel, category] = k.split('|') as [Panel | '', string];
        await api('/super-admin/marketplace/attributes', { method: 'PUT', json: { filter: { ...(panel ? { panel } : {}), category }, marketplaceEnabled: on } });
      }
      const items = Object.entries(pending.questions).map(([id, on]) => ({ id, marketplaceEnabled: on }));
      for (let i = 0; i < items.length; i += 500) await api('/super-admin/marketplace/attributes/batch', { method: 'PUT', json: { items: items.slice(i, i + 500) } });
      const keys = new Set([...Object.keys(pending.uplift), ...Object.keys(pending.shares)]);
      for (const k of keys) {
        const [panel, ...rest] = k.split(':');
        const key = rest.join(':');
        const shares = pending.shares[k];
        await api(`/super-admin/marketplace/model/attributes/${panel}/${encodeURIComponent(key)}`, {
          method: 'PUT', json: { ...(k in pending.uplift ? { upliftPct: pending.uplift[k] } : {}), ...(shares && Object.keys(shares).length ? { shares } : {}) },
        });
      }
      const n = changes;
      setPending(EMPTY); setReloadKey((x) => x + 1);
      await load();
      setToast(`Saved ${n} change${n === 1 ? '' : 's'}. Users see them now.`);
      setTimeout(() => setToast(''), 4000);
    } catch (e) { setError(e); } finally { setBusy(false); }
  };

  if (!card && !noCard) return error ? <ErrorBox error={error} /> : <Loading />;
  const settings = card?.data.settings;
  const offered = groups?.reduce((a, g) => a + g.offered, 0) ?? 0;
  const total = groups?.reduce((a, g) => a + g.total, 0) ?? 0;
  const countries = card ? card.data.markets.filter((m) => card.data.iso[m[0]]).length : 0;

  return (
    <div className="pb-24">
      {view === 'home' ? (
        <div>
          <h2 className="text-2xl font-semibold text-ink">What do you want to do?</h2>
          {noCard ? (
            <p className="mt-2 inline-flex rounded-full bg-amber-50 px-3 py-1 text-sm text-amber-800">No rate card is in use yet. Load the starter pack under Expert view → Rate card.</p>
          ) : (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"><Check className="h-4 w-4" /> All set up. Prices and questions are live.</p>
          )}
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <BigCard color="from-orange-400 to-rose-500" title="Change prices" text="Lowest price, field days and soft launch, as six easy questions."
              now={example ? `Now: from ${money(example.minimumCpi)} · ${example.fieldDays ?? '?'} days` : undefined} onClick={() => setView('prices')} disabled={noCard} />
            <BigCard color="from-violet-500 to-fuchsia-500" title="Choose what users can target" text="Switch whole groups of questions on or off, and how much each one adds to the price."
              now={groups ? `${fmt(offered)} of ${fmt(total)} questions on` : undefined} onClick={() => setView('targets')} />
            <BigCard color="from-emerald-400 to-teal-500" title="How many people we can reach" text="More or fewer people per country, when you know a panel is bigger or smaller."
              now={card ? `${countries} countries` : undefined} onClick={() => setView('reach')} disabled={noCard} />
            <BigCard color="from-sky-400 to-indigo-500" title="Check a price" text="Type a country, survey length and completes, and see what a user will pay."
              onClick={() => setView('check')} disabled={noCard} />
          </div>
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <button className="text-brand hover:underline" onClick={() => onExpert('catalogue')}>Upload or download Excel ›</button>
            <button className="text-brand hover:underline" onClick={() => onExpert('templates')}>Ready-made audiences ›</button>
            <button className="text-brand hover:underline" onClick={() => onExpert('rate-card')}>Rate card versions and history ›</button>
          </div>
        </div>
      ) : (
        <div>
          <button className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={() => setView('home')}><ArrowLeft className="h-4 w-4" /> Back</button>
          {view === 'prices' && card && settings && (
            <Prices settings={settings} example={example} pending={pending} setPending={setPending} onExpert={() => onExpert('rate-card')} />
          )}
          {view === 'targets' && groups && <Targets groups={groups} settings={settings} pending={pending} setPending={setPending} reloadKey={reloadKey} />}
          {view === 'reach' && card && <Reach card={card} pending={pending} setPending={setPending} />}
          {view === 'check' && card && <CheckPrice card={card} onExpert={() => onExpert('simulator')} />}
        </div>
      )}
      {error ? <div className="mt-4"><ErrorBox error={error} /></div> : null}
      {changes > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-amber-200 bg-amber-50/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <span className="text-sm font-medium text-amber-900">{changes} change{changes === 1 ? '' : 's'} not saved yet</span>
            <div className="flex gap-2">
              <button className="btn-ghost" disabled={busy} onClick={() => setPending(EMPTY)}><RotateCcw className="h-4 w-4" /> Undo all</button>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-2 text-sm font-semibold text-white shadow-md hover:shadow-lg disabled:opacity-60" disabled={busy} onClick={save}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
              </button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2 rounded-full bg-emerald-600 px-5 py-2 text-sm font-medium text-white shadow-lg">{toast}</div>}
    </div>
  );
}

function BigCard({ color, title, text, now, onClick, disabled }: { color: string; title: string; text: string; now?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={clsx('group relative overflow-hidden rounded-2xl bg-gradient-to-br p-6 text-left text-white shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl disabled:opacity-50 motion-reduce:transition-none', color)}>
      <div className="text-xl font-semibold">{title}</div>
      <p className="mt-1.5 max-w-sm text-sm text-white/90">{text}</p>
      {now && <div className="mt-4 inline-flex rounded-full bg-white/20 px-3 py-1 text-sm font-medium">{now}</div>}
      <ChevronRight className="absolute right-5 top-1/2 h-7 w-7 -translate-y-1/2 text-white/80 transition group-hover:translate-x-1" />
    </button>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}
      className={clsx('relative h-7 w-12 shrink-0 rounded-full transition-colors', on ? 'bg-gradient-to-r from-emerald-400 to-teal-500' : 'bg-slate-300')}>
      <span className={clsx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', on ? 'left-6' : 'left-1')} />
    </button>
  );
}

function Stepper({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const set = (v: number) => onChange(Math.max(0, Math.min(100, Math.round(v * 2) / 2)));
  return (
    <span className="inline-flex items-center rounded-full border border-line bg-white" aria-label={label}>
      <button type="button" className="h-7 w-7 rounded-l-full text-muted hover:bg-slate-50" onClick={() => set(value - 0.5)} aria-label={`${label}: less`}>−</button>
      <span className="min-w-[3.5rem] text-center text-sm font-semibold text-ink">+{value}%</span>
      <button type="button" className="h-7 w-7 rounded-r-full text-muted hover:bg-slate-50" onClick={() => set(value + 0.5)} aria-label={`${label}: more`}>+</button>
    </span>
  );
}

function Prices({ settings, example, pending, setPending, onExpert }: {
  settings: Settings; example: Example | null; pending: Pending; setPending: (f: (p: Pending) => Pending) => void; onExpert: () => void;
}) {
  const base = (q: (typeof PRICE_QUESTIONS)[number]) => Number((settings[q.section] as Record<string, number | boolean>)[q.key] ?? 0);
  const value = (q: (typeof PRICE_QUESTIONS)[number]) => pending.settings[q.section]?.[q.key] ?? base(q);
  const set = (q: (typeof PRICE_QUESTIONS)[number], v: number) => setPending((p) => {
    const sec = { ...(p.settings[q.section] ?? {}) };
    if (v === base(q)) delete sec[q.key]; else sec[q.key] = v;
    const settings2: Pending['settings'] = { ...p.settings, [q.section]: sec };
    if (!Object.keys(sec).length) delete settings2[q.section];
    return { ...p, settings: settings2 };
  });
  const f0 = settings.feasibility;
  const f1 = { ...f0, ...(pending.settings.feasibility ?? {}) };
  const pct0 = Number(settings.benchmark.percentOfGrid ?? 72);
  const floor0 = Number(settings.benchmark.globalFloor ?? 0);
  const minAt = (pct: number, floor: number) => example ? Math.max(floor, (example.minimumCpi * pct) / (pct0 || 1)) : null;
  const pctNow = pending.settings.benchmark?.percentOfGrid ?? pct0;
  const floorNow = pending.settings.benchmark?.globalFloor ?? floor0;
  const soft = (pct: number) => Math.max(Number(settings.launch.softMin ?? 0), Math.min(Number(settings.launch.softMax ?? EXAMPLE.n), Math.round((EXAMPLE.n * pct) / 100)));

  const lineFor = (q: (typeof PRICE_QUESTIONS)[number]): [string, string | null] | null => {
    if (!example) return null;
    if (q.section === 'benchmark') {
      const now = minAt(pctNow, floorNow)!, was = minAt(pct0, floor0)!;
      return [`A ${EXAMPLE.loi}-minute survey in ${example.market}: users can go down to ${money(now)} per complete`, now.toFixed(2) !== was.toFixed(2) ? money(was) : null];
    }
    if (q.section === 'feasibility') {
      const now = fieldDays(f1, EXAMPLE.n, example.feasible, EXAMPLE.ir), was = fieldDays(f0, EXAMPLE.n, example.feasible, EXAMPLE.ir);
      return [`${EXAMPLE.n} completes in ${example.market}: about ${now ?? '?'} field days`, now !== was ? `${was} days` : null];
    }
    const now = soft(value(q)), was = soft(base(q));
    return [`For ${EXAMPLE.n} completes, the soft launch is ${now} completes`, now !== was ? String(was) : null];
  };

  return (
    <div>
      <h2 className="text-2xl font-semibold text-ink">Change prices</h2>
      <p className="mt-1 text-sm text-muted">Move a slider. The example under it changes at once. Nothing is saved until you press Save.</p>
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        {PRICE_QUESTIONS.map((q, i) => {
          const v = value(q);
          const changed = v !== base(q);
          const line = lineFor(q);
          return (
            <div key={q.key} className={clsx('rounded-2xl border-2 bg-white p-5 shadow-sm', changed ? 'border-amber-400' : 'border-transparent')}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-orange-500">Question {i + 1}</div>
                  <div className="mt-1 font-medium text-ink">{q.title}</div>
                </div>
                <span className="shrink-0 rounded-full bg-gradient-to-r from-orange-400 to-rose-500 px-3 py-1 text-lg font-bold text-white">{show(v, q.unit)}</span>
              </div>
              <input type="range" className="mt-4 w-full accent-orange-500" min={q.min} max={Math.max(q.max, base(q))} step={q.step} value={v} aria-label={q.title} onChange={(e) => set(q, Number(e.target.value))} />
              <div className="flex justify-between text-xs text-muted"><span>{show(q.min, q.unit)}</span><span>{show(Math.max(q.max, base(q)), q.unit)}</span></div>
              {line && <p className="mt-3 rounded-lg bg-orange-50 px-3 py-2 text-sm text-orange-900">{line[0]}{line[1] && <span className="text-orange-700/70"> (was {line[1]})</span>}</p>}
            </div>
          );
        })}
      </div>
      <button className="mt-5 text-sm text-brand hover:underline" onClick={onExpert}>More settings, for experts (extra price for quotas, currencies, rules) ›</button>
    </div>
  );
}

function Targets({ groups, settings, pending, setPending, reloadKey }: {
  groups: Group[]; settings?: Settings; pending: Pending; setPending: (f: (p: Pending) => Pending) => void; reloadKey: number;
}) {
  const [panel, setPanel] = useState<Panel | ''>('');
  const [list, setList] = useState<Group[]>(groups);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!panel) { setList(groups); return; }
    get<{ groups: Group[] }>(`/super-admin/marketplace/groups?panel=${panel}`).then((x) => setList(x.groups)).catch(() => setList([]));
  }, [panel, groups]);
  const groupOn = (g: Group) => pending.groups[`${panel}|${g.category}`] ?? (pending.groups[`|${g.category}`] ?? g.offered > 0);
  const toggle = (g: Group, on: boolean) => setPending((p) => {
    const k = `${panel}|${g.category}`;
    const groups2 = { ...p.groups };
    if (k in groups2) delete groups2[k]; else groups2[k] = on;
    return { ...p, groups: groups2 };
  });

  if (open) {
    const g = list.find((x) => x.category === open) ?? groups.find((x) => x.category === open);
    return <GroupDetail category={open} panels={panel ? [panel] : (g?.panels ?? ['t2o', 'mfr', 'mho'])} settings={settings} pending={pending} setPending={setPending} onBack={() => setOpen(null)} reloadKey={reloadKey} />;
  }
  return (
    <div>
      <h2 className="text-2xl font-semibold text-ink">Choose what users can target</h2>
      <p className="mt-1 text-sm text-muted">Switch a whole group on or off, or open it to choose question by question.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {PANELS.map(([k, l]) => (
          <button key={k} onClick={() => setPanel(k)} className={clsx('rounded-full px-4 py-1.5 text-sm', panel === k ? 'bg-gradient-to-r from-violet-500 to-fuchsia-500 font-medium text-white shadow' : 'bg-white text-muted shadow-sm hover:text-ink')}>{l}</button>
        ))}
      </div>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {list.map((g, i) => {
          const on = groupOn(g);
          const k = `${panel}|${g.category}`;
          return (
            <div key={g.category} className={clsx('flex items-center gap-4 rounded-2xl border-2 bg-white p-4 shadow-sm', k in pending.groups ? 'border-amber-400' : 'border-transparent')}>
              <span className={clsx('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br text-lg font-bold text-white', TILE[i % TILE.length])}>{g.category.charAt(0)}</span>
              <div className="min-w-0 flex-1">
                <div className="font-medium text-ink">{g.category}</div>
                <div className="truncate text-xs text-muted">For example: {g.examples.join(', ')}</div>
                <div className="mt-0.5 text-xs text-muted">{k in pending.groups ? (on ? 'All will be switched on' : 'All will be switched off') : `${g.offered} of ${g.total} on`}</div>
              </div>
              <button className="btn-ghost h-8 px-3 text-xs" onClick={() => setOpen(g.category)}>Open</button>
              <Switch on={on} onChange={(v) => toggle(g, v)} label={`${g.category} on or off`} />
            </div>
          );
        })}
        {!list.length && <div className="text-sm text-muted">No questions here yet. Upload the panel&apos;s Excel under Expert view.</div>}
      </div>
      <p className="mt-5 text-xs text-muted">Names, emails and phone numbers are never offered, so they are not listed.</p>
    </div>
  );
}
const TILE = ['from-violet-500 to-fuchsia-500', 'from-sky-400 to-indigo-500', 'from-emerald-400 to-teal-500', 'from-orange-400 to-rose-500', 'from-amber-400 to-orange-500', 'from-pink-400 to-rose-500'];

function GroupDetail({ category, panels, settings, pending, setPending, onBack, reloadKey }: {
  category: string; panels: Panel[]; settings?: Settings; pending: Pending; setPending: (f: (p: Pending) => Pending) => void; onBack: () => void; reloadKey: number;
}) {
  const [rows, setRows] = useState<Question[] | null>(null);
  const [q, setQ] = useState('');
  const [answers, setAnswers] = useState<Question | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setRows(null);
    Promise.all(panels.map((p) => get<{ items: Question[] }>(`/super-admin/marketplace/model/attributes?panel=${p}&category=${encodeURIComponent(category)}&pageSize=200`)))
      .then((r) => setRows(r.flatMap((x) => x.items))).catch(setError);
  }, [category, panels.join(','), reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const cat0 = settings?.categoryUplift[category] ?? settings?.categoryUplift.Other ?? 0;
  const catNow = pending.settings.categoryUplift?.[category] ?? cat0;
  const setCat = (v: number) => setPending((p) => {
    const c = { ...(p.settings.categoryUplift ?? {}) };
    if (v === cat0) delete c[category]; else c[category] = v;
    const s: Pending['settings'] = { ...p.settings, categoryUplift: c };
    if (!Object.keys(c).length) delete s.categoryUplift;
    return { ...p, settings: s };
  });
  const groupPending = (r: Question) => pending.groups[`${r.panel}|${category}`] ?? pending.groups[`|${category}`];
  const isOn = (r: Question) => (r.settingId && r.settingId in pending.questions ? pending.questions[r.settingId]! : groupPending(r) ?? r.offered);
  const setOn = (r: Question, on: boolean) => r.settingId && setPending((p) => {
    const qs = { ...p.questions };
    if (on === (groupPending(r) ?? r.offered)) delete qs[r.settingId!]; else qs[r.settingId!] = on;
    return { ...p, questions: qs };
  });
  const id = (r: Question) => `${r.panel}:${r.sourceKey}`;
  const upliftOf = (r: Question) => pending.uplift[id(r)] ?? r.uplift.value;
  const setUplift = (r: Question, v: number) => setPending((p) => {
    const u = { ...p.uplift };
    if (v === r.uplift.value) delete u[id(r)]; else u[id(r)] = v;
    return { ...p, uplift: u };
  });
  const shown = (rows ?? []).filter((r) => !q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const many = panels.length > 1;

  return (
    <div>
      <button className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={onBack}><ArrowLeft className="h-4 w-4" /> All groups</button>
      <h2 className="text-2xl font-semibold text-ink">{category}</h2>
      {settings && (
        <div className={clsx('mt-3 flex flex-wrap items-center gap-3 rounded-xl border-2 bg-amber-50 px-4 py-3 text-sm text-amber-900', catNow !== cat0 ? 'border-amber-400' : 'border-transparent')}>
          Using any question here makes the price go up by <Stepper value={catNow} onChange={setCat} label={`${category} price`} />
          <span className="text-xs text-amber-800/70">Questions with their own number below use that number.</span>
        </div>
      )}
      <div className="relative mt-4 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <input className="input pl-9" placeholder="Find a question" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error ? <ErrorBox error={error} /> : null}
      {!rows ? <Loading /> : (
        <div className="mt-4 divide-y divide-line overflow-hidden rounded-2xl bg-white shadow-sm">
          {shown.map((r) => {
            const changed = (r.settingId && r.settingId in pending.questions) || id(r) in pending.uplift || id(r) in pending.shares;
            return (
              <div key={id(r)} className={clsx('grid items-center gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto_220px_auto]', changed && 'bg-amber-50/60')}>
                <div className="min-w-0">
                  <div className="truncate font-medium text-ink">{r.name}</div>
                  {many && <div className="text-xs text-muted">{PANELS.find((p) => p[0] === r.panel)?.[1]}</div>}
                </div>
                <div className="flex items-center gap-2 text-sm text-muted">Price goes up <Stepper value={upliftOf(r)} onChange={(v) => setUplift(r, v)} label={`${r.name} price`} /></div>
                <button className="text-left text-sm text-brand hover:underline" onClick={() => setAnswers(r)}>How many people give each answer ›</button>
                <Switch on={isOn(r)} onChange={(v) => setOn(r, v)} label={`${r.name} on or off`} />
              </div>
            );
          })}
          {!shown.length && <div className="px-4 py-6 text-sm text-muted">No questions found.</div>}
        </div>
      )}
      {answers && <Answers r={answers} pending={pending} setPending={setPending} onClose={() => setAnswers(null)} />}
    </div>
  );
}

function Answers({ r, pending, setPending, onClose }: { r: Question; pending: Pending; setPending: (f: (p: Pending) => Pending) => void; onClose: () => void }) {
  const [country, setCountry] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [opts, setOpts] = useState<Answer[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const id = `${r.panel}:${r.sourceKey}`;
  useEffect(() => {
    setOpts(null);
    get<{ options: Answer[] }>(`/super-admin/marketplace/model/attributes/${r.panel}/${encodeURIComponent(r.sourceKey)}${country ? `?country=${country}` : ''}`).then((d) => {
      setOpts(d.options);
      if (!country) setCountries([...new Set(d.options.map((o) => o.country).filter(Boolean))].sort() as string[]);
    }).catch(setError);
  }, [r.panel, r.sourceKey, country]);
  const valueOf = (o: Answer) => {
    const p = pending.shares[id]?.[o.savedValue];
    return p === undefined ? o.sharePct : p === null ? o.prebuiltPct : p;
  };
  const set = (o: Answer, v: number | null) => setPending((p) => {
    const s = { ...(p.shares[id] ?? {}) };
    if ((v === null && !o.changed) || v === o.sharePct) delete s[o.savedValue]; else s[o.savedValue] = v;
    const shares: Pending['shares'] = { ...p.shares, [id]: s };
    if (!Object.keys(s).length) delete shares[id];
    return { ...p, shares };
  });
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold text-ink">{r.name}</h3>
            <p className="mt-1 text-sm text-muted">Out of 100 people, how many give each answer. This sets how many people we can reach when a user picks it.</p>
          </div>
          <button className="btn-ghost h-8 w-8 p-0" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {countries.length > 0 && (
          <label className="mt-4 flex items-center gap-2 text-sm text-muted">Country
            <Select className="input w-48" value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">All countries</option>
              {countries.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </label>
        )}
        {error ? <ErrorBox error={error} /> : null}
        {!opts ? <Loading /> : (
          <div className="mt-4 space-y-2">
            {opts.map((o) => {
              const v = valueOf(o);
              const touched = pending.shares[id]?.[o.savedValue] !== undefined;
              return (
                <div key={`${o.country}-${o.savedValue}`} className={clsx('grid grid-cols-[140px_minmax(0,1fr)_120px_120px] items-center gap-3 rounded-lg px-2 py-1.5', touched && 'bg-amber-50')}>
                  <span className="truncate text-sm text-ink" title={o.label}>{o.label}</span>
                  <input type="range" min={0} max={100} step={0.5} value={v} className="accent-emerald-500" aria-label={`${o.label} share`} onChange={(e) => set(o, Number(e.target.value))} />
                  <span className="whitespace-nowrap text-sm font-semibold text-ink">{v}% of people</span>
                  {v !== o.prebuiltPct
                    ? <button className="text-left text-xs text-brand hover:underline" onClick={() => set(o, null)}>Back to {o.prebuiltPct}%</button>
                    : <span className="text-xs text-muted">SampTrek&apos;s number</span>}
                </div>
              );
            })}
            {!opts.length && <div className="text-sm text-muted">This question has no answers to set.</div>}
          </div>
        )}
        <button className="mt-6 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-500 px-5 py-2 text-sm font-semibold text-white shadow" onClick={onClose}>Done</button>
        <p className="mt-2 text-xs text-muted">Changes wait in the bar at the bottom until you press Save.</p>
      </div>
    </div>
  );
}

function Reach({ card, pending, setPending }: { card: Card; pending: Pending; setPending: (f: (p: Pending) => Pending) => void }) {
  const [q, setQ] = useState('');
  const markets = useMemo(() => card.data.markets.filter((m) => card.data.iso[m[0]]).sort((a, b) => a[0].localeCompare(b[0])), [card]);
  const shown = markets.filter((m) => !q.trim() || m[0].toLowerCase().includes(q.trim().toLowerCase()));
  const set = (m: MarketRow, pct: number) => setPending((p) => {
    const mk = { ...p.markets };
    const v = Math.round(pct) / 100;
    if (Math.abs(v - m[4]) < 0.005) delete mk[m[0]]; else mk[m[0]] = v;
    return { ...p, markets: mk };
  });
  return (
    <div>
      <h2 className="text-2xl font-semibold text-ink">How many people we can reach</h2>
      <p className="mt-1 text-sm text-muted">100% is normal. Move a country up if its panel is bigger than usual, or down if it is smaller. Prices and field days follow.</p>
      <div className="relative mt-4 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
        <input className="input pl-9" placeholder="Find a country" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-2">
        {shown.map((m) => {
          const v = pending.markets[m[0]] ?? m[4];
          const pct = Math.round(v * 100);
          const was = Math.round(m[4] * 100);
          return (
            <div key={m[0]} className={clsx('rounded-xl border-2 bg-white p-4 shadow-sm', m[0] in pending.markets ? 'border-amber-400' : 'border-transparent')}>
              <div className="flex items-center justify-between">
                <span className="font-medium text-ink">{m[0]}</span>
                <span className="rounded-full bg-gradient-to-r from-emerald-400 to-teal-500 px-3 py-0.5 text-sm font-bold text-white">{pct}%</span>
              </div>
              <input type="range" min={10} max={Math.max(300, was)} step={5} value={pct} className="mt-3 w-full accent-emerald-500" aria-label={`${m[0]} reach`} onChange={(e) => set(m, Number(e.target.value))} />
              <p className="text-xs text-muted">{pct === 100 ? 'Normal' : pct > 100 ? `${(pct / 100).toFixed(2)}× more people than normal` : `${pct}% of the normal number of people`}{m[0] in pending.markets && ` (was ${was}%)`}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const AUDIENCE_NAMES: [string, string][] = [['cons', 'Consumers'], ['b2b', 'Business people'], ['teen', 'Teens'], ['hcp', 'Doctors and nurses'], ['pt', 'Patients'], ['cg', 'Caregivers'], ['tpt', 'Teen patients']];

function CheckPrice({ card, onExpert }: { card: Card; onExpert: () => void }) {
  const markets = useMemo(() => card.data.markets.filter((m) => card.data.iso[m[0]]).sort((a, b) => a[0].localeCompare(b[0])), [card]);
  const [country, setCountry] = useState('US');
  const [audience, setAudience] = useState('cons');
  const [loi, setLoi] = useState(15);
  const [ir, setIr] = useState(30);
  const [n, setN] = useState(500);
  const [r, setR] = useState<Example | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      setBusy(true); setError(null);
      api<Example>('/super-admin/marketplace/simulate', { method: 'POST', json: { rateCardId: card.id, countryCode: country, audience, loi, ir, n } })
        .then(setR).catch((e) => { setError(e); setR(null); }).finally(() => setBusy(false));
    }, 300);
    return () => clearTimeout(t);
  }, [card.id, country, audience, loi, ir, n]);
  return (
    <div>
      <h2 className="text-2xl font-semibold text-ink">Check a price</h2>
      <p className="mt-1 text-sm text-muted">This uses the saved rate card, the same way a Marketplace user is priced.</p>
      <div className="mt-4 grid gap-3 rounded-2xl bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-5">
        <L label="Country"><Select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>{markets.map((m) => <option key={m[0]} value={card.data.iso[m[0]]}>{m[0]}</option>)}</Select></L>
        <L label="Who"><Select className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>{AUDIENCE_NAMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></L>
        <L label="Survey length (minutes)"><input type="number" className="input" min={1} max={60} value={loi} onChange={(e) => setLoi(Math.max(1, Number(e.target.value)))} /></L>
        <L label="How many qualify (%)"><input type="number" className="input" min={1} max={100} value={ir} onChange={(e) => setIr(Math.max(1, Number(e.target.value)))} /></L>
        <L label="Completes"><input type="number" className="input" min={1} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value)))} /></L>
      </div>
      {error ? <div className="mt-4"><ErrorBox error={error} /></div> : null}
      <div className={clsx('mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4', busy && 'opacity-60')}>
        <Tile color="from-orange-400 to-rose-500" label="Lowest price per complete" value={r ? money(r.minimumCpi) : '—'} />
        <Tile color="from-violet-500 to-fuchsia-500" label="Suggested price per complete" value={r ? money(r.recommendedCpi) : '—'} />
        <Tile color="from-sky-400 to-indigo-500" label="Total at lowest price" value={r ? money(r.minimumCpi * n) : '—'} />
        <Tile color="from-emerald-400 to-teal-500" label="Field time" value={r ? (r.fieldDays ? `${r.fieldDays} days` : 'Too few people') : '—'} sub={r ? `About ${fmt(r.feasible)} people we can likely reach` : undefined} />
      </div>
      <button className="mt-5 text-sm text-brand hover:underline" onClick={onExpert}>Add questions and quotas in the full price checker ›</button>
    </div>
  );
}
function L({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs font-medium text-muted"><span className="mb-1 block">{label}</span>{children}</label>;
}
function Tile({ color, label, value, sub }: { color: string; label: string; value: string; sub?: string }) {
  return (
    <div className={clsx('rounded-2xl bg-gradient-to-br p-5 text-white shadow-lg', color)}>
      <div className="text-sm text-white/90">{label}</div>
      <div className="mt-1 text-3xl font-bold">{value}</div>
      {sub && <div className="mt-1 text-xs text-white/85">{sub}</div>}
    </div>
  );
}
