// Enterprise Texture: models. Built-in sample models to practise on, loading any model file the suite can read,
// one texture set per material on it, checking each set's texture layout (missing, overlapping or outside the
// square), and making a fresh layout automatically when one is needed. Layout changes are written back onto the
// model's own meshes, so skins, animations and everything else in the file stay as they were.
import * as THREE from 'three';
import { GLTFLoader, GLTFExporter } from 'three/addons';
import * as M from '../three/mesh.js';
import { autoUnwrap, shells, pointsOf, cutEdges, layout, minRectAngle, uvArea } from '../three/uv.js';

const { sub, cross, len, norm, mul } = M.vec;

/* ============================== building blocks for the samples ============================== */
/** A shape turned around the up axis. profile: [radius, height] points; the surface faces to the right of the way
 *  the profile runs (going up the outside faces out). A radius of 0 closes the shape to a point. */
function lathe(profile, n) {
  const v = [], f = [], rings = [];
  for (const [r, y] of profile) {
    if (r < 1e-7) { rings.push({ apex: v.length }); v.push([0, y, 0]); continue; }
    rings.push({ s: v.length }); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; v.push([Math.sin(a) * r, y, Math.cos(a) * r]); }
  }
  for (let k = 0; k + 1 < rings.length; k++) {
    const A = rings[k], B = rings[k + 1]; if (A.apex != null && B.apex != null) continue;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (A.apex != null) f.push([A.apex, B.s + j, B.s + i]);
      else if (B.apex != null) f.push([A.s + i, A.s + j, B.apex]);
      else f.push([A.s + i, A.s + j, B.s + j, B.s + i]);
    }
  }
  return { v, f };
}
/** A closed outline (2D points) swept along a path; frame(i) gives { p, side, up } for each path point, and
 *  scale(i) shrinks the outline there. Ends are closed with flat faces. */
function sweep(shape, count, frame, scale = () => 1) {
  const v = [], f = []; const k = shape.length;
  for (let i = 0; i < count; i++) { const { p, side, up } = frame(i); const s = scale(i); for (const [x, y] of shape) v.push([p[0] + side[0] * x * s + up[0] * y * s, p[1] + side[1] * x * s + up[1] * y * s, p[2] + side[2] * x * s + up[2] * y * s]); }
  for (let i = 0; i + 1 < count; i++) for (let j = 0; j < k; j++) { const a = i * k + j, b = i * k + ((j + 1) % k); f.push([a, b, b + k, a + k]); }
  f.push(Array.from({ length: k }, (_, j) => k - 1 - j)); f.push(Array.from({ length: k }, (_, j) => (count - 1) * k + j));
  return orientOutward({ v, f });
}
const moved = (m, fn) => ({ v: m.v.map((p) => fn(p.slice())), f: m.f.map((x) => x.slice()) });
/** Closed shapes face outward (by the sign of their volume). */
function orientOutward(m) {
  let vol = 0;
  for (const f of m.f) { const a = m.v[f[0]]; for (let i = 1; i + 1 < f.length; i++) { const b = m.v[f[i]], c = m.v[f[i + 1]]; vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]); } }
  if (vol < 0) m.f = m.f.map((x) => x.slice().reverse());
  return m;
}
const faceArea = (m, fi) => len(M.faceNormalRaw(m, m.f[fi])) / 2;
/** A small repeatable noise for the rock (no randomness between runs). */
function vnoise(x, y, z) {
  const h = (i, j, k) => { let n = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const s = (t) => t * t * (3 - 2 * t);
  const fx = s(x - xi), fy = s(y - yi), fz = s(z - zi); const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(h(xi, yi, zi), h(xi + 1, yi, zi), fx), L(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), fx), fy), L(L(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), fx), L(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), fx), fy), fz) * 2 - 1;
}
const fbm3 = (p, oct) => { let a = 0.5, s = 0, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(p[0] * f + 17.1 * i, p[1] * f + 3.7 * i, p[2] * f - 9.3 * i); f *= 2.03; a *= 0.5; } return s; };

