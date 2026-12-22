// Enterprise Design: the document model and its geometry. Pure data and math, no drawing.
// A design has pages; a page has items in back-to-front order. Every item has a box (x, y, w, h) in page
// pixels, a rotation in degrees around the box center, and optional flips. Groups keep their children in
// page coordinates, so moving or scaling a group just moves or scales the children.

export const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DEG = Math.PI / 180;

/* ---------------- Page sizes ---------------- */
// Print sizes are in CSS pixels (96 per inch). Exports scale them up for print quality (300 DPI).
export const FORMATS = [
  { id: 'ig-post', name: 'Instagram post', group: 'Social media', w: 1080, h: 1080 },
  { id: 'ig-portrait', name: 'Instagram portrait', group: 'Social media', w: 1080, h: 1350 },
  { id: 'story', name: 'Story, Reel or TikTok', group: 'Social media', w: 1080, h: 1920 },
  { id: 'fb-post', name: 'Facebook post', group: 'Social media', w: 1200, h: 630 },
  { id: 'x-post', name: 'X (Twitter) post', group: 'Social media', w: 1600, h: 900 },
  { id: 'pin', name: 'Pinterest pin', group: 'Social media', w: 1000, h: 1500 },
  { id: 'yt-thumb', name: 'YouTube thumbnail', group: 'Video and streaming', w: 1280, h: 720 },
  { id: 'yt-banner', name: 'YouTube banner', group: 'Video and streaming', w: 2560, h: 1440 },
  { id: 'fb-cover', name: 'Facebook cover', group: 'Banners and headers', w: 1640, h: 624 },
  { id: 'li-banner', name: 'LinkedIn banner', group: 'Banners and headers', w: 1584, h: 396 },
  { id: 'email-header', name: 'Email header', group: 'Banners and headers', w: 1200, h: 400 },
  { id: 'web-banner', name: 'Website hero', group: 'Banners and headers', w: 1920, h: 800 },
  { id: 'a4', name: 'A4 flyer or document', group: 'Print', w: 794, h: 1123, print: '210 × 297 mm' },
  { id: 'letter', name: 'US Letter flyer', group: 'Print', w: 816, h: 1056, print: '8.5 × 11 in' },
  { id: 'a3', name: 'Poster (A3)', group: 'Print', w: 1123, h: 1587, print: '297 × 420 mm' },
  { id: 'poster', name: 'Poster 18 × 24 in', group: 'Print', w: 1728, h: 2304, print: '18 × 24 in' },
  { id: 'card', name: 'Business card', group: 'Print', w: 336, h: 192, print: '3.5 × 2 in' },
  { id: 'card-eu', name: 'Business card (EU)', group: 'Print', w: 321, h: 208, print: '85 × 55 mm' },
  { id: 'invite', name: 'Invitation 5 × 7 in', group: 'Print', w: 480, h: 672, print: '5 × 7 in' },
  { id: 'postcard', name: 'Postcard 6 × 4 in', group: 'Print', w: 576, h: 384, print: '6 × 4 in' },
  { id: 'certificate', name: 'Certificate (A4 landscape)', group: 'Print', w: 1123, h: 794, print: '297 × 210 mm' },
  { id: 'logo', name: 'Logo', group: 'Brand', w: 1000, h: 1000 },
  { id: 'app-icon', name: 'App icon', group: 'Brand', w: 1024, h: 1024 },
  { id: 'slide', name: 'Presentation slide', group: 'Other', w: 1920, h: 1080 },
  { id: 'wallpaper', name: 'Desktop wallpaper', group: 'Other', w: 2560, h: 1440 },
  { id: 'phone', name: 'Phone wallpaper', group: 'Other', w: 1170, h: 2532 },
];
export const formatById = (id) => FORMATS.find((f) => f.id === id) || null;
export const formatFor = (w, h) => FORMATS.find((f) => f.w === w && f.h === h) || null;
export const isPrint = (page) => !!formatFor(page.w, page.h)?.print;

/* ---------------- Items ---------------- */
export const solid = (color) => ({ type: 'solid', color });
export const linear = (angle, ...colors) => ({ type: 'linear', angle, stops: colors.map((c, i) => ({ at: colors.length > 1 ? i / (colors.length - 1) : 0, color: c })) });
export const radial = (...colors) => ({ type: 'radial', angle: 0, stops: colors.map((c, i) => ({ at: colors.length > 1 ? i / (colors.length - 1) : 0, color: c })) });

