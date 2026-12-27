/**
 * Addresses for SampBidx under /api/v1/public/sampbidx (API key), and the staff side: the connection
 * card in Settings, completing a draft from Won bids, cancelling a project. docs/SAMPBIDX_INTEGRATION.md.
 */
import { Body, Controller, Get, Headers, HttpCode, Module, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, EDITORS, Public, Roles } from '../auth/decorators';
import { AuthUser } from '../auth/auth.types';
import { decryptSecret, encryptSecret } from '../auth/totp';
import { config } from '../common/config';
import { randomToken } from '../common/crypto';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { ProjectsModule } from '../projects/projects.controller';
import { ApiKeyGuard, ApiRequest, Scope } from '../public-api/api-key.guard';
import { ApiKeysService } from '../public-api/api-keys';
import { apiError, SampbidxService } from './sampbidx.service';
import { SampbidxOutbox, sampbidxSecretKey } from './sampbidx-outbox';

const iso = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const limitOf = (v: unknown) => {
  if (v === undefined || v === '') return 200;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 200) throw apiError(400, 'invalid_limit', 'limit must be a whole number from 1 to 200');
  return n;
};

@Controller('public/sampbidx')
@Public()
@UseGuards(ApiKeyGuard)
export class SampbidxPublicController {
  constructor(private readonly svc: SampbidxService, private readonly prisma: PrismaService) {}

  /** Connection test: checks the key and says what it may do. */
  @Get('health')
  async health(@Req() req: ApiRequest) {
    const k = req.apiKey!;
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: k.organizationId }, select: { name: true, slug: true } });
    const missing = ['projects:read', 'projects:create'].filter((s) => !k.scopes.includes(s));
    await this.svc.log(k.organizationId, { action: 'health', ok: true, httpStatus: 200, message: missing.length ? `Key lacks ${missing.join(', ')}` : 'Connection test' });
    return { ok: true, organisation: org.name, organisation_slug: org.slug, permissions: k.scopes, missing_permissions: missing, key: { name: k.name, prefix: k.prefix, expires_at: k.expiresAt } };
  }

  @Post('projects')
  @Scope('projects:create')
  async create(@Req() req: ApiRequest, @Body() body: unknown, @Headers('idempotency-key') idem: string | undefined, @Res({ passthrough: true }) res: Response) {
    const r = await this.svc.create(req.apiKey!, body, idem);
    res.status(r.status);
    return r.body;
  }

  @Get('projects')
  @Scope('projects:read')
  list(@Req() req: ApiRequest, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    return this.svc.list(req.apiKey!.organizationId, limitOf(limit), cursor || undefined);
  }

  @Get('projects/updated-since')
  @Scope('projects:read')
  updatedSince(@Req() req: ApiRequest, @Query('since') since?: string, @Query('limit') limit?: string, @Query('cursor') cursor?: string) {
    const d = since && iso.test(since) ? new Date(since) : null;
    if (!d || Number.isNaN(d.getTime())) throw apiError(400, 'invalid_since', 'since must be an ISO 8601 time');
    return this.svc.updatedSince(req.apiKey!.organizationId, d, limitOf(limit), cursor || undefined);
  }

  @Get('projects/status-summary')
  @Scope('projects:read')
  statusSummary(@Req() req: ApiRequest) {
    return this.svc.statusSummary(req.apiKey!.organizationId);
  }

  @Get('projects/:id')
  @Scope('projects:read')
  one(@Req() req: ApiRequest, @Param('id') id: string) {
    return this.svc.view(req.apiKey!.organizationId, id);
  }
}

const connectionSchema = z.object({
  eventsUrl: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), z.string().trim().url().max(500).refine((u) => u.startsWith('https://') || (config.allowHttpRedirects && u.startsWith('http://')), 'Use an https:// address').nullable().optional()),
  /** Made by SampBidx; stored encrypted and never shown again. Empty = keep the stored one. */
  secret: z.string().trim().min(16, 'The signing secret is at least 16 characters').max(500).optional(),
  defaultPmId: z.string().min(1).nullable().optional(),
  createClients: z.boolean().optional(),
  eventsOn: z.boolean().optional(),
}).strict();

