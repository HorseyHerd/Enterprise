// Enterprise Photo document: layers, selection, history and saving into the shared project.
import { uid, makeCanvas, canvasToBlob, loadImage } from '../../core/dom.js';
import { CommandHistory } from '../../core/history.js';
import { renderAdjustment, defaultParams, kindName, isIdentity } from '../../vision/colorops.js';

export const BLEND_MODES = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['color-dodge', 'Color dodge'], ['color-burn', 'Color burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'],
  ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
];

export function cloneCanvas(src) { const c = makeCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }
const cloneAdj = (a) => (a ? JSON.parse(JSON.stringify(a)) : undefined);
/** A copy of a layer's settings; pixels (canvas, mask) are shared unless withPixels. */
function copyLayer(l, withPixels) { return { ...l, canvas: withPixels ? cloneCanvas(l.canvas) : l.canvas, mask: l.mask && withPixels ? cloneCanvas(l.mask) : l.mask, text: l.text ? { ...l.text } : undefined, adj: cloneAdj(l.adj) }; }
/** A mask is a canvas whose alpha is how much of the layer shows (white paint shows, erasing hides). */
export function makeMask(w, h, fill = true) { const c = makeCanvas(w, h); if (fill) { const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); } return c; }

export class PhotoDoc {
  constructor({ id = uid('pdoc'), name = 'Untitled', w = 1600, h = 1000 } = {}) {
    this.id = id; this.name = name; this.w = w; this.h = h;
    this.layers = []; this.activeId = null; this.selection = null; // Float32Array(w*h) or null
    this.history = new CommandHistory({ limit: 40, onChange: () => this.onChange?.() });
    this.version = 0; this.pixelVersion = 0; this.saved = -1; this.source = null; // e.g. {app:'video', clipId, time}
    this.composite = makeCanvas(w, h);
    this.preview = null; // {layerId, canvas} live adjustment preview
    this.maskEdit = false; // paint tools work on the active layer's mask
    this.viewMask = false; // show the active layer's mask in black and white instead of the picture
    this._below = null; this._scratch = null;
    // While you paint or drag a slider on a big image, adjustment layers are worked out on a smaller copy;
    // the app turns this off (and redraws sharp) as soon as you stop.
    this.interactive = false; this._proxyUsed = false; this._proxy = null;
  }
  get active() { return this.layers.find((l) => l.id === this.activeId) || this.layers[this.layers.length - 1]; }

  static async fromImage(src, name = 'Image') {
    const img = src instanceof Blob ? await loadImage(src) : src;
    const w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height;
    const d = new PhotoDoc({ name, w, h });
    const l = d.addLayer({ name: 'Background' }); l.canvas.getContext('2d').drawImage(img, 0, 0, w, h);
    if (src instanceof Blob && img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    d.history.clear(); d.render(); return d;
  }
  static blank(w, h, fill = '#ffffff', name = 'Untitled') {
    const d = new PhotoDoc({ name, w, h }); const l = d.addLayer({ name: 'Background' });
    if (fill) { const x = l.canvas.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, w, h); }
    d.history.clear(); d.render(); return d;
  }

