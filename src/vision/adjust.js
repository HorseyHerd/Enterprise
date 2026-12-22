// Color adjustments, looks (presets), filters, auto-enhance, upscaling and smart crop.
// The same adjustment parameters and presets are used by Enterprise Photo (CPU) and Enterprise
// Video/Effects (GPU shader), so a look carries over exactly between apps.
import { boxBlur, gaussBlurF, luminance, downscale, gradient } from './core.js';

export const ADJ = [
  { id: 'exposure', label: 'Exposure', min: -3, max: 3, step: 0.05, group: 'Light' },
  { id: 'contrast', label: 'Contrast', min: -100, max: 100, group: 'Light' },
  { id: 'highlights', label: 'Highlights', min: -100, max: 100, group: 'Light' },
  { id: 'shadows', label: 'Shadows', min: -100, max: 100, group: 'Light' },
  { id: 'whites', label: 'Whites', min: -100, max: 100, group: 'Light' },
  { id: 'blacks', label: 'Blacks', min: -100, max: 100, group: 'Light' },
  { id: 'temperature', label: 'Temperature', min: -100, max: 100, group: 'Color' },
  { id: 'tint', label: 'Tint', min: -100, max: 100, group: 'Color' },
  { id: 'vibrance', label: 'Vibrance', min: -100, max: 100, group: 'Color' },
  { id: 'saturation', label: 'Saturation', min: -100, max: 100, group: 'Color' },
  { id: 'hue', label: 'Hue shift', min: -180, max: 180, group: 'Color' },
  { id: 'shadowTint', label: 'Shadow tint hue', min: 0, max: 360, group: 'Split tone' },
  { id: 'shadowAmt', label: 'Shadow tint', min: 0, max: 100, group: 'Split tone' },
  { id: 'highlightTint', label: 'Highlight tint hue', min: 0, max: 360, group: 'Split tone' },
  { id: 'highlightAmt', label: 'Highlight tint', min: 0, max: 100, group: 'Split tone' },
  { id: 'clarity', label: 'Clarity', min: -100, max: 100, group: 'Effects', local: true },
  { id: 'sharpen', label: 'Sharpen', min: 0, max: 100, group: 'Effects', local: true },
  { id: 'fade', label: 'Fade', min: 0, max: 100, group: 'Effects' },
  { id: 'vignette', label: 'Vignette', min: -100, max: 100, group: 'Effects' },
  { id: 'grain', label: 'Grain', min: 0, max: 100, group: 'Effects' },
];
export const defaultAdjust = () => Object.fromEntries(ADJ.map((a) => [a.id, a.id === 'shadowTint' ? 210 : a.id === 'highlightTint' ? 35 : 0]));
export const isNeutral = (p) => ADJ.every((a) => a.id === 'shadowTint' || a.id === 'highlightTint' || !p[a.id]);

