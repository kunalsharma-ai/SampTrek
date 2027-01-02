/**
 * What SampTrek tells SampBidx on its own (docs/SAMPBIDX_INTEGRATION.md, changes 8, 9 and 11):
 *
 * - Progress: every minute the markets that changed are read again, and a project whose whole
 *   completion percentage moved gets a new syncChangedAt. Respondents never wait for this.
 * - Events: projects whose syncChangedAt moved are sent as project.created / project.updated, at
 *   most one open event per project, sent 30 seconds after the change so a burst becomes one event.
 *   Payment changes are sent as project.payment_updated.
 * - Delivery: signed X-Samp-* headers (specification part 6). The body and event id are fixed at
 *   the first try; repeats after 1, 5, 15 and 60 minutes, then hourly, keep both.
 */
import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { decryptSecret } from '../auth/totp';
import { isPermanentFailure } from '../callbacks/callbacks.service';
import { config } from '../common/config';
import { randomToken } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { signWebhook } from '../webhooks/webhooks.service';
import { completionPercent, projectView, VIEW_SELECT, ViewProject } from './mapping';
import { switches } from '../switches/switches';

export const sampbidxSecretKey = () => `sampbidx:${config.integrationsEncryptionKey}`;
/** Changes of one project within this time become one event. */
export const COALESCE_MS = 30_000;
const RETRY_MINUTES = [1, 5, 15, 60];
const MAX_ATTEMPTS = 12;

export type SampbidxFetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string; redirect: 'manual'; signal: AbortSignal }) => Promise<{ status: number; text?: () => Promise<string> }>;

/** Projects including those in the recycle bin: naming deletedAt keeps the bin filter out (prisma/compat.ts). */
export const WITH_BIN = { deletedAt: undefined } as const;

@Injectable()
export class SampbidxOutbox {
  private readonly log = new Logger('SampBidx');
  private running = false;
  private lastScan = new Date(Date.now() - 5 * 60_000);
  fetcher: SampbidxFetcher = (url, init) => fetch(url, init);

  constructor(private readonly prisma: PrismaService) {}

  // ---- progress (change 8) ----

  /** Markets changed since the last scan: recompute their projects' whole percentage. */
  async scanProgress(since = this.lastScan) {
    const started = new Date();
    const changed = await this.prisma.projectCountry.findMany({ where: { updatedAt: { gte: new Date(since.getTime() - 5_000) } }, select: { projectId: true }, distinct: ['projectId'] });
    let moved = 0;
    for (const ids of chunks([...new Set(changed.map((c) => c.projectId))], 200)) {
      const projects = await this.prisma.project.findMany({ where: { id: { in: ids }, ...WITH_BIN }, select: { id: true, syncPercent: true, countries: { select: { targetCompletes: true, completes: true } } } });
      for (const p of projects) {
        const now = completionPercent(p.countries);
        if (now === p.syncPercent) continue;
        await this.prisma.project.updateMany({ where: { id: p.id }, data: { syncPercent: now, syncChangedAt: new Date() } });
        moved++;
      }
    }
    this.lastScan = started;
    return moved;
  }

  // ---- events (change 9, 11) ----

  private async connection(organizationId: string) {
    const c = await this.prisma.sampbidxConnection.findUnique({ where: { organizationId } });
    return c?.eventsOn && c.eventsUrl && c.secretEnc ? c : null;
  }

  /** Queues project events for changes older than the coalescing window. */
  async queueChanges(now = new Date()) {
    const conns = await this.prisma.sampbidxConnection.findMany({ where: { eventsOn: true, eventsUrl: { not: null }, secretEnc: { not: null } } });
    let queued = 0;
    for (const c of conns) {
      const cursor = c.eventsCursor ?? c.createdAt;
      const upTo = new Date(now.getTime() - COALESCE_MS);
      if (upTo <= cursor) continue;
      const rows = await this.prisma.project.findMany({
        where: { organizationId: c.organizationId, syncChangedAt: { gt: cursor, lte: upTo }, ...WITH_BIN },
        select: { id: true, syncChangedAt: true },
        orderBy: { syncChangedAt: 'asc' },
        take: 500,
      });
      for (const p of rows) if (await this.enqueue(c.organizationId, p.id, 'project.updated')) queued++;
      const last = rows.length === 500 ? rows[rows.length - 1]!.syncChangedAt! : upTo;
      await this.prisma.sampbidxConnection.update({ where: { id: c.id }, data: { eventsCursor: last } });
    }
    return queued;
  }

