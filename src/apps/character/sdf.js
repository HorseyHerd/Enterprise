// Enterprise Character: shapes made of smooth primitives (signed distance fields). A body is a list of
// round cones, ellipsoids, rounded boxes and lofts (measured cross-sections swept along a torso or a limb),
// each tied to a body part, a bone and a material slot.
// Parts form a tree (torso → arm → hand → finger): a part melts into its parent, but sister parts
// (two fingers, two legs) never melt into each other, so fingers stay apart and legs don't web.
// Pure math with no DOM and no three.js, so the mesher can run it in a worker.

export const T_CONE = 0, T_ELL = 1, T_BOX = 2, T_SPH = 3, T_WEDGE = 4, T_LOFT = 5, T_BUMP = 6;
const SEC = 16; // floats per loft cross-section (kept after the primitives)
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
//  bump (raises or dents the surface of its part smoothly, like a muscle or a fat pad under the skin, with no
//  edge where it ends): 1 op 2, 8..10 center, 11..13 radii, 14 height (negative dents), 16..24 axes
//  loft: 8..10 origin, 11 where its cross-sections start in the array, 12 how many, 13 / 14 lengths of the
//  rounded ends (0 flat), 16..24 axes u, v (the sweep direction), w. A cross-section is
//  [s, cu, cw, ru, rn, rw, rb, bone1, bone2, mix, and the slopes of cu, cw, ru, rn, rw, rb]: its place along v,
//  its center's offset along u and w, and its four radii (toward +u, -u, +w, -w, each a quarter ellipse, so
//  the outline stays smooth and can be fuller on one side), with the bones it belongs to.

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
  // Order: by stage, then adds, bumps and subtracts within a stage; keep the builder's order otherwise.
  const rank = (q) => (q.t === 'bump' ? 1 : q.op === 'sub' ? 2 : 0);
  prims.sort((a, b) => (a.stage || 0) - (b.stage || 0) || rank(a) - rank(b) || a._i - b._i);
  const n = prims.length;
  let extra = 0; for (const p of prims) if (p.t === 'loft') extra += p.secs.length * SEC;
  const P = new Float32Array(n * S + extra); let next = n * S;
  const lo = [BIG, BIG, BIG], hi = [-BIG, -BIG, -BIG];
  for (let i = 0; i < n; i++) {
    const p = prims[i], o = i * S;
    P[o + 1] = p.t === 'bump' ? 2 : p.op === 'sub' ? 1 : 0; P[o + 2] = p.t === 'bump' ? 0 : Math.max(0, p.k || 0); P[o + 3] = p.part || 0; P[o + 4] = p.bone ?? 0; P[o + 5] = p.tag ?? -1;
    P[o + 6] = p.bone2 ?? -1; P[o + 7] = p.stage || 0; P[o + 30] = p.w ?? 1; P[o + 31] = 0;
    let bc, br;
    if (p.t === 'cone') {
      P[o] = T_CONE; const a = p.a, b = p.b.slice(); let r1 = Math.max(1e-5, p.r1), r2 = Math.max(1e-5, p.r2 ?? p.r1);
      let bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2]; let L = len3(bax, bay, baz);
      if (L < 1e-6) { b[1] += 1e-5; bay = 1e-5; L = 1e-5; }
      if (Math.abs(r1 - r2) > L * 0.98) { const m = (r1 + r2) / 2, h = L * 0.49; if (r1 > r2) { r1 = m + h; r2 = m - h; } else { r1 = m - h; r2 = m + h; } r1 = Math.max(1e-5, r1); r2 = Math.max(1e-5, r2); }
      P.set(a, o + 8); P.set(b, o + 11); P[o + 14] = r1; P[o + 15] = r2; P[o + 23] = p.chain || 0;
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
    } else if (p.t === 'bump') {
      P[o] = T_BUMP; const ax = p.axes || frame([0, 0, 1], [1, 0, 0]);
      P.set(p.c, o + 8); P.set(p.r.map((v) => Math.max(1e-5, v)), o + 11); P[o + 14] = p.h || 0; P[o + 31] = Math.max(...p.r);
      P.set(ax.u, o + 16); P.set(ax.v, o + 19); P.set(ax.w, o + 22);
      bc = p.c; br = Math.max(...p.r);
      if ((p.h || 0) > 0) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p.c[k] - br); hi[k] = Math.max(hi[k], p.c[k] + br); }
    } else if (p.t === 'loft') {
      P[o] = T_LOFT; const ax = p.axes; P.set(p.o, o + 8); P[o + 11] = next; P[o + 12] = p.secs.length; P[o + 13] = p.cap0 || 0; P[o + 14] = p.cap1 || 0;
      P.set(ax.u, o + 16); P.set(ax.v, o + 19); P.set(ax.w, o + 22);
      const L = packLoft(P, next, p.secs); next += p.secs.length * SEC;
      bc = [0, 1, 2].map((k) => p.o[k] + ax.u[k] * L.c[0] + ax.v[k] * L.c[1] + ax.w[k] * L.c[2]);
      br = L.r + Math.max(p.cap0 || 0, p.cap1 || 0);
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
  if (p.t === 'loft') { const ax = p.axes, s0 = p.secs[0].s - (p.cap0 || 0), s1 = p.secs[p.secs.length - 1].s + (p.cap1 || 0); const r = Math.max(...p.secs.map((q) => Math.max(q.ru, q.rn, q.rw, q.rb) + Math.hypot(q.cu || 0, q.cw || 0)));
    const a = [0, 1, 2].map((k) => p.o[k] + ax.v[k] * s0), b = [0, 1, 2].map((k) => p.o[k] + ax.v[k] * s1); return { c: [0, 1, 2].map((k) => (a[k] + b[k]) / 2), e: [0, 1, 2].map((k) => Math.abs(a[k] - b[k]) / 2 + r) }; }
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
  if (t === T_LOFT) return loftDist(P, o, x, y, z);
  if (t === T_BUMP) { const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10]; return Math.sqrt(dx * dx + dy * dy + dz * dz) - P[o + 31]; }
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

