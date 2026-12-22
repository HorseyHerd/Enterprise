// Enterprise Design: the canvas you design on. Select, move, resize and rotate with smart guides that snap
// to the page and to other things; draw shapes, lines, pen paths and freehand strokes; edit text where it
// is; crop photos; reshape drawings point by point. The app around it (design.js) owns the document,
// panels, menus and undo; this module only reads and changes items, then tells the app.
import { h, injectCSS } from '../../core/dom.js';
import { ensureFont, fontStack, nearestWeight } from '../../core/fonts.js';
import * as M from './model.js';
import * as R from './render.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DEG = Math.PI / 180;
const HANDLES = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] };
const HANDLE_ANGLE = { e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 };

const CSS = `
.dz-canvas { position: relative; overflow: hidden; background: var(--bg); background-image: radial-gradient(var(--line) 1px, transparent 1px); background-size: 22px 22px; outline: none; touch-action: none; user-select: none; }
.dz-pagewrap { position: absolute; box-shadow: 0 6px 30px rgba(0,0,0,.35), 0 0 0 1px rgba(255,255,255,.04); background: #fff; }
.dz-pagewrap.transparent { background: repeating-conic-gradient(#d9dde5 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
.dz-pagewrap > svg { display: block; width: 100%; height: 100%; overflow: hidden; }
.dz-ovl { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.dz-ovl .h { pointer-events: all; fill: #fff; stroke: var(--accent); stroke-width: 1.5; }
.dz-ovl .h:hover { fill: var(--accent); }
.dz-ovl .rot { pointer-events: all; fill: #fff; stroke: var(--accent); stroke-width: 1.5; cursor: grab; }
.dz-ovl .box { fill: none; stroke: var(--accent); stroke-width: 1.5; }
.dz-ovl .box2 { fill: none; stroke: var(--accent); stroke-width: 1; stroke-dasharray: 4 3; opacity: .9; }
.dz-ovl .hover { fill: none; stroke: var(--accent); stroke-width: 1.5; opacity: .75; }
.dz-ovl .guide { stroke: #ff3d9a; stroke-width: 1; }
.dz-ovl .marquee { fill: rgba(79,134,255,.10); stroke: var(--accent); stroke-width: 1; }
.dz-ovl .lbl rect { fill: var(--accent); } .dz-ovl .lbl text { fill: #fff; font: 600 11px Inter, sans-serif; }
.dz-ovl .pen { fill: none; stroke: var(--accent); stroke-width: 1.5; }
.dz-ovl .node { pointer-events: all; fill: #fff; stroke: var(--accent); stroke-width: 1.5; cursor: move; }
.dz-ovl .node.on { fill: var(--accent); }
.dz-ovl .hdl { pointer-events: all; fill: var(--accent); stroke: #fff; stroke-width: 1; cursor: move; }
.dz-ovl .hline { stroke: var(--accent); stroke-width: 1; }
.dz-ovl .seg { pointer-events: stroke; stroke: transparent; stroke-width: 10; fill: none; cursor: copy; }
.dz-ovl .lock { fill: var(--bg-2); stroke: var(--line-2); }
.dz-textedit { position: absolute; outline: none; white-space: pre-wrap; overflow-wrap: break-word; transform-origin: 0 0; caret-color: var(--accent); min-width: 4px; cursor: text; user-select: text; }
.dz-textedit::selection, .dz-textedit *::selection { background: rgba(79,134,255,.35); }
.dz-canvas.tool-draw { cursor: crosshair; } .dz-canvas.tool-text { cursor: text; } .dz-canvas.panning, .dz-canvas.tool-hand { cursor: grab; }
`;