  /** One open (not yet tried) event per project and kind; a second change joins it. */
  private async enqueue(organizationId: string, projectId: string, event: 'project.updated' | 'project.payment_updated', dueAt = new Date()) {
    const open = await this.prisma.sampbidxEvent.count({ where: { organizationId, projectId, event: event === 'project.payment_updated' ? event : { in: ['project.created', 'project.updated'] }, state: 'PENDING', attempts: 0 } });
    if (open) return false;
    let name: string = event;
    if (event === 'project.updated' && !(await this.prisma.sampbidxEvent.count({ where: { organizationId, projectId, event: { in: ['project.created', 'project.updated'] } } }))) name = 'project.created';
    await this.prisma.sampbidxEvent.create({ data: { organizationId, projectId, event: name, eventId: `evt_${randomToken(12)}`, dueAt } });
    return true;
  }

  /** An invoice of the project was sent, paid or voided. Never throws. */
  async paymentChanged(organizationId: string, projectId: string) {
    try {
      if (!(await this.connection(organizationId))) return;
      await this.enqueue(organizationId, projectId, 'project.payment_updated', new Date(Date.now() + 5_000));
    } catch (e) {
      this.log.error(`Could not queue a payment event: ${(e as Error).message}`);
    }
  }

  /** Payment status from the project's client invoices (fully paid invoices only; one currency). */
  async payment(projectId: string) {
    const p = await this.prisma.project.findFirst({ where: { id: projectId, ...WITH_BIN }, select: { contractValue: true, contractCurrency: true } });
    const invoices = await this.prisma.invoice.findMany({ where: { projectId, status: { in: ['SENT', 'PAID'] } }, select: { status: true, total: true, currency: true, dueAt: true } });
    const currency = p?.contractCurrency ?? invoices[0]?.currency ?? null;
    const same = invoices.filter((i) => i.currency === currency);
    const paid = same.filter((i) => i.status === 'PAID').reduce((a, i) => a + Number(i.total), 0);
    const open = same.filter((i) => i.status === 'SENT');
    const outstanding = open.reduce((a, i) => a + Number(i.total), 0);
    const invoiced = paid + outstanding;
    const total = p?.contractValue ?? (invoiced || null);
    const status = !same.length ? 'not_invoiced' : !open.length ? (total && paid < total - 0.005 ? 'partially_paid' : 'paid') : paid > 0 ? 'partially_paid' : 'invoiced';
    const due = open.map((i) => i.dueAt).filter((d): d is Date => !!d).sort((a, b) => +a - +b)[0];
    const r2 = (n: number | null) => (n == null ? null : Math.round(n * 100) / 100);
    return {
      payment_status: status,
      total_project_value: r2(total),
      amount_received: r2(paid),
      outstanding_amount: r2(total != null ? Math.max(0, total - paid) : outstanding),
      next_payment_due_date: due ? due.toISOString().slice(0, 10) : null,
      currency,
      ...(invoices.length > same.length ? { note: 'Invoices in other currencies are not counted' } : {}),
    };
  }

  /** The body of an event, from the project as it is now. Null when the project is gone. */
  async body(projectId: string, event: string) {
    const p = await this.prisma.project.findFirst({ where: { id: projectId, ...WITH_BIN }, select: VIEW_SELECT });
    if (!p) return null;
    const data = projectView(p as unknown as ViewProject);
    return JSON.stringify({ event, data: event === 'project.payment_updated' ? { project_id: data.project_id, sampbidx_bid_id: data.sampbidx_bid_id, bid_ref: data.bid_ref, updated_at: new Date().toISOString(), ...(await this.payment(projectId)) } : data });
  }

