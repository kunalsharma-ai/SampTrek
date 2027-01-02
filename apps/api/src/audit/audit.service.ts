import { Global, Injectable, Module } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Tx = Prisma.TransactionClient | PrismaService;

/** A change made from the Master Samp Console (docs/MASTER_CONSOLE.md): its admin has no user here, so entries carry the name. */
export const fromMaster = new AsyncLocalStorage<{ name: string; recorded: boolean }>();

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  record(
    entry: { organizationId: string; actorId?: string | null; action: string; entityType: string; entityId: string; detail?: unknown },
    tx: Tx = this.prisma,
  ) {
    const master = entry.actorId?.startsWith('master:') ? fromMaster.getStore() : undefined;
    if (master) master.recorded = true;
    return tx.auditEvent.create({
      data: {
        organizationId: entry.organizationId,
        actorId: entry.actorId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        detail: (master ? { ...(entry.detail as object), byConsole: master.name } : entry.detail ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
