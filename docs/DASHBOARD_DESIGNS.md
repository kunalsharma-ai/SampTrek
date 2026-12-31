# Dashboard designs

Kunal, 2026-12-31: every dashboard must look different and be built for its own purpose. No single template, no
flat solid colours, every number from real records, no overlapping. Share the technical parts (charts, filters,
type, data loading) but give each dashboard its own layout, colours and way of presenting.

## How it is built

- **Shared kit**: `apps/web/components/dash/kit.tsx` holds chart and control pieces only: `Dial` (half-circle
  score with needle), `MiniRing`, `Meter`, `Bullet` (target vs delivered), `WindowStrip` (field window with today),
  `MonthBars`, `Split`, `Spark`, `FilterBar`, `Heading`, `EmptyState`, `MoneyChip`, `Country`. Inline SVG, no chart
  library. Each draws once when it reaches the screen (`useSeen`) and holds still for reduced motion and
  Motion: Essential.
- **Styles**: `apps/web/app/dash.css`. Kit pieces are `.dk-*`. Each dashboard has its own block (`.dz-client`,
  `.dz-vendor`, `.dz-project`, `.dz-home`) with its own palette (`--za`, `--zb`, `--zc`) and layout classes.
  Surfaces mix the palette into the theme's panel colour, so light and dark themes both work.
- **Module skins**: `apps/web/components/dash/module-skin.tsx` gives module dashboards a personality without
  touching their data. A route `layout.tsx` wraps each module page; the skin restyles its header stage, cards and
  KPI tiles.
- The Aurora / Orbit / Pulse switch (Kunal's earlier choice, saved per user) stays. On these dashboards it only
  changes the moving layer behind the header; layout and colours belong to the dashboard.

## Audit: dashboards in SampTrek

| Dashboard | Where | Design |
|---|---|---|
| Home (main) | `/` (`components/story/home-story.tsx`, plus the existing command hero, overview and detailed panels) | **Command deck**: bento grid, indigo / pink / sky. Business pulse dial, counters with sparklines, projects race, deadline clock, status tiles, 12-week traffic, funnel, share donuts, leader boards, milestones. |
| Client detail | `/clients/[id]` | **Atelier**: editorial relationship profile, teal / emerald / gold. Serif name, relationship health card, clickable business ledger, money journey (draft → sent → overdue → paid), filterable portfolio tiles with field windows, payment history with monthly bars, follow-ups, conversations, month-by-month timeline, vendor bubbles, people, documents, quality, security. |
| Vendor detail | `/vendors/[id]` (Dashboard tab) | **Scorecard**: dark sticky profile rail + performance cockpit, amber / coral / indigo. Performance dial with six real sub-measures, assignment strip that filters the delivery list, bullet bars per project, bills split and monthly payouts, rate card by market, clients served, deadlines, compliance checklist, conversations, protections. |
| Project detail | `/projects/[id]` (Dashboard tab) | **Mission control**: timeline-led, violet / cyan / lime. Flight path (stages, field window on a date axis, today, milestone markers) with a health call and reasons, six cockpit rings, market columns, budget / earned / cost / profit per currency, vendor lanes, team workload, task Gantt, milestones, trend, funnel, outcomes, quality, security. |
| Analytics | `/analytics` | Skin **research**: research paper, ink blue and coral, ruled lines, serif titles. |
| Fieldwork monitor | `/monitor` | Skin **control**: dark control room with radar sweep and glowing status edges. |
| Reports (all report pages) | `/reports/*` | Skin **ledger**: deep green and brass, column rules. |
| Redirect health | `/redirect-health` | Skin **signal**: scan lines, sky and violet. |
| Accounting | `/accounting` | Skin **vault**: steel and gold borders. |
| Super Admin | `/super-admin/*` | Skin **console**: graphite and lime, corner brackets, monospaced labels. |
| Vendor portal | `/portal/vendor/*` | Skin **partner**: sunrise orange and rose, big soft cards. |
| Client portal | `/portal/client/*` | Skin **lounge**: calm sky and lavender. |
| Live client dashboard link | `/live/[token]` | Skin **stage**: presentation header, large gradient numbers. |

**Not present in SampTrek** (so not built, nothing invented): employee, HR, management, attendance, leave,
payroll, recruitment, performance (people) and learning dashboards. SampTrek has no employee, attendance, payroll
or HR records.

## New API fields (`apps/api/src/story/story.ts`)

- Client: `client.category`, `invoiceList` (last 60 invoices), `followUps` (open tasks on the client's projects).
- Vendor: `vendor.category`, `uidParam`, `portalHidePayout`, `billList` (last 60 bills), `rateCard` (payout per
  market and currency: min, max, average, completes), `portalUsers`.
- Project: `markets[].loi`, `markets[].ir`, `money[]` per currency (budget = client CPI × target, earned and vendor
  cost from completes, profit), `tasks.all` (with created, due and completed dates for the Gantt).

## What is not shown because it is not recorded

Vendor response time, vendor contract expiry, purchase orders, client payment terms beyond invoice due dates,
and people dashboards. The pages say so instead of inventing numbers.
