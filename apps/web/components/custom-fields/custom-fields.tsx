'use client';
import clsx from 'clsx';
import { AtSign, Calendar as CalendarIcon, CheckSquare, Globe, Hash, List, ListChecks, Loader2, Paperclip, Phone, Type, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Combobox } from '@/components/form/combobox';
import { DatePicker } from '@/components/form/date';
import { ErrorBox, Field } from '@/components/ui';
import { api, API_URL, get, patch } from '@/lib/api';
import { canManageOptions, useMe } from '@/components/me';
import type { CustomFieldDef, CustomFieldModule, CustomFieldType, CustomValues } from '@/lib/master-data';
import { PhoneInput } from '@/components/form/phone-input';

/** One icon per field type, used on forms and in Master data. */
export const TYPE_ICON: Record<CustomFieldType, LucideIcon> = {
  text: Type, number: Hash, date: CalendarIcon, select: List, multiselect: ListChecks, checkbox: CheckSquare, email: AtSign, phone: Phone, url: Globe, file: Paperclip,
};

const cache = new Map<CustomFieldModule, Promise<CustomFieldDef[]>>();
export function loadCustomFieldDefs(module: CustomFieldModule, fresh = false) {
  if (fresh || !cache.has(module)) cache.set(module, get<CustomFieldDef[]>(`/custom-fields?module=${module}&active=1`).catch(() => []));
  return cache.get(module)!;
}
export function useCustomFieldDefs(module: CustomFieldModule): CustomFieldDef[] | null {
  const [defs, setDefs] = useState<CustomFieldDef[] | null>(null);
  useEffect(() => {
    let live = true;
    loadCustomFieldDefs(module).then((d) => live && setDefs(d));
    return () => { live = false; };
  }, [module]);
  return defs;
}

const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
/** Required fields that still need a value, by label. */
export function missingRequired(defs: CustomFieldDef[] | null, values: CustomValues | null | undefined): string[] {
  return (defs ?? []).filter((d) => d.required && (d.type === 'checkbox' ? values?.[d.key] !== true : empty(values?.[d.key]))).map((d) => d.label);
}
/** Only the active fields' values, ready to send. Empty values become null so they are cleared. */
export function customPayload(defs: CustomFieldDef[] | null, values: CustomValues | null | undefined): CustomValues | undefined {
  if (!defs?.length) return undefined;
  return Object.fromEntries(defs.map((d) => [d.key, empty(values?.[d.key]) ? null : values![d.key]]));
}

function IconInput({ icon: Icon, ...p }: { icon: LucideIcon } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span className="relative block">
      <Icon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
      <input {...p} className={clsx('input pl-8', p.className)} />
    </span>
  );
}

/**
 * A custom dropdown with "+ Add new option": people who may manage Master data add a choice right
 * here; it is saved on the field (PATCH /custom-fields/:id), so everyone gets it from then on.
 */
function ChoiceInput({ def, module, multiple, value, onChange, disabled }: { def: CustomFieldDef; module: CustomFieldModule; multiple?: boolean; value: string | string[] | null; onChange: (v: string | string[] | null) => void; disabled?: boolean }) {
  const manage = canManageOptions(useMe());
  const [opts, setOpts] = useState(def.options);
  useEffect(() => setOpts(def.options), [def.options]);
  const options = opts.map((o) => ({ value: o, label: o }));
  const keep = async (picked: string[]) => {
    const extra = picked.filter((x) => x.trim() && !opts.some((o) => o.toLowerCase() === x.toLowerCase()));
    if (!extra.length || !manage) return;
    const next = [...opts, ...extra.map((x) => x.trim())];
    setOpts(next);
    try { await patch(`/custom-fields/${def.id}`, { options: next }); void loadCustomFieldDefs(module, true); } catch { /* the value still applies to this record */ }
  };
  if (multiple) return <Combobox multiple creatable={manage} addLabel="Add new option" options={options} value={(value as string[]) ?? []} onChange={(x) => { void keep(x); onChange(x); }} disabled={disabled} placeholder="Choose one or more…" />;
  return <Combobox creatable={manage} addLabel="Add new option" options={options} value={(value as string) || null} onChange={(x) => { if (x) void keep([x]); onChange(x); }} clearable disabled={disabled} placeholder="Choose…" />;
}

type Owner = { clientId?: string; vendorId?: string; projectId?: string };

