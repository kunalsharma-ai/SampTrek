/**
 * Rate card versions and the CPI / feasibility simulator (docs/MARKETPLACE_RATE_CARD.md).
 *
 * Versions: an import or a copy is a DRAFT. A DRAFT can be edited, deleted or activated. Activating retires the
 * previous ACTIVE version in the same transaction, so exactly one version prices new quotes. An ACTIVE or RETIRED
 * version is never changed: to change prices, copy it, edit the copy, activate the copy. Projects keep the version
 * they were priced on (stored with the quote, PR D), so activating a new version never changes approved pricing.
 *
 * Simulator: the Marketplace engine (pricing-engine.ts) run on catalogue attributes. Selections name the panel's
 * original attribute key and saved values; labels shown are the attribute's short name, never the question.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { Panel } from './catalogue-rules';
import { settingErrors } from './catalogue.service';
import { EngineError, EngineInput, EngineSelection, estimate, MARKETPLACE_AUDIENCES, MarketplaceAudience } from './pricing-engine';
import { MarketRow, normalise, parseRateCardHtml, parseRateCardJson, RateCardData, RateCardFormatError, RateCardSettings } from './rate-card-import';

export const MAX_RATE_CARD_BYTES = 10 * 1024 * 1024;
/** Options read for a list attribute (cities, states); beyond this only the count is used. */
const LIST_READ = 200;
const ISO2 = /^[A-Z]{2}$/;

export interface SimulateSelection {
  panel: Panel; key: string; chosen: string[];
  mode?: 'target' | 'soft' | 'hard'; targets?: Record<string, number>; min?: Record<string, number>; max?: Record<string, number>;
}
export interface SimulateInput extends Omit<EngineInput, 'selections' | 'audience'> {
  audience: MarketplaceAudience;
  rateCardId?: string;
  selections?: SimulateSelection[];
}

export interface RateCardPatch {
  label?: string | null;
  settings?: Partial<{ [K in keyof RateCardSettings]: RateCardSettings[K] extends unknown[] ? RateCardSettings[K] : Partial<RateCardSettings[K]> }>;
  markets?: MarketRow[];
}

const LIST_FIELDS = {
  id: true, version: true, dataVersion: true, label: true, status: true, source: true, fileName: true, copiedFromId: true,
  notes: true, createdById: true, activatedById: true, activatedAt: true, createdAt: true, updatedAt: true,
} as const;

@Injectable()
export class RateCardService {
  /** The active version, parsed once per activation. */
  private cache: { id: string; updatedAt: number; data: RateCardData } | null = null;

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list() {
    const items = await this.prisma.rateCardVersion.findMany({ select: LIST_FIELDS, orderBy: { version: 'desc' } });
    return { items, activeId: items.find((v) => v.status === 'ACTIVE')?.id ?? null };
  }

