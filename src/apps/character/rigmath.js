// Enterprise Character: a small skeleton calculator (no three.js), used to place body shapes on bones.
// Rotations are 3×3 matrices (row major) from degrees in the X, then Y, then Z order three.js uses.
const D2R = Math.PI / 180;

export function rotEuler(ex = 0, ey = 0, ez = 0) {
  const a = Math.cos(ex * D2R), b = Math.sin(ex * D2R), c = Math.cos(ey * D2R), d = Math.sin(ey * D2R), e = Math.cos(ez * D2R), f = Math.sin(ez * D2R);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [c * e, -c * f, d, af + be * d, ae - bf * d, -b * c, bf - ae * d, be + af * d, a * c];
}
export const mulM = (A, B) => [
  A[0] * B[0] + A[1] * B[3] + A[2] * B[6], A[0] * B[1] + A[1] * B[4] + A[2] * B[7], A[0] * B[2] + A[1] * B[5] + A[2] * B[8],
  A[3] * B[0] + A[4] * B[3] + A[5] * B[6], A[3] * B[1] + A[4] * B[4] + A[5] * B[7], A[3] * B[2] + A[4] * B[5] + A[5] * B[8],
  A[6] * B[0] + A[7] * B[3] + A[8] * B[6], A[6] * B[1] + A[7] * B[4] + A[8] * B[7], A[6] * B[2] + A[7] * B[5] + A[8] * B[8],
];
export const mulV = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
export const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** Value from a table of [x, y] pairs (sorted by x), straight lines between them. */
export function table(rows, x) {
  if (x <= rows[0][0]) return rows[0][1];
  for (let i = 1; i < rows.length; i++) if (x <= rows[i][0]) { const [x0, y0] = rows[i - 1], [x1, y1] = rows[i]; return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0); }
  return rows[rows.length - 1][1];
}
/** Column vectors of a rotation: the bone's own x, y and z axes in world space. */
export const axesOf = (M) => ({ u: [M[0], M[3], M[6]], v: [M[1], M[4], M[7]], w: [M[2], M[5], M[8]] });
/** Axes from three direction vectors (any lengths, made orthonormal, w kept). */
export function axesFrom(w, uHint) {
  const ww = norm(w); let u = sub(uHint, mul(ww, dot(uHint, ww)));
  if (len(u) < 1e-6) u = Math.abs(ww[0]) < 0.9 ? cross([1, 0, 0], ww) : cross([0, 1, 0], ww);
  u = norm(u); return { u, v: cross(ww, u), w: ww };
}

/**
 * A skeleton: bones added parent first, each with an offset from its parent (in the parent's own space at
 * rest) and a bind rotation (the pose the body is shaped in, e.g. arms out). world() gives each bone's place.
 */
export class Rig {
  constructor() { this.bones = []; this.byName = new Map(); }
  add(name, parent, offset, bind = [0, 0, 0]) {
    const p = parent == null ? -1 : typeof parent === 'number' ? parent : this.byName.get(parent);
    if (p === undefined) throw new Error('No bone ' + parent);
    const b = { name, parent: p, offset: offset.slice(), bind: bind.slice(), index: this.bones.length };
    this.bones.push(b); this.byName.set(name, b.index); this.dirty = true; return b.index;
  }
  idx(name) { return this.byName.get(name); }
  solve() {
    for (const b of this.bones) {
      const R = rotEuler(...b.bind);
      if (b.parent < 0) { b.M = R; b.p = b.offset.slice(); } else { const P = this.bones[b.parent]; b.M = mulM(P.M, R); b.p = add(P.p, mulV(P.M, b.offset)); }
    }
    this.dirty = false; return this;
  }
  pos(name) { if (this.dirty) this.solve(); return this.bones[this.idx(name)].p.slice(); }
  /** A point given in a bone's own space, in world space. */
  at(name, local) { if (this.dirty) this.solve(); const b = this.bones[this.idx(name)]; return add(b.p, mulV(b.M, local)); }
  /** A direction in a bone's own space, in world space. */
  dir(name, local) { if (this.dirty) this.solve(); return mulV(this.bones[this.idx(name)].M, local); }
  axes(name) { if (this.dirty) this.solve(); return axesOf(this.bones[this.idx(name)].M); }
  /** Plain data for three.js and saving. */
  toJSON() { if (this.dirty) this.solve(); return this.bones.map((b) => ({ name: b.name, parent: b.parent, offset: b.offset, bind: b.bind, pos: b.p })); }
}
