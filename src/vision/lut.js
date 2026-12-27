// 3D color lookup tables (LUTs): read .cube files, store them in documents, built-in looks, and apply a LUT on
// the CPU. Shared by Enterprise Photo (Color lookup layers) and Enterprise Video / Effects (clip grades).
// A LUT here is { size, data: Uint8Array RGBA (red changes fastest, then green, then blue), fdata?: Float32Array }.
import { clamp } from '../core/dom.js';

/* ---------- .cube files ---------- */
/** Parse a .cube 3D LUT (the text format color apps and cameras write) into { size, data, fdata, title }. */
export function parseCube(text) {
  let size = 0, title = '', min = [0, 0, 0], max = [1, 1, 1]; const vals = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, ''); continue; }
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('This is a 1D LUT. Enterprise reads 3D LUTs (.cube with LUT_3D_SIZE).');
    if (up.startsWith('DOMAIN_MIN')) { min = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { max = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue; // other keywords
    const p = line.split(/\s+/).map(Number); if (p.length >= 3 && p.every((v) => isFinite(v))) vals.push(p[0], p[1], p[2]);
  }
  if (!(size >= 2 && size <= 129)) throw new Error('No LUT_3D_SIZE in this file.');
  if (vals.length < size * size * size * 3) throw new Error(`The file has ${vals.length / 3} colors; a ${size}³ LUT needs ${size ** 3}.`);
  const n = size ** 3; const data = new Uint8Array(n * 4), fdata = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) { const v = clamp((vals[i * 3 + c] - min[c]) / ((max[c] - min[c]) || 1), 0, 1); fdata[i * 4 + c] = v; data[i * 4 + c] = Math.round(v * 255); } data[i * 4 + 3] = 255; fdata[i * 4 + 3] = 1; }
  return { size, data, fdata, title };
}

/* ---------- Sampling ---------- */
/** One color through a LUT with trilinear interpolation. r, g, b and the result are 0-1. */
export function sampleLUT(lut, r, g, b, out = [0, 0, 0]) {
  const n = lut.size, m = n - 1, f = lut.fdata, d = lut.data, k = f ? 1 : 1 / 255;
  const x = clamp(r, 0, 1) * m, y = clamp(g, 0, 1) * m, z = clamp(b, 0, 1) * m;
  const x0 = Math.min(m - 1, x | 0), y0 = Math.min(m - 1, y | 0), z0 = Math.min(m - 1, z | 0);
  const fx = x - x0, fy = y - y0, fz = z - z0; const src = f || d;
  const i000 = ((z0 * n + y0) * n + x0) * 4, i100 = i000 + 4, i010 = i000 + n * 4, i110 = i010 + 4;
  const i001 = i000 + n * n * 4, i101 = i001 + 4, i011 = i001 + n * 4, i111 = i011 + 4;
  for (let c = 0; c < 3; c++) {
    const a = src[i000 + c] + (src[i100 + c] - src[i000 + c]) * fx, bb = src[i010 + c] + (src[i110 + c] - src[i010 + c]) * fx;
    const cc = src[i001 + c] + (src[i101 + c] - src[i001 + c]) * fx, dd = src[i011 + c] + (src[i111 + c] - src[i011 + c]) * fx;
    const lo = a + (bb - a) * fy, hi = cc + (dd - cc) * fy; out[c] = (lo + (hi - lo) * fz) * k;
  }
  return out;
}
/** A LUT built from a color function (0-1 in, 0-1 out). */
export function lutFromFn(fn, n = 33) {
  const data = new Uint8Array(n * n * n * 4); let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++, i += 4) {
    const o = fn(r / (n - 1), g / (n - 1), b / (n - 1));
    data[i] = Math.round(clamp(o[0], 0, 1) * 255); data[i + 1] = Math.round(clamp(o[1], 0, 1) * 255); data[i + 2] = Math.round(clamp(o[2], 0, 1) * 255); data[i + 3] = 255;
  }
  return { size: n, data };
}
/** The same LUT at another size (big LUTs are stored at 33 points per side, the common size). */
export function resampleLUT(lut, n = 33) {
  if (lut.size === n) return lut; const o = [0, 0, 0];
  return lutFromFn((r, g, b) => sampleLUT(lut, r, g, b, o), n);
}

/* ---------- Storing a LUT in a document ---------- */
/** A LUT as text (base64 of 8-bit RGB) so it can live in a layer's settings. */
export function encodeLUT(lut) {
  const n = lut.size ** 3; const rgb = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) { rgb[i * 3] = lut.data[i * 4]; rgb[i * 3 + 1] = lut.data[i * 4 + 1]; rgb[i * 3 + 2] = lut.data[i * 4 + 2]; }
  let s = ''; for (let i = 0; i < rgb.length; i += 0x8000) s += String.fromCharCode.apply(null, rgb.subarray(i, i + 0x8000));
  return btoa(s);
}
const decoded = new Map();
/** The LUT stored by encodeLUT (cached, so the same text gives the same object). */
export function decodeLUT(text, size) {
  const key = size + ':' + text; let lut = decoded.get(key); if (lut) return lut;
  const bin = atob(text); const n = size ** 3; if (!(size >= 2) || bin.length < n * 3) throw new Error('This LUT is damaged.');
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { data[i * 4] = bin.charCodeAt(i * 3); data[i * 4 + 1] = bin.charCodeAt(i * 3 + 1); data[i * 4 + 2] = bin.charCodeAt(i * 3 + 2); data[i * 4 + 3] = 255; }
  lut = { size, data }; if (decoded.size > 8) decoded.delete(decoded.keys().next().value); decoded.set(key, lut); return lut;
}

