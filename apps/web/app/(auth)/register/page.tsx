'use client';
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Building2, Check, Globe, Mail, MailCheck, Phone, ShieldCheck, Sparkles, User } from 'lucide-react';
import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { AuthField, EMAIL_RE, type FieldState } from '@/components/auth-field';
import { LogoLoader } from '@/components/logo-loader';
import { LegalConsent, useSampConnectLegal } from '@/components/sampconnect-legal';
import { ErrorBox } from '@/components/ui';
import { ApiError, get, post, switchedOff } from '@/lib/api';
import { money } from '@/lib/plans';

interface PlanChoice { id: string; code: string; name: string; description: string | null; priceLabel: string | null; currency: string; priceMonthly: number | null; priceYearly: number | null; highlighted: boolean }
/** The same words as on the pricing page, from the same plan. */
const priceOf = (p: PlanChoice) => p.priceLabel || [p.priceMonthly !== null && (p.priceMonthly ? `${money(p.priceMonthly, p.currency)} a month` : 'Free'), p.priceYearly !== null && (p.priceYearly ? `${money(p.priceYearly, p.currency)} a year` : p.priceMonthly !== 0 && 'Free')].filter(Boolean).join(' or ') || 'Contact us for a price';
interface Info { open: boolean; trialDays?: number; plans?: PlanChoice[]; challenge?: { token: string; question: string } }

const STEPS = [
  { id: 'company', label: 'Company', icon: Building2 },
  { id: 'you', label: 'You', icon: User },
  { id: 'confirm', label: 'Confirm', icon: ShieldCheck },
] as const;

