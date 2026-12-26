# SampBidx ↔ SampTrek

There are two ways in. **Use the API connection (new, December 2026)**: SampBidx creates a draft
project with an API key the moment a bid is won, gets the project ID back at once, and reads status,
progress, dates and payment in its own format. The older signed `bid.won` webhook further down keeps
working until no organisation uses it.

## API connection (SampTrek Integration Specification 1.0)

Built from chapter 11 of "SampTrek: Product and Technical Documentation" (26 December 2026) and the
"SampTrek Integration Specification 1.0" in the SampBidx repository
(`docs/integrations/specs/SampTrek-Integration-Specification.md`). SampBidx needs only addresses in its
settings, no code. Code: `apps/api/src/sampbidx/`.

### Settings

In SampTrek, an admin opens **Settings → SampBidx connection**:

1. **Create SampBidx key**: an API key with `projects:read` and `projects:create`, shown once. Writes act
   as the admin who made it.
2. In SampBidx, open the SampTrek connection and enter:

| Setting | Value |
|---|---|
| Address | `https://<samptrek api address>` (shown on the card) |
| Sign-in | The key, as `Authorization: Bearer pjx_…` or `X-API-Key` |
| Health check | `/api/v1/public/sampbidx/health` |
| Create project | `/api/v1/public/sampbidx/projects` |
| List all projects | `/api/v1/public/sampbidx/projects` |
| Changed since | `/api/v1/public/sampbidx/projects/updated-since?since={since}` |
| One project | `/api/v1/public/sampbidx/projects/{project_id}` |
| Projects per status | `/api/v1/public/sampbidx/projects/status-summary` |

3. Optional, for events within a minute instead of SampBidx's scheduled reading: paste SampBidx's
   events address (`https://<sampbidx>/api/hooks/samptrek/<organisation>`) and the signing secret
   SampBidx shows once, then **Send test**. The secret is stored encrypted and never shown again.
4. **Standard project manager**: used when the bid owner's e-mail is not an active Admin or PM here.
5. **Create unknown clients**: on by default. Off = a bid with an unknown client is refused (422).

### Creating a project (changes 3 to 6)

`POST /public/sampbidx/projects` with the body of specification part 7 and `Idempotency-Key: sbx-project-<bid id>`.

- One project per `sampbidx_bid_id` in an organisation (unique index). A repeat answers **200** with the
  same project and `duplicate: true`; parallel repeats wait for the first. New: **201**.
- The project is a **DRAFT**, made with the normal project service (numbers, plan limits, redirects,
  audit). The won bid is kept and linked; it shows under **Won bids → Drafts to complete** while values
  are missing.
- Answer: the project as below plus `needs_attention`, e.g. `["DE: CPI is missing"]`.
- **Markets**: a country becomes a market only when language, sample size, LOI, IR and CPI are all
  there (qualitative bids: no IR or CPI needed). SampBidx sends no CPI per country today, so most
  markets wait for the PM: **Won bids → Complete project** asks for the missing values and adds them.
  Values are never invented (no CPI from the total). Language names are turned into codes
  ("German" → `de`); an unknown name is listed as missing. Accepted country fields: `sampleSize`/`sample`,
  `loi`, `ir`, `languages`/`language`, `cpi`, in `spec` or on the country itself.
- A draft from a bid with missing values cannot move to Test or Live (`NEEDS_COMPLETION`).
  **Mark complete** on Won bids ends that when a market of the bid will not run.
- **Client**: by `client_id` (SampBidx id), then `client_external_id` (SampForce id), then exactly
  the same name (letter case ignored). A client found by name learns the ids, so a later rename keeps
  it. Similar names are never joined. Unknown: created Active, marked "from SampBidx"
  (`Client.createdFrom`).
- **Project manager**: the active Admin or PM with the e-mail in `project_owner`, else the standard
  person, else the key's owner.
- **Qualitative** (`category` contains "qual"): project type QUALITATIVE; its markets get IR 100 and CPI 0
  (not used for qualitative work, editable).
