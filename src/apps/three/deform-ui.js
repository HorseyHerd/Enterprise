// Enterprise 3D: deformers. A lattice is a cage of points around a shape: move the points and the shape bends smoothly
// with them (Deform ▸ Edit lattice points, or Edit points on the lattice in Attributes ▸ Modifiers). Shapes can follow a
// curve, and follow it again whenever it changes. Flare, squash and stretch and wave join bend, twist and taper.
// A deformer can become a blend shape, whose amount can be keyed to animate it.
// Deformers are modifiers, so they work everywhere a shape goes: renders, exports, games, skinned shapes.
import * as THREE from 'three';
import { h, injectCSS, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, num, select, toggle, toast } from '../../core/ui.js';
import { MODIFIERS, applyModifiers, latticeDiv, latticeRest, latticeWeights, latticeBox, bounds } from './mesh.js';
import { baseMesh, activeModifiers, meshGeometry, recordMatrix } from './build.js';
import { sampleCurve, resample } from './curves.js';
import * as R from './rig.js';
import * as A from './anim.js';

const r4 = (v) => Math.round(v * 10000) / 10000;
const rid = () => Math.random().toString(36).slice(2, 9);
const AXES = ['x', 'y', 'z'];
export const DEFORMERS = ['bend', 'twist', 'taper', 'flare', 'squash', 'wave'];
let dotTex = null;
function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(16, 16, 12, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#15171c'; g.lineWidth = 3; g.stroke();
  return (dotTex = new THREE.CanvasTexture(c));
}
injectCSS('deform-ui', `
.lt-bar .em-title { display: inline-flex; align-items: center; gap: 5px; }
.lt-bar .lt-n { font-size: 12px; color: var(--text-3); margin: 0 4px; font-variant-numeric: tabular-nums; }
.lt-rect { position: absolute; border: 1px dashed var(--accent); background: rgba(var(--accent-rgb), 0.1); pointer-events: none; z-index: 6; }
.lt-div { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-2); flex-wrap: wrap; }
.lt-div label { display: inline-flex; align-items: center; gap: 4px; }
.dm-extra { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; }
`);

