// Enterprise Character: turns a body made of smooth shapes into a mesh ready for a game or a film.
//  1. An adaptive octree: small cells where detail matters (eyes, lips, ears, fingers), big cells elsewhere.
//  2. Dual contouring: one point per surface cell, joined across cells of any size without cracks.
//  3. Points are pulled onto the true surface and evened out, normals come from the shape itself.
//  4. Skin weights (which bones move each point), material slots and body coordinates per point.
//  5. A texture layout (UVs): the surface is cut into flat patches packed into one square picture.
// No DOM and no three.js: it runs in a worker (mesh-worker.js) and in tests.
import { compile, makeEvaluator, coneT, primDist, loftBones, bumpK, T_CONE, T_LOFT } from './sdf.js';
import { lerp, smoothstep } from './rigmath.js';

/* ---------- Dual contouring tables (corner and child index = x*4 + y*2 + z) ---------- */
const EDGEV = [[0, 4], [1, 5], [2, 6], [3, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 1], [2, 3], [4, 5], [6, 7]];
const CELL_FACE = [[0, 4, 0], [1, 5, 0], [2, 6, 0], [3, 7, 0], [0, 2, 1], [4, 6, 1], [1, 3, 1], [5, 7, 1], [0, 1, 2], [2, 3, 2], [4, 5, 2], [6, 7, 2]];
const CELL_EDGE = [[0, 1, 2, 3, 0], [4, 5, 6, 7, 0], [0, 4, 1, 5, 1], [2, 6, 3, 7, 1], [0, 2, 4, 6, 2], [1, 3, 5, 7, 2]];
const FACE_FACE = [
  [[4, 0, 0], [5, 1, 0], [6, 2, 0], [7, 3, 0]],
  [[2, 0, 1], [6, 4, 1], [3, 1, 1], [7, 5, 1]],
  [[1, 0, 2], [3, 2, 2], [5, 4, 2], [7, 6, 2]],
];
const FACE_EDGE = [
  [[1, 4, 0, 5, 1, 1], [1, 6, 2, 7, 3, 1], [0, 4, 6, 0, 2, 2], [0, 5, 7, 1, 3, 2]],
  [[0, 2, 3, 0, 1, 0], [0, 6, 7, 4, 5, 0], [1, 2, 0, 6, 4, 2], [1, 3, 1, 7, 5, 2]],
  [[1, 1, 0, 3, 2, 0], [1, 5, 4, 7, 6, 0], [0, 1, 5, 0, 4, 1], [0, 3, 7, 2, 6, 1]],
];
const EDGE_EDGE = [
  [[3, 2, 1, 0, 0], [7, 6, 5, 4, 0]],
  [[5, 1, 4, 0, 1], [7, 3, 6, 2, 1]],
  [[6, 4, 2, 0, 2], [7, 5, 3, 1, 2]],
];
const PROC_EDGE = [[3, 2, 1, 0], [7, 5, 6, 4], [11, 10, 9, 8]];
const CORNER = [[0, 0, 0], [0, 0, 1], [0, 1, 0], [0, 1, 1], [1, 0, 0], [1, 0, 1], [1, 1, 0], [1, 1, 1]];
const ORDERS = [[0, 0, 1, 1], [0, 1, 0, 1]];

/**
 * Build the mesh. scene: see body.js. opts.quality: 0 draft (while dragging), 1 normal, 2 fine (export).
 * Returns typed arrays (positions, normals, uvs, skin indices and weights, slots, coordinates, indices).
 */
