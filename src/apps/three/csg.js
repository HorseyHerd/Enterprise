// Constructive solid geometry (union / subtract / intersect) on triangle meshes using BSP trees.
// Works on any closed mesh; inputs are converted to world-space polygons, combined, and turned back into a BufferGeometry.
import * as THREE from 'three';

const EPS = 1e-5;
const COPLANAR = 0, FRONT = 1, BACK = 2, SPANNING = 3;

class Vtx {
  constructor(p, n, uv) { this.p = p; this.n = n; this.uv = uv; }
  clone() { return new Vtx(this.p.clone(), this.n.clone(), this.uv.clone()); }
  flip() { this.n.negate(); }
  lerp(o, t) { return new Vtx(this.p.clone().lerp(o.p, t), this.n.clone().lerp(o.n, t), this.uv.clone().lerp(o.uv, t)); }
}

class Plane {
  constructor(n, w) { this.n = n; this.w = w; }
  static from(a, b, c) { const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)); if (n.lengthSq() < 1e-20) return null; n.normalize(); return new Plane(n, n.dot(a)); }
  clone() { return new Plane(this.n.clone(), this.w); }
  flip() { this.n.negate(); this.w = -this.w; }
  // Sort a polygon into the lists, splitting it if it spans the plane.
  split(poly, cFront, cBack, front, back) {
    let type = 0; const types = [];
    for (const v of poly.vs) { const t = this.n.dot(v.p) - this.w; const ty = t < -EPS ? BACK : t > EPS ? FRONT : COPLANAR; type |= ty; types.push(ty); }
    if (type === COPLANAR) (this.n.dot(poly.plane.n) > 0 ? cFront : cBack).push(poly);
    else if (type === FRONT) front.push(poly);
    else if (type === BACK) back.push(poly);
    else {
      const f = [], b = []; const vs = poly.vs;
      for (let i = 0; i < vs.length; i++) {
        const j = (i + 1) % vs.length; const ti = types[i], tj = types[j], vi = vs[i], vj = vs[j];
        if (ti !== BACK) f.push(vi);
        if (ti !== FRONT) b.push(ti !== BACK ? vi.clone() : vi);
        if ((ti | tj) === SPANNING) { const t = (this.w - this.n.dot(vi.p)) / this.n.dot(new THREE.Vector3().subVectors(vj.p, vi.p)); const v = vi.lerp(vj, t); f.push(v); b.push(v.clone()); }
      }
      if (f.length >= 3) { const p = Poly.make(f, poly.shared); if (p) front.push(p); }
      if (b.length >= 3) { const p = Poly.make(b, poly.shared); if (p) back.push(p); }
    }
  }
}

class Poly {
  constructor(vs, shared, plane) { this.vs = vs; this.shared = shared; this.plane = plane; }
  static make(vs, shared) { const pl = Plane.from(vs[0].p, vs[1].p, vs[2].p); return pl ? new Poly(vs, shared, pl) : null; }
  clone() { return new Poly(this.vs.map((v) => v.clone()), this.shared, this.plane.clone()); }
  flip() { this.vs.reverse().forEach((v) => v.flip()); this.plane.flip(); }
}

