# Marketplace: rate card, CPI and feasibility

SampTrek prices Marketplace audiences with its **own** model. It takes no live counts from MADP or anyone else
(Kunal, 2026-12-29). A user picks an audience, country, LOI, IR, completes and attributes; SampTrek shows a
recommended CPI, a minimum CPI and an **estimated** feasibility. The user then launches on that CPI or enters a
manual CPI (later PR), as a full, soft or batch launch. Supply360 picks the real MADP audience after launch.

Related: [MARKETPLACE_CATALOGUE.md](MARKETPLACE_CATALOGUE.md) (attributes, short names, targeting availability).

## Where it lives

| Part | File |
| --- | --- |
| Reading the rate card (.html preview page or .json export) | `apps/api/src/marketplace/rate-card-import.ts` |
| CPI + feasibility engine (pure functions) | `apps/api/src/marketplace/pricing-engine.ts` |
| Versions and simulator (service) | `apps/api/src/marketplace/rate-card.service.ts` |
| API routes | `apps/api/src/marketplace/catalogue.controller.ts` (`RateCardController`) |
| Data | `RateCardVersion` in `apps/api/prisma/schema.prisma` |
| Screens | Super Admin → Marketplace → **Rate card**, **CPI & feasibility simulator** (`apps/web/app/(app)/super-admin/marketplace/rate-card.tsx`) |
| Tests | `apps/api/test/e2e/marketplace-rate-card.e2e.spec.ts` (invented rate card in `rate-card-fixture.ts`) |

The real rate card is the pricing team's and is **never committed** (the repository is public). Import it in the
Console Admin.

## Importing the rate card

Upload the pricing team's "Rate Cards" preview page (one self-contained `.html`) as it is, a `.json` that
SampTrek exported, or Excel / CSV / Word / PDF (see "Files" below). A new server already has one: the starter
pack (docs/MARKETPLACE_STARTER_PACK.md). The page's script is **parsed, never run** (acorn): only plain literal values are read
(numbers, strings, arrays, objects, `JSON.parse('…')` of a constant). The data is found by its shape:

