'use client';
/**
 * When a cinematic greeting plays (docs/CINEMATIC_GREETINGS.md). The stage itself is
 * components/greeting/stage.tsx; the lines and themes are lib/greetings.ts.
 *
 * Triggers, at most one greeting at a time and never over the product tour:
 *   - after signing in (each sign-in, or once a day: Appearance & Themes → Greetings)
 *   - the first visit of the day, even without a new sign-in
 *   - occasions: first sign-in ever, welcome back after days away, birthday, work anniversary,
 *     festivals and announcements an admin scheduled, achievements from real records
 *   - Replay from Appearance & Themes, previews from Settings → Greetings, or any screen that
 *     sends the `samptrek:intro-play` event (with a Scene as detail, or none for today's greeting)
 * Never for login-as, Super Admin observe, portals or while two-step setup is required. The same
 * greeting is remembered per day on this device, so refreshing or moving between pages never
 * replays it. Ordinary notifications (the bell) stay separate.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { GreetingStage } from '@/components/greeting/stage';
import { get } from '@/lib/api';
import { compose, DEFAULT_SETTINGS, localDate, type Scene, type Today } from '@/lib/greetings';
import { hasFeature, type Me } from '@/lib/types';

export const INTRO_PENDING_KEY = 'samptrek.intro.pending';
export const INTRO_PLAY_EVENT = 'samptrek:intro-play';
const seenKey = (id: string) => `samptrek.greet.seen.${id}`;
const dayKey = (id: string) => `samptrek.greet.day.${id}`;

/** Called by the sign-in page right before it opens the app. */
export function markIntroPending() {
  try { sessionStorage.setItem(INTRO_PENDING_KEY, '1'); } catch { /* storage blocked: no greeting */ }
}

/** Ask the greeting stage to play: today's greeting, or a given scene (previews, achievements). */
export function playGreeting(scene?: Scene) {
  window.dispatchEvent(new CustomEvent(INTRO_PLAY_EVENT, { detail: scene }));
}

function readSeen(id: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(seenKey(id)) || '{}') as Record<string, string>; } catch { return {}; }
}
function remember(id: string, key: string) {
  try {
    const seen = readSeen(id);
    const cutoff = Date.now() - 400 * 86400000;
    for (const [k, v] of Object.entries(seen)) if (Date.parse(v) < cutoff) delete seen[k];
    seen[key] = localDate();
    localStorage.setItem(seenKey(id), JSON.stringify(seen));
    localStorage.setItem(dayKey(id), localDate());
  } catch { /* ignore */ }
}

const EMPTY: Today = { settings: DEFAULT_SETTINGS, firstLogin: false, daysAway: null, birthday: false, anniversaryYears: null, achievements: [], custom: [] };
const firstName = (me: Me) => me.user.name.split(/\s+/)[0] || me.user.name;
const who = (me: Me) => ({ first: firstName(me), org: me.organization.name });
const isStaff = (me: Me) => me.user.role !== 'CLIENT_USER' && me.user.role !== 'VENDOR_USER';

/** Today's facts from the API; falls back to time of day only if the API is older or offline. */
async function today(): Promise<Today> {
  const now = new Date();
  const q = new URLSearchParams({ date: localDate(now), offset: String(-now.getTimezoneOffset()) });
  try { return { ...EMPTY, ...(await get<Today>(`/greetings/today?${q}`)) }; } catch { return EMPTY; }
}

/** Decides whether a greeting plays now, and which one. */
export function useIntro(me: Me | null) {
  const [scene, setScene] = useState<Scene | null>(null);
  const [preview, setPreview] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!me || started.current || me.loginAs || me.observing || me.mfa?.setupRequired || !isStaff(me)) return;
    started.current = true;
    let pending = false;
    try { pending = sessionStorage.getItem(INTRO_PENDING_KEY) === '1'; sessionStorage.removeItem(INTRO_PENDING_KEY); } catch { /* ignore */ }
    let firstToday = true;
    try { firstToday = localStorage.getItem(dayKey(me.user.id)) !== localDate(); } catch { /* ignore */ }
    if (!pending && !firstToday) return; // already greeted today on this device: nothing to fetch

    const prefs = (me.preferences ?? {}) as { intro?: 'every' | 'daily' | 'off'; greetOccasions?: boolean };
    const mine = prefs.intro ?? 'every';
    void today().then((t) => {
      const org = t.settings.frequency;
      if (org === 'off') return;
      const everyday = org !== 'occasions' && mine !== 'off' && (firstToday || (pending && mine === 'every' && org === 'login'));
      const occasions = prefs.greetOccasions !== false;
      if (!everyday && !occasions) return;
      const scenes = compose(t, who(me), { userId: me.user.id, onlyOccasions: !everyday, showAchievements: hasFeature(me, 'dashboard') });
      const seen = readSeen(me.user.id);
      const everydayCats = new Set(['morning', 'afternoon', 'evening', 'night', 'welcome', 'back']);
      const next = scenes.find((s) => {
        const isEveryday = everydayCats.has(s.category);
        if (isEveryday && !everyday) return false;
        if (!isEveryday && !occasions) return false;
        // A fresh sign-in may replay the time-of-day greeting; occasions play once.
        if (isEveryday && pending && mine === 'every' && org === 'login') return true;
        return !seen[s.key];
      });
      if (!next) return;
      remember(me.user.id, next.key);
      setPreview(false);
      setScene(next);
    });
  }, [me]);

  useEffect(() => {
    const play = (e: Event) => {
      const given = (e as CustomEvent<Scene | undefined>).detail;
      if (given) { setPreview(true); setScene(given); return; }
      if (!me) return;
      void today().then((t) => {
        const s = compose(t, who(me), { userId: me.user.id, showAchievements: hasFeature(me, 'dashboard') })[0];
        if (s) { setPreview(false); setScene(s); }
      });
    };
    window.addEventListener(INTRO_PLAY_EVENT, play);
    return () => window.removeEventListener(INTRO_PLAY_EVENT, play);
  }, [me]);

  return { show: !!scene, scene, preview, done: useCallback(() => setScene(null), []) };
}

/** The layout renders this while `useIntro().show` is true. */
export function CinematicIntro({ me, onDone, scene, preview }: { me: Me; onDone: () => void; scene?: Scene | null; preview?: boolean }) {
  const s = scene ?? null;
  if (!s) return null;
  return <GreetingStage me={me} scene={s} onDone={onDone} preview={preview} />;
}
