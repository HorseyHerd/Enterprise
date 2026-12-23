// Enterprise Floor Plan: geometry. Walls form a graph: walls that meet share an end point exactly, so every
// corner and every T is a node. New walls are split where they cross or touch others, overlapping walls are
// merged, corners are mitred so walls join cleanly, and rooms are the closed areas the walls go around.
// All lengths are centimetres. Pure module (no DOM).

export const EPS = 0.5; // points closer than this (cm) are the same point
const MIN_WALL = 2; // shorter walls are removed

/* ---------------------------------------------------------------- vectors */
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = (a) => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const norm = (a) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l] : null; };
export const perp = (a) => [-a[1], a[0]];
export const same = (a, b, e = EPS) => Math.abs(a[0] - b[0]) <= e && Math.abs(a[1] - b[1]) <= e;
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const round2 = (v) => Math.round(v * 100) / 100;
export const rp = (p) => [round2(p[0]), round2(p[1])];
export const rot = (p, deg, c = [0, 0]) => { const r = (deg * Math.PI) / 180, s = Math.sin(r), k = Math.cos(r); const x = p[0] - c[0], y = p[1] - c[1]; return [c[0] + x * k - y * s, c[1] + x * s + y * k]; };

/** Where p falls on segment ab: t (0 at a, 1 at b, may be outside), the closest point q on the segment and its distance. */
export function project(p, a, b) {
  const ab = sub(b, a); const l2 = dot(ab, ab); if (l2 < 1e-12) return { t: 0, q: a.slice(), d: dist(p, a), tLine: 0 };
  const tLine = dot(sub(p, a), ab) / l2; const t = Math.max(0, Math.min(1, tLine)); const q = lerp(a, b, t);
  return { t, tLine, q, d: dist(p, q) };
}
/** Where the lines p + s·d and q + u·e cross, or null when they are parallel. */
export function lineX(p, d, q, e) {
  const den = cross(d, e); if (Math.abs(den) < 1e-9) return null;
  const s = cross(sub(q, p), e) / den; return add(p, mul(d, s));
}
/** Where segments ab and cd meet (touching counts): { p, t, u } with t along ab and u along cd, or null. */
export function segX(a, b, c, d, e = 1e-9) {
  const r = sub(b, a), s = sub(d, c); const den = cross(r, s); if (Math.abs(den) < 1e-12) return null;
  const qp = sub(c, a); const t = cross(qp, s) / den, u = cross(qp, r) / den;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return { p: add(a, mul(r, t)), t, u };
}

