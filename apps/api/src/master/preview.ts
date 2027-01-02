/**
 * A preview of a change from the Master Samp Console runs the same services as the change itself, on copies that work
 * inside one database transaction. The transaction is undone afterwards, and no email leaves.
 */
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';

/** Thrown to undo the transaction. */
export class Undo extends Error {}

type Raw = Record<string, unknown>;
/** The transaction in the place of the database: inner transactions join it, and raw commands may only read. */
function inside(tx: object, db: PrismaService): PrismaService {
  const proxy: PrismaService = new Proxy(tx, {
    get(target, key) {
      if (key === '$transaction') {
        return async (work: unknown) => {
          if (typeof work === 'function') return (work as (t: unknown) => unknown)(proxy);
          const out = [];
          for (const w of work as Promise<unknown>[]) out.push(await w);
          return out;
        };
      }
      if (key === '$runCommandRaw') {
        return async (cmd: Raw) => {
          // A number from a sequence is looked up, not used up (prisma/compat.ts nextSequence).
          if (cmd.findAndModify === 'counters') {
            const r = (await db.$runCommandRaw({ find: 'counters', filter: cmd.query as never, limit: 1 })) as { cursor: { firstBatch: { value: number | { $numberLong: string } }[] } };
            const v = r.cursor.firstBatch[0]?.value ?? 0;
            return { value: { value: (typeof v === 'number' ? v : Number(v.$numberLong)) + (cmd.update as { $inc: { value: number } }).$inc.value } };
          }
          if (!['find', 'aggregate', 'count', 'ping'].includes(Object.keys(cmd)[0])) throw new Error('A preview cannot write directly');
          return db.$runCommandRaw(cmd as never);
        };
      }
      return Reflect.get(target, key, target);
    },
  }) as unknown as PrismaService;
  return proxy;
}

const isService = (v: unknown): v is object => typeof v === 'object' && v !== null && !!Reflect.getMetadata('__injectable__', v.constructor);

/** A copy of a service, and of the services it uses, with the transaction as their database. */
export function onto<T extends object>(service: T, tx: object, db: PrismaService): T {
  const base = inside(tx, db);
  const done = new Map<object, object>();
  const copy = (from: object): object => {
    const known = done.get(from);
    if (known) return known;
    const to = Object.create(Object.getPrototypeOf(from)) as Record<string, unknown>;
    done.set(from, to);
    for (const [k, v] of Object.entries(from)) to[k] = v === db ? base : v instanceof Map ? new Map(v) : isService(v) ? copy(v) : v;
    if (from instanceof MailService) to.send = async () => ({ messageId: undefined });
    if ('onEvent' in to) to.onEvent = async () => undefined; // automatic rules act on the change, not on its preview
    return to;
  };
  return copy(service) as T;
}
