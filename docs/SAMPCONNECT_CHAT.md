# SampConnect chat

SampConnect (Sampledge Connect) is the team chat, calls and meetings inside SampTrek. SampTrek keeps no chat of its
own for organisations on SampConnect: every message, call, meeting and file lives in SampConnect. SampTrek only says
**who people are** (name, email, role, still working there) and **opens SampConnect already signed in** inside its
pages. It follows **"Master prompt: connect any Samp app to SampConnect chat" v2.0 (28 December 2026)**, which
replaced the v1.0 SampBidx prompt of 26 December.

The same connection also lets people open SampTrek already signed in from SampConnect's "My applications":
see [SAMPCONNECT_OPEN.md](SAMPCONNECT_OPEN.md).

## One-time setup (two steps)

1. **SampConnect Console → Connected apps → SampTrek card → Connect.** Copy the connection code (`scc1_…`). Lost or
   leaked? *New connection code* there; the old one stops working.
2. **SampTrek → Super Admin → SampConnect → Connection code → Connect.**

SampTrek decodes the code (`scc1_` + base64url of `{"u": address, "k": "pk_…"}`), seals the address and the key in
the database like every other key (docs/INTEGRATIONS.md, nothing in `.env`), then tests it at once:
`GET /v1/partner/me`, then `PUT /v1/partner/me/origins` with SampTrek's own web addresses (`WEB_ORIGIN`, origin form,
at most 5). It shows *"Connected (…). SampConnect now opens inside https://…"*. An older SampConnect without the
origins route still connects and says which address to add by hand under *Connected apps → SampTrek → More*.

- Under a closed **Advanced** section the older address + key still work.
- After saving: *Connection saved and sealed*, **Test connection**, **Paste a new connection code**, and the
  *SampConnect for everyone* switch. The key is never shown again.
- Only the SampTrek Console (Super Admins) sees any of this. It is not on Settings → Integrations, and its
  integration routes answer `403 SAMPCONNECT_CONSOLE_ONLY` to anyone.
- A company that already uses SampConnect through SampForce, SampBidx or SampCrew shares one organisation there:
  SampConnect matches it by the owner's **proved** email, or asks its Console once (*Same company?*; SampTrek waits
  and asks again every 2 minutes, `409 company_confirmation`).

## Proved emails (one email = one SampConnect account)

`User.emailVerifiedAt` is set when SampTrek itself proved the address: an invitation or password-reset link was
opened, or single sign-on vouched for that same address. It is sent as `emailProved` for the owner and for every
person (and the Console guests); everyone else is sent `false`. On first start the worker fills it in once for people
who opened such a link or signed in with single sign-on before this release. Every organisation is sent once more
after this release (`v: 2` in the compared hash), so SampConnect can put old doubles together. A person SampConnect
cannot link yet comes back `failed` with "email is not verified yet"; it shows in Settings → SampConnect and the next
sync links them once they prove it.

## Who gets it

| Who | In SampConnect |
| --- | --- |
| Organisation admin (role ADMIN) | `admin`. The oldest active admin is the organisation's owner. |
| Project managers, sales, viewers | `member`, title = role label |
| Super Admins (platform owner organisation) | `guest` in every other organisation (`operator:<id>`, "<name> (SampTrek Console)"), with a direct chat to each of its admins. Members of their own organisation. Guests see only their own chats and take no seat. |
| Client and vendor portal users | Nobody: SampConnect is for staff. |

It is **not** tied to plan features or Features & access. Only these turn it off:

- **Super Admin → SampConnect**: give or take away per organisation (taken away = suspended in SampConnect, nothing deleted).
- **Settings → SampConnect** (organisation admins): off or on per person. Off = the account is deactivated at once, messages stay.
- *SampConnect for everyone: Off* in Super Admin → SampConnect.

An organisation whose subscription ended (locked for non-payment) **keeps the launcher** (Kunal, 2026-12-29): only
`/sampconnect/chat/*` stays open, so people can read old chats and talk to the SampTrek Console in support chats;
SampConnect applies its own plan lock from the dates SampTrek sends. A suspended or pending organisation gets nothing.
Organisations waiting for Super Admin approval get SampConnect once approved. "Login as" and observe mode never open it.

## How it runs

