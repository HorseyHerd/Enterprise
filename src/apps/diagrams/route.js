// Enterprise Diagrams: how connectors find their way. Elbow lines take a tidy path around shapes (few bends,
// never through a shape), lines spread out where several meet the same side of a box, and a decision's branches
// leave from different corners. Straight lines meet the outline of the shape; curves leave each side smoothly.
// Pure module (no DOM).
import { center, portPoint, facingSide, NORMAL, boundaryPoint } from './model.js';
import { shapeOf, bez } from './shapes.js';

const STUB = 20, MARGIN = 12, BEND = 28;
const key = (p) => p.map((v) => Math.round(v)).join(',');

/** Routes for every connector on a page: Map(conn id -> route). */
export function computeRoutes(pg, { cache = new Map(), x = null } = {}) {
  const byId = new Map(pg.items.map((n) => [n.id, n]));
  const obstacles = [];
  for (const n of pg.items) {
    const s = shapeOf(n);
    if (s.role === 'container') { // lines go around a container's title band, not through its title
      const band = containerBand(n); if (band) obstacles.push({ id: n.id, band: true, x0: n.x + band.x - 2, y0: n.y + band.y - 2, x1: n.x + band.x + band.w + 2, y1: n.y + band.y + band.h + 2 });
      continue;
    }
    const labelBelow = (s.role === 'icon' || s.role === 'actor' || s.role === 'image' || s.id === 'dot' || s.id === 'target') && n.text ? 30 : 0;
    obstacles.push({ id: n.id, x0: n.x - MARGIN, y0: n.y - MARGIN, x1: n.x + n.w + MARGIN, y1: n.y + n.h + labelBelow + MARGIN });
  }
  // 1. Which side each end uses.
  const ends = [];
  for (const c of pg.conns) {
    const A = c.from.id ? byId.get(c.from.id) : null, B = c.to.id ? byId.get(c.to.id) : null;
    if ((c.from.id && !A) || (c.to.id && !B)) continue;
    const pa = A ? center(A) : [c.from.x, c.from.y], pb = B ? center(B) : [c.to.x, c.to.y];
    const boxA = A || { x: pa[0], y: pa[1], w: 0, h: 0 }, boxB = B || { x: pb[0], y: pb[1], w: 0, h: 0 };
    const ea = { node: A, pt: pa, side: A ? (c.from.side && c.from.side !== 'auto' ? c.from.side : facingSide(boxA, boxB)) : null, auto: !A || !c.from.side || c.from.side === 'auto', t: c.from.t };
    const eb = { node: B, pt: pb, side: B ? (c.to.side && c.to.side !== 'auto' ? c.to.side : facingSide(boxB, boxA)) : null, auto: !B || !c.to.side || c.to.side === 'auto', t: c.to.t };
    if (A && B && A === B) { if (ea.auto) ea.side = 'e'; if (eb.auto) eb.side = 'n'; }
    ends.push({ c, a: ea, b: eb });
  }
  loopSides(pg, ends);
  // 2. On round and pointed shapes (decisions, circles) several lines at one tip are hard to tell apart. The line
  //    best lined up with the tip keeps it; the others move to a free side that faces where they go.
  const tipBy = new Map();
  const addTip = (e, which) => { const en = e[which]; if (!en.node || !en.auto || e.c.route === 'straight' || shapeOf(en.node).outline === 'rect' || e.a.node === e.b.node) return; const k = en.node.id + en.side; if (!tipBy.has(k)) tipBy.set(k, []); tipBy.get(k).push({ e, which }); };
  for (const e of ends) { addTip(e, 'a'); addTip(e, 'b'); }
  const usedSides = new Map(); // node id -> Set of sides in use
  for (const e of ends) for (const w of ['a', 'b']) { const en = e[w]; if (en.node) { if (!usedSides.has(en.node.id)) usedSides.set(en.node.id, new Set()); usedSides.get(en.node.id).add(en.side); } }
  for (const list of tipBy.values()) {
    if (list.length < 2) continue;
    const { node: N, side } = list[0].e[list[0].which]; const vert = side === 'n' || side === 's'; const [cx, cy] = center(N);
    const other = (it) => { const o = it.e[it.which === 'a' ? 'b' : 'a']; return o.node ? center(o.node) : o.pt; };
    const off = (it) => (vert ? other(it)[0] - cx : other(it)[1] - cy);
    list.sort((p, q) => Math.abs(off(p)) - Math.abs(off(q)) || (p.which === 'a' ? -1 : 1));
    const used = usedSides.get(N.id);
    for (const it of list.slice(1)) {
      const [ox, oy] = other(it); const dx = ox - cx, dy = oy - cy, l = Math.hypot(dx, dy) || 1;
      let best = null, bs = -0.05;
      for (const sd of ['n', 'e', 's', 'w']) { if (used.has(sd)) continue; const sc = (NORMAL[sd][0] * dx + NORMAL[sd][1] * dy) / l; if (sc > bs) { bs = sc; best = sd; } }
      if (best) { it.e[it.which].side = best; used.add(best); }
    }
  }
  // 3. Spread lines that meet the same side of a shape (on round shapes they meet the outline itself).
  const bySide = new Map();
  const addSide = (e, which) => { const en = e[which]; if (!en.node || en.t != null || e.c.route === 'straight' || en.node === e[which === 'a' ? 'b' : 'a'].node) return; const k = en.node.id + en.side; if (!bySide.has(k)) bySide.set(k, []); bySide.get(k).push({ e, which }); };
  for (const e of ends) { addSide(e, 'a'); addSide(e, 'b'); }
  for (const list of bySide.values()) {
    if (list.length < 2) continue;
    const { node: N, side } = list[0].e[list[0].which]; const vert = side === 'n' || side === 's', len = vert ? N.w : N.h;
    const round = shapeOf(N).outline !== 'rect';
    // Where along this side each line will arrive: a line that leaves its other shape sideways turns toward this
    // one right after its stub, so it comes in at that point; otherwise it comes from the other end's port.
    const arrive = (it) => {
      const o = it.e[it.which === 'a' ? 'b' : 'a']; if (!o.node) return vert ? o.pt[0] : o.pt[1];
      const q = portPoint(o.node, o.side, o.t ?? 0.5), d = NORMAL[o.side];
      if (vert && d[0]) return q[0] + d[0] * STUB;
      if (!vert && d[1]) return q[1] + d[1] * STUB;
      return vert ? q[0] : q[1];
    };
    const ap = new Map(list.map((it) => [it, arrive(it)]));
    list.sort((p, q) => ap.get(p) - ap.get(q));
    const gap = Math.min(round ? 18 : 26, (len * (round ? 0.4 : 0.7)) / list.length);
    const lim = round ? 0.3 : 0.08, base = vert ? N.x : N.y;
    const tOf = (v) => (v - base) / len, ok = (t) => t > lim - 1e-6 && t < 1 - lim + 1e-6;
    // A line that can come straight in keeps that spot; the others line up beside it, if they still fit.
    const straight = list.map((it, i) => [i, tOf(ap.get(it))]).filter(([, t]) => ok(t));
    let ts = null;
    if (straight.length === 1) {
      const [k, tk] = straight[0]; const g = gap / len;
      const cand = list.map((_, i) => tk + (i - k) * g);
      if (cand.every(ok)) ts = cand;
    }
    if (!ts) ts = list.map((_, i) => 0.5 + ((i - (list.length - 1) / 2) * gap) / len);
    list.forEach((it, i) => { it.e[it.which].t = ts[i]; });
  }
  // 3b. Boxes that face each other and almost line up get a straight line instead of a small jog.
  for (const e of ends) {
    const { a, b, c } = e; if (c.route !== 'ortho' || c.pts?.length || !a.node || !b.node || a.node === b.node || !a.auto || !b.auto || a.t != null || b.t != null) continue;
    if (shapeOf(a.node).outline !== 'rect' || shapeOf(b.node).outline !== 'rect') continue;
    const pair = a.side + b.side; const A = a.node, B = b.node;
    if (pair === 'ew' || pair === 'we') {
      const lo = Math.max(A.y + A.h * 0.2, B.y + B.h * 0.2), hi = Math.min(A.y + A.h * 0.8, B.y + B.h * 0.8); if (lo > hi) continue;
      const y = Math.min(hi, Math.max(lo, (A.y + A.h / 2 + B.y + B.h / 2) / 2)); a.t = (y - A.y) / A.h; b.t = (y - B.y) / B.h;
    } else if (pair === 'sn' || pair === 'ns') {
      const lo = Math.max(A.x + A.w * 0.2, B.x + B.w * 0.2), hi = Math.min(A.x + A.w * 0.8, B.x + B.w * 0.8); if (lo > hi) continue;
      const x = Math.min(hi, Math.max(lo, (A.x + A.w / 2 + B.x + B.w / 2) / 2)); a.t = (x - A.x) / A.w; b.t = (x - B.x) / B.w;
    }
  }
  // 4. The routes.
  const out = new Map();
  for (const e of ends) {
    const { c, a, b } = e;
    const pa = a.node ? portPoint(a.node, a.side, a.t ?? 0.5, x?.get?.(a.node.id)) : a.pt;
    const pb = b.node ? portPoint(b.node, b.side, b.t ?? 0.5, x?.get?.(b.node.id)) : b.pt;
    let r;
    if (c.route === 'straight') {
      const fixA = a.node && !a.auto, fixB = b.node && !b.auto;
      const ta = fixB || !b.node ? pb : center(b.node), tb = fixA || !a.node ? pa : center(a.node);
      const p0 = a.node ? (fixA ? pa : boundaryPoint(a.node, ta[0], ta[1])) : a.pt;
      const p1 = b.node ? (fixB ? pb : boundaryPoint(b.node, tb[0], tb[1])) : b.pt;
      r = poly([p0, p1]);
    } else {
      const da = a.node ? NORMAL[a.side] : dirToward(pa, pb), db = b.node ? NORMAL[b.side] : dirToward(pb, pa);
      if (c.route === 'curve') {
        const dist = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]), k = Math.max(30, Math.min(180, dist * 0.45));
        const self = a.node && a.node === b.node;
        const kk = self ? 70 : k;
        r = curve([pa, [pa[0] + da[0] * kk, pa[1] + da[1] * kk], [pb[0] + db[0] * kk, pb[1] + db[1] * kk], pb]);
      } else if (c.pts?.length) {
        r = poly(orthoFix([pa, ...c.pts.map((p) => [p.x, p.y]), pb], da));
      } else {
        const sa = a.node ? STUB : 0, sb = b.node ? STUB : 0;
        const ck = [key(pa), key(pb), da, db, sa, sb].join('|');
        const hit = cache.get(c.id);
        let pts = null;
        if (hit && hit.k === ck && clear(hit.pts.slice(1, -1), obstacles)) pts = hit.pts;
        if (!pts) { pts = orthoRoute(pa, da, sa, pb, db, sb, obstacles); cache.set(c.id, { k: ck, pts }); }
        r = poly(pts);
      }
    }
    r.a = r.pts[0]; r.b = r.pts[r.pts.length - 1];
    // A decision's answers ("Yes", "No") sit next to the decision, where they are read; other labels sit halfway.
    let at = c.textAt;
    if (at == null && c.text && a.node && a.node.shape === 'diamond' && r.len > 0) at = Math.min(0.5, (STUB + 10 + Math.min(70, 8 + String(c.text).split('\n')[0].length * 3.6)) / r.len);
    r.mid = pointAt(r, at ?? 0.5);
    r.sideA = a.side; r.sideB = b.side;
    out.set(c.id, r);
  }
  return out;
}
/**
 * In a diagram that clearly runs one way (most lines go down, or most go right), a line that goes back against it
 * is a loop ("No: try again"). Leaving from the top and entering from the bottom would run it up the middle, over
 * the other lines, so it leaves and enters from the sides instead: around the outside when the two shapes are in
 * the same column, through the gap between columns otherwise. Only ends left on "auto" change.
 */
