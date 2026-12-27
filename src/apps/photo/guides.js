// Rulers, guides, a grid and snapping for Enterprise Photo.
// Guides belong to the document (doc.guides: {axis: 'x' | 'y', pos} in picture pixels, saved with it; an 'x' guide
// is the vertical line at x = pos). What is shown and what snaps are app settings ('photo.view').
import { h, clamp } from '../../core/dom.js';
import { settings } from '../../core/settings.js';
import { alphaBox, isGroup, hasPixels } from './doc.js';

export const VIEW_DEFAULTS = {
  rulers: false, grid: false, guides: true, pixelGrid: true, lockGuides: false,
  snap: true, snapGuides: true, snapGrid: true, snapLayers: true, snapDoc: true,
  gridSize: 100, gridSub: 4, gridColor: '#3d8bff', guideColor: '#16c2f5',
  navigator: false, info: false,
};
export const viewPrefs = () => ({ ...VIEW_DEFAULTS, ...(settings.get('photo.view') || {}) });
export const setViewPref = (k, v) => settings.patch('photo.view', { [k]: v });
const SNAP_COLOR = '#ff2bd6';
const RULER = 20; // px

/* ---------- Guides in the document ---------- */
const copyG = (list) => list.map((g) => ({ axis: g.axis, pos: g.pos }));
const sameG = (a, b) => a.length === b.length && a.every((g, i) => g.axis === b[i].axis && g.pos === b[i].pos);
/** Replace the document's guides as one undo step. */
export function setGuides(doc, list, label = 'Guides') {
  const before = copyG(doc.guides); const after = list.filter((g) => (g.axis === 'x' || g.axis === 'y') && Number.isFinite(g.pos)).map((g) => ({ axis: g.axis, pos: Math.round(g.pos * 100) / 100 }));
  if (sameG(before, after)) return false;
  doc.guides = copyG(after);
  doc.history.push({ label, undo: () => { doc.guides = copyG(before); doc.changed(true); }, redo: () => { doc.guides = copyG(after); doc.changed(true); } });
  doc.changed(true); return true;
}
/**
 * Move the guides with the picture when its size changes (inside the same undo step as the change):
 * fn(guide) returns the guide's new {axis, pos} or null to drop it. Guides outside the new picture are dropped.
 */
export function mapGuides(doc, fn, w = doc.w, hh = doc.h) {
  doc.guides = doc.guides.map((g) => fn({ ...g })).filter((g) => g && Number.isFinite(g.pos) && g.pos >= 0 && g.pos <= (g.axis === 'x' ? w : hh)).map((g) => ({ axis: g.axis, pos: Math.round(g.pos * 100) / 100 }));
}
/** Guides for a column and row layout (designers' "guide layout"). */
export function layoutGuides(w, hh, { cols = 0, colGutter = 0, rows = 0, rowGutter = 0, top = 0, left = 0, bottom = 0, right = 0, center = false } = {}) {
  const out = []; const add = (axis, pos) => { pos = Math.round(pos * 100) / 100; if (pos >= 0 && pos <= (axis === 'x' ? w : hh) && !out.some((g) => g.axis === axis && Math.abs(g.pos - pos) < 0.01)) out.push({ axis, pos }); };
  if (left || right || top || bottom) { add('x', left); add('x', w - right); add('y', top); add('y', hh - bottom); }
  const span = (n, gutter, a, b, axis) => {
    if (!(n > 0)) return; const len = b - a; const cell = (len - gutter * (n - 1)) / n; if (cell <= 0) return;
    for (let i = 0; i < n; i++) { const s = a + i * (cell + gutter); add(axis, s); add(axis, s + cell); }
  };
  span(cols, colGutter, left, w - right, 'x'); span(rows, rowGutter, top, hh - bottom, 'y');
  if (center) { add('x', w / 2); add('y', hh / 2); }
  return out.sort((a, b) => (a.axis === b.axis ? a.pos - b.pos : a.axis < b.axis ? -1 : 1));
}

