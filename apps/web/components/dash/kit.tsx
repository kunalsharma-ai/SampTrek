'use client';
import clsx from 'clsx';
import { Search, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { countryName, flag } from '@/lib/countries';
import '@/app/dash.css';

/**
 * The shared dashboard kit (docs/DASHBOARD_DESIGNS.md). Kunal 2026-12-31: share the technical parts (charts,
 * filters, type, data loading) but never one dashboard template. So this file holds only chart and control
 * pieces; each dashboard (client, vendor, project, home) lays them out in its own way, with its own colours.
 * Charts are inline SVG from real numbers, draw once when they reach the screen and hold still for reduced motion.
 */

/** Sets data-on the first time the element is on screen; CSS starts the entrance animation from that. */
export function useSeen<T extends Element>() {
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

export const nf = (n: number) => n.toLocaleString();
export const money = (currency: string, n: number) => `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const pct = (v: number | null | undefined) => (v === null || v === undefined ? '–' : `${Math.round(v * 100)}%`);
export const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
export const shortDay = (v: string | number | Date) => new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const daysFromNow = (v: string) => Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000);

/** Flag and country name. */
export function Country({ code, short }: { code: string; short?: boolean }) {
  return <span className="dk-country" title={countryName(code)}><span aria-hidden>{flag(code)}</span>{short ? code : countryName(code)}</span>;
}

/** A professional empty state: icon, one line on what will show and why it is empty now. */
export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="dk-empty">
      <span className="dk-empty-ic"><Icon className="h-5 w-5" aria-hidden /></span>
      <b>{title}</b>
      {text && <p>{text}</p>}
      {action}
    </div>
  );
}

/** Half-circle dial for a 0-100 score, with tick marks and a needle. */
export function Dial({ value, label, sub, size = 260 }: { value: number | null; label: string; sub?: ReactNode; size?: number }) {
  const ref = useSeen<HTMLDivElement>();
  const id = useId();
  const v = value ?? 0;
  const r = 100, c = Math.PI * r;
  const angle = -90 + (v / 100) * 180;
  return (
    <div ref={ref} className="dk-dial" style={{ width: size }}>
      <svg viewBox="0 0 240 140" role="img" aria-label={`${label}: ${value === null ? 'not enough data yet' : `${value} of 100`}`}>
        <defs>
          <linearGradient id={`d${id}`} x1="0" x2="1"><stop offset="0" className="dd-a" /><stop offset="0.55" className="dd-b" /><stop offset="1" className="dd-c" /></linearGradient>
        </defs>
        {Array.from({ length: 21 }, (_, i) => {
          const a = Math.PI - (i / 20) * Math.PI;
          const r1 = i % 5 === 0 ? 114 : 117, r2 = 122;
          return <line key={i} x1={120 + r1 * Math.cos(a)} y1={125 - r1 * Math.sin(a)} x2={120 + r2 * Math.cos(a)} y2={125 - r2 * Math.sin(a)} className="dd-tick" />;
        })}
        <path d="M20 125 A100 100 0 0 1 220 125" className="dd-track" />
        <path d="M20 125 A100 100 0 0 1 220 125" className="dd-fill" stroke={`url(#d${id})`} strokeDasharray={c} style={{ ['--off' as string]: `${c * (1 - v / 100)}`, ['--full' as string]: `${c}` }} />
        {value !== null && <g className="dd-needle" style={{ ['--a' as string]: `${angle}deg` }}><line x1="120" y1="125" x2="120" y2="52" /><circle cx="120" cy="125" r="7" /></g>}
      </svg>
      <div className="dd-mid"><b>{value === null ? '–' : value}</b><span>{label}</span></div>
      {sub && <div className="dd-sub">{sub}</div>}
    </div>
  );
}

/** A small ring (0-1) with the number inside. */
export function MiniRing({ value, size = 52, label, tone }: { value: number | null; size?: number; label?: string; tone?: 'ok' | 'warn' | 'bad' | 'a' | 'b' }) {
  const ref = useSeen<HTMLSpanElement>();
  const r = 20, c = 2 * Math.PI * r;
  const t = tone ?? (value === null ? 'a' : value >= 1 ? 'ok' : 'a');
  return (
    <span ref={ref} className={clsx('dk-ring', `dr-${t}`)} style={{ width: size, height: size }} role="img" aria-label={`${label ?? 'Progress'}: ${pct(value)}`}>
      <svg viewBox="0 0 48 48"><circle cx="24" cy="24" r={r} className="dr-track" /><circle cx="24" cy="24" r={r} className="dr-fill" strokeDasharray={c} style={{ ['--off' as string]: `${c * (1 - Math.min(1, value ?? 0))}`, ['--full' as string]: `${c}` }} transform="rotate(-90 24 24)" /></svg>
      <b>{value === null ? '–' : Math.round(value * 100)}</b>
    </span>
  );
}

/** A labelled metric bar with the value on the right; `value` is 0-1, null shows "not enough data". */
export function Meter({ label, value, note, icon: Icon, tone }: { label: string; value: number | null; note?: ReactNode; icon?: LucideIcon; tone?: string }) {
  const ref = useSeen<HTMLDivElement>();
  return (
    <div ref={ref} className={clsx('dk-meter', tone && `dm-${tone}`)}>
      <div className="dm-top">{Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}<span>{label}</span><b>{value === null ? '–' : pct(value)}</b></div>
      <span className="dm-track"><i style={{ ['--w' as string]: `${Math.round(Math.min(1, value ?? 0) * 100)}%` }} /></span>
      {note && <small>{note}</small>}
    </div>
  );
}

/** Target vs delivered as a bullet bar: the band is the target, the bar what was delivered. */
export function Bullet({ value, target, tone }: { value: number; target: number; tone?: string }) {
  const ref = useSeen<HTMLSpanElement>();
  const max = Math.max(target, value, 1);
  return (
    <span ref={ref} className={clsx('dk-bullet', tone && `db-${tone}`)} role="img" aria-label={`${nf(value)} of ${nf(target)}`}>
      <span className="db-band" style={{ width: `${(target / max) * 100}%` }} />
      <i style={{ ['--w' as string]: `${(value / max) * 100}%` }} />
      {target > 0 && <span className="db-mark" style={{ left: `${(target / max) * 100}%` }} />}
    </span>
  );
}

/** Field window from start to end with a "today" marker and the share of the target reached. */
export function WindowStrip({ start, end, progress, compact }: { start: string | null; end: string | null; progress: number | null; compact?: boolean }) {
  if (!start || !end) return <span className="dk-window dw-none">{compact ? 'No field dates' : 'Field dates not set'}</span>;
  const s = new Date(start).getTime(), e = new Date(end).getTime();
  const span = Math.max(1, e - s);
  const now = Math.min(1, Math.max(0, (Date.now() - s) / span));
  const behind = progress !== null && now > 0 && now < 1 && progress + 0.1 < now;
  return (
    <span className={clsx('dk-window', compact && 'dw-compact', behind && 'dw-behind')} role="img" aria-label={`Field ${day(start)} to ${day(end)}, ${Math.round(now * 100)}% of the time passed, ${pct(progress)} of the target reached`}>
      <span className="dw-bar"><i className="dw-done" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} /><i className="dw-now" style={{ left: `${now * 100}%` }} /></span>
      {!compact && <span className="dw-ends"><span>{shortDay(start)}</span><span>{shortDay(end)}</span></span>}
    </span>
  );
}