  addLayer({ name, canvas, index, type = 'raster', text, adj, mask = null, record = true } = {}) {
    // Adjustment layers hold settings, not pixels: their canvas is a 1×1 placeholder.
    const l = { id: uid('lyr'), name: name || (type === 'adjust' ? kindName(adj?.kind) : 'Layer ' + (this.layers.length + 1)), canvas: canvas || (type === 'adjust' ? makeCanvas(1, 1) : makeCanvas(this.w, this.h)), opacity: 1, blend: 'source-over', visible: true, locked: false, type, text, adj: type === 'adjust' ? { kind: adj?.kind || 'adjust', params: adj?.params || defaultParams(adj?.kind || 'adjust') } : undefined, mask, maskOn: true };
    const at = index ?? (this.active ? this.layers.indexOf(this.active) + 1 : this.layers.length);
    const before = this.structSnap(false);
    this.layers.splice(at, 0, l); this.activeId = l.id;
    if (record) this.pushStruct('Add layer', before);
    this.changed(); return l;
  }
  removeLayer(id) {
    if (this.layers.length <= 1) return;
    const before = this.structSnap(false);
    const i = this.layers.findIndex((l) => l.id === id); if (i < 0) return;
    this.layers.splice(i, 1); this.activeId = this.layers[Math.max(0, i - 1)].id;
    this.pushStruct('Delete layer', before); this.changed();
  }
  moveLayer(id, dir) {
    const i = this.layers.findIndex((l) => l.id === id); const j = i + dir; if (i < 0 || j < 0 || j >= this.layers.length) return;
    const before = this.structSnap(false);
    [this.layers[i], this.layers[j]] = [this.layers[j], this.layers[i]];
    this.pushStruct('Reorder layers', before); this.changed();
  }
  duplicateLayer(id) {
    const src = this.layers.find((l) => l.id === id); if (!src) return;
    const before = this.structSnap(false);
    const l = { ...copyLayer(src, true), id: uid('lyr'), name: src.name + ' copy' };
    this.layers.splice(this.layers.indexOf(src) + 1, 0, l); this.activeId = l.id;
    this.pushStruct('Duplicate layer', before); this.changed(); return l;
  }
  /** Returns false (and changes nothing) when the layer below is an adjustment layer. */
  mergeDown(id) {
    const i = this.layers.findIndex((l) => l.id === id); if (i <= 0) return false;
    const top = this.layers[i], below = this.layers[i - 1]; if (below.type === 'adjust') return false;
    const before = this.structSnap(true);
    this.bakeMask(below);
    const x = below.canvas.getContext('2d');
    if (top.type === 'adjust') { // apply the adjustment to the layer below
      if (top.visible && !isIdentity(top.adj)) { const out = this.masked(renderAdjustment(below.canvas, top.adj, top.blend), top); x.globalAlpha = top.opacity; x.globalCompositeOperation = 'source-atop'; x.drawImage(out, 0, 0); }
    } else if (top.visible) { x.globalAlpha = top.opacity; x.globalCompositeOperation = top.blend; x.drawImage(this.masked(top.canvas, top), 0, 0); }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    below.type = 'raster'; delete below.text;
    this.layers.splice(i, 1); this.activeId = below.id; this.maskEdit = false;
    this.pushStruct('Merge down', before); this.changed(); return true;
  }
  flattenAll() {
    const before = this.structSnap(true);
    const c = this.flatten(); this.layers = [{ id: uid('lyr'), name: 'Background', canvas: c, opacity: 1, blend: 'source-over', visible: true, locked: false, type: 'raster', mask: null, maskOn: true }]; this.activeId = this.layers[0].id; this.maskEdit = false; this.viewMask = false;
    this.pushStruct('Flatten image', before); this.changed();
  }

  /** Snapshot of document structure. withPixels copies every layer bitmap (for crop/resize/merge). */
  structSnap(withPixels) {
    return { w: this.w, h: this.h, activeId: this.activeId, layers: this.layers.map((l) => copyLayer(l, withPixels)) };
  }
  restoreStruct(s) {
    this.w = s.w; this.h = s.h; this.activeId = s.activeId;
    this.layers = s.layers.map((l) => copyLayer(l, false));
    if (this.maskEdit && !this.active?.mask) this.maskEdit = false; if (this.viewMask && !this.active?.mask) this.viewMask = false;
    if (this.composite.width !== this.w || this.composite.height !== this.h) { this.composite.width = this.w; this.composite.height = this.h; this.selection = null; }
    this.changed();
  }
  pushStruct(label, before, withPixels = false) {
    const after = this.structSnap(withPixels);
    this.history.push({ label, undo: () => this.restoreStruct(before), redo: () => this.restoreStruct(after) });
  }

  layerById(id) { return this.layers.find((l) => l.id === id); }
  /** Record a pixel edit on one layer: call before modifying, then call the returned commit(). */
  /** Start a pixel edit; call the returned function when done to record it. mask: edit the mask; withMask: the picture and its mask together (one undo step). */
  beginEdit(layer, label, { mask = false, withMask = false } = {}) {
    const parts = mask ? ['mask'] : withMask && layer.mask ? ['canvas', 'mask'] : ['canvas'];
    const before = parts.map((p) => cloneCanvas(layer[p])); const beforeText = layer.text ? { ...layer.text } : undefined; const beforeType = layer.type;
    return () => {
      const after = parts.map((p) => cloneCanvas(layer[p])); const afterText = layer.text ? { ...layer.text } : undefined; const afterType = layer.type;
      // Look the layer up by id: undoing a structure change (canvas size, delete…) puts copies of the layers back.
      const put = (cs, t, ty) => {
        const L = this.layerById(layer.id) || layer;
        parts.forEach((p, i) => { const target = L[p]; if (!target) return; const x = target.getContext('2d'); x.clearRect(0, 0, target.width, target.height); x.drawImage(cs[i], 0, 0); });
        if (!mask) { L.text = t ? { ...t } : undefined; L.type = ty; } this.changed();
      };
      this.history.push({ label, undo: () => put(before, beforeText, beforeType), redo: () => put(after, afterText, afterType) });
      this.changed();
    };
  }
  setProp(layer, prop, value, label) {
    const old = layer[prop]; if (old === value) return; layer[prop] = value;
    const L = () => this.layerById(layer.id) || layer;
    this.history.push({ label: label || 'Change ' + prop, undo: () => { L()[prop] = old; this.changed(); }, redo: () => { L()[prop] = value; this.changed(); } });
    this.changed();
  }
  /** Record a change of an adjustment layer's settings (params were already changed live; `before` is the copy from the start). */
  commitAdj(layer, before, label = 'Edit ' + kindName(layer.adj?.kind)) {
    const after = cloneAdj(layer.adj); if (JSON.stringify(after) === JSON.stringify(before)) return;
    const L = () => this.layerById(layer.id) || layer;
    this.history.push({ label, undo: () => { L().adj = cloneAdj(before); this.changed(); }, redo: () => { L().adj = cloneAdj(after); this.changed(); } });
    this.changed();
  }
  addAdjustment(kind, params, { name, record = true } = {}) { return this.addLayer({ type: 'adjust', adj: { kind, params: params || defaultParams(kind) }, name, record }); }

