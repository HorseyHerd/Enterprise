// Enterprise Data tables: a column store with typed values.
//   number: JS numbers   date: UTC milliseconds   text: strings   bool: true / false
// A missing value is null in every type. Columns also carry a display format and a role
// ('dim' for things you group by, 'measure' for numbers you add up or average).

export const TYPES = {
  number: { name: 'Number', icon: 'hash' },
  text: { name: 'Text', icon: 'type' },
  date: { name: 'Date', icon: 'calendar' },
  bool: { name: 'Yes/No', icon: 'toggle-left' },
};

const MISSING = new Set(['', 'na', 'n/a', '#n/a', 'null', 'none', 'nan', '-', '--', 'nil', 'undefined', '#null!', '#value!', '#div/0!', '#ref!', '#num!', '#name?']);
export const isMissingText = (s) => {
  if (s == null) return true;
  if (typeof s !== 'string') return false;
  const n = s.length; if (n === 0) return true;
  if (n > 16 && s.charCodeAt(0) > 32) return false; // the longest marker ('undefined') is 9 letters, with room for spaces around it
  const c = s.charCodeAt(0); if (c >= 48 && c <= 57) return false; // starts with a digit
  return MISSING.has(s.trim().toLowerCase());
};

/* ------------------------------------------------------------------ numbers */
const CUR_LEAD = /^([-+\u2212]?)\s*(US\$|A\$|C\$|NZ\$|HK\$|R\$|[$€£¥₹₩₽₺₪฿₫₴₦])\s*/;
const CUR_TAIL = /\s*([$€£¥₹₩₽₺₪฿₫₴₦]|kr|zł|Kč|Ft|CHF|USD|EUR|GBP|JPY|INR)$/i;
const PLAIN = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const SIMPLE_INT = /^-?\d{1,15}$/;
const FAST_DEC = /^-?\d{1,15}(?:\.(\d{1,12}))?$/;
const CUR1 = new Set(['$', '€', '£', '¥', '₹']);
/**
 * Reads a number the way people write it: 1,234.5  $1,234  12%  (45)  1 234,5 (with decimal ',').
 * Returns { v, pct, cur, dec } or null when the text is not a number.
 */
