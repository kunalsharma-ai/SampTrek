# Marketplace tab (project)

The Marketplace lets a project manager build the audience of an existing project and see SampTrek's estimated
CPI, feasibility and field time for each of the project's markets while they work. It is It builds on the catalogue ([MARKETPLACE_CATALOGUE.md](MARKETPLACE_CATALOGUE.md)) and the rate card and model
([MARKETPLACE_RATE_CARD.md](MARKETPLACE_RATE_CARD.md)). Quotas, own price with Admin approval, the approval snapshot
and full / soft / batch launch to Supply360 are below.

## Where people see it

Projects → open a project → **Marketplace** tab, next to Overview. The tab shows only to people who have the
**Marketplace** feature (Super Admin plan → organisation Admin in Settings → Features & access). Like every new
feature it starts admins-only. Project managers and admins can use it (viewers and sales cannot).

## Rules

- **One project record.** Countries, completes, LOI and IR are the project's own markets (`ProjectCountry`) and are
  changed in Overview. The Marketplace keeps only what the project record has no place for: the audience, the
  chosen attributes and answers, and which markets are left out (`MarketplaceDraft`, one per project).
- **Original keys.** A selection is stored as the panel's own attribute key and saved values (`{ panel, key, chosen }`).
- **Short names only.** Users see the attribute's short name (or the Console Admin's display name) and its answers.
  The original panel question is never returned by these endpoints.
- **What is offered.** Attributes switched off in Targeting availability, contact details and typed text are never
  listed or accepted. Sensitive (special-category) attributes need the separate feature
  **Marketplace: sensitive attributes**.
- **One panel per audience.** Each audience is built from the first of its panels that has a catalogue: Turn2Opinion
  for consumers, business professionals and teens; MyHealthOpinions for healthcare audiences. Supply360 matches the
  launched attributes to MADP itself.
- **Estimates only.** Every number comes from SampTrek's own model on the active rate card. Nothing is a live count.

## Answers that differ by country

