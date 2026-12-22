// Enterprise Diagrams: automatic layout. "Tidy up" arranges a flowchart in neat layers (top to bottom or left to
// right) with as few crossing lines as it can find; org charts and mind maps arrange themselves as they change.
// Pure module (no DOM).
import { kids, nodeById, isTree } from './model.js';
import { isContainer } from './shapes.js';

/* ---------------- Layers (flowcharts, processes, networks) ----------------
   nodes: [{id, w, h, x, y}], edges: [{from, to}]. Returns Map(id -> {x, y}), with the top-left at (0, 0). */
export function layered(nodes, edges, { dir = 'TB', gapMain = 64, gapCross = 44, cluster = null } = {}) {
  const H = dir === 'LR';
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const cross = (n) => (H ? n.h : n.w), main = (n) => (H ? n.w : n.h), crossPos = (n) => (H ? n.y + n.h / 2 : n.x + n.w / 2), mainPos = (n) => (H ? n.x : n.y);
  const E = []; const seen = new Set();
  for (const e of edges) { if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to) continue; const k = e.from + '>' + e.to; if (seen.has(k)) continue; seen.add(k); E.push({ from: e.from, to: e.to }); }
  // Separate pieces that aren't connected, and lay each out on its own.
  const adj = new Map(nodes.map((n) => [n.id, []])); for (const e of E) { adj.get(e.from).push(e.to); adj.get(e.to).push(e.from); }
  // Ties (shapes not placed yet all sit at 0,0) go by the order the shapes were given, so the first step comes first.
  const given = new Map(nodes.map((n, i) => [n.id, i]));
  const order = nodes.slice().sort((a, b) => mainPos(a) - mainPos(b) || given.get(a.id) - given.get(b.id));
  const compOf = new Map(); const comps = [];
  for (const n of order) {
    if (compOf.has(n.id)) continue; const list = []; const q = [n.id]; compOf.set(n.id, comps.length);
    while (q.length) { const id = q.shift(); list.push(id); for (const m of adj.get(id)) if (!compOf.has(m)) { compOf.set(m, comps.length); q.push(m); } }
    comps.push(list);
  }
  // Big pieces first, single shapes at the end in a row.
  const out = new Map(); let offset = 0;
  const singles = comps.filter((c) => c.length === 1), multi = comps.filter((c) => c.length > 1);
  for (const list of multi) {
    const res = component(list.map((id) => byId.get(id)), E.filter((e) => compOf.get(e.from) === compOf.get(list[0])), { H, cross, main, crossPos, mainPos, gapMain, gapCross, cluster, given });
    for (const [id, p] of res.pos) out.set(id, { c: p.c + offset, m: p.m });
    offset += res.extent + gapCross * 2;
  }
  if (singles.length) {
    let m = 0; if (out.size) for (const [id, p] of out) m = Math.max(m, p.m + main(byId.get(id)));
    const top = out.size ? m + gapMain : 0; let c = 0;
    for (const [id] of singles) { const n = byId.get(id); out.set(id, { c: c + cross(n) / 2, m: top }); c += cross(n) + gapCross; }
  }
  const res = new Map();
  for (const [id, p] of out) { const n = byId.get(id); res.set(id, H ? { x: p.m, y: p.c - n.h / 2 } : { x: p.c - n.w / 2, y: p.m }); }
  return res;
}

