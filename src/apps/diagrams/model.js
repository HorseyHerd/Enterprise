// Enterprise Diagrams: the data. A diagram has pages; a page has nodes (shapes, text, containers) and connectors.
// Mind maps and org charts are trees: a node points to its parent, and the branches are drawn from that.
// Pure module (no DOM).
import { SHAPES, shapeOf, roleOf, isContainer, localPort, boundaryPoint } from './shapes.js';

export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const GRID = 10;
export const snap = (v, g = GRID) => Math.round(v / g) * g;

export function newPage(name = 'Page 1', p = {}) { return { id: uid(), name, items: [], conns: [], ...p }; }
export function newDoc(title = 'Untitled diagram', p = {}) {
  const t = Date.now();
  return { id: uid(), title, theme: 'clean', flow: 'TB', created: t, updated: t, pi: 0, pages: [newPage()], ...p };
}
export function newNode(shape = 'rect', p = {}) {
  const s = SHAPES[shape] || SHAPES.rect;
  return { id: uid(), kind: 'node', shape: s.id, x: 0, y: 0, w: s.w, h: s.h, text: '', ...p };
}
export function newConn(from, to, p = {}) {
  return { id: uid(), kind: 'conn', from: end(from), to: end(to), route: 'ortho', text: '', start: 'none', end: 'arrow', ...p };
}
/** A connector end: { id, side, t } for a node or { x, y } for a free point. */
export function end(v) {
  if (!v) return { x: 0, y: 0 };
  if (typeof v === 'string') return { id: v, side: 'auto' };
  if (v.id) return { id: v.id, side: v.side || 'auto', ...(v.t != null ? { t: v.t } : {}) };
  return { x: v.x || 0, y: v.y || 0 };
}

export function normalizeDoc(d) {
  if (!d || typeof d !== 'object') return newDoc();
  d.id = d.id || uid(); d.title = d.title || 'Untitled diagram'; d.theme = d.theme || 'clean'; d.flow = d.flow === 'LR' ? 'LR' : 'TB';
  for (const pg of d.pages || []) if (pg && pg.flow !== 'LR' && pg.flow !== 'TB') pg.flow = d.flow;
  if (!Array.isArray(d.pages) || !d.pages.length) d.pages = [newPage()];
  for (const pg of d.pages) {
    pg.id = pg.id || uid(); pg.name = pg.name || 'Page'; pg.items = (pg.items || []).filter((n) => n && n.id); pg.conns = (pg.conns || []).filter((c) => c && c.id);
    for (const n of pg.items) { n.kind = 'node'; if (!SHAPES[n.shape]) n.shape = 'rect'; n.w = Math.max(4, +n.w || 40); n.h = Math.max(4, +n.h || 30); n.x = +n.x || 0; n.y = +n.y || 0; n.text = String(n.text ?? ''); }
    const ids = new Set(pg.items.map((n) => n.id));
    for (const n of pg.items) if (n.parent && !ids.has(n.parent)) delete n.parent;
    for (const c of pg.conns) { c.kind = 'conn'; c.from = end(c.from); c.to = end(c.to); c.route = ['ortho', 'straight', 'curve'].includes(c.route) ? c.route : 'ortho'; c.text = String(c.text ?? ''); c.end = c.end ?? 'arrow'; c.start = c.start ?? 'none'; }
    pg.conns = pg.conns.filter((c) => (!c.from.id || ids.has(c.from.id)) && (!c.to.id || ids.has(c.to.id)));
  }
  d.pi = clamp(d.pi | 0, 0, d.pages.length - 1);
  return d;
}

