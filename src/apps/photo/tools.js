// Enterprise Photo: viewport (zoom/pan, marching ants) and the editing tools.
import { h, clamp, makeCanvas, hexToRgb, rgbToHex } from '../../core/dom.js';
import { createTransformTools } from './transform-tools.js';
import { createClickLasso } from './lasso.js';
import { createPenTool } from './paths.js';
import { squareToQuad, quadOK } from './transform.js';
import { resizeMask } from '../../vision/core.js';
import { maskOutline, outlinePath, drawAnts } from '../../vision/outline.js';
import { magicWand } from '../../vision/segment.js';
import { SelectionBrush } from '../../vision/selbrush.js';
import { renderTextLayer, textBounds, cloneCanvas, isGroup as isGroupLayer } from './doc.js';
import { maskBox } from './retouch.js';

/* ============================ Viewport ============================ */
// Two stacked canvases: the picture below, and an overlay with the selection's marching ants, the
// AI Select preview and tool guides. The ants move every frame; only the overlay redraws for that.
export class Viewport {
  constructor(host) {
    this.host = host; this.canvas = h('canvas.photo-canvas'); this.over = h('canvas.photo-over'); host.append(this.canvas, this.over);
    this.ctx = this.canvas.getContext('2d'); this.octx = this.over.getContext('2d');
    this.zoom = 1; this.panX = 0; this.panY = 0; this.doc = null; this.overlay = null; this.underlay = null; this.onDraw = null; this.hover = null;
    this.sel = null; // cached outline of the selection: {for, polys, k, path, screen, sx}
    this.tintOn = false; this.tint = null; this.painting = false; // selection tint (Selection brush)
    this.channel = null; // 'r', 'g' or 'b': show only that color channel, in gray
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host);
    const tick = (t) => {
      if ((this.doc?.selection || this.hover?.animate) && this.host.isConnected && this.host.offsetParent && !document.hidden) this.drawOverlay(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  resize() {
    const r = this.host.getBoundingClientRect(); const dpr = devicePixelRatio || 1;
    for (const c of [this.canvas, this.over]) { c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr)); c.style.width = r.width + 'px'; c.style.height = r.height + 'px'; }
    this.dpr = dpr;
    if (!this.fitted && this.doc) this.fit(); this.draw();
  }
  setDoc(doc) { this.doc = doc; this.sel = null; this.hover = null; this.fitted = false; if (doc) this.fit(); this.draw(); }
  fit() {
    if (!this.doc) return; const r = this.host.getBoundingClientRect(); if (!r.width) return;
    this.zoom = Math.min((r.width - 60) / this.doc.w, (r.height - 60) / this.doc.h, 4);
    this.panX = (r.width - this.doc.w * this.zoom) / 2; this.panY = (r.height - this.doc.h * this.zoom) / 2; this.fitted = true; this.draw();
  }
  setZoom(z, cx, cy) {
    const r = this.host.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2;
    z = clamp(z, 0.02, 32); const dx = (cx - this.panX) / this.zoom, dy = (cy - this.panY) / this.zoom;
    this.zoom = z; this.panX = cx - dx * z; this.panY = cy - dy * z; this.draw(); this.onZoom?.(z);
  }
  toDoc(e) { const r = this.canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - this.panX) / this.zoom, y: (e.clientY - r.top - this.panY) / this.zoom }; }
  toScreen(x, y) { return { x: x * this.zoom + this.panX, y: y * this.zoom + this.panY }; }
  draw() {
    const { ctx, doc } = this; if (!ctx) return; const dpr = this.dpr || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (doc) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const x = this.panX, y = this.panY, w = doc.w * this.zoom, hh = doc.h * this.zoom;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18; ctx.fillStyle = '#fff'; ctx.fillRect(x, y, w, hh); ctx.restore();
      // checkerboard for transparency
      const cs = 10; ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, hh); ctx.clip(); ctx.fillStyle = '#d9dce1';
      const sx = Math.max(x, 0), sy = Math.max(y, 0), ex = Math.min(x + w, this.canvas.width / dpr), ey = Math.min(y + hh, this.canvas.height / dpr);
      for (let yy = sy - ((sy - y) % (cs * 2)); yy < ey; yy += cs) for (let xx = sx - ((sx - x) % (cs * 2)) + (((yy - y) / cs) % 2 ? cs : 0); xx < ex; xx += cs * 2) ctx.fillRect(xx, yy, cs, cs);
      ctx.restore();
      ctx.imageSmoothingEnabled = this.zoom < 2; ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.channel ? this.channelImage() : doc.composite, x, y, w, hh);
    }
    this.drawOverlay(); this.onDraw?.();
  }
  /** One color channel of the picture, in gray (made again only when the picture changes). */
  channelImage() {
    const d = this.doc; const key = d.id + ':' + (d.renders || 0) + ':' + this.channel + ':' + d.w + 'x' + d.h;
    if (this._chKey === key && this._chCanvas) return this._chCanvas;
    const c = this._chCanvas?.width === d.w && this._chCanvas?.height === d.h ? this._chCanvas : makeCanvas(d.w, d.h);
    const img = d.composite.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, d.w, d.h); const s = img.data; const o = { r: 0, g: 1, b: 2 }[this.channel] ?? 0;
    for (let j = 0; j < s.length; j += 4) { const v = s[j + o]; s[j] = v; s[j + 1] = v; s[j + 2] = v; }
    c.getContext('2d').putImageData(img, 0, 0); this._chCanvas = c; this._chKey = key; return c;
  }
  /** The AI Select preview: {tint (canvas), path (Path2D in doc pixels), label, box, pending, subtract, at} or null. */
  setHover(hv) { this.hover = hv; this.drawOverlay(); }
  drawOverlay(time = performance.now()) {
    const { octx: ctx, doc } = this; if (!ctx) return; const dpr = this.dpr || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.over.width, this.over.height);
    if (!doc) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.underlay?.(ctx, this);
    if (this.tintOn && doc.selection) this.drawTint(ctx);
    if (this.hover) this.drawHover(ctx, this.hover, time);
    if (doc.quickMask) this.drawQuickMask(ctx);
    else if (doc.selection && !this.painting) this.drawSelection(ctx, time);
    this.overlay?.(ctx, this);
  }
  /** Screen-space copy of a doc-space path (dashes and line widths stay the same at every zoom). */
  toScreenPath(path, cache) {
    const key = this.zoom + ',' + this.panX + ',' + this.panY;
    if (cache && cache.screenFor === path && cache.screenKey === key) return cache.screen;
    const p = new Path2D(); p.addPath(path, new DOMMatrix([this.zoom, 0, 0, this.zoom, this.panX, this.panY]));
    if (cache) { cache.screen = p; cache.screenFor = path; cache.screenKey = key; }
    return p;
  }
  drawSelection(ctx, time) {
    const { doc } = this;
    if (!this.sel || this.sel.for !== doc.selection) {
      const s = Math.min(1, 1400 / Math.max(doc.w, doc.h)); const mw = Math.max(2, Math.round(doc.w * s)), mh = Math.max(2, Math.round(doc.h * s));
      const m = s < 1 ? resizeMask(doc.selection, doc.w, doc.h, mw, mh) : doc.selection;
      this.sel = { for: doc.selection, path: outlinePath(maskOutline(m, mw, mh), doc.w / mw, doc.h / mh) };
    }
    drawAnts(ctx, this.toScreenPath(this.sel.path, this.sel), time);
  }
  /** Quick mask: a red film over what is not selected (drawn small and stretched: it only has to look right). */
  drawQuickMask(ctx) {
    const { doc } = this; const q = quickMaskCanvas(doc); if (!q) return;
    const s = Math.min(1, 1600 / Math.max(doc.w, doc.h)); const tw = Math.max(1, Math.round(doc.w * s)), th = Math.max(1, Math.round(doc.h * s));
    let t = q.tint; if (!t || t.width !== tw || t.height !== th) { t = q.tint = makeCanvas(tw, th); q.tintRev = -1; }
    // A filter being tried on Quick mask shows its preview in place of the mask.
    const rev = q.preview ? q.rev + '/' + q.previewRev : q.rev;
    if (q.tintRev !== rev) {
      const x = t.getContext('2d'); x.globalCompositeOperation = 'copy'; x.fillStyle = 'rgba(255,36,56,0.5)'; x.fillRect(0, 0, tw, th);
      x.globalCompositeOperation = 'destination-out'; x.drawImage(q.preview || q.canvas, 0, 0, tw, th); x.globalCompositeOperation = 'source-over'; q.tintRev = rev;
    }
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(t, this.panX, this.panY, doc.w * this.zoom, doc.h * this.zoom); ctx.restore();
  }
  /** Show everything selected in light blue (while the Selection brush is out), so soft edges show too. */
  showTint(on) { this.tintOn = on; if (!on) this.tint = null; this.drawOverlay(); }
  drawTint(ctx) {
    const { doc } = this; const m = doc.selection;
    const s = Math.min(1, 1600 / Math.max(doc.w, doc.h)); const tw = Math.max(1, Math.round(doc.w * s)), th = Math.max(1, Math.round(doc.h * s));
    let t = this.tint;
    if (!t || t.w !== tw || t.h !== th) { const c = makeCanvas(tw, th); t = this.tint = { c, x: c.getContext('2d'), img: new ImageData(tw, th), w: tw, h: th, s, for: null }; }
    if (t.for !== m) { t.for = m; this.paintTint({ x: 0, y: 0, w: doc.w, h: doc.h }); }
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.drawImage(t.c, this.panX, this.panY, doc.w * this.zoom, doc.h * this.zoom); ctx.restore();
  }
  /** Bring part of the tint (r in picture pixels) up to date after the selection changed there. */
  paintTint(r) {
    const t = this.tint, { doc } = this; const m = doc?.selection; if (!t || !m || !r) return;
    const x0 = Math.max(0, Math.floor(r.x * t.s)), y0 = Math.max(0, Math.floor(r.y * t.s)), x1 = Math.min(t.w, Math.ceil((r.x + r.w) * t.s)), y1 = Math.min(t.h, Math.ceil((r.y + r.h) * t.s));
    if (x1 <= x0 || y1 <= y0) return;
    const d = t.img.data, W = doc.w, H = doc.h;
    for (let y = y0; y < y1; y++) {
      const sy = Math.min(H - 1, Math.floor((y + 0.5) / t.s)) * W;
      for (let x = x0; x < x1; x++) { const o = (y * t.w + x) * 4; d[o] = 64; d[o + 1] = 150; d[o + 2] = 255; d[o + 3] = m[sy + Math.min(W - 1, Math.floor((x + 0.5) / t.s))] * 105; }
    }
    t.x.putImageData(t.img, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }
  drawHover(ctx, hv, time) {
    const { doc } = this; const z = this.zoom;
    const color = hv.subtract ? 'rgba(255,96,96,' : 'rgba(64,150,255,';
    if (hv.tint) {
      ctx.save(); ctx.imageSmoothingEnabled = true; ctx.translate(this.panX, this.panY); ctx.scale(z, z);
      ctx.drawImage(hv.tint, 0, 0, doc.w, doc.h); ctx.restore();
    }
    if (hv.path) { ctx.save(); ctx.lineWidth = 1.5; ctx.strokeStyle = color + '0.95)'; ctx.stroke(this.toScreenPath(hv.path, hv)); ctx.restore(); }
    if (hv.box) {
      const a = this.toScreen(hv.box.x, hv.box.y); const bw = hv.box.w * z, bh = hv.box.h * z;
      ctx.save(); ctx.fillStyle = color + (hv.pending ? '0.12)' : '0.06)'); ctx.fillRect(a.x, a.y, bw, bh);
      ctx.strokeStyle = color + '0.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.lineDashOffset = -((time / 60) % 10); ctx.strokeRect(a.x, a.y, bw, bh); ctx.restore();
    }
    if (hv.label && hv.at) {
      const p = this.toScreen(hv.at.x, hv.at.y); const text = hv.label;
      ctx.save(); ctx.font = '600 12px Inter, system-ui, sans-serif'; const tw = ctx.measureText(text).width;
      const bx = Math.min(p.x + 16, this.over.width / (this.dpr || 1) - tw - 22), by = Math.max(4, p.y + 18);
      ctx.fillStyle = 'rgba(12,16,24,.82)'; ctx.beginPath(); ctx.roundRect(bx, by, tw + 18, 24, 7); ctx.fill();
      ctx.fillStyle = hv.subtract ? '#ffb3b3' : '#cfe3ff'; ctx.fillText(text, bx + 9, by + 16); ctx.restore();
    }
  }
}

