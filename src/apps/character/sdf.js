// Enterprise Character: shapes made of smooth primitives (signed distance fields). A body is a list of
// round cones, ellipsoids and rounded boxes, each tied to a body part, a bone and a material slot.
// Parts form a tree (torso → arm → hand → finger): a part melts into its parent, but sister parts
// (two fingers, two legs) never melt into each other, so fingers stay apart and legs don't web.
// Pure math with no DOM and no three.js, so the mesher can run it in a worker.

export const T_CONE = 0, T_ELL = 1, T_BOX = 2, T_SPH = 3, T_WEDGE = 4;
const S = 32; // floats per primitive
// Layout of one primitive:
//  0 type  1 op (0 add, 1 subtract)  2 k (blend)  3 part  4 bone  5 tag (material slot, -1 skin)  6 bone2  7 stage
//  8..10 a (cone start) or center   11..13 b (cone end) | radii (ellipsoid) | half sizes (box)
//  14 r1 (cone) | sphere radius | box rounding   15 r2 (cone) | shell half thickness (ellipsoid, 0 solid)
//  wedge (the space between two planes through a hinge line, like an eye opening): 8..10 a point on the hinge,
//  11..13 the upper plane's normal, 16..18 the lower plane's normal (both point out of the opening)
//  16..24 local axes u, v, w (ellipsoid, box)  |  cone: 16..18 b-a, 19 l2, 20 rr, 21 a2, 22 il2
//  25..27 bounding sphere center   28 bounding radius (with blend)   29 skin weight width (sigma)
//  30 detail weight (how much this shape counts for bones)   31 spare

const BIG = 1e9;
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
function norm3(v) { const l = len3(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

/** Three unit axes from a main direction (w) and a hint for the second (u). */
export function frame(w, uHint = [1, 0, 0]) {
  const ww = norm3(w); let u = uHint;
  const d = u[0] * ww[0] + u[1] * ww[1] + u[2] * ww[2];
  u = [u[0] - d * ww[0], u[1] - d * ww[1], u[2] - d * ww[2]];
  if (len3(u[0], u[1], u[2]) < 1e-6) u = Math.abs(ww[0]) < 0.9 ? cross([1, 0, 0], ww) : cross([0, 1, 0], ww);
  u = norm3(u); const v = cross(ww, u);
  return { u, v, w: ww };
}

/**
 * Turn a scene description into typed arrays the evaluator reads fast.
 * scene: { prims: [...], parts: [{name, parent, k}], ... } (see body.js for how prims are written)
 */
export function compile(scene) {
  const prims = scene.prims.slice().map((p, i) => ({ ...p, _i: i }));
  // Order: by stage, then adds before subtracts within a stage; keep the builder's order otherwise.
  prims.sort((a, b) => (a.stage || 0) - (b.stage || 0) || (a.op === 'sub') - (b.op === 'sub') || a._i - b._i);
  const n = prims.length; const P = new Float32Array(n * S);
  const lo = [BIG, BIG, BIG], hi = [-BIG, -BIG, -BIG];
  for (let i = 0; i < n; i++) {
    const p = prims[i], o = i * S;
    P[o + 1] = p.op === 'sub' ? 1 : 0; P[o + 2] = Math.max(0, p.k || 0); P[o + 3] = p.part || 0; P[o + 4] = p.bone ?? 0; P[o + 5] = p.tag ?? -1;
    P[o + 6] = p.bone2 ?? -1; P[o + 7] = p.stage || 0; P[o + 30] = p.w ?? 1; P[o + 31] = 0;
    let bc, br;
    if (p.t === 'cone') {
      P[o] = T_CONE; const a = p.a, b = p.b.slice(); let r1 = Math.max(1e-5, p.r1), r2 = Math.max(1e-5, p.r2 ?? p.r1);
      let bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2]; let L = len3(bax, bay, baz);
      if (L < 1e-6) { b[1] += 1e-5; bay = 1e-5; L = 1e-5; }
      if (Math.abs(r1 - r2) > L * 0.98) { const m = (r1 + r2) / 2, h = L * 0.49; if (r1 > r2) { r1 = m + h; r2 = m - h; } else { r1 = m - h; r2 = m + h; } r1 = Math.max(1e-5, r1); r2 = Math.max(1e-5, r2); }
      P.set(a, o + 8); P.set(b, o + 11); P[o + 14] = r1; P[o + 15] = r2;
      const l2 = bax * bax + bay * bay + baz * baz, rr = r1 - r2;
      P[o + 16] = bax; P[o + 17] = bay; P[o + 18] = baz; P[o + 19] = l2; P[o + 20] = rr; P[o + 21] = l2 - rr * rr; P[o + 22] = 1 / l2;
      bc = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]; br = L / 2 + Math.max(r1, r2);
    } else if (p.t === 'ell' || p.t === 'box') {
      P[o] = p.t === 'ell' ? T_ELL : T_BOX; const ax = p.axes || frame([0, 0, 1], [1, 0, 0]);
      P.set(p.c, o + 8); P.set(p.t === 'ell' ? p.r.map((v) => Math.max(1e-5, v)) : p.h, o + 11); P[o + 14] = p.rr || 0; P[o + 15] = p.shell || 0;
      P.set(ax.u, o + 16); P.set(ax.v, o + 19); P.set(ax.w, o + 22);
      if (p.t === 'ell') P[o + 31] = Math.max(...p.r);
      bc = p.c; br = (p.t === 'ell' ? Math.max(...p.r) : len3(p.h[0], p.h[1], p.h[2])) + (p.shell || 0);
    } else if (p.t === 'wedge') {
      P[o] = T_WEDGE; P.set(p.c, o + 8); P.set(norm3(p.up), o + 11); P.set(norm3(p.down), o + 16);
      bc = p.c; br = p.reach || 0.05;
    } else { // sphere
      P[o] = T_SPH; P.set(p.c, o + 8); P[o + 14] = Math.max(1e-5, p.r); bc = p.c; br = p.r;
    }
    // A shape can change the surface wherever it is closer than its own blend plus the blends of every part
    // between it and the body (a finger's blend into the hand, the hand's into the arm...).
    const pad = P[o + 2] + chainK(scene.parts, p.part || 0);
    P[o + 25] = bc[0]; P[o + 26] = bc[1]; P[o + 27] = bc[2]; P[o + 28] = br + pad;
    P[o + 29] = p.sigma ?? Math.max(0.004, br * 0.35);
    if (P[o + 1] === 0) { // the octree only needs to cover what is added: use each shape's own box
      const ext = extentOf(p, br);
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], ext.c[k] - ext.e[k] - P[o + 2]); hi[k] = Math.max(hi[k], ext.c[k] + ext.e[k] + P[o + 2]); }
    }
  }
  const parts = scene.parts; const nParts = parts.length;
  const parents = new Int32Array(nParts), partK = new Float32Array(nParts);
  for (let i = 0; i < nParts; i++) { parents[i] = Math.max(0, Math.min(i - 1, parts[i].parent ?? 0)); partK[i] = Math.max(1e-6, parts[i].k || 0.002); }
  parents[0] = 0;
  return { P, n, nParts, parents, partK, lo, hi, prims, scene };
}

