'use client';
import { createContext, useContext } from 'react';

export type ConsoleRole = 'OWNER' | 'ADMIN' | 'SUPPORT' | 'VIEWER';
export interface ConsoleMe {
  id: string; name: string; email: string; role: ConsoleRole; owner: boolean;
  /** Signed in with their SampTrek account. */
  superAdmin: boolean;
  permissions: string[];
  twoStep: { on: boolean; required: boolean };
}
export interface ConsoleState { me: ConsoleMe; can: (need: string) => boolean; reload: () => void }

/** The signed-in console admin; null outside the Console Admin, where the same pages belong to a Super Admin. */
export const ConsoleContext = createContext<ConsoleState | null>(null);
export const useConsole = () => useContext(ConsoleContext);

export const CONSOLE_ROLE: Record<ConsoleRole, [label: string, about: string]> = {
  OWNER: ['Owner', 'Everything, including admins, sign-in rules and backups.'],
  ADMIN: ['Administrator', 'Everything except admins, sign-in rules and backups, unless you untick something.'],
  SUPPORT: ['Support', 'Answers tickets and enquiries, and looks up clients and people.'],
  VIEWER: ['Viewer', 'Sees the console and changes nothing.'],
};

export type TicketStatus = 'NEW' | 'OPEN' | 'IN_PROGRESS' | 'WAITING_FOR_CLIENT' | 'ESCALATED' | 'RESOLVED' | 'CLOSED';
export const TICKET_STATUS: Record<TicketStatus, [string, string]> = {
  NEW: ['New', 'bg-brand/15 text-brand'], OPEN: ['Open', 'bg-info/15 text-info'], IN_PROGRESS: ['In progress', 'bg-info/15 text-info'], WAITING_FOR_CLIENT: ['Waiting for client', 'bg-warn/15 text-warn'],
  ESCALATED: ['Escalated', 'bg-bad/15 text-bad'], RESOLVED: ['Resolved', 'bg-ok/15 text-ok'], CLOSED: ['Closed', 'bg-sunken text-muted'],
};
export type Priority = 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
export const PRIORITY: Record<Priority, [string, string]> = { LOW: ['Low', 'text-muted'], NORMAL: ['Normal', 'text-ink'], HIGH: ['High', 'text-warn'], URGENT: ['Urgent', 'text-bad'] };
export type EnquiryStatus = 'NEW' | 'CONTACTED' | 'CONVERTED' | 'CLOSED';
export const ENQUIRY_STATUS: Record<EnquiryStatus, [string, string]> = {
  NEW: ['New', 'bg-brand/15 text-brand'], CONTACTED: ['Contacted', 'bg-info/15 text-info'], CONVERTED: ['Became a client', 'bg-ok/15 text-ok'], CLOSED: ['Closed', 'bg-sunken text-muted'],
};
