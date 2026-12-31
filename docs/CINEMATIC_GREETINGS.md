# Cinematic greetings

Kunal 2026-12-31: greetings must feel like a premium opening sequence, tell a short story, have
sound, and work on every screen without overlaps. Ordinary notifications (the bell) stay separate.

## What plays, and when
One reusable stage (`apps/web/components/greeting/stage.tsx`) plays one scene at a time:

1. atmosphere: the theme sky opens like an iris, drifting light orbs (follow the pointer), letterbox bars, particles
2. the theme emblem rises in, a light streak crosses
3. the opening line writes itself letter by letter (breaks only between words)
4. the main title enters with the scene animation: letters, rise, zoom, wave or split
5. a light line draws, the subtitle slides up, then the supporting message
6. story cards: achievements, or today's real numbers (live projects, completes, revenue)
7. Let's go, Replay, sound switch; closes by itself after ~12 s (touching it holds it), exits through an iris

Every element is laid out from the start and hidden until its moment, so nothing jumps.
Reduced motion or Motion: Essential gives a calm still version.

Triggers (`components/shell/cinematic-intro.tsx`): after sign-in, the first visit of the day,
and occasions. Priority: birthday > work anniversary > festival > announcement > first sign-in >
achievement > appreciation > welcome back > time of day. Each greeting is remembered per day on the
device (`samptrek.greet.seen.<user>`), so refresh or navigation never replays it. Never for login-as,
Super Admin observe, portals, or two-step setup; never over the product tour.

## Library and themes
`apps/web/lib/greetings.ts`: 13 categories, 13 themes (sunrise, daylight, dusk, midnight, welcome,
return, celebration, milestone, festive, newyear, trophy, gratitude, spotlight), 5 title animations,
built-in lines per category (a different line each day), built-in fixed-date festivals (New Year's
Eve, New Year) and festival templates (Diwali, Holi, Eid, Christmas, Independence Day).
Placeholders: `{first}`, `{org}`, `{years}`, `{n}`, `{what}`.

## Sound
`apps/web/lib/greeting-sound.ts`: original sounds made with the Web Audio API (no files, nothing to
license): chime, sparkle, celebrate, ambient, fanfare. Nothing plays until the person turns sound on
(the click also satisfies browser autoplay rules); the choice and volume are saved in preferences
(`greetSound`, `greetVolume`). One sound at a time, never while the tab is hidden, under 4 s.

## Data (API `apps/api/src/greetings/greetings.ts`)
- `GET /greetings/today?date=YYYY-MM-DD&offset=<minutes east of UTC>`: first sign-in, days away,
  birthday, anniversary years, achievements since the last visit (projects closed, organisation
  complete milestones crossed), custom greetings for today and the person's role. Real records only.
- `User.previousLoginAt` (set at sign-in; epoch 0 = first sign-in ever), `User.birthday` ("MM-DD",
  no year), `User.joinedOn` (else account creation date), `Organization.greetingSettings`, model `Greeting`.
- Admin: `GET/PUT /greetings/settings`, `GET/POST/PATCH/DELETE /greetings`, `GET /greetings/people`,
  `PATCH /greetings/people/:id`. Person: `GET/PUT /greetings/me` (own birthday).
- Birthdays only ever greet the person; admins see them in Settings → Greetings; the audit log
  records that a birthday was set, never the date.

## Screens
- Settings → Greetings (admins): how often, welcome-back days, built-in festivals, categories on/off,
  custom greetings (theme, animation, sound, dates, yearly, roles, draft/published, preview),
  birthdays and joining dates, built-in library with preview.
- Appearance & Themes → Cinematic greetings (everyone): every sign-in / once a day / off, occasions,
  sound and volume with Test sound, own birthday, Replay today's greeting, preview of all 12 themes.

## Tests
`apps/api/test/unit/greetings.spec.ts`, `apps/api/test/e2e/greetings.e2e.spec.ts`,
`apps/web/scripts/check-greetings.ts` (in `pnpm test`).
