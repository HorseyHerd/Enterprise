// Reading data into Enterprise Data tables and writing it back out.
// CSV/TSV (delimiter, encoding, header and decimal comma are detected), JSON (records, columns, lines,
// nested objects), Excel .xlsx (cell values, dates, every sheet), and tables pasted from web pages,
// documents and spreadsheets. Exports CSV, JSON and Excel.
import { inferColumn, makeTable, readNumber, readDate, isMissingText, plainValue, isoDateTime } from './table.js';
import { unzip, zipText } from '../../core/zip.js';

/* ---------------------------------------------------------------- text */
/** Decodes file bytes: UTF-8 (with or without BOM), UTF-16 with BOM, or Windows-1252 for older files. */
export function decodeText(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  const start = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(start)); }
  catch { return new TextDecoder('windows-1252').decode(b.subarray(start)); }
}

/* ----------------------------------------------------------------- CSV */
const DELIMS = [',', ';', '\t', '|'];
/** Picks the delimiter that splits the first lines into the most consistent number of fields. */
export function sniffDelimiter(text) {
  const lines = []; let inQ = false, cur = '';
  for (let i = 0; i < text.length && lines.length < 30; i++) {
    const ch = text[i];
    if (ch === '"') inQ = !inQ;
    if ((ch === '\n' || ch === '\r') && !inQ) { if (cur.trim()) lines.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim() && lines.length < 30) lines.push(cur);
  let best = ',', bestScore = -1;
  for (const d of DELIMS) {
    const counts = lines.map((l) => { let c = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) c++; } return c; });
    if (!counts.length || counts[0] === 0) continue;
    const mode = counts.slice().sort((a, b) => counts.filter((x) => x === b).length - counts.filter((x) => x === a).length)[0];
    const same = counts.filter((c) => c === mode).length / counts.length;
    const score = same * 10 + Math.min(mode, 50) / 50 + (d === '\t' ? 0.05 : 0);
    if (mode > 0 && score > bestScore) { best = d; bestScore = score; }
  }
  return best;
}
/** Splits CSV text into rows of strings (RFC 4180: quotes, doubled quotes, line breaks inside quotes). */
export function parseCSVRows(text, delim = ',', { limit = Infinity } = {}) {
  const rows = []; let row = []; let field = ''; let i = 0; const n = text.length; let inQ = false; let quoted = false;
  const D = delim.charCodeAt(0);
  while (i < n) {
    const c = text.charCodeAt(i);
    if (inQ) {
      if (c === 34) { if (text.charCodeAt(i + 1) === 34) { field += '"'; i += 2; continue; } inQ = false; i++; continue; }
      const j = text.indexOf('"', i); if (j < 0) { field += text.slice(i); i = n; continue; }
      field += text.slice(i, j); i = j; continue;
    }
    if (c === 34 && field.length === 0 && !quoted) { inQ = true; quoted = true; i++; continue; }
    if (c === D) { row.push(quoted ? field : field); field = ''; quoted = false; i++; continue; }
    if (c === 10 || c === 13) {
      row.push(field); field = ''; quoted = false; rows.push(row); row = [];
      if (c === 13 && text.charCodeAt(i + 1) === 10) i++;
      i++; if (rows.length >= limit) return rows; continue;
    }
    // fast path: copy up to the next special character
    let j = i + 1; while (j < n) { const d = text.charCodeAt(j); if (d === D || d === 10 || d === 13 || d === 34) break; j++; }
    field += text.slice(i, j); i = j;
  }
  if (field.length || row.length || quoted) { row.push(field); rows.push(row); }
  // drop trailing empty lines
  while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
  return rows;
}

