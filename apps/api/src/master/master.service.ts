/**
 * Reads for the Master Samp Console (docs/MASTER_CONSOLE.md). The organisation that runs SampTrek is not a client, so it
 * and its people are left out of the client lists and counts. Nothing here writes: changes are in commands.ts.
 */
import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ConsoleService } from '../console/console.service';
import { permissionsOf } from '../console/permissions';
import { OPEN_TICKETS, ticketRef } from '../console/support.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { CALLBACK_BACKLOG } from '../status/status.service';
import { subscriptionLive } from '../super-admin/entitlements';
import { FEATURES } from '../super-admin/features';
import { LIMITS } from '../super-admin/limits';
import { SuperAdminService } from '../super-admin/super-admin.service';
import type { ListKey } from './manifest';
import { day, DAY, facts, has, offset, Page, paged, Query, Row, row, Section, table, whole, words } from './rows';
import { MasterSections } from './sections';
import { switches } from '../switches/switches';

@Injectable()
export class MasterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly admin: SuperAdminService,
    private readonly team: ConsoleService,
    private readonly sections: MasterSections,
  ) {}

  private async clients(): Promise<Prisma.OrganizationWhereInput> {
    return { id: { not: (await this.integrations.ownerId()) ?? undefined }, status: { not: 'PENDING' } };
  }

  async health() {
    try { await this.prisma.ping(); } catch { return { status: 'down', checks: [{ name: 'Database', ok: false, detail: 'No answer' }] }; }
    // The same limits as the public status page (status/status.service.ts).
    const late = await this.prisma.callbackDelivery.count({ where: { state: 'PENDING', nextAttemptAt: { lt: new Date(Date.now() - 15 * 60_000) } } });
    // Closed on purpose: callbacks wait until it opens again, so nothing is wrong.
    const waits = switches.closed;
    const checks = [{ name: 'Database', ok: true }, { name: 'Callbacks to vendors', ok: waits || late < CALLBACK_BACKLOG, detail: late ? `${late} waiting for more than 15 minutes` : undefined }];
    return { status: checks.every((c) => c.ok) ? 'ok' : 'degraded', checks };
  }

  async stats() {
    const where = await this.clients();
    const soon = new Date(Date.now() + 14 * DAY);
    const [orgs, pending, users, usersActive, ticketsOpen, ticketsResolved, enquiriesNew] = await Promise.all([
      this.prisma.organization.findMany({ where, select: { status: true, subscription: { select: { status: true, endsAt: true, trialEndsAt: true } } } }),
      this.prisma.organization.count({ where: { status: 'PENDING' } }),
      this.prisma.user.count({ where: { organization: where } }),
      this.prisma.user.count({ where: { organization: where, active: true, lastSeenAt: { gte: new Date(Date.now() - 30 * DAY) } } }),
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
      usersActive,
      subscriptionsActive: subs.filter((s) => s.status !== 'TRIAL' && subscriptionLive(s)).length,
      subscriptionsExpiringSoon: subs.filter((s) => { const e = ends(s); return subscriptionLive(s) && !!e && e <= soon; }).length,
      subscriptionsExpired: subs.filter((s) => s.status !== 'CANCELLED' && !subscriptionLive(s)).length,
      ticketsOpen, ticketsResolved, enquiriesNew,
    };
  }

  list(resource: ListKey, q: Query): Promise<Page> {
    switch (resource) {
      case 'organisations': return this.organisations(q);
      case 'client-features': return this.clientFeatures(q);
      case 'registrations': return this.registrations(q);
      case 'users': return this.users(q);
      case 'admins': return this.admins(q);
      case 'plans': return this.plans(q);
      case 'features': return this.features(q);
      case 'tickets': return this.tickets(q);
      case 'enquiries': return this.enquiries(q);
      case 'audit': return this.audit(q);
      default: return this.sections.list(resource, q);
    }
  }

  /** One record of a list, by the same rules as the list. A record inside another one has the id "<parent>:<own>". */
  async one(resource: ListKey, id: string): Promise<Row | null> {
    const parent = resource === 'client-features' ? id.split(':')[0] : undefined;
    return (await this.list(resource, { id, parent, limit: 1 })).items[0] ?? null;
  }

  async detail(resource: ListKey, id: string): Promise<{ row: Row; sections: Section[] }> {
    const found = await this.one(resource, id);
    if (!found) throw new NotFoundException();
    const more: Partial<Record<ListKey, () => Promise<Section[]>>> = {
      organisations: () => this.clientPage(id), plans: () => this.planPage(id),
      tickets: () => this.ticketPage(id), enquiries: () => this.enquiryPage(id),
    };
    return { row: found, sections: await (more[resource]?.() ?? this.sections.detail(resource, id)) };
  }

  private async organisations(q: Query): Promise<Page> {
    const from = offset(q);
    const where: Prisma.OrganizationWhereInput = { AND: [await this.clients(), q.id ? { id: q.id } : {}, q.q ? { OR: [{ name: has(q.q) }, { slug: has(q.q) }] } : {}] };
    const [total, found] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: from, take: q.limit, select: { id: true, subscription: true } }),
    ]);
    // The contact person: the first administrator.
    const admins = await this.prisma.user.findMany({ where: { organizationId: { in: found.map((o) => o.id) }, role: 'ADMIN' }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }], select: { organizationId: true, email: true } });
    const byId = new Map((await this.admin.summary(found.map((o) => o.id))).map((o) => [o.id, o]));
    return paged(found.flatMap(({ id, subscription: full }) => {
      const o = byId.get(id);
      const s = o?.subscription;
      if (!o) return [];
      const own = (full?.limits ?? {}) as Record<string, number | string | null>;
      return [row(id, o.name, {
        name: o.name, email: admins.find((a) => a.organizationId === id)?.email, plan: s?.plan.name ?? 'No plan (every feature)', status: words(o.status), subscription: s ? (s.live || s.status === 'CANCELLED' ? words(s.status) : 'Expired') : null, endsAt: s ? (s.status === 'TRIAL' ? s.trialEndsAt : s.endsAt) : null,
        users: o.users, projects: o.projects, lastActiveAt: o.lastActiveAt, createdAt: o.createdAt,
        // What the forms start with.
        planId: full?.planId, subscriptionStatus: full?.status, termEnds: day(full?.endsAt), trialEnds: day(full?.trialEndsAt), phoneApp: full?.mobileEnabled ?? true, notes: full?.notes,
        limit_users: full?.maxUsers, limit_projects: full?.maxProjects, ...Object.fromEntries(LIMITS.filter((l) => l.key !== 'users' && l.key !== 'projects').map((l) => [`limit_${l.key}`, own[l.key] ?? null])), trafficAction: own.trafficAction ?? null,
      }, { client: { id, name: o.name }, commands: ['client.rename', o.status === 'SUSPENDED' ? 'client.activate' : 'client.suspend', 'client.plan', ...(full ? ['client.extend', 'client.limits', full.status !== 'CANCELLED' && 'client.end', 'client.no-plan'] : [])] })];
    }), from, q.limit, total);
  }

  private async clientPage(id: string): Promise<Section[]> {
    const [o, people, traffic, invoices, integrations] = await Promise.all([
      this.admin.organization(id), this.admin.users(id), this.admin.traffic(id, 30),
      this.prisma.billingInvoice.findMany({ where: { organizationId: id }, orderBy: { createdAt: 'desc' }, take: 20, include: { plan: { select: { name: true } } } }),
      this.sections.list('integrations', { parent: id, limit: 100 }),
    ]);
    return [
      facts('Last 30 days', { Clicks: [traffic.totals.clicks, 'number'], Completes: [traffic.totals.completes, 'number'], 'Live projects': [traffic.liveProjects, 'number'] }),
      table('Usage and limits', { what: ['What'], used: ['Used', 'number'], limit: ['Limit'] }, o.usage.limits.map((l) => ({ what: l.label, used: l.used, limit: l.limit === null ? 'No limit' : String(l.limit) }))),
      table('People', { name: ['Name'], email: ['Email'], role: ['Role'], status: ['Status', 'status'], lastLoginAt: ['Last sign-in', 'date'] }, people.map((p) => ({ name: p.name, email: p.email, role: words(p.role), status: !p.active ? 'Inactive' : p.invited ? 'Invited' : 'Active', lastLoginAt: p.lastLoginAt }))),
      table('Invoices', { number: ['Number'], plan: ['Plan'], total: ['Total'], status: ['Status', 'status'], createdAt: ['Created', 'date'] }, invoices.map((i) => ({ number: i.number, plan: i.plan.name, total: `${i.currency} ${i.total}`, status: words(i.status), createdAt: i.createdAt }))),
      table('Integrations they set up', { integration: ['Integration'], status: ['Last test', 'status'] }, integrations.items.map((i) => ({ integration: i.fields.integration, status: i.fields.status }))),
    ];
  }

  private async clientFeatures(q: Query): Promise<Page> {
    const org = q.parent && (await this.prisma.organization.findFirst({ where: { AND: [await this.clients(), { id: q.parent }] }, select: { id: true, name: true } }));
    if (!org) return paged([], 0, q.limit, 0);
    const o = await this.admin.organization(org.id);
    const own = (v: boolean | null) => (v === null ? 'plan' : v ? 'on' : 'off');
    const label = { plan: 'As the plan', on: 'Always on', off: 'Always off' };
    return whole(o.features.map((f) => row(`${org.id}:${f.key}`, `${f.label} of ${org.name}`, {
      name: f.label, group: f.group, inPlan: f.web.plan, web: f.web.effective, webRule: label[own(f.web.override)], phone: f.app?.effective ?? null, phoneRule: f.app ? label[own(f.app.override)] : 'Not in the phone app',
      webState: own(f.web.override), phoneState: f.app ? own(f.app.override) : null,
    }, { client: org })), q);
  }

  private async registrations(q: Query): Promise<Page> {
    const from = offset(q);
    const where: Prisma.OrganizationWhereInput = { status: 'PENDING', ...(q.id ? { id: q.id } : {}), ...(q.q ? { OR: [{ name: has(q.q) }, { users: { some: { email: has(q.q) } } }] } : {}) };
    const [total, rows, plans] = await Promise.all([
      this.prisma.organization.count({ where }),
      this.prisma.organization.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: from, take: q.limit, select: { id: true, name: true, createdAt: true, registration: true, users: { take: 1, orderBy: { createdAt: 'asc' }, select: { name: true, email: true } } } }),
      this.prisma.plan.findMany({ select: { id: true, code: true } }),
    ]);
    return paged(rows.map((o) => {
      const r = (o.registration ?? {}) as { contactName?: string; phone?: string; website?: string; message?: string; requestedPlan?: string };
      return row(o.id, o.name, {
        name: o.name, contact: r.contactName ?? o.users[0]?.name, email: o.users[0]?.email, phone: r.phone, website: r.website, plan: r.requestedPlan, message: r.message, createdAt: o.createdAt,
        planId: plans.find((p) => p.code === r.requestedPlan)?.id,
      }, { client: { id: o.id, name: o.name } });
    }), from, q.limit, total);
  }

  private async users(q: Query): Promise<Page> {
    const from = offset(q);
    const where: Prisma.UserWhereInput = { organization: await this.clients(), ...(q.id ? { id: q.id } : {}), ...(q.q ? { OR: [{ name: has(q.q) }, { email: has(q.q) }, { organization: { name: has(q.q) } }] } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: from, take: q.limit, select: { id: true, name: true, email: true, role: true, active: true, mobileAccess: true, featuresOff: true, mobileFeaturesOff: true, passwordSetAt: true, lastLoginAt: true, mfaEnabledAt: true, createdAt: true, sessionsValidAfter: true, organization: { select: { id: true, name: true } } } }),
    ]);
    return paged(rows.map((u) => row(u.id, u.name, {
      name: u.name, email: u.email, organisation: u.organization.name, role: words(u.role), status: !u.active ? 'Inactive' : u.passwordSetAt || u.lastLoginAt ? 'Active' : 'Invited', twoStep: !!u.mfaEnabledAt, phoneApp: u.mobileAccess, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
      featuresOff: u.featuresOff.join(','), phoneFeaturesOff: u.mobileFeaturesOff.join(','), signedOutAt: u.sessionsValidAfter,
    }, { client: u.organization, commands: [u.active ? 'user.block' : 'user.unblock', 'user.access', 'user.sign-out'] })), from, q.limit, total);
  }

  /** The Super Admins of SampTrek and the people with an account of the Console Admin; someone with both is listed once. */
  private async admins(q: Query): Promise<Page> {
    const [supers, console] = await Promise.all([
      this.prisma.user.findMany({ where: { superAdmin: true, organizationId: (await this.integrations.ownerId()) ?? '' }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, active: true, mfaEnabledAt: true, lastLoginAt: true } }),
      this.prisma.consoleAdmin.findMany({ where: { userId: null }, orderBy: { name: 'asc' } }),
    ]);
    return whole([
      // Who is a Super Admin is decided in SampTrek itself.
      ...supers.map((a) => row(a.id, a.name, { name: a.name, email: a.email, role: 'Super Admin', signsInWith: 'SampTrek account', status: a.active ? 'Active' : 'Inactive', twoStep: !!a.mfaEnabledAt, lastLoginAt: a.lastLoginAt }, { commands: [] })),
      ...console.map((a) => row(a.id, a.name, {
        name: a.name, email: a.email, role: `Console ${a.role.toLowerCase()}`, signsInWith: 'Console account', status: !a.active ? 'Inactive' : a.passwordHash ? 'Active' : 'Invited', twoStep: !!a.mfaEnabledAt, lastLoginAt: a.lastLoginAt,
        consoleRole: a.role, permissions: permissionsOf(a).join(','),
      }, { commands: ['admin.change', a.active ? 'admin.deactivate' : 'admin.activate', a.active && 'admin.reset'] })),
    ], q);
  }

  private async plans(q: Query): Promise<Page> {
    const rows = await this.prisma.plan.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { subscriptions: true } } } });
    const price = (n: number | null, c: string) => (n === null ? null : `${c} ${n}`);
    return whole(rows.map((p) => {
      const limits = (p.limits ?? {}) as Record<string, number | string | null>;
      return row(p.id, p.name, {
        name: p.name, status: p.active ? 'Active' : 'Off', monthly: price(p.priceMonthly, p.currency) ?? p.priceLabel, yearly: price(p.priceYearly, p.currency), maxUsers: p.maxUsers, maxProjects: p.maxProjects, features: p.features.length, organisations: p._count.subscriptions,
        description: p.description, priceLabel: p.priceLabel, priceMonthly: p.priceMonthly, priceYearly: p.priceYearly, currency: p.currency, sortOrder: p.sortOrder, phoneApp: p.mobileEnabled, webFeatures: p.features.join(','), phoneFeatures: p.mobileFeatures.join(','),
        ...Object.fromEntries(LIMITS.filter((l) => l.key !== 'users' && l.key !== 'projects').map((l) => [`limit_${l.key}`, limits[l.key] ?? null])), trafficAction: limits.trafficAction ?? 'stop',
      }, { commands: ['plan.change', 'plan.features', 'plan.limits', p.active ? 'plan.off' : 'plan.on', !p._count.subscriptions && 'plan.delete'] });
    }), q);
  }

  private async planPage(id: string): Promise<Section[]> {
    const p = await this.prisma.plan.findUniqueOrThrow({ where: { id }, include: { subscriptions: { take: 200, include: { organization: { select: { name: true } } } } } });
    const limits = { ...((p.limits ?? {}) as Record<string, number | null>), users: p.maxUsers, projects: p.maxProjects } as Record<string, number | null | undefined>;
    return [
      facts('About', { Code: [p.code], Description: [p.description], 'Phone app': [p.mobileEnabled, 'boolean'] }),
      table('Limits', { what: ['What'], limit: ['Limit'] }, LIMITS.map((l) => ({ what: l.label, limit: limits[l.key] == null ? 'No limit' : String(limits[l.key]) }))),
      table('Features', { name: ['Feature'], group: ['Group'], web: ['On the web', 'boolean'], phone: ['In the phone app', 'boolean'] }, FEATURES.map((f) => ({ name: f.label, group: f.group, web: p.features.includes(f.key), phone: f.mobile ? p.mobileFeatures.includes(f.key) : null }))),
      table('Clients on it', { name: ['Organisation'], status: ['Status', 'status'] }, p.subscriptions.map((s) => ({ name: s.organization.name, status: words(s.status) }))),
    ];
  }

  private async features(q: Query): Promise<Page> {
    const plans = await this.prisma.plan.findMany({ where: { active: true }, select: { features: true } });
    return whole(FEATURES.map((f) => row(f.key, f.label, { name: f.label, group: f.group, about: f.summary, mobile: !!f.mobile, plans: plans.filter((p) => p.features.includes(f.key)).length })), q);
  }

  /** The list of administrators names a Super Admin by their SampTrek account, a ticket by their console account. */
  private async assignee(id: string | null) {
    const a = id ? await this.prisma.consoleAdmin.findUnique({ where: { id }, select: { id: true, userId: true } }) : null;
    return a ? a.userId ?? a.id : null;
  }

  private async tickets(q: Query): Promise<Page> {
    const from = offset(q);
    const r = await this.team.support.tickets({ id: q.id, q: q.q, skip: from, take: q.limit });
    const full = new Map((await this.prisma.supportTicket.findMany({ where: { id: { in: r.items.map((t) => t.id) } }, select: { id: true, assigneeId: true, _count: { select: { messages: true } } } })).map((t) => [t.id, t]));
    return paged(await Promise.all(r.items.map(async (t) => row(t.id, `${ticketRef(t.number)} ${t.subject}`, {
      ticket: t.ref, subject: t.subject, client: t.organization.name, raisedBy: t.createdByName, category: t.category, priority: words(t.priority), status: words(t.status), assignee: t.assignee, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt,
      messages: full.get(t.id)?._count.messages, statusKey: t.status, priorityKey: t.priority, assigneeId: await this.assignee(full.get(t.id)?.assigneeId ?? null),
    }, { client: t.organization, commands: [t.status !== 'CLOSED' && 'ticket.answer', 'ticket.note', 'ticket.change'] }))), from, q.limit, r.total);
  }

  private async ticketPage(id: string): Promise<Section[]> {
    const t = await this.team.support.ticket(id);
    return [
      facts('Sent by', { Name: [t.createdByName], Email: [t.createdByEmail], Organisation: [t.organization.name] }),
      { kind: 'messages', title: 'Conversation', messages: t.messages.slice(-300).map((m) => ({ who: m.authorName, at: m.createdAt.toISOString(), text: m.body, ...(m.internal ? { note: 'Internal note' } : m.fromTeam ? { note: 'SampTrek team' } : {}) })) },
    ];
  }

  private async enquiries(q: Query): Promise<Page> {
    const from = offset(q);
    const r = await this.team.support.enquiries({ id: q.id, q: q.q, skip: from, take: q.limit });
    const ids = new Map((await this.prisma.websiteEnquiry.findMany({ where: { id: { in: r.items.map((e) => e.id) } }, select: { id: true, assigneeId: true } })).map((e) => [e.id, e.assigneeId]));
    return paged(await Promise.all(r.items.map(async (e) => row(e.id, `${e.name}, ${e.company}`, {
      name: e.name, company: e.company, email: e.email, phone: e.phone, country: e.country, topic: e.topic, message: e.message, status: words(e.status), assignee: e.assignee, createdAt: e.createdAt,
      statusKey: e.status, notes: e.notes, assigneeId: await this.assignee(ids.get(e.id) ?? null),
    }))), from, q.limit, r.total);
  }

  private async enquiryPage(id: string): Promise<Section[]> {
    const e = await this.prisma.websiteEnquiry.findUniqueOrThrow({ where: { id } });
    return [
      { kind: 'messages', title: 'Message', messages: [{ who: e.name, at: e.createdAt.toISOString(), text: e.message }] },
      facts('More', { 'Came from': [e.referrer], 'Notes of the team': [e.notes] }),
    ];
  }

  private async audit(q: Query): Promise<Page> {
    const r = await this.team.auditLog({ q: q.q, after: q.after, take: q.limit });
    return { items: r.items.map((e) => row(e.id, words(e.action), { at: e.at, who: e.who, what: words(e.action.replace(/^(superadmin|console)\./, '')), organisation: e.organization?.name, from: e.from })), next: r.next };
  }
}
