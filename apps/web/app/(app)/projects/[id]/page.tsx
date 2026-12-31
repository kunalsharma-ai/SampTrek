'use client';
import { RenameProject } from '@/components/project/rename-project';
import { CancelProject, SampbidxPanel } from '@/components/project/sampbidx-panel';
import { Copyable } from '@/components/copy';
import clsx from 'clsx';
import dynamic from 'next/dynamic';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { canEdit, useMe } from '@/components/me';
import { useTheme } from '@/components/theme';
import { CountriesTab } from '@/components/project/countries-tab';
import { ForecastPanel } from '@/components/project/forecast-panel';
import { SaveTemplate } from '@/components/project/save-template';
import { AlertTriangle, Ban, BadgeCheck, Database, CircleSlash, Clock, CopyPlus, Gauge, Trash2, Hourglass, LayoutTemplate, MonitorPlay, Pencil, Percent, Rabbit, Route, ShieldAlert, X } from 'lucide-react';
import { StatusMenu } from '@/components/project/status-menu';
import { CloneProject } from '@/components/project/clone-project';
import { DeleteProject } from '@/components/project/delete-project';
import type { ProjectDetail } from '@/components/project/types';
import { ErrorBox, Loading, PageHeader, money } from '@/components/ui';
import { InfoTip } from '@/components/help';
import { findHelp, helpForTab } from '@/lib/help';
import { get, patch } from '@/lib/api';
import { flag } from '@/lib/countries';
import { hasFeature, SECURITY_LABELS } from '@/lib/types';

// Each tab's code loads when the tab is first opened, so the project page opens with only the
// Overview (speed work 2026-12-31: the page loaded 321 kB of script for every tab at once).
const TabLoading = () => <Loading />;
const FilesTab = dynamic(() => import('@/components/project/files-tab').then((m) => m.FilesTab), { loading: TabLoading });
const FinanceTab = dynamic(() => import('@/components/project/finance-tab').then((m) => m.FinanceTab), { loading: TabLoading });
const HistoryTab = dynamic(() => import('@/components/project/history-tab').then((m) => m.HistoryTab), { loading: TabLoading });
const TeamTab = dynamic(() => import('@/components/project/team-tab').then((m) => m.TeamTab), { loading: TabLoading });
const MonitorTab = dynamic(() => import('@/components/project/monitor-tab').then((m) => m.MonitorTab), { loading: TabLoading });
const MarketplaceTab = dynamic(() => import('@/components/project/marketplace-tab').then((m) => m.MarketplaceTab), { loading: TabLoading });
const QuotasTab = dynamic(() => import('@/components/project/quotas-tab').then((m) => m.QuotasTab), { loading: TabLoading });
const QaStudio = dynamic(() => import('@/components/project/qa-studio').then((m) => m.QaStudio), { loading: TabLoading });
const RedirectsTab = dynamic(() => import('@/components/project/redirects-tab').then((m) => m.RedirectsTab), { loading: TabLoading });
const RespondentPagesTab = dynamic(() => import('@/components/project/respondent-pages-tab').then((m) => m.RespondentPagesTab), { loading: TabLoading });
const AnswersView = dynamic(() => import('@/components/project/answers-view').then((m) => m.AnswersView), { loading: TabLoading });
const SampleonTab = dynamic(() => import('@/components/project/sampleon-tab').then((m) => m.SampleonTab), { loading: TabLoading });
const SecurityTab = dynamic(() => import('@/components/project/security-tab').then((m) => m.SecurityTab), { loading: TabLoading });
const SessionsTab = dynamic(() => import('@/components/project/sessions-tab').then((m) => m.SessionsTab), { loading: TabLoading });
const VendorsTab = dynamic(() => import('@/components/project/vendors-tab').then((m) => m.VendorsTab), { loading: TabLoading });
const UniqueLinksTab = dynamic(() => import('@/components/project/unique-links-tab').then((m) => m.UniqueLinksTab), { loading: TabLoading });
const ClientLinksTab = dynamic(() => import('@/components/project/client-links-tab').then((m) => m.ClientLinksTab), { loading: TabLoading });
const RedirectsPopup = dynamic(() => import('@/components/project/redirects-popup').then((m) => m.RedirectsPopup));
const RespondentReport = dynamic(() => import('@/components/project/vendor-report').then((m) => m.RespondentReport));
const DashboardLinksPopup = dynamic(() => import('@/components/project/dashboard-links').then((m) => m.DashboardLinksPopup));


