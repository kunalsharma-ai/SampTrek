/**
 * The changes the Master Samp Console can make (docs/MASTER_CONSOLE.md). Each one checks its input with the schema of
 * SampTrek's own route and calls the service behind that route, so no rule is written twice. commands.service.ts runs them.
 */
import { BadRequestException } from '@nestjs/common';
import type { z, ZodType, ZodTypeAny } from 'zod';
import type { AuthUser } from '../auth/auth.types';
import { settingsSchema as backupSettings } from '../backups/backups.controller';
import * as billing from '../billing/billing.controller';
import { OFFLINE_METHODS } from '../billing/billing.service';
import { ZodPipe } from '../common/zod.pipe';
import type { ConsoleUser } from '../console/console-auth';
import * as team from '../console/console.controller';
import { PERMISSIONS } from '../console/permissions';
import * as market from '../marketplace/catalogue.controller';
import { TEMPLATE_GROUPS } from '../marketplace/marketplace-templates.service';
import { COMPONENTS, IMPACTS, INCIDENT_STATES, incidentCreate, incidentUpdate, MAINTENANCE_STATES, statusSettings } from '../status/status.service';
import { ACTIONS, RECIPES, ruleSchema, TRIGGERS } from '../super-admin/automation';
import { FEATURES } from '../super-admin/features';
import { LIMITS } from '../super-admin/limits';
import * as admin from '../super-admin/super-admin.controller';
import { WebsiteSeo, websiteSeoSchema } from '../super-admin/website-seo';
import type { MasterActions } from './actions';
import type { ListKey } from './manifest';
import { DAY, Row, Scalar, words } from './rows';

export interface Field {
  key: string; label: string; kind: 'text' | 'textarea' | 'number' | 'boolean' | 'select' | 'multiselect' | 'date'; required: boolean;
  help?: string; options?: { value: string; label: string }[]; source?: ListKey; min?: number; max?: number; from?: string;
}
export interface Context {
  s: MasterActions;
  /** The Master admin as a Super Admin, for the audit log. `person` is the same one as a console admin, under their own name. */
  u: AuthUser; person: ConsoleUser;
  id: string; p: Record<string, Scalar | undefined>; before: Row;
}
/** `id`: the record that was made. */
export interface Done { id?: string; message?: string; warnings?: string[] }
export interface Command {
  type: string; label: string; description: string; scope: string; target: ListKey | null; list?: ListKey; fields: Field[]; sensitive?: boolean;
  /** It works with another system or starts something in the background, so a preview only says what it will do. */
  outside?: string;
  run(c: Context): Promise<Done | void>;
  /** Shown before the change is made. */
  warn?(c: Context): Promise<(string | false | 0 | null | undefined)[]>;
}

// ───────────── Input ─────────────

type More = Partial<Omit<Field, 'key' | 'label' | 'kind'>>;
const field = (kind: Field['kind']) => (key: string, label: string, more: More = {}): Field => ({ key, label, kind, required: false, ...more });
const text = field('text'); const area = field('textarea'); const number = field('number'); const yesNo = field('boolean'); const date = field('date'); const pick = field('select'); const many = field('multiselect');
const must = { required: true };
const options = (values: readonly string[], label: (v: string) => string = words) => values.map((value) => ({ value, label: label(value) }));
const PLAN = (more: More = {}, label = 'Plan') => pick('plan', label, { source: 'plans', from: 'planId', ...more });
const webFeatures = FEATURES.map((f) => ({ value: f.key, label: f.label }));
const phoneFeatures = FEATURES.filter((f) => f.mobile).map((f) => ({ value: f.key, label: f.label }));
const limitFields = (help: string) => [
  ...LIMITS.map((l) => number(`limit_${l.key}`, l.label, { min: 0, from: l.key === 'users' || l.key === 'projects' ? undefined : `limit_${l.key}`, help })),
];
const parts = many('components', 'What it affects', { options: COMPONENTS.map((c) => ({ value: c.key, label: c.label })), from: 'components' });

const check = <S extends ZodTypeAny>(schema: S, body: unknown): z.output<S> => new ZodPipe(schema as unknown as ZodType<z.output<S>>).transform(body);
const list = (v: Scalar | undefined) => (v ? String(v).split(',') : []);
/** An empty field of a form that starts with the current value means "empty it". */
const orNull = (v: Scalar | undefined) => v ?? null;

const planCode = async (c: Context) => (c.p.plan ? (await c.s.prisma.plan.findUnique({ where: { id: String(c.p.plan) }, select: { code: true } }))?.code ?? String(c.p.plan) : undefined);
/** A person from the list of administrators, as tickets and enquiries know them. */
const assignee = async (c: Context) => {
  if (!c.p.assignee) return null;
  const id = String(c.p.assignee);
  const a = await c.s.prisma.consoleAdmin.findFirst({ where: { OR: [{ id }, { userId: id }] }, select: { id: true } });
  if (!a) throw new BadRequestException('That person has not opened the Console Admin yet, so nothing can be given to them.');
  return a.id;
};
/** The subscription as it is, for a change that leaves the rest alone. */
const subscription = async (c: Context) => {
  const s = await c.s.prisma.subscription.findUnique({ where: { organizationId: c.id }, include: { plan: { select: { code: true } } } });
  if (!s) return null;
  return { planCode: s.plan.code, status: s.status, endsAt: s.endsAt, trialEndsAt: s.trialEndsAt, maxUsers: s.maxUsers, maxProjects: s.maxProjects, limits: (s.limits ?? null) as Record<string, number | string | null> | null, mobileEnabled: s.mobileEnabled, notes: s.notes };
};
const needed = async (c: Context) => {
  const s = await subscription(c);
  if (!s) throw new BadRequestException('This client has no subscription. Choose a plan first.');
  return s;
};
const setSubscription = async (c: Context, body: object) => { await c.s.admin.setSubscription(c.u, c.id, check(admin.subscription, body)); };
const paidOnline = async (c: Context) => {
  const i = await c.s.prisma.billingInvoice.findFirst({ where: { organizationId: c.id, status: 'PAID', method: { in: ['razorpay', 'stripe'] }, periodEnd: { gt: new Date() } }, orderBy: { periodEnd: 'desc' }, select: { number: true, periodEnd: true } });
  return i && `This client paid online (${i.number}) until ${i.periodEnd!.toISOString().slice(0, 10)}. The change neither refunds nor charges anything.`;
};
const limitsOf = (p: Context['p']) => Object.fromEntries(LIMITS.filter((l) => l.key !== 'users' && l.key !== 'projects').map((l) => [l.key, p[`limit_${l.key}`] ?? null]));
const website = async (c: Context, change: (w: WebsiteSeo) => WebsiteSeo) => { await c.s.website.save(c.u, check(websiteSeoSchema, change(await c.s.website.get()))); };
const without = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false));
const rule = async (c: Context) => c.s.prisma.automationRule.findUniqueOrThrow({ where: { id: c.id } });

