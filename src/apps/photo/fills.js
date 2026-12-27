// Fill layers for Enterprise Photo: a solid color, a gradient or a pattern that always covers the whole canvas
// and is drawn again from its settings (so it never loses quality). Patterns are also used by the Pattern
// overlay layer style.
import { makeCanvas, hexToRgb } from '../../core/dom.js';

export const FILL_KINDS = [
  { id: 'solid', name: 'Solid color', icon: 'square' },
  { id: 'gradient', name: 'Gradient', icon: 'blend' },
  { id: 'pattern', name: 'Pattern', icon: 'grid-2x2' },
];
export const GRADIENT_STYLES = [['linear', 'Linear'], ['radial', 'Radial'], ['angle', 'Angle'], ['reflected', 'Reflected'], ['diamond', 'Diamond']];
export const GRADIENT_PRESETS = [
  { id: 'fg-bg', name: 'Foreground to background', stops: null },
  { id: 'sunset', name: 'Sunset', stops: [[0, '#2d1b5a'], [0.55, '#e2546a'], [1, '#ffc46b']] },
  { id: 'ocean', name: 'Ocean', stops: [[0, '#0b2a4a'], [1, '#3fc5d8']] },
  { id: 'peach', name: 'Peach', stops: [[0, '#ff9a8b'], [1, '#ffe3b3']] },
  { id: 'mint', name: 'Mint', stops: [[0, '#1d976c'], [1, '#93f9b9']] },
  { id: 'night', name: 'Night sky', stops: [[0, '#0f0c29'], [0.5, '#302b63'], [1, '#24243e']] },
  { id: 'gold', name: 'Gold', stops: [[0, '#7a5a12'], [0.35, '#f5d77a'], [0.6, '#b88a24'], [1, '#fff1b8']] },
  { id: 'silver', name: 'Silver', stops: [[0, '#5d6670'], [0.45, '#e9eef3'], [0.6, '#9aa4ad'], [1, '#f6f8fa']] },
  { id: 'rainbow', name: 'Rainbow', stops: [[0, '#ff3b3b'], [0.2, '#ffb33b'], [0.4, '#f5f53b'], [0.6, '#3bdc6b'], [0.8, '#3b8bff'], [1, '#a23bff']] },
  { id: 'fade-black', name: 'Fade to black', stops: [[0, '#000000', 0], [1, '#000000', 1]] },
  { id: 'fade-white', name: 'Fade to white', stops: [[0, '#ffffff', 0], [1, '#ffffff', 1]] },
];
export const PATTERNS = [
  { id: 'checker', name: 'Checkerboard' }, { id: 'stripes', name: 'Stripes' }, { id: 'dots', name: 'Polka dots' }, { id: 'grid', name: 'Grid' },
  { id: 'diagonal', name: 'Diagonal lines' }, { id: 'zigzag', name: 'Zigzag' }, { id: 'hex', name: 'Honeycomb' }, { id: 'bricks', name: 'Bricks' },
  { id: 'noise', name: 'Noise' }, { id: 'paper', name: 'Paper' }, { id: 'canvas', name: 'Canvas weave' }, { id: 'halftone', name: 'Halftone dots' },
];

export function defaultFill(kind = 'solid', fg = '#3b82f6', bg = '#ffffff') {
  if (kind === 'gradient') return { kind, style: 'linear', angle: 90, scale: 100, reverse: false, stops: [[0, fg, 1], [1, bg, 1]] };
  if (kind === 'pattern') return { kind, pattern: 'checker', scale: 100, angle: 0, color: fg, color2: bg };
  return { kind: 'solid', color: fg };
}
export const fillName = (f) => (f?.kind === 'gradient' ? 'Gradient fill' : f?.kind === 'pattern' ? 'Pattern fill' : 'Color fill');

const rgba = (hex, a = 1) => { const [r, g, b] = hexToRgb(hex || '#000000'); return `rgba(${r},${g},${b},${a})`; };
/** Stops as [[pos 0..1, '#hex', alpha 0..1], …], sorted; "reverse" flips them. */
export function normStops(stops, reverse = false) {
  let s = (stops?.length ? stops : [[0, '#000000', 1], [1, '#ffffff', 1]]).map(([p, c, a]) => [Math.min(1, Math.max(0, +p || 0)), c || '#000000', a ?? 1]);
  if (reverse) s = s.map(([p, c, a]) => [1 - p, c, a]);
  return s.sort((a, b) => a[0] - b[0]);
}
function addStops(g, stops) { for (const [p, c, a] of stops) g.addColorStop(p, rgba(c, a)); }

