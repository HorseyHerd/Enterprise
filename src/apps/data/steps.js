// Clean-up and reshaping steps for Enterprise Data. Each table keeps its original data and a list of steps;
// the table you see is the original with every step applied in order. Steps can be looked at one by one,
// changed or removed, and they still work when the data is replaced with a newer file.
import { colIndex, colOf, pickRows, withValues, makeTable, uniqueName, convertValue, inferColumn, fmt, isoDate, MONTH_FULL, guessRole, TYPES } from './table.js';
import { parse, compile, aggregateValues, FormulaError } from './expr.js';

export class StepError extends Error {}
const need = (t, name) => { const i = colIndex(t, name); if (i < 0) throw new StepError(`There is no column called “${name}” any more.`); return i; };
const lowerKey = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v);
const DAY = 864e5;

/* ------------------------------------------------------------ filtering */
export const FILTER_OPS = {
  is: 'is one of', isnot: 'is not one of', '=': 'equals', '!=': 'does not equal', '>': 'is more than', '>=': 'is at least', '<': 'is less than', '<=': 'is at most',
  between: 'is between', contains: 'contains', notcontains: 'does not contain', starts: 'starts with', ends: 'ends with', empty: 'is missing', notempty: 'is not missing',
  top: 'is in the top', bottom: 'is in the bottom', aboveavg: 'is above average', belowavg: 'is below average', inlast: 'is in the last', formula: 'matches a formula',
};
/** Returns a test (row → true/false) for one condition on a table. */
export function conditionTest(t, cond, ctx = {}) {
  if (cond.op === 'formula') {
    const c = compileFormula(t, cond.formula, ctx); return (r) => { const v = c.fn(r); return v != null && v !== false && v !== 0 && v !== ''; };
  }
  const col = t.cols[need(t, cond.col)]; const v = col.v; const type = col.type;
  const asType = (x) => (x == null || x === '' ? null : convertValue(x, typeof x === 'number' ? 'number' : typeof x === 'boolean' ? 'bool' : 'text', type));
  switch (cond.op) {
    case 'empty': return (r) => v[r] == null || v[r] === '';
    case 'notempty': return (r) => v[r] != null && v[r] !== '';
    case 'is': case 'isnot': {
      const set = new Set((cond.values || []).map((x) => (x === null ? null : lowerKey(asType(x) ?? x))));
      const hasNull = set.has(null) || set.has('(missing)');
      const yes = cond.op === 'is';
      return (r) => { const x = v[r]; const hit = x == null ? hasNull : set.has(lowerKey(x)); return yes ? hit : !hit; };
    }
    case 'contains': case 'notcontains': case 'starts': case 'ends': {
      const q = String(cond.value ?? '').toLowerCase(); const showText = (x) => (type === 'text' ? x.toLowerCase() : fmt(x, col).toLowerCase());
      const test = cond.op === 'starts' ? (s) => s.startsWith(q) : cond.op === 'ends' ? (s) => s.endsWith(q) : (s) => s.includes(q);
      return cond.op === 'notcontains' ? (r) => v[r] == null || !test(showText(v[r])) : (r) => v[r] != null && test(showText(v[r]));
    }
    case 'top': case 'bottom': {
      const n = Math.max(1, Math.round(+cond.value || 10)); const pct = !!cond.percent;
      const idx = []; for (let r = 0; r < t.n; r++) if (v[r] != null) idx.push(r);
      idx.sort((a, b) => (cond.op === 'top' ? (v[b] > v[a] ? 1 : v[b] < v[a] ? -1 : 0) : (v[a] > v[b] ? 1 : v[a] < v[b] ? -1 : 0)));
      const k = pct ? Math.max(1, Math.round(idx.length * n / 100)) : n;
      const keep = new Set(idx.slice(0, k)); return (r) => keep.has(r);
    }
    case 'aboveavg': case 'belowavg': {
      const m = aggregateValues('avg', v); return cond.op === 'aboveavg' ? (r) => v[r] != null && v[r] > m : (r) => v[r] != null && v[r] < m;
    }
    case 'inlast': {
      const now = ctx.now ?? Date.now(); const n = Math.max(1, +cond.value || 7); const unit = cond.unit || 'day';
      const from = unit === 'month' ? (() => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, d.getUTCDate()); })() : unit === 'year' ? (() => { const d = new Date(now); return Date.UTC(d.getUTCFullYear() - n, d.getUTCMonth(), d.getUTCDate()); })() : now - n * (unit === 'week' ? 7 : 1) * DAY;
      return (r) => v[r] != null && v[r] >= from && v[r] <= now;
    }
  }
  const a = asType(cond.value), b = asType(cond.value2);
  const cmp = type === 'text' ? (x, y) => { const s = String(x).toLowerCase(), u = String(y).toLowerCase(); return s < u ? -1 : s > u ? 1 : 0; } : (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  if (a == null && cond.op !== 'between') return () => false;
  switch (cond.op) {
    case '=': return (r) => v[r] != null && cmp(v[r], a) === 0;
    case '!=': return (r) => v[r] == null || cmp(v[r], a) !== 0;
    case '>': return (r) => v[r] != null && cmp(v[r], a) > 0;
    case '>=': return (r) => v[r] != null && cmp(v[r], a) >= 0;
    case '<': return (r) => v[r] != null && cmp(v[r], a) < 0;
    case '<=': return (r) => v[r] != null && cmp(v[r], a) <= 0;
    case 'between': return (r) => v[r] != null && (a == null || cmp(v[r], a) >= 0) && (b == null || cmp(v[r], b) <= 0);
  }
  throw new StepError(`Unknown condition “${cond.op}”.`);
}
/** The rows of a table that pass every condition (or any, with mode 'any'). */
export function filterIndex(t, conds, ctx = {}, mode = 'all') {
  const tests = conds.map((c) => conditionTest(t, c, ctx)); const out = [];
  if (!tests.length) { for (let r = 0; r < t.n; r++) out.push(r); return out; }
  for (let r = 0; r < t.n; r++) { let ok = mode === 'all'; for (const f of tests) { const hit = f(r); if (mode === 'all' && !hit) { ok = false; break; } if (mode === 'any' && hit) { ok = true; break; } } if (ok) out.push(r); }
  return out;
}

