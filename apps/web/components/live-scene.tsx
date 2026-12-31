'use client';
import clsx from 'clsx';
import { BadgeCheck, Ban, Check, KeyRound, LockKeyhole, MailCheck, Radar, ShieldCheck, Sparkles, Trophy, UserX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { prefersStill, useOnScreen } from '@/components/motion';

/**
 * Moving scenes for the signed-out pages and the website (docs/EXPERIENCE_REDESIGN.md).
 * ops     = respondents flow from three vendors through the security gate into a live fieldwork panel.
 * journey = a comet runs along the project road (won bid → plan → field → report → invoice) while a new workspace sets itself up.
 * secure  = a shield with a scanning ring and a key in orbit, for password pages.
 * Everything is HTML, CSS and inline SVG: no images, no 3D library. Movement is transforms and opacity
 * (the flowing dots use SVG motion paths). Sizes are in container units, so one scene fits any column.
 * The numbers and names are examples that show what SampTrek tells you, not real data.
 */
export type LiveSceneKind = 'ops' | 'journey' | 'secure';

/** Calls `fn` every `ms` while the page is visible and motion is allowed. */
function useTicker(ms: number, fn: () => void) {
  useEffect(() => {
    if (prefersStill()) return;
    const t = setInterval(() => { if (!document.hidden && document.querySelector('.ls[data-on]')) fn(); }, ms);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ms]);
}

const EVENTS = [
  { icon: BadgeCheck, tone: 'ok', title: 'Complete · US', text: 'Panel Delta · on target' },
  { icon: UserX, tone: 'bad', title: 'Duplicate blocked', text: 'Same device seen before' },
  { icon: BadgeCheck, tone: 'ok', title: 'Complete · UK', text: 'Survey Spring · 14 min' },
  { icon: Ban, tone: 'warn', title: 'UK quota closing', text: '64 of 70 filled' },
  { icon: BadgeCheck, tone: 'ok', title: 'Complete · IN', text: 'Kite Panels · 12 min' },
] as const;

/** The three vendor paths into the gate (gate centre at 210,165), then one path into the panel. */
const PATHS = [
  'M118,62 C168,62 168,165 210,165 L282,165',
  'M118,165 L282,165',
  'M118,268 C168,268 168,165 210,165 L282,165',
];
const BLOCKED = 'M118,268 C168,268 168,165 205,165';

function Flow({ still }: { still: boolean }) {
  return (
    <svg className="ls-flow" viewBox="0 0 520 330" aria-hidden>
      <defs>
        <linearGradient id="ls-line" x1="0" x2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.05" /><stop offset="1" stopColor="#fff" stopOpacity="0.45" /></linearGradient>
        <radialGradient id="ls-dot"><stop offset="0" stopColor="#fff" /><stop offset="0.45" stopColor="#a5f3fc" /><stop offset="1" stopColor="#a5f3fc" stopOpacity="0" /></radialGradient>
      </defs>
      {PATHS.map((d) => <path key={d} d={d} className="ls-track" />)}
      {PATHS.map((d) => <path key={`f${d}`} d={d} className="ls-dash" />)}
      {!still && PATHS.flatMap((d, i) => [0, 1, 2].map((k) => (
        <circle key={`${i}-${k}`} r="5" fill="url(#ls-dot)">
          <animateMotion dur={`${2.6 + i * 0.35}s`} begin={`${-(k * (2.6 + i * 0.35)) / 3 - i * 0.4}s`} repeatCount="indefinite" path={d} />
        </circle>
      )))}
      {!still && (
        <circle r="5" className="ls-bad">
          <animateMotion dur="3.4s" begin="-1.2s" repeatCount="indefinite" path={BLOCKED} keyPoints="0;1;1" keyTimes="0;0.7;1" calcMode="linear" />
          <animate attributeName="opacity" dur="3.4s" begin="-1.2s" repeatCount="indefinite" values="1;1;0;0" keyTimes="0;0.68;0.8;1" />
        </circle>
      )}
    </svg>
  );
}

function OpsScene() {
  const [done, setDone] = useState(96);
  const [ev, setEv] = useState(0);
  useTicker(1500, () => setDone((d) => (d >= 120 ? 84 : d + 1 + (d % 3 === 0 ? 1 : 0))));
  useTicker(2600, () => setEv((e) => (e + 1) % EVENTS.length));
  const still = typeof window === 'undefined' ? true : prefersStill();
  const e = EVENTS[ev];
  return (
    <>
      <Flow still={still} />
      {['Panel Delta', 'Survey Spring', 'Kite Panels'].map((v, i) => (
        <div key={v} className="ls-src" style={{ top: `${(62 + i * 103) / 3.3}%` }}><i style={{ animationDelay: `${i * -0.7}s` }} />{v}</div>
      ))}
      <div className="ls-gate"><i className="ls-scan" /><i className="ls-ping" /><ShieldCheck className="ls-gate-ic" /><span>Gate</span></div>
      <div className="ls-panel">
        <i className="ls-edge" />
        <div className="ls-head"><span className="ls-live"><i />Live</span><span>PRX10001</span></div>
        <div className="ls-big"><b key={done} className="ls-num">{done}</b><span>/ 120 completes</span></div>
        <div className="ls-bars">{[38, 52, 44, 66, 58, 74, 62, 86, 70, 92].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * -0.37}s` }} />)}</div>
        <svg className="ls-spark" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden><path d="M0,34 C20,30 30,26 48,27 S80,14 100,18 S140,8 160,10 S190,4 200,3" /></svg>
        {[['US', 86], ['UK', 64], ['IN', 92]].map(([c, p], i) => (
          <div key={c} className="ls-q"><span>{c}</span><i><b style={{ width: `${p}%`, animationDelay: `${i * 0.25}s` }} /></i><span>{p}%</span></div>
        ))}
      </div>
      <div key={ev} className={clsx('ls-toast', e.tone)}><e.icon className="h-[1.1em] w-[1.1em]" /><span><b>{e.title}</b><small>{e.text}</small></span></div>
    </>
  );
}

const ROAD = [
  { x: 52, y: 262, label: 'Won bid' }, { x: 152, y: 214, label: 'Plan' }, { x: 258, y: 196, label: 'Field' },
  { x: 362, y: 150, label: 'Report' }, { x: 466, y: 78, label: 'Invoice' },
];
const ROAD_D = 'M52,262 C96,236 116,220 152,214 S220,200 258,196 S330,170 362,150 S430,104 466,78';
const SETUP = ['Company details', 'Team invited', 'Clients and vendors', 'First project live'];

function JourneyScene() {
  const still = typeof window === 'undefined' ? true : prefersStill();
  return (
    <>
      <svg className="ls-flow" viewBox="0 0 520 330" aria-hidden>
        <path d={ROAD_D} className="ls-road" />
        <path d={ROAD_D} className="ls-road-glow" />
        {!still && (
          <g>
            <circle r="9" className="ls-comet-halo"><animateMotion dur="6s" repeatCount="indefinite" path={ROAD_D} /></circle>
            <circle r="4.5" fill="#fff"><animateMotion dur="6s" repeatCount="indefinite" path={ROAD_D} /></circle>
          </g>
        )}
      </svg>
      {ROAD.map((n, i) => (
        <div key={n.label} className="ls-node" style={{ left: `${n.x / 5.2}%`, top: `${n.y / 3.3}%`, animationDelay: `${i * 1.2}s` }}>
          <i />
          <span>{n.label}</span>
        </div>
      ))}
      <div className="ls-panel ls-setup">
        <i className="ls-edge" />
        <div className="ls-head"><span className="ls-live"><Sparkles className="h-[1em] w-[1em]" />Your workspace</span></div>
        <ul>
          {SETUP.map((s, i) => (
            <li key={s} style={{ animationDelay: `${i * 1.5}s` }}><i><Check className="h-[0.8em] w-[0.8em]" /></i>{s}</li>
          ))}
        </ul>
        <div className="ls-meter"><b /></div>
      </div>
      <div className="ls-toast ok ls-toast-r"><Trophy className="h-[1.1em] w-[1.1em]" /><span><b>Won bid arrived</b><small>Draft project ready</small></span></div>
    </>
  );
}

function SecureScene() {
  return (
    <>
      <div className="ls-shield">
        <i className="ls-ring r1" /><i className="ls-ring r2" /><i className="ls-scan big" />
        <i className="ls-ping" /><i className="ls-ping p2" />
        <div className="ls-orbit"><span><KeyRound className="h-[1.2em] w-[1.2em]" /></span></div>
        <div className="ls-shield-core"><LockKeyhole className="ls-lock" /><Check className="ls-check" /></div>
      </div>
      <div className="ls-toast ok ls-toast-tr"><MailCheck className="h-[1.1em] w-[1.1em]" /><span><b>Link sent</b><small>Works once, for a short time</small></span></div>
      <div className="ls-toast warn ls-toast-bl"><Radar className="h-[1.1em] w-[1.1em]" /><span><b>Signed out elsewhere</b><small>When you change it</small></span></div>
    </>
  );
}

export function LiveScene({ kind, className }: { kind: LiveSceneKind; className?: string }) {
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setReady(true), []);
  // Off screen: CSS animations pause (data-on) and the SVG motion paths pause too.
  useOnScreen(ref, (on) => ref.current?.querySelectorAll('svg').forEach((s) => (on ? s.unpauseAnimations() : s.pauseAnimations())));
  return (
    <div ref={ref} className={clsx('ls', className)} data-kind={kind} aria-hidden>
      <i className="ls-aura a" /><i className="ls-aura b" /><i className="ls-aura c" />
      <div className="ls-floor"><i /></div>
      {/* The animated parts start after the first paint, so the page shows at once and the server HTML matches. */}
      {ready && (kind === 'ops' ? <OpsScene /> : kind === 'journey' ? <JourneyScene /> : <SecureScene />)}
    </div>
  );
}
