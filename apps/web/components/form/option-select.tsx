'use client';
import { useEffect, useMemo, useState } from 'react';
import { get, post } from '@/lib/api';
import { Combobox, type Option } from './combobox';
import { canManageOptions, useMe } from '@/components/me';

/**
 * Dropdowns people can add their own options to ("+ Add new"); kept per organisation in the
 * database and managed in Master data (docs/MASTER_DATA.md). A hidden row hides a standard value.
 */
export type CustomField = 'category' | 'targetGroup' | 'language' | 'uidParam' | 'defaultVendor' | 'clientCategory' | 'vendorCategory' | 'department' | 'designation' | 'documentCategory' | 'quotaGroup';
export interface OptionRow { id: string; field: string; value: string; hidden?: boolean; createdAt?: string }
type Row = OptionRow;

const cache = new Map<string, Promise<Row[]>>();
const listeners = new Set<() => void>();
/** The organisation's own options for one dropdown (loaded once per page view). */
export function loadCustomOptions(field: CustomField, fresh = false): Promise<Row[]> {
  if (fresh || !cache.has(field)) {
    cache.set(field, get<Row[]>(`/custom-options?field=${field}`).catch(() => []));
    if (fresh) cache.get(field)!.then(() => listeners.forEach((l) => l()));
  }
  return cache.get(field)!;
}

/** Saves an option someone typed, so everyone gets it next time. Failures are quiet: the value still applies. */
export async function saveCustomOption(field: CustomField, value: string) {
  const v = value.trim();
  if (!v) return;
  const known = await loadCustomOptions(field);
  if (known.some((o) => !o.hidden && o.value.toLowerCase() === v.toLowerCase())) return;
  await post('/custom-options', { field, value: v }).catch(() => undefined);
  await loadCustomOptions(field, true);
}

function useRows(field: CustomField) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => loadCustomOptions(field).then((r) => live && setRows(r));
    load();
    listeners.add(load);
    return () => { live = false; listeners.delete(load); };
  }, [field]);
  return rows;
}

/** The values the team added (not the hidden standard ones). */
export function useCustomOptions(field: CustomField) {
  return useRows(field).filter((r) => !r.hidden).map((r) => r.value);
}

/** Standard values minus the ones hidden in Master data, then the team's own: what every dropdown offers. */
export function useOptionList(field: CustomField, base: string[]): { standard: string[]; own: string[]; all: string[] } {
  const rows = useRows(field);
  return useMemo(() => {
    const hidden = new Set(rows.filter((r) => r.hidden).map((r) => r.value.toLowerCase()));
    const standard = base.filter((v) => !hidden.has(v.toLowerCase()));
    const seen = new Set(standard.map((v) => v.toLowerCase()));
    const own = rows.filter((r) => !r.hidden && !seen.has(r.value.toLowerCase())).map((r) => r.value);
    return { standard, own, all: [...standard, ...own] };
  }, [rows, base]);
}

/**
 * Searchable dropdown with the built-in choices plus the organisation's own. Typing something new
 * offers “Add …”, and “+ Add new” at the bottom asks for one; either saves it for everyone.
 */
export function AddableSelect({ field, base, value, onChange, placeholder, disabled, clearable }: { field: CustomField; base: string[]; value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; clearable?: boolean }) {
  const { standard, own } = useOptionList(field, base);
  const manage = canManageOptions(useMe());
  const [added, setAdded] = useState<string[]>([]);
  const options: Option[] = useMemo(() => {
    const seen = new Set<string>();
    const out: Option[] = [];
    const grouped = own.length > 0 || added.length > 0;
    for (const [list, group] of [[standard, 'Standard'], [[...own, ...added], 'Added by your team']] as const)
      for (const v of list) {
        if (seen.has(v.toLowerCase())) continue;
        seen.add(v.toLowerCase());
        out.push({ value: v, label: v, group: grouped && standard.length ? group : undefined });
      }
    if (value && !seen.has(value.toLowerCase())) out.push({ value, label: value });
    return out;
  }, [standard, own, added, value]);
  return (
    <Combobox
      options={options}
      value={value || null}
      creatable={manage}
      clearable={clearable}
      disabled={disabled}
      addLabel="Add new option"
      placeholder={placeholder ?? (manage ? 'Choose or type to add…' : 'Choose…')}
      onChange={(v) => {
        const next = v ?? '';
        if (next && !options.some((o) => o.value.toLowerCase() === next.toLowerCase())) {
          setAdded((a) => [...a, next]);
          void saveCustomOption(field, next);
        }
        onChange(next);
      }}
    />
  );
}
