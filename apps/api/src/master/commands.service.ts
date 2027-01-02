import { HttpException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { fromMaster } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import type { ConsoleUser } from '../console/console-auth';
import { PERMISSION_KEYS } from '../console/permissions';
import { PrismaService } from '../prisma/prisma.service';
import { MasterActions } from './actions';
import { Command, COMMANDS, Context, Done, Field } from './commands';
import { LISTS } from './manifest';
import { onto, Undo } from './preview';
import { DAY, Row, Scalar } from './rows';

const value = z.union([z.string().max(4000), z.number(), z.boolean(), z.null()]);
export const commandBody = z.object({ id: z.string().min(8).max(100), mode: z.enum(['preview', 'execute']), type: z.string().max(64), targetId: z.string().min(1).max(200).nullable(), params: z.record(z.string().max(64), value), baseVersion: z.string().max(200).nullable() });
type Body = z.infer<typeof commandBody>;
interface Change { field: string; label: string; from: Scalar; to: Scalar }
export interface Result { outcome: 'preview' | 'applied' | 'refused' | 'conflict'; message?: string; changes: Change[]; warnings: string[]; version: string | null; client: { id: string; name: string } | null; targetLabel: string | null }

const KEEP_DAYS = 90;
const NEW: Row = { id: '', version: '', label: '', fields: {} };
const answer = (outcome: Result['outcome'], more: Partial<Result> = {}): Result => ({ changes: [], warnings: [], version: null, client: null, targetLabel: null, ...more, outcome, ...(more.message ? { message: more.message.slice(0, 1000) } : {}) });

/** The same checks as the Master Console makes before it sends (packages/contract/src/params.ts). */
export function checkParams(fields: Field[], input: Record<string, Scalar>): { params: Record<string, Scalar | undefined>; problem: string | null } {
  const params: Record<string, Scalar | undefined> = {};
  const problems = Object.keys(input).filter((k) => !fields.some((f) => f.key === k)).map((k) => `${k} is not part of this change`);
  for (const f of fields) {
    const v = input[f.key];
    if (v === undefined || v === null || v === '') { if (f.required) problems.push(`${f.label} is required`); continue; }
    const allowed = (x: string) => !f.options || f.options.some((o) => o.value === x);
    const ok = f.kind === 'number' ? typeof v === 'number' && Number.isFinite(v) && v >= (f.min ?? -Infinity) && v <= (f.max ?? Infinity)
      : f.kind === 'boolean' ? typeof v === 'boolean'
        : typeof v === 'string' && (f.kind === 'select' ? allowed(v) : f.kind === 'multiselect' ? v.split(',').every(allowed) : f.kind === 'date' ? /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) : true);
    if (ok) params[f.key] = v; else problems.push(`${f.label} is not valid`);
  }
  return { params, problem: problems.length ? `${problems.join('. ')}.` : null };
}

/** SampTrek's own words for why it said no; null when something broke. */
function reason(e: unknown, fields: Field[]): string | null {
  if (!(e instanceof HttpException) || e.getStatus() >= 500 && e.getStatus() !== 503) return null;
  const r = e.getResponse() as string | { message?: string | string[]; issues?: { path: string; message: string }[] };
  if (typeof r === 'string') return r;
  if (r.issues?.length) return r.issues.map((i) => { const label = fields.find((f) => f.key === i.path)?.label; return label ? `${label}: ${i.message}` : i.message; }).join('. ');
  return (Array.isArray(r.message) ? r.message.join('. ') : r.message) ?? e.message;
}

/** Makes the changes of the Master Samp Console, each command id once (docs/MASTER_CONSOLE.md). */
@Injectable()
export class MasterCommands {
  private readonly log = new Logger('MasterConsole');

  constructor(private readonly prisma: PrismaService, private readonly actions: MasterActions) {}

  async run(by: { id: string; name: string }, b: Body): Promise<Result> {
    const command = COMMANDS.find((c) => c.type === b.type)!;
    const { params, problem } = checkParams(command.fields, b.params);
    if (b.mode === 'execute') {
      const earlier = await this.earlier(b.id);
      if (earlier) return earlier;
    }
    if (problem) return answer('refused', { message: problem });
    if (!!command.target !== !!b.targetId) return answer('refused', { message: command.target ? 'Choose a record first.' : 'This change has no record of its own.' });
    const before = command.target ? await this.actions.lists.one(command.target, b.targetId!) : NEW;
    if (!before) return answer('refused', { message: 'This record is not there any more.' });
    const about = { client: before.client ?? null, targetLabel: before.label || null, version: before.version || null };
    if (command.target && before.commands && !before.commands.includes(command.type)) return answer('refused', { ...about, message: 'This cannot be done with the record as it is now.' });
    if (b.mode === 'execute' && command.target && b.baseVersion !== before.version) return answer('conflict', { ...about, message: 'Someone changed this record in the meantime. Look at it again first.' });

    const ownerId = await this.actions.console.ownerOrg();
    const u: AuthUser = { id: `master:${by.id}`, name: `${by.name} (Master Console)`, email: '', role: 'ADMIN', organizationId: ownerId, superAdmin: true };
    const person: ConsoleUser = { id: u.id, name: by.name, email: '', role: 'OWNER', owner: true, superAdmin: true, twoStep: true, fromMaster: true, permissions: PERMISSION_KEYS, actor: u };
    const context = (s: MasterActions): Context => ({ s, u, person, id: before.id, p: params, before });
    return b.mode === 'preview' ? this.preview(command, context, about) : this.execute(command, context(this.actions), about, b);
  }

