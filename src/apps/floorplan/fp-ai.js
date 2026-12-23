// Enterprise Floor Plan: the helpful parts, all of which work without an AI model. A planner lays out a home
// from a list of rooms (or from a sentence such as "three bedrooms, two bathrooms, open kitchen"); a furnisher
// suggests furniture for a room, which you accept or discard; a checker finds doors that can't open, furniture
// in walls and rooms with no way in. With an AI model, the model writes the list of rooms and this lays it out.
import * as G from './geom.js';
import * as M from './model.js';
import { ITEMS, itemName } from './catalog.js';
import { fmtLen, fmtArea } from './units.js';

const DEG = 180 / Math.PI;
const r5 = (v) => Math.round(v / 5) * 5;
const r10 = (v) => Math.round(v / 10) * 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* -------------------------------------------------------------- room kinds */
// Checked in this order, so "Bathroom" is not taken for a bedroom and "Open office" not for an office.
export const KINDS = {
  studio: { name: 'Studio', icon: 'sofa', re: /studio|bedsit/, area: 28, zone: 'day', floor: 'wood', habitable: true, min: 400 },
  open: { name: 'Living room and kitchen', icon: 'sofa', re: /(living|lounge|family).*kitchen|kitchen.*(living|lounge|family)|open.?plan|great room/, area: 32, zone: 'day', floor: 'wood', habitable: true, min: 420 },
  wc: { name: 'Toilet', icon: 'toilet', re: /\bwc\b|toilet|powder|restroom|lavatory|\bloo\b|washroom/, area: 2.6, zone: 'night', floor: 'tiles', min: 120 },
  bathroom: { name: 'Bathroom', icon: 'bath', re: /bath|shower|en.?suite/, area: 5.5, zone: 'night', floor: 'tiles', min: 170 },
  kitchen: { name: 'Kitchen', icon: 'stove', re: /kitchen|galley/, area: 10, zone: 'day', floor: 'tiles', habitable: true, min: 230 },
  dining: { name: 'Dining room', icon: 'utensils', re: /dining|dinner/, area: 11, zone: 'day', floor: 'oak', habitable: true, min: 270 },
  kids: { name: 'Kids room', icon: 'baby', re: /kid|child|nursery|baby|play ?room/, area: 10, zone: 'night', floor: 'carpet', habitable: true, min: 250 },
  bedroom: { name: 'Bedroom', icon: 'bed-double', re: /bed ?room|master|guest|sleep/, area: 12, zone: 'night', floor: 'wood', habitable: true, min: 260 },
  meeting: { name: 'Meeting room', icon: 'users', re: /meeting|conference|board ?room/, area: 14, zone: 'night', floor: 'carpet', habitable: true, min: 300 },
  workspace: { name: 'Open office', icon: 'briefcase', re: /open office|work ?space|desks|cowork|work area/, area: 40, zone: 'day', floor: 'carpet', habitable: true, min: 420 },
  office: { name: 'Office', icon: 'briefcase', re: /office|study|work ?room|library/, area: 9, zone: 'night', floor: 'wood', habitable: true, min: 230 },
  living: { name: 'Living room', icon: 'sofa', re: /living|lounge|family|sitting|\bden\b|tv room/, area: 22, zone: 'day', floor: 'wood', habitable: true, min: 340 },
  seating: { name: 'Seating area', icon: 'utensils', re: /seating|caf[eé]|restaurant|bistro|\bbar\b|sales|shop floor|showroom/, area: 40, zone: 'day', floor: 'wood', habitable: true, min: 420 },
  laundry: { name: 'Laundry', icon: 'washer', re: /laundry|utility|mud ?room/, area: 4.5, zone: 'night', floor: 'tiles', min: 170 },
  storage: { name: 'Storage', icon: 'archive', re: /storage|store ?room|closet|pantry|cupboard|walk.?in/, area: 3, zone: 'night', floor: 'concrete', min: 130 },
  garage: { name: 'Garage', icon: 'car', re: /garage|car ?port/, area: 20, zone: 'day', floor: 'concrete', min: 320 },
  hall: { name: 'Hall', icon: 'footprints', re: /hall|corridor|entry|entrance|foyer|landing|passage|lobby|reception/, area: 6, zone: 'hall', floor: 'stone', min: 120 },
};
/** The kind of room a name describes ("Main bedroom" is a bedroom), or null. */
export function kindOf(name) { const s = String(name || '').toLowerCase(); if (!s.trim()) return null; for (const [k, v] of Object.entries(KINDS)) if (v.re.test(s)) return k; return null; }
/** The kind for a room: from its name, then from what is in it, then from its size. */
export function roomKind(lv, room, shape) {
  return kindOf(room?.name) || kindOf(M.guessRoomName(lv, shape, ITEMS)) || (shape ? (shape.area < 4e4 ? 'storage' : shape.area < 10e4 ? 'office' : shape.area < 18e4 ? 'bedroom' : 'living') : 'bedroom');
}

/* --------------------------------------------------------------- helpers */
const def = (type) => ITEMS[type] || null;
const elevOf = (it) => it.elev ?? def(it.type)?.elev ?? 0;
/** Things you can bump into: not rugs, not lamps on the ceiling, not things high on a wall. */
export function isSolid(it) { const d = def(it.type); return !!d && !d.below && !d.above && elevOf(it) < 100; }
const boxOf = (it) => G.boxCorners(it.x, it.y, it.w, it.d, it.rot || 0);
const fwd = (rot) => { const r = rot / DEG; return [-Math.sin(r), Math.cos(r)]; }; // the way an item faces (its front)
const sideAx = (rot) => { const r = rot / DEG; return [Math.cos(r), Math.sin(r)]; }; // its right-hand side
const at = (it, lx, ly) => G.add([it.x, it.y], G.add(G.mul(sideAx(it.rot), lx), G.mul(fwd(it.rot), ly)));
const rotFor = (n) => { let r = Math.round(Math.atan2(-n[0], n[1]) * DEG * 100) / 100; if (r <= -180) r += 360; return Math.abs(r) < 1e-6 ? 0 : r; };
const turn = (r) => { let v = ((r % 360) + 540) % 360 - 180; if (v === -180) v = 180; return Math.round(v * 100) / 100; };
function rng(seed = 1) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
/** Inside a (clockwise, as boxCorners makes them) box by at least m. */
function inBox(p, box, m = 0.5) {
  for (let i = 0; i < 4; i++) { const a = box[i], b = box[(i + 1) % 4]; const e = G.sub(b, a); const L = G.len(e) || 1; if (G.cross(e, G.sub(p, a)) / L <= m) return false; }
  return true;
}
/** A rectangle along a direction d with normal n: `width` wide around c, from off0 to off1 along n. */
const strip = (c, d, n, width, off0, off1) => [G.add(G.add(c, G.mul(d, -width / 2)), G.mul(n, off0)), G.add(G.add(c, G.mul(d, width / 2)), G.mul(n, off0)), G.add(G.add(c, G.mul(d, width / 2)), G.mul(n, off1)), G.add(G.add(c, G.mul(d, -width / 2)), G.mul(n, off1))];
/** Gaps between blocked stretches of [0, len]. */
function freeSpans(len, blocks) {
  const out = []; let x = 0;
  for (const [a, b] of blocks.slice().sort((p, q) => p[0] - q[0])) { if (a > x) out.push([x, Math.min(a, len)]); x = Math.max(x, b); if (x >= len) break; }
  if (x < len) out.push([x, len]);
  return out.filter(([a, b]) => b - a > 1);
}