/** Paint a gradient into the rectangle (x, y, w, h) of context `x` (used by fill layers and Gradient overlay). */
export function paintGradient(x, g, r) {
  const stops = normStops(g.stops, g.reverse); const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const a = ((g.angle ?? 90) * Math.PI) / 180; const k = Math.max(0.05, (g.scale ?? 100) / 100);
  const dx = Math.cos(a), dy = -Math.sin(a); // 90° runs from the bottom to the top, as in other editors
  const half = (Math.abs(dx) * r.w + Math.abs(dy) * r.h) / 2 * k; const rad = Math.hypot(r.w, r.h) / 2 * k;
  const style = g.style || 'linear';
  if (style === 'diamond') { paintDiamond(x, stops, r, cx, cy, a, rad / Math.SQRT2); return; }
  let grad;
  if (style === 'radial') grad = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
  else if (style === 'angle') grad = x.createConicGradient(-a, cx, cy);
  else if (style === 'reflected') { grad = x.createLinearGradient(cx, cy, cx + dx * half, cy + dy * half); }
  else grad = x.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  addStops(grad, stops);
  x.save(); x.beginPath(); x.rect(r.x, r.y, r.w, r.h); x.clip();
  if (style === 'reflected') {
    x.fillStyle = grad; x.fillRect(r.x, r.y, r.w, r.h);
    const g2 = x.createLinearGradient(cx, cy, cx - dx * half, cy - dy * half); addStops(g2, stops);
    x.beginPath(); // the half on the other side of the center line
    const nx = -dy, ny = dx, L = Math.hypot(r.w, r.h) * 2;
    x.moveTo(cx + nx * L, cy + ny * L); x.lineTo(cx - nx * L, cy - ny * L); x.lineTo(cx - nx * L - dx * L, cy - ny * L - dy * L); x.lineTo(cx + nx * L - dx * L, cy + ny * L - dy * L); x.closePath();
    x.fillStyle = g2; x.fill();
  } else { x.fillStyle = grad; x.fillRect(r.x, r.y, r.w, r.h); }
  x.restore();
}
function paintDiamond(x, stops, r, cx, cy, a, size) {
  const w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h)); const img = x.createImageData(w, h); const d = img.data;
  const lut = gradientTable(stops); const ca = Math.cos(a), sa = Math.sin(a);
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
    const px = r.x + xx + 0.5 - cx, py = r.y + y + 0.5 - cy; const u = px * ca - py * sa, v = px * sa + py * ca;
    const t = Math.min(1, (Math.abs(u) + Math.abs(v)) / Math.max(1, size)); const k = Math.round(t * 255) * 4, o = (y * w + xx) * 4;
    d[o] = lut[k]; d[o + 1] = lut[k + 1]; d[o + 2] = lut[k + 2]; d[o + 3] = lut[k + 3];
  }
  const c = makeCanvas(w, h); c.getContext('2d').putImageData(img, 0, 0); x.drawImage(c, r.x, r.y);
}
/** 256 RGBA entries along the stops. */
export function gradientTable(stops) {
  const s = normStops(stops); const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = i / 255; let j = 0; while (j < s.length - 1 && s[j + 1][0] < t) j++;
    const A = s[j], B = s[Math.min(s.length - 1, j + 1)]; const f = B[0] > A[0] ? Math.min(1, Math.max(0, (t - A[0]) / (B[0] - A[0]))) : 0;
    const ca = hexToRgb(A[1]), cb = hexToRgb(B[1]);
    for (let k = 0; k < 3; k++) out[i * 4 + k] = ca[k] + (cb[k] - ca[k]) * f;
    out[i * 4 + 3] = ((A[2] ?? 1) + ((B[2] ?? 1) - (A[2] ?? 1)) * f) * 255;
  }
  return out;
}

