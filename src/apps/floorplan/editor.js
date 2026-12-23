// Enterprise Floor Plan: the drawing canvas. Walls are drawn corner to corner (type a length and press Enter
// for an exact one), rooms are dragged out as rectangles, doors and windows click into walls, and furniture
// snaps against walls. Everything snaps to corners, walls, straight lines and the grid; hold Alt to place freely.
import { h, clamp } from '../../core/dom.js';
import * as G from './geom.js';
import * as M from './model.js';
import { ITEMS, newItem, itemName } from './catalog.js';
import { drawPlan, drawOverlay, gridSVG, openingFrame, rotHandle } from './render2d.js';
import { snapSteps, parseLen, fmtLen } from './units.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const normDeg = (d) => { let r = ((d % 360) + 360) % 360; if (r > 180) r -= 360; return Math.round(r * 100) / 100; };
const TIPS = {
  select: 'Click to select. Drag to move. Drag a corner to reshape the walls. Double-click a room to name it.',
  wall: 'Click to start a wall, then click at each corner. Type a length and press Enter for an exact wall. Double-click or press Esc to stop.',
  room: 'Drag to draw a room. Type a size like 4 x 3 while dragging for an exact room.',
  door: 'Click a wall to put a door in it. The door opens toward the side you click on.',
  window: 'Click a wall to put a window in it.',
  text: 'Click where the text should go.',
  measure: 'Click two points to measure between them. The measurement stays on the plan.',
  hand: 'Drag to move around the plan.',
  calibrate: 'Click the two ends of something whose real length you know, then type that length.',
};

