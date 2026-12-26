'use client';
import clsx from 'clsx';
import { ExternalLink, MessagesSquare, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ErrorBox, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get, post } from '@/lib/api';

type OrgState = 'READY' | 'PENDING' | 'FAILED' | 'TAKEN_AWAY' | 'WAITING_APPROVAL';
interface Org {
  id: string; name: string; status: string; platformOwner: boolean; given: boolean; state: OrgState; error: string | null; nextTryAt: string | null; staff: number; connectOrgId: string | null;
  accounts: { ready: number; failed: number; turnedOff: number };
}
interface Overview {
  configured: boolean; saved: boolean; enabled: boolean; address: string | null; lastTest: { at: string | null; ok: boolean | null; message: string | null } | null;
  totals: { organizations: { ready: number; waiting: number; failed: number; takenAway: number }; accounts: { ready: number; waiting: number; failed: number; turnedOff: number } };
  organizations: Org[];
  errors: { organizationId: string; organization: string | null; area: string; action: string; message: string; createdAt: string }[];
}

const STATE: Record<OrgState, [string, string]> = {
  READY: ['Ready', 'bg-ok/15 text-ok'], PENDING: ['Being made', 'bg-info/15 text-info'], FAILED: ['Failed', 'bg-bad/15 text-bad'],
  TAKEN_AWAY: ['Taken away', 'bg-sunken text-muted'], WAITING_APPROVAL: ['Waiting for approval', 'bg-sunken text-muted'],
};
const when = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/** Super Admin → SampConnect (docs/SAMPCONNECT_CHAT.md): link health, counts and errors. Never messages. */
export default function SampConnectConsole() {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => get<Overview>('/super-admin/sampconnect').then(setO).catch(setError), []);
  useEffect(() => { void load(); }, [load]);
  const act = async (id: string, f: () => Promise<Overview>) => {
    setBusy(id); setError(null);
    try { setO(await f()); } catch (e) { setError(e); } finally { setBusy(null); }
  };
  const chat = async (org: Org) => {
    setError(null);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const r = await post<{ url: string }>(`/super-admin/sampconnect/organizations/${org.id}/chat`);
      if (tab) tab.location.href = r.url; else window.location.href = r.url;
    } catch (e) { tab?.close(); setError(e); }
  };
  if (!o) return error ? <ErrorBox error={error} /> : <Loading />;
  const t = o.totals;
  return (
    <>
      <PageHeader title="SampConnect" subtitle="Team chat, calls and meetings for every organisation. SampTrek makes each organisation and account by itself; here you see counts and errors, never messages." />
      {error ? <div className="mb-4"><ErrorBox error={error} /></div> : null}
      <Section title="Connection" actions={<Link href="/settings/integrations#sampconnect" className="btn-ghost px-3 py-1.5 text-xs">Address, key and switch</Link>}>
        <div className="grid gap-3 p-5 text-sm sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted">Status</div>
            <div className={clsx('font-medium', o.configured ? 'text-ok' : 'text-bad')}>{o.configured ? 'On for everyone' : !o.saved ? 'Not set up: add the address and the SampTrek key in Settings → Integrations → SampConnect chat' : !o.enabled ? 'Switched off for everyone' : 'Address or key missing'}</div>
          </div>
          <div>
            <div className="text-xs text-muted">Address</div>
            <div className="truncate font-medium" translate="no">{o.address ?? '—'}</div>
          </div>
          {o.lastTest?.at && <div className="sm:col-span-2"><div className="text-xs text-muted">Last test, {when(o.lastTest.at)}</div><div className={o.lastTest.ok ? 'text-ok' : 'text-bad'}>{o.lastTest.message}</div></div>}
        </div>
      </Section>
      <div className="my-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Organisations ready', t.organizations.ready], ['Organisations waiting or failed', t.organizations.waiting + t.organizations.failed],
          ['Accounts ready', t.accounts.ready], ['Accounts failed / turned off', `${t.accounts.failed} / ${t.accounts.turnedOff}`],
        ].map(([label, n]) => (
          <div key={label as string} className="card p-4"><div className="text-xs text-muted">{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums">{n}</div></div>
        ))}
      </div>
      <Section title="Organisations">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr><th className="th">Organisation</th><th className="th">SampConnect</th><th className="th">Accounts</th><th className="th">Given</th><th className="th" /></tr></thead>
            <tbody>
              {o.organizations.map((org) => (
                <tr key={org.id} className="border-t border-line" data-org={org.id}>
                  <td className="td"><Link href={`/super-admin/organizations/${org.id}`} className="font-medium hover:underline">{org.name}</Link>{org.platformOwner && <div className="text-xs text-muted">Runs this server</div>}</td>
                  <td className="td">
                    <span className={clsx('chip', STATE[org.state][1])}>{STATE[org.state][0]}</span>
                    {org.error && <div className="mt-1 max-w-sm text-xs text-bad">{org.error}</div>}
                    {org.state === 'FAILED' && org.nextTryAt && <div className="text-xs text-muted">Tries again {when(org.nextTryAt)}</div>}
                    <div className="mt-1 text-xs text-muted" title="Give these to the SampConnect Console Admin to put this company's SampTrek, SampForce and SampBidx people in one SampConnect organisation">SampTrek id <span className="font-mono">{org.id}</span>{org.connectOrgId && <> · SampConnect org <span className="font-mono">{org.connectOrgId}</span></>}</div>
                  </td>
                  <td className="td text-xs tabular-nums">{org.accounts.ready} of {org.staff} ready{org.accounts.failed ? <span className="text-bad"> · {org.accounts.failed} failed</span> : null}{org.accounts.turnedOff ? ` · ${org.accounts.turnedOff} turned off` : ''}</td>
                  <td className="td"><Toggle checked={org.given} label={`SampConnect for ${org.name}`} onChange={(v) => act(org.id, () => api<Overview>(`/super-admin/sampconnect/organizations/${org.id}`, { method: 'PUT', json: { given: v } }))} /></td>
                  <td className="td">
                    <div className="flex justify-end gap-1.5">
                      {(org.state === 'FAILED' || org.state === 'PENDING') && org.given && (
                        <button className="btn-ghost px-2.5 py-1 text-xs" disabled={busy === org.id} onClick={() => act(org.id, () => post<Overview>(`/super-admin/sampconnect/organizations/${org.id}/retry`))}><RefreshCw className={clsx('h-3.5 w-3.5', busy === org.id && 'animate-spin')} />Retry</button>
                      )}
                      {org.state === 'READY' && o.configured && (
                        <button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => chat(org)} title={org.platformOwner ? 'Open SampConnect' : 'Chat with its admins as a guest: you see only your own chats'}><MessagesSquare className="h-3.5 w-3.5" />Chat<ExternalLink className="h-3 w-3" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Last 30 errors" className="mt-5">
        {o.errors.length === 0 ? <p className="p-5 text-sm text-muted">No errors.</p> : (
          <ul className="divide-y divide-line text-sm">
            {o.errors.map((e, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 px-5 py-2.5"><span className="w-32 shrink-0 text-xs text-muted">{when(e.createdAt)}</span><span className="w-40 shrink-0 truncate font-medium">{e.organization ?? '—'}</span><span className="min-w-0 flex-1 text-bad">{e.message}</span></li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
