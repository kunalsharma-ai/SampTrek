/**
 * The rate card as plain tables, so it can be kept and edited in Excel, CSV or Word, and read back
 * (docs/MARKETPLACE_RATE_CARD.md "Files").
 *
 * One table per part of the rate card (Markets, Price grids, Audiences …). A file may carry only some of
 * them: the tables that are missing are taken from the base version (the active rate card, or the starter
 * rate card), and the new version's notes say which. Every number is checked by normalise() as for any import.
 *
 * Readers: .xlsx (one sheet per table), .csv (tables one after another, each starting with a line holding its
 * name, or a single table recognised by its header) and .docx (Word tables, each recognised by its header row).
 */
import { part, readWorkbook, readZip, unescape } from './xlsx';
import { writeZip } from './zip-write';
import { DEFAULT_SETTINGS, DiyAudience, MarketRow, normalise, PriceTab, PricingRule, RateCardData, RateCardFormatError, RateCardSettings } from './rate-card-import';

export type Cell = string | number | boolean | null;
export interface Table { name: string; rows: Cell[][] }

/** Table names and their fixed first columns (Price grids also has one column per IR band). */
export const TABLE_HEADERS: Record<string, string[]> = {
  'Rate card': ['Field', 'Value'],
  Markets: ['Market', 'Region', 'ISO code', 'Consumer multiplier', 'Professional multiplier', 'Feasibility factor'],
  'IR bands': ['IR band', 'Midpoint %'],
  'LOI bands': ['LOI band', 'Feasibility factor'],
  'Price grids': ['Grid', 'LOI'],
  Panels: ['Panel id', 'Panel name', 'Subtitle', 'Professional', 'Reach at top IR', 'Reach at middle IR', 'Reach at bottom IR'],
  Segments: ['Panel id', 'Segment', 'Description', 'Grid', 'Reach at top IR', 'Reach at middle IR', 'Reach at bottom IR'],
  Audiences: ['Audience', 'Name', 'Universe', 'Grid', 'Professional', 'Premium', 'Panels'],
  Settings: ['Section', 'Setting', 'Value'],
  Currencies: ['Code', 'Symbol', 'Rate', 'Active'],
  'Category uplift': ['Category', 'Uplift %'],
  'Attribute uplift': ['Attribute', 'Uplift %'],
  Rules: ['Id', 'Name', 'Level', 'Applies', 'Method', 'Value', 'Priority', 'Active', 'Expires', 'Country', 'Segment', 'Attribute', 'Option', 'Currency', 'LOI min', 'LOI max', 'IR min', 'IR max'],
};
export const TABLE_NAMES = Object.keys(TABLE_HEADERS);
const SETTING_SECTIONS = ['benchmark', 'quota', 'loi', 'ir', 'feasibility', 'launch'] as const;
const RULE_WHEN: [string, keyof NonNullable<PricingRule['when']>][] = [
  ['Country', 'country'], ['Segment', 'segment'], ['Attribute', 'attribute'], ['Option', 'option'], ['Currency', 'currency'],
  ['LOI min', 'loiMin'], ['LOI max', 'loiMax'], ['IR min', 'irMin'], ['IR max', 'irMax'],
];

// ───────────── Rate card → tables ─────────────

export function toTables(d: RateCardData): Table[] {
  const t = (name: string, rows: Cell[][], header = TABLE_HEADERS[name]!): Table => ({ name, rows: [header, ...rows] });
  const loiLabels = Object.values(d.pools)[0]?.map((r) => String(r[0])) ?? d.loiFactor.map((_, i) => `LOI ${i + 1}`);
  const s = d.settings;
  return [
    t('Rate card', [
      ['Data version', d.dataVersion], ['Currency', d.currency],
      ['Price factor', d.priceFactorApplied?.factor ?? null], ['Price factor date', d.priceFactorApplied?.date ?? null], ['Price factor note', d.priceFactorApplied?.note ?? null],
    ]),
    t('Markets', d.markets.map((m) => [m[0], m[1], d.iso[m[0]] ?? null, m[2], m[3], m[4]])),
    t('IR bands', d.irBands.map((b, i) => [b, d.irMidpoints[i] ?? null])),
    t('LOI bands', d.loiFactor.map((f, i) => [loiLabels[i] ?? `LOI ${i + 1}`, f])),
    t('Price grids', Object.entries(d.pools).flatMap(([k, g]) => g.map((r) => [k, ...r])), [...TABLE_HEADERS['Price grids']!, ...d.irBands]),
    t('Panels', d.tabs.map((p) => [p.id, p.name, p.sub ?? null, d.proTabs.includes(p.id), ...p.f])),
    t('Segments', d.tabs.flatMap((p) => p.s.map((x) => [p.id, x.n, x.d, x.k, ...(x.f ?? [null, null, null])]))),
    t('Audiences', Object.entries(d.audiences).map(([k, a]) => [k, a.name, a.universe, a.pool, a.pro, a.premium, a.panels])),
    t('Settings', SETTING_SECTIONS.flatMap((sec) => Object.entries(s[sec]).map(([k, v]) => [sec, k, v as Cell]))),
    t('Currencies', s.currencies.map((c) => [c.code, c.symbol, c.rate, c.active])),
    t('Category uplift', Object.entries(s.categoryUplift).map(([k, v]) => [k, v])),
    t('Attribute uplift', Object.entries(s.attributeUplift).map(([k, v]) => [k, v])),
    t('Rules', s.rules.map((r) => [r.id, r.name, r.level, r.applies, r.method, r.value, r.priority ?? null, r.active !== false, r.expires ?? null, ...RULE_WHEN.map(([, k]) => (r.when?.[k] ?? null) as Cell)])),
  ];
}