- Stored on the project: `sampbidxBidId`, `sampbidxUrl` (from `quotation_url`, https only), `rfqExternalId`,
  `contractValue` + `contractCurrency` (shown only to people who may see invoices). Description gets the
  industry, location and document links.
- Errors use `{ "statusCode", "message", "error": { "code", "message", "request_id" } }`: 400 invalid body,
  401 key, 403 permission, 409 plan full (`plan_limit`) or being created (`in_progress`), 422 inactive or
  unknown client.

### Reading (change 7)

Lists answer `{ "data": [...], "next_cursor": "...", "has_more": true }`, up to 200 a page.
`/projects` is ordered oldest first, so pages stay stable; `/projects/updated-since` by change time and
includes deleted projects.

| Field | Source |
|---|---|
| `project_id`, `project_code`, `project_name` | `id`, `projectCode`, `name` |
| `client_name` | client name |
| `sampbidx_bid_id`, `bid_ref`, `rfq_external_id` | `sampbidxBidId`, `bidReference` (editable by admins), `rfqExternalId` |
| `project_manager` | `{ name }` |
| `created_at`, `start_date`, `expected_completion_date` | `createdAt`, `fieldStartAt`, `fieldEndAt` (dates) |
| `actual_completion_date`, `closure_date` | `completedAt` (set at CLOSED), `closedAt` (set at INVOICED); cleared when reopened |
| `completion_percent` | completes over targets, whole number 0 to 100; left out without a target |
| `status` | table below |
| `samptrek_status` | the SampTrek status, or `DELETED` |
| `closure_remarks`, `cancelled_at`, `cancel_reason` | project fields |
| `project_url` | first `WEB_ORIGIN` + `/projects/<id>` |
| `updated_at` | `syncChangedAt` |

| SampTrek | `status` |
|---|---|
| DRAFT | `new` |
| TEST | `testing` |
| LIVE | `in_progress` |
| HOLD | `on_hold` |
| CLOSED | `completed` (fieldwork done, invoice still open) |
| INVOICED | `closed`, with `closure_date` |
| Cancelled, or in the recycle bin | `cancelled` |

### Noticing changes (change 8)

`Project.syncChangedAt` (indexed) moves when the name, status, field dates, project manager, client
or bid reference change, a market is added or its status or target changes, the client is renamed,
the project is cancelled, deleted or restored, and when an invoice closes it. Completes do not touch
it on the respondent's path: once a minute SampTrek reads the markets that changed and moves it only
when the whole percentage moved (`syncPercent`). So progress shows within about a minute.

### Events to SampBidx (changes 9 and 11)

With an events address and secret saved, SampTrek sends `project.created` (first event of a project)
and `project.updated` with the project as above, and `project.payment_updated` after an invoice is
sent, paid or voided. Changes of one project within 30 seconds become one event.

- Headers: `X-Samp-Timestamp`, `X-Samp-Event-Id`, `X-Samp-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>">`.
- Body and event id are fixed at the first try. Repeats after 1, 5, 15 and 60 minutes, then hourly,
  up to 12 tries; 400, 403 and 404 are not repeated. Each try is in the log on the card.
- Payment: `payment_status` (`not_invoiced`, `invoiced`, `partially_paid`, `paid`), `total_project_value`
  (contract value, else invoiced total), `amount_received` (paid invoices), `outstanding_amount`,
  `next_payment_due_date`, `currency`. SampTrek knows only fully paid invoices; invoices in another
  currency than the contract are not added up.
- Without events SampBidx still reads changes on its schedule.

### Log

Every call from SampBidx (time, bid number, result, error) and every event sent is kept in
`SampbidxLog` and shown on the card. Keys and secrets are never logged.

### Cancelling (change 10)

**Cancel project** (project page, editors) asks for a reason and sends `cancelled`; a live project must
be put on hold or closed first. A project from a won bid should be cancelled rather than deleted;
deleting also shows as `cancelled`. **Closing remarks** can be added for SampBidx.

### Decisions open for the product owner

| | Question | Built as |
|---|---|---|
| A | Should a won bid become a draft project at once? | Yes |
| B | Is a Closed project "Completed" or "Closed" in SampBidx? | Completed; Closed only after the invoice |
| C | Should SampTrek create unknown clients by itself? | Yes, marked; an admin can switch it off |
| D | Should SampBidx see payment data? | Yes (SampBidx decides who sees it there) |

