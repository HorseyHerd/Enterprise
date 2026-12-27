// Color operations for adjustment layers (Enterprise Photo): Light & color, Curves, Levels, Hue & saturation,
// Color mixer, Color balance, Selective color, Channel mixer, Photo filter, Color lookup (3D LUTs), Black & white,
// Gradient map, Invert, Posterize and Threshold.
// One pass per adjustment layer: the picture below goes in, the adjusted picture comes out already blended
// with the layer's blend mode (alpha 1); the caller applies the layer's mask and opacity ("source-atop").
// Runs on the GPU (WebGL2) when it can, otherwise on the CPU with the same math.
import { defaultAdjust, applyAdjust, hueRGB } from './adjust.js';
import { hexToRgb } from '../core/dom.js';
import { EXTRA_BLEND_GLSL, EXTRA_BLEND_INDEX, blendXPixel } from './blendmath.js';
import { lookLUT, decodeLUT, sampleLUT } from './lut.js';

export const ADJ_KINDS = [
  { id: 'adjust', name: 'Light & color', icon: 'sun-medium', desc: 'Exposure, contrast, white balance and more' },
  { id: 'curves', name: 'Curves', icon: 'spline', desc: 'Shape the tones with a curve, per channel' },
  { id: 'levels', name: 'Levels', icon: 'chart-column', desc: 'Set the black, middle and white points' },
  { id: 'huesat', name: 'Hue & saturation', icon: 'droplet', desc: 'Shift every color, make colors stronger or weaker, or tint the picture one color' },
  { id: 'hsl', name: 'Color mixer', icon: 'palette', desc: 'Change the hue, saturation and lightness of each color' },
  { id: 'colorbalance', name: 'Color balance', icon: 'scale', desc: 'Push the shadows, midtones or highlights toward a color' },
  { id: 'selectivecolor', name: 'Selective color', icon: 'pipette', desc: 'Add or take away cyan, magenta, yellow and black in one range of colors' },
  { id: 'channelmixer', name: 'Channel mixer', icon: 'sliders-vertical', desc: 'Build each color channel from a mix of red, green and blue' },
  { id: 'photofilter', name: 'Photo filter', icon: 'aperture', desc: 'Warm or cool the picture like a colored filter on the lens' },
  { id: 'lookup', name: 'Color lookup', icon: 'box', desc: 'A film look, or a 3D LUT file (.cube) from a camera or color app' },
  { id: 'bw', name: 'Black & white', icon: 'contrast', desc: 'Black and white with control over each color' },
  { id: 'gradientmap', name: 'Gradient map', icon: 'blend', desc: 'Map dark to light onto colors' },
  { id: 'invert', name: 'Invert', icon: 'circle-dot', desc: 'Negative image' },
  { id: 'posterize', name: 'Posterize', icon: 'layers', desc: 'Fewer tones, poster style' },
  { id: 'threshold', name: 'Threshold', icon: 'eclipse', desc: 'Pure black and white' },
];
export const kindName = (k) => ADJ_KINDS.find((x) => x.id === k)?.name || 'Adjustment';

export const HSL_BANDS = [
  { id: 'red', name: 'Red', color: '#ef4444' }, { id: 'orange', name: 'Orange', color: '#f97316' }, { id: 'yellow', name: 'Yellow', color: '#eab308' },
  { id: 'green', name: 'Green', color: '#22c55e' }, { id: 'aqua', name: 'Aqua', color: '#06b6d4' }, { id: 'blue', name: 'Blue', color: '#3b82f6' },
  { id: 'purple', name: 'Purple', color: '#8b5cf6' }, { id: 'magenta', name: 'Magenta', color: '#d946ef' },
];
const HUE_CENTERS = [0, 30, 60, 120, 180, 240, 270, 300, 360];
export const BW_COLORS = ['Reds', 'Yellows', 'Greens', 'Cyans', 'Blues', 'Magentas'];
export const BW_PRESETS = [
  { id: 'default', name: 'Default', w: [40, 60, 40, 60, 20, 80] },
  { id: 'red', name: 'Red filter (dark skies)', w: [120, 110, -10, -50, -50, 120] },
  { id: 'yellow', name: 'Yellow filter', w: [100, 130, 40, 20, -20, 80] },
  { id: 'green', name: 'Green filter', w: [-40, 100, 120, 60, 10, -20] },
  { id: 'blue', name: 'Blue filter', w: [-20, 0, 20, 110, 130, 40] },
  { id: 'infrared', name: 'Infrared', w: [-40, 230, 140, -190, -40, 100] },
  { id: 'max-white', name: 'Bright', w: [100, 100, 100, 100, 100, 100] },
];
export const GRADIENT_MAPS = [
  { id: 'bw', name: 'Black to white', stops: ['#000000', '#ffffff'] },
  { id: 'duo-blue', name: 'Navy & gold', stops: ['#1b1c4a', '#ffd27a'] },
  { id: 'duo-pink', name: 'Purple & peach', stops: ['#3a0e4d', '#ffb38a'] },
  { id: 'sepia', name: 'Sepia', stops: ['#2b1a0e', '#f3e0c0'] },
  { id: 'teal', name: 'Teal & orange', stops: ['#0b3c49', '#f08a3c'] },
  { id: 'thermal', name: 'Thermal', stops: ['#120a3a', '#c2185b', '#ffe066'] },
];

