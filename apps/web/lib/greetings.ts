/**
 * Cinematic greetings (docs/CINEMATIC_GREETINGS.md): categories, visual themes, title animations,
 * sound cues and the built-in message library. The greeting stage (components/greeting/stage.tsx)
 * plays a Scene; compose() turns what the API knows about today (GET /greetings/today) into the
 * one scene to play. Admins add their own greetings in Settings → Greetings; a custom greeting for
 * a category replaces the built-in lines for it.
 *
 * Ordinary notifications (the bell) are separate and never use this.
 */

export const CATEGORIES = [
  'first', 'welcome', 'morning', 'afternoon', 'evening', 'night', 'back',
  'birthday', 'anniversary', 'festival', 'achievement', 'appreciation', 'announcement',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  first: 'First sign-in',
  welcome: 'Welcome (every sign-in)',
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
  night: 'Late night',
  back: 'Welcome back (after days away)',
  birthday: 'Birthday',
  anniversary: 'Work anniversary',
  festival: 'Festival or special day',
  achievement: 'Achievement or milestone',
  appreciation: 'Appreciation',
  announcement: 'Announcement',
};

export const THEME_IDS = ['sunrise', 'daylight', 'dusk', 'midnight', 'welcome', 'return', 'celebration', 'milestone', 'festive', 'newyear', 'trophy', 'gratitude', 'spotlight'] as const;
export type GreetTheme = (typeof THEME_IDS)[number];

export type Emblem = 'sun' | 'sunburst' | 'moon' | 'stars' | 'mark' | 'door' | 'gift' | 'medal' | 'lantern' | 'fireworks' | 'trophy' | 'heart' | 'megaphone';
export type Particles = 'dust' | 'motes' | 'stars' | 'fireflies' | 'confetti' | 'sparks' | 'petals' | 'embers';

export interface ThemeLook {
  label: string;
  /** Three sky colours, top-left to bottom-right. */
  sky: [string, string, string];
  /** Glow colour for orbs, streaks and title gradient. */
  glow: string;
  /** Second title gradient colour. */
  glow2: string;
  emblem: Emblem;
  particles: Particles;
}

export const THEMES: Record<GreetTheme, ThemeLook> = {
  sunrise: { label: 'Sunrise gold', sky: ['#2a1250', '#c2410c', '#fbbf24'], glow: '#fde68a', glow2: '#fb923c', emblem: 'sun', particles: 'dust' },
  daylight: { label: 'Bright daylight', sky: ['#0c4a6e', '#0891b2', '#5eead4'], glow: '#ecfeff', glow2: '#a7f3d0', emblem: 'sunburst', particles: 'motes' },
  dusk: { label: 'Evening dusk', sky: ['#1e1b4b', '#6d28d9', '#db2777'], glow: '#f5d0fe', glow2: '#fda4af', emblem: 'moon', particles: 'fireflies' },
  midnight: { label: 'Midnight stars', sky: ['#020617', '#1e1b4b', '#312e81'], glow: '#c7d2fe', glow2: '#67e8f9', emblem: 'stars', particles: 'stars' },
  welcome: { label: 'Brand welcome', sky: ['#160b3a', '#6c3cf0', '#2f6bff'], glow: '#e0e7ff', glow2: '#f0abfc', emblem: 'mark', particles: 'sparks' },
  return: { label: 'Welcome back', sky: ['#042f2e', '#0f766e', '#6d28d9'], glow: '#ccfbf1', glow2: '#c4b5fd', emblem: 'door', particles: 'motes' },
  celebration: { label: 'Birthday celebration', sky: ['#4a044e', '#be185d', '#f59e0b'], glow: '#fef3c7', glow2: '#f9a8d4', emblem: 'gift', particles: 'confetti' },
  milestone: { label: 'Milestone anniversary', sky: ['#1c1917', '#78350f', '#d97706'], glow: '#fef3c7', glow2: '#fcd34d', emblem: 'medal', particles: 'sparks' },
  festive: { label: 'Festive lights', sky: ['#3b0764', '#9a3412', '#eab308'], glow: '#fef9c3', glow2: '#fdba74', emblem: 'lantern', particles: 'embers' },
  newyear: { label: 'New Year fireworks', sky: ['#020617', '#1e3a8a', '#7c3aed'], glow: '#fef9c3', glow2: '#f0abfc', emblem: 'fireworks', particles: 'sparks' },
  trophy: { label: 'Achievement gold', sky: ['#0f172a', '#4338ca', '#ca8a04'], glow: '#fef08a', glow2: '#a5b4fc', emblem: 'trophy', particles: 'confetti' },
  gratitude: { label: 'Warm appreciation', sky: ['#4c0519', '#be123c', '#fb7185'], glow: '#ffe4e6', glow2: '#fecdd3', emblem: 'heart', particles: 'petals' },
  spotlight: { label: 'Announcement spotlight', sky: ['#0b1120', '#1d4ed8', '#0ea5e9'], glow: '#e0f2fe', glow2: '#93c5fd', emblem: 'megaphone', particles: 'motes' },
};

