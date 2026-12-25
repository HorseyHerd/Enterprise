import * as THREE from 'three';

/*
 * Paths around walls, for things that walk.
 *
 * A grid of small cells is laid over the ground (in a 2D game seen from above, over the screen). The first time a search
 * reaches a cell, the scenery is asked about it: is there ground there, no higher than a step up or a short drop down from
 * where the walker comes from, and room above it for something this wide and this tall? Bridges, tunnels, ramps and stairs
 * work, because a cell is checked at the height it is reached from. A* finds the shortest way through the open cells, and
 * the way is then pulled tight into a few straight legs. Only fixed scenery counts: moving things (crates, characters,
 * doors and platforms that move, trigger areas) are not walls, so they are pushed or walked around as they come.
 * What the cells hold is kept until the scenery changes (physics.sceneryVersion).
 */
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
const STEP = 0.45; // how high a walker steps up without jumping (m)
const DROP = 1.3; // how far it steps down off a ledge
const RISER = 0.12; // the highest sudden step up it gets over by walking: higher ledges need a slope or a ramp
const LIMIT = 2500; // cells one search may open before it settles for getting close
const BUDGET = 6; // ms of searching in one frame; searches after that wait for the next frame
const CAP = 8; // ms one search may take: then it settles for getting close
const band = (y) => Math.round(y * 4); // heights a quarter of a meter apart are the same floor
const key = (i, j, b) => ((i + 32768) * 65536 + (j + 32768)) * 4096 + (b + 2048); // a cell on a floor, as one number

