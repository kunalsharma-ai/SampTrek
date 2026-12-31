'use client';
/**
 * The cinematic greeting stage (docs/CINEMATIC_GREETINGS.md). One scene, told as a short story:
 *
 *   1. atmosphere: the theme's sky, drifting light orbs, cinematic letterbox bars, particles
 *   2. the theme's animated emblem rises in, a light streak crosses the screen
 *   3. the opening line ("GOOD MORNING, KUNAL") writes itself letter by letter
 *   4. the main title enters with the scene's animation (letters, rise, zoom, wave or split)
 *   5. a light line draws under it and the subtitle slides up
 *   6. the supporting message, then story cards (achievements, or today's real numbers)
 *   7. Continue, Replay and the sound switch appear; the stage closes by itself after ~12 s
 *      (touching it holds it open) and exits through an iris of light.
 *
 * Only transform and opacity animate; at most 24 particles; nothing waits for it (the page loads
 * underneath). Reduced motion or Motion: Essential gives a calm still version.
 */
import { Play, RotateCcw, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '@/app/greeting.css';
import { CountUp, prefersStill } from '@/components/motion';
import { useTheme } from '@/components/theme';
import { Emblem } from '@/components/greeting/emblem';
import { get } from '@/lib/api';
import { PRODUCT_ASSETS, PRODUCT_TAGLINE } from '@/lib/branding';
import { THEMES, type Scene, type TitleAnimation } from '@/lib/greetings';
import { canPlayNow, playCue, stopSound, unlockSound } from '@/lib/greeting-sound';
import { hasFeature, type Me } from '@/lib/types';
import type { Snapshot } from '@/components/dashboard/overview';

const PHASES = [0, 450, 1150, 1850, 3200, 4000, 4800, 5800];
const STILL_PHASES = [0, 100, 200, 300, 400, 500, 600, 700];
const AUTO_CLOSE = 12500;
const STILL_CLOSE = 6000;

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: n >= 1000 ? 0 : 2 });

/** Title split into words (never broken inside a word, so nothing overlaps on small screens) and letters. */
function Title({ text, anim }: { text: string; anim: TitleAnimation }) {
  const words = text.split(/\s+/).filter(Boolean);
  let n = 0;
  return (
    <h1 className={`gx-title gx-a-${anim}`} aria-label={text}>
      {words.map((w, wi) => (
        <span key={wi} className="gx-word" aria-hidden style={{ ['--w' as string]: wi, ['--dir' as string]: wi % 2 ? 1 : -1 }}>
          {anim === 'rise' || anim === 'split' || anim === 'zoom'
            ? <span className="gx-ink">{w}</span>
            : w.split('').map((c, ci) => <span key={ci} className="gx-ch gx-ink" style={{ ['--i' as string]: n++ }}>{c}</span>)}
        </span>
      ))}
    </h1>
  );
}

function Particles({ kind, still }: { kind: string; still: boolean }) {
  if (still) return null;
  const count = kind === 'confetti' ? 24 : kind === 'stars' ? 22 : 18;
  return (
    <div className={`gx-particles gx-p-${kind}`} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} style={{ left: `${(i * 41 + 7) % 100}%`, top: kind === 'stars' ? `${(i * 29) % 90}%` : undefined, animationDuration: `${5 + (i % 6) * 1.3}s`, animationDelay: `${-((i * 7) % 11) * 0.6}s`, ['--hue' as string]: (i * 47) % 360, ['--s' as string]: 0.6 + (i % 4) * 0.25 }} />
      ))}
    </div>
  );
}

export interface StageProps {
  me: Me;
  scene: Scene;
  onDone: () => void;
  /** Preview from Settings: no "don't show again", no auto close. */
  preview?: boolean;
}

