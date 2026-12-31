import { ModuleSkin } from '@/components/dash/module-skin';

/** The live client dashboard link wears the stage design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="stage">{children}</ModuleSkin>;
}
