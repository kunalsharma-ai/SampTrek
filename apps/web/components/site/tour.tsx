'use client';
/* eslint-disable @next/next/no-img-element */
import { LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';
import { prefersStill } from '@/components/motion';
import { SHOT, TOUR } from '@/lib/site-content';

/** Product tour: tabs change the real screen with a soft cross-fade; screens with a light version can switch. Moves on by itself until someone picks a tab. */
export function Tour({ alts }: { alts: Record<string, string> }) {
  const [i, setI] = useState(0);
  const [held, setHeld] = useState(false);
  const [light, setLight] = useState(false);
  useEffect(() => {
    if (held || prefersStill()) return;
    const t = setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % TOUR.length); }, 5200);
    return () => clearInterval(t);
  }, [held]);
  const t = TOUR[i];
  const s = SHOT[t.key] as { src: string; light?: string; alt: string };
  return (
    <div className="tour">
      <div className="tabs" role="tablist" aria-label="Product tour">
        {TOUR.map((x, n) => <button key={x.key} type="button" role="tab" id={`tour-tab-${n}`} aria-controls="tour-panel" aria-selected={n === i} onClick={() => { setHeld(true); setI(n); }}>{x.tab}</button>)}
      </div>
      <div className="view" role="tabpanel" id="tour-panel" aria-labelledby={`tour-tab-${i}`}>
        <div className="txt">
          <div key={i} className="fade" style={{ display: 'grid', gap: 14 }}>
            <span className="mono" style={{ color: 'var(--sun)' }}>{String(i + 1).padStart(2, '0')} / {String(TOUR.length).padStart(2, '0')}</span>
            <h3>{t.title}</h3>
            <p>{t.text}</p>
          </div>
          <div className="mode" role="group" aria-label="Screen colours">
            <button type="button" aria-pressed={!light || !s.light} onClick={() => setLight(false)}>Dark</button>
            <button type="button" aria-pressed={light && !!s.light} disabled={!s.light} onClick={() => setLight(true)}>Light</button>
          </div>
        </div>
        <div className="frame">
          <div className="top" aria-hidden><span className="dots"><i /><i /><i /></span><span className="url"><LockKeyhole />samptrek.sampledge.com</span><span className="live">LIVE</span></div>
          <div className="pic">
            {TOUR.map((x, n) => {
              const sx = SHOT[x.key] as { src: string; light?: string };
              return <img key={x.key} src={light && sx.light ? sx.light : sx.src} alt={n === i ? (alts[x.key] ?? SHOT[x.key].alt) : ''} aria-hidden={n !== i} width={1920} height={1200} loading="lazy" decoding="async" data-on={n === i} />;
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