// ───────────── Clients ─────────────

const clients: Command[] = [
  {
    type: 'client.create', label: 'Create a client', description: 'Makes the organisation and its first administrator, who gets the invitation email.', scope: 'clients.write', target: null, list: 'organisations',
    fields: [
      text('name', 'Organisation', must), text('adminName', 'Administrator', must), text('adminEmail', 'Email of the administrator', must), text('slug', 'Short name', { help: 'For its address. Empty: made from the name.' }),
      PLAN({ from: undefined, help: 'Empty: the default plan from the settings.' }), number('trialDays', 'Free trial in days', { min: 0, max: 365, help: 'Empty or 0: no trial, the subscription starts at once.' }),
    ],
    async run(c) {
      const { plan: _plan, ...rest } = c.p;
      const r = await c.s.admin.createOrganization(c.u, check(admin.orgCreate, { ...rest, planCode: await planCode(c) }));
      return { id: r.id, message: r.invite?.emailed ? 'The client is ready and the invitation has been sent.' : `The client is ready, but the invitation was not sent: ${r.invite?.problem ?? 'email did not work'}` };
    },
    async warn(c) { const u = await c.s.prisma.user.count({ where: { email: String(c.p.adminEmail ?? '').trim().toLowerCase() } }); return [u && 'Someone with this email already has an account in another organisation.']; },
  },
  { type: 'client.rename', label: 'Rename', description: 'Changes the name of the organisation.', scope: 'clients.write', target: 'organisations', fields: [text('name', 'Organisation', { ...must, from: 'name' })],
    async run(c) { await c.s.admin.updateOrganization(c.u, c.id, check(admin.orgUpdate, c.p)); } },
  { type: 'client.suspend', label: 'Pause this client', description: 'Everyone is signed out at once and nobody can sign in. Nothing is deleted.', scope: 'clients.write', target: 'organisations', fields: [], sensitive: true,
    async run(c) { await c.s.admin.updateOrganization(c.u, c.id, { status: 'SUSPENDED' }); } },
  { type: 'client.activate', label: 'Reactivate', description: 'People can sign in again.', scope: 'clients.write', target: 'organisations', fields: [],
    async run(c) { await c.s.admin.updateOrganization(c.u, c.id, { status: 'ACTIVE' }); } },
  {
    type: 'client.plan', label: 'Change plan', description: 'The plan, its status and its end. Limits set for this client stay.', scope: 'subscriptions.write', target: 'organisations',
    fields: [
      PLAN(must), pick('status', 'Status', { ...must, from: 'subscriptionStatus', options: options(['TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED']) }),
      date('trialEnds', 'Trial ends', { from: 'trialEnds', help: 'For the status Trial.' }), date('termEnds', 'Subscription ends', { from: 'termEnds', help: 'Empty: it goes on.' }),
      yesNo('phoneApp', 'Phone app', { from: 'phoneApp' }), area('notes', 'Notes of the team', { from: 'notes' }),
    ],
    async run(c) {
      const now = await subscription(c);
      await setSubscription(c, { ...now, planCode: await planCode(c), status: c.p.status, trialEndsAt: orNull(c.p.trialEnds), endsAt: orNull(c.p.termEnds), mobileEnabled: c.p.phoneApp ?? now?.mobileEnabled ?? true, notes: orNull(c.p.notes) });
    },
    async warn(c) { return [await paidOnline(c), c.p.status === 'TRIAL' && !c.p.trialEnds && 'This trial has no end date.']; },
  },
  {
    type: 'client.extend', label: 'Give more time', description: 'Moves the end of the trial or subscription, from today when it has already ended.', scope: 'subscriptions.write', target: 'organisations', fields: [number('days', 'Days', { ...must, min: 1, max: 3650 })],
    async run(c) {
      const s = await needed(c);
      const trial = s.status === 'TRIAL' || (s.status === 'EXPIRED' && !s.endsAt && !!s.trialEndsAt);
      const end = trial ? s.trialEndsAt : s.endsAt;
      if (!end) throw new BadRequestException('This subscription has no end date, so it goes on by itself.');
      const until = new Date(Math.max(end.getTime(), Date.now()) + Number(c.p.days) * DAY);
      await setSubscription(c, { ...s, ...(trial ? { trialEndsAt: until, status: 'TRIAL' } : { endsAt: until, status: s.status === 'EXPIRED' ? 'ACTIVE' : s.status }) });
    },
  },
  {
    type: 'client.limits', label: 'Limits of this client', description: 'Numbers that count for this client only.', scope: 'subscriptions.write', target: 'organisations',
    fields: [...limitFields('Empty: as in the plan.').map((f) => ({ ...f, from: f.key })), pick('trafficAction', 'When clicks or completes run out', { from: 'trafficAction', help: 'Empty: as in the plan.', options: [{ value: 'stop', label: 'Stop new respondents' }, { value: 'warn', label: 'Only warn' }] })],
    async run(c) {
      const s = await needed(c);
      // "No limit for this client", set in SampTrek itself, is kept where nothing is filled in.
      const own = Object.fromEntries(Object.entries(limitsOf(c.p)).filter(([, v]) => v !== null));
      const free = Object.fromEntries(Object.entries(s.limits ?? {}).filter(([k, v]) => v === null && !(k in own)));
      await setSubscription(c, { ...s, maxUsers: orNull(c.p.limit_users), maxProjects: orNull(c.p.limit_projects), limits: { ...free, ...own, ...(c.p.trafficAction ? { trafficAction: c.p.trafficAction } : {}) } });
    },
  },
  { type: 'client.end', label: 'End the subscription', description: 'Access stops at once. Administrators can still sign in to see and pay for plans, and nothing is deleted.', scope: 'subscriptions.write', target: 'organisations', fields: [], sensitive: true,
    async run(c) { await setSubscription(c, { ...(await needed(c)), status: 'CANCELLED' }); }, async warn(c) { return [await paidOnline(c)]; } },
  { type: 'client.no-plan', label: 'Remove the subscription', description: 'The client then has every feature without limits or an end date.', scope: 'subscriptions.write', target: 'organisations', fields: [], sensitive: true,
    async run(c) { await c.s.admin.removeSubscription(c.u, c.id); }, async warn(c) { return [await paidOnline(c), 'The client gets every feature without limits.']; } },
  {
    type: 'client.feature', label: 'Change', description: 'Follow the plan, or decide for this client.', scope: 'features.write', target: 'client-features',
    fields: [
      pick('web', 'On the web', { ...must, from: 'webState', options: [{ value: 'plan', label: 'As the plan' }, { value: 'on', label: 'Always on' }, { value: 'off', label: 'Always off' }] }),
      pick('phone', 'In the phone app', { from: 'phoneState', help: 'Empty: stays as it is.', options: [{ value: 'plan', label: 'As the plan' }, { value: 'on', label: 'Always on' }, { value: 'off', label: 'Always off' }] }),
    ],
    async run(c) {
      const [org, feature] = [c.id.slice(0, c.id.indexOf(':')), c.id.slice(c.id.indexOf(':') + 1)];
      const changes = [{ feature, channel: 'web', state: c.p.web }, ...(c.p.phone ? [{ feature, channel: 'mobile', state: c.p.phone }] : [])];
      await c.s.admin.setFeatures(c.u, org, check(admin.features, { changes }).changes);
    },
  },
  {
    type: 'registration.approve', label: 'Approve', description: 'The company can start, and its administrator gets the invitation email.', scope: 'clients.write', target: 'registrations',
    fields: [PLAN({ help: 'Empty: the plan asked for, or the default plan.' }), number('trialDays', 'Free trial in days', { min: 0, max: 365, help: 'Empty: as in the settings. 0: no trial.' })],
    async run(c) {
      const r = await c.s.admin.approve(c.u, c.id, check(admin.approve, { planCode: await planCode(c), trialDays: c.p.trialDays }));
      return { message: !r.invite || r.invite.emailed ? 'Approved, and the invitation has been sent.' : `Approved, but the invitation was not sent: ${r.invite.problem ?? 'email did not work'}` };
    },
  },
  { type: 'registration.reject', label: 'Turn down', description: 'Removes the registration for good. The company gets no email and can register again.', scope: 'clients.write', target: 'registrations', fields: [], sensitive: true,
    async run(c) { await c.s.admin.reject(c.u, c.id); } },
  { type: 'user.block', label: 'Block', description: 'Signs the person out everywhere and stops them from signing in.', scope: 'users.write', target: 'users', fields: [], sensitive: true,
    async run(c) { await c.s.admin.updateUser(c.u, c.id, { active: false }); } },
  { type: 'user.unblock', label: 'Unblock', description: 'The person can sign in again. They count towards the limit of the plan.', scope: 'users.write', target: 'users', fields: [],
    async run(c) { await c.s.admin.updateUser(c.u, c.id, { active: true }); } },
  {
    type: 'user.access', label: 'Change access', description: 'What this person cannot use, although the organisation has it.', scope: 'users.write', target: 'users',
    fields: [yesNo('phoneApp', 'Phone app', { from: 'phoneApp' }), many('featuresOff', 'Switched off on the web', { from: 'featuresOff', options: webFeatures }), many('phoneFeaturesOff', 'Switched off in the phone app', { from: 'phoneFeaturesOff', options: phoneFeatures })],
    async run(c) { await c.s.admin.updateUser(c.u, c.id, check(admin.userUpdate, { mobileAccess: c.p.phoneApp, featuresOff: list(c.p.featuresOff), mobileFeaturesOff: list(c.p.phoneFeaturesOff) })); },
  },
  { type: 'user.sign-out', label: 'Sign out everywhere', description: 'The person has to sign in again on every device.', scope: 'users.write', target: 'users', fields: [],
    async run(c) { await c.s.admin.signOutUser(c.u, c.id); } },
];

