// Statistics for Enterprise Data: column profiles, nice axis scales, correlation, trend lines, forecasts,
// outliers, what drives a number, and automatic insights written in plain language. Everything is worked
// out on this computer from the real data, so the numbers can be trusted.
import { fmt, compact, colIndex, MONTH_FULL } from './table.js';
import { quantileOf } from './expr.js';
import { groupBy, autoDatePart, truncDate, datePartLabel } from './aggregate.js';
import { niceStep } from './steps.js';

const DAY = 864e5;
const finite = (v) => { const out = []; for (const x of v) if (typeof x === 'number' && Number.isFinite(x)) out.push(x); return out; };
const mean = (a) => { let s = 0; for (const x of a) s += x; return a.length ? s / a.length : null; };
const sd = (a, m = mean(a)) => { if (a.length < 2) return 0; let s = 0; for (const x of a) s += (x - m) ** 2; return Math.sqrt(s / (a.length - 1)); };
const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const filled = (v) => { let n = 0; for (let i = 0; i < v.length; i++) if (v[i] != null && v[i] !== '') n++; return n; };
/** How many different filled values there are, counting no further than limit. */
const distinctUpTo = (v, limit) => { const s = new Set(); for (let i = 0; i < v.length; i++) { const x = v[i]; if (x != null && !s.has(x)) { s.add(x); if (s.size >= limit) break; } } return s.size; };
/** Number of rows that repeat an earlier row exactly (rows are hashed first; only rows with the same hash are compared). */
export function duplicateRows(t) {
  const n = t.n, cols = t.cols; const hashes = new Int32Array(n);
  for (const c of cols) {
    const v = c.v; const ids = new Map();
    for (let r = 0; r < n; r++) {
      const x = v[r]; let code;
      if (x == null) code = 0x9e3779b1;
      else if (typeof x === 'number') { code = (x * 1000003) | 0; code ^= (x / 4294967296) | 0; }
      else if (typeof x === 'boolean') code = x ? 0x51ed27 : 0x2f6b1d;
      else { code = ids.get(x); if (code === undefined) { code = (ids.size + 1) * 0x27d4eb2d; ids.set(x, code); } }
      hashes[r] = Math.imul(hashes[r] ^ code, 0x01000193) + 0x7f4a7c15 | 0;
    }
  }
  // an open-addressing table of row numbers (0 = empty slot), probed by hash
  const same = (a, b) => { for (const c of cols) { const x = c.v[a], y = c.v[b]; if (x !== y && !(x == null && y == null)) return false; } return true; };
  const size = 2 ** Math.ceil(Math.log2(n * 2 + 2)); const mask = size - 1; const slots = new Int32Array(size); let dup = 0;
  for (let r = 0; r < n; r++) {
    const h = hashes[r]; let i = (h ^ (h >>> 15)) & mask; let found = false;
    while (slots[i]) { const s2 = slots[i] - 1; if (hashes[s2] === h && same(s2, r)) { found = true; break; } i = (i + 1) & mask; }
    if (found) dup++; else slots[i] = r + 1;
  }
  return dup;
}

/* ---------------------------------------------------------------- scales */
/** Rounded axis limits and tick marks for a range of numbers. */
export function niceScale(lo, hi, count = 5, { zero = true } = {}) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  if (zero) { if (lo > 0 && lo < hi * 0.6) lo = 0; if (hi < 0 && hi > lo * 0.6) hi = 0; }
  if (lo === hi) { if (lo === 0) hi = 1; else { const p = Math.abs(lo) * 0.1; lo -= p; hi += p; } }
  const step = niceStep((hi - lo) / Math.max(1, count));
  const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
  const ticks = []; for (let x = a; x <= b + step * 1e-6; x += step) ticks.push(Math.abs(x) < step * 1e-9 ? 0 : +x.toPrecision(12));
  return { lo: a, hi: b, step, ticks };
}
/** Tick marks for a time axis at calendar boundaries (years, quarters, months, weeks, days, hours). */
export function timeTicks(lo, hi, max = 8) {
  const span = hi - lo; if (!(span > 0)) return { ticks: [lo], unit: 'day' };
  const units = [['hour', 36e5, 1], ['hour', 36e5, 3], ['hour', 36e5, 6], ['hour', 36e5, 12], ['day', DAY, 1], ['day', DAY, 2], ['week', 7 * DAY, 1], ['week', 7 * DAY, 2], ['month', 30.4 * DAY, 1], ['month', 30.4 * DAY, 2], ['month', 30.4 * DAY, 3], ['month', 30.4 * DAY, 6], ['year', 365.25 * DAY, 1], ['year', 365.25 * DAY, 2], ['year', 365.25 * DAY, 5], ['year', 365.25 * DAY, 10], ['year', 365.25 * DAY, 25], ['year', 365.25 * DAY, 50], ['year', 365.25 * DAY, 100]];
  const [unit, , k] = units.find(([, s, m]) => span / (s * m) <= max) || units[units.length - 1];
  const ticks = []; let t = truncDate(lo, unit === 'week' ? 'week' : unit === 'hour' ? 'hour' : unit === 'day' ? 'day' : unit === 'month' ? 'month' : 'year');
  const step = (x) => { const d = new Date(x); if (unit === 'month') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1); if (unit === 'year') return Date.UTC(d.getUTCFullYear() + k, 0, 1); return x + k * (unit === 'week' ? 7 * DAY : unit === 'day' ? DAY : 36e5); };
  if (unit === 'month') { const d = new Date(t); t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - (d.getUTCMonth() % k), 1); }
  if (unit === 'year') { const y = new Date(t).getUTCFullYear(); t = Date.UTC(Math.floor(y / k) * k, 0, 1); }
  for (let i = 0; t <= hi && i < 200; i++, t = step(t)) if (t >= lo) ticks.push(t);
  return { ticks, unit, k };
}