/* ============================ Helpers ============================ */
export function selectionCanvas(doc) {
  if (!doc.selection) return null;
  if (doc._selCanvas && doc._selCanvasFor === doc.selection) return doc._selCanvas;
  const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); const d = x.createImageData(doc.w, doc.h);
  for (let i = 0; i < doc.selection.length; i++) d.data[i * 4 + 3] = doc.selection[i] * 255;
  x.putImageData(d, 0, 0); doc._selCanvas = c; doc._selCanvasFor = doc.selection; return c;
}
export function combineSelection(doc, mask, e) {
  if (!doc.selection || (!e?.shiftKey && !e?.altKey)) return mask;
  const out = new Float32Array(mask.length); const s = doc.selection;
  if (e.altKey) for (let i = 0; i < out.length; i++) out[i] = Math.max(0, s[i] - mask[i]);
  else for (let i = 0; i < out.length; i++) out[i] = Math.max(s[i], mask[i]);
  return out;
}
export function shapeMask(doc, draw) { const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); x.fillStyle = '#fff'; draw(x); const d = x.getImageData(0, 0, doc.w, doc.h).data; const m = new Float32Array(doc.w * doc.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; }
function makeDab(size, hardness, color) {
  const s = Math.max(1, Math.ceil(size)); const c = makeCanvas(s, s); const x = c.getContext('2d'); const r = s / 2;
  const g = x.createRadialGradient(r, r, 0, r, r, r); const [cr, cg, cb] = hexToRgb(color);
  g.addColorStop(0, `rgba(${cr},${cg},${cb},1)`); g.addColorStop(clamp(hardness, 0, 0.98), `rgba(${cr},${cg},${cb},1)`); g.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
  x.fillStyle = g; x.fillRect(0, 0, s, s); return c;
}

/** A pencil dab: hard edges and no smoothing, so lines down to 1 pixel stay crisp. */
function makePencilDab(size, color) {
  const s = Math.max(1, Math.round(size)); const c = makeCanvas(s, s); const x = c.getContext('2d'); x.fillStyle = color;
  if (s <= 2) { x.fillRect(0, 0, s, s); return c; }
  const r = s / 2;
  for (let y = 0; y < s; y++) { const dy = y + 0.5 - r; const half = Math.sqrt(Math.max(0, r * r - dy * dy)); const x0 = Math.round(r - half), x1 = Math.round(r + half); if (x1 > x0) x.fillRect(x0, y, x1 - x0, 1); }
  return c;
}
/** A point with the pen's pressure (pr, 0-1) when a drawing pen is used and pen pressure is on; mice and fingers paint at full strength. */
export function withPressure(T, e, p) {
  return e && e.pointerType === 'pen' && T.brush.pressure && T.brush.pressure !== 'off' ? { x: p.x, y: p.y, pr: clamp(e.pressure || 0, 0.02, 1) } : p;
}
/** Every point of a pointer move, including the ones the browser merged into it (smoother lines, and the pen's pressure along them). */
function strokePoints(T, e, p) {
  const evs = e?.getCoalescedEvents?.();
  if (!evs || evs.length < 2) return [withPressure(T, e, p)];
  return evs.map((ce) => withPressure(T, ce, T.view.toDoc(ce)));
}
/** Add a pointer move to a stroke: each merged point, then one redraw. */
function strokeTo(T, st, e, p) { const pts = strokePoints(T, e, p); pts.forEach((q, i) => st.add(q, i === pts.length - 1)); }