/* --------------------------------------------------------------- a room */
/** What the furnisher knows about a room: its wall faces (with doors and windows on them) and what is in it. */
function roomCtx(lv, shape) {
  const poly = shape.inner, holes = shape.holes || [];
  const inside = (p) => G.inPoly(p, poly) && !holes.some((hh) => G.inPoly(p, hh));
  const edges = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]; const len = G.dist(a, b); if (len < 25) continue;
    const d = G.norm(G.sub(b, a)); let n = G.perp(d); const mid = G.lerp(a, b, 0.5);
    if (!inside(G.add(mid, G.mul(n, 3)))) n = G.mul(n, -1);
    edges.push({ a, b, len, d, n, ops: [] });
  }
  for (const o of lv.openings) {
    const w = M.wallById(lv, o.wall); if (!w) continue; const c = G.wallAt(w, o.at), wd = G.wallDir(w);
    for (const e of edges) {
      if (Math.abs(G.cross(wd, e.d)) > 0.05) continue; const pr = G.project(c, e.a, e.b);
      if (pr.d > w.t / 2 + 3 || pr.tLine < -0.02 || pr.tLine > 1.02) continue;
      const s = pr.tLine * e.len; const door = M.isDoor(o);
      e.ops.push({ o, s0: s - o.w / 2, s1: s + o.w / 2, door, sill: door ? 0 : o.sill ?? 90 });
    }
  }
  const items = lv.items.filter((it) => inside([it.x, it.y]));
  const solids = lv.items.filter(isSolid).map(boxOf);
  // doors need space to open and to walk through; nothing is put there
  const doorZones = [];
  for (const e of edges) for (const op of e.ops) if (op.door && op.o.kind !== 'garage') { // a garage door rolls up: the car parks in front of it
    const depth = op.o.kind === 'opening' || op.o.kind === 'sliding' ? 75 : Math.max(op.o.kind === 'double' || op.o.kind === 'french' ? op.o.w / 2 : op.o.w, 75) + 10;
    const s0 = Math.max(0, op.s0 - 8), s1 = Math.min(e.len, op.s1 + 8); const c = G.add(e.a, G.mul(e.d, (s0 + s1) / 2));
    doorZones.push(strip(c, e.d, e.n, s1 - s0, 0, depth));
  }
  const b = G.bounds(poly);
  return { poly, holes, inside, edges, items, solids, doorZones, keep: [], area: shape.area, b, center: G.labelPoint(poly, holes), has: (re) => items.some((it) => re.test(it.type)) };
}

