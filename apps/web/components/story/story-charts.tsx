'use client';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, CircleDashed, FileEdit, Flag, LayoutGrid, PauseCircle, PlayCircle, ReceiptText, Table2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CountUp } from './look';
import { dateText, fmt, PartyAvatar, Progress, StatusPill, type ProjectRow, type Totals, type Week } from './story-ui';

/**
 * More ways to see the same real numbers (Kunal 2026-12-31: charts, diagrams and tables, not only cards):
 * status strip, respondent funnel, share donut, weekly heatmap, conversion gauge, radial market bars, and a
 * sortable project table. All draw once when first seen and are still for reduced motion.
 */

function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { el.setAttribute('data-on', ''); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { el.setAttribute('data-on', ''); io.disconnect(); } }, { rootMargin: '40px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

const STATUS: { key: string; label: string; icon: LucideIcon; note: string }[] = [
  { key: 'LIVE', label: 'Live', icon: PlayCircle, note: 'In field now' },
  { key: 'TEST', label: 'Test', icon: CircleDashed, note: 'Checking before live' },
  { key: 'HOLD', label: 'On hold', icon: PauseCircle, note: 'Paused, links closed' },
  { key: 'DRAFT', label: 'Draft', icon: FileEdit, note: 'Being set up' },
  { key: 'CLOSED', label: 'Closed', icon: Flag, note: 'Field finished' },
  { key: 'INVOICED', label: 'Invoiced', icon: ReceiptText, note: 'Billed to client' },
];

/** Big tiles for how many projects are live, test, on hold, draft, closed and invoiced, with their share. */
export function StatusStrip({ counts, href }: { counts: Record<string, number>; href?: (s: string) => string }) {
  const ref = useSeen<HTMLDivElement>();
  const total = STATUS.reduce((a, s) => a + (counts[s.key] ?? 0), 0);
  return (
    <div ref={ref} className="status-strip" role="list" aria-label="Projects by status">
      {STATUS.map((s, i) => {
        const n = counts[s.key] ?? 0;
        const share = total ? n / total : 0;
        const body = (
          <>
            <span className="ss-ic"><s.icon className="h-4 w-4" aria-hidden /></span>
            <span className="ss-n"><CountUp text={String(n)} /></span>
            <span className="ss-l">{s.label}</span>
            <span className="ss-note">{s.note}</span>
            <span className="ss-bar" aria-hidden><i style={{ ['--w' as string]: `${Math.round(share * 100)}%` }} /></span>
            <span className="ss-pct">{total ? `${Math.round(share * 100)}% of ${total}` : 'No projects'}</span>
          </>
        );
        return href && n ? (
          <Link key={s.key} role="listitem" href={href(s.key)} className="ss-tile" data-status={s.key} style={{ ['--i' as string]: i }}>{body}</Link>
        ) : (
          <div key={s.key} role="listitem" className="ss-tile" data-status={s.key} style={{ ['--i' as string]: i }}>{body}</div>
        );
      })}
    </div>
  );
}

/** Funnel diagram: clicks → reached the survey → completes → approved by the client. */
export function Funnel({ t }: { t: Totals }) {
  const ref = useSeen<HTMLDivElement>();
  const reached = t.completes + t.terminates + t.quotaFull + t.started + t.drops;
  const steps = [
    { label: 'Clicks', v: t.clicks, note: 'Every entry, test traffic left out' },
    { label: 'Passed the gate', v: Math.max(0, t.clicks - t.quality), note: 'Not stopped for quality, duplicate or security' },
    { label: 'Reached the survey', v: reached, note: 'Completed, screened out, quota full, in progress or dropped' },
    { label: 'Completes', v: t.completes, note: 'Finished the survey' },
    { label: 'Approved', v: t.approved, note: `${fmt(t.pending)} still waiting for the client` },
  ];
  const max = Math.max(1, steps[0].v);
  if (!t.clicks) return <p className="text-sm text-muted">No respondents yet. The funnel fills in once traffic arrives.</p>;
  return (
    <div ref={ref} className="funnel">
      {steps.map((s, i) => {
        const w = Math.max(0.08, s.v / max);
        const prev = i ? steps[i - 1].v : null;
        return (
          <div key={s.label} className="fn-row" style={{ ['--i' as string]: i }}>
            <div className="fn-bar" style={{ ['--w' as string]: `${(w * 100).toFixed(1)}%` }}><span><b><CountUp text={fmt(s.v)} /></b> {s.label}</span></div>
            <div className="fn-side">{prev ? <><b>{prev ? `${Math.round((s.v / Math.max(1, prev)) * 100)}%` : ''}</b> of the step before</> : <b>100%</b>}<small>{s.note}</small></div>
          </div>
        );
      })}
    </div>
  );
}

const SHARE_COLORS = ['var(--fx-a, rgb(var(--brand)))', 'var(--fx-b, rgb(var(--accent2)))', 'rgb(var(--accent3, var(--brand)))', '#0ea5e9', '#f97316', '#10b981', '#ec4899', '#8b5cf6'];

/** Donut of shares (completes per vendor, per client…), with a legend that shows value and percent. */
export function ShareDonut({ items, unit, empty }: { items: { label: string; value: number; logoUrl?: string | null; href?: string }[]; unit: string; empty: string }) {
  const ref = useSeen<HTMLDivElement>();
  const list = items.filter((x) => x.value > 0).sort((a, b) => b.value - a.value).slice(0, 8);
  const total = list.reduce((a, x) => a + x.value, 0);
  if (!total) return <p className="text-sm text-muted">{empty}</p>;
  const r = 52, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div ref={ref} className="share-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={`Share of ${unit}`}>
        <circle cx="70" cy="70" r={r} className="sd-track" />
        {list.map((x, i) => {
          const len = (x.value / total) * c;
          const el = <circle key={x.label} cx="70" cy="70" r={r} className="sd-arc" style={{ stroke: SHARE_COLORS[i % SHARE_COLORS.length], strokeDasharray: `${Math.max(0, len - 2)} ${c}`, strokeDashoffset: -acc, ['--i' as string]: i }} />;
          acc += len;
          return el;
        })}
        <text x="70" y="66" className="sd-n">{fmt(total)}</text>
        <text x="70" y="84" className="sd-u">{unit}</text>
      </svg>
      <ul>
        {list.map((x, i) => {
          const inner = <><i style={{ background: SHARE_COLORS[i % SHARE_COLORS.length] }} /><span className="truncate" translate="no">{x.label}</span><b>{fmt(x.value)}</b><small>{Math.round((x.value / total) * 100)}%</small></>;
          return <li key={x.label}>{x.href ? <Link href={x.href}>{inner}</Link> : <div>{inner}</div>}</li>;
        })}
      </ul>
    </div>
  );
}

