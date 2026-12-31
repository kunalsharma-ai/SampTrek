'use client';
/**
 * Console Admin → Marketplace → CPI & feasibility model (docs/MARKETPLACE_RATE_CARD.md "Prebuilt numbers").
 * Every attribute has a prebuilt targeting uplift and every answer a prebuilt share; the Console Admin can change
 * any of them and reset them. Only the short name is shown, as Marketplace users will see it.
 */
import clsx from 'clsx';
import { CheckCircle2, Loader2, RotateCcw, Search, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ErrorBox, Loading, Section } from '@/components/ui';
import { api, get } from '@/lib/api';
import { Select } from '@/components/form/select';

type Panel = 't2o' | 'mfr' | 'mho';
const PANELS: [Panel, string][] = [['t2o', 'Turn2Opinion'], ['mfr', 'MyFrequentRewards'], ['mho', 'MyHealthOpinions']];
interface Uplift { prebuilt: number; value: number; changed: boolean }
interface Row { panel: Panel; sourceKey: string; name: string; category: string; answerType: string; optionCount: number; listName: string | null; audiences: string[]; offered: boolean; restricted: boolean; uplift: Uplift; changedShares: number }
interface Detail {
  panel: Panel; sourceKey: string; name: string; category: string; answerType: string; multiple: boolean; list: boolean; total: number; byCountry: boolean; uplift: Uplift;
  options: { label: string; savedValue: string; country: string | null; prebuiltPct: number; sharePct: number; changed: boolean }[];
}