// ───────────── Plans and payments ─────────────

const planFields = (from: boolean) => {
  const now = (key: string): More => (from ? { from: key } : {});
  return [
    text('name', 'Plan', { ...must, ...now('name') }), area('description', 'Description', now('description')), number('priceMonthly', 'Price a month', { min: 0, help: 'Empty: cannot be bought by the month.', ...now('priceMonthly') }), number('priceYearly', 'Price a year', { min: 0, help: 'Empty: cannot be bought by the year.', ...now('priceYearly') }),
    text('currency', 'Currency', { help: 'Three letters, such as INR.', ...now('currency') }), text('priceLabel', 'Price in words', { help: 'Shown on the websites instead of the prices, such as: On request.', ...now('priceLabel') }), number('sortOrder', 'Place in the list', { min: 0, max: 1000, ...now('sortOrder') }),
  ];
};
const planBody = (p: Context['p']) => ({ name: p.name, description: orNull(p.description), priceMonthly: orNull(p.priceMonthly), priceYearly: orNull(p.priceYearly), priceLabel: orNull(p.priceLabel), currency: p.currency, sortOrder: p.sortOrder });
const onPlan = async (c: Context) => { const n = await c.s.prisma.subscription.count({ where: { planId: c.id } }); return n && `This plan is used by ${n} ${n === 1 ? 'client' : 'clients'}. The change counts for them at once.`; };

