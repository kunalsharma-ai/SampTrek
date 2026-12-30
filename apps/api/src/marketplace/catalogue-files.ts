/**
 * Panel attribute catalogues in other file types (docs/MARKETPLACE_CATALOGUE.md "Files"). The catalogue is a
 * workbook: a Read me sheet, one sheet per audience, Options and the long "… list" sheets. Besides .xlsx, the same
 * sheets are read from CSV (sheets one after another, each starting with a line holding only its name), Word
 * (.docx, one table per sheet under a paragraph with the sheet name) and HTML (one <table> per sheet, named by its
 * <caption> or the heading above it). Every file then goes through the same parseCatalogue() checks.
 *
 * The active catalogue can be downloaded in each of these formats, so the team can edit it and upload it back.
 */
import { AUDIENCE_SHEETS } from './catalogue-rules';
import { parseCsv, Table, writeCsv, writeDocx, writeXlsx } from './rate-card-tables';
import { part, readWorkbook, readZip, unescape, Workbook, XlsxError } from './xlsx';

/** Sheet names the catalogue reader knows: a CSV line holding only one of these starts that sheet. */
const SHEET_NAME = /^(read me|options|.+ list|adult attributes|teen attributes|healthcare professionals|patients|caregivers|teen patients)( \(partial\))?$/i;

export function workbookFromTables(tables: { name: string; rows: string[][] }[]): Workbook {
  const by = new Map<string, string[][]>();
  for (const t of tables) if (!by.has(t.name)) by.set(t.name, t.rows);
  return {
    names: [...by.keys()],
    rows(name: string) {
      const r = by.get(name);
      if (!r) throw new XlsxError(`The file has no sheet "${name}".`);
      return r;
    },
  };
}

export function catalogueKind(name: string, buf: Buffer): 'xlsx' | 'docx' | 'csv' | 'html' | 'pdf' | 'old-office' | 'unknown' {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0xd0cf11e0) return 'old-office';
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const s = buf.toString('latin1');
    if (s.includes('word/document.xml')) return 'docx';
    if (s.includes('xl/workbook.xml')) return 'xlsx';
    return 'unknown';
  }
  const head = buf.subarray(0, 2000).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (ext === 'html' || ext === 'htm' || /^<(!doctype|html|head|body|table|h\d)/i.test(head)) return 'html';
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') return 'csv';
  return 'unknown';
}

/** The catalogue workbook in any supported file. Throws XlsxError with the reason. */
export function readCatalogueFile(name: string, buf: Buffer): Workbook {
  switch (catalogueKind(name, buf)) {
    case 'xlsx': return readWorkbook(buf);
    case 'csv': return workbookFromTables(csvSheets(buf.toString('utf8')));
    case 'docx': return workbookFromTables(docxSheets(buf));
    case 'html': return workbookFromTables(htmlSheets(buf.toString('utf8')));
    case 'pdf': throw new XlsxError('A PDF cannot carry a panel catalogue reliably (thousands of options and long city lists). Upload it as Excel, CSV, Word or HTML; download the active catalogue in any of these to see the layout.');
    case 'old-office': throw new XlsxError('Old .xls / .doc files cannot be read. Open the file and save it as .xlsx or .docx.');
    default: throw new XlsxError('This is not an Excel (.xlsx), CSV, Word (.docx) or HTML catalogue file.');
  }
}

function csvSheets(text: string) {
  const out: { name: string; rows: string[][] }[] = [];
  let cur: { name: string; rows: string[][] } | null = null;
  for (const r of parseCsv(text)) {
    const filled = r.map((c) => c.trim()).filter(Boolean);
    const title = filled.length === 1 ? filled[0]!.replace(/^[#[\s]+|[\]\s]+$/g, '') : '';
    if (title && SHEET_NAME.test(title) && r.slice(1).every((c) => !c.trim())) {
      cur = { name: title, rows: [] };
      out.push(cur);
      continue;
    }
    if (cur) cur.rows.push(r);
  }
  if (!out.length) throw new XlsxError('No sheet was found in the CSV file. Each sheet starts with a line holding only its name ("Read me", "Adult attributes", "Options", "City list" …).');
  return out;
}

const docText = (x: string) => unescape([...x.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''));

function docxSheets(buf: Buffer) {
  const xml = part(buf, readZip(buf), 'word/document.xml');
  if (!xml) throw new XlsxError('This is not a Word (.docx) file.');
  const out: { name: string; rows: string[][] }[] = [];
  let last = '';
  const re = /<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[2] !== undefined) { const t = docText(m[2]).trim(); if (t) last = t; continue; }
    const rows = [...m[1]!.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1]!.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1]!.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => docText(p[1]!)).join('\n').trim()));
    out.push({ name: last, rows });
    last = '';
  }
  return out;
}

// Line breaks in the page source are layout; <br> is a line break in the cell.
const htmlText = (s: string) => unescape(s.replace(/[ \t]*[\r\n]+[ \t]*/g, ' ').replace(/<br\s*\/?>/gi, '\u0000').replace(/<[^>]+>/g, '')).replace(/\u0000/g, '\n').trim();

function htmlSheets(html: string) {
  const out: { name: string; rows: string[][] }[] = [];
  const clean = html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '');
  let last = '';
  const re = /<table\b[^>]*>([\s\S]*?)<\/table>|<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi;
  for (let m = re.exec(clean); m; m = re.exec(clean)) {
    if (m[2] !== undefined) { last = htmlText(m[2]); continue; }
    const body = m[1]!;
    const caption = /<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(body)?.[1];
    const rows = [...body.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1]!.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => htmlText(c[1]!)));
    out.push({ name: caption ? htmlText(caption) : last, rows });
    last = '';
  }
  if (!out.length) throw new XlsxError('No named table was found in the HTML file. Give each table a <caption> (or a heading above it) with its sheet name.');
  return out;
}

