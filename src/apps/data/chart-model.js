// Charts for Enterprise Data, part 1: the numbers. A chart description (spec) becomes a model with the
// categories, series, totals, trend lines, forecasts and reference lines to draw. There is no drawing
// here, so the same model drives the picture, the table view that every chart has, and the AI's answers.
//
// spec: { type, x: { col, part, bin }, y: [{ col, agg, show, as }], color: { col }, size: { col },
//         detail: { col }, stack, sort, top, trend, forecast, ref, target, filters, labels, bins }
import { colIndex, fmt } from './table.js';
import { groupBy, rowsFor, OTHER, fmtMeasure, measureFormat, measureTitle, datePartLabel, dimension as dimensionOf, DATE_PARTS, AGGS } from './aggregate.js';
import { histogram, fitTrend, forecast, seasonFor, movingAverage, pearson, correlationMatrix, mean } from './stats.js';
import { quantileOf } from './expr.js';

const DAY = 864e5;
export const CHART_TYPES = {
  column: { name: 'Columns', icon: 'chart-column', hint: 'Compare amounts side by side' },
  bar: { name: 'Bars', icon: 'chart-bar', hint: 'Rank categories, longest first' },
  line: { name: 'Line', icon: 'chart-line', hint: 'Show change over time' },
  area: { name: 'Area', icon: 'chart-area', hint: 'Change over time, with totals' },
  scatter: { name: 'Scatter', icon: 'chart-scatter', hint: 'See how two numbers relate' },
  bubble: { name: 'Bubbles', icon: 'chart-bubble', hint: 'Scatter with a third number as size' },
  segmented: { name: 'Parts of a whole', icon: 'chart-segmented', hint: 'One total split into its parts' },
  donut: { name: 'Donut', icon: 'chart-donut', hint: 'Shares of a total (six parts at most)' },
  pie: { name: 'Pie', icon: 'chart-pie', hint: 'Shares of a total (six parts at most)' },
  treemap: { name: 'Treemap', icon: 'chart-treemap', hint: 'Many parts of a total, sized by amount' },
  histogram: { name: 'Histogram', icon: 'chart-histogram', hint: 'How values are spread out' },
  box: { name: 'Box plot', icon: 'chart-box', hint: 'Compare spreads and spot unusual values' },
  heatmap: { name: 'Heatmap', icon: 'grid-3x3', hint: 'A grid of two categories, colored by amount' },
  correlation: { name: 'Correlations', icon: 'grid-2x2', hint: 'How every pair of numbers moves together' },
  kpi: { name: 'Number', icon: 'hash', hint: 'One headline number with its change' },
};
export const TREND_KINDS = { linear: 'Straight line', exponential: 'Growth curve', polynomial: 'Curve', log: 'Leveling off', moving: 'Moving average' };
export const PERIOD_PARTS = new Set(['year', 'quarter', 'month', 'week', 'day', 'hour']);
const ADDITIVE = new Set(['sum', 'count']);
const keyOf = (k) => (k === null || k === undefined ? '\u0001null' : typeof k === 'string' ? 's' + k : 'n' + k);

export function nextPeriod(k, part) {
  const d = new Date(k);
  switch (part) {
    case 'year': return Date.UTC(d.getUTCFullYear() + 1, 0, 1);
    case 'quarter': return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 1);
    case 'month': return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    case 'week': return k + 7 * DAY;
    case 'day': return k + DAY;
    case 'hour': return k + 36e5;
  }
  return null;
}

/** Fills in a spec's defaults so every part of the app reads it the same way. */
export function normalizeSpec(spec = {}) {
  const s = { type: 'column', ...spec };
  if (!CHART_TYPES[s.type]) s.type = 'column';
  s.y = (Array.isArray(s.y) ? s.y : s.y ? [s.y] : []).filter(Boolean).map((m) => ({ ...m, agg: m.agg || (m.col ? 'sum' : 'count') }));
  if (s.x && !s.x.col) s.x = null;
  if (s.color && !s.color.col) s.color = null;
  if (s.size && !s.size.col) s.size = null;
  if (s.detail && !s.detail.col) s.detail = null;
  s.filters = (s.filters || []).filter(Boolean);
  return s;
}

const colFor = (t, name) => { const i = colIndex(t, name); return i < 0 ? null : t.cols[i]; };
const isNominal = (t, d) => { if (!d) return false; const c = colFor(t, d.col); return !!c && (c.type === 'text' || c.type === 'bool') && !c.order; };
function measureKind(t, m) {
  if (m.show === 'pctTotal' || m.show === 'pctChange') return 'percent';
  const c = m.col ? colFor(t, m.col) : null;
  if (!c || m.agg === 'count' || m.agg === 'countd' || m.show === 'rank') return 'number';
  if (c.type === 'bool') return m.agg === 'avg' ? 'percent' : 'number';
  if (c.type === 'date') return 'date';
  return c.fmt?.kind === 'currency' ? 'currency:' + (c.fmt.cur || '$') : c.fmt?.kind === 'percent' ? 'percent' : 'number';
}
const mTitle = (t, m) => { const c = m.col ? colFor(t, m.col) : null; return measureTitle({ name: m.as || c?.name || 'Count', agg: m.agg, col: c, show: m.show, spec: m }); };
const mFormat = (t, m) => { const c = m.col ? colFor(t, m.col) : null; return measureFormat({ agg: m.agg, col: c, show: m.show }); };

/**
 * Which values of a dimension get their own color. Worked out from the rows before dashboard filters, so a
 * filter never repaints the series that are left (color follows the value, not its rank).
 */
function stableKeys(t, d, measure, baseRows, ctx, max) {
  const m = measure?.col ? { col: measure.col, agg: measure.agg } : { agg: 'count' };
  const g = groupBy(t, { dims: [d], measures: [m], rows: baseRows, sort: 'value-desc' }, ctx);
  const dim = g.dims[0];
  const ordinal = !!(dim.col.order || dim.time || dim.seasonal || (dim.type === 'number'));
  const all = g.groups.map((x) => x.k[0]).filter((k) => k != null);
  let keys = all.slice(); let folded = false;
  if (keys.length > max) { keys = keys.slice(0, max - 1); folded = true; }
  if (ordinal) { const rank = dim.col.order ? new Map(dim.col.order.map((x, i) => [x, i])) : null; keys.sort((a, b) => (rank ? (rank.get(a) ?? 1e9) - (rank.get(b) ?? 1e9) : a < b ? -1 : a > b ? 1 : 0)); }
  return { keys, folded, total: all.length, dim, ordinal, missing: g.groups.some((x) => x.k[0] == null) };
}
const seriesColor = (i, n, ordinal) => (ordinal ? { ordinal: i, of: n } : { slot: i });