/** Hue & saturation presets. */
export const HUESAT_PRESETS = [
  { id: 'sepia', name: 'Sepia', colorize: true, cHue: 35, cSat: 28 },
  { id: 'cyanotype', name: 'Cyanotype', colorize: true, cHue: 205, cSat: 40 },
  { id: 'rose', name: 'Rose tint', colorize: true, cHue: 345, cSat: 22, light: 4 },
  { id: 'old-green', name: 'Old green', colorize: true, cHue: 90, cSat: 18 },
  { id: 'muted', name: 'Muted colors', sat: -40 },
  { id: 'strong', name: 'Stronger colors', sat: 30 },
  { id: 'lighter', name: 'Lighter', light: 20 },
  { id: 'darker', name: 'Darker', light: -20 },
];
/** Photo filter colors. */
export const PHOTO_FILTERS = [
  { id: 'warm', name: 'Warm', color: '#f2a03d' }, { id: 'warm-soft', name: 'Warm, soft', color: '#f7b866' },
  { id: 'cool', name: 'Cool', color: '#3d8bff' }, { id: 'cool-soft', name: 'Cool, soft', color: '#6fb6ff' },
  { id: 'sepia', name: 'Sepia', color: '#b07c3c' }, { id: 'underwater', name: 'Underwater', color: '#13b3a6' },
  { id: 'red', name: 'Red', color: '#e8352e' }, { id: 'orange', name: 'Orange', color: '#f0802a' }, { id: 'yellow', name: 'Yellow', color: '#f5d63a' },
  { id: 'green', name: 'Green', color: '#3fbf4a' }, { id: 'cyan', name: 'Cyan', color: '#2fc4dc' }, { id: 'blue', name: 'Blue', color: '#2f57e0' },
  { id: 'violet', name: 'Violet', color: '#8b45e0' }, { id: 'magenta', name: 'Magenta', color: '#d93fd0' },
];
/** The color ranges of Selective color, in the order of its settings. */
export const SEL_COLORS = [
  { id: 'reds', name: 'Reds', color: '#ff3b30' }, { id: 'yellows', name: 'Yellows', color: '#ffd60a' }, { id: 'greens', name: 'Greens', color: '#34c759' },
  { id: 'cyans', name: 'Cyans', color: '#32d4e6' }, { id: 'blues', name: 'Blues', color: '#3570ff' }, { id: 'magentas', name: 'Magentas', color: '#e040e0' },
  { id: 'whites', name: 'Whites', color: '#ffffff' }, { id: 'neutrals', name: 'Neutrals', color: '#8a8a8a' }, { id: 'blacks', name: 'Blacks', color: '#111111' },
];
/** Channel mixer presets (rows are red, green, blue and a constant, in %). */
export const MIXER_PRESETS = [
  { id: 'swap-rb', name: 'Swap red and blue', r: [0, 0, 100, 0], g: [0, 100, 0, 0], b: [100, 0, 0, 0] },
  { id: 'warmer', name: 'Warmer', r: [108, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 90, 0] },
  { id: 'cooler', name: 'Cooler', r: [92, 0, 0, 0], g: [0, 100, 0, 0], b: [0, 0, 110, 0] },
  { id: 'autumn', name: 'Green leaves to orange', r: [100, 45, 0, 0], g: [0, 72, 0, 0], b: [0, 0, 100, 0] },
  { id: 'mono-red', name: 'Black & white, red filter', mono: true, gray: [80, 30, -10, 0] },
  { id: 'mono-green', name: 'Black & white, green filter', mono: true, gray: [20, 70, 10, 0] },
  { id: 'mono-blue', name: 'Black & white, blue filter', mono: true, gray: [10, 30, 60, 0] },
  { id: 'infrared', name: 'Infrared style', mono: true, gray: [-60, 200, -40, 0] },
];
const IDENTITY_ROWS = [[100, 0, 0, 0], [0, 100, 0, 0], [0, 0, 100, 0]];
/** The LUT a Color lookup's settings point to (a built-in look or a stored file), or null. */
export function lutOf(p = {}) {
  if (p.look === 'file') { if (!p.data || !p.size) return null; try { return decodeLUT(p.data, p.size); } catch { return null; } }
  return p.look ? lookLUT(p.look) : null;
}
const flatCurve = () => [[0, 0], [255, 255]];
const flatLevels = () => ({ inB: 0, inW: 255, gamma: 1, outB: 0, outW: 255 });
export function defaultParams(kind) {
  switch (kind) {
    case 'adjust': return defaultAdjust();
    case 'curves': return { rgb: flatCurve(), r: flatCurve(), g: flatCurve(), b: flatCurve() };
    case 'levels': return { rgb: flatLevels(), r: flatLevels(), g: flatLevels(), b: flatLevels() };
    case 'hsl': return { hue: Array(8).fill(0), sat: Array(8).fill(0), lum: Array(8).fill(0) };
    case 'bw': return { w: [...BW_PRESETS[0].w], tint: false, tintColor: '#d9b77e', tintAmt: 40 };
    case 'gradientmap': return { stops: [...GRADIENT_MAPS[0].stops], reverse: false };
    case 'posterize': return { levels: 4 };
    case 'threshold': return { level: 128 };
    case 'huesat': return { hue: 0, sat: 0, light: 0, colorize: false, cHue: 35, cSat: 25 };
    case 'colorbalance': return { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0], preserve: true };
    case 'photofilter': return { color: PHOTO_FILTERS[0].color, density: 25, preserve: true };
    case 'channelmixer': return { r: [...IDENTITY_ROWS[0]], g: [...IDENTITY_ROWS[1]], b: [...IDENTITY_ROWS[2]], mono: false, gray: [40, 40, 20, 0] };
    case 'selectivecolor': return { relative: true, v: SEL_COLORS.map(() => [0, 0, 0, 0]) };
    case 'lookup': return { look: 'film', amount: 100 };
    default: return {};
  }
}
export const CURVE_PRESETS = [
  { id: 'linear', name: 'Linear', pts: [[0, 0], [255, 255]] },
  { id: 'contrast', name: 'More contrast', pts: [[0, 0], [64, 48], [192, 208], [255, 255]] },
  { id: 'strong', name: 'Strong contrast', pts: [[0, 0], [64, 36], [192, 220], [255, 255]] },
  { id: 'soft', name: 'Less contrast', pts: [[0, 0], [64, 76], [192, 180], [255, 255]] },
  { id: 'fade', name: 'Faded film', pts: [[0, 36], [96, 104], [255, 240]] },
  { id: 'brighten', name: 'Brighten midtones', pts: [[0, 0], [128, 160], [255, 255]] },
  { id: 'darken', name: 'Darken midtones', pts: [[0, 0], [128, 100], [255, 255]] },
  { id: 'negative', name: 'Negative', pts: [[0, 255], [255, 0]] },
];

/* ---------- Lookup tables ---------- */
/** 256-entry table through the points (monotone cubic, so the curve never overshoots). Points are [x, y] in 0..255. */
/** The monotone cubic through tone-curve points (0-255): { xs, ys, m } (tangents), or null for fewer than two points. */
function curveSpline(points) {
  const p = [...(points || [])].map(([x, y]) => [Math.max(0, Math.min(255, x)), Math.max(0, Math.min(255, y))]).sort((a, b) => a[0] - b[0])
    .filter((q, i, arr) => i === 0 || q[0] > arr[i - 1][0]);
  if (p.length < 2) return { p, xs: null };
  const n = p.length, xs = p.map((q) => q[0]), ys = p.map((q) => q[1]); const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i]; const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return { p, xs, ys, m, n };
}
const hermite = (S, k, x) => { const { xs, ys, m } = S, hh = xs[k + 1] - xs[k], t = (x - xs[k]) / hh, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * hh * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * hh * m[k + 1]; };
export function curveLUT(points) {
  const S = curveSpline(points), lut = new Uint8ClampedArray(256);
  if (!S.xs) { for (let i = 0; i < 256; i++) lut[i] = S.p.length ? S.p[0][1] : i; return lut; }
  const { xs, ys, n } = S; let k = 0;
  for (let x = 0; x < 256; x++) {
    if (x <= xs[0]) { lut[x] = ys[0]; continue; } if (x >= xs[n - 1]) { lut[x] = ys[n - 1]; continue; }
    while (k < n - 2 && x > xs[k + 1]) k++;
    lut[x] = Math.round(hermite(S, k, x));
  }
  return lut;
}
/** The same curve as a function on 0-255 without rounding (for 16-bit work). */
export function curveFn(points) {
  const S = curveSpline(points);
  if (!S.xs) { const y0 = S.p.length ? S.p[0][1] : null; return (x) => (y0 == null ? x : y0); }
  const { xs, ys, n } = S;
  return (x) => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (xs[mid] <= x) lo = mid; else hi = mid; }
    return hermite(S, lo, x);
  };
}
/** Curves (master, then each channel) as a float table for the GPU: n RGBA entries in 0-1, so a steep curve stays
 * smooth in 16-bit color instead of stepping at 256 levels. */
