/**
 * Turns a panel's "attributes and options" workbook into catalogue rows (docs/MARKETPLACE_CATALOGUE.md).
 * Pure: no database. Keys, labels, saved values and "shown only after" links are copied as the panel wrote
 * them; nothing is renamed, merged or dropped. A workbook that does not have the expected sheets and columns
 * is refused with the reason, never half-read.
 */
import {
  Audience, audienceFromSheet, isDirectIdentifier, Panel, panelFromTitle, presentationCategory, PresentationCategory, sensitivityFor, shortLabel, withTopic,
} from './catalogue-rules';
import { Workbook } from './xlsx';

export interface ParsedAttribute {
  audience: Audience;
  sourceKey: string;
  label: string;
  /** SampTrek's short name for filters ("Household income"); the original question stays in `label`. */
  shortLabel: string;
  profileSection: string;
  answerType: string;
  optionCount: number;
  listName: string | null;
  shownOnlyAfter: string | null;
  parentKey: string | null;
  suggestedMadp: string | null;
  sensitivity: 'standard' | 'special_category';
  directIdentifier: boolean;
  presentationCategory: PresentationCategory;
  partial: boolean;
  rowOrder: number;
}
export interface ParsedOption {
  sourceKey: string | null;
  listName: string | null;
  label: string;
  savedValue: string;
  parentValue: string | null;
  askedOf: string | null;
  rowOrder: number;
}
export interface ParsedCatalogue {
  panel: Panel;
  title: string;
  sourceNote: string | null;
  warnings: string[];
  attributes: ParsedAttribute[];
  options: ParsedOption[];
  counts: { attributes: number; options: number; lists: Record<string, number>; audiences: Partial<Record<Audience, number>>; partialAudiences: Audience[] };
}

export class CatalogueFormatError extends Error {}

const ATTR_HEADER = ['Profile section', 'Attribute', 'Attribute key', 'Answer type', 'Number of options', 'Options', 'Shown only after', 'Closest MADP attribute'];
const OPTION_HEADER = ['Attribute', 'Attribute key', 'Asked of', 'Option', 'Saved value', 'Shown only when the previous answer is'];
const LIST_HEADER = ['Option', 'Saved value', 'Shown only when the previous answer is'];
/** Read me rows that warn about the export itself; kept on the import so the Console shows them. */
const WARNING_ROWS = /incomplete|to complete it|does not include|not in it|no teen|health answers|not applied|sensitive/i;

const cell = (r: string[] | undefined, i: number) => (r?.[i] ?? '').trim();
const blank = (s: string) => (s === '' ? null : s);

function checkHeader(sheet: string, row: string[] | undefined, expected: string[]) {
  const got = expected.map((_, i) => cell(row, i));
  if (got.join('|').toLowerCase() !== expected.join('|').toLowerCase()) {
    throw new CatalogueFormatError(`Sheet "${sheet}" does not have the expected columns (${expected.join(', ')}).`);
  }
}