/* ---------------------------------------------------------------- entry */
/** Builds the model for a chart. opts.filters are dashboard filters on top of the chart's own. */
export function chartModel(t, spec, { filters = [], ctx = {} } = {}) {
  const s = normalizeSpec(spec);
  const rows = rowsFor(t, [...s.filters, ...filters], ctx);
  const baseRows = filters.length ? rowsFor(t, s.filters, ctx) : rows;
  const base = { spec: s, type: s.type, rows: rows.length, totalRows: t.n, notes: [] };
  switch (s.type) {
    case 'kpi': return { ...base, ...kpiModel(t, s, rows, ctx) };
    case 'donut': case 'pie': case 'segmented': return { ...base, ...partsModel(t, s, rows, baseRows, ctx) };
    case 'treemap': return { ...base, ...treemapModel(t, s, rows, baseRows, ctx) };
    case 'histogram': return { ...base, ...histModel(t, s, rows) };
    case 'box': return { ...base, ...boxModel(t, s, rows, baseRows, ctx) };
    case 'heatmap': return { ...base, ...heatModel(t, s, rows, ctx) };
    case 'correlation': return { ...base, ...corrModel(t, s, rows) };
    case 'scatter': case 'bubble': return { ...base, ...scatterModel(t, s, rows, baseRows, ctx) };
    default: return { ...base, ...xyModel(t, s, rows, baseRows, ctx) };
  }
}

