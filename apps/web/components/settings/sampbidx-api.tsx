'use client';
/**
 * Settings → SampBidx connection, API part (docs/SAMPBIDX_INTEGRATION.md): the key and addresses to
 * enter in SampBidx, the events address and signing secret SampBidx made, a test, the standard
 * project manager, and the log of every call.
 */
import { Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorBox, Field, Toggle } from '@/components/ui';
import { api, get, post } from '@/lib/api';
import { Select } from '@/components/form/select';

interface Conn {
  apiBase: string;
  addresses: Record<'health' | 'createProject' | 'listProjects' | 'changedSince' | 'oneProject' | 'statusSummary', string>;
  keys: { id: string; name: string; prefix: string; lastUsedAt: string | null; active: boolean }[];
  people: { id: string; name: string }[];
  eventsUrl: string | null;
  hasSecret: boolean;
  defaultPmId: string | null;
  createClients: boolean;
  eventsOn: boolean;
  lastCallAt: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
}
interface LogRow { id: string; direction: string; action: string; bidNumber: string | null; ok: boolean; httpStatus: number | null; message: string | null; createdAt: string }

const LABELS: [keyof Conn['addresses'], string][] = [
  ['health', 'Health check'], ['createProject', 'Create project'], ['listProjects', 'List all projects'], ['changedSince', 'Changed since'], ['oneProject', 'One project'], ['statusSummary', 'Projects per status'],
];
const copy = (t: string) => navigator.clipboard?.writeText(t).catch(() => undefined);
const when = (d: string | null) => (d ? new Date(d).toLocaleString() : 'Never');

