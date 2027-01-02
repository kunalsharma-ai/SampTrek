/**
 * What the Console Admin shows beyond the Super Admin's own screens (docs/CONSOLE_ADMIN.md), and the log of what the
 * SampTrek team did, for the Master Samp Console.
 */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { ConsoleUser } from './console-auth';
import { Permission } from './permissions';
import { OPEN_TICKETS, SupportService } from './support.service';

/** Changes made by the SampTrek team (Super Admin or Console Admin), and new registrations. */
export const CONSOLE_AUDIT: Prisma.AuditEventWhereInput = { OR: [{ action: { startsWith: 'superadmin.' } }, { action: { startsWith: 'console.' } }, { action: 'org.registered' }, { actorId: { startsWith: 'master:' } }, { actorId: { startsWith: 'console:' } }] };

@Injectable()
export class ConsoleService {
  constructor(private readonly prisma: PrismaService, private readonly admin: SuperAdminService, readonly support: SupportService) {}

  /** Only what the person may see: a part they have no permission for is left out. */
  async overview(u: ConsoleUser) {
    const can = (p: Permission) => u.permissions.includes(p);
    const day = (d: number) => new Date(Date.now() - d * 86_400_000);
    const tickets = can('tickets.view');
    const enquiries = can('enquiries.view');
    const [all, open, mine, resolved30, fresh, last30] = await Promise.all([
      can('clients.view') ? this.admin.overview() : null,
      tickets ? this.prisma.supportTicket.groupBy({ by: ['status'], where: { status: { in: OPEN_TICKETS } }, _count: true }) : null,
      tickets ? this.prisma.supportTicket.count({ where: { status: { in: OPEN_TICKETS }, assigneeId: u.id } }) : null,
      tickets ? this.prisma.supportTicket.count({ where: { resolvedAt: { gte: day(30) } } }) : null,
      enquiries ? this.prisma.websiteEnquiry.count({ where: { status: 'NEW' } }) : null,
      enquiries ? this.prisma.websiteEnquiry.count({ where: { createdAt: { gte: day(30) } } }) : null,
    ]);
    return {
      clients: all && { ...all, recentActivity: can('audit.view') ? all.recentActivity : null, automationRuns: can('automation.view') ? all.automationRuns : null },
      tickets: open && { open: open.reduce((n, r) => n + r._count, 0), byStatus: Object.fromEntries(open.map((r) => [r.status, r._count])), mine, resolved30 },
      enquiries: enquiries ? { new: fresh, last30 } : null,
    };
  }

  async auditLog(q: { q?: string; after?: string; take: number }) {
    const text = q.q ? { contains: q.q, mode: 'insensitive' as const } : null;
    const rows = await this.prisma.auditEvent.findMany({
      where: { AND: [CONSOLE_AUDIT, ...(text ? [{ OR: [{ action: text }, { organization: { name: text } }] }] : [])] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.take + 1, ...(q.after ? { cursor: { id: q.after }, skip: 1 } : {}),
      include: { organization: { select: { id: true, name: true } } },
    });
    const page = rows.slice(0, q.take);
    const people = await this.prisma.user.findMany({ where: { id: { in: [...new Set(page.map((r) => r.actorId).filter((x): x is string => !!x && !x.includes(':')))] } }, select: { id: true, name: true } });
    const byId = new Map(people.map((p) => [p.id, p.name]));
    return {
      items: page.map((r) => {
        const d = (r.detail ?? {}) as { bySuperAdmin?: string; byConsole?: string };
        return {
          id: r.id, at: r.createdAt, action: r.action, organization: r.organization, entityType: r.entityType, entityId: r.entityId, detail: r.detail,
          who: d.byConsole ?? (r.actorId ? byId.get(r.actorId) ?? d.bySuperAdmin ?? 'Removed user' : d.bySuperAdmin === 'automation' ? 'Automation' : 'System'),
          from: r.actorId?.startsWith('master:') ? 'Master Console' : r.actorId?.startsWith('console:') ? 'Console Admin' : 'SampTrek',
        };
      }),
      next: rows.length > q.take ? page[page.length - 1].id : null,
    };
  }
}