  async send(url: string, secret: string, eventId: string, body: string): Promise<{ status: number; error?: string }> {
    const ts = Math.floor(Date.now() / 1000).toString();
    try {
      const res = await this.fetcher(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'SampTrek-SampBidx/1', 'X-Samp-Timestamp': ts, 'X-Samp-Event-Id': eventId, 'X-Samp-Signature': signWebhook(secret, ts, body) },
        body,
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
      return { status: res.status };
    } catch (e) {
      return { status: 0, error: (e as Error).name === 'TimeoutError' ? 'No answer within 15 seconds' : (e as Error).message.slice(0, 200) };
    }
  }

  /** Sends due events. Rows are claimed with a guarded update, so parallel servers never send one twice. */
  async processDue(limit = 25) {
    const due = await this.prisma.sampbidxEvent.findMany({ where: { state: { in: ['PENDING', 'RETRY_SCHEDULED'] }, dueAt: { lte: new Date() } }, orderBy: { dueAt: 'asc' }, take: limit });
    let sent = 0;
    for (const e of due) {
      const claimed = await this.prisma.sampbidxEvent.updateMany({ where: { id: e.id, state: e.state, attempts: e.attempts }, data: { state: 'SENDING' } });
      if (!claimed.count) continue;
      const c = await this.connection(e.organizationId);
      if (!c) {
        await this.prisma.sampbidxEvent.update({ where: { id: e.id }, data: { state: 'CANCELLED', lastError: 'Events to SampBidx are switched off' } });
        continue;
      }
      const body = e.body ?? (await this.body(e.projectId, e.event));
      if (!body) {
        await this.prisma.sampbidxEvent.update({ where: { id: e.id }, data: { state: 'CANCELLED', lastError: 'The project no longer exists' } });
        continue;
      }
      let secret: string;
      try {
        secret = decryptSecret(c.secretEnc!, sampbidxSecretKey());
      } catch {
        await this.prisma.sampbidxEvent.update({ where: { id: e.id }, data: { state: 'FAILED', body, lastError: 'The signing secret cannot be read. Enter it again in Settings.' } });
        continue;
      }
      sent++;
      const r = await this.send(c.eventsUrl!, secret, e.eventId, body);
      const attempts = e.attempts + 1;
      const ok = r.status >= 200 && r.status < 300;
      const state = ok ? 'DELIVERED' : r.status && isPermanentFailure(r.status) && r.status !== 409 ? 'FAILED' : attempts >= MAX_ATTEMPTS ? 'DEAD_LETTER' : 'RETRY_SCHEDULED';
      const error = ok ? null : r.error ?? `HTTP ${r.status}`;
      await this.prisma.sampbidxEvent.update({
        where: { id: e.id },
        data: { state, attempts, body, lastStatusCode: r.status || null, lastError: error, sentAt: ok ? new Date() : null, dueAt: new Date(Date.now() + (RETRY_MINUTES[attempts - 1] ?? 60) * 60_000) },
      });
      await this.prisma.sampbidxConnection.update({ where: { id: c.id }, data: ok ? { lastSuccessAt: new Date() } : { lastErrorAt: new Date(), lastError: `${e.event}: ${error}` } });
      await this.prisma.sampbidxLog.create({ data: { organizationId: e.organizationId, direction: 'OUT', action: e.event, projectId: e.projectId, ok, httpStatus: r.status || null, message: ok ? `Delivered (${e.eventId})` : `${error}${state === 'RETRY_SCHEDULED' ? `, tried ${attempts} time${attempts === 1 ? '' : 's'}, next try later` : ''}` } });
    }
    return sent;
  }

  @Interval(10_000)
  async tick() {
    if (switches.closed) return;
    if (!config.callbackWorkerEnabled || this.running) return;
    this.running = true;
    try {
      await this.queueChanges();
      await this.processDue();
    } catch (e) {
      this.log.error(`SampBidx events failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  @Interval(60_000)
  async progressTick() {
    if (switches.closed) return;
    if (!config.callbackWorkerEnabled) return;
    try {
      await this.scanProgress();
    } catch (e) {
      this.log.error(`SampBidx progress scan failed: ${(e as Error).message}`);
    }
  }
}

function chunks<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

@Global()
@Module({ providers: [SampbidxOutbox], exports: [SampbidxOutbox] })
export class SampbidxOutboxModule {}
