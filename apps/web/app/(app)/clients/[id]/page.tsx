'use client';
import {
  AlertTriangle, BadgeCheck, Building2, CalendarClock, CalendarDays, CheckCircle2, CircleDollarSign, Clock3, FileText, Filter, FolderKanban, Globe2, Hash, Hourglass,
  LifeBuoy, ListTodo, Mail, MapPin, MessagesSquare, Pencil, Phone, ReceiptText, ShieldCheck, Sparkles, TrendingUp, UserRound, Users, Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { canEdit, useMe } from '@/components/me';
import { HeroFx, StoryLook } from '@/components/story/look';
import { Funnel } from '@/components/story/story-charts';
import { StoryFiles, StoryQuality, StoryTickets } from '@/components/story/story-parts';
import { PartyAvatar, SecurityChecks, StatusPill, TrendChart, type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week } from '@/components/story/story-ui';
import { Country, day, daysFromNow, EmptyState, FilterBar, Heading, Meter, MiniRing, money, MoneyChip, MonthBars, nf, pct, Split, WindowStrip } from '@/components/dash/kit';
import { get } from '@/lib/api';

interface Invoice { id: string; number: string; status: string; currency: string; total: number; completes: number; issuedAt: string | null; dueAt: string | null; paidAt: string | null; createdAt: string; projectId: string; project: string | null }
interface FollowUp { id: string; title: string; status: string; priority: string; dueAt: string | null; projectId: string | null; project: string | null; assignee: { id: string; name: string } | null }
export interface ClientStory {
  client: { id: string; name: string; code: string; status: string; category: string | null; website: string | null; billingAddress: string | null; taxId: string | null; createdAt: string; createdFrom: string | null; logoUrl: string | null; contacts: { id: string; name: string; email: string | null; phone: string | null }[] };
  counts: Record<string, number>;
  projects: ProjectRow[];
  managers: { id: string; name: string; projects: number; role: string }[];
  vendors: { id: string; name: string; code: string; status: string; logoUrl: string | null; projects: number; completes: number; clicks: number; quality: number | null }[];
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  tickets: { id: string; number: number; subject: string; status: string; kind: string; lastMessageAt: string }[];
  files: { id: string; name: string; kind: string; size: number; createdAt: string }[];
  invoices: { status: string; currency: string; count: number; total: number }[];
  invoiceList?: Invoice[];
  followUps?: FollowUp[];
}

const TONE: Record<string, string> = { LIVE: 'var(--st-live)', TEST: 'var(--st-test)', HOLD: 'var(--st-hold)', DRAFT: 'var(--st-draft)', CLOSED: 'var(--st-closed)', INVOICED: 'var(--st-invoiced)' };
type Bucket = 'all' | 'active' | 'pending' | 'done';
const BUCKET: Record<Bucket, string[]> = { all: [], active: ['LIVE'], pending: ['DRAFT', 'TEST', 'HOLD'], done: ['CLOSED', 'INVOICED'] };

/**
 * Client dashboard, design "Atelier" (docs/DASHBOARD_DESIGNS.md): an editorial relationship profile in teal, emerald
 * and gold. It leads with who the client is and how the relationship is going, then money, the project portfolio,
 * payments, conversations and the relationship timeline. Every number comes from GET /story/clients/:id.
 */
export default function ClientDashboardPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [d, setD] = useState<ClientStory | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [bucket, setBucket] = useState<Bucket>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const pick = (b: Bucket) => { setBucket(b); document.getElementById('portfolio')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  useEffect(() => { setD(null); setError(null); get<ClientStory>(`/story/clients/${id}`).then(setD).catch(setError); }, [id]);

  const invoices = useMemo(() => d?.invoiceList ?? [], [d]);
  const mainCurrency = useMemo(() => {
    const by = new Map<string, number>();
    for (const i of invoices) if (i.status !== 'VOID') by.set(i.currency, (by.get(i.currency) ?? 0) + i.total);
    return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [invoices]);

  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the client dashboard" />;
  const c = d.client;
  const contact = c.contacts[0];
  const total = d.projects.length;
  const active = d.counts.LIVE ?? 0;
  const completed = (d.counts.CLOSED ?? 0) + (d.counts.INVOICED ?? 0);
  const pending = (d.counts.DRAFT ?? 0) + (d.counts.TEST ?? 0) + (d.counts.HOLD ?? 0);
  const running = d.projects.filter((p) => ['TEST', 'LIVE', 'HOLD'].includes(p.status));
  const target = running.reduce((a, p) => a + p.target, 0), done = running.reduce((a, p) => a + p.completes, 0);
  const now = Date.now();
  const overdueInv = (i: Invoice) => i.status === 'SENT' && !!i.dueAt && new Date(i.dueAt).getTime() < now;
  const sumWhere = (f: (i: Invoice) => boolean) => invoices.filter((i) => i.currency === mainCurrency && f(i)).reduce((a, i) => a + i.total, 0);
  const otherCurrencies = [...new Set(invoices.map((i) => i.currency))].filter((x) => x !== mainCurrency);
  const billed = sumWhere((i) => i.status !== 'VOID' && i.status !== 'DRAFT');
  const paid = sumWhere((i) => i.status === 'PAID');
  const outstanding = sumWhere((i) => i.status === 'SENT');
  const overdue = sumWhere(overdueInv);
  const draft = sumWhere((i) => i.status === 'DRAFT');

  const shown = d.projects
    .filter((p) => bucket === 'all' || BUCKET[bucket].includes(p.status))
    .filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => sort === 'progress' ? (b.progress ?? -1) - (a.progress ?? -1) : sort === 'end' ? (a.fieldEndAt ?? '9').localeCompare(b.fieldEndAt ?? '9') : b.createdAt.localeCompare(a.createdAt));

  // The relationship timeline: milestones grouped by month.
  const months: { label: string; items: Milestone[] }[] = [];
  for (const m of d.milestones) {
    const label = new Date(m.at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (months[months.length - 1]?.label !== label) months.push({ label, items: [] });
    months[months.length - 1]!.items.push(m);
  }
  const maxVendor = Math.max(1, ...d.vendors.map((v) => v.completes));

  return (
    <StoryLook section="clients">
      <div className="dz dz-client">
        <nav className="text-xs text-muted"><Link href="/clients" className="hover:underline">Clients</Link> / <span translate="no">{c.name}</span></nav>

        {/* Editorial profile header */}
        <header className="cz-hero dz-rise">
          <HeroFx milestones={d.milestones} />
          <div>
            <div className="cz-id">
              <PartyAvatar name={c.name} logoUrl={c.logoUrl} size="xl" />
              <div className="min-w-0 flex-1">
                <span className="cz-kicker"><Building2 className="h-3.5 w-3.5" aria-hidden />Client profile{c.category ? ` · ${c.category}` : ''}</span>
                <h1 className="cz-name" translate="no">{c.name.split(' ').slice(0, -1).join(' ')} <em>{c.name.split(' ').slice(-1)[0]}</em></h1>
                <div className="cz-facts">
                  <span className={c.status === 'ACTIVE' ? 'ok' : 'off'}><i />{c.status === 'ACTIVE' ? 'Active account' : 'Inactive account'}</span>
                  <span><Hash className="h-3.5 w-3.5" aria-hidden /><span translate="no">{c.code}</span></span>
                  <span><CalendarDays className="h-3.5 w-3.5" aria-hidden />Client since {day(c.createdAt)}</span>
                  {c.createdFrom === 'SAMPBIDX' && <span><Sparkles className="h-3.5 w-3.5" aria-hidden />Added from a SampBidx won bid</span>}
                  {c.website && <a href={c.website} target="_blank" rel="noreferrer noopener"><Globe2 className="h-3.5 w-3.5" aria-hidden />{c.website.replace(/^https?:\/\//, '')}</a>}
                  {c.taxId && <span><ReceiptText className="h-3.5 w-3.5" aria-hidden />Tax ID <span translate="no">{c.taxId}</span></span>}
                  {c.billingAddress && <span title={c.billingAddress}><MapPin className="h-3.5 w-3.5" aria-hidden />{c.billingAddress.split('\n')[0]}</span>}
                </div>
              </div>
            </div>
            <div className="cz-actions">
              <a href="#portfolio" className="pri"><FolderKanban className="h-4 w-4" aria-hidden />Project portfolio</a>
              <a href="#payments" className="sec"><Wallet className="h-4 w-4" aria-hidden />Payments</a>
              {canEdit(me) && <Link href={`/clients?edit=${c.id}`} className="sec"><Pencil className="h-4 w-4" aria-hidden />Edit client</Link>}
            </div>
          </div>
          <aside className="cz-card">
            <h3>Relationship health</h3>
            <Meter label="Projects completed" icon={CheckCircle2} value={total ? completed / total : null} note={`${completed} of ${total} projects closed or invoiced`} />
            <Meter label="Running projects delivered" icon={TrendingUp} value={target ? done / target : null} note={target ? `${nf(done)} of ${nf(target)} completes` : 'No running project'} />
            <Meter label="Quality score" icon={BadgeCheck} value={d.quality.score === null ? null : d.quality.score / 100} note={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : d.quality.band ?? undefined} />
            <Meter label="Client approval" icon={ShieldCheck} value={d.quality.acceptance} note={d.quality.acceptance === null ? 'Shows after 10 decided completes' : `${nf(d.totals.approved)} approved, ${nf(d.totals.rejected)} rejected`} />
            <div className="grid gap-2 border-t border-white/10 pt-3">
              {d.managers.slice(0, 2).map((m) => <div key={m.id} className="cz-person"><PartyAvatar name={m.name} size="sm" /><span>{m.name}<small>Relationship manager · {m.projects} project{m.projects === 1 ? '' : 's'}</small></span></div>)}
              {contact && <div className="cz-person"><PartyAvatar name={contact.name} size="sm" /><span>{contact.name}<small>{contact.email ?? contact.phone ?? 'Main contact'}</small></span></div>}
              {!d.managers.length && !contact && <p className="text-xs text-teal-100/80">No manager or contact yet.</p>}
            </div>
          </aside>
        </header>

        {/* Business ledger: clickable counters */}
        <section className="cz-ledger dz-rise" style={{ ['--d' as string]: 1 }} aria-label="Business performance">
          <button type="button" onClick={() => pick('all')} className="lift text-left" style={{ ['--c1' as string]: '#0d9488', ['--c2' as string]: '#5eead4' }}><span>Total projects</span><b>{nf(total)}</b><small>{d.vendors.length} vendor{d.vendors.length === 1 ? '' : 's'} involved</small></button>
          <button type="button" onClick={() => pick('active')} className="lift text-left" style={{ ['--c1' as string]: 'rgb(var(--st-live))', ['--c2' as string]: '#bef264' }}><span>Active</span><b>{nf(active)}</b><small>Live now</small></button>
          <button type="button" onClick={() => pick('done')} className="lift text-left" style={{ ['--c1' as string]: 'rgb(var(--st-invoiced))', ['--c2' as string]: '#c4b5fd' }}><span>Completed</span><b>{nf(completed)}</b><small>{total ? `${Math.round((100 * completed) / total)}% completion rate` : 'No projects yet'}</small></button>
          <button type="button" onClick={() => pick('pending')} className="lift text-left" style={{ ['--c1' as string]: '#f59e0b', ['--c2' as string]: '#fde68a' }}><span>Pending</span><b>{nf(pending)}</b><small>Draft, test or on hold</small></button>
          <a href="#payments" className="lift" style={{ ['--c1' as string]: '#10b981', ['--c2' as string]: '#a7f3d0' }}><span>Business billed</span><b>{mainCurrency ? money(mainCurrency, billed) : '–'}</b><small>{otherCurrencies.length ? `Plus invoices in ${otherCurrencies.join(', ')}` : 'Sent and paid invoices'}</small></a>
          <a href="#payments" className="lift" style={{ ['--c1' as string]: overdue ? 'rgb(var(--bad))' : '#0ea5e9', ['--c2' as string]: overdue ? '#fda4af' : '#7dd3fc' }}><span>Outstanding</span><b>{mainCurrency ? money(mainCurrency, outstanding) : '–'}</b><small>{overdue ? `${money(mainCurrency!, overdue)} overdue` : 'Nothing overdue'}</small></a>
        </section>

        {/* Money river */}
        <section className="dz-panel tint dz-rise" style={{ ['--d' as string]: 2 }}>
          <Heading kicker="Money journey" icon={CircleDollarSign} title={mainCurrency ? `From work done to cash in · ${mainCurrency}` : 'From work done to cash in'} actions={<Link href="/invoices" className="dz-link">All invoices</Link>} />
          {invoices.length ? (
            <div className="cz-river">
              <div style={{ ['--c' as string]: '#94a3b8' }}><span>Draft</span><b>{money(mainCurrency!, draft)}</b><small>{invoices.filter((i) => i.status === 'DRAFT' && i.currency === mainCurrency).length} not sent yet</small></div>
              <div style={{ ['--c' as string]: '#0ea5e9' }}><span>Sent</span><b>{money(mainCurrency!, outstanding)}</b><small>Awaiting payment</small></div>
              <div style={{ ['--c' as string]: overdue ? '#e11d48' : '#f59e0b' }}><span>Overdue</span><b>{money(mainCurrency!, overdue)}</b><small>{invoices.filter(overdueInv).length} past due date</small></div>
              <div style={{ ['--c' as string]: '#10b981' }}><span>Paid</span><b>{money(mainCurrency!, paid)}</b><small>{invoices.filter((i) => i.status === 'PAID').length} invoices settled</small></div>
            </div>
          ) : <EmptyState icon={ReceiptText} title="No invoices yet" text="Invoices for this client's approved completes show here, from draft to paid." />}
          {d.totals.pending > 0 && <p className="mt-3 flex items-center gap-2 text-xs text-warn"><Hourglass className="h-3.5 w-3.5" />{nf(d.totals.pending)} complete{d.totals.pending === 1 ? '' : 's'} waiting for this client&apos;s approval before they can be invoiced.</p>}
        </section>

        {/* Portfolio */}
        <section id="portfolio" className="dz-panel scroll-mt-24 dz-rise" style={{ ['--d' as string]: 3 }}>
          <Heading kicker="Project portfolio" icon={FolderKanban} title={`${nf(total)} project${total === 1 ? '' : 's'} for ${c.name}`} />
          <FilterBar label="Projects" value={bucket} onChange={setBucket} options={[{ id: 'all', label: 'All', count: total }, { id: 'active', label: 'Active', count: active }, { id: 'pending', label: 'Pending', count: pending }, { id: 'done', label: 'Completed', count: completed }]}
            search={q} onSearch={setQ} sort={sort} onSort={setSort} sorts={[{ id: 'recent', label: 'Newest first' }, { id: 'progress', label: 'Most progress' }, { id: 'end', label: 'Field end date' }]} />
          {shown.length ? (
            <div className="cz-portfolio">
              {shown.map((p) => {
                const left = p.fieldEndAt ? daysFromNow(p.fieldEndAt) : null;
                return (
                  <Link key={p.id} href={`/projects/${p.id}`} className="cz-tile lift" style={{ ['--tone' as string]: TONE[p.status] ?? 'var(--brand)' }}>
                    <div className="ct-top">
                      <MiniRing value={p.progress} label={`${p.code} progress`} tone={p.progress !== null && p.progress >= 1 ? 'ok' : p.overdue ? 'warn' : 'a'} />
                      <div className="min-w-0"><div className="ct-name" translate="no">{p.name}</div><div className="ct-code" translate="no">{p.code} · {p.category}</div></div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2"><StatusPill status={p.status} />{p.overdue && <span className="ct-late inline-flex items-center gap-1 text-xs"><AlertTriangle className="h-3.5 w-3.5" />Past end date</span>}</div>
                    <WindowStrip start={p.fieldStartAt} end={p.fieldEndAt} progress={p.progress} />
                    <div className="ct-meta">
                      <span><Users className="h-3 w-3" aria-hidden />{nf(p.completes)} / {nf(p.target)}</span>
                      <span><UserRound className="h-3 w-3" aria-hidden />{p.manager.name}</span>
                      {left !== null && ['TEST', 'LIVE', 'HOLD'].includes(p.status) && <span className={left < 0 ? 'ct-late' : ''}><CalendarClock className="h-3 w-3" aria-hidden />{left < 0 ? `${-left}d late` : `${left}d left`}</span>}
                      {p.openTasks > 0 && <span><ListTodo className="h-3 w-3" aria-hidden />{p.openTasks} open</span>}
                      {p.markets.length > 0 && <span>{p.markets.slice(0, 3).map((m) => <Country key={m} code={m} short />)}{p.markets.length > 3 ? ` +${p.markets.length - 3}` : ''}</span>}
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : <EmptyState icon={FolderKanban} title={total ? 'No project matches this filter' : 'No projects yet'} text={total ? 'Try another filter or clear the search.' : 'Projects created for this client appear here with their progress and field dates.'} />}
        </section>

        <div className="cz-grid g-73">
          {/* Payments */}
          <section id="payments" className="dz-panel scroll-mt-24">
            <Heading kicker="Payment history" icon={Wallet} title="Invoices and payments" actions={mainCurrency && <span className="text-xs text-muted">Monthly invoiced · {mainCurrency}</span>} />
            {invoices.length ? (
              <>
                <MonthBars currency={mainCurrency!} label={`Invoiced per month in ${mainCurrency}, last 12 months`} rows={invoices.filter((i) => i.currency === mainCurrency && i.status !== 'VOID').map((i) => ({ at: i.issuedAt ?? i.createdAt, amount: i.total }))} />
                <div className="cz-pay mt-4">
                  {invoices.slice(0, 8).map((i) => (
                    <Link key={i.id} href={`/invoices?projectId=${i.projectId}`}>
                      <span className="cp-ic"><ReceiptText className="h-4 w-4" aria-hidden /></span>
                      <span className="min-w-0"><b translate="no">{i.number}</b><small>{i.project ? <span translate="no">{i.project} · </span> : null}{i.paidAt ? `Paid ${day(i.paidAt)}` : i.issuedAt ? `Issued ${day(i.issuedAt)}${i.dueAt ? ` · due ${day(i.dueAt)}` : ''}` : `Created ${day(i.createdAt)}`}</small></span>
                      <span className="cp-amt">{money(i.currency, i.total)}<br /><MoneyChip status={overdueInv(i) ? 'OVERDUE' : i.status} /></span>
                    </Link>
                  ))}
                </div>
              </>
            ) : <EmptyState icon={Wallet} title="No payment history yet" text="When invoices are issued and paid, the monthly chart and the list fill in." />}
          </section>

          {/* Follow-ups and conversations */}
          <section className="dz-panel">
            <Heading kicker="Follow-ups" icon={ListTodo} title="What is due next" actions={<Link href="/tasks" className="dz-link">Tasks</Link>} />
            {d.followUps?.length ? (
              <ul className="cz-thread">
                {d.followUps.map((t) => {
                  const late = t.dueAt && new Date(t.dueAt).getTime() < now;
                  return <li key={t.id}><b>{t.title}</b><small className={late ? 'text-bad' : ''}>{t.dueAt ? `${late ? 'Was due' : 'Due'} ${day(t.dueAt)}` : 'No due date'} · {t.assignee?.name ?? 'Unassigned'}{t.project ? <> · <Link href={`/projects/${t.projectId}`} className="hover:underline" translate="no">{t.project}</Link></> : null}</small></li>;
                })}
              </ul>
            ) : <EmptyState icon={Clock3} title="No open follow-ups" text="Open tasks on this client's projects show here by due date." />}
            <div className="mt-5"><StoryTickets tickets={d.tickets} pending={d.totals.pending} icon={MessagesSquare} /></div>
          </section>
        </div>

        <div className="cz-grid g-55">
          {/* Relationship timeline */}
          <section className="dz-panel">
            <Heading kicker="Relationship timeline" icon={CalendarDays} title="What happened, month by month" />
            {months.length ? (
              <ul className="cz-thread">
                {months.map((m) => [
                  <li key={m.label} className="month">{m.label}</li>,
                  ...m.items.map((x, i) => <li key={`${m.label}-${i}`}><b>{x.title}</b><small>{day(x.at)}{x.project ? <> · <Link href={`/projects/${x.projectId}`} className="hover:underline" translate="no">{x.project}</Link></> : null}</small></li>),
                ])}
              </ul>
            ) : <EmptyState icon={CalendarDays} title="Nothing recorded yet" text="Status changes, reconciliations and invoices appear here as they happen." />}
          </section>

          {/* Fieldwork + funnel */}
          <section className="dz-panel">
            <Heading kicker="Fieldwork" icon={TrendingUp} title="Traffic on their projects, last 12 weeks" />
            <TrendChart weeks={d.trend} height={150} />
            <div className="mt-4"><Heading kicker="Funnel" icon={Filter} title="From click to approval" /><Funnel t={d.totals} /></div>
          </section>
        </div>

        <div className="cz-grid g-55">
          <section className="dz-panel">
            <Heading kicker="Supply partners" icon={Users} title="Vendors serving this client" />
            {d.vendors.length ? (
              <div className="cz-bubbles">
                {d.vendors.slice(0, 12).map((v) => {
                  const size = 64 + Math.round((v.completes / maxVendor) * 56);
                  return <Link key={v.id} href={`/vendors/${v.id}`} style={{ width: size, height: size }} title={`${v.name}: ${nf(v.completes)} completes on ${v.projects} project(s), quality ${v.quality ?? '–'}`}><span translate="no">{v.name}</span><small>{nf(v.completes)}</small></Link>;
                })}
              </div>
            ) : <EmptyState icon={Users} title="No vendors yet" text="Vendors appear once they are added to this client's projects." />}
            {d.vendors.length > 0 && <div className="mt-4"><Split unit="completes" parts={d.vendors.slice(0, 5).map((v, i) => ({ label: v.name, value: v.completes, color: ['#0d9488', '#f59e0b', '#0891b2', '#10b981', '#a16207'][i]! }))} /></div>}
          </section>
          <section className="dz-panel">
            <Heading kicker="People" icon={UserRound} title="Team and contacts" />
            <div className="cz-people">
              {d.managers.map((m) => <div key={m.id}><PartyAvatar name={m.name} size="sm" /><span className="min-w-0">{m.name}<small>{m.role} · {m.projects} project{m.projects === 1 ? '' : 's'}</small></span></div>)}
              {c.contacts.map((x) => (
                <div key={x.id}>
                  <PartyAvatar name={x.name} size="sm" />
                  <span className="min-w-0 flex-1">{x.name}<small>{x.email ?? x.phone ?? 'Client contact'}</small></span>
                  {x.email && <a href={`mailto:${x.email}`} aria-label={`Email ${x.name}`} title={x.email}><Mail className="h-4 w-4 text-muted" /></a>}
                  {x.phone && <a href={`tel:${x.phone}`} aria-label={`Call ${x.name}`} title={x.phone}><Phone className="h-4 w-4 text-muted" /></a>}
                </div>
              ))}
            </div>
            {!d.managers.length && !c.contacts.length && <EmptyState icon={UserRound} title="No people yet" text="Add contacts on the client and a manager on each project." />}
            <div className="mt-5"><StoryFiles files={d.files} icon={FileText} /></div>
          </section>
        </div>

        <div className="cz-grid g-55">
          <StoryQuality title="Quality" quality={d.quality} totals={d.totals} />
          <section className="dz-panel">
            <Heading kicker="Protection" icon={ShieldCheck} title={`Security score ${d.security.score ?? '–'}`} actions={<span className="text-xs text-muted">{pct(d.security.score === null ? null : d.security.score / 100)} of protections on</span>} />
            <SecurityChecks security={d.security} />
          </section>
        </div>
        <p className="text-center text-[11px] text-muted"><LifeBuoy className="mr-1 inline h-3 w-3" aria-hidden />All figures come from this client&apos;s records. Test traffic is left out.</p>
      </div>
    </StoryLook>
  );
}
