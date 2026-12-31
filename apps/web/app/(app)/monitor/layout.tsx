import { ModuleSkin } from '@/components/dash/module-skin';

/** The fieldwork monitor wears the control-room design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="control">{children}</ModuleSkin>;
}