export function buildMesh(scene, opts = {}) {
  const t0 = now();
  const quality = opts.quality ?? 1; const atlas = opts.atlas ?? 2048;
  const C = compile(scene);
  const H = scene.size || 1.8; // the character's height or length, meters
  const ev = makeEvaluator(C, { cell: Math.max(0.012, H / 60) });
  const stats = { prims: C.n };

  /* ---- octree ---- */
  // The root is sized so the body's cells come out at exactly the wanted size; regions are 2, 4 or 8 times finer.
  const extent = Math.max(C.hi[0] - C.lo[0], C.hi[1] - C.lo[1], C.hi[2] - C.lo[2]) * 1.02;
  const shift = quality === 0 ? -1 : quality === 2 ? 1 : 0;
  const base = scene.cell || H / 178;
  const baseLevel0 = Math.max(3, Math.ceil(Math.log2(extent / base)));
  const span = base * 2 ** baseLevel0;
  const baseLevel = Math.max(1, baseLevel0 + shift);
  const regions = (scene.regions || []).map((r) => ({ c: r.c, r: r.r, level: Math.max(baseLevel, baseLevel0 + Math.max(0, Math.round(Math.log2(base / r.size))) + shift) }));
  const D = Math.min(12, Math.max(baseLevel, ...regions.map((r) => r.level)));
  for (const r of regions) r.level = Math.min(r.level, D);
  const unit = span / (1 << D); const origin = [(C.lo[0] + C.hi[0]) / 2 - span / 2, (C.lo[1] + C.hi[1]) / 2 - span / 2, (C.lo[2] + C.hi[2]) / 2 - span / 2];
  stats.depth = D; stats.unit = unit; stats.cell = span / (1 << baseLevel);

  const N1 = (1 << D) + 1; const cache = new Map();
  const cornerVal = (ix, iy, iz) => {
    const key = ix + N1 * (iy + N1 * iz); let v = cache.get(key);
    if (v === undefined) { v = ev.dist(origin[0] + ix * unit, origin[1] + iy * unit, origin[2] + iz * unit, unit); cache.set(key, v); }
    return v;
  };
  let nodes = 0; const leaves = [];
  function build(x, y, z, size, level) {
    nodes++;
    const hs = size * unit * 0.5; const cx = origin[0] + x * unit + hs, cy = origin[1] + y * unit + hs, cz = origin[2] + z * unit + hs;
    const half = hs * 1.7320508;
    let target = baseLevel;
    for (const r of regions) if (r.level > target) { const dx = cx - r.c[0], dy = cy - r.c[1], dz = cz - r.c[2]; if (dx * dx + dy * dy + dz * dz < (r.r + half) ** 2) target = r.level; }
    if (level < target) {
      const d = ev.dist(cx, cy, cz, half);
      if (Math.abs(d) > half * 1.4 + unit) return null;
      const h = size >> 1; const kids = new Array(8); let any = false;
      for (let i = 0; i < 8; i++) { const c = CORNER[i]; const k = build(x + c[0] * h, y + c[1] * h, z + c[2] * h, h, level + 1); kids[i] = k; if (k) any = true; }
      return any ? { leaf: false, kids } : null;
    }
    let mask = 0; const vals = new Float64Array(8);
    for (let i = 0; i < 8; i++) { const c = CORNER[i]; const v = cornerVal(x + c[0] * size, y + c[1] * size, z + c[2] * size); vals[i] = v; if (v < 0) mask |= 1 << i; }
    // A cell the surface grazes without changing sign at its corners still gets a point: a smaller
    // neighbor may need it to close the surface where cell sizes change.
    if ((mask === 0 || mask === 255) && Math.abs(ev.dist(cx, cy, cz)) > half * 1.1) return null;
    const node = { leaf: true, x, y, z, size, mask, vals, vi: leaves.length };
    leaves.push(node); (stats.perLevel ||= {})[level] = (stats.perLevel[level] || 0) + 1; return node;
  }
  const root = build(0, 0, 0, 1 << D, 0);
  stats.nodes = nodes; stats.leaves = leaves.length; stats.octreeMs = Math.round(now() - t0);
  if (!root || !leaves.length) throw new Error('The shape is empty');

  /* ---- one point per surface cell ---- */
  const nv0 = leaves.length; let pos = new Float32Array(nv0 * 3);
  const g = [0, 0, 0];
  for (let i = 0; i < nv0; i++) {
    const L = leaves[i]; let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [a, b] of EDGEV) {
      const va = L.vals[a], vb = L.vals[b]; if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb), A = CORNER[a], B = CORNER[b];
      sx += A[0] + (B[0] - A[0]) * t; sy += A[1] + (B[1] - A[1]) * t; sz += A[2] + (B[2] - A[2]) * t; cnt++;
    }
    const s = L.size * unit; if (!cnt) { sx = sy = sz = 0.5; cnt = 1; }
    let px = origin[0] + L.x * unit + (sx / cnt) * s, py = origin[1] + L.y * unit + (sy / cnt) * s, pz = origin[2] + L.z * unit + (sz / cnt) * s;
    if (quality > 0 || L.mask === 0 || L.mask === 255) { // pull onto the surface, staying in the cell
      const lo0 = origin[0] + L.x * unit, lo1 = origin[1] + L.y * unit, lo2 = origin[2] + L.z * unit, m = s * 0.25;
      for (let it = 0; it < 2; it++) {
        const d = ev.dist(px, py, pz); ev.grad(px, py, pz, s * 0.1, g); const gg = g[0] * g[0] + g[1] * g[1] + g[2] * g[2]; if (gg < 1e-12) break;
        px -= (d * g[0]) / gg; py -= (d * g[1]) / gg; pz -= (d * g[2]) / gg;
        px = Math.min(Math.max(px, lo0 - m), lo0 + s + m); py = Math.min(Math.max(py, lo1 - m), lo1 + s + m); pz = Math.min(Math.max(pz, lo2 - m), lo2 + s + m);
      }
    }
    pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
  }

  /* ---- join the points into triangles (dual contouring) ---- */
  const tris = [];
  const isLeaf = (n) => n.leaf;
  function processEdge(nd, dir) {
    let minSize = Infinity, minI = 0, flip = false; const sc = [false, false, false, false]; const idx = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const e = PROC_EDGE[dir][i]; const c1 = EDGEV[e][0], c2 = EDGEV[e][1];
      const m1 = (nd[i].mask >> c1) & 1, m2 = (nd[i].mask >> c2) & 1;
      if (nd[i].size < minSize) { minSize = nd[i].size; minI = i; flip = m1 === 1; }
      idx[i] = nd[i].vi; sc[i] = m1 !== m2;
    }
    if (!sc[minI]) return;
    const tri = (a, b, c) => { if (a !== b && b !== c && a !== c) tris.push(a, b, c); };
    if (!flip) { tri(idx[0], idx[1], idx[3]); tri(idx[0], idx[3], idx[2]); } else { tri(idx[0], idx[3], idx[1]); tri(idx[0], idx[2], idx[3]); }
  }
  function edgeProc(nd, dir) {
    if (!nd[0] || !nd[1] || !nd[2] || !nd[3]) return;
    if (isLeaf(nd[0]) && isLeaf(nd[1]) && isLeaf(nd[2]) && isLeaf(nd[3])) { processEdge(nd, dir); return; }
    for (let i = 0; i < 2; i++) {
      const c = EDGE_EDGE[dir][i]; const e = new Array(4);
      for (let j = 0; j < 4; j++) e[j] = isLeaf(nd[j]) ? nd[j] : nd[j].kids[c[j]];
      edgeProc(e, c[4]);
    }
  }
  function faceProc(nd, dir) {
    if (!nd[0] || !nd[1]) return;
    if (isLeaf(nd[0]) && isLeaf(nd[1])) return;
    for (let i = 0; i < 4; i++) {
      const c = FACE_FACE[dir][i]; const f = [isLeaf(nd[0]) ? nd[0] : nd[0].kids[c[0]], isLeaf(nd[1]) ? nd[1] : nd[1].kids[c[1]]];
      faceProc(f, c[2]);
    }
    for (let i = 0; i < 4; i++) {
      const m = FACE_EDGE[dir][i]; const order = ORDERS[m[0]]; const e = new Array(4);
      for (let j = 0; j < 4; j++) { const n = nd[order[j]]; e[j] = isLeaf(n) ? n : n.kids[m[1 + j]]; }
      edgeProc(e, m[5]);
    }
  }
  function cellProc(n) {
    if (!n || isLeaf(n)) return;
    for (let i = 0; i < 8; i++) cellProc(n.kids[i]);
    for (let i = 0; i < 12; i++) { const c = CELL_FACE[i]; faceProc([n.kids[c[0]], n.kids[c[1]]], c[2]); }
    for (let i = 0; i < 6; i++) { const c = CELL_EDGE[i]; edgeProc([n.kids[c[0]], n.kids[c[1]], n.kids[c[2]], n.kids[c[3]]], c[4]); }
  }
  cellProc(root);
  let idx = new Uint32Array(tris);
  // Make the triangles face outward (counter-clockwise seen from outside).
  let vol = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    vol += pos[a] * (pos[b + 1] * pos[c + 2] - pos[b + 2] * pos[c + 1]) - pos[a + 1] * (pos[b] * pos[c + 2] - pos[b + 2] * pos[c]) + pos[a + 2] * (pos[b] * pos[c + 1] - pos[b + 1] * pos[c]);
  }
  if (vol < 0) for (let t = 0; t < idx.length; t += 3) { const k = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = k; }
  // Close the rare pinholes dual contouring leaves where a thin crease meets a change of cell size.
  { const f = fillHoles(idx, pos, nv0); idx = f.idx; pos = f.pos; stats.holes = f.holes; }
  stats.tris = idx.length / 3; stats.contourMs = Math.round(now() - t0);

  /* ---- drop points no triangle uses ---- */
  {
    const nvAll = pos.length / 3; const used = new Int32Array(nvAll).fill(-1); let k = 0;
    for (let t = 0; t < idx.length; t++) { const v = idx[t]; if (used[v] < 0) used[v] = k++; idx[t] = used[v]; }
    const p2 = new Float32Array(k * 3); for (let v = 0; v < nvAll; v++) if (used[v] >= 0) p2.set(pos.subarray(v * 3, v * 3 + 3), used[v] * 3);
    pos = p2;
  }
  let nv = pos.length / 3;

  /* ---- even out the points (tangential smoothing), then back onto the surface ---- */
  const nbr = neighbors(nv, idx);
  const nrm = new Float32Array(nv * 3);
  const normalAt = (i, e) => { ev.grad(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], e, g); const l = Math.hypot(g[0], g[1], g[2]) || 1; nrm[i * 3] = g[0] / l; nrm[i * 3 + 1] = g[1] / l; nrm[i * 3 + 2] = g[2] / l; };
  const eps = unit * 0.5;
  const iters = quality === 0 ? 0 : quality === 2 ? 3 : 2;
  for (let i = 0; i < nv; i++) normalAt(i, eps);
  for (let it = 0; it < iters; it++) {
    const np = new Float32Array(pos), nn = new Float32Array(nrm);
    for (let i = 0; i < nv; i++) {
      const s = nbr.start[i], e = nbr.start[i + 1]; if (e === s) continue;
      const x0 = pos[i * 3], y0 = pos[i * 3 + 1], z0 = pos[i * 3 + 2];
      let cx = 0, cy = 0, cz = 0, el = 0;
      for (let j = s; j < e; j++) { const q = nbr.list[j] * 3; cx += pos[q]; cy += pos[q + 1]; cz += pos[q + 2]; el += Math.hypot(pos[q] - x0, pos[q + 1] - y0, pos[q + 2] - z0); }
      const m = 1 / (e - s); cx = cx * m - x0; cy = cy * m - y0; cz = cz * m - z0; el *= m;
      const nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2], dn = cx * nx + cy * ny + cz * nz;
      let px = x0 + 0.6 * (cx - dn * nx), py = y0 + 0.6 * (cy - dn * ny), pz = z0 + 0.6 * (cz - dn * nz);
      // back onto the surface along the field's direction at the new point
      const d = ev.dist(px, py, pz); ev.grad(px, py, pz, eps, g); const g2 = g[0] * g[0] + g[1] * g[1] + g[2] * g[2];
      if (g2 > 1e-8) { px -= (d * g[0]) / g2; py -= (d * g[1]) / g2; pz -= (d * g[2]) / g2; }
      // a point that would jump (in a tight crease) stays where it was
      if (!(Math.hypot(px - x0, py - y0, pz - z0) < el * 0.7) || g2 <= 1e-8) continue;
      np[i * 3] = px; np[i * 3 + 1] = py; np[i * 3 + 2] = pz;
      const gl = Math.sqrt(g2); nn[i * 3] = g[0] / gl; nn[i * 3 + 1] = g[1] / gl; nn[i * 3 + 2] = g[2] / gl;
    }
    pos = np; nrm.set(nn);
  }
  stats.verts = nv; stats.surfaceMs = Math.round(now() - t0);

  /* ---- skin weights, material slots, parts and body coordinates ---- */
  const info = vertexInfo(scene, C, ev, pos, nv);
  shoulderWeights(scene, info, pos, nv);
  smoothWeights(info, nbr, nv, scene.bones.length, quality === 0 ? 1 : 3);
  const { skinIndex, skinWeight } = topFour(info, nv);
  const coords = bodyCoords(scene, pos, info.part, nv);
  stats.weightsMs = Math.round(now() - t0);

  /* ---- how open the surface is to light (for shading in creases) ---- */
  const ao = vertexAO(pos, nrm, ev, H, nv, quality === 0 ? 4 : 6); stats.aoMs = Math.round(now() - t0);

  /* ---- texture layout ---- */
  const out = atlasLayout({ pos, nrm, idx, part: info.part, nv }, atlas, scene.texel);
  const remap = out.remap; const nvo = remap.length;
  const pick = (src, w, Type) => { const a = new Type(nvo * w); for (let i = 0; i < nvo; i++) { const s = remap[i] * w; for (let k = 0; k < w; k++) a[i * w + k] = src[s + k]; } return a; };
  const result = {
    position: pick(pos, 3, Float32Array), normal: pick(nrm, 3, Float32Array), uv: out.uv,
    skinIndex: pick(skinIndex, 4, Uint16Array), skinWeight: pick(skinWeight, 4, Float32Array),
    slots: pick(info.slots, 4, Float32Array), coords: pick(coords, 6, Float32Array), part: pick(info.part, 1, Uint8Array), ao: pick(ao, 1, Float32Array),
    index: out.index, weld: remap, stats,
  };
  // the distance field stays with the result for hair and clothes (not sent between threads)
  Object.defineProperty(result, 'ev', { value: ev, enumerable: false });
  stats.outVerts = nvo; stats.patches = out.patches; stats.totalMs = Math.round(now() - t0);
  return result;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Ambient occlusion for each point: how much nearby surface closes over it, found by stepping out along the
 * normal and comparing the distance field with the step (1 = open, 0 = deep in a crease). H: the
 * character's size (m), so the steps scale with it.
 */
