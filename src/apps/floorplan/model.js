// Enterprise Floor Plan: the data. A plan has levels (floors of a building); a level has walls, doors and
// windows (openings, which sit in a wall), rooms (found from the walls; the level keeps their names and
// finishes), furniture and fixtures (items), text labels and measurement lines. Lengths are centimetres.
// Pure module (no DOM).
import * as G from './geom.js';
import { defaultUnits, CM_PER_IN, CM_PER_FT } from './units.js';

export const uid = (p = 'x') => p + Math.random().toString(36).slice(2, 10);
export const VERSION = 1;

/** Default sizes, in the units people build with: metric round numbers, or feet and inches. */
export function defaults(units) {
  return units === 'imperial'
    ? { wallT: Math.round(4.5 * CM_PER_IN * 100) / 100, extT: Math.round(8 * CM_PER_IN * 100) / 100, wallH: 8 * CM_PER_FT }
    : { wallT: 12, extT: 25, wallH: 260 };
}

export function newLevel(name = 'Ground floor', p = {}) {
  return { id: uid('lv'), name, elev: 0, h: 260, walls: [], openings: [], rooms: [], items: [], labels: [], dims: [], ...p };
}
export function newPlan(title = 'Untitled plan', p = {}) {
  const t = Date.now(); const units = p.units || defaultUnits(); const d = defaults(units);
  return { id: uid('fp'), v: VERSION, title, created: t, updated: t, units, wallT: d.wallT, extT: d.extT, li: 0, levels: [newLevel('Ground floor', { h: d.wallH })], show: { dims: true, items: true, labels: true, grid: true, area: true }, ...p };
}

/* ------------------------------------------------------------------ openings */
export const OPENINGS = {
  door: { name: 'Door', icon: 'door-open', w: 80, h: 205, sill: 0, imperial: [32, 80] },
  double: { name: 'Double door', icon: 'door-open', w: 140, h: 205, sill: 0, imperial: [60, 80] },
  sliding: { name: 'Sliding door', icon: 'door-closed', w: 160, h: 205, sill: 0, imperial: [72, 80] },
  french: { name: 'Glass doors', icon: 'door-open', w: 140, h: 210, sill: 0, imperial: [60, 82] },
  opening: { name: 'Doorway (no door)', icon: 'square-dashed', w: 90, h: 210, sill: 0, imperial: [36, 82] },
  garage: { name: 'Garage door', icon: 'garage-door', w: 250, h: 210, sill: 0, imperial: [96, 84] },
  window: { name: 'Window', icon: 'window-frame', w: 120, h: 120, sill: 90, imperial: [48, 48, 36] },
  wide: { name: 'Picture window', icon: 'window-wide', w: 200, h: 150, sill: 60, imperial: [72, 60, 24] },
  tall: { name: 'Tall window', icon: 'window-tall', w: 80, h: 200, sill: 20, imperial: [30, 78, 8] },
};
export const isDoor = (o) => o && o.kind !== 'window' && o.kind !== 'wide' && o.kind !== 'tall';
export function newOpening(kind, wallId, at, units = 'metric', p = {}) {
  const k = OPENINGS[kind] || OPENINGS.door;
  const [w, h, sill] = units === 'imperial' && k.imperial ? k.imperial.map((x) => Math.round(x * CM_PER_IN * 100) / 100) : [k.w, k.h, k.sill];
  return { id: uid('op'), kind: OPENINGS[kind] ? kind : 'door', wall: wallId, at, w, h, sill: sill ?? k.sill, hinge: 'start', flip: false, ...p };
}

/**
 * Adds a door or window to the wall at point p (the nearest wall within its thickness). `into` is a point on the
 * side a door should open toward. Returns the opening, or null when no wall is there.
 */
export function openingAt(lv, p, kind, units = 'metric', o = {}) {
  let best = null;
  for (const w of lv.walls) { const pr = G.project(p, w.a, w.b); if (pr.d <= Math.max(w.t, 6) && (!best || pr.d < best.pr.d)) best = { w, pr }; }
  if (!best) return null;
  const { w } = best; const L = G.wallLen(w); const op = newOpening(kind, w.id, 0, units, o.w ? { w: Math.min(o.w, L - 2) } : {});
  op.at = G.round2(Math.min(Math.max(best.pr.t * L, op.w / 2 + 1), L - op.w / 2 - 1));
  if (o.into) op.flip = G.dot(G.sub(o.into, p), G.perp(G.wallDir(w))) < 0;
  if (o.hinge) op.hinge = o.hinge; if (o.h) op.h = o.h; if (o.sill != null) op.sill = o.sill;
  lv.openings.push(op); return op;
}

