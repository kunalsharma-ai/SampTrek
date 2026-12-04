# Connecting SampTrek to Supply360

Supply360 (repository `kunalsharma-ai/Supply360new`) imports projects from SampTrek, invites people from
the Sampledge panels and sends their outcomes back. Everything it needs already exists in SampTrek; it is set up
in the UI on both sides, never in `.env`.

## In SampTrek

1. **Settings → Developers**: create an API key with only `projects:read`, `sessions:read` and `quotas:read`.
2. **Vendors**: add a vendor for Supply360 and note its code. Add it to the markets of each project that should
   get Supply360 sample, and make the link ACTIVE.
3. Open the vendor's page. Under **Details, redirects and callback**, an admin presses **Show secret** next to
   **Callback signing secret** and copies it. This secret signs every server-to-server callback to the vendor
   (`X-Projexa-Timestamp`, `X-Projexa-Signature` = hex HMAC-SHA256 of `{timestamp}.{full URL}.{body}`).
4. **Settings → Developers → Webhooks** (optional, makes HOLD/CLOSED reach Supply360 at once): add Supply360's
   webhook URL with the `project.status_changed` event and copy the `whsec_…` secret it shows once.

## In Supply360

1. **SampTrek Integration** (`/sources`): add a LIVE connection with SampTrek's address, the `pjx_…` key and the
   vendor code from step 2. Projects are polled every few minutes; **Sync** fetches them at once.
2. Paste the callback signing secret from step 3 on the connection.
3. If you added the webhook, paste its `whsec_…` secret on the connection too.
4. Copy the callback URL template and the redirect URLs Supply360 shows into the Supply360 vendor in SampTrek.
5. For each market, a project manager approves the entry link (with `[UID]`) in Supply360 before launch.