/** The blends of a part and its parents, added up (the body itself has none). */
function chainK(parts, i) {
  let sum = 0, guard = 0;
  while (i > 0 && guard++ < 64) { sum += parts[i]?.k || 0.002; const pa = parts[i]?.parent ?? 0; i = Math.max(0, Math.min(i - 1, pa)); }
  return sum;
}

/** A shape's center and half extents along x, y and z (a box around it). */
function extentOf(p, br) {
  if (p.t === 'cone') { const r = Math.max(p.r1, p.r2 ?? p.r1); return { c: [0, 1, 2].map((k) => (p.a[k] + p.b[k]) / 2), e: [0, 1, 2].map((k) => Math.abs(p.a[k] - p.b[k]) / 2 + r) }; }
  if ((p.t === 'ell' || p.t === 'box') && p.axes) {
    const r = p.t === 'ell' ? p.r : p.h; const sh = p.shell || 0; const ax = [p.axes.u, p.axes.v, p.axes.w];
    return { c: p.c, e: [0, 1, 2].map((k) => Math.abs(ax[0][k]) * (r[0] + sh) + Math.abs(ax[1][k]) * (r[1] + sh) + Math.abs(ax[2][k]) * (r[2] + sh)) };
  }
  if (p.t === 'ell' || p.t === 'box') { const r = p.t === 'ell' ? p.r : p.h; return { c: p.c, e: r.map((x) => x + (p.shell || 0)) }; }
  return { c: p.c || [0, 0, 0], e: [br, br, br] };
}

