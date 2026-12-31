'use client';
import clsx from 'clsx';
import { Activity, BarChart3, KeyRound, LifeBuoy, LockKeyhole, ReceiptText, ShieldCheck, Sparkles, Trophy, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ProductLogo } from '@/components/brand-mark';
import { Backdrop } from '@/components/backdrop';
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

/** The rotating 3D cube with the six stages on its faces, two orbits and floating status cards (login). */
function CubeScene() {
  return (
    <div className="relative grid h-[340px] w-full place-items-center">
      <div className="orbit orbit-2"><i /></div>
      <div className="orbit orbit-1"><i /></div>
      <div className="cube" aria-hidden>
        {STORY.map((s) => <div key={s.label}><s.icon className="h-10 w-10 drop-shadow-[0_4px_12px_rgba(0,0,0,0.35)]" /></div>)}
      </div>
      <div className="float-card left-[4%] top-[8%] text-xs" style={{ animationDelay: '-1s' }}><div className="font-semibold">Quota filled</div><div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-white/20"><div className="h-full w-[86%] rounded-full bg-white" /></div></div>
      <div className="float-card right-[2%] top-[22%] text-xs" style={{ animationDelay: '-3s' }}><div className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="h-3.5 w-3.5" />Gate passed</div><div className="opacity-80">Human · unique · on target</div></div>
      <div className="float-card bottom-[6%] left-[14%] text-xs" style={{ animationDelay: '-5s' }}><div className="flex items-center gap-1.5 font-semibold"><ReceiptText className="h-3.5 w-3.5" />Invoice ready</div><div className="opacity-80">Reconciled and approved</div></div>
    </div>
  );
}

/** A path of glowing stages (register): your company's journey into SampTrek. */
function JourneyScene({ active }: { active: number }) {
  return (
    <div className="relative mx-auto h-[340px] w-full max-w-md">
      <div className="orbit orbit-2 opacity-60"><i /></div>
      <svg viewBox="0 0 400 320" className="absolute inset-0 h-full w-full" aria-hidden>
        <path d="M40 280 C 120 280, 90 180, 180 180 S 260 70, 360 50" fill="none" stroke="rgb(255 255 255 / 0.35)" strokeWidth="2" strokeDasharray="6 8" />
      </svg>
      {STORY.map((s, i) => {
        const pos = [[6, 80], [24, 66], [42, 54], [56, 40], [72, 24], [88, 12]][i];
        return (
          <div key={s.label} className="story-step absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-2xl border border-white/20 bg-white/5 p-2 text-[11px] font-semibold text-white backdrop-blur" data-on={i === active} style={{ left: `${pos[0]}%`, top: `${pos[1]}%` }}>
            <s.icon className="h-5 w-5" aria-hidden />{s.label}
          </div>
        );
      })}
    </div>
  );
}

/** A glowing lock sphere with orbiting keys (reset and set password). */
function LockScene() {
  return (
    <div className="relative grid h-[340px] w-full place-items-center">
      <div className="orbit orbit-1"><i /></div>
      <div className="orbit orbit-2"><i /></div>
      <div className="relative grid h-40 w-40 place-items-center rounded-full border border-white/30 bg-gradient-to-br from-white/25 to-white/5 shadow-[inset_0_0_60px_rgba(255,255,255,0.25)] backdrop-blur" aria-hidden>
        <LockKeyhole className="ill-float h-16 w-16 text-white drop-shadow-[0_6px_18px_rgba(0,0,0,0.4)]" />
      </div>
      <div className="float-card right-[10%] top-[14%] text-xs"><div className="flex items-center gap-1.5 font-semibold"><KeyRound className="h-3.5 w-3.5" />Link sent</div><div className="opacity-80">Valid for a short time</div></div>
      <div className="float-card bottom-[10%] left-[10%] text-xs" style={{ animationDelay: '-3s' }}><div className="flex items-center gap-1.5 font-semibold"><ShieldCheck className="h-3.5 w-3.5" />Signed out elsewhere</div><div className="opacity-80">When you change it</div></div>
    </div>
  );
}

/**
 * Signed-out pages (sign in, register, forgot and set password): a cinematic scene that tells the SampTrek
 * story on wide screens, the form on a glass card, and a top bar with Help & FAQ, theme and language.
 * `variant` changes the scene: login = 3D stage cube, register = journey path, reset = lock.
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
          <div className="auth-parallax" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }} aria-hidden>
            {variant === 'register' ? <JourneyScene active={step} /> : variant === 'reset' ? <LockScene /> : <CubeScene />}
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
            <Link href="/support" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm font-medium text-muted transition-colors hover:bg-sunken hover:text-ink"><LifeBuoy className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Help &amp; FAQ</span><span className="sr-only sm:hidden">Help and FAQ</span></Link>
            <ThemeMenu showStudio={false} />
            <LanguageMenu />
          </div>
        </div>
        {/* Phones and tablets: a short version of the story above the form. */}
        <div className="auth-sky relative mt-3 overflow-hidden rounded-3xl p-5 text-white lg:hidden" aria-hidden>
          <div className="auth-stars" />
          <div className="relative flex items-center gap-3">
            <Sparkles className="h-5 w-5 shrink-0" />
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