/** A file field: uploads to the record's files and keeps { id, name }. Needs the record to exist. */
function FileInput({ value, onChange, owner, disabled }: { value: { id: string; name: string } | null; onChange: (v: { id: string; name: string } | null) => void; owner?: Owner; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const ready = !!(owner?.clientId || owner?.vendorId || owner?.projectId);
  async function pick(f: File) {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', f, f.name);
      fd.append('kind', 'OTHER');
      for (const [k, v] of Object.entries(owner ?? {})) if (v) fd.append(k, v);
      const r = await api<{ id: string; name: string }>('/files', { method: 'POST', body: fd });
      onChange({ id: r.id, name: r.name });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <input ref={ref} type="file" className="sr-only" aria-label="Choose a file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f); }} />
      <div className="flex min-h-[2.375rem] flex-wrap items-center gap-2 rounded-lg border border-dashed border-line px-2.5 py-1.5 text-sm">
        <Paperclip className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        {value ? (
          <a className="min-w-0 flex-1 truncate text-brand hover:underline" href={`${API_URL}/api/v1/files/${value.id}/download`} target="_blank" rel="noreferrer">{value.name}</a>
        ) : (
          <span className="min-w-0 flex-1 truncate text-muted">{ready ? 'No file yet' : 'Save first, then attach a file'}</span>
        )}
        {!disabled && ready && <button type="button" className="btn-ghost h-7 px-2 text-xs" disabled={busy} onClick={() => ref.current?.click()}>{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : value ? 'Replace' : 'Attach'}</button>}
        {!disabled && value && <button type="button" className="btn-ghost h-7 px-1.5" aria-label="Remove file" onClick={() => onChange(null)}><X className="h-3.5 w-3.5" /></button>}
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

/** One input per active custom field, each with its type's icon (docs/MASTER_DATA.md#custom-fields). */
export function CustomFieldsInputs({ module, value, onChange, owner, disabled, className }: { module: CustomFieldModule; value: CustomValues | null | undefined; onChange: (v: CustomValues) => void; owner?: Owner; disabled?: boolean; className?: string }) {
  const defs = useCustomFieldDefs(module);
  if (!defs?.length) return null;
  const v = value ?? {};
  const set = (k: string, x: unknown) => onChange({ ...v, [k]: x });
  return (
    <div className={clsx('grid grid-cols-1 gap-4 sm:grid-cols-2', className)} data-custom-fields={module}>
      {defs.map((d) => {
        const label = `${d.label}${d.required ? ' *' : ''}`;
        const cur = v[d.key];
        const Icon = TYPE_ICON[d.type] ?? Type;
        let input: React.ReactNode;
        switch (d.type) {
          case 'number': input = <IconInput icon={Icon} type="number" disabled={disabled} value={cur === undefined || cur === null ? '' : String(cur)} onChange={(e) => set(d.key, e.target.value === '' ? null : Number(e.target.value))} />; break;
          case 'date': input = <DatePicker value={(cur as string) || null} onChange={(x) => set(d.key, x ?? null)} disabled={disabled} placeholder="Pick a date" />; break;
          case 'select': input = <ChoiceInput def={d} module={module} value={(cur as string) || null} onChange={(x) => set(d.key, x)} disabled={disabled} />; break;
          case 'multiselect': input = <ChoiceInput def={d} module={module} multiple value={(cur as string[]) ?? []} onChange={(x) => set(d.key, x)} disabled={disabled} />; break;
          case 'checkbox': input = <span className="flex h-[2.375rem] items-center gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={cur === true} onChange={(e) => set(d.key, e.target.checked)} /> Yes</span>; break;
          case 'email': input = <IconInput icon={Icon} type="email" disabled={disabled} value={(cur as string) ?? ''} onChange={(e) => set(d.key, e.target.value)} placeholder="name@company.com" />; break;
          case 'phone': input = <PhoneInput disabled={disabled} value={(cur as string) ?? ''} onChange={(v) => set(d.key, v || null)} />; break;
          case 'url': input = <IconInput icon={Icon} type="url" disabled={disabled} value={(cur as string) ?? ''} onChange={(e) => set(d.key, e.target.value)} placeholder="https://" />; break;
          case 'file': return <div key={d.key}><span className="label">{label}</span><FileInput value={(cur as { id: string; name: string }) ?? null} onChange={(x) => set(d.key, x)} owner={owner} disabled={disabled} /></div>;
          default: input = <IconInput icon={Icon} disabled={disabled} maxLength={2000} value={(cur as string) ?? ''} onChange={(e) => set(d.key, e.target.value)} />;
        }
        return <Field key={d.key} label={label} hint={d.help ?? undefined}>{input}</Field>;
      })}
    </div>
  );
}

/** Read-only list of a record's custom field values (detail pages and dashboards). */
export function CustomFieldValues({ module, value, className }: { module: CustomFieldModule; value: CustomValues | null | undefined; className?: string }) {
  const defs = useCustomFieldDefs(module);
  const shown = (defs ?? []).filter((d) => !empty(value?.[d.key]));
  if (!shown.length) return null;
  const text = (d: CustomFieldDef, x: unknown): React.ReactNode => {
    if (d.type === 'checkbox') return x ? 'Yes' : 'No';
    if (d.type === 'multiselect') return (x as string[]).join(', ');
    if (d.type === 'date') return new Date(`${x}T00:00:00`).toLocaleDateString();
    if (d.type === 'url') return <a className="text-brand hover:underline" href={String(x)} target="_blank" rel="noreferrer noopener">{String(x)}</a>;
    if (d.type === 'email') return <a className="text-brand hover:underline" href={`mailto:${x}`}>{String(x)}</a>;
    if (d.type === 'file') { const f = x as { id: string; name: string }; return <a className="text-brand hover:underline" href={`${API_URL}/api/v1/files/${f.id}/download`} target="_blank" rel="noreferrer">{f.name}</a>; }
    return String(x);
  };
  return (
    <dl className={clsx('grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2', className)}>
      {shown.map((d) => {
        const Icon = TYPE_ICON[d.type] ?? Type;
        return (
          <div key={d.key} className="flex min-w-0 items-start gap-2">
            <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0"><dt className="text-xs text-muted">{d.label}</dt><dd className="break-words">{text(d, value![d.key])}</dd></div>
          </div>
        );
      })}
    </dl>
  );
}