/* ------------------------------------------------------------ the placer */
function placer(C, rnd) {
  const placed = []; const boxes = new WeakMap();
  const size = (type, o = {}) => { const d = def(type); return { w: o.w ?? d.w, d: o.d ?? d.d, h: o.h ?? d.h }; };
  function ok(box, { front = null, allowKeep = false, ignore = [] } = {}) {
    const ctr = G.mul(box.reduce((s, p) => G.add(s, p), [0, 0]), 0.25);
    for (const p of box) if (!C.inside(G.lerp(p, ctr, 0.004))) return false;
    for (const ring of [C.poly, ...C.holes]) for (const v of ring) if (inBox(v, box, 0.6)) return false;
    for (const s of C.solids) if (!ignore.includes(s) && G.convexOverlap(box, s, 0.5)) return false;
    for (const z of C.doorZones) if (G.convexOverlap(box, z, 0.5)) return false;
    if (!allowKeep) for (const z of C.keep) if (G.convexOverlap(box, z, 0.5)) return false;
    if (front) {
      for (const p of front) if (!C.inside(G.lerp(p, ctr, 0.002))) return false;
      for (const s of C.solids) if (!ignore.includes(s) && G.convexOverlap(front, s, 0.5)) return false;
    }
    return true;
  }
  function commit(type, it, { front = null, solid = true, h, elev } = {}) {
    const rec = { type, x: G.round2(it.x), y: G.round2(it.y), rot: turn(it.rot || 0), w: G.round2(it.w), d: G.round2(it.d) };
    if (h != null) rec.h = h; if (elev != null) rec.elev = elev;
    placed.push(rec);
    if (solid) { const bx = boxOf(rec); C.solids.push(bx); boxes.set(rec, bx); }
    if (front) C.keep.push(front);
    return rec;
  }
  const frontZone = (it, depth) => { const c = at(it, 0, it.d / 2 + depth / 2); return G.boxCorners(c[0], c[1], it.w, depth, it.rot); };
  function offsets(e, w, where) {
    const lo = w / 2 + 0.6, hi = e.len - w / 2 - 0.6; if (hi < lo) return [];
    const out = []; const push = (v) => { if (v >= lo - 1e-6 && v <= hi + 1e-6) out.push(v); };
    if (typeof where === 'number') { const c = clamp(where, lo, hi); push(c); for (let k = 5; k <= e.len; k += 5) { push(c + k); push(c - k); } }
    else if (where === 'corner') for (let k = 0; k <= (hi - lo) / 2 + 5; k += 5) { push(lo + k); push(hi - k); }
    else { const c = (lo + hi) / 2; push(c); for (let k = 5; k <= (hi - lo) / 2 + 5; k += 5) { push(c + k); push(c - k); } }
    return out.slice(0, 260);
  }
  function rank(o) {
    const doorEdges = C.edges.filter((e) => e.ops.some((op) => op.door));
    const score = (e) => {
      const hasDoor = e.ops.some((op) => op.door), hasWin = e.ops.some((op) => !op.door);
      let s = o.prefer === 'long' ? e.len : o.prefer === 'short' ? -e.len : 0;
      if (o.prefer === 'window' && hasWin) s += 1000;
      if (o.prefer === 'opposite-door' && !hasDoor && doorEdges.some((de) => G.dot(de.n, e.n) < -0.7)) s += 1000;
      if (o.notDoorWall && hasDoor) s -= 500; if (o.avoidWindow && hasWin) s -= 300;
      return s + rnd() * (o.jitter ?? 40);
    };
    return (o.edges || C.edges).map((e) => ({ e, s: score(e) })).sort((a, b) => b.s - a.s).map((x) => x.e);
  }
  const blocksWindow = (e, s, w, h, o) => !o.allowWin && e.ops.some((op) => !op.door && op.s1 > s - w / 2 + 1 && op.s0 < s + w / 2 - 1 && h > op.sill + 3);
  /** Against a wall, facing into the room. */
  function wall(type, o = {}) {
    if (!def(type)) return null; const { w, d, h } = size(type, o);
    for (const e of rank(o)) {
      if (e.len < w + 1) continue;
      for (const s of offsets(e, w, o.at ?? 'center')) {
        if (blocksWindow(e, s, w, h, o)) continue;
        const c = G.add(G.add(e.a, G.mul(e.d, s)), G.mul(e.n, d / 2 + 0.6));
        const it = { x: c[0], y: c[1], rot: rotFor(e.n), w, d }; const box = boxOf(it); const front = o.clear ? frontZone(it, o.clear) : null;
        if (ok(box, { front, allowKeep: o.allowKeep })) return commit(type, it, { front, h: o.h });
      }
    }
    return null;
  }
  /** Next to another piece, backs in line (nightstands by a bed). side: -1 left, 1 right. */
  function beside(type, ref, sd, gap = 2, o = {}) {
    if (!ref || !def(type)) return null; const { w, d } = size(type, o);
    const c = at(ref, sd * (ref.w / 2 + gap + w / 2), -ref.d / 2 + d / 2); const it = { x: c[0], y: c[1], rot: ref.rot, w, d };
    return ok(boxOf(it), { allowKeep: true }) ? commit(type, it) : null;
  }
  /** In front of another piece (a coffee table before a sofa); face turns it round (a chair at a desk). */
  function frontOf(type, ref, dist, o = {}) {
    if (!ref || !def(type)) return null; const { w, d } = size(type, o);
    const c = at(ref, 0, ref.d / 2 + dist + d / 2); const it = { x: c[0], y: c[1], rot: ref.rot + (o.face ? 180 : 0), w, d };
    return ok(boxOf(it), { allowKeep: true, ignore: o.under ? [boxes.get(ref)] : [] }) ? commit(type, it, { solid: o.solid !== false }) : null;
  }
  /** By a table's end, turned to face it (an armchair by a coffee table). */
  function sideOf(type, ref, sd, gap = 30, o = {}) {
    if (!ref || !def(type)) return null; const { w, d } = size(type, o);
    const c = at(ref, sd * (ref.w / 2 + gap + d / 2), 0); const it = { x: c[0], y: c[1], rot: ref.rot + sd * 90, w, d };
    return ok(boxOf(it), { allowKeep: true }) ? commit(type, it) : null;
  }
  /** On the wall across from a piece, facing it (a TV across from the sofa). */
  function facing(type, ref, o = {}) {
    if (!ref) return null; const f = fwd(ref.rot), pc = [ref.x, ref.y];
    const cands = C.edges.filter((e) => G.dot(e.n, f) < -0.8).map((e) => ({ e, dist: G.dot(G.sub(e.a, pc), f) })).filter((x) => x.dist > ref.d / 2 + 120).sort((a, b) => a.dist - b.dist);
    for (const { e } of cands) { const r = wall(type, { ...o, edges: [e], at: G.dot(G.sub(pc, e.a), e.d), jitter: 0 }); if (r) return r; }
    return null;
  }
  /** Near the middle of the room, long side along the room's long side. */
  function center(type, o = {}) {
    if (!def(type)) return null; const { w, d } = size(type, o); const long = C.b.w >= C.b.h ? 0 : 90;
    const rot = o.rot ?? (w >= d ? long : long + 90); const reach = o.reach ?? 160; const pts = [];
    for (let dx = -reach; dx <= reach; dx += 10) for (let dy = -reach; dy <= reach; dy += 10) pts.push([dx, dy]);
    pts.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
    for (const [dx, dy] of pts) {
      const it = { x: C.center[0] + dx, y: C.center[1] + dy, rot, w, d };
      if (o.solid === false) { if (boxOf(it).every((p) => C.inside(p))) return commit(type, it, { solid: false }); continue; }
      if (ok(boxOf(it), { allowKeep: o.allowKeep })) return commit(type, it, { front: o.clear ? frontZone(it, o.clear) : null });
    }
    return null;
  }
  const corner = (type, o = {}) => wall(type, { prefer: 'any', jitter: 400, ...o, at: 'corner' });
  /** Cars drive in through a garage door: each one parks square to it, nose in. */
  function park(type) {
    const out = []; const { w, d } = size(type);
    for (const e of C.edges) for (const op of e.ops) {
      if (op.o.kind !== 'garage') continue; const n = clamp(Math.floor((op.s1 - op.s0 + 30) / 250), 1, 2); const mid = (op.s0 + op.s1) / 2;
      for (let i = 0; i < n; i++) {
        const s0 = n === 1 ? mid : mid + (i - (n - 1) / 2) * ((op.s1 - op.s0) / n);
        for (const k of [0, 10, -10, 20, -20, 40, -40, 60, -60]) {
          const c = G.add(G.add(e.a, G.mul(e.d, s0 + k)), G.mul(e.n, 35 + d / 2)); const it = { x: c[0], y: c[1], rot: rotFor(e.n), w, d };
          if (ok(boxOf(it))) { out.push(commit(type, it)); break; }
        }
      }
    }
    return out;
  }
  /** Lights on the ceiling: one in the middle, two along a long room. */
  function light() {
    const { b } = C; const long = Math.max(b.w, b.h), short = Math.min(b.w, b.h); const type = 'ceiling-light';
    if (C.area > 20e4 && long > short * 1.9) {
      for (const t of [0.3, 0.7]) { const p = b.w >= b.h ? [b.x0 + b.w * t, b.y0 + b.h / 2] : [b.x0 + b.w / 2, b.y0 + b.h * t]; if (C.inside(p)) commit(type, { x: p[0], y: p[1], rot: 0, w: def(type).w, d: def(type).d }, { solid: false }); }
      return;
    }
    commit(type, { x: C.center[0], y: C.center[1], rot: 0, w: def(type).w, d: def(type).d }, { solid: false });
  }
  /** A rug under a piece of furniture (shrunk until it fits the room). */
  function rugUnder(ref, o = {}) {
    if (!ref) return null; const base = size('rug', o);
    for (const k of [1, 0.85, 0.7]) {
      const c = at(ref, 0, o.shift || 0); const it = { x: c[0], y: c[1], rot: ref.rot + (o.cross ? 90 : 0), w: r5(base.w * k), d: r5(base.d * k) }; const box = boxOf(it);
      if (box.every((p) => C.inside(p)) && !C.doorZones.some((z) => G.convexOverlap(box, z, 0.5))) return commit('rug', it, { solid: false });
    }
    return null;
  }
  /** Chairs around a table, tucked in a little. */
  function around(type, table, o = {}) {
    if (!table || !def(type)) return []; const { w, d } = size(type, o); const tuck = o.tuck ?? 12; const out = [];
    const spots = [];
    if (o.round) { const n = o.n || 4; for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI + Math.PI / 4 * (o.offset || 0); const rr = table.w / 2 + d / 2 - tuck; spots.push({ p: [table.x + Math.cos(a) * rr, table.y + Math.sin(a) * rr] }); } }
    else {
      const n = Math.max(1, Math.floor(table.w / (w + 14))); for (let i = 0; i < n; i++) { const lx = -table.w / 2 + (table.w * (i + 0.5)) / n; for (const sd of [-1, 1]) spots.push({ p: at(table, lx, sd * (table.d / 2 + d / 2 - tuck)) }); }
      if (o.ends) for (const sd of [-1, 1]) spots.push({ p: at(table, sd * (table.w / 2 + d / 2 - tuck), 0) });
    }
    for (const { p } of spots) {
      const f = G.norm(G.sub([table.x, table.y], p)); if (!f) continue; const it = { x: p[0], y: p[1], rot: rotFor(f), w, d };
      if (ok(boxOf(it), { allowKeep: true, ignore: [boxes.get(table)] })) out.push(commit(type, it));
    }
    return out;
  }
  /** A kitchen along one wall: fridge, counter, sink (under the window when there is one), counter, cooker. */
  function counterRun(o = {}) {
    const max = o.max || 480; const made = [];
    let best = null;
    for (const e of C.edges) {
      for (const [a, b] of freeSpans(e.len, e.ops.filter((op) => op.door).map((op) => [op.s0 - 10, op.s1 + 10]))) {
        const L = b - a; if (L < 150) continue;
        const win = e.ops.find((op) => !op.door && op.s0 >= a - 1 && op.s1 <= b + 1 && op.sill >= 80);
        const score = Math.min(L, max) + (win ? 120 : 0) + rnd() * (o.jitter ?? 30);
        if (!best || score > best.score) best = { e, a, b, win, score };
      }
    }
    if (!best) return made;
    const { e, win } = best; const L = Math.min(best.b - best.a, max);
    const nearStart = best.a < 2, nearEnd = best.b > e.len - 2;
    let r0 = nearStart || !nearEnd ? best.a : best.b - L;
    if (win) { const wc = (win.s0 + win.s1) / 2; if (wc < r0 + 100 || wc > r0 + L - 60) r0 = clamp(wc - L / 2, best.a, best.b - L); }
    const r1 = r0 + L; const wcU = win ? (win.s0 + win.s1) / 2 : null;
    // the fridge goes at the end away from the window (or in the corner)
    const fridgeAtStart = win ? Math.abs(wcU - r0) > Math.abs(wcU - r1) : nearStart || !nearEnd;
    const toS = (u) => (fridgeAtStart ? r0 + u : r1 - u);
    const F = L >= 250 ? 70 : 0; const rest = L - F; const pieces = [];
    if (F) pieces.push(['fridge', 0, F]);
    let us = win ? (fridgeAtStart ? wcU - r0 : r1 - wcU) : F + 40 + Math.max(25, (rest - 140) * 0.42);
    us = clamp(us, F + 40 + (F ? 25 : 0), Math.max(F + 40 + (F ? 25 : 0), L - 40 - (rest >= 160 ? 90 : 0)));
    pieces.push(['sink', us - 40, us + 40]);
    let ust = null;
    if (L - (us + 40) >= 70) ust = clamp(us + 40 + Math.max(30, (L - (us + 40) - 60) * 0.5) + 30, us + 40 + 30, L - 30);
    else if (us - 40 - F >= 100) ust = F + 30 + (us - 40 - F - 60) / 2;
    if (ust != null) pieces.push(['stove', ust - 30, ust + 30]);
    pieces.sort((p, q) => p[1] - q[1]);
    const filled = []; let u = 0;
    for (const p of pieces) { if (p[1] - u >= 20) filled.push(['counter', u, p[1]]); filled.push(p); u = p[2]; }
    if (L - u >= 20) filled.push(['counter', u, L]);
    const runFront = strip(G.add(e.a, G.mul(e.d, (r0 + r1) / 2)), e.d, e.n, L, 63, 63 + 90); // room to stand and cook
    for (const [type, u0, u1] of filled) {
      const len = u1 - u0; const s = toS((u0 + u1) / 2); const dd = type === 'fridge' ? 70 : 62;
      const c = G.add(G.add(e.a, G.mul(e.d, s)), G.mul(e.n, dd / 2 + 0.6)); const it = { x: c[0], y: c[1], rot: rotFor(e.n), w: type === 'counter' ? G.round2(len) : size(type).w, d: dd };
      if (!ok(boxOf(it))) continue;
      made.push(commit(type, it));
      // above: a hood over the cooker, cupboards over the counters (not over a window)
      if (type === 'stove') { const hc = G.add(G.add(e.a, G.mul(e.d, s)), G.mul(e.n, 25.6)); made.push(commit('range-hood', { x: hc[0], y: hc[1], rot: rotFor(e.n), w: 60, d: 50 }, { solid: false })); }
      if ((type === 'counter' || type === 'sink') && len >= 40 && !e.ops.some((op) => !op.door && op.s1 > s - len / 2 && op.s0 < s + len / 2)) {
        const wcab = G.add(G.add(e.a, G.mul(e.d, s)), G.mul(e.n, 18.1)); made.push(commit('wall-cabinet', { x: wcab[0], y: wcab[1], rot: rotFor(e.n), w: G.round2(len), d: 35 }, { solid: false }));
      }
    }
    if (made.length) C.keep.push(runFront);
    return made;
  }
  /** Desks back to back in rows, each with a chair. */
  function deskRows(o = {}) {
    const { b } = C; const alongX = b.w >= b.h; const U = alongX ? b.w : b.h, V = alongX ? b.h : b.w; const max = o.max || 24; let n = 0;
    const P = (u, v) => (alongX ? [b.x0 + u, b.y0 + v] : [b.x0 + v, b.y0 + u]);
    const rotV = (sign) => (alongX ? (sign > 0 ? 0 : 180) : sign > 0 ? -90 : 90); // facing +v or -v
    for (let v0 = 70; v0 + 290 <= V - 50 && n < max; v0 += 390) {
      for (let u0 = 80; u0 + 140 <= U - 70 && n < max; u0 += 152) {
        for (const [vc, sign] of [[v0 + 75 + 35, -1], [v0 + 75 + 105, 1]]) {
          const p = P(u0 + 70, vc); const desk = { x: p[0], y: p[1], rot: rotV(sign), w: 140, d: 70 };
          if (!ok(boxOf(desk))) continue; const rec = commit('desk', desk); n++;
          frontOf('office-chair', rec, -20, { face: true, under: true });
        }
      }
    }
    return n;
  }
  /** Small tables for two in a grid (a café). */
  function tableGrid(o = {}) {
    const { b } = C; let n = 0; const step = o.step || 175;
    for (let y = b.y0 + 95; y <= b.y1 - 95; y += step) for (let x = b.x0 + 95; x <= b.x1 - 95; x += step) {
      const t = { x, y, rot: 0, w: 70, d: 70 }; if (!ok(G.boxCorners(x, y, 190, 70, 0))) continue;
      const rec = commit('table-round', t); around('chair', rec, { round: true, n: 2, tuck: 8 }); n++; if (n >= (o.max || 16)) return n;
    }
    return n;
  }
  /** Anywhere it fits, against a wall if it belongs on one. */
  function free(type, o = {}) {
    const d = def(type); if (!d) return null;
    if (d.below || d.above) return center(type, { ...o, solid: false });
    if (d.wall) return wall(type, { prefer: 'long', clear: d.d > 40 ? 45 : 0, avoidWindow: d.h > 100, ...o }) || wall(type, { prefer: 'any', ...o, allowWin: true });
    return center(type, { reach: 600, ...o }) || corner(type, o);
  }
  return { placed, wall, beside, frontOf, sideOf, facing, center, corner, park, light, rugUnder, around, counterRun, deskRows, tableGrid, free, size };
}

