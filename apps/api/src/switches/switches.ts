/**
 * Switches for the whole of SampTrek, set from the Master Samp Console (docs/MASTER_CONSOLE.md, master/controls.ts).
 * They stand above plans, clients and people and never change those. Every server process reads them from the database
 * when it starts and every few seconds after that, so a change counts everywhere, also for sessions that are open.
 */
import { Controller, Get, Global, Header, HttpException, HttpStatus, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Organization, Role } from '@prisma/client';
import { NextFunction, Request, Response } from 'express';
import { Subject } from 'rxjs';
import { Public } from '../auth/decorators';
import { esc } from '../common/escape';
import { PrismaService } from '../prisma/prisma.service';
import { viaConsole } from '../console/manage-path';

export const SWITCHES_ID = 'samptrek';
const REFRESH_MS = 3000;

export interface Flip { by: string; at: string; message: string }
export interface SwitchState {
  /** The switches that are not in their usual position: closed, or for `maintenance` in force. */
  set: Record<string, Flip>;
  /** Sessions started before this moment are over, also after the switch is back. */
  ended: Record<string, string>;
}
export const USUAL: SwitchState = { set: {}, ended: {} };
/** Turning one of these off also signs the people out. */
export const SIGNS_OUT = ['application', 'client-access', 'admin-access'];

const WORDS: Record<string, string> = {
  application: 'SampTrek is closed at the moment. Please try again later.',
  maintenance: 'SampTrek is under maintenance. Please try again soon.',
  login: 'Signing in to SampTrek is switched off at the moment. Please try again later.',
  'client-access': 'Access for client companies is switched off at the moment. Please try again later.',
  'admin-access': 'Access for administrators is switched off at the moment. Please try again later.',
};
const CODES: Record<string, string> = { application: 'APP_CLOSED', maintenance: 'MAINTENANCE', login: 'LOGIN_OFF', 'client-access': 'ACCESS_OFF', 'admin-access': 'ACCESS_OFF' };

/** Refused because of a switch. Closed and maintenance answer 503, the others 401 like any ended session. */
export class SwitchedOff extends HttpException {
  constructor(key: string, message: string) {
    const statusCode = key === 'application' || key === 'maintenance' ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.UNAUTHORIZED;
    super({ statusCode, code: CODES[key], message }, statusCode);
  }
}

interface Person { role: Role; superAdmin: boolean; organization: Pick<Organization, 'platformOwner'> }
/** The person who runs SampTrek can always come in, or nobody could reach the Console Admin. */
const runsSampTrek = (u: Person) => u.superAdmin && u.organization.platformOwner;

class Switches {
  private state = USUAL;
  /** Told about every change, so connections that stay open can be checked again. */
  readonly changed = new Subject<void>();

  use(state: SwitchState) {
    const before = JSON.stringify(this.state);
    this.state = state;
    if (JSON.stringify(state) !== before) this.changed.next();
  }
  private is(key: string) { return Object.hasOwn(this.state.set, key); }
  message(key: string) { return this.state.set[key]?.message || WORDS[key]; }

  /** Nobody can use SampTrek, and it sends and fetches nothing by itself. */
  get closed() { return this.is('application'); }
  get maintenance() { return this.is('maintenance'); }
  /** May notices go out: email, push and alert messages that are not about signing in or security? */
  get notices() { return !this.closed && !this.is('notifications'); }

  featureOff(key: string) { return this.is(key.startsWith('integration.') ? key : `feature.${key}`); }
  /** For background work: every organisation, or only the one that runs SampTrek while the feature is off for clients. */
  orgsWith(feature: string) { return this.featureOff(feature) ? { organization: { platformOwner: true } } : {}; }

  /** For anything that belongs to an organisation and not to a person, such as an API key. */
  refuseOrg(org: Pick<Organization, 'platformOwner'>) {
    for (const key of ['application', 'maintenance']) if (this.is(key)) throw new SwitchedOff(key, this.message(key));
    if (!org.platformOwner && this.is('client-access')) throw new SwitchedOff('client-access', this.message('client-access'));
  }

  private levels(u: Person) {
    return [...(u.organization.platformOwner ? [] : ['client-access']), ...(!u.organization.platformOwner && u.role === 'ADMIN' ? ['admin-access'] : [])];
  }
  /** On every request of someone who is signed in. */
  refuse(u: Person, signedInAt: number) {
    if (runsSampTrek(u)) return;
    const levels = this.levels(u);
    for (const key of ['application', 'maintenance', ...levels]) if (this.is(key)) throw new SwitchedOff(key, this.message(key));
    for (const key of ['application', ...levels]) {
      const ended = this.state.ended[key];
      if (ended && signedInAt <= Date.parse(ended)) throw new HttpException('Session expired, sign in again', HttpStatus.UNAUTHORIZED);
    }
  }
  /** Before every new session, however the person signs in. */
  refuseSignIn(u: Person) {
    if (runsSampTrek(u)) return;
    for (const key of ['application', 'maintenance', ...this.levels(u), 'login']) if (this.is(key)) throw new SwitchedOff(key, this.message(key));
  }

  /** What the web server shows to visitors (apps/web/middleware.ts). */
  publicState() {
    const key = this.closed ? 'application' : this.maintenance ? 'maintenance' : null;
    return { state: key === 'application' ? 'closed' : key ?? 'open', message: key && this.message(key) };
  }
}
export const switches = new Switches();

/**
 * What still answers while SampTrek is closed: the Master Console and Console Admin, the health check of the server, and
 * signing in, where only a Super Admin gets through (they need it to open the Console Admin).
 */
const STAYS_OPEN = /^\/api\/v1\/(master|console|super-admin|auth(?!\/password|\/login-as))(\/|$)|^\/api\/v1\/public\/(status\/ping|state)\/?$/;

export function closedForNow(req: Request, res: Response, next: NextFunction) {
  const path = req.url.split('?')[0];
  if (!switches.closed || viaConsole(req) || STAYS_OPEN.test(path) || req.method === 'OPTIONS') return next();
  const message = switches.message('application');
  res.status(503).set({ 'Retry-After': '300', 'Cache-Control': 'no-store' });
  if (path.startsWith('/api/')) return res.json({ statusCode: 503, code: CODES.application, message });
  return res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>SampTrek</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f5f7fb;color:#16203a"><p style="max-width:32rem;padding:1.5rem;font-size:1.1rem;line-height:1.6;text-align:center">${esc(message).replace(/\n/g, '<br>')}</p></body></html>`);
}

@Injectable()
export class SwitchesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(SwitchesService.name);
  private timer?: NodeJS.Timeout;
  private failing = false;
  constructor(private readonly prisma: PrismaService) {}

  /** Before the first request is answered. */
  async onModuleInit() {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh().then(() => { this.failing = false; }, (e: Error) => {
      // The last known state goes on.
      if (!this.failing) this.log.warn(`Switches could not be read: ${e.message}`);
      this.failing = true;
    }), REFRESH_MS);
    this.timer.unref();
  }
  onModuleDestroy() { clearInterval(this.timer); }

  async refresh() {
    const row = await this.prisma.platformSwitches.findUnique({ where: { id: SWITCHES_ID } });
    switches.use((row?.state as unknown as SwitchState | undefined) ?? USUAL);
  }
}

/** Asked by the web server, to show the message instead of its pages. */
@Controller('public/state')
@Public()
export class PublicStateController {
  @Get() @Header('Cache-Control', 'no-store') state() { return switches.publicState(); }
}

@Global()
@Module({ controllers: [PublicStateController], providers: [SwitchesService], exports: [SwitchesService] })
export class SwitchesModule {}
