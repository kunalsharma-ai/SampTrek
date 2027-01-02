'use client';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { CONSOLE_ROLE, useConsole } from '@/components/console/context';
import { ErrorBox, Field, PageHeader, Section } from '@/components/ui';
import { post } from '@/lib/api';

export default function ConsoleAccount() {
  const { me, reload } = useConsole()!;
  const [pw, setPw] = useState({ current: '', next: '', again: '' });
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [code, setCode] = useState('');
  const [offPassword, setOffPassword] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = (fn: () => Promise<void>) => async (e?: FormEvent) => { e?.preventDefault(); setError(null); setNote(null); try { await fn(); } catch (err) { setError(err); } };
  const change = run(async () => { await post('/console/me/password', { current: pw.current, next: pw.next }); setPw({ current: '', next: '', again: '' }); setNote('Password changed. Your other sessions were signed out.'); });
  const start = run(async () => setSetup(await post('/console/me/two-step/setup')));
  const enable = run(async () => { const r = await post<{ recoveryCodes: string[] }>('/console/me/two-step/enable', { code }); setRecovery(r.recoveryCodes); setSetup(null); setCode(''); reload(); });
  const disable = run(async () => { await post('/console/me/two-step/disable', { password: offPassword, code }); setOffPassword(''); setCode(''); setRecovery(null); setNote('Two-step sign-in is off.'); reload(); });
  const codeField = <Field label="6-digit code"><input className="input font-mono" inputMode="numeric" autoComplete="one-time-code" required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>;
  return (
    <>
      <PageHeader title="My account" subtitle={`${me.name} · ${me.email} · ${CONSOLE_ROLE[me.role][0]}`} />
      <div className="mb-4 space-y-3">
        {me.twoStep.required && !me.twoStep.on && <div className="rounded-xl bg-warn/10 p-4 text-sm text-warn">{me.superAdmin ? 'The console needs two-step sign-in. Turn it on in your SampTrek account, then open the console again.' : 'The console needs two-step sign-in. Turn it on here to continue.'}</div>}
        <ErrorBox error={error} />
        {note && <div className="rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">{note}</div>}
      </div>
      {me.superAdmin ? (
        <Section title="You sign in with your SampTrek account">
          <p className="text-sm text-muted">Your password and two-step sign-in are the ones of SampTrek, where two-step sign-in is {me.twoStep.on ? 'on' : 'off'}. If you stop being a Super Admin there, this console closes for you too.</p>
          <Link href="/account/security" className="btn-ghost mt-4">Open security in SampTrek</Link>
        </Section>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Section title="Password">
            <form onSubmit={change} className="space-y-4">
              <Field label="Current password"><input className="input" type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
              <Field label="New password" hint="At least 10 characters."><input className="input" type="password" autoComplete="new-password" required minLength={10} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
              <Field label="New password again" hint={pw.again && pw.again !== pw.next ? 'The two passwords are not the same.' : undefined}><input className="input" type="password" autoComplete="new-password" required value={pw.again} onChange={(e) => setPw({ ...pw, again: e.target.value })} /></Field>
              <button className="btn-primary" disabled={!pw.next || pw.next !== pw.again}>Change password</button>
            </form>
          </Section>
          <Section title="Two-step sign-in" actions={me.twoStep.on && <span className="chip bg-ok/15 text-ok"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />On</span>}>
            {recovery && (
              <div className="mb-4 rounded-xl bg-ok/10 p-4 text-sm" role="status"><p className="font-medium text-ok">Two-step sign-in is on. Save these recovery codes now; they are not shown again.</p><div className="mt-3 grid grid-cols-2 gap-1 font-mono text-sm" translate="no">{recovery.map((r) => <span key={r}>{r}</span>)}</div></div>
            )}
            {me.twoStep.on ? (me.twoStep.required ? <p className="text-sm text-muted">Everyone in the console must use it, so it cannot be turned off.</p> : (
              <form onSubmit={disable} className="space-y-4"><p className="text-sm text-muted">To turn it off, enter your password and a code from your app.</p><Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={offPassword} onChange={(e) => setOffPassword(e.target.value)} /></Field>{codeField}<button className="btn-danger">Turn off</button></form>
            )) : setup ? (
              <form onSubmit={enable} className="space-y-4">
                <p className="text-sm text-muted">Scan this with an authenticator app, then enter the code it shows.</p>
                <div className="w-44 rounded-xl bg-white p-2" role="img" aria-label="QR code for your authenticator app" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
                <p className="text-xs text-muted">Cannot scan? Enter this key: <span className="break-all font-mono text-ink" translate="no">{setup.secret}</span></p>
                {codeField}<button className="btn-primary" disabled={code.length !== 6}>Turn on</button>
              </form>
            ) : <><p className="text-sm text-muted">A code from your phone as well as your password. We recommend it for everyone here.</p><button type="button" className="btn-primary mt-4" onClick={() => start()}>Set up two-step sign-in</button></>}
          </Section>
        </div>
      )}
    </>
  );
}
