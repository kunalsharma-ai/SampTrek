'use client';
import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Lock, Pencil, Search, ShieldAlert, Upload } from 'lucide-react';
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ErrorBox, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { ModelTab } from './model';
import { RateCardTab, SimulatorTab } from './rate-card';
import { TemplatesTab } from './templates';

type Panel = 't2o' | 'mfr' | 'mho';
type State = '' | 'on' | 'off' | 'restricted' | 'blocked';
interface Counts { attributes: number; options: number; lists: Record<string, number>; audiences: Record<string, number>; partialAudiences: string[] }
interface Diff { totals: { added: number; removed: number; changed: number }; added: string[]; removed: string[]; changed: string[] }
interface Import { id: string; version: number; status: string; fileName: string; createdAt: string; counts: Counts; diff: Diff | null; warnings?: string[]; title?: string }
interface PanelSummary { panel: Panel; name: string; active: Import | null; history: Import[]; enabled: number; restricted: number; off: number; neverOffered: number }
interface Summary { panels: PanelSummary[]; audiences: Record<string, string>; categories: string[] }
interface SettingRef { id: string; validationErrors: string[]; restricted: boolean; marketplaceEnabled: boolean; displayName: string | null }
interface Attribute {
  id: string; sourceKey: string; label: string; profileSection: string; audience: string; answerType: string; optionCount: number; listName: string | null;
  shortLabel: string; displayName: string; parentKey: string | null; shownOnlyAfter: string | null; suggestedMadp: string | null; sensitivity: string; directIdentifier: boolean; presentationCategory: string; partial: boolean; setting: SettingRef | null;
}
interface Option { label: string; savedValue: string; parentValue: string | null; askedOf: string | null }
interface Setting {
  id: string; panel: Panel; sourceKey: string; label: string | null; shortLabel: string | null; displayName: string | null; name: string; answerType: string | null; optionCount: number; category: string | null; audiences: string[]; inCatalogue: boolean;
  validationErrors: string[]; restricted: boolean; marketplaceEnabled: boolean; manuallySet: boolean; updatedAt: string;
}
interface Paged<T> { items: T[]; total: number; page: number; pageSize: number }

const ERRORS: Record<string, string> = {
  DIRECT_IDENTIFIER: 'Personal data',
  FREE_TEXT: 'Free text',
};
const when = (d: string) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const n = (v: number) => v.toLocaleString();

function Availability({ s }: { s: SettingRef | null }) {
  if (!s) return <span className="text-xs text-muted">—</span>;
  if (s.validationErrors.length) return <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Never offered</span>;
  if (!s.marketplaceEnabled) return <span className="inline-flex whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">Switched off</span>;
  return <span className={clsx('inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', s.restricted ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700')}>{s.restricted ? 'Offered, restricted' : 'Offered'}</span>;
}

function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-muted">
      <span>{total === 0 ? 'Nothing found' : `${n((page - 1) * pageSize + 1)}–${n(Math.min(total, page * pageSize))} of ${n(total)}`}</span>
      <div className="flex gap-1">
        <button className="btn-ghost h-7 px-2 text-xs" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button className="btn-ghost h-7 px-2 text-xs" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button>
      </div>
    </div>
  );
}

