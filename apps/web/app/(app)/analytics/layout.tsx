import { ModuleSkin } from '@/components/dash/module-skin';

/** Analytics wears the research-paper design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="research">{children}</ModuleSkin>;
}
