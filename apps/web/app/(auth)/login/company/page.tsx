'use client';
import { ArrowRight, Building2, LockKeyhole, UserX } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { AuthField } from '@/components/auth-field';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { LogoLoader } from '@/components/logo-loader';
import { ErrorBox } from '@/components/ui';
import { get, post } from '@/lib/api';

interface Account { id: string; organization: string; name: string; password: boolean }
type Step = { kind: 'none' } | { kind: 'unknown'; email: string; registerUrl: string } | { kind: 'accounts'; email: string | null; accounts: Account[] };

/** After "Continue with Sampledge account" (docs/COMPANY_SIGN_IN.md): choose an account, prove it once, or hear that there is none. */
export default function CompanyStep() {
  const [step, setStep] = useState<Step | null>(null);
  const [chosen, setChosen] = useState<Account | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get<Step>('/auth/company/step').then((s) => { setStep(s); if (s.kind === 'accounts' && s.accounts.length === 1) setChosen(s.accounts[0]!); }).catch(setError); }, []);
  const open = async (a: Account, secret?: string) => {
    setError(null); setBusy(true);
    try {
      const r = await post<{ home?: string; mfaRequired?: boolean }>('/auth/company/choose', { account: a.id, ...(secret ? { password: secret } : {}) });
      window.location.replace(r.mfaRequired ? '/login?step=code' : r.home ?? '/');
    } catch (e) { setError(e); setBusy(false); }
  };
  const back = <Link href="/login" className="btn-ghost h-11 w-full">Back to sign in</Link>;
  if (!step) return <AuthShell variant="login"><AuthCard className="space-y-4">{error ? <><ErrorBox error={error} />{back}</> : <LogoLoader label="One moment" />}</AuthCard></AuthShell>;
  if (step.kind === 'none' || (step.kind === 'accounts' && !step.accounts.length)) return <AuthShell variant="login"><AuthCard className="space-y-4"><div><h1 className="text-2xl font-bold tracking-tight">Start again</h1><p className="mt-1 text-sm text-muted">This sign-in took too long or was already used.</p></div>{back}</AuthCard></AuthShell>;
  if (step.kind === 'unknown') return (
    <AuthShell variant="login"><AuthCard className="space-y-4">
      <UserX className="h-10 w-10 text-brand" aria-hidden />
      <div><h1 className="text-2xl font-bold tracking-tight">You have no access to SampTrek yet</h1><p className="mt-1 text-sm text-muted">You are signed in as <b translate="no">{step.email}</b>. Register for SampTrek with this Sampledge account, or ask your company’s admin to add this email address.</p></div>
      <a href={step.registerUrl} className="btn-primary h-11 w-full">Register for SampTrek<ArrowRight className="h-4 w-4" aria-hidden /></a>
      {back}
    </AuthCard></AuthShell>
  );
  const pick = (a: Account) => { setError(null); setPassword(''); if (a.password) setChosen(a); else void open(a); };
  if (!chosen) return (
    <AuthShell variant="login"><AuthCard className="space-y-4">
      <div><h1 className="text-2xl font-bold tracking-tight">Choose a company</h1><p className="mt-1 text-sm text-muted">Your Sampledge account opens SampTrek for more than one company.</p></div>
      <ErrorBox error={error} />
      <ul className="grid gap-2">{step.accounts.map((a) => (
        <li key={a.id}><button type="button" disabled={busy} onClick={() => pick(a)} className="btn-ghost lift flex min-h-[3.25rem] w-full items-center gap-3 text-left" data-account={a.organization}>
          <Building2 className="h-5 w-5 shrink-0 text-brand" aria-hidden /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{a.organization}</span><span className="block truncate text-xs text-muted">{a.name}{a.password ? ' · asks for the password once' : ''}</span></span><ArrowRight className="h-4 w-4 shrink-0" aria-hidden />
        </button></li>))}</ul>
      {back}
    </AuthCard></AuthShell>
  );
  return (
    <AuthShell variant="login">
      <AuthCard as="form" onSubmit={(e: FormEvent) => { e.preventDefault(); void open(chosen, password); }} className="space-y-4">
        <div><h1 className="text-2xl font-bold tracking-tight">Connect your account</h1><p className="mt-1 text-sm text-muted">At <span translate="no">{chosen.organization}</span> there is a SampTrek account for <b translate="no">{step.email}</b>. Enter its SampTrek password once. After that your Sampledge account is enough.</p></div>
        <ErrorBox error={error} />
        <AuthField label="SampTrek password" icon={LockKeyhole} type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} extra={<Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">Forgot password?</Link>} />
        <button className="btn-primary h-11 w-full" disabled={busy}>{busy ? 'One moment…' : 'Connect and sign in'}<ArrowRight className="h-4 w-4" aria-hidden /></button>
        {step.accounts.length > 1 ? <button type="button" className="w-full text-center text-sm text-muted hover:text-ink" onClick={() => setChosen(null)}>Choose another company</button> : <p className="text-center text-sm"><Link href="/login" className="text-muted hover:text-ink">Sign in another way</Link></p>}
      </AuthCard>
    </AuthShell>
  );
}