/* ---------- Snapping ---------- */
const boundsCache = new WeakMap();
function boundsOf(doc, l) {
  if (isGroup(l)) { let b = null; for (const d of doc.descendants(l)) { const db = d.visible !== false && hasPixels(d) ? boundsOf(doc, d) : null; if (db) b = b ? { x: Math.min(b.x, db.x), y: Math.min(b.y, db.y), w: Math.max(b.x + b.w, db.x + db.w) - Math.min(b.x, db.x), h: Math.max(b.y + b.h, db.y + db.h) - Math.min(b.y, db.y) } : db; } return b; }
  if (!hasPixels(l)) return null; if (l.type === 'fill' && !l.mask) return { x: 0, y: 0, w: doc.w, h: doc.h };
  const key = (l._rev || 0) + ':' + (l.maskOn === false ? 0 : l.mask ? 1 : 0) + ':' + l.canvas.width + 'x' + l.canvas.height;
  const c = boundsCache.get(l); if (c && c.key === key) return c.box;
  const box = l.mask && l.maskOn !== false ? doc.layerBounds(l) : alphaBox(l.canvas);
  boundsCache.set(l, { key, box }); return box;
}
/** The bounds of several layers together (for snapping what the Move tool drags). */
export function unionBounds(doc, list) {
  let b = null; for (const l of list) { const lb = boundsOf(doc, l); if (!lb) continue; b = b ? { x: Math.min(b.x, lb.x), y: Math.min(b.y, lb.y), w: Math.max(b.x + b.w, lb.x + lb.w) - Math.min(b.x, lb.x), h: Math.max(b.y + b.h, lb.y + lb.h) - Math.min(b.y, lb.y) } : lb; }
  return b;
}
/**
 * What things snap to, gathered once when a drag starts. exclude: layers being moved (they don't snap to
 * themselves). skipGuide: a guide being dragged.
 */
export function snapTargets(doc, prefs, { exclude = [], skipGuide = null } = {}) {
  const xs = [], ys = []; if (!doc || !prefs.snap) return { xs, ys, grid: 0, on: false };
  if (prefs.snapDoc) { xs.push(0, doc.w / 2, doc.w); ys.push(0, doc.h / 2, doc.h); }
  if (prefs.guides && prefs.snapGuides) for (const g of doc.guides) if (g !== skipGuide) (g.axis === 'x' ? xs : ys).push(g.pos);
  if (prefs.snapLayers) {
    const ex = new Set(); for (const l of exclude) { ex.add(l); for (const d of doc.descendants?.(l) || []) ex.add(d); }
    let n = 0;
    for (let i = doc.layers.length - 1; i >= 0 && n < 40; i--) {
      const l = doc.layers[i]; if (ex.has(l) || l.visible === false || l.type === 'adjust' || isGroup(l) || !doc.shownDeep?.(l)) continue;
      if (l.type === 'fill' && !l.mask) continue; // covers everything: same as the picture's edges
      const b = boundsOf(doc, l); if (!b || (b.w >= doc.w && b.h >= doc.h)) continue; n++;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w); ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
  }
  return { xs, ys, grid: prefs.grid && prefs.snapGrid ? prefs.gridSize / Math.max(1, prefs.gridSub) : 0, on: true };
}
const nearest = (v, list, grid, tol) => {
  let best = null;
  for (const t of list) { const d = Math.abs(t - v); if (d <= tol && (!best || d < best.d)) best = { t, d }; }
  if (grid > 0) { const t = Math.round(v / grid) * grid; const d = Math.abs(t - v); if (d <= tol && (!best || d < best.d - 1e-9)) best = { t, d }; }
  return best;
};
/** Snap a point (in picture pixels). Returns {x, y, lines: [{axis, pos}]}. tol is in picture pixels. */
export function snapPoint(p, T, tol) {
  if (!T?.on) return { x: p.x, y: p.y, lines: [] };
  const sx = nearest(p.x, T.xs, T.grid, tol), sy = nearest(p.y, T.ys, T.grid, tol); const lines = [];
  if (sx) lines.push({ axis: 'x', pos: sx.t }); if (sy) lines.push({ axis: 'y', pos: sy.t });
  return { x: sx ? sx.t : p.x, y: sy ? sy.t : p.y, lines };
}
/** Snap a box being moved: its left, center or right edge to the x targets, top, middle or bottom to the y ones. */
export function snapBox(b, T, tol) {
  if (!T?.on || !b) return { dx: 0, dy: 0, lines: [] };
  const pick = (vals, list) => { let best = null; for (const v of vals) { const s = nearest(v, list, T.grid, tol); if (s && (!best || s.d < best.d)) best = { d: s.d, off: s.t - v, t: s.t }; } return best; };
  const bx = pick([b.x, b.x + b.w / 2, b.x + b.w], T.xs), by = pick([b.y, b.y + b.h / 2, b.y + b.h], T.ys); const lines = [];
  if (bx) lines.push({ axis: 'x', pos: bx.t }); if (by) lines.push({ axis: 'y', pos: by.t });
  return { dx: bx ? bx.off : 0, dy: by ? by.off : 0, lines };
}