export function curvesTableF(p = {}, n = 1024) {
  const m = curveFn(p.rgb), ch = [curveFn(p.r), curveFn(p.g), curveFn(p.b)], out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const y = m((i / (n - 1)) * 255); for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.max(0, Math.min(255, ch[c](y))) / 255; out[i * 4 + 3] = 1; }
  return out;
}
export function levelsLUT(l = flatLevels()) {
  const lut = new Uint8ClampedArray(256); const inB = l.inB ?? 0, inW = Math.max(inB + 1, l.inW ?? 255), g = Math.max(0.05, l.gamma ?? 1);
  for (let x = 0; x < 256; x++) { const v = Math.max(0, Math.min(1, (x - inB) / (inW - inB))); lut[x] = Math.round((l.outB ?? 0) + Math.pow(v, 1 / g) * ((l.outW ?? 255) - (l.outB ?? 0))); }
  return lut;
}
function gradientLUT(stops, reverse) {
  const cols = (stops?.length ? stops : ['#000000', '#ffffff']).map((c) => hexToRgb(c)); if (reverse) cols.reverse();
  const lut = new Uint8ClampedArray(256 * 4);
  for (let x = 0; x < 256; x++) {
    const t = (x / 255) * (cols.length - 1); const i = Math.min(cols.length - 2, Math.floor(t)), f = t - i; const a = cols[i], b = cols[i + 1] || a;
    for (let c = 0; c < 3; c++) lut[x * 4 + c] = Math.round(a[c] + (b[c] - a[c]) * f); lut[x * 4 + 3] = 255;
  }
  return lut;
}
/** RGBA table of 256 entries for the kinds that are tables (curves, levels, gradient map). */
export function buildLUT(adj) {
  const p = adj.params || {};
  if (adj.kind === 'gradientmap') return gradientLUT(p.stops, p.reverse);
  const out = new Uint8ClampedArray(256 * 4);
  if (adj.kind === 'curves') {
    const m = curveLUT(p.rgb), ch = [curveLUT(p.r), curveLUT(p.g), curveLUT(p.b)];
    for (let x = 0; x < 256; x++) { for (let c = 0; c < 3; c++) out[x * 4 + c] = ch[c][m[x]]; out[x * 4 + 3] = 255; }
  } else if (adj.kind === 'levels') {
    const m = levelsLUT(p.rgb), ch = [levelsLUT(p.r), levelsLUT(p.g), levelsLUT(p.b)];
    for (let x = 0; x < 256; x++) { for (let c = 0; c < 3; c++) out[x * 4 + c] = ch[c][m[x]]; out[x * 4 + 3] = 255; }
  } else for (let x = 0; x < 256; x++) { out[x * 4] = out[x * 4 + 1] = out[x * 4 + 2] = x; out[x * 4 + 3] = 255; }
  return out;
}
export const isTableKind = (k) => k === 'curves' || k === 'levels' || k === 'gradientmap';
const KIND_INDEX = { adjust: 0, curves: 1, levels: 1, hsl: 2, bw: 3, gradientmap: 4, invert: 5, posterize: 6, threshold: 7, huesat: 8, colorbalance: 9, photofilter: 10, channelmixer: 11, selectivecolor: 12, lookup: 13 };
const nums = (a, n, d) => Array.from({ length: n }, (_, i) => +(a?.[i] ?? d?.[i] ?? 0) || 0);
/** The settings of the newer kinds as the numbers the GPU and CPU code use (one place, so both agree). */
function prepOps(adj) {
  const p = adj.params || {};
  switch (adj.kind) {
    case 'huesat': return { hs: [p.hue || 0, (p.sat || 0) / 100, (p.light || 0) / 100], col: [p.cHue ?? 35, (p.cSat ?? 25) / 100], colorize: !!p.colorize };
    case 'colorbalance': return { S: nums(p.shadows, 3).map((v) => v / 100), M: nums(p.midtones, 3).map((v) => v / 100), H: nums(p.highlights, 3).map((v) => v / 100), preserve: p.preserve !== false };
    case 'photofilter': return { f: hexToRgb(p.color || PHOTO_FILTERS[0].color).map((v) => v / 255), d: (p.density ?? 25) / 100, preserve: p.preserve !== false };
    case 'channelmixer': return { rows: [0, 1, 2].map((i) => nums(p.mono ? p.gray : p['rgb'[i]], 4, p.mono ? [40, 40, 20, 0] : IDENTITY_ROWS[i]).map((v) => v / 100)) };
    case 'selectivecolor': return { v: SEL_COLORS.flatMap((_, i) => nums(p.v?.[i], 4).map((x) => x / 100)), rel: p.relative !== false };
    case 'lookup': return { lut: lutOf(p), amt: (p.amount ?? 100) / 100 };
    default: return null;
  }
}
const BLEND_INDEX = { 'source-over': 0, multiply: 1, screen: 2, overlay: 3, darken: 4, lighten: 5, 'color-dodge': 6, 'color-burn': 7, 'hard-light': 8, 'soft-light': 9, difference: 10, exclusion: 11, hue: 12, saturation: 13, color: 14, luminosity: 15, ...Object.fromEntries(Object.entries(EXTRA_BLEND_INDEX).map(([k, v]) => [k, v ? 20 + v : 0])) };

