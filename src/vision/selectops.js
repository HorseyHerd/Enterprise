// Selection tools: grow and shrink with round corners, borders, smoothing, growing into similar colors, color
// ranges (sampled colors, color families, light and dark tones, skin tones), and finding the in-focus area.
// A selection (mask) is a Float32Array of w × h values from 0 (not selected) to 1 (selected).
import { boxMean, gaussF, guided } from './filters.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a || 1e-6)); return t * t * (3 - 2 * t); };

/* ---------- Distances ---------- */
// The exact squared distance to the nearest marked cell, one line at a time (Felzenszwalb & Huttenlocher).
function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
const FAR = 1e20;
/** For each pixel, the distance in pixels to the nearest pixel where `marked` is set (Infinity if none). */
export function distanceTo(marked, w, h) {
  const out = new Float32Array(w * h); const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = marked[y * w + x] ? 0 : FAR; edt1d(f, h, d, v, z); for (let y = 0; y < h; y++) out[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) f[x] = out[o + x]; edt1d(f, w, d, v, z); for (let x = 0; x < w; x++) out[o + x] = d[x] >= FAR / 2 ? Infinity : Math.sqrt(d[x]); }
  return out;
}
const inside = (mask) => { const m = new Uint8Array(mask.length); for (let i = 0; i < mask.length; i++) m[i] = mask[i] >= 0.5 ? 1 : 0; return m; };
const outside = (mask) => { const m = new Uint8Array(mask.length); for (let i = 0; i < mask.length; i++) m[i] = mask[i] >= 0.5 ? 0 : 1; return m; };

/* ---------- Modify ---------- */
/** Grow the selection outward by px pixels, with round corners and a smooth edge. */
export function expandSelection(mask, w, h, px) {
  if (!(px > 0)) return Float32Array.from(mask);
  const d = distanceTo(inside(mask), w, h); const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] >= 0.5 ? 1 : Math.max(mask[i], clamp01(px - d[i] + 1));
  return out;
}
/** Shrink the selection inward by px pixels (the picture's edges count as outside only if `edges`). */
export function contractSelection(mask, w, h, px, { edges = false } = {}) {
  if (!(px > 0)) return Float32Array.from(mask);
  let d = distanceTo(outside(mask), w, h);
  if (edges) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; d[i] = Math.min(d[i], x + 1, y + 1, w - x, h - y); }
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] >= 0.5 ? Math.min(mask[i] >= 0.999 ? 1 : mask[i] * 2, clamp01(d[i] - px)) : 0;
  return out;
}
/** A band px pixels wide along the selection's edge (half inside, half outside). With `edges`, the picture's
 * edges count as the edge of the selection too. */
export function borderSelection(mask, w, h, px, { edges = false } = {}) {
  if (!(px > 0)) return new Float32Array(w * h);
  const din = distanceTo(outside(mask), w, h), dout = distanceTo(inside(mask), w, h); const half = px / 2; const out = new Float32Array(w * h);
  if (edges) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; din[i] = Math.min(din[i], x + 1, y + 1, w - x, h - y); }
  for (let i = 0; i < out.length; i++) { const s = mask[i] >= 0.5 ? din[i] - 0.5 : dout[i] - 0.5; out[i] = Number.isFinite(s) ? clamp01(half - s + 0.5) : 0; }
  return out;
}
/** Where a stroke of px pixels along the selection's edge goes: 'inside', 'center' or 'outside' the edge. */
export function strokeBand(mask, w, h, px, where = 'center') {
  const out = new Float32Array(w * h);
  if (where === 'inside') { const c = contractSelection(mask, w, h, px, { edges: true }); for (let i = 0; i < out.length; i++) out[i] = clamp01((mask[i] >= 0.5 ? 1 : mask[i]) - c[i]); return out; }
  if (where === 'outside') { const e = expandSelection(mask, w, h, px); for (let i = 0; i < out.length; i++) out[i] = clamp01(e[i] - (mask[i] >= 0.5 ? 1 : mask[i])); return out; }
  return borderSelection(mask, w, h, px, { edges: true });
}
/** Round off jagged edges and drop specks smaller than about px pixels. */
export function smoothSelection(mask, w, h, px) {
  const r = Math.max(1, Math.round(px)); if (!(px > 0)) return Float32Array.from(mask);
  const b = boxMean(boxMean(mask, w, h, r), w, h, r); const k = 2 * r + 1; const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = clamp01((b[i] - 0.5) * k * 0.7 + 0.5);
  return out;
}
/** Soften the selection's edge over about px pixels. */
export function featherSelection(mask, w, h, px) { return px > 0 ? gaussF(mask, w, h, px / 2) : Float32Array.from(mask); }