/* ============================== the samples ============================== */
// Each returns texture sets, each set a list of parts (separate pieces). Sizes are real: meters.
const SAMPLE_BUILD = {
  crate() {
    const m = M.box(0.6, 0.6, 0.6); M.bevelEdges(m, [...M.edgeMap(m).keys()], 0.012, 2);
    const big = m.f.map((_, i) => i).sort((a, b) => faceArea(m, b) - faceArea(m, a)).slice(0, 6);
    M.insetFaces(m, big, 0.07, 0); M.extrudeFaces(m, big, -0.022, { individual: true });
    return [{ name: 'Crate', parts: [m] }];
  },
  barrel() {
    const prof = [[0, 0.02], [0.25, 0.02], [0.25, 0], [0.27, 0]];
    for (let i = 1; i < 24; i++) { const t = i / 24; prof.push([0.27 + 0.055 * Math.sin(Math.PI * t), 0.9 * t]); }
    prof.push([0.27, 0.9], [0.25, 0.9], [0.25, 0.88], [0, 0.88]);
    const body = orientOutward(lathe(prof, 40));
    const radiusAt = (y) => 0.27 + 0.055 * Math.sin((Math.PI * y) / 0.9);
    // metal hoops with slanted edges (their inside is hidden in the wood)
    const hoops = [0.1, 0.27, 0.63, 0.8].map((yc) => { const r = radiusAt(yc), y0 = yc - 0.024, y1 = yc + 0.024; return lathe([[r - 0.002, y0], [r + 0.006, y0 + 0.006], [r + 0.006, y1 - 0.006], [r - 0.002, y1]], 40); });
    return [{ name: 'Wood', parts: [body] }, { name: 'Metal', parts: hoops }];
  },
  sphere() { return [{ name: 'Ball', parts: [M.quadSphere(0.3, 12)] }]; },
  helmet() {
    const R = 0.13, H = 0.16, t = 0.006, prof = [];
    for (let i = 0; i <= 18; i++) { const a = (i / 18) * (Math.PI * 0.53); prof.push([(R - t) * Math.sin(a), (H - t) * Math.cos(a)]); }
    for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8); prof.push([R - t / 2 + 0.009 - Math.cos(a) * (0.009 + t / 2), -0.022 - Math.sin(a) * 0.009]); } // a rolled rim
    prof.push([R, -0.012]);
    for (let i = 18; i >= 0; i--) { const a = (i / 18) * (Math.PI * 0.53); prof.push([R * Math.sin(a), H * Math.cos(a)]); }
    const shell = orientOutward(lathe(prof, 48));
    const crestN = 28; const shape = [[-0.007, -0.004], [0.007, -0.004], [0.006, 0.03], [-0.006, 0.03]];
    const crest = sweep(shape, crestN, (i) => {
      const a = (-0.42 + (i / (crestN - 1)) * 0.84) * Math.PI; const p = [0, H * Math.cos(a), R * Math.sin(a)];
      const up = norm([0, Math.cos(a) / H, Math.sin(a) / R]); return { p, side: [1, 0, 0], up };
    }, (i) => 0.75 + 0.25 * Math.sin((Math.PI * i) / (crestN - 1)));
    return [{ name: 'Helmet', parts: [shell, crest] }];
  },
  sword() {
    const w = 0.026, t = 0.0045; const shape = [[w, 0], [0.62 * w, t], [-0.62 * w, t], [-w, 0], [-0.62 * w, -t], [0.62 * w, -t]];
    const n = 16; const blade = sweep(shape, n, (i) => ({ p: [0, 0.005 + (i / (n - 1)) * 0.74, 0], side: [1, 0, 0], up: [0, 0, 1] }), (i) => 1 - 0.25 * (i / (n - 1)));
    // the point: the last outline closes to a tip
    const last = blade.f.pop(); const tip = blade.v.length; blade.v.push([0, 0.86, 0]);
    for (let j = 0; j < last.length; j++) blade.f.push([last[j], last[(j + 1) % last.length], tip]);
    orientOutward(blade);
    const guard = moved(M.box(0.19, 0.022, 0.034), (p) => [p[0], p[1] - 0.006, p[2]]); M.bevelEdges(guard, [...M.edgeMap(guard).keys()], 0.004, 1);
    const gp = [[0, -0.017]]; for (let i = 0; i <= 24; i++) { const y = -0.017 - (i / 24) * 0.17; gp.push([i % 2 ? 0.0158 : 0.0142, y]); } gp.push([0, -0.187]);
    const grip = orientOutward(moved(lathe(gp.reverse(), 20), (p) => p));
    const pommel = moved(M.quadSphere(0.024, 4), (p) => [p[0], p[1] * 0.8 - 0.205, p[2]]);
    return [{ name: 'Sword', parts: [blade, guard, grip, pommel] }];
  },
  rock() {
    const m = M.icosphere(0.36, 4);
    m.v = m.v.map((p) => {
      const d = norm(p); const r = 0.36 * (1 + 0.28 * fbm3(mul(d, 1.6), 4) + 0.07 * fbm3(mul(d, 6), 3));
      const q = mul(d, r); if (q[1] < -0.14) q[1] = -0.14 + (q[1] + 0.14) * 0.25; return [q[0] * 1.15, q[1] * 0.85, q[2]];
    });
    return [{ name: 'Rock', parts: [m] }];
  },
  plane() {
    const m = M.grid(1, 1, 1, 1); m.uv = [[0, 1], [1, 1], [0, 0], [1, 0]]; m.fu = m.f.map((f) => f.slice());
    return [{ name: 'Tile', parts: [m], keepUV: true }];
  },
};
SAMPLE_BUILD.bust = SAMPLE_BUILD.rock; // older name