/** Uses a comma as the decimal mark when the numbers look like 1.234,56 or 12,5 and no field uses dots that way. */
export function sniffDecimal(rows, delim) {
  if (delim === ',') return '.';
  let comma = 0, dot = 0;
  for (let r = 1; r < rows.length && r < 300; r++) for (const v of rows[r]) {
    const s = String(v).trim();
    if (/^[-+]?\d{1,3}(\.\d{3})*,\d+$/.test(s) || /^[-+]?\d+,\d+$/.test(s)) comma++;
    else if (/^[-+]?\d{1,3}(,\d{3})*\.\d+$/.test(s) || /^[-+]?\d+\.\d+$/.test(s)) dot++;
  }
  return comma > dot ? ',' : '.';
}

/* ------------------------------------------------------ rows → table */
const looksValue = (s) => !isMissingText(s) && (typeof s !== 'string' || readNumber(s) != null || readDate(s) != null);
/** Skips title lines above a table: the header is the first row that is about as full as the table is wide. */
export function findHeaderRow(rows) {
  const look = rows.slice(0, 40); const width = (r) => r.filter((v) => !isMissingText(v)).length;
  const max = Math.max(0, ...look.map(width)); if (max <= 1) return 0;
  for (let i = 0; i < look.length; i++) if (width(look[i]) >= Math.max(2, Math.ceil(max * 0.6))) return i;
  return 0;
}
/** True when the row reads like column names: all filled, none a number or a date, and the row below differs. */
export function looksLikeHeader(row, next) {
  if (!row?.length) return false;
  const filled = row.filter((v) => !isMissingText(v));
  if (filled.length < Math.max(1, row.length * 0.5)) return false;
  if (filled.some(looksValue)) return false;
  if (!next) return true;
  if (row.every((v, i) => typeof v === 'string' && typeof next[i] === 'string' && !looksValue(next[i]))) return new Set(filled.map(String)).size === filled.length;
  return true;
}
export function cleanNames(names, width) {
  const out = []; const seen = new Map();
  for (let i = 0; i < width; i++) {
    let n = String(names[i] ?? '').replace(/\s+/g, ' ').trim() || `Column ${i + 1}`;
    if (n.length > 80) n = n.slice(0, 80);
    const k = n.toLowerCase(); const c = seen.get(k) || 0; seen.set(k, c + 1);
    if (c) { let m = c + 1; while (seen.has(`${k} ${m}`)) m++; n = `${n} ${m}`; seen.set(n.toLowerCase(), 1); }
    out.push(n);
  }
  return out;
}
/**
 * Builds a typed table from rows of cells. opts.header: true/false/'auto'. Leading title rows are skipped.
 * Returns { table, header, skipped }.
 */
export function tableFromRows(name, rows, opts = {}) {
  rows = rows.filter((r) => r && r.some((v) => !isMissingText(v)));
  if (!rows.length) return { table: makeTable(name, []), header: false, skipped: 0 };
  const skip = opts.skip ?? findHeaderRow(rows);
  let body = rows.slice(skip);
  const header = opts.header === 'auto' || opts.header == null ? looksLikeHeader(body[0], body[1]) : !!opts.header;
  const width = Math.max(...body.slice(0, 5000).map((r) => r.length), ...(body.length > 5000 ? [body[body.length - 1].length] : []));
  let trimW = width; // drop columns that are empty all the way down (common with trailing delimiters)
  while (trimW > 1 && body.every((r) => isMissingText(r[trimW - 1]))) trimW--;
  const names = cleanNames(header ? body[0] : [], trimW);
  if (header) body = body.slice(1);
  const cols = [];
  for (let c = 0; c < trimW; c++) {
    const raw = new Array(body.length); for (let r = 0; r < body.length; r++) raw[r] = body[r][c] ?? null;
    cols.push(inferColumn(names[c], raw, { decimal: opts.decimal || '.', dateOrder: opts.dateOrder }));
  }
  return { table: makeTable(name, cols), header, skipped: skip };
}

export function parseCSV(text, name = 'Data', opts = {}) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const delim = opts.delimiter || sniffDelimiter(text);
  const rows = parseCSVRows(text, delim);
  const decimal = opts.decimal || sniffDecimal(rows, delim);
  return { ...tableFromRows(name, rows, { ...opts, decimal }), delimiter: delim, decimal };
}