/* ---------- GPU ---------- */
/** GLSL: RGB ↔ HSL. Shared with Enterprise Video's color tools. */
export const HSL_GLSL = `
vec3 rgb2hsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); float l = (mx + mn) * 0.5; float d = mx - mn;
  if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn); float h;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0); else if (mx == c.g) h = (c.b - c.r) / d + 2.0; else h = (c.r - c.g) / d + 4.0;
  return vec3(h * 60.0, s, l);
}
float hue2rgb(float p, float q, float t) { t = fract(t); if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t; if (t < 0.5) return q; if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0; return p; }
vec3 hsl2rgb(vec3 h) { if (h.y <= 0.0) return vec3(h.z); float q = h.z < 0.5 ? h.z * (1.0 + h.y) : h.z + h.y - h.z * h.y; float p = 2.0 * h.z - q; float t = h.x / 360.0; return vec3(hue2rgb(p, q, t + 1.0 / 3.0), hue2rgb(p, q, t), hue2rgb(p, q, t - 1.0 / 3.0)); }
`;
/** GLSL: the 8-band color mixer (needs sm(), HSL_GLSL and uniforms hH, hS, hL). Shared with Enterprise Video. */
export const MIXER_GLSL = `
const float HC[9] = float[](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 270.0, 300.0, 360.0);
vec3 mixer(vec3 c) {
  vec3 hsl = rgb2hsl(c); if (hsl.y < 1e-4) return c;
  float h = hsl.x; int i = 0; for (int k = 0; k < 8; k++) if (h >= HC[k]) i = k;
  float t = (h - HC[i]) / (HC[i + 1] - HC[i]); t = t * t * (3.0 - 2.0 * t); int j = i == 7 ? 0 : i + 1;
  float dh = mix(hH[i], hH[j], t), ds = mix(hS[i], hS[j], t), dl = mix(hL[i], hL[j], t);
  float w = sm(0.0, 0.25, hsl.y) * sm(0.0, 0.08, min(hsl.z, 1.0 - hsl.z));
  hsl.x = mod(h + dh * 0.3 * w + 360.0, 360.0);
  hsl.y = clamp(hsl.y * (1.0 + ds / 100.0 * w), 0.0, 1.0);
  float k = dl / 100.0 * 0.6 * w; hsl.z = clamp(hsl.z + k * (k > 0.0 ? 1.0 - hsl.z : hsl.z), 0.0, 1.0);
  return hsl2rgb(hsl);
}
`;
const VS = `#version 300 es
in vec2 a; out vec2 uv;
void main() { uv = a; gl_Position = vec4(a.x * 2.0 - 1.0, 1.0 - a.y * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D u_src; uniform sampler2D u_lut; uniform vec2 res; uniform int kind; uniform int blendMode;
uniform float exposure, contrast, highlights, shadows, whites, blacks, temperature, tint, vibrance, saturation, hue, fade, vignette, grain, clarity, sharpen, clarR;
uniform vec3 sTint, hTint; uniform float sAmt, hAmt;
uniform float hH[8]; uniform float hS[8]; uniform float hL[8];
uniform float bw[6]; uniform vec3 bwTint; uniform float bwTintAmt; uniform float posterN; uniform float threshV;
uniform vec3 hsA; uniform vec2 hsCol; uniform int hsColorize;
uniform vec3 cbS, cbM, cbH; uniform int cbPreserve;
uniform vec3 pfColor; uniform float pfDensity; uniform int pfPreserve;
uniform vec4 cmR, cmG, cmB;
uniform vec4 sc[9]; uniform int scRel;
uniform highp sampler3D u_lut3; uniform float lutN, lutAmt;
float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
float sm(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float lumB(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c) { float l = lumB(c); float n = min(c.r, min(c.g, c.b)); float x = max(c.r, max(c.g, c.b)); if (n < 0.0) c = l + (c - l) * l / max(1e-6, l - n); if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(1e-6, x - l); return c; }
vec3 setLum(vec3 c, float l) { return clipColor(c + (l - lumB(c))); }
float satB(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s) { float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); if (mx <= mn) return vec3(0.0); return (c - mn) * s / (mx - mn); }
float softD(float b) { return b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b); }
${EXTRA_BLEND_GLSL}
vec3 blendf(vec3 b, vec3 s) {
  if (blendMode >= 20) return blendX(blendMode - 20, b, s);
  if (blendMode == 1) return b * s;
  if (blendMode == 2) return b + s - b * s;
  if (blendMode == 3) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
  if (blendMode == 4) return min(b, s);
  if (blendMode == 5) return max(b, s);
  if (blendMode == 6) { vec3 r; for (int i = 0; i < 3; i++) r[i] = b[i] <= 0.0 ? 0.0 : (s[i] >= 1.0 ? 1.0 : min(1.0, b[i] / (1.0 - s[i]))); return r; }
  if (blendMode == 7) { vec3 r; for (int i = 0; i < 3; i++) r[i] = b[i] >= 1.0 ? 1.0 : (s[i] <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b[i]) / s[i])); return r; }
  if (blendMode == 8) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s));
  if (blendMode == 9) { vec3 r; for (int i = 0; i < 3; i++) r[i] = s[i] <= 0.5 ? b[i] - (1.0 - 2.0 * s[i]) * b[i] * (1.0 - b[i]) : b[i] + (2.0 * s[i] - 1.0) * (softD(b[i]) - b[i]); return r; }
  if (blendMode == 10) return abs(b - s);
  if (blendMode == 11) return b + s - 2.0 * b * s;
  if (blendMode == 12) return setLum(setSat(s, satB(b)), lumB(b));
  if (blendMode == 13) return setLum(setSat(b, satB(s)), lumB(b));
  if (blendMode == 14) return setLum(s, lumB(b));
  if (blendMode == 15) return setLum(b, lumB(s));
  return s;
}
${HSL_GLSL}${MIXER_GLSL}vec3 bwf(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); float md = c.r + c.g + c.b - mx - mn; float wp, ws;
  if (mx == c.r) { wp = bw[0]; ws = c.g >= c.b ? bw[1] : bw[5]; }
  else if (mx == c.g) { wp = bw[2]; ws = c.r >= c.b ? bw[1] : bw[3]; }
  else { wp = bw[4]; ws = c.g >= c.r ? bw[3] : bw[5]; }
  float g = clamp(mn + (md - mn) * ws + (mx - md) * wp, 0.0, 1.0);
  vec3 r = vec3(g); if (bwTintAmt > 0.0) r = mix(r, setLum(bwTint, g), bwTintAmt); return r;
}
float lightAdj(float l, float k) { return k >= 0.0 ? l + (1.0 - l) * k : l * (1.0 + k); }
vec3 huesatf(vec3 c) {
  if (hsColorize == 1) return hsl2rgb(vec3(hsCol.x, hsCol.y, clamp(lightAdj(dot(c, vec3(0.2126, 0.7152, 0.0722)), hsA.z), 0.0, 1.0)));
  vec3 q = rgb2hsl(c);
  q.x = mod(q.x + hsA.x + 360.0, 360.0); q.y = clamp(q.y * (1.0 + hsA.y), 0.0, 1.0); q.z = clamp(lightAdj(q.z, hsA.z), 0.0, 1.0);
  return hsl2rgb(q);
}
vec3 colbalf(vec3 c) {
  float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float ws = 1.0 - sm(0.0, 0.55, L), wh = sm(0.45, 1.0, L), wm = sm(0.0, 0.5, L) * (1.0 - sm(0.5, 1.0, L));
  vec3 a = c + (cbS * ws + cbM * wm + cbH * wh) * 0.3;
  return cbPreserve == 1 ? setLum(a, lumB(c)) : a;
}
vec3 photofilterf(vec3 c) { vec3 a = mix(c, c * pfColor, pfDensity); return pfPreserve == 1 ? setLum(a, lumB(c)) : a; }
vec3 chmixf(vec3 c) { vec4 v = vec4(c, 1.0); return vec3(dot(v, cmR), dot(v, cmG), dot(v, cmB)); }
vec3 selcolf(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), md = c.r + c.g + c.b - mx - mn;
  float w[9];
  w[0] = c.r >= mx ? mx - md : 0.0; w[1] = c.b <= mn ? md - mn : 0.0; w[2] = c.g >= mx ? mx - md : 0.0;
  w[3] = c.r <= mn ? md - mn : 0.0; w[4] = c.b >= mx ? mx - md : 0.0; w[5] = c.g <= mn ? md - mn : 0.0;
  w[6] = max(0.0, mn - 0.5) * 2.0; w[7] = clamp(1.0 - abs(mx - 0.5) - abs(mn - 0.5), 0.0, 1.0); w[8] = max(0.0, 0.5 - mx) * 2.0;
  vec4 ink = vec4(mx > 1e-5 ? (mx - c) / mx : vec3(0.0), 1.0 - mx); vec4 acc = vec4(0.0);
  for (int k = 0; k < 9; k++) acc += w[k] * (scRel == 1 ? sc[k] * ink : sc[k]);
  ink = clamp(ink + acc, 0.0, 1.0);
  return (1.0 - ink.rgb) * (1.0 - ink.a);
}
vec3 lookupf(vec3 c) { vec3 s = (clamp(c, 0.0, 1.0) * (lutN - 1.0) + 0.5) / lutN; return mix(c, texture(u_lut3, s).rgb, lutAmt); }
vec3 adjustf(vec3 col) {
  if (clarity != 0.0 || sharpen != 0.0) {
    vec2 px = 1.0 / res; vec3 b1 = vec3(0.0); float st = clarR / 3.0;
    for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) b1 += texture(u_src, uv + vec2(float(i), float(j)) * px * st).rgb;
    b1 /= 49.0;
    vec3 b2 = (texture(u_src, uv + vec2(px.x, 0.0)).rgb + texture(u_src, uv - vec2(px.x, 0.0)).rgb + texture(u_src, uv + vec2(0.0, px.y)).rgb + texture(u_src, uv - vec2(0.0, px.y)).rgb) * 0.25;
    float L0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col += (col - b1) * clarity / 100.0 * 1.4 * (1.0 - abs(L0 - 0.5) * 1.2) + (col - b2) * sharpen / 45.0;
  }
  col *= exp2(exposure);
  col.r *= 1.0 + temperature / 100.0 * 0.18; col.b *= 1.0 - temperature / 100.0 * 0.18; col.g *= 1.0 - tint / 100.0 * 0.14;
  float bp = -blacks / 100.0 * 0.1; float wp = 1.0 - whites / 100.0 * 0.12; col = (col - bp) / (wp - bp);
  float L = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float L2 = L + shadows / 100.0 * 0.38 * sm(0.6, 0.0, L) * (1.0 - L) + highlights / 100.0 * 0.38 * sm(0.35, 1.0, L) * L;
  col = L > 1e-4 ? col * (L2 / L) : col + L2; L = L2;
  float k = contrast / 100.0; float cK = k >= 0.0 ? 1.0 + k * 1.2 : 1.0 + k * 0.85; if (k != 0.0) { col = (col - 0.5) * cK + 0.5; L = dot(col, vec3(0.2126, 0.7152, 0.0722)); }
  float mx = max(col.r, max(col.g, col.b)), mn = min(col.r, min(col.g, col.b));
  float vib = vibrance / 100.0; float f = 1.0 + saturation / 100.0 + vib * (1.0 - min(1.0, (mx - mn) * 1.6)) * (vib > 0.0 ? 1.1 : 1.0); col = L + (col - L) * f;
  if (hue != 0.0) { float a = radians(hue); float Y = dot(col, vec3(0.299, 0.587, 0.114)); float I = dot(col, vec3(0.596, -0.274, -0.322)); float Q = dot(col, vec3(0.211, -0.523, 0.312)); float I2 = I * cos(a) - Q * sin(a); float Q2 = I * sin(a) + Q * cos(a); col = vec3(Y + 0.956 * I2 + 0.621 * Q2, Y - 0.272 * I2 - 0.647 * Q2, Y - 1.106 * I2 + 1.703 * Q2); }
  col += (sTint - 0.5) * sAmt * (1.0 - L) * (1.0 - L) + (hTint - 0.5) * hAmt * L * L;
  float fd = fade / 100.0; col = col * (1.0 - fd * 0.22) + vec3(fd * 0.1, fd * 0.1, fd * 0.11);
  if (vignette != 0.0) { float d = length((uv - 0.5) * res) / length(res * 0.5); float v = sm(0.35, 1.05, d) * vignette / 100.0; col *= 1.0 - v * 0.75; if (v < 0.0) col -= v * 0.2; }
  if (grain > 0.0) { float n = rand(uv * res) - 0.5; col += n * grain / 100.0 * 0.14 * (1.2 - abs(L - 0.5)); }
  return col;
}
vec3 lutAt(float v) { return texture(u_lut, vec2((clamp(v, 0.0, 1.0) * 255.0 + 0.5) / 256.0, 0.5)).rgb; }
void main() {
  vec3 c = texture(u_src, uv).rgb; vec3 a;
  if (kind == 0) a = adjustf(c);
  else if (kind == 1) a = vec3(lutAt(c.r).r, lutAt(c.g).g, lutAt(c.b).b);
  else if (kind == 2) a = mixer(c);
  else if (kind == 3) a = bwf(c);
  else if (kind == 4) a = lutAt(dot(c, vec3(0.2126, 0.7152, 0.0722)));
  else if (kind == 5) a = 1.0 - c;
  else if (kind == 6) a = min(floor(c * posterN + 0.002) / (posterN - 1.0), 1.0); // small nudge so exact steps round the same on every GPU
  else if (kind == 7) a = vec3(step(threshV, dot(c, vec3(0.2126, 0.7152, 0.0722))));
  else if (kind == 8) a = huesatf(c);
  else if (kind == 9) a = colbalf(c);
  else if (kind == 10) a = photofilterf(c);
  else if (kind == 11) a = chmixf(c);
  else if (kind == 12) a = selcolf(c);
  else if (kind == 13) a = lookupf(c);
  else a = c;
  o = vec4(clamp(blendf(c, clamp(a, 0.0, 1.0)), 0.0, 1.0), 1.0);
}`;

