/** The lists of the Master Samp Console for SampTrek's revenue, product, automation, website and system sections. */
import { Injectable } from '@nestjs/common';
import { BackupsService } from '../backups/backups.service';
import { BillingService } from '../billing/billing.service';
import { ConsoleAuthService } from '../console/console-auth';
import { KIND } from '../integrations/catalog';
import { IntegrationsService } from '../integrations/integrations.service';
import { CatalogueService } from '../marketplace/catalogue.service';
import { PANEL_NAMES } from '../marketplace/catalogue-rules';
import { MarketplaceTemplatesService } from '../marketplace/marketplace-templates.service';
import { RateCardService } from '../marketplace/rate-card.service';
import { PrismaService } from '../prisma/prisma.service';
import { SampConnectService } from '../sampconnect/sampconnect.service';
import { COMPONENTS, StatusService } from '../status/status.service';
import { Action, ACTIONS, AutomationService, TRIGGERS } from '../super-admin/automation';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { WebsiteSeoService } from '../super-admin/website-seo';
import { PAGES } from './manifest';
import { day, facts, has, offset, Page, paged, Query, row, Row, Section, table, whole, words } from './rows';

const isDone = (state: string) => state === 'resolved' || state === 'completed';

@Injectable()
export class MasterSections {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly admin: SuperAdminService,
    private readonly console: ConsoleAuthService,
    private readonly billing: BillingService,
    private readonly sampconnect: SampConnectService,
    private readonly rateCardService: RateCardService,
    private readonly catalogue: CatalogueService,
    private readonly templates: MarketplaceTemplatesService,
    private readonly automation: AutomationService,
    private readonly website: WebsiteSeoService,
    private readonly status: StatusService,
    private readonly backupService: BackupsService,
  ) {}

  list(resource: string, q: Query): Promise<Page> {
    switch (resource) {
      case 'invoices': return this.invoices(q);
      case 'integrations': return this.clientIntegrations(q);
      case 'sampconnect': return this.connected(q);
      case 'rate-cards': return this.rateCards(q);
      case 'attributes': return this.attributes(q);
      case 'audiences': return this.audiences(q);
      case 'automations': return this.rules(q);
      case 'automation-runs': return this.runs(q);
      case 'website-pages': return this.pages(q);
      case 'redirects': return this.redirects(q);
      case 'incidents': return this.incidents(q);
      case 'uptime': return this.uptime(q);
      case 'backups': return this.backups(q);
      case 'settings': return this.settings(q);
      default: throw new Error(`No list ${resource}`);
    }
  }

  async detail(resource: string, id: string): Promise<Section[]> {
    if (resource === 'invoices') {
      const i = this.billing.view(await this.prisma.billingInvoice.findUniqueOrThrow({ where: { id }, include: { plan: true } }));
      return [facts('Invoice', {
        Plan: [i.plan.name], Period: [words(i.interval)], Amount: [i.amount, 'number'], [i.taxName ?? 'Tax']: [i.taxAmount, 'number'], Total: [i.total, 'number'], Currency: [i.currency], 'Paid with': [i.method && words(i.method)], Reference: [i.reference],
        'Paid on': [i.paidOn, 'date'], 'Covers from': [i.periodStart, 'date'], 'Covers until': [i.periodEnd, 'date'], 'Note of the client': [i.note], 'Note of the team': [i.reviewNote],
      })];
    }
    if (resource === 'automations') {
      const r = await this.prisma.automationRule.findUniqueOrThrow({ where: { id } });
      const runs = (await this.automation.runs({ ruleId: id, limit: 50 })).map((x) => ({ at: x.createdAt, organisation: x.organization?.name, result: x.status === 'ok' ? 'Done' : words(x.status) }));
      return [
        table('What it does', { action: ['Action'], detail: ['With'] }, (r.actions as Action[]).map((a) => {
          const { type, ...rest } = a;
          return { action: ACTIONS.find((x) => x.type === type)?.label ?? type, detail: Object.entries(rest).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${words(k)}: ${v}`).join('\n') };
        })),
        table('Last times it acted', { at: ['When', 'date'], organisation: ['Organisation'], result: ['Result', 'status'] }, runs),
      ];
    }
    if (resource === 'incidents') {
      const i = await this.prisma.statusIncident.findUniqueOrThrow({ where: { id } });
      const updates = (i.updates as { at: string; state: string; message: string; by?: string }[]) ?? [];
      return [{ kind: 'messages', title: 'Updates on the status page', messages: updates.map((x) => ({ who: x.by ?? 'SampTrek', at: x.at, text: x.message, note: words(x.state) })) }];
    }
    return [];
  }

  // ───────────── Revenue ─────────────

  private async invoices(q: Query): Promise<Page> {
    const from = offset(q);
    const where = { ...(q.id ? { id: q.id } : {}), ...(q.q ? { OR: [{ number: has(q.q) }, { reference: has(q.q) }, { organization: { name: has(q.q) } }] } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.billingInvoice.count({ where }),
      this.prisma.billingInvoice.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: from, take: q.limit, include: { plan: { select: { name: true } }, organization: { select: { id: true, name: true } } } }),
    ]);
    return paged(rows.map((i) => row(i.id, i.number, {
      number: i.number, client: i.organization.name, plan: i.plan.name, period: words(i.interval), total: `${i.currency} ${i.total}`, status: words(i.status), paidWith: i.method && words(i.method), reference: i.reference, createdAt: i.createdAt, paidAt: i.paidAt,
    }, { client: i.organization, commands: [['PENDING_REVIEW', 'OPEN', 'REJECTED'].includes(i.status) && 'invoice.confirm', i.status === 'PENDING_REVIEW' && 'invoice.reject', i.status !== 'PAID' && i.status !== 'CANCELLED' && 'invoice.cancel'] })), from, q.limit, total);
  }

  // ───────────── Product ─────────────

  private async clientIntegrations(q: Query): Promise<Page> {
    const from = offset(q);
    const owner = (await this.integrations.ownerId()) ?? undefined;
    const kinds = Object.values(KIND).filter((k) => q.q && k.label.toLowerCase().includes(q.q.toLowerCase())).map((k) => k.kind as string);
    const where = { organizationId: q.parent ?? { not: owner }, ...(q.id ? { id: q.id } : {}), ...(q.q ? { OR: [{ organization: { name: has(q.q) } }, { kind: { in: kinds } }] } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.integrationSetting.count({ where }),
      this.prisma.integrationSetting.findMany({ where, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], skip: from, take: q.limit, select: { id: true, kind: true, lastTestAt: true, lastTestOk: true, lastTestMessage: true, updatedAt: true, organization: { select: { id: true, name: true } } } }),
    ]);
    return paged(rows.map((r) => {
      const label = KIND[r.kind as keyof typeof KIND]?.label ?? r.kind;
      return row(r.id, `${label} of ${r.organization.name}`, { client: r.organization.name, integration: label, status: r.lastTestOk === null ? 'Not tested' : r.lastTestOk ? 'Working' : 'Failing', message: r.lastTestMessage, lastTestAt: r.lastTestAt, updatedAt: r.updatedAt, kind: r.kind }, { client: r.organization });
    }), from, q.limit, total);
  }

  private async connected(q: Query): Promise<Page> {
    const o = await this.sampconnect.overview();
    return whole(o.organizations.filter((x) => !x.platformOwner && x.state !== 'WAITING_APPROVAL').map((x) => row(x.id, x.name, {
      client: x.name, status: { TAKEN_AWAY: 'Taken away', READY: 'Ready', FAILED: 'Failed', PENDING: 'Waiting' }[x.state as string] ?? words(x.state), staff: x.staff, accounts: x.accounts.ready, problem: x.error,
    }, { client: { id: x.id, name: x.name }, commands: [x.given ? 'sampconnect.take' : 'sampconnect.give', x.given && o.configured && 'sampconnect.retry'] })), q);
  }

  private async rateCards(q: Query): Promise<Page> {
    const { items } = await this.rateCardService.list();
    return whole(items.map((v) => row(v.id, `Version ${v.version}${v.label ? `: ${v.label}` : ''}`, { version: v.version, label: v.label, status: words(v.status), prices: v.dataVersion, source: words(v.source), createdAt: v.createdAt, activatedAt: v.activatedAt }, {
      commands: ['rate-card.copy', v.status !== 'ACTIVE' && 'rate-card.activate', v.status === 'DRAFT' && 'rate-card.label', v.status === 'DRAFT' && 'rate-card.delete'],
    })), q);
  }

  private async attributes(q: Query): Promise<Page> {
    const from = offset(q);
    let found: Awaited<ReturnType<CatalogueService['settings']>>;
    if (q.id) {
      const one = await this.prisma.attributeSetting.findUnique({ where: { id: q.id } });
      if (!one) return paged([], 0, 1, 0);
      found = await this.catalogue.settings({ panel: one.panel as never, q: one.sourceKey, page: 1, pageSize: 1000 });
      found.items = found.items.filter((a) => a.id === q.id);
    } else found = await this.catalogue.settings({ q: q.q, page: Math.floor(from / q.limit) + 1, pageSize: q.limit });
    return paged(found.items.map((a) => row(a.id, a.name, {
      name: a.name, key: a.sourceKey, source: PANEL_NAMES[a.panel as keyof typeof PANEL_NAMES] ?? a.panel, group: a.category, answers: a.optionCount, sensitive: a.restricted, offered: a.validationErrors.length ? 'Cannot be offered' : a.marketplaceEnabled ? 'Offered' : 'Off', shortName: a.displayName,
    }, { commands: ['attribute.rename', !a.validationErrors.length && (a.marketplaceEnabled ? 'attribute.off' : 'attribute.on')] })), from, q.limit, found.total);
  }

  private async audiences(q: Query): Promise<Page> {
    const { items } = await this.templates.list();
    return whole(items.map((t) => row(t.id, t.name, { name: t.name, about: t.blurb, audience: t.audienceName, attributes: t.attributes.length, status: words(t.status), shownTo: { all: 'Every company', plans: 'Chosen plans', orgs: 'Chosen companies' }[t.visibility as string] ?? t.visibility, uses: t.uses, updatedAt: t.updatedAt }, {
      commands: ['audience.change', t.status !== 'LIVE' && 'audience.publish', t.status === 'LIVE' && 'audience.off', 'audience.copy', t.status === 'DRAFT' && !t.uses && 'audience.delete'],
    })), q);
  }

  // ───────────── Automation ─────────────

  private async rules(q: Query): Promise<Page> {
    return whole((await this.automation.list()).map((r) => {
      const t = TRIGGERS.find((x) => x.type === r.trigger);
      const days = (r.triggerConfig as { days?: number }).days;
      return row(r.id, r.name, { name: r.name, when: t?.label ?? r.trigger, days: t?.days ? days ?? t.days.default : null, does: (r.actions as Action[]).map((a) => ACTIONS.find((x) => x.type === a.type)?.label ?? a.type).join(', '), status: r.enabled ? 'On' : 'Off', runs: r.runCount, lastRunAt: r.lastRunAt }, {
        commands: ['automation.change', r.enabled ? 'automation.off' : 'automation.on', t?.kind === 'time' && 'automation.run', 'automation.delete'],
      });
    }), q);
  }

  private async runs(q: Query): Promise<Page> {
    return whole((await this.automation.runs({ limit: 200 })).map((r) => row(r.id, r.rule.name, { at: r.createdAt, rule: r.rule.name, organisation: r.organization?.name, result: r.status === 'ok' ? 'Done' : words(r.status) })), q);
  }

  // ───────────── Website and status page ─────────────

  private async pages(q: Query): Promise<Page> {
    const saved = (await this.website.get()).pages ?? {};
    const names: Record<string, string> = { ...Object.fromEntries(Object.keys(saved).map((k) => [k, k])), ...PAGES };
    return whole(Object.entries(names).map(([key, name]) => {
      const p = saved[key] ?? {};
      return row(key, name, { page: name, address: key === 'home' ? '/home' : `/${key}`, title: p.title || null, description: p.description || null, hidden: !!p.noindex, keywords: p.keywords || null });
    }), q);
  }

  private async redirects(q: Query): Promise<Page> {
    return whole(((await this.website.get()).redirects ?? []).map((r) => row(r.from, r.from, { from: r.from, to: r.to })), q);
  }

  private async incidents(q: Query): Promise<Page> {
    const from = offset(q);
    const where = { ...(q.id ? { id: q.id } : {}), ...(q.q ? { title: has(q.q) } : {}) };
    const [total, rows] = await Promise.all([this.prisma.statusIncident.count({ where }), this.prisma.statusIncident.findMany({ where, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], skip: from, take: q.limit })]);
    return paged(rows.map((i) => row(i.id, i.title, {
      title: i.title, impact: words(i.impact), status: words(i.state), affects: i.components.map((k) => COMPONENTS.find((c) => c.key === k)?.label ?? k).join(', '), startsAt: i.startsAt, endsAt: i.endsAt, resolvedAt: i.resolvedAt,
      state: i.state, components: i.components.join(','), updates: (i.updates as unknown[])?.length ?? 0, startsOn: day(i.startsAt),
    }, { commands: [i.impact === 'maintenance' ? 'maintenance.update' : 'incident.update', isDone(i.state) && 'incident.delete'] })), from, q.limit, total);
  }

  private async uptime(q: Query): Promise<Page> {
    const { page } = await this.status.admin();
    return whole(page.components.map((c) => row(c.key, c.label, { part: c.label, about: c.description, status: { up: 'Working', degraded: 'Slow', down: 'Down', maintenance: 'Maintenance' }[c.status], uptime: c.uptime90 === null ? null : `${c.uptime90}%`, downMinutes: c.downMinutes90 })), q);
  }

  // ───────────── System ─────────────

  private async backups(q: Query): Promise<Page> {
    const o = await this.backupService.overview();
    return whole(o.backups.map((b) => row(b.id, b.name, {
      name: b.name, status: b.status === 'ok' ? 'Done' : words(b.status), startedBy: b.createdBy ?? words(b.trigger), sizeMb: b.sizeBytes === null ? null : Math.round(b.sizeBytes / 10_000) / 100, encrypted: b.encrypted, checked: b.lastVerifyOk === null ? 'Not checked' : b.lastVerifyOk ? 'Readable' : 'Damaged', startedAt: b.startedAt, problem: b.error,
    }, { commands: [b.status === 'ok' && 'backup.verify'] })), q);
  }

  /** One row for each group of settings; the fields after `now` fill its form. */
  private async settings(q: Query): Promise<Page> {
    const [s, billing, status, web, backup, connect, support] = await Promise.all([this.admin.settings(), this.billing.settings(), this.status.settings(), this.website.get(), this.backupService.settings(), this.sampconnect.overview(), this.console.settings()]);
    const plan = s.defaultPlanCode ? await this.prisma.plan.findUnique({ where: { code: s.defaultPlanCode }, select: { id: true, name: true } }) : null;
    const on = (v: boolean) => (v ? 'on' : 'off');
    const org = web.organization ?? {};
    const rows: Row[] = [
      row('registration', 'Registration and trials', { name: 'Registration and trials', now: `Registration ${s.registrationOpen ? 'open' : 'closed'}, ${s.trialDays} trial days on ${plan?.name ?? 'no plan'}`, registrationOpen: s.registrationOpen, trialDays: s.trialDays, planId: plan?.id }, { commands: ['settings.registration'] }),
      row('support', 'Tickets and enquiries', { name: 'Tickets and enquiries', now: support ? `Tickets ${on(support.ticketsOpen)}, contact form ${on(support.enquiriesOpen)}` : 'Waiting for a Super Admin to open the Console Admin once', ticketsOpen: support?.ticketsOpen, enquiriesOpen: support?.enquiriesOpen, notifyEmail: support?.notifyEmail }, { commands: [support && 'settings.support'] }),
      row('billing', 'Payments and invoices', { name: 'Payments and invoices', now: `Online payment ${on(billing.onlineEnabled)}, offline payment ${on(billing.offlineEnabled)}`, ...billing, offlineMethods: billing.offlineMethods.join(',') }, { commands: ['settings.billing'] }),
      row('website', 'Website identity', {
        name: 'Website identity', now: org.name || 'Written defaults', siteUrl: web.siteUrl || null, orgName: org.name || null, orgEmail: org.email || null, orgPhone: org.phone || null, orgAddress: org.address || null, orgCountry: org.country || null,
        twitterHandle: web.twitterHandle || null, ga4Id: web.ga4Id || null, gtmId: web.gtmId || null, googleVerification: web.googleVerification || null, bingVerification: web.bingVerification || null,
      }, { commands: ['settings.website'] }),
      row('status', 'Public status page', { name: 'Public status page', now: status.enabled ? 'Published' : 'Not published', enabled: status.enabled, title: status.title, intro: status.intro, components: status.components.join(',') }, { commands: ['settings.status'] }),
      row('backups', 'Backup schedule', { name: 'Backup schedule', now: backup.schedule === 'off' ? 'No automatic backups' : `${words(backup.schedule)}, the newest ${backup.keep} kept`, schedule: backup.schedule, hour: backup.hour, weekday: String(backup.weekday), keep: backup.keep, notifyOnFailure: backup.notifyOnFailure }, { commands: ['settings.backups'] }),
      row('sampconnect', 'SampConnect', { name: 'SampConnect', now: !connect.address ? 'Not connected' : connect.enabled ? 'On for clients' : 'Off for everyone', enabled: connect.enabled }, { commands: connect.address ? [connect.enabled ? 'settings.sampconnect-off' : 'settings.sampconnect-on', 'settings.sampconnect-test'] : [] }),
    ];
    return whole(rows, q);
  }
}
