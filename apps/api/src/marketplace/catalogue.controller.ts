import { Body, Controller, Get, Module, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { AUDIENCES, PANELS, PRESENTATION_CATEGORIES } from './catalogue-rules';
import { CatalogueService, MAX_WORKBOOK_BYTES } from './catalogue.service';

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
const settingPatch = z.object({ marketplaceEnabled: z.boolean().optional(), displayName: z.string().trim().max(80).nullable().optional() }).strict()
  .refine((b) => b.marketplaceEnabled !== undefined || b.displayName !== undefined, 'Nothing to change.');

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

  @Get('catalogue/attributes') attributes(@Query(new ZodPipe(attributesQuery)) q: z.infer<typeof attributesQuery>) { return this.svc.attributes(q); }
  @Get('catalogue/options') options(@Query(new ZodPipe(optionsQuery)) q: z.infer<typeof optionsQuery>) { return this.svc.options(q); }

  @Get('attributes') settings(@Query(new ZodPipe(settingsQuery)) q: z.infer<typeof settingsQuery>) { return this.svc.settings(q); }
  @Put('attributes/:id') setEnabled(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(settingPatch)) b: z.infer<typeof settingPatch>) {
    return this.svc.updateSetting(u, id, b);
  }
}

@Module({ controllers: [CatalogueController], providers: [CatalogueService], exports: [CatalogueService] })
export class MarketplaceModule {}