export function parseCatalogue(wb: Workbook): ParsedCatalogue {
  if (!wb.names.includes('Read me')) throw new CatalogueFormatError('This is not a panel attributes workbook: it has no "Read me" sheet.');
  const readMe = wb.rows('Read me');
  const title = cell(readMe[0], 0);
  const panel = panelFromTitle(title);
  if (!panel) throw new CatalogueFormatError(`The workbook title "${title.slice(0, 80)}" does not name Turn2Opinion, MyFrequentRewards or MyHealthOpinions.`);
  const sourceNote = blank(cell(readMe.find((r) => cell(r, 0).toLowerCase() === 'source'), 1));
  const NOT_WARNINGS = /^(source|attribute|shown only after|what is on each sheet)$/i;
  const warnings = readMe
    .slice(1)
    .filter((r) => cell(r, 0) && !NOT_WARNINGS.test(cell(r, 0)) && (WARNING_ROWS.test(cell(r, 0)) || WARNING_ROWS.test(cell(r, 1))))
    .map((r) => `${cell(r, 0)}: ${cell(r, 1)}`.slice(0, 500));

  const attributes: ParsedAttribute[] = [];
  const audiences: Partial<Record<Audience, number>> = {};
  const partialAudiences: Audience[] = [];
  /** Sheets each key is asked in, for MADP's MHO sensitivity rule. */
  const askedIn = new Map<string, Set<Audience>>();
  const raw: { audience: Audience; partial: boolean; rows: string[][] }[] = [];
  for (const name of wb.names) {
    const a = audienceFromSheet(name);
    if (!a) continue;
    const rows = wb.rows(name);
    checkHeader(name, rows[0], ATTR_HEADER);
    raw.push({ ...a, rows: rows.slice(1).filter((r) => cell(r, 2) !== '') });
    if (a.partial) partialAudiences.push(a.audience);
    for (const r of rows.slice(1)) {
      const k = cell(r, 2);
      if (k) (askedIn.get(k) ?? askedIn.set(k, new Set()).get(k)!).add(a.audience);
    }
  }
  if (!raw.length) throw new CatalogueFormatError('The workbook has no attribute sheets (Adult attributes, Teen attributes, Healthcare professionals, Patients, Caregivers, Teen patients).');

  // "Shown only after" names the earlier question by its label (sometimes by its key, sometimes one asked on
  // another sheet of the same panel). Same sheet first, then the rest of the workbook.
  const label = (s: string) => s.toLowerCase().replace(/\?$/, '').trim();
  const workbookKeys = new Map<string, string>();
  for (const sheet of raw) for (const r of sheet.rows) {
    if (!workbookKeys.has(label(cell(r, 1)))) workbookKeys.set(label(cell(r, 1)), cell(r, 2));
    workbookKeys.set(cell(r, 2).toLowerCase(), cell(r, 2));
  }
  let order = 0;
  for (const sheet of raw) {
    const byLabel = new Map<string, string>();
    for (const r of sheet.rows) byLabel.set(label(cell(r, 1)), cell(r, 2));
    const seen = new Set<string>();
    for (const r of sheet.rows) {
      const sourceKey = cell(r, 2);
      const profileSection = cell(r, 0) || '(not on a profile page)';
      const dedupe = `${sourceKey}|${profileSection}`;
      if (seen.has(dedupe)) continue; // the same row twice in one sheet adds nothing
      seen.add(dedupe);
      const text = cell(r, 1);
      const answerType = cell(r, 3);
      const options = cell(r, 5);
      const after = blank(cell(r, 6));
      const named = /full list on the "([^"]+)" sheet/i.exec(options)?.[1] ?? null;
      const list = named && named.toLowerCase() !== 'options' ? named : null;
      attributes.push({
        audience: sheet.audience,
        sourceKey,
        label: text,
        shortLabel: withTopic(shortLabel(text, sourceKey), sourceKey),
        profileSection,
        answerType,
        optionCount: Number.parseInt(cell(r, 4), 10) || 0,
        listName: list,
        shownOnlyAfter: after,
        parentKey: after ? byLabel.get(label(after)) ?? workbookKeys.get(label(after)) ?? null : null,
        suggestedMadp: blank(cell(r, 7)),
        sensitivity: sensitivityFor(panel, sourceKey, [...(askedIn.get(sourceKey) ?? [])], text),
        directIdentifier: isDirectIdentifier(sourceKey, text, answerType),
        presentationCategory: presentationCategory({ key: sourceKey, label: text, section: profileSection, audience: sheet.audience }),
        partial: sheet.partial,
        rowOrder: order++,
      });
      audiences[sheet.audience] = (audiences[sheet.audience] ?? 0) + 1;
    }
  }

  // Two different questions must not share one short name within an audience (users pick within one): add the
  // section, or the key.
  const shortKey = (a: ParsedAttribute) => `${a.audience}|${a.shortLabel.toLowerCase()}`;
  const keysByShort = new Map<string, Set<string>>();
  for (const a of attributes) (keysByShort.get(shortKey(a)) ?? keysByShort.set(shortKey(a), new Set()).get(shortKey(a))!).add(a.sourceKey);
  for (const a of attributes) {
    const keys = keysByShort.get(shortKey(a))!;
    if (keys.size < 2) continue;
    const sections = new Set(attributes.filter((x) => x.audience === a.audience && keys.has(x.sourceKey)).map((x) => x.profileSection));
    const section = a.profileSection.startsWith('(') ? null : a.profileSection;
    a.shortLabel = `${a.shortLabel} · ${sections.size > 1 && section ? section : a.sourceKey}`;
  }

  const options: ParsedOption[] = [];
  if (wb.names.includes('Options')) {
    const rows = wb.rows('Options');
    checkHeader('Options', rows[0], OPTION_HEADER);
    let i = 0;
    for (const r of rows.slice(1)) {
      if (!cell(r, 1) || !cell(r, 3)) continue;
      options.push({ sourceKey: cell(r, 1), listName: null, label: cell(r, 3), savedValue: cell(r, 4) || cell(r, 3), parentValue: blank(cell(r, 5)), askedOf: blank(cell(r, 2)), rowOrder: i++ });
    }
  }
  const lists: Record<string, number> = {};
  for (const name of wb.names.filter((n) => / list$/i.test(n))) {
    const rows = wb.rows(name);
    checkHeader(name, rows[0], LIST_HEADER);
    let i = 0;
    for (const r of rows.slice(1)) {
      if (!cell(r, 0)) continue;
      options.push({ sourceKey: null, listName: name, label: cell(r, 0), savedValue: cell(r, 1) || cell(r, 0), parentValue: blank(cell(r, 2)), askedOf: null, rowOrder: i++ });
    }
    lists[name] = i;
  }
  const referenced = new Set(attributes.map((a) => a.listName).filter((n): n is string => !!n));
  for (const n of referenced) if (!(n in lists)) warnings.push(`An attribute points at the "${n}" sheet, which is not in this workbook.`);

  return {
    panel, title, sourceNote, warnings, attributes, options,
    counts: { attributes: attributes.length, options: options.filter((o) => o.sourceKey).length, lists, audiences, partialAudiences },
  };
}
