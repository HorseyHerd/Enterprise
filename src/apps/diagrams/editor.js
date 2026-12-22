// Enterprise Diagrams: the canvas. Pan and zoom, select, move with smart guides, resize, draw lines by dragging
// from a shape's arrows, reconnect and bend lines, type into shapes, and grow mind maps and org charts with
// Tab and Enter. Drawing itself is render.js; this file is about the hands-on part.
import { h, clamp } from '../../core/dom.js';
import * as M from './model.js';
import { shapeOf, isContainer } from './shapes.js';
import { computeRoutes, fractionAt, pointAt } from './route.js';
import { pageSVG, defsSVG, contentBounds, esc } from './render.js';
import { styleOf, connStyleOf, BRANCH_TONES } from './themes.js';
import { wrap, fontCSS, LINE } from './text.js';

const NS = 'http://www.w3.org/2000/svg';
const f = (v) => Math.round(v * 100) / 100;
const MULTILINE = new Set(['note', 'sticky', 'class', 'entity', 'comment', 'person', 'lines']);
const BELOW = (n) => { const r = shapeOf(n).role; return (r === 'icon' || r === 'actor' || r === 'image' || n.shape === 'dot' || n.shape === 'target' || n.shape === 'avatar') && n.text ? 34 : 0; };
const CURSOR = { n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', ne: 'nesw-resize', sw: 'nesw-resize', nw: 'nwse-resize', se: 'nwse-resize' };

export function createEditor(E) {
  const el = h('div.dg-canvas', { tabIndex: 0 });
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'dg-svg');
  const vp = document.createElementNS(NS, 'g'); const content = document.createElementNS(NS, 'g'); const ui = document.createElementNS(NS, 'g');
  ui.setAttribute('class', 'dg-ui'); vp.append(content, ui); svg.append(vp);
  const ta = h('textarea.dg-ta', { spellcheck: true, rows: 1 }); ta.style.display = 'none';
  const tip = h('div.dg-tip'); tip.style.display = 'none';
  el.append(svg, ta, tip);

  let view = { x: 80, y: 80, z: 1 };
  let routes = new Map(); const routeCache = new Map();
  let hover = null, hoverConn = null, drag = null, editing = null, guides = [], marquee = null, dropTarget = null, portHint = null;
  let space = false, lastMarkup = '', raf = 0, lastPage = null;
  const pointers = new Map(); let pinch = null;

  /* ---------------- Coordinates ---------------- */
  const rect = () => el.getBoundingClientRect();
  const toPage = (cx, cy) => { const r = rect(); return [(cx - r.left - view.x) / view.z, (cy - r.top - view.y) / view.z]; };
  const toScreen = (px, py) => [px * view.z + view.x, py * view.z + view.y];
  const pg = () => E.page();
  const sel = () => E.sel;
  const nodeOf = (id) => (pg() ? M.nodeById(pg(), id) : null);
  const connOf = (id) => (pg() ? M.connById(pg(), id) : null);

  /* ---------------- Drawing ---------------- */
  function render() { if (!raf) raf = requestAnimationFrame(draw); }
  function draw() {
    raf = 0; const P = pg(); if (!P) { content.innerHTML = ''; ui.innerHTML = ''; return; }
    if (P !== lastPage) { lastPage = P; routeCache.clear(); restoreView(); }
    const T = E.theme();
    routes = computeRoutes(P, { cache: routeCache });
    const hide = editing ? new Set([editing.id]) : null;
    const markup = defsSVG(T) + pageSVG(P, T, { editor: true, routes, measure: E.measure, icons: E.icons(), imageUrl: E.imageUrl, hideText: hide });
    if (markup !== lastMarkup) { content.innerHTML = markup; lastMarkup = markup; }
    vp.setAttribute('transform', `translate(${f(view.x)} ${f(view.y)}) scale(${f(view.z)})`);
    el.style.backgroundColor = T.bg;
    const doc = E.doc();
    if (doc?.grid !== false) {
      let g = 10 * view.z; while (g < 9) g *= 5;
      el.style.backgroundImage = `radial-gradient(circle, ${T.grid} ${view.z > 0.6 ? 1.1 : 0.9}px, transparent 1.3px)`;
      el.style.backgroundSize = `${g * (g < 14 ? 2 : 1)}px ${g * (g < 14 ? 2 : 1)}px`; el.style.backgroundPosition = `${f(view.x)}px ${f(view.y)}px`;
    } else el.style.backgroundImage = 'none';
    el.classList.toggle('dark', !!T.dark);
    drawUI();
    if (editing) placeEditor();
  }
  const accent = () => (E.theme().dark ? '#7aa7ff' : '#2f6bff');
  function drawUI() {
    const P = pg(); if (!P) return; const z = view.z, A = accent(); let s = '';
    const px = (v) => f(v / z);
    // Selection
    const nodes = [...sel()].map(nodeOf).filter(Boolean), conns = [...sel()].map(connOf).filter(Boolean);
    for (const n of nodes) s += `<rect x="${f(n.x)}" y="${f(n.y)}" width="${f(n.w)}" height="${f(n.h)}" fill="none" stroke="${A}" stroke-width="${px(1.5)}"${n.locked ? ` stroke-dasharray="${px(4)} ${px(3)}"` : ''} rx="${px(2)}"/>`;
    if (nodes.length && !drag?.noHandles && !editing) {
      const b = M.unionBounds(nodes); const canResize = nodes.every((n) => !n.locked && shapeOf(n).role !== 'mind');
      if (nodes.length > 1) s += `<rect x="${f(b.x - 4 / z)}" y="${f(b.y - 4 / z)}" width="${f(b.w + 8 / z)}" height="${f(b.h + 8 / z)}" fill="none" stroke="${A}" stroke-width="${px(1)}" stroke-dasharray="${px(5)} ${px(4)}"/>`;
      if (canResize) for (const [d, hx, hy] of handlesOf(b)) s += `<rect data-h="rs" data-d="${d}" x="${f(hx - 4.5 / z)}" y="${f(hy - 4.5 / z)}" width="${px(9)}" height="${px(9)}" rx="${px(2)}" fill="#fff" stroke="${A}" stroke-width="${px(1.5)}" style="cursor:${CURSOR[d]}"/>`;
    }
    for (const c of conns) {
      const r = routes.get(c.id); if (!r) continue;
      const d = r.kind === 'curve' ? `M${r.pts[0].join(' ')}C${r.pts.slice(1).map((p) => p.join(' ')).join(' ')}` : 'M' + r.pts.map((p) => p.join(' ')).join('L');
      s += `<path d="${d}" fill="none" stroke="${A}" stroke-opacity="0.45" stroke-width="${px(5)}" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`;
      if (sel().size === 1 && !editing) {
        if (r.kind === 'poly' && c.route === 'ortho') for (let k = 1; k < r.pts.length - 2; k++) {
          const a = r.pts[k], b = r.pts[k + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len * z < 26) continue;
          const hz = Math.abs(a[1] - b[1]) < 0.5; const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
          s += `<rect data-h="seg" data-k="${k}" x="${f(mx - (hz ? 9 : 3.5) / z)}" y="${f(my - (hz ? 3.5 : 9) / z)}" width="${px(hz ? 18 : 7)}" height="${px(hz ? 7 : 18)}" rx="${px(3.5)}" fill="#fff" stroke="${A}" stroke-width="${px(1.5)}" style="cursor:${hz ? 'ns-resize' : 'ew-resize'}"/>`;
        }
        for (const [which, p] of [['from', r.a], ['to', r.b]]) s += `<circle data-h="ep" data-w="${which}" cx="${f(p[0])}" cy="${f(p[1])}" r="${px(5.5)}" fill="${(which === 'from' ? c.from : c.to).id ? A : '#fff'}" stroke="${(which === 'from' ? c.from : c.to).id ? '#fff' : A}" stroke-width="${px(1.6)}" style="cursor:move"/>`;
      }
    }
    // Hover: quick-connect arrows, or + on mind map and org chart topics
    const hn = hover && !drag && !editing && E.tool() === 'select' ? nodeOf(hover) : null;
    if (hn && !hn.locked && !isContainer(hn) && shapeOf(hn).role !== 'text') {
      if (M.isTree(hn)) {
        for (const [side, x, y] of plusSpots(hn)) s += `<g data-h="add" data-side="${side}" style="cursor:pointer"><circle cx="${f(x)}" cy="${f(y)}" r="${px(9)}" fill="${A}"/><path d="M${f(x - 4 / z)} ${f(y)}H${f(x + 4 / z)}M${f(x)} ${f(y - 4 / z)}V${f(y + 4 / z)}" stroke="#fff" stroke-width="${px(1.8)}" stroke-linecap="round"/></g>`;
      } else {
        const off = 16 / z, sz = 7 / z, below = BELOW(hn);
        const spots = { n: [hn.x + hn.w / 2, hn.y - off, 0, -1], s: [hn.x + hn.w / 2, hn.y + hn.h + below + off, 0, 1], e: [hn.x + hn.w + off, hn.y + hn.h / 2, 1, 0], w: [hn.x - off, hn.y + hn.h / 2, -1, 0] };
        for (const [side, [x, y, dx, dy]] of Object.entries(spots)) {
          const tipx = x + dx * sz, tipy = y + dy * sz, bx = x - dx * sz * 0.6, by = y - dy * sz * 0.6, nx = -dy * sz, ny = dx * sz;
          s += `<g data-h="qc" data-side="${side}" style="cursor:crosshair"><circle cx="${f(x)}" cy="${f(y)}" r="${px(12)}" fill="transparent"/><path d="M${f(tipx)} ${f(tipy)}L${f(bx + nx)} ${f(by + ny)}L${f(bx - nx)} ${f(by - ny)}Z" fill="${A}" fill-opacity="0.85" stroke="${A}" stroke-width="${px(1)}" stroke-linejoin="round"/></g>`;
        }
      }
    }
    if (hoverConn && !drag && !sel().has(hoverConn)) { const r = routes.get(hoverConn); if (r) s += `<path d="${r.kind === 'curve' ? `M${r.pts[0].join(' ')}C${r.pts.slice(1).map((p) => p.join(' ')).join(' ')}` : 'M' + r.pts.map((p) => p.join(' ')).join('L')}" fill="none" stroke="${A}" stroke-opacity="0.3" stroke-width="${px(4)}" pointer-events="none"/>`; }
    // While drawing a line: where it will attach
    if (drag?.kind === 'link' || drag?.kind === 'ep') {
      const t = drag.target && nodeOf(drag.target);
      if (t) { s += `<rect x="${f(t.x - 3 / z)}" y="${f(t.y - 3 / z)}" width="${f(t.w + 6 / z)}" height="${f(t.h + 6 / z)}" rx="${px(4)}" fill="${A}" fill-opacity="0.06" stroke="${A}" stroke-width="${px(1.5)}"/>`; for (const side of M.SIDES) { const [x, y] = M.portPoint(t, side); s += `<circle cx="${f(x)}" cy="${f(y)}" r="${px(drag.side === side ? 5.5 : 3.5)}" fill="${drag.side === side ? A : '#fff'}" stroke="${A}" stroke-width="${px(1.4)}"/>`; } }
      if (drag.kind === 'link') { const a = drag.fromPt, b = drag.cur; s += `<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}" stroke="${A}" stroke-width="${px(2)}" stroke-dasharray="${px(6)} ${px(4)}" fill="none"/><circle cx="${f(b[0])}" cy="${f(b[1])}" r="${px(4)}" fill="${A}"/>`; }
    }
    if (dropTarget) { const t = nodeOf(dropTarget); if (t) s += `<rect x="${f(t.x - 5 / z)}" y="${f(t.y - 5 / z)}" width="${f(t.w + 10 / z)}" height="${f(t.h + 10 / z)}" rx="${px(8)}" fill="${A}" fill-opacity="0.1" stroke="${A}" stroke-width="${px(2)}" stroke-dasharray="${px(6)} ${px(3)}"/>`; }
    for (const g of guides) s += g.x != null ? `<path d="M${f(g.x)} ${f(g.y0)}V${f(g.y1)}" stroke="#ff3d8b" stroke-width="${px(1)}"/>` : `<path d="M${f(g.x0)} ${f(g.y)}H${f(g.x1)}" stroke="#ff3d8b" stroke-width="${px(1)}"/>`;
    if (marquee) { const x = Math.min(marquee.a[0], marquee.b[0]), y = Math.min(marquee.a[1], marquee.b[1]); s += `<rect x="${f(x)}" y="${f(y)}" width="${f(Math.abs(marquee.a[0] - marquee.b[0]))}" height="${f(Math.abs(marquee.a[1] - marquee.b[1]))}" fill="${A}" fill-opacity="0.08" stroke="${A}" stroke-width="${px(1)}"/>`; }
    if (portHint) s += `<circle cx="${f(portHint[0])}" cy="${f(portHint[1])}" r="${px(5)}" fill="${A}"/>`;
    ui.innerHTML = s;
  }
  const handlesOf = (b) => [['nw', b.x, b.y], ['n', b.x + b.w / 2, b.y], ['ne', b.x + b.w, b.y], ['e', b.x + b.w, b.y + b.h / 2], ['se', b.x + b.w, b.y + b.h], ['s', b.x + b.w / 2, b.y + b.h], ['sw', b.x, b.y + b.h], ['w', b.x, b.y + b.h / 2]];
  function plusSpots(n) {
    const z = view.z, P = pg();
    if (n.tree === 'org') { const root = M.rootOf(P, n); return root.dir === 'LR' ? [['e', n.x + n.w + 16 / z, n.y + n.h / 2]] : [['s', n.x + n.w / 2, n.y + n.h + 16 / z]]; }
    if (!n.parent) return [['r', n.x + n.w + 16 / z, n.y + n.h / 2], ['l', n.x - 16 / z, n.y + n.h / 2]];
    const left = topSide(n) === 'l';
    return left ? [['l', n.x - 16 / z, n.y + n.h / 2]] : [['r', n.x + n.w + 16 / z, n.y + n.h / 2]];
  }
  function topSide(n) { const P = pg(); let cur = n, g = 0; while (cur.parent && g++ < 300) { const p = M.nodeById(P, cur.parent); if (!p) break; if (!p.parent) return cur.side || 'r'; cur = p; } return 'r'; }

  /* ---------------- View ---------------- */
  // The view (scroll and zoom) of each page is kept outside the diagram, so undo never moves it.
  function restoreView() { const P = pg(); const v = P && E.viewOf(P.id); if (v && Number.isFinite(v.z)) view = { ...v }; else fit(null); }
  function saveView() { const P = pg(); if (P) E.storeView(P.id, { x: Math.round(view.x), y: Math.round(view.y), z: Math.round(view.z * 1000) / 1000 }); E.viewChanged?.(view); }
  function setZoom(z, sx, sy) {
    const r = rect(); if (sx == null) { sx = r.width / 2; sy = r.height / 2; }
    z = clamp(z, 0.1, 4); const px0 = (sx - view.x) / view.z, py0 = (sy - view.y) / view.z;
    view.z = z; view.x = sx - px0 * z; view.y = sy - py0 * z; saveView(); render();
  }
  function fit(ids = null, { max = 1.2, pad = 60 } = {}) {
    const P = pg(); if (!P) return; const r = rect(); if (!r.width) return;
    const only = ids && ids.length ? new Set(ids) : null;
    if (!P.items.length) { view = { x: r.width / 2, y: r.height / 3, z: 1 }; saveView(); render(); return; }
    const b = contentBounds(P, routes.size ? routes : computeRoutes(P, { cache: routeCache }), only);
    const z = clamp(Math.min((r.width - pad * 2) / Math.max(b.w, 1), (r.height - pad * 2) / Math.max(b.h, 1), max), 0.1, 4);
    view = { z, x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z }; saveView(); render();
  }
  /** Scrolls so the given nodes are in view (without changing the zoom unless they don't fit). */
  function reveal(ids) {
    const P = pg(); const list = ids.map((id) => M.nodeById(P, id)).filter(Boolean); if (!list.length) return; const r = rect(); const b = M.unionBounds(list);
    const [x0, y0] = toScreen(b.x, b.y), [x1, y1] = toScreen(b.x + b.w, b.y + b.h); const m = 60;
    if (x1 - x0 > r.width - m * 2 || y1 - y0 > r.height - m * 2) { fit(ids); return; }
    let dx = 0, dy = 0; if (x0 < m) dx = m - x0; else if (x1 > r.width - m) dx = r.width - m - x1; if (y0 < m) dy = m - y0; else if (y1 > r.height - m) dy = r.height - m - y1;
    if (dx || dy) { view.x += dx; view.y += dy; saveView(); render(); }
  }

  /* ---------------- Finding what is under the pointer ---------------- */
  function hitAt(cx, cy) {
    const t = document.elementFromPoint(cx, cy); if (!t || !el.contains(t)) return { kind: 'none' };
    const hd = t.closest('[data-h]'); if (hd) return { kind: 'handle', h: hd.dataset.h, el: hd };
    const lb = t.closest('[data-label]'); if (lb) return { kind: 'label', id: lb.dataset.label };
    const g = t.closest('[data-id]'); if (g) return { kind: g.classList.contains('dc') ? 'conn' : 'node', id: g.dataset.id };
    return { kind: 'none' };
  }
  /** The topmost node at a page point (ignoring some), by geometry. */
  function nodeAtPoint(x, y, skip = new Set(), { containers = true } = {}) {
    const P = pg(); let best = null;
    for (let i = P.items.length - 1; i >= 0; i--) { const n = P.items[i]; if (skip.has(n.id)) continue; if (x >= n.x - 2 && x <= n.x + n.w + 2 && y >= n.y - 2 && y <= n.y + n.h + 2) { if (isContainer(n)) { if (containers && (!best)) best = n; continue; } return n; } }
    return best;
  }

  /* ---------------- Pointer ---------------- */
  svg.addEventListener('pointerdown', onDown);
  svg.addEventListener('pointermove', onHover);
  svg.addEventListener('pointerleave', () => { if (!drag) { hover = null; hoverConn = null; tip.style.display = 'none'; render(); } });
  svg.addEventListener('dblclick', onDbl);
  svg.addEventListener('contextmenu', (e) => {
    e.preventDefault(); if (editing) commitText();
    const hit = hitAt(e.clientX, e.clientY); const [x, y] = toPage(e.clientX, e.clientY);
    let target = null;
    if (hit.kind === 'node' || hit.kind === 'conn' || hit.kind === 'label') { const id = hit.id; if (!sel().has(id)) E.select(groupMates(id)); target = { kind: hit.kind === 'label' ? 'conn' : hit.kind, id }; }
    else { if (sel().size) E.select([]); target = { kind: 'canvas', at: [x, y] }; }
    E.menu(e, target);
  });

  function groupMates(id, alt = false) { const P = pg(); const n = M.nodeById(P, id); if (!n?.group || alt) return [id]; return P.items.filter((m) => m.group === n.group).map((m) => m.id); }

  function onHover(e) {
    if (drag || pointers.size > 1) return;
    const hit = hitAt(e.clientX, e.clientY); let cur = 'default';
    const [x, y] = toPage(e.clientX, e.clientY);
    let nh = null, ch = null;
    if (hit.kind === 'handle') { cur = hit.el.style.cursor || 'pointer'; if (hit.h === 'qc' || hit.h === 'add') nh = hover; }
    else if (hit.kind === 'node') { nh = hit.id; cur = nodeOf(hit.id)?.locked ? 'default' : 'move'; }
    else if (hit.kind === 'conn' || hit.kind === 'label') { ch = hit.id; cur = hit.kind === 'label' ? 'move' : 'pointer'; }
    else if (hover) { const n = nodeOf(hover); if (n && x > n.x - 34 / view.z && x < n.x + n.w + 34 / view.z && y > n.y - 34 / view.z && y < n.y + n.h + BELOW(n) + 34 / view.z) nh = hover; }
    if (space || E.tool() === 'hand') cur = 'grab'; else if (E.tool() === 'line') cur = 'crosshair'; else if (E.tool() !== 'select' && hit.kind !== 'handle') cur = 'copy';
    svg.style.cursor = cur;
    if (nh !== hover || ch !== hoverConn) { hover = nh; hoverConn = ch; render(); }
  }

  function onDown(e) {
    if (editing) commitText();
    el.focus({ preventScroll: true });
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pointers.size === 2) { startPinch(); return; }
    if (e.button === 2) return;
    try { svg.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const [x, y] = toPage(e.clientX, e.clientY); const P = pg(); if (!P) return;
    if (e.button === 1 || (e.button === 0 && (space || E.tool() === 'hand'))) { drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; svg.style.cursor = 'grabbing'; e.preventDefault(); return; }
    const hit = hitAt(e.clientX, e.clientY);
    if (hit.kind === 'handle') { e.preventDefault(); return startHandle(hit, e, x, y); }
    const tool = E.tool();
    if (tool === 'line') {
      const n = hit.kind === 'node' ? nodeOf(hit.id) : null;
      drag = { kind: 'link', from: n?.id || null, fromSide: 'auto', fromPt: n ? M.center(n) : [x, y], cur: [x, y], target: null, side: null, sx: e.clientX, sy: e.clientY, tool: true };
      render(); return;
    }
    if (tool !== 'select') { const made = E.placeTool(tool, [x, y]); if (made) { E.setTool('select'); editText(made.id, { fresh: true }); } return; }
    if (hit.kind === 'node') {
      const n = nodeOf(hit.id); const mates = groupMates(hit.id, e.altKey);
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const s = new Set(sel()); const on = s.has(hit.id); for (const id of mates) if (on) s.delete(id); else s.add(id); E.select([...s]); }
      else if (!sel().has(hit.id)) E.select(mates);
      if (n.locked) { drag = { kind: 'none' }; return; }
      startMove(x, y, e); return;
    }
    if (hit.kind === 'conn' || hit.kind === 'label') {
      if (e.shiftKey || e.ctrlKey || e.metaKey) { const s = new Set(sel()); if (s.has(hit.id)) s.delete(hit.id); else s.add(hit.id); E.select([...s]); }
      else if (!sel().has(hit.id) || sel().size > 1) E.select([hit.id]);
      if (hit.kind === 'label') { const c = connOf(hit.id); drag = { kind: 'label', id: hit.id, before: c.textAt ?? 0.5, moved: false, sx: e.clientX, sy: e.clientY }; }
      else drag = { kind: 'none' };
      return;
    }
    // empty canvas: marquee (or deselect)
    if (!e.shiftKey && !e.ctrlKey && !e.metaKey && sel().size) E.select([]);
    marquee = { a: [x, y], b: [x, y], add: e.shiftKey || e.ctrlKey || e.metaKey, base: new Set(sel()) };
    drag = { kind: 'marquee', sx: e.clientX, sy: e.clientY };
  }

  function startMove(x, y, e) {
    const P = pg(); const ids = new Set();
    for (const id of sel()) { const n = M.nodeById(P, id); if (!n || n.locked) continue; ids.add(id); if (isContainer(n)) for (const m of M.containedIn(P, n)) if (!m.locked) ids.add(m.id); if (M.isTree(n)) for (const d of M.subtree(P, id)) ids.add(d); }
    // connectors whose ends move along
    const orig = new Map(); for (const id of ids) { const n = M.nodeById(P, id); orig.set(id, [n.x, n.y]); }
    const connOrig = new Map(); for (const c of P.conns) connOrig.set(c.id, { pts: c.pts ? c.pts.map((p) => ({ ...p })) : null, from: c.from.id ? null : { ...c.from }, to: c.to.id ? null : { ...c.to } });
    const lead = [...sel()].map((id) => M.nodeById(P, id)).filter((n) => n && ids.has(n.id));
    drag = { kind: 'move', start: [x, y], ids, orig, connOrig, moved: false, sx: e.clientX, sy: e.clientY, box0: M.unionBounds(lead.length ? lead : [...ids].map((id) => M.nodeById(P, id))), treeNode: lead.length === 1 && M.isTree(lead[0]) && lead[0].parent ? lead[0] : null, selConns: [...sel()].filter((id) => M.connById(P, id)) };
  }

  function startHandle(hit, e, x, y) {
    const P = pg(); const hd = hit.el.dataset;
    if (hit.h === 'rs') {
      const nodes = [...sel()].map(nodeOf).filter(Boolean); const orig = new Map(nodes.map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));
      drag = { kind: 'resize', d: hd.d, box0: M.unionBounds(nodes), orig, moved: false, sx: e.clientX, sy: e.clientY, noHandles: false };
      return;
    }
    if (hit.h === 'qc') {
      const n = nodeOf(hover); if (!n) return; const side = hd.side;
      drag = { kind: 'link', from: n.id, fromSide: side, fromPt: M.portPoint(n, side), cur: [x, y], target: null, side: null, sx: e.clientX, sy: e.clientY, quick: side };
      render(); return;
    }
    if (hit.h === 'add') { const n = nodeOf(hover); if (n) { const made = E.addChild(n.id, hd.side); if (made) editText(made.id, { fresh: true }); } return; }
    if (hit.h === 'ep') {
      const c = connOf([...sel()][0]); if (!c) return;
      drag = { kind: 'ep', id: c.id, which: hd.w, before: structuredClone({ from: c.from, to: c.to, pts: c.pts }), cur: [x, y], target: null, side: null, moved: false, sx: e.clientX, sy: e.clientY };
      return;
    }
    if (hit.h === 'seg') {
      const c = connOf([...sel()][0]); const r = routes.get(c?.id); if (!c || !r) return;
      drag = { kind: 'seg', id: c.id, k: +hd.k, pts0: r.pts.map((p) => p.slice()), start: [x, y], before: c.pts ? c.pts.map((p) => ({ ...p })) : null, moved: false, sx: e.clientX, sy: e.clientY };
    }
  }

  window.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch) return doPinch();
    if (!drag) return;
    const [x, y] = toPage(e.clientX, e.clientY); const P = pg(); if (!P) return;
    const far = Math.hypot(e.clientX - (drag.sx ?? e.clientX), e.clientY - (drag.sy ?? e.clientY)) > 3;
    switch (drag.kind) {
      case 'pan': view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy; render(); return;
      case 'marquee': marquee.b = [x, y]; marqueeSelect(); render(); return;
      case 'move': if (!drag.moved && !far) return; doMove(x, y, e); return;
      case 'resize': if (!drag.moved && !far) return; doResize(x, y, e); return;
      case 'link': case 'ep': {
        drag.cur = [x, y]; if (far) drag.moved = true;
        const skip = new Set(drag.kind === 'link' ? [drag.from].filter(Boolean) : []);
        const t = nodeAtPoint(x, y, skip); drag.target = t?.id || null; drag.side = null;
        if (t) { let best = null, bd = 14 / view.z; for (const s of M.SIDES) { const [px, py] = M.portPoint(t, s); const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = s; } } drag.side = best; }
        if (drag.kind === 'ep' && drag.moved) { const c = connOf(drag.id); c[drag.which] = t ? { id: t.id, side: drag.side || 'auto' } : { x: Math.round(x), y: Math.round(y) }; delete c.pts; }
        render(); return;
      }
      case 'seg': {
        if (!drag.moved && !far) return; drag.moved = true;
        const c = connOf(drag.id); const P0 = drag.pts0.map((p) => p.slice()); const k = drag.k; const a = P0[k], b = P0[k + 1];
        const hz = Math.abs(a[1] - b[1]) < 0.5; let d = hz ? y - drag.start[1] : x - drag.start[0];
        if (E.doc()?.snap !== false) { const v = (hz ? a[1] : a[0]) + d; d = Math.round(v / 10) * 10 - (hz ? a[1] : a[0]); }
        if (hz) { a[1] += d; b[1] += d; } else { a[0] += d; b[0] += d; }
        c.pts = P0.slice(1, -1).map((p) => ({ x: Math.round(p[0]), y: Math.round(p[1]) }));
        routeCache.delete(c.id); render(); return;
      }
      case 'label': { const c = connOf(drag.id); const r = routes.get(drag.id); if (!c || !r || (!drag.moved && !far)) return; drag.moved = true; c.textAt = Math.round(fractionAt(r, x, y) * 100) / 100; render(); return; }
      default:
    }
  });
  window.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); if (pinch) { if (pointers.size < 2) { pinch = null; saveView(); } return; } if (drag) endDrag(e); });
  window.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); pinch = null; if (drag) { cancelDrag(); } });

  function marqueeSelect() {
    const P = pg(); const x0 = Math.min(marquee.a[0], marquee.b[0]), y0 = Math.min(marquee.a[1], marquee.b[1]), x1 = Math.max(marquee.a[0], marquee.b[0]), y1 = Math.max(marquee.a[1], marquee.b[1]);
    if (x1 - x0 < 2 && y1 - y0 < 2) return;
    const out = new Set(marquee.add ? marquee.base : []);
    for (const n of P.items) if (n.x >= x0 && n.y >= y0 && n.x + n.w <= x1 && n.y + n.h <= y1) out.add(n.id);
    for (const c of P.conns) { const r = routes.get(c.id); if (r && r.pts.every((p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1)) out.add(c.id); }
    E.select([...out], { quiet: true });
  }

  function doMove(x, y, e) {
    const P = pg(); drag.moved = true; hover = null;
    let dx = x - drag.start[0], dy = y - drag.start[1];
    guides = [];
    if (!e.altKey) { const s = snapMove(P, drag.box0, dx, dy); dx = s.dx; dy = s.dy; guides = s.guides; }
    for (const [id, [ox, oy]] of drag.orig) { const n = M.nodeById(P, id); if (n) { n.x = Math.round((ox + dx) * 100) / 100; n.y = Math.round((oy + dy) * 100) / 100; } }
    for (const c of P.conns) {
      const o = drag.connOrig.get(c.id); if (!o) continue;
      const a = c.from.id ? drag.ids.has(c.from.id) : drag.selConns.includes(c.id), b = c.to.id ? drag.ids.has(c.to.id) : drag.selConns.includes(c.id);
      if (o.from && a) { c.from.x = o.from.x + dx; c.from.y = o.from.y + dy; }
      if (o.to && b) { c.to.x = o.to.x + dx; c.to.y = o.to.y + dy; }
      if (o.pts) { if (a && b) c.pts = o.pts.map((p) => ({ x: p.x + dx, y: p.y + dy })); else if (a || b) delete c.pts; }
    }
    // Mind map and org chart topics: show where they would go
    dropTarget = null;
    if (drag.treeNode) { const t = nodeAtPoint(x, y, new Set(drag.ids), { containers: false }); if (t && t.tree === drag.treeNode.tree) dropTarget = t.id; }
    render();
  }
  /** Smart guides: line up with the edges and middles of nearby shapes, else snap to the grid. */
  function snapMove(P, b0, dx, dy) {
    const tol = 6 / view.z; const moving = drag.ids; const b = { x: b0.x + dx, y: b0.y + dy, w: b0.w, h: b0.h };
    const xs = [b.x, b.x + b.w / 2, b.x + b.w], ys = [b.y, b.y + b.h / 2, b.y + b.h];
    let bx = null, by = null; const guides = [];
    for (const n of P.items) {
      if (moving.has(n.id)) continue; if (Math.abs(n.x - b.x) > 1600 || Math.abs(n.y - b.y) > 1600) continue;
      const nx = [n.x, n.x + n.w / 2, n.x + n.w], ny = [n.y, n.y + n.h / 2, n.y + n.h];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
        const ddx = nx[j] - xs[i]; if (Math.abs(ddx) < tol && (bx == null || Math.abs(ddx) < Math.abs(bx.d))) bx = { d: ddx, x: nx[j], n };
        const ddy = ny[j] - ys[i]; if (Math.abs(ddy) < tol && (by == null || Math.abs(ddy) < Math.abs(by.d))) by = { d: ddy, y: ny[j], n };
      }
    }
    const snapGrid = E.doc()?.snap !== false;
    if (bx) { dx += bx.d; guides.push({ x: bx.x, y0: Math.min(bx.n.y, b.y) - 10, y1: Math.max(bx.n.y + bx.n.h, b.y + b.h) + 10 }); }
    else if (snapGrid) dx = Math.round((b0.x + dx) / 10) * 10 - b0.x;
    if (by) { dy += by.d; guides.push({ y: by.y, x0: Math.min(by.n.x, b.x) - 10, x1: Math.max(by.n.x + by.n.w, b.x + b.w) + 10 }); }
    else if (snapGrid) dy = Math.round((b0.y + dy) / 10) * 10 - b0.y;
    return { dx, dy, guides };
  }

  function doResize(x, y, e) {
    drag.moved = true; const P = pg(); const b0 = drag.box0, d = drag.d; const snapGrid = E.doc()?.snap !== false && !e.altKey;
    let x0 = b0.x, y0 = b0.y, x1 = b0.x + b0.w, y1 = b0.y + b0.h;
    const sx = snapGrid ? (v) => Math.round(v / 10) * 10 : (v) => v;
    if (d.includes('w')) x0 = Math.min(sx(x), x1 - 10); if (d.includes('e')) x1 = Math.max(sx(x), x0 + 10);
    if (d.includes('n')) y0 = Math.min(sx(y), y1 - 10); if (d.includes('s')) y1 = Math.max(sx(y), y0 + 10);
    const keep = e.shiftKey || ([...drag.orig.keys()].length === 1 && ['ellipse', 'connector', 'avatar', 'dot', 'target'].includes(nodeOf([...drag.orig.keys()][0])?.shape) && Math.abs(b0.w - b0.h) < 1 && d.length === 2);
    if (keep && d.length === 2) { const k = Math.max((x1 - x0) / b0.w, (y1 - y0) / b0.h); const w = b0.w * k, h = b0.h * k; if (d.includes('w')) x0 = x1 - w; else x1 = x0 + w; if (d.includes('n')) y0 = y1 - h; else y1 = y0 + h; }
    const kx = (x1 - x0) / b0.w, ky = (y1 - y0) / b0.h;
    for (const [id, o] of drag.orig) { const n = M.nodeById(P, id); if (!n) continue; n.x = x0 + (o.x - b0.x) * kx; n.y = y0 + (o.y - b0.y) * ky; n.w = Math.max(4, o.w * kx); n.h = Math.max(4, o.h * ky); if (shapeOf(n).role === 'text') n.fixed = true; }
    for (const c of P.conns) if ((c.from.id && drag.orig.has(c.from.id)) || (c.to.id && drag.orig.has(c.to.id))) delete c.pts;
    tip.textContent = `${Math.round(x1 - x0)} × ${Math.round(y1 - y0)}`; showTip(e);
    render();
  }
  function showTip(e) { const r = rect(); tip.style.display = 'block'; tip.style.left = `${e.clientX - r.left + 14}px`; tip.style.top = `${e.clientY - r.top + 16}px`; }

  function endDrag(e) {
    const d = drag; drag = null; guides = []; tip.style.display = 'none'; const P = pg();
    if (!d || !P) return;
    const [x, y] = toPage(e.clientX, e.clientY);
    switch (d.kind) {
      case 'pan': saveView(); svg.style.cursor = space || E.tool() === 'hand' ? 'grab' : 'default'; break;
      case 'marquee': marquee = null; E.select([...sel()]); break;
      case 'move': {
        if (!d.moved) { // a click on a selected shape inside a group selects just that shape
          const hit = hitAt(e.clientX, e.clientY); if (hit.kind === 'node' && !e.shiftKey && sel().size > 1 && !nodeOf(hit.id)?.group) E.select([hit.id]);
          break;
        }
        const after = snapshotPositions(P, d);
        restorePositions(P, d); // put things back, then apply as one undoable change
        const target = dropTarget; dropTarget = null;
        E.edit('Move', () => {
          applyPositions(P, after);
          if (d.treeNode) E.treeDrop(d.treeNode.id, target, [x, y]);
        });
        break;
      }
      case 'resize': {
        if (!d.moved) break; const after = new Map([...d.orig.keys()].map((id) => { const n = nodeOf(id); return [id, { x: n.x, y: n.y, w: n.w, h: n.h }]; }));
        for (const [id, o] of d.orig) Object.assign(nodeOf(id), o);
        E.edit('Resize', () => { for (const [id, o] of after) { const n = nodeOf(id); Object.assign(n, { x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h) }); E.afterResize?.(n); } });
        break;
      }
      case 'link': {
        const from = d.from ? nodeOf(d.from) : null;
        if (!d.moved && d.quick && from) { const made = E.quickAdd(from.id, d.quick); if (made) editText(made.id, { fresh: true }); break; }
        if (!d.moved) break;
        const t = d.target ? nodeOf(d.target) : null;
        if (t && from && t.id === from.id && !d.side) break;
        if (t || from || d.tool) {
          if (!t && from && d.quick) { const made = E.quickAdd(from.id, d.quick, [x, y]); if (made) editText(made.id, { fresh: true }); break; }
          const fromEnd = from ? { id: from.id, side: 'auto' } : { x: Math.round(d.fromPt[0]), y: Math.round(d.fromPt[1]) };
          const toEnd = t ? { id: t.id, side: d.side || 'auto' } : { x: Math.round(x), y: Math.round(y) };
          if (!from && !t && Math.hypot(x - d.fromPt[0], y - d.fromPt[1]) < 8) break;
          const c = E.connect(fromEnd, toEnd); if (c) E.select([c.id]);
        }
        break;
      }
      case 'ep': {
        if (!d.moved) break; const c = connOf(d.id); const now = structuredClone({ from: c.from, to: c.to });
        Object.assign(c, structuredClone(d.before)); if (!d.before.pts) delete c.pts;
        E.edit('Reconnect line', () => { c.from = now.from; c.to = now.to; delete c.pts; });
        break;
      }
      case 'seg': {
        if (!d.moved) break; const c = connOf(d.id); const now = c.pts; if (d.before) c.pts = d.before; else delete c.pts;
        E.edit('Bend line', () => { c.pts = now; }); break;
      }
      case 'label': { if (!d.moved) break; const c = connOf(d.id); const now = c.textAt; c.textAt = d.before; E.edit('Move label', () => { c.textAt = now; }); break; }
      default:
    }
    render();
  }
  function cancelDrag() {
    const d = drag; drag = null; guides = []; marquee = null; dropTarget = null; tip.style.display = 'none'; const P = pg();
    if (d?.kind === 'move' && d.moved) restorePositions(P, d);
    if (d?.kind === 'resize' && d.moved) for (const [id, o] of d.orig) Object.assign(nodeOf(id), o);
    if (d?.kind === 'ep' && d.moved) Object.assign(connOf(d.id), structuredClone(d.before));
    render();
  }
  function snapshotPositions(P, d) {
    const nodes = new Map(); for (const id of d.ids) { const n = M.nodeById(P, id); if (n) nodes.set(id, [Math.round(n.x), Math.round(n.y)]); }
    const conns = new Map(); for (const c of P.conns) conns.set(c.id, { pts: c.pts ? c.pts.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) : null, from: c.from.id ? null : { x: Math.round(c.from.x), y: Math.round(c.from.y) }, to: c.to.id ? null : { x: Math.round(c.to.x), y: Math.round(c.to.y) } });
    return { nodes, conns };
  }
  function restorePositions(P, d) {
    for (const [id, [ox, oy]] of d.orig) { const n = M.nodeById(P, id); if (n) { n.x = ox; n.y = oy; } }
    for (const c of P.conns) { const o = d.connOrig.get(c.id); if (!o) continue; if (o.pts) c.pts = o.pts.map((p) => ({ ...p })); else delete c.pts; if (o.from) c.from = { ...o.from }; if (o.to) c.to = { ...o.to }; }
  }
  function applyPositions(P, s) {
    for (const [id, [x, y]] of s.nodes) { const n = M.nodeById(P, id); if (n) { n.x = x; n.y = y; } }
    for (const c of P.conns) { const o = s.conns.get(c.id); if (!o) continue; if (o.pts) c.pts = o.pts; else delete c.pts; if (o.from) c.from = o.from; if (o.to) c.to = o.to; }
  }

  /* ---------------- Pinch zoom (touch screens) ---------------- */
  function startPinch() { const [a, b] = [...pointers.values()]; drag = null; marquee = null; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], view: { ...view } }; }
  function doPinch() {
    const [a, b] = [...pointers.values()]; if (!a || !b) return; const r = rect();
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const z = clamp(pinch.view.z * d / pinch.d, 0.1, 4); const sx = pinch.mid[0] - r.left, sy = pinch.mid[1] - r.top;
    const px0 = (sx - pinch.view.x) / pinch.view.z, py0 = (sy - pinch.view.y) / pinch.view.z;
    view.z = z; view.x = sx - px0 * z + (mid[0] - pinch.mid[0]); view.y = sy - py0 * z + (mid[1] - pinch.mid[1]); render();
  }

  /* ---------------- Wheel ---------------- */
  el.addEventListener('wheel', (e) => {
    e.preventDefault(); if (editing) placeEditor();
    const r = rect();
    if (e.ctrlKey || e.metaKey) { const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0022)); setZoom(view.z * k, e.clientX - r.left, e.clientY - r.top); return; }
    const mult = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? r.height : 1;
    let dx = e.deltaX * mult, dy = e.deltaY * mult; if (e.shiftKey && !dx) { dx = dy; dy = 0; }
    view.x -= dx; view.y -= dy; saveView(); render();
  }, { passive: false });

  /* ---------------- Double-click ---------------- */
  function onDbl(e) {
    const hit = hitAt(e.clientX, e.clientY); const [x, y] = toPage(e.clientX, e.clientY);
    if (hit.kind === 'conn' || hit.kind === 'label') { E.select([hit.id]); editConnLabel(hit.id, [x, y]); return; }
    if (hit.kind === 'node') {
      const n = nodeOf(hit.id); if (n.locked) return;
      if (n.shape === 'pool') { const lane = laneAt(n, x, y); if (lane.kind === 'lane') { editText(n.id, { lane: lane.i }); return; } if (lane.kind === 'title') { editText(n.id); return; } }
      if (isContainer(n) && !inBand(n, x, y)) { const made = E.placeTool('default', [x, y]); if (made) editText(made.id, { fresh: true }); return; }
      E.select([n.id]); editText(n.id); return;
    }
    if (hit.kind === 'none') { const made = E.placeTool('default', [x, y]); if (made) editText(made.id, { fresh: true }); }
  }
  function inBand(n, x, y) { const ty = y - n.y; return ty <= (n.shape === 'frame' ? 36 : n.shape === 'browser' ? 30 : 30); }
  function laneAt(n, x, y) {
    const lanes = n.lanes || []; const t = n.text ? 30 : 0, head = 32, lx = x - n.x, ly = y - n.y;
    if (n.dir === 'v') { if (ly < t) return { kind: 'title' }; if (ly < t + head) return { kind: 'lane', i: Math.min(lanes.length - 1, Math.floor(lx / (n.w / lanes.length))) }; return { kind: 'body' }; }
    if (lx < t) return { kind: 'title' }; if (lx < t + head) return { kind: 'lane', i: Math.min(lanes.length - 1, Math.floor(ly / (n.h / lanes.length))) }; return { kind: 'body' };
  }

  /* ---------------- Typing into shapes ---------------- */
  function editText(id, { fresh = false, replace = null, lane = -1 } = {}) {
    const n = nodeOf(id); if (!n) return;
    if (!sel().has(id) || sel().size !== 1) E.select([id]);
    editing = { id, kind: 'node', lane, fresh, orig: lane >= 0 ? (n.lanes?.[lane]?.name || '') : (n.text || '') };
    ta.value = replace ?? editing.orig; ta.style.display = 'block'; ta.classList.toggle('lbl', false);
    placeEditor(); render();
    ta.focus({ preventScroll: true }); if (replace == null) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function editConnLabel(id, at) {
    const c = connOf(id); if (!c) return;
    if (!c.text && at) { const r = routes.get(id); if (r) c.textAt = Math.round(fractionAt(r, at[0], at[1]) * 100) / 100; }
    editing = { id, kind: 'conn', orig: c.text || '' };
    ta.value = editing.orig; ta.style.display = 'block'; ta.classList.add('lbl'); placeEditor(); render(); ta.focus({ preventScroll: true }); ta.select();
  }
  function placeEditor() {
    if (!editing) return; const T = E.theme(); const z = view.z;
    if (editing.kind === 'conn') {
      const c = connOf(editing.id); const r = routes.get(editing.id); if (!c || !r) return;
      const st = connStyleOf(c, T); const [x, y] = pointAt(r, c.textAt ?? 0.5); const font = `400 ${st.size}px ${st.font}`;
      const ls = wrap(ta.value || ' ', 180, E.measure, font); const w = Math.max(60, Math.max(...ls.map((l) => E.measure(l, font))) + 24), hh = ls.length * st.size * LINE + 8;
      const [sx, sy] = toScreen(x, y);
      Object.assign(ta.style, { left: `${sx - w * z / 2}px`, top: `${sy - hh * z / 2}px`, width: `${w * z}px`, height: `${hh * z}px`, font: `${st.size * z}px ${st.font}, Inter, sans-serif`, lineHeight: String(LINE), textAlign: 'center', color: st.text, background: T.labelBg, padding: `${4 * z}px ${6 * z}px` });
      return;
    }
    const n = nodeOf(editing.id); if (!n) return; const S = shapeOf(n); const P = pg();
    const info = M.treeInfo(P, BRANCH_TONES).get(n.id) || {};
    const st = styleOf(n, T, info); let box, align = st.align, valign = st.valign, size = st.size, bold = st.bold, color = st.muted || st.text;
    if (editing.lane >= 0) {
      const lanes = n.lanes || []; const t = n.text ? 30 : 0;
      box = n.dir === 'v' ? { x: n.x + editing.lane * n.w / lanes.length + 6, y: n.y + t, w: n.w / lanes.length - 12, h: 32 } : { x: n.x + t, y: n.y + editing.lane * n.h / lanes.length, w: Math.max(140, n.h / lanes.length), h: 32 };
      align = 'center'; valign = 'middle'; bold = true;
    } else if (S.role === 'table') { box = { x: n.x + 8, y: n.y + 6, w: n.w - 16, h: n.h - 12 }; align = 'left'; valign = 'top'; size = Math.max(11, st.size - 1); bold = false; color = st.text; }
    else if (n.shape === 'pool') { box = n.dir === 'v' ? { x: n.x + 8, y: n.y + 2, w: n.w - 16, h: 26 } : { x: n.x, y: n.y + n.h / 2 - 14, w: Math.max(160, n.h * 0.6), h: 28 }; align = 'left'; valign = 'middle'; bold = true; }
    else { const tb = S.tb ? S.tb(n.w, n.h, n, info) : { x: 4, y: 4, w: n.w - 8, h: n.h - 8 }; box = { x: n.x + tb.x, y: n.y + tb.y, w: Math.max(tb.w, 40), h: tb.h }; }
    const font = fontCSS({ ...st, size, bold });
    const ls = wrap(ta.value || ' ', box.w, E.measure, font); const H = Math.max(ls.length, 1) * size * LINE;
    let top = box.y; if (valign === 'middle') top = box.y + (box.h - H) / 2; else if (valign === 'bottom') top = box.y + box.h - H;
    const [sx, sy] = toScreen(box.x, top);
    Object.assign(ta.style, { left: `${sx - 2}px`, top: `${sy - 1}px`, width: `${box.w * z + 4}px`, height: `${H * z + 4}px`, font: `${st.italic ? 'italic ' : ''}${bold ? 700 : 400} ${size * z}px ${st.font}, Inter, sans-serif`, lineHeight: String(LINE), textAlign: align, color, background: 'transparent', padding: '0 2px' });
  }
  ta.addEventListener('input', () => placeEditor());
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (!editing) return;
    const n = editing.kind === 'node' ? nodeOf(editing.id) : null;
    const multi = n && (MULTILINE.has(n.shape) || shapeOf(n).role === 'table');
    if (e.key === 'Escape') { e.preventDefault(); commitText(); return; }
    if (e.key === 'Tab' && n && M.isTree(n) && editing.lane < 0) { e.preventDefault(); const id = n.id; commitText(); const made = E.addChild(id); if (made) editText(made.id, { fresh: true }); return; }
    if (e.key === 'Enter' && !e.shiftKey && n && M.isTree(n) && editing.lane < 0 && !(e.ctrlKey || e.metaKey)) { e.preventDefault(); const id = n.id; commitText(); const made = n.parent ? E.addSibling(id) : E.addChild(id); if (made) editText(made.id, { fresh: true }); return; }
    if (e.key === 'Enter' && ((!e.shiftKey && !multi) || e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(); }
  });
  ta.addEventListener('blur', () => { if (editing) commitText(); });
  function commitText({ cancel = false } = {}) {
    if (!editing) return; const ed = editing; editing = null; const v = ta.value.replace(/\s+$/g, (m) => (m.includes('\n') ? '' : m)).trimEnd();
    ta.style.display = 'none';
    if (!cancel && v !== ed.orig) E.setText(ed, v);
    else if (ed.fresh && !v && ed.kind === 'node') E.freshEmpty?.(ed.id);
    render(); el.focus({ preventScroll: true });
  }

  /* ---------------- Placing from the library (drag and drop) ---------------- */
  function startPlace(item, e, ghostSVG) {
    const ghost = h('div.dg-ghost'); ghost.innerHTML = ghostSVG || ''; document.body.append(ghost);
    const move = (ev) => { ghost.style.left = `${ev.clientX - 22}px`; ghost.style.top = `${ev.clientY - 22}px`; const r = rect(); ghost.classList.toggle('in', ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom); };
    move(e);
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); ghost.remove();
      const r = rect(); const moved = Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 6;
      if (ev.clientX > r.left && ev.clientX < r.right && ev.clientY > r.top && ev.clientY < r.bottom && moved) E.placeItem(item, toPage(ev.clientX, ev.clientY));
      else if (!moved) E.placeItem(item, null);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  /* ---------------- Keys the canvas handles itself ---------------- */
  el.addEventListener('keydown', (e) => { if (e.key === ' ' && !editing) { if (!space) { space = true; svg.style.cursor = 'grab'; } e.preventDefault(); } });
  el.addEventListener('keyup', (e) => { if (e.key === ' ') { space = false; svg.style.cursor = 'default'; } });
  window.addEventListener('blur', () => { space = false; });
  new ResizeObserver(() => { if (pg() && el.clientWidth) render(); }).observe(el);

  return {
    el, render, fit, reveal, editText, editConnLabel, commitText, startPlace, cancelDrag,
    get editing() { return !!editing; }, get dragging() { return !!drag; },
    zoom: () => view.z, setZoom, zoomBy: (k) => setZoom(view.z * k),
    center: () => { const r = rect(); return toPage(r.left + r.width / 2, r.top + r.height / 2); },
    toPage, toScreen, routes: () => routes, invalidate: () => { routeCache.clear(); lastMarkup = ''; render(); },
    visibleBox: () => { const r = rect(); const [x0, y0] = toPage(r.left, r.top), [x1, y1] = toPage(r.right, r.bottom); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; },
    pageChanged: () => { lastPage = null; lastMarkup = ''; render(); },
    hoverId: () => hover,
  };
}
export { esc };
