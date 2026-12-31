import { hasFeature, type Features } from '@/lib/types';
import type { SectionId } from '@/lib/sections';
import { Radar, ChartNoAxesCombined, Wallet, Briefcase, MessageCircle, CreditCard, Database, PieChart, Crown, Columns3, Activity, Route, MessagesSquare, ListChecks, ClipboardList, LifeBuoy, Sparkles, BarChart3, BookOpenCheck, Users, HandCoins, Building2, FolderKanban, FormInput, Percent, ReceiptText, Trash2, KeyRound, LayoutDashboard, Palette, PlugZap, Boxes, Settings, ShieldCheck, Stamp, ToggleRight, Trophy, Truck, type LucideIcon, PartyPopper } from 'lucide-react';

export type NavGroup = 'Main' | 'Fieldwork' | 'Reports' | 'Finance' | 'Workspace' | 'Admin';
export interface NavItem { href: string; label: string; icon: LucideIcon; group: NavGroup; keywords?: string; editorsOnly?: boolean; adminOnly?: boolean; feature?: string; superAdminOnly?: boolean }

/**
 * Sidebar sections, in order. "Main" follows the order people work in (Dashboard → Clients → Vendors → Projects → Reports)
 * and is shown without a heading; anyone can pin pages above it with the star (Favorites).
 */
export const NAV_GROUPS: NavGroup[] = ['Main', 'Fieldwork', 'Reports', 'Finance', 'Workspace', 'Admin'];
/** Headings shown in the sidebar; null hides the heading. */
export const NAV_GROUP_LABEL: Record<NavGroup, string | null> = { Main: null, Fieldwork: 'Projects & fieldwork', Reports: 'Report', Finance: 'Finance', Workspace: 'Work', Admin: 'Admin' };
/** Icon of each main menu; its pages open under it as a sub menu (feedback 2026-11-18). */
export const NAV_GROUP_ICON: Record<NavGroup, LucideIcon> = { Main: LayoutDashboard, Fieldwork: Radar, Reports: ChartNoAxesCombined, Finance: Wallet, Workspace: Briefcase, Admin: Settings };

