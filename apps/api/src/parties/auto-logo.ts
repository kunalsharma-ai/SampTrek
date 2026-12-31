/**
 * Automatic client and vendor logos (docs/AUTO_LOGOS.md).
 *
 * The logo comes from the company's own website: the icons it publishes in its home page
 * (apple-touch-icon, sized icons, SVG icon) and /favicon.ico as the last resort. The domain is the
 * saved website, else the domain of a contact's email when it is not a free mail provider. A copy is
 * kept in PartyLogo (source "auto"), so it is fetched once, not on every page view. A logo someone
 * uploaded is never replaced. Optional: a free Brandfetch client ID (Settings → Integrations →
 * Company logos) suggests websites for a company name; only the website the person picks is saved.
 */
import { BadRequestException, Body, Controller, Get, Global, Injectable, Logger, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, EDITORS, Roles, STAFF } from '../auth/decorators';
import { sha256 } from '../common/crypto';
import { ZodPipe } from '../common/zod.pipe';
import { IntegrationsService, isPrivateAddress } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { MAX_LOGO_BYTES, sniffLogo, svgProblem } from './logos';

type Kind = 'client' | 'vendor';
export interface LogoResult { ok: boolean; logoUrl?: string | null; domain?: string | null; reason?: string; source?: string }

/** Mail providers whose domain says nothing about the company. */
const FREE_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.in', 'yahoo.co.uk', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com',
  'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'zohomail.com', 'zohomail.in', 'gmx.com', 'gmx.de', 'mail.com', 'yandex.com', 'yandex.ru', 'rediffmail.com', 'qq.com', '163.com', '126.com', 'web.de', 'fastmail.com', 'tutanota.com',
]);

