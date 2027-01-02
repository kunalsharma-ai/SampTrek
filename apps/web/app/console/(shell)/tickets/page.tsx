'use client';
import clsx from 'clsx';
import { Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PRIORITY, type Priority, TICKET_STATUS, type TicketStatus } from '@/components/console/context';
import { Pager } from '@/components/pager';
import { Empty, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { get } from '@/lib/api';
import { ago } from '@/lib/super-admin';

interface Row { id: string; ref: string; subject: string; category: string; status: TicketStatus; priority: Priority; createdByName: string; lastMessageAt: string; organization: { id: string; name: string }; assignee: string | null }
const FILTERS = [['open', 'All open'], ['', 'All'], ...(Object.keys(TICKET_STATUS) as TicketStatus[]).map((s) => [s, TICKET_STATUS[s][0]])] as [string, string][];

export default function TicketsPage() {
  const [status, setStatus] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [data, setData] = useState<{ total: number; items: Row[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { const s = new URLSearchParams(window.location.search).get('status'); setStatus(s && s in TICKET_STATUS ? s : 'open'); }, []);
  useEffect(() => {
    if (status === null) return;
    let live = true;
    const t = setTimeout(() => {
      get<{ total: number; items: Row[] }>(`/console/tickets?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}), skip: String((page - 1) * size), take: String(size) })}`).then((d) => { if (live) { setData(d); setError(null); } }).catch((e) => live && setError(e));
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, status, page, size]);
  return (
    <>
      <PageHeader title="Support tickets" subtitle="Questions and problems clients send from Help & Support in SampTrek." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-60"><span className="sr-only">Search tickets</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden /><input className="input pl-9" placeholder="Number, subject, person or organisation" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status">
          {FILTERS.map(([k, l]) => <button key={k} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setPage(1); }} className={clsx('rounded-full border px-3 py-1 text-xs font-medium', status === k ? 'border-transparent bg-brand text-brand-ink' : 'border-line bg-panel text-muted hover:text-ink')}>{l}</button>)}
        </div>
      </div>
      <ErrorBox error={error} />
      {!data ? !error && <Loading /> : data.items.length === 0 ? <Empty>{q || status !== 'open' ? 'No ticket matches.' : 'No open tickets. New ones from clients appear here.'}</Empty> : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-line">
            {data.items.map((t) => (
              <li key={t.id}>
                <Link href={`/console/tickets/${t.id}`} className="grid gap-x-4 gap-y-1 px-5 py-3.5 transition-colors hover:bg-sunken/60 md:grid-cols-[1fr_auto_9rem_6rem] md:items-center">
                  <span className="min-w-0"><span className="flex min-w-0 items-baseline gap-2"><span className="shrink-0 font-mono text-xs text-muted">{t.ref}</span><span className="truncate font-semibold">{t.subject}</span></span><span className="block truncate text-xs text-muted">{t.organization.name} · {t.createdByName} · {t.category}</span></span>
                  <span className="flex items-center gap-2">{t.priority !== 'NORMAL' && <span className={clsx('text-xs font-semibold', PRIORITY[t.priority][1])}>{PRIORITY[t.priority][0]}</span>}<span className={clsx('chip', TICKET_STATUS[t.status][1])}>{TICKET_STATUS[t.status][0]}</span></span>
                  <span className="truncate text-xs text-muted">{t.assignee ?? 'Nobody yet'}</span>
                  <span className="text-xs text-muted md:text-right">{ago(t.lastMessageAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
          <Pager page={page} pageSize={size} total={data.total} onPage={setPage} onPageSize={setSize} noun="tickets" />
        </div>
      )}
    </>
  );
}
