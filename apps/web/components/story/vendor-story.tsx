'use client';
import {
  AlertTriangle, BadgeCheck, Building2, CalendarClock, CalendarDays, CheckCircle2, CircleDashed, Coins, FolderKanban, Gauge, KeyRound, Link2, Mail,
  MessagesSquare, PauseCircle, Percent, PlayCircle, ReceiptText, Settings2, ShieldCheck, Target, TrendingUp, Wallet, Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ErrorBox, Loading } from '@/components/ui';
import { get } from '@/lib/api';
import { Bullet, Country, day, daysFromNow, Dial, EmptyState, FilterBar, Heading, Meter, money, MoneyChip, MonthBars, nf, Split, Spark } from '@/components/dash/kit';
import { HeroFx, StoryLook } from './look';
import { Funnel } from './story-charts';
import { StoryFiles, StoryTickets } from './story-parts';
import { PartyAvatar, SecurityChecks, StatusPill, Timeline, type Milestone, type ProjectRow, type Quality, type Security, type Totals, type Week } from './story-ui';

interface Bill { id: string; number: string; status: string; currency: string; total: number; completes: number; approvedAt: string | null; dueAt: string | null; paidAt: string | null; createdAt: string; paymentMode: string | null }
interface VendorStoryData {
  vendor: { id: string; name: string; code: string; status: string; category?: string | null; uidParam?: string | null; portalHidePayout?: boolean; website: string | null; contactName: string | null; contactEmail: string | null; contactPhone: string | null; payoutSharePercent: number | null; autoAssign: boolean; createdAt: string; logoUrl: string | null; markets: string[]; securityOverrides: number };
  counts: Record<string, number>;
  assignments: { active: number; paused: number; closed: number };
  projects: (ProjectRow & { client: { id: string; name: string; logoUrl: string | null } | null; links: number; activeLinks: number })[];
  clients: { id: string; name: string; code: string; logoUrl: string | null; projects: number }[];
  totals: Totals; quality: Quality; security: Security; trend: Week[]; milestones: Milestone[];
  tickets: { id: string; number: number; subject: string; status: string; kind: string; lastMessageAt: string }[];
  files: { id: string; name: string; kind: string; size: number; createdAt: string }[];
  bills: { status: string; currency: string; count: number; total: number }[];
  billList?: Bill[];
  rateCard?: { countryCode: string; currency: string; min: number; max: number; avg: number; links: number; completes: number }[];
  portalUsers?: number;
}

type Lane = 'all' | 'running' | 'finished' | 'behind';

/**
 * Vendor dashboard, design "Scorecard" (docs/DASHBOARD_DESIGNS.md): a supplier cockpit in amber, coral and indigo.
 * A dark profile rail stays beside the page; the main column leads with the performance dial and its parts, then
 * delivery per project, money owed and paid, the rate card, clients served and compliance. Data: GET /story/vendors/:id.
 */
