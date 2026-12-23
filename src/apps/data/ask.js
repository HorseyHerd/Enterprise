// Questions in plain words → charts, without an AI model. Understands things like “sales by month”,
// “top 5 products by revenue”, “average price per neighborhood”, “orders by day of the week”,
// “price vs size”, “share of sales by category in 2025” and “how many orders”. When an AI model is set up,
// the app asks it first (see aiSpecPrompt) and falls back to this.
import { colIndex, fmt } from './table.js';
import { CHART_TYPES, normalizeSpec, specTitle, suggestChart } from './chart-model.js';
import { AGGS, DATE_PARTS } from './aggregate.js';
import { isAdditive } from './stats.js';

const isMeasure = (c) => c.type === 'number' && c.role !== 'dim';
const STOP = new Set(['the', 'a', 'an', 'of', 'by', 'per', 'for', 'in', 'on', 'and', 'or', 'to', 'show', 'me', 'what', 'is', 'are', 'was', 'were', 'how', 'many', 'much', 'each', 'every', 'with', 'my', 'our', 'chart', 'graph', 'plot', 'make', 'draw', 'give', 'which', 'who', 'do', 'does', 'did', 'than', 'over', 'across', 'from', 'at', 'as', 'it', 'all', 'total', 'average', 'number', 'count']);
const words = (s) => s.toLowerCase().replace(/[“”"'’()[\]{}?!.,:;]/g, ' ').replace(/\s+/g, ' ').trim();
const variants = (name) => {
  const base = words(name); const out = new Set([base]);
  const noParen = words(name.replace(/\([^)]*\)/g, '')); if (noParen) out.add(noParen);
  for (const v of [...out]) { if (v.endsWith('s') && v.length > 3) out.add(v.slice(0, -1)); else out.add(v + 's'); if (v.endsWith('y')) out.add(v.slice(0, -1) + 'ies'); if (/[a-z]{3}ed$/.test(v)) out.add(v.slice(0, -2)); if (/[a-z]{3}ing$/.test(v)) out.add(v.slice(0, -3)); }
  return [...out].filter((v) => v.length >= 2);
};

/** Finds the columns a question mentions, longest names first, without overlaps. */
function mentions(t, q) {
  const found = []; const taken = new Array(q.length).fill(false);
  const cand = [];
  t.cols.forEach((c, i) => { for (const v of variants(c.name)) cand.push({ i, v }); });
  cand.sort((a, b) => b.v.length - a.v.length);
  for (const { i, v } of cand) {
    const re = new RegExp(`(^|\\s)${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'g'); let m;
    while ((m = re.exec(q))) {
      const start = m.index + m[1].length, end = start + v.length;
      if (taken.slice(start, end).some(Boolean)) continue;
      for (let k = start; k < end; k++) taken[k] = true;
      found.push({ i, start, end });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const PART_WORDS = [
  [/\b(day of (the )?week|weekday|weekdays|days of the week)\b/, 'dayOfWeek'], [/\b(hour of (the )?day|time of day|hours of the day|busy hours?)\b/, 'hourOfDay'],
  [/\b(month of (the )?year|months of the year|season|seasonal|seasons)\b/, 'monthOfYear'], [/\b(quarter of (the )?year)\b/, 'quarterOfYear'],
  [/\b(yearly|annual|annually|by year|per year|each year|every year|years)\b/, 'year'], [/\b(quarterly|by quarter|per quarter|each quarter|quarters)\b/, 'quarter'],
  [/\b(monthly|by month|per month|each month|every month|months)\b/, 'month'], [/\b(weekly|by week|per week|each week|every week|weeks)\b/, 'week'],
  [/\b(daily|by day|per day|each day|every day|days)\b/, 'day'], [/\b(hourly|by hour|per hour|each hour|hours)\b/, 'hour'],
];
const AGG_WORDS = [
  [/\b(average|avg|mean|typical)\b/, 'avg'], [/\bmedian\b/, 'median'], [/\b(how many|number of|count of|count)\b/, 'count'],
  [/\b(distinct|unique|different)\b/, 'countd'], [/\b(highest|largest|biggest|maximum|max|most expensive|peak)\b/, 'max'],
  [/\b(lowest|smallest|minimum|min|cheapest|least)\b/, 'min'], [/\b(spread|variation|standard deviation|stdev)\b/, 'stdev'],
  [/\b(total|sum|overall|altogether|combined)\b/, 'sum'],
];

const MONEY = /\b(sales|revenue|revenues|income|turnover|takings|money|spend|spending|spent|costs?|amounts?|value|earnings|profits?)\b/;
const COUNTING = /\b(how many|number of|count of|count)\s+$/;
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);

/**
 * Turns a question into a chart spec for table t. Returns { spec, explain } or { error }.
 */
export function questionToSpec(t, text) {
  const q = ` ${words(text)} `.replace(/\s+/g, ' ');
  if (!q.trim()) return { error: 'Type a question, like “sales by month”.' };
  const ms = mentions(t, q);
  const has = (re) => re.test(q);
  // which mentioned columns come after “by / per / for each / split by”
  const byPos = [...q.matchAll(/\b(by|per|for each|for every|across|split by|broken down by|grouped by|vs|versus|against|over)\b/g)].map((m) => m.index);
  const firstBy = byPos.length ? Math.min(...byPos) : Infinity;
  const afterBy = (m) => byPos.some((p) => p < m.start);
  let part = null; for (const [re, p] of PART_WORDS) if (re.test(q)) { part = p; break; }
  let agg = null; for (const [re, a] of AGG_WORDS) if (re.test(q)) { agg = a; break; }
  const topM = /\b(top|best|biggest|largest|highest)\s+(\d{1,3})\b/.exec(q) || /\b(\d{1,3})\s+(best|biggest|largest|highest|most)\b/.exec(q);
  const botM = /\b(bottom|worst|smallest|lowest)\s+(\d{1,3})\b/.exec(q) || /\b(\d{1,3})\s+(worst|smallest|lowest|least)\b/.exec(q);
  const numIn = (m) => (m ? +(/^\d+$/.test(m[1]) ? m[1] : m[2]) : null);
  const topN = numIn(topM) ?? numIn(botM);

  // filters: a year (“in 2025”) and values of category columns written in the question (“for Airport”)
  const filters = [];
  const dateCols = t.cols.filter((c) => c.type === 'date');
  const yearM = /\b(in|during|for|of)\s+((19|20)\d\d)\b/.exec(q);
  if (yearM && dateCols.length) { const y = +yearM[2]; const dc = ms.map((m) => t.cols[m.i]).find((c) => c.type === 'date') || dateCols[0]; filters.push({ col: dc.name, op: 'between', value: `${y}-01-01`, value2: `${y}-12-31 23:59:59` }); }
  const valueSpans = [];
  for (const c of t.cols) {
    if (c.type !== 'text' || c.role === 'measure') continue;
    const seen = new Set(); for (let r = 0; r < c.v.length && seen.size <= 300; r++) { const x = c.v[r]; if (x != null) seen.add(x); }
    if (seen.size > 300) continue;
    const hits = [];
    for (const v of seen) {
      const w = words(String(v)); if (w.length < 3 || STOP.has(w) || t.cols.some((x) => variants(x.name).includes(w))) continue;
      const m = new RegExp(`(^|\\s)${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`).exec(q);
      if (m) { hits.push(v); valueSpans.push([m.index + m[1].length, m.index + m[1].length + w.length]); }
    }
    if (hits.length && hits.length <= 6) filters.push({ col: c.name, op: 'is', values: hits });
  }
  const inValue = (m) => valueSpans.some(([a, b]) => m.start < b && m.end > a);
  const filterCols = new Set(filters.filter((f) => f.op === 'is').map((f) => f.col));

  // what is counted or added up, and what it is grouped by
  const live = ms.filter((m) => !inValue(m));
  let countY = null; const bools = []; let measures = []; let dims = [];
  for (const m of live) {
    const c = t.cols[m.i]; const said = q.slice(m.start, m.end);
    const counting = COUNTING.test(q.slice(0, m.start));
    const before = m.start < firstBy;
    if (!isMeasure(c) && c.type === 'text' && !countY && (counting || (before && distinct(c) > Math.max(60, c.v.length * 0.4)))) { countY = { col: c.name, agg: 'countd', as: cap(said) }; continue; }
    if (c.type === 'bool' && !afterBy(m)) { bools.push(c); continue; }
    if (isMeasure(c)) {
      // a number column after “by”, when something else is being measured, is a grouping (“price by bedrooms”)
      if (afterBy(m) && !/\b(vs|versus|against)\b/.test(q) && live.some((o) => o !== m && o.start < m.start && isMeasure(t.cols[o.i]))) dims.push(c); else measures.push(c);
      continue;
    }
    if (filterCols.has(c.name) && c.type !== 'date') continue;
    dims.push(c);
  }
  measures = [...new Set(measures)]; dims = [...new Set(dims)];
  const date = dims.find((c) => c.type === 'date') || (part ? dateCols[0] : null) || (has(/\b(over time|trend|trends|growth|history|timeline)\b/) ? dateCols[0] : null);
  const cats = dims.filter((c) => c.type !== 'date');

  const wants = (k) => ({
    pie: has(/\b(pie|donut|doughnut|share|shares|proportion|proportions|breakdown|percent of total|percentage of total|part of)\b/),
    line: has(/\b(line|trend|trends|over time|growth|history|timeline)\b/), area: has(/\barea\b/),
    scatter: has(/\b(scatter|vs|versus|against|relationship|related|correlat\w*)\b/), hist: has(/\b(distribution|histogram|spread of|range of)\b/),
    box: has(/\b(box ?plot|outliers?|unusual)\b/), heat: has(/\b(heat ?map|grid)\b/), tree: has(/\btree ?map\b/),
    column: has(/\b(column|columns|vertical)\b/), bar: has(/\b(bar|bars|horizontal|rank|ranking|ranked)\b/),
  })[k];

  const main = () => t.cols.find((c) => isMeasure(c) && c.fmt?.kind === 'currency' && isAdditive(c)) || t.cols.find((c) => isMeasure(c) && c.fmt?.kind === 'currency') || t.cols.find((c) => isMeasure(c) && /amount|total|revenue|sales|price|cost|value/i.test(c.name)) || t.cols.find((c) => isMeasure(c) && isAdditive(c)) || null;
  const noun = leadNoun(q, t, live, valueSpans);
  const aggFor = (c, a) => (a && a !== 'count' ? a : isAdditive(c) ? 'sum' : 'avg');
  const yOf = (c, a) => {
    if (c) return { col: c.name, agg: aggFor(c, a) };
    if (countY) return countY;
    if (bools[0]) return { col: bools[0].name, agg: 'avg' };
    const mm = main();
    if (mm && MONEY.test(q)) return { col: mm.name, agg: aggFor(mm, a) };
    if (noun) return { agg: 'count', as: noun };
    if (mm && !has(/\b(how many|number of|count)\b/)) return { col: mm.name, agg: aggFor(mm, a) };
    return { agg: 'count', as: 'Rows' };
  };
  const m0 = measures[0];
  let spec;
  if (measures.length >= 2 && (wants('scatter') || !date && !cats.length)) {
    let [yc, xc] = measures;
    if (/\b(vs|versus|against)\b/.test(q)) { const a = live.find((m) => t.cols[m.i] === yc); const b = live.find((m) => t.cols[m.i] === xc); if (a && b && a.start > b.start) [yc, xc] = [xc, yc]; }
    spec = { type: 'scatter', x: { col: xc.name, bin: false }, y: [{ col: yc.name, agg: 'none' }] };
    if (cats[0]) { const d = distinct(cats[0]); if (d > 3 && d <= 200) spec = { type: 'scatter', x: { col: xc.name, agg: aggFor(xc, agg) }, y: [{ col: yc.name, agg: aggFor(yc, agg) }], detail: { col: cats[0].name } }; else if (d <= 3) spec.color = { col: cats[0].name }; }
    if (has(/\b(trend|relationship|related|correlat\w*)\b/)) spec.trend = 'linear';
  } else if (wants('hist') && (m0 || date) && !cats.length) {
    spec = { type: 'histogram', x: { col: (m0 || date).name } };
  } else if (wants('box') && m0) {
    spec = { type: 'box', x: cats[0] ? { col: cats[0].name } : null, y: [{ col: m0.name, agg: 'none' }] };
  } else if (date) {
    const y = yOf(m0, agg); const p = part || 'auto'; const seasonal = /Of/.test(p);
    spec = { type: wants('column') || wants('bar') || seasonal ? 'column' : wants('area') ? 'area' : 'line', x: { col: date.name, part: p }, y: [y] };
    if (cats[0]) {
      const d = distinct(cats[0]);
      if (d <= 8) spec.color = { col: cats[0].name }; else spec = { type: 'heatmap', x: { col: date.name, part: p === 'auto' ? 'month' : p }, y: [y], color: { col: cats[0].name } };
    } else if (measures.length > 1) spec.y = measures.slice(0, 3).map((c) => yOf(c, agg));
    if (has(/\b(forecast|predict|prediction|future|projection|projected)\b/) && !seasonal) spec.forecast = 6;
    if (has(/\btrend line\b/)) spec.trend = 'linear';
  } else if (cats.length) {
    const c = cats[0]; const d = distinct(c); const y = yOf(m0, agg);
    if (wants('heat') && cats[1]) spec = { type: 'heatmap', x: { col: cats[1].name }, y: [y], color: { col: c.name } };
    else if (wants('tree')) spec = { type: 'treemap', x: { col: c.name }, y: [y] };
    else if (wants('pie') && d <= 8 && (y.agg === 'sum' || y.agg === 'count' || y.agg === 'countd')) spec = { type: 'donut', x: { col: c.name }, y: [y] };
    else {
      spec = { type: wants('column') || (d <= 6 && !wants('bar') && !topN) ? 'column' : 'bar', x: { col: c.name }, y: [y], sort: botM ? 'value-asc' : 'value-desc' };
      if (c.order || c.type === 'number' || c.type === 'bool') delete spec.sort;
      if (cats[1] && distinct(cats[1]) <= 8) { spec.color = { col: cats[1].name }; spec.stack = wants('pie') ? 'percent' : 'stacked'; }
      else if (measures.length > 1 && !cats[1]) spec.y = measures.slice(0, 3).map((x) => yOf(x, agg));
      if (has(/\b(average line|vs average|against average|above average|below average|compared to average|compared with average)\b/)) spec.ref = 'average';
    }
    if (topN) spec.top = Math.max(1, Math.min(100, topN));
  } else if (m0 || countY || bools.length || noun || has(/\b(how many|number of|total|count|rate|share)\b/)) {
    spec = { type: 'kpi', y: [yOf(m0, agg)] };
    if (dateCols[0] && !yearM) spec.x = { col: dateCols[0].name, part: 'month' };
  } else {
    return { error: `I couldn’t tell which columns you mean. Try naming one, like “${exampleQuestion(t)}”.` };
  }
  if (filters.length) spec.filters = filters;
  const s = normalizeSpec(spec);
  s.name = smartTitle(t, s, filters);
  return { spec: s, explain: explainSpec(t, s) };
}

/** The thing being counted when it isn't a column: “orders by hour” → Orders, “how many homes sold” → Homes sold. */
function leadNoun(q, t, live, valueSpans) {
  const m = /^\s*(?:show me |show |what (?:are|is|were) (?:the )?|how many |number of |count of |count )?([a-z][a-z -]*?)\s+(?:by|per|over|across|for each|each|in|during)\b/.exec(q)
    || /\b(?:how many|number of|count of)\s+([a-z][a-z -]{1,30}?)(?:\s+(?:were|was|are|is|did|do|have|has)\b|\s*$)/.exec(q);
  if (!m) return null;
  const start = m.index + m[0].indexOf(m[1]); const end = start + m[1].length;
  if (live.some((x) => x.start < end && x.end > start) || valueSpans.some(([a, b]) => a < end && b > start)) return null;
  const w = m[1].trim().split(' ').filter((x) => !STOP.has(x) && !MONEY.test(` ${x} `)).slice(0, 3).join(' ');
  if (!w || w.length < 3 || colIndex(t, w) >= 0) return null;
  return cap(w);
}
const distinct = (c) => { const s = new Set(); for (const x of c.v) { if (x != null) s.add(x); if (s.size > 400) break; } return s.size; };
function smartTitle(t, s, filters) {
  const base = specTitle(t, { ...s, name: '' });
  const extra = filters.filter((f) => f.op === 'is').map((f) => f.values.join(', '));
  const year = filters.find((f) => f.op === 'between' && /^\d{4}-01-01/.test(f.value));
  const top = s.top ? `Top ${s.top} ` : '';
  return `${top}${top ? base.charAt(0).toLowerCase() + base.slice(1) : base}${extra.length ? ` (${extra.join('; ')})` : ''}${year ? ` in ${year.value.slice(0, 4)}` : ''}`;
}
/** A one-line description of what a spec shows, for people who want to check it. */
export function explainSpec(t, s) {
  const type = CHART_TYPES[s.type]?.name || s.type;
  const m = s.y?.[0] ? (s.y[0].col ? `${AGGS[s.y[0].agg]?.toLowerCase() || s.y[0].agg} of ${s.y[0].col}`.replace(/^none of /, '') : `the number of ${(s.y[0].as || 'rows').toLowerCase()}`) : '';
  const x = s.x ? `${s.x.col}${s.x.part && s.x.part !== 'auto' ? ` (${DATE_PARTS[s.x.part]?.toLowerCase()})` : ''}` : '';
  const bits = [`${type}:`, m];
  if (x) bits.push(s.type === 'scatter' ? `against ${x}` : `by ${x}`);
  if (s.color) bits.push(`split by ${s.color.col}`);
  if (s.detail) bits.push(`one dot per ${s.detail.col}`);
  if (s.filters?.length) bits.push(`only where ${s.filters.map((f) => f.op === 'is' ? `${f.col} is ${f.values.join(' or ')}` : f.op === 'between' ? `${f.col} is in ${String(f.value).slice(0, 4)}` : f.col).join(' and ')}`);
  if (s.top) bits.push(`top ${s.top}`);
  return bits.filter(Boolean).join(' ').replace(/\s+/g, ' ');
}
/** A question that works for this table, for placeholders and hints. */
export function exampleQuestion(t) {
  const m = t.cols.find(isMeasure); const d = t.cols.find((c) => c.type === 'date'); const c = t.cols.find((x) => x.type === 'text' && x.role !== 'measure' && distinct(x) <= 30);
  if (m && d) return `${m.name.toLowerCase()} by month`;
  if (m && c) return `average ${m.name.toLowerCase()} by ${c.name.toLowerCase()}`;
  if (c) return `how many rows by ${c.name.toLowerCase()}`;
  return t.cols[0] ? `spread of ${t.cols[0].name.toLowerCase()}` : 'how many rows';
}
export function exampleQuestions(t, n = 4) {
  const out = new Set([exampleQuestion(t)]);
  const ms = t.cols.filter(isMeasure); const d = t.cols.find((c) => c.type === 'date'); const cs = t.cols.filter((x) => x.type === 'text' && x.role !== 'measure' && distinct(x) <= 40);
  if (ms[0] && cs[0]) out.add(`top 5 ${cs[0].name.toLowerCase()} by ${ms[0].name.toLowerCase()}`);
  if (d) out.add(`${ms[0] ? ms[0].name.toLowerCase() : 'rows'} by day of the week`);
  if (ms.length >= 2) out.add(`${ms[0].name.toLowerCase()} vs ${ms[1].name.toLowerCase()}`);
  if (ms[0] && cs[1]) out.add(`share of ${ms[0].name.toLowerCase()} by ${cs[1].name.toLowerCase()}`);
  if (ms[0]) out.add(`distribution of ${ms[0].name.toLowerCase()}`);
  return [...out].slice(0, n);
}

/** A chart that shows an automatic insight (see stats.insights). */
export function insightSpec(t, ins) {
  const [a, b] = ins.cols || []; const ok = (n) => n && colIndex(t, n) >= 0;
  const yOf = (n) => (ok(n) ? { col: n, agg: suggestChart(t, [n]).y?.[0]?.agg || 'sum' } : { agg: 'count', as: 'Rows' });
  switch (ins.kind) {
    case 'trend': case 'peak': return ok(a) ? { name: ins.title, type: 'line', x: { col: a, part: 'auto' }, y: [yOf(b)], trend: ins.kind === 'trend' ? 'linear' : undefined } : null;
    case 'season': return ok(a) ? { name: ins.title, type: 'column', x: { col: a, part: 'monthOfYear' }, y: [yOf(b)] } : null;
    case 'top': case 'pareto': return ok(a) ? { name: ins.title, type: 'bar', x: { col: a }, y: [yOf(b)], sort: 'value-desc' } : null;
    case 'diff': return ok(a) && ok(b) ? { name: ins.title, type: 'bar', x: { col: a }, y: [{ col: b, agg: 'avg' }], sort: 'value-desc', ref: 'average' } : null;
    case 'corr': return ok(a) && ok(b) ? { name: ins.title, type: 'scatter', x: { col: a, bin: false }, y: [{ col: b, agg: 'none' }], trend: 'linear' } : null;
    case 'negative': case 'outliers': return ok(a) ? { name: ins.title, type: 'box', y: [{ col: a, agg: 'none' }] } : null;
    default: return null;
  }
}

/* ---------------------------------------------------------------- AI model help */
/** What the AI model needs to know about a table: names, types and a few values. */
export function schemaText(t, { sample = 3 } = {}) {
  const lines = [`Table "${t.name}" with ${t.n.toLocaleString()} rows. Columns:`];
  for (const c of t.cols) {
    const ex = []; const seen = new Set();
    for (let r = 0; r < c.v.length && ex.length < sample; r++) { const x = c.v[r]; if (x == null) continue; const s = fmt(x, c); if (!seen.has(s)) { seen.add(s); ex.push(s); } }
    lines.push(`- "${c.name}" (${c.type === 'number' ? (c.role === 'dim' ? 'number used as a category' : 'number') : c.type === 'bool' ? 'yes/no' : c.type})${ex.length ? `, e.g. ${ex.map((x) => JSON.stringify(x)).join(', ')}` : ''}`);
  }
  return lines.join('\n');
}
export function aiSpecPrompt(t, question) {
  return `You turn a question about a table into a chart description in JSON. Reply with one JSON object and nothing else.

${schemaText(t)}

The JSON object has these fields:
- "type": one of ${Object.keys(CHART_TYPES).map((k) => `"${k}"`).join(', ')}.
- "x": {"col": column name, "part": for date columns one of "auto","year","quarter","month","week","day","hour","monthOfYear","dayOfWeek","hourOfDay"}. For scatter charts x is a number column, with "bin": false.
- "y": a list of {"col": column name, "agg": one of "sum","avg","median","count","countd","min","max"}. To count rows use {"agg":"count","as":"<what is counted>"}. For scatter, histogram and box charts use "agg":"none".
- "color": {"col": column name} to split into colored series (8 values at most).
- "detail": {"col": column name} for a scatter chart with one dot per value of that column.
- "filters": a list of {"col": name, "op": "is", "values": [...]} or {"col": name, "op": "between", "value": "2025-01-01", "value2": "2025-12-31"} or {"col": name, "op": ">", "value": number}.
- "sort": "value-desc" or "value-asc"; "top": a number of bars to keep; "trend": "linear"; "forecast": a number of periods; "ref": "average".
- "name": a short title for the chart.
Use only column names from the list, spelled exactly. Prefer a line chart over time for dates, a bar chart sorted by value for categories, and a kpi for a single number.

Question: ${question}`;
}
/** Reads the model's answer. Returns a spec or null. Every column it names must exist. */
export function readAiSpec(t, text) {
  const m = /\{[\s\S]*\}/.exec(String(text || '')); if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  if (!o || typeof o !== 'object' || !CHART_TYPES[o.type]) return null;
  const fix = (d) => { if (!d || typeof d !== 'object' || !d.col) return null; const i = colIndex(t, d.col); return i < 0 ? undefined : { ...d, col: t.cols[i].name }; };
  const s = { type: o.type, name: typeof o.name === 'string' ? o.name.slice(0, 120) : undefined };
  for (const k of ['x', 'color', 'detail', 'size']) { const v = fix(o[k]); if (v === undefined) return null; if (v) s[k] = v; }
  s.y = (Array.isArray(o.y) ? o.y : o.y ? [o.y] : []).map((y) => {
    if (!y || typeof y !== 'object') return null;
    if (!y.col) return { agg: 'count', as: typeof y.as === 'string' ? y.as.slice(0, 40) : 'Rows' };
    const i = colIndex(t, y.col); if (i < 0) return undefined;
    return { col: t.cols[i].name, agg: AGGS[y.agg] || y.agg === 'none' ? y.agg : 'sum', ...(typeof y.as === 'string' ? { as: y.as.slice(0, 60) } : {}) };
  });
  if (s.y.some((y) => y === undefined)) return null; s.y = s.y.filter(Boolean);
  s.filters = (Array.isArray(o.filters) ? o.filters : []).map((f) => { const d = fix(f); return d && ['is', 'isnot', 'between', '>', '>=', '<', '<=', '=', '!=', 'contains', 'top', 'bottom', 'inlast'].includes(d.op) ? d : null; }).filter(Boolean);
  if (o.sort === 'value-desc' || o.sort === 'value-asc') s.sort = o.sort;
  if (Number.isFinite(+o.top) && +o.top > 0) s.top = Math.min(100, Math.round(+o.top));
  if (o.trend && typeof o.trend === 'string') s.trend = o.trend;
  if (Number.isFinite(+o.forecast) && +o.forecast > 0) s.forecast = Math.min(36, Math.round(+o.forecast));
  if (o.ref === 'average' || o.ref === 'median') s.ref = o.ref;
  return normalizeSpec(s);
}
