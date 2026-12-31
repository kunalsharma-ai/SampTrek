'use client';
import { HeroFx, StoryLook } from '@/components/story/look';
import { Funnel, Gauge as GaugeChart, HeatStrip, ProjectTable, ShareDonut, StatusStrip, Views } from '@/components/story/story-charts';
import { Filter, Gauge, PieChart } from 'lucide-react';
import {
  BadgeCheck, Building2, CalendarDays, CheckCircle2, ClipboardCheck, FileText, FolderKanban, Globe2, LifeBuoy, Link2, Mail, MapPin, PauseCircle, Phone,
  PlayCircle, Settings2, ShieldCheck, TrendingUp, UserRound, Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { get } from '@/lib/api';
import { MoneyList, StoryFiles, StoryProjects, StoryQuality, StoryTickets } from './story-parts';
import {
  dateText, fmt, OutcomeBar, PartyAvatar, ScoreRing, SecurityChecks, Stat, StatusDonut, StoryCard, Timeline, TrendChart,
  type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week,
} from './story-ui';

interface VendorStoryData {
  vendor: { id: string; name: string; code: string; status: string; website: string | null; contactName: string | null; contactEmail: string | null; contactPhone: string | null; payoutSharePercent: number | null; autoAssign: boolean; createdAt: string; logoUrl: string | null; markets: string[]; securityOverrides: number };
  counts: Record<string, number>;
  assignments: { active: number; paused: number; closed: number };
  projects: (ProjectRow & { client: { id: string; name: string; logoUrl: string | null } | null; links: number; activeLinks: number })[];
  clients: { id: string; name: string; code: string; logoUrl: string | null; projects: number }[];
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  tickets: { id: string; number: number; subject: string; status: string; kind: string; lastMessageAt: string }[];
  files: { id: string; name: string; kind: string; size: number; createdAt: string }[];
  bills: { status: string; currency: string; count: number; total: number }[];
}

/** One vendor's story: who they are, which clients and projects they serve, how clean and accepted their traffic is. Data from GET /story/vendors/:id. */
export function VendorStory({ id, canEdit, onSettings }: { id: string; canEdit: boolean; onSettings: () => void }) {
  const [d, setD] = useState<VendorStoryData | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { setD(null); get<VendorStoryData>(`/story/vendors/${id}`).then(setD).catch(setError); }, [id]);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the vendor dashboard" />;
  const v = d.vendor;
  const target = d.projects.filter((p) => ['TEST', 'LIVE', 'HOLD'].includes(p.status)).reduce((a, p) => a + p.target, 0);
  const done = d.projects.filter((p) => ['TEST', 'LIVE', 'HOLD'].includes(p.status)).reduce((a, p) => a + p.completes, 0);

  return (
    <StoryLook section="vendors">
      <header className="story-hero">
        <HeroFx milestones={d.milestones} />
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <PartyAvatar name={v.name} logoUrl={v.logoUrl} size="xl" />
          <div className="min-w-0 space-y-2">
            <span className="sh-kicker"><Building2 className="h-3.5 w-3.5" aria-hidden />Vendor · <span translate="no">{v.code}</span></span>
            <h1 translate="no">{v.name}</h1>
            <div className="sh-meta">
              <span className={`pill ${v.status === 'ACTIVE' ? 'ok' : 'off'}`}><i />{v.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
              {v.website && <a href={v.website} target="_blank" rel="noreferrer noopener"><Globe2 className="h-3.5 w-3.5" aria-hidden />{v.website.replace(/^https?:\/\//, '')}</a>}
              <span><CalendarDays className="h-3.5 w-3.5" aria-hidden />Partner since {dateText(v.createdAt)}</span>
              {v.contactName && <span><UserRound className="h-3.5 w-3.5" aria-hidden />{v.contactName}</span>}
              {v.markets.length > 0 && <span><MapPin className="h-3.5 w-3.5" aria-hidden />{v.markets.length} market{v.markets.length === 1 ? '' : 's'} covered</span>}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href="#projects" className="btn-primary"><FolderKanban className="h-4 w-4" /> Projects</a>
              {canEdit && <button type="button" className="btn-ghost" onClick={onSettings}><Settings2 className="h-4 w-4" /> Scorecard and settings</button>}
              {v.contactEmail && <a className="btn-ghost" href={`mailto:${v.contactEmail}`}><Mail className="h-4 w-4" /> Email</a>}
              {v.contactPhone && <a className="btn-ghost" href={`tel:${v.contactPhone}`}><Phone className="h-4 w-4" /> Call</a>}
            </div>
          </div>
        </div>
        <div className="sh-rings">
          <ScoreRing value={d.quality.score} label="Quality score" icon={BadgeCheck} sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : d.quality.band} />
          <ScoreRing value={d.security.score} label="Security" icon={ShieldCheck} sub={v.securityOverrides ? `${v.securityOverrides} vendor override${v.securityOverrides === 1 ? '' : 's'}` : 'On their projects'} />
        </div>
      </header>

      <div className="story-stats">
        <Stat icon={FolderKanban} label="Projects" value={fmt(d.projects.length)} note={`${d.counts.LIVE ?? 0} live now`} />
        <Stat icon={PlayCircle} label="Active links" value={fmt(d.assignments.active)} tone="ok" note="Sending traffic" />
        <Stat icon={PauseCircle} label="Paused links" value={fmt(d.assignments.paused)} tone="warn" />
        <Stat icon={CheckCircle2} label="Closed links" value={fmt(d.assignments.closed)} tone="info" note="Finished assignments" />
        <Stat icon={Building2} label="Clients" value={fmt(d.clients.length)} note="Served through projects" />
        <Stat icon={TrendingUp} label="Delivery on running" value={target ? `${Math.round((100 * done) / target)}%` : '–'} note={target ? `${fmt(done)} of ${fmt(target)} completes` : 'No running project'} bar={target ? done / target : null} tone="ok" />
      </div>

      <StoryCard className="mt-4" title="Their projects by status" icon={FolderKanban} hint="Projects this vendor is on: live, in test, on hold, in draft, closed or invoiced."><StatusStrip counts={d.counts} /></StoryCard>

      <div className="story-grid g-21">
        <StoryCard title="Traffic, last 12 weeks" icon={TrendingUp}><TrendChart weeks={d.trend} /><div className="mt-4"><HeatStrip weeks={d.trend} /></div></StoryCard>
        <StoryCard title="Projects by status" icon={FolderKanban}><StatusDonut counts={d.counts} /></StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Respondent funnel" icon={Filter} hint="This vendor's respondents, from click to client approval."><Funnel t={d.totals} /></StoryCard>
        <StoryCard title="Projects by client" icon={PieChart}><ShareDonut unit="projects" empty="No client projects yet." items={d.clients.map((c) => ({ label: c.name, value: c.projects, href: `/clients/${c.id}` }))} /></StoryCard>
        <StoryCard title="Conversion and approval" icon={Gauge}><div className="grid grid-cols-2 gap-2"><GaugeChart value={d.quality.conversion} label="Conversion (IR)" sub={`${fmt(d.totals.completes)} completes`} /><GaugeChart value={d.quality.acceptance} label="Client approval" sub={d.quality.acceptance === null ? 'After 10 decided' : `${fmt(d.totals.approved)} approved`} /></div></StoryCard>
      </div>

      <StoryCard id="projects" className="mt-4 scroll-mt-24" title="Current responsibilities" icon={ClipboardCheck} hint="Progress is this vendor's completes against their own targets on each project.">
        <Views cards={<StoryProjects rows={d.projects} extra={(p) => { const r = p as VendorStoryData['projects'][number]; return <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" aria-hidden />{r.activeLinks}/{r.links} link{r.links === 1 ? '' : 's'} active</span>; }}  />} table={<ProjectTable rows={d.projects} />} />
      </StoryCard>

      <div className="story-grid g-2">
        <StoryQuality title="Quality assessment" quality={d.quality} totals={d.totals} />
        <StoryCard title="Security on their projects" icon={ShieldCheck} hint={d.security.projects ? `How many of the ${d.security.projects} ${d.security.scope === 'running' ? 'running ' : ''}projects they work on have each protection on.` : undefined}>
          <SecurityChecks security={d.security} />
        </StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Clients served" icon={Building2}>
          {d.clients.length ? (
            <div className="story-list">
              {d.clients.map((c) => (
                <Link key={c.id} href={`/clients/${c.id}`}><PartyAvatar name={c.name} logoUrl={c.logoUrl} size="sm" /><span className="sl-main"><b translate="no">{c.name}</b><small>{c.projects} project{c.projects === 1 ? '' : 's'}</small></span></Link>
              ))}
            </div>
          ) : <p className="text-sm text-muted">Not on any client project yet.</p>}
        </StoryCard>
        <StoryCard title="Milestones" icon={CalendarDays}><Timeline items={d.milestones} /></StoryCard>
        <StoryCard title="Payables" icon={Wallet} hint={v.payoutSharePercent !== null ? `Payout share ${v.payoutSharePercent}% of client CPI` : undefined}><MoneyList rows={d.bills} empty="No vendor bills yet." /></StoryCard>
      </div>

      <div className="story-grid g-2">
        <StoryTickets tickets={d.tickets} pending={0} icon={LifeBuoy} />
        <StoryFiles files={d.files} icon={FileText} />
      </div>

      <StoryCard className="mt-4" title="Respondents by outcome" icon={BadgeCheck} hint="Every click this vendor sent, test traffic left out."><OutcomeBar t={d.totals} /></StoryCard>
    </StoryLook>
  );
}
