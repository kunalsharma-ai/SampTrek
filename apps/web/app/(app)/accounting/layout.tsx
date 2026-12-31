import { ModuleSkin } from '@/components/dash/module-skin';

/** Accounting wears the vault design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="vault">{children}</ModuleSkin>;
}
