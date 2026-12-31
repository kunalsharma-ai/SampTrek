import { autopilotSchema } from '../monitor/monitor.rules';
import { speederCheckSchema } from './field-metrics';
import { z } from 'zod';
import { redirectConfigSchema, REDIRECT_MODES } from '../redirects/redirect.types';
import { CAPTCHA_STYLES } from '../survey/captcha';
import { questionListSchema } from '../survey/questions';
import { fraudRulesSchema } from '../survey/fraud';

export const SECURITY_KEYS = [
  'gateSurvey',
  'prescreening',
  'urlProtection',
  'geolocation',
  'browserFingerprinting',
  'captcha',
  'duplicateDetection',
  'browserLanguage',
  'timezoneTracking',
  'torDetection',
  'cookieValidation',
  // Stronger fraud checks (docs/FRAUD_CHECKS.md).
  'proxyDetection',
  'automationDetection',
  'crossProjectDuplicates',
  // One open (unfinished) live session per IP per project: blocks extra tabs. On unless switched off
  // (feedback 2026-11-18: with every check off, a tester could not get back in after one run).
  'oneOpenPerIp',
  // One entry per browser and device (feedback 2026-11-23): the same browser, or another browser on
  // the same device and network, cannot enter the project a second time with any respondent ID.
  'oneEntryPerBrowser',
] as const;

/** Switches that are on when a project never set them (older projects have no value stored). */
export const SECURITY_DEFAULT_ON: readonly string[] = ['oneOpenPerIp'];

export const securitySchema = z
  .object(Object.fromEntries(SECURITY_KEYS.map((k) => [k, z.boolean().default(SECURITY_DEFAULT_ON.includes(k))])) as Record<(typeof SECURITY_KEYS)[number], z.ZodDefault<z.ZodBoolean>>)
  .strict();

/**
 * Devices allowed at entry, and the operating systems allowed on each: Windows / Mac / Linux / other
 * on desktops, Android / iOS / other on phones (android, ios, mobileOther) and on tablets.
 * mobileOther may be missing on older projects: other phones are then allowed only with both Android and iOS.
 */
const on = () => z.boolean().default(true);
export const devicesSchema = z
  .object({
    desktop: on(), mobile: on(), tablet: on(),
    android: on(), ios: on(), mobileOther: z.boolean().optional(),
    windows: on(), mac: on(), linux: on(), desktopOther: on(),
    tabletAndroid: on(), tabletIos: on(), tabletOther: on(),
  })
  .strict()
  .refine((d) => d.desktop || d.mobile || d.tablet, 'Allow at least one device')
  .refine((d) => !d.mobile || d.android || d.ios || d.mobileOther, 'Choose at least one phone system (Android, iOS or other)')
  .refine((d) => !d.desktop || d.windows || d.mac || d.linux || d.desktopOther, 'Choose at least one desktop system (Windows, Mac, Linux or other)')
  .refine((d) => !d.tablet || d.tabletAndroid || d.tabletIos || d.tabletOther, 'Choose at least one tablet system (Android, iOS or other)');

/**
 * The client survey link must say where our UID goes ({uid}, or the older {session_token}), so every
 * respondent can be tracked: a link pasted with the client's own placeholder (e.g. XXXX) is refused.
 * The UID is shared by SampTrek and the client; the VID (vendor respondent ID) stays between SampTrek and the vendor.
 */
export const UID_MACRO_RE = /\{(uid|session_token)\}/i;
export const MISSING_UID_MESSAGE = 'Put {uid} in the survey link where the client survey expects the respondent ID (e.g. replace XXXX with {uid}). Links without it cannot be saved.';
const surveyUrl = z
  .string()
  .url()
  .refine((u) => /^https?:\/\//.test(u), 'Survey links must be http(s)')
  .refine((u) => UID_MACRO_RE.test(u), MISSING_UID_MESSAGE)
  .optional();

/** Settings that can be set once for the master project and overridden per country. */
export const countrySettingsSchema = z.object({
  language: z.string().min(2).max(10).optional(),
  targetGroup: z.string().max(200).optional(),
  loiMinutes: z.number().int().min(1).max(240).optional(),
  irPercent: z.number().int().min(1).max(100).optional(),
  cpi: z.number().min(0).max(100000).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  targetCompletes: z.number().int().min(1).max(1_000_000).optional(),
  liveSurveyUrl: surveyUrl,
  testSurveyUrl: surveyUrl,
  sessionTtlMinutes: z.number().int().min(10).max(7 * 24 * 60).optional(),
});
export type CountrySettings = z.infer<typeof countrySettingsSchema>;

export const countryInputSchema = countrySettingsSchema.extend({
  countryCode: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2 code'),
});

/** Adding a market to an existing project: missing settings come from `copyFromCountryId` (or the first market). */
export const addCountrySchema = countryInputSchema.extend({
  copyFromCountryId: z.string().min(1).optional(),
  /** Gives the new market the same vendors (new entry links) as the market it copies from. */
  copyVendors: z.boolean().default(false),
});

export const uidParam = z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/, 'Use letters, numbers, dot, dash or underscore');

