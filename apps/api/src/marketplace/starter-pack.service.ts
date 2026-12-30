/**
 * The Marketplace starter pack (docs/MARKETPLACE_STARTER_PACK.md): a fresh server loads the real rate card and the
 * T2O, MFR and MHO attribute catalogues by itself, so the Marketplace prices and targets from the first start.
 *
 * The pack is a folder of the original files (assets/marketplace-pack, or MARKETPLACE_PACK_DIR): rate-card.html
 * (or .json / .xlsx …, anything the rate card import reads) and t2o.xlsx, mfr.xlsx, mho.xlsx. Each item is loaded
 * once, only while the server has none of its kind: a server that already has a rate card or a panel's catalogue
 * is never changed, and a version the admins replace later is never brought back. The rate card is activated.
 * The same files uploaded later by hand are recognised as already imported (same SHA-256).
 */
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { Panel, PANEL_NAMES, PANELS } from './catalogue-rules';
import { Actor, CatalogueService } from './catalogue.service';
import { RateCardService } from './rate-card.service';

const RATE_CARD_FILE = /^rate-card\.(html?|json|xlsx|csv|docx)$/i;
/** A LOADING row older than this is a server that stopped mid-way: the item is tried again. */
const STALE_MS = 15 * 60_000;

export interface PackItem { id: string; label: string; file: string | null; state: 'loaded' | 'skipped' | 'missing' | 'failed' | 'pending' | 'loading'; detail?: string }

