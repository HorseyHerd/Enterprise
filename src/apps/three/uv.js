/* ============================== Texture coordinates (UVs) ==============================
   Works on the mesh format in mesh.js, whose optional m.uv (UV points) and m.fu (for each face, the UV point at each
   corner) hold a shape's texture layout. Here: projections, unfolding (a conformal start, then as rigid as possible),
   automatic seams, cutting and sewing, packing pieces ("shells") into the 0-1 square, texel density, distortion, and
   carrying a layout through modeling tools. Everything works on the shape's own points (object space). */
import * as M from './mesh.js';

const { sub, add, mul, dot, cross, len, norm } = M.vec;
const TAU = Math.PI * 2;
const AXES = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
const turn = (y, x) => { let a = Math.atan2(y, x) / TAU; if (a < 0) a += 1; return a >= 1 ? 0 : a; };

/* ============================== Basics ============================== */
/** A shape without its own UVs gets the box projection it is shown with, so editing starts from what is on screen. */
export function ensureUV(m) {
  if (M.hasUV(m)) return m;
  let only = null;
  if (m.uv && m.fu && m.fu.length === m.f.length) { only = new Set(); m.f.forEach((f, fi) => { if (!m.fu[fi] || m.fu[fi].length !== f.length) only.add(fi); }); }
  else if (m.fu) { delete m.uv; delete m.fu; }
  M.setCornerUVs(m, (fi, f) => { const n = M.faceNormal(m, f); return f.map((i) => M.boxUVOf(m.v[i], n)); }, only);
  return m;
}
const listOf = (m, faces) => (faces == null ? [...m.f.keys()] : [...faces]).filter((fi) => m.f[fi] && m.fu?.[fi]);
/** Signed area of a face in the layout (positive unless it is mirrored). */
export function uvArea(m, fi) { const fu = m.fu[fi]; let a = 0; for (let i = 0, n = fu.length; i < n; i++) { const p = m.uv[fu[i]], q = m.uv[fu[(i + 1) % n]]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
export const faceArea = (m, fi) => len(M.faceNormalRaw(m, m.f[fi])) / 2;
function unionFind(n) {
  const p = new Int32Array(n); for (let i = 0; i < n; i++) p[i] = i;
  const find = (x) => { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; };
  return { find, join(root, other) { root = find(root); other = find(other); if (root !== other) p[other] = root; return root; } };
}
/** Pieces of the layout (faces sharing UV points), as lists of face indices. faces: only these. */
export function shells(m, faces = null) {
  ensureUV(m); const list = listOf(m, faces); const u = unionFind(m.uv.length);
  for (const fi of list) { const fu = m.fu[fi]; for (let k = 1; k < fu.length; k++) u.join(fu[0], fu[k]); }
  const g = new Map(); for (const fi of list) { const r = u.find(m.fu[fi][0]); let a = g.get(r); if (!a) g.set(r, (a = [])); a.push(fi); }
  return [...g.values()];
}
/** The UV points these faces use. */
export function pointsOf(m, faces) { const s = new Set(); for (const fi of faces) for (const j of m.fu[fi]) s.add(j); return s; }
/** For each UV point, the shape point it belongs to. */
export function uvVertexOf(m) { const out = new Int32Array(m.uv?.length || 0).fill(-1); m.f.forEach((f, fi) => { const fu = m.fu?.[fi]; if (fu) for (let k = 0; k < f.length; k++) out[fu[k]] = f[k]; }); return out; }
/** Edges where the layout is cut: the faces on either side do not share UV points there (open borders are not seams). */
export function seamEdges(m) {
  const out = new Set(); if (!m.fu) return out; const seen = new Map();
  m.f.forEach((f, fi) => {
    const fu = m.fu[fi]; if (!fu) return;
    for (let k = 0, n = f.length; k < n; k++) {
      const k2 = (k + 1) % n; const key = M.ekey(f[k], f[k2]); const o = seen.get(key);
      if (!o) { seen.set(key, [f[k], fu[k], fu[k2]]); continue; }
      const [a, ua, ub] = o; const same = a === f[k2] ? ua === fu[k2] && ub === fu[k] : ua === fu[k] && ub === fu[k2];
      if (!same) out.add(key);
    }
  });
  return out;
}
/** Edges of the layout used by one face only (the outline of each piece). */
function uvBorder(m, faces) {
  const cnt = new Map(); const N = m.uv.length + 1;
  for (const fi of faces) { const fu = m.fu[fi]; for (let k = 0; k < fu.length; k++) { const a = fu[k], b = fu[(k + 1) % fu.length]; if (a === b) continue; const key = a < b ? a * N + b : b * N + a; const e = cnt.get(key); if (e) e.n++; else cnt.set(key, { a, b, n: 1 }); } }
  return [...cnt.values()].filter((e) => e.n === 1);
}
/** The faces stop sharing UV points with faces outside them. */
export function cutLoose(m, faces) {
  ensureUV(m); const inSet = new Uint8Array(m.f.length); for (const fi of faces) inSet[fi] = 1;
  const outside = new Uint8Array(m.uv.length); m.f.forEach((f, fi) => { if (!inSet[fi] && m.fu[fi]) for (const j of m.fu[fi]) outside[j] = 1; });
  const copy = new Map(); let made = 0;
  for (const fi of faces) { if (!m.fu[fi]) continue; m.fu[fi] = m.fu[fi].map((j) => { if (!outside[j]) return j; let c = copy.get(j); if (c === undefined) { c = m.uv.length; m.uv.push(m.uv[j].slice()); copy.set(j, c); made++; } return c; }); }
  return made;
}
function bbox2(m, pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const j of pts) { const [u, v] = m.uv[j]; if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
  if (x0 > x1) return { x0: 0, y0: 0, x1: 0, y1: 0, w: 0, h: 0, cx: 0, cy: 0 };
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
/** Fit the faces' layout into the 0-1 square (keeping its proportions unless keepAspect is false). */
export function fitUVs(m, faces = null, { keepAspect = true, margin = 0, each = false } = {}) {
  ensureUV(m); const list = listOf(m, faces);
  for (const part of each ? shells(m, list) : [list]) {
    const pts = pointsOf(m, part); const b = bbox2(m, pts); const room = 1 - 2 * margin;
    let sx = b.w > 1e-12 ? room / b.w : 1, sy = b.h > 1e-12 ? room / b.h : 1; if (keepAspect) sx = sy = Math.min(sx, sy);
    const ox = 0.5 - (b.w * sx) / 2, oy = 0.5 - (b.h * sy) / 2;
    for (const j of pts) { const q = m.uv[j]; m.uv[j] = [ox + (q[0] - b.x0) * sx, oy + (q[1] - b.y0) * sy]; }
  }
  return m;
}

/* ============================== Projections ============================== */
/** Two directions across a plane facing n, so a picture lands the right way round and upright when seen from the front. */
function planeBasis(n) { const up = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, n[1] > 0 ? -1 : 1]; const U = norm(cross(up, n)); return { U, V: cross(n, U) }; }
/** Around an axis: where u starts (front) and which way it runs (right). */
function roundBasis(a) { const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]; const front = norm(sub(ref, mul(a, dot(ref, a)))); return { front, right: cross(a, front) }; }
function pointsBox(m, list) { const s = new Set(); for (const fi of list) for (const i of m.f[fi]) s.add(i); const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]; for (const i of s) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], m.v[i][k]); max[k] = Math.max(max[k], m.v[i][k]); } return { verts: s, min, max, center: min.map((x, k) => (x + max[k]) / 2), size: min.map((x, k) => max[k] - x) }; }
function axisOf(axis, box) { if (AXES[axis]) return AXES[axis]; const s = box.size; return s[1] >= s[0] && s[1] >= s[2] ? AXES.y : s[0] >= s[2] ? AXES.x : AXES.z; }
/** Flat projection along an axis ('x', 'y', 'z'), along the faces' average direction ('best'), or from a view ({right, up}). */
export function projectPlanar(m, faces = null, { axis = 'best', basis = null, fit = true } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return m;
  let U, V;
  if (basis) { U = norm(basis.right); V = norm(basis.up); }
  else {
    let n = AXES[axis];
    if (!n) { let s = [0, 0, 0]; for (const fi of list) s = add(s, M.faceNormalRaw(m, m.f[fi])); n = len(s) > 1e-12 ? norm(s) : [0, 0, 1]; }
    ({ U, V } = planeBasis(n));
  }
  M.setCornerUVs(m, (fi, f) => f.map((i) => [dot(m.v[i], U), dot(m.v[i], V)]), list);
  if (fit) fitUVs(m, list);
  return m;
}
/** Wrapped around an axis, like a label on a can (u goes once around, v runs along the axis at the same scale). */
export function projectCylinder(m, faces = null, { axis = 'best', fit = true } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return m;
  const box = pointsBox(m, list); const a = axisOf(axis, box); const { front, right } = roundBasis(a); const c = box.center;
  let R = 0; for (const i of box.verts) { const d = sub(m.v[i], c); R += Math.hypot(dot(d, front), dot(d, right)); } R = Math.max(1e-9, R / Math.max(1, box.verts.size));
  M.setCornerUVs(m, (fi, f) => {
    const d = f.map((i) => sub(m.v[i], c)); const us = M.wrapCorners(d.map((q) => turn(dot(q, right), dot(q, front))), d.map((q) => Math.hypot(dot(q, right), dot(q, front)) < 1e-9 * R));
    return d.map((q, k) => [us[k], dot(q, a) / (TAU * R)]);
  }, list);
  if (fit) fitUVs(m, list, { keepAspect: true });
  return m;
}
/** Wrapped onto a ball, like a globe map (u around, v from the bottom to the top). */
export function projectSphere(m, faces = null, { axis = 'y', fit = false } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return m;
  const box = pointsBox(m, list); const a = AXES[axis] || AXES.y; const { front, right } = roundBasis(a); const c = box.center;
  M.setCornerUVs(m, (fi, f) => {
    const d = f.map((i) => sub(m.v[i], c)); const r = d.map((q) => len(q) || 1e-12);
    const us = M.wrapCorners(d.map((q) => turn(dot(q, right), dot(q, front))), d.map((q, k) => Math.hypot(dot(q, right), dot(q, front)) < 1e-7 * r[k]));
    return d.map((q, k) => [us[k], 0.5 + Math.asin(Math.max(-1, Math.min(1, dot(q, a) / r[k]))) / Math.PI]);
  }, list);
  if (fit) fitUVs(m, list, { keepAspect: false });
  return m;
}
/** Each face projected from the side of a box it faces most (one repeat per meter, before fitting). */
export function projectBox(m, faces = null, { fit = true } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return m;
  const c = pointsBox(m, list).center;
  M.setCornerUVs(m, (fi, f) => { const n = M.faceNormal(m, f); return f.map((i) => M.boxUVOf(sub(m.v[i], c), n)); }, list);
  if (fit) fitUVs(m, list);
  return m;
}
const DIRS = {
  3: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  6: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]],
  14: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].concat([[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]].map((d) => norm(d))),
};
/** Automatic: faces are projected from the nearest of several directions, then the pieces are packed into the square. */
export function projectAuto(m, faces = null, { planes = 6, padding = 4, size = 1024 } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return m;
  const dirs = DIRS[planes] || DIRS[6]; const bases = dirs.map((d) => planeBasis(d));
  M.setCornerUVs(m, (fi, f) => {
    const n = M.faceNormal(m, f); let best = 0, bd = -Infinity;
    dirs.forEach((d, k) => { const s = planes === 3 ? Math.abs(dot(n, d)) : dot(n, d); if (s > bd) { bd = s; best = k; } });
    let { U, V } = bases[best]; if (planes === 3 && dot(n, dirs[best]) < 0) U = mul(U, -1); // seen from the other side, not mirrored
    return f.map((i) => [dot(m.v[i], U), dot(m.v[i], V)]);
  }, list);
  return layout(m, list, { padding, size, rotate: true });
}