/**
 * Store a loft's cross-sections at P[at] with the slopes of their measurements, for a smooth sweep
 * (monotone cubic: no bulge or dip between two sections that the sections themselves don't have).
 * Returns the bounding sphere in the loft's own axes.
 */
function packLoft(P, at, secs) {
  const n = secs.length, keys = ['cu', 'cw', 'ru', 'rn', 'rw', 'rb'];
  for (let i = 0; i < n; i++) {
    const q = secs[i], o = at + i * SEC;
    P[o] = q.s; P[o + 1] = q.cu || 0; P[o + 2] = q.cw || 0; P[o + 3] = Math.max(1e-4, q.ru); P[o + 4] = Math.max(1e-4, q.rn); P[o + 5] = Math.max(1e-4, q.rw); P[o + 6] = Math.max(1e-4, q.rb);
    P[o + 7] = q.b1 ?? 0; P[o + 8] = q.b2 ?? q.b1 ?? 0; P[o + 9] = q.mix || 0;
  }
  for (let k = 0; k < 6; k++) {
    const val = (i) => P[at + i * SEC + 1 + k], sAt = (i) => P[at + i * SEC];
    const sec = []; for (let i = 0; i < n - 1; i++) sec.push((val(i + 1) - val(i)) / Math.max(1e-6, sAt(i + 1) - sAt(i)));
    for (let i = 0; i < n; i++) {
      let m;
      if (n < 2) m = 0;
      else if (i === 0) m = sec[0] * 0.5; else if (i === n - 1) m = sec[n - 2] * 0.5;
      else if (sec[i - 1] * sec[i] <= 0) m = 0; // a peak or a dip: flat there
      else { const h0 = sAt(i) - sAt(i - 1), h1 = sAt(i + 1) - sAt(i); m = (sec[i - 1] * h1 + sec[i] * h0) / (h0 + h1); const lim = 3 * Math.min(Math.abs(sec[i - 1]), Math.abs(sec[i])); if (Math.abs(m) > lim) m = Math.sign(m) * lim; }
      P[at + i * SEC + 10 + k] = m;
    }
  }
  const s0 = secs[0].s, s1 = secs[n - 1].s; const c = [0, (s0 + s1) / 2, 0]; let r = 0;
  for (const q of secs) { const rad = Math.max(q.ru, q.rn, q.rw, q.rb) * 1.15; r = Math.max(r, Math.hypot(q.cu || 0, q.s - c[1], q.cw || 0) + rad); }
  return { c, r };
}