/* ---------------- Finding things ---------------- */
export const nodeById = (pg, id) => pg.items.find((n) => n.id === id) || null;
export const connById = (pg, id) => pg.conns.find((c) => c.id === id) || null;
export const itemById = (pg, id) => nodeById(pg, id) || connById(pg, id);
export const bounds = (n) => ({ x: n.x, y: n.y, w: n.w, h: n.h });
export function unionBounds(list) {
  if (!list.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of list) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export const center = (n) => [n.x + n.w / 2, n.y + n.h / 2];
export const inside = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
export const overlaps = (a, b, m = 0) => a.x < b.x + b.w + m && b.x < a.x + a.w + m && a.y < b.y + b.h + m && b.y < a.y + a.h + m;
export const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
export const connsOf = (pg, id) => pg.conns.filter((c) => c.from.id === id || c.to.id === id);
export const outgoing = (pg, id) => pg.conns.filter((c) => c.from.id === id && c.to.id);
export const incoming = (pg, id) => pg.conns.filter((c) => c.to.id === id && c.from.id);

/* ---------------- Trees (mind maps, org charts) ---------------- */
export const kids = (pg, id) => pg.items.filter((n) => n.parent === id);
export function rootOf(pg, n) { let cur = n, guard = 0; while (cur?.parent && guard++ < 500) { const p = nodeById(pg, cur.parent); if (!p) break; cur = p; } return cur; }
export function depthOf(pg, n) { let d = 0, cur = n, guard = 0; while (cur?.parent && guard++ < 500) { cur = nodeById(pg, cur.parent); if (!cur) break; d++; } return d; }
export function subtree(pg, id, out = []) { out.push(id); for (const k of kids(pg, id)) subtree(pg, k.id, out); return out; }
export const isTree = (n) => !!n && (n.tree === 'mind' || n.tree === 'org');
/** The branch color of every mind map node: each top-level topic gets the next color, its topics share it. */
export function treeInfo(pg, branchTones) {
  const info = new Map(); const byParent = new Map();
  for (const n of pg.items) if (n.parent) { if (!byParent.has(n.parent)) byParent.set(n.parent, []); byParent.get(n.parent).push(n); }
  const walk = (n, depth, branch) => { info.set(n.id, { depth, branch }); for (const k of byParent.get(n.id) || []) walk(k, depth + 1, depth === 0 ? (k.tone || branchTones[(byParent.get(n.id).indexOf(k)) % branchTones.length]) : (k.tone || branch)); };
  for (const n of pg.items) if (isTree(n) && !n.parent) walk(n, 0, null);
  return info;
}
/** Can `id` become a child of `parentId` (not itself or its own descendant)? */
export function canAdopt(pg, id, parentId) { if (id === parentId) return false; return !subtree(pg, id).includes(parentId); }

/* ---------------- Containers ----------------
   A node belongs to the smallest container that holds it and is drawn below it. */
export function containedIn(pg, c) {
  if (!isContainer(c)) return [];
  const area = c.w * c.h; const out = [];
  for (const n of pg.items) { if (n === c || !contains(c, n)) continue; if (isContainer(n) && n.w * n.h >= area) continue; out.push(n); }
  return out;
}
/** The smallest container that holds a node (or null). */
export function containerOf(pg, n) {
  let best = null;
  for (const c of pg.items) if (c !== n && isContainer(c) && contains(c, n) && (!isContainer(n) || c.w * c.h > n.w * n.h) && (!best || c.w * c.h < best.w * best.h)) best = c;
  return best;
}

/* ---------------- Editing helpers ---------------- */
/** Copies of nodes and the connectors between them, with new ids. */
export function cloneItems(pg, ids, { dx = 0, dy = 0 } = {}) {
  const set = new Set(ids); const map = new Map(); const items = [], conns = [];
  for (const n of pg.items) if (set.has(n.id)) { const c = structuredClone(n); c.id = uid(); c.x += dx; c.y += dy; map.set(n.id, c.id); items.push(c); }
  for (const c of items) { if (c.parent) c.parent = map.get(c.parent) || null; if (!c.parent) delete c.parent; if (c.group) c.group = 'g' + c.group; }
  const groups = new Map(); for (const c of items) if (c.group) { if (!groups.has(c.group)) groups.set(c.group, uid()); c.group = groups.get(c.group); }
  for (const c of pg.conns) {
    const inSel = set.has(c.id) || (c.from.id && c.to.id && set.has(c.from.id) && set.has(c.to.id));
    if (!inSel) continue;
    if ((c.from.id && !map.has(c.from.id)) || (c.to.id && !map.has(c.to.id))) continue;
    const k = structuredClone(c); k.id = uid();
    if (k.from.id) k.from.id = map.get(k.from.id); else { k.from.x += dx; k.from.y += dy; }
    if (k.to.id) k.to.id = map.get(k.to.id); else { k.to.x += dx; k.to.y += dy; }
    if (k.pts) k.pts = k.pts.map((p) => ({ x: p.x + dx, y: p.y + dy }));
    conns.push(k);
  }
  return { items, conns, map };
}
/** Removes nodes (with their tree branches) and connectors; connectors left without an end are removed too. */
export function removeItems(pg, ids) {
  const gone = new Set();
  for (const id of ids) { const n = nodeById(pg, id); if (n) { if (isTree(n)) subtree(pg, id).forEach((x) => gone.add(x)); else gone.add(id); } else gone.add(id); }
  pg.items = pg.items.filter((n) => !gone.has(n.id));
  pg.conns = pg.conns.filter((c) => !gone.has(c.id) && !(c.from.id && gone.has(c.from.id)) && !(c.to.id && gone.has(c.to.id)));
  return gone;
}
export function moveNodes(pg, ids, dx, dy) {
  const set = new Set(ids);
  for (const n of pg.items) if (set.has(n.id)) { n.x += dx; n.y += dy; }
  for (const c of pg.conns) {
    // A free end moves when its connector is moved with the selection.
    const a = c.from.id ? set.has(c.from.id) : set.has(c.id), b = c.to.id ? set.has(c.to.id) : set.has(c.id);
    if (!c.from.id && a) { c.from.x += dx; c.from.y += dy; }
    if (!c.to.id && b) { c.to.x += dx; c.to.y += dy; }
    if (c.pts) { if (a && b) c.pts = c.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })); else if (a || b) delete c.pts; } // one end moved: find a new route
  }
}