  private async preview(command: Command, context: (s: MasterActions) => Context, about: Partial<Result>): Promise<Result> {
    let result: Result | null = null;
    try {
      const warnings = ((await command.warn?.(context(this.actions))) ?? []).filter((w): w is string => !!w).map((w) => w.slice(0, 500));
      if (command.outside) return answer('preview', { ...about, warnings: [...warnings, command.outside] });
      await this.prisma.$transaction(async (tx) => {
        const c = context(onto(this.actions, tx, this.prisma));
        const { changes, label } = await this.changes(command, c, await command.run(c));
        result = answer('preview', { ...about, targetLabel: about.targetLabel ?? label, changes, warnings });
        throw new Undo();
      }, { maxWait: 10_000, timeout: 30_000 });
    } catch (e) {
      if (e instanceof Undo && result) return result;
      const message = reason(e, command.fields);
      if (!message) { this.log.error(`Preview of ${command.type} failed: ${(e as Error).stack}`); return answer('refused', { ...about, message: 'SampTrek could not work out this change.' }); }
      return answer('refused', { ...about, message });
    }
    throw new Error('A preview always ends by undoing itself');
  }

  private async execute(command: Command, c: Context, about: Partial<Result>, b: Body): Promise<Result> {
    // The id is taken before anything happens, so the same command never runs twice, also not at the same moment.
    try {
      await this.prisma.masterCommand.create({ data: { id: b.id, type: command.type, expiresAt: new Date(Date.now() + KEEP_DAYS * DAY) } });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return (await this.earlier(b.id))!;
      throw e;
    }
    const store = { name: c.u.name, recorded: false };
    const result = await fromMaster.run(store, async () => {
      try {
        const done = await command.run(c);
        const { changes, version, label, client } = await this.changes(command, c, done);
        if (!store.recorded) await c.s.console.record(c.u, command.type.replace(/[.-]/g, '_'), command.target ?? command.list ?? 'command', c.id || done?.id || command.type, { label: about.targetLabel ?? label });
        return answer('applied', { ...about, client: about.client ?? client, targetLabel: about.targetLabel ?? label, version, changes, warnings: done?.warnings ?? [], message: done?.message });
      } catch (e) {
        const message = reason(e, command.fields);
        if (!message) this.log.error(`${command.type} failed: ${(e as Error).stack}`);
        return answer('refused', { ...about, message: message ?? 'SampTrek had a problem with this change. Look at the record before you try again.' });
      }
    });
    await this.prisma.masterCommand.update({ where: { id: b.id }, data: { result: result as unknown as Prisma.InputJsonValue } });
    void this.prisma.masterCommand.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => undefined);
    return result;
  }

  private async earlier(id: string): Promise<Result | null> {
    const saved = await this.prisma.masterCommand.findUnique({ where: { id } });
    if (!saved) return null;
    return (saved.result as unknown as Result | null) ?? answer('refused', { message: 'This change was started, and its result is not known yet. Look at the record before you try again.' });
  }

  /** What is different now, field by field. A new record shows its filled-in fields, a removed one that it is gone. */
  private async changes(command: Command, c: Context, done: Done | void) {
    const made = done?.id;
    const list = (command.target ?? command.list)!;
    const after = await c.s.lists.one(list, made ?? c.id);
    const before = made ? NEW : c.before;
    if (!after) return { changes: [{ field: 'record', label: 'Record', from: c.before.label, to: null }], version: null, label: c.before.label, client: null };
    const columns = LISTS.find((l) => l.resource === list)!.columns as readonly { key: string; label: string }[];
    const fields = COMMANDS.filter((x) => (x.target ?? x.list) === list).flatMap((x) => x.fields);
    const label = (key: string) => columns.find((x) => x.key === key)?.label ?? command.fields.find((f) => f.from === key || f.key === key)?.label ?? fields.find((f) => f.from === key || f.key === key)?.label;
    const changes = Object.entries(after.fields).flatMap(([field, to]): Change[] => {
      const from = before.fields[field] ?? null;
      const name = label(field);
      return name && from !== to ? [{ field, label: name, from, to }] : [];
    });
    return { changes, version: after.version, label: after.label, client: after.client ?? null };
  }
}