/* --------------------------------------------------------------- polygons */
/** Signed area (positive for the faces this module finds); use Math.abs for a size. */
export function polyArea(pts) { let s = 0; for (let i = 0, n = pts.length; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function centroid(pts) {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; const c = a[0] * b[1] - b[0] * a[1]; A += c; cx += (a[0] + b[0]) * c; cy += (a[1] + b[1]) * c; }
  if (Math.abs(A) < 1e-9) { const m = pts.reduce((s, p) => add(s, p), [0, 0]); return mul(m, 1 / Math.max(1, pts.length)); }
  return [cx / (3 * A), cy / (3 * A)];
}
export function inPoly(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1] + 1e-300) + a[0]) inside = !inside; }
  return inside;
}
/** How far p is from the edges of a polygon (and its holes). */
export function edgeDist(p, pts, holes = []) {
  let d = Infinity; for (const ring of [pts, ...holes]) for (let i = 0, n = ring.length; i < n; i++) d = Math.min(d, project(p, ring[i], ring[(i + 1) % n]).d);
  return d;
}
export function bounds(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
/** A point well inside a polygon for its label: the centre when that is inside and roomy, else the roomiest grid point. */
export function labelPoint(pts, holes = []) {
  const inside = (p) => inPoly(p, pts) && !holes.some((h) => inPoly(p, h));
  const c = centroid(pts); const b = bounds(pts);
  const need = Math.min(b.w, b.h) * 0.3;
  if (inside(c) && edgeDist(c, pts, holes) >= need) return c;
  let best = null, bestD = -1; const N = 14;
  for (let pass = 0, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, w = b.w, hh = b.h; pass < 3; pass++) {
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const p = [cx - w / 2 + (w * i) / N, cy - hh / 2 + (hh * j) / N]; if (!inside(p)) continue;
      const d = edgeDist(p, pts, holes); if (d > bestD) { bestD = d; best = p; }
    }
    if (!best) break; cx = best[0]; cy = best[1]; w /= 4; hh /= 4;
  }
  return best || c;
}
/** Keeps the part of a polygon where f(p) >= 0, for a linear f (one clipping line). */
export function clipPoly(pts, f) {
  const out = [];
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n]; const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push(lerp(a, b, t)); }
  }
  return out;
}
/** Bounding rectangle of a rotated box: corners of an item w × d turned rot degrees around its centre. */
export function boxCorners(cx, cy, w, d, deg = 0) {
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map((p) => rot([cx + p[0], cy + p[1]], deg, [cx, cy]));
}
/** Do two convex polygons overlap (separating axis test)? Touching edges do not count. */
export function convexOverlap(A, B, slack = 0.5) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const e = sub(P[(i + 1) % P.length], P[i]); const ax = norm(perp(e)); if (!ax) continue;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of A) { const v = dot(p, ax); a0 = Math.min(a0, v); a1 = Math.max(a1, v); }
    for (const p of B) { const v = dot(p, ax); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    if (a1 <= b0 + slack || b1 <= a0 + slack) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ walls */
export const wallLen = (w) => dist(w.a, w.b);
export const wallDir = (w) => norm(sub(w.b, w.a)) || [1, 0];
/** A point at distance s from the wall's start, along its middle line. */
export const wallAt = (w, s) => add(w.a, mul(wallDir(w), s));

/** End points grouped into nodes (points within EPS are one node). */
export function wallNodes(walls) {
  const nodes = []; const cell = new Map(); const C = 8;
  const find = (p) => {
    const gx = Math.floor(p[0] / C), gy = Math.floor(p[1] / C);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const n of cell.get(`${gx + dx},${gy + dy}`) || []) if (same(n.p, p)) return n;
    const n = { p: p.slice(), ends: [], i: nodes.length }; nodes.push(n);
    const k = `${gx},${gy}`; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(n); return n;
  };
  for (const w of walls) { if (wallLen(w) < 1e-6) continue; find(w.a).ends.push({ w, end: 'a' }); find(w.b).ends.push({ w, end: 'b' }); }
  return nodes;
}

/**
 * Mitred corners for every wall end. For each wall: { a: { l, r, p }, b: { l, r, p } } where l and r are the
 * corners on the left and right of the wall as seen walking away from that end, and p is the end point.
 */