export function vertexAO(pos, nrm, ev, H, n = pos.length / 3, steps = 6) {
  const k = H / 1.75; const D = [0.004, 0.009, 0.016, 0.026, 0.04, 0.06].slice(0, steps).map((d) => d * k);
  const ao = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
    let occ = 0, w = 1, ws = 0;
    for (const d of D) { const s = ev.dist(x + nx * d, y + ny * d, z + nz * d); occ += w * Math.max(0, (d - s) / d); ws += w; w *= 0.7; }
    ao[i] = Math.max(0, Math.min(1, 1 - 1.2 * occ / ws));
  }
  return ao;
}

/** Each point's neighbors (compressed lists). */
export function neighbors(nv, idx) {
  const sets = new Array(nv);
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = idx[t + k], b = idx[t + ((k + 1) % 3)];
    (sets[a] ||= new Set()).add(b); (sets[b] ||= new Set()).add(a);
  }
  const start = new Int32Array(nv + 1); for (let i = 0; i < nv; i++) start[i + 1] = start[i] + (sets[i]?.size || 0);
  const list = new Int32Array(start[nv]); for (let i = 0; i < nv; i++) { let j = start[i]; if (sets[i]) for (const b of sets[i]) list[j++] = b; }
  return { start, list };
}

/**
 * Find edges used by one triangle only, follow them round each hole and close it with a fan around a new
 * point in its middle. Returns the new indices and positions (positions grow by one point per hole).
 */