/** How the main title enters. */
export const ANIMATIONS = ['letters', 'rise', 'zoom', 'wave', 'split'] as const;
export type TitleAnimation = (typeof ANIMATIONS)[number];
export const ANIMATION_LABEL: Record<TitleAnimation, string> = {
  letters: 'Letters flip in one by one',
  rise: 'Words rise out of soft focus',
  zoom: 'Cinematic zoom from depth',
  wave: 'Golden wave across the letters',
  split: 'Halves slide together',
};

/** Short original sounds made in the browser (lib/greeting-sound.ts): no audio files are downloaded. */
export const SOUNDS = ['chime', 'sparkle', 'celebrate', 'ambient', 'fanfare', 'none'] as const;
export type SoundId = (typeof SOUNDS)[number];
export const SOUND_LABEL: Record<SoundId, string> = {
  chime: 'Gentle welcome chime',
  sparkle: 'Soft sparkle',
  celebrate: 'Celebration',
  ambient: 'Calm ambient pad',
  fanfare: 'Milestone fanfare',
  none: 'No sound',
};

export interface CategoryDefault { theme: GreetTheme; animation: TitleAnimation; sound: SoundId; priority: number }
/** Higher priority wins when several greetings apply on the same day. */
export const CATEGORY_DEFAULTS: Record<Category, CategoryDefault> = {
  birthday: { theme: 'celebration', animation: 'wave', sound: 'celebrate', priority: 100 },
  anniversary: { theme: 'milestone', animation: 'zoom', sound: 'fanfare', priority: 90 },
  festival: { theme: 'festive', animation: 'wave', sound: 'celebrate', priority: 80 },
  announcement: { theme: 'spotlight', animation: 'rise', sound: 'chime', priority: 75 },
  first: { theme: 'welcome', animation: 'letters', sound: 'ambient', priority: 70 },
  achievement: { theme: 'trophy', animation: 'zoom', sound: 'fanfare', priority: 60 },
  appreciation: { theme: 'gratitude', animation: 'rise', sound: 'sparkle', priority: 55 },
  back: { theme: 'return', animation: 'split', sound: 'chime', priority: 50 },
  welcome: { theme: 'welcome', animation: 'letters', sound: 'chime', priority: 20 },
  morning: { theme: 'sunrise', animation: 'rise', sound: 'chime', priority: 10 },
  afternoon: { theme: 'daylight', animation: 'split', sound: 'sparkle', priority: 10 },
  evening: { theme: 'dusk', animation: 'letters', sound: 'ambient', priority: 10 },
  night: { theme: 'midnight', animation: 'zoom', sound: 'ambient', priority: 10 },
};

export interface Lines { eyebrow: string; title: string; subtitle: string; message: string }

