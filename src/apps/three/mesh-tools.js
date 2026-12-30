// More modeling tools for editable meshes ({ v: [[x, y, z]], f: [[point indices]] }, optional per-edge settings m.ed):
// bridge, poke, wedge, point chamfer, collapse, connect, multi-cut, slice, mirror and symmetrize, reduce,
// creases and hard or soft edges, and joining or splitting whole shapes.
// Every tool changes the mesh in place and returns what to select next, or { error } with a sentence for the person.
import * as M from './mesh.js';
import { carryUVs, ensureUV } from './uv.js';

const { sub, add, mul, dot, cross, len, norm, lerp } = M.vec;
const AX = { x: 0, y: 1, z: 2 };

/* ============================== Helpers ============================== */
function unionFind(items) {
  const parent = new Map(items.map((x) => [x, x]));
  const find = (x) => { let r = x; while (parent.get(r) !== r) r = parent.get(r); while (parent.get(x) !== r) { const n = parent.get(x); parent.set(x, r); x = n; } return r; };
  return { find, union: (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); } };
}
/** Selected faces split into groups that touch along edges. */
export function faceRegions(m, faces) {
  const list = [...faces].filter((fi) => m.f[fi]); const set = new Set(list); const uf = unionFind(list);
  for (const e of M.edgeMap(m).values()) { const fs = e.faces.filter((x) => set.has(x)); for (let i = 1; i < fs.length; i++) uf.union(fs[0], fs[i]); }
  const groups = new Map(); for (const fi of list) { const r = uf.find(fi); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(fi); }
  return [...groups.values()];
}
/** The borders of a group of faces as closed loops of points, each running the way the faces run it. Null if a border touches itself. */
export function regionLoops(m, faces) {
  const dir = new Map();
  for (const fi of faces) { const f = m.f[fi]; for (let i = 0; i < f.length; i++) dir.set(f[i] + ',' + f[(i + 1) % f.length], [f[i], f[(i + 1) % f.length]]); }
  const next = new Map();
  for (const [a, b] of dir.values()) { if (dir.has(b + ',' + a)) continue; if (next.has(a)) return null; next.set(a, b); }
  const loops = []; const seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue; const loop = []; let cur = start;
    while (cur !== undefined && !seen.has(cur)) { seen.add(cur); loop.push(cur); cur = next.get(cur); }
    if (cur !== start) return null;
    loops.push(loop);
  }
  return loops;
}
/** Area-weighted direction a group of faces faces. */
function regionNormal(m, faces) { let n = [0, 0, 0]; for (const fi of faces) n = add(n, M.faceNormalRaw(m, m.f[fi])); return norm(n); }
function centroid(m, idx) { let c = [0, 0, 0]; for (const i of idx) c = add(c, m.v[i]); return mul(c, 1 / Math.max(1, idx.length)); }
/** The direction a loop of points faces (like a face made from it). */
function loopNormal(m, loop) { return M.faceNormal(m, loop); }
/** Turn p around the line through o along unit axis k by th radians. */
function rotateAround(p, o, k, th) {
  const v = sub(p, o); const c = Math.cos(th), s = Math.sin(th);
  return add(o, add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))));
}
/** Insert new points into edges, in every face that uses them. splits: Map(edge key -> [{ t, i }] sorted by t, measured from the edge's lower-numbered point). */
function insertSplits(m, splits, only = null) {
  if (!splits.size) return;
  for (let fi = 0; fi < m.f.length; fi++) {
    if (only && !only.has(fi)) continue;
    const f = m.f[fi]; let changed = false; const out = [];
    for (let i = 0; i < f.length; i++) {
      const a = f[i], b = f[(i + 1) % f.length]; out.push(a);
      const s = splits.get(M.ekey(a, b)); if (!s) continue;
      changed = true; for (const x of a < b ? s : s.slice().reverse()) out.push(x.i);
    }
    if (changed) m.f[fi] = out;
  }
  if (m.ed?.size) for (const [k, s] of splits) {
    const d = m.ed.get(k); if (!d) continue; const [a, b] = M.ekeyVerts(k); const chain = [a, ...s.map((x) => x.i), b];
    m.ed.delete(k); for (let i = 0; i + 1 < chain.length; i++) m.ed.set(M.ekey(chain[i], chain[i + 1]), { ...d });
  }
}
/** Split face fi between two of its points, optionally through new points inside it (in order from va to vb). Returns the two face numbers, or null. */
export function splitFace(m, fi, va, vb, inner = []) {
  const f = m.f[fi]; if (!f) return null; const ia = f.indexOf(va), ib = f.indexOf(vb); if (ia < 0 || ib < 0 || ia === ib) return null;
  const k = f.length; if (!inner.length && ((ia + 1) % k === ib || (ib + 1) % k === ia)) return null; // already joined by an edge
  const p1 = []; for (let i = ia; ; i = (i + 1) % k) { p1.push(f[i]); if (i === ib) break; }
  const p2 = []; for (let i = ib; ; i = (i + 1) % k) { p2.push(f[i]); if (i === ia) break; }
  const A = p1.concat(inner.slice().reverse()), B = p2.concat(inner);
  if (A.length < 3 || B.length < 3) return null;
  m.f[fi] = A; m.f.push(B); return [fi, m.f.length - 1];
}
/** Whether point p (on or near the face's plane) is inside face f. */
function insideFace(m, f, p) {
  const n = M.faceNormal(m, f); const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
  const u = (ax + 1) % 3, w = (ax + 2) % 3; let inside = false;
  for (let i = 0, j = f.length - 1; i < f.length; j = i++) {
    const a = m.v[f[i]], b = m.v[f[j]];
    if ((a[w] > p[w]) !== (b[w] > p[w]) && p[u] < ((b[u] - a[u]) * (p[w] - a[w])) / (b[w] - a[w] + 1e-30) + a[u]) inside = !inside;
  }
  return inside;
}
/** Drop unused points and broken faces, and say where the faces in `track` ended up. */
function compactTracked(m, track) {
  const alive = m.f.map((f) => { const g = f.filter((v, i) => v !== f[(i + 1) % f.length]); return g.length >= 3 && new Set(g).size === g.length; });
  const newIdx = []; let n = 0; alive.forEach((a, i) => { newIdx[i] = a ? n++ : -1; });
  const remap = M.compact(m);
  return { remap, faces: new Set([...track].map((i) => newIdx[i]).filter((x) => x >= 0)) };
}
/** Selected edges as chains of points (closed loops or open runs). Null if the edges branch. */
function edgeChains(edges) {
  const adj = new Map(); const push = (a, b) => { if (!adj.has(a)) adj.set(a, []); adj.get(a).push(b); };
  for (const k of edges) { const [a, b] = M.ekeyVerts(k); push(a, b); push(b, a); }
  if ([...adj.values()].some((l) => l.length > 2)) return null;
  const seen = new Set(); const chains = [];
  const walk = (start) => { const chain = [start]; seen.add(start); let prev = -1, cur = start; for (;;) { const nx = adj.get(cur).find((w) => w !== prev && !seen.has(w)); if (nx === undefined) break; chain.push(nx); seen.add(nx); prev = cur; cur = nx; } return chain; };
  for (const [v, l] of adj) if (l.length === 1 && !seen.has(v)) chains.push({ pts: walk(v), closed: false });
  for (const v of adj.keys()) if (!seen.has(v)) chains.push({ pts: walk(v), closed: true });
  return chains;
}

