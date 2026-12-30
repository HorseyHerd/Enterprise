// Rigging for Enterprise 3D (and games made in Enterprise Engine): joints, controls, IK handles, skins, constraints,
// blend shapes and driven keys. Everything here works on scene records and the three.js objects built from them.
//
// Records (see build.js newRecord):
//   joint:   { type: 'joint', joint: { size } }: turns and moves like any object; joints parented to joints make bones.
//   control: { type: 'control', control: { shape, size, color } }: a handle animators grab (editor only, never rendered).
//   ik:      { type: 'ik', ik: { start, end, poleId, twist, on, orientEnd, endOff } }: its position is where the end joint reaches.
// On shapes:
//   rec.skin = { joints: [ids], si, sw, n, bind: { mesh: [16], joints: [[16], ...] }, rev }: si and sw (base64) hold four
//     joint numbers (bytes) and four weights (16-bit) for every point of the shape (n points when it was bound).
//   rec.shapes = [{ name, d, src, srev }]: blend shapes; d (base64 Float32) moves every point (x, y, z); src is the shape
//     it was made from, kept up to date while that shape exists. rec.shapeW = { name: weight } (keys: 'shape:name').
// On anything:
//   rec.cons = [{ type: 'point'|'orient'|'parent'|'scale'|'aim', targets: [{ id, w }], off, aim, up, upId }]
//   rec.drv = [{ ch, c, src: { id, ch, c }, keys: [[driver value, driven value], ...] }]
import * as THREE from 'three';
import { edgeMap, catmullClark, pointNormals, toGeometry, applyModifiers, toB64, fromB64, cloneMesh, neighbors } from './mesh.js';

export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;
export const MAX_INF = 4;
export const RIG_TYPES = new Set(['joint', 'control', 'ik']);
export const isRigHelper = (r) => RIG_TYPES.has(r?.type);

/* ============================== Skin weights ============================== */
/** The weights of a skin as typed arrays: idx (4 joint numbers per point) and w (4 weights per point). */
export function decodeSkin(skin, nv) {
  const idx = new Uint8Array(nv * 4), w = new Float32Array(nv * 4);
  try {
    if (skin?.si && skin?.sw) {
      const si = fromB64(skin.si), sb = fromB64(skin.sw); const sw = new Uint16Array(sb.buffer, sb.byteOffset, sb.byteLength >> 1);
      const n = Math.min(nv, Math.floor(si.length / 4), Math.floor(sw.length / 4));
      idx.set(si.subarray(0, n * 4)); for (let i = 0; i < n * 4; i++) w[i] = sw[i] / 65535;
      if (n < nv && n > 0) for (let i = n; i < nv; i++) { idx.set(idx.subarray((n - 1) * 4, n * 4), i * 4); w.set(w.subarray((n - 1) * 4, n * 4), i * 4); } // points added after binding: filled in by fillNewPoints when positions are known
      return { idx, w, n };
    }
  } catch { /* unreadable: no weights */ }
  for (let i = 0; i < nv; i++) w[i * 4] = 1;
  return { idx, w, n: 0 };
}
/** Store weights (typed arrays) in a skin record. */
export function encodeSkin(skin, idx, w) {
  const nv = idx.length / 4; const sw = new Uint16Array(nv * 4);
  for (let i = 0; i < nv; i++) { let s = 0; for (let k = 0; k < 4; k++) s += w[i * 4 + k]; s = s > 1e-9 ? 1 / s : 0; for (let k = 0; k < 4; k++) sw[i * 4 + k] = Math.round(Math.min(1, w[i * 4 + k] * s) * 65535); }
  skin.si = toB64(idx); skin.sw = toB64(new Uint8Array(sw.buffer)); skin.n = nv; skin.rev = Math.random().toString(36).slice(2, 9); return skin;
}
/** Points added after binding (an extrude, say) take the weights of the nearest point that was there. */
export function fillNewPoints(W, verts) {
  const n = W.n, nv = verts.length; if (!n || n >= nv) return W;
  for (let i = n; i < nv; i++) { let best = 0, bd = Infinity; const p = verts[i]; for (let j = 0; j < n; j++) { const q = verts[j]; const d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (d < bd) { bd = d; best = j; } } W.idx.set(W.idx.subarray(best * 4, best * 4 + 4), i * 4); W.w.set(W.w.subarray(best * 4, best * 4 + 4), i * 4); }
  return W;
}
/** Keep the four strongest influences of acc (joint -> weight) and write them, normalized, at point i. */
function putTop(acc, idx, w, i) {
  const top = [...acc].filter(([, v]) => v > 1e-6).sort((a, b) => b[1] - a[1]).slice(0, MAX_INF); let s = 0; for (const [, v] of top) s += v;
  for (let k = 0; k < 4; k++) { const e = top[k]; idx[i * 4 + k] = e ? e[0] : 0; w[i * 4 + k] = e && s > 0 ? e[1] / s : k === 0 && !top.length ? 1 : 0; }
}
/** Mix the weights of several points into point `to` of a new set (used when shapes are split). */
function mixInto(src, from, dst, to) {
  const acc = new Map(); const f = 1 / from.length;
  for (const i of from) for (let k = 0; k < 4; k++) { const v = src.w[i * 4 + k]; if (v > 0) { const j = src.idx[i * 4 + k]; acc.set(j, (acc.get(j) || 0) + v * f); } }
  putTop(acc, dst.idx, dst.w, to);
}
/** One level of smoothing (Catmull-Clark) with the weights carried along: points keep theirs, edge and face points mix. */
function subdivideOnce(m, W, smooth) {
  const em = edgeMap(m); const nv = m.v.length; const ek = [...em.keys()]; const n2 = nv + ek.length + m.f.length;
  const out = W ? { idx: new Uint8Array(n2 * 4), w: new Float32Array(n2 * 4) } : null;
  if (W) {
    out.idx.set(W.idx.subarray(0, nv * 4)); out.w.set(W.w.subarray(0, nv * 4));
    ek.forEach((k, i) => { const e = em.get(k); mixInto(W, [e.a, e.b], out, nv + i); });
    m.f.forEach((f, fi) => mixInto(W, f, out, nv + ek.length + fi));
  }
  return { m: catmullClark(m, 1, { smooth }), W: out };
}
// Modifiers that move points but keep them (a skinned or blend-shaped shape can use these after binding)
export const KEEPS_POINTS = new Set(['bend', 'twist', 'taper', 'displace', 'smooth', 'squash', 'flare', 'wave', 'lattice']);
/** Run a shape's modifiers with its weights carried along. Modifiers that make or join points are left out (a skin needs its points). */
export function runStack(base, mods, W = null, ctx = {}) {
  let m = base, w = W;
  for (const mod of mods || []) {
    if (KEEPS_POINTS.has(mod.type)) { m = applyModifiers(m, [mod], ctx); continue; }
    if (mod.type !== 'subdivide') continue;
    const levels = Math.max(0, Math.min(5, Math.round(mod.levels ?? 2))); let budget = m.f.length;
    for (let l = 0; l < levels && budget * 4 < 1200000; l++, budget *= 4) { const r = subdivideOnce(m, w, mod.smooth !== false); m = r.m; w = r.W; }
  }
  return { m: m === base ? cloneMesh(base) : m, W: w };
}
/** Which modifiers of a skinned shape are left out (they make or join points). */
export const skippedModifiers = (mods) => (mods || []).filter((x) => x && x.type !== 'subdivide' && !KEEPS_POINTS.has(x.type));

