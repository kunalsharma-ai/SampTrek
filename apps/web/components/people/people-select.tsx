'use client';
import { Mail, UserPlus, X } from 'lucide-react';
import { FormEvent, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Combobox, type Option } from '@/components/form/combobox';
import { AddableSelect } from '@/components/form/option-select';
import { useMe } from '@/components/me';
import { ErrorBox, Field } from '@/components/ui';
import { post } from '@/lib/api';
import { DEPARTMENTS, DESIGNATIONS } from '@/lib/master-data';
import { Select } from '@/components/form/select';

export type StaffRole = 'ADMIN' | 'PROJECT_MANAGER' | 'SALES' | 'VIEWER';
export interface Person { id: string; name: string; email?: string; role: string; department?: string | null; designation?: string | null }

const ROLES: [StaffRole, string][] = [['PROJECT_MANAGER', 'Project manager'], ['SALES', 'Sales'], ['ADMIN', 'Admin'], ['VIEWER', 'Viewer']];
const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLES);

/**
 * Adds a team member from inside a form (Master data, docs/MASTER_DATA.md): the same invitation as
 * Settings → Team, so the person is saved once and offered in every people dropdown.
 */
export function InviteMemberDialog({ initialName = '', role = 'PROJECT_MANAGER', onCreated, onClose }: { initialName?: string; role?: StaffRole; onCreated: (p: Person, note: string) => void; onClose: () => void }) {
  const [form, setForm] = useState({ name: initialName, email: '', role, department: '', designation: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ id: string; name: string; email: string; role: string; emailed: boolean }>('/team', { ...form, department: form.department || null, designation: form.designation || null });
      onCreated({ id: r.id, name: r.name, email: r.email, role: r.role, department: form.department || null, designation: form.designation || null }, r.emailed ? `${r.name} was added and invited by email.` : `${r.name} was added. Email is not set up, so send them the invitation from Settings → Team.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }
  // A portal: the dialog is often opened from inside another form's <label> or <form>.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" role="dialog" aria-modal aria-label="Add a team member" onMouseDown={onClose}>
      <form className="card anim-pop my-10 w-full max-w-lg space-y-3 p-5" onMouseDown={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-base font-semibold"><UserPlus className="h-4 w-4 text-brand" /> Add a team member</h2>
          <button type="button" className="btn-ghost h-8 px-2" aria-label="Close" onClick={onClose}><X className="h-4 w-4" /></button>
        </div>
        <p className="text-xs text-muted">They get an email to choose a password, and appear straight away in every people dropdown (project manager, sales person, tasks).</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Name *"><input className="input" autoFocus required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Email *">
            <span className="relative block">
              <Mail className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
              <input className="input pl-8" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </span>
          </Field>
          <Field label="Role *">
            <Select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffRole })}>
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Select>
          </Field>
          <Field label="Department"><AddableSelect field="department" base={DEPARTMENTS} value={form.department} onChange={(v) => setForm({ ...form, department: v })} clearable placeholder="Choose or add" /></Field>
          <div className="sm:col-span-2"><Field label="Designation"><AddableSelect field="designation" base={DESIGNATIONS} value={form.designation} onChange={(v) => setForm({ ...form, designation: v })} clearable placeholder="Choose or add" /></Field></div>
        </div>
        <ErrorBox error={error} />
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy || !form.name.trim() || !form.email.trim()}><UserPlus className="h-4 w-4" /> {busy ? 'Adding…' : 'Add and invite'}</button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/**
 * Searchable people dropdown with “+ Add team member” at the bottom (admins; others see who to ask).
 * `roles` limits who is offered (e.g. project managers); someone new is added with the first role.
 */
export function PeopleSelect({ people, value, onChange, roles, emptyLabel, placeholder, addRole, addLabel = 'Add team member', onAdded, disabled }: {
  people: Person[];
  value: string;
  onChange: (id: string) => void;
  roles?: string[];
  /** A "nobody" choice with this label (e.g. "Me", "Unassigned"). */
  emptyLabel?: string;
  placeholder?: string;
  addRole?: StaffRole;
  addLabel?: string;
  onAdded?: (p: Person) => void;
  disabled?: boolean;
}) {
  const me = useMe();
  const admin = me?.user.role === 'ADMIN';
  const [adding, setAdding] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const options: Option[] = useMemo(() => [
    ...(emptyLabel ? [{ value: '', label: emptyLabel }] : []),
    ...people.filter((p) => !roles || roles.includes(p.role)).map((p) => ({ value: p.id, label: p.name, hint: [p.designation, ROLE_LABEL[p.role]].filter(Boolean).join(' · ') || undefined, keywords: `${p.email ?? ''} ${p.department ?? ''}` })),
  ], [people, roles, emptyLabel]);
  return (
    <>
      <Combobox
        options={options}
        value={value || (emptyLabel ? '' : null)}
        onChange={(v) => onChange(v ?? '')}
        disabled={disabled}
        placeholder={placeholder ?? (emptyLabel || 'Choose a person')}
        addLabel={admin ? addLabel : 'Only admins can add team members'}
        onAddNew={admin ? (typed) => setAdding(typed) : undefined}
      />
      {note && <span className="mt-1 block text-xs text-ok" role="status">{note}</span>}
      {adding !== null && (
        <InviteMemberDialog
          initialName={adding}
          role={addRole ?? ((roles?.[0] as StaffRole | undefined) ?? 'PROJECT_MANAGER')}
          onClose={() => setAdding(null)}
          onCreated={(p, n) => { setAdding(null); setNote(n); onAdded?.(p); onChange(p.id); }}
        />
      )}
    </>
  );
}
