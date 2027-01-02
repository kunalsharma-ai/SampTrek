'use client';
import { LockKeyhole } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { AuthField } from '@/components/auth-field';
import { ConsoleFrame } from '@/components/console/frame';
import { ErrorBox } from '@/components/ui';
import { post } from '@/lib/api';

/** Where the one-time link of an invited console admin leads. The token is after the #, so no server log keeps it. */
export default function ConsoleWelcome() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setToken(window.location.hash.slice(1)); window.history.replaceState(null, '', window.location.pathname); }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try { await post('/console/accept-invite', { token, password }); window.location.href = '/console'; } catch (err) { setError(err); setBusy(false); }
  };
  const differs = !!again && again !== password;
  return (
    <ConsoleFrame>
      <h1 className="text-2xl font-bold tracking-tight">Choose your password</h1>
      <p className="mt-1 text-sm text-muted">This password is only for the SampTrek Console Admin. Use at least 10 characters.</p>
      {token === '' ? <div className="mt-5"><ErrorBox error={new Error('This address has no link in it. Open the link from your invitation again.')} /></div> : (
        <form onSubmit={submit} className="mt-5 space-y-4">
          <ErrorBox error={error} />
          <AuthField label="Password" icon={LockKeyhole} type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} />
          <AuthField label="The same password again" icon={LockKeyhole} type="password" autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} state={differs ? 'bad' : 'idle'} message={differs ? 'The two passwords are not the same.' : undefined} />
          <button className="btn-primary h-11 w-full" disabled={busy || !token || !password || again !== password}>{busy ? 'Opening…' : 'Save and open the console'}</button>
        </form>
      )}
    </ConsoleFrame>
  );
}