/* ============================== Geometry for skins and blend shapes ============================== */
/** Blend shape point moves from their stored text. */
export function decodeDeltas(d, nv) { const out = new Float32Array(nv * 3); if (!d) return out; try { const b = fromB64(d); const f = new Float32Array(b.buffer, b.byteOffset, b.byteLength >> 2); out.set(f.subarray(0, Math.min(f.length, nv * 3))); } catch { /* none */ } return out; }
export function encodeDeltas(f32) { return toB64(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength)); }
/**
 * Geometry for a shape with a skin and/or blend shapes: base mesh -> modifiers that keep points -> smoothing, with weights
 * and blend shapes carried along. Returns a BufferGeometry with skinIndex/skinWeight and morph targets (relative).
 */
export function rigGeometry(rec, base, mods, { shading = 'auto', angle = 35, ctx = {} } = {}) {
  const nv = base.v.length; const W = rec.skin ? fillNewPoints(decodeSkin(rec.skin, nv), base.v) : null;
  const { m, W: FW } = runStack(base, mods, W, ctx);
  const g = toGeometry(m, { shading, angle }); const vertOf = g.userData.vertOf; const n = vertOf.length;
  if (FW) {
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let k = 0; k < n; k++) { const v = vertOf[k]; for (let c = 0; c < 4; c++) { si[k * 4 + c] = FW.idx[v * 4 + c]; sw[k * 4 + c] = FW.w[v * 4 + c]; } }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  const targets = (rec.shapes || []).filter((s) => s?.name);
  if (targets.length) {
    const bn = pointNormals(m); const mp = [], mn = [];
    for (const t of targets) {
      const d = decodeDeltas(t.d, nv); const tb = { ...base, v: base.v.map((p, i) => [p[0] + d[i * 3], p[1] + d[i * 3 + 1], p[2] + d[i * 3 + 2]]) };
      const tm = runStack(tb, mods, null, ctx).m; const tn = pointNormals(tm);
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { const v = vertOf[k]; const a = m.v[v], b = tm.v[v] || a, na = bn[v], nb = tn[v] || na; for (let c = 0; c < 3; c++) { P[k * 3 + c] = b[c] - a[c]; N[k * 3 + c] = nb[c] - na[c]; } }
      const pa = new THREE.Float32BufferAttribute(P, 3); pa.name = t.name; mp.push(pa); const na = new THREE.Float32BufferAttribute(N, 3); na.name = t.name; mn.push(na);
    }
    g.morphAttributes.position = mp; g.morphAttributes.normal = mn; g.morphTargetsRelative = true;
  }
  g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
const IDENT = new THREE.Matrix4();
/** A skinned shape as built (before its joints are linked: it shows its bound pose until then). */
export function makeSkinned(geo, mat, rec) {
  const s = rec.skin; const J = s.joints || []; const bindJ = s.bind?.joints || [];
  const bones = J.map((id, i) => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; b.matrixWorldAutoUpdate = false; const inv = bindJ[i] ? new THREE.Matrix4().fromArray(bindJ[i]) : IDENT.clone(); b.matrixWorld.copy(inv).invert(); b.userData.placeholder = true; return b; });
  const inverses = J.map((id, i) => (bindJ[i] ? new THREE.Matrix4().fromArray(bindJ[i]) : new THREE.Matrix4()));
  const mesh = new THREE.SkinnedMesh(geo, mat); const skel = new THREE.Skeleton(bones.length ? bones : [new THREE.Bone()], bones.length ? inverses : [new THREE.Matrix4()]);
  mesh.bind(skel, s.bind?.mesh ? new THREE.Matrix4().fromArray(s.bind.mesh) : new THREE.Matrix4());
  mesh.frustumCulled = false; mesh.userData.skinJoints = J.slice(); mesh.userData.placeholders = bones; return mesh;
}
/** Point skinned shapes at the joint objects they follow (call after every object exists). */
export function linkSkins(objects) {
  for (const o of objects.values()) {
    const sk = o.isSkinnedMesh ? o : null; if (!sk?.userData.skinJoints) continue;
    sk.userData.skinJoints.forEach((id, i) => { const j = objects.get(id); sk.skeleton.bones[i] = j && j !== sk ? j : sk.userData.placeholders[i]; });
  }
}

/* ============================== Automatic weights ============================== */
/**
 * Weights for points (world positions) from bones. bones: [{ j: joint number, a: [x,y,z], b: [x,y,z] }] (a joint can have
 * several bones, one per child). Points take most from the nearest bones they face (a bone behind the surface counts less),
 * then the weights are smoothed along the shape so joints bend softly. Returns { idx, w }.
 */