/* ============================== Solving (unfold and relax) ============================== */
/** For each triangle of the faces: its three UV points (as unknowns), its area, the gradients of its corners' hat functions
 *  in its own flat frame, and the up direction in that frame. */
function triData(m, faces, slot) {
  const S = [], G = [], A = [], U = [];
  for (const fi of faces) {
    const f = m.f[fi], fu = m.fu[fi]; const n = M.faceNormal(m, f);
    for (const t of M.triangulate(m, f, n)) {
      const s = t.map((vi) => slot.get(fu[f.indexOf(vi)]));
      if (s.some((x) => x === undefined) || s[0] === s[1] || s[1] === s[2] || s[0] === s[2]) continue;
      const P0 = m.v[t[0]], e1 = sub(m.v[t[1]], P0), e2 = sub(m.v[t[2]], P0); const l1 = len(e1); const nn = cross(e1, e2); const a2 = len(nn);
      if (l1 < 1e-12 || a2 < 1e-16) continue;
      const ex = mul(e1, 1 / l1), ey = norm(cross(nn, e1)); const qx = dot(e2, ex), qy = dot(e2, ey); const k = 1 / a2;
      G.push(-qy * k, (qx - l1) * k, qy * k, -qx * k, 0, l1 * k);
      S.push(s[0], s[1], s[2]); A.push(a2 / 2); U.push(ex[1], ey[1]);
    }
  }
  return { S: Int32Array.from(S), G: Float64Array.from(G), A: Float64Array.from(A), U: Float64Array.from(U), n: A.length };
}
/** Conjugate gradients (with a simple preconditioner); unknowns whose diag is 0 stay where they are. */
function cg(matvec, b, x, diag, iters = 3000, tol = 1e-8) {
  const n = x.length; const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  matvec(x, q); let rz = 0, r0 = 0, bb = 0;
  for (let i = 0; i < n; i++) { if (!(diag[i] > 0)) continue; r[i] = b[i] - q[i]; z[i] = r[i] / diag[i]; p[i] = z[i]; rz += r[i] * z[i]; r0 += r[i] * r[i]; bb += b[i] * b[i]; }
  const stop = tol * tol * Math.max(bb, r0, 1e-300);
  for (let it = 0; it < iters; it++) {
    if (!(rz > 0)) return it;
    matvec(p, q); let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i]; if (!(pq > 1e-300)) return it;
    const a = rz / pq; let rr = 0, rz2 = 0;
    for (let i = 0; i < n; i++) { if (!(diag[i] > 0)) continue; x[i] += a * p[i]; r[i] -= a * q[i]; rr += r[i] * r[i]; z[i] = r[i] / diag[i]; rz2 += r[i] * z[i]; }
    if (rr <= stop) return it + 1;
    const beta = rz2 / rz; rz = rz2; for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  return iters;
}
/** Conformal (angle-keeping) flattening: x = [u..., v...], with two points pinned. */
function lscmSolve(T, X, n, pins) {
  const { S, G, A } = T;
  const matvec = (x, out) => {
    out.fill(0);
    for (let t = 0; t < T.n; t++) {
      const o = 6 * t, w = A[t]; let r1 = 0, r2 = 0;
      for (let c = 0; c < 3; c++) { const s = S[3 * t + c], gx = G[o + 2 * c], gy = G[o + 2 * c + 1], u = x[s], v = x[n + s]; r1 += gx * u - gy * v; r2 += gy * u + gx * v; }
      r1 *= w; r2 *= w;
      for (let c = 0; c < 3; c++) { const s = S[3 * t + c], gx = G[o + 2 * c], gy = G[o + 2 * c + 1]; out[s] += gx * r1 + gy * r2; out[n + s] += -gy * r1 + gx * r2; }
    }
  };
  const diag = new Float64Array(2 * n);
  for (let t = 0; t < T.n; t++) for (let c = 0; c < 3; c++) { const s = S[3 * t + c], gx = G[6 * t + 2 * c], gy = G[6 * t + 2 * c + 1]; const d = A[t] * (gx * gx + gy * gy); diag[s] += d; diag[n + s] += d; }
  for (const s of pins) { diag[s] = 0; diag[n + s] = 0; }
  return cg(matvec, new Float64Array(2 * n), X, diag, Math.max(400, Math.min(6000, 8 * Math.sqrt(n) * 10)));
}
/** As-rigid-as-possible: every triangle keeps its true shape as well as it can (a few rounds of fit and solve). */
function arapSolve(T, X, n, rounds, pin) {
  const { S, G, A } = T; const Xu = X.subarray(0, n), Xv = X.subarray(n, 2 * n);
  const matvec = (x, out) => {
    out.fill(0);
    for (let t = 0; t < T.n; t++) {
      const o = 6 * t, w = A[t]; let rx = 0, ry = 0;
      for (let c = 0; c < 3; c++) { const v = x[S[3 * t + c]]; rx += G[o + 2 * c] * v; ry += G[o + 2 * c + 1] * v; }
      rx *= w; ry *= w; for (let c = 0; c < 3; c++) out[S[3 * t + c]] += G[o + 2 * c] * rx + G[o + 2 * c + 1] * ry;
    }
  };
  const diag = new Float64Array(n);
  for (let t = 0; t < T.n; t++) for (let c = 0; c < 3; c++) { const gx = G[6 * t + 2 * c], gy = G[6 * t + 2 * c + 1]; diag[S[3 * t + c]] += A[t] * (gx * gx + gy * gy); }
  diag[pin] = 0;
  const bu = new Float64Array(n), bv = new Float64Array(n);
  for (let r = 0; r < rounds; r++) {
    bu.fill(0); bv.fill(0);
    for (let t = 0; t < T.n; t++) {
      const o = 6 * t; let ux = 0, uy = 0, vx = 0, vy = 0;
      for (let c = 0; c < 3; c++) { const s = S[3 * t + c], gx = G[o + 2 * c], gy = G[o + 2 * c + 1]; ux += gx * Xu[s]; uy += gy * Xu[s]; vx += gx * Xv[s]; vy += gy * Xv[s]; }
      const th = Math.atan2(vx - uy, ux + vy); const cs = Math.cos(th), sn = Math.sin(th); const w = A[t];
      for (let c = 0; c < 3; c++) { const s = S[3 * t + c], gx = G[o + 2 * c], gy = G[o + 2 * c + 1]; bu[s] += w * (gx * cs - gy * sn); bv[s] += w * (gx * sn + gy * cs); }
    }
    cg(matvec, bu, Xu, diag, 600, 1e-7); cg(matvec, bv, Xv, diag, 600, 1e-7);
  }
}
/** Lay one piece flat (it must have an outline). method: 'unfold' (from scratch) or 'relax' (from its current layout). */
function solveShell(m, faces, { rounds = 6, method = 'unfold', vert } = {}) {
  const pts = [...pointsOf(m, faces)]; const n = pts.length; if (n < 3) return false;
  const slot = new Map(pts.map((j, i) => [j, i])); const T = triData(m, faces, slot); if (!T.n) return false;
  const old = bbox2(m, pts); let a3 = 0, au = 0; for (const fi of faces) { a3 += faceArea(m, fi); au += Math.abs(uvArea(m, fi)); }
  const X = new Float64Array(2 * n);
  if (method === 'unfold') {
    const vv = vert || uvVertexOf(m);
    let s = [0, 0, 0]; for (const fi of faces) s = add(s, M.faceNormalRaw(m, m.f[fi])); const { U, V } = planeBasis(len(s) > 1e-12 ? norm(s) : [0, 0, 1]);
    pts.forEach((j, i) => { const p = m.v[vv[j]]; X[i] = dot(p, U); X[n + i] = dot(p, V); });
    const border = uvBorder(m, faces); if (!border.length) return false;
    const bp = [...new Set(border.flatMap((e) => [e.a, e.b]))]; const P = (j) => m.v[vv[j]];
    let a = bp[0], far = -1; for (const j of bp) { const d = len(sub(P(j), P(bp[0]))); if (d > far) { far = d; a = j; } }
    let b = a; far = -1; for (const j of bp) { const d = len(sub(P(j), P(a))); if (d > far) { far = d; b = j; } }
    if (a === b) return false;
    lscmSolve(T, X, n, [slot.get(a), slot.get(b)]);
  } else pts.forEach((j, i) => { X[i] = m.uv[j][0]; X[n + i] = m.uv[j][1]; });
  if (rounds > 0) arapSolve(T, X, n, rounds, 0);
  for (let i = 0; i < 2 * n; i++) if (!Number.isFinite(X[i])) return false;
  // mirrored overall? flip it
  let sa = 0; for (let t = 0; t < T.n; t++) { const [i, j, k] = [T.S[3 * t], T.S[3 * t + 1], T.S[3 * t + 2]]; sa += (X[j] - X[i]) * (X[n + k] - X[n + i]) - (X[k] - X[i]) * (X[n + j] - X[n + i]); }
  if (sa < 0) for (let i = 0; i < n; i++) X[i] = -X[i];
  // up stays up: turn the piece so the world's vertical points up in the layout (or square it up for flat-lying pieces)
  let ux = 0, uy = 0, mag = 0, along = 0, wsum = 0;
  for (let t = 0; t < T.n; t++) {
    const o = 6 * t, a = T.U[2 * t], b = T.U[2 * t + 1]; let jx = 0, jy = 0, kx = 0, ky = 0;
    for (let c = 0; c < 3; c++) { const s = T.S[3 * t + c], gx = T.G[o + 2 * c], gy = T.G[o + 2 * c + 1]; jx += gx * X[s]; jy += gy * X[s]; kx += gx * X[n + s]; ky += gy * X[n + s]; }
    const px = jx * a + jy * b, py = kx * a + ky * b; ux += T.A[t] * px; uy += T.A[t] * py; mag += T.A[t] * Math.hypot(px, py); along += T.A[t] * Math.hypot(a, b); wsum += T.A[t];
  }
  const upright = along > 0.3 * wsum && Math.hypot(ux, uy) > 0.5 * mag;
  const ang = upright ? Math.PI / 2 - Math.atan2(uy, ux) : -minRectAngle(pts.map((_, i) => [X[i], X[n + i]]));
  const cs = Math.cos(ang), sn = Math.sin(ang);
  // keep its place and texel density (or the shape's own scale if it had none)
  let s2 = 0; for (let t = 0; t < T.n; t++) { const [i, j, k] = [T.S[3 * t], T.S[3 * t + 1], T.S[3 * t + 2]]; s2 += Math.abs((X[j] - X[i]) * (X[n + k] - X[n + i]) - (X[k] - X[i]) * (X[n + j] - X[n + i])) / 2; }
  const dens = au > 1e-14 * Math.max(a3, 1e-30) ? Math.sqrt(au / Math.max(a3, 1e-30)) : 1; const k = s2 > 1e-30 ? Math.sqrt(a3 / s2) * dens : 1;
  const R = pts.map((_, i) => { const x = X[i] * cs - X[n + i] * sn, y = X[i] * sn + X[n + i] * cs; return [x * k, y * k]; });
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const [x, y] of R) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; const tx = old.w + old.h > 1e-12 ? old.cx : 0.5, ty = old.w + old.h > 1e-12 ? old.cy : 0.5;
  pts.forEach((j, i) => { m.uv[j] = [R[i][0] - cx + tx, R[i][1] - cy + ty]; });
  return true;
}
/**
 * Flatten the faces' pieces with as little stretch as possible. Pieces with no outline (closed, like a ball) are first cut
 * open along automatic seams. Each piece keeps its place and texel density. Returns how many pieces were flattened.
 */
