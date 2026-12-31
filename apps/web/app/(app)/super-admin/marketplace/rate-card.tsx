'use client';
/**
 * Console Admin → Marketplace → Rate card and Simulator (docs/MARKETPLACE_RATE_CARD.md).
 * Rate card: versions (draft → active → retired). Only a draft changes; an active version is copied to change prices.
 * Simulator: SampTrek's own CPI and feasibility model on catalogue attributes. Feasibility is an estimate.
 */
import clsx from 'clsx';
import { CheckCircle2, Copy, Download, Loader2, Play, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ErrorBox, Loading, Section } from '@/components/ui';
import { api, get } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { Select } from '@/components/form/select';

type MarketRow = [string, string, number, number, number];
interface Rule { id: string; name: string; level: string; applies: string; method: string; value: number; active?: boolean; expires?: string | null; when?: Record<string, string | number> }
interface Settings {
  benchmark: Record<string, number | boolean>; quota: Record<string, number>; loi: Record<string, number>; ir: Record<string, number>;
  feasibility: Record<string, number>; launch: Record<string, number | boolean>;
  currencies: { code: string; symbol: string; rate: number; active: boolean }[]; rules: Rule[];
  categoryUplift: Record<string, number>; attributeUplift: Record<string, number>;
}
interface RateCardData {
  dataVersion: string; currency: string; irBands: string[]; loiFactor: number[]; markets: MarketRow[]; iso: Record<string, string>;
  tabs: { id: string; name: string; s: { n: string; k: string }[] }[]; pools: Record<string, (string | number)[][]>;
  audiences: Record<string, { name: string; pool: string; pro: boolean; premium: number }>; settings: Settings;
  priceFactorApplied: { factor: number; date: string; note: string } | null;
}
interface Version {
  id: string; version: number; dataVersion: string; label: string | null; status: 'DRAFT' | 'ACTIVE' | 'RETIRED'; source: string; fileName: string | null;
  notes: string[]; createdAt: string; activatedAt: string | null;
}
interface FullVersion extends Version { data: RateCardData; summary: { markets: number; priceGrids: number; audiences: number; rules: number; activeRules: number; currencies: string[] } }

const when = (d: string) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const money = (v: number, c = 'USD') => `${c === 'USD' ? '$' : `${c} `}${v.toFixed(2)}`;
const STATUS: Record<Version['status'], string> = { DRAFT: 'bg-amber-50 text-amber-800', ACTIVE: 'bg-emerald-50 text-emerald-700', RETIRED: 'bg-slate-100 text-slate-600' };

/** What each setting means, in the Console Admin's words. */
const FIELDS: { section: keyof Settings; title: string; fields: [string, string, string?][] }[] = [
  { section: 'benchmark', title: 'Minimum CPI (benchmark)', fields: [['percentOfGrid', 'Minimum = % of grid price', '%'], ['targetingWeight', 'Targeting counted in minimum', '%'], ['globalFloor', 'Lowest CPI anywhere', '$'], ['maxDiscount', 'Largest discount below recommended', '%'], ['maxCpi', 'Highest CPI', '$']] },
  { section: 'quota', title: 'Targeting and quotas', fields: [['maxTargetingUplift', 'Targeting uplift cap', '%'], ['irTargetingWeight', 'How much targeting lowers priced IR', '%'], ['softUplift', 'Soft quota uplift', '%'], ['hardUplift', 'Hard quota uplift', '%'], ['interlockUplift', 'Interlock uplift', '%'], ['quotaUpliftCap', 'Quota uplift cap', '%'], ['customUplift', 'Custom criterion uplift', '%'], ['softEfficiency', 'Soft quota efficiency (0–1)'], ['hardEfficiency', 'Hard quota efficiency (0–1)'], ['interlockEfficiency', 'Interlock efficiency (0–1)'], ['maxAttributes', 'Attributes per audience'], ['maxCells', 'Interlocked cells']] },
  { section: 'feasibility', title: 'Feasibility', fields: [['edgeRatio', '“Edge” up to × feasible'], ['belowOnePctUplift', 'IR below 1% price factor ×'], ['pressureAt', 'High sample above % of feasible', '%'], ['pressureUplift', 'High sample uplift', '%'], ['overUplift', 'Above feasible uplift', '%'], ['lowWarnBelow', 'Warn below completes']] },
  { section: 'feasibility', title: 'Field time (days)', fields: [['setupDays', 'Set-up days before fieldwork', 'days'], ['daysToReachAll', 'Days to reach everyone who qualifies', 'days'], ['lowIrBelow', 'Low incidence below', '%'], ['lowIrExtraDays', 'Extra days at low incidence', 'days'], ['minDays', 'Shortest field time', 'days'], ['maxDays', 'Longest field time', 'days']] },
  { section: 'launch', title: 'Launch', fields: [['softDefaultPct', 'Soft launch default', '%'], ['softMin', 'Soft launch at least', 'completes'], ['softMax', 'Soft launch at most', 'completes'], ['maxBatches', 'Batches at most'], ['minBatch', 'Smallest batch', 'completes'], ['autoReleasePct', 'Release next batch at', '%']] },
  { section: 'loi', title: 'LOI (minutes)', fields: [['min', 'Shortest'], ['max', 'Longest'], ['default', 'Default']] },
  { section: 'ir', title: 'Incidence (%)', fields: [['min', 'Lowest'], ['max', 'Highest'], ['default', 'Default']] },
];

