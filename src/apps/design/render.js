// Enterprise Design: draws pages as SVG. The editor, page thumbnails, template previews and every export
// use this same code, so what you see is exactly what you get.
import { fontStack, nearestWeight } from '../../core/fonts.js';
import { pathD, smoothNodes, hexToRgb, walk } from './model.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const f = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------------- Shapes ---------------- */
export const SHAPE_LIST = ['rect', 'ellipse', 'triangle', 'rtriangle', 'diamond', 'polygon', 'star', 'burst', 'heart', 'speech', 'arrow', 'plus', 'ring', 'semicircle', 'parallelogram', 'badge', 'blob', 'cloud'];
export const ROUNDABLE = new Set(['rect', 'triangle', 'rtriangle', 'diamond', 'polygon', 'star', 'burst', 'arrow', 'plus', 'parallelogram', 'speech']);

function rectPath(w, h, r = 0) {
  r = clamp(r, 0, Math.min(w, h) / 2);
  if (r <= 0.01) return `M0 0H${f(w)}V${f(h)}H0Z`;
  return `M${f(r)} 0H${f(w - r)}A${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)}V${f(h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)}H${f(r)}A${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)}V${f(r)}A${f(r)} ${f(r)} 0 0 1 ${f(r)} 0Z`;
}
const ellipsePath = (cx, cy, rx, ry, rev = false) => `M${f(cx - rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 ${rev ? 0 : 1} ${f(cx + rx)} ${f(cy)}A${f(rx)} ${f(ry)} 0 1 ${rev ? 0 : 1} ${f(cx - rx)} ${f(cy)}Z`;
function polyPath(pts, r = 0) {
  if (r <= 0.01) return 'M' + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z';
  let d = ''; const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
    const d1 = Math.hypot(p[0] - c[0], p[1] - c[1]) || 1, d2 = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1; const rr = Math.min(r, d1 / 2, d2 / 2);
    const a = [c[0] + (p[0] - c[0]) / d1 * rr, c[1] + (p[1] - c[1]) / d1 * rr], b = [c[0] + (q[0] - c[0]) / d2 * rr, c[1] + (q[1] - c[1]) / d2 * rr];
    d += `${i ? 'L' : 'M'}${f(a[0])} ${f(a[1])}Q${f(c[0])} ${f(c[1])} ${f(b[0])} ${f(b[1])}`;
  }
  return d + 'Z';
}
const norm = (pts, w, h) => pts.map(([x, y]) => [x * w, y * h]);
function seeded(seed) { let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function curve(normPts, w, h) { // normalized commands -> absolute path (for hand-drawn outlines)
  return normPts.replace(/-?\d*\.?\d+/g, (m, off, str) => m).replace(/([MCLQ])([^MCLQZ]*)/g, (all, cmd, args) => cmd + args.trim().split(/[\s,]+/).map((v, i) => f(parseFloat(v) * (i % 2 ? h : w))).join(' '));
}
// A cloud: the outline of a few overlapping circles on a flat base, traced once and smoothed.
let cloudCache = null;
function cloudNodes() {
  if (cloudCache) return cloudCache;
  const circles = [[0.22, 0.64, 0.2], [0.43, 0.4, 0.25], [0.69, 0.36, 0.27], [0.83, 0.66, 0.18]]; const base = [0.22, 0.58, 0.83, 0.84]; const cx = 0.53, cy = 0.6;
  const far = (dx, dy) => {
    let t = 0;
    for (const [x, y, r] of circles) { const ox = cx - x, oy = cy - y; const b = ox * dx + oy * dy, c = ox * ox + oy * oy - r * r, D = b * b - c; if (D >= 0) t = Math.max(t, -b + Math.sqrt(D)); }
    const tx = dx > 0 ? (base[2] - cx) / dx : dx < 0 ? (base[0] - cx) / dx : Infinity, ty = dy > 0 ? (base[3] - cy) / dy : dy < 0 ? (base[1] - cy) / dy : Infinity; // the base box
    return Math.max(t, Math.min(tx, ty));
  };
  let pts = Array.from({ length: 180 }, (_, i) => { const a = (i / 180) * Math.PI * 2; const dx = Math.cos(a), dy = Math.sin(a); const t = far(dx, dy); return { x: cx + dx * t, y: cy + dy * t }; });
  pts = simplifyClosed(pts, 0.004);
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); const x0 = Math.min(...xs), y0 = Math.min(...ys), sx = Math.max(...xs) - x0, sy = Math.max(...ys) - y0;
  return (cloudCache = smoothNodes(pts.map((p) => ({ x: (p.x - x0) / sx, y: (p.y - y0) / sy })), true, 0.9));
}
function simplifyClosed(pts, tol) { // keeps corners where the outline turns sharply
  const out = []; for (let i = 0; i < pts.length; i++) { const a = out[out.length - 1] || pts[pts.length - 1], b = pts[i], c = pts[(i + 1) % pts.length]; const cross = Math.abs((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)); if (cross > tol * tol || i % 12 === 0) out.push(b); }
  return out;
}
/** SVG path data for a shape kind inside a w x h box. */
export function shapePath(kind, w, h, o = {}) {
  const r = o.radius || 0;
  switch (kind) {
    case 'rect': return rectPath(w, h, r);
    case 'ellipse': return ellipsePath(w / 2, h / 2, w / 2, h / 2);
    case 'triangle': return polyPath(norm([[0.5, 0], [1, 1], [0, 1]], w, h), r);
    case 'rtriangle': return polyPath(norm([[0, 0], [1, 1], [0, 1]], w, h), r);
    case 'diamond': return polyPath(norm([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], w, h), r);
    case 'polygon': { const n = clamp(Math.round(o.sides || 6), 3, 24); return polyPath(Array.from({ length: n }, (_, i) => { const a = (-90 + i * 360 / n) * Math.PI / 180; return [w / 2 + w / 2 * Math.cos(a), h / 2 + h / 2 * Math.sin(a)]; }), r); }
    case 'star': case 'burst': {
      const n = clamp(Math.round(o.points || (kind === 'burst' ? 16 : 5)), 3, 60), inner = clamp(o.inner ?? (kind === 'burst' ? 0.78 : 0.5), 0.05, 0.98);
      return polyPath(Array.from({ length: n * 2 }, (_, i) => { const a = (-90 + i * 180 / n) * Math.PI / 180, k = i % 2 ? inner : 1; return [w / 2 + w / 2 * k * Math.cos(a), h / 2 + h / 2 * k * Math.sin(a)]; }), r);
    }
    case 'heart': return curve('M0.5 0.25C0.5 0.25 0.42 0 0.22 0C0.06 0 0 0.16 0 0.3C0 0.55 0.3 0.78 0.5 1C0.7 0.78 1 0.55 1 0.3C1 0.16 0.94 0 0.78 0C0.58 0 0.5 0.25 0.5 0.25Z', w, h);
    case 'cloud': return pathD(cloudNodes().map((n) => ({ x: n.x * w, y: n.y * h, ix: n.ix * w, iy: n.iy * h, ox: n.ox * w, oy: n.oy * h })), true);
    case 'speech': {
      const bh = h * 0.8, rr = clamp(r || Math.min(w, bh) * 0.22, 0, Math.min(w, bh) / 2);
      return `M${f(rr)} 0H${f(w - rr)}A${f(rr)} ${f(rr)} 0 0 1 ${f(w)} ${f(rr)}V${f(bh - rr)}A${f(rr)} ${f(rr)} 0 0 1 ${f(w - rr)} ${f(bh)}H${f(w * 0.36)}L${f(w * 0.14)} ${f(h)}L${f(w * 0.2)} ${f(bh)}H${f(rr)}A${f(rr)} ${f(rr)} 0 0 1 0 ${f(bh - rr)}V${f(rr)}A${f(rr)} ${f(rr)} 0 0 1 ${f(rr)} 0Z`;
    }
    case 'arrow': return polyPath(norm([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]], w, h), r);
    case 'plus': { const t = clamp(o.inner ?? 0.34, 0.05, 0.95), a = (1 - t) / 2, b = 1 - a; return polyPath(norm([[a, 0], [b, 0], [b, a], [1, a], [1, b], [b, b], [b, 1], [a, 1], [a, b], [0, b], [0, a], [a, a]], w, h), r); }
    case 'ring': { const k = clamp(o.inner ?? 0.6, 0.05, 0.95); return ellipsePath(w / 2, h / 2, w / 2, h / 2) + ellipsePath(w / 2, h / 2, w / 2 * k, h / 2 * k, true); }
    case 'semicircle': return `M0 ${f(h)}A${f(w / 2)} ${f(h)} 0 0 1 ${f(w)} ${f(h)}Z`;
    case 'parallelogram': return polyPath(norm([[0.22, 0], [1, 0], [0.78, 1], [0, 1]], w, h), r);
    case 'badge': {
      const n = clamp(Math.round(o.points || 16), 6, 40); const P = (i) => { const a = (-90 + i * 360 / n) * Math.PI / 180; return [w / 2 + w / 2 * 0.9 * Math.cos(a), h / 2 + h / 2 * 0.9 * Math.sin(a)]; };
      let d = `M${f(P(0)[0])} ${f(P(0)[1])}`; for (let i = 1; i <= n; i++) { const [x, y] = P(i); const rx = w * 0.9 * Math.sin(Math.PI / n) * 0.56, ry = h * 0.9 * Math.sin(Math.PI / n) * 0.56; d += `A${f(rx)} ${f(ry)} 0 0 1 ${f(x)} ${f(y)}`; }
      return d + 'Z';
    }
    case 'blob': {
      const rnd = seeded(o.seed || 'blob'); const n = 7;
      const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2, k = 0.72 + rnd() * 0.28; return { x: 0.5 + 0.5 * k * Math.cos(a), y: 0.5 + 0.5 * k * Math.sin(a) }; });
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      return pathD(smoothNodes(pts.map((p) => ({ x: (p.x - x0) / (x1 - x0) * w, y: (p.y - y0) / (y1 - y0) * h })), true, 1.1), true);
    }
    default: return rectPath(w, h, r);
  }
}

