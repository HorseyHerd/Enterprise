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
