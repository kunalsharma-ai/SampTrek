/**
 * Support tickets from client organisations to the SampTrek team, and enquiries from the public Contact us form
 * (docs/CONSOLE_ADMIN.md). Both forms stay hidden until the Console Admin is set up, and can be closed in its Settings.
 */
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConsoleSettings, EnquiryStatus, Prisma, SupportTicket, SupportTicketPriority, SupportTicketStatus } from '@prisma/client';
import { AuthUser } from '../auth/auth.types';
import { config } from '../common/config';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { esc } from '../super-admin/super-admin.service';
import { ConsoleAuthService, ConsoleUser, SETTINGS_ID } from './console-auth';

export const TICKET_CATEGORIES = ['Question', 'Problem', 'Billing', 'Access', 'Feature request', 'Other'] as const;
export const ENQUIRY_TOPICS = ['Demo', 'Pricing', 'General question', 'Partnership', 'Other'] as const;
export const ticketRef = (n: number) => `ST-${n}`;
/** Tickets that still need someone. */
export const OPEN_TICKETS: SupportTicketStatus[] = ['NEW', 'OPEN', 'IN_PROGRESS', 'WAITING_FOR_CLIENT', 'ESCALATED'];

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

@Injectable()
export class SupportService {
  private readonly log = new Logger(SupportService.name);
  constructor(private readonly prisma: PrismaService, private readonly mail: MailService, private readonly auth: ConsoleAuthService) {}

  async open(): Promise<{ tickets: boolean; enquiries: boolean }> {
    const s = await this.auth.settings();
    return { tickets: !!s?.ticketsOpen, enquiries: !!s?.enquiriesOpen };
  }

  /** Sends with the email settings of the organisation that runs the server. False when it could not be sent. */
  private async send(to: string, subject: string, text: string, link?: { url: string; label: string }, account = false): Promise<boolean> {
    try {
      await this.mail.send({
        account,
        organizationId: await this.auth.ownerOrg(), to: [to], subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
        text: `${text}${link ? `\n\n${link.label}: ${link.url}` : ''}\n`,
        html: `<p>${esc(text).replace(/\n/g, '<br>')}</p>${link ? `<p><a href="${esc(link.url)}">${esc(link.label)}</a></p>` : ''}`,
      });
      return true;
    } catch (e) {
      this.log.warn(`Support email not sent: ${(e as Error).message}`);
      return false;
    }
  }
  /** The one-time link of a console admin. It also works when copied. */
  sendAccessLink(to: { name: string; email: string }, url: string) {
    return this.send(to.email, 'Your access to the SampTrek Console Admin', `Hello ${to.name},\n\nYou have access to the SampTrek Console Admin. Choose a password to start. The link works once, for 72 hours.`, { url, label: 'Choose a password' }, true);
  }

  /** Tells the team. Never holds up the person who wrote. */
  private notify(s: ConsoleSettings | null, subject: string, text: string, path: string) {
    if (s?.notifyEmail) void this.send(s.notifyEmail, subject, text, { url: `${config.webOrigins[0] ?? ''}${path}`, label: 'Open in the Console Admin' });
  }

  // ───────────── Clients (Help & Support in the workspace) ─────────────

  /** Admins see every ticket of their organisation; everyone else sees their own. */
  private mine(u: AuthUser): Prisma.SupportTicketWhereInput {
    return { organizationId: u.organizationId, ...(u.role === 'ADMIN' ? {} : { createdById: u.id }) };
  }
  private clientView(t: SupportTicket) {
    return { id: t.id, ref: ticketRef(t.number), subject: t.subject, category: t.category, status: t.status, createdByName: t.createdByName, createdAt: t.createdAt, lastMessageAt: t.lastMessageAt };
  }

  async clientTickets(u: AuthUser) {
    const { tickets } = await this.open();
    const rows = await this.prisma.supportTicket.findMany({ where: this.mine(u), orderBy: { lastMessageAt: 'desc' }, take: 100 });
    return { open: tickets, categories: TICKET_CATEGORIES, tickets: rows.map((t) => this.clientView(t)) };
  }

  private async clientTicketRow(u: AuthUser, id: string) {
    const t = await this.prisma.supportTicket.findFirst({ where: { id, ...this.mine(u) } });
    if (!t) throw new NotFoundException('Ticket not found');
    return t;
  }
  async clientTicket(u: AuthUser, id: string) {
    const t = await this.clientTicketRow(u, id);
    const messages = await this.prisma.supportMessage.findMany({ where: { ticketId: id, internal: false }, orderBy: { createdAt: 'asc' }, select: { id: true, fromTeam: true, authorName: true, body: true, createdAt: true } });
    return { ...this.clientView(t), messages };
  }

