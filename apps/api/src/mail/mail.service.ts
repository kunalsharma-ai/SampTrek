import { Global, Injectable, Logger, Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { SmtpConfig } from '../common/config';
import { IntegrationsService } from '../integrations/integrations.service';
import { switches } from '../switches/switches';

export interface Mail {
  /** Whose email settings (Settings → Integrations) send it. */
  organizationId: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  /** About signing in, an invitation, security or a test of the settings: it goes out also while notices are switched off. */
  account?: boolean;
  attachments?: { filename: string; content: string | Buffer; contentType: string }[];
  /** White-label: sender display name (the address stays the server's MAIL_FROM) and reply-to. */
  fromName?: string | null;
  replyTo?: string | null;
}
export type MailTransport = (from: string, mail: Mail) => Promise<{ messageId?: string }>;

export class MailNotConfigured extends Error {
  constructor(message = 'Email sending is not set up yet. An admin can add the Zoho Mail settings in Settings → Integrations.') {
    super(message);
  }
}

/**
 * Sends email through SMTP (Zoho Mail by default) with the organisation's settings from
 * Settings → Integrations (or the server owner's shared default when it has none). `transport` can be swapped in tests.
 */
@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);
  private cached = new Map<string, nodemailer.Transporter>();
  transport: MailTransport | null = null;

  constructor(private readonly integrations: IntegrationsService) {}

  async status(org: string) {
    const s = await this.integrations.smtp(org);
    return s ? { configured: true, host: s.host, port: s.port, from: s.from } : { configured: !!this.transport, host: null, port: null, from: null };
  }

  private transporter(s: SmtpConfig) {
    const key = JSON.stringify([s.host, s.port, s.secure, s.requireTls, s.user, s.pass]);
    let t = this.cached.get(key);
    if (!t) {
      if (this.cached.size > 50) this.cached.clear();
      // Zoho Mail: host smtppro.zoho.in, port 465, secure: true (SSL/TLS), auth = sending mailbox + app password.
      // Every value comes from Settings → Integrations (the database); nothing is hard-coded here.
      t = nodemailer.createTransport({
        host: s.host,
        port: s.port,
        secure: s.secure, // SSL/TLS
        requireTLS: s.requireTls,
        auth: {
          user: s.user, // the sending mailbox
          pass: s.pass,
        },
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      });
      this.cached.set(key, t);
    }
    return t;
  }

  /** "Name <address>" with the organisation's sender name, keeping the configured address. */
  static from(configured: string, name?: string | null) {
    if (!name) return configured;
    const address = /<([^>]+)>/.exec(configured)?.[1] ?? configured.trim();
    return `"${name.replace(/["\\\r\n<>]/g, '').slice(0, 60)}" <${address}>`;
  }

  async send(mail: Mail) {
    if (!mail.account && !switches.notices) throw new MailNotConfigured('Notices are switched off for the whole of SampTrek.');
    const s = await this.integrations.smtp(mail.organizationId);
    if (this.transport) return this.transport(MailService.from(s?.from ?? 'reports@projexa.test', mail.fromName), mail);
    if (!s) throw new MailNotConfigured();
    const r = await this.transporter(s).sendMail({ from: MailService.from(s.from, mail.fromName), replyTo: mail.replyTo ?? s.replyTo ?? undefined, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text, attachments: mail.attachments });
    this.log.log(`Sent "${mail.subject}" to ${mail.to.length} recipient(s)`);
    return { messageId: r.messageId };
  }
}

/** What went wrong in our own words: mail servers sometimes repeat what they were sent. */
export function mailProblem(e: unknown): string {
  const { code, responseCode, message = '' } = (e ?? {}) as { code?: string; responseCode?: number; message?: string };
  if (e instanceof MailNotConfigured) return 'Email sending is not set up.';
  if (code === 'EAUTH') return 'The mail server did not accept the user name or password.';
  if (code === 'ETLS' || /ssl|tls|wrong version number|certificate/i.test(message)) return 'An encrypted connection could not be made. Check the port and the encryption.';
  if (code === 'EDNS' || /ENOTFOUND|EAI_AGAIN/.test(message)) return 'The mail server was not found. Check its name.';
  if (code === 'ETIMEDOUT' || /timeout/i.test(message)) return 'The mail server did not answer in time.';
  if (code === 'ESOCKET' || code === 'ECONNECTION' || code === 'ECONNREFUSED') return 'The mail server could not be reached.';
  if (code === 'EENVELOPE') return 'The mail server refused the sender or the recipient.';
  return responseCode ? `The mail server refused the email (code ${responseCode}).` : 'The email could not be sent.';
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
