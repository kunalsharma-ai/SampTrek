import { Body, Controller, Get, Injectable, Put } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * SEO settings of the public SampTrek website (docs/WEBSITE_SEO.md), kept by the Super Admin in
 * Super Admin → Website & SEO and stored on the organisation that runs the server (platformSettings.website).
 * Everything is optional: the website has written defaults for every page (apps/web/lib/site-seo.ts),
 * and a value saved here replaces the default for that one field.
 */
const text = (max: number) => z.string().trim().max(max);
const url = z.string().trim().max(300).refine((s) => s === '' || /^https:\/\/[^\s]+$/i.test(s), 'Use a full https:// address');
const pathStr = z.string().trim().max(300).regex(/^\/[^\s?#]*$/, 'Start with / and leave out spaces, ? and #');

export const PAGE_SEO = z.object({
  title: text(70).optional(),
  description: text(170).optional(),
  keywords: text(400).optional(),
  ogImage: url.optional(),
  noindex: z.boolean().optional(),
  canonical: url.optional(),
}).strict();

export const websiteSeoSchema = z.object({
  /** The address the website is reached at, e.g. https://samptrek.sampledge.com (canonical links, sitemap). */
  siteUrl: url.optional(),
  /** Per page key (home, security, features, features/<slug>, login, register, support). */
  pages: z.record(z.string().max(80).regex(/^[a-z0-9/-]+$/), PAGE_SEO).optional(),
  /** Analytics and search consoles: only ids, never scripts. */
  ga4Id: text(30).regex(/^(G-[A-Z0-9]{4,20})?$/, 'A GA4 id looks like G-XXXXXXX').optional(),
  gtmId: text(30).regex(/^(GTM-[A-Z0-9]{4,12})?$/, 'A Tag Manager id looks like GTM-XXXXXX').optional(),
  googleVerification: text(120).regex(/^[A-Za-z0-9_-]*$/, 'Paste only the content value of the meta tag').optional(),
  bingVerification: text(120).regex(/^[A-Za-z0-9_-]*$/, 'Paste only the content value of the meta tag').optional(),
  /** Who publishes the site, for the Organization structured data and the footer. */
  organization: z.object({
    name: text(120).optional(),
    email: z.string().trim().max(200).refine((s) => s === '' || /^\S+@\S+\.\S+$/.test(s), 'Use an email address').optional(),
    phone: text(40).optional(),
    address: text(300).optional(),
    country: text(2).regex(/^([A-Z]{2})?$/, 'Two capital letters, e.g. IN').optional(),
    sameAs: z.array(url).max(10).optional(),
  }).strict().optional(),
  /** Alt text for the website's screenshots, by screen key (apps/web/lib/site-content.ts SHOT). */
  altText: z.record(z.string().max(40).regex(/^[a-zA-Z]+$/), text(200)).optional(),
  /** Social cards: the X (Twitter) account, e.g. @sampledge, and the default share picture. */
  twitterHandle: text(30).regex(/^(@[A-Za-z0-9_]{1,15})?$/, 'Looks like @name').optional(),
  defaultOgImage: url.optional(),
  /** Structured data blocks that can be switched off (all on by default). */
  schema: z.object({ organization: z.boolean().optional(), software: z.boolean().optional(), faq: z.boolean().optional(), breadcrumbs: z.boolean().optional() }).strict().optional(),
  /** Website pages left out of sitemap.xml (they can still be opened). */
  sitemapExclude: z.array(pathStr).max(50).optional(),
  /** Old addresses that move permanently (301) to a new one. */
  redirects: z.array(z.object({ from: pathStr, to: z.union([pathStr, url]) }).strict()).max(200).optional(),
  /** Extra addresses robots.txt keeps search engines out of (the app itself is always kept out). */
  disallow: z.array(pathStr).max(50).optional(),
}).strict();
export type WebsiteSeo = z.infer<typeof websiteSeoSchema>;

@Injectable()
export class WebsiteSeoService {
  constructor(private readonly prisma: PrismaService, private readonly integrations: IntegrationsService, private readonly audit: AuditService) {}

  async get(): Promise<WebsiteSeo> {
    const id = await this.integrations.ownerId();
    if (!id) return {};
    const o = await this.prisma.organization.findUnique({ where: { id }, select: { platformSettings: true } });
    const parsed = websiteSeoSchema.safeParse(((o?.platformSettings ?? {}) as { website?: unknown }).website ?? {});
    return parsed.success ? parsed.data : {};
  }

  async save(u: AuthUser, body: WebsiteSeo) {
    const id = await this.integrations.ownerId();
    if (!id) return body;
    const redirects = (body.redirects ?? []).filter((r) => r.from !== r.to);
    const next = { ...body, redirects };
    const o = await this.prisma.organization.findUnique({ where: { id }, select: { platformSettings: true } });
    const settings = { ...((o?.platformSettings ?? {}) as object), website: next };
    await this.prisma.organization.update({ where: { id }, data: { platformSettings: settings as unknown as Prisma.InputJsonValue } });
    await this.audit.record({ organizationId: id, actorId: u.id, action: 'superadmin.website_seo', entityType: 'Platform', entityId: 'website', detail: { pages: Object.keys(next.pages ?? {}).length, redirects: redirects.length, bySuperAdmin: u.name } });
    return next;
  }
}

/** Public: the website reads its SEO settings (no secrets live here). */
@Public()
@Controller('public/website')
export class WebsiteSeoPublicController {
  constructor(private readonly svc: WebsiteSeoService) {}
  @Get() get() { return this.svc.get(); }
}

/** Super Admin → Website & SEO (auth.guard.ts checks the Super Admin for every super-admin/ route). */
@Controller('super-admin/website')
@Roles('ADMIN')
export class WebsiteSeoAdminController {
  constructor(private readonly svc: WebsiteSeoService) {}
  @Get() get() { return this.svc.get(); }
  @Put() save(@CurrentUser() u: AuthUser, @Body(new ZodPipe(websiteSeoSchema)) b: WebsiteSeo) { return this.svc.save(u, b); }
}