class Node {
  constructor(polys) { this.plane = null; this.front = null; this.back = null; this.polys = []; if (polys) this.build(polys); }
  invert() {
    const stack = [this];
    while (stack.length) { const n = stack.pop(); for (const p of n.polys) p.flip(); n.plane?.flip(); const t = n.front; n.front = n.back; n.back = t; if (n.front) stack.push(n.front); if (n.back) stack.push(n.back); }
  }
  // Remove the parts of `polys` that are inside this BSP's solid (iterative to keep the stack shallow).
  clipPolygons(polys) {
    const out = []; const work = [[this, polys]];
    while (work.length) {
      const [n, list] = work.pop();
      if (!n.plane) { for (const p of list) out.push(p); continue; }
      const f = [], b = [];
      for (const p of list) n.plane.split(p, f, b, f, b);
      if (n.front) work.push([n.front, f]); else for (const p of f) out.push(p);
      if (n.back) work.push([n.back, b]); // with no back node, back polygons are inside the solid: dropped
    }
    return out;
  }
  clipTo(bsp) { const stack = [this]; while (stack.length) { const n = stack.pop(); n.polys = bsp.clipPolygons(n.polys); if (n.front) stack.push(n.front); if (n.back) stack.push(n.back); } }
  allPolygons() { const out = []; const stack = [this]; while (stack.length) { const n = stack.pop(); for (const p of n.polys) out.push(p); if (n.front) stack.push(n.front); if (n.back) stack.push(n.back); } return out; }
  build(polys) {
    // Iterative build so large meshes cannot overflow the call stack.
    const work = [[this, polys]];
    while (work.length) {
      const [node, list] = work.pop(); if (!list.length) continue;
      if (!node.plane) node.plane = list[0].plane.clone();
      const f = [], b = [];
      for (const p of list) node.plane.split(p, node.polys, node.polys, f, b);
      if (f.length) { node.front ||= new Node(); work.push([node.front, f]); }
      if (b.length) { node.back ||= new Node(); work.push([node.back, b]); }
    }
  }
}

/** BufferGeometry (+ world matrix) -> polygons */
function toPolys(geom, matrix, shared = 0) {
  const g = geom.index ? geom.toNonIndexed() : geom;
  const pos = g.attributes.position; const nor = g.attributes.normal; const uv = g.attributes.uv;
  if (!nor) g.computeVertexNormals();
  const N = g.attributes.normal; const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const polys = [];
  for (let i = 0; i < pos.count; i += 3) {
    const vs = [];
    for (let k = 0; k < 3; k++) {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i + k).applyMatrix4(matrix);
      const n = new THREE.Vector3().fromBufferAttribute(N, i + k).applyMatrix3(nm).normalize();
      const t = uv ? new THREE.Vector2().fromBufferAttribute(uv, i + k) : new THREE.Vector2();
      vs.push(new Vtx(p, n, t));
    }
    const poly = Poly.make(vs, shared); if (poly) polys.push(poly);
  }
  return polys;
}

