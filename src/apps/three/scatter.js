// Enterprise 3D: scatter. Copies of objects spread over a surface: a forest on a hillside, grass in a field, stones on a beach,
// chairs in a hall. Each copy is a little different (size, turn, lean), copies keep their distance from each other, and the
// copies can be kept to ground that is flat enough or high enough. Copies are drawn as instances (one draw for each part of
// each source object), so thousands are quick in the view. The same seed always gives the same copies, so a shot looks the
// same every time it is opened or rendered, and adding more copies keeps the ones already there.
import * as THREE from 'three';

export const SCATTER_DEFAULTS = {
  count: 200, // how many copies (fewer when spacing or the limits leave no room)
  seed: 1, // another number gives another pattern
  spacing: 0, // the least distance between two copies, in meters (0: any)
  size: [0.8, 1.2], // each copy's size, between these (1 = the source's own size)
  stretch: 0, // 0-1: copies taller or squatter than each other, not only bigger or smaller
  turn: 360, // degrees: each copy turns by up to this around its up direction
  lean: 0, // degrees: each copy leans up to this much, in any direction
  align: 0, // 0 = copies stand straight up, 1 = they stand out from the surface (moss on a rock, posts on a slope)
  slope: 90, // copies only where the ground is at most this steep (degrees; 90 = anywhere)
  low: null, high: null, // copies only between these heights (meters, world), when given
  sink: 0, // meters each copy goes into the surface (roots, stones half buried)
  base: true, // copies stand on their lowest point (not their middle)
};
export const MAX_COPIES = 20000;
const PHOTOREAL_TRIANGLES = 6e6; // more than this would not fit the photoreal renderer: the copies furthest away are left out

/** A small, fast random number source: the same seed gives the same numbers. */
export function rng(seed) {
  let a = (Math.round(+seed || 0) * 2654435761 + 0x9e3779b9) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const settingsOf = (s) => ({ ...SCATTER_DEFAULTS, ...(s || {}) });

/**
 * The surface as world-space triangles. parts: [{ geometry, matrix }] (matrix: the part's world matrix).
 * Returns { pos: Float32Array (9 numbers a triangle), nrm: Float32Array (its face normal), n: count }.
 */
export function surfaceTriangles(parts) {
  let total = 0; for (const { geometry: g } of parts) { const p = g.attributes.position; if (p) total += g.index ? g.index.count / 3 : p.count / 3; }
  const pos = new Float32Array(total * 9), nrm = new Float32Array(total * 3); let n = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const { geometry: g, matrix } of parts) {
    const p = g.attributes.position; if (!p) continue; const idx = g.index; const m = idx ? idx.count : p.count;
    const flip = matrix.determinant() < 0;
    for (let i = 0; i + 2 < m; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(p, i0).applyMatrix4(matrix); b.fromBufferAttribute(p, i1).applyMatrix4(matrix); c.fromBufferAttribute(p, i2).applyMatrix4(matrix);
      e1.subVectors(b, a); e2.subVectors(c, a); e1.cross(e2); const len = e1.length(); if (len < 1e-12) continue;
      if (flip) e1.negate();
      a.toArray(pos, n * 9); b.toArray(pos, n * 9 + 3); c.toArray(pos, n * 9 + 6); nrm[n * 3] = e1.x / len; nrm[n * 3 + 1] = e1.y / len; nrm[n * 3 + 2] = e1.z / len; n++;
    }
  }
  return { pos, nrm, n };
}

/**
 * Spots for the copies on the surface: [{ p: [x, y, z], n: [x, y, z] }], in the order they were found (so more copies
 * keep the earlier ones). Triangles are picked by their area, so copies are spread evenly however the surface was built.
 */
