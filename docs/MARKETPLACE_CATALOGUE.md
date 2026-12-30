# Marketplace: panel attribute catalogue (phase 2)

The DIY Marketplace lets a user pick audience attributes and segments on an **existing** SampTrek project
market, see SampTrek's own CPI and feasibility, and launch (full, soft or batch). This document covers the
first building block: the attribute catalogue the Marketplace, the CPI model and the feasibility model read.

## Who talks to whom

```
Project (existing record, ProjectCountry markets)
   └─ Marketplace audience ──► SampTrek CPI + feasibility model (rate card, next PR)
                     │                 └─ reads this catalogue
                     └─ launch ──► Supply360 (reads launches over the public API)
                                       └─ Supply360 matches attributes to MADP and sends the survey
```

SampTrek has **no connection to MADP** and takes audience counts from no one. Feasibility in SampTrek is
its own model, always labelled as an estimate. Supply360 owns the step from a launched audience to MADP.

## Console Admin → Marketplace

Super Admin console, tab **Marketplace** (`/super-admin/marketplace`). Two views:

**Attribute catalogue**
- Upload a panel's "attributes and options" workbook (`.xlsx`, up to 25 MB). The panel (Turn2Opinion,
  MyFrequentRewards, MyHealthOpinions) is read from the workbook's *Read me* title.
- Keys, labels, profile sections, answer types, option labels, saved values and "shown only after / when"
  dependencies are stored exactly as in the file. Nothing is renamed and no key is invented.
- The same file twice changes nothing (SHA-256). A new file for a panel becomes the next version; the
  previous one is retired but kept, and the page shows what was added, removed or changed.
- Notes in the *Read me* sheet about missing or partial data (for example the partial MFR adult sheet) are
  shown with the version.
- Attribute browser with search, audience and category filters, server-side paging. Clicking an
  attribute opens its options, searched and paged on the server and narrowed by the earlier answer
  (country → state → city). Long lists such as the 129,337-row city list are never sent whole.

**Files**
- The catalogue can be uploaded as Excel (.xlsx), CSV, Word (.docx) or HTML (`src/marketplace/catalogue-files.ts`).
  The sheets are the same in every format: Read me, one sheet per audience, Options and the "… list" sheets.
  CSV: sheets one after another, each starting with a line holding only its name. Word: one table per sheet under a
  paragraph with the sheet name. HTML: one `<table>` per sheet, named by its `<caption>` or the heading above it.
- Download the active catalogue of a panel in any of these formats (GET
  `/api/v1/super-admin/marketplace/catalogue/:panel/export?format=xlsx|csv|docx|html`), edit it, upload it back: it
  becomes the next version with the usual diff (round trip tested on the real T2O, MFR and MHO files).
- PDF is refused with the reason: thousands of options and the long city lists cannot be carried reliably.
- A new server already has all three panels: see docs/MARKETPLACE_STARTER_PACK.md.

**Short names**
- Users choose attributes by a short name ("Household income", "Number of children under 18 in household", "Blood: treatment type"), never by the panel's full question (Kunal, 29 Dec 2026).
- The short name is made from the question at import (`shortLabel()` in `src/marketplace/catalogue-rules.ts`): question words, "you/your", instructions like "(Select all that apply)" and time frames are dropped; a question that only makes sense with its topic gets the topic from the key; two questions that would share a name get the section or key added.
- The Console Admin can rename any attribute on the Targeting availability tab; the new name is kept across workbook versions. Clearing it goes back to the automatic name.
- The original question is shown only in the Super Admin console, for reference. The Marketplace screens and any API for users return the short name only.

**Targeting availability**
- One row per panel key. Every attribute is offered by default.
- Never offered (cannot be switched on): personal contact details and identifiers (names, e-mail, phone,
  date of birth, zip code, file uploads, social handles) and free-text answers.
