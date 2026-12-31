import { CATEGORIES, CATEGORY_DEFAULTS, compose, DEFAULT_SETTINGS, LIBRARY, THEMES, fill, type Today } from '../lib/greetings.ts';

let failed = 0;
function eq(name: string, got: unknown, want: unknown) {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a !== b) { failed++; console.log(`✗ ${name}\n    got  ${a}\n    want ${b}`); }
}

const who = { first: 'Kunal', org: 'Sampledge' };
const base: Today = { settings: DEFAULT_SETTINGS, firstLogin: false, daysAway: 1, birthday: false, anniversaryYears: null, achievements: [], custom: [] };
const at = (h: number, date = '2027-03-10') => new Date(`${date}T${String(h).padStart(2, '0')}:30:00`);
const cats = (t: Today, h: number, date?: string, o: Partial<{ onlyOccasions: boolean }> = {}) => compose(t, who, { userId: 'u1', now: at(h, date), showAchievements: true, ...o }).map((s) => s.category);

// Library and themes cover every category; every line fills without leftover placeholders.
for (const c of CATEGORIES) {
  eq(`library ${c}`, LIBRARY[c].length > 0, true);
  eq(`theme ${c}`, !!THEMES[CATEGORY_DEFAULTS[c].theme], true);
  for (const l of LIBRARY[c]) eq(`placeholders ${c}`, /\{\w+\}/.test(JSON.stringify(fill(l, who, { years: '3 Years', n: '4', what: 'X' }))), false);
}

// Time of day
eq('morning', cats(base, 8), ['morning']);
eq('afternoon', cats(base, 14), ['afternoon']);
eq('evening', cats(base, 19), ['evening']);
eq('night', cats(base, 2), ['night']);

// Occasions outrank everyday greetings
eq('birthday first', cats({ ...base, birthday: true, anniversaryYears: 2 }, 9), ['birthday', 'anniversary', 'morning']);
eq('first sign-in', cats({ ...base, firstLogin: true, daysAway: null }, 9), ['first', 'morning']);
eq('welcome back after 3 days', cats({ ...base, daysAway: 3 }, 9), ['back', 'morning']);
eq('not back after 2 days', cats({ ...base, daysAway: 2 }, 9), ['morning']);
eq('achievement', cats({ ...base, achievements: [{ key: 'k', title: '1,000 Completes Collected', detail: 'd' }] }, 9), ['achievement', 'morning']);
eq('occasions only', cats({ ...base, birthday: true }, 9, undefined, { onlyOccasions: true }), ['birthday']);
eq('built-in New Year', cats(base, 9, '2027-01-01'), ['festival', 'morning']);
eq('built-in festivals off', cats({ ...base, settings: { ...DEFAULT_SETTINGS, builtInFestivals: false } }, 9, '2027-01-01'), ['morning']);
eq('category off falls back to welcome', cats({ ...base, settings: { ...DEFAULT_SETTINGS, disabled: ['morning'] } }, 9), ['welcome']);

// Custom greetings replace the built-in lines; names are filled in.
const custom = { id: 'g1', category: 'morning' as const, theme: 'daylight' as const, animation: 'zoom' as const, sound: 'none' as const, eyebrow: 'Hey {first}', title: 'Welcome to {org}', subtitle: '', message: '', startsOn: null, endsOn: null, yearly: false, roles: [], active: true };
const s = compose({ ...base, custom: [custom] }, who, { userId: 'u1', now: at(9), showAchievements: true })[0];
eq('custom lines', [s.lines.eyebrow, s.lines.title, s.theme, s.animation], ['Hey Kunal', 'Welcome to Sampledge', 'daylight', 'zoom']);

// The daily line changes from day to day for the same person (not always the same text).
const titles = new Set(Array.from({ length: 10 }, (_, i) => compose(base, who, { userId: 'u1', now: at(9, `2027-03-${String(i + 10)}`), showAchievements: true })[0].lines.title));
eq('lines rotate', titles.size > 1, true);

if (failed) { console.log(`${failed} greeting checks failed`); process.exit(1); }
console.log('Greeting checks passed');
