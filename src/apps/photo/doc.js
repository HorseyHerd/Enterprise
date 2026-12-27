// Enterprise Photo document: layers (with folders, clipping masks, layer styles and fill layers), selection,
// history and saving into the shared project.
//
// Layers are kept in one flat list, bottom first. A layer inside a folder has `parent` set to the folder's id,
// and a folder's layers always sit directly below the folder in the list (fixTree() keeps it that way).
// A layer with `clip` set is clipped to the nearest unclipped layer below it in the same folder.
import { uid, makeCanvas, canvasToBlob, loadImage } from '../../core/dom.js';
import { cleanPaths } from './paths.js';
import { CommandHistory } from '../../core/history.js';
import { renderAdjustment, defaultParams, kindName, isIdentity } from '../../vision/colorops.js';
import { ALL_BLENDS, blendDraw } from './blend.js';
import { computeEffects, hasFx } from './styles.js';
import { renderFill, fillName } from './fills.js';
import { renderFilterAdj, liveBudget, filterLayerName } from './filterlayer.js';

/** [value, label] of every layer blend mode (see blend.js for the grouped menu). */
export const BLEND_MODES = ALL_BLENDS;
export const isGroup = (l) => l?.type === 'group';
/** Layers with their own pixels (pictures, text, fill layers). */
export const hasPixels = (l) => !!l && l.type !== 'adjust' && l.type !== 'group';

let REV = 1;
/** Mark a layer's pixels as changed (its layer style is worked out again). */
export const touch = (l) => { if (l) l._rev = ++REV; };
export function cloneCanvas(src) { const c = makeCanvas(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c; }
const cloneJSON = (a) => (a == null ? undefined : JSON.parse(JSON.stringify(a)));
const cloneAdj = cloneJSON;
/** An adjustment layer's name: its kind (Curves, Levels…), or the filter of a filter layer. */
export const adjName = (adj) => (adj?.kind === 'filter' ? filterLayerName(adj) : kindName(adj?.kind));
// Small numbers standing for objects (live previews) in cache keys.
const objIds = new WeakMap(); let objN = 0;
const objId = (o) => { if (!o) return ''; let n = objIds.get(o); if (!n) objIds.set(o, (n = ++objN)); return n; };
/** A copy of a layer's settings; pixels (canvas, mask) are shared unless withPixels. */
function copyLayer(l, withPixels) {
  const own = withPixels && hasPixels(l);
  const c = { ...l, canvas: own ? cloneCanvas(l.canvas) : l.canvas, mask: l.mask && withPixels ? cloneCanvas(l.mask) : l.mask, text: l.text ? { ...l.text } : undefined, adj: cloneAdj(l.adj), fx: cloneJSON(l.fx), fill: cloneJSON(l.fill) };
  delete c._fx; delete c._shift; return c;
}
/** A mask is a canvas whose alpha is how much of the layer shows (white paint shows, erasing hides). */
export function makeMask(w, h, fill = true) { const c = makeCanvas(w, h); if (fill) { const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); } return c; }
const maskOn = (l) => !!l.mask && l.maskOn !== false;

