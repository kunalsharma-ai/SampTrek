/**
 * Visual identity of each part of SampTrek (docs/EXPERIENCE_REDESIGN.md).
 *
 * Every page belongs to one section. The section gives the page its two colours (CSS variables
 * --sec-a / --sec-b, set in app/experience.css from the `data-section` attribute), the icon in its
 * header, its 3D illustration and its menu colour. Colours are chosen so white text and icons on a
 * gradient of the two stay at or above 4.5:1 contrast.
 */
export type SectionId =
  | 'dashboard' | 'clients' | 'vendors' | 'projects' | 'fieldwork' | 'reports' | 'finance'
  | 'workspace' | 'help' | 'admin' | 'appearance' | 'account';

export interface SectionInfo { id: SectionId; label: string; tagline: string }

export const SECTIONS: Record<SectionId, SectionInfo> = {
  dashboard: { id: 'dashboard', label: 'Command centre', tagline: 'Everything that matters, at a glance' },
  clients: { id: 'clients', label: 'Clients', tagline: 'The companies you deliver research for' },
  vendors: { id: 'vendors', label: 'Vendors', tagline: 'Your panel and sample partners' },
  projects: { id: 'projects', label: 'Projects', tagline: 'From won bid to closed and invoiced' },
  fieldwork: { id: 'fieldwork', label: 'Fieldwork', tagline: 'Live traffic, quality and data' },
  reports: { id: 'reports', label: 'Reports', tagline: 'Numbers you can act on' },
  finance: { id: 'finance', label: 'Finance', tagline: 'Invoices, payables and margins' },
  workspace: { id: 'workspace', label: 'Workspace', tagline: 'Tasks, chat and your AI copilot' },
  help: { id: 'help', label: 'Help & Support', tagline: 'Guides, answers and support' },
  admin: { id: 'admin', label: 'Admin', tagline: 'Your organisation, team and integrations' },
  appearance: { id: 'appearance', label: 'Appearance', tagline: 'Make SampTrek yours' },
  account: { id: 'account', label: 'Account', tagline: 'Your sign-in and security' },
};

const FIELDWORK = ['/monitor', '/redirect-health', '/data-processing', '/analytics', '/won-bids'];
const FINANCE = ['/invoices', '/payables', '/accounting'];
const WORKSPACE = ['/tasks', '/chat', '/requests', '/copilot'];

/** The section a page belongs to, from its address. */
export function sectionOf(pathname: string): SectionId {
  const p = pathname.split('?')[0];
  const under = (list: string[]) => list.some((h) => p === h || p.startsWith(`${h}/`));
  if (p === '/') return 'dashboard';
  if (under(['/clients', '/portal/client'])) return 'clients';
  if (under(['/portal/vendor'])) return 'vendors';
  if (under(['/portal'])) return 'projects';
  if (under(['/vendors'])) return 'vendors';
  if (under(['/projects'])) return 'projects';
  if (under(FIELDWORK)) return 'fieldwork';
  if (under(['/reports'])) return 'reports';
  if (under(FINANCE)) return 'finance';
  if (under(WORKSPACE)) return 'workspace';
  if (under(['/help', '/support'])) return 'help';
  if (under(['/settings/appearance'])) return 'appearance';
  if (under(['/account'])) return 'account';
  return 'admin';
}
