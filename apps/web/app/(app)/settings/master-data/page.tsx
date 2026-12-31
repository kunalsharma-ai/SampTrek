'use client';
import clsx from 'clsx';
import { Boxes, Check, Eye, EyeOff, ImageIcon, Loader2, Lock, Pencil, Plus, Search, Trash2, UserPlus, Users, X } from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { CustomFieldsManager } from '@/components/custom-fields/manager';
import { loadCustomOptions, type OptionRow } from '@/components/form/option-select';
import { canEdit, canManageOptions, useMe } from '@/components/me';
import { InviteMemberDialog, type Person } from '@/components/people/people-select';
import { ErrorBox, Loading, PageHeader, Section } from '@/components/ui';
import { api, get, patch, post } from '@/lib/api';
import { FIXED_LISTS, MASTER_LISTS, type MasterList } from '@/lib/master-data';

type Tab = 'lists' | 'fields' | 'people' | 'logos' | 'fixed';
const TABS: { id: Tab; label: string }[] = [
  { id: 'lists', label: 'Lists' },
  { id: 'fields', label: 'Custom fields' },
  { id: 'people', label: 'People' },
  { id: 'logos', label: 'Company logos' },
  { id: 'fixed', label: 'Fixed lists' },
];
interface Usage { field: string; where: string; counts: Record<string, number> }

/**
 * Master data (docs/MASTER_DATA.md): every predefined list in one place. A change here applies to
 * every dropdown that uses the list; "rename everywhere" also changes the records that use a value.
 */
/** "1 projects" → "1 project" (the API names places in the plural). */
const nounFor = (n: number, plural: string) => (n === 1 ? plural.replace(/s$/, '') : plural);