/** Amount per month for the last `months` months, as rounded columns; one currency only. */
export function MonthBars({ rows, currency, months = 12, label }: { rows: { at: string; amount: number }[]; currency: string; months?: number; label: string }) {
  const ref = useSeen<HTMLDivElement>();
  const now = new Date();
  const keys = Array.from({ length: months }, (_, i) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1 - i), 1)); return d.toISOString().slice(0, 7); });
  const sums = new Map(keys.map((k) => [k, 0]));
  for (const r of rows) { const k = r.at.slice(0, 7); if (sums.has(k)) sums.set(k, sums.get(k)! + r.amount); }
  const max = Math.max(1, ...sums.values());
  return (
    <div ref={ref} className="dk-months" role="img" aria-label={label}>
      {keys.map((k, i) => {
        const v = sums.get(k)!;
        return (
          <span key={k} style={{ ['--i' as string]: i }} title={`${new Date(`${k}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })}: ${money(currency, v)}`}>
            <i style={{ ['--h' as string]: `${v ? Math.max(4, (v / max) * 100) : 0}%` }} />
            <small>{new Date(`${k}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'narrow', timeZone: 'UTC' })}</small>
          </span>
        );
      })}
    </div>
  );
}

/** Parts of a whole as one rounded bar with a legend; zero parts are left out of the bar. */
export function Split({ parts, unit }: { parts: { label: string; value: number; color: string; href?: string }[]; unit?: string }) {
  const ref = useSeen<HTMLDivElement>();
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div ref={ref} className="dk-split">
      <div className="dsp-bar" role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(', ')}>
        {total ? parts.map((p, i) => p.value ? <i key={p.label} style={{ width: `${(p.value / total) * 100}%`, background: p.color, ['--i' as string]: i }} title={`${p.label}: ${nf(p.value)}${unit ? ` ${unit}` : ''}`} /> : null) : <i className="dsp-zero" />}
      </div>
      <ul>{parts.map((p) => <li key={p.label}><i style={{ background: p.color }} />{p.label}<b>{nf(p.value)}</b></li>)}</ul>
    </div>
  );
}

