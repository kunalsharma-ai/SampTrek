import { ModuleSkin } from '@/components/dash/module-skin';

/** Reports wear the ledger design (docs/DASHBOARD_DESIGNS.md). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <ModuleSkin name="ledger">{children}</ModuleSkin>;
}
