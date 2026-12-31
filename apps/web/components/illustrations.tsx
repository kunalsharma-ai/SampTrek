'use client';
/**
 * Lightweight 3D (isometric) vector illustrations, one per section (docs/EXPERIENCE_REDESIGN.md).
 * They are drawn in the section's colours (--sec-a / --sec-b), so they follow the theme, stay sharp
 * at any size and add no image downloads. Purely decorative: always aria-hidden.
 */
import { useId } from 'react';
import type { SectionId } from '@/lib/sections';

type P = { id: string };

/** An isometric box standing on (cx, cy): top lit, left in colour A, right in colour B. */
function Box({ id, cx, cy, a, h, tone = 'a' }: P & { cx: number; cy: number; a: number; h: number; tone?: 'a' | 'b' }) {
  const b = a / 2;
  const top = `${cx},${cy - h - b} ${cx + a},${cy - h} ${cx},${cy - h + b} ${cx - a},${cy - h}`;
  const left = `${cx - a},${cy - h} ${cx},${cy - h + b} ${cx},${cy + b} ${cx - a},${cy}`;
  const right = `${cx + a},${cy - h} ${cx},${cy - h + b} ${cx},${cy + b} ${cx + a},${cy}`;
  const fill = tone === 'a' ? `url(#${id}-a)` : `url(#${id}-b)`;
  return (
    <g>
      <polygon points={left} fill={fill} />
      <polygon points={right} fill={fill} />
      <polygon points={right} fill="#000" opacity={0.28} />
      <polygon points={top} fill={fill} />
      <polygon points={top} fill="#fff" opacity={0.38} />
    </g>
  );
}

