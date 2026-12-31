'use client';
import type { ReactNode } from 'react';
import '@/app/dash.css';

/**
 * Gives a module dashboard its own visual personality without touching its data or logic (docs/DASHBOARD_DESIGNS.md).
 * Each skin restyles that page's header, cards and KPI tiles differently in app/dash.css:
 *   research  = Analytics: editorial research paper, ink blue and coral, ruled lines, serif titles
 *   control   = Fieldwork monitor: dark control room, radar sweep, glowing status edges, green and cyan
 *   ledger    = Reports: ledger book, deep green and brass, column rules
 *   signal    = Redirect health: signal lines, sky and violet
 *   vault     = Accounting: vault steel and gold
 *   console   = Super Admin: platform console, graphite and lime, corner brackets, monospaced labels
 *   partner   = Vendor portal: sunrise orange and rose, big soft cards
 *   lounge    = Client portal: calm sky and lavender, frosted cards
 *   stage     = Live client dashboard link: presentation stage, large numbers, indigo and teal
 */
export type Skin = 'research' | 'control' | 'ledger' | 'signal' | 'vault' | 'console' | 'partner' | 'lounge' | 'stage';
export function ModuleSkin({ name, children }: { name: Skin; children: ReactNode }) {
  return <div className={`dz dm dm-${name}`}>{children}</div>;
}