export function unfold(m, faces = null, { rounds = 6 } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return { shells: 0, opened: 0 };
  if (faces != null) cutLoose(m, list);
  let done = 0, opened = 0;
  for (const sh of shells(m, list)) {
    if (uvBorder(m, sh).length) { if (solveShell(m, sh, { rounds, method: 'unfold' })) done++; continue; }
    const box = bbox2(m, pointsOf(m, sh)); cutEdges(m, autoSeams(m, sh)); opened++;
    const parts = shells(m, sh); for (const p of parts) if (solveShell(m, p, { rounds, method: 'unfold' })) done++;
    if (parts.length > 1) layout(m, sh, { region: box.w > 1e-9 && box.h > 1e-9 ? { x: box.x0, y: box.y0, w: box.w, h: box.h } : null, padding: 2 });
  }
  return { shells: done, opened };
}
/** Even out stretch in the current layout (as rigid as possible), without re-flattening from scratch. */
export function optimize(m, faces = null, { rounds = 8 } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (faces != null) cutLoose(m, list);
  let done = 0; for (const sh of shells(m, list)) if (solveShell(m, sh, { rounds, method: 'relax' })) done++;
  return { shells: done };
}

/* ============================== Seams ============================== */
class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) { const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val); while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; } k[i] = key; v[i] = val; }
  pop() {
    const k = this.k, v = this.v; const top = v[0]; const lk = k.pop(), lv = v.pop(); const n = k.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; } k[i] = lk; v[i] = lv; }
    return top;
  }
}
/** Seams that cut the faces into pieces that flatten well: each piece grows from its flattest, largest face while the
 *  surface keeps facing roughly the same way (within angle). Returns edge keys. */
