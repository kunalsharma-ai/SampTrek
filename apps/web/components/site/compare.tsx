'use client';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { COMPARE } from '@/lib/site-content';

/** Before / with SampTrek: one switch flips every row. Both texts are in the page for search engines and screen readers. */
export function Compare({ children }: { children: React.ReactNode }) {
  const [after, setAfter] = useState(true);
  return (
    <div className="cmp" data-after={after}>
      <div data-rise>
        {children}
        <div className="switch" data-after={after} role="group" aria-label="Compare">
          <span className="knob" aria-hidden />
          <button type="button" aria-pressed={!after} onClick={() => setAfter(false)}>Before</button>
          <button type="button" aria-pressed={after} onClick={() => setAfter(true)}>With SampTrek</button>
        </div>
      </div>
      <ol>
        {COMPARE.map((r, i) => (
          <li key={r.topic} data-rise style={{ '--d': i } as React.CSSProperties}>
            <span className="t">{r.topic}</span>
            <span className="v">
              <span className="b" aria-hidden={after}><X aria-hidden />{r.before}</span>
              <span className="a" aria-hidden={!after}><Check aria-hidden />{r.after}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
