'use client';
import clsx from 'clsx';
import { CheckCircle2, Plus, ShieldQuestion, Trash2, XCircle } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { CopyIcon } from '@/components/copy';
import { Select } from '@/components/form/select';
import { ErrorBox, Field, Loading, Section, Toggle } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { ago } from '@/lib/super-admin';

type NewAccounts = 'off' | 'approval' | 'create';
interface Status {
  version: string; live: boolean; enabled: boolean; issuer: string | null; clientId: string | null; hasSecret: boolean; buttons: { id: string; name: string }[]; newAccounts: NewAccounts;
  newAccountChoices: { value: NewAccounts; label: string; description: string }[]; redirectUris: string[]; lastTest: { at: string; ok: boolean; message: string } | null;
  recent: { at: string; email: string | null; button: string | null; result: 'signed-in' | 'account-created' | 'approval-requested' | 'refused'; detail: string | null }[];
}
interface Form { enabled: boolean; issuer: string; clientId: string; clientSecret: string; buttons: { id: string; name: string }[]; newAccounts: NewAccounts }
const formOf = (s: Status): Form => ({ enabled: s.enabled, issuer: s.issuer ?? '', clientId: s.clientId ?? '', clientSecret: '', buttons: s.buttons, newAccounts: s.newAccounts });
const RESULT: Record<Status['recent'][number]['result'], [string, string]> = { 'signed-in': ['Signed in', 'bg-ok/15 text-ok'], 'account-created': ['New account', 'bg-ok/15 text-ok'], 'approval-requested': ['Registered', 'bg-info/15 text-info'], refused: ['Refused', 'bg-bad/15 text-bad'] };

