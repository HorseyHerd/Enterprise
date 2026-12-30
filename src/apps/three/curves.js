// Curves for Enterprise 3D: smooth or straight lines through points, and the surfaces made from them:
// revolve (turn a profile around an axis), extrude (push a shape out), loft (skin through several curves),
// sweep (move a profile along a path), fill (a flat face inside a closed curve) and tube (a thick line).
// Plain functions on arrays: a curve is { points: [[x, y, z]], closed, smooth }; meshes are { v, f }.
import * as M from './mesh.js';
import { shells, uvArea, layout } from './uv.js';

const { sub, add, mul, dot, cross, len, norm, lerp } = M.vec;
const ok = (p) => Array.isArray(p) && p.length >= 3 && p.every(Number.isFinite);
const clampInt = (v, lo, hi, d) => { v = Math.round(+v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };

/* ============================== Sampling ============================== */
/** One point on a centripetal Catmull-Rom span from p1 to p2 (t from 0 to 1): smooth, with no loops or overshoots at sharp turns. */
function catmull(p0, p1, p2, p3, t) {
  const step = (a, b) => Math.max(1e-6, Math.sqrt(len(sub(b, a))));
  const t1 = step(p0, p1), t2 = t1 + step(p1, p2), t3 = t2 + step(p2, p3); const u = t1 + (t2 - t1) * t;
  const L = (a, b, ta, tb) => add(mul(a, (tb - u) / (tb - ta)), mul(b, (u - ta) / (tb - ta)));
  const A1 = L(p0, p1, 0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  return L(L(A1, A2, 0, t2), L(A2, A3, t1, t3), t1, t2);
}
/**
 * Points along a curve, without repeating the first at the end of a closed one.
 * Straight curves give their own points; smooth ones `per` points for each span between two of them.
 */
export function sampleCurve(c, per = 12) {
  const P = (c?.points || []).filter(ok); const n = P.length; const closed = !!c?.closed && n >= 3;
  if (n < 2 || !c.smooth || (n === 2 && !closed)) return P.map((p) => p.slice());
  const k = clampInt(per, 1, 64, 12); const spans = closed ? n : n - 1; const out = [];
  const at = (i) => (closed ? P[((i % n) + n) % n] : i < 0 ? sub(mul(P[0], 2), P[1]) : i >= n ? sub(mul(P[n - 1], 2), P[n - 2]) : P[i]);
  for (let s = 0; s < spans; s++) { const p0 = at(s - 1), p1 = at(s), p2 = at(s + 1), p3 = at(s + 2); for (let j = 0; j < k; j++) out.push(j ? catmull(p0, p1, p2, p3, j / k) : p1.slice()); }
  if (!closed) out.push(P[n - 1].slice());
  return out;
}
/** Length of a line through points. */
export function polyLength(pts, closed) { let L = 0; for (let i = 0; i + 1 < pts.length; i++) L += len(sub(pts[i + 1], pts[i])); if (closed && pts.length > 2) L += len(sub(pts[0], pts[pts.length - 1])); return L; }
/** The same line with `n` points spread evenly along it. */
export function resample(pts, closed, n) {
  if (pts.length < 2) return pts.map((p) => p.slice());
  const ring = closed ? [...pts, pts[0]] : pts; const cum = [0]; for (let i = 1; i < ring.length; i++) cum.push(cum[i - 1] + len(sub(ring[i], ring[i - 1])));
  const total = cum[cum.length - 1] || 1; const count = closed ? n : n - 1; const out = []; let j = 0;
  for (let i = 0; i < n; i++) {
    const d = (total * i) / Math.max(1, count); while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const seg = cum[j + 1] - cum[j]; out.push(lerp(ring[j], ring[j + 1], seg > 1e-12 ? (d - cum[j]) / seg : 0));
  }
  return out;
}
/** The best-fitting plane of some points: { c: middle, n: direction it faces } (n is null for a straight line). */
export function planeOf(pts) {
  const c = mul(pts.reduce((a, p) => add(a, p), [0, 0, 0]), 1 / Math.max(1, pts.length)); let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) { const a = sub(pts[i], c), b = sub(pts[(i + 1) % pts.length], c); n = add(n, cross(a, b)); }
  if (len(n) > 1e-9) return { c, n: norm(n) };
  // an open, nearly straight curve: pick a plane that holds it, facing as upright as possible
  const d = norm(sub(pts[pts.length - 1], pts[0])); if (len(d) < 0.5) return { c, n: null };
  for (const up of [[0, 0, 1], [0, 1, 0], [1, 0, 0]]) { const m = cross(d, cross(up, d)); if (len(m) > 0.3) return { c, n: norm(m) }; }
  return { c, n: null };
}
/**
 * Frames along a path that turn as little as possible (no sudden flips): tangent t, normal r and binormal s at every point.
 * A closed path spreads any leftover turn evenly, so the ends meet without a seam.
 */
export function pathFrames(pts, closed) {
  const n = pts.length; const T = pts.map((p, i) => { const a = pts[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; const t = norm(sub(b, a)); return len(t) > 0.5 ? t : [0, 1, 0]; });
  const pl = planeOf(pts); let up = pl.n && closed ? pl.n : [0, 1, 0]; if (Math.abs(dot(up, T[0])) > 0.95) up = [1, 0, 0];
  const R = [norm(sub(up, mul(T[0], dot(up, T[0]))))];
  for (let i = 0; i + 1 < n; i++) { // double reflection (rotation-minimizing frames)
    const v1 = sub(pts[i + 1], pts[i]); const c1 = dot(v1, v1); if (c1 < 1e-20) { R.push(R[i]); continue; }
    const rL = sub(R[i], mul(v1, (2 / c1) * dot(v1, R[i]))), tL = sub(T[i], mul(v1, (2 / c1) * dot(v1, T[i])));
    const v2 = sub(T[i + 1], tL); const c2 = dot(v2, v2); R.push(c2 < 1e-20 ? rL : norm(sub(rL, mul(v2, (2 / c2) * dot(v2, rL)))));
  }
  if (closed && n > 2) { // the frame after going round, compared with the first: share out the difference
    const v1 = sub(pts[0], pts[n - 1]); const c1 = dot(v1, v1);
    let rEnd = R[n - 1]; if (c1 > 1e-20) { const rL = sub(R[n - 1], mul(v1, (2 / c1) * dot(v1, R[n - 1]))), tL = sub(T[n - 1], mul(v1, (2 / c1) * dot(v1, T[n - 1]))); const v2 = sub(T[0], tL); const c2 = dot(v2, v2); rEnd = c2 < 1e-20 ? rL : sub(rL, mul(v2, (2 / c2) * dot(v2, rL))); }
    const ang = Math.atan2(dot(cross(rEnd, R[0]), T[0]), dot(rEnd, R[0]));
    for (let i = 1; i < n; i++) R[i] = turn(R[i], T[i], (ang * i) / n);
  }
  const S = T.map((t, i) => norm(cross(t, R[i])));
  return { T, R, S };
}
/** Turn vector v around unit axis k by th radians. */
function turn(v, k, th) { const c = Math.cos(th), s = Math.sin(th); return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))); }

