// The keyframe graph editor for Enterprise Effects: every animated value of the selected clip as a curve you can
// shape (drag keyframes, pull bezier handles, pick an ease), plus a simpler "Keyframes" view with one row per value.
import { h, clear, clamp, isTyping } from '../../core/dom.js';
import { seqTimecode } from './rates.js';
import { icon } from '../../core/icons.js';
import { iconBtn, segmented, toast } from '../../core/ui.js';
import { evalProp, setKeyframe } from './sequence.js';
import { EASE_PRESETS, handlesOf, easeOf } from './easing.js';
import { effectById } from './effects-lib.js';

const COLORS = ['#ff6b6b', '#4fd1ff', '#ffd84d', '#5cff8f', '#c084fc', '#ff9f43', '#22d3ee', '#f472b6', '#a3e635', '#fb7185'];
const NAMES = { 'transform.x': 'Position X', 'transform.y': 'Position Y', 'transform.scale': 'Scale', 'transform.rotation': 'Rotation', 'transform.opacity': 'Opacity', volume: 'Volume',
  'wiggle.freq': 'Wiggle speed', 'wiggle.pos': 'Wiggle move', 'wiggle.rot': 'Wiggle turn', 'wiggle.scale': 'Wiggle zoom',
  'shape.w': 'Width', 'shape.h': 'Height', 'shape.radius': 'Roundness', 'shape.inner': 'Star inner size', 'shape.strokeWidth': 'Outline width', 'shape.trimStart': 'Trim start', 'shape.trimEnd': 'Trim end', 'shape.trimOffset': 'Trim offset',
  'shape.fill': 'Fill color', 'shape.fill2': 'Second color', 'shape.stroke': 'Outline color', 'shape.points': 'Path', 'shape.gradAngle': 'Gradient angle' };
export function propName(c, path) {
  if (NAMES[path]) return NAMES[path];
  let m = path.match(/^fx\.([^.]+)\.(.+)$/);
  if (m) { const fxi = (c.effects || []).find((e) => e.id === m[1]); const fx = fxi && effectById(fxi.type); const p = fx?.params.find((q) => q.id === m[2]); return `${fx?.name || 'Effect'}: ${p?.label || m[2]}`; }
  m = path.match(/^mask\.([^.]+)\.(.+)$/);
  if (m) { const i = (c.masks || []).findIndex((x) => x.id === m[1]); const nm = c.masks?.[i]?.name || 'Mask ' + (i + 1); return `${nm}: ${{ points: 'Shape', feather: 'Feather', expand: 'Expansion', opacity: 'Opacity' }[m[2]] || m[2]}`; }
  return path;
}
const isNum = (kfs) => kfs.every((k) => typeof k.v === 'number');

