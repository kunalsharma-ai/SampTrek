'use client';
import clsx from 'clsx';
import { useCallback, useEffect, useState } from 'react';
import { useMe } from '@/components/me';
import { ChatWithButton } from '@/components/sampconnect/sampconnect';
import { Empty, ErrorBox, Loading, PageHeader, Section, Toggle } from '@/components/ui';
import { api, get } from '@/lib/api';

interface Person { id: string; name: string; email: string; role: string; active: boolean; on: boolean; account: 'NONE' | 'PENDING' | 'READY' | 'FAILED'; error: string | null }
interface Access { configured: boolean; given: boolean; state: 'READY' | 'PENDING' | 'FAILED'; message: string | null; people: Person[] }

const ACCOUNT: Record<Person['account'], [string, string]> = { READY: ['Ready', 'bg-ok/15 text-ok'], PENDING: ['Being made', 'bg-info/15 text-info'], FAILED: ['Failed', 'bg-bad/15 text-bad'], NONE: ['Off', 'bg-sunken text-muted'] };
const ROLE: Record<string, string> = { ADMIN: 'Admin', PROJECT_MANAGER: 'Project manager', SALES: 'Sales', VIEWER: 'Viewer' };

/** Settings → SampConnect (docs/SAMPCONNECT_CHAT.md): an admin switches SampConnect off or on for people. Nothing else to set up. */
export default function SampConnectAccess() {
  const me = useMe();
  const [a, setA] = useState<Access | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Access>('/sampconnect/access').then(setA).catch(setError), []);
  useEffect(() => { void load(); }, [load]);
  const set = async (userIds: string[], on: boolean) => {
    setError(null);
    try { setA(await api<Access>('/sampconnect/access', { method: 'PUT', json: { userIds, on } })); } catch (e) { setError(e); }
  };
  if (!a) return error ? <ErrorBox error={error} /> : <Loading />;
  const active = a.people.filter((p) => p.active);
  return (
    <>
      <PageHeader title="SampConnect" subtitle="Team chat, calls and meetings. Everyone on your team gets a SampConnect account by themselves, with nothing to set up. You can only switch it off or on for people." />
      {error ? <div className="mb-4"><ErrorBox error={error} /></div> : null}
      {!a.configured ? <Empty>SampConnect is not set up on this SampTrek yet. Your SampTrek provider adds it once for everyone.</Empty>
        : !a.given ? <Empty>SampConnect is not part of your organisation’s access. Ask your SampTrek provider.</Empty>
        : (
          <Section title="People" actions={
            <div className="flex gap-1.5">
              <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => set(active.map((p) => p.id), true)}>On for everyone</button>
              <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => set(active.filter((p) => p.id !== me?.user.id).map((p) => p.id), false)}>Off for everyone else</button>
            </div>
          }>
            {a.state === 'FAILED' && a.message && <div className="border-b border-line bg-bad/10 px-5 py-2 text-sm text-bad">{a.message}</div>}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead><tr><th className="th">Person</th><th className="th">Role</th><th className="th">SampConnect account</th><th className="th">On</th><th className="th" /></tr></thead>
                <tbody>
                  {a.people.map((p) => (
                    <tr key={p.id} className={clsx('border-t border-line', !p.active && 'opacity-50')} data-person={p.email}>
                      <td className="td"><div className="font-medium">{p.name}</div><div className="text-xs text-muted">{p.email}</div></td>
                      <td className="td text-xs">{ROLE[p.role] ?? p.role}</td>
                      <td className="td"><span className={clsx('chip', ACCOUNT[p.account][1])}>{p.active ? ACCOUNT[p.account][0] : 'Deactivated'}</span>{p.error && <div className="mt-1 text-xs text-bad">{p.error}</div>}</td>
                      <td className="td">{p.active && <Toggle checked={p.on} label={`SampConnect for ${p.name}`} onChange={(v) => set([p.id], v)} />}</td>
                      <td className="td text-right">{p.active && p.on && me && <ChatWithButton userId={p.id} selfId={me.user.id} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>
        )}
    </>
  );
}