// ───────────── Tables → rate card ─────────────

const clean = (c: Cell | undefined) => (c === null || c === undefined ? '' : String(c).trim());
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** Which table a header row belongs to, or null. */
function tableForHeader(row: Cell[]): string | null {
  const h = row.map((c) => norm(clean(c)));
  for (const [name, cols] of Object.entries(TABLE_HEADERS)) {
    const want = cols.map(norm);
    // Segments and Panels share the first column: compare as many columns as the table has.
    if (want.every((c, i) => h[i] === c)) return name;
  }
  return null;
}

/** Finds the known tables in a list of raw tables (a sheet, a CSV block, a Word table). */
export function recognise(raw: { title?: string; rows: Cell[][] }[]): Table[] {
  const out: Table[] = [];
  for (const r of raw) {
    let rows = r.rows.filter((row) => row.some((c) => clean(c) !== ''));
    if (!rows.length) continue;
    // The header can sit under a title line or two.
    let at = rows.findIndex((row, i) => i < 5 && tableForHeader(row));
    let name = at >= 0 ? tableForHeader(rows[at]!) : null;
    if (!name && r.title) {
      const byTitle = TABLE_NAMES.find((n) => norm(n) === norm(r.title!));
      if (byTitle) { name = byTitle; at = -1; }
    }
    if (!name) continue;
    if (at < 0) rows = [TABLE_HEADERS[name]!, ...rows];
    else rows = rows.slice(at);
    out.push({ name, rows });
  }
  return out;
}

const n = (c: Cell | undefined, what: string): number => {
  const s = clean(c).replace(/[$,%\s]/g, '');
  const v = Number(s);
  if (s === '' || !Number.isFinite(v)) throw new RateCardFormatError(`${what} is not a number ("${clean(c)}").`);
  return v;
};
const nOpt = (c: Cell | undefined, what: string) => (clean(c) === '' ? undefined : n(c, what));
const yes = (c: Cell | undefined) => /^(true|yes|y|1|on)$/i.test(clean(c));
const scalar = (c: Cell | undefined): number | boolean | string => {
  const s = clean(c);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  const v = Number(s.replace(/,/g, ''));
  return s !== '' && Number.isFinite(v) ? v : s;
};

/**
 * Builds a rate card from tables. Tables the file does not have come from `base`; without a base, Markets,
 * IR bands, LOI bands, Price grids, Panels and Audiences are required.
 */
