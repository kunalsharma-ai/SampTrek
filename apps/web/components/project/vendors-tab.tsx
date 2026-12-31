'use client';
import clsx from 'clsx';
import { AlertTriangle, Check, Copy, MessageSquareQuote, Pause, Pencil, FileBarChart, Play, Plus, Save, ShieldCheck, Sparkles } from 'lucide-react';
import { QuotesPanel } from './quotes-panel';
import { VendorSuggestions } from './vendor-suggestions';
import { VendorTitle } from './vendor-title';
import { VendorReport } from './vendor-report';
import { useEffect, useMemo, useState } from 'react';
import { AddableSelect } from '@/components/form/option-select';
import { PartyLogo } from '@/components/parties/logo';
import { maskEmail } from '@/lib/mask';
import { PartyPicker, type PartyOpt } from '@/components/parties/quick-add';
import { Empty, ErrorBox, Field, Progress, Section, StatusChip, money } from '@/components/ui';
import { api, get, patch, post } from '@/lib/api';
import { SecurityOverridesEditor, describeOverrides } from '@/components/vendors/security-overrides';
import { countryName, flag } from '@/lib/countries';
import type { Option } from '@/lib/types';
import { withPayoutCheck } from './payout';
import { BulkFill } from './bulk-fill';
import { CopyIcon, copyText } from '@/components/copy';
import type { Allocation, Country, ProjectDetail } from './types';
import { InfoTip } from '@/components/help';
import { Select } from '@/components/form/select';
import { Country as CountryTag } from '@/components/country';

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn-ghost px-2 py-1 text-xs"
      onClick={async () => {
        if (!(await copyText(text))) return;
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />} {label}
    </button>
  );
}

const marketName = (c: Pick<Country, 'countryCode' | 'targetGroup'>) => `${countryName(c.countryCode)}${c.targetGroup ? ` · ${c.targetGroup}` : ''}`;
const EMPTY_FORM = { vendorId: '', cpi: '', targetCompletes: '', uidParam: 'vid', applyToAll: false };