export class PhotoDoc {
  constructor({ id = uid('pdoc'), name = 'Untitled', w = 1600, h = 1000 } = {}) {
    this.id = id; this.name = name; this.w = w; this.h = h;
    this.layers = []; this.activeId = null; this.selection = null; // Float32Array(w*h) or null
    this.picked = new Set(); // more layers chosen in the Layers panel (Ctrl/Shift+click), besides the active one
    this.history = new CommandHistory({ limit: 40, onChange: () => this.onChange?.() });
    this.version = 0; this.pixelVersion = 0; this.saved = -1; this.source = null; // e.g. {app:'video', clipId, time}
    this.composite = makeCanvas(w, h);
    this.preview = null; // {layerId, canvas} live adjustment preview
    this.previewMask = null; // {layerId, canvas} live preview of a filter on a layer mask (full size)
    this.maskEdit = false; // paint tools work on the active layer's mask
    this.viewMask = false; // show the active layer's mask in black and white instead of the picture
    this.guides = []; // {axis: 'x'|'y', pos} in document pixels
    this.paths = []; this.activePathId = null; // Pen tool paths (see paths.js)
    this.channels = []; // saved selections: { id, name, canvas } (white, the selection in its transparency)
    this.lastSelection = null; // for Select > Reselect
    this._below = null; this._scratch = null; this._pool = [];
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

  /* ---------- Folders (layer groups) ---------- */
  layerById(id) { return this.layers.find((l) => l.id === id); }
  /** parent id ('' for the top) -> its layers, bottom first. */
  childMap() {
    const ids = new Set(this.layers.map((l) => l.id)); const m = new Map([['', []]]);
    for (const l of this.layers) { const p = l.parent && ids.has(l.parent) ? l.parent : ''; if (!m.has(p)) m.set(p, []); m.get(p).push(l); }
    return m;
  }
  parentOf(l) { return l?.parent ? this.layerById(l.parent) : null; }
  ancestors(l) { const out = []; let p = this.parentOf(l); while (p && out.length < 64) { out.push(p); p = this.parentOf(p); } return out; }
  siblings(l, m = this.childMap()) { return m.get(l?.parent || '') || []; }
  /** Every layer inside a folder, in list order (bottom first). */
  descendants(g) { if (!isGroup(g)) return []; return this.layers.filter((l) => l !== g && this.ancestors(l).includes(g)); }
  depth(l) { return this.ancestors(l).length; }
  /** Shown, and so are all the folders it is in. */
  shownDeep(l) { return !!l?.visible && this.ancestors(l).every((a) => a.visible); }
  /** Put the list back together from parent -> children lists (and set each layer's parent). */
  setTree(m) {
    const out = []; const seen = new Set();
    const walk = (pid, depth) => { for (const l of m.get(pid) || []) { if (seen.has(l)) continue; seen.add(l); l.parent = pid || null; if (isGroup(l) && depth < 60) walk(l.id, depth + 1); out.push(l); } };
    walk('', 0);
    for (const l of this.layers) if (!seen.has(l)) { l.parent = null; out.push(l); } // never lose a layer
    this.layers = out;
  }
  /** Repair folder links (missing folders, loops) and put each folder's layers directly below it. */
  fixTree() {
    const byId = new Map(this.layers.map((l) => [l.id, l]));
    for (const l of this.layers) if (l.parent && (l.parent === l.id || !isGroup(byId.get(l.parent)))) l.parent = null;
    for (const l of this.layers) {
      const seen = new Set([l.id]); let p = l.parent ? byId.get(l.parent) : null;
      while (p) { if (seen.has(p.id)) { l.parent = null; break; } seen.add(p.id); p = p.parent ? byId.get(p.parent) : null; }
    }
    this.setTree(this.childMap()); this.fixClips();
  }
  /** A layer at the bottom of its folder has nothing to clip to. */
  fixClips(m = this.childMap()) { for (const list of m.values()) if (list[0]?.clip) { list[0].clip = false; delete list[0]._autoClip; } }
  /** Layers chosen in the Layers panel (the active one included), bottom first. */
  pickedLayers() {
    const ids = new Set([...this.picked].filter((id) => this.layerById(id))); if (this.activeId) ids.add(this.activeId);
    return this.layers.filter((l) => ids.has(l.id));
  }
  /** Leave out layers whose folder is also in the list (the folder brings them along). */
  topmostOnly(list) { return list.filter((l) => !this.ancestors(l).some((a) => list.includes(a))); }
  nextName(base) { let n = 1; const names = new Set(this.layers.map((l) => l.name)); while (names.has(base + ' ' + n)) n++; return base + ' ' + n; }

  /* ---------- Adding and removing layers ---------- */
  addLayer({ name, canvas, index, type = 'raster', text, adj, fill, mask = null, record = true, parent, clip, blend } = {}) {
    // Adjustment layers and folders hold settings, not pixels: their canvas is a 1×1 placeholder.
    const placeholder = type === 'adjust' || type === 'group';
    const l = {
      id: uid('lyr'), name: name || (type === 'adjust' ? adjName(adj) : type === 'group' ? this.nextName('Group') : type === 'fill' ? fillName(fill) : 'Layer ' + (this.layers.length + 1)),
      canvas: canvas || (placeholder ? makeCanvas(1, 1) : makeCanvas(this.w, this.h)), opacity: 1, blend: blend || (type === 'group' ? 'pass-through' : 'source-over'), visible: true, locked: false, type, text,
      adj: type === 'adjust' ? { kind: adj?.kind || 'adjust', params: adj?.params || defaultParams(adj?.kind || 'adjust') } : undefined,
      fill: type === 'fill' ? cloneJSON(fill) || { kind: 'solid', color: '#3b82f6' } : undefined,
      mask, maskOn: true, parent: null, clip: false, fillOpacity: 1, collapsed: type === 'group' ? false : undefined,
    };
    if (type === 'fill') renderFill(l.canvas, l.fill, this.w, this.h);
    touch(l);
    const before = this.structSnap(false);
    if (index != null) {
      this.layers.splice(Math.max(0, Math.min(this.layers.length, index)), 0, l); l.parent = parent ?? null; l.clip = !!clip;
    } else {
      // Above the active layer, in its folder; into an open folder when a folder is active.
      const m = this.childMap(); const a = this.active;
      if (parent !== undefined) { const list = m.get(parent || '') || []; if (!m.has(parent || '')) m.set(parent || '', list); list.push(l); }
      else if (!a) m.get('').push(l);
      else if (isGroup(a) && !a.collapsed) { const list = m.get(a.id) || []; m.set(a.id, list); list.push(l); }
      else { const list = m.get(a.parent || ''); const i = list.indexOf(a); list.splice(i + 1, 0, l); if (clip == null && (a.clip || list[i + 2]?.clip) && type !== 'group') l.clip = true; }
      if (clip != null) l.clip = !!clip;
      this.layers.push(l); this.setTree(m);
    }
    this.activeId = l.id; this.picked.clear(); this.fixClips();
    if (record) this.pushStruct(type === 'group' ? 'New group' : 'Add layer', before);
    this.changed(); return l;
  }
  addAdjustment(kind, params, { name, record = true } = {}) { return this.addLayer({ type: 'adjust', adj: { kind, params: params || defaultParams(kind) }, name, record }); }
  addFill(fill, { name, record = true } = {}) { return this.addLayer({ type: 'fill', fill, name, record }); }
  /** Remove layers (a folder goes with everything in it). At least one layer always stays. */
  removeLayers(ids) {
    const set = new Set(); for (const id of ids) { const l = this.layerById(id); if (!l) continue; set.add(l); for (const d of this.descendants(l)) set.add(d); }
    if (!set.size) return false;
    const rest = this.layers.filter((l) => !set.has(l)); if (!rest.length) return false;
    const before = this.structSnap(false);
    const first = this.layers.findIndex((l) => set.has(l));
    this.layers = rest; this.picked.clear();
    const next = this.layers[Math.max(0, first - 1)] || this.layers[0]; this.activeId = next.id; this.maskEdit = false; this.viewMask = false;
    this.fixClips();
    this.pushStruct(set.size > 1 ? 'Delete layers' : 'Delete layer', before); this.changed(); return true;
  }
  removeLayer(id) { return this.removeLayers([id]); }

  /** One step up (dir 1) or down (-1): into an open folder next to it, or out of the folder it is in. */
  moveLayer(id, dir) {
    const l = this.layerById(id); if (!l) return false;
    const m = this.childMap(); const pid = l.parent || ''; const sib = m.get(pid); const i = sib.indexOf(l);
    const list = (g) => { if (!m.has(g.id)) m.set(g.id, []); return m.get(g.id); };
    const wasClipped = l.clip;
    if (dir > 0) {
      if (i < sib.length - 1) { const nx = sib[i + 1]; if (isGroup(nx) && !nx.collapsed) { sib.splice(i, 1); list(nx).unshift(l); } else { sib[i] = nx; sib[i + 1] = l; } }
      else if (pid) { const p = this.layerById(pid); const ps = m.get(p.parent || ''); sib.splice(i, 1); ps.splice(ps.indexOf(p) + 1, 0, l); }
      else return false;
    } else {
      if (i > 0) { const pv = sib[i - 1]; if (isGroup(pv) && !pv.collapsed) { sib.splice(i, 1); list(pv).push(l); } else { sib[i] = pv; sib[i - 1] = l; } }
      else if (pid) { const p = this.layerById(pid); const ps = m.get(p.parent || ''); sib.splice(i, 1); ps.splice(ps.indexOf(p), 0, l); }
      else return false;
    }
    const before = this.structSnap(false); before.layers.forEach((b) => { if (b.id === l.id) b.clip = wasClipped; });
    this.setTree(m); this.settleClip([l]);
    this.pushStruct('Reorder layers', before); this.changed(); return true;
  }
  /** Drag and drop: put layers above or below `refId`, or into the folder `refId` (at its top). */
  moveLayersTo(ids, refId, where = 'above') {
    const ref = this.layerById(refId); if (!ref) return false;
    let set = this.topmostOnly(ids.map((id) => this.layerById(id)).filter(Boolean));
    if (!set.length || set.includes(ref) || this.ancestors(ref).some((a) => set.includes(a))) return false;
    if (where === 'into' && !isGroup(ref)) where = 'above';
    const order = new Map(this.layers.map((l, i) => [l, i])); set = set.sort((a, b) => order.get(a) - order.get(b));
    const before = this.structSnap(false); const m = this.childMap();
    for (const l of set) { const s = m.get(l.parent || ''); s.splice(s.indexOf(l), 1); }
    if (where === 'into') { if (!m.has(ref.id)) m.set(ref.id, []); m.get(ref.id).push(...set); ref.collapsed = false; }
    else { const s = m.get(ref.parent || ''); s.splice(s.indexOf(ref) + (where === 'above' ? 1 : 0), 0, ...set); }
    this.setTree(m); this.settleClip(set);
    this.pushStruct(set.length > 1 ? 'Move layers' : 'Move layer', before); this.changed(); return true;
  }
  /** After a move: a layer dropped inside a clipping stack joins it (and leaves it again when it comes out the top). */
  settleClip(moved) {
    const m = this.childMap();
    for (const l of moved) {
      const s = m.get(l.parent || ''); const i = s.indexOf(l); const above = s[i + 1];
      if (!l.clip && above?.clip && !moved.includes(above)) { l.clip = true; l._autoClip = true; }
      else if (l.clip && l._autoClip && !above?.clip) { l.clip = false; delete l._autoClip; }
    }
    this.fixClips(m);
  }
  /** Put layers into a new folder where the top one of them was. */
  groupLayers(ids, name) {
    let set = this.topmostOnly((ids?.length ? ids : [this.activeId]).map((id) => this.layerById(id)).filter(Boolean)); if (!set.length) return null;
    const order = new Map(this.layers.map((l, i) => [l, i])); set = set.sort((a, b) => order.get(a) - order.get(b));
    const top = set[set.length - 1]; const before = this.structSnap(false); const m = this.childMap();
    const g = { id: uid('lyr'), name: name || this.nextName('Group'), canvas: makeCanvas(1, 1), opacity: 1, blend: 'pass-through', visible: true, locked: false, type: 'group', mask: null, maskOn: true, parent: top.parent || null, clip: false, fillOpacity: 1, collapsed: false };
    touch(g);
    const ts = m.get(top.parent || ''); ts.splice(ts.indexOf(top) + 1, 0, g);
    for (const l of set) { const s = m.get(l.parent || ''); s.splice(s.indexOf(l), 1); }
    m.set(g.id, set.slice());
    this.layers.push(g); this.setTree(m); this.fixClips();
    this.activeId = g.id; this.picked.clear(); this.maskEdit = false;
    this.pushStruct('Group layers', before); this.changed(); return g;
  }
  /** Take the layers out of a folder and remove the folder. */
  ungroup(id) {
    const g = this.layerById(id); if (!isGroup(g)) return false;
    const before = this.structSnap(false); const m = this.childMap();
    const kids = m.get(g.id) || []; const s = m.get(g.parent || ''); s.splice(s.indexOf(g), 1, ...kids); m.delete(g.id);
    this.layers = this.layers.filter((l) => l !== g); this.setTree(m); this.fixClips();
    this.activeId = (kids[kids.length - 1] || s[0] || this.layers[0]).id; this.picked = new Set(kids.map((k) => k.id));
    this.pushStruct('Ungroup layers', before); this.changed(); return true;
  }
  duplicateLayer(id) {
    const src = this.layerById(id); if (!src) return;
    const before = this.structSnap(false);
    const block = this.layers.filter((l) => l === src || this.ancestors(l).includes(src)); const ids = new Map(block.map((l) => [l.id, uid('lyr')]));
    const copies = block.map((l) => { const c = copyLayer(l, true); c.id = ids.get(l.id); c.parent = l === src ? l.parent : ids.get(l.parent) || l.parent; touch(c); return c; });
    const top = copies[copies.length - 1]; top.name = src.name + ' copy';
    this.layers.splice(this.layers.indexOf(src) + 1, 0, ...copies);
    const s = this.siblings(top); if (!top.clip && s[s.indexOf(top) + 1]?.clip) top.clip = true;
    this.activeId = top.id; this.picked.clear();
    this.pushStruct(isGroup(src) ? 'Duplicate group' : 'Duplicate layer', before); this.changed(); return top;
  }
  /** Clip a layer to the one below it (or release it). */
  setClip(l, on) {
    if (!l || !!l.clip === !!on) return false;
    const s = this.siblings(l); if (on && s.indexOf(l) <= 0) return false;
    const before = this.structSnap(false); l.clip = !!on; delete l._autoClip;
    this.pushStruct(on ? 'Create clipping mask' : 'Release clipping mask', before); this.changed(); return true;
  }

  /* ---------- Merging ---------- */
  /** Merge a layer into the one below it. Returns true, or why it could not: 'adjust', 'group', 'bottom'. */
  mergeDown(id) {
    const top = this.layerById(id); if (!top) return 'bottom';
    if (isGroup(top)) return this.mergeGroup(id) ? true : 'bottom';
    const sib = this.siblings(top); const i = sib.indexOf(top); if (i <= 0) return 'bottom';
    const below = sib[i - 1]; if (below.type === 'adjust') return 'adjust'; if (isGroup(below)) return 'group';
    const before = this.structSnap(true);
    const shape = top.clip ? this.contentCopy(below) : null;
    const base = this.renderAlone(below); const x = base.getContext('2d');
    if (top.type === 'adjust') {
      if (top.visible && !isIdentity(top.adj)) { const out = this.masked((top.adj.kind === 'filter' ? renderFilterAdj(base, top.adj, top.blend) : renderAdjustment(base, top.adj, top.blend)) || base, top, true); x.globalAlpha = top.opacity; x.globalCompositeOperation = 'source-atop'; x.drawImage(out, 0, 0); }
    } else if (top.visible) {
      const pic = this.renderAlone(top);
      if (shape) { const px = pic.getContext('2d'); px.globalCompositeOperation = 'destination-in'; px.drawImage(shape, 0, 0); px.globalCompositeOperation = 'source-over'; }
      blendDraw(x, pic, top.blend, top.opacity);
    }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    Object.assign(below, { canvas: base, mask: null, fx: undefined, fillOpacity: 1, type: 'raster', text: undefined, fill: undefined }); touch(below);
    this.layers.splice(this.layers.indexOf(top), 1); this.activeId = below.id; this.maskEdit = false; this.picked.clear();
    this.pushStruct('Merge down', before); this.changed(); return true;
  }
  /** Turn a folder into one picture layer (its opacity, blend mode and style stay). */
  mergeGroup(id) {
    const g = this.layerById(id); if (!isGroup(g)) return false;
    const before = this.structSnap(true); const kids = this.childMap();
    const pic = makeCanvas(this.w, this.h); this.drawStack(pic.getContext('2d'), kids.get(g.id) || [], kids);
    if (maskOn(g)) { const px = pic.getContext('2d'); px.globalCompositeOperation = 'destination-in'; px.drawImage(g.mask, 0, 0); px.globalCompositeOperation = 'source-over'; }
    const l = { id: uid('lyr'), name: g.name, canvas: pic, opacity: g.opacity, blend: g.blend === 'pass-through' ? 'source-over' : g.blend, visible: g.visible, locked: false, type: 'raster', mask: null, maskOn: true, parent: g.parent || null, clip: !!g.clip, fillOpacity: g.fillOpacity ?? 1, fx: cloneJSON(g.fx) };
    touch(l);
    const drop = new Set(this.descendants(g)); this.layers = this.layers.filter((x) => !drop.has(x)); this.layers[this.layers.indexOf(g)] = l;
    this.activeId = l.id; this.picked.clear(); this.maskEdit = false;
    this.pushStruct('Merge group', before); this.changed(); return true;
  }
  /** Merge several layers into one picture layer where the top one was. */
  mergeLayers(ids) {
    let set = this.topmostOnly(ids.map((id) => this.layerById(id)).filter(Boolean));
    if (set.length < 2) return set.length === 1 ? (isGroup(set[0]) ? this.mergeGroup(set[0].id) : false) : false;
    const before = this.structSnap(true);
    const keep = new Set(set.flatMap((l) => [l, ...this.descendants(l)]));
    const pic = makeCanvas(this.w, this.h); const kids = this.childMap();
    this._subset = true; try { this.drawStack(pic.getContext('2d'), kids.get('') || [], kids, { only: keep }); } finally { this._subset = false; }
    const order = new Map(this.layers.map((l, i) => [l, i])); set = set.sort((a, b) => order.get(a) - order.get(b)); const top = set[set.length - 1];
    const l = { id: uid('lyr'), name: top.name, canvas: pic, opacity: 1, blend: 'source-over', visible: true, locked: false, type: 'raster', mask: null, maskOn: true, parent: top.parent || null, clip: false, fillOpacity: 1 };
    touch(l);
    this.layers[this.layers.indexOf(top)] = l; this.layers = this.layers.filter((x) => x === l || !keep.has(x));
    this.fixTree(); this.activeId = l.id; this.picked.clear(); this.maskEdit = false;
    this.pushStruct('Merge layers', before); this.changed(); return true;
  }
  /** A new layer with everything you see, above the active layer (the others stay as they are). */
  stampVisible() {
    const c = this.flatten(); return this.addLayer({ name: 'Stamp', canvas: c, clip: false });
  }
  /** Merge every visible layer into one; hidden layers stay. */
  mergeVisible() {
    const before = this.structSnap(true); const c = this.flatten();
    const gone = new Set(this.layers.filter((l) => !isGroup(l) && this.shownDeep(l)));
    let rest = this.layers.filter((l) => !gone.has(l));
    for (let k = 0; k < 8; k++) { const used = new Set(rest.map((l) => l.parent)); const n = rest.filter((l) => !(isGroup(l) && l.visible && !used.has(l.id))); if (n.length === rest.length) break; rest = n; }
    const l = { id: uid('lyr'), name: 'Merged', canvas: c, opacity: 1, blend: 'source-over', visible: true, locked: false, type: 'raster', mask: null, maskOn: true, parent: null, clip: false, fillOpacity: 1 };
    touch(l); this.layers = [...rest, l]; this.fixTree();
    this.activeId = l.id; this.picked.clear(); this.maskEdit = false; this.viewMask = false;
    this.pushStruct('Merge visible', before); this.changed(); return l;
  }
  flattenAll() {
    const before = this.structSnap(true);
    const c = this.flatten(); this.layers = [{ id: uid('lyr'), name: 'Background', canvas: c, opacity: 1, blend: 'source-over', visible: true, locked: false, type: 'raster', mask: null, maskOn: true, parent: null, clip: false, fillOpacity: 1 }]; this.activeId = this.layers[0].id; this.maskEdit = false; this.viewMask = false; this.picked.clear();
    this.pushStruct('Flatten image', before); this.changed();
  }
  /** Turn a text or fill layer into plain pixels. */
  rasterize(l) {
    if (!l || (l.type !== 'text' && l.type !== 'fill')) return false;
    const before = this.structSnap(false); l.canvas = cloneCanvas(l.canvas); l.type = 'raster'; delete l.text; delete l.fill; touch(l);
    this.pushStruct('Rasterize layer', before); this.changed(); return true;
  }

  /* ---------- Undo ---------- */
  /** Snapshot of document structure. withPixels copies every layer bitmap (for crop/resize/merge). */
  structSnap(withPixels) {
    return { w: this.w, h: this.h, activeId: this.activeId, guides: this.guides.map((g) => ({ ...g })), paths: JSON.parse(JSON.stringify(this.paths || [])), activePathId: this.activePathId, layers: this.layers.map((l) => copyLayer(l, withPixels)), channels: this.channels.map((c) => ({ ...c })) };
  }
  restoreStruct(s) {
    this.w = s.w; this.h = s.h; this.activeId = s.activeId; if (s.guides) this.guides = s.guides.map((g) => ({ ...g }));
    if (s.paths) { this.paths = JSON.parse(JSON.stringify(s.paths)); this.activePathId = s.activePathId ?? null; }
    if (s.channels) this.channels = s.channels.map((c) => ({ ...c }));
    this.layers = s.layers.map((l) => copyLayer(l, false));
    for (const l of this.layers) { touch(l); if (l.type === 'fill') renderFill(l.canvas, l.fill, this.w, this.h); }
    this.picked = new Set([...this.picked].filter((id) => this.layerById(id)));
    if (this.maskEdit && !this.active?.mask) this.maskEdit = false; if (this.viewMask && !this.active?.mask) this.viewMask = false;
    if (this.composite.width !== this.w || this.composite.height !== this.h) { this.composite.width = this.w; this.composite.height = this.h; this.selection = null; }
    this.changed();
  }
  pushStruct(label, before, withPixels = false) {
    const after = this.structSnap(withPixels);
    this.history.push({ label, undo: () => this.restoreStruct(before), redo: () => this.restoreStruct(after) });
  }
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
        if (!mask) { L.text = t ? { ...t } : undefined; L.type = ty; } touch(L); this.changed();
      };
      touch(layer); delete layer._shift;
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
  /** Record a change of settings kept as JSON on the layer (adj, fx, fill), changed live already; `before` is the copy from the start. */
  commitJSON(layer, prop, before, label) {
    const after = cloneJSON(layer[prop]); if (JSON.stringify(after) === JSON.stringify(before)) return;
    const L = () => this.layerById(layer.id) || layer;
    const set = (v) => { const l = L(); l[prop] = cloneJSON(v); if (prop === 'fill' && l.type === 'fill') renderFill(l.canvas, l.fill, this.w, this.h); touch(l); this.changed(); };
    this.history.push({ label, undo: () => set(before), redo: () => set(after) });
    this.changed();
  }
  /** Record a change of an adjustment layer's settings (params were already changed live; `before` is the copy from the start). */
  commitAdj(layer, before, label = 'Edit ' + adjName(layer.adj)) { this.commitJSON(layer, 'adj', before, label); }
  commitFx(layer, before, label = 'Layer style') { this.commitJSON(layer, 'fx', before, label); }
  /** Record a layer style change made live (the Layer style dialog): its effects and its fill opacity, as one step. */
  commitStyle(layer, before, label = 'Layer style') {
    const after = { fx: cloneJSON(layer.fx), fillOpacity: layer.fillOpacity ?? 1 };
    if (JSON.stringify(after) === JSON.stringify({ fx: cloneJSON(before.fx), fillOpacity: before.fillOpacity ?? 1 })) return false;
    const L = () => this.layerById(layer.id) || layer;
    const set = (v) => { const l = L(); l.fx = cloneJSON(v.fx); l.fillOpacity = v.fillOpacity ?? 1; touch(l); this.changed(); };
    this.history.push({ label, undo: () => set(before), redo: () => set(after) });
    this.changed(); return true;
  }
  /** Copy, paste and clear a layer style (on several layers at once). */
  setStyles(layers, fx, label) {
    const list = layers.filter((l) => l && l.type !== 'adjust'); if (!list.length) return false;
    const before = list.map((l) => cloneJSON(l.fx)); const after = list.map(() => cloneJSON(fx));
    const apply = (vals) => { list.forEach((l, i) => { const L = this.layerById(l.id) || l; L.fx = cloneJSON(vals[i]); touch(L); }); this.changed(); };
    apply(after); this.history.push({ label, undo: () => apply(before), redo: () => apply(after) }); return true;
  }
  commitFill(layer, before, label = 'Edit fill layer') { this.commitJSON(layer, 'fill', before, label); }
  /** Draw a fill layer again from its settings (call while its settings change live). */
  refreshFill(l) { if (l?.type === 'fill') { renderFill(l.canvas, l.fill, this.w, this.h); touch(l); } }
  refreshFills() { for (const l of this.layers) this.refreshFill(l); }

