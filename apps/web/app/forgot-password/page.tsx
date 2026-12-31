'use client';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { AuthField, EMAIL_RE } from '@/components/auth-field';
import clsx from 'clsx';
import { ArrowLeft, Building, Mail, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { BrandLogo, useBrandedPage } from '@/components/brand-mark';
import { FormEvent, useState } from 'react';
import { ErrorBox } from '@/components/ui';
import { post } from '@/lib/api';

export default function ForgotPasswordPage() {
  const brand = useBrandedPage();
  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [organization, setOrganization] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [shaking, setShaking] = useState(false);
  const ok = EMAIL_RE.test(email.trim());
  const state = !touched && !email ? 'idle' : ok ? 'ok' : touched ? 'bad' : 'idle';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!ok) { setShaking(true); setTimeout(() => setShaking(false), 500); return; }
    setBusy(true);
    setError(null);
    try {
      // The answer is the same whether or not the address has an account, so nobody can test addresses here.
      const r = await post<{ message: string }>('/auth/password/forgot', { email: email.trim(), ...(organization.trim() ? { organization: organization.trim() } : {}) });
      setDone(r.message);
    } catch (err) { setError(err instanceof TypeError ? new Error('Can’t reach SampTrek. Check your internet connection and try again.') : err); } finally { setBusy(false); }
  }

  return (
    <AuthShell variant="reset">
      <AuthCard as="form" onSubmit={submit} noValidate className={clsx('space-y-4', shaking && 'shake')}>
        <div>
          {brand && <BrandLogo brand={brand} />}
          <h1 className="mt-2 text-2xl font-bold tracking-tight">{done ? 'Check your inbox' : 'Reset your password'}</h1>
          <p className="mt-1 text-sm text-muted">{done ? 'If that address has an account, a reset link is on its way.' : 'Enter the email you sign in with. We’ll send a link to choose a new password.'}</p>
        </div>
        <ErrorBox error={error} />
        {done ? (
          <div className="field-msg rounded-2xl bg-ok/10 p-4 text-sm text-ok" role="status">
            <MailCheck className="pop-in mb-2 h-8 w-8" aria-hidden />
            <p>{done} Check your spam folder if it doesn&rsquo;t arrive in a few minutes.</p>
          </div>
        ) : (
          <>
            <AuthField label="Email" icon={Mail} type="email" autoComplete="username" autoFocus value={email} placeholder="name@company.com"
              onChange={(e) => setEmail(e.target.value)} onBlur={() => setTouched(true)} state={state}
              message={state === 'bad' ? (email ? 'That doesn’t look like an email address (name@company.com).' : 'Enter your email address.') : undefined} />
            <details className="text-sm text-muted">
              <summary className="cursor-pointer select-none text-xs hover:text-ink">Several organizations?</summary>
              <div className="relative mt-2"><Building className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden /><input className="input pl-10" placeholder="organization slug" aria-label="Organization" value={organization} onChange={(e) => setOrganization(e.target.value)} /></div>
            </details>
            <button className="btn-primary shine-btn h-11 w-full" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
          </>
        )}
        <Link href="/login" className="flex items-center justify-center gap-1.5 text-sm font-medium text-brand hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Back to sign in</Link>
      </AuthCard>
    </AuthShell>
  );
}
