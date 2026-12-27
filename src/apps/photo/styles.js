// Layer styles for Enterprise Photo: drop shadow, inner shadow, outer and inner glow, bevel & emboss, satin,
// color / gradient / pattern overlay and stroke. They are worked out from the shape (the alpha) of a layer's
// content and redrawn whenever the content changes, so text and shapes stay editable.
// computeEffects() returns pieces to draw behind the layer (under), on its content (inner) and on top (over);
// doc.js composites them and caches them per layer.
import { makeCanvas, hexToRgb } from '../../core/dom.js';
import { paintGradient, paintPattern } from './fills.js';

export const FX_LIST = [
  { id: 'shadow', name: 'Drop shadow', where: 'under' },
  { id: 'innerShadow', name: 'Inner shadow', where: 'inner' },
  { id: 'outerGlow', name: 'Outer glow', where: 'under' },
  { id: 'innerGlow', name: 'Inner glow', where: 'inner' },
  { id: 'bevel', name: 'Bevel & emboss', where: 'inner' },
  { id: 'satin', name: 'Satin', where: 'inner' },
  { id: 'colorOverlay', name: 'Color overlay', where: 'inner' },
  { id: 'gradientOverlay', name: 'Gradient overlay', where: 'inner' },
  { id: 'patternOverlay', name: 'Pattern overlay', where: 'inner' },
  { id: 'stroke', name: 'Stroke', where: 'over' },
];
export const fxName = (id) => FX_LIST.find((f) => f.id === id)?.name || id;
/** Blend modes that make sense for effects (all built into the canvas). */
export const FX_BLENDS = [['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['color-dodge', 'Color dodge'], ['color-burn', 'Color burn'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['lighter', 'Linear dodge (add)'], ['difference', 'Difference'], ['color', 'Color'], ['luminosity', 'Luminosity']];

export function fxDefaults(id) {
  switch (id) {
    case 'shadow': return { on: true, color: '#000000', opacity: 0.6, blend: 'multiply', angle: 120, distance: 12, spread: 0, size: 18, knockout: true };
    case 'innerShadow': return { on: true, color: '#000000', opacity: 0.55, blend: 'multiply', angle: 120, distance: 6, choke: 0, size: 10 };
    case 'outerGlow': return { on: true, color: '#ffe39a', opacity: 0.8, blend: 'screen', spread: 0, size: 24 };
    case 'innerGlow': return { on: true, color: '#fff4c2', opacity: 0.7, blend: 'screen', choke: 0, size: 14, source: 'edge' };
    case 'bevel': return { on: true, style: 'inner', depth: 100, direction: 'up', size: 10, soften: 0, angle: 120, altitude: 30, highlight: '#ffffff', highlightOpacity: 0.75, highlightBlend: 'screen', shadowColor: '#000000', shadowOpacity: 0.75, shadowBlend: 'multiply' };
    case 'satin': return { on: true, color: '#000000', opacity: 0.4, blend: 'multiply', angle: 19, distance: 12, size: 16, invert: true };
    case 'colorOverlay': return { on: true, color: '#e8443a', opacity: 1, blend: 'source-over' };
    case 'gradientOverlay': return { on: true, opacity: 1, blend: 'source-over', style: 'linear', angle: 90, scale: 100, reverse: false, stops: [[0, '#000000', 1], [1, '#ffffff', 1]] };
    case 'patternOverlay': return { on: true, opacity: 1, blend: 'source-over', pattern: 'diagonal', color: '#000000', color2: '#ffffff', scale: 100, angle: 0 };
    case 'stroke': return { on: true, size: 3, position: 'outside', color: '#000000', opacity: 1, blend: 'source-over' };
    default: return { on: true };
  }
}
export const hasFx = (fx) => !!fx && Object.values(fx).some((e) => e && e.on);
export const fxSummary = (fx) => (fx ? FX_LIST.filter((f) => fx[f.id]?.on).map((f) => f.name).join(', ') : '');

/** Ready-made styles (the ids of their effects with settings; anything left out is off). */
export const FX_PRESETS = [
  { id: 'soft-shadow', name: 'Soft shadow', fx: { shadow: { opacity: 0.45, distance: 10, size: 28 } } },
  { id: 'hard-shadow', name: 'Hard shadow', fx: { shadow: { opacity: 0.9, distance: 8, size: 0, blend: 'source-over', color: '#111111' } } },
  { id: 'long-shadow', name: 'Long shadow', fx: { shadow: { opacity: 0.55, distance: 40, size: 30, angle: 135 } } },
  { id: 'outline', name: 'Outline', fx: { stroke: { size: 4, color: '#000000' } } },
  { id: 'sticker', name: 'Sticker', fx: { stroke: { size: 14, color: '#ffffff' }, shadow: { opacity: 0.4, distance: 6, size: 14 } } },
  { id: 'neon', name: 'Neon glow', fx: { outerGlow: { color: '#3df2ff', opacity: 0.95, size: 30, spread: 10 }, innerGlow: { color: '#ffffff', opacity: 0.8, size: 6 }, colorOverlay: { color: '#3df2ff', opacity: 1 } } },
  { id: 'glow', name: 'Warm glow', fx: { outerGlow: { color: '#ffd27a', opacity: 0.9, size: 36 } } },
  { id: 'embossed', name: 'Embossed', fx: { bevel: { style: 'emboss', size: 6, depth: 120 } } },
  { id: 'button', name: 'Glossy button', fx: { bevel: { size: 14, soften: 4, depth: 140 }, gradientOverlay: { stops: [[0, '#1d4ed8', 1], [1, '#60a5fa', 1]], angle: 90 }, shadow: { opacity: 0.45, distance: 6, size: 12 } } },
  { id: 'gold', name: 'Gold', fx: { gradientOverlay: { stops: [[0, '#7a5a12', 1], [0.35, '#f5d77a', 1], [0.6, '#b88a24', 1], [1, '#fff1b8', 1]], angle: 90 }, bevel: { size: 8, depth: 160, soften: 2 }, shadow: { opacity: 0.5, distance: 5, size: 10 } } },
  { id: 'chrome', name: 'Chrome', fx: { gradientOverlay: { stops: [[0, '#5d6670', 1], [0.45, '#f6f8fa', 1], [0.5, '#4a5058', 1], [1, '#e9eef3', 1]], angle: 90 }, bevel: { size: 6, depth: 200 }, stroke: { size: 2, color: '#2b3038', position: 'outside' } } },
  { id: 'cutout', name: 'Cut-out', fx: { innerShadow: { opacity: 0.75, distance: 8, size: 12 } } },
  { id: 'comic', name: 'Comic', fx: { stroke: { size: 6, color: '#111111' }, shadow: { opacity: 1, distance: 10, size: 0, blend: 'source-over', color: '#111111', angle: 135 } } },
  { id: 'retro', name: 'Retro double', fx: { stroke: { size: 4, color: '#ffffff' }, shadow: { opacity: 1, distance: 9, size: 0, blend: 'source-over', color: '#ff4f8b', angle: 135 } } },
];
/** A full style from a preset (every effect it lists, with defaults for the rest of its settings). */
export function presetFx(p) { const fx = {}; for (const [id, v] of Object.entries(p.fx)) fx[id] = { ...fxDefaults(id), ...v, on: true }; return fx; }

/* ---------- Helpers ---------- */
const rgb = (hex) => hexToRgb(hex || '#000000');
/** Extra pixels an effect reaches past the content (so its picture is big enough). */
export function fxMargin(fx) {
  let m = 0; if (!fx) return 0;
  const s = fx.shadow; if (s?.on) m = Math.max(m, (s.distance || 0) + (s.size || 0) * 1.5 + 4);
  const g = fx.outerGlow; if (g?.on) m = Math.max(m, (g.size || 0) * 1.5 + 4);
  const k = fx.stroke; if (k?.on && k.position !== 'inside') m = Math.max(m, (k.size || 0) + 3);
  const b = fx.bevel; if (b?.on && b.style !== 'inner') m = Math.max(m, (b.size || 0) + (b.soften || 0) * 2 + 3);
  return Math.ceil(m);
}
function bounds(a, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const row = y * w; let any = false; for (let x = 0; x < w; x++) if (a[row + x]) { any = true; if (x < x0) x0 = x; if (x > x1) x1 = x; } if (any) { if (y < y0) y0 = y; y1 = y; } }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
/** Squared Euclidean distance transform (Felzenszwalb & Huttenlocher) of a 0/1 grid: distance to the nearest 1. */
export function distanceTransform(feat, w, h) {
  const INF = 1e20; const out = new Float32Array(w * h); const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const pass = (len) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
  };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = feat[y * w + x] ? 0 : INF; pass(h); for (let y = 0; y < h; y++) out[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { const row = y * w; for (let x = 0; x < w; x++) f[x] = out[row + x]; pass(w); for (let x = 0; x < w; x++) out[row + x] = Math.sqrt(d[x]); }
  return out;
}
/** A w×h canvas whose alpha is `alpha` (0..1 floats) and whose color is `hex`. */
function alphaCanvas(alpha, w, h, hex = '#000000') {
  const c = makeCanvas(w, h); const x = c.getContext('2d'); const img = x.createImageData(w, h); const d = img.data; const [r, g, b] = rgb(hex);
  for (let i = 0, j = 0; i < alpha.length; i++, j += 4) { d[j] = r; d[j + 1] = g; d[j + 2] = b; d[j + 3] = Math.max(0, Math.min(1, alpha[i])) * 255; }
  x.putImageData(img, 0, 0); return c;
}
function blurCanvas(src, radius) {
  if (radius <= 0.3) return src;
  const c = makeCanvas(src.width, src.height); const x = c.getContext('2d'); x.filter = `blur(${radius}px)`; x.drawImage(src, 0, 0); x.filter = 'none'; return c;
}
/** Grow (spread) or shrink an alpha picture by d pixels with exact distances; returns 0..1 floats. */
function grow(A, w, h, d) {
  if (d <= 0) return Float32Array.from(A, (v) => v / 255);
  const feat = new Uint8Array(w * h); for (let i = 0; i < feat.length; i++) feat[i] = A[i] >= 128 ? 1 : 0;
  const dt = distanceTransform(feat, w, h); const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(A[i] / 255, Math.min(1, Math.max(0, d + 0.5 - dt[i])));
  return out;
}
const colorize = (c, hex) => { const x = c.getContext('2d'); x.globalCompositeOperation = 'source-in'; x.fillStyle = hex; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = 'source-over'; return c; };
const offsetOf = (angle, distance) => { const a = ((angle ?? 120) * Math.PI) / 180; return { dx: -Math.cos(a) * (distance || 0), dy: Math.sin(a) * (distance || 0) }; };
const sigma = (size) => Math.max(0, (size || 0) * 0.42);

/**
 * The effects of one layer. `shape` is the layer's content (doc-size canvas, mask applied); only its alpha is used.
 * Returns { under: [], inner: [], over: [] } of { canvas, x, y, blend, opacity } (x, y: where to draw it).
 */
export function computeEffects(shape, fx, W, H, hint = null) {
  const res = { under: [], inner: [], over: [] };
  if (!hasFx(fx)) return res;
  // Only read the part of the layer that can hold content (a text layer's box, say), when the caller knows it.
  let sx = 0, sy = 0, sw = W, sh = H;
  if (hint) { sx = Math.max(0, Math.floor(hint.x)); sy = Math.max(0, Math.floor(hint.y)); sw = Math.min(W, Math.ceil(hint.x + hint.w)) - sx; sh = Math.min(H, Math.ceil(hint.y + hint.h)) - sy; if (sw <= 0 || sh <= 0) return res; }
  const part = shape.getContext('2d', { willReadFrequently: true }).getImageData(sx, sy, sw, sh).data;
  const Ap = new Uint8Array(sw * sh); for (let i = 0; i < Ap.length; i++) Ap[i] = part[i * 4 + 3];
  const bp = bounds(Ap, sw, sh); if (!bp) return res;
  const b = { x0: bp.x0 + sx, y0: bp.y0 + sy, x1: bp.x1 + sx, y1: bp.y1 + sy };
  const m = fxMargin(fx) + 2;
  const R = { x: Math.max(0, b.x0 - m), y: Math.max(0, b.y0 - m) }; R.w = Math.min(W, b.x1 + m) - R.x; R.h = Math.min(H, b.y1 + m) - R.y;
  const w = R.w, h = R.h, n = w * h;
  const A = new Uint8Array(n);
  for (let y = 0; y < h; y++) { const gy = R.y + y - sy; if (gy < 0 || gy >= sh) continue; for (let x = 0; x < w; x++) { const gx = R.x + x - sx; if (gx >= 0 && gx < sw) A[y * w + x] = Ap[gy * sw + gx]; } }
  const shapeC = alphaCanvas(Float32Array.from(A, (v) => v / 255), w, h, '#ffffff'); // the content's shape, cropped to R
  const box = { x: b.x0 - R.x, y: b.y0 - R.y, w: b.x1 - b.x0, h: b.y1 - b.y0 }; // the content's bounds inside R
  let dtIn = null, dtOut = null;
  const inside = () => { if (!dtIn) { const f = new Uint8Array(n); for (let i = 0; i < n; i++) f[i] = A[i] < 128 ? 1 : 0; dtIn = distanceTransform(f, w, h); } return dtIn; };
  const outside = () => { if (!dtOut) { const f = new Uint8Array(n); for (let i = 0; i < n; i++) f[i] = A[i] >= 128 ? 1 : 0; dtOut = distanceTransform(f, w, h); } return dtOut; };
  const put = (list, canvas, e, blend = e.blend, opacity = e.opacity) => list.push({ canvas, x: R.x, y: R.y, blend: blend || 'source-over', opacity: opacity ?? 1 });
  const clipTo = (c, keepInside = true) => { const x = c.getContext('2d'); x.globalCompositeOperation = keepInside ? 'destination-in' : 'destination-out'; x.drawImage(shapeC, 0, 0); x.globalCompositeOperation = 'source-over'; return c; };

  // Drop shadow: the shape, moved away from the light, spread, blurred and colored; hidden under the shape itself.
  const S = fx.shadow;
  if (S?.on) {
    const { dx, dy } = offsetOf(S.angle, S.distance); const spreadPx = (S.size || 0) * ((S.spread || 0) / 100);
    const base = spreadPx > 0 ? alphaCanvas(grow(A, w, h, spreadPx), w, h) : shapeC;
    const moved = makeCanvas(w, h); moved.getContext('2d').drawImage(base, dx, dy);
    const c = colorize(blurCanvas(moved, sigma(S.size) * (1 - (S.spread || 0) / 100)), S.color);
    if (S.knockout !== false) clipTo(c, false);
    put(res.under, c, S);
  }
  // Outer glow: the shape spread and blurred around it.
  const G = fx.outerGlow;
  if (G?.on) {
    const spreadPx = (G.size || 0) * ((G.spread || 0) / 100);
    const base = spreadPx > 0 ? alphaCanvas(grow(A, w, h, spreadPx), w, h) : shapeC;
    const c = colorize(blurCanvas(base, sigma(G.size) * (1 - (G.spread || 0) / 100)), G.color); clipTo(c, false);
    put(res.under, c, G);
  }
  // Stroke: exact distances, so the outline is even all the way round. Outside: drawn behind the content, so the
  // content's soft edge blends into it; inside: on top, kept within the shape; center: half of each.
  const K = fx.stroke;
  if (K?.on && (K.size || 0) > 0) {
    const pos = K.position || 'outside'; const sz = K.size;
    const outSize = pos === 'outside' ? sz : pos === 'center' ? sz / 2 : 0, inSize = pos === 'inside' ? sz : pos === 'center' ? sz / 2 : 0;
    if (outSize > 0) {
      const d = outside(); const a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = A[i] >= 250 ? 0 : Math.min(1, Math.max(0, outSize + 0.5 - d[i]));
      put(res.under, alphaCanvas(a, w, h, K.color), K);
    }
    if (inSize > 0) {
      const d = inside(); const a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = A[i] ? Math.min(1, Math.max(0, inSize + 0.5 - d[i])) * (A[i] / 255) : 0;
      put(res.over, alphaCanvas(a, w, h, K.color), K);
    }
  }
  // Inner shadow: the outside of the shape moved and blurred, seen only inside the shape.
  const I = fx.innerShadow;
  if (I?.on) {
    const { dx, dy } = offsetOf(I.angle, I.distance); const inv = makeCanvas(w, h); const x = inv.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'destination-out'; x.drawImage(shapeC, dx, dy); x.globalCompositeOperation = 'source-over';
    let src = inv;
    if ((I.choke || 0) > 0) { const ia = inv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data; const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = ia[i * 4 + 3]; src = alphaCanvas(grow(a, w, h, (I.size || 0) * (I.choke / 100)), w, h); }
    const c = clipTo(colorize(blurCanvas(src, sigma(I.size) * (1 - (I.choke || 0) / 100)), I.color));
    put(res.inner, c, I);
  }
  // Inner glow: light along the inside of the edge (or from the center out).
  const J = fx.innerGlow;
  if (J?.on) {
    let c;
    if (J.source === 'center') {
      const d = inside(); const sz = Math.max(1, J.size || 1); const a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = A[i] ? Math.min(1, d[i] / sz) : 0;
      c = clipTo(blurCanvas(alphaCanvas(a, w, h, J.color), sigma(J.size) * 0.4));
    } else {
      const inv = makeCanvas(w, h); const x = inv.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'destination-out'; x.drawImage(shapeC, 0, 0); x.globalCompositeOperation = 'source-over';
      let src = inv;
      if ((J.choke || 0) > 0) { const d = inside(); const g = (J.size || 0) * (J.choke / 100); const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = A[i] < 128 ? 1 : Math.min(1, Math.max(0, g + 0.5 - d[i])); src = alphaCanvas(a, w, h); }
      c = clipTo(colorize(blurCanvas(src, sigma(J.size) * (1 - (J.choke || 0) / 100)), J.color));
    }
    put(res.inner, c, J);
  }
  // Satin: two blurred, offset copies of the shape whose difference makes soft inner bands.
  const T = fx.satin;
  if (T?.on) {
    const { dx, dy } = offsetOf(T.angle, T.distance); const c = makeCanvas(w, h); const x = c.getContext('2d');
    const bl = blurCanvas(shapeC, sigma(T.size));
    x.drawImage(bl, dx, dy); x.globalCompositeOperation = 'xor'; x.drawImage(bl, -dx, -dy); x.globalCompositeOperation = 'source-over';
    let out = c;
    if (T.invert) { out = makeCanvas(w, h); const ox = out.getContext('2d'); ox.drawImage(shapeC, 0, 0); ox.globalCompositeOperation = 'destination-out'; ox.drawImage(c, 0, 0); }
    put(res.inner, clipTo(colorize(out, T.color)), T);
  }
  // Bevel & emboss: a height map from the distance to the edge, lit from one direction.
  const B = fx.bevel;
  if (B?.on && (B.size || 0) > 0) {
    const sz = Math.max(1, B.size); const style = B.style || 'inner'; const hgt = new Float32Array(n);
    const ease = (t) => 1 - (1 - t) * (1 - t);
    if (style === 'inner') { const d = inside(); for (let i = 0; i < n; i++) hgt[i] = A[i] ? ease(Math.min(1, d[i] / sz)) : 0; }
    else if (style === 'outer') { const d = outside(); for (let i = 0; i < n; i++) hgt[i] = A[i] >= 128 ? 1 : ease(Math.max(0, 1 - d[i] / sz)); }
    else { const di = inside(), dO = outside(); const s2 = sz / 2; for (let i = 0; i < n; i++) hgt[i] = A[i] >= 128 ? 0.5 + 0.5 * ease(Math.min(1, di[i] / s2)) : 0.5 - 0.5 * ease(Math.min(1, dO[i] / s2)); }
    let H2 = hgt;
    if ((B.soften || 0) > 0) { const hc = blurCanvas(alphaCanvas(hgt, w, h, '#ffffff'), B.soften); const d = hc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data; H2 = new Float32Array(n); for (let i = 0; i < n; i++) H2[i] = d[i * 4 + 3] / 255; }
    const k = sz * ((B.depth ?? 100) / 100) * (B.direction === 'down' ? -1 : 1);
    const ang = ((B.angle ?? 120) * Math.PI) / 180, alt = ((B.altitude ?? 30) * Math.PI) / 180;
    const lx = Math.cos(alt) * Math.cos(ang), ly = -Math.cos(alt) * Math.sin(ang), lz = Math.sin(alt);
    const hi = new Float32Array(n), lo = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; const gx = (H2[y * w + Math.min(w - 1, x + 1)] - H2[y * w + Math.max(0, x - 1)]) / 2, gy = (H2[Math.min(h - 1, y + 1) * w + x] - H2[Math.max(0, y - 1) * w + x]) / 2;
      const nx = -gx * k, ny = -gy * k; const len = Math.hypot(nx, ny, 1); const shade = (nx * lx + ny * ly + lz) / len;
      if (shade > lz) hi[i] = Math.min(1, (shade - lz) / Math.max(0.05, 1 - lz) * 1.6); else lo[i] = Math.min(1, (lz - shade) / Math.max(0.05, lz) * 1.3);
    }
    const area = (c) => (style === 'inner' ? clipTo(c) : style === 'outer' ? clipTo(c, false) : c);
    put(res.inner, area(alphaCanvas(hi, w, h, B.highlight || '#ffffff')), B, B.highlightBlend || 'screen', B.highlightOpacity ?? 0.75);
    put(res.inner, area(alphaCanvas(lo, w, h, B.shadowColor || '#000000')), B, B.shadowBlend || 'multiply', B.shadowOpacity ?? 0.75);
    if (style !== 'inner') { const last = res.inner.splice(-2); res.over.push(...last); } // the outside part of an outer bevel or emboss shows past the content
  }
  // Overlays, kept within the shape.
  const C = fx.colorOverlay;
  if (C?.on) { const c = makeCanvas(w, h); const x = c.getContext('2d'); x.drawImage(shapeC, 0, 0); colorize(c, C.color); put(res.inner, c, C); }
  const GO = fx.gradientOverlay;
  if (GO?.on) { const c = makeCanvas(w, h); paintGradient(c.getContext('2d'), GO, box); put(res.inner, clipTo(c), GO); }
  const P = fx.patternOverlay;
  if (P?.on) { const c = makeCanvas(w, h); paintPattern(c.getContext('2d'), P, { x: 0, y: 0, w, h }); put(res.inner, clipTo(c), P); }
  // Order on the content: overlays first (as in other editors), then glows, shadows and bevel on top of them.
  const rank = (e) => (e.canvas && [C, GO, P].some((o) => o && o.on && e.blend === o.blend && e.opacity === o.opacity) ? 0 : 1);
  res.inner.sort((a, b2) => rank(a) - rank(b2));
  return res;
}
