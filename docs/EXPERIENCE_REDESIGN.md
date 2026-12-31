# SampTrek experience redesign (December 2026)

Kunal's brief (thread "Redesign SampTrek's entire look and feel", 2026-12-31): a premium, cinematic, multicolour look for the whole app, with no change to features, data, APIs or permissions.

## What changed

| Area | Where | What |
|---|---|---|
| Themes | `lib/theme.ts` | 15 themes in 5 families (Multicolour, Gradient, Futuristic neon, Glassmorphism, Minimal premium). New: Nebula Fusion (new default), Aurora Borealis, Sunset Boulevard, Cyber Neon, Deep Ocean, Prism Glass. Each palette has a third accent (`--accent3`) used only for glows, gradients and illustrations, never for text. All 30 palettes pass WCAG AA (`pnpm check:themes`). |
| Vivid look | `app/globals.css` | The old Neon-only glass/gradient styling now applies to every non-minimal theme (`[data-vivid='on']`). Gradients behind white text use `--neon-a/--neon-b`, computed from the theme's saturated accents and darkened only as far as white text needs. |
| Preferences | API `auth/preferences.ts`, web `lib/theme.ts` | New `backdrop` (`aurora`, `mesh`, `grid`, `plain`) and `intro` (`every`, `daily`, `off`). Saved per user like the rest; old saved themes keep working. |
| Appearance & Themes | `app/(app)/settings/appearance` | Renamed from Theme Studio. Mode cards, theme gallery with family filter and **Preview before apply** (whole app, nothing saved until Apply), background scenes, one-click accent pairs, custom colours, layout, motion, welcome intro with Play it now. |
| Sections | `lib/sections.ts`, `app/experience.css` | Every page belongs to a section (Dashboard, Clients, Vendors, Projects, Fieldwork, Reports, Finance, Workspace, Help, Admin, Appearance, Account). Each has two colours (`--sec-a/--sec-b`), an icon and a 3D illustration. |
| Page header | `components/ui.tsx` `PageHeader` | A band in the section colours: icon tile, section name, title, subtitle, the section illustration (own column, 2xl screens) and actions. Every page that uses `PageHeader` gets it. `Empty` shows the section illustration. |
| Illustrations | `components/illustrations.tsx` | Isometric 3D vector scenes drawn in section colours: no image downloads, sharp at any size, `aria-hidden`. |
| Top bar | `app/(app)/layout.tsx` | Section + page name, search, one **Create** menu (project, bid), copilot, notifications, Help, theme quick switch, insights (xl), account. Language moved into the account menu. |
| Sidebar | `components/shell/sidebar.tsx` | Coloured icon tiles per section, gradient pill + live dot on the current page, sub menus open and close smoothly (closed ones are `inert`), 280 px wide so labels are not cut. |
| Backdrop | `components/backdrop.tsx` | Aurora (drifting light), Mesh, Grid (perspective floor) or Plain, behind every page and the sign-in pages. |
| Loading | `components/logo-loader.tsx` | Animated SampTrek mark with orbit rings. Full screen only while the session is checked; inline above skeletons elsewhere (`Loading`). No new loading steps were added. |
| Welcome | `components/shell/cinematic-intro.tsx` | After each sign-in (or once a day, or never): logo flight, greeting, today's real numbers from `/dashboard/snapshot`, "Projects on track.", ~8 s. Skip intro button and Esc; "Don't play this again" saves `intro: off`. Never for login-as, observe mode or before required MFA setup. The product tour waits until it ends. |
| Sign-in pages | `components/auth-shell.tsx`, `components/auth-field.tsx`, `app/login`, `app/register`, `app/forgot-password`, `app/set-password` | Cinematic scene telling the SampTrek story (3D cube on sign in, journey path on register, lock on reset) with parallax; glass form card; Help & FAQ, theme and language at the top. Live validation: green tick when valid, red border + icon + words when not, shake on wrong details, "Signed in" success state; Caps Lock warning; show/hide password; Remember my email (address only); clear network / server / too-many-tries messages. Wrong credentials still show the server's generic "Wrong email or password". Register is three steps with progress, review and a "what happens next" confirmation; the API request is unchanged. Password strength meter on set-password and change-password. |
| Help & Support | `lib/faq.ts`, `components/support-center.tsx`, `app/support`, `app/(app)/help` | 9 FAQ categories (40+ answers), search, getting started, contact support and feedback via the organisation's support email (Settings → Branding), service status link. Public at `/support`; in the app on Help above the screenshot guides. The older fieldwork FAQ is one category (single source). |
| Dashboard | `app/(app)/page.tsx`, `components/dashboard/overview.tsx` | Greeting title, today's pulse line, numbers that count up, status-coloured cards (green live, orange hold, red closed, blue test). |
| Motion | `app/experience.css` | Page transitions, staggered cards, lift on hover, sub menu and FAQ open/close. Transform and opacity only. Motion: Essential and the device's reduced-motion setting stop it. |

## Not included (needs a decision)

- **Terms and Privacy acceptance on registration**: there are no Terms or Privacy Policy pages to link to yet. Add them, then a required checkbox on step 3.
- **Password on registration**: companies register first and choose the password from the approval email (unchanged flow); the strength meter is on that page.
- **Photographic 3D renders**: the 3D visuals are vector/CSS so pages stay fast and follow every theme.