export const PRESETS = [
  { id: 'auto', name: 'Auto', auto: true },
  { id: 'vivid', name: 'Vivid', p: { vibrance: 35, saturation: 8, contrast: 12, clarity: 10 } },
  { id: 'cinematic', name: 'Cinematic', p: { contrast: 18, shadowTint: 195, shadowAmt: 28, highlightTint: 32, highlightAmt: 24, saturation: -8, fade: 6, vignette: 18 } },
  { id: 'film', name: 'Film', p: { temperature: 8, fade: 14, grain: 14, saturation: -6, contrast: 6, highlightTint: 40, highlightAmt: 10 } },
  { id: 'golden', name: 'Golden hour', p: { temperature: 32, tint: 6, vibrance: 18, highlights: -12, shadows: 10, highlightTint: 35, highlightAmt: 18 } },
  { id: 'cool', name: 'Cool blue', p: { temperature: -28, tint: -4, contrast: 8, highlights: -8, saturation: -4 } },
  { id: 'noir', name: 'Noir', p: { saturation: -100, contrast: 38, blacks: -18, clarity: 22, vignette: 34, grain: 10 } },
  { id: 'bw', name: 'Black & white', p: { saturation: -100, contrast: 12, clarity: 8 } },
  { id: 'vintage', name: 'Vintage', p: { temperature: 22, tint: 8, fade: 24, saturation: -18, grain: 18, vignette: 28, contrast: -6 } },
  { id: 'matte', name: 'Matte', p: { fade: 30, contrast: -10, saturation: -10, shadows: 14 } },
  { id: 'dramatic', name: 'Dramatic', p: { contrast: 28, clarity: 42, highlights: -30, shadows: 18, vibrance: 10, vignette: 22 } },
  { id: 'soft', name: 'Soft portrait', p: { clarity: -22, temperature: 7, highlights: -10, shadows: 12, vibrance: 6 } },
  { id: 'bleach', name: 'Bleach bypass', p: { saturation: -45, contrast: 32, clarity: 18, blacks: -10 } },
  { id: 'teal', name: 'Teal & orange', p: { shadowTint: 185, shadowAmt: 40, highlightTint: 28, highlightAmt: 34, contrast: 14, saturation: 6 } },
  { id: 'pastel', name: 'Pastel', p: { exposure: 0.25, contrast: -20, saturation: -22, fade: 18, highlightTint: 330, highlightAmt: 12 } },
  { id: 'highkey', name: 'High key', p: { exposure: 0.6, contrast: -12, highlights: -20, shadows: 30, whites: 15 } },
  { id: 'moody', name: 'Moody', p: { exposure: -0.3, saturation: -20, contrast: 16, fade: 10, shadowTint: 220, shadowAmt: 18, vignette: 30 } },
  { id: 'cyber', name: 'Neon night', p: { tint: 18, shadowTint: 260, shadowAmt: 40, highlightTint: 190, highlightAmt: 30, vibrance: 30, contrast: 18 } },
];
export const presetParams = (preset) => ({ ...defaultAdjust(), ...(preset.p || {}) });

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function hueRGB(h) { h = ((h % 360) + 360) % 360 / 60; const x = 1 - Math.abs((h % 2) - 1); const [r, g, b] = h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x]; return [r, g, b]; }

