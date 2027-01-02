import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';

export type Scalar = string | number | boolean | null;
export type Value = Scalar | Date | undefined;
/** `id` reads one record of a list, `parent` a list that stands inside a record. */
export interface Query { q?: string; after?: string; limit: number; id?: string; parent?: string }
export interface Client { id: string; name: string }
export interface Row { id: string; version: string; label: string; fields: Record<string, Scalar>; commands?: string[]; client?: Client }
export interface Page { items: Row[]; next: string | null; total?: number }
export type Kind = 'text' | 'number' | 'date' | 'status' | 'boolean';
export type Section =
  | { kind: 'facts'; title: string; facts: { label: string; value: Scalar; kind: Kind }[] }
  | { kind: 'table'; title: string; columns: { key: string; label: string; kind: Kind }[]; rows: Record<string, Scalar>[] }
  | { kind: 'messages'; title: string; messages: { who: string; at: string; text: string; note?: string }[] };

export const DAY = 86_400_000;
export const words = (s: string) => { const t = s.replace(/[_.]/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
export const has = (q: string) => ({ contains: q, mode: 'insensitive' as const });
/** A date for a date input. */
export const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null;
export const scalar = (v: Value): Scalar => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.slice(0, 4000) : v ?? null);

/** These move by themselves while a client works, so they do not make a record "changed since you looked". */
const MOVING = new Set(['lastActiveAt', 'lastLoginAt', 'users', 'projects', 'organisations', 'uses', 'runs', 'lastRunAt', 'accounts', 'answers', 'lastTestAt']);

/** One record. The version changes whenever a field here changes. */
export function row(id: string, label: string, input: Record<string, Value>, more: { commands?: (string | false | null | undefined)[]; client?: Client } = {}): Row {
  const fields = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, scalar(v)]));
  const still = Object.entries(fields).filter(([k]) => !MOVING.has(k));
  return {
    id, version: createHash('sha256').update(JSON.stringify(still)).digest('base64url').slice(0, 22), label: label.slice(0, 300), fields,
    ...(more.commands ? { commands: more.commands.filter((c): c is string => !!c) } : {}), ...(more.client ? { client: more.client } : {}),
  };
}
/** What leaves SampTrek: without the client, which is only for the answer to a command. */
export const shown = ({ client: _client, ...r }: Row) => r;

export function offset(q: Query) {
  if (q.after && !/^\d{1,7}$/.test(q.after)) throw new BadRequestException('Unknown page');
  return Number(q.after ?? 0);
}
export const paged = (items: Row[], from: number, limit: number, total: number): Page => ({ items, next: from + limit < total ? String(from + limit) : null, total });
/** For short lists: search and paging happen here. */
export function whole(rows: Row[], q: Query): Page {
  const from = offset(q);
  const needle = q.q?.toLowerCase();
  const found = rows.filter((r) => (!q.id || r.id === q.id) && (!needle || Object.values(r.fields).join('\n').toLowerCase().includes(needle)));
  return paged(found.slice(from, from + q.limit), from, q.limit, found.length);
}

export const cols = (c: Record<string, [label: string, kind?: Kind]>) => Object.entries(c).map(([key, [label, kind = 'text']]) => ({ key, label, kind }));
export const facts = (title: string, f: Record<string, [Value, Kind?]>): Section => ({ kind: 'facts', title, facts: Object.entries(f).map(([label, [v, kind = 'text']]) => ({ label, value: scalar(v), kind })) });
export const table = (title: string, columns: Record<string, [label: string, kind?: Kind]>, rows: Record<string, Value>[]): Section => ({
  kind: 'table', title, columns: Object.entries(columns).map(([key, [label, kind = 'text']]) => ({ key, label, kind })),
  rows: rows.slice(0, 200).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, scalar(v)]))),
});