- No attribute is restricted (Kunal, 30 Dec 2026): health, ethnicity and religion answers are offered like the
  rest. The import still records each attribute's `sensitivity` as data, but nothing reads it for access.
- The Console Admin can switch any attribute off. The choice is kept when a new workbook version arrives.

The workbook's "Closest MADP attribute" column is kept as file data only, so Supply360 can use it. SampTrek
does not read it.

## Segments and categories

Segments: B2C Consumers, B2B Business Professionals, Healthcare Professionals, Patients (incl. teen
patients), Teenagers, Caregivers. Each maps to the workbook audiences in `src/marketplace/catalogue-rules.ts`.

Presentation categories (Basic Profile, Demographics, Geography, Household, Education, Employment, Income,
Business & Professional, Industry, Lifestyle, Technology & Devices, Healthcare, Patient / Caregiver / Teen
Profile, Other) are SampTrek's own grouping, worked out from the profile section and label. They never
replace the original section.

## Data

| Collection | What |
| --- | --- |
| `CatalogueImport` | One uploaded workbook: panel, version, ACTIVE / RETIRED, counts, diff, notes |
| `CatalogueAttribute` | One row per attribute per audience sheet, original key and section |
| `CatalogueOption` | Options and long-list rows, with saved values and parent answers |
| `AttributeSetting` | Per panel key: offered or not, restricted, checks, hand-set switch |

Indexes come from the schema (`pnpm db:deploy`). List fields used for search (`parentValues`, `words`) are
indexed too.

## API (Super Admin only)

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/super-admin/marketplace/catalogue` | Panels, active versions, history, counts |
| POST | `/api/v1/super-admin/marketplace/catalogue/import` | Multipart `file` |
| GET | `/api/v1/super-admin/marketplace/catalogue/attributes` | `panel`, `audience`, `category`, `q`, `filterable`, `page`, `pageSize` |
| GET | `/api/v1/super-admin/marketplace/catalogue/options` | `panel`, `key` or `list`, `parent`, `q`, `page`, `pageSize` |
| GET | `/api/v1/super-admin/marketplace/attributes` | Targeting availability: `panel`, `state` (on, off, restricted, blocked), `q` |
| PUT | `/api/v1/super-admin/marketplace/attributes/:id` | `{ "marketplaceEnabled"?: true \| false, "displayName"?: "…" }`; 409 `ATTRIBUTE_NOT_USABLE` for personal data or free text |

Imports and switches are written to the activity log (`marketplace.catalogue_imported`,
`marketplace.attribute_enabled`, `marketplace.attribute_disabled`, `marketplace.attribute_renamed`).

## Measured with the real workbooks (local, MongoDB 8)

| Panel | Import time |
| --- | --- |
| MyFrequentRewards (283 attributes, 2,189 options) | 1 s |
| MyHealthOpinions (886 attributes, 9,301 options) | 5 s |
| Turn2Opinion (982 attributes, 11,259 options, plus two 129,337-row city lists) | 33 s |

Option searches on the city list: 17–41 ms. The real panel files are not committed to this repository.

## Next

Rate card versions and SampTrek's synthetic CPI + feasibility engine; then the Marketplace screen on the
project market, quotas, manual CPI with approval, launch (full / soft / batch) and the public API Supply360
reads.

## Editing many attributes at once (Super Admin → Marketplace → Targeting availability)

- The table is editable: type a short name straight into a row (empty = automatic name) and flip Offered. Enter moves to the next row. Changes are kept while you page and are saved together with **Save changes** (`PUT super-admin/marketplace/attributes/batch`, up to 500 rows).
- Tick rows, the whole page, or **Select all N that match** the search and filters, then **Offer** or **Switch off** in one click (`PUT super-admin/marketplace/attributes` with `ids` or `filter`).
- Optional: **Download sheet** (Excel or CSV) with Key, Short name and Offered columns, edit it, and **Upload sheet** (`GET attributes/export`, `POST attributes/import`). Only the short name and Offered columns are read.