export function GreetingStage({ me, scene, onDone, preview }: StageProps) {
  const { prefs, update } = useTheme();
  const still = useMemo(() => prefersStill(), []);
  const look = THEMES[scene.theme] ?? THEMES.welcome;
  const [phase, setPhase] = useState(0);
  const [run, setRun] = useState(0);
  const [held, setHeld] = useState(!!preview);
  const [leaving, setLeaving] = useState(false);
  const [never, setNever] = useState(false);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const neverRef = useRef(false);
  neverRef.current = never;
  const soundPref = prefs.greetSound ?? 'ask';
  const volume = prefs.greetVolume ?? 60;
  const [soundOn, setSoundOn] = useState(soundPref === 'on');
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;
  const appName = me.branding?.custom ? me.branding.appName : 'SampTrek';
  const logo = me.branding?.iconUrl || PRODUCT_ASSETS.icon;

  useEffect(() => {
    if (!scene.chips.length && hasFeature(me, 'dashboard')) get<Snapshot>('/dashboard/snapshot').then(setSnap).catch(() => undefined);
  }, [me, scene.chips.length]);

  const cue = useCallback((c: Parameters<typeof playCue>[1]) => { if (soundRef.current) playCue(scene.sound, c, volume); }, [scene.sound, volume]);

  const finish = useCallback(() => {
    if (neverRef.current) update({ intro: 'off' });
    cue('close');
    setLeaving(true);
    setTimeout(() => { stopSound(); onDone(); }, still ? 0 : 750);
  }, [cue, onDone, still, update]);

  // The story timeline; Replay restarts it.
  useEffect(() => {
    setPhase(0);
    const steps = still ? STILL_PHASES : PHASES;
    // Saved "Sound: On": the sign-in click usually lets the browser play; if not, the switch stays visible.
    if (soundRef.current && !canPlayNow()) void unlockSound();
    const timers = steps.map((t, i) => setTimeout(() => {
      setPhase(i + 1);
      if (i === 0) cue('open');
      if (i === 3) setTimeout(() => cue('title'), still ? 0 : 450);
      if (i === 6) cue('accent');
    }, t));
    return () => timers.forEach(clearTimeout);
  }, [run, still, cue]);

  // Auto close unless held (touched, previewing or focused inside).
  useEffect(() => {
    if (held) return;
    const t = setTimeout(finish, still ? STILL_CLOSE : AUTO_CLOSE);
    return () => clearTimeout(t);
  }, [held, finish, still, run]);

  useEffect(() => {
    skipRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && finish();
    window.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.body.style.overflow = prev; stopSound(); };
  }, [finish]);

  // Layered parallax that follows the pointer, written straight to CSS variables (no re-render).
  useEffect(() => {
    const el = rootRef.current;
    if (!el || still) return;
    let raf = 0;
    const move = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        el.style.setProperty('--mx', String(e.clientX / window.innerWidth - 0.5));
        el.style.setProperty('--my', String(e.clientY / window.innerHeight - 0.5));
      });
    };
    el.addEventListener('pointermove', move);
    return () => { el.removeEventListener('pointermove', move); cancelAnimationFrame(raf); };
  }, [still]);

  async function toggleSound() {
    if (soundOn) {
      setSoundOn(false);
      stopSound();
      update({ greetSound: 'off' });
      return;
    }
    await unlockSound();
    setSoundOn(true);
    soundRef.current = true;
    update({ greetSound: 'on' });
    playCue(scene.sound, 'title', volume);
  }

  const wait = (n: number) => (phase >= n ? '' : ' gx-wait');
  const replay = () => { stopSound(); setRun((r) => r + 1); };

  const day = snap?.periods.find((p) => p.id === 'today');
  const month = snap?.periods.find((p) => p.id === 'month');
  const chips: { label: string; value?: number; fmt?: (n: number) => string; text?: string; sub: string }[] = scene.chips.length
    ? scene.chips.map((c) => ({ label: 'Milestone', text: c.title, sub: c.detail }))
    : snap
      ? [
          { label: 'Live projects', value: snap.projects.live, fmt: (n) => Math.round(n).toLocaleString(), sub: `${snap.projects.all.toLocaleString()} ${snap.projects.all === 1 ? 'project' : 'projects'} in all` },
          { label: 'Completes today', value: day?.completes ?? 0, fmt: (n) => Math.round(n).toLocaleString(), sub: day?.conversion != null ? `${day.conversion}% conversion` : `${(day?.clicks ?? 0).toLocaleString()} clicks` },
          { label: 'Revenue this month', value: month?.revenue ?? 0, fmt: money, sub: snap.currency },
        ]
      : [];

  const vars = {
    ['--gx-a' as string]: look.sky[0], ['--gx-b' as string]: look.sky[1], ['--gx-c' as string]: look.sky[2],
    ['--gx-glow' as string]: look.glow, ['--gx-glow2' as string]: look.glow2,
  };

  return (
    <div
      ref={rootRef}
      className="gx-root"
      role="dialog"
      aria-modal="true"
      aria-label={`${scene.lines.eyebrow}. ${scene.lines.title}`}
      data-leaving={leaving}
      data-still={still}
      data-phase={phase}
      data-cat={scene.category}
      style={vars}
      onPointerDown={() => setHeld(true)}
      onFocusCapture={(e) => { if ((e.target as Element) !== skipRef.current) setHeld(true); }}
    >
      <div key={`bg${run}`} className="gx-bg" aria-hidden>
        <div className="gx-sky" />
        <div className="gx-orb o1" /><div className="gx-orb o2" /><div className="gx-orb o3" />
        {!still && <div className="gx-rays" />}
        <Particles kind={look.particles} still={still} />
        {!still && <div className="gx-streak" />}
        <div className="gx-vignette" />
      </div>
      {!still && <><div className="gx-bar top" aria-hidden /><div className="gx-bar bottom" aria-hidden /></>}

      <div key={`c${run}`} className="gx-stage">
        <div className="gx-content">
          {/* Everything is laid out from the start (hidden until its moment), so nothing jumps as the story unfolds. */}
          <div className={`gx-emblem${wait(2)}`} aria-hidden><span className="gx-halo" /><Emblem kind={look.emblem} logo={logo} /></div>
          <p className={`gx-eyebrow${wait(3)}`} aria-hidden>
            {(() => { let n = 0; return scene.lines.eyebrow.split(' ').map((w, wi) => (
              // Letters grouped per word, so a line only ever breaks between words.
              <span key={wi} className="gx-eword">{w.split('').map((c, ci) => <span key={ci} style={{ ['--i' as string]: n++ }}>{c}</span>)}{(n++, ' ')}</span>
            )); })()}
          </p>
          <div className={wait(4).trim() || undefined}><Title text={scene.lines.title} anim={scene.animation} /></div>
          <span className={`gx-rule${wait(5)}`} aria-hidden />
          {scene.lines.subtitle && <p className={`gx-sub${wait(5)}`}>{scene.lines.subtitle}</p>}
          {scene.lines.message && <p className={`gx-msg${wait(6)}`}>{scene.lines.message}</p>}

          {chips.length > 0 && (
            <div className={`gx-chips ${chips.length === 1 ? 'one' : chips.length === 2 ? 'two' : ''}${wait(7)}`}>
              {chips.map((c, i) => (
                <div key={c.label + i} className="gx-chip" style={{ ['--i' as string]: i }}>
                  <div className="gx-chip-label">{c.label}</div>
                  <div className="gx-chip-value">
                    {c.value != null ? (phase >= 7 ? <CountUp value={c.value} format={c.fmt} duration={1400} /> : '0') : c.text}
                  </div>
                  <div className="gx-chip-sub">{c.sub}</div>
                </div>
              ))}
            </div>
          )}

          <div className={`gx-actions${wait(8)}`}>
            <button type="button" onClick={finish} className="gx-go">{preview ? 'Close preview' : 'Let\u2019s go'} <Play className="h-4 w-4" aria-hidden /></button>
            <button type="button" onClick={replay} className="gx-ghost"><RotateCcw className="h-4 w-4" aria-hidden /> Replay</button>
            <p className="gx-tag">{appName === 'SampTrek' ? PRODUCT_TAGLINE : `Welcome to ${appName}`}</p>
            {!preview && (
              <label className="gx-never">
                <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
                Don&rsquo;t play greetings after sign-in
              </label>
            )}
          </div>
        </div>
      </div>

      <div className="gx-top">
        <button type="button" onClick={toggleSound} className="gx-pill" aria-pressed={soundOn} title={soundOn ? 'Turn greeting sound off' : 'Play greetings with sound'}>
          {soundOn ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
          <span>{soundOn ? 'Sound on' : soundPref === 'ask' ? 'Play with sound' : 'Sound off'}</span>
        </button>
        <button ref={skipRef} type="button" onClick={finish} className="gx-pill">Skip <SkipForward className="h-4 w-4" aria-hidden /></button>
      </div>
      {!held && <div key={`p${run}`} className="gx-progress" style={{ animationDuration: `${still ? STILL_CLOSE : AUTO_CLOSE}ms` }} aria-hidden />}
    </div>
  );
}