/* ============================== Poke ============================== */
/** A point in the middle of each face, with triangles fanning out to it. offset moves the point out along the face. */
export function poke(m, faces, offset = 0) {
  const out = new Set(); const extra = [];
  for (const fi of faces) {
    const f = m.f[fi]; if (!f) continue; const ci = m.v.length; m.v.push(add(M.faceCenter(m, f), mul(M.faceNormal(m, f), offset)));
    const tris = f.map((a, i) => [a, f[(i + 1) % f.length], ci]); m.f[fi] = tris[0]; out.add(fi); extra.push(...tris.slice(1));
  }
  const start = m.f.length; m.f.push(...extra); for (let i = start; i < m.f.length; i++) out.add(i);
  return { faces: out };
}

/* ============================== Bridge ============================== */
/** Openings to bridge from a selection: two groups of faces (they are removed) or two open borders picked as edges. */
function bridgeEnds(m, sel) {
  if (sel.mode === 'face') {
    const regions = faceRegions(m, sel.faces);
    if (regions.length !== 2) return { error: 'Select two separate groups of faces to bridge, such as the ends of two tubes.' };
    const loops = regions.map((r) => regionLoops(m, r));
    if (loops.some((l) => !l || l.length !== 1)) return { error: 'Each group of faces needs one border without holes to bridge.' };
    const ends = loops.map((l, i) => ({ pts: l[0], closed: true, n: regionNormal(m, regions[i]) }));
    const del = new Set(regions.flat()); m.f = m.f.filter((_, i) => !del.has(i));
    const remap = M.compact(m); for (const e of ends) e.pts = e.pts.map((i) => remap[i]);
    return { ends };
  }
  const edges = sel.mode === 'edge' ? sel.edges : M.convertSelection(m, sel, 'edge').edges;
  const em = M.edgeMap(m); const chains = edgeChains(edges);
  if (!chains || chains.length !== 2) return { error: 'Select two open borders (the edges around two holes) to bridge them.' };
  for (const c of chains) {
    // each chain runs the way a face filling its opening would: against the face already beside its first edge
    const segs = c.closed ? c.pts.length : c.pts.length - 1;
    for (let i = 0; i < segs; i++) if (em.get(M.ekey(c.pts[i], c.pts[(i + 1) % c.pts.length]))?.faces.length !== 1) return { error: 'Bridge works on open borders: pick edges around holes, or two faces.' };
    const a = c.pts[0], b = c.pts[1]; const f = m.f[em.get(M.ekey(a, b)).faces[0]]; const ia = f.indexOf(a);
    if (f[(ia + 1) % f.length] === b) c.pts.reverse();
    c.n = c.pts.length >= 3 ? loopNormal(m, c.pts) : [0, 0, 0];
  }
  if (chains[0].closed !== chains[1].closed) return { error: 'Pick two closed loops, or two open runs of edges.' };
  return { ends: chains };
}
/** Join two openings with new faces. divisions: rings in between; curve: 0 straight to 1 a smooth bend; twist: turns the joining. */
export function bridge(m, sel, { divisions = 0, curve = 0, twist = 0 } = {}) {
  const r = bridgeEnds(m, sel); if (r.error) return r;
  const [A, B] = r.ends; const nA = A.pts.length, nB = B.pts.length; const closed = A.closed;
  if (nA < 2 || nB < 2) return { error: 'Those openings are too small to bridge.' };
  const pa = (i) => m.v[A.pts[((i % nA) + nA) % nA]];
  const start = m.f.length; const out = new Set();
  if (nA === nB) {
    const n = nA;
    // B runs the other way round: point i of A meets point (o - i) of B
    let best = 0;
    if (closed) { let bestD = Infinity; for (let o = 0; o < n; o++) { let d = 0; for (let i = 0; i < n; i++) { const q = sub(pa(i), m.v[B.pts[(((o - i) % n) + n) % n]]); d += dot(q, q); } if (d < bestD) { bestD = d; best = o; } } best += Math.round(twist); }
    const bi = (i) => (closed ? B.pts[(((best - i) % n) + n) % n] : B.pts[n - 1 - i]);
    const D = Math.max(0, Math.round(divisions)); const rings = [A.pts.slice()];
    if (D) {
      const ca = centroid(m, A.pts), cb = centroid(m, B.pts); const L = len(sub(cb, ca)) * Math.max(0, curve);
      const ta = mul(A.n, L), tb = mul(B.n, -L); // leave A along its facing, arrive at B against its facing
      for (let d = 1; d <= D; d++) {
        const t = d / (D + 1); const h00 = 2 * t ** 3 - 3 * t ** 2 + 1, h10 = t ** 3 - 2 * t ** 2 + t, h01 = -2 * t ** 3 + 3 * t ** 2, h11 = t ** 3 - t ** 2;
        const ring = [];
        for (let i = 0; i < n; i++) { const p0 = m.v[A.pts[i]], p1 = m.v[bi(i)]; const p = curve > 0 ? add(add(mul(p0, h00), mul(ta, h10)), add(mul(p1, h01), mul(tb, h11))) : lerp(p0, p1, t); ring.push(m.v.length); m.v.push(p); }
        rings.push(ring);
      }
    }
    rings.push(Array.from({ length: n }, (_, i) => bi(i)));
    const segs = closed ? n : n - 1;
    for (let d = 0; d + 1 < rings.length; d++) for (let i = 0; i < segs; i++) { const j = (i + 1) % n; m.f.push([rings[d][i], rings[d][j], rings[d + 1][j], rings[d + 1][i]]); }
  } else {
    // different numbers of points: zip the two sides together with triangles, keeping pace along their lengths
    const order = (pts, rev, from) => { const k = pts.length; const o = []; for (let i = 0; i < k; i++) o.push(pts[(((rev ? from - i : from + i) % k) + k) % k]); return o; };
    let from = 0; if (closed) { let bd = Infinity; B.pts.forEach((p, j) => { const q = sub(m.v[p], pa(0)); const d = dot(q, q); if (d < bd) { bd = d; from = j; } }); } else from = nB - 1;
    const a = A.pts.slice(), b = order(B.pts, true, from);
    const params = (pts) => { const t = [0]; let tot = 0; const k = pts.length; const segs = closed ? k : k - 1; for (let i = 0; i < segs; i++) { tot += len(sub(m.v[pts[(i + 1) % k]], m.v[pts[i]])); t.push(tot); } return t.map((x) => x / (tot || 1)); };
    const ta = params(a), tb = params(b); const ea = closed ? nA : nA - 1, eb = closed ? nB : nB - 1;
    let i = 0, j = 0; const at = (arr, k) => arr[k % arr.length];
    while (i < ea || j < eb) {
      if (j >= eb || (i < ea && ta[i + 1] <= tb[j + 1])) { m.f.push([at(a, i), at(a, i + 1), at(b, j)]); i++; }
      else { m.f.push([at(a, i), at(b, j + 1), at(b, j)]); j++; }
    }
  }
  for (let k = start; k < m.f.length; k++) out.add(k);
  return { faces: out };
}

