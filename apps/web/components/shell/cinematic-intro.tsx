'use client';
/**
 * Cinematic welcome after signing in (docs/EXPERIENCE_REDESIGN.md).
 *
 * About 8 seconds: the SampTrek mark flies in through a light beam, the person's greeting writes
 * itself, today's real numbers rise in on glass cards, then "Projects on track." and the scene
 * opens onto the page, which has been loading underneath the whole time (nothing waits for it).
 * Skip any time (button or Esc). "Don't play this again" saves Intro: Off to the person's profile;
 * Appearance & Themes → Welcome intro can turn it back on, play it once a day, or play it now.
 * Reduced motion or Motion: Essential gives a short still version.
 */
import { SkipForward } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CountUp, dayPart, prefersStill } from '@/components/motion';
import { useTheme } from '@/components/theme';
import { get } from '@/lib/api';
import { PRODUCT_ASSETS, PRODUCT_TAGLINE } from '@/lib/branding';
import { hasFeature, type Me } from '@/lib/types';
import type { Snapshot } from '@/components/dashboard/overview';

export const INTRO_PENDING_KEY = 'samptrek.intro.pending';
export const INTRO_PLAY_EVENT = 'samptrek:intro-play';
const lastKey = (id: string) => `samptrek.intro.last.${id}`;
const today = () => new Date().toISOString().slice(0, 10);

/** Called by the sign-in page right before it opens the app. */
export function markIntroPending() {
  try { sessionStorage.setItem(INTRO_PENDING_KEY, '1'); } catch { /* storage blocked: no intro */ }
}

/** Whether the welcome should play now: once after each sign-in (or once a day), never for observers or login-as. */
export function useIntro(me: Me | null) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!me || me.loginAs || me.observing || me.mfa?.setupRequired) return;
    let pending = false;
    try { pending = sessionStorage.getItem(INTRO_PENDING_KEY) === '1'; sessionStorage.removeItem(INTRO_PENDING_KEY); } catch { /* ignore */ }
    if (!pending) return;
    const pref = (me.preferences as { intro?: string } | undefined)?.intro ?? 'every';
    if (pref === 'off') return;
    try {
      if (pref === 'daily' && localStorage.getItem(lastKey(me.user.id)) === today()) return;
      localStorage.setItem(lastKey(me.user.id), today());
    } catch { /* ignore */ }
    setShow(true);
  }, [me]);
  useEffect(() => {
    const play = () => setShow(true);
    window.addEventListener(INTRO_PLAY_EVENT, play);
    return () => window.removeEventListener(INTRO_PLAY_EVENT, play);
  }, []);
  return { show, done: useCallback(() => setShow(false), []) };
}

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 0 : 2 });