function fillHoles(idx, pos, nv) {
  const half = new Map(); // "a,b" -> count of the directed edge a->b
  const key = (a, b) => a * 4294967296 + b;
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = idx[t + e], b = idx[t + (e + 1) % 3]; const k = key(a, b); half.set(k, (half.get(k) || 0) + 1); }
  const next = new Map(); let bad = false;
  for (const [k, c] of half) {
    const a = Math.floor(k / 4294967296), b = k - a * 4294967296;
    if (half.has(key(b, a))) continue;
    // a boundary edge a->b: the hole runs b->a seen from the hole's side
    if (next.has(b)) bad = true; next.set(b, a);
  }
  if (!next.size) return { idx, pos, holes: 0 };
  const loops = []; const seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let v = start, guard = 0;
    while (!seen.has(v) && next.has(v) && guard++ < 200) { seen.add(v); loop.push(v); v = next.get(v); }
    if (v === start && loop.length >= 3) loops.push(loop);
  }
  if (!loops.length) return { idx, pos, holes: 0, bad };
  const extra = []; const np = new Float32Array(pos.length + loops.length * 3); np.set(pos); let nvi = pos.length / 3;
  for (const loop of loops) {
    let cx = 0, cy = 0, cz = 0; for (const v of loop) { cx += pos[v * 3]; cy += pos[v * 3 + 1]; cz += pos[v * 3 + 2]; }
    const m = 1 / loop.length; np[nvi * 3] = cx * m; np[nvi * 3 + 1] = cy * m; np[nvi * 3 + 2] = cz * m;
    for (let i = 0; i < loop.length; i++) extra.push(loop[i], loop[(i + 1) % loop.length], nvi);
    nvi++;
  }
  const out = new Uint32Array(idx.length + extra.length); out.set(idx); out.set(extra, idx.length);
  return { idx: out, pos: np.subarray(0, nvi * 3), holes: loops.length, bad };
}

