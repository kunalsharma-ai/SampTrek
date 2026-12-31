/**
 * Custom fields (docs/MASTER_DATA.md#custom-fields): fields an organisation adds to its client, vendor
 * and project forms without a developer. Each field has a type; values are saved in the record's
 * `customFields` JSON under the field's key, which never changes, so renaming a field keeps its values.
 */
import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Patch, Post, Query, Global } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, EDITORS, Roles, STAFF } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

export const CUSTOM_FIELD_MODULES = ['client', 'vendor', 'project'] as const;
export type CustomFieldModule = (typeof CUSTOM_FIELD_MODULES)[number];
export const CUSTOM_FIELD_TYPES = ['text', 'number', 'date', 'select', 'multiselect', 'checkbox', 'email', 'phone', 'url', 'file'] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

export interface FieldDef { key: string; label: string; type: string; options: string[]; required: boolean; active: boolean }
/** A file value: a document in the record's files (SharedFile). */
export interface FileValue { id: string; name: string }
export type CustomValues = Record<string, string | number | boolean | string[] | FileValue>;

/** Schema for the `customFields` object a form sends: keys to values, null clears one. */
export const customValuesSchema = z.record(z.string().max(60), z.unknown()).refine((o) => Object.keys(o).length <= 100, 'Too many custom fields');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[0-9 ()./-]{5,30}$/;

/** "Account manager's region" → "account_manager_s_region"; unique against `taken`. */
export function keyFromLabel(label: string, taken: Set<string>): string {
  const base = label.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'field';
  let key = /^[a-z]/.test(base) ? base : `f_${base}`;
  for (let n = 2; taken.has(key); n++) key = `${base.slice(0, 36)}_${n}`;
  return key;
}

/**
 * Checks and normalises the values a form sent against the organisation's fields. Values for
 * unknown or switched-off fields are refused; `existing` values are kept unless the form sends a
 * new value or null. Required fields must have a value after the merge.
 */
export function cleanValues(defs: FieldDef[], incoming: Record<string, unknown> | undefined | null, existing: unknown, opts: { checkRequired: boolean; fileIds?: Set<string> }): CustomValues {
  const out: CustomValues = { ...((existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {}) as CustomValues) };
  const errors: string[] = [];
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const [key, raw] of Object.entries(incoming ?? {})) {
    const d = byKey.get(key);
    if (!d) { errors.push(`Unknown field “${key}”`); continue; }
    if (!d.active) continue;
    if (raw === null || raw === undefined || raw === '' || (Array.isArray(raw) && raw.length === 0)) { delete out[key]; continue; }
    const bad = (why: string) => errors.push(`${d.label}: ${why}`);
    switch (d.type as CustomFieldType) {
      case 'text': if (typeof raw !== 'string' || raw.length > 2000) bad('use text up to 2,000 characters'); else out[key] = raw.trim(); break;
      case 'number': { const n = typeof raw === 'number' ? raw : Number(raw); if (!Number.isFinite(n)) bad('use a number'); else out[key] = n; break; }
      case 'date': if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) bad('use a date'); else out[key] = raw; break;
      case 'select': if (typeof raw !== 'string' || !d.options.includes(raw)) bad('pick one of the choices'); else out[key] = raw; break;
      case 'multiselect': if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || !d.options.includes(x))) bad('pick from the choices'); else out[key] = [...new Set(raw as string[])]; break;
      case 'checkbox': if (typeof raw !== 'boolean') bad('use yes or no'); else out[key] = raw; break;
      case 'email': if (typeof raw !== 'string' || !EMAIL.test(raw.trim())) bad('use a valid email address'); else out[key] = raw.trim().toLowerCase(); break;
      case 'phone': if (typeof raw !== 'string' || !PHONE.test(raw.trim())) bad('use a valid phone number'); else out[key] = raw.trim(); break;
      case 'url': {
        let ok = false;
        try { ok = typeof raw === 'string' && /^https?:$/.test(new URL(raw.trim()).protocol); } catch { ok = false; }
        if (!ok) bad('use a full address starting with https://'); else out[key] = (raw as string).trim();
        break;
      }
      case 'file': {
        const f = raw as Partial<FileValue>;
        if (!f || typeof f !== 'object' || typeof f.id !== 'string' || typeof f.name !== 'string') bad('upload a file');
        else if (opts.fileIds && !opts.fileIds.has(f.id)) bad('the file was not found');
        else out[key] = { id: f.id, name: f.name.slice(0, 300) };
        break;
      }
      default: bad('unknown field type');
    }
  }
  if (opts.checkRequired) for (const d of defs) if (d.active && d.required && d.type !== 'file' && (out[d.key] === undefined || (d.type === 'checkbox' && out[d.key] !== true))) errors.push(`${d.label} is required`);
  if (errors.length) throw new BadRequestException(errors.join(' · '));
  return out;
}

