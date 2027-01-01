'use client';
import clsx from 'clsx';
import {
  Activity, BadgeCheck, CalendarClock, CheckCircle2, CircleDashed, Cookie, Copy, Fingerprint, Flag, Globe2, Languages, Lock, MapPin, MonitorSmartphone,
  PauseCircle, PlayCircle, ReceiptText, RotateCcw, ScanFace, ShieldCheck, Sparkles, Timer, Users, Wifi, XCircle, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { logoSrc } from '@/components/parties/logo';
import { PROJECT_STATUS_STYLE } from '@/lib/project-status';
import { CountUp } from './look';

/**
 * Building blocks of the story dashboards (client, vendor, project, home; docs/STORY_DASHBOARDS.md).
 * Charts are small inline SVGs drawn from the numbers the API returns: no chart library, no images.
 * They animate in once when they reach the screen (CSS only) and hold still for Essential motion.
 */


/** Marks the element data-on the first time it scrolls into view, then stops watching: charts draw once and stay. */
function useSeenOnce<T extends Element>(ref: React.RefObject<T | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { el.setAttribute('data-on', ''); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.setAttribute('data-on', ''); io.disconnect(); } }, { rootMargin: '40px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
}

export interface Totals { clicks: number; completes: number; terminates: number; quotaFull: number; quality: number; drops: number; started: number; approved: number; rejected: number; pending: number; revenue: number; payout: number }
export interface Quality { score: number | null; band: string | null; clean: number | null; acceptance: number | null; conversion: number | null; decided: number; minClicks: number }
export interface Security { score: number | null; projects: number; scope: string; checks: { key: string; on: number; of: number }[] }
export interface Week { week: string; clicks: number; completes: number; quality: number; clean: number | null }
export interface Milestone { at: string; kind: string; title: string; projectId: string; project: string }
export interface ProjectRow {
  id: string; code: string; name: string; status: string; category: string; manager: { id: string; name: string }; sales: { id: string; name: string } | null;
  fieldStartAt: string | null; fieldEndAt: string | null; createdAt: string; closedAt: string | null; target: number; completes: number; progress: number | null; overdue: boolean;
  markets: string[]; currency: string | null; openTasks: number; quality: number | null; clicks: number; security: number | null;
}

export const pctText = (v: number | null | undefined, digits = 0) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(digits)}%`);
export const fmt = (n: number) => n.toLocaleString();
export const dateText = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

/** The logo when there is one (never stretched), otherwise the initials on the section colours. */
export function PartyAvatar({ name, logoUrl, size = 'md', className }: { name: string; logoUrl?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
  // Logos from the API are relative to /api/v1: logoSrc joins them to the API address (a bare path broke the picture).
  const src = logoSrc(logoUrl);
  const [failed, setFailed] = useState<string | null>(null);
  const show = !!src && failed !== src;
  return (
    <span className={clsx('party-avatar', `pa-${size}`, show && 'has-logo', className)} translate="no">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {show ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} /> : <b>{initials}</b>}
    </span>
  );
}

/** A score from 0 to 100 as a ring that fills when it comes into view. */
export function ScoreRing({ value, label, sub, icon: Icon = BadgeCheck, tone = 'brand', size = 132 }: { value: number | null; label: string; sub?: ReactNode; icon?: LucideIcon; tone?: 'brand' | 'ok' | 'warn' | 'bad' | 'auto'; size?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useSeenOnce(ref);
  const id = useId();
  const r = 52, c = 2 * Math.PI * r;
  const v = value ?? 0;
  const t = tone === 'auto' ? (value === null ? 'brand' : value >= 85 ? 'ok' : value >= 65 ? 'warn' : 'bad') : tone;
  return (
    <div ref={ref} className={clsx('score-ring', `sr-${t}`)} style={{ width: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${label}: ${value === null ? 'not enough data yet' : `${value} out of 100`}`}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="sr-a" /><stop offset="1" className="sr-b" /></linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} className="sr-track" />
        <circle cx="60" cy="60" r={r} className="sr-fill" stroke={`url(#g${id})`} strokeDasharray={c} style={{ ['--off' as string]: `${c * (1 - v / 100)}`, ['--full' as string]: `${c}` }} transform="rotate(-90 60 60)" />
      </svg>
      <div className="sr-mid">
        <Icon className="sr-icon" aria-hidden />
        <b>{value === null ? '–' : value}</b>
      </div>
      <div className="sr-label">{label}</div>
      {sub && <div className="sr-sub">{sub}</div>}
    </div>
  );
}