/** Bones (weights), material slots and the main part for every point. */
function vertexInfo(scene, C, ev, pos, nv) {
  const nb = scene.bones.length; const P = C.P;
  const bw = new Float32Array(nv * nb); const slots = new Float32Array(nv * 4); const part = new Uint8Array(nv);
  const partW = new Float64Array(C.nParts); let ds = new Float64Array(64);
  const add = [0, 0, 0, 0], carve = [0, 0, 0, 0], lb = new Float64Array(8);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const L = ev.near(x, y, z); if (L.length > ds.length) ds = new Float64Array(L.length * 2);
    let dmin = Infinity;
    for (let j = 0; j < L.length; j++) { const o = L[j]; const d = primDist(P, o, x, y, z); ds[j] = d; if (P[o + 1] === 0 && d < dmin) dmin = d; }
    if (!(dmin < Infinity)) dmin = 0;
    const floor = Math.max(dmin, 0);
    partW.fill(0); let tot = 0, skin = 0; add.fill(0); carve.fill(0);
    for (let j = 0; j < L.length; j++) {
      const o = L[j], d = ds[j], tag = P[o + 5];
      // bumps only move the surface; one with a material slot (a crease, like a closed mouth's line) also paints it,
      // most strongly along its middle
      if (P[o + 1] === 2) { if (tag >= 0) carve[tag] = Math.max(carve[tag], smoothstep(0.0, 0.7, bumpK(P, o, x, y, z))); continue; }
      if (P[o + 1] === 1) { if (tag >= 0) carve[tag] = Math.max(carve[tag], Math.exp(-Math.abs(d) / 0.0012)); continue; }
      const excess = Math.max(0, d - floor); // how far beyond the nearest shape's surface this one's lies
      const w = Math.exp(-excess / P[o + 29]) * P[o + 30];
      if (w > 1e-4) {
        const b1 = P[o + 4], b2 = P[o + 6];
        if (P[o] === T_LOFT) { loftBones(P, o, x, y, z, lb); for (let q = 0; q < 8; q += 2) if (lb[q + 1] > 0) bw[i * nb + lb[q]] += w * lb[q + 1]; }
        else if (b2 >= 0 && P[o] === T_CONE) { const t = smooth01(coneT(P, o, x, y, z)); bw[i * nb + b1] += w * (1 - t); bw[i * nb + b2] += w * t; } else bw[i * nb + b1] += w;
        tot += w; partW[P[o + 3]] += w;
      }
      const ws = Math.exp(-excess / 0.0009);
      if (tag >= 0) add[tag] += ws; else skin += ws;
    }
    if (tot === 0) bw[i * nb] = 1;
    let bp = 0, bv = -1; for (let p = 0; p < C.nParts; p++) if (partW[p] > bv) { bv = partW[p]; bp = p; }
    part[i] = bp;
    const sum = skin + add[0] + add[1] + add[2] + add[3] || 1; const cm = Math.max(carve[0], carve[1], carve[2], carve[3]);
    for (let k = 0; k < 4; k++) slots[i * 4 + k] = Math.max(carve[k], (add[k] / sum) * (1 - cm));
  }
  return { bw, slots, part, nb };
}
const smooth01 = (t) => t * t * (3 - 2 * t);