export function wallJoints(walls) {
  const J = new Map();
  for (const n of wallNodes(walls)) {
    const list = [];
    for (const { w, end } of n.ends) {
      const p = end === 'a' ? w.a : w.b, q = end === 'a' ? w.b : w.a; const d = norm(sub(q, p)); if (!d) continue;
      list.push({ w, end, d, ang: Math.atan2(d[1], d[0]), h: Math.max(0.5, (w.t || 10) / 2) });
    }
    list.sort((x, y) => x.ang - y.ang);
    const k = list.length;
    for (let i = 0; i < k; i++) {
      const e = list[i]; const nl = perp(e.d);
      let l, r;
      if (k === 1) { l = add(n.p, mul(nl, e.h)); r = sub(n.p, mul(nl, e.h)); }
      else { l = corner(n.p, e, list[(i + 1) % k])[0]; r = corner(n.p, list[(i - 1 + k) % k], e)[1]; }
      if (!J.has(e.w.id)) J.set(e.w.id, {});
      J.get(e.w.id)[e.end] = { l, r, p: n.p };
    }
  }
  return J;
}
// The corner between wall end e1 and the next wall end e2 counter-clockwise from it: where e1's left face
// meets e2's right face. Returns [point for e1's left, point for e2's right] (the same point, except where
// the walls run straight on or meet at a very sharp angle, which get square ends).
function corner(p, e1, e2) {
  const n1 = perp(e1.d), n2 = perp(e2.d);
  const p1 = add(p, mul(n1, e1.h)), p2 = sub(p, mul(n2, e2.h));
  const x = lineX(p1, e1.d, p2, e2.d);
  if (!x || dist(x, p) > Math.max(e1.h, e2.h) * 5) return [p1, p2];
  return [x, x];
}
/** The outline of a wall seen from above, with mitred ends (and the end point itself, so T-joins have no gap). */
export function wallPoly(w, J) {
  const j = J.get(w.id) || {}; const d = wallDir(w), n = perp(d), h = (w.t || 10) / 2;
  const A = j.a || { l: add(w.a, mul(n, h)), r: sub(w.a, mul(n, h)), p: w.a };
  const B = j.b || { l: sub(w.b, mul(n, h)), r: add(w.b, mul(n, h)), p: w.b };
  return [A.l, B.r, B.p, B.l, A.r, A.p];
}
/** The solid stretches of a wall between its openings: [[s0, s1], ...] along the wall from its start. */
export function solidSpans(w, openings) {
  const L = wallLen(w); const cuts = openings.filter((o) => o.wall === w.id).map((o) => [Math.max(0, o.at - o.w / 2), Math.min(L, o.at + o.w / 2)]).filter((c) => c[1] > c[0]).sort((a, b) => a[0] - b[0]);
  const out = []; let s = 0;
  for (const [c0, c1] of cuts) { if (c0 > s + 0.01) out.push([s, c0]); s = Math.max(s, c1); }
  if (L > s + 0.01) out.push([s, L]);
  return out;
}
/** Part of a wall outline between s0 and s1 along the wall (open ends keep their mitred corners). */
export function spanPoly(w, poly, s0, s1) {
  const d = wallDir(w); const L = wallLen(w); let p = poly;
  if (s0 > 0.01) p = clipPoly(p, (q) => dot(sub(q, w.a), d) - s0);
  if (s1 < L - 0.01) p = clipPoly(p, (q) => s1 - dot(sub(q, w.a), d));
  return p;
}

/* ---------------------------------------------------- keeping walls tidy */
const newId = () => 'w' + Math.random().toString(36).slice(2, 10);

/** Splits wall w at point p (on it). The first part keeps w's id. Openings go with the part they are on. */
export function splitWall(level, w, p, mkId = newId) {
  const L = wallLen(w); const s = dot(sub(p, w.a), wallDir(w));
  if (s < MIN_WALL / 2 || s > L - MIN_WALL / 2) return null;
  const w2 = { ...structuredClone(w), id: mkId(), a: rp(p), b: w.b.slice() };
  w.b = rp(p);
  for (const o of level.openings) if (o.wall === w.id && o.at > s) { o.wall = w2.id; o.at = round2(o.at - s); }
  level.walls.splice(level.walls.indexOf(w) + 1, 0, w2);
  return w2;
}

/** Wall props that must match for two walls to become one. */
const sameKind = (a, b) => Math.abs((a.t || 0) - (b.t || 0)) < 0.01 && (a.h ?? null) === (b.h ?? null) && (a.color || '') === (b.color || '') && (a.color2 || '') === (b.color2 || '') && !!a.ext === !!b.ext && (a.kind || '') === (b.kind || '');

/**
 * Puts the walls of a level in order after any change: drops tiny walls, joins nearby end points, splits walls
 * where they cross or where another wall ends on them, removes overlapping copies and joins straight runs.
 */