  /* ---------- Layer masks ---------- */
  /** mode: 'reveal' (show all), 'hide' (hide all) or 'selection' (show the selection). */
  addMask(layer, mode = 'reveal') {
    const before = this.structSnap(false);
    const m = mode === 'selection' && this.selection ? this.selectionMask() : makeMask(this.w, this.h, mode !== 'hide');
    layer.mask = m; layer.maskOn = true; this.activeId = layer.id; this.maskEdit = true;
    this.pushStruct(mode === 'selection' ? 'Add mask from selection' : 'Add layer mask', before); this.changed();
  }
  /** A mask canvas that shows the selection (white, with the selection's softness as alpha). */
  selectionMask() {
    const m = makeMask(this.w, this.h, false); if (!this.selection) return m;
    const x = m.getContext('2d'); const d = x.createImageData(this.w, this.h);
    for (let i = 0; i < this.selection.length; i++) { const j = i * 4; d.data[j] = d.data[j + 1] = d.data[j + 2] = 255; d.data[j + 3] = this.selection[i] * 255; }
    x.putImageData(d, 0, 0); return m;
  }
  setMask(layer, canvas, label) { const before = this.structSnap(false); layer.mask = canvas; if (!canvas) { this.maskEdit = false; this.viewMask = false; } this.pushStruct(label, before); this.changed(); }
  invertMask(layer) { if (!layer.mask) return; const c = makeMask(this.w, this.h, true); const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-out'; x.drawImage(layer.mask, 0, 0); this.setMask(layer, c, 'Invert mask'); }
  deleteMask(layer) { if (layer.mask) this.setMask(layer, null, 'Delete layer mask'); }
  /** Make the mask part of the pixels (hidden parts become transparent) and remove it. */
  applyMask(layer) {
    if (!layer.mask || layer.type === 'adjust') return; const before = this.structSnap(false);
    layer.canvas = this.masked(layer.canvas, layer, true); layer.mask = null; this.maskEdit = false; this.viewMask = false; if (layer.type === 'text') { layer.type = 'raster'; delete layer.text; }
    this.pushStruct('Apply layer mask', before); this.changed();
  }
  bakeMask(layer) { if (layer.mask && layer.type !== 'adjust') { if (layer.maskOn !== false) layer.canvas = this.masked(layer.canvas, layer, true); layer.mask = null; } }
  /** Selection (Float32Array) from a layer's mask. */
  maskToSelection(layer) { if (!layer.mask) return null; const d = layer.mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, this.w, this.h).data; const m = new Float32Array(this.w * this.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; }
  /** `src` with the layer's mask applied (a scratch canvas unless `fresh`), or `src` itself when the layer has no active mask. */
  masked(src, layer, fresh = false) {
    if (!layer.mask || layer.maskOn === false) return src;
    const t = fresh ? makeCanvas(this.w, this.h) : this.scratch(); const x = t.getContext('2d');
    x.globalCompositeOperation = 'copy'; x.globalAlpha = 1; x.drawImage(src, 0, 0, this.w, this.h); x.globalCompositeOperation = 'destination-in'; x.drawImage(layer.mask, 0, 0); x.globalCompositeOperation = 'source-over';
    return t;
  }
  scratch() { if (!this._scratch || this._scratch.width !== this.w || this._scratch.height !== this.h) this._scratch = makeCanvas(this.w, this.h); return this._scratch; }

  setSelection(mask, label = 'Selection') {
    const old = this.selection; this.selection = mask;
    this.history.push({ label, undo: () => { this.selection = old; this.changed(true); }, redo: () => { this.selection = mask; this.changed(true); } });
    this.changed(true);
  }

  changed(selectionOnly = false) { this.version++; if (!selectionOnly) { this.pixelVersion++; this.preview = null; this.render(); } this.onChange?.(selectionOnly); }

  /** Composite all visible layers into this.composite. */
  render() {
    const c = this.composite; if (c.width !== this.w || c.height !== this.h) { c.width = this.w; c.height = this.h; this._below = null; }
    const x = c.getContext('2d'); const L = this.layers; const ai = L.indexOf(this.active); this._proxyUsed = false;
    // While you paint or drag a slider, only the active layer changes: reuse the picture of everything below it
    // (worth it when that includes adjustment layers or several layers).
    const key = this.pixelVersion + '|' + this.activeId + '|' + L.length;
    const cacheable = ai > 0 && (ai >= 3 || L.slice(0, ai).some((l) => l.type === 'adjust' && l.visible));
    let start = 0;
    x.globalAlpha = 1;
    if (cacheable && this._below?.key === key) { x.globalCompositeOperation = 'copy'; x.drawImage(this._below.canvas, 0, 0); start = ai; }
    else { x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, this.w, this.h); }
    for (let i = start; i < L.length; i++) {
      if (i === ai && cacheable && start === 0) { const b = this._below?.canvas && this._below.canvas.width === this.w && this._below.canvas.height === this.h ? this._below.canvas : makeCanvas(this.w, this.h); const bx = b.getContext('2d'); bx.globalCompositeOperation = 'copy'; bx.drawImage(c, 0, 0); this._below = { key, canvas: b }; }
      this.drawLayer(x, L[i]);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (this.viewMask && this.active?.mask) { x.fillStyle = '#000'; x.fillRect(0, 0, this.w, this.h); x.drawImage(this.active.mask, 0, 0); }
  }
  drawLayer(x, l) {
    if (!l.visible) return;
    if (l.type === 'adjust') {
      if (!l.adj || isIdentity(l.adj)) return;
      const px = this.w * this.h; let out;
      if (this.interactive && px > 4e6 && x.canvas.width === this.w) {
        const k = Math.sqrt(4e6 / px); const pw = Math.max(1, Math.round(this.w * k)), ph = Math.max(1, Math.round(this.h * k));
        if (!this._proxy) this._proxy = makeCanvas(pw, ph); if (this._proxy.width !== pw || this._proxy.height !== ph) { this._proxy.width = pw; this._proxy.height = ph; }
        const pc = this._proxy.getContext('2d'); pc.globalCompositeOperation = 'copy'; pc.drawImage(x.canvas, 0, 0, pw, ph);
        const t = this.scratch(); const tx = t.getContext('2d'); tx.globalAlpha = 1; tx.globalCompositeOperation = 'copy'; tx.drawImage(renderAdjustment(this._proxy, l.adj, l.blend), 0, 0, this.w, this.h);
        if (l.mask && l.maskOn !== false) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(l.mask, 0, 0); }
        tx.globalCompositeOperation = 'source-over'; out = t; this._proxyUsed = true;
      } else out = this.masked(renderAdjustment(x.canvas, l.adj, l.blend), l);
      x.globalAlpha = l.opacity; x.globalCompositeOperation = 'source-atop'; x.drawImage(out, 0, 0); return;
    }
    const src = this.preview && this.preview.layerId === l.id ? this.preview.canvas : l.canvas;
    const m = l.mask && l.maskOn !== false ? this.masked(src, l) : src;
    x.globalAlpha = l.opacity; x.globalCompositeOperation = l.blend; x.drawImage(m, 0, 0, this.w, this.h);
  }
  flatten() { this.render(); return cloneCanvas(this.composite); }
  /** The picture made by the visible layers below `layer` (what an adjustment layer works on), at most `max` pixels across. */
  compositeUnder(layer, max = Infinity) {
    const i = this.layers.indexOf(layer); const c = makeCanvas(this.w, this.h); const x = c.getContext('2d');
    for (let j = 0; j < i; j++) this.drawLayer(x, this.layers[j]);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    const s = Math.min(1, max / Math.max(this.w, this.h)); if (s >= 1) return c;
    const d = makeCanvas(Math.max(1, Math.round(this.w * s)), Math.max(1, Math.round(this.h * s))); const dx = d.getContext('2d'); dx.imageSmoothingQuality = 'high'; dx.drawImage(c, 0, 0, d.width, d.height); return d;
  }

