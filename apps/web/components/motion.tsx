'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * Sets data-on on the element while it is on screen (with a small margin), so CSS can pause its animations
 * the rest of the time. Animated emblems and moving scenes use it, so off-screen artwork costs nothing.
 */
export function useOnScreen<T extends Element>(ref: React.RefObject<T | null>, onChange?: (on: boolean) => void) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { el?.setAttribute('data-on', ''); return; }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) el.setAttribute('data-on', ''); else el.removeAttribute('data-on');
      onChange?.(e.isIntersecting);
    }, { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);
}

/** True when animation should be skipped: the device asks for reduced motion, or Appearance → Motion is Essential. */
export function prefersStill() {
  if (typeof window === 'undefined') return true;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.getAttribute('data-motion') === 'essential';
}

/**
 * A number that counts up to its value (dashboard counters). The final value is in the DOM for
 * screen readers from the start; only the visible digits animate. Never delays anything.
 */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString(), duration = 900, className }: { value: number; format?: (n: number) => string; duration?: number; className?: string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(0);
  useEffect(() => {
    if (prefersStill() || !Number.isFinite(value)) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / duration);
      const eased = 1 - (1 - k) ** 4;
      setShown(a + (value - a) * eased);
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return (
    <span className={className}>
      <span aria-hidden>{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}

/** Time-of-day words for greetings (the person's own clock). */
export function dayPart(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return { part: 'night', hello: 'Burning the midnight oil', line: 'The quiet hours are yours. Everything is on track.' };
  if (h < 12) return { part: 'morning', hello: 'Good morning', line: 'A fresh day of fieldwork is ready for you.' };
  if (h < 17) return { part: 'afternoon', hello: 'Good afternoon', line: 'Your projects kept moving while you were away.' };
  if (h < 21) return { part: 'evening', hello: 'Good evening', line: 'Here is how today is closing out.' };
  return { part: 'night', hello: 'Working late', line: 'Everything is on track. Here is where things stand.' };
}
