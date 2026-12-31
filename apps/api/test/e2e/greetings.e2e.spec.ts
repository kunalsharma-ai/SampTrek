import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '../../src/prisma/client';
import { api, createApp, login, makeOrg, resetDb } from './helpers';

const today = (d = new Date()) => d.toISOString().slice(0, 10);

describe('Cinematic greetings (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: ReturnType<typeof api>;
  let pm: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let users: Record<string, { id: string; email: string }>;

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    const a = await makeOrg(prisma, 'greet');
    const b = await makeOrg(prisma, 'greet-other');
    users = a.users;
    admin = api(app, await login(app, a.users.ADMIN.email));
    pm = api(app, await login(app, a.users.PROJECT_MANAGER.email));
    other = api(app, await login(app, b.users.ADMIN.email));
  });
  afterAll(async () => { await app.close(); });

  it('knows a first sign-in, then days away after a later sign-in', async () => {
    const r = await pm.get(`/greetings/today?date=${today()}&offset=0`).expect(200);
    expect(r.body.firstLogin).toBe(true);
    expect(r.body.daysAway).toBeNull();
    expect(r.body.settings.frequency).toBe('login');

    await prisma.user.update({ where: { id: users.PROJECT_MANAGER.id }, data: { lastLoginAt: new Date(Date.now() - 5 * 86400000) } });
    const again = api(app, await login(app, users.PROJECT_MANAGER.email));
    const r2 = await again.get(`/greetings/today?date=${today()}&offset=0`).expect(200);
    expect(r2.body.firstLogin).toBe(false);
    expect(r2.body.daysAway).toBe(5);
  });

  it('greets a birthday and a work anniversary on the day', async () => {
    const md = today().slice(5);
    await pm.put('/greetings/me', { birthday: md }).expect(200);
    const joined = `${Number(today().slice(0, 4)) - 3}-${md}`;
    await admin.patch(`/greetings/people/${users.PROJECT_MANAGER.id}`, { joinedOn: joined }).expect(200);
    const r = await pm.get(`/greetings/today?date=${today()}&offset=0`).expect(200);
    expect(r.body.birthday).toBe(true);
    expect(r.body.anniversaryYears).toBe(3);
    // Nobody else's birthday or another organisation's people leak.
    await other.patch(`/greetings/people/${users.PROJECT_MANAGER.id}`, { birthday: '01-01' }).expect(404);
    await pm.get('/greetings/people').expect(403);
  });

  it('lets admins schedule greetings for a role and dates', async () => {
    await pm.post('/greetings', { category: 'festival', theme: 'festive', animation: 'wave', sound: 'celebrate', eyebrow: 'Hi', title: 'x', startsOn: today() }).expect(403);
    await admin.post('/greetings', { category: 'festival', theme: 'festive', animation: 'wave', sound: 'celebrate', eyebrow: 'Happy Diwali, {first}', title: 'May Light Lead the Way.' }).expect(400);
    const g = (await admin.post('/greetings', { category: 'festival', theme: 'festive', animation: 'wave', sound: 'celebrate', eyebrow: 'Happy Diwali, {first}', title: 'May Light Lead the Way.', startsOn: today(), roles: ['ADMIN'] }).expect(201)).body;
    expect((await admin.get(`/greetings/today?date=${today()}&offset=0`).expect(200)).body.custom.map((x: { id: string }) => x.id)).toContain(g.id);
    expect((await pm.get(`/greetings/today?date=${today()}&offset=0`).expect(200)).body.custom).toHaveLength(0);
    expect((await admin.get('/greetings/today?date=2001-01-01&offset=0').expect(200)).body.custom).toHaveLength(0);
    await other.patch(`/greetings/${g.id}`, { category: 'festival', theme: 'festive', animation: 'wave', sound: 'none', eyebrow: 'x', title: 'y', startsOn: today() }).expect(404);
    await admin.delete(`/greetings/${g.id}`).expect(200);
    expect(await prisma.greeting.count()).toBe(0);
  });

  it('saves organisation settings and turns achievements off', async () => {
    await admin.put('/greetings/settings', { frequency: 'occasions', backAfterDays: 7, disabled: ['achievement'], builtInFestivals: false }).expect(200);
    const r = await pm.get(`/greetings/today?date=${today()}&offset=0`).expect(200);
    expect(r.body.settings).toEqual({ frequency: 'occasions', backAfterDays: 7, disabled: ['achievement'], builtInFestivals: false });
    expect(r.body.achievements).toEqual([]);
    await admin.put('/greetings/settings', { frequency: 'sometimes', backAfterDays: 7, disabled: [], builtInFestivals: true }).expect(400);
  });

  it('accepts the new personal greeting preferences', async () => {
    await pm.patch('/auth/me/preferences', { greetSound: 'on', greetVolume: 40, greetOccasions: false }).expect(200);
    const me = await pm.get('/auth/me').expect(200);
    expect(me.body.preferences).toMatchObject({ greetSound: 'on', greetVolume: 40, greetOccasions: false });
    await pm.patch('/auth/me/preferences', { greetVolume: 140 }).expect(400);
  });
});
