'use client';
import clsx from 'clsx';
import { Activity, BarChart3, Globe2, LifeBuoy, ReceiptText, ShieldCheck, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ProductLogo } from '@/components/brand-mark';
import { Art } from '@/components/art';
import { Backdrop } from '@/components/backdrop';
import { LiveScene, type LiveSceneKind } from '@/components/live-scene';
import { LanguageMenu } from '@/components/i18n';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { prefersStill } from '@/components/motion';
import { PRODUCT_ASSETS, usePublicBrand } from '@/lib/branding';

/** The SampTrek story, one stage at a time, on the sign-in scene. */
const STORY = [
  { label: 'Won bid', icon: Trophy, title: 'A won bid becomes a live project', body: 'SampBidx hands over the client, markets, CPI and quotas. One click sets the project up.' },
  { label: 'Gate & security', icon: ShieldCheck, title: 'Every respondent is checked at the gate', body: 'Fraud checks, duplicate blocking, captcha and screeners protect the data before the survey opens.' },
  { label: 'Fieldwork', icon: Activity, title: 'Fieldwork you can watch live', body: 'Clicks, completes, quotas and vendor pace update by the second, with alerts before things go wrong.' },
  { label: 'Vendors', icon: Users, title: 'Vendors routed by what works', body: 'Unique links, redirects and auto-routing send traffic to the partners that convert.' },
  { label: 'Reports', icon: BarChart3, title: 'Reports the client can trust', body: 'Conversion, margins and live client dashboards, in their currency, any time.' },
  { label: 'Invoicing', icon: ReceiptText, title: 'Reconciled, invoiced, closed', body: 'Approve completes, raise the invoice and pay vendors from the same record.' },
];

/** The moving scene beside the form: respondents flowing into live fieldwork, a project's road, or the shield. */
const SCENE: Record<'login' | 'register' | 'reset', LiveSceneKind> = { login: 'ops', register: 'journey', reset: 'secure' };

/**
 * Signed-out pages (sign in, register, forgot and set password): a cinematic scene that tells the SampTrek
 * story on wide screens, the form on a glass card, and a top bar with Help & FAQ, theme and language.
 * `variant` changes the moving scene: login = live fieldwork, register = the project road, reset = the shield.
 * A white-labelled address shows its own name and tagline and never mentions Sampledge.
 */
