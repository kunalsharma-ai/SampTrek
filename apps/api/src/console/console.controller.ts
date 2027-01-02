import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpException, HttpStatus, Param, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Public, Roles } from '../auth/decorators';
import { CompanyOidcService } from '../company-sign-in/company-oidc';
import { passwordSchema } from '../auth/password.service';
import { ZodPipe } from '../common/zod.pipe';
import { emailSaveSchema, emailTestSchema } from '../master/email';
import { oidcSaveSchema } from '../master/oidc';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimiter } from '../public-api/api-key.guard';
import { checkChallenge, newChallenge } from '../vendor-signup/vendor-signup';
import { ConsoleAuthService, ConsoleGuard, ConsoleNeeds, ConsoleUser, CurrentConsoleAdmin, SETTINGS_ID } from './console-auth';
import { ConsoleService } from './console.service';
import { EmailSetup } from './email-setup';
import { PERMISSION_KEYS, PERMISSIONS, Permission, ROLE_DEFAULTS } from './permissions';
import { ENQUIRY_TOPICS, SupportService, TICKET_CATEGORIES } from './support.service';

const email = z.string().trim().email().max(200).transform((s) => s.toLowerCase());
const name = z.string().trim().min(1).max(120);
const permission = z.enum(PERMISSION_KEYS as [Permission, ...Permission[]]);
const role = z.enum(['OWNER', 'ADMIN', 'SUPPORT', 'VIEWER']);
const code = z.string().trim().min(6).max(12);
const login = z.object({ email, password: z.string().min(1).max(200) }).strict();
const loginCode = z.object({ token: z.string().max(2000), code: code.optional(), recoveryCode: z.string().trim().max(40).optional() }).strict();
const accept = z.object({ token: z.string().min(20).max(100), password: passwordSchema }).strict();
const open = z.object({ code: z.string().min(20).max(100) }).strict();
const changePassword = z.object({ current: z.string().min(1).max(200), next: passwordSchema }).strict();
const invite = z.object({ name, email, role, permissions: z.array(permission).optional() }).strict();
const adminUpdate = z.object({ name, role, permissions: z.array(permission), active: z.boolean() }).partial().strict();
const support = z.object({ ticketsOpen: z.boolean(), enquiriesOpen: z.boolean(), notifyEmail: email.nullable() }).partial().strict();
const security = z.object({ twoStepRequired: z.boolean(), sessionHours: z.number().int().min(1).max(24) }).partial().strict();
const ticketStatus = z.enum(['NEW', 'OPEN', 'IN_PROGRESS', 'WAITING_FOR_CLIENT', 'ESCALATED', 'RESOLVED', 'CLOSED']);
const enquiryStatus = z.enum(['NEW', 'CONTACTED', 'CONVERTED', 'CLOSED']);
const page = { q: z.string().trim().max(200).optional(), skip: z.coerce.number().int().min(0).max(1_000_000).default(0), take: z.coerce.number().int().min(1).max(100).default(25) };
const ticketQuery = z.object({ ...page, status: z.union([ticketStatus, z.literal('open')]).optional(), organizationId: z.string().max(40).optional() });
const enquiryQuery = z.object({ ...page, status: enquiryStatus.optional() });
const ticketUpdate = z.object({ status: ticketStatus, priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']), assigneeId: z.string().max(40).nullable() }).partial().strict();
const body = z.string().trim().min(1, 'Write a message').max(10_000);
const answer = z.object({ body, internal: z.boolean().default(false) }).strict();
const enquiryUpdate = z.object({ status: enquiryStatus, assigneeId: z.string().max(40).nullable(), notes: z.string().trim().max(5000).nullable() }).partial().strict();

/** A Super Admin opens the console from their SampTrek session (auth.guard.ts checks every super-admin/ route). */
@Controller('super-admin/console')
@Roles('ADMIN')
export class ConsoleSetupController {
  constructor(private readonly auth: ConsoleAuthService) {}
  @Post('open') @HttpCode(200) open(@CurrentUser() u: AuthUser, @Res({ passthrough: true }) res: Response) { return this.auth.open(u, res); }
}

@Public()
@Controller('console')
export class ConsoleSignInController {
  constructor(private readonly auth: ConsoleAuthService) {}

  @Post('login') @HttpCode(200)
  login(@Body(new ZodPipe(login)) b: z.infer<typeof login>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.limit(req.ip);
    return this.auth.login(b.email, b.password, res);
  }
  @Post('login/code') @HttpCode(200)
  code(@Body(new ZodPipe(loginCode)) b: z.infer<typeof loginCode>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.limit(req.ip);
    return this.auth.loginCode(b.token, b, res);
  }
  @Post('accept-invite') @HttpCode(200)
  accept(@Body(new ZodPipe(accept)) b: z.infer<typeof accept>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.limit(req.ip);
    return this.auth.acceptInvite(b.token, b.password, res);
  }
  /** The one-time code of an address made for the Master Samp Console. */
  @Post('open') @HttpCode(200)
  open(@Body(new ZodPipe(open)) b: z.infer<typeof open>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.auth.limit(req.ip);
    return this.auth.useLaunch(b.code, res);
  }
  @Post('logout') @HttpCode(200) logout(@Res({ passthrough: true }) res: Response) { return this.auth.signOut(res); }
}

/** Public only to the workspace's sign-in guard: ConsoleGuard checks every request here. */
@Public()
@UseGuards(ConsoleGuard)
@Controller('console')
export class ConsoleController {
  constructor(
    private readonly auth: ConsoleAuthService,
    private readonly svc: ConsoleService,
    private readonly support: SupportService,
    private readonly emailSetup: EmailSetup,
    private readonly oidc: CompanyOidcService,
    private readonly prisma: PrismaService,
  ) {}

  // My account
  @Get('me') @ConsoleNeeds('self')
  async me(@CurrentConsoleAdmin() u: ConsoleUser) {
    const { actor: _actor, twoStep, ...me } = u;
    return { ...me, twoStep: { on: twoStep, required: !u.fromMaster && !!(await this.auth.settings())?.twoStepRequired } };
  }
  @Post('me/password') @HttpCode(200) @ConsoleNeeds('self')
  password(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(changePassword)) b: z.infer<typeof changePassword>, @Res({ passthrough: true }) res: Response) { return this.auth.changePassword(u, b.current, b.next, res); }
  @Post('me/two-step/setup') @HttpCode(200) @ConsoleNeeds('self') setup(@CurrentConsoleAdmin() u: ConsoleUser) { return this.auth.twoStepSetup(u); }
  @Post('me/two-step/enable') @HttpCode(200) @ConsoleNeeds('self') enable(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(z.object({ code }).strict())) b: { code: string }) { return this.auth.twoStepEnable(u, b.code); }
  @Post('me/two-step/disable') @HttpCode(200) @ConsoleNeeds('self') disable(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(z.object({ password: z.string().min(1).max(200), code }).strict())) b: { password: string; code: string }) { return this.auth.twoStepDisable(u, b); }

  @Get('overview') @ConsoleNeeds('any') overview(@CurrentConsoleAdmin() u: ConsoleUser) { return this.svc.overview(u); }

  // Support
  @Get('tickets') @ConsoleNeeds('tickets.view') tickets(@Query(new ZodPipe(ticketQuery)) q: z.infer<typeof ticketQuery>) { return this.support.tickets(q); }
  @Get('tickets/:id') @ConsoleNeeds('tickets.view') ticket(@Param('id') id: string) { return this.support.ticket(id); }
  @Patch('tickets/:id') @ConsoleNeeds('tickets.manage') updateTicket(@CurrentConsoleAdmin() u: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(ticketUpdate)) b: z.infer<typeof ticketUpdate>) { return this.support.updateTicket(u, id, b); }
  @Post('tickets/:id/messages') @ConsoleNeeds('tickets.manage') answer(@CurrentConsoleAdmin() u: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(answer)) b: z.infer<typeof answer>) { return this.support.answer(u, id, b); }
  @Get('enquiries') @ConsoleNeeds('enquiries.view') async enquiries(@Query(new ZodPipe(enquiryQuery)) q: z.infer<typeof enquiryQuery>) { return { ...(await this.support.enquiries(q)), assignees: await this.support.assignees('enquiries.manage') }; }
  @Patch('enquiries/:id') @ConsoleNeeds('enquiries.manage') updateEnquiry(@CurrentConsoleAdmin() u: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(enquiryUpdate)) b: z.infer<typeof enquiryUpdate>) { return this.support.updateEnquiry(u, id, b); }

  // Administration
  @Get('admins') @ConsoleNeeds('owner') async admins() { return { admins: await this.auth.admins(), permissions: PERMISSIONS, defaults: ROLE_DEFAULTS }; }
  @Post('admins') @ConsoleNeeds('owner') async invite(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(invite)) b: z.infer<typeof invite>) { const r = await this.auth.invite(u, b); return { ...r, emailed: await this.support.sendAccessLink(b, r.link.url) }; }
  @Patch('admins/:id') @ConsoleNeeds('owner') updateAdmin(@CurrentConsoleAdmin() u: ConsoleUser, @Param('id') id: string, @Body(new ZodPipe(adminUpdate)) b: z.infer<typeof adminUpdate>) { return this.auth.updateAdmin(u, id, b); }
  @Post('admins/:id/reset') @HttpCode(200) @ConsoleNeeds('owner') async resetAdmin(@CurrentConsoleAdmin() u: ConsoleUser, @Param('id') id: string) { const r = await this.auth.resetAccess(u, id); return { link: r.link, emailed: await this.support.sendAccessLink(r, r.link.url) }; }

  @Get('settings') @ConsoleNeeds('settings.manage')
  async settings() {
    const { ticketsOpen, enquiriesOpen, notifyEmail, twoStepRequired, sessionHours } = (await this.auth.settings())!;
    return { support: { ticketsOpen, enquiriesOpen, notifyEmail }, security: { twoStepRequired, sessionHours } };
  }
  @Put('settings/support') @ConsoleNeeds('settings.manage')
  async saveSupport(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(support)) b: z.infer<typeof support>) {
    await this.prisma.consoleSettings.update({ where: { id: SETTINGS_ID }, data: b });
    await this.auth.record(u, 'support_settings', 'ConsoleSettings', SETTINGS_ID, b);
    return { ok: true };
  }
  @Put('settings/security') @ConsoleNeeds('owner')
  async saveSecurity(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(security)) b: z.infer<typeof security>) {
    if (b.twoStepRequired && !u.twoStep) throw new BadRequestException('Turn on two-step sign-in for your own account first');
    await this.prisma.consoleSettings.update({ where: { id: SETTINGS_ID }, data: b });
    await this.auth.record(u, 'security_settings', 'ConsoleSettings', SETTINGS_ID, b);
    return { ok: true };
  }
  @Get('settings/email') @ConsoleNeeds('settings.manage') email() { return this.emailSetup.status(); }
  @Put('settings/email') @ConsoleNeeds('settings.manage')
  saveEmail(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(emailSaveSchema)) b: z.infer<typeof emailSaveSchema>) { return this.emailSetup.save(u.actor, b.baseVersion, b.settings); }
  @Post('settings/email/test') @HttpCode(200) @ConsoleNeeds('settings.manage')
  testEmail(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(emailTestSchema)) b: z.infer<typeof emailTestSchema>) { return this.emailSetup.test(u.actor, b.to); }
  @Get('settings/oidc') @ConsoleNeeds('settings.manage') oidcStatus() { return this.oidc.status(); }
  @Put('settings/oidc') @ConsoleNeeds('settings.manage')
  saveOidc(@CurrentConsoleAdmin() u: ConsoleUser, @Body(new ZodPipe(oidcSaveSchema)) b: z.infer<typeof oidcSaveSchema>) { return this.oidc.save(u.actor, b.baseVersion, b.settings); }
  @Post('settings/oidc/test') @HttpCode(200) @ConsoleNeeds('settings.manage') testOidc(@CurrentConsoleAdmin() u: ConsoleUser) { return this.oidc.test(u.actor); }
}

