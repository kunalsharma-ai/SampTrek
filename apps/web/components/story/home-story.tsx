'use client';
import { BadgeCheck, Building2, CalendarClock, CalendarDays, FolderKanban, ShieldCheck, TrendingUp, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { get } from '@/lib/api';
import { HeroFx, StoryLook } from './look';
import { Funnel, Gauge as GaugeChart, HeatStrip, ProjectTable, ShareDonut, StatusStrip, Views } from './story-charts';
import { Filter, PieChart } from 'lucide-react';
import { ScoreBadge, StoryProjects } from './story-parts';
import { dateText, fmt, PartyAvatar, ScoreRing, StatusDonut, StoryCard, Timeline, TrendChart, type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week } from './story-ui';

interface HomeStoryData {
  counts: Record<string, number> & { total: number; clients: number; activeClients: number; vendors: number; activeVendors: number };
  totals: Totals; quality: Quality; security: Security; trend: Week[]; approvals: number;
  projects: ProjectRow[]; deadlines: ProjectRow[]; milestones: Milestone[];
  clients: { id: string; name: string; logoUrl: string | null; projects: number; live: number; completes: number; quality: number | null }[];
  vendors: { id: string; name: string; logoUrl: string | null; clicks: number; completes: number; quality: number | null; conversion: number | null }[];
}

/**
 * The executive part of the home dashboard: business-wide quality and security, 12-week fieldwork, projects by
 * status, projects in field, deadlines, best clients and vendors, milestones. Data from GET /story/home.
 */
export function HomeStory() {
  const [d, setD] = useState<HomeStoryData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { get<HomeStoryData>('/story/home').then(setD).catch(() => setFailed(true)); }, []);
  if (failed) return null;
  if (!d) return <div className="story-grid g-3"><div className="skeleton h-64" /><div className="skeleton h-64" /><div className="skeleton h-64" /></div>;
  const now = Date.now();
  return (
    <StoryLook section="dashboard" className="mt-2">
      <StoryCard title="All projects by status" icon={FolderKanban} hint="Click a tile to open those projects."><StatusStrip counts={d.counts} href={(s) => `/projects?status=${s}`} /></StoryCard>
      <div className="story-grid g-12">
        <StoryCard className="fx-host" title="Quality and security" icon={ShieldCheck} hint="Across all projects; security counts the projects running now.">
          <HeroFx milestones={d.milestones} />
          <div className="flex flex-wrap items-start justify-around gap-4">
            <ScoreRing value={d.quality.score} label="Quality score" icon={BadgeCheck} tone="auto" size={124} sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : `${d.quality.band} · ${fmt(d.totals.clicks)} clicks`} />
            <ScoreRing value={d.security.score} label="Security" icon={ShieldCheck} tone="auto" size={124} sub={d.security.projects ? `${d.security.projects} project${d.security.projects === 1 ? '' : 's'}` : 'No projects yet'} />
          </div>
          {d.approvals > 0 && <p className="mt-3 rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">{fmt(d.approvals)} complete{d.approvals === 1 ? '' : 's'} waiting for client approval.</p>}
        </StoryCard>
        <StoryCard title="Fieldwork, last 12 weeks" icon={TrendingUp}><TrendChart weeks={d.trend} /></StoryCard>
      </div>

      <div className="story-grid g-21">
        <StoryCard title="Projects in field" icon={FolderKanban} actions={<Link href="/projects?status=LIVE" className="text-xs font-medium text-brand hover:underline">All live projects</Link>} hint="Test, live and on-hold projects with the most progress first.">
          <Views cards={<StoryProjects rows={d.projects} />} table={<ProjectTable rows={d.projects} />} />
        </StoryCard>
        <div className="grid gap-4">
          <StoryCard title="Projects by status" icon={FolderKanban}><StatusDonut counts={d.counts} href={(s) => `/projects?status=${s}`} /></StoryCard>
          <StoryCard title="Upcoming deadlines" icon={CalendarClock}>
            {d.deadlines.length ? (
              <div className="story-list">
                {d.deadlines.map((p) => {
                  const days = Math.ceil((new Date(p.fieldEndAt!).getTime() - now) / 86_400_000);
                  return (
                    <Link key={p.id} href={`/projects/${p.id}`}>
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl text-xs font-bold ${days < 0 ? 'bg-bad/15 text-bad' : days <= 2 ? 'bg-warn/15 text-warn' : 'bg-brand/10 text-brand'}`}>{days < 0 ? `${-days}d` : `${days}d`}</span>
                      <span className="sl-main"><b translate="no">{p.code} · {p.name}</b><small>{days < 0 ? 'Ended' : 'Ends'} {dateText(p.fieldEndAt)} · {p.progress === null ? '–' : `${Math.round(p.progress * 100)}%`} done</small></span>
                    </Link>
                  );
                })}
              </div>
            ) : <p className="text-sm text-muted">No running project has a field end date coming up.</p>}
          </StoryCard>
        </div>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Respondent funnel" icon={Filter} hint="Every live click across all projects."><Funnel t={d.totals} /></StoryCard>
        <StoryCard title="Completes by client" icon={PieChart}><ShareDonut unit="completes" empty="No completes yet." items={d.clients.map((c) => ({ label: c.name, value: c.completes, href: `/clients/${c.id}` }))} /></StoryCard>
        <StoryCard title="Completes by vendor" icon={PieChart}><ShareDonut unit="completes" empty="No completes yet." items={d.vendors.map((v) => ({ label: v.name, value: v.completes, href: `/vendors/${v.id}` }))} /></StoryCard>
      </div>
      <div className="story-grid g-21">
        <StoryCard title="Weekly activity" icon={CalendarDays}><HeatStrip weeks={d.trend} /></StoryCard>
        <StoryCard title="Conversion (IR)" icon={TrendingUp}><GaugeChart value={d.quality.conversion} label="Completes of those who reached the survey" sub={`${fmt(d.totals.completes)} completes`} /></StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Client performance" icon={Building2} actions={<Link href="/clients" className="text-xs font-medium text-brand hover:underline">Clients</Link>}>
          {d.clients.length ? (
            <div className="story-list">
              {d.clients.map((c) => (
                <Link key={c.id} href={`/clients/${c.id}`}>
                  <PartyAvatar name={c.name} logoUrl={c.logoUrl} size="sm" />
                  <span className="sl-main"><b translate="no">{c.name}</b><small>{c.projects} project{c.projects === 1 ? '' : 's'} · {c.live} live</small></span>
                  <span className="sl-end"><b>{fmt(c.completes)}</b><ScoreBadge value={c.quality} title="Quality score" /></span>
                </Link>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No client has a project yet.</p>}
        </StoryCard>
        <StoryCard title="Vendor performance" icon={Users} actions={<Link href="/vendors" className="text-xs font-medium text-brand hover:underline">Vendors</Link>}>
          {d.vendors.length ? (
            <div className="story-list">
              {d.vendors.map((v) => (
                <Link key={v.id} href={`/vendors/${v.id}`}>
                  <PartyAvatar name={v.name} logoUrl={v.logoUrl} size="sm" />
                  <span className="sl-main"><b translate="no">{v.name}</b><small>{fmt(v.clicks)} clicks · IR {v.conversion === null ? '–' : `${Math.round(v.conversion * 100)}%`}</small></span>
                  <span className="sl-end"><b>{fmt(v.completes)}</b><ScoreBadge value={v.quality} title="Quality score" /></span>
                </Link>
              ))}
            </div>
          ) : <p className="text-sm text-muted">No vendor has sent traffic yet.</p>}
        </StoryCard>
        <StoryCard title="Milestones" icon={CalendarDays}><Timeline items={d.milestones} /></StoryCard>
      </div>
    </StoryLook>
  );
}
