'use client';
/**
 * "Complete project" on Won bids: the markets SampBidx sent without every value (often the CPI) are
 * added to the draft once the project manager fills in what is missing. Qualitative bids need no IR
 * or CPI. docs/SAMPBIDX_INTEGRATION.md.
 */
import { useState } from 'react';
import { ErrorBox, Field } from '@/components/ui';
import { post } from '@/lib/api';
import { countryName, flag } from '@/lib/countries';
import type { BidLine, WonBid } from '@/lib/types';
import { Country } from '@/components/country';

type Row = { countryCode: string; language: string; targetCompletes: number | ''; loiMinutes: number | ''; irPercent: number | ''; cpi: number | ''; skip: boolean };
const num = (v: string) => (v === '' ? '' : Number(v));

export function CompleteBid({ bid, onClose, onDone }: { bid: WonBid; onClose: () => void; onDone: () => void }) {
  const qualitative = /qual/i.test(bid.projectCategory ?? '');
  const open = bid.countries.filter((c: BidLine) => !c.created);
  const [rows, setRows] = useState<Row[]>(open.map((c) => ({ countryCode: c.countryCode, language: c.language ?? '', targetCompletes: c.sampleSize ?? '', loiMinutes: c.loiMinutes ?? '', irPercent: c.incidencePct ?? '', cpi: c.cpi ?? '', skip: false })));
  const [error, setError] = useState<unknown>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const ready = (r: Row) => r.skip || (r.language.trim().length >= 2 && r.targetCompletes !== '' && r.loiMinutes !== '' && (qualitative || (r.irPercent !== '' && r.cpi !== '')));

  async function save() {
    setBusy(true);
    setError(null);
    setProblems([]);
    try {
      const markets = rows.filter((r) => !r.skip).map((r) => ({
        countryCode: r.countryCode, language: r.language.trim().toLowerCase(), targetCompletes: Number(r.targetCompletes), loiMinutes: Number(r.loiMinutes),
        ...(r.irPercent !== '' ? { irPercent: Number(r.irPercent) } : {}), ...(r.cpi !== '' ? { cpi: Number(r.cpi) } : {}),
      }));
      if (!markets.length) {
        await post(`/won-bids/${bid.id}/mark-complete`);
        return onDone();
      }
      const res = await post<{ problems: string[]; done: boolean }>(`/won-bids/${bid.id}/complete`, { markets });
      // Markets the PM leaves out: the draft is complete without them.
      if (!res.problems.length && !res.done && rows.some((r) => r.skip)) await post(`/won-bids/${bid.id}/mark-complete`);
      if (res.problems.length) setProblems(res.problems);
      else onDone();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-line bg-panel p-4">
      <div className="text-sm">
        <span className="font-medium">Complete {bid.project?.projectCode ?? 'the project'}</span>
        <span className="text-muted"> · {qualitative ? 'Qualitative bid: IR and CPI are not needed.' : 'Values from the bid are filled in; add what is missing. Nothing is guessed.'}</span>
      </div>
      <ErrorBox error={error} />
      {problems.length > 0 && <ul className="list-disc rounded-lg border border-bad/40 bg-bad/10 p-3 pl-7 text-sm">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {rows.length === 0 && <p className="text-sm text-muted">Every market of the bid is on the project. Add more on the project page, or mark the draft complete.</p>}
      {rows.map((r, i) => (
        <div key={r.countryCode + i} className="flex flex-wrap items-end gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
          <div className="w-40 pb-2 text-sm"><Country code={r.countryCode} /></div>
          <Field label="Language"><input className="input w-20" value={r.language} onChange={(e) => set(i, { language: e.target.value })} placeholder="de" maxLength={10} disabled={r.skip} /></Field>
          <Field label="Sample"><input className="input w-24" type="number" min={1} value={r.targetCompletes} onChange={(e) => set(i, { targetCompletes: num(e.target.value) })} disabled={r.skip} /></Field>
          <Field label="LOI (min)"><input className="input w-20" type="number" min={1} max={240} value={r.loiMinutes} onChange={(e) => set(i, { loiMinutes: num(e.target.value) })} disabled={r.skip} /></Field>
          {!qualitative && <Field label="IR %"><input className="input w-20" type="number" min={1} max={100} value={r.irPercent} onChange={(e) => set(i, { irPercent: num(e.target.value) })} disabled={r.skip} /></Field>}
          {!qualitative && <Field label={`CPI (${bid.currency})`}><input className="input w-24" type="number" min={0} step="0.01" value={r.cpi} onChange={(e) => set(i, { cpi: num(e.target.value) })} disabled={r.skip} /></Field>}
          <label className="flex items-center gap-1.5 pb-2 text-xs text-muted"><input type="checkbox" checked={r.skip} onChange={(e) => set(i, { skip: e.target.checked })} /> Will not run</label>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={save} disabled={busy || !rows.every(ready)}>{rows.length ? 'Add markets' : 'Mark complete'}</button>
        <button className="btn-ghost" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