- **Every minute** (`SampConnectService.tick`, switch off with `SAMPCONNECT_SYNC_ENABLED=false`): organisations not
  made yet or failed and due, newest first, 25 a tick (`PUT /v1/partner/orgs/{id}`). On failure it backs off 1, 2,
  4 … minutes, at most an hour; an organisation SampConnect closed (409 archived / closed_by_sampconnect) waits for
  Retry. Ready organisations: name, owner and status (sent only when changed), then people (only the ones that
  changed, batches of 100, leavers as `removed`), then plan dates. One API process works on an organisation at a time.
- **Plan dates**: plan name; end = trial end for a trial, else the subscription end, none for no subscription or the
  server owner; grace end = end + the days of the enabled "subscription ended → expired" automation. A SampConnect
  without plan expiry answers 404: logged and skipped.
- **Launch** (`POST /sampconnect/chat/launch`, 30 a minute per person): not set up → 503 `SAMPCONNECT_OFF`; colleague
  not in the same organisation → 403 `SAMPCONNECT_PERSON_UNAVAILABLE`; taken away → 403 `SAMPCONNECT_NOT_GIVEN`;
  off for you → 403 `SAMPCONNECT_OFF_FOR_YOU`; organisation not ready → made now, else 503 `SAMPCONNECT_NOT_READY`;
  this person synced now (so the first click works); account refused → 503 `SAMPCONNECT_ACCOUNT_FAILED` with
  SampConnect's reason; then `POST /v1/integration/launch` (`mode: communication` for the panel, asked again without
  it if an older SampConnect refuses). The browser gets only `{ url, origin }`; the one-use code is in the fragment.
- **Sign-out** from SampTrek ends the sessions SampTrek opened (`POST …/people/{id}/sign-out`).
- **Log** (`SampConnectLog`, 90 days): plain sentences, never message content.

## In the app

- **Launcher**: bottom-right of every signed-in page (round 56 px on phones, pill with "SampConnect" from 1024 px),
  gradient, unread badge (`99+`), animations in short bursts only (pop-in, two ripples and a sweep on load; ripple
  and wave when unread goes up; lift on hover), completely still with reduced motion or Theme Studio → Motion:
  Essential. Pages get extra bottom room (144 px phones, 112 px desktop). Hidden while the AI copilot panel is open.
- **Panel**: 480 px (416 px small screens), Make larger, Open full SampConnect (new tab), Close, Escape. Closed is
  not unmounted: the frame stays signed in so unread counts and calls keep working. The frame signs in 3 seconds
  after the page loads when the organisation is ready. States: opening, error + Try again, slow (no ready after 20 s),
  new tab blocked.
- **Frame messages**: accepted only from the launch origin and the frame's own window; `unread` (colleagues only),
  `notify` (an on-screen card while the panel is closed: call cards stay, message cards fade), `ready`; SampTrek
  sends `shown` and `open` to that origin only. Nothing in the bell, the tab title or SampTrek's sounds.
- **Chat buttons** on people in Settings → Team and Settings → SampConnect open the panel wide on the direct chat.
- **Old team chat** (docs/TEAM_CHAT.md): once the organisation is ready, new conversations and messages are refused
  (`409 TEAM_CHAT_MOVED`) and the page shows a read-only note. Old messages stay readable; nothing is deleted.

## API

| Route | Who |
| --- | --- |
| `GET /sampconnect/chat/status` | Staff: `{ state: OFF/PENDING/READY/FAILED, account, message, teamChatOpen }` |
| `POST /sampconnect/chat/launch` | Staff: `{ view: embed/tab, conversationId?, withUserId? }` → `{ url, origin }` |
| `GET/PUT /sampconnect/access` | Organisation admins: people with their switch and account; `{ userIds, on }` |
| `GET /public/sampconnect-frame` | Anyone: `{ origin }`, SampConnect's web origin for frame-src (null = fail closed) |
| `GET /public/sampconnect-legal` | Anyone: `{ legal }`, SampConnect's terms and consent words, or null |
| `GET /super-admin/sampconnect` | Super Admin: link health, counts, last 30 errors |
| `PUT /super-admin/sampconnect/connection` | Super Admin: `{ code }` (or `{ url, key }` under Advanced); saved sealed, then tested |
| `POST /super-admin/sampconnect/test` | Super Admin: `GET /v1/partner/me` + `PUT /v1/partner/me/origins` |
| `PUT /super-admin/sampconnect/enabled` | Super Admin: `{ enabled }`, SampConnect for everyone |
| `PUT /super-admin/sampconnect/organizations/:id` | Super Admin: `{ given }` |
| `POST /super-admin/sampconnect/organizations/:id/retry` | Super Admin |
| `POST /super-admin/sampconnect/organizations/:id/chat` | Super Admin: opens SampConnect in a new tab as a guest (audited `sampconnect.console_chat_opened`) |

