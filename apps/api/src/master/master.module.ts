import { AuthModule } from '../auth/auth.module';
import { Module } from '@nestjs/common';
import { ConsoleModule } from '../console/console.module';
import { SuperAdminModule } from '../super-admin/super-admin.module';
import { MasterController } from './master.controller';
import { MasterGuard } from './master.guard';
import { MasterService } from './master.service';

@Module({ imports: [AuthModule, ConsoleModule, SuperAdminModule], controllers: [MasterController], providers: [MasterGuard, MasterService] })
export class MasterModule {}