/** Apply adjustments to ImageData in place-safe way (returns new ImageData). mask (optional Float32) limits the effect. */
export function applyAdjust(img, p, { mask = null } = {}) {
  const { width: w, height: h } = img; const n = w * h; const src = img.data; const out = new ImageData(w, h); const d = out.data;
  const P = { ...defaultAdjust(), ...p };
  const expo = 2 ** P.exposure, k = P.contrast / 100, cK = k >= 0 ? 1 + k * 1.2 : 1 + k * 0.85;
  const temp = P.temperature / 100, tint = P.tint / 100, sat = 1 + P.saturation / 100, vib = P.vibrance / 100;
  const sh = P.shadows / 100, hi = P.highlights / 100, bp = -P.blacks / 100 * 0.1, wp = 1 - P.whites / 100 * 0.12, fade = P.fade / 100;
  const hueA = (P.hue * Math.PI) / 180, cosH = Math.cos(hueA), sinH = Math.sin(hueA);
  const sT = hueRGB(P.shadowTint), sA = P.shadowAmt / 100 * 0.35, hT = hueRGB(P.highlightTint), hA = P.highlightAmt / 100 * 0.35;
  const vig = P.vignette / 100, grain = P.grain / 100 * 0.14;
  // Local (neighborhood) ops on luminance.
  let lumBase = null, blurBig = null, blurSmall = null;
  if (P.clarity || P.sharpen) {
    lumBase = luminance(src, n);
    if (P.clarity) blurBig = gaussBlurF(lumBase, w, h, Math.max(2, Math.min(w, h) * 0.012));
    if (P.sharpen) blurSmall = boxBlur(lumBase, w, h, Math.max(1, Math.round(Math.min(w, h) / 900)));
  }
  const cx = w / 2, cy = h / 2, maxD = Math.hypot(cx, cy);
  let seed = 1234567;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let r = src[j] / 255, g = src[j + 1] / 255, b = src[j + 2] / 255;
    r *= expo; g *= expo; b *= expo;
    if (temp) { r *= 1 + temp * 0.18; b *= 1 - temp * 0.18; }
    if (tint) g *= 1 - tint * 0.14;
    if (bp || wp !== 1) { const s = 1 / (wp - bp); r = (r - bp) * s; g = (g - bp) * s; b = (b - bp) * s; }
    let L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (sh || hi || lumBase) {
      let L2 = L + sh * 0.38 * smooth(0.6, 0, L) * (1 - L) + hi * 0.38 * smooth(0.35, 1, L) * L;
      if (blurBig) { const det = lumBase[i] - blurBig[i]; L2 += P.clarity / 100 * det * 1.4 * (1 - Math.abs(L2 - 0.5) * 1.2); }
      if (blurSmall) L2 += P.sharpen / 100 * (lumBase[i] - blurSmall[i]) * 2.2;
      if (L > 1e-4) { const s = L2 / L; r *= s; g *= s; b *= s; } else { r += L2; g += L2; b += L2; }
      L = L2;
    }
    if (k) { r = (r - 0.5) * cK + 0.5; g = (g - 0.5) * cK + 0.5; b = (b - 0.5) * cK + 0.5; L = 0.2126 * r + 0.7152 * g + 0.0722 * b; }
    if (sat !== 1 || vib) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b); const cur = mx - mn;
      const f = sat + vib * (1 - Math.min(1, cur * 1.6)) * (vib > 0 ? 1.1 : 1);
      r = L + (r - L) * f; g = L + (g - L) * f; b = L + (b - L) * f;
    }
    if (P.hue) { // rotate chroma in YIQ
      const Y = 0.299 * r + 0.587 * g + 0.114 * b, I = 0.596 * r - 0.274 * g - 0.322 * b, Q = 0.211 * r - 0.523 * g + 0.312 * b;
      const I2 = I * cosH - Q * sinH, Q2 = I * sinH + Q * cosH;
      r = Y + 0.956 * I2 + 0.621 * Q2; g = Y - 0.272 * I2 - 0.647 * Q2; b = Y - 1.106 * I2 + 1.703 * Q2;
    }
    if (sA || hA) {
      const ws = sA * (1 - L) * (1 - L), wh = hA * L * L;
      r += (sT[0] - 0.5) * ws + (hT[0] - 0.5) * wh; g += (sT[1] - 0.5) * ws + (hT[1] - 0.5) * wh; b += (sT[2] - 0.5) * ws + (hT[2] - 0.5) * wh;
    }
    if (fade) { r = r * (1 - fade * 0.22) + fade * 0.1; g = g * (1 - fade * 0.22) + fade * 0.1; b = b * (1 - fade * 0.22) + fade * 0.11; }
    if (vig) { const x = i % w, y = (i / w) | 0; const dd = Math.hypot(x - cx, y - cy) / maxD; const v = smooth(0.35, 1.05, dd) * vig; const m = 1 - v * 0.75; r *= m; g *= m; b *= m; if (v < 0) { r -= v * 0.2; g -= v * 0.2; b -= v * 0.2; } }
    if (grain) { seed = (seed * 1664525 + 1013904223) >>> 0; const nz = ((seed / 4294967296) - 0.5) * grain * (1.2 - Math.abs(L - 0.5)); r += nz; g += nz; b += nz; }
    const m = mask ? mask[i] : 1;
    if (m < 1) { r = src[j] / 255 * (1 - m) + r * m; g = src[j + 1] / 255 * (1 - m) + g * m; b = src[j + 2] / 255 * (1 - m) + b * m; }
    d[j] = r * 255; d[j + 1] = g * 255; d[j + 2] = b * 255; d[j + 3] = src[j + 3];
  }
  return out;
}

