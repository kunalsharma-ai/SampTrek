import type { FieldDef, SectionDef, Values } from '@/lib/form-rules';
import { api } from '@/lib/api';
import { checkPhone } from '@/lib/contact-rules';
import type { CustomFieldDef, CustomValues } from '@/lib/master-data';

/**
 * Custom fields inside SmartForm forms (clients, vendors): one form field per custom field, named
 * "cf__<key>". File fields can be attached once the record exists (they upload to its files).
 */
const NAME = (key: string) => `cf__${key}`;
type FileRef = { id: string; name: string };

export function customSection(defs: CustomFieldDef[] | null, editing: boolean): SectionDef[] {
  if (!defs?.length) return [];
  const fields: FieldDef[] = defs.map((d): FieldDef => {
    const base = { name: NAME(d.key), label: d.label, required: d.required, hint: d.help ?? undefined };
    switch (d.type) {
      case 'number': return { ...base, type: 'number' };
      case 'date': return { ...base, type: 'date' };
      case 'select': return { ...base, type: 'select', options: d.options.map((o) => ({ value: o, label: o })) };
      case 'multiselect': return { ...base, type: 'multiselect', options: d.options.map((o) => ({ value: o, label: o })) };
      case 'checkbox': return { ...base, type: 'switch', props: { switchLabel: d.label } };
      case 'email': return { ...base, type: 'email' };
      case 'phone': return { ...base, type: 'text', placeholder: '+91 98765 43210', validate: checkPhone };
      case 'url': return { ...base, type: 'url', placeholder: 'https://' };
      case 'file': return editing
        ? { ...base, required: false, type: 'file', props: { multiple: false, maxSizeMb: 10 } }
        : { ...base, required: false, type: 'text', hint: 'Attach the file after saving.', props: { disabled: true }, showIf: () => false };
      default: return { ...base, type: 'text', maxLength: 2000 };
    }
  });
  return [{ title: 'More details', description: 'Fields your team added in Master data.', columns: 2, fields }];
}

export function customInitial(defs: CustomFieldDef[] | null, values: CustomValues | null | undefined): Values {
  const out: Values = {};
  for (const d of defs ?? []) {
    const v = values?.[d.key];
    if (v === undefined || v === null) continue;
    if (d.type === 'file') continue; // a new pick replaces it; the current file is shown in the hint
    out[NAME(d.key)] = d.type === 'number' ? String(v) : (v as never);
  }
  return out;
}

/** Hint text with the current file's name, for file fields on edit forms. */
export function withFileHints(defs: CustomFieldDef[] | null, values: CustomValues | null | undefined, sections: SectionDef[]): SectionDef[] {
  return sections.map((s) => ({ ...s, fields: s.fields.map((f) => {
    const d = defs?.find((x) => NAME(x.key) === f.name);
    const cur = d?.type === 'file' ? (values?.[d.key] as FileRef | undefined) : undefined;
    return cur ? { ...f, hint: `Now: ${cur.name}. Pick a file to replace it.` } : f;
  }) }));
}

/** The `customFields` body for the API. File picks are uploaded to the record's files first. */
export async function customFromValues(defs: CustomFieldDef[] | null, v: Values, owner: { clientId?: string; vendorId?: string; projectId?: string } | null, current?: CustomValues | null): Promise<CustomValues | undefined> {
  if (!defs?.length) return undefined;
  const out: CustomValues = {};
  for (const d of defs) {
    const raw = v[NAME(d.key)];
    if (d.type === 'file') {
      const files = raw as File[] | undefined;
      if (files?.length && owner) {
        const fd = new FormData();
        fd.append('file', files[0]!, files[0]!.name);
        fd.append('kind', 'OTHER');
        for (const [k, id] of Object.entries(owner)) if (id) fd.append(k, id);
        const r = await api<FileRef>('/files', { method: 'POST', body: fd });
        out[d.key] = { id: r.id, name: r.name };
      } else if (current?.[d.key]) out[d.key] = current[d.key];
      continue;
    }
    if (raw === undefined || raw === null || raw === '' || (Array.isArray(raw) && !raw.length)) { out[d.key] = null; continue; }
    out[d.key] = d.type === 'number' ? Number(raw) : d.type === 'checkbox' ? !!raw : raw;
  }
  return out;
}
