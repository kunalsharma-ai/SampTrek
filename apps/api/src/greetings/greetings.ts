import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles, STAFF } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { aggregate, mdate, numOut } from '../prisma/agg';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Cinematic greetings (docs/CINEMATIC_GREETINGS.md).
 *
 * The web app owns the built-in lines, themes and animation (apps/web/lib/greetings.ts). This API
 * tells it what is true today for the signed-in person, from real records only:
 *   - first sign-in ever, days since the last sign-in (User.previousLoginAt)
 *   - birthday (User.birthday, "MM-DD", no year kept) and work anniversary (User.joinedOn or account creation)
 *   - achievements since the last visit: projects closed, organisation complete milestones crossed
 *   - custom greetings an admin made that apply today and to this person's role
 * and lets admins manage settings, custom greetings and people's dates. Birthdays are only ever
 * used to greet the person themselves; nobody else sees them except admins in Settings → Greetings.
 */

export const CATEGORIES = ['first', 'welcome', 'morning', 'afternoon', 'evening', 'night', 'back', 'birthday', 'anniversary', 'festival', 'achievement', 'appreciation', 'announcement'] as const;
const THEMES = ['sunrise', 'daylight', 'dusk', 'midnight', 'welcome', 'return', 'celebration', 'milestone', 'festive', 'newyear', 'trophy', 'gratitude', 'spotlight'] as const;
const ANIMATIONS = ['letters', 'rise', 'zoom', 'wave', 'split'] as const;
const SOUNDS = ['chime', 'sparkle', 'celebrate', 'ambient', 'fanfare', 'none'] as const;
const DATED = ['festival', 'announcement', 'appreciation'];
const ROLES = ['ADMIN', 'PROJECT_MANAGER', 'SALES', 'VIEWER'] as const;
/** Organisation complete counts worth celebrating. */
export const MILESTONES = [100, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000];

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const mmdd = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Use MM-DD');

export const settingsSchema = z.object({
  frequency: z.enum(['login', 'daily', 'occasions', 'off']),
  backAfterDays: z.number().int().min(1).max(90),
  disabled: z.array(z.enum(CATEGORIES)).max(CATEGORIES.length),
  builtInFestivals: z.boolean(),
}).strict();
type Settings = z.infer<typeof settingsSchema>;
const DEFAULT_SETTINGS: Settings = { frequency: 'login', backAfterDays: 3, disabled: [], builtInFestivals: true };

const line = (max: number) => z.string().trim().max(max);
export const greetingSchema = z.object({
  category: z.enum(CATEGORIES),
  theme: z.enum(THEMES),
  animation: z.enum(ANIMATIONS),
  sound: z.enum(SOUNDS),
  eyebrow: line(80).min(1),
  title: line(90).min(1),
  subtitle: line(140).default(''),
  message: line(320).default(''),
  startsOn: ymd.nullable().default(null),
  endsOn: ymd.nullable().default(null),
  yearly: z.boolean().default(false),
  roles: z.array(z.enum(ROLES)).max(ROLES.length).default([]),
  active: z.boolean().default(true),
}).strict().superRefine((g, ctx) => {
  if (DATED.includes(g.category) && !g.startsOn) ctx.addIssue({ code: 'custom', path: ['startsOn'], message: 'Festivals, announcements and appreciation need a date' });
  // Yearly ranges may wrap over New Year (31 Dec to 2 Jan); one-off ranges may not end before they start.
  if (g.startsOn && g.endsOn && !g.yearly && g.endsOn < g.startsOn) ctx.addIssue({ code: 'custom', path: ['endsOn'], message: 'The end date is before the start date' });
});

const todaySchema = z.object({ date: ymd, offset: z.coerce.number().int().min(-14 * 60).max(14 * 60).default(0) });
const meSchema = z.object({ birthday: mmdd.nullable() }).strict();
const personSchema = z.object({ birthday: mmdd.nullable().optional(), joinedOn: ymd.nullable().optional() }).strict();

export function readSettings(raw: unknown): Settings {
  const r = settingsSchema.partial().safeParse(raw ?? {});
  return { ...DEFAULT_SETTINGS, ...(r.success ? r.data : {}) };
}

/** MM-DD in a local calendar given minutes east of UTC. */
const localMd = (d: Date, offset: number) => new Date(d.getTime() + offset * 60000).toISOString().slice(5, 10);
const localYmd = (d: Date, offset: number) => new Date(d.getTime() + offset * 60000).toISOString().slice(0, 10);
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** 29 February celebrates on 28 February in other years. */
export function sameDay(md: string, date: string) {
  const y = Number(date.slice(0, 4));
  const target = md === '02-29' && !isLeap(y) ? '02-28' : md;
  return target === date.slice(5);
}
const dayNumber = (ymdStr: string) => Math.floor(Date.parse(`${ymdStr}T00:00:00Z`) / 86400000);