function component(nodes, E, { cross, main, crossPos, mainPos, gapMain, gapCross, cluster, given }) {
  const ids = nodes.map((n) => n.id); const byId = new Map(nodes.map((n) => [n.id, n]));
  const outs = new Map(ids.map((id) => [id, []])), ins = new Map(ids.map((id) => [id, []]));
  for (const e of E) { outs.get(e.from).push(e.to); ins.get(e.to).push(e.from); }
  // 1. Turn loops around (for layering only), starting from the shapes nothing points to.
  const sorted = ids.slice().sort((a, b) => mainPos(byId.get(a)) - mainPos(byId.get(b)) || given.get(a) - given.get(b));
  const starts = sorted.filter((id) => !ins.get(id).length); if (!starts.length) starts.push(sorted[0]);
  const state = new Map(); const dag = [];
  const dfs = (u) => { state.set(u, 1); for (const v of outs.get(u)) { if (state.get(v) === 1) dag.push([v, u]); else { dag.push([u, v]); if (!state.get(v)) dfs(v); } } state.set(u, 2); };
  for (const s of starts) if (!state.get(s)) dfs(s);
  for (const id of sorted) if (!state.get(id)) dfs(id);
  const dOut = new Map(ids.map((id) => [id, []])), dIn = new Map(ids.map((id) => [id, []]));
  const dk = new Set(); for (const [u, v] of dag) { const k = u + '>' + v; if (dk.has(k)) continue; dk.add(k); dOut.get(u).push(v); dIn.get(v).push(u); }
  // 2. Layers: the longest path from a start.
  const layer = new Map(); const indeg = new Map(ids.map((id) => [id, dIn.get(id).length])); const q = ids.filter((id) => !indeg.get(id)); const topo = [];
  while (q.length) { const u = q.shift(); topo.push(u); for (const v of dOut.get(u)) { indeg.set(v, indeg.get(v) - 1); if (!indeg.get(v)) q.push(v); } }
  for (const u of topo) layer.set(u, Math.max(0, ...dIn.get(u).map((p) => layer.get(p) + 1)));
  for (const u of topo.slice().reverse()) if (!dIn.get(u).length && dOut.get(u).length) { const m = Math.min(...dOut.get(u).map((v) => layer.get(v))) - 1; if (m > layer.get(u)) layer.set(u, m); }
  // 3. Long lines get invisible stops in the layers they pass, so they can be kept straight and out of the way.
  const size = new Map(ids.map((id) => [id, { c: cross(byId.get(id)), m: main(byId.get(id)) }]));
  const pos0 = new Map(ids.map((id) => [id, crossPos(byId.get(id))]));
  const lOut = new Map(ids.map((id) => [id, []])), lIn = new Map(ids.map((id) => [id, []]));
  let dn = 0;
  for (const u of ids) for (const v of dOut.get(u)) {
    let prev = u; const span = layer.get(v) - layer.get(u);
    for (let k = 1; k < span; k++) { const d = '~' + dn++; layer.set(d, layer.get(u) + k); size.set(d, { c: 10, m: 0 }); pos0.set(d, pos0.get(u) + (pos0.get(v) - pos0.get(u)) * k / span); lOut.set(d, []); lIn.set(d, []); lOut.get(prev).push(d); lIn.get(d).push(prev); prev = d; }
    lOut.get(prev).push(v); lIn.get(v).push(prev);
  }
  const L = Math.max(0, ...layer.values()) + 1; const layers = Array.from({ length: L }, () => []);
  for (const [id, l] of layer) layers[l].push(id);
  for (const ly of layers) ly.sort((a, b) => pos0.get(a) - pos0.get(b));
  // 4. Order each layer to cross as few lines as possible (barycenters, keeping the best found).
  const idx = new Map(); const reindex = () => { for (const ly of layers) ly.forEach((id, i) => idx.set(id, i)); }; reindex();
  const crossings = () => { let c = 0; for (let l = 0; l < L - 1; l++) { const es = []; for (const u of layers[l]) for (const v of lOut.get(u)) es.push([idx.get(u), idx.get(v)]); for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) if ((es[i][0] - es[j][0]) * (es[i][1] - es[j][1]) < 0) c++; } return c; };
  let best = layers.map((l) => l.slice()), bestC = crossings();
  const clusterSort = (ly, bary) => {
    if (!cluster) return;
    const cb = new Map(); for (const id of ly) { const k = cluster.get(id); if (k == null) continue; if (!cb.has(k)) cb.set(k, []); cb.get(k).push(bary.get(id)); }
    const avg = (id) => { const k = cluster.get(id); if (k == null) return bary.get(id); const a = cb.get(k); return a.reduce((s, v) => s + v, 0) / a.length; };
    ly.sort((a, b) => avg(a) - avg(b) || bary.get(a) - bary.get(b));
  };
  for (let it = 0; it < 12 && bestC > 0; it++) {
    const down = it % 2 === 0;
    const range = down ? [...Array(L).keys()].slice(1) : [...Array(L).keys()].reverse().slice(1);
    for (const l of range) {
      const ref = down ? lIn : lOut; const bary = new Map();
      for (const id of layers[l]) { const ns = ref.get(id); bary.set(id, ns.length ? ns.reduce((s, x) => s + idx.get(x), 0) / ns.length : idx.get(id)); }
      layers[l].sort((a, b) => bary.get(a) - bary.get(b)); clusterSort(layers[l], bary);
      layers[l].forEach((id, i) => idx.set(id, i));
    }
    const c = crossings(); if (c < bestC) { bestC = c; best = layers.map((ly) => ly.slice()); }
  }
  for (let l = 0; l < L; l++) layers[l] = best[l]; reindex();
  // 5. Positions: rows (or columns) for layers; within a layer, each shape as close as possible to the shapes it links to.
  const bandTop = []; let m = 0;
  for (let l = 0; l < L; l++) { bandTop.push(m); m += Math.max(0, ...layers[l].map((id) => size.get(id).m)) + gapMain; }
  const c = new Map();
  for (const ly of layers) { let x = 0; ly.forEach((id, i) => { const w = size.get(id).c; if (i) x += gapCross; c.set(id, x + w / 2); x += w; }); }
  const place = (ly, want) => { // shapes keep their order and spacing; otherwise as close as possible to where they want to be
    const off = [0]; for (let i = 1; i < ly.length; i++) off.push(off[i - 1] + (size.get(ly[i - 1]).c + size.get(ly[i]).c) / 2 + gapCross);
    const blocks = [];
    ly.forEach((id, i) => { blocks.push({ sum: want.get(id) - off[i], n: 1, from: i }); while (blocks.length > 1 && blocks[blocks.length - 2].sum / blocks[blocks.length - 2].n > blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n) { const b = blocks.pop(); const a = blocks[blocks.length - 1]; a.sum += b.sum; a.n += b.n; } });
    for (const b of blocks) { const v = b.sum / b.n; for (let i = b.from; i < b.from + b.n; i++) c.set(ly[i], v + off[i]); }
  };
  for (let it = 0; it < 8; it++) {
    const down = it % 2 === 0;
    for (const l of (down ? [...Array(L).keys()] : [...Array(L).keys()].reverse())) {
      const want = new Map();
      for (const id of layers[l]) {
        const ns = it >= 6 ? [...lIn.get(id), ...lOut.get(id)] : (down ? lIn : lOut).get(id);
        want.set(id, ns.length ? ns.reduce((s, x) => s + c.get(x), 0) / ns.length : c.get(id));
      }
      place(layers[l], want);
    }
  }
  let min = Infinity, max = -Infinity;
  for (const ly of layers) for (const id of ly) { min = Math.min(min, c.get(id) - size.get(id).c / 2); max = Math.max(max, c.get(id) + size.get(id).c / 2); }
  const pos = new Map();
  for (let l = 0; l < L; l++) {
    const bandH = Math.max(0, ...layers[l].map((id) => size.get(id).m));
    for (const id of layers[l]) if (byId.has(id)) pos.set(id, { c: c.get(id) - min, m: bandTop[l] + (bandH - size.get(id).m) / 2 });
  }
  return { pos, extent: max - min };
}

