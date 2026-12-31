/**
 * Counts and totals of the big collections as plain MongoDB pipelines (speed work 2026-12-31, second pass).
 *
 * Prisma's MongoDB connector runs `count`, `groupBy` and `aggregate` with the filter wrapped in
 * `$expr`. MongoDB cannot use an index for most of such a filter, so every call read every document
 * of the organisation: with 420,000 respondent sessions a vendor scorecard took 15 s, the client and
 * vendor reports 3.5 s each, the bell 0.3 s on every screen. A filter on a related row
 * (`vendorAllocation: { vendorId }`) was worse still: a lookup per session.
 *
 * Here the same filter, after the PostgreSQL null rules of compat.ts were applied to it, becomes a
 * plain `$match` that MongoDB answers from its indexes. A filter on a to-one relation is answered by
 * first reading the ids of the related rows that match, then `{ foreignKey: { $in: ids } }`.
 *
 * Only shapes this file knows are taken; anything else (text search, list filters on to-many
 * relations, having, orderBy, take, a query inside a transaction) goes to Prisma as before. The
 * result has exactly the shape Prisma gives. FAST_GROUPS=off turns it off; FAST_GROUPS=check runs
 * both and logs any difference (used to verify every screen against Prisma's own answer).
 */
import { Prisma } from '@prisma/client';

type Data = Record<string, unknown>;
type Field = { kind: string; type: string; isList: boolean; relation?: { model: string; fks: string[]; refs: string[] } };

/** The collections large enough for this to matter. */
export const FAST_MODELS = new Set(['RespondentSession', 'RespondentEvent', 'RedirectExecution', 'UniqueLink', 'ClientUniqueLink', 'VendorAllocation', 'ProjectCountry']);
const FAST_OPS = new Set(['count', 'groupBy', 'aggregate']);
/** Above this many related ids the relation filter is left to Prisma. */
const MAX_IDS = 20_000;

let fieldsOf: Map<string, Map<string, Field>> | undefined;
let dbNames: Map<string, Map<string, string>> | undefined;

function fields(model: string): Map<string, Field> | undefined {
  if (!fieldsOf) {
    fieldsOf = new Map();
    dbNames = new Map();
    for (const m of Prisma.dmmf.datamodel.models) {
      const map = new Map<string, Field>();
      const names = new Map<string, string>();
      for (const f of m.fields) {
        map.set(f.name, {
          kind: f.kind,
          type: f.type,
          isList: f.isList,
          relation: f.kind === 'object' ? { model: f.type, fks: [...(f.relationFromFields ?? [])], refs: [...(f.relationToFields ?? [])] } : undefined,
        });
        names.set(f.name, f.dbName ?? (f.isId ? '_id' : f.name));
      }
      fieldsOf.set(m.name, map);
      dbNames.set(m.name, names);
    }
  }
  return fieldsOf.get(model);
}
const col = (model: string, field: string) => dbNames!.get(model)!.get(field) ?? field;

class Unsupported extends Error {}
const no = (): never => {
  throw new Unsupported();
};
const isPlain = (v: unknown): v is Data => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.getPrototypeOf(v) === Object.prototype;

export type IdReader = (model: string, filter: Data) => Promise<string[]>;

function value(f: Field, v: unknown): unknown {
  if (v === null) return null;
  if (f.type === 'DateTime') {
    const d = v instanceof Date ? v : typeof v === 'string' ? new Date(v) : no();
    if (Number.isNaN((d as Date).getTime())) no();
    return { $date: (d as Date).toISOString() };
  }
  if (v instanceof Date || isPlain(v) || Array.isArray(v)) no();
  if (typeof v === 'bigint') no();
  return v;
}

