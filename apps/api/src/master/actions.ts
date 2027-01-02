import { Injectable } from '@nestjs/common';
import { BackupsService } from '../backups/backups.service';
import { BillingService } from '../billing/billing.service';
import { ConsoleAuthService } from '../console/console-auth';
import { ConsoleService } from '../console/console.service';
import { CatalogueService } from '../marketplace/catalogue.service';
import { MarketplaceTemplatesService } from '../marketplace/marketplace-templates.service';
import { RateCardService } from '../marketplace/rate-card.service';
import { PrismaService } from '../prisma/prisma.service';
import { SampConnectService } from '../sampconnect/sampconnect.service';
import { StatusService } from '../status/status.service';
import { AutomationService } from '../super-admin/automation';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { WebsiteSeoService } from '../super-admin/website-seo';
import { MasterService } from './master.service';

/** The services a change from the Master Samp Console uses: the same ones as SampTrek's own screens. */
@Injectable()
export class MasterActions {
  constructor(
    readonly prisma: PrismaService,
    readonly lists: MasterService,
    readonly admin: SuperAdminService,
    readonly console: ConsoleAuthService,
    readonly team: ConsoleService,
    readonly billing: BillingService,
    readonly sampconnect: SampConnectService,
    readonly rateCards: RateCardService,
    readonly catalogue: CatalogueService,
    readonly templates: MarketplaceTemplatesService,
    readonly automation: AutomationService,
    readonly website: WebsiteSeoService,
    readonly status: StatusService,
    readonly backups: BackupsService,
  ) {}
}
