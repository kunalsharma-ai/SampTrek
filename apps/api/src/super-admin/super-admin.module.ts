import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AutomationService } from './automation';
import { LimitAlertsService } from './limit-alerts';
import { RegistrationController, SuperAdminController } from './super-admin.controller';
import { SampConnectModule } from '../sampconnect/sampconnect.module';
import { SuperAdminService } from './super-admin.service';
import { WebsiteSeoAdminController, WebsiteSeoPublicController, WebsiteSeoService } from './website-seo';

@Module({
  imports: [AuthModule, SampConnectModule],
  controllers: [SuperAdminController, RegistrationController, WebsiteSeoPublicController, WebsiteSeoAdminController],
  providers: [SuperAdminService, WebsiteSeoService, AutomationService, LimitAlertsService],
  exports: [SuperAdminService, LimitAlertsService],
})
export class SuperAdminModule {}