function Sphere({ id, cx, cy, r, tone = 'a' }: P & { cx: number; cy: number; r: number; tone?: 'a' | 'b' | 'c' }) {
  return (
    <g>
      <ellipse cx={cx} cy={cy + r + 6} rx={r * 0.8} ry={r * 0.22} fill="#000" opacity={0.12} />
      <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-s${tone})`} />
      <ellipse cx={cx - r * 0.35} cy={cy - r * 0.4} rx={r * 0.28} ry={r * 0.18} fill="#fff" opacity={0.55} />
    </g>
  );
}

/** A flat cylinder (coin, disc) seen from above at an angle. */
function Disc({ id, cx, cy, rx, h, tone = 'a' }: P & { cx: number; cy: number; rx: number; h: number; tone?: 'a' | 'b' }) {
  const ry = rx * 0.42;
  const fill = `url(#${id}-${tone})`;
  return (
    <g>
      <path d={`M${cx - rx},${cy} v${h} a${rx},${ry} 0 0 0 ${rx * 2},0 v${-h} z`} fill={fill} />
      <path d={`M${cx - rx},${cy} v${h} a${rx},${ry} 0 0 0 ${rx * 2},0 v${-h} z`} fill="#000" opacity={0.22} />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={fill} />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="#fff" opacity={0.32} />
    </g>
  );
}

function Defs({ id }: P) {
  return (
    <defs>
      <linearGradient id={`${id}-a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: 'var(--sec-a)' }} /><stop offset="1" style={{ stopColor: 'var(--sec-b)' }} /></linearGradient>
      <linearGradient id={`${id}-b`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: 'var(--sec-b)' }} /><stop offset="1" style={{ stopColor: 'var(--sec-a)' }} /></linearGradient>
      <radialGradient id={`${id}-sa`} cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.35" style={{ stopColor: 'var(--sec-a)' }} /><stop offset="1" style={{ stopColor: 'var(--sec-b)' }} /></radialGradient>
      <radialGradient id={`${id}-sb`} cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.35" style={{ stopColor: 'var(--sec-b)' }} /><stop offset="1" style={{ stopColor: 'var(--sec-a)' }} /></radialGradient>
      <radialGradient id={`${id}-sc`} cx="0.35" cy="0.3" r="0.8"><stop offset="0" stopColor="#fff" stopOpacity="0.9" /><stop offset="0.4" style={{ stopColor: 'rgb(var(--accent3))' }} /><stop offset="1" style={{ stopColor: 'var(--sec-a)' }} /></radialGradient>
    </defs>
  );
}

function Scene({ section, id }: { section: SectionId } & P) {
  switch (section) {
    case 'dashboard':
      return (
        <>
          <Box id={id} cx={80} cy={92} a={58} h={6} tone="b" />
          <Box id={id} cx={46} cy={86} a={10} h={18} />
          <Box id={id} cx={68} cy={92} a={10} h={32} />
          <Box id={id} cx={90} cy={86} a={10} h={46} tone="b" />
          <Box id={id} cx={112} cy={92} a={10} h={62} />
          <g className="ill-float"><Sphere id={id} cx={134} cy={22} r={10} tone="c" /></g>
          <polyline points="30,52 58,40 80,46 104,22 126,30" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
        </>
      );
    case 'clients':
      return (
        <>
          <Box id={id} cx={80} cy={96} a={60} h={5} tone="b" />
          <Box id={id} cx={56} cy={84} a={16} h={44} />
          <Box id={id} cx={92} cy={92} a={18} h={68} tone="b" />
          <Box id={id} cx={124} cy={88} a={13} h={30} />
          {[0, 1, 2, 3, 4].map((r) => <rect key={r} x={98} y={36 + r * 11} width={8} height={5} rx={1} fill="#fff" opacity={0.7} />)}
          {[0, 1, 2].map((r) => <rect key={r} x={46} y={50 + r * 10} width={6} height={4} rx={1} fill="#fff" opacity={0.6} />)}
          <g className="ill-float"><Sphere id={id} cx={28} cy={30} r={8} tone="c" /></g>
        </>
      );
    case 'vendors':
      return (
        <>
          <g stroke="var(--sec-a)" strokeWidth="2.5" opacity="0.55">
            <line x1="80" y1="56" x2="34" y2="30" /><line x1="80" y1="56" x2="132" y2="28" /><line x1="80" y1="56" x2="40" y2="92" /><line x1="80" y1="56" x2="128" y2="90" />
          </g>
          <Sphere id={id} cx={80} cy={56} r={20} />
          <g className="ill-float"><Sphere id={id} cx={34} cy={30} r={9} tone="b" /></g>
          <Sphere id={id} cx={132} cy={28} r={11} tone="c" />
          <Sphere id={id} cx={40} cy={90} r={8} tone="c" />
          <g className="ill-float-slow"><Sphere id={id} cx={128} cy={88} r={10} tone="b" /></g>
        </>
      );
    case 'projects':
      return (
        <>
          <Box id={id} cx={80} cy={98} a={54} h={8} tone="b" />
          <Box id={id} cx={80} cy={82} a={46} h={8} />
          <Box id={id} cx={80} cy={66} a={38} h={8} tone="b" />
          <g className="ill-float">
            <Box id={id} cx={80} cy={44} a={24} h={10} />
            <path d="M70 26 l7 6 l13 -12" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
          <Sphere id={id} cx={142} cy={34} r={7} tone="c" />
        </>
      );
    case 'fieldwork':
      return (
        <>
          <ellipse cx={80} cy={62} rx={62} ry={20} fill="none" stroke="var(--sec-b)" strokeWidth="2" opacity="0.6" />
          <Sphere id={id} cx={80} cy={56} r={28} />
          <path d="M54 56 h10 l6 -14 l9 28 l7 -20 l5 6 h15" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.9" />
          <g className="ill-orbit"><Sphere id={id} cx={140} cy={60} r={7} tone="c" /></g>
        </>
      );
    case 'reports':
      return (
        <>
          <Disc id={id} cx={62} cy={66} rx={40} h={14} />
          <path d="M62 66 L62 49 A40 17 0 0 1 100 60 Z" fill="#fff" opacity="0.55" />
          <g className="ill-float">
            <Box id={id} cx={124} cy={92} a={9} h={26} tone="b" />
            <Box id={id} cx={142} cy={84} a={9} h={44} />
          </g>
          <Sphere id={id} cx={22} cy={28} r={7} tone="c" />
        </>
      );
    case 'finance':
      return (
        <>
          {[0, 1, 2, 3].map((i) => <Disc key={i} id={id} cx={58} cy={92 - i * 12} rx={26} h={9} tone={i % 2 ? 'b' : 'a'} />)}
          {[0, 1].map((i) => <Disc key={i} id={id} cx={112} cy={96 - i * 12} rx={22} h={9} tone={i % 2 ? 'a' : 'b'} />)}
          <g className="ill-float"><Disc id={id} cx={120} cy={32} rx={16} h={6} /><text x={120} y={36} textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">$</text></g>
        </>
      );
    case 'workspace':
      return (
        <>
          <g className="ill-float">
            <rect x={22} y={20} width={78} height={44} rx={14} fill={`url(#${id}-a)`} />
            <path d="M40 64 l-6 14 l18 -14 z" fill={`url(#${id}-a)`} />
            {[0, 1, 2].map((d) => <circle key={d} cx={46 + d * 15} cy={42} r={4} fill="#fff" opacity={0.85} />)}
          </g>
          <g className="ill-float-slow">
            <rect x={74} y={54} width={70} height={40} rx={13} fill={`url(#${id}-b)`} />
            <rect x={74} y={54} width={70} height={40} rx={13} fill="#fff" opacity={0.18} />
            <path d="M126 94 l6 12 l-16 -12 z" fill={`url(#${id}-b)`} />
            <path d="M96 74 l7 6 l14 -13" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </>
      );
    case 'help':
      return (
        <>
          <ellipse cx={80} cy={64} rx={44} ry={20} fill="none" stroke={`url(#${id}-a)`} strokeWidth="14" />
          <ellipse cx={80} cy={64} rx={44} ry={20} fill="none" stroke="#fff" strokeWidth="14" strokeDasharray="22 34" opacity="0.55" />
          <g className="ill-float">
            <Sphere id={id} cx={80} cy={40} r={20} tone="c" />
            <text x={80} y={48} textAnchor="middle" fontSize="24" fontWeight="800" fill="#fff">?</text>
          </g>
        </>
      );
    case 'appearance':
      return (
        <>
          <Sphere id={id} cx={58} cy={60} r={24} />
          <Sphere id={id} cx={98} cy={56} r={22} tone="c" />
          <g className="ill-float"><Sphere id={id} cx={80} cy={30} r={16} tone="b" /></g>
          <path d="M128 92 l14 -40 l14 40 z" fill={`url(#${id}-a)`} opacity="0.9" />
          <path d="M142 52 l14 40 h-14 z" fill="#fff" opacity="0.35" />
        </>
      );
    case 'account':
      return (
        <>
          <path d="M80 14 l40 14 v26 c0 26 -18 42 -40 50 c-22 -8 -40 -24 -40 -50 v-26 z" fill={`url(#${id}-a)`} />
          <path d="M80 14 l40 14 v26 c0 26 -18 42 -40 50 z" fill="#000" opacity="0.18" />
          <rect x={66} y={50} width={28} height={22} rx={5} fill="#fff" opacity={0.9} />
          <path d="M71 50 v-6 a9 9 0 0 1 18 0 v6" fill="none" stroke="#fff" strokeWidth="4" opacity={0.9} />
          <g className="ill-float"><Sphere id={id} cx={138} cy={30} r={8} tone="c" /></g>
        </>
      );
    default: // admin
      return (
        <>
          <g className="ill-spin" style={{ transformOrigin: '70px 58px' }}>
            {Array.from({ length: 8 }, (_, i) => (
              <rect key={i} x={64} y={22} width={12} height={16} rx={3} fill={`url(#${id}-a)`} transform={`rotate(${i * 45} 70 58)`} />
            ))}
            <circle cx={70} cy={58} r={28} fill={`url(#${id}-a)`} />
            <circle cx={70} cy={58} r={11} fill="#fff" opacity={0.85} />
          </g>
          <g className="ill-float"><Sphere id={id} cx={128} cy={70} r={16} tone="c" /></g>
          <Box id={id} cx={128} cy={34} a={10} h={10} tone="b" />
        </>
      );
  }
}

/** The 3D illustration of a section, sized by its container. */
export function SectionIllustration({ section, className }: { section: SectionId; className?: string }) {
  const id = `ill${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg viewBox="0 0 160 112" className={className} aria-hidden focusable="false">
      <Defs id={id} />
      <Scene section={section} id={id} />
    </svg>
  );
}