/* ---------------- Org charts (and other trees drawn top to bottom) ---------------- */
export function treeLayout(pg, root, { dir = 'TB', gapX = 28, gapY = 56, stack = true } = {}) {
  const H = dir === 'LR';
  const W = (n) => (H ? n.h : n.w), Hh = (n) => (H ? n.w : n.h);
  const kidsOf = (n) => kids(pg, n.id).sort((a, b) => (H ? a.y - b.y : a.x - b.x) || (H ? a.x - b.x : a.y - b.y));
  const INDENT = 26, STACK_GAP = 12;
  const span = new Map(), stacked = new Map();
  const measure = (n) => {
    const ks = kidsOf(n);
    if (!ks.length) { span.set(n.id, W(n)); return W(n); }
    if (!H && stack && ks.length >= 3 && ks.every((k) => !kids(pg, k.id).length)) { stacked.set(n.id, true); const s = Math.max(W(n), INDENT + Math.max(...ks.map(W))); span.set(n.id, s); return s; }
    stacked.set(n.id, false);
    const total = ks.reduce((s, k) => s + measure(k), 0) + gapX * (ks.length - 1);
    const s = Math.max(W(n), total); span.set(n.id, s); return s;
  };
  measure(root);
  const levelH = []; const depthWalk = (n, d) => { levelH[d] = Math.max(levelH[d] || 0, Hh(n)); if (!stacked.get(n.id)) for (const k of kidsOf(n)) depthWalk(k, d + 1); }; depthWalk(root, 0);
  const levelTop = [0]; for (let d = 1; d < levelH.length; d++) levelTop[d] = levelTop[d - 1] + levelH[d - 1] + gapY;
  const pos = new Map();
  const place = (n, left, d) => {
    const ks = kidsOf(n), s = span.get(n.id); const top = levelTop[d] + (levelH[d] - Hh(n)) / 2;
    if (!ks.length) { pos.set(n.id, { c: left + (s - W(n)) / 2, m: top }); return; }
    if (stacked.get(n.id)) {
      pos.set(n.id, { c: left, m: top }); let y = top + Hh(n) + gapY / 2;
      for (const k of ks) { pos.set(k.id, { c: left + INDENT, m: y }); y += Hh(k) + STACK_GAP; }
      return;
    }
    const total = ks.reduce((sum, k) => sum + span.get(k.id), 0) + gapX * (ks.length - 1);
    let x = left + (s - total) / 2;
    for (const k of ks) { place(k, x, d + 1); x += span.get(k.id) + gapX; }
    const first = pos.get(ks[0].id), last = pos.get(ks[ks.length - 1].id);
    const mid = (first.c + W(ks[0]) / 2 + last.c + W(ks[ks.length - 1]) / 2) / 2;
    pos.set(n.id, { c: mid - W(n) / 2, m: top });
  };
  place(root, 0, 0);
  const r = pos.get(root.id); const ox = (H ? root.y : root.x) - r.c, oy = (H ? root.x : root.y) - r.m;
  const out = new Map();
  for (const [id, p] of pos) out.set(id, H ? { x: p.m + oy, y: p.c + ox } : { x: p.c + ox, y: p.m + oy });
  return { pos: out, stacked };
}