/* ---------- Grow and Similar ---------- */
/** Which colors count as "like the selected ones": a 32³ grid of color cells near any selected color. */
function nearColors(img, mask, tol) {
  const { data } = img; const G = 32; const occ = new Uint8Array(G * G * G); let any = false;
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) if (mask[i] >= 0.5 && data[j + 3] > 0) { occ[((data[j] >> 3) * G + (data[j + 1] >> 3)) * G + (data[j + 2] >> 3)] = 1; any = true; }
  if (!any) return null;
  // 3D distance over the grid, one axis at a time
  const D = new Float64Array(G * G * G); for (let i = 0; i < D.length; i++) D[i] = occ[i] ? 0 : FAR;
  const f = new Float64Array(G), d = new Float64Array(G), v = new Int32Array(G), z = new Float64Array(G + 1);
  const pass = (idx) => { for (let a = 0; a < G; a++) for (let b = 0; b < G; b++) { for (let c = 0; c < G; c++) f[c] = D[idx(a, b, c)]; edt1d(f, G, d, v, z); for (let c = 0; c < G; c++) D[idx(a, b, c)] = d[c]; } };
  pass((a, b, c) => (a * G + b) * G + c); pass((a, b, c) => (a * G + c) * G + b); pass((a, b, c) => (c * G + a) * G + b);
  const lim = (tol / 8 + 0.75) ** 2; const near = new Uint8Array(G * G * G);
  for (let i = 0; i < near.length; i++) near[i] = D[i] <= lim ? 1 : 0;
  return near;
}
const cell = (data, j) => (((data[j] >> 3) * 32 + (data[j + 1] >> 3)) * 32 + (data[j + 2] >> 3));
/** Tolerance on the magic wand's 0–100 scale as a distance between colors. */
export const wandDistance = (tolerance) => (Math.max(0, Math.min(100, tolerance)) / 100) ** 1.2 * 442;
/** Add the neighboring pixels whose colors are like the selected ones (Select > Grow). */
export function growSelection(img, mask, tolerance = 32) {
  const { width: w, height: h, data } = img; const near = nearColors(img, mask, wandDistance(tolerance)); const out = Float32Array.from(mask);
  if (!near) return out;
  const q = new Int32Array(w * h); let head = 0, tail = 0; const seen = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) if (mask[i] >= 0.5) { seen[i] = 1; q[tail++] = i; }
  while (head < tail) {
    const p = q[head++]; const x = p % w;
    const visit = (n) => { if (seen[n]) return; seen[n] = 1; const j = n * 4; if (data[j + 3] > 0 && near[cell(data, j)]) { out[n] = 1; q[tail++] = n; } };
    if (x > 0) visit(p - 1); if (x < w - 1) visit(p + 1); if (p >= w) visit(p - w); if (p < w * (h - 1)) visit(p + w);
  }
  return out;
}
/** Add every pixel in the picture whose color is like the selected ones (Select > Similar). */
export function similarSelection(img, mask, tolerance = 32) {
  const { data } = img; const near = nearColors(img, mask, wandDistance(tolerance)); const out = Float32Array.from(mask);
  if (!near) return out;
  for (let i = 0, j = 0; i < out.length; i++, j += 4) if (data[j + 3] > 0 && near[cell(data, j)]) out[i] = 1;
  return out;
}