/** 12 weeks as a heat strip: darker = more clicks; completes written in each cell. */
export function HeatStrip({ weeks }: { weeks: Week[] }) {
  const ref = useSeen<HTMLDivElement>();
  const max = Math.max(1, ...weeks.map((w) => w.clicks));
  if (!weeks.length) return null;
  return (
    <div ref={ref} className="heat-strip">
      <div className="hs-cells">
        {weeks.map((w, i) => (
          <div key={w.week} className="hs-cell" style={{ ['--h' as string]: (w.clicks / max).toFixed(3), ['--i' as string]: i }} title={`Week of ${dateText(w.week)}: ${fmt(w.clicks)} clicks, ${fmt(w.completes)} completes`}>
            <b>{w.completes || ''}</b>
          </div>
        ))}
      </div>
      <div className="hs-axis"><span>{dateText(weeks[0].week)}</span><span>Darker = more clicks · number = completes</span><span>{dateText(weeks[weeks.length - 1].week)}</span></div>
    </div>
  );
}

/** Half-circle gauge for a 0–1 rate (conversion, delivery…). */
export function Gauge({ value, label, sub }: { value: number | null; label: string; sub?: ReactNode }) {
  const ref = useSeen<HTMLDivElement>();
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  const r = 60, len = Math.PI * r;
  return (
    <div ref={ref} className="gauge">
      <svg viewBox="0 0 150 86" role="img" aria-label={`${label}: ${value === null ? 'no data' : `${Math.round(v * 100)}%`}`}>
        <defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" style={{ stopColor: 'var(--fx-a, rgb(var(--brand)))' }} /><stop offset="1" style={{ stopColor: 'var(--fx-b, rgb(var(--accent2)))' }} /></linearGradient></defs>
        <path d="M15 78 A60 60 0 0 1 135 78" className="g-track" />
        <path d="M15 78 A60 60 0 0 1 135 78" className="g-fill" style={{ strokeDasharray: len, ['--off' as string]: len * (1 - v) }} stroke="url(#gg)" />
        <g className="g-needle" style={{ ['--a' as string]: `${-90 + v * 180}deg` }}><line x1="75" y1="78" x2="75" y2="30" /><circle cx="75" cy="78" r="5" /></g>
      </svg>
      <div className="g-val">{value === null ? '–' : <CountUp text={`${Math.round(v * 100)}%`} />}</div>
      <div className="g-lab">{label}</div>
      {sub && <div className="g-sub">{sub}</div>}
    </div>
  );
}

