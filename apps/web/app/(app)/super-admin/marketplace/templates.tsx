'use client';
/**
 * Console Admin → Marketplace → Ready-made audiences (docs/MARKETPLACE.md "Ready-made audiences").
 * The Super Admin builds an audience once from the attributes the Marketplace offers, with its answers and ready
 * quotas, and picks who sees it. Users copy it into their project. No price is set here: CPI comes from the rate card.
 */
import clsx from 'clsx';
import { Copy, Eye, Loader2, Pencil, Plus, Power, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Empty, ErrorBox, Loading, Section } from '@/components/ui';
import { api, get } from '@/lib/api';

type Panel = 't2o' | 'mfr' | 'mho';
type Audience = 'cons' | 'b2b' | 'teen' | 'hcp' | 'pt' | 'cg' | 'tpt';
type Group = 'consumer' | 'b2b' | 'teen' | 'health';
type Visibility = 'all' | 'plans' | 'orgs';
interface Sel { panel: Panel; key: string; chosen: string[]; mode?: 'target' | 'soft' | 'hard'; targets?: Record<string, number> }
interface Attr { panel: Panel; key: string; name: string; offered: boolean; restricted: boolean; chosen: { value: string; label: string; offered: boolean }[]; quota: string | null }
interface Template {
  id: string; name: string; blurb: string; group: Group; audience: Audience; audienceName: string; status: 'DRAFT' | 'LIVE' | 'OFF';
  visibility: Visibility; planIds: string[]; organizationIds: string[]; attributes: Attr[]; restricted: boolean; missing: number; uses?: number; updatedAt: string; selections?: Sel[];
}
interface ModelRow { panel: Panel; sourceKey: string; name: string; category: string; audiences: string[]; offered: boolean; restricted: boolean; optionCount: number }
interface Detail { name: string; options: { label: string; savedValue: string; country: string | null }[] }