/* --------------------------------------------------------------- profiles */
/** A summary of one column: how full it is, its range and spread, its most common values. */
export function profile(col, { bins = 24 } = {}) {
  const v = col.v; const n = v.length; let missing = 0;
  const out = { name: col.name, type: col.type, n, missing: 0, filled: 0, bad: col.badCount || 0 };
  if (col.type === 'number' || col.type === 'date') {
    // one pass to collect the numbers (and their sum, zeros and negatives), then one sort gives the
    // smallest, largest, quartiles and the number of different values (neighbors that differ)
    const a = new Float64Array(n); let k = 0, sum = 0, zeros = 0, negatives = 0;
    for (let i = 0; i < n; i++) {
      const x = v[i]; if (x == null || x === '') { missing++; continue; }
      if (typeof x === 'number' && Number.isFinite(x)) { a[k++] = x; sum += x; if (x === 0) zeros++; else if (x < 0) negatives++; }
    }
    const xs = a.subarray(0, k);
    let m = null, spread = 0;
    if (col.type === 'number' && k) { m = sum / k; if (k > 1) { let ss = 0; for (let i = 0; i < k; i++) { const d = xs[i] - m; ss += d * d; } spread = Math.sqrt(ss / (k - 1)); } }
    const sorted = xs.sort();
    const q = (p) => { if (!k) return null; const i = (k - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); };
    Object.assign(out, { min: k ? sorted[0] : null, max: k ? sorted[k - 1] : null, median: q(0.5), q1: q(0.25), q3: q(0.75) });
    if (col.type === 'number') Object.assign(out, { mean: m, sum, sd: spread, zeros, negatives });
    let distinct = k ? 1 : 0; for (let i = 1; i < k; i++) if (sorted[i] !== sorted[i - 1]) distinct++;
    out.distinct = distinct;
    out.hist = histogram(sorted, { bins, date: col.type === 'date', lo: k ? sorted[0] : undefined, hi: k ? sorted[k - 1] : undefined });
  } else {
    const counts = new Map(); const isBool = col.type === 'bool'; let len = 0, c = 0;
    for (let i = 0; i < n; i++) {
      const x = v[i]; if (x == null || x === '') { missing++; continue; }
      const key = isBool ? (x ? 'Yes' : 'No') : x; counts.set(key, (counts.get(key) || 0) + 1);
      if (typeof x === 'string') { len += x.length; c++; }
    }
    out.distinct = counts.size;
    out.top = [...counts.entries()].sort((a2, b2) => b2[1] - a2[1]).slice(0, 12).map(([value, count]) => ({ value, count }));
    if (col.type === 'text') out.avgLength = c ? len / c : 0;
  }
  out.missing = missing; out.filled = n - missing;
  out.unique = out.distinct === out.filled && out.filled > 0;
  return out;
}
export function histogram(xs, { bins = 20, date = false, lo, hi } = {}) {
  if (!xs.length) return { edges: [], counts: [], step: 0 };
  let mn = lo ?? Infinity, mx = hi ?? -Infinity; if (lo == null || hi == null) for (const x of xs) { if (x < mn) mn = x; if (x > mx) mx = x; }
  if (mn === mx) return { edges: [mn, mn + 1], counts: [xs.length], step: 1 };
  let step;
  if (date) { const span = mx - mn; const units = [36e5, 6 * 36e5, DAY, 7 * DAY, 30.4375 * DAY, 91.3 * DAY, 365.25 * DAY]; step = units.find((u) => span / u <= bins * 1.5) || 365.25 * DAY * Math.ceil(span / (365.25 * DAY * bins)); }
  else step = niceStep((mx - mn) / bins);
  const start = Math.floor(mn / step) * step; const k = Math.max(1, Math.ceil((mx - start) / step + 1e-9)); const counts = new Array(k).fill(0);
  for (const x of xs) { let i = Math.floor((x - start) / step); if (i >= k) i = k - 1; if (i < 0) i = 0; counts[i]++; }
  return { edges: Array.from({ length: k + 1 }, (_, i) => start + i * step), counts, step };
}

