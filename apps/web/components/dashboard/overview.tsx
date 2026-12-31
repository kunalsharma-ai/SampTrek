'use client';
import clsx from 'clsx';
import { ArrowDownRight, ArrowUpRight, Building2, CheckCircle2, FlaskConical, FolderKanban, Minus, PauseCircle, PlayCircle, Truck, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { CountUp } from '@/components/motion';

type Trend = number | null;
export interface SnapshotPeriod {
  id: 'today' | 'yesterday' | 'week' | 'month';
  label: string;
  from: string;
  to: string;
  compare: string;
  clicks: number;
  completes: number;
  conversion: number | null;
  revenue: number;
  cost: number;
  profit: number;
  missing: string[];
  trend: { clicks: Trend; completes: Trend; revenue: Trend };
}
export interface DayPoint { key: string; clicks: number; completes: number }
export interface Snapshot {
  currency: string;
  projects: { all: number; live: number; test: number; hold: number; closed: number; draft: number; invoiced: number };
  clients: { total: number; active: number };
  vendors: { total: number; active: number };
  periods: SnapshotPeriod[];
}

const num = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const amt = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const short = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

function Change({ value, label }: { value: Trend; label: string }) {
  if (value == null) return null;
  const Icon = value > 0 ? ArrowUpRight : value < 0 ? ArrowDownRight : Minus;
  return (
    <span className={clsx('inline-flex items-center text-[11px] font-medium', value > 0 ? 'text-ok' : value < 0 ? 'text-bad' : 'text-muted')} title={`${value > 0 ? '+' : ''}${value}% ${label}`}>
      <Icon className="h-3 w-3" aria-hidden />{Math.abs(value)}%
      <span className="sr-only"> {value > 0 ? 'up' : value < 0 ? 'down' : 'no change'} {label}</span>
    </span>
  );
}

/** A line of the last days, drawn once when it appears. Values only; the numbers themselves are written next to it. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  const id = useId().replace(/:/g, '');
  if (values.length < 2) return null;
  const max = Math.max(...values, 1), w = 120, h = 38;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - (v / max) * (h - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <defs><linearGradient id={`sg${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--t1)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--t1)" stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#sg${id})`} />
      <path className="l" d={line} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** One number on the dashboard, with its icon and either a share bar (of all projects) or a line of the last days. */
function Kpi({ href, label, value, sub, icon: Icon, tone, share, hot, line, className }: {
  href: string; label: string; value: number; sub?: string; icon: LucideIcon; tone: string; share?: number; hot?: boolean; line?: { values: number[]; label: string }; className?: string;
}) {
  return (
    <Link href={href} className={clsx('kpi group', tone, hot && 'hot', className)}>
      <span className="flex items-start justify-between gap-2">
        <span className="ki"><Icon className="h-5 w-5" aria-hidden /></span>
        {share != null && <span className="kshare rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold tabular-nums text-muted" aria-label={`${share}% of the total`}>{share}%</span>}
      </span>
      <span className={clsx('block font-bold leading-none tabular-nums', hot ? 'text-4xl' : 'text-2xl')}><CountUp value={value} format={(n) => num.format(n)} /></span>
      <span className="block truncate text-sm font-semibold">{label}</span>
      {sub && <span className="block truncate text-[11px] text-muted">{sub}</span>}
      {line && line.values.length > 1 ? <Sparkline values={line.values} label={line.label} /> : share != null && <span className="kbar" aria-hidden><i style={{ width: `${Math.max(2, share)}%` }} /></span>}
    </Link>
  );
}

const pct = (part: number, all: number) => (all ? Math.round((part / all) * 100) : 0);

/**
 * The dashboard's simple overview: how many projects in each state, how many clients and vendors, and
 * clicks / completes / revenue for today, yesterday, the last 7 days and this month. Everything links to
 * the list or report behind it. `days` are the daily clicks and completes of the last weeks (GET /dashboard/series),
 * used only for the small lines. Detailed charts live below it (see app/(app)/page.tsx).
 */
export function Overview({ s, days }: { s: Snapshot; days?: DayPoint[] }) {
  const p = s.projects;
  const last14 = (days ?? []).slice(-14);
  const lineFor = (from: string, to: string, k: 'clicks' | 'completes') => (days ?? []).filter((d) => d.key >= from && d.key <= to).map((d) => d[k]);
  return (
    <div className="stagger space-y-4" data-tour="overview">
      <section aria-labelledby="ov-projects">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h2 id="ov-projects" className="text-sm font-semibold">Projects, clients and vendors</h2>
          <Link href="/projects" className="text-xs text-brand hover:underline">All projects</Link>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Kpi href="/projects?status=LIVE" label="Live projects" value={p.live} sub={`${num.format(p.all)} ${p.all === 1 ? 'project' : 'projects'} in all · ${pct(p.live, p.all)}% live`} icon={PlayCircle} tone="tone-violet" hot share={pct(p.live, p.all)}
            className="col-span-2 sm:col-span-3 lg:col-span-2 lg:row-span-2 lg:min-h-[276px]"
            line={last14.length > 1 ? { values: last14.map((d) => d.completes), label: `Completes per day, last ${last14.length} days: ${last14.map((d) => d.completes).join(', ')}` } : undefined} />
          <Kpi href="/projects?status=TEST" label="Test" value={p.test} sub="Checking before going live" icon={FlaskConical} tone="tone-cyan" share={pct(p.test, p.all)} />
          <Kpi href="/projects?status=HOLD" label="On hold" value={p.hold} sub="Paused, links closed" icon={PauseCircle} tone="tone-amber" share={pct(p.hold, p.all)} />
          <Kpi href="/projects?status=CLOSED" label="Closed" value={p.closed} sub={p.invoiced ? `${num.format(p.invoiced)} invoiced` : 'Field finished'} icon={CheckCircle2} tone="tone-red" share={pct(p.closed, p.all)} />
          <Kpi href="/projects" label="All projects" value={p.all} sub={[p.draft && `${num.format(p.draft)} draft`, p.invoiced && `${num.format(p.invoiced)} invoiced`].filter(Boolean).join(' · ') || 'Every status'} icon={FolderKanban} tone="tone-green" />
          <Kpi href="/clients" label="Clients" value={s.clients.total} sub={`${num.format(s.clients.active)} active`} icon={Building2} tone="tone-blue" share={pct(s.clients.active, s.clients.total)} />
          <Kpi href="/vendors" label="Vendors" value={s.vendors.total} sub={`${num.format(s.vendors.active)} active`} icon={Truck} tone="tone-pink" share={pct(s.vendors.active, s.vendors.total)} />
        </div>
        {last14.length > 1 && <p className="mt-1 text-[11px] text-muted">The line in the first tile shows completes per day over the last {last14.length} days (UTC, live traffic).</p>}
      </section>

      <section className="card p-4" aria-labelledby="ov-traffic">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ov-traffic" className="text-sm font-semibold">Clicks, completes and revenue</h2>
          <span className="text-xs text-muted">Live traffic only · days in UTC · money in {s.currency}</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {s.periods.map((w) => (
            <Link
              key={w.id}
              href={`/reports?from=${w.from}&to=${w.to}`}
              className="lift period-card flex min-w-0 flex-col rounded-2xl border border-line bg-panel p-4 hover:border-brand/50"
              aria-label={`${w.label}: ${num.format(w.clicks)} clicks, ${num.format(w.completes)} completes, ${s.currency} ${amt.format(w.revenue)} revenue. Open the report`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold">{w.label}</span>
                <span className="text-[11px] text-muted">{w.from === w.to ? short(w.from) : `${short(w.from)} – ${short(w.to)}`}</span>
              </div>
              <dl className="mt-2 grid grid-cols-3 gap-2">
                <div className="min-w-0">
                  <dt className="text-[11px] text-muted">Clicks</dt>
                  <dd className="truncate text-lg font-bold tabular-nums"><CountUp value={w.clicks} format={(n) => num.format(n)} /></dd>
                  <dd><Change value={w.trend.clicks} label={w.compare} /></dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] text-muted">Completes</dt>
                  <dd className="truncate text-lg font-bold tabular-nums text-ok"><CountUp value={w.completes} format={(n) => num.format(n)} /></dd>
                  <dd><Change value={w.trend.completes} label={w.compare} /></dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[11px] text-muted">Revenue</dt>
                  <dd className="truncate text-lg font-bold tabular-nums" title={`${s.currency} ${amt.format(w.revenue)}`}><CountUp value={w.revenue} format={(n) => amt.format(n)} /></dd>
                  <dd><Change value={w.trend.revenue} label={w.compare} /></dd>
                </div>
              </dl>
              {w.from !== w.to && lineFor(w.from, w.to, 'completes').length > 1 && (
                <div className="tone-green mt-1" style={{ ['--t1' as string]: 'rgb(var(--ok))' }}>
                  <Sparkline values={lineFor(w.from, w.to, 'completes')} label={`Completes per day, ${w.label.toLowerCase()}`} />
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 border-t border-line pt-2 text-[11px] tabular-nums text-muted">
                <span>Conversion <b className="font-semibold text-ink">{w.conversion == null ? '–' : `${w.conversion}%`}</b></span>
                <span>Cost <b className="font-semibold text-ink">{amt.format(w.cost)}</b></span>
                <span>Profit <b className={clsx('font-semibold', w.profit < 0 ? 'text-bad' : 'text-ink')}>{amt.format(w.profit)}</b></span>
              </div>
              {w.missing.length > 0 && <span className="mt-1 text-[11px] text-warn">No exchange rate for {w.missing.join(', ')}: left out of money</span>}
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
