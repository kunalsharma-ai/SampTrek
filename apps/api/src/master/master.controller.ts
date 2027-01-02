import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { Public } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { CompanyOidcService } from '../company-sign-in/company-oidc';
import { IdentityService } from '../company-sign-in/identity';
import { ConsoleAuthService } from '../console/console-auth';
import { EmailSetup } from '../console/email-setup';
import { controlChangeSchema } from './controls';
import { MasterControls } from './controls.service';
import { emailSaveSchema, emailTestSchema } from './email';
import { identityFindSchema, identityStateSchema } from './identity';
import { oidcSaveSchema } from './oidc';
import { commandBody, MasterCommands } from './commands.service';
import { ListKey, LISTS, manifest } from './manifest';
import { MasterGuard, MasterRequest } from './master.guard';
import { MasterService } from './master.service';
import { shown } from './rows';
import { PlanCatalogue } from '../super-admin/plan-catalogue';
import { plansSaveSchema } from './plans';
import { trialSaveSchema, trialStartSchema } from './trial';
import { MasterTrials } from './trials.service';

const listQuery = z.object({ parent: z.string().max(200).optional(), q: z.string().trim().max(200).optional(), after: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(25) });
const launchBody = z.object({ admin: z.string().min(1).max(200) });

/**
 * The connection to the Master Samp Console (docs/MASTER_CONSOLE.md). Off unless MASTER_CONSOLE_KEYS is set. What it can
 * change is listed in commands.ts. Public only to the sign-in guard: MasterGuard checks every request.
 */
@Public()
@UseGuards(MasterGuard)
@Controller('master/v1')
export class MasterController {
  constructor(private readonly master: MasterService, private readonly email: EmailSetup, private readonly oidc: CompanyOidcService, private readonly console: ConsoleAuthService, private readonly commands: MasterCommands, private readonly trials: MasterTrials, private readonly identity: IdentityService, private readonly plans: PlanCatalogue, private readonly controls: MasterControls) {}

  private actor(req: MasterRequest): AuthUser {
    const c = req.master!;
    return { id: `master:${c.sub}`, name: `${c.name} (Master Console)`, email: '', role: 'ADMIN', organizationId: '', superAdmin: true };
  }

  @Get('manifest') manifest() { return manifest(); }
  @Get('health') health() { return this.master.health(); }
  @Get('stats') stats() { return this.master.stats(); }

  @Get('email') @Header('Cache-Control', 'no-store') emailStatus() { return this.email.status(); }
  @Post('email') @HttpCode(200)
  saveEmail(@Req() req: MasterRequest, @Body(new ZodPipe(emailSaveSchema)) b: z.infer<typeof emailSaveSchema>) { return this.email.save(this.actor(req), b.baseVersion, b.settings); }
  @Post('email/test') @HttpCode(200)
  testEmail(@Req() req: MasterRequest, @Body(new ZodPipe(emailTestSchema)) b: z.infer<typeof emailTestSchema>) { return this.email.test(this.actor(req), b.to); }

  @Get('controls') @Header('Cache-Control', 'no-store') switchStatus() { return this.controls.status(); }
  @Post('controls') @HttpCode(200) @Header('Cache-Control', 'no-store')
  setSwitch(@Req() req: MasterRequest, @Body(new ZodPipe(controlChangeSchema)) b: z.infer<typeof controlChangeSchema>) { return this.controls.change(this.actor(req), req.master!.name, b); }

  @Get('oidc') @Header('Cache-Control', 'no-store') oidcStatus() { return this.oidc.status(); }
  @Post('oidc') @HttpCode(200)
  saveOidc(@Req() req: MasterRequest, @Body(new ZodPipe(oidcSaveSchema)) b: z.infer<typeof oidcSaveSchema>) { return this.oidc.save(this.actor(req), b.baseVersion, b.settings); }
  @Post('oidc/test') @HttpCode(200)
  testOidc(@Req() req: MasterRequest) { return this.oidc.test(this.actor(req)); }

  @Post('identity/find') @HttpCode(200) @Header('Cache-Control', 'no-store')
  findPerson(@Body(new ZodPipe(identityFindSchema)) b: z.infer<typeof identityFindSchema>) { return this.identity.find(b); }
  @Post('identity/state') @HttpCode(200)
  personState(@Req() req: MasterRequest, @Body(new ZodPipe(identityStateSchema)) b: z.infer<typeof identityStateSchema>) { return this.identity.state(this.actor(req), b); }

  @Post('launch') @HttpCode(200) @Header('Cache-Control', 'no-store')
  launch(@Req() req: MasterRequest, @Body(new ZodPipe(launchBody)) b: z.infer<typeof launchBody>) { return this.console.launch(b.admin, { id: req.master!.sub, name: req.master!.name }); }

  @Get('trial') @Header('Cache-Control', 'no-store') trial() { return this.trials.status(); }
  @Post('trial') @HttpCode(200)
  saveTrial(@Req() req: MasterRequest, @Body(new ZodPipe(trialSaveSchema)) b: z.infer<typeof trialSaveSchema>) { return this.trials.save(this.actor(req), b.baseVersion, b.settings); }
  @Post('trial/start') @HttpCode(200)
  startTrial(@Req() req: MasterRequest, @Body(new ZodPipe(trialStartSchema)) b: z.infer<typeof trialStartSchema>) { return this.trials.start(this.actor(req), b); }

  @Get('plan-catalogue') @Header('Cache-Control', 'no-store') planCatalogue() { return this.plans.status(); }
  @Post('plan-catalogue') @HttpCode(200)
  savePlans(@Req() req: MasterRequest, @Body(new ZodPipe(plansSaveSchema)) b: z.infer<typeof plansSaveSchema>) { return this.plans.save(this.actor(req), req.master!.name, b.baseVersion, b.change); }

  @Post('commands') @HttpCode(200) @Header('Cache-Control', 'no-store')
  command(@Req() req: MasterRequest, @Body(new ZodPipe(commandBody)) b: z.infer<typeof commandBody>) { return this.commands.run({ id: req.master!.sub, name: req.master!.name }, b); }

  @Get(':list')
  async list(@Param('list') name: string, @Query(new ZodPipe(listQuery)) q: z.infer<typeof listQuery>) {
    const page = await this.master.list(this.known(name), q);
    return { ...page, items: page.items.map(shown) };
  }
  @Get(':list/:id')
  async detail(@Param('list') name: string, @Param('id') id: string) {
    const d = await this.master.detail(this.known(name), id);
    return { ...d, row: shown(d.row) };
  }
  private known(name: string): ListKey {
    const list = LISTS.find((l) => l.resource === name);
    if (!list) throw new NotFoundException();
    return list.resource;
  }
}