export function autoSeams(m, faces = null, { angle = 66 } = {}) {
  const list = (faces == null ? [...m.f.keys()] : [...faces]).filter((fi) => m.f[fi]); if (!list.length) return new Set();
  const un = new Map(), area = new Map(); for (const fi of list) { const r = M.faceNormalRaw(m, m.f[fi]); const a = len(r); area.set(fi, a / 2); un.set(fi, a > 1e-20 ? mul(r, 1 / a) : [0, 0, 1]); }
  const edgeFaces = new Map();
  for (const fi of list) { const f = m.f[fi]; for (let k = 0; k < f.length; k++) { const key = M.ekey(f[k], f[(k + 1) % f.length]); const a = edgeFaces.get(key); if (a) { if (!a.includes(fi)) a.push(fi); } else edgeFaces.set(key, [fi]); } }
  const adj = new Map(list.map((fi) => [fi, []]));
  for (const [key, fs] of edgeFaces) { if (m.ed?.get(key)?.h === 1) continue; for (let i = 0; i < fs.length; i++) for (let j = i + 1; j < fs.length; j++) { adj.get(fs[i]).push(fs[j]); adj.get(fs[j]).push(fs[i]); } } // hard edges make good seams
  const chart = new Map(); const cosA = Math.cos((angle * Math.PI) / 180); const charts = [];
  for (const seed of list.slice().sort((a, b) => area.get(b) - area.get(a))) {
    if (chart.has(seed)) continue; const c = charts.length; chart.set(seed, c); let sum = mul(un.get(seed), area.get(seed)), mean = un.get(seed); const heap = new Heap(); const fs = [seed];
    for (const g of adj.get(seed)) if (!chart.has(g)) heap.push(-dot(un.get(g), mean), g);
    while (heap.size) {
      const g = heap.pop(); if (chart.has(g) || dot(un.get(g), mean) < cosA) continue;
      chart.set(g, c); fs.push(g); sum = add(sum, mul(un.get(g), area.get(g))); if (len(sum) > 1e-20) mean = norm(sum);
      for (const h of adj.get(g)) if (!chart.has(h)) heap.push(-dot(un.get(h), mean), h);
    }
    charts.push({ faces: fs, mean, area: fs.reduce((t, fi) => t + area.get(fi), 0) });
  }
  // tiny pieces join their most similar neighbor
  const total = charts.reduce((t, c) => t + c.area, 0);
  charts.forEach((c, ci) => {
    if (!c.faces.length || (c.faces.length >= 3 && c.area >= total * 0.002)) return;
    let best = -1, bd = -2; for (const fi of c.faces) for (const g of adj.get(fi)) { const o = chart.get(g); if (o === ci) continue; const d = dot(charts[o].mean, c.mean); if (d > bd) { bd = d; best = o; } }
    if (best >= 0 && bd > 0) { for (const fi of c.faces) chart.set(fi, best); charts[best].faces.push(...c.faces); c.faces = []; }
  });
  const seams = new Set(); for (const [key, fs] of edgeFaces) if (fs.length > 1 && fs.some((fi) => chart.get(fi) !== chart.get(fs[0]))) seams.add(key);
  return seams;
}
/** Every corner at a point shares one UV point (the start of a fresh unwrap). */
function joinAll(m, faces) { const at = new Map(); for (const fi of faces) m.fu[fi] = m.f[fi].map((vi, k) => { let j = at.get(vi); if (j === undefined) { j = m.fu[fi][k]; at.set(vi, j); } return j; }); M.compactUV(m); }
/** A fresh automatic layout: seams where the surface turns (and along hard edges), every piece flattened, then packed. */
export function autoUnwrap(m, faces = null, { angle = 66, padding = 4, size = 1024, rounds = 4 } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return { shells: 0 };
  if (faces != null) cutLoose(m, list);
  joinAll(m, list); cutEdges(m, autoSeams(m, list, { angle }));
  let done = 0; const vert = uvVertexOf(m);
  for (const sh of shells(m, list)) { if (solveShell(m, sh, { rounds, method: 'unfold', vert })) done++; else projectPlanar(m, sh, { fit: false }); }
  layout(m, list, { padding, size });
  return { shells: done };
}
/** Cut the layout along edges (edge keys): the faces on either side get their own UV points there. */
export function cutEdges(m, keys) {
  ensureUV(m); const cut = keys instanceof Set ? keys : new Set(keys); if (!cut.size) return 0;
  const verts = new Set(); for (const k of cut) { const [a, b] = M.ekeyVerts(k); verts.add(a); verts.add(b); }
  const corners = new Map(); m.f.forEach((f, fi) => { for (let k = 0; k < f.length; k++) if (verts.has(f[k])) { let a = corners.get(f[k]); if (!a) corners.set(f[k], (a = [])); a.push([fi, k]); } });
  let made = 0;
  for (const [v, cs] of corners) {
    const u = unionFind(cs.length); const byEdge = new Map();
    cs.forEach(([fi, k], ci) => { const f = m.f[fi], L = f.length; for (const w of [f[(k + 1) % L], f[(k - 1 + L) % L]]) { const key = M.ekey(v, w); if (cut.has(key)) continue; let a = byEdge.get(key); if (!a) byEdge.set(key, (a = [])); a.push(ci); } });
    for (const list of byEdge.values()) for (let i = 1; i < list.length; i++) { const [fa, ka] = cs[list[0]], [fb, kb] = cs[list[i]]; if (m.fu[fa][ka] === m.fu[fb][kb]) u.join(list[0], list[i]); }
    const owner = new Set(), groupPt = new Map();
    cs.forEach(([fi, k], ci) => {
      const r = u.find(ci); const j = m.fu[fi][k]; let p = groupPt.get(r);
      if (p === undefined) { if (!owner.has(j)) { owner.add(j); p = j; } else { p = m.uv.length; m.uv.push(m.uv[j].slice()); made++; } groupPt.set(r, p); }
      m.fu[fi][k] = p;
    });
  }
  return made;
}
/**
 * Sew the layout along edges: the faces on either side share UV points there again. With move, the smaller piece is first
 * turned (and mirrored if it has to be) and slid so its edge meets the other's; without, the points meet halfway.
 */
