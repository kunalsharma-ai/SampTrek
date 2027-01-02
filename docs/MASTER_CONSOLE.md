# Connection to the Master Samp Console

Lets the Master Samp Console read SampTrek's clients, registrations, users, admins, plans, features, tickets, enquiries, audit log and counts, set up SampTrek's email and its [company sign-in](COMPANY_SIGN_IN.md), and open the [Console Admin](CONSOLE_ADMIN.md) without a second sign-in. It follows `docs/integration-contract.md`, `docs/email-contract.md` and `docs/oidc-contract.md` of the SampConsole repository. Code: `apps/api/src/master`.

**It is off until you switch it on.** Until then every address of it answers 404.

## Switch it on

1. In the Master Console register an application with the key `samptrek`, the API address `https://<SampTrek API address>/api/v1` and the Console Admin address `https://<SampTrek address>/console`.
2. Copy the line `k_…=…` from its Connection page into the SampTrek API's server setting `MASTER_CONSOLE_KEYS` and restart the API. To replace a key, put the second one after a comma, then remove the first.
3. Press **Test connection**, then approve the permissions you want.

## Open the console already signed in

1. In the Master Console, on SampTrek's page under **Console admins**, link each Master admin to one SampTrek account.
2. **Open SampTrek console** then opens it as that account, with exactly its rights. The address works once, within 60 seconds, and only its hash is stored (`ConsoleLaunch`). Two-step sign-in is not asked again.

A deactivated account is refused. Both steps are in the audit log as "Master Console: <name>". A Super Admin who never opened the console gets the same linked console account as with the button in SampTrek.

## Rules

- Every request is signed for this application, address and minute, and works once (`MasterRequestId`).
- The organisation that runs SampTrek is not a client and is left out of client lists and counts.
- Passwords and keys are never sent. The mail password and the OIDC client secret can be written, not read.
- Email settings can be changed only after a Super Admin has opened the Console Admin once.