export default function MasterDataPage() {
  const me = useMe();
  const editable = canManageOptions(me);
  const [tab, setTab] = useState<Tab>('lists');
  // Links such as /settings/master-data#logos open a tab, also when already on this page.
  useEffect(() => {
    const read = () => {
      const h = window.location.hash.replace('#', '') as Tab;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);
  const pick = (t: Tab) => { setTab(t); history.replaceState(null, '', `#${t}`); };

  return (
    <>
      <PageHeader
        title="Master data"
        subtitle="Every predefined list in one place. Add, rename or hide a value here and every form that uses it changes at once."
      />
      <div className="mb-5 flex flex-wrap gap-1 rounded-xl border border-line bg-panel p-1" role="tablist" aria-label="Master data">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => pick(t.id)}
            className={clsx('rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors', tab === t.id ? 'bg-brand text-brand-ink shadow-sm' : 'text-muted hover:bg-sunken hover:text-ink')}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="anim-in" key={tab}>
        {tab === 'lists' && <Lists editable={editable} />}
        {tab === 'fields' && <CustomFieldsManager editable={editable} />}
        {tab === 'people' && <People admin={me?.user.role === 'ADMIN'} />}
        {tab === 'logos' && <Logos editable={canEdit(me)} />}
        {tab === 'fixed' && <Fixed />}
      </div>
    </>
  );
}

// ───────────── Lists ─────────────

function Lists({ editable }: { editable: boolean }) {
  const [rows, setRows] = useState<OptionRow[] | null>(null);
  const [usage, setUsage] = useState<Record<string, Usage>>({});
  const [q, setQ] = useState('');
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const [r, ...u] = await Promise.all([get<OptionRow[]>('/custom-options'), ...MASTER_LISTS.map((l) => get<Usage>(`/custom-options/usage?field=${l.field}`).catch(() => null))]);
      setRows(r.filter((x) => x.field !== 'defaultVendor'));
      setUsage(Object.fromEntries(u.filter((x): x is Usage => !!x).map((x) => [x.field, x])));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(field: MasterList['field'], fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      await loadCustomOptions(field, true);
      await load();
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  }

  const groups = [...new Set(MASTER_LISTS.map((l) => l.group))];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input pl-8" placeholder="Search every list" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search master data" />
        </label>
        <span className="text-xs text-muted">Standard values come with SampTrek: hide the ones you never use. Values you add can be renamed or removed.</span>
      </div>
      <div className="mb-4"><ErrorBox error={error} /></div>
      {!rows ? <Loading /> : groups.map((g) => (
        <div key={g} className="mb-6">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{g}</h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {MASTER_LISTS.filter((l) => l.group === g).map((l) => (
              <ListCard key={l.field} list={l} rows={rows.filter((r) => r.field === l.field)} usage={usage[l.field]} q={q} editable={editable} run={(fn) => run(l.field, fn)} />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

interface Value { value: string; standard: boolean; row?: OptionRow }

function ListCard({ list, rows, usage, q, editable, run }: { list: MasterList; rows: OptionRow[]; usage?: Usage; q: string; editable: boolean; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [adding, setAdding] = useState('');
  const [editing, setEditing] = useState<{ from: string; to: string; everywhere: boolean } | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const hidden = rows.filter((r) => r.hidden);
  const hiddenSet = new Set(hidden.map((r) => r.value.toLowerCase()));
  const values: Value[] = useMemo(() => {
    const std = list.standard.filter((v) => !hiddenSet.has(v.toLowerCase())).map((v) => ({ value: v, standard: true }));
    const seen = new Set(list.standard.map((v) => v.toLowerCase()));
    const own = rows.filter((r) => !r.hidden && !seen.has(r.value.toLowerCase())).map((r) => ({ value: r.value, standard: false, row: r }));
    return [...std, ...own];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.standard, rows]);
  const t = q.trim().toLowerCase();
  const shown = t ? values.filter((v) => v.value.toLowerCase().includes(t)) : values;
  if (t && !shown.length && !list.title.toLowerCase().includes(t)) return null;
  const used = (v: string) => usage?.counts[v] ?? 0;
  const duplicate = adding.trim() && values.some((v) => v.value.toLowerCase() === adding.trim().toLowerCase());
  const restorable = hidden.filter((r) => list.standard.some((s) => s.toLowerCase() === r.value.toLowerCase()));

  async function add(e: FormEvent) {
    e.preventDefault();
    const v = adding.trim();
    if (!v || duplicate) return;
    if (await run(() => post('/custom-options', { field: list.field, value: v }))) setAdding('');
  }
  async function saveRename() {
    if (!editing) return;
    const to = editing.to.trim();
    if (!to || to === editing.from) { setEditing(null); return; }
    const own = values.find((v) => v.value === editing.from)?.row;
    const ok = await run(() => (own
      ? patch(`/custom-options/${own.id}`, { value: to, everywhere: editing.everywhere })
      : post('/custom-options/rename-value', { field: list.field, from: editing.from, to, everywhere: editing.everywhere })));
    if (ok) setEditing(null);
  }
  async function remove(v: Value) {
    const n = used(v.value);
    const what = n ? `${n} ${nounFor(n, usage?.where ?? 'records')} ${n === 1 ? 'uses' : 'use'} “${v.value}”. They keep it, but it stops appearing in dropdowns.` : `Nothing uses “${v.value}” yet.`;
    if (!confirm(`${v.standard ? 'Hide' : 'Remove'} “${v.value}” from ${list.title.toLowerCase()}? ${what}`)) return;
    await run(() => (v.row ? api(`/custom-options/${v.row.id}`, { method: 'DELETE' }) : post('/custom-options/hide', { field: list.field, value: v.value })));
  }

  return (
    <Section title={<span className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-brand/10 text-brand"><list.icon className="h-4 w-4" /></span>{list.title}<span className="chip bg-sunken text-muted">{values.length}</span></span>}>
      <p className="-mt-1 mb-3 text-xs text-muted">Used in: {list.where}</p>
      {editable && (
        <form onSubmit={add} className="mb-3">
          <div className="flex gap-2">
            <input className={clsx('input', duplicate && 'border-warn')} aria-label={`New ${list.noun}`} placeholder={`Add a ${list.noun}`} maxLength={200} value={adding} onChange={(e) => setAdding(e.target.value)} />
            <button className="btn-primary shrink-0" disabled={!adding.trim() || !!duplicate}><Plus className="h-4 w-4" /> Add</button>
          </div>
          {duplicate && <p className="mt-1 text-xs text-warn">Already in the list.</p>}
        </form>
      )}
      {shown.length === 0 ? <p className="text-sm text-muted">{t ? 'No match.' : 'Nothing yet. Add the first one above.'}</p> : (
        <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {shown.map((v) => (
            <li key={v.value} className="px-3 py-2 text-sm">
              {editing?.from === v.value ? (
                <div className="space-y-1.5">
                  <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); void saveRename(); }}>
                    <input className="input h-8 py-1" autoFocus aria-label={`Rename ${v.value}`} value={editing.to} onChange={(e) => setEditing({ ...editing, to: e.target.value })} maxLength={200} />
                    <button className="btn-primary h-8 px-2" aria-label="Save"><Check className="h-4 w-4" /></button>
                    <button type="button" className="btn-ghost h-8 px-2" aria-label="Cancel" onClick={() => setEditing(null)}><X className="h-4 w-4" /></button>
                  </form>
                  {list.renameRecords && used(v.value) > 0 && (
                    <label className="flex items-center gap-2 text-xs text-muted">
                      <input type="checkbox" checked={editing.everywhere} onChange={(e) => setEditing({ ...editing, everywhere: e.target.checked })} />
                      Also change the {used(v.value)} {nounFor(used(v.value), usage?.where ?? 'records')} that {used(v.value) === 1 ? 'uses' : 'use'} it
                    </label>
                  )}
                  {!list.renameRecords && used(v.value) > 0 && <p className="text-xs text-muted">Saved {usage?.where} keep the old wording: changing it there would change live links.</p>}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{v.value}</span>
                  {v.standard ? <span className="chip bg-sunken px-1.5 py-0 text-[10px] text-muted">Standard</span> : <span className="chip bg-brand/10 px-1.5 py-0 text-[10px] text-brand">Added</span>}
                  <span className={clsx('w-16 shrink-0 text-right text-xs tabular-nums', used(v.value) ? 'text-ink' : 'text-muted')} title={`Used by ${used(v.value)} ${nounFor(used(v.value), usage?.where ?? '')}`}>{used(v.value) ? `${used(v.value)} ${nounFor(used(v.value), usage?.where ?? '')}`.trim() : 'unused'}</span>
                  {editable && <button className="btn-ghost h-7 px-2" aria-label={`Rename ${v.value}`} onClick={() => setEditing({ from: v.value, to: v.value, everywhere: true })}><Pencil className="h-3.5 w-3.5" /></button>}
                  {editable && <button className="btn-ghost h-7 px-2 text-bad" aria-label={`${v.standard ? 'Hide' : 'Remove'} ${v.value}`} title={v.standard ? 'Hide from dropdowns' : 'Remove'} onClick={() => remove(v)}>{v.standard ? <EyeOff className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {restorable.length > 0 && (
        <div className="mt-3 text-xs">
          <button className="text-muted hover:text-ink hover:underline" onClick={() => setShowHidden(!showHidden)}>{showHidden ? 'Hide' : 'Show'} {restorable.length} hidden standard {restorable.length === 1 ? 'value' : 'values'}</button>
          {showHidden && (
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {restorable.map((r) => (
                <li key={r.id} className="chip bg-sunken text-muted">
                  {r.value}
                  {editable && <button className="ml-1 inline-flex items-center gap-0.5 text-brand hover:underline" onClick={() => run(() => api(`/custom-options/${r.id}`, { method: 'DELETE' }))}><Eye className="h-3 w-3" /> Bring back</button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}

// ───────────── People ─────────────

const ROLE_LABEL: Record<string, string> = { ADMIN: 'Admins', PROJECT_MANAGER: 'Project managers', SALES: 'Sales', VIEWER: 'Viewers' };

function People({ admin }: { admin: boolean }) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Person[]>('/users').then(setPeople).catch(setError), []);
  useEffect(() => { void load(); }, [load]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted">Team members and project managers are saved once and offered in every people field: project manager, sales person, tasks and requests. They can also be added straight from those fields with “+ Add”.</p>
        {admin ? <button className="btn-primary" onClick={() => setAdding(true)}><UserPlus className="h-4 w-4" /> Add team member</button> : <span className="text-xs text-muted">Only admins add team members.</span>}
        {admin && <Link className="btn-ghost" href="/settings/team"><Users className="h-4 w-4" /> Manage team</Link>}
      </div>
      {note && <p className="mb-3 rounded-lg border border-ok/30 bg-ok/10 px-3 py-2 text-sm text-ok" role="status">{note}</p>}
      <ErrorBox error={error} />
      {!people ? <Loading /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(['PROJECT_MANAGER', 'ADMIN', 'SALES', 'VIEWER'] as const).map((r) => {
            const list = people.filter((p) => p.role === r);
            return (
              <Section key={r} title={<span className="flex items-center gap-2">{ROLE_LABEL[r]}<span className="chip bg-sunken text-muted">{list.length}</span></span>}>
                {list.length === 0 ? <p className="text-sm text-muted">Nobody yet.</p> : (
                  <ul className="space-y-2">
                    {list.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 text-sm">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand/10 text-xs font-semibold text-brand" aria-hidden>{p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{p.name}</span>
                          <span className="block truncate text-xs text-muted">{[p.designation, p.department].filter(Boolean).join(' · ') || p.email}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            );
          })}
        </div>
      )}
      {adding && <InviteMemberDialog onClose={() => setAdding(false)} onCreated={(_p, n) => { setAdding(false); setNote(n); void load(); }} />}
    </>
  );
}

// ───────────── Company logos ─────────────

interface LogoSummary { clients: { total: number; withLogo: number; auto: number }; vendors: { total: number; withLogo: number; auto: number } }
interface FillResult { checked: number; filled: number; results: { kind: string; id: string; name: string; ok: boolean; domain?: string | null; reason?: string }[] }

function Logos({ editable }: { editable: boolean }) {
  const [summary, setSummary] = useState<LogoSummary | null>(null);
  const [settings, setSettings] = useState<{ on: boolean; suggest: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FillResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    get<LogoSummary>('/logos/summary').then(setSummary).catch(setError);
    get<{ on: boolean; suggest: boolean }>('/logos/settings').then(setSettings).catch(() => undefined);
  }, []);
  useEffect(() => { load(); }, [load]);
  async function fill() {
    setBusy(true);
    setError(null);
    try {
      setResult(await post<FillResult>('/logos/fill-missing', { kind: 'both' }));
      load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  const Bar = ({ label, s }: { label: string; s: { total: number; withLogo: number; auto: number } }) => (
    <div>
      <div className="flex items-baseline justify-between text-sm"><span className="font-medium">{label}</span><span className="tabular-nums text-muted">{s.withLogo} of {s.total} have a logo</span></div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${s.total ? (s.withLogo / s.total) * 100 : 0}%` }} /></div>
      <div className="mt-1 text-xs text-muted">{s.auto} taken from the company’s website, {s.withLogo - s.auto} uploaded</div>
    </div>
  );
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Section title={<span className="flex items-center gap-2"><ImageIcon className="h-4 w-4 text-brand" /> Company logos</span>} id="logos">
        <p className="mb-4 text-sm text-muted">
          A client or vendor gets its logo by itself when it is saved with a website, or with a contact email at the company’s own domain. SampTrek reads the icons the company publishes on its own site and keeps a copy. A logo someone uploaded is never replaced.
        </p>
        <ErrorBox error={error} />
        {!summary ? <Loading /> : (
          <div className="space-y-4">
            <Bar label="Clients" s={summary.clients} />
            <Bar label="Vendors" s={summary.vendors} />
          </div>
        )}
        {editable && (
          <button className="btn-primary mt-5" disabled={busy} onClick={fill}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />} {busy ? 'Fetching logos…' : 'Fill in missing logos'}
          </button>
        )}
        {result && (
          <div className="mt-4 rounded-lg border border-line p-3" role="status">
            <div className="mb-2 text-sm font-semibold">{result.filled} of {result.checked} logos filled in</div>
            <ul className="max-h-72 space-y-1 overflow-y-auto text-xs">
              {result.results.map((r) => (
                <li key={`${r.kind}-${r.id}`} className="flex items-start gap-2">
                  <span className={clsx('mt-1 h-2 w-2 shrink-0 rounded-full', r.ok ? 'bg-ok' : 'bg-warn')} aria-hidden />
                  <span><b className="font-medium">{r.name}</b> <span className="text-muted">({r.kind})</span>: {r.ok ? `from ${r.domain}` : r.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>
      <Section title="Settings">
        <ul className="space-y-2 text-sm">
          <li className="flex items-center justify-between gap-2"><span>Automatic logos</span><span className={clsx('chip', settings?.on ? 'bg-ok/15 text-ok' : 'bg-sunken text-muted')}>{settings ? (settings.on ? 'On' : 'Off') : '…'}</span></li>
          <li className="flex items-center justify-between gap-2"><span>Website from company name</span><span className={clsx('chip', settings?.suggest ? 'bg-ok/15 text-ok' : 'bg-sunken text-muted')}>{settings ? (settings.suggest ? 'On (Brandfetch)' : 'Not set up') : '…'}</span></li>
        </ul>
        <p className="mt-3 text-xs text-muted">Change these in Settings → Integrations → Company logos. A free Brandfetch client ID lets the client and vendor forms suggest the website from the company name alone.</p>
        <Link className="btn-ghost mt-3" href="/settings/integrations">Open Integrations</Link>
      </Section>
    </div>
  );
}

// ───────────── Fixed lists ─────────────

function Fixed() {
  return (
    <>
      <p className="mb-4 text-sm text-muted">These lists run the workflow itself, so they are shown here for reference and cannot be changed: live links, redirects, billing and permissions depend on them.</p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {FIXED_LISTS.map((l) => (
          <Section key={l.title} title={<span className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-sunken text-muted"><l.icon className="h-4 w-4" /></span>{l.title}<Lock className="h-3.5 w-3.5 text-muted" aria-label="Fixed" /></span>}>
            <ul className="mb-3 flex flex-wrap gap-1.5">{l.values.map((v) => <li key={v} className="chip bg-sunken text-ink">{v}</li>)}</ul>
            <p className="text-xs text-muted">{l.why}</p>
          </Section>
        ))}
      </div>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-muted"><Boxes className="h-3.5 w-3.5" /> Need another field on clients, vendors or projects? Add it under Custom fields.</p>
    </>
  );
}