export function scatterSpots(tris, s) {
  s = settingsOf(s); const want = Math.max(0, Math.min(MAX_COPIES, Math.round(+s.count || 0))); if (!want || !tris.n) return [];
  const cosMax = Math.cos((Math.max(0, Math.min(90, +s.slope ?? 90)) * Math.PI) / 180) - 1e-9;
  const low = s.low == null || s.low === '' ? -Infinity : +s.low, high = s.high == null || s.high === '' ? Infinity : +s.high;
  // the triangles copies may stand on, with their areas added up (to pick by area)
  const cum = new Float64Array(tris.n); const use = new Int32Array(tris.n); let m = 0, sum = 0;
  const P = tris.pos, N = tris.nrm;
  for (let t = 0; t < tris.n; t++) {
    if (N[t * 3 + 1] < cosMax) continue; // too steep (or facing down)
    const o = t * 9; if (Math.max(P[o + 1], P[o + 4], P[o + 7]) < low || Math.min(P[o + 1], P[o + 4], P[o + 7]) > high) continue;
    const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2], vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
    const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); if (area <= 0) continue;
    sum += area; cum[m] = sum; use[m] = t; m++;
  }
  if (!m) return [];
  const rand = rng(s.seed); const spacing = Math.max(0, +s.spacing || 0); const out = [];
  const cell = spacing > 0 ? spacing : 0; const grid = cell ? new Map() : null; const key = (x, y, z) => x + ',' + y + ',' + z;
  const far = (x, y, z) => {
    if (!grid) return true; const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell); const s2 = spacing * spacing;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const list = grid.get(key(cx + i, cy + j, cz + k)); if (!list) continue;
      for (const q of list) { const dx = q[0] - x, dy = q[1] - y, dz = q[2] - z; if (dx * dx + dy * dy + dz * dz < s2) return false; }
    }
    return true;
  };
  const tries = want * (spacing > 0 ? 40 : 4) + 100;
  for (let k = 0; k < tries && out.length < want; k++) {
    const r = rand() * sum; let lo = 0, hi = m - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid; }
    const t = use[lo], o = t * 9; let u = rand(), v = rand(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const x = P[o] + u * (P[o + 3] - P[o]) + v * (P[o + 6] - P[o]), y = P[o + 1] + u * (P[o + 4] - P[o + 1]) + v * (P[o + 7] - P[o + 1]), z = P[o + 2] + u * (P[o + 5] - P[o + 2]) + v * (P[o + 8] - P[o + 2]);
    if (y < low || y > high || !far(x, y, z)) continue;
    const p = [x, y, z]; out.push({ p, n: [N[t * 3], N[t * 3 + 1], N[t * 3 + 2]] });
    if (grid) { const kk = key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)); let list = grid.get(kk); if (!list) grid.set(kk, (list = [])); list.push(p); }
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
/**
 * How each copy stands: { matrix (world), source (index into the sources) } for every spot. Each copy draws its own numbers
 * from its place in the list, so changing the count or the sources' weights leaves the other copies as they were.
 */