export function createGraphEditor(E, { onClose } = {}) {
  let mode = localStorage.getItem('enterprise.graph.mode') || 'graph';
  let view = null; // { t0, t1 } in the clip's own seconds
  let clipId = null; const hidden = new Set(); let solo = null;
  let selected = new Set(); // keyframe objects
  let boxSel = null, hoverKey = null;
  const canvas = h('canvas.ge-canvas');
  const list = h('div.ge-list');
  const title = h('span.ge-title');
  const modeSeg = segmented({ options: [{ value: 'graph', label: 'Graph', title: 'Values as curves: shape the motion with bezier handles' }, { value: 'sheet', label: 'Keyframes', title: 'One row per value: move keyframes in time' }], value: mode, onChange: (v) => { mode = v; localStorage.setItem('enterprise.graph.mode', v); render(); } });
  const easeBar = h('div.ge-eases', EASE_PRESETS.map((p) => h('button.ge-ease', { type: 'button', dataset: { tip: p.label + ': ' + p.tip + ' (applies to the selected keyframes)' }, onclick: () => applyEase(p.id) }, easeIcon(p.id), h('span', p.label))));
  const el = h('div.ge', { tabindex: '-1' },
    h('div.ge-head', icon('spline', 15), title, modeSeg, easeBar, h('div.spacer'),
      iconBtn('scan', 'Fit all keyframes in view', () => { fit(); draw(); }, { size: 'sm' }),
      iconBtn('trash-2', 'Delete the selected keyframes (Delete)', () => deleteSelected(), { size: 'sm' }),
      iconBtn('x', 'Back to the timeline', () => onClose?.(), { size: 'sm' })),
    h('div.ge-body', list, h('div.ge-plot', canvas)));
  const x = canvas.getContext('2d');
  new ResizeObserver(() => draw()).observe(canvas);

  const clip = () => { const c = E.primary(); return c && c.type !== 'audio' ? c : null; };
  const props = (c) => Object.keys(c.keyframes || {}).filter((p) => c.keyframes[p]?.length).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const order = (p) => (p.startsWith('transform.') ? 0 : p.startsWith('shape.') ? 1 : p.startsWith('mask.') ? 2 : p.startsWith('wiggle.') ? 3 : p.startsWith('fx.') ? 4 : 5);
  const colorOf = (c, p) => COLORS[props(c).indexOf(p) % COLORS.length];
  const shown = (c) => props(c).filter((p) => (solo ? p === solo : !hidden.has(p)) && (mode === 'sheet' || isNum(c.keyframes[p])));
  function fit() { const c = clip(); if (!c) return; view = { t0: -0.05 * c.dur, t1: c.dur * 1.05 }; }

  /* ---------- geometry ---------- */
  const PAD = { l: 52, r: 16, t: 26, b: 14 }; const ROW = 26;
  const dims = () => ({ W: canvas.clientWidth, H: canvas.clientHeight });
  const tx = (t) => { const { W } = dims(); return PAD.l + ((t - view.t0) / (view.t1 - view.t0)) * (W - PAD.l - PAD.r); };
  const tOf = (px) => { const { W } = dims(); return view.t0 + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (view.t1 - view.t0); };
  function range(c, p) { // value range of a curve, with room for overshoot
    const kfs = c.keyframes[p]; let lo = Infinity, hi = -Infinity;
    for (const k of kfs) { lo = Math.min(lo, k.v); hi = Math.max(hi, k.v); }
    for (let i = 0; i < kfs.length - 1; i++) for (let s = 1; s < 16; s++) { const v = evalProp(c, p, kfs[i].t + ((kfs[i + 1].t - kfs[i].t) * s) / 16, 0); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (hi - lo < 1e-6) { const m = Math.max(1, Math.abs(hi) * 0.1); lo -= m; hi += m; }
    const pad = (hi - lo) * 0.08; return [lo - pad, hi + pad];
  }
  const ranges = new Map();
  const vy = (c, p, v) => { const { H } = dims(); const [lo, hi] = ranges.get(p) || range(c, p); return PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b); };
  const vOf = (c, p, py) => { const { H } = dims(); const [lo, hi] = ranges.get(p) || range(c, p); return lo + (1 - (py - PAD.t) / (H - PAD.t - PAD.b)) * (hi - lo); };
  const rowY = (i) => PAD.t + 8 + i * ROW + ROW / 2;
  /** Screen position of keyframe k of path p. */
  function keyPos(c, p, k, rowIndex) { return mode === 'graph' ? [tx(k.t), vy(c, p, k.v)] : [tx(k.t), rowY(rowIndex)]; }
  /** Handles of the segment that starts at kfs[i] (graph mode, numeric, bezier-able). */
  function segHandles(c, p, i) {
    const kfs = c.keyframes[p]; const a = kfs[i], b = kfs[i + 1]; if (!b) return null;
    const bz = handlesOf(a); if (!bz) return null; const dt = b.t - a.t, dv = b.v - a.v;
    return { a, b, bz, h1: [tx(a.t + bz[0] * dt), vy(c, p, a.v + bz[1] * dv)], h2: [tx(a.t + bz[2] * dt), vy(c, p, a.v + bz[3] * dv)] };
  }

  /* ---------- drawing ---------- */
  function draw() {
    const d = devicePixelRatio; const { W, H } = dims(); if (!W || !H) return;
    if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
    x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, W, H);
    const c = clip();
    if (!c || !props(c).length) { x.fillStyle = '#8b95a7'; x.font = '13px Inter, sans-serif'; x.textAlign = 'center'; x.fillText(c ? 'This clip has no keyframes yet. Click a ◆ next to a value on the right, or use Animate presets.' : 'Select a clip to see its keyframes.', W / 2, H / 2); return; }
    if (!view || clipId !== c.id) { clipId = c.id; fit(); selected = new Set(); }
    const ps = shown(c); ranges.clear(); if (mode === 'graph') for (const p of ps) ranges.set(p, range(c, p));
    // time grid and ruler
    const span = view.t1 - view.t0; const step = niceStep(span / Math.max(2, (W - PAD.l) / 90));
    x.font = '11px Inter, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillStyle = 'rgba(255,255,255,.04)'; x.fillRect(tx(0), 0, tx(c.dur) - tx(0), H); // the clip's own time
    for (let t = Math.ceil(view.t0 / step) * step; t <= view.t1; t += step) {
      const X = tx(t); x.strokeStyle = 'rgba(255,255,255,.07)'; x.beginPath(); x.moveTo(X, PAD.t); x.lineTo(X, H); x.stroke();
      x.fillStyle = '#8b95a7'; x.fillText(seqTimecode(E.seq, c.start + t).replace(/^0:/, ''), X, 11);
    }
    x.strokeStyle = 'rgba(255,255,255,.12)'; x.beginPath(); x.moveTo(0, PAD.t - 0.5); x.lineTo(W, PAD.t - 0.5); x.stroke();
    if (mode === 'graph') {
      if (ps.length === 1) { // value axis for a single curve
        const p = ps[0]; const [lo, hi] = ranges.get(p); const vs = niceStep((hi - lo) / 5);
        x.textAlign = 'right'; x.fillStyle = '#8b95a7';
        for (let v = Math.ceil(lo / vs) * vs; v <= hi; v += vs) { const Y = vy(c, p, v); x.strokeStyle = 'rgba(255,255,255,.06)'; x.beginPath(); x.moveTo(PAD.l, Y); x.lineTo(W, Y); x.stroke(); x.fillText(fmtVal(p, v), PAD.l - 6, Y); }
      } else { x.fillStyle = '#6b7385'; x.textAlign = 'left'; x.fillText('Each curve is scaled to fit. Click a name on the left to see one with its values.', PAD.l + 6, H - 8); }
      for (const p of ps) {
        const col = colorOf(c, p); x.strokeStyle = col; x.lineWidth = 1.6; x.beginPath();
        const n = Math.max(40, Math.round(W - PAD.l)); for (let i = 0; i <= n; i++) { const t = view.t0 + (span * i) / n; const v = evalProp(c, p, clamp(t, 0, c.dur), 0); const X = tx(t), Y = vy(c, p, v); if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }
        x.stroke();
        const kfs = c.keyframes[p];
        kfs.forEach((k, i) => { // handles of selected keyframes
          if (!selected.has(k)) return;
          const own = segHandles(c, p, i), prev = i > 0 ? segHandles(c, p, i - 1) : null;
          x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 1;
          for (const [hx, hy, ax, ay] of [own && [...own.h1, tx(k.t), vy(c, p, k.v)], prev && [...prev.h2, tx(k.t), vy(c, p, k.v)]].filter(Boolean)) { x.beginPath(); x.moveTo(ax, ay); x.lineTo(hx, hy); x.stroke(); x.beginPath(); x.arc(hx, hy, 4, 0, Math.PI * 2); x.fillStyle = '#0b1020'; x.fill(); x.strokeStyle = col; x.stroke(); x.strokeStyle = 'rgba(255,255,255,.55)'; }
        });
        kfs.forEach((k) => { const [X, Y] = keyPos(c, p, k); drawKey(X, Y, k, col, selected.has(k), hoverKey === k); });
      }
    } else {
      ps.forEach((p, ri) => {
        const Y = rowY(ri); const col = colorOf(c, p);
        x.fillStyle = ri % 2 ? 'rgba(255,255,255,.02)' : 'rgba(255,255,255,.045)'; x.fillRect(PAD.l, Y - ROW / 2, W - PAD.l, ROW);
        const kfs = c.keyframes[p]; x.strokeStyle = col + '88'; x.lineWidth = 2;
        for (let i = 0; i < kfs.length - 1; i++) if (kfs[i].ease !== 'hold' && JSON.stringify(kfs[i].v) !== JSON.stringify(kfs[i + 1].v)) { x.beginPath(); x.moveTo(tx(kfs[i].t), Y); x.lineTo(tx(kfs[i + 1].t), Y); x.stroke(); }
        kfs.forEach((k) => drawKey(tx(k.t), Y, k, col, selected.has(k), hoverKey === k));
      });
    }
    // playhead
    const ph = tx(E.engine.time - c.start); x.strokeStyle = '#ffd84d'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(ph, 0); x.lineTo(ph, H); x.stroke();
    x.fillStyle = '#ffd84d'; x.beginPath(); x.moveTo(ph - 5, 0); x.lineTo(ph + 5, 0); x.lineTo(ph, 7); x.fill();
    if (boxSel) { x.strokeStyle = '#4fd1ff'; x.fillStyle = 'rgba(79,209,255,.12)'; x.lineWidth = 1; const r = rectOf(boxSel); x.fillRect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0); x.strokeRect(r.x0 + 0.5, r.y0 + 0.5, r.x1 - r.x0, r.y1 - r.y0); }
  }
  function drawKey(X, Y, k, col, sel, hov) {
    const r = sel || hov ? 6 : 5; x.save(); x.translate(X, Y); x.fillStyle = sel ? '#ffd84d' : '#0b1020'; x.strokeStyle = sel ? '#ffd84d' : col; x.lineWidth = 1.6; x.beginPath();
    if (k.ease === 'hold') x.rect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
    else if (k.ease === 'linear') { x.moveTo(0, -r); x.lineTo(r, 0); x.lineTo(0, r); x.lineTo(-r, 0); x.closePath(); }
    else if (['back', 'bounce', 'elastic', 'anticipate'].includes(k.ease)) { x.moveTo(0, -r); x.lineTo(r * 0.95, r * 0.75); x.lineTo(-r * 0.95, r * 0.75); x.closePath(); }
    else x.arc(0, 0, r * 0.85, 0, Math.PI * 2);
    x.fill(); x.stroke(); x.restore();
  }
  const rectOf = (b) => ({ x0: Math.min(b.x0, b.x1), x1: Math.max(b.x0, b.x1), y0: Math.min(b.y0, b.y1), y1: Math.max(b.y0, b.y1) });

  /* ---------- the list of animated values ---------- */
  function renderList() {
    clear(list); const c = clip(); title.textContent = c ? 'Keyframes · ' + (c.name || (c.type === 'text' ? c.text?.content?.split('\n')[0] : c.type) || 'Clip') : 'Keyframes';
    if (!c) return;
    const ps = props(c); if (solo && !ps.includes(solo)) solo = null;
    for (const p of ps) {
      const numeric = isNum(c.keyframes[p]); const off = solo ? p !== solo : hidden.has(p);
      list.append(h('div.ge-prop', { class: (off ? 'off' : '') + (solo === p ? ' solo' : '') + (!numeric && mode === 'graph' ? ' dim' : ''), dataset: { tip: numeric || mode === 'sheet' ? 'Click to show only this value; click again to show all' : 'Shown in the Keyframes view' }, onclick: () => { solo = solo === p ? null : p; render(); } },
        h('span.ge-dot', { style: { background: colorOf(c, p) } }), h('span.grow', propName(c, p)), h('span.ge-count', String(c.keyframes[p].length)),
        h('button.ge-eye', { type: 'button', dataset: { tip: off ? 'Show' : 'Hide' }, onclick: (e) => { e.stopPropagation(); if (hidden.has(p)) hidden.delete(p); else hidden.add(p); solo = null; render(); } }, icon(off ? 'eye-off' : 'eye', 13))));
    }
  }

  /* ---------- editing ---------- */
  function hitKey(c, px, py) {
    const ps = shown(c); let best = null, bd = 9;
    ps.forEach((p, ri) => c.keyframes[p].forEach((k) => { const [X, Y] = mode === 'graph' ? [tx(k.t), vy(c, p, k.v)] : [tx(k.t), rowY(ri)]; const dd = Math.hypot(X - px, Y - py); if (dd < bd) { bd = dd; best = { p, k }; } }));
    return best;
  }
  function hitHandle(c, px, py) {
    if (mode !== 'graph') return null;
    for (const p of shown(c)) {
      const kfs = c.keyframes[p];
      for (let i = 0; i < kfs.length; i++) {
        if (!selected.has(kfs[i])) continue;
        const own = segHandles(c, p, i), prev = i > 0 ? segHandles(c, p, i - 1) : null;
        if (own && Math.hypot(own.h1[0] - px, own.h1[1] - py) < 9) return { p, seg: i, which: 1 };
        if (prev && Math.hypot(prev.h2[0] - px, prev.h2[1] - py) < 9) return { p, seg: i - 1, which: 2 };
      }
    }
    return null;
  }
  let checkpointed = false;
  const begin = (label) => { if (!checkpointed) { E.seqCtx.history.checkpoint(label, { merge: false }); checkpointed = true; } };
  const commit = () => { if (checkpointed) { checkpointed = false; E.seqCtx.changed('keyframes'); } };
  canvas.addEventListener('pointerdown', (e) => {
    const c = clip(); if (!c || !view) return; el.focus({ preventScroll: true });
    const r = canvas.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
    canvas.setPointerCapture(e.pointerId);
    if (py < PAD.t) { // ruler: move the playhead
      const seek = (cx) => E.engine.seek(c.start + clamp(tOf(cx), 0, c.dur));
      seek(px); const mv = (ev) => seek(ev.clientX - r.left); const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); };
      canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); return;
    }
    const hd = hitHandle(c, px, py);
    if (hd) { // pull a bezier handle
      const kfs = c.keyframes[hd.p]; const a = kfs[hd.seg], b = kfs[hd.seg + 1];
      const mv = (ev) => {
        begin('Shape the curve'); const qx = ev.clientX - r.left, qy = ev.clientY - r.top;
        const bz = [...(handlesOf(a) || [0.45, 0, 0.55, 1])]; const dt = b.t - a.t || 1e-6, dv = b.v - a.v;
        const hxv = clamp((tOf(qx) - a.t) / dt, 0, 1); const hyv = Math.abs(dv) > 1e-9 ? (vOf(c, hd.p, qy) - a.v) / dv : (hd.which === 1 ? bz[1] : bz[3]);
        if (hd.which === 1) { bz[0] = round3(hxv); bz[1] = round3(clamp(hyv, -2, 3)); } else { bz[2] = round3(hxv); bz[3] = round3(clamp(hyv, -2, 3)); }
        a.ease = 'bezier'; a.bz = bz; E.engine.requestRender(); draw();
      };
      const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); commit(); };
      canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); return;
    }
    const hit = hitKey(c, px, py);
    if (hit) { // select and drag keyframes
      const wasSelected = selected.has(hit.k);
      if (e.shiftKey) { if (wasSelected) selected.delete(hit.k); else selected.add(hit.k); }
      else if (!wasSelected) selected = new Set([hit.k]);
      const vis = new Set(shown(c)); // only what you can see moves
      const moving = [...selected].map((k) => ({ k, t: k.t, v: k.v, p: pathOf(c, k) })).filter((m) => m.p && vis.has(m.p));
      const fps = E.seq.fps || 30; let axis = null, moved = false;
      const mv = (ev) => {
        const qx = ev.clientX - r.left, qy = ev.clientY - r.top; let dx = qx - px, dy = qy - py;
        if (ev.shiftKey) { axis ||= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; if (axis === 'x') dy = 0; else dx = 0; } else axis = null;
        if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && !checkpointed) return;
        begin('Move keyframes'); moved = true;
        const dt = tOf(px + dx) - tOf(px);
        for (const m of moving) {
          let t = clamp(m.t + dt, 0, c.dur); if (!ev.altKey) t = Math.round(t * fps) / fps; m.k.t = t;
          if (mode === 'graph' && typeof m.v === 'number' && dy) m.k.v = round3(m.v + (vOf(c, m.p, py + dy) - vOf(c, m.p, py)));
        }
        for (const p of new Set(moving.map((m) => m.p))) c.keyframes[p].sort((a, b) => a.t - b.t);
        E.engine.requestRender(); draw();
      };
      // a click (no drag) on one of several selected keyframes selects just that one
      const up = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up); if (!moved && wasSelected && !e.shiftKey) selected = new Set([hit.k]); commit(); draw(); };
      canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up); draw(); return;
    }
    // empty space: box select
    if (!e.shiftKey) selected = new Set();
    boxSel = { x0: px, y0: py, x1: px, y1: py }; draw();
    const mv = (ev) => { boxSel.x1 = ev.clientX - r.left; boxSel.y1 = ev.clientY - r.top; draw(); };
    const up = () => {
      canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', up);
      const R = rectOf(boxSel); boxSel = null;
      shown(c).forEach((p, ri) => c.keyframes[p].forEach((k) => { const [X, Y] = mode === 'graph' ? [tx(k.t), vy(c, p, k.v)] : [tx(k.t), rowY(ri)]; if (X >= R.x0 && X <= R.x1 && Y >= R.y0 && Y <= R.y1) selected.add(k); }));
      draw();
    };
    canvas.addEventListener('pointermove', mv); canvas.addEventListener('pointerup', up);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return; const c = clip(); if (!c || !view) return; const r = canvas.getBoundingClientRect();
    const hit = hitKey(c, e.clientX - r.left, e.clientY - r.top); const k = hit?.k || null;
    canvas.style.cursor = hitHandle(c, e.clientX - r.left, e.clientY - r.top) ? 'grab' : k ? 'pointer' : e.clientY - r.top < PAD.t ? 'col-resize' : 'default';
    if (k !== hoverKey) { hoverKey = k; draw(); }
  });
  canvas.addEventListener('dblclick', (e) => { // add a keyframe on a curve (graph) or a row (keyframes)
    const c = clip(); if (!c || !view) return; const r = canvas.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
    if (hitKey(c, px, py)) return; const t = clamp(Math.round(tOf(px) * (E.seq.fps || 30)) / (E.seq.fps || 30), 0, c.dur); const ps = shown(c);
    let p = null;
    if (mode === 'graph') { let bd = 12; for (const q of ps) { const Y = vy(c, q, evalProp(c, q, t, 0)); if (Math.abs(Y - py) < bd) { bd = Math.abs(Y - py); p = q; } } }
    else { const ri = Math.floor((py - PAD.t - 8) / ROW); p = ps[ri] || null; }
    if (!p) return;
    E.edit('Add keyframe', () => setKeyframe(c, p, t, JSON.parse(JSON.stringify(evalProp(c, p, t, 0))), c.keyframes[p].find((k) => k.t <= t)?.ease || 'ease'), { merge: false });
  });
  canvas.addEventListener('wheel', (e) => {
    if (!view) return; e.preventDefault(); const r = canvas.getBoundingClientRect(); const at = tOf(e.clientX - r.left); const span = view.t1 - view.t0;
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const d = ((e.shiftKey ? e.deltaY : e.deltaX) / Math.max(1, r.width)) * span; view.t0 += d; view.t1 += d; }
    else { const f = Math.exp(e.deltaY * 0.0015); const ns = clamp(span * f, 0.05, 3600); view.t0 = at - ((at - view.t0) / span) * ns; view.t1 = view.t0 + ns; }
    draw();
  }, { passive: false });
  function pathOf(c, k) { for (const p of props(c)) if (c.keyframes[p].includes(k)) return p; return null; }
  function applyEase(id) {
    const c = clip(); if (!c) return; if (!selected.size) { toast('Select keyframes first: click one, or drag a box around several.'); return; }
    E.edit('Ease: ' + (EASE_PRESETS.find((p) => p.id === id)?.label || id), () => { for (const k of selected) { k.ease = id; delete k.bz; } }, { merge: false });
  }
  function deleteSelected() {
    const c = clip(); if (!c || !selected.size) return false;
    E.edit('Delete keyframes', () => { for (const p of props(c)) { c.keyframes[p] = c.keyframes[p].filter((k) => !selected.has(k)); if (!c.keyframes[p].length) delete c.keyframes[p]; } }, { merge: false });
    selected = new Set(); return true;
  }
  function key(e) {
    if (!visible() || !el.contains(document.activeElement) && document.activeElement !== el) return false;
    if (isTyping(e)) return false;
    // never falls through to deleting the clip while you work on its keyframes
    if (e.key === 'Delete' || e.key === 'Backspace') { if (!deleteSelected()) toast('Select keyframes to delete: click one, or drag a box around several.'); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { const c = clip(); if (!c) return false; selected = new Set(shown(c).flatMap((p) => c.keyframes[p])); draw(); return true; }
    return false;
  }
  const visible = () => el.isConnected && el.offsetParent !== null;
  function render() {
    if (!visible()) return;
    const c = clip(); if (c?.id !== clipId) { clipId = null; view = null; }
    // keep the selection only for keyframes that still exist (undo replaces them)
    if (c) { const all = new Set(shown(c).flatMap((p) => c.keyframes[p])); selected = new Set([...selected].filter((k) => all.has(k))); } // hidden values drop out of the selection too
    modeSeg.set?.(mode); renderList(); draw();
  }
  return { el, render, draw, key, get visible() { return visible(); }, get selection() { return selected; }, fit: () => { fit(); draw(); } };
}