/** A vendor added to every market when the project is created. Payout defaults to nothing: it must be given. */
export const createVendorSchema = z.object({
  vendorId: z.string().min(1),
  /** Left out: the vendor's payout share of each market's client CPI (Vendors page). */
  cpi: z.number().min(0).max(100000).optional(),
  /** Left out: the vendor's own link variable, else "vid". */
  uidParam: uidParam.optional(),
  /** Lets the payout be higher than the client CPI (a loss-making market, on purpose). */
  allowAboveCpi: z.boolean().default(false),
});

export const createProjectSchema = z.object({
  name: z.string().min(1).max(300),
  workOrderNo: z.string().trim().max(50).optional(),
  generateWorkOrder: z.boolean().default(false),
  bidReference: z.string().max(100).optional(),
  /** Set when the project is created from a won bid; links them, at most once. */
  wonBidId: z.string().min(1).max(64).optional(),
  /** Copies the template's questions, page design, autopilot, redirects, quotas and vendors. */
  templateId: z.string().min(1).max(64).optional(),
  /** The saved draft this form came from; it is deleted once the project exists. */
  draftId: z.string().min(1).max(64).optional(),
  type: z.enum(['AD_HOC', 'TRACKER', 'LONGITUDINAL', 'QUALITATIVE']).default('AD_HOC'),
  category: z.string().min(1).max(100),
  /** Values of the organisation's custom project fields (docs/MASTER_DATA.md#custom-fields). */
  customFields: z.record(z.string().max(60), z.unknown()).optional(),
  clientId: z.string().min(1),
  clientContactId: z.string().optional(),
  salesPersonId: z.string().optional(),
  projectManagerId: z.string().optional(),
  description: z.string().max(20000).optional(),
  devices: devicesSchema.default({ desktop: true, mobile: true, tablet: true, android: true, ios: true, windows: true, mac: true, linux: true, desktopOther: true, tabletAndroid: true, tabletIos: true, tabletOther: true }),
  security: securitySchema.default({} as never),
  redirectMode: z.enum(REDIRECT_MODES).default('HYBRID'),
  redirectConfig: redirectConfigSchema.optional(),
  defaults: countrySettingsSchema.default({}),
  countries: z.array(countryInputSchema).min(1, 'Add at least one country').max(100),
  /** One CPI currency for the whole project; it replaces any per-market currency. */
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  gateQuestions: questionListSchema.optional(),
  speederCheck: speederCheckSchema.optional(),
  fraudRules: fraudRulesSchema.optional(),
  vendors: z.array(createVendorSchema).max(50).default([]),
  /** Adds the vendors marked "auto assign" (Vendors page) to every market. The web form lists them itself and sends false. */
  autoAssignVendors: z.boolean().default(true),
  fieldStartAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
  fieldEndAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').optional(),
}).refine((b) => !b.fieldStartAt || !b.fieldEndAt || b.fieldStartAt <= b.fieldEndAt, { message: 'The field end date must be on or after the start date', path: ['fieldEndAt'] });
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().min(1).max(300).optional(),
  /** Editable later; must not be used by another project. */
  workOrderNo: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), z.string().trim().max(50).nullable().optional()),
  /** What vendors see instead of the name (empty = "Survey <work order> · <code>"). */
  vendorTitle: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), z.string().trim().max(200).nullable().optional()),
  category: z.string().min(1).max(100).optional(),
  customFields: z.record(z.string().max(60), z.unknown()).optional(),
  /** The bid number in SampBidx; only admins may correct it. */
  bidReference: z.preprocess((v) => (typeof v === 'string' && !v.trim() ? null : v), z.string().trim().max(100).nullable().optional()),
  /** Fixes a project created under the wrong client. The contact is cleared unless one of the new client's is given. */
  clientId: z.string().min(1).optional(),
  description: z.string().max(20000).nullable().optional(),
  /** Quota and terminate notes from the client, pasted as text; Excel rows keep their tabs (feedback 2026-11-23). */
  quotaNotes: z.string().max(50000).nullable().optional(),
  clientContactId: z.string().nullable().optional(),
  salesPersonId: z.string().nullable().optional(),
  projectManagerId: z.string().optional(),
  devices: devicesSchema.optional(),
  security: securitySchema.optional(),
  gateQuestions: questionListSchema.nullable().optional(),
  captchaStyle: z.enum(CAPTCHA_STYLES).optional(),
  prescreen: questionListSchema.nullable().optional(),
  status: z.enum(['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED', 'INVOICED']).optional(),
  /** Planned field dates (UTC days). The end date is inclusive: fieldwork runs until 23:59 UTC. */
  fieldStartAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
  fieldEndAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').nullable().optional(),
  autopilot: autopilotSchema.optional(),
  /** Completes faster than this share of the planned LOI become speeders (docs/FIELD_METRICS.md). */
  speederCheck: speederCheckSchema.optional(),
  /** Cross-project rules and the risk threshold (docs/FRAUD_CHECKS.md). */
  fraudRules: fraudRulesSchema.optional(),
}).refine((b) => !b.fieldStartAt || !b.fieldEndAt || b.fieldStartAt <= b.fieldEndAt, { message: 'The field end date must be on or after the start date', path: ['fieldEndAt'] });

