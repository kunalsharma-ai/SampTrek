'use client';
import clsx from 'clsx';
import { PRODUCT_ASSETS } from '@/lib/branding';

/**
 * The SampTrek loading mark (docs/EXPERIENCE_REDESIGN.md): the animated SampTrek icon inside two
 * tilted orbit rings with a soft glow, and the name lighting up letter by letter.
 * - `fullscreen` covers the screen; only for real waits such as checking the session on first load.
 * - inline (default) sits inside a page while its data loads, above the skeleton.
 * Transform and opacity only; reduced motion and Motion: Essential make it still.
 */
export function LogoLoader({ label = 'Loading', fullscreen = false, appName = 'SampTrek', icon }: { label?: string; fullscreen?: boolean; appName?: string; icon?: string | null }) {
  const mark = (
    <div className="st-loader" role="status" aria-live="polite">
      <span className="sr-only">{label}…</span>
      <div className={clsx('st-loader-stage', fullscreen ? 'h-40 w-40' : 'h-14 w-14')} aria-hidden>
        <span className="st-glow" />
        <span className="st-ring st-ring-1" />
        <span className="st-ring st-ring-2" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={icon || PRODUCT_ASSETS.icon} alt="" className={clsx('st-mark relative object-contain', fullscreen ? 'h-20 w-20' : 'h-7 w-7')} />
      </div>
      {fullscreen ? (
        <div className="mt-6 flex flex-col items-center gap-3" aria-hidden>
          <div className="st-word text-2xl font-bold tracking-[0.18em]" translate="no">
            {appName.split('').map((c, i) => <span key={i} style={{ animationDelay: `${i * 70}ms` }}>{c}</span>)}
          </div>
          <div className="st-bar"><span /></div>
          <div className="text-xs text-muted">{label}…</div>
        </div>
      ) : (
        <span className="text-sm text-muted" aria-hidden>{label}…</span>
      )}
    </div>
  );
  if (!fullscreen) return mark;
  return <div className="fixed inset-0 z-[90] grid place-items-center bg-bg/80 backdrop-blur-md">{mark}</div>;
}