/* ---------------- Paint (fills and gradients) ---------------- */
function colorParts(c) { const { r, g, b, a } = hexToRgb(c); return { rgb: `rgb(${r},${g},${b})`, a }; }
/** -> { ref: value for fill/stroke, defs: '<linearGradient …>' } */
function paint(p, id, w, h) {
  if (!p || p.type === 'none') return { ref: 'none', defs: '' };
  if (p.type === 'solid') { const c = colorParts(p.color); return { ref: c.rgb, op: c.a < 1 ? c.a : null, defs: '' }; }
  const stops = (p.stops || []).map((s) => { const c = colorParts(s.color); return `<stop offset="${f(clamp(s.at, 0, 1))}" stop-color="${c.rgb}"${c.a < 1 ? ` stop-opacity="${f(c.a)}"` : ''}/>`; }).join('');
  if (p.type === 'radial') { const R = Math.hypot(w, h) / 2; return { ref: `url(#${id})`, defs: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(w / 2)}" cy="${f(h / 2)}" r="${f(R)}">${stops}</radialGradient>` }; }
  const a = (p.angle ?? 90) * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a); const L = Math.abs(w / 2 * dx) + Math.abs(h / 2 * dy);
  return { ref: `url(#${id})`, defs: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f(w / 2 - dx * L)}" y1="${f(h / 2 - dy * L)}" x2="${f(w / 2 + dx * L)}" y2="${f(h / 2 + dy * L)}">${stops}</linearGradient>` };
}
export function paintCSS(p) { // for swatches in the UI
  if (!p || p.type === 'none') return 'transparent';
  if (p.type === 'solid') return p.color;
  const st = (p.stops || []).map((s) => `${s.color} ${Math.round(s.at * 100)}%`).join(', ');
  return p.type === 'radial' ? `radial-gradient(circle, ${st})` : `linear-gradient(${(p.angle ?? 90) + 90}deg, ${st})`;
}
function strokeAttrs(s, kind = 'shape') {
  if (!s || !(s.width > 0)) return ' stroke="none"';
  const c = colorParts(s.color); const w = s.width;
  const dash = s.dash === 'dash' ? ` stroke-dasharray="${f(w * 3)} ${f(w * 2)}"` : s.dash === 'dot' ? ` stroke-dasharray="0 ${f(w * 2)}" stroke-linecap="round"` : '';
  return ` stroke="${c.rgb}"${c.a < 1 ? ` stroke-opacity="${f(c.a)}"` : ''} stroke-width="${f(w)}"${dash}${kind === 'line' && !dash ? ' stroke-linecap="round"' : ''} stroke-linejoin="round"`;
}