export function sewEdges(m, keys, { move = true } = {}) {
  ensureUV(m); const want = keys instanceof Set ? keys : new Set(keys); if (!want.size) return 0;
  const at = new Map(); m.f.forEach((f, fi) => { for (let k = 0; k < f.length; k++) { const key = M.ekey(f[k], f[(k + 1) % f.length]); if (!want.has(key)) continue; let a = at.get(key); if (!a) at.set(key, (a = [])); a.push([fi, k]); } });
  const rep = unionFind(m.uv.length), shell = unionFind(m.uv.length);
  m.f.forEach((f, fi) => { const fu = m.fu[fi]; for (let k = 1; k < fu.length; k++) shell.join(fu[0], fu[k]); });
  const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const ends = (list) => { const [[fa, ka], [fb]] = list; const A = m.f[fa], B = m.f[fb]; const ib1 = B.indexOf(A[ka]), ib2 = B.indexOf(A[(ka + 1) % A.length]); return ib1 < 0 || ib2 < 0 ? null : [m.fu[fa][ka], m.fu[fa][(ka + 1) % A.length], m.fu[fb][ib1], m.fu[fb][ib2]]; };
  const open = [...at.values()].filter((list) => { if (list.length !== 2) return false; const e = ends(list); return e && (e[0] !== e[2] || e[1] !== e[3]); });
  let sewn = 0;
  for (const list of open) {
    if (list.length !== 2) continue;
    const [[fa, ka], [fb]] = list; const A = m.f[fa], B = m.f[fb]; const va = A[ka], vb = A[(ka + 1) % A.length];
    const ib1 = B.indexOf(va), ib2 = B.indexOf(vb); if (ib1 < 0 || ib2 < 0) continue;
    const a1 = rep.find(m.fu[fa][ka]), a2 = rep.find(m.fu[fa][(ka + 1) % A.length]), b1 = rep.find(m.fu[fb][ib1]), b2 = rep.find(m.fu[fb][ib2]);
    if (a1 === b1 && a2 === b2) continue;
    const sa = shell.find(a1), sb = shell.find(b1); let fixedA = true;
    if (move && sa !== sb) {
      const ptsA = [], ptsB = []; for (let j = 0; j < m.uv.length; j++) { if (rep.find(j) !== j) continue; const s = shell.find(j); if (s === sa) ptsA.push(j); else if (s === sb) ptsB.push(j); }
      fixedA = ptsB.length <= ptsA.length;
      const [P1, P2, Q1, Q2, mov] = fixedA ? [a1, a2, b1, b2, ptsB] : [b1, b2, a1, a2, ptsA];
      if (Math.sign(uvArea(m, fa)) !== Math.sign(uvArea(m, fb))) { let cx = 0; for (const j of mov) cx += m.uv[j][0]; cx /= mov.length; for (const j of mov) m.uv[j] = [2 * cx - m.uv[j][0], m.uv[j][1]]; }
      const dq = [m.uv[Q2][0] - m.uv[Q1][0], m.uv[Q2][1] - m.uv[Q1][1]], dp = [m.uv[P2][0] - m.uv[P1][0], m.uv[P2][1] - m.uv[P1][1]];
      const ang = Math.atan2(dp[1], dp[0]) - Math.atan2(dq[1], dq[0]); const c = Math.cos(ang), s = Math.sin(ang);
      const mq = mid(m.uv[Q1], m.uv[Q2]), mp = mid(m.uv[P1], m.uv[P2]);
      for (const j of mov) { const x = m.uv[j][0] - mq[0], y = m.uv[j][1] - mq[1]; m.uv[j] = [mp[0] + x * c - y * s, mp[1] + x * s + y * c]; }
    }
    for (const [x, y] of fixedA ? [[a1, b1], [a2, b2]] : [[b1, a1], [b2, a2]]) {
      const fx = rep.find(x), fy = rep.find(y); if (fx === fy) continue;
      if (!move || sa === sb) m.uv[fx] = mid(m.uv[fx], m.uv[fy]);
      rep.join(fx, fy); shell.join(fx, fy);
    }
    sewn++;
  }
  if (sewn) { m.fu = m.fu.map((fu) => fu && fu.map((j) => rep.find(j))); M.compactUV(m); }
  return open.length;
}

/* ============================== Packing ============================== */
function hull(P) {
  const pts = P.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); if (pts.length < 3) return pts;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop(); return lo.concat(up);
}
/** The turn (between -45 and 45 degrees) that gives the points the smallest upright box. */
export function minRectAngle(P) {
  const H = hull(P); if (H.length < 3) return 0; let best = Infinity, ang = 0;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length]; let t = Math.atan2(b[1] - a[1], b[0] - a[0]); t = ((((t + Math.PI / 4) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2)) - Math.PI / 4;
    const c = Math.cos(-t), s = Math.sin(-t); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of H) { const x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const A = (x1 - x0) * (y1 - y0); if (A < best * (1 - 1e-9) || (Math.abs(A - best) <= best * 1e-9 && Math.abs(t) < Math.abs(ang))) { best = A; ang = t; }
  }
  return ang;
}
/** Bottom-left skyline packing of rectangles into a strip of width W. Returns the height used and each one's spot. */
function skyline(rects, W, rotate) {
  let sky = [{ x: 0, y: 0, w: W }]; const at = new Array(rects.length); let top = 0;
  for (let i = 0; i < rects.length; i++) {
    const R = rects[i]; let best = null;
    for (const r of rotate && Math.abs(R.w - R.h) > 1e-12 ? [0, 1] : [0]) {
      const w = r ? R.h : R.w, h = r ? R.w : R.h; if (w > W + 1e-12) continue;
      for (let s = 0; s < sky.length; s++) {
        const x = sky[s].x; if (x + w > W + 1e-12) break;
        let y = 0, need = w, t = s; while (need > 1e-12 && t < sky.length) { y = Math.max(y, sky[t].y); need -= sky[t].w; t++; }
        if (need > 1e-12) break;
        const score = y + h; if (!best || score < best.score - 1e-12 || (Math.abs(score - best.score) <= 1e-12 && x < best.x)) best = { score, x, y, w, h, r };
      }
    }
    if (!best) return null;
    at[i] = { x: best.x, y: best.y, r: best.r }; top = Math.max(top, best.y + best.h);
    const s0 = best.x, s1 = best.x + best.w; const out = [];
    for (const g of sky) { const g1 = g.x + g.w; if (g1 <= s0 + 1e-12 || g.x >= s1 - 1e-12) { out.push(g); continue; } if (g.x < s0) out.push({ x: g.x, y: g.y, w: s0 - g.x }); if (g1 > s1) out.push({ x: s1, y: g.y, w: g1 - s1 }); }
    out.push({ x: s0, y: best.y + best.h, w: best.w }); out.sort((a, b) => a.x - b.x);
    sky = []; for (const g of out) { const l = sky[sky.length - 1]; if (l && Math.abs(l.y - g.y) < 1e-12 && Math.abs(l.x + l.w - g.x) < 1e-9) l.w += g.w; else sky.push({ ...g }); }
  }
  return { h: top, at };
}
/**
 * Arrange whole pieces side by side in the 0-1 square (or a region) without overlapping: pieces get the same texel
 * density (scale 'even') or keep their sizes ('keep'), may be turned to fit better, and are kept `padding` pixels apart
 * on a texture `size` pixels wide.
 */
