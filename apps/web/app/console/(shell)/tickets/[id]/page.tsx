'use client';
import clsx from 'clsx';
import { ArrowLeft, EyeOff, Send } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { PRIORITY, type Priority, TICKET_STATUS, type TicketStatus, useConsole } from '@/components/console/context';
import { Select } from '@/components/form/select';
import { ErrorBox, Field, Loading, PageHeader, Section } from '@/components/ui';
import { get, patch, post } from '@/lib/api';

interface Ticket {
  id: string; ref: string; subject: string; category: string; status: TicketStatus; priority: Priority; assigneeId: string | null; createdByName: string; createdByEmail: string; createdAt: string;
  organization: { id: string; name: string }; assignees: { id: string; name: string }[]; emailed?: boolean | null;
  messages: { id: string; fromTeam: boolean; authorName: string; body: string; internal: boolean; createdAt: string }[];
}

export default function TicketPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useConsole()!;
  const [t, setT] = useState<Ticket | null>(null);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<Ticket>(`/console/tickets/${id}`).then(setT).catch(setError); }, [id]);
  if (!t) return error ? <ErrorBox error={error} /> : <Loading />;
  const manage = can('tickets.manage');
  const save = async (b: Partial<Pick<Ticket, 'status' | 'priority' | 'assigneeId'>>) => { setError(null); setNote(null); try { setT(await patch<Ticket>(`/console/tickets/${id}`, b)); setNote('Saved.'); } catch (e) { setError(e); } };
  const send = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setNote(null); setBusy(true);
    try {
      const r = await post<Ticket>(`/console/tickets/${id}/messages`, { body, internal });
      setT(r); setBody('');
      setNote(internal ? 'Note saved. The client does not see it.' : r.emailed ? `Sent, and emailed to ${t.createdByEmail}.` : 'Sent. The client sees it in Help & Support; the email could not be sent.');
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <>
      <Link href="/console/tickets" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden />Support tickets</Link>
      <PageHeader title={t.subject} subtitle={<span className="flex flex-wrap items-center gap-2"><span className="font-mono">{t.ref}</span>{t.category}<span className="chip bg-white/20 text-white">{TICKET_STATUS[t.status][0]}</span></span>} />
      <div className="mb-4 space-y-3"><ErrorBox error={error} />{note && <div className="rounded-lg bg-ok/10 p-3 text-sm text-ok" role="status">{note}</div>}</div>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-4">
          {t.messages.map((m) => (
            <article key={m.id} className={clsx('card max-w-[85%] p-4', m.fromTeam && 'ml-auto', m.internal ? 'border-dashed !border-warn/60 !bg-warn/5' : m.fromTeam && '!bg-brand/5')}>
              <div className="mb-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted"><span className="font-semibold text-ink">{m.authorName}</span>{m.internal ? <span className="inline-flex items-center gap-1 font-medium text-warn"><EyeOff className="h-3 w-3" aria-hidden />Note, only for the team</span> : m.fromTeam ? 'SampTrek team' : t.organization.name}<time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</time></div>
              <p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
            </article>
          ))}
          {manage && (t.status === 'CLOSED' && !internal ? <p className="card p-4 text-sm text-muted">This ticket is closed. Change its status to answer again.</p> : (
            <form onSubmit={send} className="card space-y-3 p-4">
              <textarea className="input min-h-[120px]" required maxLength={10000} aria-label={internal ? 'Note' : 'Answer'} placeholder={internal ? 'A note for the team…' : `Answer ${t.createdByName}…`} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[rgb(var(--brand))]" checked={internal} onChange={(e) => setInternal(e.target.checked)} />Only a note for the team</label>
                <button className="btn-primary" disabled={busy || !body.trim()}><Send className="h-4 w-4" aria-hidden />{internal ? 'Save note' : 'Send answer'}</button>
              </div>
            </form>
          ))}
        </div>
        <Section title="Details">
          <div className="space-y-4 text-sm">
            <div><div className="text-xs text-muted">From</div><div className="font-medium">{t.createdByName}</div><a className="break-all text-brand hover:underline" href={`mailto:${t.createdByEmail}`}>{t.createdByEmail}</a></div>
            <div><div className="text-xs text-muted">Organisation</div>{can('clients.view') ? <Link className="font-medium text-brand hover:underline" href={`/console/organizations/${t.organization.id}`}>{t.organization.name}</Link> : <span className="font-medium">{t.organization.name}</span>}</div>
            <Field label="Status"><Select className="input" disabled={!manage} value={t.status} onChange={(e) => save({ status: e.target.value as TicketStatus })}>{(Object.keys(TICKET_STATUS) as TicketStatus[]).map((s) => <option key={s} value={s}>{TICKET_STATUS[s][0]}</option>)}</Select></Field>
            <Field label="Priority"><Select className="input" disabled={!manage} value={t.priority} onChange={(e) => save({ priority: e.target.value as Priority })}>{(Object.keys(PRIORITY) as Priority[]).map((p) => <option key={p} value={p}>{PRIORITY[p][0]}</option>)}</Select></Field>
            <Field label="Assigned to"><Select className="input" disabled={!manage} value={t.assigneeId ?? ''} onChange={(e) => save({ assigneeId: e.target.value || null })}><option value="">Nobody yet</option>{t.assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
          </div>
        </Section>
      </div>
    </>
  );
}
