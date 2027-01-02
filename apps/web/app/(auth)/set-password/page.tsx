'use client';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { AuthField } from '@/components/auth-field';
import { LockKeyhole } from 'lucide-react';
import Link from 'next/link';
import { BrandLogo, useBrandedPage } from '@/components/brand-mark';
import { FormEvent, useEffect, useState } from 'react';
import { passwordProblems, PasswordRules } from '@/components/account/password-rules';
import { ErrorBox, Loading } from '@/components/ui';
import { get, post } from '@/lib/api';

interface Info { purpose: 'invite' | 'reset'; name: string; email: string; organization: string; mfa: boolean }

/** Opened from an invitation or password-reset email. */
export default function SetPasswordPage() {
  const brand = useBrandedPage();
  const appName = brand?.appName ?? 'SampTrek';
  const [token, setToken] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // An invitation can also be accepted with a Sampledge account (docs/COMPANY_SIGN_IN.md), on SampTrek's own address.
  const [sampledge, setSampledge] = useState(false);
  const accept = async () => {
    setBusy(true); setError(null);
    try { window.location.assign((await post<{ url: string }>('/auth/company/invitation', { token })).url); } catch (err) { setError(err); setBusy(false); }
  };

  useEffect(() => {
    get<{ buttons: unknown[] }>('/auth/company/options').then((o) => setSampledge(o.buttons.length > 0)).catch(() => undefined);
    const t = new URLSearchParams(window.location.search).get('token') ?? '';
    // Keep the secret out of the address bar and browser history.
    window.history.replaceState(null, '', '/set-password');
    setToken(t);
    get<Info>(`/auth/password/token?token=${encodeURIComponent(t)}`).then(setInfo).catch(setError);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ email: string }>('/auth/password/set', { token, password });
      window.location.href = `/login?password=${info?.purpose === 'invite' ? 'welcome' : 'reset'}&email=${encodeURIComponent(r.email)}`;
    } catch (err) { setError(err); setBusy(false); }
  }

  const ok = passwordProblems(password, confirm).every((r) => r.ok);
  return (
    <AuthShell variant="reset">
      <AuthCard as="form" onSubmit={submit} className="space-y-4">
        <div>
          {brand && <BrandLogo brand={brand} />}
          <h1 className="mt-2 text-2xl font-bold tracking-tight">{info?.purpose === 'invite' ? `Welcome to ${appName}` : 'Choose a new password'}</h1>
          {info && <p className="mt-1 text-sm text-muted">{info.purpose === 'invite' ? `Hi ${info.name}, choose a password for ${info.email} in ${info.organization.replace(/\.$/, '')}.` : `For ${info.email} in ${info.organization.replace(/\.$/, '')}. You'll be signed out everywhere else.`}</p>}
        </div>
        <ErrorBox error={error} />
        {!token || (!info && !error) ? <Loading /> : !info ? (
          <Link href="/forgot-password" className="btn-primary w-full">Ask for a new link</Link>
        ) : (
          <>
            {info.purpose === 'invite' && sampledge && (!brand || brand.default) && (
              <>
                <button type="button" className="btn-primary h-11 w-full" disabled={busy} onClick={accept}>Continue with Sampledge account</button>
                <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-muted"><span className="h-px flex-1 bg-line" />or choose a password<span className="h-px flex-1 bg-line" /></div>
              </>
            )}
            <input type="email" autoComplete="username" value={info.email} readOnly hidden />
            <AuthField label="New password" icon={LockKeyhole} type="password" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required
              state={!password ? 'idle' : passwordProblems(password, password).every((r) => r.ok) ? 'ok' : 'idle'} />
            <AuthField label="Type it again" icon={LockKeyhole} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required
              state={!confirm ? 'idle' : confirm === password ? 'ok' : 'bad'} message={confirm && confirm !== password ? 'The two passwords don’t match yet.' : confirm ? 'Passwords match.' : undefined} />
            <PasswordRules password={password} confirm={confirm} />
            <button className="btn-primary shine-btn h-11 w-full" disabled={busy || !ok}>{busy ? 'Saving…' : info.purpose === 'invite' ? 'Set password and continue' : 'Save new password'}</button>
            {info.mfa && <p className="text-xs text-muted">You&rsquo;ll still enter the code from your authenticator app when you sign in.</p>}
          </>
        )}
      </AuthCard>
    </AuthShell>
  );
}
