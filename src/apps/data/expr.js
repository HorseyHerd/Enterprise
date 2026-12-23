// The Enterprise Data formula language, used for calculated columns, custom filters and SQL.
//   [Unit Price] * [Quantity]        IF([Sales] > 1000, "Big", "Small")       YEAR([Order Date])
//   [Sales] / SUM([Sales])           DATEDIFF([Order Date], [Ship Date])      [Name] & " (" & [City] & ")"
// Formulas compile to plain functions, so they run fast over large tables. Missing values stay missing
// instead of turning into errors. In SQL mode, 'text' is a string, "name" a column and || joins text.
import { readNumber, readDate, isoDate, isoDateTime, MONTH_FULL, DAY_NAMES } from './table.js';

export class FormulaError extends Error { constructor(msg, pos) { super(msg); this.pos = pos; } }

/* ------------------------------------------------------------- tokenizer */
const KW = new Set(['AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'NULL', 'IS', 'IN', 'BETWEEN', 'LIKE', 'ILIKE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'CAST', 'AS', 'DISTINCT']);
export function tokenize(src, sql) {
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '-' && src[i + 1] === '-' && sql) { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    const start = i;
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(src.slice(i)); i += m[0].length;
      let v = +m[0];
      if (!sql && src[i] === '%') { v /= 100; i++; }
      out.push({ t: 'num', v, pos: start }); continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; let s = ''; i++;
      for (;;) {
        if (i >= n) throw new FormulaError(`A ${q === '"' ? 'quote (")' : q === "'" ? "quote (')" : 'backtick'} is not closed.`, start);
        if (src[i] === q) { if (src[i + 1] === q) { s += q; i += 2; continue; } i++; break; }
        if (src[i] === '\\' && !sql && src[i + 1] === q) { s += q; i += 2; continue; }
        s += src[i++];
      }
      if (sql && (q === '"' || q === '`')) out.push({ t: 'id', v: s, quoted: true, pos: start });
      else out.push({ t: 'str', v: s, pos: start });
      continue;
    }
    if (c === '[') {
      let s = ''; i++;
      for (;;) { if (i >= n) throw new FormulaError('A [ is not closed with ].', start); if (src[i] === ']') { if (src[i + 1] === ']') { s += ']'; i += 2; continue; } i++; break; } s += src[i++]; }
      out.push({ t: 'id', v: s.trim(), quoted: true, pos: start }); continue;
    }
    if (/[A-Za-z_\u00C0-\uFFFF]/.test(c)) {
      const m = /^[A-Za-z_\u00C0-\uFFFF][\w\u00C0-\uFFFF]*/.exec(src.slice(i)); i += m[0].length;
      const up = m[0].toUpperCase();
      if (KW.has(up)) out.push({ t: 'kw', v: up, raw: m[0], pos: start });
      else out.push({ t: 'id', v: m[0], pos: start });
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '<>', '!=', '==', '&&', '||'].includes(two)) { out.push({ t: 'op', v: two, pos: start }); i += 2; continue; }
    if ('+-*/^%&=<>(),!.;'.includes(c)) { out.push({ t: 'op', v: c, pos: start }); i++; continue; }
    throw new FormulaError(`“${c}” is not allowed here.`, start);
  }
  out.push({ t: 'eof', pos: n });
  return out;
}

/* ---------------------------------------------------------------- parser */
/** Parses a formula (or, with sql: true, an SQL expression) into a tree. */
export function parse(src, { sql = false } = {}) {
  const P = parser(tokenize(String(src ?? ''), sql), sql);
  const e = P.expr(); P.expectEnd(); return e;
}
/** The parser itself, also used by the SQL engine to read expressions inside a statement. */
export function parser(toks, sql) {
  let p = 0;
  const peek = (k = 0) => toks[p + k];
  const next = () => toks[p++];
  const isOp = (v, k = 0) => peek(k).t === 'op' && peek(k).v === v;
  const isKw = (v, k = 0) => peek(k).t === 'kw' && peek(k).v === v;
  const eat = (v) => { if (isOp(v) || isKw(v)) { p++; return true; } return false; };
  const expect = (v, what) => { if (!eat(v)) throw new FormulaError(`Expected ${what || `“${v}”`} ${describe(peek())}.`, peek().pos); };
  const describe = (t) => (t.t === 'eof' ? 'at the end' : `before “${t.v}”`);
  function expr() { return orExpr(); }
  function orExpr() { let a = andExpr(); while (isKw('OR') || (!sql && isOp('||'))) { next(); a = { k: 'bin', op: 'or', a, b: andExpr() }; } return a; }
  function andExpr() { let a = notExpr(); while (isKw('AND') || isOp('&&')) { next(); a = { k: 'bin', op: 'and', a, b: notExpr() }; } return a; }
  function notExpr() { if (isKw('NOT') || isOp('!')) { next(); return { k: 'un', op: 'not', a: notExpr() }; } return cmpExpr(); }
  function cmpExpr() {
    let a = catExpr();
    for (;;) {
      const t = peek();
      if (t.t === 'op' && ['=', '==', '!=', '<>', '<', '<=', '>', '>='].includes(t.v)) { next(); const op = t.v === '==' ? '=' : t.v === '<>' ? '!=' : t.v; a = { k: 'bin', op, a, b: catExpr() }; continue; }
      if (isKw('IS')) { next(); const not = eat('NOT'); expect('NULL', 'NULL'); a = { k: 'isnull', a, not }; continue; }
      const not = isKw('NOT') && (isKw('IN', 1) || isKw('BETWEEN', 1) || isKw('LIKE', 1) || isKw('ILIKE', 1)); if (not) next();
      if (isKw('IN')) { next(); expect('(', '“(” after IN'); if (sql && (peek().t === 'id' && /^select$/i.test(peek().v))) throw new FormulaError('IN (SELECT …) is not supported. Join the tables instead.', peek().pos); const list = [expr()]; while (eat(',')) list.push(expr()); expect(')'); a = { k: 'in', a, list, not }; continue; }
      if (isKw('BETWEEN')) { next(); const lo = catExpr(); expect('AND', 'AND in BETWEEN … AND …'); const hi = catExpr(); a = { k: 'between', a, lo, hi, not }; continue; }
      if (isKw('LIKE') || isKw('ILIKE')) { next(); a = { k: 'like', a, pat: catExpr(), not }; continue; }
      if (not) throw new FormulaError('Expected IN, BETWEEN or LIKE after NOT.', peek().pos);
      return a;
    }
  }
  function catExpr() { let a = addExpr(); while (isOp('&') || (sql && isOp('||'))) { next(); a = { k: 'bin', op: '&', a, b: addExpr() }; } return a; }
  function addExpr() { let a = mulExpr(); while (isOp('+') || isOp('-')) { const op = next().v; a = { k: 'bin', op, a, b: mulExpr() }; } return a; }
  function mulExpr() { let a = powExpr(); while (isOp('*') || isOp('/') || isOp('%')) { const op = next().v; a = { k: 'bin', op, a, b: powExpr() }; } return a; }
  function powExpr() { const a = unary(); if (isOp('^')) { next(); return { k: 'bin', op: '^', a, b: powExpr() }; } return a; }
  function unary() { if (isOp('-')) { next(); return { k: 'un', op: 'neg', a: unary() }; } if (isOp('+')) { next(); return unary(); } return primary(); }
  function primary() {
    const t = next();
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'kw') {
      if (t.v === 'TRUE' || t.v === 'FALSE') return { k: 'bool', v: t.v === 'TRUE' };
      if (t.v === 'NULL') return { k: 'null' };
      if (t.v === 'CASE') return caseExpr();
      if (t.v === 'CAST') { expect('('); const a = expr(); expect('AS', 'AS in CAST(… AS type)'); const ty = next(); expect(')'); return { k: 'cast', a, to: String(ty.v).toLowerCase() }; }
      if (t.v === 'NOT') { return { k: 'un', op: 'not', a: notExpr() }; }
      throw new FormulaError(`“${t.raw || t.v}” cannot be used here.`, t.pos);
    }
    if (t.t === 'op' && t.v === '(') { const e = expr(); expect(')', '“)”'); return e; }
    if (t.t === 'id') {
      if (!t.quoted && isOp('(')) { // function call
        next(); const fn = t.v.toUpperCase(); const args = []; let distinct = false, star = false;
        if (sql && isOp('*') && peek(1).t === 'op' && peek(1).v === ')') { next(); star = true; }
        else if (!isOp(')')) { if (eat('DISTINCT')) distinct = true; args.push(expr()); while (eat(',') || eat(';')) args.push(expr()); }
        expect(')', `“)” to close ${fn}(`);
        const node = { k: 'call', fn, args, distinct, star, pos: t.pos };
        if (sql && peek().t === 'id' && /^over$/i.test(peek().v)) throw new FormulaError('Window functions (OVER …) are not supported yet.', peek().pos);
        return node;
      }
      if (sql && isOp('.') && (peek(1).t === 'id' || (peek(1).t === 'op' && peek(1).v === '*'))) { next(); const c = next(); if (c.t === 'op') return { k: 'star', q: t.v }; return { k: 'col', name: c.v, q: t.v, pos: t.pos }; }
      return { k: 'col', name: t.v, pos: t.pos };
    }
    if (t.t === 'op' && t.v === '*' && sql) return { k: 'star' };
    throw new FormulaError(t.t === 'eof' ? 'The formula ends too early.' : `“${t.v}” is not expected here.`, t.pos);
  }
  function caseExpr() {
    let subject = null; if (!isKw('WHEN')) subject = expr();
    const whens = [];
    while (eat('WHEN')) { const c = expr(); expect('THEN', 'THEN'); whens.push([c, expr()]); }
    let els = null; if (eat('ELSE')) els = expr();
    expect('END', 'END to close CASE');
    if (!whens.length) throw new FormulaError('CASE needs at least one WHEN … THEN ….');
    return { k: 'case', subject, whens, else: els };
  }
  return {
    expr, peek, next, eat, expect, isOp, isKw, pos: () => p, setPos: (x) => { p = x; },
    expectEnd() { const t = peek(); if (t.t !== 'eof') throw new FormulaError(`“${t.v}” is not expected here. Is an operator or a comma missing?`, t.pos); },
  };
}

