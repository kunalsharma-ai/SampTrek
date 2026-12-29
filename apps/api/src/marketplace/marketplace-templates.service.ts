/**
 * Ready-made audiences (docs/MARKETPLACE.md "Ready-made audiences").
 *
 * - The Super Admin makes them in Console Admin → Marketplace → Ready-made audiences, from the attributes the
 *   Marketplace offers (original panel keys and saved values). Contact details and typed text can never be used,
 *   and switched-off attributes are refused, exactly as in a project.
 * - A template is shown to every company with the Marketplace, to some plans or to some companies, once it is LIVE.
 * - Using one copies its audience, targeting and quotas into the project's own draft. The project keeps its copy;
 *   a later change to the template never alters it. Markets, completes, LOI and IR stay the project's own.
 * - A template has no price: the CPI always comes from the active rate card.
 * - One with sensitive answers (health, ethnicity, religion) is shown locked to people without
 *   "Marketplace: sensitive attributes", and cannot be used by them.
 * - When a new catalogue version drops an attribute or an answer, the template keeps the rest and says what is
 *   missing; nothing is swapped for something else.
 */
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { AudienceModelService } from './audience-model.service';
import { cleanSelection, DraftSelection, MarketplaceService, Offered } from './marketplace.service';
import { MARKETPLACE_AUDIENCES, MarketplaceAudience } from './pricing-engine';

export const TEMPLATE_GROUPS = ['consumer', 'b2b', 'teen', 'health'] as const;
export type TemplateGroup = (typeof TEMPLATE_GROUPS)[number];
export const TEMPLATE_VISIBILITY = ['all', 'plans', 'orgs'] as const;
export const TEMPLATE_STATUS = ['DRAFT', 'LIVE', 'OFF'] as const;
export type TemplateStatus = (typeof TEMPLATE_STATUS)[number];

export interface TemplateBody {
  name: string; blurb?: string; group: TemplateGroup; audience: MarketplaceAudience; selections: DraftSelection[];
  visibility: (typeof TEMPLATE_VISIBILITY)[number]; planIds?: string[]; organizationIds?: string[];
}

/** The filter chip a template shows under, from its audience, when the Super Admin does not pick one. */
export const GROUP_OF: Record<MarketplaceAudience, TemplateGroup> = { cons: 'consumer', b2b: 'b2b', teen: 'teen', hcp: 'health', pt: 'health', cg: 'health', tpt: 'health' };

type Row = Prisma.MarketplaceTemplateGetPayload<object>;
interface AttrOut { panel: string; key: string; name: string; offered: boolean; restricted: boolean; chosen: { value: string; label: string; offered: boolean }[]; quota: string | null }

const pct = (v: number) => `${Math.round(v * 10) / 10}%`;