const BASE = { rot: 0, opacity: 1, blend: 'normal', locked: false, hidden: false, flipX: false, flipY: false, shadow: null, blur: 0 };
export function newItem(type, p = {}) {
  const it = { id: uid(), type, x: 0, y: 0, w: 200, h: 200, ...BASE };
  if (type === 'shape') Object.assign(it, { shape: 'rect', radius: 0, sides: 6, points: 5, inner: 0.5, fill: solid('#4f86ff'), stroke: null });
  else if (type === 'line') Object.assign(it, { h: 0, pts: [[0, 0], [p.w ?? 300, 0]], stroke: { color: '#16181d', width: 6, dash: 'solid' }, start: 'none', end: 'none' });
  else if (type === 'path') Object.assign(it, { nodes: [], closed: false, fill: { type: 'none' }, stroke: { color: '#16181d', width: 6, dash: 'solid' } });
  else if (type === 'text') Object.assign(it, { w: 600, h: 80, text: 'Your text', font: 'Inter', weight: 400, italic: false, size: 64, lineHeight: 1.2, spacing: 0, align: 'left', case: 'none', underline: false, fill: solid('#16181d'), stroke: null, autoW: false, bg: null });
  else if (type === 'image') Object.assign(it, { asset: null, iw: 0, ih: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, mask: null, radius: 0, filters: { bright: 0, contrast: 0, sat: 0, warm: 0, blur: 0 }, stroke: null });
  else if (type === 'icon') Object.assign(it, { icon: 'heart', color: '#16181d', sw: 2 });
  else if (type === 'group') Object.assign(it, { children: [] });
  Object.assign(it, p);
  if (type === 'group') fitGroup(it);
  return it;
}
export const TYPE_NAMES = { shape: 'Shape', line: 'Line', path: 'Drawing', text: 'Text', image: 'Photo', icon: 'Icon', group: 'Group' };
export function itemName(it) {
  if (it.name) return it.name;
  if (it.type === 'text') return (it.text || 'Text').split('\n')[0].slice(0, 32) || 'Text';
  if (it.type === 'shape') return SHAPE_NAMES[it.shape] || 'Shape';
  if (it.type === 'icon') return 'Icon: ' + it.icon;
  if (it.type === 'image') return it.asset ? 'Photo' : 'Photo frame';
  return TYPE_NAMES[it.type] || 'Item';
}
export const SHAPE_NAMES = { rect: 'Rectangle', ellipse: 'Circle', triangle: 'Triangle', rtriangle: 'Right triangle', diamond: 'Diamond', polygon: 'Polygon', star: 'Star', heart: 'Heart', speech: 'Speech bubble', arrow: 'Arrow', plus: 'Plus', ring: 'Ring', semicircle: 'Half circle', parallelogram: 'Parallelogram', badge: 'Badge', blob: 'Blob', cloud: 'Cloud', burst: 'Burst' };

export function newPage(w, h, p = {}) { return { id: uid(), name: '', w, h, bg: solid('#ffffff'), items: [], ...p }; }
export function newDesign(title, w, h, p = {}) { return { id: uid(), title: title || 'Untitled design', pages: [newPage(w, h)], palette: [], created: Date.now(), updated: Date.now(), ...p }; }

/* ---------------- Walking and finding ---------------- */
export function walk(items, fn, parent = null) {
  for (let i = 0; i < items.length; i++) { const it = items[i]; if (fn(it, parent, i) === false) return false; if (it.type === 'group' && walk(it.children, fn, it) === false) return false; }
  return true;
}
/** { item, list, index, parent } for an id anywhere in the page (inside groups too). */
export function findItem(page, id) {
  let res = null;
  const look = (list, parent) => { for (let i = 0; i < list.length; i++) { const it = list[i]; if (it.id === id) { res = { item: it, list, index: i, parent }; return true; } if (it.type === 'group' && look(it.children, it)) return true; } return false; };
  look(page.items, null); return res;
}
export const topLevelOf = (page, id) => { for (const it of page.items) { if (it.id === id) return it; if (it.type === 'group') { let hit = false; walk(it.children, (c) => { if (c.id === id) { hit = true; return false; } }); if (hit) return it; } } return null; };