export function fromTables(tables: Table[], base: RateCardData | null, fileName: string): RateCardData {
  const byName = new Map<string, Cell[][]>();
  for (const t of tables) byName.set(t.name, [...(byName.get(t.name) ?? []), ...t.rows.slice(byName.has(t.name) ? 1 : 0)]);
  if (!byName.size) throw new RateCardFormatError(`No rate card table was found in ${fileName}. Each table needs its header row, e.g. "${TABLE_HEADERS.Markets!.join(' | ')}". Download a version as Excel to see the layout.`);
  const d: RateCardData = base ? structuredClone(base) : ({ settings: {} } as unknown as RateCardData);
  const fromBase: string[] = [];
  const body = (name: string) => byName.get(name)?.slice(1) ?? null;
  const need = (name: string) => {
    const rows = body(name);
    if (rows === null && !base) throw new RateCardFormatError(`The file has no "${name}" table, and there is no active rate card to take it from.`);
    if (rows === null) fromBase.push(name);
    return rows;
  };

  const info = need('Rate card');
  if (info) {
    const m = new Map(info.map((r) => [norm(clean(r[0])), r[1]]));
    if (clean(m.get('data version'))) d.dataVersion = clean(m.get('data version'));
    if (clean(m.get('currency'))) d.currency = clean(m.get('currency')).toUpperCase();
    const f = nOpt(m.get('price factor'), 'Price factor');
    d.priceFactorApplied = f === undefined ? null : { factor: f, date: clean(m.get('price factor date')), note: clean(m.get('price factor note')) };
  }
  if (!d.dataVersion) d.dataVersion = new Date().toISOString().slice(0, 7).replace('-', '.');

  const markets = need('Markets');
  if (markets) {
    d.markets = []; d.iso = {};
    for (const r of markets) {
      const name = clean(r[0]);
      if (!name) continue;
      const pro = nOpt(r[4], `${name} professional multiplier`);
      const cons = n(r[3], `${name} consumer multiplier`);
      d.markets.push([name, clean(r[1]), cons, pro ?? cons, nOpt(r[5], `${name} feasibility factor`) ?? 1] as MarketRow);
      const iso = clean(r[2]).toUpperCase();
      if (iso) {
        if (!/^[A-Z]{2}$/.test(iso)) throw new RateCardFormatError(`${name}: ISO code "${iso}" is not a two-letter country code.`);
        d.iso[name] = iso;
      }
    }
    if (!d.markets.some((m) => /baseline/i.test(m[0]))) d.markets.unshift(['Global baseline', 'Baseline', 1, 1, 1]);
  }

  const ir = need('IR bands');
  if (ir) {
    const rows = ir.filter((r) => clean(r[0]));
    d.irBands = rows.map((r) => clean(r[0]));
    d.irMidpoints = rows.map((r) => n(r[1], `IR band ${clean(r[0])} midpoint`));
  }
  if (d.irBands?.length !== 10) throw new RateCardFormatError(`The rate card needs the 10 IR bands 100-75% … 2-1% (found ${d.irBands?.length ?? 0}).`);

  const loi = need('LOI bands');
  if (loi) d.loiFactor = loi.filter((r) => clean(r[0])).map((r) => n(r[1], `LOI band ${clean(r[0])} feasibility factor`));
  if (d.loiFactor?.length !== 13) throw new RateCardFormatError(`The rate card needs the 13 LOI bands 1-3 Min … 56-60 Min (found ${d.loiFactor?.length ?? 0}).`);

  const grids = need('Price grids');
  if (grids) {
    d.pools = {};
    for (const r of grids) {
      const k = clean(r[0]);
      if (!k) continue;
      const prices = d.irBands.map((_, i) => n(r[2 + i], `Price grid ${k}, ${clean(r[1])}, ${d.irBands[i]}`));
      (d.pools[k] ??= []).push([clean(r[1]), ...prices]);
    }
  }

  const panels = need('Panels');
  const segments = body('Segments');
  if (panels) {
    if (segments === null && !base) throw new RateCardFormatError('The file has no "Segments" table.');
    const oldTabs = new Map((base?.tabs ?? []).map((t) => [t.id, t]));
    d.proTabs = [];
    d.tabs = panels.filter((r) => clean(r[0])).map((r): PriceTab => {
      const id = clean(r[0]);
      if (yes(r[3])) d.proTabs.push(id);
      const old = oldTabs.get(id);
      const { sub: _sub, ...keep } = old ?? ({} as Partial<PriceTab>); // eslint-disable-line @typescript-eslint/no-unused-vars
      return { ...keep, id, name: clean(r[1]) || id, ...(clean(r[2]) ? { sub: clean(r[2]) } : {}), s: segments === null ? (oldTabs.get(id)?.s ?? []) : [], f: [n(r[4], `${id} reach at top IR`), n(r[5], `${id} reach at middle IR`), n(r[6], `${id} reach at bottom IR`)] };
    });
    if (segments === null) fromBase.push('Segments');
  }
  if (segments !== null) {
    if (!panels) for (const t of d.tabs) t.s = [];
    for (const r of segments) {
      const id = clean(r[0]);
      if (!id) continue;
      const tab = d.tabs.find((t) => t.id === id);
      if (!tab) throw new RateCardFormatError(`Segment "${clean(r[1])}" names panel "${id}", which is not in the Panels table.`);
      const f = [r[4], r[5], r[6]].every((c) => clean(c) === '') ? undefined : ([n(r[4], `${clean(r[1])} reach at top IR`), n(r[5], `${clean(r[1])} reach at middle IR`), n(r[6], `${clean(r[1])} reach at bottom IR`)] as [number, number, number]);
      tab.s.push({ n: clean(r[1]), d: clean(r[2]) || null, k: clean(r[3]), ...(f ? { f } : {}) });
    }
  }

  const auds = need('Audiences');
  if (auds) {
    d.audiences = {};
    for (const r of auds) {
      const k = clean(r[0]);
      if (!k) continue;
      d.audiences[k] = { name: clean(r[1]) || k, universe: n(r[2], `${k} universe`), pool: clean(r[3]), pro: yes(r[4]), premium: nOpt(r[5], `${k} premium`) ?? 1, panels: clean(r[6]) } as DiyAudience;
    }
  }

  const settings = (d.settings ?? {}) as RateCardSettings;
  const st = body('Settings');
  if (st) {
    for (const r of st) {
      const sec = clean(r[0]) as (typeof SETTING_SECTIONS)[number];
      const key = clean(r[1]);
      if (!sec || !key) continue;
      if (!SETTING_SECTIONS.includes(sec)) throw new RateCardFormatError(`Settings: "${sec}" is not a section (${SETTING_SECTIONS.join(', ')}).`);
      const def = (DEFAULT_SETTINGS[sec] as Record<string, unknown>)[key];
      const value = typeof def === 'boolean' ? yes(r[2]) : typeof def === 'number' ? n(r[2], `Setting ${sec} · ${key}`) : scalar(r[2]);
      (settings as unknown as Record<string, Record<string, unknown>>)[sec] = { ...(settings[sec] as object), [key]: value };
    }
  } else fromBase.push('Settings');
  const cur = body('Currencies');
  if (cur) settings.currencies = cur.filter((r) => clean(r[0])).map((r) => ({ code: clean(r[0]).toUpperCase(), symbol: clean(r[1]), rate: n(r[2], `${clean(r[0])} rate`), active: clean(r[3]) === '' || yes(r[3]) }));
  const cat = body('Category uplift');
  if (cat) settings.categoryUplift = Object.fromEntries(cat.filter((r) => clean(r[0])).map((r) => [clean(r[0]), n(r[1], `${clean(r[0])} uplift`)]));
  const att = body('Attribute uplift');
  if (att) settings.attributeUplift = Object.fromEntries(att.filter((r) => clean(r[0])).map((r) => [clean(r[0]), n(r[1], `${clean(r[0])} uplift`)]));
  const rules = body('Rules');
  if (rules) {
    settings.rules = rules.filter((r) => clean(r[1])).map((r, i): PricingRule => {
      const when: Record<string, unknown> = {};
      RULE_WHEN.forEach(([, k], j) => {
        const c = r[9 + j];
        if (clean(c) !== '') when[k] = /min|max/i.test(k) ? n(c, `Rule ${clean(r[1])} ${k}`) : clean(c);
      });
      return {
        id: clean(r[0]) || `rule-${i + 1}`, name: clean(r[1]), level: clean(r[2]) as PricingRule['level'], applies: (clean(r[3]) || 'both') as PricingRule['applies'],
        method: clean(r[4]) as PricingRule['method'], value: n(r[5], `Rule ${clean(r[1])} value`), priority: nOpt(r[6], 'priority'),
        active: clean(r[7]) === '' || yes(r[7]), ...(clean(r[8]) ? { expires: clean(r[8]) } : {}), ...(Object.keys(when).length ? { when } : {}),
      };
    });
  }
  d.settings = settings;

  d.notes = [`Read from ${fileName}.`];
  if (base) {
    const gone = (what: string, before: string[], after: string[]) => {
      const left = before.filter((x) => !after.includes(x));
      if (left.length) d.notes!.push(`${what} in the rate card in use but not in the file, so not in this version: ${left.slice(0, 30).join(', ')}${left.length > 30 ? ` and ${left.length - 30} more` : ''}.`);
    };
    gone('Markets', base.markets.map((m) => m[0]), d.markets.map((m) => m[0]));
    gone('Audiences', Object.keys(base.audiences), Object.keys(d.audiences));
    gone('Price grids', Object.keys(base.pools), Object.keys(d.pools));
  }
  if (fromBase.length) d.notes.push(`Not in the file, so taken from the ${base ? 'rate card in use' : 'defaults'}: ${fromBase.join(', ')}.`);
  return normalise(d);
}

