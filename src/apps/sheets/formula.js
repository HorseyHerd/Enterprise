// Spreadsheet formula engine: tokenizer, parser and evaluator with ~90 functions.
export class FErr { constructor(code) { this.error = code; } toString() { return this.error; } }
const E = { DIV: () => new FErr('#DIV/0!'), VAL: () => new FErr('#VALUE!'), REF: () => new FErr('#REF!'), NAME: () => new FErr('#NAME?'), NA: () => new FErr('#N/A'), NUM: () => new FErr('#NUM!'), CIRC: () => new FErr('#CIRC!') };
export const isErr = (v) => v instanceof FErr;

/* ---------- Addresses ---------- */
export function colToNum(c) { let n = 0; for (const ch of c.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; }
export function numToCol(n) { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
export const addr = (c, r) => numToCol(c) + (r + 1);
export function parseAddr(a) { const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(a); return m ? { c: colToNum(m[1]), r: +m[2] - 1 } : null; }

/* ---------- Tokenizer ---------- */
const TOK = /\s*(?:("(?:[^"]|"")*")|(#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|CIRC!))|((?:'[^']+'|[A-Za-z_][\w.]*)!\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|(?:'[^']+'|[A-Za-z_][\w.]*)![A-Za-z]{1,3}:[A-Za-z]{1,3})|(\$?[A-Za-z]{1,3}\$?\d+:\$?[A-Za-z]{1,3}\$?\d+|[A-Za-z]{1,3}:[A-Za-z]{1,3}|\d+:\d+)|(\$?[A-Za-z]{1,3}\$?\d+(?![\w(]))|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][\w.]*)(?=\s*\()|(TRUE|FALSE)(?![\w(])|(<>|<=|>=|[-+*/^&=<>%(),;:{}]))/y;
function tokenize(src) {
  const out = []; TOK.lastIndex = 0; let m;
  while (TOK.lastIndex < src.length) {
    const start = TOK.lastIndex; m = TOK.exec(src);
    if (!m) { if (/^\s*$/.test(src.slice(start))) break; const n = /^[A-Za-z_][\w.]*/.exec(src.slice(start).trimStart()); if (n) { out.push({ t: 'name', v: n[0] }); TOK.lastIndex = start + src.slice(start).indexOf(n[0]) + n[0].length; continue; } throw new Error('Unexpected "' + src.slice(start, start + 8) + '"'); }
    if (m[1]) out.push({ t: 'str', v: m[1].slice(1, -1).replace(/""/g, '"') });
    else if (m[2]) out.push({ t: 'err', v: m[2] });
    else if (m[3]) out.push({ t: 'sref', v: m[3] });
    else if (m[4]) out.push({ t: 'range', v: m[4] });
    else if (m[5]) out.push({ t: 'ref', v: m[5] });
    else if (m[6]) out.push({ t: 'num', v: parseFloat(m[6]) });
    else if (m[7]) out.push({ t: 'fn', v: m[7].toUpperCase() });
    else if (m[8]) out.push({ t: 'bool', v: m[8].toUpperCase() === 'TRUE' });
    else if (m[9]) out.push({ t: 'op', v: m[9] === ';' ? ',' : m[9] });
  }
  return out;
}

/* ---------- Parser ---------- */
export function parse(src) {
  const toks = tokenize(src); let i = 0;
  const peek = () => toks[i]; const next = () => toks[i++];
  const isOp = (v) => peek()?.t === 'op' && peek().v === v;
  const expect = (v) => { if (!isOp(v)) throw new Error('Expected ' + v); i++; };
  const refNode = (txt, sheet) => {
    if (txt.includes(':')) {
      const [a, b] = txt.split(':');
      if (/^[A-Za-z]+$/.test(a)) return { t: 'range', sheet, c1: colToNum(a), r1: 0, c2: colToNum(b), r2: 1e6 };
      if (/^\d+$/.test(a)) return { t: 'range', sheet, c1: 0, r1: +a - 1, c2: 1e4, r2: +b - 1 };
      const p1 = parseAddr(a), p2 = parseAddr(b); return { t: 'range', sheet, c1: Math.min(p1.c, p2.c), r1: Math.min(p1.r, p2.r), c2: Math.max(p1.c, p2.c), r2: Math.max(p1.r, p2.r) };
    }
    const p = parseAddr(txt); return { t: 'ref', sheet, c: p.c, r: p.r };
  };
  const primary = () => {
    const tk = next(); if (!tk) throw new Error('Unexpected end of formula');
    switch (tk.t) {
      case 'num': return { t: 'num', v: tk.v };
      case 'str': return { t: 'str', v: tk.v };
      case 'bool': return { t: 'bool', v: tk.v };
      case 'err': return { t: 'errlit', v: tk.v };
      case 'ref': case 'range': return refNode(tk.v.replace(/\$/g, ''), null);
      case 'sref': { const k = tk.v.lastIndexOf('!'); const sheet = tk.v.slice(0, k).replace(/^'|'$/g, ''); return refNode(tk.v.slice(k + 1).replace(/\$/g, ''), sheet); }
      case 'fn': { expect('('); const args = []; if (!isOp(')')) { do { if (isOp(',') || isOp(')')) args.push({ t: 'empty' }); else args.push(expr()); } while (isOp(',') && next()); } expect(')'); return { t: 'fn', name: tk.v, args }; }
      case 'name': return { t: 'name', v: tk.v };
      case 'op':
        if (tk.v === '(') { const e = expr(); expect(')'); return e; }
        if (tk.v === '-' || tk.v === '+') { const a = unary(); return tk.v === '-' ? { t: 'un', op: '-', a } : a; }
        if (tk.v === '{') { const rows = [[]]; while (!isOp('}')) { const e = expr(); rows[rows.length - 1].push(e); if (isOp(',')) next(); else if (isOp(';')) { next(); rows.push([]); } } next(); return { t: 'array', rows }; }
    }
    throw new Error('Unexpected ' + (tk.v ?? tk.t));
  };
  const postfix = () => { let a = primary(); while (isOp('%')) { next(); a = { t: 'bin', op: '/', a, b: { t: 'num', v: 100 } }; } return a; };
  const unary = () => { if (isOp('-')) { next(); return { t: 'un', op: '-', a: unary() }; } if (isOp('+')) { next(); return unary(); } return postfix(); };
  const power = () => { let a = unary(); while (isOp('^')) { next(); a = { t: 'bin', op: '^', a, b: unary() }; } return a; };
  const mul = () => { let a = power(); while (isOp('*') || isOp('/')) { const op = next().v; a = { t: 'bin', op, a, b: power() }; } return a; };
  const add = () => { let a = mul(); while (isOp('+') || isOp('-')) { const op = next().v; a = { t: 'bin', op, a, b: mul() }; } return a; };
  const cat = () => { let a = add(); while (isOp('&')) { next(); a = { t: 'bin', op: '&', a, b: add() }; } return a; };
  const cmp = () => { let a = cat(); while (peek()?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(peek().v)) { const op = next().v; a = { t: 'bin', op, a, b: cat() }; } return a; };
  const expr = cmp;
  const ast = expr(); if (i < toks.length) throw new Error('Unexpected ' + (toks[i].v ?? toks[i].t));
  return ast;
}

/* ---------- Coercion ---------- */
const num = (v) => { if (isErr(v)) return v; if (v == null || v === '') return 0; if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; const n = Number(String(v).replace(/,/g, '').trim()); if (!isNaN(n) && String(v).trim() !== '') return n; const d = parseDateStr(v); return d != null ? d : E.VAL(); };
const str = (v) => (v == null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? fmtNum(v) : String(v));
const bool = (v) => (typeof v === 'boolean' ? v : typeof v === 'number' ? v !== 0 : typeof v === 'string' ? (v.toUpperCase() === 'TRUE' ? true : v.toUpperCase() === 'FALSE' ? false : E.VAL()) : false);
function fmtNum(n) { if (Number.isInteger(n)) return String(n); return String(+n.toPrecision(12)); }
const flat = (args) => { const out = []; const walk = (a) => { if (Array.isArray(a)) a.forEach(walk); else out.push(a); }; walk(args); return out; };
const nums = (args, { countText = false } = {}) => flat(args).filter((v) => typeof v === 'number' || (countText && v != null && v !== '' && !isErr(v)));

/* ---------- Dates (Excel serial numbers) ---------- */
const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (d) => (d - EPOCH) / 864e5;
export const fromSerial = (s) => new Date(EPOCH + Math.round(s * 864e5));
function parseDateStr(v) {
  if (typeof v !== 'string') return null; const s = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); if (m) return toSerial(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s); if (m) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return toSerial(Date.UTC(y, +m[1] - 1, +m[2])); }
  return null;
}