  async toBlob(type = 'image/png', quality = 0.92, scale = 1) {
    const flat = this.flatten();
    let c = flat;
    if (type === 'image/jpeg') { c = makeCanvas(flat.width, flat.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(flat, 0, 0); }
    if (scale !== 1) { const s = makeCanvas(c.width * scale, c.height * scale); const x = s.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, s.width, s.height); c = s; }
    return canvasToBlob(c, type, quality);
  }

  /* ---------- Persistence (layers stored as hidden PNG assets in the project) ---------- */
  async save(project) {
    if (this.saved === this.version) return this.meta;
    const layers = [];
    for (const l of this.layers) {
      let assetId = null, maskId = null;
      if (l.type !== 'adjust') {
        assetId = 'photo-' + this.id + '-' + l.id;
        await project.assets.add(await canvasToBlob(l.canvas, 'image/png'), { id: assetId, name: this.name + ' · ' + l.name + '.png', type: 'image', internal: true });
      }
      if (l.mask) {
        maskId = 'photo-' + this.id + '-' + l.id + '-mask';
        await project.assets.add(await canvasToBlob(l.mask, 'image/png'), { id: maskId, name: this.name + ' · ' + l.name + ' mask.png', type: 'image', internal: true });
      }
      layers.push({ id: l.id, name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, type: l.type, text: l.text, adj: cloneAdj(l.adj), assetId, maskId, maskOn: l.maskOn !== false });
    }
    // remove assets of deleted layers and masks
    const keep = new Set(layers.flatMap((l) => [l.assetId, l.maskId]).filter(Boolean));
    for (const a of [...project.current.assets]) if (a.id.startsWith('photo-' + this.id + '-') && !keep.has(a.id)) await project.assets.remove(a.id);
    this.saved = this.version;
    this.meta = { id: this.id, name: this.name, w: this.w, h: this.h, activeId: this.activeId, layers, source: this.source };
    return this.meta;
  }
  static async load(meta, project) {
    const d = new PhotoDoc({ id: meta.id, name: meta.name, w: meta.w, h: meta.h });
    const draw = async (id, c) => { const blob = id && (await project.assets.blob(id)); if (blob) { const img = await loadImage(blob); c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(img.src); } return c; };
    for (const lm of meta.layers) {
      const canvas = lm.type === 'adjust' ? makeCanvas(1, 1) : await draw(lm.assetId, makeCanvas(meta.w, meta.h));
      const mask = lm.maskId ? await draw(lm.maskId, makeCanvas(meta.w, meta.h)) : null;
      d.layers.push({ ...lm, adj: cloneAdj(lm.adj), canvas, mask, maskOn: lm.maskOn !== false });
    }
    d.activeId = meta.activeId || d.layers[0]?.id; d.source = meta.source || null;
    d.render(); d.history.clear(); d.saved = d.version; d.meta = meta;
    return d;
  }
  async removeFrom(project) { for (const a of [...project.current.assets]) if (a.id.startsWith('photo-' + this.id + '-')) await project.assets.remove(a.id); }
}