  async createTicket(u: AuthUser, b: { category: string; subject: string; message: string }) {
    const s = await this.auth.settings();
    if (!s?.ticketsOpen) throw new BadRequestException('Support tickets are not open right now');
    const org = await this.prisma.organization.findUniqueOrThrow({ where: { id: u.organizationId }, select: { name: true } });
    const { ticketSeq } = await this.prisma.consoleSettings.update({ where: { id: SETTINGS_ID }, data: { ticketSeq: { increment: 1 } } });
    const t = await this.prisma.supportTicket.create({
      data: {
        number: ticketSeq, organizationId: u.organizationId, createdById: u.id, createdByName: u.name, createdByEmail: u.email, category: b.category, subject: b.subject,
        messages: { create: { fromTeam: false, authorName: u.name, body: b.message } },
      },
    });
    this.notify(s, `${ticketRef(t.number)} from ${org.name}: ${t.subject}`, `${u.name} (${org.name}) wrote:\n\n${b.message}`, `/console/tickets/${t.id}`);
    return this.clientTicket(u, t.id);
  }

  async clientReply(u: AuthUser, id: string, body: string) {
    const t = await this.clientTicketRow(u, id);
    if (t.status === 'CLOSED') throw new BadRequestException('This ticket is closed. Send a new one.');
    // An answer brings a waiting or resolved ticket back to the team.
    const reopen = t.status === 'WAITING_FOR_CLIENT' || t.status === 'RESOLVED';
    await this.prisma.$transaction([
      this.prisma.supportMessage.create({ data: { ticketId: id, fromTeam: false, authorName: u.name, body } }),
      this.prisma.supportTicket.update({ where: { id }, data: { lastMessageAt: new Date(), ...(reopen ? { status: 'OPEN', resolvedAt: null } : {}) } }),
    ]);
    this.notify(await this.auth.settings(), `New answer on ${ticketRef(t.number)}: ${t.subject}`, `${u.name} wrote:\n\n${body}`, `/console/tickets/${id}`);
    return this.clientTicket(u, id);
  }

  // ───────────── The team (Console Admin) ─────────────

