# The SampTrek website

The public page that explains SampTrek: `/home` (`app/home`). Signed-out visitors of the application's own address (`/`) are sent there; every other address still goes to sign in. A white-labelled address (Settings → Branding, custom domain) never shows it and goes to its own sign-in.

## Sections

Header (Product, Features, How it works, Who it is for, Plans, Questions, Help; theme switch; Sign in; Create account while registration is open) → hero with a real dashboard screen and the moving live-fieldwork scene → the project's road (won bid to invoice) with four facts → real screens with tabs (moves on by itself until the visitor picks one) → problems it takes off your desk, each with an animated emblem → how it works in 10 steps → features (only live ones) → before and after → the Samp family (SampBidx, SampConnect, SampAudience, Supply360) → who it is for → plans → questions → closing call → footer.

## Where things are

| What | Where |
|---|---|
| All text | `lib/site-content.ts` (change the website here) |
| Layout and behaviour | `components/site/site.tsx` |
| Look | `app/home/site.css` (scoped to `.site`, dark and light follow the visitor's mode) |
| Screens | `public/site/screens/*.webp`: real SampTrek pages at 1440×900, dark mode, captured from a local copy filled with an invented company. Retake after visible changes. |
| Animation | `components/live-scene.tsx` (hero scene), `components/art.tsx` (emblems), `app/motion-art.css` |
| Samp marks | `public/site/apps/*.svg` (from SampBidx), `public/brand/sampaudience/` |

## Rules

- Only features that are live in SampTrek; no customer names, no invented numbers. The small cards on pictures are examples and are hidden from screen readers.
- Plans come from `GET /public/register` (the Super Admin's active plans and trial length). When registration is closed, the page offers Contact us (`/support#contact`) instead of Create account. A plan picked on the website starts selected on `/register?plan=<code>`.
- Motion: one reveal per section, the hero headline, floating cards, the road light, the screen tabs. Transform and opacity only; reduced motion and Motion: Essential stop all of it.

## Keeping it light

- No 3D library and no artwork images: the emblems and the hero scene are CSS and inline SVG.
- `/home` first load is 137 kB of JavaScript (103 kB of it shared with every page). Only the hero screen loads at once; every other screen picture is lazy.
- Sections that are off screen use `content-visibility: auto`, so the browser does not draw them until the visitor scrolls near.
- Emblems, moving scenes and website sections pause every animation while they are off screen (an IntersectionObserver sets `data-on`), and the scene's SVG motion paths pause with them.
- Animations move only `transform` and `opacity`. The page-stage glow inside the app runs three times and then rests; emblems use a handful of composited transforms. Auto-advancing tabs pause when the tab is hidden.
- Appearance → Animation level → Essential, or the device's reduced-motion setting, stops all animation.