/* ---------------------------------------------------------------- JSON */
function flatten(obj, prefix, out, depth) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 2) flatten(v, key, out, depth + 1);
    else out[key] = Array.isArray(v) ? (v.every((x) => x == null || typeof x !== 'object') ? v.join(', ') : JSON.stringify(v)) : v && typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return out;
}
function recordsToTable(name, recs) {
  const keys = []; const seen = new Set(); const flat = recs.map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? flatten(r, '', {}, 0) : { value: r }));
  for (const f of flat.slice(0, 20000)) for (const k of Object.keys(f)) if (!seen.has(k)) { seen.add(k); keys.push(k); }
  const names = cleanNames(keys, keys.length);
  const cols = keys.map((k, i) => inferColumn(names[i], flat.map((f) => (f[k] === undefined ? null : f[k]))));
  return makeTable(name, cols);
}
/** Reads JSON in the usual shapes: [{...}], {"data":[...]}, [[header...],[...]], {"col":[...]} or JSON lines. */
export function parseJSON(text, name = 'Data') {
  let data;
  try { data = JSON.parse(text); }
  catch (e) {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    try { data = lines.map((l) => JSON.parse(l)); } catch { throw new Error('This file is not valid JSON: ' + e.message); }
  }
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const arrays = Object.entries(data).filter(([, v]) => Array.isArray(v));
    const lens = new Set(arrays.map(([, v]) => v.length));
    if (arrays.length > 1 && arrays.length === Object.keys(data).length && lens.size === 1 && arrays.every(([, v]) => v.every((x) => x == null || typeof x !== 'object'))) {
      const names = cleanNames(arrays.map(([k]) => k), arrays.length);
      return makeTable(name, arrays.map(([, v], i) => inferColumn(names[i], v)));
    }
    const best = arrays.sort((a, b) => b[1].length - a[1].length)[0];
    if (best && best[1].length) data = best[1];
    else data = [data];
  }
  if (!Array.isArray(data) || !data.length) throw new Error('There are no rows of data in this JSON file.');
  if (data.every(Array.isArray)) return tableFromRows(name, data.map((r) => r.map((v) => (v && typeof v === 'object' ? JSON.stringify(v) : v))), { header: 'auto' }).table;
  return recordsToTable(name, data);
}