  async get(id: string) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Rate card version not found.');
    const data = v.data as unknown as RateCardData;
    return { ...v, summary: summarise(data) };
  }

  /** The data of the version that prices new quotes. */
  async activeData(): Promise<{ id: string; version: number; data: RateCardData }> {
    const v = await this.prisma.rateCardVersion.findFirst({ where: { status: 'ACTIVE' }, select: { id: true, version: true, updatedAt: true } });
    if (!v) throw new ConflictException({ code: 'NO_ACTIVE_RATE_CARD', message: 'No rate card is active yet. Import one in Super Admin → Marketplace → Rate card and activate it.' });
    if (this.cache?.id !== v.id || this.cache.updatedAt !== v.updatedAt.getTime()) {
      const full = await this.prisma.rateCardVersion.findUniqueOrThrow({ where: { id: v.id } });
      this.cache = { id: v.id, updatedAt: v.updatedAt.getTime(), data: full.data as unknown as RateCardData };
    }
    return { id: v.id, version: v.version, data: this.cache.data };
  }

  async importFile(user: AuthUser, file: { originalname: string; size: number; buffer: Buffer } | undefined) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose the rate card file (.html preview page or .json export).');
    if (file.size > MAX_RATE_CARD_BYTES) throw new BadRequestException('The rate card file is larger than 10 MB.');
    const name = file.originalname || 'rate-card';
    const text = file.buffer.toString('utf8');
    const isJson = /\.json$/i.test(name) || /^\s*[{[]/.test(text);
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const same = await this.prisma.rateCardVersion.findFirst({ where: { fileHash }, select: LIST_FIELDS });
    if (same) return { duplicate: true, version: same };
    let data: RateCardData;
    try {
      data = isJson ? parseRateCardJson(text) : parseRateCardHtml(text);
    } catch (e) {
      if (e instanceof RateCardFormatError) throw new BadRequestException({ code: 'RATE_CARD_FORMAT', message: e.message });
      throw e;
    }
    const v = await this.create(user, { data, source: isJson ? 'json' : 'html', fileName: name, fileHash });
    return { duplicate: false, version: v };
  }

  async copy(user: AuthUser, id: string) {
    const from = await this.prisma.rateCardVersion.findUnique({ where: { id } });
    if (!from) throw new NotFoundException('Rate card version not found.');
    const data = structuredClone(from.data as unknown as RateCardData);
    data.notes = [];
    return this.create(user, { data, source: 'copy', copiedFromId: from.id, label: from.label ? `${from.label} (copy)` : null });
  }

  private async create(user: AuthUser, x: { data: RateCardData; source: string; fileName?: string; fileHash?: string; copiedFromId?: string; label?: string | null }) {
    for (let attempt = 0; ; attempt++) {
      const last = await this.prisma.rateCardVersion.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
      try {
        const v = await this.prisma.rateCardVersion.create({
          data: {
            version: (last?.version ?? 0) + 1, dataVersion: x.data.dataVersion, label: x.label ?? null, status: 'DRAFT', source: x.source,
            fileName: x.fileName ?? null, fileHash: x.fileHash ?? null, copiedFromId: x.copiedFromId ?? null,
            data: x.data as object, notes: x.data.notes ?? [], createdById: user.id,
          },
          select: LIST_FIELDS,
        });
        await this.audit.record({
          organizationId: user.organizationId, actorId: user.id, action: x.source === 'copy' ? 'marketplace.rate_card_copied' : 'marketplace.rate_card_imported',
          entityType: 'RateCardVersion', entityId: v.id, detail: { version: v.version, dataVersion: v.dataVersion, source: x.source, fileName: x.fileName ?? null, copiedFromId: x.copiedFromId ?? null },
        });
        return v;
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002' && attempt < 3) continue; // two imports at once took the same number
        throw e;
      }
    }
  }

  /** Edits a DRAFT: label, settings (merged section by section) and market multipliers. */
  async update(user: AuthUser, id: string, patch: RateCardPatch) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Rate card version not found.');
    if (v.status !== 'DRAFT') throw new ConflictException({ code: 'RATE_CARD_LOCKED', message: `Version ${v.version} is ${v.status.toLowerCase()} and cannot change. Make a copy, edit the copy and activate it.` });
    const data = structuredClone(v.data as unknown as RateCardData);
    const changed: string[] = [];
    if (patch.settings) {
      const cur = data.settings as unknown as Record<string, unknown>;
      for (const [k, val] of Object.entries(patch.settings)) {
        if (val === undefined) continue;
        cur[k] = Array.isArray(val) || !isPlain(cur[k]) ? val : { ...(cur[k] as object), ...(val as object) };
        changed.push(`settings.${k}`);
      }
    }
    if (patch.markets) {
      const names = new Set(data.markets.map((m) => m[0]));
      for (const m of patch.markets) if (!names.has(m[0])) throw new BadRequestException(`${m[0]} is not a market on this rate card.`);
      const byName = new Map(patch.markets.map((m) => [m[0], m]));
      data.markets = data.markets.map((m) => byName.get(m[0]) ?? m);
      changed.push('markets');
    }
    try { normalise(data); } catch (e) {
      if (e instanceof RateCardFormatError) throw new BadRequestException({ code: 'RATE_CARD_FORMAT', message: e.message });
      throw e;
    }
    const s = data.settings;
    if (s.benchmark.maxDiscount < 0 || s.benchmark.maxDiscount > 100) throw new BadRequestException('Maximum discount must be between 0 and 100%.');
    if (s.loi.min > s.loi.max || s.ir.min > s.ir.max) throw new BadRequestException('A minimum is above its maximum.');
    if (patch.label !== undefined) changed.push('label');
    const out = await this.prisma.rateCardVersion.update({
      where: { id }, data: { data: data as object, ...(patch.label !== undefined ? { label: patch.label || null } : {}) }, select: LIST_FIELDS,
    });
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.rate_card_edited', entityType: 'RateCardVersion', entityId: id, detail: { version: v.version, changed } });
    return out;
  }

  async activate(user: AuthUser, id: string) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id }, select: LIST_FIELDS });
    if (!v) throw new NotFoundException('Rate card version not found.');
    if (v.status === 'ACTIVE') return v;
    const previous = await this.prisma.rateCardVersion.findFirst({ where: { status: 'ACTIVE' }, select: { id: true, version: true } });
    const [, out] = await this.prisma.$transaction([
      this.prisma.rateCardVersion.updateMany({ where: { status: 'ACTIVE' }, data: { status: 'RETIRED' } }),
      this.prisma.rateCardVersion.update({ where: { id }, data: { status: 'ACTIVE', activatedAt: new Date(), activatedById: user.id }, select: LIST_FIELDS }),
    ]);
    this.cache = null;
    await this.audit.record({
      organizationId: user.organizationId, actorId: user.id, action: 'marketplace.rate_card_activated', entityType: 'RateCardVersion', entityId: id,
      detail: { version: v.version, dataVersion: v.dataVersion, previousVersion: previous?.version ?? null },
    });
    return out;
  }

  async remove(user: AuthUser, id: string) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id }, select: LIST_FIELDS });
    if (!v) throw new NotFoundException('Rate card version not found.');
    if (v.status !== 'DRAFT') throw new ConflictException({ code: 'RATE_CARD_LOCKED', message: 'Only a draft can be deleted. Active and retired versions are kept so earlier quotes can be explained.' });
    await this.prisma.rateCardVersion.delete({ where: { id } });
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.rate_card_deleted', entityType: 'RateCardVersion', entityId: id, detail: { version: v.version } });
    return { ok: true };
  }

  async exportJson(id: string) {
    const v = await this.prisma.rateCardVersion.findUnique({ where: { id } });
    if (!v) throw new NotFoundException('Rate card version not found.');
    return { format: 'samptrek-rate-card', version: v.version, status: v.status, exportedAt: new Date().toISOString(), data: v.data };
  }

  /** CPI and feasibility for an audience, on the active version (or `rateCardId`). */
  async simulate(input: SimulateInput) {
    let rc: { id: string; version: number; data: RateCardData };
    if (input.rateCardId) {
      const v = await this.prisma.rateCardVersion.findUnique({ where: { id: input.rateCardId } });
      if (!v) throw new NotFoundException('Rate card version not found.');
      rc = { id: v.id, version: v.version, data: v.data as unknown as RateCardData };
    } else rc = await this.activeData();
    const selections = await this.resolveSelections(input.audience, input.countryCode, input.selections ?? []);
    try {
      const { rateCardId: _r, ...rest } = input; // eslint-disable-line @typescript-eslint/no-unused-vars
      const result = estimate(rc.data, { ...rest, selections });
      return { ...result, rateCardId: rc.id, rateCardVersion: rc.version };
    } catch (e) {
      if (e instanceof EngineError) throw new BadRequestException({ code: 'SIMULATION_INVALID', message: e.message });
      throw e;
    }
  }

  /** Catalogue attributes → engine selections: checks each is offered for this audience, reads its options. */
  private async resolveSelections(audience: MarketplaceAudience, countryCode: string, sels: SimulateSelection[]): Promise<EngineSelection[]> {
    const aud = MARKETPLACE_AUDIENCES[audience];
    const code = countryCode.toUpperCase();
    const out: EngineSelection[] = [];
    const seen = new Set<string>();
    for (const s of sels) {
      const id = `${s.panel}:${s.key}`;
      if (seen.has(id)) throw new BadRequestException(`${s.key} is chosen twice.`);
      seen.add(id);
      if (!aud.panels.includes(s.panel)) throw new BadRequestException(`${aud.name} are not on the ${s.panel.toUpperCase()} panel.`);
      const imp = await this.prisma.catalogueImport.findFirst({ where: { panel: s.panel, status: 'ACTIVE' }, orderBy: { version: 'desc' }, select: { id: true } });
      if (!imp) throw new BadRequestException(`No catalogue has been imported for ${s.panel.toUpperCase()}.`);
      const rows = await this.prisma.catalogueAttribute.findMany({ where: { importId: imp.id, sourceKey: s.key }, orderBy: { rowOrder: 'asc' } });
      const attr = rows.find((r) => aud.catalogue.includes(r.audience));
      if (!attr) throw new BadRequestException({ code: 'ATTRIBUTE_NOT_IN_AUDIENCE', message: `${s.key} is not asked of ${aud.name} on ${s.panel.toUpperCase()}.` });
      const setting = await this.prisma.attributeSetting.findUnique({ where: { panel_sourceKey: { panel: s.panel, sourceKey: s.key } } });
      if (settingErrors(rows).length || setting?.validationErrors.length) throw new BadRequestException({ code: 'ATTRIBUTE_NOT_USABLE', message: `${s.key} can never be a targeting filter.` });
      if (setting && !setting.marketplaceEnabled) throw new BadRequestException({ code: 'ATTRIBUTE_OFF', message: `${setting.displayName || attr.shortLabel || s.key} is switched off in Targeting availability.` });
      const label = setting?.displayName || attr.shortLabel || attr.sourceKey;

      let options: { label: string; savedValue: string; parentValues: string[] }[];
      let optionCount: number | undefined;
      if (attr.listName) {
        const inCountry = await this.prisma.catalogueOption.count({ where: { importId: imp.id, listName: attr.listName, parentValues: { has: code } } });
        const where = { importId: imp.id, listName: attr.listName, ...(inCountry ? { parentValues: { has: code } } : {}) };
        optionCount = await this.prisma.catalogueOption.count({ where });
        const first = await this.prisma.catalogueOption.findMany({ where, orderBy: { rowOrder: 'asc' }, take: LIST_READ, select: { label: true, savedValue: true, parentValues: true } });
        const chosen = optionCount > LIST_READ ? await this.prisma.catalogueOption.findMany({ where: { ...where, savedValue: { in: s.chosen } }, select: { label: true, savedValue: true, parentValues: true } }) : [];
        const byValue = new Map([...first, ...chosen].map((o) => [o.savedValue, o]));
        options = [...byValue.values()];
      } else {
        const all = await this.prisma.catalogueOption.findMany({ where: { importId: imp.id, sourceKey: s.key }, orderBy: { rowOrder: 'asc' }, select: { label: true, savedValue: true, parentValues: true } });
        // Options shown only in some countries (parent = ISO country code) are narrowed to this market.
        const byCountry = all.some((o) => o.parentValues.some((p) => ISO2.test(p)));
        options = byCountry ? all.filter((o) => !o.parentValues.length || o.parentValues.includes(code) || !o.parentValues.some((p) => ISO2.test(p))) : all;
        options = [...new Map(options.map((o) => [o.savedValue, o])).values()];
      }
      out.push({
        panel: s.panel, sourceKey: s.key, label, answerType: attr.answerType, category: attr.presentationCategory,
        options: options.map((o) => ({ label: o.label, savedValue: o.savedValue })), optionCount, chosen: [...new Set(s.chosen)],
        mode: s.mode, targets: s.targets, min: s.min, max: s.max,
      });
    }
    return out;
  }
}

const isPlain = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Counts the Console Admin sees on a version. */
export function summarise(d: RateCardData) {
  return {
    dataVersion: d.dataVersion, currency: d.currency, markets: d.markets.length, priceGrids: Object.keys(d.pools).length,
    panels: d.tabs.map((t) => ({ id: t.id, name: t.name, segments: t.s.length })), audiences: Object.keys(d.audiences).length,
    loiBands: d.loiFactor.length, irBands: d.irBands.length, rules: d.settings.rules.length, activeRules: d.settings.rules.filter((r) => r.active !== false).length,
    currencies: d.settings.currencies.filter((c) => c.active).map((c) => c.code), priceFactorApplied: d.priceFactorApplied,
  };
}
