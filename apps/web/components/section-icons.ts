import { BarChart3, Building2, FolderKanban, LayoutDashboard, LifeBuoy, MessagesSquare, Palette, Radar, ReceiptText, Settings, ShieldCheck, Truck, type LucideIcon } from 'lucide-react';
import type { SectionId } from '@/lib/sections';

/** Header icon of each section (lib/sections.ts). */
export const SECTION_ICON: Record<SectionId, LucideIcon> = {
  dashboard: LayoutDashboard,
  clients: Building2,
  vendors: Truck,
  projects: FolderKanban,
  fieldwork: Radar,
  reports: BarChart3,
  finance: ReceiptText,
  workspace: MessagesSquare,
  help: LifeBuoy,
  admin: Settings,
  appearance: Palette,
  account: ShieldCheck,
};
