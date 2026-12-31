/**
 * The animated picture in the middle of each greeting theme: flat, light SVG + CSS (Kunal: no 3D
 * or clay art). Classes are animated in app/greeting.css; colours come from the theme variables.
 */
import type { Emblem as EmblemId } from '@/lib/greetings';

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 3, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export function Emblem({ kind, logo }: { kind: EmblemId; logo: string }) {
  switch (kind) {
    case 'mark':
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={logo} alt="" className="gx-mark h-full w-full object-contain" />;
    case 'sun':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-sun">
          <g className="gx-sun-rays">{Array.from({ length: 12 }, (_, i) => <line key={i} x1="60" y1="8" x2="60" y2="20" {...stroke} transform={`rotate(${i * 30} 60 60)`} />)}</g>
          <circle className="gx-sun-core" cx="60" cy="60" r="26" fill="url(#gx-sun)" />
          <defs><radialGradient id="gx-sun"><stop offset="0" stopColor="#fff7d6" /><stop offset="1" stopColor="var(--gx-glow2)" /></radialGradient></defs>
          <path d="M8 96 Q60 84 112 96" {...stroke} strokeWidth={2} opacity={0.7} />
        </svg>
      );
    case 'sunburst':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-burst">
          <g className="gx-spin-slow">{Array.from({ length: 16 }, (_, i) => <path key={i} d="M60 60 L57 6 L63 6 Z" fill="currentColor" opacity={i % 2 ? 0.35 : 0.7} transform={`rotate(${i * 22.5} 60 60)`} />)}</g>
          <circle cx="60" cy="60" r="22" fill="currentColor" className="gx-pulse" />
        </svg>
      );
    case 'moon':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-moon">
          <path className="gx-moon" d="M78 22a38 38 0 1 0 20 56A32 32 0 0 1 78 22z" fill="currentColor" />
          {[[24, 30, 2.5], [98, 30, 2], [92, 96, 2.5], [30, 92, 1.8]].map(([x, y, r], i) => <circle key={i} className="gx-twinkle" style={{ animationDelay: `${i * 0.4}s` }} cx={x} cy={y} r={r} fill="currentColor" />)}
        </svg>
      );
    case 'stars':
      return (
        <svg viewBox="0 0 120 120" className="gx-em">
          {[[60, 54, 16], [26, 34, 7], [94, 30, 8], [88, 88, 6], [30, 90, 9]].map(([x, y, s], i) => (
            <path key={i} className="gx-twinkle" style={{ animationDelay: `${i * 0.35}s`, transformOrigin: `${x}px ${y}px` }} d={`M${x} ${y - s} L${x + s * 0.28} ${y - s * 0.28} L${x + s} ${y} L${x + s * 0.28} ${y + s * 0.28} L${x} ${y + s} L${x - s * 0.28} ${y + s * 0.28} L${x - s} ${y} L${x - s * 0.28} ${y - s * 0.28} Z`} fill="currentColor" />
          ))}
        </svg>
      );
    case 'door':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-door">
          <rect x="32" y="16" width="56" height="92" rx="6" {...stroke} />
          <rect x="36" y="20" width="48" height="84" rx="3" fill="currentColor" opacity={0.18} />
          <path className="gx-door-light" d="M36 104 L84 104 L118 120 L2 120 Z" fill="currentColor" opacity={0.35} />
          <g className="gx-door-leaf"><rect x="36" y="20" width="48" height="84" rx="3" fill="currentColor" opacity={0.85} /><circle cx="76" cy="64" r="3" fill="#0006" /></g>
        </svg>
      );
    case 'gift':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-gift">
          <rect x="24" y="54" width="72" height="54" rx="6" fill="currentColor" opacity={0.9} />
          <rect x="55" y="54" width="10" height="54" fill="var(--gx-glow2)" />
          <g className="gx-gift-lid">
            <rect x="18" y="40" width="84" height="16" rx="4" fill="currentColor" />
            <rect x="55" y="40" width="10" height="16" fill="var(--gx-glow2)" />
            <path d="M60 40 C48 22 30 30 44 40 M60 40 C72 22 90 30 76 40" {...stroke} stroke="var(--gx-glow2)" />
          </g>
          {Array.from({ length: 6 }, (_, i) => <circle key={i} className="gx-gift-pop" style={{ animationDelay: `${1 + i * 0.08}s`, ['--dx' as string]: `${(i - 2.5) * 14}px` }} cx="60" cy="40" r="3" fill={i % 2 ? 'var(--gx-glow2)' : 'currentColor'} />)}
        </svg>
      );
    case 'medal':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-medal">
          <path d="M42 8 L58 48 M78 8 L62 48" {...stroke} strokeWidth={8} stroke="var(--gx-glow2)" />
          <g className="gx-swing"><circle cx="60" cy="74" r="30" fill="currentColor" /><circle cx="60" cy="74" r="22" fill="none" stroke="var(--gx-glow2)" strokeWidth={3} /><path d="M60 60 l4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L60 83.6l-9.3 4.9 1.8-10.3-7.5-7.3 10.4-1.5z" fill="var(--gx-glow2)" /></g>
          <rect className="gx-shine" x="20" y="40" width="10" height="70" fill="#fff" opacity={0.5} />
        </svg>
      );
    case 'lantern':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-lantern">
          <path d="M60 4 V16" {...stroke} />
          <g className="gx-sway">
            <path d="M40 22 H80 L86 34 V82 L80 94 H40 L34 82 V34 Z" fill="currentColor" opacity={0.9} />
            <path d="M46 34 V82 M60 30 V86 M74 34 V82" stroke="#0003" strokeWidth={2} />
            <ellipse className="gx-flame" cx="60" cy="62" rx="9" ry="14" fill="var(--gx-glow2)" />
            <path d="M52 94 V108 M60 94 V112 M68 94 V108" {...stroke} stroke="var(--gx-glow2)" />
          </g>
        </svg>
      );
    case 'fireworks':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-fw">
          {[[60, 50, 0], [28, 36, 0.6], [92, 40, 1.1]].map(([x, y, d], k) => (
            <g key={k} className="gx-fw" style={{ animationDelay: `${d}s`, transformOrigin: `${x}px ${y}px` }}>
              {Array.from({ length: 12 }, (_, i) => <line key={i} x1={x} y1={y - 6} x2={x} y2={y - (k ? 18 : 26)} {...stroke} strokeWidth={2.5} stroke={i % 2 ? 'var(--gx-glow2)' : 'currentColor'} transform={`rotate(${i * 30} ${x} ${y})`} />)}
            </g>
          ))}
        </svg>
      );
    case 'trophy':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-trophy">
          <g className="gx-spin-slow" opacity={0.35}>{Array.from({ length: 10 }, (_, i) => <path key={i} d="M60 50 L56 0 L64 0 Z" fill="currentColor" transform={`rotate(${i * 36} 60 50)`} />)}</g>
          <path d="M38 16 H82 V40 A22 22 0 0 1 38 40 Z" fill="currentColor" />
          <path d="M38 22 H24 A14 14 0 0 0 40 48 M82 22 H96 A14 14 0 0 1 80 48" {...stroke} />
          <path d="M54 62 H66 V82 H54 Z M40 96 H80 V106 H40 Z M46 82 H74 V96 H46 Z" fill="currentColor" />
          <rect className="gx-shine" x="30" y="10" width="8" height="70" fill="#fff" opacity={0.55} />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 120 120" className="gx-em">
          <path className="gx-beat" d="M60 102 C20 74 10 52 22 34 C34 18 54 22 60 38 C66 22 86 18 98 34 C110 52 100 74 60 102 Z" fill="currentColor" />
          <path className="gx-twinkle" d="M96 18 l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill="var(--gx-glow2)" />
        </svg>
      );
    case 'megaphone':
      return (
        <svg viewBox="0 0 120 120" className="gx-em gx-em-mega">
          <g className="gx-nudge"><path d="M20 50 L72 26 V94 L20 70 Z" fill="currentColor" /><rect x="10" y="48" width="14" height="24" rx="4" fill="currentColor" /><path d="M34 72 L42 98 H54 L48 76" fill="currentColor" opacity={0.8} /></g>
          {[0, 1, 2].map((i) => <path key={i} className="gx-wave-arc" style={{ animationDelay: `${i * 0.35}s` }} d={`M${84 + i * 10} ${40 - i * 6} Q${96 + i * 12} 60 ${84 + i * 10} ${80 + i * 6}`} {...stroke} />)}
        </svg>
      );
  }
}
