/** What SampTrek offers the Master Samp Console, in the shape of its integration contract, version 1 (docs/MASTER_CONSOLE.md). */
import { companyStartUrl, companyUrl } from '../auth/sampledge';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES } from '../super-admin/features';
import { COMMANDS } from './commands';
import { cols } from './rows';

export const MASTER_APP_KEY = 'samptrek';
export const CONNECTION_SCOPE = 'connection';
export const STATS_SCOPE = 'stats.read';
const LAUNCH_SCOPE = 'console.open';
const TRIAL = { readScope: 'trial.read', writeScope: 'trial.write', startScope: 'trial.start' };
const IDENTITY = { readScope: 'identity.read', writeScope: 'identity.write' };
const OIDC = { readScope: 'oidc.read', writeScope: 'oidc.write' };
const PLANS = { readScope: 'plans.read', writeScope: 'plans.write' };
const CONTROLS = { readScope: 'controls.read', writeScope: 'controls.write' };
const EMAIL = { readScope: 'email.read', writeScope: 'email.write' };

const scope = (key: string, label: string, area: string, access: 'read' | 'write') => ({ key, label, area, access });
const SCOPES = [
  scope('clients.read', 'See client organisations, their contact email and their use of SampTrek', 'clients', 'read'),
  scope('registrations.read', 'See registrations waiting for approval, with contact details', 'clients', 'read'),
  scope('clients.write', 'Create, rename, pause and reactivate clients, and answer registrations', 'clients', 'write'),
  scope('subscriptions.write', 'Change the plan, trial, end date and limits of a client, and end a subscription', 'subscriptions', 'write'),
  scope(TRIAL.readScope, 'See what a free trial includes', 'subscriptions', 'read'),
  scope(TRIAL.writeScope, 'Change what a free trial includes', 'subscriptions', 'write'),
  scope(TRIAL.startScope, 'Start a free trial for a visitor of a website', 'clients', 'write'),
  scope('features.write', 'Turn features of a client on or off', 'features', 'write'),
  scope('users.read', 'See people of every client organisation, with their email addresses', 'users', 'read'),
  scope('users.write', 'Block people of clients, sign them out and change what they can use', 'users', 'write'),
  scope(IDENTITY.readScope, 'See who has an account, by Sampledge account or email', 'users', 'read'),
  scope(IDENTITY.writeScope, 'Suspend a person everywhere, and let them in again', 'users', 'write'),
  scope('admins.read', 'See Super Admins and Console admins', 'admins', 'read'),
  scope('admins.write', 'Invite Console admins and change their access', 'admins', 'write'),
  scope(LAUNCH_SCOPE, 'Open the Console Admin, signed in as one of its admins', 'admins', 'write'),
  scope('plans.read', 'See plans and prices', 'plans', 'read'),
  scope('plans.write', 'Create, change and delete plans', 'plans', 'write'),
  scope('features.read', 'See features and how many plans include them', 'features', 'read'),
  scope('billing.read', 'See invoices and payments', 'subscriptions', 'read'),
  scope('billing.write', 'Confirm, turn down and record payments', 'subscriptions', 'write'),
  scope('tickets.read', 'See support tickets', 'tickets', 'read'),
  scope('tickets.write', 'Answer and change support tickets', 'tickets', 'write'),
  scope('enquiries.read', 'See website enquiries, with contact details', 'enquiries', 'read'),
  scope('enquiries.write', 'Change website enquiries', 'enquiries', 'write'),
  scope('integrations.read', 'See integrations of clients and SampConnect, never their keys', 'integrations', 'read'),
  scope('integrations.write', 'Remove an integration of a client, and give or take SampConnect', 'integrations', 'write'),
  scope('marketplace.read', 'See the audience marketplace: rate cards, questions and ready-made audiences', 'settings', 'read'),
  scope('marketplace.write', 'Change the audience marketplace', 'settings', 'write'),
  scope('automation.read', 'See automatic rules and what they did', 'settings', 'read'),
  scope('automation.write', 'Change and run automatic rules', 'settings', 'write'),
  scope('website.read', 'See website texts, redirects and the status page', 'settings', 'read'),
  scope('website.write', 'Change website texts, redirects and the status page', 'settings', 'write'),
  scope('settings.read', 'See settings and backups', 'settings', 'read'),
  scope('settings.write', 'Change settings, start and check backups', 'settings', 'write'),
  scope(CONTROLS.readScope, 'See the switches for the whole of SampTrek', 'settings', 'read'),
  scope(CONTROLS.writeScope, 'Close SampTrek, start maintenance and switch sign-in, access and features for everybody', 'settings', 'write'),
  scope('audit.read', 'See what the SampTrek team changed', 'audit', 'read'),
  scope(STATS_SCOPE, 'See counts', 'stats', 'read'),
  scope(EMAIL.readScope, 'See email settings', 'settings', 'read'),
  scope(EMAIL.writeScope, 'Change email settings and send tests', 'settings', 'write'),
  scope(OIDC.readScope, 'See the sign-in settings and the newest sign-ins', 'settings', 'read'),
  scope(OIDC.writeScope, 'Change the sign-in settings and test them', 'settings', 'write'),
];