/** One scalar field's filter. */
function scalar(f: Field, name: string, v: unknown): Data {
  if (f.type === 'Json') no();
  if (f.isList) {
    if (!isPlain(v)) no();
    const out: Data = {};
    for (const [op, x] of Object.entries(v as Data)) {
      if (op === 'has') out.$all = [value({ ...f, isList: false }, x)];
      else if (op === 'hasSome') out.$in = (Array.isArray(x) ? x : no()).map((y) => value({ ...f, isList: false }, y));
      else if (op === 'isEmpty' && x === true) out.$size = 0;
      else no();
    }
    return { [name]: out };
  }
  if (!isPlain(v)) return { [name]: value(f, v) };
  const ops = v as Data;
  const out: Data = {};
  const extra: Data[] = [];
  for (const [op, x] of Object.entries(ops)) {
    switch (op) {
      case 'equals':
        out.$eq = value(f, x);
        break;
      case 'in':
        out.$in = (Array.isArray(x) ? x : no()).map((y) => value(f, y));
        break;
      case 'notIn':
        // compat.ts adds the "not null" guard for this one.
        out.$nin = (Array.isArray(x) ? x : no()).map((y) => value(f, y));
        break;
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte':
        if (x === null || x === undefined) no();
        out[`$${op}`] = value(f, x);
        break;
      case 'not':
        if (isPlain(x)) extra.push({ $nor: [scalar(f, name, x)] });
        else out.$ne = value(f, x);
        break;
      case 'isSet':
        out.$exists = x === true ? true : x === false ? false : no();
        break;
      default:
        no(); // contains, startsWith, endsWith, mode, search
    }
  }
  if (out.$eq !== undefined && Object.keys(out).length === 1) return { [name]: out.$eq };
  const parts: Data[] = Object.keys(out).length ? [{ [name]: out }] : [];
  parts.push(...extra);
  return parts.length === 1 ? parts[0]! : { $and: parts };
}

/** A Prisma where (already through compat.ts fixWhere) as a MongoDB query. */
export async function toMatch(model: string, where: unknown, ids: IdReader, depth = 0): Promise<Data> {
  if (where === undefined || where === null) return {};
  if (!isPlain(where)) no();
  const map = fields(model) ?? no();
  const parts: Data[] = [];
  const list = (v: unknown) => (Array.isArray(v) ? v : [v]);
  for (const [k, v] of Object.entries(where as Data)) {
    if (v === undefined) continue;
    if (k === 'AND') {
      for (const c of list(v)) parts.push(await toMatch(model, c, ids, depth));
    } else if (k === 'OR') {
      const arr = list(v);
      // Prisma: OR: [] matches nothing.
      parts.push(arr.length ? { $or: await Promise.all(arr.map((c) => toMatch(model, c, ids, depth))) } : { _id: { $in: [] } });
    } else if (k === 'NOT') {
      const arr = list(v);
      if (arr.length) parts.push({ $nor: await Promise.all(arr.map((c) => toMatch(model, c, ids, depth))) });
    } else {
      const f = map.get(k) ?? no();
      if (f.kind === 'scalar' || f.kind === 'enum') {
        parts.push(scalar(f, col(model, k), v));
      } else if (f.kind === 'object' && f.relation && f.relation.fks.length === 1 && !f.isList) {
        // A to-one relation this row holds the key of: { rel: {...} } or { rel: { is: {...} } }.
        if (depth > 2 || !isPlain(v)) no();
        const keys = Object.keys(v as Data);
        if (keys.some((x) => x === 'isNot')) no();
        const inner = keys.length === 1 && keys[0] === 'is' ? (v as Data).is : v;
        if (inner === null || !isPlain(inner)) no();
        if (f.relation.refs[0] !== 'id') no();
        const filter = await toMatch(f.relation.model, inner, ids, depth + 1);
        const found = await ids(f.relation.model, filter);
        if (found.length > MAX_IDS) no();
        parts.push({ [col(model, f.relation.fks[0]!)]: { $in: found } });
      } else no();
    }
  }
  if (!parts.length) return {};
  return parts.length === 1 ? parts[0]! : { $and: parts };
}

/** Extended JSON from aggregateRaw back to the values Prisma returns. */
function out(f: Field | undefined, v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (isPlain(v)) {
    if ('$date' in v) {
      const d = v.$date as unknown;
      return new Date(typeof d === 'string' || typeof d === 'number' ? d : Number((d as Data)?.$numberLong));
    }
    if ('$oid' in v) return String(v.$oid);
    const n = v.$numberLong ?? v.$numberInt ?? v.$numberDouble ?? v.$numberDecimal;
    if (n !== undefined) return Number(n);
  }
  if (f?.type === 'DateTime' && typeof v === 'string') return new Date(v);
  return v;
}

type Agg = { aggregateRaw(a: { pipeline: Prisma.InputJsonValue[] }): PromiseLike<unknown> };

const AGG_KEYS = ['_count', '_sum', '_avg', '_min', '_max'] as const;

