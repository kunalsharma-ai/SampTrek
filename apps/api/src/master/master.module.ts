import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BackupsModule } from '../backups/backups.controller';
import { BillingModule } from '../billing/billing.module';
import { CompanySignInModule } from '../company-sign-in/company-sign-in.module';
import { ConsoleModule } from '../console/console.module';
import { MarketplaceModule } from '../marketplace/catalogue.controller';
import { SampConnectModule } from '../sampconnect/sampconnect.module';
import { StatusModule } from '../status/status.service';
import { SuperAdminModule } from '../super-admin/super-admin.module';
import { MasterActions } from './actions';
import { MasterCommands } from './commands.service';
import { MasterControls } from './controls.service';
import { MasterController } from './master.controller';
import { MasterGuard } from './master.guard';
import { MasterService } from './master.service';
import { MasterSections } from './sections';
import { MasterTrials } from './trials.service';

@Module({
  imports: [AuthModule, BackupsModule, BillingModule, CompanySignInModule, ConsoleModule, MarketplaceModule, SampConnectModule, StatusModule, SuperAdminModule],
  controllers: [MasterController], providers: [MasterGuard, MasterSections, MasterService, MasterActions, MasterCommands, MasterControls, MasterTrials],
})
export class MasterModule {}
