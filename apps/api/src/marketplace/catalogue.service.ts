/**
 * The panel attribute catalogue that SampTrek's own Marketplace, CPI and feasibility model use
 * (docs/MARKETPLACE_CATALOGUE.md). SampTrek does not talk to MADP; Supply360 does that after launch.
 *
 * Import: one workbook per panel. The same file twice is a no-op (SHA-256). A new file for a panel becomes
 * the next version: its rows are written first, then the previous version is retired in one step, so the
 * Marketplace never reads a half-written catalogue.
 *
 * Targeting availability: one setting per panel key. Every attribute is offered unless it is personal data or a
 * free-text answer; the Console Admin can switch any attribute off.
 */
import { BadRequestException, ConflictException, Injectable, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogueFormatError, ParsedCatalogue, parseCatalogue } from './catalogue-import';
import { AUDIENCE_NAMES, Audience, isAgeAttribute, Panel, PANEL_NAMES, PANELS, PRESENTATION_CATEGORIES, SEGMENTS } from './catalogue-rules';
import { XlsxError } from './xlsx';
import { catalogueTables, readCatalogueFile, writeCatalogue } from './catalogue-files';

export const MAX_WORKBOOK_BYTES = 25 * 1024 * 1024;
const CHUNK = 5000;
const CHOICE_TYPES = new Set(['single choice', 'multiple choice', 'number', 'dropdown']);

/** "Shown only when the previous answer is" may list several answers: "a, b". */
export const splitParents = (v: string | null) => (v ? [...new Set(v.split(/,\s+/).map((x) => x.trim()).filter(Boolean))] : []);
/** Lower-case words of a label, for word-start search. */
export const words = (label: string) => [...new Set(label.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean))].slice(0, 30);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Who imports: a person, or the server itself (starter pack, id null). */
export type Actor = { id: string | null; organizationId: string };

export const SETTINGS_SHEET_HEADER = ['Panel', 'Key', 'Short name (users see this)', 'Automatic name', 'Offered', 'Category', 'Audiences', 'Question (Super Admin only)'];

export type SettingError = 'DIRECT_IDENTIFIER' | 'FREE_TEXT';

/** Why an attribute can never be a targeting filter. Empty = usable. */
export function settingErrors(rows: { directIdentifier: boolean; answerType: string; optionCount: number; sourceKey?: string; label?: string }[]): SettingError[] {
  const errors: SettingError[] = [];
  if (rows.some((r) => r.directIdentifier)) errors.push('DIRECT_IDENTIFIER');
  // The age question is typed, but the Marketplace offers it as age bands.
  const age = rows.length > 0 && rows.every((r) => isAgeAttribute(r.sourceKey ?? '', r.label ?? ''));
  if (!age && rows.length && rows.every((r) => !CHOICE_TYPES.has(r.answerType.toLowerCase()) && r.optionCount === 0)) errors.push('FREE_TEXT');
  return errors;
}

@Injectable()
export class CatalogueService implements OnApplicationBootstrap {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Attributes marked restricted before 30 Dec 2026 are open like the rest. */
  async onApplicationBootstrap() {
    await this.prisma.attributeSetting.updateMany({ where: { restricted: true }, data: { restricted: false } }).catch(() => undefined);
  }

  /** The import each panel's catalogue is read from now, or null. */
  private async active(panel: Panel) {
    return this.prisma.catalogueImport.findFirst({ where: { panel, status: 'ACTIVE' }, orderBy: { version: 'desc' } });
  }

