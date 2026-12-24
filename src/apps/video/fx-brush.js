// Selection brush in Enterprise Effects: touch up the subject AI Select tracked, on the frame you are looking at.
// Add paints more of the picture into the selection and Remove takes some away (both snap to edges in the picture,
// like the brush in Enterprise Photo); Soft edges blends hair, fur and blurry outlines. A frame you touch up keeps
// exactly the shape you painted (its own small picture, so Undo works step by step), and "Carry forward" tracks the
// frames after it again, starting from your fix, up to the next frame you touched up.
import { h } from '../../core/dom.js';
import { button, segmented, slider, toggle, toast } from '../../core/ui.js';
import { SelectionBrush } from '../../vision/selbrush.js';
import { clipPlacement } from './smart-preview.js';
import { clipEnd } from './sequence.js';
import { trackSubject } from './ai-video.js';

const LABELS = { add: 'add', remove: 'remove', edges: 'soft edges' };
const other = (m) => (m === 'add' ? 'remove' : m === 'remove' ? 'add' : m);

export function createFxBrush(E, ed, smart) {
  const opts = { mode: 'add', size: 40, snap: true }; // size: across, in screen pixels
  let cur = null;      // the frame being touched up: {key, clipId, idx, w, h, img, mask, alpha}
  let want = null;     // the frame being got ready
  let stroke = null;   // the stroke being painted
  let hoverP = null, alt = false, saving = Promise.resolve(), busy = false;
  let tint = null;     // the selection on cur, in blue

  const clip = () => { const c = E.primary(); return c?.type === 'video' && c.mask?.assetId ? c : null; };
  const srcTime = (c) => { const sh = E.engine.shownFrame?.(c); return sh?.trust ? sh.pts : (c.in || 0) + (E.engine.time - c.start) * (c.speed || 1); };
  function frameOf(c) {
    const t = E.engine.time; if (t < c.start || t >= clipEnd(c)) return null;
    const m = c.mask; const idx = Math.max(0, Math.min(m.count - 1, Math.round((srcTime(c) - m.start) * m.fps)));
    return { idx, key: [c.id, m.assetId, idx, m.fixes?.[idx] || ''].join('|') };
  }
  const fixed = (c, idx) => !!c?.mask?.fixes?.[idx];

  /** Get the frame shown now ready to paint on: its picture and its shape at the size the shapes are kept. */
  async function prepare() {
    const c = clip(); const f = c && frameOf(c);
    if (!f) { cur = null; return null; }
    if (cur?.key === f.key || stroke || E.engine.playing) return cur?.key === f.key ? cur : null;
    if (want === f.key) return null;
    want = f.key;
    try {
      const meta = c.mask; const a = await smart.cellAlpha(meta, f.idx);
      const el = E.engine.media.get(c.id)?.el;
      if (el?.seeking) await new Promise((r) => { el.addEventListener('seeked', r, { once: true }); setTimeout(r, 1500); });
      if (want !== f.key || !a || !el?.videoWidth) return null;
      const cv = new OffscreenCanvas(meta.fw, meta.fh); const x = cv.getContext('2d', { willReadFrequently: true });
      x.drawImage(el, 0, 0, meta.fw, meta.fh);
      const mask = new Float32Array(a.length); for (let i = 0; i < a.length; i++) mask[i] = a[i] / 255;
      cur = { key: f.key, clipId: c.id, idx: f.idx, w: meta.fw, h: meta.fh, img: x.getImageData(0, 0, meta.fw, meta.fh), mask, alpha: a };
      paintTint(); ed.overlayDraw(); E.refresh?.();
      return cur;
    } finally { if (want === f.key) want = null; }
  }
  function paintTint() {
    if (!cur) return; const { w, h, mask } = cur;
    if (!tint || tint.width !== w || tint.height !== h) tint = new OffscreenCanvas(w, h);
    const x = tint.getContext('2d'); const id = x.createImageData(w, h); const d = id.data;
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) { d[j] = 64; d[j + 1] = 150; d[j + 2] = 255; d[j + 3] = Math.round(mask[i] * 115); }
    x.putImageData(id, 0, 0);
  }

  /** Preview pixels (sequence px) to the shape's pixels. */
  function toCell(c, p) { const pl = clipPlacement(E, c); const s = pl.toSource(p, true); return s ? { x: (s.x * cur.w) / pl.vw, y: (s.y * cur.h) / pl.vh } : null; }
  /** How many of the shape's pixels one screen pixel covers on the preview. */
  function cellPerCss(c, el) {
    const pl = clipPlacement(E, c); const q = pl.quad(1); const mx = (q[0][0] + q[2][0]) / 2, my = (q[0][1] + q[2][1]) / 2;
    const a = pl.toSource({ x: mx, y: my }, true), b = pl.toSource({ x: mx + 20, y: my }, true);
    const srcPerSeq = Math.hypot(b.x - a.x, b.y - a.y) / 20 || 1; const rw = el?.getBoundingClientRect?.().width || E.seq.w;
    return (E.seq.w / rw) * srcPerSeq * (c.mask.fw / pl.vw);
  }

  function pointer(e, p) {
    if (e.button !== 0 || stroke || busy) return;
    const c = clip(); if (!c) { toast('Pick a subject with AI Select first, then touch up its selection with the brush.'); return; }
    const f = frameOf(c); if (!f) { toast('Move the playhead over this clip to touch up its selection.'); return; }
    if (cur?.key !== f.key) { prepare(); toast('Getting this frame ready. Paint again in a moment.', { ms: 2000 }); return; }
    const mode = e.altKey ? other(opts.mode) : opts.mode;
    const radius = Math.max(0.75, (opts.size / 2) * cellPerCss(c, e.currentTarget || e.target));
    stroke = { c, mode, raf: 0, before: cur.mask.slice(), brush: new SelectionBrush(cur.img, cur.mask, { mode, radius, snap: opts.snap }) };
    hoverP = p; const q = toCell(c, p); if (q) stroke.brush.add(q.x, q.y); paintFrame();
    const target = e.currentTarget || e.target;
    try { target.setPointerCapture?.(e.pointerId); } catch { /* fine without */ }
    const mv = (ev) => { if (!stroke) return; hoverP = E.toSeq(ev); const q2 = toCell(c, hoverP); if (q2) { stroke.brush.add(q2.x, q2.y); stroke.raf ||= requestAnimationFrame(paintFrame); } };
    const detach = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
    const up = () => { detach(); end(); };
    stroke.detach = detach;
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  /** A long press on a touch screen opens the brush's menu: the stroke it started is dropped. */
  function cancel() {
    const st = stroke; if (!st) return; stroke = null; cancelAnimationFrame(st.raf); st.detach();
    cur.mask.set(st.before); show(st.c); E.engine.dropLiveMask(); smart.clearLive(); ed.overlayDraw();
  }
  /** Work out what was painted since the last screen update and show it (preview, outline and tint). */
  function paintFrame() { const st = stroke; if (!st) return; st.raf = 0; if (st.brush.apply()) show(st.c); ed.overlayDraw(); }
  function show(c) {
    const { alpha: a, mask: m } = cur; for (let i = 0; i < m.length; i++) a[i] = Math.round(m[i] * 255);
    E.engine.liveMask(c, cur.idx, a); smart.setLive(c.mask, cur.idx, a); paintTint();
  }
  function end() {
    const st = stroke; if (!st) return; stroke = null; cancelAnimationFrame(st.raf);
    st.brush.end(); show(st.c); ed.overlayDraw();
    let changed = false; for (let i = 0; i < st.before.length; i++) if (Math.abs(st.before[i] - cur.mask[i]) > 0.004) { changed = true; break; }
    if (!changed) { E.engine.dropLiveMask(); smart.clearLive(); ed.overlayDraw(); return; }
    save(st.c, 'Selection brush: ' + LABELS[st.mode]);
  }
  /** Keep the touched-up frame: its own small picture, then the clip remembers it (one Undo step per stroke). */
  function save(c, label) {
    const snap = { clipId: c.id, idx: cur.idx, w: cur.w, h: cur.h, a: cur.alpha.slice() };
    saving = saving.then(async () => {
      const cv = new OffscreenCanvas(snap.w, snap.h); const x = cv.getContext('2d'); const id = x.createImageData(snap.w, snap.h);
      for (let i = 0, j = 0; i < snap.a.length; i++, j += 4) { id.data[j] = id.data[j + 1] = id.data[j + 2] = 255; id.data[j + 3] = snap.a[i]; }
      x.putImageData(id, 0, 0);
      const blob = await cv.convertToBlob({ type: 'image/png' });
      const rec = await E.ctx.project.assets.add(blob, { name: 'Subject mask (touched up)', type: 'image', internal: true });
      E.engine.putMaskTex(rec.id, snap.a, snap.w, snap.h); smart.keepFix(rec.id, snap.a);
      E.edit(label, (sq) => {
        const cc = sq.clips.find((k) => k.id === snap.clipId); if (!cc?.mask) return;
        cc.mask = { ...cc.mask, fixes: { ...(cc.mask.fixes || {}), [snap.idx]: rec.id } };
      }, { merge: false });
      const c2 = clip();
      if (cur && cur.clipId === snap.clipId && cur.idx === snap.idx && c2?.id === snap.clipId) cur.key = [c2.id, c2.mask.assetId, snap.idx, rec.id].join('|'); // still the shape on screen: no need to read it back
      if (!stroke) { E.engine.dropLiveMask(); smart.clearLive(); }
      ed.overlayDraw(); E.refresh?.();
    }).catch((err) => { E.engine.dropLiveMask(); smart.clearLive(); toast('The touch-up could not be saved: ' + (err?.message || err), { kind: 'error' }); });
    return saving;
  }

  /** Track the frames after this one again, starting from the touched-up shape. */
  async function carry() {
    const c = clip(); const f = c && frameOf(c); if (!f || busy) return;
    if (!fixed(c, f.idx)) { toast('Touch up this frame with the brush first, then carry the fix forward.'); return; }
    await saving;
    const meta = c.mask; const a = await smart.cellAlpha(meta, f.idx); if (!a) return;
    const later = Object.keys(meta.fixes).map(Number).filter((i) => i > f.idx).sort((x, y) => x - y);
    const to = later.length ? later[0] - 1 : meta.count - 1;
    if (to <= f.idx) { toast(later.length ? 'The next frame is touched up already.' : 'This is the last tracked frame.'); return; }
    busy = true; E.refresh?.();
    try { await trackSubject(E, c, null, { at: meta.start + f.idx / meta.fps, mask: { data: a, w: meta.fw, h: meta.fh }, carry: { from: f.idx, to } }); }
    finally { busy = false; cur = null; ed.overlayDraw(); E.refresh?.(); }
  }

  /* ---------- On the preview ---------- */
  function hover(p, e) { hoverP = p; if (e) alt = e.altKey; prepare(); ed.overlayDraw(); }
  /** The selection on this frame, in blue (under the outline). */
  function drawTint(x, cv) {
    const c = clip(); if (!c) return;
    prepare();
    const pl = clipPlacement(E, c); const k = cv.width / E.seq.w;
    if (cur && cur.clipId === c.id && tint) { x.save(); x.setTransform(...pl.maskMatrix(cur.w, cur.h, k)); x.imageSmoothingEnabled = true; x.drawImage(tint, 0, 0); x.restore(); }
  }
  /** The brush circle with + (add), − (remove) or a ring (soft edges). */
  function drawCursor(x, cv) {
    if (!hoverP || !clip()) return;
    const k = cv.width / E.seq.w;
    const cssK = cv.width / (cv.getBoundingClientRect?.().width || cv.width);
    const sx = hoverP.x * k, sy = hoverP.y * k, r = Math.max(2, (opts.size / 2) * cssK);
    const mode = stroke ? stroke.mode : alt ? other(opts.mode) : opts.mode; const s = Math.min(6, Math.max(3, r * 0.3)) * cssK;
    x.save(); x.beginPath(); x.arc(sx, sy, r, 0, Math.PI * 2);
    x.strokeStyle = 'rgba(0,0,0,.7)'; x.lineWidth = 2.5 * cssK; x.stroke();
    x.strokeStyle = mode === 'remove' ? '#ff9b9b' : '#a9d0ff'; x.lineWidth = 1.2 * cssK; if (mode === 'edges') x.setLineDash([4 * cssK, 3 * cssK]); x.stroke(); x.setLineDash([]);
    const sign = () => {
      x.beginPath();
      if (mode === 'edges') x.arc(sx, sy, s * 0.6, 0, Math.PI * 2);
      else { x.moveTo(sx - s, sy); x.lineTo(sx + s, sy); if (mode === 'add') { x.moveTo(sx, sy - s); x.lineTo(sx, sy + s); } }
      x.stroke();
    };
    x.lineCap = 'round'; x.strokeStyle = 'rgba(0,0,0,.6)'; x.lineWidth = 3.5 * cssK; sign(); x.strokeStyle = '#fff'; x.lineWidth = 1.5 * cssK; sign();
    x.restore();
  }
  function hintText() {
    const c = clip(); if (!c) return 'Select a clip with a tracked subject (AI Select) to touch it up';
    const f = frameOf(c); if (!f) return 'Move the playhead over the clip to touch up its selection';
    const what = opts.mode === 'edges' ? 'Paint along hair or a blurry edge to soften it' : opts.mode === 'remove' ? 'Paint over what to take away (Alt adds)' : 'Paint over what to add (Alt takes away)';
    return `${what} · [ ] size · frame ${f.idx + 1} of ${c.mask.count}${fixed(c, f.idx) ? ' · touched up' : ''}`;
  }
  function leave() {
    if (stroke) end(); hoverP = null; cur = null; want = null; tint = null;
  }
  function key(e) {
    if (E.tool !== 'selbrush') return false;
    if (e.key === 'Alt') { alt = e.type === 'keydown'; ed.overlayDraw(); return false; }
    if (e.ctrlKey || e.metaKey) return false;
    if (e.key === '[') { opts.size = Math.max(4, Math.round(opts.size * 0.85)); ed.overlayDraw(); E.refresh?.(); return true; }
    if (e.key === ']') { opts.size = Math.min(400, Math.round(opts.size * 1.18 + 1)); ed.overlayDraw(); E.refresh?.(); return true; }
    if (e.key === 'Escape') { E.setTool('select'); return true; }
    return false;
  }

  /** The brush's options, shown in the AI Select section while it is in use. */
  function panel() {
    const c = clip(); const f = c && frameOf(c); const fx = f && fixed(c, f.idx);
    return h('div.stack',
      segmented({ options: [
        { value: 'add', label: 'Add', icon: 'plus', title: 'Paint over what to add. The edges snap to the picture.' },
        { value: 'remove', label: 'Remove', icon: 'minus', title: 'Paint over what to take away. The edges snap to the picture.' },
        { value: 'edges', label: 'Soft edges', icon: 'feather', title: 'Paint along hair, fur or a blurry edge so it blends in naturally.' }], value: opts.mode, onChange: (v) => { opts.mode = v; ed.overlayDraw(); E.refresh?.(); } }),
      slider({ label: 'Size', min: 4, max: 400, value: opts.size, unit: ' px', onInput: (v) => { opts.size = v; ed.overlayDraw(); } }).el,
      opts.mode === 'edges' ? null : toggle({ label: 'Snap to edges', value: opts.snap, title: 'Follow the outlines in the picture as you paint', onChange: (v) => { opts.snap = v; } }),
      h('div.small.muted', !f ? 'Move the playhead over the clip.' : fx ? `Frame ${f.idx + 1} is touched up. Carry the fix forward to track the frames after it again from your shape.` : `Paint on the preview to fix frame ${f.idx + 1}. Each frame you touch up keeps your shape.`),
      h('div.row',
        button({ label: busy ? 'Tracking…' : 'Carry forward', icon: 'fast-forward', size: 'sm', disabled: !fx || busy, title: 'Track the frames after this one again, starting from your fix (up to the next frame you touched up)', onClick: () => carry() }),
        h('div.spacer'),
        button({ label: 'Done', size: 'sm', variant: 'primary', onClick: () => E.setTool('select') })));
  }
  function contextItems() {
    const c = clip(); const f = c && frameOf(c);
    return [
      ...['add', 'remove', 'edges'].map((m) => ({ label: m === 'edges' ? 'Soft edges' : m[0].toUpperCase() + m.slice(1), icon: m === 'add' ? 'plus' : m === 'remove' ? 'minus' : 'feather', checked: opts.mode === m, onClick: () => { opts.mode = m; ed.overlayDraw(); E.refresh?.(); } })),
      { label: 'Snap to edges', checked: opts.snap, onClick: () => { opts.snap = !opts.snap; E.refresh?.(); } }, '-',
      { label: 'Carry this fix forward', icon: 'fast-forward', disabled: !(f && fixed(c, f.idx)) || busy, onClick: () => carry() },
      { label: 'Done', onClick: () => E.setTool('select') },
    ];
  }

  return { pointer, cancel, hover, drawTint, drawCursor, hintText, leave, key, panel, contextItems, carry, get busy() { return busy; } };
}