/**
 * Built-in library. Placeholders: {first} first name, {org} workspace name, {years} anniversary
 * years ("3 years"), {n} a count, {what} what was achieved. A different line is chosen each day.
 */
export const LIBRARY: Record<Category, Lines[]> = {
  morning: [
    { eyebrow: 'Good morning, {first}', title: 'A Fresh Chapter Begins.', subtitle: 'A new day, a new opportunity.', message: 'Every new day brings a chance to learn, achieve and move forward. Let\u2019s make today count.' },
    { eyebrow: 'Good morning, {first}', title: 'Rise, Shine & Make Today Extraordinary.', subtitle: 'Your workspace is warmed up and ready.', message: 'Your projects, quotas and vendors are exactly where you left them. Pick the first win of the day.' },
    { eyebrow: 'Good morning, {first}', title: 'Your Next Great Achievement Starts Today.', subtitle: 'The field is open. The data is waiting.', message: 'Small steps before lunch become finished projects by Friday. Let\u2019s get moving.' },
  ],
  afternoon: [
    { eyebrow: 'Good afternoon, {first}', title: 'Keep Your Momentum Alive.', subtitle: 'Half the day done, the best half to go.', message: 'Your projects kept moving while you were away. Here is where things stand.' },
    { eyebrow: 'Good afternoon, {first}', title: 'Every Step Forward Creates New Possibilities.', subtitle: 'Steady hands keep projects on track.', message: 'Check the live counts, nudge a vendor, close a quota. Progress loves consistency.' },
  ],
  evening: [
    { eyebrow: 'Good evening, {first}', title: 'Celebrate Today\u2019s Progress.', subtitle: 'Another day of growth, another reason to smile.', message: 'Take a moment to see how far today went. Tomorrow builds on every complete you collected.' },
    { eyebrow: 'Good evening, {first}', title: 'The Day Is Closing Beautifully.', subtitle: 'Wrap up with clarity, leave with calm.', message: 'Review the numbers, hand over what is open, and let the field run gently overnight.' },
  ],
  night: [
    { eyebrow: 'Working late, {first}?', title: 'The Quiet Hours Are Yours.', subtitle: 'The field never sleeps, and neither does SampTrek.', message: 'Everything is on track. Finish what matters most and get some rest.' },
    { eyebrow: 'Hello, night owl', title: 'Calm Skies, Clear Focus.', subtitle: 'Your workspace kept the lights on for you.', message: 'Quotas and redirects are being watched around the clock. Make this session count.' },
  ],
  welcome: [
    { eyebrow: 'Welcome, {first}', title: 'Welcome to {org}.', subtitle: 'Your journey to smarter work starts here.', message: 'Projects on track, vendors in sync and every complete accounted for.' },
    { eyebrow: 'Hello, {first}', title: 'Great to Have You With Us!', subtitle: 'Ready to make today productive?', message: 'Everything you need for fieldwork is one click away.' },
  ],
  first: [
    { eyebrow: 'Welcome aboard, {first}', title: 'Welcome to SampTrek!', subtitle: 'Your journey to smarter work starts here.', message: 'This is where projects, vendors, quotas and invoices come together. Let\u2019s take the first step.' },
    { eyebrow: 'Hello, {first}', title: 'Great to Have You With Us!', subtitle: 'Your {org} workspace is ready.', message: 'Every project you run here stays on track, from the first click to the final invoice.' },
  ],
  back: [
    { eyebrow: 'Look who\u2019s back!', title: 'Your Workspace Is Ready.', subtitle: 'Welcome back, {first}. It\u2019s been {n} days.', message: 'Pick up where you left off and make your next move count.' },
    { eyebrow: 'Welcome back, {first}', title: 'We Kept Everything on Track.', subtitle: '{n} days away, not a single complete lost.', message: 'Here is what moved while you were out. Jump straight back in.' },
  ],
  birthday: [
    { eyebrow: 'Happy birthday, {first}!', title: 'Today Is All About You.', subtitle: 'From all of us at {org}.', message: 'Thank you for everything you bring to the team. Wishing you a wonderful year ahead.' },
    { eyebrow: 'It\u2019s your day, {first}', title: 'Happy Birthday!', subtitle: 'Another year of brilliant work begins.', message: 'May this year bring you joy, health and many proud moments. Celebrate well!' },
  ],
  anniversary: [
    { eyebrow: 'Happy work anniversary, {first}', title: '{years} of Making a Difference.', subtitle: 'Thank you for being part of our journey.', message: 'Every project you touched moved forward because of you. Here\u2019s to the next chapter together.' },
    { eyebrow: '{years} together', title: 'Another Milestone Unlocked!', subtitle: 'Your efforts make a difference, {first}.', message: 'Every contribution matters. Thank you for the dedication you bring every single day.' },
  ],
  festival: [
    { eyebrow: 'Warm wishes, {first}', title: 'Season\u2019s Greetings!', subtitle: 'From everyone at {org}.', message: 'May this special day bring light, joy and good fortune to you and your loved ones.' },
  ],
  achievement: [
    { eyebrow: 'Another milestone unlocked!', title: '{what}', subtitle: 'Your efforts make a difference, {first}.', message: 'Every contribution matters. Thank you for being part of the journey.' },
  ],
  appreciation: [
    { eyebrow: 'A note for you, {first}', title: 'Thank You for Everything You Do.', subtitle: 'Your work keeps {org} moving.', message: 'Great projects are built by great people. We see the effort, and it matters.' },
  ],
  announcement: [
    { eyebrow: 'News from {org}', title: 'Something New Is Here.', subtitle: 'Take a moment to see what changed.', message: 'Open the dashboard to explore it.' },
  ],
};