function loopSides(pg, ends) {
  let dn = 0, up = 0, rt = 0, lf = 0;
  for (const { a, b } of ends) {
    const A = a.node, B = b.node; if (!A || !B || A === B) continue;
    if (B.y >= A.y + A.h + 8) dn++; else if (A.y >= B.y + B.h + 8) up++;
    if (B.x >= A.x + A.w + 8) rt++; else if (A.x >= B.x + B.w + 8) lf++;
  }
  const lr = pg.flow === 'LR' ? rt > lf : rt - lf > dn - up;
  const fwd = lr ? rt : dn, back = lr ? lf : up;
  if (!back || fwd < 2 || fwd < back * 2) return;
  const nodes = pg.items.filter((n) => shapeOf(n).role !== 'container'); if (!nodes.length) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h); }
  const midX = (x0 + x1) / 2, midY = (y0 + y1) / 2;
  for (const { a, b } of ends) {
    const A = a.node, B = b.node; if (!A || !B || A === B || !a.auto || !b.auto || a.t != null || b.t != null) continue;
    const [ax, ay] = center(A), [bx, by] = center(B);
    if (!lr && A.y >= B.y + B.h + 8) {
      const overlap = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      if (overlap > -10) a.side = b.side = (ax + bx) / 2 <= midX ? 'w' : 'e';
      else { a.side = bx < ax ? 'w' : 'e'; b.side = bx < ax ? 'e' : 'w'; }
    } else if (lr && A.x >= B.x + B.w + 8) {
      const overlap = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (overlap > -10) a.side = b.side = (ay + by) / 2 <= midY ? 'n' : 's';
      else { a.side = by < ay ? 'n' : 's'; b.side = by < ay ? 's' : 'n'; }
    }
  }
}
/** The title band of a container, in its own coordinates (lines keep out of it). */
export function containerBand(n) {
  const id = shapeOf(n).id;
  if (id === 'frame') return { x: 0, y: 0, w: n.w, h: 36 };
  if (id === 'pool') { const t = n.text ? 30 : 0; return n.dir === 'v' ? { x: 0, y: 0, w: n.w, h: t + 32 } : { x: 0, y: 0, w: t + 32, h: n.h }; }
  if (id === 'browser') return { x: 0, y: 0, w: n.w, h: 30 };
  if ((id === 'groupbox' || id === 'card') && n.text) return { x: 0, y: 0, w: Math.min(n.w, 24 + n.text.split('\n')[0].length * 8.5), h: id === 'card' ? 40 : 30 };
  return null;
}
const dirToward = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1]; return Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1]; };