export function VendorStory({ id, canEdit, onSettings }: { id: string; canEdit: boolean; onSettings: () => void }) {
  const [d, setD] = useState<VendorStoryData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [lane, setLane] = useState<Lane>('all');
  useEffect(() => { setD(null); setError(null); get<VendorStoryData>(`/story/vendors/${id}`).then(setD).catch(setError); }, [id]);
  const bills = useMemo(() => d?.billList ?? [], [d]);
  const cur = useMemo(() => {
    const by = new Map<string, number>();
    for (const b of bills) if (b.status !== 'VOID') by.set(b.currency, (by.get(b.currency) ?? 0) + b.total);
    return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }, [bills]);

  if (error) return <ErrorBox error={error} />;
  if (!d) return <Loading label="Loading the vendor dashboard" />;
  const v = d.vendor;
  const RUN = ['TEST', 'LIVE', 'HOLD'], FIN = ['CLOSED', 'INVOICED'];
  const running = d.projects.filter((p) => RUN.includes(p.status));
  const finished = d.projects.filter((p) => FIN.includes(p.status) && p.target > 0);
  const hit = finished.filter((p) => p.completes >= p.target).length;
  const target = running.reduce((a, p) => a + p.target, 0), done = running.reduce((a, p) => a + p.completes, 0);
  const behind = running.filter((p) => p.overdue || (p.progress !== null && p.progress < 1 && p.fieldEndAt && daysFromNow(p.fieldEndAt) <= 2));
  const pendingDeliverables = running.reduce((a, p) => a + Math.max(0, p.target - p.completes), 0);
  const sum = (f: (b: Bill) => boolean) => bills.filter((b) => b.currency === cur && f(b)).reduce((a, b) => a + b.total, 0);
  const now = Date.now();
  const lanes: Record<Lane, typeof d.projects> = { all: d.projects, running, finished: d.projects.filter((p) => FIN.includes(p.status)), behind };
  const shown = [...lanes[lane]].sort((a, b) => (RUN.includes(b.status) ? 1 : 0) - (RUN.includes(a.status) ? 1 : 0) || (b.progress ?? 0) - (a.progress ?? 0));
  const deadlines = running.filter((p) => p.fieldEndAt).sort((a, b) => a.fieldEndAt!.localeCompare(b.fieldEndAt!)).slice(0, 5);
  const rates = d.rateCard ?? [];

  return (
    <StoryLook section="vendors">
      <div className="dz dz-vendor">
        {/* Profile rail */}
        <aside className="vz-rail dz-rise">
          <HeroFx />
          <div className="flex items-center gap-3">
            <PartyAvatar name={v.name} logoUrl={v.logoUrl} size="lg" />
            <div className="min-w-0"><div className="vr-kick">Vendor{v.category ? ` · ${v.category}` : ''}</div><h1 translate="no">{v.name}</h1></div>
          </div>
          <div className="vz-badges">
            <span className={v.status === 'ACTIVE' ? 'good' : 'bad'}>{v.status === 'ACTIVE' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <PauseCircle className="h-3.5 w-3.5" />}{v.status === 'ACTIVE' ? 'Active' : 'Inactive'}</span>
            <span translate="no">{v.code}</span>
            {v.autoAssign && <span className="good"><Zap className="h-3.5 w-3.5" />Auto-assigned</span>}
            {(d.portalUsers ?? 0) > 0 && <span className="good"><KeyRound className="h-3.5 w-3.5" />Portal login</span>}
          </div>
          <dl>
            {v.contactName && <div><dt>Contact</dt><dd>{v.contactName}</dd></div>}
            {v.contactEmail && <div><dt>Email</dt><dd><a href={`mailto:${v.contactEmail}`}>{v.contactEmail}</a></dd></div>}
            {v.contactPhone && <div><dt>Phone</dt><dd><a href={`tel:${v.contactPhone}`}>{v.contactPhone}</a></dd></div>}
            {v.website && <div><dt>Website</dt><dd><a href={v.website} target="_blank" rel="noreferrer noopener">{v.website.replace(/^https?:\/\//, '')}</a></dd></div>}
            <div><dt>Partner since</dt><dd>{day(v.createdAt)}</dd></div>
            <div><dt>Payout share</dt><dd>{v.payoutSharePercent === null ? 'Set per market' : `${v.payoutSharePercent}% of client CPI`}</dd></div>
            <div><dt>Respondent ID variable</dt><dd translate="no">{v.uidParam ?? 'vid'}</dd></div>
            <div><dt>Markets covered</dt><dd>{v.markets.length ? <span className="vz-flags">{v.markets.map((m) => <span key={m}><Country code={m} short /></span>)}</span> : 'None recorded'}</dd></div>
          </dl>
          <div className="vr-btns">
            <a href="#delivery" className="pri"><FolderKanban className="h-4 w-4" />Delivery by project</a>
            {canEdit && <button type="button" className="sec" onClick={onSettings}><Settings2 className="h-4 w-4" />Scorecard, links and settings</button>}
            {v.contactEmail && <a href={`mailto:${v.contactEmail}`} className="sec"><Mail className="h-4 w-4" />Email vendor</a>}
          </div>
        </aside>

        <div className="vz-main">
          {/* Performance cockpit */}
          <section className="vz-cockpit dz-rise" style={{ ['--d' as string]: 1 }}>
            <div className="text-center">
              <Dial value={d.quality.score} label="Performance" sub={d.quality.score === null ? `Shows after ${d.quality.minClicks} clicks` : `${d.quality.band} · 60% clean traffic + 40% client acceptance`} />
            </div>
            <div className="vz-subs">
              <Meter label="Clean traffic" icon={ShieldCheck} value={d.quality.clean} note={`${nf(d.totals.quality)} of ${nf(d.totals.clicks)} clicks rejected by checks`} />
              <Meter label="Client acceptance" icon={BadgeCheck} value={d.quality.acceptance} note={d.quality.acceptance === null ? 'Shows after 10 decided completes' : `${nf(d.totals.approved)} approved, ${nf(d.totals.rejected)} rejected`} tone="c" />
              <Meter label="Target reached on finished projects" icon={Target} value={finished.length ? hit / finished.length : null} note={finished.length ? `${hit} of ${finished.length} closed projects fully delivered` : 'No finished project yet'} />
              <Meter label="Delivered on running projects" icon={TrendingUp} value={target ? done / target : null} note={target ? `${nf(done)} of ${nf(target)} completes` : 'Nothing running now'} tone="c" />
              <Meter label="Conversion (IR)" icon={Percent} value={d.quality.conversion} note={`${nf(d.totals.completes)} completes, ${nf(d.totals.terminates)} screened out`} />
              <Meter label="Security coverage" icon={ShieldCheck} value={d.security.score === null ? null : d.security.score / 100} note={`${d.security.projects} ${d.security.scope === 'running' ? 'running ' : ''}project${d.security.projects === 1 ? '' : 's'}${v.securityOverrides ? ` · ${v.securityOverrides} vendor override${v.securityOverrides === 1 ? '' : 's'}` : ''}`} tone="c" />
            </div>
          </section>

          {/* KPI strip: each opens the matching lane */}
          <section className="vz-strip dz-rise" style={{ ['--d' as string]: 2 }} aria-label="Assignments">
            <button type="button" className="lift text-left" onClick={() => setLane('all')}><span className="vs-ic"><FolderKanban className="h-5 w-5" /></span><span><b>{nf(d.projects.length)}</b><small>Projects assigned</small></span></button>
            <button type="button" className="lift text-left" onClick={() => setLane('running')} style={{ ['--c1' as string]: '#22c55e', ['--c2' as string]: '#0ea5e9' }}><span className="vs-ic"><PlayCircle className="h-5 w-5" /></span><span><b>{nf(d.assignments.active)}</b><small>Active links · {running.length} running</small></span></button>
            <button type="button" className="lift text-left" onClick={() => setLane('finished')} style={{ ['--c1' as string]: '#6366f1', ['--c2' as string]: '#a78bfa' }}><span className="vs-ic"><CheckCircle2 className="h-5 w-5" /></span><span><b>{nf((d.counts.CLOSED ?? 0) + (d.counts.INVOICED ?? 0))}</b><small>Completed projects</small></span></button>
            <button type="button" className="lift text-left" onClick={() => setLane('behind')} style={{ ['--c1' as string]: '#e11d48', ['--c2' as string]: '#f59e0b' }}><span className="vs-ic"><CircleDashed className="h-5 w-5" /></span><span><b>{nf(pendingDeliverables)}</b><small>Completes still to deliver</small></span></button>
          </section>

          {/* Delivery */}
          <section id="delivery" className="dz-panel scroll-mt-24">
            <Heading kicker="Service delivery" icon={Target} title="Delivered against target, per project" actions={<span className="flex items-center gap-2 text-xs text-muted"><i className="inline-block h-2 w-4 rounded-full" style={{ background: 'color-mix(in srgb, var(--za) 20%, transparent)' }} />target<i className="inline-block h-2 w-4 rounded-full" style={{ background: 'linear-gradient(90deg, var(--za), var(--zb))' }} />delivered</span>} />
            <FilterBar label="Projects" value={lane} onChange={setLane} options={[{ id: 'all', label: 'All', count: d.projects.length }, { id: 'running', label: 'Running', count: running.length }, { id: 'finished', label: 'Finished', count: lanes.finished.length }, { id: 'behind', label: 'Behind or due soon', count: behind.length }]} />
            {shown.length ? (
              <div className="vz-delivery">
                {shown.slice(0, 14).map((p) => (
                  <Link key={p.id} href={`/projects/${p.id}`}>
                    <span className="vd-name"><b translate="no">{p.code} · {p.name}</b><small>{p.client?.name ?? 'Client'} · {p.activeLinks}/{p.links} link{p.links === 1 ? '' : 's'} active{p.fieldEndAt ? ` · ends ${day(p.fieldEndAt)}` : ''}</small></span>
                    <Bullet value={p.completes} target={p.target} tone={p.target && p.completes >= p.target ? 'ok' : undefined} />
                    <span className="vd-end"><StatusPill status={p.status} /><br />{nf(p.completes)} / {nf(p.target)}{p.overdue && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-bad" aria-label="Past end date" />}</span>
                  </Link>
                ))}
                {shown.length > 14 && <p className="px-2 pt-2 text-xs text-muted">Showing 14 of {shown.length}. Use the filters to narrow down.</p>}
              </div>
            ) : <EmptyState icon={FolderKanban} title={d.projects.length ? 'Nothing in this view' : 'No projects assigned yet'} text={d.projects.length ? 'Pick another filter.' : 'Add this vendor to a project market and its delivery shows here.'} />}
          </section>

          {/* Commercial */}
          <div className="vz-grid g-2">
            <section className="dz-panel">
              <Heading kicker="Commercial" icon={Wallet} title={cur ? `Bills and payouts · ${cur}` : 'Bills and payouts'} actions={<Link href="/payables" className="dz-link">Payables</Link>} />
              {bills.length ? (
                <>
                  <Split parts={[
                    { label: 'Draft', value: Math.round(sum((b) => b.status === 'DRAFT')), color: '#94a3b8' },
                    { label: 'Approved, to pay', value: Math.round(sum((b) => b.status === 'APPROVED')), color: '#f97316' },
                    { label: 'Paid', value: Math.round(sum((b) => b.status === 'PAID')), color: '#6366f1' },
                  ]} unit={cur ?? ''} />
                  <div className="mt-4"><MonthBars currency={cur!} label={`Paid to this vendor per month in ${cur}`} rows={bills.filter((b) => b.currency === cur && b.status === 'PAID').map((b) => ({ at: b.paidAt ?? b.createdAt, amount: b.total }))} /></div>
                  <div className="cz-pay mt-3">
                    {bills.slice(0, 5).map((b) => (
                      <Link key={b.id} href={`/payables?status=${b.status}`}>
                        <span className="cp-ic"><ReceiptText className="h-4 w-4" /></span>
                        <span className="min-w-0"><b translate="no">{b.number}</b><small>{nf(b.completes)} completes · {b.paidAt ? `paid ${day(b.paidAt)}${b.paymentMode ? ` by ${b.paymentMode}` : ''}` : b.dueAt ? `due ${day(b.dueAt)}` : `created ${day(b.createdAt)}`}</small></span>
                        <span className="cp-amt">{money(b.currency, b.total)}<br /><MoneyChip status={b.status === 'APPROVED' && b.dueAt && new Date(b.dueAt).getTime() < now ? 'OVERDUE' : b.status} /></span>
                      </Link>
                    ))}
                  </div>
                </>
              ) : <EmptyState icon={Wallet} title="No bills yet" text="Vendor bills for approved completes appear here, from draft to paid." />}
            </section>
            <section className="dz-panel">
              <Heading kicker="Rate card" icon={Coins} title="Payout per complete by market" />
              {rates.length ? (
                <table className="vz-rates">
                  <thead><tr><th>Market</th><th>Range</th><th>Average</th><th className="!text-right">Completes</th></tr></thead>
                  <tbody>
                    {rates.slice(0, 10).map((r) => (
                      <tr key={`${r.countryCode}${r.currency}`}>
                        <td><Country code={r.countryCode} /></td>
                        <td><span className="vz-range" title={`${money(r.currency, r.min)} to ${money(r.currency, r.max)}`}><i style={{ left: r.max === r.min ? '50%' : `${((r.avg - r.min) / (r.max - r.min)) * 100}%` }} /></span><small className="text-muted">{r.min === r.max ? 'one rate' : `${r.min} – ${r.max}`}</small></td>
                        <td>{money(r.currency, r.avg)}</td>
                        <td>{nf(r.completes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <EmptyState icon={Coins} title="No rates yet" text="Payouts set on this vendor's project links build the rate card." />}
              {v.portalHidePayout && <p className="mt-2 text-xs text-muted">Payout amounts are hidden from this vendor&apos;s portal.</p>}
            </section>
          </div>

          <div className="vz-grid g-3">
            <section className="dz-panel">
              <Heading kicker="Traffic" icon={Gauge} title="Weekly clicks" />
              <div style={{ height: 70 }}><Spark values={d.trend.map((w) => w.clicks)} label="Clicks per week, last 12 weeks" height={70} /></div>
              <div className="mt-3"><Funnel t={d.totals} /></div>
            </section>
            <section className="dz-panel">
              <Heading kicker="Clients served" icon={Building2} title={`${d.clients.length} client${d.clients.length === 1 ? '' : 's'}`} />
              {d.clients.length ? (
                <div className="vz-logos">{d.clients.map((c) => <Link key={c.id} href={`/clients/${c.id}`}><PartyAvatar name={c.name} logoUrl={c.logoUrl} size="sm" /><span className="min-w-0"><span className="block truncate" translate="no">{c.name}</span><small>{c.projects} project{c.projects === 1 ? '' : 's'}</small></span></Link>)}</div>
              ) : <EmptyState icon={Building2} title="No clients yet" text="Clients appear once this vendor works on their projects." />}
            </section>
            <section className="dz-panel">
              <Heading kicker="Upcoming" icon={CalendarClock} title="Field deadlines" />
              {deadlines.length ? (
                <div className="hz-clock">
                  {deadlines.map((p) => {
                    const n = daysFromNow(p.fieldEndAt!);
                    return <Link key={p.id} href={`/projects/${p.id}`}><span className={`hk-days ${n < 0 ? 'late' : n <= 2 ? 'soon' : ''}`}>{Math.abs(n)}<small>{n < 0 ? 'late' : 'days'}</small></span><span className="min-w-0"><b translate="no">{p.code} · {p.name}</b><small>{nf(p.completes)} of {nf(p.target)} delivered</small></span></Link>;
                  })}
                </div>
              ) : <EmptyState icon={CalendarClock} title="No deadlines" text="Running projects with a field end date show here." />}
            </section>
          </div>

          <div className="vz-grid g-2">
            <section className="dz-panel">
              <Heading kicker="Compliance" icon={ShieldCheck} title="Set-up and documents" />
              <ul className="vz-comp">
                <li><CheckCircle2 className={`h-4 w-4 ${v.status === 'ACTIVE' ? 'ok' : 'warn'}`} /><span>Account status</span><small>{v.status === 'ACTIVE' ? 'Active' : 'Inactive'}</small></li>
                <li>{v.contactEmail ? <CheckCircle2 className="h-4 w-4 ok" /> : <AlertTriangle className="h-4 w-4 warn" />}<span>Contact details</span><small>{v.contactEmail ? 'Email on file' : 'No email'}</small></li>
                <li>{(d.portalUsers ?? 0) > 0 ? <CheckCircle2 className="h-4 w-4 ok" /> : <CircleDashed className="h-4 w-4 muted" />}<span>Vendor portal access</span><small>{d.portalUsers ?? 0} login{d.portalUsers === 1 ? '' : 's'}</small></li>
                <li>{v.payoutSharePercent !== null ? <CheckCircle2 className="h-4 w-4 ok" /> : <CircleDashed className="h-4 w-4 muted" />}<span>Default payout share</span><small>{v.payoutSharePercent !== null ? `${v.payoutSharePercent}%` : 'Not set'}</small></li>
                <li>{v.markets.length ? <CheckCircle2 className="h-4 w-4 ok" /> : <CircleDashed className="h-4 w-4 muted" />}<span>Market capacity</span><small>{v.markets.length} market{v.markets.length === 1 ? '' : 's'}</small></li>
                <li><Link2 className="h-4 w-4 muted" /><span>Security overrides for this vendor</span><small>{v.securityOverrides || 'None'}</small></li>
              </ul>
              <div className="mt-4"><StoryFiles files={d.files} /></div>
            </section>
            <section className="dz-panel">
              <Heading kicker="Activity" icon={MessagesSquare} title="Conversations and milestones" />
              <StoryTickets tickets={d.tickets} pending={0} icon={MessagesSquare} />
              <div className="mt-4"><Timeline items={d.milestones.slice(0, 8)} /></div>
            </section>
          </div>

          <section className="dz-panel">
            <Heading kicker="Protection" icon={ShieldCheck} title="Respondent protections on this vendor's projects" />
            <SecurityChecks security={d.security} />
          </section>
          <p className="flex items-center justify-center gap-1 text-[11px] text-muted"><CalendarDays className="h-3 w-3" />Figures come from this vendor&apos;s links, sessions and bills. Response times and contract dates are not recorded in SampTrek, so they are not shown.</p>
        </div>
      </div>
    </StoryLook>
  );
}