export function normalize(level, { merge = true, mkId = newId } = {}) {
  let W = level.walls;
  // 1) tiny walls go (with their openings)
  for (const w of W.filter((x) => wallLen(x) < MIN_WALL)) removeWall(level, w);
  W = level.walls;
  // 2) end points that nearly touch become one point
  const nodes = wallNodes(W);
  for (const n of nodes) for (const { w, end } of n.ends) w[end] = rp(n.p);
  // 3) split at crossings and where an end point lies on another wall
  for (let guard = 0; guard < 6; guard++) {
    let changed = false;
    const pts = []; for (const w of level.walls) pts.push(w.a, w.b);
    for (const w of [...level.walls]) {
      const cuts = [];
      for (const p of pts) { const pr = project(p, w.a, w.b); if (pr.d <= EPS && pr.t > 0 && pr.t < 1 && !same(p, w.a) && !same(p, w.b)) cuts.push(pr.q); }
      for (const o of level.walls) {
        if (o === w) continue; const x = segX(w.a, w.b, o.a, o.b); if (!x) continue;
        if (!same(x.p, w.a) && !same(x.p, w.b)) cuts.push(x.p);
      }
      if (!cuts.length) continue;
      const d = wallDir(w); cuts.sort((p, q) => dot(sub(q, w.a), d) - dot(sub(p, w.a), d)); // far to near, so w keeps the start
      let made = false; for (const c of cuts) if (splitWall(level, w, c, mkId)) made = true;
      if (made) changed = true;
    }
    if (!changed) break;
  }
  // 4) overlapping copies (same two end points) become one wall
  for (let i = 0; i < level.walls.length; i++) for (let j = level.walls.length - 1; j > i; j--) {
    const a = level.walls[i], b = level.walls[j];
    const fwd = same(a.a, b.a) && same(a.b, b.b), back = same(a.a, b.b) && same(a.b, b.a);
    if (!fwd && !back) continue;
    const L = wallLen(a);
    for (const o of level.openings) if (o.wall === b.id) { o.wall = a.id; if (back) o.at = round2(L - o.at); }
    if ((b.t || 0) > (a.t || 0)) a.t = b.t; if (b.ext) a.ext = true;
    level.walls.splice(j, 1);
  }
  // 5) straight runs of matching walls through a corner nobody else uses become one wall
  if (merge) mergeStraight(level);
  // openings that no longer fit move back onto their wall
  clampOpenings(level);
  return level;
}
function mergeStraight(level) {
  for (let guard = 0; guard < 200; guard++) {
    let done = false;
    for (const n of wallNodes(level.walls)) {
      if (n.ends.length !== 2) continue;
      const [e1, e2] = n.ends; const w1 = e1.w, w2 = e2.w; if (w1 === w2 || !sameKind(w1, w2)) continue;
      const d1 = wallDir(w1), d2 = wallDir(w2); if (Math.abs(cross(d1, d2)) > 1e-4) continue;
      // an opening sitting across the joint would not survive; leave those alone
      const far1 = e1.end === 'a' ? w1.b : w1.a, far2 = e2.end === 'a' ? w2.b : w2.a;
      if (dot(sub(far1, n.p), sub(far2, n.p)) >= 0) continue; // folds back on itself
      const L1 = wallLen(w1);
      // w1 becomes far1 → far2; w1 must run from far1 towards the node for its openings to keep their place
      if (e1.end === 'a') { for (const o of level.openings) if (o.wall === w1.id) o.at = round2(L1 - o.at); }
      for (const o of level.openings) if (o.wall === w2.id) { o.wall = w1.id; o.at = round2(L1 + (e2.end === 'a' ? o.at : wallLen(w2) - o.at)); }
      w1.a = far1.slice(); w1.b = far2.slice();
      level.walls.splice(level.walls.indexOf(w2), 1);
      done = true; break;
    }
    if (!done) break;
  }
}
/** Keeps every opening inside its wall (and drops openings whose wall is gone). */
export function clampOpenings(level) {
  const byId = new Map(level.walls.map((w) => [w.id, w]));
  level.openings = level.openings.filter((o) => byId.has(o.wall));
  for (const o of level.openings) {
    const L = wallLen(byId.get(o.wall)); const m = Math.min(L / 2, o.w / 2 + 2);
    o.at = round2(Math.max(m, Math.min(L - m, o.at)));
  }
}
/** Removes a wall and the doors and windows in it. */
export function removeWall(level, w) {
  level.walls = level.walls.filter((x) => x !== w && x.id !== w.id);
  level.openings = level.openings.filter((o) => o.wall !== w.id);
}

