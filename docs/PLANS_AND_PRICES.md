# Plans and prices

SampTrek keeps its plans in one place, the `Plan` collection. They are changed in the Master Samp Console (or in **Super Admin → Plans and features**, the same plans) and shown by themselves on the Sampledge website and on SampTrek's own. No plan, price or feature list is written in the code of a page.

| Where | What it reads |
| --- | --- |
| Master Console | `GET /master/v1/plan-catalogue`, and `POST` to change (signed, [MASTER_CONSOLE.md](MASTER_CONSOLE.md)) |
| `/pricing` on SampTrek's website, also for search engines | `GET /public/plans`, kept for 30 seconds |
| Sign-up form | `GET /public/register` |
| Settings → Subscription, invoices | the plan itself |

## What a change does

- **Price**: counts for the next purchase or renewal of everybody on the plan. Invoices that exist keep their amount.
- **Features and limits**: count at once for everybody on the plan, and are refused by the server when taken away.
- **Shown on the website** off: not on a website, at sign-up or among the plans a client can move to. Who has it keeps it and can renew it. A plan added in the Master Console starts hidden. Plans from before this switch are shown, as they were.
- **Offered** off: nobody can choose it any more, and who has it keeps it.
- **Text instead of a price**, such as "On request", replaces the prices on the websites and at sign-up. Without text and prices the page says "Contact us".
- **Selling points** and **Recommended** are only for the websites.

A plan has one currency, with a price for a month, a year or both. The phone app is a feature of its own in the catalogue (`phone-app`), with its features behind it (`phone-app:projects`). *Master data* comes with *Projects* and is not a choice.

If the plans cannot be read, the pricing page says so and offers contact. It never shows an older price.

## How it is built

`apps/api/src/super-admin/plan-catalogue.ts` translates between the contract (`src/master/plans.ts`, a copy from SampConsole) and `SuperAdminService`, the service behind the Super Admin page. A save runs in one transaction, is refused when the plans changed in the meantime, and is in the audit log with the old and the new price as "Master Console". Tests: `test/e2e/plan-catalogue.e2e.spec.ts`. Pages: `apps/web/app/(site)/pricing`, `components/site/plans.tsx`, `lib/plans.ts`.