/* ============================== Wedge ============================== */
/** The border edge a wedge turns around by default: the lowest one. */
export function wedgeHinge(m, faces) {
  const regions = faceRegions(m, faces); if (regions.length !== 1) return 0;
  const loops = regionLoops(m, regions[0]); if (!loops || loops.length !== 1) return 0;
  const L = loops[0]; let best = 0, bestY = Infinity;
  L.forEach((a, i) => { const y = (m.v[a][1] + m.v[L[(i + 1) % L.length]][1]) / 2; if (y < bestY - 1e-9) { bestY = y; best = i; } });
  return best;
}
/** Swing faces out around one of their border edges, like a bent arm or a curved pipe. hinge: which border edge (a number around the border). */
export function wedge(m, faces, { angle = 90, divisions = 6, hinge = 0 } = {}) {
  const regions = faceRegions(m, faces); if (regions.length !== 1) return { error: 'Select one connected group of faces to wedge.' };
  const loops = regionLoops(m, regions[0]); if (!loops || loops.length !== 1) return { error: 'The faces to wedge need one border without holes.' };
  const L = loops[0]; const n = L.length; const hi = ((Math.round(hinge) % n) + n) % n;
  const h0 = L[hi], h1 = L[(hi + 1) % n]; const p0 = m.v[h0];
  let axis = norm(sub(m.v[h1], p0)); if (len(axis) < 0.5) return { error: 'That hinge edge has no length.' };
  const verts = new Set(); for (const fi of regions[0]) for (const v of m.f[fi]) verts.add(v);
  const rn = regionNormal(m, regions[0]); const arm = sub(centroid(m, [...verts]), p0); const r = sub(arm, mul(axis, dot(arm, axis)));
  if (dot(cross(axis, r), rn) < 0) axis = mul(axis, -1); // swing out the way the faces face
  const D = Math.max(1, Math.round(divisions)); const total = (angle * Math.PI) / 180;
  const rings = [new Map([...verts].map((v) => [v, v]))];
  for (let d = 1; d <= D; d++) {
    const th = (total * d) / D; const map = new Map();
    for (const v of verts) { if (v === h0 || v === h1) { map.set(v, v); continue; } map.set(v, m.v.length); m.v.push(rotateAround(m.v[v], p0, axis, th)); }
    rings.push(map);
  }
  const walls = [];
  for (let i = 0; i < n; i++) {
    if (i === hi) continue; const x = L[i], y = L[(i + 1) % n];
    for (let d = 1; d <= D; d++) {
      const q = [rings[d - 1].get(x), rings[d - 1].get(y), rings[d].get(y), rings[d].get(x)];
      const face = q.filter((v, k) => v !== q[(k + q.length - 1) % q.length]); if (face.length >= 3) walls.push(face);
    }
  }
  const moved = new Set(); for (const fi of regions[0]) { m.f[fi] = m.f[fi].map((v) => rings[D].get(v)); moved.add(fi); }
  m.f.push(...walls);
  return { faces: compactTracked(m, moved).faces };
}