export function createEditor(E) {
  const el = h('div.fpe', { tabIndex: -1 });
  const svg = sv('svg', { class: 'fp-svg' });
  const vp = sv('g'); const gridG = sv('g'); const traceG = sv('g', { class: 'fp-trace' }); const planG = sv('g', { class: 'fp-plan' }); const overG = sv('g', { class: 'fp-over' });
  vp.append(gridG, traceG, planG, overG); svg.appendChild(vp);
  const tip = h('div.fpe-tip'); const typed = h('div.fpe-typed', { style: { display: 'none' } }); const hint = h('div.fpe-hint', { style: { display: 'none' } });
  el.append(svg, typed, hint, tip);

  let view = { x: 80, y: 80, z: 0.6 };
  let hover = null, drag = null, draft = null, rectDraft = null, measureDraft = null, calib = null, snapInfo = null, ghost = null, marquee = null, typing = '';
  let space = false, lastP = null, lastE = null, raf = 0, need = 0, lastZ = 0, lastBox = '';
  const units = () => E.plan()?.units || 'metric';
  const lv = () => E.level();
  const mkId = () => M.uid('w');

  /* ------------------------------------------------------------ view */
  const rect = () => svg.getBoundingClientRect();
  const toPlan = (cx, cy) => { const r = rect(); return [(cx - r.left - view.x) / view.z, (cy - r.top - view.y) / view.z]; };
  const toScreen = (p) => { const r = rect(); return [r.left + view.x + p[0] * view.z, r.top + view.y + p[1] * view.z]; };
  const visibleBox = () => { const r = rect(); return [-view.x / view.z, -view.y / view.z, (r.width - view.x) / view.z, (r.height - view.y) / view.z]; };
  let saveT = 0; const saveView = () => { clearTimeout(saveT); saveT = setTimeout(() => E.storeView?.({ ...view }), 600); };
  function setView(v) { view = { ...v }; render(); E.onView?.(); }
  function setZoom(z, sx, sy) {
    const r = rect(); if (sx == null) { sx = r.width / 2; sy = r.height / 2; }
    z = clamp(z, 0.02, 25); const px = (sx - view.x) / view.z, py = (sy - view.y) / view.z;
    view.z = z; view.x = sx - px * z; view.y = sy - py * z; saveView(); render(); E.onView?.();
  }
  function fit(ids) {
    const L = lv(); if (!L) return; const r = rect(); const bb = ids?.length ? M.bboxOf(L, ids) : M.levelBounds(L);
    if (r.width < 20) return;
    if (!bb) { const z = 0.8; view = { z, x: r.width / 2 - 250 * z, y: r.height / 2 - 200 * z }; }
    else { const pad = 80; const z = clamp(Math.min((r.width - pad * 2) / Math.max(bb.w, 150), (r.height - pad * 2) / Math.max(bb.h, 150)), 0.03, 4); view = { z, x: r.width / 2 - (bb.x0 + bb.w / 2) * z, y: r.height / 2 - (bb.y0 + bb.h / 2) * z }; }
    saveView(); render(); E.onView?.();
  }
  /** Scrolls so these things are in view (when they are off screen). */
  function reveal(ids) {
    const bb = M.bboxOf(lv(), ids); if (!bb) return; const b = visibleBox();
    if (bb.x0 >= b[0] && bb.y0 >= b[1] && bb.x1 <= b[2] && bb.y1 <= b[3]) return;
    const r = rect(); view.x = r.width / 2 - (bb.x0 + bb.w / 2) * view.z; view.y = r.height / 2 - (bb.y0 + bb.h / 2) * view.z; saveView(); render();
  }

  /* ----------------------------------------------------------- drawing */
  function render() { need = 2; schedule(); }
  function renderOverlay() { need = Math.max(need, 1); schedule(); }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function frame() {
    raf = 0; const n = need; need = 0; const P = E.plan(), L = lv(); if (!P || !L) return;
    vp.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.z})`);
    const box = visibleBox(); const bk = box.map((v) => Math.round(v / 50)).join(',');
    if (n === 2 || bk !== lastBox || lastZ !== view.z) { lastBox = bk; gridG.innerHTML = P.show?.grid !== false ? gridSVG(box, view.z, units()) : ''; }
    if (n === 2 || lastZ !== view.z) {
      lastZ = view.z; drawTrace();
      drawPlan(planG, P, L, { z: view.z, units: units(), sc: E.scene(), show: { ...(P.show || {}), grid: false }, sel: E.sel, below: E.below?.(), issues: E.issues?.() });
    }
    drawOver();
  }
  function drawOver() {
    const sel = selected();
    drawOverlay(overG, lv(), {
      z: view.z, units: units(), sc: E.scene(), sel, multi: sel.length > 1, hover: drag ? null : hover,
      draft: draft && lastP ? { pts: draft.pts, cur: draft.cur, t: draft.t } : null, rect: rectDraft, marquee, measure: measureDraft || (calib?.a ? { a: calib.a, b: calib.b || calib.a } : null),
      guides: snapInfo?.guides, snap: snapInfo && (draft || rectDraft || measureDraft || calib || drag?.kind === 'node' || E.tool() === 'wall' || E.tool() === 'measure') ? snapInfo : null,
      ghost, suggest: E.suggest?.(),
    });
  }
  function drawTrace() {
    const t = lv().trace; traceG.innerHTML = '';
    if (!t || !t.asset || t.hidden) return; const url = E.assetUrl?.(t.asset); if (!url) return;
    const img = sv('image', { x: t.x, y: t.y, width: t.w * t.scale, height: t.h * t.scale, opacity: t.opacity ?? 0.5, preserveAspectRatio: 'none' }); img.setAttribute('href', url); traceG.appendChild(img);
  }

  /* ---------------------------------------------------------- snapping */
  const snapStep = () => { const s = snapSteps(units()); return s.find((x) => x * view.z >= 7) || s[s.length - 1]; };
  const roundTo = (v, step) => Math.round(v / step) * step;
  function snap(p, { from = null, walls = lv().walls, e = lastE } = {}) {
    if (e?.altKey || E.plan()?.snap === false) return { p: G.rp(p), kind: 'free', guides: [] };
    const extra = lv().dims.flatMap((m) => [m.a, m.b]);
    return G.snapPoint(p, { walls, from, step: snapStep(), tol: 10 / view.z, extra });
  }
  /** Where a wall-standing item goes when it is near a wall: its back against the wall face, facing the room. */
  function wallSnap(it, p) {
    const def = ITEMS[it.type]; if (!def?.wall) return null;
    const L = lv(); const sc = E.scene(); let best = null; const reach = Math.max(it.d * 0.75, 25) + 16 / view.z;
    for (const w of L.walls) {
      const pr = G.project(p, w.a, w.b); if (pr.tLine < -0.02 || pr.tLine > 1.02) continue;
      const gap = pr.d - w.t / 2; if (gap > reach) continue;
      if (!best || gap < best.gap) best = { w, pr, gap };
    }
    if (!best) return null;
    const { w, pr } = best; const d = G.wallDir(w), n0 = G.perp(d); const side = Math.sign(G.dot(G.sub(p, pr.q), n0)) || 1; const n = G.mul(n0, side);
    const rot = normDeg((Math.atan2(-n[0], n[1]) * 180) / Math.PI);
    const j = sc.J.get(w.id) || {}; const Lw = G.wallLen(w);
    let s0 = 0, s1 = Lw;
    if (j.a && j.b) { const fa = side > 0 ? j.a.l : j.a.r, fb = side > 0 ? j.b.r : j.b.l; s0 = G.dot(G.sub(fa, w.a), d); s1 = G.dot(G.sub(fb, w.a), d); }
    const hw = it.w / 2; let s = pr.t * Lw;
    if (s1 - s0 >= it.w) { s = clamp(s, s0 + hw, s1 - hw); const pull = 14 / view.z; if (s - (s0 + hw) < pull) s = s0 + hw; else if (s1 - hw - s < pull) s = s1 - hw; } else s = (s0 + s1) / 2;
    if (!lastE?.altKey && !(s === s0 + hw || s === s1 - hw)) s = roundTo(s, Math.min(snapStep(), 5));
    const c = G.add(G.wallAt(w, s), G.mul(n, w.t / 2 + it.d / 2 + 0.2));
    return { x: G.round2(c[0]), y: G.round2(c[1]), rot };
  }
  function freeSnapItem(p) { if (lastE?.altKey) return G.rp(p); const st = Math.min(snapStep(), 10); return [roundTo(p[0], st), roundTo(p[1], st)]; }

  /* ------------------------------------------------------------ hits */
  const selected = () => { const L = lv(); if (!L) return []; const out = []; for (const id of E.sel) { const f = M.findAny(L, id); if (f) out.push(f); } return out; };
  function labelBox(lb) { const t = planG.querySelector(`.fp-texts [data-id="${CSS.escape(lb.id)}"]`); try { const b = t?.getBBox(); return b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null; } catch { return null; } }
  function inItem(it, p, pad = 0) { const q = G.rot(p, -(it.rot || 0), [it.x, it.y]); return Math.abs(q[0] - it.x) <= it.w / 2 + pad && Math.abs(q[1] - it.y) <= it.d / 2 + pad; }
  function hitAt(p, { handles = true } = {}) {
    const L = lv(); const P = E.plan(); const z = view.z; const tol = 6 / z;
    const sel = selected();
    if (handles && sel.length === 1) {
      const { kind, obj } = sel[0];
      if (kind === 'item' && !obj.locked) {
        const c = G.boxCorners(obj.x, obj.y, obj.w, obj.d, obj.rot); const hs = 7 / z;
        if (G.dist(p, rotHandle(obj, z)) < hs * 1.4) return { kind: 'rotate', obj };
        for (let i = 0; i < 4; i++) if (G.dist(p, c[i]) < hs) return { kind: 'resize', obj, corner: i };
        for (let i = 0; i < 4; i++) if (G.dist(p, G.lerp(c[i], c[(i + 1) % 4], 0.5)) < hs) return { kind: 'resize', obj, edge: i };
      } else if (kind === 'wall') { for (const end of ['a', 'b']) if (G.dist(p, obj[end]) < 9 / z) return { kind: 'node', obj, p: obj[end].slice() }; }
      else if (kind === 'opening') { const w = M.wallById(L, obj.wall); if (w) { const F = openingFrame(w, obj); if (G.dist(p, F.s0) < 8 / z) return { kind: 'oedge', obj, w, end: 0 }; if (G.dist(p, F.s1) < 8 / z) return { kind: 'oedge', obj, w, end: 1 }; } }
      else if (kind === 'dim') { const n = G.perp(G.norm(G.sub(obj.b, obj.a)) || [1, 0]); for (const end of ['a', 'b']) if (G.dist(p, G.add(obj[end], G.mul(n, obj.off || 0))) < 8 / z) return { kind: 'dimend', obj, end }; }
    }
    // corners of walls can be dragged straight away
    for (const w of L.walls) for (const end of ['a', 'b']) if (G.dist(p, w[end]) < 7 / z) return { kind: 'node', obj: w, p: w[end].slice() };
    for (let i = L.labels.length - 1; i >= 0; i--) { const b = labelBox(L.labels[i]); if (b && p[0] >= b.x - tol && p[0] <= b.x + b.w + tol && p[1] >= b.y - tol && p[1] <= b.y + b.h + tol) return { kind: 'label', obj: L.labels[i] }; }
    if (P.show?.dims !== false) for (let i = L.dims.length - 1; i >= 0; i--) { const m = L.dims[i]; const n = G.perp(G.norm(G.sub(m.b, m.a)) || [1, 0]); if (G.project(p, G.add(m.a, G.mul(n, m.off || 0)), G.add(m.b, G.mul(n, m.off || 0))).d < tol) return { kind: 'dim', obj: m }; }
    const items = P.show?.items === false ? [] : L.items;
    for (let i = items.length - 1; i >= 0; i--) if (ITEMS[items[i].type]?.above && inItem(items[i], p, tol * 0.4)) return { kind: 'item', obj: items[i] };
    for (const o of L.openings) { const w = M.wallById(L, o.wall); if (!w) continue; const F = openingFrame(w, o); const s = G.dot(G.sub(p, F.c), F.d), q = G.dot(G.sub(p, F.c), F.n); if (Math.abs(s) <= o.w / 2 + tol * 0.5 && Math.abs(q) <= F.ht + tol) return { kind: 'opening', obj: o }; }
    for (let i = L.walls.length - 1; i >= 0; i--) { const w = L.walls[i]; const pr = G.project(p, w.a, w.b); if (pr.d <= w.t / 2 + tol * 0.4 && pr.tLine >= -0.01 && pr.tLine <= 1.01) return { kind: 'wall', obj: w }; }
    for (let i = items.length - 1; i >= 0; i--) { const d = ITEMS[items[i].type]; if (!d?.above && !d?.below && inItem(items[i], p, tol * 0.4)) return { kind: 'item', obj: items[i] }; }
    for (let i = items.length - 1; i >= 0; i--) if (ITEMS[items[i].type]?.below && inItem(items[i], p)) return { kind: 'item', obj: items[i] };
    let room = null, ra = Infinity; const shapes = E.shapes();
    for (const r of L.rooms) { const s = shapes.get(r.id); if (s && G.inPoly(p, s.inner) && !s.holes.some((hh) => G.inPoly(p, hh)) && s.area < ra) { room = r; ra = s.area; } }
    if (room) return { kind: 'room', obj: room };
    return { kind: 'none' };
  }

  /* --------------------------------------------------------- pointer */
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerup', onUp);
  svg.addEventListener('pointercancel', () => { cancelDrag(); });
  svg.addEventListener('pointerleave', () => { if (!drag) { hover = null; if (!draft && !E.placing?.()) ghost = null; renderOverlay(); } });
  svg.addEventListener('dblclick', onDbl);
  svg.addEventListener('contextmenu', onMenu);

  function onDown(e) {
    el.focus({ preventScroll: true }); lastE = e;
    if (editing) commitInline();
    const p = toPlan(e.clientX, e.clientY); lastP = p;
    if (e.button === 1 || (e.button === 0 && (space || E.tool() === 'hand'))) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; svg.setPointerCapture(e.pointerId); svg.style.cursor = 'grabbing'; e.preventDefault(); return; }
    if (e.button !== 0) return;
    svg.setPointerCapture(e.pointerId);
    if (E.placing?.()) { placeItemAt(p, e); return; }
    const t = E.tool();
    if (t === 'wall') { wallClick(p, e); return; }
    if (t === 'room') { const s = snap(p); rectDraft = { a: s.p, b: s.p, t: E.wallT() }; drag = { kind: 'room' }; renderOverlay(); return; }
    if (t === 'door' || t === 'window') { openingClick(p, e); return; }
    if (t === 'text') { addLabel(p); if (!e.shiftKey) E.setTool('select'); return; }
    if (t === 'measure') { measureClick(p, e); return; }
    if (t === 'calibrate') { calibrateClick(p); return; }
    // select tool
    const hit = hitAt(p);
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    switch (hit.kind) {
      case 'rotate': drag = { kind: 'rotate', obj: hit.obj, c: [hit.obj.x, hit.obj.y], a0: Math.atan2(p[1] - hit.obj.y, p[0] - hit.obj.x), r0: hit.obj.rot || 0, start: p }; return;
      case 'resize': drag = { kind: 'resize', obj: hit.obj, corner: hit.corner, edge: hit.edge, o: { x: hit.obj.x, y: hit.obj.y, w: hit.obj.w, d: hit.obj.d }, start: p }; return;
      case 'node': drag = { kind: 'node', from: hit.p, wall: hit.obj, start: p }; return;
      case 'oedge': drag = { kind: 'oedge', obj: hit.obj, end: hit.end, start: p, o: { at: hit.obj.at, w: hit.obj.w } }; return;
      case 'dimend': drag = { kind: 'dimend', obj: hit.obj, end: hit.end, start: p }; return;
      case 'room': case 'none': {
        drag = { kind: 'pending', hit, start: p, add, sx: e.clientX, sy: e.clientY }; return;
      }
      default: {
        const id = hit.obj.id;
        if (add) { const s = new Set(E.sel); if (s.has(id)) s.delete(id); else s.add(id); E.select([...s]); }
        else if (!E.sel.has(id)) E.select([id]);
        drag = { kind: 'move', start: p, sx: e.clientX, sy: e.clientY, hit, started: false };
      }
    }
  }
  function onMove(e) {
    lastE = e; const p = toPlan(e.clientX, e.clientY); lastP = p;
    if (drag) { dragMove(p, e); return; }
    const t = E.tool();
    if (E.placing?.()) { ghost = { item: placeGhost(E.placing(), p) }; svg.style.cursor = 'copy'; renderOverlay(); return; }
    if (t === 'wall') {
      const s = snap(p, { from: draft ? draft.pts[draft.pts.length - 1] : null }); snapInfo = s;
      if (draft) draft.cur = s.p; svg.style.cursor = 'crosshair'; renderOverlay(); showTyped(); return;
    }
    if (t === 'room' || t === 'measure' || t === 'calibrate') {
      const s = snap(p, { from: measureDraft?.a || null }); snapInfo = s; if (measureDraft) measureDraft.b = s.p; if (calib?.a) calib.b = s.p;
      svg.style.cursor = 'crosshair'; renderOverlay(); return;
    }
    if (t === 'door' || t === 'window') { const g = openingAt(p); ghost = g ? { opening: g.opening, wall: g.wall, bad: g.clash } : null; svg.style.cursor = g ? (g.clash ? 'not-allowed' : 'copy') : 'default'; renderOverlay(); return; }
    if (space || t === 'hand') { svg.style.cursor = 'grab'; return; }
    if (t === 'text') { svg.style.cursor = 'text'; return; }
    const hit = hitAt(p);
    const next = hit.kind === 'none' || hit.kind === 'rotate' || hit.kind === 'resize' || hit.kind === 'oedge' || hit.kind === 'dimend' ? null : hit;
    if (next?.obj !== hover?.obj || (next?.kind === 'node' && (!hover?.p || !G.same(next.p, hover.p)))) { hover = next; renderOverlay(); }
    svg.style.cursor = { rotate: 'grab', resize: 'nwse-resize', node: 'move', oedge: 'ew-resize', dimend: 'move', item: 'move', label: 'move', opening: 'ew-resize', wall: 'move', dim: 'pointer' }[hit.kind] || 'default';
    const iss = (E.issues?.() || []).find((i) => G.dist(i.p, p) < 10 / view.z);
    tip.textContent = iss ? iss.text : TIPS[t] || ''; tip.classList.toggle('fpe-tip-warn', !!iss);
  }
  function onUp(e) {
    lastE = e; if (!drag) return; const d = drag; drag = null; try { svg.releasePointerCapture(e.pointerId); } catch { /* fine */ }
    const p = toPlan(e.clientX, e.clientY);
    switch (d.kind) {
      case 'pan': saveView(); svg.style.cursor = space || E.tool() === 'hand' ? 'grab' : 'default'; return;
      case 'pending': {
        if (d.hit.kind === 'room') { const id = d.hit.obj.id; if (d.add) { const s = new Set(E.sel); if (s.has(id)) s.delete(id); else s.add(id); E.select([...s]); } else E.select([id]); }
        else if (!d.add) E.select([]);
        return;
      }
      case 'marquee': {
        const a = marquee.a, b = marquee.b; marquee = null; const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
        const inBox = (q) => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1; const L = lv(); const ids = new Set(d.add ? E.sel : []);
        for (const w of L.walls) if (inBox(w.a) && inBox(w.b)) ids.add(w.id);
        for (const it of L.items) if (G.boxCorners(it.x, it.y, it.w, it.d, it.rot).every(inBox)) ids.add(it.id);
        for (const o of L.openings) { const w = M.wallById(L, o.wall); if (w && inBox(G.wallAt(w, o.at))) ids.add(o.id); }
        for (const lb of L.labels) if (inBox([lb.x, lb.y])) ids.add(lb.id);
        for (const m of L.dims) if (inBox(m.a) && inBox(m.b)) ids.add(m.id);
        E.select([...ids]); renderOverlay(); return;
      }
      case 'room': {
        const r = rectDraft; rectDraft = null; snapInfo = null; renderOverlay();
        if (!r || Math.abs(r.b[0] - r.a[0]) < 40 || Math.abs(r.b[1] - r.a[1]) < 40) { if (r) E.status?.('Drag further to draw a room.'); return; }
        makeRoom(r.a, r.b, r.t); return;
      }
      case 'move': case 'rotate': case 'resize': case 'node': case 'oedge': case 'dimend': {
        if (!d.started) { if (d.kind === 'node' && G.dist(p, d.start) * view.z < 4) E.select([d.wall.id]); return; }
        E.finish({ tidy: d.kind === 'node' || (d.kind === 'move' && d.walls) }); snapInfo = null; renderOverlay(); return;
      }
      default:
    }
  }
  function cancelDrag() { if (drag?.started && drag.restore) { drag.restore(); E.dirty(); E.finish({ cancelled: true }); } drag = null; marquee = null; rectDraft = null; render(); }

  /* -------------------------------------------------------- dragging */
  function snapshot() { const L = lv(); const walls = structuredClone(L.walls), ops = structuredClone(L.openings); return () => { L.walls = structuredClone(walls); L.openings = structuredClone(ops); }; }
  function begin(d, label) { d.started = true; E.begin(label); }
  function dragMove(p, e) {
    const d = drag; const L = lv();
    switch (d.kind) {
      case 'pan': view.x = d.vx + (e.clientX - d.sx); view.y = d.vy + (e.clientY - d.sy); renderOverlay(); need = Math.max(need, 1); schedule(); E.onView?.(); return;
      case 'pending': {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
        drag = { kind: 'marquee', add: d.add }; marquee = { a: d.start, b: p }; if (!d.add) E.select([]); renderOverlay(); return;
      }
      case 'marquee': marquee.b = p; renderOverlay(); return;
      case 'room': {
        const s = snap(p); snapInfo = s; rectDraft.b = s.p; renderOverlay(); return;
      }
      case 'move': {
        if (!d.started) {
          if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
          const sel = selected().filter((x) => x.kind !== 'room' && !(x.kind === 'item' && x.obj.locked)); if (!sel.length) { drag = null; return; }
          begin(d, sel.length === 1 ? `Move ${kindName(sel[0])}` : 'Move');
          d.sel = sel; d.restore = snapshot(); d.walls = sel.some((x) => x.kind === 'wall');
          d.orig = sel.map((x) => x.kind === 'item' || x.kind === 'label' ? { x: x.obj.x, y: x.obj.y } : x.kind === 'dim' ? { a: x.obj.a.slice(), b: x.obj.b.slice(), off: x.obj.off || 0 } : null);
        }
        let delta = G.sub(p, d.start);
        d.restore();
        const sel = d.sel.map((x, i) => ({ ...x, obj: refind(x), o: d.orig[i] })).filter((x) => x.obj);
        const one = sel.length === 1 ? sel[0] : null;
        if (one?.kind === 'opening') { slideOpening(one.obj, p, d); E.dirty(); render(); return; }
        if (one?.kind === 'wall') {
          const w = one.obj; const n = G.perp(G.wallDir(w)); let k = G.dot(delta, n); if (!e.altKey) k = roundTo(k, Math.min(snapStep(), 10));
          G.moveWall(L, w, n[0] * k, n[1] * k); snapInfo = null; tip.textContent = `Moved ${fmtLen(Math.abs(k), units(), { precise: true })}`; E.dirty(); render(); return;
        }
        if (one?.kind === 'item') {
          const it = one.obj; const o = one.o; const c = [o.x + delta[0], o.y + delta[1]];
          const ws = !e.altKey && wallSnap(it, c);
          if (ws) Object.assign(it, ws); else { const q = freeSnapItem(c); it.x = q[0]; it.y = q[1]; }
          E.dirty(); render(); return;
        }
        if (!e.altKey) { const st = Math.min(snapStep(), 10); delta = [roundTo(delta[0], st), roundTo(delta[1], st)]; }
        const nodes = [];
        sel.forEach((x) => {
          const o = x.o;
          if (x.kind === 'item' || x.kind === 'label') { x.obj.x = G.round2(o.x + delta[0]); x.obj.y = G.round2(o.y + delta[1]); }
          else if (x.kind === 'dim') { x.obj.a = G.rp(G.add(o.a, delta)); x.obj.b = G.rp(G.add(o.b, delta)); }
          else if (x.kind === 'wall') nodes.push(x.obj.a.slice(), x.obj.b.slice());
        });
        if (nodes.length) moveNodesBy(L, nodes, delta);
        E.dirty(); render(); return;
      }
      case 'rotate': {
        if (!d.started) { begin(d, `Turn ${itemName(d.obj)}`); }
        const it = d.obj; let a = d.r0 + ((Math.atan2(p[1] - it.y, p[0] - it.x) - d.a0) * 180) / Math.PI;
        if (!e.altKey) { const st = e.shiftKey ? 45 : 15; a = Math.round(a / st) * st; }
        it.rot = normDeg(a); tip.textContent = `${Math.round(it.rot)}°`; E.dirty(); render(); return;
      }
      case 'resize': {
        if (!d.started) begin(d, `Resize ${itemName(d.obj)}`);
        const it = d.obj, o = d.o; const q = G.rot(p, -(it.rot || 0), [o.x, o.y]); const lx = q[0] - o.x, ly = q[1] - o.y;
        const st = e.altKey ? 0.5 : Math.min(snapStep(), 5);
        let x0 = -o.w / 2, x1 = o.w / 2, y0 = -o.d / 2, y1 = o.d / 2;
        const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        if (d.corner != null) { const [sx, sy] = cs[d.corner]; if (sx < 0) x0 = Math.min(lx, x1 - 5); else x1 = Math.max(lx, x0 + 5); if (sy < 0) y0 = Math.min(ly, y1 - 5); else y1 = Math.max(ly, y0 + 5); }
        else { if (d.edge === 0) y0 = Math.min(ly, y1 - 5); else if (d.edge === 1) x1 = Math.max(lx, x0 + 5); else if (d.edge === 2) y1 = Math.max(ly, y0 + 5); else x0 = Math.min(lx, x1 - 5); }
        let w = Math.max(5, roundTo(x1 - x0, st)), dd = Math.max(5, roundTo(y1 - y0, st));
        if (d.corner != null && e.shiftKey) { const k = Math.max(w / o.w, dd / o.d); w = roundTo(o.w * k, st); dd = roundTo(o.d * k, st); }
        // keep the opposite side where it was
        const cx = d.corner != null ? (cs[d.corner][0] < 0 ? x1 - w / 2 : x0 + w / 2) : d.edge === 1 ? x0 + w / 2 : d.edge === 3 ? x1 - w / 2 : 0;
        const cy = d.corner != null ? (cs[d.corner][1] < 0 ? y1 - dd / 2 : y0 + dd / 2) : d.edge === 2 ? y0 + dd / 2 : d.edge === 0 ? y1 - dd / 2 : 0;
        const c = G.rot([o.x + cx, o.y + cy], it.rot || 0, [o.x, o.y]);
        it.w = G.round2(w); it.d = G.round2(dd); it.x = G.round2(c[0]); it.y = G.round2(c[1]);
        tip.textContent = `${fmtLen(it.w, units(), { precise: true })} × ${fmtLen(it.d, units(), { precise: true })}`; E.dirty(); render(); return;
      }
      case 'node': {
        if (!d.started) { if (G.dist(p, d.start) * view.z < 4) return; begin(d, 'Move a corner'); d.restore = snapshot(); }
        d.restore();
        const others = L.walls.filter((w) => !G.same(w.a, d.from) && !G.same(w.b, d.from));
        const joined = L.walls.filter((w) => G.same(w.a, d.from) || G.same(w.b, d.from));
        const anchor = joined.length === 1 ? (G.same(joined[0].a, d.from) ? joined[0].b : joined[0].a) : null;
        const s = snap(p, { walls: others, from: anchor }); snapInfo = s;
        G.moveNode(L, d.from, s.p);
        if (joined.length === 1) tip.textContent = fmtLen(G.dist(anchor, s.p), units(), { precise: true });
        E.dirty(); render(); return;
      }
      case 'oedge': {
        if (!d.started) { begin(d, 'Resize the opening'); }
        const o = d.obj; const w = M.wallById(L, o.wall); if (!w) return; const Lw = G.wallLen(w);
        const s = G.dot(G.sub(p, w.a), G.wallDir(w)); const st = e.altKey ? 0.5 : Math.max(1, Math.min(snapStep(), 5));
        const fixed = d.end === 0 ? d.o.at + d.o.w / 2 : d.o.at - d.o.w / 2;
        let edge = roundTo(clamp(s, 2, Lw - 2), st); if (d.end === 0) edge = Math.min(edge, fixed - 20); else edge = Math.max(edge, fixed + 20);
        o.w = G.round2(Math.abs(fixed - edge)); o.at = G.round2((fixed + edge) / 2);
        tip.textContent = fmtLen(o.w, units(), { precise: true }); E.dirty(); render(); return;
      }
      case 'dimend': {
        if (!d.started) begin(d, 'Change the measurement');
        const s = snap(p); snapInfo = s; d.obj[d.end] = s.p; E.dirty(); render(); return;
      }
      default:
    }
  }
  const refind = (x) => M.findAny(lv(), x.obj.id)?.obj || null;
  const kindName = (x) => (x.kind === 'item' ? itemName(x.obj).toLowerCase() : x.kind === 'opening' ? (M.OPENINGS[x.obj.kind]?.name || 'opening').toLowerCase() : x.kind === 'label' ? 'text' : x.kind === 'dim' ? 'measurement' : x.kind);
  // Moves wall ends at these points by delta (walls joined to them stretch); doors stay where they were.
  function moveNodesBy(L, pts, delta) {
    const moved = (q) => pts.some((k) => G.same(k, q));
    const flags = L.walls.map((w) => [moved(w.a), moved(w.b)]);
    const where = L.openings.map((o) => { const i = L.walls.findIndex((w) => w.id === o.wall); return i >= 0 && flags[i][0] !== flags[i][1] ? { o, w: L.walls[i], p: G.wallAt(L.walls[i], o.at) } : null; }).filter(Boolean);
    L.walls.forEach((w, i) => { if (flags[i][0]) w.a = G.rp(G.add(w.a, delta)); if (flags[i][1]) w.b = G.rp(G.add(w.b, delta)); });
    for (const x of where) { const pr = G.project(x.p, x.w.a, x.w.b); x.o.at = G.round2(pr.t * G.wallLen(x.w)); }
    G.clampOpenings(L);
  }
  // A door or window slides along its wall, or moves to another wall it is dragged onto.
  function slideOpening(o, p, d) {
    const L = lv(); let best = null;
    for (const w of L.walls) { const pr = G.project(p, w.a, w.b); if (pr.tLine < 0 || pr.tLine > 1) continue; const lim = w.t / 2 + 30 / view.z; if (pr.d <= lim && (!best || pr.d < best.d)) best = { w, pr, d: pr.d }; }
    if (!best) return;
    const w = best.w; const Lw = G.wallLen(w); if (Lw < o.w + 4) return;
    if (d.grab == null) { const w0 = M.wallById(L, o.wall); d.grab = w0 ? G.dot(G.sub(p, w0.a), G.wallDir(w0)) - o.at : 0; }
    let at = best.pr.t * Lw - (w.id === o.wall ? d.grab : 0);
    if (!lastE?.altKey) at = roundTo(at, Math.max(1, Math.min(snapStep(), 5)));
    o.wall = w.id; o.at = G.round2(clamp(at, o.w / 2 + 2, Lw - o.w / 2 - 2));
    const others = L.openings.filter((x) => x !== o && x.wall === w.id);
    for (const x of others) if (Math.abs(x.at - o.at) < (x.w + o.w) / 2 + 1) { o.at = G.round2(x.at + Math.sign(o.at - x.at || 1) * ((x.w + o.w) / 2 + 1)); }
    G.clampOpenings(L);
    const a0 = o.at - o.w / 2, a1 = Lw - o.at - o.w / 2; tip.textContent = `${fmtLen(a0, units(), { precise: true })} from one end, ${fmtLen(a1, units(), { precise: true })} from the other`;
  }

  /* ------------------------------------------------------------ walls */
  function wallClick(p, e) {
    const from = draft ? draft.pts[draft.pts.length - 1] : null; const s = snap(p, { from }); snapInfo = s;
    if (!draft) { draft = { pts: [s.p], t: E.wallT(), ext: E.wallExt?.() || false, cur: s.p }; renderOverlay(); showTyped(); return; }
    if (G.dist(from, s.p) < 1) { endDraft(); return; }
    addSegment(from, s.p);
    if (draft && draft.pts.length >= 2 && G.dist(s.p, draft.pts[0]) < 1) { endDraft(); return; }
    if (draft) draft.pts.push(s.p);
  }
  function addSegment(a, b) {
    E.edit('Draw a wall', () => { G.addWall(lv(), a, b, { t: draft.t, ...(draft.ext ? { ext: true } : {}) }, { mkId }); }, { tidy: false });
    E.learnSignal?.('floorplan.wall');
  }
  function endDraft() { draft = null; typing = ''; showTyped(); snapInfo = null; renderOverlay(); }
  function typedLength() {
    const v = parseLen(typing, units()); typing = '';
    if (!v || v < 5) { showTyped(); E.status?.('Type a length like 3.5 or 12 ft 6 in, then press Enter.'); return; }
    if (draft) {
      const a = draft.pts[draft.pts.length - 1]; const dir = G.norm(G.sub(draft.cur || a, a)) || [1, 0];
      const b = G.rp(G.add(a, G.mul(dir, v))); addSegment(a, b); if (draft) { draft.pts.push(b); draft.cur = b; }
    } else if (rectDraft) { /* sizes for rooms are handled in typedSize */ }
    showTyped(); renderOverlay();
  }
  function typedSize() {
    const m = /^(.+?)\s*[x×*by]+\s*(.+)$/i.exec(typing.trim()); typing = '';
    const w = m && parseLen(m[1], units()), d = m && parseLen(m[2], units());
    if (!(w >= 20) || !(d >= 20) || !rectDraft) { showTyped(); E.status?.('Type the inside size like 4 x 3, then press Enter.'); return; }
    const r = rectDraft; const sx = Math.sign(r.b[0] - r.a[0]) || 1, sy = Math.sign(r.b[1] - r.a[1]) || 1;
    const b = [r.a[0] + sx * (w + r.t), r.a[1] + sy * (d + r.t)]; rectDraft = null; drag = null; makeRoom(r.a, G.rp(b), r.t); showTyped();
  }
  function makeRoom(a, b, t) {
    const pts = [a, [b[0], a[1]], b, [a[0], b[1]]].map(G.rp); const c = G.lerp(a, b, 0.5);
    E.edit('Draw a room', () => { G.addLoop(lv(), pts, { t, ...(E.wallExt?.() ? { ext: true } : {}) }, { mkId }); });
    const shapes = E.shapes(); const L = lv(); const r = L.rooms.find((x) => { const s = shapes.get(x.id); return s && G.inPoly(c, s.inner); });
    if (r) E.select([r.id]);
    E.learnSignal?.('floorplan.room');
  }
  function showTyped() {
    const t = E.tool(); const on = (t === 'wall' && draft) || (t === 'room' && rectDraft);
    if (!on || !typing) { typed.style.display = 'none'; hint.style.display = on && !typing ? '' : 'none'; if (on && !typing) { hint.textContent = t === 'wall' ? 'Type a length' : 'Type a size like 4 x 3'; placeNear(hint); } return; }
    hint.style.display = 'none'; typed.style.display = ''; typed.textContent = `${typing}▏ ⏎`; placeNear(typed);
  }
  function placeNear(node) { if (!lastP) return; const r = el.getBoundingClientRect(); const s = toScreen(lastP); node.style.left = `${Math.round(s[0] - r.left + 16)}px`; node.style.top = `${Math.round(s[1] - r.top + 18)}px`; }

  /* --------------------------------------------------- doors, windows */
  function openingAt(p) {
    const L = lv(); let best = null;
    for (const w of L.walls) { const pr = G.project(p, w.a, w.b); if (pr.tLine < 0 || pr.tLine > 1) continue; const lim = w.t / 2 + 24 / view.z; if (pr.d <= lim && (!best || pr.d < best.d)) best = { w, pr, d: pr.d }; }
    if (!best) return null;
    const { w } = best; const Lw = G.wallLen(w); const kind = E.openingKind(E.tool()); const o = M.newOpening(kind, w.id, 0, units());
    if (o.w > Lw - 6) o.w = G.round2(Math.max(40, Lw - 6));
    let at = best.pr.t * Lw; if (!lastE?.altKey) at = roundTo(at, Math.max(1, Math.min(snapStep(), 5)));
    at = clamp(at, o.w / 2 + 2, Lw - o.w / 2 - 2); o.at = G.round2(at);
    const n = G.perp(G.wallDir(w)); o.flip = G.dot(G.sub(p, G.wallAt(w, at)), n) < 0;
    const clash = Lw < o.w + 4 || L.openings.some((x) => x.wall === w.id && Math.abs(x.at - o.at) < (x.w + o.w) / 2);
    return { wall: w, opening: o, clash };
  }
  function openingClick(p, e) {
    const g = openingAt(p);
    if (!g) { E.status?.(E.tool() === 'door' ? 'Click on a wall to put a door in it.' : 'Click on a wall to put a window in it.'); return; }
    if (g.clash) { E.status?.('There is no room for it there. Try another spot on the wall.'); return; }
    E.edit(`Add ${M.OPENINGS[g.opening.kind].name.toLowerCase()}`, () => { lv().openings.push(g.opening); }, { tidy: false });
    E.select([g.opening.id]); ghost = null; E.learnSignal?.(M.isDoor(g.opening) ? 'floorplan.door' : 'floorplan.window');
    if (!e.shiftKey) E.setTool('select');
  }

  /* ---------------------------------------------------------- furniture */
  function placeGhost(type, p) {
    const it = newItem(type, p[0], p[1], units()); if (!it) return null;
    const ws = !lastE?.altKey && wallSnap(it, p); if (ws) Object.assign(it, ws); else { const q = freeSnapItem(p); it.x = q[0]; it.y = q[1]; }
    return it;
  }
  function placeItemAt(p, e) {
    const it = placeGhost(E.placing(), p); if (!it) return;
    E.edit(`Add ${itemName(it).toLowerCase()}`, () => { lv().items.push(it); }, { tidy: false });
    E.select([it.id]); E.learnSignal?.('floorplan.item');
    if (!e.shiftKey) { E.setPlacing(null); ghost = null; }
    renderOverlay();
  }
  // dragging an item from the library onto the plan
  el.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.types || [])].includes('application/x-fp-item')) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; lastE = e; const p = toPlan(e.clientX, e.clientY); lastP = p;
    const type = E.dragType?.(); if (type) { ghost = { item: placeGhost(type, p) }; renderOverlay(); }
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) { ghost = null; renderOverlay(); } });
  el.addEventListener('drop', (e) => {
    const type = e.dataTransfer?.getData('application/x-fp-item'); if (!type || !ITEMS[type]) return;
    e.preventDefault(); lastE = e; const it = placeGhost(type, toPlan(e.clientX, e.clientY)); ghost = null; if (!it) return;
    E.edit(`Add ${itemName(it).toLowerCase()}`, () => { lv().items.push(it); }, { tidy: false }); E.select([it.id]); E.learnSignal?.('floorplan.item'); el.focus({ preventScroll: true });
  });

  /* --------------------------------------------------- text, measuring */
  function addLabel(p) {
    const lb = { id: M.uid('lb'), x: G.round2(p[0]), y: G.round2(p[1]), text: 'Text', size: Math.round(Math.max(12, 14 / view.z) * 1.2) };
    E.edit('Add text', () => { lv().labels.push(lb); }, { tidy: false }); E.select([lb.id]);
    requestAnimationFrame(() => editLabel(lb));
  }
  function measureClick(p, e) {
    const s = snap(p, { from: measureDraft?.a || null });
    if (!measureDraft) { measureDraft = { a: s.p, b: s.p }; renderOverlay(); return; }
    const m = { id: M.uid('dm'), a: measureDraft.a, b: s.p, off: 0 }; measureDraft = null; snapInfo = null;
    if (G.dist(m.a, m.b) < 2) { renderOverlay(); return; }
    E.edit('Add a measurement', () => { lv().dims.push(m); }, { tidy: false }); E.select([m.id]);
    if (!e.shiftKey) E.setTool('select');
  }
  function calibrateClick(p) {
    const s = snap(p, { walls: [] });
    if (!calib) calib = {};
    if (!calib.a) { calib.a = s.p; calib.b = s.p; renderOverlay(); return; }
    const a = calib.a, b = s.p; calib = null; renderOverlay();
    if (G.dist(a, b) < 5) return;
    E.calibrated?.(a, b);
  }

  /* -------------------------------------------------- double-click, menu */
  let editing = null;
  function onDbl(e) {
    if (E.tool() !== 'select' || E.placing?.()) return;
    const p = toPlan(e.clientX, e.clientY); const hit = hitAt(p, { handles: false });
    if (hit.kind === 'room') renameRoom(hit.obj);
    else if (hit.kind === 'label') editLabel(hit.obj);
    else if (hit.kind === 'wall') E.select([hit.obj.id]);
  }
  function onMenu(e) {
    e.preventDefault(); const p = toPlan(e.clientX, e.clientY);
    if (draft) { endDraft(); return; }
    if (E.placing?.()) { E.setPlacing(null); ghost = null; renderOverlay(); return; }
    const hit = hitAt(p, { handles: false });
    if (hit.obj && !E.sel.has(hit.obj.id)) E.select([hit.obj.id]);
    if (hit.kind === 'none' && E.sel.size) E.select([]);
    E.menu?.(e, hit, p);
  }
  function inlineInput(p, value, done, { width = 160, placeholder = '' } = {}) {
    commitInline();
    const r = el.getBoundingClientRect(); const s = toScreen(p);
    const inp = h('input.fpe-inline', { value, placeholder, spellcheck: false, style: { left: `${Math.round(s[0] - r.left - width / 2)}px`, top: `${Math.round(s[1] - r.top - 15)}px`, width: `${width}px` } });
    el.appendChild(inp); inp.focus(); inp.select();
    editing = { inp, done, value };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') commitInline(); else if (ev.key === 'Escape') { editing.cancel = true; commitInline(); } });
    inp.addEventListener('blur', () => setTimeout(() => { if (editing?.inp === inp) commitInline(); }, 0));
  }
  function commitInline() {
    if (!editing) return; const { inp, done, cancel } = editing; editing = null; const v = inp.value; inp.remove();
    if (!cancel) done(v); el.focus({ preventScroll: true });
  }
  function renameRoom(r) {
    const shape = E.shapes().get(r.id); const guess = M.guessRoomName(lv(), shape, ITEMS);
    inlineInput(r.at, r.name || '', (v) => { const name = v.trim(); if (name !== (r.name || '')) E.edit('Name a room', () => { r.name = name; }, { tidy: false }); }, { placeholder: guess, width: 180 });
  }
  function editLabel(lb) {
    inlineInput([lb.x, lb.y], lb.text === 'Text' ? '' : lb.text, (v) => {
      const t = v.trim(); if (!t) { E.edit('Remove text', () => { lv().labels = lv().labels.filter((x) => x.id !== lb.id); }, { tidy: false }); return; }
      if (t !== lb.text) E.edit('Change text', () => { lb.text = t.slice(0, 200); }, { tidy: false });
    }, { placeholder: 'Type the text', width: 200 });
  }

  /* --------------------------------------------------------- keyboard */
  /** Keys for the canvas. Returns true when the key was used. */
  function key(e) {
    if (editing) return false;
    const t = E.tool(); const k = e.key;
    if ((t === 'wall' && draft) || (t === 'room' && rectDraft)) {
      if (/^[0-9.,'"½¼¾/ ]$/.test(k) || (typing && /^[a-zA-Z×*]$/.test(k) && !e.ctrlKey && !e.metaKey)) { typing += k; showTyped(); return true; }
      if (k === 'Backspace') { if (typing) { typing = typing.slice(0, -1); showTyped(); return true; } if (t === 'wall' && draft.pts.length > 1) { E.undo(); draft.pts.pop(); renderOverlay(); return true; } return true; }
      if (k === 'Enter') { if (typing) { if (t === 'wall') typedLength(); else typedSize(); } else if (t === 'wall') endDraft(); return true; }
      if (k === 'Escape') { if (typing) { typing = ''; showTyped(); return true; } if (t === 'wall') endDraft(); else { rectDraft = null; drag = null; renderOverlay(); } return true; }
    }
    if (k === 'Escape') {
      if (E.placing?.()) { E.setPlacing(null); ghost = null; renderOverlay(); return true; }
      if (measureDraft || calib) { measureDraft = null; calib = null; renderOverlay(); if (t === 'calibrate') E.setTool('select'); return true; }
      if (drag) { cancelDrag(); return true; }
      if (t !== 'select') { E.setTool('select'); return true; }
      if (E.sel.size) { E.select([]); return true; }
      return false;
    }
    return false;
  }
  function onSpace(down) { if (editing) return; space = down; svg.style.cursor = down ? 'grab' : 'default'; }

  /* ------------------------------------------------------------ wheel */
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); if (editing) commitInline(); const r = rect();
    if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022)); setZoom(view.z * k, e.clientX - r.left, e.clientY - r.top); return; }
    const mult = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? r.height : 1; let dx = e.deltaX * mult, dy = e.deltaY * mult; if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    view.x -= dx; view.y -= dy; saveView(); need = Math.max(need, 1); schedule(); E.onView?.();
  }, { passive: false });
  new ResizeObserver(() => render()).observe(el);

  return {
    el, render, renderOverlay, fit, reveal, setZoom, setView, zoom: () => view.z, view: () => ({ ...view }), zoomBy: (f) => setZoom(view.z * f),
    key, onSpace, toPlan, center: () => { const r = rect(); return toPlan(r.left + r.width / 2, r.top + r.height / 2); },
    toolChanged: () => { draft = null; rectDraft = null; measureDraft = null; calib = null; typing = ''; ghost = null; snapInfo = null; hover = null; showTyped(); tip.textContent = TIPS[E.tool()] || ''; tip.classList.remove('fpe-tip-warn'); svg.style.cursor = E.tool() === 'hand' ? 'grab' : 'default'; renderOverlay(); },
    get editing() { return !!editing; }, commitInline, renameRoom, editLabel,
    get drawing() { return !!(draft || rectDraft || measureDraft || calib || drag); },
    placeGhost, wallSnap,
  };
}
