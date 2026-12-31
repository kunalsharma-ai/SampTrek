import { appliesOn, greetingSchema, readSettings, sameDay } from '../../src/greetings/greetings';

describe('Cinematic greetings (dates and settings)', () => {
  it('celebrates 29 February on 28 February in other years', () => {
    expect(sameDay('02-29', '2027-02-28')).toBe(true);
    expect(sameDay('02-29', '2028-02-29')).toBe(true);
    expect(sameDay('02-29', '2028-02-28')).toBe(false);
    expect(sameDay('12-31', '2026-12-31')).toBe(true);
  });

  it('matches one-off, yearly and New Year wrapping date ranges', () => {
    expect(appliesOn({ startsOn: null, endsOn: null, yearly: false }, '2026-12-31')).toBe(true);
    expect(appliesOn({ startsOn: '2026-11-01', endsOn: '2026-11-03', yearly: false }, '2026-11-02')).toBe(true);
    expect(appliesOn({ startsOn: '2026-11-01', endsOn: '2026-11-03', yearly: false }, '2027-11-02')).toBe(false);
    expect(appliesOn({ startsOn: '2026-11-01', endsOn: null, yearly: true }, '2031-11-01')).toBe(true);
    expect(appliesOn({ startsOn: '2026-12-30', endsOn: '2027-01-02', yearly: true }, '2029-01-01')).toBe(true);
    expect(appliesOn({ startsOn: '2026-12-30', endsOn: '2027-01-02', yearly: true }, '2029-01-05')).toBe(false);
  });

  it('fills missing settings with defaults and ignores bad stored values', () => {
    expect(readSettings(null)).toEqual({ frequency: 'login', backAfterDays: 3, disabled: [], builtInFestivals: true });
    expect(readSettings({ frequency: 'daily' }).frequency).toBe('daily');
    expect(readSettings({ frequency: 'nope' }).frequency).toBe('login');
  });

  it('needs a date for festivals and refuses unknown themes', () => {
    const base = { category: 'festival', theme: 'festive', animation: 'wave', sound: 'celebrate', eyebrow: 'Hi', title: 'Diwali' };
    expect(greetingSchema.safeParse(base).success).toBe(false);
    expect(greetingSchema.safeParse({ ...base, startsOn: '2027-11-08' }).success).toBe(true);
    expect(greetingSchema.safeParse({ ...base, startsOn: '2027-11-08', theme: 'clay3d' }).success).toBe(false);
    expect(greetingSchema.safeParse({ ...base, category: 'morning' }).success).toBe(true);
  });
});