export function createDeformers(E) {
  const vp = E.vp; const canvas = vp.renderer.domElement;
  const isMesh = (r) => r?.type === 'mesh';
  const meshesSel = () => E.selOrder().map((x) => E.rec(x)).filter(isMesh);
  const report = (res, ok) => { if (res?.error) toast(res.error, { kind: 'warn', ms: 4500 }); else if (ok && res?.ok) toast(typeof ok === 'function' ? ok(res) : ok); return res; };
  /** A shape's longest and thinnest sides (in its own space). */
  function sidesOf(r) { const b = bounds(baseMesh(r.geometry || {})); const o = [0, 1, 2].sort((i, j) => b.size[j] - b.size[i]); return { long: AXES[o[0]], thin: AXES[o[2]] }; }
  /** The shape as it is just before one of its modifiers (or after all of them). */
  function stackBefore(r, mid) { const mods = activeModifiers(r); let i = mid ? mods.findIndex((m) => m.id === mid) : -1; if (i < 0) i = mods.length; return applyModifiers(baseMesh(r.geometry || {}), mods.slice(0, i)); }
  const roundBox = (b) => ({ min: b.min.map(r4), max: b.max.map(r4) });

  /* ============================== Adding deformers ============================== */
  function addDeformer(type, ids) {
    const def = MODIFIERS[type]; if (!def || !DEFORMERS.includes(type)) return { error: 'Unknown deformer: ' + type };
    const list = ids ? ids.map((x) => E.rec(x)).filter(isMesh) : meshesSel(); if (!list.length) return { error: 'Select one or more shapes first.' };
    E.edit('Add ' + def.label, () => {
      for (const r of list) {
        const { long, thin } = sidesOf(r); const m = { id: rid(), type, ...JSON.parse(JSON.stringify(def.params)) };
        if (type !== 'squash' && 'axis' in m) m.axis = long; // bend, twist, taper and flare run along the shape's length; squash stays upright
        if (type === 'wave') m.up = thin !== long ? thin : long === 'y' ? 'z' : 'y';
        r.modifiers = [...(r.modifiers || []), m];
      }
    });
    E.showDock?.('attributes');
    return { ok: true, shapes: list.map((r) => r.name), type };
  }
  function addLattice(ids, { div = [3, 3, 3], edit = true } = {}) {
    const list = ids ? ids.map((x) => E.rec(x)).filter(isMesh) : meshesSel(); if (!list.length) return { error: 'Select a shape first: the lattice goes around it.' };
    const made = [];
    E.edit('Add lattice', () => { for (const r of list) { const m = { id: rid(), type: 'lattice', div: latticeDiv(div), box: roundBox(latticeBox(stackBefore(r, null))) }; r.modifiers = [...(r.modifiers || []), m]; made.push([r.id, m.id]); } });
    if (edit && made.length === 1) enter(made[0][0], made[0][1]);
    return { ok: true, shapes: list.map((r) => r.name), div: latticeDiv(div) };
  }
  /** The selected shapes bend along the curve selected with them (one curve; a shape follows one curve at a time). */
  function followCurve(ids = E.selOrder(), { axis = null, fit = true } = {}) {
    const recs = ids.map((x) => E.rec(x)).filter(Boolean); const curve = [...recs].reverse().find((r) => r.type === 'curve'); const shapes = recs.filter(isMesh);
    if (!curve || !shapes.length) return { error: 'Select the shapes, then Shift+click the curve they should follow.' };
    E.edit('Follow a curve', () => {
      for (const r of shapes) r.modifiers = [...(r.modifiers || []).filter((m) => m?.type !== 'path'), { id: rid(), type: 'path', curve: curve.id, axis: axis || sidesOf(r).long, fit: fit !== false, offset: 0, twist: 0 }];
    });
    E.showDock?.('attributes');
    return { ok: true, curve: curve.name, shapes: shapes.map((r) => r.name) };
  }
  /** Shapes that follow a curve read it again, in their own space (called after every change). Returns [shape, geometry, modifiers before]. */
  function syncPaths() {
    const doc = E.doc; if (!doc) return []; const list = doc.objects.filter((r) => isMesh(r) && r.modifiers?.some((m) => m?.type === 'path' && m.curve)); if (!list.length) return [];
    const byId = new Map(doc.objects.map((r) => [r.id, r])); const changed = []; const v = new THREE.Vector3();
    for (const r of list) {
      let inv = null, mods = null;
      r.modifiers.forEach((m, i) => {
        if (m?.type !== 'path' || !m.curve) return; const c = byId.get(m.curve); if (c?.type !== 'curve' || !(c.curve?.points?.length >= 2)) return; // a deleted curve: the shape stays as it was
        inv ||= recordMatrix(r, byId).clone().invert(); const M = inv.clone().multiply(recordMatrix(c, byId));
        const closed = !!c.curve.closed && c.curve.points.length >= 3; const dense = sampleCurve(c.curve, 16);
        const pts = resample(dense, closed, Math.max(32, Math.min(256, dense.length * 2))).map((p) => v.fromArray(p).applyMatrix4(M).toArray().map(r4));
        const next = { pts, closed }; if (JSON.stringify(next) === JSON.stringify(m.path)) return;
        (mods ||= r.modifiers.slice())[i] = { ...m, path: next };
      });
      if (mods) { changed.push([r, r.geometry, r.modifiers]); r.modifiers = mods; }
    }
    return changed;
  }
  /** Copies made together keep following their own copies of curves. */
  function remapRefs(copies, map) { for (const r of copies) if (r.modifiers?.some((m) => m?.type === 'path' && map.has(m.curve))) r.modifiers = r.modifiers.map((m) => (m?.type === 'path' && map.has(m.curve) ? { ...m, curve: map.get(m.curve) } : m)); }

  /* ---------- A deformer as a blend shape (so its amount can be keyed) ---------- */
  function bakeable(r) { const mods = isMesh(r) && r.geometry?.kind !== 'csg' ? activeModifiers(r) : []; return mods.length && R.KEEPS_POINTS.has(mods[0].type) ? mods[0] : null; }
  function bakeToShape(objId, name) {
    const r = E.rec(objId); if (!isMesh(r)) return { error: 'Select a shape with a deformer first.' };
    const m = bakeable(r); if (!m) return { error: 'The deformer must be the first modifier of the shape (lattice, bend, twist, taper, flare, squash and stretch, wave or follow a curve). Move it to the top in Attributes ▸ Modifiers.' };
    const skipped = R.skippedModifiers(activeModifiers(r)); if (skipped.length) return { error: `${r.name} has changes a blend shape can’t keep (${skipped.map((x) => MODIFIERS[x.type]?.label || x.type).join(', ')}). Apply them first (✓ in Attributes ▸ Modifiers).` };
    const base = baseMesh(r.geometry || {}); const after = applyModifiers(base, [m]); if (after.v.length !== base.v.length) return { error: 'This deformer changed the number of points, so it can’t be a blend shape.' };
    const label = name || MODIFIERS[m.type].label; const have = new Set((r.shapes || []).map((s) => s.name)); let nm = label; for (let k = 2; have.has(nm); k++) nm = `${label} ${k}`;
    const d = new Float32Array(base.v.length * 3); base.v.forEach((p, i) => { const q = after.v[i]; d[i * 3] = q[0] - p[0]; d[i * 3 + 1] = q[1] - p[1]; d[i * 3 + 2] = q[2] - p[2]; });
    E.edit('Deformer to blend shape', () => {
      if (r.geometry?.kind !== 'mesh') r.geometry = meshGeometry(base, {});
      r.shapes = [...(r.shapes || []), { name: nm, d: R.encodeDeltas(d), rev: rid() }];
      r.modifiers = r.modifiers.filter((x) => x !== m); if (!r.modifiers.length) delete r.modifiers;
      A.CHANNELS['shape:' + nm].set(r, 1);
    });
    return { ok: true, shape: nm };
  }

  /* ============================== Editing a lattice ============================== */
  let id = null, mid = null, sel = new Set(), drag = null, barEl = null, L = null; // L = { div, box, rest: [[x, y, z]], off: Float64Array } in the shape's own space
  const opt = { mirror: false };
  const ov = new THREE.Group(); ov.name = '__lattice'; ov.matrixAutoUpdate = false;
  const cageMat = new THREE.LineBasicMaterial({ color: 0xb48cff, depthTest: false, transparent: true, opacity: 0.85 });
  const ptMat = new THREE.PointsMaterial({ size: 10, sizeAttenuation: false, color: 0xe6dcff, depthTest: false, transparent: true, alphaTest: 0.4 });
  const selMat = new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, color: 0xffa03a, depthTest: false, transparent: true, alphaTest: 0.4 });
  const cage = new THREE.LineSegments(new THREE.BufferGeometry(), cageMat); cage.renderOrder = 30; cage.frustumCulled = false;
  const dots = new THREE.Points(new THREE.BufferGeometry(), ptMat); dots.renderOrder = 31; dots.frustumCulled = false;
  const selDots = new THREE.Points(new THREE.BufferGeometry(), selMat); selDots.renderOrder = 32; selDots.frustumCulled = false;
  ov.add(cage, dots, selDots);
  const setGeo = (o, flat) => { o.geometry.dispose(); o.geometry = new THREE.BufferGeometry(); if (flat.length) o.geometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3)); o.visible = flat.length > 0; };
  const rec = () => (id ? E.rec(id) : null);
  const modRec = () => rec()?.modifiers?.find((m) => m?.id === mid) || null;
  const worldMatrix = () => { const o = vp.objects.get(id); o?.updateWorldMatrix(true, false); return o ? o.matrixWorld.clone() : new THREE.Matrix4(); };
  const ix = (i, j, k) => (i * L.div[1] + j) * L.div[2] + k;
  const posOf = (n) => [L.rest[n][0] + L.off[n * 3], L.rest[n][1] + L.off[n * 3 + 1], L.rest[n][2] + L.off[n * 3 + 2]];
  const allPoints = () => new Set(L.rest.map((_, n) => n));
  function restPoints(div, box) {
    const ru = latticeRest(div[0]), rv = latticeRest(div[1]), rw = latticeRest(div[2]); const out = []; const at = (a, t) => box.min[a] + (box.max[a] - box.min[a]) * t;
    for (let i = 0; i < div[0]; i++) for (let j = 0; j < div[1]; j++) for (let k = 0; k < div[2]; k++) out.push([at(0, ru[i]), at(1, rv[j]), at(2, rw[k])]);
    return out;
  }
  function load() {
    const r = rec(), m = modRec(); if (!r || !m) return false;
    const div = latticeDiv(m.div); const box = m.box || roundBox(latticeBox(stackBefore(r, mid))); const rest = restPoints(div, box);
    const off = new Float64Array(rest.length * 3); if (Array.isArray(m.pts) && m.pts.length === off.length) off.set(m.pts.map((x) => +x || 0));
    L = { div, box, rest, off }; return true;
  }
  function paint() {
    if (!L) return; const [nu, nv, nw] = L.div; const P = L.rest.map((_, n) => posOf(n)); const seg = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (let k = 0; k < nw; k++) {
      const a = P[ix(i, j, k)]; if (i + 1 < nu) seg.push(...a, ...P[ix(i + 1, j, k)]); if (j + 1 < nv) seg.push(...a, ...P[ix(i, j + 1, k)]); if (k + 1 < nw) seg.push(...a, ...P[ix(i, j, k + 1)]);
    }
    ptMat.map = selMat.map = dotTexture(); setGeo(cage, seg); setGeo(dots, P.flat()); setGeo(selDots, [...sel].filter((n) => P[n]).flatMap((n) => P[n]));
    ov.matrix.copy(worldMatrix()); ov.matrixWorldNeedsUpdate = true; vp.request();
  }
  const packed = () => (L.off.some((x) => Math.abs(x) > 1e-6) ? Array.from(L.off, r4) : undefined);
  function save(label) { const r = rec(); if (!r || !L) return; const pts = packed(); E.edit(label, () => { r.modifiers = r.modifiers.map((m) => { if (m?.id !== mid) return m; const n = { ...m, div: L.div.slice(), box: L.box }; if (pts) n.pts = pts; else delete n.pts; return n; }); }, { soft: true }); }
  let livePending = false;
  function live() { // the shape bends while the points move, without an undo step for every frame
    if (livePending) return; livePending = true;
    requestAnimationFrame(() => { livePending = false; const r = rec(); if (!r || !drag) return; const saved = r.modifiers; r.modifiers = saved.map((m) => (m?.id === mid ? { ...m, div: L.div, box: L.box, pts: Array.from(L.off) } : m)); vp.sync(E.doc); r.modifiers = saved; });
  }
  function setSel(s) { sel = s; paint(); placePivot(); E.refreshPanel(); }

  /* ---------- Moving points with the arrows ---------- */
  const pivot = new THREE.Object3D(); pivot.name = '__lattice_pivot';
  function placePivot() {
    if (drag) return; if (!id || !sel.size) { if (vp.gizmo.object === pivot) vp.gizmo.detach(); return; }
    const wm = worldMatrix(); const c = new THREE.Vector3(); for (const n of sel) c.add(new THREE.Vector3(...posOf(n)).applyMatrix4(wm)); c.divideScalar(sel.size);
    if (!pivot.parent) vp.helpers.add(pivot); pivot.position.copy(c); pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    if (vp.gizmo.object !== pivot) vp.gizmo.attach(pivot); vp.request();
  }
  function onDragChange(ev) {
    if (vp.gizmo.object !== pivot || !L) return;
    if (ev.value) { const wm = worldMatrix(); drag = { start: Float64Array.from(L.off), wm, inv: wm.clone().invert(), P0: pivot.matrixWorld.clone() }; }
    else if (drag) { const moved = drag.start.some((x, i) => x !== L.off[i]); drag = null; if (moved) save('Move lattice points'); placePivot(); E.refreshPanel(); }
  }
  function onObjChange() {
    if (!drag || vp.gizmo.object !== pivot) return;
    const D = pivot.matrixWorld.clone().multiply(drag.P0.clone().invert()); const M = drag.inv.clone().multiply(D).multiply(drag.wm); const v = new THREE.Vector3();
    for (const n of sel) { const r0 = L.rest[n]; v.set(r0[0] + drag.start[n * 3], r0[1] + drag.start[n * 3 + 1], r0[2] + drag.start[n * 3 + 2]).applyMatrix4(M); L.off[n * 3] = v.x - r0[0]; L.off[n * 3 + 1] = v.y - r0[1]; L.off[n * 3 + 2] = v.z - r0[2]; }
    if (opt.mirror) mirrorSel();
    paint(); live();
  }
  /** Mirror: the point across the middle (left and right) moves the other way. With both selected, the left one leads. */
  function mirrorSel() {
    const [nu, nv, nw] = L.div; const slab = nv * nw; const cx = (L.box.min[0] + L.box.max[0]) / 2;
    const twin = (n) => { const i = Math.floor(n / slab); return (nu - 1 - i) * slab + (n % slab); };
    const copy = (from, to) => { const p = posOf(from); L.off[to * 3] = 2 * cx - p[0] - L.rest[to][0]; L.off[to * 3 + 1] = p[1] - L.rest[to][1]; L.off[to * 3 + 2] = p[2] - L.rest[to][2]; };
    for (const n of sel) {
      const m = twin(n); if (m === n) { L.off[n * 3] = cx - L.rest[n][0]; continue; } // the middle stays in the middle
      if (!sel.has(m)) copy(n, m); else if (Math.floor(n / slab) > Math.floor(m / slab)) copy(m, n);
    }
  }
  function resetPoints(list) { if (!L || !list.length) return; for (const n of list) L.off.fill(0, n * 3, n * 3 + 3); save('Reset lattice points'); paint(); placePivot(); E.refreshPanel(); }
  /** The best new points along one side for a bend made with the old ones (least squares; exact when the new side can hold it, as with more points). */
  function transfer(nOld, nNew) {
    if (nOld === nNew) return Array.from({ length: nNew }, (_, i) => Array.from({ length: nOld }, (_, j) => (i === j ? 1 : 0)));
    const N = Array.from({ length: nNew }, () => new Float64Array(nNew)), Rm = Array.from({ length: nNew }, () => new Float64Array(nOld));
    for (let s = 0; s <= 96; s++) { const t = s / 96, bn = latticeWeights(nNew, t), bo = latticeWeights(nOld, t); for (let i = 0; i < nNew; i++) { if (!bn[i]) continue; for (let j = 0; j < nNew; j++) N[i][j] += bn[i] * bn[j]; for (let j = 0; j < nOld; j++) Rm[i][j] += bn[i] * bo[j]; } }
    for (let c = 0; c < nNew; c++) { // solve N · T = R (Gauss-Jordan; N is small and well behaved)
      let p = c; for (let r = c + 1; r < nNew; r++) if (Math.abs(N[r][c]) > Math.abs(N[p][c])) p = r; [N[c], N[p]] = [N[p], N[c]]; [Rm[c], Rm[p]] = [Rm[p], Rm[c]];
      const d = N[c][c] || 1e-12; for (let j = 0; j < nNew; j++) N[c][j] /= d; for (let j = 0; j < nOld; j++) Rm[c][j] /= d;
      for (let r = 0; r < nNew; r++) { if (r === c || !N[r][c]) continue; const f = N[r][c]; for (let j = 0; j < nNew; j++) N[r][j] -= f * N[c][j]; for (let j = 0; j < nOld; j++) Rm[r][j] -= f * Rm[c][j]; }
    }
    return Rm.map((row) => Array.from(row));
  }
  function setDiv(nd) {
    if (!L) return; nd = latticeDiv(nd); if (nd.every((x, i) => x === L.div[i])) return;
    const [ou, ov2, ow] = L.div, [nu, nv, nw] = nd; const Tu = transfer(ou, nu), Tv = transfer(ov2, nv), Tw = transfer(ow, nw); const off = new Float64Array(nu * nv * nw * 3); // the bend so far, carried to the new points
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) for (let k = 0; k < nw; k++) {
      const o = ((i * nv + j) * nw + k) * 3;
      for (let a = 0; a < ou; a++) { const wa = Tu[i][a]; if (!wa) continue; for (let b = 0; b < ov2; b++) { const wb = wa * Tv[j][b]; if (!wb) continue; for (let c = 0; c < ow; c++) { const w = wb * Tw[k][c]; if (!w) continue; const q = ((a * ov2 + b) * ow + c) * 3; off[o] += w * L.off[q]; off[o + 1] += w * L.off[q + 1]; off[o + 2] += w * L.off[q + 2]; } } }
    }
    L = { div: nd, box: L.box, rest: restPoints(nd, L.box), off }; sel = new Set(); save('Lattice points'); paint(); placePivot(); bar(); E.refreshPanel();
  }
  function fitAgain() { const r = rec(); if (!r || !L) return; const box = roundBox(latticeBox(stackBefore(r, mid))); L = { div: L.div, box, rest: restPoints(L.div, box), off: new Float64Array(L.rest.length * 3) }; sel = new Set(); save('Fit lattice to the shape'); paint(); placePivot(); E.refreshPanel(); }

  /* ---------- Entering and leaving ---------- */
  function enter(objId, modId) {
    const r = E.rec(objId); const lat = (m) => m?.type === 'lattice';
    const m = modId ? r?.modifiers?.find((x) => x?.id === modId) : r?.modifiers?.find((x) => lat(x) && x.enabled !== false) || r?.modifiers?.find(lat);
    if (!isMesh(r) || !lat(m)) { toast('This shape has no lattice. Add one with Deform ▸ Lattice.', { kind: 'warn' }); return false; }
    if (E.tool && E.tool !== api) E.tool.exit(); else if (id) exit();
    let lid = m.id; if (!lid) { lid = rid(); E.edit('Lattice', () => { r.modifiers = r.modifiers.map((x) => (x === m ? { ...x, id: lid } : x)); }, { soft: true, noUndo: true }); }
    id = objId; mid = lid; sel = new Set(); drag = null;
    if (!load()) { id = mid = null; return false; }
    if (m.enabled === false) toast('This lattice is turned off. Turn it on in Attributes ▸ Modifiers to see the shape bend.', { ms: 3500 });
    vp.helpers.add(ov); E.setTool(api); vp.tool = tool; vp.select(null); vp.gizmo.detach();
    vp.gizmo.addEventListener('dragging-changed', onDragChange); vp.gizmo.addEventListener('objectChange', onObjChange);
    paint(); bar(); E.hint('Click lattice points to select them · drag across the view for several · Shift adds · move, turn or scale them with the arrows · Tab when done'); E.refreshPanel();
    return true;
  }
  function exit() {
    if (!id) return; vp.gizmo.removeEventListener('dragging-changed', onDragChange); vp.gizmo.removeEventListener('objectChange', onObjChange); if (vp.gizmo.object === pivot) vp.gizmo.detach();
    const was = id; id = mid = null; sel = new Set(); drag = null; L = null;
    vp.helpers.remove(ov); pivot.parent?.remove(pivot); barEl?.remove(); barEl = null; canvas.style.cursor = ''; vp.tool = null; E.setTool(null); E.hint(null); E.select(was); vp.request();
  }
  function refresh() { // after undo or redo: read the lattice again
    if (!id) return; if (!modRec()) { exit(); return; } load(); sel = new Set([...sel].filter((n) => n < L.rest.length)); paint(); placePivot(); bar();
  }

  /* ---------- Pointer and keys ---------- */
  function screenOf(p, m) { const v = new THREE.Vector3(...p).applyMatrix4(m).project(vp.camera); const r = canvas.getBoundingClientRect(); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height, v.z]; }
  function nearPoint(e, px = 12) { if (!L) return -1; const wm = worldMatrix(); let best = -1, bd = px; for (let n = 0; n < L.rest.length; n++) { const [x, y, z] = screenOf(posOf(n), wm); if (z > 1) continue; const d = Math.hypot(x - e.clientX, y - e.clientY); if (d < bd) { bd = d; best = n; } } return best; }
  function boxSelect(e, add) { // drag across the view: every point inside the rectangle
    const box = vp.container.getBoundingClientRect(); const x0 = e.clientX, y0 = e.clientY; const el = h('div.lt-rect'); let moved = false; vp.container.append(el);
    const move = (ev) => { const w = Math.abs(ev.clientX - x0), hh = Math.abs(ev.clientY - y0); moved ||= w + hh > 4; Object.assign(el.style, { left: Math.min(x0, ev.clientX) - box.left + 'px', top: Math.min(y0, ev.clientY) - box.top + 'px', width: w + 'px', height: hh + 'px' }); };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); el.remove(); if (!L) return;
      if (!moved) { if (!add) setSel(new Set()); return; }
      const xa = Math.min(x0, ev.clientX), xb = Math.max(x0, ev.clientX), ya = Math.min(y0, ev.clientY), yb = Math.max(y0, ev.clientY); const wm = worldMatrix(); const s = add ? new Set(sel) : new Set();
      for (let n = 0; n < L.rest.length; n++) { const [x, y, z] = screenOf(posOf(n), wm); if (z <= 1 && x >= xa && x <= xb && y >= ya && y <= yb) { if (add && mod(ev)) s.delete(n); else s.add(n); } }
      setSel(s);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  const tool = {
    ownsGizmo: true,
    capture(e) {
      if (!id || e.button !== 0 || e.altKey) return false; if (vp.gizmo.axis && vp.gizmo.object === pivot) return false;
      const n = nearPoint(e); const add = e.shiftKey || mod(e);
      if (n >= 0) { const s = add ? new Set(sel) : new Set(); if (add && s.has(n)) s.delete(n); else s.add(n); setSel(s); return true; }
      boxSelect(e, add); return true;
    },
    dbl() {},
    context() { exit(); },
    hover(e) { if (id) canvas.style.cursor = nearPoint(e) >= 0 ? 'pointer' : ''; },
    tick() { if (!id) return false; const m = worldMatrix(); if (ov.matrix.equals(m)) return false; ov.matrix.copy(m); ov.matrixWorldNeedsUpdate = true; return true; },
  };
  function key(e) {
    if (!id) return false; const k = e.key;
    if (k === 'Escape' || k === 'Tab' || k === 'Enter') { e.preventDefault(); exit(); return true; }
    if ((k === 'a' || k === 'A') && mod(e)) { e.preventDefault(); setSel(allPoints()); return true; }
    if ((k === 'Delete' || k === 'Backspace') && sel.size) { e.preventDefault(); resetPoints([...sel]); return true; }
    return false;
  }

  /* ---------- Panels ---------- */
  function bar() {
    if (!id || !L) return; const old = barEl;
    barEl = h('div.em-bar.lt-bar', h('span.em-title', icon('grid-3x3', 14), h('span', 'Lattice')), h('span.lt-n', L.div.join(' × ')),
      toggle({ value: opt.mirror, label: 'Mirror', title: 'Left and right sides move together', onChange: (v) => { opt.mirror = v; E.refreshPanel(); } }),
      button({ icon: 'undo-2', label: 'Reset', size: 'sm', variant: 'ghost', title: 'Put every point back where it started', onClick: () => resetPoints(L.rest.map((_, n) => n)) }),
      h('div.sep'), button({ icon: 'check', label: 'Done', size: 'sm', variant: 'primary', title: 'Finish (Tab)', onClick: exit }));
    if (old) old.replaceWith(barEl); else vp.container.append(barEl);
  }
  function inspector() {
    if (!id || !L) return [];
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', h('span.grow', h('span.row', icon('grid-3x3', 14), ' ' + title))), ...kids.filter(Boolean));
    return [sec('Lattice',
      h('div.small.muted', `${rec()?.name || 'Shape'} · ${L.div.join(' × ')} points · ${sel.size ? sel.size + ' selected' : 'none selected'}`),
      h('div.small', 'Click points to select them (Shift adds; drag across the view for several), then move, turn or scale them with the arrows. The shape bends smoothly with the cage.'),
      h('div.lt-div', h('span', 'Points'), ...['Across', 'Up', 'Deep'].map((a, i) => h('label', a, num({ value: L.div[i], min: 2, max: 10, step: 1, width: 48, onChange: (v) => { const d = L.div.slice(); d[i] = v; setDiv(d); } })))),
      h('label.row.small', toggle({ value: opt.mirror, onChange: (v) => { opt.mirror = v; bar(); } }), 'Mirror: left and right sides move together'),
      h('div.row.wrap', button({ label: 'Select all', icon: 'check', size: 'sm', onClick: () => setSel(allPoints()) }),
        button({ label: 'Reset selected', icon: 'rotate-ccw', size: 'sm', disabled: !sel.size, onClick: () => resetPoints([...sel]) }),
        button({ label: 'Reset all', icon: 'undo-2', size: 'sm', onClick: () => resetPoints(L.rest.map((_, n) => n)) }),
        button({ label: 'Fit to the shape again', icon: 'scaling', size: 'sm', title: 'A new box around the shape as it is now (the points go back)', onClick: fitAgain })),
      h('div.row', button({ label: 'Done', icon: 'check', size: 'sm', variant: 'primary', onClick: exit })))];
  }
  /** Extra controls on a lattice or follow-a-curve card in Attributes ▸ Modifiers. */
  function modifierExtras(r, m, i, change) {
    if (m.type === 'lattice') {
      const moved = Array.isArray(m.pts) && m.pts.some((x) => x);
      return h('div.dm-extra', h('span.small.muted', `${latticeDiv(m.div).join(' × ')} points${moved ? '' : ' · not moved yet'}`),
        button({ icon: 'move-3d', label: 'Edit points', size: 'sm', onClick: () => enter(r.id, m.id) }),
        moved ? button({ icon: 'undo-2', label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => change('Reset lattice', (list) => { delete list[i].pts; }) }) : null);
    }
    if (m.type === 'path') {
      const curves = (E.doc?.objects || []).filter((o) => o.type === 'curve');
      return h('div.dm-extra', h('span.small.muted', 'Curve'), select({ options: [{ value: '', label: curves.length ? 'Pick a curve…' : 'No curves in the scene yet' }, ...curves.map((c) => ({ value: c.id, label: c.name || 'Curve' }))], value: m.curve || '', onChange: (v) => change('Follow a curve', (list) => { if (v) list[i].curve = v; else { delete list[i].curve; delete list[i].path; } }) }),
        m.curve && !m.path ? h('span.small.muted', 'Reading the curve…') : null);
    }
    return null;
  }

  /* ---------- Menus and shelf ---------- */
  function items() {
    const s = meshesSel(); const r = s[s.length - 1] || null; const lat = r?.modifiers?.find((m) => m?.type === 'lattice');
    return [{ header: 'Deformers' },
      { label: 'Lattice', icon: 'grid-3x3', hint: 'a cage of points', disabled: !s.length, onClick: () => report(addLattice()) },
      { label: 'Edit lattice points', icon: 'move-3d', disabled: !lat, onClick: () => enter(r.id, lat.id) },
      { label: 'Follow a curve', icon: 'route', hint: 'shapes, then the curve', onClick: () => report(followCurve(), (x) => `${x.shapes.join(', ')} ${x.shapes.length > 1 ? 'follow' : 'follows'} ${x.curve}. Change the curve and ${x.shapes.length > 1 ? 'they follow' : 'it follows'}.`) },
      '-',
      ...DEFORMERS.map((k) => ({ label: MODIFIERS[k].label, icon: MODIFIERS[k].icon, title: MODIFIERS[k].desc, disabled: !s.length, onClick: () => report(addDeformer(k), `${MODIFIERS[k].label} added. Change it in Attributes ▸ Modifiers.`) })),
      '-',
      { label: 'Turn the top deformer into a blend shape', icon: 'smile', hint: 'to key it', disabled: !bakeable(r), onClick: () => report(bakeToShape(r.id), (x) => `${x.shape} is a blend shape now: key its amount to animate it.`) }];
  }
  function shelf(item) {
    return [item('def.lattice', 'grid-3x3', 'Lattice: a cage of points around the selected shape that bends it smoothly', () => report(addLattice())),
      item('def.curve', 'route', 'Follow a curve: the selected shapes bend along the curve selected last', () => report(followCurve(), (x) => `${x.shapes.join(', ')} ${x.shapes.length > 1 ? 'follow' : 'follows'} ${x.curve}.`)),
      ...['flare', 'squash', 'wave'].map((k) => item('def.' + k, MODIFIERS[k].icon, `${MODIFIERS[k].label}: ${MODIFIERS[k].desc}`, () => report(addDeformer(k), `${MODIFIERS[k].label} added. Change it in Attributes ▸ Modifiers.`)))];
  }

  const api = {
    name: 'lattice', get active() { return !!id; }, get id() { return id; }, tool: 'lattice',
    enter, exit, key, refresh, inspector,
    get selected() { return [...sel]; }, select: (list) => { if (L) setSel(new Set(list.filter((n) => n >= 0 && n < L.rest.length))); },
    /** Move lattice points by an offset (in the shape's own space): for scripts, the assistant and tests. */
    movePoints(list, d) { if (!L) return false; for (const n of list) { if (n < 0 || n >= L.rest.length) continue; L.off[n * 3] += d[0]; L.off[n * 3 + 1] += d[1]; L.off[n * 3 + 2] += d[2]; } save('Move lattice points'); paint(); placePivot(); return true; },
    pointAt: (i, j, k) => (L ? ix(i, j, k) : -1), get div() { return L ? L.div.slice() : null; }, setDiv, resetPoints, fitAgain, get mirror() { return opt.mirror; }, set mirror(v) { opt.mirror = !!v; },
  };
  return { addDeformer, addLattice, followCurve, syncPaths, remapRefs, bakeable, bakeToShape, modifierExtras, items, shelf, lattice: api, enterLattice: enter };
}