/* ============================== Mesh helpers ============================== */
/**
 * Texture coordinates for a grid of rings, in meters: one along each ring (its columns), the other from ring to ring (its rows),
 * each the average length over the grid, so a texture runs straight along the shape. A ring that goes all the way round,
 * or rows that loop back, get a seam (their own UV points where they meet the start). swap: rows give u, columns v.
 * Returns node(row, column) -> a UV point index.
 */
function gridUV(m, rings, { wrap, loop, swap = false, flipV = false }) {
  const n = rings.length, k = rings[0]?.length || 0; const P = (i, j) => m.v[rings[i % n][j % k]];
  const cols = wrap ? k : k - 1, rows = loop ? n : n - 1;
  const U = [0]; for (let j = 0; j < cols; j++) { let d = 0; for (let i = 0; i < n; i++) d += len(sub(P(i, j + 1), P(i, j))); U.push(U[j] + d / n); }
  const V = [0]; for (let i = 0; i < rows; i++) { let d = 0; for (let j = 0; j < k; j++) d += len(sub(P(i + 1, j), P(i, j))); V.push(V[i] + d / k); }
  const at = new Map();
  return (i, j) => { const key = i * (k + 2) + j; let x = at.get(key); if (x === undefined) { x = m.uv.length; const u = U[j], v = flipV ? U[cols] - u : u; m.uv.push(swap ? [V[i], v] : [v, V[i]]); at.set(key, x); } return x; };
}
/** Add a face with its corners' grid places. A corner that repeats the one before it (a point shared on an axis, like a cone's tip) is dropped, and the kept one sits halfway between the two in the layout. */
function gridFace(m, q, g, node) {
  const L = q.length; const f = [], fu = [];
  for (let t = 0; t < L; t++) {
    if (q[t] === q[(t + L - 1) % L]) continue; const nx = (t + 1) % L;
    if (q[nx] === q[t]) { const a = m.uv[node(...g[t])], b = m.uv[node(...g[nx])]; m.uv.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); fu.push(m.uv.length - 1); } else fu.push(node(...g[t]));
    f.push(q[t]);
  }
  if (f.length >= 3 && new Set(f).size === f.length) { m.f.push(f); m.fu.push(fu); }
}
/** Faces from rings of points: ring i joined to ring i + 1. wrap: the rings go all the way round. loop: the last ring joins the first. */
function skin(m, rings, { wrap, loop }) {
  const n = rings.length, k = rings[0]?.length || 0; const cols = wrap ? k : k - 1; const node = gridUV(m, rings, { wrap, loop });
  for (let i = 0; i + (loop ? 0 : 1) < n; i++) {
    const A = rings[i], B = rings[(i + 1) % n];
    for (let j = 0; j < cols; j++) { const jj = (j + 1) % k; gridFace(m, [A[j], A[jj], B[jj], B[j]], [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]], node); }
  }
}
const signedVolume = (m) => { let v = 0; for (const f of m.f) for (let i = 1; i + 1 < f.length; i++) v += dot(m.v[f[0]], cross(m.v[f[i]], m.v[f[i + 1]])); return v / 6; };
const flipAll = (m) => { m.f = m.f.map((f) => f.slice().reverse()); if (m.fu) m.fu = m.fu.map((x) => (x ? x.slice().reverse() : null)); };
/**
 * Finish a surface's texture layout: caps get a flat projection seen from outside, pieces that read mirrored from outside
 * are turned the right way, and everything is packed into the texture square (pieces keep their direction, so a texture runs along the shape).
 */