/** polygons -> BufferGeometry (in the space given by `inverse`, usually the result object's local space) */
function fromPolys(polys, inverse) {
  const P = [], Nn = [], U = []; const nm = inverse ? new THREE.Matrix3().getNormalMatrix(inverse) : null;
  const push = (v) => { const p = inverse ? v.p.clone().applyMatrix4(inverse) : v.p; const n = nm ? v.n.clone().applyMatrix3(nm).normalize() : v.n; P.push(p.x, p.y, p.z); Nn.push(n.x, n.y, n.z); U.push(v.uv.x, v.uv.y); };
  for (const poly of polys) for (let i = 1; i < poly.vs.length - 1; i++) { push(poly.vs[0]); push(poly.vs[i]); push(poly.vs[i + 1]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

/**
 * Combine two meshes. a/b: { geometry: BufferGeometry, matrix: Matrix4 (world) }.
 * op: 'union' | 'subtract' | 'intersect'. Returns geometry expressed in `resultMatrix` space (defaults to a's matrix).
 */
export function csg(op, a, b, resultMatrix = a.matrix) {
  const triCount = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  if (triCount(a.geometry) + triCount(b.geometry) > 60000) throw new Error('These shapes are too detailed for a boolean (over 60,000 triangles). Lower their detail first.');
  const A = new Node(toPolys(a.geometry, a.matrix, 0)); const B = new Node(toPolys(b.geometry, b.matrix, 1));
  if (op === 'union') { A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.allPolygons()); }
  else if (op === 'subtract') { A.invert(); A.clipTo(B); B.clipTo(A); B.invert(); B.clipTo(A); B.invert(); A.build(B.allPolygons()); A.invert(); }
  else if (op === 'intersect') { A.invert(); B.clipTo(A); B.invert(); A.clipTo(B); B.clipTo(A); A.build(B.allPolygons()); A.invert(); }
  else throw new Error('Unknown boolean operation: ' + op);
  return fromPolys(A.allPolygons(), new THREE.Matrix4().copy(resultMatrix).invert());
}

/* ============================== Breaking a shape into pieces ============================== */
/** Is p inside the solid this BSP tree describes? (Behind a plane with nothing further back is inside.) */
function insideTree(node, p) {
  let n = node;
  while (n && n.plane) { const d = n.plane.n.dot(p) - n.plane.w; if (d >= 0) { if (!n.front) return false; n = n.front; } else { if (!n.back) return true; n = n.back; } }
  return false;
}
function seeded(seed) { let a = (Math.floor(seed) * 2654435761) >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const polyOf = (pts, n) => { const vs = pts.map((p) => new Vtx(p.clone(), n.clone(), new THREE.Vector2())); return Poly.make(vs, 1); };
/** A box as six outward-facing polygons. */
function boxCell(min, max) {
  const c = (x, y, z) => new THREE.Vector3(x ? max.x : min.x, y ? max.y : min.y, z ? max.z : min.z); const N = (x, y, z) => new THREE.Vector3(x, y, z);
  return [polyOf([c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)], N(1, 0, 0)), polyOf([c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)], N(-1, 0, 0)),
    polyOf([c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)], N(0, 1, 0)), polyOf([c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)], N(0, -1, 0)),
    polyOf([c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)], N(0, 0, 1)), polyOf([c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)], N(0, 0, -1))].filter(Boolean);
}
/** Cut a convex cell with a plane, keeping what is behind it, and close the cut. */
function clipCell(faces, plane, eps) {
  const kept = [];
  for (const poly of faces) { const f = [], b = []; plane.split(poly, b, b, f, b); for (const p of b) kept.push(p); }
  const tol = Math.max(EPS * 2, eps * 4); const on = []; for (const poly of kept) for (const v of poly.vs) if (Math.abs(plane.n.dot(v.p) - plane.w) < tol && !on.some((q) => q.distanceToSquared(v.p) < eps * eps)) on.push(v.p.clone());
  if (on.length >= 3) {
    const c = on.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(on.length);
    const u = new THREE.Vector3().subVectors(on[0], c).normalize(); const w = new THREE.Vector3().crossVectors(plane.n, u);
    on.sort((a, b) => Math.atan2(_d.subVectors(a, c).dot(w), _d.dot(u)) - Math.atan2(_d.subVectors(b, c).dot(w), _d.dot(u)));
    kept.push(new Poly(on.map((p) => new Vtx(p, plane.n.clone(), new THREE.Vector2())), 1, plane.clone())); // counterclockwise seen from outside
  }
  return kept;
}
const _d = new THREE.Vector3();
/**
 * Break a closed shape into pieces. The space around it is split into cells around random points inside it (a Voronoi pattern;
 * more, smaller pieces near `focus` when given), and each cell keeps the part of the shape that is inside it, with the cut closed.
 * geom: a BufferGeometry in the object's own space. Returns { pieces: [{ v, f, uv, fu, cut, center, volume }], total }:
 * each piece an editable mesh (points around its own middle, `center` in the object's space), `cut` the faces made by the cut.
 */