export function compileFormula(t, src, ctx = {}) {
  let ast; try { ast = parse(src); } catch (e) { throw new StepError(e.message); }
  try {
    return compile(ast, { rows: t.n, now: ctx.now, col: (name) => { const i = colIndex(t, name); if (i < 0) throw new FormulaError(`There is no column called “${name}”.`); const c = t.cols[i]; return { name: c.name, type: c.type, get: (r) => c.v[r] }; } });
  } catch (e) { throw new StepError(e.message); }
}

/* --------------------------------------------------------------- the steps */
const sortIndex = (t, keys) => {
  const cols = keys.map((k) => ({ v: t.cols[need(t, k.col)].v, type: t.cols[need(t, k.col)].type, d: k.desc ? -1 : 1 }));
  const idx = Array.from({ length: t.n }, (_, i) => i);
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  idx.sort((a, b) => {
    for (const c of cols) {
      const x = c.v[a], y = c.v[b];
      if (x == null || y == null) { if (x == null && y == null) continue; return x == null ? 1 : -1; } // missing last
      const k = c.type === 'text' ? coll.compare(x, y) : x < y ? -1 : x > y ? 1 : 0;
      if (k) return k * c.d;
    }
    return a - b;
  });
  return idx;
};
const BIN_LABEL = (lo, hi, col) => `${fmt(lo, col)} – ${fmt(hi, col)}`;
const SPLIT_BY = { space: ' ', comma: ',', semicolon: ';', tab: '\t', dash: '-', slash: '/', pipe: '|', newline: '\n' };
const DATE_PARTS = {
  year: ['Year', 'number', (t) => new Date(t).getUTCFullYear()],
  quarter: ['Quarter', 'text', (t) => `Q${Math.floor(new Date(t).getUTCMonth() / 3) + 1}`],
  yearQuarter: ['Year and quarter', 'text', (t) => { const d = new Date(t); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`; }],
  month: ['Month number', 'number', (t) => new Date(t).getUTCMonth() + 1],
  monthName: ['Month', 'text', (t) => MONTH_FULL[new Date(t).getUTCMonth()]],
  yearMonth: ['Year and month', 'text', (t) => isoDate(t).slice(0, 7)],
  week: ['Week', 'number', (t) => { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day + 3); const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4)); return 1 + Math.round(((d - first) / DAY - 3 + ((first.getUTCDay() + 6) % 7)) / 7); }],
  weekday: ['Weekday number', 'number', (t) => ((new Date(t).getUTCDay() + 6) % 7) + 1],
  dayName: ['Day of the week', 'text', (t) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][(new Date(t).getUTCDay() + 6) % 7]],
  day: ['Day', 'number', (t) => new Date(t).getUTCDate()],
  hour: ['Hour', 'number', (t) => new Date(t).getUTCHours()],
  date: ['Date', 'date', (t) => t - (((t % DAY) + DAY) % DAY)],
  startOfMonth: ['Month start', 'date', (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }],
  startOfWeek: ['Week start', 'date', (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY; }],
};
export const DATE_PART_NAMES = Object.fromEntries(Object.entries(DATE_PARTS).map(([k, v]) => [k, v[0]]));
export const AGG_NAMES = { sum: 'Total', avg: 'Average', count: 'Count', countd: 'Distinct count', min: 'Smallest', max: 'Largest', median: 'Median', stdev: 'Spread (std. dev.)', first: 'First', last: 'Last', concat: 'List' };

const S = {};
S.filter = (t, s, ctx) => {
  const conds = s.conds || [s];
  const idx = filterIndex(t, conds, ctx, s.mode || 'all');
  const keep = s.exclude ? (() => { const set = new Set(idx); const out = []; for (let r = 0; r < t.n; r++) if (!set.has(r)) out.push(r); return out; })() : idx;
  return keep.length === t.n ? t : pickRows(t, keep);
};
S.sort = (t, s) => pickRows(t, sortIndex(t, s.keys || [{ col: s.col, desc: s.desc }]));
S.removeCols = (t, s) => { const drop = new Set(s.cols.map((c) => need(t, c))); return { ...t, cols: t.cols.filter((_, i) => !drop.has(i)) }; };
S.keepCols = (t, s) => ({ ...t, cols: s.cols.map((c) => t.cols[need(t, c)]) });
S.moveCol = (t, s) => { const i = need(t, s.col); const cols = t.cols.slice(); const [c] = cols.splice(i, 1); cols.splice(Math.max(0, Math.min(cols.length, s.to)), 0, c); return { ...t, cols }; };
S.rename = (t, s) => {
  const i = need(t, s.col); const to = String(s.to || '').trim(); if (!to) throw new StepError('The new name is empty.');
  const clash = t.cols.findIndex((c, k) => k !== i && c.name.toLowerCase() === to.toLowerCase()); if (clash >= 0) throw new StepError(`There is already a column called “${to}”.`);
  const cols = t.cols.slice(); cols[i] = { ...cols[i], name: to }; return { ...t, cols };
};
S.retype = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; if (c.type === s.to) return t;
  if (!TYPES[s.to]) throw new StepError(`Unknown type “${s.to}”.`);
  let v;
  if (c.type === 'text' && s.to !== 'text') {
    // read text again with the same rules as importing, so “$1,200” and “3/4/2026” work
    const nc = inferColumn(c.name, c.v, { forceType: s.to, dateOrder: s.dateOrder, decimal: s.decimal });
    const cols = t.cols.slice(); cols[i] = { ...nc, role: guessRole(nc) }; return { ...t, cols };
  }
  v = c.v.map((x, r) => (x == null && c.bad?.[r] != null && s.to === 'text' ? c.bad[r] : convertValue(x, c.type, s.to, s)));
  const cols = t.cols.slice(); const fmtFor = s.to === 'number' ? { kind: 'number', dec: 2 } : s.to === 'date' ? { kind: 'date' } : undefined;
  cols[i] = withValues(c, v, { type: s.to, fmt: fmtFor }); cols[i].role = guessRole(cols[i]); return { ...t, cols };
};
S.format = (t, s) => { const i = need(t, s.col); const cols = t.cols.slice(); cols[i] = { ...cols[i], fmt: { ...(cols[i].fmt || {}), ...s.fmt } }; return { ...t, cols }; };
S.role = (t, s) => { const i = need(t, s.col); const cols = t.cols.slice(); cols[i] = { ...cols[i], role: s.role }; return { ...t, cols }; };
S.fill = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; const v = c.v.slice(); const how = s.how || 'value';
  if (how === 'down') { let last = null; for (let r = 0; r < t.n; r++) { if (v[r] == null || v[r] === '') v[r] = last; else last = v[r]; } }
  else if (how === 'up') { let next = null; for (let r = t.n - 1; r >= 0; r--) { if (v[r] == null || v[r] === '') v[r] = next; else next = v[r]; } }
  else {
    let val;
    if (how === 'zero') val = c.type === 'number' ? 0 : c.type === 'bool' ? false : c.type === 'text' ? '' : null;
    else if (how === 'mean' || how === 'median') { if (c.type !== 'number') throw new StepError('Only number columns have an average.'); val = aggregateValues(how === 'mean' ? 'avg' : 'median', c.v); }
    else if (how === 'mode') val = aggregateValues('mode', c.v);
    else val = convertValue(s.value, typeof s.value === 'number' ? 'number' : 'text', c.type);
    if (how === 'value' && val == null && s.value != null && s.value !== '') throw new StepError(`“${s.value}” is not a ${TYPES[c.type].name.toLowerCase()}.`);
    for (let r = 0; r < t.n; r++) if (v[r] == null || v[r] === '') v[r] = val;
  }
  const cols = t.cols.slice(); cols[i] = withValues(c, v); return { ...t, cols };
};
S.replace = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; let v;
  if (c.type === 'text') {
    const find = String(s.find ?? ''); const rep = String(s.with ?? '');
    if (s.whole) { const k = s.matchCase ? find : find.toLowerCase(); v = c.v.map((x) => (x != null && (s.matchCase ? x : x.toLowerCase()) === k ? (rep === '' ? null : rep) : x)); }
    else { if (!find) throw new StepError('Say what to find.'); const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), s.matchCase ? 'g' : 'gi'); v = c.v.map((x) => (x == null ? x : x.replace(re, rep))); }
  } else {
    const from = convertValue(s.find, 'text', c.type), to = s.with === '' || s.with == null ? null : convertValue(s.with, 'text', c.type);
    if (from == null && s.find !== '' && s.find != null) throw new StepError(`“${s.find}” is not a ${TYPES[c.type].name.toLowerCase()}.`);
    v = c.v.map((x) => (x === from || (x == null && from == null) ? to : x));
  }
  const cols = t.cols.slice(); cols[i] = withValues(c, v); return { ...t, cols };
};
S.text = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; if (c.type !== 'text') throw new StepError(`“${c.name}” is not text.`);
  const f = { trim: (x) => x.replace(/\s+/g, ' ').trim(), upper: (x) => x.toUpperCase(), lower: (x) => x.toLowerCase(), proper: (x) => x.toLowerCase().replace(/(^|[^\p{L}'’])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()), clean: (x) => x.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\ufeff]/g, '').replace(/\s+/g, ' ').trim() }[s.how];
  if (!f) throw new StepError(`Unknown text change “${s.how}”.`);
  const cols = t.cols.slice(); cols[i] = withValues(c, c.v.map((x) => { if (x == null) return x; const y = f(x); return y === '' ? null : y; })); return { ...t, cols };
};
S.round = (t, s) => { const i = need(t, s.col); const c = t.cols[i]; if (c.type !== 'number') throw new StepError(`“${c.name}” is not a number column.`); const f = 10 ** (s.digits || 0); const cols = t.cols.slice(); cols[i] = withValues(c, c.v.map((x) => (x == null ? x : Math.round(x * f) / f)), { fmt: { ...(c.fmt || {}), dec: s.digits || 0 } }); return { ...t, cols }; };
S.split = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; const by = SPLIT_BY[s.by] ?? s.by ?? ' ';
  const src = c.v.map((x) => (x == null ? null : c.type === 'text' ? x : fmt(x, c)));
  const parts = src.map((x) => (x == null ? null : by === '' ? [...x] : x.split(by).map((p) => p.trim())));
  let width = s.max || 0; if (!width) for (const p of parts) if (p && p.length > width) width = p.length; width = Math.min(Math.max(width, 1), 50);
  if (s.max) for (let k = 0; k < parts.length; k++) if (parts[k] && parts[k].length > width) { const p = parts[k]; parts[k] = [...p.slice(0, width - 1), p.slice(width - 1).join(by)]; }
  const cols = t.cols.slice(); const made = [];
  for (let w = 0; w < width; w++) {
    const name = uniqueName({ cols: [...cols, ...made] }, s.names?.[w] || `${c.name} ${w + 1}`);
    made.push(inferColumn(name, parts.map((p) => (p && p[w] !== undefined && p[w] !== '' ? p[w] : null))));
  }
  cols.splice(i + 1, 0, ...made); if (!s.keep) cols.splice(i, 1);
  return { ...t, cols };
};
S.extract = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; if (c.type !== 'date') throw new StepError(`“${c.name}” is not a date column.`);
  const P = DATE_PARTS[s.part]; if (!P) throw new StepError(`Unknown part of a date “${s.part}”.`);
  const v = c.v.map((x) => (x == null ? null : P[2](x)));
  const name = uniqueName(t, s.name || `${c.name} ${P[0].toLowerCase()}`);
  const col = { name, type: P[1], v, role: 'dim', fmt: P[1] === 'number' ? { kind: 'number', dec: 0 } : P[1] === 'date' ? { kind: 'date' } : undefined };
  if (s.part === 'monthName') col.order = MONTH_FULL; if (s.part === 'dayName') col.order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const cols = t.cols.slice(); cols.splice(i + 1, 0, col); return { ...t, cols };
};
S.calc = (t, s, ctx) => {
  const name = String(s.name || '').trim() || 'New column';
  const c = compileFormula(t, s.formula, ctx);
  const v = new Array(t.n); for (let r = 0; r < t.n; r++) v[r] = c.fn(r);
  const existing = t.cols.findIndex((x) => x.name.toLowerCase() === name.toLowerCase());
  const col = { name, type: c.type, v, formula: s.formula };
  if (c.type === 'number') { let dec = 0; for (let r = 0; r < Math.min(t.n, 500); r++) { const x = v[r]; if (x != null && !Number.isInteger(x)) { dec = 2; break; } } const refs = c.refs.map((n) => colOf(t, n)).filter(Boolean); const cur = refs.find((x) => x.fmt?.kind === 'currency'); col.fmt = cur && !/\/|\b(PCT\w*|PERCENT\w*|RANK|PERCENTRANK|COUNT\w*|ROWNUMBER|ROW)\s*\(/i.test(s.formula) ? { ...cur.fmt } : { kind: 'number', dec }; }
  else if (c.type === 'date') col.fmt = { kind: v.some((x) => x != null && x % DAY !== 0) ? 'datetime' : 'date' };
  if (c.type === 'text' && v.every((x) => x == null || typeof x === 'string')) { /* fine */ } else if (c.type === 'text') col.v = v.map((x) => (x == null ? null : String(x)));
  col.role = guessRole(col);
  if (s.fmt) col.fmt = { ...(col.fmt || {}), ...s.fmt };
  const cols = t.cols.slice();
  if (existing >= 0) cols[existing] = col; else cols.splice(s.at != null ? Math.min(s.at, cols.length) : cols.length, 0, col);
  return { ...t, cols };
};
S.dedupe = (t, s) => {
  const use = (s.cols?.length ? s.cols : t.cols.map((c) => c.name)).map((n) => t.cols[need(t, n)].v);
  const seen = new Set(); const keep = [];
  for (let r = 0; r < t.n; r++) { const k = JSON.stringify(use.map((v) => lowerKey(v[r]))); if (!seen.has(k)) { seen.add(k); keep.push(r); } }
  return keep.length === t.n ? t : pickRows(t, keep);
};
S.removeEmpty = (t, s) => {
  const use = (s.cols?.length ? s.cols : t.cols.map((c) => c.name)).map((n) => t.cols[need(t, n)].v);
  const keep = []; const any = !!s.cols?.length;
  for (let r = 0; r < t.n; r++) { const empty = use.map((v) => v[r] == null || v[r] === ''); if (any ? !empty.some(Boolean) : !empty.every(Boolean)) keep.push(r); }
  return keep.length === t.n ? t : pickRows(t, keep);
};
S.group = (t, s) => {
  const by = (s.by || []).map((n) => t.cols[need(t, n)]);
  const aggs = (s.aggs || []).map((a) => ({ ...a, col: a.col ? t.cols[need(t, a.col)] : null }));
  if (!by.length && !aggs.length) throw new StepError('Pick what to group by and what to add up.');
  const groups = new Map(); const order = [];
  for (let r = 0; r < t.n; r++) { const key = by.length ? JSON.stringify(by.map((c) => c.v[r])) : ''; let g = groups.get(key); if (!g) { g = { first: r, rows: [] }; groups.set(key, g); order.push(g); } g.rows.push(r); }
  const cols = by.map((c) => withValues(c, order.map((g) => c.v[g.first])));
  for (const a of aggs) {
    const fn = a.fn || 'sum'; const name = uniqueName({ cols }, a.as || (a.col ? `${AGG_NAMES[fn] || fn} of ${a.col.name}` : 'Count'));
    const v = order.map((g) => (a.col ? aggregateValues(fn, g.rows.map((r) => a.col.v[r]), a.extra) : g.rows.length));
    const type = fn === 'count' || fn === 'countd' || !a.col ? 'number' : ['min', 'max', 'first', 'last'].includes(fn) ? a.col.type : fn === 'concat' ? 'text' : 'number';
    cols.push({ name, type, v, role: 'measure', fmt: type === 'number' ? (fn === 'count' || fn === 'countd' ? { kind: 'number', dec: 0 } : a.col?.fmt ? { ...a.col.fmt, dec: fn === 'avg' || fn === 'median' || fn === 'stdev' ? Math.max(1, a.col.fmt.dec || 0) : a.col.fmt.dec } : { kind: 'number' }) : a.col?.fmt });
  }
  return makeTable(t.name, cols);
};
S.join = (t, s, ctx) => {
  const other = ctx.table?.(s.table); if (!other) throw new StepError('The other table is no longer here.');
  const li = need(t, s.left); const ri = need(other, s.right);
  const how = s.how || 'left';
  const L = t.cols[li].v, R = other.cols[ri].v;
  const map = new Map(); for (let r = 0; r < other.n; r++) { const k = lowerKey(R[r]); if (k == null) continue; let a = map.get(k); if (!a) map.set(k, (a = [])); a.push(r); }
  const bring = (s.cols?.length ? s.cols : other.cols.map((c) => c.name).filter((n, k) => k !== ri)).map((n) => other.cols[need(other, n)]);
  const leftIdx = [], rightIdx = []; const usedRight = new Set();
  for (let r = 0; r < t.n; r++) {
    const hits = L[r] == null ? null : map.get(lowerKey(L[r]));
    if (hits) for (const h of (s.first ? hits.slice(0, 1) : hits)) { leftIdx.push(r); rightIdx.push(h); usedRight.add(h); }
    else if (how === 'left' || how === 'full') { leftIdx.push(r); rightIdx.push(-1); }
  }
  if (how === 'full') for (let r = 0; r < other.n; r++) if (!usedRight.has(r)) { leftIdx.push(-1); rightIdx.push(r); }
  const cols = t.cols.map((c, k) => withValues(c, leftIdx.map((r, j) => (r < 0 ? (k === li ? R[rightIdx[j]] : null) : c.v[r]))));
  const tmp = { cols: cols.slice() };
  for (const c of bring) { const name = uniqueName(tmp, s.prefix ? `${s.prefix}${c.name}` : c.name); const col = withValues(c, rightIdx.map((r) => (r < 0 ? null : c.v[r])), { name }); tmp.cols.push(col); cols.push(col); }
  return makeTable(t.name, cols);
};
S.append = (t, s, ctx) => {
  const other = ctx.table?.(s.table); if (!other) throw new StepError('The other table is no longer here.');
  const cols = t.cols.map((c) => { const oi = colIndex(other, c.name); const ov = oi < 0 ? new Array(other.n).fill(null) : other.cols[oi].type === c.type ? other.cols[oi].v : other.cols[oi].v.map((x) => convertValue(x, other.cols[oi].type, c.type)); return withValues(c, c.v.concat(ov)); });
  for (const oc of other.cols) if (colIndex(t, oc.name) < 0) cols.push(withValues(oc, new Array(t.n).fill(null).concat(oc.v)));
  return makeTable(t.name, cols);
};
S.unpivot = (t, s) => {
  const turn = new Set(s.cols.map((n) => need(t, n))); if (!turn.size) throw new StepError('Pick the columns to turn into rows.');
  const keepCols = t.cols.filter((_, i) => !turn.has(i)); const turnCols = t.cols.filter((_, i) => turn.has(i));
  const N = t.n * turnCols.length; const keepV = keepCols.map(() => new Array(N)); const names = new Array(N); const vals = new Array(N);
  let k = 0; for (let r = 0; r < t.n; r++) for (const c of turnCols) { keepCols.forEach((kc, j) => { keepV[j][k] = kc.v[r]; }); names[k] = c.name; vals[k] = c.v[r]; k++; }
  const types = new Set(turnCols.map((c) => c.type)); const vt = types.size === 1 ? turnCols[0].type : 'text';
  const tmp = { cols: keepCols.slice() };
  const nameCol = { name: uniqueName(tmp, s.name || 'Attribute'), type: 'text', v: names, role: 'dim' }; tmp.cols.push(nameCol);
  const valCol = { name: uniqueName(tmp, s.value || 'Value'), type: vt, v: vt === 'text' && types.size > 1 ? vals.map((x, i) => (x == null ? null : fmt(x, turnCols[i % turnCols.length]))) : vals, role: vt === 'number' ? 'measure' : 'dim', fmt: turnCols[0].fmt };
  return makeTable(t.name, [...keepCols.map((c, j) => withValues(c, keepV[j])), nameCol, valCol]);
};
S.pivot = (t, s) => {
  const rowCols = (Array.isArray(s.rows) ? s.rows : [s.rows]).filter(Boolean).map((n) => t.cols[need(t, n)]);
  const across = t.cols[need(t, s.cols)]; const val = s.values ? t.cols[need(t, s.values)] : null; const fn = s.fn || (val ? 'sum' : 'count');
  const heads = []; const headSet = new Map();
  for (let r = 0; r < t.n; r++) { const h = across.v[r] == null ? '(missing)' : fmt(across.v[r], across); if (!headSet.has(h)) { headSet.set(h, heads.length); heads.push(h); } }
  if (heads.length > 200) throw new StepError(`“${across.name}” has ${heads.length} different values. That is too many columns; pick a column with fewer values.`);
  const groups = new Map(); const order = [];
  for (let r = 0; r < t.n; r++) { const key = JSON.stringify(rowCols.map((c) => c.v[r])); let g = groups.get(key); if (!g) { g = { first: r, cells: heads.map(() => []) }; groups.set(key, g); order.push(g); } const h = headSet.get(across.v[r] == null ? '(missing)' : fmt(across.v[r], across)); g.cells[h].push(val ? val.v[r] : 1); }
  const cols = rowCols.map((c) => withValues(c, order.map((g) => c.v[g.first])));
  const tmp = { cols: cols.slice() };
  heads.forEach((h, j) => { const col = { name: uniqueName(tmp, h), type: 'number', v: order.map((g) => (g.cells[j].length ? aggregateValues(fn, g.cells[j]) : null)), role: 'measure', fmt: val?.fmt && fn !== 'count' ? { ...val.fmt } : { kind: 'number', dec: 0 } }; tmp.cols.push(col); cols.push(col); });
  return makeTable(t.name, cols);
};
S.limit = (t, s) => {
  const n = Math.max(0, Math.min(t.n, Math.round(+s.n || 100)));
  if (s.from === 'bottom') return pickRows(t, Array.from({ length: n }, (_, i) => t.n - n + i));
  if (s.from === 'random') { let seed = s.seed || 12345; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }; const idx = Array.from({ length: t.n }, (_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } return pickRows(t, idx.slice(0, n).sort((a, b) => a - b)); }
  return pickRows(t, Array.from({ length: n }, (_, i) => i));
};
S.bin = (t, s) => {
  const i = need(t, s.col); const c = t.cols[i]; if (c.type !== 'number') throw new StepError(`“${c.name}” is not a number column.`);
  let size = +s.size; if (!(size > 0)) { const mn = aggregateValues('min', c.v), mx = aggregateValues('max', c.v); size = niceStep(((mx ?? 0) - (mn ?? 0)) / (s.count || 10)); }
  const v = c.v.map((x) => (x == null ? null : BIN_LABEL(Math.floor(x / size) * size, Math.floor(x / size) * size + size, c)));
  const order = [...new Set(c.v.filter((x) => x != null).map((x) => Math.floor(x / size)))].sort((a, b) => a - b).map((k) => BIN_LABEL(k * size, k * size + size, c));
  const cols = t.cols.slice(); cols.splice(i + 1, 0, { name: uniqueName(t, s.name || `${c.name} (groups of ${fmt(size, c)})`), type: 'text', v, role: 'dim', order }); return { ...t, cols };
};
S.header = (t) => {
  if (!t.n) return t;
  const names = t.cols.map((c, i) => { const v = c.v[0]; return v == null ? `Column ${i + 1}` : String(c.type === 'text' ? v : fmt(v, c)); });
  const seen = new Map(); const clean = names.map((n) => { const k = n.toLowerCase(); const m = seen.get(k) || 0; seen.set(k, m + 1); return m ? `${n} ${m + 1}` : n; });
  return makeTable(t.name, t.cols.map((c, i) => inferColumn(clean[i], c.v.slice(1).map((x) => (x == null ? null : c.type === 'date' ? isoDate(x) : String(x))))));
};
S.conditional = (t, s, ctx) => {
  // a column whose value depends on rules: [{ col, op, value, then }], else
  const tests = (s.rules || []).map((rule) => ({ f: conditionTest(t, rule, ctx), then: rule.then }));
  const v = new Array(t.n); for (let r = 0; r < t.n; r++) { let out = s.else ?? null; for (const x of tests) if (x.f(r)) { out = x.then; break; } v[r] = out === '' ? null : out; }
  const col = inferColumn(String(s.name || 'Group'), v); col.role = 'dim';
  const cols = t.cols.slice(); const existing = cols.findIndex((x) => x.name.toLowerCase() === col.name.toLowerCase());
  if (existing >= 0) cols[existing] = col; else cols.push(col);
  return { ...t, cols };
};

export function niceStep(raw) {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const p = 10 ** Math.floor(Math.log10(raw)); const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

/** Applies one step. ctx.table(id) gives another table (for joining and appending). */
export function applyStep(t, step, ctx = {}) {
  const fn = S[step.type]; if (!fn) throw new StepError(`Unknown step “${step.type}”.`);
  return fn(t, step, ctx);
}
/**
 * Applies the steps in order. A step that no longer works (a column was renamed in a new file, say) is
 * skipped and reported, so the rest still run. Returns { table, errors: Map(index → message), at: [table after each step] }.
 */
export function runSteps(source, steps, ctx = {}, { keep = false, upto = Infinity } = {}) {
  let t = source; const errors = new Map(); const at = keep ? [] : null;
  for (let i = 0; i < steps.length && i < upto; i++) {
    const s = steps[i];
    if (s.off) { if (at) at.push(t); continue; }
    try { t = applyStep(t, s, ctx); } catch (e) { errors.set(i, e instanceof StepError || e instanceof FormulaError ? e.message : `This step failed: ${e.message}`); }
    if (at) at.push(t);
  }
  return { table: t, errors, at };
}

/* ---------------------------------------------------------- descriptions */
const q = (s) => `“${s}”`;
const list = (a, n = 3) => { const v = a.map((x) => (x == null ? '(missing)' : String(x))); return v.length <= n ? v.join(', ').replace(/, ([^,]*)$/, ' or $1') : `${v.slice(0, n).join(', ')} and ${v.length - n} more`; };
export function describeCond(c) {
  if (c.op === 'formula') return `the formula ${c.formula} is true`;
  const op = FILTER_OPS[c.op] || c.op; const v = c.value;
  switch (c.op) {
    case 'is': case 'isnot': return `${c.col} ${c.op === 'is' ? 'is' : 'is not'} ${list(c.values || [])}`;
    case 'empty': case 'notempty': case 'aboveavg': case 'belowavg': return `${c.col} ${op}`;
    case 'between': return `${c.col} is between ${v ?? '…'} and ${c.value2 ?? '…'}`;
    case 'top': case 'bottom': return `${c.col} ${op} ${v}${c.percent ? '%' : ''}`;
    case 'inlast': return `${c.col} is in the last ${v} ${c.unit || 'day'}${+v === 1 ? '' : 's'}`;
    case 'contains': case 'notcontains': case 'starts': case 'ends': return `${c.col} ${op} ${q(v)}`;
  }
  return `${c.col} ${op} ${v}`;
}
export function describeStep(s, tableName = (id) => id) {
  switch (s.type) {
    case 'filter': { const conds = s.conds || [s]; const body = conds.map(describeCond).join(s.mode === 'any' ? ' or ' : ' and '); return `${s.exclude ? 'Removed' : 'Kept'} rows where ${body}`; }
    case 'sort': { const keys = s.keys || [{ col: s.col, desc: s.desc }]; return `Sorted by ${keys.map((k) => `${k.col} (${k.desc ? 'largest first' : 'smallest first'})`).join(', then ')}`; }
    case 'removeCols': return `Removed ${s.cols.length === 1 ? 'column ' + q(s.cols[0]) : `${s.cols.length} columns: ${list(s.cols)}`}`;
    case 'keepCols': return `Kept ${s.cols.length} column${s.cols.length === 1 ? '' : 's'}: ${list(s.cols)}`;
    case 'moveCol': return `Moved ${q(s.col)}`;
    case 'rename': return `Renamed ${q(s.col)} to ${q(s.to)}`;
    case 'retype': return `Changed ${q(s.col)} to ${TYPES[s.to]?.name.toLowerCase() || s.to}`;
    case 'format': return `Changed how ${q(s.col)} is shown`;
    case 'role': return `Treated ${q(s.col)} as ${s.role === 'dim' ? 'a category' : 'a number to add up'}`;
    case 'fill': return `Filled missing ${q(s.col)} ${{ down: 'from the row above', up: 'from the row below', zero: 'with zero', mean: 'with the average', median: 'with the median', mode: 'with the most common value' }[s.how] || `with ${q(s.value)}`}`;
    case 'replace': return `Replaced ${q(s.find)} with ${s.with === '' || s.with == null ? 'nothing' : q(s.with)} in ${q(s.col)}`;
    case 'text': return `${{ trim: 'Trimmed spaces in', upper: 'Made upper case:', lower: 'Made lower case:', proper: 'Capitalized words in', clean: 'Cleaned' }[s.how] || 'Changed'} ${q(s.col)}`;
    case 'round': return `Rounded ${q(s.col)} to ${s.digits || 0} decimal${s.digits === 1 ? '' : 's'}`;
    case 'split': return `Split ${q(s.col)} at ${{ ' ': 'spaces', ',': 'commas', ';': 'semicolons', '\t': 'tabs', '-': 'dashes', '/': 'slashes', '|': 'bars', '\n': 'line breaks' }[SPLIT_BY[s.by] ?? s.by] || q(s.by)}`;
    case 'extract': return `Added ${DATE_PART_NAMES[s.part]?.toLowerCase() || s.part} from ${q(s.col)}`;
    case 'calc': return `Added ${q(s.name)} = ${s.formula}`;
    case 'dedupe': return s.cols?.length ? `Removed duplicate ${list(s.cols)}` : 'Removed duplicate rows';
    case 'removeEmpty': return s.cols?.length ? `Removed rows with ${list(s.cols)} missing` : 'Removed empty rows';
    case 'group': return `Grouped by ${s.by?.length ? list(s.by, 4) : 'everything'}: ${(s.aggs || []).map((a) => (a.col ? `${(AGG_NAMES[a.fn || 'sum'] || a.fn).toLowerCase()} of ${a.col}` : 'count')).join(', ')}`;
    case 'join': return `Added columns from ${q(tableName(s.table))} where ${s.left} matches ${s.right}${s.how === 'inner' ? ' (only matching rows)' : ''}`;
    case 'append': return `Added the rows of ${q(tableName(s.table))}`;
    case 'unpivot': return `Turned ${list(s.cols)} into rows`;
    case 'pivot': return `Spread ${q(s.cols)} into columns`;
    case 'limit': return `Kept the ${s.from === 'bottom' ? 'last' : s.from === 'random' ? 'random' : 'first'} ${s.n} rows`;
    case 'bin': return `Grouped ${q(s.col)} into ranges`;
    case 'header': return 'Used the first row as column names';
    case 'conditional': return `Added ${q(s.name || 'Group')} from ${s.rules?.length || 0} rule${s.rules?.length === 1 ? '' : 's'}`;
  }
  return s.type;
}
/** Columns a step reads, for warnings when a column is renamed or removed later. */
export const STEP_ICON = { filter: 'list-filter', sort: 'arrow-up-down', removeCols: 'columns-3', keepCols: 'columns-3', moveCol: 'move-horizontal', rename: 'text-cursor-input', retype: 'hash', format: 'percent', role: 'layers', fill: 'arrow-down-to-line', replace: 'replace', text: 'type', round: 'hash', split: 'split', extract: 'calendar', calc: 'calculator', dedupe: 'layers', removeEmpty: 'eraser', group: 'group', join: 'merge', append: 'rows-3', unpivot: 'rows-3', pivot: 'columns-3', limit: 'scissors', bin: 'chart-column', header: 'table', conditional: 'git-merge' };