// ───────────── Readers ─────────────

export function readXlsxTables(buf: Buffer): Table[] {
  const wb = readWorkbook(buf);
  return recognise(wb.names.map((name) => ({ title: name, rows: wb.rows(name) })));
}

/** RFC 4180 CSV (comma, semicolon or tab, picked from the first line). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] ?? '';
  const sep = [',', ';', '\t'].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (q) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/** CSV: tables one after another, each starting at a line with only its name (or its header row). */
export function readCsvTables(text: string): Table[] {
  const rows = parseCsv(text);
  const blocks: { title?: string; rows: Cell[][] }[] = [];
  let cur: { title?: string; rows: Cell[][] } = { rows: [] };
  for (const r of rows) {
    const filled = r.map((c) => c.trim()).filter(Boolean);
    const title = filled.length === 1 ? TABLE_NAMES.find((x) => norm(x) === norm(filled[0]!.replace(/^[#[\s]+|[\]\s]+$/g, ''))) : undefined;
    if (title || tableForHeader(r)) {
      if (cur.rows.length || cur.title) blocks.push(cur);
      cur = title ? { title, rows: [] } : { rows: [r] };
      continue;
    }
    cur.rows.push(r);
  }
  blocks.push(cur);
  return recognise(blocks);
}

/** Word (.docx): every table in the document; a table's name is its header row, or the paragraph just above it. */
export function readDocxTables(buf: Buffer): Table[] {
  let xml: string | null;
  try { xml = part(buf, readZip(buf), 'word/document.xml'); } catch { throw new RateCardFormatError('This is not a Word (.docx) file. Old .doc files: open in Word and save as .docx.'); }
  if (!xml) throw new RateCardFormatError('This is not a Word (.docx) file.');
  return recognise(docxTables(xml));
}

const paraText = (x: string) => unescape([...x.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join(''));

function docxTables(xml: string): { title?: string; rows: Cell[][] }[] {
  const out: { title?: string; rows: Cell[][] }[] = [];
  const body = xml;
  const re = /<w:tbl>([\s\S]*?)<\/w:tbl>|<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let lastPara = '';
  for (let m = re.exec(body); m; m = re.exec(body)) {
    if (m[2] !== undefined) {
      const t = paraText(m[2]).trim();
      if (t) lastPara = t;
      continue;
    }
    const rows = [...m[1]!.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1]!.matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1]!.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paraText(p[1]!)).join(' ').trim()));
    out.push({ title: lastPara, rows });
    lastPara = '';
  }
  return out;
}

/** Plain text of a Word file (for the AI reader when its tables are not in SampTrek's layout). */
export function docxText(buf: Buffer): string {
  const xml = part(buf, readZip(buf), 'word/document.xml') ?? '';
  return docxTables(xml).map((t) => `${t.title ? `${t.title}\n` : ''}${t.rows.map((r) => r.join(' | ')).join('\n')}`).join('\n\n')
    + '\n\n' + [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)].map((p) => paraText(p[1]!)).filter(Boolean).join('\n');
}