export function fracture(geom, { pieces = 12, seed = 1, focus = null, focusAmount = 0.6, maxTris = 30000 } = {}) {
  const polys = toPolys(geom, new THREE.Matrix4(), 0);
  if (polys.length > maxTris) throw new Error(`This shape is too detailed to break (${polys.length} triangles; at most ${maxTris}). Lower its detail first.`);
  const box = new THREE.Box3(); for (const p of polys) for (const v of p.vs) box.expandByPoint(v.p);
  const size = box.getSize(new THREE.Vector3()), diag = size.length() || 1, eps = diag * 1e-6;
  // Only a closed shape has an inside: every edge must be shared by two faces.
  const q = 1 / (diag * 1e-5); const key = (p) => `${Math.round(p.x * q)},${Math.round(p.y * q)},${Math.round(p.z * q)}`; const edges = new Map();
  for (const p of polys) for (let i = 0; i < p.vs.length; i++) { const a = key(p.vs[i].p), b = key(p.vs[(i + 1) % p.vs.length].p); if (a === b) continue; const k = a < b ? a + '|' + b : b + '|' + a; edges.set(k, (edges.get(k) || 0) + 1); }
  let open = 0; for (const n of edges.values()) if (n === 1) open++;
  if (polys.length < 4 || open > Math.max(2, edges.size * 0.01)) throw new Error('Only a closed shape can break: this one has open edges (like a flat plane). Give it thickness first, for example with a box.');
  const tree = new Node(polys.map((p) => p.clone()));
  // Points to break around, inside the shape.
  const r = seeded(seed); const seeds = []; const want = Math.max(2, Math.min(500, Math.round(pieces)));
  const f = focus ? new THREE.Vector3().fromArray(focus) : null; const sigma = diag * 0.18;
  const gauss = () => Math.sqrt(-2 * Math.log(1 - r() * 0.999999)) * Math.cos(2 * Math.PI * r());
  for (let tries = 0; seeds.length < want && tries < want * 400; tries++) {
    const p = f && r() < focusAmount ? new THREE.Vector3(f.x + gauss() * sigma, f.y + gauss() * sigma, f.z + gauss() * sigma) : new THREE.Vector3(box.min.x + r() * size.x, box.min.y + r() * size.y, box.min.z + r() * size.z);
    if (!box.containsPoint(p) || !insideTree(tree, p) || seeds.some((s) => s.distanceToSquared(p) < (diag * 1e-3) ** 2)) continue;
    seeds.push(p);
  }
  if (seeds.length < 2) throw new Error('This shape is too thin to break.');
  tree.invert(); // from here: what is outside the shape (so clipping keeps what is inside)
  const big = box.clone().expandByScalar(diag * 0.02 + 1e-4);
  const meshBoxes = polys.map((p) => { const b = new THREE.Box3(); for (const v of p.vs) b.expandByPoint(v.p); return b; });
  const out = []; let total = 0;
  for (let i = 0; i < seeds.length; i++) {
    const s = seeds[i]; let cell = boxCell(big.min, big.max);
    const order = seeds.map((p, j) => [j, p.distanceToSquared(s)]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]);
    for (const [j, d2] of order) {
      let rad = 0; for (const poly of cell) for (const v of poly.vs) rad = Math.max(rad, v.p.distanceToSquared(s));
      if (d2 / 4 > rad) break; // every remaining point is too far away to cut this cell
      const n = new THREE.Vector3().subVectors(seeds[j], s); const d = Math.sqrt(d2); n.divideScalar(d);
      cell = clipCell(cell, new Plane(n, n.dot(s) + d / 2), eps); if (cell.length < 4) break;
    }
    if (cell.length < 4) continue;
    const cb = new THREE.Box3(); for (const poly of cell) for (const v of poly.vs) cb.expandByPoint(v.p);
    const planes = cell.map((p) => p.plane.clone());
    // The shape's own faces, kept inside the cell.
    let part = []; for (let k = 0; k < polys.length; k++) if (meshBoxes[k].intersectsBox(cb)) part.push(polys[k].clone());
    for (const pl of planes) { const keep = []; for (const p of part) { const fr = []; pl.split(p, keep, keep, fr, keep); } part = keep; if (!part.length) break; }
    // The cell's faces, kept inside the shape: the cut.
    const caps = tree.clipPolygons(cell.map((p) => p.clone()));
    for (const c of caps) c.shared = 1;
    const all = part.concat(caps); if (all.length < 4) continue;
    const m = piece(all, diag); if (!m || m.volume < diag ** 3 * 1e-7) continue;
    total += m.volume; out.push(m);
  }
  return { pieces: out, total };
}
/** Polygons to an editable mesh around its middle: shared points, faces, UVs (the cut gets a flat projection). */
function piece(polys, diag) {
  let vol = 0; const cen = new THREE.Vector3(), t = new THREE.Vector3();
  for (const p of polys) for (let i = 1; i < p.vs.length - 1; i++) { const a = p.vs[0].p, b = p.vs[i].p, c = p.vs[i + 1].p; const v = a.dot(t.crossVectors(b, c)) / 6; vol += v; cen.addScaledVector(t.copy(a).add(b).add(c), v / 4); }
  if (vol <= 0) return null; cen.divideScalar(vol);
  // Points closer than `tol` are one point (looked up in a grid, neighbouring cells included).
  const tol = diag * 2e-6, q = 1 / (tol * 4); const grid = new Map(); const v = [], f = [], uv = [], fu = [], cut = [];
  const at = (p) => {
    const x = Math.floor(p.x * q), y = Math.floor(p.y * q), z = Math.floor(p.z * q);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(`${x + dx},${y + dy},${z + dz}`); if (!list) continue;
      for (const i of list) { const w = v[i]; if ((w[0] + cen.x - p.x) ** 2 + (w[1] + cen.y - p.y) ** 2 + (w[2] + cen.z - p.z) ** 2 <= tol * tol) return i; }
    }
    const i = v.length; v.push([p.x - cen.x, p.y - cen.y, p.z - cen.z]); const k = `${x},${y},${z}`; (grid.get(k) || grid.set(k, []).get(k)).push(i); return i;
  };
  const ax = new THREE.Vector3(), ay = new THREE.Vector3();
  for (const p of polys) {
    const face = [], cu = []; const isCut = p.shared === 1;
    if (isCut) { const n = p.plane.n; ax.set(Math.abs(n.y) < 0.9 ? 0 : 1, Math.abs(n.y) < 0.9 ? 1 : 0, 0).cross(n).normalize(); ay.crossVectors(n, ax); }
    for (const vt of p.vs) {
      const i = at(vt.p); if (face.length && face[face.length - 1] === i) continue; face.push(i);
      cu.push(uv.length); uv.push(isCut ? [vt.p.dot(ax) / diag + 0.5, vt.p.dot(ay) / diag + 0.5] : [vt.uv.x, vt.uv.y]);
    }
    while (face.length > 1 && face[0] === face[face.length - 1]) { face.pop(); cu.pop(); }
    if (new Set(face).size < 3) continue;
    if (isCut) cut.push(f.length); f.push(face); fu.push(cu);
  }
  if (f.length < 4) return null;
  mendEdges(v, f, fu, uv, diag * 2e-5);
  return { v, f, uv, fu, cut, center: cen.toArray(), volume: vol };
}
/** Where a point of one face sits in the middle of a neighbour's edge, put it in that edge too, so faces meet without cracks. */
function mendEdges(v, f, fu, uv, tol) {
  const key = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a); const use = new Map();
  for (const face of f) for (let i = 0; i < face.length; i++) { const k = key(face[i], face[(i + 1) % face.length]); use.set(k, (use.get(k) || 0) + 1); }
  for (let fi = 0; fi < f.length; fi++) {
    const face = f[fi], cu = fu[fi]; let nf = null, nu = null;
    for (let i = 0; i < face.length; i++) {
      const a = face[i], b = face[(i + 1) % face.length];
      if (nf) { nf.push(a); nu.push(cu[i]); }
      if (use.get(key(a, b)) !== 1) continue;
      const A = v[a], B = v[b]; const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2]; const L2 = dx * dx + dy * dy + dz * dz; if (L2 < tol * tol) continue;
      const hits = [];
      for (let k = 0; k < v.length; k++) {
        if (k === a || k === b) continue; const P = v[k]; const t = ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy + (P[2] - A[2]) * dz) / L2; if (t <= 1e-6 || t >= 1 - 1e-6) continue;
        const ex = A[0] + dx * t - P[0], ey = A[1] + dy * t - P[1], ez = A[2] + dz * t - P[2]; if (ex * ex + ey * ey + ez * ez < tol * tol) hits.push([t, k]);
      }
      if (!hits.length) continue;
      if (!nf) { nf = face.slice(0, i + 1); nu = cu.slice(0, i + 1); }
      hits.sort((x, y) => x[0] - y[0]); const ua = uv[cu[i]], ub = uv[cu[(i + 1) % face.length]];
      for (const [t, k] of hits) { nf.push(k); nu.push(uv.length); uv.push([ua[0] + (ub[0] - ua[0]) * t, ua[1] + (ub[1] - ua[1]) * t]); }
    }
    if (nf) { f[fi] = nf; fu[fi] = nu; }
  }
}
