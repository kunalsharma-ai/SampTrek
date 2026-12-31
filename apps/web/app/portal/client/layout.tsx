import { ModuleSkin } from '@/components/dash/module-skin';

/** The client portal wears the lounge design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="lounge">{children}</ModuleSkin>;
}
