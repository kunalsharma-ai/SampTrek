/**
 * Reads for the Master Samp Console (docs/MASTER_CONSOLE.md). The organisation that runs SampTrek is not a client, so it
 * and its people are left out of the client lists and counts. Nothing here writes.
 */
import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { ConsoleService } from '../console/console.service';
import { OPEN_TICKETS, ticketRef } from '../console/support.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { CALLBACK_BACKLOG } from '../status/status.service';
import { subscriptionLive } from '../super-admin/entitlements';
import { FEATURES } from '../super-admin/features';
import { SuperAdminService } from '../super-admin/super-admin.service';
import type { ListKey } from './manifest';

type Field = string | number | boolean | Date | null | undefined;
interface Query { q?: string; after?: string; limit: number }
const DAY = 86_400_000;
const words = (s: string) => { const t = s.replace(/[_.]/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const has = (q: string) => ({ contains: q, mode: 'insensitive' as const });

/** One record. The version changes whenever a field shown here changes. */
function row(id: string, label: string, input: Record<string, Field>) {
  const fields = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : typeof v === 'string' ? v.slice(0, 4000) : v ?? null]));
  return { id, version: createHash('sha256').update(JSON.stringify(fields)).digest('base64url').slice(0, 22), label: label.slice(0, 300), fields };
}
type Row = ReturnType<typeof row>;
interface Page { items: Row[]; next: string | null; total?: number }

