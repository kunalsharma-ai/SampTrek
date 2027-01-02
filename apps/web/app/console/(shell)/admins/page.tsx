'use client';
import clsx from 'clsx';
import { Crown, KeyRound, Pencil, ShieldCheck, ShieldOff, UserPlus } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { CONSOLE_ROLE, type ConsoleRole, useConsole } from '@/components/console/context';
import { OneTimeLink } from '@/components/console/one-time-link';
import { Select } from '@/components/form/select';
import { ErrorBox, Field, Loading, PageHeader, Section } from '@/components/ui';
import { get, patch, post } from '@/lib/api';
import { ago } from '@/lib/super-admin';

interface Admin { id: string; name: string; email: string; role: ConsoleRole; permissions: string[]; active: boolean; superAdmin: boolean; invited: boolean; twoStep: boolean; lastLoginAt: string | null }
interface Permission { key: string; label: string; group: string }
interface Data { admins: Admin[]; permissions: Permission[]; defaults: Record<ConsoleRole, string[]> }
interface Form { id: string | null; name: string; email: string; role: ConsoleRole; permissions: string[] }

export default function AdminsPage() {
  const { me } = useConsole()!;
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [link, setLink] = useState<{ name: string; url: string; emailed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Data>('/console/admins').then(setData).catch(setError), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setError(null); setLink(null); setBusy(true); try { await fn(); await load(); } catch (e) { setError(e); } finally { setBusy(false); } };
  if (!data) return error ? <ErrorBox error={error} /> : <Loading />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    void run(async () => {
      const { id, name, email, role, permissions } = form;
      if (id) await patch(`/console/admins/${id}`, { name, role, permissions });
      else { const r = await post<{ link: { url: string }; emailed: boolean }>('/console/admins', { name, email, role, permissions }); setLink({ name, url: r.link.url, emailed: r.emailed }); }
      setForm(null);
    });
  };
  const reset = (a: Admin) => confirm(`Send ${a.name} a new link? Their password and two-step sign-in stop working now.`) && run(async () => { const r = await post<{ link: { url: string }; emailed: boolean }>(`/console/admins/${a.id}/reset`); setLink({ name: a.name, url: r.link.url, emailed: r.emailed }); });
  const setActive = (a: Admin) => (a.active ? confirm(`Deactivate ${a.name}? They are signed out of the console at once.`) : true) && run(() => patch(`/console/admins/${a.id}`, { active: !a.active }));
  const groups = [...new Set(data.permissions.map((p) => p.group))];

  return (
    <>
      <PageHeader title="Admins & permissions" subtitle="Who can open this console, and what each person may see and change."
        actions={<button type="button" className="btn-primary" onClick={() => { setLink(null); setForm({ id: null, name: '', email: '', role: 'SUPPORT', permissions: data.defaults.SUPPORT }); }}><UserPlus className="h-4 w-4" aria-hidden />Invite someone</button>} />
      <div className="mb-4"><ErrorBox error={error} /></div>
      {link && <OneTimeLink {...link} />}
      {form && (
        <Section title={form.id ? `Access of ${form.name}` : 'Invite someone'} className="mb-6">
          <form onSubmit={submit} className="space-y-5">
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Name"><input className="input" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Email"><input className="input" type="email" required disabled={!!form.id} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="Role" hint={CONSOLE_ROLE[form.role][1]}><Select className="input" value={form.role} onChange={(e) => { const role = e.target.value as ConsoleRole; setForm({ ...form, role, permissions: data.defaults[role] }); }}>{(Object.keys(CONSOLE_ROLE) as ConsoleRole[]).map((r) => <option key={r} value={r}>{CONSOLE_ROLE[r][0]}</option>)}</Select></Field>
            </div>
            {form.role !== 'OWNER' && (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {groups.map((g) => (
                  <fieldset key={g} className="rounded-xl border border-line p-4">
                    <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-muted">{g}</legend>
                    <div className="space-y-2">
                      {data.permissions.filter((p) => p.group === g).map((p) => (
                        <label key={p.key} className="flex items-start gap-2.5 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[rgb(var(--brand))]" checked={form.permissions.includes(p.key)} onChange={(e) => setForm({ ...form, permissions: e.target.checked ? [...form.permissions, p.key] : form.permissions.filter((k) => k !== p.key) })} />{p.label}</label>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
            )}
            <p className="text-xs text-muted">{form.role === 'OWNER' ? 'An Owner can do everything here, including inviting other Owners.' : 'Being able to change something always includes seeing it, so the console adds what a permission needs.'}</p>
            <div className="flex gap-2"><button className="btn-primary" disabled={busy}>{form.id ? 'Save access' : 'Send invitation'}</button><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Cancel</button></div>
          </form>
        </Section>
      )}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data.admins.map((a) => {
          const mine = a.id === me.id;
          const locked = mine || (a.superAdmin && !me.superAdmin);
          return (
            <article key={a.id} className={clsx('card flex flex-col p-5', !a.active && 'opacity-75')}>
              <div className="flex items-start gap-3">
                <span className={clsx('con-ic h-11 w-11 shrink-0 text-sm font-bold', a.superAdmin ? 'con-violet' : a.role === 'OWNER' ? 'con-pink' : a.role === 'SUPPORT' ? 'con-teal' : 'con-blue')}>{a.superAdmin ? <Crown className="h-5 w-5" aria-hidden /> : a.name.slice(0, 2).toUpperCase()}</span>
                <div className="min-w-0 flex-1"><div className="truncate font-semibold">{a.name}{mine && <span className="font-normal text-muted"> (you)</span>}</div><div className="truncate text-xs text-muted" translate="no">{a.email}</div></div>
                <span className={clsx('chip', !a.active ? 'bg-sunken text-muted' : a.invited ? 'bg-warn/15 text-warn' : 'bg-ok/15 text-ok')}>{!a.active ? 'Inactive' : a.invited ? 'Invited' : 'Active'}</span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div><dt className="text-xs text-muted">Role</dt><dd className="font-medium">{CONSOLE_ROLE[a.role][0]}</dd></div>
                <div><dt className="text-xs text-muted">Signs in with</dt><dd className="font-medium">{a.superAdmin ? 'SampTrek account' : 'Console account'}</dd></div>
                <div><dt className="text-xs text-muted">Two-step sign-in</dt><dd className={clsx('flex items-center gap-1.5 font-medium', a.twoStep ? 'text-ok' : 'text-muted')}>{a.twoStep ? <ShieldCheck className="h-4 w-4" aria-hidden /> : <ShieldOff className="h-4 w-4" aria-hidden />}{a.twoStep ? 'On' : 'Off'}</dd></div>
                <div><dt className="text-xs text-muted">Last signed in</dt><dd className="font-medium">{ago(a.lastLoginAt)}</dd></div>
              </dl>
              {!locked && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  <button type="button" className="btn-ghost py-1.5 text-xs" onClick={() => { setLink(null); setForm({ id: a.id, name: a.name, email: a.email, role: a.role, permissions: a.permissions }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Pencil className="h-3.5 w-3.5" aria-hidden />Change access</button>
                  {!a.superAdmin && a.active && <button type="button" className="btn-ghost py-1.5 text-xs" disabled={busy} onClick={() => reset(a)}><KeyRound className="h-3.5 w-3.5" aria-hidden />New link</button>}
                  <button type="button" className={clsx(a.active ? 'btn-danger' : 'btn-ghost', 'py-1.5 text-xs')} disabled={busy} onClick={() => setActive(a)}>{a.active ? 'Deactivate' : 'Activate'}</button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </>
  );
}
