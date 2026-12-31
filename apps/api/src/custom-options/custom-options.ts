import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, EDITORS, Roles, STAFF } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { createManySkipDuplicates } from '../prisma/mongo-compat';

/**
 * Master data (docs/MASTER_DATA.md): the organisation's own dropdown values, kept per organisation
 * and offered in every form that uses the list. "Add +" on a dropdown saves here too.
 *
 * A row with `hidden: true` hides a standard (built-in) value from every dropdown; deleting that row
 * brings it back. `defaultVendor` lists vendors preselected on Create project (not master data).
 */
export const CUSTOM_OPTION_FIELDS = [
  'category', 'targetGroup', 'language', 'uidParam', 'defaultVendor',
  'clientCategory', 'vendorCategory', 'department', 'designation', 'documentCategory', 'quotaGroup',
] as const;
export type CustomOptionField = (typeof CUSTOM_OPTION_FIELDS)[number];

/** Lists where "rename everywhere" may change saved records. Link variables and languages change live links, so they never do. */
const RENAMES_RECORDS: CustomOptionField[] = ['category', 'targetGroup', 'clientCategory', 'vendorCategory', 'department', 'designation', 'documentCategory', 'quotaGroup'];

const fieldSchema = z.enum(CUSTOM_OPTION_FIELDS);
const value = z.string().trim().min(1).max(200);
const addSchema = z.object({ field: fieldSchema, value });
const renameSchema = z.object({ value, everywhere: z.boolean().optional() });
const replaceSchema = z.object({ field: fieldSchema, values: z.array(value).max(100) });
const hideSchema = z.object({ field: fieldSchema, value });
const renameValueSchema = z.object({ field: fieldSchema, from: value, to: value, everywhere: z.boolean().optional() });
const SELECT = { id: true, field: true, value: true, hidden: true, createdAt: true } as const;

const eqi = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