export function autoWeights(points, normals, bones, adjacency, { falloff = 4, smooth = 3 } = {}) {
  const nv = points.length; const idx = new Uint8Array(nv * 4), w = new Float32Array(nv * 4);
  const A = bones.map((b) => new THREE.Vector3().fromArray(b.a)), B = bones.map((b) => new THREE.Vector3().fromArray(b.b));
  const lens = bones.map((b, i) => A[i].distanceTo(B[i])); const scale = Math.max(1e-3, Math.max(...lens, 0) * 0.5 || 0.1);
  const p = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), nrm = new THREE.Vector3(), d = new THREE.Vector3();
  const acc = new Map();
  for (let i = 0; i < nv; i++) {
    p.fromArray(points[i]); nrm.fromArray(normals[i] || [0, 0, 0]); acc.clear();
    for (let b = 0; b < bones.length; b++) {
      ab.subVectors(B[b], A[b]); const L2 = ab.lengthSq(); let t = L2 > 1e-12 ? d.subVectors(p, A[b]).dot(ab) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      c.copy(A[b]).addScaledVector(ab, t); d.subVectors(p, c); const dist = d.length() / scale;
      const facing = dist > 1e-6 && nrm.lengthSq() > 0 ? Math.max(0, d.dot(nrm) / (d.length() * nrm.length())) : 1; // the bone is behind this side of the surface
      const v = (0.04 + 0.96 * facing) / (dist ** falloff + 1e-4); const j = bones[b].j; if (v > (acc.get(j) || 0)) acc.set(j, v);
    }
    putTop(acc, idx, w, i);
  }
  return smoothWeights({ idx, w }, adjacency, smooth);
}
/** Smooth weights along the shape (each pass mixes every point with its neighbours), keeping four influences. */
export function smoothWeights(W, adjacency, passes = 2, amount = 0.5, only = null) {
  const nv = W.idx.length / 4;
  for (let pass = 0; pass < passes; pass++) {
    const out = { idx: W.idx.slice(), w: W.w.slice() }; const acc = new Map();
    for (let i = 0; i < nv; i++) {
      if (only && !only.has(i)) continue; const nb = adjacency[i]; if (!nb?.length) continue; acc.clear();
      for (let k = 0; k < 4; k++) { const v = W.w[i * 4 + k]; if (v > 0) acc.set(W.idx[i * 4 + k], v * (1 - amount)); }
      const f = amount / nb.length; for (const n of nb) for (let k = 0; k < 4; k++) { const v = W.w[n * 4 + k]; if (v > 0) { const j = W.idx[n * 4 + k]; acc.set(j, (acc.get(j) || 0) + v * f); } }
      putTop(acc, out.idx, out.w, i);
    }
    W = out;
  }
  return W;
}
/** Neighbouring points of every point (for smoothing weights). */
export function adjacencyOf(m) { const nb = neighbors(m); return Array.from({ length: m.v.length }, (_, i) => (nb[i] ? [...nb[i]] : [])); }
/** The bones of a set of joints (records), in world space: one per child joint, and a short tail for end joints. */
export function bonesOf(jointRecs, worldPos) {
  const ids = jointRecs.map((r) => r.id); const index = new Map(ids.map((id, i) => [id, i])); const out = [];
  for (const r of jointRecs) {
    const a = worldPos(r.id); const kids = jointRecs.filter((k) => k.parent === r.id);
    for (const k of kids) out.push({ j: index.get(r.id), a, b: worldPos(k.id) });
    if (!kids.length) { const par = r.parent && index.has(r.parent) ? worldPos(r.parent) : null; const dir = par ? a.map((x, i) => x - par[i]) : [0, 0.1, 0]; out.push({ j: index.get(r.id), a, b: a.map((x, i) => x + dir[i] * 0.5) }); }
  }
  return out;
}

/* ============================== Joints, controls and IK handles in the editor ============================== */
const JOINT_COLOR = 0x4f9dff, CTRL_COLOR = 0xf5c242, IK_COLOR = 0xff8a3d;
const lineMat = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
const PICK_MAT = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
function ring(r, axis, seg = 24) { const pts = []; for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; pts.push(axis === 'x' ? new THREE.Vector3(0, c, s) : axis === 'y' ? new THREE.Vector3(c, 0, s) : new THREE.Vector3(c, s, 0)); } return new THREE.BufferGeometry().setFromPoints(pts); }
function segs(list) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); return g; }
/** Line shapes controls can take. */
export const CONTROL_SHAPES = {
  circle: { label: 'Circle', icon: 'circle' }, square: { label: 'Square', icon: 'square' }, cross: { label: 'Cross', icon: 'plus' }, cube: { label: 'Box', icon: 'box' },
  ball: { label: 'Ball', icon: 'globe' }, diamond: { label: 'Diamond', icon: 'diamond' }, arrow: { label: 'Arrow', icon: 'arrow-up' }, pin: { label: 'Pin', icon: 'locate' },
};
function controlLines(shape, s) {
  const L = (g) => g; const h = s;
  if (shape === 'square') return [L(segs([[-h, 0, -h], [h, 0, -h], [h, 0, -h], [h, 0, h], [h, 0, h], [-h, 0, h], [-h, 0, h], [-h, 0, -h]]))];
  if (shape === 'cross') return [L(segs([[-h, 0, 0], [h, 0, 0], [0, -h, 0], [0, h, 0], [0, 0, -h], [0, 0, h]]))];
  if (shape === 'cube') { const c = [-h, h]; const e = []; for (const a of c) for (const b of c) { e.push([-h, a, b], [h, a, b], [a, -h, b], [a, h, b], [a, b, -h], [a, b, h]); } return [segs(e)]; }
  if (shape === 'ball') return [ring(h, 'x'), ring(h, 'y'), ring(h, 'z')];
  if (shape === 'diamond') return [segs([[h, 0, 0], [0, h, 0], [0, h, 0], [-h, 0, 0], [-h, 0, 0], [0, -h, 0], [0, -h, 0], [h, 0, 0], [0, 0, h], [0, h, 0], [0, h, 0], [0, 0, -h], [0, 0, -h], [0, -h, 0], [0, -h, 0], [0, 0, h], [h, 0, 0], [0, 0, h], [0, 0, h], [-h, 0, 0], [-h, 0, 0], [0, 0, -h], [0, 0, -h], [h, 0, 0]])];
  if (shape === 'arrow') return [segs([[-h * 0.35, 0, h], [h * 0.35, 0, h], [h * 0.35, 0, h], [h * 0.35, 0, 0], [h * 0.35, 0, 0], [h * 0.8, 0, 0], [h * 0.8, 0, 0], [0, 0, -h], [0, 0, -h], [-h * 0.8, 0, 0], [-h * 0.8, 0, 0], [-h * 0.35, 0, 0], [-h * 0.35, 0, 0], [-h * 0.35, 0, h]])];
  if (shape === 'pin') { const r = ring(h * 0.3, 'z'); r.translate(0, h, 0); return [segs([[0, 0, 0], [0, h * 0.7, 0]]), r]; }
  return [ring(h, 'y', 40)];
}
/** The object for a joint, control or IK handle: an empty node (bones, and the place animators grab). The viewport draws it. */
export function buildRigObject(rec) { const o = new THREE.Group(); o.userData.rigKind = rec.type; return o; }
/** Lines that show a joint, control or IK handle (drawn over the scene by RigDisplay, never rendered). */
function makeRigVis(rec) {
  const vis = new THREE.Group(); const mats = [];
  const add = (g, color, loop) => { const m = lineMat(color); mats.push(m); const l = loop ? new THREE.Line(g, m) : new THREE.LineSegments(g, m); l.userData.pickable = true; l.renderOrder = 998; vis.add(l); };
  if (rec.type === 'joint') {
    const r = 0.045 * (rec.joint?.size || 1); for (const ax of ['x', 'y', 'z']) add(ring(r, ax, 20), JOINT_COLOR, true);
    const pick = new THREE.Mesh(new THREE.SphereGeometry(r * 1.4, 10, 6), PICK_MAT); pick.userData.pickOnly = true; vis.add(pick);
  } else if (rec.type === 'control') {
    const c = rec.control || {}; const s = Math.max(0.01, +c.size || 0.5); const color = c.color ? new THREE.Color(c.color).getHex() : CTRL_COLOR; const shape = c.shape || 'circle';
    for (const g of controlLines(shape, s)) add(g, color, g.userData.loop === true || shape === 'circle' || shape === 'ball' || (shape === 'pin' && g.attributes.position.count > 2));
    if (c.axis === 'x') for (const k of vis.children) k.rotation.z = -Math.PI / 2; else if (c.axis === 'z') for (const k of vis.children) k.rotation.x = Math.PI / 2; // which way the shape faces
  } else if (rec.type === 'ik') {
    const s = 0.08; add(segs([[-s, 0, 0], [s, 0, 0], [0, -s, 0], [0, s, 0], [0, 0, -s], [0, 0, s]]), IK_COLOR); add(ring(s * 0.8, 'y', 16), IK_COLOR, true);
    const pick = new THREE.Mesh(new THREE.SphereGeometry(s, 8, 6), PICK_MAT); pick.userData.pickOnly = true; vis.add(pick);
  }
  vis.userData = { id: rec.id, proxyFor: rec.id, rigVis: true, mats, base: mats.map((m) => m.color.getHex()) };
  return vis;
}
const visSig = (r) => JSON.stringify([r.type, r.joint || null, r.control || null]);