export function AuthShell({ children, variant = 'login', wide = false }: { children: React.ReactNode; variant?: 'login' | 'register' | 'reset'; wide?: boolean }) {
  const brand = usePublicBrand();
  const custom = !!brand && !brand.default && !!brand.custom;
  const name = brand?.appName ?? 'SampTrek';
  const tagline = custom ? (brand?.tagline ?? 'Research project management') : 'Projects on track.';
  const [step, setStep] = useState(0);
  const sceneRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  useEffect(() => {
    if (prefersStill()) return;
    const t = setInterval(() => setStep((s) => (s + 1) % STORY.length), 3200);
    return () => clearInterval(t);
  }, []);
  const onMove = (e: React.MouseEvent) => {
    if (prefersStill()) return;
    const r = sceneRef.current?.getBoundingClientRect();
    if (!r) return;
    setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -8, y: ((e.clientX - r.left) / r.width - 0.5) * 10 });
  };
  const s = STORY[step];

  return (
    <main className="relative grid min-h-screen lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      <Backdrop kind="aurora" />
      <section ref={sceneRef} onMouseMove={onMove} onMouseLeave={() => setTilt({ x: 0, y: 0 })} className="auth-sky relative hidden overflow-hidden p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-12" aria-label={`${name}: ${tagline}`}>
        <div className="auth-stars" aria-hidden />
        <div className="relative flex items-center justify-between">
          {custom ? <div className="text-3xl font-bold tracking-wide">{name}</div> : <ProductLogo surface="sidebar" className="h-16" />}
          <span className="rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] backdrop-blur">Research operations</span>
        </div>

        <div className="auth-stage relative">
          <div className="auth-parallax mx-auto max-w-[560px]" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }} aria-hidden>
            <LiveScene kind={SCENE[variant]} />
          </div>
        </div>

        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-white/70">{custom ? tagline : 'Plan · Field · Monitor · Report · Invoice'}</p>
          <div key={step} className="rise-in min-h-[104px]">
            <h2 className="mt-2 max-w-lg text-3xl font-bold leading-tight xl:text-4xl">{variant === 'reset' ? 'Your account, safely back in your hands' : s.title}</h2>
            <p className="mt-2 max-w-lg text-white/80">{variant === 'reset' ? 'Reset links work once and expire quickly. Changing your password signs you out on every other device.' : s.body}</p>
          </div>
          <ol className="mt-5 flex flex-wrap gap-2" aria-label="How SampTrek works">
            {STORY.map((x, i) => (
              <li key={x.label}>
                <button type="button" onClick={() => setStep(i)} data-on={i === step} className="story-step flex items-center gap-1.5 rounded-full border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium backdrop-blur" aria-current={i === step ? 'step' : undefined}>
                  <x.icon className="h-3.5 w-3.5" aria-hidden />{x.label}
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex items-center justify-between gap-4 text-xs text-white/70">
            <span>© {new Date().getFullYear()} {name}</span>
            {!custom && <span className="flex items-center gap-2">A product of <img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" className="h-6 w-auto" /></span>}
          </div>
        </div>
      </section>

      <div className="relative flex min-h-screen flex-col px-4 pb-8 pt-3 sm:px-8">
        <div className="flex items-center justify-between gap-2">
          <Link href="/login" className="flex items-center gap-2 lg:invisible" aria-label={`${name} sign in`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {!custom ? <img src={PRODUCT_ASSETS.icon} alt="" className="h-9 w-9" /> : null}
            <span className="text-lg font-bold tracking-tight">{name}</span>
          </Link>
          <div className="flex items-center gap-1">
            {!custom && <Link href="/home" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-ink"><Globe2 className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">About SampTrek</span><span className="sr-only sm:hidden">About SampTrek</span></Link>}
            <Link href="/support" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-ink"><LifeBuoy className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Help &amp; FAQ</span><span className="sr-only sm:hidden">Help and FAQ</span></Link>
            <ThemeMenu showStudio={false} />
            <LanguageMenu />
          </div>
        </div>
        {/* Phones and tablets: a short version of the story above the form. */}
        <div className="auth-sky relative mt-3 overflow-hidden rounded-3xl p-5 text-white lg:hidden" aria-hidden>
          <div className="auth-stars" />
          <div className="relative flex items-center gap-3">
            <Art name={variant === 'reset' ? 'gate' : variant === 'register' ? 'rocket' : 'fieldwork'} className="auth-emb -my-2 shrink-0" />
            <div key={step} className="rise-in min-w-0"><div className="truncate text-sm font-semibold">{s.title}</div><div className="truncate text-xs text-white/75">{tagline}</div></div>
          </div>
        </div>
        <div className="grid flex-1 place-items-center py-8">
          <div className={clsx('rise-in flex w-full flex-col items-center', wide ? 'max-w-xl' : 'max-w-md')}>
            {children}
            {brand && !custom && (
              <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted">
                Powered by
                <img src="/brand/sampledge-logo-on-light.svg" alt="Sampledge" className="h-6 w-auto dark:hidden" />
                <img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" className="hidden h-6 w-auto dark:block" />
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

/** The glass card the sign-in forms sit on, with a slowly turning colour glow behind it. */
export function AuthCard({ children, className, as: As = 'div', ...rest }: { children: React.ReactNode; className?: string; as?: 'div' | 'form' } & React.FormHTMLAttributes<HTMLFormElement>) {
  return (
    <div className="relative w-full">
      <div className="auth-card-glow" aria-hidden />
      <As className={clsx('auth-card relative w-full p-7 sm:p-8', className)} {...(rest as object)}>{children}</As>
    </div>
  );
}
