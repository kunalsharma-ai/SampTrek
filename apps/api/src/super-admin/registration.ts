import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SampConnectService } from '../sampconnect/sampconnect.service';
import { SuperAdminService } from './super-admin.service';

export interface RegistrationInput { companyName: string; contactName: string; email: string; phone?: string; website?: string; message?: string; plan?: string; sampconnectTerms?: number }

/** A company registers itself: the public form and the company sign-in (docs/COMPANY_SIGN_IN.md) both end here. */
@Injectable()
export class RegistrationService {
  constructor(private readonly svc: SuperAdminService, private readonly prisma: PrismaService, private readonly sampconnect: SampConnectService) {}

  async open() {
    return (await this.svc.settings()).registrationOpen;
  }

  async plans() {
    return (await this.svc.plans()).filter((p) => p.active).map((p) => ({ code: p.code, name: p.name, description: p.description, priceLabel: p.priceLabel }));
  }

  /** The new organisation's first admin, or null when this email already has a registration waiting. */
  async submit(b: RegistrationInput): Promise<string | null> {
    const terms = await this.sampconnect.legal();
    if (terms && (!b.sampconnectTerms || b.sampconnectTerms > terms.version)) throw new BadRequestException('Read and accept the SampConnect terms to go on');
    if (await this.prisma.user.count({ where: { email: b.email, organization: { status: 'PENDING' } } })) return null;
    const plan = b.plan && (await this.prisma.plan.findFirst({ where: { code: b.plan, active: true } })) ? b.plan : null;
    const { adminId } = await this.svc.createOrganization(null, {
      name: b.companyName, adminName: b.contactName, adminEmail: b.email, status: 'PENDING', planCode: null,
      registration: { contactName: b.contactName, phone: b.phone ?? null, website: b.website ?? null, message: b.message ?? null, requestedPlan: plan, sampconnectTerms: terms ? b.sampconnectTerms : null, at: new Date().toISOString() },
    });
    return adminId;
  }
}