export function layout(m, faces = null, { padding = 4, size = 1024, rotate = true, scale = 'even', region = null } = {}) {
  ensureUV(m); const list = listOf(m, faces); if (!list.length) return { shells: 0 };
  const touched = new Set(list); const all = faces == null ? shells(m) : shells(m).filter((s) => s.some((fi) => touched.has(fi)));
  const items = all.map((fs) => {
    const pts = [...pointsOf(m, fs)]; let a3 = 0, au = 0; for (const fi of fs) { a3 += faceArea(m, fi); au += Math.abs(uvArea(m, fi)); }
    const s = scale === 'even' && au > 1e-24 ? Math.sqrt(a3 / au) : 1;
    const ang = rotate ? minRectAngle(pts.map((j) => m.uv[j])) : 0; const c = Math.cos(-ang), sn = Math.sin(-ang);
    const loc = pts.map((j) => { const [u, v] = m.uv[j]; return [(u * c - v * sn) * s, (u * sn + v * c) * s]; });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of loc) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (const q of loc) { q[0] -= x0; q[1] -= y0; }
    return { pts, loc, w: Math.max(x1 - x0, 1e-9), h: Math.max(y1 - y0, 1e-9) };
  });
  const reg = region || { x: 0, y: 0, w: 1, h: 1 }; const unit = Math.max(reg.w, reg.h);
  let pad = (Math.max(0, padding) / Math.max(1, size)) * unit;
  const order = items.map((_, i) => i).sort((a, b) => Math.max(items[b].w, items[b].h) - Math.max(items[a].w, items[a].h) || items[b].w * items[b].h - items[a].w * items[a].h);
  const tryPack = (k, p) => { const W = reg.w - p, H = reg.h - p; if (W <= 0 || H <= 0) return null; const res = skyline(order.map((i) => ({ w: items[i].w * k + p, h: items[i].h * k + p })), W, rotate); return res && res.h <= H + 1e-12 ? res : null; };
  let res = null, k = 0;
  for (let attempt = 0; attempt < 2 && !res; attempt++) {
    const areaSum = items.reduce((s, it) => s + it.w * it.h, 0); let lo = 0, hi = Math.sqrt((reg.w * reg.h) / Math.max(areaSum, 1e-30)) * 1.0001; let good = null;
    for (let it = 0; it < 24; it++) { const mid = (lo + hi) / 2; const r = tryPack(mid, pad); if (r) { lo = mid; good = r; } else hi = mid; }
    if (good) { res = good; k = lo; } else pad = 0;
  }
  if (!res) return { shells: 0 };
  order.forEach((i, oi) => {
    const it = items[i]; const { x, y, r } = res.at[oi]; const ox = reg.x + pad + x, oy = reg.y + pad + y;
    it.pts.forEach((j, n) => { const [lx, ly] = it.loc[n]; m.uv[j] = r ? [ox + (it.h - ly) * k, oy + lx * k] : [ox + lx * k, oy + ly * k]; });
  });
  return { shells: items.length, scale: k };
}

/* ============================== Moving UV points ============================== */
/** Move UV points by a function of [u, v]. */
export function transformPoints(m, pts, fn) { for (const j of pts) { const r = fn(m.uv[j]); m.uv[j] = [r[0], r[1]]; } return m; }
/** The middle of some UV points' box. */
export function centerOf(m, pts) { const b = bbox2(m, pts); return [b.cx, b.cy]; }
export function boundsOf(m, pts) { return bbox2(m, pts); }
/** Mirror UV points across their middle ('u': left to right, 'v': top to bottom). */
export function flipPoints(m, pts, axis = 'u') { const [cx, cy] = centerOf(m, pts); return transformPoints(m, pts, ([u, v]) => (axis === 'u' ? [2 * cx - u, v] : [u, 2 * cy - v])); }
/** Turn UV points around a center (their middle unless given), in degrees counter-clockwise. */
export function rotatePoints(m, pts, deg, center = null) { const [cx, cy] = center || centerOf(m, pts); const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return transformPoints(m, pts, ([u, v]) => [cx + (u - cx) * c - (v - cy) * s, cy + (u - cx) * s + (v - cy) * c]); }
/** Line UV points up: 'left', 'right', 'bottom', 'top', 'middle-u' or 'middle-v'. */
export function alignPoints(m, pts, to) { const b = bbox2(m, pts); const x = to === 'left' ? b.x0 : to === 'right' ? b.x1 : b.cx, y = to === 'bottom' ? b.y0 : to === 'top' ? b.y1 : b.cy; return transformPoints(m, pts, ([u, v]) => (to === 'left' || to === 'right' || to === 'middle-u' ? [x, v] : [u, y])); }
/** Turn each piece to its smallest upright box. */
export function orientShells(m, faces = null) {
  ensureUV(m); const list = listOf(m, faces); const touched = new Set(list);
  for (const fs of faces == null ? shells(m) : shells(m).filter((s) => s.some((fi) => touched.has(fi)))) { const pts = [...pointsOf(m, fs)]; const t = minRectAngle(pts.map((j) => m.uv[j])); if (Math.abs(t) > 1e-9) rotatePoints(m, pts, (-t * 180) / Math.PI); }
  return m;
}
/** Every face gets the whole square to itself (each one cut loose), like tiles. */
export function unitize(m, faces = null) {
  ensureUV(m); const list = listOf(m, faces);
  M.setCornerUVs(m, (fi, f) => (f.length === 4 ? [[0, 0], [1, 0], [1, 1], [0, 1]] : f.map((_, k) => [0.5 + 0.5 * Math.cos((TAU * k) / f.length - Math.PI / 2 - Math.PI / f.length), 0.5 + 0.5 * Math.sin((TAU * k) / f.length - Math.PI / 2 - Math.PI / f.length)])), list);
  for (const fi of list) cutLoose(m, [fi]);
  return m;
}