export function placeCopies(spots, s, weights = [1]) {
  s = settingsOf(s); const out = []; const total = weights.reduce((a, w) => a + Math.max(0, +w || 0), 0) || 1;
  const n = new THREE.Vector3(), up = new THREE.Vector3(), q = new THREE.Quaternion(), qt = new THREE.Quaternion(), ql = new THREE.Quaternion(), axis = new THREE.Vector3(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  const [s0, s1] = Array.isArray(s.size) ? s.size.map(Number) : [1, 1]; const align = Math.max(0, Math.min(1, +s.align || 0));
  spots.forEach((spot, i) => {
    const r = rng((Math.round(+s.seed || 0) * 7919 + i * 104729 + 17) | 0);
    // which source (by weight)
    let pick = r() * total, src = 0; for (let j = 0; j < weights.length; j++) { pick -= Math.max(0, +weights[j] || 0); if (pick <= 0) { src = j; break; } }
    n.fromArray(spot.n); up.copy(UP).lerp(n, align); if (up.lengthSq() < 1e-8) up.copy(UP); up.normalize();
    q.setFromUnitVectors(UP, up);
    qt.setFromAxisAngle(UP, ((r() - 0.5) * Math.max(0, Math.min(360, +s.turn || 0)) * Math.PI) / 180);
    const lean = ((Math.max(0, +s.lean || 0) * Math.PI) / 180) * Math.sqrt(r()); const ang = r() * Math.PI * 2; axis.set(Math.cos(ang), 0, Math.sin(ang));
    ql.setFromAxisAngle(axis, lean); q.multiply(ql).multiply(qt);
    const size = s0 + (s1 - s0) * r(); const st = Math.max(0, Math.min(1, +s.stretch || 0)) * (r() * 2 - 1) * 0.5;
    sc.set(size * (1 - st * 0.5), size * (1 + st), size * (1 - st * 0.5));
    pos.fromArray(spot.p).addScaledVector(up, -(+s.sink || 0));
    out.push({ matrix: new THREE.Matrix4().compose(pos, q, sc), source: src });
  });
  return out;
}

/* ============================== In the viewport ============================== */
const NOT_COPIED = new Set(['light', 'camera', 'particles', 'scatter', 'joint', 'control', 'ik']);
/**
 * Meshes that make up a built object, with their matrices relative to it. children: also the objects grouped under it
 * (a tree made of a trunk and a top), but not hidden ones, lights, cameras or rig handles.
 */
export function partsOf(obj, { children = false } = {}) {
  obj.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(); const out = []; const id = obj.userData.id;
  const walk = (o) => {
    if (o !== obj && o.userData.id && o.userData.id !== id) { if (!children || o.visible === false || NOT_COPIED.has(o.userData.rec?.type)) return; }
    if (o.isMesh && !o.isInstancedMesh && o.geometry?.attributes?.position && !o.userData.helper && !o.userData.cage && !o.userData.editorOnly) out.push({ mesh: o, rel: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
    for (const c of o.children) walk(c);
  };
  walk(obj); return out;
}
const sigOfRec = (r) => r && [r.position, r.rotation, r.scale, r.visible];

/**
 * Keep every scatter's copies in step with the scene: made again when the scatter, its surface or its sources change, and
 * placed where the surface is (so copies ride along when the surface moves). vp: the viewport.
 */
export function syncScatters(vp) {
  const doc = vp.doc; if (!doc) return; const recs = doc.objects.filter((r) => r.type === 'scatter'); vp.scatters = recs.map((r) => r.id);
  if (!recs.length) return; const byId = new Map(doc.objects.map((r) => [r.id, r]));
  const kids = new Map(); for (const r of doc.objects) if (r.parent) { if (!kids.has(r.parent)) kids.set(r.parent, []); kids.get(r.parent).push(r); }
  const under = (id, acc = []) => { for (const k of kids.get(id) || []) { acc.push(k); under(k.id, acc); } return acc; }; // what is grouped under a source (copied with it)
  vp.content.updateMatrixWorld(true);
  for (const rec of recs) {
    const group = vp.objects.get(rec.id); if (!group) continue; group.matrixAutoUpdate = false;
    const s = settingsOf(rec.scatter); const surfRec = byId.get(s.surface); const surf = surfRec ? vp.objects.get(s.surface) : null;
    const sources = (s.sources || []).filter((x) => x && x.id !== s.surface && x.id !== rec.id && byId.has(x.id) && vp.objects.get(x.id)).map((x) => ({ ...x, rec: byId.get(x.id), obj: vp.objects.get(x.id) }));
    const parts = surf ? partsOf(surf) : [];
    const srcParts = sources.map((x) => partsOf(x.obj, { children: true }));
    const key = JSON.stringify([{ ...s, sources: null }, s.surface, vp.sigs.get(s.surface), sigOfRec(surfRec), parts.length,
      sources.map((x, j) => [x.id, x.weight ?? 1, vp.sigs.get(x.id), x.rec.rotation, x.rec.scale, srcParts[j].length, under(x.id).map((k) => [k.id, vp.sigs.get(k.id), sigOfRec(k)])])]);
    const objs = [surf, ...sources.map((x) => x.obj), ...parts.map((p) => p.mesh.geometry), ...srcParts.flat().map((p) => p.mesh.geometry)];
    const st = group.userData.scatter;
    if (!st || st.key !== key || st.objs.length !== objs.length || st.objs.some((o, i) => o !== objs[i])) rebuild(vp, group, rec, s, surf, parts, sources, srcParts, key, objs);
    follow(vp, group, surf);
  }
}
function rebuild(vp, group, rec, s, surf, parts, sources, srcParts, key, objs) {
  for (const c of [...group.children]) if (c.userData.scatterCopy) { group.remove(c); c.dispose?.(); }
  group.userData.scatter = { key, objs, copies: 0, spots: 0 };
  if (!surf || !parts.length || !sources.length) return;
  const tris = surfaceTriangles(parts.map((p) => ({ geometry: p.mesh.geometry, matrix: p.mesh.matrixWorld })));
  const spots = scatterSpots(tris, s); const copies = placeCopies(spots, s, sources.map((x) => x.weight ?? 1));
  const surfInv = new THREE.Matrix4().copy(surf.matrixWorld).invert();
  // each source as it stands (its own turn and size, not where it is), lifted so its lowest point is on the ground
  const shape = sources.map((x, j) => {
    const w = x.obj.matrixWorld; const t = new THREE.Vector3(), qq = new THREE.Quaternion(), ss = new THREE.Vector3(); w.decompose(t, qq, ss);
    const rs = new THREE.Matrix4().compose(new THREE.Vector3(), qq, ss); const box = new THREE.Box3(), tb = new THREE.Box3();
    for (const p of srcParts[j]) { const g = p.mesh.geometry; if (!g.boundingBox) g.computeBoundingBox(); tb.copy(g.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(rs, p.rel)); box.union(tb); }
    const lift = s.base !== false && !box.isEmpty() ? -box.min.y : 0;
    return new THREE.Matrix4().makeTranslation(0, lift, 0).multiply(rs);
  });
  const per = sources.map(() => []); copies.forEach((c, i) => per[c.source].push(i));
  const m = new THREE.Matrix4();
  sources.forEach((x, j) => {
    const list = per[j]; if (!list.length) return;
    for (const p of srcParts[j]) {
      const im = new THREE.InstancedMesh(p.mesh.geometry, p.mesh.material, list.length);
      im.userData = { scatterCopy: true, shared: true, source: x.id }; im.castShadow = p.mesh.castShadow; im.receiveShadow = p.mesh.receiveShadow;
      list.forEach((ci, k) => { m.multiplyMatrices(surfInv, copies[ci].matrix).multiply(shape[j]).multiply(p.rel); im.setMatrixAt(k, m); });
      im.instanceMatrix.needsUpdate = true; im.computeBoundingBox(); im.computeBoundingSphere(); group.add(im);
    }
  });
  Object.assign(group.userData.scatter, { copies: copies.length, spots: spots.length, wanted: Math.round(+s.count || 0), placed: copies, shape, surfWorld: surf.matrixWorld.clone() });
}
/** The copies sit on the surface wherever it is now. */
function follow(vp, group, surf) {
  if (!surf) { group.matrix.identity(); group.matrixWorldNeedsUpdate = true; return; }
  const parentWorld = group.parent ? group.parent.matrixWorld : new THREE.Matrix4();
  group.matrix.copy(parentWorld).invert().multiply(surf.matrixWorld); group.matrixWorldNeedsUpdate = true; group.updateMatrixWorld(true);
}
/** After the scene is posed for a time: copies ride along with animated surfaces. */
export function followScatters(vp) {
  if (!vp.scatters?.length) return; vp.content.updateMatrixWorld(true);
  for (const id of vp.scatters) { const g = vp.objects.get(id); const s = g?.userData.rec?.scatter; if (g) follow(vp, g, s ? vp.objects.get(s.surface) : null); }
}

/** How many copies a scatter has now, and how many it asked for. */
export function scatterInfo(vp, id) { const st = vp.objects.get(id)?.userData.scatter; return st ? { copies: st.copies || 0, wanted: st.wanted || 0 } : { copies: 0, wanted: 0 }; }

/**
 * Where each copy of a scatter stands in the world, for turning copies into objects of their own:
 * [{ source: id, matrix: Matrix4 (world, for the source object itself) }].
 */
export function copyPlacements(vp, id) {
  const g = vp.objects.get(id); const st = g?.userData.scatter; const rec = g?.userData.rec; if (!st?.placed || !rec) return [];
  const srcs = (rec.scatter.sources || []).filter((x) => vp.objects.get(x.id) && x.id !== rec.scatter.surface && x.id !== rec.id);
  const surf = vp.objects.get(rec.scatter.surface); if (!surf) return [];
  const now = new THREE.Matrix4().multiplyMatrices(surf.matrixWorld, new THREE.Matrix4().copy(st.surfWorld).invert()); // the surface may have moved since
  return st.placed.map((c) => ({ source: srcs[c.source]?.id, matrix: new THREE.Matrix4().multiplyMatrices(now, c.matrix).multiply(st.shape[c.source]) })).filter((x) => x.source);
}

/**
 * Instances as plain meshes, for what cannot draw instances (the photoreal renderer, OBJ and STL files). Returns a function
 * that puts everything back, and how many copies were left out to stay under the triangle budget (nearest kept first).
 */
export function expandInstances(root, { maxTriangles = PHOTOREAL_TRIANGLES, near = null, merge = true, detach = false } = {}) {
  const ims = []; root.traverseVisible((o) => { if (o.isInstancedMesh && o.count > 0) ims.push(o); });
  if (!ims.length) return { restore: () => {}, dropped: 0 };
  root.updateMatrixWorld(true);
  const tri = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  // which copies to keep: nearest to `near` first while the budget lasts
  const items = []; const m = new THREE.Matrix4(), p = new THREE.Vector3();
  for (const im of ims) for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m); m.premultiply(im.matrixWorld); p.setFromMatrixPosition(m); items.push({ im, k, d: near ? p.distanceToSquared(near) : 0, t: tri(im.geometry), m: m.clone() }); }
  items.sort((a, b) => a.d - b.d); let budget = maxTriangles, dropped = 0; const keep = new Map();
  for (const it of items) { if (budget - it.t < 0 && keep.size) { dropped++; continue; } budget -= it.t; if (!keep.has(it.im)) keep.set(it.im, []); keep.get(it.im).push(it.m); }
  const added = []; const parents = new Map(ims.map((im) => [im, im.parent]));
  for (const im of ims) {
    const list = keep.get(im) || []; const parent = parents.get(im); im.visible = false; if (detach) parent.remove(im); if (!list.length) continue;
    const parentInv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
    if (merge && !Array.isArray(im.material)) {
      const parts = list.map((wm) => { const g = im.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'uv1', 'uv2', 'color', 'tangent'].includes(k)) g.deleteAttribute(k); g.morphAttributes = {}; g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(parentInv, wm)); return g; });
      const merged = mergeSimple(parts); parts.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, im.material); mesh.castShadow = im.castShadow; mesh.receiveShadow = im.receiveShadow; mesh.userData.expanded = 'merged'; parent.add(mesh); added.push(mesh);
    } else for (const wm of list) { const mesh = new THREE.Mesh(im.geometry, im.material); mesh.matrixAutoUpdate = false; mesh.matrix.multiplyMatrices(parentInv, wm); mesh.userData.expanded = true; parent.add(mesh); added.push(mesh); }
  }
  root.updateMatrixWorld(true);
  return { dropped, restore: () => { for (const a of added) { a.parent?.remove(a); if (a.userData.expanded === 'merged') a.geometry.dispose(); } for (const im of ims) { if (detach) parents.get(im).add(im); im.visible = true; } } };
}
/** Joins geometries that share the same attributes (as copies of one part do). */
function mergeSimple(list) {
  const out = new THREE.BufferGeometry(); const first = list[0]; const names = Object.keys(first.attributes).filter((k) => list.every((g) => g.attributes[k]));
  const counts = list.map((g) => g.attributes.position.count); const total = counts.reduce((a, b) => a + b, 0);
  for (const k of names) { const sz = first.attributes[k].itemSize; const arr = new Float32Array(total * sz); let off = 0; list.forEach((g) => { const a = g.attributes[k]; for (let i = 0; i < a.count; i++) for (let c = 0; c < sz; c++) arr[(off + i) * sz + c] = a.getComponent(i, c); off += a.count; }); out.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
  if (list.some((g) => g.index)) { const idx = []; let off = 0; list.forEach((g, j) => { if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + off); else for (let i = 0; i < counts[j]; i++) idx.push(i + off); off += counts[j]; }); out.setIndex(total > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1)); }
  return out;
}
