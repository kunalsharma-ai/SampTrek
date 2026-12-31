/**
 * Helpers for aggregation pipelines through Prisma's `aggregateRaw` (the reports PostgreSQL
 * answered with SQL). Dates go in and come out as MongoDB extended JSON ({ $date }).
 */
import type { Prisma } from '@prisma/client';

/** A date for a pipeline stage. */
export const mdate = (d: Date) => ({ $date: d.toISOString() });

/** A date from a pipeline result (extended JSON), or null. */
export function dateOut(v: unknown): Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'string') return new Date(v);
  const d = (v as { $date?: string | { $numberLong: string } }).$date;
  if (typeof d === 'string') return new Date(d);
  if (d && typeof d === 'object') return new Date(Number(d.$numberLong));
  return null;
}

/** A number from a pipeline result ($numberLong, $numberDouble or plain). */
export function numOut(v: unknown): number {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return v;
  const o = v as { $numberLong?: string; $numberDouble?: string; $numberInt?: string; $numberDecimal?: string };
  return Number(o.$numberLong ?? o.$numberDouble ?? o.$numberInt ?? o.$numberDecimal ?? v);
}

type Aggregatable = { aggregateRaw(args: { pipeline?: Prisma.InputJsonValue[] }): PromiseLike<Prisma.JsonObject> };

/** Run a pipeline on a model's collection. */
export async function aggregate<T = Record<string, unknown>>(delegate: Aggregatable, pipeline: object[]): Promise<T[]> {
  return (await delegate.aggregateRaw({ pipeline: pipeline as Prisma.InputJsonValue[] })) as unknown as T[];
}

/** Count documents matching `cond` inside a $group: { $sum: { $cond: [cond, 1, 0] } }. */
export const countIf = (cond: object) => ({ $sum: { $cond: [cond, 1, 0] } });

/** Milliseconds between two date expressions, or null when either is missing. */
export const msBetween = (from: unknown, to: unknown) => ({
  $cond: [{ $and: [{ $ne: [{ $ifNull: [from, null] }, null] }, { $ne: [{ $ifNull: [to, null] }, null] }] }, { $subtract: [to, from] }, null],
});

/** Continuous percentile (PostgreSQL's percentile_cont): interpolates between the two nearest values. */
export function percentileCont(values: number[], p: number): number | null {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (v.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return v[lo]! + (v[hi]! - v[lo]!) * (at - lo);
}

type FindRawable = { findRaw(args: { filter?: Prisma.InputJsonObject; options?: Prisma.InputJsonObject }): PromiseLike<Prisma.JsonObject> };
const idOut = (v: unknown) => (typeof v === 'string' ? v : String((v as { $oid?: string })?.$oid ?? v));

/**
 * Rows by id with a plain `{ _id: { $in } }` filter (speed work 2026-12-31). Prisma turns
 * `where: { id: { in: ids } }` into one `$or` branch per id, which took 0.6 s for 1,800 vendor links
 * on the dashboard; `$in` takes a few milliseconds. Returns plain string fields keyed by id, with `id`
 * set. `extra` adds conditions (e.g. `{ deletedAt: null }`, which also matches a missing field). Only for string, number and boolean fields: dates come back as extended JSON.
 */
export async function rowsByIds<T extends Record<string, unknown>>(delegate: FindRawable, ids: Iterable<string | null | undefined>, fields: (keyof T & string)[], extra: Prisma.InputJsonObject = {}): Promise<Map<string, T & { id: string }>> {
  const list = [...new Set([...ids].filter((x): x is string => !!x))];
  const out = new Map<string, T & { id: string }>();
  if (!list.length) return out;
  const projection = Object.fromEntries(fields.map((f) => [f, 1]));
  const docs = (await delegate.findRaw({ filter: { ...extra, _id: { $in: list } }, options: { projection } })) as unknown as Record<string, unknown>[];
  for (const d of docs) {
    const id = idOut(d._id);
    const row = { id } as Record<string, unknown>;
    for (const f of fields) row[f] = d[f] ?? null;
    out.set(id, row as T & { id: string });
  }
  return out;
}
