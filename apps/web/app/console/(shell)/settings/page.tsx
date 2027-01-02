'use client';
import clsx from 'clsx';
import { CheckCircle2, Send, XCircle } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { CompanySignIn } from '@/components/console/company-sign-in';
import { useConsole } from '@/components/console/context';
import { Select } from '@/components/form/select';
import { ErrorBox, Field, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { ago } from '@/lib/super-admin';

interface Settings { support: { ticketsOpen: boolean; enquiriesOpen: boolean; notifyEmail: string | null }; security: { twoStepRequired: boolean; sessionHours: number } }
type Security = 'tls' | 'starttls' | 'none';
interface EmailStatus {
  version: string; configured: boolean; host: string | null; port: number | null; security: Security | null; username: string | null; hasPassword: boolean;
  fromName: string | null; fromEmail: string | null; replyTo: string | null;
  automatic: { key: string; label: string; description: string; enabled: boolean }[];
  lastTest: { at: string; ok: boolean; message: string } | null;
  recent: { at: string; label: string; to: string; status: 'queued' | 'sent' | 'failed' | 'skipped'; detail: string | null }[];
}
const SENT: Record<EmailStatus['recent'][number]['status'], [string, string]> = { sent: ['Sent', 'bg-ok/15 text-ok'], queued: ['Trying again', 'bg-info/15 text-info'], failed: ['Not sent', 'bg-bad/15 text-bad'], skipped: ['Skipped', 'bg-sunken text-muted'] };

export default function SettingsPage() {
  const { me, can } = useConsole()!;
  const [s, setS] = useState<Settings | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Settings>('/console/settings').then(setS).catch(setError), []);
  useEffect(() => { void load(); }, [load]);
  const save = async (part: 'support' | 'security', b: object) => { setError(null); setNote(null); try { await api(`/console/settings/${part}`, { method: 'PUT', json: b }); setNote('Saved.'); } catch (e) { setError(e); } await load(); };
  if (!s) return error ? <ErrorBox error={error} /> : <Loading />;
  return (
    <>
      <PageHeader title="Settings" subtitle="Email, client sign-in, support and sign-in rules for SampTrek as a whole." />
      <div className="mb-4 space-y-3"><ErrorBox error={error} />{note && <div className="rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">{note}</div>}</div>
      <div className="space-y-6">
        <EmailSettings />
        <CompanySignIn />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Section title="Support">
            <div className="space-y-5">
              <Row label="Support tickets" about="Clients can write to you from Help & Support in SampTrek." checked={s.support.ticketsOpen} onChange={(v) => save('support', { ticketsOpen: v })} />
              <Row label="Contact form on the website" about="Visitors can send an enquiry from the public Help & Support page." checked={s.support.enquiriesOpen} onChange={(v) => save('support', { enquiriesOpen: v })} />
              <Field label="Tell this address about new tickets and enquiries" hint="Leave empty for no email. Saved when you leave the box."><input className="input" type="email" defaultValue={s.support.notifyEmail ?? ''} placeholder="support@yourcompany.com" onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== s.support.notifyEmail) void save('support', { notifyEmail: v }); }} /></Field>
            </div>
          </Section>
          <Section title="Sign-in to this console">
            <div className="space-y-5">
              <Row label="Two-step sign-in for everyone" about={me.owner ? 'Nobody can use the console without it. Turn it on for yourself first.' : 'Only an Owner can change this.'} checked={s.security.twoStepRequired} disabled={!me.owner} onChange={(v) => save('security', { twoStepRequired: v })} />
              <Field label="Sign out after"><Select className="input" disabled={!me.owner} value={s.security.sessionHours} onChange={(e) => save('security', { sessionHours: Number(e.target.value) })}>{[...new Set([1, 4, 8, 12, 24, s.security.sessionHours])].sort((a, b) => a - b).map((h) => <option key={h} value={h}>{h} {h === 1 ? 'hour' : 'hours'}</option>)}</Select></Field>
            </div>
          </Section>
        </div>
        {can('clients.view') && <p className="text-sm text-muted">Registration, the default plan and the free trial are under <Link href="/console/registrations" className="text-brand hover:underline">Registrations</Link>.</p>}
      </div>
    </>
  );
}

function Row({ label, about, checked, disabled, onChange }: { label: string; about: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4"><div><div className="text-sm font-medium">{label}</div><div className="text-xs text-muted">{about}</div></div><span className={clsx(disabled && 'pointer-events-none opacity-60')} inert={disabled}><Toggle label={label} checked={checked} onChange={onChange} /></span></div>
  );
}

interface EmailForm { host: string; port: string; security: 'tls' | 'starttls'; username: string; password: string; fromName: string; fromEmail: string; replyTo: string; automatic: Record<string, boolean> }
const formOf = (s: EmailStatus): EmailForm => ({
  host: s.host ?? '', port: String(s.port ?? 465), security: s.security === 'tls' || s.security === null ? 'tls' : 'starttls', username: s.username ?? '', password: '', fromName: s.fromName ?? 'SampTrek', fromEmail: s.fromEmail ?? '', replyTo: s.replyTo ?? '',
  automatic: Object.fromEntries(s.automatic.map((a) => [a.key, a.enabled])),
});