/* ---------------- Text ---------------- */
let mctx = null;
const layoutCache = new Map();
export function clearTextCache() { layoutCache.clear(); }
export function fontCSS(it) { return `${it.italic ? 'italic ' : ''}${nearestWeight(it.font, it.weight || 400)} ${f(it.size)}px ${fontStack(it.font)}`; }
export function textOf(it) {
  const t = it.text ?? '';
  return it.case === 'upper' ? t.toUpperCase() : it.case === 'lower' ? t.toLowerCase() : it.case === 'title' ? t.toLowerCase().replace(/(^|\s)(\S)/g, (m, a, b) => a + b.toUpperCase()) : t;
}
/** Lines of a text item (wrapped to its width unless it grows with its text), and its height. */
export function layoutText(it) {
  const key = [it.text, it.font, it.weight, it.italic ? 1 : 0, f(it.size), it.spacing, it.lineHeight, it.autoW ? 'A' : f(it.w), it.case].join('|');
  const hit = layoutCache.get(key); if (hit) return hit;
  if (!mctx) mctx = (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(8, 8) : document.createElement('canvas')).getContext('2d');
  mctx.font = fontCSS(it); try { mctx.letterSpacing = f((it.spacing || 0) * it.size) + 'px'; } catch { /* older engines */ }
  const m = mctx.measureText('Hgy'); const asc = m.fontBoundingBoxAscent ?? it.size * 0.92, desc = m.fontBoundingBoxDescent ?? it.size * 0.24;
  const W = (s) => mctx.measureText(s).width; const lines = [];
  for (const para of textOf(it).split('\n')) {
    if (it.autoW || !para) { lines.push({ t: para, w: W(para) }); continue; }
    let line = '';
    for (const tok of para.match(/\S+\s*|\s+/g) || ['']) {
      if (line && W((line + tok).trimEnd()) > it.w + 0.5) { lines.push({ t: line.trimEnd(), w: W(line.trimEnd()) }); line = ''; }
      if (!line && W(tok.trimEnd()) > it.w + 0.5) { // a word longer than the box: break it
        let part = ''; for (const ch of tok) { if (part && W(part + ch) > it.w) { lines.push({ t: part, w: W(part) }); part = ''; } part += ch; } line = part;
      } else line += tok;
    }
    lines.push({ t: line.trimEnd(), w: W(line.trimEnd()) });
  }
  const lh = it.size * (it.lineHeight || 1.2);
  const res = { lines, lh, asc, desc, w: it.autoW ? Math.max(4, ...lines.map((l) => l.w)) : it.w, h: Math.max(lh, lines.length * lh) };
  if (layoutCache.size > 800) layoutCache.clear(); layoutCache.set(key, res);
  return res;
}
/** Updates a text item's box to fit its text (height always; width too when it grows with its text). */
export function fitText(it) { const L = layoutText(it); if (it.autoW) it.w = L.w; it.h = L.h; return it; }