const marketSchema = z.object({
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  language: z.string().min(2).max(10),
  targetGroup: z.string().max(200).optional(),
  targetCompletes: z.number().int().min(1).max(1_000_000),
  loiMinutes: z.number().int().min(1).max(240),
  irPercent: z.number().int().min(1).max(100).optional(),
  cpi: z.number().min(0).max(100000).optional(),
});
const completeSchema = z.object({ markets: z.array(marketSchema).max(100).default([]) });
const cancelSchema = z.object({ reason: z.string().trim().min(3, 'Give a reason').max(500) });
const remarksSchema = z.object({ remarks: z.string().trim().max(2000).nullable() });

/** Staff: the connection card and the actions on drafts and projects. */
@Controller()
export class SampbidxStaffController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly svc: SampbidxService,
    private readonly outbox: SampbidxOutbox,
    private readonly keys: ApiKeysService,
    private readonly audit: AuditService,
  ) {}

  @Get('integrations/sampbidx/connection')
  async connection(@CurrentUser() u: AuthUser) {
    const [c, keys, people, recent] = await Promise.all([
      this.prisma.sampbidxConnection.findUnique({ where: { organizationId: u.organizationId } }),
      this.prisma.apiKey.findMany({ where: { organizationId: u.organizationId, revokedAt: null, scopes: { has: 'projects:create' } }, select: { id: true, name: true, prefix: true, lastUsedAt: true, expiresAt: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.user.findMany({ where: { organizationId: u.organizationId, active: true, role: { in: ['ADMIN', 'PROJECT_MANAGER'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      this.prisma.sampbidxLog.findFirst({ where: { organizationId: u.organizationId, direction: 'IN', ok: true }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    const base = `${config.publicBaseUrl}/api/v1/public/sampbidx`;
    return {
      apiBase: config.publicBaseUrl,
      addresses: {
        health: '/api/v1/public/sampbidx/health',
        createProject: '/api/v1/public/sampbidx/projects',
        listProjects: '/api/v1/public/sampbidx/projects',
        changedSince: '/api/v1/public/sampbidx/projects/updated-since?since={since}',
        oneProject: '/api/v1/public/sampbidx/projects/{project_id}',
        statusSummary: '/api/v1/public/sampbidx/projects/status-summary',
      },
      base,
      keys: keys.map((k) => ({ ...k, active: !k.expiresAt || k.expiresAt > new Date() })),
      people,
      eventsUrl: c?.eventsUrl ?? null,
      hasSecret: !!c?.secretEnc,
      defaultPmId: c?.defaultPmId ?? null,
      createClients: c?.createClients ?? true,
      eventsOn: c?.eventsOn ?? true,
      lastCallAt: recent?.createdAt ?? null,
      lastSuccessAt: c?.lastSuccessAt ?? null,
      lastErrorAt: c?.lastErrorAt ?? null,
      lastError: c?.lastError ?? null,
    };
  }

  @Put('integrations/sampbidx/connection')
  @Roles('ADMIN')
  async save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(connectionSchema)) b: z.infer<typeof connectionSchema>) {
    if (b.defaultPmId && !(await this.prisma.user.count({ where: { id: b.defaultPmId, organizationId: u.organizationId, active: true, role: { in: ['ADMIN', 'PROJECT_MANAGER'] } } }))) throw apiError(400, 'unknown_person', 'Pick an active admin or project manager');
    const data = {
      ...(b.eventsUrl !== undefined ? { eventsUrl: b.eventsUrl } : {}),
      ...(b.secret ? { secretEnc: encryptSecret(b.secret, sampbidxSecretKey()) } : {}),
      ...(b.defaultPmId !== undefined ? { defaultPmId: b.defaultPmId } : {}),
      ...(b.createClients !== undefined ? { createClients: b.createClients } : {}),
      ...(b.eventsOn !== undefined ? { eventsOn: b.eventsOn } : {}),
    };
    // Events start from now: switching them on does not send every old project.
    await this.prisma.sampbidxConnection.upsert({ where: { organizationId: u.organizationId }, create: { organizationId: u.organizationId, eventsCursor: new Date(), ...data }, update: data });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'integration.sampbidx.connection', entityType: 'Organization', entityId: u.organizationId, detail: { ...b, secret: b.secret ? 'changed' : undefined } });
    return this.connection(u);
  }

  /** A key for SampBidx: read projects and create them from won bids. Shown once. */
  @Post('integrations/sampbidx/key')
  @Roles('ADMIN')
  async key(@CurrentUser() u: AuthUser) {
    return this.keys.create(u, { name: 'SampBidx', scopes: ['projects:read', 'projects:create'] });
  }

  /** Sends a signed `samptrek.ping` to the events address and reports what SampBidx answered. */
  @Post('integrations/sampbidx/test')
  @Roles('ADMIN')
  @HttpCode(200)
  async test(@CurrentUser() u: AuthUser) {
    const c = await this.prisma.sampbidxConnection.findUnique({ where: { organizationId: u.organizationId } });
    if (!c?.eventsUrl || !c.secretEnc) throw apiError(400, 'not_set_up', 'Enter the events address and the signing secret from SampBidx first');
    const body = JSON.stringify({ event: 'samptrek.ping', data: { message: 'Test from SampTrek', at: new Date().toISOString() } });
    const r = await this.outbox.send(c.eventsUrl, decryptSecret(c.secretEnc, sampbidxSecretKey()), `evt_test_${randomToken(8)}`, body);
    const ok = r.status >= 200 && r.status < 300;
    const message = ok ? 'SampBidx accepted the signed test message' : r.status === 403 ? 'SampBidx refused the signature: check the signing secret and the server clock' : r.status === 404 ? 'SampBidx does not know this address, or the connection is switched off there' : r.error ?? `SampBidx answered HTTP ${r.status}`;
    await this.prisma.sampbidxConnection.update({ where: { id: c.id }, data: ok ? { lastSuccessAt: new Date() } : { lastErrorAt: new Date(), lastError: `Test: ${message}` } });
    await this.prisma.sampbidxLog.create({ data: { organizationId: u.organizationId, direction: 'OUT', action: 'test', ok, httpStatus: r.status || null, message } });
    return { ok, status: r.status, message };
  }

  @Get('integrations/sampbidx/log')
  @Roles('ADMIN')
  log(@CurrentUser() u: AuthUser) {
    return this.prisma.sampbidxLog.findMany({ where: { organizationId: u.organizationId }, orderBy: { createdAt: 'desc' }, take: 100 });
  }

  @Post('won-bids/:id/complete')
  @Roles(...EDITORS)
  @HttpCode(200)
  complete(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(completeSchema)) b: z.infer<typeof completeSchema>) {
    return this.svc.complete(u, id, b.markets);
  }

  @Post('won-bids/:id/mark-complete')
  @Roles(...EDITORS)
  @HttpCode(200)
  markComplete(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.markComplete(u, id);
  }

  @Post('projects/:id/cancel')
  @Roles(...EDITORS)
  @HttpCode(200)
  cancel(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(cancelSchema)) b: z.infer<typeof cancelSchema>) {
    return this.svc.cancel(u, id, b.reason);
  }

  @Post('projects/:id/uncancel')
  @Roles(...EDITORS)
  @HttpCode(200)
  uncancel(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.svc.uncancel(u, id);
  }

  @Put('projects/:id/closure-remarks')
  @Roles(...EDITORS)
  remarks(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(remarksSchema)) b: z.infer<typeof remarksSchema>) {
    return this.svc.closureRemarks(u, id, b.remarks || null);
  }
}

@Module({ imports: [ProjectsModule], controllers: [SampbidxPublicController, SampbidxStaffController], providers: [SampbidxService, ApiKeyGuard, ApiKeysService] })
export class SampbidxModule {}