Some answers depend on the country (income bands). The answer list is then shown per market, and the user picks
answers in each. A market where such an attribute has no answer picked is named on its card ("No answer picked
here for Household income"), because the attribute then does not narrow that market.

## Ready-made audiences

The Super Admin builds audiences once, and users start a project's audience from one in a click.

- **Where.** Console Admin → Marketplace → **Ready-made audiences** (make, edit, copy, publish, turn off). Users see
  them at the top of the project's Marketplace tab: filter chips (All, Consumer, B2B, Teen, Health), a card per
  audience, **What's inside** (short names, answers and ready quotas), then **Use this audience** or **Use it and
  change a few things**.
- **Built from the Marketplace's own attributes.** A template stores `{ audience, selections }` in the same shape as a
  project draft: original panel keys and saved values. Only attributes the Marketplace offers for that audience, and
  answers they really have, are accepted. Contact details and typed text are never accepted. Names are unique.
- **No price.** A template has no CPI: the project is priced on the active rate card like any audience.
- **Who sees it.** All companies with the Marketplace, some plans (the company's subscription plan), or some companies.
  Only LIVE templates are shown. DRAFT is seen by the Super Admin only. OFF hides it again but keeps it for the projects
  that used it. Only a draft that no project used can be deleted.
- **Sensitive answers.** A template with sensitive answers (health, ethnicity, religion) shows as locked ("Needs
  permission") to people without **Marketplace: sensitive attributes**, and the server refuses it for them
  (`403 SENSITIVE_NOT_ALLOWED`).
- **The project keeps its own copy.** Using a template replaces the draft's audience and attributes. The project's
  markets, completes, LOI, IR, left-out markets and own price stay as they are. The draft remembers the template's
  name ("From: Working women") and shows **edited** once the user changes the copy. A later change to the template
  never alters a project.
- **New catalogue versions.** When the catalogue drops an attribute or an answer, the template keeps the rest. The
  Super Admin sees "N not offered any more" and cannot publish it again until it is saved without them. Users get the
  rest, and are told what was left out. Nothing is swapped for something else.

| Method | Path | What |
|---|---|---|
| GET | `/super-admin/marketplace/templates` | All templates, with attributes, `missing`, `uses` (projects) |
| GET | `/super-admin/marketplace/templates/:id` | One, with its `selections` |
| POST | `/super-admin/marketplace/templates` | `{ name, blurb, group, audience, selections, visibility: all\|plans\|orgs, planIds, organizationIds, status? }` |
| PUT | `/super-admin/marketplace/templates/:id` | Same body without `status` |
| POST | `/super-admin/marketplace/templates/:id/status` | `{ status: DRAFT\|LIVE\|OFF }` (`400 TEMPLATE_OUTDATED` to publish one with missing attributes) |
| POST | `/super-admin/marketplace/templates/:id/copy` | A draft copy |
| DELETE | `/super-admin/marketplace/templates/:id` | Unused drafts only (`409 TEMPLATE_IN_USE`) |
| GET | `/marketplace/templates` | The cards this company may use: short names, answers, quota in words, `locked` |
| POST | `/projects/:id/marketplace/template` | `{ templateId }`: copy into this project's draft; returns the tab and `leftOut` |

Audit log: `marketplace.template_created`, `_edited`, `_published`, `_turned_off`, `_unpublished`, `_deleted`, `_used`.

## Help for the user

- **How many people match:** feasible completes with no filters, then after each filter, for the market that most
  needs attention (else the first). Bars use a square-root scale so small numbers stay visible.
- **Need more people? Try this:** for each filter, the answer that adds the most people, or removing a narrow filter;
  each with the gain in completes and an Apply button.
- **How is the price worked out?** The model's price lines for that market.

## API (all under `/api/v1`, feature `marketplace`, roles Admin and Project manager)

| Method | Path | What |
|---|---|---|
| GET | `/marketplace/audiences` | The seven audiences, whether each has a catalogue, whether a rate card is active |
| GET | `/marketplace/attributes?audience=&category=&q=&page=&pageSize=` | Attributes for the audience (short names), category counts |
| GET | `/marketplace/attributes/:panel/:key?audience=&country=&q=` | Answers with the share of people giving each (%), `byCountry` |
| GET | `/projects/:id/marketplace` | The project's markets and the saved audience and targeting |
| PUT | `/projects/:id/marketplace` | Save `{ audience, selections: [{ panel, key, chosen }], excludedCountryIds }`; the answer's `draft.template` is `{ id, name, edited }` when it came from a ready-made audience |
| POST | `/projects/:id/marketplace/quote` | Price the same body per market (saves nothing): totals, markets, funnel, tips |

`409 NO_ACTIVE_RATE_CARD` when no rate card is active; `400 ATTRIBUTE_NOT_OFFERED` for an attribute the person may
not target.

## Look and motion

Royal-blue hero with live numbers that count up, glass tiles, a colour per attribute category, cards that lift on
hover, bars that grow, and a bottom bar that stays in view with the total and the next step. All motion follows the
app's motion setting and the system's reduced-motion choice.

## Quotas

With two or more answers chosen, the user picks how the completes split: **Any mix** (no quota), **At least / at
most** (soft quota, % per answer) or **Exact numbers** (hard quota, % per answer, must add up to 100). Quotas add the
rate card's quota uplift to the price and lower feasibility by its efficiency; each cell shows the completes needed and
about how many are available.

**Nested quotas.** With two or three attributes on Exact numbers, **Combine quotas (nested)** sets a number for every
mix (Male × 18–34, Female × 35+, …) instead of filling each quota on its own. The grid starts from the single quotas
(Male 60% × Student 25% = 15%) and every cell can be changed; the cells must add up to 100% before the price is
confirmed. The draft keeps `nested: { keys, cells? }` (cells keyed `"gender:Male|empstat:Student"`, in `keys` order;
without `cells` each mix is the product of the single quotas). Pricing uses the rate card's interlocked quota uplift
and efficiency, and feasibility is checked per mix. The frozen quote keeps the nesting. Supply360 gets one quota cell
per mix (`GET /public/projects/:ref/quotas`), with a condition for every attribute of the mix, and the sample request
carries `nested: { keys, cells: [{ values, pct }] }`. An attribute switched back to Any mix or At least / at most
leaves the nesting by itself; fewer than two left switches it off. `400 NESTED_INVALID` when the keys are not 2 or 3
attributes with exact numbers.

## Own price and approval

The user keeps SampTrek's recommended price or sets their own per market. A quote is **confirmed** with the saved
draft: it is priced on the active rate card and frozen as a `MarketplaceQuote` (the approval snapshot: rate card
version, audience, attributes, quotas, every market's completes, recommended / minimum / agreed CPI). It is approved at
once unless

- an own price is below the market's minimum, or
- it has exact-number quotas and the rate card's `launch.hardNeedsApproval` is on.

Then it waits for an **Admin** of the organisation (emailed when email is set up), who approves or does not, with a
note. Confirming again supersedes the older open quote. Rate card changes never touch a confirmed quote.

## Launch and Supply360

Only an approved quote launches, as **full** (everything at once), **soft** (a share first, `launch.softMin` to
`softMax` completes per market; the rest is released later, by an Admin when `launch.softNeedsApproval` is on) or
**batch** (2 to `launch.maxBatches` parts, at least `launch.minBatch` each; split equally by default, or the user
types the size of every batch per market, and each market's batches must add up to its completes). `launch.requireSoftFirst` blocks a full
launch. A launch is a `MarketplaceLaunch` with code `SR-<project code>-01`; a project has at most one open launch, so
the same sample request is never sent twice. It can be stopped. The whole plan (every wave and its size per market) is
fixed at launch in `MarketplaceLaunch.plan`, and "Release" sends exactly the next planned wave.

**Next batch by itself** (`autoRelease` on launch, soft and batch only): `manual` (a person presses Release),
`interval` (`minutes`, at least 5, after the last release) or `percent` (`pct` of the last batch complete in every
country, counted on the market's completes). A job checks every minute; a release is claimed with a guarded update,
so two API instances never release the same wave twice. A soft launch whose rate card asks an Admin to release the
rest cannot go by itself. How invitations go out within a batch (time zones, pacing) stays with Supply360.

Supply360 reads launches with an API key that has the **marketplace:read** permission:

| Method | Path | What |
|---|---|---|
| GET | `/api/v1/public/sample-requests?status=&updatedSince=&limit=&cursor=` | Sample requests, latest change first |
| GET | `/api/v1/public/sample-requests/:code` | One: audience segment, panel attribute keys and saved values, quotas, markets with released completes and CPI, and `plan` (every wave with its size per market and whether it is released), so Supply360 shows the same batches |

Also for Supply360: `GET /public/projects/:ref?vendor=<code>` adds `entryLink` (the live link) to that vendor's own
links only, never to other vendors' links, and not when the link needs a signature or unique links.
`GET /public/projects/:ref/quotas` adds the exact quotas of the open launch as cells (`mk-…` ids, one per answer,
conditions `{ source: 'marketplace', panel, key, values }`, targets split from the market's completes).
A country put on hold, paused, closed or live again (by a person, the API or auto-pause) fires the
`country.status_changed` webhook, so Supply360 stops or resumes sending in that country at once.

The payload uses the vendor title of the project, never its internal name. Supply360 matches the attributes to MADP
and sends the invitations; completes arrive in the project as usual.

Project API: `GET|POST /projects/:id/marketplace/quotes`, `POST …/quotes/:quoteId/approve|reject|launch`,
`POST …/quotes/launches/:launchId/release|cancel`.

Tests: `apps/api/test/e2e/marketplace-project.e2e.spec.ts`.