const LV = new Float64Array(13); // scratch: interpolated cu, cw, ru, rn, rw, rb, their slopes, and where it ends
/** The measurements of a loft at s along its axis (clamped to its ends); slopes are 0 past the ends. */
function loftAt(P, at, n, s) {
  const s0 = P[at], s1 = P[at + (n - 1) * SEC];
  let i = 0;
  // Past the ends the outline stops changing; its rate of change at the end carries on into the distance
  // estimate's scale (fading out over the cap, see loftDist), so the estimate has no jump there.
  if (s <= s0 || n < 2) { for (let k = 0; k < 6; k++) { LV[k] = P[at + 1 + k]; LV[6 + k] = n < 2 ? 0 : P[at + 10 + k]; } LV[12] = 0; return LV; }
  if (s >= s1) { const o = at + (n - 1) * SEC; for (let k = 0; k < 6; k++) { LV[k] = P[o + 1 + k]; LV[6 + k] = P[o + 10 + k]; } LV[12] = n - 1; return LV; }
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[at + m * SEC] <= s) lo = m; else hi = m; } i = lo;
  const a = at + i * SEC, b = a + SEC, h = P[b] - P[a], t = (s - P[a]) / h, t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  // The rates of change eased between the sections' (not the curve's exact slope, whose own rate jumps at
  // each section): they only scale the distance estimate, and eased they keep it smooth across sections.
  const ez = t2 * (3 - 2 * t);
  for (let k = 0; k < 6; k++) {
    const p0 = P[a + 1 + k], p1 = P[b + 1 + k], m0 = P[a + 10 + k], m1 = P[b + 10 + k];
    LV[k] = h00 * p0 + h10 * h * m0 + h01 * p1 + h11 * h * m1; LV[6 + k] = m0 + (m1 - m0) * ez;
  }
  LV[12] = i + t; return LV;
}

/** Distance to a loft: the cross-section's outline as an implicit curve, corrected for how fast it changes along the axis. */
function loftDist(P, o, x, y, z) {
  const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10];
  const lu = dx * P[o + 16] + dy * P[o + 17] + dz * P[o + 18], ls = dx * P[o + 19] + dy * P[o + 20] + dz * P[o + 21], lw = dx * P[o + 22] + dy * P[o + 23] + dz * P[o + 24];
  const at = P[o + 11], n = P[o + 12]; const L = loftAt(P, at, n, ls);
  const s0 = P[at], s1 = P[at + (n - 1) * SEC];
  let e = 0, cap = 0, sg = 0;
  if (ls < s0) { e = s0 - ls; cap = P[o + 13]; sg = -1; } else if (ls > s1) { e = ls - s1; cap = P[o + 14]; sg = 1; }
  if (e > 0 && cap > 0) {
    // Past a rounded end the outline carries on the way it was going and eases off over the cap, so the
    // surface leaves the end without a crease (radii never shrink below a third of the end's).
    const r = Math.min(e, cap), q = r / cap, f = 1 - q * q, g = sg * r * (1 - (q * q) / 3);
    for (let k = 0; k < 6; k++) { const v = L[k] + L[6 + k] * g; L[k] = k < 2 ? v : Math.max(v, L[k] / 3); L[6 + k] *= f; }
  } else if (e > 0) for (let k = 6; k < 12; k++) L[k] = 0;
  const du = lu - L[0], dw = lw - L[1];
  const A = du >= 0 ? L[2] : L[3], Ap = du >= 0 ? L[8] : L[9], B = dw >= 0 ? L[4] : L[5], Bp = dw >= 0 ? L[10] : L[11];
  const ax = du / A, az = dw / B;
  // the end closes over the cap (cubed, so the distance's slope has no kink where the cap starts)
  const ae = cap > 0 ? e / cap : 0, ae3 = ae * ae * ae;
  const k0 = Math.sqrt(ax * ax + az * az + ae3);
  let d;
  if (k0 < 1e-9) d = -Math.min(A, B);
  else {
    const gu = ax / (A * k0), gw = az / (B * k0);
    let gs = (ax * (-L[6] / A - ax * Ap / A) + az * (-L[7] / B - az * Bp / B)) / k0;
    if (cap > 0) gs += (sg * 1.5 * ae * ae) / (cap * k0);
    d = (k0 - 1) / Math.sqrt(gu * gu + gs * gs + gw * gw);
  }
  // The estimate can run a little long where the outline changes fast: outside, it is shortened by up to
  // 15%, easing in from the surface so the distance stays smooth there (surface directions come from it).
  if (d > 0) d -= 0.15 * d * d / (d + 0.004);
  if (e > 0 && cap <= 0) d = d > 0 ? Math.sqrt(d * d + e * e) : Math.max(d, e);
  // Far away the distance to the bounding sphere is the better (still safe) answer; the two are joined
  // smoothly, never above either's maximum.
  const bx = x - P[o + 25], by = y - P[o + 26], bz = z - P[o + 27], ds = Math.sqrt(bx * bx + by * by + bz * bz) - (P[o + 28] - P[o + 2]);
  return maxBelow(d, ds, 0.01);
}

