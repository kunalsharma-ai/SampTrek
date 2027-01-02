import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CompanyOidcService } from './company-oidc';
import { CompanyLinkController, CompanySignInController, CompanySignInService } from './company-sign-in';
import { IdentityService } from './identity';

/** Signing in with a Sampledge account, through the company's own identity server (docs/COMPANY_SIGN_IN.md). */
@Module({ imports: [AuthModule], controllers: [CompanySignInController, CompanyLinkController], providers: [CompanyOidcService, CompanySignInService, IdentityService], exports: [CompanyOidcService, IdentityService] })
export class CompanySignInModule {}
