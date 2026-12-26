'use client';
/**
 * SampBidx on the project page (docs/SAMPBIDX_INTEGRATION.md): bid number and link to the bid, the
 * awarded contract value (only sent to people who may see invoices), what the draft still needs,
 * and cancelling a project with a reason (SampBidx then shows it as Cancelled).
 */
import { Ban, ExternalLink, Pencil, RotateCcw, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Copyable } from '@/components/copy';
import { ErrorBox } from '@/components/ui';
import { api, patch, post } from '@/lib/api';
import type { ProjectDetail } from './types';

const fmt = (v: number, cur: string) => `${cur} ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function SampbidxPanel({ project: p, editable, isAdmin, reload }: { project: ProjectDetail; editable: boolean; isAdmin: boolean; reload: () => void }) {
  const [error, setError] = useState<unknown>(null);
  const [ref, setRef] = useState<string | null>(null);
  const [remarks, setRemarks] = useState<string | null>(null);
  const fromBid = !!(p.sampbidxBidId || p.wonBid);
  const bidUrl = p.sampbidxUrl ?? p.wonBid?.sampbidxUrl ?? null;
  const needs = p.wonBid?.status === 'NEEDS_COMPLETION' ? p.wonBid.needsAttention : [];
  if (!fromBid && !p.cancelledAt) return null;

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError(e);
    }
  }

  return (
    <div className="mb-4 space-y-3">
      <ErrorBox error={error} />
      {p.cancelledAt && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-bad/40 bg-bad/10 p-3 text-sm" role="status">
          <Ban className="h-4 w-4 shrink-0 text-bad" />
          <span className="min-w-0 flex-1"><span className="font-medium">Cancelled</span> on {new Date(p.cancelledAt).toLocaleDateString()}{p.cancelReason ? <>: <span translate="no">{p.cancelReason}</span></> : null}</span>
          {editable && <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => run(() => post(`/projects/${p.id}/uncancel`))}><RotateCcw className="h-3.5 w-3.5" /> Undo cancel</button>}
        </div>
      )}
      {needs.length > 0 && (
        <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm" role="status">
          <div className="font-medium">This draft came from a won bid and still needs:</div>
          <ul className="mt-1 list-disc pl-5">{needs.map((x) => <li key={x}>{x}</li>)}</ul>
          <Link href="/won-bids?tab=NEEDS_COMPLETION" className="mt-2 inline-flex items-center gap-1 text-brand hover:underline">Complete project in Won bids</Link>
        </div>
      )}
      {fromBid && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line bg-panel p-3 text-sm">
          <span className="inline-flex items-center gap-1.5 text-muted"><Trophy className="h-4 w-4 text-brand" /> From SampBidx</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="text-muted">Bid</span>
            {ref === null ? (
              <>
                {p.bidReference ? <Copyable text={p.bidReference} label="bid number" /> : '–'}
                {isAdmin && <button className="btn-ghost h-7 px-2" aria-label="Edit bid number" onClick={() => setRef(p.bidReference ?? '')}><Pencil className="h-3.5 w-3.5" /></button>}
              </>
            ) : (
              <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); run(async () => { await patch(`/projects/${p.id}`, { bidReference: ref.trim() || null }); setRef(null); }); }}>
                <input className="input h-8 w-40 font-mono text-xs" value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} aria-label="Bid number" />
                <button className="btn-primary h-8 px-3 text-xs">Save</button>
                <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setRef(null)}>Cancel</button>
              </form>
            )}
          </span>
          {bidUrl && <a href={bidUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand hover:underline">Open the bid in SampBidx <ExternalLink className="h-3.5 w-3.5" /></a>}
          {p.contractValue != null && p.contractCurrency && <span><span className="text-muted">Contract value</span> <span className="tabular-nums">{fmt(p.contractValue, p.contractCurrency)}</span></span>}
          {(p.status === 'CLOSED' || p.status === 'INVOICED') && (
            remarks === null ? (
              <span className="inline-flex items-center gap-1.5"><span className="text-muted">Closing remarks</span> {p.closureRemarks || '–'}{editable && <button className="btn-ghost h-7 px-2" aria-label="Edit closing remarks" onClick={() => setRemarks(p.closureRemarks ?? '')}><Pencil className="h-3.5 w-3.5" /></button>}</span>
            ) : (
              <form className="flex w-full items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/projects/${p.id}/closure-remarks`, { method: 'PUT', json: { remarks: remarks.trim() || null } }); setRemarks(null); }); }}>
                <input className="input h-8 min-w-0 flex-1 text-sm" value={remarks} onChange={(e) => setRemarks(e.target.value)} maxLength={2000} placeholder="Shown in SampBidx with the closed project" aria-label="Closing remarks" />
                <button className="btn-primary h-8 px-3 text-xs">Save</button>
                <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setRemarks(null)}>Cancel</button>
              </form>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** "Cancel project" in the page header: asks for a reason. A live project must be held or closed first. */
export function CancelProject({ project: p, onClose, onDone }: { project: ProjectDetail; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  return (
    <div className="mb-4 rounded-lg border border-line bg-panel p-4 text-sm" role="dialog" aria-label="Cancel project">
      <p className="mb-2">Cancel <span translate="no">{p.projectCode}</span>? It stays in SampTrek, and SampBidx shows it as Cancelled. A project from a won bid should be cancelled, not deleted.</p>
      {p.status === 'LIVE' && <p className="mb-2 text-warn">The project is live. Put it on hold or close it first.</p>}
      <ErrorBox error={error} />
      <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={async (e) => { e.preventDefault(); setError(null); try { await post(`/projects/${p.id}/cancel`, { reason }); onDone(); } catch (x) { setError(x); } }}>
        <input className="input min-w-0 flex-1" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. client withdrew" maxLength={500} aria-label="Reason" required minLength={3} />
        <button className="btn-primary" disabled={p.status === 'LIVE' || reason.trim().length < 3}>Cancel project</button>
        <button type="button" className="btn-ghost" onClick={onClose}>Keep it</button>
      </form>
    </div>
  );
}