  /* ---------- Layer masks ---------- */
  /** mode: 'reveal' (show all), 'hide' (hide all) or 'selection' (show the selection). */
  addMask(layer, mode = 'reveal') {
    const before = this.structSnap(false);
    const m = mode === 'selection' && this.selection ? this.selectionMask() : makeMask(this.w, this.h, mode !== 'hide');
    layer.mask = m; layer.maskOn = true; this.activeId = layer.id; this.maskEdit = !isGroup(layer); touch(layer);
    this.pushStruct(mode === 'selection' ? 'Add mask from selection' : 'Add layer mask', before); this.changed();
  }
  /** A mask canvas that shows the selection (white, with the selection's softness as alpha). */
  selectionMask() {
    const m = makeMask(this.w, this.h, false); if (!this.selection) return m;
    const x = m.getContext('2d'); const d = x.createImageData(this.w, this.h);
    for (let i = 0; i < this.selection.length; i++) { const j = i * 4; d.data[j] = d.data[j + 1] = d.data[j + 2] = 255; d.data[j + 3] = this.selection[i] * 255; }
    x.putImageData(d, 0, 0); return m;
  }
  setMask(layer, canvas, label) { const before = this.structSnap(false); layer.mask = canvas; if (!canvas) { this.maskEdit = false; this.viewMask = false; } touch(layer); this.pushStruct(label, before); this.changed(); }
  invertMask(layer) { if (!layer.mask) return; const c = makeMask(this.w, this.h, true); const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-out'; x.drawImage(layer.mask, 0, 0); this.setMask(layer, c, 'Invert mask'); }
  deleteMask(layer) { if (layer.mask) this.setMask(layer, null, 'Delete layer mask'); }
  /** Make the mask part of the pixels (hidden parts become transparent) and remove it. */
  applyMask(layer) {
    if (!layer.mask || !hasPixels(layer)) return; const before = this.structSnap(false);
    layer.canvas = this.masked(layer.canvas, layer, true); layer.mask = null; this.maskEdit = false; this.viewMask = false; if (layer.type !== 'raster') { layer.type = 'raster'; delete layer.text; delete layer.fill; }
    touch(layer); this.pushStruct('Apply layer mask', before); this.changed();
  }
  bakeMask(layer) { if (layer.mask && hasPixels(layer)) { if (layer.maskOn !== false) layer.canvas = this.masked(layer.canvas, layer, true); layer.mask = null; touch(layer); } }
  /** Selection (Float32Array) from a layer's mask. */
  maskToSelection(layer) { if (!layer.mask) return null; const d = layer.mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, this.w, this.h).data; const m = new Float32Array(this.w * this.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; }
  /** Selection from a layer's opaque pixels (Ctrl+click on a layer). */
  layerToSelection(l) {
    const c = isGroup(l) ? this.renderAlone(l, { fx: false }) : this.contentCopy(l); const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, this.w, this.h).data;
    const m = new Float32Array(this.w * this.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m;
  }
  /** `src` with the layer's mask applied (a scratch canvas unless `fresh`), or `src` itself when the layer has no active mask. */
  masked(src, layer, fresh = false) {
    if (!maskOn(layer)) return src;
    const t = fresh ? makeCanvas(this.w, this.h) : this.scratch(); const x = t.getContext('2d');
    x.globalCompositeOperation = 'copy'; x.globalAlpha = 1; x.drawImage(src, 0, 0, this.w, this.h); x.globalCompositeOperation = 'destination-in'; x.drawImage(this.maskOf(layer), 0, 0); x.globalCompositeOperation = 'source-over';
    return t;
  }
  /** The mask to draw for a layer: a live filter preview on it, else its own mask. */
  maskOf(l) { const p = this.previewMask; return p && p.layerId === l.id ? p.canvas : l.mask; }
  scratch() { if (!this._scratch || this._scratch.width !== this.w || this._scratch.height !== this.h) this._scratch = makeCanvas(this.w, this.h); return this._scratch; }

  setSelection(mask, label = 'Selection') {
    const old = this.selection; this.selection = mask; if (old && !mask) this.lastSelection = old;
    this.history.push({ label, undo: () => { this.selection = old; this.changed(true); }, redo: () => { this.selection = mask; this.changed(true); } });
    this.changed(true);
  }

  changed(selectionOnly = false) {
    this.version++;
    // quiet: steps are being undone and redone to look at an earlier state (the History brush); no drawing meanwhile.
    if (this.quiet) { if (!selectionOnly) { this.pixelVersion++; this.preview = null; this.previewMask = null; } return; }
    if (!selectionOnly) { this.pixelVersion++; this.preview = null; this.previewMask = null; touch(this.active); this.render(); }
    this.onChange?.(selectionOnly);
  }

  /* ---------- Drawing the picture ---------- */
  // Canvases the size of the picture, reused while drawing (folders and clipping stacks need a few at once).
  take() {
    let c = this._pool.pop();
    if (!c || c.width !== this.w || c.height !== this.h) c = makeCanvas(this.w, this.h);
    else { const x = c.getContext('2d'); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, c.width, c.height); }
    return c;
  }
  give(...cs) { const max = Math.max(2, Math.floor(48e6 / Math.max(1, this.w * this.h))); for (const c of cs) if (c && this._pool.length < max && c.width === this.w && c.height === this.h && !this._pool.includes(c)) this._pool.push(c); }
  /** Each base layer with the layers clipped to it. */
  unitsOf(items) {
    const units = [];
    for (const l of items) {
      const u = units[units.length - 1];
      if (l.clip && u && u.base.type !== 'adjust' && !u.orphan) u.clipped.push(l);
      else units.push({ base: l, clipped: [], orphan: !!l.clip });
    }
    return units;
  }

