/**
 * Reads every worksheet of an .xlsx file as rows of cell text, with no library: an .xlsx file is a zip of
 * XML parts (the web app's lib/xlsx.ts does the same in the browser for the first sheet only).
 *
 * Built for the panel catalogue workbooks (docs/MARKETPLACE_CATALOGUE.md), whose largest sheets have
 * about 130,000 rows: parts are inflated one at a time and rows are scanned with plain string search.
 */
import { inflateRawSync } from 'node:zlib';

export interface Workbook {
  /** Sheet names in workbook order. */
  names: string[];
  /** Rows of one sheet; a missing cell is ''. Throws for an unknown name. */
  rows(name: string): string[][];
}

export class XlsxError extends Error {}

const MAX_PART_BYTES = 200 * 1024 * 1024;

export interface ZipEntry { name: string; method: number; compressedSize: number; size: number; offset: number }

export function readZip(buf: Buffer): Map<string, ZipEntry> {
  // End of central directory: the last 22+ bytes, signature 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new XlsxError('Not an Excel (.xlsx) file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new XlsxError('The Excel file is damaged.');
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.set(name, { name, method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export function part(buf: Buffer, entries: Map<string, ZipEntry>, name: string): string | null {
  const e = entries.get(name);
  if (!e) return null;
  if (e.size > MAX_PART_BYTES) throw new XlsxError(`A part of the Excel file is too large (${name}).`);
  const h = e.offset;
  if (buf.readUInt32LE(h) !== 0x04034b50) throw new XlsxError('The Excel file is damaged.');
  const start = h + 30 + buf.readUInt16LE(h + 26) + buf.readUInt16LE(h + 28);
  const raw = buf.subarray(start, start + e.compressedSize);
  if (e.method === 0) return raw.toString('utf8');
  if (e.method === 8) return inflateRawSync(raw, { maxOutputLength: MAX_PART_BYTES }).toString('utf8');
  throw new XlsxError('The Excel file uses a compression this reader does not support.');
}

export const unescape = (s: string) =>
  s.indexOf('&') < 0
    ? s
    : s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
        const l = e.toLowerCase();
        if (l === 'amp') return '&';
        if (l === 'lt') return '<';
        if (l === 'gt') return '>';
        if (l === 'quot') return '"';
        if (l === 'apos') return "'";
        return String.fromCodePoint(l.startsWith('#x') ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10));
      });

/** All <t> texts inside one fragment, joined (rich text runs are several <t>). */
function texts(fragment: string): string {
  let out = '';
  const re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g;
  for (let m = re.exec(fragment); m; m = re.exec(fragment)) out += m[1] ?? '';
  return unescape(out);
}

function columnIndex(ref: string): number {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function sheetRows(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  for (let rm = rowRe.exec(xml); rm; rm = rowRe.exec(xml)) {
    const row: string[] = [];
    const body = rm[1] ?? '';
    cellRe.lastIndex = 0;
    let next = 0;
    for (let cm = cellRe.exec(body); cm; cm = cellRe.exec(body)) {
      const attrs = cm[1] ?? '';
      const inner = cm[2] ?? '';
      const r = /\br="([A-Z]+)\d+"/.exec(attrs);
      const col = r ? columnIndex(r[1]!) : next;
      next = col + 1;
      const t = /\bt="(\w+)"/.exec(attrs)?.[1];
      let value = '';
      if (t === 'inlineStr') value = texts(inner);
      else {
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        if (v !== undefined) value = t === 's' ? (shared[Number(v)] ?? '') : unescape(v);
      }
      while (row.length < col) row.push('');
      row[col] = value;
    }
    rows.push(row);
  }
  return rows;
}

export function readWorkbook(data: Buffer): Workbook {
  const entries = readZip(data);
  const wb = part(data, entries, 'xl/workbook.xml');
  if (!wb) throw new XlsxError('Not an Excel (.xlsx) file: no workbook inside.');
  const rels = part(data, entries, 'xl/_rels/workbook.xml.rels') ?? '';
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[1]!)?.[1];
    const t = /\bTarget="([^"]+)"/.exec(m[1]!)?.[1];
    if (id && t) target.set(id, t.startsWith('/') ? t.slice(1) : `xl/${t}`);
  }
  const sheets: { name: string; path: string }[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = unescape(/\bname="([^"]*)"/.exec(m[1]!)?.[1] ?? '');
    const rid = /\br:id="([^"]+)"/.exec(m[1]!)?.[1] ?? '';
    const path = target.get(rid);
    if (name && path) sheets.push({ name, path });
  }
  const sharedXml = part(data, entries, 'xl/sharedStrings.xml') ?? '';
  const shared: string[] = [];
  const siRe = /<si>([\s\S]*?)<\/si>|<si\/>/g;
  for (let m = siRe.exec(sharedXml); m; m = siRe.exec(sharedXml)) shared.push(texts(m[1] ?? ''));
  return {
    names: sheets.map((s) => s.name),
    rows(name: string) {
      const s = sheets.find((x) => x.name === name);
      if (!s) throw new XlsxError(`The workbook has no sheet "${name}".`);
      const xml = part(data, entries, s.path);
      if (xml === null) throw new XlsxError(`The sheet "${name}" is missing from the file.`);
      return sheetRows(xml, shared);
    },
  };
}