/* ---------------- Geometry ---------------- */
export const center = (it) => ({ x: it.x + it.w / 2, y: it.y + it.h / 2 });
export function rotatePoint(px, py, cx, cy, deg) { const a = deg * DEG, c = Math.cos(a), s = Math.sin(a), dx = px - cx, dy = py - cy; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }; }
/** The four corners of an item's box in page coordinates (rotation included), clockwise from top-left. */
export function corners(it) {
  const c = center(it); const pts = [[it.x, it.y], [it.x + it.w, it.y], [it.x + it.w, it.y + it.h], [it.x, it.y + it.h]];
  return it.rot ? pts.map(([x, y]) => rotatePoint(x, y, c.x, c.y, it.rot)) : pts.map(([x, y]) => ({ x, y }));
}
/** Axis-aligned bounds in page coordinates. */
export function aabb(it) {
  if (it.type === 'group') return unionBox(it.children.filter((c) => !c.hidden));
  const cs = corners(it); const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
}
export function unionBox(items) {
  if (!items.length) return { x: 0, y: 0, w: 0, h: 0 };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) { const b = aabb(it); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function fitGroup(g) { const b = unionBox(g.children); Object.assign(g, { x: b.x, y: b.y, w: b.w, h: b.h, rot: 0 }); return g; }
/** Page point -> the item's own unrotated, unflipped box coordinates (0..w, 0..h). */
export function toLocal(it, px, py) {
  const c = center(it); const p = it.rot ? rotatePoint(px, py, c.x, c.y, -it.rot) : { x: px, y: py };
  let lx = p.x - it.x, ly = p.y - it.y; if (it.flipX) lx = it.w - lx; if (it.flipY) ly = it.h - ly; return { x: lx, y: ly };
}
export function toPage(it, lx, ly) {
  if (it.flipX) lx = it.w - lx; if (it.flipY) ly = it.h - ly;
  const p = { x: it.x + lx, y: it.y + ly }; if (!it.rot) return p; const c = center(it); return rotatePoint(p.x, p.y, c.x, c.y, it.rot);
}

export function moveItem(it, dx, dy) { it.x += dx; it.y += dy; if (it.type === 'group') for (const c of it.children) moveItem(c, dx, dy); }
/**
 * Scales an item about a page point (ox, oy). Rotated items keep their rotation; their centers move.
 * Text gets a bigger font when scaled evenly, and a wider or narrower box when stretched.
 */
export function scaleItem(it, ox, oy, sx, sy) {
  if (it.type === 'group') { for (const c of it.children) scaleItem(c, ox, oy, sx, sy); fitGroup(it); return; }
  const c = center(it); const ncx = ox + (c.x - ox) * sx, ncy = oy + (c.y - oy) * sy;
  // A rotated box stretched along page axes: stretch along its own axes by the matching amounts.
  let kx = sx, ky = sy;
  if (it.rot && sx !== sy) { const a = Math.abs(Math.cos(it.rot * DEG)), b = Math.abs(Math.sin(it.rot * DEG)); kx = a * sx + b * sy; ky = b * sx + a * sy; }
  const even = Math.abs(kx - ky) < 1e-6;
  if (it.type === 'text') {
    if (even) { it.size = Math.max(1, it.size * kx); if (it.stroke) it.stroke = { ...it.stroke, width: it.stroke.width * kx }; }
    it.w = Math.max(4, it.w * kx); it.h = it.h * (even ? kx : 1);
  } else {
    const nw = Math.max(it.type === 'line' ? 0 : 1, it.w * kx), nh = Math.max(it.type === 'line' ? 0 : 1, it.h * ky);
    const fx = it.w ? nw / it.w : 1, fy = it.h ? nh / it.h : 1;
    if (it.type === 'line') it.pts = it.pts.map(([x, y]) => [x * fx, y * fy]);
    if (it.type === 'path') it.nodes = it.nodes.map((n) => scaleNode(n, fx, fy));
    if (it.type === 'shape' && even) it.radius = (it.radius || 0) * kx;
    if (it.type === 'image' && even) it.radius = (it.radius || 0) * kx;
    if (even && it.stroke && it.type !== 'icon') it.stroke = { ...it.stroke, width: it.stroke.width * kx };
    it.w = nw; it.h = nh;
  }
  if (even && it.shadow) it.shadow = { ...it.shadow, x: it.shadow.x * kx, y: it.shadow.y * kx, blur: it.shadow.blur * kx };
  it.x = ncx - it.w / 2; it.y = ncy - it.h / 2;
}
const scaleNode = (n, fx, fy) => ({ ...n, x: n.x * fx, y: n.y * fy, ix: n.ix == null ? null : n.ix * fx, iy: n.iy == null ? null : n.iy * fy, ox: n.ox == null ? null : n.ox * fx, oy: n.oy == null ? null : n.oy * fy });
export function rotateItem(it, cx, cy, deg) {
  if (it.type === 'group') { for (const c of it.children) rotateItem(c, cx, cy, deg); fitGroup(it); return; }
  const c = center(it); const p = rotatePoint(c.x, c.y, cx, cy, deg);
  it.x = p.x - it.w / 2; it.y = p.y - it.h / 2; it.rot = normDeg((it.rot || 0) + deg);
}
export const normDeg = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };

export function cloneItem(it, keepIds = false) {
  const c = JSON.parse(JSON.stringify(it));
  if (!keepIds) walk([c], (x) => { x.id = uid(); });
  return c;
}

/* ---------------- Paths ---------------- */
/** SVG path data for nodes with optional bezier handles ({x, y, ix, iy, ox, oy}). */
export function pathD(nodes, closed) {
  if (!nodes.length) return '';
  const f = (v) => Math.round(v * 100) / 100;
  let d = `M${f(nodes[0].x)} ${f(nodes[0].y)}`;
  const seg = (a, b) => {
    const c1x = a.ox ?? a.x, c1y = a.oy ?? a.y, c2x = b.ix ?? b.x, c2y = b.iy ?? b.y;
    return (a.ox == null && b.ix == null) ? `L${f(b.x)} ${f(b.y)}` : `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(b.x)} ${f(b.y)}`;
  };
  for (let i = 1; i < nodes.length; i++) d += seg(nodes[i - 1], nodes[i]);
  if (closed && nodes.length > 2) d += seg(nodes[nodes.length - 1], nodes[0]) + 'Z';
  return d;
}
export function bezierPoint(a, b, t) {
  const p0 = [a.x, a.y], p1 = [a.ox ?? a.x, a.oy ?? a.y], p2 = [b.ix ?? b.x, b.iy ?? b.y], p3 = [b.x, b.y]; const u = 1 - t;
  return { x: u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], y: u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1] };
}
/** Points along the path (for bounds and hit tests). */
export function samplePath(nodes, closed, steps = 16) {
  const out = []; if (!nodes.length) return out; out.push({ x: nodes[0].x, y: nodes[0].y });
  const n = closed ? nodes.length : nodes.length - 1;
  for (let i = 0; i < n; i++) { const a = nodes[i], b = nodes[(i + 1) % nodes.length]; for (let k = 1; k <= steps; k++) out.push(bezierPoint(a, b, k / steps)); }
  return out;
}
/** Re-fits a path item's box to its drawn curve without moving it on the page (rotation included). */
export function normalizePath(it) {
  const pts = samplePath(it.nodes, it.closed); if (!pts.length) return it;
  const x0 = Math.min(...pts.map((p) => p.x)), y0 = Math.min(...pts.map((p) => p.y));
  const w2 = Math.max(1, Math.max(...pts.map((p) => p.x)) - x0), h2 = Math.max(1, Math.max(...pts.map((p) => p.y)) - y0);
  refitBox(it, x0, y0, w2, h2, (dx, dy) => { it.nodes = it.nodes.map((n) => ({ ...n, x: n.x - dx, y: n.y - dy, ix: n.ix == null ? null : n.ix - dx, iy: n.iy == null ? null : n.iy - dy, ox: n.ox == null ? null : n.ox - dx, oy: n.oy == null ? null : n.oy - dy })); });
  return it;
}
export function normalizeLine(it) {
  const xs = it.pts.map((p) => p[0]), ys = it.pts.map((p) => p[1]); const x0 = Math.min(...xs), y0 = Math.min(...ys);
  refitBox(it, x0, y0, Math.max(...xs) - x0, Math.max(...ys) - y0, (dx, dy) => { it.pts = it.pts.map(([x, y]) => [x - dx, y - dy]); });
  return it;
}
// Moves the local origin to (x0, y0) and sets the box to w2 x h2, keeping every point where it is on the page.
function refitBox(it, x0, y0, w2, h2, shift) {
  if (it.flipX || it.flipY) { // bake flips into the points first
    const W = it.w, H = it.h;
    if (it.type === 'path') it.nodes = it.nodes.map((n) => ({ ...n, x: it.flipX ? W - n.x : n.x, y: it.flipY ? H - n.y : n.y, ix: n.ix == null ? null : it.flipX ? W - n.ix : n.ix, iy: n.iy == null ? null : it.flipY ? H - n.iy : n.iy, ox: n.ox == null ? null : it.flipX ? W - n.ox : n.ox, oy: n.oy == null ? null : it.flipY ? H - n.oy : n.oy }));
    if (it.type === 'line') it.pts = it.pts.map(([x, y]) => [it.flipX ? W - x : x, it.flipY ? H - y : y]);
    const fx = it.flipX, fy = it.flipY; it.flipX = it.flipY = false;
    if (fx) x0 = W - x0 - w2; if (fy) y0 = H - y0 - h2;
  }
  const c = center(it); const a = (it.rot || 0) * DEG, cs = Math.cos(a), sn = Math.sin(a);
  // New center = old center + R * ((x0 + w2/2, y0 + h2/2) - (w/2, h/2))
  const vx = x0 + w2 / 2 - it.w / 2, vy = y0 + h2 / 2 - it.h / 2;
  const ncx = c.x + vx * cs - vy * sn, ncy = c.y + vx * sn + vy * cs;
  shift(x0, y0); it.w = w2; it.h = h2; it.x = ncx - w2 / 2; it.y = ncy - h2 / 2;
}
/** Smooth path through points (freehand drawing): Catmull-Rom turned into bezier handles. */
export function smoothNodes(pts, closed = false, tension = 0.5) {
  const n = pts.length; const P = (i) => pts[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  return pts.map((p, i) => {
    const a = P(i - 1), b = P(i + 1); const tx = (b.x - a.x) * tension / 3 * 1.0, ty = (b.y - a.y) * tension / 3 * 1.0;
    const first = !closed && i === 0, last = !closed && i === n - 1;
    return { x: p.x, y: p.y, ix: first ? null : p.x - tx, iy: first ? null : p.y - ty, ox: last ? null : p.x + tx, oy: last ? null : p.y + ty };
  });
}
/** Ramer-Douglas-Peucker: drops points that add nothing to the line's shape. */
export function simplify(pts, tol = 1.5) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop(); let maxD = 0, idx = -1; const A = pts[s], B = pts[e]; const dx = B.x - A.x, dy = B.y - A.y; const L = Math.hypot(dx, dy) || 1;
    for (let i = s + 1; i < e; i++) { const d = Math.abs(dy * pts[i].x - dx * pts[i].y + B.x * A.y - B.y * A.x) / L; if (d > maxD) { maxD = d; idx = i; } }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/* ---------------- Colors ---------------- */
export function hexToRgb(hex) { let h = String(hex || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h.slice(0, 6), 16) || 0; return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 }; }
export const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
export function luminance(hex) { const { r, g, b } = hexToRgb(hex); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); }
export function contrastRatio(a, b) { const la = luminance(a), lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); }
export function rgbToHsl(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2; if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return { h, s, l }; }
export function hslToHex(h, s, l) { h = ((h % 360) + 360) % 360; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255); }
/**
 * A darker or lighter version of the color that reads at least `target`:1 against `bg` (WCAG). It tries the
 * expected direction first (lighter on dark backgrounds), then the other one, and changes the color as little as it can.
 */