/* ---------- Built-in looks ---------- */
const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** A smooth S-curve: k > 0 adds contrast, k < 0 flattens (k between -1 and 1 keeps it smooth). */
const sc = (v, k) => v + k * v * (1 - v) * (2 * v - 1);
const satK = (c, k) => { const l = luma(c[0], c[1], c[2]); return [l + (c[0] - l) * k, l + (c[1] - l) * k, l + (c[2] - l) * k]; };
const keepLuma = (c, l) => { const d = l - luma(c[0], c[1], c[2]); return [c[0] + d, c[1] + d, c[2] + d]; };
const split = (c, sh, hi) => { const L = clamp(luma(c[0], c[1], c[2]), 0, 1); const a = (1 - L) * (1 - L), b = L * L; return [c[0] + sh[0] * a + hi[0] * b, c[1] + sh[1] * a + hi[1] * b, c[2] + sh[2] * a + hi[2] * b]; };
const range = (c, lo, hi) => c.map((v) => lo + v * (hi - lo));
const vib = (c, k) => { const mx = Math.max(...c), mn = Math.min(...c); return satK(c, 1 + k * (1 - Math.min(1, (mx - mn) * 1.5))); };

export const LOOKS = [
  { id: 'film', name: 'Film print', fn: (r, g, b) => range(split(satK([sc(r, 0.5), sc(g, 0.5), sc(b, 0.5)], 0.9), [-0.02, 0, 0.035], [0.04, 0.012, -0.04]), 0.03, 0.97) },
  { id: 'teal-orange', name: 'Teal & orange', fn: (r, g, b) => { const L = luma(r, g, b); let c = split([r, g, b], [-0.1, 0.03, 0.09], [0.09, 0.01, -0.1]); c = keepLuma(c, L); c = vib(c, 0.3); return c.map((v) => sc(clamp(v, 0, 1), 0.3)); } },
  { id: 'bleach', name: 'Bleach bypass', fn: (r, g, b) => satK([r, g, b], 0.45).map((v) => sc(clamp(v, 0, 1), 0.65)) },
  { id: 'faded', name: 'Faded', fn: (r, g, b) => range(satK([r, g, b], 0.78).map((v) => sc(clamp(v, 0, 1), -0.3)), 0.075, 0.92).map((v, i) => v + [0.01, 0, -0.012][i]) },
  { id: 'golden', name: 'Golden hour', fn: (r, g, b) => split(vib([r * 1.08, g * 1.01, b * 0.84], 0.15), [0.01, 0, -0.01], [0.03, 0.02, -0.025]).map((v) => sc(clamp(v, 0, 1), 0.15)) },
  { id: 'cool', name: 'Cool steel', fn: (r, g, b) => satK([r * 0.93, g * 0.99, b * 1.07], 0.72).map((v) => sc(clamp(v, 0, 1), 0.35)) },
  { id: 'night', name: 'Day for night', fn: (r, g, b) => { const c = satK([r * 0.42, g * 0.45, b * 0.5], 0.35); const L = luma(c[0], c[1], c[2]); return [c[0] - 0.01, c[1] + 0.005, c[2] + 0.05 * Math.sqrt(Math.max(0, L))].map((v) => sc(clamp(v, 0, 1), 0.2)); } },
  { id: 'cross', name: 'Cross process', fn: (r, g, b) => vib([sc(r, 0.6), sc(g, 0.35) * 0.97 + 0.02, 0.14 + b * 0.7], 0.1) },
  { id: 'vivid', name: 'Vivid', fn: (r, g, b) => vib([r, g, b], 0.45).map((v) => sc(clamp(v, 0, 1), 0.25)) },
  { id: 'matte-bw', name: 'Matte black & white', fn: (r, g, b) => { const v = 0.08 + sc(clamp(0.36 * r + 0.5 * g + 0.14 * b, 0, 1), 0.4) * 0.86; return [v, v, v]; } },
  { id: 'old-photo', name: 'Old photo', fn: (r, g, b) => { const v = sc(clamp(luma(r, g, b), 0, 1), -0.15) * 0.82 + 0.1; return [v * 1.07 + 0.02, v * 0.96 + 0.01, v * 0.78]; } },
];
const lookCache = new Map();
/** The LUT of a built-in look (33 points per side), or null for an unknown id. */
export function lookLUT(id) {
  if (lookCache.has(id)) return lookCache.get(id);
  const look = LOOKS.find((l) => l.id === id); const lut = look ? lutFromFn(look.fn, 33) : null;
  lookCache.set(id, lut); return lut;
}