/**
 * Pieces that waste texture space get cut and packed again: long strips (a blade, a belt) into shorter lengths, and
 * rings or arcs (the rim of a cup) into sectors. Painting here is projected from 3D, so the extra seams don't show.
 */
export function splitWasteful(m, { padding = 8, size = 2048, rounds = 3 } = {}) {
  let changed = false;
  const total = m.f.reduce((t, _, fi) => t + Math.abs(uvArea(m, fi)), 0) || 1;
  for (let round = 0; round < rounds; round++) {
    const cuts = new Set();
    for (const sh of shells(m)) {
      if (sh.length < 6) continue;
      const pts = [...pointsOf(m, sh)].map((j) => m.uv[j]); const area = sh.reduce((t, fi) => t + Math.abs(uvArea(m, fi)), 0);
      if (area < total * 0.002) continue;
      const ang = minRectAngle(pts), c = Math.cos(-ang), sn = Math.sin(-ang); const rot = ([u, v]) => [u * c - v * sn, u * sn + v * c];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of pts) { const [x, y] = rot(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const w = Math.max(x1 - x0, 1e-12), h = Math.max(y1 - y0, 1e-12); const aspect = Math.max(w, h) / Math.min(w, h), fill = area / (w * h);
      const cen = (fi) => { let a = 0, b = 0; for (const j of m.fu[fi]) { const [x, y] = rot(m.uv[j]); a += x; b += y; } return [a / m.fu[fi].length, b / m.fu[fi].length]; };
      let pieceOf = null;
      if (aspect > 3) { const k = Math.min(10, Math.ceil(aspect / 2)); pieceOf = (fi) => { const [x, y] = cen(fi); const t = w >= h ? (x - x0) / w : (y - y0) / h; return Math.min(k - 1, Math.floor(t * k)); }; }
      else if (fill < 0.25) { let cx = 0, cy = 0; for (const fi of sh) { const [x, y] = cen(fi); cx += x; cy += y; } cx /= sh.length; cy /= sh.length; pieceOf = (fi) => { const [x, y] = cen(fi); return Math.floor(((Math.atan2(y - cy, x - cx) / (Math.PI * 2)) + 1) * 4) % 4; }; }
      if (!pieceOf) continue;
      const piece = new Map(sh.map((fi) => [fi, pieceOf(fi)])); const byEdge = new Map();
      for (const fi of sh) { const f = m.f[fi]; for (let k = 0; k < f.length; k++) { const key = M.ekey(f[k], f[(k + 1) % f.length]); const o = byEdge.get(key); if (o === undefined) byEdge.set(key, fi); else if (piece.get(o) !== piece.get(fi)) cuts.add(key); } }
    }
    if (!cuts.size) break;
    cutEdges(m, cuts); changed = true;
  }
  if (changed) layout(m, null, { padding, size });
  return changed;
}

/** A sample as a three.js group: one mesh per texture set, each with its own texture layout. */
export function buildSample(id) {
  const build = SAMPLE_BUILD[id] || SAMPLE_BUILD.crate; const group = new THREE.Group(); group.name = id;
  for (const set of build()) {
    const m = { v: [], f: [] }; let uvParts = set.keepUV;
    if (uvParts) { const p = set.parts[0]; m.v = p.v; m.f = p.f; m.uv = p.uv; m.fu = p.fu; }
    else {
      for (const p of set.parts) { const o = m.v.length; m.v.push(...p.v.map((x) => x.slice())); m.f.push(...p.f.map((f) => f.map((i) => i + o))); }
      autoUnwrap(m, null, { angle: 60, padding: 8, size: 2048, rounds: 6 }); splitWasteful(m);
    }
    const geo = M.toGeometry(m, { shading: 'auto', angle: 40 }); delete geo.userData.faceOfTri; delete geo.userData.vertOf;
    const mat = new THREE.MeshStandardMaterial({ name: set.name, color: 0x9a9ea6, roughness: 0.55 });
    const mesh = new THREE.Mesh(geo, mat); mesh.name = set.name; group.add(mesh);
  }
  return group;
}
export const SAMPLE_IDS = Object.keys(SAMPLE_BUILD);

/* ============================== files ============================== */
export async function parseGLB(buffer) {
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buffer.slice ? buffer.slice(0) : buffer, '', res, rej));
  return { scene: gltf.scene, animations: gltf.animations || [] };
}
export async function exportGLB(scene, animations = []) {
  const out = await new GLTFExporter().parseAsync(scene, { binary: true, animations, onlyVisible: false });
  return new Blob([out], { type: 'model/gltf-binary' });
}

