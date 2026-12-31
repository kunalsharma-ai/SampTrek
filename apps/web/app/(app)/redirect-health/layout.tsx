import { ModuleSkin } from '@/components/dash/module-skin';

/** Redirect health wears the signal design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="signal">{children}</ModuleSkin>;
}
