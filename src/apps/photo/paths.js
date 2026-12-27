// Paths and the Pen tool for Enterprise Photo.
// A path is {id, name, subs: [{closed, pts: [{x, y, ix, iy, ox, oy, smooth}]}]} in picture pixels: each point has a
// handle coming in (ix, iy) and one going out (ox, oy); both sit on the point for a sharp corner. Paths are saved
// with the image (doc.paths) and can become a selection, be filled or stroked, and a selection can become a path.
import { makeCanvas, uid } from '../../core/dom.js';
import { maskOutline } from '../../vision/outline.js';

export const newPt = (x, y, extra = {}) => ({ x, y, ix: x, iy: y, ox: x, oy: y, ...extra });
export const clonePaths = (list) => JSON.parse(JSON.stringify(list || []));
const num = (v) => Number.isFinite(v);
/** Keep only well-formed paths (for loading saved images). */
export function cleanPaths(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((p) => p && Array.isArray(p.subs)).slice(0, 200).map((p) => ({
    id: String(p.id || uid()), name: String(p.name || 'Path').slice(0, 80),
    subs: p.subs.filter((s) => s && Array.isArray(s.pts)).map((s) => ({ closed: !!s.closed, pts: s.pts.filter((q) => q && num(q.x) && num(q.y)).slice(0, 20000).map((q) => ({ x: q.x, y: q.y, ix: num(q.ix) ? q.ix : q.x, iy: num(q.iy) ? q.iy : q.y, ox: num(q.ox) ? q.ox : q.x, oy: num(q.oy) ? q.oy : q.y, smooth: !!q.smooth })) })).filter((s) => s.pts.length),
  }));
}
export const activePath = (doc) => doc?.paths?.find((p) => p.id === doc.activePathId) || null;
/** Replace the image's paths as one undo step (the active path can change with them). */
export function setPaths(doc, list, label = 'Path', activeId = doc.activePathId) {
  const before = { paths: clonePaths(doc.paths), active: doc.activePathId }; const after = { paths: clonePaths(list), active: activeId };
  if (JSON.stringify(before) === JSON.stringify(after)) return false;
  const put = (s) => { doc.paths = clonePaths(s.paths); doc.activePathId = s.active; doc.changed(true); };
  put(after); doc.history.push({ label, undo: () => put(before), redo: () => put(after) });
  return true;
}
/** Move every point and handle of every path with fn({x, y}) => {x, y} (for crop, resize, rotate…). */
export function mapPaths(doc, fn) {
  for (const p of doc.paths || []) for (const s of p.subs) for (const q of s.pts) {
    const a = fn({ x: q.x, y: q.y }), i = fn({ x: q.ix, y: q.iy }), o = fn({ x: q.ox, y: q.oy });
    Object.assign(q, { x: a.x, y: a.y, ix: i.x, iy: i.y, ox: o.x, oy: o.y });
  }
}