/* ------------------------------------------------------------ the recipes */
// What goes in each kind of room, most important first. Each step only adds a piece when it fits.
const RECIPES = {
  bedroom(P, C) {
    if (!C.has(/^(bed|bunk|crib)/)) {
      const small = C.area < 8.5e4, big = C.area > 16e4;
      const bed = P.wall(small ? 'bed-single' : big ? 'bed-king' : 'bed-double', { prefer: 'opposite-door', notDoorWall: true, clear: 55, jitter: 30 })
        || P.wall(small ? 'bed-single' : 'bed-double', { prefer: 'long', clear: 45, allowWin: true });
      if (bed) { P.beside('nightstand', bed, -1, 3); if (!small) P.beside('nightstand', bed, 1, 3); if (!small) P.rugUnder(bed, { shift: bed.d * 0.2, cross: true }); }
    }
    if (!C.has(/wardrobe|built-in/)) P.wall('wardrobe', { prefer: 'long', at: 'corner', clear: 65, avoidWindow: true, w: C.area < 9e4 ? 100 : 120 });
    if (C.area > 13e4 && !C.has(/dresser/)) P.wall('dresser', { clear: 55 });
    if (C.area > 17e4) P.corner('armchair', { clear: 0 });
    P.light();
  },
  kids(P, C, info) {
    if (/nursery|baby/i.test(info.name)) { P.wall('crib', { prefer: 'opposite-door', clear: 50 }); P.wall('dresser', { clear: 50 }); P.corner('armchair'); }
    else {
      if (!C.has(/^(bed|bunk)/)) P.wall(C.area > 11e4 ? 'bunk-bed' : 'bed-single', { prefer: 'long', at: 'corner', clear: 50, avoidWindow: true });
      const desk = P.wall('desk', { prefer: 'window', allowWin: true, clear: 70, w: 120, d: 60 }); if (desk) P.frontOf('chair', desk, -18, { face: true, under: true });
      P.wall('wardrobe', { at: 'corner', clear: 60, avoidWindow: true, w: 100 });
    }
    P.center('rug', { solid: false, w: 160, d: 120 });
    P.light();
  },
  living(P, C, info) {
    let sofa = null;
    if (!C.has(/sofa|loveseat/)) {
      sofa = P.wall(C.area < 13e4 ? 'loveseat' : 'sofa', { prefer: 'long', notDoorWall: true, clear: 100, allowWin: true, jitter: 60 })
        || P.wall('loveseat', { prefer: 'any', clear: 80, allowWin: true });
    }
    if (sofa) {
      if (!info.noTV) P.facing('tv-stand', sofa, { clear: 0, allowWin: true });
      const ct = P.frontOf('coffee-table', sofa, 38);
      P.rugUnder(ct || sofa, { shift: ct ? 0 : sofa.d / 2 + 60 });
      if (C.area > 15e4 && ct) P.sideOf('armchair', ct, 1, 32) || P.sideOf('armchair', ct, -1, 32);
      P.beside('floor-lamp', sofa, -1, 6) || P.beside('side-table', sofa, 1, 4);
    }
    if (C.area > 18e4 && !info.compact) P.wall('bookshelf', { clear: 40, avoidWindow: true });
    P.corner('plant');
    if (!info.noLight) P.light();
  },
  kitchen(P, C, info) {
    if (!C.has(/counter|stove|sink|fridge/)) P.counterRun({ max: info.compact ? 330 : 480 });
    if (!info.compact) {
      if (C.area > 15e4) { const isl = P.center('island', { clear: 0 }); if (isl) P.around('bar-stool', isl, { tuck: 14 }); }
      else if (C.area > 8.5e4) { const t = P.center('table-round', { w: 90, d: 90 }); if (t) P.around('chair', t, { round: true, n: C.area > 11e4 ? 4 : 2, tuck: 12 }); }
    }
    if (!info.noLight) P.light();
  },
  dining(P, C) {
    const t = P.center(C.area > 13e4 ? 'dining-set-6' : 'dining-set-4');
    if (t) P.placed.push({ type: 'pendant', x: t.x, y: t.y, rot: 0, w: ITEMS.pendant.w, d: ITEMS.pendant.d });
    P.wall('sideboard', { prefer: 'long', clear: 50 });
    P.corner('plant-tall');
    if (!t) P.light();
  },
  open(P, C, info) {
    RECIPES.kitchen(P, C, { ...info, compact: true, noLight: true });
    RECIPES.living(P, C, { ...info, compact: true, noLight: true });
    const t = P.center(C.area > 30e4 ? 'dining-set-4' : 'table-round', C.area > 30e4 ? {} : { w: 90, d: 90 });
    if (t && t.type === 'table-round') P.around('chair', t, { round: true, n: 3, tuck: 12 });
    P.light();
  },
  studio(P, C, info) {
    RECIPES.kitchen(P, C, { ...info, compact: true, noLight: true });
    const bed = P.wall('bed-double', { prefer: 'opposite-door', notDoorWall: true, clear: 50, at: 'corner' }); if (bed) P.beside('nightstand', bed, 1, 3) || P.beside('nightstand', bed, -1, 3);
    RECIPES.living(P, C, { ...info, compact: true, noLight: true, noTV: true });
    const t = P.center('table-round', { w: 80, d: 80 }); if (t) P.around('chair', t, { round: true, n: 2, tuck: 10 });
    P.light();
  },
  bathroom(P, C) {
    if (!C.has(/bathtub|shower/)) P.wall('bathtub', { prefer: 'short', at: 'corner', allowWin: true, jitter: 20 }) || P.wall('shower', { at: 'corner', allowWin: true });
    if (!C.has(/toilet/)) P.wall('toilet', { at: 'corner', clear: 55, allowWin: true });
    if (!C.has(/basin/)) P.wall('basin', { clear: 55, w: C.area < 4.5e4 ? 60 : 80, d: 48 }) || P.wall('basin', { clear: 40, w: 50, d: 40, allowWin: true });
    if (C.area > 5.5e4) P.wall('towel-rail', { allowWin: true });
    P.light();
  },
  wc(P, C) {
    if (!C.has(/toilet/)) P.wall('toilet', { prefer: 'short', clear: 50, allowWin: true }) || P.wall('toilet', { clear: 35, allowWin: true });
    P.wall('basin', { w: 50, d: 38, clear: 40, allowWin: true });
    P.light();
  },
  office(P, C) {
    if (C.area > 24e4) { RECIPES.workspace(P, C); return; }
    const desk = P.wall('desk', { prefer: 'window', allowWin: true, clear: 85, w: C.area < 7e4 ? 120 : 140 }); if (desk) { P.frontOf('office-chair', desk, -20, { face: true, under: true }); P.beside('filing-cabinet', desk, 1, 4) || P.beside('filing-cabinet', desk, -1, 4); }
    P.wall('bookshelf', { clear: 45, avoidWindow: true });
    if (C.area > 12e4) P.corner('armchair');
    P.corner('plant');
    P.light();
  },
  workspace(P, C) {
    P.deskRows({ max: 24 });
    P.wall('bookshelf', { clear: 50, avoidWindow: true }); P.wall('filing-cabinet', { clear: 50, avoidWindow: true });
    P.corner('plant-tall'); P.corner('plant-tall');
    P.light();
  },
  meeting(P, C) {
    const t = P.center('meeting-table', C.area < 12e4 ? { w: 180, d: 90 } : C.area > 22e4 ? { w: 320, d: 120 } : {}); if (t) P.around('office-chair', t, { tuck: 18 });
    P.wall('tv-wall', { prefer: 'short', allowWin: false });
    P.corner('plant');
    P.light();
  },
  hall(P, C) {
    if (Math.min(C.b.w, C.b.h) >= 160) P.wall('sideboard', { prefer: 'long', w: 100, d: 35, clear: 90 });
    P.corner('plant');
    P.light();
  },
  laundry(P, C) {
    const wsh = P.wall('washer', { at: 'corner', clear: 70, allowWin: true });
    if (wsh) P.beside('dryer', wsh, 1, 2) || P.beside('dryer', wsh, -1, 2);
    P.wall('shelf', { clear: 50, avoidWindow: true, w: 80 });
    P.light();
  },
  storage(P, C) {
    P.wall('shelf', { at: 'corner', clear: 55, d: 40 }); P.wall('shelf', { at: 'corner', clear: 55, d: 40 });
    P.light();
  },
  garage(P, C) {
    if (!P.park('car').length) P.center('car', { reach: 200 });
    P.wall('shelf', { clear: 40, d: 40, w: 120 }); P.wall('bike', { allowWin: true });
    P.light();
  },
  seating(P, C) {
    P.wall('counter', { prefer: 'long', w: Math.min(300, Math.max(160, C.b.w * 0.35)), clear: 110, avoidWindow: true, d: 70 });
    P.tableGrid({ max: 14 });
    P.corner('plant-tall'); P.corner('plant-tall');
    P.light();
  },
};

