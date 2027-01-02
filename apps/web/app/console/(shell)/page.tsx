'use client';
import clsx from 'clsx';
import { AlertTriangle, ArrowRight, Building2, CheckCircle2, Clock, Headset, Mailbox, PauseCircle, Smartphone, UserPlus, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { TICKET_STATUS, type TicketStatus, useConsole } from '@/components/console/context';
import { ActivityList } from '@/components/super-admin/activity-list';
import { ErrorBox, Loading, Section } from '@/components/ui';
import { get } from '@/lib/api';
import { ago, day, daysUntil, SUB_STATUS, type ActivityItem, type SubStatus } from '@/lib/super-admin';

/** A part is null when the person has no permission for it. */
interface Overview {
  clients: {
    counts: { organizations: number; pending: number; suspended: number; users: number; mobileUsers: number; activeLast7Days: number };
    subscriptions: Partial<Record<SubStatus, number>>;
    expiring: { organization: { id: string; name: string }; plan: string; status: SubStatus; endsAt: string | null; live: boolean }[];
    plans: { id: string; name: string; organizations: number }[];
    automationRuns: { id: string; at: string; rule: string; organization: string | null; status: string }[] | null;
    recentActivity: ActivityItem[] | null;
  } | null;
  tickets: { open: number; byStatus: Partial<Record<TicketStatus, number>>; mine: number; resolved30: number } | null;
  enquiries: { new: number; last30: number } | null;
}

export default function ConsoleOverview() {
  const { me } = useConsole()!;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<Overview>('/console/overview').then(setData).catch(setError); }, []);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  const { clients, tickets, enquiries } = data;
  const c = clients?.counts;
  const hour = new Date().getHours();
  const todo = [
    !!c?.pending && { text: `${c.pending} ${c.pending === 1 ? 'registration waits' : 'registrations wait'} for approval`, href: '/console/registrations', icon: UserPlus },
    !!tickets?.byStatus.ESCALATED && { text: `${tickets.byStatus.ESCALATED} escalated ${tickets.byStatus.ESCALATED === 1 ? 'ticket' : 'tickets'}`, href: '/console/tickets?status=ESCALATED', icon: AlertTriangle },
    !!tickets?.byStatus.NEW && { text: `${tickets.byStatus.NEW} new ${tickets.byStatus.NEW === 1 ? 'ticket' : 'tickets'}`, href: '/console/tickets?status=NEW', icon: Headset },
    !!enquiries?.new && { text: `${enquiries.new} new website ${enquiries.new === 1 ? 'enquiry' : 'enquiries'}`, href: '/console/enquiries', icon: Mailbox },
  ].filter((x) => !!x);
  const kpis = [
    ...(c ? [
      { label: 'Active organisations', value: c.organizations, icon: Building2, tone: 'con-violet', href: '/console/organizations' },
      { label: 'Staff users', value: c.users, icon: Users, tone: 'con-blue' },
      { label: 'Active in the last 7 days', value: c.activeLast7Days, icon: Clock, tone: 'con-teal' },
      { label: 'Phone app users', value: c.mobileUsers, icon: Smartphone, tone: 'con-green' },
      { label: 'Paused', value: c.suspended, icon: PauseCircle, tone: 'con-amber', href: '/console/organizations?status=SUSPENDED' },
    ] : []),
    ...(tickets ? [{ label: 'Open tickets', value: tickets.open, icon: Headset, tone: 'con-pink', href: '/console/tickets' }] : []),
    ...(enquiries ? [{ label: 'Enquiries in 30 days', value: enquiries.last30, icon: Mailbox, tone: 'con-amber', href: '/console/enquiries' }] : []),
  ];
  const subs = clients ? (Object.keys(SUB_STATUS) as SubStatus[]).filter((s) => clients.subscriptions[s]) : [];
  const onPlans = clients?.plans.reduce((n, p) => n + p.organizations, 0) ?? 0;

  return (
    <div className="space-y-6">
      <section className="con-hero con-rise p-6 sm:p-8">
        <p className="text-sm text-white/85">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, {me.name.split(' ')[0]}</h1>
        <div className="mt-5 flex flex-wrap gap-2.5">
          {todo.length === 0 ? <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm"><CheckCircle2 className="h-4 w-4" aria-hidden />Nothing is waiting for you</span>
            : todo.map((t) => <Link key={t.href} href={t.href} className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-medium transition-colors hover:bg-white/25"><t.icon className="h-4 w-4" aria-hidden />{t.text}<ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>)}
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7">
        {kpis.map((k, i) => {
          const inner = <><span className={clsx('con-ic h-10 w-10', k.tone)}><k.icon className="h-5 w-5" aria-hidden /></span><div className="mt-3 text-3xl font-bold tabular-nums tracking-tight">{k.value.toLocaleString()}</div><div className="text-xs text-muted">{k.label}</div></>;
          const cls = 'con-kpi con-rise card block p-4';
          const style = { animationDelay: `${i * 40}ms` };
          return 'href' in k && k.href ? <Link key={k.label} href={k.href} className={cls} style={style}>{inner}</Link> : <div key={k.label} className={cls} style={style}>{inner}</div>;
        })}
      </div>

      <div className={clsx('grid items-start gap-6', clients?.recentActivity && 'xl:grid-cols-[1.25fr_1fr]')}>
        <div className="space-y-6">
          {clients && (
            <Section title="Ending in the next 14 days, or already ended">
              {clients.expiring.length === 0 ? <p className="text-sm text-muted">Nothing is ending soon.</p> : (
                <ul className="divide-y divide-line">
                  {clients.expiring.map((e) => {
                    const d = daysUntil(e.endsAt);
                    return (
                      <li key={e.organization.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                        {!e.live && <AlertTriangle className="h-4 w-4 shrink-0 text-bad" aria-label="Ended" />}
                        <Link href={`/console/organizations/${e.organization.id}`} className="min-w-0 flex-1 basis-40 truncate font-medium hover:underline">{e.organization.name}</Link>
                        <span className="text-xs text-muted">{e.plan}</span>
                        <span className={clsx('chip', SUB_STATUS[e.status][1])}>{SUB_STATUS[e.status][0]}</span>
                        <span className={clsx('text-xs', d != null && d < 0 ? 'text-bad' : 'text-muted')}>{d == null ? '' : d < 0 ? `Ended ${day(e.endsAt)}` : d === 0 ? 'Ends today' : `${d} ${d === 1 ? 'day' : 'days'} left`}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          )}
          {clients && (
            <Section title="Organisations by plan" actions={<Link href="/console/plans" className="text-xs text-brand hover:underline">Plans</Link>}>
              {clients.plans.length === 0 ? <p className="text-sm text-muted">No plans yet.</p> : (
                <div className="space-y-3">
                  {clients.plans.map((p) => (
                    <div key={p.id} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3 text-sm">
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="h-2.5 overflow-hidden rounded-full bg-sunken"><span className="block h-full rounded-full bg-gradient-to-r from-brand to-accent2" style={{ width: `${onPlans ? (p.organizations / onPlans) * 100 : 0}%` }} /></span>
                      <span className="text-right tabular-nums">{p.organizations}</span>
                    </div>
                  ))}
                  {subs.length > 0 && <div className="flex flex-wrap gap-2 pt-1">{subs.map((s) => <span key={s} className={clsx('chip', SUB_STATUS[s][1])}>{SUB_STATUS[s][0]}: {clients.subscriptions[s]}</span>)}</div>}
                </div>
              )}
            </Section>
          )}
          {tickets && (
            <Section title="Support tickets" actions={<Link href="/console/tickets" className="text-xs text-brand hover:underline">All tickets</Link>}>
              <div className="grid grid-cols-3 gap-3 text-center">
                {[['Open', tickets.open], ['Assigned to you', tickets.mine], ['Resolved in 30 days', tickets.resolved30]].map(([l, v]) => <div key={l} className="rounded-xl bg-sunken p-3"><div className="text-2xl font-bold tabular-nums">{v}</div><div className="text-xs text-muted">{l}</div></div>)}
              </div>
              {tickets.open > 0 && <div className="mt-3 flex flex-wrap gap-2">{(Object.keys(tickets.byStatus) as TicketStatus[]).map((s) => <Link key={s} href={`/console/tickets?status=${s}`} className={clsx('chip hover:underline', TICKET_STATUS[s][1])}>{TICKET_STATUS[s][0]}: {tickets.byStatus[s]}</Link>)}</div>}
            </Section>
          )}
        </div>
        <div className="space-y-6">
          {clients?.recentActivity && <Section title="Latest activity" actions={<Link href="/console/activity" className="text-xs text-brand hover:underline">All activity</Link>}><ActivityList items={clients.recentActivity} /></Section>}
          {clients?.automationRuns && clients.automationRuns.length > 0 && (
            <Section title="Latest automation runs" actions={<Link href="/console/automation" className="text-xs text-brand hover:underline">Automation</Link>}>
              <ul className="divide-y divide-line text-sm">
                {clients.automationRuns.map((r) => <li key={r.id} className="flex items-center gap-3 py-2"><span className={clsx('h-2 w-2 shrink-0 rounded-full', r.status === 'ok' ? 'bg-ok' : 'bg-bad')} aria-label={r.status} /><span className="min-w-0 flex-1 truncate">{r.rule}{r.organization && <span className="text-muted"> · {r.organization}</span>}</span><span className="text-xs text-muted">{ago(r.at)}</span></li>)}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
