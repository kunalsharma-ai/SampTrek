'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { prefersStill } from '@/components/motion';

/**
 * Website motion: elements marked data-rise fade and rise in once, when they first come on screen, and sections
 * out of view get data-off so their looping animations pause (nothing runs where nobody is looking).
 * Runs again after each page change. Without JavaScript, or with reduced motion, everything is simply shown.
 */
export function SiteMotion() {
  const path = usePathname();
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('.st [data-rise]:not(.in)'));
    if (prefersStill() || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); io.unobserve(x.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    els.forEach((e) => io.observe(e));
    const secs = Array.from(document.querySelectorAll<HTMLElement>('.st section, .st .ribbon'));
    const vis = new IntersectionObserver((list) => list.forEach((x) => x.target.toggleAttribute('data-off', !x.isIntersecting)), { rootMargin: '100px' });
    secs.forEach((e) => vis.observe(e));
    return () => { io.disconnect(); vis.disconnect(); };
  }, [path]);
  return null;
}