export function readableOn(color, bg, target = 4.5) {
  if (contrastRatio(color, bg) >= target) return color;
  const { r, g, b } = hexToRgb(color); const hsl = rgbToHsl(r, g, b); const darkBg = luminance(bg) < 0.4;
  for (const up of darkBg ? [true, false] : [false, true]) {
    for (let i = 1; i <= 20; i++) { const l = up ? hsl.l + i * 0.05 : hsl.l - i * 0.05; if (l > 1.0001 || l < -0.0001) break; const c = hslToHex(hsl.h, hsl.s, clamp(l, 0, 1)); if (contrastRatio(c, bg) >= target) return c; }
  }
  return contrastRatio('#ffffff', bg) >= contrastRatio('#000000', bg) ? '#ffffff' : '#000000';
}
/** Every solid color a page uses, most used first. */
export function colorsUsed(pages) {
  const count = new Map(); const add = (c) => { if (typeof c === 'string' && /^#[0-9a-f]{6}/i.test(c)) { c = c.slice(0, 7).toLowerCase(); count.set(c, (count.get(c) || 0) + 1); } };
  const paint = (p) => { if (!p) return; if (p.type === 'solid') add(p.color); else if (p.stops) p.stops.forEach((s) => add(s.color)); };
  for (const pg of pages) { paint(pg.bg); walk(pg.items, (it) => { paint(it.fill); if (it.stroke) add(it.stroke.color); if (it.type === 'icon') add(it.color); if (it.bg) add(it.bg); }); }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
/** Replaces colors everywhere (map: old hex -> new hex). Keeps any alpha suffix. */
export function recolor(pages, map) {
  const sw = (c) => { if (typeof c !== 'string') return c; const k = c.slice(0, 7).toLowerCase(); return map[k] ? map[k] + c.slice(7) : c; };
  const paint = (p) => { if (!p) return; if (p.type === 'solid') p.color = sw(p.color); else if (p.stops) p.stops.forEach((s) => { s.color = sw(s.color); }); };
  for (const pg of pages) { paint(pg.bg); walk(pg.items, (it) => { paint(it.fill); if (it.stroke) it.stroke.color = sw(it.stroke.color); if (it.type === 'icon') it.color = sw(it.color); if (it.bg) it.bg = sw(it.bg); }); }
}
/**
 * Maps a design's colors onto a palette by what each color does. Backgrounds go to the palette's lightest or darkest
 * color (or its most colorful one, when the background was colorful), text to the end of the palette that reads on
 * them, and accents (shapes, icons, lines) to its most colorful colors, biggest first, never to the background color.
 */
export function paletteMap(pages, palette) {
  const norm = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7).toLowerCase() : null);
  const P = [...new Set(palette.map(norm).filter(Boolean))].sort((a, b) => luminance(a) - luminance(b));
  const map = {}; if (P.length < 2) return map;
  const chroma = (c) => { const { r, g, b } = hexToRgb(c); return (Math.max(r, g, b) - Math.min(r, g, b)) / 255; };
  const dark = P[0], light = P[P.length - 1];
  const mids = P.slice(1, -1).sort((a, b) => chroma(b) - chroma(a));
  const role = {}; // color -> area it covers as background, text and accent
  const add = (c, a, r) => { c = norm(c); if (!c) return; (role[c] ||= { bg: 0, text: 0, accent: 0 })[r] += a; };
  const colorsOf = (p) => (!p ? [] : p.type === 'solid' ? [p.color] : p.stops ? p.stops.map((x) => x.color) : []);
  let mainBg = null, mainArea = 0;
  for (const pg of pages) {
    const A = pg.w * pg.h; const bgc = colorsOf(pg.bg);
    for (const c of bgc) add(c, A / bgc.length, 'bg');
    if (bgc.length && A > mainArea) { mainArea = A; mainBg = norm(bgc[0]); }
    walk(pg.items, (it) => {
      const a = Math.max(1, it.w * it.h);
      if (it.type === 'group') return;
      if (it.type === 'text') { for (const c of colorsOf(it.fill)) add(c, a, 'text'); if (it.stroke) add(it.stroke.color, a * 0.3, 'text'); if (it.bg) add(it.bg, a, 'accent'); return; }
      if (it.type === 'icon') { add(it.color, a * 0.3, 'accent'); return; }
      if (it.type === 'line') { if (it.stroke) add(it.stroke.color, a * 0.1 + 1, 'accent'); return; }
      const big = a >= A * 0.6; const fc = colorsOf(it.fill);
      for (const c of fc) add(c, a / fc.length, big ? 'bg' : 'accent');
      if (it.stroke) add(it.stroke.color, a * 0.1, 'accent');
    });
  }
  const total = (c) => role[c].bg + role[c].text + role[c].accent;
  const roleOf = (c) => { const r = role[c]; return r.bg >= r.text && r.bg >= r.accent ? 'bg' : r.text >= r.accent ? 'text' : 'accent'; };
  const colors = Object.keys(role).sort((a, b) => total(b) - total(a));
  const colorful = (c) => chroma(c) > 0.3 && luminance(c) > 0.06 && luminance(c) < 0.8;
  const usedMids = new Set(); const nextMid = (avoid = []) => { // the most colorful one left that also stands out on the background
    const ok = (m) => !avoid.includes(m) && avoid.every((x) => contrastRatio(m, x) >= 1.4);
    const score = (m) => chroma(m) * (avoid[0] ? Math.min(1, contrastRatio(m, avoid[0]) / 2.5) : 1);
    const best = (list) => list.filter(ok).sort((x, y) => score(y) - score(x))[0];
    const m = best(mids.filter((x) => !usedMids.has(x))) || best(mids); if (m) usedMids.add(m); return m || null;
  };
  // Backgrounds first: the main one decides which end of the palette the page sits on.
  const bgs = colors.filter((c) => roleOf(c) === 'bg'); if (mainBg && bgs.includes(mainBg)) bgs.sort((a, b) => (b === mainBg) - (a === mainBg));
  const lightEnd = [...P].reverse(); const darkEnd = P; let li = 0, di = 0;
  for (const c of bgs) {
    let to = null; if (colorful(c)) to = nextMid();
    if (!to) to = luminance(c) >= 0.35 ? lightEnd[Math.min(li++, P.length - 1)] : darkEnd[Math.min(di++, P.length - 1)];
    map[c] = to;
  }
  const newBg = mainBg ? map[mainBg] || mainBg : light;
  const readable = (c) => (contrastRatio(dark, newBg) >= contrastRatio(light, newBg) ? dark : light);
  for (const c of colors) {
    if (map[c]) continue; const r = roleOf(c);
    if (r === 'text') {
      if (colorful(c)) { const m = nextMid([newBg]); if (m && contrastRatio(m, newBg) >= 3) { map[c] = m; continue; } }
      // keep light text light and dark text dark (it may sit on a shape); text on the page itself is checked afterwards
      map[c] = luminance(c) >= 0.5 ? light : dark; if (contrastRatio(map[c], newBg) < 1.6 && role[c].text > 0) map[c] = readable(c);
    } else { // accents
      if (!colorful(c) && chroma(c) < 0.12) { // grays and near-black or near-white stay neutral, and stay visible
        const ends = luminance(c) < 0.2 ? [dark, P[1]] : luminance(c) > 0.75 ? [light, P[P.length - 2]] : [];
        const to = ends.find((x) => contrastRatio(x, newBg) >= 1.3); if (to) map[c] = to; continue;
      }
      map[c] = nextMid([newBg]) || readable(c);
    }
  }
  for (const k of Object.keys(map)) if (map[k] === k) delete map[k];
  return map;
}
/** The color behind a text item: its own highlight, else the top-most filled shape under its middle, else the page background. Null when a photo is behind it. */
export function colorBehind(pg, t) {
  if (t.bg) return t.bg.slice(0, 7);
  const avg = (p) => { if (p.type === 'solid') return p.color.slice(0, 7); const cs = p.stops.map((x) => hexToRgb(x.color)); const m = (k) => cs.reduce((a, c) => a + c[k], 0) / cs.length; return rgbToHex(m('r'), m('g'), m('b')); };
  const list = []; walk(pg.items, (it) => { list.push(it); }); const c = center(t);
  for (let i = list.indexOf(t) - 1; i >= 0; i--) {
    const it = list[i]; if (it.hidden || !['shape', 'image', 'path'].includes(it.type)) continue;
    const b = aabb(it); if (c.x < b.x || c.x > b.x + b.w || c.y < b.y || c.y > b.y + b.h) continue;
    if (it.type === 'image') return it.asset ? null : '#d9dde3';
    if ((it.opacity ?? 1) < 0.5 || !it.fill || it.fill.type === 'none' || (it.type === 'path' && !it.closed)) continue;
    return avg(it.fill);
  }
  const bg = pg.bg; if (!bg || bg.type === 'none') return '#ffffff'; if (bg.type === 'image') return null;
  return avg(bg);
}
/** Makes text that is hard to read on what's behind it just dark or light enough. Returns how many changed. */
export function fixTextContrast(pages, prefer = []) {
  let n = 0;
  for (const pg of pages) walk(pg.items, (t) => {
    if (t.type !== 'text' || t.hidden || t.fill?.type !== 'solid' || (t.stroke && t.stroke.width >= t.size * 0.04)) return;
    const behind = colorBehind(pg, t); if (!behind) return;
    const need = t.size >= 24 || (t.size >= 18.7 && t.weight >= 700) ? 3 : 4.5; const c = t.fill.color.slice(0, 7);
    if (contrastRatio(c, behind) >= need) return;
    // a color from the palette that reads well (the one closest to the old color first), else a lighter or darker version
    const near = prefer.filter(Boolean).sort((x, y) => Math.abs(luminance(x) - luminance(c)) - Math.abs(luminance(y) - luminance(c)));
    t.fill = solid(near.find((x) => contrastRatio(x, behind) >= need) || readableOn(c, behind, need)); n++;
  });
  return n;
}
/** Color harmonies from one base color (Design's palette ideas). */
export function harmonies(base) {
  const { r, g, b } = hexToRgb(base); const { h, s, l } = rgbToHsl(r, g, b); const S = Math.max(0.35, s), L = clamp(l, 0.35, 0.6);
  return [
    { name: 'Complementary', colors: [hslToHex(h, S, 0.18), hslToHex(h, S, L), hslToHex(h, S * 0.4, 0.94), hslToHex(h + 180, S, L), hslToHex(h + 180, S, 0.82)] },
    { name: 'Analogous', colors: [hslToHex(h - 30, S, 0.2), hslToHex(h - 30, S, L), hslToHex(h, S, L), hslToHex(h + 30, S, L), hslToHex(h + 30, S * 0.5, 0.93)] },
    { name: 'Triadic', colors: [hslToHex(h, S, 0.16), hslToHex(h, S, L), hslToHex(h + 120, S, L), hslToHex(h + 240, S, L), hslToHex(h, S * 0.3, 0.96)] },
    { name: 'Monochrome', colors: [hslToHex(h, S, 0.12), hslToHex(h, S, 0.3), hslToHex(h, S, L), hslToHex(h, S, 0.75), hslToHex(h, S * 0.6, 0.95)] },
    { name: 'Split complementary', colors: [hslToHex(h, S, 0.15), hslToHex(h, S, L), hslToHex(h + 150, S, L), hslToHex(h + 210, S, L), hslToHex(h + 180, S * 0.3, 0.95)] },
  ];
}
/** Main colors of an image (k-means on a small copy), most common first. */
export function extractPalette(imageData, k = 5) {
  const { data } = imageData; const px = [];
  for (let i = 0; i < data.length; i += 4 * 7) if (data[i + 3] > 200) px.push([data[i], data[i + 1], data[i + 2]]);
  if (!px.length) return [];
  let cs = Array.from({ length: k }, (_, i) => px[Math.floor((i + 0.5) * px.length / k)].slice());
  let lab = new Int32Array(px.length);
  for (let it = 0; it < 10; it++) {
    for (let i = 0; i < px.length; i++) { let best = 0, bd = Infinity; for (let j = 0; j < k; j++) { const d = (px[i][0] - cs[j][0]) ** 2 + (px[i][1] - cs[j][1]) ** 2 + (px[i][2] - cs[j][2]) ** 2; if (d < bd) { bd = d; best = j; } } lab[i] = best; }
    const sum = cs.map(() => [0, 0, 0, 0]); for (let i = 0; i < px.length; i++) { const s = sum[lab[i]]; s[0] += px[i][0]; s[1] += px[i][1]; s[2] += px[i][2]; s[3]++; }
    cs = sum.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : cs[j]));
  }
  const counts = cs.map((_, j) => lab.reduce((n, l) => n + (l === j), 0));
  return cs.map((c, j) => ({ hex: rgbToHex(...c), n: counts[j] })).filter((c) => c.n > 0).sort((a, b) => b.n - a.n).map((c) => c.hex);
}

