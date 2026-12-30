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
/** The workbook sheet each audience is on (the reverse of audienceFromSheet). */
export const AUDIENCE_SHEETS = { adult: 'Adult attributes', teen: 'Teen attributes', hcp: 'Healthcare professionals', patient: 'Patients', caregiver: 'Caregivers', teen_patient: 'Teen patients' } as const;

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

const MHO_DEMOGRAPHIC = /^(age|gender|country|state|city|zipcode|rural|children.*|relationship.*|education.*|marital.*|.*income|.*-emp-status|employment.*|occupation)$/;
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

// ───────────── Short names (Kunal 2026-12-29: filters show short words, not whole questions) ─────────────

/** A short, filter-friendly name for a panel question ("What is your household income?" → "Household income"). */
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/\s+([,.;:?)])/g, '$1').replace(/^[\s,:;-]+|[\s,:;.?-]+$/g, '').trim();

export function shortLabel(label: string, key = ''): string {
  let t = ` ${label} `;
  // Instructions and asides.
  t = t.replace(/\((?:[^)]*(?:select|check|tick|choose|optional|if any|if known|e\.g\.|i\.e\.|apply|all that)[^)]*)\)/gi, ' ');
  t = t.replace(/\b(please )?(select|check|tick|choose) (all|any|up to|maximum|max)[^.?]*[.?]?/gi, ' ');
  t = t.replace(/\bmaximum select any \d+\.?/gi, ' ').replace(/\bselect all that\b.*/i, ' ');
  t = t.replace(/\bin the (past|last) (\d+|twelve|six|three) (months?|years?|weeks?|days?),?/gi, ' ');
  t = t.replace(/^\s*(on average|approximately|approximate|approx\.?|roughly|overall|in general|generally|including yourself|in total|altogether),?\s*/i, ' ');
  t = t.replace(/\s*\((before|after|excluding|including|in|per|gross|net)\b[^)]*\)/gi, ' ');
  t = t.replace(/\byou[’']ve\b/gi, 'you have').replace(/\byou[’']re\b/gi, 'you are').replace(/\byou[’']d\b/gi, 'you would');
  t = tidy(t);
  const words = t.split(' ');
  if (words.length <= 5 && !/^(what|which|how|do|does|did|are|is|have|has|were|was|would|will|can|could|who|where|when|why|if|please|in which)\b/i.test(t)) return cap(tidy(t));
  const lc = t.replace(/\?/g, '').trim();
  const rules: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/^if (yes|so),?\s*(.*)$/i, (m) => shortLabel(m[2]!, key)],
    [/^would (you|your \w+) be (willing|open|interested) to (participate in|take part in) (an? |the )?(.+?)( at home| for .*| about .*| using .*| lasting .*| where .*| and .*)?$/i, (m) => `Willing to join ${m[5]}`],
    [/^would (you|your \w+) be (willing|open|interested) to (.+?)( at home| as part of .*| for .*| about .*| using .*| and provide .*| with your .*| where .*)?$/i, (m) => `Willing to ${m[3]!.replace(/\b(an?|the)\b /gi, '')}`],
    [/^would (you|your \w+) (like|want) to (.+)$/i, (m) => `Wants to ${m[3]}`],
    [/^(which|what) (statement )?best describes? (you|your)\b ?(.*)$/i, (m) => m[4] || 'Description'],
    [/^(which|what) of (the following|these)( \w+)? (best )?(describes?|applies?)( to)? (your|you)\b ?(.*)$/i, (m) => m[8] || 'Description'],
    [/^how frequently (do|does|did) (you|your \w+) (.+)$/i, (m) => `How often: ${m[3]}`],
    [/^how (large|big|old) is (your |the )?(.+)$/i, (m) => `${m[3]} size`],
    [/^please (specify|indicate|enter|provide|tell us|mention|share|select|choose)\s+(your\s+)?(.*)$/i, (m) => m[3]!],
    [/^how many (.+?)\s+(do|does|did|are|is|have|has|live|work|were|will|would|can)\b(.*)$/i, (m) => `Number of ${m[1]}${/\b(home|household)\b/i.test(m[3]!) ? ' in household' : ''}`],
    [/^how many (.+)$/i, (m) => `Number of ${m[1]}`],
    [/^how often (do|does|did|are|have) (you|your \w+) (.+)$/i, (m) => `How often: ${m[3]}`],
    [/^how (long|many years) (have|has) (you|your \w+) (been )?(.+)$/i, (m) => `Time ${m[5]}`],
    [/^how (long|many years) (ago )?(.+)$/i, (m) => `Duration: ${m[3]}`],
    [/^(at )?what age (were|was|did) (you|they|he|she) (first )?(.+)$/i, (m) => `Age when ${m[5]}`],
    [/^how (would you|do you) (describe|rate) (the |your )?(.+)$/i, (m) => cap(m[4]!)],
    [/^how (satisfied|likely|interested|comfortable|involved|important|familiar|concerned|confident) (are|is|were) (you|your \w+) (with |in |about |answering |to |that )?(.+)$/i, (m) => `${cap(m[1]!)} ${m[4] ?? ''}${m[5]}`],
    [/^how (do|does|did) (you|your \w+) (usually |typically |mostly )?(.+)$/i, (m) => `How: ${m[4]}`],
    [/^(what|which) is (your|the) (current |usual |present )?(.+)$/i, (m) => m[4]!],
    [/^(what|which) are (your|the) (current |usual |present )?(.+)$/i, (m) => m[4]!],
    [/^(what|which) (type|types|kind|kinds|sort|form|forms|category|categories)(\(s\))? of (.+?)\s+(do|does|did|are|is|have|has|were|was|would|will|can)\s+(you|your)\b.*$/i, (m) => `${m[4]} type`],
    [/^(what|which) (type|types|kind|kinds|sort)(\(s\))? of (.+)$/i, (m) => `${m[4]} type`],
    [/^which of (the following|these) (.+?)\s+(do|does|did|are|is|have|has|were|would|will|can)\s+(you|your)\b(.*)$/i, (m) => m[2]!],
    [/^which of (the following|these) (.+)$/i, (m) => m[2]!],
    [/^(what|which) (.+?)\s+(do|does|did|are|is|have|has|were|was|would|will|can)\s+(you|your \w+)\s+(currently |usually |most often |mostly |typically )?(\w+)(.*)$/i, (m) => `${m[2]} ${m[5] ?? ''}${m[6]}${trimTail(m[7]!)}`],
    [/^(who|where|when) (do|does|did|is|are) (you|your \w+) (usually |mostly |typically )?(.+)$/i, (m) => `${cap(m[1]!)}: ${m[5]}`],
    [/^(do|does|did|are|is|have|has|were|was|would|will|can|could) (you|your \w+) (currently |ever |usually |still |also )?(.+)$/i, (m) => `${m[3] ?? ''}${m[4]}`],
  ];
  let out = lc;
  for (const [re, f] of rules) { const m = lc.match(re); if (m) { out = f(m); break; } }
  out = out.replace(/\b(you|your|yours|yourself)\b/gi, '').replace(/\b(currently|usually|typically)\s*$/i, '');
  const parts = out.split(/[,;]| - | – | — /);
  out = tidy(parts[0]!.trim().split(' ').length >= 3 ? parts[0]! : out.replace(/[,;]/g, ''));
  const w = out.split(' ').filter(Boolean);
  if (!w.length) return cap(tidy(label));
  out = w.slice(0, 7).join(' ').replace(/\s+(do|does)\s+own$/i, '').replace(/(\s+(a|an|the|of|in|on|for|to|and|or|with|at|by|from|about|as|is|are|be|been|that|this|when|which|who|do|does|did|have|has))+$/i, '');
  out = cap(tidy(out));
  // One vague word left from a long question: the key usually says more ("cg-specialization" → "Cg specialization").
  if (!/\s/.test(out) && words.length > 5 && /^[a-z][a-z0-9]{2,}([-_][a-z0-9]+)+$/i.test(key) && !/\d{2,}/.test(key)) return cap(key.replace(/[-_]+/g, ' '));
  return out;
}
const trimTail = (s: string) => s.replace(/\b(the most|most often|most|regularly|currently|often)\b/gi, '').replace(/\s+/g, ' ').trimEnd().replace(/^(\S)/, ' $1');