/** Distance from point (x, y, z) to primitive at offset o. */
export function primDist(P, o, x, y, z) {
  const t = P[o];
  if (t === T_CONE) {
    const pax = x - P[o + 8], pay = y - P[o + 9], paz = z - P[o + 10];
    const bax = P[o + 16], bay = P[o + 17], baz = P[o + 18], l2 = P[o + 19], rr = P[o + 20], a2 = P[o + 21], il2 = P[o + 22];
    const yy = pax * bax + pay * bay + paz * baz, zz = yy - l2;
    const qx = pax * l2 - bax * yy, qy = pay * l2 - bay * yy, qz = paz * l2 - baz * yy;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
    const k = (rr > 0 ? 1 : rr < 0 ? -1 : 0) * rr * rr * x2;
    if ((zz > 0 ? 1 : zz < 0 ? -1 : 0) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - P[o + 15];
    if ((yy > 0 ? 1 : yy < 0 ? -1 : 0) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - P[o + 14];
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - P[o + 14];
  }
  if (t === T_SPH) { const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10]; return Math.sqrt(dx * dx + dy * dy + dz * dz) - P[o + 14]; }
  if (t === T_WEDGE) {
    const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10];
    const a = dx * P[o + 11] + dy * P[o + 12] + dz * P[o + 13], b = dx * P[o + 16] + dy * P[o + 17] + dz * P[o + 18];
    return a > b ? a : b;
  }
  const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10];
  const lx = dx * P[o + 16] + dy * P[o + 17] + dz * P[o + 18], ly = dx * P[o + 19] + dy * P[o + 20] + dz * P[o + 21], lz = dx * P[o + 22] + dy * P[o + 23] + dz * P[o + 24];
  if (t === T_ELL) {
    const rx = P[o + 11], ry = P[o + 12], rz = P[o + 13];
    const ax = lx / rx, ay = ly / ry, az = lz / rz, k0 = Math.sqrt(ax * ax + ay * ay + az * az);
    const bx = ax / rx, by = ay / ry, bz = az / rz, k1 = Math.sqrt(bx * bx + by * by + bz * bz);
    let d = k1 > 1e-12 ? (k0 * (k0 - 1)) / k1 : -Math.min(rx, ry, rz);
    // The quick ellipsoid formula comes out far too small away from flat ellipsoids; the distance to the
    // bounding sphere is a true lower bound, so take whichever is larger (this also keeps the lookup grid exact).
    const ds = Math.sqrt(lx * lx + ly * ly + lz * lz) - P[o + 31]; if (ds > d) d = ds;
    const sh = P[o + 15]; return sh > 0 ? Math.abs(d) - sh : d;
  }
  // rounded box
  const r = P[o + 14];
  const qx = Math.abs(lx) - P[o + 11] + r, qy = Math.abs(ly) - P[o + 12] + r, qz = Math.abs(lz) - P[o + 13] + r;
  const mx = Math.max(qx, 0), my = Math.max(qy, 0), mz = Math.max(qz, 0);
  return Math.sqrt(mx * mx + my * my + mz * mz) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** Where along a cone (0 at a, 1 at b) a point falls. */
export function coneT(P, o, x, y, z) {
  const pax = x - P[o + 8], pay = y - P[o + 9], paz = z - P[o + 10];
  const t = (pax * P[o + 16] + pay * P[o + 17] + paz * P[o + 18]) * P[o + 22];
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/**
 * A grid of short lists: for each cell, the shapes that can matter near it. `margin` is how far from the
 * cell a query may look (a node's half diagonal), so a test never misses a shape.
 */
export function buildGrid(C, cell, margin) {
  const { P, n, lo, hi } = C;
  const o0 = [lo[0] - margin, lo[1] - margin, lo[2] - margin];
  const dims = [0, 1, 2].map((k) => Math.max(1, Math.ceil((hi[k] - lo[k] + 2 * margin) / cell)));
  const total = dims[0] * dims[1] * dims[2];
  const counts = new Int32Array(total + 1);
  const each = (fn) => {
    for (let i = 0; i < n; i++) {
      const o = i * S, cx = P[o + 25], cy = P[o + 26], cz = P[o + 27], r = P[o + 28] + margin;
      const i0 = Math.max(0, Math.floor((cx - r - o0[0]) / cell)), i1 = Math.min(dims[0] - 1, Math.floor((cx + r - o0[0]) / cell));
      const j0 = Math.max(0, Math.floor((cy - r - o0[1]) / cell)), j1 = Math.min(dims[1] - 1, Math.floor((cy + r - o0[1]) / cell));
      const k0 = Math.max(0, Math.floor((cz - r - o0[2]) / cell)), k1 = Math.min(dims[2] - 1, Math.floor((cz + r - o0[2]) / cell));
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        // sphere against the cell box
        const bx0 = o0[0] + ii * cell, by0 = o0[1] + j * cell, bz0 = o0[2] + k * cell;
        const qx = Math.max(bx0 - cx, 0, cx - bx0 - cell), qy = Math.max(by0 - cy, 0, cy - by0 - cell), qz = Math.max(bz0 - cz, 0, cz - bz0 - cell);
        if (qx * qx + qy * qy + qz * qz > r * r) continue;
        fn(ii + dims[0] * (j + dims[1] * k), o);
      }
    }
  };
  each((c) => counts[c + 1]++);
  for (let c = 0; c < total; c++) counts[c + 1] += counts[c];
  const list = new Int32Array(counts[total]); const fill = counts.slice(0, total);
  each((c, o) => { list[fill[c]++] = o; });
  return { o0, cell, dims, start: counts, list, margin };
}

