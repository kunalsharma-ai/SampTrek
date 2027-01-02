import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { CompanySignInModule } from '../company-sign-in/company-sign-in.module';
import { ConsoleModule } from '../console/console.module';
import { SuperAdminModule } from '../super-admin/super-admin.module';
import { MasterController } from './master.controller';
import { MasterGuard } from './master.guard';
import { MasterService } from './master.service';

@Module({ imports: [AuthModule, CompanySignInModule, ConsoleModule, SuperAdminModule], controllers: [MasterController], providers: [MasterGuard, MasterService] })
export class MasterModule {}