/* ---------- Criteria (COUNTIF etc.) ---------- */
function criteria(c) {
  if (typeof c === 'number' || typeof c === 'boolean') return (v) => v === c || (typeof v === 'string' && v !== '' && Number(v) === c);
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/.exec(String(c)); const op = m[1] || '='; const rhs = m[2]; const n = Number(rhs);
  if (rhs !== '' && !isNaN(n)) return (v) => { const x = typeof v === 'number' ? v : Number(v); if (v === '' || v == null || isNaN(x)) return op === '<>'; return { '=': x === n, '<>': x !== n, '<': x < n, '>': x > n, '<=': x <= n, '>=': x >= n }[op]; };
  const re = new RegExp('^' + rhs.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
  return (v) => { const s = str(v); return op === '<>' ? !re.test(s) : op === '=' ? re.test(s) : { '<': s < rhs, '>': s > rhs, '<=': s <= rhs, '>=': s >= rhs }[op]; };
}

/* ---------- Functions ---------- */
const round = (x, d) => { const f = 10 ** d; return Math.round((x + Number.EPSILON * Math.sign(x)) * f) / f; };
const stdev = (a, pop) => { if (a.length < (pop ? 1 : 2)) return E.DIV(); const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - (pop ? 0 : 1))); };
function lookupMatch(arr, key, exact) {
  for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (typeof key === 'string' ? str(v).toLowerCase() === key.toLowerCase() : v === key) return i; }
  if (exact) return -1;
  let best = -1; for (let i = 0; i < arr.length; i++) { const v = arr[i]; if (typeof v === typeof key && v <= key) best = i; } return best;
}
export const FUNCS = {
  SUM: (a) => nums(a).reduce((s, x) => s + x, 0),
  AVERAGE: (a) => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : E.DIV(); },
  MIN: (a) => { const n = nums(a); return n.length ? Math.min(...n) : 0; },
  MAX: (a) => { const n = nums(a); return n.length ? Math.max(...n) : 0; },
  COUNT: (a) => nums(a).length,
  COUNTA: (a) => flat(a).filter((v) => v != null && v !== '').length,
  COUNTBLANK: (a) => flat(a).filter((v) => v == null || v === '').length,
  PRODUCT: (a) => nums(a).reduce((s, x) => s * x, 1),
  MEDIAN: (a) => { const n = nums(a).sort((x, y) => x - y); if (!n.length) return E.NUM(); const m = n.length >> 1; return n.length % 2 ? n[m] : (n[m - 1] + n[m]) / 2; },
  MODE: (a) => { const n = nums(a); const c = new Map(); let best = null, bc = 1; for (const x of n) { const k = (c.get(x) || 0) + 1; c.set(x, k); if (k > bc) { bc = k; best = x; } } return best ?? E.NA(); },
  STDEV: (a) => stdev(nums(a), false), 'STDEV.S': (a) => stdev(nums(a), false), 'STDEV.P': (a) => stdev(nums(a), true), STDEVP: (a) => stdev(nums(a), true),
  VAR: (a) => { const s = stdev(nums(a), false); return isErr(s) ? s : s * s; }, 'VAR.P': (a) => { const s = stdev(nums(a), true); return isErr(s) ? s : s * s; },
  LARGE: ([r, k]) => { const n = nums([r]).sort((x, y) => y - x); return n[num(k) - 1] ?? E.NUM(); },
  SMALL: ([r, k]) => { const n = nums([r]).sort((x, y) => x - y); return n[num(k) - 1] ?? E.NUM(); },
  RANK: ([v, r, ord]) => { const n = nums([r]).sort((x, y) => (num(ord ?? 0) ? x - y : y - x)); const i = n.indexOf(num(v)); return i < 0 ? E.NA() : i + 1; },
  SUMPRODUCT: (a) => { const arrs = a.map((x) => flat([x])); const len = arrs[0]?.length || 0; let s = 0; for (let i = 0; i < len; i++) s += arrs.reduce((p, arr) => p * (typeof arr[i] === 'number' ? arr[i] : 0), 1); return s; },
  COUNTIF: ([r, c]) => { const f = criteria(c); return flat([r]).filter(f).length; },
  COUNTIFS: (a) => { const ranges = []; for (let i = 0; i < a.length; i += 2) ranges.push([flat([a[i]]), criteria(a[i + 1])]); const n = ranges[0][0].length; let c = 0; for (let i = 0; i < n; i++) if (ranges.every(([r, f]) => f(r[i]))) c++; return c; },
  SUMIF: ([r, c, s]) => { const f = criteria(c); const rr = flat([r]), ss = s !== undefined ? flat([s]) : rr; let t = 0; rr.forEach((v, i) => { if (f(v) && typeof ss[i] === 'number') t += ss[i]; }); return t; },
  SUMIFS: ([s, ...a]) => { const ss = flat([s]); const conds = []; for (let i = 0; i < a.length; i += 2) conds.push([flat([a[i]]), criteria(a[i + 1])]); let t = 0; ss.forEach((v, i) => { if (typeof v === 'number' && conds.every(([r, f]) => f(r[i]))) t += v; }); return t; },
  AVERAGEIF: ([r, c, s]) => { const f = criteria(c); const rr = flat([r]), ss = s !== undefined ? flat([s]) : rr; const vals = []; rr.forEach((v, i) => { if (f(v) && typeof ss[i] === 'number') vals.push(ss[i]); }); return vals.length ? vals.reduce((x, y) => x + y, 0) / vals.length : E.DIV(); },
  ROUND: ([x, d]) => round(num(x), num(d ?? 0)), ROUNDUP: ([x, d]) => { const f = 10 ** num(d ?? 0); const v = num(x); return Math.sign(v) * Math.ceil(Math.abs(v) * f - 1e-9) / f; }, ROUNDDOWN: ([x, d]) => { const f = 10 ** num(d ?? 0); const v = num(x); return Math.sign(v) * Math.floor(Math.abs(v) * f + 1e-9) / f; },
  INT: ([x]) => Math.floor(num(x)), ABS: ([x]) => Math.abs(num(x)), SQRT: ([x]) => (num(x) < 0 ? E.NUM() : Math.sqrt(num(x))), POWER: ([x, y]) => num(x) ** num(y),
  MOD: ([x, y]) => (num(y) === 0 ? E.DIV() : num(x) - num(y) * Math.floor(num(x) / num(y))), EXP: ([x]) => Math.exp(num(x)), LN: ([x]) => Math.log(num(x)), LOG: ([x, b]) => Math.log(num(x)) / Math.log(num(b ?? 10)), LOG10: ([x]) => Math.log10(num(x)),
  PI: () => Math.PI, RAND: () => Math.random(), RANDBETWEEN: ([a, b]) => Math.floor(num(a) + Math.random() * (num(b) - num(a) + 1)),
  CEILING: ([x, s]) => Math.ceil(num(x) / num(s ?? 1)) * num(s ?? 1), FLOOR: ([x, s]) => Math.floor(num(x) / num(s ?? 1)) * num(s ?? 1), SIGN: ([x]) => Math.sign(num(x)),
  IF: ([c, a, b]) => { const t = bool(c); if (isErr(t)) return t; return t ? (a === undefined ? true : a) : (b === undefined ? false : b); },
  IFS: (a) => { for (let i = 0; i < a.length; i += 2) if (bool(a[i]) === true) return a[i + 1]; return E.NA(); },
  IFERROR: ([v, alt]) => (isErr(v) ? alt : v), IFNA: ([v, alt]) => (isErr(v) && v.error === '#N/A' ? alt : v),
  AND: (a) => flat(a).filter((v) => v !== null && v !== '').every((v) => bool(v) === true), OR: (a) => flat(a).some((v) => bool(v) === true), NOT: ([v]) => !bool(v), XOR: (a) => flat(a).filter((v) => bool(v) === true).length % 2 === 1,
  TRUE: () => true, FALSE: () => false,
  CONCAT: (a) => flat(a).map(str).join(''), CONCATENATE: (a) => flat(a).map(str).join(''),
  TEXTJOIN: ([d, skip, ...a]) => flat(a).filter((v) => !(bool(skip) && (v == null || v === ''))).map(str).join(str(d)),
  LEN: ([s]) => str(s).length, LEFT: ([s, n]) => str(s).slice(0, num(n ?? 1)), RIGHT: ([s, n]) => { const t = str(s); const k = num(n ?? 1); return k ? t.slice(-k) : ''; }, MID: ([s, a, n]) => str(s).substr(num(a) - 1, num(n)),
  UPPER: ([s]) => str(s).toUpperCase(), LOWER: ([s]) => str(s).toLowerCase(), PROPER: ([s]) => str(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()), TRIM: ([s]) => str(s).trim().replace(/\s+/g, ' '),
  SUBSTITUTE: ([s, a, b, n]) => { const t = str(s), x = str(a), y = str(b); if (n === undefined) return t.split(x).join(y); let k = 0; return t.replace(new RegExp(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), (m) => (++k === num(n) ? y : m)); },
  REPLACE: ([s, a, n, r]) => { const t = str(s); return t.slice(0, num(a) - 1) + str(r) + t.slice(num(a) - 1 + num(n)); },
  FIND: ([f, s, a]) => { const i = str(s).indexOf(str(f), num(a ?? 1) - 1); return i < 0 ? E.VAL() : i + 1; }, SEARCH: ([f, s, a]) => { const i = str(s).toLowerCase().indexOf(str(f).toLowerCase(), num(a ?? 1) - 1); return i < 0 ? E.VAL() : i + 1; },
  REPT: ([s, n]) => str(s).repeat(Math.max(0, num(n))), EXACT: ([a, b]) => str(a) === str(b), VALUE: ([s]) => num(s), TEXT: ([v, f]) => formatValue(v, { fmt: 'custom', pattern: str(f) }),
  TODAY: () => Math.floor(toSerial(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()))), NOW: () => toSerial(Date.now() - new Date().getTimezoneOffset() * 6e4),
  DATE: ([y, m, d]) => toSerial(Date.UTC(num(y), num(m) - 1, num(d))), YEAR: ([s]) => fromSerial(num(s)).getUTCFullYear(), MONTH: ([s]) => fromSerial(num(s)).getUTCMonth() + 1, DAY: ([s]) => fromSerial(num(s)).getUTCDate(),
  WEEKDAY: ([s]) => fromSerial(num(s)).getUTCDay() + 1, HOUR: ([s]) => Math.floor((num(s) % 1) * 24), MINUTE: ([s]) => Math.floor(((num(s) * 24) % 1) * 60),
  EDATE: ([s, m]) => { const d = fromSerial(num(s)); d.setUTCMonth(d.getUTCMonth() + num(m)); return toSerial(d); }, DATEDIF: ([a, b, u]) => { const d = num(b) - num(a); const U = str(u).toUpperCase(); return U === 'Y' ? Math.floor(d / 365.25) : U === 'M' ? Math.floor(d / 30.44) : Math.floor(d); },
  VLOOKUP: ([key, table, col, approx]) => { const t = table; if (!Array.isArray(t)) return E.REF(); const i = lookupMatch(t.map((r) => r[0]), key, approx === undefined ? false : !bool(approx)); if (i < 0) return E.NA(); return t[i][num(col) - 1] ?? E.REF(); },
  HLOOKUP: ([key, table, row, approx]) => { const t = table; const i = lookupMatch(t[0], key, approx === undefined ? false : !bool(approx)); if (i < 0) return E.NA(); return t[num(row) - 1]?.[i] ?? E.REF(); },
  XLOOKUP: ([key, look, ret, notFound]) => { const l = flat([look]), r = flat([ret]); const i = lookupMatch(l, key, true); return i < 0 ? (notFound !== undefined ? notFound : E.NA()) : r[i]; },
  MATCH: ([key, arr, type]) => { const i = lookupMatch(flat([arr]), key, num(type ?? 1) === 0); return i < 0 ? E.NA() : i + 1; },
  INDEX: ([arr, r, c]) => { if (!Array.isArray(arr)) return E.REF(); const row = arr[Math.max(0, num(r ?? 1) - 1)]; if (row === undefined) return E.REF(); return Array.isArray(row) ? (row[Math.max(0, num(c ?? 1) - 1)] ?? E.REF()) : row; },
  CHOOSE: ([i, ...a]) => a[num(i) - 1] ?? E.VAL(), ROWS: ([a]) => (Array.isArray(a) ? a.length : 1), COLUMNS: ([a]) => (Array.isArray(a) ? a[0]?.length || 0 : 1),
  ISBLANK: ([v]) => v == null || v === '', ISNUMBER: ([v]) => typeof v === 'number', ISTEXT: ([v]) => typeof v === 'string' && v !== '', ISERROR: ([v]) => isErr(v), ISERR: ([v]) => isErr(v) && v.error !== '#N/A', ISNA: ([v]) => isErr(v) && v.error === '#N/A', ISEVEN: ([v]) => Math.floor(num(v)) % 2 === 0, ISODD: ([v]) => Math.floor(num(v)) % 2 !== 0, NA: () => E.NA(),
  PMT: ([r, n, pv, fv = 0, type = 0]) => { r = num(r); n = num(n); pv = num(pv); fv = num(fv); if (r === 0) return -(pv + fv) / n; const p = (r * (pv * (1 + r) ** n + fv)) / ((1 + r * num(type)) * ((1 + r) ** n - 1)); return -p; },
  FV: ([r, n, pmt, pv = 0, type = 0]) => { r = num(r); n = num(n); pmt = num(pmt); pv = num(pv); if (r === 0) return -(pv + pmt * n); return -(pv * (1 + r) ** n + (pmt * (1 + r * num(type)) * ((1 + r) ** n - 1)) / r); },
  PV: ([r, n, pmt, fv = 0, type = 0]) => { r = num(r); n = num(n); pmt = num(pmt); fv = num(fv); if (r === 0) return -(fv + pmt * n); return -(fv + (pmt * (1 + r * num(type)) * ((1 + r) ** n - 1)) / r) / (1 + r) ** n; },
  NPV: ([r, ...a]) => nums(a).reduce((s, v, i) => s + v / (1 + num(r)) ** (i + 1), 0),
  UNIQUE: ([a]) => [...new Set(flat([a]).filter((v) => v !== '' && v != null))].join(', '),
};
export const FUNC_NAMES = Object.keys(FUNCS).sort();

