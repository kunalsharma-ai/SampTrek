/**
 * The invitation of a new client organisation: one email to its first admin with the link to choose a password
 * (docs/CONSOLE_ADMIN.md). Queued in the same transaction as the organisation, so there is exactly one, and mail trouble
 * never stops an organisation from being made. Organisations from before it have no row and are never written to.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ClientInvitationStatus, Prisma } from '@prisma/client';
import { decryptSecret, encryptSecret } from '../auth/totp';
import { config } from '../common/config';
import { IntegrationsService } from '../integrations/integrations.service';
import { mailProblem, MailService } from '../mail/mail.service';
import { PasswordService } from '../auth/password.service';
import { companyStartUrl } from '../auth/sampledge';
import { PrismaService } from '../prisma/prisma.service';
import { switches } from '../switches/switches';

const MIN = 60_000;
/** Waits after each failed try: about a day in all, well inside the 72 hours the link works. */
const RETRY_MINUTES = [2, 10, 60, 240, 720];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const linkKey = () => `invitation:${config.integrationsEncryptionKey}`;

@Injectable()
export class ClientInvitations {
  private readonly log = new Logger(ClientInvitations.name);
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly integrations: IntegrationsService, private readonly passwords: PasswordService) {}

  async enabled(): Promise<boolean> {
    return (await this.prisma.consoleSettings.findUnique({ where: { id: 'console' }, select: { clientInvitation: true } }))?.clientInvitation ?? true;
  }

  /** Decided when the organisation is made: one skipped now is not sent later by itself. */
  async plan(): Promise<Pick<Prisma.ClientInvitationCreateInput, 'status' | 'detail' | 'nextAttemptAt'>> {
    const skip = (detail: string) => ({ status: 'SKIPPED' as const, detail });
    if (!(await this.enabled())) return skip('The automatic invitation is switched off.');
    const owner = await this.integrations.ownerId();
    if (!owner || !(await this.mail.status(owner)).configured) return skip('Email sending is not set up.');
    // The request that makes the organisation sends it; the timer takes over only if that one stops half-way.
    return { status: 'QUEUED', nextAttemptAt: new Date(Date.now() + 2 * MIN) };
  }

  /** First try, right after the organisation was made. True when the mail server accepted it. */
  async sendNow(orgId: string, link: string): Promise<boolean> {
    const r = await this.prisma.clientInvitation.updateMany({ where: { id: orgId, status: 'QUEUED', attempts: 0 }, data: { link: encryptSecret(link, linkKey()), attempts: 1, nextAttemptAt: new Date(Date.now() + 2 * MIN) } });
    return r.count === 1 && this.deliver(orgId);
  }

  private async deliver(orgId: string): Promise<boolean> {
    const inv = await this.prisma.clientInvitation.findUniqueOrThrow({ where: { id: orgId } });
    const admin = await this.prisma.user.findUnique({ where: { id: inv.userId }, include: { organization: true, sampledge: true } });
    const end = async (status: ClientInvitationStatus, detail: string | null = null) => {
      await this.prisma.clientInvitation.update({ where: { id: orgId }, data: { status, detail, link: null, nextAttemptAt: null } });
      return status === 'SENT';
    };
    if (!admin || !admin.active || admin.organization.status !== 'ACTIVE') return end('SKIPPED', 'The organisation or its admin is no longer active.');
    if (admin.passwordSetAt) return end('SKIPPED', 'The person had already chosen a password.');
    // No link: the request that made the organisation stopped before its own try.
    // Started with a Sampledge account (docs/COMPANY_SIGN_IN.md): there is no password to choose.
    const own = !!admin.sampledge;
    const url = inv.link ? decryptSecret(inv.link, linkKey()) : own ? companyStartUrl(inv.to) : (await this.passwords.issue(admin, 'invite', null)).url;
    if (!inv.link) await this.prisma.clientInvitation.update({ where: { id: orgId }, data: { link: encryptSecret(url, linkKey()) } });
    const org = admin.organization.name;
    const how = own ? 'Open it with your Sampledge account.' : 'Choose a password to start (the link works for 72 hours).';
    try {
      await this.mail.send({
        account: true,
        organizationId: (await this.integrations.ownerId())!,
        to: [inv.to],
        subject: `Your SampTrek workspace for ${org} is ready`.replace(/[\r\n]+/g, ' '),
        text: `Hello ${admin.name},\n\nYour SampTrek workspace for ${org} is ready. ${how}\n\n${url}\n`,
        html: `<p>Hello ${esc(admin.name)},</p><p>Your SampTrek workspace for <b>${esc(org)}</b> is ready. ${how}</p><p><a href="${esc(url)}">${own ? 'Open SampTrek' : 'Choose a password'}</a></p>`,
      });
    } catch (e) {
      const detail = mailProblem(e);
      this.log.warn(`Invitation of organisation ${orgId} not sent, try ${inv.attempts}: ${detail}`);
      const wait = RETRY_MINUTES[inv.attempts - 1];
      if (!wait) return end('FAILED', detail);
      await this.prisma.clientInvitation.update({ where: { id: orgId }, data: { detail, nextAttemptAt: new Date(Date.now() + wait * MIN) } });
      return false;
    }
    return end('SENT');
  }

  /** Tries again what is due. Each row is claimed first, so two servers never send the same one. */
  async retryDue(now = new Date()): Promise<number> {
    const due = await this.prisma.clientInvitation.findMany({ where: { status: 'QUEUED', nextAttemptAt: { lte: now } }, take: 20, select: { id: true, attempts: true } });
    let sent = 0;
    for (const d of due) {
      const claim = await this.prisma.clientInvitation.updateMany({ where: { id: d.id, status: 'QUEUED', attempts: d.attempts }, data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + 10 * MIN) } });
      if (claim.count && (await this.deliver(d.id))) sent++;
    }
    return sent;
  }

  @Interval(MIN)
  async tick() {
    if (switches.closed) return;
    if (!config.callbackWorkerEnabled || this.running) return;
    this.running = true;
    try { await this.retryDue(); } catch (e) { this.log.error(`Invitations failed: ${(e as Error).message}`); } finally { this.running = false; }
  }

  /** Why the email did not go out, for the person who made the organisation. */
  async problem(orgId: string): Promise<string | null> {
    const r = await this.prisma.clientInvitation.findUnique({ where: { id: orgId }, select: { status: true, detail: true } });
    return r?.status === 'QUEUED' ? `${r.detail ?? 'The email could not be sent.'} SampTrek keeps trying for a day.` : r?.detail ?? null;
  }

  recent() {
    return this.prisma.clientInvitation.findMany({ orderBy: { createdAt: 'desc' }, take: 20, select: { updatedAt: true, to: true, status: true, detail: true } });
  }
}
