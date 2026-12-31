# Story dashboards (client, vendor, project, home)

Kunal's brief of 2026-12-31: every client, vendor and project gets a dashboard that "tells the story", and the
home dashboard gets executive numbers. Nothing on them is typed in or sample data: every number is counted
from the records below, live, when the page opens.

## Where

| Dashboard | Page | API |
| --- | --- | --- |
| Client | `/clients/[id]` (click a client's name in Clients) | `GET /api/v1/story/clients/:id` |
| Vendor | `/vendors/[id]`, first tab **Dashboard** (the old page is the **Scorecard, links and settings** tab, `?view=scorecard`) | `GET /api/v1/story/vendors/:id` |
| Project | `/projects/[id]`, first tab **Dashboard** | `GET /api/v1/story/projects/:id` |
| Home | `/`, below the existing overview | `GET /api/v1/story/home` |

Code: `apps/api/src/story/story.ts` (one module, staff only through the global guard, scoped to the signed-in
organization) and `apps/web/components/story/*`, styles in `apps/web/app/story.css`.

## What the numbers mean

- **Respondent totals** count respondent sessions of the organization's projects, test traffic left out.
- **Quality score** (0–100) = 60% clean traffic + 40% client acceptance.
  - Clean traffic = 1 − (quality fails + duplicates + security rejects) ÷ clicks.
  - Client acceptance = approved ÷ (approved + rejected), used once at least 10 completes are decided;
    before that the score is clean traffic alone.
  - No score under 30 clicks. Bands: Excellent 90+, Good 75+, Fair 60+, otherwise Needs attention.
- **Security score** = share of the 13 respondent protections switched on (all project security switches
  except gate survey, prescreening and URL protection), averaged over running projects (test, live, hold),
  or over all projects when none is running. It reads the saved switches; it never claims a check ran.
- **Progress** = completes ÷ target from the project's markets. **Overdue** = field end date passed while the
  project is still test, live or on hold.
- **Milestones** come from the audit log (project created, cloned, status changes, cancelled, reconciled,
  restored) and invoices (issued, paid). The audit log itself is unchanged.
- **Weekly trend** = clicks, completes and clean-traffic share per week (Monday start), last 12 weeks.

## Other changes in the same work

- Sidebar **Recent projects** removed, and opened projects are no longer recorded. The home quick tile
  **New project** became **Projects** (projects are created from the Projects section).
- Top bar: solid panel with a section-coloured line, full-colour icons, no backdrop blur. Checked in all 15
  themes, light and dark.
- Form fields: every `Field` shows an icon picked from its label (`components/field-icon.tsx`); a form can pass
  `icon` or `icon={null}`. The icon lights up while the field has focus.
- Website `/home`: **Dashboards** section with the three real screens, and **Quality and security** with the
  13 respondent checks, how the quality score works and the account protections that exist today (two-step
  sign-in, SSO, roles and portals, audit log, privacy controls, backups). No certification is claimed.
- Motion: charts draw once when first seen; all story animations stop for reduced motion and for
  Appearance → Motion → Essential.
