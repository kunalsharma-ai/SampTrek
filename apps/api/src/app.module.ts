import { Module } from '@nestjs/common';
import { EntitlementsModule } from './super-admin/entitlements';
import { SuperAdminModule } from './super-admin/super-admin.module';
import { ConsoleModule } from './console/console.module';
import { MasterModule } from './master/master.module';
import { BillingModule } from './billing/billing.module';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditModule } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { CallbacksModule } from './callbacks/callbacks.service';
import { ClientsModule } from './clients/clients.controller';
import { AnalyticsModule } from './analytics/analytics.controller';
import { DashboardModule } from './dashboard/dashboard.controller';
import { FinanceModule } from './finance/finance.controller';
import { AccountingModule } from './accounting/accounting.module';
import { AiModule } from './ai/ai.controller';
import { TasksModule } from './tasks/tasks.service';
import { CollaborationModule } from './collaboration/collaboration';
import { ChatModule } from './chat/chat';
import { SampConnectModule } from './sampconnect/sampconnect.module';
import { MonitorModule } from './monitor/monitor.controller';
import { QuotasModule } from './quotas/quotas.controller';
import { PortalModule } from './portal/portal.controller';
import { ReportsModule } from './reports/reports.controller';
import { WonBidsModule } from './won-bids/won-bids.controller';
import { SampbidxModule } from './sampbidx/sampbidx.controller';
import { SampbidxOutboxModule } from './sampbidx/sampbidx-outbox';
import { SampleonModule } from './sampleon/sampleon.controller';
import { PublicApiModule } from './public-api/public-api.controller';
import { WebhooksModule } from './webhooks/webhooks.service';
import { MailModule } from './mail/mail.service';
import { SchedulesModule } from './schedules/schedules.service';
import { IntegrationsModule } from './integrations/integrations.service';
import { PrismaModule } from './prisma/prisma.service';
import { PushModule } from './push/push';
import { ProjectsModule } from './projects/projects.controller';
import { RecycleBinModule } from './projects/recycle-bin';
import { CustomOptionsModule } from './custom-options/custom-options';
import { PartyLogosModule } from './parties/logos';
import { AutoLogoModule } from './parties/auto-logo';
import { CustomFieldsModule } from './custom-fields/custom-fields';
import { DashboardLinksModule } from './dashboard-links/dashboard-links';
import { ClientLinksModule } from './client-links/client-links';
import { NumberingModule } from './numbering/numbering';
import { RedirectsModule } from './redirects/redirects.controller';
import { RequestsModule } from './requests/requests.controller';
import { PrivacyModule } from './privacy/privacy';
import { RedirectHealthModule } from './redirect-health/redirect-health';
import { BrandingModule } from './branding/branding';
import { QuotesModule } from './quotes/quotes';
import { VendorSignupModule } from './vendor-signup/vendor-signup';
import { BackupsModule } from './backups/backups.controller';
import { StatusModule } from './status/status.service';
import { SurveyModule } from './survey/survey.controller';
import { UniqueLinksModule } from './unique-links/unique-links';
import { UsersModule } from './users/users.controller';
import { FeatureAccessModule } from './feature-access/feature-access';
import { VendorsModule } from './vendors/vendors.controller';
import { StoryModule } from './story/story';
import { GreetingsModule } from './greetings/greetings';
import { MarketplaceModule } from './marketplace/catalogue.controller';
import { SwitchesModule } from './switches/switches';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    SwitchesModule,
    AuditModule,
    EntitlementsModule,
    IntegrationsModule,
    SuperAdminModule,
    ConsoleModule,
    MasterModule,
    BillingModule,
    PushModule,
    AuthModule,
    UsersModule,
    FeatureAccessModule,
    ClientsModule,
    VendorsModule,
    StoryModule,
    GreetingsModule,
    MarketplaceModule,
    ProjectsModule,
    RecycleBinModule,
    CustomOptionsModule,
    PartyLogosModule,
    AutoLogoModule,
    CustomFieldsModule,
    ClientLinksModule,
    DashboardLinksModule,
    NumberingModule,
    RedirectsModule,
    SurveyModule,
    CallbacksModule,
    FinanceModule,
    AccountingModule,
    TasksModule,
    CollaborationModule,
    ChatModule,
    SampConnectModule,
    AiModule,
    MonitorModule,
    QuotasModule,
    AnalyticsModule,
    DashboardModule,
    PortalModule,
    RequestsModule,
    QuotesModule, PrivacyModule, BrandingModule, RedirectHealthModule,
    VendorSignupModule,
    BackupsModule,
    StatusModule,
    UniqueLinksModule,
    ReportsModule,
    WonBidsModule,
    SampbidxOutboxModule,
    SampbidxModule,
    SampleonModule,
    WebhooksModule,
    PublicApiModule,
    MailModule,
    SchedulesModule,
  ],
})
export class AppModule {}