const revenue: Command[] = [
  {
    type: 'plan.create', label: 'Create a plan', description: 'Limits can be set afterwards.', scope: 'plans.write', target: null, list: 'plans',
    fields: [text('code', 'Code', { ...must, help: 'Small letters, digits, - and _. It cannot be changed later.' }), ...planFields(false), many('features', 'Features on the web', { options: webFeatures }), many('phoneFeatures', 'Features in the phone app', { options: phoneFeatures })],
    async run(c) { return { id: (await c.s.admin.createPlan(c.u, check(admin.planCreate, { code: c.p.code, ...planBody(c.p), features: list(c.p.features), mobileFeatures: list(c.p.phoneFeatures) }))).id }; },
  },
  { type: 'plan.change', label: 'Change', description: 'Name, text and prices. Clients who paid already keep what they paid for.', scope: 'plans.write', target: 'plans', fields: planFields(true),
    async run(c) { await c.s.admin.updatePlan(c.u, c.id, check(admin.planUpdate, planBody(c.p))); } },
  {
    type: 'plan.features', label: 'Choose features', description: 'What everyone on this plan can use.', scope: 'plans.write', target: 'plans',
    fields: [many('features', 'Features on the web', { from: 'webFeatures', options: webFeatures }), yesNo('phoneApp', 'Phone app', { from: 'phoneApp' }), many('phoneFeatures', 'Features in the phone app', { from: 'phoneFeatures', options: phoneFeatures })],
    async run(c) { await c.s.admin.updatePlan(c.u, c.id, check(admin.planUpdate, { features: list(c.p.features), mobileFeatures: list(c.p.phoneFeatures), mobileEnabled: c.p.phoneApp })); }, async warn(c) { return [await onPlan(c)]; },
  },
  {
    type: 'plan.limits', label: 'Set limits', description: 'How much everyone on this plan can use.', scope: 'plans.write', target: 'plans',
    fields: [...limitFields('Empty: no limit.').map((f) => ({ ...f, from: f.key === 'limit_users' ? 'maxUsers' : f.key === 'limit_projects' ? 'maxProjects' : f.key })), pick('trafficAction', 'When clicks or completes run out', { from: 'trafficAction', options: [{ value: 'stop', label: 'Stop new respondents' }, { value: 'warn', label: 'Only warn' }] })],
    async run(c) { await c.s.admin.updatePlan(c.u, c.id, check(admin.planUpdate, { maxUsers: orNull(c.p.limit_users), maxProjects: orNull(c.p.limit_projects), limits: { ...limitsOf(c.p), trafficAction: c.p.trafficAction } })); }, async warn(c) { return [await onPlan(c)]; },
  },
  { type: 'plan.off', label: 'Stop offering', description: 'New clients cannot choose it. Clients on it keep it.', scope: 'plans.write', target: 'plans', fields: [], async run(c) { await c.s.admin.updatePlan(c.u, c.id, { active: false }); } },
  { type: 'plan.on', label: 'Offer again', description: 'New clients can choose it.', scope: 'plans.write', target: 'plans', fields: [], async run(c) { await c.s.admin.updatePlan(c.u, c.id, { active: true }); } },
  { type: 'plan.delete', label: 'Delete', description: 'Only a plan without clients can be deleted.', scope: 'plans.write', target: 'plans', fields: [], sensitive: true, async run(c) { await c.s.admin.deletePlan(c.u, c.id); } },
  {
    type: 'invoice.record', label: 'Record a payment', description: 'For money received outside SampTrek. The subscription is renewed at once and the client gets a receipt.', scope: 'billing.write', target: null, list: 'invoices',
    fields: [
      pick('client', 'Organisation', { ...must, source: 'organisations' }), PLAN({ ...must, from: undefined }), pick('interval', 'Period', { ...must, options: options(['MONTHLY', 'YEARLY']) }), number('amount', 'Amount without tax', { min: 0, help: 'Empty: the price of the plan.' }),
      pick('method', 'Paid with', { ...must, options: options([...OFFLINE_METHODS, 'razorpay', 'stripe']) }), text('reference', 'Reference'), date('paidOn', 'Paid on', { help: 'Empty: today.' }), area('note', 'Note'),
    ],
    async run(c) {
      const client = await c.s.lists.one('organisations', String(c.p.client));
      if (!client) throw new BadRequestException('That client was not found.');
      const { client: _client, plan: _plan, ...rest } = c.p;
      return { id: (await c.s.billing.record(c.u, check(billing.record, { ...rest, organizationId: client.id, planCode: await planCode(c) }))).id };
    },
  },
  { type: 'invoice.confirm', label: 'Confirm payment', description: 'Renews the subscription and sends the receipt.', scope: 'billing.write', target: 'invoices', fields: [area('note', 'Note of the team')], async run(c) { await c.s.billing.confirm(c.u, c.id, check(billing.review, c.p).note); } },
  { type: 'invoice.reject', label: 'Turn down', description: 'The client gets an email with the reason.', scope: 'billing.write', target: 'invoices', fields: [area('note', 'Reason', must)], sensitive: true, async run(c) { await c.s.billing.reject(c.u, c.id, check(billing.rejectBody, c.p).note); } },
  { type: 'invoice.cancel', label: 'Cancel', description: 'It can no longer be paid.', scope: 'billing.write', target: 'invoices', fields: [], sensitive: true, async run(c) { await c.s.billing.adminCancel(c.u, c.id); } },
];

// ───────────── Support ─────────────

const TICKET_STATES = ['NEW', 'OPEN', 'IN_PROGRESS', 'WAITING_FOR_CLIENT', 'ESCALATED', 'RESOLVED', 'CLOSED'];
const ASSIGNEE = pick('assignee', 'Assigned to', { source: 'admins', from: 'assigneeId', help: 'Empty: nobody.' });
const support: Command[] = [
  {
    type: 'ticket.answer', label: 'Answer', description: 'The client sees it in Help & Support and gets it by email.', scope: 'tickets.write', target: 'tickets', fields: [area('body', 'Answer', must)],
    async run(c) { const r = await c.s.team.support.answer(c.person, c.id, check(team.answer, { body: c.p.body, internal: false })); return { message: r.emailed ? 'The answer has been sent.' : 'The answer is in Help & Support, but the email could not be sent.' }; },
  },
  { type: 'ticket.note', label: 'Add a note', description: 'Only the SampTrek team sees it.', scope: 'tickets.write', target: 'tickets', fields: [area('body', 'Note', must)], async run(c) { await c.s.team.support.answer(c.person, c.id, check(team.answer, { body: c.p.body, internal: true })); } },
  {
    type: 'ticket.change', label: 'Change', description: 'Status, priority and who takes care of it.', scope: 'tickets.write', target: 'tickets',
    fields: [pick('status', 'Status', { ...must, from: 'statusKey', options: options(TICKET_STATES) }), pick('priority', 'Priority', { ...must, from: 'priorityKey', options: options(['LOW', 'NORMAL', 'HIGH', 'URGENT']) }), ASSIGNEE],
    async run(c) { await c.s.team.support.updateTicket(c.person, c.id, check(team.ticketUpdate, { status: c.p.status, priority: c.p.priority, assigneeId: await assignee(c) })); },
  },
  {
    type: 'enquiry.change', label: 'Change', description: 'Status, notes and who takes care of it.', scope: 'enquiries.write', target: 'enquiries',
    fields: [pick('status', 'Status', { ...must, from: 'statusKey', options: options(['NEW', 'CONTACTED', 'CONVERTED', 'CLOSED']) }), ASSIGNEE, area('notes', 'Notes of the team', { from: 'notes' })],
    async run(c) { await c.s.team.support.updateEnquiry(c.person, c.id, check(team.enquiryUpdate, { status: c.p.status, notes: orNull(c.p.notes), assigneeId: await assignee(c) })); },
  },
];