export const NAV: NavItem[] = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Main', keywords: 'dashboard home command center overview', feature: 'dashboard' },
  { href: '/clients', label: 'Clients', icon: Building2, group: 'Main', feature: 'clients' },
  { href: '/vendors', label: 'Vendors', icon: Truck, group: 'Main', keywords: 'panels suppliers', feature: 'vendors' },
  { href: '/projects', label: 'Projects', icon: FolderKanban, group: 'Main', keywords: 'manage projects list create new project wizard', feature: 'projects' },
  // One way to create a project (Kunal, 2026-12-31): Projects → Create project. No menu entry of its own.
  { href: '/projects/board', label: 'Project board', icon: Columns3, group: 'Fieldwork', keywords: 'kanban gantt timeline stages pipeline board', feature: 'projects' },
  { href: '/won-bids', label: 'Won bids', icon: Trophy, group: 'Fieldwork', keywords: 'sampbidx bidzo awarded setup project', feature: 'won_bids' },
  { href: '/monitor', label: 'Fieldwork monitor', icon: Activity, group: 'Fieldwork', keywords: 'alerts pace autopilot stalled incidence quality', feature: 'monitor' },
  { href: '/redirect-health', label: 'Redirect health', icon: Route, group: 'Fieldwork', keywords: 'redirects fallback callbacks survey links broken latency errors health', feature: 'redirect_health' },
  { href: '/data-processing', label: 'Data processing', icon: Database, group: 'Fieldwork', keywords: 'data quality cleaning validation pipeline speeders duplicates clean data export reconciliation quota balance', feature: 'data_processing' },
  { href: '/analytics', label: 'Analytics', icon: PieChart, group: 'Fieldwork', keywords: 'crosstab cross tab charts insights results answers analysis deliverables dashboard', feature: 'analytics' },
  // REPORT menu with four reports (feedback 2026-11-23); the older report views stay at /reports.
  { href: '/reports/overall', label: 'Overall report', icon: BarChart3, group: 'Reports', keywords: 'reports overall all projects clients vendors financial statistics observation date range', feature: 'reports' },
  { href: '/reports/client', label: 'Client report', icon: Building2, group: 'Reports', keywords: 'reports client finance observation', feature: 'reports' },
  { href: '/reports/vendor', label: 'Vendor report', icon: Truck, group: 'Reports', keywords: 'reports vendor panel supplier', feature: 'reports' },
  { href: '/reports/conversion', label: 'Conversion report', icon: Percent, group: 'Reports', keywords: 'reports conversion respondents completes approve reject telemetry gate timeline download excel csv', feature: 'reports' },
  { href: '/invoices', label: 'Invoices', icon: ReceiptText, group: 'Finance', keywords: 'billing reconciliation payment finance', feature: 'invoices' },
  { href: '/payables', label: 'Vendor payables', icon: HandCoins, group: 'Finance', keywords: 'bills vendor payments owed finance', feature: 'payables' },
  { href: '/projects/recycle-bin', label: 'Recycle bin', icon: Trash2, group: 'Fieldwork', keywords: 'deleted projects restore delete requests trash bin', editorsOnly: true, feature: 'projects' },
  // Finance has two sub menus: client invoices and vendor payables (feedback 2026-11-23). Exports moved to Admin.
  { href: '/accounting', label: 'Accounting exports', icon: BookOpenCheck, group: 'Admin', keywords: 'zoho books tally quickbooks xero export finance ledger', editorsOnly: true, feature: 'accounting' },
  { href: '/tasks', label: 'Tasks', icon: ListChecks, group: 'Workspace', keywords: 'to do todo reminders assigned overdue', feature: 'tasks' },
  { href: '/chat', label: 'Team chat', icon: MessageCircle, group: 'Workspace', keywords: 'chat message messages talk team internal announcements dm direct group project room updates offline', feature: 'chat' },
  { href: '/requests', label: 'Requests', icon: MessagesSquare, group: 'Workspace', keywords: 'tickets support client vendor portal disputes questions issues', feature: 'requests' },
  { href: '/copilot', label: 'AI copilot', icon: Sparkles, group: 'Workspace', keywords: 'assistant ai gemini voice ask chat summarise report', feature: 'copilot' },
  { href: '/help', label: 'Help', icon: LifeBuoy, group: 'Workspace', keywords: 'help guide how to manual screenshots tutorial faq uid vid questions support' },
  { href: '/portal-access', label: 'Portal access', icon: KeyRound, group: 'Admin', keywords: 'client vendor logins', feature: 'portal_access' },
  { href: '/settings/integrations', label: 'Integrations', icon: PlugZap, group: 'Admin', keywords: 'connect email smtp zoho mail google microsoft sso sign-in gemini claude anthropic openai groq openrouter mistral deepseek ollama ai api key zoho books xero quickbooks tally sampbidx bidzo setup keys', adminOnly: true, feature: 'integrations' },
  { href: '/settings/team', label: 'Team', icon: Users, group: 'Admin', keywords: 'staff users invite people roles deactivate password', adminOnly: true, feature: 'team' },
  { href: '/settings/sampconnect', label: 'SampConnect', icon: MessagesSquare, group: 'Admin', keywords: 'sampconnect chat calls meetings messages turn off people team chat', adminOnly: true },
  { href: '/settings/features', label: 'Features & access', icon: ToggleRight, group: 'Admin', keywords: 'features access permissions plan allow chat who can use turn off hide users roles', adminOnly: true, feature: 'team' },
  { href: '/settings/privacy', label: 'Privacy', icon: ShieldCheck, group: 'Admin', keywords: 'gdpr retention consent erase delete anonymise personal data', adminOnly: true, feature: 'privacy' },
  { href: '/settings/subscription', label: 'Subscription', icon: CreditCard, group: 'Admin', keywords: 'plan billing pay payment renew upgrade invoice receipt razorpay stripe bank transfer upi', adminOnly: true },
  { href: '/settings/branding', label: 'Branding', icon: Stamp, group: 'Admin', keywords: 'white label logo colours domain custom brand name email sender', adminOnly: true, feature: 'branding' },
  { href: '/settings/master-data', label: 'Master data', icon: Boxes, group: 'Admin', keywords: 'master data dropdown options lists categories client vendor categories departments designations document categories target groups languages link variables custom fields add field project managers team members logos statuses', feature: 'settings' },
  { href: '/settings/surveys', label: 'Survey', icon: ClipboardList, group: 'Admin', keywords: 'survey library gate survey audience sets screener questions consumer tobacco b2b decision makers healthcare hcp caregiver demographics', feature: 'settings' },
  { href: '/settings', label: 'Settings', icon: Settings, group: 'Admin', keywords: 'organization redirects domains', feature: 'settings' },
  { href: '/super-admin', label: 'Super Admin', icon: Crown, group: 'Admin', keywords: 'super admin organisations tenants subscriptions plans features mobile app activity automation registrations', superAdminOnly: true },
  { href: '/settings/appearance', label: 'Appearance & themes', icon: Palette, group: 'Admin', keywords: 'appearance theme themes studio colours colors dark light density motion intro welcome background gradient neon glass' },
  { href: '/settings/greetings', label: 'Greetings', icon: PartyPopper, group: 'Admin', keywords: 'greetings greeting welcome cinematic intro birthday anniversary festival diwali holi eid christmas new year achievement milestone announcement appreciation sound', adminOnly: true },
  { href: '/settings/forms', label: 'Form gallery', icon: FormInput, group: 'Admin', keywords: 'smart forms controls components date picker select design system', superAdminOnly: true },
];

/**
 * One navigation config for the whole app (docs/NAVIGATION.md). The sidebar, the phone drawer, icon-only
 * mode, menu search, Ctrl K search, favourites, recently visited pages, breadcrumbs, the header title
 * and the page's feature gate all read NAV and NAV_SECTIONS. Pages never keep menu logic of their own.
 */