/* ------------------------------------------------------------ relationships */
export function pearson(xs, ys) {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue; n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y; }
  if (n < 3) return { r: null, n };
  const cov = sxy - (sx * sy) / n, vx = sxx - (sx * sx) / n, vy = syy - (sy * sy) / n;
  if (vx <= 0 || vy <= 0) return { r: null, n };
  return { r: cov / Math.sqrt(vx * vy), n };
}
/** Fits a trend line. kind: linear, exponential, polynomial (curved) or log. Returns { predict, r2, text }. */
export function fitTrend(xs, ys, kind = 'linear') {
  const P = []; for (let i = 0; i < xs.length; i++) { const x = xs[i], y = ys[i]; if (Number.isFinite(x) && Number.isFinite(y)) P.push([x, y]); }
  if (P.length < 2) return null;
  const x0 = P[0][0]; const sc = Math.max(1, Math.abs(P[P.length - 1][0] - x0)); // scale x for stability (dates are big numbers)
  const X = P.map((p) => (p[0] - x0) / sc), Y = P.map((p) => p[1]);
  const r2of = (pred) => { const m = mean(Y); let ss = 0, sr = 0; for (let i = 0; i < Y.length; i++) { ss += (Y[i] - m) ** 2; sr += (Y[i] - pred(P[i][0])) ** 2; } return ss ? 1 - sr / ss : 1; };
  if (kind === 'exponential') {
    if (Y.some((y) => y <= 0)) return fitTrend(xs, ys, 'linear');
    const l = linear(X, Y.map(Math.log)); if (!l) return null;
    const predict = (x) => Math.exp(l.b + l.m * ((x - x0) / sc));
    const growth = Math.exp(l.m / sc) - 1;
    return { kind, predict, r2: r2of(predict), slope: growth, text: `grows ${pct(growth * (sc / Math.max(1, P.length - 1)), 1)} per step` };
  }
  if (kind === 'polynomial') {
    const c = polyfit(X, Y, 2); if (!c) return fitTrend(xs, ys, 'linear');
    const predict = (x) => { const t = (x - x0) / sc; return c[0] + c[1] * t + c[2] * t * t; };
    return { kind, predict, r2: r2of(predict), text: 'curved trend' };
  }
  if (kind === 'log') {
    if (X.some((x) => x <= 0 && x !== 0)) return fitTrend(xs, ys, 'linear');
    const l = linear(X.map((x) => Math.log(x + 1)), Y); if (!l) return null;
    const predict = (x) => l.b + l.m * Math.log((x - x0) / sc + 1);
    return { kind, predict, r2: r2of(predict), text: 'levels off' };
  }
  const l = linear(X, Y); if (!l) return null;
  const predict = (x) => l.b + l.m * ((x - x0) / sc);
  return { kind: 'linear', predict, r2: r2of(predict), slope: l.m / sc, intercept: l.b - (l.m / sc) * x0 };
}
function linear(X, Y) {
  const n = X.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sx += X[i]; sy += Y[i]; sxx += X[i] * X[i]; sxy += X[i] * Y[i]; }
  const d = n * sxx - sx * sx; if (Math.abs(d) < 1e-12) return null;
  const m = (n * sxy - sx * sy) / d; return { m, b: (sy - m * sx) / n };
}
function polyfit(X, Y, deg) {
  const k = deg + 1; const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
  for (let i = 0; i < X.length; i++) { const p = [1]; for (let j = 1; j < 2 * k; j++) p.push(p[j - 1] * X[i]); for (let r = 0; r < k; r++) { for (let c = 0; c < k; c++) A[r][c] += p[r + c]; A[r][k] += p[r] * Y[i]; } }
  for (let c = 0; c < k; c++) { let piv = c; for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r; [A[c], A[piv]] = [A[piv], A[c]]; if (Math.abs(A[c][c]) < 1e-12) return null; for (let r = 0; r < k; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j]; } }
  return A.map((row, i) => row[k] / A[i][i]);
}
export function movingAverage(ys, w = 3) { const out = []; for (let i = 0; i < ys.length; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - w + 1); j <= i; j++) if (Number.isFinite(ys[j])) { s += ys[j]; c++; } out.push(i >= w - 1 && c ? s / c : null); } return out; }