/**
 * Adds a straight wall from a to b, sharing what is already there: it is split where it meets other walls,
 * parts that run along an existing wall are left out, and walls it ends on are split. Returns the new walls.
 */
export function addWall(level, a, b, props = {}, { mkId = newId } = {}) {
  if (dist(a, b) < MIN_WALL) return [];
  const before = new Set(level.walls.map((w) => w.id));
  // pieces of the new wall that already have a wall along them are skipped
  const cuts = [0, 1];
  for (const w of level.walls) {
    for (const p of [w.a, w.b]) { const pr = project(p, a, b); if (pr.d <= EPS && pr.tLine > 0 && pr.tLine < 1) cuts.push(pr.tLine); }
    const x = segX(a, b, w.a, w.b); if (x && x.t > 0 && x.t < 1) cuts.push(x.t);
  }
  cuts.sort((x, y) => x - y);
  for (let i = 0; i < cuts.length - 1; i++) {
    const t0 = cuts[i], t1 = cuts[i + 1]; if ((t1 - t0) * dist(a, b) < MIN_WALL / 2) continue;
    const p0 = lerp(a, b, t0), p1 = lerp(a, b, t1), mid = lerp(p0, p1, 0.5);
    const covered = level.walls.some((w) => { const pr = project(mid, w.a, w.b); return pr.d <= EPS && Math.abs(cross(wallDir(w), norm(sub(b, a)))) < 0.02; });
    if (covered) continue;
    level.walls.push({ id: mkId(), a: rp(p0), b: rp(p1), t: props.t ?? 15, ...(props.h != null ? { h: props.h } : {}), ...(props.ext ? { ext: true } : {}), ...(props.color ? { color: props.color } : {}), ...(props.kind ? { kind: props.kind } : {}) });
  }
  normalize(level, { mkId });
  return level.walls.filter((w) => !before.has(w.id) || false);
}
/** Adds a closed outline of walls (a room drawn as a rectangle or any polygon). */
export function addLoop(level, pts, props = {}, opts = {}) {
  const made = [];
  for (let i = 0; i < pts.length; i++) made.push(...addWall(level, pts[i], pts[(i + 1) % pts.length], props, opts));
  return made;
}

/** Moves every wall end at point `from` to `to`; openings keep their place along the walls where they can. */
export function moveNode(level, from, to) {
  const keep = keepOpeningsPlace(level, level.walls.filter((w) => same(w.a, from) || same(w.b, from)));
  for (const w of level.walls) { if (same(w.a, from)) w.a = rp(to); if (same(w.b, from)) w.b = rp(to); }
  keep();
}
/** Moves a wall sideways by (dx, dy) (walls joined to it stretch to follow). */
export function moveWall(level, w, dx, dy) {
  const a = w.a.slice(), b = w.b.slice(); const na = rp([a[0] + dx, a[1] + dy]), nb = rp([b[0] + dx, b[1] + dy]);
  const touched = level.walls.filter((x) => x === w || same(x.a, a) || same(x.b, a) || same(x.a, b) || same(x.b, b));
  const keep = keepOpeningsPlace(level, touched.filter((x) => x !== w));
  for (const x of level.walls) {
    if (x === w) continue;
    if (same(x.a, a)) x.a = na; if (same(x.b, a)) x.b = na; if (same(x.a, b)) x.a = nb; if (same(x.b, b)) x.b = nb;
  }
  w.a = na; w.b = nb; keep();
}
// Remembers where the openings of some walls are, then puts them back at the nearest place on the moved walls.
function keepOpeningsPlace(level, walls) {
  const ids = new Set(walls.map((w) => w.id));
  const where = level.openings.filter((o) => ids.has(o.wall)).map((o) => { const w = walls.find((x) => x.id === o.wall); return { o, w, p: wallAt(w, o.at), frac: o.at / Math.max(1, wallLen(w)) }; });
  return () => {
    for (const { o, w, p, frac } of where) {
      const L = wallLen(w); const pr = project(p, w.a, w.b);
      o.at = round2(pr.d < 30 ? pr.t * L : frac * L);
    }
    clampOpenings(level);
  };
}