/* ---------------- Mind maps ---------------- */
export function mindLayout(pg, root, { gap1 = 60, gap = 34, vgap = 12 } = {}) {
  const ks = kids(pg, root.id);
  const count = (n) => 1 + kids(pg, n.id).reduce((s, k) => s + count(k), 0);
  const [rcx, rcy] = [root.x + root.w / 2, root.y + root.h / 2];
  // Sides: keep what each topic had; new topics go to the lighter side.
  let wr = 0, wl = 0; const side = new Map();
  for (const k of ks) if (k.side === 'l' || k.side === 'r') { side.set(k.id, k.side); if (k.side === 'r') wr += count(k); else wl += count(k); }
  for (const k of ks) if (!side.has(k.id)) { const s = wr <= wl ? 'r' : 'l'; side.set(k.id, s); if (s === 'r') wr += count(k); else wl += count(k); }
  const pos = new Map([[root.id, { x: root.x, y: root.y }]]);
  const block = new Map();
  const bh = (n, d) => { const cs = kids(pg, n.id).sort((a, b) => a.y - b.y); const g = d >= 1 ? Math.max(4, vgap - 4) : vgap; const s = cs.length ? cs.reduce((t, k) => t + bh(k, d + 1), 0) + g * (cs.length - 1) : 0; const v = Math.max(n.h, s); block.set(n.id, v); return v; };
  const place = (n, d, s, edgeX, top) => {
    const b = block.get(n.id); const x = s === 'r' ? edgeX + (d === 1 ? gap1 : gap) : edgeX - (d === 1 ? gap1 : gap) - n.w;
    pos.set(n.id, { x, y: top + b / 2 - n.h / 2 });
    const cs = kids(pg, n.id).sort((a, b) => a.y - b.y); if (!cs.length) return;
    const g = d >= 1 ? Math.max(4, vgap - 4) : vgap; const total = cs.reduce((t, k) => t + block.get(k.id), 0) + g * (cs.length - 1);
    let y = top + (b - total) / 2;
    for (const k of cs) { place(k, d + 1, s, s === 'r' ? x + n.w : x, y); y += block.get(k.id) + g; }
  };
  for (const s of ['r', 'l']) {
    const list = ks.filter((k) => side.get(k.id) === s).sort((a, b) => a.y - b.y); if (!list.length) continue;
    for (const k of list) bh(k, 1);
    const total = list.reduce((t, k) => t + block.get(k.id), 0) + vgap * 2 * (list.length - 1);
    let y = rcy - total / 2;
    for (const k of list) { place(k, 1, s, s === 'r' ? root.x + root.w : root.x, y); y += block.get(k.id) + vgap * 2; }
  }
  return { pos, side };
}