// ───────────── Writers ─────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

export function writeXlsx(tables: Table[]): Buffer {
  const sheet = (t: Table) => {
    const rows = t.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      if (c === null || c === undefined || c === '') return '';
      if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
      if (typeof c === 'boolean') return `<c r="${ref}" t="b"><v>${c ? 1 : 0}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(c)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${rows}</sheetData></worksheet>`;
  };
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  return writeZip([
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tables.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ${ns}><sheets>${tables.map((t, i) => `<sheet name="${esc(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tables.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${tables.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>' },
    ...tables.map((t, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheet(t) })),
  ]);
}

const csvCell = (c: Cell) => {
  const s = c === null || c === undefined ? '' : String(c);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function writeCsv(tables: Table[]): string {
  return tables.map((t) => [t.name, ...t.rows.map((r) => r.map(csvCell).join(','))].join('\r\n')).join('\r\n\r\n') + '\r\n';
}

export function writeDocx(tables: Table[], title: string, intro = 'Edit the numbers in these tables and upload the file in Super Admin → Marketplace → Rate card. Keep each table\'s header row. Tables you delete are taken from the rate card in use.'): Buffer {
  const p = (text: string, bold = false, size?: number) => `<w:p><w:r><w:rPr>${bold ? '<w:b/>' : ''}${size ? `<w:sz w:val="${size}"/>` : ''}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
  const cell = (c: Cell, bold: boolean) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:r><w:rPr>${bold ? '<w:b/>' : ''}<w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">${esc(c === null || c === undefined ? '' : String(c))}</w:t></w:r></w:p></w:tc>`;
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:color="BBBBBB"/>`).join('');
  const table = (t: Table) => `${p(t.name, true, 26)}<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>${t.rows.map((r, i) => `<w:tr>${r.map((c) => cell(c, i === 0)).join('')}</w:tr>`).join('')}</w:tbl>${p('')}`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p(title, true, 36)}${p(intro)}${tables.map(table).join('')}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720"/></w:sectPr></w:body></w:document>`;
  return writeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ]);
}