export function VendorsTab({ project, editable, reload }: { project: ProjectDetail; editable: boolean; reload: () => void }) {
  const [vendors, setVendors] = useState<(PartyOpt & { payoutSharePercent?: number | null; uidParam?: string | null })[]>([]);
  const [adding, setAdding] = useState<string | null>(null);
  /** By vendor: the markets picked for the vendor being added ("Add vendor" at the top). */
  const [addMarkets, setAddMarkets] = useState<string[]>([]);
  const [suggesting, setSuggesting] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState<{ id: string; cpi: string; targetCompletes: string; uidParam: string } | null>(null);
  // By vendor is the default; a project with no vendor yet opens by market, where vendors are added.
  const [securityFor, setSecurityFor] = useState<string | null>(null);
  const [reportFor, setReportFor] = useState<{ id: string; name: string } | null>(null);
  const [view, setView] = useState<'market' | 'vendor'>(() => (project.countries.some((c) => c.allocations.length) ? 'vendor' : 'market'));
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    // Only active vendors can be added; inactive ones already on the project stay.
    get<(PartyOpt & { payoutSharePercent?: number | null; uidParam?: string | null })[]>('/vendors?status=ACTIVE').then(setVendors).catch(setError);
  }, []);

  const shareOf = (vendorId: string) => vendors.find((v) => v.id === vendorId)?.payoutSharePercent ?? null;
  /** "60% share: 6.00 payout, 4.00 profit" for the chosen vendor in this market. */
  const shareHint = (c: Country) => {
    const pct = shareOf(form.vendorId);
    if (pct == null || form.cpi !== '') return undefined;
    const pay = Math.round(Number(c.cpi) * pct) / 100;
    return `${pct}% share: payout ${money(pay, c.currency)}, profit ${money(Number(c.cpi) - pay, c.currency)}`;
  };

  async function add(countryId: string) {
    setError(null);
    const free = (c: Country) => !c.allocations.some((a) => a.vendorId === form.vendorId);
    const targets =
      countryId === '*'
        ? project.countries.filter((c) => addMarkets.includes(c.id) && free(c))
        : form.applyToAll
          ? project.countries.filter(free)
          : project.countries.filter((c) => c.id === countryId);
    try {
      let allowAbove = false;
      for (const c of targets) {
        const done = await withPayoutCheck((allowAboveCpi) =>
          post(`/projects/${project.id}/countries/${c.id}/allocations`, {
            vendorId: form.vendorId,
            // Empty payout: the vendor's payout share of this market's client CPI (Vendors page).
            ...(form.cpi === '' ? {} : { cpi: Number(form.cpi) }),
            targetCompletes: Number(form.targetCompletes || c.targetCompletes),
            uidParam: form.uidParam || 'vid',
            allowAboveCpi: allowAboveCpi || allowAbove,
          }).then((r) => {
            if (allowAboveCpi) allowAbove = true; // asked once for the whole batch
            return r;
          }),
        );
        if (!done) break;
      }
      setAdding(null);
      setForm(EMPTY_FORM);
      reload();
    } catch (e) {
      setError(e);
      reload();
    }
  }

  async function toggle(countryId: string, allocationId: string, status: string) {
    try {
      await patch(`/projects/${project.id}/countries/${countryId}/allocations/${allocationId}`, { status: status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE' });
      reload();
    } catch (e) {
      setError(e);
    }
  }

  async function saveEdit(countryId: string) {
    if (!editing) return;
    setError(null);
    try {
      const done = await withPayoutCheck((allowAboveCpi) =>
        patch(`/projects/${project.id}/countries/${countryId}/allocations/${editing.id}`, {
          cpi: Number(editing.cpi),
          targetCompletes: Number(editing.targetCompletes),
          uidParam: editing.uidParam.trim() || 'vid',
          allowAboveCpi,
        }),
      );
      if (!done) return;
      setEditing(null);
      reload();
    } catch (e) {
      setError(e);
    }
  }

  /** One payout for a vendor in every market it works in ("apply to all"). */
  async function payoutEverywhere(vendorId: string, cpi: number) {
    setError(null);
    let allowAbove = false;
    try {
      for (const c of project.countries) {
        const a = c.allocations.find((x) => x.vendorId === vendorId);
        if (!a) continue;
        const done = await withPayoutCheck((allowAboveCpi) =>
          patch(`/projects/${project.id}/countries/${c.id}/allocations/${a.id}`, { cpi, allowAboveCpi: allowAboveCpi || allowAbove }).then((r) => {
            if (allowAboveCpi) allowAbove = true;
            return r;
          }),
        );
        if (!done) break;
      }
    } catch (e) {
      setError(e);
    }
    reload();
  }

  /** "Apply to all" for vendor links: payout, target and link variable on every vendor link (or one vendor / one market). */
  const [scope, setScope] = useState({ vendorId: '', countryId: '' });
  const scoped = useMemo(
    () => project.countries.flatMap((c) => (scope.countryId && c.id !== scope.countryId ? [] : c.allocations.filter((a) => !scope.vendorId || a.vendorId === scope.vendorId).map((a) => ({ c, a })))),
    [project.countries, scope],
  );
  async function applyToLinks(v: Record<string, string>) {
    setError(null);
    let allowAbove = false;
    try {
      for (const { c, a } of scoped) {
        const body: Record<string, unknown> = {};
        if (v.cpi !== undefined) body.cpi = Number(v.cpi);
        if (v.targetCompletes !== undefined) body.targetCompletes = Number(v.targetCompletes);
        if (v.uidParam !== undefined) body.uidParam = v.uidParam.trim() || 'vid';
        const done = await withPayoutCheck((allowAboveCpi) =>
          patch(`/projects/${project.id}/countries/${c.id}/allocations/${a.id}`, { ...body, ...(body.cpi !== undefined ? { allowAboveCpi: allowAboveCpi || allowAbove } : {}) }).then((r) => {
            if (allowAboveCpi) allowAbove = true; // asked once for the whole batch
            return r;
          }),
        );
        if (!done) break;
      }
    } catch (e) {
      setError(e);
    }
    reload();
  }
  async function setLinksStatus(status: 'ACTIVE' | 'PAUSED') {
    setError(null);
    try {
      for (const { c, a } of scoped) if (a.status !== status) await patch(`/projects/${project.id}/countries/${c.id}/allocations/${a.id}`, { status });
    } catch (e) {
      setError(e);
    }
    reload();
  }
  /** Every entry link as rows (market, vendor, live, test) that paste straight into Excel or an email. */
  const allLinks = useMemo(
    () =>
      ['Market\tVendor\tLive link\tTest link', ...project.countries.flatMap((c) => c.allocations.map((a) => [marketName(c), a.vendor.name, a.uniqueLinksOnly ? 'Unique links only' : a.entryLink, a.testEntryLink].join('\t')))].join('\n'),
    [project.countries],
  );

  /** Live links only (no test links), for sending to vendors (feedback 2026-11-18). */
  const allLiveLinks = useMemo(
    () => ['Market\tVendor\tLive link', ...project.countries.flatMap((c) => c.allocations.filter((a) => !a.uniqueLinksOnly).map((a) => [marketName(c), a.vendor.name, a.entryLink].join('\t')))].join('\n'),
    [project.countries],
  );

  /** One vendor's links in every market, ready to paste into an email or a sheet. */
  const vendorLinks = (rows: { c: Country; a: Allocation }[]) =>
    ['Market\tLive link\tTest link', ...rows.map(({ c, a }) => [marketName(c), a.uniqueLinksOnly ? 'Unique links only' : a.entryLink, a.testEntryLink].join('\t'))].join('\n');
  const vendorLiveLinks = (rows: { c: Country; a: Allocation }[]) =>
    ['Market\tLive link', ...rows.filter(({ a }) => !a.uniqueLinksOnly).map(({ c, a }) => [marketName(c), a.entryLink].join('\t'))].join('\n');

  /** Active / on hold / inactive for a vendor in all its markets, or remove it when it was added by mistake. */
  async function vendorStatus(vendor: { id: string; name: string }, value: string) {
    setError(null);
    try {
      if (value === 'REMOVE') {
        if (!window.confirm(`Remove ${vendor.name} from this project? Its links stop working at once. This works only while it has no real respondents.`)) return;
        await api(`/projects/${project.id}/vendors/${vendor.id}`, { method: 'DELETE' });
      } else {
        await api(`/projects/${project.id}/vendors/${vendor.id}/status`, { method: 'PUT', json: { status: value } });
      }
    } catch (e) {
      setError(e);
    }
    reload();
  }

  const byVendor = useMemo(() => {
    const m = new Map<string, { vendor: Allocation['vendor']; rows: { c: Country; a: Allocation }[] }>();
    for (const c of project.countries)
      for (const a of c.allocations) {
        const v = m.get(a.vendorId) ?? { vendor: a.vendor, rows: [] };
        v.rows.push({ c, a });
        m.set(a.vendorId, v);
      }
    return [...m.values()].sort((x, y) => x.vendor.name.localeCompare(y.vendor.name));
  }, [project.countries]);

  return (
    <div className="space-y-6">
      <VendorTitle project={project} editable={editable} reload={reload} />
      <ErrorBox error={error} />
      <Section
        title="Vendors per market"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {editable && view === 'vendor' && adding !== '*' && (
              <button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => { setAdding('*'); setForm(EMPTY_FORM); setAddMarkets(project.countries.map((c) => c.id)); }}><Plus className="h-3.5 w-3.5" /> Add vendor</button>
            )}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1 text-xs" role="radiogroup" aria-label="Group vendors">
              {(['vendor', 'market'] as const).map((v) => (
                <button key={v} role="radio" aria-checked={view === v} onClick={() => { setView(v); if (adding === '*') setAdding(null); }} className={clsx('rounded-md px-3 py-1 font-semibold', view === v ? 'bg-panel text-brand shadow-sm' : 'text-muted')}>
                  By {v}
                </button>
              ))}
            </div>
          </div>
        }
      >
        {adding === '*' && view === 'vendor' && (() => {
          const first = project.countries.find((c) => addMarkets.includes(c.id)) ?? project.countries[0];
          const taken = (c: Country) => !!form.vendorId && c.allocations.some((a) => a.vendorId === form.vendorId);
          const picked = project.countries.filter((c) => addMarkets.includes(c.id) && !taken(c));
          const currencies = [...new Set(picked.map((c) => c.currency))];
          const high = form.cpi !== '' && picked.some((c) => Number(form.cpi) > Number(c.cpi));
          return (
            <div className="mb-5 rounded-lg border border-brand/30 bg-brand/5 p-4" aria-label="Add a vendor">
              <div className="mb-3 text-sm font-semibold">Add a vendor to this project</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <div className="sm:col-span-2">
                  <Field label="Vendor">
                    <PartyPicker<PartyOpt> kind="vendor" parties={vendors} value={form.vendorId} exclude={project.countries.every((c) => c.allocations.length) ? project.countries.reduce<string[]>((acc, c, i) => (i === 0 ? c.allocations.map((a) => a.vendorId) : acc.filter((id) => c.allocations.some((a) => a.vendorId === id))), []) : []} taken={vendors.map((v) => v.code)} onChange={(id) => setForm((f) => ({ ...f, vendorId: id, uidParam: vendors.find((v) => v.id === id)?.uidParam || f.uidParam }))} onAdded={(v) => setVendors((vs) => [...vs, v].sort((a, b) => a.name.localeCompare(b.name)))} />
                  </Field>
                </div>
                <Field label={`Payout CPI${currencies.length === 1 ? ` (${currencies[0]})` : ''}`} hint={shareOf(form.vendorId) != null && form.cpi === '' ? `Empty: ${shareOf(form.vendorId)}% of each market's client CPI` : undefined}>
                  <input className={clsx('input', high && 'border-bad')} type="number" step="0.01" min={0} value={form.cpi} placeholder={first && shareOf(form.vendorId) != null ? String(Math.round(Number(first.cpi) * shareOf(form.vendorId)!) / 100) : undefined} onChange={(e) => setForm({ ...form, cpi: e.target.value })} />
                </Field>
                <Field label="Target completes"><input className="input" type="number" placeholder="Market target" value={form.targetCompletes} onChange={(e) => setForm({ ...form, targetCompletes: e.target.value })} /></Field>
                <Field label="Link variable"><AddableSelect field="uidParam" base={['vid', 'uid', 'rid', 'pid', 'id']} value={form.uidParam} onChange={(v) => setForm((f) => ({ ...f, uidParam: v }))} placeholder="vid" /></Field>
              </div>
              <fieldset className="mt-3">
                <legend className="mb-1 text-xs font-medium text-muted">Markets</legend>
                <div className="flex flex-wrap gap-2">
                  {project.countries.map((c) => (
                    <label key={c.id} className={clsx('chip cursor-pointer border px-2.5 py-1', taken(c) ? 'border-line text-muted' : addMarkets.includes(c.id) ? 'border-brand bg-brand/10 text-brand' : 'border-line bg-panel')} title={taken(c) ? 'Already on this market' : undefined}>
                      <input type="checkbox" className="mr-1.5" disabled={taken(c)} checked={!taken(c) && addMarkets.includes(c.id)} onChange={(e) => setAddMarkets((m) => (e.target.checked ? [...m, c.id] : m.filter((x) => x !== c.id)))} />
                      {flag(c.countryCode)} {marketName(c)} <span className="ml-1 text-muted">· CPI {money(c.cpi, c.currency)}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {high && <p className="mt-2 flex items-center gap-1.5 text-xs text-bad"><AlertTriangle className="h-3.5 w-3.5" /> The payout is higher than the client CPI of a picked market. You will be asked to confirm.</p>}
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button className="btn-primary" disabled={!form.vendorId || !picked.length || (form.cpi === '' && shareOf(form.vendorId) == null)} onClick={() => add('*')}>Add to {picked.length} {picked.length === 1 ? 'market' : 'markets'}</button>
                <button className="btn-ghost" onClick={() => setAdding(null)}>Cancel</button>
              </div>
            </div>
          );
        })()}
        <div className="flex flex-wrap gap-2">
          {project.countries.map((c) => (
            <a key={c.id} href={`#market-${c.id}`} onClick={() => setView('market')} className={clsx('chip border px-2.5 py-1 hover:border-brand', c.allocations.length ? 'border-line bg-panel' : 'border-warn/50 bg-warn/10')}>
              <span className="mr-1">{flag(c.countryCode)}</span>
              {marketName(c)}
              <span className={clsx('ml-1.5 rounded-full px-1.5 text-[11px] font-semibold tabular-nums', c.allocations.length ? 'bg-brand/10 text-brand' : 'bg-warn/20 text-warn')}>{c.allocations.length}</span>
            </a>
          ))}
        </div>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span>
            {project.countries.length} {project.countries.length === 1 ? 'market' : 'markets'}, {byVendor.length} {byVendor.length === 1 ? 'vendor' : 'vendors'}. Each vendor gets its own entry link per market. Replace <code className="rounded bg-sunken px-1">[UID]</code> with the vendor&apos;s respondent ID macro, or set the vendor&apos;s variable (e.g. <code className="rounded bg-sunken px-1">{'{TID}'}</code>) on the Vendors page to have it filled in. Test links are never billed.
          </span>
          {byVendor.length > 0 && <span className="inline-flex items-center gap-1"><CopyButton text={allLinks} label="Copy all links" /><CopyButton text={allLiveLinks} label="Copy only live links" /><InfoTip id="vendors.copyAll" /></span>}
        </p>
        {editable && byVendor.length > 0 && (
          <div className="mt-4">
            <BulkFill
              selected={0}
              total={scoped.length}
              onApply={applyToLinks}
              noun={['vendor link', 'vendor links']}
              help="bulk.vendorLinks"
              hint="Fill in only what should change, then apply. Pick a vendor or market to change just those links."
              fields={[
                { key: 'cpi', label: `Payout (${project.countries[0]?.currency ?? ''})`, type: 'number', step: '0.01', width: 'w-24' },
                { key: 'targetCompletes', label: 'Target completes', type: 'number', width: 'w-28' },
                { key: 'uidParam', label: 'Link variable', width: 'w-24', placeholder: 'vid' },
              ]}
              extra={
                <div className="flex flex-wrap items-end gap-1.5">
                  <label className="block">
                    <span className="mb-0.5 block text-[11px] font-medium text-muted">Vendor</span>
                    <Select className="input px-2 py-1 text-sm" aria-label="Apply to vendor" value={scope.vendorId} onChange={(e) => setScope({ ...scope, vendorId: e.target.value })}>
                      <option value="">All vendors</option>
                      {byVendor.map(({ vendor }) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}
                    </Select>
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[11px] font-medium text-muted">Market</span>
                    <Select className="input px-2 py-1 text-sm" aria-label="Apply to market" value={scope.countryId} onChange={(e) => setScope({ ...scope, countryId: e.target.value })}>
                      <option value="">All markets</option>
                      {project.countries.map((c) => <option key={c.id} value={c.id}>{marketName(c)}</option>)}
                    </Select>
                  </label>
                  <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" disabled={!scoped.length} onClick={() => setLinksStatus('ACTIVE')}><Play className="h-3.5 w-3.5" /> Resume</button>
                  <button type="button" className="btn-ghost px-2.5 py-1.5 text-xs" disabled={!scoped.length} onClick={() => setLinksStatus('PAUSED')}><Pause className="h-3.5 w-3.5" /> Pause</button>
                </div>
              }
            />
          </div>
        )}
      </Section>

      {reportFor && <VendorReport projectId={project.id} projectCode={project.projectCode} vendorId={reportFor.id} vendorName={reportFor.name} onClose={() => setReportFor(null)} />}
      {view === 'vendor' &&
        (byVendor.length === 0 ? (
          <Empty>No vendors yet. Use “Add vendor” above, or switch to “By market”.</Empty>
        ) : (
          byVendor.map(({ vendor, rows }) => (
            <Section
              key={vendor.id}
              help="project.vendorCard"
              title={<span>{vendor.name} <span className="font-normal text-muted">· {vendor.code} · {rows.length} {rows.length === 1 ? 'market' : 'markets'}</span></span>}
              actions={
                <div className="flex flex-wrap items-center gap-1.5">
                  {editable && <VendorStatusPicker status={sharedStatus(rows)} name={vendor.name} onChange={(v) => vendorStatus(vendor, v)} />}
                  <CopyButton text={vendorLinks(rows)} label="Copy all links" />
                  <CopyButton text={vendorLiveLinks(rows)} label="Copy only live links" />
                  <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setReportFor(vendor)}><FileBarChart className="h-3.5 w-3.5" /> View report</button>
                  <button className={clsx('btn-ghost px-2.5 py-1.5 text-xs', Object.keys(rows[0].a.securityOverrides ?? {}).length > 0 && 'text-brand')} aria-expanded={securityFor === vendor.id} onClick={() => setSecurityFor(securityFor === vendor.id ? null : vendor.id)}><ShieldCheck className="h-3.5 w-3.5" /> Security</button>
                  {editable && rows.length > 1 && <PayoutEverywhere currency={rows[0].c.currency} onApply={(cpi) => payoutEverywhere(vendor.id, cpi)} />}
                </div>
              }
            >
              {securityFor === vendor.id && <VendorProjectSecurity project={project} vendor={vendor} current={rows[0].a.securityOverrides ?? {}} editable={editable} onSaved={() => { setSecurityFor(null); reload(); }} />}
              <div className="-m-5 overflow-x-auto">
                <table className="w-full min-w-[720px]">
                  <thead className="border-b border-line bg-sunken/60"><tr><th className="th">Market</th><th className="th">Status</th><th className="th">Completes</th><th className="th">Client CPI</th><th className="th">Payout</th><th className="th">Links</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {rows.map(({ c, a }) => (
                      <tr key={a.id}>
                        <td className="td whitespace-nowrap">{flag(c.countryCode)} {marketName(c)}</td>
                        <td className="td"><StatusChip status={a.status} /></td>
                        <td className="td"><Progress value={a.completes} max={a.targetCompletes} /></td>
                        <td className="td tabular-nums">{money(c.cpi, c.currency)}</td>
                        <td className={clsx('td tabular-nums', Number(a.cpi) > Number(c.cpi) && 'text-bad')}>{money(a.cpi, c.currency)}</td>
                        <td className="td"><div className="flex gap-1.5">{a.uniqueLinksOnly ? <span className="chip bg-sunken text-muted">Unique links only</span> : <CopyButton text={a.entryLink} label="Live link" />}<CopyButton text={a.testEntryLink} label="Test link" /></div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          ))
        ))}

      {view === 'market' &&
        project.countries.map((c) => {
          const high = form.cpi !== '' && Number(form.cpi) > Number(c.cpi);
          return (
            <Section
              key={c.id}
              help="project.vendorMarket"
              id={`market-${c.id}`}
              title={
                <span>
                  <CountryTag code={c.countryCode} />
                  {c.targetGroup && <span className="ml-1.5 chip bg-brand/10 text-brand">{c.targetGroup}</span>}
                  <span className="font-normal text-muted"> · {c.allocations.length} {c.allocations.length === 1 ? 'vendor' : 'vendors'} · {c.completes}/{c.targetCompletes} completes · client CPI {money(c.cpi, c.currency)}</span>
                </span>
              }
              actions={
                <div className="flex gap-1.5">
                  {suggesting !== c.id && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setSuggesting(c.id)}><Sparkles className="h-3.5 w-3.5" /> Suggest vendors</button>}
                  {editable && asking !== c.id && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setAsking(c.id)}><MessageSquareQuote className="h-3.5 w-3.5" /> Ask for quotes</button>}
                  {editable && adding !== c.id && <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => { setAdding(c.id); setForm(EMPTY_FORM); }}><Plus className="h-3.5 w-3.5" /> Add vendor</button>}
                </div>
              }
            >
              <QuotesPanel projectId={project.id} countryId={c.id} editable={editable} asking={asking === c.id} onAskDone={() => setAsking(null)} allocated={c.allocations.map((a) => a.vendorId)} vendors={vendors} onAccepted={reload} />
              {suggesting === c.id && <VendorSuggestions projectId={project.id} countryId={c.id} editable={editable} onAdded={reload} onClose={() => setSuggesting(null)} />}
              {adding === c.id && (
                <div className="mb-5 rounded-lg bg-sunken/60 p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                    <div className="sm:col-span-2">
                      <Field label="Vendor">
                        <PartyPicker<PartyOpt> kind="vendor" parties={vendors} value={form.vendorId} exclude={c.allocations.map((a) => a.vendorId)} taken={vendors.map((v) => v.code)} onChange={(id) => setForm((f) => ({ ...f, vendorId: id, uidParam: vendors.find((v) => v.id === id)?.uidParam || f.uidParam }))} onAdded={(v) => setVendors((vs) => [...vs, v].sort((a, b) => a.name.localeCompare(b.name)))} />
                      </Field>
                    </div>
                    <Field label={`Payout CPI (${c.currency})`} hint={shareHint(c)}><input className={clsx('input', high && 'border-bad')} type="number" step="0.01" min={0} value={form.cpi} placeholder={shareOf(form.vendorId) != null ? String(Math.round(Number(c.cpi) * shareOf(form.vendorId)!) / 100) : undefined} onChange={(e) => setForm({ ...form, cpi: e.target.value })} /></Field>
                    <Field label="Target completes"><input className="input" type="number" placeholder={String(c.targetCompletes)} value={form.targetCompletes} onChange={(e) => setForm({ ...form, targetCompletes: e.target.value })} /></Field>
                    <Field label="Link variable"><AddableSelect field="uidParam" base={['vid', 'uid', 'rid', 'pid', 'id']} value={form.uidParam} onChange={(v) => setForm((f) => ({ ...f, uidParam: v }))} placeholder="vid" /></Field>
                  </div>
                  {high && <p className="mt-2 flex items-center gap-1.5 text-xs text-bad"><AlertTriangle className="h-3.5 w-3.5" /> The payout is higher than the client CPI ({money(c.cpi, c.currency)}). You will be asked to confirm.</p>}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <button className="btn-primary" disabled={!form.vendorId || (form.cpi === '' && shareOf(form.vendorId) == null)} onClick={() => add(c.id)}>Add</button>
                    <button className="btn-ghost" onClick={() => setAdding(null)}>Cancel</button>
                    {project.countries.length > 1 && (
                      <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={form.applyToAll} onChange={(e) => setForm({ ...form, applyToAll: e.target.checked })} /> Add to every market<InfoTip id="vendors.addEveryMarket" /></label>
                    )}
                  </div>
                </div>
              )}
              {c.allocations.length === 0 ? (
                <Empty>No vendors yet. Add one to get entry links.</Empty>
              ) : (
                <div className="-mx-5 -mb-5 overflow-x-auto">
                  <table className="w-full min-w-[960px]">
                    <thead className="border-y border-line bg-sunken/60">
                      <tr><th className="th">Vendor</th><th className="th">Status</th><th className="th">Completes</th><th className="th">Terms</th><th className="th">Quota full</th><th className="th">Payout</th><th className="th">Variable</th><th className="th">Links</th><th className="th" /></tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {c.allocations.map((a) =>
                        editing?.id === a.id ? (
                          <tr key={a.id} className="bg-sunken/30">
                            <td className="td font-medium">{a.vendor.name}</td>
                            <td className="td"><StatusChip status={a.status} /></td>
                            <td className="td"><input className="input w-20 px-2 py-1" type="number" aria-label="Target completes" value={editing.targetCompletes} onChange={(e) => setEditing({ ...editing, targetCompletes: e.target.value })} /></td>
                            <td className="td" />
                            <td className="td" />
                            <td className="td">
                              <input className={clsx('input w-24 px-2 py-1', Number(editing.cpi) > Number(c.cpi) && 'border-bad')} type="number" step="0.01" aria-label="Payout CPI" value={editing.cpi} onChange={(e) => setEditing({ ...editing, cpi: e.target.value })} />
                              {Number(editing.cpi) > Number(c.cpi) && <div className="mt-0.5 text-[11px] text-bad">Above client CPI</div>}
                            </td>
                            <td className="td"><input className="input w-20 px-2 py-1" aria-label="Link variable" value={editing.uidParam} onChange={(e) => setEditing({ ...editing, uidParam: e.target.value })} /></td>
                            <td className="td" />
                            <td className="td"><div className="flex gap-1"><button className="btn-primary px-2.5 py-1.5 text-xs" onClick={() => saveEdit(c.id)}><Save className="h-3.5 w-3.5" /> Save</button><button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setEditing(null)}>Cancel</button></div></td>
                          </tr>
                        ) : (
                          <tr key={a.id}>
                            <td className="td font-medium">
                              <span className="flex items-center gap-2">
                                <PartyLogo url={a.vendor.logoUrl} name={a.vendor.name} size={24} />
                                <span>
                                  {a.vendor.name} <span className="inline-flex items-center text-xs text-muted">{a.vendor.code}<CopyIcon text={a.vendor.code} label={`${a.vendor.name} vendor ID`} /></span>
                                  {a.vendor.contactName && <span className="block text-xs font-normal text-muted">{a.vendor.contactName}{a.vendor.contactEmail ? ` · ${maskEmail(a.vendor.contactEmail)}` : ''}</span>}
                                </span>
                              </span>
                            </td>
                            <td className="td"><StatusChip status={a.status} /></td>
                            <td className="td"><Progress value={a.completes} max={a.targetCompletes} /></td>
                            <td className="td tabular-nums">{a.stats.TERMINATE}</td>
                            <td className="td tabular-nums">{a.stats.QUOTA_FULL}</td>
                            <td className={clsx('td tabular-nums', Number(a.cpi) > Number(c.cpi) && 'font-medium text-bad')} title={Number(a.cpi) > Number(c.cpi) ? 'Above the client CPI' : undefined}>{money(a.cpi, c.currency)}</td>
                            <td className="td"><code className="rounded bg-sunken px-1 text-xs">{a.uidParam}</code></td>
                            <td className="td">
                              <div className="flex gap-1.5">
                                {a.uniqueLinksOnly ? <span className="chip bg-sunken text-muted" title="This market only accepts one-time unique links. Generate them on the Vendor unique links tab.">Unique links only</span> : <CopyButton text={a.entryLink} label="Live link" />}
                                <CopyButton text={a.testEntryLink} label="Test link" />
                              </div>
                            </td>
                            <td className="td">
                              {editable && (
                                <div className="flex gap-1">
                                  <button className="btn-ghost p-1.5" aria-label={`Edit ${a.vendor.name}`} title="Edit payout, target and link variable" onClick={() => setEditing({ id: a.id, cpi: String(Number(a.cpi)), targetCompletes: String(a.targetCompletes), uidParam: a.uidParam })}><Pencil className="h-3.5 w-3.5" /></button>
                                  <button className="btn-ghost px-2 py-1 text-xs" onClick={() => toggle(c.id, a.id, a.status)}>
                                    {a.status === 'ACTIVE' ? <><Pause className="h-3.5 w-3.5" /> Pause</> : <><Play className="h-3.5 w-3.5" /> Resume</>}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ),
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          );
        })}
    </div>
  );
}

/** The vendor's status when all its markets agree, else MIXED. */
function sharedStatus(rows: { a: Allocation }[]): string {
  const set = new Set(rows.map(({ a }) => a.status));
  return set.size === 1 ? [...set][0] : 'MIXED';
}

const VENDOR_STATUS_TONE: Record<string, string> = { ACTIVE: 'border-ok/50 text-ok', PAUSED: 'border-warn/50 text-warn', CLOSED: 'border-bad/40 text-bad', MIXED: 'border-line' };

/** One drop-down for a vendor on this project: Active, On hold, Inactive or Remove (feedback 2026-11-18). */
function VendorStatusPicker({ status, name, onChange }: { status: string; name: string; onChange: (v: string) => void }) {
  return (
    <Select
      className={clsx('input w-auto py-1 pl-2 pr-7 text-xs font-semibold', VENDOR_STATUS_TONE[status])}
      aria-label={`Status of ${name} on this project`}
      title="Active: links work. On hold: links paused for now. Inactive: links closed. Remove: take a vendor added by mistake off the project."
      value={status}
      onChange={(e) => onChange(e.target.value)}
    >
      {status === 'MIXED' && <option value="MIXED" disabled>Mixed</option>}
      <option value="ACTIVE">Active</option>
      <option value="PAUSED">On hold</option>
      <option value="CLOSED">Inactive</option>
      <option value="REMOVE">Remove from project…</option>
    </Select>
  );
}

function PayoutEverywhere({ currency, onApply }: { currency: string; onApply: (cpi: number) => void }) {
  const [v, setV] = useState('');
  return (
    <div className="flex items-center gap-1.5">
      <input className="input w-28 px-2 py-1 text-xs" type="number" step="0.01" min={0} placeholder={`Payout ${currency}`} aria-label="Payout for every market" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn-ghost px-2.5 py-1 text-xs" disabled={v === ''} onClick={() => { onApply(Number(v)); setV(''); }}>Apply to all markets</button>
    </div>
  );
}

/**
 * Security for one vendor in this project, for all its markets: e.g. no duplicate detection or no
 * device limits for this vendor only. Wins over the vendor page and the project (feedback 2026-11-16).
 */
function VendorProjectSecurity({ project, vendor, current, editable, onSaved }: { project: ProjectDetail; vendor: { id: string; name: string; securityOverrides?: Record<string, boolean> | null }; current: Record<string, boolean>; editable: boolean; onSaved: () => void }) {
  const [value, setValue] = useState<Record<string, boolean>>(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const vendorWide = vendor.securityOverrides ?? {};
  return (
    <div className="mb-8 rounded-lg border border-line bg-sunken/40 p-4">
      <p className="mb-3 text-sm text-muted">
        Security for {vendor.name} in this project, in all its markets. Click a switch to turn it ON or OFF for this vendor; dimmed switches follow {Object.keys(vendorWide).length ? `the vendor's own settings (${describeOverrides(vendorWide)}), then the project` : 'the project'}.
      </p>
      <SecurityOverridesEditor value={value} onChange={setValue} disabled={!editable} projectValues={{ ...(project.security as Record<string, boolean>), ...vendorWide }} />
      <ErrorBox error={error} />
      {editable && (
        <div className="mt-3 flex gap-2">
          <button
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api(`/projects/${project.id}/vendors/${vendor.id}/security`, { method: 'PUT', json: { overrides: value } });
                onSaved();
              } catch (e) {
                setError(e);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Saving…' : `Save for ${vendor.name}`}
          </button>
          {Object.keys(value).length > 0 && <button className="btn-ghost" onClick={() => setValue({})}>Clear (same as project)</button>}
        </div>
      )}
    </div>
  );
}