/** Analyze an image and suggest adjustments ("AI helps": the user sees and can tweak every value). */
export function autoEnhance(img) {
  const small = downscale(img, 400); const { data } = small; const n = small.width * small.height;
  const lum = new Float32Array(n); let sr = 0, sg = 0, sb = 0, cnt = 0, satSum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = data[j] / 255, g = data[j + 1] / 255, b = data[j + 2] / 255; const L = 0.2126 * r + 0.7152 * g + 0.0722 * b; lum[i] = L;
    satSum += Math.max(r, g, b) - Math.min(r, g, b);
    if (L > 0.15 && L < 0.85) { sr += r; sg += g; sb += b; cnt++; }
  }
  const sorted = Float32Array.from(lum).sort(); const pct = (q) => sorted[Math.min(n - 1, Math.floor(q * n))];
  const p01 = pct(0.01), p50 = pct(0.5), p99 = pct(0.99);
  const mean = lum.reduce((a, b) => a + b, 0) / n; const std = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const out = defaultAdjust();
  out.exposure = +(Math.log2(0.46 / Math.max(0.05, p50)) * 0.6).toFixed(2); out.exposure = Math.max(-1.5, Math.min(1.5, out.exposure));
  out.blacks = Math.round(Math.max(-30, Math.min(30, -(p01 - 0.02) * 250)));
  out.whites = Math.round(Math.max(-30, Math.min(40, (0.97 - p99) * 200)));
  if (std < 0.18) out.contrast = Math.round((0.2 - std) * 120);
  if (p99 > 0.97) out.highlights = -20; if (p01 < 0.02 && mean < 0.4) out.shadows = 18;
  if (cnt) { const ar = sr / cnt, ag = sg / cnt, ab = sb / cnt; out.temperature = Math.round(Math.max(-40, Math.min(40, (ab - ar) * 180))); out.tint = Math.round(Math.max(-30, Math.min(30, ((ar + ab) / 2 - ag) * 160))); }
  const meanSat = satSum / n; if (meanSat < 0.25) out.vibrance = Math.round((0.28 - meanSat) * 120);
  out.clarity = 8;
  return out;
}

/* ---------------- Filters ---------------- */
export const FILTERS = [
  { id: 'blur', name: 'Gaussian blur', params: [{ id: 'radius', label: 'Radius', min: 0.5, max: 60, value: 6, step: 0.5 }] },
  { id: 'sharpen', name: 'Sharpen', params: [{ id: 'amount', label: 'Amount', min: 0, max: 200, value: 80 }, { id: 'radius', label: 'Radius', min: 0.5, max: 5, value: 1, step: 0.5 }] },
  { id: 'denoise', name: 'Reduce noise', params: [{ id: 'strength', label: 'Strength', min: 0, max: 100, value: 45 }] },
  { id: 'noise', name: 'Add noise', params: [{ id: 'amount', label: 'Amount', min: 0, max: 100, value: 20 }, { id: 'mono', label: 'Monochrome', type: 'bool', value: true }] },
  { id: 'pixelate', name: 'Pixelate', params: [{ id: 'size', label: 'Cell size', min: 2, max: 80, value: 12 }] },
  { id: 'motion', name: 'Motion blur', params: [{ id: 'length', label: 'Length', min: 2, max: 120, value: 24 }, { id: 'angle', label: 'Angle', min: 0, max: 180, value: 0 }] },
  { id: 'oil', name: 'Oil paint', params: [{ id: 'radius', label: 'Brush size', min: 2, max: 10, value: 4 }] },
  { id: 'emboss', name: 'Emboss', params: [] },
  { id: 'edges', name: 'Find edges', params: [] },
  { id: 'posterize', name: 'Posterize', params: [{ id: 'levels', label: 'Levels', min: 2, max: 16, value: 5 }] },
  { id: 'threshold', name: 'Threshold', params: [{ id: 'level', label: 'Level', min: 0, max: 255, value: 128 }] },
  { id: 'invert', name: 'Invert colors', params: [] },
  { id: 'halftone', name: 'Halftone', params: [{ id: 'size', label: 'Dot size', min: 3, max: 30, value: 8 }] },
  { id: 'unsharp', name: 'Unsharp mask', params: [{ id: 'amount', label: 'Amount', min: 0, max: 300, value: 120 }, { id: 'radius', label: 'Radius', min: 0.5, max: 20, value: 1.5, step: 0.5 }, { id: 'threshold', label: 'Threshold', min: 0, max: 60, value: 3 }] },
  { id: 'highpass', name: 'High pass', params: [{ id: 'radius', label: 'Radius', min: 0.5, max: 40, value: 4, step: 0.5 }] },
  { id: 'median', name: 'Dust & scratches', params: [{ id: 'radius', label: 'Radius', min: 1, max: 8, value: 2 }, { id: 'threshold', label: 'Threshold', min: 0, max: 100, value: 12 }] },
  { id: 'zoomblur', name: 'Radial zoom blur', params: [{ id: 'amount', label: 'Amount', min: 1, max: 60, value: 18 }, { id: 'cx', label: 'Center left–right', min: 0, max: 100, value: 50 }, { id: 'cy', label: 'Center top–bottom', min: 0, max: 100, value: 50 }] },
  { id: 'vignette', name: 'Vignette', params: [{ id: 'amount', label: 'Amount', min: -100, max: 100, value: 45 }, { id: 'size', label: 'Size', min: 10, max: 100, value: 60 }] },
];