/**
 * Furniture suggestions for one room, as plain items { type, x, y, rot, w, d } in plan centimetres. Nothing is
 * changed: the app shows them for the person to accept or discard. seed gives another arrangement.
 */
/** What "just the essentials" leaves out. */
const DECOR = /^(plant|plant-tall|rug|artwork|mirror|curtains|floor-lamp|side-table)$/;
/** Rooms that get a plant when someone likes their rooms full. */
const LIVED_IN = ['living', 'open', 'studio', 'bedroom', 'kids', 'office', 'dining', 'meeting', 'workspace', 'seating', 'hall'];
/**
 * Furniture for one room, as suggestions (nothing is added to the plan here). amount: 'essentials'
 * leaves out rugs, plants and other decor; 'full' adds a plant where one fits.
 */
export function furnishRoom(lv, roomId, shapes, { kind, seed = 1, amount = 'balanced' } = {}) {
  const shape = shapes.get(roomId); if (!shape) return [];
  const room = M.roomById(lv, roomId); const k = KINDS[kind] ? kind : roomKind(lv, room, shape);
  const C = roomCtx(lv, shape); const P = placer(C, rng(seed * 7919 + 13));
  try { (RECIPES[k] || RECIPES.bedroom)(P, C, { name: room?.name || '', seed }); } catch (e) { console.warn('furnish', e); }
  if (amount === 'full' && LIVED_IN.includes(k) && !P.placed.some((it) => /^plant/.test(it.type))) { try { P.corner(C.area > 12e4 ? 'plant-tall' : 'plant'); } catch { /* no room for one */ } }
  return amount === 'essentials' ? P.placed.filter((it) => !DECOR.test(it.type)) : P.placed;
}
/** A good spot for one item in a room (for the AI assistant and "Add to this room"), or null. */
export function spotFor(lv, roomId, shapes, type, { seed = 1 } = {}) {
  const shape = shapes.get(roomId); if (!shape || !def(type)) return null;
  const C = roomCtx(lv, shape); const P = placer(C, rng(seed));
  return P.free(type) || null;
}

