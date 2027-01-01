# One-click opening from SampConnect

A person signed in to SampConnect clicks **SampTrek** in "My applications". SampTrek opens already signed in to
that person's existing SampTrek account. Nobody types an email, user ID or password, and there is nothing to set up:
it uses the SampConnect connection that is already saved in **Super Admin → SampConnect** (the connection code
`scc1_…`: SampConnect's address and the partner key `pk_samptrek_…`). See [SAMPCONNECT_CHAT.md](SAMPCONNECT_CHAT.md).

The same code works for every company. One SampTrek serving many companies has one connection, and
`externalOrgId` says which company. A client that runs its own copy of SampTrek pastes its own connection code once.

## How it works

1. SampConnect's page sends the browser to SampTrek with a form POST:
   `POST https://<SampTrek web address>/sampconnect/open`, field `code` (one-time, 60 seconds, for SampTrek only).
   The web server passes this one address to the API (`apps/web/next.config.mjs`).
2. The API checks that the `Origin` header is SampConnect's web address (`webUrl` of `GET /v1/partner/me`), then swaps
   the code once from the server: `POST <SampConnect address>/v1/partner/open/exchange` with the partner key,
   10-second timeout, never retried. Any answer other than 200 means "not signed in".
3. It finds the account by `externalOrgId` + `externalUserId` only (the ids SampTrek sends SampConnect when it syncs
   companies and people), never by email, and checks it: the company exists and is active, the person exists, is
   active, is staff and belongs to that company. `operator:…` ids and the Super Admin are refused: they use the
   normal sign-in. A click never creates an account.
4. SameSite=Lax cookies are not sent with SampConnect's cross-site POST, so SampTrek cannot see who is signed in yet.
   It keeps the answer for 60 seconds behind a random single-use reference (only its SHA-256 is stored, collection
   `SampConnectOpen`), puts the reference in an HttpOnly, SameSite=Lax cookie (Secure in production) and answers
   `303` to `GET <API address>/api/v1/sampconnect/open/finish`.
5. `/finish` uses the reference once and:
   - nobody signed in: starts the normal session (the same function, cookie and 12-hour length as every sign-in);
   - the same person signed in: keeps their session;
   - the same person (same email) signed in to their account in another company: SampTrek has one account per
     company, so it ends that session and starts the one for this company, as signing in to it would;
   - someone else signed in: asks **"You are signed in as A. Continue as B?"** (page `/sampconnect/open/confirm`).
     Nothing changes until Yes. Yes and No are form posts with a one-time token, accepted only from SampTrek's own
     web address and only with the HttpOnly question cookie. Yes ends A's session in this browser first, then starts B's.
   - The person turned on two-step sign-in in SampTrek and SampConnect says `twoStep: false`: the sign-in page asks
     for SampTrek's own code first (as after Google, Microsoft or Zoho). With `twoStep: true` it does not ask again.
   Then it opens SampTrek's home page. It never takes a redirect address from the request.

The sign-in is recorded as method `sampconnect` (audit `auth.sign_in` with `detail.method`). Every success and
refusal is written to the audit log as `sampconnect.open` / `sampconnect.open_refused` with the person, the company,
the time and the reason. A refusal for a company SampTrek does not know goes to the server owner's log.

SampTrek tells SampConnect where to send people (`PUT /v1/partner/me/open` with
`{"openUrl": "<web address>/sampconnect/open"}`, the web address from `WEB_ORIGIN`) when the connection is saved or
tested and when the server starts. A SampConnect that does not have that route yet (404) is logged and asked again
every 30 minutes by the minute job; the chat connection keeps working.

## Messages

Shown on a normal SampTrek page (`/sampconnect/open/message`) with a link to the sign-in page. Only the reason word
is in its address.

| Reason | Message |
| --- | --- |
| Expired or used code, wrong or missing Origin | This link has expired. Go back to SampConnect and click the app again. |
| Person or company not active | Your account here is not active. Ask your admin. |
| Person or company not found | We couldn't find your account here. Ask your admin to add you. |
| SampConnect can't be reached or not updated | Couldn't check your sign-in. Try again, or sign in here. |
| Super Admin, `operator:` or portal account | This account signs in on the sign-in page, not from SampConnect. |
| More than 30 tries a minute from one address | Too many tries. Wait a minute, then go back to SampConnect and click the app again. |

## Security

- The code is only ever in a POST body; it is never logged, stored or put in an address. The key stays on the server.
- Both routes send `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
- `POST /sampconnect/open` is rate limited (30 a minute per address).

## Addresses and cookies

The session cookie lives on the API address (`PUBLIC_BASE_URL`), so `/finish` runs there. The reference cookie is set
on the web address and must reach the API address:

- web and API on the same host (one domain behind nginx, or `localhost` in development): a host-only cookie;
- API on a sub-address of the web address (`api.samptrek.example.com` under `samptrek.example.com`): `Domain=` the
  web address;
- otherwise the longest shared parent (`app.example.com` + `api.example.com` → `example.com`).

`PUBLIC_BASE_URL` must be the address the browser uses for the API, as single sign-on already requires.

## Phone

SampConnect's phone app opens the same address in the phone's browser; the message and question pages work on small
screens. Opening SampTrek's installed phone app is not part of this.

## Code

`apps/api/src/sampconnect/open.ts` (routes and checks), `client.ts` (`openExchange`, `putOpen`),
`sampconnect.service.ts` (`reportOpenUrl`), `auth/session.service.ts` (sign-in method), web pages
`apps/web/app/sampconnect/open/{message,confirm}`. Tests: `apps/api/test/e2e/sampconnect-open.e2e.spec.ts`.

## Screens

Taken in a real browser against a stand-in SampConnect (form POST through the web server, exchange, finish).

| Desktop | Phone |
| --- | --- |
| ![Continue as B? on desktop](images/sampconnect-open/desktop-2-continue-as-question.jpg) | ![Continue as B? on phone](images/sampconnect-open/phone-2-continue-as-question.jpg) |
| ![Expired](images/sampconnect-open/desktop-3-message-expired.jpg) | ![Expired](images/sampconnect-open/phone-3-message-expired.jpg) |
| ![Not active](images/sampconnect-open/desktop-3-message-inactive.jpg) | ![Not active](images/sampconnect-open/phone-3-message-inactive.jpg) |
| ![Not found](images/sampconnect-open/desktop-3-message-not-found.jpg) | ![Not found](images/sampconnect-open/phone-3-message-not-found.jpg) |
| ![Can't check](images/sampconnect-open/desktop-3-message-unreachable.jpg) | ![Can't check](images/sampconnect-open/phone-3-message-unreachable.jpg) |