/** Accumulators for _count/_sum/_avg/_min/_max selections. Names: c_x, s_x, sn_x (non-null count), a_x, mn_x, mx_x. */
function accumulators(model: string, args: Data): { acc: Data; read: (row: Data) => Data } {
  const map = fields(model)!;
  const acc: Data = {};
  const readers: ((row: Data, o: Data) => void)[] = [];
  for (const key of AGG_KEYS) {
    const sel = args[key];
    if (sel === undefined || sel === false) continue;
    if (key === '_count' && sel === true) {
      acc.c__all = { $sum: 1 };
      readers.push((r, o) => (o._count = out(undefined, r.c__all) ?? 0));
      continue;
    }
    if (!isPlain(sel)) no();
    const names = Object.entries(sel as Data).filter(([, on]) => on === true).map(([n]) => n);
    if (Object.values(sel as Data).some((on) => on !== true && on !== false && on !== undefined)) no();
    for (const n of names) {
      if (key === '_count' && n === '_all') {
        acc.c__all = { $sum: 1 };
        continue;
      }
      const f = map.get(n);
      if (!f || (f.kind !== 'scalar' && f.kind !== 'enum') || f.isList || f.type === 'Json') no();
      const c = `$${col(model, n)}`;
      if (key === '_count') acc[`c_${n}`] = { $sum: { $cond: [{ $ne: [{ $ifNull: [c, null] }, null] }, 1, 0] } };
      if (key === '_sum') {
        if (!['Int', 'Float', 'Decimal'].includes(f!.type)) no();
        acc[`s_${n}`] = { $sum: c };
        acc[`sn_${n}`] = { $sum: { $cond: [{ $isNumber: c }, 1, 0] } };
      }
      if (key === '_avg') {
        if (!['Int', 'Float', 'Decimal'].includes(f!.type)) no();
        acc[`a_${n}`] = { $avg: c };
      }
      if (key === '_min') acc[`mn_${n}`] = { $min: c };
      if (key === '_max') acc[`mx_${n}`] = { $max: c };
    }
    readers.push((r, o) => {
      const v: Data = {};
      for (const n of names) {
        const f = map.get(n);
        if (key === '_count') v[n] = n === '_all' ? (out(undefined, r.c__all) ?? 0) : (out(undefined, r[`c_${n}`]) ?? 0);
        if (key === '_sum') v[n] = Number(out(undefined, r[`sn_${n}`]) ?? 0) > 0 ? out(f, r[`s_${n}`]) : null;
        if (key === '_avg') v[n] = out(f, r[`a_${n}`]);
        if (key === '_min') v[n] = out(f, r[`mn_${n}`]);
        if (key === '_max') v[n] = out(f, r[`mx_${n}`]);
      }
      o[key] = v;
    });
  }
  return { acc, read: (row) => readers.reduce((o, fn) => (fn(row, o), o), {} as Data) };
}

/**
 * Runs count/groupBy/aggregate as a pipeline, or returns undefined when the arguments have a shape
 * this file does not take (the caller then runs Prisma's own query).
 */
