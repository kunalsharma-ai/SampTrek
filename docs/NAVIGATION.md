# Navigation: menu, sidebar and section switching

Kunal's brief of 2026-12-31: menu items sometimes did not open their page, and each menu section should
have its own design, colour and animation, all driven by one central navigation config.

## What was wrong (root causes found by clicking every item with Playwright)

1. **An invisible favourite star sat on top of every menu link.** The star button was `opacity: 0` but still
   clickable over the right ~30 px of each row. Clicking there pinned or unpinned the page instead of opening it.
   In the first audit, 36 of 36 clicks near the right edge did not open the page.
2. **The whole menu was rebuilt on every re-render.** `Item`, `Group` and `Heading` were components defined inside
   the `Sidebar` render, so each badge refresh (every 30 s and 120 s), saved preference or page change created new
   component types and React threw the menu away and mounted it again under the pointer.
3. **Rows moved under the pointer.** The group of the open page was forced open and every other group forced
   closed, so opening a page in one group collapsed the group you came from and the next click landed on a
   different row (for example, a click aimed at Won bids hit nothing, a click aimed at Client report hit
   Conversion report).
4. **Icon-only mode drew a squeezed sub menu.** `.nav-sub { display: grid }` in `experience.css` beat Tailwind's
   `lg:hidden`, so in icon-only mode the open group's pages were still drawn, 10 px wide, and swallowed clicks.

## What replaced it

- **One config:** `apps/web/components/shell/nav.ts`
  - `NAV`: every page, with its group, icon, search keywords and who may see it (`editorsOnly`, `adminOnly`, `feature`, `superAdminOnly`).
  - `NAV_GROUPS`, `NAV_GROUP_LABEL`, `NAV_GROUP_ICON`, `NAV_SECTIONS`: order, heading, icon, colour set and animation of each section.
  - `visibleNav()`: the permission filter. It is unchanged, and the API still checks every request itself.
  - `activeItem()`: the one entry a page belongs to (longest match), so two entries are never lit together.
  - `breadcrumbsFor()`, `searchNav()`, `readRecent()` / `recordRecent()`.
  - Users of the config: the sidebar, the phone drawer, icon-only mode, menu search, Ctrl K search,
    favourites, recently visited pages, header breadcrumbs and title, and the page's feature gate in
    `app/(app)/layout.tsx`. Pages keep no menu logic of their own.
- **Sidebar** (`components/shell/sidebar.tsx`)
  - Row components live at module level and are memoised, so a refresh updates rows in place.
  - The star has its own column beside the link. It can only be clicked while it shows (pointer over the row,
    keyboard focus, or already pinned); on touch screens it is always visible.
  - Groups open and close only when you click them. Opening a page opens its group; nothing closes by itself.
    The open groups are remembered in this browser (`samptrek:nav-open`).
  - Expand all / collapse all button, and a "Find a page" menu search (Enter opens the first match, Esc clears).
  - Icon-only mode draws only icons. Each icon has a tooltip; a main menu opens a fly-out with its pages, and a
    small arrow marks icons that open a list rather than a page.
  - Phone drawer: closes when a page opens, on Esc, or on the backdrop.
  - The open page is scrolled into view in the menu after direct links, back/forward and refresh.
- **Section identity:** each section has its own colours (`lib/sections.ts`, `--sec-a`/`--sec-b`), icon tile,
  open-group edge, gradient active pill and its own icon motion, played once on hover or when its page opens:
  Main lifts, Projects & fieldwork pulses, Report bars bounce, Finance flips like a coin, Work wiggles and
  Admin turns like a gear (`app/nav.css`).
- **Header:** a sidebar toggle (icons only / full menu), section tile, breadcrumbs (`Section › Page › Details`)
  and the page title, followed by search, Create, copilot, notifications, help, theme, insights and the account
  menu.
- **Page transition:** a short slide when you move to another section and a soft fade inside one. It never
  starts from a blank page (it starts at 35–55 % opacity).
- **Ctrl K search:** shows Favourites and Recently visited (menu pages only, never project or client names,
  kept per person in this browser) above Go to. Client and vendor results now open their dashboards.

## Motion and load

- Only transform and opacity are animated. Nothing loops, and there is no blur.
- Motion: Essential and the device's reduced-motion setting turn all of it off.

## Tests (Playwright, local stack)

Every check below was run as admin and as PM:

- **Every menu item, clicked on its label and on its right edge:** 37/37 and 37/37 open on the first click
  with the right item lit. No favourites changed.
- **Back/forward:** the address and the lit item always agree.
- **Direct addresses with refresh** (`/reports/vendor`, `/settings/team`, `/payables`, `/projects/board`):
  the right item is lit and in view, and the breadcrumbs are right.
- **Icon-only mode:** tooltips on every icon, fly-outs for all 5 groups, 9/9 clicks open the right page.
- **Phone (390 px):** drawer opens, groups open, the page opens and the drawer closes.
- **Menu search, expand all and collapse all, Ctrl K favourites and recent pages:** checked.
- **Permissions:** PM sees 27 items and none of the admin-only pages.
- **Console:** 0 errors.

## Constellation design (Kunal's choice, 2027-01-01)

Kunal rejected the boxed group panels ("do not give this type of boxing frames") and, out of two concepts
(Constellation and Prism dock, previews in `previews/menu-concepts-2027-01-01/`), chose **Constellation**.
It is styled in `app/nav.css` under `.cst`:

- **Rail:** always dark, in every theme, so the glow reads. It has a static star field and three soft colour
  clouds that drift slowly (transform only, no blur).
- **Sections:** a glowing orb on one spine line that runs through all the section colours. The name is in spaced
  gradient capitals, with the number of pages beside it. The section of the open page pulses a ring three times.
- **Pages:** plain lines of text, with no boxes or pills. On hover, a beam grows from the spine and the row slides.
  The open page gets a comet on the spine and gradient text.
- **Pinned pages** (favourites): glowing orbs under the search line. Pin or unpin a page with its star.
- **Search:** a single underline that lights up in the section colours.
- **Icons-only mode:** round glowing icons, with section orbs carrying their icon and fly-outs in the same night sky.
- **Motion settings:** Motion: Essential and reduced-motion stop all of it.

All behaviour from the sections above is unchanged. The menu was re-tested: 38/38 items open on the first click
(label and right edge), icons-only 9/9, phone 6/6, PM sees no admin pages, and there were 0 console errors.
