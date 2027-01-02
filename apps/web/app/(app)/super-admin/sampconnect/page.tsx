'use client';
import clsx from 'clsx';
import { ChevronDown, ExternalLink, KeyRound, Loader2, MessagesSquare, PlugZap, RefreshCw } from 'lucide-react';
import { AdminLink as Link } from '@/components/super-admin/admin-link';
import { useCallback, useEffect, useState } from 'react';
import { ErrorBox, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get, post } from '@/lib/api';

type OrgState = 'READY' | 'PENDING' | 'FAILED' | 'TAKEN_AWAY' | 'WAITING_APPROVAL';
interface Org {
  id: string; name: string; status: string; platformOwner: boolean; given: boolean; state: OrgState; error: string | null; nextTryAt: string | null; staff: number; connectOrgId: string | null;
  accounts: { ready: number; failed: number; turnedOff: number };
}
interface Overview {
  configured: boolean; saved: boolean; enabled: boolean; address: string | null; origins: string[]; lastTest: { at: string | null; ok: boolean | null; message: string | null } | null;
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
      <ConnectionCard o={o} reload={load} />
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

/**
 * The SampTrek Console's connection (master prompt v2.0, 5.1): one Connection code box and Connect. Under a closed
 * Advanced section, the older address and key. Saved sealed and tested at once; the key is never shown again.
 */
function ConnectionCard({ o, reload }: { o: Overview; reload: () => Promise<unknown> }) {
  const [editing, setEditing] = useState(!o.saved);
  const [code, setCode] = useState('');
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'switch' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (what: 'save' | 'test' | 'switch', f: () => Promise<unknown>) => {
    setBusy(what); setError(null);
    try { await f(); await reload(); } catch (e) { setError(e); } finally { setBusy(null); }
  };
  const connect = (body: Record<string, string>) => run('save', async () => {
    const r = await api<{ saved: boolean; test: { ok: boolean; message: string } }>('/super-admin/sampconnect/connection', { method: 'PUT', json: body });
    setResult(r.test); setCode(''); setKey(''); setEditing(false);
  });
  const test = () => run('test', async () => setResult(await post<{ ok: boolean; message: string }>('/super-admin/sampconnect/test')));
  const shown = result ?? (o.lastTest?.at && o.lastTest.message ? { ok: !!o.lastTest.ok, message: o.lastTest.message } : null);
  return (
    <Section title="Connection">
      <div className="space-y-4 p-5 text-sm" data-sampconnect-connection>
        {editing ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.trim()) void connect({ code: code.trim() }); }}>
            <ol className="list-decimal space-y-1 pl-5 text-muted">
              <li>In SampConnect Console open <b className="text-ink">Connected apps</b>, the <b className="text-ink">SampTrek</b> card, and press <b className="text-ink">Connect</b>. Copy the connection code.</li>
              <li>Paste it here and press <b className="text-ink">Connect</b>. That is all: SampTrek tells SampConnect its own web address by itself.</li>
            </ol>
            <label className="block">
              <span className="text-xs font-medium text-muted">Connection code</span>
              <textarea className="input mt-1 h-20 w-full font-mono text-xs" value={code} onChange={(e) => setCode(e.target.value)} placeholder="scc1_…" spellCheck={false} autoComplete="off" data-connection-code />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="btn-primary" disabled={!code.trim() || !!busy}>{busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}Connect</button>
              {o.saved && <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>Cancel</button>}
            </div>
            <details className="rounded-lg border border-line" data-advanced>
              <summary className="flex cursor-pointer items-center gap-1 px-3 py-2 text-xs font-medium text-muted"><ChevronDown className="h-3.5 w-3.5" />Advanced: an older SampConnect key</summary>
              <div className="grid gap-3 border-t border-line p-3 sm:grid-cols-2">
                <label className="block"><span className="text-xs text-muted">SampConnect address</span><input className="input mt-1 w-full" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://connect.example.com/api" autoComplete="off" /></label>
                <label className="block"><span className="text-xs text-muted">SampTrek key</span><input className="input mt-1 w-full font-mono" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="pk_samptrek_…" autoComplete="off" /></label>
                <div className="sm:col-span-2"><button type="button" className="btn-ghost" disabled={!url.trim() || !key.trim() || !!busy} onClick={() => void connect({ url: url.trim(), key: key.trim() })}>Save address and key</button></div>
              </div>
            </details>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 font-medium text-ok"><KeyRound className="h-4 w-4" />Connection saved and sealed</div>
              <div className="text-xs text-muted">SampConnect: <span translate="no">{o.address ?? '—'}</span>{o.origins.length ? <> · opens inside <span translate="no">{o.origins.join(', ')}</span></> : null}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-ghost" onClick={() => void test()} disabled={!!busy}>{busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Test connection</button>
              <button type="button" className="btn-ghost" onClick={() => { setEditing(true); setResult(null); }}>Paste a new connection code</button>
            </div>
          </div>
        )}
        {shown && <div role="status" className={clsx('rounded-lg px-3 py-2', shown.ok ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad')} data-connection-result>{shown.message}</div>}
        {error ? <ErrorBox error={error} /> : null}
        {o.saved && (
          <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
            <div><div className="font-medium">SampConnect for everyone</div><div className="text-xs text-muted">Off hides the chat everywhere. Nothing is deleted in SampConnect.</div></div>
            <Toggle checked={o.enabled} label="SampConnect for everyone" onChange={(v) => void run('switch', () => api('/super-admin/sampconnect/enabled', { method: 'PUT', json: { enabled: v } }))} />
          </div>
        )}
      </div>
    </Section>
  );
}