export const updateCountrySchema = countrySettingsSchema.extend({
  status: z.enum(['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED']).optional(),
});

export const cloneCountrySchema = z.object({
  fromCountryId: z.string().min(1),
  countryCode: z.string().regex(/^[A-Z]{2}$/),
  language: z.string().min(2).max(10).optional(),
  targetGroup: z.string().max(200).optional(),
  includeVendors: z.boolean().default(true),
});

/** Changes many markets at once ("apply to all" / bulk edit). Each market is checked on its own. */
export const bulkCountriesSchema = z.object({
  countryIds: z.array(z.string().min(1)).min(1).max(200),
  set: countrySettingsSchema.omit({ language: true, currency: true }).extend({ status: z.enum(['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED']).optional() }),
});

/**
 * Moves many projects between Live and Hold at once: LIVE sets Hold projects live again, HOLD puts
 * Live projects on hold. Draft, Test, Closed and Invoiced projects are never changed from the list.
 */
export const bulkStatusSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200),
  status: z.enum(['LIVE', 'HOLD']),
});

export const cloneProjectSchema = z.object({
  name: z.string().trim().min(1).max(300).optional(),
  includeVendors: z.boolean().default(true),
  includeSurveyLinks: z.boolean().default(true),
  includeQuotas: z.boolean().default(true),
});

export const allocationSchema = z.object({
  vendorId: z.string().min(1),
  /** Left out: the vendor's payout share of the client CPI (Vendors page). */
  cpi: z.number().min(0).max(100000).optional(),
  targetCompletes: z.number().int().min(1),
  /** The web app sends "vid" (the team's convention); left out, the vendor's own link variable, else "uid". */
  uidParam: uidParam.optional(),
  callbackUrlTemplate: z.string().url().optional(),
  allowAboveCpi: z.boolean().default(false),
});

export const updateAllocationSchema = z.object({
  cpi: z.number().min(0).max(100000).optional(),
  targetCompletes: z.number().int().min(1).optional(),
  status: z.enum(['ACTIVE', 'PAUSED', 'CLOSED']).optional(),
  uidParam: uidParam.optional(),
  callbackUrlTemplate: z.string().url().nullable().optional(),
  allowAboveCpi: z.boolean().optional(),
});


export const listQuerySchema = z.object({
  status: z.enum(['DRAFT', 'TEST', 'LIVE', 'HOLD', 'CLOSED', 'INVOICED']).optional(),
  category: z.string().optional(),
  clientId: z.string().optional(),
  q: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  /** Column to sort by (the data grid's sortable columns); newest first by default. */
  sort: z.enum(['created', 'name', 'code', 'status', 'client', 'manager', 'fieldEnd']).default('created'),
  dir: z.enum(['asc', 'desc']).optional(),
});

export const restoreSchema = z.object({ reason: z.string().trim().max(500).optional() });