/* ---------- Drawing ---------- */
/** Add the path's shape to ctx's current path. map(x, y) turns picture pixels into the ctx's coordinates. */
export function tracePath(ctx, subs, map = null) {
  const P = map || ((x, y) => ({ x, y }));
  for (const s of subs) {
    if (!s.pts.length) continue; const p0 = P(s.pts[0].x, s.pts[0].y); ctx.moveTo(p0.x, p0.y);
    const seg = (a, b) => { const c1 = P(a.ox, a.oy), c2 = P(b.ix, b.iy), e = P(b.x, b.y); ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, e.x, e.y); };
    for (let i = 1; i < s.pts.length; i++) seg(s.pts[i - 1], s.pts[i]);
    if (s.closed && s.pts.length > 1) { seg(s.pts[s.pts.length - 1], s.pts[0]); ctx.closePath(); }
  }
}
/** The area inside the path (overlapping shapes cut holes) as a selection mask (0..1 per pixel). */
export function pathMask(subs, w, h) {
  const c = makeCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.beginPath(); tracePath(x, subs.filter((s) => s.pts.length > 1)); x.fill('evenodd');
  const d = x.getImageData(0, 0, w, h).data; const m = new Float32Array(w * h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return m;
}
export function fillPath(ctx, subs, color) { ctx.save(); ctx.fillStyle = color; ctx.beginPath(); tracePath(ctx, subs.filter((s) => s.pts.length > 1)); ctx.fill('evenodd'); ctx.restore(); }
export function strokePath(ctx, subs, color, width) { ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath(); tracePath(ctx, subs); ctx.stroke(); ctx.restore(); }
/** Box around the path's points and handles. */
export function pathBounds(subs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of subs) for (const q of s.pts) for (const [x, y] of [[q.x, q.y], [q.ix, q.iy], [q.ox, q.oy]]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/* ---------- Curves ---------- */
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function segCtrl(sub, i) { const n = sub.pts.length; const a = sub.pts[i], b = sub.pts[(i + 1) % n]; return [{ x: a.x, y: a.y }, { x: a.ox, y: a.oy }, { x: b.ix, y: b.iy }, { x: b.x, y: b.y }]; }
function bezAt(c, t) { const mt = 1 - t; return { x: mt * mt * mt * c[0].x + 3 * mt * mt * t * c[1].x + 3 * mt * t * t * c[2].x + t * t * t * c[3].x, y: mt * mt * mt * c[0].y + 3 * mt * mt * t * c[1].y + 3 * mt * t * t * c[2].y + t * t * t * c[3].y }; }
const segCount = (s) => (s.closed ? s.pts.length : s.pts.length - 1);
/** The curve nearest to p (within tol picture pixels): {si, i (segment from point i), t, d} or null. */
export function nearestSegment(subs, p, tol) {
  let best = null;
  subs.forEach((s, si) => {
    for (let i = 0; i < segCount(s); i++) {
      const c = segCtrl(s, i); let bt = 0, bd = Infinity;
      for (let k = 0; k <= 32; k++) { const q = bezAt(c, k / 32); const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; bt = k / 32; } }
      let lo = Math.max(0, bt - 1 / 32), hi = Math.min(1, bt + 1 / 32);
      for (let it = 0; it < 20; it++) { const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3; const d1 = Math.hypot(bezAt(c, m1).x - p.x, bezAt(c, m1).y - p.y), d2 = Math.hypot(bezAt(c, m2).x - p.x, bezAt(c, m2).y - p.y); if (d1 < d2) hi = m2; else lo = m1; }
      const t = (lo + hi) / 2; const q = bezAt(c, t); const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= tol && (!best || d < best.d)) best = { si, i, t, d };
    }
  });
  return best;
}
/** Put a new point on segment i of a sub at t, without changing the curve's shape. Returns the new point's index. */
export function splitSegment(sub, i, t) {
  const n = sub.pts.length; const a = sub.pts[i], j = (i + 1) % n, b = sub.pts[j]; const [P0, P1, P2, P3] = segCtrl(sub, i);
  const P01 = lerp(P0, P1, t), P12 = lerp(P1, P2, t), P23 = lerp(P2, P3, t), P012 = lerp(P01, P12, t), P123 = lerp(P12, P23, t), P = lerp(P012, P123, t);
  a.ox = P01.x; a.oy = P01.y; b.ix = P23.x; b.iy = P23.y;
  const corner = Math.hypot(P012.x - P.x, P012.y - P.y) < 1e-6 && Math.hypot(P123.x - P.x, P123.y - P.y) < 1e-6;
  const q = { x: P.x, y: P.y, ix: P012.x, iy: P012.y, ox: P123.x, oy: P123.y, smooth: !corner };
  const at = j === 0 ? n : i + 1; sub.pts.splice(at, 0, q); return at;
}
/** Make a point smooth (handles along the line through its neighbors) or a sharp corner. */
export function setSmooth(sub, i, on) {
  const q = sub.pts[i]; const n = sub.pts.length;
  if (!on) { Object.assign(q, { ix: q.x, iy: q.y, ox: q.x, oy: q.y, smooth: false }); return; }
  const prev = sub.pts[(i - 1 + n) % n], next = sub.pts[(i + 1) % n];
  const hasPrev = sub.closed || i > 0, hasNext = sub.closed || i < n - 1;
  const A = hasPrev ? prev : q, B = hasNext ? next : q; let dx = B.x - A.x, dy = B.y - A.y; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
  const lin = hasPrev ? Math.hypot(q.x - prev.x, q.y - prev.y) / 3 : 0, lout = hasNext ? Math.hypot(next.x - q.x, next.y - q.y) / 3 : 0;
  Object.assign(q, { ix: q.x - dx * lin, iy: q.y - dy * lin, ox: q.x + dx * lout, oy: q.y + dy * lout, smooth: true });
}
/** Selection outline (a mask) as a path: straight runs stay corners, gentle bends become smooth curves. */
export function selectionToSubs(mask, w, h, { tol = 1.1 } = {}) {
  const s = Math.min(1, 2400 / Math.max(w, h)); let m = mask, mw = w, mh = h;
  if (s < 1) { mw = Math.max(2, Math.round(w * s)); mh = Math.max(2, Math.round(h * s)); m = new Float32Array(mw * mh); for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) m[y * mw + x] = mask[Math.min(h - 1, Math.floor((y + 0.5) / s)) * w + Math.min(w - 1, Math.floor((x + 0.5) / s))]; }
  const polys = maskOutline(m, mw, mh, { simplify: tol * s + 0.4 }); const k = w / mw, kk = h / mh; const subs = [];
  for (const q of polys) {
    if (q.length < 6) continue; const sub = { closed: true, pts: [] };
    for (let i = 0; i < q.length; i += 2) sub.pts.push(newPt(q[i] * k, q[i + 1] * kk));
    const n = sub.pts.length;
    if (n > 4) for (let i = 0; i < n; i++) {
      const a = sub.pts[(i - 1 + n) % n], b = sub.pts[i], c = sub.pts[(i + 1) % n];
      const turn = Math.abs(Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)));
      if (turn < 0.7) setSmooth(sub, i, true);
    }
    subs.push(sub);
  }
  return subs;
}