/* ============================ Brush engine ============================ */
// mode: paint | erase | clone (copies from `source`, `offset` away: the Clone stamp and the History brush).
// pencil: hard-edged dabs. pressure: what a drawing pen's pressure changes (size, opacity, both or off).
class Stroke {
  constructor(T, { mode = 'paint', color, size, hardness, opacity, flow, pencil = false, source = null, offset = null, label = '', pressure = 'off' }) {
    const tg = T.paintTarget(); this.T = T; this.doc = T.doc; this.layer = tg.layer; this.target = tg.canvas; this.isMask = tg.mask; this.qm = !!tg.qm;
    // On a mask (and in Quick mask), light colors paint "show" and dark colors paint "hide".
    if (this.isMask && mode === 'paint') { const [r, g, b] = hexToRgb(color); if (0.2126 * r + 0.7152 * g + 0.0722 * b < 128) mode = 'erase'; color = '#ffffff'; }
    const erasing = mode === 'erase';
    // Locked transparency: paint changes only pixels that are there, and the eraser paints with the background color.
    this.lock = !this.isMask && !!this.layer.lockAlpha;
    if (this.lock && mode === 'erase') { mode = 'paint'; color = T.bg; }
    // The dab's color matters only when painting; for erasing and copying it is just a shape.
    this.mode = mode; this.pencil = pencil; this.color = mode === 'paint' ? color : '#000000';
    this.size = size; this.flow = flow; this.opacity = opacity; this.hardness = hardness; this.pressure = pressure || 'off';
    this.base = cloneCanvas(this.target);
    this.stroke = makeCanvas(this.doc.w, this.doc.h); this.sx = this.stroke.getContext('2d');
    this.dab = pencil ? makePencilDab(size, this.color) : makeDab(size, hardness, this.color); this.dabs = new Map();
    const name = label || (this.qm ? (mode === 'erase' ? 'Quick mask: unselect' : 'Quick mask: select') : this.isMask ? (mode === 'erase' ? 'Hide with mask' : 'Show with mask')
      : erasing ? 'Erase' : mode === 'clone' ? 'Clone stamp' : pencil ? 'Pencil' : 'Brush');
    this.commit = this.qm ? () => T.commitQuickMask(name) : this.doc.beginEdit(this.layer, name, { mask: this.isMask });
    this.last = null; this.lastPr = 1; this.residue = 0;
    if (mode === 'clone') {
      this.source = source || cloneCanvas(T.cloneSampleAll ? this.doc.composite : this.layer.canvas);
      const o = offset || T.cloneOffset || { x: 0, y: 0 }; this.offset = { x: Math.round(o.x), y: Math.round(o.y) };
      this.tmp = makeCanvas(this.dab.width + 2, this.dab.height + 2);
    }
  }
  /** The dab at a size factor k (from the pen's pressure). */
  dabFor(k) {
    if (k >= 0.999) return this.dab;
    const s = Math.max(1, Math.round(this.size * k)); let d = this.dabs.get(s);
    if (!d) { d = this.pencil ? makePencilDab(s, this.color) : makeDab(s, this.hardness, this.color); if (this.dabs.size > 64) this.dabs.clear(); this.dabs.set(s, d); }
    return d;
  }
  dabAt(x, y, pr = 1) {
    const bySize = this.pressure === 'size' || this.pressure === 'both', byAlpha = this.pressure === 'opacity' || this.pressure === 'both';
    const dab = bySize ? this.dabFor(Math.max(0.04, pr)) : this.dab; const s = dab.width;
    let ox = x - s / 2, oy = y - s / 2;
    // Hard dabs and copied pixels land on whole pixels (no blur from in-between positions).
    if (this.pencil || this.mode === 'clone') { ox = Math.round(ox); oy = Math.round(oy); }
    this.sx.globalAlpha = this.flow * (byAlpha ? pr : 1);
    if (this.mode === 'clone') {
      const t = this.tmp.getContext('2d'); t.globalCompositeOperation = 'source-over'; t.clearRect(0, 0, this.tmp.width, this.tmp.height);
      t.drawImage(this.source, -(ox + this.offset.x), -(oy + this.offset.y)); t.globalCompositeOperation = 'destination-in'; t.drawImage(dab, 0, 0);
      this.sx.drawImage(this.tmp, 0, 0, s, s, ox, oy, s, s);
    } else this.sx.drawImage(dab, ox, oy);
  }
  /** p: {x, y, pr?}. render: redraw now (false while adding several points of one move). */
  add(p, render = true) {
    const pr = p.pr ?? 1;
    if (!this.last) { this.dabAt(p.x, p.y, pr); this.last = p; this.lastPr = pr; if (render) this.render(); return; }
    const dx = p.x - this.last.x, dy = p.y - this.last.y; const dist = Math.hypot(dx, dy);
    const bySize = this.pressure === 'size' || this.pressure === 'both';
    const spacing = Math.max(0.5, this.size * (bySize ? Math.max(0.04, (pr + this.lastPr) / 2) : 1) * 0.12);
    let t = spacing - this.residue;
    while (t <= dist) { const f = t / dist; this.dabAt(this.last.x + dx * f, this.last.y + dy * f, this.lastPr + (pr - this.lastPr) * f); t += spacing; }
    this.residue = dist - (t - spacing); this.last = p; this.lastPr = pr; if (render) this.render();
  }
  render() {
    const x = this.target.getContext('2d'); const { w, h } = this.doc;
    const sel = this.qm ? null : selectionCanvas(this.doc);
    let stroke = this.stroke;
    if (sel) { const m = makeCanvas(w, h); const mx = m.getContext('2d'); mx.drawImage(this.stroke, 0, 0); mx.globalCompositeOperation = 'destination-in'; mx.drawImage(sel, 0, 0); stroke = m; }
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.clearRect(0, 0, w, h); x.drawImage(this.base, 0, 0);
    x.globalAlpha = this.opacity; x.globalCompositeOperation = this.mode === 'erase' ? 'destination-out' : this.lock ? 'source-atop' : 'source-over';
    x.drawImage(stroke, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (this.qm) { quickMaskTouched(this.doc); this.T.view.drawOverlay(); return; }
    this.doc.render(); this.T.view.draw();
  }
  end() { if (!this.isMask && this.layer.type === 'text') { this.layer.type = 'raster'; } this.commit(); }
}

/* ============================ Quick mask ============================ */
// The selection shown as a red film over what is not selected, painted with the Brush, Pencil, Eraser, Fill
// or Gradient: white selects, black unselects. A canvas (alpha = how selected) follows doc.selection; each
// stroke turns it back into the selection, so undo, the selection tools and Select > Invert all keep working.
/** The Quick mask of doc, brought in step with its selection, or null when Quick mask is off. */
export function quickMaskCanvas(doc) {
  const q = doc?.quickMask; if (!q) return null;
  if (!q.canvas || q.canvas.width !== doc.w || q.canvas.height !== doc.h) { q.canvas = makeCanvas(doc.w, doc.h); q.canvas.getContext('2d', { willReadFrequently: true }); q.for = undefined; q.layer.mask = q.canvas; }
  if (q.for !== doc.selection) {
    const x = q.canvas.getContext('2d'); const s = doc.selection;
    if (!s) { x.globalCompositeOperation = 'copy'; x.fillStyle = '#fff'; x.fillRect(0, 0, doc.w, doc.h); x.globalCompositeOperation = 'source-over'; }
    else { const img = x.createImageData(doc.w, doc.h); const d = img.data; for (let i = 0; i < s.length; i++) { const o = i * 4; d[o] = d[o + 1] = d[o + 2] = 255; d[o + 3] = s[i] * 255; } x.putImageData(img, 0, 0); }
    q.for = doc.selection; q.rev++;
  }
  return q;
}
export function quickMaskTouched(doc) { if (doc?.quickMask) doc.quickMask.rev++; }
/** The Quick mask's canvas as a selection (all ones when everything is selected). */
export function quickMaskSelection(doc) {
  const q = quickMaskCanvas(doc); if (!q) return null;
  const d = q.canvas.getContext('2d').getImageData(0, 0, doc.w, doc.h).data; const m = new Float32Array(doc.w * doc.h);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return m;
}

/* ===================== Dodge, burn, sponge, blur, sharpen ===================== */
// The effect is worked out (tile by tile, as the brush reaches it) from the layer as it was when the stroke
// started, then painted in through the stroke like a mask. Going over the same spot again in one stroke does
// not build up; the strength sets how far it goes (like exposure in other editors).
const TILE = 256;
const FX_LABEL = { dodge: 'Dodge', burn: 'Burn', saturate: 'Saturate', desaturate: 'Desaturate', blur: 'Blur brush', sharpen: 'Sharpen brush' };
function fxPixels(d, kind, range) {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255; const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (kind === 'dodge' || kind === 'burn') {
      // Which tones the brush works on: shadows, midtones or highlights.
      const w = range === 'shadows' ? (1 - L) * (1 - L) : range === 'highlights' ? L * L : 4 * L * (1 - L);
      if (kind === 'dodge') { d[i] = (r + w * (1 - r)) * 255; d[i + 1] = (g + w * (1 - g)) * 255; d[i + 2] = (b + w * (1 - b)) * 255; }
      else { d[i] = r * (1 - w) * 255; d[i + 1] = g * (1 - w) * 255; d[i + 2] = b * (1 - w) * 255; }
    } else { // saturate: twice as colorful at full strength; desaturate: gray
      const k = kind === 'saturate' ? 2 : 0;
      d[i] = (L + (r - L) * k) * 255; d[i + 1] = (L + (g - L) * k) * 255; d[i + 2] = (L + (b - L) * k) * 255;
    }
  }
}
class FxStroke {
  constructor(T, kind, { size, hardness, strength }) {
    const { w, h } = T.doc; this.T = T; this.doc = T.doc; this.layer = T.doc.active; this.kind = kind; this.size = size; this.opacity = strength; this.range = T.toneRange || 'mid';
    this.base = cloneCanvas(this.layer.canvas); this.bx = this.base.getContext('2d', { willReadFrequently: true });
    this.fx = makeCanvas(w, h); this.fxx = this.fx.getContext('2d', { willReadFrequently: true }); this.done = new Set();
    this.stroke = makeCanvas(w, h); this.sx = this.stroke.getContext('2d'); this.tmp = makeCanvas(w, h);
    this.dab = makeDab(size, hardness, '#ffffff'); this.sel = selectionCanvas(this.doc);
    this.radius = clamp(size / 12, 1, 30); // blur and sharpen
    this.commit = this.doc.beginEdit(this.layer, FX_LABEL[kind]); this.last = null; this.residue = 0;
  }
  ensure(x0, y0, x1, y1) {
    const { w, h } = this.doc;
    for (let ty = Math.max(0, Math.floor(y0 / TILE)); ty <= Math.min(Math.floor((h - 1) / TILE), Math.floor(y1 / TILE)); ty++)
      for (let tx = Math.max(0, Math.floor(x0 / TILE)); tx <= Math.min(Math.floor((w - 1) / TILE), Math.floor(x1 / TILE)); tx++) {
        const k = ty * 100000 + tx; if (this.done.has(k)) continue; this.done.add(k);
        this.tile(tx * TILE, ty * TILE, Math.min(TILE, w - tx * TILE), Math.min(TILE, h - ty * TILE));
      }
  }
  tile(x, y, tw, th) {
    if (this.kind === 'blur' || this.kind === 'sharpen') {
      const m = Math.ceil(this.radius * 3); const sx = Math.max(0, x - m), sy = Math.max(0, y - m); const ex = Math.min(this.doc.w, x + tw + m), ey = Math.min(this.doc.h, y + th + m);
      const c = makeCanvas(ex - sx, ey - sy); const cx = c.getContext('2d', { willReadFrequently: true }); cx.filter = `blur(${this.radius}px)`; cx.drawImage(this.base, sx, sy, ex - sx, ey - sy, 0, 0, ex - sx, ey - sy); cx.filter = 'none';
      const blurred = cx.getImageData(x - sx, y - sy, tw, th);
      if (this.kind === 'blur') { this.fxx.putImageData(blurred, x, y); return; }
      const orig = this.bx.getImageData(x, y, tw, th); const o = orig.data, bl = blurred.data;
      for (let i = 0; i < o.length; i += 4) for (let j = 0; j < 3; j++) o[i + j] = o[i + j] + 1.4 * (o[i + j] - bl[i + j]);
      this.fxx.putImageData(orig, x, y); return;
    }
    const img = this.bx.getImageData(x, y, tw, th); fxPixels(img.data, this.kind, this.range); this.fxx.putImageData(img, x, y);
  }
  dabAt(x, y) { const s = this.dab.width; const ox = x - s / 2, oy = y - s / 2; this.ensure(ox, oy, ox + s, oy + s); this.sx.drawImage(this.dab, ox, oy); }
  add(p) {
    if (!this.last) { this.dabAt(p.x, p.y); this.last = p; this.render(); return; }
    const dx = p.x - this.last.x, dy = p.y - this.last.y; const dist = Math.hypot(dx, dy); const spacing = Math.max(0.5, this.size * 0.12);
    let t = spacing - this.residue;
    while (t <= dist) { this.dabAt(this.last.x + (dx * t) / dist, this.last.y + (dy * t) / dist); t += spacing; }
    this.residue = dist - (t - spacing); this.last = p; this.render();
  }
  render() {
    const t = this.tmp.getContext('2d');
    t.globalCompositeOperation = 'copy'; t.drawImage(this.fx, 0, 0); t.globalCompositeOperation = 'destination-in'; t.drawImage(this.stroke, 0, 0);
    if (this.sel) t.drawImage(this.sel, 0, 0);
    t.globalCompositeOperation = 'source-over';
    const x = this.layer.canvas.getContext('2d'); x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.drawImage(this.base, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.globalAlpha = this.opacity; x.drawImage(this.tmp, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    this.doc.render(); this.T.view.draw();
  }
  end() { if (this.layer.type === 'text') this.layer.type = 'raster'; this.commit(); }
}
/** Smudge: drags color along the stroke, like a finger through wet paint. */
class SmudgeStroke {
  constructor(T, { size, hardness, strength }) {
    this.T = T; this.doc = T.doc; this.layer = T.doc.active; this.size = Math.max(2, Math.round(size)); this.strength = clamp(strength, 0.05, 0.98);
    this.mask = makeDab(this.size, hardness, '#ffffff'); this.buf = makeCanvas(this.size, this.size); this.tmp = makeCanvas(this.size, this.size); this.under = makeCanvas(this.size, this.size);
    this.lx = this.layer.canvas.getContext('2d'); this.sel = selectionCanvas(this.doc); this.op = this.layer.lockAlpha ? 'source-atop' : 'source-over';
    this.commit = this.doc.beginEdit(this.layer, 'Smudge'); this.last = null; this.residue = 0;
  }
  grab(c, x, y) { const s = this.size; const g = c.getContext('2d'); g.globalCompositeOperation = 'copy'; g.drawImage(this.layer.canvas, Math.round(x - s / 2), Math.round(y - s / 2), s, s, 0, 0, s, s); g.globalCompositeOperation = 'source-over'; }
  dabAt(x, y) {
    const s = this.size; const ox = Math.round(x - s / 2), oy = Math.round(y - s / 2);
    if (this.sel) this.grab(this.under, x, y);
    const t = this.tmp.getContext('2d'); t.globalCompositeOperation = 'copy'; t.drawImage(this.buf, 0, 0); t.globalCompositeOperation = 'destination-in'; t.drawImage(this.mask, 0, 0); t.globalCompositeOperation = 'source-over';
    this.lx.globalAlpha = this.strength; this.lx.globalCompositeOperation = this.op; this.lx.drawImage(this.tmp, ox, oy); this.lx.globalAlpha = 1; this.lx.globalCompositeOperation = 'source-over';
    if (this.sel) { // keep what is outside the selection as it was
      const p = this.tmp.getContext('2d'); p.globalCompositeOperation = 'copy'; p.drawImage(this.layer.canvas, ox, oy, s, s, 0, 0, s, s); p.globalCompositeOperation = 'destination-in'; p.drawImage(this.sel, ox, oy, s, s, 0, 0, s, s); p.globalCompositeOperation = 'source-over';
      this.lx.save(); this.lx.beginPath(); this.lx.rect(ox, oy, s, s); this.lx.clip(); this.lx.globalCompositeOperation = 'copy'; this.lx.drawImage(this.under, ox, oy); this.lx.globalCompositeOperation = this.op; this.lx.drawImage(this.tmp, ox, oy); this.lx.restore();
    }
    this.grab(this.buf, x, y); // pick up the smudged color for the next dab
  }
  add(p) {
    if (!this.last) { this.grab(this.buf, p.x, p.y); this.last = p; return; }
    const dx = p.x - this.last.x, dy = p.y - this.last.y; const dist = Math.hypot(dx, dy); const spacing = Math.max(1, this.size * 0.1);
    let t = spacing - this.residue;
    while (t <= dist) { this.dabAt(this.last.x + (dx * t) / dist, this.last.y + (dy * t) / dist); t += spacing; }
    this.residue = dist - (t - spacing); this.last = p; this.doc.render(); this.T.view.draw();
  }
  end() { if (this.layer.type === 'text') this.layer.type = 'raster'; this.commit(); }
}

/* ============================ Tools ============================ */
export function createTools(T) {
  // T: {doc (getter), view, fg, bg, brush:{size, hardness, opacity, flow}, ui helpers...}
  let drag = null, aiDrag = null, selStroke = null;
  /** Patch and Content-aware move: draw around an area (or use the selection), then drag it. */
  const areaTool = (kind) => {
    let st = null;
    const inSel = (p) => { const s = T.doc.selection; if (!s) return false; const x = Math.floor(p.x), y = Math.floor(p.y); return x >= 0 && y >= 0 && x < T.doc.w && y < T.doc.h && s[y * T.doc.w + x] > 0.5; };
    // The active layer's pixels from the box moved by (sx, sy), cut to the selection's shape.
    const cutout = (box, sx, sy) => {
      if (!st.tmp) st.tmp = makeCanvas(box.w, box.h); const t = st.tmp.getContext('2d');
      t.globalCompositeOperation = 'copy'; t.drawImage(T.doc.active.canvas, box.x + sx, box.y + sy, box.w, box.h, 0, 0, box.w, box.h);
      t.globalCompositeOperation = 'destination-in'; t.drawImage(st.selC, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h); t.globalCompositeOperation = 'source-over';
      return st.tmp;
    };
    return {
      down(e, p) {
        if (!T.canPaint()) return;
        if (inSel(p) && !e.shiftKey && !e.altKey) { const box = maskBox(T.doc.selection, T.doc.w, T.doc.h, 0); if (box) st = { mode: 'drag', start: p, off: { x: 0, y: 0 }, box, selC: selectionCanvas(T.doc) }; return; }
        st = { mode: 'draw', pts: [p] };
      },
      move(e, p) { if (!st) return; if (st.mode === 'draw') st.pts.push(p); else st.off = { x: Math.round(p.x - st.start.x), y: Math.round(p.y - st.start.y) }; T.view.drawOverlay(); },
      up(e) {
        const s = st; st = null; if (!s) return;
        if (s.mode === 'draw') {
          if (s.pts.length < 3) { T.view.drawOverlay(); return; }
          const m = shapeMask(T.doc, (x) => { x.beginPath(); s.pts.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); x.fill(); });
          T.doc.setSelection(combineSelection(T.doc, m, e), kind === 'patch' ? 'Patch area' : 'Select'); T.view.draw(); T.refreshOptions(); return;
        }
        T.view.drawOverlay(); if (s.off.x || s.off.y) T.areaMove(kind, s.off);
      },
      cancel() { if (!st) return false; st = null; T.view.drawOverlay(); return true; },
      pending: () => !!st,
      overlay(ctx, v) {
        if (!st) return; ctx.save();
        if (st.mode === 'draw') {
          ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]); ctx.beginPath(); st.pts.forEach((q, i) => { const s = v.toScreen(q.x, q.y); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.stroke();
        } else {
          const { box, off } = st; const z = v.zoom; const dest = kind === 'camove' || T.patchMode === 'destination';
          const img = dest ? cutout(box, 0, 0) : cutout(box, off.x, off.y);
          const at = dest ? v.toScreen(box.x + off.x, box.y + off.y) : v.toScreen(box.x, box.y);
          ctx.imageSmoothingEnabled = z < 2; ctx.drawImage(img, at.x, at.y, box.w * z, box.h * z);
          // The outline where the pixels come from (Patch) or where they go (Destination, Content-aware move).
          const path = v.sel?.for === T.doc.selection ? v.sel.path : null;
          if (path) {
            const P = new Path2D(); P.addPath(path, new DOMMatrix([z, 0, 0, z, v.panX + off.x * z, v.panY + off.y * z]));
            ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.stroke(P); ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeStyle = '#fff'; ctx.stroke(P);
          }
        }
        ctx.restore();
      },
    };
  };
  const selMode = (alt) => { const m = T.selBrush.mode; return m === 'edges' ? 'edges' : alt ? (m === 'add' ? 'remove' : 'add') : m; };
  // Selection brush: work out what was painted once per frame, then commit the whole stroke as one step.
  const selFrame = () => { const st = selStroke; if (!st) return; st.raf = 0; const r = st.brush.apply(); if (r) T.view.paintTint(r); T.view.drawOverlay(); };
  const selEnd = () => {
    const st = selStroke; if (!st) return; selStroke = null; cancelAnimationFrame(st.raf);
    const doc = T.doc; const r = st.brush.end(); if (r) T.view.paintTint(r);
    doc.selection = st.before; T.view.painting = false;
    let any = false; for (let i = 0; i < st.mask.length; i++) if (st.mask[i] > 0.004) { any = true; break; }
    doc.setSelection(any ? st.mask : null, { add: 'Selection brush: add', remove: 'Selection brush: remove', edges: 'Selection brush: soft edges' }[st.mode]);
    T.view.draw();
  };
  const selectTool = (shape) => ({
    down(e, p) { T.snap?.start(); const a = T.snap ? T.snap.point(p, e) : p; drag = { a, b: a, e }; },
    move(e, p) { if (drag) { drag.b = T.snap ? T.snap.point(p, e) : p; T.view.draw(); } },
    up(e, p) {
      if (!drag) return; const { a } = drag; const b = T.snap ? T.snap.point(p, e) : p; drag = null; T.snap?.end();
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
      if (w < 2 || hh < 2) { if (!e.shiftKey && !e.altKey) T.doc.setSelection(null, 'Deselect'); T.view.draw(); return; }
      const m = shapeMask(T.doc, (x) => { x.beginPath(); if (shape === 'ellipse') x.ellipse(x0 + w / 2, y0 + hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2); else x.rect(x0, y0, w, hh); x.fill(); });
      T.doc.setSelection(combineSelection(T.doc, m, e), shape === 'ellipse' ? 'Ellipse select' : 'Rectangle select'); T.view.draw();
    },
    overlay(ctx, v) {
      if (!drag) return; const a = v.toScreen(drag.a.x, drag.a.y), b = v.toScreen(drag.b.x, drag.b.y);
      ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath();
      if (shape === 'ellipse') ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2); else ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
      ctx.stroke(); ctx.strokeStyle = '#000'; ctx.lineDashOffset = 4; ctx.stroke(); ctx.restore();
    },
  });