/** A small binary heap of [cost, node]. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(f, n) { const a = this.a; a.push([f, n]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top[1];
  }
}

export class NavGrid {
  /** game: the running game (its physics world, and whether it is a 2D game seen from above). */
  constructor(game) {
    this.g = game; this.physics = game.physics; this.top = !!(game.is2D && game.view2D === 'top');
    this.cache = new Map(); this.version = -1; this.stats = { searches: 0, cells: 0, ms: 0 }; this._frame = -1; this._ms = 0;
  }
  /** Forget what the cells held (the game does this by itself when fixed scenery is added, removed or moved). */
  reset() { this.cache.clear(); }
  _fresh() { const v = this.physics.sceneryVersion || 0; if (v !== this.version) { this.version = v; this.cache.clear(); } }
  /** The size a walker needs room for, from its collision shape (or o.radius and o.height), within sensible limits. */
  profile(e, o = {}) {
    const b = e?.body, s = b?.size; const top = this.top;
    const r = Math.min(1.5, Math.max(0.2, +o.radius || (s ? (top ? Math.max(s.x, s.y) : Math.max(s.x, s.z)) / 2 : 0.35)));
    const h = top ? 1 : Math.min(4, Math.max(0.6, +o.height || (s ? s.y : 1.6)));
    const cell = r > 0.6 ? Math.min(1.5, r) : 0.5;
    const half = Math.max(0.12, r - cell * 0.3); // a little less than its size: the cells are coarse, and it slides along walls
    const own = b?.rb && b.type !== 'dynamic' && b.rb.isFixed?.() ? b : null; // a fixed walker is not in its own way
    const key = `${cell}|${half.toFixed(2)}|${h.toFixed(1)}${own ? '|' + e.id : ''}`; let cells = this.cache.get(key); if (!cells) { cells = new Map(); cells.edges = new Map(); this.cache.set(key, cells); }
    return { r, h, cell, half, cells, edges: cells.edges, ignore: own };
  }
  _xy(p) { return this.top ? [p.x, p.y] : [p.x, p.z]; }
  /** A cell's middle, on its floor. */
  _at(P, n) { return this.top ? new THREE.Vector3((n.i + 0.5) * P.cell, (n.j + 0.5) * P.cell, 0) : new THREE.Vector3((n.i + 0.5) * P.cell, n.y, (n.j + 0.5) * P.cell); }
  /** A corner of the way: its cell's middle, moved a little away from walls beside it, so the walker's sides clear them. */
  _corner(P, n) {
    const p = this._at(P, n); const push = Math.min(P.cell * 0.24, P.r - P.half); if (push < 0.02) return p;
    let ox = 0, oz = 0; for (const [di, dj] of DIRS) if (!this.enter(P, n, n.i + di, n.j + dj)) { ox -= di; oz -= dj; }
    const len = Math.hypot(ox, oz); if (len < 1e-6) return p;
    p.x += (ox / len) * push; if (this.top) p.y += (oz / len) * push; else p.z += (oz / len) * push;
    return p;
  }
  /** Is there room for the walker standing on this cell? */
  _room(P, x, z, gy) {
    const w = P.half;
    if (this.top) return !this.physics.sceneryInBox(new THREE.Vector3(x, z, 0), new THREE.Vector3(w, w, 0.05), P.ignore);
    const lo = gy + 0.3, hi = gy + P.h; return !this.physics.sceneryInBox(new THREE.Vector3(x, (lo + hi) / 2, z), new THREE.Vector3(w, (hi - lo) / 2, w), P.ignore);
  }
  /**
   * Stepping from a node onto cell (i, j): the node there ({ i, j, y, k }) or null when that way is blocked. Seen from above
   * every cell is on one level; in 3D the cell is found at the height it is reached from (a step up, flat, or a drop down).
   */
  enter(P, from, i, j) {
    if (this.top) {
      const k = key(i, j, 0); let n = P.cells.get(k);
      if (n === undefined) { this.stats.cells++; n = this._room(P, (i + 0.5) * P.cell, (j + 0.5) * P.cell, 0) ? { i, j, y: 0, k } : null; P.cells.set(k, n); }
      return n;
    }
    const top = from.y + STEP + 0.05; const k = key(i, j, band(top)); let n = P.cells.get(k);
    if (n === undefined) {
      this.stats.cells++; const x = (i + 0.5) * P.cell, z = (j + 0.5) * P.cell;
      const d = this.physics.sceneryDown(new THREE.Vector3(x, top, z), STEP + 0.05 + DROP, P.ignore); // d = 0: inside something solid
      n = d != null && d > 0.02 && this._room(P, x, z, top - d) ? { i, j, y: top - d, k: key(i, j, band(top - d)) } : null;
      P.cells.set(k, n);
    }
    return n && n.y - from.y > RISER && !this._gentle(P, from, n) ? null : n;
  }
  /** Going up from one cell to the next: only up a slope, a ramp or a low lip, not a ledge (the ground between them is felt for). */
  _gentle(P, a, b) {
    const k = a.k * 16 + (b.i - a.i + 1) * 3 + (b.j - a.j + 1); let ok = P.edges.get(k); if (ok !== undefined) return ok;
    ok = true; let hi = a.y; const top = b.y + 0.3, ax = (a.i + 0.5) * P.cell, az = (a.j + 0.5) * P.cell, dx = (b.i - a.i) * P.cell, dz = (b.j - a.j) * P.cell;
    for (const t of [0.25, 0.5, 0.75, 1]) {
      let y = b.y;
      if (t < 1) { const d = this.physics.sceneryDown(new THREE.Vector3(ax + dx * t, top, az + dz * t), top - a.y + 0.5, P.ignore); if (d == null) continue; y = top - d; } // nothing there: a crack it steps over
      if (y - hi > RISER) { ok = false; break; } hi = Math.max(hi, y);
    }
    P.edges.set(k, ok); return ok;
  }
  /** Whether the walker can go straight from a node to a point, cell by cell. Returns the node it ends on, or null. */
  line(P, from, to) {
    const ax = (from.i + 0.5) * P.cell, az = (from.j + 0.5) * P.cell; const [bx, bz] = this._xy(to);
    const ti = Math.floor(bx / P.cell), tj = Math.floor(bz / P.cell); let i = from.i, j = from.j;
    const dx = bx - ax, dz = bz - az, si = Math.sign(dx), sj = Math.sign(dz);
    const tdx = si ? Math.abs(P.cell / dx) : Infinity, tdz = sj ? Math.abs(P.cell / dz) : Infinity;
    let tmx = si ? ((si > 0 ? i + 1 : i) * P.cell - ax) / dx : Infinity, tmz = sj ? ((sj > 0 ? j + 1 : j) * P.cell - az) / dz : Infinity;
    let n = from;
    while ((i !== ti || j !== tj) && Math.min(tmx, tmz) <= 1 + 1e-9) {
      if (tmx < tmz) { i += si; tmx += tdx; } else { j += sj; tmz += tdz; }
      n = this.enter(P, n, i, j); if (!n) return null;
    }
    return n;
  }
  /** The node a walker stands on: its cell, on its floor (even when it is pressed against a wall). */
  start(P, pos, feet) {
    const [x, z] = this._xy(pos); const i = Math.floor(x / P.cell), j = Math.floor(z / P.cell);
    return this.top ? { i, j, y: 0, k: key(i, j, 0) } : { i, j, y: feet, k: key(i, j, band(feet)) };
  }
  /** The height of the scenery floor under a point (null when there is none within 40 m). */
  floor(p, ignore = null) { const d = this.physics.sceneryDown(new THREE.Vector3(p.x, p.y + 0.25, p.z), 40, ignore); return d == null ? null : p.y + 0.25 - d; }
  /** The way for a walker (an object) to a point: from the floor it stands on to the floor under the point. See find(). */
  route(e, to, o = {}) {
    if (this.top) return this.find(e, e.position, to, o);
    const own = e?.body?.rb?.isFixed?.() ? e.body : null; const fe = this.floor(e.position, own), ft = o.goalFeet ?? this.floor(to);
    return this.find(e, e.position, to, { ...o, feet: fe ?? e.position.y, goalFeet: ft ?? to.y });
  }
  /**
   * The way from one point to another: { points (the corners to walk through, ending at `to`), direct (nothing in the way),
   * partial (no way there: only as close as it gets), cut (the search stopped early: ask again soon, it goes further each
   * time as the cells are known) }, null when the walker cannot move at all, or undefined when this
   * frame's searching is used up (ask again next frame; o.budget: false always searches). e: the walker (its size), or null.
   * In 3D, o.feet and o.goalFeet are the heights of the floors under `from` and `to`.
   */
  find(e, from, to, o = {}) {
    const ph = this.physics; if (!ph || ph.frame < 1) return undefined; // the scenery is in place after the first physics step
    const f = this.g.time?.frame ?? 0; if (f !== this._frame) { this._frame = f; this._ms = 0; }
    if (o.budget !== false && this._ms > BUDGET) return undefined;
    this._fresh(); const t0 = performance.now(); this.stats.searches++;
    try { return this._search(e, from, to, o); } finally { const ms = performance.now() - t0; this._ms += ms; this.stats.ms += ms; }
  }
  _search(e, from, to, o) {
    const P = this.profile(e, o); const goalY = o.goalFeet ?? to.y; const s = this.start(P, from, o.feet ?? from.y);
    const sameFloor = (n) => this.top || Math.abs(n.y - goalY) < 1.2;
    const straight = this.line(P, s, to);
    if (straight && sameFloor(straight)) return { points: [to.clone()], direct: true, partial: false };
    const [tx, tz] = this._xy(to); const gi = Math.floor(tx / P.cell), gj = Math.floor(tz / P.cell);
    const h = (n) => { const dx = Math.abs(n.i - gi), dz = Math.abs(n.j - gj); return (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * 1.15; };
    const open = new Heap(), cost = new Map([[s.k, 0]]), prev = new Map(), nodes = new Map([[s.k, s]]), closed = new Set();
    open.push(h(s), s); let best = s, bestH = h(s), found = null, opened = 0; const limit = o.limit || LIMIT, t0 = performance.now();
    while (open.size && opened < limit) {
      const n = open.pop(); if (closed.has(n.k)) continue; closed.add(n.k); opened++;
      if ((opened & 63) === 0 && performance.now() - t0 > CAP) break; // taking too long (no way there, most likely): as close as it got
      const hn = h(n); if (hn < bestH) { best = n; bestH = hn; }
      if (Math.abs(n.i - gi) <= 1 && Math.abs(n.j - gj) <= 1 && sameFloor(n)) { found = n; break; } // next to it is close enough: it walks the last bit straight
      for (const [di, dj, c] of DIRS) {
        if (di && dj && (!this.enter(P, n, n.i + di, n.j) || !this.enter(P, n, n.i, n.j + dj))) continue; // never cut a corner
        const m = this.enter(P, n, n.i + di, n.j + dj); if (!m || closed.has(m.k)) continue;
        const gm = cost.get(n.k) + c + (this.top ? 0 : Math.abs(m.y - n.y)); // climbing costs a little more
        if (gm < (cost.get(m.k) ?? Infinity)) { cost.set(m.k, gm); prev.set(m.k, n.k); nodes.set(m.k, m); open.push(gm + h(m), m); }
      }
    }
    const end = found || best; const close = !!found || (bestH <= 2 && sameFloor(best)); const cut = !found && open.size > 0; // stopped early (time or cells used up), not searched out
    if (end === s) return close ? { points: [to.clone()], direct: false, partial: false } : cut ? { points: [to.clone()], direct: false, partial: true, cut } : null;
    const cells = []; for (let k = end.k; k !== undefined; k = prev.get(k)) cells.push(nodes.get(k)); cells.reverse();
    // Pull the way tight: from each corner, go on to the farthest cell still in plain view.
    const corners = [cells[0]]; let a = 0;
    const sees = (x, y) => this.line(P, x, this._at(P, y))?.k === y.k; // straight there, on the same floor (not under a bridge it crosses)
    while (a < cells.length - 1) { let b = a + 1; while (b + 1 < cells.length && sees(cells[a], cells[b + 1])) b++; corners.push(cells[b]); a = b; }
    const points = corners.slice(1).map((n) => this._corner(P, n));
    if (close) { const seen = this.line(P, corners[corners.length - 2], to); if (seen && sameFloor(seen)) points[points.length - 1] = to.clone(); else points.push(to.clone()); }
    return { points, direct: false, partial: !close, cut };
  }
}
