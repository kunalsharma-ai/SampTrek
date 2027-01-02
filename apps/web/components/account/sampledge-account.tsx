'use client';
import { Link2, Unlink } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useBrandedPage } from '@/components/brand-mark';
import { Label } from '@/components/help';
import { ErrorBox, Section } from '@/components/ui';
import { api, get, post } from '@/lib/api';

interface Own { offered: boolean; linked: { email: string | null; since: string } | null; hasPassword: boolean }

/** Account security: open SampTrek with one's Sampledge account (docs/COMPANY_SIGN_IN.md). */
export function SampledgeAccount() {
  const brand = useBrandedPage();
  const [own, setOwn] = useState<Own | null>(null);
  const [password, setPassword] = useState('');
  const [note, setNote] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('sampledge') === 'connected') setNote(true);
    if (q.get('sampledge_error')) setError(new Error(q.get('sampledge_error')!));
    if (q.has('sampledge') || q.has('sampledge_error')) window.history.replaceState(null, '', window.location.pathname);
    get<Own>('/auth/company/link').then(setOwn).catch(() => undefined);
  }, []);
  // Starting it works only on SampTrek's own address, where the identity server sends people back to.
  if (!own || (!own.linked && (!own.offered || (brand && !brand.default)))) return null;
  const connect = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError(null);
    try { window.location.assign((await post<{ url: string }>('/auth/company/connect', password ? { password } : {})).url); } catch (err) { setError(err); setBusy(false); }
  };
  const disconnect = async () => {
    if (!confirm('Disconnect your Sampledge account? You then sign in to SampTrek with your SampTrek password.')) return;
    setBusy(true); setError(null); setNote(false);
    try { await api('/auth/company/link', { method: 'DELETE' }); setOwn(await get<Own>('/auth/company/link')); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <Section title="Sampledge account" className="mt-6">
      <div className="space-y-4">
        <ErrorBox error={error} />
        {note && <p className="rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">Connected. You can now open SampTrek with your Sampledge account.</p>}
        {own.linked ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">Connected to <b translate="no">{own.linked.email ?? 'your Sampledge account'}</b><span className="block text-xs text-muted">Since {new Date(own.linked.since).toLocaleDateString()}. {own.hasPassword ? 'Your SampTrek password keeps working too.' : 'To disconnect it, first choose a SampTrek password with “Forgot password?” on the sign-in page.'}</span></p>
            {own.hasPassword && <button type="button" className="btn-ghost" disabled={busy} onClick={disconnect}><Unlink className="h-4 w-4" aria-hidden />Disconnect</button>}
          </div>
        ) : (
          <form onSubmit={connect} className="flex flex-wrap items-end gap-3">
            <p className="w-full text-sm text-muted">One account for the Sampledge website and every Samp application. Your SampTrek password keeps working too.</p>
            {own.hasPassword && <label className="block min-w-[14rem] flex-1"><Label>Your SampTrek password</Label><input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
            <button className="btn-primary" disabled={busy}><Link2 className="h-4 w-4" aria-hidden />{busy ? 'One moment…' : 'Connect'}</button>
          </form>
        )}
      </div>
    </Section>
  );
}