/** Joints, bones, controls, IK handles and pole lines, drawn over the scene in the editor (never in renders or files). */
export class RigDisplay {
  constructor(vp) {
    this.vp = vp; this.group = new THREE.Group(); this.group.name = '__rig'; vp.helpers.add(this.group); this.vis = new Map(); this.sigs = new Map();
    const mk = (dashed) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3)); const m = dashed ? new THREE.LineDashedMaterial({ vertexColors: true, dashSize: 0.06, gapSize: 0.05, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }) : new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, transparent: true, toneMapped: false }); const l = new THREE.LineSegments(g, m); l.renderOrder = 997; l.frustumCulled = false; this.group.add(l); return l; };
    this.bones = mk(false); this.guides = mk(true); this.owner = [];
  }
  /** The record id under a ray (joints, bones, controls and handles win over shapes: they are drawn on top). */
  pick(ray) {
    if (!this.group.visible) return null; const list = [...this.vis.values()].filter((v) => v.visible); const hits = ray.intersectObjects(list, true);
    const bh = this.bones.visible ? ray.intersectObject(this.bones, false) : []; const all = [...hits.map((h) => ({ d: h.distance, id: owner(h.object) })), ...bh.map((h) => ({ d: h.distance + 1e-3, id: this.owner[Math.floor((h.index || 0) / 24)] }))].filter((x) => x.id);
    all.sort((a, b) => a.d - b.d); return all[0]?.id || null;
    function owner(o) { while (o && !o.userData.rigVis) o = o.parent; return o?.userData.id || null; }
  }
  update() {
    const vp = this.vp, doc = vp.doc; if (!doc) return false; const recs = doc.objects; const objs = vp.objects; const show = vp.rigShow || {}; const size = show.jointSize || 1;
    const sel = new Set([vp.selected, ...(vp.extraIds || [])].filter(Boolean)); this.group.visible = show.on !== false;
    const P = [], C = [], G = [], GC = []; this.owner = []; const a = new THREE.Vector3(), b = new THREE.Vector3(), u = new THREE.Vector3(), s1 = new THREE.Vector3(), s2 = new THREE.Vector3(), tmp = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    const BONE = new THREE.Color(JOINT_COLOR), BONE_SEL = new THREE.Color(0x9be15d), IKC = new THREE.Color(IK_COLOR), POLE = new THREE.Color(0xb48cff), SEL = 0x9be15d;
    const byId = new Map(recs.map((r) => [r.id, r])); const live = new Set(); let any = false;
    const shown = (o) => { for (let x = o; x && x !== vp.content; x = x.parent) if (!x.visible) return false; return true; };
    for (const r of recs) {
      if (!RIG_TYPES.has(r.type)) continue; const o = objs.get(r.id); if (!o) continue; any = true; live.add(r.id);
      let v = this.vis.get(r.id); const sig = visSig(r);
      if (!v || this.sigs.get(r.id) !== sig) { if (v) { this.group.remove(v); disposeVis(v); } v = makeRigVis(r); this.vis.set(r.id, v); this.sigs.set(r.id, sig); this.group.add(v); }
      v.visible = shown(o) && (r.type !== 'joint' || show.joints !== false) && (r.type !== 'control' || show.controls !== false) && (r.type !== 'ik' || show.handles !== false);
      if (!v.visible) continue; o.updateWorldMatrix(true, false); o.matrixWorld.decompose(v.position, q, sc); v.quaternion.copy(q);
      if (r.type === 'control') v.scale.copy(sc); else v.scale.setScalar(r.type === 'joint' ? size : 1);
      const hl = sel.has(r.id); v.userData.mats.forEach((m, i) => m.color.setHex(hl ? SEL : v.userData.base[i]));
    }
    for (const [id, v] of this.vis) if (!live.has(id)) { this.group.remove(v); disposeVis(v); this.vis.delete(id); this.sigs.delete(id); }
    if (show.on !== false && show.joints !== false) for (const r of recs) {
      if (r.type !== 'joint') continue; const o = objs.get(r.id); const pr = byId.get(r.parent); if (!o || pr?.type !== 'joint' || !shown(o)) continue; const po = objs.get(pr.id); if (!po) continue;
      po.getWorldPosition(a); o.getWorldPosition(b); u.subVectors(b, a); const L = u.length(); if (L < 1e-5) continue; u.divideScalar(L);
      const w = Math.min(L * 0.1, 0.05 * size * (pr.joint?.size || 1)); s1.set(Math.abs(u.y) < 0.9 ? 0 : 1, Math.abs(u.y) < 0.9 ? 1 : 0, 0).cross(u).normalize().multiplyScalar(w); s2.crossVectors(u, s1).normalize().multiplyScalar(w);
      const m = tmp.copy(a).addScaledVector(u, Math.min(L * 0.18, 0.12 * size)); const rp = [m.clone().add(s1), m.clone().add(s2), m.clone().sub(s1), m.clone().sub(s2)];
      const c = sel.has(pr.id) ? BONE_SEL : BONE; const push = (p, p2) => { P.push(p.x, p.y, p.z, p2.x, p2.y, p2.z); C.push(c.r, c.g, c.b, c.r, c.g, c.b); };
      for (let i = 0; i < 4; i++) { push(a, rp[i]); push(rp[i], b); push(rp[i], rp[(i + 1) % 4]); }
      this.owner.push(pr.id); // 12 lines (24 points) per bone
    }
    if (show.on !== false && show.handles !== false) for (const r of recs) {
      if (r.type !== 'ik') continue; const o = objs.get(r.id), so = objs.get(r.ik?.start); if (!o || !so || !shown(o)) continue; const mo = midJoint(r, byId, objs), po = r.ik?.poleId ? objs.get(r.ik.poleId) : null;
      so.getWorldPosition(a); o.getWorldPosition(b); G.push(a.x, a.y, a.z, b.x, b.y, b.z); GC.push(IKC.r, IKC.g, IKC.b, IKC.r, IKC.g, IKC.b);
      if (po && mo) { mo.getWorldPosition(a); po.getWorldPosition(b); G.push(a.x, a.y, a.z, b.x, b.y, b.z); GC.push(POLE.r, POLE.g, POLE.b, POLE.r, POLE.g, POLE.b); }
    }
    const fill = (line, pos, cols) => { const g = line.geometry; if (g.attributes.position.array.length !== pos.length) { g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cols), 3)); } else { g.attributes.position.array.set(pos); g.attributes.color.array.set(cols); g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; } g.computeBoundingSphere(); line.visible = pos.length > 0; };
    fill(this.bones, P, C); fill(this.guides, G, GC); if (G.length) this.guides.computeLineDistances();
    return any;
  }
  dispose() { this.vp.helpers.remove(this.group); for (const v of this.vis.values()) disposeVis(v); for (const l of [this.bones, this.guides]) { l.geometry.dispose(); l.material.dispose(); } }
}
function disposeVis(v) { v.traverse((x) => { if (x.geometry) x.geometry.dispose(); }); for (const m of v.userData.mats || []) m.dispose(); }
function midJoint(ik, byId, objs) { const chain = chainOf(ik.ik, byId); return chain && chain.length >= 3 ? objs.get(chain[1]) : null; }