/* ============================== Chamfer points ============================== */
/** Cut off corners: each selected point becomes a small face. width: how far along each edge the cut starts. */
export function chamferVerts(m, verts, width = 0.1) {
  const set = new Set(verts); if (!set.size) return { faces: new Set() };
  const memo = new Map();
  const pt = (v, u) => { const key = v + ',' + u; let j = memo.get(key); if (j === undefined) { const d = len(sub(m.v[u], m.v[v])); const t = d > 1e-12 ? Math.min(0.49, width / d) : 0; j = m.v.length; m.v.push(lerp(m.v[v], m.v[u], t)); memo.set(key, j); } return j; };
  const nextOf = new Map();
  m.f = m.f.map((f) => {
    if (!f.some((v) => set.has(v))) return f; const out = []; const k = f.length;
    for (let i = 0; i < k; i++) {
      const v = f[i]; if (!set.has(v)) { out.push(v); continue; }
      const a = pt(v, f[(i - 1 + k) % k]), b = pt(v, f[(i + 1) % k]); out.push(a, b);
      if (!nextOf.has(v)) nextOf.set(v, new Map()); nextOf.get(v).set(a, b);
    }
    return out;
  });
  const start = m.f.length;
  for (const nx of nextOf.values()) {
    const heads = [...nx.keys()].filter((a) => ![...nx.values()].includes(a)); let cur = heads[0] ?? nx.keys().next().value;
    const chain = []; const seen = new Set();
    while (cur !== undefined && !seen.has(cur)) { seen.add(cur); chain.push(cur); cur = nx.get(cur); }
    if (chain.length >= 3) m.f.push(chain.reverse());
  }
  const caps = new Set(); for (let i = start; i < m.f.length; i++) caps.add(i);
  return { faces: compactTracked(m, caps).faces };
}

/* ============================== Collapse and target weld ============================== */
/** Each connected group of selected edges or faces shrinks to one point at its middle. */
export function collapse(m, sel) {
  const verts = [...M.selectedVerts(m, sel)]; if (!verts.length) return { verts: new Set() };
  const uf = unionFind(verts);
  if (sel.mode === 'edge') for (const k of sel.edges) { const [a, b] = M.ekeyVerts(k); uf.union(a, b); }
  else if (sel.mode === 'face') for (const fi of sel.faces) { const f = m.f[fi]; if (f) for (let i = 1; i < f.length; i++) uf.union(f[0], f[i]); }
  else for (let i = 1; i < verts.length; i++) uf.union(verts[0], verts[i]);
  const groups = new Map(); for (const v of verts) { const r = uf.find(v); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(v); }
  const rep = Int32Array.from(m.v.keys()); const kept = [];
  for (const g of groups.values()) { const keep = g[0]; m.v[keep] = centroid(m, g); for (const v of g) rep[v] = keep; kept.push(keep); }
  m.f = m.f.map((f) => f.map((i) => rep[i])); M.remapEdgeInfo(m, rep); const remap = M.compact(m);
  return { verts: new Set(kept.map((k) => remap[k]).filter((x) => x >= 0)) };
}
/** Move point src onto point dst and join them. */
export function targetWeld(m, src, dst) {
  if (src === dst || !m.v[src] || !m.v[dst]) return { error: 'Pick two different points.' };
  const rep = Int32Array.from(m.v.keys()); rep[src] = dst;
  m.f = m.f.map((f) => f.map((i) => rep[i])); M.remapEdgeInfo(m, rep); const remap = M.compact(m);
  return { verts: new Set([remap[dst]].filter((x) => x >= 0)) };
}