function finishUV(m) {
  if (!m.f.length) { delete m.uv; delete m.fu; return m; }
  m.f.forEach((f, fi) => {
    if (m.fu[fi]) return; const n = M.faceNormal(m, f); const up = Math.abs(n[1]) >= 0.9 ? [0, 0, n[1] > 0 ? -1 : 1] : [0, 1, 0];
    const r = norm(cross(up, n)), u2 = cross(n, r); m.fu[fi] = f.map((vi) => { m.uv.push([dot(m.v[vi], r), dot(m.v[vi], u2)]); return m.uv.length - 1; });
  });
  M.compactUV(m); if (!m.uv) return m;
  for (const fs of shells(m)) { let a = 0; for (const fi of fs) a += uvArea(m, fi); if (a < 0) { const pts = new Set(); for (const fi of fs) for (const j of m.fu[fi]) pts.add(j); for (const j of pts) m.uv[j][0] = -m.uv[j][0]; } }
  layout(m, null, { padding: 4, size: 1024, rotate: false });
  return m;
}
/** Make faces point outward: by volume for closed shapes, else away from a line (axis) or a middle point. */
function faceOut(m, { closed, from }) {
  if (closed) { if (signedVolume(m) < 0) flipAll(m); return; }
  let s = 0; for (const f of m.f) { const c = M.faceCenter(m, f); const o = from(c); s += dot(M.faceNormalRaw(m, f), sub(c, o)); }
  if (s < 0) flipAll(m);
}
/** A cap face over a ring of points. rev: the other way round (the first ring of a skin needs that to match its faces). */
const cap = (m, ring, rev = false) => { if (ring.length >= 3 && new Set(ring).size === ring.length) { m.f.push(rev ? ring.slice().reverse() : ring.slice()); m.fu.push(null); } }; // its UVs are made at the end, once it faces out
/** Add points, reusing one for spots that sit on the same place in a ring (like the tip of a cone on the axis). */
function addRing(m, pts) { return pts.map((p) => { m.v.push(p); return m.v.length - 1; }); }

