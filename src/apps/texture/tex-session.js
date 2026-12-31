// Enterprise Texture: an open texture job at work. It loads the model, bakes each texture set's maps (a quick layout
// pass first, then shadows, edges and thickness a little at a time), composes the layer stacks into finished maps
// on the graphics card, keeps the painted pictures of paint layers and masks (saved exactly, 16-bit where it
// matters, as files in the project), and keeps what each stroke covered so painting can be undone.
import * as THREE from 'three';
import { TexGPU, makeRT } from './tex-gpu.js';
import { Baker, BAKE_QUALITY } from './tex-bake.js';
import { Painter } from './tex-paint.js';
import { buildSample, parseGLB, prepareModel, relayout as relayoutModel, checkLayout, bakeScales, exportGLB } from './tex-model.js';
import { newSet, newLayer, allLayers, findLayer } from './tex-doc.js';
import { encodePNG, decodePNG } from '../../core/png.js';

const U8 = THREE.UnsignedByteType, HF = THREE.HalfFloatType;
const PAINT_KEYS = ['A', 'B', 'C', 'D'];
const PAINT_TYPE = { A: U8, B: U8, C: HF, D: U8 };
const UNDO_BYTES = 320 * 1024 * 1024; // what stroke undo may keep in memory
const toHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
/** Which of a paint layer's pictures a brush with these channels changes. */
export const keysFor = (chans = {}) => PAINT_KEYS.filter((k) => (k === 'A' ? chans.color : k === 'B' ? chans.rough || chans.metal : k === 'C' ? chans.height || chans.alpha : chans.emit));
/** Rows from the top (files) to rows from the bottom (graphics card) or back, in place. */
function flipRows(data, w, h, ch = 4) { const row = w * ch; const tmp = new data.constructor(row); for (let y = 0; y < h >> 1; y++) { const a = y * row, b = (h - 1 - y) * row; tmp.set(data.subarray(a, a + row)); data.copyWithin(a, b, b + row); data.set(tmp, b); } return data; }

export class Session {
  constructor({ view, project, onStatus, onProgress, onComposed, onSaved } = {}) {
    this.view = view; this.project = project; this.r = view.renderer;
    this.gpu = new TexGPU(this.r); this.baker = new Baker(this.r); this.painter = new Painter(this.r);
    this.cb = { onStatus, onProgress, onComposed, onSaved };
    this.sets = []; this.paint = new Map(); this.masks = new Map(); this.images = new Map(); this.patches = new Map(); this.patchBytes = 0;
    this.dirty = new Set(); this.raf = 0; this.live = null; this.job = null; this.model = null; this.token = 0; this.bakeToken = 0; this.detached = [];
  }