/**
 * The JSON to save, or undefined when the form sent no custom fields. Required fields are checked
 * only when a form sends custom fields: quick add, bulk import and SampBidx can still create records.
 */
export async function cleanCustomFields(prisma: PrismaService | Prisma.TransactionClient, org: string, module: CustomFieldModule, incoming: Record<string, unknown> | undefined, existing: unknown): Promise<Prisma.InputJsonValue | undefined> {
  if (incoming === undefined) return undefined;
  const defs = await prisma.customFieldDef.findMany({ where: { organizationId: org, module }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { key: true, label: true, type: true, options: true, required: true, active: true } });
  const ids = Object.values(incoming).map((v) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as FileValue).id : undefined)).filter((x): x is string => typeof x === 'string');
  const fileIds = ids.length ? new Set((await prisma.sharedFile.findMany({ where: { organizationId: org, id: { in: ids } }, select: { id: true } })).map((f) => f.id)) : undefined;
  return cleanValues(defs, incoming, existing, { checkRequired: true, fileIds }) as Prisma.InputJsonValue;
}

@Injectable()
export class CustomFieldsService {
  constructor(private readonly prisma: PrismaService) {}

  clean(org: string, module: CustomFieldModule, incoming: Record<string, unknown> | undefined, existing: unknown, _creating?: boolean) {
    return cleanCustomFields(this.prisma, org, module, incoming, existing);
  }
}

const moduleSchema = z.enum(CUSTOM_FIELD_MODULES);
const optionsSchema = z.array(z.string().trim().min(1).max(200)).max(200).refine((o) => new Set(o.map((x) => x.toLowerCase())).size === o.length, 'Two choices are the same');
const createSchema = z.object({
  module: moduleSchema,
  label: z.string().trim().min(1).max(120),
  type: z.enum(CUSTOM_FIELD_TYPES),
  options: optionsSchema.default([]),
  required: z.boolean().default(false),
  help: z.string().trim().max(300).nullable().optional(),
}).refine((b) => !['select', 'multiselect'].includes(b.type) || b.options.length > 0, { message: 'Add at least one choice', path: ['options'] });
const updateSchema = z.object({
  label: z.string().trim().min(1).max(120).optional(),
  options: optionsSchema.optional(),
  required: z.boolean().optional(),
  active: z.boolean().optional(),
  position: z.number().int().min(0).max(10_000).optional(),
  help: z.string().trim().max(300).nullable().optional(),
}).strict();
const SELECT = { id: true, module: true, key: true, label: true, type: true, options: true, required: true, active: true, position: true, help: true, createdAt: true } as const;