/** Read when the server starts; the path is the same from src and from dist. */
const version = (() => {
  try { return (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version?: string }).version ?? 'unknown'; } catch { return 'unknown'; }
})();

/** The pages of the public website (apps/web/lib/site-pages.ts and FEATURE_PAGES in site-content.ts). */
export const PAGES: Record<string, string> = {
  home: 'Home', platform: 'Platform', features: 'Features', pricing: 'Pricing', 'how-it-works': 'How it works', security: 'Security', 'why-samptrek': 'Why SampTrek', about: 'About', login: 'Sign in', register: 'Register',
  'features/research-project-management': 'Research project management', 'features/fieldwork-management': 'Fieldwork management', 'features/survey-fraud-detection': 'Survey fraud detection', 'features/survey-links-redirects': 'Survey links and redirects',
  'features/survey-quota-management': 'Quota management', 'features/sample-vendor-management': 'Sample vendor management', 'features/survey-reconciliation-invoicing': 'Reconciliation and invoicing', 'features/client-vendor-portals': 'Client and vendor portals',
  'features/reports-analytics': 'Reports and analytics', 'features/audience-marketplace': 'Audience marketplace', 'features/team-collaboration': 'Team collaboration', 'features/ai-copilot': 'AI copilot',
};

/** The sections of the Console Admin, under the same headings as its own menu. */
export const LISTS = [
  { resource: 'organisations', label: 'Clients', group: 'Clients', details: true, scope: 'clients.read', columns: cols({ name: ['Organisation'], email: ['Email'], plan: ['Plan'], status: ['Status', 'status'], subscription: ['Subscription', 'status'], endsAt: ['Trial or term ends', 'date'], users: ['Staff', 'number'], projects: ['Projects', 'number'], lastActiveAt: ['Last active', 'date'], createdAt: ['Created', 'date'] }) },
  { resource: 'client-features', label: 'Features of this client', parent: 'organisations', scope: 'clients.read', columns: cols({ name: ['Feature'], group: ['Group'], inPlan: ['In the plan', 'boolean'], web: ['Works on the web', 'boolean'], webRule: ['Web'], phone: ['Works in the phone app', 'boolean'], phoneRule: ['Phone app'] }) },
  { resource: 'registrations', label: 'Registrations', group: 'Clients', description: 'Companies that registered and wait for approval.', scope: 'registrations.read', columns: cols({ name: ['Organisation'], contact: ['Contact'], email: ['Email'], phone: ['Phone'], website: ['Website'], plan: ['Plan asked for'], message: ['Message'], createdAt: ['Registered', 'date'] }) },
  { resource: 'users', label: 'Users', group: 'Clients', scope: 'users.read', columns: cols({ name: ['Name'], email: ['Email'], organisation: ['Organisation'], role: ['Role'], status: ['Status', 'status'], twoStep: ['Two-step sign-in', 'boolean'], phoneApp: ['Phone app', 'boolean'], lastLoginAt: ['Last sign-in', 'date'], createdAt: ['Added', 'date'] }) },
  { resource: 'plans', label: 'Plans', group: 'Revenue', details: true, scope: 'plans.read', columns: cols({ name: ['Plan'], status: ['Status', 'status'], monthly: ['Monthly'], yearly: ['Yearly'], maxUsers: ['Most staff', 'number'], maxProjects: ['Most projects', 'number'], features: ['Features', 'number'], organisations: ['Organisations on it', 'number'] }) },
  { resource: 'invoices', label: 'Invoices and payments', group: 'Revenue', details: true, scope: 'billing.read', columns: cols({ number: ['Number'], client: ['Organisation'], plan: ['Plan'], period: ['Period'], total: ['Total'], status: ['Status', 'status'], paidWith: ['Paid with'], reference: ['Reference'], createdAt: ['Created', 'date'], paidAt: ['Paid', 'date'] }) },
  { resource: 'tickets', label: 'Support tickets', group: 'Support', details: true, scope: 'tickets.read', columns: cols({ ticket: ['Number'], subject: ['Subject'], client: ['Organisation'], raisedBy: ['From'], category: ['Category'], priority: ['Priority'], status: ['Status', 'status'], assignee: ['Assigned to'], createdAt: ['Sent', 'date'], lastMessageAt: ['Last message', 'date'] }) },
  { resource: 'enquiries', label: 'Website enquiries', group: 'Support', details: true, scope: 'enquiries.read', columns: cols({ name: ['Name'], company: ['Company'], email: ['Email'], phone: ['Phone'], country: ['Country'], topic: ['Topic'], message: ['Message'], status: ['Status', 'status'], assignee: ['Assigned to'], createdAt: ['Received', 'date'] }) },
  { resource: 'features', label: 'Features', group: 'Product', description: 'What plans are made of. Change it for everyone on the plan, or for one client on that client\u2019s page.', scope: 'features.read', columns: cols({ name: ['Feature'], group: ['Group'], about: ['What it does'], mobile: ['In the phone app', 'boolean'], plans: ['Active plans with it', 'number'] }) },
  { resource: 'integrations', label: 'Integrations of clients', group: 'Product', description: 'What clients connected themselves. Keys are never shown.', scope: 'integrations.read', columns: cols({ client: ['Organisation'], integration: ['Integration'], status: ['Last test', 'status'], message: ['Message'], lastTestAt: ['Tested', 'date'], updatedAt: ['Changed', 'date'] }) },
  { resource: 'sampconnect', label: 'SampConnect', group: 'Product', description: 'Which clients have SampConnect inside SampTrek.', scope: 'integrations.read', columns: cols({ client: ['Organisation'], status: ['Status', 'status'], staff: ['Staff', 'number'], accounts: ['Accounts ready', 'number'], problem: ['Problem'] }) },
  { resource: 'rate-cards', label: 'Marketplace rate cards', group: 'Marketplace', scope: 'marketplace.read', columns: cols({ version: ['Version', 'number'], label: ['Name'], status: ['Status', 'status'], prices: ['Prices of'], source: ['Made from'], createdAt: ['Added', 'date'], activatedAt: ['Activated', 'date'] }) },
  { resource: 'attributes', label: 'Targeting questions', group: 'Marketplace', description: 'Questions the marketplace offers for choosing an audience.', scope: 'marketplace.read', columns: cols({ name: ['Name'], key: ['Key'], source: ['Panel'], group: ['Group'], answers: ['Answers', 'number'], sensitive: ['Sensitive', 'boolean'], offered: ['Offered', 'status'] }) },
  { resource: 'audiences', label: 'Ready-made audiences', group: 'Marketplace', scope: 'marketplace.read', columns: cols({ name: ['Name'], about: ['About'], audience: ['Audience'], attributes: ['Questions', 'number'], status: ['Status', 'status'], shownTo: ['Shown to'], uses: ['Used by projects', 'number'], updatedAt: ['Changed', 'date'] }) },
  { resource: 'automations', label: 'Automatic rules', group: 'Automation', details: true, scope: 'automation.read', columns: cols({ name: ['Rule'], when: ['When'], days: ['Days', 'number'], does: ['Does'], status: ['Status', 'status'], runs: ['Times it acted', 'number'], lastRunAt: ['Last checked', 'date'] }) },
  { resource: 'automation-runs', label: 'What the rules did', group: 'Automation', description: 'The newest 200.', scope: 'automation.read', columns: cols({ at: ['When', 'date'], rule: ['Rule'], organisation: ['Organisation'], result: ['Result', 'status'] }) },
  { resource: 'website-pages', label: 'Website pages', group: 'Website', description: 'How each page looks in search results. Empty means the written default.', scope: 'website.read', columns: cols({ page: ['Page'], address: ['Address'], title: ['Title'], description: ['Description'], hidden: ['Hidden from search', 'boolean'] }) },
  { resource: 'redirects', label: 'Redirects', group: 'Website', scope: 'website.read', columns: cols({ from: ['Old address'], to: ['New address'] }) },
  { resource: 'incidents', label: 'Incidents and maintenance', group: 'Website', description: 'Shown on the public status page.', details: true, scope: 'website.read', columns: cols({ title: ['Title'], impact: ['Impact'], status: ['Status', 'status'], affects: ['Affects'], startsAt: ['Started', 'date'], endsAt: ['Planned end', 'date'], resolvedAt: ['Solved', 'date'] }) },
  { resource: 'uptime', label: 'Uptime', group: 'Website', description: 'The last 90 days.', scope: 'website.read', columns: cols({ part: ['Part'], about: ['What it is'], status: ['Now', 'status'], uptime: ['Uptime'], downMinutes: ['Minutes down', 'number'] }) },
  { resource: 'settings', label: 'Settings', group: 'System', scope: 'settings.read', columns: cols({ name: ['Settings'], now: ['Now'] }) },
  { resource: 'backups', label: 'Backups', group: 'System', scope: 'settings.read', columns: cols({ name: ['Backup'], status: ['Status', 'status'], startedBy: ['Started by'], sizeMb: ['Size (MB)', 'number'], encrypted: ['Encrypted', 'boolean'], checked: ['Checked', 'status'], startedAt: ['Started', 'date'], problem: ['Problem'] }) },
  { resource: 'admins', label: 'Administrators', group: 'System', scope: 'admins.read', columns: cols({ name: ['Name'], email: ['Email'], role: ['Role'], signsInWith: ['Signs in with'], status: ['Status', 'status'], twoStep: ['Two-step sign-in', 'boolean'], lastLoginAt: ['Last sign-in', 'date'] }) },
  { resource: 'audit', label: 'Audit log', group: 'System', scope: 'audit.read', columns: cols({ at: ['When', 'date'], who: ['Who'], what: ['What'], organisation: ['Organisation'], from: ['Made in'] }) },
] as const;
export type ListKey = (typeof LISTS)[number]['resource'];