// ───────────── Product and marketplace ─────────────

const product: Command[] = [
  { type: 'integration.remove', label: 'Remove', description: 'Deletes the settings and keys this client saved for it. They can set it up again.', scope: 'integrations.write', target: 'integrations', fields: [], sensitive: true,
    async run(c) { await c.s.admin.clearIntegration(c.u, c.before.client!.id, String(c.before.fields.kind)); } },
  { type: 'sampconnect.give', label: 'Give SampConnect', description: 'The client gets SampConnect back.', scope: 'integrations.write', target: 'sampconnect', fields: [], outside: 'SampConnect is told at once.', async run(c) { await c.s.sampconnect.give(c.u, c.id, true); } },
  { type: 'sampconnect.take', label: 'Take SampConnect away', description: 'Pauses this client in SampConnect. Nothing is deleted.', scope: 'integrations.write', target: 'sampconnect', fields: [], sensitive: true, outside: 'SampConnect is told at once.', async run(c) { await c.s.sampconnect.give(c.u, c.id, false); } },
  { type: 'sampconnect.retry', label: 'Try again', description: 'Sets up this client and its people in SampConnect again.', scope: 'integrations.write', target: 'sampconnect', fields: [], outside: 'SampConnect is asked at once.', async run(c) { await c.s.sampconnect.retry(c.u, c.id); } },
  { type: 'rate-card.activate', label: 'Use this version', description: 'New quotes get these prices. Quotes made before keep theirs.', scope: 'marketplace.write', target: 'rate-cards', fields: [], sensitive: true, async run(c) { await c.s.rateCards.activate(c.u, c.id); } },
  { type: 'rate-card.copy', label: 'Copy', description: 'Makes a draft with the same prices, to change in SampTrek.', scope: 'marketplace.write', target: 'rate-cards', fields: [], async run(c) { return { id: (await c.s.rateCards.copy(c.u, c.id)).id }; } },
  { type: 'rate-card.label', label: 'Name', description: 'A name for this draft.', scope: 'marketplace.write', target: 'rate-cards', fields: [text('label', 'Name', { from: 'label' })], async run(c) { await c.s.rateCards.update(c.u, c.id, check(market.rateCardPatch, { label: orNull(c.p.label) }) as never); } },
  { type: 'rate-card.delete', label: 'Delete draft', description: 'Only a draft can be deleted.', scope: 'marketplace.write', target: 'rate-cards', fields: [], sensitive: true, async run(c) { await c.s.rateCards.remove(c.u, c.id); } },
  { type: 'attribute.on', label: 'Offer', description: 'Clients can choose an audience by this question.', scope: 'marketplace.write', target: 'attributes', fields: [], async run(c) { await c.s.catalogue.updateSetting(c.u, c.id, { marketplaceEnabled: true }); } },
  { type: 'attribute.off', label: 'Stop offering', description: 'Clients no longer see this question.', scope: 'marketplace.write', target: 'attributes', fields: [], async run(c) { await c.s.catalogue.updateSetting(c.u, c.id, { marketplaceEnabled: false }); } },
  { type: 'attribute.rename', label: 'Short name', description: 'What clients see. Empty: the automatic name.', scope: 'marketplace.write', target: 'attributes', fields: [text('name', 'Short name', { from: 'shortName' })], async run(c) { await c.s.catalogue.updateSetting(c.u, c.id, check(market.settingPatch, { displayName: orNull(c.p.name) })); } },
  {
    type: 'audience.change', label: 'Change text', description: 'The name and the line under it. Questions and answers are chosen in SampTrek.', scope: 'marketplace.write', target: 'audiences', fields: [text('name', 'Name', { ...must, from: 'name' }), text('about', 'About', { from: 'about' }), pick('group', 'Shown under', { options: options(TEMPLATE_GROUPS, (g) => (g === 'b2b' ? 'B2B' : words(g))), help: 'Empty: stays as it is.' })],
    async run(c) {
      const t = await c.s.templates.get(c.id);
      await c.s.templates.update(c.u, c.id, check(market.templateBody, { name: c.p.name, blurb: c.p.about ?? '', group: c.p.group ?? t.group, audience: t.audience, selections: t.selections, visibility: t.visibility, planIds: t.planIds, organizationIds: t.organizationIds }) as never);
    },
  },
  { type: 'audience.publish', label: 'Publish', description: 'Clients can use it.', scope: 'marketplace.write', target: 'audiences', fields: [], async run(c) { await c.s.templates.setStatus(c.u, c.id, 'LIVE'); } },
  { type: 'audience.off', label: 'Turn off', description: 'Clients no longer see it. Projects that used it stay as they are.', scope: 'marketplace.write', target: 'audiences', fields: [], async run(c) { await c.s.templates.setStatus(c.u, c.id, 'OFF'); } },
  { type: 'audience.copy', label: 'Copy', description: 'Makes a draft to start from.', scope: 'marketplace.write', target: 'audiences', fields: [], async run(c) { return { id: (await c.s.templates.copy(c.u, c.id)).id }; } },
  { type: 'audience.delete', label: 'Delete draft', description: 'Only a draft that no project used can be deleted.', scope: 'marketplace.write', target: 'audiences', fields: [], sensitive: true, async run(c) { await c.s.templates.remove(c.u, c.id); } },
];

// ───────────── Automation ─────────────