@Controller('custom-fields')
export class CustomFieldsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** ?module=client|vendor|project; ?active=1 only fields in use on forms. */
  @Get()
  @Roles(...STAFF)
  async list(@CurrentUser() u: AuthUser, @Query('module') module?: string, @Query('active') active?: string) {
    const m = module ? moduleSchema.safeParse(module) : null;
    if (m && !m.success) throw new BadRequestException('Unknown module');
    return this.prisma.customFieldDef.findMany({
      where: { organizationId: u.organizationId, ...(m ? { module: m.data } : {}), ...(active ? { active: true } : {}) },
      orderBy: [{ module: 'asc' }, { position: 'asc' }, { createdAt: 'asc' }],
      select: SELECT,
    });
  }

  /** How many clients, vendors or projects have a value in each field (where it is used). */
  @Get('usage')
  @Roles(...STAFF)
  async usage(@CurrentUser() u: AuthUser) {
    const org = u.organizationId;
    const [clients, vendors, projects] = await Promise.all([
      this.prisma.client.findMany({ where: { organizationId: org }, select: { customFields: true } }),
      this.prisma.vendor.findMany({ where: { organizationId: org }, select: { customFields: true } }),
      this.prisma.project.findMany({ where: { organizationId: org }, select: { customFields: true } }),
    ]);
    const count = (rows: { customFields: unknown }[]) => {
      const out: Record<string, number> = {};
      for (const r of rows) if (r.customFields && typeof r.customFields === 'object') for (const k of Object.keys(r.customFields)) out[k] = (out[k] ?? 0) + 1;
      return out;
    };
    return { client: count(clients), vendor: count(vendors), project: count(projects) };
  }

  @Post()
  @Roles(...EDITORS)
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(createSchema)) b: z.infer<typeof createSchema>) {
    const existing = await this.prisma.customFieldDef.findMany({ where: { organizationId: u.organizationId, module: b.module }, select: { key: true, label: true, position: true } });
    if (existing.some((e) => e.label.toLowerCase() === b.label.toLowerCase())) throw new ConflictException(`A ${b.module} field called “${b.label}” already exists`);
    if (existing.length >= 60) throw new BadRequestException('Up to 60 custom fields per form');
    const row = await this.prisma.customFieldDef.create({
      data: {
        organizationId: u.organizationId, module: b.module, key: keyFromLabel(b.label, new Set(existing.map((e) => e.key))), label: b.label, type: b.type,
        options: ['select', 'multiselect'].includes(b.type) ? b.options : [], required: b.required, help: b.help ?? null,
        position: Math.max(-1, ...existing.map((e) => e.position)) + 1, createdById: u.id,
      },
      select: SELECT,
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-field.create', entityType: 'CustomFieldDef', entityId: row.id, detail: { module: b.module, label: b.label, type: b.type } });
    return row;
  }

  @Patch(':id')
  @Roles(...EDITORS)
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(updateSchema)) b: z.infer<typeof updateSchema>) {
    const row = await this.prisma.customFieldDef.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!row) throw new NotFoundException('Field not found');
    if (b.label && b.label.toLowerCase() !== row.label.toLowerCase()) {
      const clash = await this.prisma.customFieldDef.findFirst({ where: { organizationId: u.organizationId, module: row.module, label: { equals: b.label, mode: 'insensitive' }, id: { not: id } } });
      if (clash) throw new ConflictException(`A ${row.module} field called “${b.label}” already exists`);
    }
    if (b.options && ['select', 'multiselect'].includes(row.type) && !b.options.length) throw new BadRequestException('Add at least one choice');
    const updated = await this.prisma.customFieldDef.update({
      where: { id },
      data: { ...b, ...(b.options && !['select', 'multiselect'].includes(row.type) ? { options: [] } : {}) },
      select: SELECT,
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-field.update', entityType: 'CustomFieldDef', entityId: id, detail: b });
    return updated;
  }

  /** Deletes the field. Saved values stay in the records (hidden), so adding a field with the same key later shows them again. */
  @Delete(':id')
  @Roles(...EDITORS)
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const row = await this.prisma.customFieldDef.findFirst({ where: { id, organizationId: u.organizationId } });
    if (!row) throw new NotFoundException('Field not found');
    await this.prisma.customFieldDef.delete({ where: { id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'custom-field.delete', entityType: 'CustomFieldDef', entityId: id, detail: { module: row.module, label: row.label } });
    return { ok: true };
  }
}

@Global()
@Module({ providers: [CustomFieldsService], controllers: [CustomFieldsController], exports: [CustomFieldsService] })
export class CustomFieldsModule {}
