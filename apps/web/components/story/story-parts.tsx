'use client';
import clsx from 'clsx';
import { AlertTriangle, BadgeCheck, CalendarRange, FileText, ListTodo, MapPin, UserRound, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { dateText, fmt, PartyAvatar, pctText, Progress, StatusPill, StoryCard, type ProjectRow, type Quality, type Totals } from './story-ui';

/** A 0-100 score as a small coloured badge (green 85+, orange 65+, red below, grey when there is not enough data). */
export function ScoreBadge({ value, title }: { value: number | null; title: string }) {
  const tone = value === null ? 'none' : value >= 85 ? 'ok' : value >= 65 ? 'warn' : 'bad';
  return <span className={clsx('badge-score', tone)} title={value === null ? `${title}: not enough data yet` : `${title}: ${value} out of 100`}>{title.split(' ')[0]} {value ?? '–'}</span>;
}

/** Projects with status, manager, field dates, progress, quality and security; the first 8, then all. */
export function StoryProjects({ rows, extra }: { rows: (ProjectRow & { client?: { name: string } | null; links?: number })[]; extra?: (r: ProjectRow) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="text-sm text-muted">No projects yet.</p>;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <>
      <div className="story-rows">
        {shown.map((p) => (
          <Link key={p.id} href={`/projects/${p.id}`} className="story-row">
            <div className="min-w-0 space-y-1">
              <div className="sr-title"><StatusPill status={p.status} /><span translate="no">{p.code} · {p.name}</span>{p.overdue && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warn" aria-label="Past field end date" />}</div>
              <div className="sr-meta">
                {p.client && <span>{p.client.name}</span>}
                <span className="inline-flex items-center gap-1"><UserRound className="h-3 w-3" aria-hidden />{p.manager.name}</span>
                <span className="inline-flex items-center gap-1"><CalendarRange className="h-3 w-3" aria-hidden />{p.fieldStartAt || p.fieldEndAt ? `${dateText(p.fieldStartAt)} → ${dateText(p.fieldEndAt)}` : 'No field dates'}</span>
                {p.markets.length > 0 && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3" aria-hidden />{p.markets.slice(0, 5).join(' · ')}{p.markets.length > 5 ? ` +${p.markets.length - 5}` : ''}</span>}
                {p.openTasks > 0 && <span className="inline-flex items-center gap-1"><ListTodo className="h-3 w-3" aria-hidden />{p.openTasks} open task{p.openTasks === 1 ? '' : 's'}</span>}
                {extra?.(p)}
              </div>
            </div>
            <div className="sr-right">
              <span className="flex gap-1"><ScoreBadge value={p.quality} title="Quality score" /><ScoreBadge value={p.security} title="Security score" /></span>
            </div>
            <div className="sr-bar">
              <Progress value={p.progress} tone={p.progress !== null && p.progress >= 1 ? 'ok' : p.overdue ? 'warn' : 'brand'} label={`${p.code} progress`} />
              <span className="tabular-nums">{fmt(p.completes)} / {fmt(p.target)} · {p.progress === null ? '–' : `${Math.round(p.progress * 100)}%`}</span>
            </div>
          </Link>
        ))}
      </div>
      {rows.length > 8 && <button type="button" className="btn-ghost mt-3 text-xs" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length} projects`}</button>}
    </>
  );
}

/** How the quality score is made, with the numbers behind it. */
export function StoryQuality({ title, quality, totals }: { title: string; quality: Quality; totals: Totals }) {
  const rows = [
    { k: 'Clean traffic', v: quality.clean, note: `${fmt(totals.clicks - totals.quality)} of ${fmt(totals.clicks)} clicks passed quality, duplicate and security checks` },
    { k: 'Client acceptance', v: quality.acceptance, note: quality.decided >= 10 ? `${fmt(totals.approved)} approved, ${fmt(totals.rejected)} rejected after reconciliation` : `Counts once 10 completes are approved or rejected (${quality.decided} so far)` },
    { k: 'Conversion (IR)', v: quality.conversion, note: `${fmt(totals.completes)} completes, ${fmt(totals.terminates)} terminates` },
  ];
  return (
    <StoryCard title={title} icon={BadgeCheck} hint={quality.score === null ? `The score shows after ${quality.minClicks} clicks. ${fmt(totals.clicks)} so far.` : 'Score = 60% clean traffic + 40% client acceptance (clean traffic alone until 10 completes are reconciled).'}>
      <div className="grid gap-3">
        {rows.map((r) => (
          <div key={r.k} className="grid gap-1">
            <div className="flex items-baseline justify-between gap-2 text-sm"><span className="font-medium">{r.k}</span><b className="tabular-nums">{pctText(r.v, 1)}</b></div>
            <Progress value={r.v} tone={r.v === null ? 'brand' : r.v >= 0.9 ? 'ok' : r.v >= 0.75 ? 'warn' : 'bad'} label={r.k} />
            <span className="text-xs text-muted">{r.note}</span>
          </div>
        ))}
        {totals.pending > 0 && <p className="rounded-lg bg-warn/10 px-3 py-2 text-xs text-warn">{fmt(totals.pending)} complete{totals.pending === 1 ? '' : 's'} waiting for approval.</p>}
      </div>
    </StoryCard>
  );
}

export function StoryVendors({ vendors, title = 'Vendors' }: { vendors: { id: string; name: string; logoUrl: string | null; projects: number; completes: number; clicks: number; quality: number | null }[]; title?: string }) {
  return (
    <StoryCard title={title} icon={Users}>
      {vendors.length ? (
        <div className="story-list">
          {vendors.slice(0, 8).map((v) => (
            <Link key={v.id} href={`/vendors/${v.id}`}>
              <PartyAvatar name={v.name} logoUrl={v.logoUrl} size="sm" />
              <span className="sl-main"><b translate="no">{v.name}</b><small>{v.projects} project{v.projects === 1 ? '' : 's'} · {fmt(v.clicks)} clicks</small></span>
              <span className="sl-end"><b>{fmt(v.completes)}</b><ScoreBadge value={v.quality} title="Quality score" /></span>
            </Link>
          ))}
        </div>
      ) : <p className="text-sm text-muted">No vendor has sent traffic yet.</p>}
    </StoryCard>
  );
}

export function StoryTickets({ tickets, pending, icon }: { tickets: { id: string; number: number; subject: string; status: string; lastMessageAt: string }[]; pending: number; icon: LucideIcon }) {
  return (
    <StoryCard title="Open requests and approvals" icon={icon} actions={<Link href="/requests" className="text-xs font-medium text-brand hover:underline">All requests</Link>}>
      <div className="story-list">
        {pending > 0 && <div><span className="st-ic si-warn grid h-7 w-7 place-items-center rounded-lg"><BadgeCheck className="h-3.5 w-3.5" /></span><span className="sl-main"><b>{fmt(pending)} complete{pending === 1 ? '' : 's'} to approve</b><small>Approve or reject in Reconcile &amp; invoice</small></span></div>}
        {tickets.map((t) => (
          <Link key={t.id} href={`/requests?ticket=${t.id}`}>
            <span className="st-ic si-info grid h-7 w-7 place-items-center rounded-lg text-[10px] font-bold">#{t.number}</span>
            <span className="sl-main"><b>{t.subject}</b><small>{t.status === 'OPEN' ? 'Waiting for your team' : 'Answered, waiting for them'} · {dateText(t.lastMessageAt)}</small></span>
          </Link>
        ))}
        {!tickets.length && !pending && <p className="text-sm text-muted">Nothing waiting.</p>}
      </div>
    </StoryCard>
  );
}

export function StoryFiles({ files, icon = FileText }: { files: { id: string; name: string; kind: string; size: number; createdAt: string }[]; icon?: LucideIcon }) {
  return (
    <StoryCard title="Documents" icon={icon}>
      {files.length ? (
        <div className="story-list">
          {files.map((f) => (
            <div key={f.id}><FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden /><span className="sl-main"><b>{f.name}</b><small>{f.kind.toLowerCase().replace(/_/g, ' ')} · {(f.size / 1024).toFixed(0)} KB · {dateText(f.createdAt)}</small></span></div>
          ))}
        </div>
      ) : <p className="text-sm text-muted">No shared documents yet.</p>}
    </StoryCard>
  );
}

const MONEY_STATUS: Record<string, string> = { DRAFT: 'Draft', ISSUED: 'Issued', SENT: 'Sent', PAID: 'Paid', VOID: 'Void', OVERDUE: 'Overdue', APPROVED: 'Approved' };

/** Invoices or vendor bills totalled by status and currency. */
export function MoneyList({ rows, empty }: { rows: { status: string; currency: string; count: number; total: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <div className="story-list">
      {rows.map((r) => (
        <div key={`${r.status}-${r.currency}`}>
          <span className="sl-main"><b>{MONEY_STATUS[r.status] ?? r.status}</b><small>{r.count} document{r.count === 1 ? '' : 's'}</small></span>
          <span className="sl-end"><b translate="no">{r.currency} {r.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></span>
        </div>
      ))}
    </div>
  );
}

export const StoryIcons = { Users };