  /** Composite all visible layers into this.composite. */
  render() {
    this.renders = (this.renders || 0) + 1; // lets views know the picture changed
    const c = this.composite; if (c.width !== this.w || c.height !== this.h) { c.width = this.w; c.height = this.h; this._below = null; }
    const x = c.getContext('2d'); this._proxyUsed = false;
    const kids = this.childMap(); const top = kids.get('') || []; const units = this.unitsOf(top);
    // While you paint or drag a slider, only the active layer changes: reuse the picture of everything below the
    // part of the list it belongs to (worth it with adjustment layers, folders, styles or several layers below).
    let a = this.active; while (a?.parent && this.layerById(a.parent)) a = this.layerById(a.parent);
    const ui = units.findIndex((u) => u.base === a || u.clipped.includes(a));
    const key = this.pixelVersion + '|' + this.activeId + '|' + this.layers.length;
    const heavy = (u) => u.base.visible && (u.base.type === 'adjust' || isGroup(u.base) || u.clipped.length || hasFx(u.base.fx) || maskOn(u.base));
    const cacheable = !this._moving && ui > 0 && (ui >= 3 || units.slice(0, ui).some(heavy));
    let start = 0;
    x.globalAlpha = 1;
    if (cacheable && this._below?.key === key && this._below.canvas.width === this.w && this._below.canvas.height === this.h && (this.interactive || !this._below.proxy)) { x.globalCompositeOperation = 'copy'; x.drawImage(this._below.canvas, 0, 0); start = ui; if (this._below.proxy) this._proxyUsed = true; }
    else { x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, this.w, this.h); }
    this.drawUnits(x, units, kids, { start, cacheAt: cacheable && start === 0 ? ui : -1, key });
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (this.viewMask && this.active?.mask) { x.fillStyle = '#000'; x.fillRect(0, 0, this.w, this.h); x.drawImage(this.maskOf(this.active), 0, 0); }
  }
  drawStack(x, items, kids, opt = {}) { return this.drawUnits(x, this.unitsOf(items), kids, opt); }
  /** Draw units onto x. Returns 'stop' once the layer in this._stop is reached (see compositeUnder). */
  drawUnits(x, units, kids, { start = 0, cacheAt = -1, key, only } = {}) {
    for (let i = start; i < units.length; i++) {
      if (i === cacheAt) {
        const b = this._below?.canvas && this._below.canvas.width === this.w && this._below.canvas.height === this.h ? this._below.canvas : makeCanvas(this.w, this.h);
        const bx = b.getContext('2d'); bx.globalAlpha = 1; bx.globalCompositeOperation = 'copy'; bx.drawImage(x.canvas, 0, 0); bx.globalCompositeOperation = 'source-over'; this._below = { key, canvas: b, proxy: this._proxyUsed };
      }
      const u = units[i];
      if (only && !only.has(u.base)) { // merging some layers: walk into folders that hold some of them
        if (isGroup(u.base) && u.base.visible && this.descendants(u.base).some((d) => only.has(d))) { if (this.drawStack(x, kids.get(u.base.id) || [], kids, { only }) === 'stop') return 'stop'; }
        for (const c of u.clipped) if (only.has(c)) this.drawUnit(x, c, [], kids, only);
        continue;
      }
      if (this.drawUnit(x, u.base, only ? u.clipped.filter((c) => only.has(c)) : u.clipped, kids, only) === 'stop') return 'stop';
    }
  }
  /** The layer's pixels with its mask applied, in a pool canvas (or a group's layers drawn on their own). */
  contentOf(l, kids) {
    const t = this.take(); const x = t.getContext('2d');
    if (isGroup(l)) { if (this.drawStack(x, kids.get(l.id) || [], kids) === 'stop') return { canvas: t, stop: true }; }
    else { const src = this.preview && this.preview.layerId === l.id ? this.preview.canvas : l.canvas; const o = l.type === 'fill' ? null : l._shift; x.drawImage(src, o?.x || 0, o?.y || 0, this.w, this.h); }
    if (maskOn(l)) { x.globalCompositeOperation = 'destination-in'; x.drawImage(this.maskOf(l), l._shift?.x || 0, l._shift?.y || 0); x.globalCompositeOperation = 'source-over'; }
    return { canvas: t };
  }
  /** A fresh canvas with the layer's pixels and mask applied (no style). */
  contentCopy(l) { const r = this.contentOf(l, this.childMap()); const c = cloneCanvas(r.canvas); this.give(r.canvas); return c; }
  /** Layer style pieces for a layer, kept until its pixels, mask or style change. */
  effectsFor(l, content) {
    const json = JSON.stringify(l.fx);
    const rev = isGroup(l) ? 'g' + this.pixelVersion : l._rev + (l.type === 'text' ? JSON.stringify(l.text) : '');
    const key = rev + '|' + json + '|' + this.w + 'x' + this.h + '|' + maskOn(l);
    const c = l._fx;
    if (c && c.key === key && c.canvas === l.canvas && c.mask === this.maskOf(l)) return c.res;
    let hint = null;
    if (l.type === 'text' && l.text && !maskOn(l)) { const b = textBounds(l); const pad = l.text.size * 0.5 + 4; hint = { x: b.x - pad + (l._shift?.x || 0), y: b.y - pad + (l._shift?.y || 0), w: b.w + pad * 2, h: b.h + pad * 2 }; }
    const res = computeEffects(content, l.fx, this.w, this.h, hint);
    // Worked out while the layer is being dragged (content already moved): keep the pieces where they belong without the drag.
    const o = l._shift; if (o) for (const e of [...res.under, ...res.inner, ...res.over]) { e.x -= o.x; e.y -= o.y; }
    l._fx = { key, canvas: l.canvas, mask: this.maskOf(l), res };
    return res;
  }
  drawFx(x, list, alpha, shift) {
    for (const e of list) { x.globalAlpha = Math.max(0, Math.min(1, e.opacity * alpha)); x.globalCompositeOperation = e.blend; x.drawImage(e.canvas, e.x + (shift?.x || 0), e.y + (shift?.y || 0)); }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  }
  /** Draw one layer and the layers clipped to it. */
  drawUnit(x, l, clipped, kids, only) {
    if (this._stop && l.id === this._stop.id) { this._stop.result = cloneCanvas(x.canvas); return 'stop'; }
    if (!l.visible) return;
    if (l.type === 'adjust') { this.drawAdjust(x, l); return; }
    const fx = hasFx(l.fx); const fill = l.fillOpacity ?? 1;
    if (isGroup(l) && l.blend === 'pass-through' && !fx && !clipped.length) return this.drawPassThrough(x, l, kids, only);
    if (!isGroup(l) && !fx && !clipped.length && fill >= 1 && !l._shift) { // the common case: just the pixels
      const src = this.preview && this.preview.layerId === l.id ? this.preview.canvas : l.canvas;
      if (!maskOn(l) && src.width === this.w && src.height === this.h) { blendDraw(x, src, l.blend, l.opacity); return; }
      const r = this.contentOf(l, kids); blendDraw(x, r.canvas, l.blend, l.opacity); this.give(r.canvas); return;
    }
    const r = this.contentOf(l, kids); if (r.stop) { this.give(r.canvas); return 'stop'; }
    const content = r.canvas; const eff = fx ? this.effectsFor(l, content) : null; const shift = l._shift;
    if (eff) this.drawFx(x, eff.under, l.opacity, shift);
    const body = this.take(); const bx = body.getContext('2d');
    bx.globalAlpha = Math.max(0, Math.min(1, fill)); bx.drawImage(content, 0, 0); bx.globalAlpha = 1;
    if (eff) this.drawFx(bx, eff.inner, 1, shift);
    for (const c of clipped) {
      if (this._stop && c.id === this._stop.id) { this._stop.result = cloneCanvas(body); this.give(content, body); return 'stop'; }
      if (!c.visible) continue;
      if (c.type === 'adjust') { this.drawAdjust(bx, c, true); continue; }
      const cr = c.fx || isGroup(c) || (c.fillOpacity ?? 1) < 1 ? this.renderAlone(c, { kids }) : null;
      const t = this.take(); const tx = t.getContext('2d');
      if (cr) tx.drawImage(cr, 0, 0); else { const cc = this.contentOf(c, kids); tx.drawImage(cc.canvas, 0, 0); this.give(cc.canvas); }
      tx.globalCompositeOperation = 'destination-in'; tx.drawImage(content, 0, 0); tx.globalCompositeOperation = 'source-over';
      blendDraw(bx, t, c.blend === 'pass-through' ? 'source-over' : c.blend, c.opacity); this.give(t);
    }
    if (eff) this.drawFx(bx, eff.over, 1, shift);
    blendDraw(x, body, l.blend === 'pass-through' ? 'source-over' : l.blend, l.opacity);
    this.give(content, body);
  }
  /** A pass-through folder: its layers mix straight into the picture below; opacity and mask fade the change. */
  drawPassThrough(x, g, kids, only) {
    const items = kids.get(g.id) || [];
    if (g.opacity >= 1 && !maskOn(g)) return this.drawStack(x, items, kids, { only });
    const before = this.take(); const bx = before.getContext('2d'); bx.drawImage(x.canvas, 0, 0);
    if (this.drawStack(x, items, kids, { only }) === 'stop') { this.give(before); return 'stop'; }
    const after = this.take(); const ax = after.getContext('2d'); ax.drawImage(x.canvas, 0, 0);
    if (maskOn(g)) { ax.globalCompositeOperation = 'destination-in'; ax.drawImage(this.maskOf(g), g._shift?.x || 0, g._shift?.y || 0); ax.globalCompositeOperation = 'source-over'; }
    x.globalAlpha = 1; x.globalCompositeOperation = 'copy'; x.drawImage(before, 0, 0);
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = g.opacity; x.drawImage(after, 0, 0); x.globalAlpha = 1;
    this.give(before, after);
  }
  /** The whole look of one layer on its own (style included, at full opacity and normal blending), as a fresh canvas. */
  renderAlone(l, { fx = true, kids = this.childMap() } = {}) {
    const out = makeCanvas(this.w, this.h); const x = out.getContext('2d');
    if (l.type === 'adjust') return out;
    const r = this.contentOf(l, kids); const content = r.canvas;
    const eff = fx && hasFx(l.fx) ? this.effectsFor(l, content) : null;
    if (eff) this.drawFx(x, eff.under, 1, l._shift);
    const body = this.take(); const bx = body.getContext('2d');
    bx.globalAlpha = Math.max(0, Math.min(1, l.fillOpacity ?? 1)); bx.drawImage(content, 0, 0); bx.globalAlpha = 1;
    if (eff) { this.drawFx(bx, eff.inner, 1, l._shift); this.drawFx(bx, eff.over, 1, l._shift); }
    x.drawImage(body, 0, 0); this.give(content, body);
    return out;
  }
  drawAdjust(x, l, clipped = false) {
    if (!l.adj) return;
    if (l.adj.kind === 'filter') return this.drawFilterLayer(x, l, clipped);
    if (isIdentity(l.adj)) return;
    const px = this.w * this.h; let out; let pooled = null;
    if (this.interactive && px > 4e6 && x.canvas.width === this.w) {
      const k = Math.sqrt(4e6 / px); const pw = Math.max(1, Math.round(this.w * k)), ph = Math.max(1, Math.round(this.h * k));
      if (!this._proxy) this._proxy = makeCanvas(pw, ph); if (this._proxy.width !== pw || this._proxy.height !== ph) { this._proxy.width = pw; this._proxy.height = ph; }
      const pc = this._proxy.getContext('2d'); pc.globalCompositeOperation = 'copy'; pc.drawImage(x.canvas, 0, 0, pw, ph);
      const t = pooled = this.take(); const tx = t.getContext('2d'); tx.globalCompositeOperation = 'copy'; tx.drawImage(renderAdjustment(this._proxy, l.adj, l.blend), 0, 0, this.w, this.h);
      if (maskOn(l)) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(this.maskOf(l), l._shift?.x || 0, l._shift?.y || 0); }
      tx.globalCompositeOperation = 'source-over'; out = t; this._proxyUsed = true;
    } else {
      const adj = renderAdjustment(x.canvas, l.adj, l.blend);
      if (maskOn(l)) { const t = pooled = this.take(); const tx = t.getContext('2d'); tx.drawImage(adj, 0, 0, this.w, this.h); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(this.maskOf(l), l._shift?.x || 0, l._shift?.y || 0); tx.globalCompositeOperation = 'source-over'; out = t; }
      else out = adj;
    }
    x.globalAlpha = l.opacity; x.globalCompositeOperation = 'source-atop'; x.drawImage(out, 0, 0, this.w, this.h); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (pooled) this.give(pooled);
  }
  /** A key for everything drawn before layer `l` (what a filter layer works on), or null while one of those
   *  layers is being changed live (painting, dragging), when pixels change before they are recorded. */
  belowSig(l) {
    const kids = this.childMap(); const parts = []; let found = false, live = false;
    const pv = this.preview, pm = this.previewMask, act = this.interactive ? this.activeId : null;
    const sig = (L) => [L.id, L._rev, L.visible ? 1 : 0, L.opacity, L.blend, maskOn(L) ? 1 : 0, L.clip ? 1 : 0, L.fillOpacity ?? 1, L.lockAlpha ? 1 : 0,
      L._shift ? L._shift.x + ',' + L._shift.y : '', L.adj ? JSON.stringify(L.adj) : '', L.fx ? JSON.stringify(L.fx) : '', L.type === 'text' ? JSON.stringify(L.text) : '',
      L.fill ? JSON.stringify(L.fill) : '', pv && pv.layerId === L.id ? 'p' + objId(pv.canvas) : '', pm && pm.layerId === L.id ? 'm' + objId(pm.canvas) : ''].join(':');
    const walk = (pid) => {
      for (const L of kids.get(pid) || []) {
        if (L === l) { found = true; return; }
        if (isGroup(L)) { walk(L.id); if (found) return; }
        if (L.id === act) live = true;
        parts.push(sig(L));
      }
    };
    walk('');
    // The folders the layer is in decide how the layers below reach it (pass-through or on their own).
    for (let p = l.parent && this.layerById(l.parent); p; p = p.parent && this.layerById(p.parent)) parts.push('^' + sig(p));
    return live ? null : parts.join('|');
  }
  /** A filter layer: the picture below it, filtered (kept until what is below or the filter changes), mixed back
   *  in through its mask and opacity. Clipped, it stays inside the layer it is clipped to. */
  drawFilterLayer(x, l, clipped) {
    const W = this.w, H = this.h, px = W * H; const fl = l.adj.params || {};
    const sig = this._subset ? null : this.belowSig(l);
    const key = sig === null ? null : JSON.stringify(fl) + '|' + l.blend + '|' + W + 'x' + H + '|' + (clipped ? 'c' : '') + sig;
    let res = l._filt;
    if (!res || !key || res.key !== key) {
      const budget = this.interactive ? liveBudget(fl.id) : Infinity;
      let src = x.canvas, s = 1;
      if (px > budget) {
        s = Math.sqrt(budget / px); const pw = Math.max(1, Math.round(W * s)), ph = Math.max(1, Math.round(H * s)); s = pw / W;
        src = makeCanvas(pw, ph); const sx = src.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(x.canvas, 0, 0, pw, ph);
        this._proxyUsed = true;
      }
      let out = null; try { out = renderFilterAdj(src, l.adj, l.blend, s); } catch (e) { console.warn('Filter layer failed:', e); }
      if (!out) return;
      res = { key: s === 1 ? key : null, canvas: out };
      if (s === 1 && key) l._filt = res;
    }
    // Mixed in by opacity × mask over what is there (keeping its transparency exactly); where the picture below is
    // see-through, what the filter spreads there (a blur's soft edge) is added behind, unless the layer is clipped.
    const t = this.take(); const tx = t.getContext('2d'); const sh = l._shift;
    tx.globalCompositeOperation = 'copy'; tx.drawImage(res.canvas, 0, 0, W, H);
    if (maskOn(l)) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(this.maskOf(l), sh?.x || 0, sh?.y || 0); }
    tx.globalCompositeOperation = 'source-over';
    x.globalAlpha = Math.max(0, Math.min(1, l.opacity));
    x.globalCompositeOperation = 'source-atop'; x.drawImage(t, 0, 0);
    if (!clipped) { x.globalCompositeOperation = 'destination-over'; x.drawImage(t, 0, 0); }
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    this.give(t);
  }
  /** Kept for older callers: draw one layer as the compositor would (no clipping). */
  drawLayer(x, l) { this.drawUnit(x, l, [], this.childMap()); }
  flatten() { this.render(); return cloneCanvas(this.composite); }
  /** The picture made by the visible layers below `layer` (what an adjustment layer works on), at most `max` pixels across. */
  compositeUnder(layer, max = Infinity) {
    let c;
    if (!layer) c = this.flatten();
    else {
      const t = makeCanvas(this.w, this.h); const kids = this.childMap(); this._stop = { id: layer.id, result: null };
      try { this.drawStack(t.getContext('2d'), kids.get('') || [], kids); } finally { c = this._stop.result || t; this._stop = null; }
    }
    const s = Math.min(1, max / Math.max(this.w, this.h)); if (s >= 1) return c;
    const d = makeCanvas(Math.max(1, Math.round(this.w * s)), Math.max(1, Math.round(this.h * s))); const dx = d.getContext('2d'); dx.imageSmoothingQuality = 'high'; dx.drawImage(c, 0, 0, d.width, d.height); return d;
  }

  /* ---------- Position and size of layers ---------- */
  /** The box around a layer's visible pixels ({x, y, w, h}), or null when it is empty. */
  layerBounds(l) {
    if (isGroup(l)) { let b = null; for (const d of this.descendants(l)) if (hasPixels(d)) b = unionBox(b, this.layerBounds(d)); return b; }
    if (!hasPixels(l)) return null;
    if (l.type === 'fill' && !maskOn(l)) return { x: 0, y: 0, w: this.w, h: this.h };
    const c = maskOn(l) ? this.contentCopy(l) : l.canvas; return alphaBox(c);
  }
  /** Move a layer's pixels (and its mask, or every layer in a folder) by whole pixels. */
  offsetLayer(l, dx, dy) {
    dx = Math.round(dx); dy = Math.round(dy); if (!dx && !dy) return;
    const shift = (c) => { const s = cloneCanvas(c); const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(s, dx, dy); };
    const one = (L) => {
      if (L.type === 'text' && L.text) { L.text.x += dx; L.text.y += dy; renderTextLayer(L, this.w, this.h); }
      else if (L.type === 'raster') shift(L.canvas);
      if (L.mask) shift(L.mask); touch(L);
    };
    one(l); for (const d of this.descendants(l)) one(d);
  }
  /** The layers that change when `list` moves (folders bring what is in them; folders, adjustment and fill layers move only their masks). */
  movingSet(list) {
    const all = new Set(); for (const l of this.topmostOnly(list)) { all.add(l); for (const d of this.descendants(l)) all.add(d); }
    return [...all].filter((l) => l.type === 'raster' || l.type === 'text' || !!l.mask);
  }
  /** Move layers by whole pixels as one undo step (the Move tool, nudging with the arrow keys). */
  moveBy(list, dx, dy, label = 'Move') {
    dx = Math.round(dx); dy = Math.round(dy); if (!dx && !dy) return false;
    const items = this.movingSet(list).map((l) => { const parts = []; if (l.type === 'raster' || l.type === 'text') parts.push('canvas'); if (l.mask) parts.push('mask'); return { l, parts, before: parts.map((p) => cloneCanvas(l[p])), text: l.text ? { ...l.text } : undefined }; });
    if (!items.length) return false;
    const shift = (c) => { const s = cloneCanvas(c); const x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.drawImage(s, dx, dy); };
    for (const it of items) {
      const l = it.l;
      if (l.type === 'text' && l.text) { l.text.x += dx; l.text.y += dy; renderTextLayer(l, this.w, this.h); } else if (l.type === 'raster') shift(l.canvas);
      if (l.mask) shift(l.mask); touch(l); delete l._shift;
      it.after = it.parts.map((p) => cloneCanvas(l[p])); it.textAfter = l.text ? { ...l.text } : undefined;
    }
    const put = (cs, ts) => {
      for (const it of items) {
        const L = this.layerById(it.l.id) || it.l;
        it.parts.forEach((p, i) => { const t = L[p]; if (!t) return; const x = t.getContext('2d'); x.clearRect(0, 0, t.width, t.height); x.drawImage(it[cs][i], 0, 0); });
        if (it.text) L.text = { ...it[ts] }; touch(L);
      }
      this.changed();
    };
    this.history.push({ label, undo: () => put('before', 'text'), redo: () => put('after', 'textAfter') });
    this.changed(); return true;
  }
  /** Line layers up: how = left | hcenter | right | top | vcenter | bottom; to = 'layers' (their shared box), 'canvas' or a box. */
  alignLayers(ids, how, to = 'layers') {
    const list = this.topmostOnly(ids.map((id) => this.layerById(id)).filter((l) => l && !l.locked)); const boxes = list.map((l) => [l, this.layerBounds(l)]).filter(([, b]) => b);
    if (!boxes.length) return false;
    const T = to === 'canvas' ? { x: 0, y: 0, w: this.w, h: this.h } : typeof to === 'object' ? to : boxes.reduce((a, [, b]) => unionBox(a, b), null);
    const before = this.structSnap(true);
    for (const [l, b] of boxes) {
      const dx = how === 'left' ? T.x - b.x : how === 'right' ? T.x + T.w - (b.x + b.w) : how === 'hcenter' ? T.x + T.w / 2 - (b.x + b.w / 2) : 0;
      const dy = how === 'top' ? T.y - b.y : how === 'bottom' ? T.y + T.h - (b.y + b.h) : how === 'vcenter' ? T.y + T.h / 2 - (b.y + b.h / 2) : 0;
      this.offsetLayer(l, dx, dy);
    }
    this.pushStruct('Align layers', before, true); this.changed(); return true;
  }
  /** Spread three or more layers evenly: how = left | hcenter | right | top | vcenter | bottom | hspace | vspace. */
  distributeLayers(ids, how) {
    const list = this.topmostOnly(ids.map((id) => this.layerById(id)).filter((l) => l && !l.locked)); const boxes = list.map((l) => ({ l, b: this.layerBounds(l) })).filter((o) => o.b);
    if (boxes.length < 3) return false;
    const horiz = ['left', 'hcenter', 'right', 'hspace'].includes(how);
    const at = (b) => (how === 'left' ? b.x : how === 'right' ? b.x + b.w : how === 'hcenter' ? b.x + b.w / 2 : how === 'top' ? b.y : how === 'bottom' ? b.y + b.h : how === 'vcenter' ? b.y + b.h / 2 : horiz ? b.x : b.y);
    boxes.sort((a, b) => at(a.b) - at(b.b));
    const before = this.structSnap(true); const n = boxes.length;
    if (how === 'hspace' || how === 'vspace') {
      const size = (b) => (horiz ? b.w : b.h); const lo = at(boxes[0].b), hi = at(boxes[n - 1].b) + size(boxes[n - 1].b);
      const gap = (hi - lo - boxes.reduce((s, o) => s + size(o.b), 0)) / (n - 1); let pos = lo;
      for (const o of boxes) { const d = pos - at(o.b); this.offsetLayer(o.l, horiz ? d : 0, horiz ? 0 : d); pos += size(o.b) + gap; }
    } else {
      const lo = at(boxes[0].b), hi = at(boxes[n - 1].b);
      boxes.forEach((o, i) => { const d = lo + ((hi - lo) * i) / (n - 1) - at(o.b); this.offsetLayer(o.l, horiz ? d : 0, horiz ? 0 : d); });
    }
    this.pushStruct('Distribute layers', before, true); this.changed(); return true;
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
      if (l.type === 'raster' || l.type === 'text') {
        assetId = 'photo-' + this.id + '-' + l.id;
        await project.assets.add(await canvasToBlob(l.canvas, 'image/png'), { id: assetId, name: this.name + ' · ' + l.name + '.png', type: 'image', internal: true });
      }
      if (l.mask) {
        maskId = 'photo-' + this.id + '-' + l.id + '-mask';
        await project.assets.add(await canvasToBlob(l.mask, 'image/png'), { id: maskId, name: this.name + ' · ' + l.name + ' mask.png', type: 'image', internal: true });
      }
      layers.push({ id: l.id, name: l.name, opacity: l.opacity, blend: l.blend, visible: l.visible, locked: l.locked, type: l.type, text: l.text, adj: cloneAdj(l.adj), assetId, maskId, maskOn: l.maskOn !== false,
        parent: l.parent || null, clip: !!l.clip, fx: cloneJSON(l.fx), fillOpacity: l.fillOpacity ?? 1, collapsed: isGroup(l) ? !!l.collapsed : undefined, fill: cloneJSON(l.fill), lockAlpha: !!l.lockAlpha });
    }
    const channels = [];
    for (const c of this.channels) {
      const assetId = 'photo-' + this.id + '-ch-' + c.id;
      await project.assets.add(await canvasToBlob(c.canvas, 'image/png'), { id: assetId, name: this.name + ' · ' + c.name + '.png', type: 'image', internal: true });
      channels.push({ id: c.id, name: c.name, assetId });
    }
    // remove assets of deleted layers, masks and saved selections
    const keep = new Set([...layers.flatMap((l) => [l.assetId, l.maskId]), ...channels.map((c) => c.assetId)].filter(Boolean));
    for (const a of [...project.current.assets]) if (a.id.startsWith('photo-' + this.id + '-') && !keep.has(a.id)) await project.assets.remove(a.id);
    this.saved = this.version;
    this.meta = { id: this.id, name: this.name, w: this.w, h: this.h, activeId: this.activeId, layers, channels: channels.length ? channels : undefined, source: this.source, guides: this.guides.map((g) => ({ ...g })), paths: this.paths?.length ? JSON.parse(JSON.stringify(this.paths)) : undefined, activePathId: this.activePathId || undefined };
    return this.meta;
  }
  static async load(meta, project) {
    const d = new PhotoDoc({ id: meta.id, name: meta.name, w: meta.w, h: meta.h });
    const draw = async (id, c) => { const blob = id && (await project.assets.blob(id)); if (blob) { const img = await loadImage(blob); c.getContext('2d').drawImage(img, 0, 0); URL.revokeObjectURL(img.src); } return c; };
    for (const lm of meta.layers) {
      const placeholder = lm.type === 'adjust' || lm.type === 'group';
      const canvas = placeholder ? makeCanvas(1, 1) : lm.type === 'fill' ? makeCanvas(meta.w, meta.h) : await draw(lm.assetId, makeCanvas(meta.w, meta.h));
      const mask = lm.maskId ? await draw(lm.maskId, makeCanvas(meta.w, meta.h)) : null;
      const l = { ...lm, adj: cloneAdj(lm.adj), fx: cloneJSON(lm.fx), fill: cloneJSON(lm.fill), canvas, mask, maskOn: lm.maskOn !== false, parent: lm.parent || null, clip: !!lm.clip, fillOpacity: lm.fillOpacity ?? 1 };
      delete l.assetId; delete l.maskId; if (l.type === 'fill') renderFill(l.canvas, l.fill, meta.w, meta.h); touch(l);
      d.layers.push(l);
    }
    for (const cm of Array.isArray(meta.channels) ? meta.channels : []) if (cm?.assetId) d.channels.push({ id: cm.id || uid('ch'), name: String(cm.name || 'Selection'), canvas: await draw(cm.assetId, makeCanvas(meta.w, meta.h)) });
    d.paths = cleanPaths(meta.paths); d.activePathId = d.paths.some((p) => p.id === meta.activePathId) ? meta.activePathId : d.paths[0]?.id || null;
    d.fixTree(); d.guides = Array.isArray(meta.guides) ? meta.guides.filter((g) => (g.axis === 'x' || g.axis === 'y') && Number.isFinite(g.pos)).map((g) => ({ axis: g.axis, pos: g.pos })) : [];
    d.activeId = meta.activeId || d.layers[0]?.id; d.source = meta.source || null;
    d.render(); d.history.clear(); d.saved = d.version; d.meta = meta;
    return d;
  }
  async removeFrom(project) { for (const a of [...project.current.assets]) if (a.id.startsWith('photo-' + this.id + '-')) await project.assets.remove(a.id); }
}