interface PackItem { id: string; label: string; file: string | null; state: 'loaded' | 'skipped' | 'missing' | 'failed' | 'pending' | 'loading'; detail?: string }
const PACK_STATE: Record<PackItem['state'], [string, string]> = {
  loaded: ['Loaded', 'bg-emerald-50 text-emerald-700'], skipped: ['Server already had one', 'bg-slate-100 text-slate-600'], missing: ['Not in the pack', 'bg-slate-100 text-slate-600'],
  failed: ['Failed', 'bg-red-50 text-red-700'], pending: ['Not loaded yet', 'bg-amber-50 text-amber-800'], loading: ['Loading…', 'bg-blue-50 text-blue-700'],
};

/** The starter pack (docs/MARKETPLACE_STARTER_PACK.md): loaded by itself on a fresh server; this shows what came from it. */
function StarterPack({ onLoaded }: { onLoaded: () => Promise<unknown> }) {
  const [items, setItems] = useState<PackItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<{ items: PackItem[] }>('/super-admin/marketplace/starter-pack').then((r) => setItems(r.items)).catch(setError); }, []);
  if (!items) return error ? <ErrorBox error={error} /> : null;
  const pending = items.some((i) => i.state === 'pending' || i.state === 'failed');
  const loadNow = async () => {
    setBusy(true); setError(null);
    try { setItems((await api<{ items: PackItem[] }>('/super-admin/marketplace/starter-pack/load', { method: 'POST' })).items); await onLoaded(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Section title="Starter pack" actions={pending ? <button className="btn-primary" disabled={busy} onClick={loadNow}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}Load now</button> : undefined}>
      <p className="mb-3 text-sm text-muted">A new server loads SampTrek&apos;s rate card and the Turn2Opinion, MyFrequentRewards and MyHealthOpinions attributes by itself, once. A server that already has its own is never changed. Edit them here afterwards as usual.</p>
      <ErrorBox error={error} />
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <div key={i.id} className="rounded-lg border border-line px-3 py-2 text-sm" title={i.detail}>
            <div className="font-medium">{i.label}</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted"><span className={clsx('rounded-full px-2 py-0.5 font-medium', PACK_STATE[i.state][1])}>{PACK_STATE[i.state][0]}</span>{i.file}</div>
            {i.state === 'failed' && i.detail && <div className="mt-1 max-w-xs text-xs text-red-700">{i.detail}</div>}
          </div>
        ))}
      </div>
    </Section>
  );
}