const automation: Command[] = [
  { type: 'automation.ready-made', label: 'Add a ready-made rule', description: 'It works at once and can be changed afterwards.', scope: 'automation.write', target: null, list: 'automations', fields: [pick('rule', 'Rule', { ...must, options: RECIPES.map((r) => ({ value: r.id, label: `${r.name}: ${r.summary}`.slice(0, 200) })) })],
    async run(c) { return { id: (await c.s.automation.addRecipe(c.u, String(c.p.rule))).id }; } },
  {
    type: 'automation.create', label: 'Create a rule', description: 'One action. Rules with several actions are made in SampTrek.', scope: 'automation.write', target: null, list: 'automations',
    fields: [
      text('name', 'Name', must), pick('trigger', 'When', { ...must, options: TRIGGERS.map((t) => ({ value: t.type, label: t.label })) }), number('days', 'Days', { min: 0, max: 3650, help: 'Before or after, for rules about time.' }),
      pick('action', 'Do', { ...must, options: ACTIONS.filter((a) => a.type !== 'set_feature').map((a) => ({ value: a.type, label: a.label })) }), text('subject', 'Email subject', { help: 'For an email. {{org}}, {{plan}} and {{date}} are filled in.' }), area('message', 'Email text', { help: 'For an email.' }), text('title', 'Task', { help: 'For a task.' }),
      PLAN({ from: undefined, help: 'For approving a registration or moving to another plan.' }), number('actionDays', 'Trial or extra days', { min: 0, max: 3650, help: 'For approving a registration or giving more time.' }), pick('status', 'Subscription status', { help: 'For setting the status.', options: options(['TRIAL', 'ACTIVE', 'PAST_DUE', 'EXPIRED', 'CANCELLED']) }),
    ],
    async run(c) {
      const { p } = c;
      const plan = await planCode(c);
      const values: Record<string, unknown> = { subject: p.subject, message: p.message, title: p.title, planCode: plan, status: p.status, days: p.actionDays, trialDays: p.actionDays };
      const type = String(p.action);
      const missing = type !== 'approve_registration' && ACTIONS.find((a) => a.type === type)?.fields.some((k) => values[k] === undefined);
      if (missing) throw new BadRequestException('Fill in the fields this action needs.');
      const action = Object.fromEntries(Object.entries({ type, ...Object.fromEntries((ACTIONS.find((a) => a.type === type)?.fields ?? []).map((k) => [k, values[k]])) }).filter(([, v]) => v !== undefined));
      return { id: (await c.s.automation.create(c.u, check(ruleSchema, { name: p.name, trigger: p.trigger, triggerConfig: p.days === undefined ? {} : { days: p.days }, actions: [action] }))).id };
    },
  },
  { type: 'automation.change', label: 'Change', description: 'The name and the number of days.', scope: 'automation.write', target: 'automations', fields: [text('name', 'Name', { ...must, from: 'name' }), number('days', 'Days', { min: 0, max: 3650, from: 'days', help: 'Before or after, for rules about time.' })],
    async run(c) { await c.s.automation.update(c.id, check(ruleSchema.partial(), { name: c.p.name, triggerConfig: c.p.days === undefined ? {} : { days: c.p.days } })); } },
  { type: 'automation.on', label: 'Turn on', description: 'The rule works again.', scope: 'automation.write', target: 'automations', fields: [], async run(c) { await c.s.automation.update(c.id, { enabled: true }); } },
  { type: 'automation.off', label: 'Turn off', description: 'The rule does nothing until it is turned on.', scope: 'automation.write', target: 'automations', fields: [], async run(c) { await c.s.automation.update(c.id, { enabled: false }); } },
  {
    type: 'automation.run', label: 'Run now', description: 'Does what the rule says for every client it fits now, once for each.', scope: 'automation.write', target: 'automations', fields: [], sensitive: true, outside: 'The rule may send emails.',
    async run(c) { const { acted } = await c.s.automation.runNow(c.id); return { message: acted ? `Done for ${acted} ${acted === 1 ? 'client' : 'clients'}.` : 'No client fits the rule now, or it was already done for them.' }; },
    async warn(c) {
      const r = await rule(c);
      const { organizations } = await c.s.automation.preview(check(ruleSchema, { name: r.name, enabled: r.enabled, trigger: r.trigger, triggerConfig: r.triggerConfig, conditions: r.conditions, actions: r.actions }));
      const fit = organizations.filter((o) => !o.alreadyHandled).map((o) => o.name);
      return [fit.length ? `It fits ${fit.length}: ${fit.slice(0, 15).join(', ')}${fit.length > 15 ? ' and more' : ''}.` : 'It fits no client now.'];
    },
  },
  { type: 'automation.delete', label: 'Delete', description: 'Removes the rule and its history.', scope: 'automation.write', target: 'automations', fields: [], sensitive: true, async run(c) { await c.s.automation.remove(c.id); } },
];

// ───────────── Website ─────────────

const site: Command[] = [
  {
    type: 'page.change', label: 'Change', description: 'Title and description in search results. Empty: the written default.', scope: 'website.write', target: 'website-pages',
    fields: [text('title', 'Title', { from: 'title', help: 'At most 70 characters.' }), area('description', 'Description', { from: 'description', help: 'At most 170 characters.' }), text('keywords', 'Keywords', { from: 'keywords' }), yesNo('hidden', 'Hide from search engines', { from: 'hidden' })],
    async run(c) {
      await website(c, (w) => {
        const { title: _t, description: _d, keywords: _k, noindex: _n, ...rest } = w.pages?.[c.id] ?? {};
        const next = { ...rest, ...without({ title: c.p.title, description: c.p.description, keywords: c.p.keywords, noindex: c.p.hidden }) };
        const { [c.id]: _old, ...others } = w.pages ?? {};
        return { ...w, pages: Object.keys(next).length ? { ...others, [c.id]: next } : others };
      });
    },
  },
  { type: 'redirect.add', label: 'Add a redirect', description: 'Sends visitors of an old address to a new one.', scope: 'website.write', target: null, list: 'redirects', fields: [text('from', 'Old address', { ...must, help: 'Starts with /' }), text('to', 'New address', { ...must, help: 'Starts with / or https://' })],
    async run(c) {
      const from = String(c.p.from).trim();
      if (from === String(c.p.to).trim()) throw new BadRequestException('The two addresses are the same.');
      await website(c, (w) => { if (w.redirects?.some((r) => r.from === from)) throw new BadRequestException('There is already a redirect for that address.'); return { ...w, redirects: [...(w.redirects ?? []), { from, to: String(c.p.to) }] }; });
      return { id: from };
    } },
  { type: 'redirect.remove', label: 'Remove', description: 'The old address stops working.', scope: 'website.write', target: 'redirects', fields: [], sensitive: true, async run(c) { await website(c, (w) => ({ ...w, redirects: (w.redirects ?? []).filter((r) => r.from !== c.id) })); } },
  {
    type: 'incident.create', label: 'Report an incident', description: 'Shown on the public status page at once.', scope: 'website.write', target: null, list: 'incidents',
    fields: [text('title', 'Title', must), pick('impact', 'Impact', { ...must, options: options(IMPACTS) }), { ...parts, from: undefined }, area('message', 'What visitors read', must), date('startsAt', 'Starts', { help: 'Empty: now.' }), date('endsAt', 'Planned end', { help: 'For maintenance.' })],
    async run(c) { return { id: (await c.s.status.createIncident({ ...c.u, name: c.person.name }, check(incidentCreate, { ...c.p, components: list(c.p.components) }))).id }; },
  },
  ...([['incident.update', INCIDENT_STATES], ['maintenance.update', MAINTENANCE_STATES]] as const).map(([type, states]): Command => ({
    type, label: 'Post an update', description: 'Shown on the public status page at once.', scope: 'website.write', target: 'incidents', fields: [pick('state', 'Status', { ...must, from: 'state', options: options(states) }), area('message', 'What visitors read'), text('title', 'Title', { ...must, from: 'title' }), parts],
    async run(c) { await c.s.status.updateIncident({ ...c.u, name: c.person.name }, c.id, check(incidentUpdate, { ...c.p, components: list(c.p.components) })); },
  })),
  { type: 'incident.delete', label: 'Delete', description: 'Removes it from the status page and its history.', scope: 'website.write', target: 'incidents', fields: [], sensitive: true, async run(c) { await c.s.status.removeIncident(c.u, c.id); } },
];