/* ============================== Evaluating a rig ============================== */
/** Joint ids from the start joint down to the end joint (null when the end is not below the start). */
export function chainOf(ik, byId) {
  if (!ik?.start || !ik?.end) return null; const out = []; let id = ik.end; const seen = new Set();
  while (id && !seen.has(id)) { seen.add(id); out.unshift(id); if (id === ik.start) return out.length >= 2 ? out : null; id = byId.get(id)?.parent; }
  return null;
}
/** Does the scene have anything that moves objects after their keys (IK, constraints, driven keys)? */
export function hasRig(doc) { return !!doc?.objects?.some((r) => (r.type === 'ik' && r.ik?.on !== false) || r.cons?.length || r.drv?.length); }

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _s1 = new THREE.Vector3();
const worldPos = (o, out = new THREE.Vector3()) => { o.updateWorldMatrix(true, false); return out.setFromMatrixPosition(o.matrixWorld); };
const worldQuat = (o, out = new THREE.Quaternion()) => { o.updateWorldMatrix(true, false); o.matrixWorld.decompose(_v3, out, _s1); return out; };
/** Turn an object so its world rotation becomes q. */
function setWorldQuat(o, q) { if (o.parent) { o.parent.updateWorldMatrix(true, false); o.parent.matrixWorld.decompose(_v3, _q2, _s1); o.quaternion.copy(_q2.invert().multiply(q)); } else o.quaternion.copy(q); o.updateMatrixWorld(true); }
function setWorldPos(o, p) { if (o.parent) { o.parent.updateWorldMatrix(true, false); o.position.copy(_v3.copy(p).applyMatrix4(_m1.copy(o.parent.matrixWorld).invert())); } else o.position.copy(p); o.updateMatrixWorld(true); }

/** The value of one channel component on a built object (driven keys read their driver this way). */
export function readChannel(o, ch, c = 0) {
  if (!o) return 0;
  if (ch === 'position') return o.position.getComponent(c);
  if (ch === 'rotation') return [o.rotation.x, o.rotation.y, o.rotation.z][c] * R2D;
  if (ch === 'scale') return o.scale.getComponent(c);
  if (ch === 'visible') return o.visible ? 1 : 0;
  if (String(ch).startsWith('shape:')) { const i = o.morphTargetDictionary?.[ch.slice(6)]; return i == null ? 0 : o.morphTargetInfluences[i]; }
  return 0;
}
export function writeChannel(o, ch, c, v) {
  if (!o) return;
  if (ch === 'position') o.position.setComponent(c, v);
  else if (ch === 'rotation') { const e = o.rotation; if (c === 0) e.x = v * D2R; else if (c === 1) e.y = v * D2R; else e.z = v * D2R; }
  else if (ch === 'scale') o.scale.setComponent(c, v);
  else if (ch === 'visible') o.visible = v >= 0.5;
  else if (String(ch).startsWith('shape:')) { const i = o.morphTargetDictionary?.[ch.slice(6)]; if (i != null) o.morphTargetInfluences[i] = v; }
}
/** The driven value for a driver value: a smooth curve through the keys (no overshoot), level before the first and after the last. */
export function drivenValue(keys, x) {
  const k = (keys || []).slice().sort((a, b) => a[0] - b[0]); if (!k.length) return 0; if (x <= k[0][0]) return k[0][1]; if (x >= k[k.length - 1][0]) return k[k.length - 1][1];
  let i = 0; while (i < k.length - 2 && x > k[i + 1][0]) i++;
  const [x0, y0] = k[i], [x1, y1] = k[i + 1]; const h = x1 - x0 || 1e-9; const t = (x - x0) / h;
  const slope = (j) => { if (j <= 0 || j >= k.length - 1) return 0; const dl = (k[j][1] - k[j - 1][1]) / (k[j][0] - k[j - 1][0] || 1e-9), dr = (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0] || 1e-9); return dl * dr <= 0 ? 0 : (2 * dl * dr) / (dl + dr); };
  const m0 = slope(i) * h, m1 = slope(i + 1) * h; const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * m1;
}