/* --------------------------------------------------------------- checks */
/** Problems worth a look, each with a point on the plan: { kind: 'warn'|'tip', text, p, ids }. */
export function checkPlan(plan, lv, shapes) {
  const out = []; const push = (kind, text, p, ids = []) => out.push({ kind, text, p: p ? G.rp(p) : null, ids });
  const rooms = lv.rooms.map((r) => ({ r, s: shapes.get(r.id) })).filter((x) => x.s);
  const nm = (it) => itemName(it).toLowerCase();
  const solid = lv.items.filter(isSolid); const box = new Map(solid.map((it) => [it.id, boxOf(it)]));
  // doors that can't open
  for (const o of lv.openings) {
    if (!M.isDoor(o) || o.kind === 'opening' || o.kind === 'garage') continue;
    const w = M.wallById(lv, o.wall); if (!w) continue;
    const d = G.wallDir(w), n = G.perp(d), c = G.wallAt(w, o.at), ht = w.t / 2, sd = o.flip ? -1 : 1;
    const leaf = o.kind === 'double' || o.kind === 'french' ? o.w / 2 : o.w;
    const zones = o.kind === 'sliding' ? [strip(c, d, n, o.w, ht, ht + 50), strip(c, d, n, o.w, -ht, -ht - 50)] : [strip(c, d, n, o.w, sd * ht, sd * (ht + leaf - 3))];
    const hit = solid.find((it) => zones.some((z) => G.convexOverlap(box.get(it.id), z, 2)));
    if (hit) push('warn', `The ${nm(hit)} is in the way of a door.`, c, [hit.id]);
    if (o.w < 70 && o.kind === 'door') push('tip', `A door is only ${fmtLen(o.w, plan.units)} wide. About ${plan.units === 'imperial' ? '32″' : '80 cm'} is easier to walk through.`, c, [o.id]);
  }
  // furniture in walls (doorways are fine)
  for (const it of solid) {
    let hit = false;
    for (const w of lv.walls) {
      const d = G.wallDir(w), n = G.perp(d), ht = Math.max(0.5, w.t / 2 - 1);
      for (const [s0, s1] of G.solidSpans(w, lv.openings)) { if (s1 - s0 < 2) continue; const c = G.wallAt(w, (s0 + s1) / 2); if (G.convexOverlap(box.get(it.id), strip(c, d, n, s1 - s0, -ht, ht), 1)) { hit = true; break; } }
      if (hit) break;
    }
    if (hit) push('warn', `The ${nm(it)} goes into a wall.`, [it.x, it.y], [it.id]);
  }
  // furniture on top of other furniture (chairs and stools may tuck under tables)
  const tuck = /chair|stool/, under = /table|desk|counter|island|dining|bar/; let overlaps = 0;
  for (let i = 0; i < solid.length && overlaps < 12; i++) for (let j = i + 1; j < solid.length && overlaps < 12; j++) {
    const a = solid[i], b = solid[j];
    if ((tuck.test(a.type) && under.test(b.type)) || (tuck.test(b.type) && under.test(a.type))) continue;
    if (elevOf(a) >= (b.h ?? def(b.type).h) - 2 || elevOf(b) >= (a.h ?? def(a.type).h) - 2) continue;
    if (G.convexOverlap(box.get(a.id), box.get(b.id), 3)) { push('warn', `The ${nm(a)} and the ${nm(b)} overlap.`, G.lerp([a.x, a.y], [b.x, b.y], 0.5), [a.id, b.id]); overlaps++; }
  }
  // rooms: a way in, daylight, size
  const doorsOn = (s) => lv.openings.filter((o) => s.walls.includes(o.wall));
  for (const { r, s } of rooms) {
    const ops = doorsOn(s); const k = kindOf(r.name); const name = r.name || 'A room'; const p = G.labelPoint(s.inner, s.holes);
    if (!ops.some((o) => M.isDoor(o))) push('warn', rooms.length === 1 ? 'There is no way in yet. Add a front door.' : `${name} has no door.`, p, [r.id]);
    else if (k && KINDS[k].habitable && !ops.some((o) => !M.isDoor(o) || o.kind === 'french' || o.kind === 'sliding')) push('tip', `${name} has no window.`, p, [r.id]);
    if (k === 'bedroom' && s.area < 7e4) push('tip', `${name} is small for a bedroom (${fmtArea(s.area, plan.units)}).`, p, [r.id]);
  }
  // a front door on the ground floor
  if (rooms.length > 1 && (lv.elev || 0) === 0) {
    const count = new Map(); for (const { s } of rooms) for (const id of s.walls) count.set(id, (count.get(id) || 0) + 1);
    const outsideDoor = lv.openings.some((o) => M.isDoor(o) && count.get(o.wall) === 1);
    if (!outsideDoor) push('tip', 'There is no door to the outside yet. Add a front door on an outside wall.', null);
  }
  // furniture outside every room (cars, trees and garden things are fine outside)
  for (const it of lv.items) { const d = def(it.type); if (!d || d.cat === 'outdoor' || d.cat === 'structure') continue; if (!rooms.some(({ s }) => G.inPoly([it.x, it.y], s.inner))) push('tip', `The ${nm(it)} is outside the rooms.`, [it.x, it.y], [it.id]); }
  return out;
}

/* ------------------------------------------------------- plans from words */
const NUMW = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const WORD = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
const N = '(\\d+(?:[.,]5)?|a|an|one|two|three|four|five|six|seven|eight)';
const numOf = (v) => (v == null ? 0 : /^\d/.test(v) ? parseFloat(v.replace(',', '.')) : NUMW[v] ?? 1);
/**
 * Reads a description ("3 bedroom house with an office and a double garage", "café for 30 people") into a
 * list of rooms with sizes. Returns { title, rooms, total? } or { template } or null when it isn't a plan.
 */