@Controller('custom-options')
export class CustomOptionsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** The organisation's own values, and hidden standard values (`hidden: true`). */
  @Get()
  @Roles(...STAFF)
  async list(@CurrentUser() u: AuthUser, @Query('field') field?: string) {
    const f = field ? fieldSchema.safeParse(field) : null;
    if (f && !f.success) throw new BadRequestException('Unknown field');
    const rows = await this.prisma.customOption.findMany({
      where: { organizationId: u.organizationId, ...(f ? { field: f.data } : {}) },
      orderBy: [{ field: 'asc' }, { value: 'asc' }],
      select: SELECT,
    });
    return rows.map((r) => ({ ...r, hidden: r.hidden === true }));
  }

  /**
   * How many saved records use each value of a list ("where is it used"), e.g. { "B2B": 12 }.
   * Values are matched exactly as saved.
   */
  @Get('usage')
  @Roles(...STAFF)
  async usage(@CurrentUser() u: AuthUser, @Query('field') field: string) {
    const f = fieldSchema.safeParse(field);
    if (!f.success) throw new BadRequestException('Unknown field');
    return { field: f.data, where: USED_IN[f.data], counts: await this.counts(u.organizationId, f.data) };
  }

  @Post()
  @Roles(...EDITORS)
  async add(@CurrentUser() u: AuthUser, @Body(new ZodPipe(addSchema)) body: z.infer<typeof addSchema>) {
    // The same wording in other letter case is the same option (no duplicates).
    const existing = (await this.prisma.customOption.findMany({ where: { organizationId: u.organizationId, field: body.field }, select: SELECT })).find((r) => eqi(r.value, body.value));
    if (existing) {
      if (existing.hidden) await this.prisma.customOption.update({ where: { id: existing.id }, data: { hidden: false } });
      return { ...existing, hidden: false };
    }
    const row = await this.prisma.customOption.create({
      data: { organizationId: u.organizationId, field: body.field, value: body.value, createdById: u.id },
      select: SELECT,
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-option.add', entityType: 'CustomOption', entityId: row.id, detail: body });
    return { ...row, hidden: false };
  }

  /** Hides a standard value from every dropdown. Records that use it keep it. */
  @Post('hide')
  @Roles(...EDITORS)
  async hide(@CurrentUser() u: AuthUser, @Body(new ZodPipe(hideSchema)) body: z.infer<typeof hideSchema>) {
    const existing = (await this.prisma.customOption.findMany({ where: { organizationId: u.organizationId, field: body.field }, select: SELECT })).find((r) => eqi(r.value, body.value));
    const row = existing
      ? await this.prisma.customOption.update({ where: { id: existing.id }, data: { hidden: true }, select: SELECT })
      : await this.prisma.customOption.create({ data: { organizationId: u.organizationId, field: body.field, value: body.value, hidden: true, createdById: u.id }, select: SELECT });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-option.hide', entityType: 'CustomOption', entityId: row.id, detail: body });
    return { ...row, hidden: true };
  }

  /** Replaces the whole list for one field (used to save the default vendors). */
  @Post('replace')
  @Roles(...EDITORS)
  async replace(@CurrentUser() u: AuthUser, @Body(new ZodPipe(replaceSchema)) body: z.infer<typeof replaceSchema>) {
    const values = [...new Set(body.values)];
    await this.prisma.$transaction(async (tx) => {
      await tx.customOption.deleteMany({ where: { organizationId: u.organizationId, field: body.field, value: { notIn: values } } });
      await createManySkipDuplicates(tx.customOption, 'CustomOption', values.map((value) => ({ organizationId: u.organizationId, field: body.field, value, createdById: u.id })));
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-option.replace', entityType: 'CustomOption', entityId: body.field, detail: body });
    return this.list(u, body.field);
  }

  /**
   * Renames any value of a list, standard or added. A standard value is hidden and the new wording
   * added. With `everywhere`, saved records that use the old wording change too (where allowed).
   */
  @Post('rename-value')
  @Roles(...EDITORS)
  async renameValue(@CurrentUser() u: AuthUser, @Body(new ZodPipe(renameValueSchema)) body: z.infer<typeof renameValueSchema>) {
    if (body.field === 'defaultVendor') throw new BadRequestException('Default vendors are chosen on Create project');
    if (body.from === body.to) return { renamed: 0 };
    const rows = await this.prisma.customOption.findMany({ where: { organizationId: u.organizationId, field: body.field } });
    const clash = rows.find((r) => eqi(r.value, body.to) && !eqi(r.value, body.from) && !r.hidden);
    if (clash) throw new ConflictException(`“${body.to}” is already in the list`);
    const own = rows.find((r) => r.value === body.from && !r.hidden);
    if (own) {
      const hiddenTwin = rows.find((r) => eqi(r.value, body.to) && r.hidden);
      if (hiddenTwin) await this.prisma.customOption.delete({ where: { id: hiddenTwin.id } });
      await this.prisma.customOption.update({ where: { id: own.id }, data: { value: body.to } });
    } else {
      await this.hide(u, { field: body.field, value: body.from });
      await this.add(u, { field: body.field, value: body.to });
    }
    const renamed = body.everywhere ? await this.renameRecords(u.organizationId, body.field, body.from, body.to) : 0;
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-option.rename', entityType: 'CustomOption', entityId: body.field, detail: { ...body, renamed } });
    return { renamed };
  }

  /** Fixes a typo in an option. With `everywhere`, records that use the old wording change too. */
  @Patch(':id')
  @Roles(...EDITORS)
  async rename(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(renameSchema)) body: z.infer<typeof renameSchema>) {
    const row = await this.prisma.customOption.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!row) throw new NotFoundException('Option not found');
    if (row.field === 'defaultVendor') throw new BadRequestException('Default vendors are chosen on Create project');
    const clash = await this.prisma.customOption.findFirst({ where: { organizationId: u.organizationId, field: row.field, value: { equals: body.value, mode: 'insensitive' }, id: { not: id } } });
    if (clash) throw new ConflictException(`“${body.value}” is already in the list`);
    const updated = await this.prisma.customOption.update({ where: { id }, data: { value: body.value }, select: SELECT });
    const renamed = body.everywhere ? await this.renameRecords(u.organizationId, row.field as CustomOptionField, row.value, body.value) : 0;
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-option.rename', entityType: 'CustomOption', entityId: id, detail: { field: row.field, from: row.value, to: body.value, renamed } });
    return { ...updated, hidden: updated.hidden === true, renamed };
  }

  /** Removes an added value, or brings back a hidden standard value. Records that use it keep it. */
  @Delete(':id')
  @Roles(...EDITORS)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const row = await this.prisma.customOption.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!row) throw new NotFoundException('Option not found');
    await this.prisma.customOption.delete({ where: { id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: row.hidden ? 'custom-option.restore' : 'custom-option.remove', entityType: 'CustomOption', entityId: id, detail: { field: row.field, value: row.value } });
    return { ok: true };
  }

  private async counts(org: string, field: CustomOptionField): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    const add = (rows: { v: string | null | undefined; n: number }[]) => { for (const r of rows) if (r.v) out[r.v] = (out[r.v] ?? 0) + r.n; };
    const p = this.prisma;
    switch (field) {
      case 'category':
        add((await p.project.groupBy({ by: ['category'], where: { organizationId: org }, _count: { _all: true } })).map((r) => ({ v: r.category, n: r._count._all })));
        break;
      case 'targetGroup':
      case 'language': {
        const rows = await p.projectCountry.findMany({ where: { project: { organizationId: org } }, select: { targetGroup: true, language: true } });
        add(rows.map((r) => ({ v: field === 'language' ? r.language : r.targetGroup, n: 1 })));
        break;
      }
      case 'uidParam':
        add((await p.vendor.groupBy({ by: ['uidParam'], where: { organizationId: org }, _count: { _all: true } })).map((r) => ({ v: r.uidParam, n: r._count._all })));
        break;
      case 'clientCategory':
        add((await p.client.groupBy({ by: ['category'], where: { organizationId: org }, _count: { _all: true } })).map((r) => ({ v: r.category, n: r._count._all })));
        break;
      case 'vendorCategory':
        add((await p.vendor.groupBy({ by: ['category'], where: { organizationId: org }, _count: { _all: true } })).map((r) => ({ v: r.category, n: r._count._all })));
        break;
      case 'department':
      case 'designation':
        add((await p.user.groupBy({ by: [field], where: { organizationId: org, active: true }, _count: { _all: true } })).map((r) => ({ v: r[field], n: r._count._all })));
        break;
      case 'documentCategory':
        add((await p.sharedFile.groupBy({ by: ['category'], where: { organizationId: org }, _count: { _all: true } })).map((r) => ({ v: r.category, n: r._count._all })));
        break;
      case 'quotaGroup': {
        const rows = await p.quotaCell.findMany({ where: { projectCountry: { project: { organizationId: org } } }, select: { group: true } });
        add(rows.map((r) => ({ v: r.group, n: 1 })));
        break;
      }
      case 'defaultVendor':
        break;
    }
    return out;
  }

  private async renameRecords(org: string, field: CustomOptionField, from: string, to: string): Promise<number> {
    if (!RENAMES_RECORDS.includes(field)) return 0;
    const p = this.prisma;
    switch (field) {
      case 'category': return (await p.project.updateMany({ where: { organizationId: org, category: from }, data: { category: to } })).count;
      case 'targetGroup': {
        // Updated one by one: updateMany has no relation filter on MongoDB.
        const ids = (await p.projectCountry.findMany({ where: { project: { organizationId: org }, targetGroup: from }, select: { id: true } })).map((r) => r.id);
        if (ids.length) await p.projectCountry.updateMany({ where: { id: { in: ids } }, data: { targetGroup: to } });
        return ids.length;
      }
      case 'clientCategory': return (await p.client.updateMany({ where: { organizationId: org, category: from }, data: { category: to } })).count;
      case 'vendorCategory': return (await p.vendor.updateMany({ where: { organizationId: org, category: from }, data: { category: to } })).count;
      case 'department': return (await p.user.updateMany({ where: { organizationId: org, department: from }, data: { department: to } })).count;
      case 'designation': return (await p.user.updateMany({ where: { organizationId: org, designation: from }, data: { designation: to } })).count;
      case 'documentCategory': return (await p.sharedFile.updateMany({ where: { organizationId: org, category: from }, data: { category: to } })).count;
      case 'quotaGroup': {
        const ids = (await p.quotaCell.findMany({ where: { projectCountry: { project: { organizationId: org } }, group: from }, select: { id: true } })).map((r) => r.id);
        if (ids.length) await p.quotaCell.updateMany({ where: { id: { in: ids } }, data: { group: to } });
        return ids.length;
      }
      default: return 0;
    }
  }
}

/** What "used" counts, shown next to the numbers on the Master data page. */
const USED_IN: Record<CustomOptionField, string> = {
  category: 'projects',
  targetGroup: 'markets',
  language: 'markets',
  uidParam: 'vendors',
  defaultVendor: 'projects',
  clientCategory: 'clients',
  vendorCategory: 'vendors',
  department: 'team members',
  designation: 'team members',
  documentCategory: 'documents',
  quotaGroup: 'quota cells',
};

@Module({ controllers: [CustomOptionsController] })
export class CustomOptionsModule {}