export async function fastGroup(delegate: Agg, model: string, operation: string, args: Data | undefined, ids: IdReader): Promise<{ result: unknown } | undefined> {
  if (!FAST_MODELS.has(model) || !FAST_OPS.has(operation)) return undefined;
  const a = args ?? {};
  try {
    const allowed: Record<string, string[]> = {
      count: ['where', 'select'],
      groupBy: ['where', 'by', 'orderBy', 'take', 'skip', ...AGG_KEYS],
      aggregate: ['where', ...AGG_KEYS],
    };
    for (const k of Object.keys(a)) if (a[k] !== undefined && !allowed[operation]!.includes(k)) no();
    const match = await toMatch(model, a.where, ids);
    const head = Object.keys(match).length ? [{ $match: match }] : [];

    if (operation === 'count') {
      const sel = a.select;
      if (sel === undefined || sel === true) {
        const rows = (await delegate.aggregateRaw({ pipeline: [...head, { $count: 'n' }] as Prisma.InputJsonValue[] })) as Data[];
        return { result: rows.length ? Number(out(undefined, rows[0]!.n)) : 0 };
      }
      const { acc, read } = accumulators(model, { _count: sel });
      const rows = (await delegate.aggregateRaw({ pipeline: [...head, { $group: { _id: null, ...acc } }] as Prisma.InputJsonValue[] })) as Data[];
      return { result: (read(rows[0] ?? {})._count as Data) ?? {} };
    }

    if (operation === 'aggregate') {
      const { acc, read } = accumulators(model, a);
      const rows = (await delegate.aggregateRaw({ pipeline: [...head, { $group: { _id: null, ...acc } }] as Prisma.InputJsonValue[] })) as Data[];
      return { result: read(rows[0] ?? {}) };
    }

    // groupBy
    const by = (Array.isArray(a.by) ? a.by : [a.by]) as string[];
    const map = fields(model)!;
    if (!by.length) no();
    for (const b of by) {
      const f = map.get(b);
      if (typeof b !== 'string' || !f || (f.kind !== 'scalar' && f.kind !== 'enum') || f.isList || f.type === 'Json') no();
    }
    const { acc, read } = accumulators(model, a);
    const id = Object.fromEntries(by.map((b, i) => [`k${i}`, { $ifNull: [`$${col(model, b)}`, null] }]));
    // orderBy: by fields, or _count/_sum/_avg/_min/_max of a field (which must also be selected).
    const sort: Data = {};
    for (const o of a.orderBy === undefined ? [] : Array.isArray(a.orderBy) ? a.orderBy : [a.orderBy]) {
      if (!isPlain(o)) no();
      for (const [k, v] of Object.entries(o as Data)) {
        const dir = (d: unknown) => (d === 'asc' ? 1 : d === 'desc' ? -1 : no());
        const i = by.indexOf(k);
        if (i >= 0) sort[`_id.k${i}`] = dir(v);
        else if ((AGG_KEYS as readonly string[]).includes(k) && isPlain(v)) {
          const pre = { _count: 'c_', _sum: 's_', _avg: 'a_', _min: 'mn_', _max: 'mx_' }[k as (typeof AGG_KEYS)[number]];
          for (const [n, d] of Object.entries(v as Data)) {
            const name = k === '_count' && n === '_all' ? 'c__all' : `${pre}${n}`;
            if (!(name in acc)) {
              if (k !== '_count') no();
              acc[name] = n === '_all' ? { $sum: 1 } : { $sum: { $cond: [{ $ne: [{ $ifNull: [`$${col(model, n)}`, null] }, null] }, 1, 0] } };
            }
            sort[name] = dir(d);
          }
        } else no();
      }
    }
    if ((a.take !== undefined || a.skip !== undefined) && !Object.keys(sort).length) no();
    const take = a.take === undefined ? undefined : typeof a.take === 'number' && a.take >= 0 ? a.take : no();
    const skip = a.skip === undefined ? undefined : typeof a.skip === 'number' && a.skip >= 0 ? a.skip : no();
    const tail: Data[] = [];
    // Equal counts in a stable order (by the group keys).
    if (Object.keys(sort).length) tail.push({ $sort: { ...sort, ...Object.fromEntries(by.map((_, i) => [`_id.k${i}`, 1]).filter(([k]) => !(k in sort))) } });
    if (skip) tail.push({ $skip: skip });
    if (take !== undefined) tail.push({ $limit: take });
    if (take === 0) return { result: [] };
    const rows = (await delegate.aggregateRaw({ pipeline: [...head, { $group: { _id: id, ...acc } }, ...tail] as Prisma.InputJsonValue[] })) as Data[];
    const result = rows.map((r) => {
      const k = (r._id ?? {}) as Data;
      const o: Data = {};
      by.forEach((b, i) => (o[b] = out(map.get(b), k[`k${i}`])));
      return { ...o, ...read(r) };
    });
    return { result };
  } catch (e) {
    if (e instanceof Unsupported) return undefined;
    throw e;
  }
}

export const fastGroupsMode = () => (process.env.FAST_GROUPS ?? 'on').toLowerCase();

/** Order-insensitive comparison of two results, for FAST_GROUPS=check. */
export function sameResult(x: unknown, y: unknown): boolean {
  const norm = (v: unknown): unknown => {
    if (v instanceof Date) return v.toISOString();
    if (typeof v === 'number') return Math.round(v * 1e6) / 1e6;
    if (Array.isArray(v)) return v.map(norm).map((e) => JSON.stringify(e)).sort();
    if (isPlain(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
    return v;
  };
  return JSON.stringify(norm(x)) === JSON.stringify(norm(y));
}