/** Fixed-date festivals that come built in (an admin can switch them off). Others are added in Settings → Greetings. */
export const BUILT_IN_FESTIVALS: { id: string; on: string; lines: Lines; theme: GreetTheme }[] = [
  { id: 'new-year-eve', on: '12-31', theme: 'newyear', lines: { eyebrow: 'Happy New Year\u2019s Eve, {first}', title: 'One Last Sunset of the Year.', subtitle: 'Thank you for a remarkable year at {org}.', message: 'Every project you closed this year is a story worth celebrating. Let\u2019s welcome the next one together.' } },
  { id: 'new-year', on: '01-01', theme: 'newyear', lines: { eyebrow: 'Happy New Year, {first}!', title: 'A Brand-New Year Begins.', subtitle: 'New goals. New projects. New wins.', message: 'Here\u2019s to twelve months of smooth fieldwork, happy clients and record-breaking completes.' } },
];

/** Ready-made festival templates for Settings → Greetings (the admin picks the date each year). */
export const FESTIVAL_TEMPLATES: { name: string; theme: GreetTheme; lines: Lines }[] = [
  { name: 'Diwali', theme: 'festive', lines: { eyebrow: 'Happy Diwali, {first}', title: 'May Light Lead the Way.', subtitle: 'Wishing you joy, prosperity and success.', message: 'May this festival of lights brighten your home and every project ahead.' } },
  { name: 'Holi', theme: 'celebration', lines: { eyebrow: 'Happy Holi, {first}', title: 'Colour Every Moment.', subtitle: 'Celebrate the colours of togetherness.', message: 'Wishing you a season full of laughter, colour and new beginnings.' } },
  { name: 'Eid', theme: 'festive', lines: { eyebrow: 'Eid Mubarak, {first}', title: 'Peace, Joy and Blessings.', subtitle: 'Warm wishes from {org}.', message: 'May this Eid bring happiness and harmony to you and your loved ones.' } },
  { name: 'Christmas', theme: 'festive', lines: { eyebrow: 'Merry Christmas, {first}', title: 'Joy to Your World.', subtitle: 'Warm wishes for the season.', message: 'Thank you for a wonderful year. Enjoy the celebrations with the people you love.' } },
  { name: 'Independence Day', theme: 'spotlight', lines: { eyebrow: 'Happy Independence Day', title: 'Proud, Free and Moving Forward.', subtitle: 'Celebrating the spirit of a nation.', message: 'Wishing you and your family a proud and joyful day.' } },
];