/* ============================== preparing a model ============================== */
function unionFind(n) {
  const p = new Int32Array(n); for (let i = 0; i < n; i++) p[i] = i;
  const find = (x) => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
  return { find, join(a, b) { a = find(a); b = find(b); if (a !== b) p[b] = a; } };
}
/**
 * Everything the app needs from a loaded model: one geometry with every triangle (in the model's space), grouped by
 * texture set, with each triangle's piece of the layout (island) and separate part; and for each set how healthy its
 * texture layout is. The original meshes are kept for exporting.
 */
export function prepareModel(scene, animations = []) {
  scene.updateMatrixWorld(true);
  const meshes = []; scene.traverse((o) => { if (o.isMesh && o.geometry?.attributes?.position && o.visible !== false) meshes.push(o); });
  const sets = [], byKey = new Map(), matSet = new Map(); // matSet: each material of the original meshes -> its texture set
  const setOf = (mat) => {
    const named = (mat?.name || '').trim(); const key = named ? 'n:' + named : mat || 'none';
    let i = byKey.get(key);
    if (i === undefined) { let name = named || `Material ${sets.length + 1}`, k = 2; const base = name; while (sets.some((s) => s.name === name)) name = `${base} ${k++}`; i = sets.length; sets.push({ name, tris: [] }); byKey.set(key, i); }
    matSet.set(mat || 'none', i); return i;
  };
  const corner = []; // per mesh: helpers to read a corner
  meshes.forEach((mesh, mi) => {
    const g = mesh.geometry, idx = g.index; const count = idx ? idx.count : g.attributes.position.count;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : [{ start: 0, count, materialIndex: 0 }];
    corner[mi] = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
    for (const gr of groups) { const si = setOf(mats[gr.materialIndex ?? 0] || mats[0]); const end = Math.min(count, gr.start + gr.count); for (let t = Math.floor(gr.start / 3); t * 3 + 2 < end; t++) sets[si].tris.push(mi, t); }
  });
  const total = sets.reduce((s, x) => s + x.tris.length / 2, 0);
  const P = new Float32Array(total * 9), N = new Float32Array(total * 9), U = new Float32Array(total * 6), refs = new Int32Array(total * 2);
  const hasUV = new Uint8Array(total);
  const v3 = new THREE.Vector3(), n3 = new THREE.Vector3(), nm = new THREE.Matrix3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let t = 0;
  for (const s of sets) {
    s.start = t;
    for (let q = 0; q < s.tris.length; q += 2) {
      const mi = s.tris[q], tri = s.tris[q + 1]; const mesh = meshes[mi], g = mesh.geometry; const pos = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
      nm.getNormalMatrix(mesh.matrixWorld);
      for (let k = 0; k < 3; k++) {
        const vi = corner[mi](tri, k); v3.fromBufferAttribute(pos, vi).applyMatrix4(mesh.matrixWorld); P.set([v3.x, v3.y, v3.z], t * 9 + k * 3);
        if (nrm) { n3.fromBufferAttribute(nrm, vi).applyMatrix3(nm).normalize(); N.set([n3.x, n3.y, n3.z], t * 9 + k * 3); }
        if (uv) { U[t * 6 + k * 2] = uv.getX(vi); U[t * 6 + k * 2 + 1] = uv.getY(vi); }
      }
      if (!nrm) { a.fromArray(P, t * 9); b.fromArray(P, t * 9 + 3); c.fromArray(P, t * 9 + 6); n3.subVectors(c, b).cross(a.clone().sub(b)).normalize(); for (let k = 0; k < 3; k++) N.set([n3.x, n3.y, n3.z], t * 9 + k * 3); }
      hasUV[t] = uv ? 1 : 0; refs[t * 2] = mi; refs[t * 2 + 1] = tri; t++;
    }
    s.count = t - s.start; delete s.tris;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(P, 3)); geometry.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  geometry.setAttribute('island', new THREE.BufferAttribute(new Float32Array(total * 3), 1)); geometry.setAttribute('part', new THREE.BufferAttribute(new Float32Array(total * 3), 1));
  sets.forEach((s, i) => geometry.addGroup(s.start * 3, s.count * 3, i));
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  const box = geometry.boundingBox.clone(); const size = box.getSize(new THREE.Vector3()); const diag = Math.max(size.length(), 1e-6);
  const model = { scene, animations, meshes, matSet, geometry, sets, refs, hasUV, box, size, diag, center: box.getCenter(new THREE.Vector3()), triangles: total };
  computeParts(model); sets.forEach((_, i) => { computeIslands(model, i); checkLayout(model, i); });
  return model;
}
const qkey = (x, y, z, q) => Math.round(x * q) + ',' + Math.round(y * q) + ',' + Math.round(z * q);
/** Separate parts: triangles of one mesh that touch each other. */
function computeParts(model) {
  const { geometry, refs, triangles: n } = model; const P = geometry.attributes.position.array; const q = 1 / (model.diag * 1e-5);
  const ids = new Map(); const uf = unionFind(n); const first = new Map();
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const o = t * 9 + k * 3; const key = refs[t * 2] + ':' + qkey(P[o], P[o + 1], P[o + 2], q); const f = first.get(key); if (f === undefined) first.set(key, t); else uf.join(f, t); }
  const out = geometry.attributes.part.array; for (let t = 0; t < n; t++) { const r = uf.find(t); let id = ids.get(r); if (id === undefined) ids.set(r, (id = ids.size)); out[t * 3] = out[t * 3 + 1] = out[t * 3 + 2] = id % 2048; }
  model.partCount = ids.size; geometry.attributes.part.needsUpdate = true;
}
/** Pieces of a set's texture layout: triangles that share corners in both place and layout. */
function computeIslands(model, si) {
  const s = model.sets[si]; const { geometry } = model; const P = geometry.attributes.position.array, U = geometry.attributes.uv.array; const q = 1 / (model.diag * 1e-5);
  const uf = unionFind(s.count); const first = new Map();
  for (let i = 0; i < s.count; i++) { const t = s.start + i; for (let k = 0; k < 3; k++) { const o = t * 9 + k * 3, u = t * 6 + k * 2; const key = qkey(P[o], P[o + 1], P[o + 2], q) + '|' + Math.round(U[u] * 1e5) + ',' + Math.round(U[u + 1] * 1e5); const f = first.get(key); if (f === undefined) first.set(key, i); else uf.join(f, i); } }
  const ids = new Map(); const out = geometry.attributes.island.array;
  for (let i = 0; i < s.count; i++) { const r = uf.find(i); let id = ids.get(r); if (id === undefined) ids.set(r, (id = ids.size)); const t = s.start + i; out[t * 3] = out[t * 3 + 1] = out[t * 3 + 2] = id % 2048; }
  s.islands = ids.size; geometry.attributes.island.needsUpdate = true;
}
/** How usable a set's texture layout is for painting: every triangle needs its own place inside the square. */
export function checkLayout(model, si, grid = 256) {
  const s = model.sets[si]; const U = model.geometry.attributes.uv.array; let missing = 0, outside = 0, corners = 0;
  const cover = new Uint8Array(grid * grid); let covered = 0, twice = 0, hits = 0, area = 0;
  for (let i = 0; i < s.count; i++) {
    const t = s.start + i; if (!model.hasUV[t]) { missing++; continue; }
    const o = t * 6; const x0 = U[o], y0 = U[o + 1], x1 = U[o + 2], y1 = U[o + 3], x2 = U[o + 4], y2 = U[o + 5];
    for (const w of [x0, y0, x1, y1, x2, y2]) { corners++; if (w < -0.002 || w > 1.002) outside++; }
    const d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0); area += Math.abs(d) / 2; if (Math.abs(d) < 1e-14) continue;
    const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2) * grid)), maxx = Math.min(grid - 1, Math.ceil(Math.max(x0, x1, x2) * grid));
    const miny = Math.max(0, Math.floor(Math.min(y0, y1, y2) * grid)), maxy = Math.min(grid - 1, Math.ceil(Math.max(y0, y1, y2) * grid));
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const px = (x + 0.5) / grid, py = (y + 0.5) / grid;
      const w0 = ((x1 - px) * (y2 - py) - (x2 - px) * (y1 - py)) / d, w1 = ((x2 - px) * (y0 - py) - (x0 - px) * (y2 - py)) / d, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue; const c = cover[y * grid + x]; if (c === 0) covered++; else if (c === 1) twice++; hits++; if (c < 255) cover[y * grid + x] = c + 1;
    }
  }
  // depth: how many pieces lie on a covered spot, on average (1: none overlap; 2: mirrored halves; 6: a box's faces all on one square)
  const layout = { missing: missing / Math.max(1, s.count), outside: corners ? outside / corners : 0, overlap: covered ? twice / covered : 0, depth: covered ? hits / covered : 0, used: covered / (grid * grid), area };
  layout.ok = layout.missing === 0 && layout.outside < 0.01 && layout.overlap < 0.02 && covered > 0;
  layout.problem = layout.missing > 0 ? 'missing' : covered === 0 ? 'empty' : layout.outside >= 0.01 ? 'outside' : layout.overlap >= 0.02 ? 'overlap' : null;
  s.layout = layout; return layout;
}

