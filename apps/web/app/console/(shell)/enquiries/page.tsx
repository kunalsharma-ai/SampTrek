'use client';
import clsx from 'clsx';
import { Mail, Phone, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ENQUIRY_STATUS, type EnquiryStatus, useConsole } from '@/components/console/context';
import { Select } from '@/components/form/select';
import { Pager } from '@/components/pager';
import { Empty, ErrorBox, Field, Loading, PageHeader } from '@/components/ui';
import { get, patch } from '@/lib/api';
import { ago } from '@/lib/super-admin';

interface Enquiry { id: string; name: string; company: string; email: string; phone: string | null; country: string | null; topic: string; message: string; referrer: string | null; status: EnquiryStatus; assigneeId: string | null; notes: string | null; createdAt: string }
interface Data { total: number; items: Enquiry[]; assignees: { id: string; name: string }[] }

export default function EnquiriesPage() {
  const manage = useConsole()!.can('enquiries.manage');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<Data>(`/console/enquiries?${new URLSearchParams({ ...(q.trim() ? { q: q.trim() } : {}), ...(status ? { status } : {}), skip: String((page - 1) * size), take: String(size) })}`).then(setData).catch(setError), [q, status, page, size]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const save = async (e: Enquiry, b: Partial<Enquiry>) => { setError(null); try { await patch(`/console/enquiries/${e.id}`, b); await load(); } catch (err) { setError(err); } };
  return (
    <>
      <PageHeader title="Website enquiries" subtitle="Messages from the Contact us form on the public Help & Support page." />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-60"><span className="sr-only">Search enquiries</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden /><input className="input pl-9" placeholder="Name, company, email or message" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status">
          {[['', 'All'], ...Object.entries(ENQUIRY_STATUS).map(([k, v]) => [k, v[0]])].map(([k, l]) => <button key={k} type="button" aria-pressed={status === k} onClick={() => { setStatus(k); setPage(1); }} className={clsx('rounded-full border px-3 py-1 text-xs font-medium', status === k ? 'border-transparent bg-brand text-brand-ink' : 'border-line bg-panel text-muted hover:text-ink')}>{l}</button>)}
        </div>
      </div>
      <ErrorBox error={error} />
      {!data ? !error && <Loading /> : data.items.length === 0 ? <Empty>{q || status ? 'No enquiry matches.' : 'No enquiries yet.'}</Empty> : (
        <>
          <div className="space-y-4">
            {data.items.map((e) => (
              <article key={e.id} className="card grid gap-5 p-5 lg:grid-cols-[1fr_17rem]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{e.name}, {e.company}</h2><span className={clsx('chip', ENQUIRY_STATUS[e.status][1])}>{ENQUIRY_STATUS[e.status][0]}</span><span className="chip bg-sunken text-muted">{e.topic}</span><span className="ml-auto text-xs text-muted">{ago(e.createdAt)}</span></div>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm">{e.message}</p>
                  <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
                    <a className="inline-flex items-center gap-1.5 text-brand hover:underline" href={`mailto:${e.email}?subject=${encodeURIComponent('Your SampTrek enquiry')}`}><Mail className="h-4 w-4" aria-hidden />{e.email}</a>
                    {e.phone && <a className="inline-flex items-center gap-1.5 text-brand hover:underline" href={`tel:${e.phone}`}><Phone className="h-4 w-4" aria-hidden />{e.phone}</a>}
                    {e.country && <span className="text-muted">{e.country}</span>}
                  </div>
                </div>
                <div className="space-y-3">
                  <Field label="Status"><Select className="input" disabled={!manage} value={e.status} onChange={(x) => save(e, { status: x.target.value as EnquiryStatus })}>{Object.entries(ENQUIRY_STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</Select></Field>
                  <Field label="Assigned to"><Select className="input" disabled={!manage} value={e.assigneeId ?? ''} onChange={(x) => save(e, { assigneeId: x.target.value || null })}><option value="">Nobody yet</option>{data.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  <Field label="Notes" hint="Saved when you leave the box."><textarea className="input min-h-[70px]" disabled={!manage} maxLength={5000} defaultValue={e.notes ?? ''} onBlur={(x) => { const notes = x.target.value.trim() || null; if (notes !== e.notes) void save(e, { notes }); }} /></Field>
                </div>
              </article>
            ))}
          </div>
          <div className="card mt-4"><Pager page={page} pageSize={size} total={data.total} onPage={setPage} onPageSize={setSize} noun="enquiries" /></div>
        </>
      )}
    </>
  );
}