/* ============================== Connect and multi-cut ============================== */
/** Split faces between selected points, or between the middles of selected edges (an edge ring becomes a new loop). */
export function connect(m, sel) {
  let pts;
  const newEdges = new Set();
  if (sel.mode === 'edge') {
    const splits = new Map(); pts = new Set();
    for (const k of sel.edges) { const [a, b] = M.ekeyVerts(k); if (!m.v[a] || !m.v[b]) continue; const i = m.v.length; m.v.push(lerp(m.v[a], m.v[b], 0.5)); splits.set(k, [{ t: 0.5, i }]); pts.add(i); }
    insertSplits(m, splits);
  } else pts = M.selectedVerts(m, sel);
  const count = m.f.length;
  for (let fi = 0; fi < count; fi++) {
    const f = m.f[fi]; const corners = f.filter((v) => pts.has(v)); if (corners.length < 2) continue;
    if (corners.length === 2) { if (splitFace(m, fi, corners[0], corners[1])) newEdges.add(M.ekey(corners[0], corners[1])); continue; }
    // three or more: cut off each run between neighbors and keep the middle
    const k = f.length; const idx = corners.map((v) => f.indexOf(v)); const pieces = [];
    for (let c = 0; c < idx.length; c++) {
      const i0 = idx[c], i1 = idx[(c + 1) % idx.length]; const run = []; for (let i = i0; ; i = (i + 1) % k) { run.push(f[i]); if (i === i1) break; }
      if (run.length >= 3) { pieces.push(run); newEdges.add(M.ekey(run[0], run[run.length - 1])); }
    }
    if (!pieces.length) continue;
    m.f[fi] = corners; m.f.push(...pieces);
  }
  return { edges: newEdges };
}
/**
 * Cut along a path of picked spots: { kind: 'vert', i } | { kind: 'edge', k, t } (t from the edge's lower-numbered point) | { kind: 'face', fi, p } (a spot inside a face).
 * Spots in a row must share a face. Returns the new edges.
 */
export function knife(m, path) {
  const splits = new Map(); const vid = [];
  path.forEach((p, n) => {
    if (p.kind === 'vert') vid[n] = p.i;
    else if (p.kind === 'edge') {
      const [a, b] = M.ekeyVerts(p.k); if (!m.v[a] || !m.v[b]) { vid[n] = -1; return; }
      if (p.t <= 1e-3) { vid[n] = a; return; } if (p.t >= 1 - 1e-3) { vid[n] = b; return; }
      const list = splits.get(p.k) || []; const same = list.find((x) => Math.abs(x.t - p.t) < 1e-4); if (same) { vid[n] = same.i; return; }
      const i = m.v.length; m.v.push(lerp(m.v[a], m.v[b], p.t)); list.push({ t: p.t, i }); splits.set(p.k, list); vid[n] = i;
    } else { vid[n] = m.v.length; m.v.push(p.p.slice()); }
  });
  for (const l of splits.values()) l.sort((x, y) => x.t - y.t);
  insertSplits(m, splits);
  const inner = (n) => path[n].kind === 'face'; const made = [];
  let n = 0; while (n < path.length && inner(n)) n++;
  while (n < path.length) {
    let e = n + 1; const mid = []; while (e < path.length && inner(e)) { mid.push(vid[e]); e++; }
    if (e >= path.length) break;
    const va = vid[n], vb = vid[e];
    if (va >= 0 && vb >= 0 && va !== vb) {
      const cands = []; m.f.forEach((f, fi) => { if (f.includes(va) && f.includes(vb)) cands.push(fi); });
      const test = mid.length ? m.v[mid[0]] : lerp(m.v[va], m.v[vb], 0.5);
      const fi = cands.find((c) => { const f = m.f[c]; const k = f.length, ia = f.indexOf(va), ib = f.indexOf(vb); const adjacent = (ia + 1) % k === ib || (ib + 1) % k === ia; return (mid.length || !adjacent) && insideFace(m, f, test); })
        ?? cands.find((c) => { const f = m.f[c]; const k = f.length, ia = f.indexOf(va), ib = f.indexOf(vb); return mid.length || !((ia + 1) % k === ib || (ib + 1) % k === ia); });
      if (fi !== undefined && splitFace(m, fi, va, vb, mid)) { const chain = [va, ...mid, vb]; for (let i = 0; i + 1 < chain.length; i++) made.push([chain[i], chain[i + 1]]); }
    }
    n = e;
  }
  const remap = M.compact(m);
  return { edges: new Set(made.map(([a, b]) => [remap[a], remap[b]]).filter(([a, b]) => a >= 0 && b >= 0 && a !== b).map(([a, b]) => M.ekey(a, b))) };
}

/* ============================== Slice, mirror and symmetrize ============================== */
/**
 * Cut straight across the shape where an axis has the value `pos` (in the shape's own space).
 * keep: 'both' | 'above' (keep the side where the axis is bigger) | 'below'. faces: only cut these (default: everything).
 */
