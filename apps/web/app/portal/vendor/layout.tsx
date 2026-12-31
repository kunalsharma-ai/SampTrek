import { ModuleSkin } from '@/components/dash/module-skin';

/** The vendor portal wears the partner-desk design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="partner">{children}</ModuleSkin>;
}