### Test before go-live

See chapter 11 of the documentation: wrong key, quantitative bid with two countries, the same bid
again, qualitative bid, complete and go live, Hold/Live/Closed, invoice sent and paid, SampTrek off for
ten minutes, deleted project. `apps/api/test/e2e/sampbidx-api.e2e.spec.ts` covers these against a
simulated SampBidx.

---

# Old way: signed `bid.won` webhook

> **Name change (November 2026):** the bidding tool called **Bidzo** is now **SampBidx**. Everything
> people see says SampBidx. The webhook contract is unchanged: SampBidx still has to send the signed
> `bid.won` webhook below before won bids show up in SampTrek. Old names keep working, see
> [Names kept from Bidzo](#names-kept-from-bidzo).

When a bid is marked **won** in SampBidx, SampBidx sends one signed webhook to SampTrek. The bid then appears in SampTrek under **Won bids → Waiting for setup**, where a PM clicks **Set up project**. The new-project wizard opens prefilled from the bid (name, description, bid number, category, client, and one market per country line with LOI, IR, CPI, currency and sample size as the target). A won bid can only ever become one project.

Bids themselves stay in SampBidx. SampTrek stores only what it needs to start the project.

## Setup (once per organization)

1. In SampTrek, an admin opens **Settings → SampBidx connection** and clicks **Connect SampBidx**. SampTrek shows the endpoint, the tenant slug and a signing secret (`sbx_…`; secrets made before the rename start with `bzw_` and keep working). The secret is shown once.
2. SampBidx stores the endpoint, tenant and secret for that organization.
3. **Rotate secret** issues a new one and invalidates the old one immediately. **Turn off** stops all intake (every delivery gets 401).

## Request

```
POST {SAMPTREK_API}/api/v1/integrations/sampbidx/events
Content-Type: application/json
X-SampBidx-Tenant: <organization slug>
X-SampBidx-Timestamp: <unix seconds>
X-SampBidx-Signature: sha256=<hex>
```

**Signature:** `hex(HMAC-SHA256(secret, timestamp + "." + rawBody))`, computed over the exact bytes sent. The timestamp must be within **300 seconds** of SampTrek's clock.

**Body:**

```json
{
  "event": "bid.won",
  "eventId": "evt_01J…",                 // unique per delivery attempt or per event; stored for tracing
  "occurredAt": "2026-11-01T09:30:00Z",  // when the bid was won (ISO 8601 with offset)
  "bid": {
    "id": "b9c1…",                       // SampBidx bid id: the idempotency key
    "bidNumber": "BID-2026-0412",
    "version": 3,                        // optional
    "projectName": "Retail shopper journey tracker",
    "projectDescription": "…",           // optional
    "projectType": "Tracker",            // optional
    "projectCategory": "B2C",            // optional; matched to SampTrek categories case-insensitively
    "currency": "USD",                   // ISO 4217
    "totalAmount": 18450,                // optional
    "client": { "id": "c-17", "name": "Acme Insights" },   // matched to a SampTrek client by name
    "contact": { "name": "Jordan Buyer", "email": "jordan@example.com" },   // optional
    "biddingPerson": { "name": "Sam Sales", "email": "sam@example.com" },  // optional
    "countries": [
      { "countryCode": "US", "sampleSize": 800, "loiMinutes": 15, "incidencePct": 45, "cpi": 3.75, "language": "en", "notes": "" }
    ]
  }
}
```

`countries` maps to SampBidx's `bid_country_lines` (`country_code`, `sample_size`, `loi_minutes`, `incidence_pct`, and `cpi_override` or `cost_per_complete` as `cpi`). 1 to 200 lines. `countryCode` is ISO 3166 alpha-2 in upper case.

## Responses

| Status | Meaning | SampBidx should |
|---|---|---|
| `202 {wonBidId, status, duplicate:false}` | New won bid stored | Mark delivered |
| `202 {wonBidId, status, duplicate:true}` | Already received (same `bid.id`) | Mark delivered |
| `400 {message, issues[]}` | Body failed validation | Fix the payload; do not retry as is |
| `401` | Unknown tenant, connection off, bad signature, or stale timestamp (same answer for all) | Check config and clock; retry after fixing |
| `5xx` / timeout | SampTrek problem | Retry with backoff |

## Idempotency and updates

- Deliveries are keyed on (organization, `BIDZO`, `bid.id`) (the stored source keeps its old name). Retrying is always safe.
- A re-delivery while the bid is still **Waiting for setup** updates the stored copy (for example a revised bid version). Once a project has been created from it, or it was dismissed, later deliveries are acknowledged but change nothing.
- Creating the project and claiming the won bid happen in one transaction. A second attempt gets `409` and leaves no gap in project numbering.

## Signing example (Node)

```js
import crypto from 'node:crypto';

const body = JSON.stringify(event);
const ts = Math.floor(Date.now() / 1000).toString();
const sig = crypto.createHmac('sha256', secret).update(`${ts}.${body}`).digest('hex');

await fetch(`${SAMPTREK_API}/api/v1/integrations/sampbidx/events`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-SampBidx-Tenant': tenant, 'X-SampBidx-Timestamp': ts, 'X-SampBidx-Signature': `sha256=${sig}` },
  body,
});
```

## SampTrek endpoints behind the screens

| Endpoint | Who | Purpose |
|---|---|---|
| `GET /won-bids?status=NEW\|PROJECT_CREATED\|DISMISSED` | signed-in staff | List with per-status counts |
| `GET /won-bids/:id` | signed-in staff | One bid plus `suggestedClient` |
| `POST /won-bids/:id/dismiss` `{reason?}` / `POST /won-bids/:id/restore` | admin, PM | Hide a bid that will not run, or bring it back |
| `POST /projects` with `wonBidId` | admin, PM | Create the project and claim the bid |
| `GET /integrations/sampbidx` | signed-in staff | Endpoint, tenant, enabled, last received |
| `POST /integrations/sampbidx/secret` / `POST /integrations/sampbidx/disable` | admin | Rotate (returns the secret once) or turn off |

Every intake, project creation from a bid, dismiss, restore, rotate and disable is written to the audit log.

## Names kept from Bidzo

A SampBidx (or older Bidzo) build that is already set up keeps working without any change.

| New name | Old name, still accepted | Notes |
| --- | --- | --- |
| `POST /api/v1/integrations/sampbidx/events` | `POST /api/v1/integrations/bidzo/events` | Same handler, same answers |
| `X-SampBidx-Tenant`, `X-SampBidx-Timestamp`, `X-SampBidx-Signature` | `X-Bidzo-Tenant`, `X-Bidzo-Timestamp`, `X-Bidzo-Signature` | The new header wins when both are sent |
| `GET /integrations/sampbidx`, `POST /integrations/sampbidx/secret`, `POST /integrations/sampbidx/disable` | the same under `/integrations/bidzo` | Used by Settings → SampBidx connection |
| New secrets `sbx_…` | `bzw_…` | Only the prefix of new secrets changed; existing secrets stay valid |
| Integration field `SAMPBIDX_URL` (Settings → Integrations → SampBidx link) | `BIDZO_URL` | Links saved before the rename are read as `SAMPBIDX_URL`; saving the card again stores the new key |
| Web build env `NEXT_PUBLIC_SAMPBIDX_URL` | `NEXT_PUBLIC_BIDZO_URL` | Fallback only; admins normally set the link in the app |
| `/auth/me` → `links.sampbidxUrl` | `links.bidzoUrl` | Both are sent with the same value, for phone app builds from before the rename |
| Audit actions `integration.sampbidx.secret-rotated`, `integration.sampbidx.disabled` | `integration.bidzo.*` | Older log entries keep their old action names |

These stay `bidzo` on purpose because they are stored data, and renaming them would need a
database migration or reset saved switches. People never see them:

- Integration kind `bidzo` and the Super Admin feature key `integration.bidzo`.
- Database column `Organization.bidzoWebhookSecret` and `WonBid.source = "BIDZO"` (part of the idempotency key).