/** "https://www.acme.com/about" → "acme.com"; null when it is not a usable public host name. */
export function hostOf(website: string | null | undefined): string | null {
  if (!website?.trim()) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`);
    const h = u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
    if (!h.includes('.') || isIP(h) || h.endsWith('.local') || h.endsWith('.internal') || h === 'localhost') return null;
    return h;
  } catch {
    return null;
  }
}

/** The company domain of an email address, or null for free mail providers. */
export function emailDomain(email: string | null | undefined): string | null {
  const d = email?.split('@')[1]?.trim().toLowerCase();
  if (!d || FREE_MAIL.has(d)) return null;
  return hostOf(d);
}

interface Candidate { url: string; score: number }

/**
 * Icon candidates from a home page, best first: apple-touch-icon (made for app tiles, usually
 * 180 px on a solid background), then sized icons by size, then SVG icons, then other icons,
 * then the well-known paths.
 */
export function iconCandidates(html: string, base: string): string[] {
  const head = html.slice(0, 400_000);
  const out: Candidate[] = [];
  for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const attr = (n: string) => new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined) ?? null;
    const rel = (attr('rel') ?? '').toLowerCase();
    const href = attr('href');
    if (!href || !/\bicon\b|apple-touch-icon/.test(rel) || /^data:/i.test(href)) continue;
    let url: string;
    try { url = new URL(href, base).toString(); } catch { continue; }
    if (!/^https?:/i.test(url)) continue;
    const sizes = (attr('sizes') ?? '').toLowerCase();
    const px = Math.max(0, ...[...sizes.matchAll(/(\d+)x(\d+)/g)].map((s) => Math.min(Number(s[1]), Number(s[2]))));
    const svg = /\.svg(\?|$)/i.test(url) || /svg/i.test(attr('type') ?? '');
    let score = 10;
    if (rel.includes('apple-touch-icon')) score = 300 + Math.min(px || 180, 512) / 10;
    else if (svg || rel.includes('mask-icon')) score = rel.includes('mask-icon') ? 20 : 250;
    else if (px >= 64) score = 200 + Math.min(px, 512) / 10;
    else if (px) score = 50 + px;
    out.push({ url, score });
  }
  const origin = new URL(base).origin;
  out.push({ url: `${origin}/apple-touch-icon.png`, score: 5 }, { url: `${origin}/favicon.ico`, score: 1 });
  const seen = new Set<string>();
  return out.sort((a, b) => b.score - a.score).map((c) => c.url).filter((u) => !seen.has(u) && seen.add(u));
}

export type Fetcher = (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<Response>;

@Injectable()
export class AutoLogoService {
  private readonly log = new Logger(AutoLogoService.name);
  /** Background fetches after a save; off in tests, which call fill() themselves. */
  background = process.env.NODE_ENV !== 'test';
  fetcher: Fetcher = (url, init) => fetch(url, { ...init, redirect: 'manual' });
  resolve = async (host: string) => (await lookup(host, { all: true })).map((a) => a.address);
  /** Domains being fetched now, so two saves do not fetch twice. */
  private readonly busy = new Set<string>();

  constructor(private readonly prisma: PrismaService, private readonly integrations: IntegrationsService, private readonly audit: AuditService) {}

  async settings(org: string) {
    const env = (await this.integrations.resolve(org, 'company_logos').catch(() => ({ env: {} as Record<string, string> }))).env;
    return { on: (env.AUTO_LOGOS ?? 'on').trim() !== 'off', brandfetchId: env.BRANDFETCH_CLIENT_ID?.trim() || null };
  }

  /** Where the logo would come from: the website, else a contact's company email domain. */
  async domainOf(org: string, kind: Kind, id: string): Promise<string | null> {
    if (kind === 'client') {
      const c = await this.prisma.client.findFirst({ where: { id, organizationId: org }, select: { website: true, contacts: { select: { email: true } } } });
      if (!c) throw new NotFoundException('Client not found');
      return hostOf(c.website) ?? c.contacts.map((x) => emailDomain(x.email)).find(Boolean) ?? null;
    }
    const v = await this.prisma.vendor.findFirst({ where: { id, organizationId: org }, select: { website: true, contactEmail: true } });
    if (!v) throw new NotFoundException('Vendor not found');
    return hostOf(v.website) ?? emailDomain(v.contactEmail);
  }

  /** After a client or vendor is saved: fetch a logo in the background when it has none (or an automatic one from another domain). */
  later(org: string, kind: Kind, id: string) {
    if (!this.background) return;
    void this.fill(org, kind, id).catch((e) => this.log.debug(`Logo for ${kind} ${id}: ${(e as Error).message}`));
  }

  /**
   * Fetches and saves the logo. Without `force` it does nothing when there is an uploaded logo, or an
   * automatic one from the same domain. With `force` (the "Get logo" button) it replaces an automatic
   * logo, but still never an uploaded one unless `replaceUploaded`.
   */
  async fill(org: string, kind: Kind, id: string, opts: { force?: boolean; replaceUploaded?: boolean; actorId?: string } = {}): Promise<LogoResult> {
    const s = await this.settings(org);
    if (!s.on && !opts.force) return { ok: false, reason: 'Automatic logos are off in Settings → Integrations → Company logos.' };
    const domain = await this.domainOf(org, kind, id);
    if (!domain) return { ok: false, domain: null, reason: kind === 'client' ? 'Add the client’s website (or a contact email at the company’s own domain) first.' : 'Add the vendor’s website (or a contact email at the company’s own domain) first.' };
    const where = kind === 'client' ? { clientId: id } : { vendorId: id };
    const current = await this.prisma.partyLogo.findFirst({ where: { organizationId: org, ...where }, select: { source: true, sourceUrl: true } });
    if (current && current.source !== 'auto' && !opts.replaceUploaded) return { ok: false, domain, reason: 'This logo was uploaded by hand, so it is kept.' };
    if (current?.source === 'auto' && !opts.force && current.sourceUrl && hostOf(current.sourceUrl)?.endsWith(domain)) return { ok: true, domain, reason: 'Already has this company’s logo.' };
    const key = `${org}:${kind}:${id}`;
    if (this.busy.has(key)) return { ok: false, domain, reason: 'Already fetching.' };
    this.busy.add(key);
    try {
      const got = await this.fromSite(domain);
      if (!got) return { ok: false, domain, reason: `No logo found on ${domain}. Upload one instead.` };
      const hash = sha256(got.buf.toString('base64'));
      await this.prisma.partyLogo.upsert({
        where,
        create: { organizationId: org, ...where, contentType: got.type, data: new Uint8Array(got.buf), hash, bytes: got.buf.length, source: 'auto', sourceUrl: got.url },
        update: { contentType: got.type, data: new Uint8Array(got.buf), hash, bytes: got.buf.length, source: 'auto', sourceUrl: got.url },
      });
      await this.audit.record({ organizationId: org, actorId: opts.actorId ?? null, action: `${kind}.logo_auto`, entityType: kind === 'client' ? 'Client' : 'Vendor', entityId: id, detail: { domain, url: got.url, bytes: got.buf.length } });
      return { ok: true, domain, source: got.url, logoUrl: `/${kind}s/${id}/logo?v=${hash.slice(0, 12)}` };
    } finally {
      this.busy.delete(key);
    }
  }

  /** The best icon the company's site publishes, as an accepted logo image. */
  async fromSite(domain: string): Promise<{ buf: Buffer; type: string; url: string } | null> {
    let page: { body: Buffer; url: string } | null = null;
    for (const start of [`https://${domain}/`, `https://www.${domain}/`, `http://${domain}/`]) {
      page = await this.get(start, 600_000, 'text/html,application/xhtml+xml').catch(() => null);
      if (page) break;
    }
    const candidates = page ? iconCandidates(page.body.toString('utf8'), page.url) : [`https://${domain}/apple-touch-icon.png`, `https://${domain}/favicon.ico`];
    for (const url of candidates.slice(0, 8)) {
      const img = await this.get(url, MAX_LOGO_BYTES, 'image/*').catch(() => null);
      if (!img || img.body.length < 64) continue;
      const type = sniffLogo(img.body);
      if (!type || (type === 'image/svg+xml' && svgProblem(img.body))) continue;
      return { buf: img.body, type, url: img.url };
    }
    return null;
  }

  /** Name → candidate websites from Brandfetch Brand Search, when a client ID is set. Nothing is stored. */
  async suggest(org: string, name: string): Promise<{ enabled: boolean; results: { name: string; domain: string; icon: string | null }[] }> {
    const s = await this.settings(org);
    if (!s.brandfetchId || name.trim().length < 2) return { enabled: !!s.brandfetchId, results: [] };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch(`https://api.brandfetch.io/v2/search/${encodeURIComponent(name.trim())}?c=${encodeURIComponent(s.brandfetchId)}`, { signal: ctrl.signal, headers: { accept: 'application/json' } });
      if (!r.ok) return { enabled: true, results: [] };
      const j = (await r.json()) as { name?: string | null; domain?: string; icon?: string | null }[];
      return { enabled: true, results: (Array.isArray(j) ? j : []).filter((x) => x.domain && hostOf(x.domain)).slice(0, 6).map((x) => ({ name: x.name ?? x.domain!, domain: hostOf(x.domain)!, icon: x.icon && /^https:\/\//.test(x.icon) ? x.icon : null })) };
    } catch {
      return { enabled: true, results: [] };
    } finally {
      clearTimeout(t);
    }
  }

  /**
   * GET with the same safety as the redirect checks: public addresses only, at most 4 redirects
   * (each checked again), 6 seconds, and a size cap.
   */
  private async get(start: string, maxBytes: number, accept: string): Promise<{ body: Buffer; url: string } | null> {
    let url = new URL(start);
    for (let hop = 0; hop < 5; hop++) {
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
      if (url.username || url.password) return null;
      if (process.env.LINK_CHECK_ALLOW_PRIVATE !== 'true') {
        const host = url.hostname.replace(/^\[|\]$/g, '');
        const ips = isIP(host) ? [host] : await this.resolve(host);
        if (!ips.length || ips.some(isPrivateAddress)) return null;
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      try {
        const r = await this.fetcher(url.toString(), { signal: ctrl.signal, headers: { accept, 'user-agent': 'Mozilla/5.0 (compatible; SampTrek-LogoFetch/1.0)' } });
        if (r.status >= 300 && r.status < 400) {
          void r.body?.cancel().catch(() => undefined);
          const loc = r.headers.get('location');
          if (!loc) return null;
          url = new URL(loc, url);
          continue;
        }
        if (r.status !== 200 || !r.body) {
          void r.body?.cancel().catch(() => undefined);
          return null;
        }
        const declared = Number(r.headers.get('content-length') ?? 0);
        if (declared > maxBytes) {
          void r.body.cancel().catch(() => undefined);
          return null;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const reader = r.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > maxBytes) {
            void reader.cancel().catch(() => undefined);
            // An HTML page may be cut: the icons are in its head.
            if (accept.startsWith('text/html')) break;
            return null;
          }
          chunks.push(Buffer.from(value));
        }
        return { body: Buffer.concat(chunks), url: url.toString() };
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }
}

const fillSchema = z.object({ replaceUploaded: z.boolean().optional() });
const bulkSchema = z.object({ kind: z.enum(['client', 'vendor', 'both']).default('both') });

@Controller()
export class AutoLogoController {
  constructor(private readonly logos: AutoLogoService, private readonly prisma: PrismaService) {}

  /** Websites that match a company name (Brandfetch, when set up), to fill the website field. */
  @Get('logos/suggest')
  @Roles(...STAFF)
  suggest(@CurrentUser() u: AuthUser, @Query('name') name = '') {
    if (name.length > 200) throw new BadRequestException('Name too long');
    return this.logos.suggest(u.organizationId, name);
  }

  @Get('logos/settings')
  @Roles(...STAFF)
  async settings(@CurrentUser() u: AuthUser) {
    const s = await this.logos.settings(u.organizationId);
    return { on: s.on, suggest: !!s.brandfetchId };
  }

  @Post('clients/:id/logo/auto')
  @Roles(...EDITORS, 'SALES')
  client(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(fillSchema)) b: z.infer<typeof fillSchema>) {
    return this.logos.fill(u.organizationId, 'client', id, { force: true, replaceUploaded: b.replaceUploaded, actorId: u.id });
  }

  @Post('vendors/:id/logo/auto')
  @Roles(...EDITORS)
  vendor(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(fillSchema)) b: z.infer<typeof fillSchema>) {
    return this.logos.fill(u.organizationId, 'vendor', id, { force: true, replaceUploaded: b.replaceUploaded, actorId: u.id });
  }

  /** Master data → Company logos: fetch logos for every client and vendor that has none (up to 200 at a time). */
  @Post('logos/fill-missing')
  @Roles(...EDITORS)
  async fillMissing(@CurrentUser() u: AuthUser, @Body(new ZodPipe(bulkSchema)) b: z.infer<typeof bulkSchema>) {
    const org = u.organizationId;
    const todo: { kind: Kind; id: string; name: string }[] = [];
    if (b.kind !== 'vendor') todo.push(...(await this.prisma.client.findMany({ where: { organizationId: org, logo: { is: null } }, select: { id: true, name: true }, take: 200 })).map((c) => ({ kind: 'client' as const, ...c })));
    if (b.kind !== 'client') todo.push(...(await this.prisma.vendor.findMany({ where: { organizationId: org, logo: { is: null } }, select: { id: true, name: true }, take: 200 })).map((v) => ({ kind: 'vendor' as const, ...v })));
    const results: (LogoResult & { kind: Kind; id: string; name: string })[] = [];
    for (let i = 0; i < todo.length; i += 6) {
      results.push(...(await Promise.all(todo.slice(i, i + 6).map(async (t) => ({ ...t, ...(await this.logos.fill(org, t.kind, t.id, { force: true, actorId: u.id }).catch((e) => ({ ok: false, reason: (e as Error).message }))) })))));
    }
    return { checked: results.length, filled: results.filter((r) => r.ok).length, results };
  }

  /** How many clients and vendors have a logo, and from where. */
  @Get('logos/summary')
  @Roles(...STAFF)
  async summary(@CurrentUser() u: AuthUser) {
    const org = u.organizationId;
    const [clients, vendors, logos] = await Promise.all([
      this.prisma.client.count({ where: { organizationId: org } }),
      this.prisma.vendor.count({ where: { organizationId: org } }),
      this.prisma.partyLogo.findMany({ where: { organizationId: org }, select: { clientId: true, vendorId: true, source: true } }),
    ]);
    const count = (f: (l: (typeof logos)[number]) => boolean) => logos.filter(f).length;
    return {
      clients: { total: clients, withLogo: count((l) => !!l.clientId), auto: count((l) => !!l.clientId && l.source === 'auto') },
      vendors: { total: vendors, withLogo: count((l) => !!l.vendorId), auto: count((l) => !!l.vendorId && l.source === 'auto') },
    };
  }
}

@Global()
@Module({ providers: [AutoLogoService], controllers: [AutoLogoController], exports: [AutoLogoService] })
export class AutoLogoModule {}