/** What GET /greetings/today returns. */
export interface Today {
  settings: GreetSettings;
  firstLogin: boolean;
  daysAway: number | null;
  birthday: boolean;
  anniversaryYears: number | null;
  achievements: { key: string; title: string; detail: string }[];
  custom: CustomGreeting[];
}

export interface GreetSettings {
  /** Most often a greeting may play for anyone in the organisation; each person can choose less. */
  frequency: 'login' | 'daily' | 'occasions' | 'off';
  /** Show "Welcome back" after this many days away. */
  backAfterDays: number;
  /** Categories the organisation switched off. */
  disabled: Category[];
  builtInFestivals: boolean;
}
export const DEFAULT_SETTINGS: GreetSettings = { frequency: 'login', backAfterDays: 3, disabled: [], builtInFestivals: true };

export interface CustomGreeting {
  id: string;
  category: Category;
  theme: GreetTheme;
  animation: TitleAnimation;
  sound: SoundId;
  eyebrow: string;
  title: string;
  subtitle: string;
  message: string;
  /** YYYY-MM-DD; with yearly, only the month and day count. Empty = any day. */
  startsOn: string | null;
  endsOn: string | null;
  yearly: boolean;
  /** Empty = every staff role. */
  roles: string[];
  active: boolean;
}

/** One greeting ready to play. */
export interface Scene {
  /** Remembered per day so the same greeting does not play twice. */
  key: string;
  category: Category;
  theme: GreetTheme;
  animation: TitleAnimation;
  sound: SoundId;
  lines: Lines;
  /** Extra chapters under the message (achievements). The stage adds today's real numbers itself. */
  chips: { title: string; detail: string }[];
}

export function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export function pick<T>(list: T[], seed: string): T {
  return list[hash(seed) % list.length];
}

export interface Who { first: string; org: string }
export function fill(lines: Lines, who: Who, extra: Record<string, string> = {}): Lines {
  const vars: Record<string, string> = { first: who.first, org: who.org, ...extra };
  // "Demo Co." + "." must not read "Demo Co..".
  const f = (s: string) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m).replace(/([.!?])\./g, '$1');
  return { eyebrow: f(lines.eyebrow), title: f(lines.title), subtitle: f(lines.subtitle), message: f(lines.message) };
}

/** The matching custom greeting for a category, if an admin made one; newest wins. */
const customFor = (t: Today, c: Category) => t.custom.find((g) => g.category === c && g.active);

function sceneOf(category: Category, base: Lines, who: Who, extra: Record<string, string>, key: string, custom?: CustomGreeting): Scene {
  const d = CATEGORY_DEFAULTS[category];
  const lines = custom ? { eyebrow: custom.eyebrow, title: custom.title, subtitle: custom.subtitle, message: custom.message } : base;
  return {
    key: custom ? `${key}:${custom.id}` : key,
    category,
    theme: custom?.theme ?? d.theme,
    animation: custom?.animation ?? d.animation,
    sound: custom?.sound ?? d.sound,
    lines: fill(lines, who, extra),
    chips: [],
  };
}

/**
 * Every greeting that applies right now, best first. `onlyOccasions` leaves out the everyday ones
 * (time of day, welcome, welcome back) for people who chose occasions only.
 */