/** Smooth the bone weights over the surface so bends look soft. */
function smoothWeights(info, nbr, nv, nb, iters) {
  let a = info.bw, b = new Float32Array(a.length);
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < nv; i++) {
      const s = nbr.start[i], e = nbr.start[i + 1]; const n = e - s; const off = i * nb;
      for (let k = 0; k < nb; k++) b[off + k] = a[off + k] * 0.5;
      if (!n) { for (let k = 0; k < nb; k++) b[off + k] = a[off + k]; continue; }
      const m = 0.5 / n;
      for (let j = s; j < e; j++) { const o2 = nbr.list[j] * nb; for (let k = 0; k < nb; k++) b[off + k] += a[o2 + k] * m; }
    }
    const t = a; a = b; b = t;
  }
  info.bw = a;
}

/**
 * The shoulder: skin over the top of the joint goes mostly with the collarbone and chest, and the side of the
 * shoulder (the deltoid) mostly with the arm. With the shares the shapes give (about half and half all round),
 * lowering the arms from the build pose swung the top of the shoulder out by a couple of centimetres: the
 * shoulders came out too wide and clothes puffed up over them.
 */
function shoulderWeights(scene, info, pos, nv) {
  const bones = scene.bones; const nb = info.nb, bw = info.bw; const bi = (n) => bones.findIndex((b) => b.name === n);
  for (const L of ['L', 'R']) {
    const up = bi('upperArm' + L), lo = bi('lowerArm' + L), sh = bi('shoulder' + L), ch = bi('chest');
    if (up < 0 || lo < 0 || sh < 0 || ch < 0) continue;
    const J = bones[up].pos, E = bones[lo].pos; const u = [E[0] - J[0], E[1] - J[1], E[2] - J[2]]; const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u[0] /= ul; u[1] /= ul; u[2] /= ul;
    // "up" across the arm: world up with the arm's own direction taken out
    const n = [-u[0] * u[1], 1 - u[1] * u[1], -u[2] * u[1]]; const nl = Math.hypot(n[0], n[1], n[2]) || 1; n[0] /= nl; n[1] /= nl; n[2] /= nl;
    const R0 = 0.39 * ul, R1 = 0.68 * ul; const side = Math.sign(J[0]) || 1;
    for (let i = 0; i < nv; i++) {
      const dx = pos[i * 3] - J[0], dy = pos[i * 3 + 1] - J[1], dz = pos[i * 3 + 2] - J[2];
      if (pos[i * 3] * side < 0) continue;
      const r = Math.hypot(dx, dy, dz); if (r > R1 || r < 1e-6) continue;
      const off = i * nb; let tot = 0; for (let k = 0; k < nb; k++) tot += bw[off + k]; if (!(tot > 0)) continue;
      const arm = bw[off + up] + bw[off + lo];
      if (arm < 0.02 * tot) continue; // the torso's own skin (below the armpit, the chest) stays as it is
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * u[0] + dy * u[1] + dz * u[2]) / r))) * 180 / Math.PI;
      const above = smoothstep(-0.15, 0.45, (dx * n[0] + dy * n[1] + dz * n[2]) / r);
      const f = (1 - smoothstep(R0, R1, r)) * above;
      if (f < 0.01) continue;
      const target = lerp(0.88, 0.25, smoothstep(40, 105, ang)) * tot;
      const nArm = lerp(arm, target, f);
      const rest = tot - arm, nRest = tot - nArm;
      if (rest > 1e-6) { const k = nRest / rest; for (let q = 0; q < nb; q++) if (q !== up && q !== lo) bw[off + q] *= k; }
      else { bw[off + sh] = nRest * 0.6; bw[off + ch] = nRest * 0.4; }
      // weight taken off the arm goes mostly to the collarbone, so a shrug still lifts the top of the shoulder
      if (nArm < arm) { const moved = (arm - nArm) * 0.6; const cut = Math.min(moved, bw[off + ch] * 0.5); bw[off + ch] -= cut; bw[off + sh] += cut; }
      const s2 = arm > 0 ? nArm / arm : 0; bw[off + up] *= s2; bw[off + lo] *= s2;
    }
  }
}

