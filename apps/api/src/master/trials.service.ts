/**
 * Free trials started from a website through the Master Samp Console (docs/MASTER_CONSOLE.md). What such a trial includes
 * is kept apart from the trial of SampTrek's own registration form, which stays as it is.
 */
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { Plan, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { IdentityService } from '../company-sign-in/identity';
import { ConsoleAuthService } from '../console/console-auth';
import { PrismaService } from '../prisma/prisma.service';
import { ClientInvitations } from '../super-admin/client-invitations';
import { orgFeatures } from '../super-admin/entitlements';
import { FEATURES } from '../super-admin/features';
import { effectiveLimits, LimitKey, LIMITS } from '../super-admin/limits';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { DAY } from './rows';
import type { TrialSaveResult, TrialSettings, TrialStart, TrialStartResult, TrialStatus } from './trial';

/** `features` and `limits` hold only what differs from the plan. */
interface Offer { days: number; planCode: string | null; features: Record<string, boolean>; limits: Partial<Record<LimitKey, number | null>> }
const KEEP_DAYS = 90;
const code = (e: unknown) => (e as { code?: string }).code;
class EmailTaken extends Error {}

@Injectable()
export class MasterTrials {
  constructor(private readonly prisma: PrismaService, private readonly admin: SuperAdminService, private readonly console: ConsoleAuthService, private readonly invitations: ClientInvitations, private readonly audit: AuditService, private readonly identity: IdentityService) {}

  private async offer(): Promise<{ offer: Offer; plans: Plan[]; plan: Plan | null }> {
    const s = (await this.admin.settings()) as Awaited<ReturnType<SuperAdminService['settings']>> & { websiteTrial?: Offer };
    const plans = await this.admin.plans() as Plan[];
    const offer = s.websiteTrial ?? { days: s.trialDays || 14, planCode: s.defaultPlanCode, features: {}, limits: {} };
    return { offer, plans, plan: plans.find((p) => p.code === offer.planCode) ?? null };
  }

  private included(plan: Plan, changes: Record<string, boolean>) {
    const on = orgFeatures({
      platformOwner: false, status: 'ACTIVE', subscription: { status: 'TRIAL', endsAt: null, trialEndsAt: null, mobileEnabled: true, maxUsers: null, maxProjects: null, limits: null, plan },
      featureOverrides: Object.entries(changes).map(([feature, enabled]) => ({ feature, channel: 'web', enabled })),
    } as never);
    return on.web;
  }

  async status(): Promise<TrialStatus> {
    const { offer, plans, plan } = await this.offer();
    const features = plan ? this.included(plan, offer.features) : new Set<string>();
    const planLimits = plan && effectiveLimits(plan).limits;
    const invitation = await this.invitations.plan();
    const body: Omit<TrialStatus, 'version'> = {
      blocked: invitation.status === 'SKIPPED' ? `${invitation.detail} Nobody could choose a password.` : !plan ? 'Choose the plan of a free trial first.' : !plan.active ? `The plan ${plan.name} is switched off.` : null,
      appliesTo: 'new', days: offer.days, plan: plan?.code ?? null, plans: plans.filter((p) => p.active || p.id === plan?.id).map((p) => {
        const on = this.included(p, {});
        return { value: p.code, label: p.name, features: Object.fromEntries(FEATURES.map((f) => [f.key, on.has(f.key)])), limits: effectiveLimits(p).limits };
      }),
      features: plan ? FEATURES.map((f) => ({ key: f.key, label: f.label, group: f.group, included: features.has(f.key), fixed: false })) : [],
      limits: planLimits ? LIMITS.map((l) => ({ key: l.key, label: l.label, value: l.key in offer.limits ? offer.limits[l.key] ?? null : planLimits[l.key], min: 0, max: 1_000_000, fixed: false })) : [],
    };
    return { version: createHash('sha256').update(JSON.stringify(body)).digest('base64url').slice(0, 22), ...body };
  }

  async save(u: AuthUser, baseVersion: string, next: TrialSettings): Promise<TrialSaveResult> {
    const before = await this.status();
    if (before.version !== baseVersion) return { outcome: 'conflict', message: 'Someone changed the free trial in the meantime.', status: before };
    const { offer, plans } = await this.offer();
    const plan = plans.find((p) => p.code === next.plan && (p.active || p.code === offer.planCode));
    const fields: Record<string, string> = {};
    if (!plan) fields.plan = 'Choose a plan';
    if (next.days === null) fields.days = 'A SampTrek trial has an end. Enter the number of days';
    for (const k of Object.keys(next.features)) if (!FEATURES.some((f) => f.key === k)) fields[k] = 'SampTrek has no such feature';
    const planLimits = plan && effectiveLimits(plan).limits;
    for (const [k, v] of Object.entries(next.limits)) {
      if (!LIMITS.some((l) => l.key === k)) fields[k] = 'SampTrek has no such limit';
      else if (v !== null && (!Number.isInteger(v) || v < 0 || v > 1_000_000)) fields[k] = 'Enter a whole number from 0 to 1,000,000';
      // Staff and projects of one client can only be set to a number (Subscription.maxUsers: empty means the plan's).
      else if (v === null && (k === 'users' || k === 'projects') && planLimits?.[k] != null) fields[k] = 'This plan has a limit, so enter a number';
    }
    if (!plan || !planLimits || next.days === null || Object.keys(fields).length) return { outcome: 'refused', message: 'Check the marked fields.', fields, status: before };
    const byPlan = this.included(plan, {});
    const features = Object.fromEntries(Object.entries({ ...offer.features, ...next.features }).filter(([k, on]) => byPlan.has(k) !== on));
    // A limit kept from another plan that cannot mean "no limit" on this one follows the plan.
    const limits = Object.fromEntries(Object.entries({ ...offer.limits, ...next.limits }).filter(([k, v]) => planLimits[k as LimitKey] !== v && !(v === null && (k === 'users' || k === 'projects'))));
    const websiteTrial: Offer = { days: next.days, planCode: plan.code, features, limits };
    const owner = await this.console.ownerOrg();
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: owner }, select: { platformSettings: true } });
    await this.prisma.organization.update({ where: { id: owner }, data: { platformSettings: { ...(org.platformSettings as object | null), websiteTrial } as unknown as Prisma.InputJsonValue } });
    await this.audit.record({ organizationId: owner, actorId: u.id, action: 'superadmin.website_trial', entityType: 'Platform', entityId: 'websiteTrial', detail: { ...websiteTrial, previous: offer, bySuperAdmin: u.name } });
    return { outcome: 'applied', status: await this.status() };
  }

  private async earlier(id: string): Promise<TrialStartResult | null> {
    return ((await this.prisma.masterCommand.findUnique({ where: { id } }))?.result as unknown as TrialStartResult | undefined) ?? null;
  }
  private taken(db: Prisma.TransactionClient, email: string, not?: string) {
    return db.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' }, ...(not ? { id: { not } } : {}) }, select: { id: true } });
  }

  async start(u: AuthUser, b: TrialStart): Promise<TrialStartResult> {
    const id = `trial:${b.id}`;
    const saved = await this.earlier(id);
    if (saved) return saved;
    const exists: TrialStartResult = { outcome: 'exists', message: 'Someone with this email already has a SampTrek account.' };
    if (await this.taken(this.prisma, b.email)) return exists;
    const status = await this.status();
    if (status.blocked) return { outcome: 'refused', message: status.blocked };
    const person = await this.identity.person(b.identity);
    if (person && 'refused' in person) return { outcome: 'refused', message: person.refused };
    const { offer, plan } = await this.offer();
    const { users, projects, ...limits } = offer.limits;
    let answer: TrialStartResult | null = null;
    for (let attempt = 1; ; attempt++) {
      try {
        await this.admin.createOrganization({ ...u, organizationId: await this.console.ownerOrg() }, {
          name: b.company, adminName: b.name, adminEmail: b.email, planCode: plan!.code, trialDays: offer.days,
          registration: { contactName: b.name, phone: b.phone, website: typeof b.answers.website === 'string' ? b.answers.website : null, country: b.country, source: b.source, at: new Date().toISOString() },
          extras: {
            maxUsers: users ?? null, maxProjects: projects ?? null, limits, source: b.source,
            features: Object.entries(offer.features).flatMap(([feature, enabled]) => [{ feature, channel: 'web' as const, enabled }, ...(FEATURES.find((f) => f.key === feature)?.mobile ? [{ feature, channel: 'mobile' as const, enabled }] : [])]),
          },
          together: async (tx, made) => {
            // Everyone who starts a trial writes this one record, so two starts with one email cannot both look first.
            const expiresAt = new Date(Date.now() + KEEP_DAYS * DAY);
            await tx.masterCommand.upsert({ where: { id: 'trial-turn' }, create: { id: 'trial-turn', type: 'trial.turn', expiresAt }, update: { expiresAt } });
            if (await this.taken(tx, b.email, made.adminId)) throw new EmailTaken();
            if (person) await this.identity.linkNew(tx, person, { id: made.adminId, organizationId: made.id, email: b.email });
            answer = { outcome: 'started', client: { id: made.id, name: made.name }, endsAt: made.trialEndsAt!.toISOString() };
            await tx.masterCommand.create({ data: { id, type: 'trial.start', result: answer as unknown as Prisma.InputJsonValue, expiresAt } });
          },
        });
        return answer!;
      } catch (e) {
        if (e instanceof EmailTaken) return (await this.earlier(id)) ?? exists;
        if (code(e) === 'P2002') {
          const first = await this.earlier(id);
          if (first) return first;
          if (attempt < 4) continue; // two companies of one name took the same short name at the same moment
        }
        if (answer && (await this.earlier(id))) return answer; // the trial exists; only something after it failed
        if (e instanceof HttpException && (e instanceof BadRequestException || e instanceof ConflictException)) return { outcome: 'refused', message: e.message };
        throw e;
      }
    }
  }
}
