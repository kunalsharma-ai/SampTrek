/**
 * Rules the catalogue import applies on top of a panel's own export (docs/MARKETPLACE_CATALOGUE.md).
 * None of them renames, merges or drops a source attribute: they only add SampTrek's presentation group
 * and the flags that keep personal data out of targeting.
 */

export const PANELS = ['t2o', 'mfr', 'mho'] as const;
export type Panel = (typeof PANELS)[number];
export const PANEL_NAMES: Record<Panel, string> = { t2o: 'Turn2Opinion', mfr: 'MyFrequentRewards', mho: 'MyHealthOpinions' };

/** The workbook's title ("Turn2Opinion: attributes and options") names the panel. */
export function panelFromTitle(title: string): Panel | null {
  const t = title.toLowerCase().replace(/\s+/g, '');
  if (t.startsWith('turn2opinion')) return 't2o';
  if (t.startsWith('myfrequentrewards')) return 'mfr';
  if (t.startsWith('myhealthopinions')) return 'mho';
  return null;
}

export const AUDIENCES = ['adult', 'teen', 'hcp', 'patient', 'caregiver', 'teen_patient'] as const;
export type Audience = (typeof AUDIENCES)[number];
export const AUDIENCE_NAMES: Record<Audience, string> = {
  adult: 'Adults', teen: 'Teens', hcp: 'Healthcare professionals', patient: 'Patients', caregiver: 'Caregivers', teen_patient: 'Teen patients',
};

/** Attribute sheets by name, as the panel exports write them. "(partial)" marks an incomplete audience. */
export function audienceFromSheet(name: string): { audience: Audience; partial: boolean } | null {
  const partial = /\(partial\)/i.test(name);
  const n = name.replace(/\(partial\)/i, '').trim().toLowerCase();
  const map: Record<string, Audience> = {
    'adult attributes': 'adult', 'teen attributes': 'teen', 'healthcare professionals': 'hcp',
    patients: 'patient', caregivers: 'caregiver', 'teen patients': 'teen_patient',
  };
  return map[n] ? { audience: map[n]!, partial } : null;
}

/**
 * The brief's six Marketplace segments and the catalogue audiences that feed each one. The keys are the same
 * words Supply360 and MADP use, so a launch can be passed on without translation. Teen patients count as
 * patients with minor protections on.
 */
export const SEGMENTS = [
  { key: 'consumer', name: 'B2C – Consumers', audiences: ['adult'] },
  { key: 'business_professional', name: 'B2B – Business Professionals', audiences: ['adult'] },
  { key: 'healthcare_professional', name: 'Healthcare Professionals', audiences: ['hcp'] },
  { key: 'patient', name: 'Healthcare Patients', audiences: ['patient', 'teen_patient'] },
  { key: 'teen', name: 'Teenagers', audiences: ['teen', 'teen_patient'] },
  { key: 'caregiver', name: 'Caregivers', audiences: ['caregiver'] },
] as const satisfies readonly { key: string; name: string; audiences: readonly Audience[] }[];

/** Panel keys that are personal data (the same list the panels' own profile store treats as identifiers). */
const DIRECT_IDENTIFIER_KEYS = new Set(['firstname', 'lastname', 'fullname', 'mail', 'alternate-email', 'workemail', 'phone', 'alternate-phone', 'dob', 'zipcode']);
const IDENTIFIER_TYPES = new Set(['e-mail', 'phone number', 'file upload']);
const IDENTIFIER_WORDS = /\b(first name|last name|middle name|full name|surname|e-?mail|phone|mobile number|whatsapp|street|address line|postal code|zip ?code|pin ?code|date of birth|linkedin|facebook|instagram|twitter|website|url|upi|paypal|bank account|account number|passport|aadhaar|social security)\b/i;

/** Never offered as a filter: contact details and identity fields. */
export function isDirectIdentifier(key: string, label: string, answerType: string): boolean {
  // A choice question that mentions a phone or a website ("Which brand is your phone?") asks for no identifier.
  const typed = !/choice|dropdown/.test(answerType.toLowerCase());
  return DIRECT_IDENTIFIER_KEYS.has(key.toLowerCase()) || IDENTIFIER_TYPES.has(answerType.toLowerCase()) || (typed && IDENTIFIER_WORDS.test(label)) || /(^|-)(zip|zipcode|pincode|email|phone)$/.test(key.toLowerCase());
}

/** MyHealthOpinions keys that are not health data. */
const MHO_STANDARD = new Set(['fullname', 'mail', 'gender', 'dob', 'country', 'state', 'city', 'zipcode', 'website', 'education', 'education-diploma', 'education-associate-degree', 'education-ug', 'education-pg', 'education-doctorate']);

