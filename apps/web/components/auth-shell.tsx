'use client';
/* eslint-disable @next/next/no-img-element */
import clsx from 'clsx';
import { Check, Globe2, KeyRound, LifeBuoy, LockKeyhole, LogOut, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { LanguageMenu } from '@/components/i18n';
import { ThemeMenu } from '@/components/shell/theme-menu';
import { prefersStill } from '@/components/motion';
import { PRODUCT_ASSETS, usePublicBrand } from '@/lib/branding';

type Variant = 'login' | 'register' | 'reset';

/** What the showcase panel says for each page. Only facts that are true of SampTrek. */
const SHOW: Record<Variant, { eyebrow: string; title: [string, string, string]; text: string; shot: string; alt: string; url: string; points: { icon: typeof Check; text: string }[] }> = {
  login: {
    eyebrow: 'Welcome back', title: ['Your projects kept ', 'moving', ' while you were away.'],
    text: 'Live completes, quotas, vendor pace and today’s tasks are waiting on your dashboard.',
    shot: '/site/screens/dashboard.webp', alt: 'SampTrek dashboard with live projects, completes and revenue', url: '/',
    points: [{ icon: KeyRound, text: 'Two-step sign-in with any authenticator app' }, { icon: ShieldCheck, text: 'Single sign-on with Google, Microsoft or Zoho' }, { icon: LogOut, text: 'A password change signs you out everywhere else' }],
  },
  register: {
    eyebrow: 'Create your company account', title: ['Start your workspace in ', 'three steps', '.'],
    text: 'Tell us about your company and yourself, pick a plan, and get an email to choose your password once the workspace is approved.',
    shot: '/site/screens/create-project.webp', alt: 'Creating a project in SampTrek', url: '/projects/new',
    points: [{ icon: Check, text: 'Company, you, plan: about two minutes' }, { icon: Check, text: 'Invite your team from Settings → Team' }, { icon: Check, text: 'Web, Android and iOS with one account' }],
  },
  reset: {
    eyebrow: 'Account recovery', title: ['Your account, ', 'safely', ' back in your hands.'],
    text: 'Reset links work once and expire quickly. Choosing a new password ends your sessions on every other device.',
    shot: '/site/screens/respondent-security.webp', alt: 'SampTrek security settings', url: '/settings/security',
    points: [{ icon: LockKeyhole, text: 'Passwords are stored only as secure hashes' }, { icon: KeyRound, text: 'Two-step sign-in stays switched on' }, { icon: LogOut, text: 'Other devices are signed out' }],
  },
};

const variantOf = (path: string): Variant => (path.startsWith('/register') ? 'register' : path.startsWith('/login') ? 'login' : 'reset');
const AUTH_PATHS = ['/login', '/register', '/forgot-password', '/set-password'];

const FrameCtx = createContext(false);

/**
 * The signed-out frame (docs/WEBSITE.md): a dark showcase panel with a real SampTrek screen on wide screens, and the
 * form column on the app's own theme. It lives in app/(auth)/layout.tsx, so moving between sign in, create account
 * and forgot password keeps the panel in place: its words cross-fade and the form slides out and in.
 * A white-labelled address shows only its own name and tagline, never SampTrek screens or Sampledge.
 */
export function AuthFrame({ children, variant: forced }: { children: React.ReactNode; variant?: Variant }) {
  const brand = usePublicBrand();
  const custom = !!brand && !brand.default && !!brand.custom;
  const name = brand?.appName ?? 'SampTrek';
  const path = usePathname();
  const router = useRouter();
  const v = forced ?? variantOf(path);
  const s = SHOW[v];
  const [leaving, setLeaving] = useState(false);
  const col = useRef<HTMLDivElement>(null);

  useEffect(() => setLeaving(false), [path]);

  // Links between the sign-in pages play a short exit before the next page slides in.
  const onClick = (e: React.MouseEvent) => {
    const a = (e.target as HTMLElement).closest('a');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank') return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !AUTH_PATHS.some((p) => url.pathname.startsWith(p)) || url.pathname === path) return;
    if (prefersStill()) return;
    e.preventDefault();
    setLeaving(true);
    setTimeout(() => router.push(url.pathname + url.search + url.hash), 200);
  };

  return (
    <FrameCtx.Provider value>
      <main className="af" onClick={onClick}>
        <section className="af-show" aria-label={custom ? name : 'SampTrek'}>
          <div className="af-sky" aria-hidden><i /><i /><i /></div>
          <div className="af-top">
            {custom ? <span className="af-name">{name}</span> : <Link href="/home" aria-label="SampTrek home"><img src={PRODUCT_ASSETS.logoForDark} alt="SampTrek" className="af-logo" width={150} height={40} /></Link>}
            {!custom && <Link href="/home" className="af-site">About SampTrek</Link>}
          </div>
          {custom ? (
            <div className="af-copy"><h2 className="af-h">{brand?.tagline ?? 'Research project management'}</h2></div>
          ) : (
            <>
              <div key={v} className="af-copy af-fade">
                <span className="af-eyebrow">{s.eyebrow}</span>
                <h2 className="af-h">{s.title[0]}<em>{s.title[1]}</em>{s.title[2]}</h2>
                <p>{s.text}</p>
              </div>
              <div className="af-stage">
                <div key={v} className="af-frame af-rise" aria-hidden>
                  <div className="af-bar"><span className="af-dots"><i /><i /><i /></span><span className="af-url"><LockKeyhole />samptrek.sampledge.com{s.url}</span></div>
                  <img src={s.shot} alt="" width={1920} height={1200} decoding="async" />
                </div>
              </div>
              <ul key={`p-${v}`} className="af-points">
                {s.points.map((p, i) => <li key={p.text} style={{ '--d': i } as React.CSSProperties}><p.icon aria-hidden />{p.text}</li>)}
              </ul>
            </>
          )}
          <div className="af-foot">
            <span>© {new Date().getFullYear()} {name}</span>
            {!custom && <span className="af-by">A product of <img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" width={100} height={20} /></span>}
          </div>
        </section>

        <div className="af-col" ref={col}>
          <div className="af-colbar">
            <Link href="/login" className="af-mini" aria-label={`${name} sign in`}>
              {!custom && <img src={PRODUCT_ASSETS.icon} alt="" className="h-9 w-9" />}
              <span>{name}</span>
            </Link>
            <div className="flex items-center gap-1">
              {!custom && <Link href="/home" className="af-tlink"><Globe2 className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">About SampTrek</span><span className="sr-only sm:hidden">About SampTrek</span></Link>}
              <Link href="/support" className="af-tlink"><LifeBuoy className="h-4 w-4" aria-hidden /><span className="hidden sm:inline">Help &amp; FAQ</span><span className="sr-only sm:hidden">Help and FAQ</span></Link>
              <ThemeMenu showStudio={false} />
              <LanguageMenu />
            </div>
          </div>
          {!custom && (
            <div key={`m-${v}`} className="af-mobile af-fade" aria-hidden>
              <span className="af-eyebrow">{s.eyebrow}</span>
              <b>{s.title[0]}<em>{s.title[1]}</em>{s.title[2]}</b>
            </div>
          )}
          <div className="af-body">
            <div key={path} className={clsx('af-page', leaving && 'is-leaving')}>{children}</div>
          </div>
        </div>
      </main>
    </FrameCtx.Provider>
  );
}

/**
 * The form column's content. Inside the shared frame (app/(auth)) it only sets the width and the "Powered by" line;
 * pages outside it (SampConnect one-click pages) get the whole frame.
 */
export function AuthShell({ children, variant = 'login', wide = false }: { children: React.ReactNode; variant?: Variant; wide?: boolean }) {
  const inFrame = useContext(FrameCtx);
  const brand = usePublicBrand();
  const custom = !!brand && !brand.default && !!brand.custom;
  const inner = (
    <div className={clsx('mx-auto flex w-full flex-col items-center', wide ? 'max-w-xl' : 'max-w-md')}>
      {children}
      {brand && !custom && (
        <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted">
          Powered by
          <img src="/brand/sampledge-logo-on-light.svg" alt="Sampledge" className="h-6 w-auto dark:hidden" />
          <img src="/brand/sampledge-logo-on-dark.svg" alt="Sampledge" className="hidden h-6 w-auto dark:block" />
        </p>
      )}
    </div>
  );
  return inFrame ? inner : <AuthFrame variant={variant}>{inner}</AuthFrame>;
}

/** The card the sign-in forms sit on, with a slowly turning colour edge. */
export function AuthCard({ children, className, as: As = 'div', ...rest }: { children: React.ReactNode; className?: string; as?: 'div' | 'form' } & React.FormHTMLAttributes<HTMLFormElement>) {
  return (
    <div className="af-card-wrap relative w-full">
      <As className={clsx('auth-card af-card relative w-full p-7 sm:p-9', className)} {...(rest as object)}>{children}</As>
    </div>
  );
}