/* -------------------------------------------------------------- helpers */
const DAY = 864e5;
const num = (v) => (v == null ? null : typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 1 : 0) : (readNumber(String(v))?.v ?? null));
const str = (v, t) => (v == null ? '' : typeof v === 'string' ? v : t === 'date' ? isoDateTime(v) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v));
const truthy = (v) => (v == null ? false : typeof v === 'string' ? v.length > 0 && !/^(false|no|0)$/i.test(v) : !!v);
const toDate = (v, t) => { if (v == null) return null; if (typeof v === 'number') return t === 'number' && v < 2958466 && v > 59 && !Number.isInteger(v / DAY) ? Math.round((v - 25569) * DAY) : v; if (v instanceof Date) return v.getTime(); return readDate(String(v)); };
const ymd = (t) => { const d = new Date(t); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
const isoWeek = (t) => { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day + 3); const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - first) / DAY - 3 + ((first.getUTCDay() + 6) % 7)) / 7); };
const roundTo = (x, d = 0) => { const f = 10 ** d; return Math.round((x + Number.EPSILON * Math.sign(x)) * f) / f; };
function addUnits(t, n, unit) {
  const u = normUnit(unit); const d = new Date(t);
  switch (u) {
    case 'year': d.setUTCFullYear(d.getUTCFullYear() + n); break;
    case 'quarter': d.setUTCMonth(d.getUTCMonth() + 3 * n); break;
    case 'month': { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); break; }
    case 'week': return t + n * 7 * DAY;
    case 'hour': return t + n * 36e5;
    case 'minute': return t + n * 6e4;
    case 'second': return t + n * 1e3;
    default: return t + n * DAY;
  }
  return d.getTime();
}
function diffUnits(a, b, unit) {
  const u = normUnit(unit);
  if (u === 'year' || u === 'month' || u === 'quarter') {
    const [y1, m1, d1] = ymd(a), [y2, m2, d2] = ymd(b);
    let months = (y2 - y1) * 12 + (m2 - m1); if (months > 0 && d2 < d1) months--; else if (months < 0 && d2 > d1) months++;
    return u === 'year' ? Math.trunc(months / 12) : u === 'quarter' ? Math.trunc(months / 3) : months;
  }
  const ms = b - a;
  return Math.trunc(ms / (u === 'week' ? 7 * DAY : u === 'hour' ? 36e5 : u === 'minute' ? 6e4 : u === 'second' ? 1e3 : DAY));
}
const normUnit = (u) => {
  const s = String(u ?? 'day').toLowerCase().replace(/s$/, '');
  return { y: 'year', yr: 'year', yyyy: 'year', q: 'quarter', qtr: 'quarter', m: 'month', mon: 'month', mm: 'month', w: 'week', wk: 'week', d: 'day', dd: 'day', h: 'hour', hr: 'hour', hh: 'hour', mi: 'minute', min: 'minute', n: 'minute', s: 'second', sec: 'second', ss: 'second' }[s] || s;
};
function startOf(t, unit) {
  const d = new Date(t); const u = normUnit(unit);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  switch (u) {
    case 'year': return Date.UTC(y, 0, 1);
    case 'quarter': return Date.UTC(y, m - (m % 3), 1);
    case 'month': return Date.UTC(y, m, 1);
    case 'week': { const s = Date.UTC(y, m, d.getUTCDate()); return s - ((d.getUTCDay() + 6) % 7) * DAY; }
    case 'hour': return t - (t % 36e5);
    case 'minute': return t - (t % 6e4);
    default: return Date.UTC(y, m, d.getUTCDate());
  }
}
function likeRegex(pat, ci) {
  let re = ''; for (const ch of String(pat)) re += ch === '%' ? '.*' : ch === '_' ? '.' : ch === '*' ? '.*' : ch === '?' ? '.' : ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  return new RegExp('^' + re + '$', ci ? 'is' : 's');
}
const reCache = new Map();
const cachedRe = (p, flags = '') => { const k = flags + '\u0001' + p; let r = reCache.get(k); if (!r) { try { r = new RegExp(p, flags); } catch (e) { throw new FormulaError('That pattern is not valid: ' + e.message); } if (reCache.size > 200) reCache.clear(); reCache.set(k, r); } return r; };
function networkDays(a, b) {
  if (a > b) return -networkDays(b, a);
  const days = Math.floor((startOf(b, 'day') - startOf(a, 'day')) / DAY) + 1;
  const full = Math.floor(days / 7); let count = full * 5; const startDow = new Date(a).getUTCDay();
  for (let i = 0; i < days % 7; i++) { const dow = (startDow + i) % 7; if (dow !== 0 && dow !== 6) count++; }
  return count;
}
function textOf(v, t, f) {
  if (v == null) return null;
  if (f == null || f === '') return str(v, t);
  const F = String(f);
  if (t === 'date' || (typeof v === 'number' && /[ymdh]/i.test(F) && !/[#0]/.test(F))) {
    const d = new Date(v); const pad = (x, k = 2) => String(x).padStart(k, '0');
    return F.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|nn|ss|am\/pm/gi, (tok) => {
      const T = tok.toLowerCase();
      switch (T) {
        case 'yyyy': return d.getUTCFullYear(); case 'yy': return pad(d.getUTCFullYear() % 100);
        case 'mmmm': return MONTH_FULL[d.getUTCMonth()]; case 'mmm': return MONTH_FULL[d.getUTCMonth()].slice(0, 3);
        case 'mm': return pad(d.getUTCMonth() + 1); case 'm': return d.getUTCMonth() + 1;
        case 'dddd': return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()]; case 'ddd': return DAY_NAMES[d.getUTCDay()];
        case 'dd': return pad(d.getUTCDate()); case 'd': return d.getUTCDate();
        case 'hh': return pad(d.getUTCHours()); case 'h': return d.getUTCHours(); case 'nn': return pad(d.getUTCMinutes()); case 'ss': return pad(d.getUTCSeconds());
        case 'am/pm': return d.getUTCHours() < 12 ? 'AM' : 'PM';
      }
      return tok;
    });
  }
  const n = num(v); if (n == null) return str(v, t);
  const m = /^([^#0]*)([#,0]*)(?:\.(0+|#+))?(%?)(.*)$/.exec(F);
  if (!m) return str(v, t);
  const fixed = m[3] && m[3][0] === '0'; const dec = m[3] ? m[3].length : 0; const pct = m[4] === '%';
  const body = new Intl.NumberFormat('en-US', { minimumFractionDigits: fixed ? dec : 0, maximumFractionDigits: dec, useGrouping: m[2].includes(',') }).format(pct ? n * 100 : n);
  return m[1] + body + m[4] + m[5];
}

/* ------------------------------------------------------------ functions */
// ret: a type, or 'arg0' (the type of the first argument), or 'common' (the type the value arguments share)
const F = {};
const def = (names, min, max, ret, fn, opts = {}) => { for (const nm of names.split(' ')) F[nm] = { min, max, ret, fn, ...opts }; };
// math (missing in, missing out)
def('ABS', 1, 1, 'number', (x) => Math.abs(x), { nums: true });
def('ROUND', 1, 2, 'number', (x, d = 0) => roundTo(x, d), { nums: true });
def('ROUNDUP', 1, 2, 'number', (x, d = 0) => { const f = 10 ** d; return Math.sign(x) * Math.ceil(Math.abs(x) * f - 1e-9) / f; }, { nums: true });
def('ROUNDDOWN TRUNC', 1, 2, 'number', (x, d = 0) => { const f = 10 ** d; return Math.trunc(x * f) / f; }, { nums: true });
def('CEILING CEIL', 1, 2, 'number', (x, s = 1) => (s ? Math.ceil(x / s - 1e-9) * s : 0), { nums: true });
def('FLOOR', 1, 2, 'number', (x, s = 1) => (s ? Math.floor(x / s + 1e-9) * s : 0), { nums: true });
def('INT', 1, 1, 'number', (x) => Math.floor(x), { nums: true });
def('SQRT', 1, 1, 'number', (x) => (x < 0 ? null : Math.sqrt(x)), { nums: true });
def('POWER POW', 2, 2, 'number', (x, y) => { const r = x ** y; return Number.isFinite(r) ? r : null; }, { nums: true });
def('EXP', 1, 1, 'number', (x) => Math.exp(x), { nums: true });
def('LN', 1, 1, 'number', (x) => (x > 0 ? Math.log(x) : null), { nums: true });
def('LOG', 1, 2, 'number', (x, b = 10) => (x > 0 && b > 0 && b !== 1 ? Math.log(x) / Math.log(b) : null), { nums: true });
def('LOG10', 1, 1, 'number', (x) => (x > 0 ? Math.log10(x) : null), { nums: true });
def('MOD', 2, 2, 'number', (x, y) => (y === 0 ? null : x - y * Math.floor(x / y)), { nums: true });
def('SIGN', 1, 1, 'number', (x) => Math.sign(x), { nums: true });
def('PI', 0, 0, 'number', () => Math.PI);
def('DIVIDE', 2, 3, 'number', (a, b, alt = null) => (a == null || b == null ? alt : b === 0 ? alt : a / b), { nullable: true, nums: true });
def('GREATEST', 1, 99, 'common', (...a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((m, x) => (x > m ? x : m)) : null; }, { nullable: true });
def('LEAST', 1, 99, 'common', (...a) => { const v = a.filter((x) => x != null); return v.length ? v.reduce((m, x) => (x < m ? x : m)) : null; }, { nullable: true });
// text
def('UPPER UCASE', 1, 1, 'text', (s) => s.toUpperCase(), { strs: true });
def('LOWER LCASE', 1, 1, 'text', (s) => s.toLowerCase(), { strs: true });
def('PROPER TITLE', 1, 1, 'text', (s) => s.toLowerCase().replace(/(^|[^\p{L}'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()), { strs: true });
def('TRIM', 1, 1, 'text', (s) => s.replace(/\s+/g, ' ').trim(), { strs: true });
def('LEN LENGTH', 1, 1, 'number', (s) => [...s].length, { strs: true });
def('LEFT', 1, 2, 'text', (s, n = 1) => [...s].slice(0, Math.max(0, num(n) ?? 1)).join(''), { strs: [0] });
def('RIGHT', 1, 2, 'text', (s, n = 1) => { const a = [...s]; const k = Math.max(0, num(n) ?? 1); return k ? a.slice(-k).join('') : ''; }, { strs: [0] });
def('MID SUBSTR SUBSTRING', 2, 3, 'text', (s, start, n) => { const a = [...s]; const st = Math.max(1, num(start) ?? 1) - 1; return a.slice(st, n == null ? undefined : st + Math.max(0, num(n))).join(''); }, { strs: [0] });
def('CONCAT CONCATENATE', 1, 99, 'text', (...a) => a.map((x) => str(x)).join(''), { nullable: true, strArgs: true });
def('REPLACE SUBSTITUTE', 3, 3, 'text', (s, a, b) => (a === '' ? s : s.split(a).join(b)), { strs: true });
def('FIND', 2, 3, 'number', (part, s, start = 1) => s.indexOf(part, Math.max(0, num(start) - 1)) + 1, { strs: [0, 1] });
def('SEARCH', 2, 3, 'number', (part, s, start = 1) => s.toLowerCase().indexOf(part.toLowerCase(), Math.max(0, num(start) - 1)) + 1, { strs: [0, 1] });
def('CONTAINS', 2, 2, 'bool', (s, part) => s.toLowerCase().includes(part.toLowerCase()), { strs: true });
def('STARTSWITH', 2, 2, 'bool', (s, part) => s.toLowerCase().startsWith(part.toLowerCase()), { strs: true });
def('ENDSWITH', 2, 2, 'bool', (s, part) => s.toLowerCase().endsWith(part.toLowerCase()), { strs: true });
def('SPLIT SPLIT_PART', 2, 3, 'text', (s, sep, k = 1) => { const parts = sep === '' ? [...s] : s.split(sep); let i = num(k) ?? 1; if (i < 0) i = parts.length + i + 1; const v = parts[i - 1]; return v == null ? null : v.trim(); }, { strs: [0, 1] });
def('TEXTBEFORE', 2, 2, 'text', (s, sep) => { const i = s.indexOf(sep); return i < 0 ? null : s.slice(0, i); }, { strs: true });
def('TEXTAFTER', 2, 2, 'text', (s, sep) => { const i = s.indexOf(sep); return i < 0 ? null : s.slice(i + sep.length); }, { strs: true });
def('REPT REPEAT', 2, 2, 'text', (s, k) => s.repeat(Math.max(0, Math.min(1000, num(k) ?? 0))), { strs: [0] });
def('REGEXMATCH', 2, 2, 'bool', (s, p) => cachedRe(p, 'i').test(s), { strs: true });
def('REGEXEXTRACT', 2, 2, 'text', (s, p) => { const m = cachedRe(p, 'i').exec(s); return m ? (m[1] ?? m[0]) : null; }, { strs: true });
def('REGEXREPLACE', 3, 3, 'text', (s, p, r) => s.replace(cachedRe(p, 'gi'), r), { strs: true });
def('TEXT TO_CHAR', 1, 2, 'text', null, { special: 'text' });
def('VALUE NUMBER TO_NUMBER', 1, 1, 'number', (v) => num(v), { nullable: true });
def('DATEVALUE TO_DATE', 1, 1, 'date', (v) => (typeof v === 'number' ? v : readDate(String(v))), {});
// logic
def('IF IIF', 2, 3, 'branches', null, { special: 'if' });
def('IFS', 2, 99, 'branches', null, { special: 'ifs' });
def('SWITCH', 3, 99, 'branches', null, { special: 'switch' });
def('AND', 1, 99, 'bool', (...a) => a.every(truthy), { nullable: true });
def('OR', 1, 99, 'bool', (...a) => a.some(truthy), { nullable: true });
def('XOR', 1, 99, 'bool', (...a) => a.filter(truthy).length % 2 === 1, { nullable: true });
def('NOT', 1, 1, 'bool', (a) => !truthy(a), { nullable: true });
def('ISBLANK ISNULL ISEMPTY ISMISSING', 1, 1, 'bool', (a) => a == null || a === '', { nullable: true });
def('ISNUMBER', 1, 1, 'bool', (a) => typeof a === 'number' && Number.isFinite(a), { nullable: true });
def('ISTEXT', 1, 1, 'bool', (a) => typeof a === 'string', { nullable: true });
def('COALESCE IFNULL IFBLANK IFERROR NVL IFMISSING', 1, 99, 'common', (...a) => { for (const x of a) if (x != null && x !== '') return x; return null; }, { nullable: true });
def('NULLIF', 2, 2, 'arg0', (a, b) => (a === b ? null : a), { nullable: true });
def('BETWEEN', 3, 3, 'bool', (x, lo, hi) => (x == null ? false : x >= lo && x <= hi), { nullable: true, coerce: 'arg0' });
def('ISIN INLIST', 2, 99, 'bool', (x, ...list) => list.some((v) => v === x || (typeof v === 'string' && typeof x === 'string' && v.toLowerCase() === x.toLowerCase())), { nullable: true, coerce: 'arg0' });
// dates
def('TODAY', 0, 0, 'date', null, { special: 'today' });
def('NOW', 0, 0, 'date', null, { special: 'now' });
def('DATE MAKEDATE', 3, 3, 'date', (y, m, d) => Date.UTC(y, m - 1, d), { nums: true });
def('DATETIME', 3, 6, 'date', (y, m, d, h = 0, mi = 0, s = 0) => Date.UTC(y, m - 1, d, h, mi, s), { nums: true });
def('YEAR', 1, 1, 'number', (t) => new Date(t).getUTCFullYear(), { dates: true });
def('MONTH', 1, 1, 'number', (t) => new Date(t).getUTCMonth() + 1, { dates: true });
def('DAY', 1, 1, 'number', (t) => new Date(t).getUTCDate(), { dates: true });
def('HOUR', 1, 1, 'number', (t) => new Date(t).getUTCHours(), { dates: true });
def('MINUTE', 1, 1, 'number', (t) => new Date(t).getUTCMinutes(), { dates: true });
def('SECOND', 1, 1, 'number', (t) => new Date(t).getUTCSeconds(), { dates: true });
def('QUARTER', 1, 1, 'number', (t) => Math.floor(new Date(t).getUTCMonth() / 3) + 1, { dates: true });
def('WEEKDAY DAYOFWEEK', 1, 1, 'number', (t) => new Date(t).getUTCDay() + 1, { dates: true });
def('WEEKNUM WEEK ISOWEEK', 1, 1, 'number', (t) => isoWeek(t), { dates: true });
def('MONTHNAME', 1, 1, 'text', (t) => MONTH_FULL[new Date(t).getUTCMonth()], { dates: true });
def('DAYNAME', 1, 1, 'text', (t) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(t).getUTCDay()], { dates: true });
def('YEARMONTH', 1, 1, 'text', (t) => isoDate(t).slice(0, 7), { dates: true });
def('DATEDIFF', 2, 3, 'number', (a, b, u) => diffUnits(a, b, u), { dates: [0, 1] });
def('DATEADD', 2, 3, 'date', (t, n, u) => (num(n) == null ? null : addUnits(t, num(n), u)), { dates: [0] });
def('EOMONTH', 1, 2, 'date', (t, n = 0) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + (num(n) || 0) + 1, 0); }, { dates: [0] });
def('STARTOF DATETRUNC DATE_TRUNC', 2, 2, 'date', null, { special: 'startof' });
def('STARTOFMONTH', 1, 1, 'date', (t) => startOf(t, 'month'), { dates: true });
def('STARTOFWEEK', 1, 1, 'date', (t) => startOf(t, 'week'), { dates: true });
def('STARTOFYEAR', 1, 1, 'date', (t) => startOf(t, 'year'), { dates: true });
def('AGE', 1, 2, 'number', null, { special: 'age' });
def('NETWORKDAYS WORKDAYS', 2, 2, 'number', (a, b) => networkDays(a, b), { dates: true });

/** Functions that add up a whole column (or a group in SQL). */
export const AGGS = {
  SUM: 'sum', TOTAL: 'sum', AVG: 'avg', AVERAGE: 'avg', MEAN: 'avg', MEDIAN: 'median', COUNT: 'count', COUNTA: 'count', COUNTD: 'countd', DISTINCTCOUNT: 'countd', COUNT_DISTINCT: 'countd',
  MIN: 'min', MAX: 'max', STDEV: 'stdev', STDDEV: 'stdev', STDEV_S: 'stdev', VAR: 'var', VARIANCE: 'var', FIRST: 'first', LAST: 'last', MODE: 'mode',
  STRING_AGG: 'concat', GROUP_CONCAT: 'concat', LISTAGG: 'concat', PERCENTILE: 'pct', QUANTILE: 'pct',
};
/** Functions that look at the rows around each row (formula mode only). */
const WINDOW = new Set(['RANK', 'PERCENTRANK', 'RUNNINGSUM', 'CUMSUM', 'RUNNING_SUM', 'PREVIOUS', 'LAG', 'NEXT', 'LEAD', 'ROWNUMBER', 'ROW', 'ROW_NUMBER', 'MOVINGAVG', 'MOVING_AVG', 'RUNNINGAVG', 'PERCENTOFTOTAL', 'PCTOFTOTAL', 'CHANGE', 'PCTCHANGE']);
export const FUNCTION_NAMES = [...new Set([...Object.keys(F), ...Object.keys(AGGS), ...WINDOW])].sort();

/** Computes an aggregate over a list of values. */
export function aggregateValues(fn, vals, extra) {
  switch (fn) {
    case 'count': { let c = 0; for (const v of vals) if (v != null && v !== '') c++; return c; }
    case 'countd': { const s = new Set(); for (const v of vals) if (v != null && v !== '') s.add(typeof v === 'string' ? v.toLowerCase() : v); return s.size; }
    case 'first': for (const v of vals) if (v != null) return v; return null;
    case 'last': for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null) return vals[i]; return null;
    case 'concat': { const sep = extra ?? ', '; const out = []; const seen = new Set(); for (const v of vals) if (v != null && v !== '' && !seen.has(v)) { seen.add(v); out.push(str(v)); } return out.length ? out.join(sep) : null; }
    case 'mode': { const m = new Map(); let best = null, bc = 0; for (const v of vals) { if (v == null) continue; const c = (m.get(v) || 0) + 1; m.set(v, c); if (c > bc) { bc = c; best = v; } } return best; }
    case 'min': { let r = null; for (const v of vals) if (v != null && (r == null || v < r)) r = v; return r; }
    case 'max': { let r = null; for (const v of vals) if (v != null && (r == null || v > r)) r = v; return r; }
  }
  const xs = []; for (const v of vals) { const x = num(v); if (x != null && Number.isFinite(x)) xs.push(x); }
  if (!xs.length) return fn === 'sum' ? 0 : null;
  switch (fn) {
    case 'sum': { let s = 0; for (const x of xs) s += x; return s; }
    case 'avg': { let s = 0; for (const x of xs) s += x; return s / xs.length; }
    case 'median': return quantileOf(xs, 0.5);
    case 'pct': return quantileOf(xs, Math.min(1, Math.max(0, (extra ?? 50) > 1 ? (extra ?? 50) / 100 : extra ?? 0.5)));
    case 'stdev': case 'var': {
      if (xs.length < 2) return null; let m = 0; for (const x of xs) m += x; m /= xs.length; let s = 0; for (const x of xs) s += (x - m) ** 2; const v = s / (xs.length - 1); return fn === 'var' ? v : Math.sqrt(v);
    }
  }
  return null;
}
export function quantileOf(xs, p) { const a = Float64Array.from(xs).sort(); if (!a.length) return null; const i = (a.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); }

/* ------------------------------------------------------------- compiler */
const T_NUM = 'number', T_TXT = 'text', T_DATE = 'date', T_BOOL = 'bool', T_ANY = 'any';
const isNumType = (t) => t === T_NUM;
/**
 * Compiles a parsed formula. env.col(name, qualifier) gives { get(row), type } for a column, env.rows is the
 * number of rows (for whole-column functions) and env.agg(node, compileFn) handles aggregates in SQL groups.
 * Returns { fn(row), type, refs } where refs are the column names used.
 */
export function compile(ast, env) {
  const refs = new Set(); const now = env.now ?? Date.now();
  const C = (n) => {
    switch (n.k) {
      case 'num': return { f: () => n.v, t: T_NUM, c: true, v: n.v };
      case 'str': return { f: () => n.v, t: T_TXT, c: true, v: n.v };
      case 'bool': return { f: () => n.v, t: T_BOOL, c: true, v: n.v };
      case 'null': return { f: () => null, t: T_ANY, c: true, v: null };
      case 'col': { const c = env.col(n.name, n.q); refs.add(c.name || n.name); return { f: c.get, t: c.type || T_ANY }; }
      case 'star': throw new FormulaError('* can only be used in SELECT * or COUNT(*).');
      case 'un': {
        const a = C(n.a);
        if (n.op === 'neg') { const f = a.f; return { f: (r) => { const x = num(f(r)); return x == null ? null : -x; }, t: T_NUM }; }
        const f = a.f; return { f: (r) => !truthy(f(r)), t: T_BOOL };
      }
      case 'bin': return binary(n);
      case 'isnull': { const f = C(n.a).f; return n.not ? { f: (r) => { const v = f(r); return v != null && v !== ''; }, t: T_BOOL } : { f: (r) => { const v = f(r); return v == null || v === ''; }, t: T_BOOL }; }
      case 'in': {
        const a = C(n.a); const list = n.list.map((x) => coerceTo(C(x), a.t));
        const allConst = list.every((x) => x.c);
        if (allConst) {
          const set = new Set(list.map((x) => normKey(x.v))); const f = a.f;
          return { f: (r) => { const v = f(r); if (v == null) return false; const has = set.has(normKey(v)); return n.not ? !has : has; }, t: T_BOOL };
        }
        const f = a.f; return { f: (r) => { const v = f(r); if (v == null) return false; const k = normKey(v); const has = list.some((x) => normKey(x.f(r)) === k); return n.not ? !has : has; }, t: T_BOOL };
      }
      case 'between': {
        const a = C(n.a); const lo = coerceTo(C(n.lo), a.t).f, hi = coerceTo(C(n.hi), a.t).f; const f = a.f;
        return { f: (r) => { const v = f(r); if (v == null) return false; const L = lo(r), H = hi(r); const ok = L != null && H != null && v >= L && v <= H; return n.not ? !ok : ok; }, t: T_BOOL };
      }
      case 'like': {
        const a = C(n.a).f; const p = C(n.pat);
        if (p.c) { const re = likeRegex(p.v, true); return { f: (r) => { const v = a(r); if (v == null) return false; const ok = re.test(str(v)); return n.not ? !ok : ok; }, t: T_BOOL }; }
        return { f: (r) => { const v = a(r), q = p.f(r); if (v == null || q == null) return false; const ok = likeRegex(q, true).test(str(v)); return n.not ? !ok : ok; }, t: T_BOOL };
      }
      case 'cast': {
        const a = C(n.a); const to = /^(int|integer|bigint|smallint|float|double|real|decimal|numeric|number)/.test(n.to) ? T_NUM : /^(date|datetime|timestamp)/.test(n.to) ? T_DATE : /^(bool|boolean)/.test(n.to) ? T_BOOL : T_TXT;
        const isInt = /^(int|integer|bigint|smallint)/.test(n.to);
        const conv = coerceTo(a, to, true); if (isInt) { const f = conv.f; return { f: (r) => { const v = f(r); return v == null ? null : Math.trunc(v); }, t: T_NUM }; }
        return conv;
      }
      case 'case': {
        const subj = n.subject ? C(n.subject) : null;
        const whens = n.whens.map(([c, v]) => [subj ? coerceTo(C(c), subj.t) : C(c), C(v)]);
        const els = n.else ? C(n.else) : { f: () => null, t: T_ANY };
        const t = common([...whens.map((w) => w[1].t), els.t]);
        const vals = whens.map((w) => coerceTo(w[1], t).f); const ef = coerceTo(els, t).f;
        if (subj) { const sf = subj.f; return { f: (r) => { const s = normKey(sf(r)); for (let i = 0; i < whens.length; i++) if (normKey(whens[i][0].f(r)) === s) return vals[i](r); return ef(r); }, t }; }
        return { f: (r) => { for (let i = 0; i < whens.length; i++) if (truthy(whens[i][0].f(r))) return vals[i](r); return ef(r); }, t };
      }
      case 'call': return call(n);
    }
    throw new FormulaError('Something in this formula could not be understood.');
  };
  const normKey = (v) => (typeof v === 'string' ? v.toLowerCase() : v);
  function coerceTo(x, t, force = false) {
    if (t === T_ANY || x.t === t) return x;
    if (x.c) { const v = convertConst(x.v, t); return { f: () => v, t, c: true, v }; }
    if (!force && x.t === T_ANY) return x;
    const f = x.f; const from = x.t;
    if (t === T_NUM) return { f: (r) => num(f(r)), t };
    if (t === T_DATE) return { f: (r) => toDate(f(r), from), t };
    if (t === T_TXT) return { f: (r) => { const v = f(r); return v == null ? null : str(v, from); }, t };
    if (t === T_BOOL) return { f: (r) => { const v = f(r); return v == null ? null : truthy(v); }, t };
    return x;
  }
  const convertConst = (v, t) => (v == null ? null : t === T_NUM ? num(v) : t === T_DATE ? toDate(v, typeof v === 'number' ? T_NUM : T_TXT) : t === T_TXT ? str(v) : t === T_BOOL ? truthy(v) : v);
  const common = (ts) => { const k = ts.filter((t) => t !== T_ANY); if (!k.length) return T_ANY; return k.every((t) => t === k[0]) ? k[0] : k.every((t) => t === T_NUM || t === T_BOOL) ? T_NUM : T_TXT; };
  function binary(n) {
    const op = n.op;
    if (op === 'and' || op === 'or') { const a = C(n.a).f, b = C(n.b).f; return op === 'and' ? { f: (r) => truthy(a(r)) && truthy(b(r)), t: T_BOOL } : { f: (r) => truthy(a(r)) || truthy(b(r)), t: T_BOOL }; }
    let A = C(n.a), B = C(n.b);
    if (op === '&') { const a = A.f, b = B.f, ta = A.t, tb = B.t; return { f: (r) => str(a(r), ta) + str(b(r), tb), t: T_TXT }; }
    if (['=', '!=', '<', '<=', '>', '>='].includes(op)) {
      // compare in the type of the typed side, so [Date] > "2026-01-01" and [Code] = 7 work
      let t = A.t !== T_ANY ? A.t : B.t;
      if (A.t !== B.t && A.t !== T_ANY && B.t !== T_ANY) t = (A.t === T_DATE || B.t === T_DATE) ? T_DATE : (isNumType(A.t) && B.t === T_BOOL) || (A.t === T_BOOL && isNumType(B.t)) ? T_NUM : (A.t === T_TXT && B.c) ? T_TXT : (B.t === T_TXT && A.c) ? T_TXT : (A.c ? B.t : B.c ? A.t : T_TXT);
      A = coerceTo(A, t, true); B = coerceTo(B, t, true);
      const a = A.f, b = B.f; const ci = t === T_TXT && !env.sql;
      const cmp = (x, y) => { if (typeof x === 'string' || typeof y === 'string') { const s = ci ? String(x).toLowerCase() : String(x); const u = ci ? String(y).toLowerCase() : String(y); return s < u ? -1 : s > u ? 1 : 0; } return x < y ? -1 : x > y ? 1 : 0; };
      const test = { '=': (c) => c === 0, '!=': (c) => c !== 0, '<': (c) => c < 0, '<=': (c) => c <= 0, '>': (c) => c > 0, '>=': (c) => c >= 0 }[op];
      return { f: (r) => { const x = a(r), y = b(r); if (x == null || y == null) return op === '!=' ? (x == null) !== (y == null) : op === '=' ? false : false; return test(cmp(x, y)); }, t: T_BOOL };
    }
    // arithmetic
    const a = A.f, b = B.f, ta = A.t, tb = B.t;
    if (op === '+') {
      if (ta === T_TXT || tb === T_TXT) return { f: (r) => { const x = a(r), y = b(r); if (x == null && y == null) return null; return str(x, ta) + str(y, tb); }, t: T_TXT };
      if (ta === T_DATE && tb !== T_DATE) return { f: (r) => { const x = a(r), y = num(b(r)); return x == null || y == null ? null : x + y * DAY; }, t: T_DATE };
      if (tb === T_DATE && ta !== T_DATE) return { f: (r) => { const x = num(a(r)), y = b(r); return x == null || y == null ? null : y + x * DAY; }, t: T_DATE };
      return { f: (r) => { const x = a(r), y = b(r); if (x == null || y == null) return null; if (typeof x === 'string' || typeof y === 'string') { const p = num(x), q = num(y); return p != null && q != null ? p + q : str(x) + str(y); } return x + y; }, t: ta === T_ANY || tb === T_ANY ? T_ANY : T_NUM };
    }
    if (op === '-') {
      if (ta === T_DATE && tb === T_DATE) return { f: (r) => { const x = a(r), y = b(r); return x == null || y == null ? null : (x - y) / DAY; }, t: T_NUM };
      if (ta === T_DATE) return { f: (r) => { const x = a(r), y = num(b(r)); return x == null || y == null ? null : x - y * DAY; }, t: T_DATE };
    }
    const fn = { '-': (x, y) => x - y, '*': (x, y) => x * y, '/': (x, y) => (y === 0 ? null : x / y), '%': (x, y) => (y === 0 ? null : x - y * Math.floor(x / y)), '^': (x, y) => x ** y }[op];
    return { f: (r) => { const x = num(a(r)), y = num(b(r)); if (x == null || y == null) return null; const v = fn(x, y); return v == null || !Number.isFinite(v) ? null : v; }, t: T_NUM };
  }
  function wholeColumn(n, fn) {
    // SUM([Sales]) in a calculated column: the total of the whole column, worked out once
    const arg = n.args[0] ? C(n.args[0]) : null; let cache; const extra = n.args[1] ? C(n.args[1]).f(0) : undefined;
    const get = () => { if (cache === undefined) { const vals = new Array(env.rows); for (let r = 0; r < env.rows; r++) vals[r] = arg ? arg.f(r) : 1; cache = aggregateValues(fn, vals, extra); } return cache; };
    const t = fn === 'count' || fn === 'countd' || fn === 'sum' || fn === 'avg' || fn === 'median' || fn === 'stdev' || fn === 'var' || fn === 'pct' ? T_NUM : arg?.t || T_ANY;
    return { f: get, t };
  }
  function windowFn(n) {
    if (env.rows == null) throw new FormulaError(`${n.fn} can only be used in a calculated column.`, n.pos);
    const name = n.fn; const arg = n.args[0] ? C(n.args[0]) : null; const N = env.rows; let vec;
    const opt = (i, d) => (n.args[i] ? C(n.args[i]).f(0) : d);
    const build = () => {
      const vals = new Array(N); if (arg) for (let r = 0; r < N; r++) vals[r] = arg.f(r);
      const out = new Array(N);
      switch (name) {
        case 'ROWNUMBER': case 'ROW': case 'ROW_NUMBER': for (let r = 0; r < N; r++) out[r] = r + 1; break;
        case 'RANK': case 'PERCENTRANK': {
          const desc = !/^(asc|ascending|false|0)$/i.test(String(opt(1, 'desc')));
          const idx = []; for (let r = 0; r < N; r++) if (vals[r] != null) idx.push(r);
          idx.sort((x, y) => (desc ? (vals[y] > vals[x] ? 1 : vals[y] < vals[x] ? -1 : 0) : (vals[x] > vals[y] ? 1 : vals[x] < vals[y] ? -1 : 0)));
          let rank = 0; for (let i = 0; i < idx.length; i++) { if (i === 0 || vals[idx[i]] !== vals[idx[i - 1]]) rank = i + 1; out[idx[i]] = name === 'RANK' ? rank : idx.length > 1 ? (rank - 1) / (idx.length - 1) : 1; }
          for (let r = 0; r < N; r++) if (out[r] === undefined) out[r] = null; break;
        }
        case 'RUNNINGSUM': case 'CUMSUM': case 'RUNNING_SUM': { let s = 0; for (let r = 0; r < N; r++) { const x = num(vals[r]); if (x != null) s += x; out[r] = s; } break; }
        case 'RUNNINGAVG': { let s = 0, c = 0; for (let r = 0; r < N; r++) { const x = num(vals[r]); if (x != null) { s += x; c++; } out[r] = c ? s / c : null; } break; }
        case 'PREVIOUS': case 'LAG': { const k = Math.max(1, num(opt(1, 1)) || 1); for (let r = 0; r < N; r++) out[r] = r - k >= 0 ? vals[r - k] : null; break; }
        case 'NEXT': case 'LEAD': { const k = Math.max(1, num(opt(1, 1)) || 1); for (let r = 0; r < N; r++) out[r] = r + k < N ? vals[r + k] : null; break; }
        case 'CHANGE': case 'PCTCHANGE': for (let r = 0; r < N; r++) { const x = num(vals[r]), p = r ? num(vals[r - 1]) : null; out[r] = x == null || p == null ? null : name === 'CHANGE' ? x - p : p === 0 ? null : (x - p) / Math.abs(p); } break;
        case 'MOVINGAVG': case 'MOVING_AVG': { const k = Math.max(1, num(opt(1, 3)) || 3); for (let r = 0; r < N; r++) { let s = 0, c = 0; for (let j = Math.max(0, r - k + 1); j <= r; j++) { const x = num(vals[j]); if (x != null) { s += x; c++; } } out[r] = c ? s / c : null; } break; }
        case 'PERCENTOFTOTAL': case 'PCTOFTOTAL': { let s = 0; for (let r = 0; r < N; r++) { const x = num(vals[r]); if (x != null) s += x; } for (let r = 0; r < N; r++) { const x = num(vals[r]); out[r] = x == null || !s ? null : x / s; } break; }
      }
      return out;
    };
    const t = ['PREVIOUS', 'LAG', 'NEXT', 'LEAD'].includes(name) ? arg?.t || T_ANY : T_NUM;
    return { f: (r) => { if (!vec) vec = build(); return vec[r]; }, t };
  }
  function call(n) {
    const name = n.fn;
    if (AGGS[name] && !(name === 'MIN' || name === 'MAX') || ((name === 'MIN' || name === 'MAX') && (n.args.length === 1 || n.star))) {
      const fn = AGGS[name];
      if (env.agg) { const r = env.agg(n, fn, (x) => C(x)); if (r) return r; }
      if (n.star || (name.startsWith('COUNT') && !n.args.length)) { if (env.rows != null) return { f: () => env.rows, t: T_NUM }; }
      if (env.rows == null) throw new FormulaError(`${name}() adds up many rows, so it cannot be used here.`, n.pos);
      if (n.args.length < 1 && !(fn === 'count')) throw new FormulaError(`${name}() needs a column, like ${name}([Sales]).`, n.pos);
      return wholeColumn(n, fn);
    }
    if (WINDOW.has(name)) return windowFn(n);
    const spec = F[name];
    if (!spec) { const close = FUNCTION_NAMES.find((x) => x.startsWith(name.slice(0, 3))); throw new FormulaError(`There is no function called ${name}.${close ? ` Did you mean ${close}?` : ''}`, n.pos); }
    if (n.args.length < spec.min || n.args.length > spec.max) throw new FormulaError(`${name} takes ${spec.min === spec.max ? spec.min : `${spec.min} to ${spec.max > 9 ? 'any number of' : spec.max}`} value${spec.max === 1 ? '' : 's'}, not ${n.args.length}.`, n.pos);
    const args = n.args.map(C);
    switch (spec.special) {
      case 'today': { const t = startOf(now, 'day'); return { f: () => t, t: T_DATE, c: true, v: t }; }
      case 'now': return { f: () => now, t: T_DATE, c: true, v: now };
      case 'if': {
        const [c, a, b = { f: () => null, t: T_ANY }] = args; const t = common([a.t, b.t]); const cf = c.f, af = coerceTo(a, t).f, bf = coerceTo(b, t).f;
        return { f: (r) => (truthy(cf(r)) ? af(r) : bf(r)), t };
      }
      case 'ifs': {
        const pairs = []; for (let i = 0; i + 1 < args.length; i += 2) pairs.push([args[i], args[i + 1]]);
        const dflt = args.length % 2 ? args[args.length - 1] : { f: () => null, t: T_ANY };
        const t = common([...pairs.map((p) => p[1].t), dflt.t]); const vs = pairs.map((p) => coerceTo(p[1], t).f); const df = coerceTo(dflt, t).f;
        return { f: (r) => { for (let i = 0; i < pairs.length; i++) if (truthy(pairs[i][0].f(r))) return vs[i](r); return df(r); }, t };
      }
      case 'switch': {
        const subj = args[0]; const rest = args.slice(1); const pairs = []; for (let i = 0; i + 1 < rest.length; i += 2) pairs.push([coerceTo(rest[i], subj.t), rest[i + 1]]);
        const dflt = rest.length % 2 ? rest[rest.length - 1] : { f: () => null, t: T_ANY };
        const t = common([...pairs.map((p) => p[1].t), dflt.t]); const vs = pairs.map((p) => coerceTo(p[1], t).f); const df = coerceTo(dflt, t).f;
        return { f: (r) => { const s = normKey(subj.f(r)); for (let i = 0; i < pairs.length; i++) if (normKey(pairs[i][0].f(r)) === s) return vs[i](r); return df(r); }, t };
      }
      case 'text': { const [a, b] = args; const af = a.f, bf = b ? b.f : () => null, ta = a.t; return { f: (r) => textOf(af(r), ta, bf(r)), t: T_TXT }; }
      case 'startof': { const [a, u] = args; const af = coerceTo(a, T_DATE, true).f, uf = u.f; return { f: (r) => { const t = af(r); return t == null ? null : startOf(t, uf(r)); }, t: T_DATE }; }
      case 'age': { const [a, b] = args; const af = coerceTo(a, T_DATE, true).f; const bf = b ? coerceTo(b, T_DATE, true).f : () => now; return { f: (r) => { const x = af(r), y = bf(r); return x == null || y == null ? null : diffUnits(x, y, 'year'); }, t: T_NUM }; }
    }
    // ordinary functions: convert arguments, skip when a needed one is missing
    const conv = args.map((a, i) => {
      if (spec.nums && (spec.nums === true || spec.nums.includes?.(i))) return coerceTo(a, T_NUM, true);
      if (spec.dates && (spec.dates === true || spec.dates.includes(i))) return coerceTo(a, T_DATE, true);
      if (spec.strs && (spec.strs === true || spec.strs.includes(i))) return coerceTo(a, T_TXT, true);
      if (spec.coerce === 'arg0' && i > 0) return coerceTo(a, args[0].t);
      return a;
    });
    const fs = conv.map((a) => a.f); const fn = spec.fn;
    let t = spec.ret;
    if (t === 'arg0') t = conv[0]?.t || T_ANY;
    else if (t === 'common') t = common(conv.map((a) => a.t));
    const strIdx = new Set(spec.strs === true ? conv.map((_, i) => i) : spec.strs || []);
    const clean = (v) => (v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? null : v);
    if (fs.length === 1 && !spec.nullable) { const f0 = fs[0]; return { f: (r) => { const x = f0(r); return x == null ? null : clean(fn(x)); }, t }; }
    return {
      f: (r) => {
        const vals = new Array(fs.length);
        for (let i = 0; i < fs.length; i++) {
          let v = fs[i](r);
          if (v == null && !spec.nullable) { if (i > 0 && strIdx.has(i)) v = ''; else return null; }
          vals[i] = v;
        }
        return clean(fn(...vals));
      }, t,
    };
  }
  const out = C(ast);
  return { fn: out.f, type: out.t === T_ANY ? 'text' : out.t, rawType: out.t, refs: [...refs], constant: !!out.c };
}

/** Lists the column names a formula mentions (for checking before it runs). */
export function formulaRefs(src) {
  try { const names = []; const walk = (n) => { if (!n || typeof n !== 'object') return; if (n.k === 'col') names.push(n.name); for (const v of Object.values(n)) if (Array.isArray(v)) v.forEach((x) => (Array.isArray(x) ? x.forEach(walk) : walk(x))); else if (v && typeof v === 'object') walk(v); }; walk(parse(src)); return names; } catch { return []; }
}

/** Functions shown in the formula helper, grouped, with a one-line description and an example. */
export const FUNCTION_HELP = [
  ['Math', [['ROUND(x, digits)', 'Round a number', 'ROUND([Price] * 1.2, 2)'], ['ABS(x)', 'Distance from zero', 'ABS([Change])'], ['DIVIDE(a, b, if zero)', 'Divide safely', 'DIVIDE([Profit], [Sales], 0)'], ['FLOOR(x, step)', 'Round down to a step', 'FLOOR([Age], 10)'], ['MOD(x, y)', 'Remainder', 'MOD([Row], 2)'], ['POWER(x, y)', 'x to the power y', 'POWER(1.05, [Years])'], ['SQRT(x) · LN(x) · LOG(x)', 'Roots and logarithms', 'LOG([Population])']]],
  ['Text', [['UPPER · LOWER · PROPER', 'Change case', 'PROPER([Name])'], ['TRIM(text)', 'Remove extra spaces', 'TRIM([City])'], ['LEFT · RIGHT · MID', 'Part of a text', 'LEFT([Code], 3)'], ['SPLIT(text, sep, n)', 'The nth part', 'SPLIT([Full Name], " ", 1)'], ['REPLACE(text, find, with)', 'Find and replace', 'REPLACE([Phone], "-", "")'], ['CONTAINS(text, part)', 'Yes when the text has it', 'CONTAINS([Product], "pro")'], ['LEN(text)', 'Number of characters', 'LEN([Comment])'], ['a & b', 'Join texts', '[First] & " " & [Last]'], ['TEXT(value, format)', 'Number or date as text', 'TEXT([Date], "mmm yyyy")'], ['REGEXEXTRACT(text, pattern)', 'Pull out a pattern', 'REGEXEXTRACT([Email], "@(.+)$")']]],
  ['Logic', [['IF(test, then, else)', 'Choose a value', 'IF([Sales] > 1000, "Large", "Small")'], ['IFS(t1, v1, t2, v2, …)', 'Several tests in order', 'IFS([Score] >= 90, "A", [Score] >= 80, "B", "C")'], ['SWITCH(x, a, ra, …, else)', 'Match a value', 'SWITCH([Code], 1, "North", 2, "South", "Other")'], ['AND · OR · NOT', 'Combine tests', 'AND([Age] >= 18, [Member])'], ['ISBLANK(x)', 'Yes when missing', 'ISBLANK([Email])'], ['COALESCE(a, b, …)', 'First value that is there', 'COALESCE([Mobile], [Phone])']]],
  ['Dates', [['YEAR · MONTH · DAY', 'Parts of a date', 'YEAR([Order Date])'], ['QUARTER · WEEKNUM', 'Quarter and week number', 'QUARTER([Date])'], ['MONTHNAME · DAYNAME', 'Names', 'DAYNAME([Date])'], ['DATEDIFF(start, end, unit)', 'Time between dates', 'DATEDIFF([Ordered], [Shipped], "day")'], ['DATEADD(date, n, unit)', 'Move a date', 'DATEADD([Start], 30, "day")'], ['STARTOF(date, unit)', 'Start of the month, week…', 'STARTOF([Date], "month")'], ['TODAY() · NOW()', 'The date today', 'DATEDIFF([Due], TODAY())'], ['AGE(birth date)', 'Age in years', 'AGE([Born])'], ['NETWORKDAYS(a, b)', 'Weekdays between dates', 'NETWORKDAYS([Start], [End])'], ['[End] - [Start]', 'Days between dates', '[Shipped] - [Ordered]']]],
  ['Whole column', [['SUM([x]) · AVG([x])', 'Total or average of the column', '[Sales] / SUM([Sales])'], ['RANK([x])', 'Rank, 1 = biggest', 'RANK([Revenue])'], ['RUNNINGSUM([x])', 'Running total (in table order)', 'RUNNINGSUM([Amount])'], ['PREVIOUS([x])', 'The value in the row above', '[Price] - PREVIOUS([Price])'], ['PCTCHANGE([x])', 'Change from the row above', 'PCTCHANGE([Visitors])'], ['MOVINGAVG([x], n)', 'Average of the last n rows', 'MOVINGAVG([Sales], 7)'], ['ROWNUMBER()', '1, 2, 3 …', 'ROWNUMBER()']]],
];