export function parseDescription(text) {
  const t = ' ' + String(text || '').toLowerCase().replace(/[-_/]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const grab = (re) => { const m = re.exec(t); return m ? numOf(m[1]) : 0; };
  const has = (re) => re.test(t);
  let total = 0, m;
  if ((m = /(\d+(?:[.,]\d+)?)\s*(?:m2|m²|sqm|sq m|square met(?:er|re)s?)/.exec(t))) total = parseFloat(m[1].replace(',', '.'));
  else if ((m = /(\d[\d,]*)\s*(?:sq\.? ?ft|sqft|square f(?:ee|oo)t|sf)\b/.exec(t))) total = parseFloat(m[1].replace(/,/g, '')) * 0.0929;
  const homeWords = /bed ?room|apartment|house|home|flat|cottage|cabin|bungalow|villa|condo/;
  const finish = (title, rooms) => { if (total > 10) { const sum = rooms.reduce((s, r) => s + r.area, 0); const k = (total * 0.86) / sum; for (const r of rooms) r.area = Math.round(r.area * k * 10) / 10; } return { title, rooms, ...(total ? { total } : {}) }; };
  // places of work
  if (has(/caf[eé]|coffee shop|restaurant|bistro|\bbar\b|bakery|diner/) && !has(homeWords)) {
    const seats = grab(new RegExp(N + '\\s*(?:people|persons|guests|seats|covers|diners)')) || 30; const resto = has(/restaurant|bistro|diner/);
    return finish(resto ? 'Restaurant' : 'Café', [{ name: 'Seating area', kind: 'seating', area: Math.max(30, seats * 1.5) }, { name: 'Kitchen', kind: 'kitchen', area: resto ? 22 : 12 }, { name: 'Storage', kind: 'storage', area: 5 }, { name: 'Toilet', kind: 'wc', area: 3 }, ...(seats > 30 ? [{ name: 'Toilet 2', kind: 'wc', area: 3 }] : []), { name: 'Office', kind: 'office', area: 6 }]);
  }
  if (has(/\b(office|offices|workspace|cowork\w*|agency|startup)\b/) && !has(homeWords)) {
    const people = grab(new RegExp(N + '\\s*(?:people|persons|staff|employees|desks|workers|seats|person)')) || 8;
    return finish(`Office for ${people}`, [{ name: 'Open office', kind: 'workspace', area: Math.max(24, people * 6.5) }, ...(people >= 4 ? [{ name: 'Meeting room', kind: 'meeting', area: people > 14 ? 20 : 14 }] : []), { name: 'Kitchen', kind: 'kitchen', area: people > 12 ? 12 : 8 }, { name: 'Toilet', kind: 'wc', area: 3 }, ...(people > 10 ? [{ name: 'Toilet 2', kind: 'wc', area: 3 }] : []), { name: 'Storage', kind: 'storage', area: 4 }, ...(people > 12 ? [{ name: 'Office', kind: 'office', area: 10 }] : [])]);
  }
  if (has(/\b(shop|store|boutique|retail|showroom)\b/) && !has(homeWords)) {
    return finish('Shop', [{ name: 'Shop floor', kind: 'seating', area: 45 }, { name: 'Storage', kind: 'storage', area: 10 }, { name: 'Office', kind: 'office', area: 7 }, { name: 'Toilet', kind: 'wc', area: 3 }]);
  }
  // homes
  let beds = grab(new RegExp(N + '\\s*(?:bed ?rooms?|beds?|br|bd|bdrm)\\b'));
  if (!beds && has(/studio|bedsit|one room|single room/)) return { template: 'studio', title: 'Studio apartment' };
  if (!beds && !has(homeWords)) return null;
  beds = clamp(Math.round(beds || 2), 1, 8);
  const rooms = []; const open = !has(/separate kitchen|closed kitchen|kitchen separate|own kitchen/);
  if (open) rooms.push({ name: has(/dining/) ? 'Living, dining and kitchen' : 'Living room and kitchen', kind: 'open', area: 24 + beds * 3 });
  else { rooms.push({ name: 'Living room', kind: 'living', area: 17 + beds * 2 }); rooms.push({ name: 'Kitchen', kind: 'kitchen', area: 9 + beds }); }
  if (!open && (has(/dining/) || beds >= 3)) rooms.push({ name: 'Dining room', kind: 'dining', area: 11 });
  for (let i = 0; i < beds; i++) rooms.push({ name: beds === 1 ? 'Bedroom' : i === 0 ? 'Main bedroom' : `Bedroom ${i + 1}`, kind: 'bedroom', area: i === 0 ? 14 : 11 });
  let baths = grab(new RegExp(N + '\\s*(?:bath ?rooms?|baths?|ba)\\b')) || (beds >= 3 ? 2 : 1); const half = baths % 1 ? 1 : 0; baths = clamp(Math.floor(baths) || 1, 1, 5);
  for (let i = 0; i < baths; i++) rooms.push({ name: i ? `Bathroom ${i + 1}` : 'Bathroom', kind: 'bathroom', area: i ? 4.5 : 6 });
  if (half || has(/\b(wc|toilet|powder room|half bath|guest toilet)\b/)) rooms.push({ name: 'Toilet', kind: 'wc', area: 2.6 });
  const offices = grab(new RegExp(N + '\\s*(?:home )?(?:offices?|stud(?:y|ies))\\b')) || (has(/office|study|work from home|\bwfh\b/) ? 1 : 0);
  for (let i = 0; i < Math.min(offices, 3); i++) rooms.push({ name: offices > 1 ? `Office ${i + 1}` : 'Office', kind: 'office', area: 9 });
  if (has(/kids?\b|child|nursery|play ?room/)) rooms.push({ name: has(/nursery|baby/) ? 'Nursery' : 'Kids room', kind: 'kids', area: 10 });
  if (has(/laundry|utility/) || beds >= 3) rooms.push({ name: 'Laundry', kind: 'laundry', area: 4.5 });
  if (has(/storage|store ?room|pantry|walk ?in/)) rooms.push({ name: has(/walk ?in/) ? 'Walk-in closet' : 'Storage', kind: 'storage', area: 3.5 });
  if (has(/garage|car ?port/)) rooms.push({ name: 'Garage', kind: 'garage', area: has(/double|two car|2 car|two cars|2 cars/) ? 36 : 20 });
  const what = has(/house|home|cottage|cabin|bungalow|villa/) ? (has(/cottage/) ? 'cottage' : has(/cabin/) ? 'cabin' : has(/bungalow/) ? 'bungalow' : 'house') : has(/apartment|flat|condo/) ? 'apartment' : 'home';
  return finish(`${WORD[beds] || beds}-bedroom ${what}`, rooms);
}

/** The question for an AI model: turn the request into a list of rooms (it does not draw; the planner does). */
export function programPrompt(text) {
  return `Plan the rooms for this floor plan request: "${String(text).slice(0, 600)}".
Reply with only JSON in a \`\`\`json block, like {"title": "Three-bedroom house", "rooms": [{"name": "Living room and kitchen", "kind": "open", "area": 34}, {"name": "Main bedroom", "kind": "bedroom", "area": 14}]}.
kind is one of: ${Object.keys(KINDS).filter((k) => k !== 'hall').join(', ')}. area is in square metres, realistic for the use. Use 2 to 16 rooms. Leave out halls and corridors (they are added). Keep names short and plain.`;
}
/** Reads the model's answer (JSON, perhaps in a code block). Returns { title, rooms } or null. */
export function readProgram(answer) {
  const s = String(answer || ''); const m = /```(?:json)?\s*([\s\S]*?)```/i.exec(s); const body = m ? m[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1);
  let j = null; try { j = JSON.parse(body); } catch { return null; }
  const list = Array.isArray(j) ? j : Array.isArray(j?.rooms) ? j.rooms : null; if (!list) return null;
  const rooms = list.slice(0, 20).map((r) => { const kind = KINDS[r?.kind] ? r.kind : kindOf(r?.name); return kind && kind !== 'hall' ? { name: String(r.name || KINDS[kind].name).replace(/[<>]/g, '').slice(0, 40), kind, area: clamp(Number(r.area) || KINDS[kind].area, 1.5, 300) } : null; }).filter(Boolean);
  return rooms.length ? { title: String(j.title || 'New plan').replace(/[<>]/g, '').slice(0, 60), rooms } : null;
}

/**
 * Lays out rooms as a plan: rooms for the day along one side, bedrooms and bathrooms along the other, a hall
 * between them with a door to every room, windows on the outside walls and furniture in every room.
 * Returns a new plan (in the given units), or null.
 */
export function layoutProgram(prog, { units, furnish = true, amount = 'balanced' } = {}) {
  let list = (prog?.rooms || []).map((r) => { const kind = KINDS[r.kind] ? r.kind : kindOf(r.name) || 'bedroom'; return { name: String(r.name || KINDS[kind].name).slice(0, 40), kind, area: clamp(Number(r.area) || KINDS[kind].area, 1.5, 300) }; }).filter((r) => r.kind !== 'hall').slice(0, 20);
  if (!list.length) return null;
  const seen = new Map(); for (const r of list) { const n = (seen.get(r.name) || 0) + 1; seen.set(r.name, n); if (n > 1) r.name = `${r.name} ${n}`; }
  const plan = M.newPlan(prog.title || 'New plan', units ? { units } : {}); const lv = M.levelOf(plan); let nid = 0; const mkId = () => `w${++nid}`;
  let day = list.filter((r) => KINDS[r.kind].zone === 'day'), night = list.filter((r) => KINDS[r.kind].zone !== 'day');
  if (!day.length) { night.sort((a, b) => b.area - a.area); day = [night.shift()]; }
  const DAY = ['garage', 'kitchen', 'dining', 'workspace', 'seating', 'open', 'studio', 'living'];
  day.sort((a, b) => (DAY.indexOf(a.kind) + 1 || 99) - (DAY.indexOf(b.kind) + 1 || 99));
  const isBig = (r) => ['bedroom', 'kids', 'office', 'meeting'].includes(r.kind);
  const big = night.filter(isBig).sort((a, b) => b.area - a.area), small = night.filter((r) => !isBig(r)); night = [];
  while (big.length || small.length) { if (big.length) night.push(big.shift()); if (small.length) night.push(small.shift()); }
  const corridor = day.length && night.length ? 130 : 0;
  const A = day.reduce((s, r) => s + r.area, 0) * 1e4, B = night.reduce((s, r) => s + r.area, 0) * 1e4;
  const minW = (rs) => rs.reduce((s, r) => s + (KINDS[r.kind].min || 150), 0);
  let W = Math.sqrt((A + B) * 1.7); if (A) W = Math.min(W, A / 330); if (B) W = Math.min(W, B / 300);
  W = r5(clamp(Math.max(W, minW(day), minW(night), 420), 420, 3200));
  const dA = A ? r5(Math.max(day.some((r) => r.kind === 'garage') ? 570 : 340, A / W)) : 0, dB = B ? r5(Math.max(300, B / W)) : 0; const yC = dA, yB = dA + corridor, H = yB + dB;
  const row = (rooms, y0, y1) => { const d = y1 - y0; const want = rooms.map((r) => Math.max(KINDS[r.kind].min || 150, (r.area * 1e4) / d)); const sum = want.reduce((a, b) => a + b, 0); let x = 0; return rooms.map((r, i) => { const x1 = i === rooms.length - 1 ? W : r5(x + (want[i] * W) / sum); const c = { r, x0: x, x1, y0, y1 }; x = x1; return c; }); };
  const cells = [...(day.length ? row(day, 0, dA) : []), ...(night.length ? row(night, yB, H) : [])];
  const T = plan.extT, t = plan.wallT;
  G.addLoop(lv, [[0, 0], [W, 0], [W, H], [0, H]], { t: T, ext: true }, { mkId });
  for (const c of cells) G.addLoop(lv, [[c.x0, c.y0], [c.x1, c.y0], [c.x1, c.y1], [c.x0, c.y1]], { t }, { mkId });
  if (corridor) G.addLoop(lv, [[0, yC], [W, yC], [W, yB], [0, yB]], { t }, { mkId });
  G.normalize(lv, { mkId });
  // doors: every room opens onto the hall (or onto the room next to it)
  const units0 = plan.units; const open = (p, kind, o) => M.openingAt(lv, p, kind, units0, o);
  const wide = (k) => ['open', 'living', 'dining', 'seating', 'workspace', 'studio'].includes(k);
  const doorW = (k) => (['bathroom', 'wc', 'laundry', 'storage'].includes(k) ? 75 : 80);
  for (const c of cells) {
    if (!corridor) break; // with no hall (no bedrooms), the day rooms open into each other below
    const k = c.r.kind, wdt = c.x1 - c.x0, mid = [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2]; const isDay = c.y0 === 0; const edgeY = isDay ? c.y1 : c.y0;
    if (isDay && wide(k)) { const ow = Math.min(140, r10(wdt - 80)); if (ow >= 80) open([mid[0], edgeY], 'opening', { w: ow }); else open([mid[0], edgeY], 'door', { into: mid }); continue; }
    const w0 = doorW(k); const x = wdt >= w0 + 60 ? c.x0 + t / 2 + 15 + w0 / 2 : mid[0];
    open([x, edgeY], 'door', { w: w0, into: mid });
  }
  if (!corridor && day.length > 1) for (let i = 0; i + 1 < day.length; i++) { const c = cells[i]; open([c.x1, c.y1 / 2], wide(c.r.kind) && wide(cells[i + 1].r.kind) ? 'opening' : 'door', { w: 90, into: [(c.x0 + c.x1) / 2, c.y1 / 2] }); }
  // the front door, and a big door for a garage
  if (corridor) open([0, yC + corridor / 2], 'door', { w: 90, into: [100, yC + corridor / 2] });
  else { const c = cells[0]; open([0, (c.y0 + c.y1) / 2], 'door', { w: 90, into: [(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2] }); }
  for (const c of cells) if (c.r.kind === 'garage' && c.y0 === 0) open([(c.x0 + c.x1) / 2, 0], 'garage', { w: Math.min(c.r.area >= 30 ? 480 : 250, r10(c.x1 - c.x0 - 80)) });
  // windows on the outside walls
  for (const c of cells) {
    const k = c.r.kind, K = KINDS[k]; if (k === 'garage' || k === 'storage') continue;
    const wet = ['bathroom', 'wc', 'laundry'].includes(k);
    const sides = [];
    if (c.y0 === 0) sides.push({ a: [c.x0, 0], b: [c.x1, 0] }); if (c.y1 === H) sides.push({ a: [c.x0, H], b: [c.x1, H] });
    if (K.habitable && (sides.length === 0 || c.x1 - c.x0 < 340)) { if (c.x0 === 0 && !(corridor === 0 && c === cells[0])) sides.push({ a: [0, c.y0], b: [0, c.y1] }); if (c.x1 === W) sides.push({ a: [W, c.y0], b: [W, c.y1] }); }
    for (const sd of sides.slice(0, wet ? 1 : 2)) {
      const L = G.dist(sd.a, sd.b) - T; if (L < 90) continue;
      if (wet) { open(G.lerp(sd.a, sd.b, 0.5), 'window', { w: 60, h: 60, sill: 150 }); continue; }
      const n = L >= 560 ? 2 : 1; const ww = clamp(r10(L * (n === 2 ? 0.27 : 0.42)), 80, 200);
      for (let i = 0; i < n; i++) open(G.lerp(sd.a, sd.b, (i + 0.5) / n), ww >= 170 && ['open', 'living', 'seating', 'studio'].includes(k) ? 'wide' : 'window', { w: ww });
    }
  }
  G.clampOpenings(lv);
  const shapes = M.syncRooms(lv);
  const named = (p, name, kind) => { const r = lv.rooms.find((x) => { const s = shapes.get(x.id); return s && G.inPoly(p, s.inner); }); if (r) { r.name = name; r.floor = KINDS[kind]?.floor || 'wood'; r.kind = kind; } return r; };
  const made = cells.map((c) => named([(c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2], c.r.name, c.r.kind)).filter(Boolean);
  if (corridor) { const hr = named([60, yC + corridor / 2], 'Hall', 'hall'); if (hr) made.push(hr); }
  if (furnish) for (const r of made) for (const s of furnishRoom(lv, r.id, shapes, { kind: r.kind, amount })) lv.items.push({ id: M.uid('it'), ...s });
  for (const r of lv.rooms) delete r.kind;
  return plan;
}

/* --------------------------------------------------------------- words */
/** A plain description of a floor: rooms with sizes, doors, windows and furniture. */
export function describePlan(plan, lv, shapes) {
  const u = plan.units; const rows = [];
  let total = 0;
  for (const r of lv.rooms) {
    const s = shapes.get(r.id); if (!s) continue; total += s.area; const box = M.roomBox(s);
    rows.push({ r, s, line: `${r.name || 'Unnamed room'}: ${fmtArea(s.area, u)}${box ? ` (${fmtLen(box.w, u)} × ${fmtLen(box.d, u)})` : ''}` });
  }
  rows.sort((a, b) => b.s.area - a.s.area);
  const doors = lv.openings.filter((o) => M.isDoor(o)).length, windows = lv.openings.length - doors;
  const head = `${plan.title}${plan.levels.length > 1 ? `, ${lv.name}` : ''}: ${rows.length} ${rows.length === 1 ? 'room' : 'rooms'}, ${fmtArea(total, u)} of floor.`;
  return [head, ...rows.map((x) => `• ${x.line}`), `${doors} ${doors === 1 ? 'door' : 'doors'}, ${windows} ${windows === 1 ? 'window' : 'windows'}, ${lv.items.length} ${lv.items.length === 1 ? 'piece' : 'pieces'} of furniture and fittings.`].join('\n');
}
/** What the AI assistant is told about the open plan (ids let its tools point at things). */
export function contextOf(plan, lv, sel, shapes) {
  if (!plan || !lv) return 'No floor plan is open.';
  const u = plan.units; const parts = [`Open floor plan “${plan.title}” in ${u} units (tools take centimetres). Floor “${lv.name}”${plan.levels.length > 1 ? ` (${plan.li + 1} of ${plan.levels.length})` : ''}.`];
  const rooms = lv.rooms.map((r) => { const s = shapes.get(r.id); if (!s) return null; const b = M.roomBox(s); const bb = G.bounds(s.inner); return `${r.id} “${r.name || 'unnamed'}” ${fmtArea(s.area, u)}${b ? `, ${Math.round(b.w)}×${Math.round(b.d)} cm inside` : ''}, x ${Math.round(bb.x0)}–${Math.round(bb.x1)}, y ${Math.round(bb.y0)}–${Math.round(bb.y1)}`; }).filter(Boolean);
  parts.push(rooms.length ? `Rooms: ${rooms.slice(0, 30).join('; ')}.` : 'No rooms yet.');
  const counts = {}; for (const it of lv.items) counts[it.type] = (counts[it.type] || 0) + 1;
  if (lv.items.length) parts.push(`Furniture (${lv.items.length}): ${Object.entries(counts).slice(0, 30).map(([k, n]) => `${ITEMS[k]?.name || k}${n > 1 ? ` ×${n}` : ''}`).join(', ')}.`);
  const doors = lv.openings.filter((o) => M.isDoor(o)).length; parts.push(`${lv.walls.length} walls, ${doors} doors, ${lv.openings.length - doors} windows.`);
  const picked = [...(sel || [])].slice(0, 10).map((id) => { const f = M.findAny(lv, id); if (!f) return null; const o = f.obj; if (f.kind === 'item') return `item ${o.id} ${itemName(o)} at (${Math.round(o.x)}, ${Math.round(o.y)}), ${Math.round(o.w)}×${Math.round(o.d)} cm, turned ${Math.round(o.rot || 0)}°`; if (f.kind === 'room') return `room ${o.id} “${o.name || 'unnamed'}”`; if (f.kind === 'wall') return `wall ${o.id} ${Math.round(G.wallLen(o))} cm long`; if (f.kind === 'opening') return `${M.OPENINGS[o.kind]?.name.toLowerCase() || 'opening'} ${o.id} ${Math.round(o.w)} cm wide`; return `${f.kind} ${o.id}`; }).filter(Boolean);
  if (picked.length) parts.push(`Selected: ${picked.join('; ')}.`);
  return parts.join(' ');
}