const TABS = ['Overview', 'Marketplace', 'Client unique links', 'Vendors & links', 'Vendor unique links', 'Quotas & monitor', 'SampAudience', 'Gate & security', 'Respondent pages', 'Redirects', 'QA studio', 'Respondents', 'Answers', 'Reconcile & invoice', 'Files & requests', 'Team', 'History'] as const;

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const me = useMe();
  const editable = canEdit(me);
  const [renaming, setRenaming] = useState(false);
  const [p, setP] = useState<ProjectDetail | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Overview');
  const [error, setError] = useState<unknown>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [redirectsOpen, setRedirectsOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  /** Status card (or View data) whose respondents are open in the report popup; '' = all. */
  const [dataFor, setDataFor] = useState<{ status: string; title: string } | null>(null);
  const [launch, setLaunch] = useState<ProjectDetail['launch'] | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  useEffect(() => {
    try {
      const k = `projexa:template-skipped:${id}`;
      const v = sessionStorage.getItem(k);
      if (v) {
        setSkipped(JSON.parse(v));
        sessionStorage.removeItem(k);
      }
    } catch {}
  }, [id]);

  // Links such as ?tab=redirects open a tab directly.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('tab')?.replace(/-/g, ' ');
    // Quotas and Monitor are one tab now, and old links said ?tab=unique (the tab was "Unique links").
    const want = raw && /^(quotas|monitor)/i.test(raw) ? 'quotas & monitor' : raw?.toLowerCase() === 'sampleon' ? 'sampaudience' : raw; // old SAMPLEON links keep working
    const t = want && (TABS.find((x) => x.toLowerCase().startsWith(want.toLowerCase())) ?? (want.toLowerCase().startsWith('unique') ? 'Vendor unique links' : undefined));
    if (t) setTab(t);
  }, []);

  const reload = useCallback(() => get<ProjectDetail>(`/projects/${id}`).then(setP).catch(setError), [id]);
  useEffect(() => {
    reload();
  }, [reload]);

  // Live projects refresh their counts, LOI, IR and money every 30 seconds (only the figures, so open
  // forms keep what is being typed).
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  const live = p?.status === 'LIVE';
  useEffect(() => {
    if (!live) return;
    setRefreshedAt(new Date());
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      get<ProjectDetail>(`/projects/${id}`)
        .then((n) => {
          setP((prev) => (prev ? { ...prev, stats: n.stats, metrics: n.metrics, finance: n.finance } : n));
          setRefreshedAt(new Date());
        })
        .catch(() => {});
    }, 30_000);
    return () => clearInterval(t);
  }, [id, live]);

  // Remember this project in the sidebar's "Recent projects" (most recent first, at most 8).
  const { prefs, update } = useTheme();
  const recentKey = p ? `${p.id}|${p.projectCode}|${p.name}` : '';
  useEffect(() => {
    if (!p) return;
    const rest = prefs.recentProjects.filter((r) => r.id !== p.id);
    if (prefs.recentProjects[0]?.id === p.id && prefs.recentProjects[0]?.name === p.name) return;
    update({ recentProjects: [{ id: p.id, code: p.projectCode, name: p.name.slice(0, 200) }, ...rest].slice(0, 8) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recentKey]);

  async function setStatus(status: string) {
    setError(null);
    setLaunch(null);
    try {
      const next = await patch<ProjectDetail>(`/projects/${id}`, { status });
      setP(next);
      if (next.launch?.notReady.length) setLaunch(next.launch);
    } catch (e) {
      setError(e);
    }
  }

  if (!p) return error ? <ErrorBox error={error} /> : <Loading />;
  const target = p.countries.reduce((a, c) => a + c.targetCompletes, 0);
  const completes = p.countries.reduce((a, c) => a + c.completes, 0);
  const security = Object.entries(p.security).filter(([, v]) => v).map(([k]) => SECURITY_LABELS[k] ?? k);
  const range = (xs: number[], unit: string) => {
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    return xs.length ? (lo === hi ? `${lo}${unit}` : `${lo}–${hi}${unit}`) : '–';
  };
  const loi = range(p.countries.map((c) => c.loiMinutes), ' min');
  const ir = range(p.countries.map((c) => c.irPercent), '%');
  const avgLoi = p.metrics?.avgLoiMinutes != null ? `${p.metrics.avgLoiMinutes} min` : '–';
  const avgIr = p.metrics?.irPercent != null ? `${p.metrics.irPercent}%` : '–';

  return (
    <>
      <PageHeader
        title={p.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Copyable text={p.projectCode} label="project ID" />
            {p.workOrderNo && <span className="inline-flex items-center gap-1">· <Copyable text={p.workOrderNo} label="work order number" /></span>}
            <span>· {p.client.name}</span>
            <span>· {p.category}</span>
            <span>· PM {p.projectManager.name}</span>
            <span title={`Planned LOI ${loi}`}>· Avg LOI {avgLoi}</span>
            <span title={`Planned IR ${ir}`}>· Avg IR {avgIr}</span>
            <span>· {[...new Set(p.countries.map((c) => flag(c.countryCode)))].join(' ')}</span>
          </span>
        }
        actions={
          <>
            {editable && <button className="btn-ghost" onClick={() => setRenaming(!renaming)} title="Change the project name"><Pencil className="h-4 w-4" /> Rename</button>}
            {editable && <button className="btn-ghost" onClick={() => { setCloning(!cloning); setSavingTemplate(false); }}><CopyPlus className="h-4 w-4" /> Clone project</button>}
            {editable && <button className="btn-ghost" onClick={() => { setSavingTemplate(!savingTemplate); setCloning(false); }}><LayoutTemplate className="h-4 w-4" /> Save as template</button>}
            {editable && hasFeature(me, 'client_dashboards') && <button className="btn-ghost" onClick={() => setSharing(true)} title="A live, read-only page for your client"><MonitorPlay className="h-4 w-4" /> Client dashboard</button>}
            <button className="btn-ghost" onClick={() => setRedirectsOpen(true)}><Route className="h-4 w-4" /> Redirects</button>
            <button className="btn-ghost" onClick={() => setDataFor({ status: '', title: 'All respondents' })} title="Every respondent of this project, with search, field chooser and download"><Database className="h-4 w-4" /> View &amp; download data</button>
            {editable && !p.cancelledAt && <button className="btn-ghost" onClick={() => { setCancelling(!cancelling); setDeleting(false); }} title="Stop the project without deleting it; SampBidx shows it as Cancelled"><Ban className="h-4 w-4" /> Cancel project</button>}
            {editable && <button className="btn-ghost text-bad" onClick={() => { setDeleting(!deleting); setCloning(false); setSavingTemplate(false); }} title={me?.canDeleteProjects ? 'Move to the recycle bin (30 days to restore)' : 'Ask an admin to delete this project'}><Trash2 className="h-4 w-4" /> {me?.canDeleteProjects ? 'Delete' : p.deleteRequestedAt ? 'Delete requested' : 'Ask to delete'}</button>}
            <span className="inline-flex items-center gap-1">
              <StatusMenu status={p.status} editable={editable} onChange={setStatus} />
              <InfoTip entry={findHelp('project.statusMenu')} />
            </span>
          </>
        }
      />
      <div className="mb-4"><ErrorBox error={error} /></div>
      {cancelling && <CancelProject project={p} onClose={() => setCancelling(false)} onDone={() => { setCancelling(false); reload(); }} />}
      <SampbidxPanel project={p} editable={editable} isAdmin={me?.user.role === 'ADMIN'} reload={reload} />
      {skipped.length > 0 && (
        <div className="mb-4 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm" role="status">
          <div className="font-medium">Created from the template, with these left out:</div>
          <ul className="mt-1 list-disc pl-5">{skipped.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
      {launch && (
        <div className="mb-4 flex items-start gap-3 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm" role="alert">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">The project is live, but {launch.notReady.length === 1 ? 'one market is' : `${launch.notReady.length} markets are`} not.</div>
            <ul className="mt-1 list-disc pl-5">{launch.notReady.map((n) => <li key={n.id}>{n.market}: {n.problems.join(' and ')}</li>)}</ul>
            <div className="mt-1 text-muted">Add the live survey link (Overview tab) or a vendor (Vendors &amp; links tab), then set that market live.</div>
          </div>
          <button className="btn-ghost p-1" aria-label="Dismiss" onClick={() => setLaunch(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {redirectsOpen && <RedirectsPopup project={p} onClose={() => setRedirectsOpen(false)} openTab={(t) => { setRedirectsOpen(false); setTab(t); }} />}
      {sharing && <DashboardLinksPopup project={p} onClose={() => setSharing(false)} />}
      {dataFor && <RespondentReport key={dataFor.status} projectId={p.id} projectCode={p.projectCode} title={p.projectCode} status={dataFor.status} onClose={() => setDataFor(null)} />}
      {savingTemplate && <SaveTemplate project={p} onClose={() => setSavingTemplate(false)} />}
      {cloning && <CloneProject project={p} onClose={() => setCloning(false)} />}
      {renaming && <RenameProject project={p} onClose={() => setRenaming(false)} onSaved={reload} />}
      {deleting && <DeleteProject project={p} canDelete={!!me?.canDeleteProjects} onClose={() => setDeleting(false)} onRequested={reload} />}

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold">Fieldwork status <InfoTip id="project.fieldStatus" /></h2>
        {live && refreshedAt && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted" role="status">
            <span className="h-2 w-2 animate-pulse rounded-full bg-ok" aria-hidden /> Live · updated {refreshedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
        )}
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Fieldwork status">
        {([
          ['Completes', `${completes} / ${target}`, BadgeCheck, 'tone-violet', null, 'COMPLETE'],
          ['In progress', p.stats.STARTED, Hourglass, 'tone-blue', null, 'STARTED'],
          ['Terminates', p.stats.TERMINATE, CircleSlash, 'tone-amber', null, 'TERMINATE'],
          ['Overquota / quota full', p.stats.QUOTA_FULL, Gauge, 'tone-cyan', null, 'QUOTA_FULL'],
          ['Speeders', p.stats.SPEEDER ?? 0, Rabbit, 'tone-pink', p.speederCheck?.enabled ? `faster than ${p.speederCheck.fraction} of LOI` : 'speeder check off', 'SPEEDER'],
          ['Quality, duplicate, security', p.stats.QUALITY_FAIL + p.stats.DUPLICATE + p.stats.SECURITY_REJECT, ShieldAlert, 'tone-pink', null, 'QUALITY'],
          ['Avg LOI', avgLoi, Clock, 'tone-blue', `planned ${loi}`, null],
          ['Avg IR', avgIr, Percent, 'tone-violet', `planned ${ir}`, null],
        ] as const).map(([l, v, Icon, tone, hint, filter]) => {
          const body = (
            <>
              <span className={clsx('icon-tile hidden sm:grid', tone)}><Icon className="h-5 w-5" aria-hidden /></span>
              <div className="min-w-0">
                <div className="text-xl font-bold tabular-nums">{v}</div>
                <div className="truncate text-xs text-muted">{l}{hint ? <span className="text-muted/80"> · {hint}</span> : null}</div>
              </div>
            </>
          );
          // Status cards open the respondents behind the number (feedback 2026-11-18).
          return filter ? (
            <button key={l} type="button" onClick={() => setDataFor({ status: filter, title: p.projectCode })} title={`Show the respondents: ${l}`} className="card flex min-w-0 items-center gap-3 p-4 text-left transition hover:-translate-y-0.5 hover:border-brand/50 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand">
              {body}
            </button>
          ) : (
            <div key={l} className="card flex min-w-0 items-center gap-3 p-4">{body}</div>
          );
        })}
      </div>

      {!!p.finance?.length && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Money">
          {p.finance.map((f) => (
            [
              ['Client CPI', f.minCpi === f.maxCpi ? money(f.minCpi, f.currency) : `${money(f.minCpi, f.currency)}–${money(f.maxCpi)}`, f.minCpi === f.maxCpi ? 'per complete' : `per complete · average ${money(f.avgCpi)}`],
              ['Expected revenue', money(f.plannedRevenue, f.currency), 'CPI × target completes'],
              ['Revenue (live)', money(f.revenue, f.currency), 'client CPI × completes so far'],
              ['Cost (live)', money(f.cost, f.currency), f.plannedCost ? `vendor payouts · about ${money(f.plannedCost, f.currency)} at target` : 'vendor payouts · no vendors yet'],
              ['Profit (live)', money(f.margin, f.currency), f.revenue ? `${Math.round((f.margin / f.revenue) * 100)}% margin` : 'no completes yet'],
            ] as const
          ).map(([label, value, hint]) => (
            <div key={`${f.currency}-${label}`} className="card min-w-0 p-4">
              <div className="flex items-center gap-1 text-xs text-muted">{label}{p.finance!.length > 1 ? ` · ${f.currency}` : ''}{label === 'Revenue (live)' && <InfoTip id="project.liveMoney" />}</div>
              <div className={clsx('truncate text-lg font-bold tabular-nums', label === 'Profit (live)' && (f.margin < 0 ? 'text-bad' : f.margin > 0 && 'text-ok'))}>{value}</div>
              <div className="truncate text-xs text-muted">{hint}</div>
            </div>
          )))}
        </div>
      )}

      {live && hasFeature(me, 'forecasting') && <ForecastPanel projectId={p.id} refreshKey={refreshedAt?.getTime()} />}

      {/* Wraps onto a second row in a narrow window, so every tab stays in view (feedback 2026-11-18). */}
      <div className="tabs-wrap mb-5 flex flex-wrap gap-x-1 border-b border-line" role="tablist">
        {TABS.filter((t) => (t !== 'Team' || hasFeature(me, 'collaboration')) && (t !== 'Marketplace' || me?.features?.web.marketplace === true)).map((t) => (
          <div key={t} className={clsx('-mb-px flex shrink-0 items-center border-b-2', tab === t ? 'border-brand' : 'border-transparent')}>
            <button role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={clsx('whitespace-nowrap py-2.5 text-sm', tab === t ? 'pl-4 pr-1 font-medium text-brand' : 'px-4 text-muted hover:text-ink')}>
              {t === 'SampAudience' ? (
                <span className="inline-flex items-center gap-1.5">
                  <img src="/brand/sampaudience/sampaudience-icon.svg" alt="" aria-hidden width={18} height={18} className="-my-1 h-[18px] w-[18px]" />
                  {t}
                </span>
              ) : (
                t
              )}
            </button>
            {/* The active tab shows its "i"; the words are in lib/help.ts under tab:<name>. */}
            {tab === t && <span className="pr-2"><InfoTip entry={helpForTab(t)} /></span>}
          </div>
        ))}
      </div>

      {tab === 'Overview' && <CountriesTab project={p} editable={editable} reload={reload} security={security} />}
      {tab === 'Marketplace' && me?.features?.web.marketplace === true && <MarketplaceTab key={p.id} projectId={p.id} editable={editable} openOverview={() => setTab('Overview')} />}
      {tab === 'Vendors & links' && <VendorsTab project={p} editable={editable} reload={reload} />}
      {tab === 'Vendor unique links' && <UniqueLinksTab key={p.id} project={p} editable={editable} />}
      {tab === 'Client unique links' && <ClientLinksTab key={p.id} project={p} editable={editable} />}
      {tab === 'Quotas & monitor' && (
        <div className="space-y-8">
          <nav className="flex flex-wrap gap-2 text-xs" aria-label="On this tab">
            <a href="#quotas" className="chip bg-sunken text-ink hover:bg-brand/10">Quota cells</a>
            <a href="#monitor" className="chip bg-sunken text-ink hover:bg-brand/10">Field dates, autopilot and alerts</a>
          </nav>
          <section id="quotas" className="scroll-mt-24"><QuotasTab key={p.id} project={p} editable={editable} /></section>
          <section id="monitor" className="scroll-mt-24"><MonitorTab key={p.id} project={p} editable={editable} reload={reload} /></section>
        </div>
      )}
      {tab === 'SampAudience' && <SampleonTab key={p.id} project={p} editable={editable} />}
      {tab === 'Redirects' && <RedirectsTab project={p} editable={editable} reload={reload} />}
      {tab === 'QA studio' && <QaStudio project={p} />}
      {tab === 'Respondents' && <SessionsTab project={p} editable={editable} />}
      {tab === 'Gate & security' && <SecurityTab key={p.id} project={p} editable={editable} reload={reload} />}
      {tab === 'Reconcile & invoice' && <FinanceTab key={p.id} project={p} editable={editable} reload={reload} />}
      {tab === 'Respondent pages' && <RespondentPagesTab key={p.id} project={p} editable={editable} />}
      {tab === 'Files & requests' && <FilesTab project={p} editable={editable} />}
      {tab === 'Team' && hasFeature(me, 'collaboration') && <TeamTab key={p.id} project={p} editable={editable} reload={reload} />}
      {tab === 'History' && <HistoryTab key={p.id} project={p} editable={editable} reload={reload} />}
      {tab === 'Answers' && <AnswersView projectId={p.id} projectCode={p.projectCode} />}
    </>
  );
}