export function SampBidxApiConnection({ isAdmin }: { isAdmin: boolean }) {
  const [c, setC] = useState<Conn | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [key, setKey] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const [log, setLog] = useState<LogRow[] | null>(null);
  const [saved, setSaved] = useState(false);

  const load = () => get<Conn>('/integrations/sampbidx/connection').then((r) => { setC(r); setUrl(r.eventsUrl ?? ''); }).catch(setError);
  useEffect(() => { load(); }, []);

  async function save(body: Record<string, unknown>) {
    setError(null);
    setSaved(false);
    try {
      const r = await api<Conn>('/integrations/sampbidx/connection', { method: 'PUT', json: body });
      setC(r);
      setUrl(r.eventsUrl ?? '');
      setSecret('');
      setSaved(true);
    } catch (e) { setError(e); }
  }
  async function newKey() {
    setError(null);
    try { setKey((await post<{ key: string }>('/integrations/sampbidx/key')).key); load(); } catch (e) { setError(e); }
  }
  async function sendTest() {
    setError(null);
    setTest(null);
    try { setTest(await post<{ ok: boolean; message: string }>('/integrations/sampbidx/test')); load(); } catch (e) { setError(e); }
  }

  if (!c) return <ErrorBox error={error} />;
  const connected = c.keys.some((k) => k.active && k.lastUsedAt);
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted">SampBidx creates a <b>draft project</b> here the moment a bid is won and gets its project ID at once. It then reads status, progress, dates and payment. Values SampBidx does not send (often the CPI per country) are completed by the project manager in Won bids.</p>
      <ErrorBox error={error} />
      <dl className="grid grid-cols-1 gap-3 md:grid-cols-[180px_1fr]">
        <dt className="text-muted">Status</dt>
        <dd>{connected ? <span className="chip bg-ok/15 text-ok">Connected</span> : c.keys.length ? <span className="chip bg-warn/15 text-warn">Key made, not used yet</span> : <span className="chip bg-sunken text-muted">Not connected</span>} <span className="text-xs text-muted">Last call from SampBidx: {when(c.lastCallAt)}</span></dd>
        <dt className="text-muted">Address</dt>
        <dd className="flex min-w-0 items-center gap-2"><code className="truncate font-mono text-xs" translate="no">{c.apiBase}</code><button className="btn-ghost h-7 px-2" aria-label="Copy address" onClick={() => copy(c.apiBase)}><Copy className="h-3.5 w-3.5" /></button></dd>
        <dt className="text-muted">API key</dt>
        <dd>
          {c.keys.length ? <span translate="no">{c.keys.map((k) => `${k.name} (${k.prefix}…)`).join(', ')}</span> : 'None yet'}
          {isAdmin && <button className="btn-ghost ml-2 h-7 px-2 text-xs" onClick={newKey}>Create SampBidx key</button>}
        </dd>
      </dl>
      {key && (
        <div className="rounded-lg border border-warn/40 bg-warn/10 p-3">
          <p className="mb-2 font-medium">Enter this key in SampBidx now (Sign-in: API key). It will not be shown again.</p>
          <div className="flex min-w-0 items-center gap-2"><code className="break-all font-mono text-xs" translate="no">{key}</code><button className="btn-ghost h-7 shrink-0 px-2" aria-label="Copy key" onClick={() => copy(key)}><Copy className="h-3.5 w-3.5" /></button></div>
        </div>
      )}
      <div>
        <div className="mb-1 font-medium">Enter these addresses in SampBidx</div>
        <table className="w-full max-w-3xl overflow-hidden rounded-lg border border-line">
          <tbody className="divide-y divide-line">
            {LABELS.map(([k, label]) => (
              <tr key={k}><td className="td w-32 whitespace-normal text-muted sm:w-44">{label}</td><td className="td whitespace-normal"><code className="break-all font-mono text-xs" translate="no">{c.addresses[k]}</code></td><td className="td w-10"><button className="btn-ghost h-7 px-2" aria-label={`Copy ${label}`} onClick={() => copy(c.addresses[k])}><Copy className="h-3.5 w-3.5" /></button></td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="border-t border-line pt-4">
        <div className="mb-1 font-medium">Events to SampBidx (optional)</div>
        <p className="mb-3 text-muted">With these, SampBidx sees a change within a minute. Without them it reads changes on its own schedule. Copy both from SampBidx (API &amp; Webhook Management). The secret is stored encrypted and never shown again.</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Events address"><input className="input w-[min(24rem,calc(100vw-4rem))]" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://sampbidx.example.com/api/hooks/samptrek/your-org" disabled={!isAdmin} /></Field>
          <Field label="Signing secret" hint={c.hasSecret ? 'Saved. Leave empty to keep it.' : undefined}><input className="input w-72 max-w-full" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" disabled={!isAdmin} placeholder={c.hasSecret ? '••••••••' : ''} /></Field>
          {isAdmin && <button className="btn-primary" onClick={() => save({ eventsUrl: url.trim() || null, ...(secret.trim() ? { secret: secret.trim() } : {}) })}>Save</button>}
          {isAdmin && c.eventsUrl && c.hasSecret && <button className="btn-ghost" onClick={sendTest}>Send test</button>}
        </div>
        {isAdmin && <div className="mt-3"><Toggle checked={c.eventsOn} onChange={(v) => save({ eventsOn: v })} label="Send events" /></div>}
        {test && <p className={test.ok ? 'mt-2 text-ok' : 'mt-2 text-bad'} role="status">{test.message}</p>}
        <p className="mt-2 text-xs text-muted">Last success: {when(c.lastSuccessAt)}{c.lastError ? <> · Last error ({when(c.lastErrorAt)}): <span translate="no">{c.lastError}</span></> : null}</p>
      </div>

      <div className="flex flex-wrap items-end gap-4 border-t border-line pt-4">
        <Field label="Standard project manager" hint="When the bid owner is not an active admin or project manager here.">
          <Select className="input w-64" value={c.defaultPmId ?? ''} onChange={(e) => save({ defaultPmId: e.target.value || null })} disabled={!isAdmin}>
            <option value="">The person who made the key</option>
            {c.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <div className="pb-2"><Toggle checked={c.createClients} onChange={(v) => isAdmin && save({ createClients: v })} label="Create unknown clients (marked “from SampBidx”)" /></div>
        {saved && <span className="pb-2 text-ok" role="status">Saved</span>}
      </div>

      {isAdmin && (
        <div className="border-t border-line pt-4">
          <button className="btn-ghost" onClick={() => (log ? setLog(null) : get<LogRow[]>('/integrations/sampbidx/log').then(setLog).catch(setError))}>{log ? 'Hide log' : 'Show log'}</button>
          {log && (
            <div className="mt-2 max-h-80 overflow-auto rounded-lg border border-line">
              {log.length === 0 ? <p className="p-3 text-muted">Nothing yet.</p> : (
                <table className="w-full text-xs">
                  <thead className="bg-sunken/60"><tr><th className="th">Time</th><th className="th">Direction</th><th className="th">What</th><th className="th">Bid</th><th className="th">Result</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {log.map((l) => (
                      <tr key={l.id}>
                        <td className="td whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                        <td className="td">{l.direction === 'IN' ? 'From SampBidx' : 'To SampBidx'}</td>
                        <td className="td" translate="no">{l.action}</td>
                        <td className="td font-mono" translate="no">{l.bidNumber ?? '–'}</td>
                        <td className={l.ok ? 'td text-ok' : 'td text-bad'}>{l.httpStatus ?? ''} {l.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