export function slice(m, { axis = 'x', pos = 0, keep = 'both', faces = null } = {}) {
  const a = AX[axis] ?? 0; const eps = 1e-6;
  const d = m.v.map((p) => p[a] - pos); const side = d.map((x) => (x > eps ? 1 : x < -eps ? -1 : 0));
  const targets = faces && faces.size ? new Set(faces) : null; const count0 = m.f.length;
  const cutPoint = (x, y) => { const [lo, hi] = x < y ? [x, y] : [y, x]; const t = d[lo] / (d[lo] - d[hi]); const i = m.v.length; m.v.push(lerp(m.v[lo], m.v[hi], t)); d.push(0); side.push(0); return { t, i }; };
  const splits = new Map();
  for (let fi = 0; fi < count0; fi++) {
    if (targets && !targets.has(fi)) continue; const f = m.f[fi];
    for (let i = 0; i < f.length; i++) { const x = f[i], y = f[(i + 1) % f.length]; if (side[x] * side[y] >= 0) continue; const k = M.ekey(x, y); if (!splits.has(k)) splits.set(k, [cutPoint(x, y)]); }
  }
  insertSplits(m, splits);
  const cut = new Set();
  const crossing = (f) => f.some((v) => side[v] > 0) && f.some((v) => side[v] < 0);
  for (let fi = 0; fi < count0; fi++) {
    if (targets && !targets.has(fi)) continue; const f = m.f[fi]; if (!crossing(f)) continue;
    const on = f.filter((v) => side[v] === 0);
    if (on.length === 2) { if (splitFace(m, fi, on[0], on[1])) cut.add(M.ekey(on[0], on[1])); continue; }
    // a bent face that crosses more than once: cut its triangles instead
    const tris = M.triangulate(m, f); m.f[fi] = tris[0]; const ids = [fi]; for (const t of tris.slice(1)) { ids.push(m.f.length); m.f.push(t); }
    const local = new Map(); const only = new Set(ids);
    for (const ti of ids) { const t = m.f[ti]; for (let i = 0; i < t.length; i++) { const x = t[i], y = t[(i + 1) % t.length]; if (side[x] * side[y] >= 0) continue; const k = M.ekey(x, y); if (!local.has(k) && !splits.has(k)) local.set(k, [cutPoint(x, y)]); } }
    insertSplits(m, local, only);
    for (const ti of ids) { const t = m.f[ti]; if (!crossing(t)) continue; const o = t.filter((v) => side[v] === 0); if (o.length === 2 && splitFace(m, ti, o[0], o[1])) cut.add(M.ekey(o[0], o[1])); }
  }
  if (keep === 'above' || keep === 'below') {
    const drop = keep === 'above' ? -1 : 1;
    m.f = m.f.filter((f) => !(f.some((v) => side[v] === drop) && f.every((v) => side[v] === drop || side[v] === 0)));
  }
  const remap = M.compact(m);
  const edges = new Set(); for (const k of cut) { const [x, y] = M.ekeyVerts(k); const nx = remap[x], ny = remap[y]; if (nx >= 0 && ny >= 0) edges.add(M.ekey(nx, ny)); }
  return { edges };
}
/** Add a mirror image of the whole shape across the plane at 0 on an axis, joining points that sit on that plane. */
export function mirrorMesh(m, { axis = 'x', merge = true, tol = 1e-4 } = {}) {
  const a = AX[axis] ?? 0; const n = m.v.length; const map = new Int32Array(n);
  for (let i = 0; i < n; i++) { if (merge && Math.abs(m.v[i][a]) <= tol) { map[i] = i; m.v[i][a] = 0; } else { const q = m.v[i].slice(); q[a] = -q[a]; map[i] = m.v.length; m.v.push(q); } }
  const count = m.f.length; const out = new Set(); const uvOn = M.hasUV(m); const copyOf = new Map();
  for (let fi = 0; fi < count; fi++) {
    const f = m.f[fi]; if (f.every((i) => map[i] === i)) continue; m.f.push(f.map((i) => map[i]).reverse()); out.add(m.f.length - 1);
    if (uvOn) m.fu.push(m.fu[fi].map((j, k) => { if (map[f[k]] === f[k]) return j; let c = copyOf.get(j); if (c === undefined) { c = m.uv.length; m.uv.push(m.uv[j].slice()); copyOf.set(j, c); } return c; }).reverse()); // the mirror image lies on the same UVs
  }
  if (uvOn) m.uvFresh = true;
  if (m.ed?.size) for (const [k, dd] of [...m.ed]) { const [x, y] = M.ekeyVerts(k); if (x < n && y < n) m.ed.set(M.ekey(map[x], map[y]), { ...dd }); }
  return { faces: out };
}
/** Make both sides the same: keep one side ('+' or '-') of an axis and mirror it over the other. */
export function symmetrize(m, { axis = 'x', keep = '+' } = {}) {
  const a = AX[axis] ?? 0; const b = M.bounds(m); const tol = Math.max(1e-5, Math.max(...b.size) * 1e-4);
  for (const p of m.v) if (Math.abs(p[a]) <= tol) p[a] = 0; // points already close to the middle sit on it
  const before = M.hasUV(m) ? M.cloneMesh(m) : null;
  slice(m, { axis, pos: 0, keep: keep === '-' ? 'below' : 'above' });
  if (before) carryUVs(before, m);
  if (!m.f.length) return { error: `Nothing is on the ${keep === '-' ? 'minus' : 'plus'} side of ${axis.toUpperCase()} to copy.` };
  mirrorMesh(m, { axis, merge: true, tol });
  return { faces: new Set() };
}

/* ============================== Reduce ============================== */
/** A simple binary heap of { cost } entries. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(x) { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].cost <= x.cost) break; a[i] = a[p]; i = p; } a[i] = x; }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop(); if (!a.length) return top;
    let i = 0; const n = a.length;
    for (;;) { const l = 2 * i + 1, r = l + 1; let s = i; let sc = last.cost; if (l < n && a[l].cost < sc) { s = l; sc = a[l].cost; } if (r < n && a[r].cost < sc) s = r; if (s === i) break; a[i] = a[s]; i = s; }
    a[i] = last; return top;
  }
}
/**
 * Fewer faces with the same overall shape: edges collapse where that changes the surface least.
 * keep: the share of triangles to keep (0.02 to 1). Open borders stay in place. quads: join triangles back into four-sided faces where they are flat.
 */
