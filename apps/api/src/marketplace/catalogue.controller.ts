import { BadRequestException, Body, Controller, Delete, Get, Module, Param, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { AiModule } from '../ai/ai.controller';
import { StarterPackService } from './starter-pack.service';
import { readFirstTable } from './catalogue-files';
import { writeXlsx } from './rate-card-tables';
import { XlsxError } from './xlsx';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, EDITORS, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { AUDIENCES, PANELS, PRESENTATION_CATEGORIES } from './catalogue-rules';
import { CatalogueService, MAX_WORKBOOK_BYTES } from './catalogue.service';
import { AUDIENCE_KEYS, MarketplaceAudience } from './pricing-engine';
import { AudienceModelService } from './audience-model.service';
import { MarketplaceService } from './marketplace.service';
import { MarketplaceQuotesService } from './marketplace-quotes.service';
import { MarketplaceTemplatesService, TEMPLATE_GROUPS, TEMPLATE_STATUS, TEMPLATE_VISIBILITY } from './marketplace-templates.service';
import { MAX_RATE_CARD_BYTES, RateCardPatch, RateCardService, SimulateInput } from './rate-card.service';

const catalogueExportQuery = z.object({ format: z.enum(['xlsx', 'csv', 'docx', 'html']).default('xlsx') });
const bulkPatch = z.object({
  ids: z.array(z.string().min(1).max(40)).min(1).max(5000).optional(),
  filter: z.object({ panel: z.enum(PANELS).optional(), state: z.enum(['on', 'off', 'blocked']).optional(), q: z.string().trim().max(100).optional(), category: z.string().trim().min(1).max(80).optional() }).strict().optional(),
  marketplaceEnabled: z.boolean(),
}).strict().refine((b) => !!b.ids !== !!b.filter, 'Send either ids or filter.');
const batchPatch = z.object({ items: z.array(z.object({ id: z.string().min(1).max(40), marketplaceEnabled: z.boolean().optional(), displayName: z.string().trim().max(80).nullable().optional() }).strict()).min(1).max(500) }).strict();
const sheetQuery = z.object({ panel: z.enum(PANELS).optional(), format: z.enum(['xlsx', 'csv']).default('xlsx') });
const exportQuery = z.object({ format: z.enum(['json', 'xlsx', 'csv', 'docx']).default('json') });
const page = { page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(50) };
const flag = z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true'));
const attributesQuery = z.object({
  panel: z.enum(PANELS), audience: z.enum(AUDIENCES).optional(), category: z.enum(PRESENTATION_CATEGORIES).optional(),
  q: z.string().trim().max(100).optional(), filterable: flag, ...page,
});
const optionsQuery = z.object({
  panel: z.enum(PANELS), key: z.string().trim().min(1).max(120).optional(), list: z.string().trim().min(1).max(120).optional(),
  parent: z.string().trim().min(1).max(200).optional(), q: z.string().trim().max(100).optional(), ...page,
});
const settingsQuery = z.object({
  panel: z.enum(PANELS).optional(), state: z.enum(['on', 'off', 'restricted', 'blocked']).optional(),
  q: z.string().trim().max(100).optional(), ...page,
});
export const settingPatch = z.object({ marketplaceEnabled: z.boolean().optional(), displayName: z.string().trim().max(80).nullable().optional() }).strict()
  .refine((b) => b.marketplaceEnabled !== undefined || b.displayName !== undefined, 'Nothing to change.');

const pct = z.number().min(0).max(100);
const n0 = z.number().min(0).max(1_000_000);
const settingsPatch = z.object({
  benchmark: z.object({ percentOfGrid: pct, targetingWeight: z.number().min(0).max(200), globalFloor: n0, maxDiscount: pct, maxCpi: z.number().positive().max(100_000), showToClients: z.boolean() }).partial().strict(),
  quota: z.object({
    softEfficiency: z.number().min(0.05).max(1), hardEfficiency: z.number().min(0.05).max(1), interlockEfficiency: z.number().min(0.05).max(1),
    softUplift: pct, hardUplift: pct, interlockUplift: pct, quotaUpliftCap: pct, customUplift: pct, maxTargetingUplift: pct,
    maxAttributes: z.number().int().min(1).max(50), maxCells: z.number().int().min(1).max(5000), irTargetingWeight: pct,
  }).partial().strict(),
  loi: z.object({ min: z.number().int().min(1), max: z.number().int().max(120), default: z.number().int() }).partial().strict(),
  ir: z.object({ min: z.number().min(0.1), max: z.number().max(100), default: z.number() }).partial().strict(),
  feasibility: z.object({ edgeRatio: z.number().min(1).max(5), belowOnePctUplift: z.number().min(1).max(5), pressureAt: pct, pressureUplift: pct, overUplift: pct, maxDays: z.number().int().min(1).max(365), lowWarnBelow: n0, minDays: z.number().int().min(1).max(365), setupDays: z.number().min(0).max(60), daysToReachAll: z.number().min(0).max(365), lowIrBelow: pct, lowIrExtraDays: z.number().min(0).max(60) }).partial().strict(),
  launch: z.object({
    softMin: n0, softMax: n0, softDefaultPct: pct, softNeedsApproval: z.boolean(), hardNeedsApproval: z.boolean(), requireSoftFirst: z.boolean(),
    maxBatches: z.number().int().min(1).max(100), minBatch: n0, autoReleasePct: pct,
  }).partial().strict(),
  currencies: z.array(z.object({ code: z.string().regex(/^[A-Z]{3}$/), symbol: z.string().max(5), rate: z.number().positive(), active: z.boolean() }).strict()).min(1).max(50),
  categoryUplift: z.record(z.string().max(60), pct),
  attributeUplift: z.record(z.string().max(200), pct),
  rules: z.array(z.object({
    id: z.string().max(60), name: z.string().trim().min(1).max(120),
    level: z.enum(['global', 'country', 'panel', 'segment', 'attribute', 'quota', 'currency', 'exception']),
    applies: z.enum(['minimum', 'recommended', 'both']), method: z.enum(['add', 'percent', 'floor', 'override']),
    value: z.number().min(-100_000).max(100_000), priority: z.number().int().optional(), active: z.boolean().optional(), expires: z.string().max(30).nullable().optional(),
    when: z.object({
      country: z.string().max(2), segment: z.string().max(40), attribute: z.string().max(200), option: z.string().max(200), currency: z.string().max(3),
      loiMin: z.number(), loiMax: z.number(), irMin: z.number(), irMax: z.number(),
    }).partial().strict().optional(),
  }).strict()).max(200),
}).partial().strict();
export const rateCardPatch = z.object({
  label: z.string().trim().max(80).nullable().optional(),
  settings: settingsPatch.optional(),
  markets: z.array(z.tuple([z.string().min(1).max(80), z.string().max(80), z.number().min(0).max(50), z.number().min(0).max(50), z.number().min(0).max(50)])).max(500).optional(),
}).strict().refine((b) => b.label !== undefined || b.settings || b.markets, 'Nothing to change.');
const quotaMap = z.record(z.string().max(200), z.number().min(0).max(1_000_000)).optional();
const simulateBody = z.object({
  rateCardId: z.string().max(40).optional(),
  countryCode: z.string().trim().regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code.'),
  audience: z.enum(AUDIENCE_KEYS as [MarketplaceAudience, ...MarketplaceAudience[]]),
  rateSegment: z.string().max(120).nullable().optional(),
  loi: z.number().min(1).max(120), ir: z.number().min(0.1).max(100), n: z.number().int().min(1).max(1_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  interlock: z.boolean().optional(),
  custom: z.array(z.object({ name: z.string().trim().min(1).max(80), sharePct: z.number().min(1).max(100) }).strict()).max(10).optional(),
  selections: z.array(z.object({
    panel: z.enum(PANELS), key: z.string().trim().min(1).max(120), chosen: z.array(z.string().max(200)).min(1).max(500),
    mode: z.enum(['target', 'soft', 'hard']).optional(), targets: quotaMap, min: quotaMap, max: quotaMap,
  }).strict()).max(50).optional(),
}).strict();

/**
 * Console Admin → Marketplace → Attribute catalogue, and Targeting availability (docs/MARKETPLACE_CATALOGUE.md).
 * Super Admin only: every super-admin/ route is checked in auth.guard.ts.
 */
@Controller('super-admin/marketplace')
@Roles('ADMIN')
export class CatalogueController {
  constructor(private readonly svc: CatalogueService) {}

  @Get('catalogue') summary() { return this.svc.summary(); }

  @Post('catalogue/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_WORKBOOK_BYTES + 1, files: 1 } }))
  import(@CurrentUser() u: AuthUser, @UploadedFile() file?: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    return this.svc.importWorkbook(u, file);
  }
  /** The active catalogue as Excel, CSV, Word or HTML, in the layout the import reads back. */
  @Get('catalogue/:panel/export')
  async exportCatalogue(@Param('panel', new ZodPipe(z.enum(PANELS))) panel: (typeof PANELS)[number], @Query(new ZodPipe(catalogueExportQuery)) q: z.infer<typeof catalogueExportQuery>, @Res({ passthrough: true }) res: Response) {
    const f = await this.svc.exportFile(panel, q.format);
    res.setHeader('Content-Type', f.type);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    return new StreamableFile(f.body);
  }

  @Get('catalogue/attributes') attributes(@Query(new ZodPipe(attributesQuery)) q: z.infer<typeof attributesQuery>) { return this.svc.attributes(q); }
  @Get('catalogue/options') options(@Query(new ZodPipe(optionsQuery)) q: z.infer<typeof optionsQuery>) { return this.svc.options(q); }

  /** Many at once: ticked ids, or everything matching the table's filter. */
  /** Several typed edits at once (names and switches), from the editable table. */
  @Put('attributes/batch') batch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(batchPatch)) b: z.infer<typeof batchPatch>) { return this.svc.batchUpdate(u, b.items); }
  @Put('attributes') bulk(@CurrentUser() u: AuthUser, @Body(new ZodPipe(bulkPatch)) b: z.infer<typeof bulkPatch>) { return this.svc.bulkUpdate(u, b); }
  /** Targeting availability as one sheet: ?format=xlsx|csv, optional ?panel=. */
  @Get('attributes/export')
  exportSettings(@Query(new ZodPipe(sheetQuery)) q: z.infer<typeof sheetQuery>, @Res({ passthrough: true }) res: Response) {
    return this.svc.settingsSheet(q.panel).then((rows) => {
      const t = [{ name: 'Targeting availability', rows }];
      const body = q.format === 'csv' ? Buffer.from(`\uFEFF${rows.map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n')}\r\n`, 'utf8') : writeXlsx(t);
      res.setHeader('Content-Type', q.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="targeting-availability${q.panel ? `-${q.panel}` : ''}.${q.format}"`);
      return new StreamableFile(body);
    });
  }
  @Post('attributes/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  importSettings(@CurrentUser() u: AuthUser, @UploadedFile() file?: { originalname: string; size: number; buffer: Buffer }) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose the edited Targeting availability sheet.');
    let rows: string[][];
    try { rows = readFirstTable(file.originalname || 'sheet', file.buffer); } catch (e) { if (e instanceof XlsxError) throw new BadRequestException(e.message); throw e; }
    return this.svc.applySettingsSheet(u, rows);
  }
  @Get('groups') groups(@Query(new ZodPipe(z.object({ panel: z.enum(PANELS).optional() }))) q: { panel?: (typeof PANELS)[number] }) { return this.svc.groups(q.panel); }
  @Get('attributes') settings(@Query(new ZodPipe(settingsQuery)) q: z.infer<typeof settingsQuery>) { return this.svc.settings(q); }
  @Put('attributes/:id') setEnabled(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(settingPatch)) b: z.infer<typeof settingPatch>) {
    return this.svc.updateSetting(u, id, b);
  }
}

/** Console Admin → Marketplace → Rate card and Simulator (docs/MARKETPLACE_RATE_CARD.md). Super Admin only. */
@Controller('super-admin/marketplace')
@Roles('ADMIN')
export class RateCardController {
  constructor(private readonly svc: RateCardService, private readonly pack_: StarterPackService) {}

  @Get('rate-cards') list() { return this.svc.list(); }
  @Post('rate-cards/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_RATE_CARD_BYTES + 1, files: 1 } }))
  import(@CurrentUser() u: AuthUser, @UploadedFile() file?: { originalname: string; mimetype: string; size: number; buffer: Buffer }) {
    return this.svc.importFile(u, file);
  }
  @Get('rate-cards/:id') get(@Param('id') id: string) { return this.svc.get(id); }
  /** ?format=json (default) | xlsx | csv | docx: the same tables the import reads back. */
  @Get('rate-cards/:id/export')
  async export(@Param('id') id: string, @Query(new ZodPipe(exportQuery)) q: z.infer<typeof exportQuery>, @Res({ passthrough: true }) res: Response) {
    if (q.format === 'json') return this.svc.exportJson(id);
    const f = await this.svc.exportFile(id, q.format);
    res.setHeader('Content-Type', f.type);
    res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`);
    return new StreamableFile(f.body);
  }

  /** Starter pack (docs/MARKETPLACE_STARTER_PACK.md): what it holds and what this server loaded; load what is missing now. */
  @Get('starter-pack') pack() { return this.pack_.status(); }
  @Post('starter-pack/load') async loadPack(@CurrentUser() u: AuthUser) { return { items: await this.pack_.load(u, 'admin') }; }
  @Post('rate-cards/:id/copy') copy(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.copy(u, id); }
  @Post('rate-cards/:id/activate') activate(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.activate(u, id); }
  @Put('rate-cards/:id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(rateCardPatch)) b: z.infer<typeof rateCardPatch>) {
    return this.svc.update(u, id, b as RateCardPatch);
  }
  @Delete('rate-cards/:id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.remove(u, id); }

  @Post('simulate') simulate(@Body(new ZodPipe(simulateBody)) b: z.infer<typeof simulateBody>) { return this.svc.simulate(b as SimulateInput); }
}

const modelList = z.object({ panel: z.enum(PANELS), q: z.string().trim().max(100).optional(), category: z.string().trim().max(80).optional(), changed: flag, ...page });
const modelDetail = z.object({ country: z.string().trim().regex(/^[A-Za-z]{2}$/).optional(), q: z.string().trim().max(100).optional() });
const modelPatch = z.object({
  upliftPct: z.number().min(0).max(100).nullable().optional(),
  shares: z.record(z.string().max(200), z.number().min(0).max(100).nullable()).optional(),
}).strict().refine((b) => b.upliftPct !== undefined || (b.shares && Object.keys(b.shares).length), 'Nothing to change.');

/**
 * Console Admin → Marketplace → CPI & feasibility model: the prebuilt targeting uplift and option shares of every
 * attribute, and the Console Admin's own numbers where they replace them (docs/MARKETPLACE_RATE_CARD.md).
 */
@Controller('super-admin/marketplace/model')
@Roles('ADMIN')
export class AudienceModelController {
  constructor(private readonly svc: AudienceModelService) {}

  @Get('attributes') list(@Query(new ZodPipe(modelList)) q: z.infer<typeof modelList>) { return this.svc.listAttributes(q); }
  @Get('attributes/:panel/:key') detail(@Param('panel', new ZodPipe(z.enum(PANELS))) panel: (typeof PANELS)[number], @Param('key') key: string, @Query(new ZodPipe(modelDetail)) q: z.infer<typeof modelDetail>) {
    return this.svc.attributeDetail(panel, key, q.country, q.q);
  }
  @Put('attributes/:panel/:key') update(@CurrentUser() u: AuthUser, @Param('panel', new ZodPipe(z.enum(PANELS))) panel: (typeof PANELS)[number], @Param('key') key: string, @Body(new ZodPipe(modelPatch)) b: z.infer<typeof modelPatch>) {
    return this.svc.update(u, panel, key, b);
  }
  @Delete('attributes/:panel/:key') reset(@CurrentUser() u: AuthUser, @Param('panel', new ZodPipe(z.enum(PANELS))) panel: (typeof PANELS)[number], @Param('key') key: string) {
    return this.svc.reset(u, panel, key);
  }
}

// ───────────── The Marketplace for users (docs/MARKETPLACE.md): short names and answers only, never the question ─────────────
const audienceEnum = z.enum(AUDIENCE_KEYS as [MarketplaceAudience, ...MarketplaceAudience[]]);
const browseQuery = z.object({
  audience: audienceEnum, category: z.enum(PRESENTATION_CATEGORIES).optional(), q: z.string().trim().max(100).optional(),
  page: page.page, pageSize: z.coerce.number().int().min(1).max(100).default(30),
});
const answersQuery = z.object({
  audience: audienceEnum, country: z.string().trim().regex(/^[A-Za-z]{2}$/).transform((v) => v.toUpperCase()).optional(), q: z.string().trim().max(100).optional(),
});
const pctMap = z.record(z.string().max(200), z.number().min(0).max(100)).optional();
const draftBody = z.object({
  audience: audienceEnum,
  selections: z.array(z.object({
    panel: z.enum(PANELS), key: z.string().trim().min(1).max(120), chosen: z.array(z.string().max(200)).max(500),
    mode: z.enum(['target', 'soft', 'hard']).optional(), targets: pctMap, min: pctMap, max: pctMap,
  }).strict()).max(30),
  excludedCountryIds: z.array(z.string().max(40)).max(200).default([]),
  price: z.object({ mode: z.enum(['auto', 'manual']), cpi: z.record(z.string().max(40), z.number().min(0.01).max(100_000)).default({}) }).strict().nullable().optional(),
  nested: z.object({ keys: z.array(z.string().max(120)).min(2).max(3), cells: z.record(z.string().max(1000), z.number().min(0).max(100)).optional() }).strict().nullable().optional(),
}).strict();
const noteBody = z.object({ note: z.string().trim().max(500).optional() }).strict();
const launchBody = z.object({ type: z.enum(['full', 'soft', 'batch']), softPct: z.number().int().min(1).max(100).optional(), batches: z.number().int().min(2).max(100).optional(), plan: z.array(z.record(z.string(), z.number().int().min(0).max(1_000_000))).min(2).max(100).optional(), autoRelease: z.object({ mode: z.enum(['manual', 'interval', 'percent']), minutes: z.number().int().min(5).max(43_200).optional(), pct: z.number().int().min(1).max(100).optional() }).strict().optional() }).strict();

export const templateBody = z.object({
  name: z.string().trim().min(2).max(80), blurb: z.string().trim().max(160).optional(), group: z.enum(TEMPLATE_GROUPS), audience: audienceEnum,
  selections: z.array(z.object({
    panel: z.enum(PANELS), key: z.string().trim().min(1).max(120), chosen: z.array(z.string().max(200)).min(1).max(500),
    mode: z.enum(['target', 'soft', 'hard']).optional(), targets: pctMap, min: pctMap, max: pctMap,
  }).strict()).min(1).max(30),
  visibility: z.enum(TEMPLATE_VISIBILITY), planIds: z.array(z.string().max(40)).max(50).optional(), organizationIds: z.array(z.string().max(40)).max(500).optional(),
}).strict();
const templateCreate = templateBody.extend({ status: z.enum(['DRAFT', 'LIVE']).optional() });

/** Console Admin → Marketplace → Ready-made audiences (docs/MARKETPLACE.md "Ready-made audiences"). Super Admin only. */
@Controller('super-admin/marketplace/templates')
@Roles('ADMIN')
export class TemplatesAdminController {
  constructor(private readonly svc: MarketplaceTemplatesService) {}

  @Get() list() { return this.svc.list(); }
  @Get(':tid') get(@Param('tid') id: string) { return this.svc.get(id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(templateCreate)) b: z.infer<typeof templateCreate>) { const { status, ...rest } = b; return this.svc.create(u, rest, status); }
  @Put(':tid') update(@CurrentUser() u: AuthUser, @Param('tid') id: string, @Body(new ZodPipe(templateBody)) b: z.infer<typeof templateBody>) { return this.svc.update(u, id, b); }
  @Post(':tid/status') status(@CurrentUser() u: AuthUser, @Param('tid') id: string, @Body(new ZodPipe(z.object({ status: z.enum(TEMPLATE_STATUS) }).strict())) b: { status: (typeof TEMPLATE_STATUS)[number] }) { return this.svc.setStatus(u, id, b.status); }
  @Post(':tid/copy') copy(@CurrentUser() u: AuthUser, @Param('tid') id: string) { return this.svc.copy(u, id); }
  @Delete(':tid') remove(@CurrentUser() u: AuthUser, @Param('tid') id: string) { return this.svc.remove(u, id); }
}

@Controller('marketplace')
@Roles(...EDITORS)
export class MarketplaceController {
  constructor(private readonly svc: MarketplaceService, private readonly templates: MarketplaceTemplatesService) {}

  @Get('audiences') audiences() { return this.svc.audiences(); }
  /** Ready-made audiences this company may use. */
  @Get('templates') templateList(@CurrentUser() u: AuthUser) { return this.templates.forUser(u); }
  @Get('attributes') attributes(@CurrentUser() u: AuthUser, @Query(new ZodPipe(browseQuery)) q: z.infer<typeof browseQuery>) { return this.svc.attributes(u, q); }
  @Get('attributes/:panel/:key') answers(@CurrentUser() u: AuthUser, @Param('panel', new ZodPipe(z.enum(PANELS))) panel: (typeof PANELS)[number], @Param('key') key: string, @Query(new ZodPipe(answersQuery)) q: z.infer<typeof answersQuery>) {
    return this.svc.options(u, { ...q, panel, key });
  }
}

@Controller('projects/:id/marketplace')
@Roles(...EDITORS)
export class ProjectMarketplaceController {
  constructor(private readonly svc: MarketplaceService, private readonly templates: MarketplaceTemplatesService) {}

  @Get() get(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.get(u, id); }
  @Put() save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(draftBody)) b: z.infer<typeof draftBody>) { return this.svc.save(u, id, b); }
  /** Copies a ready-made audience into this project's draft (its own copy). */
  @Post('template') useTemplate(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ templateId: z.string().min(1).max(40) }).strict())) b: { templateId: string }) { return this.templates.apply(u, id, b.templateId); }
  /** Prices the given (possibly unsaved) audience; saves nothing. */
  @Post('quote') quote(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(draftBody)) b: z.infer<typeof draftBody>) { return this.svc.quote(u, id, b); }
}