/**
 * The box around the pixels of a canvas that are not fully transparent, or null. It reads bands of rows from the
 * top and the bottom, then bands of columns between them, so a layer with content near its edges is measured
 * without reading every pixel.
 */
export function alphaBox(c) {
  const w = c.width, h = c.height; if (!w || !h) return null; const x = c.getContext('2d', { willReadFrequently: true });
  const BAND = 64; const rowHit = (d, rw, rows, fromEnd) => {
    for (let k = 0; k < rows; k++) { const r = fromEnd ? rows - 1 - k : k; const o = r * rw * 4; for (let i = 3; i < rw * 4; i += 4) if (d[o + i] > 2) return r; }
    return -1;
  };
  let y0 = -1;
  for (let y = 0; y < h && y0 < 0; y += BAND) { const n = Math.min(BAND, h - y); const r = rowHit(x.getImageData(0, y, w, n).data, w, n, false); if (r >= 0) y0 = y + r; }
  if (y0 < 0) return null;
  let y1 = y0;
  for (let y = h; y > y0; y -= BAND) { const top = Math.max(y0, y - BAND); const n = y - top; const r = rowHit(x.getImageData(0, top, w, n).data, w, n, true); if (r >= 0) { y1 = top + r; break; } }
  const hh = y1 - y0 + 1;
  const colHit = (d, cw, fromEnd) => {
    for (let k = 0; k < cw; k++) { const col = fromEnd ? cw - 1 - k : k; for (let r = 0; r < hh; r++) if (d[(r * cw + col) * 4 + 3] > 2) return col; }
    return -1;
  };
  let x0 = 0;
  for (let xx = 0; xx < w; xx += BAND) { const n = Math.min(BAND, w - xx); const col = colHit(x.getImageData(xx, y0, n, hh).data, n, false); if (col >= 0) { x0 = xx + col; break; } }
  let x1 = x0;
  for (let xx = w; xx > x0; xx -= BAND) { const left = Math.max(x0, xx - BAND); const n = xx - left; const col = colHit(x.getImageData(left, y0, n, hh).data, n, true); if (col >= 0) { x1 = left + col; break; } }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: hh };
}
export function unionBox(a, b) { if (!a) return b ? { ...b } : null; if (!b) return { ...a }; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; }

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
  x.restore(); touch(layer);
}
export function textBounds(layer) {
  const t = layer.text; const c = document.createElement('canvas').getContext('2d'); c.font = `${t.italic ? 'italic ' : ''}${t.weight || 700} ${t.size}px ${t.font || 'Inter, system-ui, sans-serif'}`;
  const lines = String(t.content || '').split('\n'); const w = Math.max(...lines.map((l) => c.measureText(l).width), 10); const h = lines.length * t.size * (t.lineHeight || 1.15);
  const x = t.align === 'center' ? t.x - w / 2 : t.align === 'right' ? t.x - w : t.x;
  return { x, y: t.y, w, h };
}