/** Whether a custom greeting is on for a local date. */
export function appliesOn(g: { startsOn: string | null; endsOn: string | null; yearly: boolean }, date: string) {
  if (!g.startsOn) return true;
  const end = g.endsOn ?? g.startsOn;
  if (!g.yearly) return g.startsOn <= date && date <= end;
  const md = date.slice(5), a = g.startsOn.slice(5), b = end.slice(5);
  return a <= b ? a <= md && md <= b : md >= a || md <= b; // b < a wraps over New Year
}

const GREETING_SELECT = { id: true, category: true, theme: true, animation: true, sound: true, eyebrow: true, title: true, subtitle: true, message: true, startsOn: true, endsOn: true, yearly: true, roles: true, active: true, updatedAt: true } as const;

@Controller('greetings')
export class GreetingsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** What the greeting stage needs for the signed-in person today (their local date and offset). */
  @Get('today')
  @Roles(...STAFF)
  async today(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const p = todaySchema.safeParse(q);
    if (!p.success) throw new BadRequestException(p.error.issues[0]?.message ?? 'Bad date');
    const { date, offset } = p.data;
    const [user, org, rows] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { birthday: true, joinedOn: true, createdAt: true, previousLoginAt: true, lastLoginAt: true } }),
      this.prisma.organization.findUniqueOrThrow({ where: { id: u.organizationId }, select: { greetingSettings: true } }),
      this.prisma.greeting.findMany({ where: { organizationId: u.organizationId, active: true }, select: GREETING_SELECT, orderBy: { updatedAt: 'desc' }, take: 200 }),
    ]);
    const settings = readSettings(org.greetingSettings);
    const prev = user.previousLoginAt;
    const firstLogin = !!prev && prev.getTime() === 0;
    const daysAway = prev && prev.getTime() > 0 ? Math.max(0, dayNumber(date) - dayNumber(localYmd(prev, offset))) : null;

    const birthday = !!user.birthday && sameDay(user.birthday, date);
    // joinedOn is a calendar date (stored at UTC midnight); the account creation time is a moment.
    const joinMd = user.joinedOn ? user.joinedOn.toISOString().slice(5, 10) : localMd(user.createdAt, offset);
    const joinYear = Number((user.joinedOn ? user.joinedOn.toISOString() : localYmd(user.createdAt, offset)).slice(0, 4));
    const years = Number(date.slice(0, 4)) - joinYear;
    const anniversaryYears = years >= 1 && sameDay(joinMd, date) ? years : null;

    const custom = rows
      .filter((g) => (g.roles.length === 0 || g.roles.includes(u.role)) && appliesOn(g, date))
      .map(({ updatedAt: _u, ...g }) => g);

    const achievements = prev && prev.getTime() > 0 && !settings.disabled.includes('achievement')
      ? await this.achievements(u, prev).catch(() => [])
      : [];

    return { settings, firstLogin, daysAway, birthday, anniversaryYears, achievements, custom };
  }

  /** Real things that happened since the person's last visit (at most the last 30 days). */
  private async achievements(u: AuthUser, prev: Date) {
    const since = new Date(Math.max(prev.getTime(), Date.now() - 30 * 86400000));
    const out: { key: string; title: string; detail: string }[] = [];

    const closed = await this.prisma.project.findMany({
      where: { organizationId: u.organizationId, deletedAt: null, completedAt: { gte: since } },
      select: { id: true, projectCode: true, name: true, projectManagerId: true },
      orderBy: { completedAt: 'desc' },
      take: 50,
    });
    const mine = closed.filter((p) => p.projectManagerId === u.id);
    const list = mine.length ? mine : closed;
    if (list.length) {
      const names = list.slice(0, 2).map((p) => p.projectCode).join(', ');
      out.push({
        key: `closed:${list.map((p) => p.id).slice(0, 5).join('.')}`,
        title: list.length === 1 ? `Project ${list[0].projectCode} Crossed the Finish Line` : `${list.length} Projects Crossed the Finish Line`,
        detail: `${mine.length ? 'Your' : 'Team'} fieldwork closed since your last visit: ${names}${list.length > 2 ? ` and ${list.length - 2} more` : ''}.`,
      });
    }

    // Live completes: all time vs. before the last visit, both answered from the session index.
    const count = async (extra: object) => {
      const r = await aggregate<{ n: unknown }>(this.prisma.respondentSession, [
        { $match: { organizationId: u.organizationId, status: 'COMPLETE', isTest: false, ...extra } },
        { $count: 'n' },
      ]);
      return numOut(r[0]?.n);
    };
    const total = await count({});
    if (total >= MILESTONES[0]) {
      const recent = await count({ startedAt: { $gte: mdate(since) } });
      const before = total - recent;
      const crossed = MILESTONES.filter((m) => before < m && total >= m).pop();
      if (crossed) out.push({ key: `completes:${crossed}`, title: `${crossed.toLocaleString('en-US')} Completes Collected`, detail: `Your organisation passed ${crossed.toLocaleString('en-US')} live completes. ${recent.toLocaleString('en-US')} came in since your last visit.` });
    }
    return out;
  }

  /** The person's own birthday (month and day only). */
  @Get('me')
  @Roles(...STAFF)
  async mine(@CurrentUser() u: AuthUser) {
    const r = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, select: { birthday: true, joinedOn: true, createdAt: true } });
    return { birthday: r.birthday, joinedOn: (r.joinedOn ?? r.createdAt).toISOString().slice(0, 10) };
  }

  @Put('me')
  @Roles(...STAFF)
  async setMine(@CurrentUser() u: AuthUser, @Body(new ZodPipe(meSchema)) body: z.infer<typeof meSchema>) {
    await this.prisma.user.update({ where: { id: u.id }, data: { birthday: body.birthday } });
    return this.mine(u);
  }

  // ---- Admin: Settings → Greetings -------------------------------------------------------

  @Get('settings')
  @Roles('ADMIN')
  async settings(@CurrentUser() u: AuthUser) {
    const o = await this.prisma.organization.findUniqueOrThrow({ where: { id: u.organizationId }, select: { greetingSettings: true } });
    return readSettings(o.greetingSettings);
  }

  @Put('settings')
  @Roles('ADMIN')
  async saveSettings(@CurrentUser() u: AuthUser, @Body(new ZodPipe(settingsSchema)) body: Settings) {
    await this.prisma.organization.update({ where: { id: u.organizationId }, data: { greetingSettings: body as Prisma.InputJsonValue } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'greeting.settings', entityType: 'Organization', entityId: u.organizationId, detail: body });
    return body;
  }

  @Get()
  @Roles('ADMIN')
  list(@CurrentUser() u: AuthUser) {
    return this.prisma.greeting.findMany({ where: { organizationId: u.organizationId }, select: GREETING_SELECT, orderBy: { updatedAt: 'desc' }, take: 500 });
  }

  @Post()
  @Roles('ADMIN')
  async create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(greetingSchema)) body: z.infer<typeof greetingSchema>) {
    const row = await this.prisma.greeting.create({ data: { ...body, organizationId: u.organizationId, createdById: u.id }, select: GREETING_SELECT });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'greeting.create', entityType: 'Greeting', entityId: row.id, detail: { category: body.category, title: body.title } });
    return row;
  }

  @Patch(':id')
  @Roles('ADMIN')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(greetingSchema)) body: z.infer<typeof greetingSchema>) {
    await this.own(u, id);
    const row = await this.prisma.greeting.update({ where: { id }, data: body, select: GREETING_SELECT });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'greeting.update', entityType: 'Greeting', entityId: id, detail: { category: body.category, title: body.title, active: body.active } });
    return row;
  }

  @Delete(':id')
  @Roles('ADMIN')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.own(u, id);
    await this.prisma.greeting.delete({ where: { id } });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'greeting.delete', entityType: 'Greeting', entityId: id });
    return { ok: true };
  }

  /** Staff with their birthday and joining date, for birthday and anniversary greetings. */
  @Get('people')
  @Roles('ADMIN')
  async people(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.user.findMany({
      where: { organizationId: u.organizationId, active: true, role: { in: [...ROLES] } },
      select: { id: true, name: true, role: true, birthday: true, joinedOn: true, createdAt: true },
      orderBy: { name: 'asc' },
      take: 1000,
    });
    return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, birthday: r.birthday, joinedOn: r.joinedOn ? r.joinedOn.toISOString().slice(0, 10) : null, createdOn: r.createdAt.toISOString().slice(0, 10) }));
  }

  @Patch('people/:id')
  @Roles('ADMIN')
  async setPerson(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(personSchema)) body: z.infer<typeof personSchema>) {
    const found = await this.prisma.user.findFirst({ where: { id, organizationId: u.organizationId }, select: { id: true } });
    if (!found) throw new NotFoundException('Person not found');
    const data: Prisma.UserUpdateInput = {};
    if (body.birthday !== undefined) data.birthday = body.birthday;
    if (body.joinedOn !== undefined) data.joinedOn = body.joinedOn ? new Date(`${body.joinedOn}T00:00:00Z`) : null;
    await this.prisma.user.update({ where: { id }, data });
    await this.audit.record({ organizationId: u.organizationId, actorId: u.id, action: 'greeting.person-dates', entityType: 'User', entityId: id, detail: { joinedOn: body.joinedOn, birthdaySet: body.birthday !== undefined ? !!body.birthday : undefined } });
    return { ok: true };
  }

  private async own(u: AuthUser, id: string) {
    const g = await this.prisma.greeting.findFirst({ where: { id, organizationId: u.organizationId }, select: { id: true } });
    if (!g) throw new NotFoundException('Greeting not found');
  }
}

@Module({ controllers: [GreetingsController] })
export class GreetingsModule {}