/** Median of a (2r+1)² square around each pixel for one channel (Huang's sliding histogram). */
function medianChannel(d, w, h, c, r) {
  const out = new Uint8Array(w * h); const hist = new Uint32Array(256); const half = ((2 * r + 1) * (2 * r + 1)) >> 1;
  const px = (x, y) => d[((Math.min(h - 1, Math.max(0, y))) * w + Math.min(w - 1, Math.max(0, x))) * 4 + c];
  for (let y = 0; y < h; y++) {
    hist.fill(0); for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) hist[px(dx, y + dy)]++;
    let m = 0, lt = 0; // m: current median, lt: how many values are below m
    for (let x = 0; x < w; x++) {
      if (x > 0) for (let dy = -r; dy <= r; dy++) { const a = px(x - r - 1, y + dy), b = px(x + r, y + dy); hist[a]--; if (a < m) lt--; hist[b]++; if (b < m) lt++; }
      while (lt > half) { m--; lt -= hist[m]; }
      while (lt + hist[m] <= half) { lt += hist[m]; m++; }
      out[y * w + x] = m;
    }
  }
  return out;
}

/** Apply a filter to a canvas (returns a new canvas). */
export function applyFilter(canvas, id, p = {}) {
  const w = canvas.width, h = canvas.height; const out = new OffscreenCanvas(w, h); const x = out.getContext('2d', { willReadFrequently: true });
  const getData = () => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  switch (id) {
    case 'blur': x.filter = `blur(${p.radius ?? 6}px)`; x.drawImage(canvas, 0, 0); x.filter = 'none'; return out;
    case 'pixelate': { const s = Math.max(2, p.size ?? 12); const t = new OffscreenCanvas(Math.ceil(w / s), Math.ceil(h / s)); const tx = t.getContext('2d'); tx.imageSmoothingEnabled = true; tx.drawImage(canvas, 0, 0, t.width, t.height); x.imageSmoothingEnabled = false; x.drawImage(t, 0, 0, w, h); return out; }
    case 'motion': { const L = p.length ?? 24, a = ((p.angle ?? 0) * Math.PI) / 180; const steps = Math.min(48, Math.max(4, Math.round(L / 2))); x.globalAlpha = 1 / steps; for (let i = 0; i < steps; i++) { const t = (i / (steps - 1) - 0.5) * L; x.globalAlpha = 1 / (i + 1); x.drawImage(canvas, Math.cos(a) * t, Math.sin(a) * t); } x.globalAlpha = 1; return out; }
    case 'invert': x.filter = 'invert(1)'; x.drawImage(canvas, 0, 0); x.filter = 'none'; return out;
    case 'zoomblur': { // average of copies scaled up around the center
      const amt = (p.amount ?? 18) / 100, cx = ((p.cx ?? 50) / 100) * w, cy = ((p.cy ?? 50) / 100) * h; const steps = 28;
      for (let i = 0; i < steps; i++) { const k = 1 + (amt * i) / (steps - 1); x.globalAlpha = 1 / (i + 1); x.setTransform(k, 0, 0, k, cx * (1 - k), cy * (1 - k)); x.drawImage(canvas, 0, 0); }
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'destination-in'; x.drawImage(canvas, 0, 0); x.globalCompositeOperation = 'source-over'; return out;
    }
    case 'vignette': { // darken (or lighten, below 0) toward the corners; keeps transparency
      const a = (p.amount ?? 45) / 100, size = (p.size ?? 60) / 100; const r = Math.hypot(w, h) / 2;
      x.drawImage(canvas, 0, 0); const g = x.createRadialGradient(w / 2, h / 2, r * size * 0.6, w / 2, h / 2, r);
      const c = a >= 0 ? '0,0,0' : '255,255,255'; g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(1, `rgba(${c},${Math.abs(a)})`);
      x.globalCompositeOperation = 'source-atop'; x.fillStyle = g; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'source-over'; return out;
    }
  }
  const img = getData(); const n = w * h; const d = img.data; const o = new ImageData(w, h); const od = o.data;
  const conv = (k, bias = 0, gray = false) => { for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { let r = 0, g = 0, b = 0; for (let ky = -1; ky <= 1; ky++) for (let kx = -1; kx <= 1; kx++) { const sx = Math.min(w - 1, Math.max(0, xx + kx)), sy = Math.min(h - 1, Math.max(0, y + ky)); const s = (sy * w + sx) * 4, kv = k[(ky + 1) * 3 + kx + 1]; r += d[s] * kv; g += d[s + 1] * kv; b += d[s + 2] * kv; } const j = (y * w + xx) * 4; if (gray) { const v = (r + g + b) / 3 + bias; od[j] = od[j + 1] = od[j + 2] = v; } else { od[j] = r + bias; od[j + 1] = g + bias; od[j + 2] = b + bias; } od[j + 3] = d[j + 3]; } };
  switch (id) {
    case 'sharpen': {
      const amt = (p.amount ?? 80) / 100; const r = p.radius ?? 1;
      const t = new OffscreenCanvas(w, h); const tx = t.getContext('2d', { willReadFrequently: true }); tx.filter = `blur(${r}px)`; tx.drawImage(canvas, 0, 0); const bl = tx.getImageData(0, 0, w, h).data;
      for (let i = 0; i < n * 4; i += 4) { for (let c = 0; c < 3; c++) od[i + c] = d[i + c] + (d[i + c] - bl[i + c]) * amt; od[i + 3] = d[i + 3]; } break;
    }
    case 'denoise': { // edge-preserving: guided-filter style smoothing per channel with luminance guide
      const s = (p.strength ?? 45) / 100; const r = Math.max(1, Math.round(1 + s * 4)); const eps = 0.0004 + s * s * 0.01;
      const I = luminance(d, n); const mI = boxBlur(I, w, h, r); const II = boxBlur(I.map((v) => v * v), w, h, r);
      for (let c = 0; c < 3; c++) {
        const P = new Float32Array(n); for (let i = 0; i < n; i++) P[i] = d[i * 4 + c] / 255;
        const mP = boxBlur(P, w, h, r); const IP = new Float32Array(n); for (let i = 0; i < n; i++) IP[i] = I[i] * P[i]; const mIP = boxBlur(IP, w, h, r);
        const A = new Float32Array(n), B = new Float32Array(n); for (let i = 0; i < n; i++) { const v = II[i] - mI[i] * mI[i]; A[i] = (mIP[i] - mI[i] * mP[i]) / (v + eps); B[i] = mP[i] - A[i] * mI[i]; }
        const mA = boxBlur(A, w, h, r), mB = boxBlur(B, w, h, r);
        for (let i = 0; i < n; i++) od[i * 4 + c] = (mA[i] * I[i] + mB[i]) * 255;
      }
      for (let i = 0; i < n; i++) od[i * 4 + 3] = d[i * 4 + 3]; break;
    }
    case 'noise': { const a = (p.amount ?? 20) * 1.2; for (let i = 0; i < n * 4; i += 4) { const z = (Math.random() - 0.5) * a; for (let c = 0; c < 3; c++) od[i + c] = d[i + c] + (p.mono === false ? (Math.random() - 0.5) * a : z); od[i + 3] = d[i + 3]; } break; }
    case 'emboss': conv([-2, -1, 0, -1, 1, 1, 0, 1, 2], 0); break;
    case 'unsharp': { // sharpen only where the difference to the blurred copy is above the threshold (keeps skies and skin smooth)
      const amt = (p.amount ?? 120) / 100; const th = p.threshold ?? 3;
      const t = new OffscreenCanvas(w, h); const tx = t.getContext('2d', { willReadFrequently: true }); tx.filter = `blur(${p.radius ?? 1.5}px)`; tx.drawImage(canvas, 0, 0); const bl = tx.getImageData(0, 0, w, h).data;
      for (let i = 0; i < n * 4; i += 4) { for (let c = 0; c < 3; c++) { const diff = d[i + c] - bl[i + c]; od[i + c] = Math.abs(diff) * 2 >= th ? d[i + c] + diff * amt : d[i + c]; } od[i + 3] = d[i + 3]; } break;
    }
    case 'highpass': { // keeps only the detail; set the layer to Overlay or Soft light to sharpen with it
      const t = new OffscreenCanvas(w, h); const tx = t.getContext('2d', { willReadFrequently: true }); tx.filter = `blur(${p.radius ?? 4}px)`; tx.drawImage(canvas, 0, 0); const bl = tx.getImageData(0, 0, w, h).data;
      for (let i = 0; i < n * 4; i += 4) { for (let c = 0; c < 3; c++) od[i + c] = 128 + d[i + c] - bl[i + c]; od[i + 3] = d[i + 3]; } break;
    }
    case 'median': { // dust & scratches: replace pixels that stand out from their neighborhood's median
      const r = Math.max(1, Math.round(p.radius ?? 2)); const th = p.threshold ?? 12;
      for (let c = 0; c < 3; c++) { const med = medianChannel(d, w, h, c, r); for (let i = 0; i < n; i++) od[i * 4 + c] = Math.abs(d[i * 4 + c] - med[i]) > th ? med[i] : d[i * 4 + c]; }
      for (let i = 0; i < n; i++) od[i * 4 + 3] = d[i * 4 + 3]; break;
    }
    case 'edges': { const lum = luminance(d, n); const g = gradient(lum, w, h); for (let i = 0; i < n; i++) { const v = Math.min(255, g[i] * 400); od[i * 4] = od[i * 4 + 1] = od[i * 4 + 2] = 255 - v; od[i * 4 + 3] = d[i * 4 + 3]; } break; }
    case 'posterize': { const L = p.levels ?? 5; const s = 255 / (L - 1); for (let i = 0; i < n * 4; i += 4) { for (let c = 0; c < 3; c++) od[i + c] = Math.round(d[i + c] / s) * s; od[i + 3] = d[i + 3]; } break; }
    case 'threshold': { const t = p.level ?? 128; for (let i = 0; i < n * 4; i += 4) { const v = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) >= t ? 255 : 0; od[i] = od[i + 1] = od[i + 2] = v; od[i + 3] = d[i + 3]; } break; }
    case 'oil': { // Kuwahara filter
      const r = Math.round(p.radius ?? 4); const lum = luminance(d, n);
      const integ = (arr) => { const I = new Float64Array((w + 1) * (h + 1)); for (let y = 1; y <= h; y++) { let row = 0; for (let x0 = 1; x0 <= w; x0++) { row += arr[(y - 1) * w + x0 - 1]; I[y * (w + 1) + x0] = I[(y - 1) * (w + 1) + x0] + row; } } return I; };
      const ch = [0, 1, 2].map((c) => integ(Float32Array.from({ length: n }, (_, i) => d[i * 4 + c])));
      const Il = integ(lum), Il2 = integ(lum.map((v) => v * v));
      const rect = (I, x0, y0, x1, y1) => I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
      for (let y = 0; y < h; y++) for (let x0 = 0; x0 < w; x0++) {
        let best = Infinity, bi = null;
        for (const [qx, qy] of [[-r, -r], [0, -r], [-r, 0], [0, 0]]) {
          const ax = Math.max(0, x0 + qx), ay = Math.max(0, y + qy), bx = Math.min(w, x0 + qx + r + 1), by = Math.min(h, y + qy + r + 1); const area = (bx - ax) * (by - ay); if (area <= 0) continue;
          const m = rect(Il, ax, ay, bx, by) / area; const v = rect(Il2, ax, ay, bx, by) / area - m * m;
          if (v < best) { best = v; bi = [ax, ay, bx, by, area]; }
        }
        const j = (y * w + x0) * 4; for (let c = 0; c < 3; c++) od[j + c] = rect(ch[c], bi[0], bi[1], bi[2], bi[3]) / bi[4]; od[j + 3] = d[j + 3];
      }
      break;
    }
    case 'halftone': {
      const s = p.size ?? 8; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.fillStyle = '#000';
      for (let y = 0; y < h; y += s) for (let x0 = 0; x0 < w; x0 += s) { const j = (Math.min(h - 1, y + (s >> 1)) * w + Math.min(w - 1, x0 + (s >> 1))) * 4; const L = (d[j] * 0.299 + d[j + 1] * 0.587 + d[j + 2] * 0.114) / 255; const rad = (1 - L) * s * 0.62; if (rad > 0.3) { x.beginPath(); x.arc(x0 + s / 2, y + s / 2, rad, 0, Math.PI * 2); x.fill(); } }
      return out;
    }
    default: return canvas;
  }
  x.putImageData(o, 0, 0); return out;
}

