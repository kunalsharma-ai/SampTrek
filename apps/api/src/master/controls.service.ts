/** The switches for the whole of SampTrek in the Master Samp Console (docs/MASTER_CONSOLE.md). What they do is in switches/switches.ts. */
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuditService, fromMaster } from '../audit/audit.service';
import { AuthUser } from '../auth/auth.types';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { FEATURES } from '../super-admin/features';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { Flip, SIGNS_OUT, SwitchesService, SWITCHES_ID, SwitchState, USUAL } from '../switches/switches';
import { Control, ControlChange, ControlResult, CONTROLS, ControlsStatus } from './controls';
import { onto } from './preview';

interface Offered { key: string; label?: string; description?: string }
const SAMPCONNECT = 'integration.sampconnect';
const OFFERED: Offered[] = [
  { key: 'application', description: 'Off: everybody is signed out and every page shows your message, survey links too. Nothing is sent or fetched. Waiting work goes on afterwards, and backups continue. Super Admins can sign in, to reach the Console Admin.' },
  { key: 'maintenance', description: 'On: staff, portals and API keys see your message and cannot work. Website pages and survey links stay open, so respondents are not lost.' },
  { key: 'login', description: 'Off: no new sign-in by password, code, Google, Microsoft, Zoho, Sampledge account, SampConnect or phone app. People who are signed in go on. Super Admins can still sign in.' },
  { key: 'registration', description: 'Off: no company can register on SampTrek\u2019s own website. It is the same setting as "Registration open".' },
  { key: 'client-access' },
  { key: 'admin-access' },
  { key: 'notifications', description: 'Off: no notices by email, push or alert webhook, and no scheduled reports. Emails for signing in, invitations and security still go out.' },
  { key: SAMPCONNECT, label: 'SampConnect', description: 'Off: nobody can open SampConnect from SampTrek. Nothing is deleted.' },
  ...FEATURES.map((f) => ({ key: f.key.startsWith('integration.') ? f.key : `feature.${f.key}`, label: f.label, description: f.summary })),
];

interface Now { state: SwitchState; revision: number; registration: boolean; sampconnect: boolean | null }

@Injectable()
export class MasterControls {
  constructor(private readonly prisma: PrismaService, private readonly live: SwitchesService, private readonly admin: SuperAdminService, private readonly integrations: IntegrationsService, private readonly audit: AuditService) {}

  async status(): Promise<ControlsStatus> { return this.view(await this.now(this.prisma, this.admin, this.integrations)); }

  private async now(db: Prisma.TransactionClient, admin: SuperAdminService, integrations: IntegrationsService): Promise<Now> {
    const row = await db.platformSwitches.findUnique({ where: { id: SWITCHES_ID } });
    const registration = (await admin.settings()).registrationOpen;
    const { env } = await integrations.resolve(null, 'sampconnect');
    return { state: (row?.state as unknown as SwitchState | undefined) ?? USUAL, revision: row?.revision ?? 0, registration, sampconnect: env.SAMPCONNECT_PARTNER_URL?.trim() ? (env.SAMPCONNECT_ENABLED ?? 'on').trim() !== 'off' : null };
  }

  private view(n: Now): ControlsStatus {
    const controls = OFFERED.flatMap((c): Control[] => {
      if (c.key === SAMPCONNECT && n.sampconnect === null) return []; // not connected, so there is nothing to switch
      const flip = n.state.set[c.key] as Flip | undefined;
      const on = c.key === 'registration' ? n.registration : c.key === SAMPCONNECT ? !!n.sampconnect : c.key === 'maintenance' ? !!flip : !flip;
      const note = flip ? `Since ${flip.at.slice(0, 16).replace('T', ' ')} UTC, by ${flip.by}`.slice(0, 300) : null;
      return [{ ...c, on, locked: null, note }];
    });
    return { version: createHash('sha256').update(JSON.stringify([n.revision, controls.map((c) => [c.key, c.on])])).digest('hex').slice(0, 24), controls };
  }

  async change(u: AuthUser, name: string, b: ControlChange): Promise<ControlResult> {
    const result = await this.prisma.$transaction(async (tx): Promise<ControlResult> => {
      // The same services as SampTrek's own screens, writing inside this transaction.
      const admin = onto(this.admin, tx, this.prisma);
      const integrations = onto(this.integrations, tx, this.prisma);
      const before = await this.now(tx, admin, integrations);
      const status = this.view(before);
      const control = status.controls.find((c) => c.key === b.key);
      if (!control) return { outcome: 'refused', message: 'SampTrek does not have this switch.', status };
      if (b.baseVersion !== null && b.baseVersion !== status.version) return { outcome: 'conflict', message: 'A switch was changed in the meantime. Look at the switches again first.', status };

      const { set, ended } = before.state;
      const flip = set[b.key] as Flip | undefined;
      if (control.on === b.on && (!flip || flip.message === b.message)) return { outcome: 'applied', status };

      const usual = b.key === 'maintenance' ? !b.on : b.on;
      const at = new Date().toISOString();
      const state: SwitchState = { set: { ...set }, ended: { ...ended } };
      if (b.key !== 'registration' && b.key !== SAMPCONNECT) {
        delete state.set[b.key];
        if (!usual) state.set[b.key] = { by: name, at: flip?.at ?? at, message: b.message };
        if (!usual && !flip && SIGNS_OUT.includes(b.key)) state.ended[b.key] = at;
      }
      const revision = before.revision + 1;
      const saved = { revision, state: state as unknown as Prisma.InputJsonValue };
      await tx.platformSwitches.upsert({ where: { id: SWITCHES_ID }, create: { id: SWITCHES_ID, ...saved }, update: saved });

      const organizationId = await admin.ownerId();
      const actor = { ...u, organizationId };
      await fromMaster.run({ name: u.name, recorded: false }, async () => {
        if (b.key === 'registration') await admin.saveSettings(actor, { registrationOpen: b.on });
        if (b.key === SAMPCONNECT) await integrations.storePlatform('sampconnect', { SAMPCONNECT_ENABLED: b.on ? 'on' : 'off' }, null, actor);
        const label = control.label ?? CONTROLS[b.key as keyof typeof CONTROLS].label;
        await this.audit.record({ organizationId, actorId: u.id, action: b.on ? 'console.switch_on' : 'console.switch_off', entityType: 'PlatformSwitches', entityId: b.key, detail: { label, reason: b.reason, message: b.message } }, tx);
      });
      return { outcome: 'applied', status: this.view(await this.now(tx, admin, integrations)) };
    }, { maxWait: 10_000, timeout: 30_000 });
    // This server follows at once, the others within a few seconds.
    if (result.outcome === 'applied') await this.live.refresh();
    return result;
  }
}