/** Debounced value, so a search box asks the server once the typing stops. */
function useDebounced<T>(v: T, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

/**
 * Console Admin → Marketplace (docs/MARKETPLACE_CATALOGUE.md): the panels' attribute catalogues, imported from their
 * own workbooks with the original keys, and which attributes SampTrek's Marketplace offers for targeting. SampTrek
 * has no MADP connection: Supply360 matches the launched attributes to MADP itself.
 */
export default function MarketplaceAdminPage() {
  const [tab, setTab] = useState<'catalogue' | 'targeting' | 'rate-card' | 'model' | 'simulator' | 'templates'>('catalogue');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Summary>('/super-admin/marketplace/catalogue').then(setSummary).catch(setError), []);
  useEffect(() => { load(); }, [load]);
  if (!summary) return error ? <ErrorBox error={error} /> : <Loading />;
  return (
    <>
      <PageHeader title="Marketplace" subtitle="The attributes and segments of Turn2Opinion, MyFrequentRewards and MyHealthOpinions, which of them the Marketplace offers for targeting, and the rate card that prices them." />
      <div className="mb-5 flex flex-wrap gap-1 rounded-lg bg-slate-100 p-1 text-sm sm:w-max">
        {([['catalogue', 'Attribute catalogue'], ['targeting', 'Targeting availability'], ['rate-card', 'Rate card'], ['model', 'CPI & feasibility model'], ['simulator', 'Simulator'], ['templates', 'Ready-made audiences']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={clsx('rounded-md px-4 py-1.5', tab === k ? 'bg-white font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}>{l}</button>
        ))}
      </div>
      <ErrorBox error={error} />
      {tab === 'catalogue' ? <Catalogue summary={summary} reload={load} /> : tab === 'targeting' ? <Targeting summary={summary} reload={load} /> : tab === 'rate-card' ? <RateCardTab /> : tab === 'model' ? <ModelTab /> : tab === 'templates' ? <TemplatesTab /> : <SimulatorTab />}
    </>
  );
}

function Catalogue({ summary, reload }: { summary: Summary; reload: () => void }) {
  const [panel, setPanel] = useState<Panel>(summary.panels.find((p) => p.active)?.panel ?? 't2o');
  const [note, setNote] = useState<ReactNode>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const upload = async (f: File) => {
    setBusy(true); setError(null); setNote(null);
    try {
      const fd = new FormData();
      fd.append('file', f);
      const r = await api<{ duplicate: boolean; import: Import & { panel: Panel } }>('/super-admin/marketplace/catalogue/import', { method: 'POST', body: fd });
      const name = summary.panels.find((p) => p.panel === r.import.panel)?.name ?? r.import.panel;
      setNote(r.duplicate
        ? `This exact file is already version ${r.import.version} of ${name}. Nothing changed.`
        : `${name} version ${r.import.version} is now active: ${n(r.import.counts.attributes)} attributes, ${n(r.import.counts.options)} options.`);
      setPanel(r.import.panel);
      reload();
    } catch (e) { setError(e); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  const p = summary.panels.find((x) => x.panel === panel)!;
  return (
    <>
      <div className="mb-5 grid gap-3 md:grid-cols-3">
        {summary.panels.map((x) => (
          <button key={x.panel} onClick={() => setPanel(x.panel)}
            className={clsx('card p-4 text-left transition-shadow', panel === x.panel ? 'ring-2 ring-brand' : 'hover:shadow-md')}>
            <div className="flex items-center gap-2 font-medium text-ink"><FileSpreadsheet className="h-4 w-4 text-brand" />{x.name}</div>
            {x.active ? (
              <div className="mt-2 space-y-0.5 text-xs text-muted">
                <div>Version {x.active.version} · {when(x.active.createdAt)}</div>
                <div>{n(x.active.counts.attributes)} attributes · {n(x.active.counts.options)} options</div>
                <div>{n(x.enabled)} offered ({n(x.restricted)} restricted) · {n(x.neverOffered)} never offered{x.off ? ` · ${n(x.off)} switched off` : ''}</div>
              </div>
            ) : <div className="mt-2 text-xs text-muted">Not imported yet</div>}
          </button>
        ))}
      </div>
      <Section title="Import a panel workbook" actions={
        <>
          {p.active && (
            <select className="input h-9 w-auto text-sm" disabled={busy} value="" aria-label={`Download ${p.name}`} onChange={(e) => {
              const f = e.target.value; e.target.value = '';
              if (f) downloadFile(`/super-admin/marketplace/catalogue/${p.panel}/export?format=${f}`, `${p.name} attributes and options.${f}`).catch(setError);
            }}>
              <option value="">Download {p.name}…</option><option value="xlsx">Excel (.xlsx)</option><option value="csv">CSV</option><option value="docx">Word (.docx)</option><option value="html">HTML</option>
            </select>
          )}
          <input ref={file} type="file" accept=".xlsx,.csv,.docx,.html,.htm" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button className="btn-primary" disabled={busy} onClick={() => file.current?.click()}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{busy ? 'Importing…' : 'Choose file'}</button>
        </>}>
        <p className="text-sm text-muted">Upload the panel's &quot;attributes and options&quot; file as Excel (.xlsx), CSV, Word (.docx) or HTML. To change attributes, download the active version in any of these, edit it and upload it back (keep the sheet names and header rows). The panel is read from its Read me sheet. Keys, sections, answer types, option labels and saved values are kept exactly as in the file; a new file becomes the next version and the page lists what changed. A big panel takes up to a minute.</p>
        {note && <div className="mt-3 flex items-center gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{note}</div>}
        <div className="mt-3"><ErrorBox error={error} /></div>
      </Section>
      {p.active && <PanelDetail p={p} summary={summary} />}
    </>
  );
}

function PanelDetail({ p, summary }: { p: PanelSummary; summary: Summary }) {
  const a = p.active!;
  const diff = a.diff;
  return (
    <>
      <Section title={`${p.name}: version ${a.version}`}>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-muted">Audiences in this file</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {Object.entries(a.counts.audiences).map(([k, v]) => (
                <li key={k}>{summary.audiences[k] ?? k}: {n(v)} attributes{a.counts.partialAudiences.includes(k) && <span className="ml-2 rounded bg-amber-50 px-1.5 text-xs text-amber-700">partial in the file</span>}</li>
              ))}
            </ul>
            {Object.keys(a.counts.lists).length > 0 && <>
              <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Long lists (searched on the server)</div>
              <ul className="mt-1 space-y-0.5 text-sm">{Object.entries(a.counts.lists).map(([k, v]) => <li key={k}>{k}: {n(v)} rows</li>)}</ul>
            </>}
          </div>
          <div>
            {diff && <>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">Changed since version {a.version - 1}</div>
              <div className="mt-1 text-sm">{diff.totals.added} added · {diff.totals.removed} removed · {diff.totals.changed} changed</div>
              {diff.removed.length > 0 && <div className="mt-1 text-xs text-muted">Removed: {diff.removed.slice(0, 12).join(', ')}{diff.totals.removed > 12 ? '…' : ''}</div>}
            </>}
            <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Versions</div>
            <ul className="mt-1 space-y-0.5 text-sm">
              {p.history.map((h) => <li key={h.id}>v{h.version} · {h.fileName} · {when(h.createdAt)} {h.status === 'ACTIVE' ? <span className="text-emerald-700">active</span> : <span className="text-muted">retired</span>}</li>)}
            </ul>
            <div className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Notes in the file</div>
            {a.warnings?.length ? <ul className="mt-1 space-y-1">{a.warnings.map((w) => <li key={w} className="flex gap-2 text-xs text-amber-800"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{w}</li>)}</ul> : <div className="mt-1 text-xs text-muted">No notes about missing or partial data.</div>}
          </div>
        </div>
      </Section>
      <Attributes panel={p.panel} summary={summary} />
    </>
  );
}

function Attributes({ panel, summary }: { panel: Panel; summary: Summary }) {
  const [audience, setAudience] = useState('');
  const [category, setCategory] = useState('');
  const [filterable, setFilterable] = useState(false);
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Attribute> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [open, setOpen] = useState<Attribute | null>(null);
  useEffect(() => { setPage(1); }, [panel, audience, category, filterable, dq]);
  useEffect(() => {
    const s = new URLSearchParams({ panel, page: String(page), pageSize: '25' });
    if (audience) s.set('audience', audience);
    if (category) s.set('category', category);
    if (filterable) s.set('filterable', 'true');
    if (dq) s.set('q', dq);
    get<Paged<Attribute>>(`/super-admin/marketplace/catalogue/attributes?${s}`).then(setData).catch(setError);
  }, [panel, audience, category, filterable, dq, page]);
  const audiences = Object.keys(summary.panels.find((p) => p.panel === panel)?.active?.counts.audiences ?? {});
  return (
    <Section title="Attributes">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" /><input className="input w-64 pl-8" placeholder="Search name, key or section" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <select className="input w-48" value={audience} onChange={(e) => setAudience(e.target.value)} aria-label="Audience">
          <option value="">All audiences</option>{audiences.map((a) => <option key={a} value={a}>{summary.audiences[a] ?? a}</option>)}
        </select>
        <select className="input w-56" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">All categories</option>{summary.categories.map((c) => <option key={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm"><Toggle checked={filterable} onChange={setFilterable} />Hide personal data</label>
      </div>
      <ErrorBox error={error} />
      {!data ? <Loading /> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr><th className="th">Short name (users see this)</th><th className="th">Key (from the file)</th><th className="th">Section</th><th className="th">Answer type</th><th className="th text-right">Options</th><th className="th">Category</th><th className="th">Marketplace</th></tr></thead>
            <tbody>
              {data.items.map((a) => (
                <tr key={a.id} className="cursor-pointer border-t border-line align-top hover:bg-sunken" onClick={() => setOpen(a)}>
                  <td className="td min-w-[260px] max-w-[420px] whitespace-normal font-medium text-ink">
                    {a.displayName}
                    {a.directIdentifier && <span title="Personal contact detail or identifier: never a targeting filter" className="ml-2 inline-flex items-center gap-1 rounded bg-red-50 px-1.5 text-xs text-red-700"><Lock className="h-3 w-3" />Identifier</span>}
                    {a.sensitivity === 'special_category' && <span title="Sensitive answer: restricted" className="ml-2 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 text-xs text-amber-800"><ShieldAlert className="h-3 w-3" />Sensitive</span>}
                    {a.label !== a.displayName && <div className="text-xs font-normal text-muted" title="The panel's question. Only the Super Admin sees it; users see the short name.">Question: {a.label}</div>}
                    <div className="text-xs text-muted">{summary.audiences[a.audience] ?? a.audience}{a.parentKey ? ` · shown after ${a.parentKey}` : ''}</div>
                  </td>
                  <td className="td"><code className="text-xs">{a.sourceKey}</code></td>
                  <td className="td text-muted">{a.profileSection}</td>
                  <td className="td">{a.answerType}</td>
                  <td className="td text-right">{n(a.optionCount)}</td>
                  <td className="td">{a.presentationCategory}</td>
                  <td className="td"><Availability s={a.setting} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </div>
      )}
      {open && <OptionsPanel panel={panel} attr={open} onClose={() => setOpen(null)} />}
    </Section>
  );
}

function OptionsPanel({ panel, attr, onClose }: { panel: Panel; attr: Attribute; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [parent, setParent] = useState('');
  const dq = useDebounced(q);
  const dp = useDebounced(parent);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Option> | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { setPage(1); }, [dq, dp]);
  useEffect(() => {
    const s = new URLSearchParams({ panel, key: attr.sourceKey, page: String(page), pageSize: '20' });
    if (dq) s.set('q', dq);
    if (dp) s.set('parent', dp);
    get<Paged<Option>>(`/super-admin/marketplace/catalogue/options?${s}`).then(setData).catch(setError);
  }, [panel, attr.sourceKey, dq, dp, page]);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/20" onClick={onClose}>
      <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-lg font-semibold text-ink">{attr.displayName}</div>
            <div className="text-sm text-muted">Question: {attr.label}</div>
            <div className="text-xs text-muted"><code>{attr.sourceKey}</code> · {attr.profileSection} · {attr.answerType}{attr.listName ? ` · list "${attr.listName}"` : ''}</div>
          </div>
          <button className="btn-ghost h-8 px-2 text-xs" onClick={onClose}>Close</button>
        </div>
                <div className="mt-4 flex gap-2">
          <input className="input flex-1" placeholder="Search options" value={q} onChange={(e) => setQ(e.target.value)} />
          {attr.parentKey && <input className="input w-40" placeholder={`Earlier answer (${attr.parentKey})`} value={parent} onChange={(e) => setParent(e.target.value)} />}
        </div>
        <ErrorBox error={error} />
        {!data ? <Loading /> : (
          <>
            <table className="mt-3 w-full text-sm">
              <thead><tr><th className="th">Option</th><th className="th">Saved value</th>{attr.parentKey && <th className="th">When earlier answer is</th>}</tr></thead>
              <tbody>{data.items.map((o, i) => <tr key={`${o.savedValue}-${i}`} className="border-t border-line"><td className="td">{o.label}</td><td className="td"><code className="text-xs">{o.savedValue}</code></td>{attr.parentKey && <td className="td text-xs text-muted">{o.parentValue ?? '—'}</td>}</tr>)}</tbody>
            </table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </div>
    </div>
  );
}

function NameEditor({ m, onSave, busy }: { m: Setting; onSave: (v: string) => void; busy: boolean }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(m.displayName ?? '');
  if (!edit) return (
    <button type="button" className="group flex items-center gap-1.5 text-left font-medium text-ink" title="Change the short name" onClick={() => { setV(m.displayName ?? m.name); setEdit(true); }}>
      {m.name}<Pencil className="h-3 w-3 text-muted opacity-0 group-hover:opacity-100" />{m.displayName && <span className="rounded bg-blue-50 px-1 text-[10px] font-normal text-blue-700">renamed</span>}
    </button>
  );
  return (
    <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onSave(v === m.shortLabel ? '' : v); setEdit(false); }}>
      <input className="input h-8 w-56 text-sm" autoFocus maxLength={80} value={v} placeholder={m.shortLabel ?? ''} onChange={(e) => setV(e.target.value)} aria-label={`Short name for ${m.sourceKey}`} />
      <button className="btn-primary h-8 px-2 text-xs" disabled={busy}>Save</button>
      <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setEdit(false)}>Cancel</button>
    </form>
  );
}

function Targeting({ summary, reload }: { summary: Summary; reload: () => void }) {
  const [panel, setPanel] = useState<Panel | ''>('');
  const [state, setState] = useState<State>('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Setting> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    const s = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (panel) s.set('panel', panel);
    if (state) s.set('state', state);
    if (dq) s.set('q', dq);
    return get<Paged<Setting>>(`/super-admin/marketplace/attributes?${s}`).then(setData).catch(setError);
  }, [panel, state, dq, page]);
  useEffect(() => { setPage(1); }, [panel, state, dq]);
  useEffect(() => { load(); }, [load]);
  const save = async (m: Setting, json: { marketplaceEnabled?: boolean; displayName?: string }) => {
    setBusy(m.id); setError(null);
    try { await api(`/super-admin/marketplace/attributes/${m.id}`, { method: 'PUT', json }); await load(); reload(); } catch (e) { setError(e); } finally { setBusy(null); }
  };
  const toggle = (m: Setting, on: boolean) => save(m, { marketplaceEnabled: on });
  const names = Object.fromEntries(summary.panels.map((p) => [p.panel, p.name]));
  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900">
        Users see only the short name; the panel&apos;s question stays here for reference. Click a name to change it (empty = automatic name).
        Every imported attribute is offered in the Marketplace, where SampTrek&apos;s own CPI and feasibility model prices it. Personal contact details and free-text answers are never offered.
        Sensitive answers (health, ethnicity, religion) are restricted to people allowed to target them. Switch off anything you do not want to sell; a new workbook version keeps your choice.
      </div>
      <Section title="Targeting availability">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" /><input className="input w-64 pl-8" placeholder="Search name, question or key" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <select className="input w-48" value={panel} onChange={(e) => setPanel(e.target.value as Panel | '')} aria-label="Panel">
            <option value="">All panels</option>{summary.panels.map((p) => <option key={p.panel} value={p.panel}>{p.name}</option>)}
          </select>
          <select className="input w-48" value={state} onChange={(e) => setState(e.target.value as State)} aria-label="Availability">
            <option value="">Everything</option><option value="on">Offered</option><option value="restricted">Restricted</option><option value="off">Switched off</option><option value="blocked">Never offered</option>
          </select>
        </div>
        <ErrorBox error={error} />
        {!data ? <Loading /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead><tr><th className="th">Panel</th><th className="th">Short name (users see this) and question</th><th className="th">Audiences</th><th className="th">Category</th><th className="th">Checks</th><th className="th">Last changed</th><th className="th">Offered</th></tr></thead>
              <tbody>
                {data.items.map((m) => (
                  <tr key={m.id} className="border-t border-line align-top">
                    <td className="td">{names[m.panel]}</td>
                    <td className="td min-w-[260px] max-w-[420px] whitespace-normal"><NameEditor m={m} onSave={(v) => save(m, { displayName: v })} busy={busy === m.id} />{m.label ? (m.label !== m.name && <div className="text-xs text-muted" title="The panel's question. Only the Super Admin sees it.">Question: {m.label}</div>) : <div className="text-xs text-muted">No longer in the catalogue</div>}<div>{m.restricted && <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 text-xs text-amber-800"><ShieldAlert className="h-3 w-3" />Sensitive</span>}</div><code className="text-xs text-muted">{m.sourceKey}</code>{m.answerType && <span className="ml-2 text-xs text-muted">{m.answerType} · {m.optionCount} options</span>}</td>
                    <td className="td max-w-[160px] whitespace-normal text-xs">{m.audiences.map((a) => summary.audiences[a] ?? a).join(', ')}</td>
                    <td className="td text-xs">{m.category ?? '—'}</td>
                    <td className="td">{m.validationErrors.length === 0 ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />OK</span> : (
                      <ul className="space-y-0.5">{m.validationErrors.map((e) => <li key={e} title={e === 'DIRECT_IDENTIFIER' ? 'Personal contact detail or identifier: never a targeting filter' : 'Free-text answer: nothing to select'} className="flex items-center gap-1 whitespace-nowrap text-xs text-red-700"><Lock className="h-3 w-3" />{ERRORS[e] ?? e}</li>)}</ul>
                    )}</td>
                    <td className="td whitespace-nowrap text-xs text-muted">{when(m.updatedAt)}{m.manuallySet && <div>set by hand</div>}</td>
                    <td className="td">{m.validationErrors.length === 0
                      ? <div className="flex items-center gap-2">{busy === m.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}<Toggle checked={m.marketplaceEnabled} onChange={(v) => toggle(m, v)} label={`Offer ${m.sourceKey} in the Marketplace`} /></div>
                      : <span className="text-xs text-muted">Never</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Section>
    </>
  );
}
