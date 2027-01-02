import { ConsoleRole } from '@prisma/client';

/** What a console admin can be allowed to do (docs/CONSOLE_ADMIN.md). Console admins, sign-in rules and backups are for Owners only. */
export const PERMISSIONS = [
  { key: 'clients.view', label: 'See client organisations', group: 'Clients' },
  { key: 'clients.manage', label: 'Add, approve, rename, pause and reactivate clients', group: 'Clients' },
  { key: 'subscriptions.manage', label: 'Change subscriptions, trials and limits', group: 'Clients' },
  { key: 'features.manage', label: 'Switch features on or off for a client', group: 'Clients' },
  { key: 'users.view', label: 'See the people in a client organisation', group: 'People' },
  { key: 'users.manage', label: 'Deactivate people, sign them out and change their access', group: 'People' },
  { key: 'plans.view', label: 'See plans and prices', group: 'Plans' },
  { key: 'plans.manage', label: 'Create and change plans', group: 'Plans' },
  { key: 'billing.view', label: 'See invoices and payments', group: 'Plans' },
  { key: 'billing.manage', label: 'Record, confirm and cancel payments', group: 'Plans' },
  { key: 'tickets.view', label: 'Read support tickets', group: 'Support' },
  { key: 'tickets.manage', label: 'Answer and assign support tickets', group: 'Support' },
  { key: 'enquiries.view', label: 'Read website enquiries', group: 'Support' },
  { key: 'enquiries.manage', label: 'Update and assign website enquiries', group: 'Support' },
  { key: 'integrations.view', label: 'See integrations and SampConnect', group: 'Platform' },
  { key: 'integrations.manage', label: 'Change SampConnect and remove a client’s integration', group: 'Platform' },
  { key: 'marketplace.view', label: 'See the Marketplace', group: 'Platform' },
  { key: 'marketplace.manage', label: 'Change the Marketplace catalogue and rates', group: 'Platform' },
  { key: 'automation.view', label: 'See automation rules and runs', group: 'Platform' },
  { key: 'automation.manage', label: 'Change and run automation rules', group: 'Platform' },
  { key: 'website.view', label: 'See website, SEO and status page settings', group: 'Platform' },
  { key: 'website.manage', label: 'Change website, SEO and status page settings', group: 'Platform' },
  { key: 'audit.view', label: 'See activity of every organisation', group: 'Administration' },
  { key: 'settings.manage', label: 'Change registration, trial, support and email settings', group: 'Administration' },
] as const;
export type Permission = (typeof PERMISSIONS)[number]['key'];
export const PERMISSION_KEYS = PERMISSIONS.map((p) => p.key) as Permission[];

/** What a role starts with. An Owner can then tick or untick single permissions for each person. */
export const ROLE_DEFAULTS: Record<ConsoleRole, Permission[]> = {
  OWNER: PERMISSION_KEYS,
  ADMIN: PERMISSION_KEYS,
  SUPPORT: ['clients.view', 'plans.view', 'users.view', 'tickets.view', 'tickets.manage', 'enquiries.view', 'enquiries.manage'],
  VIEWER: PERMISSION_KEYS.filter((k) => k.endsWith('.view')),
};

/** Changing something needs seeing it, and a screen brings along the lists it picks from. */
const NEEDS: Partial<Record<Permission, Permission[]>> = {
  'clients.manage': ['clients.view', 'plans.view'], 'subscriptions.manage': ['clients.view', 'plans.view'], 'features.manage': ['clients.view'],
  'users.view': ['clients.view'], 'users.manage': ['users.view', 'clients.view'], 'plans.manage': ['plans.view'], 'billing.view': ['clients.view', 'plans.view'], 'billing.manage': ['billing.view', 'clients.view', 'plans.view'],
  'integrations.manage': ['integrations.view'], 'marketplace.view': ['clients.view', 'plans.view'], 'marketplace.manage': ['marketplace.view', 'clients.view', 'plans.view'],
  'automation.view': ['plans.view'], 'automation.manage': ['automation.view', 'plans.view'], 'audit.view': ['clients.view'], 'website.manage': ['website.view'], 'tickets.manage': ['tickets.view'], 'enquiries.manage': ['enquiries.view'],
};
export const withNeeded = (keys: Permission[]): Permission[] => PERMISSION_KEYS.filter((k) => keys.includes(k) || keys.some((x) => NEEDS[x]?.includes(k)));

export const permissionsOf = (a: { role: ConsoleRole; permissions: string[] }): Permission[] => (a.role === 'OWNER' ? PERMISSION_KEYS : PERMISSION_KEYS.filter((k) => a.permissions.includes(k)));

type Need = Permission | 'any' | 'owner' | 'superAdmin';
/**
 * The Super Admin routes (without super-admin/) the console opens, and what each needs. First match wins; a route that
 * matches nothing is for Owners, so a new one is never open to everyone by accident.
 */
const RULES: [RegExp, { read: Need; write: Need }][] = [
  [/^organizations\/:id\/observe$|^observe\//, { read: 'superAdmin', write: 'superAdmin' }],
  [/^console(\/|$)/, { read: 'superAdmin', write: 'superAdmin' }],
  [/^catalog$/, { read: 'any', write: 'owner' }],
  [/^settings$/, { read: 'any', write: 'settings.manage' }],
  [/^plans(\/|$)/, { read: 'plans.view', write: 'plans.manage' }],
  [/^organizations\/:id\/subscription$/, { read: 'clients.view', write: 'subscriptions.manage' }],
  [/^organizations\/:id\/features$/, { read: 'clients.view', write: 'features.manage' }],
  [/^organizations\/:id\/users$/, { read: 'users.view', write: 'users.manage' }],
  [/^organizations\/:id\/integrations\//, { read: 'integrations.view', write: 'integrations.manage' }],
  [/^organizations(\/:id(\/(traffic|approve|reject))?)?$/, { read: 'clients.view', write: 'clients.manage' }],
  [/^users\/:id(\/sign-out)?$/, { read: 'users.view', write: 'users.manage' }],
  [/^activity$/, { read: 'audit.view', write: 'owner' }],
  [/^(integrations|sampconnect)(\/|$)/, { read: 'integrations.view', write: 'integrations.manage' }],
  [/^billing(\/|$)/, { read: 'billing.view', write: 'billing.manage' }],
  [/^marketplace(\/|$)/, { read: 'marketplace.view', write: 'marketplace.manage' }],
  [/^automations(\/|$)/, { read: 'automation.view', write: 'automation.manage' }],
  [/^(website|status)(\/|$)/, { read: 'website.view', write: 'website.manage' }],
];
/** `path` is the Express route pattern, e.g. /api/v1/super-admin/plans/:id. */
export function needForRoute(method: string, path: string): Need {
  const p = path.replace(/^\/?(api\/v1\/)?super-admin\/?/, '').replace(/\/$/, '');
  const rule = RULES.find(([re]) => re.test(p))?.[1];
  return rule ? (['GET', 'HEAD'].includes(method.toUpperCase()) ? rule.read : rule.write) : 'owner';
}
