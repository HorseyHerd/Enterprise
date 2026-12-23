// Grouping and adding up for Enterprise Data: what every chart, summary table and AI question runs on.
// Groups can be categories, numbers in ranges, or dates by year, quarter, month, week, day or hour
// (or by month of the year, day of the week… to see seasons). Measures can show the value, the share
// of the total, a running total, the change from the previous point or a rank.
import { colIndex, fmt, MONTH_NAMES } from './table.js';
import { aggregateValues } from './expr.js';
import { filterIndex, niceStep } from './steps.js';

const DAY = 864e5;
export const DATE_PARTS = {
  auto: 'Automatic', year: 'Year', quarter: 'Quarter', month: 'Month', week: 'Week', day: 'Day', hour: 'Hour',
  monthOfYear: 'Month of the year', quarterOfYear: 'Quarter of the year', dayOfWeek: 'Day of the week', hourOfDay: 'Hour of the day', exact: 'Exact date',
};
export const AGGS = { sum: 'Total', avg: 'Average', count: 'Count', countd: 'Distinct count', min: 'Smallest', max: 'Largest', median: 'Median', stdev: 'Spread', first: 'First', last: 'Last' };
export const SHOW_AS = { value: 'The value', pctTotal: 'Share of the total', runningTotal: 'Running total', diffPrev: 'Change from the previous', pctChange: '% change from the previous', rank: 'Rank' };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Picks a date period that gives a readable number of points for the range of dates. */
export function autoDatePart(min, max) {
  const span = (max - min) / DAY;
  if (!(span > 0)) return 'day';
  if (span <= 3) return 'hour';
  if (span <= 62) return 'day';
  if (span <= 210) return 'week';
  if (span <= 365 * 4.1) return 'month';
  if (span <= 365 * 15) return 'quarter';
  return 'year';
}
// Parts that only depend on the day are worked out once per day and remembered (a column of
// millions of times usually covers only a few hundred days).
const DAY_PARTS = new Set(['year', 'quarter', 'month', 'week', 'day', 'monthOfYear', 'quarterOfYear', 'dayOfWeek']);
const TRUNC_MEMO = new Map();
export function truncDate(t, part) {
  if (part === 'hour') return t - (((t % 36e5) + 36e5) % 36e5);
  if (part === 'hourOfDay') return Math.floor((((t % DAY) + DAY) % DAY) / 36e5);
  if (!DAY_PARTS.has(part)) return t;
  const di = Math.floor(t / DAY);
  let memo = TRUNC_MEMO.get(part); if (!memo) TRUNC_MEMO.set(part, (memo = new Map()));
  let k = memo.get(di); if (k !== undefined) return k;
  if (memo.size > 100000) memo.clear();
  k = truncDay(di * DAY, part); memo.set(di, k); return k;
}
function truncDay(t, part) {
  const d = new Date(t); const y = d.getUTCFullYear(), m = d.getUTCMonth();
  switch (part) {
    case 'year': return Date.UTC(y, 0, 1);
    case 'quarter': return Date.UTC(y, m - (m % 3), 1);
    case 'month': return Date.UTC(y, m, 1);
    case 'week': { const s = Date.UTC(y, m, d.getUTCDate()); return s - ((d.getUTCDay() + 6) % 7) * DAY; }
    case 'day': return Date.UTC(y, m, d.getUTCDate());
    case 'hour': return t - (((t % 36e5) + 36e5) % 36e5);
    case 'monthOfYear': return m + 1;
    case 'quarterOfYear': return Math.floor(m / 3) + 1;
    case 'dayOfWeek': return ((d.getUTCDay() + 6) % 7) + 1;
    case 'hourOfDay': return d.getUTCHours();
    default: return t;
  }
}
const dfMonth = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dfDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const dfHour = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', timeZone: 'UTC' });
export function datePartLabel(k, part) {
  if (k == null) return '(missing)';
  switch (part) {
    case 'year': return String(new Date(k).getUTCFullYear());
    case 'quarter': { const d = new Date(k); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`; }
    case 'month': return dfMonth.format(k);
    case 'week': return 'Week of ' + dfDay.format(k);
    case 'day': return dfDay.format(k);
    case 'hour': return dfHour.format(k);
    case 'monthOfYear': return MONTH_NAMES[k - 1] || String(k);
    case 'quarterOfYear': return `Q${k}`;
    case 'dayOfWeek': return DOW[k - 1] || String(k);
    case 'hourOfDay': return `${String(k).padStart(2, '0')}:00`;
  }
  return dfDay.format(k);
}
/** Short labels for axes (Jan, Feb… with the year only where it changes). */
export function datePartShort(k, part, prev) {
  if (k == null) return '';
  const d = new Date(k);
  if (part === 'month') { const y = d.getUTCFullYear(); const showY = prev == null || new Date(prev).getUTCFullYear() !== y; return MONTH_NAMES[d.getUTCMonth()] + (showY ? ` ${y}` : ''); }
  if (part === 'day' || part === 'week') return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}`;
  return datePartLabel(k, part);
}

/** Rows that pass the filters (the same conditions as filter steps). */
export function rowsFor(t, filters = [], ctx = {}) {
  const usable = filters.filter((f) => f && f.op !== 'key' && (f.op === 'formula' || colIndex(t, f.col) >= 0) && !(f.op === 'is' && !f.values?.length && !f.allowEmpty));
  let idx = filterIndex(t, usable, ctx);
  // a picked mark on a chart (“this month”, “this range”): rows whose group key matches
  for (const f of filters) {
    if (!f || f.op !== 'key' || colIndex(t, f.col) < 0 || !f.keys?.length) continue;
    const d = dimension(t, { col: f.col, part: f.part, bin: f.bin }, idx); const want = new Set(f.keys.map((k) => JSON.stringify(k ?? null)));
    idx = idx.filter((r) => want.has(JSON.stringify(d.key(r) ?? null)));
  }
  return idx;
}

/** Describes how a dimension groups rows: key(row) → group key, label(key), and whether keys are times. */
export function dimension(t, d, rows) {
  const i = colIndex(t, d.col); if (i < 0) throw new Error(`There is no column called “${d.col}”.`);
  const col = t.cols[i]; const v = col.v;
  if (col.type === 'date') {
    let part = d.part || 'auto';
    if (part === 'auto') { let mn = Infinity, mx = -Infinity; for (const r of rows) { const x = v[r]; if (x != null) { if (x < mn) mn = x; if (x > mx) mx = x; } } part = autoDatePart(mn, mx); }
    const seasonal = /Of/.test(part);
    return { col, name: col.name, part, time: !seasonal && part !== 'exact' ? true : part === 'exact', seasonal, key: (r) => (v[r] == null ? null : truncDate(v[r], part)), label: (k) => datePartLabel(k, part), short: (k, prev) => datePartShort(k, part, prev), type: seasonal ? 'number' : 'date', order: seasonal ? 'num' : 'num' };
  }
  if (col.type === 'number' && (d.bin || (col.role !== 'dim' && d.bin !== false))) {
    let size = typeof d.bin === 'number' ? d.bin : +d.bin?.size || 0;
    if (!size) { let mn = Infinity, mx = -Infinity; for (const r of rows) { const x = v[r]; if (x != null) { if (x < mn) mn = x; if (x > mx) mx = x; } } size = niceStep((mx - mn) / (d.bin?.count || 12)) || 1; }
    return { col, name: col.name, bin: size, key: (r) => (v[r] == null ? null : Math.floor(v[r] / size + 1e-9) * size), label: (k) => (k == null ? '(missing)' : `${fmt(k, col, { short: true })}–${fmt(k + size, col, { short: true })}`), type: 'number', order: 'num' };
  }
  if (col.type === 'number') return { col, name: col.name, key: (r) => v[r], label: (k) => (k == null ? '(missing)' : fmt(k, col)), type: 'number', order: 'num' };
  if (col.type === 'bool') return { col, name: col.name, key: (r) => v[r], label: (k) => (k == null ? '(missing)' : k ? 'Yes' : 'No'), type: 'bool', order: 'num' };
  const ord = col.order ? new Map(col.order.map((x, j) => [x, j])) : null;
  return { col, name: col.name, key: (r) => v[r], label: (k) => (k == null ? '(missing)' : String(k)), type: 'text', order: ord ? 'list' : 'text', rank: ord };
}

const ACC_KEEP = new Set(['median', 'countd', 'stdev', 'first', 'last', 'mode']);
/**
 * Groups rows and adds up measures.
 *   spec.dims: [{ col, part, bin }]   spec.measures: [{ col, agg, show }]   spec.filters: conditions
 *   spec.sort: 'keys' | 'value-desc' | 'value-asc'   spec.top: n (keep the n biggest groups of the first dimension)
 * Returns { dims, measures, groups: [{ k: [...], v: [...], n }], rows: matching row count, total: [...] }.
 */
export function groupBy(t, spec, ctx = {}) {
  const rows = spec.rows || rowsFor(t, spec.filters || [], ctx);
  const dims = (spec.dims || []).map((d) => ({ ...dimension(t, d, rows), spec: d }));
  const measures = (spec.measures || []).map((m) => {
    const agg = m.agg || (m.col ? 'sum' : 'count');
    if (!m.col) return { name: m.as || 'Count', agg: 'count', v: null, col: null, show: m.show || 'value', spec: m };
    const i = colIndex(t, m.col); if (i < 0) throw new Error(`There is no column called “${m.col}”.`);
    const col = t.cols[i];
    if (col.type === 'bool' && (agg === 'avg' || agg === 'sum')) return { name: m.as || col.name, agg, v: col.v.map((x) => (x == null ? null : x ? 1 : 0)), col, show: m.show || 'value', spec: m }; // share or number of Yes
    const a = col.type !== 'number' && !['count', 'countd', 'min', 'max', 'first', 'last'].includes(agg) ? 'count' : agg;
    return { name: m.as || col.name, agg: a, v: col.v, col, show: m.show || 'value', spec: m };
  });
  // groups are found through maps keyed by the values themselves (one map per dimension), so no key text
  // is built for each row
  const root = new Map(); const groups = []; let only = null;
  const nd = dims.length, nm = measures.length; const kb = new Array(nd); const d0 = dims[0];
  const newGroup = (k) => { const g = { k, acc: measures.map((m) => ({ s: 0, c: 0, min: null, max: null, vals: ACC_KEEP.has(m.agg) ? [] : null })), n: 0 }; groups.push(g); return g; };
  for (const r of rows) {
    let g;
    if (nd === 0) g = only || (only = newGroup([]));
    else if (nd === 1) { let x = d0.key(r); if (x === undefined) x = null; g = root.get(x); if (!g) { g = newGroup([x]); root.set(x, g); } }
    else {
      for (let j = 0; j < nd; j++) { const x = dims[j].key(r); kb[j] = x === undefined ? null : x; }
      let node = root; for (let j = 0; j < nd - 1; j++) { let nx = node.get(kb[j]); if (!nx) node.set(kb[j], (nx = new Map())); node = nx; }
      g = node.get(kb[nd - 1]); if (!g) { g = newGroup(kb.slice()); node.set(kb[nd - 1], g); }
    }
    g.n++;
    for (let j = 0; j < nm; j++) {
      const m = measures[j]; const a = g.acc[j];
      if (!m.v) { a.c++; continue; }
      const x = m.v[r]; if (x == null || x === '') continue;
      a.c++;
      if (typeof x === 'number') { a.s += x; if (a.min == null || x < a.min) a.min = x; if (a.max == null || x > a.max) a.max = x; }
      else { if (a.min == null || x < a.min) a.min = x; if (a.max == null || x > a.max) a.max = x; }
      if (a.vals) a.vals.push(x);
    }
  }
  const finish = (m, a) => {
    switch (m.agg) {
      case 'sum': return a.c ? a.s : 0;
      case 'avg': return a.c ? a.s / a.c : null;
      case 'count': return a.c;
      case 'min': return a.min;
      case 'max': return a.max;
      default: return aggregateValues(m.agg, a.vals || []);
    }
  };
  for (const g of groups) { g.v = measures.map((m, j) => finish(m, g.acc[j])); delete g.acc; }
  // order
  const cmpKey = (d) => {
    if (d.order === 'list') return (a, b) => (a == null) - (b == null) || ((d.rank.get(a) ?? 1e9) - (d.rank.get(b) ?? 1e9)) || String(a).localeCompare(String(b));
    if (d.order === 'text') { const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); return (a, b) => (a == null) - (b == null) || (a == null ? 0 : coll.compare(String(a), String(b))); }
    return (a, b) => (a == null) - (b == null) || (a == null ? 0 : a < b ? -1 : a > b ? 1 : 0);
  };
  const cmps = dims.map(cmpKey);
  const byKeys = (a, b) => { for (let j = 0; j < nd; j++) { const c = cmps[j](a.k[j], b.k[j]); if (c) return c; } return 0; };
  const sort = spec.sort || (dims[0]?.time || dims[0]?.order === 'num' || dims[0]?.order === 'list' || dims[0]?.seasonal ? 'keys' : 'keys');
  if (sort === 'value-desc' || sort === 'value-asc') {
    if (nd > 1) {
      // order the first dimension by its total, keep the rest in key order
      const tot = new Map(); for (const g of groups) tot.set(keyOf(g.k[0]), (tot.get(keyOf(g.k[0])) || 0) + (Number(g.v[0]) || 0));
      const dir = sort === 'value-desc' ? -1 : 1;
      groups.sort((a, b) => dir * ((tot.get(keyOf(a.k[0])) || 0) - (tot.get(keyOf(b.k[0])) || 0)) || byKeys(a, b));
    } else { const dir = sort === 'value-desc' ? -1 : 1; groups.sort((a, b) => (a.v[0] == null) - (b.v[0] == null) || dir * ((a.v[0] ?? 0) - (b.v[0] ?? 0)) || byKeys(a, b)); }
  } else groups.sort(byKeys);
  let out = groups;
  if (spec.top && nd >= 1) {
    const tot = new Map(); for (const g of groups) tot.set(keyOf(g.k[0]), (tot.get(keyOf(g.k[0])) || 0) + Math.abs(Number(g.v[0]) || 0));
    const keep = new Set([...tot.entries()].sort((a, b) => b[1] - a[1]).slice(0, spec.top).map((e) => e[0]));
    if (keep.size < tot.size) {
      const rest = groups.filter((g) => !keep.has(keyOf(g.k[0])));
      out = groups.filter((g) => keep.has(keyOf(g.k[0])));
      if (spec.other !== false && measures.every((m) => ['sum', 'count'].includes(m.agg))) {
        const byRest = new Map();
        for (const g of rest) { const k2 = JSON.stringify(g.k.slice(1)); let o = byRest.get(k2); if (!o) { o = { k: [OTHER, ...g.k.slice(1)], v: measures.map(() => 0), n: 0, other: true }; byRest.set(k2, o); } o.n += g.n; g.v.forEach((x, j) => { o.v[j] += Number(x) || 0; }); }
        out = out.concat([...byRest.values()]);
      }
    }
  }
  // show as (worked out along the first dimension, separately for each value of the others)
  measures.forEach((m, j) => {
    if (m.show === 'value') return;
    const series = new Map();
    for (const g of out) { const s = JSON.stringify(g.k.slice(1)); if (!series.has(s)) series.set(s, []); series.get(s).push(g); }
    if (m.show === 'pctTotal') { let total = 0; for (const g of out) total += Number(g.v[j]) || 0; for (const g of out) g.v[j] = total ? (Number(g.v[j]) || 0) / total : null; return; }
    for (const list of series.values()) {
      if (m.show === 'runningTotal') { let s = 0; for (const g of list) { s += Number(g.v[j]) || 0; g.v[j] = s; } }
      else if (m.show === 'diffPrev' || m.show === 'pctChange') { let prev = null; for (const g of list) { const cur = g.v[j]; g.v[j] = prev == null || cur == null ? null : m.show === 'diffPrev' ? cur - prev : prev === 0 ? null : (cur - prev) / Math.abs(prev); prev = cur; } }
      else if (m.show === 'rank') { const sorted = list.slice().sort((a, b) => (b.v[j] ?? -Infinity) - (a.v[j] ?? -Infinity)); sorted.forEach((g, i) => { g.rankTmp = i + 1; }); for (const g of list) { g.v[j] = g.rankTmp; delete g.rankTmp; } }
    }
  });
  const total = measures.map((m, j) => (m.show !== 'value' ? null : m.agg === 'sum' || m.agg === 'count' ? out.reduce((s, g) => s + (Number(g.v[j]) || 0), 0) : null));
  return {
    dims: dims.map((d) => ({ name: d.name, col: d.col, part: d.part, bin: d.bin, time: !!d.time, seasonal: !!d.seasonal, type: d.type, label: (k) => (k === OTHER ? 'Other' : d.label(k)), short: d.short ? (k, p) => (k === OTHER ? 'Other' : d.short(k, p)) : (k) => (k === OTHER ? 'Other' : d.label(k)) })),
    measures: measures.map((m) => ({ name: m.name, agg: m.agg, show: m.show, col: m.col, title: measureTitle(m), fmtv: measureFormat(m) })),
    groups: out, rows: rows.length, total,
  };
}
export const OTHER = '\u0000other';
const keyOf = (k) => (typeof k === 'string' ? 's' + k : String(k));
export function measureTitle(m) {
  if (!m.col) return m.name || 'Count';
  const show = m.show && m.show !== 'value' ? ` (${SHOW_AS[m.show].toLowerCase()})` : '';
  if (m.agg === 'sum' || m.agg === 'none' || (m.spec && m.spec.as)) return m.name + show;
  if (m.col.type === 'bool' && m.agg === 'avg') return `Share of ${m.name}${show}`;
  return `${AGGS[m.agg] || m.agg} of ${m.name}${show}`;
}
/** How to show values of a measure (percent for shares, the column's format for totals…). */
export function measureFormat(m) {
  if (m.show === 'pctTotal' || m.show === 'pctChange') return { type: 'number', fmt: { kind: 'percent', dec: 1 } };
  if (m.show === 'rank' || m.agg === 'count' || m.agg === 'countd') return { type: 'number', fmt: { kind: 'number', dec: 0 } };
  if (!m.col) return { type: 'number', fmt: { kind: 'number', dec: 0 } };
  if (m.col.type === 'date' && ['min', 'max', 'first', 'last'].includes(m.agg)) return m.col;
  if (m.col.type === 'bool') return { type: 'number', fmt: m.agg === 'avg' ? { kind: 'percent', dec: 1 } : { kind: 'number', dec: 0 } };
  if (m.col.type !== 'number') return { type: 'number', fmt: { kind: 'number', dec: 0 } };
  const f = { ...(m.col.fmt || { kind: 'number' }) };
  if ((m.agg === 'avg' || m.agg === 'median' || m.agg === 'stdev') && f.kind !== 'currency') f.dec = Math.max(1, f.dec || 0); // money keeps its own decimals
  return { type: 'number', fmt: f };
}
export const fmtMeasure = (m, v, short = false) => fmt(v, m.fmtv || { type: 'number' }, { short });

/** A small, readable table of a grouping (for the AI and for “Show data”). */
export function groupTable(res, { limit = 200 } = {}) {
  const head = [...res.dims.map((d) => d.name + (d.part && d.part !== 'exact' ? ` (${(DATE_PARTS[d.part] || d.part).toLowerCase()})` : '')), ...res.measures.map((m) => m.title)];
  const rows = res.groups.slice(0, limit).map((g) => [...g.k.map((k, j) => res.dims[j].label(k)), ...g.v.map((v, j) => (v == null ? '' : fmtMeasure(res.measures[j], v)))]);
  return { head, rows, more: Math.max(0, res.groups.length - limit) };
}