// ───────────── Export ─────────────

export interface ExportAttribute { audience: string; partial: boolean; profileSection: string; label: string; sourceKey: string; answerType: string; optionCount: number; listName: string | null; shownOnlyAfter: string | null; suggestedMadp: string | null }
export interface ExportOption { sourceKey: string | null; listName: string | null; label: string; savedValue: string; parentValue: string | null; askedOf: string | null }

/** The catalogue as the panel workbook's sheets, in the layout the import reads. */
export function catalogueTables(x: { title: string; sourceNote: string | null; warnings: string[]; attributes: ExportAttribute[]; options: ExportOption[] }): Table[] {
  const readMe: string[][] = [[x.title], ...(x.sourceNote ? [['Source', x.sourceNote]] : []), ...x.warnings.map((w) => { const i = w.indexOf(': '); return i > 0 ? [w.slice(0, i), w.slice(i + 2)] : [w, '']; })];
  const tables: Table[] = [{ name: 'Read me', rows: readMe }];
  const labelOf = new Map<string, string>();
  for (const a of x.attributes) if (!labelOf.has(a.sourceKey)) labelOf.set(a.sourceKey, a.label);
  const optsByKey = new Map<string, string[]>();
  for (const o of x.options) if (o.sourceKey) (optsByKey.get(o.sourceKey) ?? optsByKey.set(o.sourceKey, []).get(o.sourceKey)!).push(o.label);
  const sheets = new Map<string, string[][]>();
  for (const a of x.attributes) {
    const name = `${AUDIENCE_SHEETS[a.audience as keyof typeof AUDIENCE_SHEETS] ?? a.audience}${a.partial ? ' (partial)' : ''}`;
    const opts = a.listName ? `Full list on the "${a.listName}" sheet` : (optsByKey.get(a.sourceKey) ?? []).slice(0, 40).join('; ');
    (sheets.get(name) ?? sheets.set(name, [['Profile section', 'Attribute', 'Attribute key', 'Answer type', 'Number of options', 'Options', 'Shown only after', 'Closest MADP attribute']]).get(name)!)
      .push([a.profileSection === '(not on a profile page)' ? '' : a.profileSection, a.label, a.sourceKey, a.answerType, String(a.optionCount), opts, a.shownOnlyAfter ?? '', a.suggestedMadp ?? '']);
  }
  for (const [name, rows] of sheets) tables.push({ name, rows });
  const keyed = x.options.filter((o) => o.sourceKey);
  if (keyed.length) tables.push({ name: 'Options', rows: [['Attribute', 'Attribute key', 'Asked of', 'Option', 'Saved value', 'Shown only when the previous answer is'], ...keyed.map((o) => [labelOf.get(o.sourceKey!) ?? '', o.sourceKey!, o.askedOf ?? '', o.label, o.savedValue, o.parentValue ?? ''])] });
  const lists = new Map<string, string[][]>();
  for (const o of x.options) if (o.listName) (lists.get(o.listName) ?? lists.set(o.listName, [['Option', 'Saved value', 'Shown only when the previous answer is']]).get(o.listName)!).push([o.label, o.savedValue, o.parentValue ?? '']);
  for (const [name, rows] of lists) tables.push({ name, rows });
  return tables;
}

export function writeCatalogue(tables: Table[], format: 'xlsx' | 'csv' | 'docx' | 'html', title: string): { body: Buffer; type: string } {
  if (format === 'csv') return { body: Buffer.from(`\uFEFF${writeCsv(tables)}`, 'utf8'), type: 'text/csv; charset=utf-8' };
  if (format === 'docx') return { body: writeDocx(tables, title, 'Edit the tables and upload the file in Super Admin → Marketplace → Attribute catalogue. Keep each table under its sheet name and keep the header rows.'), type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  if (format === 'html') {
    const e = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>');
    const body = tables.map((t) => `<table border="1" cellspacing="0" cellpadding="3"><caption><b>${e(t.name)}</b></caption>${t.rows.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${e(c)}</th>` : `<td>${e(c)}</td>`)).join('')}</tr>`).join('')}</table><br>`).join('\n');
    return { body: Buffer.from(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${e(title)}</title></head><body style="font:12px sans-serif"><h1>${e(title)}</h1>\n${body}</body></html>`, 'utf8'), type: 'text/html; charset=utf-8' };
  }
  return { body: writeXlsx(tables), type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}

/** The first sheet / table of a file (Excel, CSV, Word, HTML), for one-table uploads such as Targeting availability. */
export function readFirstTable(name: string, buf: Buffer): string[][] {
  const kind = catalogueKind(name, buf);
  if (kind === 'csv') return parseCsv(buf.toString('utf8'));
  if (kind === 'xlsx') { const wb = readWorkbook(buf); return wb.names.length ? wb.rows(wb.names[0]!) : []; }
  if (kind === 'docx') { const t = docxSheets(buf); if (t[0]) return t[0].rows; }
  if (kind === 'html') { const t = htmlSheets(buf.toString('utf8')); if (t[0]) return t[0].rows; }
  if (kind === 'docx' || kind === 'html') throw new XlsxError('No table was found in the file.');
  throw new XlsxError('Upload the sheet as Excel (.xlsx), CSV, Word (.docx) or HTML.');
}