export function RateCardTab() {
  const [list, setList] = useState<{ items: Version[]; activeId: string | null } | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [full, setFull] = useState<FullVersion | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<ReactNode>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    const l = await get<{ items: Version[]; activeId: string | null }>('/super-admin/marketplace/rate-cards');
    setList(l);
    setSel((s) => s ?? l.activeId ?? l.items[0]?.id ?? null);
  }, []);
  useEffect(() => { load().catch(setError); }, [load]);
  const loadFull = useCallback(() => (sel ? get<FullVersion>(`/super-admin/marketplace/rate-cards/${sel}`).then(setFull).catch(setError) : setFull(null)), [sel]);
  useEffect(() => { loadFull(); }, [loadFull]);

  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key); setError(null); setNote(null);
    try { await f(); } catch (e) { setError(e); } finally { setBusy(null); }
  };
  const upload = (f: File) => run('upload', async () => {
    const fd = new FormData(); fd.append('file', f);
    const r = await api<{ duplicate: boolean; version: Version }>('/super-admin/marketplace/rate-cards/import', { method: 'POST', body: fd });
    setNote(r.duplicate ? `This exact file is already version ${r.version.version}. Nothing changed.` : `Version ${r.version.version} (rate card ${r.version.dataVersion}) imported as a draft. Check it, then activate it.`);
    await load(); setSel(r.version.id);
    if (file.current) file.current.value = '';
  });
  const act = (v: Version, what: 'activate' | 'copy' | 'delete') => run(`${what}:${v.id}`, async () => {
    if (what === 'delete') { await api(`/super-admin/marketplace/rate-cards/${v.id}`, { method: 'DELETE' }); setSel(null); setNote(`Draft version ${v.version} deleted.`); }
    else {
      const r = await api<Version>(`/super-admin/marketplace/rate-cards/${v.id}/${what}`, { method: 'POST' });
      setNote(what === 'activate' ? `Version ${v.version} now prices every new quote. Projects already priced keep their version.` : `Version ${r.version} is a draft copy of version ${v.version}. Edit it, then activate it.`);
      setSel(r.id);
    }
    await load(); await loadFull();
  });
  const download = (v: Version, format: 'xlsx' | 'csv' | 'docx' | 'json') => run(`export:${v.id}`, async () => {
    const name = `samptrek-rate-card-v${v.version}-${v.dataVersion}.${format}`;
    if (format !== 'json') return downloadFile(`/super-admin/marketplace/rate-cards/${v.id}/export?format=${format}`, name);
    const j = await get<unknown>(`/super-admin/marketplace/rate-cards/${v.id}/export`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }));
    a.download = name; a.click(); URL.revokeObjectURL(a.href);
  });

  if (!list) return error ? <ErrorBox error={error} /> : <Loading />;
  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900">
        The rate card prices every Marketplace quote: base CPI from the LOI × IR grid, market multipliers, targeting and quota uplifts, and the minimum CPI.
        Only one version is active. An active version never changes: copy it, edit the copy and activate it. Projects keep the version they were priced on.
      </div>
      <StarterPack onLoaded={load} />
      <Section title="Rate card versions" actions={
        <>
          <input ref={file} type="file" accept=".html,.htm,.json,.xlsx,.csv,.docx,.pdf" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button className="btn-primary" disabled={!!busy} onClick={() => file.current?.click()}>{busy === 'upload' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Import rate card</button>
        </>}>
        <p className="mb-3 text-sm text-muted">
          Import the pricing team&apos;s Rate Card preview page (.html), an Excel (.xlsx), CSV or Word (.docx) file in SampTrek&apos;s layout, a PDF, or a SampTrek .json export.
          To edit prices in Excel or Word, download a version below, change the numbers and import it back; tables you leave out are taken from the active version.
          A PDF, or a Word or CSV file in another layout, is read by the AI set up in Settings → Integrations and marked &quot;read by AI&quot;: check every number before you activate it.
          Every import is a draft first. The page is read, never run.
        </p>
        {note && <div className="mb-3 flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{note}</div>}
        <ErrorBox error={error} />
        {list.items.length === 0 ? <p className="text-sm text-muted">No rate card yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-sm">
              <thead><tr><th className="th">Version</th><th className="th">Rate card</th><th className="th">Status</th><th className="th">From</th><th className="th">Imported</th><th className="th">Activated</th><th className="th" /></tr></thead>
              <tbody>
                {list.items.map((v) => (
                  <tr key={v.id} onClick={() => setSel(v.id)} className={clsx('cursor-pointer border-t border-line', sel === v.id ? 'bg-brand/5' : 'hover:bg-slate-50')}>
                    <td className="td font-medium">v{v.version}{v.label && <span className="ml-2 text-xs font-normal text-muted">{v.label}</span>}</td>
                    <td className="td">{v.dataVersion}</td>
                    <td className="td"><span className={clsx('rounded-full px-2 py-0.5 text-xs font-medium', STATUS[v.status])}>{v.status === 'ACTIVE' ? 'Active' : v.status === 'DRAFT' ? 'Draft' : 'Retired'}</span></td>
                    <td className="td text-xs text-muted">{v.source === 'copy' ? 'Copy' : v.fileName ?? v.source}</td>
                    <td className="td text-xs text-muted">{when(v.createdAt)}</td>
                    <td className="td text-xs text-muted">{v.activatedAt ? when(v.activatedAt) : '—'}</td>
                    <td className="td text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1">
                        {v.status !== 'ACTIVE' && <button className="btn-primary h-7 px-2 text-xs" disabled={!!busy} onClick={() => act(v, 'activate')}>{busy === `activate:${v.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}Activate</button>}
                        <button className="btn-ghost h-7 px-2 text-xs" disabled={!!busy} onClick={() => act(v, 'copy')} title="Make a draft copy to edit"><Copy className="h-3.5 w-3.5" />Copy</button>
                        <Select className="input h-7 w-auto py-0 text-xs" disabled={!!busy} value="" aria-label="Download" onChange={(e) => { const f = e.target.value as 'xlsx' | 'csv' | 'docx' | 'json'; e.target.value = ''; if (f) download(v, f); }}>
                          <option value="">Download…</option><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option><option value="docx">Word (.docx)</option><option value="json">JSON</option>
                        </Select>
                        {v.status === 'DRAFT' && <button className="btn-ghost h-7 px-2 text-xs text-red-700" disabled={!!busy} onClick={() => act(v, 'delete')} title="Delete draft"><Trash2 className="h-3.5 w-3.5" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
      {full && <VersionDetail v={full} onSaved={async () => { await loadFull(); await load(); }} />}
    </>
  );
}

function VersionDetail({ v, onSaved }: { v: FullVersion; onSaved: () => Promise<void> }) {
  const d = v.data;
  const draft = v.status === 'DRAFT';
  const [settings, setSettings] = useState<Settings>(d.settings);
  const [markets, setMarkets] = useState<MarketRow[]>(d.markets);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => { setSettings(d.settings); setMarkets(d.markets); setSaved(false); }, [d]);
  const dirty = JSON.stringify(settings) !== JSON.stringify(d.settings) || JSON.stringify(markets) !== JSON.stringify(d.markets);
  const grids = useMemo(() => [
    ...Object.entries(d.audiences).map(([k, a]) => ({ key: a.pool, name: `DIY · ${a.name}`, id: `a:${k}` })),
    ...d.tabs.flatMap((t) => t.s.map((s) => ({ key: s.k, name: `${t.name} · ${s.n}`, id: `t:${t.id}:${s.n}` }))),
  ], [d]);
  const [grid, setGrid] = useState(grids[0]?.id ?? '');
  const g = grids.find((x) => x.id === grid);

  const save = async () => {
    setBusy(true); setError(null); setSaved(false);
    try {
      const changed = Object.fromEntries((Object.keys(settings) as (keyof Settings)[]).filter((k) => JSON.stringify(settings[k]) !== JSON.stringify(d.settings[k])).map((k) => [k, settings[k]]));
      const mk = markets.filter((m, i) => JSON.stringify(m) !== JSON.stringify(d.markets[i]));
      await api(`/super-admin/marketplace/rate-cards/${v.id}`, { method: 'PUT', json: { ...(Object.keys(changed).length ? { settings: changed } : {}), ...(mk.length ? { markets: mk } : {}) } });
      setSaved(true); await onSaved();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const setField = (section: keyof Settings, k: string, val: number) => setSettings((s) => ({ ...s, [section]: { ...(s[section] as object), [k]: val } }));

  return (
    <>
      <Section title={`Version ${v.version} · rate card ${d.dataVersion}`} className="mt-5" actions={draft ? (
        <button className="btn-primary" disabled={!dirty || busy} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save draft</button>
      ) : <span className="text-xs text-muted">{v.status === 'ACTIVE' ? 'Active: copy it to change prices.' : 'Retired: kept so earlier quotes can be explained.'}</span>}>
        <div className="mb-4 grid gap-3 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {[['Markets', d.markets.length], ['Price grids', Object.keys(d.pools).length], ['DIY audiences', Object.keys(d.audiences).length], ['LOI × IR bands', `${d.loiFactor.length} × ${d.irBands.length}`], ['Pricing rules', `${v.summary.activeRules} active of ${v.summary.rules}`], ['Currencies', v.summary.currencies.join(', ')]].map(([l, x]) => (
            <div key={l as string} className="rounded-lg border border-line px-3 py-2"><div className="text-xs text-muted">{l}</div><div className="font-medium text-ink">{x}</div></div>
          ))}
        </div>
        {d.priceFactorApplied && <p className="mb-3 text-xs text-muted">Price factor {d.priceFactorApplied.factor} already applied to the grids ({d.priceFactorApplied.date}).</p>}
        {v.notes.length > 0 && <div className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">{v.notes.map((x) => <div key={x}>{x}</div>)}</div>}
        {saved && <div className="mb-3 flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />Draft saved.</div>}
        <ErrorBox error={error} />
        <div className="grid gap-4 lg:grid-cols-2">
          {FIELDS.map((f) => (
            <div key={f.title} className="rounded-lg border border-line p-3">
              <div className="mb-2 text-sm font-medium text-ink">{f.title}</div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
                {f.fields.map(([k, label, unit]) => (
                  <label key={k} className="flex items-center justify-between gap-2 text-xs text-muted">
                    <span>{label}</span>
                    <span className="flex items-center gap-1">
                      <input type="number" step="any" className="input h-7 w-20 px-2 text-right text-xs" disabled={!draft} value={Number((settings[f.section] as Record<string, number>)[k] ?? 0)}
                        onChange={(e) => setField(f.section, k, Number(e.target.value))} aria-label={label} />
                      {unit && <span className="w-12 text-[11px]">{unit}</span>}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="rounded-lg border border-line p-3">
            <div className="mb-2 text-sm font-medium text-ink">Targeting uplift by category <span className="font-normal text-muted">(% of CPI per attribute)</span></div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {Object.entries(settings.categoryUplift).map(([k, val]) => (
                <label key={k} className="flex items-center justify-between gap-2 text-xs text-muted"><span>{k}</span>
                  <input type="number" step="any" className="input h-7 w-20 px-2 text-right text-xs" disabled={!draft} value={val} onChange={(e) => setSettings((s) => ({ ...s, categoryUplift: { ...s.categoryUplift, [k]: Number(e.target.value) } }))} aria-label={`${k} uplift`} />
                </label>
              ))}
            </div>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="mb-2 text-sm font-medium text-ink">Currencies <span className="font-normal text-muted">(per 1 {d.currency})</span></div>
            {settings.currencies.map((c, i) => (
              <label key={c.code} className="flex items-center justify-between gap-2 py-0.5 text-xs text-muted"><span>{c.code} {c.symbol}</span>
                <span className="flex items-center gap-2">
                  <input type="number" step="any" className="input h-7 w-24 px-2 text-right text-xs" disabled={!draft || c.code === d.currency} value={c.rate} onChange={(e) => setSettings((s) => ({ ...s, currencies: s.currencies.map((x, j) => (j === i ? { ...x, rate: Number(e.target.value) } : x)) }))} aria-label={`${c.code} rate`} />
                  <input type="checkbox" disabled={!draft || c.code === d.currency} checked={c.active} onChange={(e) => setSettings((s) => ({ ...s, currencies: s.currencies.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)) }))} aria-label={`${c.code} active`} />
                </span>
              </label>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Markets" className="mt-5">
        <p className="mb-2 text-sm text-muted">Consumer and professional multipliers scale the grid price; the feasibility factor scales the estimated universe. A country not listed is priced on the global baseline.</p>
        <div className="max-h-[420px] overflow-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 bg-white"><tr><th className="th">Market</th><th className="th">Code</th><th className="th">Region</th><th className="th text-right">Consumer ×</th><th className="th text-right">Professional ×</th><th className="th text-right">Feasibility ×</th></tr></thead>
            <tbody>
              {markets.map((m, i) => (
                <tr key={m[0]} className="border-t border-line">
                  <td className="td">{m[0]}</td><td className="td text-xs text-muted">{d.iso[m[0]] ?? '—'}</td><td className="td text-xs text-muted">{m[1]}</td>
                  {[2, 3, 4].map((c) => (
                    <td key={c} className="td text-right">
                      <input type="number" step="0.01" className="input h-7 w-20 px-2 text-right text-xs" disabled={!draft} value={m[c] as number}
                        onChange={(e) => setMarkets((all) => all.map((x, j) => (j === i ? (x.map((y, k) => (k === c ? Number(e.target.value) : y)) as MarketRow) : x)))} aria-label={`${m[0]} column ${c}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Price grids (CPI in USD, LOI × IR)" className="mt-5" actions={
        <Select className="input w-80" value={grid} onChange={(e) => setGrid(e.target.value)} aria-label="Price grid">{grids.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>}>
        {g && d.pools[g.key] && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-xs">
              <thead><tr><th className="th">LOI (min)</th>{d.irBands.map((b) => <th key={b} className="th text-right">IR {b}</th>)}</tr></thead>
              <tbody>{d.pools[g.key]!.map((row) => (
                <tr key={String(row[0])} className="border-t border-line"><td className="td font-medium">{row[0]}</td>{row.slice(1).map((p, i) => <td key={i} className="td text-right tabular-nums">{Number(p).toFixed(2)}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Pricing rules" className="mt-5">
        {settings.rules.length === 0 ? <p className="text-sm text-muted">No rules.</p> : (
          <table className="w-full text-sm">
            <thead><tr><th className="th">Rule</th><th className="th">Level</th><th className="th">Changes</th><th className="th">When</th><th className="th">Active</th></tr></thead>
            <tbody>{settings.rules.map((r, i) => (
              <tr key={r.id} className="border-t border-line">
                <td className="td whitespace-normal">{r.name}</td><td className="td text-xs">{r.level}</td>
                <td className="td text-xs">{r.applies} · {r.method === 'percent' ? `${r.value > 0 ? '+' : ''}${r.value}%` : r.method === 'add' ? `${r.value > 0 ? '+' : ''}$${r.value}` : `${r.method} $${r.value}`}</td>
                <td className="td text-xs text-muted">{Object.entries(r.when ?? {}).map(([k, x]) => `${k} ${x}`).join(', ') || 'always'}{r.expires ? ` · until ${r.expires}` : ''}</td>
                <td className="td"><input type="checkbox" disabled={!draft} checked={r.active !== false} onChange={(e) => setSettings((s) => ({ ...s, rules: s.rules.map((x, j) => (j === i ? { ...x, active: e.target.checked } : x)) }))} aria-label={`${r.name} active`} /></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </Section>
    </>
  );
}

// ───────────────────────────── Simulator ─────────────────────────────

const AUDIENCES: { key: string; name: string; catalogue: string; panels: ('t2o' | 'mfr' | 'mho')[] }[] = [
  { key: 'cons', name: 'Consumers 18+', catalogue: 'adult', panels: ['t2o', 'mfr'] },
  { key: 'b2b', name: 'Business professionals', catalogue: 'adult', panels: ['t2o', 'mfr'] },
  { key: 'teen', name: 'Teens 13–17', catalogue: 'teen', panels: ['t2o', 'mfr'] },
  { key: 'hcp', name: 'Healthcare professionals', catalogue: 'hcp', panels: ['mho'] },
  { key: 'pt', name: 'Patients', catalogue: 'patient', panels: ['mho'] },
  { key: 'cg', name: 'Caregivers', catalogue: 'caregiver', panels: ['mho'] },
  { key: 'tpt', name: 'Teen patients', catalogue: 'teen_patient', panels: ['mho'] },
];
const AUD_TAB: Record<string, string> = { cons: 'cn', teen: 'cn', b2b: 'b2b', hcp: 'hc', pt: 'pt', tpt: 'pt', cg: 'cg' };
const PANEL_NAME = { t2o: 'Turn2Opinion', mfr: 'MyFrequentRewards', mho: 'MyHealthOpinions' };
interface Attr { sourceKey: string; displayName: string; answerType: string; optionCount: number; listName: string | null; parentKey: string | null; presentationCategory: string; setting: { validationErrors: string[]; marketplaceEnabled: boolean; restricted: boolean } | null }
interface Opt { label: string; savedValue: string }
interface Chosen { panel: 't2o' | 'mfr' | 'mho'; key: string; name: string; options: Opt[]; total: number; chosen: string[]; mode: 'target' | 'soft' | 'hard'; targets: Record<string, number> }
interface Result {
  basis: string; rateCardVersion: number; rateCardDataVersion: string; market: string; marketOnRateCard: boolean; priceGrid: string;
  irEntered: number; irEstimated: number; irPricing: number; feasible: number; status: 'ok' | 'edge' | 'over' | 'none'; fieldDays: number | null;
  baseCpi: number; recommendedCpi: number; minimumCpi: number; currency: string; converted: { recommendedCpi: number; minimumCpi: number; rate: number } | null;
  lines: { label: string; amount: number }[]; minimumSteps: { label: string; result: number }[];
  cells: { key: string; kind: string; label: string; target: number | null; capacity: number; ok: boolean }[]; warnings: string[];
}
const STATUS_TEXT: Record<Result['status'], [string, string]> = {
  ok: ['Feasible', 'bg-emerald-50 text-emerald-700'], edge: ['Tight: just above the estimate', 'bg-amber-50 text-amber-800'],
  over: ['Above the estimate', 'bg-red-50 text-red-700'], none: ['Too narrow', 'bg-red-50 text-red-700'],
};

export function SimulatorTab() {
  const [versions, setVersions] = useState<{ items: Version[]; activeId: string | null } | null>(null);
  const [rcId, setRcId] = useState('');
  const [rc, setRc] = useState<RateCardData | null>(null);
  const [audience, setAudience] = useState('cons');
  const [segment, setSegment] = useState('');
  const [country, setCountry] = useState('US');
  const [loi, setLoi] = useState(15);
  const [ir, setIr] = useState(30);
  const [n, setN] = useState(500);
  const [currency, setCurrency] = useState('USD');
  const [interlock, setInterlock] = useState(false);
  const [picks, setPicks] = useState<Chosen[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const aud = AUDIENCES.find((a) => a.key === audience)!;

  useEffect(() => { get<{ items: Version[]; activeId: string | null }>('/super-admin/marketplace/rate-cards').then((l) => { setVersions(l); setRcId(l.activeId ?? l.items[0]?.id ?? ''); }).catch(setError); }, []);
  useEffect(() => { if (rcId) get<FullVersion>(`/super-admin/marketplace/rate-cards/${rcId}`).then((v) => setRc(v.data)).catch(setError); }, [rcId]);
  useEffect(() => { setPicks((p) => p.filter((x) => aud.panels.includes(x.panel))); setSegment(''); }, [aud]);

  const simulate = useCallback(async () => {
    if (!rcId) return;
    setBusy(true); setError(null);
    try {
      setResult(await api<Result>('/super-admin/marketplace/simulate', {
        method: 'POST',
        json: {
          rateCardId: rcId, countryCode: country, audience, rateSegment: segment || undefined, loi, ir, n, currency, interlock,
          selections: picks.filter((p) => p.chosen.length).map((p) => ({ panel: p.panel, key: p.key, chosen: p.chosen, mode: p.mode, ...(p.mode === 'hard' ? { targets: p.targets } : {}) })),
        },
      }));
    } catch (e) { setError(e); setResult(null); } finally { setBusy(false); }
  }, [rcId, country, audience, segment, loi, ir, n, currency, interlock, picks]);
  useEffect(() => { const t = setTimeout(simulate, 350); return () => clearTimeout(t); }, [simulate]);

  if (!versions) return error ? <ErrorBox error={error} /> : <Loading />;
  if (!versions.items.length) return <div className="card p-6 text-sm text-muted">Import a rate card first (Rate card tab).</div>;
  const markets = rc ? rc.markets.filter((m) => rc.iso[m[0]]).sort((a, b) => a[0].localeCompare(b[0])) : [];
  const tab = rc?.tabs.find((t) => t.id === AUD_TAB[audience]);

  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900">
        Try any audience on any rate card version, the way a Marketplace user will see it. CPI and feasibility come from SampTrek&apos;s own model:
        feasibility is an <strong>estimate</strong>, not a live panel count. Attributes are shown by their short names.
      </div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-5">
          <Section title="Audience">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Rate card"><Select className="input" value={rcId} onChange={(e) => setRcId(e.target.value)}>{versions.items.map((v) => <option key={v.id} value={v.id}>v{v.version} · {v.dataVersion}{v.status === 'ACTIVE' ? ' (active)' : v.status === 'DRAFT' ? ' (draft)' : ' (retired)'}</option>)}</Select></Field>
              <Field label="Audience"><Select className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>{AUDIENCES.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</Select></Field>
              <Field label="Rate card segment"><Select className="input" value={segment} onChange={(e) => setSegment(e.target.value)}><option value="">Standard DIY price</option>{tab && tab.id !== 'cn' && tab.s.map((s) => <option key={s.n} value={s.n}>{s.n}</option>)}</Select></Field>
              <Field label="Country"><Select className="input" value={country} onChange={(e) => setCountry(e.target.value)}>{markets.map((m) => <option key={m[0]} value={rc!.iso[m[0]]}>{m[0]}</option>)}</Select></Field>
              <Field label="Completes"><input type="number" className="input" min={1} value={n} onChange={(e) => setN(Math.max(1, Number(e.target.value)))} /></Field>
              <Field label="LOI (minutes)"><input type="number" className="input" min={1} max={60} value={loi} onChange={(e) => setLoi(Number(e.target.value))} /></Field>
              <Field label="Expected IR (%)"><input type="number" className="input" min={1} max={100} value={ir} onChange={(e) => setIr(Number(e.target.value))} /></Field>
              <Field label="Currency"><Select className="input" value={currency} onChange={(e) => setCurrency(e.target.value)}>{(rc?.settings.currencies ?? []).filter((c) => c.active).map((c) => <option key={c.code}>{c.code}</option>)}</Select></Field>
            </div>
          </Section>
          <AttributePicker aud={aud} country={country} picks={picks} setPicks={setPicks} interlock={interlock} setInterlock={setInterlock} n={n} />
        </div>
        <div className="xl:sticky xl:top-20 xl:self-start">
          <ResultCard r={result} busy={busy} error={error} />
        </div>
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-xs font-medium text-muted"><span className="mb-1 block">{label}</span>{children}</label>;
}

function AttributePicker({ aud, country, picks, setPicks, interlock, setInterlock, n }: {
  aud: (typeof AUDIENCES)[number]; country: string; picks: Chosen[]; setPicks: (f: (p: Chosen[]) => Chosen[]) => void; interlock: boolean; setInterlock: (v: boolean) => void; n: number;
}) {
  const [panel, setPanel] = useState(aud.panels[0]!);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Attr[]>([]);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { if (!aud.panels.includes(panel)) setPanel(aud.panels[0]!); }, [aud, panel]);
  useEffect(() => {
    const t = setTimeout(() => {
      const s = new URLSearchParams({ panel, audience: aud.catalogue, filterable: 'true', pageSize: '12' });
      if (q.trim()) s.set('q', q.trim());
      get<{ items: Attr[] }>(`/super-admin/marketplace/catalogue/attributes?${s}`)
        .then((r) => setFound([...new Map(r.items.filter((a) => !a.setting?.validationErrors.length && a.setting?.marketplaceEnabled !== false && (a.optionCount > 0 || !!a.listName || /^age$/i.test(a.sourceKey))).map((a) => [a.sourceKey, a] as const)).values()]))
        .catch(setError);
    }, 250);
    return () => clearTimeout(t);
  }, [panel, q, aud]);
  /** Answers that differ by country (income bands, states) are shown for the chosen country only. */
  const optionsFor = useCallback(async (pnl: string, key: string) => {
    const r = await get<{ options: Opt[]; total: number }>(`/super-admin/marketplace/model/attributes/${pnl}/${encodeURIComponent(key)}?country=${encodeURIComponent(country)}`);
    return { items: r.options, total: r.total };
  }, [country]);
  const add = async (a: Attr) => {
    if (picks.some((p) => p.panel === panel && p.key === a.sourceKey)) return;
    try {
      const r = await optionsFor(panel, a.sourceKey);
      setPicks((p) => [...p, { panel, key: a.sourceKey, name: a.displayName, options: r.items, total: r.total, chosen: [], mode: 'target', targets: {} }]);
    } catch (e) { setError(e); }
  };
  const picksRef = useRef(picks);
  picksRef.current = picks;
  useEffect(() => {
    // A new country: reload each attribute's answers and keep only the chosen ones that still apply.
    Promise.all(picksRef.current.map(async (p) => {
      const r = await optionsFor(p.panel, p.key);
      const valid = new Set(r.items.map((o) => o.savedValue));
      return { ...p, options: r.items, total: r.total, chosen: p.chosen.filter((c) => valid.has(c)) };
    })).then((next) => { if (next.length) setPicks(() => next); }).catch(setError);
  }, [optionsFor, setPicks]);
  const update = (i: number, f: (p: Chosen) => Chosen) => setPicks((all) => all.map((p, j) => (j === i ? f(p) : p)));
  const hard = picks.filter((p) => p.mode === 'hard' && p.chosen.length).length;

  return (
    <Section title="Targeting">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {aud.panels.length > 1 && <Select className="input w-52" value={panel} onChange={(e) => setPanel(e.target.value as Chosen['panel'])} aria-label="Panel">{aud.panels.map((p) => <option key={p} value={p}>{PANEL_NAME[p]}</option>)}</Select>}
        <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" /><input className="input w-72 pl-8" placeholder="Find an attribute (age, income, diabetes…)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <ErrorBox error={error} />
      <div className="mb-4 flex flex-wrap gap-1.5">
        {found.map((a) => (
          <button key={a.sourceKey} onClick={() => add(a)} disabled={picks.some((p) => p.panel === panel && p.key === a.sourceKey)}
            className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs text-ink hover:border-brand hover:text-brand disabled:opacity-40">
            <Plus className="h-3 w-3" />{a.displayName}{a.setting?.restricted && <span className="text-amber-700">· sensitive</span>}
          </button>
        ))}
        {!found.length && <span className="text-xs text-muted">No attribute found.</span>}
      </div>
      {picks.length === 0 ? <p className="text-sm text-muted">No targeting: the price is for the whole audience.</p> : (
        <div className="space-y-3">
          {picks.map((p, i) => (
            <div key={`${p.panel}:${p.key}`} className="rounded-lg border border-line p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-medium text-ink">{p.name} <span className="text-xs font-normal text-muted">{PANEL_NAME[p.panel]}{p.total > p.options.length ? ` · first ${p.options.length} of ${p.total.toLocaleString()} answers` : ''}</span></div>
                <div className="flex items-center gap-2">
                  <Select className="input h-8 w-36 py-0 text-xs" value={p.mode} onChange={(e) => update(i, (x) => ({ ...x, mode: e.target.value as Chosen['mode'] }))} aria-label={`${p.name} quota`}>
                    <option value="target">Filter only</option><option value="soft">Soft quota</option><option value="hard">Hard quota</option>
                  </Select>
                  <button className="btn-ghost h-7 px-1.5" onClick={() => setPicks((all) => all.filter((_, j) => j !== i))} aria-label={`Remove ${p.name}`}><X className="h-4 w-4" /></button>
                </div>
              </div>
              <div className="flex max-h-40 flex-wrap gap-1.5 overflow-auto">
                {p.options.map((o) => {
                  const on = p.chosen.includes(o.savedValue);
                  return (
                    <span key={o.savedValue} className={clsx('inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs', on ? 'border-brand bg-brand/10 text-brand' : 'border-line text-ink')}>
                      <button onClick={() => update(i, (x) => ({ ...x, chosen: on ? x.chosen.filter((c) => c !== o.savedValue) : [...x.chosen, o.savedValue] }))}>{o.label}</button>
                      {on && p.mode === 'hard' && (
                        <input type="number" min={0} className="h-5 w-14 rounded border border-brand/40 px-1 text-right text-[11px]" placeholder={String(Math.round(n / p.chosen.length))}
                          value={p.targets[o.savedValue] ?? ''} onChange={(e) => update(i, (x) => ({ ...x, targets: { ...x.targets, [o.savedValue]: Number(e.target.value) } }))} aria-label={`${o.label} completes`} />
                      )}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
          {hard >= 2 && <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={interlock} onChange={(e) => setInterlock(e.target.checked)} />Interlock the hard quotas</label>}
        </div>
      )}
    </Section>
  );
}

function ResultCard({ r, busy, error }: { r: Result | null; busy: boolean; error: unknown }) {
  return (
    <Section title={<span className="flex items-center gap-2">Price and feasibility {busy && <Loader2 className="h-4 w-4 animate-spin text-muted" />}</span>}>
      <ErrorBox error={error} />
      {!r ? (!error && <Loading />) : (
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-lg bg-brand/5 p-3"><div className="text-xs text-muted">Recommended CPI</div><div className="text-2xl font-semibold text-brand">{money(r.recommendedCpi)}</div>{r.converted && <div className="text-xs text-muted">{money(r.converted.recommendedCpi, r.currency)}</div>}</div>
            <div className="rounded-lg border border-line p-3"><div className="text-xs text-muted">Minimum CPI</div><div className="text-2xl font-semibold text-ink">{money(r.minimumCpi)}</div>{r.converted && <div className="text-xs text-muted">{money(r.converted.minimumCpi, r.currency)}</div>}</div>
          </div>
          <div className="rounded-lg border border-line p-3">
            <div className="flex items-center justify-between"><span className="text-xs text-muted">Estimated feasible completes</span><span className={clsx('rounded-full px-2 py-0.5 text-xs font-medium', STATUS_TEXT[r.status][1])}>{STATUS_TEXT[r.status][0]}</span></div>
            <div className="mt-1 text-2xl font-semibold text-ink">{r.feasible.toLocaleString()}</div>
            <div className="text-xs text-muted">Estimate from SampTrek&apos;s model, not a live panel count{r.fieldDays ? ` · about ${r.fieldDays} days in field` : ''}</div>
            <div className="mt-1 text-xs text-muted">IR entered {r.irEntered}% · after targeting {r.irEstimated}% · priced at {r.irPricing}%</div>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">How the recommended CPI is built</div>
            <table className="w-full text-xs"><tbody>
              {r.lines.map((l, i) => <tr key={i} className="border-t border-line"><td className="py-1 pr-2">{l.label}</td><td className="py-1 text-right tabular-nums">{i === 0 ? '' : l.amount >= 0 ? '+' : ''}{l.amount.toFixed(2)}</td></tr>)}
              <tr className="border-t-2 border-line font-medium"><td className="py-1">Recommended</td><td className="py-1 text-right">{r.recommendedCpi.toFixed(2)}</td></tr>
            </tbody></table>
          </div>
          <div>
            <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Minimum CPI</div>
            <table className="w-full text-xs"><tbody>{r.minimumSteps.map((s, i) => <tr key={i} className="border-t border-line"><td className="py-1 pr-2">{s.label}</td><td className="py-1 text-right tabular-nums">{s.result.toFixed(2)}</td></tr>)}</tbody></table>
          </div>
          {r.cells.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Quota cells</div>
              <table className="w-full text-xs"><thead><tr><th className="text-left font-normal text-muted">Cell</th><th className="text-right font-normal text-muted">Target</th><th className="text-right font-normal text-muted">Estimated</th></tr></thead>
                <tbody>{r.cells.map((c) => <tr key={c.key} className={clsx('border-t border-line', !c.ok && 'text-red-700')}><td className="py-1 pr-2">{c.label}{c.kind === 'soft' && ' (soft)'}</td><td className="py-1 text-right">{c.target ?? '—'}</td><td className="py-1 text-right">{c.capacity.toLocaleString()}</td></tr>)}</tbody></table>
            </div>
          )}
          {r.warnings.length > 0 && <div className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">{r.warnings.map((w) => <div key={w}>{w}</div>)}</div>}
          <div className="text-[11px] text-muted">Rate card v{r.rateCardVersion} ({r.rateCardDataVersion}) · {r.market}{!r.marketOnRateCard && ' (global baseline)'}</div>
        </div>
      )}
    </Section>
  );
}