/* ---------- Evaluation ---------- */
// ctx: { cell(sheet, c, r) -> value, sheetName, row, col, fnRow?() }
export function evaluate(node, ctx) {
  switch (node.t) {
    case 'num': case 'str': case 'bool': return node.v;
    case 'empty': return undefined;
    case 'errlit': return new FErr(node.v);
    case 'name': return E.NAME();
    case 'ref': return ctx.cell(node.sheet, node.c, node.r) ?? null;
    case 'range': { const c2 = Math.min(node.c2, ctx.maxCol?.(node.sheet) ?? node.c2), r2 = Math.min(node.r2, ctx.maxRow?.(node.sheet) ?? node.r2); const rows = []; for (let r = node.r1; r <= r2; r++) { const row = []; for (let c = node.c1; c <= c2; c++) row.push(ctx.cell(node.sheet, c, r) ?? null); rows.push(row); } return rows; }
    case 'array': return node.rows.map((row) => row.map((e) => evaluate(e, ctx)));
    case 'un': { const v = num(evaluate(node.a, ctx)); return isErr(v) ? v : -v; }
    case 'bin': {
      let a = evaluate(node.a, ctx), b = evaluate(node.b, ctx);
      if (Array.isArray(a)) a = a[0]?.[0]; if (Array.isArray(b)) b = b[0]?.[0];
      if (isErr(a)) return a; if (isErr(b)) return b;
      switch (node.op) {
        case '&': return str(a) + str(b);
        case '=': return cmpVals(a, b) === 0; case '<>': return cmpVals(a, b) !== 0; case '<': return cmpVals(a, b) < 0; case '>': return cmpVals(a, b) > 0; case '<=': return cmpVals(a, b) <= 0; case '>=': return cmpVals(a, b) >= 0;
      }
      const x = num(a), y = num(b); if (isErr(x)) return x; if (isErr(y)) return y;
      switch (node.op) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': return y === 0 ? E.DIV() : x / y; case '^': return x ** y; }
      return E.VAL();
    }
    case 'fn': {
      const f = FUNCS[node.name]; if (!f) return E.NAME();
      const lazy = node.name === 'IF' || node.name === 'IFERROR' || node.name === 'IFNA';
      if (node.name === 'ROW') return node.args[0]?.t === 'ref' || node.args[0]?.t === 'range' ? (node.args[0].r ?? node.args[0].r1) + 1 : ctx.row + 1;
      if (node.name === 'COLUMN') return node.args[0]?.t === 'ref' || node.args[0]?.t === 'range' ? (node.args[0].c ?? node.args[0].c1) + 1 : ctx.col + 1;
      if (lazy) {
        const first = evaluate(node.args[0], ctx);
        if (node.name === 'IF') { const t = bool(Array.isArray(first) ? first[0]?.[0] : first); if (isErr(t)) return t; const pick = t ? node.args[1] : node.args[2]; return pick ? scalar(evaluate(pick, ctx)) : t; }
        if (node.name === 'IFERROR') return isErr(first) ? evaluate(node.args[1], ctx) : first;
        return isErr(first) && first.error === '#N/A' ? evaluate(node.args[1], ctx) : first;
      }
      const args = node.args.map((a) => evaluate(a, ctx));
      const errArg = !['IFERROR', 'ISERROR', 'ISERR', 'ISNA', 'IFNA', 'COUNT', 'COUNTA', 'COUNTBLANK'].includes(node.name) && args.find((a) => isErr(a)); if (errArg) return errArg;
      try { const r = f(args); return typeof r === 'number' && !isFinite(r) ? E.NUM() : r; } catch { return E.VAL(); }
    }
  }
  return E.VAL();
}
const scalar = (v) => (Array.isArray(v) ? v[0]?.[0] ?? null : v);
function cmpVals(a, b) { if (a == null) a = typeof b === 'number' ? 0 : ''; if (b == null) b = typeof a === 'number' ? 0 : ''; if (typeof a === 'number' && typeof b === 'number') return a - b; if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) - Number(b); return String(a).toLowerCase().localeCompare(String(b).toLowerCase()); }

