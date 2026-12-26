# SampConnect chat

SampConnect (Sampledge Connect) is the team chat, calls and meetings inside SampTrek. SampTrek keeps no chat of its
own for organisations on SampConnect: every message, call, meeting and file lives in SampConnect. SampTrek only says
**who people are** (name, email, role, still working there) and **opens SampConnect already signed in** inside its
pages. It follows the SampConnect partner rules built first for SampForce (master prompt of 26 December 2026).

## Before it works: SampConnect needs a `samptrek` partner product

SampConnect's partner link knows `sampforce` and `sampcrew` today. It needs a `samptrek` partner product, made the
same way: partner keys `pk_samptrek_…`, module keys `sk_samptrek_…`, `identity_links.module = samptrek`, a
"SampTrek link" tab in SampConnect Console and the device name "SampTrek (inside the app)". Calendar sync and
automatic single sign-on work only for SampForce in SampConnect, so they are not part of SampTrek v1.

## One-time setup (the server owner)

1. SampConnect Console → Partner links → SampTrek link → **Make the SampTrek key** (shown once). Under *SampTrek
   addresses* list SampTrek's web address and every custom domain organisations use (docs/WHITE_LABEL.md). Only
   listed addresses can show SampConnect inside their pages.
2. SampTrek → **Settings → Integrations → Chat → SampConnect chat**: the SampConnect address (with `/api` if the API
   is served under it), the key, and *SampConnect for everyone* On/Off. **Test** calls `GET /v1/partner/me`. The key
   is sealed in the database like every other key (docs/INTEGRATIONS.md); nothing goes in `.env`.
3. From then on every organisation and person gets an account by themselves within about a minute.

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
- *SampConnect for everyone: Off* in Settings → Integrations.

An organisation whose subscription ended follows SampTrek's own lock (the API refuses it, so the launcher hides).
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
| `GET /super-admin/sampconnect` | Super Admin: link health, counts, last 30 errors |
| `PUT /super-admin/sampconnect/organizations/:id` | Super Admin: `{ given }` |
| `POST /super-admin/sampconnect/organizations/:id/retry` | Super Admin |
| `POST /super-admin/sampconnect/organizations/:id/chat` | Super Admin: opens SampConnect in a new tab as a guest (audited `sampconnect.console_chat_opened`) |

## Not in this version

- The phone app keeps no chat tab yet (the spec's tab launch from the Android/iOS app).
- No frame-origin endpoint or `frame-src`: the web app sends no Content-Security-Policy today. Add SampConnect's
  origin to `frame-src` (and camera, microphone, display-capture to Permissions-Policy) if one is added.
- SampConnect calling SampTrek back (`module.baseUrl`) is not used.

Tests: `apps/api/test/e2e/sampconnect.e2e.spec.ts` with a stand-in SampConnect (`sampconnect-fixture.ts`).
