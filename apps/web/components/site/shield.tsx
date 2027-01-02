/** The security emblem: a shield with slowly turning rings and a scanning beam (SVG, transform only). */
export function Shield() {
  return (
    <div className="shield" aria-hidden data-rise="scale">
      <svg viewBox="0 0 200 200">
        <defs>
          <linearGradient id="shg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fee440" /><stop offset="0.5" stopColor="#f15bb5" /><stop offset="1" stopColor="#9b5de5" /></linearGradient>
          <linearGradient id="scanG" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#00e0bd" stopOpacity="0" /><stop offset="1" stopColor="#00e0bd" stopOpacity="0.5" /></linearGradient>
        </defs>
        <g className="ring"><circle cx="100" cy="100" r="94" fill="none" stroke="rgba(255,255,255,.22)" strokeDasharray="2 8" strokeWidth="2" /></g>
        <g className="ring r2"><circle cx="100" cy="100" r="78" fill="none" stroke="url(#shg)" strokeDasharray="60 30 10 30" strokeWidth="3" strokeLinecap="round" /></g>
        <g className="scan"><path d="M100 100 L100 36 A64 64 0 0 1 155 68 Z" fill="url(#scanG)" /></g>
        <path d="M100 48 l38 14 v30 c0 26 -17 44 -38 54 c-21 -10 -38 -28 -38 -54 v-30 z" fill="#1a1240" stroke="url(#shg)" strokeWidth="4" strokeLinejoin="round" />
        <path d="M84 100 l11 11 l22 -24" fill="none" stroke="#00e0bd" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