  // Polygon and Magnetic lasso: built by clicking, finished by double-click, Enter or clicking the first point.
  const clickLasso = createClickLasso(T, (pts, e0) => {
    const m = shapeMask(T.doc, (x) => { x.beginPath(); pts.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); x.fill(); });
    T.doc.setSelection(combineSelection(T.doc, m, e0), T.lassoMode === 'magnetic' ? 'Magnetic lasso' : 'Polygon lasso'); T.view.draw(); T.refreshOptions?.();
  });
  const defaultQuad = () => { const r = T.cropRect || { x: T.doc.w * 0.1, y: T.doc.h * 0.1, w: T.doc.w * 0.8, h: T.doc.h * 0.8 }; return [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }]; };
  const inQuad = (p, q) => { let inside = false; for (let i = 0, j = 3; i < 4; j = i++) { const a = q[i], b = q[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside; } return inside; };

  const tools = {
    move: {
      name: 'Move', icon: 'move', key: 'v', cursor: 'move', tip: 'Move the selected layer, folder or chosen layers (V). Arrow keys nudge (Shift: 10 px)',
      down(e, p) {
        const d = T.doc; const l = d.active; if (!l) return;
        const list = (d.picked.size ? d.topmostOnly(d.pickedLayers()) : [l]).filter((x) => !x.locked && !d.ancestors(x).some((a) => a.locked));
        if (!list.length) { T.toast('This layer is locked.', 'warn'); return; }
        const set = d.movingSet(list);
        if (!set.length) { T.toast(l.type === 'fill' ? 'A fill layer covers the whole picture: add a mask to it to move where it shows.' : 'Nothing to move here: this layer has no pixels or mask.', 'warn'); return; }
        // While dragging, the layers are drawn moved (nothing is copied); the move is made for real on release.
        const all = new Set([...set, ...list]); for (const x of all) x._shift = { x: 0, y: 0 };
        d._moving = list.length > 1;
        // Snapping: the box around what moves lines up with guides, the grid, the picture and other layers.
        const box = T.snap ? T.snap.boundsOf(set.filter((x) => x.type === 'raster' || x.type === 'text')) : null;
        T.snap?.start({ exclude: [...all] });
        drag = { start: p, list, all, box, s: { x: 0, y: 0 }, label: list.length > 1 ? 'Move layers' : isGroupLayer(l) ? 'Move folder' : 'Move' };
      },
      move(e, p) {
        if (!drag) return; let dx = p.x - drag.start.x, dy = p.y - drag.start.y; let lock = null; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) { dy = 0; lock = 'y'; } else { dx = 0; lock = 'x'; } }
        if (drag.box && T.snap) { const b = drag.box; const r = T.snap.box({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, e, lock); dx += r.dx; dy += r.dy; }
        const s = { x: Math.round(dx), y: Math.round(dy) }; if (s.x === drag.s.x && s.y === drag.s.y) { T.view.drawOverlay(); return; }
        drag.s = s; for (const x of drag.all) x._shift = s;
        T.doc.render(); T.view.draw();
      },
      up() { if (!drag) return; const d = drag; drag = null; T.snap?.end(); for (const x of d.all) delete x._shift; T.doc._moving = false; if (!T.doc.moveBy(d.list, d.s.x, d.s.y, d.label)) T.doc.render(); T.view.draw(); },
      abort() { if (!drag) return; T.snap?.end(); for (const x of drag.all) delete x._shift; T.doc._moving = false; drag = null; T.doc.render(); T.view.draw(); },
      overlay(ctx, v) {
        if (!drag?.box || !(drag.s.x || drag.s.y)) return; const b = drag.box; const a = v.toScreen(b.x + drag.s.x, b.y + drag.s.y);
        ctx.save(); ctx.strokeStyle = 'rgba(64,150,255,.9)'; ctx.lineWidth = 1; ctx.setLineDash([4, 3]); ctx.strokeRect(Math.round(a.x) + 0.5, Math.round(a.y) + 0.5, Math.round(b.w * v.zoom), Math.round(b.h * v.zoom)); ctx.restore();
      },
      cancel() { this.abort(); },
      pending() { return !!drag; },
      nudge(dx, dy) {
        const d = T.doc; const list = (d.picked.size ? d.topmostOnly(d.pickedLayers()) : [d.active]).filter((x) => x && !x.locked && !d.ancestors(x).some((a) => a.locked));
        if (list.length && d.moveBy(list, dx, dy, 'Nudge')) T.view.draw();
      },
    },
    marquee: { name: 'Rectangle select', icon: 'square-dashed', key: 'm', cursor: 'crosshair', tip: 'Rectangle select (M). Shift adds, Alt subtracts', ...selectTool('rect') },
    ellipse: { name: 'Ellipse select', icon: 'circle-dashed', key: 'shift+m', cursor: 'crosshair', tip: 'Ellipse select', ...selectTool('ellipse') },
    lasso: {
      name: 'Lasso', icon: 'lasso', key: 'l', cursor: 'crosshair', tip: 'Lasso (L): draw around an area. Polygon and Magnetic lassos are in the options bar (Shift+L switches)',
      down(e, p) { if (T.lassoMode === 'poly' || T.lassoMode === 'magnetic') { clickLasso.down(e, p, T.lassoMode); return; } drag = { pts: [p] }; },
      move(e, p) { if (clickLasso.active()) { clickLasso.move(e, p); return; } if (drag) { drag.pts.push(p); T.view.draw(); } },
      apply() { clickLasso.apply(); }, cancel() { return clickLasso.cancel(); }, onKey: (e) => clickLasso.onKey(e), leave() { clickLasso.cancel(); }, undoPoint: () => clickLasso.onKey({ key: 'Backspace' }),
      pending: () => clickLasso.active(),
      up(e) {
        if (clickLasso.active()) return;
        if (!drag || drag.pts.length < 3) { drag = null; return; } const pts = drag.pts; drag = null;
        const m = shapeMask(T.doc, (x) => { x.beginPath(); pts.forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); x.fill(); });
        T.doc.setSelection(combineSelection(T.doc, m, e), 'Lasso select'); T.view.draw();
      },
      overlay(ctx, v) { if (clickLasso.active()) { clickLasso.overlay(ctx, v); return; } if (!drag?.pts) return; ctx.save(); ctx.strokeStyle = '#fff'; ctx.setLineDash([4, 3]); ctx.beginPath(); drag.pts.forEach((q, i) => { const s = v.toScreen(q.x, q.y); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.stroke(); ctx.restore(); },
    },
    wand: {
      name: 'Magic wand', icon: 'wand', key: 'w', cursor: 'crosshair', tip: 'Magic wand: select similar color (W)',
      down(e, p) {
        const src = T.wandAllLayers ? T.doc.composite : T.doc.active.canvas;
        const img = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, T.doc.w, T.doc.h);
        const m = magicWand(img, p.x, p.y, { tolerance: T.wandTolerance, contiguous: T.wandContiguous });
        T.doc.setSelection(combineSelection(T.doc, m, e), 'Magic wand'); T.view.draw();
      },
    },
    aiselect: {
      name: 'AI Select', icon: 'ai-select', key: 'a', cursor: 'crosshair', tip: 'AI Select (A): point at a person, animal or object to preview it, click to select. Drag a box around something to select it. Right-click to choose the AI.',
      enter() { aiDrag = null; T.smartHover?.(null); },
      leave() { aiDrag = null; T.smartHover?.(null); },
      down(e, p) { if (e.button === 0) aiDrag = { a: p, b: p, moved: false }; },
      move(e, p) {
        if (aiDrag) {
          aiDrag.b = p;
          if (!aiDrag.moved && Math.hypot(p.x - aiDrag.a.x, p.y - aiDrag.a.y) * T.view.zoom > 6) { aiDrag.moved = true; T.smartHover?.(null); }
          if (aiDrag.moved) T.view.drawOverlay();
          return;
        }
        T.smartHover?.(p, e);
      },
      up(e, p) {
        const d = aiDrag; aiDrag = null; if (!d) return;
        if (d.moved) {
          const W = T.doc.w, H = T.doc.h;
          const x0 = clamp(Math.min(d.a.x, p.x), 0, W), y0 = clamp(Math.min(d.a.y, p.y), 0, H), x1 = clamp(Math.max(d.a.x, p.x), 0, W), y1 = clamp(Math.max(d.a.y, p.y), 0, H);
          T.view.drawOverlay();
          if (x1 - x0 >= 3 && y1 - y0 >= 3) T.runAISelect([], e, null, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
        } else T.runAISelect([{ x: p.x, y: p.y, positive: !e.altKey }], e);
      },
      overlay(ctx, v) {
        if (!aiDrag?.moved) return;
        const a = v.toScreen(Math.min(aiDrag.a.x, aiDrag.b.x), Math.min(aiDrag.a.y, aiDrag.b.y)), b = v.toScreen(Math.max(aiDrag.a.x, aiDrag.b.x), Math.max(aiDrag.a.y, aiDrag.b.y));
        ctx.save(); ctx.fillStyle = 'rgba(64,150,255,.10)'; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeStyle = 'rgba(64,150,255,.95)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.restore();
      },
    },
    selbrush: {
      name: 'Selection brush', icon: 'selection-brush', key: 'shift+a', cursor: 'none', tip: 'Selection brush (Shift+A): paint to add to the selection or take away from it. Edges snap to the picture. Alt does the opposite; [ and ] change the size.',
      enter() { T.view.showTint(true); },
      leave() { selEnd(); T.view.showTint(false); T.dropCompositeImage?.(); },
      down(e, p) {
        if (e.button !== 0 || selStroke) return;
        const doc = T.doc; const mode = selMode(e.altKey);
        if (mode !== 'add' && !doc.selection) { T.toast(mode === 'edges' ? 'Select something first (AI Select is quickest), then paint along its edge.' : 'Nothing is selected yet. Paint with Add to select something.', 'warn'); return; }
        const before = doc.selection; const mask = before ? before.slice() : new Float32Array(doc.w * doc.h);
        selStroke = { before, mask, mode, raf: 0, brush: new SelectionBrush(T.compositeImage(), mask, { mode, radius: T.selBrush.size / 2, snap: T.selBrush.snap, hardness: T.selBrush.hardness }) };
        doc.selection = mask; T.view.painting = true; T.cursor = p;
        selStroke.brush.add(p.x, p.y); selFrame();
      },
      move(e, p) {
        T.cursor = p; T.selAlt = e.altKey;
        if (selStroke) { selStroke.brush.add(p.x, p.y); selStroke.raf ||= requestAnimationFrame(selFrame); } else T.view.drawOverlay();
      },
      up() { selEnd(); },
      abort() { selEnd(); },
      overlay(ctx, v) {
        if (!T.cursor) return; const s = v.toScreen(T.cursor.x, T.cursor.y); const r = Math.max(2, (T.selBrush.size / 2) * v.zoom);
        const mode = selStroke ? selStroke.mode : selMode(T.selAlt); const k = Math.min(6, Math.max(3, r * 0.3));
        ctx.save(); ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.strokeStyle = mode === 'remove' ? '#ff9b9b' : '#a9d0ff'; ctx.lineWidth = 1.2; if (mode === 'edges') ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]);
        const sign = () => {
          ctx.beginPath();
          if (mode === 'edges') ctx.arc(s.x, s.y, k * 0.6, 0, Math.PI * 2);
          else { ctx.moveTo(s.x - k, s.y); ctx.lineTo(s.x + k, s.y); if (mode === 'add') { ctx.moveTo(s.x, s.y - k); ctx.lineTo(s.x, s.y + k); } }
          ctx.stroke();
        };
        ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 3.5; sign(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; sign();
        ctx.restore();
      },
    },
    crop: {
      name: 'Crop', icon: 'crop', key: 'c', cursor: 'crosshair', tip: 'Crop (C). Drag, then press Enter',
      down(e, p) {
        if (T.cropStraighten) { drag = { mode: 'straighten', a: p, b: p }; return; }
        if (T.cropPerspective) {
          const q = T.cropQuad || (T.cropQuad = defaultQuad()); const i = q.findIndex((c) => Math.hypot(c.x - p.x, c.y - p.y) <= 11 / T.view.zoom); T.snap?.start();
          drag = i >= 0 ? { mode: 'corner', i } : inQuad(p, q) ? { mode: 'quadmove', start: p, orig: q.map((c) => ({ ...c })) } : null; return;
        }
        const r = T.cropRect; const hit = r && handleHit(r, p, T.view.zoom); T.snap?.start();
        if (hit) drag = { mode: hit, start: p, orig: { ...r } }; else { const a = T.snap ? T.snap.point(p, e) : p; drag = { mode: 'new', start: a }; }
      },
      move(e, p) {
        if (drag?.mode === 'straighten') { drag.b = p; T.view.draw(); return; }
        if (drag?.mode === 'corner') { const t = T.snap ? T.snap.point(p, e) : p; T.cropQuad[drag.i] = { x: t.x, y: t.y }; T.view.draw(); return; }
        if (drag?.mode === 'quadmove') { const dx = p.x - drag.start.x, dy = p.y - drag.start.y; T.cropQuad = drag.orig.map((c) => ({ x: c.x + dx, y: c.y + dy })); T.view.draw(); return; }
        if (!drag) return; const ar = T.cropAspect;
        if (T.snap) {
          if (drag.mode === 'move') { const o = drag.orig; const r = T.snap.box({ x: o.x + p.x - drag.start.x, y: o.y + p.y - drag.start.y, w: o.w, h: o.h }, e); p = { x: p.x + r.dx, y: p.y + r.dy }; }
          else if (drag.mode === 'new') p = T.snap.point(p, e);
          else {
            // Snap the edge being dragged (not the pointer, which may have grabbed it a few pixels off).
            const o = drag.orig, m = drag.mode; const ex = m.includes('l') ? o.x : o.x + o.w, ey = m.includes('t') ? o.y : o.y + o.h;
            const q = T.snap.point({ x: ex + p.x - drag.start.x, y: ey + p.y - drag.start.y }, e);
            p = { x: /[lr]/.test(m) ? q.x - ex + drag.start.x : p.x, y: /[tb]/.test(m) ? q.y - ey + drag.start.y : p.y };
            T.snap.lines = T.snap.lines.filter((l) => (l.axis === 'x' ? /[lr]/.test(m) : /[tb]/.test(m)));
          }
        }
        if (drag.mode === 'new') { let w = p.x - drag.start.x, hh = p.y - drag.start.y; if (ar) hh = Math.sign(hh || 1) * Math.abs(w) / ar; T.cropRect = normRect({ x: drag.start.x, y: drag.start.y, w, h: hh }); }
        else if (drag.mode === 'move') { T.cropRect = { ...drag.orig, x: drag.orig.x + p.x - drag.start.x, y: drag.orig.y + p.y - drag.start.y }; }
        else { const o = drag.orig; let { x, y, w, h: hh } = o; const dx = p.x - drag.start.x, dy = p.y - drag.start.y;
          if (drag.mode.includes('l')) { x += dx; w -= dx; } if (drag.mode.includes('r')) w += dx; if (drag.mode.includes('t')) { y += dy; hh -= dy; } if (drag.mode.includes('b')) hh += dy;
          if (ar) hh = w / ar; T.cropRect = normRect({ x, y, w, h: hh }); }
        T.view.draw();
      },
      up() { const d = drag; drag = null; T.snap?.end(); if (d?.mode === 'straighten') { if (Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) * T.view.zoom > 8) T.straighten?.(d.a, d.b); T.view.draw(); return; } T.refreshOptions?.(); },
      overlay(ctx, v) {
        if (T.cropStraighten) {
          if (drag?.mode !== 'straighten') return; const a = v.toScreen(drag.a.x, drag.a.y), b = v.toScreen(drag.b.x, drag.b.y);
          ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 1.5; ctx.stroke();
          let ang = (Math.atan2(drag.b.y - drag.a.y, drag.b.x - drag.a.x) * 180) / Math.PI; if (Math.abs(ang) > 90) ang -= Math.sign(ang) * 180; const off = Math.abs(ang) > 45 ? Math.sign(ang) * 90 - ang : -ang;
          const text = `Turn ${Math.abs(off).toFixed(1)}° ${off > 0 ? 'right' : 'left'}`; ctx.font = '600 12px Inter, system-ui, sans-serif'; const tw = ctx.measureText(text).width;
          ctx.fillStyle = 'rgba(12,16,24,.84)'; ctx.beginPath(); ctx.roundRect(b.x + 12, b.y + 12, tw + 14, 22, 6); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(text, b.x + 19, b.y + 27); ctx.restore(); return;
        }
        if (T.cropPerspective) {
          const q = T.cropQuad; if (!q) return; const S = q.map((c) => v.toScreen(c.x, c.y)); const ok = quadOK(q);
          ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.rect(0, 0, v.canvas.width, v.canvas.height); S.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y))); ctx.closePath(); ctx.fill('evenodd');
          ctx.strokeStyle = ok ? '#fff' : '#ff5a5a'; ctx.lineWidth = 1.5; ctx.beginPath(); S.forEach((c, i) => (i ? ctx.lineTo(c.x, c.y) : ctx.moveTo(c.x, c.y))); ctx.closePath(); ctx.stroke();
          if (ok) { const H = squareToQuad(S); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(79,209,255,.75)'; ctx.beginPath(); for (const t of [0.25, 0.5, 0.75]) { const a = H(t, 0), b = H(t, 1), c = H(0, t), d = H(1, t); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.moveTo(c.x, c.y); ctx.lineTo(d.x, d.y); } ctx.stroke(); }
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1.2; for (const c of S) { ctx.beginPath(); ctx.rect(c.x - 5, c.y - 5, 10, 10); ctx.fill(); ctx.stroke(); }
          ctx.restore(); return;
        }
        const r = T.cropRect; if (!r) return; const a = v.toScreen(r.x, r.y); const w = r.w * v.zoom, hh = r.h * v.zoom;
        ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.rect(0, 0, v.canvas.width, v.canvas.height); ctx.rect(a.x, a.y, w, hh); ctx.fill('evenodd');
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(a.x, a.y, w, hh); ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(255,255,255,.6)';
        for (let i = 1; i < 3; i++) { ctx.beginPath(); ctx.moveTo(a.x + (w * i) / 3, a.y); ctx.lineTo(a.x + (w * i) / 3, a.y + hh); ctx.moveTo(a.x, a.y + (hh * i) / 3); ctx.lineTo(a.x + w, a.y + (hh * i) / 3); ctx.stroke(); }
        ctx.fillStyle = '#fff'; for (const [hx, hy] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) ctx.fillRect(a.x + w * hx - 4, a.y + hh * hy - 4, 8, 8);
        ctx.restore();
      },
    },
    brush: {
      name: 'Brush', icon: 'brush', key: 'b', cursor: 'none', tip: 'Brush (B). [ and ] change size',
      down(e, p) { if (!T.canPaint({ maskOk: true })) return; drag = new Stroke(T, { mode: 'paint', color: T.fg, ...T.brush }); drag.add(withPressure(T, e, p)); },
      move(e, p) { T.cursor = p; if (drag) strokeTo(T, drag, e, p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T),
    },
    pencil: {
      name: 'Pencil', icon: 'pencil', key: 'shift+b', cursor: 'none', tip: 'Pencil (Shift+B): hard-edged lines, down to single pixels',
      down(e, p) { if (!T.canPaint({ maskOk: true })) return; drag = new Stroke(T, { mode: 'paint', color: T.fg, ...T.brush, size: T.pencilSize, hardness: 1, flow: 1, pencil: true }); drag.add(withPressure(T, e, p)); },
      move(e, p) { T.cursor = p; if (drag) strokeTo(T, drag, e, p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T, T.pencilSize, true),
    },
    eraser: {
      name: 'Eraser', icon: 'eraser', key: 'e', cursor: 'none', tip: 'Eraser (E)',
      down(e, p) { if (!T.canPaint({ maskOk: true })) return; drag = new Stroke(T, { mode: 'erase', ...T.brush }); drag.add(withPressure(T, e, p)); },
      move(e, p) { T.cursor = p; if (drag) strokeTo(T, drag, e, p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T),
    },
    clone: {
      name: 'Clone stamp', icon: 'stamp', key: 's', cursor: 'none', tip: 'Clone stamp (S). Alt+click to set the source',
      down(e, p) {
        if (e.altKey) { T.cloneSource = p; T.toast('Clone source set. Now paint where you want to copy it.'); return; }
        if (!T.cloneSource) { T.toast('Alt+click to choose where to copy from first.', 'warn'); return; }
        if (!T.canPaint()) return;
        if (!T.cloneAligned || !T.cloneOffset) T.cloneOffset = { x: T.cloneSource.x - p.x, y: T.cloneSource.y - p.y };
        drag = new Stroke(T, { mode: 'clone', ...T.brush }); drag.add(withPressure(T, e, p));
      },
      move(e, p) { T.cursor = p; if (drag) strokeTo(T, drag, e, p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay(ctx, v) { brushCursor(ctx, v, T); if (T.cloneSource && T.cursor && T.cloneOffset) { const s = v.toScreen(T.cursor.x + T.cloneOffset.x, T.cursor.y + T.cloneOffset.y); ctx.save(); ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.moveTo(s.x - 6, s.y); ctx.lineTo(s.x + 6, s.y); ctx.moveTo(s.x, s.y - 6); ctx.lineTo(s.x, s.y + 6); ctx.stroke(); ctx.restore(); } },
    },
    historybrush: {
      name: 'History brush', icon: 'history', key: 'y', cursor: 'none', tip: 'History brush (Y): paint back how the picture was at an earlier step. Choose the step in History',
      down(e, p) {
        if (!T.canPaint()) return; const src = T.historySource(T.doc.active.id);
        if (!src.canvas) { T.toast(src.error, 'warn'); return; }
        drag = new Stroke(T, { mode: 'clone', ...T.brush, source: src.canvas, offset: { x: 0, y: 0 }, label: 'History brush' }); drag.add(withPressure(T, e, p));
      },
      move(e, p) { T.cursor = p; if (drag) strokeTo(T, drag, e, p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T),
    },
    heal: {
      name: 'Heal', icon: 'bandage', key: 'j', cursor: 'none', tip: 'Heal (J): paint over a spot or object to remove it',
      down(e, p) { if (!T.canPaint()) return; drag = { pts: [p] }; T.healMask = makeCanvas(T.doc.w, T.doc.h); paintHeal(T, p, p); },
      move(e, p) { T.cursor = p; if (drag) { paintHeal(T, drag.pts[drag.pts.length - 1], p); drag.pts.push(p); } T.view.draw(); },
      up() { if (!drag) return; drag = null; const mc = T.healMask; T.healMask = null; T.healFrom(mc); },
      overlay(ctx, v) { if (T.healMask) { ctx.save(); ctx.globalAlpha = 0.45; ctx.drawImage(T.healMask, v.panX, v.panY, T.doc.w * v.zoom, T.doc.h * v.zoom); ctx.restore(); } brushCursor(ctx, v, T); },
    },
    patch: {
      name: 'Patch', icon: 'square-dashed-mouse-pointer', key: null, cursor: 'crosshair', tip: 'Patch: draw around a flaw, then drag it onto clean skin or texture. That texture is copied in and blended to match',
      ...areaTool('patch'),
    },
    camove: {
      name: 'Content-aware move', icon: 'replace', key: null, cursor: 'crosshair', tip: 'Content-aware move: draw around something, then drag it somewhere else. The place it left fills itself in',
      ...areaTool('camove'),
    },
    redeye: {
      name: 'Red eye', icon: 'scan-eye', key: null, cursor: 'crosshair', tip: 'Red eye: click a red pupil, or drag a box around the eye',
      down(e, p) { if (T.canPaint()) drag = { a: p, b: p, redeye: true }; },
      move(e, p) { if (drag?.redeye) { drag.b = p; T.view.drawOverlay(); } },
      up() {
        if (!drag?.redeye) return; const { a, b } = drag; drag = null; T.view.drawOverlay(); const z = T.view.zoom;
        const boxed = Math.abs(b.x - a.x) * z > 6 && Math.abs(b.y - a.y) * z > 6;
        T.fixRedEye(boxed ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) } : null, a);
      },
      cancel() { if (!drag?.redeye) return false; drag = null; T.view.drawOverlay(); return true; },
      overlay(ctx, v) {
        if (!drag?.redeye) return; const a = v.toScreen(drag.a.x, drag.a.y), b = v.toScreen(drag.b.x, drag.b.y);
        ctx.save(); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y)); ctx.restore();
      },
    },
    tone: {
      name: 'Dodge & burn', icon: 'sun-dim', key: 'o', cursor: 'none', tip: 'Dodge & burn (O): paint to lighten, darken, or change how colorful an area is. Hold Alt for the opposite',
      down(e, p) {
        if (!T.canPaint()) return; let kind = T.toneMode || 'dodge';
        if (e.altKey) kind = { dodge: 'burn', burn: 'dodge', saturate: 'desaturate', desaturate: 'saturate' }[kind]; // Alt does the opposite
        drag = new FxStroke(T, kind, { size: T.brush.size, hardness: T.brush.hardness, strength: T.toneStrength ?? 0.3 }); drag.add(p);
      },
      move(e, p) { T.cursor = p; if (drag) drag.add(p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T),
    },
    smudge: {
      name: 'Blur & smudge', icon: 'pointer', key: 'r', cursor: 'none', tip: 'Blur & smudge (R): paint to soften, sharpen or smudge an area. Hold Alt to switch between blur and sharpen',
      down(e, p) {
        if (!T.canPaint()) return; let kind = T.smudgeMode || 'blur'; if (e.altKey && kind !== 'smudge') kind = kind === 'blur' ? 'sharpen' : 'blur'; const o = { size: T.brush.size, hardness: T.brush.hardness, strength: T.smudgeStrength ?? 0.5 };
        drag = kind === 'smudge' ? new SmudgeStroke(T, o) : new FxStroke(T, kind, o); drag.add(p);
      },
      move(e, p) { T.cursor = p; if (drag) drag.add(p); else T.view.draw(); },
      up() { drag?.end(); drag = null; },
      overlay: (ctx, v) => brushCursor(ctx, v, T),
    },
    fill: {
      name: 'Fill', icon: 'paint-bucket', key: 'g', cursor: 'crosshair', tip: 'Fill similar colors (G)',
      down(e, p) {
        if (!T.canPaint({ maskOk: true })) return; const l = T.doc.active;
        const tg = T.paintTarget();
        if (tg.qm) { // Quick mask: select (light color) or unselect (dark color) the area of similar color in the picture
          const [r, g, b] = hexToRgb(T.fg); const show = 0.2126 * r + 0.7152 * g + 0.0722 * b >= 128;
          const img = T.doc.composite.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, T.doc.w, T.doc.h);
          const m = magicWand(img, p.x, p.y, { tolerance: T.wandTolerance, contiguous: true });
          const q = quickMaskCanvas(T.doc); const mx = q.canvas.getContext('2d'); const md = mx.getImageData(0, 0, T.doc.w, T.doc.h); const d = md.data;
          for (let i = 0; i < m.length; i++) if (m[i] > 0) { const a = d[i * 4 + 3]; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255; d[i * 4 + 3] = show ? Math.max(a, 255 * m[i]) : a * (1 - m[i]); }
          mx.putImageData(md, 0, 0); quickMaskTouched(T.doc); T.commitQuickMask(show ? 'Quick mask: select' : 'Quick mask: unselect'); return;
        }
        if (tg.mask) { // on a mask: show (light color) or hide (dark color) the selection, or everything
          const [r, g, b] = hexToRgb(T.fg); const show = 0.2126 * r + 0.7152 * g + 0.0722 * b >= 128;
          const commit = T.doc.beginEdit(l, show ? 'Show with mask' : 'Hide with mask', { mask: true }); const mx = tg.canvas.getContext('2d'); const sel = selectionCanvas(T.doc);
          mx.globalCompositeOperation = show ? 'source-over' : 'destination-out';
          if (sel) { if (show) { const t = makeCanvas(T.doc.w, T.doc.h); const tx = t.getContext('2d'); tx.drawImage(sel, 0, 0); tx.globalCompositeOperation = 'source-in'; tx.fillStyle = '#fff'; tx.fillRect(0, 0, T.doc.w, T.doc.h); mx.drawImage(t, 0, 0); } else mx.drawImage(sel, 0, 0); }
          else { mx.fillStyle = '#fff'; mx.fillRect(0, 0, T.doc.w, T.doc.h); }
          mx.globalCompositeOperation = 'source-over'; commit(); return;
        }
        const x = l.canvas.getContext('2d', { willReadFrequently: true });
        const img = x.getImageData(0, 0, T.doc.w, T.doc.h); let m = magicWand(img, p.x, p.y, { tolerance: T.wandTolerance, contiguous: true });
        if (T.doc.selection) { const s = T.doc.selection; for (let i = 0; i < m.length; i++) m[i] *= s[i]; }
        const commit = T.doc.beginEdit(l, 'Fill'); const [r, g, b] = hexToRgb(T.fg);
        const lock = !!l.lockAlpha; // locked transparency: only pixels that are there change
        for (let i = 0; i < m.length; i++) if (m[i] > 0) { const j = i * 4, a = m[i]; img.data[j] = img.data[j] * (1 - a) + r * a; img.data[j + 1] = img.data[j + 1] * (1 - a) + g * a; img.data[j + 2] = img.data[j + 2] * (1 - a) + b * a; if (!lock) img.data[j + 3] = Math.max(img.data[j + 3], 255 * a); }
        x.putImageData(img, 0, 0); commit();
      },
    },
    gradient: {
      name: 'Gradient', icon: 'blend', key: 'shift+g', cursor: 'crosshair', tip: 'Gradient: drag to fill from foreground to background color',
      down(e, p) { if (T.canPaint({ maskOk: true })) drag = { a: p, b: p }; },
      move(e, p) { if (drag) { drag.b = p; T.view.draw(); } },
      up() {
        if (!drag) return; const { a, b } = drag; drag = null; const l = T.doc.active;
        const tg = T.paintTarget();
        if (tg.mask) { // on a mask the gradient fades the layer in or out (light shows, dark hides)
          const lum = (c) => { const [r, g, bb] = hexToRgb(c); return (0.2126 * r + 0.7152 * g + 0.0722 * bb) / 255; };
          const commit = tg.qm ? () => { quickMaskTouched(T.doc); T.commitQuickMask('Quick mask: gradient'); } : T.doc.beginEdit(l, 'Mask gradient', { mask: true }); const tmp = makeCanvas(T.doc.w, T.doc.h); const tx = tmp.getContext('2d');
          const g = tx.createLinearGradient(a.x, a.y, b.x, b.y); g.addColorStop(0, `rgba(255,255,255,${lum(T.fg)})`); g.addColorStop(1, `rgba(255,255,255,${T.gradientToTransparent ? 0 : lum(T.bg)})`); tx.fillStyle = g; tx.fillRect(0, 0, T.doc.w, T.doc.h);
          const sel = tg.qm ? null : selectionCanvas(T.doc); const mx = tg.canvas.getContext('2d');
          if (sel) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(sel, 0, 0); mx.globalCompositeOperation = 'destination-out'; mx.drawImage(sel, 0, 0); mx.globalCompositeOperation = 'source-over'; mx.drawImage(tmp, 0, 0); }
          else { mx.globalCompositeOperation = 'copy'; mx.drawImage(tmp, 0, 0); mx.globalCompositeOperation = 'source-over'; }
          commit(); return;
        }
        const commit = T.doc.beginEdit(l, 'Gradient');
        const tmp = makeCanvas(T.doc.w, T.doc.h); const tx = tmp.getContext('2d'); const g = tx.createLinearGradient(a.x, a.y, b.x, b.y); g.addColorStop(0, T.fg); g.addColorStop(1, T.gradientToTransparent ? T.fg + '00' : T.bg); tx.fillStyle = g; tx.fillRect(0, 0, T.doc.w, T.doc.h);
        const sel = selectionCanvas(T.doc); if (sel) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(sel, 0, 0); }
        const lx = l.canvas.getContext('2d'); lx.globalCompositeOperation = l.lockAlpha ? 'source-atop' : 'source-over'; lx.drawImage(tmp, 0, 0); lx.globalCompositeOperation = 'source-over'; commit();
      },
      overlay(ctx, v) { if (!drag) return; const a = v.toScreen(drag.a.x, drag.a.y), b = v.toScreen(drag.b.x, drag.b.y); ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.fillStyle = T.fg; ctx.beginPath(); ctx.arc(a.x, a.y, 5, 0, 7); ctx.fill(); ctx.fillStyle = T.bg; ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, 7); ctx.fill(); ctx.restore(); },
    },
    text: {
      name: 'Text', icon: 'type', key: 't', cursor: 'text', tip: 'Text (T): click to add text',
      down(e, p) {
        const hit = [...T.doc.layers].reverse().find((l) => l.type === 'text' && l.visible && inRect(p, textBounds(l)));
        if (hit) { T.doc.activeId = hit.id; T.editText(hit); return; }
        const l = T.doc.addLayer({ name: 'Text', type: 'text', text: { content: 'Your text', x: p.x, y: p.y, size: Math.round(Math.max(24, T.doc.h * 0.06)), color: T.fg, weight: 700, align: 'left', font: T.textFont || 'Inter, system-ui, sans-serif', shadow: false, stroke: false } });
        renderTextLayer(l, T.doc.w, T.doc.h); T.doc.render(); T.editText(l, true);
      },
    },
    shape: {
      name: 'Shape', icon: 'shapes', key: 'u', cursor: 'crosshair', tip: 'Shapes (U): drag to draw',
      down(e, p) { T.snap?.start(); const a = T.snap ? T.snap.point(p, e) : p; drag = { a, b: a }; },
      move(e, p) { if (drag) { if (T.snap) p = T.snap.point(p, e); drag.b = p; if (e.shiftKey) { const s = Math.max(Math.abs(p.x - drag.a.x), Math.abs(p.y - drag.a.y)); drag.b = { x: drag.a.x + Math.sign(p.x - drag.a.x) * s, y: drag.a.y + Math.sign(p.y - drag.a.y) * s }; } T.view.draw(); } },
      up() {
        if (!drag) return; const { a, b } = drag; drag = null; T.snap?.end(); if (Math.hypot(b.x - a.x, b.y - a.y) < 3) return;
        const l = T.doc.addLayer({ name: T.shapeKind[0].toUpperCase() + T.shapeKind.slice(1) });
        drawShape(l.canvas.getContext('2d'), T.shapeKind, a, b, T); T.doc.render(); T.view.draw();
      },
      overlay(ctx, v) { if (!drag) return; ctx.save(); ctx.translate(v.panX, v.panY); ctx.scale(v.zoom, v.zoom); ctx.globalAlpha = 0.8; drawShape(ctx, T.shapeKind, drag.a, drag.b, T); ctx.restore(); },
    },
    pen: createPenTool(T),
    eyedropper: {
      name: 'Eyedropper', icon: 'pipette', key: 'i', cursor: 'crosshair', tip: 'Eyedropper (I): pick a color',
      down(e, p) { const d = T.doc.composite.getContext('2d', { willReadFrequently: true }).getImageData(clamp(Math.floor(p.x), 0, T.doc.w - 1), clamp(Math.floor(p.y), 0, T.doc.h - 1), 1, 1).data; const c = rgbToHex(d[0], d[1], d[2]); if (e.altKey) T.setBg(c); else T.setFg(c); },
    },
    hand: {
      name: 'Hand', icon: 'hand', key: 'h', cursor: 'grab', tip: 'Hand (H or hold Space): move around',
      down(e) { drag = { x: e.clientX, y: e.clientY, px: T.view.panX, py: T.view.panY }; },
      move(e) { if (drag) { T.view.panX = drag.px + e.clientX - drag.x; T.view.panY = drag.py + e.clientY - drag.y; T.view.draw(); } },
      up() { drag = null; },
    },
    zoom: {
      name: 'Zoom', icon: 'zoom-in', key: 'z', cursor: 'zoom-in', tip: 'Zoom (Z). Alt+click zooms out',
      down(e) { const r = T.view.canvas.getBoundingClientRect(); T.view.setZoom(T.view.zoom * (e.altKey ? 0.5 : 2), e.clientX - r.left, e.clientY - r.top); },
    },
  };
  Object.assign(tools, createTransformTools(T));
  return tools;
}

