# SampConnect inside SampTrek

SampConnect is the chat and calling app the Samp apps share. Staff open it with the button at the bottom right of every
page and are already signed in. A company that also uses SampForce, SampBidx or SampCrew has **one** chat there, so
people can write to colleagues whichever app they work in. Other companies are never visible.

SampTrek's own Team chat ([TEAM_CHAT.md](TEAM_CHAT.md)) is separate and unchanged.

## Switching it on (server owner, once)

1. SampConnect must know the partner product `samptrek` and shared company chats.
2. In the SampConnect Console, **Partner links → SampTrek link → Make the SampTrek key** (shown once), and list
   SampTrek's web address under _SampTrek addresses_.
3. In SampTrek, **Settings → Integrations → SampConnect**: enter the address and the key, save, press **Test**.
4. When a company already uses SampConnect through another Samp app, answer **Partner links → Same company?** in the
   SampConnect Console once. Until then that organisation's panel says it is waiting for this.

Removing the integration hides the button for everybody. Nothing is deleted in SampConnect.

Run `pnpm db:deploy` when updating: there are two new collections, `ConnectOrg` and `ConnectPerson`. No new `.env` values.

## What SampTrek sends

Only changes are sent, about once a minute per organisation (`apps/api/src/sampconnect/`):

| What | How |
| --- | --- |
| Organisation | Name and its longest-standing active admin as owner. Pending organisations are not sent; suspended ones are suspended there |
| Staff | Name, email, role title. Admins are SampConnect admins, everybody else a member. Deactivated and deleted people lose access there |
| Client and vendor portal users | Never |
| Plan | Name and end date. A plan ended by hand ends in SampConnect too; "past due" has no end date |

SampTrek never receives a message, only an unread count and the short notices the panel shows.

## Safety

- The partner key and each organisation's own key are encrypted in the database and never reach the browser.
- Opening gives the browser a one-use address. The panel accepts messages only from its own frame and address.
- An observing Super Admin and a "login as" session never see the person's chat (`403 SAMPCONNECT_OWN_ONLY`).
- `SAMPCONNECT_SYNC_ENABLED=false` stops the background worker (used by the tests).

## Limits

- On a custom domain (white label) the panel offers **Open full SampConnect** instead, unless that address is also listed
  in the SampConnect Console.
- It is on for every organisation; there is no switch per organisation or person yet.
- The phone app has no SampConnect button.

Tested in `apps/api/test/e2e/sampconnect.e2e.spec.ts`.
