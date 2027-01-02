'use client';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useRef } from 'react';

/** What's new: a row of cards that scrolls sideways (swipe, trackpad or the arrow buttons). */
export function NewsRow({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const go = (d: number) => { const el = ref.current; if (el) el.scrollBy({ left: d * Math.min(el.clientWidth * 0.8, 440), behavior: 'smooth' }); };
  return (
    <>
      <div className="rowhead">
        {head}
        <div className="navbtns" data-rise><button type="button" aria-label="Previous" onClick={() => go(-1)}><ArrowLeft aria-hidden /></button><button type="button" aria-label="Next" onClick={() => go(1)}><ArrowRight aria-hidden /></button></div>
      </div>
      <div className="news" ref={ref} tabIndex={0} aria-label="What is new in SampTrek">{children}</div>
    </>
  );
}