/* ---------------------------------------------------------------- levels */
export const levelOf = (plan) => plan.levels[plan.li] || plan.levels[0];
export const wallById = (lv, id) => lv.walls.find((w) => w.id === id) || null;
export const openingById = (lv, id) => lv.openings.find((o) => o.id === id) || null;
export const itemById = (lv, id) => lv.items.find((x) => x.id === id) || null;
export const roomById = (lv, id) => lv.rooms.find((r) => r.id === id) || null;
export const labelById = (lv, id) => lv.labels.find((x) => x.id === id) || null;
export const dimById = (lv, id) => lv.dims.find((x) => x.id === id) || null;
/** Whatever has this id on the level, with its kind: { kind: 'wall'|'opening'|'item'|'room'|'label'|'dim', obj }. */
export function findAny(lv, id) {
  for (const [kind, list] of [['item', lv.items], ['opening', lv.openings], ['wall', lv.walls], ['label', lv.labels], ['dim', lv.dims], ['room', lv.rooms]]) { const o = list.find((x) => x.id === id); if (o) return { kind, obj: o }; }
  return null;
}
export const wallHeight = (lv, w) => w.h ?? lv.h;

/** Fills in anything missing (older plans, plans written by an AI) and drops what can't be used. */
export function normalizePlan(p) {
  if (!p || typeof p !== 'object') p = newPlan();
  p.v ||= VERSION; p.title ||= 'Untitled plan'; p.units = p.units === 'imperial' ? 'imperial' : 'metric';
  const d = defaults(p.units); p.wallT = +p.wallT > 0 ? +p.wallT : d.wallT; p.extT = +p.extT > 0 ? +p.extT : d.extT;
  p.show = { dims: true, items: true, labels: true, grid: true, area: true, ...(p.show || {}) };
  if (!Array.isArray(p.levels) || !p.levels.length) p.levels = [newLevel('Ground floor', { h: d.wallH })];
  const pt = (v) => (Array.isArray(v) && Number.isFinite(+v[0]) && Number.isFinite(+v[1]) ? [+v[0], +v[1]] : null);
  for (const lv of p.levels) {
    lv.id ||= uid('lv'); lv.name ||= 'Floor'; lv.elev = +lv.elev || 0; lv.h = +lv.h > 0 ? +lv.h : d.wallH;
    lv.walls = (lv.walls || []).map((w) => ({ ...w, id: w.id || uid('w'), a: pt(w.a), b: pt(w.b), t: +w.t > 0 ? +w.t : p.wallT })).filter((w) => w.a && w.b);
    lv.openings = (lv.openings || []).filter((o) => o && o.wall).map((o) => ({ ...newOpening(o.kind, o.wall, +o.at || 0, p.units), ...o, at: +o.at || 0, w: +o.w > 0 ? +o.w : 80 }));
    lv.rooms = (lv.rooms || []).map((r) => ({ ...r, id: r.id || uid('rm'), name: r.name || '', at: pt(r.at) || [0, 0] }));
    lv.items = (lv.items || []).map((x) => ({ ...x, id: x.id || uid('it'), x: +x.x || 0, y: +x.y || 0, w: +x.w > 0 ? +x.w : 50, d: +x.d > 0 ? +x.d : 50, h: +x.h > 0 ? +x.h : 50, rot: +x.rot || 0 }));
    lv.labels = (lv.labels || []).map((x) => ({ ...x, id: x.id || uid('lb'), x: +x.x || 0, y: +x.y || 0, text: String(x.text ?? '') }));
    lv.dims = (lv.dims || []).map((x) => ({ ...x, id: x.id || uid('dm'), a: pt(x.a), b: pt(x.b), off: +x.off || 0 })).filter((x) => x.a && x.b);
    G.clampOpenings(lv);
  }
  p.li = Math.max(0, Math.min(p.levels.length - 1, +p.li || 0));
  return p;
}

/* ------------------------------------------------------------------ rooms */
/**
 * Matches the rooms found from the walls with the level's room records (each record keeps a name, a floor
 * and a point inside the room). New areas get a record; records whose area is gone are dropped.
 * Returns a Map of room id → the room's shape { poly, inner, holes, area }.
 */
export function syncRooms(lv) {
  const faces = G.findRooms(lv.walls); const used = new Set(); const out = []; const shapes = new Map();
  // smaller rooms first, so a record sitting in a small room is not taken by a room drawn around it
  const order = faces.map((f, i) => i).sort((a, b) => Math.abs(G.polyArea(faces[a].poly)) - Math.abs(G.polyArea(faces[b].poly)));
  for (const i of order) {
    const f = faces[i];
    const inside = (p) => G.inPoly(p, f.poly) && !f.holes.some((h) => G.inPoly(p, h));
    const cands = lv.rooms.filter((r) => !used.has(r) && inside(r.at));
    let r = cands.find((x) => x.name) || cands[0];
    if (!r) r = { id: uid('rm'), name: '', at: G.rp(G.labelPoint(f.inner, f.holes)) };
    else if (!G.inPoly(r.at, f.inner) || G.edgeDist(r.at, f.inner, f.holes) < 20) r.at = G.rp(G.labelPoint(f.inner, f.holes));
    used.add(r); out.push(r); shapes.set(r.id, f);
  }
  lv.rooms = out;
  return shapes;
}
/** Shapes of the rooms without changing the level (for drawing while something is being dragged). */
export function roomShapes(lv) {
  const faces = G.findRooms(lv.walls); const shapes = new Map(); const used = new Set();
  const order = faces.map((f, i) => i).sort((a, b) => Math.abs(G.polyArea(faces[a].poly)) - Math.abs(G.polyArea(faces[b].poly)));
  for (const i of order) {
    const f = faces[i]; const r = lv.rooms.find((x) => !used.has(x) && G.inPoly(x.at, f.poly) && !f.holes.some((h) => G.inPoly(x.at, h)));
    if (r) { used.add(r); shapes.set(r.id, f); } else shapes.set('~' + i, f);
  }
  return shapes;
}

