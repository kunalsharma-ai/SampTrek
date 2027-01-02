# The SampTrek website

The public website that explains SampTrek, rebuilt from scratch on 2027-01-02 (the earlier `/home` design was removed). Signed-out visitors of the application's own address (`/`) are sent to `/home`; every other application address still goes to sign in. A white-labelled address (Settings → Branding, custom domain) never shows the website and goes to its own sign-in.

## Pages

| Address | What it is for |
|---|---|
| `/home` | Hero "Turn every project into progress." with a real dashboard, capability ribbon, project-flow illustration (click a stage or a task), six USPs, before/after switch, the nine-step project journey with a screen that follows the scroll, capability explorer (what / how / problem / time saved / why better), security chapter with a who-sees-what demo, what's new, product tour, who it is for, Samp family, FAQ, closing call |
| `/platform` | Platform overview: project road, capability explorer, all 13 capabilities in detail, "not in SampTrek yet", tour, Kanban board |
| `/how-it-works` | The nine steps from sign-up to a closed project (HowTo structured data) |
| `/features`, `/features/<slug>` | Twelve feature pages, one per service, each with its own keyword cluster, sections, benefits, FAQ and related links |
| `/security` | Respondent checks, role-based access demo, account and platform security, privacy, FAQ |
| `/why-samptrek` | Conventional way vs SampTrek, ten reasons, what only SampTrek does |
| `/pricing` | The plans and prices of the Master Console, with a comparison (PLANS_AND_PRICES.md) |
| `/about` | About SampTrek, industry applications, four use cases, Samp family |
| `/support` | Help & Support and contact (unchanged page) |
| `/login`, `/register`, `/forgot-password`, `/set-password` | Sign-in pages in one shared frame (below) |

## Where things are

| What | Where |
|---|---|
| All website text | `lib/site-content.ts` (features, USPs, steps, checks, capabilities, FAQ, feature pages) |
| Page titles and descriptions | `lib/site-pages.ts` (site pages) and `FEATURE_PAGES` in `lib/site-content.ts`; Super Admin can override (docs/WEBSITE_SEO.md) |
| Pages | `app/(site)/…` with the shared header, footer and motion in `app/(site)/layout.tsx` |
| Look | `app/(site)/site.css`, scoped to `.st`, independent of the in-app themes |
| Parts | `components/site/` (header, footer, parts, steps, tour, compare, flow demo, capability explorer, access demo, shield) |
| Screens | `public/site/screens/*.webp`: real SampTrek pages (1920×1200, WebP q80), captured from a local copy filled with an invented company. Retake after visible changes. |
| Social card | `public/site/og/samptrek-og.jpg` (1200×630) |
| Fonts | `public/fonts/` with their OFL licences |

## Design system

- Colour chapters taken from the logo: night ink `#0c0a1d`, warm paper `#f7f2e8`, sun `#fee440`, candy `#f15bb5`, grape `#9b5de5`, sky `#0bc5ff`, mint `#00e0bd`. Each section has its own identity (bento USPs, switch rows, sticky scroll story, tab explorer, vault, sideways cards, numbered rows, editorial FAQ) so no card layout repeats everywhere.
- Type: **Unbounded** (display and headings), **Schibsted Grotesk** (text, buttons), **Instrument Serif italic** (accent words), **Martian Mono** (labels, captions). None of the usual default fonts (Kunal, 2027-01-01).
- Scale: hero `clamp(2.5rem, 6.4vw, 5.6rem)`, section `clamp(2rem, 4.4vw, 3.6rem)`, card titles 1.1–1.5rem, body 17px, captions 0.86rem, labels 0.7rem mono.
- Screens always sit in a browser frame at their own 16:10 shape; nothing is drawn on top of them and no screen overlaps text.

## Motion

- Reveal on scroll (`data-rise`, IntersectionObserver), the hero word change, the hero screen flattening as it scrolls in (CSS scroll-driven, where supported), the scroll-following journey screen, tab cross-fades, the before/after flip, marquee ribbon, rotating shield, CTA colour wheel, hover lifts and arrow nudges.
- Transform and opacity only; sections off screen pause their loops (`data-off`). Reduced motion turns it all off. Without JavaScript all content is visible.

## Sign-in pages

`app/(auth)/layout.tsx` wraps sign in, create account, forgot password and set password in `AuthFrame` (`components/auth-shell.tsx`): a dark showcase panel with a real screen and three true security points, and the form column on the visitor's theme. The panel stays mounted between these pages; its words cross-fade and the form slides out and in. All sign-in logic (SSO, two-step codes, registration steps, reset tokens) is unchanged. The SampConnect one-click pages still use `AuthShell`, which brings its own frame.

## Rules

- Only features that are live in SampTrek; what was asked for but does not exist is listed under "Not in SampTrek yet" (subtasks, milestones as items, workload planning, budgets and expenses). No customer names, no invented numbers, no ratings or reviews, no certifications.
- Security claims are checked against the code: bcrypt password hashes, http-only session cookies, two-step sign-in with lockout, SSO with PKCE, server-side role and plan checks, AES-256-GCM for integration keys and two-step secrets (backups when a passphrase is set), audit log, sign-out everywhere.
- "Create account" shows while registration is open (`GET /public/register`), otherwise "Ask for access" (`/support#contact`).

## Keeping it light

- `/home` first load is 132 kB of JavaScript (104 kB shared with every page); pages are rendered on the server and refreshed every minute.
- Only the first screen of a page loads at once; all other pictures are lazy, with width and height set so nothing shifts.
- Three font files are preloaded; the rest load on use with `font-display: swap`.