/* ---------- Patterns ---------- */
const tileCache = new Map();
/** A repeating tile for a pattern in two colors. */
export function patternTile(id, color = '#222222', color2 = '#ffffff') {
  const key = id + color + color2; if (tileCache.has(key)) return tileCache.get(key);
  const S = id === 'hex' ? 56 : id === 'bricks' ? 64 : id === 'noise' || id === 'paper' ? 128 : 32;
  const c = makeCanvas(S, id === 'hex' ? Math.round(S * Math.sqrt(3)) : S); const x = c.getContext('2d'); const W = c.width, H = c.height;
  x.fillStyle = color2; x.fillRect(0, 0, W, H); x.fillStyle = color; x.strokeStyle = color;
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  switch (id) {
    case 'checker': x.fillRect(0, 0, W / 2, H / 2); x.fillRect(W / 2, H / 2, W / 2, H / 2); break;
    case 'stripes': x.fillRect(0, 0, W / 2, H); break;
    case 'dots': x.beginPath(); x.arc(W / 4, H / 4, W / 7, 0, 7); x.arc((3 * W) / 4, (3 * H) / 4, W / 7, 0, 7); x.fill(); break;
    case 'grid': x.lineWidth = 2; x.strokeRect(1, 1, W, H); break;
    case 'diagonal': x.lineWidth = W / 6; x.beginPath(); for (let k = -1; k <= 1; k++) { x.moveTo(k * W, H); x.lineTo(k * W + W, 0); } x.stroke(); break;
    case 'zigzag': x.lineWidth = W / 8; x.lineJoin = 'miter'; x.beginPath(); x.moveTo(0, H * 0.65); x.lineTo(W / 2, H * 0.35); x.lineTo(W, H * 0.65); x.stroke(); break;
    case 'hex': {
      x.lineWidth = 2.5; const r = W / 3; const hx = (cx, cy) => { x.beginPath(); for (let i = 0; i < 6; i++) { const a = (Math.PI / 3) * i; x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); } x.closePath(); x.stroke(); };
      hx(0, 0); hx(W, 0); hx(W / 2, H / 2); hx(0, H); hx(W, H); break;
    }
    case 'bricks': { x.lineWidth = 3; x.strokeRect(0, 0, W, H / 2); x.beginPath(); x.moveTo(W / 2, H / 2); x.lineTo(W / 2, H); x.stroke(); x.beginPath(); x.moveTo(0, H); x.lineTo(W, H); x.stroke(); break; }
    case 'noise': case 'paper': {
      const img = x.getImageData(0, 0, W, H); const d = img.data; const a = hexToRgb(color), b = hexToRgb(color2);
      for (let i = 0; i < d.length; i += 4) { const t = id === 'paper' ? 0.82 + rnd() * 0.18 : rnd(); for (let k = 0; k < 3; k++) d[i + k] = a[k] + (b[k] - a[k]) * t; d[i + 3] = 255; }
      x.putImageData(img, 0, 0); break;
    }
    case 'canvas': { x.globalAlpha = 0.55; for (let i = 0; i < W; i += 4) { x.fillRect(i, 0, 2, H); x.fillRect(0, i, W, 2); } x.globalAlpha = 1; break; }
    case 'halftone': { x.beginPath(); x.arc(W / 2, H / 2, W * 0.32, 0, 7); x.fill(); x.beginPath(); x.arc(0, 0, W * 0.16, 0, 7); x.arc(W, 0, W * 0.16, 0, 7); x.arc(0, H, W * 0.16, 0, 7); x.arc(W, H, W * 0.16, 0, 7); x.fill(); break; }
    default: break;
  }
  if (tileCache.size > 60) tileCache.clear();
  tileCache.set(key, c); return c;
}
/** Paint a pattern over the rectangle r of context x. */
export function paintPattern(x, p, r) {
  const tile = patternTile(p.pattern || 'checker', p.color, p.color2); const pat = x.createPattern(tile, 'repeat');
  const k = Math.max(0.05, (p.scale ?? 100) / 100); const a = ((p.angle ?? 0) * Math.PI) / 180;
  pat.setTransform(new DOMMatrix().translate(r.x, r.y).rotate((a * 180) / Math.PI).scale(k, k));
  x.save(); x.fillStyle = pat; x.fillRect(r.x, r.y, r.w, r.h); x.restore();
}

/** Draw a fill layer's settings onto its canvas (w × h). */
export function renderFill(canvas, fill, w, h) {
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const x = canvas.getContext('2d'); x.clearRect(0, 0, w, h); const r = { x: 0, y: 0, w, h };
  if (fill?.kind === 'gradient') paintGradient(x, fill, r);
  else if (fill?.kind === 'pattern') paintPattern(x, fill, r);
  else { x.fillStyle = fill?.color || '#000000'; x.fillRect(0, 0, w, h); }
}
/** CSS background for a small preview of a fill or gradient. */
export function fillCSS(fill) {
  if (fill?.kind === 'gradient') { const s = normStops(fill.stops, fill.reverse); return `linear-gradient(90deg, ${s.map(([p, c, a]) => `${rgba(c, a)} ${Math.round(p * 100)}%`).join(', ')})`; }
  if (fill?.kind === 'pattern') return `url(${patternTile(fill.pattern, fill.color, fill.color2).toDataURL()})`;
  return fill?.color || '#000';
}