/* ---------------- Applying layouts to a page ---------------- */
/** Re-arranges a tree (mind map or org chart) after it changed. Returns the ids that moved. */
export function relayoutTree(pg, root, opts = {}) {
  if (!root) return [];
  const moved = [];
  if (root.tree === 'mind') {
    const { pos, side } = mindLayout(pg, root, opts);
    for (const [id, s] of side) { const n = nodeById(pg, id); if (n) n.side = s; }
    for (const [id, p] of pos) { const n = nodeById(pg, id); if (n && (Math.abs(n.x - p.x) > 0.5 || Math.abs(n.y - p.y) > 0.5)) { n.x = Math.round(p.x); n.y = Math.round(p.y); moved.push(id); } }
  } else {
    const { pos, stacked } = treeLayout(pg, root, { dir: root.dir || 'TB', ...opts });
    for (const [id, s] of stacked) { const n = nodeById(pg, id); if (n) { if (s) n.stack = true; else delete n.stack; } }
    for (const [id, p] of pos) { const n = nodeById(pg, id); if (n && (Math.abs(n.x - p.x) > 0.5 || Math.abs(n.y - p.y) > 0.5)) { n.x = Math.round(p.x); n.y = Math.round(p.y); moved.push(id); } }
  }
  return moved;
}
/** "Tidy up": lays out the chosen shapes (or the whole page) in layers, keeping the top-left corner where it was. */
export function tidy(pg, { dir = 'TB', ids = null, gapMain, gapCross } = {}) {
  const pick = ids ? new Set(ids) : null;
  const nodes = pg.items.filter((n) => (!pick || pick.has(n.id)) && !isContainer(n) && !isTree(n) && !n.parent && !n.locked);
  if (nodes.length < 2) return [];
  const set = new Set(nodes.map((n) => n.id));
  const edges = pg.conns.filter((c) => set.has(c.from.id) && set.has(c.to.id)).map((c) => ({ from: c.from.id, to: c.to.id }));
  const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y));
  const big = nodes.some((n) => n.w > 260 || n.h > 160);
  const pos = layered(nodes, edges, { dir, gapMain: gapMain ?? (dir === 'LR' ? 80 : 64), gapCross: gapCross ?? (big ? 60 : 44) });
  // Round the centers (not the corners), so shapes of different sizes that line up stay exactly in line.
  for (const n of nodes) { const p = pos.get(n.id); if (p) { n.x = Math.round(x0 + p.x + n.w / 2) - n.w / 2; n.y = Math.round(y0 + p.y + n.h / 2) - n.h / 2; } }
  for (const c of pg.conns) if (set.has(c.from.id) || set.has(c.to.id)) delete c.pts;
  return [...set];
}