/** Approval snapshots and launches (docs/MARKETPLACE.md "Approval and launch"). */
@Controller('projects/:id/marketplace/quotes')
@Roles(...EDITORS)
export class MarketplaceQuotesController {
  constructor(private readonly svc: MarketplaceQuotesService) {}

  @Get() list(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.svc.list(u, id); }
  /** Prices the saved draft and freezes it as a quote. */
  @Post() submit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(noteBody)) b: z.infer<typeof noteBody>) { return this.svc.submit(u, id, b.note); }
  @Post(':quoteId/approve') approve(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('quoteId') q: string, @Body(new ZodPipe(noteBody)) b: z.infer<typeof noteBody>) { return this.svc.decide(u, id, q, true, b.note); }
  @Post(':quoteId/reject') reject(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('quoteId') q: string, @Body(new ZodPipe(noteBody)) b: z.infer<typeof noteBody>) { return this.svc.decide(u, id, q, false, b.note); }
  @Post(':quoteId/launch') launch(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('quoteId') q: string, @Body(new ZodPipe(launchBody)) b: z.infer<typeof launchBody>) { return this.svc.launch(u, id, q, b); }
  @Post('launches/:launchId/release') release(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('launchId') l: string) { return this.svc.release(u, id, l); }
  @Post('launches/:launchId/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('launchId') l: string) { return this.svc.cancel(u, id, l); }
}

@Module({
  imports: [AiModule],
  controllers: [CatalogueController, RateCardController, AudienceModelController, TemplatesAdminController, MarketplaceController, ProjectMarketplaceController, MarketplaceQuotesController],
  providers: [CatalogueService, RateCardService, AudienceModelService, MarketplaceService, MarketplaceQuotesService, MarketplaceTemplatesService, StarterPackService],
  exports: [CatalogueService, RateCardService, AudienceModelService, MarketplaceService, MarketplaceQuotesService, MarketplaceTemplatesService],
})
export class MarketplaceModule {}