/** Render a text layer from its properties. */
export function renderTextLayer(layer, w, h) {
  const t = layer.text; const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, w, h);
  x.save(); x.font = `${t.italic ? 'italic ' : ''}${t.weight || 700} ${t.size}px ${t.font || 'Inter, system-ui, sans-serif'}`;
  x.textAlign = t.align || 'left'; x.textBaseline = 'top'; x.fillStyle = t.color || '#ffffff';
  if (t.shadow) { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = t.size * 0.15; x.shadowOffsetY = t.size * 0.05; }
  const lines = String(t.content || '').split('\n');
  lines.forEach((line, i) => {
    const y = t.y + i * t.size * (t.lineHeight || 1.15);
    if (t.stroke) { x.lineWidth = Math.max(1, t.size * 0.06); x.strokeStyle = t.strokeColor || '#000'; x.lineJoin = 'round'; x.strokeText(line, t.x, y); }
    x.fillText(line, t.x, y);
  });
  x.restore();
}
export function textBounds(layer) {
  const t = layer.text; const c = document.createElement('canvas').getContext('2d'); c.font = `${t.italic ? 'italic ' : ''}${t.weight || 700} ${t.size}px ${t.font || 'Inter, system-ui, sans-serif'}`;
  const lines = String(t.content || '').split('\n'); const w = Math.max(...lines.map((l) => c.measureText(l).width), 10); const h = lines.length * t.size * (t.lineHeight || 1.15);
  const x = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x;
  return { x, y: t.y, w, h };
}