/** The order constraints are worked out in: an object after the objects it follows (and their parents). */
function consOrder(recs, byId) {
  const list = recs.filter((r) => r.cons?.length); const depth = new Map(); const visiting = new Set();
  const dep = (r) => { if (!r) return 0; if (depth.has(r.id)) return depth.get(r.id); if (visiting.has(r.id)) return 0; visiting.add(r.id); let d = 0;
    for (const c of r.cons || []) for (const t of c.targets || []) d = Math.max(d, dep(byId.get(t.id)) + 1);
    if (r.parent) d = Math.max(d, dep(byId.get(r.parent)));
    visiting.delete(r.id); depth.set(r.id, d); return d; };
  return list.sort((a, b) => dep(a) - dep(b));
}
/** Work out one constraint on its object. */
function applyConstraint(o, c, objects) {
  const T = (c.targets || []).map((t) => ({ o: objects.get(t.id), w: t.w ?? 1 })).filter((t) => t.o && t.w > 0); if (!T.length) return;
  const W = T.reduce((s, t) => s + t.w, 0);
  const blendQuat = (qs) => { const out = qs[0].q.clone(); let acc = qs[0].w; for (let i = 1; i < qs.length; i++) { acc += qs[i].w; if (out.dot(qs[i].q) < 0) qs[i].q.set(-qs[i].q.x, -qs[i].q.y, -qs[i].q.z, -qs[i].q.w); out.slerp(qs[i].q, qs[i].w / acc); } return out; };
  if (c.type === 'point') {
    const p = new THREE.Vector3(); for (const t of T) p.addScaledVector(worldPos(t.o, _v1), t.w / W); if (c.off) p.add(_v2.fromArray(c.off)); setWorldPos(o, p);
  } else if (c.type === 'orient') {
    const q = blendQuat(T.map((t) => ({ q: worldQuat(t.o), w: t.w }))); if (c.off) q.multiply(_q1.fromArray(c.off)); setWorldQuat(o, q);
  } else if (c.type === 'scale') {
    const s = new THREE.Vector3(); for (const t of T) { t.o.updateWorldMatrix(true, false); t.o.matrixWorld.decompose(_v3, _q1, _v1); s.addScaledVector(_v1, t.w / W); }
    if (c.off) s.multiply(_v2.fromArray(c.off)); const ps = new THREE.Vector3(1, 1, 1); if (o.parent) { o.parent.updateWorldMatrix(true, false); o.parent.matrixWorld.decompose(_v3, _q1, ps); }
    o.scale.set(s.x / (ps.x || 1), s.y / (ps.y || 1), s.z / (ps.z || 1)); o.updateMatrixWorld(true);
  } else if (c.type === 'parent') {
    const p = new THREE.Vector3(); const qs = [];
    T.forEach((t, i) => { t.o.updateWorldMatrix(true, false); const M = _m1.copy(t.o.matrixWorld); if (c.off?.[i]) M.multiply(_m2.fromArray(c.off[i])); const q = new THREE.Quaternion(); M.decompose(_v1, q, _v2); p.addScaledVector(_v1, t.w / W); qs.push({ q, w: t.w }); });
    setWorldPos(o, p); setWorldQuat(o, blendQuat(qs));
  } else if (c.type === 'aim') {
    const target = new THREE.Vector3(); for (const t of T) target.addScaledVector(worldPos(t.o, _v1), t.w / W);
    const pos = worldPos(o, new THREE.Vector3()); const F = target.sub(pos); if (F.lengthSq() < 1e-12) return; F.normalize();
    const upObj = c.upId ? objects.get(c.upId) : null; const wu = upObj ? worldPos(upObj, new THREE.Vector3()).sub(pos) : new THREE.Vector3().fromArray(c.worldUp || [0, 1, 0]);
    const U = wu.addScaledVector(F, -wu.dot(F)); if (U.lengthSq() < 1e-10) U.set(Math.abs(F.x) < 0.9 ? 1 : 0, Math.abs(F.x) < 0.9 ? 0 : 1, 0).addScaledVector(F, -F.x * (Math.abs(F.x) < 0.9 ? 1 : 0)); U.normalize(); const R = new THREE.Vector3().crossVectors(F, U);
    const A = new THREE.Vector3().fromArray(c.aim || [0, 0, 1]).normalize(); const B0 = new THREE.Vector3().fromArray(c.up || [0, 1, 0]); const B = B0.addScaledVector(A, -B0.dot(A)).normalize(); const Cc = new THREE.Vector3().crossVectors(A, B);
    const Mw = new THREE.Matrix4().makeBasis(F, U, R); const Ml = new THREE.Matrix4().makeBasis(A, B, Cc); const M = Mw.multiply(Ml.transpose());
    setWorldQuat(o, new THREE.Quaternion().setFromRotationMatrix(M));
  }
}
/** Offsets that keep an object where it is when a constraint starts (keep offset). */
export function constraintOffset(type, o, targets) {
  const T = targets.filter(Boolean); if (!T.length) return null;
  if (type === 'point') { const p = new THREE.Vector3(); for (const t of T) p.addScaledVector(worldPos(t, _v1), 1 / T.length); return worldPos(o, new THREE.Vector3()).sub(p).toArray().map((x) => +x.toFixed(5)); }
  if (type === 'orient') { const q = worldQuat(T[0]); return q.invert().multiply(worldQuat(o)).toArray().map((x) => +x.toFixed(6)); }
  if (type === 'scale') { const s = new THREE.Vector3(), os = new THREE.Vector3(); T[0].updateWorldMatrix(true, false); T[0].matrixWorld.decompose(_v3, _q1, s); o.updateWorldMatrix(true, false); o.matrixWorld.decompose(_v3, _q1, os); return [os.x / (s.x || 1), os.y / (s.y || 1), os.z / (s.z || 1)].map((x) => +x.toFixed(5)); }
  if (type === 'parent') { o.updateWorldMatrix(true, false); return T.map((t) => { t.updateWorldMatrix(true, false); return _m1.copy(t.matrixWorld).invert().multiply(o.matrixWorld).toArray().map((x) => +x.toFixed(6)); }); }
  return null;
}