/**
 * Snapping during one drag: start() when the drag begins (it gathers what to snap to), then point() or box() on
 * every move, end() when it stops. Holding Ctrl (Cmd on a Mac) while dragging turns snapping off for the moment.
 * `lines` holds where the last call snapped, for drawing.
 */
export class Snapper {
  constructor(getDoc, view) { this.getDoc = getDoc; this.view = view; this.T = null; this.lines = []; }
  start(opts = {}) { const doc = this.getDoc(); const p = viewPrefs(); this.T = doc && p.snap ? snapTargets(doc, p, opts) : null; this.lines = []; return this; }
  tol() { return 6 / Math.max(0.01, this.view.zoom || 1); }
  off(e) { return !this.T || !!(e && (e.ctrlKey || e.metaKey)); }
  point(p, e) { if (this.off(e)) { this.lines = []; return { x: p.x, y: p.y }; } const r = snapPoint(p, this.T, this.tol()); this.lines = r.lines; return { x: r.x, y: r.y }; }
  /** lock: 'x' keeps the box where it is across (no x snap), 'y' keeps it where it is up and down. */
  box(b, e, lock = null) {
    if (this.off(e)) { this.lines = []; return { dx: 0, dy: 0, lines: [] }; }
    const r = snapBox(b, this.T, this.tol());
    if (lock === 'x') { r.dx = 0; r.lines = r.lines.filter((l) => l.axis !== 'x'); } if (lock === 'y') { r.dy = 0; r.lines = r.lines.filter((l) => l.axis !== 'y'); }
    this.lines = r.lines; return r;
  }
  /** Snap one value along an axis ('x' or 'y'), for dragging a guide. */
  value(axis, v, e) {
    if (this.off(e)) { this.lines = []; return v; }
    const s = nearest(v, axis === 'x' ? this.T.xs : this.T.ys, this.T.grid, this.tol()); this.lines = s ? [{ axis, pos: s.t }] : []; return s ? s.t : v;
  }
  end() { this.T = null; this.lines = []; }
  /** The box around some layers (cached until they change). */
  boundsOf(list) { const doc = this.getDoc(); return doc ? unionBounds(doc, list) : null; }
}