// ───────────── System ─────────────

const ROLES = ['OWNER', 'ADMIN', 'SUPPORT', 'VIEWER'];
const permissions = many('permissions', 'What they may do', { from: 'permissions', help: 'Owners may do everything. Empty for a new admin: what the role starts with.', options: PERMISSIONS.map((p) => ({ value: p.key, label: p.label })) });
const system: Command[] = [
  { type: 'settings.registration', label: 'Registration and trials', description: 'Whether companies can register by themselves, and what they start with.', scope: 'settings.write', target: 'settings', fields: [yesNo('registrationOpen', 'Registration open', { from: 'registrationOpen' }), number('trialDays', 'Trial days', { ...must, min: 0, max: 365, from: 'trialDays' }), PLAN({}, 'Default plan')],
    async run(c) { await c.s.admin.saveSettings(c.u, check(admin.settings, { registrationOpen: c.p.registrationOpen, trialDays: c.p.trialDays, defaultPlanCode: (await planCode(c)) ?? null })); } },
  { type: 'settings.support', label: 'Tickets and enquiries', description: 'What clients and visitors can send.', scope: 'settings.write', target: 'settings', fields: [yesNo('ticketsOpen', 'Support tickets', { from: 'ticketsOpen' }), yesNo('enquiriesOpen', 'Contact form on the website', { from: 'enquiriesOpen' }), text('notifyEmail', 'Tell this address about new ones', { from: 'notifyEmail' })],
    async run(c) { await c.s.console.saveSupport(c.person, check(team.support, { ticketsOpen: c.p.ticketsOpen, enquiriesOpen: c.p.enquiriesOpen, notifyEmail: orNull(c.p.notifyEmail) })); } },
  {
    type: 'settings.billing', label: 'Payments and invoices', description: 'How clients pay, and what stands on an invoice. Payment provider keys are set in SampTrek.', scope: 'settings.write', target: 'settings',
    fields: [
      yesNo('onlineEnabled', 'Online payment', { from: 'onlineEnabled' }), yesNo('offlineEnabled', 'Offline payment', { from: 'offlineEnabled' }), many('offlineMethods', 'Offline methods', { from: 'offlineMethods', options: options(OFFLINE_METHODS) }), area('bankDetails', 'Bank details clients see', { from: 'bankDetails' }), text('upiId', 'UPI id clients see', { from: 'upiId' }), area('offlineInstructions', 'How to pay offline', { from: 'offlineInstructions' }),
      text('taxName', 'Name of the tax', { from: 'taxName' }), number('taxPercent', 'Tax in %', { ...must, min: 0, max: 100, from: 'taxPercent' }), text('sellerName', 'Seller', { from: 'sellerName' }), area('sellerAddress', 'Address of the seller', { from: 'sellerAddress' }), text('sellerTaxId', 'Tax number of the seller', { from: 'sellerTaxId' }), text('sellerEmail', 'Email of the seller', { from: 'sellerEmail' }), area('invoiceFooter', 'Last line of an invoice', { from: 'invoiceFooter' }),
    ],
    async run(c) {
      const { onlineEnabled, offlineEnabled, offlineMethods, taxPercent, ...texts } = c.p;
      const keys = ['bankDetails', 'upiId', 'offlineInstructions', 'taxName', 'sellerName', 'sellerAddress', 'sellerTaxId', 'sellerEmail', 'invoiceFooter'];
      await c.s.billing.saveSettings(c.u, check(billing.settings, { ...(onlineEnabled === undefined ? {} : { onlineEnabled }), ...(offlineEnabled === undefined ? {} : { offlineEnabled }), offlineMethods: list(offlineMethods), taxPercent, ...Object.fromEntries(keys.map((k) => [k, orNull(texts[k])])) }));
    },
  },
  {
    type: 'settings.website', label: 'Website identity', description: 'Who publishes the website, and its analytics numbers.', scope: 'website.write', target: 'settings',
    fields: [
      text('siteUrl', 'Website address', { from: 'siteUrl' }), text('orgName', 'Publisher', { from: 'orgName' }), text('orgEmail', 'Email', { from: 'orgEmail' }), text('orgPhone', 'Phone', { from: 'orgPhone' }), area('orgAddress', 'Address', { from: 'orgAddress' }), text('orgCountry', 'Country', { from: 'orgCountry', help: 'Two letters, such as IN.' }),
      text('twitterHandle', 'X account', { from: 'twitterHandle', help: 'Such as @sampledge' }), text('ga4Id', 'Google Analytics', { from: 'ga4Id', help: 'G-…' }), text('gtmId', 'Google Tag Manager', { from: 'gtmId', help: 'GTM-…' }), text('googleVerification', 'Google verification', { from: 'googleVerification' }), text('bingVerification', 'Bing verification', { from: 'bingVerification' }),
    ],
    async run(c) {
      const t = (k: string) => String(c.p[k] ?? '');
      await website(c, (w) => ({ ...w, ...Object.fromEntries(['siteUrl', 'twitterHandle', 'ga4Id', 'gtmId', 'googleVerification', 'bingVerification'].map((k) => [k, t(k)])), organization: { ...w.organization, name: t('orgName'), email: t('orgEmail'), phone: t('orgPhone'), address: t('orgAddress'), country: t('orgCountry') } }));
    },
  },
  { type: 'settings.status', label: 'Public status page', description: 'What the page shows.', scope: 'website.write', target: 'settings', fields: [yesNo('enabled', 'Published', { from: 'enabled' }), text('title', 'Title', { ...must, from: 'title' }), area('intro', 'Text under it', { from: 'intro' }), { ...parts, label: 'Parts it shows' }],
    async run(c) { await c.s.status.saveSettings(c.u, check(statusSettings, { enabled: c.p.enabled, title: c.p.title, intro: c.p.intro ?? '', components: list(c.p.components) })); } },
  {
    type: 'settings.backups', label: 'Backup schedule', description: 'Where backups are kept is set in SampTrek.', scope: 'settings.write', target: 'settings',
    fields: [pick('schedule', 'How often', { ...must, from: 'schedule', options: options(['off', 'daily', 'weekly']) }), number('hour', 'Hour (UTC)', { ...must, min: 0, max: 23, from: 'hour' }), pick('weekday', 'Day, for weekly', { ...must, from: 'weekday', options: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((label, i) => ({ value: String(i), label })) }), number('keep', 'How many to keep', { ...must, min: 1, max: 365, from: 'keep' }), yesNo('notifyOnFailure', 'Email when one fails', { from: 'notifyOnFailure' })],
    async run(c) { await c.s.backups.saveSettings(c.u, check(backupSettings, { ...c.p, weekday: Number(c.p.weekday) })); },
    async warn(c) { return [Number(c.p.keep) < Number(c.before.fields.keep) && 'Older backups above this number are deleted after the next backup.']; },
  },
  { type: 'settings.sampconnect-on', label: 'Turn on for clients', description: 'Clients that have SampConnect can use it again.', scope: 'integrations.write', target: 'settings', fields: [], outside: 'Clients can use SampConnect at once.', async run(c) { await c.s.sampconnect.setEnabled(c.u, true); } },
  { type: 'settings.sampconnect-off', label: 'Turn off for everyone', description: 'Nobody can open SampConnect from SampTrek. Nothing is deleted.', scope: 'integrations.write', target: 'settings', fields: [], sensitive: true, outside: 'SampConnect disappears from SampTrek at once.', async run(c) { await c.s.sampconnect.setEnabled(c.u, false); } },
  { type: 'settings.sampconnect-test', label: 'Test the connection', description: 'Asks SampConnect whether it answers.', scope: 'integrations.write', target: 'settings', fields: [], outside: 'SampConnect is asked at once.', async run(c) { const r = (await c.s.sampconnect.testConnection(c.u)) as { ok?: boolean; message?: string }; return { message: r.message ?? (r.ok ? 'SampConnect answers.' : 'SampConnect does not answer.') }; } },
  { type: 'backup.start', label: 'Back up now', description: 'Runs in the background. The list shows when it is done.', scope: 'settings.write', target: null, list: 'backups', fields: [], outside: 'The backup starts at once.', async run(c) { return { id: (await c.s.backups.start(c.u, 'manual')).id, message: 'The backup has started.' }; } },
  { type: 'backup.verify', label: 'Check', description: 'Reads the whole backup to see that it is complete.', scope: 'settings.write', target: 'backups', fields: [], outside: 'The backup is fetched and read.', async run(c) { return { message: (await c.s.backups.verify(c.u, c.id)).message }; } },
  {
    type: 'admin.invite', label: 'Invite a Console admin', description: 'They get a link by email to choose their own password.', scope: 'admins.write', target: null, list: 'admins', fields: [text('name', 'Name', must), text('email', 'Email', must), pick('role', 'Role', { ...must, options: options(ROLES) }), { ...permissions, from: undefined }], sensitive: true,
    async run(c) {
      const b = check(team.invite, { name: c.p.name, email: c.p.email, role: c.p.role, ...(c.p.permissions ? { permissions: list(c.p.permissions) } : {}) });
      const r = await c.s.console.invite(c.person, b);
      return { id: r.id, message: sent(await c.s.team.support.sendAccessLink(b, r.link.url)) };
    },
  },
  { type: 'admin.change', label: 'Change', description: 'Name, role and what they may do.', scope: 'admins.write', target: 'admins', fields: [text('name', 'Name', { ...must, from: 'name' }), pick('role', 'Role', { ...must, from: 'consoleRole', options: options(ROLES) }), permissions], sensitive: true,
    async run(c) { await c.s.console.updateAdmin(c.person, c.id, check(team.adminUpdate, { name: c.p.name, role: c.p.role, ...(c.p.permissions ? { permissions: list(c.p.permissions) } : {}) })); } },
  { type: 'admin.deactivate', label: 'Deactivate', description: 'Signs them out and closes the Console Admin to them.', scope: 'admins.write', target: 'admins', fields: [], sensitive: true, async run(c) { await c.s.console.updateAdmin(c.person, c.id, { active: false }); } },
  { type: 'admin.activate', label: 'Activate', description: 'They can sign in again.', scope: 'admins.write', target: 'admins', fields: [], async run(c) { await c.s.console.updateAdmin(c.person, c.id, { active: true }); } },
  { type: 'admin.reset', label: 'Reset access', description: 'Their password and two-step sign-in stop working, and they get a new link by email.', scope: 'admins.write', target: 'admins', fields: [], sensitive: true,
    async run(c) { const r = await c.s.console.resetAccess(c.person, c.id); return { message: sent(await c.s.team.support.sendAccessLink(r, r.link.url)) }; } },
];
const sent = (emailed: boolean) => (emailed ? 'The link has been sent by email.' : 'The email with the link could not be sent. Check the email settings, then use Reset access to send a new one.');

export const COMMANDS: Command[] = [...clients, ...revenue, ...support, ...product, ...automation, ...site, ...system];