@Injectable()
export class MarketplaceTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly market: MarketplaceService,
    private readonly model: AudienceModelService,
  ) {}

  /** Each attribute with its short name, the chosen answers' labels and the quota in words; what is gone is marked. */
  private async describe(audience: MarketplaceAudience, sels: DraftSelection[], o: Offered | null): Promise<AttrOut[]> {
    const out: AttrOut[] = [];
    const names = await this.market.names('', audience, sels);
    for (const s of sels) {
      const a = o?.panel === s.panel ? o.keys.get(s.key) : undefined;
      let labels = new Map<string, string>();
      if (o && a) {
        const attr = await this.prisma.catalogueAttribute.findFirst({ where: { importId: o.importId, sourceKey: s.key, audience: { in: [...MARKETPLACE_AUDIENCES[audience].catalogue] } }, orderBy: { rowOrder: 'asc' } });
        if (attr) labels = new Map((await this.model.options(attr, null, { include: s.chosen })).options.map((x) => [x.savedValue, x.label]));
      }
      const chosen = s.chosen.map((v) => ({ value: v, label: labels.get(v) ?? v, offered: labels.has(v) }));
      const lab = (v: string) => labels.get(v) ?? v;
      const quota = s.mode === 'hard' && s.targets && Object.keys(s.targets).length
        ? Object.entries(s.targets).map(([v, n]) => `${lab(v)} ${pct(n)}`).join(' · ')
        : s.mode === 'soft' && (s.min || s.max)
          ? s.chosen.filter((v) => s.min?.[v] != null || s.max?.[v] != null).map((v) => `${lab(v)} ${s.min?.[v] != null ? `at least ${pct(s.min[v]!)}` : ''}${s.min?.[v] != null && s.max?.[v] != null ? ', ' : ''}${s.max?.[v] != null ? `at most ${pct(s.max[v]!)}` : ''}`).join(' · ')
          : null;
      out.push({ panel: s.panel, key: s.key, name: a?.name ?? names[s.key] ?? s.key, offered: !!a, restricted: !!a?.restricted, chosen, quota });
    }
    return out;
  }

  private sels(t: Row): DraftSelection[] { return (t.selections as unknown as DraftSelection[]) ?? []; }

  /** How many attributes or answers the current catalogue no longer offers. */
  private missing(attrs: AttrOut[]) { return attrs.reduce((n, a) => n + (a.offered ? a.chosen.filter((c) => !c.offered).length : 1), 0); }

  // ---------------------------------------------------------------- Super Admin

  async list() {
    const rows = await this.prisma.marketplaceTemplate.findMany({ orderBy: [{ status: 'asc' }, { name: 'asc' }] });
    const used = await this.prisma.marketplaceDraft.groupBy({ by: ['templateId'], where: { templateId: { in: rows.map((r) => r.id) } }, _count: { _all: true } });
    const uses = new Map(used.map((u) => [u.templateId, u._count._all]));
    const offered = new Map<string, Offered | null>();
    const out = [];
    for (const t of rows) {
      const aud = t.audience as MarketplaceAudience;
      if (!offered.has(aud)) offered.set(aud, await this.market.offered({} as AuthUser, aud, true));
      const attrs = await this.describe(aud, this.sels(t), offered.get(aud)!);
      out.push(this.summary(t, attrs, uses.get(t.id) ?? 0));
    }
    return { items: out };
  }

  private summary(t: Row, attrs: AttrOut[], uses?: number) {
    return {
      id: t.id, name: t.name, blurb: t.blurb, group: t.group, audience: t.audience, audienceName: MARKETPLACE_AUDIENCES[t.audience as MarketplaceAudience]?.name ?? t.audience,
      status: t.status, visibility: t.visibility, planIds: t.planIds, organizationIds: t.organizationIds,
      attributes: attrs, restricted: attrs.some((a) => a.restricted), missing: this.missing(attrs), uses, updatedAt: t.updatedAt,
    };
  }

  async get(id: string) {
    const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ready-made audience not found.');
    const aud = t.audience as MarketplaceAudience;
    const attrs = await this.describe(aud, this.sels(t), await this.market.offered({} as AuthUser, aud, true));
    return { ...this.summary(t, attrs), selections: this.sels(t) };
  }

  /** Offered attributes only (sensitive ones allowed: the template is then locked for people without the permission), each once, real answers. */
  private async check(b: TemplateBody) {
    const o = await this.market.offered({} as AuthUser, b.audience, true);
    if (!o) throw new BadRequestException({ code: 'NO_CATALOGUE', message: `No attribute catalogue is set up for ${MARKETPLACE_AUDIENCES[b.audience].name} yet.` });
    if (!b.selections.length) throw new BadRequestException('Add at least one attribute.');
    const seen = new Set<string>();
    for (const s of b.selections) {
      const a = s.panel === o.panel ? o.keys.get(s.key) : undefined;
      if (!a) throw new BadRequestException({ code: 'ATTRIBUTE_NOT_OFFERED', message: `${s.key} is not offered by the Marketplace for ${MARKETPLACE_AUDIENCES[b.audience].name}.` });
      if (seen.has(s.key)) throw new BadRequestException(`${a.name} is chosen twice.`);
      seen.add(s.key);
      if (!s.chosen.length) throw new BadRequestException(`Pick at least one answer for ${a.name}.`);
      const attr = await this.prisma.catalogueAttribute.findFirst({ where: { importId: o.importId, sourceKey: s.key, audience: { in: [...MARKETPLACE_AUDIENCES[b.audience].catalogue] } }, orderBy: { rowOrder: 'asc' } });
      const known = new Set(attr ? (await this.model.options(attr, null, { include: s.chosen })).options.map((x) => x.savedValue) : []);
      const bad = s.chosen.find((v) => !known.has(v));
      if (bad !== undefined) throw new BadRequestException({ code: 'ANSWER_NOT_OFFERED', message: `"${bad}" is not an answer of ${a.name}.` });
    }
    if (b.visibility === 'plans' && !b.planIds?.length) throw new BadRequestException('Pick at least one plan.');
    if (b.visibility === 'orgs' && !b.organizationIds?.length) throw new BadRequestException('Pick at least one company.');
    if (b.planIds?.length && (await this.prisma.plan.count({ where: { id: { in: b.planIds } } })) !== new Set(b.planIds).size) throw new BadRequestException('A plan was not found.');
    if (b.organizationIds?.length && (await this.prisma.organization.count({ where: { id: { in: b.organizationIds } } })) !== new Set(b.organizationIds).size) throw new BadRequestException('A company was not found.');
  }

  private data(b: TemplateBody) {
    return {
      name: b.name, nameKey: b.name.trim().toLowerCase(), blurb: b.blurb ?? '', group: b.group, audience: b.audience,
      selections: b.selections.map(cleanSelection) as unknown as Prisma.InputJsonValue,
      visibility: b.visibility, planIds: b.visibility === 'plans' ? [...new Set(b.planIds ?? [])] : [], organizationIds: b.visibility === 'orgs' ? [...new Set(b.organizationIds ?? [])] : [],
    };
  }

  private async uniqueName(name: string, id?: string) {
    const other = await this.prisma.marketplaceTemplate.findUnique({ where: { nameKey: name.trim().toLowerCase() }, select: { id: true } });
    if (other && other.id !== id) throw new ConflictException({ code: 'NAME_TAKEN', message: `A ready-made audience called "${name}" already exists.` });
  }

  async create(u: AuthUser, b: TemplateBody, status: 'DRAFT' | 'LIVE' = 'DRAFT') {
    await this.uniqueName(b.name);
    await this.check(b);
    const t = await this.prisma.marketplaceTemplate.create({ data: { ...this.data(b), status, createdById: u.id, updatedById: u.id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.template_created', entityType: 'MarketplaceTemplate', entityId: t.id, detail: { name: t.name, audience: t.audience, status } });
    return this.get(t.id);
  }

  async update(u: AuthUser, id: string, b: TemplateBody) {
    const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ready-made audience not found.');
    await this.uniqueName(b.name, id);
    await this.check(b);
    await this.prisma.marketplaceTemplate.update({ where: { id }, data: { ...this.data(b), updatedById: u.id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.template_edited', entityType: 'MarketplaceTemplate', entityId: id, detail: { name: b.name, audience: b.audience } });
    return this.get(id);
  }

  /** Publish (LIVE), turn off (OFF) or back to draft. Publishing checks the template against today's catalogue. */
  async setStatus(u: AuthUser, id: string, status: TemplateStatus) {
    const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ready-made audience not found.');
    if (status === 'LIVE') {
      const d = await this.get(id);
      if (d.missing) throw new BadRequestException({ code: 'TEMPLATE_OUTDATED', message: 'Some attributes or answers are not offered any more. Open it, remove them, save, then publish.' });
    }
    await this.prisma.marketplaceTemplate.update({ where: { id }, data: { status, updatedById: u.id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: status === 'LIVE' ? 'marketplace.template_published' : status === 'OFF' ? 'marketplace.template_turned_off' : 'marketplace.template_unpublished', entityType: 'MarketplaceTemplate', entityId: id, detail: { name: t.name } });
    return this.get(id);
  }

  /** A copy to start a new one from, always a draft. */
  async copy(u: AuthUser, id: string) {
    const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ready-made audience not found.');
    let name = `${t.name} (copy)`;
    for (let i = 2; await this.prisma.marketplaceTemplate.findUnique({ where: { nameKey: name.toLowerCase() }, select: { id: true } }); i++) name = `${t.name} (copy ${i})`;
    const c = await this.prisma.marketplaceTemplate.create({ data: { name, nameKey: name.toLowerCase(), blurb: t.blurb, group: t.group, audience: t.audience, selections: t.selections as Prisma.InputJsonValue, visibility: t.visibility, planIds: t.planIds, organizationIds: t.organizationIds, status: 'DRAFT', createdById: u.id, updatedById: u.id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.template_created', entityType: 'MarketplaceTemplate', entityId: c.id, detail: { name, copiedFromId: id, status: 'DRAFT' } });
    return this.get(c.id);
  }

  /** Only a draft that no project used can be deleted; others are turned off instead. */
  async remove(u: AuthUser, id: string) {
    const t = await this.prisma.marketplaceTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ready-made audience not found.');
    if (t.status !== 'DRAFT' || (await this.prisma.marketplaceDraft.count({ where: { templateId: id } }))) throw new ConflictException({ code: 'TEMPLATE_IN_USE', message: 'Only a draft that no project used can be deleted. Turn it off instead.' });
    await this.prisma.marketplaceTemplate.delete({ where: { id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.template_deleted', entityType: 'MarketplaceTemplate', entityId: id, detail: { name: t.name } });
    return { deleted: true };
  }

  // ---------------------------------------------------------------- Marketplace users

  /** LIVE templates for this company: for everyone, for its plan, or named for it. */
  private async visible(organizationId: string) {
    const sub = await this.prisma.subscription.findUnique({ where: { organizationId }, select: { planId: true } });
    return this.prisma.marketplaceTemplate.findMany({
      where: { status: 'LIVE', OR: [{ visibility: 'all' }, ...(sub ? [{ visibility: 'plans', planIds: { has: sub.planId } }] : []), { visibility: 'orgs', organizationIds: { has: organizationId } }] },
      orderBy: { name: 'asc' },
    });
  }

  /** The cards: name, line, what is inside in short names. Never the original question, never a price. */
  async forUser(u: AuthUser) {
    const rows = await this.visible(u.organizationId);
    const items = [];
    const offered = new Map<string, Offered | null>();
    const mine = new Map<string, Offered | null>();
    for (const t of rows) {
      const aud = t.audience as MarketplaceAudience;
      if (!offered.has(aud)) offered.set(aud, await this.market.offered({} as AuthUser, aud, true));
      const attrs = await this.describe(aud, this.sels(t), offered.get(aud)!);
      const restricted = attrs.some((a) => a.restricted);
      if (restricted && !mine.has(aud)) mine.set(aud, await this.market.offered(u, aud));
      const locked = restricted && !attrs.filter((a) => a.restricted && a.offered).every((a) => mine.get(aud)?.keys.has(a.key));
      // Anything the catalogue dropped is simply not shown on the card; it is not part of the copy either.
      const shown = attrs.filter((a) => a.offered).map((a) => ({ name: a.name, restricted: a.restricted, answers: a.chosen.filter((c) => c.offered).map((c) => c.label), quota: a.quota })).filter((a) => a.answers.length);
      if (!shown.length) continue;
      items.push({ id: t.id, name: t.name, blurb: t.blurb, group: t.group, audience: t.audience, audienceName: MARKETPLACE_AUDIENCES[aud]?.name ?? aud, attributes: shown, restricted, locked });
    }
    return { items };
  }

  /**
   * "Use this audience": copies the template's audience, targeting and quotas into the project's draft (the
   * project keeps its own markets and price). Attributes or answers the catalogue dropped are left out and named.
   */
  async apply(u: AuthUser, projectId: string, templateId: string) {
    const t = (await this.visible(u.organizationId)).find((x) => x.id === templateId);
    if (!t) throw new NotFoundException('This ready-made audience is not available.');
    const aud = t.audience as MarketplaceAudience;
    const o = await this.market.offered(u, aud);
    const all = await this.market.offered({} as AuthUser, aud, true);
    if (!o || !all) throw new BadRequestException({ code: 'NO_CATALOGUE', message: `No attribute catalogue is set up for ${MARKETPLACE_AUDIENCES[aud].name} yet.` });
    const attrs = await this.describe(aud, this.sels(t), all);
    const left: string[] = [];
    const sels: DraftSelection[] = [];
    for (const s of this.sels(t)) {
      const a = attrs.find((x) => x.key === s.key)!;
      if (a.restricted && !o.keys.has(s.key)) throw new ForbiddenException({ code: 'SENSITIVE_NOT_ALLOWED', message: 'This ready-made audience uses sensitive answers. Ask your Admin for "Marketplace: sensitive attributes".' });
      if (!a.offered) { left.push(a.name); continue; }
      const keep = new Set(a.chosen.filter((c) => c.offered).map((c) => c.value));
      a.chosen.filter((c) => !c.offered).forEach((c) => left.push(`${a.name}: ${c.label}`));
      if (!keep.size) continue;
      const pick = (m?: Record<string, number>) => (m ? Object.fromEntries(Object.entries(m).filter(([k]) => keep.has(k))) : undefined);
      sels.push(cleanSelection({ ...s, chosen: s.chosen.filter((v) => keep.has(v)), targets: pick(s.targets), min: pick(s.min), max: pick(s.max) }));
    }
    const p = await this.prisma.project.findFirst({ where: { id: projectId, organizationId: u.organizationId }, select: { id: true, marketplaceDraft: { select: { excludedCountryIds: true, price: true } } } });
    if (!p) throw new NotFoundException('Project not found');
    const data = { audience: aud, selections: sels as unknown as Prisma.InputJsonValue, templateId: t.id, templateName: t.name, templateEdited: false, updatedById: u.id };
    await this.prisma.marketplaceDraft.upsert({
      where: { projectId },
      create: { organizationId: u.organizationId, projectId, excludedCountryIds: [], price: { mode: 'auto', cpi: {} }, ...data },
      update: data,
    });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'marketplace.template_used', entityType: 'Project', entityId: projectId, detail: { templateId: t.id, name: t.name, attributes: sels.length, leftOut: left } });
    return { ...(await this.market.get(u, projectId)), leftOut: left };
  }
}
