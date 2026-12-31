/**
 * A counter that goes up whenever a write may change finished respondent figures of past days:
 * approvals, test flags, money, or deleted sessions (speed work 2026-12-31). The report day cache
 * (reports.service.ts) throws away what it kept when the counter moved.
 *
 * Outcome writes on the respondent path (status, gate, outcome times) do not move it: they touch
 * recent sessions, which the cache keeps for seconds only. Counting them would empty the cache on
 * every complete during busy fieldwork.
 */
let epoch = 0;

/**
 * READ_CACHES=off keeps nothing between reads: the report days, vendor scores, monitor metrics and
 * redirect counts are read fresh every time (the tests use it; also a quick way to rule the caches
 * out when a figure looks wrong). Read when called, so it can be set before the app starts.
 */
export const cachesOn = () => process.env.READ_CACHES !== 'off';
export const reportEpoch = () => epoch;
export const touchReports = () => {
  epoch++;
};

const WATCHED = ['approval', 'isTest', 'revenue', 'payout', 'invoiceId', 'vendorBillId', 'projectId', 'projectCountryId', 'vendorAllocationId', 'organizationId', 'startedAt'];

/** Called for every operation by the Prisma client extension (compat.ts). */
export function noteWrite(model: string, operation: string, args: unknown) {
  if (model !== 'RespondentSession') return;
  if (operation === 'delete' || operation === 'deleteMany') return touchReports();
  // Sessions written with an older start (imports, seeding) change past days; new respondents start now.
  if (operation === 'create' || operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = (args as { data?: unknown })?.data;
    const list = Array.isArray(rows) ? rows : [rows];
    const recent = Date.now() - 2 * 86_400_000;
    if (list.some((r) => { const t = (r as { startedAt?: unknown })?.startedAt; return t != null && new Date(t as string | Date).getTime() < recent; })) touchReports();
    return;
  }
  if (operation !== 'update' && operation !== 'updateMany' && operation !== 'upsert' && operation !== 'updateManyAndReturn') return;
  const a = (args ?? {}) as { data?: Record<string, unknown>; update?: Record<string, unknown> };
  const data = { ...(a.data ?? {}), ...(a.update ?? {}) };
  if (WATCHED.some((k) => k in data)) touchReports();
}
