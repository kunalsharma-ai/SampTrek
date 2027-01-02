/**
 * The plans as the Master Samp Console manages them and as the websites show them (docs/PLANS_AND_PRICES.md). Everything
 * goes through SuperAdminService, the service behind Super Admin → Plans, so there is one set of plans and one set of rules.
 */
import { Controller, Get, Header, HttpException, HttpStatus, Injectable, Req } from '@nestjs/common';
import { Plan as PlanRow } from '@prisma/client';
import { createHash } from 'crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { fromMaster } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { Public } from '../auth/decorators';
import { Plan, PlanEdit, PlanPrice, PlansChange, PlansSaveResult, PlansStatus, publicPlans } from '../master/plans';
import { onto } from '../master/preview';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { EntitlementsService } from './entitlements';
import { FEATURES, MOBILE_FEATURE_KEYS } from './features';
import { effectiveLimits, LIMITS } from './limits';
import { planCreate, planUpdate } from './super-admin.controller';
import { slugify, SuperAdminService } from './super-admin.service';

/** The phone app is a feature of its own; each feature in it has the key of the web feature behind this prefix. */
const APP = 'phone-app';
const IN_APP = `${APP}:`;
/** Features that come with another one cannot be switched off alone, so they are not offered as a choice. */
const WEB = FEATURES.filter((f) => !f.impliedBy);
const PHONE = WEB.filter((f) => f.mobile);
const PHONE_GROUP = 'Phone app';

const features: PlansStatus['features'] = [
  ...WEB.map((f) => ({ key: f.key, label: f.label, text: f.summary, group: f.group as string, always: false })),
  { key: APP, label: 'Android and iOS app', text: 'Staff can sign in on their phone', group: PHONE_GROUP, always: false },
  ...PHONE.map((f) => ({ key: IN_APP + f.key, label: f.label, text: f.summary, group: PHONE_GROUP, always: false })),
];
const limits: PlansStatus['limits'] = LIMITS.map((l) => ({ key: l.key, label: l.label, unit: '', min: 0, max: l.key === 'users' || l.key === 'projects' ? 1_000_000 : 1_000_000_000, unlimited: true }));

type Fields = Record<string, string>;
/** A plan that cannot be saved, with a message for each input. */
class Refused extends Error { constructor(readonly fields: Fields, message = 'Check the marked fields.') { super(message); } }
class Newer extends Error {}

export const pricesOf = (p: Pick<PlanRow, 'priceMonthly' | 'priceYearly' | 'currency'>): PlanPrice[] => [
  ...(p.priceMonthly === null ? [] : [{ currency: p.currency, every: 'month' as const, amount: p.priceMonthly }]),
  ...(p.priceYearly === null ? [] : [{ currency: p.currency, every: 'year' as const, amount: p.priceYearly }]),
];

const planOf = (p: PlanRow & { organizations: number }): Plan => ({
  id: p.id, name: p.name, text: p.description ?? '', prices: pricesOf(p), priceText: p.priceLabel ?? '',
  features: [
    ...WEB.filter((f) => p.features.includes(f.key)).map((f) => f.key),
    ...(p.mobileEnabled ? [APP, ...PHONE.filter((f) => p.mobileFeatures.includes(f.key)).map((f) => IN_APP + f.key)] : []),
  ],
  limits: effectiveLimits(p).limits, points: p.points, public: p.public, active: p.active, highlighted: p.highlighted, subscribers: p.organizations, locked: null,
});

/** The part of the contract that an input of SampTrek's own plan form belongs to. */
const PART: Record<string, string> = { description: 'text', priceLabel: 'priceText', priceMonthly: 'prices', priceYearly: 'prices', currency: 'prices', mobileFeatures: 'features', mobileEnabled: 'features', maxUsers: 'limits.users', maxProjects: 'limits.projects' };

/** Checked with the same schema as Super Admin → Plans. */
function check<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  throw new Refused(Object.fromEntries(r.error.issues.map((i) => [PART[String(i.path[0])] ?? (i.path[0] === 'limits' ? i.path.slice(0, 2).join('.') : String(i.path[0] ?? 'name')), i.message.slice(0, 300)])));
}

/** What the Master Console sends, in the columns of SampTrek. Only what was sent is in the result. */
function toBody(e: PlanEdit, now?: PlanRow) {
  const fields: Fields = {};
  const body: Record<string, unknown> = {};
  if (e.name !== undefined) body.name = e.name;
  if (e.text !== undefined) body.description = e.text || null;
  if (e.priceText !== undefined) body.priceLabel = e.priceText || null;
  for (const k of ['points', 'public', 'active', 'highlighted'] as const) if (e[k] !== undefined) body[k] = e[k];
  if (e.prices) {
    const of = (every: PlanPrice['every']) => e.prices!.find((p) => p.every === every)?.amount ?? null;
    if (new Set(e.prices.map((p) => p.currency)).size > 1) fields.prices = 'A SampTrek plan has one currency. Use the same one for the month and the year';
    else if (e.prices.some((p) => p.every === 'quarter')) fields.prices = 'SampTrek sells plans by the month or by the year';
    Object.assign(body, { priceMonthly: of('month'), priceYearly: of('year') }, e.prices.length ? { currency: e.prices[0].currency } : {});
  }
  if (e.features) {
    for (const k of e.features) if (!features.some((f) => f.key === k)) fields[`features.${k}`.slice(0, 120)] = 'SampTrek has no such feature';
    const app = e.features.includes(APP);
    const phone = e.features.filter((k) => k.startsWith(IN_APP)).map((k) => k.slice(IN_APP.length));
    if (!app && phone.length) fields[`features.${APP}`] = 'Switch this on too, or leave out the features in the phone app';
    const implied = (list: string[] = []) => list.filter((k) => FEATURES.some((f) => f.key === k && f.impliedBy));
    body.features = [...e.features.filter((k) => k !== APP && !k.startsWith(IN_APP)), ...implied(now?.features)];
    body.mobileEnabled = app;
    // Without the app its features are kept as they were, for when it is switched on again.
    if (app) body.mobileFeatures = [...phone, ...implied(now?.mobileFeatures)];
  }
  if (e.limits) {
    for (const [k, v] of Object.entries(e.limits)) {
      if (!LIMITS.some((l) => l.key === k)) fields[`limits.${k}`] = 'SampTrek has no such limit';
      else if (v !== null && (!Number.isInteger(v) || v < 0)) fields[`limits.${k}`] = 'Enter a whole number, 0 or more';
    }
    const { users, projects, ...rest } = e.limits;
    if (users !== undefined) body.maxUsers = users;
    if (projects !== undefined) body.maxProjects = projects;
    if (Object.keys(rest).length) body.limits = { ...(now?.limits as object | null), ...rest };
  }
  if (Object.keys(fields).length) throw new Refused(fields);
  return body;
}