/**
 * A fresh automatic texture layout for a set: seams where the surface turns, pieces flattened and packed into the
 * square. The new layout goes onto the model's own meshes too (made non-indexed where needed), so exports match.
 */
export function relayout(model, si, { angle = 60, padding = 8, size = 2048 } = {}) {
  const s = model.sets[si]; const { geometry, refs } = model; const P = geometry.attributes.position.array, U = geometry.attributes.uv.array;
  const q = 1 / (model.diag * 1e-6); const at = new Map(); const m = { v: [], f: [] }; const faceTri = [];
  const vid = (o) => { const key = qkey(P[o], P[o + 1], P[o + 2], q); let i = at.get(key); if (i === undefined) { i = m.v.length; m.v.push([P[o], P[o + 1], P[o + 2]]); at.set(key, i); } return i; };
  for (let i = 0; i < s.count; i++) { const t = s.start + i; const a = vid(t * 9), b = vid(t * 9 + 3), c = vid(t * 9 + 6); if (a === b || b === c || a === c) continue; m.f.push([a, b, c]); faceTri.push(t); }
  if (!m.f.length) return { ok: false, error: 'This part of the model has no surface to lay out.' };
  const res = autoUnwrap(m, null, { angle, padding, size, rounds: 4 }); splitWasteful(m, { padding, size });
  for (let i = s.start; i < s.start + s.count; i++) { U.fill(0, i * 6, i * 6 + 6); model.hasUV[i] = 1; }
  m.f.forEach((f, fi) => { const t = faceTri[fi]; for (let k = 0; k < 3; k++) { const p = m.uv[m.fu[fi][k]] || [0, 0]; U[t * 6 + k * 2] = p[0]; U[t * 6 + k * 2 + 1] = p[1]; } });
  geometry.attributes.uv.needsUpdate = true;
  // the same layout on the original meshes
  const fixed = new Set();
  for (let i = s.start; i < s.start + s.count; i++) {
    const mi = refs[i * 2], tri = refs[i * 2 + 1]; const mesh = model.meshes[mi];
    if (!fixed.has(mi)) {
      fixed.add(mi); if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed(); else mesh.geometry = mesh.geometry.clone();
      if (!mesh.geometry.attributes.uv) mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count * 2), 2));
    }
    const uv = mesh.geometry.attributes.uv; for (let k = 0; k < 3; k++) uv.setXY(tri * 3 + k, U[i * 6 + k * 2], U[i * 6 + k * 2 + 1]);
    uv.needsUpdate = true;
  }
  computeIslands(model, si); checkLayout(model, si);
  return { ok: true, pieces: s.islands, flattened: res.shells };
}

/** Sizes in the scene's units for the bakes: how wide worn edges are, how far shadows reach, how thick is thick. */
export function bakeScales(model, bake = {}) {
  const d = model.diag;
  return { radius: d * 0.011 * (bake.edge ?? 1), aoDist: d * 0.12 * (bake.ao ?? 1), thickDist: d * 0.1, eps: d * 2e-5 };
}