## Chatting with SampForce and SampBidx people (Kunal, 2026-12-26)

Kunal asked that SampTrek people can also chat with the same company's SampForce and SampBidx people.
The master prompt has no such rule: it only says notifications inside the product come from the
person's own product colleagues, while others "can still be chatted with in the panel".

**What SampTrek already does:** the panel opens the person's whole SampConnect organisation (directory,
groups, calls), so anyone who is in the *same* SampConnect organisation can be found and messaged from
SampTrek. Syncing only ever touches SampTrek's own links, so SampForce or SampBidx people in that
organisation are never deactivated or removed by SampTrek. If a SampTrek person's email already has an
account there, SampConnect links it (outcome `linked`) instead of making a second one, and SampTrek
counts that as ready. Super Admin → SampConnect shows each organisation's SampTrek id and the
SampConnect organisation it got, so the Console Admin can match companies.

SampConnect does the rest (its `docs/company-chat.md`): one organisation per company with a link per app, people
matched by proved email, and a partner circle covering all the company's apps. While its Console has to answer
*Same company?*, SampConnect answers `409` with `details.reason: "company_confirmation"`; SampTrek shows "Waiting for
the SampConnect Console" on Super Admin → SampConnect and asks again every 2 minutes.

Different companies can only meet through SampConnect Network, which the file keeps out of the panel
(rule 6); "Open full SampConnect" still reaches it.

## Terms at sign-up and sign-in (Kunal, 2027-01-01)

The register page asks for SampConnect's terms, Network offers and privacy policy in its last step (the box is never
ticked for the person), and the sign-in page, web and phone, says what applies with three links. The words are written
in MADP (SampConnect → Terms and privacy) and read from SampConnect's `GET /v1/legal`, kept one minute; SampTrek holds
no copy. Hindi shows the Hinglish text. The links open SampConnect's own `/terms` page.

The accepted version is kept in `Organization.registration.sampconnectTerms` and shown under Super Admin →
Registrations. Nothing is asked when SampConnect is off or older than this route, or when it has not answered since the
server started. People an admin adds are not asked here. These are SampConnect's terms: SampTrek has none of its own.

## Phone app

The phone app has a **Chat** tab (hidden while SampConnect is off for the person). It launches with `view: 'tab'` and
opens SampConnect in the browser or SampConnect's own app; it never embeds it. People made this way have no password:
*Forgot password* in SampConnect lets them choose one for SampConnect's own app.

## Coming from the first version on main (PR #99)

PR #99 kept its records in `ConnectOrg` / `ConnectPerson`; this version uses `SampConnectState`, `SampConnectLink`
and `SampConnectLog` and no longer reads the old ones (they can be dropped). Its setting kept the address as
`SAMPCONNECT_URL`: paste the connection code once in Super Admin → SampConnect. An organisation PR #99 already made in
SampConnect is found again by its id; as SampTrek then holds no module key for it, it asks SampConnect for a new one
at once (`issueModuleKey: true`). Run `pnpm db:deploy` for the new indexes.

## Not in this version

- No `frame-src` / `Permissions-Policy` header: the web app sends no Content-Security-Policy today, so frames are not
  restricted. `GET /public/sampconnect-frame` (SampConnect's web origin from `webUrl`, kept 5 minutes, `null` when it
  cannot be asked) is ready for when one is added.
- `MANUAL` connections: SampTrek has no hand-made SampConnect connection to keep.
- SampConnect calling SampTrek back (`module.baseUrl`) is not used.
Tests: `apps/api/test/e2e/sampconnect.e2e.spec.ts` with a stand-in SampConnect (`sampconnect-fixture.ts`).