/* ---------------- Route shapes ---------------- */
function poly(pts) {
  const p = simplify(pts); let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  return { kind: 'poly', pts: p, len, endDir: dirOf(p[p.length - 2] || p[0], p[p.length - 1]), startDir: dirOf(p[1] || p[0], p[0]) };
}
function curve(P) {
  let len = 0, prev = P[0]; for (let i = 1; i <= 16; i++) { const q = bez(P, i / 16); len += Math.hypot(q[0] - prev[0], q[1] - prev[1]); prev = q; }
  return { kind: 'curve', pts: P, len, endDir: dirOf(P[2], P[3]), startDir: dirOf(P[1], P[0]) };
}
function dirOf(p, q) { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; }
/** Removes repeated points and points in the middle of a straight run. */
export function simplify(pts) {
  const out = [];
  for (const p of pts) { const q = out[out.length - 1]; if (q && Math.abs(q[0] - p[0]) < 0.5 && Math.abs(q[1] - p[1]) < 0.5) continue; out.push([p[0], p[1]]); }
  for (let i = out.length - 2; i >= 1; i--) { const a = out[i - 1], b = out[i], c = out[i + 1]; if ((Math.abs(a[0] - b[0]) < 0.5 && Math.abs(b[0] - c[0]) < 0.5) || (Math.abs(a[1] - b[1]) < 0.5 && Math.abs(b[1] - c[1]) < 0.5)) out.splice(i, 1); }
  return out;
}
/** Adds corners so every segment of a hand-shaped elbow line stays horizontal or vertical. */
function orthoFix(pts, da) {
  // prevH: was the last segment horizontal? Start as if it were across the leaving direction, so the line leaves along it.
  const out = [pts[0]]; let prevH = da ? da[0] === 0 : false;
  for (let i = 1; i < pts.length; i++) {
    const p = out[out.length - 1], q = pts[i], mx = Math.abs(p[0] - q[0]) > 0.5, my = Math.abs(p[1] - q[1]) > 0.5;
    if (mx && my) out.push(prevH ? [p[0], q[1]] : [q[0], p[1]]); // the corner keeps turning, so prevH stays as it was
    else if (mx) prevH = true; else if (my) prevH = false;
    out.push(q);
  }
  return out;
}
/** The point a fraction t along a route (for labels). */
export function pointAt(r, t) {
  if (r.kind === 'curve') return bez(r.pts, t);
  const p = r.pts; let total = 0; const seg = [];
  for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); seg.push(l); total += l; }
  let d = total * t;
  for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) { const u = seg[i] ? Math.min(1, d / seg[i]) : 0; return [p[i][0] + (p[i + 1][0] - p[i][0]) * u, p[i][1] + (p[i + 1][1] - p[i][1]) * u]; } d -= seg[i]; }
  return p[0];
}
/** The fraction along a route closest to a point (when a label is dragged). */
export function fractionAt(r, x, y) {
  let best = 0.5, bd = Infinity;
  for (let i = 0; i <= 60; i++) { const t = i / 60; const q = pointAt(r, t); const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < bd) { bd = d; best = t; } }
  return best;
}