export function reduce(m, { keep = 0.5, quads = true } = {}) {
  const tris = []; for (const f of m.f) for (const t of M.triangulate(m, f)) tris.push(t.slice());
  const before = tris.length; const target = Math.max(4, Math.floor(before * Math.min(1, Math.max(0.02, keep))));
  if (target >= before) return { faces: new Set(), note: 'Nothing to reduce.' };
  const V = m.v.map((p) => p.slice()); const nv = V.length;
  const Q = Array.from({ length: nv }, () => new Float64Array(10));
  const addQ = (q, a, b, c, d, w) => { q[0] += w * a * a; q[1] += w * a * b; q[2] += w * a * c; q[3] += w * a * d; q[4] += w * b * b; q[5] += w * b * c; q[6] += w * b * d; q[7] += w * c * c; q[8] += w * c * d; q[9] += w * d * d; };
  const vt = Array.from({ length: nv }, () => new Set()); const alive = new Uint8Array(tris.length).fill(1);
  const ecount = new Map();
  tris.forEach((t, ti) => {
    for (const v of t) vt[v].add(ti);
    for (let i = 0; i < 3; i++) { const k = M.ekey(t[i], t[(i + 1) % 3]); ecount.set(k, (ecount.get(k) || 0) + 1); }
    const n = cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]])); const area = len(n); if (area < 1e-20) return;
    const nn = mul(n, 1 / area); const d = -dot(nn, V[t[0]]); for (const v of t) addQ(Q[v], nn[0], nn[1], nn[2], d, area);
  });
  // open borders: a steep plane along each border edge keeps the border where it is
  tris.forEach((t) => {
    const n = norm(cross(sub(V[t[1]], V[t[0]]), sub(V[t[2]], V[t[0]]))); if (!(len(n) > 0.5)) return;
    for (let i = 0; i < 3; i++) { const a = t[i], b = t[(i + 1) % 3]; if (ecount.get(M.ekey(a, b)) !== 1) continue; const e = sub(V[b], V[a]); const pn = norm(cross(e, n)); if (!(len(pn) > 0.5)) continue; const d = -dot(pn, V[a]); const w = 100 * dot(e, e) + 1e-12; addQ(Q[a], pn[0], pn[1], pn[2], d, w); addQ(Q[b], pn[0], pn[1], pn[2], d, w); }
  });
  const cost = (q, p) => { const [x, y, z] = p; return q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y + q[7] * z * z + 2 * q[8] * z + q[9]; };
  const place = (a, b) => {
    const q = new Float64Array(10); for (let i = 0; i < 10; i++) q[i] = Q[a][i] + Q[b][i];
    const A = [[q[0], q[1], q[2]], [q[1], q[4], q[5]], [q[2], q[5], q[7]]]; const r = [-q[3], -q[6], -q[8]];
    const det = A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    const cands = [V[a], V[b], lerp(V[a], V[b], 0.5)];
    const scale = Math.max(1e-12, Math.abs(q[0]) + Math.abs(q[4]) + Math.abs(q[7]));
    if (Math.abs(det) > 1e-9 * scale ** 3) {
      const inv = (c) => { const m3 = A.map((row) => row.slice()); for (let i = 0; i < 3; i++) m3[i][c] = r[i]; return (m3[0][0] * (m3[1][1] * m3[2][2] - m3[1][2] * m3[2][1]) - m3[0][1] * (m3[1][0] * m3[2][2] - m3[1][2] * m3[2][0]) + m3[0][2] * (m3[1][0] * m3[2][1] - m3[1][1] * m3[2][0])) / det; };
      const p = [inv(0), inv(1), inv(2)]; const span = len(sub(V[a], V[b])) * 2 + 1e-9;
      if (p.every(Number.isFinite) && len(sub(p, cands[2])) <= span) cands.unshift(p); // only nearby answers
    }
    let best = null, bc = Infinity; for (const p of cands) { const c = cost(q, p); if (c < bc) { bc = c; best = p; } }
    return { p: best, cost: Math.max(0, bc) };
  };
  const ver = new Uint32Array(nv); const dead = new Uint8Array(nv); const heap = new Heap();
  const pushEdge = (a, b) => { const { p, cost: c } = place(a, b); heap.push({ cost: c, a, b, va: ver[a], vb: ver[b], p }); };
  for (const k of ecount.keys()) { const [a, b] = M.ekeyVerts(k); pushEdge(a, b); }
  const ring = (v) => { const s = new Set(); for (const ti of vt[v]) for (const w of tris[ti]) if (w !== v) s.add(w); return s; };
  const edgeTris = (a, b) => { let n = 0; for (const ti of vt[a]) if (tris[ti].includes(b)) n++; return n; };
  const onBorder = (v) => { for (const w of ring(v)) if (edgeTris(v, w) === 1) return true; return false; };
  const triN = (t, sub1, p) => { const P = t.map((w) => (w === sub1 ? p : V[w])); return cross(sub(P[1], P[0]), sub(P[2], P[0])); };
  let live = before;
  while (live > target && heap.size) {
    const c = heap.pop(); const { a, b } = c;
    if (dead[a] || dead[b] || c.va !== ver[a] || c.vb !== ver[b]) continue;
    const shared = edgeTris(a, b); if (!shared) continue;
    // keep the surface in one piece: the two points may only share the neighbors of the triangles between them
    const ra = ring(a), rb = ring(b); let common = 0; for (const w of ra) if (rb.has(w)) common++;
    if (common !== shared) continue;
    if (shared === 2 && onBorder(a) && onBorder(b)) continue; // would pinch two borders together
    // no triangle may flip over
    let flips = false;
    for (const v of [a, b]) for (const ti of vt[v]) { const t = tris[ti]; if (t.includes(a) && t.includes(b)) continue; const n0 = norm(triN(t, -1, null)), n1 = triN(t, v, c.p); const l1 = len(n1); if (l1 < 1e-20 || dot(n0, mul(n1, 1 / l1)) < 0.2) { flips = true; break; } }
    if (flips) continue;
    for (const ti of [...vt[b]]) {
      const t = tris[ti];
      if (t.includes(a)) { alive[ti] = 0; live--; for (const w of t) vt[w].delete(ti); continue; }
      t[t.indexOf(b)] = a; vt[a].add(ti);
    }
    vt[b].clear(); dead[b] = 1; V[a] = c.p; for (let i = 0; i < 10; i++) Q[a][i] += Q[b][i]; ver[a]++;
    for (const w of ring(a)) { ver[w]++; }
    for (const w of ring(a)) pushEdge(a, w);
    for (const w of ring(a)) for (const x of ring(w)) if (x !== a && x > w) pushEdge(w, x);
  }
  m.v = V; m.f = tris.filter((_, i) => alive[i]); delete m.ed; M.compact(m);
  if (quads) M.trisToQuads(m, 25);
  return { faces: new Set(), note: `${before.toLocaleString()} triangles became ${live.toLocaleString()}` };
}