class GpuOps {
  constructor() {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, depth: false, stencil: false });
    if (!gl) throw new Error('no webgl2');
    this.canvas = canvas; this.gl = gl; this.lost = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS)); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.prog = p; gl.useProgram(p); this.loc = {};
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = (filter) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
    this.src = tex(gl.LINEAR); this.lut = tex(gl.NEAREST);
    gl.uniform1i(this.u('u_src'), 0); gl.uniform1i(this.u('u_lut'), 1);
    // The 3D LUT of Color lookup layers (unit 2), uploaded again only when the LUT changes.
    this.lut3 = gl.createTexture(); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, this.lut3);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 255, 255, 0, 255, 0, 0, 255, 255, 255, 0, 255, 255, 0, 255, 255, 255, 255, 255, 255, 255]));
    gl.uniform1i(this.u('u_lut3'), 2); gl.activeTexture(gl.TEXTURE0); this.lut3Of = null;
    this.max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
  }
  u(n) { if (!(n in this.loc)) this.loc[n] = this.gl.getUniformLocation(this.prog, n); return this.loc[n]; }
  f(n, v) { const l = this.u(n); if (l) this.gl.uniform1f(l, v); }
  /** Returns this.canvas holding the result, or null if the picture is too big for the graphics chip. */
  run(below, adj, blend) {
    const gl = this.gl, w = below.width, h = below.height; if (w > this.max || h > this.max) return null;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, below);
    const p = adj.params || {};
    gl.uniform1i(this.u('kind'), KIND_INDEX[adj.kind] ?? -1); gl.uniform1i(this.u('blendMode'), BLEND_INDEX[blend] ?? 0); gl.uniform2f(this.u('res'), w, h);
    if (isTableKind(adj.kind)) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.lut); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(buildLUT(adj).buffer)); }
    if (adj.kind === 'adjust') {
      const P = { ...defaultAdjust(), ...p };
      for (const k of ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation', 'hue', 'fade', 'vignette', 'grain', 'clarity', 'sharpen']) this.f(k, P[k] || 0);
      this.f('clarR', Math.max(2, Math.min(w, h) * 0.012));
      const s = hueRGB(P.shadowTint), hi = hueRGB(P.highlightTint);
      gl.uniform3f(this.u('sTint'), ...s); gl.uniform3f(this.u('hTint'), ...hi); this.f('sAmt', P.shadowAmt / 100 * 0.35); this.f('hAmt', P.highlightAmt / 100 * 0.35);
    } else if (adj.kind === 'hsl') {
      gl.uniform1fv(this.u('hH'), new Float32Array(p.hue || Array(8).fill(0))); gl.uniform1fv(this.u('hS'), new Float32Array(p.sat || Array(8).fill(0))); gl.uniform1fv(this.u('hL'), new Float32Array(p.lum || Array(8).fill(0)));
    } else if (adj.kind === 'bw') {
      gl.uniform1fv(this.u('bw'), new Float32Array((p.w || BW_PRESETS[0].w).map((v) => v / 100)));
      const [r, g, b] = hexToRgb(p.tintColor || '#d9b77e'); gl.uniform3f(this.u('bwTint'), r / 255, g / 255, b / 255); this.f('bwTintAmt', p.tint ? (p.tintAmt ?? 40) / 100 : 0);
    } else if (adj.kind === 'posterize') this.f('posterN', Math.max(2, p.levels || 4));
    else if (adj.kind === 'threshold') this.f('threshV', (p.level ?? 128) / 255);
    else this.newKinds(adj);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    return this.canvas;
  }
}
GpuOps.prototype.newKinds = function (adj) {
  const gl = this.gl, q = prepOps(adj); if (!q) return; const i1 = (n, v) => gl.uniform1i(this.u(n), v ? 1 : 0);
  if (adj.kind === 'huesat') { gl.uniform3f(this.u('hsA'), ...q.hs); gl.uniform2f(this.u('hsCol'), ...q.col); i1('hsColorize', q.colorize); }
  else if (adj.kind === 'colorbalance') { gl.uniform3f(this.u('cbS'), ...q.S); gl.uniform3f(this.u('cbM'), ...q.M); gl.uniform3f(this.u('cbH'), ...q.H); i1('cbPreserve', q.preserve); }
  else if (adj.kind === 'photofilter') { gl.uniform3f(this.u('pfColor'), ...q.f); this.f('pfDensity', q.d); i1('pfPreserve', q.preserve); }
  else if (adj.kind === 'channelmixer') { gl.uniform4f(this.u('cmR'), ...q.rows[0]); gl.uniform4f(this.u('cmG'), ...q.rows[1]); gl.uniform4f(this.u('cmB'), ...q.rows[2]); }
  else if (adj.kind === 'selectivecolor') { gl.uniform4fv(this.u('sc'), new Float32Array(q.v)); i1('scRel', q.rel); }
  else if (adj.kind === 'lookup') {
    const lut = q.lut;
    if (lut && lut !== this.lut3Of) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, this.lut3); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data); gl.activeTexture(gl.TEXTURE0); this.lut3Of = lut; }
    this.f('lutN', lut ? lut.size : 2); this.f('lutAmt', lut ? q.amt : 0);
  }
};
let gpu, gpuFailed = false;
function getGpu() {
  if (gpuFailed) return null;
  if (gpu && !gpu.lost) return gpu;
  try { gpu = new GpuOps(); return gpu; } catch (e) { console.warn('Adjustment layers will use the CPU:', e.message); gpuFailed = true; return null; }
}

