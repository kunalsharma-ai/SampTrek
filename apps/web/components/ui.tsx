'use client';
import clsx from 'clsx';
import { AlertTriangle } from 'lucide-react';
import { LogoLoader } from './logo-loader';
import { type ComponentType, ReactNode } from 'react';
import Link from 'next/link';
import { STATUS_LABEL } from '@/lib/types';
import { FieldHelp, PageHelp, SectionHelp } from './help';
import { PROJECT_STATUS_STYLE } from '@/lib/project-status';
import { usePathname } from 'next/navigation';
import { SECTIONS, sectionOf } from '@/lib/sections';
import { SECTION_ICON } from './section-icons';
import { Art } from './art';
import { fieldIcon } from './field-icon';

/**
 * The top of every page (docs/EXPERIENCE_REDESIGN.md): a stage in the section's own colours with the section
 * name, the page title and subtitle, the page actions and the section's 3D picture. The picture has its own
 * column (from medium screens), so it never sits under text or buttons. `tiles` adds quick ways in below
 * the title (the dashboard uses them). `help` is an id in lib/help.ts; without it the page's entry is found from the URL.
 */
export interface StageTile { href: string; label: string; icon: ComponentType<{ className?: string }> }
export function PageHeader({ title, subtitle, actions, help, tiles }: { title: string; subtitle?: ReactNode; actions?: ReactNode; help?: string; tiles?: StageTile[] }) {
  const pathname = usePathname() ?? '/';
  const sec = sectionOf(pathname);
  const Icon = SECTION_ICON[sec];
  return (
    <div className="sec-hero page-hero mb-6" data-section={sec}>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-start gap-3">
          <span className="sec-tile hidden h-12 w-12 shrink-0 sm:grid" aria-hidden><Icon className="h-6 w-6" /></span>
          <div className="min-w-0 flex-1">
            <div className="sec-kicker">{SECTIONS[sec].label}</div>
            <div className="mt-1 flex min-w-0 items-center gap-2">
              <h1 className="min-w-0 break-words text-xl font-bold tracking-tight sm:text-[1.7rem] sm:leading-tight">{title}</h1>
              <span className="page-help"><PageHelp id={help} /></span>
            </div>
            {subtitle && <div className="sec-sub mt-1 max-w-3xl text-sm">{subtitle}</div>}
          </div>
        </div>
        {tiles && tiles.length > 0 && (
          <nav className="stage-tiles" aria-label="Quick actions">
            {tiles.map((t) => <Link key={t.href} href={t.href} className="stage-tile"><span className="ti"><t.icon className="h-4 w-4" /></span>{t.label}</Link>)}
          </nav>
        )}
      </div>
      {actions && <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:justify-end sm:self-start">{actions}</div>}
      <Art name={sec} eager className="sec-art hidden md:block" />
    </div>
  );
}

/** `help` is an id in lib/help.ts; without it a plain-text title is looked up there. */
export function Section({ title, children, actions, className, id, help }: { title: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; id?: string; help?: string }) {
  return (
    <section id={id} className={clsx('card relative scroll-mt-20 focus-within:z-20', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="text-sm font-semibold">{title}</h2>
          <SectionHelp id={help} title={title} />
        </div>
        {actions}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

const PROJECT_TONE: Record<string, string> = {
  LIVE: 'bg-ok/15 text-ok',
  TEST: 'bg-info/15 text-info',
  HOLD: 'bg-warn/15 text-warn',
  CLOSED: 'bg-bad/15 text-bad',
  DRAFT: 'bg-sunken text-muted',
  INVOICED: 'bg-brand/15 text-brand',
  ACTIVE: 'bg-ok/15 text-ok',
  PAUSED: 'bg-warn/15 text-warn',
  INACTIVE: 'bg-sunken text-muted',
  ARCHIVED: 'bg-sunken text-muted',
  SCHEDULED: 'bg-info/15 text-info',
};
export function StatusChip({ status }: { status: string }) {
  const st = PROJECT_STATUS_STYLE[status];
  if (st) return <span className={clsx('chip', st.chip)} title={st.hint}><span className={clsx('h-1.5 w-1.5 rounded-full', st.dot)} aria-hidden />{st.label}</span>;
  return <span className={clsx('chip', PROJECT_TONE[status] ?? 'bg-sunken text-muted')}>{status.charAt(0) + status.slice(1).toLowerCase()}</span>;
}

const OUTCOME_TONE: Record<string, string> = {
  COMPLETE: 'bg-ok/15 text-ok',
  STARTED: 'bg-info/15 text-info',
  TERMINATE: 'bg-sunken text-muted',
  QUOTA_FULL: 'bg-warn/15 text-warn',
  PARTIAL: 'bg-warn/15 text-warn',
  QUALITY_FAIL: 'bg-bad/15 text-bad',
  DUPLICATE: 'bg-bad/15 text-bad',
  SECURITY_REJECT: 'bg-bad/15 text-bad',
  TECHNICAL_ERROR: 'bg-bad/15 text-bad',
};
export function OutcomeChip({ status }: { status: string }) {
  return <span className={clsx('chip', OUTCOME_TONE[status] ?? 'bg-sunken text-muted')}>{STATUS_LABEL[status] ?? status}</span>;
}

export function Progress({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="min-w-[96px]">
      <div className="mb-1 text-xs tabular-nums text-muted">
        <span className="font-medium text-ink">{value}</span> / {max}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-sunken" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
        <div
          className={clsx('h-full rounded-full transition-[width] duration-[var(--dur-slow)] ease-[var(--ease)]', pct >= 100 ? 'bg-ok' : 'bg-gradient-to-r from-brand to-accent2')}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { message?: string; issues?: string[] };
  return (
    <div role="alert" className="rounded-lg border border-bad/30 bg-bad/10 p-3 text-sm text-bad">
      <div className="flex items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4" /> {e.message ?? 'Something went wrong'}
      </div>
      {!!e.issues?.length && (
        <ul className="ml-6 mt-1 list-disc">
          {e.issues.map((i, n) => (
            <li key={n}>{i}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The SampTrek mark and a skeleton in the shape of a page; the label is announced to screen readers. */
export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="space-y-3 p-2">
      <LogoLoader label={label} />
      <div className="skeleton h-4 w-1/3" aria-hidden />
      <div className="skeleton h-24 w-full" aria-hidden />
      <div className="skeleton h-4 w-2/3" aria-hidden />
    </div>
  );
}

/** Nothing to show yet: the section's illustration above the message. */
export function Empty({ children }: { children: ReactNode }) {
  const sec = sectionOf(usePathname() ?? '/');
  return (
    <div className="empty-state rounded-2xl border border-dashed border-line p-8 text-center text-sm text-muted" data-section={sec}>
      <Art name={sec === 'dashboard' ? 'empty' : sec} className="empty-art" />
      <div>{children}</div>
    </div>
  );
}

/** `help` is an id in lib/help.ts; without it the label is looked up there. */
export function Field({ label, children, hint, help, icon }: { label: string; children: ReactNode; hint?: string; help?: string; icon?: ComponentType<{ className?: string }> | null }) {
  // Every field gets an icon: the one passed in, or one picked from the label (components/field-icon.ts).
  const Icon = icon === undefined ? fieldIcon(label) : icon;
  return (
    <label className="field block">
      <span className="label"><span className="inline-flex items-center gap-1.5">{Icon && <span className="field-ico" aria-hidden><Icon className="h-3.5 w-3.5" /></span>}{label}<FieldHelp id={help} label={label} /></span></span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={clsx('relative h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-brand' : 'bg-line')}
    >
      <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', checked ? 'left-[18px]' : 'left-0.5')} />
    </button>
  );
}

export function money(v: number | string | null | undefined, currency?: string) {
  const n = Number(v ?? 0);
  return `${currency ? currency + ' ' : ''}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