/* ============================== Creases and hard or soft edges ============================== */
/** Set how sharp smoothing keeps the edges: 0 = no crease, 1 = always sharp. */
export function crease(m, edges, amount = 1) { M.setEdgeInfo(m, edges, { c: Math.max(0, Math.min(1, amount)) }); return { edges: new Set(edges) }; }
/** Shade edges sharp (hard), blended (soft), or by the shape's angle setting (auto). */
export function hardness(m, edges, how = 'hard') { M.setEdgeInfo(m, edges, { h: how === 'hard' ? 1 : how === 'soft' ? -1 : 0 }); return { edges: new Set(edges) }; }

/* ============================== Whole shapes ============================== */
/** Pieces that do not touch each other, as separate meshes (with their edge settings). */
export function looseParts(m) {
  const uf = unionFind(m.v.map((_, i) => i)); for (const f of m.f) for (let i = 1; i < f.length; i++) uf.union(f[0], f[i]);
  const groups = new Map(); m.f.forEach((f, fi) => { const r = uf.find(f[0]); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(fi); });
  return [...groups.values()].map((fs) => {
    const part = { v: m.v.map((p) => p.slice()), f: fs.map((fi) => m.f[fi].slice()) };
    if (m.ed?.size) part.ed = new Map([...m.ed].map(([k, d]) => [k, { ...d }]));
    if (m.uv && m.fu) { part.uv = m.uv.map((q) => q.slice()); part.fu = fs.map((fi) => (m.fu[fi] ? m.fu[fi].slice() : null)); }
    M.compact(part); return part;
  });
}
/** One mesh from several, each moved by its 4x4 matrix (column-major array, as three.js stores it). */
export function combineMeshes(list) {
  const out = { v: [], f: [] }; const anyUV = list.some(({ mesh }) => mesh.uv && mesh.fu); if (anyUV) { out.uv = []; out.fu = []; }
  for (const { mesh, matrix } of list) {
    const o = out.v.length; const e = matrix;
    if (anyUV) { const uo = out.uv.length; const has = mesh.uv && mesh.fu && mesh.fu.length === mesh.f.length; if (has) for (const q of mesh.uv) out.uv.push(q.slice()); mesh.f.forEach((f, fi) => out.fu.push(has && mesh.fu[fi] ? mesh.fu[fi].map((j) => j + uo) : null)); }
    for (const [x, y, z] of mesh.v) out.v.push(e ? [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]] : [x, y, z]);
    const flip = e && e[0] * (e[5] * e[10] - e[9] * e[6]) - e[4] * (e[1] * e[10] - e[9] * e[2]) + e[8] * (e[1] * e[6] - e[5] * e[2]) < 0; // a mirrored shape turns inside out unless its faces flip
    for (const f of mesh.f) { const g = f.map((i) => i + o); out.f.push(flip ? g.reverse() : g); }
    if (flip && anyUV) for (let k = out.fu.length - mesh.f.length; k < out.fu.length; k++) if (out.fu[k]) out.fu[k].reverse();
    if (mesh.ed?.size) { if (!out.ed) out.ed = new Map(); for (const [k, d] of mesh.ed) { const [a, b] = M.ekeyVerts(k); out.ed.set(M.ekey(a + o, b + o), { ...d }); } }
  }
  if (anyUV) ensureUV(out); // shapes that had no UVs keep the box projection they were shown with
  return out;
}