/* ---------------- Elbow routing ---------------- */
function segHits(x0, y0, x1, y1, o) { // does a horizontal or vertical segment cross an obstacle's inside?
  const lx = Math.min(x0, x1), hx = Math.max(x0, x1), ly = Math.min(y0, y1), hy = Math.max(y0, y1);
  return lx < o.x1 - 0.5 && hx > o.x0 + 0.5 && ly < o.y1 - 0.5 && hy > o.y0 + 0.5;
}
function hits(pts, obs) { let n = 0; for (let i = 1; i < pts.length; i++) for (const o of obs) if (segHits(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], o)) n++; return n; }
function clear(pts, obs) { return pts.length < 2 || hits(pts, obs) === 0; }
function cost(pts) { let l = 0, b = 0; for (let i = 1; i < pts.length; i++) { l += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]); if (i >= 2) b++; } return l + b * BEND; }

export function orthoRoute(a, da, sa, b, db, sb, allObs) {
  const S = [a[0] + da[0] * sa, a[1] + da[1] * sa], E = [b[0] + db[0] * sb, b[1] + db[1] * sb];
  const pad = 260;
  const rx0 = Math.min(S[0], E[0]) - pad, rx1 = Math.max(S[0], E[0]) + pad, ry0 = Math.min(S[1], E[1]) - pad, ry1 = Math.max(S[1], E[1]) + pad;
  const obs = allObs.filter((o) => o.x1 > rx0 && o.x0 < rx1 && o.y1 > ry0 && o.y0 < ry1 && !(S[0] > o.x0 && S[0] < o.x1 && S[1] > o.y0 && S[1] < o.y1) && !(E[0] > o.x0 && E[0] < o.x1 && E[1] > o.y0 && E[1] < o.y1));
  // Candidates: one or two corners, through the middle or around the outside.
  const near = obs.filter((o) => o.x1 > Math.min(S[0], E[0]) - 80 && o.x0 < Math.max(S[0], E[0]) + 80 && o.y1 > Math.min(S[1], E[1]) - 80 && o.y0 < Math.max(S[1], E[1]) + 80);
  const xs = new Set([S[0], E[0], (S[0] + E[0]) / 2]), ys = new Set([S[1], E[1], (S[1] + E[1]) / 2]);
  for (const o of near) { xs.add(o.x0 - 1); xs.add(o.x1 + 1); ys.add(o.y0 - 1); ys.add(o.y1 + 1); }
  const cands = [];
  for (const x of xs) cands.push([S, [x, S[1]], [x, E[1]], E]);
  for (const y of ys) cands.push([S, [S[0], y], [E[0], y], E]);
  for (const x of xs) for (const y of ys) { cands.push([S, [S[0], y], [x, y], [x, E[1]], E]); cands.push([S, [x, S[1]], [x, y], [E[0], y], E]); }
  let best = null, bestCost = Infinity;
  for (const c0 of cands) {
    const c = simplify(c0);
    if (!dirOk(c, da, db, sa, sb)) continue;
    if (hits(c, obs)) continue;
    const k = cost(simplify([a, ...c, b]));
    if (k < bestCost) { bestCost = k; best = c; }
  }
  if (!best && obs.length) best = astar(S, E, da, db, obs, [rx0, ry0, rx1, ry1]);
  if (!best) { // nothing is clear: take the candidate that crosses the fewest shapes
    let fewest = Infinity;
    for (const c0 of cands) { const c = simplify(c0); if (!dirOk(c, da, db, sa, sb)) continue; const k = hits(c, obs) * 1e6 + cost(c); if (k < fewest) { fewest = k; best = c; } }
  }
  return simplify([a, ...(best || [S, E]), b]);
}
/** The line must leave along the side's direction and arrive from outside the target, not double back over its stub. */
function dirOk(c, da, db, sa, sb) {
  if (c.length >= 2 && sa) { const dx = c[1][0] - c[0][0], dy = c[1][1] - c[0][1]; if (dx * da[0] + dy * da[1] < -0.5) return false; }
  if (c.length >= 2 && sb) { const n = c.length; const dx = c[n - 2][0] - c[n - 1][0], dy = c[n - 2][1] - c[n - 1][1]; if (dx * db[0] + dy * db[1] < -0.5) return false; }
  return true;
}

