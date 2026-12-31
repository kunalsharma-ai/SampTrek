'use client';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { TagInput } from '@/components/form/tags';
import { ErrorBox, Field, Loading, Section } from '@/components/ui';
import { api, get, patch, post } from '@/lib/api';
import { CUSTOM_FIELD_MODULES, CUSTOM_FIELD_TYPES, type CustomFieldDef, type CustomFieldModule, type CustomFieldType } from '@/lib/master-data';
import { loadCustomFieldDefs, TYPE_ICON } from './custom-fields';
import { Select } from '@/components/form/select';

const TYPE_LABEL = Object.fromEntries(CUSTOM_FIELD_TYPES.map((t) => [t.id, t.label])) as Record<CustomFieldType, string>;
const hasChoices = (t: CustomFieldType) => t === 'select' || t === 'multiselect';

/** Master data → Custom fields: add fields to the client, vendor and project forms (docs/MASTER_DATA.md#custom-fields). */
export function CustomFieldsManager({ editable }: { editable: boolean }) {
  const [defs, setDefs] = useState<CustomFieldDef[] | null>(null);
  const [usage, setUsage] = useState<Record<CustomFieldModule, Record<string, number>> | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(async () => {
    try {
      const [d, u] = await Promise.all([get<CustomFieldDef[]>('/custom-fields'), get<Record<CustomFieldModule, Record<string, number>>>('/custom-fields/usage').catch(() => null)]);
      setDefs(d);
      setUsage(u);
      for (const m of CUSTOM_FIELD_MODULES) void loadCustomFieldDefs(m.id, true);
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try { await fn(); await load(); return true; } catch (e) { setError(e); return false; }
  }
  return (
    <>
      <p className="mb-4 text-sm text-muted">Add the details your team needs on clients, vendors and projects, without waiting for a developer. A new field shows up on that form straight away, and its values on the record’s page.</p>
      <div className="mb-4"><ErrorBox error={error} /></div>
      {!defs ? <Loading /> : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {CUSTOM_FIELD_MODULES.map((m) => (
            <ModuleCard key={m.id} module={m.id} title={m.title} icon={m.icon} defs={defs.filter((d) => d.module === m.id)} usage={usage?.[m.id] ?? {}} editable={editable} run={run} />
          ))}
        </div>
      )}
    </>
  );
}

function ModuleCard({ module, title, icon: Icon, defs, usage, editable, run }: { module: CustomFieldModule; title: string; icon: typeof Plus; defs: CustomFieldDef[]; usage: Record<string, number>; editable: boolean; run: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const move = (i: number, d: -1 | 1) => {
    const order = [...defs];
    const [x] = order.splice(i, 1);
    order.splice(i + d, 0, x!);
    void run(() => Promise.all(order.map((f, n) => (f.position !== n ? patch(`/custom-fields/${f.id}`, { position: n }) : null))));
  };
  return (
    <Section title={<span className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-brand/10 text-brand"><Icon className="h-4 w-4" /></span>{title}<span className="chip bg-sunken text-muted">{defs.length}</span></span>}
      actions={editable && !adding ? <button className="btn-primary h-8 px-2.5 text-xs" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5" /> Add field</button> : undefined}>
      {adding && <FieldEditor module={module} onCancel={() => setAdding(false)} onSave={async (b) => { if (await run(() => post('/custom-fields', { module, ...b }))) setAdding(false); }} />}
      {defs.length === 0 && !adding ? <p className="text-sm text-muted">No custom fields yet.</p> : (
        <ul className="space-y-2">
          {defs.map((d, i) => {
            const TIcon = TYPE_ICON[d.type];
            const n = usage[d.key] ?? 0;
            if (editing === d.id) return <li key={d.id}><FieldEditor module={module} def={d} onCancel={() => setEditing(null)} onSave={async (b) => { if (await run(() => patch(`/custom-fields/${d.id}`, b))) setEditing(null); }} /></li>;
            return (
              <li key={d.id} className={clsx('flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm', !d.active && 'opacity-60')}>
                <TIcon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{d.label}{d.required && <span className="text-bad"> *</span>}</span>
                  <span className="block truncate text-xs text-muted">{TYPE_LABEL[d.type]}{hasChoices(d.type) ? ` · ${d.options.length} choices` : ''} · {n ? `filled in on ${n}` : 'not used yet'}{!d.active ? ' · switched off' : ''}</span>
                </span>
                {editable && (
                  <span className="flex shrink-0 items-center">
                    <button className="btn-ghost h-7 px-1.5" aria-label={`Move ${d.label} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button className="btn-ghost h-7 px-1.5" aria-label={`Move ${d.label} down`} disabled={i === defs.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button className="btn-ghost h-7 px-1.5" aria-label={`Edit ${d.label}`} onClick={() => setEditing(d.id)}><Pencil className="h-3.5 w-3.5" /></button>
                    <button className="btn-ghost h-7 px-1.5" aria-label={`${d.active ? 'Switch off' : 'Switch on'} ${d.label}`} title={d.active ? 'Switch off (hide from forms, keep values)' : 'Switch on'} onClick={() => run(() => patch(`/custom-fields/${d.id}`, { active: !d.active }))}><Power className={clsx('h-3.5 w-3.5', d.active ? 'text-ok' : 'text-muted')} /></button>
                    <button className="btn-ghost h-7 px-1.5 text-bad" aria-label={`Delete ${d.label}`} onClick={() => confirm(n ? `${n} records have a value in “${d.label}”. Delete the field? The values are hidden, not erased; switching it off is usually better.` : `Delete the field “${d.label}”?`) && run(() => api(`/custom-fields/${d.id}`, { method: 'DELETE' }))}><Trash2 className="h-3.5 w-3.5" /></button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function FieldEditor({ module, def, onSave, onCancel }: { module: CustomFieldModule; def?: CustomFieldDef; onSave: (b: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const [label, setLabel] = useState(def?.label ?? '');
  const [type, setType] = useState<CustomFieldType>(def?.type ?? 'text');
  const [options, setOptions] = useState<string[]>(def?.options ?? []);
  const [required, setRequired] = useState(def?.required ?? false);
  const [help, setHelp] = useState(def?.help ?? '');
  const [busy, setBusy] = useState(false);
  const missingChoices = hasChoices(type) && options.length === 0;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    await onSave({ label: label.trim(), ...(def ? {} : { type }), options: hasChoices(type) ? options : [], required, help: help.trim() || null });
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="anim-pop mb-3 space-y-3 rounded-lg border border-brand/30 bg-brand/5 p-3" aria-label={def ? `Edit ${def.label}` : `New ${module} field`}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Field name *"><input className="input" autoFocus required maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Industry" /></Field>
        <Field label="Type" hint={def ? 'The type stays as it is once the field exists.' : undefined}>
          <Select className="input" value={type} disabled={!!def} onChange={(e) => setType(e.target.value as CustomFieldType)}>
            {CUSTOM_FIELD_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </Select>
        </Field>
      </div>
      {hasChoices(type) && (
        <Field label="Choices *" hint="Type a choice and press Enter.">
          <TagInput value={options} onChange={setOptions} placeholder="Add a choice" max={200} />
        </Field>
      )}
      <Field label="Help text (optional)"><input className="input" maxLength={300} value={help} onChange={(e) => setHelp(e.target.value)} placeholder="Shown under the field" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} /> Required{type === 'file' && <span className="text-xs text-muted">(files are attached after saving, so they are never required)</span>}</label>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}><X className="h-4 w-4" /> Cancel</button>
        <button className="btn-primary" disabled={busy || !label.trim() || missingChoices}><Check className="h-4 w-4" /> {def ? 'Save field' : 'Add field'}</button>
      </div>
    </form>
  );
}