function textSVG(it, id, defs) {
  const L = layoutText(it); const w = it.w;
  const anchor = it.align === 'center' ? 'middle' : it.align === 'right' ? 'end' : 'start';
  const ax = anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0;
  const fp = paint(it.fill, id + 'f', w, L.h); defs.push(fp.defs);
  let out = '';
  if (it.bg) { const pad = it.size * 0.22; const c = colorParts(it.bg); out += `<rect x="${f(-pad)}" y="${f(-pad * 0.6)}" width="${f(w + pad * 2)}" height="${f(L.h + pad * 1.2)}" rx="${f(it.size * 0.18)}" fill="${c.rgb}"${c.a < 1 ? ` fill-opacity="${f(c.a)}"` : ''}/>`; }
  const base = (i) => i * L.lh + (L.lh - (L.asc + L.desc)) / 2 + L.asc;
  const sp = (it.spacing || 0) * it.size;
  out += `<text font-family="${esc(fontStack(it.font))}" font-size="${f(it.size)}" font-weight="${nearestWeight(it.font, it.weight || 400)}"${it.italic ? ' font-style="italic"' : ''}${sp ? ` letter-spacing="${f(sp)}"` : ''} text-anchor="${anchor}" fill="${fp.ref}"${fp.op != null ? ` fill-opacity="${f(fp.op)}"` : ''}${it.stroke?.width > 0 ? strokeAttrs(it.stroke) + ' paint-order="stroke"' : ''} style="white-space:pre" xml:space="preserve">`;
  L.lines.forEach((ln, i) => { out += `<tspan x="${f(ax + (anchor === 'middle' ? sp / 2 : anchor === 'end' ? sp : 0))}" y="${f(base(i))}">${esc(ln.t) || ' '}</tspan>`; });
  out += '</text>';
  if (it.underline) {
    const th = Math.max(1, it.size * 0.06);
    L.lines.forEach((ln, i) => { if (!ln.t) return; const x0 = anchor === 'middle' ? (w - ln.w) / 2 : anchor === 'end' ? w - ln.w : 0; out += `<rect x="${f(x0)}" y="${f(base(i) + it.size * 0.1)}" width="${f(ln.w)}" height="${f(th)}" fill="${fp.ref}"/>`; });
  }
  return out;
}

