import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CompanySignInModule } from '../company-sign-in/company-sign-in.module';
import { SuperAdminModule } from '../super-admin/super-admin.module';
import { ConsoleGuard } from './console-auth';
import { ConsoleController, ConsoleSetupController, ConsoleSignInController, ContactController, SupportTicketsController } from './console.controller';
import { ConsoleService } from './console.service';
import { EmailSetup } from './email-setup';
import { SupportService } from './support.service';

/** The Console Admin (docs/CONSOLE_ADMIN.md), with the support tickets and website enquiries it answers. */
@Module({
  imports: [AuthModule, CompanySignInModule, SuperAdminModule],
  controllers: [ConsoleSetupController, ConsoleSignInController, ConsoleController, SupportTicketsController, ContactController],
  providers: [ConsoleGuard, EmailSetup, ConsoleService, SupportService],
  exports: [ConsoleService, EmailSetup],
})
export class ConsoleModule {}