export function createCanvas(opt) {
  injectCSS('design-canvas', CSS);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const pageWrap = h('div.dz-pagewrap', svg);
  const ovl = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ovl.setAttribute('class', 'dz-ovl');
  const textEl = h('div.dz-textedit', { contentEditable: 'plaintext-only', spellcheck: true, style: { display: 'none' } });
  const el = h('div.dz-canvas', { tabIndex: 0 }, pageWrap, ovl, textEl);

  let zoom = 1, panX = 0, panY = 0, needFit = true, autoFit = true; // autoFit: keep fitting the page until the user zooms or pans
  let sel = [], scope = null, hover = null, tool = 'select';
  let mode = null; // { type: 'text' | 'crop' | 'nodes' | 'pen', ... }
  let guides = [], marquee = null, label = null, live = null; // live: freehand points or pen preview
  let spaceDown = false, busy = false;
  const ghost = new Set(); const fontsSeen = new Set();

  const page = () => opt.page();
  const find = (id) => (id ? M.findItem(page(), id)?.item : null);
  const selItems = () => sel.map(find).filter(Boolean);
  const scopeItems = () => (scope ? find(scope)?.children || [] : page()?.items || []);

  /* ---------------- View ---------------- */
  function fit() {
    const r = el.getBoundingClientRect(); const pg = page(); if (!r.width || !r.height || !pg) { needFit = true; return; }
    const pad = Math.min(64, r.width * 0.06);
    zoom = clamp(Math.min((r.width - pad * 2) / pg.w, (r.height - pad * 2) / pg.h), 0.02, 8);
    panX = (r.width - pg.w * zoom) / 2; panY = (r.height - pg.h * zoom) / 2; needFit = false; autoFit = true; layout();
  }
  function zoomAt(z, cx, cy) {
    const r = el.getBoundingClientRect(); if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
    z = clamp(z, 0.02, 16); const px = (cx - panX) / zoom, py = (cy - panY) / zoom; autoFit = false;
    zoom = z; panX = cx - px * zoom; panY = cy - py * zoom; layout();
  }
  function layout() {
    const pg = page(); if (!pg) return;
    Object.assign(pageWrap.style, { left: panX + 'px', top: panY + 'px', width: pg.w * zoom + 'px', height: pg.h * zoom + 'px' });
    svg.setAttribute('viewBox', `0 0 ${pg.w} ${pg.h}`);
    if (mode?.type === 'text') placeTextEditor();
    drawOverlay(); opt.onZoom?.(zoom);
  }
  new ResizeObserver(() => { if (needFit || autoFit) fit(); else layout(); }).observe(el);
  const toPage = (e) => { const r = pageWrap.getBoundingClientRect(); return { x: (e.clientX - r.left) / zoom, y: (e.clientY - r.top) / zoom }; };
  const S = (p) => ({ x: panX + p.x * zoom, y: panY + p.y * zoom }); // page -> canvas pixels

  /* ---------------- Drawing ---------------- */
  let raf = 0;
  function render() {
    cancelAnimationFrame(raf); raf = 0;
    const pg = page(); if (!pg) return; prepare(pg);
    svg.setAttribute('viewBox', `0 0 ${pg.w} ${pg.h}`);
    svg.innerHTML = R.renderPage(pg, { idp: 'e', editor: true, zoom, assetURL: opt.assetURL, icons: opt.icons(), ghost });
    pageWrap.classList.toggle('transparent', !pg.bg || pg.bg.type === 'none');
    pageWrap.style.width = pg.w * zoom + 'px'; pageWrap.style.height = pg.h * zoom + 'px';
    drawOverlay();
  }
  const requestRender = () => { if (!raf) raf = requestAnimationFrame(render); };
  // Text boxes take the height of their text; fonts load on first use and then everything re-measures.
  function prepare(pg) {
    const groups = [];
    M.walk(pg.items, (it) => {
      if (it.type === 'group') groups.push(it);
      if (it.type !== 'text') return;
      const key = it.font + '|' + it.weight + '|' + (it.italic ? 1 : 0);
      if (!fontsSeen.has(key)) {
        fontsSeen.add(key);
        const css = `${it.italic ? 'italic ' : ''}${nearestWeight(it.font, it.weight)} 32px "${it.font}"`;
        if (!document.fonts.check(css)) ensureFont(it.font, it.weight, it.italic ? 'italic' : 'normal').then(() => { R.clearTextCache(); requestRender(); opt.onFontsLoaded?.(); });
      }
      R.fitText(it);
    });
    for (const g of groups.reverse()) M.fitGroup(g);
  }

  const ptsAttr = (pts) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  function outlineOf(it, cls) {
    if (it.type === 'line') { const a = S(M.toPage(it, ...it.pts[0])), b = S(M.toPage(it, ...it.pts[1])); return `<line class="${cls}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`; }
    if (it.type === 'group') { const b = M.aabb(it); const p = S(b); return `<rect class="${cls}" x="${p.x}" y="${p.y}" width="${b.w * zoom}" height="${b.h * zoom}"/>`; }
    return `<polygon class="${cls}" points="${ptsAttr(M.corners(it).map(S))}"/>`;
  }
  function cursorFor(name, rot) {
    const a = (((HANDLE_ANGLE[name] + rot) % 180) + 180) % 180;
    return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
  }
  function handle(name, p, rot, size = 9) { return `<rect class="h" data-h="${name}" x="${(p.x - size / 2).toFixed(1)}" y="${(p.y - size / 2).toFixed(1)}" width="${size}" height="${size}" rx="2" style="cursor:${cursorFor(name, rot)}"/>`; }
  function labelSVG() {
    if (!label) return ''; const w = label.text.length * 6.6 + 14;
    return `<g class="lbl"><rect x="${label.x - w / 2}" y="${label.y}" width="${w}" height="20" rx="5"/><text x="${label.x}" y="${label.y + 14}" text-anchor="middle">${R.esc(label.text)}</text></g>`;
  }
  function drawOverlay() {
    const out = []; const pg = page(); if (!pg) { ovl.innerHTML = ''; return; }
    if (hover && !sel.includes(hover) && !busy && !mode) { const it = find(hover); if (it) out.push(outlineOf(it, 'hover')); }
    if (scope) { const g = find(scope); if (g) out.push(outlineOf(g, 'box2')); }
    const items = selItems();
    if (mode?.type === 'nodes') out.push(nodesOverlay());
    else if (mode?.type === 'crop') out.push(cropOverlay());
    else if (mode?.type === 'text') { const it = find(mode.id); if (it) out.push(outlineOf(it, 'box')); }
    else if (items.length === 1) out.push(singleOverlay(items[0]));
    else if (items.length > 1) out.push(multiOverlay(items));
    for (const g of guides) { const a = S({ x: g.x1, y: g.y1 }), b = S({ x: g.x2, y: g.y2 }); out.push(`<line class="guide" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`); }
    if (marquee) { const a = S({ x: Math.min(marquee.x0, marquee.x1), y: Math.min(marquee.y0, marquee.y1) }); out.push(`<rect class="marquee" x="${a.x}" y="${a.y}" width="${Math.abs(marquee.x1 - marquee.x0) * zoom}" height="${Math.abs(marquee.y1 - marquee.y0) * zoom}"/>`); }
    if (live?.type === 'pencil' && live.pts.length > 1) out.push(`<polyline class="pen" style="stroke-width:${Math.max(1.5, live.width * zoom)};stroke:${live.color};opacity:.85;stroke-linecap:round;stroke-linejoin:round" points="${ptsAttr(live.pts.map(S))}"/>`);
    if (mode?.type === 'pen') out.push(penOverlay());
    if (live?.type === 'create') { const a = S({ x: live.x, y: live.y }); out.push(`<rect class="box2" x="${a.x}" y="${a.y}" width="${live.w * zoom}" height="${live.h * zoom}"/>`); }
    out.push(labelSVG());
    ovl.innerHTML = out.join('');
    void pg;
  }
  function singleOverlay(it) {
    const out = [outlineOf(it, 'box')];
    if (it.locked) { const c = S(M.corners(it)[1]); out.push(`<g transform="translate(${c.x + 4} ${c.y - 22})"><rect class="lock" width="18" height="18" rx="4"/><path d="M5.5 8V6.5a3.5 3.5 0 0 1 7 0V8M4.5 8h9v6.5h-9z" fill="none" stroke="currentColor" style="stroke:var(--text-2)" stroke-width="1.4"/></g>`); return out.join(''); }
    if (it.type === 'line') {
      const a = S(M.toPage(it, ...it.pts[0])), b = S(M.toPage(it, ...it.pts[1]));
      out.push(`<circle class="h" data-h="p0" cx="${a.x}" cy="${a.y}" r="6" style="cursor:move"/><circle class="h" data-h="p1" cx="${b.x}" cy="${b.y}" r="6" style="cursor:move"/>`);
      return out.join('');
    }
    const cs = M.corners(it).map(S); const rot = it.rot || 0;
    const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const wS = it.w * zoom, hS = it.h * zoom; const small = wS < 36 || hS < 36;
    const sides = !small && it.type !== 'icon'; const showNS = it.type !== 'text';
    out.push(handle('nw', cs[0], rot), handle('ne', cs[1], rot), handle('se', cs[2], rot), handle('sw', cs[3], rot));
    if (sides) {
      out.push(handle('e', mid(cs[1], cs[2]), rot, 8), handle('w', mid(cs[3], cs[0]), rot, 8));
      if (showNS) out.push(handle('n', mid(cs[0], cs[1]), rot, 8), handle('s', mid(cs[2], cs[3]), rot, 8));
    }
    // rotation handle, above the top edge
    const top = mid(cs[0], cs[1]); const a = (rot - 90) * DEG; const rp = { x: top.x + Math.cos(a) * 26, y: top.y + Math.sin(a) * 26 };
    out.push(`<line class="hline" x1="${top.x}" y1="${top.y}" x2="${rp.x}" y2="${rp.y}"/><circle class="rot" data-h="rot" cx="${rp.x}" cy="${rp.y}" r="6"/>`);
    return out.join('');
  }
  function multiOverlay(items) {
    const out = items.map((it) => outlineOf(it, 'box2'));
    if (items.every((it) => it.locked)) return out.join('');
    const b = M.unionBox(items); const p = S(b), w = b.w * zoom, hh = b.h * zoom;
    out.push(`<rect class="box" x="${p.x}" y="${p.y}" width="${w}" height="${hh}"/>`);
    const P = (fx, fy) => ({ x: p.x + w * fx, y: p.y + hh * fy });
    out.push(handle('nw', P(0, 0), 0), handle('ne', P(1, 0), 0), handle('se', P(1, 1), 0), handle('sw', P(0, 1), 0));
    if (w > 40 && hh > 40) out.push(handle('n', P(0.5, 0), 0, 8), handle('s', P(0.5, 1), 0, 8), handle('e', P(1, 0.5), 0, 8), handle('w', P(0, 0.5), 0, 8));
    const t = P(0.5, 0); out.push(`<line class="hline" x1="${t.x}" y1="${t.y}" x2="${t.x}" y2="${t.y - 26}"/><circle class="rot" data-h="rot" cx="${t.x}" cy="${t.y - 26}" r="6"/>`);
    return out.join('');
  }

  /* ---------------- Hit testing ---------------- */
  function hitAt(cx, cy, { includeLocked = false } = {}) {
    for (const node of document.elementsFromPoint(cx, cy)) {
      if (!svg.contains(node)) continue;
      const chain = []; let n = node.closest('[data-id]');
      while (n && svg.contains(n)) { chain.push(n.getAttribute('data-id')); n = n.parentElement?.closest('[data-id]'); }
      if (!chain.length) continue;
      let id = chain[chain.length - 1];
      if (scope) { const k = chain.indexOf(scope); if (k > 0) id = chain[k - 1]; else if (k === 0) continue; }
      const it = find(id); if (!it || it.hidden || (it.locked && !includeLocked)) continue;
      return id;
    }
    return null;
  }

  /* ---------------- Selection ---------------- */
  function select(ids, { keepScope = false } = {}) {
    ids = (ids || []).filter((id) => find(id));
    if (!keepScope && scope && ids.some((id) => !M.findItem(page(), id) || M.findItem(page(), id).parent?.id !== scope)) scope = null;
    const same = ids.length === sel.length && ids.every((id, i) => id === sel[i]);
    sel = ids; drawOverlay(); if (!same) opt.onSelection?.(sel.slice());
  }

  /* ---------------- Snapping ---------------- */
  function snapTargets(excludeIds) {
    const pg = page(); const ex = new Set(excludeIds);
    const xs = [{ v: 0, b: null }, { v: pg.w / 2, b: null }, { v: pg.w, b: null }], ys = [{ v: 0, b: null }, { v: pg.h / 2, b: null }, { v: pg.h, b: null }];
    for (const it of scopeItems()) {
      if (ex.has(it.id) || it.hidden) continue; const b = M.aabb(it);
      xs.push({ v: b.x, b }, { v: b.x + b.w / 2, b }, { v: b.x + b.w, b }); ys.push({ v: b.y, b }, { v: b.y + b.h / 2, b }, { v: b.y + b.h, b });
    }
    return { xs, ys };
  }
  // Finds the nearest target for any of the given x (or y) values within the snap distance.
  function nearest(vals, targets) {
    const T = 6 / zoom; let best = null;
    for (const v of vals) for (const t of targets) { const d = t.v - v; if (Math.abs(d) <= T && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, v: t.v }; }
    return best;
  }
  function guidesFor(box, sx, sy, targets) {
    const pg = page(); const g = [];
    if (sx) {
      const hits = targets.xs.filter((t) => Math.abs(t.v - sx.v) < 0.01); let y0 = box.y, y1 = box.y + box.h;
      for (const t of hits) { if (!t.b) { y0 = Math.min(y0, 0); y1 = Math.max(y1, pg.h); } else { y0 = Math.min(y0, t.b.y); y1 = Math.max(y1, t.b.y + t.b.h); } }
      g.push({ x1: sx.v, y1: y0, x2: sx.v, y2: y1 });
    }
    if (sy) {
      const hits = targets.ys.filter((t) => Math.abs(t.v - sy.v) < 0.01); let x0 = box.x, x1 = box.x + box.w;
      for (const t of hits) { if (!t.b) { x0 = Math.min(x0, 0); x1 = Math.max(x1, pg.w); } else { x0 = Math.min(x0, t.b.x); x1 = Math.max(x1, t.b.x + t.b.w); } }
      g.push({ x1: x0, y1: sy.v, x2: x1, y2: sy.v });
    }
    return g;
  }

  /* ---------------- Gestures ---------------- */
  function gesture(e, { move, up, threshold = 0 }) {
    const sx = e.clientX, sy = e.clientY; let started = threshold === 0; busy = true;
    try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
    const mv = (ev) => {
      if (!started) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return; started = true; }
      move(ev);
    };
    const end = (ev) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end);
      busy = false; guides = []; label = null; up?.(ev, started); drawOverlay();
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
  }
  // Remembers boxes (and children, points) so every pointer move starts from the original state.
  function snapshot(items) { return items.map((it) => ({ it, orig: JSON.parse(JSON.stringify(it)) })); }
  function restore(snap) { for (const { it, orig } of snap) { M.walk([it], () => {}); Object.assign(it, JSON.parse(JSON.stringify(orig))); } }

  function startMove(e, narrowTo = null) {
    const p0 = toPage(e); let snap = null, targets = null, began = false;
    gesture(e, {
      threshold: 3,
      move: (ev) => {
        if (!began) {
          began = true; opt.begin(ev.altKey ? 'Duplicate' : 'Move');
          if (ev.altKey) duplicateSelection(false);
          snap = snapshot(selItems().filter((it) => !it.locked)); targets = snapTargets(sel);
        }
        const p = toPage(ev); let dx = p.x - p0.x, dy = p.y - p0.y;
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        restore(snap); const box = M.unionBox(snap.map((s) => s.it)); guides = [];
        if (!(ev.ctrlKey || ev.metaKey)) {
          const sx = nearest([box.x + dx, box.x + box.w / 2 + dx, box.x + box.w + dx], targets.xs), sy = nearest([box.y + dy, box.y + box.h / 2 + dy, box.y + box.h + dy], targets.ys);
          if (sx) dx += sx.d; if (sy) dy += sy.d;
          guides = guidesFor({ x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }, sx, sy, targets);
        }
        for (const { it } of snap) M.moveItem(it, dx, dy);
        requestRender();
      },
      up: (ev, started) => { if (began) opt.changed('move'); else if (narrowTo) select([narrowTo], { keepScope: true }); requestRender(); },
    });
  }

  function startResize(e, name) {
    const items = selItems().filter((it) => !it.locked); if (!items.length) return;
    const [hx, hy] = HANDLES[name]; const corner = hx !== 0 && hy !== 0;
    opt.begin('Resize'); const snap = snapshot(items); const targets = snapTargets(sel);
    if (items.length === 1 && items[0].type !== 'group') {
      const it = items[0], o = snap[0].orig; const a = (o.rot || 0) * DEG, cs = Math.cos(a), sn = Math.sin(a);
      const c0 = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
      const anchor = { x: c0.x + (-hx * o.w / 2) * cs - (-hy * o.h / 2) * sn, y: c0.y + (-hx * o.w / 2) * sn + (-hy * o.h / 2) * cs };
      const keepDefault = corner; // corners keep the shape; hold Shift to stretch freely
      gesture(e, {
        move: (ev) => {
          const p = toPage(ev); const vx = p.x - anchor.x, vy = p.y - anchor.y;
          const lx = vx * cs + vy * sn, ly = -vx * sn + vy * cs; // in the item's own axes
          let w = hx ? Math.max(1, lx * hx) : o.w, hh = hy ? Math.max(1, ly * hy) : o.h;
          guides = [];
          if (!o.rot && !(ev.ctrlKey || ev.metaKey)) { // snap the moving edges
            if (hx) { const edge = hx > 0 ? anchor.x + w : anchor.x - w; const s = nearest([edge], targets.xs); if (s) { w = Math.max(1, w + s.d * hx); guides.push(...guidesFor({ x: Math.min(anchor.x, anchor.x + hx * w), y: o.y, w, h: o.h }, s, null, targets)); } }
            if (hy) { const edge = hy > 0 ? anchor.y + hh : anchor.y - hh; const s = nearest([edge], targets.ys); if (s) { hh = Math.max(1, hh + s.d * hy); guides.push(...guidesFor({ x: o.x, y: Math.min(anchor.y, anchor.y + hy * hh), w: o.w, h: hh }, null, s, targets)); } }
          }
          const keep = (corner && keepDefault !== ev.shiftKey) || (o.type === 'icon');
          if (keep) { const k = Math.max(hx ? w / o.w : 0, hy ? hh / o.h : 0) || 1; w = o.w * k; hh = o.h * k; }
          restore(snap); resizeTo(it, o, w, hh, !corner && o.type === 'image');
          const rotv = (vx, vy) => ({ x: vx * cs - vy * sn, y: vx * sn + vy * cs });
          let c;
          if (it.type === 'text') {
            R.fitText(it);
            if (corner) { const v = rotv(hx * it.w / 2, hy * it.h / 2); c = { x: anchor.x + v.x, y: anchor.y + v.y }; }
            else { const v = rotv(hx * (it.w - o.w) / 2, (it.h - o.h) / 2); c = { x: c0.x + v.x, y: c0.y + v.y }; } // the top edge stays put
          } else { const v = rotv(hx * w / 2, hy * hh / 2); c = { x: anchor.x + v.x, y: anchor.y + v.y }; }
          it.x = c.x - it.w / 2; it.y = c.y - it.h / 2;
          label = { x: S(p).x, y: S(p).y + 18, text: `${Math.round(it.w)} × ${Math.round(it.h)}` };
          requestRender();
        },
        up: () => { opt.changed('resize'); requestRender(); },
      });
      return;
    }
    // Several items (or a group): scale everything about the opposite side of their shared box.
    const b0 = M.unionBox(snap.map((s) => s.orig)); const anchor = { x: hx > 0 ? b0.x : hx < 0 ? b0.x + b0.w : b0.x + b0.w / 2, y: hy > 0 ? b0.y : hy < 0 ? b0.y + b0.h : b0.y + b0.h / 2 };
    gesture(e, {
      move: (ev) => {
        const p = toPage(ev); let kx = hx ? Math.max(0.01, ((p.x - anchor.x) * hx) / b0.w) : 1, ky = hy ? Math.max(0.01, ((p.y - anchor.y) * hy) / b0.h) : 1;
        if (corner !== ev.shiftKey) { const k = Math.max(hx ? kx : 0, hy ? ky : 0); kx = ky = k; } // corners keep proportions; Shift swaps that
        restore(snap); for (const { it } of snap) M.scaleItem(it, anchor.x, anchor.y, kx, ky);
        const b = M.unionBox(snap.map((s) => s.it)); label = { x: S(p).x, y: S(p).y + 18, text: `${Math.round(b.w)} × ${Math.round(b.h)}` };
        requestRender();
      },
      up: () => { opt.changed('resize'); requestRender(); },
    });
  }
  // Sets an item's size in its own axes from its original state o (text scales its font from the corners).
  function resizeTo(it, o, w, hh, cropOnly) {
    const kx = w / o.w, ky = o.h ? hh / o.h : 1; const even = Math.abs(kx - ky) < 1e-6;
    if (it.type === 'text') {
      if (even) { it.size = Math.max(1, o.size * kx); if (o.stroke) it.stroke = { ...o.stroke, width: o.stroke.width * kx }; it.w = o.w * kx; }
      else { it.w = Math.max(4, w); it.autoW = false; }
      return;
    }
    it.w = w; it.h = hh;
    if (it.type === 'line') it.pts = o.pts.map(([x, y]) => [x * kx, y * ky]);
    if (it.type === 'path') it.nodes = o.nodes.map((n) => ({ ...n, x: n.x * kx, y: n.y * ky, ix: n.ix == null ? null : n.ix * kx, iy: n.iy == null ? null : n.iy * ky, ox: n.ox == null ? null : n.ox * kx, oy: n.oy == null ? null : n.oy * ky }));
    if (it.type === 'image') { if (cropOnly) { it.crop = { ...o.crop }; M.fitCrop(it, true); } else if (!even) M.fitCrop(it, true); }
    if (even && o.stroke && it.type !== 'icon') it.stroke = { ...o.stroke, width: o.stroke.width * kx };
    if (even && (it.type === 'shape' || it.type === 'image')) it.radius = (o.radius || 0) * kx;
    if (even && o.shadow) it.shadow = { ...o.shadow, x: o.shadow.x * kx, y: o.shadow.y * kx, blur: o.shadow.blur * kx };
  }

  function startRotate(e) {
    const items = selItems().filter((it) => !it.locked); if (!items.length) return;
    opt.begin('Rotate'); const snap = snapshot(items);
    const single = items.length === 1 && items[0].type !== 'group';
    const b = M.unionBox(items); const c = single ? M.center(items[0]) : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const p0 = toPage(e); const a0 = Math.atan2(p0.y - c.y, p0.x - c.x); const base = single ? items[0].rot || 0 : 0;
    gesture(e, {
      move: (ev) => {
        const p = toPage(ev); let da = (Math.atan2(p.y - c.y, p.x - c.x) - a0) / DEG; let total = base + da;
        if (ev.shiftKey) total = Math.round(total / 15) * 15; else { const r = Math.round(total / 90) * 90; if (Math.abs(total - r) < 3) total = r; }
        da = total - base;
        restore(snap);
        if (single) items[0].rot = M.normDeg(total); else for (const { it } of snap) M.rotateItem(it, c.x, c.y, da);
        label = { x: S(p).x, y: S(p).y + 18, text: `${Math.round(M.normDeg(total))}°` };
        requestRender();
      },
      up: () => { opt.changed('rotate'); requestRender(); },
    });
  }
  function startEndpoint(e, k) {
    const it = selItems()[0]; if (!it || it.type !== 'line') return; opt.begin('Edit line');
    gesture(e, {
      move: (ev) => {
        let p = toPage(ev); const other = M.toPage(it, ...it.pts[1 - k]);
        if (ev.shiftKey) { const a = Math.round(Math.atan2(p.y - other.y, p.x - other.x) / (15 * DEG)) * 15 * DEG, L = Math.hypot(p.x - other.x, p.y - other.y); p = { x: other.x + Math.cos(a) * L, y: other.y + Math.sin(a) * L }; }
        const l = M.toLocal(it, p.x, p.y); it.pts[k] = [l.x, l.y]; M.normalizeLine(it);
        label = { x: S(p).x, y: S(p).y + 18, text: `${Math.round(Math.hypot(p.x - other.x, p.y - other.y))} px` };
        requestRender();
      },
      up: () => { opt.changed('line'); requestRender(); },
    });
  }
  function startMarquee(e, add) {
    const p0 = toPage(e); const base = add ? sel.slice() : [];
    gesture(e, {
      threshold: 3,
      move: (ev) => {
        const p = toPage(ev); marquee = { x0: p0.x, y0: p0.y, x1: p.x, y1: p.y };
        const x0 = Math.min(p0.x, p.x), x1 = Math.max(p0.x, p.x), y0 = Math.min(p0.y, p.y), y1 = Math.max(p0.y, p.y);
        const hits = scopeItems().filter((it) => { if (it.hidden || it.locked) return false; const b = M.aabb(it); return b.x < x1 && b.x + b.w > x0 && b.y < y1 && b.y + b.h > y0; }).map((it) => it.id);
        select([...new Set([...base, ...hits])], { keepScope: true });
      },
      up: (ev, started) => { marquee = null; if (!started && !add) select([]); drawOverlay(); },
    });
  }
  function startPan(e) {
    const x0 = panX, y0 = panY, sx = e.clientX, sy = e.clientY; el.classList.add('panning');
    gesture(e, { move: (ev) => { panX = x0 + ev.clientX - sx; panY = y0 + ev.clientY - sy; autoFit = false; layout(); }, up: () => el.classList.remove('panning') });
  }

  /* ---------------- Creating things ---------------- */
  function startCreate(e) {
    const p0 = toPage(e); const pg = page(); const def = Math.round(Math.min(pg.w, pg.h) * 0.25);
    if (tool === 'pencil') return startPencil(e);
    if (tool === 'pen') return penDown(e);
    gesture(e, {
      move: (ev) => {
        const p = toPage(ev);
        if (tool === 'line' || tool === 'arrow') {
          let q = p; if (ev.shiftKey) { const a = Math.round(Math.atan2(p.y - p0.y, p.x - p0.x) / (15 * DEG)) * 15 * DEG, L = Math.hypot(p.x - p0.x, p.y - p0.y); q = { x: p0.x + Math.cos(a) * L, y: p0.y + Math.sin(a) * L }; }
          live = { type: 'create', x: Math.min(p0.x, q.x), y: Math.min(p0.y, q.y), w: Math.abs(q.x - p0.x), h: Math.abs(q.y - p0.y), a: p0, b: q };
        } else {
          let w = Math.abs(p.x - p0.x), hh = Math.abs(p.y - p0.y); if (ev.shiftKey) w = hh = Math.max(w, hh);
          let x = p.x < p0.x ? p0.x - w : p0.x, y = p.y < p0.y ? p0.y - hh : p0.y;
          if (ev.altKey) { x = p0.x - w; y = p0.y - hh; w *= 2; hh *= 2; }
          live = { type: 'create', x, y, w, h: hh };
        }
        drawOverlay();
      },
      up: (ev, started) => {
        const L = live; live = null; const drew = L && (L.w > 4 || L.h > 4);
        let item;
        if (tool === 'text') {
          item = opt.makeItem('text', drew ? { x: L.x, y: L.y, w: Math.max(40, L.w), autoW: false } : { x: p0.x, y: p0.y, autoW: true });
          opt.add(item); setTool('select'); select([item.id]); startTextEdit(item.id, { selectAll: true }); return;
        }
        if (tool === 'line' || tool === 'arrow') {
          const a = drew ? L.a : { x: p0.x - def / 2, y: p0.y }, b = drew ? L.b : { x: p0.x + def / 2, y: p0.y };
          item = opt.makeItem('line', { x: 0, y: 0, pts: [[a.x, a.y], [b.x, b.y]], end: tool === 'arrow' ? 'arrow' : 'none' }); M.normalizeLine(item);
        } else {
          const kind = tool.startsWith('shape:') ? tool.slice(6) : 'rect';
          const box = drew ? L : { x: p0.x - def / 2, y: p0.y - def / 2, w: def, h: def };
          item = opt.makeItem('shape', { shape: kind, ...box });
        }
        opt.add(item); setTool('select'); select([item.id]);
      },
    });
  }
  function startPencil(e) {
    const s = opt.pencil?.() || { color: '#16181d', width: 6 };
    live = { type: 'pencil', pts: [toPage(e)], color: s.color, width: s.width };
    gesture(e, {
      move: (ev) => { const p = toPage(ev), last = live.pts[live.pts.length - 1]; if (Math.hypot(p.x - last.x, p.y - last.y) * zoom > 1.5) { live.pts.push(p); drawOverlay(); } },
      up: () => {
        const L = live; live = null; if (!L || L.pts.length < 2) { drawOverlay(); return; }
        const pts = M.simplify(L.pts, 1.2 / zoom); const item = opt.makeItem('path', { x: 0, y: 0, w: 1, h: 1, nodes: M.smoothNodes(pts, false, 0.5), closed: false, fill: { type: 'none' }, stroke: { color: L.color, width: L.width, dash: 'solid' }, name: 'Drawing' });
        M.normalizePath(item); opt.add(item, { keepTool: true }); select([item.id]);
      },
    });
  }
  // The pen: click for corners, drag for curves, click the first point to close, Enter or double-click to finish.
  function penDown(e) {
    const p = toPage(e);
    if (!mode || mode.type !== 'pen') mode = { type: 'pen', nodes: [], cursor: p };
    const ns = mode.nodes;
    if (ns.length > 2) { const f0 = S(ns[0]), q = S(p); if (Math.hypot(f0.x - q.x, f0.y - q.y) < 9) { finishPen(true); return; } }
    const node = { x: p.x, y: p.y, ix: null, iy: null, ox: null, oy: null }; ns.push(node);
    gesture(e, {
      move: (ev) => { const q = toPage(ev); if (Math.hypot(q.x - p.x, q.y - p.y) * zoom < 3) return; node.ox = q.x; node.oy = q.y; node.ix = 2 * p.x - q.x; node.iy = 2 * p.y - q.y; mode.cursor = q; drawOverlay(); },
      up: () => drawOverlay(),
    });
    drawOverlay();
  }
  function finishPen(closed = false) {
    if (mode?.type !== 'pen') return; const ns = mode.nodes; mode = null;
    if (ns.length < 2) { drawOverlay(); return; }
    const item = opt.makeItem('path', { x: 0, y: 0, w: 1, h: 1, nodes: ns.map((n) => ({ ...n })), closed, name: closed ? 'Shape' : 'Path' });
    if (closed) { item.fill = { type: 'solid', color: opt.accentColor?.() || '#4f86ff' }; item.stroke = null; }
    M.normalizePath(item); opt.add(item); setTool('select'); select([item.id]);
  }
  function penOverlay() {
    const ns = mode.nodes; if (!ns.length) return '';
    const sp = (n) => ({ ...S(n), ix: n.ix == null ? null : S({ x: n.ix, y: n.iy }).x, iy: n.iy == null ? null : S({ x: n.ix, y: n.iy }).y, ox: n.ox == null ? null : S({ x: n.ox, y: n.oy }).x, oy: n.oy == null ? null : S({ x: n.ox, y: n.oy }).y });
    const sn = ns.map(sp); let out = `<path class="pen" d="${M.pathD(sn, false)}"/>`;
    const last = sn[sn.length - 1]; if (mode.cursor) { const c = S(mode.cursor); out += `<line class="pen" style="opacity:.5" x1="${last.x}" y1="${last.y}" x2="${c.x}" y2="${c.y}"/>`; }
    sn.forEach((n, i) => { if (n.ox != null) out += `<line class="hline" x1="${n.ix}" y1="${n.iy}" x2="${n.ox}" y2="${n.oy}"/><circle class="hdl" cx="${n.ox}" cy="${n.oy}" r="3"/>`; out += `<rect class="node${i === 0 ? ' on' : ''}" x="${n.x - 4}" y="${n.y - 4}" width="8" height="8"/>`; });
    return out;
  }

  /* ---------------- Editing text in place ---------------- */
  let textBegan = false;
  function placeTextEditor() {
    const it = find(mode?.id); if (!it) return;
    const c = S({ x: it.x, y: it.y });
    const fill = it.fill?.type === 'solid' ? it.fill.color : null;
    Object.assign(textEl.style, {
      display: 'block', left: c.x + 'px', top: c.y + 'px', width: it.autoW ? 'auto' : it.w * zoom + 'px', minWidth: it.autoW ? '8px' : '', whiteSpace: it.autoW ? 'pre' : 'pre-wrap',
      transform: `translate(${it.w * zoom / 2}px, ${it.h * zoom / 2}px) rotate(${it.rot || 0}deg) translate(${-it.w * zoom / 2}px, ${-it.h * zoom / 2}px)`,
      fontFamily: fontStack(it.font), fontSize: it.size * zoom + 'px', fontWeight: String(nearestWeight(it.font, it.weight)), fontStyle: it.italic ? 'italic' : 'normal',
      letterSpacing: (it.spacing || 0) * it.size * zoom + 'px', lineHeight: String(it.lineHeight || 1.2), textAlign: it.align || 'left',
      textTransform: it.case === 'upper' ? 'uppercase' : it.case === 'lower' ? 'lowercase' : it.case === 'title' ? 'capitalize' : 'none',
      color: fill || 'transparent', background: fill ? 'transparent' : R.paintCSS(it.fill), webkitBackgroundClip: fill ? '' : 'text', backgroundClip: fill ? '' : 'text',
      textDecoration: it.underline ? 'underline' : 'none', webkitTextStroke: it.stroke?.width ? `${it.stroke.width * zoom * 0.5}px ${it.stroke.color}` : '',
    });
  }
  function startTextEdit(id, { selectAll = true } = {}) {
    const it = find(id); if (!it || it.type !== 'text' || it.locked) return;
    if (mode) exitMode();
    mode = { type: 'text', id }; textBegan = false; ghost.add(id);
    textEl.textContent = it.text; placeTextEditor(); render();
    textEl.focus();
    const r = document.createRange(); r.selectNodeContents(textEl); if (!selectAll) r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    opt.onMode?.('text');
  }
  textEl.addEventListener('input', () => {
    const it = find(mode?.id); if (!it) return;
    if (!textBegan) { opt.begin('Edit text'); textBegan = true; }
    it.text = textEl.innerText.replace(/\n$/, ''); R.fitText(it); placeTextEditor(); drawOverlay(); opt.onTextInput?.(it);
  });
  textEl.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); exitMode(); el.focus(); }
    if ((e.ctrlKey || e.metaKey) && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); opt.onTextShortcut?.(e.key.toLowerCase()); }
  });
  textEl.addEventListener('blur', () => { setTimeout(() => { if (mode?.type === 'text' && document.activeElement !== textEl && !opt.keepTextEditing?.()) exitMode(); }, 0); });
  textEl.addEventListener('paste', (e) => { e.preventDefault(); const t = e.clipboardData.getData('text/plain'); document.execCommand('insertText', false, t); });
  function commitText() {
    const it = find(mode.id); ghost.delete(mode.id); textEl.style.display = 'none';
    if (it) {
      const t = textEl.innerText.replace(/\n$/, '');
      if (!t.trim()) { if (!textBegan) opt.begin('Delete text'); opt.remove([it.id]); sel = sel.filter((x) => x !== it.id); }
      else if (t !== it.text) { if (!textBegan) opt.begin('Edit text'); it.text = t; R.fitText(it); }
    }
    mode = null; opt.changed('text'); render(); opt.onMode?.(null); opt.onSelection?.(sel.slice());
  }

  /* ---------------- Cropping photos ---------------- */
  function enterCrop(id) {
    const it = find(id); if (!it || it.type !== 'image' || !it.asset || it.locked) return;
    if (mode) exitMode(); opt.begin('Crop photo'); mode = { type: 'crop', id }; select([id]); drawOverlay(); opt.onMode?.('crop');
  }
  function imageRect(it) { const c = it.crop; const IW = it.w / c.w, IH = it.h / c.h; return { x: -c.x * IW, y: -c.y * IH, w: IW, h: IH }; } // in the item's local box
  function cropOverlay() {
    const it = find(mode.id); if (!it) return '';
    const r = imageRect(it); const url = opt.assetURL(it.asset);
    const c = S(M.center(it)); const tf = `translate(${c.x} ${c.y}) rotate(${it.rot || 0}) scale(${zoom}) translate(${-it.w / 2} ${-it.h / 2})`;
    let out = `<g transform="${tf}"><image href="${R.esc(url || '')}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" preserveAspectRatio="none" opacity=".38"/><rect class="box2" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" style="stroke-width:${1 / zoom}"/></g>`;
    out += outlineOf(it, 'box');
    if (!it.rot) { const cs = M.corners(it).map(S); out += handle('nw', cs[0], 0) + handle('ne', cs[1], 0) + handle('se', cs[2], 0) + handle('sw', cs[3], 0); }
    return out;
  }
  function cropPan(e) {
    const it = find(mode.id); const p0 = toPage(e); const c0 = { ...it.crop };
    gesture(e, { move: (ev) => { const p = toPage(ev); const l0 = M.toLocal(it, p0.x, p0.y), l1 = M.toLocal(it, p.x, p.y); const IW = it.w / c0.w, IH = it.h / c0.h; it.crop = { ...c0, x: clamp(c0.x - (l1.x - l0.x) / IW, 0, 1 - c0.w), y: clamp(c0.y - (l1.y - l0.y) / IH, 0, 1 - c0.h) }; requestRender(); }, up: () => opt.changed('crop') });
  }
  function cropFrame(e, name) { // resize the frame; the photo stays where it is
    const it = find(mode.id); const o = JSON.parse(JSON.stringify(it)); const [hx, hy] = HANDLES[name];
    const IW = o.w / o.crop.w, IH = o.h / o.crop.h, IX = o.x - o.crop.x * IW, IY = o.y - o.crop.y * IH;
    gesture(e, {
      move: (ev) => {
        const p = toPage(ev); let x0 = o.x, y0 = o.y, x1 = o.x + o.w, y1 = o.y + o.h;
        if (hx < 0) x0 = clamp(p.x, IX, x1 - 4); if (hx > 0) x1 = clamp(p.x, x0 + 4, IX + IW);
        if (hy < 0) y0 = clamp(p.y, IY, y1 - 4); if (hy > 0) y1 = clamp(p.y, y0 + 4, IY + IH);
        Object.assign(it, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, crop: { x: (x0 - IX) / IW, y: (y0 - IY) / IH, w: (x1 - x0) / IW, h: (y1 - y0) / IH } });
        requestRender();
      },
      up: () => opt.changed('crop'),
    });
  }
  function cropZoom(e) {
    const it = find(mode.id); const k = Math.exp(e.deltaY * 0.0015); const c = it.crop;
    const nw = clamp(c.w * k, 0.02, 1), nh = clamp(c.h * k * 1, 0.02, 1); const s = Math.min(nw / c.w, nh / c.h);
    const w2 = c.w * s, h2 = c.h * s; if (w2 > 1 || h2 > 1) return;
    const cx = c.x + c.w / 2, cy = c.y + c.h / 2; it.crop = { x: clamp(cx - w2 / 2, 0, 1 - w2), y: clamp(cy - h2 / 2, 0, 1 - h2), w: w2, h: h2 };
    requestRender(); opt.changed('crop');
  }

  /* ---------------- Reshaping drawings point by point ---------------- */
  function enterNodes(id) {
    const it = find(id); if (!it || it.type !== 'path' || it.locked) return;
    if (mode) exitMode(); mode = { type: 'nodes', id, sel: null }; select([id]); drawOverlay(); opt.onMode?.('nodes');
  }
  function nodesOverlay() {
    const it = find(mode.id); if (!it) return '';
    const P = (x, y) => S(M.toPage(it, x, y));
    const sn = it.nodes.map((n) => ({ ...P(n.x, n.y), i: n.ix == null ? null : P(n.ix, n.iy), o: n.ox == null ? null : P(n.ox, n.oy) }));
    const d = M.pathD(sn.map((n) => ({ x: n.x, y: n.y, ix: n.i?.x ?? null, iy: n.i?.y ?? null, ox: n.o?.x ?? null, oy: n.o?.y ?? null })), it.closed);
    let out = `<path class="pen" d="${d}"/><path class="seg" data-h="seg" d="${d}"/>`;
    sn.forEach((n, i) => {
      const show = mode.sel === i || mode.sel === i - 1 || mode.sel === i + 1 || (it.closed && (mode.sel === 0 && i === sn.length - 1 || mode.sel === sn.length - 1 && i === 0));
      if (show && n.i) out += `<line class="hline" x1="${n.x}" y1="${n.y}" x2="${n.i.x}" y2="${n.i.y}"/><circle class="hdl" data-h="i${i}" cx="${n.i.x}" cy="${n.i.y}" r="4"/>`;
      if (show && n.o) out += `<line class="hline" x1="${n.x}" y1="${n.y}" x2="${n.o.x}" y2="${n.o.y}"/><circle class="hdl" data-h="o${i}" cx="${n.o.x}" cy="${n.o.y}" r="4"/>`;
    });
    sn.forEach((n, i) => { out += `<rect class="node${mode.sel === i ? ' on' : ''}" data-h="n${i}" x="${n.x - 4.5}" y="${n.y - 4.5}" width="9" height="9" rx="1"/>`; });
    return out;
  }
  function nodeDrag(e, kind, i) {
    const it = find(mode.id); mode.sel = i; opt.begin('Edit points'); const o = JSON.parse(JSON.stringify(it.nodes[i])); const l0 = M.toLocal(it, ...Object.values(toPage(e)));
    gesture(e, {
      move: (ev) => {
        const p = toPage(ev); const l = M.toLocal(it, p.x, p.y); const dx = l.x - l0.x, dy = l.y - l0.y; const n = it.nodes[i];
        if (kind === 'n') Object.assign(n, { x: o.x + dx, y: o.y + dy, ix: o.ix == null ? null : o.ix + dx, iy: o.iy == null ? null : o.iy + dy, ox: o.ox == null ? null : o.ox + dx, oy: o.oy == null ? null : o.oy + dy });
        else {
          const [k, kk] = kind === 'o' ? ['o', 'i'] : ['i', 'o']; n[k + 'x'] = l.x; n[k + 'y'] = l.y;
          if (!ev.altKey && n[kk + 'x'] != null) { const len = Math.hypot(o[kk + 'x'] - o.x, o[kk + 'y'] - o.y); const vx = n.x - l.x, vy = n.y - l.y, L = Math.hypot(vx, vy) || 1; n[kk + 'x'] = n.x + vx / L * len; n[kk + 'y'] = n.y + vy / L * len; }
        }
        drawOverlay(); requestRender();
      },
      up: () => { M.normalizePath(it); opt.changed('nodes'); requestRender(); },
    });
    drawOverlay();
  }
  function toggleNodeSmooth(i) {
    const it = find(mode.id); const n = it.nodes[i]; if (!n) return; opt.begin('Edit points');
    if (n.ix != null || n.ox != null) Object.assign(n, { ix: null, iy: null, ox: null, oy: null });
    else {
      const N = it.nodes.length; const a = it.nodes[(i - 1 + N) % N], b = it.nodes[(i + 1) % N]; const vx = (b.x - a.x) / 6, vy = (b.y - a.y) / 6;
      const first = !it.closed && i === 0, last = !it.closed && i === N - 1;
      Object.assign(n, { ix: first ? null : n.x - vx, iy: first ? null : n.y - vy, ox: last ? null : n.x + vx, oy: last ? null : n.y + vy });
    }
    M.normalizePath(it); opt.changed('nodes'); requestRender();
  }
  function insertNode(e) {
    const it = find(mode.id); const p = toPage(e); const l = M.toLocal(it, p.x, p.y);
    const N = it.nodes.length, segs = it.closed ? N : N - 1; let best = null;
    for (let s = 0; s < segs; s++) { const a = it.nodes[s], b = it.nodes[(s + 1) % N]; for (let k = 1; k < 40; k++) { const t = k / 40, q = M.bezierPoint(a, b, t); const d = Math.hypot(q.x - l.x, q.y - l.y); if (!best || d < best.d) best = { d, s, t }; } }
    if (!best) return; opt.begin('Add point');
    const a = it.nodes[best.s], b = it.nodes[(best.s + 1) % N], t = best.t;
    const lerp = (p, q) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
    const P0 = { x: a.x, y: a.y }, P1 = { x: a.ox ?? a.x, y: a.oy ?? a.y }, P2 = { x: b.ix ?? b.x, y: b.iy ?? b.y }, P3 = { x: b.x, y: b.y };
    const A = lerp(P0, P1), B = lerp(P1, P2), C = lerp(P2, P3), D = lerp(A, B), E = lerp(B, C), F = lerp(D, E);
    const curved = a.ox != null || b.ix != null;
    if (curved) { a.ox = A.x; a.oy = A.y; b.ix = C.x; b.iy = C.y; }
    const node = curved ? { x: F.x, y: F.y, ix: D.x, iy: D.y, ox: E.x, oy: E.y } : { x: F.x, y: F.y, ix: null, iy: null, ox: null, oy: null };
    it.nodes.splice(best.s + 1, 0, node); mode.sel = best.s + 1; opt.changed('nodes'); requestRender();
  }
  function deleteNode() {
    const it = find(mode?.id); if (!it || mode.sel == null || it.nodes.length <= 2) return false;
    opt.begin('Delete point'); it.nodes.splice(mode.sel, 1); mode.sel = null; M.normalizePath(it); opt.changed('nodes'); requestRender(); return true;
  }

  function exitMode() {
    if (!mode) return;
    if (mode.type === 'text') { commitText(); return; }
    if (mode.type === 'pen') { finishPen(false); return; }
    if (mode.type === 'crop') opt.changed('crop');
    mode = null; drawOverlay(); opt.onMode?.(null);
  }

  /* ---------------- Events ---------------- */
  el.addEventListener('pointerdown', (e) => {
    if (e.target === textEl || textEl.contains(e.target)) return;
    el.focus({ preventScroll: true });
    if (e.button === 1 || (e.button === 0 && (spaceDown || tool === 'hand'))) { e.preventDefault(); startPan(e); return; }
    if (e.button !== 0) return;
    if (mode?.type === 'text') { commitText(); }
    const hd = e.target.closest?.('[data-h]')?.getAttribute('data-h');
    if (mode?.type === 'nodes') {
      if (hd && /^[nio]\d+$/.test(hd)) { nodeDrag(e, hd[0], +hd.slice(1)); return; }
      if (hd === 'seg') { insertNode(e); return; }
      const id = hitAt(e.clientX, e.clientY); if (id === mode.id) { mode.sel = null; drawOverlay(); return; }
      exitMode();
    }
    if (mode?.type === 'crop') {
      if (hd && HANDLES[hd]) { cropFrame(e, hd); return; }
      const id = hitAt(e.clientX, e.clientY, { includeLocked: true }); const it = find(mode.id);
      const l = it && M.toLocal(it, ...Object.values(toPage(e))); const r = it && imageRect(it);
      if (id === mode.id || (r && l.x >= r.x && l.y >= r.y && l.x <= r.x + r.w && l.y <= r.y + r.h)) { cropPan(e); return; }
      exitMode();
    }
    if (hd === 'rot') { startRotate(e); return; }
    if (hd === 'p0' || hd === 'p1') { startEndpoint(e, +hd[1]); return; }
    if (hd && HANDLES[hd]) { startResize(e, hd); return; }
    if (tool !== 'select') { startCreate(e); return; }
    const id = hitAt(e.clientX, e.clientY);
    if (id) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) { select(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id], { keepScope: true }); if (sel.includes(id)) startMove(e); return; }
      // a plain click on one of several selected things selects just that one (a drag moves them all)
      const narrow = sel.includes(id) && sel.length > 1 ? id : null;
      if (!sel.includes(id)) select([id], { keepScope: true });
      startMove(e, narrow); return;
    }
    // inside a group but clicked outside it: leave the group
    if (scope) { scope = null; }
    startMarquee(e, e.shiftKey || e.ctrlKey || e.metaKey);
  });
  el.addEventListener('dblclick', (e) => {
    if (textEl.contains(e.target)) return;
    if (mode?.type === 'pen') { mode.nodes.pop(); finishPen(false); return; }
    if (mode?.type === 'nodes') { const hd = e.target.closest?.('[data-h]')?.getAttribute('data-h'); if (hd && /^n\d+$/.test(hd)) { toggleNodeSmooth(+hd.slice(1)); return; } exitMode(); return; }
    if (mode?.type === 'crop') { exitMode(); return; }
    const id = hitAt(e.clientX, e.clientY); const it = find(id);
    if (!it) { if (scope) { scope = null; select([]); } return; }
    if (it.type === 'group') { scope = it.id; const inner = hitAt(e.clientX, e.clientY); if (inner) select([inner], { keepScope: true }); else drawOverlay(); return; }
    if (it.type === 'text') startTextEdit(id, { selectAll: false });
    else if (it.type === 'image') { if (it.asset) enterCrop(id); else opt.onEmptyFrame?.(id); }
    else if (it.type === 'path') enterNodes(id);
  });
  el.addEventListener('pointermove', (e) => {
    if (busy || e.buttons) return;
    if (mode?.type === 'pen') { mode.cursor = toPage(e); drawOverlay(); return; }
    if (tool !== 'select' || mode) return;
    const id = hitAt(e.clientX, e.clientY); if (id !== hover) { hover = id; drawOverlay(); }
  });
  el.addEventListener('pointerleave', () => { if (hover) { hover = null; drawOverlay(); } });
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (mode?.type === 'crop' && !(e.ctrlKey || e.metaKey)) { cropZoom(e); return; }
    const r = el.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
    else { panX -= e.shiftKey ? e.deltaY : e.deltaX; panY -= e.shiftKey ? 0 : e.deltaY; autoFit = false; layout(); }
  }, { passive: false });
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault(); if (textEl.contains(e.target)) return;
    const id = hitAt(e.clientX, e.clientY, { includeLocked: true });
    if (id && !sel.includes(id)) select([id], { keepScope: true }); else if (!id && !mode) select([]);
    opt.onContextMenu?.(e, id);
  });
  el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].some((t) => t === 'Files' || t === 'application/x-enterprise-design')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  el.addEventListener('drop', (e) => {
    const p = toPage(e); const hit = hitAt(e.clientX, e.clientY);
    const data = e.dataTransfer.getData('application/x-enterprise-design');
    if (data) { e.preventDefault(); opt.onDropElement?.(JSON.parse(data), p, hit); return; }
    if (e.dataTransfer.files?.length) { e.preventDefault(); e.stopPropagation(); opt.onDropFiles?.([...e.dataTransfer.files], p, hit); }
  });
  window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !e.repeat && el.isConnected && el.offsetParent && document.activeElement === el) { spaceDown = true; el.classList.add('panning'); e.preventDefault(); } });
  window.addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; el.classList.remove('panning'); } });

  function setTool(t) {
    if (mode?.type === 'pen' && t !== 'pen') finishPen(false);
    tool = t; el.classList.toggle('tool-draw', t !== 'select' && t !== 'text' && t !== 'hand'); el.classList.toggle('tool-text', t === 'text'); el.classList.toggle('tool-hand', t === 'hand');
    if (t !== 'select') { hover = null; }
    drawOverlay(); opt.onTool?.(t);
  }
  function duplicateSelection(offset = true) {
    const pg = page(); const ids = [];
    for (const id of sel) {
      const f = M.findItem(pg, id); if (!f) continue; const c = M.cloneItem(f.item);
      if (offset) M.moveItem(c, 20, 20);
      f.list.splice(f.list.indexOf(f.item) + 1, 0, c); ids.push(c.id);
    }
    sel = ids; render(); opt.onSelection?.(sel.slice()); return ids;
  }

  return {
    el, render, requestRender, fit, zoomAt, select, setTool, duplicateSelection, startTextEdit, enterCrop, enterNodes, exitMode, finishPen, deleteNode,
    get selection() { return sel.slice(); }, get zoom() { return zoom; }, get tool() { return tool; }, get mode() { return mode?.type || null; }, get scope() { return scope; },
    set scope(v) { scope = v; drawOverlay(); },
    pagePointAtCenter() { const r = el.getBoundingClientRect(); return { x: (r.width / 2 - panX) / zoom, y: (r.height / 2 - panY) / zoom }; },
    visible() { return !!el.offsetParent; },
    refreshOverlay: drawOverlay,
    pageScreenRect() { return pageWrap.getBoundingClientRect(); },
    resetFit() { needFit = true; fit(); },
  };
}