  async importWorkbook(user: Actor, file: { originalname: string; size: number; buffer: Buffer } | undefined, opts: { panel?: Panel } = {}) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose the panel catalogue file to import (Excel, CSV, Word or HTML).');
    if (file.size > MAX_WORKBOOK_BYTES) throw new BadRequestException('The workbook is larger than 25 MB.');
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    let same = await this.prisma.catalogueImport.findUnique({ where: { fileHash } });
    // An import the server never finished (it stopped mid-way) does not block the same file for ever.
    if (same?.status === 'IMPORTING' && Date.now() - same.createdAt.getTime() > 15 * 60_000) {
      await this.discard(same.id);
      same = null;
    }
    if (same && opts.panel && same.panel !== opts.panel) throw new BadRequestException(`${file.originalname} is the ${same.panel.toUpperCase()} workbook, not ${opts.panel.toUpperCase()}.`);
    if (same) return { duplicate: true, import: same };

    let parsed: ParsedCatalogue;
    try {
      parsed = parseCatalogue(readCatalogueFile(file.originalname || 'catalogue', file.buffer));
    } catch (e) {
      if (e instanceof CatalogueFormatError || e instanceof XlsxError) throw new BadRequestException(e.message);
      throw e;
    }
    if (opts.panel && parsed.panel !== opts.panel) throw new BadRequestException(`${file.originalname} is the ${parsed.panel.toUpperCase()} workbook, not ${opts.panel.toUpperCase()}.`);
    const previous = await this.active(parsed.panel);
    const last = await this.prisma.catalogueImport.findFirst({ where: { panel: parsed.panel }, orderBy: { version: 'desc' }, select: { version: true } });
    const diff = previous ? await this.diff(previous.id, parsed) : null;
    const imp = await this.prisma.catalogueImport.create({
      data: {
        panel: parsed.panel, title: parsed.title.slice(0, 200), sourceNote: parsed.sourceNote?.slice(0, 1000) ?? null, fileName: file.originalname.slice(0, 200),
        fileHash, version: (last?.version ?? 0) + 1, status: 'IMPORTING', counts: parsed.counts, diff: diff ?? undefined, warnings: parsed.warnings, importedById: user.id,
      },
    });
    try {
      for (let i = 0; i < parsed.attributes.length; i += CHUNK) {
        await this.prisma.catalogueAttribute.createMany({ data: parsed.attributes.slice(i, i + CHUNK).map((a) => ({ ...a, importId: imp.id, panel: parsed.panel })) });
      }
      for (let i = 0; i < parsed.options.length; i += CHUNK) {
        await this.prisma.catalogueOption.createMany({
          data: parsed.options.slice(i, i + CHUNK).map((o) => ({ ...o, importId: imp.id, panel: parsed.panel, parentValues: splitParents(o.parentValue), words: words(o.label) })),
        });
      }
      await this.prisma.$transaction([
        this.prisma.catalogueImport.updateMany({ where: { panel: parsed.panel, status: 'ACTIVE' }, data: { status: 'RETIRED' } }),
        this.prisma.catalogueImport.update({ where: { id: imp.id }, data: { status: 'ACTIVE' } }),
      ]);
    } catch (e) {
      await this.discard(imp.id);
      throw e;
    }
    await this.refreshSettings(parsed.panel, user.id);
    await this.audit.record({
      organizationId: user.organizationId, actorId: user.id, action: 'marketplace.catalogue_imported', entityType: 'CatalogueImport', entityId: imp.id,
      detail: { panel: parsed.panel, version: imp.version, fileName: imp.fileName, counts: parsed.counts, previousVersion: previous?.version ?? null },
    });
    return { duplicate: false, import: await this.prisma.catalogueImport.findUnique({ where: { id: imp.id } }) };
  }

  /** The active catalogue of a panel as a file the import reads back (xlsx, csv, docx, html). */
  async exportFile(panel: Panel, format: 'xlsx' | 'csv' | 'docx' | 'html') {
    const imp = await this.active(panel);
    if (!imp) throw new NotFoundException(`No catalogue has been imported for ${PANEL_NAMES[panel]}.`);
    const attributes = await this.prisma.catalogueAttribute.findMany({ where: { importId: imp.id }, orderBy: { rowOrder: 'asc' } });
    const options = await this.prisma.catalogueOption.findMany({ where: { importId: imp.id }, orderBy: [{ listName: 'asc' }, { rowOrder: 'asc' }], select: { sourceKey: true, listName: true, label: true, savedValue: true, parentValue: true, askedOf: true } });
    const tables = catalogueTables({ title: imp.title, sourceNote: imp.sourceNote, warnings: imp.warnings, attributes, options });
    const f = writeCatalogue(tables, format, imp.title);
    return { ...f, name: `${PANEL_NAMES[panel]} attributes and options v${imp.version}.${format}` };
  }

  private async discard(importId: string) {
    await this.prisma.catalogueOption.deleteMany({ where: { importId } });
    await this.prisma.catalogueAttribute.deleteMany({ where: { importId } });
    await this.prisma.catalogueImport.delete({ where: { id: importId } });
  }

  /** Attribute keys added, removed and changed against the version in use, per audience. */
  private async diff(previousId: string, next: ParsedCatalogue) {
    const old = await this.prisma.catalogueAttribute.findMany({ where: { importId: previousId }, select: { audience: true, sourceKey: true, label: true, answerType: true, optionCount: true, profileSection: true } });
    const id = (a: { audience: string; sourceKey: string; profileSection: string }) => `${a.audience}:${a.sourceKey}:${a.profileSection}`;
    const before = new Map(old.map((a) => [id(a), a]));
    const after = new Map(next.attributes.map((a) => [id(a), a]));
    const added = [...after.keys()].filter((k) => !before.has(k));
    const removed = [...before.keys()].filter((k) => !after.has(k));
    const changed = [...after.entries()].filter(([k, a]) => {
      const b = before.get(k);
      return b && (b.label !== a.label || b.answerType !== a.answerType || b.optionCount !== a.optionCount);
    }).map(([k]) => k);
    return { added: added.slice(0, 500), removed: removed.slice(0, 500), changed: changed.slice(0, 500), totals: { added: added.length, removed: removed.length, changed: changed.length } };
  }

  /** One setting per panel key: checks refreshed from the new version; a hand-made switch is kept. */
  private async refreshSettings(panel: Panel, userId: string | null) {
    const imp = await this.active(panel);
    if (!imp) return;
    const rows = await this.prisma.catalogueAttribute.findMany({ where: { importId: imp.id }, select: { sourceKey: true, label: true, directIdentifier: true, sensitivity: true, answerType: true, optionCount: true } });
    const byKey = new Map<string, typeof rows>();
    for (const r of rows) (byKey.get(r.sourceKey) ?? byKey.set(r.sourceKey, []).get(r.sourceKey)!).push(r);
    const existing = new Map((await this.prisma.attributeSetting.findMany({ where: { panel } })).map((m) => [m.sourceKey, m]));
    for (const [sourceKey, list] of byKey) {
      const m = existing.get(sourceKey);
      const validationErrors = settingErrors(list);
      const restricted = false; // Kunal, 30 Dec 2026: no sensitive / restricted attributes
      const marketplaceEnabled = validationErrors.length === 0 && (m?.manuallySet ? m.marketplaceEnabled : true);
      if (!m) await this.prisma.attributeSetting.create({ data: { panel, sourceKey, validationErrors, restricted, marketplaceEnabled, updatedById: userId } });
      else if (m.restricted !== restricted || m.validationErrors.join() !== validationErrors.join() || m.marketplaceEnabled !== marketplaceEnabled) {
        await this.prisma.attributeSetting.update({ where: { id: m.id }, data: { validationErrors, restricted, marketplaceEnabled } });
      }
    }
  }

  async summary() {
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: { in: ['ACTIVE', 'RETIRED'] } }, orderBy: [{ panel: 'asc' }, { version: 'desc' }] });
    const settings = await this.prisma.attributeSetting.findMany({ select: { panel: true, marketplaceEnabled: true, restricted: true, validationErrors: true } });
    return {
      panels: PANELS.map((p) => {
        const mine = imports.filter((i) => i.panel === p);
        return {
          panel: p, name: PANEL_NAMES[p],
          active: mine.find((i) => i.status === 'ACTIVE') ?? null,
          history: mine.map((i) => ({ id: i.id, version: i.version, status: i.status, fileName: i.fileName, createdAt: i.createdAt, counts: i.counts, diff: i.diff })),
          enabled: settings.filter((x) => x.panel === p && x.marketplaceEnabled).length,
          restricted: settings.filter((x) => x.panel === p && x.marketplaceEnabled && x.restricted).length,
          off: settings.filter((x) => x.panel === p && !x.marketplaceEnabled && x.validationErrors.length === 0).length,
          neverOffered: settings.filter((x) => x.panel === p && x.validationErrors.length > 0).length,
        };
      }),
      audiences: AUDIENCE_NAMES,
      segments: SEGMENTS,
      categories: PRESENTATION_CATEGORIES,
    };
  }

  async attributes(q: { panel: Panel; audience?: Audience; category?: string; q?: string; filterable?: boolean; page: number; pageSize: number }) {
    const imp = await this.active(q.panel);
    if (!imp) return { items: [], total: 0, page: q.page, pageSize: q.pageSize, importVersion: null };
    const where = {
      importId: imp.id,
      ...(q.audience ? { audience: q.audience } : {}),
      ...(q.category ? { presentationCategory: q.category } : {}),
      ...(q.filterable ? { directIdentifier: false } : {}),
      ...(q.q ? { OR: [{ shortLabel: { contains: q.q, mode: 'insensitive' as const } }, { label: { contains: q.q, mode: 'insensitive' as const } }, { sourceKey: { contains: q.q, mode: 'insensitive' as const } }, { profileSection: { contains: q.q, mode: 'insensitive' as const } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.catalogueAttribute.findMany({ where, orderBy: { rowOrder: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.catalogueAttribute.count({ where }),
    ]);
    const maps = await this.prisma.attributeSetting.findMany({ where: { panel: q.panel, sourceKey: { in: [...new Set(items.map((i) => i.sourceKey))] } } });
    const byKey = new Map(maps.map((m) => [m.sourceKey, m]));
    return {
      items: items.map((a) => {
        const m = byKey.get(a.sourceKey);
        return { ...a, displayName: m?.displayName || a.shortLabel || a.label, setting: m ? { id: m.id, validationErrors: m.validationErrors, restricted: m.restricted, marketplaceEnabled: m.marketplaceEnabled, displayName: m.displayName } : null };
      }),
      total, page: q.page, pageSize: q.pageSize, importVersion: imp.version,
    };
  }

  /**
   * Options of one attribute, searched and paged on the server; long lists (cities, states, job roles) are
   * never sent whole. `parent` narrows a dependent list, e.g. states of country "US", cities of state "US-CA".
   */
  async options(q: { panel: Panel; key?: string; list?: string; parent?: string; q?: string; page: number; pageSize: number }) {
    const imp = await this.active(q.panel);
    if (!imp) throw new NotFoundException('No catalogue has been imported for this panel yet.');
    let listName = q.list ?? null;
    let attribute: { sourceKey: string; label: string; listName: string | null; parentKey: string | null } | null = null;
    if (q.key) {
      attribute = await this.prisma.catalogueAttribute.findFirst({ where: { importId: imp.id, sourceKey: q.key }, select: { sourceKey: true, label: true, listName: true, parentKey: true } });
      if (!attribute) throw new NotFoundException(`The ${PANEL_NAMES[q.panel]} catalogue has no attribute "${q.key}".`);
      listName = attribute.listName;
    }
    if (!q.key && !listName) throw new BadRequestException('Name an attribute (key) or a list.');
    // Raw filter: word-start search ($regex '^…' on the words index) is not something Prisma's filters can say.
    const terms = q.q ? words(q.q).slice(0, 5) : [];
    const filter: Record<string, unknown> = {
      importId: imp.id,
      ...(listName ? { listName } : { sourceKey: q.key }),
      ...(q.parent ? { parentValues: q.parent } : {}),
      ...(terms.length ? { $and: terms.map((t) => ({ words: { $regex: `^${escapeRe(t)}` } })) } : {}),
    };
    const [rows, counted] = await Promise.all([
      this.prisma.catalogueOption.findRaw({ filter: filter as never, options: { sort: { rowOrder: 1 }, skip: (q.page - 1) * q.pageSize, limit: q.pageSize, projection: { _id: 0, label: 1, savedValue: 1, parentValue: 1, askedOf: 1 } } as never }),
      this.prisma.$runCommandRaw({ count: 'CatalogueOption', query: filter as never }),
    ]);
    const items = rows as unknown as { label: string; savedValue: string; parentValue: string | null; askedOf: string | null }[];
    const total = Number((counted as { n?: number }).n ?? 0);
    return { attribute, listName, items, total, page: q.page, pageSize: q.pageSize };
  }

  /** Console Admin → Marketplace → Targeting availability: every panel key, whether it is offered, and why not. */
  private async settingsWhere(q: { panel?: Panel; state?: 'on' | 'off' | 'restricted' | 'blocked'; q?: string; category?: string }) {
    return {
      ...(q.panel ? { panel: q.panel } : {}),
      ...(q.category ? { sourceKey: { in: await this.keysInCategory(q.category, q.panel) } } : {}),
      ...(q.state === 'on' ? { marketplaceEnabled: true } : q.state === 'off' ? { marketplaceEnabled: false, validationErrors: { isEmpty: true } } : q.state === 'restricted' ? { restricted: true } : q.state === 'blocked' ? { NOT: { validationErrors: { isEmpty: true } } } : {}),
      ...(q.q ? { OR: [{ sourceKey: { contains: q.q, mode: 'insensitive' as const } }, { displayName: { contains: q.q, mode: 'insensitive' as const } }, { sourceKey: { in: await this.keysNamed(q.q, q.panel) } }] } : {}),
    };
  }

  /** Panel keys whose presentation category (the group the Super Admin switches on or off) is this one. */
  private async keysInCategory(category: string, panel?: Panel) {
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: 'ACTIVE', ...(panel ? { panel } : {}) }, select: { id: true } });
    const rows = await this.prisma.catalogueAttribute.findMany({ where: { importId: { in: imports.map((i) => i.id) }, presentationCategory: category }, select: { sourceKey: true }, distinct: ['sourceKey'] });
    return rows.map((r) => r.sourceKey);
  }

  /**
   * The simple Super Admin view: attributes grouped by category (Demographics, Income, Healthcare…), with how many are
   * offered. Personal data and typed answers can never be offered, so they are left out of the counts.
   */
  async groups(panel?: Panel) {
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: 'ACTIVE', ...(panel ? { panel } : {}) }, select: { id: true } });
    const [attrs, settings] = await Promise.all([
      this.prisma.catalogueAttribute.findMany({ where: { importId: { in: imports.map((i) => i.id) } }, select: { panel: true, sourceKey: true, shortLabel: true, presentationCategory: true }, orderBy: [{ panel: 'asc' }, { rowOrder: 'asc' }] }),
      this.prisma.attributeSetting.findMany({ where: panel ? { panel } : {}, select: { panel: true, sourceKey: true, displayName: true, marketplaceEnabled: true, validationErrors: true } }),
    ]);
    const set = new Map(settings.map((x) => [`${x.panel}:${x.sourceKey}`, x]));
    const seen = new Set<string>();
    const by = new Map<string, { category: string; total: number; offered: number; examples: string[]; panels: Set<string> }>();
    for (const a of attrs) {
      const id = `${a.panel}:${a.sourceKey}`;
      const st = set.get(id);
      if (seen.has(id) || !st || st.validationErrors.length) continue;
      seen.add(id);
      const g = by.get(a.presentationCategory) ?? { category: a.presentationCategory, total: 0, offered: 0, examples: [], panels: new Set<string>() };
      g.total++;
      if (st.marketplaceEnabled) g.offered++;
      const name = st.displayName || a.shortLabel;
      if (g.examples.length < 3 && !g.examples.includes(name)) g.examples.push(name);
      g.panels.add(a.panel);
      by.set(a.presentationCategory, g);
    }
    return { groups: [...by.values()].map((g) => ({ ...g, panels: [...g.panels] })) };
  }

  async settings(q: { panel?: Panel; state?: 'on' | 'off' | 'restricted' | 'blocked'; q?: string; page: number; pageSize: number }) {
    const where = await this.settingsWhere(q);
    const [items, total] = await Promise.all([
      this.prisma.attributeSetting.findMany({ where, orderBy: [{ panel: 'asc' }, { sourceKey: 'asc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.attributeSetting.count({ where }),
    ]);
    // Label, answer type and audiences from the catalogue in use, so the table reads as questions, not keys.
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: 'ACTIVE' }, select: { id: true, panel: true } });
    const attrs = await this.prisma.catalogueAttribute.findMany({
      where: { importId: { in: imports.map((i) => i.id) }, sourceKey: { in: [...new Set(items.map((m) => m.sourceKey))] } },
      select: { panel: true, sourceKey: true, label: true, shortLabel: true, answerType: true, audience: true, optionCount: true, presentationCategory: true },
    });
    return {
      items: items.map((m) => {
        const rows = attrs.filter((a) => a.panel === m.panel && a.sourceKey === m.sourceKey);
        return {
          ...m, label: rows[0]?.label ?? null, shortLabel: rows[0]?.shortLabel ?? null, name: m.displayName || rows[0]?.shortLabel || rows[0]?.label || m.sourceKey, answerType: rows[0]?.answerType ?? null, optionCount: rows[0]?.optionCount ?? 0,
          category: rows[0]?.presentationCategory ?? null, audiences: [...new Set(rows.map((r) => r.audience))], inCatalogue: rows.length > 0,
        };
      }),
      total, page: q.page, pageSize: q.pageSize,
    };
  }

  /**
   * Many attributes at once: the ticked ones (ids), or every one matching the table's filter. Personal data and
   * free-text answers are left as they are (they can never be offered) and counted as skipped.
   */
  async bulkUpdate(user: AuthUser, b: { ids?: string[]; filter?: { panel?: Panel; state?: 'on' | 'off' | 'blocked'; q?: string; category?: string }; marketplaceEnabled: boolean }) {
    const where = b.ids ? { id: { in: b.ids } } : await this.settingsWhere(b.filter ?? {});
    const all = await this.prisma.attributeSetting.findMany({ where, select: { id: true, panel: true, sourceKey: true, validationErrors: true, marketplaceEnabled: true } });
    const usable = all.filter((m) => m.validationErrors.length === 0);
    const change = usable.filter((m) => m.marketplaceEnabled !== b.marketplaceEnabled);
    if (change.length) await this.prisma.attributeSetting.updateMany({ where: { id: { in: change.map((m) => m.id) } }, data: { marketplaceEnabled: b.marketplaceEnabled, manuallySet: true, updatedById: user.id } });
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.attributes_bulk_changed', entityType: 'AttributeSetting', entityId: 'bulk', detail: { marketplaceEnabled: b.marketplaceEnabled, changed: change.length, keys: change.slice(0, 200).map((m) => `${m.panel}:${m.sourceKey}`) } });
    return { matched: all.length, changed: change.length, unchanged: usable.length - change.length, skipped: all.length - usable.length };
  }

  /** Several edits typed on the Targeting availability table, saved together. */
  async batchUpdate(user: AuthUser, items: { id: string; marketplaceEnabled?: boolean; displayName?: string | null }[]) {
    const out = { saved: 0, errors: [] as string[] };
    for (const it of items) {
      try { await this.updateSetting(user, it.id, it); out.saved++; } catch (e) {
        out.errors.push(`${it.id}: ${(e as { response?: { message?: string } }).response?.message ?? (e as Error).message}`);
      }
    }
    return out;
  }

  /** Targeting availability as one sheet (Excel, CSV …): edit short names and Offered, upload it back. */
  async settingsSheet(panel?: Panel) {
    const settings = await this.prisma.attributeSetting.findMany({ where: panel ? { panel } : {}, orderBy: [{ panel: 'asc' }, { sourceKey: 'asc' }] });
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: 'ACTIVE', ...(panel ? { panel } : {}) }, select: { id: true } });
    const attrs = await this.prisma.catalogueAttribute.findMany({ where: { importId: { in: imports.map((i) => i.id) } }, select: { panel: true, sourceKey: true, label: true, shortLabel: true, presentationCategory: true, audience: true }, orderBy: { rowOrder: 'asc' } });
    const by = new Map<string, typeof attrs>();
    for (const a of attrs) (by.get(`${a.panel}:${a.sourceKey}`) ?? by.set(`${a.panel}:${a.sourceKey}`, []).get(`${a.panel}:${a.sourceKey}`)!).push(a);
    const rows: string[][] = [SETTINGS_SHEET_HEADER];
    for (const m of settings) {
      const a = by.get(`${m.panel}:${m.sourceKey}`) ?? [];
      if (!a.length) continue; // no longer in the catalogue
      rows.push([
        PANEL_NAMES[m.panel as Panel], m.sourceKey, m.displayName ?? '', a[0]!.shortLabel || a[0]!.label, m.validationErrors.length ? 'Never' : m.marketplaceEnabled ? 'Yes' : 'No',
        a[0]!.presentationCategory, [...new Set(a.map((x) => AUDIENCE_NAMES[x.audience as Audience] ?? x.audience))].join(', '), a[0]!.label,
      ]);
    }
    return rows;
  }

  /** Applies an edited Targeting availability sheet: short names and Offered (Yes / No). Unchanged rows are left alone. */
  async applySettingsSheet(user: AuthUser, rows: string[][]) {
    const h = (rows[0] ?? []).map((c) => c.trim().toLowerCase());
    const col = (name: string) => h.indexOf(name.toLowerCase());
    const [cPanel, cKey, cName, cOffered] = [col('Panel'), col('Key'), col('Short name (users see this)'), col('Offered')];
    if (cPanel < 0 || cKey < 0 || (cName < 0 && cOffered < 0)) throw new BadRequestException(`The sheet needs the columns ${SETTINGS_SHEET_HEADER.slice(0, 5).join(', ')} (download it first to see the layout).`);
    const panelOf = (v: string) => (PANELS as readonly string[]).includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() as Panel : PANELS.find((p) => PANEL_NAMES[p].toLowerCase() === v.trim().toLowerCase());
    const existing = new Map((await this.prisma.attributeSetting.findMany()).map((m) => [`${m.panel}:${m.sourceKey}`, m]));
    const out = { renamed: 0, switchedOn: 0, switchedOff: 0, unchanged: 0, errors: [] as string[] };
    for (const [i, r] of rows.slice(1).entries()) {
      const key = (r[cKey] ?? '').trim();
      if (!key) continue;
      const p = panelOf(r[cPanel] ?? '');
      const m = p ? existing.get(`${p}:${key}`) : undefined;
      if (!m) { if (out.errors.length < 50) out.errors.push(`Row ${i + 2}: ${r[cPanel]} · ${key} is not an attribute here.`); continue; }
      const data: { displayName?: string | null; marketplaceEnabled?: boolean; manuallySet?: boolean; updatedById: string } = { updatedById: user.id };
      if (cName >= 0) {
        const name = (r[cName] ?? '').trim().slice(0, 80) || null;
        if (name !== (m.displayName ?? null)) { data.displayName = name; out.renamed++; }
      }
      if (cOffered >= 0) {
        const v = (r[cOffered] ?? '').trim().toLowerCase();
        const on = /^(yes|y|true|1|on|offered)$/.test(v) ? true : /^(no|n|false|0|off)$/.test(v) ? false : null;
        if (on === true && m.validationErrors.length) { if (out.errors.length < 50) out.errors.push(`Row ${i + 2}: ${key} can never be offered (personal data or typed text).`); }
        else if (on !== null && on !== m.marketplaceEnabled && !m.validationErrors.length) { Object.assign(data, { marketplaceEnabled: on, manuallySet: true }); if (on) out.switchedOn++; else out.switchedOff++; }
      }
      if (Object.keys(data).length > 1) await this.prisma.attributeSetting.update({ where: { id: m.id }, data });
      else out.unchanged++;
    }
    await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.attributes_sheet_applied', entityType: 'AttributeSetting', entityId: 'sheet', detail: { ...out, errors: out.errors.length } });
    return out;
  }

  /** Panel keys whose question or short name matches, in the catalogues in use. */
  private async keysNamed(q: string, panel?: Panel) {
    const imports = await this.prisma.catalogueImport.findMany({ where: { status: 'ACTIVE', ...(panel ? { panel } : {}) }, select: { id: true } });
    const rows = await this.prisma.catalogueAttribute.findMany({
      where: { importId: { in: imports.map((i) => i.id) }, OR: [{ shortLabel: { contains: q, mode: 'insensitive' } }, { label: { contains: q, mode: 'insensitive' } }] },
      select: { sourceKey: true }, take: 500,
    });
    return [...new Set(rows.map((r) => r.sourceKey))];
  }

  /**
   * The Console Admin's changes to one attribute: the switch (personal data and free-text answers can never be
   * switched on) and the short name shown in filters (empty = back to the automatic one).
   */
  async updateSetting(user: AuthUser, id: string, b: { marketplaceEnabled?: boolean; displayName?: string | null }) {
    const m = await this.prisma.attributeSetting.findUnique({ where: { id } });
    if (!m) throw new NotFoundException('Attribute setting not found');
    if (b.marketplaceEnabled === true && m.validationErrors.length) {
      throw new ConflictException({ statusCode: 409, code: 'ATTRIBUTE_NOT_USABLE', errors: m.validationErrors, message: `This attribute cannot be used for targeting: ${m.validationErrors.join(', ')}.` });
    }
    const data: { marketplaceEnabled?: boolean; manuallySet?: boolean; displayName?: string | null; updatedById: string } = { updatedById: user.id };
    if (b.marketplaceEnabled !== undefined) Object.assign(data, { marketplaceEnabled: b.marketplaceEnabled, manuallySet: true });
    if (b.displayName !== undefined) data.displayName = b.displayName?.trim() || null;
    const updated = await this.prisma.attributeSetting.update({ where: { id }, data });
    const detail = { panel: m.panel, sourceKey: m.sourceKey };
    if (b.marketplaceEnabled !== undefined && b.marketplaceEnabled !== m.marketplaceEnabled) {
      await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: b.marketplaceEnabled ? 'marketplace.attribute_enabled' : 'marketplace.attribute_disabled', entityType: 'AttributeSetting', entityId: id, detail });
    }
    if (b.displayName !== undefined && (data.displayName ?? null) !== m.displayName) {
      await this.audit.record({ organizationId: user.organizationId, actorId: user.id, action: 'marketplace.attribute_renamed', entityType: 'AttributeSetting', entityId: id, detail: { ...detail, from: m.displayName, to: data.displayName } });
    }
    return updated;
  }
}
