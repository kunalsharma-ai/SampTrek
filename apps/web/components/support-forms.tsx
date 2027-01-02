'use client';
import clsx from 'clsx';
import { ArrowLeft, Headset, Send } from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { TICKET_STATUS, type TicketStatus } from '@/components/console/context';
import { Select } from '@/components/form/select';
import { ErrorBox, Field } from '@/components/ui';
import { get, post } from '@/lib/api';
import { ago } from '@/lib/super-admin';

interface TicketRow { id: string; ref: string; subject: string; status: TicketStatus; createdByName: string; lastMessageAt: string }
interface Ticket extends TicketRow { messages: { id: string; fromTeam: boolean; authorName: string; body: string; createdAt: string }[] }

/** Tickets from a workspace to the SampTrek team (docs/CONSOLE_ADMIN.md). Shows nothing until the team opens them. */
export function SupportTickets() {
  const [list, setList] = useState<{ open: boolean; categories: string[]; tickets: TicketRow[] } | null>(null);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [form, setForm] = useState<{ category: string; subject: string; message: string } | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<typeof list>('/support/tickets').then(setList).catch(() => undefined), []);
  useEffect(() => { void load(); }, [load]);
  if (!list || (!list.open && !list.tickets.length)) return null;
  const run = (fn: () => Promise<void>) => async (e?: FormEvent) => { e?.preventDefault(); setError(null); setBusy(true); try { await fn(); } catch (err) { setError(err); } finally { setBusy(false); } };
  const send = run(async () => { setTicket(await post<Ticket>('/support/tickets', form)); setForm(null); await load(); });
  const answer = run(async () => { setTicket(await post<Ticket>(`/support/tickets/${ticket!.id}/messages`, { body: reply })); setReply(''); await load(); });
  const chip = (s: TicketStatus) => <span className={clsx('chip', TICKET_STATUS[s][1])}>{s === 'WAITING_FOR_CLIENT' ? 'Waiting for you' : s === 'ESCALATED' ? 'In progress' : TICKET_STATUS[s][0]}</span>;
  return (
    <section id="tickets" className="card scroll-mt-24 p-5" data-section="workspace">
      <div className="flex flex-wrap items-center gap-3"><span className="sec-tile h-9 w-9 shrink-0" aria-hidden><Headset className="h-4 w-4" /></span><div className="min-w-0 flex-1"><h3 className="font-semibold">Ask the SampTrek team</h3><p className="text-sm text-muted">Answers appear here and come to you by email.</p></div>
        {list.open && !form && !ticket && <button type="button" className="btn-primary" onClick={() => setForm({ category: list.categories[0], subject: '', message: '' })}>New ticket</button>}</div>
      <div className="mt-4 space-y-4">
        <ErrorBox error={error} />
        {form ? (
          <form onSubmit={send} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[12rem_1fr]"><Field label="About"><Select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{list.categories.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field><Field label="Subject"><input className="input" required minLength={3} maxLength={200} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field></div>
            <Field label="Message" hint="Say what you clicked and what you saw."><textarea className="input min-h-[120px]" required maxLength={10000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
            <div className="flex gap-2"><button className="btn-primary" disabled={busy}><Send className="h-4 w-4" aria-hidden />Send</button><button type="button" className="btn-ghost" onClick={() => setForm(null)}>Cancel</button></div>
          </form>
        ) : ticket ? (
          <div className="space-y-3">
            <button type="button" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink" onClick={() => { setTicket(null); setError(null); }}><ArrowLeft className="h-4 w-4" aria-hidden />All tickets</button>
            <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-xs text-muted">{ticket.ref}</span><span className="font-semibold">{ticket.subject}</span>{chip(ticket.status)}</div>
            {ticket.messages.map((m) => <div key={m.id} className={clsx('max-w-[90%] rounded-xl p-3 text-sm', m.fromTeam ? 'bg-brand/10' : 'ml-auto bg-sunken')}><div className="mb-1 text-xs text-muted"><b className="text-ink">{m.authorName}</b>{m.fromTeam && ', SampTrek team'} · {ago(m.createdAt)}</div><p className="whitespace-pre-wrap break-words">{m.body}</p></div>)}
            {ticket.status === 'CLOSED' ? <p className="text-sm text-muted">This ticket is closed.</p> : <form onSubmit={answer} className="flex items-end gap-2"><textarea className="input min-h-[60px] flex-1" required maxLength={10000} aria-label="Your answer" placeholder="Write an answer…" value={reply} onChange={(e) => setReply(e.target.value)} /><button className="btn-primary" disabled={busy || !reply.trim()}><Send className="h-4 w-4" aria-hidden />Send</button></form>}
          </div>
        ) : list.tickets.length > 0 && (
          <ul className="divide-y divide-line">{list.tickets.map((t) => <li key={t.id}><button type="button" className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-left text-sm hover:text-brand" onClick={run(async () => setTicket(await get<Ticket>(`/support/tickets/${t.id}`)))}><span className="font-mono text-xs text-muted">{t.ref}</span><span className="min-w-0 flex-1 truncate font-medium">{t.subject}</span>{chip(t.status)}<span className="text-xs text-muted">{ago(t.lastMessageAt)}</span></button></li>)}</ul>
        )}
      </div>
    </section>
  );
}

/** Contact us on SampTrek's own public Help & Support page. Shows nothing until the SampTrek team opens it. */
export function ContactForm() {
  const blank = { name: '', company: '', email: '', phone: '', country: '', message: '', answer: '', homepage: '' };
  const [info, setInfo] = useState<{ open: boolean; topics?: string[]; challenge?: { token: string; question: string } } | null>(null);
  const [f, setF] = useState(blank);
  const [topic, setTopic] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => get<NonNullable<typeof info>>('/public/contact').then((r) => { setInfo(r); setTopic((t) => t || r.topics?.[0] || ''); }).catch(() => undefined), []);
  useEffect(() => { void load(); }, [load]);
  if (!info?.open || !info.topics || !info.challenge) return null;
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null); setBusy(true);
    try {
      await post('/public/contact', { ...f, phone: f.phone || undefined, country: f.country || undefined, homepage: f.homepage || undefined, topic, challenge: info.challenge!.token, referrer: document.referrer.slice(0, 300) || undefined });
      setSent(true); setF(blank);
    } catch (err) { setError(err); setF((x) => ({ ...x, answer: '' })); await load(); } finally { setBusy(false); }
  };
  return (
    <section id="contact-us" className="card scroll-mt-24 p-5 sm:p-6" data-section="workspace">
      <div className="flex items-center gap-3"><span className="sec-tile h-10 w-10 shrink-0" aria-hidden><Send className="h-4 w-4" /></span><div><h3 className="text-lg font-bold">Contact us</h3><p className="text-sm text-muted">Ask about SampTrek, prices or a demo. We answer by email.</p></div></div>
      {sent ? <div className="mt-4 rounded-xl bg-ok/10 p-4 text-sm text-ok" role="status">Thank you. Your message reached the SampTrek team. <button type="button" className="font-semibold underline" onClick={() => { setSent(false); void load(); }}>Write another</button></div> : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <ErrorBox error={error} />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Your name"><input className="input" required maxLength={120} autoComplete="name" value={f.name} onChange={set('name')} /></Field>
            <Field label="Company"><input className="input" required maxLength={160} autoComplete="organization" value={f.company} onChange={set('company')} /></Field>
            <Field label="Email"><input className="input" required type="email" autoComplete="email" value={f.email} onChange={set('email')} /></Field>
            <Field label="Phone (optional)"><input className="input" type="tel" maxLength={40} autoComplete="tel" value={f.phone} onChange={set('phone')} /></Field>
            <Field label="Country (optional)"><input className="input" maxLength={80} autoComplete="country-name" value={f.country} onChange={set('country')} /></Field>
            <Field label="About"><Select className="input" value={topic} onChange={(e) => setTopic(e.target.value)}>{info.topics.map((t) => <option key={t} value={t}>{t}</option>)}</Select></Field>
          </div>
          <Field label="Message"><textarea className="input min-h-[110px]" required minLength={10} maxLength={4000} value={f.message} onChange={set('message')} /></Field>
          <div className="absolute -left-[9999px]" aria-hidden><label>Leave this empty<input tabIndex={-1} autoComplete="off" value={f.homepage} onChange={set('homepage')} /></label></div>
          <div className="flex flex-wrap items-end gap-3"><Field label={info.challenge.question} hint="A quick check against robots."><input className="input w-40" required inputMode="numeric" maxLength={20} autoComplete="off" value={f.answer} onChange={set('answer')} /></Field><button className="btn-primary ml-auto" disabled={busy}><Send className="h-4 w-4" aria-hidden />{busy ? 'Sending…' : 'Send message'}</button></div>
        </form>
      )}
    </section>
  );
}
