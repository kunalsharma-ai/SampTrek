# Automatic company logos

Clients and vendors get their logo automatically from the company's **own website**.

## How it works

1. When a client or vendor is created, imported, or its website / contact email changes, the
   server fetches the logo in the background (`apps/api/src/parties/auto-logo.ts`).
2. The domain comes from the **website**; without one, from a contact email at the company's own
   domain (free mail such as Gmail, Outlook or Zoho is ignored).
3. It reads the home page and picks the best icon the site publishes: apple-touch-icon, then
   large sized icons, then SVG, then smaller icons, then `/apple-touch-icon.png` and `/favicon.ico`.
   The image is checked by its bytes (PNG, JPEG, GIF, WebP, SVG without scripts) and the 200 KB cap.
4. It is saved as the normal logo (`PartyLogo`, `source: "auto"`, `sourceUrl`), so it is cached in
   the database and shown everywhere like an uploaded logo, with its proportions kept.

Safety: only public addresses are fetched (no private or local IPs), at most 4 redirects, 6 seconds
and a size cap per request.

## Upload, replace, missing

- **Upload by hand** stays available and always wins: an uploaded logo (`source: "upload"`) is never
  replaced automatically.
- **Get logo from website** on the logo control fetches it again; it asks before replacing an
  uploaded logo.
- If no usable logo is found, nothing is saved and the initials badge stays; the button explains why.
- Master data → **Company logos** shows how many clients and vendors have a logo and offers
  **Fill in missing logos** (up to 200 each run).

## Settings → Integrations → Company logos

- **Automatic logos**: on (default) or off.
- **Brandfetch client ID** (optional, free): lets the client/vendor form suggest the company's website
  from its name. Only the website the user picks is saved; search results are not stored, as
  Brandfetch's terms require. Without it, the website is suggested from the contact email domain.

No paid service is needed. (The old free Clearbit logo API was shut down on 2025-12-01.)