/** SampTrek's own mail server: the same settings as the running organisation's Settings → Integrations, and as the Master Console. */
function EmailSettings() {
  const { me } = useConsole()!;
  const [s, setS] = useState<EmailStatus | null>(null);
  const [f, setF] = useState<EmailForm | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [to, setTo] = useState(me.email);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const show = (x: EmailStatus) => { setS(x); setF(formOf(x)); };
  useEffect(() => { get<EmailStatus>('/console/settings/email').then(show).catch(setError); }, []);
  if (!s || !f) return error ? <ErrorBox error={error} /> : <Loading />;
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(null); setNote(null); setFields({}); try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); } };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ outcome: string; message?: string; fields?: Record<string, string>; status: EmailStatus }>('/console/settings/email', { method: 'PUT', json: { baseVersion: s.version, settings: { ...f, port: Number(f.port), username: f.username.trim() || null, password: f.password || undefined, replyTo: f.replyTo.trim() || null } } });
      if (r.outcome === 'refused') { setS(r.status); setFields(r.fields ?? {}); } else show(r.status);
      setNote({ ok: r.outcome === 'applied', text: r.outcome === 'applied' ? 'Saved. Send a test to check it.' : r.message ?? 'Not saved.' });
    });
  };
  const test = () => run(async () => { const r = await post<{ ok: boolean; message: string; status: EmailStatus }>('/console/settings/email/test', { to }); setS(r.status); setNote({ ok: r.ok, text: r.ok ? `${r.message}. Look in the inbox of ${to}.` : r.message }); });
  const set = (k: keyof EmailForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const wrong = (k: string) => fields[k] && <span className="mt-1 block text-xs text-bad">{fields[k]}</span>;
  return (
    <Section title="Email (SMTP)" actions={<span className={clsx('chip', s.configured ? 'bg-ok/15 text-ok' : 'bg-warn/15 text-warn')}>{s.configured ? 'Set up' : 'Not set up: no email is sent'}</span>}>
      <p className="mb-4 max-w-3xl text-sm text-muted">The mail server SampTrek sends its own email with: invitations, tickets and alerts. Organisations that set up their own mail server keep using theirs.</p>
      <form onSubmit={save} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Mail server"><input className="input" required placeholder="smtppro.zoho.in" value={f.host} onChange={set('host')} />{wrong('host')}</Field>
          <Field label="Connection"><Select className="input" value={f.security} onChange={(e) => { const security = e.target.value as 'tls' | 'starttls'; setF({ ...f, security, port: security === 'tls' ? '465' : '587' }); }}><option value="tls">TLS, port 465</option><option value="starttls">STARTTLS, port 587</option></Select>{wrong('security') || wrong('port')}</Field>
          <Field label="Mailbox (user name)"><input className="input" required type="email" autoComplete="off" value={f.username} onChange={set('username')} />{wrong('username')}</Field>
          <Field label="Password" hint={s.hasPassword ? 'Saved. Leave empty to keep it.' : 'For Zoho and Gmail, use an app password.'}><input className="input" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />{wrong('password')}</Field>
          <Field label="Sender name"><input className="input" required maxLength={100} value={f.fromName} onChange={set('fromName')} /></Field>
          <Field label="Sender address"><input className="input" required type="email" value={f.fromEmail} onChange={set('fromEmail')} /></Field>
          <Field label="Answers go to" hint="Empty: the sender address."><input className="input" type="email" value={f.replyTo} onChange={set('replyTo')} /></Field>
        </div>
        {s.automatic.map((a) => <div key={a.key} className="rounded-xl bg-sunken p-4"><Row label={a.label} about={a.description} checked={f.automatic[a.key] ?? a.enabled} onChange={(v) => setF({ ...f, automatic: { ...f.automatic, [a.key]: v } })} /></div>)}
        <ErrorBox error={error} />
        {note && <div role="status" className={clsx('flex items-center gap-2 rounded-lg p-3 text-sm', note.ok ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')}>{note.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <XCircle className="h-4 w-4 shrink-0" aria-hidden />}{note.text}</div>}
        <div className="flex flex-wrap items-end gap-3">
          <button className="btn-primary" disabled={busy}>Save email settings</button>
          {s.configured && <div className="ml-auto flex flex-wrap items-end gap-2"><Field label="Send a test to"><input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} /></Field><button type="button" className="btn-ghost" disabled={busy || !to} onClick={test}><Send className="h-4 w-4" aria-hidden />Send test</button></div>}
        </div>
        {s.lastTest && <p className="text-xs text-muted">Last test {ago(s.lastTest.at).toLowerCase()}: {s.lastTest.message}</p>}
      </form>
      {s.recent.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          <h3 className="mb-2 text-sm font-semibold">Latest automatic emails</h3>
          <ul className="divide-y divide-line text-sm">{s.recent.map((r, i) => <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"><span className={clsx('chip', SENT[r.status][1])}>{SENT[r.status][0]}</span><span className="min-w-0 truncate font-medium">{r.to}</span><span className="text-xs text-muted">{r.detail ?? r.label}</span><span className="ml-auto text-xs text-muted">{ago(r.at)}</span></li>)}</ul>
        </div>
      )}
    </Section>
  );
}