/** Turn a joint so the direction from it to `childWorld` points along `to` (smallest turn). */
function aimJoint(j, childWorld, to) {
  const p = worldPos(j, new THREE.Vector3()); const from = _v1.subVectors(childWorld, p); if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
  const dq = _q1.setFromUnitVectors(from.normalize(), _v2.copy(to).normalize()); setWorldQuat(j, dq.multiply(worldQuat(j, _q2.clone())));
}
/** Solve one IK handle: the chain bends so its end reaches the handle (two bones bend in the plane of the pole). */
function solveIK(rec, objects, byId) {
  const ik = rec.ik || {}; const ids = chainOf(ik, byId); if (!ids) return; const J = ids.map((id) => objects.get(id)); if (J.some((x) => !x)) return;
  const goalObj = objects.get(rec.id); if (!goalObj) return; const goal = worldPos(goalObj, new THREE.Vector3());
  const P = J.map((j) => worldPos(j, new THREE.Vector3())); const L = P.slice(1).map((p, i) => p.distanceTo(P[i])); const total = L.reduce((a, b) => a + b, 0); if (total < 1e-6) return;
  const root = P[0]; const toGoal = goal.clone().sub(root); let dist = toGoal.length(); if (dist < 1e-6) return; const u = toGoal.clone().divideScalar(dist);
  const pole = ik.poleId && objects.get(ik.poleId) ? worldPos(objects.get(ik.poleId), new THREE.Vector3()) : null;
  // The direction the chain bends towards (from the pole, else from how it bends now)
  const bendNow = () => { const v = new THREE.Vector3(); for (let i = 1; i < P.length - 1; i++) v.add(P[i].clone().sub(root)); return v; };
  let bend = (pole ? pole.clone().sub(root) : bendNow()); bend.addScaledVector(u, -bend.dot(u)); if (bend.lengthSq() < 1e-10) { bend = new THREE.Vector3(0, 0, 1).addScaledVector(u, -u.z); if (bend.lengthSq() < 1e-8) bend.set(1, 0, 0).addScaledVector(u, -u.x); } bend.normalize();
  if (ik.twist) bend.applyAxisAngle(u, ik.twist * D2R);
  let N; // new joint positions
  if (J.length === 3) {
    const [a, b] = L; dist = Math.min(Math.max(dist, Math.abs(a - b) + 1e-5), a + b - 1e-5);
    const cosA = Math.min(1, Math.max(-1, (a * a + dist * dist - b * b) / (2 * a * dist))); const sinA = Math.sqrt(1 - cosA * cosA);
    const mid = root.clone().addScaledVector(u, a * cosA).addScaledVector(bend, a * sinA); N = [root.clone(), mid, root.clone().addScaledVector(u, dist)];
  } else if (J.length === 2) N = [root.clone(), root.clone().addScaledVector(u, L[0])];
  else { // FABRIK, starting bent towards the pole
    N = P.map((p) => p.clone()); if (dist >= total) N = [root.clone(), ...L.map((_, i) => root.clone().addScaledVector(u, L.slice(0, i + 1).reduce((s, x) => s + x, 0)))];
    else {
      for (let it = 0; it < 24; it++) {
        N[N.length - 1].copy(goal); for (let i = N.length - 2; i >= 0; i--) { const d = N[i].clone().sub(N[i + 1]).normalize(); N[i].copy(N[i + 1]).addScaledVector(d, L[i]); }
        N[0].copy(root); for (let i = 1; i < N.length; i++) { const d = N[i].clone().sub(N[i - 1]).normalize(); N[i].copy(N[i - 1]).addScaledVector(d, L[i - 1]); }
        if (N[N.length - 1].distanceTo(goal) < 1e-4) break;
      }
      if (pole) { // turn the solved chain about the root-goal line so it bends towards the pole
        const c = new THREE.Vector3(); for (let i = 1; i < N.length - 1; i++) c.add(N[i].clone().sub(root)); c.addScaledVector(u, -c.dot(u));
        if (c.lengthSq() > 1e-10) { c.normalize(); const ang = Math.atan2(new THREE.Vector3().crossVectors(c, bend).dot(u), c.dot(bend)); for (let i = 1; i < N.length; i++) N[i].sub(root).applyAxisAngle(u, ang).add(root); }
      }
    }
  }
  // Turn each joint so its child lands where the solution says (two bones keep the bend in the plane, so the knee hinges cleanly)
  for (let i = 0; i < J.length - 1; i++) {
    const cur = worldPos(J[i + 1], new THREE.Vector3()); const here = worldPos(J[i], new THREE.Vector3());
    if (i === 0 && J.length === 3) {
      const d1 = cur.clone().sub(here).normalize(); const nOld = new THREE.Vector3().crossVectors(d1, worldPos(J[2], new THREE.Vector3()).sub(cur)); const d2 = N[1].clone().sub(N[0]).normalize(); const nNew = new THREE.Vector3().crossVectors(d2, N[2].clone().sub(N[1]));
      if (nOld.lengthSq() > 1e-10 && nNew.lengthSq() > 1e-10) { nOld.normalize(); nNew.normalize(); const F1 = new THREE.Matrix4().makeBasis(d1, nOld, new THREE.Vector3().crossVectors(d1, nOld)); const F2 = new THREE.Matrix4().makeBasis(d2, nNew, new THREE.Vector3().crossVectors(d2, nNew)); const dq = new THREE.Quaternion().setFromRotationMatrix(F2.multiply(F1.transpose())); setWorldQuat(J[0], dq.multiply(worldQuat(J[0]))); continue; }
    }
    aimJoint(J[i], cur, N[i + 1].clone().sub(here));
  }
  if (ik.orientEnd !== false && ik.endOff) setWorldQuat(J[J.length - 1], worldQuat(goalObj).multiply(_q1.fromArray(ik.endOff)));
}
/** The rotation offset that keeps the end joint turned as it is relative to the handle (stored when the handle is made). */
export function ikEndOffset(handleObj, endObj) { return worldQuat(handleObj).invert().multiply(worldQuat(endObj)).toArray().map((x) => +x.toFixed(6)); }

/**
 * After keys have posed every object: driven keys, then constraints, then IK. Objects the rig moves start again from their
 * own pose (pose(o, rec)) first, so the result never depends on the frame before. skip: an object being dragged.
 */
export function evaluateRig(objects, doc, pose, { skip = null, pausedDriven = null } = {}) {
  const recs = doc?.objects; if (!recs?.length) return false; const byId = new Map(recs.map((r) => [r.id, r]));
  const iks = recs.filter((r) => r.type === 'ik' && r.ik?.on !== false); const drv = recs.filter((r) => r.drv?.length); const cons = consOrder(recs, byId);
  if (!iks.length && !drv.length && !cons.length) return false;
  const touched = new Set(); for (const r of drv) touched.add(r.id); for (const r of cons) touched.add(r.id); for (const r of iks) for (const id of chainOf(r.ik, byId) || []) touched.add(id);
  for (const id of touched) { if (id === skip) continue; const o = objects.get(id), r = byId.get(id); if (o && r) pose(o, r); }
  for (const r of drv) { const o = objects.get(r.id); if (!o || r.id === pausedDriven) continue; for (const d of r.drv) { const src = objects.get(d.src?.id); if (!src || !d.keys?.length) continue; writeChannel(o, d.ch, d.c || 0, drivenValue(d.keys, readChannel(src, d.src.ch, d.src.c || 0))); } o.updateMatrixWorld(true); }
  for (const r of cons) { const o = objects.get(r.id); if (!o || r.id === skip) continue; for (const c of r.cons) if (c.on !== false) applyConstraint(o, c, objects); }
  const depthOf = (r) => { let d = 0, id = r.ik?.start; while (id && byId.get(id)) { d++; id = byId.get(id).parent; } return d; };
  for (const r of iks.sort((a, b) => depthOf(a) - depthOf(b))) solveIK(r, objects, byId);
  if (iks.length && cons.length) { // things that follow a joint the IK just moved (a prop in a hand, say) follow it again
    const inChain = new Set(); for (const r of iks) for (const id of chainOf(r.ik, byId) || []) inChain.add(id);
    const movedBy = (id) => { for (let x = byId.get(id); x; x = byId.get(x.parent)) if (inChain.has(x.id)) return true; return false; };
    for (const r of cons) { if (inChain.has(r.id) || r.id === skip) continue; const o = objects.get(r.id); if (!o) continue; if (!r.cons.some((c) => c.on !== false && (c.targets?.some((t) => movedBy(t.id)) || (c.upId && movedBy(c.upId))))) continue; for (const c of r.cons) if (c.on !== false) applyConstraint(o, c, objects); }
  }
  return true;
}

