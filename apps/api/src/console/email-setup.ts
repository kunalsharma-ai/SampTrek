/**
 * SampTrek's own account email, for the Console Admin and the Master Samp Console alike: the email settings of the
 * organisation that runs the server (the same record as its Settings → Integrations) and the client invitation switch.
 * Other organisations' own mail servers are not touched here.
 */
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthUser } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { sha256 } from '../common/crypto';
import { IntegrationsService } from '../integrations/integrations.service';
import { mailProblem, MailService } from '../mail/mail.service';
import { CLIENT_INVITATION, EmailSaveResult, EmailSettings, EmailStatus, EmailTestResult, needsPassword } from '../master/email';
import { PrismaService } from '../prisma/prisma.service';
import { ClientInvitations } from '../super-admin/client-invitations';
import { ConsoleAuthService, SETTINGS_ID } from './console-auth';

const LABEL = 'Invitation to a new client';
/** The Master Samp Console waits 30 seconds for an answer. */
const TEST_MS = 18_000;
const SECURITY: Record<string, EmailStatus['security']> = { true: 'tls', starttls: 'starttls', false: 'none' };
/** Settings → Integrations can store the mail server's own words with its test; those are not repeated here. */
const shown = (ok: boolean, message: string | null) => (ok || !message || !/[("]|Could not send/.test(message) ? message ?? '' : 'The last test did not succeed. Send a new one to see why.').slice(0, 500);

@Injectable()
export class EmailSetup {
  constructor(
    private readonly prisma: PrismaService,
    private readonly integrations: IntegrationsService,
    private readonly mail: MailService,
    private readonly invitations: ClientInvitations,
    private readonly auth: ConsoleAuthService,
    private readonly audit: AuditService,
  ) {}

  async status(): Promise<EmailStatus> {
    const owner = await this.auth.ownerOrg();
    const [settings, { row, env }, enabled, recent] = await Promise.all([this.auth.settings(), this.integrations.resolve(owner, 'smtp'), this.invitations.enabled(), this.invitations.recent()]);
    const smtp = row ? await this.integrations.smtp(owner) : null;
    const from = env.MAIL_FROM?.trim() || env.SMTP_USER?.trim() || '';
    const [, name, address] = /^(.*?)\s*<([^>]+)>$/.exec(from) ?? [null, '', from];
    return {
      // The stored password is encrypted anew on every save, so this changes with it and tells nothing about it.
      version: row ? sha256(JSON.stringify([row.values, row.secrets, enabled])).slice(0, 24) : enabled ? '0' : '0-off',
      configured: !!smtp, source: row ? 'saved' : 'none',
      // Opening it makes the settings row, and with it the support forms, so a person in SampTrek does that first.
      locked: settings ? null : 'A Super Admin opens the Console Admin in SampTrek once first.',
      host: row ? env.SMTP_HOST ?? null : null,
      port: row ? Number(env.SMTP_PORT ?? 465) : null,
      security: row ? SECURITY[env.SMTP_SECURE ?? 'true'] ?? 'none' : null,
      username: env.SMTP_USER?.trim() || null, hasPassword: !!env.SMTP_PASS,
      fromName: name?.replace(/^"|"$/g, '').trim() || null, fromEmail: address || null, replyTo: env.MAIL_REPLY_TO?.trim() || null,
      automatic: [{ key: CLIENT_INVITATION, label: LABEL, description: 'Sent once to the first admin of each new client organisation, with a link to choose a password. Registrations get it when they are approved.', enabled, fixed: false }],
      lastTest: row?.lastTestAt && row.lastTestOk !== null ? { at: row.lastTestAt.toISOString(), ok: row.lastTestOk, message: shown(row.lastTestOk, row.lastTestMessage) } : null,
      recent: recent.map((r) => ({ at: r.updatedAt.toISOString(), label: LABEL, to: r.to, status: r.status.toLowerCase() as 'queued', detail: r.detail })),
    };
  }

  async save(by: AuthUser, baseVersion: string, s: EmailSettings): Promise<EmailSaveResult> {
    const now = await this.status();
    if (now.version !== baseVersion) return { outcome: 'conflict', message: 'Someone changed the email settings in the meantime. Check them and save again.', status: now };
    if (now.locked) return { outcome: 'refused', message: now.locked, status: now };
    const fields: Record<string, string> = {};
    if (s.port !== 465 && s.port !== 587) fields.port = 'SampTrek sends through port 465 or 587';
    else if ((s.port === 465) !== (s.security === 'tls')) fields.security = 'Use TLS with port 465 and STARTTLS with port 587';
    if (!s.username) fields.username = 'Enter the mailbox that sends';
    else if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s.username)) fields.username = 'Enter the full email address of the mailbox';
    if (needsPassword(now, s)) fields.password = now.hasPassword ? 'Enter the password again, because the server or mailbox changed' : 'Enter the password';
    const unknown = Object.keys(s.automatic).filter((k) => k !== CLIENT_INVITATION);
    if (unknown.length) return { outcome: 'refused', message: `SampTrek has no automatic email "${unknown[0]}"`, status: now };
    if (Object.keys(fields).length) return { outcome: 'refused', message: 'Check the marked fields.', fields, status: now };

    try {
      await this.integrations.save({ ...by, organizationId: await this.auth.ownerOrg() }, 'smtp', { values: {
        SMTP_HOST: s.host, SMTP_PORT: String(s.port), SMTP_SECURE: s.security === 'tls' ? 'true' : 'starttls', SMTP_USER: s.username, ...(s.password ? { SMTP_PASS: s.password } : {}),
        MAIL_FROM: `"${s.fromName}" <${s.fromEmail}>`, MAIL_REPLY_TO: s.replyTo,
      } });
    } catch (e) {
      if (e instanceof BadRequestException) return { outcome: 'refused', message: e.message, status: now };
      throw e;
    }
    const enabled = s.automatic[CLIENT_INVITATION];
    if (enabled !== undefined) await this.prisma.consoleSettings.update({ where: { id: SETTINGS_ID }, data: { clientInvitation: enabled } });
    const before = { host: now.host, port: now.port, security: now.security, username: now.username, fromName: now.fromName, fromEmail: now.fromEmail, replyTo: now.replyTo, [CLIENT_INVITATION]: now.automatic[0]!.enabled };
    const after = { host: s.host, port: s.port, security: s.security, username: s.username, fromName: s.fromName, fromEmail: s.fromEmail, replyTo: s.replyTo, [CLIENT_INVITATION]: enabled ?? now.automatic[0]!.enabled };
    const changed = [...Object.keys(after).filter((k) => after[k as 'host'] !== before[k as 'host']), ...(s.password ? ['password'] : [])];
    await this.record(by, 'email_settings', { changed });
    return { outcome: 'applied', message: 'Saved.', status: await this.status() };
  }

  /** One real email with the saved settings. */
  async test(by: AuthUser, to: string): Promise<EmailTestResult> {
    const now = await this.status();
    if (!now.configured) return { ok: false, message: 'Email sending is not set up. Save the mail server first.', status: now };
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('late'), { code: 'ETIMEDOUT' })), TEST_MS); });
    const text = 'Email sending from SampTrek works. You can close this message.';
    const sent = this.mail.send({ account: true, organizationId: await this.auth.ownerOrg(), to: [to], subject: 'SampTrek test email', text, html: `<p>${text}</p>` });
    const problem = await Promise.race([sent, late]).then(() => null, mailProblem).finally(() => clearTimeout(timer));
    const message = problem ?? `Accepted by ${now.host}`;
    await this.integrations.recordPlatformTest('smtp', !problem, message);
    await this.record(by, 'email_test', { ok: !problem });
    return { ok: !problem, message, status: await this.status() };
  }

  private async record(by: AuthUser, action: string, detail: object) {
    await this.audit.record({ organizationId: await this.auth.ownerOrg(), actorId: by.id, action: `console.${action}`, entityType: 'IntegrationSetting', entityId: 'smtp', detail: { ...detail, byConsole: by.name } });
  }
}