export interface NavSection {
  /** Colour set (lib/sections.ts, app/experience.css). */
  colour: SectionId;
  /** Hover and entry animation of the section's icons (app/nav.css): each section moves its own way. */
  motion: 'lift' | 'pulse' | 'bars' | 'flip' | 'wiggle' | 'spin';
  /** One line under the heading in menu search and the breadcrumb tooltip. */
  blurb: string;
}
export const NAV_SECTIONS: Record<NavGroup, NavSection> = {
  Main: { colour: 'dashboard', motion: 'lift', blurb: 'Dashboard, clients, vendors and projects' },
  Fieldwork: { colour: 'projects', motion: 'pulse', blurb: 'Live projects, traffic, quality and data' },
  Reports: { colour: 'reports', motion: 'bars', blurb: 'Overall, client, vendor and conversion reports' },
  Finance: { colour: 'finance', motion: 'flip', blurb: 'Client invoices and vendor payables' },
  Workspace: { colour: 'workspace', motion: 'wiggle', blurb: 'Tasks, chat, requests, copilot and help' },
  Admin: { colour: 'admin', motion: 'spin', blurb: 'Team, access, integrations and settings' },
};

/** The one menu entry a page belongs to: the longest matching address, so two entries are never lit together. */
export function activeItem(pathname: string, items: NavItem[] = NAV): NavItem | undefined {
  let best: NavItem | undefined;
  for (const n of items) if (isActive(pathname, n.href) && (!best || n.href.length > best.href.length)) best = n;
  return best;
}

export interface Crumb { label: string; href?: string }
const DETAIL_LABEL: Record<string, string> = { new: 'New', templates: 'Templates', edit: 'Edit' };
/** Breadcrumbs from the config: section › page › detail (for example Main › Clients › Client details). */
export function breadcrumbsFor(pathname: string, items: NavItem[] = NAV): Crumb[] {
  const item = activeItem(pathname, items);
  if (!item) return [];
  const crumbs: Crumb[] = [{ label: NAV_GROUP_LABEL[item.group] ?? 'Home', href: item.group === 'Main' ? '/' : undefined }, { label: item.label, href: item.href }];
  if (item.href === '/') crumbs.shift();
  const rest = pathname.slice(item.href.length).split('/').filter(Boolean);
  if (rest.length) {
    const singular = item.label.replace(/ies$/, 'y').replace(/s$/, '');
    crumbs.push({ label: DETAIL_LABEL[rest[0]] ?? `${singular} details` });
  }
  return crumbs;
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD');
/** Menu search: label first, then section name and keywords. Searches only what this person may see. */
export function searchNav(query: string, items: NavItem[]): NavItem[] {
  const q = fold(query.trim());
  if (!q) return [];
  const scored = items.map((n) => {
    const label = fold(n.label);
    const s = label === q ? 5 : label.startsWith(q) ? 4 : label.split(/[\s&]+/).some((w) => w.startsWith(q)) ? 3 : label.includes(q) ? 2
      : fold(`${NAV_GROUP_LABEL[n.group] ?? ''} ${n.keywords ?? ''}`).includes(q) ? 1 : 0;
    return { n, s };
  });
  return scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.n);
}

export function isActive(pathname: string, href: string) {
  if (href === '/') return pathname === '/';
  if (href === '/projects') return pathname === '/projects' || (pathname.startsWith('/projects/') && !pathname.startsWith('/projects/new') && !pathname.startsWith('/projects/board') && !pathname.startsWith('/projects/recycle-bin'));
  if (href === '/settings') return pathname === '/settings';
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Bids live in SampBidx; SampTrek links there when the URL is set (Settings → Integrations, or the build env). */
// NEXT_PUBLIC_BIDZO_URL is the old name (from when SampBidx was called Bidzo) and still works.
export const SAMPBIDX_URL = process.env.NEXT_PUBLIC_SAMPBIDX_URL || process.env.NEXT_PUBLIC_BIDZO_URL || '';
export const sampbidxUrl = (me: { links?: { sampbidxUrl?: string | null; bidzoUrl?: string | null } } | null) =>
  (me?.links?.sampbidxUrl || me?.links?.bidzoUrl || SAMPBIDX_URL).replace(/\/$/, '');

/** Items this person may see: by role, and by the features the Super Admin gave them (docs/SUPER_ADMIN.md). */
export const visibleNav = (role: string | undefined, features?: Features) =>
  NAV.filter((n) =>
    (!n.editorsOnly || role === 'ADMIN' || role === 'PROJECT_MANAGER') && (!n.adminOnly || role === 'ADMIN') &&
    (n.superAdminOnly ? !!features?.superAdmin : hasFeature({ features }, n.feature)));

/**
 * Recently visited pages, for Ctrl K search: menu pages only (never a project, client or vendor name),
 * kept in this browser for each signed-in person. Shown only if the person may still see the page.
 */
const recentKey = (userId: string) => `samptrek:recent-pages:${userId}`;
export function readRecent(userId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(recentKey(userId)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
export function recordRecent(userId: string, href: string) {
  try {
    localStorage.setItem(recentKey(userId), JSON.stringify([href, ...readRecent(userId).filter((h) => h !== href)].slice(0, 6)));
  } catch { /* private window */ }
}