/* ============================== Ready-made skeletons ============================== */
// Joint positions for a person 1.8 m tall standing at the origin, facing +Z (x to their left is +X).
const HUMAN = [
  ['Hips', null, [0, 1.0, 0]], ['Spine', 'Hips', [0, 1.12, 0]], ['Chest', 'Spine', [0, 1.32, 0.01]], ['Neck', 'Chest', [0, 1.52, 0]], ['Head', 'Neck', [0, 1.62, 0.02]], ['Head end', 'Head', [0, 1.8, 0.02]],
  ['Left shoulder', 'Chest', [0.06, 1.47, 0]], ['Left arm', 'Left shoulder', [0.19, 1.45, 0]], ['Left elbow', 'Left arm', [0.45, 1.44, -0.02]], ['Left wrist', 'Left elbow', [0.7, 1.43, 0]], ['Left hand end', 'Left wrist', [0.82, 1.43, 0]],
  ['Right shoulder', 'Chest', [-0.06, 1.47, 0]], ['Right arm', 'Right shoulder', [-0.19, 1.45, 0]], ['Right elbow', 'Right arm', [-0.45, 1.44, -0.02]], ['Right wrist', 'Right elbow', [-0.7, 1.43, 0]], ['Right hand end', 'Right wrist', [-0.82, 1.43, 0]],
  ['Left leg', 'Hips', [0.1, 0.94, 0]], ['Left knee', 'Left leg', [0.1, 0.52, 0.03]], ['Left ankle', 'Left knee', [0.1, 0.09, 0]], ['Left toes', 'Left ankle', [0.1, 0.02, 0.14]], ['Left toe end', 'Left toes', [0.1, 0.02, 0.22]],
  ['Right leg', 'Hips', [-0.1, 0.94, 0]], ['Right knee', 'Right leg', [-0.1, 0.52, 0.03]], ['Right ankle', 'Right knee', [-0.1, 0.09, 0]], ['Right toes', 'Right ankle', [-0.1, 0.02, 0.14]], ['Right toe end', 'Right toes', [-0.1, 0.02, 0.22]],
];
const ANIMAL = [ // four legs, 1 m long, 0.8 m to the back, facing +Z
  ['Hips', null, [0, 0.72, -0.38]], ['Spine', 'Hips', [0, 0.75, -0.1]], ['Chest', 'Spine', [0, 0.76, 0.2]], ['Neck', 'Chest', [0, 0.86, 0.38]], ['Head', 'Neck', [0, 0.98, 0.5]], ['Nose', 'Head', [0, 0.92, 0.7]],
  ['Tail', 'Hips', [0, 0.74, -0.5]], ['Tail middle', 'Tail', [0, 0.7, -0.72]], ['Tail end', 'Tail middle', [0, 0.62, -0.92]],
  ['Left front leg', 'Chest', [0.12, 0.66, 0.24]], ['Left front knee', 'Left front leg', [0.12, 0.34, 0.26]], ['Left front paw', 'Left front knee', [0.12, 0.04, 0.27]], ['Left front toe', 'Left front paw', [0.12, 0.01, 0.34]],
  ['Right front leg', 'Chest', [-0.12, 0.66, 0.24]], ['Right front knee', 'Right front leg', [-0.12, 0.34, 0.26]], ['Right front paw', 'Right front knee', [-0.12, 0.04, 0.27]], ['Right front toe', 'Right front paw', [-0.12, 0.01, 0.34]],
  ['Left back leg', 'Hips', [0.12, 0.66, -0.4]], ['Left back knee', 'Left back leg', [0.12, 0.36, -0.32]], ['Left back paw', 'Left back knee', [0.12, 0.04, -0.4]], ['Left back toe', 'Left back paw', [0.12, 0.01, -0.33]],
  ['Right back leg', 'Hips', [-0.12, 0.66, -0.4]], ['Right back knee', 'Right back leg', [-0.12, 0.36, -0.32]], ['Right back paw', 'Right back knee', [-0.12, 0.04, -0.4]], ['Right back toe', 'Right back paw', [-0.12, 0.01, -0.33]],
];
const chain = (name, n, len) => Array.from({ length: n }, (_, i) => [i ? `${name} ${i + 1}` : name, i ? (i === 1 ? name : `${name} ${i}`) : null, [0, (len / (n - 1)) * i, 0]]);
export const SKELETONS = {
  human: { label: 'Person', icon: 'person-standing', desc: 'Hips, spine, neck and head, arms and legs', joints: HUMAN, height: 1.8 },
  animal: { label: 'Four-legged animal', icon: 'paw-print', desc: 'Spine, neck, head, tail and four legs', joints: ANIMAL, height: 1.0 },
  chain: { label: 'Chain', icon: 'link', desc: 'Six joints in a line: tails, ropes, tentacles, antennas', joints: chain('Chain', 6, 1), height: 1 },
  arm: { label: 'Arm or leg', icon: 'git-commit-horizontal', desc: 'Three joints that bend in the middle', joints: [['Shoulder', null, [0, 0, 0]], ['Elbow', 'Shoulder', [0.4, 0, -0.03]], ['Wrist', 'Elbow', [0.8, 0, 0]], ['Hand end', 'Wrist', [0.95, 0, 0]]], height: 1 },
};
/** A skeleton as world positions, sized to fit a box (min, max) when one is given (facing +Z, standing on its bottom). */
export function skeletonJoints(kind, fit = null) {
  const S = SKELETONS[kind] || SKELETONS.human; let k = 1, off = [0, 0, 0];
  if (fit) {
    const size = [fit.max[0] - fit.min[0], fit.max[1] - fit.min[1], fit.max[2] - fit.min[2]]; const c = [(fit.min[0] + fit.max[0]) / 2, fit.min[1], (fit.min[2] + fit.max[2]) / 2];
    if (kind === 'animal') { k = Math.max(size[2], size[1] * 1.2) / 1.25 || 1; off = [c[0], c[1], c[2] + 0.06 * k]; } else if (kind === 'human') { k = size[1] / S.height || 1; off = c; } else { k = Math.max(...size) / S.height || 1; off = [c[0], c[1], c[2]]; }
  }
  return S.joints.map(([name, parent, p]) => ({ name, parent, world: [p[0] * k + off[0], p[1] * k + off[1], p[2] * k + off[2]] }));
}
/** Which joint mirrors another (Left ↔ Right in names, else the nearest joint on the other side). */
export function mirrorName(name) { const n = String(name || ''); return /left/i.test(n) ? n.replace(/left/i, (m) => (m[0] === 'L' ? 'Right' : 'right')) : /right/i.test(n) ? n.replace(/right/i, (m) => (m[0] === 'R' ? 'Left' : 'left')) : /(^|[\s_.])L($|[\s_.])/.test(n) ? n.replace(/(^|[\s_.])L($|[\s_.])/, '$1R$2') : /(^|[\s_.])R($|[\s_.])/.test(n) ? n.replace(/(^|[\s_.])R($|[\s_.])/, '$1L$2') : null; }
