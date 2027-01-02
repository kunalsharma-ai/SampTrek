# Console Admin

A separate place at **`/console`** for the people who run SampTrek: clients, support, plans, billing, platform settings and the team itself. It uses the same pages and the same server code as **Super Admin** ([SUPER_ADMIN.md](SUPER_ADMIN.md)), which stays where it is and works as before.

## Opening it

- **Super Admins** press **Open Console Admin** in Super Admin, or **Continue as SampTrek Super Admin** at `/console/login`. They use the account they already have. The first time sets the console up, with that person as Owner.
- **From the Master Samp Console** it opens already signed in ([MASTER_CONSOLE.md](MASTER_CONSOLE.md)).
- **Anyone else** is invited by an Owner under **Admins & permissions**. They get a link that works once, for 72 hours, and choose a password. If email is not set up, the Owner copies the link. This account opens nothing in a SampTrek workspace.

Losing Super Admin access, being deactivated, or signing out everywhere in SampTrek also closes the console for that person.

## Sections

| Group | Sections |
| --- | --- |
| Home | Overview |
| Clients | Organisations, Registrations, Activity |
| Support | Support tickets, Website enquiries |
| Plans | Plans and features, Billing, Marketplace |
| Platform | Integrations, SampConnect, Automation, Website & SEO, Status page, Backups |
| Administration | Admins & permissions, Settings |

**Support tickets** come from **Help & Support** in SampTrek, where signed-in staff can write to the team. **Website enquiries** come from the **Contact us** form on the public `/support` page. Both appear only after the console was opened for the first time, and can be switched off in Settings. The contact form is not shown on a client's own branded address.

## Roles

Owner (everything), Administrator, Support, Viewer. A role sets the starting permissions; an Owner can tick and untick each one (`apps/api/src/console/permissions.ts`).

- Only Owners manage admins, sign-in rules and backups.
- Nobody changes their own access, so an Owner always remains.
- The organisation that runs SampTrek and its Super Admins can be changed only by a Super Admin. Opening a client's workspace (Observe) is for Super Admins only.
- **Settings → Two-step sign-in for everyone** makes it a condition for using the console.

## Email

**Settings → Email (SMTP)** is the mail server of SampTrek itself. It is the same record as Settings → Integrations → Email of the organisation that runs the server, and as the email setup in the Master Samp Console. Each client organisation keeps its own mail settings.

**Invitation to a new client** sends the first admin of each new organisation a link to choose a password, once. Registrations get it when they are approved. Organisations that existed before are never written to. A failed email is tried again after 2 minutes, 10 minutes, 1, 4 and 12 hours (`ClientInvitation`); the link can also be copied from the page that created the organisation.

**Settings → Sign-in for clients (OIDC)** is described in [COMPANY_SIGN_IN.md](COMPANY_SIGN_IN.md).

## How it is built

- `apps/api/src/console`: sign-in, admins, tickets, enquiries, settings. Its cookie (`samptrek_console`) and signing key are its own.
- Requests to `/api/v1/console/manage/*` go to the existing `/super-admin/*` routes, after the console session and the permission of that route are checked. **A new Super Admin route without an entry in `permissions.ts` is open to Owners only.**
- `apps/web/app/console`: most pages only re-export the Super Admin page. Use `AdminLink` for links between them.
- Everything is written to the audit log as `console.*`, with the person's name.
- New collections only: `ConsoleAdmin`, `ConsoleSettings`, `SupportTicket`, `SupportMessage`, `WebsiteEnquiry`, `ClientInvitation`, `ConsoleLaunch`, `MasterRequestId`, `MasterCommand`. Their indexes are made by the usual `prisma:deploy` step.