/* ------------------------------------------------- columns, bars, lines, areas */
function xyModel(t, s, rows, baseRows, ctx) {
  const notes = [];
  let measures = s.y.length ? s.y : [{ agg: 'count', as: 'Rows' }];
  let xd = s.x ? { col: s.x.col, part: s.x.part, bin: s.x.bin } : null;
  let cd = s.color && !(xd && s.color.col.toLowerCase() === xd.col.toLowerCase()) ? { col: s.color.col, part: s.color.part, bin: s.color.bin } : null;
  if (!xd && cd) { xd = cd; cd = null; }
  if (cd && measures.length > 1) { notes.push(`Only ${mTitle(t, measures[0])} is shown because the chart is split by ${s.color.col}.`); measures = [measures[0]]; }
  if (measures.length > 1) {
    const kinds = measures.map((m) => measureKind(t, m));
    if (new Set(kinds).size > 1) { notes.push('These numbers are in different units, so only the first is shown here. Make a second chart for the others.'); measures = [measures[0]]; }
  }
  const mark = s.type === 'line' ? 'line' : s.type === 'area' ? 'area' : 'bar';
  const orient = s.type === 'bar' ? 'h' : 'v';
  // no categories at all: one bar per measure
  if (!xd) {
    const g = groupBy(t, { dims: [], measures, rows }, ctx);
    const fmtv = g.measures[0]?.fmtv;
    const cats = g.measures.map((m, j) => ({ k: j, label: m.title, short: m.title }));
    return { kind: 'xy', mark: 'bar', orient, x: { name: '', title: '' }, cats, series: [{ key: 'v', name: measures.length > 1 ? 'Value' : g.measures[0].title, values: g.groups[0]?.v || [], color: { slot: 0 } }], measure: { title: measures.length > 1 ? '' : g.measures[0].title, fmtv }, stack: 'none', notes };
  }
  const nominal = isNominal(t, xd);
  const limit = mark === 'bar' ? (orient === 'h' ? 30 : 40) : 600;
  const sort = s.sort || (nominal && mark === 'bar' ? 'value-desc' : 'keys');
  const top = s.top ? Math.min(s.top, limit) : nominal ? limit : undefined;
  const g = groupBy(t, { dims: cd ? [xd, cd] : [xd], measures, rows, sort, top, other: s.other }, ctx);
  const xdim = g.dims[0];
  const additive = g.measures.every((m) => ADDITIVE.has(m.agg) && m.show === 'value');
  // categories
  let catKeys = []; const idx = new Map();
  for (const gr of g.groups) { const kk = keyOf(gr.k[0]); if (!idx.has(kk)) { idx.set(kk, catKeys.length); catKeys.push(gr.k[0]); } }
  const xNumeric = xdim.time || xdim.seasonal || xdim.bin || (xdim.type === 'number');
  let missingX = 0;
  if (xNumeric) {
    missingX = catKeys.filter((k) => k == null).length ? g.groups.filter((x) => x.k[0] == null).reduce((a, x) => a + x.n, 0) : 0;
    catKeys = catKeys.filter((k) => k != null && k !== OTHER).sort((a, b) => a - b);
    const filled = fillKeys(catKeys, xdim);
    if (filled) catKeys = filled;
    if (missingX) notes.push(`${missingX.toLocaleString()} row${missingX === 1 ? ' has' : 's have'} no ${xdim.name} and ${missingX === 1 ? 'is' : 'are'} not shown.`);
  }
  idx.clear(); catKeys.forEach((k, i) => idx.set(keyOf(k), i));
  const xKeysTotal = new Set(g.groups.map((x) => keyOf(x.k[0]))).size;
  if (top && nominal && g.groups.some((x) => x.other)) notes.push(`The ${top} biggest ${xdim.name} values are shown; the rest are added up as Other.`);
  else if (top && nominal && xKeysTotal >= top && !additive) notes.push(`Only the ${top} biggest ${xdim.name} values are shown.`);
  const cats = catKeys.map((k, i) => ({ k, label: xdim.label(k), short: xdim.short ? xdim.short(k, i ? catKeys[i - 1] : null) : xdim.label(k) }));
  const zero = additive ? 0 : null;
  // series
  let series;
  let colorInfo = null;
  if (cd) {
    const max = 8;
    const sk = stableKeys(t, cd, measures[0], baseRows, ctx, max);
    const keyIdx = new Map(sk.keys.map((k, i) => [keyOf(k), i]));
    series = sk.keys.map((k, i) => ({ key: k, name: sk.dim.label(k), values: new Array(cats.length).fill(zero), color: seriesColor(i, sk.keys.length, sk.ordinal) }));
    let other = null;
    const needOther = sk.folded || sk.missing;
    if (needOther && additive) { other = { key: OTHER, name: sk.folded ? 'Other' : '(missing)', values: new Array(cats.length).fill(zero), color: { other: true }, other: true }; }
    const span = series.map(() => [Infinity, -Infinity]);
    for (const gr of g.groups) {
      const ci = idx.get(keyOf(gr.k[0])); if (ci == null) continue;
      const si = gr.k[1] == null ? -1 : keyIdx.get(keyOf(gr.k[1]));
      if (si != null && si >= 0) { series[si].values[ci] = gr.v[0]; if (ci < span[si][0]) span[si][0] = ci; if (ci > span[si][1]) span[si][1] = ci; }
      else if (other) other.values[ci] = (other.values[ci] || 0) + (Number(gr.v[0]) || 0);
    }
    // over time, a series that starts late (a new store) has no value before it starts, not zero
    if (xNumeric && additive) series.forEach((se, i) => { for (let c = 0; c < cats.length; c++) if (c < span[i][0] || c > span[i][1]) se.values[c] = null; });
    if (other) series.push(other);
    else if (needOther) notes.push(`The ${sk.keys.length} biggest ${sk.dim.name} values are shown.`);
    colorInfo = { name: sk.dim.name, col: sk.dim.col.name, ordinal: sk.ordinal, dim: { col: sk.dim.col.name, part: sk.dim.part, bin: sk.dim.bin, type: sk.dim.type } };
  } else {
    series = g.measures.map((m, j) => ({ key: j, name: m.title, values: new Array(cats.length).fill(zero), color: { slot: j } }));
    for (const gr of g.groups) { const ci = idx.get(keyOf(gr.k[0])); if (ci == null) continue; gr.v.forEach((v, j) => { series[j].values[ci] = v; }); }
  }
  // stacking
  let stack = 'none';
  if (series.length > 1 && mark !== 'line' && cd) stack = s.stack === 'grouped' ? 'none' : s.stack === 'percent' ? 'percent' : 'stacked';
  if (series.length > 1 && mark !== 'line' && !cd && (s.stack === 'stacked' || s.stack === 'percent')) stack = s.stack;
  if (mark === 'area' && series.length > 1 && s.stack === 'grouped') stack = 'none';
  let fmtv = g.measures[0].fmtv;
  if (stack === 'percent') {
    for (let i = 0; i < cats.length; i++) { let tot = 0; for (const se of series) tot += Math.max(0, Number(se.values[i]) || 0); for (const se of series) se.values[i] = tot ? Math.max(0, Number(se.values[i]) || 0) / tot : null; }
    fmtv = { type: 'number', fmt: { kind: 'percent', dec: 0 } };
  }
  const model = {
    kind: 'xy', mark, orient,
    x: { name: xdim.name, title: xdim.name + (xdim.part && DATE_PARTS[xdim.part] && xdim.part !== 'exact' ? ` (${DATE_PARTS[xdim.part].toLowerCase()})` : ''), col: xdim.col.name, part: xdim.part, bin: xdim.bin, time: xdim.time && PERIOD_PARTS.has(xdim.part), seasonal: xdim.seasonal, type: xdim.type, numeric: !!xNumeric, nominal, dim: { col: xdim.col.name, part: xdim.part, bin: xdim.bin, type: xdim.type } },
    cats, series, color: colorInfo, stack,
    measure: { title: series.length > 1 && !cd ? '' : stack === 'percent' ? `Share of ${g.measures[0].title}` : g.measures[0].title, fmtv, agg: g.measures[0].agg, additive },
    notes,
  };
  // a last period that is only partly there (data that stops mid-month)
  if (model.x.time && cats.length >= 3) {
    const mx = lastDate(t, xdim.col.name);
    const last = cats[cats.length - 1].k; const end = nextPeriod(last, xdim.part);
    if (['week', 'month', 'quarter', 'year'].includes(xdim.part) && last <= mx && isPartial(last, end, mx) && additive) { model.partialLast = true; notes.push(`${cats[cats.length - 1].label} is not complete in the data (it ends on ${datePartLabel(mx, 'day')}).`); }
  }
  // magnitudes too different for one axis
  if (series.length > 1 && !cd) {
    const maxOf = (se) => Math.max(...se.values.map((v) => Math.abs(Number(v) || 0)));
    const m = series.map(maxOf).filter((x) => x > 0);
    if (m.length > 1 && Math.max(...m) / Math.min(...m) > 25) notes.push('One of these numbers is much smaller than the others and will look flat. A separate chart shows it better.');
  }
  addTrend(model, s); addForecast(model, s); addRefs(model, s);
  return model;
}
/** The last date in a column (the whole table, so every chart of a dashboard agrees). */
const lastDateCache = new WeakMap();
function lastDate(t, name) {
  const c = colFor(t, name); if (!c) return -Infinity;
  const hit = lastDateCache.get(c.v); if (hit != null) return hit;
  let mx = -Infinity; for (const v of c.v) if (v != null && v > mx) mx = v;
  lastDateCache.set(c.v, mx); return mx;
}
/** A period is still running when the data stops well before its end (a tenth of the period, at least a day and a half). */
const isPartial = (start, end, last) => end - last > Math.max(1.5 * DAY, (end - start) * 0.1);
function fillKeys(keys, d) {
  if (keys.length < 2) return null;
  const out = []; const lo = keys[0], hi = keys[keys.length - 1];
  if (d.time && PERIOD_PARTS.has(d.part)) { for (let k = lo; k <= hi && out.length < 5000; k = nextPeriod(k, d.part)) out.push(k); return out.length >= keys.length ? out : null; }
  if (d.seasonal) { for (let k = lo; k <= hi; k++) out.push(k); return out; }
  if (d.bin) { for (let k = lo; k <= hi + d.bin * 1e-6 && out.length < 2000; k = +(k + d.bin).toPrecision(12)) out.push(k); return out.length >= keys.length ? out : null; }
  return null;
}
function trendXs(model) { return model.cats.map((c, i) => (model.x.time || model.x.seasonal || model.x.bin || model.x.type === 'number' ? c.k : i)); }
function addTrend(model, s) {
  if (!s.trend || model.mark === undefined || model.stack === 'percent') return;
  const xs = trendXs(model); model.trend = [];
  const list = model.stack === 'stacked' ? [{ name: 'Total', values: model.cats.map((_, i) => model.series.reduce((a, se) => a + (Number(se.values[i]) || 0), 0)), color: null, total: true }] : model.series.filter((se) => !se.other).slice(0, 4);
  const usable = model.partialLast ? model.cats.length - 1 : model.cats.length;
  for (const se of list) {
    if (s.trend === 'moving') {
      const w = { day: 7, week: 4, month: 3, quarter: 4, hour: 6 }[model.x.part] || 3;
      model.trend.push({ series: se.name, color: se.color, kind: 'moving', values: movingAverage(se.values.slice(0, usable), w), text: `${w}-point moving average` });
      continue;
    }
    const fit = fitTrend(xs.slice(0, usable), se.values.slice(0, usable).map((v) => (v == null ? NaN : v)), s.trend);
    if (!fit) continue;
    const vals = xs.map((x, i) => (i < usable ? fit.predict(x) : null));
    let text = `Trend (R² ${fit.r2.toFixed(2)})`;
    if (fit.kind === 'linear' && model.x.time && usable >= 2) { const a = vals[0], b = vals[usable - 1]; if (a) text = `Trend: ${b >= a ? '+' : '−'}${Math.abs(((b - a) / Math.abs(a)) * 100).toFixed(0)}% over the period (R² ${fit.r2.toFixed(2)})`; }
    model.trend.push({ series: se.name, color: se.color, kind: fit.kind, values: vals, r2: fit.r2, text });
  }
}
function addForecast(model, s) {
  if (!s.forecast || !model.x.time || model.mark === 'bar' && model.orient === 'h') return;
  const H = Math.max(1, Math.min(60, Math.round(+s.forecast || 6)));
  if (model.partialLast) { const drop = model.cats.pop(); model.series.forEach((se) => se.values.pop()); model.partialLast = false; model.notes = model.notes.filter((n) => !n.includes('is not complete')); model.notes.push(`${drop.label} is left out because it is not complete yet.`); if (model.trend) model.trend.forEach((tr) => tr.values.pop()); }
  const n = model.cats.length; if (n < 4) { model.notes.push('A forecast needs at least four periods of data.'); return; }
  const future = []; let k = model.cats[n - 1].k;
  for (let h = 0; h < H; h++) { k = nextPeriod(k, model.x.part); future.push({ k, label: datePartLabel(k, model.x.part) }); }
  const list = model.stack === 'stacked' ? [{ name: 'Total', values: model.cats.map((_, i) => model.series.reduce((a, se) => a + (Number(se.values[i]) || 0), 0)), color: null }] : model.series.filter((se) => !se.other).slice(0, 3);
  const out = [];
  for (const se of list) {
    const season = seasonFor(model.x.part, n);
    const f = forecast(se.values, H, season); if (!f) continue;
    const nonNeg = se.values.every((v) => v == null || v >= 0);
    const clip = (a) => (nonNeg ? a.map((v) => Math.max(0, v)) : a);
    out.push({ series: se.name, color: se.color, values: clip(f.values), lower: clip(f.lower), upper: clip(f.upper), method: f.method, season: f.season });
  }
  if (out.length) model.forecast = { future, series: out, text: `Forecast for the next ${H} ${model.x.part}${H === 1 ? '' : 's'} (${out[0].method}, 90% range shaded)` };
}
function addRefs(model, s) {
  const refs = [];
  const want = Array.isArray(s.ref) ? s.ref : s.ref ? [s.ref] : [];
  const totals = model.stack === 'stacked' ? model.cats.map((_, i) => model.series.reduce((a, se) => a + (Number(se.values[i]) || 0), 0)) : (model.series[0]?.values || []);
  const vals = totals.filter((v) => Number.isFinite(v));
  for (const r of want) {
    if (r === 'average' && vals.length) refs.push({ name: 'Average', value: mean(vals) });
    else if (r === 'median' && vals.length) refs.push({ name: 'Median', value: quantileOf(vals, 0.5) });
    else if (r === 'target' && Number.isFinite(+s.target)) refs.push({ name: s.targetName || 'Target', value: +s.target });
    else if (r && typeof r === 'object' && Number.isFinite(+r.value)) refs.push({ name: r.name || 'Target', value: +r.value });
  }
  if (refs.length) model.refs = refs;
}

