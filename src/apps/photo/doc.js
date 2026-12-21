// Enterprise Photo document: layers, selection, history and saving into the shared project.
import { uid, makeCanvas, canvasToBlob, loadImage } from '../../core/dom.js';
import { CommandHistory } from '../../core/history.js';

export const BLEND_MODES = [
  ['source-over', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['color-dodge', 'Color dodge'], ['color-burn', 'Color burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'], ['difference', 'Difference'],
  ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Color'], ['luminosity', 'Luminosity'],
];

export function cloneCanvas(src) { const c = makeCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }

export class PhotoDoc {
  constructor({ id = uid('pdoc'), name = 'Untitled', w = 1600, h = 1000 } = {}) {
    this.id = id; this.name = name; this.w = w; this.h = h;
    this.layers = []; this.activeId = null; this.selection = null; // Float32Array(w*h) or null
    this.history = new CommandHistory({ limit: 40, onChange: () => this.onChange?.() });
    this.version = 0; this.pixelVersion = 0; this.saved = -1; this.source = null; // e.g. {app:'video', clipId, time}
    this.composite = makeCanvas(w, h);
    this.preview = null; // {layerId, canvas} live adjustment preview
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

  addLayer({ name, canvas, index, type = 'raster', text, record = true } = {}) {
    const l = { id: uid('lyr'), name: name || 'Layer ' + (this.layers.length + 1), canvas: canvas || makeCanvas(this.w, this.h), opacity: 1, blend: 'source-over', visible: true, locked: false, type, text };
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
    const l = { ...src, id: uid('lyr'), name: src.name + ' copy', canvas: cloneCanvas(src.canvas), text: src.text ? { ...src.text } : undefined };
    this.layers.splice(this.layers.indexOf(src) + 1, 0, l); this.activeId = l.id;
    this.pushStruct('Duplicate layer', before); this.changed(); return l;
  }
  mergeDown(id) {
    const i = this.layers.findIndex((l) => l.id === id); if (i <= 0) return;
    const before = this.structSnap(true);
    const top = this.layers[i], below = this.layers[i - 1];
    const x = below.canvas.getContext('2d'); x.globalAlpha = top.opacity; x.globalCompositeOperation = top.blend; x.drawImage(top.canvas, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    below.type = 'raster'; delete below.text;
    this.layers.splice(i, 1); this.activeId = below.id;
    this.pushStruct('Merge down', before); this.changed();
  }
  flattenAll() {
    const before = this.structSnap(true);
    const c = this.flatten(); this.layers = [{ id: uid('lyr'), name: 'Background', canvas: c, opacity: 1, blend: 'source-over', visible: true, locked: false, type: 'raster' }]; this.activeId = this.layers[0].id;
    this.pushStruct('Flatten image', before); this.changed();
  }

  /** Snapshot of document structure. withPixels copies every layer bitmap (for crop/resize/merge). */
  structSnap(withPixels) {
    return { w: this.w, h: this.h, activeId: this.activeId, layers: this.layers.map((l) => ({ ...l, canvas: withPixels ? cloneCanvas(l.canvas) : l.canvas, text: l.text ? { ...l.text } : undefined })) };
  }
  restoreStruct(s) {
    this.w = s.w; this.h = s.h; this.activeId = s.activeId;
    this.layers = s.layers.map((l) => ({ ...l, text: l.text ? { ...l.text } : undefined }));
    if (this.composite.width !== this.w || this.composite.height !== this.h) { this.composite.width = this.w; this.composite.height = this.h; this.selection = null; }
    this.changed();
  }
  pushStruct(label, before, withPixels = false) {
    const after = this.structSnap(withPixels);
    this.history.push({ label, undo: () => this.restoreStruct(before), redo: () => this.restoreStruct(after) });
  }

  layerById(id) { return this.layers.find((l) => l.id === id); }
  /** Record a pixel edit on one layer: call before modifying, then call the returned commit(). */
  beginEdit(layer, label) {
    const before = cloneCanvas(layer.canvas); const beforeText = layer.text ? { ...layer.text } : undefined; const beforeType = layer.type;
    return () => {
      const after = cloneCanvas(layer.canvas); const afterText = layer.text ? { ...layer.text } : undefined; const afterType = layer.type;
      // Look the layer up by id: undoing a structure change (canvas size, delete…) puts copies of the layers back.
      const put = (c, t, ty) => { const L = this.layerById(layer.id) || layer; const x = L.canvas.getContext('2d'); x.clearRect(0, 0, L.canvas.width, L.canvas.height); x.drawImage(c, 0, 0); L.text = t ? { ...t } : undefined; L.type = ty; this.changed(); };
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
  setSelection(mask, label = 'Selection') {
    const old = this.selection; this.selection = mask;
    this.history.push({ label, undo: () => { this.selection = old; this.changed(true); }, redo: () => { this.selection = mask; this.changed(true); } });
    this.changed(true);
  }

  changed(selectionOnly = false) { this.version++; if (!selectionOnly) { this.pixelVersion++; this.preview = null; this.render(); } this.onChange?.(selectionOnly); }

  /** Composite all visible layers into this.composite. */
  render() {
    const c = this.composite; if (c.width !== this.w || c.height !== this.h) { c.width = this.w; c.height = this.h; }
    const x = c.getContext('2d'); x.clearRect(0, 0, this.w, this.h);
    for (const l of this.layers) {
      if (!l.visible) continue;
      x.globalAlpha = l.opacity; x.globalCompositeOperation = l.blend;
      if (this.preview && this.preview.layerId === l.id) x.drawImage(this.preview.canvas, 0, 0, this.w, this.h);
      else x.drawImage(l.canvas, 0, 0);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  }
  flatten() { this.render(); return cloneCanvas(this.composite); }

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
      const assetId = 'photo-' + this.id + '-' + l.id;
      const blob = await canvasToBlob(l.canvas, 'image/png');
      await project.assets.add(blob, { id: assetId, name: this.name + ' · ' + l.name + '.png', type: 'image', internal: true });
      layers.push({ id: l.id, name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, type: l.type, text: l.text, assetId });
    }
    // remove assets of deleted layers
    const keep = new Set(layers.map((l) => l.assetId));
    for (const a of [...project.current.assets]) if (a.id.startsWith('photo-' + this.id + '-') && !keep.has(a.id)) await project.assets.remove(a.id);
    this.saved = this.version;
    this.meta = { id: this.id, name: this.name, w: this.w, h: this.h, activeId: this.activeId, layers, source: this.source };
    return this.meta;
  }
  static async load(meta, project) {
    const d = new PhotoDoc({ id: meta.id, name: meta.name, w: meta.w, h: meta.h });
    for (const lm of meta.layers) {
      const canvas = makeCanvas(meta.w, meta.h);
      const blob = await project.assets.blob(lm.assetId);
      if (blob) { const img = await loadImage(blob); canvas.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(img.src); }
      d.layers.push({ ...lm, canvas });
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
