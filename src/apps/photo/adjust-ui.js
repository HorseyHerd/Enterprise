// Editors for Enterprise Photo's adjustments: Light & color, Curves, Levels, Color mixer, Black & white,
// Gradient map, Posterize, Threshold, plus the histogram. Used for adjustment layers (live) and for the
// Adjust tab (preview, then apply or add as a layer).
// adjEditor(kind, params, { hist, onInput(params), onCommit(params, label), auto() }) -> element
import { h, clear, clamp, rafThrottle } from '../../core/dom.js';
import { slider, segmented, select, toggle, colorInput, button, section, dropdown, num } from '../../core/ui.js';
import { HSL_BANDS, BW_COLORS, BW_PRESETS, GRADIENT_MAPS, CURVE_PRESETS, curveLUT, levelsLUT, defaultParams, autoLevels, kindName } from '../../vision/colorops.js';
import { ADJ, defaultAdjust } from '../../vision/adjust.js';

const copy = (o) => JSON.parse(JSON.stringify(o));
const CH = [{ value: 'rgb', label: 'RGB' }, { value: 'r', label: 'Red' }, { value: 'g', label: 'Green' }, { value: 'b', label: 'Blue' }];
const CH_COLOR = { rgb: '#e8ecf3', r: '#ff5a5a', g: '#4ade80', b: '#5b9dff' };

/* ---------- Histogram ---------- */
export function histogramView(hist, { height = 86, channel = 'all', clipping = true } = {}) {
  const c = h('canvas.adj-hist', { width: 256, height });
  const info = h('div.adj-hist-info');
  const el = h('div.adj-hist-wrap', c, clipping ? info : null);
  const draw = (H) => {
    const x = c.getContext('2d'); x.clearRect(0, 0, 256, height);
    if (!H || !H.count) return;
    const chans = channel === 'all' ? ['r', 'g', 'b'] : [channel === 'rgb' ? 'l' : channel];
    // Scale to the tallest bar after ignoring the two ends (pure black/white spikes would flatten everything else).
    let mx = 1; for (const k of chans) for (let i = 1; i < 255; i++) mx = Math.max(mx, H[k][i]);
    x.globalCompositeOperation = 'lighter';
    for (const k of chans) {
      x.fillStyle = channel === 'all' ? { r: 'rgba(255,70,70,.62)', g: 'rgba(60,220,110,.58)', b: 'rgba(70,130,255,.66)' }[k] : 'rgba(200,210,225,.55)';
      x.beginPath(); x.moveTo(0, height);
      for (let i = 0; i < 256; i++) x.lineTo(i + 0.5, height - Math.min(1, H[k][i] / mx) * (height - 2));
      x.lineTo(256, height); x.closePath(); x.fill();
    }
    x.globalCompositeOperation = 'source-over';
    if (clipping) {
      const n = H.count; const lo = (H.l[0] / n) * 100, hi = (H.l[255] / n) * 100;
      info.textContent = lo >= 0.5 || hi >= 0.5 ? `Clipped: ${lo >= 0.5 ? lo.toFixed(1) + '% pure black' : ''}${lo >= 0.5 && hi >= 0.5 ? ', ' : ''}${hi >= 0.5 ? hi.toFixed(1) + '% pure white' : ''}` : '';
    }
  };
  draw(hist); el.update = draw; return el;
}

