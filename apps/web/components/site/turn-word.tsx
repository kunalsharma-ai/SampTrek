'use client';
import { useEffect, useState } from 'react';
import { prefersStill } from '@/components/motion';

/** The hero's changing word ("Keep every projects / respondents / quotas … on track"). Screen readers get all of them once. */
export function TurnWord({ words }: { words: string[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (prefersStill()) return;
    const t = setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % words.length); }, 2400);
    return () => clearInterval(t);
  }, [words.length]);
  const prev = (i - 1 + words.length) % words.length;
  return (
    <span className="turn">
      <span className="sr">{words.join(', ')}</span>
      {words.map((w, n) => <span key={w} aria-hidden data-on={n === i} data-was={n === prev && n !== i}>{w}</span>)}
    </span>
  );
}