/* --------------------------------------------------------------- Excel */
const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const isDateCode = (code) => { if (!code) return false; const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); return /[dy]/i.test(c) || (/m/i.test(c) && /[hs]/i.test(c)); };
const colNum = (ref) => { let n = 0; for (const ch of ref) { const k = ch.charCodeAt(0); if (k < 65 || k > 90) break; n = n * 26 + (k - 64); } return n - 1; };
/** Reads every sheet of an .xlsx file as rows of values (numbers, text, booleans, Dates). */
export async function readXlsx(file) {
  const files = await unzip(file); const dp = new DOMParser();
  const xml = (n) => (files.get(n) ? dp.parseFromString(zipText(files.get(n)), 'application/xml') : null);
  const wb = xml('xl/workbook.xml'); if (!wb) throw new Error('This is not an Excel workbook (.xlsx).');
  const date1904 = wb.getElementsByTagName('workbookPr')[0]?.getAttribute('date1904') === '1';
  const rels = xml('xl/_rels/workbook.xml.rels'); const relMap = new Map([...(rels?.getElementsByTagName('Relationship') || [])].map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const ss = xml('xl/sharedStrings.xml'); const shared = ss ? [...ss.documentElement.children].filter((c) => c.localName === 'si').map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
  const dateStyle = [];
  const st = xml('xl/styles.xml');
  if (st) {
    const codes = new Map([...st.getElementsByTagName('numFmt')].map((n) => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode')]));
    const xfs = st.getElementsByTagName('cellXfs')[0];
    if (xfs) [...xfs.children].filter((c) => c.localName === 'xf').forEach((xf, i) => { const id = +xf.getAttribute('numFmtId') || 0; dateStyle[i] = DATE_IDS.has(id) || (id >= 164 && isDateCode(codes.get(id))); });
  }
  const serial = (v) => Math.round((v - (date1904 ? 24107 : 25569)) * 864e5);
  const sheets = [];
  for (const sh of wb.getElementsByTagName('sheet')) {
    if (sh.getAttribute('state') === 'hidden' || sh.getAttribute('state') === 'veryHidden') continue;
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = 'xl/' + (relMap.get(rid) || '').replace(/^\/?xl\//, '');
    const doc = xml(target); if (!doc) continue;
    const rows = [];
    for (const row of doc.getElementsByTagName('row')) {
      const r = (+row.getAttribute('r') || rows.length + 1) - 1; const out = [];
      for (const c of row.children) {
        if (c.localName !== 'c') continue;
        const ref = c.getAttribute('r'); const ci = ref ? colNum(ref) : out.length;
        const t = c.getAttribute('t'); const vEl = [...c.children].find((x) => x.localName === 'v'); const v = vEl?.textContent;
        let val = null;
        if (t === 's') val = shared[+v] ?? null;
        else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
        else if (t === 'b') val = v === '1';
        else if (t === 'str') val = v ?? null;
        else if (t === 'e') val = null;
        else if (v != null && v !== '') { const num = +v; val = dateStyle[+c.getAttribute('s') || 0] && num > 0 && num < 2958466 ? new Date(serial(num)) : num; }
        out[ci] = val;
      }
      rows[r] = out;
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    // merged cells: repeat the value across the merged area so headers and groups read well
    for (const m of doc.getElementsByTagName('mergeCell')) {
      const [a, b] = (m.getAttribute('ref') || '').split(':'); if (!a || !b) continue;
      const r1 = +a.replace(/^[A-Z]+/, '') - 1, r2 = +b.replace(/^[A-Z]+/, '') - 1, c1 = colNum(a), c2 = colNum(b);
      const v = rows[r1]?.[c1]; if (v == null || r2 - r1 > 50) continue;
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) { rows[r] ||= []; if (rows[r][c] == null) rows[r][c] = v; }
    }
    sheets.push({ name: sh.getAttribute('name') || `Sheet ${sheets.length + 1}`, rows });
  }
  return sheets;
}

/* ------------------------------------------------------------- pasting */
/** Reads a pasted table: HTML from a web page or document, or tab/comma separated text. */
export function rowsFromPaste({ html, text }) {
  if (html && /<table/i.test(html)) {
    const doc = new DOMParser().parseFromString(html, 'text/html'); const t = doc.querySelector('table');
    if (t) {
      const rows = [];
      for (const tr of t.querySelectorAll('tr')) {
        const row = []; for (const cell of tr.children) { if (!/^(td|th)$/i.test(cell.tagName)) continue; const txt = cell.textContent.replace(/\s+/g, ' ').trim(); const span = Math.min(+cell.getAttribute('colspan') || 1, 20); for (let k = 0; k < span; k++) row.push(txt); }
        if (row.length) rows.push(row);
      }
      if (rows.length) return rows;
    }
  }
  const s = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!s.trim()) return [];
  const delim = s.includes('\t') ? '\t' : sniffDelimiter(s);
  return parseCSVRows(s, delim);
}

/* --------------------------------------------------------------- export */
export function toCSV(table, { delimiter = ',', bom = false } = {}) {
  const q = (s) => (s === '' ? '' : /[",\n\r;\t|]/.test(s) || s.trim() !== s ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [table.cols.map((c) => q(c.name)).join(delimiter)];
  for (let r = 0; r < table.n; r++) lines.push(table.cols.map((c) => q(plainValue(c.v[r], c))).join(delimiter));
  return (bom ? '\ufeff' : '') + lines.join('\r\n') + '\r\n';
}
export function toJSON(table, { pretty = true } = {}) {
  const out = new Array(table.n);
  for (let r = 0; r < table.n; r++) { const o = {}; for (const c of table.cols) { const v = c.v[r]; o[c.name] = v == null ? null : c.type === 'date' ? isoDateTime(v) : v; } out[r] = o; }
  return JSON.stringify(out, null, pretty ? 2 : 0);
}
/** Builds an Excel workbook (one sheet per table) with the Spreadsheets writer. */
export async function toXLSX(tables) {
  const { toXlsx } = await import('../sheets/xlsx.js');
  const { addr } = await import('../sheets/formula.js');
  const sheets = tables.map((t, si) => {
    const cells = {}; const colW = {};
    t.cols.forEach((c, ci) => {
      cells[addr(ci, 0)] = { v: c.name, st: { b: true, bg: '#e8eefc' } };
      let w = c.name.length;
      const st = c.type === 'date' ? { fmt: 'date' } : c.type === 'text' ? { fmt: 'text' } : c.fmt?.kind === 'percent' ? { fmt: 'percent', dec: c.fmt.dec ?? 0 } : c.fmt?.kind === 'currency' ? { fmt: 'currency', dec: c.fmt.dec ?? 2 } : null;
      for (let r = 0; r < t.n; r++) {
        const v = c.v[r]; if (v == null) continue;
        let s;
        if (c.type === 'date') s = String((v / 864e5) + 25569);
        else if (c.type === 'bool') s = v ? 'TRUE' : 'FALSE';
        else s = String(v);
        cells[addr(ci, r + 1)] = st ? { v: s, st } : { v: s };
        if (r < 200) w = Math.max(w, c.type === 'date' ? 12 : String(v).length);
      }
      colW[ci] = Math.min(60, Math.max(8, w + 2)) * 7;
    });
    return { id: 's' + si, name: String(t.name || `Sheet${si + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${si + 1}`, cells, colW, rowH: {}, charts: [], frozenRows: 1 };
  });
  return toXlsx({ sheets }, () => null);
}

/* ------------------------------------------------------- opening files */
export const DATA_ACCEPT = '.csv,.tsv,.tab,.txt,.json,.jsonl,.ndjson,.xlsx,.xlsm';
/**
 * Reads a dropped or picked file. Returns [{ name, table, note }] (an Excel file gives one table per sheet).
 */
export async function readDataFile(file) {
  const base = file.name.replace(/\.[^.]+$/, '') || 'Data';
  const ext = (/\.([^.]+)$/.exec(file.name)?.[1] || '').toLowerCase();
  if (ext === 'xlsx' || ext === 'xlsm') {
    const sheets = await readXlsx(file);
    const out = [];
    for (const s of sheets) { const r = tableFromRows(sheets.length > 1 ? s.name : base, s.rows, { header: 'auto' }); if (r.table.cols.length && r.table.n) out.push({ name: r.table.name, table: r.table, note: r.skipped ? `Skipped ${r.skipped} title row${r.skipped > 1 ? 's' : ''} above the table.` : '' }); }
    if (!out.length) throw new Error('The workbook has no data in it.');
    return out;
  }
  if (ext === 'xls') throw new Error('Old Excel files (.xls) cannot be read. Save it as .xlsx or .csv in your spreadsheet app, then open that.');
  const text = decodeText(await file.arrayBuffer());
  if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson' || /^\s*[[{]/.test(text.slice(0, 200))) {
    try { return [{ name: base, table: parseJSON(text, base), note: '' }]; } catch (e) { if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') throw e; }
  }
  const r = parseCSV(text, base, { delimiter: ext === 'tsv' || ext === 'tab' ? '\t' : undefined });
  if (!r.table.cols.length) throw new Error('There is no data in this file.');
  const notes = [];
  if (r.skipped) notes.push(`Skipped ${r.skipped} title row${r.skipped > 1 ? 's' : ''} above the table.`);
  if (r.decimal === ',') notes.push('Numbers use a comma as the decimal mark.');
  return [{ name: base, table: r.table, note: notes.join(' '), delimiter: r.delimiter }];
}
