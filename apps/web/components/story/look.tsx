'use client';
import clsx from 'clsx';
import { Activity, Orbit, Waves } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { prefersStill, useOnScreen } from '@/components/motion';
import type { Milestone } from './story-ui';

/**
 * Three dashboard designs Kunal can compare on the real dashboards (2026-12-31: "no solid colour design, new
 * attractive design with moving elements"). Each is a data-look on the dashboard wrapper; app/story-looks.css
 * holds the look. Moving parts use transform, opacity and SVG strokes only (no blur), run only while on screen,
 * and stop for reduced motion and Motion: Essential.
 */
export const LOOKS = [
  { id: 'aurora', label: 'Aurora', hint: 'Deep night hero with flowing light ribbons, glowing outline cards', icon: Waves },
  { id: 'orbit', label: 'Orbit', hint: 'Bright and airy, projects orbit the logo, soft tinted cards', icon: Orbit },
  { id: 'pulse', label: 'Pulse', hint: 'Bold live colour, heartbeat line, moving milestone ticker', icon: Activity },
] as const;
export type Look = (typeof LOOKS)[number]['id'];
const KEY = 'samptrek.dashboardLook';
const EVENT = 'samptrek:look';

export function useLook(): [Look, (l: Look) => void] {
  const [look, setLook] = useState<Look>('aurora');
  useEffect(() => {
    const read = () => { const v = localStorage.getItem(KEY); if (v && LOOKS.some((l) => l.id === v)) setLook(v as Look); };
    read();
    window.addEventListener(EVENT, read);
    return () => window.removeEventListener(EVENT, read);
  }, []);
  return [look, (l: Look) => { localStorage.setItem(KEY, l); window.dispatchEvent(new Event(EVENT)); }];
}

/** Wraps a dashboard: sets its look and shows the design switch above it. */
export function StoryLook({ section, children, className }: { section: string; children: ReactNode; className?: string }) {
  const [look, setLook] = useLook();
  return (
    <div data-section={section} data-look={look} className={clsx('story-look', className)}>
      <div className="look-switch" role="radiogroup" aria-label="Dashboard design">
        <span className="ls-title">Dashboard design</span>
        {LOOKS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={look === l.id} title={l.hint} onClick={() => setLook(l.id)} className={clsx(look === l.id && 'on')}>
            <l.icon className="h-3.5 w-3.5" aria-hidden />{l.label}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** A wave that repeats every 600 units across 2400, so sliding it by half loops without a jump. */
const wave = (y: number, a: number) => `M0 ${y}` + Array.from({ length: 4 }, (_, k) => ` C ${k * 600 + 200} ${y - a} ${k * 600 + 400} ${y + a} ${(k + 1) * 600} ${y}`).join('');

/** The moving layer inside a dashboard hero; what it draws depends on the look. */
export function HeroFx({ milestones = [] }: { milestones?: Milestone[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useOnScreen(ref);
  return (
    <div ref={ref} className="hero-fx" aria-hidden>
      {/* Aurora: three light ribbons flowing sideways, sparks rising */}
      <svg className="fx-ribbons" viewBox="0 0 2400 300" preserveAspectRatio="none">
        <defs>
          <linearGradient id="fxr1" x1="0" x2="1"><stop offset="0" style={{ stopColor: 'var(--fx-a)', stopOpacity: 0 }} /><stop offset="0.5" style={{ stopColor: 'var(--fx-a)', stopOpacity: 0.9 }} /><stop offset="1" style={{ stopColor: 'var(--fx-b)', stopOpacity: 0 }} /></linearGradient>
          <linearGradient id="fxr2" x1="0" x2="1"><stop offset="0" style={{ stopColor: 'var(--fx-b)', stopOpacity: 0 }} /><stop offset="0.5" style={{ stopColor: 'var(--fx-b)', stopOpacity: 0.8 }} /><stop offset="1" style={{ stopColor: 'var(--fx-c)', stopOpacity: 0 }} /></linearGradient>
        </defs>
        <g className="r r1"><path d={wave(170, 80)} stroke="url(#fxr1)" /></g>
        <g className="r r2"><path d={wave(210, 60)} stroke="url(#fxr2)" /></g>
        <g className="r r3"><path d={wave(120, 55)} stroke="url(#fxr1)" /></g>
      </svg>
      <div className="fx-sparks">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} />)}</div>
      {/* Orbit: rings with planets turning around */}
      <div className="fx-orbit">
        <span className="o o1"><i /><i /></span>
        <span className="o o2"><i /><i /><i /></span>
        <span className="o o3"><i /><i /></span>
      </div>
      {/* Pulse: a heartbeat line running across */}
      <svg className="fx-pulse" viewBox="0 0 1200 120" preserveAspectRatio="none">
        <path d="M0 80 H 260 L 290 80 L 310 30 L 335 110 L 355 55 L 372 80 H 640 L 668 80 L 690 20 L 716 112 L 738 60 L 756 80 H 1200" />
      </svg>
      {milestones.length > 0 && (
        <div className="fx-ticker"><div>{[...milestones, ...milestones].map((m, i) => <span key={i}><b>{m.title}</b>{m.project ? ` · ${m.project}` : ''}</span>)}</div></div>
      )}
    </div>
  );
}

/** Counts a number up from zero the first time it is seen ("72 / 120" counts the 72, "60%" the 60). */
export function CountUp({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const m = /^(\D*)([\d,]+(?:\.\d+)?)(.*)$/.exec(text);
  const [shown, setShown] = useState(m ? `${m[1]}0${m[3]}` : text);
  useEffect(() => {
    const el = ref.current;
    if (!m || !el || prefersStill() || typeof IntersectionObserver === 'undefined') { setShown(text); return; }
    const target = Number(m[2].replace(/,/g, ''));
    const dec = m[2].includes('.') ? m[2].split('.')[1].length : 0;
    if (!Number.isFinite(target) || target === 0) { setShown(text); return; }
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 900);
        const v = target * (1 - Math.pow(1 - k, 3));
        setShown(`${m[1]}${v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })}${m[3]}`);
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return <span ref={ref}>{shown}</span>;
}