export function compose(t: Today, who: Who, opts: { userId: string; now?: Date; onlyOccasions?: boolean; showAchievements: boolean }): Scene[] {
  const now = opts.now ?? new Date();
  const date = localDate(now);
  const year = String(now.getFullYear());
  const seed = `${opts.userId}:${date}`;
  const off = new Set(t.settings.disabled);
  const out: Scene[] = [];
  const add = (c: Category, lines: Lines[], extra: Record<string, string> = {}, key = `${c}:${date}`) => {
    if (off.has(c)) return;
    out.push(sceneOf(c, pick(lines, `${seed}:${c}`), who, extra, key, customFor(t, c)));
  };

  if (t.birthday) add('birthday', LIBRARY.birthday, {}, `birthday:${year}`);
  if (t.anniversaryYears) add('anniversary', LIBRARY.anniversary, { years: `${t.anniversaryYears} ${t.anniversaryYears === 1 ? 'Year' : 'Years'}` }, `anniversary:${year}`);

  // Festivals and announcements: every custom one that is on today, then the built-in fixed dates.
  for (const g of t.custom) {
    if (!g.active || (g.category !== 'festival' && g.category !== 'announcement' && g.category !== 'appreciation') || off.has(g.category)) continue;
    if (!g.startsOn) continue;
    const d = CATEGORY_DEFAULTS[g.category];
    out.push({ key: `${g.category}:${g.id}:${date}`, category: g.category, theme: g.theme ?? d.theme, animation: g.animation ?? d.animation, sound: g.sound ?? d.sound, lines: fill(g, who), chips: [] });
  }
  if (t.settings.builtInFestivals && !off.has('festival')) {
    const md = date.slice(5);
    for (const f of BUILT_IN_FESTIVALS) {
      if (f.on !== md) continue;
      const d = CATEGORY_DEFAULTS.festival;
      out.push({ key: `festival:${f.id}:${year}`, category: 'festival', theme: f.theme, animation: d.animation, sound: d.sound, lines: fill(f.lines, who), chips: [] });
    }
  }

  if (opts.showAchievements && t.achievements.length && !off.has('achievement')) {
    const [a, ...rest] = t.achievements;
    const s = sceneOf('achievement', pick(LIBRARY.achievement, seed), who, { what: a.title }, `achievement:${t.achievements.map((x) => x.key).join(',')}`, customFor(t, 'achievement'));
    s.chips = [{ title: a.title, detail: a.detail }, ...rest.map((r) => ({ title: r.title, detail: r.detail }))].slice(0, 3);
    out.push(s);
  }

  if (!opts.onlyOccasions) {
    if (t.firstLogin) add('first', LIBRARY.first, {}, 'first');
    else if (t.daysAway != null && t.daysAway >= t.settings.backAfterDays) add('back', LIBRARY.back, { n: String(t.daysAway) }, `back:${date}`);
    const part = partOfDay(now.getHours());
    if (!off.has(part)) add(part, LIBRARY[part], {}, `day:${date}`);
    else add('welcome', LIBRARY.welcome, {}, `day:${date}`);
  }

  // Occasions outrank everything; ties keep the order above.
  return out
    .map((s, i) => ({ s, i, p: CATEGORY_DEFAULTS[s.category].priority }))
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .map((x) => x.s);
}

/** A sample scene for previews (Settings → Greetings, Appearance). */
export function sampleScene(category: Category, who: Who, over: Partial<Pick<Scene, 'theme' | 'animation' | 'sound'>> & { lines?: Lines } = {}): Scene {
  const d = CATEGORY_DEFAULTS[category];
  const base = over.lines ?? LIBRARY[category][0];
  return {
    key: `preview:${category}`,
    category,
    theme: over.theme ?? d.theme,
    animation: over.animation ?? d.animation,
    sound: over.sound ?? d.sound,
    lines: fill(base, who, { years: '3 Years', n: '4', what: '10,000 Completes Collected' }),
    chips: category === 'achievement' ? [{ title: '10,000 completes collected', detail: 'Your organisation crossed 10,000 live completes.' }, { title: '2 projects closed', detail: 'Since you were last here.' }] : [],
  };
}
