'use client';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { AuthField, EMAIL_RE, type FieldState } from '@/components/auth-field';
import { markIntroPending } from '@/components/shell/cinematic-intro';
import clsx from 'clsx';
import { ArrowRight, Building, LockKeyhole, Mail } from 'lucide-react';
import Link from 'next/link';
import { BrandLogo, useBrandedPage } from '@/components/brand-mark';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { LegalLoginNote, useSampConnectLegal } from '@/components/sampconnect-legal';
import { ErrorBox } from '@/components/ui';
import { API_URL, ApiError, get, post, switchedOff } from '@/lib/api';

interface Provider { id: string; label: string }

interface SampledgeOptions { buttons: { id: string; name: string }[]; registerUrl: string | null }
const NO_SAMPLEDGE: SampledgeOptions = { buttons: [], registerUrl: null };

interface LoginResult { home?: string; mfaRequired?: boolean; mfaToken?: string; recoveryCodesLeft?: number }

export default function LoginPage() {
  const brand = useBrandedPage();
  const appName = brand?.appName ?? 'SampTrek';
  const router = useRouter();
  const legal = useSampConnectLegal();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [organization, setOrganization] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [providers, setProviders] = useState<Provider[]>([]);
  // Sampledge accounts (docs/COMPANY_SIGN_IN.md): only on SampTrek's own address.
  const [company, setCompany] = useState<SampledgeOptions>(NO_SAMPLEDGE);
  const [registerOpen, setRegisterOpen] = useState(false);
  // Back from Google, Microsoft or Zoho, and the person also uses an authenticator app: the in-between token is in a cookie.
  const [ssoStep, setSsoStep] = useState(false);
  const codeStep = !!mfaToken || ssoStep;
  // Live validation (docs/EXPERIENCE_REDESIGN.md): green when good, red with words when not; shake on wrong details.
  const [touched, setTouched] = useState({ email: false, password: false });
  const [authFailed, setAuthFailed] = useState(false);
  const [shaking, setShaking] = useState(false);
  const doShake = () => { setShaking(false); requestAnimationFrame(() => setShaking(true)); setTimeout(() => setShaking(false), 500); };
  const [success, setSuccess] = useState(false);
  const [remember, setRemember] = useState(false);
  const emailOk = EMAIL_RE.test(email.trim());
  const emailState: FieldState = success ? 'ok' : authFailed ? 'bad' : !email ? (touched.email ? 'bad' : 'idle') : emailOk ? 'ok' : touched.email ? 'bad' : 'idle';
  const emailMsg = success ? undefined : authFailed ? undefined : touched.email && !email ? 'Enter your email address.' : touched.email && email && !emailOk ? 'That doesn’t look like an email address (name@company.com).' : undefined;
  const passState: FieldState = success ? 'ok' : authFailed ? 'bad' : touched.password && !password ? 'bad' : 'idle';
  const passMsg = touched.password && !password && !authFailed ? 'Enter your password.' : undefined;

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('step') === 'code') setSsoStep(true);
    const msg = q.get('sso_error');
    if (msg) setError(new Error(msg));
    const pw = q.get('password');
    if (pw) setNotice(pw === 'welcome' ? 'Password saved. Sign in to start.' : 'Password changed. Sign in with your new password.');
    if (q.get('email')) setEmail(q.get('email')!);
    if (q.size) window.history.replaceState(null, '', '/login');
    // "Remember my email": only the address is kept in this browser, never the password.
    try { const saved = localStorage.getItem(REMEMBER_KEY); if (saved && !q.get('email')) { setEmail(saved); setRemember(true); } } catch { /* storage blocked */ }
    get<Provider[]>('/auth/sso/providers').then(setProviders).catch(() => setProviders([]));
    get<SampledgeOptions>('/auth/company/options').then(setCompany).catch(() => setCompany(NO_SAMPLEDGE));
    get<{ open: boolean }>('/public/register').then((r) => setRegisterOpen(r.open)).catch(() => undefined);
  }, []);

  const back = () => { setMfaToken(null); setSsoStep(false); setPassword(''); setCode(''); setError(null); };
  const ssoHref = (id: string) => `${API_URL}/api/v1/auth/sso/${id}/start${organization.trim() ? `?org=${encodeURIComponent(organization.trim())}` : ''}`;

  const ownCompany = brand && !brand.default ? NO_SAMPLEDGE : company;
  const companyHref = (id: string) => `${API_URL}/api/v1/auth/company/start?${new URLSearchParams(id ? { button: id } : {})}`;

  const done = (r: LoginResult) => {
    try { if (remember && email) localStorage.setItem(REMEMBER_KEY, email.trim()); else localStorage.removeItem(REMEMBER_KEY); } catch { /* ignore */ }
    setSuccess(true);
    // The cinematic welcome plays once the app opens (Appearance & Themes → Welcome intro).
    if ((r.home ?? '/') === '/') markIntroPending();
    // Running low on recovery codes after using one: go make new ones.
    const next = r.recoveryCodesLeft !== undefined && r.recoveryCodesLeft <= 3 ? (r.home === '/' ? '/account/security' : '/portal/account') : (r.home ?? '/');
    setTimeout(() => router.replace(next), 650);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!codeStep) {
      setTouched({ email: true, password: true });
      if (!emailOk || !password) { doShake(); return; }
    }
    setBusy(true);
    setError(null);
    setAuthFailed(false);
    try {
      if (codeStep) {
        done(await post<LoginResult>('/auth/login/mfa', { ...(mfaToken ? { mfaToken } : {}), ...(useRecovery ? { recoveryCode: code } : { code }) }));
      } else {
        const r = await post<LoginResult>('/auth/login', { email, password, ...(organization ? { organization } : {}) });
        if (r.mfaRequired && r.mfaToken) {
          setMfaToken(r.mfaToken);
          setCode('');
        } else done(r);
      }
    } catch (err) {
      setError(friendly(err));
      doShake();
      if (err instanceof ApiError && err.status === 401 && !codeStep) setAuthFailed(true);
      // The 5-minute window passed: start again from the password.
      if (codeStep && err instanceof Error && /took too long|expired|Sign in again/i.test(err.message)) { setMfaToken(null); setSsoStep(false); }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell variant="login">
      <AuthCard as="form" onSubmit={submit} noValidate className={clsx('space-y-4', shaking && 'shake')}>
        <div>
          {brand && <BrandLogo brand={brand} />}
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-[28px]">{codeStep ? 'Enter your code' : success ? 'Welcome back' : 'Sign in'}</h1>
          <p className="mt-1 text-sm text-muted">
            {codeStep ? (useRecovery ? 'Enter one of the recovery codes you saved. Each works once.' : `Open your authenticator app and enter the 6-digit code for ${appName}.`) : brand?.loginMessage || `Pick up your projects, fieldwork and reports in ${appName}.`}
          </p>
        </div>
        <ErrorBox error={error} />
        {notice && !error && <p className="field-msg rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">{notice}</p>}
        {success && <p className="field-msg flex items-center gap-2 rounded-lg bg-ok/10 p-3 text-sm font-medium text-ok" role="status"><svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden><path className="check-draw" d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>Signed in. Opening {appName}…</p>}
        {codeStep ? (
          <>
            <label className="block">
              <span className="label">{useRecovery ? 'Recovery code' : 'Code'}</span>
              {useRecovery ? (
                <input key="rc" className="input h-11 font-mono" autoComplete="off" autoFocus placeholder="xxxx-xxxx-xx" value={code} onChange={(e) => setCode(e.target.value)} required />
              ) : (
                <input key="totp" className="input h-12 text-center font-mono text-xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required data-state={error ? 'bad' : success ? 'ok' : undefined} />
              )}
            </label>
            <button className="btn-primary shine-btn h-11 w-full" disabled={busy || success || (!useRecovery && code.length !== 6)}>{busy ? 'Checking…' : 'Continue'}</button>
            <div className="flex justify-between text-sm">
              <button type="button" className="text-brand hover:underline" onClick={() => { setUseRecovery(!useRecovery); setCode(''); setError(null); }}>{useRecovery ? 'Use the app code' : 'Use a recovery code'}</button>
              <button type="button" className="text-muted hover:text-ink" onClick={back}>Back</button>
            </div>
          </>
        ) : (
          <>
            <AuthField label="Email" icon={Mail} type="email" autoComplete="username" value={email} placeholder="name@company.com"
              onChange={(e) => { setEmail(e.target.value); setAuthFailed(false); }} onBlur={() => setTouched((t) => ({ ...t, email: true }))}
              state={emailState} message={emailMsg} />
            <AuthField label="Password" icon={LockKeyhole} type="password" autoComplete="current-password" value={password}
              onChange={(e) => { setPassword(e.target.value); setAuthFailed(false); }} onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              state={passState} message={passMsg}
              extra={<Link href="/forgot-password" className="text-xs font-medium text-brand hover:underline">Forgot password?</Link>} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
                <input type="checkbox" className="h-4 w-4 rounded accent-[rgb(var(--brand))]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                Remember my email
              </label>
              <details className="text-sm text-muted">
                <summary className="cursor-pointer select-none text-xs hover:text-ink">Several organizations?</summary>
                <div className="relative mt-2"><Building className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden /><input className="input pl-10" placeholder="organization slug" aria-label="Organization" value={organization} onChange={(e) => setOrganization(e.target.value)} /></div>
              </details>
            </div>
            <button className={clsx('btn-primary shine-btn h-11 w-full text-[15px]', success && '!bg-ok !bg-none')} disabled={busy || success}>
              {success ? 'Welcome back' : busy ? 'Signing in…' : <>Sign in <ArrowRight className="h-4 w-4" aria-hidden /></>}
            </button>
            {providers.length + ownCompany.buttons.length > 0 && (
              <>
                <div className="flex items-center gap-3 text-xs uppercase tracking-wider text-muted">
                  <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
                </div>
                <div className="grid gap-2">
                  {ownCompany.buttons.map((p) => (
                    <a key={`company-${p.id}`} href={companyHref(p.id)} className="btn-ghost lift flex h-10 w-full items-center justify-center gap-2" data-provider={`company-${p.id}`}>
                      <ProviderMark id={p.name} />
                      Continue with {p.name}
                    </a>
                  ))}
                  {providers.map((p) => (
                    <a key={p.id} href={ssoHref(p.id)} className="btn-ghost lift flex h-10 w-full items-center justify-center gap-2" data-provider={p.id}>
                      <ProviderMark id={p.id} />
                      Continue with {p.label}
                    </a>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </AuthCard>
      {!codeStep && (
        <div className="mt-5 grid w-full gap-2 text-center text-sm text-muted">
          {ownCompany.registerUrl ? <p>New to {appName}? <a href={ownCompany.registerUrl} className="font-semibold text-brand hover:underline">Create an account</a></p> : registerOpen && <p>New to {appName}? <Link href="/register" className="font-semibold text-brand hover:underline">Create your company account</Link></p>}
          <p>Trouble signing in? <Link href="/support#login" className="font-medium text-brand hover:underline">See sign-in help</Link></p>
          {legal && <LegalLoginNote legal={legal} appName={appName} />}
        </div>
      )}
    </AuthShell>
  );
}

const REMEMBER_KEY = 'samptrek.remember.email';

/** Clear words for errors that are not the server's own message: no connection, server trouble, too many tries. */
function friendly(err: unknown) {
  if (err instanceof ApiError) {
    if (err.status === 429) return new Error('Too many attempts. Wait a minute, then try again.');
    if (err.status >= 500 && !switchedOff(err)) return new Error('SampTrek is having trouble right now. Try again in a moment.');
    return err;
  }
  if (err instanceof TypeError) return new Error('Can’t reach SampTrek. Check your internet connection and try again.');
  return err;
}

/** Small neutral marks (not the providers' logos) so the buttons are easy to tell apart. */
function ProviderMark({ id }: { id: string }) {
  const colour: Record<string, string> = { google: '#4285F4', microsoft: '#737373', zoho: '#E42527' };
  return (
    <span aria-hidden className="grid h-5 w-5 place-items-center rounded text-[11px] font-bold text-white" style={{ background: colour[id.toLowerCase()] ?? '#64748b' }}>
      {id[0].toUpperCase()}
    </span>
  );
}
