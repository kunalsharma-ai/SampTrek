import { Body, Controller, Get, HttpCode, Module, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser } from '../auth/auth.types';
import { CurrentUser, Roles } from '../auth/decorators';
import { ZodPipe } from '../common/zod.pipe';
import { SampConnectService } from './sampconnect.service';

const id = z.string().trim().min(1).max(64);
const launchSchema = z.object({ view: z.enum(['embed', 'tab']).default('embed'), conversationId: z.string().trim().min(1).max(200).optional(), withUserId: id.optional() }).strict();
const accessSchema = z.object({ userIds: z.array(id).min(1).max(500), on: z.boolean() }).strict();
const giveSchema = z.object({ given: z.boolean() }).strict();

/** SampConnect chat for signed-in staff (docs/SAMPCONNECT_CHAT.md). Not tied to plan features: only the Super Admin and the org admin can turn it off. */
@Controller('sampconnect')
export class SampConnectController {
  constructor(private readonly svc: SampConnectService) {}

  @Get('chat/status')
  status(@CurrentUser() u: AuthUser) {
    return this.svc.status(u);
  }

  @Post('chat/launch')
  @HttpCode(200)
  launch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(launchSchema)) b: z.infer<typeof launchSchema>) {
    return this.svc.launch(u, b);
  }

  /** Settings → SampConnect: admins switch SampConnect off or on per person. */
  @Get('access')
  @Roles('ADMIN')
  access(@CurrentUser() u: AuthUser) {
    return this.svc.access(u);
  }

  @Put('access')
  @Roles('ADMIN')
  setAccess(@CurrentUser() u: AuthUser, @Body(new ZodPipe(accessSchema)) b: z.infer<typeof accessSchema>) {
    return this.svc.setAccess(u, b.userIds, b.on);
  }
}

/** Super Admin → SampConnect (checked in auth.guard.ts for every super-admin/ route). Counts and errors, never messages. */
@Controller('super-admin/sampconnect')
@Roles('ADMIN')
export class SampConnectConsoleController {
  constructor(private readonly svc: SampConnectService) {}

  @Get()
  overview() {
    return this.svc.overview();
  }

  @Put('organizations/:id')
  give(@CurrentUser() u: AuthUser, @Param('id') orgId: string, @Body(new ZodPipe(giveSchema)) b: z.infer<typeof giveSchema>) {
    return this.svc.give(u, orgId, b.given);
  }

  @Post('organizations/:id/retry')
  @HttpCode(200)
  retry(@CurrentUser() u: AuthUser, @Param('id') orgId: string) {
    return this.svc.retry(u, orgId);
  }

  @Post('organizations/:id/chat')
  @HttpCode(200)
  chat(@CurrentUser() u: AuthUser, @Param('id') orgId: string) {
    return this.svc.consoleChat(u, orgId);
  }
}

@Module({ providers: [SampConnectService], controllers: [SampConnectController, SampConnectConsoleController], exports: [SampConnectService] })
export class SampConnectModule {}