/** Weekly area sparkline of one series; used where a full trend chart would be too heavy. */
export function Spark({ values, label, height = 56 }: { values: number[]; label: string; height?: number }) {
  const ref = useSeen<HTMLSpanElement>();
  const id = useId();
  const W = 200, H = height, n = Math.max(values.length - 1, 1), max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / n) * W, H - 4 - (v / max) * (H - 10)] as const);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  return (
    <span ref={ref} className="dk-spark" role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs><linearGradient id={`s${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" className="ds-a" /><stop offset="1" className="ds-b" /></linearGradient></defs>
        {pts.length > 1 && <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#s${id})`} className="ds-area" />}
        {pts.length > 1 && <path d={line} className="ds-line" pathLength={1} />}
      </svg>
    </span>
  );
}

/** Filter chips with counts, plus an optional search box and sort select. */
export function FilterBar<T extends string>({ value, onChange, options, search, onSearch, sort, sorts, onSort, label }: {
  value: T; onChange: (v: T) => void; options: { id: T; label: string; count?: number }[]; label: string;
  search?: string; onSearch?: (v: string) => void; sort?: string; sorts?: { id: string; label: string }[]; onSort?: (v: string) => void;
}) {
  return (
    <div className="dk-filter">
      <div className="df-chips" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={clsx(value === o.id && 'on')} onClick={() => onChange(o.id)}>
            {o.label}{o.count !== undefined && <b>{o.count}</b>}
          </button>
        ))}
      </div>
      <div className="df-tools">
        {onSearch && <label className="df-search"><Search className="h-3.5 w-3.5" aria-hidden /><input value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search" aria-label={`Search ${label.toLowerCase()}`} /></label>}
        {onSort && sorts && <select value={sort} onChange={(e) => onSort(e.target.value)} aria-label="Sort" className="df-sort">{sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>}
      </div>
    </div>
  );
}

/** A section heading used inside the dashboards: small kicker, title and optional actions. */
export function Heading({ kicker, title, actions, icon: Icon }: { kicker?: string; title: ReactNode; actions?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="dk-heading">
      <div className="min-w-0">
        {kicker && <span className="dh-kicker">{Icon && <Icon className="h-3.5 w-3.5" aria-hidden />}{kicker}</span>}
        <h2>{title}</h2>
      </div>
      {actions && <div className="dh-actions">{actions}</div>}
    </div>
  );
}

/** Status of an invoice or bill as a coloured chip. */
export function MoneyChip({ status }: { status: string }) {
  const s = status.toUpperCase();
  const label = s === 'DRAFT' ? 'Draft' : s === 'SENT' ? 'Sent' : s === 'PAID' ? 'Paid' : s === 'VOID' ? 'Void' : s === 'APPROVED' ? 'Approved' : s === 'OVERDUE' ? 'Overdue' : s.charAt(0) + s.slice(1).toLowerCase();
  return <span className={clsx('dk-mchip', `dmc-${s.toLowerCase()}`)}>{label}</span>;
}