/** Weekly clicks (bars), completes (bars inside) and the clean-traffic line, last 12 weeks. */
export function TrendChart({ weeks, height = 170 }: { weeks: Week[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useSeenOnce(ref);
  const id = useId();
  const W = 600, H = height, pad = 24, n = Math.max(weeks.length, 1);
  const max = Math.max(1, ...weeks.map((w) => w.clicks));
  const bw = (W - pad * 2) / n;
  const y = (v: number) => H - 22 - (v / max) * (H - 40);
  const yc = (v: number) => H - 22 - ((v - 50) / 50) * (H - 40);
  const pts = weeks.map((w, i) => (w.clean === null ? null : [pad + bw * i + bw / 2, yc(Math.max(50, w.clean))] as const)).filter(Boolean) as (readonly [number, number])[];
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const empty = weeks.every((w) => !w.clicks);
  return (
    <div ref={ref} className="trend-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Clicks, completes and clean traffic per week for the last 12 weeks">
        <defs>
          <linearGradient id={`c${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="tc-a" /><stop offset="1" className="tc-b" /></linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={pad} x2={W - pad} y1={y(max * f)} y2={y(max * f)} className="tc-grid" />)}
        {weeks.map((w, i) => (
          <g key={w.week} style={{ ['--i' as string]: i }}>
            <title>{`Week of ${dateText(w.week)}: ${w.clicks} clicks, ${w.completes} completes${w.clean === null ? '' : `, ${w.clean}% clean`}`}</title>
            <rect x={pad + bw * i + bw * 0.18} width={bw * 0.64} y={y(w.clicks)} height={Math.max(0, H - 22 - y(w.clicks))} rx="4" className="tc-click" />
            <rect x={pad + bw * i + bw * 0.3} width={bw * 0.4} y={y(w.completes)} height={Math.max(0, H - 22 - y(w.completes))} rx="3" fill={`url(#c${id})`} className="tc-comp" />
            {(i % 2 === 0 || n < 8) && <text x={pad + bw * i + bw / 2} y={H - 6} className="tc-axis">{new Date(w.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</text>}
          </g>
        ))}
        {line && <path d={line} className="tc-line" pathLength={1} />}
      </svg>
      {empty && <div className="tc-empty">No respondent traffic in the last 12 weeks.</div>}
      <div className="tc-legend"><span><i className="lg-click" />Clicks</span><span><i className="lg-comp" />Completes</span><span><i className="lg-line" />Clean traffic (50–100%)</span></div>
    </div>
  );
}

const STATUS_ORDER = ['LIVE', 'TEST', 'HOLD', 'DRAFT', 'CLOSED', 'INVOICED'];
const STATUS_VAR: Record<string, string> = { LIVE: '--st-live', TEST: '--st-test', HOLD: '--st-hold', DRAFT: '--st-draft', CLOSED: '--st-closed', INVOICED: '--st-invoiced' };

/** Projects by status as a donut with a legend; each slice links to the filtered list when `href` is given. */
export function StatusDonut({ counts, href }: { counts: Record<string, number>; href?: (status: string) => string }) {
  const ref = useRef<HTMLDivElement>(null);
  useSeenOnce(ref);
  const total = STATUS_ORDER.reduce((a, s) => a + (counts[s] ?? 0), 0);
  const r = 46, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div ref={ref} className="status-donut">
      <svg viewBox="0 0 120 120" role="img" aria-label={`${total} projects by status`}>
        <circle cx="60" cy="60" r={r} className="sd-track" />
        {STATUS_ORDER.map((s) => {
          const n = counts[s] ?? 0;
          if (!n) return null;
          const len = (n / total) * c;
          const el = <circle key={s} cx="60" cy="60" r={r} className="sd-slice" stroke={`rgb(var(${STATUS_VAR[s]}))`} strokeDasharray={`${Math.max(0, len - 2)} ${c}`} strokeDashoffset={-acc} transform="rotate(-90 60 60)" />;
          acc += len;
          return el;
        })}
        <text x="60" y="58" className="sd-total">{total}</text>
        <text x="60" y="74" className="sd-cap">projects</text>
      </svg>
      <ul>
        {STATUS_ORDER.map((s) => {
          const body = <><i style={{ background: `rgb(var(${STATUS_VAR[s]}))` }} />{PROJECT_STATUS_STYLE[s]!.label}<b>{counts[s] ?? 0}</b></>;
          return <li key={s}>{href ? <Link href={href(s)}>{body}</Link> : <span>{body}</span>}</li>;
        })}
      </ul>
    </div>
  );
}

/** A bar that fills to `value` (0-1) when it comes into view. */
export function Progress({ value, tone = 'brand', label, className }: { value: number | null; tone?: 'brand' | 'ok' | 'warn' | 'bad'; label?: string; className?: string }) {
  return (
    <span className={clsx('story-bar', `sb-${tone}`, className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === null ? undefined : Math.round(value * 100)} aria-label={label}>
      <i style={{ ['--w' as string]: `${Math.round((value ?? 0) * 100)}%` }} />
    </span>
  );
}

export function StatusPill({ status }: { status: string }) {
  const st = PROJECT_STATUS_STYLE[status];
  return <span className={clsx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold', st?.chip)}><i className={clsx('h-1.5 w-1.5 rounded-full', st?.dot)} />{st?.label ?? status}</span>;
}

/** A dashboard card with an icon, a title and optional actions. */
export function StoryCard({ title, icon: Icon, actions, children, className, hint, id }: { title: ReactNode; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; className?: string; hint?: ReactNode; id?: string }) {
  return (
    <section id={id} className={clsx('story-card', className)}>
      <header>
        <h2>{Icon && <span className="sc-ic"><Icon className="h-4 w-4" aria-hidden /></span>}{title}</h2>
        {actions}
      </header>
      {hint && <p className="sc-hint">{hint}</p>}
      {children}
    </section>
  );
}

/** A number tile: icon, value, label and an optional note or bar. */
export function Stat({ icon: Icon, label, value, note, bar, tone = 'brand', href }: { icon: LucideIcon; label: string; value: ReactNode; note?: ReactNode; bar?: number | null; tone?: 'brand' | 'ok' | 'warn' | 'bad' | 'info'; href?: string }) {
  const body = (
    <>
      <span className={clsx('st-ic', `si-${tone}`)}><Icon className="h-4 w-4" aria-hidden /></span>
      <span className="st-val">{typeof value === 'string' || typeof value === 'number' ? <CountUp text={String(value)} /> : value}</span>
      <span className="st-lab">{label}</span>
      {note && <span className="st-note">{note}</span>}
      {bar !== undefined && <Progress value={bar} tone={tone === 'info' ? 'brand' : tone} label={label} className="mt-auto" />}
    </>
  );
  return href ? <Link href={href} className="story-stat lift">{body}</Link> : <div className="story-stat">{body}</div>;
}

const MILESTONE_ICON: Record<string, LucideIcon> = { create: Sparkles, clone: Copy, test: CircleDashed, live: PlayCircle, hold: PauseCircle, closed: Flag, invoiced: ReceiptText, draft: RotateCcw, cancel: XCircle, reconcile: CheckCircle2, restore: RotateCcw, issued: ReceiptText, paid: BadgeCheck };

/** Real milestones (status changes, reconciliations, invoices) newest first. */
export function Timeline({ items, showProject = true }: { items: Milestone[]; showProject?: boolean }) {
  if (!items.length) return <p className="text-sm text-muted">No milestones yet. Status changes, reconciliations and invoices show here as they happen.</p>;
  return (
    <ol className="story-timeline">
      {items.map((m, i) => {
        const Icon = MILESTONE_ICON[m.kind] ?? Activity;
        return (
          <li key={`${m.at}-${i}`} data-kind={m.kind} style={{ ['--i' as string]: i }}>
            <span className="tl-dot"><Icon className="h-3.5 w-3.5" aria-hidden /></span>
            <div className="min-w-0">
              <div className="text-sm font-medium">{m.title}</div>
              <div className="truncate text-xs text-muted">{dateText(m.at)}{showProject && m.project ? <> · <Link className="hover:text-brand hover:underline" href={`/projects/${m.projectId}`}>{m.project}</Link></> : null}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Names, icons and one line on what each respondent protection does. */
export const PROTECTION_INFO: Record<string, { label: string; icon: LucideIcon; text: string }> = {
  geolocation: { label: 'Geolocation', icon: MapPin, text: 'Respondent is in the market country' },
  browserFingerprinting: { label: 'Browser fingerprint', icon: Fingerprint, text: 'Same browser cannot enter twice' },
  captcha: { label: 'Captcha', icon: ScanFace, text: 'A human check before the survey' },
  duplicateDetection: { label: 'Duplicate detection', icon: Copy, text: 'Repeat respondent IDs are stopped' },
  browserLanguage: { label: 'Browser language', icon: Languages, text: 'Browser language fits the market' },
  timezoneTracking: { label: 'Time zone', icon: Timer, text: 'Device time zone fits the market' },
  torDetection: { label: 'TOR detection', icon: Lock, text: 'Anonymous TOR traffic is refused' },
  cookieValidation: { label: 'Cookie check', icon: Cookie, text: 'A returning browser is recognised' },
  proxyDetection: { label: 'Proxy and VPN', icon: Wifi, text: 'Proxies, VPNs and data centres refused' },
  automationDetection: { label: 'Bot detection', icon: MonitorSmartphone, text: 'Automated browsers are refused' },
  crossProjectDuplicates: { label: 'Cross-project duplicates', icon: Users, text: 'Same person across your projects' },
  oneOpenPerIp: { label: 'One open session per IP', icon: Globe2, text: 'No extra tabs from one network' },
  oneEntryPerBrowser: { label: 'One entry per device', icon: ShieldCheck, text: 'One entry per browser and device' },
};

/** Each protection with how many of the projects have it on. */
export function SecurityChecks({ security, projectHref }: { security: Security; projectHref?: string }) {
  if (!security.projects) return <p className="text-sm text-muted">No projects yet, so there is nothing to check.</p>;
  return (
    <ul className="sec-checks">
      {security.checks.map((c) => {
        const info = PROTECTION_INFO[c.key] ?? { label: c.key, icon: ShieldCheck, text: '' };
        const full = c.on === c.of, none = c.on === 0;
        return (
          <li key={c.key} data-state={full ? 'on' : none ? 'off' : 'part'} title={info.text}>
            <span className="sc-state">{full ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : none ? <XCircle className="h-4 w-4" aria-hidden /> : <CircleDashed className="h-4 w-4" aria-hidden />}</span>
            <info.icon className="h-4 w-4 shrink-0 text-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{info.label}</span>
            <span className="text-xs font-semibold tabular-nums">{security.projects > 1 ? `${c.on}/${c.of}` : full ? 'On' : 'Off'}</span>
          </li>
        );
      })}
      {projectHref && <li className="sec-more"><Link href={projectHref} className="text-xs font-medium text-brand hover:underline">Change in Gate &amp; security</Link></li>}
    </ul>
  );
}

/** Clicks split by outcome as one stacked bar with a legend. */
export function OutcomeBar({ t }: { t: Totals }) {
  const parts = [
    { k: 'Completes', v: t.completes, c: 'rgb(var(--st-live))' },
    { k: 'Terminates', v: t.terminates, c: 'rgb(var(--st-test))' },
    { k: 'Quota full', v: t.quotaFull, c: 'rgb(var(--st-invoiced))' },
    { k: 'Quality, duplicate, security', v: t.quality, c: 'rgb(var(--st-closed))' },
    { k: 'Dropped or error', v: t.drops, c: 'rgb(var(--st-hold))' },
    { k: 'In progress', v: t.started, c: 'rgb(var(--st-draft))' },
  ];
  const total = Math.max(1, t.clicks);
  return (
    <div className="outcome-bar">
      <div className="ob-track" role="img" aria-label={parts.map((p) => `${p.k} ${p.v}`).join(', ')}>
        {parts.map((p, i) => p.v ? <i key={p.k} style={{ width: `${(p.v / total) * 100}%`, background: p.c, ['--i' as string]: i }} title={`${p.k}: ${p.v}`} /> : null)}
      </div>
      <ul>{parts.map((p) => <li key={p.k}><i style={{ background: p.c }} />{p.k}<b>{fmt(p.v)}</b></li>)}</ul>
    </div>
  );
}

export const DeadlineIcon = CalendarClock;
