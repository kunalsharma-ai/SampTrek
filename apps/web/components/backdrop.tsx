'use client';
import { useEffect } from 'react';
import { useTheme } from '@/components/theme';
import type { Backdrop as Kind } from '@/lib/theme';

/**
 * The scene behind every page, picked in Appearance & Themes (docs/EXPERIENCE_REDESIGN.md):
 * Aurora (slow drifting colour light), Mesh (still gradient mesh), Grid (futuristic floor) or Plain.
 * Drawn in the theme's three accents. Fixed, behind everything, never catches clicks.
 */
let shown = 0;

export function Backdrop({ kind }: { kind?: Kind }) {
  const { prefs } = useTheme();
  const k = kind ?? prefs.backdrop;
  // Marks the body while a scene is shown, so CSS can drop the plain wash under it without a
  // `body:has(...)` selector (those are re-checked on every change anywhere in the page).
  useEffect(() => {
    if (k === 'plain') return;
    shown++;
    document.body.classList.add('has-backdrop');
    return () => {
      if (--shown === 0) document.body.classList.remove('has-backdrop');
    };
  }, [k]);
  if (k === 'plain') return null;
  if (k === 'mesh') return <div className="st-backdrop mesh" aria-hidden />;
  if (k === 'grid') {
    return (
      <div className="st-backdrop mesh" aria-hidden>
        <div className="horizon" />
        <div className="grid-floor"><i /></div>
      </div>
    );
  }
  return (
    <div className="st-backdrop" aria-hidden>
      <span className="blob b1" />
      <span className="blob b2" />
      <span className="blob b3" />
    </div>
  );
}