  private async names(orgIds: string[], adminIds: (string | null)[]) {
    const [orgs, admins] = await Promise.all([
      this.prisma.organization.findMany({ where: { id: { in: [...new Set(orgIds)] } }, select: { id: true, name: true } }),
      this.prisma.consoleAdmin.findMany({ where: { id: { in: [...new Set(adminIds.filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
    ]);
    const org = new Map(orgs.map((o) => [o.id, o.name]));
    const admin = new Map(admins.map((a) => [a.id, a.name]));
    return { org: (id: string) => org.get(id) ?? 'Removed organisation', admin: (id: string | null) => (id ? admin.get(id) ?? 'Removed admin' : null) };
  }

  /** People a ticket or enquiry can be given to. */
  async assignees(permission: 'tickets.manage' | 'enquiries.manage') {
    return this.prisma.consoleAdmin.findMany({ where: { active: true, OR: [{ role: 'OWNER' }, { permissions: { has: permission } }] }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
  }
  private async assertAssignee(id: string | null | undefined, permission: 'tickets.manage' | 'enquiries.manage') {
    if (id && !(await this.assignees(permission)).some((a) => a.id === id)) throw new BadRequestException('That person cannot be given this');
  }

  async tickets(q: { id?: string; q?: string; status?: SupportTicketStatus | 'open'; organizationId?: string; skip: number; take: number }) {
    const n = /^(?:st-)?(\d{1,9})$/i.exec(q.q ?? '')?.[1];
    const orgs = q.q ? await this.prisma.organization.findMany({ where: { name: contains(q.q) }, select: { id: true }, take: 500 }) : [];
    const where: Prisma.SupportTicketWhereInput = {
      ...(q.id ? { id: q.id } : {}),
      ...(q.status === 'open' ? { status: { in: OPEN_TICKETS } } : q.status ? { status: q.status } : {}),
      ...(q.organizationId ? { organizationId: q.organizationId } : {}),
      ...(q.q ? { OR: [{ subject: contains(q.q) }, { createdByName: contains(q.q) }, { createdByEmail: contains(q.q) }, { organizationId: { in: orgs.map((o) => o.id) } }, ...(n ? [{ number: Number(n) }] : [])] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.supportTicket.count({ where }),
      this.prisma.supportTicket.findMany({ where, orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.take }),
    ]);
    const name = await this.names(rows.map((t) => t.organizationId), rows.map((t) => t.assigneeId));
    return { total, items: rows.map((t) => ({ ...this.clientView(t), number: t.number, priority: t.priority, organization: { id: t.organizationId, name: name.org(t.organizationId) }, assignee: name.admin(t.assigneeId), resolvedAt: t.resolvedAt })) };
  }

  async ticket(id: string) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: 'asc' } } } });
    if (!t) throw new NotFoundException('Ticket not found');
    const name = await this.names([t.organizationId], [t.assigneeId]);
    return { ...this.clientView(t), createdByEmail: t.createdByEmail, priority: t.priority, assigneeId: t.assigneeId, resolvedAt: t.resolvedAt, organization: { id: t.organizationId, name: name.org(t.organizationId) }, messages: t.messages, assignees: await this.assignees('tickets.manage') };
  }

  async updateTicket(u: ConsoleUser, id: string, b: { status?: SupportTicketStatus; priority?: SupportTicketPriority; assigneeId?: string | null }) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ticket not found');
    await this.assertAssignee(b.assigneeId, 'tickets.manage');
    const done = (s: SupportTicketStatus) => s === 'RESOLVED' || s === 'CLOSED';
    await this.prisma.supportTicket.update({ where: { id }, data: { ...b, ...(b.status ? { resolvedAt: done(b.status) ? t.resolvedAt ?? new Date() : null } : {}) } });
    await this.auth.record(u, 'ticket_update', 'SupportTicket', id, { ticket: ticketRef(t.number), ...b, previous: { status: t.status, priority: t.priority, assigneeId: t.assigneeId } });
    return this.ticket(id);
  }

  async answer(u: ConsoleUser, id: string, b: { body: string; internal: boolean }) {
    const t = await this.prisma.supportTicket.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Ticket not found');
    if (!b.internal && t.status === 'CLOSED') throw new BadRequestException('This ticket is closed. Open it again to answer.');
    await this.prisma.$transaction([
      this.prisma.supportMessage.create({ data: { ticketId: id, fromTeam: true, authorName: u.name, body: b.body, internal: b.internal } }),
      ...(b.internal ? [] : [this.prisma.supportTicket.update({ where: { id }, data: { lastMessageAt: new Date(), ...(['NEW', 'OPEN', 'IN_PROGRESS'].includes(t.status) ? { status: 'WAITING_FOR_CLIENT' as const } : {}) } })]),
    ]);
    await this.auth.record(u, b.internal ? 'ticket_note' : 'ticket_answer', 'SupportTicket', id, { ticket: ticketRef(t.number) });
    const emailed = b.internal ? null : await this.send(t.createdByEmail, `Re: ${ticketRef(t.number)} ${t.subject}`, `Hello ${t.createdByName},\n\n${b.body}\n\n${u.name}, SampTrek Support`, { url: `${config.webOrigins[0] ?? ''}/help#tickets`, label: 'Answer in Help & Support' });
    return { ...(await this.ticket(id)), emailed };
  }

  // ───────────── Website enquiries ─────────────

  async createEnquiry(b: { name: string; company: string; email: string; phone?: string; country?: string; topic: string; message: string; referrer?: string }) {
    const s = await this.auth.settings();
    if (!s?.enquiriesOpen) throw new NotFoundException('The contact form is closed');
    await this.prisma.websiteEnquiry.create({ data: b });
    this.notify(s, `Website enquiry from ${b.company}`, `${b.name} (${b.company}, ${b.email}) asked about ${b.topic}:\n\n${b.message}`, '/console/enquiries');
    return { ok: true };
  }

  async enquiries(q: { id?: string; q?: string; status?: EnquiryStatus; skip: number; take: number }) {
    const where: Prisma.WebsiteEnquiryWhereInput = {
      ...(q.id ? { id: q.id } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ name: contains(q.q) }, { company: contains(q.q) }, { email: contains(q.q) }, { message: contains(q.q) }] } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.websiteEnquiry.count({ where }),
      this.prisma.websiteEnquiry.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: q.skip, take: q.take }),
    ]);
    const name = await this.names([], rows.map((e) => e.assigneeId));
    return { total, items: rows.map((e) => ({ ...e, assignee: name.admin(e.assigneeId) })) };
  }

  async updateEnquiry(u: ConsoleUser, id: string, b: { status?: EnquiryStatus; assigneeId?: string | null; notes?: string | null }) {
    const e = await this.prisma.websiteEnquiry.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Enquiry not found');
    await this.assertAssignee(b.assigneeId, 'enquiries.manage');
    await this.prisma.websiteEnquiry.update({ where: { id }, data: b });
    await this.auth.record(u, 'enquiry_update', 'WebsiteEnquiry', id, { company: e.company, ...(b.status ? { status: b.status, previous: { status: e.status } } : {}), ...(b.assigneeId !== undefined ? { assigneeId: b.assigneeId } : {}), ...(b.notes !== undefined ? { notes: 'changed' } : {}) });
    return { ok: true };
  }
}
