// AI Select on the Effects preview. With Enterprise Smart Select, pointing at a person, animal or object shows
// it in blue (what a click would track); clicking tracks exactly that through the clip, starting on the frame
// you are looking at. The tracked subject then gets the classic marching-ants outline on every frame.
import { toast } from '../../core/ui.js';
import { clamp, drag as dragHelper } from '../../core/dom.js';
import { smartImageFor, currentEngine } from '../../vision/aiselect.js';
import { maskPolys, smartLive } from '../../vision/smartselect.js';
import { maskTint, maskOutline, outlinePath, drawAnts } from '../../vision/outline.js';
import { placeMatrix } from './compositor.js';
import { mediaSize } from './engine.js';
import { clipEnd } from './sequence.js';
import { trackSubject } from './ai-video.js';

/** How a video clip sits on the preview: source pixels <-> sequence pixels (y down), crop and flip included. */
export function clipPlacement(E, c) {
  // vw × vh: pixels of the player's picture (a proxy is smaller); placed at the original's size, as the preview draws it
  const s = E.seq; const m = E.engine.media.get(c.id); const vw = m?.el.videoWidth || s.w, vh = m?.el.videoHeight || s.h; const [mw, mh] = mediaSize(m);
  const { A, inv } = placeMatrix({ sw: mw || vw, sh: mh || vh, transform: c.transform, fit: c.fit || 'contain', crop: c.crop }, s.w, s.h);
  const cr = c.crop || {}; const cl = (cr.l || 0) / 100, crr = (cr.r || 0) / 100, ct = (cr.t || 0) / 100, cb = (cr.b || 0) / 100;
  const flip = !!c.transform?.flipH; const ox = flip ? 1 - cl : cl, zx = (1 - cl - crr) * (flip ? -1 : 1), zy = 1 - ct - cb;
  return {
    vw, vh, el: m?.el || null,
    /** Sequence pixels -> source pixels; null outside the clip unless clamped. */
    toSource(p, clampIt = false) {
      const fu = p.x / s.w, fv = 1 - p.y / s.h;
      let u = inv[0] * fu + inv[3] * fv + inv[6], v = inv[1] * fu + inv[4] * fv + inv[7];
      if (u < 0 || u > 1 || v < 0 || v > 1) { if (!clampIt) return null; u = clamp(u, 0, 1); v = clamp(v, 0, 1); }
      return { x: (ox + u * zx) * vw, y: (1 - (cb + v * zy)) * vh };
    },
    /** Canvas transform from a mask covering the whole source frame (mw × mh) to the overlay (k overlay px per sequence px). */
    maskMatrix(mw, mh, k) {
      const du = 1 / (mw * zx), u0 = -ox / zx, dv = -1 / (mh * zy), v0 = (1 - cb) / zy;
      return [k * A[0] * du, -k * A[1] * du, k * A[3] * dv, -k * A[4] * dv, k * (A[0] * u0 + A[3] * v0 + A[6]), k * (s.h - (A[1] * u0 + A[4] * v0 + A[7]))];
    },
    /** The clip's visible area on the overlay. */
    quad(k) { return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([u, v]) => [k * (A[0] * u + A[3] * v + A[6]), k * (s.h - (A[1] * u + A[4] * v + A[7]))]); },
  };
}
const clipTo = (x, q) => { x.beginPath(); q.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); x.clip(); };
const sourceTime = (c, t) => (c.in || 0) + (t - c.start) * (c.speed || 1);

