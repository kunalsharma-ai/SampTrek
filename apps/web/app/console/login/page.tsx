'use client';
import { Crown, LockKeyhole, Mail } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { AuthField } from '@/components/auth-field';
import { ConsoleFrame } from '@/components/console/frame';
import { ErrorBox } from '@/components/ui';
import { ApiError, post } from '@/lib/api';

/** Sign-in of the Console Admin: a Super Admin continues with their SampTrek session, anyone else uses their console account. */
export default function ConsoleLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [needSession, setNeedSession] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null); setNeedSession(false);
    try { await fn(); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  const enter = () => { window.location.href = '/console'; };
  const superAdmin = () => run(async () => {
    try { await post('/super-admin/console/open'); enter(); } catch (e) {
      if (e instanceof ApiError && e.status === 401) setNeedSession(true); else throw e;
    }
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (step) { await post('/console/login/code', { token: step, ...(recovery ? { recoveryCode: code } : { code }) }); return enter(); }
      const r = await post<{ codeRequired?: boolean; token?: string }>('/console/login', { email, password });
      if (r.codeRequired && r.token) { setStep(r.token); setCode(''); } else enter();
    });
  };
  return (
    <ConsoleFrame>
      <h1 className="text-2xl font-bold tracking-tight">{step ? 'Enter your code' : 'Sign in to the console'}</h1>
      <p className="mt-1 text-sm text-muted">{step ? (recovery ? 'Enter one of the recovery codes you saved. Each works once.' : 'Open your authenticator app and enter the 6-digit code.') : 'Super Admins of SampTrek use the account they already have.'}</p>
      <div className="mt-5 space-y-4">
        <ErrorBox error={error} />
        {needSession && <p role="status" className="rounded-xl bg-info/10 p-3 text-sm text-info">You are not signed in to SampTrek in this browser. <Link href="/login" className="font-semibold underline">Sign in to SampTrek</Link>, then open Super Admin and press “Open Console Admin”.</p>}
        {!step && (
          <>
            <button type="button" className="btn-primary h-12 w-full text-[15px]" disabled={busy} onClick={superAdmin}><Crown className="h-4 w-4" aria-hidden />Continue as SampTrek Super Admin</button>
            <div className="flex items-center gap-3 text-xs text-muted"><span className="h-px flex-1 bg-line" />or with a console account<span className="h-px flex-1 bg-line" /></div>
          </>
        )}
        <form onSubmit={submit} className="space-y-4">
          {step ? (
            <>
              <label className="block"><span className="label">{recovery ? 'Recovery code' : 'Code'}</span>
                <input key={String(recovery)} className="input h-12 text-center font-mono text-xl" autoFocus required autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'} maxLength={recovery ? 40 : 6} value={code} onChange={(e) => setCode(recovery ? e.target.value : e.target.value.replace(/\D/g, ''))} /></label>
              <button className="btn-primary h-11 w-full" disabled={busy || (!recovery && code.length !== 6)}>{busy ? 'Checking…' : 'Continue'}</button>
              <div className="flex justify-between text-sm">
                <button type="button" className="text-brand hover:underline" onClick={() => { setRecovery(!recovery); setCode(''); setError(null); }}>{recovery ? 'Use the app code' : 'Use a recovery code'}</button>
                <button type="button" className="text-muted hover:text-ink" onClick={() => { setStep(null); setPassword(''); setError(null); }}>Back</button>
              </div>
            </>
          ) : (
            <>
              <AuthField label="Email" icon={Mail} type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
              <AuthField label="Password" icon={LockKeyhole} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <button className="btn-ghost h-11 w-full" disabled={busy}>{busy ? 'One moment…' : 'Sign in'}</button>
              <p className="text-center text-xs text-muted">Lost your password? An Owner of the console can send you a new link.</p>
            </>
          )}
        </form>
      </div>
    </ConsoleFrame>
  );
}