/** Concentric rings, one per market, filled to its completes against target. */
export function RadialBars({ items }: { items: { label: string; value: number | null; note: string }[] }) {
  const ref = useSeen<HTMLDivElement>();
  const list = items.slice(0, 5);
  if (!list.length) return <p className="text-sm text-muted">No markets yet.</p>;
  return (
    <div ref={ref} className="radial-bars">
      <svg viewBox="0 0 160 160" role="img" aria-label="Progress per market">
        {list.map((x, i) => {
          const r = 70 - i * 13, c = 2 * Math.PI * r, v = Math.min(1, x.value ?? 0);
          return (
            <g key={x.label}>
              <circle cx="80" cy="80" r={r} className="rb-track" />
              <circle cx="80" cy="80" r={r} className="rb-fill" style={{ stroke: SHARE_COLORS[i % SHARE_COLORS.length], strokeDasharray: c, ['--off' as string]: c * (1 - v), ['--i' as string]: i }} />
            </g>
          );
        })}
      </svg>
      <ul>{list.map((x, i) => <li key={x.label}><i style={{ background: SHARE_COLORS[i % SHARE_COLORS.length] }} /><span>{x.label}</span><b>{x.value === null ? '–' : `${Math.round(x.value * 100)}%`}</b><small>{x.note}</small></li>)}</ul>
    </div>
  );
}

/** "Cards" or "Table": two ways to read the same project list. */
export function ViewToggle({ view, onChange }: { view: 'cards' | 'table'; onChange: (v: 'cards' | 'table') => void }) {
  return (
    <span className="view-toggle" role="radiogroup" aria-label="View">
      <button type="button" role="radio" aria-checked={view === 'cards'} className={clsx(view === 'cards' && 'on')} onClick={() => onChange('cards')}><LayoutGrid className="h-3.5 w-3.5" aria-hidden />Cards</button>
      <button type="button" role="radio" aria-checked={view === 'table'} className={clsx(view === 'table' && 'on')} onClick={() => onChange('table')}><Table2 className="h-3.5 w-3.5" aria-hidden />Table</button>
    </span>
  );
}