/* ---------- The Pen tool ---------- */
export function createPenTool(T) {
  let drag = null, hover = null; let adding = null; // adding: {pathId, si} while drawing a path
  let sel = null; // {si, i}: the chosen point of the active path
  const tol = (px) => px / Math.max(0.01, T.view.zoom);
  function ensurePath(doc) {
    let p = activePath(doc); if (p) return p;
    const n = (doc.paths || []).length + 1; p = { id: uid(), name: `Path ${n}`, subs: [] };
    doc.paths = [...(doc.paths || []), p]; doc.activePathId = p.id; return p;
  }
  /** What is under the pointer: a handle of the chosen point, a point, a curve, or nothing. */
  function hit(p) {
    const path = activePath(T.doc); if (!path) return null; const r = tol(7);
    if (sel && path.subs[sel.si]?.pts[sel.i]) {
      const q = path.subs[sel.si].pts[sel.i];
      if (Math.hypot(q.ox - p.x, q.oy - p.y) <= r && (q.ox !== q.x || q.oy !== q.y)) return { kind: 'handle', si: sel.si, i: sel.i, side: 'out' };
      if (Math.hypot(q.ix - p.x, q.iy - p.y) <= r && (q.ix !== q.x || q.iy !== q.y)) return { kind: 'handle', si: sel.si, i: sel.i, side: 'in' };
    }
    for (let si = path.subs.length - 1; si >= 0; si--) { const s = path.subs[si]; for (let i = s.pts.length - 1; i >= 0; i--) if (Math.hypot(s.pts[i].x - p.x, s.pts[i].y - p.y) <= r) return { kind: 'point', si, i }; }
    const seg = nearestSegment(path.subs, p, tol(5)); if (seg) return { kind: 'segment', ...seg };
    return null;
  }
  const snapP = (p, e) => (T.snap ? T.snap.point(p, e) : p);
  function constrain(p, from, e) {
    if (!e?.shiftKey || !from) return p; const dx = p.x - from.x, dy = p.y - from.y; const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); const L = Math.hypot(dx, dy);
    return { x: from.x + Math.cos(a) * L, y: from.y + Math.sin(a) * L };
  }
  function commit(label) { const d = drag; if (!d) return; const doc = T.doc; const after = clonePaths(doc.paths); const afterActive = doc.activePathId; doc.paths = d.before; doc.activePathId = d.beforeActive; setPaths(doc, after, label, afterActive); }
  const tool = {
    name: 'Pen', icon: 'pen-tool', key: 'p', cursor: 'crosshair',
    tip: 'Pen (P): click to add points, drag to make curves, click the first point to close. Turn the path into a selection, fill or stroke',
    enter() { T.view.draw(); }, leave() { adding = null; hover = null; T.view.draw(); },
    /** Enter or Esc: stop adding points to the current path (it stays). */
    apply() { adding = null; T.view.drawOverlay(); T.refreshOptions?.(); },
    cancel() { const was = !!adding || !!sel; adding = null; sel = null; T.view.drawOverlay(); T.refreshOptions?.(); return was; },
    pending: () => false, keepOnUndo: true,
    selected: () => sel,
    drawing: () => !!adding,
    /** Backspace or Delete removes the chosen point. */
    onKey(e) {
      if (e.key !== 'Backspace' && e.key !== 'Delete') return false; const doc = T.doc; const path = activePath(doc); if (!path || !sel) return false;
      const list = clonePaths(doc.paths); const P = list.find((x) => x.id === path.id); const s = P.subs[sel.si]; if (!s?.pts[sel.i]) return false;
      s.pts.splice(sel.i, 1); if (s.pts.length < 2 && s.closed) s.closed = false; if (!s.pts.length) P.subs.splice(sel.si, 1);
      if (adding && adding.si === sel.si && !s.pts.length) adding = null;
      sel = s.pts.length ? { si: sel.si, i: Math.max(0, sel.i - 1) } : null; setPaths(doc, list, 'Delete point'); T.view.drawOverlay(); return true;
    },
    down(e, p) {
      const doc = T.doc;
      const before = clonePaths(doc.paths), beforeActive = doc.activePathId;
      const h0 = hit(p); const path = activePath(doc);
      if (h0?.kind === 'handle') { drag = { kind: 'handle', ...h0, before, beforeActive, alt: e.altKey }; return; }
      if (h0?.kind === 'point') {
        const s = path.subs[h0.si];
        // Closing: click the first point of the path being drawn.
        if (adding && adding.pathId === path.id && adding.si === h0.si && h0.i === 0 && s.pts.length >= 2 && !s.closed) { s.closed = true; adding = null; sel = { si: h0.si, i: 0 }; drag = { kind: 'close', si: h0.si, i: 0, before, beforeActive, start: p, moved: false }; T.view.drawOverlay(); return; }
        if (e.altKey) { const q = s.pts[h0.i]; const isCorner = q.ix === q.x && q.iy === q.y && q.ox === q.x && q.oy === q.y; setSmooth(s, h0.i, isCorner); sel = { si: h0.si, i: h0.i }; drag = { kind: 'none', before, beforeActive }; commit('Corner or smooth point'); drag = null; T.view.drawOverlay(); return; }
        sel = { si: h0.si, i: h0.i }; const q = s.pts[h0.i]; T.snap?.start(); drag = { kind: 'point', si: h0.si, i: h0.i, before, beforeActive, start: p, orig: { ...q }, moved: false }; T.view.drawOverlay(); T.refreshOptions?.(); return;
      }
      if (h0?.kind === 'segment' && !adding) { const i = splitSegment(path.subs[h0.si], h0.i, h0.t); sel = { si: h0.si, i }; drag = { kind: 'none', before, beforeActive }; commit('Add point'); drag = null; T.view.drawOverlay(); return; }
      // A new point: on the end of the path being drawn, or the start of a new one.
      const P = ensurePath(doc); T.snap?.start();
      let sub = adding && adding.pathId === P.id ? P.subs[adding.si] : null;
      if (!sub || sub.closed) { sub = { closed: false, pts: [] }; P.subs.push(sub); adding = { pathId: P.id, si: P.subs.length - 1 }; }
      const last = sub.pts[sub.pts.length - 1]; const at = constrain(snapP(p, e), last, e);
      sub.pts.push(newPt(at.x, at.y)); sel = { si: adding.si, i: sub.pts.length - 1 };
      drag = { kind: 'new', si: adding.si, i: sub.pts.length - 1, before, beforeActive, start: at, created: before.length !== doc.paths.length };
      T.view.drawOverlay(); T.refreshOptions?.();
    },
    move(e, p) {
      const doc = T.doc; if (!doc) return;
      if (!drag) { hover = { p, hit: hit(p) }; const k = hover.hit?.kind; T.view.canvas.style.cursor = k === 'point' || k === 'handle' ? 'pointer' : k === 'segment' && !adding ? 'copy' : 'crosshair'; T.view.drawOverlay(); return; }
      const path = activePath(doc); if (!path) return; const s = path.subs[drag.si]; const q = s?.pts[drag.i];
      if (drag.kind === 'new' || drag.kind === 'close') {
        // Dragging out of a new point pulls its handles (a smooth curve); the other handle mirrors it.
        if (Math.hypot(p.x - (drag.start?.x ?? q.x), p.y - (drag.start?.y ?? q.y)) < tol(2) && !drag.moved) return; drag.moved = true;
        q.ox = p.x; q.oy = p.y; q.ix = 2 * q.x - p.x; q.iy = 2 * q.y - p.y; q.smooth = true;
        if (drag.kind === 'close') { q.ix = p.x; q.iy = p.y; q.ox = 2 * q.x - p.x; q.oy = 2 * q.y - p.y; }
      } else if (drag.kind === 'point') {
        const t = snapP(p, e); const dx = t.x - drag.orig.x, dy = t.y - drag.orig.y; drag.moved = true;
        Object.assign(q, { x: drag.orig.x + dx, y: drag.orig.y + dy, ix: drag.orig.ix + dx, iy: drag.orig.iy + dy, ox: drag.orig.ox + dx, oy: drag.orig.oy + dy });
      } else if (drag.kind === 'handle') {
        const t = p; if (drag.side === 'out') { q.ox = t.x; q.oy = t.y; } else { q.ix = t.x; q.iy = t.y; }
        // A smooth point keeps its handles in line (Alt breaks them apart into a corner).
        if (q.smooth && !drag.alt && !e.altKey) { const ax = drag.side === 'out' ? q.ox : q.ix, ay = drag.side === 'out' ? q.oy : q.iy; const L = Math.hypot(drag.side === 'out' ? q.ix - q.x : q.ox - q.x, drag.side === 'out' ? q.iy - q.y : q.oy - q.y); const dx = q.x - ax, dy = q.y - ay; const k = L / (Math.hypot(dx, dy) || 1); if (drag.side === 'out') { q.ix = q.x + dx * k; q.iy = q.y + dy * k; } else { q.ox = q.x + dx * k; q.oy = q.y + dy * k; } }
        else q.smooth = false;
      }
      hover = { p, hit: null }; T.view.drawOverlay();
    },
    up() {
      if (!drag) return; const k = drag.kind; T.snap?.end();
      if (k === 'point' && !drag.moved) { drag = null; T.view.drawOverlay(); return; }
      if (k !== 'none') commit({ new: 'Add point', close: 'Close path', point: 'Move point', handle: 'Change curve' }[k] || 'Path');
      drag = null; T.view.drawOverlay(); T.refreshOptions?.();
    },
    overlay(ctx, v) {
      const doc = T.doc; const path = activePath(doc); if (!path) return;
      const S = (x, y) => v.toScreen(x, y);
      ctx.save(); ctx.lineJoin = 'round';
      ctx.beginPath(); tracePath(ctx, path.subs, S); ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1.4; ctx.stroke();
      // Preview of the next curve while drawing.
      if (adding && hover?.p && !drag) {
        const s = path.subs[adding.si]; const last = s?.pts[s.pts.length - 1];
        if (last) { const t = constrain(hover.p, last, null); const a = S(last.x, last.y), c1 = S(last.ox, last.oy), b = S(t.x, t.y); ctx.setLineDash([5, 4]); ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.bezierCurveTo(c1.x, c1.y, b.x, b.y, b.x, b.y); ctx.stroke(); ctx.setLineDash([]); }
      }
      // Points; handles for the chosen point and its neighbors.
      path.subs.forEach((s, si) => s.pts.forEach((q, i) => {
        const isSel = sel && sel.si === si && sel.i === i; const near = sel && sel.si === si && Math.abs(sel.i - i) <= 1;
        if (isSel || near || (adding && adding.si === si && i === s.pts.length - 1)) for (const [hx, hy] of [[q.ix, q.iy], [q.ox, q.oy]]) {
          if (hx === q.x && hy === q.y) continue; const a = S(q.x, q.y), b = S(hx, hy);
          ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        const a = S(q.x, q.y); ctx.fillStyle = isSel ? '#1b74e8' : '#fff'; ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.rect(a.x - 3.5, a.y - 3.5, 7, 7); ctx.fill(); ctx.stroke();
      }));
      const hh = hover?.hit;
      if (hh?.kind === 'point' && adding && hh.si === adding.si && hh.i === 0 && path.subs[hh.si].pts.length >= 2) { const q = path.subs[hh.si].pts[0]; const a = S(q.x, q.y); ctx.strokeStyle = '#1b74e8'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(a.x, a.y, 8, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    },
  };
  tool.reset = () => { adding = null; sel = null; drag = null; };
  return tool;
}