function brushCursor(ctx, v, T, size = T.brush.size, hard = false) {
  if (!T.cursor) return; const s = v.toScreen(T.cursor.x, T.cursor.y); const r = (size / 2) * v.zoom;
  ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 2.5; ctx.beginPath();
  if (hard && r < 4) { // a small pencil: a crosshair, and the pixel it will paint
    ctx.moveTo(s.x - 9, s.y); ctx.lineTo(s.x - 3, s.y); ctx.moveTo(s.x + 3, s.y); ctx.lineTo(s.x + 9, s.y); ctx.moveTo(s.x, s.y - 9); ctx.lineTo(s.x, s.y - 3); ctx.moveTo(s.x, s.y + 3); ctx.lineTo(s.x, s.y + 9);
    ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke();
    if (v.zoom >= 4) { const n = Math.max(1, Math.round(size)); const q = v.toScreen(Math.round(T.cursor.x - n / 2), Math.round(T.cursor.y - n / 2)); ctx.strokeRect(q.x + 0.5, q.y + 0.5, n * v.zoom - 1, n * v.zoom - 1); }
    ctx.restore(); return;
  }
  ctx.arc(s.x, s.y, Math.max(1.5, r), 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
}
function paintHeal(T, a, b) {
  const x = T.healMask.getContext('2d'); x.strokeStyle = 'rgba(255,60,80,1)'; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = T.brush.size;
  x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x + 0.01, b.y); x.stroke();
}
function drawShape(x, kind, a, b, T) {
  x.save(); x.fillStyle = T.fg; x.strokeStyle = T.shapeStrokeColor || T.bg; x.lineWidth = T.shapeStroke || 0; x.lineCap = 'round'; x.lineJoin = 'round';
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
  x.beginPath();
  if (kind === 'rectangle') x.roundRect(x0, y0, w, hh, T.shapeRadius || 0);
  else if (kind === 'ellipse') x.ellipse(x0 + w / 2, y0 + hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2);
  else if (kind === 'triangle') { x.moveTo(x0 + w / 2, y0); x.lineTo(x0 + w, y0 + hh); x.lineTo(x0, y0 + hh); x.closePath(); }
  else if (kind === 'star') { const cx = x0 + w / 2, cy = y0 + hh / 2; for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.42 : 1; const ang = -Math.PI / 2 + (i * Math.PI) / 5; x.lineTo(cx + Math.cos(ang) * (w / 2) * r, cy + Math.sin(ang) * (hh / 2) * r); } x.closePath(); }
  else if (kind === 'line' || kind === 'arrow') {
    x.lineWidth = Math.max(2, T.shapeStroke || Math.max(3, T.brush.size / 4)); x.strokeStyle = T.fg; x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
    if (kind === 'arrow') { const ang = Math.atan2(b.y - a.y, b.x - a.x), L = x.lineWidth * 4; x.beginPath(); x.moveTo(b.x, b.y); x.lineTo(b.x - L * Math.cos(ang - 0.45), b.y - L * Math.sin(ang - 0.45)); x.lineTo(b.x - L * Math.cos(ang + 0.45), b.y - L * Math.sin(ang + 0.45)); x.closePath(); x.fillStyle = T.fg; x.fill(); }
    x.restore(); return;
  }
  x.fill(); if (T.shapeStroke) x.stroke(); x.restore();
}
function normRect(r) { const x = r.w < 0 ? r.x + r.w : r.x, y = r.h < 0 ? r.y + r.h : r.y; return { x, y, w: Math.abs(r.w), h: Math.abs(r.h) }; }
function inRect(p, r) { return p.x >= r.x && p.y >= r.y && p.x <= r.x + r.w && p.y <= r.y + r.h; }
function handleHit(r, p, zoom) {
  const tol = 10 / zoom; const nearL = Math.abs(p.x - r.x) < tol, nearR = Math.abs(p.x - (r.x + r.w)) < tol, nearT = Math.abs(p.y - r.y) < tol, nearB = Math.abs(p.y - (r.y + r.h)) < tol;
  const inX = p.x > r.x - tol && p.x < r.x + r.w + tol, inY = p.y > r.y - tol && p.y < r.y + r.h + tol;
  let m = ''; if (nearT && inX) m += 't'; if (nearB && inX) m += 'b'; if (nearL && inY) m += 'l'; if (nearR && inY) m += 'r';
  if (m) return m; if (inRect(p, r)) return 'move'; return null;
}