@Injectable()
export class MasterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly admin: SuperAdminService,
    private readonly team: ConsoleService,
  ) {}

  private async clients(): Promise<Prisma.OrganizationWhereInput> {
    return { id: { not: (await this.integrations.ownerId()) ?? undefined }, status: { not: 'PENDING' } };
  }

  async health() {
    try { await this.prisma.ping(); } catch { return { status: 'down', checks: [{ name: 'Database', ok: false, detail: 'No answer' }] }; }
    // The same limits as the public status page (status/status.service.ts).
    const late = await this.prisma.callbackDelivery.count({ where: { state: 'PENDING', nextAttemptAt: { lt: new Date(Date.now() - 15 * 60_000) } } });
    const checks = [{ name: 'Database', ok: true }, { name: 'Callbacks to vendors', ok: late < CALLBACK_BACKLOG, detail: late ? `${late} waiting for more than 15 minutes` : undefined }];
    return { status: checks.every((c) => c.ok) ? 'ok' : 'degraded', checks };
  }

  async stats() {
    const where = await this.clients();
    const soon = new Date(Date.now() + 14 * DAY);
    const [orgs, pending, users, ticketsOpen, ticketsResolved, enquiriesNew] = await Promise.all([
      this.prisma.organization.findMany({ where, select: { status: true, subscription: { select: { status: true, endsAt: true, trialEndsAt: true } } } }),
      this.prisma.organization.count({ where: { status: 'PENDING' } }),
      this.prisma.user.count({ where: { organization: where } }),
      this.prisma.supportTicket.count({ where: { status: { in: OPEN_TICKETS } } }),
      this.prisma.supportTicket.count({ where: { status: { notIn: OPEN_TICKETS } } }),
      this.prisma.websiteEnquiry.count({ where: { status: 'NEW' } }),
    ]);
    // Without a subscription an organisation has every feature, so it counts as an active client.
    const live = orgs.filter((o) => !o.subscription || subscriptionLive(o.subscription));
    const subs = orgs.flatMap((o) => (o.subscription ? [o.subscription] : []));
    const ends = (s: (typeof subs)[number]) => (s.status === 'TRIAL' ? s.trialEndsAt : s.endsAt);
    const suspended = orgs.filter((o) => o.status === 'SUSPENDED').length;
    const active = live.filter((o) => o.status === 'ACTIVE').length;
    return {
      clientsTotal: orgs.length, clientsActive: active, clientsSuspended: suspended, clientsInactive: orgs.length - active - suspended, clientsPendingApproval: pending,
      clientsTrial: live.filter((o) => o.status === 'ACTIVE' && o.subscription?.status === 'TRIAL').length,
      usersTotal: users,
      subscriptionsActive: subs.filter((s) => s.status !== 'TRIAL' && subscriptionLive(s)).length,
      subscriptionsExpiringSoon: subs.filter((s) => { const e = ends(s); return subscriptionLive(s) && !!e && e <= soon; }).length,
      subscriptionsExpired: subs.filter((s) => s.status !== 'CANCELLED' && !subscriptionLive(s)).length,
      ticketsOpen, ticketsResolved, enquiriesNew,
    };
  }

  list(resource: ListKey, q: Query): Promise<Page> {
    const from = resource === 'audit' ? 0 : this.offset(q);
    const lists: Record<ListKey, () => Promise<Page>> = {
      organisations: () => this.organisations(q, from), registrations: () => this.registrations(q, from), users: () => this.users(q, from), admins: () => this.admins(q, from), plans: () => this.plans(q, from),
      features: () => this.features(q, from), tickets: () => this.tickets(q, from), enquiries: () => this.enquiries(q, from), audit: () => this.audit(q),
    };
    return lists[resource]();
  }

  private offset(q: Query) {
    if (q.after && !/^\d{1,7}$/.test(q.after)) throw new BadRequestException('Unknown page');
    return Number(q.after ?? 0);
  }
  private page(items: Row[], from: number, limit: number, total: number): Page {
    return { items, next: from + limit < total ? String(from + limit) : null, total };
  }
  /** For short lists: search and paging happen here. */
  private whole(rows: Row[], q: Query, from: number): Page {
    const needle = q.q?.toLowerCase();
    const found = needle ? rows.filter((r) => Object.values(r.fields).join('\n').toLowerCase().includes(needle)) : rows;
    return this.page(found.slice(from, from + q.limit), from, q.limit, found.length);
  }

  private async organisations(q: Query, from: number) {
    const where: Prisma.OrganizationWhereInput = { AND: [await this.clients(), q.q ? { OR: [{ name: has(q.q) }, { slug: has(q.q) }] } : {}] };
    const [total, ids] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: from, take: q.limit, select: { id: true } }),
    ]);
    const byId = new Map((await this.admin.summary(ids.map((o) => o.id))).map((o) => [o.id, o]));
    return this.page(ids.flatMap(({ id }) => {
      const o = byId.get(id);
      const s = o?.subscription;
      return o ? [row(id, o.name, {
        name: o.name, plan: s?.plan.name ?? 'No plan (every feature)', status: words(o.status), subscription: s ? (s.live || s.status === 'CANCELLED' ? words(s.status) : 'Expired') : null, endsAt: s ? (s.status === 'TRIAL' ? s.trialEndsAt : s.endsAt) : null,
        users: o.users, projects: o.projects, lastActiveAt: o.lastActiveAt, createdAt: o.createdAt,
      })] : [];
    }), from, q.limit, total);
  }

  private async registrations(q: Query, from: number) {
    const where: Prisma.OrganizationWhereInput = { status: 'PENDING', ...(q.q ? { OR: [{ name: has(q.q) }, { users: { some: { email: has(q.q) } } }] } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: from, take: q.limit, select: { id: true, name: true, createdAt: true, registration: true, users: { take: 1, orderBy: { createdAt: 'asc' }, select: { name: true, email: true } } } }),
    ]);
    return this.page(rows.map((o) => {
      const r = (o.registration ?? {}) as { contactName?: string; phone?: string; website?: string; message?: string; requestedPlan?: string };
      return row(o.id, o.name, { name: o.name, contact: r.contactName ?? o.users[0]?.name, email: o.users[0]?.email, phone: r.phone, website: r.website, plan: r.requestedPlan, message: r.message, createdAt: o.createdAt });
    }), from, q.limit, total);
  }

  private async users(q: Query, from: number) {
    const where: Prisma.UserWhereInput = { organization: await this.clients(), ...(q.q ? { OR: [{ name: has(q.q) }, { email: has(q.q) }, { organization: { name: has(q.q) } }] } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: from, take: q.limit, select: { id: true, name: true, email: true, role: true, active: true, passwordSetAt: true, lastLoginAt: true, mfaEnabledAt: true, createdAt: true, organization: { select: { name: true } } } }),
    ]);
    return this.page(rows.map((u) => row(u.id, u.name, {
      name: u.name, email: u.email, organisation: u.organization.name, role: words(u.role), status: !u.active ? 'Inactive' : u.passwordSetAt || u.lastLoginAt ? 'Active' : 'Invited', twoStep: !!u.mfaEnabledAt, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
    })), from, q.limit, total);
  }

  /** The Super Admins of SampTrek and the people with an account of the Console Admin; someone with both is listed once. */
  private async admins(q: Query, from: number) {
    const [supers, console] = await Promise.all([
      this.prisma.user.findMany({ where: { superAdmin: true, organizationId: (await this.integrations.ownerId()) ?? '' }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, active: true, mfaEnabledAt: true, lastLoginAt: true } }),
      this.prisma.consoleAdmin.findMany({ where: { userId: null }, orderBy: { name: 'asc' } }),
    ]);
    return this.whole([
      ...supers.map((a) => row(a.id, a.name, { name: a.name, email: a.email, role: 'Super Admin', signsInWith: 'SampTrek account', status: a.active ? 'Active' : 'Inactive', twoStep: !!a.mfaEnabledAt, lastLoginAt: a.lastLoginAt })),
      ...console.map((a) => row(a.id, a.name, { name: a.name, email: a.email, role: `Console ${a.role.toLowerCase()}`, signsInWith: 'Console account', status: !a.active ? 'Inactive' : a.passwordHash ? 'Active' : 'Invited', twoStep: !!a.mfaEnabledAt, lastLoginAt: a.lastLoginAt })),
    ], q, from);
  }

  private async plans(q: Query, from: number) {
    const rows = await this.prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { subscriptions: true } } } });
    const price = (n: number | null, c: string) => (n === null ? null : `${c} ${n}`);
    return this.whole(rows.map((p) => row(p.id, p.name, {
      name: p.name, status: p.active ? 'Active' : 'Off', monthly: price(p.priceMonthly, p.currency) ?? p.priceLabel, yearly: price(p.priceYearly, p.currency), maxUsers: p.maxUsers, maxProjects: p.maxProjects, features: p.features.length, organisations: p._count.subscriptions,
    })), q, from);
  }

  private async features(q: Query, from: number) {
    const plans = await this.prisma.plan.findMany({ where: { active: true }, select: { features: true } });
    return this.whole(FEATURES.map((f) => row(f.key, f.label, { name: f.label, group: f.group, about: f.summary, mobile: !!f.mobile, plans: plans.filter((p) => p.features.includes(f.key)).length })), q, from);
  }

  private async tickets(q: Query, from: number) {
    const r = await this.team.support.tickets({ q: q.q, skip: from, take: q.limit });
    return this.page(r.items.map((t) => row(t.id, `${ticketRef(t.number)} ${t.subject}`, {
      ticket: t.ref, subject: t.subject, client: t.organization.name, raisedBy: t.createdByName, category: t.category, priority: words(t.priority), status: words(t.status), assignee: t.assignee, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
    })), from, q.limit, r.total);
  }

  private async enquiries(q: Query, from: number) {
    const r = await this.team.support.enquiries({ q: q.q, skip: from, take: q.limit });
    return this.page(r.items.map((e) => row(e.id, `${e.name}, ${e.company}`, {
      name: e.name, company: e.company, email: e.email, phone: e.phone, country: e.country, topic: e.topic, message: e.message, status: words(e.status), assignee: e.assignee, createdAt: e.createdAt,
    })), from, q.limit, r.total);
  }

  private async audit(q: Query): Promise<Page> {
    const r = await this.team.auditLog({ q: q.q, after: q.after, take: q.limit });
    return { items: r.items.map((e) => row(e.id, words(e.action), { at: e.at, who: e.who, what: words(e.action.replace(/^(superadmin|console)\./, '')), organisation: e.organization?.name, from: e.from })), next: r.next };
  }
}