/* ---------- Color range ---------- */
export const COLOR_RANGES = [
  ['sampled', 'Sampled colors'], ['reds', 'Reds'], ['yellows', 'Yellows'], ['greens', 'Greens'], ['cyans', 'Cyans'], ['blues', 'Blues'], ['magentas', 'Magentas'],
  ['highlights', 'Highlights'], ['midtones', 'Midtones'], ['shadows', 'Shadows'], ['skin', 'Skin tones'],
];
const HUES = { reds: 0, yellows: 60, greens: 120, cyans: 180, blues: 240, magentas: 300 };
const LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
/** sRGB → CIE Lab (D65). */
export function toLab(r, g, b) {
  const R = LIN[r], G = LIN[g], B = LIN[b];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), Y = f(R * 0.2126 + G * 0.7152 + B * 0.0722), Z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
/** How much a pixel belongs to a color range. `fuzz` (0–200) widens it; `samples` are [r, g, b] for 'sampled'. */
export function colorRangeSelect(img, { mode = 'sampled', samples = [], fuzz = 40, invert = false } = {}) {
  const { data } = img; const n = img.width * img.height; const out = new Float32Array(n);
  if (mode === 'sampled') {
    const labs = samples.map(([r, g, b]) => toLab(r | 0, g | 0, b | 0)); if (!labs.length) return invert ? out.fill(1) : out;
    const outer = 2 + fuzz * 0.6, inner = outer * 0.4; const cache = new Map();
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const key = (data[j] << 16) | (data[j + 1] << 8) | data[j + 2]; let m = cache.get(key);
      if (m === undefined) {
        const [L, A, B] = toLab(data[j], data[j + 1], data[j + 2]); let best = Infinity;
        for (const s of labs) { const dd = (L - s[0]) ** 2 + (A - s[1]) ** 2 + (B - s[2]) ** 2; if (dd < best) best = dd; }
        const dist = Math.sqrt(best); m = dist <= inner ? 1 : dist >= outer ? 0 : 1 - (dist - inner) / (outer - inner);
        if (cache.size < 200000) cache.set(key, m);
      }
      out[i] = m;
    }
  } else if (HUES[mode] !== undefined) {
    const c = HUES[mode]; const full = 18 + fuzz * 0.2, fade = 30;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = data[j] / 255, g = data[j + 1] / 255, b = data[j + 2] / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn;
      if (dl < 1e-4 || mx < 0.04) continue;
      let hue = mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4; hue *= 60; if (hue < 0) hue += 360;
      let dh = Math.abs(hue - c); if (dh > 180) dh = 360 - dh;
      const hw = dh <= full ? 1 : dh >= full + fade ? 0 : 1 - (dh - full) / fade;
      out[i] = hw * smooth(0.06, 0.22, dl / mx) * smooth(0.03, 0.12, mx);
    }
  } else if (mode === 'highlights' || mode === 'midtones' || mode === 'shadows') {
    const k = fuzz / 200;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const L = (data[j] * 0.2126 + data[j + 1] * 0.7152 + data[j + 2] * 0.0722) / 255;
      out[i] = mode === 'highlights' ? smooth(0.62 - k * 0.25, 0.86 - k * 0.1, L) : mode === 'shadows' ? 1 - smooth(0.14 + k * 0.1, 0.38 + k * 0.25, L) : clamp01(1 - Math.abs(L - 0.5) / (0.2 + k * 0.2)) ** 0.8;
    }
  } else if (mode === 'skin') {
    // Skin of every tone sits in a narrow, slanted patch of chroma (blue-difference and red-difference) whatever
    // its lightness: deeper tones toward more blue-difference, warmer mid tones toward more red-difference.
    const s = 0.7 + fuzz / 100;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const r = data[j], g = data[j + 1], b = data[j + 2]; const Y = 0.299 * r + 0.587 * g + 0.114 * b;
      if (Y < 18) continue;
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const dx = cb - 107.3, dy = cr - 152.4; const u = (-0.67 * dx + 0.74 * dy) / (22 * s), v = (0.74 * dx + 0.67 * dy) / (9 * s); const e = Math.sqrt(u * u + v * v);
      const chroma = Math.hypot(cb - 128, cr - 128);
      out[i] = (e <= 0.75 ? 1 : e >= 1.25 ? 0 : 1 - (e - 0.75) / 0.5) * smooth(18, 40, Y) * smooth(6, 12, chroma) * (r >= b ? 1 : 0.2);
    }
  }
  if (invert) for (let i = 0; i < n; i++) out[i] = 1 - out[i];
  return out;
}