@Injectable()
export class StarterPackService implements OnApplicationBootstrap {
  private readonly log = new Logger('StarterPack');
  private running: Promise<PackItem[]> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly catalogue: CatalogueService,
    private readonly rateCards: RateCardService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test' || process.env.MARKETPLACE_PACK === 'off') return;
    // After start-up, so a large catalogue never delays the API answering.
    setTimeout(() => {
      this.load(null, 'start').then((items) => {
        const done = items.filter((i) => i.state === 'loaded');
        if (done.length) this.log.log(`Loaded ${done.map((i) => i.label).join(', ')}.`);
        for (const i of items.filter((x) => x.state === 'failed')) this.log.error(`${i.label}: ${i.detail}`);
      }).catch((e: Error) => this.log.error(`Could not load the Marketplace starter pack: ${e.message}`));
    }, 3000).unref();
  }

  dir() {
    const own = process.env.MARKETPLACE_PACK_DIR?.trim();
    if (own) return resolve(own);
    const dirs = [join(__dirname, '../../assets/marketplace-pack'), join(process.cwd(), 'assets/marketplace-pack'), join(process.cwd(), 'apps/api/assets/marketplace-pack')];
    return resolve(dirs.find((d) => existsSync(d)) ?? dirs[0]!);
  }

  private files() {
    const dir = this.dir();
    const names = existsSync(dir) ? readdirSync(dir) : [];
    const rateCard = names.find((n) => RATE_CARD_FILE.test(n)) ?? null;
    const panels = Object.fromEntries(PANELS.map((p) => [p, names.find((n) => n.toLowerCase() === `${p}.xlsx`) ?? null])) as Record<Panel, string | null>;
    return { dir, rateCard, panels };
  }

  /** What the pack holds and what this server took from it. */
  async status() {
    const f = this.files();
    const runs = new Map((await this.prisma.starterPackRun.findMany()).map((r) => [r.id, r]));
    const hasRateCard = (await this.prisma.rateCardVersion.count()) > 0;
    const items: PackItem[] = [];
    const state = async (id: string, label: string, file: string | null, has: boolean): Promise<PackItem> => {
      const run = runs.get(id);
      if (run?.status === 'DONE') return { id, label, file: run.fileName, state: 'loaded' };
      if (run?.status === 'LOADING' && Date.now() - run.updatedAt.getTime() < STALE_MS) return { id, label, file: run.fileName, state: 'loading' };
      if (run?.status === 'FAILED') return { id, label, file: run.fileName, state: 'failed', detail: run.error ?? undefined };
      if (has) return { id, label, file, state: 'skipped', detail: 'The server already had one.' };
      if (!file) return { id, label, file, state: 'missing', detail: 'Not in the pack folder.' };
      return { id, label, file, state: 'pending' };
    };
    items.push(await state('rate-card', 'Rate card', f.rateCard, hasRateCard));
    for (const p of PANELS) items.push(await state(`catalogue:${p}`, `${PANEL_NAMES[p]} attributes`, f.panels[p], (await this.prisma.catalogueImport.count({ where: { panel: p, status: { not: 'IMPORTING' } } })) > 0));
    return { dir: f.dir, items };
  }

  /** Loads every item the server does not have yet. One run at a time per process; a row per item locks across processes. */
  load(user: AuthUser | null, trigger: 'start' | 'admin'): Promise<PackItem[]> {
    this.running ??= this.run(user, trigger).finally(() => { this.running = null; });
    return this.running;
  }

  private async run(user: AuthUser | null, trigger: string): Promise<PackItem[]> {
    const actor = await this.actor(user);
    if (!actor) return [{ id: 'rate-card', label: 'Starter pack', file: null, state: 'pending', detail: 'No organisation yet: the pack loads on the next start after create-admin.' }];
    const f = this.files();
    if (f.rateCard && (await this.prisma.rateCardVersion.count()) === 0) {
      await this.item(actor, trigger, 'rate-card', f.rateCard, async (buf) => {
        const { data, source } = await this.rateCards.read(null, f.rateCard!, buf);
        data.notes = [`Loaded from the SampTrek starter pack (${f.rateCard}).`, ...(data.notes ?? [])];
        const v = await this.rateCards.create(actor, { data, source, fileName: f.rateCard!, fileHash: createHash('sha256').update(buf).digest('hex'), label: 'Starter pack' });
        // Only when nobody activated another version meanwhile.
        if (!(await this.prisma.rateCardVersion.findFirst({ where: { status: 'ACTIVE' }, select: { id: true } }))) await this.rateCards.activate(actor, v.id);
        return v.id;
      });
    }
    for (const p of PANELS) {
      const file = f.panels[p];
      if (!file || (await this.prisma.catalogueImport.count({ where: { panel: p } })) > 0) continue;
      await this.item(actor, trigger, `catalogue:${p}`, file, async (buf) => {
        const r = await this.catalogue.importWorkbook(actor, { originalname: file, size: buf.length, buffer: buf }, { panel: p });
        return r.import?.id ?? null;
      });
    }
    return (await this.status()).items;
  }

  /** Runs one item under its lock row. */
  private async item(actor: Actor, trigger: string, id: string, file: string, load: (buf: Buffer) => Promise<string | null>) {
    const prev = await this.prisma.starterPackRun.findUnique({ where: { id } });
    if (prev?.status === 'DONE') return;
    if (prev?.status === 'LOADING' && Date.now() - prev.updatedAt.getTime() < STALE_MS) return; // another process is on it
    try {
      if (prev) await this.prisma.starterPackRun.update({ where: { id, updatedAt: prev.updatedAt }, data: { status: 'LOADING', error: null, fileName: file, trigger } });
      else await this.prisma.starterPackRun.create({ data: { id, status: 'LOADING', fileName: file, trigger } });
    } catch {
      return; // another process took the lock first
    }
    try {
      const entityId = await load(readFileSync(join(this.dir(), file)));
      await this.prisma.starterPackRun.update({ where: { id }, data: { status: 'DONE', entityId } });
      await this.audit.record({ organizationId: actor.organizationId, actorId: actor.id, action: 'marketplace.starter_pack_loaded', entityType: 'StarterPackRun', entityId: id, detail: { file, trigger, entityId } });
    } catch (e) {
      const msg = (e as { response?: { message?: string } }).response?.message ?? (e as Error).message;
      await this.prisma.starterPackRun.update({ where: { id }, data: { status: 'FAILED', error: String(msg).slice(0, 500) } });
    }
  }

  /** The person who pressed the button, or the server itself on behalf of the organisation that runs it. */
  private async actor(user: AuthUser | null): Promise<Actor | null> {
    if (user) return { id: user.id, organizationId: user.organizationId };
    const o = (await this.prisma.organization.findFirst({ where: { platformOwner: true }, orderBy: { createdAt: 'asc' }, select: { id: true } }))
      ?? (await this.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } }));
    return o ? { id: null, organizationId: o.id } : null;
  }
}