/* --------------------------------------------------------------- forecasts */
/** How many points make one season for a date period (12 months, 4 quarters, 7 days…). */
export const seasonFor = (part, n) => ({ month: 12, quarter: 4, day: 7, hour: 24, week: 52 }[part] && n >= 2 * ({ month: 12, quarter: 4, day: 7, hour: 24, week: 52 }[part]) ? { month: 12, quarter: 4, day: 7, hour: 24, week: 52 }[part] : 0);
/**
 * Forecasts the next values of an evenly spaced series with exponential smoothing (Holt-Winters when there
 * are at least two seasons of data). Returns { values, lower, upper, season, method } or null.
 */
export function forecast(ys, periods = 6, season = 0) {
  const y = ys.map((v) => (Number.isFinite(v) ? v : null));
  for (let i = 1; i < y.length; i++) if (y[i] == null) y[i] = y[i - 1]; // carry gaps
  while (y.length && y[0] == null) y.shift();
  const n = y.length; if (n < 4) return null;
  const useSeason = season > 1 && n >= 2 * season;
  const grid = [0.1, 0.2, 0.3, 0.5, 0.7, 0.9]; const betas = [0.02, 0.1, 0.2, 0.4]; const gammas = useSeason ? [0.05, 0.2, 0.4] : [0];
  let best = null;
  for (const a of grid) for (const b of betas) for (const g of gammas) {
    const r = holt(y, a, b, g, useSeason ? season : 0, periods); if (r && (!best || r.sse < best.sse)) best = { ...r, a, b, g };
  }
  if (!best) return null;
  const rmse = Math.sqrt(best.sse / Math.max(1, best.count));
  const lower = best.f.map((v, h) => v - 1.645 * rmse * Math.sqrt(1 + h * 0.35));
  const upper = best.f.map((v, h) => v + 1.645 * rmse * Math.sqrt(1 + h * 0.35));
  return { values: best.f, lower, upper, season: useSeason ? season : 0, method: useSeason ? 'Holt-Winters (with seasons)' : 'Holt (trend)', rmse };
}
function holt(y, a, b, g, m, H) {
  const n = y.length; let level, trend; const s = new Array(n + H).fill(0);
  if (m) {
    const first = mean(y.slice(0, m)), second = mean(y.slice(m, 2 * m)); level = first; trend = (second - first) / m;
    for (let i = 0; i < m; i++) s[i] = y[i] - first;
  } else { level = y[0]; trend = y[1] - y[0]; }
  let sse = 0, count = 0;
  for (let t = m ? m : 1; t < n; t++) {
    const season = m ? s[t - m] : 0; const pred = level + trend + season; const e = y[t] - pred; sse += e * e; count++;
    const L = a * (y[t] - season) + (1 - a) * (level + trend); trend = b * (L - level) + (1 - b) * trend; level = L;
    if (m) s[t] = g * (y[t] - level) + (1 - g) * season;
  }
  const f = []; for (let h = 1; h <= H; h++) f.push(level + h * trend + (m ? s[n - m + ((h - 1) % m)] : 0));
  return Number.isFinite(sse) ? { f, sse, count } : null;
}

/* ------------------------------------------------------------- outliers */
export function outlierFences(xs) {
  if (xs.length < 8) return null;
  const a = Float64Array.from(xs).sort(); const q = (p) => { const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return a[lo] + (a[hi] - a[lo]) * (i - lo); };
  const q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1; if (!(iqr > 0)) return null;
  return { lo: q1 - 1.5 * iqr, hi: q3 + 1.5 * iqr, q1, q3 };
}