/** 2x upscale with high-quality resampling and edge-aware sharpening. */
export function upscale(canvas, factor = 2) {
  const w = Math.round(canvas.width * factor), h = Math.round(canvas.height * factor);
  let cur = canvas, cw = canvas.width, ch = canvas.height;
  while (cw < w) { cw = Math.min(w, cw * 2); ch = Math.min(h, ch * 2); const c = new OffscreenCanvas(cw, ch); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(cur, 0, 0, cw, ch); cur = c; }
  return applyFilter(cur, 'sharpen', { amount: 55, radius: Math.max(1, factor * 0.6) });
}

/** Find the most interesting crop with a given aspect ratio. Returns {x,y,w,h} in source pixels. */
export function smartCrop(img, aspect) {
  const small = downscale(img, 200); const { width: w, height: h, data } = small; const n = w * h;
  const lum = luminance(data, n); const g = gradient(lum, w, h); const score = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4], gg = data[i * 4 + 1], b = data[i * 4 + 2];
    const skin = r > 95 && gg > 40 && b > 20 && r > gg && r > b && r - Math.min(gg, b) > 15 ? 1 : 0;
    const sat = (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
    score[i] = g[i] * 1.2 + skin * 1.5 + sat * 0.3;
  }
  const I = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) { let row = 0; for (let x = 1; x <= w; x++) { row += score[(y - 1) * w + x - 1]; I[y * (w + 1) + x] = I[(y - 1) * (w + 1) + x] + row; } }
  let cw = w, ch = Math.round(w / aspect); if (ch > h) { ch = h; cw = Math.round(h * aspect); }
  let best = -1, bx = 0, by = 0;
  for (let y = 0; y <= h - ch; y += 2) for (let x = 0; x <= w - cw; x += 2) {
    const s = I[(y + ch) * (w + 1) + x + cw] - I[y * (w + 1) + x + cw] - I[(y + ch) * (w + 1) + x] + I[y * (w + 1) + x];
    const cxn = (x + cw / 2) / w - 0.5, cyn = (y + ch / 2) / h - 0.5; const v = s * (1 - 0.3 * (cxn * cxn + cyn * cyn));
    if (v > best) { best = v; bx = x; by = y; }
  }
  const k = img.width / w;
  return { x: Math.round(bx * k), y: Math.round(by * k), w: Math.round(cw * k), h: Math.round(ch * k) };
}
