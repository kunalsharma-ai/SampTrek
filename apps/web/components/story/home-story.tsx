'use client';
import { BadgeCheck, Building2, CalendarClock, CalendarDays, Filter, FolderKanban, PieChart, Rocket, ShieldCheck, TrendingUp, Truck, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { get } from '@/lib/api';
import { Bullet, day, daysFromNow, Dial, EmptyState, Heading, nf, pct, Spark } from '@/components/dash/kit';
import { StoryLook } from './look';
import { Funnel, ShareDonut, StatusStrip } from './story-charts';
import { ScoreBadge } from './story-parts';
import { PartyAvatar, Timeline, TrendChart, type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week } from './story-ui';

interface HomeStoryData {
  counts: Record<string, number> & { total: number; clients: number; activeClients: number; vendors: number; activeVendors: number };
  totals: Totals; quality: Quality; security: Security; trend: Week[]; approvals: number;
  projects: ProjectRow[]; deadlines: ProjectRow[]; milestones: Milestone[];
  clients: { id: string; name: string; logoUrl: string | null; projects: number; live: number; completes: number; quality: number | null }[];
  vendors: { id: string; name: string; logoUrl: string | null; clicks: number; completes: number; quality: number | null; conversion: number | null }[];
}

/**
 * Home dashboard, design "Command deck" (docs/DASHBOARD_DESIGNS.md): a bento board in indigo, pink and sky. Tiles of
 * different sizes: the business pulse dial, counters with sparklines, the projects race, the deadline clock,
 * status, 12-week traffic, shares, leader boards and milestones. Data from GET /story/home.
 */
export function HomeStory() {
  const [d, setD] = useState<HomeStoryData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { get<HomeStoryData>('/story/home').then(setD).catch(() => setFailed(true)); }, []);
  if (failed) return null;
  if (!d) return <div className="hz-bento mt-2"><div className="skeleton h-64" /><div className="skeleton h-64" /><div className="skeleton h-64" /><div className="skeleton h-64" /></div>;
  const running = (d.counts.LIVE ?? 0) + (d.counts.TEST ?? 0) + (d.counts.HOLD ?? 0);
  const weeks = d.trend;
  const completes12 = weeks.reduce((a, w) => a + w.completes, 0), clicks12 = weeks.reduce((a, w) => a + w.clicks, 0);
  return (
    <StoryLook section="dashboard" className="mt-2">
      <div className="dz dz-home">
        <div className="hz-bento">
          <section className="hz-pulse w2 h2 dz-rise">
            <h3>Business pulse</h3>
            <Dial value={d.quality.score} label="Quality score" size={280} sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : `${d.quality.band} · ${nf(d.totals.clicks)} clicks`} />
            <div className="hp-pair">
              <Link href="/projects?status=LIVE"><b>{d.security.score ?? '–'}</b><small><ShieldCheck className="mr-1 inline h-3 w-3" />Security score · {d.security.projects} project{d.security.projects === 1 ? '' : 's'}</small></Link>
              <Link href="/projects"><b>{nf(d.approvals)}</b><small><BadgeCheck className="mr-1 inline h-3 w-3" />Completes waiting for client approval</small></Link>
              <div><b>{pct(d.quality.conversion)}</b><small>Conversion (IR) across all projects</small></div>
              <div><b>{pct(d.quality.acceptance)}</b><small>Client acceptance{d.quality.acceptance === null ? ' · after 10 decided' : ''}</small></div>
            </div>
          </section>

          <Link href="/projects?status=LIVE" className="dz-panel hz-count lift dz-rise" style={{ ['--d' as string]: 1 }}>
            <span className="hc-lab"><Rocket className="mr-1 inline h-3 w-3" />Projects running</span>
            <span className="hc-big">{nf(running)}</span>
            <small className="text-xs text-muted">{d.counts.LIVE ?? 0} live · {d.counts.TEST ?? 0} test · {d.counts.HOLD ?? 0} on hold · {nf(d.counts.total)} total</small>
            <Spark values={weeks.map((w) => w.clicks)} label="Clicks per week" />
          </Link>
          <div className="dz-panel hz-count dz-rise" style={{ ['--d' as string]: 2 }}>
            <span className="hc-lab"><TrendingUp className="mr-1 inline h-3 w-3" />Completes · 12 weeks</span>
            <span className="hc-big">{nf(completes12)}</span>
            <small className="text-xs text-muted">from {nf(clicks12)} clicks</small>
            <Spark values={weeks.map((w) => w.completes)} label="Completes per week" />
          </div>
          <Link href="/clients" className="dz-panel hz-count lift dz-rise" style={{ ['--d' as string]: 3 }}>
            <span className="hc-lab"><Building2 className="mr-1 inline h-3 w-3" />Clients</span>
            <span className="hc-big">{nf(d.counts.activeClients)}</span>
            <small className="text-xs text-muted">active of {nf(d.counts.clients)}</small>
            <Bullet value={d.counts.activeClients} target={d.counts.clients} />
          </Link>
          <Link href="/vendors" className="dz-panel hz-count lift dz-rise" style={{ ['--d' as string]: 4 }}>
            <span className="hc-lab"><Truck className="mr-1 inline h-3 w-3" />Vendors</span>
            <span className="hc-big">{nf(d.counts.activeVendors)}</span>
            <small className="text-xs text-muted">active of {nf(d.counts.vendors)}</small>
            <Bullet value={d.counts.activeVendors} target={d.counts.vendors} />
          </Link>

          <section className="dz-panel w2">
            <Heading kicker="In field" icon={FolderKanban} title="Projects race" actions={<Link href="/projects?status=LIVE" className="dz-link">All live</Link>} />
            {d.projects.length ? (
              <div className="hz-race">
                {d.projects.map((p, i) => (
                  <Link key={p.id} href={`/projects/${p.id}`}>
                    <span className="hr-rank">{i + 1}</span>
                    <span className="min-w-0"><b translate="no">{p.code} · {p.name}</b><Bullet value={p.completes} target={p.target} tone={p.progress !== null && p.progress >= 1 ? 'ok' : undefined} /></span>
                    <span className="hr-end">{pct(p.progress)}</span>
                  </Link>
                ))}
              </div>
            ) : <EmptyState icon={FolderKanban} title="Nothing in field" text="Test, live and on-hold projects race here by progress." />}
          </section>
          <section className="dz-panel w2">
            <Heading kicker="Clock" icon={CalendarClock} title="Upcoming deadlines" />
            {d.deadlines.length ? (
              <div className="hz-clock">
                {d.deadlines.map((p) => {
                  const n = daysFromNow(p.fieldEndAt!);
                  return <Link key={p.id} href={`/projects/${p.id}`}><span className={`hk-days ${n < 0 ? 'late' : n <= 2 ? 'soon' : ''}`}>{Math.abs(n)}<small>{n < 0 ? 'late' : 'days'}</small></span><span className="min-w-0"><b translate="no">{p.code} · {p.name}</b><small>{n < 0 ? 'Ended' : 'Ends'} {day(p.fieldEndAt)} · {pct(p.progress)} done</small></span></Link>;
                })}
              </div>
            ) : <EmptyState icon={CalendarClock} title="No deadlines coming up" text="Running projects with a field end date show here." />}
          </section>

          <section className="dz-panel w4"><Heading kicker="Portfolio" icon={FolderKanban} title="All projects by status" actions={<span className="text-xs text-muted">Click a tile to open those projects</span>} /><StatusStrip counts={d.counts} href={(s) => `/projects?status=${s}`} /></section>

          <section className="dz-panel w2"><Heading kicker="Traffic" icon={TrendingUp} title="Fieldwork, last 12 weeks" /><TrendChart weeks={d.trend} /></section>
          <section className="dz-panel w2"><Heading kicker="Funnel" icon={Filter} title="Every live click" /><Funnel t={d.totals} /></section>

          <section className="dz-panel w2"><Heading kicker="Share" icon={PieChart} title="Completes by client" /><ShareDonut unit="completes" empty="No completes yet." items={d.clients.map((c) => ({ label: c.name, value: c.completes, logoUrl: c.logoUrl, href: `/clients/${c.id}` }))} /></section>
          <section className="dz-panel w2"><Heading kicker="Share" icon={PieChart} title="Completes by vendor" /><ShareDonut unit="completes" empty="No completes yet." items={d.vendors.map((v) => ({ label: v.name, value: v.completes, logoUrl: v.logoUrl, href: `/vendors/${v.id}` }))} /></section>

          <section className="dz-panel">
            <Heading kicker="Leaders" icon={Building2} title="Top clients" actions={<Link href="/clients" className="dz-link">Clients</Link>} />
            {d.clients.length ? <div className="hz-race">{d.clients.map((c, i) => <Link key={c.id} href={`/clients/${c.id}`}><span className="hr-rank">{i + 1}</span><span className="flex min-w-0 items-center gap-2"><PartyAvatar name={c.name} logoUrl={c.logoUrl} size="sm" /><span className="min-w-0"><b translate="no">{c.name}</b><small className="text-[11px] text-muted">{c.projects} projects · {c.live} live</small></span></span><span className="hr-end">{nf(c.completes)}</span></Link>)}</div> : <EmptyState icon={Building2} title="No client projects yet" />}
          </section>
          <section className="dz-panel">
            <Heading kicker="Leaders" icon={Users} title="Top vendors" actions={<Link href="/vendors" className="dz-link">Vendors</Link>} />
            {d.vendors.length ? <div className="hz-race">{d.vendors.map((v, i) => <Link key={v.id} href={`/vendors/${v.id}`}><span className="hr-rank">{i + 1}</span><span className="flex min-w-0 items-center gap-2"><PartyAvatar name={v.name} logoUrl={v.logoUrl} size="sm" /><span className="min-w-0"><b translate="no">{v.name}</b><small className="text-[11px] text-muted">IR {pct(v.conversion)}</small></span></span><span className="hr-end"><ScoreBadge value={v.quality} title="Quality score" /></span></Link>)}</div> : <EmptyState icon={Users} title="No vendor traffic yet" />}
          </section>
          <section className="dz-panel w2"><Heading kicker="Activity" icon={CalendarDays} title="Milestones" /><Timeline items={d.milestones} /></section>
        </div>
      </div>
    </StoryLook>
  );
}