export function createSmartPreview(E, ed) {
  const st = { si: null, key: null, hv: null, at: null, drag: null, live: null, timer: 0, toast: null, failed: null };
  const smartOn = () => currentEngine() === 'smart';
  const videoAt = (p) => { const t = E.engine.time; return [...E.seq.clips].reverse().find((x) => x.type === 'video' && t >= x.start && t < clipEnd(x) && clipPlacement(E, x).toSource(p)) || null; };
  const frameKey = (c, el) => c.assetId + '@' + el.currentTime.toFixed(3);

  /** The analyzed frame of clip c that the preview shows now (analysis starts the first time it's needed). */
  function frame(c) {
    const pl = clipPlacement(E, c); const el = pl.el;
    if (!el || el.seeking || el.readyState < 2 || !el.videoWidth) return null;
    const key = frameKey(c, el); if (st.failed === key) return null;
    if (st.key !== key || !st.si || st.si.disposed) {
      const si = smartImageFor(el, 'fx:' + key); st.si = si; st.key = key; st.live = null;
      const done = () => { if (st.toast) { st.toast(); st.toast = null; E.ctx.setStatus?.(''); } };
      si.analyze({ onProgress: (p, text) => { if (!st.toast) st.toast = toast(text, { ms: 0 }); E.ctx.setStatus?.(`${text} ${Math.round(p * 100)}%`); } }).then(() => {
        done();
        if (st.si === si) { si.prefetch(); if (st.at) hover(st.at); si.separate().then(() => { if (st.si === si && st.at) hover(st.at); }, () => { }); }
      }, (err) => {
        done();
        if (st.si === si) { st.si = null; st.key = null; st.failed = key; setHv(null); }
        toast(err.message + ' Clicking still tracks with Enterprise Subject.', { kind: 'warn', ms: 8000 });
      });
    }
    return { si: st.si, pl, key };
  }
  function setHv(hv) { st.hv = hv; ed.overlayDraw(); }
  const insideMask = (m, sp, pl) => { const x = Math.floor((sp.x / pl.vw) * m.w), y = Math.floor((sp.y / pl.vh) * m.h); return x >= 0 && y >= 0 && x < m.w && y < m.h && m.data[y * m.w + x] >= 128; };

  /** Pointer over the preview with AI Select (p in sequence pixels; null when it left). */
  function hover(p) {
    st.at = p; clearTimeout(st.timer);
    if (!p || !smartOn() || E.engine.playing) { if (st.hv) setHv(null); return; }
    const c = videoAt(p); if (!c) { setHv({ label: 'Point at a video clip', p }); return; }
    const f = frame(c); if (!f) { setHv(st.failed ? { label: 'Click to track what is here', p } : { label: 'Getting this frame ready…', p }); return; }
    const sp = f.pl.toSource(p); const { si } = f;
    if (!si.ready) { setHv({ label: 'Finding people, animals and objects…', p }); return; }
    const o = si.objectAt(sp.x, sp.y);
    if (o?.mask) { setHv({ mask: o.mask, pl: f.pl, key: f.key, c, label: `${o.name} · click to track`, p }); return; }
    if (o) {
      setHv({ box: o.box, pl: f.pl, key: f.key, c, pending: true, label: `${o.name} · finding the edges…`, p });
      si.maskFor(o, { prio: 3 }).then(() => { if (st.at === p) hover(p); }, () => { });
      return;
    }
    if (st.live?.key === f.key && insideMask(st.live.m, sp, f.pl)) { setHv({ mask: st.live.m, pl: f.pl, key: f.key, c, label: 'Click to track this', p }); return; }
    if (smartLive()) {
      st.timer = setTimeout(() => si.segment({ points: [{ x: sp.x, y: sp.y }], hover: true }).then((m) => {
        if (!m?.area || st.si !== si) return; st.live = { m, key: f.key }; if (st.at) hover(st.at);
      }, () => { }), 35);
    }
    setHv({ label: 'Click to track what is here', p });
  }

  /** Pointer down with AI Select: drag a box around the subject, or click it. */
  function pointer(e, p) {
    st.drag = { p0: p, p1: p }; const perCss = E.seq.w / (e.target.getBoundingClientRect?.().width || E.seq.w);
    dragHelper(e, (dx, dy, ev) => { st.drag.p1 = E.toSeq(ev); if (st.hv) setHv(null); ed.overlayDraw(); }, () => {
      const d = st.drag; st.drag = null; ed.overlayDraw();
      const big = Math.abs(d.p1.x - d.p0.x) > 8 * perCss && Math.abs(d.p1.y - d.p0.y) > 8 * perCss;
      pick(big ? null : p, big ? { x0: Math.min(d.p0.x, d.p1.x), y0: Math.min(d.p0.y, d.p1.y), x1: Math.max(d.p0.x, d.p1.x), y1: Math.max(d.p0.y, d.p1.y) } : null);
    });
  }
  let after = null; // run once the next pick is tracked (e.g. exclude it from the green screen)
  async function pick(p, box) {
    const then = after; after = null;
    const center = box ? { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 } : p;
    const c = videoAt(center); if (!c) { toast('Click on a video clip under the playhead.', { kind: 'warn' }); return; }
    const pl = clipPlacement(E, c); const at = sourceTime(c, E.engine.time);
    let point = null, sbox = null, mask = null;
    if (box) {
      const cs = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]].map(([x, y]) => pl.toSource({ x, y }, true));
      const xs = cs.map((q) => q.x), ys = cs.map((q) => q.y); sbox = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    } else {
      point = pl.toSource(p);
      // Track exactly what the preview showed.
      const hv = st.hv; if (smartOn() && hv?.mask && hv.c === c && hv.key === (pl.el && frameKey(c, pl.el)) && insideMask(hv.mask, point, pl)) mask = hv.mask;
    }
    setHv(null); E.setTool('select');
    const r = await trackSubject(E, c, point, { fps: 10, at, mask, box: sbox });
    if (r) { E.select([c.id]); then?.(c); }
  }

  /** The AI Select overlay: the blue preview, its label, the box being dragged, and a hint. */
  function draw(x, cv) {
    const d = devicePixelRatio || 1; const k = cv.width / E.seq.w; const hv = st.hv; const time = performance.now();
    const stale = hv?.c && (!hv.pl.el || hv.key !== frameKey(hv.c, hv.pl.el)); // the playhead moved since
    if (hv?.mask && !stale) {
      const m = hv.mask; const cache = (m._fx ||= {});
      cache.tint ||= maskTint(m.data, m.w, m.h); cache.path ||= outlinePath(maskPolys(m));
      const M = hv.pl.maskMatrix(m.w, m.h, k);
      x.save(); clipTo(x, hv.pl.quad(k));
      x.save(); x.setTransform(...M); x.imageSmoothingEnabled = true; x.drawImage(cache.tint, 0, 0); x.restore();
      const path = new Path2D(); path.addPath(cache.path, new DOMMatrix(M));
      x.lineWidth = 1.5 * d; x.strokeStyle = 'rgba(64,150,255,.95)'; x.stroke(path); x.restore();
    }
    if (hv?.box && !stale) {
      const M = hv.pl.maskMatrix(hv.pl.vw, hv.pl.vh, k); const b = hv.box; const pt = (X, Y) => [M[0] * X + M[2] * Y + M[4], M[1] * X + M[3] * Y + M[5]];
      const q = [pt(b.x, b.y), pt(b.x + b.w, b.y), pt(b.x + b.w, b.y + b.h), pt(b.x, b.y + b.h)];
      x.save(); x.beginPath(); q.forEach(([a, c2], i) => (i ? x.lineTo(a, c2) : x.moveTo(a, c2))); x.closePath();
      x.fillStyle = 'rgba(64,150,255,.12)'; x.fill(); x.strokeStyle = 'rgba(64,150,255,.9)'; x.lineWidth = 1.5 * d; x.setLineDash([6 * d, 4 * d]); x.lineDashOffset = -((time / 60) % 10) * d; x.stroke(); x.restore();
    }
    if (st.drag) {
      const { p0, p1 } = st.drag; x.save(); x.strokeStyle = '#ffffff'; x.lineWidth = 1.5 * d; x.setLineDash([6 * d, 4 * d]); x.lineDashOffset = -((time / 60) % 10) * d;
      x.strokeRect(Math.min(p0.x, p1.x) * k, Math.min(p0.y, p1.y) * k, Math.abs(p1.x - p0.x) * k, Math.abs(p1.y - p0.y) * k);
      x.strokeStyle = '#000000'; x.lineDashOffset = -((time / 60) % 10) * d + 5 * d; x.strokeRect(Math.min(p0.x, p1.x) * k, Math.min(p0.y, p1.y) * k, Math.abs(p1.x - p0.x) * k, Math.abs(p1.y - p0.y) * k); x.restore();
    }
    if (hv?.label && hv.p && !st.drag) {
      x.save(); x.font = `600 ${12 * d}px Inter, system-ui, sans-serif`; const tw = x.measureText(hv.label).width;
      const bx = Math.min(hv.p.x * k + 16 * d, cv.width - tw - 22 * d), by = Math.min(Math.max(4 * d, hv.p.y * k + 18 * d), cv.height - 28 * d);
      x.fillStyle = 'rgba(12,16,24,.82)'; x.beginPath(); x.roundRect(bx, by, tw + 18 * d, 24 * d, 7 * d); x.fill();
      x.fillStyle = '#cfe3ff'; x.fillText(hv.label, bx + 9 * d, by + 16 * d); x.restore();
    }
    return !!(hv?.pending || st.drag); // keep animating
  }

  /* ---------- Marching ants around the tracked subject (any tool) ---------- */
  // The tracked shapes come in one picture (a grid of frames); a frame touched up with the Selection brush has its
  // own small picture (fixes); the frame being painted shows what is painted so far (live).
  const atlas = { id: null, bmp: null, loading: null, paths: new Map(), cell: null, fixA: new Map(), fixPaths: new Map(), live: null };
  const pathOf = (a, fw, fh) => outlinePath(maskOutline(a, fw, fh, { thr: 128 }));
  const alphaOf = (px, n) => { const a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = px[i * 4 + 3]; return a; };
  function loadAtlas(meta) {
    if (atlas.id !== meta.assetId) {
      atlas.bmp?.close?.(); Object.assign(atlas, { id: meta.assetId, bmp: null, paths: new Map(), cell: null });
      const id = meta.assetId;
      atlas.loading = E.ctx.project.assets.blob(id).then((b) => (b ? createImageBitmap(b, { imageOrientation: 'none' }) : null)).then((bmp) => { if (atlas.id === id) { atlas.bmp = bmp; ed.overlayDraw(); } else bmp?.close?.(); }, () => { });
    }
    return atlas.bmp;
  }
  const cellIndex = (meta) => clamp(Math.round(((meta._t ?? meta.start) - meta.start) * meta.fps), 0, meta.count - 1);
  function readCell(meta, idx) {
    const { fw, fh, cols } = meta;
    if (!atlas.cell || atlas.cell.width !== fw || atlas.cell.height !== fh) atlas.cell = new OffscreenCanvas(fw, fh);
    const cx = atlas.cell.getContext('2d', { willReadFrequently: true }); cx.clearRect(0, 0, fw, fh);
    cx.drawImage(atlas.bmp, (idx % cols) * fw, Math.floor(idx / cols) * fh, fw, fh, 0, 0, fw, fh);
    return alphaOf(cx.getImageData(0, 0, fw, fh).data, fw * fh);
  }
  /** A touched-up frame's shape (alpha bytes); null while it loads (it then redraws). */
  function fixAlpha(id, fw, fh) {
    const v = atlas.fixA.get(id); if (v instanceof Uint8Array) return v; if (v) return null;
    atlas.fixA.set(id, E.ctx.project.assets.blob(id).then((b) => (b ? createImageBitmap(b, { imageOrientation: 'none' }) : null)).then((bmp) => {
      if (!bmp) { atlas.fixA.delete(id); return; }
      const c = new OffscreenCanvas(fw, fh); const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, fw, fh); bmp.close?.();
      atlas.fixA.set(id, alphaOf(x.getImageData(0, 0, fw, fh).data, fw * fh)); ed.overlayDraw();
    }, () => { atlas.fixA.delete(id); }));
    return null;
  }
  function atlasPath(meta) {
    if (!loadAtlas(meta)) return null;
    const idx = cellIndex(meta); const { fw, fh } = meta;
    const lv = atlas.live; if (lv && lv.id === meta.assetId && lv.idx === idx) return (lv.path ||= pathOf(lv.a, fw, fh));
    const fix = meta.fixes?.[idx];
    if (fix) { let p = atlas.fixPaths.get(fix); if (!p) { const a = fixAlpha(fix, fw, fh); if (!a) return null; p = pathOf(a, fw, fh); atlas.fixPaths.set(fix, p); } return p; }
    let path = atlas.paths.get(idx);
    if (!path) {
      path = pathOf(readCell(meta, idx), fw, fh);
      if (atlas.paths.size > 400) atlas.paths.delete(atlas.paths.keys().next().value);
      atlas.paths.set(idx, path);
    }
    return path;
  }
  /** The shape on frame idx of a tracked clip (alpha bytes, a copy): where the Selection brush starts from. */
  async function cellAlpha(meta, idx) {
    const fix = meta.fixes?.[idx];
    if (fix) { if (!fixAlpha(fix, meta.fw, meta.fh)) await atlas.fixA.get(fix); const a = atlas.fixA.get(fix); return a instanceof Uint8Array ? a.slice() : null; }
    if (!loadAtlas(meta)) await atlas.loading;
    return atlas.id === meta.assetId && atlas.bmp ? readCell(meta, idx) : null;
  }
  /** Ants around the selected clip's tracked subject on the frame shown now. Returns true while they show. */
  function drawTracked(x, cv) {
    const c = E.primary(); if (c?.type !== 'video' || !c.mask?.assetId) return false;
    const t = E.engine.time; if (t < c.start || t >= clipEnd(c)) return false;
    const meta = c.mask; const path = atlasPath({ ...meta, _t: sourceTime(c, t) }); if (!path) return false;
    const pl = clipPlacement(E, c); const k = cv.width / E.seq.w; const d = devicePixelRatio || 1;
    const sp = new Path2D(); sp.addPath(path, new DOMMatrix(pl.maskMatrix(meta.fw, meta.fh, k)));
    if (meta.invert) { const q = pl.quad(k); const inset = 1.5 * d; const cx = (q[0][0] + q[2][0]) / 2, cy = (q[0][1] + q[2][1]) / 2; sp.moveTo(...q.map(([a, b]) => [a + Math.sign(cx - a) * inset, b + Math.sign(cy - b) * inset])[0]); for (const [a, b] of q.slice(1)) sp.lineTo(a + Math.sign(cx - a) * inset, b + Math.sign(cy - b) * inset); sp.closePath(); } // inverted: the edge of the picture is part of the outline
    x.save(); clipTo(x, pl.quad(k)); drawAnts(x, sp, performance.now() * d, { width: d, dash: 4 * d }); x.restore();
    return true;
  }
  function reset() { clearTimeout(st.timer); st.at = null; st.drag = null; if (st.hv) setHv(null); }

  return {
    hover, pointer, draw, drawTracked, reset, pick, afterTrack: (fn) => { after = fn; }, get hovering() { return !!st.hv?.mask; },
    cellAlpha,
    /** The Selection brush is painting frame idx: outline what is painted so far. */
    setLive(meta, idx, a) { atlas.live = { id: meta.assetId, idx, a, path: null }; },
    clearLive() { atlas.live = null; },
    /** A touched-up frame was saved as assetId with this shape. */
    keepFix(id, a) { atlas.fixA.set(id, a.slice()); atlas.fixPaths.delete(id); },
  };
}
