// The Polygon and Magnetic modes of Enterprise Photo's Lasso tool. Both are built by clicking: polygon points are
// joined by straight lines, while the magnetic lasso follows the edges in the picture between points (and drops
// points by itself as you go round). Double-click, press Enter or click the first point to finish; Backspace
// takes the last point away; Esc cancels.
import { LiveWire, polyLength } from '../../vision/livewire.js';

export function createClickLasso(T, finish) {
  let st = null; // {mode, anchors, segs, live, cursor, e0, last}
  let wire = null, wireKey = '', raf = 0;
  const tolDoc = (px) => px / Math.max(0.01, T.view.zoom);
  function getWire() {
    const doc = T.doc; const k = doc.id + ':' + doc.pixelVersion;
    if (wireKey !== k) { wire = new LiveWire(T.compositeImage()); wireKey = k; }
    return wire;
  }
  /** Shift keeps polygon lines at 45° steps. */
  function constrain(p, from, e) {
    if (!e?.shiftKey || !from) return p;
    const dx = p.x - from.x, dy = p.y - from.y; const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); const L = Math.hypot(dx, dy);
    return { x: from.x + Math.cos(a) * L, y: from.y + Math.sin(a) * L };
  }
  const lastAnchor = () => st.anchors[st.anchors.length - 1];
  const nearFirst = (p) => st && st.anchors.length >= 3 && Math.hypot(p.x - st.anchors[0].x, p.y - st.anchors[0].y) <= tolDoc(9);
  function segment(a, b) { return st.mode === 'magnetic' ? getWire().path(a, b) : [a, b]; }
  function addAnchor(p) {
    const a = lastAnchor(); const seg = st.mode === 'magnetic' && st.live.length > 1 && st.liveTo && Math.hypot(st.liveTo.x - p.x, st.liveTo.y - p.y) < 0.5 ? st.live : segment(a, p);
    st.segs.push(seg); st.anchors.push({ x: p.x, y: p.y }); st.live = [];
  }
  /** Magnetic: the live path to the pointer, dropping a point by itself once the path gets long. */
  function updateLive() {
    raf = 0; if (!st || st.mode !== 'magnetic' || !st.cursor) return;
    const w = getWire(); let L = w.path(lastAnchor(), st.cursor); const far = 90 / w.s;
    for (let guard = 0; guard < 6 && polyLength(L) > far; guard++) {
      // Keep the first part (it has settled) and start again from there.
      let acc = 0, k = 1; const want = polyLength(L) * 0.6;
      for (; k < L.length - 1; k++) { acc += Math.hypot(L[k].x - L[k - 1].x, L[k].y - L[k - 1].y); if (acc >= want) break; }
      st.segs.push(L.slice(0, k + 1)); st.anchors.push({ ...L[k], auto: true });
      L = w.path(L[k], st.cursor);
    }
    st.live = L; st.liveTo = { ...st.cursor }; T.view.drawOverlay();
  }
  function close() {
    if (!st) return; if (st.anchors.length < 3 && !(st.anchors.length === 2 && st.mode === 'magnetic')) { st = null; T.view.drawOverlay(); T.refreshOptions?.(); return; }
    const pts = [];
    for (const s of st.segs) for (let i = pts.length ? 1 : 0; i < s.length; i++) pts.push(s[i]);
    if (!pts.length) pts.push(...st.anchors);
    const back = segment(lastAnchor(), st.anchors[0]); for (let i = 1; i < back.length - 1; i++) pts.push(back[i]);
    const e0 = st.e0; st = null; T.view.drawOverlay();
    if (pts.length >= 3) finish(pts, e0); else T.refreshOptions?.();
  }
  return {
    active: () => !!st,
    down(e, p, mode) {
      if (T.snap && mode === 'poly') { T.snap.start(); p = T.snap.point(p, e); T.snap.end(); }
      const now = performance.now();
      if (!st) { st = { mode, anchors: [{ x: p.x, y: p.y }], segs: [], live: [], cursor: p, e0: { shiftKey: e.shiftKey, altKey: e.altKey }, last: { t: now, x: p.x, y: p.y } }; T.view.drawOverlay(); T.refreshOptions?.(); return; }
      const dbl = now - st.last.t < 380 && Math.hypot(p.x - st.last.x, p.y - st.last.y) <= tolDoc(e.pointerType === 'touch' ? 18 : 6); st.last = { t: now, x: p.x, y: p.y };
      if (dbl || nearFirst(p)) { close(); return; }
      if (st.mode === 'poly') p = constrain(p, lastAnchor(), e);
      addAnchor(p); T.view.drawOverlay();
    },
    move(e, p) {
      if (!st) return;
      if (st.mode === 'poly') { if (T.snap) { T.snap.start(); p = T.snap.point(p, e); } st.cursor = constrain(p, lastAnchor(), e); T.view.drawOverlay(); return; }
      st.cursor = p; if (!raf) raf = requestAnimationFrame(updateLive);
    },
    apply() { if (st) close(); },
    cancel() { if (!st) return false; st = null; T.snap?.end(); T.view.drawOverlay(); T.refreshOptions?.(); return true; },
    /** Backspace takes the last point away (Esc cancels everything). */
    onKey(e) {
      if (!st || (e.key !== 'Backspace' && e.key !== 'Delete')) return false;
      // Points the magnetic lasso dropped by itself go together with the one placed by hand before them.
      do { st.anchors.pop(); st.segs.pop(); } while (st.anchors.length > 1 && st.anchors[st.anchors.length - 1].auto);
      if (!st.anchors.length) { st = null; T.refreshOptions?.(); } else { st.live = []; if (st.mode === 'magnetic' && st.cursor) updateLive(); }
      T.view.drawOverlay(); return true;
    },
    overlay(ctx, v) {
      if (!st) return; const S = (q) => v.toScreen(q.x, q.y);
      ctx.save(); ctx.lineJoin = 'round';
      const line = (pts, dash) => { if (pts.length < 2) return; ctx.beginPath(); pts.forEach((q, i) => { const s = S(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); }); ctx.setLineDash(dash || []); ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.lineWidth = 3; ctx.stroke(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.25; ctx.stroke(); };
      for (const s of st.segs) line(s);
      if (st.mode === 'magnetic') line(st.live.length ? st.live : st.cursor ? [lastAnchor(), st.cursor] : []);
      else if (st.cursor) line([lastAnchor(), st.cursor], [5, 4]);
      ctx.setLineDash([]);
      for (const [i, a] of st.anchors.entries()) {
        const s = S(a); const r = a.auto ? 2.5 : 3.5; ctx.fillStyle = i === 0 && st.cursor && nearFirst(st.cursor) ? '#4fd1ff' : '#fff'; ctx.strokeStyle = '#1b6fd8'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.rect(s.x - r, s.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
      }
      if (st.cursor && nearFirst(st.cursor)) { const s = S(st.anchors[0]); ctx.strokeStyle = '#4fd1ff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(s.x, s.y, 9, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    },
  };
}