/** The company's own OpenID Connect server (docs/COMPANY_SIGN_IN.md): the same settings as in the Master Samp Console. */
export function CompanySignIn() {
  const [s, setS] = useState<Status | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<Status>('/console/settings/oidc').then((x) => { setS(x); setF(formOf(x)); }).catch(setError); }, []);
  if (!s || !f) return error ? <ErrorBox error={error} /> : <Loading />;
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(null); setNote(null); setFields({}); try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); } };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ outcome: string; message?: string; fields?: Record<string, string>; status: Status }>('/console/settings/oidc', { method: 'PUT', json: { baseVersion: s.version, settings: { ...f, issuer: f.issuer.trim(), clientId: f.clientId.trim(), clientSecret: f.clientSecret || undefined } } });
      setS(r.status);
      if (r.outcome === 'refused') setFields(r.fields ?? {}); else setF(formOf(r.status));
      setNote({ ok: r.outcome === 'applied', text: r.outcome === 'applied' ? 'Saved. Test the connection to check it.' : r.message ?? 'Not saved.' });
    });
  };
  const test = () => run(async () => { const r = await post<{ ok: boolean; message: string; status: Status }>('/console/settings/oidc/test', {}); setS(r.status); setNote({ ok: r.ok, text: r.message }); });
  const button = (i: number, b: Partial<Form['buttons'][number]>) => setF({ ...f, buttons: f.buttons.map((x, j) => (j === i ? { ...x, ...b } : x)) });
  const wrong = (k: string) => fields[k] && <span className="mt-1 block text-xs text-bad">{fields[k]}</span>;
  return (
    <Section title="Sign-in for clients (OIDC)" actions={<span className={clsx('chip', s.live ? 'bg-ok/15 text-ok' : 'bg-sunken text-muted')}>{s.live ? 'Shown on the sign-in page' : 'Off'}</span>}>
      <p className="mb-4 max-w-3xl text-sm text-muted">“Continue with …” buttons on SampTrek’s sign-in page, through your company’s own OpenID Connect server. Passwords, and the Google, Microsoft or Zoho sign-in of each organisation, keep working.</p>
      <form onSubmit={save} className="space-y-5">
        <div className="flex items-center justify-between gap-4 rounded-xl bg-sunken p-4"><div><div className="text-sm font-medium">Show the buttons</div><div className="text-xs text-muted">Switching it off also stops sign-ins that are under way.</div></div><Toggle label="Show the buttons" checked={f.enabled} onChange={(enabled) => setF({ ...f, enabled })} /></div>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Server address (issuer)"><input className="input" type="url" required placeholder="https://login.yourcompany.com/realms/main" value={f.issuer} onChange={(e) => setF({ ...f, issuer: e.target.value })} />{wrong('issuer')}</Field>
          <Field label="Client ID"><input className="input" required autoComplete="off" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} />{wrong('clientId')}</Field>
          <Field label="Client secret" hint={s.hasSecret ? 'Saved. Leave empty to keep it.' : undefined}><input className="input" type="password" autoComplete="new-password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} />{wrong('clientSecret')}</Field>
        </div>
        <div>
          <div className="text-sm font-medium">Buttons</div><p className="text-xs text-muted">The short name of each provider on your server, such as google, and the name people see. Without any there is one button for your company account.</p>
          <div className="mt-2 space-y-2">
            {f.buttons.map((b, i) => <div key={i} className="flex flex-wrap items-center gap-2"><input className="input w-40 flex-1 font-mono" aria-label="Short name on the server" placeholder="google" required pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{0,63}" value={b.id} onChange={(e) => button(i, { id: e.target.value })} /><input className="input w-40 flex-1" aria-label="Name people see" placeholder="Google" required maxLength={40} value={b.name} onChange={(e) => button(i, { name: e.target.value })} /><button type="button" className="btn-ghost px-3" aria-label={`Remove ${b.name || 'button'}`} onClick={() => setF({ ...f, buttons: f.buttons.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" aria-hidden /></button></div>)}
            {f.buttons.length < 12 && <button type="button" className="btn-ghost py-1.5 text-xs" onClick={() => setF({ ...f, buttons: [...f.buttons, { id: '', name: '' }] })}><Plus className="h-3.5 w-3.5" aria-hidden />Add a button</button>}
          </div>
        </div>
        <Field label="Someone without a SampTrek account" hint={s.newAccountChoices.find((c) => c.value === f.newAccounts)?.description}><Select className="input max-w-md" value={f.newAccounts} onChange={(e) => setF({ ...f, newAccounts: e.target.value as NewAccounts })}>{s.newAccountChoices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>{wrong('newAccounts')}</Field>
        <div className="text-sm"><div className="font-medium">Enter this address on your server as the redirect URI</div>{s.redirectUris.map((u) => <div key={u} className="mt-1 flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 font-mono text-xs"><span className="min-w-0 flex-1 break-all">{u}</span><CopyIcon text={u} label="address" /></div>)}</div>
        <ErrorBox error={error} />
        {note && <div role="status" className={clsx('flex items-center gap-2 rounded-lg p-3 text-sm', note.ok ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')}>{note.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <XCircle className="h-4 w-4 shrink-0" aria-hidden />}{note.text}</div>}
        <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled={busy}>Save sign-in settings</button>{s.hasSecret && <button type="button" className="btn-ghost" disabled={busy} onClick={test}><ShieldQuestion className="h-4 w-4" aria-hidden />Test the connection</button>}</div>
        {s.lastTest && <p className="text-xs text-muted">Last test {ago(s.lastTest.at).toLowerCase()}: {s.lastTest.message}</p>}
      </form>
      {s.recent.length > 0 && (
        <div className="mt-6 border-t border-line pt-4"><h3 className="mb-2 text-sm font-semibold">Newest sign-ins</h3>
          <ul className="divide-y divide-line text-sm">{s.recent.map((r, i) => <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"><span className={clsx('chip', RESULT[r.result][1])}>{RESULT[r.result][0]}</span><span className="min-w-0 truncate font-medium">{r.email ?? 'Unknown person'}</span><span className="text-xs text-muted">{r.detail}</span><span className="ml-auto text-xs text-muted">{ago(r.at)}</span></li>)}</ul></div>
      )}
    </Section>
  );
}
