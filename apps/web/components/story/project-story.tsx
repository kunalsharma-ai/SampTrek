'use client';
import clsx from 'clsx';
import {
  AlertTriangle, BadgeCheck, CalendarClock, CalendarDays, CheckCircle2, Clock3, Flag, Gauge, ListTodo, MapPin, ShieldCheck, Sparkles, Target, TrendingUp, UserRound, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { get } from '@/lib/api';
import { countryName, flag } from '@/lib/countries';
import { HeroFx, StoryLook } from './look';
import { Funnel, Gauge as GaugeChart, HeatStrip, RadialBars, ShareDonut, VendorTable, Views } from './story-charts';
import { Filter, PieChart } from 'lucide-react';
import { ScoreBadge, StoryQuality } from './story-parts';
import {
  dateText, fmt, OutcomeBar, PartyAvatar, Progress, ScoreRing, SecurityChecks, Stat, StoryCard, Timeline, TrendChart,
  type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week,
} from './story-ui';

interface ProjectStoryData {
  project: ProjectRow & { client: { id: string; name: string; code: string; website: string | null; logoUrl: string | null } | null };
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  markets: { countryCode: string; status: string; target: number; completes: number; progress: number | null }[];
  vendors: { id: string; name: string; code: string; logoUrl: string | null; markets: string[]; target: number; completes: number; clicks: number; quality: number | null; conversion: number | null; active: number }[];
  tasks: { open: number; done: number; overdue: number; upcoming: { id: string; title: string; status: string; priority: string; dueAt: string | null; assignee: { id: string; name: string } | null }[] };
  team: { manager: { id: string; name: string }; sales: { id: string; name: string } | null; members: { id: string; name: string; role: string }[] };
  approvals: number;
}

const STAGES = [
  { key: 'DRAFT', label: 'Set up', icon: Sparkles },
  { key: 'TEST', label: 'Test', icon: Gauge },
  { key: 'LIVE', label: 'In field', icon: TrendingUp },
  { key: 'CLOSED', label: 'Closed', icon: Flag },
  { key: 'INVOICED', label: 'Invoiced', icon: CheckCircle2 },
];

/**
 * The project's story from set-up to invoice: where it stands, how far it is, how clean the traffic is, how
 * well it is protected, who works on it and what happened when. Data from GET /story/projects/:id.
 */
export function ProjectStory({ projectId, onTab }: { projectId: string; onTab: (tab: string) => void }) {
  const [d, setD] = useState<ProjectStoryData | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { get<ProjectStoryData>(`/story/projects/${projectId}`).then(setD).catch(setError); }, [projectId]);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the project dashboard" />;
  const p = d.project;
  const stage = p.status === 'HOLD' ? 2 : STAGES.findIndex((s) => s.key === p.status);
  const daysLeft = p.fieldEndAt ? Math.ceil((new Date(p.fieldEndAt).getTime() - Date.now()) / 86_400_000) : null;
  const span = p.fieldStartAt && p.fieldEndAt ? new Date(p.fieldEndAt).getTime() - new Date(p.fieldStartAt).getTime() : null;
  const elapsed = span && p.fieldStartAt ? Math.min(1, Math.max(0, (Date.now() - new Date(p.fieldStartAt).getTime()) / span)) : null;
  const behind = elapsed !== null && p.progress !== null && ['LIVE', 'TEST', 'HOLD'].includes(p.status) && p.progress + 0.1 < elapsed;

  return (
    <StoryLook section="projects" className="space-y-4">
      <section className="story-card fx-host">
        <HeroFx milestones={d.milestones} />
        <ol className="stage-road" aria-label="Project stage">
          {STAGES.map((s, i) => (
            <li key={s.key} data-state={i < stage ? 'done' : i === stage ? 'now' : 'next'}>
              <span className="sr-node"><s.icon className="h-4 w-4" aria-hidden /></span>
              <span className="sr-name">{s.label}{i === stage && p.status === 'HOLD' ? ' · on hold' : ''}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="story-stats !mt-0 lg:!grid-cols-3">
          <Stat icon={Target} label="Completion" value={p.progress === null ? '–' : `${Math.round(p.progress * 100)}%`} note={`${fmt(p.completes)} of ${fmt(p.target)} completes`} bar={p.progress} tone={behind ? 'warn' : 'ok'} />
          <Stat icon={CalendarClock} label={daysLeft !== null && daysLeft < 0 ? 'Field ended' : 'Days left in field'} value={daysLeft === null ? '–' : daysLeft < 0 ? `${-daysLeft}d ago` : `${daysLeft}`} note={p.fieldEndAt ? `Ends ${dateText(p.fieldEndAt)}` : 'No end date set'} bar={elapsed} tone={behind ? 'warn' : 'info'} />
          <Stat icon={ListTodo} label="Tasks" value={`${d.tasks.open} open`} note={`${d.tasks.done} done${d.tasks.overdue ? ` · ${d.tasks.overdue} overdue` : ''}`} tone={d.tasks.overdue ? 'bad' : 'brand'} />
          <Stat icon={BadgeCheck} label="Pending approvals" value={fmt(d.approvals)} note="Completes to approve or reject" tone={d.approvals ? 'warn' : 'ok'} />
          <Stat icon={Users} label="Vendors" value={fmt(d.vendors.length)} note={`${d.vendors.reduce((a, v) => a + v.active, 0)} active links`} />
          <Stat icon={MapPin} label="Markets" value={fmt(d.markets.length)} note={d.markets.map((m) => m.countryCode).join(' · ') || 'None yet'} />
        </div>
        <div className="story-card flex flex-wrap items-center justify-center gap-6 !p-5">
          <ScoreRing value={d.quality.score} label="Quality score" icon={BadgeCheck} tone="auto" sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : d.quality.band} size={124} />
          <ScoreRing value={d.security.score} label="Security" icon={ShieldCheck} tone="auto" sub={`${d.security.checks.filter((c) => c.on).length} of ${d.security.checks.length} protections on`} size={124} />
        </div>
      </div>
      {behind && <p className="flex items-center gap-2 rounded-xl bg-warn/10 px-4 py-2.5 text-sm text-warn"><AlertTriangle className="h-4 w-4 shrink-0" />{Math.round((elapsed ?? 0) * 100)}% of the field time has passed but {Math.round((p.progress ?? 0) * 100)}% of the target is reached.</p>}

      <div className="story-grid g-21">
        <StoryCard title="Fieldwork, last 12 weeks" icon={TrendingUp}><TrendChart weeks={d.trend} /></StoryCard>
        <StoryCard title="Markets" icon={MapPin} actions={<button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => onTab('Overview')}>Edit markets</button>}>
          {d.markets.length ? (
            <div className="grid gap-3">
              {d.markets.map((m) => (
                <div key={m.countryCode} className="grid gap-1">
                  <div className="flex items-center justify-between gap-2 text-sm"><span className="truncate"><span aria-hidden>{flag(m.countryCode)} </span>{countryName(m.countryCode)}</span><span className="tabular-nums text-xs text-muted">{fmt(m.completes)} / {fmt(m.target)}</span></div>
                  <Progress value={m.progress} tone={m.progress !== null && m.progress >= 1 ? 'ok' : 'brand'} label={`${m.countryCode} progress`} />
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No markets yet.</p>}
        </StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Respondent funnel" icon={Filter} hint="From the first click to the client's approval."><Funnel t={d.totals} /></StoryCard>
        <StoryCard title="Completes by vendor" icon={PieChart}><ShareDonut unit="completes" empty="No vendor has delivered completes yet." items={d.vendors.map((v) => ({ label: v.name, value: v.completes, logoUrl: v.logoUrl, href: `/vendors/${v.id}` }))} /></StoryCard>
        <StoryCard title="Market progress" icon={Target}><RadialBars items={d.markets.map((m) => ({ label: countryName(m.countryCode), value: m.progress, note: `${fmt(m.completes)} / ${fmt(m.target)}` }))} /></StoryCard>
      </div>

      <div className="story-grid g-21">
        <StoryCard title="Weekly activity" icon={CalendarDays}><HeatStrip weeks={d.trend} /></StoryCard>
        <StoryCard title="Conversion (IR)" icon={Gauge}><GaugeChart value={d.quality.conversion} label="Completes of those who reached the survey" sub={`${fmt(d.totals.completes)} completes · ${fmt(d.totals.terminates)} screened out`} /></StoryCard>
      </div>

      <div className="story-grid g-2">
        <StoryQuality title="Quality assessment" quality={d.quality} totals={d.totals} />
        <StoryCard title="Security assessment" icon={ShieldCheck} actions={<button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => onTab('Gate & security')}>Gate &amp; security</button>}>
          <SecurityChecks security={d.security} />
        </StoryCard>
      </div>

      <StoryCard title="Vendor responsibilities" icon={Users} actions={<button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => onTab('Vendors & links')}>Vendors &amp; links</button>}>
        {d.vendors.length ? (
          <Views cards={
          <div className="story-rows">
            {d.vendors.map((v) => (
              <Link key={v.id} href={`/vendors/${v.id}`} className="story-row">
                <div className="flex min-w-0 items-center gap-3">
                  <PartyAvatar name={v.name} logoUrl={v.logoUrl} size="md" />
                  <div className="min-w-0"><div className="sr-title"><span translate="no">{v.name}</span></div><div className="sr-meta"><span>{v.markets.join(' · ')}</span><span>{fmt(v.clicks)} clicks</span><span>IR {v.conversion === null ? '–' : `${Math.round(v.conversion * 100)}%`}</span><span>{v.active} active link{v.active === 1 ? '' : 's'}</span></div></div>
                </div>
                <div className="sr-right"><ScoreBadge value={v.quality} title="Quality score" /></div>
                <div className="sr-bar"><Progress value={v.target ? Math.min(1, v.completes / v.target) : null} label={`${v.name} delivery`} /><span className="tabular-nums">{fmt(v.completes)} / {fmt(v.target)}</span></div>
              </Link>
            ))}
          </div>
          } table={<VendorTable rows={d.vendors} />} />
        ) : <p className="text-sm text-muted">No vendors on this project yet.</p>}
      </StoryCard>

      <div className="story-grid g-3">
        <StoryCard title="Team" icon={UserRound} actions={<button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => onTab('Team')}>Team</button>}>
          <div className="story-list">
            {p.client && <Link href={`/clients/${p.client.id}`}><PartyAvatar name={p.client.name} logoUrl={p.client.logoUrl} size="sm" /><span className="sl-main"><b translate="no">{p.client.name}</b><small>Client</small></span></Link>}
            <div><PartyAvatar name={d.team.manager.name} size="sm" /><span className="sl-main"><b>{d.team.manager.name}</b><small>Project manager</small></span></div>
            {d.team.sales && <div><PartyAvatar name={d.team.sales.name} size="sm" /><span className="sl-main"><b>{d.team.sales.name}</b><small>Sales</small></span></div>}
            {d.team.members.map((m) => <div key={m.id}><PartyAvatar name={m.name} size="sm" /><span className="sl-main"><b>{m.name}</b><small>Team member · {m.role.toLowerCase().replace(/_/g, ' ')}</small></span></div>)}
          </div>
        </StoryCard>
        <StoryCard title="Upcoming tasks" icon={ListTodo} actions={<Link href="/tasks" className="text-xs font-medium text-brand hover:underline">Tasks</Link>}>
          {d.tasks.upcoming.length ? (
            <div className="story-list">
              {d.tasks.upcoming.map((t) => {
                const late = t.dueAt && new Date(t.dueAt).getTime() < Date.now();
                return (
                  <div key={t.id}>
                    <Clock3 className={clsx('h-4 w-4 shrink-0', late ? 'text-bad' : 'text-muted')} aria-hidden />
                    <span className="sl-main"><b>{t.title}</b><small>{t.assignee?.name ?? 'Unassigned'} · {t.dueAt ? `due ${dateText(t.dueAt)}` : 'no due date'}{late ? ' · late' : ''}</small></span>
                  </div>
                );
              })}
            </div>
          ) : <p className="text-sm text-muted">No open tasks on this project.</p>}
        </StoryCard>
        <StoryCard title="Milestones" icon={CalendarDays}><Timeline items={d.milestones} showProject={false} /></StoryCard>
      </div>

      <StoryCard title="Respondents by outcome" icon={BadgeCheck} hint="Every live click on this project, test traffic left out."><OutcomeBar t={d.totals} /></StoryCard>
    </StoryLook>
  );
}