/** Shift relative references when copying a formula by (dc, dr). Absolute ($) parts stay. */
export function shiftFormula(f, dc, dr) {
  return f.replace(/("(?:[^"]|"")*")|((?:'[^']+'|[A-Za-z_][\w.]*)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])/g, (m, s, sheet, ac, col, ar, row) => {
    if (s) return s;
    const c = ac ? col : numToCol(Math.max(0, colToNum(col) + dc)); const r = ar ? row : String(Math.max(1, +row + dr));
    return (sheet || '') + ac + c + ar + r;
  });
}

/* ---------- Display formatting ---------- */
export function formatValue(v, st = {}) {
  if (v == null) return '';
  if (isErr(v)) return v.error;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v !== 'number') return String(v);
  const dec = st.dec ?? null;
  switch (st.fmt) {
    case 'number': return v.toLocaleString(undefined, { minimumFractionDigits: dec ?? 2, maximumFractionDigits: dec ?? 2 });
    case 'currency': return v.toLocaleString(undefined, { style: 'currency', currency: st.currency || 'USD', minimumFractionDigits: dec ?? 2, maximumFractionDigits: dec ?? 2 });
    case 'percent': return (v * 100).toLocaleString(undefined, { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 1 }) + '%';
    case 'date': return fromSerial(v).toLocaleDateString(undefined, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
    case 'custom': return customFormat(v, st.pattern || '');
  }
  if (dec != null) return v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  if (Math.abs(v) >= 1e12 || (Math.abs(v) < 1e-6 && v !== 0)) return v.toExponential(4);
  return String(+v.toPrecision(11));
}
function customFormat(v, p) {
  if (/y|d|m/i.test(p) && !/0|#/.test(p)) {
    const d = fromSerial(v); const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return p.replace(/yyyy/i, d.getUTCFullYear()).replace(/yy/i, String(d.getUTCFullYear()).slice(2)).replace(/mmmm/i, d.toLocaleString(undefined, { month: 'long', timeZone: 'UTC' })).replace(/mmm/i, M[d.getUTCMonth()]).replace(/mm/i, String(d.getUTCMonth() + 1).padStart(2, '0')).replace(/dd/i, String(d.getUTCDate()).padStart(2, '0')).replace(/\bd\b/i, d.getUTCDate());
  }
  const pct = p.includes('%'); if (pct) v *= 100;
  const decs = (p.split('.')[1] || '').replace(/[^0#]/g, '').length; const grouping = p.includes(',');
  const s = v.toLocaleString('en-US', { minimumFractionDigits: decs, maximumFractionDigits: decs, useGrouping: grouping });
  return p.replace(/[#0,.]+/, s).replace(/%/, pct ? '%' : '');
}
