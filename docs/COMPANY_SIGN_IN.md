# Company sign-in (OIDC)

"Continue with …" buttons on SampTrek's sign-in page, through **one OpenID Connect server of your own** (for example Keycloak), for all of SampTrek. It is separate from each organisation's Google, Microsoft and Zoho sign-in ([SSO.md](SSO.md)), which stays as it is. Passwords keep working.

It is off until you set it up in **Console Admin → Settings → Sign-in for clients (OIDC)**, or in the Master Samp Console. Both change the same record.

## Setting it up

1. Make a confidential client on your server with the standard flow, PKCE (S256) and RS256, and the redirect address shown in Settings: `${PUBLIC_BASE_URL}/api/v1/auth/company/callback`.
2. Enter the server address (issuer), client ID and client secret. The issuer has to be exactly what the server calls itself.
3. Add a button for each provider on your server. Its short name is sent as `kc_idp_hint`, so Keycloak opens that provider directly. Without buttons there is one general button.
4. Press **Test the connection**, then switch on **Show the buttons**.

## Who gets in

- **Someone who signed in this way before:** by issuer and subject, whatever their email is now.
- **An existing account, the first time:** linked at once when the server says the email is verified *and* SampTrek had confirmed the account's own email earlier. Otherwise the person enters the account's password once.
- **No account:** refused, or, with **Register a new company**, a short form that makes a normal registration. It waits under **Registrations**, or Automation approves it. This choice exists only while registration is open. After approval the same button signs in.

Two-step sign-in, paused organisations, deactivated people and organisations with "Single sign-on only" are handled as with a password. **Super Admins and console admins can never sign in this way.** The phone app does not show these buttons yet, and neither does a client's own branded address.

## How it is built

- `apps/api/src/company-sign-in`: settings and test (`company-oidc.ts`), sign-in (`company-sign-in.ts`). The public form and this one share `super-admin/registration.ts`.
- `CompanyOidc` holds the settings, with the secret encrypted; it is never sent back. Changing the issuer or client ID needs the secret again. `CompanyOidcStep` holds one sign-in under way, usable once, for 10 minutes. `CompanyOidcEvent` holds the newest 20 sign-ins. Links are `SsoIdentity` rows with the provider `oidc`.
- In production only `https://` and public addresses are used, and redirects are not followed.
