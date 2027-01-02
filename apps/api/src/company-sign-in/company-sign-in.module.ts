import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { SuperAdminModule } from '../super-admin/super-admin.module';
import { CompanyOidcService } from './company-oidc';
import { CompanySignInController, CompanySignInService } from './company-sign-in';

/** "Continue with ..." through the company's own OpenID Connect server (docs/COMPANY_SIGN_IN.md). */
@Module({ imports: [AuthModule, SuperAdminModule], controllers: [CompanySignInController], providers: [CompanyOidcService, CompanySignInService], exports: [CompanyOidcService] })
export class CompanySignInModule {}