/* --------------------------------------------------------- helper choice */
const MEASURE_WORDS = ['revenue', 'sales', 'amount', 'total', 'profit', 'income', 'price', 'cost', 'spend', 'value', 'margin', 'turnover', 'earnings', 'units', 'quantity', 'qty', 'orders', 'visits', 'views', 'clicks', 'users', 'sessions', 'sign-ups', 'signups', 'score', 'exam', 'count', 'hours', 'duration', 'weight', 'rating'];
/** The numbers people most likely care about, best first. */
export function mainMeasures(t) {
  const ms = t.cols.filter((c) => c.type === 'number' && c.role !== 'dim');
  const score = (c) => {
    let s = 0; const low = c.name.toLowerCase(); const k = MEASURE_WORDS.findIndex((w) => low.includes(w));
    if (k >= 0) s += 10 - Math.min(9, k / 4);
    if (c.fmt?.kind === 'currency') s += 4; if (c.fmt?.kind === 'percent') s -= 2;
    s += (filled(c.v) / Math.max(1, c.v.length)) * 2; if (c.formula) s += 1; return s;
  };
  const scores = new Map(ms.map((c) => [c, score(c)]));
  return ms.slice().sort((a, b) => scores.get(b) - scores.get(a));
}
export function categoryCols(t, max = 60) {
  return t.cols.filter((c) => (c.type === 'text' || c.type === 'bool' || (c.type === 'number' && c.role === 'dim' && !/id$|^id|code|zip|phone/i.test(c.name)))).map((c) => ({ c, d: distinctUpTo(c.v, max + 1) })).filter((x) => x.d >= 2 && x.d <= max && x.d < t.n * 0.9).sort((a, b) => a.d - b.d).map((x) => x.c);
}
export const dateCols = (t) => t.cols.filter((c) => c.type === 'date' && c.v.some((x) => x != null));

/* ------------------------------------------------------------- insights */
/**
 * Looks for things worth knowing in a table: trends over time, the biggest contributors, unequal groups,
 * strong relationships, unusual values and gaps in the data. Each insight has a sentence and a chart.
 */