const AUDIENCES: [Audience, string, Group][] = [
  ['cons', 'Consumers 18+', 'consumer'], ['b2b', 'Business professionals', 'b2b'], ['teen', 'Teens 13–17', 'teen'],
  ['hcp', 'Healthcare professionals', 'health'], ['pt', 'Patients', 'health'], ['cg', 'Caregivers', 'health'], ['tpt', 'Teen patients', 'health'],
];
const GROUPS: [Group, string][] = [['consumer', 'Consumer'], ['b2b', 'B2B'], ['teen', 'Teen'], ['health', 'Health']];
/** The catalogue audience rows each Marketplace audience uses, and the panel it is built from. */
const CATALOGUE: Record<Audience, [Panel, string]> = { cons: ['t2o', 'adult'], b2b: ['t2o', 'adult'], teen: ['t2o', 'teen'], hcp: ['mho', 'hcp'], pt: ['mho', 'patient'], cg: ['mho', 'caregiver'], tpt: ['mho', 'teen_patient'] };
const STATUS: Record<Template['status'], [string, string]> = {
  LIVE: ['Live', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200'],
  DRAFT: ['Draft', 'bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-200'],
  OFF: ['Turned off', 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200'],
};

export function TemplatesTab() {
  const [items, setItems] = useState<Template[] | null>(null);
  const [plans, setPlans] = useState<{ id: string; name: string }[]>([]);
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<Template | 'new' | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<{ items: Template[] }>('/super-admin/marketplace/templates').then((x) => setItems(x.items)).catch(setError), []);
  useEffect(() => {
    load();
    get<{ id: string; name: string }[]>('/super-admin/plans').then(setPlans).catch(() => undefined);
    get<{ id: string; name: string; platformOwner?: boolean }[]>('/super-admin/organizations').then((o) => setOrgs(o.filter((x) => !x.platformOwner))).catch(() => undefined);
  }, [load]);

  const act = async (t: Template, what: 'LIVE' | 'OFF' | 'DRAFT' | 'copy' | 'delete') => {
    if (what === 'delete' && !confirm(`Delete "${t.name}"?`)) return;
    setBusy(t.id); setError(null);
    try {
      if (what === 'copy') await api(`/super-admin/marketplace/templates/${t.id}/copy`, { method: 'POST' });
      else if (what === 'delete') await api(`/super-admin/marketplace/templates/${t.id}`, { method: 'DELETE' });
      else await api(`/super-admin/marketplace/templates/${t.id}/status`, { method: 'POST', json: { status: what } });
      await load();
    } catch (e) { setError(e); } finally { setBusy(null); }
  };
  const who = (t: Template) => t.visibility === 'all' ? 'All companies with the Marketplace'
    : t.visibility === 'plans' ? `Plans: ${t.planIds.map((id) => plans.find((p) => p.id === id)?.name ?? '…').join(', ')}`
      : `${t.organizationIds.length} ${t.organizationIds.length === 1 ? 'company' : 'companies'}: ${t.organizationIds.slice(0, 3).map((id) => orgs.find((o) => o.id === id)?.name ?? '…').join(', ')}${t.organizationIds.length > 3 ? '…' : ''}`;

  if (editing) return <Editor start={editing === 'new' ? null : editing} plans={plans} orgs={orgs} close={() => { setEditing(null); load(); }} />;

  return (
    <>
      <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3 text-sm text-blue-900 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
        Ready-made audiences let users start a project&apos;s audience in one click. Build them from the attributes the Marketplace offers, with answers and quotas,
        and choose who sees them. A project keeps its own copy, so a later change here never alters it. There is no price here: the CPI comes from the active rate card.
      </div>
      <Section title="Ready-made audiences" actions={<button className="btn-primary" onClick={() => setEditing('new')}><Plus className="h-4 w-4" /> New ready-made audience</button>}>
        <ErrorBox error={error} />
        {!items ? <Loading /> : !items.length ? <Empty>No ready-made audiences yet. Make the first one.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead><tr><th className="th">Audience</th><th className="th">Panel audience</th><th className="th">Attributes</th><th className="th">Who sees it</th><th className="th">Status</th><th className="th text-right">Used by</th><th className="th" /></tr></thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t.id} className="border-t border-line align-top hover:bg-slate-50 dark:hover:bg-white/5">
                    <td className="td whitespace-normal">
                      <div className="font-medium text-ink">{t.name}{t.restricted && <span className="ml-2 inline-flex items-center gap-1 text-xs text-amber-700"><ShieldAlert className="h-3 w-3" />sensitive</span>}</div>
                      <div className="text-xs text-muted">{t.blurb}</div>
                    </td>
                    <td className="td text-xs">{t.audienceName}</td>
                    <td className="td whitespace-normal text-xs">
                      {t.attributes.map((a) => <span key={a.key} className={clsx('mb-1 mr-1 inline-block rounded-full px-2 py-0.5', a.offered ? 'bg-sunken' : 'bg-rose-100 text-rose-800 line-through')}>{a.name}</span>)}
                      {t.missing > 0 && <div className="mt-1 font-medium text-rose-700">{t.missing} not offered any more: open it and remove them</div>}
                    </td>
                    <td className="td whitespace-normal text-xs">{who(t)}</td>
                    <td className="td"><span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', STATUS[t.status][1])}>{STATUS[t.status][0]}</span></td>
                    <td className="td text-right tabular-nums">{t.uses ?? 0} {t.uses === 1 ? 'project' : 'projects'}</td>
                    <td className="td">
                      <div className="flex flex-wrap justify-end gap-1">
                        {busy === t.id && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
                        <button className="btn-ghost h-7 px-2 text-xs" onClick={() => setEditing(t)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
                        <button className="btn-ghost h-7 px-2 text-xs" onClick={() => act(t, 'copy')}><Copy className="h-3.5 w-3.5" /> Copy</button>
                        {t.status === 'LIVE'
                          ? <button className="btn-ghost h-7 px-2 text-xs" onClick={() => act(t, 'OFF')}><Power className="h-3.5 w-3.5" /> Turn off</button>
                          : <button className="btn-primary h-7 px-2 text-xs" onClick={() => act(t, 'LIVE')}><Eye className="h-3.5 w-3.5" /> Publish</button>}
                        {t.status === 'DRAFT' && !t.uses && <button className="btn-danger h-7 px-2 text-xs" onClick={() => act(t, 'delete')} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

function Editor({ start, plans, orgs, close }: { start: Template | null; plans: { id: string; name: string }[]; orgs: { id: string; name: string }[]; close: () => void }) {
  const [name, setName] = useState(start?.name ?? '');
  const [blurb, setBlurb] = useState(start?.blurb ?? '');
  const [audience, setAudience] = useState<Audience>(start?.audience ?? 'cons');
  const [group, setGroup] = useState<Group>(start?.group ?? 'consumer');
  const [sels, setSels] = useState<Sel[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [visibility, setVisibility] = useState<Visibility>(start?.visibility ?? 'all');
  const [planIds, setPlanIds] = useState<string[]>(start?.planIds ?? []);
  const [orgIds, setOrgIds] = useState<string[]>(start?.organizationIds ?? []);
  const [orgQ, setOrgQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    if (!start) return;
    get<Template>(`/super-admin/marketplace/templates/${start.id}`).then((t) => {
      // Anything the catalogue dropped is left out of the form; saving removes it.
      setSels((t.selections ?? []).map((s) => ({ ...s, chosen: s.chosen.filter((v) => t.attributes.find((a) => a.key === s.key)?.chosen.find((c) => c.value === v)?.offered) })).filter((s) => t.attributes.find((a) => a.key === s.key)?.offered && s.chosen.length));
      setNames(Object.fromEntries(t.attributes.map((a) => [a.key, a.name])));
      setLabels(Object.fromEntries(t.attributes.flatMap((a) => a.chosen.map((c) => [`${a.key}|${c.value}`, c.label]))));
    }).catch(setError);
  }, [start]);

  const save = async (publish: boolean) => {
    setBusy(true); setError(null);
    const body = { name, blurb, group, audience, visibility, planIds, organizationIds: orgIds, selections: sels.map(({ panel, key, chosen, mode, targets }) => ({ panel, key, chosen, ...(mode === 'hard' ? { mode, targets } : {}) })) };
    try {
      const t = start ? await api<Template>(`/super-admin/marketplace/templates/${start.id}`, { method: 'PUT', json: body }) : await api<Template>('/super-admin/marketplace/templates', { method: 'POST', json: body });
      if (publish && t.status !== 'LIVE') await api(`/super-admin/marketplace/templates/${t.id}/status`, { method: 'POST', json: { status: 'LIVE' } });
      close();
    } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const update = (key: string, f: (s: Sel) => Sel) => setSels((all) => all.map((s) => (s.key === key ? f(s) : s)));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{start ? `Edit "${start.name}"` : 'New ready-made audience'}</h2>
        <button className="btn-ghost" onClick={close}><X className="h-4 w-4" /> Close</button>
      </div>
      <ErrorBox error={error} />
      <Section title="1. Name it">
        <div className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">Name<input className="input mt-1" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Parents of young children" /></label>
          <label className="text-sm">One line users see<input className="input mt-1" value={blurb} maxLength={160} onChange={(e) => setBlurb(e.target.value)} placeholder="Mums and dads with a child under 5" /></label>
          <label className="text-sm">Panel audience
            <select className="input mt-1" value={audience} onChange={(e) => { const a = e.target.value as Audience; if (sels.length && !confirm('Changing the audience removes the attributes chosen so far.')) return; setAudience(a); setGroup(AUDIENCES.find((x) => x[0] === a)![2]); setSels([]); }}>
              {AUDIENCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <div className="text-sm">Shown under
            <div className="mt-1 flex flex-wrap gap-1">{GROUPS.map(([k, l]) => <button key={k} type="button" onClick={() => setGroup(k)} className={clsx('rounded-full border px-3 py-1 text-xs', group === k ? 'border-brand bg-brand/10 font-semibold text-brand' : 'border-line')}>{l}</button>)}</div>
          </div>
        </div>
      </Section>

      <Section title="2. Attributes, answers and ready quotas">
        <p className="mb-3 text-xs text-muted">Only attributes the Marketplace offers are listed, by their short name. Contact details and typed text can never be used. Sensitive answers make the audience visible only to people allowed to target them.</p>
        {!sels.length && <div className="mb-3 rounded-lg bg-sunken p-3 text-sm text-muted">No attributes yet. Search below and add one.</div>}
        {sels.map((s) => (
          <div key={s.key} className="mb-3 rounded-xl border border-line p-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold">{names[s.key] ?? s.key} <code className="ml-1 text-xs text-muted">{s.key}</code></div>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={s.mode === 'hard'} onChange={(e) => update(s.key, (x) => ({ ...x, mode: e.target.checked ? 'hard' : undefined, targets: e.target.checked ? Object.fromEntries(x.chosen.map((v) => [v, Math.round(100 / Math.max(1, x.chosen.length))])) : undefined }))} />Ready quota (exact %)</label>
                <button className="btn-ghost h-7 px-2 text-xs" onClick={() => setOpen(open === s.key ? null : s.key)}>{open === s.key ? 'Done' : 'Change answers'}</button>
                <button className="btn-danger h-7 px-2 text-xs" onClick={() => setSels((all) => all.filter((x) => x.key !== s.key))} aria-label={`Remove ${names[s.key] ?? s.key}`}><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {s.chosen.map((v) => (
                <span key={v} className="inline-flex items-center gap-1 rounded-full bg-brand/10 px-2.5 py-1 text-xs text-brand">
                  {labels[`${s.key}|${v}`] ?? v}
                  {s.mode === 'hard' && <input aria-label={`Quota for ${labels[`${s.key}|${v}`] ?? v}`} className="w-12 rounded border border-line bg-panel px-1 text-right text-xs text-ink" type="number" min={0} max={100} value={s.targets?.[v] ?? 0} onChange={(e) => update(s.key, (x) => ({ ...x, targets: { ...x.targets, [v]: Number(e.target.value) } }))} />}
                  {s.mode === 'hard' && '%'}
                </span>
              ))}
              {s.mode === 'hard' && <span className={clsx('text-xs', Math.round(Object.values(s.targets ?? {}).reduce((a, b) => a + b, 0)) === 100 ? 'text-emerald-700' : 'text-amber-700')}>Total {Object.values(s.targets ?? {}).reduce((a, b) => a + b, 0)}%</span>}
            </div>
            {open === s.key && <AnswerPicker audience={audience} s={s} onToggle={(v, label) => { setLabels((l) => ({ ...l, [`${s.key}|${v}`]: label })); update(s.key, (x) => { const chosen = x.chosen.includes(v) ? x.chosen.filter((y) => y !== v) : [...x.chosen, v]; return { ...x, chosen, targets: x.targets ? Object.fromEntries(Object.entries({ ...x.targets, [v]: x.targets[v] ?? 0 }).filter(([k]) => chosen.includes(k))) : undefined }; }); }} />}
          </div>
        ))}
        <AttributeSearch audience={audience} chosen={sels.map((s) => s.key)} add={(r) => { setNames((n) => ({ ...n, [r.sourceKey]: r.name })); setSels((all) => [...all, { panel: r.panel, key: r.sourceKey, chosen: [] }]); setOpen(r.sourceKey); }} />
      </Section>

      <Section title="3. Who sees it">
        <div className="flex flex-wrap gap-2 text-sm">
          {([['all', 'All companies with the Marketplace'], ['plans', 'Some plans'], ['orgs', 'Some companies']] as const).map(([k, l]) => (
            <label key={k} className={clsx('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2', visibility === k ? 'border-brand bg-brand/5' : 'border-line')}><input type="radio" checked={visibility === k} onChange={() => setVisibility(k)} />{l}</label>
          ))}
        </div>
        {visibility === 'plans' && <div className="mt-3 flex flex-wrap gap-2">{plans.map((p) => <label key={p.id} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs"><input type="checkbox" checked={planIds.includes(p.id)} onChange={() => setPlanIds((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} />{p.name}</label>)}</div>}
        {visibility === 'orgs' && (
          <div className="mt-3">
            <input className="input mb-2 w-64" placeholder="Find a company" value={orgQ} onChange={(e) => setOrgQ(e.target.value)} />
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">{orgs.filter((o) => orgIds.includes(o.id) || o.name.toLowerCase().includes(orgQ.toLowerCase())).slice(0, 60).map((o) => <label key={o.id} className="flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs"><input type="checkbox" checked={orgIds.includes(o.id)} onChange={() => setOrgIds((x) => (x.includes(o.id) ? x.filter((y) => y !== o.id) : [...x, o.id]))} />{o.name}</label>)}</div>
          </div>
        )}
      </Section>

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-line bg-panel/95 p-3 shadow-lg backdrop-blur">
        <span className="mr-auto text-xs text-muted">{sels.length} {sels.length === 1 ? 'attribute' : 'attributes'} · no price is stored; the rate card prices it on each project</span>
        <button className="btn-ghost" disabled={busy || !name.trim() || !sels.length} onClick={() => save(false)}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save as draft</button>
        <button className="btn-primary" disabled={busy || !name.trim() || !sels.length || sels.some((s) => !s.chosen.length)} onClick={() => save(true)}>{start?.status === 'LIVE' ? 'Save (stays live)' : 'Publish'}</button>
      </div>
    </div>
  );
}

function AttributeSearch({ audience, chosen, add }: { audience: Audience; chosen: string[]; add: (r: ModelRow) => void }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<ModelRow[] | null>(null);
  const [panel, catAudience] = CATALOGUE[audience];
  useEffect(() => {
    const t = setTimeout(() => {
      const s = new URLSearchParams({ panel, pageSize: '200' });
      if (q.trim()) s.set('q', q.trim());
      get<{ items: ModelRow[] }>(`/super-admin/marketplace/model/attributes?${s}`).then((x) => setRows(x.items.filter((r) => r.offered && r.audiences.includes(catAudience)))).catch(() => setRows([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, panel, catAudience]);
  return (
    <div className="rounded-xl border border-dashed border-line p-3">
      <div className="relative mb-2"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted" /><input className="input pl-8" placeholder="Add an attribute: search by short name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!rows ? <Loading /> : (
        <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
          {rows.filter((r) => !chosen.includes(r.sourceKey)).slice(0, 40).map((r) => (
            <button key={r.sourceKey} className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-xs hover:border-brand hover:text-brand" onClick={() => add(r)}>
              <Plus className="h-3 w-3" />{r.name}{r.restricted && <ShieldAlert className="h-3 w-3 text-amber-600" />}
            </button>
          ))}
          {!rows.length && <span className="text-xs text-muted">Nothing found.</span>}
        </div>
      )}
    </div>
  );
}

function AnswerPicker({ audience, s, onToggle }: { audience: Audience; s: Sel; onToggle: (value: string, label: string) => void }) {
  const [q, setQ] = useState('');
  const [d, setD] = useState<Detail | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      const p = new URLSearchParams();
      if (q.trim()) p.set('q', q.trim());
      get<Detail>(`/super-admin/marketplace/model/attributes/${s.panel}/${encodeURIComponent(s.key)}?${p}`).then(setD).catch(() => setD({ name: '', options: [] }));
    }, 200);
    return () => clearTimeout(t);
  }, [s.panel, s.key, q, audience]);
  const seen = new Set<string>();
  return (
    <div className="mt-3 rounded-lg bg-sunken p-3">
      <input className="input mb-2 w-64" placeholder="Search answers" value={q} onChange={(e) => setQ(e.target.value)} />
      {!d ? <Loading /> : (
        <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
          {d.options.filter((o) => (seen.has(o.savedValue) ? false : (seen.add(o.savedValue), true))).map((o) => (
            <button key={o.savedValue} onClick={() => onToggle(o.savedValue, o.label)} className={clsx('rounded-full border px-2.5 py-1 text-xs', s.chosen.includes(o.savedValue) ? 'border-brand bg-brand text-white' : 'border-line bg-panel hover:border-brand')}>{o.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