const GENERIC = /^(treatment type|treatment|severity|condition type|condition|condition been diagnosed with|type|category|status|time diagnosed with this condition|time had this condition|age when diagnosed|duration|triggers|symptoms|how often|description|disorder type|impairment type)$/i;
/** Prefix a question that only makes sense with its topic ("Treatment type") with the topic from the key. */
export function withTopic(short: string, key: string): string {
  if (!GENERIC.test(short.replace(/[^\w ]/g, '').trim()) && !/\b(this |the |)condition(\(s\))?$|\bthis condition\b/i.test(short)) return short;
  const m = key.toLowerCase().match(/^([a-z]+(?:[-_][a-z]+)*?)[-_](treatment|severity|age|category|type|diagnosis|status|triggers|symptoms|duration|condition)\b/);
  const topic = m?.[1]?.replace(/[-_]+/g, ' ').replace(/\bcondition\b/, '').trim();
  if (!topic || /^(patient|primary|current|cg|hcp|doc)$/.test(topic) || /^(types?|kinds?|what|which|how)\b/.test(topic)) return short;
  if (short.toLowerCase().includes(topic)) return short;
  return `${cap(topic)}: ${short.charAt(0).toLowerCase()}${short.slice(1)}`;
}

/**
 * The panel's own age question (asked as a typed number). It has no options in the workbook, so the Marketplace
 * offers it as age bands (ageBands) instead of treating it as free text. "Age at diagnosis" style keys are not it.
 */
export function isAgeAttribute(key: string, label: string): boolean {
  return /^(age|your-age|respondent-age)$/i.test(key) || /^(age|your age|what is your age\??|how old are you\??)$/i.test(label.trim());
}

/** Age bands offered for an age question: single years for teen audiences, standard bands for adults. */
export function ageBands(audience: string): { label: string; savedValue: string }[] {
  const bands = /teen/.test(audience) ? ['13', '14', '15', '16', '17'] : ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
  return bands.map((b) => ({ label: /^\d+$/.test(b) ? `${b} years` : b, savedValue: `age:${b}` }));
}