/** The four strongest bones per point, summing to one. */
function topFour(info, nv) {
  const nb = info.nb, bw = info.bw; const skinIndex = new Uint16Array(nv * 4), skinWeight = new Float32Array(nv * 4);
  for (let i = 0; i < nv; i++) {
    const off = i * nb; const best = [-1, -1, -1, -1], val = [0, 0, 0, 0];
    for (let k = 0; k < nb; k++) {
      const w = bw[off + k]; if (w <= val[3]) continue;
      let j = 3; while (j > 0 && w > val[j - 1]) { val[j] = val[j - 1]; best[j] = best[j - 1]; j--; }
      val[j] = w; best[j] = k;
    }
    let s = val[0] + val[1] + val[2] + val[3];
    // very small shares make no visible difference and cost blending: drop them
    for (let j = 1; j < 4; j++) if (val[j] < s * 0.02) { s -= val[j]; val[j] = 0; }
    s = s || 1;
    for (let j = 0; j < 4; j++) { skinIndex[i * 4 + j] = best[j] < 0 ? 0 : best[j]; skinWeight[i * 4 + j] = val[j] / s; }
    if (best[0] < 0) skinWeight[i * 4] = 1;
  }
  return { skinIndex, skinWeight };
}

/**
 * Body coordinates for clothes and patterns: six numbers per point. Each chain (an arm, a leg, the tail, the
 * spine) gives a position along it to the points of its parts. scene.chains: [{ch, parts:[..], pts:[[x,y,z],...]}]
 * (ch 0..5 is which number it writes; the first point is 0, the next 1 and so on).
 */
function bodyCoords(scene, pos, part, nv) {
  const out = new Float32Array(nv * 6);
  const chains = scene.chains || [];
  const byPart = new Map(); for (const c of chains) for (const p of c.parts) { if (!byPart.has(p)) byPart.set(p, []); byPart.get(p).push(c); }
  const full = chains.filter((c) => c.all);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const list = (byPart.get(part[i]) || []).concat(full);
    for (const c of list) {
      let best = Infinity, bt = 0; const pts = c.pts;
      for (let s = 0; s + 1 < pts.length; s++) {
        const a = pts[s], b = pts[s + 1]; const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]; const l2 = ux * ux + uy * uy + uz * uz || 1;
        let t = ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dx = x - a[0] - ux * t, dy = y - a[1] - uy * t, dz = z - a[2] - uz * t; const d = dx * dx + dy * dy + dz * dz;
        if (d < best) { best = d; bt = s + t; }
      }
      out[i * 6 + c.ch] = c.side ? sideOf(c, x, y, z) : bt;
    }
  }
  return out;
}
// For a chain marked side: how far up (+1) or down (-1) around the chain axis a point is (the back of an animal is +1).
function sideOf(c, x, y, z) {
  const pts = c.pts; let best = Infinity, ax = 0, ay = 0, az = 0, cx = 0, cy = 0, cz = 0;
  for (let s = 0; s + 1 < pts.length; s++) {
    const a = pts[s], b = pts[s + 1]; const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]; const l2 = ux * ux + uy * uy + uz * uz || 1;
    let t = ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = a[0] + ux * t, py = a[1] + uy * t, pz = a[2] + uz * t; const d = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2;
    if (d < best) { best = d; cx = px; cy = py; cz = pz; ax = ux; ay = uy; az = uz; }
  }
  const up = c.up || [0, 1, 0]; const dx = x - cx, dy = y - cy, dz = z - cz; const l = Math.hypot(dx, dy, dz) || 1;
  // remove the part of "up" along the chain
  const al = Math.hypot(ax, ay, az) || 1; const tx = ax / al, ty = ay / al, tz = az / al; const ud = up[0] * tx + up[1] * ty + up[2] * tz;
  let ux = up[0] - ud * tx, uy = up[1] - ud * ty, uz = up[2] - ud * tz; const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
  return (dx * ux + dy * uy + dz * uz) / l;
}

/**
 * Cut the surface into nearly flat patches (each a single part, normals within ~40° of each other), lay each
 * patch flat, and pack them all into one square texture. Points on patch borders are doubled.
 */