/* A* search on a sparse grid made from the shapes' edges, preferring fewer corners. */
function astar(S, E, da, db, obs, [rx0, ry0, rx1, ry1]) {
  const xsSet = new Set([S[0], E[0], rx0, rx1]), ysSet = new Set([S[1], E[1], ry0, ry1]);
  for (const o of obs) { xsSet.add(o.x0); xsSet.add(o.x1); ysSet.add(o.y0); ysSet.add(o.y1); }
  const addMid = (set) => { const v = [...set].sort((p, q) => p - q); for (let i = 1; i < v.length; i++) if (v[i] - v[i - 1] > 24) set.add((v[i] + v[i - 1]) / 2); return [...set].sort((p, q) => p - q); };
  const xs = addMid(xsSet).filter((v) => v >= rx0 && v <= rx1), ys = addMid(ysSet).filter((v) => v >= ry0 && v <= ry1);
  if (xs.length * ys.length > 60000) return null;
  const W = xs.length, H = ys.length;
  const inObs = (x, y) => obs.some((o) => x > o.x0 + 0.5 && x < o.x1 - 0.5 && y > o.y0 + 0.5 && y < o.y1 - 0.5);
  const ok = new Uint8Array(W * H); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) ok[j * W + i] = inObs(xs[i], ys[j]) ? 0 : 1;
  const si = xs.indexOf(S[0]), sj = ys.indexOf(S[1]), ei = xs.indexOf(E[0]), ej = ys.indexOf(E[1]);
  if (si < 0 || sj < 0 || ei < 0 || ej < 0) return null;
  ok[sj * W + si] = 1; ok[ej * W + ei] = 1;
  const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const dirIdx = (d) => DIRS.findIndex((q) => q[0] === Math.sign(d[0]) && q[1] === Math.sign(d[1]));
  const startDir = Math.max(0, dirIdx(da)), goalDir = Math.max(0, dirIdx([-db[0], -db[1]]));
  const N = W * H * 4; const g = new Float64Array(N).fill(Infinity); const from = new Int32Array(N).fill(-1);
  const heap = []; const push = (s, f) => { heap.push([f, s]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const hcost = (i, j) => Math.abs(xs[i] - E[0]) + Math.abs(ys[j] - E[1]);
  const s0 = (sj * W + si) * 4 + startDir; g[s0] = 0; push(s0, hcost(si, sj));
  let goal = -1, guard = 0;
  while (heap.length && guard++ < 400000) {
    const [, s] = pop(); const d = s & 3, cell = s >> 2, i = cell % W, j = (cell / W) | 0;
    if (i === ei && j === ej) { goal = s; break; }
    for (let nd = 0; nd < 4; nd++) {
      if ((nd + 2) % 4 === d) continue; // no U-turns in place
      const ni = i + DIRS[nd][0], nj = j + DIRS[nd][1]; if (ni < 0 || nj < 0 || ni >= W || nj >= H || !ok[nj * W + ni]) continue;
      const mx = (xs[i] + xs[ni]) / 2, my = (ys[j] + ys[nj]) / 2; if (inObs(mx, my)) continue;
      let ng = g[s] + Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + (nd !== d ? BEND : 0);
      if (ni === ei && nj === ej && nd !== goalDir) ng += BEND;
      const ns = (nj * W + ni) * 4 + nd; if (ng < g[ns]) { g[ns] = ng; from[ns] = s; push(ns, ng + hcost(ni, nj)); }
    }
  }
  if (goal < 0) return null;
  const path = []; for (let s = goal; s >= 0; s = from[s]) { const cell = s >> 2; path.push([xs[cell % W], ys[(cell / W) | 0]]); }
  return simplify(path.reverse());
}