type SortKey = 'code' | 'status' | 'progress' | 'completes' | 'quality' | 'security' | 'fieldEndAt';
/** Sortable table of projects with progress bars and score badges. */
export function ProjectTable({ rows }: { rows: ProjectRow[] }) {
  const [sort, setSort] = useState<{ k: SortKey; up: boolean }>({ k: 'progress', up: false });
  const val = (r: ProjectRow): number | string => {
    switch (sort.k) {
      case 'code': return r.code; case 'status': return r.status; case 'progress': return r.progress ?? -1; case 'completes': return r.completes;
      case 'quality': return r.quality ?? -1; case 'security': return r.security ?? -1; case 'fieldEndAt': return r.fieldEndAt ?? '9999';
    }
  };
  const list = [...rows].sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (sort.up ? 1 : -1); });
  const Th = ({ k, children, className }: { k: SortKey; children: ReactNode; className?: string }) => (
    <th className={className} aria-sort={sort.k === k ? (sort.up ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={() => setSort({ k, up: sort.k === k ? !sort.up : k === 'code' || k === 'fieldEndAt' })}>{children}{sort.k === k && (sort.up ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}</button>
    </th>
  );
  if (!rows.length) return <p className="text-sm text-muted">No projects yet.</p>;
  return (
    <div className="story-table-wrap">
      <table className="story-table">
        <thead><tr><Th k="code">Project</Th><Th k="status">Status</Th><Th k="progress" className="w-40">Progress</Th><Th k="completes" className="text-right">Completes</Th><Th k="quality">Quality</Th><Th k="security">Security</Th><Th k="fieldEndAt">Field ends</Th></tr></thead>
        <tbody>
          {list.map((r, i) => (
            <tr key={r.id} style={{ ['--i' as string]: i }}>
              <td><Link href={`/projects/${r.id}`} className="font-medium hover:text-brand" translate="no">{r.code}</Link><div className="max-w-[260px] truncate text-xs text-muted" translate="no">{r.name}</div></td>
              <td><StatusPill status={r.status} /></td>
              <td><div className="flex items-center gap-2"><Progress value={r.progress} tone={r.overdue ? 'warn' : 'brand'} label={`${r.code} progress`} className="flex-1" /><span className="w-9 text-right text-xs tabular-nums">{r.progress === null ? '–' : `${Math.round(r.progress * 100)}%`}</span></div></td>
              <td className="text-right tabular-nums">{fmt(r.completes)}<span className="text-xs text-muted"> / {fmt(r.target)}</span></td>
              <td><Score v={r.quality} /></td>
              <td><Score v={r.security} /></td>
              <td className={clsx('whitespace-nowrap text-xs', r.overdue ? 'font-semibold text-bad' : 'text-muted')}>{r.fieldEndAt ? dateText(r.fieldEndAt) : '–'}{r.overdue ? ' · late' : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Score({ v }: { v: number | null }) {
  if (v === null) return <span className="text-xs text-muted">–</span>;
  return <span className={clsx('badge-score', v >= 75 ? 'ok' : v >= 60 ? 'warn' : 'bad')}>{v}</span>;
}

/** Table of vendors for one project or client. */
export function VendorTable({ rows }: { rows: { id: string; name: string; logoUrl: string | null; clicks: number; completes: number; target?: number; conversion: number | null; quality: number | null }[] }) {
  if (!rows.length) return <p className="text-sm text-muted">No vendors yet.</p>;
  return (
    <div className="story-table-wrap">
      <table className="story-table">
        <thead><tr><th>Vendor</th><th className="text-right">Clicks</th><th className="text-right">Completes</th><th className="text-right">IR</th><th>Quality</th></tr></thead>
        <tbody>
          {rows.map((v, i) => (
            <tr key={v.id} style={{ ['--i' as string]: i }}>
              <td><Link href={`/vendors/${v.id}`} className="flex items-center gap-2 font-medium hover:text-brand"><PartyAvatar name={v.name} logoUrl={v.logoUrl} size="sm" /><span translate="no">{v.name}</span></Link></td>
              <td className="text-right tabular-nums">{fmt(v.clicks)}</td>
              <td className="text-right tabular-nums">{fmt(v.completes)}{v.target ? <span className="text-xs text-muted"> / {fmt(v.target)}</span> : null}</td>
              <td className="text-right tabular-nums">{v.conversion === null ? '–' : `${Math.round(v.conversion * 100)}%`}</td>
              <td><Score v={v.quality} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


/** Shows the same list as cards or as a table, with a switch above it. */
export function Views({ cards, table }: { cards: ReactNode; table: ReactNode }) {
  const [v, setV] = useState<'cards' | 'table'>('cards');
  return (
    <div>
      <div className="views-bar"><ViewToggle view={v} onChange={setV} /></div>
      <div key={v} className="views-body">{v === 'cards' ? cards : table}</div>
    </div>
  );
}