export function insights(t, { max = 14 } = {}) {
  const out = []; const add = (x) => out.push({ id: `${x.kind}:${(x.cols || []).join('|')}`, ...x });
  if (!t.n) return out;
  const measures = mainMeasures(t).slice(0, 3); const cats = categoryCols(t).slice(0, 6); const dates = dateCols(t).slice(0, 1);
  const addable = measures.filter(isAdditive); const averaged = measures.filter((m) => !isAdditive(m));
  const m0 = addable[0] || null; // what to add up; without one, count rows
  const mm0 = m0 ? { col: m0.name, agg: 'sum' } : { agg: 'count', as: 'Rows' };
  const label0 = m0 ? m0.name : 'Number of rows';
  const two = (c, a, b) => { const short = Math.max(Math.abs(a), Math.abs(b)) >= 10000; return [c ? fmt(a, c, { short }) : (short ? compact(a) : a.toLocaleString()), c ? fmt(b, c, { short }) : (short ? compact(b) : b.toLocaleString())]; };
  const vf = (c, v) => fmt(v, c, { short: Math.abs(v) >= 10000 });
  const nameOf = (g, k, c) => { const l = g.dims[0].label(k); return c.type === 'text' ? l : `${c.name}: ${l}`; };
  // 1) change over time
  for (const d of dates) {
    const dv = d.v.filter((x) => x != null); if (dv.length < 6) continue;
    let mn = Infinity, mx = -Infinity; for (const x of dv) { if (x < mn) mn = x; if (x > mx) mx = x; }
    const part = autoDatePart(mn, mx); if (part === 'hour') continue;
    const g = groupBy(t, { dims: [{ col: d.name, part }], measures: [mm0] });
    const pts = g.groups.filter((x) => x.k[0] != null); if (pts.length < 4) continue;
    const ys = pts.map((x) => x.v[0]);
    const fit = fitTrend(pts.map((x) => x.k[0]), ys, 'linear');
    if (fit && fit.r2 >= 0.35) {
      const a = fit.predict(pts[0].k[0]), b = fit.predict(pts[pts.length - 1].k[0]);
      const ch = a > 0 ? (b - a) / a : null;
      if (ch != null && Math.abs(ch) >= 0.08) add({ kind: 'trend', score: 9 + Math.min(4, Math.abs(ch) * 3) * fit.r2, icon: ch > 0 ? 'trending-up' : 'trending-down', title: `${label0} ${ch > 0 ? 'is growing' : 'is falling'}`, text: `${label0} ${ch > 0 ? 'rose' : 'fell'} about ${pct(Math.abs(ch))} from ${datePartLabel(pts[0].k[0], part)} to ${datePartLabel(pts[pts.length - 1].k[0], part)} (trend line, R² ${fit.r2.toFixed(2)}).`, cols: [d.name, label0], chart: { type: 'line', x: { col: d.name, part }, y: [mm0], trend: 'linear' } });
    }
    let hi = pts[0], lo = pts[0]; for (const p of pts) { if (p.v[0] > hi.v[0]) hi = p; if (p.v[0] < lo.v[0]) lo = p; }
    if (pts.length >= 6 && hi.v[0] > 0) { const [h, l] = two(m0, hi.v[0], lo.v[0]); add({ kind: 'peak', score: 6, icon: 'crown', title: `Best ${part}: ${datePartLabel(hi.k[0], part)}`, text: `${label0} peaked in ${datePartLabel(hi.k[0], part)} at ${h}. The lowest was ${datePartLabel(lo.k[0], part)} (${l}).`, cols: [d.name, label0], chart: { type: 'column', x: { col: d.name, part }, y: [mm0] } }); }
    if (part === 'month' && pts.length >= 24) {
      const s = groupBy(t, { dims: [{ col: d.name, part: 'monthOfYear' }], measures: [mm0] });
      const vals = s.groups.map((x) => x.v[0]); const avg = mean(vals); const top = s.groups.reduce((x, y) => (y.v[0] > x.v[0] ? y : x));
      if (avg > 0 && top.v[0] > avg * 1.25) add({ kind: 'season', score: 7, icon: 'calendar', title: `${MONTH_FULL[top.k[0] - 1]} is the busiest month`, text: `Across the years, ${MONTH_FULL[top.k[0] - 1]} is ${pct(top.v[0] / avg - 1)} above an average month for ${label0}.`, cols: [d.name, label0], chart: { type: 'column', x: { col: d.name, part: 'monthOfYear' }, y: [mm0] } });
    }
  }
  // 2) biggest contributors and concentration (only for numbers that add up, or row counts)
  const seenSplit = [];
  const sameSplit = (c) => { const key = partitionKey(t, c); if (seenSplit.includes(key)) return true; seenSplit.push(key); return false; };
  for (const c of cats) {
    if (sameSplit(c)) continue;
    const g = groupBy(t, { dims: [{ col: c.name, bin: false }], measures: [mm0], sort: 'value-desc' });
    const total = g.groups.reduce((s2, x) => s2 + Math.max(0, x.v[0] || 0), 0); if (!(total > 0) || g.groups.length < 2) continue;
    const top = g.groups[0]; const share = top.v[0] / total; const fair = 1 / g.groups.length;
    const what = m0 ? m0.name : 'the rows';
    const topTitle = c.type === 'text' ? `${g.dims[0].label(top.k[0])} leads ${c.name}` : m0 ? `${c.name} ${g.dims[0].label(top.k[0])} has the most ${m0.name}` : `Most rows have ${c.name}: ${g.dims[0].label(top.k[0])}`;
    if (share >= Math.max(0.3, fair * 1.6) && share < 0.97) add({ kind: 'top', score: 7 + share * 4, icon: 'crown', title: topTitle, text: `${nameOf(g, top.k[0], c)} has ${pct(share)} of ${what}${g.groups.length > 2 ? `, more than ${nameOf(g, g.groups[1].k[0], c)} (${pct(g.groups[1].v[0] / total)})` : ''}.`, cols: [c.name, label0], chart: { type: g.groups.length <= 6 ? 'donut' : 'bar', x: { col: c.name }, y: [mm0], sort: 'value-desc', top: 12 } });
    if (g.groups.length >= 8) {
      const k = Math.max(1, Math.round(g.groups.length * 0.2)); let s2 = 0; for (let i = 0; i < k; i++) s2 += Math.max(0, g.groups[i].v[0]);
      if (s2 / total >= 0.6) add({ kind: 'pareto', score: 7 + (s2 / total - 0.6) * 8, icon: 'chart-column', title: `A few ${c.name} values make most of it`, text: `The top ${k} of ${g.groups.length} ${c.name} values (${pct(k / g.groups.length)}) have ${pct(s2 / total)} of ${what}.`, cols: [c.name, label0], chart: { type: 'bar', x: { col: c.name }, y: [mm0], sort: 'value-desc', top: 15 } });
    }
  }
  // 3) averages that differ between groups (prices, scores, rates: numbers you average, not add up)
  for (const m of averaged.slice(0, 2)) {
    const seen = [];
    for (const c of cats) {
      const eta = etaSquared(t, c, m); if (eta == null || eta < 0.06 || eta > 0.8) continue; // over 0.8 the number is probably worked out from the group
      const g = groupBy(t, { dims: [{ col: c.name, bin: false }], measures: [{ col: m.name, agg: 'avg' }, { agg: 'count' }] });
      const groups = g.groups.filter((x) => x.v[0] != null && x.v[1] >= Math.max(3, t.n * 0.02)); if (groups.length < 2 || groups.length > 12) continue;
      const sig = groups.map((x) => Math.round(x.v[0] * 1000)).sort((a2, b2) => a2 - b2).join(','); if (seen.includes(sig)) continue; seen.push(sig);
      groups.sort((a2, b2) => b2.v[0] - a2.v[0]); const hi = groups[0], lo = groups[groups.length - 1];
      if (!(lo.v[0] > 0)) continue; const diff = hi.v[0] / lo.v[0] - 1; if (diff < 0.1) continue;
      const [h, l] = two(m, hi.v[0], lo.v[0]);
      add({ kind: 'diff', score: 6 + Math.min(5, eta * 12), icon: 'arrow-up-down', title: `${m.name} depends on ${c.name}`, text: `The average ${m.name} for ${nameOf(g, hi.k[0], c)} (${h}) is ${pct(diff)} higher than for ${nameOf(g, lo.k[0], c)} (${l}).`, cols: [c.name, m.name], chart: { type: 'column', x: { col: c.name }, y: [{ col: m.name, agg: 'avg' }], sort: 'value-desc', ref: 'average' } });
    }
  }
  // 4) strong relationships between numbers
  const nums = mainMeasures(t).slice(0, 6);
  for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) {
    const { r, n } = pearson(nums[i].v, nums[j].v); if (r == null || n < 10 || Math.abs(r) < 0.6 || Math.abs(r) > 0.995) continue;
    if ((nums[i].formula && nums[i].formula.includes(nums[j].name)) || (nums[j].formula && nums[j].formula.includes(nums[i].name))) continue;
    const [x, y] = isAdditive(nums[i]) && !isAdditive(nums[j]) ? [nums[j], nums[i]] : [nums[i], nums[j]];
    add({ kind: 'corr', score: 5 + Math.abs(r) * 4, icon: 'chart-scatter', title: `${x.name} and ${y.name} ${r > 0 ? 'rise together' : 'move in opposite ways'}`, text: `When ${x.name} is higher, ${y.name} tends to be ${r > 0 ? 'higher' : 'lower'} (correlation ${r.toFixed(2)} over ${n.toLocaleString()} rows). That alone does not prove one causes the other.`, cols: [x.name, y.name], chart: { type: 'scatter', x: { col: x.name, bin: false }, y: [{ col: y.name, agg: 'none' }], trend: 'linear' } });
  }
  // 5) unusual values and negatives
  for (const m of measures) {
    const xs = finite(m.v); if (!xs.length) continue;
    const neg = xs.filter((x) => x < 0).length;
    if (neg && neg <= xs.length * 0.02) add({ kind: 'negative', score: 6.5, icon: 'circle-alert', title: `${neg} negative ${m.name} value${neg === 1 ? '' : 's'}`, text: `${neg.toLocaleString()} row${neg === 1 ? ' has' : 's have'} a ${m.name} below zero while the rest are positive. They may be refunds or typing mistakes.`, cols: [m.name], filter: { col: m.name, op: '<', value: 0 } });
    if (distinctUpTo(xs, 12) < 12) continue;
    const f = outlierFences(xs); if (!f) continue;
    const hi = xs.filter((x) => x > f.hi).length, lo = xs.filter((x) => x < f.lo && !(x < 0 && neg)).length; const k = hi + lo;
    if (k && k <= xs.length * 0.03) add({ kind: 'outliers', score: 5 + Math.min(2, k / 10), icon: 'triangle-alert', title: `${k} unusual ${m.name} value${k === 1 ? '' : 's'}`, text: `${k.toLocaleString()} row${k === 1 ? ' has' : 's have'} a ${m.name} far from the rest (${hi ? `above ${vf(m, f.hi)}` : ''}${hi && lo ? ' or ' : ''}${lo ? `below ${vf(m, f.lo)}` : ''}). Check them before you trust averages.`, cols: [m.name], chart: { type: 'box', y: [{ col: m.name, agg: 'none' }] }, filter: { col: m.name, op: hi ? '>' : '<', value: hi ? f.hi : f.lo } });
  }
  // 6) gaps and duplicates
  for (const c of t.cols) { const miss = t.n - filled(c.v); if (miss && miss / t.n >= 0.05) add({ kind: 'missing', score: 3 + Math.min(3, (miss / t.n) * 6), icon: 'circle-alert', title: `${c.name} is often missing`, text: `${c.name} is missing in ${miss.toLocaleString()} rows (${pct(miss / t.n)}). Fill it in or filter those rows out in the table.`, cols: [c.name] }); }
  { const dup = duplicateRows(t); if (dup) add({ kind: 'dupes', score: 4, icon: 'layers', title: `${dup} duplicate row${dup === 1 ? '' : 's'}`, text: `${dup.toLocaleString()} row${dup === 1 ? ' is an exact copy' : 's are exact copies'} of another row. Remove them with Clean up → Remove duplicates if they are mistakes.`, cols: [] }); }
  // keep a mix: no kind takes over the list
  const CAP = { trend: 2, peak: 1, season: 1, top: 3, pareto: 2, diff: 4, corr: 2, outliers: 2, negative: 2, missing: 3, dupes: 1 };
  const used = {}; const picked = [];
  for (const x of out.sort((a2, b2) => b2.score - a2.score)) { used[x.kind] = (used[x.kind] || 0) + 1; if (used[x.kind] <= (CAP[x.kind] || 2)) picked.push(x); }
  return picked.slice(0, max);
}
const NON_ADDITIVE = /(price|rate|ratio|score|exam|grade|rating|avg|average|mean|median|percent|pct|age\b|temperature|temp\b|size|sq ?ft|area|year|latitude|longitude|\blat\b|\blon\b|minutes on|days on|attendance|homework|per |index|level|speed|height|weight|bmi|balance|rank|probability|share)/i;
/** True for numbers it makes sense to add up (sales, visits, units), false for ones to average (prices, scores, rates). */
export const isAdditive = (c) => c && c.type === 'number' && c.fmt?.kind !== 'percent' && !NON_ADDITIVE.test(c.name);
const partitionKey = (t, c) => { const first = new Map(); const ids = new Array(Math.min(t.n, 4000)); for (let r = 0; r < ids.length; r++) { const k = c.v[r]; if (!first.has(k)) first.set(k, first.size); ids[r] = first.get(k); } return ids.join(','); };
function etaSquared(t, cat, m) {
  // two passes with running sums: group means first, then the spread around the overall mean
  const groups = new Map(); let N = 0, S = 0; const y = m.v, kv = cat.v;
  for (let r = 0; r < t.n; r++) { const v = y[r], k = kv[r]; if (typeof v !== 'number' || k == null) continue; N++; S += v; let g = groups.get(k); if (!g) groups.set(k, (g = { s: 0, c: 0 })); g.s += v; g.c++; }
  if (N < 10 || groups.size < 2) return null;
  const gm = S / N; let ssb = 0, sst = 0;
  for (let r = 0; r < t.n; r++) { const v = y[r]; if (typeof v !== 'number' || kv[r] == null) continue; sst += (v - gm) * (v - gm); }
  for (const g of groups.values()) { const d = g.s / g.c - gm; ssb += g.c * d * d; }
  return sst ? ssb / sst : null;
}