export function ModelTab() {
  const [panel, setPanel] = useState<Panel>('t2o');
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [changed, setChanged] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: Row[]; total: number; pageSize: number } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); setOpen(null); }, [panel, dq, changed]);
  const load = useCallback(() => {
    const s = new URLSearchParams({ panel, page: String(page), pageSize: '25' });
    if (dq) s.set('q', dq);
    if (changed) s.set('changed', 'true');
    return get<{ items: Row[]; total: number; pageSize: number }>(`/super-admin/marketplace/model/attributes?${s}`).then(setData).catch(setError);
  }, [panel, page, dq, changed]);
  useEffect(() => { load(); }, [load]);
  const last = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900">
        SampTrek has prebuilt numbers for every attribute: a <strong>targeting uplift</strong> (% added to the CPI when the attribute is used, from the rate card&apos;s category)
        and a <strong>share</strong> for every answer (% of the audience who give it, which sets feasibility). Change any number to your own; <em>Reset</em> brings the prebuilt one back.
        Changes price new quotes only.
      </div>
      <Section title="CPI & feasibility model">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select className="input w-52" value={panel} onChange={(e) => setPanel(e.target.value as Panel)} aria-label="Panel">{PANELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" /><input className="input w-64 pl-8" placeholder="Search attribute" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={changed} onChange={(e) => setChanged(e.target.checked)} />Only changed</label>
        </div>
        <ErrorBox error={error} />
        {!data ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-sm">
              <thead><tr><th className="th">Attribute (short name)</th><th className="th">Category</th><th className="th">Answers</th><th className="th text-right">Targeting uplift</th><th className="th">Answer shares</th></tr></thead>
              <tbody>
                {data.items.map((r) => (
                  <ModelRow key={r.sourceKey} r={r} open={open === r.sourceKey} onToggle={() => setOpen(open === r.sourceKey ? null : r.sourceKey)} onSaved={load} />
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex items-center justify-between text-xs text-muted">
              <span>{data.total === 0 ? 'Nothing found' : `${(page - 1) * data.pageSize + 1}–${Math.min(data.total, page * data.pageSize)} of ${data.total.toLocaleString()}`}</span>
              <div className="flex gap-1"><button className="btn-ghost h-7 px-2 text-xs" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><button className="btn-ghost h-7 px-2 text-xs" disabled={page >= last} onClick={() => setPage(page + 1)}>Next</button></div>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}

function ModelRow({ r, open, onToggle, onSaved }: { r: Row; open: boolean; onToggle: () => void; onSaved: () => void }) {
  return (
    <>
      <tr className={clsx('cursor-pointer border-t border-line align-top', open ? 'bg-brand/5' : 'hover:bg-slate-50')} onClick={onToggle}>
        <td className="td whitespace-normal">
          <div className="font-medium text-ink">{r.name}</div>
          <div className="text-xs text-muted"><code>{r.sourceKey}</code>{r.restricted && <span className="ml-2 inline-flex items-center gap-1 text-amber-700"><ShieldAlert className="h-3 w-3" />sensitive</span>}{!r.offered && <span className="ml-2">switched off</span>}</div>
        </td>
        <td className="td text-xs">{r.category}</td>
        <td className="td text-xs text-muted">{r.answerType} · {r.optionCount.toLocaleString()}</td>
        <td className="td text-right">{r.uplift.value}%{r.uplift.changed ? <span className="ml-1 rounded bg-brand/10 px-1 text-[11px] text-brand">yours</span> : <span className="ml-1 text-[11px] text-muted">prebuilt</span>}</td>
        <td className="td text-xs">{r.changedShares ? <span className="rounded bg-brand/10 px-1.5 py-0.5 text-brand">{r.changedShares} changed</span> : <span className="text-muted">prebuilt</span>}<span className="ml-2 text-brand underline">{open ? 'Close' : 'Open'}</span></td>
      </tr>
      {open && <tr><td colSpan={5} className="border-t border-line bg-slate-50/60 p-4"><AttributeEditor panel={r.panel} sourceKey={r.sourceKey} onSaved={onSaved} /></td></tr>}
    </>
  );
}

function AttributeEditor({ panel, sourceKey, onSaved }: { panel: Panel; sourceKey: string; onSaved: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [country, setCountry] = useState('');
  const [countries, setCountries] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [uplift, setUplift] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    const s = new URLSearchParams();
    if (country) s.set('country', country);
    if (q.trim()) s.set('q', q.trim());
    return get<Detail>(`/super-admin/marketplace/model/attributes/${panel}/${encodeURIComponent(sourceKey)}?${s}`).then((x) => {
      setD(x); setUplift(String(x.uplift.value)); setEdits({});
      if (!country) setCountries([...new Set(x.options.map((o) => o.country).filter(Boolean))].sort() as string[]);
    }).catch(setError);
  }, [panel, sourceKey, country, q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  const save = async (body: unknown, method: 'PUT' | 'DELETE' = 'PUT') => {
    setBusy(true); setError(null); setSaved(false);
    try {
      const x = await api<Detail>(`/super-admin/marketplace/model/attributes/${panel}/${encodeURIComponent(sourceKey)}`, method === 'PUT' ? { method, json: body } : { method });
      setD(x); setUplift(String(x.uplift.value)); setEdits({}); setSaved(true); onSaved();
      if (country || q) load();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  if (!d) return error ? <ErrorBox error={error} /> : <Loading />;
  const shown = d.options;
  const sum = shown.reduce((a, o) => a + (edits[o.savedValue] !== undefined ? Number(edits[o.savedValue]) || 0 : o.sharePct), 0);
  const dirty = Object.keys(edits).length > 0 || Number(uplift) !== d.uplift.value;
  const submit = () => save({
    ...(Number(uplift) !== d.uplift.value ? { upliftPct: Number(uplift) } : {}),
    ...(Object.keys(edits).length ? { shares: Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v === '' ? null : Number(v)])) } : {}),
  });

  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-end gap-4">
        <label className="text-xs text-muted">Targeting uplift (% of CPI)
          <div className="mt-1 flex items-center gap-2">
            <input type="number" step="0.1" min={0} max={100} className="input h-8 w-24 text-right" value={uplift} onChange={(e) => setUplift(e.target.value)} aria-label="Targeting uplift" />
            <span className="text-[11px]">prebuilt {d.uplift.prebuilt}% ({d.category})</span>
            {d.uplift.changed && <button className="btn-ghost h-7 px-2 text-xs" disabled={busy} onClick={() => save({ upliftPct: null })}><RotateCcw className="h-3.5 w-3.5" />Prebuilt</button>}
          </div>
        </label>
        {(d.byCountry || countries.length > 0) && (
          <label className="text-xs text-muted">Country
            <Select className="input mt-1 h-8 w-40" value={country} onChange={(e) => setCountry(e.target.value)}><option value="">All countries</option>{countries.map((c) => <option key={c}>{c}</option>)}</Select>
          </label>
        )}
        {(d.list || d.options.length > 15) && <label className="text-xs text-muted">Find an answer<input className="input mt-1 h-8 w-48" value={q} onChange={(e) => setQ(e.target.value)} placeholder={d.list ? 'Whole word, e.g. mumbai' : ''} /></label>}
        <div className="ml-auto flex gap-2">
          <button className="btn-ghost h-8 text-xs" disabled={busy} onClick={() => save(null, 'DELETE')}><RotateCcw className="h-3.5 w-3.5" />Reset all to prebuilt</button>
          <button className="btn-primary h-8 text-xs" disabled={!dirty || busy} onClick={submit}>{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}Save</button>
        </div>
      </div>
      {saved && <div className="flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" />Saved. New quotes use these numbers.</div>}
      <ErrorBox error={error} />
      <p className="text-xs text-muted">
        {d.multiple ? 'Multiple choice: each answer is the % of the audience who pick it (they need not add up to 100).' : 'Single choice: shares should add up to about 100% per country.'}
        {d.list && ` A list of ${d.total.toLocaleString()} answers: the first ${Math.min(200, d.total)} are shown; find any other by name.`}
        {' '}Empty a box to go back to the prebuilt share.
      </p>
      <div className="max-h-[380px] overflow-auto rounded-lg border border-line bg-white">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-white"><tr><th className="th">Answer</th>{d.byCountry && <th className="th">Country</th>}<th className="th text-right">Prebuilt</th><th className="th text-right">Share used</th></tr></thead>
          <tbody>
            {shown.map((o) => {
              const v = edits[o.savedValue] ?? String(o.sharePct);
              return (
                <tr key={`${o.country}|${o.savedValue}`} className="border-t border-line">
                  <td className="td whitespace-normal">{o.label}</td>
                  {d.byCountry && <td className="td text-xs text-muted">{o.country ?? 'all'}</td>}
                  <td className="td text-right text-xs text-muted tabular-nums">{o.prebuiltPct}%</td>
                  <td className="td text-right">
                    <span className="inline-flex items-center gap-1">
                      <input type="number" step="0.1" min={0} max={100} className={clsx('input h-7 w-20 px-2 text-right text-xs', (o.changed || edits[o.savedValue] !== undefined) && 'border-brand text-brand')}
                        value={v} onChange={(e) => setEdits((x) => ({ ...x, [o.savedValue]: e.target.value }))} aria-label={`${o.label} share`} />%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {!d.multiple && !d.list && (!d.byCountry || country) && (
            <tfoot><tr className="border-t-2 border-line"><td className="td font-medium" colSpan={d.byCountry ? 3 : 2}>Total</td><td className={clsx('td text-right font-medium', Math.abs(sum - 100) > 5 && 'text-amber-700')}>{Math.round(sum * 10) / 10}%</td></tr></tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