/** The distance evaluator for a compiled scene: fast lists from grids, with every shape as the fallback. */
export function makeEvaluator(C, { cell = 0.03 } = {}) {
  const { P, n, nParts, parents, partK } = C;
  const fine = buildGrid(C, cell, cell * 0.9);
  const coarse = buildGrid(C, cell * 4, cell * 3.6);
  const all = new Int32Array(n); for (let i = 0; i < n; i++) all[i] = i * S;
  const partD = new Float64Array(nParts), comb = new Float64Array(nParts);
  const listAt = (G, x, y, z) => {
    const i = Math.floor((x - G.o0[0]) / G.cell), j = Math.floor((y - G.o0[1]) / G.cell), k = Math.floor((z - G.o0[2]) / G.cell);
    if (i < 0 || j < 0 || k < 0 || i >= G.dims[0] || j >= G.dims[1] || k >= G.dims[2]) return null;
    const c = i + G.dims[0] * (j + G.dims[1] * k); return [G.start[c], G.start[c + 1]];
  };
  function evalRange(L, s, e, x, y, z) {
    partD.fill(BIG);
    for (let j = s; j < e; j++) {
      const o = L[j]; const d = primDist(P, o, x, y, z); const part = P[o + 3], k = P[o + 2], cur = partD[part];
      if (P[o + 1] === 0) {
        if (k > 0) { const h = Math.max(k - Math.abs(cur - d), 0) / k; partD[part] = Math.min(cur, d) - h * h * k * 0.25; } else if (d < cur) partD[part] = d;
      } else if (cur < BIG) {
        const nd = -d; if (k > 0) { const h = Math.max(k - Math.abs(cur - nd), 0) / k; partD[part] = Math.max(cur, nd) + h * h * k * 0.25; } else if (nd > cur) partD[part] = nd;
      }
    }
    for (let i = 0; i < nParts; i++) comb[i] = partD[i];
    for (let c = nParts - 1; c >= 1; c--) {
      const dc = comb[c]; if (dc >= BIG) continue;
      const p = parents[c], dp = partD[p]; let v;
      if (dp >= BIG) v = dc; else { const k = partK[c]; const h = Math.max(k - Math.abs(dp - dc), 0) / k; v = Math.min(dp, dc) - h * h * k * 0.25; }
      if (v < comb[p]) comb[p] = v;
    }
    return comb[0];
  }
  /** Distance at a point; `reach` is how far around the point the answer must be right (a node's half diagonal). */
  function dist(x, y, z, reach = 0) {
    if (reach <= fine.margin) { const r = listAt(fine, x, y, z); if (r) return r[0] === r[1] ? 1 : evalRange(fine.list, r[0], r[1], x, y, z); return 1; }
    if (reach <= coarse.margin) { const r = listAt(coarse, x, y, z); if (r) return r[0] === r[1] ? 1 : evalRange(coarse.list, r[0], r[1], x, y, z); return 1; }
    return evalRange(all, 0, n, x, y, z);
  }
  /** The shapes near a point (for skin weights, materials and part ids). */
  function near(x, y, z) { const r = listAt(fine, x, y, z); return r ? fine.list.subarray(r[0], r[1]) : new Int32Array(0); }
  const grad = (x, y, z, e, out) => {
    const a = dist(x + e, y - e, z - e), b = dist(x - e, y - e, z + e), c = dist(x - e, y + e, z - e), d = dist(x + e, y + e, z + e);
    out[0] = a - b - c + d; out[1] = -a - b + c + d; out[2] = -a + b - c + d;
    const s = 1 / (4 * e); out[0] *= s; out[1] *= s; out[2] *= s; return out;
  };
  return { dist, near, grad, P, S, C, fine };
}

export const STRIDE = S;