/* ------------------------------------------------------------------ rooms */
/**
 * The closed areas the walls go around. Each room: { poly (along the wall middles), inner (the floor inside
 * the walls), holes (walls standing inside it), area (floor area in cm²), walls (ids), key }.
 */
export function findRooms(walls) {
  // drop walls that stick out into a room (their far end touches nothing): they bound no area
  let W = walls.filter((w) => wallLen(w) >= 1e-6);
  for (let guard = 0; guard < 500; guard++) {
    const deg = new Map();
    for (const n of wallNodes(W)) for (const { w, end } of n.ends) deg.set(w.id + end, n.ends.length);
    const keep = W.filter((w) => deg.get(w.id + 'a') > 1 && deg.get(w.id + 'b') > 1);
    if (keep.length === W.length) break; W = keep;
  }
  const nodes = wallNodes(W);
  for (const n of nodes) { // half edges leaving each node, sorted by angle
    n.out = n.ends.map(({ w, end }) => { const q = end === 'a' ? w.b : w.a; const d = sub(q, n.p); return { w, from: n, to: null, q, ang: Math.atan2(d[1], d[0]) }; }).sort((x, y) => x.ang - y.ang);
  }
  const nodeAt = (p) => nodes.find((n) => same(n.p, p));
  for (const n of nodes) for (const h of n.out) h.to = nodeAt(h.q);
  const used = new Set(); const cycles = [];
  for (const n of nodes) for (const h0 of n.out) {
    if (used.has(h0) || !h0.to) continue;
    const cyc = []; let h = h0; let guard = 0;
    while (h && !used.has(h) && guard++ < 10000) {
      used.add(h); cyc.push(h);
      const v = h.to; if (!v) break; const k = v.out.length;
      const back = v.out.findIndex((x) => x.w === h.w && x.to === h.from); if (back < 0) break;
      h = v.out[(back - 1 + k) % k];
    }
    if (cyc.length >= 3 && h === h0) cycles.push(cyc);
  }
  const faces = [], outers = [];
  for (const cyc of cycles) {
    const poly = cyc.map((h) => h.from.p); const A = polyArea(poly);
    if (A > 1) faces.push({ cyc, poly, A }); else if (A < -1) outers.push({ cyc, poly, A });
  }
  const rooms = faces.map(({ cyc, poly }) => {
    const inner = insetCycle(cyc);
    return { poly, inner, holes: [], walls: [...new Set(cyc.map((h) => h.w.id))], area: Math.abs(polyArea(inner)) };
  });
  // a closed group of walls standing inside a room is a hole in its floor
  for (const o of outers) {
    const p = o.poly[0]; let best = null;
    for (const r of rooms) if (!r.walls.some((id) => o.cyc.some((h) => h.w.id === id)) && inPoly(p, r.poly) && (!best || Math.abs(polyArea(r.poly)) < Math.abs(polyArea(best.poly)))) best = r;
    if (best) { const ring = insetCycle(o.cyc); best.holes.push(ring); best.area -= Math.abs(polyArea(ring)); }
  }
  for (const r of rooms) r.key = r.walls.slice().sort().join('|');
  return rooms;
}
// The floor outline inside a cycle of walls: each wall's face line on the room side, joined where they meet.
function insetCycle(cyc) {
  const n = cyc.length; const lines = cyc.map((h) => { const d = norm(sub(h.to.p, h.from.p)) || [1, 0]; return { p: add(h.from.p, mul(perp(d), (h.w.t || 10) / 2)), d, node: h.from.p }; });
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = lines[(i - 1 + n) % n], b = lines[i];
    const x = lineX(a.p, a.d, b.p, b.d);
    pts.push(x && dist(x, b.node) < 5 * Math.max(10, (cyc[i].w.t || 10)) ? x : b.p);
  }
  return pts;
}

