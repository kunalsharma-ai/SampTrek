# Signing in with a Sampledge account

One Sampledge account opens every Sampledge application. SampTrek takes part through the company's own identity server (OpenID Connect, for example Keycloak), as `docs/identity-contract.md` of the SampConsole repository describes. It works from SampTrek's own sign-in page and from the Sampledge website.

Nothing is taken away: accounts, SampTrek passwords, two-step sign-in and each organisation's Google, Microsoft and Zoho sign-in ([SSO.md](SSO.md)) work as before. **Super Admins and Console admins never sign in this way.** Passwords are typed only on the identity server or, for a SampTrek password, in SampTrek. They are never passed on.

It is off until it is set up in the Master Samp Console or in **Console Admin → Settings → Sampledge account sign-in**. Both change the same settings.

## Setting it up

1. On the identity server make a confidential client for SampTrek with the standard flow, PKCE (S256) and RS256. The Master Console's **Connect** does this.
2. The redirect address is `${PUBLIC_BASE_URL}/api/v1/auth/company/callback`, and the logout address for the server is `${PUBLIC_BASE_URL}/api/v1/auth/company/backchannel`. After signing out, people return to `/login` of SampTrek.
3. Enter the issuer, client ID and client secret, press **Test the connection**, then switch it on.
4. Set `SAMPLEDGE_WEBSITE_URL` for the API if the Sampledge website is not at `https://www.sampledge.com`. The link to the common registration form uses it.

## Who gets in

- **Connected before:** by the identity server's own number for the person, whatever their email is now.
- **An existing SampTrek account with the same, confirmed email:** connected at once if SampTrek had confirmed that email itself. Otherwise the person enters the SampTrek password once.
- **Accounts in several companies:** the person chooses one.
- **No account:** the page says so and links to the common registration form. SampTrek creates nothing by itself.
- **An invitation:** can be accepted with a Sampledge account of the same email instead of choosing a password.
- **Another email:** connect it under Account → Security, after the SampTrek password. It can be disconnected there, too.

Paused companies, deactivated people and "Single sign-on only" are handled as with a password. The phone app and a client's own branded address do not show the button yet.

## Signing out and suspending

Signing out of SampTrek also signs out at the identity server, and a sign-out there ends the SampTrek sessions that began with it. Sessions that began with a SampTrek password stay. The Master Console can suspend a person everywhere: open sessions of connected accounts end, and neither the Sampledge account nor the SampTrek password opens SampTrek until the suspension is lifted. Whoever SampTrek itself deactivated stays so.

## How it is built

- `apps/api/src/company-sign-in`: settings and test (`company-oidc.ts`), sign-in, invitation and connecting (`company-sign-in.ts`), what the Master Console asks and tells (`identity.ts`). Shared with the normal sign-in: `src/auth/sampledge.ts`. Tests: `test/e2e/company-sign-in.e2e.spec.ts`.
- `CompanyOidc` holds the settings, with the secret encrypted and never sent back. Changing the issuer or client ID needs the secret again. `CompanyOidcStep` is one sign-in under way, usable once, for 10 minutes. `SampledgeLink` connects a user to a person, `SampledgePerson` holds a suspension and `SampledgeSession` the sessions that began this way.
- The Sampledge website links to `/api/v1/auth/company/start`, with `return` (a page of SampTrek only) and `login_hint`.
- In production only `https://` and public addresses are used, and redirects are not followed.
