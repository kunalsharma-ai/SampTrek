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
| PUT | `/projects/:id/marketplace` | Save `{ audience, selections: [{ panel, key, chosen }], excludedCountryIds }` |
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
