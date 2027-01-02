/** What SampTrek offers the Master Samp Console, in the shape of its integration contract, version 1 (docs/MASTER_CONSOLE.md). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FEATURES } from '../super-admin/features';

export const MASTER_APP_KEY = 'samptrek';
export const CONNECTION_SCOPE = 'connection';
export const STATS_SCOPE = 'stats.read';
const LAUNCH_SCOPE = 'console.open';
const OIDC = { readScope: 'oidc.read', writeScope: 'oidc.write' };
const EMAIL = { readScope: 'email.read', writeScope: 'email.write' };

const SCOPES = [
  { key: 'clients.read', label: 'See client organisations', area: 'clients', access: 'read' },
  { key: 'registrations.read', label: 'See registrations waiting for approval, with contact details', area: 'clients', access: 'read' },
  { key: 'users.read', label: 'See people of every client organisation, with their email addresses', area: 'users', access: 'read' },
  { key: 'admins.read', label: 'See Super Admins and Console admins', area: 'admins', access: 'read' },
  { key: LAUNCH_SCOPE, label: 'Open the Console Admin, signed in as one of its admins', area: 'admins', access: 'write' },
  { key: 'plans.read', label: 'See plans and prices', area: 'plans', access: 'read' },
  { key: 'features.read', label: 'See features and how many plans include them', area: 'features', access: 'read' },
  { key: 'tickets.read', label: 'See support tickets', area: 'tickets', access: 'read' },
  { key: 'enquiries.read', label: 'See website enquiries, with contact details', area: 'enquiries', access: 'read' },
  { key: 'audit.read', label: 'See what the SampTrek team changed', area: 'audit', access: 'read' },
  { key: STATS_SCOPE, label: 'See counts', area: 'stats', access: 'read' },
  { key: EMAIL.readScope, label: 'See email settings', area: 'settings', access: 'read' },
  { key: EMAIL.writeScope, label: 'Change email settings and send tests', area: 'settings', access: 'write' },
  { key: OIDC.readScope, label: 'See OIDC sign-in settings and the newest sign-ins', area: 'settings', access: 'read' },
  { key: OIDC.writeScope, label: 'Change OIDC sign-in settings and test them', area: 'settings', access: 'write' },
];

/** Read when the server starts; the path is the same from src and from dist. */
const version = (() => {
  try { return (JSON.parse(readFileSync(join(__dirname, '../../package.json'), 'utf8')) as { version?: string }).version ?? 'unknown'; } catch { return 'unknown'; }
})();

type Kind = 'text' | 'number' | 'date' | 'status' | 'boolean';
const cols = (c: Record<string, [label: string, kind?: Kind]>) => Object.entries(c).map(([key, [label, kind = 'text']]) => ({ key, label, kind }));
export const LISTS = [
  { resource: 'organisations', label: 'Clients', scope: 'clients.read', columns: cols({ name: ['Organisation'], plan: ['Plan'], status: ['Status', 'status'], subscription: ['Subscription', 'status'], endsAt: ['Trial or term ends', 'date'], users: ['Staff', 'number'], projects: ['Projects', 'number'], lastActiveAt: ['Last active', 'date'], createdAt: ['Created', 'date'] }) },
  { resource: 'registrations', label: 'Registrations', scope: 'registrations.read', columns: cols({ name: ['Organisation'], contact: ['Contact'], email: ['Email'], phone: ['Phone'], website: ['Website'], plan: ['Plan asked for'], message: ['Message'], createdAt: ['Registered', 'date'] }) },
  { resource: 'users', label: 'Users', scope: 'users.read', columns: cols({ name: ['Name'], email: ['Email'], organisation: ['Organisation'], role: ['Role'], status: ['Status', 'status'], twoStep: ['Two-step sign-in', 'boolean'], lastLoginAt: ['Last sign-in', 'date'], createdAt: ['Added', 'date'] }) },
  { resource: 'admins', label: 'Administrators', scope: 'admins.read', columns: cols({ name: ['Name'], email: ['Email'], role: ['Role'], signsInWith: ['Signs in with'], status: ['Status', 'status'], twoStep: ['Two-step sign-in', 'boolean'], lastLoginAt: ['Last sign-in', 'date'] }) },
  { resource: 'plans', label: 'Plans', scope: 'plans.read', columns: cols({ name: ['Plan'], status: ['Status', 'status'], monthly: ['Monthly'], yearly: ['Yearly'], maxUsers: ['Most staff', 'number'], maxProjects: ['Most projects', 'number'], features: ['Features', 'number'], organisations: ['Organisations on it', 'number'] }) },
  { resource: 'features', label: 'Features', scope: 'features.read', columns: cols({ name: ['Feature'], group: ['Group'], about: ['What it does'], mobile: ['In the phone app', 'boolean'], plans: ['Active plans with it', 'number'] }) },
  { resource: 'tickets', label: 'Support tickets', scope: 'tickets.read', columns: cols({ ticket: ['Number'], subject: ['Subject'], client: ['Organisation'], raisedBy: ['From'], category: ['Category'], priority: ['Priority'], status: ['Status', 'status'], assignee: ['Assigned to'], createdAt: ['Sent', 'date'], lastMessageAt: ['Last message', 'date'] }) },
  { resource: 'enquiries', label: 'Website enquiries', scope: 'enquiries.read', columns: cols({ name: ['Name'], company: ['Company'], email: ['Email'], phone: ['Phone'], country: ['Country'], topic: ['Topic'], message: ['Message'], status: ['Status', 'status'], assignee: ['Assigned to'], createdAt: ['Received', 'date'] }) },
  { resource: 'audit', label: 'Audit log', scope: 'audit.read', columns: cols({ at: ['When', 'date'], who: ['Who'], what: ['What'], organisation: ['Organisation'], from: ['Made in'] }) },
] as const;
export type ListKey = (typeof LISTS)[number]['resource'];

/** The scope a request needs, or null for a route that does not exist. */
export function scopeOf(method: string, route: string): string | null {
  if (route === 'email') return method === 'GET' ? EMAIL.readScope : EMAIL.writeScope;
  if (route === 'email/test') return EMAIL.writeScope;
  if (route === 'oidc') return method === 'GET' ? OIDC.readScope : OIDC.writeScope;
  if (route === 'oidc/test') return OIDC.writeScope;
  if (route === 'launch') return LAUNCH_SCOPE;
  if (route === 'manifest' || route === 'health') return CONNECTION_SCOPE;
  if (route === 'stats') return STATS_SCOPE;
  return LISTS.find((l) => l.resource === route)?.scope ?? null;
}

export const manifest = (environment = process.env.NODE_ENV) => ({
  contract: 1,
  application: { key: MASTER_APP_KEY, name: 'SampTrek', version, environment: environment === 'production' || environment === 'test' ? environment : 'development' },
  modules: FEATURES.map((f) => ({ key: f.key.replace(/[^a-z0-9_.:-]/g, '_'), label: f.label })),
  scopes: SCOPES,
  resources: LISTS,
  commands: [],
  email: EMAIL,
  oidc: OIDC,
  launch: { scope: LAUNCH_SCOPE },
});
