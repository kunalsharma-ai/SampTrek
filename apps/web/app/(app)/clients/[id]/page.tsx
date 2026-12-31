'use client';
import { HeroFx, StoryLook } from '@/components/story/look';
import { Funnel, Gauge as GaugeChart, HeatStrip, ProjectTable, ShareDonut, StatusStrip, Views } from '@/components/story/story-charts';
import { Filter, Gauge, PieChart } from 'lucide-react';
import {
  AlertTriangle, BadgeCheck, Building2, CalendarDays, CheckCircle2, ClipboardCheck, FileText, FolderKanban, Globe2, Hourglass, LifeBuoy, Mail, Pencil, Phone,
  PlayCircle, ReceiptText, ShieldCheck, TrendingUp, UserRound, Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { StoryProjects, StoryQuality, StoryVendors, StoryTickets, StoryFiles, MoneyList } from '@/components/story/story-parts';
import {
  dateText, fmt, OutcomeBar, PartyAvatar, ScoreRing, SecurityChecks, Stat, StatusDonut, StoryCard, Timeline, TrendChart,
  type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week,
} from '@/components/story/story-ui';
import { get } from '@/lib/api';
import { canEdit, useMe } from '@/components/me';

export interface ClientStory {
  client: { id: string; name: string; code: string; status: string; website: string | null; billingAddress: string | null; taxId: string | null; createdAt: string; createdFrom: string | null; logoUrl: string | null; contacts: { id: string; name: string; email: string | null; phone: string | null }[] };
  counts: Record<string, number>;
  projects: ProjectRow[];
  managers: { id: string; name: string; projects: number; role: string }[];
  vendors: { id: string; name: string; code: string; status: string; logoUrl: string | null; projects: number; completes: number; clicks: number; quality: number | null }[];
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  tickets: { id: string; number: number; subject: string; status: string; kind: string; lastMessageAt: string }[];
  files: { id: string; name: string; kind: string; size: number; createdAt: string }[];
  invoices: { status: string; currency: string; count: number; total: number }[];
}

/** One client's whole story: who they are, their projects, vendors, quality, security and milestones. Every number comes from GET /story/clients/:id. */
export default function ClientDashboardPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const [d, setD] = useState<ClientStory | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => { setD(null); get<ClientStory>(`/story/clients/${id}`).then(setD).catch(setError); }, [id]);

  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the client dashboard" />;
  const c = d.client;
  const contact = c.contacts[0];
  const running = d.projects.filter((p) => ['TEST', 'LIVE', 'HOLD'].includes(p.status));
  const target = running.reduce((a, p) => a + p.target, 0), done = running.reduce((a, p) => a + p.completes, 0);
  const completed = (d.counts.CLOSED ?? 0) + (d.counts.INVOICED ?? 0);
  const pending = (d.counts.DRAFT ?? 0) + (d.counts.TEST ?? 0) + (d.counts.HOLD ?? 0);
  const overdue = d.projects.filter((p) => p.overdue).length;

  return (
    <StoryLook section="clients">
      <nav className="mb-3 text-xs text-muted"><Link href="/clients" className="hover:text-brand hover:underline">Clients</Link> / <span translate="no">{c.name}</span></nav>
      <header className="story-hero">
        <HeroFx milestones={d.milestones} />
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
          <PartyAvatar name={c.name} logoUrl={c.logoUrl} size="xl" />
          <div className="min-w-0 space-y-2">
            <span className="sh-kicker"><Building2 className="h-3.5 w-3.5" aria-hidden />Client · <span translate="no">{c.code}</span></span>
            <h1 translate="no">{c.name}</h1>
            <div className="sh-meta">
              <span className={`pill ${c.status === 'ACTIVE' ? 'ok' : 'off'}`}><i />{c.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
              {c.website && <a href={c.website} target="_blank" rel="noreferrer noopener"><Globe2 className="h-3.5 w-3.5" aria-hidden />{c.website.replace(/^https?:\/\//, '')}</a>}
              <span><CalendarDays className="h-3.5 w-3.5" aria-hidden />Client since {dateText(c.createdAt)}</span>
              {contact && <span><UserRound className="h-3.5 w-3.5" aria-hidden />{contact.name}</span>}
              {d.managers[0] && <span><Users className="h-3.5 w-3.5" aria-hidden />Managed by {d.managers.slice(0, 2).map((m) => m.name).join(', ')}</span>}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <a href="#projects" className="btn-primary"><FolderKanban className="h-4 w-4" /> Projects</a>
              {canEdit(me) && <Link href={`/clients?edit=${c.id}`} className="btn-ghost"><Pencil className="h-4 w-4" /> Edit client</Link>}
            </div>
          </div>
        </div>
        <div className="sh-rings">
          <ScoreRing value={d.quality.score} label="Quality score" icon={BadgeCheck} sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : d.quality.band} />
          <ScoreRing value={d.security.score} label="Security" icon={ShieldCheck} sub={d.security.projects ? `${d.security.scope === 'running' ? 'Running' : 'All'} projects` : 'No projects yet'} />
        </div>
      </header>

      <div className="story-stats">
        <Stat icon={FolderKanban} label="Projects" value={fmt(d.projects.length)} note={`${d.counts.LIVE ?? 0} live now`} />
        <Stat icon={PlayCircle} label="Active" value={fmt((d.counts.LIVE ?? 0))} tone="ok" note="Live projects" />
        <Stat icon={CheckCircle2} label="Completed" value={fmt(completed)} tone="info" note="Closed or invoiced" />
        <Stat icon={Hourglass} label="Pending" value={fmt(pending)} tone="warn" note="Draft, test or on hold" />
        <Stat icon={Users} label="Vendors" value={fmt(d.vendors.length)} note="Sent traffic to these projects" />
        <Stat icon={TrendingUp} label="Overall progress" value={target ? `${Math.round((100 * done) / target)}%` : '–'} note={target ? `${fmt(done)} of ${fmt(target)} completes` : 'No running project'} bar={target ? done / target : null} tone="ok" />
      </div>

      <StoryCard className="mt-4" title="Their projects by status" icon={FolderKanban} hint="How many of this client's projects are live, in test, on hold, in draft, closed or invoiced."><StatusStrip counts={d.counts} /></StoryCard>

      <div className="story-grid g-21">
        <StoryCard title="Fieldwork, last 12 weeks" icon={TrendingUp}><TrendChart weeks={d.trend} /><div className="mt-4"><HeatStrip weeks={d.trend} /></div></StoryCard>
        <StoryCard title="Projects by status" icon={FolderKanban}><StatusDonut counts={d.counts} /></StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryCard title="Respondent funnel" icon={Filter} hint="From the first click to the client's approval."><Funnel t={d.totals} /></StoryCard>
        <StoryCard title="Completes by vendor" icon={PieChart}><ShareDonut unit="completes" empty="No vendor has delivered completes yet." items={d.vendors.map((v) => ({ label: v.name, value: v.completes, href: `/vendors/${v.id}` }))} /></StoryCard>
        <StoryCard title="Conversion and approval" icon={Gauge}><div className="grid grid-cols-2 gap-2"><GaugeChart value={d.quality.conversion} label="Conversion (IR)" sub={`${fmt(d.totals.completes)} completes`} /><GaugeChart value={d.quality.acceptance} label="Client approval" sub={d.quality.acceptance === null ? 'After 10 decided' : `${fmt(d.totals.approved)} approved`} /></div></StoryCard>
      </div>

      <StoryCard id="projects" className="mt-4 scroll-mt-24" title="Project performance" icon={ClipboardCheck} hint={overdue ? <span className="inline-flex items-center gap-1 text-warn"><AlertTriangle className="h-3.5 w-3.5" />{overdue} running project{overdue === 1 ? ' is' : 's are'} past the field end date and short of target</span> : 'Progress is completes against target; quality and security are scored per project.'}>
        <Views cards={<StoryProjects rows={d.projects} />} table={<ProjectTable rows={d.projects} />} />
      </StoryCard>

      <div className="story-grid g-2">
        <StoryQuality title="Quality" quality={d.quality} totals={d.totals} />
        <StoryCard title="Security protections" icon={ShieldCheck} hint={d.security.projects ? `How many of the ${d.security.projects} ${d.security.scope === 'running' ? 'running' : ''} projects have each protection on.` : undefined}>
          <SecurityChecks security={d.security} />
        </StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryVendors vendors={d.vendors} />
        <StoryCard title="People" icon={Users}>
          <div className="story-list">
            {d.managers.map((m) => (
              <div key={m.id}><PartyAvatar name={m.name} size="sm" /><span className="sl-main"><b>{m.name}</b><small>{m.role} · {m.projects} project{m.projects === 1 ? '' : 's'}</small></span></div>
            ))}
            {c.contacts.map((x) => (
              <div key={x.id}>
                <PartyAvatar name={x.name} size="sm" />
                <span className="sl-main"><b>{x.name}</b><small>Client contact</small></span>
                <span className="flex gap-1">
                  {x.email && <a className="btn-ghost px-2 py-1" href={`mailto:${x.email}`} title={x.email} aria-label={`Email ${x.name}`}><Mail className="h-3.5 w-3.5" /></a>}
                  {x.phone && <a className="btn-ghost px-2 py-1" href={`tel:${x.phone}`} title={x.phone} aria-label={`Call ${x.name}`}><Phone className="h-3.5 w-3.5" /></a>}
                </span>
              </div>
            ))}
            {!d.managers.length && !c.contacts.length && <p className="text-sm text-muted">No contacts or project managers yet.</p>}
          </div>
        </StoryCard>
        <StoryCard title="Milestones" icon={CalendarDays}><Timeline items={d.milestones} /></StoryCard>
      </div>

      <div className="story-grid g-3">
        <StoryTickets tickets={d.tickets} pending={d.totals.pending} icon={LifeBuoy} />
        <StoryCard title="Invoices" icon={ReceiptText}><MoneyList rows={d.invoices} empty="No invoices yet." /></StoryCard>
        <StoryFiles files={d.files} icon={FileText} />
      </div>

      <StoryCard className="mt-4" title="Respondents by outcome" icon={BadgeCheck} hint="Every click on this client's projects, test traffic left out."><OutcomeBar t={d.totals} /></StoryCard>
    </StoryLook>
  );
}