export function CinematicIntro({ me, onDone }: { me: Me; onDone: () => void }) {
  const { update } = useTheme();
  const still = useMemo(() => prefersStill(), []);
  const total = still ? 3200 : 8200;
  const [phase, setPhase] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [never, setNever] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const neverRef = useRef(false);
  neverRef.current = never;
  const first = me.user.name.split(/\s+/)[0] || me.user.name;
  const greet = useMemo(() => dayPart(), []);
  const appName = me.branding?.custom ? me.branding.appName : 'SampTrek';

  useEffect(() => {
    if (hasFeature(me, 'dashboard')) get<Snapshot>('/dashboard/snapshot').then(setSnap).catch(() => undefined);
  }, [me]);

  const finish = useCallback(() => {
    if (neverRef.current) update({ intro: 'off' });
    setLeaving(true);
    setTimeout(onDone, still ? 0 : 650);
  }, [onDone, still, update]);

  useEffect(() => {
    skipRef.current?.focus();
    const steps = still ? [0, 300, 600, 900, 1800] : [0, 1500, 2500, 3500, 6200];
    const timers = steps.map((t, i) => setTimeout(() => setPhase(i + 1), t));
    timers.push(setTimeout(finish, total));
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { timers.forEach(clearTimeout); window.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [finish, still, total]);

  const day = snap?.periods.find((p) => p.id === 'today');
  const month = snap?.periods.find((p) => p.id === 'month');
  const cards = snap
    ? [
        { label: 'Live projects', value: snap.projects.live, sub: `${snap.projects.all.toLocaleString()} ${snap.projects.all === 1 ? 'project' : 'projects'} in all`, fmt: (n: number) => Math.round(n).toLocaleString() },
        { label: 'Completes today', value: day?.completes ?? 0, sub: day?.conversion != null ? `${day.conversion}% conversion` : `${(day?.clicks ?? 0).toLocaleString()} clicks`, fmt: (n: number) => Math.round(n).toLocaleString() },
        { label: `Revenue this month`, value: month?.revenue ?? 0, sub: snap.currency, fmt: money },
      ]
    : [
        { label: 'Organisation', text: me.organization.name, sub: (me.user.role.charAt(0) + me.user.role.slice(1).toLowerCase()).replace('_', ' ') },
        { label: 'Today', text: new Date().toLocaleDateString(undefined, { weekday: 'long' }), sub: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) },
        { label: 'Your workspace', text: 'Ready', sub: 'Everything has loaded' },
      ];

  return (
    <div className="intro-root" role="dialog" aria-modal="true" aria-label={`Welcome to ${appName}`} data-leaving={leaving}>
      <div className="intro-sky" aria-hidden />
      {!still && (
        <div className="intro-particles" aria-hidden>
          {Array.from({ length: 22 }, (_, i) => (
            <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDuration: `${6 + (i % 5) * 1.7}s`, animationDelay: `${-(i % 7) * 0.9}s`, width: i % 3 ? 3 : 5, height: i % 3 ? 3 : 5 }} />
          ))}
        </div>
      )}
      {!still && <div className="intro-beam" aria-hidden />}
      {!still && <><span className="intro-burst" aria-hidden /><span className="intro-burst b2" aria-hidden /></>}

      <div className="relative z-10 flex h-full flex-col items-center justify-center px-6 text-center" style={{ perspective: 900 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={me.branding?.iconUrl || PRODUCT_ASSETS.icon} alt="" className="intro-logo h-20 w-20 object-contain sm:h-24 sm:w-24" />

        {phase >= 2 && (
          <div className="mt-6 max-w-3xl">
            <p className="intro-fade text-sm font-semibold uppercase tracking-[0.3em] text-white/75">{greet.hello}</p>
            <h1 className="intro-reveal mt-2 text-4xl font-extrabold leading-tight tracking-tight sm:text-6xl" aria-label={first} style={{ perspective: 600 }}>
              {first.split('').map((c, i) => (
                <span key={i} className="bg-gradient-to-br from-white via-white to-white/60 bg-clip-text text-transparent" style={{ animationDelay: `${i * 55}ms` }}>{c === ' ' ? '\u00a0' : c}</span>
              ))}
            </h1>
          </div>
        )}
        {phase >= 3 && <p className="intro-fade mt-3 max-w-xl text-base text-white/80 sm:text-lg">{greet.line}</p>}

        {phase >= 4 && (
          <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3" style={{ perspective: 900 }}>
            {cards.map((c, i) => (
              <div key={c.label} className="intro-card min-w-0 p-4 text-left" style={{ animationDelay: `${i * 160}ms` }}>
                <div className="truncate text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">{c.label}</div>
                <div className="mt-1 truncate text-3xl font-bold tabular-nums">
                  {'value' in c ? <CountUp value={c.value as number} format={c.fmt} duration={1400} /> : <span className="capitalize">{c.text}</span>}
                </div>
                <div className="mt-0.5 truncate text-xs text-white/70">{c.sub}</div>
              </div>
            ))}
          </div>
        )}

        {phase >= 5 && (
          <p className="intro-fade mt-8 text-lg font-semibold tracking-wide">
            <span className="bg-gradient-to-r from-white via-[rgb(var(--accent3))] to-white bg-clip-text text-transparent">{appName === 'SampTrek' ? PRODUCT_TAGLINE : `Welcome to ${appName}`}</span>
          </p>
        )}
      </div>

      <div className="absolute right-4 top-4 z-20 flex flex-col items-end gap-2 sm:right-6 sm:top-6">
        <button ref={skipRef} onClick={finish} className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/10 px-4 py-2 text-sm font-semibold text-white backdrop-blur transition-colors hover:bg-white/20">
          Skip intro <SkipForward className="h-4 w-4" aria-hidden />
        </button>
        <label className="flex cursor-pointer items-center gap-2 rounded-full bg-black/20 px-3 py-1 text-xs text-white/85 backdrop-blur">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} className="h-3.5 w-3.5 accent-white" />
          Don&rsquo;t play this again
        </label>
      </div>
      <div className="intro-progress" style={{ animationDuration: `${total}ms`, width: '100%' }} aria-hidden />
    </div>
  );
}