/* ------------------------------------------------------------------ KPI */
const UP_IS_BAD = /(cost|spen[dt]|expense|bounce|churn|refund|return|defect|error|complaint|wait|delay|late|days on market|time to|debt|loss|absence|absent|incident)/i;
function kpiModel(t, s, rows, ctx) {
  const m = s.y[0] || { agg: 'count', as: 'Rows' };
  const title = s.name || mTitle(t, m);
  const g = groupBy(t, { dims: [], measures: [m], rows }, ctx);
  const fmtv = g.measures[0].fmtv; const total = g.groups[0]?.v[0] ?? null;
  const upIsGood = s.upIsGood ?? !UP_IS_BAD.test(`${m.col || ''} ${m.as || ''} ${s.name || ''}`);
  const out = { kind: 'kpi', title, value: total, fmtv, upIsGood, measure: { title: g.measures[0].title, fmtv } };
  const xc = s.x?.col ? colFor(t, s.x.col) : null;
  if (xc && xc.type === 'date') {
    const part = PERIOD_PARTS.has(s.x.part) ? s.x.part : 'month';
    const gg = groupBy(t, { dims: [{ col: xc.name, part }], measures: [m], rows, sort: 'keys' }, ctx);
    let keys = gg.groups.filter((x) => x.k[0] != null).map((x) => x.k[0]);
    const filled = fillKeys(keys, { time: true, part }); if (filled) keys = filled;
    const byKey = new Map(gg.groups.map((x) => [x.k[0], x.v[0]]));
    const additive = ADDITIVE.has(g.measures[0].agg);
    const vals = keys.map((k) => byKey.get(k) ?? (additive ? 0 : null));
    if (vals.length >= 2 && (s.kpi || 'last') === 'last') {
      const mx = lastDate(t, xc.name);
      let li = vals.length - 1;
      if (additive && li >= 1 && ['week', 'month', 'quarter', 'year'].includes(part) && keys[li] <= mx && isPartial(keys[li], nextPeriod(keys[li], part), mx)) { li--; out.partial = `${datePartLabel(keys[vals.length - 1], part)} is not complete yet, so the last full ${part} is shown.`; }
      const cur = vals[li], prev = vals[li - 1];
      out.value = cur; out.period = datePartLabel(keys[li], part);
      if (cur != null && prev != null) out.delta = { abs: cur - prev, pct: prev ? (cur - prev) / Math.abs(prev) : null, prevLabel: datePartLabel(keys[li - 1], part), up: cur > prev ? true : cur < prev ? false : null };
      out.spark = { values: vals.slice(Math.max(0, li - 11), li + 1), labels: keys.slice(Math.max(0, li - 11), li + 1).map((k) => datePartLabel(k, part)) };
      out.total = total;
    }
  }
  return out;
}

/* ----------------------------------------------------------- parts of a whole */
function partsModel(t, s, rows, baseRows, ctx) {
  const notes = [];
  const m = s.y[0] || { agg: 'count', as: 'Rows' };
  const dimSpec = s.x || s.color;
  if (!dimSpec) { return { kind: 'parts', parts: [], total: 0, notes: ['Choose the column that splits the total (for example a category).'], measure: { title: mTitle(t, m), fmtv: mFormat(t, m) } }; }
  const max = s.type === 'segmented' || s.type === 'donut' || s.type === 'pie' ? 6 : 8;
  const sk = stableKeys(t, dimSpec, m, baseRows, ctx, max);
  const g = groupBy(t, { dims: [dimSpec], measures: [m], rows }, ctx);
  const fmtv = g.measures[0].fmtv; const additive = ADDITIVE.has(g.measures[0].agg);
  if (!additive) notes.push(`Parts of a whole only make sense for totals and counts, not ${AGGS[g.measures[0].agg]?.toLowerCase() || g.measures[0].agg}s.`);
  const byKey = new Map(g.groups.map((x) => [keyOf(x.k[0]), x.v[0]]));
  const parts = sk.keys.map((k, i) => ({ k, label: sk.dim.label(k), value: Number(byKey.get(keyOf(k))) || 0, color: seriesColor(i, sk.keys.length, sk.ordinal) }));
  if (sk.folded || sk.missing) { let rest = 0; const kept = new Set(sk.keys.map(keyOf)); for (const gr of g.groups) if (!kept.has(keyOf(gr.k[0]))) rest += Number(gr.v[0]) || 0; if (rest) parts.push({ k: OTHER, label: sk.folded ? 'Other' : '(missing)', value: rest, color: { other: true }, other: true }); }
  const neg = parts.filter((p) => p.value < 0); if (neg.length) notes.push(`${neg.length} part${neg.length === 1 ? ' is' : 's are'} below zero and left out.`);
  const shown = parts.filter((p) => p.value > 0);
  const total = shown.reduce((a, p) => a + p.value, 0);
  shown.forEach((p) => { p.share = total ? p.value / total : 0; });
  if (!sk.ordinal) shown.sort((a, b) => (a.other ? 1 : 0) - (b.other ? 1 : 0) || b.value - a.value);
  return { kind: 'parts', dim: { col: sk.dim.col.name, part: sk.dim.part, bin: sk.dim.bin, type: sk.dim.type, name: sk.dim.name }, parts: shown, total, measure: { title: g.measures[0].title, fmtv }, notes };
}
function treemapModel(t, s, rows, baseRows, ctx) {
  const notes = [];
  const m = s.y[0] || { agg: 'count', as: 'Rows' };
  if (!s.x) return { kind: 'treemap', items: [], total: 0, notes: ['Choose the column whose values become the boxes.'], measure: { title: mTitle(t, m), fmtv: mFormat(t, m) } };
  const parent = s.color && s.color.col.toLowerCase() !== s.x.col.toLowerCase() ? s.color : null;
  const g = groupBy(t, { dims: parent ? [parent, s.x] : [s.x], measures: [m], rows, sort: 'value-desc' }, ctx);
  const fmtv = g.measures[0].fmtv;
  let colors = null;
  if (parent) { const sk = stableKeys(t, parent, m, baseRows, ctx, 8); colors = { keys: new Map(sk.keys.map((k, i) => [keyOf(k), seriesColor(i, sk.keys.length, sk.ordinal)])), dim: sk.dim }; }
  let items = g.groups.filter((x) => (Number(x.v[0]) || 0) > 0).map((x) => ({
    k: parent ? x.k[1] : x.k[0], label: parent ? g.dims[1].label(x.k[1]) : g.dims[0].label(x.k[0]), value: Number(x.v[0]),
    parent: parent ? x.k[0] : null, parentLabel: parent ? g.dims[0].label(x.k[0]) : null,
    color: parent ? colors.keys.get(keyOf(x.k[0])) || { other: true } : { slot: 0 },
  }));
  if (items.length > 80) { const rest = items.slice(79); items = items.slice(0, 79); items.push({ k: OTHER, label: `${rest.length} more`, value: rest.reduce((a, x) => a + x.value, 0), color: { other: true }, other: true }); notes.push('The smallest values are added up into one box.'); }
  const skipped = g.groups.filter((x) => (Number(x.v[0]) || 0) <= 0).length; if (skipped) notes.push(`${skipped} value${skipped === 1 ? ' is' : 's are'} zero or below and not shown.`);
  return { kind: 'treemap', dim: { col: g.dims[parent ? 1 : 0].col.name, name: g.dims[parent ? 1 : 0].name }, parentDim: parent ? { col: g.dims[0].col.name, name: g.dims[0].name } : null, items, total: items.reduce((a, x) => a + x.value, 0), measure: { title: g.measures[0].title, fmtv }, notes };
}