/** A name for a room nobody named yet, from what is in it (a bed makes a bedroom). */
export function guessRoomName(lv, shape, catalog) {
  if (!shape) return 'Room';
  const inside = lv.items.filter((x) => G.inPoly([x.x, x.y], shape.inner));
  const has = (re) => inside.some((x) => re.test(x.type) || re.test(catalog?.[x.type]?.room || ''));
  if (has(/toilet|bathtub|shower/)) return inside.some((x) => /bathtub|shower/.test(x.type)) ? 'Bathroom' : 'Toilet';
  if (has(/^(stove|fridge|sink-cab|counter|kitchen)/)) return 'Kitchen';
  if (has(/^(bed|bunk|crib)/)) return inside.some((x) => /crib|bunk/.test(x.type)) ? 'Kids room' : 'Bedroom';
  if (has(/^(sofa|loveseat|tv)/)) return 'Living room';
  if (has(/^dining|table-round/)) return 'Dining room';
  if (has(/^(desk|office)/)) return 'Office';
  if (has(/^(car|bike)/)) return 'Garage';
  if (has(/^(washer|dryer)/)) return 'Laundry';
  if (has(/stairs/)) return 'Hall';
  return shape.area < 3.5e4 ? 'Storage' : 'Room';
}

/** Size of a room's floor that reads well on a label: the box around it, when the room is a rectangle. */
export function roomBox(shape) {
  if (!shape || shape.inner.length !== 4) return null;
  const p = shape.inner; const e1 = G.dist(p[0], p[1]), e2 = G.dist(p[1], p[2]);
  const right = Math.abs(G.dot(G.norm(G.sub(p[1], p[0])) || [1, 0], G.norm(G.sub(p[2], p[1])) || [0, 1])) < 0.01;
  return right ? { w: e1, d: e2 } : null;
}

/* -------------------------------------------------------- measurements */
/** Total floor area of a level, and of each room. */
export function areas(lv, shapes = syncRoomsCopy(lv)) {
  let total = 0; const rooms = [];
  for (const r of lv.rooms) { const s = shapes.get(r.id); if (!s) continue; total += s.area; rooms.push({ id: r.id, name: r.name, area: s.area }); }
  return { total, rooms };
}
const syncRoomsCopy = (lv) => roomShapes(lv);

/** The middle of a selection's things (for pasting, zooming and turning them). */
export function bboxOf(lv, ids) {
  const pts = [];
  for (const id of ids) {
    const f = findAny(lv, id); if (!f) continue; const o = f.obj;
    if (f.kind === 'wall') pts.push(o.a, o.b);
    else if (f.kind === 'item') pts.push(...G.boxCorners(o.x, o.y, o.w, o.d, o.rot));
    else if (f.kind === 'opening') { const w = wallById(lv, o.wall); if (w) pts.push(G.wallAt(w, o.at - o.w / 2), G.wallAt(w, o.at + o.w / 2)); }
    else if (f.kind === 'label') pts.push([o.x, o.y]);
    else if (f.kind === 'dim') pts.push(o.a, o.b);
    else if (f.kind === 'room') pts.push(o.at);
  }
  return pts.length ? G.bounds(pts) : null;
}
/** Everything on a level, for "fit to window". */
export function levelBounds(lv) {
  const pts = [];
  for (const w of lv.walls) pts.push(w.a, w.b);
  for (const x of lv.items) pts.push(...G.boxCorners(x.x, x.y, x.w, x.d, x.rot));
  for (const x of lv.labels) pts.push([x.x, x.y]);
  for (const x of lv.dims) pts.push(x.a, x.b);
  return pts.length ? G.bounds(pts) : null;
}

/** A deep copy with fresh ids (for "Make a copy" and pasting). */
export function clonePlan(p) {
  const c = structuredClone(p); c.id = uid('fp'); c.created = c.updated = Date.now(); c.title = `${p.title} (copy)`;
  for (const lv of c.levels) { lv.id = uid('lv'); for (const r of lv.rooms) r.id = uid('rm'); }
  return c;
}
