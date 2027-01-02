'use client';
/* eslint-disable @next/next/no-img-element */
import { Check, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ADD_PROJECT, SHOT } from '@/lib/site-content';
import { Shot } from './parts';

/**
 * "Add a project in four steps": on wide screens the real screen stays in place on the left and changes as each
 * step scrolls past on the right; on phones each step shows its own screen under the text, so nothing overlaps.
 */
export function AddProjectSteps({ alts }: { alts: Record<string, string> }) {
  const [on, setOn] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) setOn(Number((x.target as HTMLElement).dataset.i)); }), { rootMargin: '-45% 0px -45% 0px' });
    refs.current.forEach((r) => r && io.observe(r));
    return () => io.disconnect();
  }, []);
  return (
    <div className="steps">
      <div className="screen" aria-hidden>
        <div className="frame">
          <div className="top"><span className="dots"><i /><i /><i /></span><span className="url"><LockKeyhole />samptrek.sampledge.com{ADD_PROJECT[on].path}</span></div>
          <div className="pic">{ADD_PROJECT.map((s, i) => <img key={s.n} src={SHOT[s.shot].src} alt="" width={1920} height={1200} loading="lazy" decoding="async" data-on={i === on} />)}</div>
        </div>
        <div className="bar"><i style={{ width: `${((on + 1) / ADD_PROJECT.length) * 100}%` }} /></div>
      </div>
      <ol>
        {ADD_PROJECT.map((s, i) => (
          <li key={s.n} className="step" data-i={i} data-on={i === on} ref={(el) => { refs.current[i] = el; }}>
            <span className="num" aria-hidden>{s.n}</span>
            <h3><span className="sr">Step {s.n}: </span>{s.title}</h3>
            <p>{s.text}</p>
            <ul>{s.points.map((p) => <li key={p}><Check aria-hidden />{p}</li>)}</ul>
            <Shot k={s.shot} alt={alts[s.shot] ?? SHOT[s.shot].alt} className="inline" />
          </li>
        ))}
      </ol>
    </div>
  );
}