/* ------------------------------------------------------------ distributions */
function histModel(t, s, rows) {
  const name = s.x?.col || s.y[0]?.col; const c = name ? colFor(t, name) : null;
  if (!c || (c.type !== 'number' && c.type !== 'date')) return { kind: 'hist', bins: [], notes: ['Choose a number column to see how its values are spread.'] };
  const xs = []; for (const r of rows) { const v = c.v[r]; if (typeof v === 'number' && Number.isFinite(v)) xs.push(v); }
  const bins = s.bins || Math.max(6, Math.min(40, Math.round(Math.sqrt(xs.length) * 1.2)));
  const h = histogram(xs, { bins, date: c.type === 'date' });
  const out = { kind: 'hist', col: c.name, colType: c.type, fmtv: c, edges: h.edges, counts: h.counts, n: xs.length, notes: [] };
  const want = Array.isArray(s.ref) ? s.ref : s.ref ? [s.ref] : [];
  const refs = []; if (want.includes('average') && xs.length) refs.push({ name: 'Average', value: mean(xs) }); if (want.includes('median') && xs.length) refs.push({ name: 'Median', value: quantileOf(xs, 0.5) });
  if (refs.length) out.refs = refs;
  const missing = rows.length - xs.length; if (missing) out.notes.push(`${missing.toLocaleString()} row${missing === 1 ? ' has' : 's have'} no ${c.name}.`);
  return out;
}
function boxModel(t, s, rows, baseRows, ctx) {
  const name = s.y[0]?.col || (s.x && colFor(t, s.x.col)?.type === 'number' ? s.x.col : null);
  const c = name ? colFor(t, name) : null;
  if (!c || c.type !== 'number') return { kind: 'box', groups: [], notes: ['Choose a number column for the box plot.'] };
  const by = s.x && s.x.col.toLowerCase() !== c.name.toLowerCase() ? s.x : s.color || null;
  const lists = new Map(); const order = [];
  let dim = null; let keyFn = () => '', label = () => c.name;
  if (by) {
    const sk = stableKeys(t, { ...by, bin: by.bin }, { agg: 'count' }, baseRows, ctx, 20);
    dim = sk.dim; const keep = new Set(sk.keys.map(keyOf));
    const d = dimensionOf(t, by, baseRows); // key each row the same way grouping does
    keyFn = (r) => { const k = d.key(r); return keep.has(keyOf(k)) ? k : undefined; }; label = (k) => d.label(k);
    for (const k of sk.keys) { lists.set(keyOf(k), []); order.push(k); }
  } else { lists.set(keyOf(''), []); order.push(''); }
  for (const r of rows) { const v = c.v[r]; if (typeof v !== 'number' || !Number.isFinite(v)) continue; const k = keyFn(r); if (k === undefined) continue; const L = lists.get(keyOf(k)); if (L) L.push(v); }
  const groups = order.map((k) => {
    const xs = lists.get(keyOf(k)).sort((a, b) => a - b); if (!xs.length) return null;
    const q = (p) => { const i = (xs.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return xs[lo] + (xs[hi] - xs[lo]) * (i - lo); };
    const q1 = q(0.25), med = q(0.5), q3 = q(0.75), iqr = q3 - q1;
    const loF = q1 - 1.5 * iqr, hiF = q3 + 1.5 * iqr;
    let lo = xs[0], hi = xs[xs.length - 1]; for (const x of xs) if (x >= loF) { lo = x; break; } for (let i = xs.length - 1; i >= 0; i--) if (xs[i] <= hiF) { hi = xs[i]; break; }
    const outliers = xs.filter((x) => x < loF || x > hiF);
    return { k, label: by ? label(k) : c.name, n: xs.length, min: xs[0], max: xs[xs.length - 1], q1, med, q3, lo, hi, mean: mean(xs), outliers };
  }).filter(Boolean);
  return { kind: 'box', col: c.name, fmtv: c, dim: by && dim ? { col: dim.col.name, part: dim.part, bin: dim.bin, type: dim.type, name: dim.name } : null, groups, notes: [] };
}

/* ---------------------------------------------------------------- grids */
function heatModel(t, s, rows, ctx) {
  const m = s.y[0] || { agg: 'count', as: 'Rows' };
  const rd = s.color || null;
  if (!s.x || !rd) return { kind: 'heat', xs: [], ys: [], cells: [], notes: ['Choose two columns: one across the top and one down the side.'], measure: { title: mTitle(t, m), fmtv: mFormat(t, m) } };
  const limitX = 40, limitY = 30;
  const g = groupBy(t, { dims: [s.x, rd], measures: [m], rows, sort: 'keys' }, ctx);
  const dx = g.dims[0], dy = g.dims[1];
  const tot = (j) => { const mp = new Map(); for (const gr of g.groups) { const kk = keyOf(gr.k[j]); mp.set(kk, (mp.get(kk) || 0) + Math.abs(Number(gr.v[0]) || 0)); } return mp; };
  const pick = (j, d, limit) => {
    const keys = []; const seen = new Set(); for (const gr of g.groups) { const kk = keyOf(gr.k[j]); if (!seen.has(kk)) { seen.add(kk); keys.push(gr.k[j]); } }
    let list = keys;
    if (keys.length > limit) { const tt = tot(j); const keep = new Set([...tt.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map((e) => e[0])); list = keys.filter((k) => keep.has(keyOf(k))); }
    const numeric = d.time || d.seasonal || d.bin || d.type === 'number';
    if (numeric) { list = list.filter((k) => k != null).sort((a, b) => a - b); const f = keys.length <= limit ? fillKeys(list, d) : null; if (f && f.length <= limit * 1.5) list = f; }
    return { list, cut: keys.length > limit };
  };
  const X = pick(0, dx, limitX), Y = pick(1, dy, limitY);
  const xi = new Map(X.list.map((k, i) => [keyOf(k), i])), yi = new Map(Y.list.map((k, i) => [keyOf(k), i]));
  const additive = ADDITIVE.has(g.measures[0].agg);
  const cells = Y.list.map(() => new Array(X.list.length).fill(additive ? 0 : null));
  for (const gr of g.groups) { const a = xi.get(keyOf(gr.k[0])), b = yi.get(keyOf(gr.k[1])); if (a != null && b != null) cells[b][a] = gr.v[0]; }
  let min = Infinity, max = -Infinity; for (const row of cells) for (const v of row) if (v != null) { if (v < min) min = v; if (v > max) max = v; }
  const notes = []; if (X.cut || Y.cut) notes.push('Only the biggest values of each column fit in the grid.');
  const diverging = min < 0 && max > 0;
  const titled = (d) => d.name + (d.part && DATE_PARTS[d.part] && d.part !== 'exact' ? ` (${DATE_PARTS[d.part].toLowerCase()})` : '');
  return { kind: 'heat', xs: X.list.map((k, i) => ({ k, label: dx.label(k), short: dx.short ? dx.short(k, i ? X.list[i - 1] : null) : dx.label(k) })), ys: Y.list.map((k) => ({ k, label: dy.label(k) })), cells, min, max, diverging, x: { name: titled(dx), col: dx.col.name, part: dx.part }, y: { name: titled(dy), col: dy.col.name, part: dy.part }, xDim: { col: dx.col.name, part: dx.part, bin: dx.bin, type: dx.type }, yDim: { col: dy.col.name, part: dy.part, bin: dy.bin, type: dy.type }, measure: { title: g.measures[0].title, fmtv: g.measures[0].fmtv }, notes };
}
function corrModel(t, s, rows) {
  const tt = rows.length === t.n ? t : { ...t, cols: t.cols.map((c) => ({ ...c, v: rows.map((r) => c.v[r]) })), n: rows.length };
  const cm = correlationMatrix(tt, 12);
  cm.m = cm.m.map((row) => row.map((v) => (v == null ? null : Math.round(v * 100) / 100 || 0)));
  const xs = cm.names.map((n) => ({ k: n, label: n, short: n })), ys = cm.names.map((n) => ({ k: n, label: n }));
  return { kind: 'heat', xs, ys, cells: cm.m, min: -1, max: 1, diverging: true, correlation: true, x: { name: '' }, y: { name: '' }, measure: { title: 'Correlation', fmtv: { type: 'number', fmt: { kind: 'number', dec: 2 } } }, notes: cm.names.length < 2 ? ['Correlations need at least two number columns.'] : [] };
}

/* -------------------------------------------------------------- scatter */
function scatterModel(t, s, rows, baseRows, ctx) {
  const notes = [];
  if (s.detail) return scatterAgg(t, s, rows, baseRows, ctx);
  const xc = s.x ? colFor(t, s.x.col) : null; const yc = s.y[0]?.col ? colFor(t, s.y[0].col) : null;
  if (!xc || !yc || (xc.type !== 'number' && xc.type !== 'date') || yc.type !== 'number') return { kind: 'scatter', points: [], series: [], notes: ['Choose two number columns: one across and one up.'] };
  const sc = s.type === 'bubble' && s.size ? colFor(t, s.size.col) : null;
  let colorFn = null; let series = [{ key: 'all', name: yc.name, color: { slot: 0 } }]; let colorInfo = null;
  if (s.color) {
    const sk = stableKeys(t, s.color, { agg: 'count' }, baseRows, ctx, 4); // three colors at most when any two dots can sit side by side
    const d = dimensionOf(t, s.color, baseRows);
    const keyIdx = new Map(sk.keys.map((k, i) => [keyOf(k), i]));
    series = sk.keys.map((k, i) => ({ key: k, name: sk.dim.label(k), color: seriesColor(i, sk.keys.length, sk.ordinal) }));
    const otherIdx = sk.folded || sk.missing ? series.push({ key: OTHER, name: sk.folded ? 'Other' : '(missing)', color: { other: true }, other: true }) - 1 : -1;
    colorFn = (r) => { const i = keyIdx.get(keyOf(d.key(r))); return i == null ? otherIdx : i; };
    colorInfo = { name: sk.dim.name, col: sk.dim.col.name, ordinal: sk.ordinal };
    if (sk.folded) notes.push(`The three most common ${sk.dim.name} values get their own color; the rest are gray.`);
  }
  const pts = []; const xs = [], ys = [];
  for (const r of rows) {
    const x = xc.v[r], y = yc.v[r]; if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const si = colorFn ? colorFn(r) : 0; if (si < 0) continue;
    xs.push(x); ys.push(y);
    pts.push({ x, y, s: si, r, z: sc ? sc.v[r] : null });
  }
  const MAX = 6000; let shown = pts;
  if (pts.length > MAX) { const step = pts.length / MAX; shown = []; for (let i = 0; i < MAX; i++) shown.push(pts[Math.floor(i * step)]); notes.push(`${MAX.toLocaleString()} of ${pts.length.toLocaleString()} points are drawn; trend lines and numbers use all of them.`); }
  const out = { kind: 'scatter', x: { name: xc.name, col: xc.name, fmtv: xc, type: xc.type }, y: { name: yc.name, col: yc.name, fmtv: yc }, size: sc ? { name: sc.name, fmtv: sc } : null, series, color: colorInfo, points: shown, n: pts.length, notes };
  const { r } = pearson(xs, ys); out.r = r;
  if (s.trend && s.trend !== 'moving') { const fit = fitTrend(xs, ys, s.trend); if (fit) out.trend = { kind: fit.kind, predict: fit.predict, r2: fit.r2, text: `Trend line (R² ${fit.r2.toFixed(2)})` }; }
  const dropped = rows.length - pts.length; if (dropped) notes.push(`${dropped.toLocaleString()} row${dropped === 1 ? ' is' : 's are'} missing one of the numbers.`);
  return out;
}
function scatterAgg(t, s, rows, baseRows, ctx) {
  const xm = s.x?.col ? { col: s.x.col, agg: s.x.agg || 'sum' } : null; const ym = s.y[0] || null;
  if (!xm || !ym) return { kind: 'scatter', points: [], series: [], notes: ['Choose a number across, a number up, and what each dot stands for.'] };
  const ms = [xm, ym]; if (s.type === 'bubble' && s.size) ms.push({ col: s.size.col, agg: s.size.agg || 'sum' });
  const g = groupBy(t, { dims: [s.detail], measures: ms, rows, sort: 'value-desc', top: 500, other: false }, ctx);
  const pts = g.groups.filter((x) => x.k[0] != null && Number.isFinite(x.v[0]) && Number.isFinite(x.v[1])).map((x) => ({ x: x.v[0], y: x.v[1], z: x.v[2] ?? null, s: 0, label: g.dims[0].label(x.k[0]), k: x.k[0] }));
  const out = { kind: 'scatter', agg: true, detail: { name: g.dims[0].name, col: g.dims[0].col.name, dim: { col: g.dims[0].col.name, part: g.dims[0].part, type: g.dims[0].type } }, x: { name: g.measures[0].title, fmtv: g.measures[0].fmtv }, y: { name: g.measures[1].title, fmtv: g.measures[1].fmtv }, size: ms[2] ? { name: g.measures[2].title, fmtv: g.measures[2].fmtv } : null, series: [{ key: 'all', name: g.dims[0].name, color: { slot: 0 } }], points: pts, n: pts.length, notes: [] };
  const { r } = pearson(pts.map((p) => p.x), pts.map((p) => p.y)); out.r = r;
  if (s.trend && s.trend !== 'moving') { const fit = fitTrend(pts.map((p) => p.x), pts.map((p) => p.y), s.trend); if (fit) out.trend = { kind: fit.kind, predict: fit.predict, r2: fit.r2, text: `Trend line (R² ${fit.r2.toFixed(2)})` }; }
  return out;
}

/* ------------------------------------------------------ the table view */
const fv = (fmtv, v, short) => (v == null || v === '' ? '' : fmt(v, fmtv || { type: 'number' }, { short }));
/** Every chart as a plain table: the same numbers, readable without the picture. */
export function modelTable(model) {
  const notes = model.notes || [];
  switch (model.kind) {
    case 'xy': {
      const head = [model.x.title || model.x.name || '', ...model.series.map((s) => s.name)];
      const rows = model.cats.map((c, i) => [c.label, ...model.series.map((s) => fv(model.measure.fmtv, s.values[i]))]);
      if (model.trend) model.trend.forEach((tr) => { head.push(`${tr.series === model.series[0]?.name && model.series.length === 1 ? 'Trend' : `${tr.series} trend`}`); model.cats.forEach((_, i) => rows[i].push(fv(model.measure.fmtv, tr.values[i]))); });
      if (model.forecast) {
        model.forecast.future.forEach((f, h) => { const row = [`${f.label} (forecast)`, ...model.series.map((s) => { const fs = model.forecast.series.find((x) => x.series === s.name); return fs ? `${fv(model.measure.fmtv, fs.values[h])} (${fv(model.measure.fmtv, fs.lower[h], true)}–${fv(model.measure.fmtv, fs.upper[h], true)})` : ''; })]; while (row.length < head.length) row.push(''); rows.push(row); });
        if (model.stack === 'stacked') { head.push('Total forecast'); model.forecast.future.forEach((f, h) => { rows[model.cats.length + h][head.length - 1] = fv(model.measure.fmtv, model.forecast.series[0].values[h]); }); }
      }
      if (model.refs) model.refs.forEach((r) => notes.push(`${r.name}: ${fv(model.measure.fmtv, r.value)}`));
      return { head, rows, notes };
    }
    case 'kpi': {
      const rows = [[model.title + (model.period ? ` (${model.period})` : ''), fv(model.fmtv, model.value)]];
      if (model.delta) rows.push([`Change from ${model.delta.prevLabel}`, `${model.delta.abs >= 0 ? '+' : '−'}${fv(model.fmtv, Math.abs(model.delta.abs))}${model.delta.pct != null ? ` (${model.delta.pct >= 0 ? '+' : '−'}${Math.abs(model.delta.pct * 100).toFixed(1)}%)` : ''}`]);
      if (model.spark) model.spark.values.forEach((v, i) => rows.push([model.spark.labels[i], fv(model.fmtv, v)]));
      return { head: ['', 'Value'], rows, notes: model.partial ? [model.partial] : [] };
    }
    case 'parts': return { head: [model.dim?.name || '', model.measure.title, 'Share'], rows: model.parts.map((p) => [p.label, fv(model.measure.fmtv, p.value), `${(p.share * 100).toFixed(1)}%`]).concat(model.parts.length ? [['Total', fv(model.measure.fmtv, model.total), '100%']] : []), notes };
    case 'treemap': return { head: [...(model.parentDim ? [model.parentDim.name] : []), model.dim?.name || '', model.measure.title, 'Share'], rows: model.items.map((p) => [...(model.parentDim ? [p.parentLabel] : []), p.label, fv(model.measure.fmtv, p.value), `${((p.value / (model.total || 1)) * 100).toFixed(1)}%`]), notes };
    case 'hist': return { head: [model.col ? `${model.col} from` : '', 'to', 'Rows'], rows: model.counts.map((c, i) => [fv(model.fmtv, model.edges[i]), fv(model.fmtv, model.edges[i + 1]), c.toLocaleString()]), notes: notes.concat((model.refs || []).map((r) => `${r.name}: ${fv(model.fmtv, r.value)}`)) };
    case 'box': return { head: [model.dim?.name || '', 'Rows', 'Smallest', 'Lower quarter', 'Median', 'Upper quarter', 'Largest', 'Average', 'Unusual values'], rows: model.groups.map((g) => [g.label, g.n.toLocaleString(), ...[g.min, g.q1, g.med, g.q3, g.max, g.mean].map((v) => fv(model.fmtv, v)), g.outliers.length.toLocaleString()]), notes };
    case 'heat': return { head: [model.correlation ? '' : `${model.y.name} \\ ${model.x.name}`, ...model.xs.map((x) => x.label)], rows: model.ys.map((y, j) => [y.label, ...model.cells[j].map((v) => fv(model.measure.fmtv, v))]), notes };
    case 'scatter': {
      const head = [...(model.agg ? [model.detail.name] : []), model.x.name, model.y.name, ...(model.size ? [model.size.name] : []), ...(model.color ? [model.color.name] : [])];
      const rows = model.points.slice(0, 2000).map((p) => [...(model.agg ? [p.label] : []), fv(model.x.fmtv, p.x), fv(model.y.fmtv, p.y), ...(model.size ? [fv(model.size.fmtv, p.z)] : []), ...(model.color ? [model.series[p.s]?.name || ''] : [])]);
      const extra = []; if (model.r != null) extra.push(`Correlation: ${model.r.toFixed(2)}`); if (model.trend) extra.push(model.trend.text); if (model.points.length > 2000) extra.push(`The first 2,000 of ${model.points.length.toLocaleString()} points are listed.`);
      return { head, rows, notes: notes.concat(extra) };
    }
  }
  return { head: [], rows: [], notes };
}

/** A sentence or two that says what a chart shows: for screen readers, exports and the AI. */
export function describeModel(model) {
  const f = (fmtv, v) => fv(fmtv, v, Math.abs(v) >= 10000);
  switch (model.kind) {
    case 'xy': {
      const s0 = model.series[0]; if (!s0 || !model.cats.length) return 'No data to show.';
      const tot = model.cats.map((_, i) => (model.stack === 'stacked' ? model.series.reduce((a, s) => a + (Number(s.values[i]) || 0), 0) : Number(s0.values[i])));
      let hi = -1, lo = -1; tot.forEach((v, i) => { if (model.cats[i].k === OTHER || !Number.isFinite(v)) return; if (hi < 0 || v > tot[hi]) hi = i; if (lo < 0 || v < tot[lo]) lo = i; });
      if (hi < 0) return 'No data to show.';
      const what = model.measure.title || s0.name;
      let text = `${what} by ${model.x.name}${model.color ? ` and ${model.color.name}` : ''}, ${model.cats.length} ${model.x.time ? 'periods' : 'values'}. Highest: ${model.cats[hi].label} (${f(model.measure.fmtv, tot[hi])}). Lowest: ${model.cats[lo].label} (${f(model.measure.fmtv, tot[lo])}).`;
      if (model.trend?.[0]?.r2 != null) text += ` ${model.trend[0].text}.`;
      if (model.forecast) text += ` ${model.forecast.text}: ${model.forecast.future[model.forecast.future.length - 1].label} ≈ ${f(model.measure.fmtv, model.forecast.series[0].values.at(-1))}.`;
      return text;
    }
    case 'kpi': return `${model.title}${model.period ? ` in ${model.period}` : ''}: ${fv(model.fmtv, model.value)}${model.delta ? (model.delta.up == null ? `, the same as ${model.delta.prevLabel}` : `, ${model.delta.up ? 'up' : 'down'} ${model.delta.pct != null ? Math.abs(model.delta.pct * 100).toFixed(1) + '%' : fv(model.fmtv, Math.abs(model.delta.abs))} from ${model.delta.prevLabel}`) : ''}.`;
    case 'parts': return model.parts.length ? `${model.measure.title} split by ${model.dim?.name}: ${model.parts.slice(0, 6).map((p) => `${p.label} ${(p.share * 100).toFixed(0)}%`).join(', ')}.` : 'No data to show.';
    case 'treemap': return model.items.length ? `${model.measure.title} by ${model.dim?.name}; the biggest are ${model.items.slice(0, 3).map((p) => `${p.label} (${f(model.measure.fmtv, p.value)})`).join(', ')}.` : 'No data to show.';
    case 'hist': { if (!model.n) return 'No data to show.'; let mi = 0; model.counts.forEach((c, i) => { if (c > model.counts[mi]) mi = i; }); return `How ${model.col} is spread over ${model.n.toLocaleString()} rows. Most values are between ${fv(model.fmtv, model.edges[mi])} and ${fv(model.fmtv, model.edges[mi + 1])}.`; }
    case 'box': return model.groups.length ? `Spread of ${model.col}${model.dim ? ` by ${model.dim.name}` : ''}. ${model.groups.slice(0, 4).map((g) => `${g.label}: median ${fv(model.fmtv, g.med)}`).join('; ')}.` : 'No data to show.';
    case 'heat': if (model.correlation) { let best = null; model.ys.forEach((y, j) => model.cells[j].forEach((v, i) => { if (i > j && v != null && (!best || Math.abs(v) > Math.abs(best.v))) best = { v, a: model.xs[i].label, b: y.label }; })); return best ? `How ${model.xs.length} number columns move together. The strongest pair is ${best.b} and ${best.a} (${best.v.toFixed(2)}).` : 'Correlations need at least two number columns.'; }
      return `${model.measure.title} for each ${model.y.name} and ${model.x.name}${Number.isFinite(model.max) ? `, from ${fv(model.measure.fmtv, model.min)} to ${fv(model.measure.fmtv, model.max)}` : ''}.`;
    case 'scatter': return model.points.length ? `${model.y.name} against ${model.x.name} for ${model.n.toLocaleString()} ${model.agg ? model.detail.name + ' values' : 'rows'}${model.r != null ? `; correlation ${model.r.toFixed(2)}` : ''}${model.trend ? `; ${model.trend.text}` : ''}.` : 'No data to show.';
  }
  return '';
}

/* -------------------------------------------------------- choosing a chart */
/**
 * "Show me": picks a chart for the columns someone chose, the way an analyst would. Dates → a line,
 * categories and a number → ranked bars, two numbers → a scatter, one number → a histogram.
 */
export function suggestChart(t, names, { measures: chosen } = {}) {
  const cols = names.map((n) => colFor(t, n)).filter(Boolean);
  const isMeasure = (c) => c.type === 'number' && c.role !== 'dim';
  const nums = cols.filter(isMeasure), dates = cols.filter((c) => c.type === 'date'), cats = cols.filter((c) => !isMeasure(c) && c.type !== 'date');
  const agg = (c) => ({ col: c.name, agg: /price|rate|score|exam|grade|rating|avg|average|percent|age\b|size|sq ?ft|minutes|days|attendance|homework|per /i.test(c.name) || c.fmt?.kind === 'percent' ? 'avg' : 'sum' });
  const y = (chosen?.length ? chosen : nums.slice(0, dates.length || cats.length ? 2 : 1)).map(agg);
  const distinct = (c) => new Set(c.v.filter((x) => x != null)).size;
  if (dates.length && cats.length && nums.length) { const c = cats[0]; return distinct(c) <= 8 ? { type: 'line', x: { col: dates[0].name, part: 'auto' }, y: [y[0]], color: { col: c.name } } : { type: 'heatmap', x: { col: dates[0].name, part: 'auto' }, color: { col: c.name }, y: [y[0]] }; }
  if (dates.length && nums.length) return { type: 'line', x: { col: dates[0].name, part: 'auto' }, y };
  if (dates.length && cats.length) return { type: 'column', x: { col: dates[0].name, part: 'auto' }, y: [{ agg: 'count', as: 'Rows' }], color: distinct(cats[0]) <= 8 ? { col: cats[0].name } : null };
  if (dates.length) return { type: 'column', x: { col: dates[0].name, part: 'auto' }, y: [{ agg: 'count', as: 'Rows' }] };
  if (cats.length >= 2 && nums.length) { const [a, b] = cats.slice().sort((p, q) => distinct(p) - distinct(q)); return distinct(a) <= 5 ? { type: 'bar', x: { col: b.name }, y: [y[0]], color: { col: a.name }, stack: 'stacked' } : { type: 'heatmap', x: { col: a.name }, color: { col: b.name }, y: [y[0]] }; }
  if (cats.length && nums.length >= 2) return { type: 'scatter', x: { col: nums[0].name, agg: agg(nums[0]).agg }, y: [agg(nums[1])], detail: { col: cats[0].name } };
  if (cats.length && nums.length) return { type: 'bar', x: { col: cats[0].name }, y: [y[0]], sort: 'value-desc' };
  if (cats.length >= 2) return { type: 'heatmap', x: { col: cats[0].name }, color: { col: cats[1].name }, y: [{ agg: 'count', as: 'Rows' }] };
  if (cats.length) return { type: 'bar', x: { col: cats[0].name }, y: [{ agg: 'count', as: 'Rows' }], sort: 'value-desc' };
  if (nums.length >= 2) return { type: 'scatter', x: { col: nums[0].name, bin: false }, y: [{ col: nums[1].name, agg: 'none' }], trend: 'linear' };
  if (nums.length) return { type: 'histogram', x: { col: nums[0].name } };
  return null;
}
/** A short title for a spec, used for new charts. */
export function specTitle(t, spec) {
  const s = normalizeSpec(spec);
  if (s.name) return s.name;
  const m = s.y[0] ? mTitle(t, s.y[0]) : 'Rows';
  const by = [s.x?.col, s.color?.col, s.detail?.col].filter(Boolean);
  switch (s.type) {
    case 'histogram': return `Spread of ${s.x?.col || m}`;
    case 'box': return `Spread of ${s.y[0]?.col || ''}${s.x ? ` by ${s.x.col}` : ''}`;
    case 'scatter': case 'bubble': return s.detail ? `${m} and ${s.x?.col} by ${s.detail.col}` : `${m} and ${s.x?.col || ''}`;
    case 'kpi': return m;
    case 'correlation': return 'How the numbers move together';
  }
  return by.length ? `${m} by ${by.join(' and ')}` : m;
}
export { fmtMeasure };