export function atlasLayout(m, size = 2048, texelHint = 0) {
  const { pos, idx, part, nv } = m; const nt = idx.length / 3;
  const tn = new Float32Array(nt * 3), ta = new Float32Array(nt);
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz);
    ta[t] = l / 2; tn[t * 3] = l ? nx / l : 0; tn[t * 3 + 1] = l ? ny / l : 1; tn[t * 3 + 2] = l ? nz / l : 0;
  }
  // triangle neighbors through shared edges
  const edge = new Map(); const tnb = new Int32Array(nt * 3).fill(-1);
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = idx[t * 3 + k], b = idx[t * 3 + ((k + 1) % 3)]; const key = a < b ? a * 4294967296 + b : b * 4294967296 + a;
    const o = edge.get(key);
    if (o === undefined) edge.set(key, t * 3 + k); else if (o >= 0) { tnb[t * 3 + k] = Math.floor(o / 3); tnb[o] = t; edge.set(key, -1); }
  }
  const tpart = new Uint8Array(nt); for (let t = 0; t < nt; t++) { const a = part[idx[t * 3]], b = part[idx[t * 3 + 1]], c = part[idx[t * 3 + 2]]; tpart[t] = a === b || a === c ? a : b === c ? b : a; }
  let totalArea = 0; for (let t = 0; t < nt; t++) totalArea += ta[t];
  const maxArea = Math.max(totalArea / 260, 1e-6), cosMax = Math.cos((42 * Math.PI) / 180);
  const patchOf = new Int32Array(nt).fill(-1); const patches = [];
  const queue = new Int32Array(nt);
  for (let s = 0; s < nt; s++) {
    if (patchOf[s] >= 0) continue;
    const pid = patches.length; let qh = 0, qt = 0; queue[qt++] = s; patchOf[s] = pid;
    let sx = tn[s * 3] * ta[s], sy = tn[s * 3 + 1] * ta[s], sz = tn[s * 3 + 2] * ta[s]; let area = ta[s]; const tl = [];
    const n0 = [tn[s * 3], tn[s * 3 + 1], tn[s * 3 + 2]];
    while (qh < qt) {
      const t = queue[qh++]; tl.push(t);
      for (let k = 0; k < 3; k++) {
        const u = tnb[t * 3 + k]; if (u < 0 || patchOf[u] >= 0 || tpart[u] !== tpart[s]) continue;
        const l = Math.hypot(sx, sy, sz) || 1; const ax = sx / l, ay = sy / l, az = sz / l;
        const du = tn[u * 3] * ax + tn[u * 3 + 1] * ay + tn[u * 3 + 2] * az, d0 = tn[u * 3] * n0[0] + tn[u * 3 + 1] * n0[1] + tn[u * 3 + 2] * n0[2];
        if (du < cosMax || d0 < cosMax - 0.15 || area + ta[u] > maxArea) continue;
        patchOf[u] = pid; queue[qt++] = u; area += ta[u]; sx += tn[u * 3] * ta[u]; sy += tn[u * 3 + 1] * ta[u]; sz += tn[u * 3 + 2] * ta[u];
      }
    }
    const l = Math.hypot(sx, sy, sz) || 1; patches.push({ tris: tl, n: [sx / l, sy / l, sz / l], area });
  }
  // Lay each patch flat
  const remap = []; const uvs = []; const outIdx = new Uint32Array(idx.length);
  const pp = patches.map((P) => {
    const n = P.n; const helper = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let u = [helper[1] * n[2] - helper[2] * n[1], helper[2] * n[0] - helper[0] * n[2], helper[0] * n[1] - helper[1] * n[0]]; const ul = Math.hypot(...u); u = u.map((x) => x / ul);
    const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const local = new Map(); let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    for (const t of P.tris) for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k]; if (local.has(vi)) continue;
      const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2]; const pu = x * u[0] + y * u[1] + z * u[2], pv = x * v[0] + y * v[1] + z * v[2];
      local.set(vi, [pu, pv]); if (pu < minU) minU = pu; if (pu > maxU) maxU = pu; if (pv < minV) minV = pv; if (pv > maxV) maxV = pv;
    }
    return { ...P, local, minU, minV, w: maxU - minU, h: maxV - minV };
  });
  // pack (shelves), shrinking the scale until everything fits
  const pad = size >= 2048 ? 4 : size >= 1024 ? 3 : 2; let sumA = 0; for (const p of pp) sumA += (p.w + 1e-4) * (p.h + 1e-4);
  let scale = texelHint || Math.sqrt((size * size * 0.62) / sumA); const order = pp.map((_, i) => i).sort((a, b) => pp[b].h - pp[a].h);
  // A patch smaller than a couple of texels would get no paint at all (and show as a dark speck), so tiny
  // patches are stretched to at least MIN texels each way; at that size the stretch can't be seen.
  const MIN = 2.5, ku = new Float64Array(pp.length), kv = new Float64Array(pp.length);
  const stretch = () => { for (let i = 0; i < pp.length; i++) { ku[i] = Math.min(16, Math.max(1, MIN / Math.max(1e-9, pp[i].w * scale))); kv[i] = Math.min(16, Math.max(1, MIN / Math.max(1e-9, pp[i].h * scale))); } };
  let place;
  for (let tries = 0; tries < 40; tries++) {
    place = new Array(pp.length); let x = 0, y = 0, rowH = 0, ok = true; stretch();
    for (const i of order) {
      const w = Math.ceil(pp[i].w * scale * ku[i]) + pad * 2, h = Math.ceil(pp[i].h * scale * kv[i]) + pad * 2;
      if (x + w > size) { x = 0; y += rowH; rowH = 0; }
      if (y + h > size || w > size) { ok = false; break; }
      place[i] = [x, y]; x += w; rowH = Math.max(rowH, h);
    }
    if (ok) break; scale *= 0.94;
  }
  for (let i = 0; i < pp.length; i++) {
    const P = pp[i]; const [px, py] = place[i]; const map = new Map();
    for (const t of P.tris) for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k]; let o = map.get(vi);
      if (o === undefined) {
        o = remap.length; map.set(vi, o); remap.push(vi); const [lu, lv] = P.local.get(vi);
        uvs.push((px + pad + (lu - P.minU) * scale * ku[i]) / size, (py + pad + (lv - P.minV) * scale * kv[i]) / size);
      }
      outIdx[t * 3 + k] = o;
    }
  }
  return { remap: Int32Array.from(remap), uv: Float32Array.from(uvs), index: outIdx, patches: pp.length, scale };
}
