import { aggregate, countIf, mdate, numOut } from '../prisma/agg';
import { PrismaService } from '../prisma/prisma.service';
import { cachesOn } from '../prisma/report-epoch';

type Counts = { total: number; fallbacks: number; apiFallbacks: number };
const GROUP = { _id: null, total: { $sum: 1 }, fallbacks: countIf({ $eq: ['$usedFallback', true] }), apiFallbacks: countIf({ $eq: ['$apiFallback', true] }) };

/** Same answer for a few seconds: the bell and the dashboard ask at the same moment. */
const recent = new Map<string, { at: number; p: Promise<Counts> }>();

/**
 * Redirects of the last 24 hours for one organisation: all, those that used a fallback, and API
 * destinations that fell back (speed work 2026-12-31). Rows now carry the organisation, so this is
 * an index range. Rows written before that are matched through their session, as before; after a
 * day there are none left in the window.
 */
export function redirects24h(prisma: PrismaService, org: string): Promise<Counts> {
  const hit = recent.get(org);
  if (hit && cachesOn() && Date.now() - hit.at < 5_000) return hit.p;
  const since = mdate(new Date(Date.now() - 24 * 3600_000));
  const p = Promise.all([
    aggregate<Counts>(prisma.redirectExecution, [{ $match: { organizationId: org, createdAt: { $gte: since } } }, { $group: GROUP }]),
    aggregate<Counts>(prisma.redirectExecution, [
      { $match: { createdAt: { $gte: since }, organizationId: null, sessionId: { $ne: null } } },
      { $lookup: { from: 'RespondentSession', localField: 'sessionId', foreignField: '_id', pipeline: [{ $project: { organizationId: 1 } }], as: 's' } },
      { $match: { 's.organizationId': org } },
      { $group: GROUP },
    ]),
  ]).then(([a, b]) => {
    const sum = (k: keyof Counts) => numOut(a[0]?.[k]) + numOut(b[0]?.[k]);
    return { total: sum('total'), fallbacks: sum('fallbacks'), apiFallbacks: sum('apiFallbacks') };
  });
  recent.set(org, { at: Date.now(), p });
  p.catch(() => recent.delete(org));
  for (const [k, v] of recent) if (Date.now() - v.at > 60_000) recent.delete(k);
  return p;
}
