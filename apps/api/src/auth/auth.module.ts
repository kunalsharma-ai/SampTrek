import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { MfaAdminController, MfaController, MfaService } from './mfa.service';
import { SessionService } from './session.service';
import { SampConnectModule } from '../sampconnect/sampconnect.module';
import { SampConnectOpenController, SampConnectOpenService } from '../sampconnect/open';
import { ConsoleAuthService } from '../console/console-auth';
import { LoginAsController } from './login-as';
import { ObserveTokens } from '../super-admin/observe';
import { PasswordController, PasswordService, TeamController } from './password.service';
import { SsoAdminController, SsoController, SsoService } from './sso.service';

@Module({
  imports: [JwtModule.register({}), SampConnectModule],
  controllers: [AuthController, MfaController, MfaAdminController, SsoController, SsoAdminController, PasswordController, TeamController, LoginAsController, SampConnectOpenController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, MfaService, SessionService, SsoService, PasswordService, ObserveTokens, SampConnectOpenService, ConsoleAuthService],
  exports: [SessionService, PasswordService, ObserveTokens, ConsoleAuthService],
})
export class AuthModule {}