/* ---------- Curves ---------- */
function curvesEditor(params, o) {
  let p = copy(params); let ch = 'rgb';
  const S = 256; const c = h('canvas.adj-curve', { width: S * 2, height: S * 2 });
  const read = h('div.small.muted.adj-readout', 'Click the line to add a point, drag to shape it. Double-click a point to remove it.');
  const pts = () => p[ch];
  const toPx = (v) => (v / 255) * S * 2; const fromPx = (v) => clamp(Math.round((v / (S * 2)) * 255), 0, 255);
  const draw = () => {
    const x = c.getContext('2d'); const W = S * 2; x.clearRect(0, 0, W, W);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, W, W);
    const H = o.hist; if (H?.count) { const k = ch === 'rgb' ? 'l' : ch; let mx = 1; for (let i = 1; i < 255; i++) mx = Math.max(mx, H[k][i]); x.fillStyle = 'rgba(160,170,190,.22)'; x.beginPath(); x.moveTo(0, W); for (let i = 0; i < 256; i++) x.lineTo(toPx(i), W - Math.min(1, H[k][i] / mx) * W * 0.9); x.lineTo(W, W); x.fill(); }
    x.strokeStyle = 'rgba(255,255,255,.09)'; x.lineWidth = 1; for (let i = 1; i < 4; i++) { const v = (W * i) / 4; x.beginPath(); x.moveTo(v, 0); x.lineTo(v, W); x.moveTo(0, v); x.lineTo(W, v); x.stroke(); }
    x.strokeStyle = 'rgba(255,255,255,.18)'; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(0, W); x.lineTo(W, 0); x.stroke(); x.setLineDash([]);
    const line = (points, color, width) => { const lut = curveLUT(points); x.strokeStyle = color; x.lineWidth = width; x.beginPath(); for (let i = 0; i < 256; i++) { const X = toPx(i), Y = W - toPx(lut[i]); i ? x.lineTo(X, Y) : x.moveTo(X, Y); } x.stroke(); };
    for (const k of ['r', 'g', 'b', 'rgb']) if (k !== ch && JSON.stringify(p[k]) !== JSON.stringify([[0, 0], [255, 255]])) line(p[k], CH_COLOR[k] + '66', 2);
    line(pts(), CH_COLOR[ch], 3);
    for (const [px, py] of pts()) { x.fillStyle = '#10131a'; x.strokeStyle = CH_COLOR[ch]; x.lineWidth = 3; x.beginPath(); x.rect(toPx(px) - 7, W - toPx(py) - 7, 14, 14); x.fill(); x.stroke(); }
  };
  let drag = null;
  const pos = (e) => { const r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * S * 2, y: ((e.clientY - r.top) / r.height) * S * 2, out: e.clientX < r.left - 24 || e.clientX > r.right + 24 || e.clientY < r.top - 24 || e.clientY > r.bottom + 24 }; };
  const hit = (q) => pts().findIndex(([px, py]) => Math.hypot(toPx(px) - q.x, S * 2 - toPx(py) - q.y) < 22);
  c.addEventListener('pointerdown', (e) => {
    const q = pos(e); let i = hit(q);
    if (i < 0) { const X = fromPx(q.x); const lut = curveLUT(pts()); pts().push([X, lut[X]]); pts().sort((a, b) => a[0] - b[0]); i = pts().findIndex((pp) => pp[0] === X); }
    drag = { i, removed: false }; c.setPointerCapture(e.pointerId); move(e);
  });
  const move = (e) => {
    if (!drag) { const q = pos(e); const X = fromPx(q.x); read.textContent = `Input ${X} → Output ${curveLUT(pts())[X]}`; return; }
    const q = pos(e); const P = pts(); const i = drag.i; const end = i === 0 || i === P.length - 1;
    if (q.out && !end && P.length > 2) { if (!drag.removed) { drag.removedPt = P.splice(i, 1)[0]; drag.removed = true; } }
    else {
      if (drag.removed) { P.splice(i, 0, drag.removedPt); drag.removed = false; }
      const lo = i > 0 ? P[i - 1][0] + 1 : 0, hi = i < P.length - 1 ? P[i + 1][0] - 1 : 255;
      P[i] = [clamp(fromPx(q.x), lo, hi), clamp(fromPx(S * 2 - q.y), 0, 255)];
      read.textContent = `Input ${P[i][0]} → Output ${P[i][1]}`;
    }
    draw(); o.onInput?.(copy(p));
  };
  c.addEventListener('pointermove', move);
  c.addEventListener('pointerup', () => { if (!drag) return; drag = null; draw(); o.onCommit?.(copy(p), 'Curves'); });
  c.addEventListener('dblclick', (e) => { const i = hit(pos(e)); const P = pts(); if (i > 0 && i < P.length - 1) { P.splice(i, 1); draw(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Curves'); } });
  const chSel = segmented({ options: CH, value: ch, onChange: (v) => { ch = v; draw(); } });
  const presets = button({ label: 'Presets', iconRight: 'chevron-down', size: 'sm', variant: 'ghost', onClick: (e) => dropdown(e.currentTarget, CURVE_PRESETS.map((pr) => ({ label: pr.name, onClick: () => { p[ch] = copy(pr.pts); draw(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Curves preset'); } }))) });
  const reset = button({ label: 'Reset channel', size: 'sm', variant: 'ghost', onClick: () => { p[ch] = [[0, 0], [255, 255]]; draw(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Reset curve'); } });
  draw();
  return h('div.stack.adj-curves', h('div.row', chSel, h('div.spacer'), presets), c, read, h('div.row', h('div.spacer'), reset));
}

/* ---------- A bar with draggable handles (Levels) ---------- */
function handleBar({ values, colors, gradient, onInput, onCommit }) {
  const bar = h('div.adj-hbar', { style: { background: gradient } });
  const hs = values.map((v, i) => h('div.adj-handle', { style: { '--c': colors[i] } }));
  bar.append(...hs);
  const place = () => hs.forEach((el, i) => (el.style.left = (values[i] / 255) * 100 + '%'));
  let drag = -1;
  const valAt = (e) => { const r = bar.getBoundingClientRect(); return clamp(Math.round(((e.clientX - r.left) / r.width) * 255), 0, 255); };
  bar.addEventListener('pointerdown', (e) => { const v = valAt(e); drag = values.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(values[best] - v) ? i : best), 0); bar.setPointerCapture(e.pointerId); mv(e); });
  const mv = (e) => { if (drag < 0) return; const v = valAt(e); const lo = drag > 0 ? values[drag - 1] + 1 : 0, hi = drag < values.length - 1 ? values[drag + 1] - 1 : 255; values[drag] = clamp(v, lo, hi); place(); onInput(values, drag); };
  bar.addEventListener('pointermove', mv);
  bar.addEventListener('pointerup', () => { if (drag < 0) return; drag = -1; onCommit(values); });
  place(); bar.set = (v) => { values = v; place(); }; return bar;
}

/* ---------- Levels ---------- */
function levelsEditor(params, o) {
  let p = copy(params); let ch = 'rgb';
  const body = h('div.stack');
  const gammaPos = (L) => L.inB + (L.inW - L.inB) * Math.pow(0.5, L.gamma || 1);
  const render = () => {
    const L = p[ch];
    const hist = histogramView(o.hist, { channel: ch, clipping: false, height: 70 });
    const inB = num({ value: L.inB, min: 0, max: 253, width: 54, onChange: (v) => { L.inB = clamp(v, 0, L.inW - 2); render(); emit(true); } });
    const gam = num({ value: +(L.gamma || 1).toFixed(2), min: 0.1, max: 9.99, step: 0.05, width: 60, onChange: (v) => { L.gamma = clamp(v, 0.1, 9.99); render(); emit(true); } });
    const inW = num({ value: L.inW, min: 2, max: 255, width: 54, onChange: (v) => { L.inW = clamp(v, L.inB + 2, 255); render(); emit(true); } });
    const inBar = handleBar({ values: [L.inB, Math.round(gammaPos(L)), L.inW], colors: ['#000', '#888', '#fff'], gradient: 'linear-gradient(90deg,#000,#fff)',
      onInput: (v, i) => { if (i === 1) { const t = clamp((v[1] - v[0]) / Math.max(1, v[2] - v[0]), 0.01, 0.99); L.gamma = +(Math.log(t) / Math.log(0.5)).toFixed(2); gam.value = L.gamma; } else { L.inB = v[0]; L.inW = v[2]; inB.value = L.inB; inW.value = L.inW; v[1] = Math.round(gammaPos(L)); inBar.set(v); } emit(); },
      onCommit: () => emit(true) });
    const outB = num({ value: L.outB, min: 0, max: 255, width: 54, onChange: (v) => { L.outB = v; render(); emit(true); } });
    const outW = num({ value: L.outW, min: 0, max: 255, width: 54, onChange: (v) => { L.outW = v; render(); emit(true); } });
    const outBar = handleBar({ values: [L.outB, L.outW], colors: ['#000', '#fff'], gradient: 'linear-gradient(90deg,#000,#fff)', onInput: (v) => { L.outB = v[0]; L.outW = v[1]; outB.value = v[0]; outW.value = v[1]; emit(); }, onCommit: () => emit(true) });
    clear(body).append(
      h('div.row', segmented({ options: CH, value: ch, onChange: (v) => { ch = v; render(); } }), h('div.spacer'),
        o.hist ? button({ label: 'Auto', icon: 'sparkles', size: 'sm', title: 'Stretch each color channel to the full range (also removes color casts)', onClick: () => { p = { ...autoLevels(o.hist) }; render(); emit(true, 'Auto levels'); } }) : null),
      hist, inBar, h('div.row.adj-nums', inB, h('div.spacer'), gam, h('div.spacer'), inW),
      h('div.small.muted', 'Output'), outBar, h('div.row.adj-nums', outB, h('div.spacer'), outW));
  };
  const emit = (commit = false, label = 'Levels') => { o.onInput?.(copy(p)); if (commit) o.onCommit?.(copy(p), label); };
  render(); return body;
}

/* ---------- Color mixer ---------- */
function hslEditor(params, o) {
  const p = copy(params); let mode = 'hue';
  const list = h('div.stack'); const help = h('div.small.muted');
  const HELP = { hue: 'Shift each color toward its neighbors (for example make greens more yellow).', sat: 'Make each color more or less colorful.', lum: 'Make each color lighter or darker (blue skies darker, skin brighter…).' };
  const render = () => {
    help.textContent = HELP[mode];
    clear(list).append(...HSL_BANDS.map((b, i) => {
      const s = slider({ label: '', min: -100, max: 100, value: p[mode][i], reset: 0, cls: 'adj-band', onInput: (v) => { p[mode][i] = v; o.onInput?.(copy(p)); }, onChange: () => o.onCommit?.(copy(p), 'Color mixer') });
      return h('div.adj-band-row', h('span.adj-dot', { style: { background: b.color } }), h('span.adj-band-name', b.name), s.el);
    }));
  };
  const modeSel = segmented({ options: [{ value: 'hue', label: 'Hue' }, { value: 'sat', label: 'Saturation' }, { value: 'lum', label: 'Lightness' }], value: mode, onChange: (v) => { mode = v; render(); } });
  render();
  return h('div.stack', modeSel, help, list);
}

/* ---------- Black & white ---------- */
function bwEditor(params, o) {
  const p = copy(params); const body = h('div.stack');
  const render = () => {
    const sl = BW_COLORS.map((name, i) => slider({ label: name, min: -200, max: 300, value: p.w[i], unit: '%', reset: BW_PRESETS[0].w[i], onInput: (v) => { p.w[i] = v; o.onInput?.(copy(p)); }, onChange: () => o.onCommit?.(copy(p), 'Black & white') }).el);
    clear(body).append(
      select({ options: [{ value: '', label: 'Presets…' }, ...BW_PRESETS.map((b) => ({ value: b.id, label: b.name }))], value: '', onChange: (v) => { const b = BW_PRESETS.find((x) => x.id === v); if (b) { p.w = [...b.w]; render(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Black & white preset'); } } }),
      h('div.small.muted', 'Each slider sets how bright that color becomes in black and white.'), ...sl,
      h('div.row', toggle({ label: 'Tint', value: !!p.tint, onChange: (v) => { p.tint = v; o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Tint'); } }), colorInput({ value: p.tintColor, onInput: (v) => { p.tintColor = v; o.onInput?.(copy(p)); }, onChange: () => o.onCommit?.(copy(p), 'Tint color') })),
      slider({ label: 'Tint amount', min: 0, max: 100, value: p.tintAmt ?? 40, unit: '%', onInput: (v) => { p.tintAmt = v; if (p.tint) o.onInput?.(copy(p)); }, onChange: () => o.onCommit?.(copy(p), 'Tint amount') }).el);
  };
  render(); return body;
}

/* ---------- Gradient map ---------- */
function gradientMapEditor(params, o) {
  const p = copy(params); const body = h('div.stack');
  const grad = (stops) => `linear-gradient(90deg, ${stops.join(', ')})`;
  const render = () => {
    const presets = h('div.adj-gm-presets', GRADIENT_MAPS.map((g) => h('button.adj-gm', { type: 'button', title: g.name, style: { background: grad(g.stops) }, onclick: () => { p.stops = [...g.stops]; render(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Gradient map'); } })));
    const stops = h('div.row.wrap', p.stops.map((c, i) => colorInput({ value: c, title: i === 0 ? 'Shadows' : i === p.stops.length - 1 ? 'Highlights' : 'Midtones', onInput: (v) => { p.stops[i] = v; preview.style.background = grad(p.stops); o.onInput?.(copy(p)); }, onChange: () => o.onCommit?.(copy(p), 'Gradient map color') })),
      p.stops.length < 3 ? button({ label: 'Add midtone', icon: 'plus', size: 'sm', variant: 'ghost', onClick: () => { p.stops.splice(1, 0, '#808080'); render(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Gradient map'); } })
        : button({ label: 'Remove midtone', icon: 'minus', size: 'sm', variant: 'ghost', onClick: () => { p.stops.splice(1, 1); render(); o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Gradient map'); } }));
    const preview = h('div.adj-gm-preview', { style: { background: grad(p.stops) } });
    clear(body).append(h('div.small.muted', 'Dark parts of the picture take the left color, bright parts the right one.'), presets, preview, stops,
      toggle({ label: 'Reverse', value: !!p.reverse, onChange: (v) => { p.reverse = v; o.onInput?.(copy(p)); o.onCommit?.(copy(p), 'Reverse gradient'); } }));
  };
  render(); return body;
}

/* ---------- Light & color (the classic sliders) ---------- */
function adjustEditor(params, o) {
  const p = { ...defaultAdjust(), ...copy(params) }; const body = h('div.stack');
  const render = () => {
    const groups = {}; for (const a of ADJ) (groups[a.group] ||= []).push(a);
    clear(body);
    if (o.auto) body.append(h('div.row', button({ label: 'Auto', icon: 'sparkles', size: 'sm', title: 'Analyze the picture and suggest settings you can tweak', onClick: () => { Object.assign(p, o.auto()); render(); o.onInput?.({ ...p }); o.onCommit?.({ ...p }, 'Auto adjust'); } })));
    for (const [g, items] of Object.entries(groups)) {
      body.append(section(g, items.map((a) => slider({ label: a.label, min: a.min, max: a.max, step: a.step || 1, value: p[a.id], reset: a.id === 'shadowTint' ? 210 : a.id === 'highlightTint' ? 35 : 0,
        onInput: (v) => { p[a.id] = v; o.onInput?.({ ...p }); }, onChange: () => o.onCommit?.({ ...p }, a.label) }).el), { open: g !== 'Split tone' }));
    }
  };
  render(); return body;
}

/* ---------- Dispatch ---------- */
export function adjEditor(kind, params, o = {}) {
  const p = params || defaultParams(kind);
  switch (kind) {
    case 'adjust': return adjustEditor(p, o);
    case 'curves': return curvesEditor(p, o);
    case 'levels': return levelsEditor(p, o);
    case 'hsl': return hslEditor(p, o);
    case 'bw': return bwEditor(p, o);
    case 'gradientmap': return gradientMapEditor(p, o);
    case 'posterize': { const q = copy(p); return h('div.stack', slider({ label: 'Levels per color', min: 2, max: 32, value: q.levels ?? 4, onInput: (v) => { q.levels = v; o.onInput?.({ ...q }); }, onChange: () => o.onCommit?.({ ...q }, 'Posterize') }).el); }
    case 'threshold': { const q = copy(p); return h('div.stack', o.hist ? histogramView(o.hist, { channel: 'rgb', clipping: false, height: 60 }) : null, slider({ label: 'Level', min: 1, max: 255, value: q.level ?? 128, onInput: (v) => { q.level = v; o.onInput?.({ ...q }); }, onChange: () => o.onCommit?.({ ...q }, 'Threshold') }).el, h('div.small.muted', 'Brighter than the level becomes white, darker becomes black.')); }
    case 'invert': return h('div.small.muted', 'Turns the picture into a negative. Lower the layer opacity for a softer effect.');
    default: return h('div.small.muted', kindName(kind));
  }
}

export const ADJ_CSS = `
.adj-hist-wrap { display: flex; flex-direction: column; gap: 4px; }
.adj-hist { width: 100%; height: auto; background: rgba(0,0,0,.28); border-radius: 6px; display: block; }
.adj-hist-info { font-size: 11px; color: var(--warn, #f5b84a); min-height: 14px; }
.adj-curve { width: 100%; aspect-ratio: 1; border-radius: 6px; cursor: crosshair; touch-action: none; display: block; }
.adj-readout { min-height: 16px; }
.adj-hbar { position: relative; height: 14px; border-radius: 4px; margin: 6px 8px 10px; touch-action: none; cursor: pointer; }
.adj-handle { position: absolute; top: 9px; width: 0; height: 0; transform: translateX(-7px); border-left: 7px solid transparent; border-right: 7px solid transparent; border-bottom: 11px solid var(--c); filter: drop-shadow(0 0 1px rgba(255,255,255,.9)) drop-shadow(0 1px 1px rgba(0,0,0,.6)); }
.adj-nums { gap: 4px; }
.adj-band-row { display: grid; grid-template-columns: 12px 66px 1fr; align-items: center; gap: 6px; }
.adj-band-row .slider { margin: 0; display: flex; flex-direction: row; align-items: center; gap: 8px; }
.adj-band-row .slider input { flex: 1; min-width: 0; }
.adj-band-row .slider .slider-val { min-width: 30px; text-align: right; font-size: 11.5px; color: var(--text-2); }
.adj-dot { width: 10px; height: 10px; border-radius: 50%; }
.adj-band-name { font-size: 12px; color: var(--text-2); }
.adj-gm-presets { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.adj-gm { height: 22px; border-radius: 5px; border: 1px solid var(--line-2); cursor: pointer; }
.adj-gm:hover { outline: 2px solid rgba(var(--accent-rgb), .6); }
.adj-gm-preview { height: 14px; border-radius: 4px; }
.adj-kinds { display: flex; flex-wrap: wrap; gap: 4px; }
.adj-kinds .chip.on { background: rgba(var(--accent-rgb), .22); border-color: rgba(var(--accent-rgb), .6); color: var(--text); }
`;
