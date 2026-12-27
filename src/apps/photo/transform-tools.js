// The Transform, Warp and Liquify tools of Enterprise Photo.
// Transform and Warp are "sessions": the layer shows a live preview drawn from its original pixels,
// and the change becomes one undo step when applied (Enter, the Apply button, or switching tools).
import { makeCanvas } from '../../core/dom.js';
import { cloneCanvas, renderTextLayer, textBounds } from './doc.js';
import { contentBounds, cropCanvas, drawTransformed, boxCorners, toLocal, resizeFromHandle, newWarpGrid, warpPoint, drawWarped, presetGrid, Liquify, drawPerspective, quadOK } from './transform.js';

const HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const CURSORS = { '-1,-1': 'nwse-resize', '1,1': 'nwse-resize', '1,-1': 'nesw-resize', '-1,1': 'nesw-resize', '0,-1': 'ns-resize', '0,1': 'ns-resize', '-1,0': 'ew-resize', '1,0': 'ew-resize' };

export function createTransformTools(T) {
  /* ============================== Transform ============================== */
  let tf = null; let tdrag = null;
  const keepDefault = () => T.tfKeep !== false;
  function tfStart() {
    const doc = T.doc, l = doc?.active; if (!l) return null;
    if (l.locked) { T.toast('This layer is locked.', 'warn'); return null; }
    if (l.type === 'adjust') { T.toast('Adjustment layers have no pixels to transform. Pick a picture layer.', 'warn'); return null; }
    if (l.type === 'text') {
      const b = textBounds(l); tf = { doc, layer: l, text: { ...l.text }, bounds: b, t: { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, rot: 0 }, commit: doc.beginEdit(l, 'Transform text') };
    } else {
      const base = cloneCanvas(l.canvas); const b = contentBounds(base);
      if (b.empty) { T.toast('This layer is empty, so there is nothing to transform.', 'warn'); return null; }
      tf = { doc, layer: l, base, src: cropCanvas(base, b), bounds: b, t: { cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, rot: 0, flipX: false, flipY: false }, commit: doc.beginEdit(l, 'Transform', { withMask: true }) };
      if (l.mask) { // the mask moves, turns and stretches with the picture
        tf.maskBase = cloneCanvas(l.mask); tf.maskSrc = cropCanvas(tf.maskBase, b);
        tf.box = makeCanvas(b.w, b.h); const bx = tf.box.getContext('2d'); bx.fillStyle = '#fff'; bx.fillRect(0, 0, b.w, b.h);
      }
    }
    tf.t0 = { ...tf.t }; return tf;
  }
  function tfEnsure() { if (tf && (tf.doc !== T.doc || tf.layer !== T.doc?.active)) tfApply(); return tf || tfStart(); }
  /** The box's corners in the order the picture's own corners land on them (flips swap them). */
  const quadFromT = (t) => { const c = boxCorners(t); const at = { '-1,-1': 0, '1,-1': 1, '1,1': 2, '-1,1': 3 }; return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ ...c[at[`${t.flipX ? -a : a},${t.flipY ? -b : b}`]] })); };
  const inQuad = (p, q) => { let inside = false; for (let i = 0, j = 3; i < 4; j = i++) { const a = q[i], b = q[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside; } return inside; };
  function tfRender() {
    if (!tf) return; const { layer, doc } = tf;
    if (tf.text) { const s = tf.t.w / tf.t0.w; Object.assign(layer.text, { size: Math.max(1, tf.text.size * s), x: tf.t.cx - (tf.t0.cx - tf.text.x) * s, y: tf.t.cy - (tf.t0.cy - tf.text.y) * s }); renderTextLayer(layer, doc.w, doc.h); }
    else if (tf.quad) {
      // Distort / Perspective: each corner where it was dragged (a coarser mesh while dragging).
      const n = tdrag ? 18 : 44; const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, doc.w, doc.h); drawPerspective(x, tf.src, tf.quad, n);
      if (tf.maskSrc && layer.mask) {
        const m = layer.mask.getContext('2d'); m.globalCompositeOperation = 'source-over'; m.fillStyle = '#fff'; m.fillRect(0, 0, doc.w, doc.h);
        m.globalCompositeOperation = 'destination-out'; drawPerspective(m, tf.box, tf.quad, n); m.globalCompositeOperation = 'source-over'; drawPerspective(m, tf.maskSrc, tf.quad, n);
      }
    } else {
      const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, doc.w, doc.h); drawTransformed(x, tf.src, tf.t);
      if (tf.maskSrc && layer.mask) { // outside the picture the mask shows (white), inside it follows the picture
        const m = layer.mask.getContext('2d'); m.globalCompositeOperation = 'source-over'; m.fillStyle = '#fff'; m.fillRect(0, 0, doc.w, doc.h);
        m.globalCompositeOperation = 'destination-out'; drawTransformed(m, tf.box, tf.t); m.globalCompositeOperation = 'source-over'; drawTransformed(m, tf.maskSrc, tf.t);
      }
    }
    doc.render(); T.view.draw();
  }
  const tfChanged = () => tf && (tf.quad ? JSON.stringify(tf.quad) !== JSON.stringify(tf.quad0) : JSON.stringify(tf.t) !== JSON.stringify(tf.t0));
  function tfApply() { if (!tf) return; if (tfChanged()) { tfRender(); tf.commit(); } tf = null; T.view.draw(); T.refreshOptions(); }
  function tfCancel() {
    if (!tf) return; const { layer, doc } = tf;
    if (tf.text) { Object.assign(layer.text, tf.text); renderTextLayer(layer, doc.w, doc.h); } else { const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, doc.w, doc.h); x.drawImage(tf.base, 0, 0); if (tf.maskBase && layer.mask) { const m = layer.mask.getContext('2d'); m.globalCompositeOperation = 'copy'; m.drawImage(tf.maskBase, 0, 0); m.globalCompositeOperation = 'source-over'; } }
    tf = null; doc.render(); T.view.draw(); T.refreshOptions();
  }
  function tfHandleAt(p, v) {
    if (!tf) return null; const t = tf.t; const tol = 9 / v.zoom; const L = toLocal(t, p);
    if (tf.quad) { const i = tf.quad.findIndex((c) => Math.hypot(c.x - p.x, c.y - p.y) < tol * 1.2); if (i >= 0) return { kind: 'corner', i }; return inQuad(p, tf.quad) ? { kind: 'qmove' } : null; }
    if (!tf.text) { const rh = 26 / v.zoom; if (Math.hypot(L.x, L.y - (-t.h / 2 - rh)) < tol * 1.3) return { kind: 'rotate' }; }
    for (const [hx, hy] of HANDLES) { if (tf.text && (hx === 0 || hy === 0)) continue; if (Math.hypot(L.x - (hx * t.w) / 2, L.y - (hy * t.h) / 2) < tol) return { kind: 'scale', hx, hy }; }
    if (Math.abs(L.x) <= t.w / 2 && Math.abs(L.y) <= t.h / 2) return { kind: 'move' };
    return tf.text ? null : { kind: 'rotate' }; // dragging outside the box rotates, like other editors
  }
  const transform = {
    name: 'Transform', icon: 'scaling', key: null, cursor: 'default', tip: 'Transform (Ctrl+T): resize, stretch or rotate the layer. Enter applies, Esc cancels',
    enter() { tfEnsure(); T.view.draw(); },
    leave() { tfApply(); },
    pending: () => tfChanged(),
    apply: () => tfApply(), cancel: () => tfCancel(),
    layerChanged() { if (tf) tfApply(); tfStart(); T.view.draw(); },
    state: () => tf && { ...tf.t, w0: tf.t0.w, h0: tf.t0.h, text: !!tf.text, quad: !!tf.quad },
    /** 'free' (resize and rotate), 'distort' (corners move on their own) or 'perspective' (corners move in pairs). */
    setMode(m) {
      T.tfMode = m; if (!tfEnsure()) { T.refreshOptions(); return; }
      if (m === 'free') { if (tf.quad) { if (tfChanged()) { tfApply(); tfStart(); } else { tf.quad = null; tf.quad0 = null; } } }
      else {
        if (tf.text) { T.toast('Distort and perspective change pixels: right-click the text layer > Rasterize first.', 'warn'); T.tfMode = 'free'; T.refreshOptions(); return; }
        if (!tf.quad) { tf.quad = quadFromT(tf.t); tf.quad0 = quadFromT(tf.t0); }
      }
      tfRender(); T.refreshOptions();
    },
    set(patch) { if (!tfEnsure()) return; Object.assign(tf.t, patch); if (tf.text) tf.t.h = tf.t.w * (tf.t0.h / tf.t0.w); tfRender(); },
    reset() { if (!tf) return; tf.t = { ...tf.t0 }; if (tf.quad) tf.quad = tf.quad0.map((c) => ({ ...c })); tfRender(); T.refreshOptions(); },
    fitCanvas() { if (!tfEnsure()) return; const { w, h } = tf.doc; if (tf.quad) { tf.quad = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }]; tfRender(); T.refreshOptions(); return; } const s = Math.min(w / tf.t0.w, h / tf.t0.h); Object.assign(tf.t, { cx: w / 2, cy: h / 2, w: tf.t0.w * s, h: tf.t0.h * s, rot: 0 }); tfRender(); T.refreshOptions(); },
    down(e, p) {
      if (!tfEnsure()) return; let hnd = tfHandleAt(p, T.view); if (!hnd) return;
      // Ctrl-drag a corner: distort that corner on its own.
      if (!tf.quad && !tf.text && (e.ctrlKey || e.metaKey) && hnd.kind === 'scale' && hnd.hx && hnd.hy) { transform.setMode('distort'); hnd = tfHandleAt(p, T.view); if (!hnd) return; }
      tdrag = { ...hnd, p0: p, t0: { ...tf.t }, q0: tf.quad?.map((c) => ({ ...c })), a0: Math.atan2(p.y - tf.t.cy, p.x - tf.t.cx) };
    },
    move(e, p) {
      if (!tdrag) { const hnd = tf && tfHandleAt(p, T.view); T.view.canvas.style.cursor = !hnd ? 'default' : hnd.kind === 'move' ? 'move' : hnd.kind === 'rotate' ? 'grab' : CURSORS[`${hnd.hx},${hnd.hy}`]; return; }
      if (tdrag.kind === 'corner' || tdrag.kind === 'qmove') {
        const dx = p.x - tdrag.p0.x, dy = p.y - tdrag.p0.y; const q = tdrag.q0.map((c) => ({ ...c }));
        if (tdrag.kind === 'qmove') { for (const c of q) { c.x += dx; c.y += dy; } }
        else { const i = tdrag.i; if (T.tfMode === 'perspective') { if (Math.abs(dx) >= Math.abs(dy)) { q[i].x += dx; q[[1, 0, 3, 2][i]].x -= dx; } else { q[i].y += dy; q[[3, 2, 1, 0][i]].y -= dy; } } else { q[i].x += dx; q[i].y += dy; } }
        if (quadOK(q)) { tf.quad = q; tfRender(); } return;
      }
      const t0 = tdrag.t0; let t = { ...t0 };
      if (tdrag.kind === 'move') { let dx = p.x - tdrag.p0.x, dy = p.y - tdrag.p0.y; if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; } t.cx = t0.cx + dx; t.cy = t0.cy + dy; }
      else if (tdrag.kind === 'scale') { const corner = tdrag.hx && tdrag.hy; t = resizeFromHandle(t0, tdrag.hx, tdrag.hy, p, { keep: tf.text || (corner && keepDefault() !== e.shiftKey), fromCenter: e.altKey }); }
      else { let r = t0.rot + Math.atan2(p.y - t0.cy, p.x - t0.cx) - tdrag.a0; if (e.shiftKey) r = Math.round(r / (Math.PI / 12)) * (Math.PI / 12); t.rot = r; }
      tf.t = t; tfRender(); T.refreshOptions();
    },
    up() { const was = tdrag; tdrag = null; if (was && tf?.quad) { tfRender(); T.refreshOptions(); } },
    overlay(ctx, v) {
      if (!tf || tf.doc !== T.doc) return; const t = tf.t;
      if (tf.quad) {
        const S = tf.quad.map((c) => v.toScreen(c.x, c.y)); ctx.save(); ctx.strokeStyle = '#4fd1ff'; ctx.lineWidth = 1.5; ctx.beginPath(); S.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
        ctx.fillStyle = '#fff'; for (const q of S) { ctx.beginPath(); ctx.rect(q.x - 5, q.y - 5, 10, 10); ctx.fill(); ctx.stroke(); } ctx.restore(); return;
      }
      const pts = boxCorners(t).map((q) => v.toScreen(q.x, q.y));
      ctx.save(); ctx.strokeStyle = '#4fd1ff'; ctx.lineWidth = 1.5; ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))); ctx.closePath(); ctx.stroke();
      const c = Math.cos(t.rot), s = Math.sin(t.rot); const at = (lx, ly) => v.toScreen(t.cx + lx * c - ly * s, t.cy + lx * s + ly * c);
      if (!tf.text) { const top = at(0, -t.h / 2), rot = at(0, -t.h / 2 - 26 / v.zoom); ctx.beginPath(); ctx.moveTo(top.x, top.y); ctx.lineTo(rot.x, rot.y); ctx.stroke(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rot.x, rot.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.fillStyle = '#fff';
      for (const [hx, hy] of HANDLES) { if (tf.text && (hx === 0 || hy === 0)) continue; const q = at((hx * t.w) / 2, (hy * t.h) / 2); ctx.fillRect(q.x - 5, q.y - 5, 10, 10); ctx.strokeRect(q.x - 5, q.y - 5, 10, 10); }
      ctx.restore();
    },
  };

  /* ============================== Warp ============================== */
  let wp = null; let wdrag = null;
  function wpStart(n = T.warpN || 4) {
    const doc = T.doc, l = doc?.active; if (!l) return null;
    if (l.locked) { T.toast('This layer is locked.', 'warn'); return null; }
    if (l.type === 'adjust') { T.toast('Adjustment layers have no pixels to warp. Pick a picture layer.', 'warn'); return null; }
    if (l.type === 'text') { T.toast('Warp turns this text into pixels (Undo brings the editable text back).', 'info'); }
    const base = cloneCanvas(l.canvas); const b = contentBounds(base); if (b.empty) { T.toast('This layer is empty, so there is nothing to warp.', 'warn'); return null; }
    wp = { doc, layer: l, base, bounds: b, grid: newWarpGrid(b, n), commit: doc.beginEdit(l, 'Warp', { withMask: true }), wasText: l.type === 'text' };
    if (l.mask) { // the mask bends with the picture
      wp.maskBase = cloneCanvas(l.mask); wp.box = makeCanvas(doc.w, doc.h); const bx = wp.box.getContext('2d'); bx.fillStyle = '#fff'; bx.fillRect(b.x, b.y, b.w, b.h);
    }
    wp.grid0 = JSON.stringify(wp.grid.pts); return wp;
  }
  function wpEnsure() { if (wp && (wp.doc !== T.doc || wp.layer !== T.doc?.active)) wpApply(); return wp || wpStart(); }
  function wpRender(fine) {
    if (!wp) return; const { layer, doc } = wp; const n = fine ? 48 : 18; const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, doc.w, doc.h); drawWarped(x, wp.base, wp.grid, n);
    if (wp.maskBase && layer.mask) {
      const m = layer.mask.getContext('2d'); m.globalCompositeOperation = 'source-over'; m.fillStyle = '#fff'; m.fillRect(0, 0, doc.w, doc.h);
      m.globalCompositeOperation = 'destination-out'; drawWarped(m, wp.box, wp.grid, n); m.globalCompositeOperation = 'source-over'; drawWarped(m, wp.maskBase, wp.grid, n);
    }
    doc.render(); T.view.draw();
  }
  const wpChanged = () => wp && JSON.stringify(wp.grid.pts) !== wp.grid0;
  function wpApply() { if (!wp) return; if (wpChanged()) { if (wp.layer.type === 'text') wp.layer.type = 'raster'; wpRender(true); wp.commit(); } wp = null; T.view.draw(); T.refreshOptions(); }
  function wpCancel() {
    if (!wp) return; const { layer, doc } = wp; const x = layer.canvas.getContext('2d'); x.clearRect(0, 0, doc.w, doc.h); x.drawImage(wp.base, 0, 0);
    if (wp.maskBase && layer.mask) { const m = layer.mask.getContext('2d'); m.globalCompositeOperation = 'copy'; m.drawImage(wp.maskBase, 0, 0); m.globalCompositeOperation = 'source-over'; }
    wp = null; doc.render(); T.view.draw(); T.refreshOptions();
  }
  const warp = {
    name: 'Warp', icon: 'spline', key: 'shift+w', cursor: 'default', tip: 'Warp (Shift+W): drag the grid points, or anywhere inside, to bend the layer. Enter applies, Esc cancels',
    enter() { wpEnsure(); T.view.draw(); },
    leave() { wpApply(); }, pending: () => wpChanged(), apply: () => wpApply(), cancel: () => wpCancel(),
    layerChanged() { if (wp) wpApply(); wpStart(); T.view.draw(); },
    reset() { if (!wp) return; wp.grid = newWarpGrid(wp.bounds, wp.grid.n); wpRender(true); },
    setGrid(n) { T.warpN = n; if (!wp) return; const keep = wpChanged(); if (keep) wpApply(); else wpCancel(); wpStart(n); T.view.draw(); T.refreshOptions(); },
    preset(name, amount) { if (!wpEnsure()) return; wp.grid = presetGrid(wp.bounds, wp.grid.n, name, amount); wpRender(true); },
    down(e, p) {
      if (!wpEnsure()) return; const g = wp.grid; const tol = 12 / T.view.zoom; let best = null, bd = Infinity;
      for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) { const q = g.pts[j][i]; const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = [i, j]; } }
      const orig = g.pts.map((row) => row.map((q) => ({ ...q })));
      // Grab one point, or (clicking between points) bend the area around the click smoothly.
      const sigma = 0.42 * Math.max(wp.bounds.w, wp.bounds.h) / (g.n - 1);
      const weights = bd < tol ? null : orig.map((row) => row.map((q) => Math.exp(-((q.x - p.x) ** 2 + (q.y - p.y) ** 2) / (2 * sigma * sigma))));
      wdrag = { p0: p, idx: bd < tol ? best : null, orig, weights };
    },
    move(e, p) {
      if (!wdrag) { if (wp) { const g = wp.grid; const tol = 12 / T.view.zoom; const near = g.pts.some((row) => row.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < tol)); T.view.canvas.style.cursor = near ? 'grab' : 'crosshair'; } return; }
      const dx = p.x - wdrag.p0.x, dy = p.y - wdrag.p0.y; const g = wp.grid;
      if (wdrag.idx) { const [i, j] = wdrag.idx; g.pts[j][i] = { x: wdrag.orig[j][i].x + dx, y: wdrag.orig[j][i].y + dy }; }
      else for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) { const w = wdrag.weights[j][i]; g.pts[j][i] = { x: wdrag.orig[j][i].x + dx * w, y: wdrag.orig[j][i].y + dy * w }; }
      wpRender(false);
    },
    up() { if (wdrag) { wdrag = null; wpRender(true); T.refreshOptions(); } },
    overlay(ctx, v) {
      if (!wp || wp.doc !== T.doc) return; const g = wp.grid; const N = 16;
      ctx.save(); ctx.strokeStyle = 'rgba(79,209,255,.9)'; ctx.lineWidth = 1;
      for (let k = 0; k < g.n; k++) {
        const t = k / (g.n - 1);
        for (const vert of [false, true]) { ctx.beginPath(); for (let s = 0; s <= N; s++) { const q = vert ? warpPoint(g, t, s / N) : warpPoint(g, s / N, t); const sc = v.toScreen(q.x, q.y); s ? ctx.lineTo(sc.x, sc.y) : ctx.moveTo(sc.x, sc.y); } ctx.stroke(); }
      }
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#1b6fa8';
      for (const row of g.pts) for (const q of row) { const s = v.toScreen(q.x, q.y); ctx.beginPath(); ctx.arc(s.x, s.y, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
      ctx.restore();
    },
  };

  /* ============================== Liquify ============================== */
  let lq = null;
  const liquify = {
    name: 'Liquify', icon: 'waves', key: 'shift+j', cursor: 'none', tip: 'Liquify (Shift+J): push, enlarge, shrink or twirl pixels with a brush',
    down(e, p) {
      if (!T.canPaint()) return; const doc = T.doc, l = doc.active;
      if (l.type === 'text') l.type = 'raster';
      lq = { liq: new Liquify(l.canvas), commit: doc.beginEdit(l, 'Liquify'), last: p, pos: p, doc };
      const mode = T.liquifyMode || 'push';
      if (mode !== 'push') { const tick = () => { if (!lq) return; const m = (T.liquifyMode || 'push') === 'twirl' && e.altKey ? 'twirlLeft' : T.liquifyMode; lq.liq.apply(m, lq.pos.x, lq.pos.y, T.liquifySize / 2, T.liquifyStrength); lq.doc.render(); T.view.draw(); }; tick(); lq.timer = setInterval(tick, 33); }
    },
    move(e, p) {
      T.cursor = p; if (!lq) { T.view.draw(); return; }
      lq.pos = p;
      if ((T.liquifyMode || 'push') === 'push') { const dx = p.x - lq.last.x, dy = p.y - lq.last.y; if (Math.hypot(dx, dy) < 0.5) return; lq.liq.apply('push', p.x, p.y, T.liquifySize / 2, T.liquifyStrength, dx, dy); lq.last = p; lq.doc.render(); T.view.draw(); }
    },
    up() { if (!lq) return; clearInterval(lq.timer); lq.commit(); lq = null; },
    overlay(ctx, v) { if (!T.cursor) return; const c = v.toScreen(T.cursor.x, T.cursor.y); const r = (T.liquifySize / 2) * v.zoom; ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.beginPath(); ctx.arc(c.x, c.y, r + 1.5, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); },
  };
  return { transform, warp, liquify };
}
