'use client';
import { AuthCard, AuthShell } from '@/components/auth-shell';
import { BrandLogo, useBrandedPage } from '@/components/brand-mark';
import { ArrowRight, Repeat, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { API_URL } from '@/lib/api';

interface Person { name: string; email: string; organization: string }
type Question = { state: 'ask'; current: Person; next: Person; csrf: string; action: string; cancel: string } | { state: 'expired' };

/**
 * "You are signed in as A. Continue as B?" after a click in SampConnect's "My applications" while someone else is
 * signed in here (docs/SAMPCONNECT_OPEN.md). Nothing changes until Yes. Yes and No are real form posts to the API
 * with a one-time token; the API also checks that they come from this page's address.
 */
export default function SampConnectOpenConfirmPage() {
  const brand = useBrandedPage();
  const [q, setQ] = useState<Question | null>(null);
  useEffect(() => {
    fetch(`${API_URL}/api/v1/sampconnect/open/question`, { credentials: 'include', cache: 'no-store' })
      .then((r) => r.json() as Promise<Question>)
      .then(setQ)
      .catch(() => setQ({ state: 'expired' }));
  }, []);
  useEffect(() => {
    if (q?.state === 'expired') window.location.replace('/sampconnect/open/message?r=expired');
  }, [q]);

  const who = (p: Person) => (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-panel/60 p-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><UserRound className="h-5 w-5" aria-hidden /></span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{p.name}</span>
        <span className="block truncate text-xs text-muted">{p.email} · {p.organization}</span>
      </span>
    </div>
  );

  return (
    <AuthShell variant="reset">
      <AuthCard className="space-y-4">
        <div>
          {brand && <BrandLogo brand={brand} />}
          <div className="mt-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand"><Repeat className="h-6 w-6" aria-hidden /></div>
          {q?.state === 'ask' ? (
            <h1 className="mt-3 text-2xl font-bold tracking-tight" data-testid="sampconnect-open-question">You are signed in as {q.current.name}. Continue as {q.next.name}?</h1>
          ) : (
            <h1 className="mt-3 text-2xl font-bold tracking-tight">Checking…</h1>
          )}
        </div>
        {q?.state === 'ask' && (
          <>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Signed in now</p>
              {who(q.current)}
              <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted">Opened from SampConnect</p>
              {who(q.next)}
            </div>
            <p className="text-sm text-muted">If you continue, {q.current.name} is signed out in this browser first.</p>
            <div className="flex flex-col gap-2 sm:flex-row-reverse">
              <form method="post" action={q.action} className="flex-1">
                <input type="hidden" name="csrf" value={q.csrf} />
                <button className="btn-primary shine-btn flex h-11 w-full items-center justify-center gap-1.5">Yes, continue as {q.next.name}<ArrowRight className="h-4 w-4" aria-hidden /></button>
              </form>
              <form method="post" action={q.cancel} className="flex-1">
                <input type="hidden" name="csrf" value={q.csrf} />
                <button className="btn-ghost h-11 w-full">No, stay as {q.current.name}</button>
              </form>
            </div>
          </>
        )}
        <Link href="/login" className="block text-center text-sm font-medium text-brand hover:underline">Go to sign in</Link>
      </AuthCard>
    </AuthShell>
  );
}