  /* ============================== opening ============================== */
  async loadScene(m) {
    if (!m || m.from === 'sample' || !m.assetId) return { scene: buildSample(m?.sample || 'crate'), animations: [] };
    const blob = await this.project.assets.blob(m.assetId); if (!blob) throw new Error('The model file is missing from this project.');
    const rec = this.project.assets.get(m.assetId); const name = (rec?.name || m.name || '').toLowerCase();
    if (name.endsWith('.stl') || rec?.mime === 'model/stl') {
      const { STLLoader } = await import('three/addons'); const g = new STLLoader().parse(await blob.arrayBuffer()); g.computeVertexNormals?.();
      const scene = new THREE.Group(); const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: 'Material' })); scene.add(mesh); return { scene, animations: [] };
    }
    return parseGLB(await blob.arrayBuffer());
  }
  /** Opens a job: its model, texture sets, painted pictures; then bakes in the background. */
  async open(job) {
    const token = ++this.token; this.close(false); this.job = job;
    this.status('Loading the model…');
    const { scene, animations } = await this.loadScene(job.model); if (token !== this.token) return false;
    const model = prepareModel(scene, animations); if (!model.triangles) throw new Error('This model has no surfaces to paint.');
    // a part with no texture layout can't be painted: give it one now (the changed model is saved with the job). So
    // does a layout with every face on the same square (a box's default), and the generic layouts of shapes made in
    // Enterprise 3D. Mirrored halves sharing a layout on purpose are kept: the panel offers a new layout for those.
    this.autoLaidOut = [];
    const fromSuite = job.model.from === 'asset' && !job.model.layoutCopy && this.project.assets.get(job.model.assetId)?.meta?.source === '3d';
    const unusable = (lay) => lay.problem === 'missing' || lay.problem === 'empty' || (lay.problem === 'overlap' && (lay.depth >= 3 || fromSuite)) || (lay.problem === 'outside' && fromSuite);
    for (let si = 0; si < model.sets.length; si++) { const lay = checkLayout(model, si); if (unusable(lay)) { this.status('Making a texture layout…'); await new Promise((r) => setTimeout(r, 0)); if (relayoutModel(model, si).ok) this.autoLaidOut.push(si); } }
    this.model = model; await this.baker.setModel(model); if (token !== this.token) return false;
    if (this.autoLaidOut.length) await this.saveModel();
    this.unit = model.diag >= 3000 ? 0.001 : model.diag >= 30 ? 0.01 : 1; // millimeters, centimeters or meters
    this.depthMesh = new THREE.Mesh(model.geometry); this.depthMesh.frustumCulled = false;
    // one texture set per material on the model (matched by name, so saved layers come back)
    const used = new Set();
    this.sets = model.sets.map((ms, si) => {
      let set = job.sets.find((s) => s.name === ms.name && !used.has(s));
      if (!set) { set = newSet(ms.name, { slot: si, size: this.defaultSize || 2048 }); job.sets.push(set); }
      used.add(set); set.slot = si;
      return { set, si, st: null, maskSt: null, uvWorld: this.uvWorldOf(si), baked: 0, bakeRun: 0 };
    });
    job.set = this.sets.some((S) => S.set.id === job.set) ? job.set : this.sets[0]?.set.id || null;
    for (const S of this.sets) this.raster(S);
    this.view.setModel(model);
    this.status('Loading painted layers…');
    await this.loadPictures(token); if (token !== this.token) return false;
    for (const S of this.sets) { this.compose(S.si); this.pushMaps(S.si); }
    this.status('');
    this.bakeAll();
    return true;
  }
  /** Model units per unit of texture layout: how big the texture's square is on the model (for sizes in materials). */
  uvWorldOf(si) {
    const m = this.model, s = m.sets[si]; const P = m.geometry.attributes.position.array, U = m.geometry.attributes.uv.array; let a3 = 0, a2 = 0;
    const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
    for (let t = s.start; t < s.start + s.count; t++) {
      v0.fromArray(P, t * 9); v1.fromArray(P, t * 9 + 3); v2.fromArray(P, t * 9 + 6); a3 += v1.sub(v0).cross(v2.sub(v0)).length() / 2;
      const o = t * 6; a2 += Math.abs((U[o + 2] - U[o]) * (U[o + 5] - U[o + 1]) - (U[o + 4] - U[o]) * (U[o + 3] - U[o + 1])) / 2;
    }
    return a2 > 1e-9 ? Math.sqrt(a3 / a2) : m.diag;
  }
  /** The quick bake: where each texel sits on the model. */
  raster(S) {
    const size = S.set.size; const st = S.st || {};
    this.baker.rasterSet(this.model, S.si, size, st);
    st.box = { min: this.model.box.min.clone(), size: this.model.size.clone() }; st.finals?.maps?.dispose(); st.finals?.height?.dispose(); st.finals?.acc?.dispose(); st.finals = null; st.belowRT?.dispose(); st.belowRT = null; st.belowKey = null;
    S.st = st; S.baked = 0;
    if (S.maskSt) { S.maskSt.finals && Object.values(S.maskSt.finals).forEach((t) => t.dispose()); S.maskSt = null; }
  }
  close(full = true) {
    this.token += full ? 1 : 0; cancelAnimationFrame(this.raf); this.raf = 0; this.dirty.clear(); this.live = null; this.painter.end();
    for (const S of this.sets) { this.baker.disposeSet(S.st); if (S.st?.finals) Object.values(S.st.finals).forEach((t) => t.dispose()); S.st?.belowRT?.dispose(); if (S.maskSt?.finals) Object.values(S.maskSt.finals).forEach((t) => t.dispose()); }
    this.sets = []; for (const p of this.paint.values()) PAINT_KEYS.forEach((k) => p[k]?.dispose()); this.paint.clear();
    for (const m of this.masks.values()) m.rt?.dispose(); this.masks.clear(); for (const t of this.images.values()) t.tex?.dispose(); this.images.clear();
    this.patches.clear(); this.patchBytes = 0; this.detached = [];
    this.baker.disposeModel(); this.model = null; this.job = full ? null : this.job; if (full) this.view.setModel(null);
  }
  dispose() { this.close(true); this.gpu.dispose(); this.baker.dispose(); this.painter.dispose(); }
  status(t) { this.cb.onStatus?.(t); }

  /* ============================== baking ============================== */
  bakeAll() { const run = ++this.bakeToken; (async () => { for (const S of this.sets) { if (run !== this.bakeToken) return; await this.bakeSet(S, run); } this.cb.onProgress?.(null, 1); })(); }
  async bakeSet(S, run = this.bakeToken) {
    const b = this.job.bake || {}; const scales = bakeScales(this.model, b); const quality = BAKE_QUALITY[b.quality] ? b.quality : 'normal';
    const token = this.token; let n = 0;
    this.baker.begin(S.st, scales, quality);
    while (S.st && S.st.samples < S.st.target) {
      if (run !== this.bakeToken || token !== this.token || !S.st?.acc) return;
      if (this.live) { await new Promise((r) => setTimeout(r, 120)); continue; } // painting comes first
      this.baker.step(S.st, { publish: false }); this.baker.step(S.st, { publish: (++n % 3) === 0 });
      S.baked = S.st.samples / S.st.target; this.cb.onProgress?.(S.si, S.baked);
      if (n % 3 === 0) this.invalidate(S.si);
      await new Promise((r) => requestAnimationFrame(() => r()));
    }
    if (run !== this.bakeToken || token !== this.token || !S.st) return;
    this.baker.publish(S.st); S.st.acc?.forEach((t) => t.dispose()); S.st.acc = null; // keep the results, free the working pictures
    S.baked = 1; this.invalidate(S.si); this.cb.onProgress?.(S.si, 1);
  }
  rebake() { for (const S of this.sets) { S.st.acc?.forEach((t) => t.dispose()); S.st.acc = null; } this.bakeAll(); }

  /* ============================== composing ============================== */
  invalidate(si = null) { if (si == null) this.sets.forEach((S) => this.dirty.add(S.si)); else this.dirty.add(si); if (!this.raf) this.raf = requestAnimationFrame(() => this.frame()); }
  frame() {
    this.raf = 0;
    if (this.live) { this.painter.flush(); this.dirty.add(this.live.si); }
    for (const si of this.dirty) { this.compose(si); this.pushMaps(si); }
    this.dirty.clear(); this.cb.onComposed?.();
  }
  /** Settings every composition shares. */
  ctxFor(S, extra = {}) {
    const st = S.st; const unit = this.unit || 1; const set = S.set;
    return {
      paintOf: (id) => this.paint.get(id) || null, maskOf: (id) => this.masks.get(id)?.rt?.texture || null, imagesOf: (L) => this.imagesOf(L),
      unit, matScale: Math.max(0.01, this.job?.scale || 1), uvWorld: S.uvWorld * unit,
      depthK: (set.depth ?? 1) * (0.004 / unit) * st.size / (2 * Math.max(1e-6, S.uvWorld)), aoStrength: set.ao ?? 1, ...extra,
    };
  }
  compose(si) {
    const S = this.sets[si]; if (!S?.st?.mesh) return;
    const live = this.live && this.live.si === si ? this.live : null; const extra = {};
    if (live) {
      extra.stroke = { layer: live.layerId, mask: live.mask, tex: this.painter.strokeRT.texture, erase: live.erase, opacity: live.brush.opacity ?? 1, chans: live.chans, values: live.brush.values, material: live.brush.material || null, value: live.brush.maskValue ?? 1 };
      const top = this.topIndex(S.set, live.layerId); if (top > 0) Object.assign(extra, { belowCache: true, belowKey: live.key, startIndex: top });
    }
    this.gpu.compose(S.set, S.st, this.ctxFor(S, extra));
    if (this.maskLayer && this.view.channel === 'mask') this.composeMask(S, extra.stroke || null);
  }
  /** Index of the top-level layer that holds a layer (the one a stroke's quick redraw starts from). */
  topIndex(set, id) { for (let i = 0; i < set.layers.length; i++) { const L = set.layers[i]; if (L.id === id || (L.kind === 'group' && findLayer(L.children, id))) return i; } return 0; }
  /** The selected layer's mask, white on black, for the mask view. */
  composeMask(S, stroke) {
    const L = findLayer(S.set.layers, this.maskLayer)?.layer; if (!L?.mask) { S.maskShown = false; return; }
    S.maskSt ||= { size: S.st.size, mesh: S.st.mesh, box: S.st.box }; S.maskSt.mesh = S.st.mesh; S.maskSt.size = S.st.size;
    const black = this._black ||= newLayer('fill', { fill: { values: { color: '#000000' } }, chans: { color: true, rough: false, metal: false, height: false } });
    const white = { ...(this._white ||= newLayer('fill', { fill: { values: { color: '#ffffff' } }, chans: { color: true, rough: false, metal: false, height: false } })), id: L.id, mask: L.mask, opacity: 1 };
    this.gpu.compose({ layers: [black, white] }, S.maskSt, this.ctxFor(S, { stroke: stroke && stroke.mask ? stroke : null }));
    S.maskShown = true;
  }
  pushMaps(si) { const S = this.sets[si]; if (!S?.st?.finals) return; this.view.setMaps(si, S.st.finals, S.st.mesh, S.maskShown && this.view.channel === 'mask' ? S.maskSt?.finals : null); this.view.setAlpha(si, this.alphaMode(S.set)); }
  alphaMode(set) { return allLayers(set.layers).some((L) => L.on && L.chans?.alpha) ? (set.alphaMode === 'blend' ? 'blend' : 'cutout') : 'none'; }
  /** Shows a layer's mask in the mask view (null: none). */
  setMaskLayer(id) { this.maskLayer = id || null; this.invalidate(); }

  /* ============================== paint layers and masks ============================== */
  ensurePaint(id, size, keys) {
    let P = this.paint.get(id); if (!P) { P = { A: null, B: null, C: null, D: null, rev: 0, savedRev: 0 }; this.paint.set(id, P); }
    for (const k of keys) if (!P[k] || P[k].width !== size) {
      const rt = makeRT(size, { types: [PAINT_TYPE[k]] }); this.painter.clear(rt);
      if (P[k]) { this.gpu.copy1(P[k].texture, rt); P[k].dispose(); } P[k] = rt;
    }
    return P;
  }
  ensureMask(id, size) {
    let M = this.masks.get(id); if (!M) { M = { rt: null, rev: 0, savedRev: 0 }; this.masks.set(id, M); }
    if (!M.rt || M.rt.width !== size) { const rt = makeRT(size, { types: [U8] }); this.painter.clear(rt); if (M.rt) { this.gpu.copy1(M.rt.texture, rt); M.rt.dispose(); } M.rt = rt; }
    return M;
  }
  /** After a set changes size: painted pictures follow (smoothly resampled). */
  resizePictures(set) {
    for (const L of allLayers(set.layers)) {
      const P = this.paint.get(L.id); if (P) this.ensurePaint(L.id, set.size, PAINT_KEYS.filter((k) => P[k]));
      if (this.masks.get(L.id)?.rt) this.ensureMask(L.id, set.size);
    }
  }
  /** Fill pictures (photos or AI materials) as textures, loaded once. */
  imagesOf(L) {
    const out = {}; for (const [ch, id] of Object.entries(L.fill?.images || {})) { const e = this.images.get(id); if (e?.tex) out[ch] = e.tex; else if (!e) this.loadImage(id); }
    return out;
  }
  async loadImage(id) {
    const e = { tex: null }; this.images.set(id, e);
    try {
      const blob = await this.project.assets.blob(id); if (!blob) return;
      const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const tex = new THREE.Texture(bmp); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.NoColorSpace; tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 4; tex.needsUpdate = true;
      e.tex = tex; this.invalidate();
    } catch (err) { console.warn('Texture: could not load a fill picture', err); }
  }

  /* ============================== strokes ============================== */
  /**
   * Starts a stroke on a paint layer (or its mask). o: { si, layerId, mask, erase, brush, space: '3d'|'2d', zoom (2D), mirror (axis letter or null) }.
   */
  beginStroke(o) {
    const S = this.sets[o.si]; if (!S?.st) return null; const size = S.st.size;
    const chans = o.mask ? {} : { ...o.brush.chans };
    if (!o.mask) { const keys = keysFor(chans); if (!keys.length) return null; this.ensurePaint(o.layerId, size, o.erase ? keys.filter((k) => this.paint.get(o.layerId)?.[k]) : keys); }
    else this.ensureMask(o.layerId, size);
    if (o.space !== '2d') { this.painter.setGeometry(this.model, o.si); const R = this.view.rects().r3; if (!R) return null; this.painter.updateDepth(this.depthMesh, this.view.camera, R); }
    const mirror = o.mirror && o.space !== '2d' ? { axis: o.mirror, center: this.model.center } : null;
    this.painter.begin({ size, space: o.space, brush: o.brush, mirror, diag: this.model.diag, zoom: o.zoom });
    this.live = { ...o, chans, key: 'stroke' + Math.random() }; return this.live;
  }
  strokePoint(x, y, pressure) { if (!this.live) return; this.painter.point(x, y, pressure); this.invalidate(this.live.si); }
  /** Paints a whole piece, part or the set at once (inside a stroke). */
  strokePiece(id, which) { if (!this.live) return; const S = this.sets[this.live.si]; this.painter.fillPiece(S.st.mesh, id, which, this.live.brush.flow ?? 1); this.invalidate(this.live.si); }
  cancelStroke() { if (!this.live) return; const si = this.live.si; this.live = null; this.painter.end(); this.invalidate(si); }
  /**
   * Ends the stroke: adds it to the layer for good and keeps what it covered for undo. before(): called right before
   * the layer changes (to record the undo step). Returns the new picture revision, or 0 if nothing was painted.
   */
  endStroke(before) {
    const live = this.live; if (!live) return 0; this.painter.flush();
    const S = this.sets[live.si]; const { tiles, box } = this.painter.touched();
    const stroke = { tex: this.painter.strokeRT.texture, erase: live.erase, opacity: live.brush.opacity ?? 1, chans: live.chans, values: live.brush.values, material: live.brush.material || null, value: live.brush.maskValue ?? 1 };
    if (!tiles.length) { this.live = null; this.painter.end(); this.invalidate(live.si); return 0; }
    before?.();
    const L = findLayer(S.set.layers, live.layerId)?.layer;
    const kind = live.mask ? 'mask' : 'paint';
    const targets = live.mask ? { M: this.masks.get(live.layerId).rt } : Object.fromEntries(keysFor(live.chans).map((k) => [k, this.paint.get(live.layerId)?.[k]]).filter(([, t]) => t));
    const patch = { tiles, box, before: this.capture(targets, tiles, box), after: null };
    if (live.mask) this.gpu.commitMask(targets.M, stroke, box);
    else this.gpu.commit(this.paint.get(live.layerId), stroke, S.st, this.ctxFor(S), box);
    const rec = live.mask ? this.masks.get(live.layerId) : this.paint.get(live.layerId); rec.rev++;
    if (L) { if (live.mask) { L.mask.rev = rec.rev; } else { L.paint.rev = rec.rev; } }
    this.keepPatch(`${live.layerId}:${kind}:${rec.rev}`, patch);
    this.live = null; this.painter.end(); this.invalidate(live.si);
    return rec.rev;
  }
  /** Reads the tiles of the given pictures (the box in one read each), keeping only tiles a stroke touched. */
  capture(targets, tiles, box) {
    const out = {};
    for (const [k, rt] of Object.entries(targets)) {
      const half = rt.texture.type === HF; const buf = this.gpu.readRegion(rt.texture, box.x, box.y, box.w, box.h, half ? 'float' : 'u8');
      out[k] = tiles.map((t) => {
        const w = t.w, h = t.h; const data = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
        for (let y = 0; y < h; y++) {
          const src = ((t.y - box.y + y) * box.w + (t.x - box.x)) * 4;
          if (half) for (let i = 0; i < w * 4; i++) data[y * w * 4 + i] = THREE.DataUtils.toHalfFloat(buf[src + i]); else data.set(buf.subarray(src, src + w * 4), y * w * 4);
        }
        return data;
      });
    }
    return out;
  }
  restoreTiles(targets, tiles, data) { for (const [k, rt] of Object.entries(targets)) { const list = data[k]; if (!list || !rt) continue; tiles.forEach((t, i) => this.gpu.writeRegion(rt, t.x, t.y, t.w, t.h, list[i])); } }
  keepPatch(key, patch) {
    const bytes = (d) => Object.values(d || {}).reduce((n, list) => n + list.reduce((m, a) => m + a.byteLength, 0), 0);
    patch.bytes = bytes(patch.before); this.patches.delete(key); this.patches.set(key, patch); this.patchBytes += patch.bytes;
    while (this.patchBytes > UNDO_BYTES && this.patches.size > 1) { const [k, p] = this.patches.entries().next().value; this.patches.delete(k); this.patchBytes -= p.bytes + bytes(p.after); }
  }
  /**
   * Brings painted pictures in line with a document state from undo or redo (each paint layer and mask records the
   * revision its pictures should be at). Returns false if some old painting could not be brought back.
   */
  syncPictures() {
    let ok = true; const touched = new Set();
    for (const S of this.sets) for (const L of allLayers(S.set.layers)) {
      for (const kind of ['paint', 'mask']) {
        const rec = kind === 'paint' ? this.paint.get(L.id) : this.masks.get(L.id); if (!rec) continue;
        const want = (kind === 'paint' ? L.paint?.rev : L.mask?.rev) | 0; if (rec.rev === want) continue;
        const targets = kind === 'mask' ? { M: rec.rt } : Object.fromEntries(PAINT_KEYS.map((k) => [k, rec[k]]).filter(([, t]) => t));
        while (rec.rev > want) { // undo: put back what was there before each stroke
          const p = this.patches.get(`${L.id}:${kind}:${rec.rev}`);
          if (!p) { ok = false; rec.rev = want; break; }
          if (!p.after) { const keys = Object.keys(p.before); p.after = this.capture(Object.fromEntries(keys.map((k) => [k, targets[k]]).filter(([, t]) => t)), p.tiles, p.box); this.patchBytes += Object.values(p.after).reduce((n, l) => n + l.reduce((m, a) => m + a.byteLength, 0), 0); }
          this.restoreTiles(targets, p.tiles, p.before); rec.rev--;
        }
        while (rec.rev < want) { // redo
          const p = this.patches.get(`${L.id}:${kind}:${rec.rev + 1}`);
          if (!p?.after) { ok = false; rec.rev = want; break; }
          this.restoreTiles(targets, p.tiles, p.after); rec.rev++;
        }
        touched.add(S.si);
      }
    }
    touched.forEach((si) => this.invalidate(si));
    return ok;
  }
  /** Clears a layer's painting or its painted mask (undo brings it back). */
  clearPicture(id, kind = 'paint', before) {
    const rec = kind === 'paint' ? this.paint.get(id) : this.masks.get(id); if (!rec) return false;
    const targets = kind === 'mask' ? { M: rec.rt } : Object.fromEntries(PAINT_KEYS.map((k) => [k, rec[k]]).filter(([, t]) => t));
    const size = Object.values(targets)[0]?.width; if (!size) return false; const n = 32, t = size / n; const tiles = [];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) tiles.push({ x: x * t, y: y * t, w: t, h: t });
    before?.(); const box = { x: 0, y: 0, w: size, h: size }; const patch = { tiles, box, before: this.capture(targets, tiles, box), after: null };
    Object.values(targets).forEach((rt) => this.painter.clear(rt)); rec.rev++;
    for (const S of this.sets) { const L = findLayer(S.set.layers, id)?.layer; if (L) { if (kind === 'mask' && L.mask) L.mask.rev = rec.rev; if (kind === 'paint' && L.paint) L.paint.rev = rec.rev; } }
    this.keepPatch(`${id}:${kind}:${rec.rev}`, patch); this.invalidate(); return true;
  }

  /* ============================== looking at the model ============================== */
  /** What is under a ray: { point, normal, tri, si, uv, island, part } or null. */
  hit(ray) {
    const bvh = this.baker.bvh; if (!bvh) return null; const h = bvh.raycastFirst(ray, THREE.DoubleSide); if (!h) return null;
    const m = this.model; const tri = Math.floor(h.face.a / 3); const si = m.sets.findIndex((s) => tri >= s.start && tri < s.start + s.count); if (si < 0) return null;
    const P = m.geometry.attributes.position.array, U = m.geometry.attributes.uv.array;
    const a = new THREE.Vector3().fromArray(P, tri * 9), b = new THREE.Vector3().fromArray(P, tri * 9 + 3), c = new THREE.Vector3().fromArray(P, tri * 9 + 6);
    const bc = new THREE.Triangle(a, b, c).getBarycoord(h.point, new THREE.Vector3());
    const uv = { u: U[tri * 6] * bc.x + U[tri * 6 + 2] * bc.y + U[tri * 6 + 4] * bc.z, v: U[tri * 6 + 1] * bc.x + U[tri * 6 + 3] * bc.y + U[tri * 6 + 5] * bc.z };
    return { point: h.point, normal: h.face.normal, tri, si, uv, island: m.geometry.attributes.island.array[tri * 3], part: m.geometry.attributes.part.array[tri * 3] };
  }
  /** The finished values at a spot of a set's texture: { color, rough, metal, height, emit, alpha }. */
  sample(si, u, v) {
    const S = this.sets[si]; const acc = S?.st?.finals?.acc; if (!acc) return null;
    const a = this.gpu.readAt(acc.textures[0], u, v), b = this.gpu.readAt(acc.textures[1], u, v), c = this.gpu.readAt(acc.textures[2], u, v);
    return { color: toHex(a[0], a[1], a[2]), alpha: +a[3].toFixed(3), rough: +b[0].toFixed(3), metal: +b[1].toFixed(3), height: +b[2].toFixed(3), emit: toHex(c[0], c[1], c[2]) };
  }

  /* ============================== texture sets ============================== */
  /** A new size for a set's textures (painted pictures are resampled, maps baked again). */
  setSize(si, size) { const S = this.sets[si]; if (!S || S.set.size === size) return; S.set.size = size; this.raster(S); this.resizePictures(S.set); this.invalidate(si); this.bakeToken++; this.bakeAll(); }
  /**
   * A fresh automatic layout for a set. Painting on it would no longer line up, so painted pictures of that set are
   * cleared. Saves the changed model in the project and returns { ok, pieces } (the job's model points to it).
   */
  async relayout(si, opts = {}) {
    const S = this.sets[si]; const res = relayoutModel(this.model, si, opts); if (!res.ok) return res;
    S.uvWorld = this.uvWorldOf(si);
    for (const L of allLayers(S.set.layers)) { const P = this.paint.get(L.id); if (P) PAINT_KEYS.forEach((k) => P[k] && this.painter.clear(P[k])); const M = this.masks.get(L.id); if (M?.rt) this.painter.clear(M.rt); }
    this.raster(S); this.view.setFlatSet(si); this.invalidate(si); this.bakeToken++; this.bakeAll();
    await this.saveModel();
    return res;
  }
  /** Saves the model with its current texture layout in the project (the job then opens that copy). */
  async saveModel() {
    const blob = await exportGLB(this.model.scene, this.model.animations); const m = this.job.model;
    const mine = m.from === 'asset' && m.assetId && m.layoutCopy ? m.assetId : null; // a copy made earlier for this job: replace it
    if (mine && this.project.assets.get(mine)) { await this.project.assets.replace(mine, blob); return mine; }
    const rec = await this.project.assets.add(blob, { name: (m.name || 'Model') + ' (texture layout).glb', type: 'model', internal: true });
    this.job.model = { ...m, from: 'asset', assetId: rec.id, layoutCopy: true, original: m.original || (m.from === 'asset' ? m.assetId : null), sample: m.sample || null };
    return rec.id;
  }
  /** After undo or redo replaced the job's sets: point at the new objects, follow size changes, bring painting in line. */
  resync() {
    for (const S of this.sets) { const s = this.job.sets.find((x) => x.id === S.set.id) || this.job.sets[S.si]; if (s) S.set = s; }
    let rebake = false;
    for (const S of this.sets) if (S.st && S.st.size !== S.set.size) { this.raster(S); this.resizePictures(S.set); rebake = true; }
    const ok = this.syncPictures(); if (rebake) { this.bakeToken++; this.bakeAll(); }
    this.invalidate(); return ok;
  }

  /* ============================== saving and loading painted pictures ============================== */
  /** Saves painted pictures that changed since they were last saved (as PNG files in the project). */
  async savePictures() {
    if (this.saving) return this.saving;
    this.saving = (async () => {
      let n = 0;
      for (const S of this.sets) for (const L of allLayers(S.set.layers)) {
        const P = this.paint.get(L.id);
        if (P && L.paint && P.rev !== P.savedRev) { const rev = P.rev; for (const k of PAINT_KEYS) if (P[k]) L.paint.maps[k] = await this.saveTarget(P[k], L.paint.maps[k], `${L.name} ${k}`); P.savedRev = rev; n++; }
        const M = this.masks.get(L.id);
        if (M?.rt && L.mask && M.rev !== M.savedRev) { const rev = M.rev; L.mask.paint = await this.saveTarget(M.rt, L.mask.paint, `${L.name} mask`); M.savedRev = rev; n++; }
        await new Promise((r) => setTimeout(r, 0));
      }
      if (n) this.cb.onSaved?.(n);
      return n;
    })();
    try { return await this.saving; } finally { this.saving = null; }
  }
  async saveTarget(rt, assetId, name) {
    const size = rt.width; const half = rt.texture.type === HF; let blob;
    if (half) {
      const f = this.gpu.read(rt.texture, size, 'float'); const d = new Uint16Array(size * size * 4);
      for (let i = 0; i < d.length; i += 4) { d[i] = Math.round(THREE.MathUtils.clamp(f[i] * 0.5 + 0.5, 0, 1) * 65535); for (let j = 1; j < 4; j++) d[i + j] = Math.round(THREE.MathUtils.clamp(f[i + j], 0, 1) * 65535); }
      blob = await encodePNG({ width: size, height: size, data: flipRows(d, size, size), channels: 4, bitDepth: 16, filter: 'auto', text: { Enterprise: 'texture paint 16' } });
    } else {
      const d = this.gpu.read(rt.texture, size, 'u8');
      blob = await encodePNG({ width: size, height: size, data: flipRows(d, size, size), channels: 4, bitDepth: 8, filter: 'auto', text: { Enterprise: 'texture paint 8' } });
    }
    if (assetId && this.project.assets.get(assetId)) { await this.project.assets.replace(assetId, blob); return assetId; }
    const rec = await this.project.assets.add(blob, { name: name + '.png', type: 'texture-paint', internal: true }); return rec.id;
  }
  async loadPictures(token) {
    for (const S of this.sets) for (const L of allLayers(S.set.layers)) {
      if (token !== this.token) return;
      if (L.paint) for (const k of PAINT_KEYS) { const id = L.paint.maps[k]; if (!id) continue; const P = this.ensurePaint(L.id, S.set.size, [k]); await this.loadTarget(P[k], id); P.rev = P.savedRev = L.paint.rev | 0; }
      if (L.mask?.paint) { const M = this.ensureMask(L.id, S.set.size); await this.loadTarget(M.rt, L.mask.paint); M.rev = M.savedRev = L.mask.rev | 0; }
    }
  }
  async loadTarget(rt, assetId) {
    try {
      const blob = await this.project.assets.blob(assetId); if (!blob) return false; const png = await decodePNG(blob); if (!png || png.channels !== 4) return false;
      const { width: w, height: h } = png; flipRows(png.data, w, h); const half = rt.texture.type === HF;
      let data = png.data;
      if (half) { const d = new Uint16Array(w * h * 4); const src = png.bitDepth === 16 ? png.data : null; for (let i = 0; i < d.length; i++) { const x = src ? src[i] / 65535 : png.data[i] / 255; d[i] = THREE.DataUtils.toHalfFloat(i % 4 === 0 ? x * 2 - 1 : x); } data = d; }
      else if (png.bitDepth === 16) { const d = new Uint8Array(w * h * 4); for (let i = 0; i < d.length; i++) d[i] = png.data[i] >> 8; data = d; }
      if (w === rt.width && h === rt.height) this.gpu.writeRegion(rt, 0, 0, w, h, data);
      else { const tmp = makeRT(w, { types: [rt.texture.type], height: h }); this.gpu.writeRegion(tmp, 0, 0, w, h, data); this.gpu.copy1(tmp.texture, rt); tmp.dispose(); } // saved at another size
      return true;
    } catch (err) { console.warn('Texture: could not load a painted picture', err); return false; }
  }
  /** When a layer is deleted its pictures stay a while, so undo can bring it back. */
  detach(id) { this.detached.push(id); while (this.detached.length > 12) { const old = this.detached.shift(); const P = this.paint.get(old); if (P) { PAINT_KEYS.forEach((k) => P[k]?.dispose()); this.paint.delete(old); } const M = this.masks.get(old); if (M) { M.rt?.dispose(); this.masks.delete(old); } } }
  /** A copy of a layer's pictures for a duplicated layer. */
  copyPictures(fromId, toId) {
    const P = this.paint.get(fromId); if (P) { const keys = PAINT_KEYS.filter((k) => P[k]); if (keys.length) { const Q = this.ensurePaint(toId, P[keys[0]].width, keys); keys.forEach((k) => this.gpu.copy1(P[k].texture, Q[k])); Q.rev = 0; Q.savedRev = -1; } }
    const M = this.masks.get(fromId); if (M?.rt) { const N = this.ensureMask(toId, M.rt.width); this.gpu.copy1(M.rt.texture, N.rt); N.rev = 0; N.savedRev = -1; }
  }
}