/* ---------- CPU (same math) ---------- */
const lumB = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
function clipColor(c) { const l = lumB(c[0], c[1], c[2]); const n = Math.min(c[0], c[1], c[2]), x = Math.max(c[0], c[1], c[2]); if (n < 0) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * l / Math.max(1e-6, l - n); if (x > 1) for (let i = 0; i < 3; i++) c[i] = l + (c[i] - l) * (1 - l) / Math.max(1e-6, x - l); return c; }
function setLum(c, l) { const d = l - lumB(c[0], c[1], c[2]); return clipColor([c[0] + d, c[1] + d, c[2] + d]); }
const satB = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
function setSat(c, s) { const mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]); if (mx <= mn) return [0, 0, 0]; return c.map((v) => ((v - mn) * s) / (mx - mn)); }
const softD = (b) => (b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b));
function blendPx(b, s, m) {
  if (m >= 20) return blendXPixel(m - 20, b, s);
  const per = (f) => [f(b[0], s[0]), f(b[1], s[1]), f(b[2], s[2])];
  switch (m) {
    case 1: return per((x, y) => x * y);
    case 2: return per((x, y) => x + y - x * y);
    case 3: return per((x, y) => (x < 0.5 ? 2 * x * y : 1 - 2 * (1 - x) * (1 - y)));
    case 4: return per(Math.min);
    case 5: return per(Math.max);
    case 6: return per((x, y) => (x <= 0 ? 0 : y >= 1 ? 1 : Math.min(1, x / (1 - y))));
    case 7: return per((x, y) => (x >= 1 ? 1 : y <= 0 ? 0 : 1 - Math.min(1, (1 - x) / y)));
    case 8: return per((x, y) => (y < 0.5 ? 2 * x * y : 1 - 2 * (1 - x) * (1 - y)));
    case 9: return per((x, y) => (y <= 0.5 ? x - (1 - 2 * y) * x * (1 - x) : x + (2 * y - 1) * (softD(x) - x)));
    case 10: return per((x, y) => Math.abs(x - y));
    case 11: return per((x, y) => x + y - 2 * x * y);
    case 12: return setLum(setSat(s, satB(b)), lumB(...b));
    case 13: return setLum(setSat(b, satB(s)), lumB(...b));
    case 14: return setLum(s, lumB(...b));
    case 15: return setLum(b, lumB(...s));
    default: return s;
  }
}
function rgb2hsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (d < 1e-5) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); let h;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0); else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  return [h * 60, s, l];
}
function hue2rgb(p, q, t) { t -= Math.floor(t); if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 0.5) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; }
function hsl2rgb(h, s, l) { if (s <= 0) return [l, l, l]; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, t = h / 360; return [hue2rgb(p, q, t + 1 / 3), hue2rgb(p, q, t), hue2rgb(p, q, t - 1 / 3)]; }
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function mixerPx(r, g, b, p) {
  let [h, s, l] = rgb2hsl(r, g, b); if (s < 1e-4) return [r, g, b];
  let i = 0; for (let k = 0; k < 8; k++) if (h >= HUE_CENTERS[k]) i = k;
  let t = (h - HUE_CENTERS[i]) / (HUE_CENTERS[i + 1] - HUE_CENTERS[i]); t = t * t * (3 - 2 * t); const j = i === 7 ? 0 : i + 1;
  const mixv = (arr) => (arr[i] || 0) + ((arr[j] || 0) - (arr[i] || 0)) * t;
  const w = sm(0, 0.25, s) * sm(0, 0.08, Math.min(l, 1 - l));
  h = (((h + mixv(p.hue) * 0.3 * w) % 360) + 360) % 360; s = Math.min(1, Math.max(0, s * (1 + (mixv(p.sat) / 100) * w)));
  const k = (mixv(p.lum) / 100) * 0.6 * w; l = Math.min(1, Math.max(0, l + k * (k > 0 ? 1 - l : l)));
  return hsl2rgb(h, s, l);
}
function bwPx(r, g, b, W, tint, tintAmt) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), md = r + g + b - mx - mn; let wp, ws;
  if (mx === r) { wp = W[0]; ws = g >= b ? W[1] : W[5]; } else if (mx === g) { wp = W[2]; ws = r >= b ? W[1] : W[3]; } else { wp = W[4]; ws = g >= r ? W[3] : W[5]; }
  const v = Math.min(1, Math.max(0, mn + (md - mn) * ws + (mx - md) * wp));
  if (!tintAmt) return [v, v, v];
  const t = setLum(tint, v); return [v + (t[0] - v) * tintAmt, v + (t[1] - v) * tintAmt, v + (t[2] - v) * tintAmt];
}
const c01 = (v) => Math.min(1, Math.max(0, v));
const lightAdj = (l, k) => (k >= 0 ? l + (1 - l) * k : l * (1 + k));
function huesatPx(r, g, b, q) {
  if (q.colorize) return hsl2rgb(q.col[0], q.col[1], c01(lightAdj(0.2126 * r + 0.7152 * g + 0.0722 * b, q.hs[2])));
  let [h, s, l] = rgb2hsl(r, g, b);
  h = (((h + q.hs[0] + 360) % 360) + 360) % 360; s = c01(s * (1 + q.hs[1])); l = c01(lightAdj(l, q.hs[2]));
  return hsl2rgb(h, s, l);
}
function colbalPx(r, g, b, q) {
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const ws = 1 - sm(0, 0.55, L), wh = sm(0.45, 1, L), wm = sm(0, 0.5, L) * (1 - sm(0.5, 1, L));
  const a = [r + (q.S[0] * ws + q.M[0] * wm + q.H[0] * wh) * 0.3, g + (q.S[1] * ws + q.M[1] * wm + q.H[1] * wh) * 0.3, b + (q.S[2] * ws + q.M[2] * wm + q.H[2] * wh) * 0.3];
  return q.preserve ? setLum(a, lumB(r, g, b)) : a;
}
function photofilterPx(r, g, b, q) {
  const a = [r + (r * q.f[0] - r) * q.d, g + (g * q.f[1] - g) * q.d, b + (b * q.f[2] - b) * q.d];
  return q.preserve ? setLum(a, lumB(r, g, b)) : a;
}
function selcolPx(r, g, b, q) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), md = r + g + b - mx - mn;
  const w = [r >= mx ? mx - md : 0, b <= mn ? md - mn : 0, g >= mx ? mx - md : 0, r <= mn ? md - mn : 0, b >= mx ? mx - md : 0, g <= mn ? md - mn : 0,
    Math.max(0, mn - 0.5) * 2, c01(1 - Math.abs(mx - 0.5) - Math.abs(mn - 0.5)), Math.max(0, 0.5 - mx) * 2];
  const ink = mx > 1e-5 ? [(mx - r) / mx, (mx - g) / mx, (mx - b) / mx, 1 - mx] : [0, 0, 0, 1 - mx]; const acc = [0, 0, 0, 0];
  for (let k = 0; k < 9; k++) { if (!w[k]) continue; for (let i = 0; i < 4; i++) { const sv = q.v[k * 4 + i]; acc[i] += w[k] * (q.rel ? sv * ink[i] : sv); } }
  const o = ink.map((v, i) => c01(v + acc[i]));
  return [(1 - o[0]) * (1 - o[3]), (1 - o[1]) * (1 - o[3]), (1 - o[2]) * (1 - o[3])];
}
/** CPU version: ImageData in, ImageData out (alpha 255). */
export function applyOpsCPU(img, adj, blend = 'source-over') {
  const { width: w, height: h, data: s } = img; const out = new ImageData(w, h); const d = out.data; const n = w * h; const p = adj.params || {};
  const m = BLEND_INDEX[blend] ?? 0; const k = adj.kind;
  const adjusted = k === 'adjust' ? applyAdjust(img, p).data : null;
  const lut = isTableKind(k) ? buildLUT(adj) : null;
  const W = k === 'bw' ? (p.w || BW_PRESETS[0].w).map((v) => v / 100) : null; const tint = k === 'bw' ? hexToRgb(p.tintColor || '#d9b77e').map((v) => v / 255) : null; const tintAmt = k === 'bw' && p.tint ? (p.tintAmt ?? 40) / 100 : 0;
  const N = Math.max(2, p.levels || 4), T = (p.level ?? 128) / 255;
  const q = prepOps(adj); const R = q?.rows; const lut3 = q?.lut; const tmp = [0, 0, 0];
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = s[j] / 255, g = s[j + 1] / 255, b = s[j + 2] / 255; let a;
    if (k === 'adjust') a = [adjusted[j] / 255, adjusted[j + 1] / 255, adjusted[j + 2] / 255];
    else if (k === 'curves' || k === 'levels') a = [lut[s[j] * 4] / 255, lut[s[j + 1] * 4 + 1] / 255, lut[s[j + 2] * 4 + 2] / 255];
    else if (k === 'gradientmap') { const L = Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * 255) * 4; a = [lut[L] / 255, lut[L + 1] / 255, lut[L + 2] / 255]; }
    else if (k === 'hsl') a = mixerPx(r, g, b, p);
    else if (k === 'bw') a = bwPx(r, g, b, W, tint, tintAmt);
    else if (k === 'invert') a = [1 - r, 1 - g, 1 - b];
    else if (k === 'posterize') a = [r, g, b].map((v) => Math.min(1, Math.floor(v * N + 0.002) / (N - 1)));
    else if (k === 'threshold') { const v = 0.2126 * r + 0.7152 * g + 0.0722 * b >= T ? 1 : 0; a = [v, v, v]; }
    else if (k === 'huesat') a = huesatPx(r, g, b, q);
    else if (k === 'colorbalance') a = colbalPx(r, g, b, q);
    else if (k === 'photofilter') a = photofilterPx(r, g, b, q);
    else if (k === 'channelmixer') a = [R[0][0] * r + R[0][1] * g + R[0][2] * b + R[0][3], R[1][0] * r + R[1][1] * g + R[1][2] * b + R[1][3], R[2][0] * r + R[2][1] * g + R[2][2] * b + R[2][3]];
    else if (k === 'selectivecolor') a = selcolPx(r, g, b, q);
    else if (k === 'lookup') { if (lut3) { sampleLUT(lut3, r, g, b, tmp); a = [r + (tmp[0] - r) * q.amt, g + (tmp[1] - g) * q.amt, b + (tmp[2] - b) * q.amt]; } else a = [r, g, b]; }
    else a = [r, g, b];
    a = a.map((v) => Math.min(1, Math.max(0, v)));
    const o = m ? blendPx([r, g, b], a, m) : a;
    d[j] = o[0] * 255; d[j + 1] = o[1] * 255; d[j + 2] = o[2] * 255; d[j + 3] = 255;
  }
  return out;
}