/** The scope a request needs, or null for a route that does not exist. A command has the scope of its own type. */
export function scopeOf(method: string, route: string, body?: unknown): string | null {
  if (route === 'commands') return method === 'POST' ? COMMANDS.find((c) => c.type === (body as { type?: unknown } | undefined)?.type)?.scope ?? null : null;
  if (route === 'email') return method === 'GET' ? EMAIL.readScope : EMAIL.writeScope;
  if (route === 'email/test') return EMAIL.writeScope;
  if (route === 'controls') return method === 'GET' ? CONTROLS.readScope : CONTROLS.writeScope;
  if (route === 'trial') return method === 'GET' ? TRIAL.readScope : TRIAL.writeScope;
  if (route === 'trial/start') return TRIAL.startScope;
  if (route === 'identity/find') return IDENTITY.readScope;
  if (route === 'identity/state') return IDENTITY.writeScope;
  if (route === 'oidc') return method === 'GET' ? OIDC.readScope : OIDC.writeScope;
  if (route === 'oidc/test') return OIDC.writeScope;
  if (route === 'plan-catalogue') return method === 'GET' ? PLANS.readScope : PLANS.writeScope;
  if (route === 'launch') return LAUNCH_SCOPE;
  if (route === 'manifest' || route === 'health') return CONNECTION_SCOPE;
  if (route === 'stats') return STATS_SCOPE;
  const [name, id, more] = route.split('/');
  const list = LISTS.find((l) => l.resource === name);
  if (more !== undefined || (id !== undefined && !(list && 'details' in list))) return null;
  return list?.scope ?? null;
}

export const manifest = (environment = process.env.NODE_ENV) => ({
  contract: 1,
  application: { key: MASTER_APP_KEY, name: 'SampTrek', version, environment: environment === 'production' || environment === 'test' ? environment : 'development' },
  modules: FEATURES.map((f) => ({ key: f.key.replace(/[^a-z0-9_.:-]/g, '_'), label: f.label })),
  scopes: SCOPES,
  resources: LISTS,
  commands: COMMANDS.map(({ type, label, description, scope: key, target, list, fields, sensitive }) => ({ type, label, description, scope: key, target, ...(list ? { list } : {}), fields, sensitive: !!sensitive })),
  email: EMAIL,
  controls: CONTROLS,
  trial: TRIAL,
  plans: PLANS,
  oidc: OIDC,
  identity: { ...IDENTITY, startUrl: companyStartUrl(), backchannelUrl: companyUrl('backchannel') },
  launch: { scope: LAUNCH_SCOPE },
});