/* ---------- Drawing on the canvas overlay ---------- */
/** Grid and guides, under the selection and tool outlines. */
export function drawGrid(ctx, v, prefs) {
  const doc = v.doc; if (!doc) return; const z = v.zoom; const W = v.over.width / (v.dpr || 1), H = v.over.height / (v.dpr || 1);
  const x0 = v.panX, y0 = v.panY, x1 = x0 + doc.w * z, y1 = y0 + doc.h * z;
  const cx0 = Math.max(0, x0), cy0 = Math.max(0, y0), cx1 = Math.min(W, x1), cy1 = Math.min(H, y1); if (cx1 <= cx0 || cy1 <= cy0) return;
  const lines = (step, color, alpha) => {
    if (step * z < 5) return; ctx.save(); ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = 1; ctx.beginPath();
    const a = Math.max(0, Math.floor((cx0 - x0) / z / step)), b = Math.min(Math.floor(doc.w / step), Math.ceil((cx1 - x0) / z / step));
    for (let i = a; i <= b; i++) { const X = Math.round(x0 + i * step * z) + 0.5; ctx.moveTo(X, cy0); ctx.lineTo(X, cy1); }
    const c = Math.max(0, Math.floor((cy0 - y0) / z / step)), d = Math.min(Math.floor(doc.h / step), Math.ceil((cy1 - y0) / z / step));
    for (let i = c; i <= d; i++) { const Y = Math.round(y0 + i * step * z) + 0.5; ctx.moveTo(cx0, Y); ctx.lineTo(cx1, Y); }
    ctx.stroke(); ctx.restore();
  };
  if (prefs.pixelGrid && z >= 16) lines(1, '#808080', 0.28);
  if (prefs.grid) { const g = Math.max(1, prefs.gridSize); const sub = Math.max(1, prefs.gridSub | 0); if (sub > 1) lines(g / sub, prefs.gridColor, 0.16); lines(g, prefs.gridColor, 0.42); }
}
export function drawGuides(ctx, v, prefs, { active = null } = {}) {
  const doc = v.doc; if (!doc || !prefs.guides || !doc.guides.length) return; const W = v.over.width / (v.dpr || 1), H = v.over.height / (v.dpr || 1);
  ctx.save(); ctx.lineWidth = 1;
  for (const g of doc.guides) {
    ctx.strokeStyle = g === active ? '#ffffff' : prefs.guideColor; ctx.globalAlpha = g === active ? 1 : 0.92; ctx.beginPath();
    if (g.axis === 'x') { const X = Math.round(v.panX + g.pos * v.zoom) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, H); } else { const Y = Math.round(v.panY + g.pos * v.zoom) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(W, Y); }
    ctx.stroke(); if (g === active) { ctx.strokeStyle = prefs.guideColor; ctx.setLineDash([4, 4]); ctx.stroke(); ctx.setLineDash([]); }
  }
  ctx.restore();
}
/** Pink lines where a drag snapped, plus an optional label at the pointer. */
export function drawSnapLines(ctx, v, lines, label) {
  const W = v.over.width / (v.dpr || 1), H = v.over.height / (v.dpr || 1);
  if (lines?.length) {
    ctx.save(); ctx.strokeStyle = SNAP_COLOR; ctx.lineWidth = 1; ctx.beginPath();
    for (const l of lines) { if (l.axis === 'x') { const X = Math.round(v.panX + l.pos * v.zoom) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, H); } else { const Y = Math.round(v.panY + l.pos * v.zoom) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(W, Y); } }
    ctx.stroke(); ctx.restore();
  }
  if (label?.text) {
    ctx.save(); ctx.font = '600 11.5px Inter, system-ui, sans-serif'; const tw = ctx.measureText(label.text).width;
    const bx = clamp(label.x + 14, 4, W - tw - 20), by = clamp(label.y + 14, 4, H - 26);
    ctx.fillStyle = 'rgba(12,16,24,.84)'; ctx.beginPath(); ctx.roundRect(bx, by, tw + 14, 21, 6); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(label.text, bx + 7, by + 14.5); ctx.restore();
  }
}
/** The guide under a point on screen (within a few pixels), or null. */
export function guideAt(doc, v, sx, sy, tol = 4) {
  if (!doc) return null; let best = null;
  for (const g of doc.guides) { const d = g.axis === 'x' ? Math.abs(v.panX + g.pos * v.zoom - sx) : Math.abs(v.panY + g.pos * v.zoom - sy); if (d <= tol && (!best || d < best.d)) best = { g, d }; }
  return best?.g || null;
}