/* --------------------------------------------------------------- snapping */
/**
 * Snaps a point being drawn: to wall corners and ends, onto walls, along 15° steps from the last point, to
 * line up with other corners, and to the grid. Returns { p, kind, guides: [[a, b], ...], wall }.
 */
export function snapPoint(p, { walls = [], from = null, step = 10, tol = 12, angles = true, grid = true, extra = [] } = {}) {
  const guides = [];
  // 1) corners and wall ends (and extra points such as the drawing's own first point)
  let best = null, bd = tol;
  for (const q of [...walls.flatMap((w) => [w.a, w.b]), ...extra]) { const d = dist(p, q); if (d < bd) { bd = d; best = q; } }
  if (best) return { p: best.slice(), kind: 'corner', guides };
  // 2) along an angle step from the last point, at a round length
  let q = p.slice(); let kind = 'free';
  if (from && angles) {
    const v = sub(p, from); const L = len(v);
    if (L > 1) {
      const ang = Math.atan2(v[1], v[0]); const stepA = Math.PI / 12; const snapA = Math.round(ang / stepA) * stepA;
      const off = Math.abs(ang - snapA) * L;
      if (off < tol * 1.2) { const Lr = grid ? Math.max(step, Math.round(L / step) * step) : L; q = add(from, [Math.cos(snapA) * Lr, Math.sin(snapA) * Lr]); kind = 'angle'; }
    }
  }
  // 3) onto a wall (where the angle line crosses it, or the nearest point)
  for (const w of walls) {
    const pr = project(q, w.a, w.b); if (pr.d > tol) continue;
    if (from && kind === 'angle') { const x = segX(from, add(from, mul(sub(q, from), 3)), w.a, w.b); if (x && dist(x.p, q) < tol * 1.5) return { p: rp(x.p), kind: 'wall', wall: w, guides }; }
    return { p: rp(pr.q), kind: 'wall', wall: w, guides };
  }
  // 4) line up with other corners; when drawing straight across or up and down, only along the free direction
  const lockX = kind === 'angle' && Math.abs(q[0] - from[0]) < 0.01, lockY = kind === 'angle' && Math.abs(q[1] - from[1]) < 0.01;
  if (kind !== 'angle' || lockX || lockY) {
    let ax = null, ay = null;
    for (const c of [...walls.flatMap((w) => [w.a, w.b]), ...extra]) {
      if (!lockX && Math.abs(c[0] - q[0]) < tol * 0.7 && (!ax || Math.abs(c[1] - q[1]) < Math.abs(ax[1] - q[1]))) ax = c;
      if (!lockY && Math.abs(c[1] - q[1]) < tol * 0.7 && (!ay || Math.abs(c[0] - q[0]) < Math.abs(ay[0] - q[0]))) ay = c;
    }
    if (ax) { q[0] = ax[0]; guides.push([ax.slice(), [ax[0], q[1]]]); if (kind === 'free') kind = 'align'; }
    if (ay) { q[1] = ay[1]; guides.push([ay.slice(), [q[0], ay[1]]]); if (kind === 'free') kind = 'align'; }
    if (kind === 'align' && grid) { if (!ax) q[0] = Math.round(q[0] / step) * step; if (!ay) q[1] = Math.round(q[1] / step) * step; }
  }
  // 5) the grid
  if (grid && kind === 'free') q = [Math.round(q[0] / step) * step, Math.round(q[1] / step) * step];
  return { p: rp(q), kind, guides };
}