- data version (e.g. `2026.12`), IR bands and midpoints, LOI factors
- markets: `[name, region, consumer multiplier, professional multiplier, feasibility factor]`, plus `Global baseline`
- panels and their segments (B2B, Healthcare, Patients, Caregivers, Consumer) with universe curves
- price grids: LOI band × IR band, in USD (the file's price factor is already applied)
- the 7 DIY audiences (consumers, B2B, teens, HCP, patients, caregivers, teen patients)
- benchmark, quota, feasibility, launch settings, currencies and pricing rules

Pricing rules that name the preview's own panels or attribute ids cannot apply to SampTrek's catalogue (which keeps
the panels' original keys); they are left out and listed on the version as a note. Rules on country, currency,
LOI and IR are kept. The same file twice is a no-op (SHA-256).

## Files: Excel, CSV, Word and PDF

Besides the preview page and `.json`, the import reads the rate card as **tables** (`src/marketplace/rate-card-tables.ts`):

| Table | Columns |
| --- | --- |
| Rate card | Field, Value (Data version, Currency, Price factor, Price factor date, Price factor note) |
| Markets | Market, Region, ISO code, Consumer multiplier, Professional multiplier, Feasibility factor |
| IR bands | IR band, Midpoint % (the 10 bands 100-75% … 2-1%) |
| LOI bands | LOI band, Feasibility factor (the 13 bands 1-3 Min … 56-60 Min) |
| Price grids | Grid, LOI, one price column per IR band |
| Panels / Segments | panel id, names, professional, reach at top / middle / bottom IR; segment → grid |
| Audiences | Audience, Name, Universe, Grid, Professional, Premium, Panels |
| Settings | Section, Setting, Value (benchmark, quota, loi, ir, feasibility, launch) |
| Currencies, Category uplift, Attribute uplift, Rules | as on the Rate card tab |

- **Excel (.xlsx)**: one sheet per table. **CSV**: tables one after another, each starting with a line holding only
  its name (or its header row). **Word (.docx)**: one Word table per table, recognised by its header row.
- Download any version as Excel, CSV or Word (Rate card tab → Download), change numbers, import it back: the numbers
  come back exactly (tested).
- A file may hold only some tables. A table in the file **replaces** that table; tables not in the file are taken
  from the active version, and the new draft's notes say which, and which markets/audiences/grids dropped out.
- **PDF**, and Word or CSV files in another layout, are read by the AI providers set up in Settings → Integrations
  (`src/marketplace/rate-card-ai.ts`). The AI only copies the document's tables into the layout above with one
  forced tool; every number then goes through the same checks. The draft is marked "Read by AI (provider/model)
  … check every number before you activate it". Without an AI provider the upload says so (503).
- Old `.xls` / `.doc` are refused with "save as .xlsx / .docx". Every import is a DRAFT; nothing prices until activated.

## Versions

| Status | Meaning |
| --- | --- |
| DRAFT | Imported or copied. Can be edited (settings, market multipliers, rule on/off), tried in the simulator, deleted. |
| ACTIVE | Prices every new quote. Exactly one. Never changes. |
| RETIRED | Was active. Kept so an earlier quote can be explained; can be activated again. |

To change prices: **Copy** the active version → edit the draft → **Activate**. Activating retires the previous
version in the same transaction. A project's quote stores the version it was priced on (PR D), so an approved
project keeps its pricing when a new version is activated.

## How a quote is calculated

The rate card's own DIY quote method, unchanged; checked against the preview page's calculator on 7 cases
(consumers US, B2B India, HCP Germany, patients UK, caregivers Brazil, teens US, teen patients US): same CPI and
feasibility.

1. **Base CPI** = price grid [LOI band][IR band] × market multiplier (professional multiplier for B2B, HCP, patients).
   A rate-card segment (e.g. a B2B department) uses its own grid. A country not on the card uses the global baseline
   (with a warning).
2. **Targeting** lowers incidence: each attribute's share of the audience is multiplied
   (option shares follow the rate card's heuristic: gender splits evenly, yes/no health questions 15% yes, long
   lists skewed, "don't know" answers small). The priced IR moves toward it by `irTargetingWeight`.
   Each attribute adds an uplift (% by catalogue category, or per attribute), capped at `maxTargetingUplift`.
3. **Quotas** (soft / hard / interlocked) add a capped uplift and reduce feasibility by their efficiency.
4. **Feasibility** = the panel's universe curve at the targeted incidence × market feasibility × LOI factor
   (× the audience's share for teens / teen patients). Status: ok, edge (up to `edgeRatio` × feasible), over, none.
   A sample close to or above feasible adds an uplift. Field days are estimated.
5. **Pricing rules**, level by level (override, percent, add, floor).
6. **Minimum CPI** = `percentOfGrid` of the market/IR-adjusted grid price, plus targeting (`targetingWeight`),
   at least `globalFloor`, at most `maxDiscount` below recommended, never above `maxCpi`.

Every result has `basis: "estimate"` and the screens say "Estimate from SampTrek's model, not a live panel count".

## Prebuilt numbers (CPI & feasibility model tab)

Kunal (2026-12-29): SampTrek puts in prebuilt CPI and feasibility numbers for every attribute and answer, and the
team changes them later. Super Admin → Marketplace → **CPI & feasibility model**:

- **Targeting uplift** per attribute (% added to the CPI when it is used). Prebuilt = the active rate card's uplift
  for the attribute's category (Demographics 1%, Income 2%, Healthcare 5% …).
- **Share** per answer (% of the audience who give it; this is what feasibility is made of). Prebuilt by the model's
  rules: gender 49 / 49 / 2, age bands by an online adult panel's age profile, yes/no 40% yes (15% for health),
  "don't know" style answers small, other single-choice answers even, multiple choice 1.6 ÷ answers, long lists
  (cities, states) skewed. Answers that differ by country (income bands) are worked out per country.
- The **age** question is typed in the panels, so it has no options in the workbook. The Marketplace offers it as
  age bands (18-24 … 65+; single years 13-17 for teen audiences), saved as `age:18-24` etc.

Only changed numbers are stored (`AudienceModelAttribute`, `AudienceModelOption`); *Reset* removes them and the
prebuilt number applies again, so a new workbook or rate card keeps everything else current. Changes price new
quotes only. Audit: `marketplace.model_changed`, `marketplace.model_reset`.

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/super-admin/marketplace/model/attributes?panel=&q=&changed=` | attributes with uplift (prebuilt / yours) and changed-share count |
| GET | `/api/v1/super-admin/marketplace/model/attributes/:panel/:key?country=&q=` | answers with prebuilt and used share (%) |
| PUT | `/api/v1/super-admin/marketplace/model/attributes/:panel/:key` | `{ upliftPct?: number \| null, shares?: { savedValue: pct \| null } }` (null = back to prebuilt) |
| DELETE | `/api/v1/super-admin/marketplace/model/attributes/:panel/:key` | reset everything on the attribute |

## API (Super Admin only)

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/super-admin/marketplace/rate-cards` | versions (no data) and `activeId` |
| POST | `/api/v1/super-admin/marketplace/rate-cards/import` | multipart `file` (.html / .json) → DRAFT; `duplicate: true` for the same file |
| GET | `/api/v1/super-admin/marketplace/rate-cards/:id` | version with data and summary |
| GET | `/api/v1/super-admin/marketplace/rate-cards/:id/export` | `{ format: "samptrek-rate-card", data }` |
| POST | `/api/v1/super-admin/marketplace/rate-cards/:id/copy` | new DRAFT from any version |
| PUT | `/api/v1/super-admin/marketplace/rate-cards/:id` | DRAFT only: `{ label?, settings?: {section: partial}, markets?: [row] }`; 409 `RATE_CARD_LOCKED` otherwise |
| POST | `/api/v1/super-admin/marketplace/rate-cards/:id/activate` | DRAFT or RETIRED → ACTIVE |
| DELETE | `/api/v1/super-admin/marketplace/rate-cards/:id` | DRAFT only |
| POST | `/api/v1/super-admin/marketplace/simulate` | see below |

Simulate body:

```json
{
  "countryCode": "US", "audience": "cons", "loi": 15, "ir": 30, "n": 500, "currency": "USD",
  "rateCardId": "optional: a draft or retired version; default the active one",
  "rateSegment": "optional rate-card segment",
  "selections": [
    { "panel": "t2o", "key": "gender", "chosen": ["Female"] },
    { "panel": "t2o", "key": "household-income", "chosen": ["up to 30000", "30000 - 49999"], "mode": "hard", "targets": { "up to 30000": 250, "30000 - 49999": 250 } }
  ],
  "interlock": false,
  "custom": [{ "name": "Owns a pet", "sharePct": 40 }]
}
```

Selections name the panel's **original attribute key** and **saved values**. The attribute must be asked of the
audience (400 `ATTRIBUTE_NOT_IN_AUDIENCE`), offered in Targeting availability (400 `ATTRIBUTE_OFF`), and never
personal data or free text (400 `ATTRIBUTE_NOT_USABLE`). Answers that exist only in some countries (income bands,
states) are narrowed to the chosen country. Labels in the result use the attribute's **short name**, never the
panel's question. Errors in the inputs: 400 `SIMULATION_INVALID`; no active version: 409 `NO_ACTIVE_RATE_CARD`.

## Audit

`marketplace.rate_card_imported`, `marketplace.rate_card_copied`, `marketplace.rate_card_edited`,
`marketplace.rate_card_activated`, `marketplace.rate_card_deleted`.

## Not in this phase

Marketplace on the project (user screens), quotas on the project, manual CPI with approval, the approval snapshot
that pins the rate card version, launch, and Supply360 — later PRs.
