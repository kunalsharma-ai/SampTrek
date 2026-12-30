/**
 * The Marketplace model's own numbers per attribute (docs/MARKETPLACE_RATE_CARD.md "Prebuilt numbers").
 *
 * For every attribute SampTrek prebuilds:
 *  - a targeting uplift (% of CPI): the active rate card's uplift for the attribute's category, and
 *  - an option share (% of the audience giving each answer): the model's rules (gender, age bands, yes/no, lists …).
 * The Console Admin can replace any of them. Only replaced numbers are stored; "reset" removes the row and the
 * prebuilt number applies again. Changes price new quotes only; a quote keeps the numbers it was made with.
 */
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { ageBands, isAgeAttribute, Panel } from './catalogue-rules';
import { settingErrors } from './catalogue.service';
import { optionShares } from './pricing-engine';
import { DEFAULT_CATEGORY_UPLIFT, RateCardData } from './rate-card-import';

const ISO2 = /^[A-Z]{2}$/;
const LIST_READ = 200;
const round = (v: number) => Math.round(v * 100) / 100;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface ModelOption { label: string; savedValue: string; country: string | null }
type Attr = { importId: string; panel: string; audience: string; sourceKey: string; label: string; shortLabel: string; answerType: string; listName: string | null; optionCount: number; directIdentifier: boolean; presentationCategory: string };