/* ---------- Focus area ---------- */
/** Find the sharp, in-focus part of a photo. `range` 0–100 (50 = automatic) takes in more (higher) or less. */
export function focusArea(img, { range = 50, soften = true } = {}) {
  const { width: w, height: h, data } = img; const n = w * h;
  const L = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 4) L[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) / 255;
  // Fine detail: the picture minus a slightly blurred copy, measured over a small area, compared with the
  // coarse detail around it (so a soft background with strong shapes is not taken for sharp).
  const b1 = gaussF(L, w, h, 1.2); const hp = new Float32Array(n); for (let i = 0; i < n; i++) hp[i] = (L[i] - b1[i]) ** 2;
  const r = Math.max(2, Math.round(Math.max(w, h) / 160));
  const e = boxMean(boxMean(hp, w, h, r), w, h, r);
  const logE = new Float32Array(n); for (let i = 0; i < n; i++) logE[i] = Math.log(e[i] + 1e-7);
  // A threshold between "detailed" and "smooth" (Otsu's method on the detail measure), moved by `range`.
  let mn = Infinity, mx = -Infinity; for (let i = 0; i < n; i++) { if (logE[i] < mn) mn = logE[i]; if (logE[i] > mx) mx = logE[i]; }
  const B = 128, hist = new Float64Array(B); const sc = (B - 1) / (mx - mn || 1);
  for (let i = 0; i < n; i++) hist[Math.round((logE[i] - mn) * sc)]++;
  let sum = 0; for (let i = 0; i < B; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = -1, t = B / 2;
  for (let i = 0; i < B; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; t = i; } }
  const thr = mn + t / sc - ((range - 50) / 50) * (mx - mn) * 0.35; const band = (mx - mn) * 0.06;
  let m = new Float32Array(n); for (let i = 0; i < n; i++) m[i] = smooth(thr - band, thr + band, logE[i]);
  // Close small gaps inside sharp areas, drop sharp specks in the background, then fill holes.
  m = boxMean(m, w, h, r * 2); for (let i = 0; i < n; i++) m[i] = smooth(0.3, 0.55, m[i]);
  fillHoles(m, w, h, 0.5, n * 0.02);
  // Follow the picture's own edges.
  if (soften) { const g = guided(L, m, w, h, Math.max(2, r), 0.002); for (let i = 0; i < n; i++) m[i] = clamp01(g[i]); }
  else for (let i = 0; i < n; i++) m[i] = m[i] >= 0.5 ? 1 : 0;
  return m;
}
/** Fill unselected islands (not touching the picture's edge) smaller than maxArea pixels. */
export function fillHoles(m, w, h, t = 0.5, maxArea = Infinity) {
  const n = w * h; const lab = new Int32Array(n).fill(-1); const q = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (m[s] >= t || lab[s] >= 0) continue;
    let head = 0, tail = 0; q[tail++] = s; lab[s] = s; let edge = false;
    while (head < tail) {
      const p = q[head++]; const x = p % w, y = (p / w) | 0; if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      const go = (k) => { if (lab[k] < 0 && m[k] < t) { lab[k] = s; q[tail++] = k; } };
      if (x > 0) go(p - 1); if (x < w - 1) go(p + 1); if (y > 0) go(p - w); if (y < h - 1) go(p + w);
    }
    if (!edge && tail <= maxArea) for (let i = 0; i < tail; i++) m[q[i]] = 1;
  }
  return m;
}