export function readNumber(raw, decimal = '.') {
  if (typeof raw === 'number') return Number.isFinite(raw) ? { v: raw, dec: decimalsOf(raw) } : null;
  let s = typeof raw === 'string' ? raw : String(raw);
  if (s.length && (s.charCodeAt(0) <= 32 || s.charCodeAt(s.length - 1) <= 32)) s = s.trim();
  if (!s) return null;
  let m = FAST_DEC.exec(s); if (m && (decimal !== ',' || !m[1])) return { v: +s, dec: m[1] ? m[1].length : 0 }; // (with decimal commas, 1.234 is a thousand)
  if (CUR1.has(s[0])) { const rest = s.slice(1); m = FAST_DEC.exec(rest); if (m && (decimal !== ',' || !m[1])) return { v: +rest, pct: false, cur: s[0], dec: m[1] ? m[1].length : 0 }; }
  let neg = false, pct = false, cur = null;
  if (s[0] === '(' && s[s.length - 1] === ')') { neg = true; s = s.slice(1, -1).trim(); }
  if (s.endsWith('%')) { pct = true; s = s.slice(0, -1).trim(); }
  m = CUR_LEAD.exec(s); if (m) { cur = m[2]; s = m[1] + s.slice(m[0].length); }
  if (!cur) { m = CUR_TAIL.exec(s); if (m) { cur = m[1]; s = s.slice(0, m.index); } }
  s = s.replace(/^\u2212/, '-').replace(/[\u00a0\u202f]/g, ' ');
  if (decimal === ',') {
    if (/^[-+]?\d{1,3}([. ']\d{3})+(,\d+)?$/.test(s)) s = s.replace(/[. ']/g, '');
    s = s.replace(',', '.');
  } else if (/^[-+]?\d{1,3}([, ']\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/[, ']/g, '');
  if (!PLAIN.test(s)) return null;
  let v = +s; if (!Number.isFinite(v)) return null;
  const dot = s.indexOf('.'); let dec = dot < 0 || /e/i.test(s) ? 0 : s.length - dot - 1;
  if (neg) v = -v;
  if (pct) { v /= 100; dec += 2; }
  return { v, pct, cur, dec };
}
const decimalsOf = (v) => { if (Number.isInteger(v)) return 0; const s = String(v); const i = s.indexOf('.'); return i < 0 || /e/.test(s) ? 0 : Math.min(10, s.length - i - 1); };

/* -------------------------------------------------------------------- dates */
const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const monthOf = (s) => { const k = s.toLowerCase().replace(/\.$/, ''); if (k in MONTHS) return MONTHS[k]; const k3 = k.slice(0, 3); return k.length >= 3 && k3 in MONTHS && ('january february march april may june july august september october november december'.split(' ')[MONTHS[k3]].startsWith(k)) ? MONTHS[k3] : -1; };
const TIME = '(?:[T ]+(\\d{1,2}):(\\d{2})(?::(\\d{2})(?:[.,](\\d{1,9}))?)?\\s*([ap]\\.?m\\.?)?\\s*(Z|UTC|GMT|[+-]\\d{2}(?::?\\d{2})?)?)?';
const RX_ISO = new RegExp(`^(\\d{4})-(\\d{1,2})-(\\d{1,2})${TIME}$`, 'i');
const RX_YMD = new RegExp(`^(\\d{4})[/.](\\d{1,2})[/.](\\d{1,2})${TIME}$`, 'i');
const RX_NUM = new RegExp(`^(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{2}|\\d{4})${TIME}$`, 'i');
const RX_MDY = new RegExp(`^([A-Za-z]{3,9}\\.?)\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})${TIME}$`, 'i');
const RX_DMY = new RegExp(`^(\\d{1,2})(?:st|nd|rd|th)?[\\s-]+([A-Za-z]{3,9}\\.?)[\\s,-]+(\\d{4})${TIME}$`, 'i');
const RX_MY = /^([A-Za-z]{3,9}\.?)[\s-]+(\d{4})$/;
const RX_YM = /^(\d{4})-(\d{2})$/;
const RX_YQ = /^(\d{4})[\s-]*Q([1-4])$/i;
const WEEKDAY = /^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\.?,?\s+/i;

const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysIn = (y, m) => (m === 1 && ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : DIM[m]);
function build(y, mo, d, hh, mi, ss, frac, ap, tz) {
  if (y < 100) y += y < 50 ? 2000 : 1900;
  if (mo < 0 || mo > 11 || d < 1 || d > daysIn(y, mo)) return null;
  let H = hh ? +hh : 0; const M = mi ? +mi : 0, S = ss ? +ss : 0;
  if (ap) { const pm = /^p/i.test(ap); if (H < 1 || H > 12) return null; H = (H % 12) + (pm ? 12 : 0); }
  if (H > 23 || M > 59 || S > 60) return null;
  const ms = frac ? Math.round(+('0.' + frac) * 1000) : 0;
  let t = Date.UTC(y, mo, d, H, M, S, ms);
  if (S === 60 && new Date(t).getUTCDate() !== d) return null; // a leap second that would roll into the next day
  if (tz && !/^(z|utc|gmt)$/i.test(tz)) { const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(tz); if (m) t -= (m[1] === '-' ? -1 : 1) * ((+m[2]) * 60 + (+(m[3] || 0))) * 60000; }
  return t;
}
/**
 * Reads a date: 2026-03-14, 2026-03-14 10:30, 3/14/2026, 14.03.2026, Mar 14 2026, 14 March 2026, March 2026,
 * 2026-03, 2026 Q1. order 'mdy' or 'dmy' decides 03/04/2026. Returns UTC milliseconds or null.
 */
// 2026-03-14, 2026-03-14 10:30 and 2026-03-14T10:30:05 without a regex (most files write dates this way)
const dg = (s, i) => { const c = s.charCodeAt(i) - 48; return c >= 0 && c <= 9 ? c : -100; };
function fastIso(s) {
  const n = s.length; if ((n !== 10 && n !== 16 && n !== 19) || s.charCodeAt(4) !== 45 || s.charCodeAt(7) !== 45) return undefined;
  const y = dg(s, 0) * 1000 + dg(s, 1) * 100 + dg(s, 2) * 10 + dg(s, 3), mo = dg(s, 5) * 10 + dg(s, 6) - 1, d = dg(s, 8) * 10 + dg(s, 9);
  if (y < 1000 || mo < -1 || d < 0) return undefined;
  let H = 0, M = 0, S = 0;
  if (n > 10) {
    const sep = s.charCodeAt(10); if ((sep !== 84 && sep !== 32) || s.charCodeAt(13) !== 58) return undefined;
    H = dg(s, 11) * 10 + dg(s, 12); M = dg(s, 14) * 10 + dg(s, 15); if (H < 0 || M < 0) return undefined;
    if (n === 19) { if (s.charCodeAt(16) !== 58) return undefined; S = dg(s, 17) * 10 + dg(s, 18); if (S < 0 || S === 60) return undefined; }
  }
  if (mo < 0 || mo > 11 || d < 1 || d > daysIn(y, mo) || H > 23 || M > 59 || S > 60) return null;
  return Date.UTC(y, mo, d, H, M, S);
}
export function readDate(raw, order = 'mdy') {
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.getTime();
  if (typeof raw === 'string') { const f = fastIso(raw); if (f !== undefined) return f; }
  let s = String(raw).trim(); if (s.length < 6 || s.length > 40) return null;
  s = s.replace(WEEKDAY, '');
  let m;
  if ((m = RX_ISO.exec(s)) || (m = RX_YMD.exec(s))) return build(+m[1], +m[2] - 1, +m[3], m[4], m[5], m[6], m[7], m[8], m[9]);
  if ((m = RX_NUM.exec(s))) {
    let a = +m[1], b = +m[2]; const y = +m[3];
    if (a > 12 && b <= 12) return build(y, b - 1, a, m[4], m[5], m[6], m[7], m[8], m[9]);
    if (b > 12 && a <= 12) return build(y, a - 1, b, m[4], m[5], m[6], m[7], m[8], m[9]);
    if (order === 'dmy') [a, b] = [b, a];
    return build(y, a - 1, b, m[4], m[5], m[6], m[7], m[8], m[9]);
  }
  if ((m = RX_MDY.exec(s))) { const mo = monthOf(m[1]); return mo < 0 ? null : build(+m[3], mo, +m[2], m[4], m[5], m[6], m[7], m[8], m[9]); }
  if ((m = RX_DMY.exec(s))) { const mo = monthOf(m[2]); return mo < 0 ? null : build(+m[3], mo, +m[1], m[4], m[5], m[6], m[7], m[8], m[9]); }
  if ((m = RX_MY.exec(s))) { const mo = monthOf(m[1]); return mo < 0 ? null : Date.UTC(+m[2], mo, 1); }
  if ((m = RX_YM.exec(s))) { const mo = +m[2] - 1; return mo < 0 || mo > 11 ? null : Date.UTC(+m[1], mo, 1); }
  if ((m = RX_YQ.exec(s))) return Date.UTC(+m[1], (+m[2] - 1) * 3, 1);
  return null;
}

/* --------------------------------------------------------------------- bool */
const TRUE_W = new Set(['true', 'yes', 'y', 't']), FALSE_W = new Set(['false', 'no', 'n', 'f']);
export function readBool(raw) {
  if (typeof raw === 'boolean') return raw;
  const k = String(raw).trim().toLowerCase();
  return TRUE_W.has(k) ? true : FALSE_W.has(k) ? false : null;
}

/* --------------------------------------------------------- type detection */
/** Guesses the date order from the values (any first part over 12 means day first). */
export function guessDateOrder(values) {
  let dmy = 0, mdy = 0;
  for (let i = 0; i < values.length && i < 5000; i++) {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/.exec(String(values[i] ?? '').trim()); if (!m) continue;
    if (+m[1] > 12) dmy++; else if (+m[2] > 12) mdy++;
  }
  if (dmy > mdy) return 'dmy'; if (mdy > dmy) return 'mdy';
  const lang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  return /^en-(US|PH)|^(fil)/i.test(lang) || lang === 'en' ? 'mdy' : 'dmy';
}

const ID_NAME = /(^|[\s_-])(id|ids|code|zip|zipcode|postal|postcode|phone|tel|sku|isbn|number|no|nr|key|ref|year|yr|fy)($|[\s_.#-])|^(id|year|zip)\w*$|#$/i;
/**
 * Works out a column's type from its raw values (strings, or numbers/booleans/Dates from JSON and Excel)
 * and converts them. A type is used when at most 2% of the filled values do not fit it; those few become
 * missing, with the original text kept in col.bad so nothing is lost.
 */
export function inferColumn(name, raw, { decimal = '.', dateOrder, forceType } = {}) {
  const n = raw.length;
  const sampleIdx = [];
  const step = Math.max(1, Math.floor(n / 4000));
  // rows spread over the whole file, each moved a little, so data that repeats in a pattern
  // (every other row, every 4th row…) is not always read at the same place in the pattern
  for (let j = 0, i = 0; i < n; j++, i = j * step + (step > 1 ? (j * 7919) % step : 0)) if (!isMissingText(raw[i])) sampleIdx.push(i);
  const sample = sampleIdx.map((i) => raw[i]);
  const order = dateOrder || guessDateOrder(sample);
  let type = forceType;
  if (!type) {
    if (!sample.length) type = 'text';
    else {
      let num = 0, date = 0, bool = 0;
      for (const v of sample) {
        if (typeof v === 'number') { num++; continue; }
        if (typeof v === 'boolean') { bool++; continue; }
        if (v instanceof Date) { date++; continue; }
        if (readNumber(v, decimal)) num++;
        else if (readDate(v, order) != null) date++;
        else if (readBool(v) != null) bool++;
      }
      const k = sample.length, ok = (c) => c >= k * 0.98;
      const ynOnly = sample.every((v) => typeof v === 'boolean' || /^(true|false|yes|no)$/i.test(String(v).trim()) || (/^[yn]$/i.test(String(v).trim())));
      if (ok(num)) type = 'number';
      else if (ok(date)) type = 'date';
      else if (ok(bool) && ynOnly) type = 'bool';
      else type = 'text';
    }
  }
  const col = { name, type, v: new Array(n) };
  const bad = {}; let badCount = 0;
  if (type === 'number') {
    let pct = 0, curs = {}, decMax = 0, decSum = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const r = raw[i];
      if (isMissingText(r)) { col.v[i] = null; continue; }
      const p = readNumber(r, decimal);
      if (!p) { col.v[i] = null; if (badCount < 2000) bad[i] = String(r); badCount++; continue; }
      col.v[i] = p.v; cnt++;
      if (p.pct) pct++; if (p.cur) curs[p.cur] = (curs[p.cur] || 0) + 1;
      if (p.dec > decMax) decMax = Math.min(p.dec, 6); decSum += p.dec;
    }
    const topCur = Object.entries(curs).sort((a, b) => b[1] - a[1])[0];
    if (pct > cnt * 0.5) col.fmt = { kind: 'percent', dec: Math.max(0, Math.min(decMax - 2, 2)) };
    else if (topCur && topCur[1] > cnt * 0.5) col.fmt = { kind: 'currency', cur: topCur[0], dec: decMax > 0 ? 2 : 0 };
    else col.fmt = { kind: 'number', dec: cnt ? Math.min(decMax, Math.max(0, Math.round(decSum / cnt + 0.49))) : 0 };
  } else if (type === 'date') {
    let hasTime = false;
    for (let i = 0; i < n; i++) {
      const r = raw[i];
      if (isMissingText(r)) { col.v[i] = null; continue; }
      const t = typeof r === 'number' ? r : readDate(r, order);
      if (t == null) { col.v[i] = null; if (badCount < 2000) bad[i] = String(r); badCount++; continue; }
      col.v[i] = t; if (!hasTime && t % 86400000 !== 0) hasTime = true;
    }
    col.fmt = { kind: hasTime ? 'datetime' : 'date' };
  } else if (type === 'bool') {
    for (let i = 0; i < n; i++) { const r = raw[i]; if (isMissingText(r)) { col.v[i] = null; continue; } const b = readBool(r); if (b == null) { col.v[i] = null; if (badCount < 2000) bad[i] = String(r); badCount++; } else col.v[i] = b; }
  } else {
    for (let i = 0; i < n; i++) { const r = raw[i]; col.v[i] = r == null || r === '' ? null : r instanceof Date ? isoDate(r.getTime()) : String(r); }
  }
  // the rows looked at said numbers (or dates), but far more values than that don't fit: keep the text
  if (!forceType && type !== 'text' && badCount > Math.max(50, n * 0.1)) return inferColumn(name, raw, { decimal, dateOrder: order, forceType: 'text' });
  if (badCount) { col.bad = bad; col.badCount = badCount; }
  col.role = guessRole(col);
  return col;
}

export function guessRole(col) {
  if (col.type !== 'number') return 'dim';
  if (ID_NAME.test(col.name)) {
    let ints = true; for (let i = 0; i < col.v.length && i < 3000; i++) { const x = col.v[i]; if (x != null && !Number.isInteger(x)) { ints = false; break; } }
    if (ints) return 'dim';
  }
  return 'measure';
}

/* ------------------------------------------------------------- table basics */
export function makeTable(name, cols) {
  const n = cols.length ? cols[0].v.length : 0;
  return { name: name || 'Table', cols, n };
}
export const colIndex = (t, name) => {
  if (name == null) return -1; let i = t.cols.findIndex((c) => c.name === name); if (i >= 0) return i;
  const low = String(name).toLowerCase(); i = t.cols.findIndex((c) => c.name.toLowerCase() === low); if (i >= 0) return i;
  const sq = (s) => s.toLowerCase().replace(/[\s_-]+/g, ''); const k = sq(String(name)); return t.cols.findIndex((c) => sq(c.name) === k);
};
export const colOf = (t, name) => { const i = colIndex(t, name); return i < 0 ? null : t.cols[i]; };
export const withValues = (col, v, extra) => { const c = { ...col, v }; delete c.bad; delete c.badCount; return extra ? Object.assign(c, extra) : c; };
/** A new table with only the given rows (an array of row numbers), in that order. */
export function pickRows(t, idx) {
  const cols = t.cols.map((c) => { const v = new Array(idx.length); const src = c.v; for (let i = 0; i < idx.length; i++) v[i] = src[idx[i]]; return withValues(c, v); });
  return { ...t, cols, n: idx.length };
}
export const uniqueName = (t, base) => { let name = base, k = 2; const has = (x) => t.cols.some((c) => c.name.toLowerCase() === x.toLowerCase()); while (has(name)) name = `${base} ${k++}`; return name; };
export const rowObject = (t, i) => { const o = {}; for (const c of t.cols) o[c.name] = c.v[i]; return o; };

/* --------------------------------------------------------------- formatting */
const nfCache = new Map();
const nf = (dec, opts = {}) => { const k = dec + JSON.stringify(opts); let f = nfCache.get(k); if (!f) { f = new Intl.NumberFormat(undefined, { minimumFractionDigits: opts.min ?? 0, maximumFractionDigits: dec, ...opts.intl }); nfCache.set(k, f); } return f; };
const dfDate = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const dfTime = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
export const isoDate = (t) => new Date(t).toISOString().slice(0, 10);
export const isoDateTime = (t) => { const s = new Date(t).toISOString(); return t % 86400000 === 0 ? s.slice(0, 10) : s.slice(0, 19).replace('T', ' '); };
export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Shows a value of a column for people. opts.short gives compact numbers (12.3K). */
export function fmt(v, col, opts = {}) {
  if (v == null) return opts.blank ?? '';
  const type = col?.type || (typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'bool' : 'text');
  if (type === 'number') return col?.role === 'dim' && (!col.fmt || col.fmt.kind === 'number') && Number.isInteger(v) && !opts.short ? String(v) : fmtNumber(v, col?.fmt, opts);
  if (type === 'date') return col?.fmt?.kind === 'datetime' ? dfTime.format(v) : dfDate.format(v);
  if (type === 'bool') return v ? 'Yes' : 'No';
  return String(v);
}
export function fmtNumber(v, f = {}, { short = false, dec } = {}) {
  if (v == null || Number.isNaN(v)) return '';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  const kind = f?.kind || 'number';
  if (kind === 'percent') { const d = dec ?? f.dec ?? 1; return (short ? compact(v * 100, d) : nf(d).format(v * 100)) + '%'; }
  const d = dec ?? f?.dec ?? autoDec(v);
  const body = short ? compact(v, d) : nf(d, kind === 'currency' && d > 0 ? { min: d } : {}).format(v);
  if (kind === 'currency') { const c = f.cur || '$'; const neg = body.startsWith('-') || body.startsWith('−'); const b = neg ? body.slice(1) : body; return (neg ? '−' : '') + (/^[A-Za-z]/.test(c) && c.length > 1 && !/\$$/.test(c) ? `${b} ${c}` : c + b); }
  return body;
}
const autoDec = (v) => { const a = Math.abs(v); return a === 0 || Number.isInteger(v) ? 0 : a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 2 : a >= 0.01 ? 3 : 4; };
export function compact(v, dec = 1) {
  const a = Math.abs(v);
  const [div, suf] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e4 ? [1e3, 'K'] : [1, ''];
  if (!suf) return nf(a >= 100 ? 0 : Math.min(dec, a >= 10 ? 1 : 2)).format(v);
  const x = v / div; return nf(Math.abs(x) >= 100 ? 0 : 1).format(x) + suf;
}
/** Plain text of a value for files (CSV, JSON, clipboard): ISO dates, no grouping. */
export function plainValue(v, col) {
  if (v == null) return '';
  if (col?.type === 'date') return isoDateTime(v);
  if (col?.type === 'bool') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

/** Turns any value into a column's type (used when the type of a column is changed). */
export function convertValue(v, from, to, opts = {}) {
  if (v == null) return null;
  if (from === to) return v;
  switch (to) {
    case 'text': return from === 'date' ? isoDateTime(v) : from === 'bool' ? (v ? 'Yes' : 'No') : String(v);
    case 'number': if (from === 'bool') return v ? 1 : 0; if (from === 'date') return v; { const p = readNumber(String(v), opts.decimal || '.'); return p ? p.v : null; }
    case 'date': if (from === 'number') { if (v > 59 && v < 2958466) return Math.round((v - 25569) * 864e5); return v > 1e11 ? v : null; } return readDate(String(v), opts.dateOrder || 'mdy');
    case 'bool': if (from === 'number') return v !== 0; return readBool(String(v));
  }
  return null;
}