/* ---------------- Text in tables (classes, database tables) ----------------
   The first line is the title; "---" starts a new section. */
export function tableParts(text) {
  const lines = String(text || '').split('\n');
  const title = lines.shift() ?? ''; const sections = [[]];
  let stereo = null; let t = title;
  if (/^«.*»$|^<<.*>>$/.test(title.trim()) && lines.length) { stereo = title.trim(); t = lines.shift(); }
  for (const l of lines) { if (/^\s*-{3,}\s*$/.test(l)) sections.push([]); else sections[sections.length - 1].push(l); }
  if (sections.length > 1 && !sections[0].length) sections.shift();
  return { title: t, stereo, sections };
}
export const TABLE_HEAD = 32, TABLE_ROW = 22;
export function tableHeight(text) { const p = tableParts(text); const rows = p.sections.reduce((s, x) => s + Math.max(1, x.length), 0); return TABLE_HEAD + (p.stereo ? 14 : 0) + rows * TABLE_ROW + p.sections.length * 6 + 4; }

/* ---------------- Attaching lines ---------------- */
export const NORMAL = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
export const SIDES = ['n', 'e', 's', 'w'];
/** A node's attachment point for a side, in page coordinates. */
export function portPoint(n, side, t, x) { const [px, py] = localPort(n, side, t, x); return [n.x + px, n.y + py]; }
/** The side of node a that faces b. */
export function facingSide(a, b) {
  const gapY = b.y - (a.y + a.h), gapX = b.x - (a.x + a.w), gapYu = a.y - (b.y + b.h), gapXl = a.x - (b.x + b.w);
  const best = [['s', gapY], ['e', gapX], ['n', gapYu], ['w', gapXl]].sort((p, q) => q[1] - p[1])[0];
  if (best[1] > 8) return best[0];
  const [ax, ay] = center(a), [bx, by] = center(b ?? a); const dx = (bx - ax) / Math.max(1, a.w + (b.w || 0)), dy = (by - ay) / Math.max(1, a.h + (b.h || 0));
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : (dy > 0 ? 's' : 'n');
}
export { shapeOf, roleOf, isContainer, boundaryPoint };

/* ---------------- Plain-text summary (for AI and accessibility) ---------------- */
export const label = (n) => (n?.text || '').replace(/\s+/g, ' ').trim() || (shapeOf(n).name.toLowerCase());
export function describeGraph(pg, { max = 200 } = {}) {
  const lines = [];
  const nodes = pg.items.slice(0, max);
  for (const n of nodes) lines.push(`- ${n.id}: ${shapeOf(n).name}${n.text ? ` "${label(n)}"` : ''}${n.parent ? ` (under ${n.parent})` : ''}`);
  for (const c of pg.conns.slice(0, max)) if (c.from.id && c.to.id) lines.push(`- ${c.from.id} -> ${c.to.id}${c.text ? ` [${c.text}]` : ''}`);
  return lines.join('\n');
}