const URL_RE = /^(https?:\/\/)?[^\s/$.?#].[^\s]*\.[^\s]{2,}$/i;

/**
 * Public: a company registers for SampTrek (docs/SUPER_ADMIN.md). The Super Admin approves it, or
 * Automation does, and the contact then gets an email to choose their password (with the strength
 * meter on that page). Three short steps with live validation (docs/EXPERIENCE_REDESIGN.md); the
 * request also carries the version of SampConnect's terms the person accepted.
 */
export default function RegisterPage() {
  const [info, setInfo] = useState<Info | null>(null);
  const [f, setF] = useState({ companyName: '', contactName: '', email: '', phone: '', website: '', message: '', plan: '', answer: '', homepage: '' });
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [step, setStep] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [tries, setTries] = useState(0);
  const legal = useSampConnectLegal(tries);
  // The version that was ticked: when a newer one arrives, the box is empty again.
  const [accepted, setAccepted] = useState<number | null>(null);
  const load = () => get<Info>('/public/register').then((i) => {
    setInfo(i);
    // A plan chosen on the website (/register?plan=…) starts selected, if it is still offered.
    const asked = new URLSearchParams(window.location.search).get('plan');
    const wanted = asked && i.plans?.find((p) => p.code === asked || p.id === asked);
    if (wanted) setF((x) => ({ ...x, plan: wanted.code }));
  }).catch(setError);
  useEffect(() => { load(); }, []);

  const touch = (k: string) => setTouched((t) => ({ ...t, [k]: true }));
  const shake = () => { setShaking(true); setTimeout(() => setShaking(false), 500); };
  // Each field's check: a message when it is wrong, '' when it is fine.
  const checks: Record<string, string> = {
    companyName: f.companyName.trim().length < 2 ? 'Enter your company name (at least 2 characters).' : '',
    website: f.website && !URL_RE.test(f.website.trim()) ? 'Enter a web address like https://company.com, or leave it empty.' : '',
    contactName: f.contactName.trim().length < 2 ? 'Enter your name.' : '',
    email: !f.email ? 'Enter your work email.' : !EMAIL_RE.test(f.email.trim()) ? 'That doesn’t look like an email address (name@company.com).' : '',
    phone: f.phone && !/^[+()\d\s.-]{6,40}$/.test(f.phone) ? 'Use digits, spaces, + and - only.' : '',
    answer: !f.answer.trim() ? 'Answer the quick check.' : '',
    terms: legal === undefined || (legal && accepted !== legal.version) ? 'Accept the terms to go on.' : '',
  };
  const stepFields = [['companyName', 'website'], ['contactName', 'email', 'phone'], ['answer', 'terms']][step];
  const stepOk = stepFields.every((k) => !checks[k]);
  const state = (k: string, optional = false): FieldState => {
    const v = f[k as keyof typeof f];
    if (checks[k]) return touched[k] ? 'bad' : 'idle';
    return v || !optional ? (v ? 'ok' : 'idle') : 'idle';
  };
  const msg = (k: string) => (touched[k] && checks[k]) || undefined;

  const next = () => {
    stepFields.forEach(touch);
    if (!stepOk) return shake();
    setStep((s) => Math.min(2, s + 1));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step < 2) return next();
    stepFields.forEach(touch);
    if (!stepOk || !info?.challenge) return shake();
    setBusy(true); setError(null);
    try {
      await post('/public/register', {
        companyName: f.companyName.trim(), contactName: f.contactName.trim(), email: f.email.trim(), phone: f.phone || undefined, website: f.website || undefined, message: f.message || undefined,
        plan: f.plan || undefined, challenge: info.challenge.token, answer: f.answer, ...(legal ? { sampconnectTerms: legal.version } : {}), ...(f.homepage ? { homepage: f.homepage } : {}),
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof TypeError ? new Error('Can’t reach SampTrek. Check your internet connection and try again.') : err instanceof ApiError && err.status >= 500 && !switchedOff(err) ? new Error('SampTrek is having trouble right now. Try again in a moment.') : err);
      shake();
      setF((x) => ({ ...x, answer: '' }));
      setTouched((t) => ({ ...t, answer: false }));
      load();
      setTries((n) => n + 1);
    } finally { setBusy(false); }
  }

  if (!info) {
    return (
      <AuthShell variant="register">
        <AuthCard><h1 className="sr-only">Create your SampTrek account</h1>{error ? <ErrorBox error={error} /> : <LogoLoader label="Getting registration ready" />}</AuthCard>
      </AuthShell>
    );
  }
  if (!info.open) {
    return (
      <AuthShell variant="register">
        <AuthCard className="text-center">
          <h1 className="text-xl font-bold">Registration is closed</h1>
          <p className="mt-2 text-sm text-muted">Contact us to get a SampTrek workspace for your company.</p>
          <Link href="/login" className="btn-ghost mt-4 inline-flex">Sign in</Link>
        </AuthCard>
      </AuthShell>
    );
  }
  if (done) {
    return (
      <AuthShell variant="register">
        <AuthCard className="text-center">
          <span className="pop-in mx-auto grid h-16 w-16 place-items-center rounded-full bg-ok text-white shadow-lg" aria-hidden>
            <svg viewBox="0 0 24 24" className="h-8 w-8"><path className="check-draw" d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <h1 className="mt-4 text-2xl font-bold">You&rsquo;re registered</h1>
          <p className="mt-2 text-sm text-muted">Thanks, {f.contactName.split(' ')[0]}. Here is what happens next.</p>
          <ol className="stagger mt-5 space-y-3 text-left text-sm">
            <li className="flex gap-3 rounded-xl border border-line p-3"><span className="icon-tile tone-violet h-9 w-9"><Sparkles className="h-4 w-4" /></span><span><b>We set up your workspace.</b><br /><span className="text-muted">For {f.companyName}{f.plan ? ` on the ${info.plans?.find((p) => p.code === f.plan)?.name ?? f.plan} plan` : ''}.</span></span></li>
            <li className="flex gap-3 rounded-xl border border-line p-3"><span className="icon-tile tone-blue h-9 w-9"><MailCheck className="h-4 w-4" /></span><span><b>You get an email.</b><br /><span className="text-muted">At <span translate="no">{f.email}</span>, with a link to choose your password.</span></span></li>
            <li className="flex gap-3 rounded-xl border border-line p-3"><span className="icon-tile tone-green h-9 w-9"><Check className="h-4 w-4" /></span><span><b>You sign in and invite your team.</b><br /><span className="text-muted">Settings → Team adds colleagues.</span></span></li>
          </ol>
          <Link href="/login" className="btn-primary mt-5 inline-flex">Go to sign in</Link>
        </AuthCard>
      </AuthShell>
    );
  }

  const pct = ((step + (stepOk ? 1 : 0.5)) / 3) * 100;
  return (
    <AuthShell variant="register" wide>
      <AuthCard as="form" onSubmit={submit} noValidate className={clsx('space-y-5', shaking && 'shake')}>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand">Create your company account</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Get SampTrek for your company</h1>
          <p className="mt-1 text-sm text-muted">Research project management and fieldwork, on the web and on Android and iOS.{info.trialDays ? ` Start with a ${info.trialDays}-day free trial.` : ''}</p>
        </div>

        {/* Progress: three steps, the bar fills as fields become valid. */}
        <div>
          <ol className="flex items-center gap-2" aria-label="Registration steps">
            {STEPS.map((s, i) => (
              <li key={s.id} className="flex min-w-0 flex-1 items-center gap-1.5 last:flex-none">
                <button type="button" onClick={() => i < step && setStep(i)} disabled={i > step} aria-current={i === step ? 'step' : undefined}
                  className={clsx('flex min-w-0 items-center gap-2 text-xs font-semibold transition-colors', i === step ? 'text-ink' : i < step ? 'text-ok' : 'text-muted')}>
                  <span className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 transition-all duration-[var(--dur-slow)]', i < step ? 'border-ok bg-ok text-white' : i === step ? 'border-brand bg-neon text-white shadow-md' : 'border-line')}>
                    {i < step ? <Check className="pop-in h-3.5 w-3.5" aria-hidden /> : <s.icon className="h-3.5 w-3.5" aria-hidden />}
                  </span>
                  <span className="whitespace-nowrap">{s.label}</span>
                </button>
                {i < STEPS.length - 1 && <span className="h-px flex-1 bg-line" aria-hidden />}
              </li>
            ))}
          </ol>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Registration progress">
            <div className="h-full rounded-full bg-gradient-to-r from-brand via-accent2 to-accent3 transition-[width] duration-[var(--dur-slow)] ease-[var(--ease)]" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <ErrorBox error={error} />

        <div key={step} className="page-in space-y-4">
          {step === 0 && (
            <>
              <AuthField label="Company name" icon={Building2} autoComplete="organization" autoFocus maxLength={160} value={f.companyName} onChange={(e) => setF({ ...f, companyName: e.target.value })} onBlur={() => touch('companyName')} state={state('companyName')} message={msg('companyName')} />
              <AuthField label="Website (optional)" icon={Globe} maxLength={300} placeholder="https://" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} onBlur={() => touch('website')} state={state('website', true)} message={msg('website')} />
              {!!info.plans?.length && (
                <fieldset>
                  <legend className="mb-2 text-xs font-semibold text-muted">Plan (optional)</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {info.plans.map((p) => (
                      <button type="button" key={p.code} aria-pressed={f.plan === p.code} onClick={() => setF({ ...f, plan: f.plan === p.code ? '' : p.code })}
                        className={clsx('lift relative rounded-xl border p-3 text-left text-sm', f.plan === p.code ? 'border-brand bg-brand/5 ring-2 ring-brand/30' : 'border-line hover:bg-sunken')}>
                        {f.plan === p.code && <Check className="pop-in absolute right-2 top-2 h-4 w-4 text-brand" aria-hidden />}
                        <div className="pr-5 font-semibold">{p.name}</div><div className="text-xs">{priceOf(p)}</div>{p.description && <div className="mt-1 text-xs text-muted">{p.description}</div>}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          )}
          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <AuthField className="sm:col-span-2" label="Your name" icon={User} autoComplete="name" autoFocus maxLength={120} value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} onBlur={() => touch('contactName')} state={state('contactName')} message={msg('contactName')} />
              <AuthField label="Work email" icon={Mail} type="email" autoComplete="email" maxLength={200} placeholder="name@company.com" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} onBlur={() => touch('email')} state={state('email')} message={msg('email')} hint="Your sign-in link goes here." />
              <AuthField label="Phone (optional)" icon={Phone} type="tel" autoComplete="tel" maxLength={40} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} onBlur={() => touch('phone')} state={state('phone', true)} message={msg('phone')} />
            </div>
          )}
          {step === 2 && (
            <>
              <dl className="grid gap-2 rounded-2xl bg-sunken/70 p-4 text-sm sm:grid-cols-2">
                <div className="min-w-0"><dt className="text-xs text-muted">Company</dt><dd className="truncate font-medium">{f.companyName}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted">Contact</dt><dd className="truncate font-medium">{f.contactName}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted">Email</dt><dd className="truncate font-medium" translate="no">{f.email}</dd></div>
                <div className="min-w-0"><dt className="text-xs text-muted">Plan</dt><dd className="truncate font-medium">{info.plans?.find((p) => p.code === f.plan)?.name ?? 'Decide later'}</dd></div>
              </dl>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted">Anything else (optional)</span>
                <textarea className="input min-h-[84px]" maxLength={3000} placeholder="Team size, projects a month, what you need…" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
              </label>
              <div className="grid gap-3 rounded-2xl border border-line p-4 sm:grid-cols-[1fr_170px] sm:items-start">
                <div className="text-sm"><div className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="h-4 w-4 text-brand" aria-hidden />Quick check</div><div className="text-muted">{info.challenge?.question}</div></div>
                <AuthField label={<span className="sr-only">{info.challenge?.question ?? 'Check'}</span>} inputMode="numeric" maxLength={20} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} onBlur={() => touch('answer')} state={touched.answer && checks.answer ? 'bad' : 'idle'} message={msg('answer')} />
              </div>
              {legal && (
                <div>
                  <LegalConsent legal={legal} appName="SampTrek" checked={accepted === legal.version} onChange={(v) => setAccepted(v ? legal.version : null)} invalid={!!msg('terms')} />
                  {msg('terms') && <p className="field-msg mt-1.5 text-xs text-bad" role="alert">{msg('terms')}</p>}
                </div>
              )}
            </>
          )}
        </div>

        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden"><label>Homepage<input tabIndex={-1} autoComplete="off" value={f.homepage} onChange={(e) => setF({ ...f, homepage: e.target.value })} /></label></div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {step > 0 ? (
            <button type="button" className="btn-ghost" onClick={() => setStep(step - 1)}><ArrowLeft className="h-4 w-4" aria-hidden /> Back</button>
          ) : (
            <p className="text-xs text-muted">Already have an account? <Link href="/login" className="font-semibold text-brand hover:underline">Sign in</Link></p>
          )}
          {/* Keys: else React turns Continue into the submit button during the click, and the last step opens with errors. */}
          {step < 2 ? (
            <button key="next" type="button" className="btn-primary shine-btn" onClick={next}>Continue <ArrowRight className="h-4 w-4" aria-hidden /></button>
          ) : (
            <button key="send" className="btn-primary shine-btn" disabled={busy}>{busy ? 'Sending…' : <>Create company account <ArrowRight className="h-4 w-4" aria-hidden /></>}</button>
          )}
        </div>
        <p className="text-center text-xs text-muted">Questions first? <Link href="/support" className="font-medium text-brand hover:underline">Read the FAQ</Link></p>
      </AuthCard>
    </AuthShell>
  );
}
