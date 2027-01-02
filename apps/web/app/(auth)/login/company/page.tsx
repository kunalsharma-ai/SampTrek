'use client';
import { ArrowRight, Building, Building2, Globe, LockKeyhole, MailCheck, Phone, User } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { AuthField } from '@/components/auth-field';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { Select } from '@/components/form/select';
import { LogoLoader } from '@/components/logo-loader';
import { LegalConsent, useSampConnectLegal } from '@/components/sampconnect-legal';
import { ErrorBox } from '@/components/ui';
import { get, post } from '@/lib/api';

type Step = { kind: 'none' } | { kind: 'link'; email: string; several: boolean } | { kind: 'register'; email: string; name: string; plans: { code: string; name: string }[] };

/** After "Continue with ..." (docs/COMPANY_SIGN_IN.md): prove an account with its password once, or register a new company. */
export default function CompanyStep() {
  const [step, setStep] = useState<Step | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [f, setF] = useState({ password: '', organization: '', companyName: '', contactName: '', phone: '', website: '', plan: '' });
  const legal = useSampConnectLegal();
  const [accepted, setAccepted] = useState<number | null>(null);
  useEffect(() => { get<Step>('/auth/company/step').then((s) => { setStep(s); if (s.kind === 'register') setF((x) => ({ ...x, contactName: s.name })); }).catch(setError); }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const send = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      const r = step?.kind === 'link'
        ? await post<{ home?: string; mfaRequired?: boolean }>('/auth/company/prove', { password: f.password, ...(f.organization ? { organization: f.organization } : {}) })
        : await post<{ home?: string; waiting?: boolean }>('/auth/company/register', { companyName: f.companyName, contactName: f.contactName, phone: f.phone || undefined, website: f.website || undefined, plan: f.plan || undefined, ...(legal ? { sampconnectTerms: legal.version } : {}) });
      if ('waiting' in r && r.waiting) setWaiting(true);
      else window.location.replace('mfaRequired' in r && r.mfaRequired ? '/login?step=code' : r.home ?? '/');
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const again = <Link href="/login" className="btn-ghost mt-4 inline-flex">Back to sign in</Link>;
  if (!step) return <AuthShell variant="login"><AuthCard>{error ? <><ErrorBox error={error} />{again}</> : <LogoLoader label="One moment" />}</AuthCard></AuthShell>;
  if (waiting) return (
    <AuthShell variant="register"><AuthCard className="text-center"><MailCheck className="mx-auto h-12 w-12 text-ok" aria-hidden /><h1 className="mt-3 text-2xl font-bold">You’re registered</h1><p className="mt-2 text-sm text-muted">We set up {f.companyName} and email you when it is ready. Then sign in with the same button as today.</p>{again}</AuthCard></AuthShell>
  );
  if (step.kind === 'none') return <AuthShell variant="login"><AuthCard><h1 className="text-xl font-bold">Start again</h1><p className="mt-2 text-sm text-muted">This sign-in took too long or was already used.</p>{again}</AuthCard></AuthShell>;
  return (
    <AuthShell variant={step.kind === 'link' ? 'login' : 'register'}>
      <AuthCard as="form" onSubmit={send} className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{step.kind === 'link' ? 'Connect your account' : 'Register your company'}</h1>
          <p className="mt-1 text-sm text-muted">{step.kind === 'link' ? <>There is a SampTrek account for <b translate="no">{step.email}</b>. Enter its password once. After that the button is enough.</> : <>There is no SampTrek account for <b translate="no">{step.email}</b> yet. Tell us about your company to get one.</>}</p>
        </div>
        <ErrorBox error={error} />
        {step.kind === 'link' ? (
          <>
            {step.several && <AuthField label="Organization (its short name)" icon={Building} required value={f.organization} onChange={set('organization')} />}
            <AuthField label="Password" icon={LockKeyhole} type="password" autoComplete="current-password" autoFocus required value={f.password} onChange={set('password')} extra={<Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">Forgot password?</Link>} />
          </>
        ) : (
          <>
            <AuthField label="Company name" icon={Building2} autoComplete="organization" autoFocus required minLength={2} maxLength={160} value={f.companyName} onChange={set('companyName')} />
            <AuthField label="Your name" icon={User} autoComplete="name" required minLength={2} maxLength={120} value={f.contactName} onChange={set('contactName')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <AuthField label="Phone (optional)" icon={Phone} type="tel" autoComplete="tel" maxLength={40} value={f.phone} onChange={set('phone')} />
              <AuthField label="Website (optional)" icon={Globe} maxLength={300} value={f.website} onChange={set('website')} />
            </div>
            {step.plans.length > 0 && <label className="block"><span className="label">Plan (optional)</span><Select className="input" value={f.plan} onChange={set('plan')}><option value="">Decide later</option>{step.plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></label>}
            {legal && <LegalConsent legal={legal} appName="SampTrek" checked={accepted === legal.version} onChange={(v) => setAccepted(v ? legal.version : null)} />}
          </>
        )}
        <button className="btn-primary h-11 w-full" disabled={busy || (step.kind === 'register' && (legal === undefined || (!!legal && accepted !== legal.version)))}>{busy ? 'One moment…' : step.kind === 'link' ? 'Connect and sign in' : 'Register'}<ArrowRight className="h-4 w-4" aria-hidden /></button>
        <p className="text-center text-sm"><Link href="/login" className="text-muted hover:text-ink">Use another account</Link></p>
      </AuthCard>
    </AuthShell>
  );
}
