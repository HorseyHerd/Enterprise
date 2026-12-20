// .xlsx (Office Open XML) export and import: values, formulas (with cached results), number formats,
// fonts, fills, alignment, column widths and frozen rows. Shared formulas are expanded on import.
import { zip, unzip, zipText } from '../../core/zip.js';
import { addr, parseAddr, isErr, shiftFormula } from './formula.js';
import { uid } from '../../core/dom.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex6 = (c) => { if (!c) return null; let m = /^#?([0-9a-f]{6})$/i.exec(c); if (m) return m[1].toUpperCase(); m = /^#?([0-9a-f]{3})$/i.exec(c); if (m) return m[1].split('').map((x) => x + x).join('').toUpperCase(); m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return m ? m.slice(1, 4).map((v) => (+v).toString(16).padStart(2, '0')).join('').toUpperCase() : null; };
const CURRENCY_SYM = { USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹', CNY: '¥', KRW: '₩', BRL: 'R$', CAD: '$', AUD: '$' };

function numFmtCode(st) {
  const dec = st.dec ?? null; const zeros = (n) => (n > 0 ? '.' + '0'.repeat(n) : '');
  switch (st.fmt) {
    case 'number': return '#,##0' + zeros(dec ?? 2);
    case 'currency': { const sym = CURRENCY_SYM[st.currency || 'USD'] || '$'; return `"${sym}"#,##0${zeros(dec ?? 2)};-"${sym}"#,##0${zeros(dec ?? 2)}`; }
    case 'percent': return '0' + zeros(dec ?? 0) + '%';
    case 'date': return 'mmm d, yyyy';
    case 'text': return '@';
    case 'custom': return st.pattern || null;
  }
  return dec != null ? '0' + zeros(dec) : null;
}

export async function toXlsx(book, valueOf) {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>']; const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const numFmts = []; const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const idx = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
  const styleCache = new Map();
  const styleFor = (st) => {
    if (!st || !Object.keys(st).length) return 0;
    const key = JSON.stringify(st); if (styleCache.has(key)) return styleCache.get(key);
    const color = hex6(st.color); const font = `<font>${st.b ? '<b/>' : ''}${st.i ? '<i/>' : ''}${st.u ? '<u/>' : ''}<sz val="11"/>${color ? `<color rgb="FF${color}"/>` : ''}<name val="Calibri"/></font>`;
    const fontId = idx(fonts, font); const bg = hex6(st.bg); const fillId = bg ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${bg}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const code = numFmtCode(st); let numFmtId = 0;
    if (code === '@') numFmtId = 49; else if (code) { let i = numFmts.indexOf(code); if (i < 0) { numFmts.push(code); i = numFmts.length - 1; } numFmtId = 164 + i; }
    const align = st.align && ['left', 'center', 'right'].includes(st.align) ? `<alignment horizontal="${st.align}"/>` : '';
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`;
    const id = idx(xfs, xf); styleCache.set(key, id); return id;
  };
  const sheetXml = book.sheets.map((s) => {
    const byRow = new Map();
    for (const [a, rec] of Object.entries(s.cells)) { const p = parseAddr(a); if (!p) continue; if (!byRow.has(p.r)) byRow.set(p.r, []); byRow.get(p.r).push([p.c, rec]); }
    const rows = [...byRow.keys()].sort((a, b) => a - b).map((r) => `<row r="${r + 1}"${s.rowH?.[r] ? ` ht="${(s.rowH[r] * 0.75).toFixed(2)}" customHeight="1"` : ''}>` + byRow.get(r).sort((a, b) => a[0] - b[0]).map(([c, rec]) => {
      const ref = addr(c, r); const si = styleFor(rec.st); const sAttr = si ? ` s="${si}"` : ''; const v = String(rec.v ?? '');
      if (v.startsWith('=') && v.length > 1) {
        const val = valueOf(s, c, r);
        if (typeof val === 'number' && isFinite(val)) return `<c r="${ref}"${sAttr}><f>${esc(v.slice(1))}</f><v>${val}</v></c>`;
        if (typeof val === 'boolean') return `<c r="${ref}"${sAttr} t="b"><f>${esc(v.slice(1))}</f><v>${val ? 1 : 0}</v></c>`;
        if (isErr(val)) return `<c r="${ref}"${sAttr} t="e"><f>${esc(v.slice(1))}</f><v>${esc(val.error)}</v></c>`;
        return `<c r="${ref}"${sAttr} t="str"><f>${esc(v.slice(1))}</f><v>${esc(val ?? '')}</v></c>`;
      }
      if (rec.st?.fmt !== 'text') {
        const n = Number(v); if (v.trim() !== '' && !isNaN(n)) return `<c r="${ref}"${sAttr}><v>${n}</v></c>`;
        if (/^(true|false)$/i.test(v)) return `<c r="${ref}"${sAttr} t="b"><v>${/^true$/i.test(v) ? 1 : 0}</v></c>`;
      }
      if (v === '' && !si) return '';
      return `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
    }).join('') + '</row>').join('');
    const cols = Object.keys(s.colW || {}).length ? '<cols>' + Object.entries(s.colW).sort((a, b) => a[0] - b[0]).map(([c, w]) => `<col min="${+c + 1}" max="${+c + 1}" width="${(w / 7).toFixed(2)}" customWidth="1"/>`).join('') + '</cols>' : '';
    const pane = s.frozenRows ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${s.frozenRows}" topLeftCell="A${s.frozenRows + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${pane}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData></worksheet>`;
  });
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.map((c, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(c)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${book.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${book.sheets.map((s, i) => `<sheet name="${esc(uniqueSheetName(book.sheets, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${book.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${book.sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: stylesXml },
    ...sheetXml.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
  ];
  return zip(files);
}
// Excel sheet names: max 31 chars, no []:*?/\ and unique.
function uniqueSheetName(sheets, i) {
  const clean = (n) => String(n || 'Sheet').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
  let name = clean(sheets[i].name); const before = sheets.slice(0, i).map((s) => clean(s.name).toLowerCase()); let k = 2;
  while (before.includes(name.toLowerCase())) name = clean(sheets[i].name).slice(0, 27) + ' (' + k++ + ')';
  return name;
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
function fmtFromCode(id, code) {
  if (id === 49 || code === '@') return { fmt: 'text' };
  if (BUILTIN_DATE.has(id) || (code && /(^|[^"\\])[dmy]{1,4}/i.test(code.replace(/"[^"]*"/g, '')) && !/0/.test(code.replace(/"[^"]*"/g, '')))) return { fmt: 'date' };
  if (id === 9) return { fmt: 'percent', dec: 0 }; if (id === 10) return { fmt: 'percent', dec: 2 };
  if (id === 1) return { dec: 0 }; if (id === 2) return { dec: 2 }; if (id === 3) return { fmt: 'number', dec: 0 }; if (id === 4) return { fmt: 'number', dec: 2 };
  if (id >= 5 && id <= 8) return { fmt: 'currency', dec: id >= 7 ? 2 : 0 };
  if (!code) return {};
  const first = code.split(';')[0]; const dec = (first.match(/\.(0+)/) || [, ''])[1].length;
  if (/%/.test(first)) return { fmt: 'percent', dec };
  const sym = (first.match(/"([$€£¥₹₩]|R\$)"|\[\$([^\]-]+)/) || [])[1] || (/[$€£¥₹₩]/.exec(first) || [])[0];
  if (sym) { const cur = Object.entries(CURRENCY_SYM).find(([, s]) => s === sym.replace(/-.*/, ''))?.[0] || 'USD'; return { fmt: 'currency', dec, currency: cur }; }
  if (/#,##0/.test(first)) return { fmt: 'number', dec };
  if (/^0(\.0+)?$/.test(first)) return { dec };
  return {};
}

export async function fromXlsx(file) {
  const files = await unzip(file); const dp = new DOMParser();
  const xml = (n) => (files.get(n) ? dp.parseFromString(zipText(files.get(n)), 'application/xml') : null);
  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const wb = xml('xl/workbook.xml'); if (!wb) throw new Error('Not an Excel workbook');
  const rels = xml('xl/_rels/workbook.xml.rels'); const relMap = new Map([...(rels?.getElementsByTagName('Relationship') || [])].map((r) => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const ssDoc = xml('xl/sharedStrings.xml'); const shared = ssDoc ? kids(ssDoc.documentElement, 'si').map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
  // Styles: xf index -> our cell style object.
  const xfStyle = [];
  const stylesDoc = xml('xl/styles.xml');
  if (stylesDoc) {
    const root = stylesDoc.documentElement; const one = (n) => kids(root, n)[0];
    const codes = new Map(kids(one('numFmts'), 'numFmt').map((n) => [+n.getAttribute('numFmtId'), n.getAttribute('formatCode')]));
    const fonts = kids(one('fonts'), 'font').map((f) => { const o = {}; const on = (n) => { const e = kids(f, n)[0]; return e && !/^(0|false|none)$/.test(e.getAttribute('val') || ''); }; if (on('b')) o.b = true; if (on('i')) o.i = true; if (on('u')) o.u = true; const rgb = kids(f, 'color')[0]?.getAttribute('rgb'); if (rgb && /^[0-9a-f]{8}$/i.test(rgb) && !/^FF000000$/i.test(rgb)) o.color = '#' + rgb.slice(2).toLowerCase(); return o; });
    const fills = kids(one('fills'), 'fill').map((f) => { const p = kids(f, 'patternFill')[0]; if (p?.getAttribute('patternType') !== 'solid') return null; const rgb = kids(p, 'fgColor')[0]?.getAttribute('rgb'); return rgb && /^[0-9a-f]{8}$/i.test(rgb) ? '#' + rgb.slice(2).toLowerCase() : null; });
    kids(one('cellXfs'), 'xf').forEach((xf, i) => {
      const st = { ...(fonts[+xf.getAttribute('fontId')] || {}) }; const bg = fills[+xf.getAttribute('fillId')]; if (bg) st.bg = bg;
      const nid = +xf.getAttribute('numFmtId') || 0; if (nid) Object.assign(st, fmtFromCode(nid, codes.get(nid)));
      const h = kids(xf, 'alignment')[0]?.getAttribute('horizontal'); if (h && ['left', 'center', 'right'].includes(h)) st.align = h;
      xfStyle[i] = Object.keys(st).length ? st : null;
    });
  }
  const book = { id: uid('book'), name: 'Imported', sheets: [], active: null };
  for (const sh of wb.getElementsByTagName('sheet')) {
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = 'xl/' + (relMap.get(rid) || '').replace(/^\/?xl\//, '');
    const doc = xml(target); const s = { id: uid('sh'), name: sh.getAttribute('name'), cells: {}, colW: {}, rowH: {}, charts: [], frozenRows: 0 };
    if (doc) {
      const sharedF = new Map(); // si -> {formula, c, r}
      for (const c of doc.getElementsByTagName('c')) {
        const ref = c.getAttribute('r'); const p = parseAddr(ref || ''); if (!p) continue;
        const t = c.getAttribute('t'); const fEl = kids(c, 'f')[0]; const v = kids(c, 'v')[0]?.textContent;
        let f = fEl?.textContent || '';
        if (fEl?.getAttribute('t') === 'shared') { const si = fEl.getAttribute('si'); if (f) sharedF.set(si, { f, c: p.c, r: p.r }); else if (sharedF.has(si)) { const m = sharedF.get(si); f = shiftFormula(m.f, p.c - m.c, p.r - m.r); } }
        let val = f ? '=' + f : t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagName('t')].map((x) => x.textContent).join('') : t === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : t === 'e' ? v ?? '' : v ?? '';
        const st = xfStyle[+c.getAttribute('s')];
        if (val === '' && !st) continue;
        const rec = { v: String(val) }; if (st) rec.st = { ...st }; s.cells[ref] = rec;
      }
      for (const col of doc.getElementsByTagName('col')) { const w = +col.getAttribute('width'); if (!w || col.getAttribute('customWidth') !== '1') continue; for (let k = +col.getAttribute('min'); k <= Math.min(+col.getAttribute('max'), 200); k++) s.colW[k - 1] = Math.round(w * 7); }
      for (const row of doc.getElementsByTagName('row')) { const ht = +row.getAttribute('ht'); if (ht && row.getAttribute('customHeight') === '1') s.rowH[+row.getAttribute('r') - 1] = Math.round(ht / 0.75); }
      const pane = doc.getElementsByTagName('pane')[0]; if (pane?.getAttribute('state') === 'frozen') s.frozenRows = +pane.getAttribute('ySplit') || 0;
    }
    book.sheets.push(s);
  }
  book.active = book.sheets[0]?.id; return book;
}