const ticketCreate = z.object({ category: z.enum(TICKET_CATEGORIES), subject: z.string().trim().min(3, 'Write a subject').max(200), message: body }).strict();

/** Help & Support in the workspace: staff write to the SampTrek team and read its answers. */
@Controller('support/tickets')
export class SupportTicketsController {
  private readonly limiter = new RateLimiter(20, 3_600_000);
  constructor(private readonly support: SupportService) {}
  private limit(u: AuthUser) { if (!this.limiter.hit(u.id).ok) throw new HttpException('You have sent many messages in the last hour. Try again later.', HttpStatus.TOO_MANY_REQUESTS); }
  @Get() list(@CurrentUser() u: AuthUser) { return this.support.clientTickets(u); }
  @Get(':id') one(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.support.clientTicket(u, id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(ticketCreate)) b: z.infer<typeof ticketCreate>) { this.limit(u); return this.support.createTicket(u, b); }
  @Post(':id/messages') reply(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(new ZodPipe(z.object({ body }).strict())) b: { body: string }) { this.limit(u); return this.support.clientReply(u, id, b.body); }
}

const contact = z.object({
  name, company: z.string().trim().min(1).max(160), email, phone: z.string().trim().max(40).optional(), country: z.string().trim().max(80).optional(), topic: z.enum(ENQUIRY_TOPICS), message: z.string().trim().min(10, 'Write a few words more').max(4000),
  referrer: z.string().trim().max(300).optional(), challenge: z.string().max(300), answer: z.string().max(20),
  /** Honeypot: hidden from people, filled by bots. */
  homepage: z.string().max(300).optional(),
}).strict();
export const contactLimiter = new RateLimiter(5, 3_600_000);

/** Contact us on the public Help & Support page. */
@Public()
@Controller('public/contact')
export class ContactController {
  constructor(private readonly support: SupportService) {}
  @Get() async form() { return (await this.support.open()).enquiries ? { open: true, topics: ENQUIRY_TOPICS, challenge: newChallenge('website-contact') } : { open: false }; }
  @Post() @HttpCode(200)
  async send(@Body(new ZodPipe(contact)) b: z.infer<typeof contact>, @Req() req: Request) {
    if (!contactLimiter.hit(req.ip ?? '?').ok) throw new HttpException('Too many messages from your network; try again in an hour', HttpStatus.TOO_MANY_REQUESTS);
    const { challenge, answer: given, homepage, ...enquiry } = b;
    if (homepage) return { ok: true };
    const problem = checkChallenge('website-contact', challenge, given);
    if (problem) throw new BadRequestException(problem);
    return this.support.createEnquiry(enquiry);
  }
}
