import { Activity, Bot, Building2, CreditCard, DatabaseBackup, Gauge, Globe2, Headset, Layers, type LucideIcon, Mailbox, MessagesSquare, PlugZap, RadioTower, Settings2, ShieldCheck, Store, UserPlus } from 'lucide-react';

export interface ConsoleNavItem {
  href: string; label: string; icon: LucideIcon;
  /** What a person needs to open it, and to change something there. 'owner' = Owners only. */
  view: string; manage?: string;
}
export const CONSOLE_NAV: { group: string; items: ConsoleNavItem[] }[] = [
  { group: 'Home', items: [{ href: '/console', label: 'Overview', icon: Gauge, view: 'any' }] },
  { group: 'Clients', items: [
    { href: '/console/organizations', label: 'Organisations', icon: Building2, view: 'clients.view' },
    { href: '/console/registrations', label: 'Registrations', icon: UserPlus, view: 'clients.view', manage: 'clients.manage' },
    { href: '/console/activity', label: 'Activity', icon: Activity, view: 'audit.view' },
  ] },
  { group: 'Support', items: [
    { href: '/console/tickets', label: 'Support tickets', icon: Headset, view: 'tickets.view', manage: 'tickets.manage' },
    { href: '/console/enquiries', label: 'Website enquiries', icon: Mailbox, view: 'enquiries.view', manage: 'enquiries.manage' },
  ] },
  { group: 'Plans', items: [
    { href: '/console/plans', label: 'Plans and features', icon: Layers, view: 'plans.view', manage: 'plans.manage' },
    { href: '/console/billing', label: 'Billing', icon: CreditCard, view: 'billing.view', manage: 'billing.manage' },
    { href: '/console/marketplace', label: 'Marketplace', icon: Store, view: 'marketplace.view', manage: 'marketplace.manage' },
  ] },
  { group: 'Platform', items: [
    { href: '/console/integrations', label: 'Integrations', icon: PlugZap, view: 'integrations.view' },
    { href: '/console/sampconnect', label: 'SampConnect', icon: MessagesSquare, view: 'integrations.view', manage: 'integrations.manage' },
    { href: '/console/automation', label: 'Automation', icon: Bot, view: 'automation.view', manage: 'automation.manage' },
    { href: '/console/website', label: 'Website & SEO', icon: Globe2, view: 'website.view', manage: 'website.manage' },
    { href: '/console/status', label: 'Status page', icon: RadioTower, view: 'website.view', manage: 'website.manage' },
    { href: '/console/backups', label: 'Backups', icon: DatabaseBackup, view: 'owner' },
  ] },
  { group: 'Administration', items: [
    { href: '/console/admins', label: 'Admins & permissions', icon: ShieldCheck, view: 'owner' },
    { href: '/console/settings', label: 'Settings', icon: Settings2, view: 'settings.manage' },
  ] },
];
const ITEMS = CONSOLE_NAV.flatMap((g) => g.items);
/** The menu entry a page belongs to: the longest address that matches. */
export const consoleItemFor = (path: string) => ITEMS.filter((i) => path === i.href || (i.href !== '/console' && path.startsWith(`${i.href}/`))).sort((a, b) => b.href.length - a.href.length)[0];