/* ============================== Measuring ============================== */
/** Texel density: texture pixels per meter of surface, for a texture `size` pixels wide. */
export function texelDensity(m, faces = null, size = 1024) {
  ensureUV(m); let a3 = 0, au = 0; for (const fi of listOf(m, faces)) { a3 += faceArea(m, fi); au += Math.abs(uvArea(m, fi)); }
  return a3 > 1e-30 ? Math.sqrt(au / a3) * size : 0;
}
/** Scale the pieces the faces belong to (each around its middle) to a texel density. */
export function setTexelDensity(m, faces = null, ppm = 512, size = 1024) {
  ensureUV(m); const list = listOf(m, faces); const touched = new Set(list);
  const all = faces == null ? shells(m) : shells(m).filter((s) => s.some((fi) => touched.has(fi)));
  for (const fs of all) { const d = texelDensity(m, fs, size); if (!(d > 0)) continue; const k = ppm / d; const pts = pointsOf(m, fs); const b = bbox2(m, pts); for (const j of pts) { const q = m.uv[j]; m.uv[j] = [b.cx + (q[0] - b.cx) * k, b.cy + (q[1] - b.cy) * k]; } }
  return m;
}
/** Singular values of the map from a flat triangle to its layout: [larger, smaller]. */
function stretchOf(P0, P1, P2, t0, t1, t2) {
  const e1 = sub(P1, P0), e2 = sub(P2, P0); const l1 = len(e1); const nn = cross(e1, e2); const a2 = len(nn); if (l1 < 1e-14 || a2 < 1e-20) return null;
  const ex = mul(e1, 1 / l1), ey = norm(cross(nn, e1)); const qx = dot(e2, ex), qy = dot(e2, ey);
  const du1 = t1[0] - t0[0], dv1 = t1[1] - t0[1], du2 = t2[0] - t0[0], dv2 = t2[1] - t0[1];
  // J = [du; dv] * inverse([l1 qx; 0 qy])
  const a = du1 / l1, b = (du2 - a * qx) / qy, c = dv1 / l1, d = (dv2 - c * qx) / qy;
  const E = a * a + b * b + c * c + d * d, D = a * d - b * c; const root = Math.sqrt(Math.max(0, E * E - 4 * D * D));
  return [Math.sqrt((E + root) / 2), Math.sqrt(Math.max(0, (E - root) / 2)), D];
}
/**
 * How evenly each face is textured: 0 is even; above 0 the texture is spread thin there (blurry), below 0 it is squeezed.
 * Size is measured against the face's piece as a whole, and shearing counts too. Mirrored faces read 1.
 */
export function distortion(m) {
  ensureUV(m); const out = new Float32Array(m.f.length);
  for (const fs of shells(m)) {
    let a3 = 0, au = 0, signed = 0; for (const fi of fs) { a3 += faceArea(m, fi); const s = uvArea(m, fi); au += Math.abs(s); signed += s; }
    const avg = au / Math.max(a3, 1e-30); const flipSign = signed < 0 ? -1 : 1;
    for (const fi of fs) {
      const f = m.f[fi], fu = m.fu[fi]; const A3 = faceArea(m, fi), Au = uvArea(m, fi) * flipSign;
      if (A3 < 1e-20) continue; if (Au < -1e-14 * Math.max(au, 1e-30)) { out[fi] = 1; continue; }
      const ratio = Math.max(1e-6, Math.abs(Au) / A3 / Math.max(avg, 1e-30)); const sizeErr = Math.log2(ratio);
      let shear = 1; for (const t of M.triangulate(m, f)) { const ks = t.map((vi) => f.indexOf(vi)); const sv = stretchOf(m.v[t[0]], m.v[t[1]], m.v[t[2]], m.uv[fu[ks[0]]], m.uv[fu[ks[1]]], m.uv[fu[ks[2]]]); if (sv && sv[1] > 1e-12) shear = Math.max(shear, sv[0] / sv[1]); else if (sv) shear = Math.max(shear, 8); }
      const bySize = Math.abs(sizeErr) / 2, byShear = (shear - 1) / 2; const mag = Math.min(1, Math.max(bySize, byShear)); out[fi] = bySize >= byShear && sizeErr > 0 ? -mag : mag;
    }
  }
  return out;
}

/* ============================== Through modeling tools ============================== */
/** A face's plane: a middle, two directions across it, and its corners in those terms. */
function faceFrame(m, f, n) {
  const o = M.faceCenter(m, f); let e1 = sub(m.v[f[1 % f.length]], m.v[f[0]]); e1 = sub(e1, mul(n, dot(e1, n))); e1 = len(e1) > 1e-20 ? norm(e1) : planeBasis(n).U;
  const e2 = cross(n, e1); const Q = f.map((i) => { const d = sub(m.v[i], o); return [dot(d, e1), dot(d, e2)]; });
  let r = 0; for (const [x, y] of Q) r = Math.max(r, Math.hypot(x, y));
  return { o, e1, e2, n, Q, r: r || 1 };
}
function inPolygon(Q, x, y, tol) {
  let inside = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) { const [xi, yi] = Q[i], [xj, yj] = Q[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
  if (inside) return true;
  for (let i = 0; i < Q.length; i++) { const [ax, ay] = Q[i], [bx, by] = Q[(i + 1) % Q.length]; const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy || 1e-30; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2)); if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= tol) return true; }
  return false;
}
/** UV at a point in (or near) a face of the old layout: along its edges, inside it (mean value coordinates), or beyond it (a best-fit straight map). */
function uvAt(fr, T, x, y) {
  const Q = fr.Q, n = Q.length; const tol = fr.r * 1e-6;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = Q[i], [bx, by] = Q[(i + 1) % n]; const dx = bx - ax, dy = by - ay; const L2 = dx * dx + dy * dy; if (L2 < 1e-30) continue;
    const t = ((x - ax) * dx + (y - ay) * dy) / L2; if (t < -1e-9 || t > 1 + 1e-9) continue;
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= tol) { const p = T[i], q = T[(i + 1) % n]; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  }
  if (inPolygon(Q, x, y, 0)) {
    const d = Q.map(([qx, qy]) => [qx - x, qy - y]); const r = d.map(([a, b]) => Math.hypot(a, b)); const th = new Float64Array(n);
    for (let i = 0; i < n; i++) if (r[i] < 1e-14) return T[i].slice();
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; th[i] = (d[i][0] * d[j][1] - d[i][1] * d[j][0]) / (r[i] * r[j] + d[i][0] * d[j][0] + d[i][1] * d[j][1]); }
    let u = 0, v = 0, s = 0; for (let i = 0; i < n; i++) { const w = (th[(i - 1 + n) % n] + th[i]) / r[i]; u += w * T[i][0]; v += w * T[i][1]; s += w; }
    if (Math.abs(s) > 1e-20) return [u / s, v / s];
  }
  // straight best fit: u = a x + b y + c
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0; const bu = [0, 0, 0], bv = [0, 0, 0];
  for (let i = 0; i < n; i++) { const [qx, qy] = Q[i]; sxx += qx * qx; sxy += qx * qy; syy += qy * qy; sx += qx; sy += qy; bu[0] += qx * T[i][0]; bu[1] += qy * T[i][0]; bu[2] += T[i][0]; bv[0] += qx * T[i][1]; bv[1] += qy * T[i][1]; bv[2] += T[i][1]; }
  const Mx = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]]; const det3 = (a) => a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]);
  const D = det3(Mx);
  if (Math.abs(D) > 1e-20 * Math.max(1, sxx * syy)) {
    const solve = (b) => [0, 1, 2].map((c) => det3(Mx.map((row, ri) => row.map((x2, ci) => (ci === c ? b[ri] : x2)))) / D);
    const cu = solve(bu), cv = solve(bv); return [cu[0] * x + cu[1] * y + cu[2], cv[0] * x + cv[1] * y + cv[2]];
  }
  let bi = 0, bd = Infinity; for (let i = 0; i < n; i++) { const dd = Math.hypot(Q[i][0] - x, Q[i][1] - y); if (dd < bd) { bd = dd; bi = i; } } return T[bi].slice();
}
/**
 * After a modeling tool changed a shape, give it UVs that follow the old layout: corners that did not move keep their
 * UVs, new corners get UVs from the face they came from (in its plane), and sides that fold out of a face (like the
 * walls of an extrusion) are unfolded flat beside it. Points of one old piece that land on the same UV stay joined.
 */