const MHO_DEMOGRAPHIC = /^(age|gender|country|state|city|zipcode|education.*|marital.*|income.*|household-income|.*-emp-status|employment.*|occupation)$/;
const MHO_DEMOGRAPHIC_LABEL = /^(age|gender|country|state|city|(current |your )?(employment|work) status|(highest )?(level of )?education|marital status|(annual |household |personal )?income)\b/i;

/**
 * Sensitive (special-category) data: outside MHO only ethnicity and religion; in MHO every answer is health data
 * unless it is demographic or asked of healthcare professionals only. Sensitive attributes stay in the
 * Marketplace but are restricted to people allowed to target them.
 */
export function sensitivityFor(panel: Panel, key: string, audiences: Audience[], label = ''): 'standard' | 'special_category' {
  if (panel !== 'mho') return ['ethnicity', 'religion'].includes(key) ? 'special_category' : 'standard';
  if (MHO_STANDARD.has(key)) return 'standard';
  // Plain demographics asked in MHO (age, employment, education, income, location) are not health data.
  if (MHO_DEMOGRAPHIC.test(key) || MHO_DEMOGRAPHIC_LABEL.test(label.trim())) return 'standard';
  if (audiences.length > 0 && audiences.every((a) => a === 'hcp')) return 'standard';
  return 'special_category';
}

/** SampTrek's presentation groups (brief section 4). Order = the order the Marketplace lists them in. */
export const PRESENTATION_CATEGORIES = [
  'Basic Profile', 'Demographics', 'Geography', 'Household', 'Education', 'Employment', 'Income', 'Business & Professional',
  'Industry', 'Lifestyle', 'Technology & Devices', 'Healthcare', 'Patient Profile', 'Caregiver Profile', 'Teen Profile', 'Other',
] as const;
export type PresentationCategory = (typeof PRESENTATION_CATEGORIES)[number];

const GEO_KEYS = /^(org-)?(country|state|city|region|district|county|rural|area|zipcode|pincode)$|state-of-practice|practice-state|practice-city/;

/**
 * The group a question is shown under. Decided from the key, the label and the panel's section name, in this
 * order; anything unmatched keeps "Other". It never changes the source section, which is shown beside it.
 */
export function presentationCategory(a: { key: string; label: string; section: string; audience: Audience }): PresentationCategory {
  const key = a.key.toLowerCase();
  const text = `${a.label} ${a.section}`.toLowerCase();
  if (/^(first|last|full|middle)?name$|^(alternate-|work)?(e?mail|phone)$/.test(key)) return 'Basic Profile';
  if (GEO_KEYS.test(key) || /\b(country|state|city|province|region|county|urban|rural|area do you (currently )?live)\b/.test(a.label.toLowerCase())) return 'Geography';
  if (/\b(income|salary|earnings?)\b/.test(text)) return 'Income';
  if (/^(gender|dob|age|ethnicity|religion|relationship|marital|d06|d07)$/.test(key) || /\b(gender|ethnicity|religion|relationship status|marital|describe yourself|age group)\b/.test(a.label.toLowerCase())) return 'Demographics';
  if (a.audience === 'caregiver' && !/basic profile|educational|professional/.test(a.section.toLowerCase())) return 'Caregiver Profile';
  if ((a.audience === 'patient' || a.audience === 'teen_patient') && /health|medical|condition|treatment|diagnos|medicin|symptom|disease/.test(text)) return 'Patient Profile';
  if (/health|medical|wellness|pharma|hospital|clinic|doctor|physician|nurs|specialt|practice|patient|insurance/.test(text)) return 'Healthcare';
  if (/educat|school|college|degree|diploma|universit|qualification|study|learning|graduat/.test(text)) return 'Education';
  if (/industr|sector|specialization/.test(text)) return 'Industry';
  if (/employment|employed|work status|pension|seeking a job|job ?seeker|retired|homemak/.test(a.label.toLowerCase())) return 'Employment';
  if (/organi[sz]ation|company|employees|decision|department|job|designation|role|business|professional|occupation|freelanc|experience/.test(text)) return 'Business & Professional';
  if (/household|children|home|family|parent|pet|living with|members/.test(text)) return 'Household';
  if (/device|mobile|phone|computer|laptop|tablet|internet|technolog|electronic|gaming|console|smart|app\b|software|social media|creator/.test(text)) return 'Technology & Devices';
  if (a.audience === 'teen' || a.audience === 'teen_patient') return 'Teen Profile';
  if (/lifestyle|food|drink|shopping|travel|sport|fitness|entertainment|media|music|movie|auto|car|vehicle|fashion|beauty|leisure|hobb|alcohol|tobacco|smok|financ|bank/.test(text)) return 'Lifestyle';
  if (/basic|about you|the basics|personal/.test(a.section.toLowerCase())) return 'Basic Profile';
  return 'Other';
}