/* ---------------- Photos ---------------- */
/** 4x5 color matrix for brightness, contrast, saturation and warmth (each -100..100). */
export function colorMatrix(fl = {}) {
  const b = (fl.bright || 0) / 100, c = (fl.contrast || 0) / 100, s = (fl.sat || 0) / 100, t = (fl.warm || 0) / 100;
  const S = 1 + s, lr = 0.2126, lg = 0.7152, lb = 0.0722;
  let M = [ // saturation
    [lr + (1 - lr) * S, lg - lg * S, lb - lb * S, 0, 0],
    [lr - lr * S, lg + (1 - lg) * S, lb - lb * S, 0, 0],
    [lr - lr * S, lg - lg * S, lb + (1 - lb) * S, 0, 0],
    [0, 0, 0, 1, 0]];
  const k = c >= 0 ? 1 + c * 1.5 : 1 + c * 0.8; const off = 0.5 * (1 - k) + b * 0.35;
  M = M.map((row, i) => (i < 3 ? [...row.slice(0, 4).map((v) => v * k), row[4] * k + off + (i === 0 ? t * 0.08 : i === 2 ? -t * 0.08 : t * 0.02)] : row));
  return M.flat().map(f).join(' ');
}
export const PHOTO_FILTERS = [
  ['none', 'Original', {}], ['vivid', 'Vivid', { sat: 35, contrast: 12 }], ['warm', 'Warm', { warm: 45, sat: 10 }], ['cool', 'Cool', { warm: -45 }],
  ['mono', 'Black and white', { sat: -100, contrast: 10 }], ['vintage', 'Vintage', { sat: -35, warm: 35, contrast: -12, bright: 6 }], ['fade', 'Faded', { contrast: -30, bright: 10, sat: -15 }],
  ['drama', 'Dramatic', { contrast: 40, sat: -10, bright: -6 }], ['bright', 'Bright', { bright: 22, contrast: 6 }], ['noir', 'Noir', { sat: -100, contrast: 45, bright: -8 }],
];
const neutralFilters = (fl) => !fl || !((fl.bright || 0) || (fl.contrast || 0) || (fl.sat || 0) || (fl.warm || 0) || (fl.blur || 0));
function imageSVG(it, id, defs, ctx) {
  const w = it.w, h = it.h; const clipD = it.mask ? shapePath(it.mask, w, h, { radius: it.radius, points: it.points, inner: it.inner, sides: it.sides, seed: it.id }) : shapePath('rect', w, h, { radius: it.radius });
  defs.push(`<clipPath id="${id}c"><path d="${clipD}"${it.mask === 'ring' ? ' clip-rule="evenodd"' : ''}/></clipPath>`);
  const url = it.asset ? ctx.assetURL?.(it.asset) : null;
  let body;
  if (url) {
    const c = it.crop || { x: 0, y: 0, w: 1, h: 1 }; const IW = w / c.w, IH = h / c.h;
    let flt = '';
    if (!neutralFilters(it.filters)) {
      defs.push(`<filter id="${id}i" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">${it.filters.blur ? `<feGaussianBlur stdDeviation="${f(it.filters.blur * Math.max(w, h) / 1000)}" edgeMode="duplicate"/>` : ''}<feColorMatrix type="matrix" values="${colorMatrix(it.filters)}"/></filter>`);
      flt = ` filter="url(#${id}i)"`;
    }
    body = `<image href="${esc(url)}" x="${f(-c.x * IW)}" y="${f(-c.y * IH)}" width="${f(IW)}" height="${f(IH)}" preserveAspectRatio="none"${flt}/>`;
  } else if (ctx.editor) { // an empty photo frame: shows where a photo goes
    const s = Math.min(w, h) * 0.22;
    body = `<rect width="${f(w)}" height="${f(h)}" fill="#e7eaf0"/><g transform="translate(${f(w / 2 - s / 2)} ${f(h / 2 - s / 2)}) scale(${f(s / 24)})" fill="none" stroke="#9aa3b2" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></g>`;
  } else body = `<rect width="${f(w)}" height="${f(h)}" fill="#e7eaf0"/>`;
  let out = `<g clip-path="url(#${id}c)">${body}</g>`;
  if (it.stroke?.width > 0) out += `<path d="${clipD}" fill="none"${strokeAttrs(it.stroke)}/>`;
  return out;
}