@Injectable()
export class AudienceModelService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private activeImport(panel: string) {
    return this.prisma.catalogueImport.findFirst({ where: { panel, status: 'ACTIVE' }, orderBy: { version: 'desc' }, select: { id: true } });
  }

  /**
   * An attribute's answers. Answers that exist only in some countries (income bands) carry their country; with
   * `country` they are narrowed to it. Lists (cities, states) return the first answers and the list's size.
   */
  async options(attr: Attr, country: string | null, opts: { q?: string; include?: string[] } = {}): Promise<{ options: ModelOption[]; total: number; list: boolean }> {
    const sel = { label: true, savedValue: true, parentValues: true } as const;
    const code = country?.toUpperCase() ?? null;
    if (attr.listName) {
      const inCountry = code ? await this.prisma.catalogueOption.count({ where: { importId: attr.importId, listName: attr.listName, parentValues: { has: code } } }) : 0;
      const where = {
        importId: attr.importId, listName: attr.listName, ...(inCountry ? { parentValues: { has: code! } } : {}),
        ...(opts.q ? { words: { has: opts.q.toLowerCase().split(/\s+/)[0]! } } : {}),
      };
      const total = await this.prisma.catalogueOption.count({ where });
      const first = await this.prisma.catalogueOption.findMany({ where, orderBy: { rowOrder: 'asc' }, take: LIST_READ, select: sel });
      const extra = opts.include?.length && total > LIST_READ ? await this.prisma.catalogueOption.findMany({ where: { ...where, savedValue: { in: opts.include } }, select: sel }) : [];
      const all = [...new Map([...first, ...extra].map((o) => [o.savedValue, o])).values()];
      return { options: all.map((o) => ({ label: o.label, savedValue: o.savedValue, country: null })), total, list: true };
    }
    const rows = await this.prisma.catalogueOption.findMany({ where: { importId: attr.importId, sourceKey: attr.sourceKey }, orderBy: { rowOrder: 'asc' }, select: sel });
    if (!rows.length && isAgeAttribute(attr.sourceKey, attr.label)) {
      const bands = ageBands(attr.audience).map((b) => ({ ...b, country: null }));
      const found = opts.q ? bands.filter((b) => b.label.includes(opts.q!)) : bands;
      return { options: found, total: found.length, list: false };
    }
    const countryOf = (pv: string[]) => pv.find((p) => ISO2.test(p)) ?? null;
    const byCountry = rows.some((o) => countryOf(o.parentValues));
    let kept = rows;
    if (byCountry && code) kept = rows.filter((o) => !o.parentValues.length || o.parentValues.includes(code) || !countryOf(o.parentValues));
    const seen = new Set<string>();
    const out: ModelOption[] = [];
    for (const o of kept) {
      const c = byCountry ? (code && o.parentValues.includes(code) ? code : countryOf(o.parentValues)) : null;
      const id = `${c}|${o.savedValue}`;
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ label: o.label, savedValue: o.savedValue, country: c });
    }
    const filtered = opts.q ? out.filter((o) => new RegExp(escapeRe(opts.q!), 'i').test(o.label)) : out;
    return { options: filtered, total: filtered.length, list: false };
  }

  /** Prebuilt shares (0–1), worked out per country where the answers differ by country. */
  prebuilt(attr: Pick<Attr, 'shortLabel' | 'label' | 'answerType'>, options: ModelOption[], total: number, list: boolean): Map<string, number> {
    const groups = new Map<string | null, ModelOption[]>();
    for (const o of options) groups.set(o.country, [...(groups.get(o.country) ?? []), o]);
    const out = new Map<string, number>();
    for (const [c, opts] of groups) {
      const shares = optionShares({ label: attr.shortLabel || attr.label, answerType: attr.answerType, options: opts, optionCount: list ? total : undefined });
      for (const o of opts) out.set(`${c}|${o.savedValue}`, shares[o.savedValue] ?? 0);
    }
    return out;
  }

  /** The Console Admin's numbers for the engine: shares (0–1) by saved value, and uplift. */
  async overrides(panel: string, sourceKey: string) {
    const [a, opts] = await Promise.all([
      this.prisma.audienceModelAttribute.findUnique({ where: { panel_sourceKey: { panel, sourceKey } } }),
      this.prisma.audienceModelOption.findMany({ where: { panel, sourceKey } }),
    ]);
    return { upliftPct: a?.upliftPct ?? null, shares: Object.fromEntries(opts.map((o) => [o.savedValue, o.sharePct / 100])) };
  }

  private async attribute(panel: Panel, key: string): Promise<Attr> {
    const imp = await this.activeImport(panel);
    if (!imp) throw new NotFoundException(`No catalogue has been imported for ${panel.toUpperCase()}.`);
    const rows = await this.prisma.catalogueAttribute.findMany({ where: { importId: imp.id, sourceKey: key }, orderBy: { rowOrder: 'asc' } });
    if (!rows.length) throw new NotFoundException(`${key} is not in the ${panel.toUpperCase()} catalogue.`);
    if (settingErrors(rows).length) throw new BadRequestException({ code: 'ATTRIBUTE_NOT_USABLE', message: `${key} can never be a targeting filter.` });
    return rows[0]!;
  }

  private async categoryUplift(): Promise<Record<string, number>> {
    const v = await this.prisma.rateCardVersion.findFirst({ where: { status: 'ACTIVE' }, select: { data: true } });
    const d = v?.data as unknown as RateCardData | undefined;
    return { ...DEFAULT_CATEGORY_UPLIFT, ...(d?.settings?.categoryUplift ?? {}) };
  }

  /** Attributes with their uplift (prebuilt or set) and how many option shares were changed. */
  async listAttributes(q: { panel: Panel; q?: string; category?: string; changed?: boolean; page: number; pageSize: number }) {
    const imp = await this.activeImport(q.panel);
    if (!imp) return { items: [], total: 0, page: q.page, pageSize: q.pageSize };
    const [attrOverrides, optCounts, settings, cat] = await Promise.all([
      this.prisma.audienceModelAttribute.findMany({ where: { panel: q.panel } }),
      this.prisma.audienceModelOption.groupBy({ by: ['sourceKey'], where: { panel: q.panel }, _count: { _all: true } }),
      this.prisma.attributeSetting.findMany({ where: { panel: q.panel }, select: { id: true, sourceKey: true, displayName: true, validationErrors: true, marketplaceEnabled: true, restricted: true } }),
      this.categoryUplift(),
    ]);
    const changedKeys = new Set([...attrOverrides.filter((a) => a.upliftPct != null).map((a) => a.sourceKey), ...optCounts.map((o) => o.sourceKey)]);
    const blocked = settings.filter((s) => s.validationErrors.length).map((s) => s.sourceKey);
    const matching = q.q ? settings.filter((s) => s.displayName?.toLowerCase().includes(q.q!.toLowerCase())).map((s) => s.sourceKey) : [];
    const where = {
      importId: imp.id, directIdentifier: false, sourceKey: { notIn: blocked, ...(q.changed ? { in: [...changedKeys] } : {}) },
      ...(q.category ? { presentationCategory: q.category } : {}),
      ...(q.q ? { OR: [{ shortLabel: { contains: q.q, mode: 'insensitive' as const } }, { sourceKey: { contains: q.q, mode: 'insensitive' as const } }, { sourceKey: { in: matching } }] } : {}),
    };
    let keys = await this.prisma.catalogueAttribute.findMany({ where, select: { sourceKey: true, shortLabel: true }, distinct: ['sourceKey'], orderBy: { rowOrder: 'asc' } });
    if (q.q) {
      // Best matches first: the exact name or key, then names that start with the search.
      const t = q.q.toLowerCase();
      const names = new Map(settings.map((x) => [x.sourceKey, x.displayName?.toLowerCase()]));
      const rank = (k: { sourceKey: string; shortLabel: string }) => {
        const n = names.get(k.sourceKey) || k.shortLabel.toLowerCase();
        return n === t || k.sourceKey.toLowerCase() === t ? 0 : n.startsWith(t) ? 1 : 2;
      };
      keys = keys.map((k, i) => ({ k, i, r: rank(k) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.k);
    }
    const pageKeys = keys.slice((q.page - 1) * q.pageSize, q.page * q.pageSize).map((k) => k.sourceKey);
    const rows = await this.prisma.catalogueAttribute.findMany({ where: { importId: imp.id, sourceKey: { in: pageKeys } }, orderBy: { rowOrder: 'asc' } });
    const first = new Map<string, (typeof rows)[number]>();
    const audiences = new Map<string, Set<string>>();
    for (const r of rows) { if (!first.has(r.sourceKey)) first.set(r.sourceKey, r); audiences.set(r.sourceKey, (audiences.get(r.sourceKey) ?? new Set()).add(r.audience)); }
    const byAttr = new Map(attrOverrides.map((a) => [a.sourceKey, a]));
    const byOpt = new Map(optCounts.map((o) => [o.sourceKey, o._count._all]));
    const bySetting = new Map(settings.map((s) => [s.sourceKey, s]));
    return {
      items: pageKeys.map((k) => {
        const a = first.get(k)!;
        const set = bySetting.get(k);
        const own = byAttr.get(k)?.upliftPct ?? null;
        const prebuiltUplift = cat[a.presentationCategory] ?? cat.Other ?? 1.5;
        return {
          panel: q.panel, settingId: set?.id ?? null, sourceKey: k, name: set?.displayName || a.shortLabel || k, category: a.presentationCategory, answerType: a.answerType,
          optionCount: a.optionCount, listName: a.listName, audiences: [...audiences.get(k)!], offered: set?.marketplaceEnabled !== false, restricted: !!set?.restricted,
          uplift: { prebuilt: prebuiltUplift, value: own ?? prebuiltUplift, changed: own != null },
          changedShares: byOpt.get(k) ?? 0,
        };
      }),
      total: keys.length, page: q.page, pageSize: q.pageSize,
    };
  }

  /** One attribute's answers with prebuilt and current share (%), per country where the answers differ. */
  async attributeDetail(panel: Panel, key: string, country?: string, search?: string) {
    const attr = await this.attribute(panel, key);
    const [{ options, total, list }, own, setting, cat] = await Promise.all([
      this.options(attr, country ?? null, { q: search }),
      this.prisma.audienceModelOption.findMany({ where: { panel, sourceKey: key } }),
      this.prisma.attributeSetting.findUnique({ where: { panel_sourceKey: { panel, sourceKey: key } } }),
      this.categoryUplift(),
    ]);
    const changedValues = own.map((o) => o.savedValue);
    const withChanged = list && changedValues.length ? (await this.options(attr, country ?? null, { q: search, include: changedValues })).options : options;
    const pre = this.prebuilt(attr, withChanged, total, list);
    const byValue = new Map(own.map((o) => [o.savedValue, o]));
    const ownUplift = (await this.prisma.audienceModelAttribute.findUnique({ where: { panel_sourceKey: { panel, sourceKey: key } } }))?.upliftPct ?? null;
    const prebuiltUplift = cat[attr.presentationCategory] ?? cat.Other ?? 1.5;
    return {
      panel, sourceKey: key, name: setting?.displayName || attr.shortLabel || key, category: attr.presentationCategory, answerType: attr.answerType,
      multiple: /multiple/i.test(attr.answerType), list, total,
      byCountry: withChanged.some((o) => o.country),
      uplift: { prebuilt: prebuiltUplift, value: ownUplift ?? prebuiltUplift, changed: ownUplift != null },
      options: withChanged.map((o) => {
        const p = round((pre.get(`${o.country}|${o.savedValue}`) ?? 0) * 100);
        const m = byValue.get(o.savedValue);
        return { label: o.label, savedValue: o.savedValue, country: o.country, prebuiltPct: p, sharePct: m ? m.sharePct : p, changed: !!m };
      }),
    };
  }

  /** Sets (or with null, resets to prebuilt) the uplift and any option shares of one attribute. */
  async update(user: AuthUser, panel: Panel, key: string, b: { upliftPct?: number | null; shares?: Record<string, number | null> }) {
    const attr = await this.attribute(panel, key);
    const changes: Record<string, unknown> = {};
    if (b.upliftPct !== undefined) {
      if (b.upliftPct === null) await this.prisma.audienceModelAttribute.deleteMany({ where: { panel, sourceKey: key } });
      else await this.prisma.audienceModelAttribute.upsert({ where: { panel_sourceKey: { panel, sourceKey: key } }, create: { panel, sourceKey: key, upliftPct: b.upliftPct, updatedById: user.id }, update: { upliftPct: b.upliftPct, updatedById: user.id } });
      changes.upliftPct = b.upliftPct;
    }
    if (b.shares && Object.keys(b.shares).length) {
      const values = Object.keys(b.shares);
      const ages = isAgeAttribute(attr.sourceKey, attr.label) ? ageBands(attr.audience).map((b) => ({ savedValue: b.savedValue })) : [];
      const valid = ages.length ? ages : attr.listName
        ? await this.prisma.catalogueOption.findMany({ where: { importId: attr.importId, listName: attr.listName, savedValue: { in: values } }, select: { savedValue: true } })
        : await this.prisma.catalogueOption.findMany({ where: { importId: attr.importId, sourceKey: key, savedValue: { in: values } }, select: { savedValue: true } });
      const ok = new Set(valid.map((v) => v.savedValue));
      const bad = values.filter((v) => !ok.has(v));
      if (bad.length) throw new BadRequestException(`Not answers of ${key}: ${bad.slice(0, 5).join(', ')}.`);
      for (const [savedValue, pct] of Object.entries(b.shares)) {
        if (pct === null) await this.prisma.audienceModelOption.deleteMany({ where: { panel, sourceKey: key, savedValue } });
        else await this.prisma.audienceModelOption.upsert({ where: { panel_sourceKey_savedValue: { panel, sourceKey: key, savedValue } }, create: { panel, sourceKey: key, savedValue, sharePct: pct, updatedById: user.id }, update: { sharePct: pct, updatedById: user.id } });
      }
      changes.shares = b.shares;
    }
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.model_changed', entityType: 'AudienceModel', entityId: `${panel}:${key}`, detail: changes });
    return this.attributeDetail(panel, key);
  }

  /** Removes every number the Console Admin set on an attribute. */
  async reset(user: AuthUser, panel: Panel, key: string) {
    await this.prisma.audienceModelAttribute.deleteMany({ where: { panel, sourceKey: key } });
    const r = await this.prisma.audienceModelOption.deleteMany({ where: { panel, sourceKey: key } });
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.model_reset', entityType: 'AudienceModel', entityId: `${panel}:${key}`, detail: { shares: r.count } });
    return this.attributeDetail(panel, key);
  }
}