function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(1e-9, raw)))); const n = raw / p; return (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * p; }
const round3 = (v) => Math.round(v * 1000) / 1000;
function fmtVal(p, v) {
  if (p.endsWith('opacity') || p === 'volume') return Math.round(v * 100) + '%';
  if (p.endsWith('scale') && p.startsWith('transform')) return Math.round(v * 100) + '%';
  if (p.endsWith('rotation') || p.endsWith('rot') || p.endsWith('Angle')) return Math.round(v) + '°';
  return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
}
/** A tiny drawing of an ease curve for the ease buttons. */
function easeIcon(id) {
  const cv = h('canvas', { width: 28, height: 20, class: 'ge-ease-ico' }); const x = cv.getContext('2d'); const f = easeOf({ ease: id });
  x.strokeStyle = '#c8d1e0'; x.lineWidth = 1.6; x.beginPath();
  for (let i = 0; i <= 28; i++) { const t = i / 28; const v = id === 'hold' ? (t < 0.999 ? 0 : 1) : f(t); const X = 2 + t * 24, Y = 16 - v * 12; if (i) x.lineTo(X, Y); else x.moveTo(X, Y); }
  if (id === 'hold') { x.lineTo(26, 4); }
  x.stroke(); return cv;
}

export const GRAPH_CSS = `
.ge { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg-1); z-index: 40; outline: none; }
.ge-head { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-bottom: 1px solid var(--line); background: var(--bg-2); flex: none; min-width: 0; }
.ge-title { font-weight: 600; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; }
.ge-eases { display: flex; gap: 2px; overflow-x: auto; min-width: 0; }
.ge-ease { display: flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 6px; border: 1px solid transparent; background: none; color: var(--fg-2); font-size: 11px; cursor: pointer; white-space: nowrap; }
.ge-ease:hover { background: var(--bg-3); border-color: var(--line); color: var(--fg-1); }
.ge-ease-ico { width: 21px; height: 15px; }
.ge-body { flex: 1; display: flex; min-height: 0; }
.ge-list { width: 190px; flex: none; overflow-y: auto; border-right: 1px solid var(--line); padding: 4px 0; }
.ge-prop { display: flex; align-items: center; gap: 6px; padding: 3px 8px; font-size: 12px; cursor: pointer; }
.ge-prop:hover { background: var(--bg-3); }
.ge-prop.off { opacity: .45; }
.ge-prop.dim { opacity: .55; font-style: italic; }
.ge-prop.solo { background: var(--bg-3); box-shadow: inset 2px 0 0 var(--accent); }
.ge-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.ge-count { color: var(--fg-3); font-size: 10px; }
.ge-eye { background: none; border: 0; color: var(--fg-3); cursor: pointer; padding: 2px; display: flex; }
.ge-eye:hover { color: var(--fg-1); }
.ge-plot { flex: 1; position: relative; min-width: 0; }
.ge-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
`;