@Injectable()
export class PlanCatalogue {
  constructor(private readonly prisma: PrismaService, private readonly admin: SuperAdminService, private readonly entitlements: EntitlementsService) {}

  async status(admin = this.admin): Promise<PlansStatus> {
    const plans = (await admin.plans()).map(planOf);
    return {
      version: createHash('sha256').update(JSON.stringify(plans.map(({ subscribers: _, ...p }) => p))).digest('base64url').slice(0, 22),
      parts: ['name', 'text', 'prices', 'priceText', 'features', 'limits', 'points', 'public', 'active', 'highlighted', 'order'],
      canAdd: true, subscriptions: { on: true, canSwitch: false },
      // An invoice takes the price of the plan on the day it is made, and the plan is read at every request.
      priceAppliesTo: 'all', contentsApplyTo: 'all',
      pricing: { per: '', currencies: [], periods: ['month', 'year'], single: false, yearlyByMonth: false },
      features, limits, plans,
    };
  }

  /** What a visitor may see. */
  async public() { return publicPlans(await this.status()); }

  async save(u: AuthUser, name: string, baseVersion: string, change: PlansChange): Promise<PlansSaveResult> {
    await this.admin.plans(); // the first plans are made outside the transaction
    for (let attempt = 1; ; attempt++) {
      try {
        await fromMaster.run({ name, recorded: false }, () => this.prisma.$transaction(async (tx) => {
          // Every save writes this one record, so two at the same moment cannot both start from the same version.
          const expiresAt = new Date(Date.now() + 90 * 86_400_000);
          await tx.masterCommand.upsert({ where: { id: 'plans-turn' }, create: { id: 'plans-turn', type: 'plans.turn', expiresAt }, update: { expiresAt } });
          const admin = onto(this.admin, tx, this.prisma);
          if ((await this.status(admin)).version !== baseVersion) throw new Newer();
          await this.apply(u, admin, change);
        }, { maxWait: 10_000, timeout: 30_000 }));
        this.entitlements.resetTraffic();
        return { outcome: 'applied', status: await this.status() };
      } catch (e) {
        if (e instanceof Newer) return { outcome: 'conflict', message: 'Someone changed the plans in the meantime.', status: await this.status() };
        if (e instanceof Refused) return { outcome: 'refused', message: e.message, fields: e.fields, status: await this.status() };
        if (e instanceof HttpException && e.getStatus() < 500) return { outcome: 'refused', message: e.message, status: await this.status() };
        if (['P2034', 'P2002'].includes((e as { code?: string }).code ?? '') && attempt < 4) continue;
        throw e;
      }
    }
  }

  private async apply(u: AuthUser, admin: SuperAdminService, change: PlansChange) {
    const plans = await admin.plans();
    if (change.kind === 'subscriptions') throw new Refused({}, 'SampTrek always works with plans. To hide them on the websites, switch off "public" for each plan.');
    if (change.kind === 'order') {
      if (change.ids.length !== plans.length || plans.some((p) => !change.ids.includes(p.id))) throw new Refused({}, 'The order must name every plan once.');
      return admin.orderPlans(u, change.ids);
    }
    if (change.kind === 'change') {
      const now = plans.find((p) => p.id === change.id);
      if (!now) throw new Refused({}, 'This plan is not there any more.');
      return admin.updatePlan(u, now.id, check(planUpdate, toBody(change.plan, now)));
    }
    const base = slugify(change.plan.name).slice(0, 36).replace(/-+$/, '');
    const stem = base.length < 2 || base === 'org' ? 'plan' : base;
    let code = stem;
    for (let n = 2; plans.some((p) => p.code === code); n++) code = `${stem}-${n}`;
    const { active, ...body } = toBody(change.plan);
    const made = await admin.createPlan(u, check(planCreate, { code, features: [], mobileFeatures: [], mobileEnabled: false, public: false, sortOrder: Math.min(1000, Math.max(0, ...plans.map((p) => p.sortOrder)) + 1), ...body }));
    if (active === false) await admin.updatePlan(u, made.id, { active });
  }
}

const limiter = new RateLimiter(120, 60_000);

/** Public: the plans and prices for SampTrek's own website and sign-up, from the same status as the Master Console sees. */
@Public()
@Controller('public/plans')
export class PublicPlansController {
  constructor(private readonly catalogue: PlanCatalogue) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=30')
  get(@Req() req: Request) {
    if (!limiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many requests; try again in a minute', HttpStatus.TOO_MANY_REQUESTS);
    return this.catalogue.public();
  }
}