/** max(a, b) with the corner rounded off from below over a width c: smooth, and never above max(a, b). */
function maxBelow(a, b, c) {
  const x = Math.abs(a - b); if (x >= c) return a > b ? a : b;
  const t = x / c; return (a + b) * 0.5 + x * t * (2 - t) * 0.5;
}

/** The bones of a loft where a point falls along it: [bone, weight, bone, weight, bone, weight, bone, weight]. */
export function loftBones(P, o, x, y, z, out) {
  const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10];
  const ls = dx * P[o + 19] + dy * P[o + 20] + dz * P[o + 21];
  const at = P[o + 11], n = P[o + 12]; const f = loftAt(P, at, n, ls)[12];
  const i = Math.min(n - 1, Math.floor(f)), t0 = f - i, t = t0 * t0 * (3 - 2 * t0);
  const a = at + i * SEC, b = at + Math.min(n - 1, i + 1) * SEC;
  out[0] = P[a + 7]; out[1] = (1 - P[a + 9]) * (1 - t); out[2] = P[a + 8]; out[3] = P[a + 9] * (1 - t);
  out[4] = P[b + 7]; out[5] = (1 - P[b + 9]) * t; out[6] = P[b + 8]; out[7] = P[b + 9] * t;
  return out;
}

/** How far a smooth blend of two distances (over k) reaches out past the nearer one. */
function blendBulge(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return h * h * k * 0.25; }

/** How much of a bump's height applies at a point: 1 at its center, falling smoothly to 0 at its edge. */
export function bumpK(P, o, x, y, z) {
  const dx = x - P[o + 8], dy = y - P[o + 9], dz = z - P[o + 10];
  const a = (dx * P[o + 16] + dy * P[o + 17] + dz * P[o + 18]) / P[o + 11], b = (dx * P[o + 19] + dy * P[o + 20] + dz * P[o + 21]) / P[o + 12], c = (dx * P[o + 22] + dy * P[o + 23] + dz * P[o + 24]) / P[o + 13];
  const q = a * a + b * b + c * c; if (q >= 1) return 0; const f = 1 - q; return f * f;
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
  /** One shape added to (or cut from, or bumping) the running distance of its part. */
  function acc(cur, o, x, y, z) {
    const op = P[o + 1];
    if (op === 2) return cur < BIG ? cur - P[o + 14] * bumpK(P, o, x, y, z) : cur;
    const d = primDist(P, o, x, y, z), k = P[o + 2];
    if (op === 0) { if (k > 0) { const h = Math.max(k - Math.abs(cur - d), 0) / k; return Math.min(cur, d) - h * h * k * 0.25; } return d < cur ? d : cur; }
    if (cur >= BIG) return cur;
    const nd = -d; if (k > 0) { const h = Math.max(k - Math.abs(cur - nd), 0) / k; return Math.max(cur, nd) + h * h * k * 0.25; } return nd > cur ? nd : cur;
  }
  // A chain is a run of cones that make one bent tube (`chain` is the same number on each): they are joined with a
  // plain union, which is already smooth where they meet end to end, and the tube as a whole is then blended into its
  // part. (Blending each piece in on its own leaves a ring at every joint.)
  function joinChain(dc, o) {
    const part = P[o + 3], cur = partD[part], k = P[o + 2];
    if (k > 0) { const hh = Math.max(k - Math.abs(cur - dc), 0) / k; partD[part] = Math.min(cur, dc) - hh * hh * k * 0.25; } else if (dc < cur) partD[part] = dc;
  }
  function evalRange(L, s, e, x, y, z) {
    partD.fill(BIG);
    let chD = BIG, chO = -1;
    for (let j = s; j < e; j++) {
      const o = L[j];
      if (P[o] === T_CONE && P[o + 23] > 0 && P[o + 1] === 0) {
        if (chO >= 0 && P[chO + 23] !== P[o + 23]) { joinChain(chD, chO); chD = BIG; }
        const d = primDist(P, o, x, y, z); if (d < chD) chD = d; chO = o; continue;
      }
      if (chO >= 0) { joinChain(chD, chO); chD = BIG; chO = -1; }
      const part = P[o + 3]; partD[part] = acc(partD[part], o, x, y, z);
    }
    if (chO >= 0) joinChain(chD, chO);
    for (let i = 0; i < nParts; i++) comb[i] = partD[i];
    for (let c = nParts - 1; c >= 1; c--) {
      const dc = comb[c]; if (dc >= BIG) continue;
      const p = parents[c], dp = partD[p];
      const v = dp >= BIG ? dc : Math.min(dp, dc) - blendBulge(dp, dc, partK[c]);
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
