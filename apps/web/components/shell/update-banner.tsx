'use client';
import { RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';

const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? null;

/**
 * After a deploy, a tab that was already open still runs the old code, so new changes look missing.
 * This asks the server which build it runs (app/build-id) every 2 minutes and when the tab comes back,
 * and offers a one-click reload when it differs. Never reloads by itself, so nothing typed is lost.
 */
export function UpdateBanner() {
  const [fresh, setFresh] = useState(false);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!MINE) return;
    let stop = false;
    const check = () =>
      fetch('/build-id', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { id: string | null } | null) => { if (!stop && b?.id && b.id !== MINE) setFresh(true); })
        .catch(() => undefined);
    const t = setInterval(check, 120_000);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    check();
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  if (!fresh || hidden) return null;
  return (
    <div role="status" data-update-banner className="anim-pop fixed bottom-4 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full border border-brand/30 bg-panel px-4 py-2 text-sm shadow-2xl">
      <RefreshCw className="h-4 w-4 shrink-0 text-brand" aria-hidden />
      <span className="min-w-0">A new version is ready. Reload to see the latest changes.</span>
      <button type="button" className="btn-primary h-8 px-3 text-xs" onClick={() => window.location.reload()}>Reload now</button>
      <button type="button" className="grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-sunken" aria-label="Later" onClick={() => setHidden(true)}><X className="h-3.5 w-3.5" /></button>
    </div>
  );
}
