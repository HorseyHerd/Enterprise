// Ghosts and motion trails: see how the selected objects move through time, right in the 3D view. A trail is the path
// an object takes (a dot each frame, a bigger dot at each key; blue before the playhead, orange after). Ghosts are
// see-through copies of an object a few frames before and after the playhead, or at each of its keys. Both are for the
// editor only: they never show in renders or games.
import * as THREE from 'three';
import { buildObject, applyTransform, poseAt } from './build.js';
import * as A from './anim.js';

export const VIZ_DEFAULTS = { trail: false, ghosts: false, before: 3, after: 3, step: 3, mode: 'frames', span: 'play', near: 24 };
const PAST = new THREE.Color('#5aa2ff'), NEXT = new THREE.Color('#ff9f43'), KEY = new THREE.Color('#ffffff');
const GHOST_TYPES = new Set(['mesh', 'model', 'character', 'text', 'sprite']);
const MAX_TRAILS = 6, MAX_GHOSTED = 3, MAX_GHOSTS = 12;
const TRANSFORM_KEYS = ['position', 'rotation', 'scale', 'pose', 'visible'];

/** Ghosts and trails for a viewport (it calls refresh after changes and onTime when the playhead moves). */
export function createMotionViz(vp) {
  const opts = { ...VIZ_DEFAULTS };
  const root = new THREE.Group(); root.name = '__motion'; root.userData.editorOnly = true; vp.helpers.add(root);
  const trails = new Map(); // id -> { sig, line, dots, keys, times }
  const ghosts = new Map(); // id -> { sig, slots: [{ holder, obj, mat }] }
  const tmp = new THREE.Object3D(), m4 = new THREE.Matrix4();
  const recOf = (id) => vp.doc?.objects.find((r) => r.id === id) || null;
  const fps = () => A.animSettings(vp.doc).fps;
  const px = () => vp.renderer?.getPixelRatio?.() || 1; // dots keep their size on sharp screens

  /** An object's matrix within its parent at time t, from its keys (or its fixed transform). */
  function localMatrix(rec, t, out) {
    const at = (ch) => (rec.keys?.[ch]?.length ? A.valueAt(rec, ch, t) : rec[ch]);
    applyTransform(tmp, { position: at('position'), rotation: at('rotation'), scale: at('scale') }); tmp.updateMatrix(); return out.copy(tmp.matrix);
  }
  /** The matrix of everything above an object (its parents) at time t; with self, the object's own too. */
  function chainMatrix(rec, t, out, self = true) {
    const chain = []; let r = self ? rec : rec.parent ? recOf(rec.parent) : null, guard = 0;
    while (r && guard++ < 64) { chain.unshift(r); r = r.parent ? recOf(r.parent) : null; }
    out.identity(); for (const c of chain) out.multiply(localMatrix(c, t, m4)); return out;
  }
  const chainSig = (rec) => { const parts = []; let r = rec, guard = 0; while (r && guard++ < 64) { parts.push([r.id, r.keys?.position, r.keys?.rotation, r.keys?.scale, r.inf, r.position, r.rotation, r.scale, r.parent]); r = r.parent ? recOf(r.parent) : null; } return JSON.stringify(parts); };
  function targets() {
    const ids = [vp.selected, ...(vp.extraIds || [])].filter((id, i, a) => id && a.indexOf(id) === i && vp.objects.has(id));
    return ids.map(recOf).filter((r) => r && r.type !== 'light' && r.type !== 'sun');
  }
  /** The time a trail covers: the playback range, or some frames around the playhead. */
  function span(t) {
    const st = A.animSettings(vp.doc); if (opts.span === 'near') { const d = opts.near / st.fps; return [Math.max(0, t - d), t + d]; }
    const [a, b] = A.playRange(st); return [a, b];
  }

  /* ---------- Trails ---------- */
  function disposeTrail(tr) { for (const o of [tr.line, tr.dots, tr.keys]) { if (!o) continue; root.remove(o); o.geometry.dispose(); o.material.dispose(); } }
  function buildTrail(rec, t) {
    const f = fps(), [a, b] = span(t); const f0 = Math.round(a * f), f1 = Math.max(f0 + 1, Math.round(b * f)); const n = Math.min(4000, f1 - f0 + 1);
    const pos = new Float32Array(n * 3), times = new Float32Array(n), m = new THREE.Matrix4(), v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { const tt = (f0 + i) / f; times[i] = tt; chainMatrix(rec, tt, m); v.setFromMatrixPosition(m); pos.set([v.x, v.y, v.z], i * 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthTest: false }));
    const dots = new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: true, size: 4 * px(), sizeAttenuation: false, transparent: true, opacity: 0.9, depthTest: false }));
    // keys: bigger white dots where the object has a key of where it is (or of a parent's)
    const keyT = new Set(); let r = rec, guard = 0; while (r && guard++ < 64) { for (const ch of ['position', 'rotation', 'scale']) for (const k of r.keys?.[ch] || []) if (k.t >= a - 1e-6 && k.t <= b + 1e-6) keyT.add(+k.t.toFixed(4)); r = r.parent ? recOf(r.parent) : null; }
    const kp = []; for (const tt of keyT) { chainMatrix(rec, tt, m); v.setFromMatrixPosition(m); kp.push(v.x, v.y, v.z); }
    const kg = new THREE.BufferGeometry(); kg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(kp), 3));
    const keys = new THREE.Points(kg, new THREE.PointsMaterial({ color: KEY, size: 8 * px(), sizeAttenuation: false, depthTest: false }));
    for (const o of [line, dots, keys]) { o.renderOrder = 997; o.frustumCulled = false; o.userData.editorOnly = true; root.add(o); }
    return { line, dots, keys, times, n };
  }
  function colorTrail(tr, t) { const col = tr.line.geometry.attributes.color; for (let i = 0; i < tr.n; i++) { const c = tr.times[i] <= t + 1e-6 ? PAST : NEXT; col.setXYZ(i, c.r, c.g, c.b); } col.needsUpdate = true; }

  /* ---------- Ghosts ---------- */
  function disposeGhost(g) { for (const s of g.slots) { root.remove(s.holder); s.obj.traverse((o) => { if (o.isMesh && !o.userData.shared) o.geometry?.dispose?.(); }); s.mat.dispose(); } }
  /** When ghosts are drawn: so many frames apart before and after the playhead, or at the object's keys. */
  function ghostTimes(rec, t) {
    const f = fps(), out = [];
    if (opts.mode === 'keys') { const ts = [...new Set(Object.values(rec.keys || {}).flat().map((k) => +k.t.toFixed(4)))].sort((a, b) => a - b); for (const tt of ts) if (Math.abs(tt - t) > 0.5 / f) out.push({ t: tt, side: tt < t ? -1 : 1, d: 1 }); return out.slice(0, MAX_GHOSTS); }
    for (let k = opts.before; k >= 1; k--) { const tt = t - (k * opts.step) / f; if (tt >= -1e-6) out.push({ t: tt, side: -1, d: k / Math.max(1, opts.before) }); }
    for (let k = 1; k <= opts.after; k++) out.push({ t: t + (k * opts.step) / f, side: 1, d: k / Math.max(1, opts.after) });
    return out.slice(0, MAX_GHOSTS);
  }
  const ghostMat = () => new THREE.MeshBasicMaterial({ color: NEXT, transparent: true, opacity: 0.3, depthWrite: false });
  function dress(obj, mat) { obj.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) { o.material = mat; o.castShadow = o.receiveShadow = false; o.userData.editorOnly = true; } else if (o.isLine || o.isPoints || o.isLight || o.isSprite) o.visible = false; }); }
  function makeSlot(rec) {
    const mat = ghostMat(); let obj;
    try { obj = buildObject(rec, { getAssetURL: vp.opts.getAssetURL, onAsync: () => { dress(obj, mat); vp.request(); } }); } catch { obj = new THREE.Group(); }
    dress(obj, mat); const holder = new THREE.Group(); holder.matrixAutoUpdate = false; holder.add(obj); holder.userData.editorOnly = true; root.add(holder);
    return { holder, obj, mat };
  }
  function poseGhosts(rec, g, t) {
    const when = ghostTimes(rec, t); const grec = { ...rec, keys: Object.fromEntries(Object.entries(rec.keys || {}).filter(([ch]) => TRANSFORM_KEYS.includes(ch))) };
    while (g.slots.length < when.length) g.slots.push(makeSlot(rec));
    g.slots.forEach((s, i) => {
      const w = when[i]; s.holder.visible = !!w; if (!w) return;
      chainMatrix(rec, w.t, s.holder.matrix, false); s.holder.matrixWorldNeedsUpdate = true;
      poseAt(s.obj, grec, w.t, false); s.mat.color.copy(w.side < 0 ? PAST : NEXT); s.mat.opacity = 0.42 - 0.3 * Math.min(1, w.d);
    });
  }

  /* ---------- Keeping up ---------- */
  let lastT = 0;
  function refresh(t = vp.time || 0) {
    lastT = t; const list = targets();
    // trails
    const want = opts.trail ? list.slice(0, MAX_TRAILS) : []; const wantIds = new Set(want.map((r) => r.id));
    for (const [id, tr] of trails) if (!wantIds.has(id)) { disposeTrail(tr); trails.delete(id); }
    for (const rec of want) {
      const sig = chainSig(rec) + '|' + fps() + '|' + span(t).map((x) => x.toFixed(3)).join(',') + '|' + opts.span; let tr = trails.get(rec.id);
      if (!tr || tr.sig !== sig) { if (tr) disposeTrail(tr); tr = buildTrail(rec, t); tr.sig = sig; trails.set(rec.id, tr); }
      colorTrail(tr, t);
    }
    // ghosts
    const gwant = opts.ghosts ? list.filter((r) => GHOST_TYPES.has(r.type) && !r.skin && !r.shapes?.length).slice(0, MAX_GHOSTED) : []; // bending shapes can't be copied as they are at another time const gids = new Set(gwant.map((r) => r.id));
    for (const [id, g] of ghosts) if (!gids.has(id)) { disposeGhost(g); ghosts.delete(id); }
    for (const rec of gwant) {
      const sig = (vp.sigs.get(rec.id) || '') + '|' + opts.mode; let g = ghosts.get(rec.id);
      if (!g || g.sig !== sig) { if (g) disposeGhost(g); g = { sig, slots: [] }; ghosts.set(rec.id, g); }
      poseGhosts(rec, g, t);
    }
    root.visible = trails.size > 0 || ghosts.size > 0; vp.request();
  }
  return {
    root,
    get options() { return { ...opts }; },
    /** Change what is shown: { trail, ghosts, before, after, step, mode ('frames' | 'keys'), span ('play' | 'near'), near }. */
    set(patch = {}) { for (const k of Object.keys(VIZ_DEFAULTS)) if (patch[k] !== undefined) opts[k] = patch[k]; opts.before = Math.max(0, Math.min(10, Math.round(opts.before))); opts.after = Math.max(0, Math.min(10, Math.round(opts.after))); opts.step = Math.max(1, Math.min(60, Math.round(opts.step))); opts.near = Math.max(2, Math.min(600, Math.round(opts.near))); for (const g of ghosts.values()) { disposeGhost(g); } ghosts.clear(); refresh(); },
    refresh: () => refresh(lastT),
    /** The playhead moved. While playing, trails only recolor (their shape cannot change). */
    onTime(t, playing) {
      if (!trails.size && !ghosts.size && !opts.trail && !opts.ghosts) return;
      if (playing) { lastT = t; for (const tr of trails.values()) colorTrail(tr, t); if (opts.span === 'near') refresh(t); else for (const rec of targets()) { const g = ghosts.get(rec.id); if (g) poseGhosts(rec, g, t); } return; }
      refresh(t);
    },
    /** For tests: the trail points of an object, and how many ghosts are showing. */
    trailOf(id) { const tr = trails.get(id); if (!tr) return null; const p = tr.line.geometry.attributes.position; return { points: tr.n, keys: tr.keys.geometry.attributes.position.count, first: [p.getX(0), p.getY(0), p.getZ(0)], last: [p.getX(tr.n - 1), p.getY(tr.n - 1), p.getZ(tr.n - 1)] }; },
    ghostsOf(id) { const g = ghosts.get(id); return g ? g.slots.filter((s) => s.holder.visible).map((s) => { const v = new THREE.Vector3(); s.obj.updateWorldMatrix(true, false); s.obj.getWorldPosition(v); return { pos: [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)], opacity: +s.mat.opacity.toFixed(2), past: s.mat.color.equals(PAST) }; }) : []; },
    dispose() { for (const tr of trails.values()) disposeTrail(tr); for (const g of ghosts.values()) disposeGhost(g); trails.clear(); ghosts.clear(); vp.helpers.remove(root); },
  };
}