/* ---------------- Lines ---------------- */
function lineSVG(it) {
  const s = it.stroke || { color: '#000', width: 4 }; const w = Math.max(0.5, s.width); const [p1, p2] = it.pts;
  const dx = p2[0] - p1[0], dy = p2[1] - p1[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L; const size = Math.max(10, w * 3.4);
  const c = colorParts(s.color); const fillC = `fill="${c.rgb}"${c.a < 1 ? ` fill-opacity="${f(c.a)}"` : ''}`;
  let a = [...p1], b = [...p2]; let caps = '';
  const cap = (type, p, sx, sy) => { // sx, sy: direction pointing out of the line at this end
    if (type === 'arrow') { const bx = p[0] - sx * size, by = p[1] - sy * size; return `<path d="M${f(p[0])} ${f(p[1])}L${f(bx - sy * size * 0.62)} ${f(by + sx * size * 0.62)}L${f(bx + sy * size * 0.62)} ${f(by - sx * size * 0.62)}Z" ${fillC} stroke="${c.rgb}" stroke-width="${f(w * 0.5)}" stroke-linejoin="round"/>`; }
    if (type === 'open') { const bx = p[0] - sx * size, by = p[1] - sy * size; return `<path d="M${f(bx - sy * size * 0.62)} ${f(by + sx * size * 0.62)}L${f(p[0])} ${f(p[1])}L${f(bx + sy * size * 0.62)} ${f(by - sx * size * 0.62)}" fill="none"${strokeAttrs({ ...s, dash: 'solid' }, 'line')}/>`; }
    if (type === 'circle') return `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(w * 1.7)}" ${fillC}/>`;
    if (type === 'bar') return `<path d="M${f(p[0] - sy * size * 0.6)} ${f(p[1] + sx * size * 0.6)}L${f(p[0] + sy * size * 0.6)} ${f(p[1] - sx * size * 0.6)}" fill="none"${strokeAttrs({ ...s, dash: 'solid' }, 'line')}/>`;
    return '';
  };
  if (it.end && it.end !== 'none') { caps += cap(it.end, p2, ux, uy); if (it.end === 'arrow') b = [p2[0] - ux * size * 0.8, p2[1] - uy * size * 0.8]; }
  if (it.start && it.start !== 'none') { caps += cap(it.start, p1, -ux, -uy); if (it.start === 'arrow') a = [p1[0] + ux * size * 0.8, p1[1] + uy * size * 0.8]; }
  return `<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}" fill="none"${strokeAttrs(s, 'line')}/>` + caps;
}

/* ---------------- Items ---------------- */
function effectFilter(it, id, defs, box) {
  const sh = it.shadow; const blur = it.blur || 0; if (!(sh && sh.opacity > 0) && !blur) return '';
  const pad = (sh ? sh.blur * 2 + Math.abs(sh.x) + Math.abs(sh.y) : 0) + blur * 3 + 4;
  let prims = '';
  if (sh) {
    const c = colorParts(sh.color || '#000000');
    prims += `<feGaussianBlur in="SourceAlpha" stdDeviation="${f(sh.blur / 2)}" result="b"/><feOffset dx="${f(sh.x)}" dy="${f(sh.y)}" result="o"/><feFlood flood-color="${c.rgb}" flood-opacity="${f(clamp(sh.opacity, 0, 1))}"/><feComposite in2="o" operator="in" result="s"/>`;
    prims += sh.kind === 'glow' ? '<feMerge><feMergeNode in="s"/><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge>' : '<feMerge><feMergeNode in="s"/><feMergeNode in="SourceGraphic"/></feMerge>';
  }
  if (blur) prims += `<feGaussianBlur stdDeviation="${f(blur)}"/>`;
  defs.push(`<filter id="${id}e" filterUnits="userSpaceOnUse" x="${f(box.x - pad)}" y="${f(box.y - pad)}" width="${f(box.w + pad * 2)}" height="${f(box.h + pad * 2)}" color-interpolation-filters="sRGB">${prims}</filter>`);
  return ` filter="url(#${id}e)"`;
}
function itemBox(it) { // axis-aligned bounds (for filter regions), with room for outlines and the text as it is laid out now
  let { x, y, w, h } = it; const sw0 = it.stroke?.width || 0;
  if (it.type === 'text') { const L = layoutText(it); const m = it.size * 0.25 + sw0; h = Math.max(h, L.h); x -= m; y -= m; w += m * 2; h += m * 2; }
  else if (sw0) { x -= sw0; y -= sw0; w += sw0 * 2; h += sw0 * 2; }
  const c = { x: x + w / 2, y: y + h / 2 }; const a = (it.rot || 0) * Math.PI / 180; const cw = Math.abs(Math.cos(a)), sw = Math.abs(Math.sin(a));
  const W = w * cw + h * sw, H = w * sw + h * cw; return { x: c.x - W / 2, y: c.y - H / 2, w: W, h: H };
}
export function itemSVG(it, ctx, defs) {
  if (it.hidden || ctx.skip?.has(it.id)) return '';
  const id = (ctx.idp || 'd') + it.id; let inner = '';
  if (it.type === 'group') {
    inner = it.children.map((c) => itemSVG(c, ctx, defs)).join('');
    return `<g data-id="${it.id}"${it.opacity < 1 ? ` opacity="${f(it.opacity)}"` : ''}${it.blend && it.blend !== 'normal' ? ` style="mix-blend-mode:${it.blend}"` : ''}${effectFilter(it, id, defs, itemBox(it))}>${inner}</g>`;
  }
  const w = it.w, h = it.h;
  if (it.type === 'shape') {
    const fp = paint(it.fill, id + 'f', w, h); defs.push(fp.defs);
    inner = `<path d="${shapePath(it.shape, w, h, { radius: it.radius, sides: it.sides, points: it.points, inner: it.inner, seed: it.seed || it.id })}" fill="${fp.ref}"${fp.op != null ? ` fill-opacity="${f(fp.op)}"` : ''}${it.shape === 'ring' ? ' fill-rule="evenodd"' : ''}${strokeAttrs(it.stroke)}/>`;
  } else if (it.type === 'path') {
    const fp = paint(it.closed ? it.fill : { type: 'none' }, id + 'f', w, h); defs.push(fp.defs);
    inner = `<path d="${pathD(it.nodes, it.closed)}" fill="${fp.ref}"${fp.op != null ? ` fill-opacity="${f(fp.op)}"` : ''}${strokeAttrs(it.stroke, 'line')}/>`;
  } else if (it.type === 'line') inner = lineSVG(it);
  else if (it.type === 'text') inner = textSVG(it, id, defs);
  else if (it.type === 'image') inner = imageSVG(it, id, defs, ctx);
  else if (it.type === 'icon') {
    const data = ctx.icons?.[it.icon]; const c = colorParts(it.color || '#000');
    inner = data ? `<g transform="scale(${f(w / 24)} ${f(h / 24)})" fill="none" stroke="${c.rgb}" stroke-width="${f(it.sw || 2)}" stroke-linecap="round" stroke-linejoin="round">${data}</g>` : `<circle cx="${f(w / 2)}" cy="${f(h / 2)}" r="${f(Math.min(w, h) / 2.4)}" fill="none" stroke="${c.rgb}" stroke-width="${f(Math.min(w, h) / 12)}"/>`;
  }
  // The editor adds an invisible box so a click anywhere on the item selects it (text, thin lines, outlines).
  let hit = '';
  if (ctx.editor) hit = it.type === 'line' ? `<path d="M${f(it.pts[0][0])} ${f(it.pts[0][1])}L${f(it.pts[1][0])} ${f(it.pts[1][1])}" stroke="transparent" stroke-width="${f(Math.max(16 / (ctx.zoom || 1), (it.stroke?.width || 0) + 8))}"/>` : `<rect width="${f(w)}" height="${f(h)}" fill="transparent"/>`;
  const tf = `translate(${f(it.x + w / 2)} ${f(it.y + h / 2)})${it.rot ? ` rotate(${f(it.rot)})` : ''}${it.flipX || it.flipY ? ` scale(${it.flipX ? -1 : 1} ${it.flipY ? -1 : 1})` : ''} translate(${f(-w / 2)} ${f(-h / 2)})`;
  const ghost = ctx.ghost?.has(it.id) ? ' opacity="0"' : '';
  return `<g data-id="${it.id}"${it.opacity < 1 ? ` opacity="${f(it.opacity)}"` : ''}${it.blend && it.blend !== 'normal' ? ` style="mix-blend-mode:${it.blend}"` : ''}${effectFilter(it, id, defs, itemBox(it))}><g transform="${tf}"${ghost}>${hit}${inner}</g></g>`;
}
function bgSVG(page, ctx, defs) {
  const bg = page.bg; const id = (ctx.idp || 'd') + 'bg' + page.id;
  if (!bg || bg.type === 'none') return '';
  if (bg.type === 'image') {
    const url = bg.asset ? ctx.assetURL?.(bg.asset) : null; if (!url) return `<rect width="${page.w}" height="${page.h}" fill="#e7eaf0"/>`;
    return `<image href="${esc(url)}" width="${page.w}" height="${page.h}" preserveAspectRatio="xMidYMid slice"/>`;
  }
  const p = paint(bg, id, page.w, page.h); defs.push(p.defs);
  return `<rect width="${page.w}" height="${page.h}" fill="${p.ref}"/>`;
}
/** The inside of a page's <svg>: definitions, background and items. */
export function renderPage(page, ctx = {}) {
  const defs = []; const bg = bgSVG(page, ctx, defs); const items = page.items.map((it) => itemSVG(it, ctx, defs)).join('');
  const d = defs.filter(Boolean).join('');
  return (d ? `<defs>${d}</defs>` : '') + bg + items;
}
/** A complete standalone SVG document for a page. */
export function pageSVG(page, ctx = {}, { width = page.w, height = page.h, style = '' } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${f(width)}" height="${f(height)}" viewBox="0 0 ${page.w} ${page.h}">${style ? `<style>${style}</style>` : ''}${renderPage(page, ctx)}</svg>`;
}
export function fontsUsed(pages) {
  const set = new Set(); for (const pg of pages) walk(pg.items, (it) => { if (it.type === 'text') set.add(it.font); }); return [...set];
}
export function assetsUsed(pages) {
  const set = new Set(); for (const pg of pages) { if (pg.bg?.type === 'image' && pg.bg.asset) set.add(pg.bg.asset); walk(pg.items, (it) => { if (it.type === 'image' && it.asset) set.add(it.asset); }); } return [...set];
}
