import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AutomationService } from './automation';
import { ClientInvitations } from './client-invitations';
import { LimitAlertsService } from './limit-alerts';
import { RegistrationController, SuperAdminController } from './super-admin.controller';
import { PlanCatalogue, PublicPlansController } from './plan-catalogue';
import { SampConnectModule } from '../sampconnect/sampconnect.module';
import { SuperAdminService } from './super-admin.service';
import { WebsiteSeoAdminController, WebsiteSeoPublicController, WebsiteSeoService } from './website-seo';

@Module({
  imports: [AuthModule, SampConnectModule],
  controllers: [SuperAdminController, RegistrationController, PublicPlansController, WebsiteSeoPublicController, WebsiteSeoAdminController],
  providers: [SuperAdminService, PlanCatalogue, ClientInvitations, WebsiteSeoService, AutomationService, LimitAlertsService],
  exports: [SuperAdminService, PlanCatalogue, AutomationService, WebsiteSeoService, ClientInvitations, LimitAlertsService],
})
export class SuperAdminModule {}
