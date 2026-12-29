/**
 * Small panel workbooks shaped exactly like the panels' "attributes and options" exports
 * (docs/MARKETPLACE_CATALOGUE.md), written as real .xlsx files so the import reads them the way it reads
 * an upload. The panels' own files are not in the repository; these are made-up rows.
 */
import { deflateRawSync } from 'node:zlib';

const enc = (s: string) => Buffer.from(s, 'utf8');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i: number) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

let CRC: Uint32Array | null = null;
function crc32(b: Buffer) {
  if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const f of files) {
    const name = enc(f.name); const data = deflateRawSync(f.data); const crc = crc32(f.data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    parts.push(local, name, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/** One .xlsx with these sheets, in this order, all cells inline text. */
export function makeWorkbook(sheets: Record<string, string[][]>): Buffer {
  const names = Object.keys(sheets);
  const sheetXml = (rows: string[][]) =>
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows
      .map((r, i) => `<row r="${i + 1}">${r.map((v, j) => (v === '' ? '' : `<c r="${col(j)}${i + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`)).join('')}</row>`)
      .join('')}</sheetData></worksheet>`;
  return zip([
    { name: '[Content_Types].xml', data: enc('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    { name: 'xl/workbook.xml', data: enc(`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`) },
    ...names.map((n, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc(sheetXml(sheets[n]!)) })),
  ]);
}

export const ATTR_HEADER = ['Profile section', 'Attribute', 'Attribute key', 'Answer type', 'Number of options', 'Options', 'Shown only after', 'Closest MADP attribute'];
export const OPTION_HEADER = ['Attribute', 'Attribute key', 'Asked of', 'Option', 'Saved value', 'Shown only when the previous answer is'];
export const LIST_HEADER = ['Option', 'Saved value', 'Shown only when the previous answer is'];

/** A Turn2Opinion-shaped workbook. `cities` adds that many city rows spread over two states. */
export function t2oWorkbook(opts: { cities?: number; dropJobseeker?: boolean; note?: string } = {}): Buffer {
  const adult = [
    ATTR_HEADER,
    ['basic', 'First Name', 'firstname', 'Typed text', '0', '', '', ''],
    ['basic', 'Email', 'mail', 'E-mail', '0', '', '', ''],
    ['basic', 'Date of Birth', 'dob', 'Date', '0', '', '', 'Date of birth'],
    ['basic', 'Gender', 'gender', 'Single choice', '3', 'Male | Female | Other', '', 'Gender (self-reported)'],
    ['basic', 'Country', 'country', 'Single choice', '2', 'United States | India', '', 'Country'],
    ['basic', 'State', 'state', 'Single choice', '3', 'Full list on the "State list" sheet', 'Country', 'State / province'],
    ['basic', 'City', 'city', 'Single choice', String(opts.cities ?? 3), 'Full list on the "City list" sheet', 'State', 'City'],
    ['basic', 'Ethnicity?', 'ethnicity', 'Single choice', '2', 'White | Asian', 'Country', 'Ethnicity (self-reported)'],
    ['basic', 'What is your current household income?', 'household-income', 'Single choice', '2', 'up to 30000 | 30000 - 49999', 'Country', 'Household income band'],
    ['professional', 'What is your current employment status?', 'empstat', 'Single choice', '3', 'Employed full-time | Self-employed | Student', '', 'Employment status'],
    ...(opts.dropJobseeker ? [] : [['professional', 'Are you seeking a job?', 'jobseeker', 'Single choice', '2', 'Yes | No', 'What is your current employment status?', '']]),
    ['gaming & esports', 'Which consoles do you own?', 'consoles', 'Multiple choice', '2', 'PlayStation | Xbox', '', ''],
  ];
  const teen = [ATTR_HEADER, ['basic', 'Gender', 'gender', 'Single choice', '3', 'Male | Female | Other', '', 'Gender (self-reported)']];
  const options = [
    OPTION_HEADER,
    ...['Male', 'Female', 'Other'].map((o) => ['Gender', 'gender', 'Adults, Teens', o, o, '']),
    ['Country', 'country', 'Adults', 'United States', 'US', ''],
    ['Country', 'country', 'Adults', 'India', 'IN', ''],
    ['Ethnicity?', 'ethnicity', 'Adults', 'White', 'White', 'US'],
    ['Ethnicity?', 'ethnicity', 'Adults', 'Asian', 'Asian', 'US'],
    ['What is your current household income?', 'household-income', 'Adults', 'up to 30000', 'up to 30000', 'US'],
    ['What is your current household income?', 'household-income', 'Adults', '30000 - 49999', '30000 - 49999', 'US'],
    ...['Employed full-time', 'Self-employed', 'Student'].map((o) => ['What is your current employment status?', 'empstat', 'Adults', o, o, '']),
    ...(opts.dropJobseeker ? [] : ['Yes', 'No'].map((o) => ['Are you seeking a job?', 'jobseeker', 'Adults', o, o, 'Self-employed, Student'])),
    ...['PlayStation', 'Xbox'].map((o) => ['Which consoles do you own?', 'consoles', 'Adults', o, o, '']),
  ];
  const states = [LIST_HEADER, ['California', 'US-CA', 'US'], ['Texas', 'US-TX', 'US'], ['Maharashtra', 'IN-MH', 'IN']];
  const n = opts.cities ?? 3;
  const cities = [LIST_HEADER, ...Array.from({ length: n }, (_, i) => (i === 0 ? ['Los Angeles', 'Los Angeles', 'US-CA'] : i === 1 ? ['Austin', 'Austin', 'US-TX'] : [`Town ${i}`, `Town ${i}`, i % 2 ? 'US-TX' : 'US-CA']))];
  return makeWorkbook({
    'Read me': [['Turn2Opinion: attributes and options', ''], ['', ''], ['Source', opts.note ?? 'Test export, 25 Nov 2026.'], ['Teen automobile section', 'The export has no teen automobile section.']],
    'Adult attributes': adult,
    'Teen attributes': teen,
    Options: options,
    'City list': cities,
    'State list': states,
  });
}

/** A MyHealthOpinions-shaped workbook: health answers are special-category, HCP-only questions are not. */
export function mhoWorkbook(): Buffer {
  return makeWorkbook({
    'Read me': [['MyHealthOpinions: attributes and options', ''], ['Health answers', 'Patient, caregiver and teen health answers are sensitive data.']],
    'Healthcare professionals': [ATTR_HEADER, ['basic profile', 'Gender', 'gender', 'Single choice', '3', 'Male | Female | Other', '', 'Gender (self-reported)'], ['professional profile', 'Primary specialty', 'specialty', 'Single choice', '2', 'Cardiology | Oncology', '', '']],
    Patients: [ATTR_HEADER, ['basic profile', 'Gender', 'gender', 'Single choice', '3', 'Male | Female | Other', '', 'Gender (self-reported)'], ['personal health profile', 'Have you been diagnosed with diabetes?', 'diabetes', 'Single choice', '2', 'Yes | No', '', '']],
    Options: [OPTION_HEADER, ...['Male', 'Female', 'Other'].map((o) => ['Gender', 'gender', 'Healthcare professionals, Patients', o, o, '']), ['Primary specialty', 'specialty', 'Healthcare professionals', 'Cardiology', 'cardiology', ''], ['Primary specialty', 'specialty', 'Healthcare professionals', 'Oncology', 'oncology', ''], ['Have you been diagnosed with diabetes?', 'diabetes', 'Patients', 'Yes', 'yes', ''], ['Have you been diagnosed with diabetes?', 'diabetes', 'Patients', 'No', 'no', '']],
  });
}
