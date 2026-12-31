import { Award, BadgeCheck, Briefcase, Building2, FileText, FolderKanban, Languages, Layers, Link2, Network, ShieldCheck, Tag, Target, Truck, Users, type LucideIcon } from 'lucide-react';
import type { CustomField } from '@/components/form/option-select';
import { COUNTRIES } from './countries';
import { CATEGORIES, SECURITY_LABELS } from './types';

/**
 * Master data (docs/MASTER_DATA.md): every list of predefined values, in one place. Adding,
 * renaming or hiding a value here changes every dropdown that uses the list. Standard values are
 * built in and can be hidden (and brought back); added values can be renamed or removed.
 */
export interface MasterList {
  field: CustomField;
  title: string;
  /** One word for what a value is ("category", "department"). */
  noun: string;
  group: 'Projects' | 'Clients & vendors' | 'Team' | 'Documents';
  icon: LucideIcon;
  /** Where the list appears, shown under its title. */
  where: string;
  standard: string[];
  /** Saved records change too when a value is renamed with "everywhere". */
  renameRecords: boolean;
}

/** Language codes of the countries list (each country's default). */
export const LANGUAGES: string[] = [...new Set(COUNTRIES.map((c) => c.lang).filter(Boolean))].sort();
export const LINK_VARIABLES = ['vid', 'uid', 'rid', 'pid', 'id'];
export const CLIENT_CATEGORIES = ['End client', 'Market research agency', 'Consultancy', 'Media agency', 'Panel company'];
export const VENDOR_CATEGORIES = ['Consumer panel', 'B2B panel', 'Healthcare panel', 'Field agency', 'Recruiter', 'Online sample exchange'];
export const DEPARTMENTS = ['Operations', 'Project management', 'Sales', 'Finance', 'Data processing', 'Quality', 'Survey programming'];
export const DESIGNATIONS = ['Project executive', 'Project manager', 'Senior project manager', 'Account manager', 'Sales manager', 'Team lead', 'Director'];
/** Quota groups people pick for quota cells (Quotas & monitor). */
export const QUOTA_GROUPS = ['Gender', 'Age', 'Region', 'Household income', 'Education', 'Employment', 'Device', 'Ethnicity', 'Household size', 'Children in household'];
export const DOCUMENT_CATEGORIES = ['Questionnaire', 'Screener', 'Quota sheet', 'Contract', 'NDA', 'Compliance', 'Report', 'Invoice'];

export const MASTER_LISTS: MasterList[] = [
  { field: 'category', title: 'Project categories', noun: 'category', group: 'Projects', icon: FolderKanban, where: 'Create project and project details → Category', standard: CATEGORIES, renameRecords: true },
  { field: 'targetGroup', title: 'Target groups', noun: 'target group', group: 'Projects', icon: Users, where: 'Markets → Target group', standard: [], renameRecords: true },
  { field: 'language', title: 'Languages', noun: 'language', group: 'Projects', icon: Languages, where: 'Markets → Language (codes such as en, de, pt-BR)', standard: LANGUAGES, renameRecords: false },
  { field: 'clientCategory', title: 'Client categories', noun: 'category', group: 'Clients & vendors', icon: Building2, where: 'Clients → Category', standard: CLIENT_CATEGORIES, renameRecords: true },
  { field: 'vendorCategory', title: 'Vendor categories', noun: 'category', group: 'Clients & vendors', icon: Truck, where: 'Vendors → Category', standard: VENDOR_CATEGORIES, renameRecords: true },
  { field: 'uidParam', title: 'Link variables', noun: 'variable', group: 'Clients & vendors', icon: Link2, where: 'Vendors → Link variable (the respondent ID name in entry links)', standard: LINK_VARIABLES, renameRecords: false },
  { field: 'department', title: 'Departments', noun: 'department', group: 'Team', icon: Network, where: 'Team → Department', standard: DEPARTMENTS, renameRecords: true },
  { field: 'designation', title: 'Designations', noun: 'designation', group: 'Team', icon: Briefcase, where: 'Team → Designation', standard: DESIGNATIONS, renameRecords: true },
  { field: 'quotaGroup', title: 'Quota groups', noun: 'quota group', group: 'Projects', icon: Target, where: 'Quotas & monitor → Group', standard: QUOTA_GROUPS, renameRecords: true },
  { field: 'documentCategory', title: 'Document categories', noun: 'category', group: 'Documents', icon: FileText, where: 'Files → Category, on projects, clients and vendors', standard: DOCUMENT_CATEGORIES, renameRecords: true },
];

export const masterList = (field: CustomField) => MASTER_LISTS.find((l) => l.field === field)!;

/**
 * Lists the workflow depends on: shown for reference, not editable, because live links, redirects,
 * billing and permissions run on them.
 */
export const FIXED_LISTS: { title: string; icon: LucideIcon; values: string[]; why: string }[] = [
  { title: 'Project statuses', icon: Layers, values: ['Draft', 'Test', 'Live', 'Hold', 'Closed', 'Invoiced'], why: 'Entry links, the paused and closed pages, and invoicing follow these.' },
  { title: 'Client and vendor statuses', icon: BadgeCheck, values: ['Active', 'Inactive'], why: 'Only active clients and vendors can be picked for projects.' },
  { title: 'Project types', icon: Tag, values: ['Ad-hoc', 'Tracker', 'Longitudinal', 'Qualitative'], why: 'Reports and templates group projects by type.' },
  { title: 'Team roles', icon: Users, values: ['Admin', 'Project manager', 'Sales', 'Viewer'], why: 'Each role decides what a person can see and change.' },
  { title: 'Security checks', icon: ShieldCheck, values: Object.values(SECURITY_LABELS), why: 'Each check is code that runs on the gate page. Turn them on per project (Gate & security, with Apply all) or per vendor.' },
  { title: 'Quality checks', icon: Award, values: ['Speeder check', 'Duplicate entries', 'Quality fails from the client', 'Fraud risk score'], why: 'Worked out from each respondent’s record (Gate & security, Data processing).' },
];

export const CUSTOM_FIELD_TYPES = [
  { id: 'text', label: 'Text' },
  { id: 'number', label: 'Number' },
  { id: 'date', label: 'Date' },
  { id: 'select', label: 'Dropdown' },
  { id: 'multiselect', label: 'Multi-select' },
  { id: 'checkbox', label: 'Checkbox' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone number' },
  { id: 'url', label: 'Website / URL' },
  { id: 'file', label: 'File attachment' },
] as const;
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number]['id'];
export type CustomFieldModule = 'client' | 'vendor' | 'project';
export const CUSTOM_FIELD_MODULES: { id: CustomFieldModule; title: string; icon: LucideIcon }[] = [
  { id: 'client', title: 'Client fields', icon: Building2 },
  { id: 'vendor', title: 'Vendor fields', icon: Truck },
  { id: 'project', title: 'Project fields', icon: FolderKanban },
];
export interface CustomFieldDef { id: string; module: CustomFieldModule; key: string; label: string; type: CustomFieldType; options: string[]; required: boolean; active: boolean; position: number; help: string | null }
export type CustomValues = Record<string, unknown>;
