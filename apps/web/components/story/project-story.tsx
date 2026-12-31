'use client';
import {
  AlertTriangle, BadgeCheck, CalendarClock, CalendarDays, CheckCircle2, Coins, Filter, Flag, Gauge, ListTodo, MapPin, Rocket, ShieldCheck, Sparkles, Target, TrendingUp, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { get } from '@/lib/api';
import { countryName, flag } from '@/lib/countries';
import { Bullet, day, EmptyState, Heading, MiniRing, money, nf, pct, shortDay, useSeen } from '@/components/dash/kit';
import { HeroFx, StoryLook } from './look';
import { Funnel } from './story-charts';
import { ScoreBadge, StoryQuality } from './story-parts';
import { OutcomeBar, PartyAvatar, SecurityChecks, Timeline, TrendChart, type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week } from './story-ui';

interface TaskRow { id: string; title: string; status: string; priority: string; dueAt: string | null; createdAt?: string; completedAt?: string | null; assignee: { id: string; name: string } | null }
interface ProjectStoryData {
  project: ProjectRow & { client: { id: string; name: string; code: string; website: string | null; logoUrl: string | null } | null };
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  markets: { countryCode: string; status: string; target: number; completes: number; progress: number | null; loi?: number; ir?: number }[];
  vendors: { id: string; name: string; code: string; logoUrl: string | null; markets: string[]; target: number; completes: number; clicks: number; quality: number | null; conversion: number | null; active: number }[];
  tasks: { open: number; done: number; overdue: number; upcoming: TaskRow[]; all?: TaskRow[] };
  team: { manager: { id: string; name: string }; sales: { id: string; name: string } | null; members: { id: string; name: string; role: string }[] };
  approvals: number;
  money?: { currency: string; budget: number; revenue: number; cost: number; profit: number }[];
}

const STAGES = [
  { key: 'DRAFT', label: 'Set up', icon: Sparkles },
  { key: 'TEST', label: 'Test', icon: Gauge },
  { key: 'LIVE', label: 'In field', icon: Rocket },
  { key: 'CLOSED', label: 'Closed', icon: Flag },
  { key: 'INVOICED', label: 'Invoiced', icon: CheckCircle2 },
];
const t = (v: string) => new Date(v).getTime();

/** The flight path: field window on a date axis with today, progress and the real milestones as markers. */
function FlightAxis({ p, milestones }: { p: ProjectStoryData['project']; milestones: Milestone[] }) {
  const ref = useSeen<HTMLDivElement>();
  const points = [t(p.createdAt), Date.now(), ...(p.fieldStartAt ? [t(p.fieldStartAt)] : []), ...(p.fieldEndAt ? [t(p.fieldEndAt)] : []), ...milestones.map((m) => t(m.at))];
  const lo = Math.min(...points), hi = Math.max(...points);
  const span = Math.max(1, hi - lo);
  const x = (v: number) => `${((v - lo) / span) * 100}%`;
  const ws = p.fieldStartAt ? t(p.fieldStartAt) : null, we = p.fieldEndAt ? t(p.fieldEndAt) : null;
  return (
    <div ref={ref} className="pz-axis" role="img" aria-label={`Created ${day(p.createdAt)}, field ${day(p.fieldStartAt)} to ${day(p.fieldEndAt)}, ${pct(p.progress)} of the target reached`}>
      <div className="pa-line">
        {ws !== null && we !== null && <span className="pa-win" style={{ left: x(ws), width: `${((we - ws) / span) * 100}%` }}><i className="pa-done" style={{ ['--w' as string]: `${Math.round((p.progress ?? 0) * 100)}%` }} /></span>}
        {milestones.slice(0, 16).map((m, i) => <span key={i} className="pa-mark" data-kind={m.kind} style={{ left: x(t(m.at)) }} title={`${m.title} · ${day(m.at)}`} />)}
        <span className="pa-today" style={{ left: x(Date.now()) }}><span>Today</span></span>
      </div>
      <div className="pa-ends"><span>{shortDay(lo)}</span>{ws !== null && we !== null ? <span>Field {shortDay(ws)} → {shortDay(we)}</span> : <span>No field dates set</span>}<span>{shortDay(hi)}</span></div>
    </div>
  );
}

/** Markets as columns that fill to the share of the target reached. */
function MarketColumns({ markets }: { markets: ProjectStoryData['markets'] }) {
  const ref = useSeen<HTMLDivElement>();
  return (
    <div ref={ref} className="pz-eq">
      {markets.map((m, i) => (
        <div key={`${m.countryCode}${i}`} title={`${countryName(m.countryCode)}: ${nf(m.completes)} of ${nf(m.target)}${m.loi ? ` · LOI ${m.loi} min` : ''}${m.ir ? ` · IR ${m.ir}%` : ''}`}>
          <b>{pct(m.progress)}</b>
          <span className="pe-col"><i className={m.progress !== null && m.progress >= 1 ? 'full' : ''} style={{ ['--h' as string]: `${Math.round((m.progress ?? 0) * 100)}%`, ['--i' as string]: i }} /></span>
          <small><span aria-hidden>{flag(m.countryCode)} </span>{m.countryCode} · {nf(m.completes)}/{nf(m.target)}</small>
        </div>
      ))}
    </div>
  );
}

/** Tasks as bars from when they were created to when they are due (or done). */
function TaskGantt({ tasks }: { tasks: TaskRow[] }) {
  const rows = tasks.filter((x) => x.createdAt);
  if (!rows.length) return <EmptyState icon={ListTodo} title="No tasks yet" text="Tasks on this project draw here from creation to due date." />;
  const now = Date.now();
  const lo = Math.min(...rows.map((x) => t(x.createdAt!)));
  const hi = Math.max(now, ...rows.map((x) => (x.dueAt ? t(x.dueAt) : t(x.createdAt!))));
  const span = Math.max(1, hi - lo);
  return (
    <div className="pz-gantt">
      <div className="pg-head"><span>{shortDay(lo)}</span><span>{shortDay(hi)}</span></div>
      {rows.slice(0, 12).map((x) => {
        const s = t(x.createdAt!), e = x.completedAt ? t(x.completedAt) : x.dueAt ? t(x.dueAt) : now;
        const late = x.status !== 'DONE' && !!x.dueAt && t(x.dueAt) < now;
        return (
          <div key={x.id} className="pg-row" data-s={x.status} data-late={late || undefined} title={`${x.title} · ${x.assignee?.name ?? 'Unassigned'} · ${x.dueAt ? `due ${day(x.dueAt)}` : 'no due date'}`}>
            <span>{x.status === 'DONE' ? '✓ ' : ''}{x.title}</span>
            <span className="pg-track"><i style={{ left: `${((s - lo) / span) * 100}%`, width: `${(Math.max(e - s, 0) / span) * 100}%` }} /><span className="pg-today" style={{ left: `${((now - lo) / span) * 100}%` }} /></span>
          </div>
        );
      })}
    </div>
  );
}

function MoneyBars({ m }: { m: NonNullable<ProjectStoryData['money']>[number] }) {
  const ref = useSeen<HTMLDivElement>();
  const max = Math.max(1, m.budget, m.revenue);
  const rows = [
    { label: 'Budget', v: m.budget, c: 'linear-gradient(90deg, #a78bfa, #7c3aed)', note: 'client CPI × target' },
    { label: 'Earned', v: m.revenue, c: 'linear-gradient(90deg, #22d3ee, #0891b2)', note: 'from completes' },
    { label: 'Vendor cost', v: m.cost, c: 'linear-gradient(90deg, #fdba74, #f97316)', note: 'payouts' },
    { label: 'Profit', v: m.profit, c: m.profit < 0 ? 'linear-gradient(90deg, #fda4af, #e11d48)' : 'linear-gradient(90deg, #bef264, #65a30d)', note: m.revenue ? `${Math.round((100 * m.profit) / m.revenue)}% margin` : '' },
  ];
  return (
    <div ref={ref} className="pz-money">
      <div className="text-xs font-semibold text-muted">{m.currency}</div>
      {rows.map((r) => (
        <div key={r.label} className="pm-row" title={r.note}>
          <span>{r.label}</span>
          <span className="pm-bar"><i style={{ ['--w' as string]: `${(Math.abs(r.v) / max) * 100}%`, ['--c' as string]: r.c, background: r.c }} /></span>
          <b>{money(m.currency, r.v)}</b>
        </div>
      ))}
      <div className="text-[11px] text-muted">Remaining budget {money(m.currency, Math.max(0, m.budget - m.revenue))} · {m.budget ? pct(m.revenue / m.budget) : '–'} used</div>
    </div>
  );
}

/**
 * Project dashboard, design "Mission control" (docs/DASHBOARD_DESIGNS.md): timeline-led, violet, cyan and lime.
 * It opens with the flight path (stages, field window, today, milestones) and a health call, then the cockpit
 * gauges, market columns, vendor lanes, money, task Gantt and activity. Data from GET /story/projects/:id.
 */
export function ProjectStory({ projectId, onTab }: { projectId: string; onTab: (tab: string) => void }) {
  const [d, setD] = useState<ProjectStoryData | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<ProjectStoryData>(`/story/projects/${projectId}`).then(setD).catch(setError); }, [projectId]);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the project dashboard" />;
  const p = d.project;
  const stage = p.status === 'HOLD' ? 2 : STAGES.findIndex((s) => s.key === p.status);
  const running = ['TEST', 'LIVE', 'HOLD'].includes(p.status);
  const daysLeft = p.fieldEndAt ? Math.ceil((t(p.fieldEndAt) - Date.now()) / 86_400_000) : null;
  const span = p.fieldStartAt && p.fieldEndAt ? t(p.fieldEndAt) - t(p.fieldStartAt) : null;
  const elapsed = span && p.fieldStartAt ? Math.min(1, Math.max(0, (Date.now() - t(p.fieldStartAt)) / span)) : null;
  const behind = elapsed !== null && p.progress !== null && running && p.progress + 0.1 < elapsed;
  const health = !running
    ? (p.status === 'DRAFT' ? { label: 'Not started', color: '#94a3b8' } : { label: 'Finished', color: '#22d3ee' })
    : p.overdue ? { label: 'Behind: past the end date', color: '#f43f5e' }
    : behind || d.tasks.overdue > 0 || (p.quality !== null && p.quality < 65) ? { label: 'At risk', color: '#f59e0b' }
    : p.status === 'HOLD' ? { label: 'On hold', color: '#f59e0b' } : { label: 'On track', color: '#a3e635' };
  const reasons = [behind && `${Math.round((elapsed ?? 0) * 100)}% of field time used, ${pct(p.progress)} of target reached`, d.tasks.overdue > 0 && `${d.tasks.overdue} overdue task${d.tasks.overdue === 1 ? '' : 's'}`, p.quality !== null && p.quality < 65 && `quality score ${p.quality}`].filter(Boolean) as string[];
  const all = d.tasks.all ?? d.tasks.upcoming;
  const load = new Map<string, number>();
  for (const x of all) if (x.assignee && x.status !== 'DONE') load.set(x.assignee.id, (load.get(x.assignee.id) ?? 0) + 1);

  return (
    <StoryLook section="projects">
      <div className="dz dz-project">
        {/* Flight path */}
        <section className="pz-flight dz-rise">
          <HeroFx milestones={d.milestones} />
          <div className="pz-top">
            <div className="min-w-0">
              <div className="pk">Mission control · <span translate="no">{p.code}</span>{p.client ? <> · <Link href={`/clients/${p.client.id}`} className="underline-offset-2 hover:underline" translate="no">{p.client.name}</Link></> : null}</div>
              <h2 translate="no">{p.name}</h2>
              <div className="mt-1 text-xs text-indigo-200">{p.category} · PM {p.manager.name}{p.sales ? ` · Sales ${p.sales.name}` : ''} · created {day(p.createdAt)}</div>
            </div>
            <div className="grid justify-items-end gap-1">
              <span className="pz-health" style={{ ['--h' as string]: health.color }}><i />{health.label}</span>
              {reasons.length > 0 && <span className="max-w-xs text-right text-[11px] text-indigo-200">{reasons.join(' · ')}</span>}
            </div>
          </div>
          <ol className="pz-stages" aria-label="Project stage">
            {STAGES.map((s, i) => <li key={s.key} data-s={i < stage ? 'done' : i === stage ? 'now' : 'next'}><span><s.icon className="h-4 w-4" aria-hidden /></span>{s.label}{i === stage && p.status === 'HOLD' ? ' · on hold' : ''}</li>)}
          </ol>
          <FlightAxis p={p} milestones={d.milestones} />
        </section>

        {/* Cockpit gauges */}
        <section className="pz-cockpit dz-rise" style={{ ['--d' as string]: 1 }}>
          <div className="pz-gauge"><MiniRing value={p.progress} size={56} label="Completion" tone={p.progress !== null && p.progress >= 1 ? 'ok' : behind ? 'warn' : 'a'} /><span><span className="lab">Completion</span><b>{nf(p.completes)}<small className="inline"> / {nf(p.target)}</small></b><small>completes</small></span></div>
          <div className="pz-gauge"><MiniRing value={elapsed} size={56} label="Field time used" tone="b" /><span><span className="lab">{daysLeft !== null && daysLeft < 0 ? 'Field ended' : 'Days left'}</span><b>{daysLeft === null ? '–' : daysLeft < 0 ? `${-daysLeft}d ago` : daysLeft}</b><small>{p.fieldEndAt ? `ends ${day(p.fieldEndAt)}` : 'no end date'}</small></span></div>
          <div className="pz-gauge"><MiniRing value={d.quality.score === null ? null : d.quality.score / 100} size={56} label="Quality score" tone={d.quality.score === null ? 'a' : d.quality.score >= 85 ? 'ok' : d.quality.score >= 65 ? 'warn' : 'bad'} /><span><span className="lab">Quality</span><b>{d.quality.score ?? '–'}</b><small>{d.quality.band ?? `after ${d.quality.minClicks} clicks`}</small></span></div>
          <div className="pz-gauge"><MiniRing value={d.security.score === null ? null : d.security.score / 100} size={56} label="Security" tone="b" /><span><span className="lab">Security</span><b>{d.security.checks.filter((c) => c.on).length}/{d.security.checks.length}</b><small>protections on</small></span></div>
          <button type="button" className="pz-gauge lift text-left" onClick={() => onTab('Team')}><MiniRing value={d.tasks.open + d.tasks.done ? d.tasks.done / (d.tasks.open + d.tasks.done) : null} size={56} label="Tasks done" tone={d.tasks.overdue ? 'bad' : 'ok'} /><span><span className="lab">Tasks</span><b>{d.tasks.open} open</b><small>{d.tasks.done} done{d.tasks.overdue ? ` · ${d.tasks.overdue} late` : ''}</small></span></button>
          <div className="pz-gauge"><MiniRing value={d.totals.completes ? d.approvals / d.totals.completes : 0} size={56} label="Waiting approval" tone={d.approvals ? 'warn' : 'ok'} /><span><span className="lab">Approvals</span><b>{nf(d.approvals)}</b><small>completes to approve</small></span></div>
        </section>
        {behind && <p className="flex items-center gap-2 rounded-xl bg-warn/10 px-4 py-2.5 text-sm text-warn"><AlertTriangle className="h-4 w-4 shrink-0" />{Math.round((elapsed ?? 0) * 100)}% of the field time has passed but {pct(p.progress)} of the target is reached.</p>}

        <div className="pz-grid g-64">
          <section className="dz-panel">
            <Heading kicker="Markets" icon={MapPin} title="Progress per market" actions={<button type="button" className="dz-link" onClick={() => onTab('Overview')}>Edit markets</button>} />
            {d.markets.length ? <MarketColumns markets={d.markets} /> : <EmptyState icon={MapPin} title="No markets yet" text="Add a country market in the Overview tab." />}
          </section>
          <section className="dz-panel">
            <Heading kicker="Financials" icon={Coins} title="Budget, earned, cost and profit" />
            {d.money?.length ? <div className="grid gap-5">{d.money.map((m) => <MoneyBars key={m.currency} m={m} />)}</div> : <EmptyState icon={Coins} title="No budget yet" text="Budget comes from each market's client CPI and target." />}
          </section>
        </div>

        {/* Resources */}
        <section className="dz-panel">
          <Heading kicker="Resources" icon={Users} title="Vendor lanes" actions={<button type="button" className="dz-link" onClick={() => onTab('Vendors & links')}>Vendors &amp; links</button>} />
          {d.vendors.length ? (
            <div className="pz-lanes">
              {d.vendors.map((v) => (
                <Link key={v.id} href={`/vendors/${v.id}`} className="pz-lane lift">
                  <span className="pl-who"><PartyAvatar name={v.name} logoUrl={v.logoUrl} size="sm" /><span className="min-w-0"><b translate="no">{v.name}</b><small>{v.markets.join(' · ')} · {v.active} active link{v.active === 1 ? '' : 's'}</small></span></span>
                  <span className="pl-bar">
                    <Bullet value={v.completes} target={v.target} tone={v.target && v.completes >= v.target ? 'ok' : undefined} />
                    <span className="meta"><span>{nf(v.completes)} / {nf(v.target)} completes · {nf(v.clicks)} clicks · IR {pct(v.conversion)}</span><ScoreBadge value={v.quality} title="Quality score" /></span>
                  </span>
                </Link>
              ))}
            </div>
          ) : <EmptyState icon={Users} title="No vendors yet" text="Add vendors in Vendors & links to start fieldwork." />}
          <div className="mt-5">
            <div className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted">Team and workload</div>
            <div className="pz-team">
              {p.client && <Link href={`/clients/${p.client.id}`}><PartyAvatar name={p.client.name} logoUrl={p.client.logoUrl} size="sm" /><span><span translate="no">{p.client.name}</span><small>Client</small></span></Link>}
              <div><PartyAvatar name={d.team.manager.name} size="sm" /><span>{d.team.manager.name}<small>Project manager</small></span>{load.get(d.team.manager.id) ? <span className="load">{load.get(d.team.manager.id)}</span> : null}</div>
              {d.team.sales && <div><PartyAvatar name={d.team.sales.name} size="sm" /><span>{d.team.sales.name}<small>Sales</small></span></div>}
              {d.team.members.map((m) => <div key={m.id}><PartyAvatar name={m.name} size="sm" /><span>{m.name}<small>{m.role.toLowerCase().replace(/_/g, ' ')}</small></span>{load.get(m.id) ? <span className="load" title="Open tasks">{load.get(m.id)}</span> : null}</div>)}
            </div>
          </div>
        </section>

        <div className="pz-grid g-46">
          <section className="dz-panel">
            <Heading kicker="Activity" icon={CalendarDays} title="Milestones" />
            <Timeline items={d.milestones} showProject={false} />
          </section>
          <section className="dz-panel">
            <Heading kicker="Plan" icon={CalendarClock} title="Task timeline" actions={<Link href="/tasks" className="dz-link">Tasks</Link>} />
            <TaskGantt tasks={all} />
          </section>
        </div>

        <div className="pz-grid g-3">
          <section className="dz-panel"><Heading kicker="Fieldwork" icon={TrendingUp} title="Last 12 weeks" /><TrendChart weeks={d.trend} height={150} /></section>
          <section className="dz-panel"><Heading kicker="Funnel" icon={Filter} title="From click to approval" /><Funnel t={d.totals} /></section>
          <section className="dz-panel"><Heading kicker="Outcomes" icon={Target} title="Respondents by outcome" /><OutcomeBar t={d.totals} /></section>
        </div>

        <div className="pz-grid g-64">
          <StoryQuality title="Quality assessment" quality={d.quality} totals={d.totals} />
          <section className="dz-panel">
            <Heading kicker="Protection" icon={ShieldCheck} title="Security" actions={<button type="button" className="dz-link" onClick={() => onTab('Gate & security')}>Gate &amp; security</button>} />
            <SecurityChecks security={d.security} />
          </section>
        </div>
        <p className="text-center text-[11px] text-muted"><BadgeCheck className="mr-1 inline h-3 w-3" aria-hidden />From this project&apos;s records; test traffic is left out.</p>
      </div>
    </StoryLook>
  );
}