/* ============================== Surfaces ============================== */
export const SURFACE_OPS = {
  revolve: { label: 'Revolve', icon: 'rotate-3d', curves: 1, desc: 'Turn the curve around an axis, like a vase on a potter’s wheel', params: { angle: 360, segments: 32, detail: 4, caps: true } },
  extrude: { label: 'Extrude', icon: 'arrow-up-from-line', curves: 1, desc: 'Push the curve’s shape out into a solid, like a logo or a cookie cutter', params: { depth: 0.5, taper: 1, caps: true, detail: 4 } },
  fill: { label: 'Fill', icon: 'paint-bucket', curves: 1, desc: 'A flat face inside a closed curve', params: { detail: 4 } },
  loft: { label: 'Loft', icon: 'layers', curves: 2, desc: 'Skin a surface through two or more curves, in the order you selected them', params: { steps: 8, caps: false, detail: 4, smooth: true } },
  sweep: { label: 'Sweep along path', icon: 'route', curves: 2, desc: 'Move the first curve (a profile) along the second (a path), like a pipe or a picture frame', params: { twist: 0, taper: 1, caps: true, detail: 2, pathDetail: 6 } },
};
export const SURFACE_LABELS = { angle: 'Angle', segments: 'Segments', detail: 'Curve detail', caps: 'Close the ends', depth: 'Depth', taper: 'Size at the end', steps: 'Steps between curves', smooth: 'Smooth between curves', twist: 'Twist', pathDetail: 'Path detail' };

/**
 * The polygon mesh of a surface made from curves. g = { op, curves: [{ points, closed, smooth }] (in the surface's own space),
 * axis: { o, d } (revolve), params }. Always returns a mesh (empty when the curves cannot make one).
 */