export function carryUVs(before, after) {
  if (after.uvFresh) { delete after.uvFresh; if (M.hasUV(after)) return after; } // the tool laid out its own UVs
  if (!M.hasUV(before)) { delete after.uv; delete after.fu; return after; }
  const F0 = before.f, F1 = after.f;
  if (F0.length === F1.length && F0.every((f, i) => { const g = F1[i]; return g.length === f.length && f.every((v, k) => v === g[k]); })) { after.uv = before.uv.map((q) => q.slice()); after.fu = before.fu.map((x) => x.slice()); return after; }
  const bb = M.bounds(before); const q = (Math.hypot(...bb.size) || 1) * 1e-7;
  const key = (p) => Math.round(p[0] / q) + ',' + Math.round(p[1] / q) + ',' + Math.round(p[2] / q);
  const oldAt = new Map(); before.v.forEach((p, i) => { const k = key(p); const a = oldAt.get(k); if (a) a.push(i); else oldAt.set(k, [i]); });
  const vf0 = M.vertexFaces(before); const n0 = F0.map((f) => M.faceNormal(before, f)); const c0 = F0.map((f) => M.faceCenter(before, f));
  const frames = new Map(); const frameOf = (s) => { let fr = frames.get(s); if (!fr) frames.set(s, (fr = faceFrame(before, F0[s], n0[s]))); return fr; };
  const unchanged = new Uint8Array(F0.length);
  for (let i = 0; i < Math.min(F0.length, F1.length); i++) { const f = F0[i], g = F1[i]; if (f.length === g.length && g.every((v, k) => after.v[v] && key(after.v[v]) === key(before.v[f[k]]))) unchanged[i] = 1; }
  const sh = unionFind(before.uv.length); before.fu.forEach((fu) => { for (let k = 1; k < fu.length; k++) sh.join(fu[0], fu[k]); });
  // old face middles on a grid, for faces that share no corner with the old shape
  const cell = Math.max(q * 10, (Math.hypot(...bb.size) || 1) / Math.max(1, Math.cbrt(F0.length)));
  const ckey = (p) => Math.floor(p[0] / cell) + ',' + Math.floor(p[1] / cell) + ',' + Math.floor(p[2] / cell);
  const grid = new Map(); c0.forEach((c, i) => { const k = ckey(c); const a = grid.get(k); if (a) a.push(i); else grid.set(k, [i]); });
  const nearest = (c, n) => {
    const [cx, cy, cz] = [0, 1, 2].map((k) => Math.floor(c[k] / cell)); let best = -1, bd = Infinity;
    for (let r = 1; r < 64 && best < 0; r *= 2) {
      for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) { const a = grid.get(x + ',' + y + ',' + z); if (a) for (const i of a) { const d = len(sub(c, c0[i])) * (1.5 - 0.5 * dot(n, n0[i])); if (d < bd) { bd = d; best = i; } } }
    }
    if (best < 0) for (let i = 0; i < F0.length; i++) { const d = len(sub(c, c0[i])); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const uv = [], fu = new Array(F1.length), pts = new Map();
  const point = (vi, s, t) => { const k = vi + '|' + s + '|' + Math.round(t[0] * 1e6) + '|' + Math.round(t[1] * 1e6); let j = pts.get(k); if (j === undefined) { j = uv.length; uv.push([t[0], t[1]]); pts.set(k, j); } return j; };
  for (let fi = 0; fi < F1.length; fi++) {
    const f = F1[fi];
    if (fi < F0.length && unchanged[fi]) { const SU = before.fu[fi]; const s = sh.find(SU[0]); fu[fi] = f.map((vi, k) => point(vi, s, before.uv[SU[k]])); continue; } // the same face as before
    const n = M.faceNormal(after, f); const c = M.faceCenter(after, f);
    const old = f.map((vi) => (after.v[vi] ? oldAt.get(key(after.v[vi])) || null : null));
    const cand = new Map();
    old.forEach((list) => { if (!list) return; const seen = new Set(); for (const ov of list) for (const of of vf0[ov]) if (!seen.has(of)) { seen.add(of); cand.set(of, (cand.get(of) || 0) + 1); } });
    if (fi < F0.length && !cand.has(fi) && dot(n, n0[fi]) > 0.3) cand.set(fi, 0);
    let src = -1, best = -Infinity;
    for (const [of, cnt] of cand) {
      // shared corners count most, then lying in the old face (in its plane, inside its outline), then facing the same way
      const fr = frameOf(of); const d = sub(c, fr.o); const inside = Math.abs(dot(d, fr.n)) <= 0.25 * fr.r && inPolygon(fr.Q, dot(d, fr.e1), dot(d, fr.e2), fr.r * 1e-3) ? 1 : 0;
      const nd = dot(n, n0[of]); let s = cnt * 10 + inside * 10 + unchanged[of] * 3 + (of === fi ? 2 : 0) + nd * 4;
      if (Math.abs(nd) < 0.7) { // folded against it: only a true neighbor (one that runs along the shared edge the other way) unfolds the right way round
        const S = F0[of], L = S.length;
        for (let k = 0; k < f.length; k++) { const A = old[k], B = old[(k + 1) % f.length]; if (!A || !B) continue; const ia = S.findIndex((v) => A.includes(v)), ib = S.findIndex((v) => B.includes(v)); if (ia < 0 || ib < 0) continue; if ((ib + 1) % L === ia) { s += 6; break; } if ((ia + 1) % L === ib) { s -= 6; break; } }
      }
      if (s > best) { best = s; src = of; }
    }
    if (src < 0) src = nearest(c, n);
    if (src < 0) { fu[fi] = null; continue; }
    const S = F0[src], SU = before.fu[src], T = SU.map((j) => before.uv[j]); const shellId = sh.find(SU[0]); const fr = frameOf(src);
    const atS = f.map((vi, k) => (old[k] ? S.findIndex((ov) => old[k].includes(ov)) : -1));
    // a side folding out of the old face: unfold it flat about the edge they share
    let hinge = null;
    if (Math.abs(dot(n, n0[src])) < 0.7) for (let k = 0; k < f.length && !hinge; k++) {
      const a = atS[k], b = atS[(k + 1) % f.length]; if (a < 0 || b < 0 || a === b) continue; if ((a + 1) % S.length !== b && (b + 1) % S.length !== a) continue;
      const A = before.v[S[a]], e = norm(sub(before.v[S[b]], A)); let w = norm(cross(n0[src], e)); if (dot(w, sub(c0[src], A)) > 0) w = mul(w, -1);
      hinge = { A, e, w };
    }
    fu[fi] = f.map((vi, k) => {
      if (atS[k] >= 0) return point(vi, shellId, T[atS[k]]);
      if (old[k]) { // an old point of the same piece, from another face: its own UV
        for (const ov of old[k]) for (const of of vf0[ov]) { const kk = F0[of].indexOf(ov); const j = before.fu[of][kk]; if (sh.find(j) === shellId) return point(vi, shellId, before.uv[j]); }
      }
      let P = after.v[vi];
      if (hinge) { const d = sub(P, hinge.A); const along = dot(d, hinge.e); const off = len(sub(d, mul(hinge.e, along))); P = add(add(hinge.A, mul(hinge.e, along)), mul(hinge.w, off)); }
      const d = sub(P, fr.o); return point(vi, shellId, uvAt(fr, T, dot(d, fr.e1), dot(d, fr.e2)));
    });
  }
  after.uv = uv; after.fu = fu; M.compactUV(after);
  if (!M.hasUV(after) && after.fu) ensureUV(after);
  return after;
}
