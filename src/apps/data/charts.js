// Charts for Enterprise Data, part 2: drawing. Renders a chart model (chart-model.js) as SVG, with a hover
// tooltip, keyboard reading (arrow keys), a legend that isolates a series when clicked, click-to-filter
// for dashboards, and SVG/PNG export.
//
// The look follows a few fixed rules: one value axis, thin bars (24px at most) with a 4px rounded data end
// and a square base, 2px lines, 8px dots with a ring in the background color, a 2px gap between touching
// marks, hairline grids, a legend for two or more series, labels only where they help, text in text
// colors (never the series color), and a table view for every chart (built by the app from modelTable).
// The series colors are a palette checked for color-blind separation and contrast on both themes.
import { OTHER } from './aggregate.js';
import { niceScale, timeTicks } from './stats.js';
import { fmt, MONTH_NAMES } from './table.js';
import { describeModel } from './chart-model.js';
import { embeddedFontCSS } from '../../core/fonts.js';

const NS = 'http://www.w3.org/2000/svg';
export const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
// Sequential blue, steps 100 → 700
const SEQ = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];
export const THEMES = {
  light: {
    name: 'light', surface: '#ffffff', text: '#15171b', text2: '#4a515e', text3: '#7d8592', grid: '#e7e7e7', axis: '#c2c2c2', other: '#a9afb9',
    series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
    seq: SEQ, ordinal: [3, 11], div: { neg: ['#efefef', '#f4a3a3', '#ec4647', '#b52b2c'], pos: ['#efefef', '#9dc8f7', '#338ced', '#1757ac'] },
    good: '#006c10', bad: '#dc3c3d',
  },
  dark: {
    name: 'dark', surface: '#171a1f', text: '#e9ebf0', text2: '#aab0bc', text3: '#737a87', grid: '#2b2f37', axis: '#474c57', other: '#5d636e',
    series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
    seq: SEQ.slice().reverse(), ordinal: [2, 10], div: { neg: ['#383838', '#a83232', '#eb6263', '#f4a7a7'], pos: ['#383838', '#1b64be', '#338ced', '#84b9f3'] },
    good: '#53c556', bad: '#dc3c3d',
  },
};
export const currentTheme = () => (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
const keyOf = (k) => (k === null || k === undefined ? '\u0001null' : typeof k === 'string' ? 's' + k : 'n' + k);
export { keyOf as chartKey };

/* ------------------------------------------------------------- colors */
const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgb2hex = (r, g, b) => '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
function mix(a, b, t) { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); }
function ramp(stops, t) { t = Math.max(0, Math.min(1, t)); const p = t * (stops.length - 1); const i = Math.min(stops.length - 2, Math.floor(p)); return mix(stops[i], stops[i + 1], p - i); }
const lum = (h) => { const c = hex2rgb(h).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
/** White or near-black text on a fill, whichever reads better (checked with APCA on the palette and ramps: dark ink from luminance 0.37 up). */
export function inkOn(fill) { return lum(fill) > 0.37 ? '#0b0b0b' : '#ffffff'; }
const overlaps = (a, b) => !(a.x > b.x + b.w || a.x + a.w < b.x || a.y > b.y + b.h || a.y + a.h < b.y);
export function colorOf(c, T) {
  if (!c || c.other) return T.other;
  if (c.slot != null) return T.series[c.slot % 8];
  if (c.ordinal != null) { const [a, b] = T.ordinal; const i = c.of <= 1 ? b : Math.round(a + ((b - a) * c.ordinal) / (c.of - 1)); return T.seq[Math.max(0, Math.min(T.seq.length - 1, i))]; }
  return T.series[0];
}
const seqColor = (T, t) => ramp(T.seq, t);
const divColor = (T, v) => (v < 0 ? ramp(T.div.neg, -v) : ramp(T.div.pos, v));

/* -------------------------------------------------------------- text */
let mctx = null; const widthCache = new Map();
export function textWidth(s, size = 11, weight = 400) {
  s = String(s ?? ''); const key = `${size}|${weight}|${s}`; const hit = widthCache.get(key); if (hit != null) return hit;
  let w;
  try { if (!mctx && typeof document !== 'undefined') mctx = document.createElement('canvas').getContext('2d'); } catch { mctx = null; }
  if (mctx) { mctx.font = `${weight} ${size}px ${FONT}`; w = mctx.measureText(s).width; } else w = s.length * size * 0.56;
  if (widthCache.size > 20000) widthCache.clear(); widthCache.set(key, w); return w;
}
function fit(s, max, size = 11, weight = 400) {
  s = String(s ?? ''); if (textWidth(s, size, weight) <= max) return s;
  if (max < textWidth('…', size)) return '';
  let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (textWidth(s.slice(0, m) + '…', size, weight) <= max) lo = m; else hi = m - 1; }
  return lo ? s.slice(0, lo).trimEnd() + '…' : '';
}
const nfCache = new Map();
const nf = (dec) => { let f = nfCache.get(dec); if (!f) { f = new Intl.NumberFormat(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }); nfCache.set(dec, f); } return f; };
const withCur = (cur, body) => { const c = cur || '$'; return /^[A-Za-z]/.test(c) && c.length > 1 && !/\$$/.test(c) ? `${body} ${c}` : c + body; };
/** Axis labels: clean numbers, the same style all along one axis (full below 10,000, else 10K, 20K…). */
function axisFormatter(scale, fmtv, { full = false } = {}) {
  const f = fmtv?.fmt || {}; const kind = f.kind || 'number';
  if (kind === 'percent') { const dec = decimalsOf(scale.step * 100); return (v) => `${Math.abs(v) < 1e-12 ? '0' : (v < 0 ? '−' : '') + nf(dec).format(Math.abs(v) * 100)}%`; }
  const maxAbs = Math.max(Math.abs(scale.lo), Math.abs(scale.hi));
  const [div, suf] = full && maxAbs < 1e6 ? [1, ''] : maxAbs >= 1e12 ? [1e12, 'T'] : maxAbs >= 1e9 ? [1e9, 'B'] : maxAbs >= 1e6 ? [1e6, 'M'] : maxAbs >= 1e4 ? [1e3, 'K'] : [1, ''];
  const dec = decimalsOf(scale.step / div);
  return (v) => { if (Math.abs(v) < scale.step * 1e-6) return kind === 'currency' ? withCur(f.cur, '0') : '0'; const body = nf(dec).format(Math.abs(v) / div) + suf; const sign = v < 0 ? '−' : ''; return kind === 'currency' ? sign + withCur(f.cur, body) : sign + body; };
}
/** How many decimals a tick step needs to be written exactly (0.25 → 2, 0.5 → 1, 20 → 0). */
function decimalsOf(x) { const t = String(+Math.abs(x).toPrecision(10)); if (t.includes('e-')) return Math.min(6, +t.split('e-')[1]); const i = t.indexOf('.'); return i < 0 ? 0 : Math.min(6, t.length - i - 1); }
const fv = (fmtv, v, short) => (v == null || v === '' || (typeof v === 'number' && !Number.isFinite(v)) ? '–' : fmt(v, fmtv || { type: 'number' }, { short }).replace(/^-/, '−'));
/**
 * One style for a set of labels on the same chart: if any reaches 10,000 they are all shortened (5.9K next to
 * 10.4K, never 5,922 next to 10.4K); amounts in the thousands drop their cents.
 */
function labelFormatter(fmtv, values) {
  const f = fmtv?.fmt || {}; const kind = f.kind || 'number';
  if (kind === 'percent' || (fmtv?.type && fmtv.type !== 'number')) return (v) => fv(fmtv, v);
  let mx = 0; for (const v of values) if (v != null && Number.isFinite(v) && Math.abs(v) > mx) mx = Math.abs(v);
  if (mx < 1000) return (v) => fv(fmtv, v);
  if (mx < 10000) { const whole = f.dec > 0 ? { ...fmtv, fmt: { ...f, dec: 0 } } : fmtv; return (v) => fv(whole, v); }
  return (v) => {
    if (v == null || !Number.isFinite(v)) return '–';
    const a = Math.abs(v); const [div, suf] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : a >= 1e3 ? [1e3, 'K'] : [1, ''];
    const x = a / div; const body = suf ? nf(x >= 100 ? 0 : 1).format(x) + suf : nf(0).format(a);
    return (v < 0 ? '−' : '') + (kind === 'currency' ? withCur(f.cur, body) : body);
  };
}
/** Numbers in labels: 10K and up shortened, no cents on amounts in the thousands. */
function fshort(fmtv, v) {
  if (v == null || !Number.isFinite(v)) return '–';
  if (Math.abs(v) >= 10000) return fv(fmtv, v, true);
  const f = fmtv?.fmt; if (Math.abs(v) >= 1000 && f && (f.kind === 'currency' || f.kind === 'number' || !f.kind) && (f.dec ?? 0) > 0) return fmt(v, { ...fmtv, fmt: { ...f, dec: 0 } });
  return fv(fmtv, v);
}

/* -------------------------------------------------------------- svg */
function S(tag, attrs, text) {
  const e = document.createElementNS(NS, tag);
  if (attrs) for (const k in attrs) { const v = attrs[k]; if (v != null && v !== false) e.setAttribute(k, v === true ? '' : v); }
  if (text != null) e.textContent = text;
  return e;
}
const r1 = (x) => Math.round(x * 10) / 10;
/** A bar with a rounded data end and a square base. end: top, bottom, right or left. */
function barPath(x, y, w, h, r, end) {
  if (w <= 0 || h <= 0) return '';
  if (end === 'top' || end === 'bottom') r = Math.min(r, w / 2, h); else r = Math.min(r, h / 2, w);
  if (r <= 0.3) return `M${r1(x)},${r1(y)}h${r1(w)}v${r1(h)}h${r1(-w)}Z`;
  switch (end) {
    case 'top': return `M${r1(x)},${r1(y + h)}V${r1(y + r)}A${r},${r} 0 0 1 ${r1(x + r)},${r1(y)}H${r1(x + w - r)}A${r},${r} 0 0 1 ${r1(x + w)},${r1(y + r)}V${r1(y + h)}Z`;
    case 'bottom': return `M${r1(x)},${r1(y)}V${r1(y + h - r)}A${r},${r} 0 0 0 ${r1(x + r)},${r1(y + h)}H${r1(x + w - r)}A${r},${r} 0 0 0 ${r1(x + w)},${r1(y + h - r)}V${r1(y)}Z`;
    case 'right': return `M${r1(x)},${r1(y)}H${r1(x + w - r)}A${r},${r} 0 0 1 ${r1(x + w)},${r1(y + r)}V${r1(y + h - r)}A${r},${r} 0 0 1 ${r1(x + w - r)},${r1(y + h)}H${r1(x)}Z`;
    case 'left': return `M${r1(x + w)},${r1(y)}H${r1(x + r)}A${r},${r} 0 0 0 ${r1(x)},${r1(y + r)}V${r1(y + h - r)}A${r},${r} 0 0 0 ${r1(x + r)},${r1(y + h)}H${r1(x + w)}Z`;
  }
  return '';
}
const roundRect = (x, y, w, h, r) => { r = Math.max(0, Math.min(r, w / 2, h / 2)); return `M${r1(x + r)},${r1(y)}H${r1(x + w - r)}A${r},${r} 0 0 1 ${r1(x + w)},${r1(y + r)}V${r1(y + h - r)}A${r},${r} 0 0 1 ${r1(x + w - r)},${r1(y + h)}H${r1(x + r)}A${r},${r} 0 0 1 ${r1(x)},${r1(y + h - r)}V${r1(y + r)}A${r},${r} 0 0 1 ${r1(x + r)},${r1(y)}Z`; };
function linePath(pts) { let d = '', pen = false; for (const p of pts) { if (!p) { pen = false; continue; } d += (pen ? 'L' : 'M') + r1(p[0]) + ',' + r1(p[1]); pen = true; } return d; }

/* ---------------------------------------------------------- renderChart */
/**
 * Draws a chart. Returns { el, svg, redraw(size), destroy() }.
 * opts: width, height, theme ('light'|'dark'), interactive, onSelect({ dim, key, label }), highlight (Set of keys
 * of the category dimension to keep bright), title, subtitle (drawn inside the picture, for exports), labels.
 */