export function surfaceMesh(g = {}) {
  const op = SURFACE_OPS[g.op] ? g.op : 'revolve'; const p = { ...SURFACE_OPS[op].params, ...(g.params || {}) };
  const curves = (g.curves || []).filter((c) => (c?.points || []).filter(ok).length >= 2);
  const m = { v: [], f: [], uv: [], fu: [] }; if (curves.length < SURFACE_OPS[op].curves) return { v: [], f: [] };
  const detail = clampInt(p.detail, 1, 48, 4);
  try {
    if (op === 'revolve') revolve(m, curves[0], g.axis, p, detail);
    else if (op === 'extrude') extrude(m, curves[0], p, detail);
    else if (op === 'fill') fill(m, curves[0], detail);
    else if (op === 'loft') loft(m, curves, p, detail);
    else sweep(m, curves[0], curves[1], p, detail);
  } catch (e) { console.warn('surface', e); return { v: [], f: [] }; }
  return finishUV(m);
}
function revolve(m, c, axis, p, detail) {
  const o = ok(axis?.o) ? axis.o : [0, 0, 0]; let d = ok(axis?.d) ? norm(axis.d) : [0, 1, 0]; if (len(d) < 0.5) d = [0, 1, 0];
  const prof = sampleCurve(c, detail); const closedProf = !!c.closed && prof.length >= 3;
  const angle = Math.max(1, Math.min(360, +p.angle || 360)); const full = angle >= 359.999; const S = clampInt(p.segments, 3, 256, 32);
  const steps = full ? S : S + 1; const scale = Math.max(1e-6, ...prof.map((q) => len(sub(q, o))));
  const onAxis = prof.map((q) => { const r = sub(q, o); return len(sub(r, mul(d, dot(r, d)))) < 1e-6 * scale + 1e-9; });
  const shared = prof.map((q, j) => (onAxis[j] ? (m.v.push(q.slice()), m.v.length - 1) : -1)); // points on the axis stay one point
  const rings = [];
  for (let s = 0; s < steps; s++) { const th = (angle * Math.PI / 180) * (s / S); rings.push(prof.map((q, j) => (shared[j] >= 0 ? shared[j] : (m.v.push(add(o, turn(sub(q, o), d, th))), m.v.length - 1)))); }
  // rings run around the axis; joined across the profile's points
  const cols = closedProf ? prof.length : prof.length - 1;
  const down = dot(sub(prof[prof.length - 1], prof[0]), d) < 0; // the texture's up follows the axis, however the profile was drawn
  const node = gridUV(m, rings, { wrap: closedProf, loop: full, swap: true, flipV: down });
  for (let s = 0; s + (full ? 0 : 1) < steps; s++) {
    const A = rings[s], B = rings[(s + 1) % steps];
    for (let j = 0; j < cols; j++) { const jj = (j + 1) % prof.length; gridFace(m, [A[j], B[j], B[jj], A[jj]], [[s, j], [s + 1, j], [s + 1, j + 1], [s, j + 1]], node); }
  }
  // a part turn of a closed profile can close its two flat ends
  if (!full && closedProf && p.caps) { cap(m, rings[0]); cap(m, rings[steps - 1], true); }
  const solid = full ? closedProf || (onAxis[0] && onAxis[onAxis.length - 1]) : closedProf && p.caps;
  faceOut(m, { closed: solid, from: (q) => add(o, mul(d, dot(sub(q, o), d))) });
}
function extrude(m, c, p, detail) {
  const pts = sampleCurve(c, detail); const closed = !!c.closed && pts.length >= 3; const pl = planeOf(pts);
  let n = pl.n || [0, 1, 0]; const big = [0, 1, 2].reduce((a, i) => (Math.abs(n[i]) > Math.abs(n[a]) ? i : a), 0); if (n[big] < 0) n = mul(n, -1); // up for curves on the ground, toward the front for upright ones
  const depth = Number.isFinite(+p.depth) ? +p.depth : 0.5; const taper = Math.max(0, Number.isFinite(+p.taper) ? +p.taper : 1);
  const top = pts.map((q) => add(add(pl.c, mul(sub(q, pl.c), taper)), mul(n, depth)));
  const A = addRing(m, pts), B = addRing(m, top); skin(m, [A, B], { wrap: closed, loop: false });
  if (closed && p.caps) { cap(m, A, true); cap(m, B); }
  faceOut(m, { closed: closed && p.caps, from: () => add(pl.c, mul(n, depth / 2)) });
}
function fill(m, c, detail) {
  const pts = sampleCurve(c, detail); if (pts.length < 3) return; const pl = planeOf(pts);
  const ring = addRing(m, pts); cap(m, ring);
  // face the way the curve's plane faces up (or toward +Z for upright curves)
  const n = M.faceNormal(m, m.f[0]); const want = pl.n ? (Math.abs(pl.n[1]) > 0.5 ? [0, 1, 0] : Math.abs(pl.n[2]) >= Math.abs(pl.n[0]) ? [0, 0, 1] : [1, 0, 0]) : [0, 1, 0];
  if (dot(n, want) < 0) flipAll(m);
}
function loft(m, curves, p, detail) {
  const closed = curves.every((c) => c.closed && c.points.length >= 3);
  const samples = curves.map((c) => sampleCurve(c, detail)); const N = Math.min(256, Math.max(...samples.map((s) => s.length)));
  let secs = samples.map((s, i) => resample(s, closed, N));
  for (let i = 1; i < secs.length; i++) { // line each curve up with the one before: same start, same direction
    const prev = secs[i - 1]; let best = { d: Infinity, s: 0, rev: false };
    for (const rev of [false, true]) { const cur = rev ? secs[i].slice().reverse() : secs[i]; for (let s = 0; s < (closed ? N : 1); s++) { let d = 0; for (let j = 0; j < N; j++) { const q = sub(cur[(j + s) % N], prev[j]); d += dot(q, q); } if (d < best.d) best = { d, s, rev }; } }
    const cur = best.rev ? secs[i].slice().reverse() : secs[i]; secs[i] = cur.map((_, j) => cur[(j + best.s) % N]);
  }
  const steps = clampInt(p.steps, 1, 64, 8); let rows = secs;
  if (secs.length > 2 && p.smooth !== false) { // smooth in between, through every curve
    rows = []; for (let i = 0; i + 1 < secs.length; i++) for (let s = 0; s < steps; s++) rows.push(secs[0].map((_, j) => { const at = (k) => secs[Math.max(0, Math.min(secs.length - 1, k))][j]; return s ? catmull(i === 0 ? sub(mul(at(0), 2), at(1)) : at(i - 1), at(i), at(i + 1), i + 2 >= secs.length ? sub(mul(at(i + 1), 2), at(i)) : at(i + 2), s / steps) : at(i).slice(); }));
    rows.push(secs[secs.length - 1]);
  } else if (secs.length === 2 && steps > 1) { rows = []; for (let s = 0; s <= steps; s++) rows.push(secs[0].map((q, j) => lerp(q, secs[1][j], s / steps))); }
  const rings = rows.map((r) => addRing(m, r)); skin(m, rings, { wrap: closed, loop: false });
  if (closed && p.caps) { cap(m, rings[0], true); cap(m, rings[rings.length - 1]); }
  const mids = rows.map((r) => mul(r.reduce((a, q) => add(a, q), [0, 0, 0]), 1 / r.length));
  faceOut(m, { closed: closed && p.caps, from: (q) => { let best = mids[0], bd = Infinity; for (const c of mids) { const dd = len(sub(c, q)); if (dd < bd) { bd = dd; best = c; } } return best; } });
}
function sweep(m, profC, pathC, p, detail) {
  const prof = sampleCurve(profC, detail); const closedProf = !!profC.closed && prof.length >= 3;
  const path = sampleCurve(pathC, clampInt(p.pathDetail, 1, 64, 8)); const closedPath = !!pathC.closed && path.length >= 3;
  if (path.length < 2 || prof.length < 2) return;
  const pl = planeOf(prof); const pn = pl.n || [0, 0, 1];
  let e1 = sub([0, 1, 0], mul(pn, dot([0, 1, 0], pn))); if (len(e1) < 0.2) e1 = sub([1, 0, 0], mul(pn, dot([1, 0, 0], pn))); e1 = norm(e1); const e2 = cross(pn, e1);
  const uv = prof.map((q) => { const r = sub(q, pl.c); return [dot(r, e1), dot(r, e2)]; });
  const { T, R, S } = pathFrames(path, closedPath); const twist = ((+p.twist || 0) * Math.PI) / 180; const taper = Math.max(0, Number.isFinite(+p.taper) ? +p.taper : 1);
  const L = path.length; const rings = path.map((P, i) => {
    const t = closedPath ? i / L : i / Math.max(1, L - 1); const sc = 1 + (taper - 1) * t; const th = twist * t; const c = Math.cos(th), s = Math.sin(th);
    return addRing(m, uv.map(([u, v]) => { const uu = (u * c - v * s) * sc, vv = (u * s + v * c) * sc; return add(P, add(mul(R[i], uu), mul(S[i], vv))); }));
  });
  skin(m, rings, { wrap: closedProf, loop: closedPath });
  if (closedProf && !closedPath && p.caps) { cap(m, rings[0], true); cap(m, rings[L - 1]); }
  faceOut(m, { closed: closedProf && (closedPath || p.caps), from: (q) => { let best = path[0], bd = Infinity; for (const c of path) { const dd = len(sub(c, q)); if (dd < bd) { bd = dd; best = c; } } return best; } });
  void T;
}
/** A round tube along a curve (curves drawn thick, like cables, rope or wire). */
export function tubeMesh(c, radius = 0.05, sides = 8, per = 6) {
  const path = sampleCurve(c, per); const closed = !!c.closed && path.length >= 3; const m = { v: [], f: [] }; if (path.length < 2 || !(radius > 0)) return m;
  m.uv = []; m.fu = []; const k = clampInt(sides, 3, 64, 8); const { R, S } = pathFrames(path, closed);
  const rings = path.map((P, i) => addRing(m, Array.from({ length: k }, (_, j) => { const a = (j / k) * Math.PI * 2; return add(P, add(mul(R[i], Math.cos(a) * radius), mul(S[i], Math.sin(a) * radius))); })));
  skin(m, rings, { wrap: true, loop: closed });
  if (!closed) { cap(m, rings[0], true); cap(m, rings[rings.length - 1]); }
  if (signedVolume(m) < 0) flipAll(m);
  return finishUV(m);
}
