# Connection to the Master Samp Console

Lets the Master Samp Console show and change what SampTrek's [Console Admin](CONSOLE_ADMIN.md) shows and changes, start free trials for visitors of a website, set up SampTrek's email, and open the Console Admin without a second sign-in. It follows `docs/integration-contract.md`, `docs/email-contract.md`, `docs/trial-contract.md`, `docs/identity-contract.md`, `docs/plans-contract.md` and `docs/controls-contract.md` of the SampConsole repository. Code: `apps/api/src/master`.

**It is off until you switch it on.** Until then every address of it answers 404.

## Switch it on

1. In the Master Console register an application with the key `samptrek`, the API address `https://<SampTrek API address>/api/v1` and the Console Admin address `https://<SampTrek address>/console`.
2. Copy the line `k_…=…` from its Connection page into the SampTrek API's server setting `MASTER_CONSOLE_KEYS` and restart the API. To replace a key, put the second one after a comma, then remove the first.
3. Press **Test connection**, then approve the permissions you want.

## Open the console already signed in

1. In the Master Console, on SampTrek's page under **Console admins**, link each Master admin to one SampTrek account.
2. **Open SampTrek console** then opens it as that account, with exactly its rights. The address works once, within 60 seconds, and only its hash is stored (`ConsoleLaunch`). Two-step sign-in is not asked again.

A deactivated account is refused. Both steps are in the audit log as "Master Console: <name>". A Super Admin who never opened the console gets the same linked console account as with the button in SampTrek.

## What can be changed

| Heading | Sections | Changes |
| --- | --- | --- |
| Clients | Clients with their features, registrations, users | Create, rename, pause, change plan, give more time, set limits, end; switch features; approve or turn down; block, sign out, change access |
| Revenue | Plans, invoices and payments | Create, change, features, limits, delete; record, confirm, turn down, cancel |
| Support | Tickets, enquiries | Answer, add a note, change status and person |
| Product | Features, integrations of clients, SampConnect | Remove an integration; give, take or try again |
| Marketplace | Rate cards, targeting questions, ready-made audiences | Activate, copy, name, delete a draft; offer and rename; publish, copy, turn off |
| Automation | Rules and what they did | Add, change, turn on or off, run, delete |
| Website | Pages, redirects, incidents, uptime | Search texts, redirects, incidents and maintenance |
| System | Settings, backups, administrators, audit log | Settings of each kind; start and check a backup; invite, change, reset Console admins |

Each change is an entry in `commands.ts`. It checks its input with the schema of SampTrek's own route and calls the service behind that route. To add one, add an entry there and a test in `test/e2e/master-changes.e2e.spec.ts`, which fails while a change has none.

- **A preview** runs the same services inside a database transaction that is undone, without sending email (`preview.ts`). Changes that work with another system, such as SampConnect or a backup, are only described.
- **Each change is made once.** Its id is stored before it starts and its result afterwards (`MasterCommand`, kept for 90 days).
- **A record that changed in the meantime** is not overwritten. Numbers that move by themselves, such as the last sign-in, do not count as a change.
- **The audit log** has every change with the name of the Master admin and "Made in: Master Console".

Only in SampTrek itself: who is a Super Admin, integration keys, payment provider keys, sign-in security of the Console Admin, a look inside a client's workspace, uploading catalogues and rate cards, single prices and model numbers, the questions of a ready-made audience, rules with several actions, and downloading, deleting and restoring backups.

## Switches for the whole application

`GET` and `POST /master/v1/controls` show and change them (`controls.service.ts`; what they do is in `src/switches/switches.ts`). Everything starts as it is without them. They stand above plans and clients and never change those, so switching back brings everything back as it was.

| Switch | What it does |
| --- | --- |
| Application, off | Everybody is signed out. Every page shows your message and the API answers 503, for API keys, survey links and portals too. Nothing is sent or fetched; waiting work goes on afterwards. Backups and the uptime check continue. |
| Maintenance, on | Staff, portals and API keys see your message and cannot work. Website pages, survey links and the events of SampBidx and Sampleon continue, so no respondent is lost. Sessions go on afterwards. |
| Login, off | No new sign-in of any kind. Open sessions go on. |
| Sign-up, off | No company can register on SampTrek's website. This is the setting "Registration open". The vendors' own sign-up with a client company is not affected. |
| Client access, off | Everybody in a client organisation is signed out and refused, and so are its API keys. |
| Admin access, off | The same for the administrators of client organisations only. |
| Notifications, off | No notices by email, push or alert webhook. Scheduled reports, limit alerts and task reminders wait. Emails about signing in, invitations and security still go out. |
| A feature or integration, off | Closed for every client, on the web, in the phone app and through API keys. |
| SampConnect, off | The same switch as in Super Admin. It is listed only when SampConnect is connected. |

- Super Admins of the organisation that runs SampTrek are never locked out, or nobody could open the Console Admin. The Console Admin and `/master/v1` work in every state.
- The state is one row in `PlatformSwitches`. Each server process reads it every 3 seconds; if the database does not answer, the last known state stays. The web server asks `GET /public/state` every 5 seconds.
- Each change is in the audit log, with the name of the Master admin and the reason.
- SampTrek has no super administrators inside client organisations, so it does not offer that switch.
- To put everything back without the Master Console, delete the row in `PlatformSwitches`. Sign-up and SampConnect are in Super Admin.

## Free trials from a website

What such a trial includes (days, plan, features, limits) is set in the Master Console and stored apart from SampTrek's own registration form, which stays as it is. A change counts for later trials. A running trial is changed on that client's page.

Starting one uses `SuperAdminService.createOrganization`. The client, its first administrator without a password, the subscription, features, limits, audit entry, queued invitation and the answer are saved in one transaction. The same id gives the same answer, and an email that already has any SampTrek account starts nothing. No trial starts while email or the automatic invitation is off, because nobody could choose a password.

## Plans and prices

The Master Console manages every plan, feature, limit and price, and SampTrek's own website shows them: [PLANS_AND_PRICES.md](PLANS_AND_PRICES.md).

## One Sampledge account

The Master Console sets up the sign-in, finds a person's SampTrek accounts and suspends a person everywhere (`identity/find`, `identity/state`): [COMPANY_SIGN_IN.md](COMPANY_SIGN_IN.md).

## Rules

- Every request is signed for this application, address and minute, and works once (`MasterRequestId`).
- The organisation that runs SampTrek is not a client and is left out of client lists and counts.
- Passwords and keys are never sent. The mail password and the OIDC client secret can be written, not read.
- Email settings can be changed only after a Super Admin has opened the Console Admin once.