/**
 * The picture below with the adjustment applied and blended (alpha 1). Returns a canvas that may be reused by the
 * next call, so draw it right away. `below` is a canvas.
 */
export function renderAdjustment(below, adj, blend = 'source-over') {
  const g = getGpu();
  if (g) { try { const c = g.run(below, adj, blend); if (c) return c; } catch (e) { console.warn('GPU adjustment failed, using the CPU:', e); } }
  const w = below.width, h = below.height;
  const img = below.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  const c = cpuCanvas(w, h); c.getContext('2d').putImageData(applyOpsCPU(img, adj, blend), 0, 0); return c;
}
let cpuC = null;
function cpuCanvas(w, h) { if (!cpuC) cpuC = document.createElement('canvas'); if (cpuC.width !== w || cpuC.height !== h) { cpuC.width = w; cpuC.height = h; } return cpuC; }
export const gpuAvailable = () => !!getGpu();

/* ---------- Histogram ---------- */
/** Counts per channel (and luminance) of a canvas, on a copy at most `max` pixels across. Transparent pixels are skipped. */
export function histogram(src, max = 512) {
  const s = Math.min(1, max / Math.max(src.width, src.height)); const w = Math.max(1, Math.round(src.width * s)), h = Math.max(1, Math.round(src.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data; const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256); let count = 0;
  for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; r[d[i]]++; g[d[i + 1]]++; b[d[i + 2]]++; l[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++; count++; }
  return { r, g, b, l, count };
}
/** Black and white points at the given share of clipped pixels (0.005 = 0.5%). */
export function histPercentiles(hist, ch = 'l', clip = 0.005) {
  const H = hist[ch]; const n = hist.count || 1; let acc = 0, lo = 0, hi = 255;
  for (let i = 0; i < 256; i++) { acc += H[i]; if (acc > n * clip) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += H[i]; if (acc > n * clip) { hi = i; break; } }
  return { lo, hi: Math.max(hi, lo + 1) };
}
/** Levels that stretch each channel to the full range (removes color casts too). */
export function autoLevels(hist) {
  const p = defaultParams('levels');
  for (const ch of ['r', 'g', 'b']) { const { lo, hi } = histPercentiles(hist, ch); p[ch] = { ...p[ch], inB: lo, inW: hi }; }
  return p;
}
/** Is this adjustment doing nothing (so it can be skipped)? */
export function isIdentity(adj) {
  const p = adj.params || {};
  switch (adj.kind) {
    case 'adjust': return Object.entries(defaultAdjust()).every(([k, v]) => (k === 'shadowTint' || k === 'highlightTint') ? true : (p[k] ?? v) === v);
    case 'curves': { const l = buildLUT(adj); for (let x = 0; x < 256; x++) if (l[x * 4] !== x || l[x * 4 + 1] !== x || l[x * 4 + 2] !== x) return false; return true; }
    case 'levels': { const l = buildLUT(adj); for (let x = 0; x < 256; x++) if (l[x * 4] !== x || l[x * 4 + 1] !== x || l[x * 4 + 2] !== x) return false; return true; }
    case 'hsl': return ['hue', 'sat', 'lum'].every((k) => (p[k] || []).every((v) => !v));
    case 'huesat': return !p.colorize && !p.hue && !p.sat && !p.light;
    case 'colorbalance': return ['shadows', 'midtones', 'highlights'].every((k) => (p[k] || []).every((v) => !v));
    case 'photofilter': return !(p.density ?? 25);
    case 'channelmixer': return !p.mono && ['r', 'g', 'b'].every((k, i) => IDENTITY_ROWS[i].every((v, j) => (p[k]?.[j] ?? v) === v));
    case 'selectivecolor': return (p.v || []).every((row) => (row || []).every((v) => !v));
    case 'lookup': return !lutOf(p) || !(p.amount ?? 100);
    default: return false;
  }
}