export function renderChart(model, opts = {}) {
  const root = document.createElement('div'); root.className = 'dc-chart';
  const svg = S('svg', { xmlns: NS, role: 'img', 'font-family': FONT });
  const tip = document.createElement('div'); tip.className = 'dc-tip'; tip.hidden = true;
  root.append(svg, tip);
  const state = { isolated: null, active: -1, nav: null, width: opts.width || 600, height: opts.height || 320 };
  const interactive = opts.interactive !== false;
  if (interactive) {
    root.tabIndex = 0; root.setAttribute('role', 'figure');
    root.setAttribute('aria-label', `${opts.label ? opts.label + '. ' : ''}${describeModel(model)} Use the arrow keys to read the values.`);
    root.addEventListener('keydown', (e) => {
      if (!state.nav) return;
      const k = e.key;
      if (k === 'Escape') { hideTip(); state.nav.clear?.(); return; }
      if (k === 'Enter' && state.active >= 0) { state.nav.select?.(state.active); e.preventDefault(); return; }
      const dir = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0; if (!dir) return;
      e.preventDefault(); const n = state.nav.count(); if (!n) return;
      state.active = state.active < 0 ? (dir > 0 ? 0 : n - 1) : (state.active + dir + n) % n;
      state.nav.show(state.active);
    });
    root.addEventListener('blur', () => { hideTip(); state.nav?.clear?.(); });
    svg.addEventListener('pointerleave', () => { hideTip(); state.nav?.clear?.(); });
  }
  svg.setAttribute('aria-label', describeModel(model));
  function hideTip() { tip.hidden = true; state.active = -1; }
  /** Shows the tooltip near a point: { head, rows: [{ value, name, color, line }], foot }. All text goes in as text. */
  function showTip(x, y, content) {
    tip.replaceChildren();
    if (content.head) { const h = document.createElement('div'); h.className = 'dc-tip-h'; h.textContent = content.head; tip.append(h); }
    for (const r of content.rows || []) {
      const row = document.createElement('div'); row.className = 'dc-tip-r' + (r.muted ? ' muted' : '');
      if (r.color) { const k = document.createElement('i'); k.className = 'dc-key' + (r.dash ? ' dash' : ''); k.style.setProperty('--c', r.color); row.append(k); }
      const b = document.createElement('b'); b.textContent = r.value; row.append(b);
      if (r.name) { const s = document.createElement('span'); s.textContent = r.name; row.append(s); }
      tip.append(row);
    }
    if (content.foot) { const f = document.createElement('div'); f.className = 'dc-tip-f'; f.textContent = content.foot; tip.append(f); }
    tip.hidden = false;
    const W = state.width, H = state.height; const tw = tip.offsetWidth || 160, th = tip.offsetHeight || 60;
    let left = x + 14, top = y - th / 2; if (left + tw > W - 4) left = x - 14 - tw; if (left < 4) left = 4;
    top = Math.max(4, Math.min(H - th - 4, top));
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
  function draw() {
    const W = state.width, H = state.height;
    root.style.width = W + 'px'; root.style.height = H + 'px';
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const T = THEMES[opts.theme || currentTheme()] || THEMES.dark;
    svg.append(S('rect', { x: 0, y: 0, width: W, height: H, fill: T.surface }));
    let top = 0;
    if (opts.title) { svg.append(S('text', { x: 16, y: 26, 'font-size': 15, 'font-weight': 600, fill: T.text }, fit(opts.title, W - 32, 15, 600))); top = 36; if (opts.subtitle) { svg.append(S('text', { x: 16, y: 46, 'font-size': 12, fill: T.text2 }, fit(opts.subtitle, W - 32, 12))); top = 56; } }
    const pad = opts.title ? 16 : 8;
    const box = { x: pad, y: top + (opts.title ? 4 : 6), w: W - pad * 2, h: H - top - (opts.title ? 4 : 6) - pad / 2 };
    const ctx = { svg, T, box, model, opts, state, showTip, hideTip, interactive, W, H };
    state.nav = null;
    try {
      const empty = isEmpty(model);
      if (empty) drawEmpty(ctx, empty);
      else switch (model.kind) {
        case 'xy': drawXY(ctx); break;
        case 'kpi': drawKPI(ctx); break;
        case 'parts': model.type === 'segmented' ? drawSegmented(ctx) : drawDonut(ctx); break;
        case 'treemap': drawTreemap(ctx); break;
        case 'hist': drawHist(ctx); break;
        case 'box': drawBox(ctx); break;
        case 'heat': drawHeat(ctx); break;
        case 'scatter': drawScatter(ctx); break;
      }
    } catch (e) { svg.replaceChildren(S('rect', { x: 0, y: 0, width: W, height: H, fill: T.surface })); drawEmpty(ctx, `This chart could not be drawn: ${e.message}`); console.error(e); }
  }
  svg.addEventListener('dc-redraw', () => draw());
  draw();
  return {
    el: root, svg,
    redraw(size) { if (size) { state.width = Math.max(120, Math.round(size.width)); state.height = Math.max(80, Math.round(size.height)); } hideTip(); draw(); },
    destroy() { root.remove(); },
  };
}
function isEmpty(m) {
  switch (m.kind) {
    case 'xy': return !m.cats.length || !m.series.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'kpi': return '';
    case 'parts': return !m.parts.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'treemap': return !m.items.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'hist': return !m.counts?.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'box': return !m.groups.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'heat': return !m.xs.length || !m.ys.length ? (m.notes?.[0] || 'No rows match.') : '';
    case 'scatter': return !m.points.length ? (m.notes?.[0] || 'No rows match.') : '';
  }
  return 'Nothing to draw.';
}
function drawEmpty({ svg, T, W, H }, text) {
  const words = String(text).split(' '); const lines = []; let line = '';
  for (const w of words) { const t2 = line ? line + ' ' + w : w; if (textWidth(t2, 12) > W - 40 && line) { lines.push(line); line = w; } else line = t2; }
  if (line) lines.push(line);
  lines.slice(0, 4).forEach((l, i) => svg.append(S('text', { x: W / 2, y: H / 2 - (lines.length - 1) * 8 + i * 16, 'text-anchor': 'middle', 'font-size': 12, fill: T.text2 }, l)));
}

/* ------------------------------------------------------------- legend */
/** A legend row (wrapping) at the top. items: [{ key, name, color, shape, off }]. Returns its height. */
function drawLegend(ctx, items, { onClick, min = 2 } = {}) {
  const { svg, T, box } = ctx; if (items.length < min) return 0;
  const g = S('g', { class: 'dc-legend' }); svg.append(g);
  let x = box.x, y = box.y + 9; const maxW = box.w; const rowH = 18;
  for (const it of items) {
    const label = fit(it.name, Math.min(it.key == null ? 300 : 180, maxW - 24), 12);
    const w = 16 + textWidth(label, 12) + 14;
    if (x > box.x && x + w > box.x + maxW) { x = box.x; y += rowH; }
    const click = onClick && it.key != null;
    const item = S('g', { class: 'dc-legend-item', opacity: it.off ? 0.35 : 1, transform: `translate(${r1(x)},${r1(y)})`, cursor: click ? 'pointer' : null });
    if (it.shape === 'line') item.append(S('line', { x1: 0, x2: 12, y1: 0, y2: 0, stroke: it.color, 'stroke-width': 2, 'stroke-linecap': 'round' }));
    else if (it.shape === 'dash') item.append(S('line', { x1: 0, x2: 12, y1: 0, y2: 0, stroke: it.color, 'stroke-width': 1.5, 'stroke-dasharray': '4 2' }));
    else if (it.shape === 'band') { item.append(S('rect', { x: 0, y: -5, width: 12, height: 10, rx: 2, fill: it.color, 'fill-opacity': 0.18 })); item.append(S('line', { x1: 0, x2: 12, y1: 0, y2: 0, stroke: it.color, 'stroke-width': 1.5, 'stroke-dasharray': '4 2' })); }
    else if (it.shape === 'dot') item.append(S('circle', { cx: 5, cy: 0, r: 4, fill: it.color }));
    else item.append(S('rect', { x: 0, y: -5, width: 10, height: 10, rx: 2, fill: it.color }));
    item.append(S('text', { x: 16, y: 4, 'font-size': 12, fill: T.text2 }, label));
    if (click) { item.append(S('rect', { x: -4, y: -9, width: w - 6, height: 18, fill: 'transparent' })); item.addEventListener('click', (e) => { e.stopPropagation(); onClick(it.key); }); }
    item.append(S('title', null, `${it.name}${click ? ' (click to show only this; click again to show all)' : ''}`));
    g.append(item); x += w;
  }
  const h = y - box.y + 12;
  box.y += h + 4; box.h -= h + 4;
  return h;
}

/* ---------------------------------------------------- columns, bars, lines */
function drawXY(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  const vis = m.series.filter((s) => state.isolated == null || keyOf(s.key) === state.isolated);
  const shape = m.mark === 'line' ? 'line' : 'rect';
  const multi = m.series.length > 1;
  const horiz = m.orient === 'h';
  const fc = m.forecast && !horiz ? m.forecast : null;
  const n = m.cats.length, N = n + (fc ? fc.future.length : 0);
  const stacked = m.stack !== 'none' && vis.length > 1;
  const labelsMode = opts.labels ?? m.spec?.labels ?? 'auto';
  const trends = (m.trend || []).filter((tr) => tr.series === 'Total' || vis.some((s) => s.name === tr.series));
  // value extent
  let lo = Infinity, hi = -Infinity; const see = (v) => { if (v == null || !Number.isFinite(v)) return; if (v < lo) lo = v; if (v > hi) hi = v; };
  if (stacked) { for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of vis) { const v = Number(s.values[i]) || 0; if (v >= 0) p += v; else q += v; } see(p); see(q); } }
  else for (const s of vis) s.values.forEach(see);
  trends.forEach((tr) => tr.values.forEach(see));
  if (fc) fc.series.forEach((f) => { f.lower.forEach(see); f.upper.forEach(see); });
  (m.refs || []).forEach((r) => see(r.value));
  if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
  if (m.mark !== 'line') { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  if (m.stack === 'percent') { lo = 0; hi = Math.max(1, hi); }
  const plotLen = horiz ? box.w : box.h;
  // value labels sit above the bars: leave room for the tallest one
  const barLabels = m.mark === 'bar' && !horiz && labelsMode !== 'none' && m.stack !== 'percent' && (vis.length === 1 || stacked);
  if (barLabels) { const pad = (hi - lo) * (18 / Math.max(80, plotLen - 50)); if (hi > 0) hi += pad; if (lo < 0) lo -= pad; }
  const count = Math.max(2, Math.min(8, Math.round(plotLen / (horiz ? 90 : 46)))); const zero = m.mark !== 'line' || lo <= 0 || lo < hi * 0.4;
  let scale = niceScale(lo, hi, count, { zero });
  // with label room added, take the tightest of a few tick counts (0–70% rather than 0–80% for a 58% bar)
  if (barLabels) for (const c of [count + 1, count + 2]) { const s2 = niceScale(lo, hi, c, { zero }); if (s2.ticks.length <= 9 && s2.hi - s2.lo < scale.hi - scale.lo - 1e-12) scale = s2; }
  const seriesItems = () => m.series.map((s) => ({ key: keyOf(s.key), name: s.name, color: colorOf(s.color, T), shape, off: state.isolated != null && keyOf(s.key) !== state.isolated }));
  const isolate = (k) => { if (k == null) return; state.isolated = state.isolated === k ? null : k; ctx.hideTip(); redrawSame(ctx); };
  if (horiz) { if (multi) drawLegend(ctx, seriesItems(), { onClick: isolate }); return drawHBars(ctx, vis, scale, stacked); }
  const tickLabels = scale.ticks.map(axisFormatter(scale, m.measure.fmtv));
  const tickW = Math.max(...tickLabels.map((l) => textWidth(l, 11))) + 10;
  // labels in the right margin: reference lines (always named, with their value) and line ends (four series at most)
  const cap = Math.min(150, box.w * 0.3);
  const refItems = (m.refs || []).map((r) => { const num = fshort(m.measure.fmtv, r.value); const one = `${r.name} ${num}`; const lines = textWidth(one, 11) + 8 <= cap ? [one] : [fit(r.name, cap - 8, 11), num]; return { value: r.value, lines, w: Math.max(...lines.map((l) => textWidth(l, 11))) }; });
  const wantEnds = m.mark !== 'bar' && vis.length <= 4 && labelsMode !== 'none' && !fc;
  const ends = wantEnds ? vis.map((s, j) => { const li = lastIndex(s.values); if (li < 0) return null; let v = s.values[li]; if (stacked) v = vis.slice(0, j + 1).reduce((a, z) => a + (Number(z.values[li]) || 0), 0); const text = fit(multi ? s.name : fshort(m.measure.fmtv, s.values[li]), cap - 14, 11); return { v, li, text, w: textWidth(text, 11) }; }).filter(Boolean) : [];
  const labelBoxes = (yOf) => [...refItems.map((r) => ({ top: yOf(r.value) + 4 - (r.lines.length - 1) * 6.5 - 10, h: r.lines.length * 13, ref: true })), ...ends.map((e) => ({ top: yOf(e.v) - 9, h: 13 }))].sort((a, b) => a.top - b.top);
  const clashes = (boxes) => { for (let i = 1; i < boxes.length; i++) if (boxes[i].top < boxes[i - 1].top + boxes[i - 1].h && !(boxes[i].ref && boxes[i - 1].ref)) return true; return false; };
  // lines named at well-apart ends need no legend; check on a slightly smaller plot so the final one has room
  const provH = Math.max(40, box.h - 56);
  const namedEnds = multi && wantEnds && ends.length === vis.length && !clashes(labelBoxes((v) => provH * (1 - (v - scale.lo) / (scale.hi - scale.lo))));
  const extras = [];
  if (trends.length) extras.push({ key: null, name: trends.length === 1 ? trends[0].text : 'Trend lines (dashed)', color: T.text2, shape: 'dash' });
  if (fc) extras.push({ key: null, name: 'Forecast, with the 90% range shaded', color: T.text2, shape: 'band' });
  const legendItems = [...(multi && !namedEnds ? seriesItems() : []), ...extras];
  if (legendItems.length) drawLegend(ctx, legendItems, { onClick: multi && !namedEnds ? isolate : null, min: 1 });
  if (m.measure.title && box.h > 150) { svg.append(S('text', { x: box.x, y: box.y + 9, 'font-size': 11, fill: T.text2 }, fit(m.measure.title, box.w, 11))); box.y += 16; box.h -= 16; }
  const right = Math.max(10, ...refItems.map((r) => r.w + 12), ...(wantEnds ? ends.map((e) => e.w + 14) : []));
  const x0 = box.x + tickW, x1 = box.x + box.w - right, pw = x1 - x0;
  const bw = pw / N; const xc = (i) => x0 + bw * (i + 0.5);
  const catAt = (i) => (i < n ? m.cats[i] : { ...fc.future[i - n], short: fc.future[i - n].label });
  const axis = catAxisLayout(N, bw, catAt, m.x);
  const P = { x0, x1, y0: box.y + 4, y1: box.y + box.h - axis.h };
  const ph = P.y1 - P.y0; if (pw < 30 || ph < 30) return drawEmpty(ctx, 'Make the chart bigger to see it.');
  const y = (v) => P.y1 - ((v - scale.lo) / (scale.hi - scale.lo)) * ph;
  // grid and value axis
  const grid = S('g'); svg.append(grid);
  scale.ticks.forEach((t, i) => { const yy = Math.round(y(t)) + 0.5; grid.append(S('line', { x1: P.x0, x2: P.x1, y1: yy, y2: yy, stroke: t === 0 ? T.axis : T.grid, 'stroke-width': 1 })); grid.append(S('text', { x: P.x0 - 8, y: yy + 4, 'text-anchor': 'end', 'font-size': 11, fill: T.text2, 'font-variant-numeric': 'tabular-nums' }, tickLabels[i])); });
  if (scale.lo > 0 || scale.hi < 0) grid.append(S('line', { x1: P.x0, x2: P.x1, y1: Math.round(P.y1) + 0.5, y2: Math.round(P.y1) + 0.5, stroke: T.axis }));
  drawCatLabels(ctx, P, axis, xc);
  if (m.x?.title && !m.x.time) grid.append(S('title', null, m.x.title));
  if (fc) { const xx = Math.round(P.x0 + bw * n) + 0.5; svg.append(S('line', { x1: xx, x2: xx, y1: P.y0, y2: P.y1, stroke: T.grid })); svg.append(S('text', { x: xx + 6, y: P.y0 + 11, 'font-size': 11, fill: T.text2 }, 'Forecast')); }
  const base = y(Math.max(scale.lo, Math.min(scale.hi, 0)));
  const hl = opts.highlight; const dimCat = (i) => hl && hl.size && !hl.has(keyOf(m.cats[i].k));
  const marks = S('g'); svg.append(marks);
  const refsG = S('g'); const linesG = S('g'); svg.append(refsG, linesG);
  const hits = S('g', { fill: 'transparent' }); svg.append(hits);
  const fmtV = (v) => fv(m.measure.fmtv, v);
  const refYs = refItems.map((r) => Math.round(y(r.value)) + 0.5);
  const free = (b) => !refYs.some((ry) => b.y < ry + 2 && b.y + b.h > ry - 2);
  // ---- bars
  if (m.mark === 'bar') {
    const gap = 2;
    if (stacked) {
      const barW = Math.max(1, Math.min(24, bw * 0.72));
      const totals = m.cats.map((_, i) => vis.reduce((a, s) => a + (Number(s.values[i]) || 0), 0));
      const lab = labelFormatter(m.measure.fmtv, totals);
      for (let i = 0; i < n; i++) {
        let up = 0, down = 0; const segs = [];
        for (const s of vis) { const v = Number(s.values[i]) || 0; if (!v) continue; if (v > 0) { segs.push({ s, a: up, b: up + v, dir: 1 }); up += v; } else { segs.push({ s, a: down, b: down + v, dir: -1 }); down += v; } }
        const lastUp = segs.filter((q) => q.dir > 0).at(-1), lastDown = segs.filter((q) => q.dir < 0).at(-1);
        const x = xc(i) - barW / 2; const total = totals[i];
        for (const q of segs) {
          const ya = y(q.a), yb = y(q.b); const outer = q === lastUp || q === lastDown;
          let y0 = Math.min(ya, yb), hh = Math.abs(yb - ya);
          if (!outer && hh > gap + 0.5) { if (q.dir > 0) { y0 += gap; hh -= gap; } else hh -= gap; }
          const d = outer ? barPath(x, y0, barW, hh, 4, q.dir > 0 ? 'top' : 'bottom') : `M${r1(x)},${r1(y0)}h${r1(barW)}v${r1(hh)}h${r1(-barW)}Z`;
          const p = S('path', { d, fill: colorOf(q.s.color, T), class: 'dc-mark', opacity: dimCat(i) ? 0.3 : null }); marks.append(p);
          const hit = S('rect', { x: r1(xc(i) - bw / 2), y: r1(y0), width: r1(bw), height: r1(Math.max(hh, 6)), class: 'dc-hit' }); hits.append(hit);
          hoverMark(ctx, hit, p, () => ({ head: m.cats[i].label, rows: [{ value: fmtV(q.b - q.a), name: q.s.name, color: colorOf(q.s.color, T) }, { value: fmtV(total), name: 'Total', muted: true }], foot: m.stack === 'percent' ? null : `${pctOf(q.b - q.a, total)} of the total` }), () => select(ctx, i, q.s));
        }
        if (barLabels && n <= 12 && up > 0) { const t = lab(total); const tw = textWidth(t, 11); const ty = y(up) - 6; if (tw <= bw + 6 && ty > P.y0 + 6 && free({ x: xc(i) - tw / 2, y: ty - 11, w: tw, h: 13 })) marks.append(S('text', { x: xc(i), y: ty, 'text-anchor': 'middle', 'font-size': 11, fill: T.text }, t)); }
      }
    } else {
      const k = vis.length; const barW = Math.max(1, Math.min(24, (bw * 0.72 - (k - 1) * gap) / k)); const groupW = k * barW + (k - 1) * gap;
      const single = vis.length === 1 ? vis[0] : null;
      const lab = single ? labelFormatter(m.measure.fmtv, single.values) : null;
      let maxI = -1; if (single) single.values.forEach((v, i) => { if (v != null && (maxI < 0 || v > single.values[maxI])) maxI = i; });
      vis.forEach((s, j) => {
        for (let i = 0; i < n; i++) {
          const v = s.values[i]; if (v == null) continue;
          const x = xc(i) - groupW / 2 + j * (barW + gap);
          const yv = y(v); const y0 = Math.min(yv, base), hh = Math.max(Math.abs(base - yv), v ? 1 : 0);
          const p = S('path', { d: barPath(x, y0, barW, hh, 4, v >= 0 ? 'top' : 'bottom'), fill: colorOf(s.color, T), class: 'dc-mark', opacity: dimCat(i) ? 0.3 : null }); marks.append(p);
          const hit = S('rect', { x: r1(k > 1 ? x - gap / 2 : xc(i) - bw / 2), y: P.y0, width: r1(k > 1 ? barW + gap : bw), height: r1(ph), class: 'dc-hit' }); hits.append(hit);
          hoverMark(ctx, hit, p, () => ({ head: m.cats[i].label, rows: (k > 1 ? vis : [s]).map((z) => ({ value: fmtV(z.values[i]), name: z.name, color: colorOf(z.color, T), muted: z !== s })) }), () => select(ctx, i, k > 1 ? s : null));
          if (single && barLabels) {
            const show = labelsMode === 'all' || (n <= 12 && labelsMode === 'auto') || i === maxI;
            const t = lab(v); const tw = textWidth(t, 11); const ty = v >= 0 ? yv - 6 : yv + 14;
            if (show && tw <= Math.max(bw + 4, 28) && ty > P.y0 + 6 && ty < P.y1 + 2 && free({ x: xc(i) - tw / 2, y: ty - 11, w: tw, h: 13 })) marks.append(S('text', { x: xc(i), y: ty, 'text-anchor': 'middle', 'font-size': 11, fill: T.text }, t));
          }
        }
      });
    }
  }
  // ---- reference lines (over bars, under lines); their names go in the margin
  refYs.forEach((ry) => refsG.append(S('line', { x1: P.x0, x2: P.x1, y1: ry, y2: ry, stroke: T.text2, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' })));
  // ---- lines and areas
  const pt = (i, v) => (v == null || !Number.isFinite(v) ? null : [xc(i), y(v)]);
  if (m.mark !== 'bar') {
    const lower = new Array(n).fill(0);
    vis.forEach((s) => {
      const color = colorOf(s.color, T);
      const vals = stacked ? s.values.map((v, i) => (v == null ? null : lower[i] + (Number(v) || 0))) : s.values;
      if (m.mark === 'area') {
        const top = vals.map((v, i) => pt(i, v));
        let d = ''; let run = [];
        const flush = () => { if (run.length) { const back = run.slice().reverse().map((i) => [xc(i), stacked ? y(lower[i]) : base]); d += linePath(run.map((i) => top[i])) + linePath(back).replace(/^M/, 'L') + 'Z'; run = []; } };
        for (let i = 0; i < n; i++) { if (top[i]) run.push(i); else flush(); } flush();
        marks.append(S('path', { d, fill: color, 'fill-opacity': stacked ? 0.14 : 0.1, stroke: 'none' }));
      }
      const pts = vals.map((v, i) => pt(i, v));
      const partial = m.partialLast && n >= 2;
      linesG.append(S('path', { d: linePath(partial ? pts.slice(0, n - 1) : pts), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      if (partial && pts[n - 2] && pts[n - 1]) linesG.append(S('path', { d: linePath([pts[n - 2], pts[n - 1]]), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '3 3', 'stroke-linecap': 'round' }));
      const li = lastIndex(vals);
      if (li >= 0 && !fc) { const hollow = partial && li === n - 1; linesG.append(S('circle', { cx: pts[li][0], cy: pts[li][1], r: 5, fill: hollow ? T.surface : color, stroke: hollow ? color : T.surface, 'stroke-width': 2 })); }
      // a value with no neighbours needs a dot to be seen
      vals.forEach((v, i) => { if (v != null && i !== li && vals[i - 1] == null && vals[i + 1] == null) linesG.append(S('circle', { cx: xc(i), cy: y(v), r: 4, fill: color })); });
      if (stacked) vals.forEach((v, i) => { if (v != null) lower[i] = v; });
    });
  }
  // ---- trend lines and forecasts (named in the legend)
  trends.forEach((tr) => linesG.append(S('path', { d: linePath(tr.values.map((v, i) => pt(i, v))), fill: 'none', stroke: tr.color && vis.length > 1 ? colorOf(tr.color, T) : T.text2, 'stroke-width': 1.5, 'stroke-dasharray': '6 4', opacity: 0.9 })));
  const fcSeries = fc ? fc.series.map((f) => {
    const s = vis.find((z) => z.name === f.series) || (f.series === 'Total' ? { color: null, values: m.cats.map((_, i) => vis.reduce((a, z) => a + (Number(z.values[i]) || 0), 0)) } : null);
    return s ? { f, s, color: s.color ? colorOf(s.color, T) : T.text2 } : null;
  }).filter(Boolean) : [];
  for (const { f, s, color } of fcSeries) {
    const last = lastIndex(s.values); if (last < 0) continue;
    const start = [xc(last), y(s.values[last])];
    const band = [start, ...f.upper.map((v, h) => [xc(n + h), y(v)]), ...f.lower.map((v, h) => [xc(n + h), y(v)]).reverse()];
    linesG.append(S('path', { d: linePath(band) + 'Z', fill: color, 'fill-opacity': 0.1, stroke: 'none' }));
    linesG.append(S('path', { d: linePath([start, ...f.values.map((v, h) => [xc(n + h), y(v)])]), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-dasharray': '6 4', 'stroke-linecap': 'round' }));
    linesG.append(S('circle', { cx: xc(N - 1), cy: y(f.values.at(-1)), r: 5, fill: T.surface, stroke: color, 'stroke-width': 2 }));
  }
  // ---- margin labels: reference names always; line ends only if none would touch (no nudging)
  const refBoxes = refItems.map((r, j) => ({ r, top: refYs[j] + 4 - (r.lines.length - 1) * 6.5 - 10, h: r.lines.length * 13 })).sort((a, b) => a.top - b.top);
  for (let i = 1; i < refBoxes.length; i++) refBoxes[i].top = Math.max(refBoxes[i].top, refBoxes[i - 1].top + refBoxes[i - 1].h + 1);
  for (const b of refBoxes) b.r.lines.forEach((line, k) => svg.append(S('text', { x: P.x1 + 6, y: b.top + 10 + k * 13, 'font-size': 11, fill: T.text2 }, line)));
  if (wantEnds && ends.length) {
    const boxes = [...refBoxes.map((b) => ({ top: b.top, h: b.h, ref: true })), ...ends.map((e) => ({ top: y(e.v) - 9, h: 13 }))].sort((a, b) => a.top - b.top);
    if (namedEnds || !clashes(boxes)) for (const e of ends) svg.append(S('text', { x: xc(e.li) + 9, y: y(e.v) + 4, 'font-size': 11, fill: T.text }, e.text));
  }
  // ---- hover: a crosshair for lines and areas, listing every series
  if (m.mark !== 'bar' && ctx.interactive) {
    const cross = S('line', { y1: P.y0, y2: P.y1, stroke: T.text3, 'stroke-width': 1, visibility: 'hidden' }); svg.insertBefore(cross, linesG);
    const dots = S('g', { visibility: 'hidden' }); svg.append(dots);
    const area = S('rect', { x: P.x0, y: P.y0, width: pw, height: ph, fill: 'transparent', class: 'dc-hit-area' }); svg.append(area);
    const showAt = (i) => {
      const xx = Math.round(xc(i)) + 0.5; cross.setAttribute('x1', xx); cross.setAttribute('x2', xx); cross.setAttribute('visibility', 'visible');
      dots.replaceChildren(); dots.setAttribute('visibility', 'visible');
      const rows = []; let acc = 0; const ys = [];
      if (i < n) vis.forEach((s) => { const v = s.values[i]; const c = colorOf(s.color, T); if (v != null) { const yv = y(stacked ? (acc += Number(v) || 0) : v); ys.push(yv); dots.append(S('circle', { cx: xc(i), cy: yv, r: 5, fill: c, stroke: T.surface, 'stroke-width': 2 })); } rows.push({ value: fmtV(v), name: s.name, color: c }); });
      if (i < n) trends.forEach((tr) => { if (tr.values[i] != null) rows.push({ value: fmtV(tr.values[i]), name: trends.length > 1 ? `${tr.series} trend` : 'Trend', color: tr.color && vis.length > 1 ? colorOf(tr.color, T) : T.text2, dash: true, muted: true }); });
      if (i >= n) for (const { f, color } of fcSeries) { const h = i - n; const yv = y(f.values[h]); ys.push(yv); dots.append(S('circle', { cx: xc(i), cy: yv, r: 5, fill: T.surface, stroke: color, 'stroke-width': 2 })); rows.push({ value: fmtV(f.values[h]), name: `${f.series} (likely ${fshort(m.measure.fmtv, f.lower[h])} to ${fshort(m.measure.fmtv, f.upper[h])})`, color, dash: true }); }
      if (stacked && i < n && m.stack !== 'percent') rows.push({ value: fmtV(vis.reduce((a, z) => a + (Number(z.values[i]) || 0), 0)), name: 'Total', muted: true });
      const head = i < n ? m.cats[i].label + (m.partialLast && i === n - 1 ? ' (not complete)' : '') : `${fc.future[i - n].label} (forecast)`;
      ctx.showTip(xc(i), ys.length ? Math.min(...ys) : (P.y0 + P.y1) / 2, { head, rows });
      state.active = i;
    };
    const fromX = (cx) => Math.max(0, Math.min(N - 1, Math.floor((cx - P.x0) / bw)));
    area.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); showAt(fromX(e.clientX - r.left)); });
    area.addEventListener('click', (e) => { const r = svg.getBoundingClientRect(); const i = fromX(e.clientX - r.left); if (i < n) select(ctx, i, null); });
    state.nav = { count: () => N, show: showAt, select: (i) => i < n && select(ctx, i, null), clear: () => { cross.setAttribute('visibility', 'hidden'); dots.setAttribute('visibility', 'hidden'); } };
  } else if (ctx.interactive) navFromHits(ctx, [...hits.children]);
}
const lastIndex = (vals) => { for (let i = vals.length - 1; i >= 0; i--) if (vals[i] != null && Number.isFinite(vals[i])) return i; return -1; };
const pctOf = (v, tot) => (tot ? `${((v / tot) * 100).toFixed(Math.abs(v / tot) < 0.1 ? 1 : 0)}%` : '–');
const redrawSame = (ctx) => ctx.svg.dispatchEvent(new CustomEvent('dc-redraw'));
/** Keyboard reading for charts made of separate marks: arrows move between them, Enter selects. */
function navFromHits(ctx, els) {
  ctx.state.nav = { count: () => els.length, show: (i) => els[i]?.dispatchEvent(new Event('dc-focus')), select: (i) => els[i]?.dispatchEvent(new Event('click')), clear: () => els.forEach((h) => h.dispatchEvent(new Event('dc-blur'))) };
}

/* ---------------------------------------------------------- category axis */
/**
 * Where the category names go under a plot: { h, items: [{ i, lines, row }] }. Dates get calendar steps
 * (every month, quarter, year…); names of things are never dropped: they wrap onto two lines, then take
 * turns on two rows, then shorten. Only ordered axes (dates, numbers) skip labels to make room.
 */
function catAxisLayout(N, bw, catAt, xinfo) {
  const cats = []; for (let i = 0; i < N; i++) cats.push(catAt(i));
  const time = !!xinfo?.time && typeof cats[0]?.k === 'number';
  if (time && (xinfo.part === 'week' || xinfo.part === 'day')) { const r = calendarTicks(cats, bw); if (r) return r; }
  if (time && (xinfo.part === 'month' || xinfo.part === 'quarter')) return periodTicks(cats, bw, xinfo.part);
  const texts = cats.map((c) => String(c.short ?? c.label ?? ''));
  const maxW = Math.max(0, ...texts.map((t) => textWidth(t, 11)));
  if (maxW <= bw - 6) return { h: 22, items: texts.map((t, i) => ({ i, lines: [t], row: 0 })) };
  const ordered = time || xinfo?.seasonal || xinfo?.bin || xinfo?.type === 'number' || xinfo?.type === 'date';
  if (!ordered && bw >= 16) {
    const wrapped = texts.map((t) => wrap2(t, bw - 6));
    if (wrapped.every(Boolean)) return { h: 35, items: wrapped.map((lines, i) => ({ i, lines, row: 0 })) };
    return { h: 35, items: texts.map((t, i) => ({ i, lines: [fit(t, bw * 2 - 8, 11)], row: i % 2 })) };
  }
  const step = Math.max(1, Math.ceil((maxW + 10) / bw));
  const items = []; for (let i = 0; i < N; i += step) items.push({ i, lines: [fit(texts[i], bw * step - 6, 11)], row: 0 });
  return { h: 22, items };
}
function wrap2(text, maxW) {
  const words = text.split(/\s+/).filter(Boolean); if (words.length < 2 || textWidth(words[0], 11) > maxW) return null;
  let l1 = words[0], i = 1; while (i < words.length && textWidth(`${l1} ${words[i]}`, 11) <= maxW) l1 += ` ${words[i++]}`;
  return [l1, fit(words.slice(i).join(' '), maxW, 11)];
}
const labelsFit = (items, bw) => { for (let j = 1; j < items.length; j++) if ((items[j].i - items[j - 1].i) * bw < (textWidth(items[j].lines[0], 11) + textWidth(items[j - 1].lines[0], 11)) / 2 + 8) return false; return true; };
/** Month and quarter axes: labels every 1, 2, 3, 6… months on calendar boundaries, the year shown where it changes. */
function periodTicks(cats, bw, part) {
  const per = part === 'month' ? 1 : 3; const steps = part === 'month' ? [1, 2, 3, 6, 12, 24, 60, 120] : [1, 2, 4, 8, 20, 40];
  const mOf = (k) => { const d = new Date(k); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  let items = [];
  for (const s of steps) {
    const span = s * per; items = []; let prevY = null;
    cats.forEach((c, i) => {
      const mm = mOf(c.k); if (mm % span !== 0 && s > 1) return;
      const yr = Math.floor(mm / 12), mo = mm % 12; let text;
      if (span >= 12) text = String(yr);
      else if (part === 'month') text = MONTH_NAMES[mo] + (prevY !== yr ? ` ${yr}` : '');
      else text = `Q${Math.floor(mo / 3) + 1}` + (prevY !== yr ? ` ${yr}` : '');
      prevY = yr; items.push({ i, lines: [text], row: 0 });
    });
    if (items.length && labelsFit(items, bw)) break;
  }
  return { h: 22, items };
}
/** Week and day axes over months: a label at the start of every month (or every few months, or years). */
function calendarTicks(cats, bw) {
  const N = cats.length; const mOf = (k) => { const d = new Date(k); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
  const m0 = mOf(cats[0].k), m1 = mOf(cats[N - 1].k); if (m1 - m0 < 2) return null;
  const bandAt = (t) => { let lo = 0, hi = N; while (lo < hi) { const mid = (lo + hi) >> 1; if (cats[mid].k <= t) lo = mid + 1; else hi = mid; } return lo - 1; };
  for (const s of [1, 2, 3, 6, 12, 24, 60]) {
    const items = []; let prevY = null;
    for (let mm = Math.ceil(m0 / s) * s; mm <= m1; mm += s) {
      const i = bandAt(Date.UTC(Math.floor(mm / 12), mm % 12, 1)); if (i < 0 || (items.length && items.at(-1).i === i)) continue;
      const yr = Math.floor(mm / 12); items.push({ i, lines: [s >= 12 ? String(yr) : MONTH_NAMES[mm % 12] + (prevY !== yr ? ` ${yr}` : '')], row: 0 }); prevY = yr;
    }
    if (items.length >= 2 && labelsFit(items, bw)) return { h: 22, items };
  }
  return null;
}
function drawCatLabels(ctx, P, layout, xc) {
  const { svg, T } = ctx; const g = S('g'); svg.append(g);
  for (const it of layout.items) it.lines.forEach((line, k) => g.append(S('text', { x: r1(xc(it.i)), y: P.y1 + 16 + (it.row + k) * 13, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, line)));
}
/** A vertical reference line, named with its value in a strip above the plot. */
function drawRefV(ctx, g, P, xx, label) {
  const { T } = ctx; const x0 = Math.round(xx) + 0.5;
  g.append(S('line', { x1: x0, x2: x0, y1: P.y0, y2: P.y1, stroke: T.text2, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
  const lw = textWidth(label, 11); const anchorEnd = x0 + lw / 2 > P.x1 + 6; const anchorStart = x0 - lw / 2 < P.x0 - 6;
  g.append(S('text', { x: anchorEnd ? Math.min(x0 + 4, P.x1 + 6) : anchorStart ? Math.max(x0 - 4, P.x0 - 6) : x0, y: P.y0 - 5, 'text-anchor': anchorEnd ? 'end' : anchorStart ? 'start' : 'middle', 'font-size': 11, fill: T.text2 }, label));
}

/** Hover and keyboard focus for one mark: the mark lifts and the tooltip shows. */
function hoverMark(ctx, hit, mark, content, onClick) {
  if (!ctx.interactive) return;
  const on = () => { mark.classList.add('dc-hot'); const mb = mark.getBBox(); ctx.showTip(mb.x + mb.width / 2, mb.y + Math.min(mb.height / 2, 20), content()); };
  const off = () => mark.classList.remove('dc-hot');
  hit.addEventListener('pointerenter', on); hit.addEventListener('pointerleave', () => { off(); ctx.hideTip(); });
  hit.addEventListener('dc-focus', () => { ctx.svg.querySelectorAll('.dc-hot').forEach((x) => x.classList.remove('dc-hot')); on(); });
  hit.addEventListener('dc-blur', off);
  if (onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', onClick); }
}
function select(ctx, i, series) {
  const { model: m, opts } = ctx; if (!opts.onSelect) return;
  const cat = m.cats[i] && m.cats[i].k !== OTHER && m.x.dim ? { dim: m.x.dim, key: m.cats[i].k, label: m.cats[i].label } : null;
  if (series && m.color && !series.other) opts.onSelect({ dim: m.color.dim, key: series.key, label: series.name, also: cat });
  else if (cat) opts.onSelect(cat);
}

/* --------------------------------------------------------- horizontal bars */
function drawHBars(ctx, vis, scale, stacked) {
  const { svg, T, box, model: m, opts } = ctx;
  const n = m.cats.length;
  const labelsMode = opts.labels ?? m.spec?.labels ?? 'auto';
  const single = vis.length === 1 && !stacked ? vis[0] : null;
  const catW = Math.min(box.w * 0.4, Math.max(...m.cats.map((c) => textWidth(c.label, 12))) + 12);
  // value labels at bar tips need room on the right (one number style for the whole set)
  const tipValues = single ? single.values : stacked ? m.cats.map((_, i) => vis.reduce((a, s) => a + (Number(s.values[i]) || 0), 0)) : [];
  const lab = labelFormatter(m.measure.fmtv, tipValues);
  const tipTexts = labelsMode !== 'none' ? tipValues.map((v) => (v == null ? '' : lab(v))) : [];
  const showTips = tipTexts.length && n <= 30 && m.stack !== 'percent';
  const right = showTips ? Math.max(...tipTexts.map((t) => textWidth(t, 11))) + 12 : 12;
  // reference lines are named in a strip above the plot, clear of the bars
  const refs = m.refs || []; const top = refs.length ? 18 : 2;
  const P = { x0: box.x + catW, x1: box.x + box.w - right, y0: box.y + top, y1: box.y + box.h - 20 };
  const pw = P.x1 - P.x0, ph = P.y1 - P.y0; if (pw < 30 || ph < 20) return drawEmpty(ctx, 'Make the chart bigger to see it.');
  const bh = ph / n; const yc = (i) => P.y0 + bh * (i + 0.5);
  const x = (v) => P.x0 + ((v - scale.lo) / (scale.hi - scale.lo)) * pw;
  // value axis along the bottom, every other label if they would touch
  const labs = scale.ticks.map(axisFormatter(scale, m.measure.fmtv));
  const every = Math.max(...labs.map((l) => textWidth(l, 11))) + 10 > pw / Math.max(1, scale.ticks.length - 1) ? 2 : 1;
  const grid = S('g'); svg.append(grid);
  scale.ticks.forEach((t, i) => { const xx = Math.round(x(t)) + 0.5; grid.append(S('line', { x1: xx, x2: xx, y1: P.y0, y2: P.y1, stroke: t === 0 ? T.axis : T.grid })); if (i % every === 0) grid.append(S('text', { x: xx, y: P.y1 + 15, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2, 'font-variant-numeric': 'tabular-nums' }, labs[i])); });
  const marks = S('g'), refsG = S('g'), hits = S('g', { fill: 'transparent' }); svg.append(marks, refsG, hits);
  const base = x(Math.max(scale.lo, Math.min(scale.hi, 0))); const gap = 2;
  const hl = opts.highlight; const dimCat = (i) => hl && hl.size && !hl.has(keyOf(m.cats[i].k));
  const fmtV = (v) => fv(m.measure.fmtv, v);
  for (let i = 0; i < n; i++) {
    grid.append(S('text', { x: P.x0 - 8, y: yc(i) + 4, 'text-anchor': 'end', 'font-size': 12, fill: T.text2 }, fit(m.cats[i].label, catW - 12, 12)));
    if (stacked) {
      const barH = Math.max(1, Math.min(24, bh * 0.72)); let up = 0, down = 0; const segs = [];
      for (const s of vis) { const v = Number(s.values[i]) || 0; if (!v) continue; if (v > 0) { segs.push({ s, a: up, b: up + v, dir: 1 }); up += v; } else { segs.push({ s, a: down, b: down + v, dir: -1 }); down += v; } }
      const lastUp = segs.filter((q) => q.dir > 0).at(-1), lastDown = segs.filter((q) => q.dir < 0).at(-1);
      const total = segs.reduce((a, q) => a + (q.b - q.a), 0);
      for (const q of segs) {
        const xa = x(q.a), xb = x(q.b); const outer = q === lastUp || q === lastDown; let x0 = Math.min(xa, xb), ww = Math.abs(xb - xa);
        if (!outer && ww > gap + 0.5) { if (q.dir > 0) ww -= gap; else { x0 += gap; ww -= gap; } }
        const d = outer ? barPath(x0, yc(i) - barH / 2, ww, barH, 4, q.dir > 0 ? 'right' : 'left') : `M${r1(x0)},${r1(yc(i) - barH / 2)}h${r1(ww)}v${r1(barH)}h${r1(-ww)}Z`;
        const p = S('path', { d, fill: colorOf(q.s.color, T), class: 'dc-mark', opacity: dimCat(i) ? 0.3 : null }); marks.append(p);
        const hit = S('rect', { x: r1(x0), y: r1(yc(i) - bh / 2), width: r1(Math.max(ww, 6)), height: r1(bh), class: 'dc-hit' }); hits.append(hit);
        hoverMark(ctx, hit, p, () => ({ head: m.cats[i].label, rows: [{ value: fmtV(q.b - q.a), name: q.s.name, color: colorOf(q.s.color, T) }, { value: fmtV(total), name: 'Total', muted: true }], foot: m.stack === 'percent' ? null : `${pctOf(q.b - q.a, total)} of the total` }), () => select(ctx, i, q.s));
      }
      if (showTips && up > 0) marks.append(S('text', { x: x(up) + 6, y: yc(i) + 4, 'font-size': 11, fill: T.text }, tipTexts[i]));
    } else {
      const k = vis.length; const barH = Math.max(1, Math.min(24, (bh * 0.72 - (k - 1) * gap) / k)); const groupH = k * barH + (k - 1) * gap;
      vis.forEach((s, j) => {
        const v = s.values[i]; if (v == null) return;
        const y0 = yc(i) - groupH / 2 + j * (barH + gap); const xv = x(v);
        const p = S('path', { d: barPath(Math.min(xv, base), y0, Math.max(Math.abs(xv - base), v ? 1 : 0), barH, 4, v >= 0 ? 'right' : 'left'), fill: colorOf(s.color, T), class: 'dc-mark', opacity: dimCat(i) ? 0.3 : null }); marks.append(p);
        const hit = S('rect', { x: P.x0, y: r1(k > 1 ? y0 - gap / 2 : yc(i) - bh / 2), width: r1(pw), height: r1(k > 1 ? barH + gap : bh), class: 'dc-hit' }); hits.append(hit);
        hoverMark(ctx, hit, p, () => ({ head: m.cats[i].label, rows: (k > 1 ? vis : [s]).map((z) => ({ value: fmtV(z.values[i]), name: z.name, color: colorOf(z.color, T), muted: z !== s })) }), () => select(ctx, i, k > 1 ? s : null));
        if (single && showTips) { const t = tipTexts[i]; marks.append(S('text', { x: v >= 0 ? xv + 6 : xv - 6, y: y0 + barH / 2 + 4, 'text-anchor': v >= 0 ? 'start' : 'end', 'font-size': 11, fill: T.text }, t)); }
      });
    }
  }
  refs.forEach((r) => drawRefV(ctx, refsG, P, x(r.value), `${r.name} ${fshort(m.measure.fmtv, r.value)}`));
  if (ctx.interactive) navFromHits(ctx, [...hits.children]);
}

/* ---------------------------------------------------------------- KPI */
function drawKPI(ctx) {
  const { svg, T, box, model: m, W, H } = ctx;
  const x = box.x + 8; let y = box.y + 14;
  const head = m.period ? `${m.title} · ${m.period}` : m.title;
  svg.append(S('text', { x, y, 'font-size': 13, fill: T.text2 }, fit(head, box.w - 16, 13)));
  const big = Math.max(20, Math.min(48, H * 0.3, W / 6.5));
  const value = m.value == null ? '–' : fshort(m.fmtv, m.value);
  y += big + 8; svg.append(S('text', { x, y, 'font-size': fitSize(value, big, box.w - 16, 600), 'font-weight': 600, fill: T.text }, value));
  if (m.delta) {
    y += 22;
    const d = m.delta; const neutral = d.up == null; const good = neutral ? null : d.up === m.upIsGood;
    const color = neutral ? T.text2 : good ? T.good : T.bad;
    const arrow = neutral ? '■' : d.up ? '▲' : '▼';
    const pct = d.pct != null ? `${d.pct >= 0 ? '+' : '−'}${Math.abs(d.pct * 100).toFixed(1)}%` : `${d.abs >= 0 ? '+' : '−'}${fshort(m.fmtv, Math.abs(d.abs))}`;
    const g = S('g'); svg.append(g);
    g.append(S('text', { x, y, 'font-size': 12, fill: color, 'font-weight': 600 }, `${arrow} ${neutral ? 'No change' : pct}`));
    const w1 = textWidth(`${arrow} ${neutral ? 'No change' : pct}`, 12, 600);
    g.append(S('text', { x: x + w1 + 6, y, 'font-size': 12, fill: T.text2 }, fit(`vs ${d.prevLabel}`, box.w - w1 - 24, 12)));
  }
  // sparkline in the quiet color, with the current period in the accent
  if (m.spark && m.spark.values.length >= 2 && box.y + box.h - (y + 10) >= 26) {
    const sy0 = y + 14, sy1 = box.y + box.h - 6; const sx0 = x, sx1 = box.x + box.w - 10;
    const vals = m.spark.values; let lo = Math.min(...vals.filter((v) => v != null)), hi = Math.max(...vals.filter((v) => v != null)); if (lo === hi) { lo -= 1; hi += 1; }
    const px = (i) => sx0 + (i / (vals.length - 1)) * (sx1 - sx0), py = (v) => sy1 - ((v - lo) / (hi - lo)) * (sy1 - sy0);
    const pts = vals.map((v, i) => (v == null ? null : [px(i), py(v)]));
    svg.append(S('path', { d: linePath(pts), fill: 'none', stroke: T.other, 'stroke-width': 1.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const li = vals.length - 1; if (pts[li]) svg.append(S('circle', { cx: pts[li][0], cy: pts[li][1], r: 4.5, fill: T.series[0], stroke: T.surface, 'stroke-width': 2 }));
    if (ctx.interactive) {
      const dot = S('circle', { r: 4.5, fill: T.series[0], stroke: T.surface, 'stroke-width': 2, visibility: 'hidden' }); svg.append(dot);
      const area = S('rect', { x: sx0 - 6, y: sy0 - 6, width: sx1 - sx0 + 12, height: sy1 - sy0 + 12, fill: 'transparent' }); svg.append(area);
      const show = (i) => { if (!pts[i]) return; dot.setAttribute('cx', pts[i][0]); dot.setAttribute('cy', pts[i][1]); dot.setAttribute('visibility', 'visible'); ctx.showTip(pts[i][0], pts[i][1], { head: m.spark.labels[i], rows: [{ value: fv(m.fmtv, vals[i]), name: m.title }] }); ctx.state.active = i; };
      area.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - sx0) / (sx1 - sx0)) * (vals.length - 1)); show(Math.max(0, Math.min(vals.length - 1, i))); });
      ctx.state.nav = { count: () => vals.length, show, clear: () => dot.setAttribute('visibility', 'hidden') };
    }
  }
  if (m.partial && H > 150) svg.append(S('text', { x, y: box.y + box.h - 2, 'font-size': 10, fill: T.text3 }, fit(m.partial, box.w - 16, 10)));
}
function fitSize(text, size, maxW, weight) { let s = size; while (s > 12 && textWidth(text, s, weight) > maxW) s -= 2; return s; }

/* ------------------------------------------------------ parts of a whole */
function drawDonut(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  const parts = m.parts;
  drawLegend(ctx, parts.map((p) => ({ key: keyOf(p.k), name: p.label, color: colorOf(p.color, T), shape: 'rect' })));
  const R = Math.max(10, Math.min(box.w, box.h) / 2 - 4); const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  const donut = m.type !== 'pie'; const r0 = donut ? R * 0.62 : 0;
  const g = S('g'); svg.append(g); const hits = [];
  let a = -Math.PI / 2;
  const hl = opts.highlight;
  parts.forEach((p, i) => {
    const sweep = p.share * Math.PI * 2; const a0 = a, a1 = a + sweep; a = a1;
    const color = colorOf(p.color, T);
    const d = arcPath(cx, cy, R, r0, a0, a1);
    const path = S('path', { d, fill: color, stroke: T.surface, 'stroke-width': 2, 'stroke-linejoin': 'round', class: 'dc-mark', opacity: hl && hl.size && !hl.has(keyOf(p.k)) ? 0.3 : null }); g.append(path);
    // share inside the ring when it fits
    const mid = (a0 + a1) / 2; const rm = donut ? (R + r0) / 2 : R * 0.62; const label = `${Math.round(p.share * 100)}%`;
    const arcLen = sweep * rm; const thick = donut ? R - r0 : R;
    if (arcLen > textWidth(label, 11, 600) + 10 && thick > 18 && p.share >= 0.04) g.append(S('text', { x: cx + Math.cos(mid) * rm, y: cy + Math.sin(mid) * rm + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600, fill: inkOn(color), 'pointer-events': 'none' }, label));
    if (ctx.interactive) {
      hoverMark(ctx, path, path, () => ({ head: p.label, rows: [{ value: fv(m.measure.fmtv, p.value), name: m.measure.title }, { value: `${(p.share * 100).toFixed(1)}%`, name: 'of the total', muted: true }] }), opts.onSelect && !p.other ? () => opts.onSelect({ dim: m.dim, key: p.k, label: p.label }) : null);
      hits.push(path);
    }
  });
  if (donut && r0 > 26) {
    const tv = fshort(m.measure.fmtv, m.total); const size = fitSize(tv, Math.min(26, r0 * 0.42), r0 * 1.6, 600);
    svg.append(S('text', { x: cx, y: cy + size * 0.3, 'text-anchor': 'middle', 'font-size': size, 'font-weight': 600, fill: T.text }, tv));
    if (r0 > 40) svg.append(S('text', { x: cx, y: cy + size * 0.3 + 16, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, fit(m.measure.title, r0 * 1.5, 11)));
  }
  if (ctx.interactive) navFromHits(ctx, hits);
}
function arcPath(cx, cy, R, r0, a0, a1) {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const p = (r, a) => `${r1(cx + Math.cos(a) * r)},${r1(cy + Math.sin(a) * r)}`;
  if (r0 <= 0) return `M${cx},${cy}L${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}Z`;
  return `M${p(R, a0)}A${R},${R} 0 ${large} 1 ${p(R, a1)}L${p(r0, a1)}A${r0},${r0} 0 ${large} 0 ${p(r0, a0)}Z`;
}
/** The tall segmented bar: one whole split into blocks, each share printed where it fits, a legend of names. */
function drawSegmented(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  const x0 = box.x + 4, w = box.w - 8; let y = box.y + 6;
  const tv = fshort(m.measure.fmtv, m.total);
  svg.append(S('text', { x: x0, y: y + 22, 'font-size': 24, 'font-weight': 600, fill: T.text }, tv));
  svg.append(S('text', { x: x0 + textWidth(tv, 24, 600) + 8, y: y + 22, 'font-size': 12, fill: T.text2 }, fit(m.measure.title, w - textWidth(tv, 24, 600) - 12, 12)));
  y += 38;
  const barH = 28; const gap = 2; const avail = w - gap * (m.parts.length - 1); let x = x0; const hits = [];
  m.parts.forEach((p) => {
    const bw = Math.max(0, avail * p.share); if (bw <= 0) return;
    const color = colorOf(p.color, T);
    const rect = S('path', { d: roundRect(x, y, bw, barH, Math.min(4, bw / 2)), fill: color, class: 'dc-mark', opacity: opts.highlight && opts.highlight.size && !opts.highlight.has(keyOf(p.k)) ? 0.3 : null }); svg.append(rect);
    const label = `${Math.round(p.share * 100)}%`;
    if (bw >= textWidth(label, 12, 600) + 16) svg.append(S('text', { x: x + 8, y: y + barH / 2 + 4, 'font-size': 12, 'font-weight': 600, fill: inkOn(color), 'pointer-events': 'none' }, label));
    if (ctx.interactive) { hoverMark(ctx, rect, rect, () => ({ head: p.label, rows: [{ value: fv(m.measure.fmtv, p.value), name: m.measure.title }, { value: `${(p.share * 100).toFixed(1)}%`, name: 'of the total', muted: true }] }), opts.onSelect && !p.other ? () => opts.onSelect({ dim: m.dim, key: p.k, label: p.label }) : null); hits.push(rect); }
    x += bw + gap;
  });
  y += barH + 14;
  // legend below, in block order
  let lx = x0, ly = y + 6;
  for (const p of m.parts) { const label = fit(p.label, 180, 12); const iw = 16 + textWidth(label, 12) + 14; if (lx > x0 && lx + iw > x0 + w) { lx = x0; ly += 18; } svg.append(S('rect', { x: lx, y: ly - 5, width: 10, height: 10, rx: 2, fill: colorOf(p.color, T) })); svg.append(S('text', { x: lx + 16, y: ly + 4, 'font-size': 12, fill: T.text2 }, label)); lx += iw; }
  if (ctx.interactive) navFromHits(ctx, hits);
}

/* -------------------------------------------------------------- treemap */
function squarify(items, x, y, w, h) {
  const out = []; const total = items.reduce((a, it) => a + it.value, 0); if (!(total > 0) || w <= 0 || h <= 0) return out;
  const scaleA = (w * h) / total; let rest = items.map((it) => ({ it, a: it.value * scaleA }));
  let rx = x, ry = y, rw = w, rh = h;
  const worst = (row, side) => { const s = row.reduce((a, r) => a + r.a, 0); let mx = -Infinity, mn = Infinity; for (const r of row) { if (r.a > mx) mx = r.a; if (r.a < mn) mn = r.a; } return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn)); };
  while (rest.length) {
    const side = Math.min(rw, rh); const row = [rest[0]]; let i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) { row.push(rest[i]); i++; }
    const s = row.reduce((a, r) => a + r.a, 0);
    if (rw >= rh) { const cw = s / rh; let cy = ry; for (const r of row) { const ch = r.a / cw; out.push({ ...r.it, x: rx, y: cy, w: cw, h: ch }); cy += ch; } rx += cw; rw -= cw; }
    else { const ch = s / rw; let cx = rx; for (const r of row) { const cw = r.a / ch; out.push({ ...r.it, x: cx, y: ry, w: cw, h: ch }); cx += cw; } ry += ch; rh -= ch; }
    rest = rest.slice(i);
  }
  return out;
}
function drawTreemap(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  if (m.parentDim) {
    const parents = []; const map = new Map(); for (const it of m.items) { const k = keyOf(it.parent); let p = map.get(k); if (!p) { p = { key: it.parent, label: it.parentLabel, color: it.color, value: 0, kids: [] }; map.set(k, p); parents.push(p); } p.value += it.value; p.kids.push(it); }
    drawLegend(ctx, parents.map((p) => ({ key: keyOf(p.key), name: p.label, color: colorOf(p.color, T), shape: 'rect' })));
  }
  const g = S('g'); svg.append(g); const hits = [];
  const lab = labelFormatter(m.measure.fmtv, m.items.map((it) => it.value));
  const drawCell = (it, r) => {
    const x = r.x + 1, y = r.y + 1, w = r.w - 2, h = r.h - 2; if (w < 1 || h < 1) return;
    const color = colorOf(it.color, T);
    const path = S('path', { d: roundRect(x, y, w, h, w > 10 && h > 10 ? 4 : 1), fill: color, class: 'dc-mark', opacity: opts.highlight && opts.highlight.size && !opts.highlight.has(keyOf(it.k)) ? 0.3 : null }); g.append(path);
    const ink = inkOn(color);
    if (w > 36 && h > 20) { const name = fit(it.label, w - 12, 12, 600); if (name) { g.append(S('text', { x: x + 6, y: y + 16, 'font-size': 12, 'font-weight': 600, fill: ink, 'pointer-events': 'none' }, name)); if (h > 36) g.append(S('text', { x: x + 6, y: y + 31, 'font-size': 11, fill: ink, opacity: 0.85, 'pointer-events': 'none' }, fit(lab(it.value), w - 12, 11))); } }
    if (ctx.interactive) { hoverMark(ctx, path, path, () => ({ head: it.parentLabel ? `${it.parentLabel} › ${it.label}` : it.label, rows: [{ value: fv(m.measure.fmtv, it.value), name: m.measure.title }, { value: `${((it.value / (m.total || 1)) * 100).toFixed(1)}%`, name: 'of the total', muted: true }] }), opts.onSelect && !it.other ? () => opts.onSelect({ dim: m.dim, key: it.k, label: it.label }) : null); hits.push(path); }
  };
  if (m.parentDim) {
    const parents = []; const map = new Map(); for (const it of m.items) { const k = keyOf(it.parent); let p = map.get(k); if (!p) { p = { value: 0, kids: [] }; map.set(k, p); parents.push(p); } p.value += it.value; p.kids.push(it); }
    for (const pr of squarify(parents, box.x, box.y, box.w, box.h)) for (const r of squarify(pr.kids.sort((a, b) => b.value - a.value), pr.x + 1, pr.y + 1, pr.w - 2, pr.h - 2)) drawCell(r, r);
  } else for (const r of squarify(m.items.slice().sort((a, b) => b.value - a.value), box.x, box.y, box.w, box.h)) drawCell(r, r);
  if (ctx.interactive) navFromHits(ctx, hits);
}

/* ------------------------------------------------------------ histogram */
function drawHist(ctx) {
  const { svg, T, box, model: m, state } = ctx;
  const n = m.counts.length; const maxC = Math.max(...m.counts, 1);
  const ys = niceScale(0, maxC, Math.max(2, Math.min(6, Math.round(box.h / 50))));
  const ylabels = ys.ticks.map(axisFormatter(ys, { fmt: { kind: 'number' } }));
  const tickW = Math.max(...ylabels.map((l) => textWidth(l, 11))) + 10;
  svg.append(S('text', { x: box.x, y: box.y + 9, 'font-size': 11, fill: T.text2 }, 'Rows')); box.y += 16; box.h -= 16;
  const P = { x0: box.x + tickW, x1: box.x + box.w - 12, y0: box.y + 4, y1: box.y + box.h - 22 }; const pw = P.x1 - P.x0, ph = P.y1 - P.y0;
  if (pw < 30 || ph < 30) return drawEmpty(ctx, 'Make the chart bigger to see it.');
  const lo = m.edges[0], hi = m.edges[n];
  const x = (v) => P.x0 + ((v - lo) / (hi - lo || 1)) * pw, y = (v) => P.y1 - (v / ys.hi) * ph;
  const grid = S('g'); svg.append(grid);
  ys.ticks.forEach((t, i) => { const yy = Math.round(y(t)) + 0.5; grid.append(S('line', { x1: P.x0, x2: P.x1, y1: yy, y2: yy, stroke: t === 0 ? T.axis : T.grid })); grid.append(S('text', { x: P.x0 - 8, y: yy + 4, 'text-anchor': 'end', 'font-size': 11, fill: T.text2 }, ylabels[i])); });
  // x ticks
  if (m.colType === 'date') { const tt = timeTicks(lo, hi, Math.max(2, Math.floor(pw / 80))); tt.ticks.forEach((t) => grid.append(S('text', { x: x(t), y: P.y1 + 16, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, tt.unit === 'year' ? String(new Date(t).getUTCFullYear()) : tt.unit === 'month' ? `${MONTH_NAMES[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}` : fv(m.fmtv, t, true)))); }
  else { const xs = niceScale(lo, hi, Math.max(2, Math.floor(pw / 70)), { zero: false }); const f = axisFormatter(xs, m.fmtv); xs.ticks.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9).forEach((t) => grid.append(S('text', { x: x(t), y: P.y1 + 16, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, f(t)))); }
  const marks = S('g'), refsG = S('g'), hits = S('g', { fill: 'transparent' }); svg.append(marks, refsG, hits);
  const total = m.counts.reduce((a, c) => a + c, 0);
  m.counts.forEach((c, i) => {
    const xa = x(m.edges[i]) + 1, xb = x(m.edges[i + 1]) - 1; const w = Math.max(1, xb - xa); const yy = y(c);
    const p = S('path', { d: c ? barPath(xa, yy, w, P.y1 - yy, 4, 'top') : '', fill: T.series[0], class: 'dc-mark' }); marks.append(p);
    const hit = S('rect', { x: r1(xa - 1), y: P.y0, width: r1(w + 2), height: r1(ph), class: 'dc-hit' }); hits.append(hit);
    hoverMark(ctx, hit, p, () => ({ head: `${fv(m.fmtv, m.edges[i])} to ${fv(m.fmtv, m.edges[i + 1])}`, rows: [{ value: c.toLocaleString(), name: c === 1 ? 'row' : 'rows' }, { value: pctOf(c, total), name: 'of all rows', muted: true }] }));
  });
  (m.refs || []).forEach((r) => drawRefV(ctx, refsG, P, x(r.value), `${r.name} ${fshort(m.fmtv, r.value)}`));
  if (ctx.interactive) navFromHits(ctx, [...hits.children]);
}

/* ------------------------------------------------------------- box plot */
function drawBox(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  let lo = Infinity, hi = -Infinity; for (const g of m.groups) { lo = Math.min(lo, g.min); hi = Math.max(hi, g.max); }
  const scale = niceScale(lo, hi, Math.max(2, Math.min(8, Math.round(box.h / 46))), { zero: lo >= 0 && lo < hi * 0.3 });
  const f = axisFormatter(scale, { fmt: m.fmtv?.fmt }); const labels = scale.ticks.map(f);
  const tickW = Math.max(...labels.map((l) => textWidth(l, 11))) + 10;
  svg.append(S('text', { x: box.x, y: box.y + 9, 'font-size': 11, fill: T.text2 }, fit(m.col, box.w, 11))); box.y += 16; box.h -= 16;
  const n = m.groups.length; const x0 = box.x + tickW, x1 = box.x + box.w - 12; const bw = (x1 - x0) / n;
  const axis = m.dim ? catAxisLayout(n, bw, (i) => ({ label: m.groups[i].label }), null) : { h: 8, items: [] };
  const P = { x0, x1, y0: box.y + 4, y1: box.y + box.h - axis.h }; const pw = P.x1 - P.x0, ph = P.y1 - P.y0;
  if (pw < 30 || ph < 30) return drawEmpty(ctx, 'Make the chart bigger to see it.');
  const y = (v) => P.y1 - ((v - scale.lo) / (scale.hi - scale.lo)) * ph;
  const grid = S('g'); svg.append(grid);
  scale.ticks.forEach((t, i) => { const yy = Math.round(y(t)) + 0.5; grid.append(S('line', { x1: P.x0, x2: P.x1, y1: yy, y2: yy, stroke: T.grid })); grid.append(S('text', { x: P.x0 - 8, y: yy + 4, 'text-anchor': 'end', 'font-size': 11, fill: T.text2 }, labels[i])); });
  const xc = (i) => P.x0 + bw * (i + 0.5);
  drawCatLabels(ctx, P, axis, xc);
  const marks = S('g'), hits = S('g', { fill: 'transparent' }); svg.append(marks, hits);
  const color = T.series[0];
  m.groups.forEach((g, i) => {
    const w = Math.max(6, Math.min(28, bw * 0.5)); const x = xc(i) - w / 2;
    const grp = S('g', { class: 'dc-mark', opacity: opts.highlight && opts.highlight.size && !opts.highlight.has(keyOf(g.k)) ? 0.3 : null }); marks.append(grp);
    grp.append(S('line', { x1: xc(i), x2: xc(i), y1: y(g.hi), y2: y(g.q3), stroke: color, 'stroke-width': 1.5 }));
    grp.append(S('line', { x1: xc(i), x2: xc(i), y1: y(g.q1), y2: y(g.lo), stroke: color, 'stroke-width': 1.5 }));
    grp.append(S('line', { x1: xc(i) - w / 4, x2: xc(i) + w / 4, y1: y(g.hi), y2: y(g.hi), stroke: color, 'stroke-width': 1.5 }));
    grp.append(S('line', { x1: xc(i) - w / 4, x2: xc(i) + w / 4, y1: y(g.lo), y2: y(g.lo), stroke: color, 'stroke-width': 1.5 }));
    grp.append(S('path', { d: roundRect(x, y(g.q3), w, Math.max(1, y(g.q1) - y(g.q3)), 3), fill: color }));
    grp.append(S('line', { x1: x + 1, x2: x + w - 1, y1: y(g.med), y2: y(g.med), stroke: T.surface, 'stroke-width': 2 }));
    const outs = g.outliers.length > 300 ? g.outliers.filter((_, j) => j % Math.ceil(g.outliers.length / 300) === 0) : g.outliers;
    for (const o of outs) grp.append(S('circle', { cx: xc(i), cy: y(o), r: 4, fill: color, 'fill-opacity': 0.75, stroke: T.surface, 'stroke-width': 1.5 }));
    const hit = S('rect', { x: r1(xc(i) - bw / 2), y: P.y0, width: r1(bw), height: r1(ph), class: 'dc-hit' }); hits.append(hit);
    hoverMark(ctx, hit, grp, () => ({ head: g.label, rows: [['Largest', g.max], ['Upper quarter', g.q3], ['Median', g.med], ['Lower quarter', g.q1], ['Smallest', g.min], ['Average', g.mean]].map(([name, v]) => ({ value: fv(m.fmtv, v), name, muted: name !== 'Median' })), foot: `${g.n.toLocaleString()} rows${g.outliers.length ? `, ${g.outliers.length.toLocaleString()} unusual` : ''}` }), opts.onSelect && m.dim ? () => opts.onSelect({ dim: m.dim, key: g.k, label: g.label }) : null);
  });
  if (ctx.interactive) navFromHits(ctx, [...hits.children]);
}

/* -------------------------------------------------------------- heatmap */
function drawHeat(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  const nx = m.xs.length, ny = m.ys.length;
  // color scale legend (top right)
  const lgW = Math.min(140, box.w * 0.4);
  const gid = 'dcg' + Math.random().toString(36).slice(2, 8);
  const defs = S('defs'); const grad = S('linearGradient', { id: gid, x1: 0, x2: 1, y1: 0, y2: 0 });
  for (let i = 0; i <= 8; i++) { const t = i / 8; grad.append(S('stop', { offset: `${t * 100}%`, 'stop-color': m.diverging ? divColor(T, (t * 2 - 1)) : seqColor(T, t) })); }
  defs.append(grad); svg.append(defs);
  const lx = box.x + box.w - lgW; svg.append(S('rect', { x: lx, y: box.y + 2, width: lgW, height: 8, rx: 2, fill: `url(#${gid})` }));
  const lmin = m.diverging ? -Math.max(Math.abs(m.min), Math.abs(m.max)) : m.min, lmax = m.diverging ? Math.max(Math.abs(m.min), Math.abs(m.max)) : m.max;
  svg.append(S('text', { x: lx, y: box.y + 22, 'font-size': 10, fill: T.text2 }, fshort(m.measure.fmtv, lmin)));
  svg.append(S('text', { x: lx + lgW, y: box.y + 22, 'text-anchor': 'end', 'font-size': 10, fill: T.text2 }, fshort(m.measure.fmtv, lmax)));
  if (m.measure.title && box.w - lgW > 80) svg.append(S('text', { x: box.x, y: box.y + 10, 'font-size': 11, fill: T.text2 }, fit(m.measure.title, box.w - lgW - 16, 11)));
  box.y += 28; box.h -= 28;
  const rowW = Math.min(box.w * 0.32, Math.max(...m.ys.map((y) => textWidth(y.label, 11))) + 10);
  const P = { x0: box.x + rowW, x1: box.x + box.w, y0: box.y, y1: box.y + box.h - 20 };
  const cw = (P.x1 - P.x0) / nx, ch = (P.y1 - P.y0) / ny; if (cw < 3 || ch < 3) return drawEmpty(ctx, 'Make the chart bigger to see the grid.');
  const g = S('g'); svg.append(g); const hits = [];
  const span = m.diverging ? Math.max(Math.abs(m.min), Math.abs(m.max)) || 1 : (m.max - m.min) || 1;
  const lab = labelFormatter(m.measure.fmtv, m.cells.flat());
  m.ys.forEach((yy, j) => {
    g.append(S('text', { x: P.x0 - 6, y: P.y0 + ch * (j + 0.5) + 4, 'text-anchor': 'end', 'font-size': 11, fill: T.text2 }, fit(yy.label, rowW - 8, 11)));
    m.xs.forEach((xx, i) => {
      const v = m.cells[j][i]; const x0 = P.x0 + cw * i + 1, y0 = P.y0 + ch * j + 1, w = cw - 2, h = ch - 2;
      const fill = v == null ? T.grid : m.diverging ? divColor(T, v / span) : seqColor(T, (v - m.min) / span);
      const rect = S('path', { d: roundRect(x0, y0, w, h, Math.min(2, w / 3, h / 3)), fill, class: 'dc-mark', opacity: v == null ? 0.5 : null }); g.append(rect);
      const t = v == null ? '' : lab(v);
      if (t && w >= textWidth(t, 11) + 8 && h >= 16) g.append(S('text', { x: x0 + w / 2, y: y0 + h / 2 + 4, 'text-anchor': 'middle', 'font-size': 11, fill: inkOn(fill), 'pointer-events': 'none' }, t));
      if (ctx.interactive) { hoverMark(ctx, rect, rect, () => ({ head: m.correlation ? `${yy.label} and ${xx.label}` : `${yy.label} · ${xx.label}`, rows: [{ value: fv(m.measure.fmtv, v), name: m.measure.title }], foot: m.correlation && v != null ? corrWords(v) : null }), opts.onSelect && m.xDim && m.yDim ? () => opts.onSelect({ dim: m.yDim, key: yy.k, label: yy.label, also: { dim: m.xDim, key: xx.k, label: xx.label } }) : null); hits.push(rect); }
    });
  });
  // column labels, thinned out to fit
  const step = Math.max(1, Math.ceil((Math.max(...m.xs.map((x) => textWidth(x.short ?? x.label, 11))) + 8) / cw));
  for (let i = 0; i < nx; i += step) g.append(S('text', { x: P.x0 + cw * (i + 0.5), y: P.y1 + 15, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, fit(m.xs[i].short ?? m.xs[i].label, cw * step - 4, 11)));
  if (ctx.interactive) navFromHits(ctx, hits);
}
const corrWords = (r) => { const a = Math.abs(r); if (a >= 0.999) return 'The same column'; const s = a >= 0.7 ? 'Strong' : a >= 0.4 ? 'Moderate' : a >= 0.2 ? 'Weak' : 'Almost no'; return `${s} ${a < 0.2 ? 'relationship' : r > 0 ? 'link: they rise together' : 'link: one rises as the other falls'}`; };

/* -------------------------------------------------------------- scatter */
function drawScatter(ctx) {
  const { svg, T, box, model: m, state, opts } = ctx;
  const multi = m.series.length > 1;
  // a small preview keeps the names of both axes; the dashed trend line is then shown without its legend
  const small = box.h < 150;
  const legendItems = [...(multi ? m.series.map((s, i) => ({ key: String(i), name: s.name, color: colorOf(s.color, T), shape: 'dot', off: state.isolated != null && state.isolated !== String(i) })) : []), ...(m.trend && !small ? [{ key: null, name: m.trend.text, color: T.text2, shape: 'dash' }] : [])];
  if (legendItems.length) drawLegend(ctx, legendItems, { min: 1, onClick: multi ? (k) => { state.isolated = state.isolated === k ? null : k; ctx.hideTip(); redrawSame(ctx); } : null });
  const pts = state.isolated == null ? m.points : m.points.filter((p) => String(p.s) === state.isolated);
  let xlo = Infinity, xhi = -Infinity, ylo = Infinity, yhi = -Infinity; for (const p of m.points) { if (p.x < xlo) xlo = p.x; if (p.x > xhi) xhi = p.x; if (p.y < ylo) ylo = p.y; if (p.y > yhi) yhi = p.y; }
  const isDate = m.x.type === 'date';
  const ys = niceScale(ylo, yhi, Math.max(2, Math.min(8, Math.round(box.h / 50))), { zero: ylo >= 0 && ylo < yhi * 0.25 });
  const yf = axisFormatter(ys, { fmt: m.y.fmtv?.fmt }); const ylabels = ys.ticks.map(yf);
  const tickW = Math.max(...ylabels.map((l) => textWidth(l, 11))) + 10;
  // the names of both axes, when there is room for them and a plot at least 36px high
  const named = box.h >= 16 + 36 + 4 + 36;
  if (named) { svg.append(S('text', { x: box.x, y: box.y + 9, 'font-size': 11, fill: T.text2 }, fit(m.y.name, box.w * 0.6, 11))); box.y += 16; box.h -= 16; }
  const P = { x0: box.x + tickW, x1: box.x + box.w - 12, y0: box.y + 4, y1: box.y + box.h - (named ? 36 : 20) }; const pw = P.x1 - P.x0, ph = P.y1 - P.y0;
  if (pw < 40 || ph < 30) return drawEmpty(ctx, 'Make the chart bigger to see it.');
  const xs = isDate ? null : niceScale(xlo, xhi, Math.max(2, Math.min(10, Math.round(pw / 80))), { zero: xlo >= 0 && xlo < xhi * 0.25 });
  const XL = isDate ? xlo : xs.lo, XH = isDate ? (xhi > xlo ? xhi : xlo + 1) : xs.hi;
  const x = (v) => P.x0 + ((v - XL) / (XH - XL || 1)) * pw, y = (v) => P.y1 - ((v - ys.lo) / (ys.hi - ys.lo || 1)) * ph;
  const grid = S('g'); svg.append(grid);
  ys.ticks.forEach((t, i) => { const yy = Math.round(y(t)) + 0.5; grid.append(S('line', { x1: P.x0, x2: P.x1, y1: yy, y2: yy, stroke: T.grid })); grid.append(S('text', { x: P.x0 - 8, y: yy + 4, 'text-anchor': 'end', 'font-size': 11, fill: T.text2 }, ylabels[i])); });
  if (isDate) { const tt = timeTicks(XL, XH, Math.max(2, Math.floor(pw / 90))); tt.ticks.forEach((t) => { const xx = Math.round(x(t)) + 0.5; grid.append(S('line', { x1: xx, x2: xx, y1: P.y0, y2: P.y1, stroke: T.grid })); grid.append(S('text', { x: xx, y: P.y1 + 16, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, tt.unit === 'year' ? String(new Date(t).getUTCFullYear()) : `${MONTH_NAMES[new Date(t).getUTCMonth()]} ${new Date(t).getUTCFullYear()}`)); }); }
  else { const xf = axisFormatter(xs, { fmt: m.x.fmtv?.fmt }); xs.ticks.forEach((t) => { const xx = Math.round(x(t)) + 0.5; grid.append(S('line', { x1: xx, x2: xx, y1: P.y0, y2: P.y1, stroke: T.grid })); grid.append(S('text', { x: xx, y: P.y1 + 16, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, xf(t))); }); }
  if (named) grid.append(S('text', { x: (P.x0 + P.x1) / 2, y: P.y1 + 32, 'text-anchor': 'middle', 'font-size': 11, fill: T.text2 }, fit(m.x.name, pw, 11)));
  // dots: size for bubbles, a ring in the background color so overlapping dots stay readable
  let zlo = Infinity, zhi = -Infinity; if (m.size) for (const p of m.points) if (Number.isFinite(p.z)) { if (p.z < zlo) zlo = p.z; if (p.z > zhi) zhi = p.z; }
  const rOf = (p) => (m.size && Number.isFinite(p.z) ? 4 + Math.sqrt(Math.max(0, (p.z - Math.min(0, zlo)) / ((zhi - Math.min(0, zlo)) || 1))) * 18 : 4);
  const dense = pts.length > 1500; const g = S('g'); svg.append(g);
  const order = m.size ? pts.slice().sort((a, b) => (b.z ?? 0) - (a.z ?? 0)) : pts;
  const hl = opts.highlight;
  for (const p of order) g.append(S('circle', { cx: r1(x(p.x)), cy: r1(y(p.y)), r: rOf(p), fill: colorOf(m.series[p.s]?.color, T), 'fill-opacity': m.size ? 0.8 : dense ? 0.7 : 0.9, stroke: T.surface, 'stroke-width': dense ? 1 : 2, opacity: hl && hl.size && p.k != null && !hl.has(keyOf(p.k)) ? 0.25 : null }));
  if (m.trend) {
    const N = 60; const tp = []; for (let i = 0; i <= N; i++) { const xv = XL + ((XH - XL) * i) / N; const yv = m.trend.predict(xv); tp.push(Number.isFinite(yv) && yv >= ys.lo && yv <= ys.hi ? [x(xv), y(yv)] : null); }
    g.append(S('path', { d: linePath(tp), fill: 'none', stroke: T.text2, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
  }
  // names next to dots when there are only a few: right, left, above or below, never over another dot or name
  if (m.agg && pts.length <= 16) {
    const dotBox = (p) => { const r = rOf(p) + 1; return { x: x(p.x) - r, y: y(p.y) - r, w: r * 2, h: r * 2 }; };
    const taken = pts.map(dotBox);
    for (const p of pts.slice().sort((a, b) => b.y - a.y)) {
      const t = fit(p.label, 120, 11); const tw = textWidth(t, 11); const cx = x(p.x), cy = y(p.y), r = rOf(p);
      const own = dotBox(p);
      const spots = [[cx + r + 4, cy - 7], [cx - r - 4 - tw, cy - 7], [cx - tw / 2, cy - r - 16], [cx - tw / 2, cy + r + 3]];
      for (const [bx, by] of spots) {
        const bb = { x: bx, y: by, w: tw, h: 13 };
        if (bx < P.x0 - 4 || bx + tw > P.x1 + 10 || by < P.y0 - 10 || by + 13 > P.y1 + 2) continue;
        if (taken.some((q) => q !== own && overlaps(bb, q))) continue;
        taken.push(bb);
        g.append(S('text', { x: bx, y: by + 10, 'font-size': 11, fill: T.text2, stroke: T.surface, 'stroke-width': 3, 'stroke-linejoin': 'round', 'paint-order': 'stroke', 'pointer-events': 'none' }, t));
        break;
      }
    }
  }
  if (!ctx.interactive) return;
  // nearest dot within 24px, found through a grid of buckets
  const cell = 24; const buckets = new Map();
  pts.forEach((p, i) => { const bx = Math.floor(x(p.x) / cell), by = Math.floor(y(p.y) / cell); const k = bx + ',' + by; let b = buckets.get(k); if (!b) buckets.set(k, (b = [])); b.push(i); });
  const ring = S('circle', { r: 7, fill: 'none', stroke: T.text, 'stroke-width': 2, visibility: 'hidden', 'pointer-events': 'none' }); svg.append(ring);
  const area = S('rect', { x: P.x0 - 12, y: P.y0 - 12, width: pw + 24, height: ph + 24, fill: 'transparent' }); svg.append(area);
  const showP = (p) => {
    ring.setAttribute('cx', x(p.x)); ring.setAttribute('cy', y(p.y)); ring.setAttribute('r', rOf(p) + 3); ring.setAttribute('visibility', 'visible');
    const rows = [{ value: fv(m.y.fmtv, p.y), name: m.y.name }, { value: fv(m.x.fmtv, p.x), name: m.x.name }];
    if (m.size) rows.push({ value: fv(m.size.fmtv, p.z), name: m.size.name });
    if (multi) rows.push({ value: m.series[p.s]?.name || '', name: m.color?.name || '', color: colorOf(m.series[p.s]?.color, T), muted: true });
    ctx.showTip(x(p.x), y(p.y), { head: m.agg ? p.label : `Row ${(p.r ?? 0) + 1}`, rows });
  };
  const nearest = (cx, cy) => { const bx = Math.floor(cx / cell), by = Math.floor(cy / cell); let best = -1, bd = 24 * 24; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const i of buckets.get(bx + dx + ',' + (by + dy)) || []) { const p = pts[i]; const d = (x(p.x) - cx) ** 2 + (y(p.y) - cy) ** 2; if (d < bd) { bd = d; best = i; } } return best; };
  area.addEventListener('pointermove', (e) => { const r = svg.getBoundingClientRect(); const i = nearest(e.clientX - r.left, e.clientY - r.top); if (i < 0) { ring.setAttribute('visibility', 'hidden'); ctx.hideTip(); return; } showP(pts[i]); });
  area.addEventListener('click', (e) => { if (!m.agg || !opts.onSelect) return; const r = svg.getBoundingClientRect(); const i = nearest(e.clientX - r.left, e.clientY - r.top); if (i >= 0) opts.onSelect({ dim: m.detail.dim, key: pts[i].k, label: pts[i].label }); });
  const byX = pts.map((_, i) => i).sort((a, b) => pts[a].x - pts[b].x);
  state.nav = { count: () => byX.length, show: (i) => showP(pts[byX[i]]), select: (i) => m.agg && opts.onSelect && opts.onSelect({ dim: m.detail.dim, key: pts[byX[i]].k, label: pts[byX[i]].label }), clear: () => ring.setAttribute('visibility', 'hidden') };
}

/* --------------------------------------------------------------- export */
/** The chart as an SVG file (light theme by default, title included). */
export function chartSVG(model, { width = 960, height = 560, theme = 'light', title, subtitle, labels } = {}) {
  const c = renderChart(model, { width, height, theme, interactive: false, title, subtitle, labels: labels || model.spec?.labels });
  const svg = c.svg; svg.setAttribute('xmlns', NS); svg.setAttribute('version', '1.1');
  const desc = S('desc', null, describeModel(model)); svg.insertBefore(desc, svg.firstChild);
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
}
/** Puts the chart font inside the file: an SVG shown as an image, or opened elsewhere, cannot load the app's fonts. */
async function withFont(text) {
  const css = await embeddedFontCSS(['Inter']).catch(() => '');
  return css ? text.replace(/(<svg\b[^>]*>)/, `$1<style>${css}</style>`) : text;
}
/** The chart as a standalone SVG file, its font included. */
export const chartSVGFile = async (model, opts) => withFont(chartSVG(model, opts));
/** The chart as a PNG image (twice the size, for sharp slides and documents). */
export async function chartPNG(model, opts = {}) {
  const width = opts.width || 960, height = opts.height || 560, scale = opts.scale || 2;
  const text = await withFont(chartSVG(model, { ...opts, width, height }));
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  await img.decode();
  const cv = document.createElement('canvas'); cv.width = width * scale; cv.height = height * scale;
  const g = cv.getContext('2d'); g.drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}