/* ---------- Rulers ---------- */
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000];
export class Rulers {
  /** host: the element the stage sits in (positioned); v: the Viewport. onDown(e, axis): a drag starts on a ruler. */
  constructor(host, v, { onDown } = {}) {
    this.v = v; this.cursor = null; this.on = false;
    this.top = h('canvas.photo-ruler.top', { title: 'Drag down to add a horizontal guide' });
    this.left = h('canvas.photo-ruler.left', { title: 'Drag right to add a vertical guide' });
    this.corner = h('div.photo-ruler-corner', { title: 'Rulers count picture pixels. Drag from a ruler to add a guide.' });
    host.append(this.top, this.left, this.corner); this.show(false);
    this.top.addEventListener('pointerdown', (e) => onDown?.(e, 'y', this.top));
    this.left.addEventListener('pointerdown', (e) => onDown?.(e, 'x', this.left));
    this.raf = 0;
  }
  show(on) { this.on = !!on; for (const el of [this.top, this.left, this.corner]) el.style.display = on ? '' : 'none'; if (on) this.draw(); }
  setCursor(p) { this.cursor = p; this.drawSoon(); }
  drawSoon() { if (this.on && !this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
  /** Is a screen point (client coordinates) over a ruler? */
  over(e) { if (!this.on) return false; for (const el of [this.top, this.left, this.corner]) { const r = el.getBoundingClientRect(); if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return true; } return false; }
  draw() {
    if (!this.on) return; const v = this.v, doc = v.doc; const dpr = devicePixelRatio || 1;
    const host = v.canvas.getBoundingClientRect(); const cs = getComputedStyle(this.top);
    const bg = cs.getPropertyValue('--ruler-bg').trim() || '#20242c', page = cs.getPropertyValue('--ruler-page').trim() || '#2a2f39', fg = cs.getPropertyValue('--ruler-fg').trim() || '#9aa3b2', accent = cs.getPropertyValue('--ruler-cursor').trim() || '#3d8bff';
    const z = v.zoom; let major = STEPS.find((s) => s * z >= 56) || STEPS[STEPS.length - 1];
    let minor = major; for (const div of [10, 5, 4, 2]) { const m = major / div; if (Number.isInteger(m) && m * z >= 5) { minor = m; break; } }
    for (const horiz of [true, false]) {
      const c = horiz ? this.top : this.left; const r = c.getBoundingClientRect(); const len = horiz ? r.width : r.height; if (!len) continue;
      const cw = horiz ? len : RULER, ch = horiz ? RULER : len;
      if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) { c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr); }
      const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, cw, ch);
      x.fillStyle = bg; x.fillRect(0, 0, cw, ch);
      if (!doc) continue;
      // Screen position of picture coordinate 0 along this ruler.
      const origin = horiz ? host.left - r.left + v.panX : host.top - r.top + v.panY; const size = horiz ? doc.w : doc.h;
      const p0 = clamp(origin, 0, len), p1 = clamp(origin + size * z, 0, len);
      x.fillStyle = page; if (horiz) x.fillRect(p0, 0, p1 - p0, ch); else x.fillRect(0, p0, cw, p1 - p0);
      x.strokeStyle = fg; x.fillStyle = fg; x.lineWidth = 1; x.font = '9.5px Inter, system-ui, sans-serif'; x.textBaseline = 'top';
      const first = Math.floor(-origin / z / minor) * minor, last = (len - origin) / z;
      x.beginPath();
      for (let val = first; val <= last; val += minor) {
        const s = Math.round(origin + val * z) + 0.5; const isMajor = Math.abs(val / major - Math.round(val / major)) < 1e-6; const isHalf = !isMajor && Math.abs((val * 2) / major - Math.round((val * 2) / major)) < 1e-6;
        const t = isMajor ? RULER - 2 : isHalf ? 7 : 4;
        if (horiz) { x.moveTo(s, RULER); x.lineTo(s, RULER - t); } else { x.moveTo(RULER, s); x.lineTo(RULER - t, s); }
        if (isMajor) {
          const label = String(Math.round(val));
          if (horiz) x.fillText(label, s + 3, 2);
          else { x.save(); x.translate(2, s + 3); x.rotate(Math.PI / 2); x.textBaseline = 'bottom'; x.fillText(label, 0, 0); x.restore(); }
        }
      }
      x.stroke();
      x.strokeStyle = 'rgba(128,128,128,.35)'; x.beginPath(); if (horiz) { x.moveTo(0, ch - 0.5); x.lineTo(cw, ch - 0.5); } else { x.moveTo(cw - 0.5, 0); x.lineTo(cw - 0.5, ch); } x.stroke();
      if (this.cursor) { const s = Math.round(origin + (horiz ? this.cursor.x : this.cursor.y) * z) + 0.5; x.strokeStyle = accent; x.beginPath(); if (horiz) { x.moveTo(s, 0); x.lineTo(s, ch); } else { x.moveTo(0, s); x.lineTo(cw, s); } x.stroke(); }
    }
  }
}