/**
 * What goes with a higher (or lower) value of a number: each other column is scored by how much of the
 * number's differences it explains. Categories compare group averages; numbers use correlation.
 */
export function keyDrivers(t, target, { limit = 8 } = {}) {
  const ti = colIndex(t, target); if (ti < 0) throw new Error(`There is no column called “${target}”.`);
  const m = t.cols[ti]; if (m.type !== 'number') throw new Error(`${m.name} is not a number column.`);
  const out = [];
  for (const c of t.cols) {
    if (c === m || c.formula?.includes(m.name)) continue;
    if (c.type === 'number' && c.role !== 'dim') { const { r, n } = pearson(c.v, m.v); if (r != null && n >= 10) out.push({ col: c.name, kind: 'number', strength: r * r, r, text: `Higher ${c.name} goes with ${r > 0 ? 'higher' : 'lower'} ${m.name} (correlation ${r.toFixed(2)}).` }); continue; }
    let cat = c;
    if (c.type === 'date') continue;
    const distinct = new Set(c.v.filter((x) => x != null)).size; if (distinct < 2 || distinct > 40) continue;
    if (cat.type === 'number' || cat.type === 'bool') cat = { ...c, type: 'text' };
    const eta = etaSquared(t, cat, m); if (eta == null) continue;
    const g = groupBy(t, { dims: [{ col: c.name, bin: false }], measures: [{ col: m.name, agg: 'avg' }, { agg: 'count' }], sort: 'value-desc' });
    const groups = g.groups.filter((x) => x.v[1] >= 3 && x.v[0] != null); if (groups.length < 2) continue;
    const hi = groups[0], lo = groups[groups.length - 1];
    out.push({ col: c.name, kind: 'category', strength: eta, text: `${m.name} is highest for ${g.dims[0].label(hi.k[0])} (average ${fmt(hi.v[0], m)}) and lowest for ${g.dims[0].label(lo.k[0])} (${fmt(lo.v[0], m)}).`, best: g.dims[0].label(hi.k[0]), worst: g.dims[0].label(lo.k[0]) });
  }
  return out.sort((a, b) => b.strength - a.strength).slice(0, limit).map((x) => ({ ...x, strength: Math.round(x.strength * 1000) / 1000 }));
}

/** Correlation of every pair of number columns. */
export function correlationMatrix(t, max = 12) {
  const cols = t.cols.filter((c) => c.type === 'number' && c.role !== 'dim').slice(0, max);
  const m = cols.map((a) => cols.map((b) => (a === b ? 1 : pearson(a.v, b.v).r)));
  return { names: cols.map((c) => c.name), m };
}
export { mean, sd };