/* ---------------- Resizing a whole page ---------------- */
/**
 * Fits a page's content to a new size: everything scales evenly, keeps its relative place on the page,
 * and backgrounds or bands that ran edge to edge still do.
 */
export function resizePage(page, W, H) {
  const sx = W / page.w, sy = H / page.h, s = Math.min(sx, sy);
  const fit = (it) => {
    const b = aabb(it); const fullW = b.x <= page.w * 0.01 && b.x + b.w >= page.w * 0.99, fullH = b.y <= page.h * 0.01 && b.y + b.h >= page.h * 0.99;
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    scaleItem(it, c.x, c.y, s, s);
    const nb = aabb(it); moveItem(it, c.x * sx - (nb.x + nb.w / 2), c.y * sy - (nb.y + nb.h / 2));
    if ((fullW || fullH) && !it.rot && it.type !== 'text' && it.type !== 'group') {
      const b2 = aabb(it); const kx = fullW ? W / b2.w : 1, ky = fullH ? H / b2.h : 1;
      if (it.type === 'image') { scaleItem(it, b2.x + b2.w / 2, b2.y + b2.h / 2, kx, ky); fitCrop(it); } else scaleItem(it, b2.x + b2.w / 2, b2.y + b2.h / 2, kx, ky);
      const b3 = aabb(it); moveItem(it, fullW ? -b3.x : 0, fullH ? -b3.y : 0);
    }
  };
  for (const it of page.items) fit(it);
  page.w = W; page.h = H;
}

/* ---------------- Photos ---------------- */
/**
 * Keeps a photo undistorted inside its box: the visible part (crop) keeps the box's shape and covers it,
 * centered on what was visible before.
 */
export function fitCrop(it, keepScale = false) {
  if (!it.iw || !it.ih || !it.w || !it.h) return it;
  const c = it.crop || { x: 0, y: 0, w: 1, h: 1 }; const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  // px of box per px of image, now
  let k = keepScale ? it.w / Math.max(1e-6, c.w * it.iw) : 0;
  const kMin = Math.max(it.w / it.iw, it.h / it.ih); k = Math.max(k, kMin);
  const cw = Math.min(1, it.w / (k * it.iw)), ch = Math.min(1, it.h / (k * it.ih));
  it.crop = { x: clamp(cx - cw / 2, 0, 1 - cw), y: clamp(cy - ch / 2, 0, 1 - ch), w: cw, h: ch };
  return it;
}
