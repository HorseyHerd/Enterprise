// Timeline for Enterprise 3D and Enterprise Engine: play and scrub the animation, and see and edit keyframes.
// Objects with keys get a row (summary diamonds); open a row to see each animated property.
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, num, select, dropdown, contextMenu, toast, sep, popover, field, toggle, ask } from '../../core/ui.js';
import * as A from './anim.js';
import { timecode } from '../video/rates.js';

const CSS = `
.atl { display: flex; flex-direction: column; min-height: 0; background: var(--bg-1); flex: none; position: relative; }
.atl-grip { height: 5px; margin-top: -3px; cursor: row-resize; position: relative; z-index: 3; flex: none; }
.atl.collapsed .atl-grip { display: none; }
.atl-head { display: flex; align-items: center; gap: 3px; row-gap: 4px; padding: 5px 8px; flex-wrap: wrap; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); container-type: inline-size; flex: none; }
.atl.collapsed .atl-head { border-bottom: 0; }
.atl-head .sep { height: 18px; margin: 0 3px; }
.atl-head input.num { width: 52px !important; }
.atl-head select { height: 26px; font-size: 12px; width: auto; min-width: 0; flex: none; padding-right: 22px; }
.atl-time { font-variant-numeric: tabular-nums; font-size: 12px; color: var(--text-2); min-width: 54px; padding: 0 4px; white-space: nowrap; }
.atl-lbl { font-size: 12px; color: var(--text-3); padding: 0 2px 0 4px; }
.atl-body { position: relative; flex: 1; min-height: 40px; }
.atl-body canvas { position: absolute; inset: 0; display: block; outline: none; }
.atl.collapsed .atl-body { display: none; }
.atl.embedded { flex: 1; height: auto !important; }
.atl.embedded .atl-head { border-top: 0; }
.atl .btn.atl-rec.active { background: #e5484d; color: #fff; border-color: #e5484d; }
.atl .btn.atl-play { min-width: 32px; justify-content: center; }
@container (max-width: 1060px) { .atl-head .atl-minor.atl-m1 > span { display: none; } .atl-head .atl-minor.atl-m1 { padding-left: 7px; padding-right: 7px; } .atl-head .atl-time { display: none; } }
@container (max-width: 760px) { .atl-head .atl-minor > span { display: none; } .atl-head .atl-minor { padding-left: 7px; padding-right: 7px; } }
@container (max-width: 600px) { .atl-head .atl-set > span { display: none; } }
`;
const NAME_W = 176, RULER_H = 26, ROW_H = 24, PAD = 14, HIT = 6;
const EASE_COLOR = { smooth: '#d5dae3', linear: '#7fb2ff', in: '#8fe0a0', out: '#8fe0a0', inout: '#8fe0a0', back: '#cfa2ff', bounce: '#cfa2ff', elastic: '#cfa2ff', step: '#ffa46b' };
const TAN_COLOR = { linear: '#7fb2ff', flat: '#8fe0a0', spline: '#9fd8ff', custom: '#cfa2ff' }, TAN_DARK = { linear: '#3b82f6', flat: '#22a05a', spline: '#0e8fc4', custom: '#9b5de5' }; // keys by tangent type
const EASE_DARK = { linear: '#3b82f6', in: '#22a05a', out: '#22a05a', inout: '#22a05a', back: '#9b5de5', bounce: '#9b5de5', elastic: '#9b5de5', step: '#e8772e' }; // the same colors for the light theme

const LS = 'enterprise.timeline';

/**
 * E: the scene editor. Returns { el, time, playing, auto, setTime, play, pause, toggle, refresh, key(e), show(), hide(), expand() }.
 */
export function createTimeline(E, { embedded = false } = {}) {
  injectCSS('timeline-3d', CSS);
  const saved = (() => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch { return {}; } })();
  let time = 0, playing = false, speed = 1, raf = 0, last = 0, auto = false, collapsed = embedded ? false : saved.collapsed ?? true, height = clamp(saved.height || 190, 110, 600);
  let active = !embedded; // embedded (the Engine's bottom panel): keys work only while its tab is showing
  let view = null, scrollY = 0, rows = [], W = 0, H = 0, dpr = 1, colors = null, drag = null, boxSel = null, clip = null;
  const expanded = new Set(); const sel = new Map(); // selected keys: "id|channel|time" -> { id, ch, t }
  const selWatch = new Set(); const notifySel = () => { for (const fn of selWatch) try { fn(); } catch (err) { console.error(err); } }; // the graph editor shares this selection
  let timeShow = saved.timeShow === 'timecode' ? 'timecode' : 'seconds';
  const S = () => A.animSettings(E.doc);
  const store = () => { if (embedded) return; try { localStorage.setItem(LS, JSON.stringify({ collapsed, height, timeShow })); } catch { } };

  /* ---------- Header ---------- */
  const playBtn = button({ icon: 'play', title: 'Play (Space)', size: 'sm', variant: 'subtle', cls: 'atl-play', onClick: () => toggle() });
  const frameIn = num({ value: 0, min: 0, step: 1, width: 52, title: 'Frame', onChange: (v) => setTime(v / S().fps) });
  const timeLbl = h('span.atl-time');
  const autoBtn = button({ icon: 'circle-dot', label: 'Auto key', title: 'Auto key: every change you make becomes a key at this time', size: 'sm', variant: 'ghost', cls: 'atl-rec atl-minor atl-m1', onClick: () => setAuto(!auto) });
  const prevBtn = button({ icon: 'film', label: 'Preview', title: 'Preview video: a quick video of the view as you see it, to check timing (right-click for options)', size: 'sm', variant: 'ghost', cls: 'atl-minor', onClick: () => E.playblast?.() });
  prevBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); E.playblastDialog?.(); });
  const setBtn = button({ icon: 'timer', label: '5 s · 30 fps', title: 'Length, frame rate and looping', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', cls: 'atl-set', onClick: (e) => openSettings(e.currentTarget) });
  function openSettings(anchor) {
    const st = S();
    const lenN = num({ value: st.length, min: 0.5, max: 600, step: 0.5, width: 80, title: 'Length of the animation in seconds', onChange: (v) => setSetting({ length: v }, 'Animation length') });
    const fpsS = select({ options: A.FRAME_RATES.map(([v, label]) => ({ value: String(v), label })), value: String(st.fps), onChange: (v) => setSetting({ fps: +v }, 'Frame rate') });
    popover(anchor, h('div.stack', { style: 'padding:12px;gap:10px' }, h('b', 'Animation'),
      field('Length (seconds)', lenN), field('Frame rate', fpsS),
      h('label.row.small', toggle({ value: !!st.loop, onChange: (v) => setSetting({ loop: v }, 'Loop') }), 'Loop: start again at the end'),
      field('Show time as', select({ options: [{ value: 'seconds', label: 'Seconds' }, { value: 'timecode', label: 'Timecode (hh:mm:ss:ff)' }], value: timeShow, onChange: (v) => setTimeShow(v) })),
      h('div.small.muted', 'Keys past the end make it longer by themselves. Games use the same length and looping.')), { width: 270, cls: 'atl-pop' });
  }
  const foldBtn = iconBtn('chevron-up', 'Show the keys', () => setCollapsed(!collapsed), { size: 'sm' });
  const head = h('div.atl-head',
    iconBtn('skip-back', 'Go to the start (Home)', () => setTime(0), { size: 'sm' }),
    iconBtn('step-back', 'Previous key (Down arrow)', () => jumpKey(-1), { size: 'sm' }),
    playBtn,
    iconBtn('step-forward', 'Next key (Up arrow)', () => jumpKey(1), { size: 'sm' }),
    iconBtn('skip-forward', 'Go to the end (End)', () => setTime(S().length), { size: 'sm' }),
    frameIn, timeLbl,
    button({ icon: 'diamond', label: 'Key', title: 'Save the selected objects’ position, rotation and size at this time (K)', size: 'sm', variant: 'subtle', cls: 'atl-minor atl-m1', onClick: () => E.keySelected() }),
    autoBtn,
    button({ icon: 'sparkles', label: 'Motion', title: 'Ready-made motions for the selected object', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', cls: 'atl-minor', onClick: (e) => dropdown(e.currentTarget, motionMenu(), { minWidth: 230 }) }),
    button({ icon: 'video', label: 'Camera', title: 'Film the animation through a camera', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', cls: 'atl-minor', onClick: (e) => dropdown(e.currentTarget, cameraMenu(), { minWidth: 250 }) }),
    setBtn,
    h('div', { style: 'flex:1' }),
    button({ icon: 'spline', label: 'Curves', title: 'Graph editor: shape the motion between keys as curves', size: 'sm', variant: 'ghost', cls: 'atl-minor', onClick: () => E.openGraphEditor?.() }),
    button({ icon: 'route', label: 'Trail', title: 'Motion trail and ghosts: see the path and earlier and later poses of the selection', size: 'sm', variant: 'ghost', cls: 'atl-minor', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, E.motionViz?.items?.() || [], { minWidth: 250 }) }),
    prevBtn,
    button({ icon: 'clapperboard', label: 'Render video', title: 'Make a video of the animation', size: 'sm', variant: 'ghost', cls: 'atl-minor', onClick: () => E.renderAnimationDialog() }),
    embedded ? null : foldBtn);

  /* ---------- Canvas ---------- */
  const canvas = h('canvas', { tabindex: 0 }); const body = h('div.atl-body', canvas); const g = canvas.getContext('2d');
  const grip = h('div.atl-grip', { title: 'Drag to resize' });
  const el = h('div.atl' + (embedded ? '.embedded' : ''), embedded ? null : grip, head, body);
  grip.addEventListener('pointerdown', (e) => {
    const y0 = e.clientY, h0 = el.getBoundingClientRect().height; grip.setPointerCapture(e.pointerId);
    const mv = (ev) => { height = clamp(h0 - (ev.clientY - y0), 110, innerHeight * 0.7); el.style.height = height + 'px'; };
    const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); store(); };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up);
  });
  new ResizeObserver(() => resize()).observe(body);
  function resize() { const r = body.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = Math.round(r.width); H = Math.round(r.height); canvas.width = Math.max(1, W * dpr); canvas.height = Math.max(1, H * dpr); draw(); }
  function readColors() {
    const cs = getComputedStyle(el); const v = (n, d) => cs.getPropertyValue(n).trim() || d;
    const light = document.documentElement.dataset.theme === 'light';
    colors = { bg: v('--bg-1', '#16181d'), bg2: v('--bg-2', '#1c1f25'), bg3: v('--bg-3', '#23272e'), line: v('--line', '#2a2e36'), text: v('--text', '#e8eaee'), text2: v('--text-2', '#aab0bb'), text3: v('--text-3', '#7d8491'), accent: v('--accent', '#f5c518'),
      key: light ? '#8f98a8' : '#d5dae3', sel: light ? '#d99a00' : v('--accent', '#f5c518'), selStroke: light ? '#5c4300' : '#fff', light };
  }
  const range = () => view || { from: 0, to: Math.max(0.5, S().length) };
  const laneX0 = () => NAME_W + PAD, laneX1 = () => Math.max(laneX0() + 10, W - PAD);
  const pxPerSec = () => (laneX1() - laneX0()) / (range().to - range().from);
  const tToX = (t) => laneX0() + (t - range().from) * pxPerSec();
  const xToT = (x) => range().from + (x - laneX0()) / pxPerSec();
  const snap = (t, e) => (e?.altKey ? Math.max(0, +t.toFixed(4)) : A.snapTime(Math.max(0, t), S().fps));
  const sid = (id, ch, t) => `${id}|${ch}|${(+t).toFixed(4)}`;
  const isSel = (id, ch, t) => sel.has(sid(id, ch, t));

  function buildRows() {
    const doc = E.doc; if (!doc) return [];
    const chosen = new Set(E.selIds()); const out = [];
    for (const r of doc.objects) {
      const keyed = A.hasKeys(r); if (!keyed && !chosen.has(r.id)) continue;
      out.push({ kind: 'obj', id: r.id, rec: r, keyed });
      if (keyed && expanded.has(r.id)) for (const ch of Object.keys(A.CHANNELS)) if (r.keys[ch]?.length) out.push({ kind: 'ch', id: r.id, rec: r, ch });
    }
    return out;
  }
  function diamond(x, y, r, fill, stroke, square) {
    g.beginPath(); if (square) g.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6); else { g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); }
    g.fillStyle = fill; g.fill(); g.lineWidth = 1; g.strokeStyle = stroke; g.stroke();
  }
  const sameVal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function draw() {
    if (!W || !H || collapsed) return; if (!colors) readColors(); const C = colors, st = S();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    rows = buildRows(); const maxScroll = Math.max(0, rows.length * ROW_H - (H - RULER_H)); scrollY = clamp(scrollY, 0, maxScroll);
    // the animation's length is the lighter band
    const xa = Math.max(NAME_W, tToX(0)), xb = Math.min(W, tToX(st.length));
    if (xb > xa) { g.fillStyle = C.bg2; g.fillRect(xa, RULER_H, xb - xa, H - RULER_H); }
    g.save(); g.beginPath(); g.rect(0, RULER_H, W, H - RULER_H); g.clip();
    const chosen = new Set(E.selIds()); g.font = '12px Inter, system-ui, sans-serif'; g.textBaseline = 'middle';
    rows.forEach((row, i) => {
      const y = RULER_H + i * ROW_H - scrollY; if (y + ROW_H < RULER_H || y > H) return; const cy = y + ROW_H / 2;
      if (row.kind === 'obj' && chosen.has(row.id)) { g.fillStyle = 'rgba(245,197,24,.10)'; g.fillRect(0, y, W, ROW_H); }
      g.fillStyle = C.line; g.fillRect(0, y + ROW_H - 1, W, 1);
      // names
      g.save(); g.beginPath(); g.rect(0, y, NAME_W - 6, ROW_H); g.clip();
      if (row.kind === 'obj') {
        if (row.keyed) { g.fillStyle = C.text3; g.beginPath(); if (expanded.has(row.id)) { g.moveTo(9, cy - 2); g.lineTo(17, cy - 2); g.lineTo(13, cy + 3); } else { g.moveTo(11, cy - 4); g.lineTo(16, cy); g.lineTo(11, cy + 4); } g.closePath(); g.fill(); }
        g.fillStyle = chosen.has(row.id) ? C.text : C.text2; g.font = '600 12px Inter, system-ui, sans-serif'; g.fillText(row.rec.name || 'Object', 24, cy);
      } else { g.fillStyle = C.text3; g.font = '12px Inter, system-ui, sans-serif'; g.fillText(A.CHANNELS[row.ch].label, 34, cy); }
      g.restore();
      // keys
      g.save(); g.beginPath(); g.rect(NAME_W, y, W - NAME_W, ROW_H); g.clip();
      if (row.kind === 'obj') {
        const times = A.keyTimes(row.rec);
        if (!times.length) { g.fillStyle = C.text3; g.font = '12px Inter, system-ui, sans-serif'; g.fillText('No keys yet: move the playhead, change something, then press K (or Key). Or pick a Motion.', laneX0(), cy); }
        if (times.length > 1) { g.fillStyle = C.line; g.fillRect(tToX(times[0]), cy - 1, tToX(times[times.length - 1]) - tToX(times[0]), 2); }
        for (const t of times) { const all = Object.entries(row.rec.keys).every(([ch, l]) => !l.some((k) => Math.abs(k.t - t) < 1e-3) || isSel(row.id, ch, t)); diamond(tToX(t), cy, 6, all ? C.sel : C.text3, all ? C.selStroke : 'rgba(0,0,0,.55)'); }
      } else {
        const list = row.rec.keys[row.ch] || [];
        for (let k = 0; k + 1 < list.length; k++) { const x0 = tToX(list[k].t), x1 = tToX(list[k + 1].t); if (sameVal(list[k].v, list[k + 1].v)) { g.fillStyle = C.text3; g.globalAlpha = 0.45; g.fillRect(x0, cy - 3, x1 - x0, 6); g.globalAlpha = 1; } else { g.fillStyle = C.line; g.fillRect(x0, cy - 0.5, x1 - x0, 1); } } // a bar where nothing changes
        for (const k of list) { const on = isSel(row.id, row.ch, k.t); const ec = !k.e || k.e === 'smooth' ? (k.tt ? (C.light ? TAN_DARK : TAN_COLOR)[k.tt] || C.key : C.key) : C.light ? EASE_DARK[k.e] : EASE_COLOR[k.e]; diamond(tToX(k.t), cy, on ? 6 : 5, on ? C.sel : ec, on ? C.selStroke : 'rgba(0,0,0,.6)', k.e === 'step'); }
      }
      g.restore();
    });
    g.restore();
    g.fillStyle = C.line; g.fillRect(NAME_W - 1, 0, 1, H);
    // ruler
    g.fillStyle = C.bg3; g.fillRect(0, 0, W, RULER_H); g.fillStyle = C.line; g.fillRect(0, RULER_H - 1, W, 1);
    const pps = pxPerSec(), fps = st.fps; const steps = [1 / fps, 2 / fps, 5 / fps, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    const major = steps.find((s) => s * pps >= 64) || 600, minor = steps.slice().reverse().find((s) => s < major && s * pps >= 9 && Math.abs(major / s - Math.round(major / s)) < 1e-6) || major;
    g.save(); g.beginPath(); g.rect(NAME_W, 0, W - NAME_W, H); g.clip();
    const r0 = range(); g.font = '11px Inter, system-ui, sans-serif'; g.textBaseline = 'alphabetic';
    for (let t = Math.ceil(r0.from / minor) * minor; t <= r0.to + 1e-9; t += minor) {
      const x = Math.round(tToX(t)) + 0.5; const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      g.fillStyle = isMajor ? C.text3 : C.line; g.fillRect(x, isMajor ? 12 : 18, 1, RULER_H - (isMajor ? 12 : 18));
      if (isMajor) { g.fillStyle = C.text2; g.fillText(fmtRuler(t, major), x + 3, 11); g.fillStyle = C.line; g.globalAlpha = 0.5; g.fillRect(x, RULER_H, 1, H - RULER_H); g.globalAlpha = 1; }
    }
    // playhead
    const xp = tToX(time);
    if (xp >= NAME_W - 1 && xp <= W + 1) {
      g.fillStyle = C.accent; g.fillRect(Math.round(xp) - 0.5, RULER_H - 4, 1.5, H);
      const label = String(Math.round(time * fps)); g.font = '600 11px Inter, system-ui, sans-serif'; const tw = g.measureText(label).width + 10;
      g.beginPath(); g.roundRect?.(xp - tw / 2, 3, tw, 17, 4); if (!g.roundRect) g.rect(xp - tw / 2, 3, tw, 17); g.fill(); g.fillStyle = '#111'; g.textAlign = 'center'; g.fillText(label, xp, 15.5); g.textAlign = 'left';
    }
    const span = selSpan(); // the selected keys' time, with handles to stretch or squeeze it
    if (span) { const xa2 = tToX(span[0]), xb2 = tToX(span[1]); g.fillStyle = C.sel; g.globalAlpha = 0.35; g.fillRect(xa2, RULER_H - 6, xb2 - xa2, 4); g.globalAlpha = 1; for (const x of [xa2, xb2]) { g.fillStyle = C.sel; g.fillRect(x - 3, RULER_H - 10, 6, 10); g.strokeStyle = C.selStroke; g.lineWidth = 1; g.strokeRect(x - 2.5, RULER_H - 9.5, 5, 9); } }
    g.restore();
    g.fillStyle = C.text3; g.font = '11px Inter, system-ui, sans-serif'; g.fillText(st.loop ? '↻ Looping' : '→ Plays once', 10, 17);
    if (boxSel) { g.fillStyle = 'rgba(245,197,24,.12)'; g.strokeStyle = C.accent; g.lineWidth = 1; const x = Math.min(boxSel.x0, boxSel.x1), y = Math.min(boxSel.y0, boxSel.y1); g.fillRect(x, y, Math.abs(boxSel.x1 - boxSel.x0), Math.abs(boxSel.y1 - boxSel.y0)); g.strokeRect(x + 0.5, y + 0.5, Math.abs(boxSel.x1 - boxSel.x0), Math.abs(boxSel.y1 - boxSel.y0)); }
  }
  const fmtRuler = (t, step) => (step >= 1 ? (timeShow === 'timecode' ? timecode(t, S().fps) : `${Math.round(t)}s`) : step >= 0.25 ? `${+t.toFixed(2)}s` : `${Math.round(t * S().fps)}`);
  /** The time the selected keys cover, when there is some to stretch: [from, to]. */
  function selSpan() { if (sel.size < 2) return null; let a = Infinity, b = -Infinity; for (const s of sel.values()) { a = Math.min(a, s.t); b = Math.max(b, s.t); } return b - a > 1e-3 ? [a, b] : null; }
  function spanHandle(x, y) { const sp = selSpan(); if (!sp || y < RULER_H - 13 || y > RULER_H + 2) return null; for (const [i, t] of sp.entries()) if (Math.abs(tToX(t) - x) <= 6) return { side: i, pivot: sp[1 - i], end: t }; return null; }

  /* ---------- Hit testing ---------- */
  const rowAt = (y) => (y < RULER_H ? null : rows[Math.floor((y - RULER_H + scrollY) / ROW_H)] || null);
  function keyHit(x, y) {
    const row = rowAt(y); if (!row || x < NAME_W) return null;
    if (row.kind === 'ch') { let best = null, bd = HIT + 1; for (const k of row.rec.keys[row.ch] || []) { const d = Math.abs(tToX(k.t) - x); if (d < bd) { bd = d; best = k; } } return best ? { row, keys: [{ id: row.id, ch: row.ch, t: best.t }], t: best.t } : null; }
    let best = null, bd = HIT + 1; for (const t of A.keyTimes(row.rec)) { const d = Math.abs(tToX(t) - x); if (d < bd) { bd = d; best = t; } }
    return best == null ? null : { row, keys: keysAtTime(row.rec, best), t: best };
  }
  const keysAtTime = (rec, t) => Object.entries(rec.keys || {}).flatMap(([ch, l]) => l.filter((k) => Math.abs(k.t - t) < 1e-3).map((k) => ({ id: rec.id, ch, t: k.t })));
  const findKey = (s) => E.rec(s.id)?.keys?.[s.ch]?.find((k) => Math.abs(k.t - s.t) < 1e-3) || null;
  function selectKeys(list, add) { if (!add) sel.clear(); for (const s of list) sel.set(sid(s.id, s.ch, s.t), s); draw(); notifySel(); }

  /* ---------- Mouse ---------- */
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true }); const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    if (e.button === 2) return;
    if (y < RULER_H && x < NAME_W) { setSetting({ loop: !S().loop }, 'Loop'); return; } // the “Looping” label
    const sh = x >= NAME_W && spanHandle(x, y);
    if (sh) { drag = { kind: 'stretch', ...sh, started: false, x0: x }; canvas.setPointerCapture(e.pointerId); return; }
    if (y < RULER_H && x >= NAME_W) { // scrub
      if (e.detail === 2) { view = null; draw(); return; }
      pause(); setTime(snap(xToT(x), e)); canvas.setPointerCapture(e.pointerId); drag = { kind: 'scrub' }; return;
    }
    if (x < NAME_W) { const row = rowAt(y); if (!row) return; if (row.kind === 'obj' && row.keyed && x < 22) { expanded.has(row.id) ? expanded.delete(row.id) : expanded.add(row.id); draw(); return; } if (!E.selIds().includes(row.id)) E.select(row.id); return; }
    const hit = keyHit(x, y);
    if (hit) {
      const allOn = hit.keys.every((s) => isSel(s.id, s.ch, s.t));
      if (e.shiftKey || mod(e)) { if (allOn) { for (const s of hit.keys) sel.delete(sid(s.id, s.ch, s.t)); draw(); notifySel(); } else selectKeys(hit.keys, true); }
      else if (!allOn) selectKeys(hit.keys, false);
      if (e.detail === 2) { setTime(hit.t); return; }
      drag = { kind: 'keys', x0: x, started: false, dt: 0 }; canvas.setPointerCapture(e.pointerId); return;
    }
    drag = { kind: 'box', x0: x, y0: y, add: e.shiftKey || mod(e), moved: false }; canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    if (!drag) { const hit = y >= RULER_H && keyHit(x, y), sh = x >= NAME_W && spanHandle(x, y); canvas.style.cursor = sh ? 'col-resize' : y < RULER_H ? (x >= NAME_W ? 'ew-resize' : 'pointer') : hit ? 'grab' : x < NAME_W && rowAt(y) ? 'pointer' : 'default'; canvas.title = sh ? 'Drag to stretch or squeeze the timing of the selected keys' : y < RULER_H && x < NAME_W ? 'Click to switch between looping and playing once' : ''; return; }
    if (drag.kind === 'stretch') {
      if (!drag.started) { if (Math.abs(x - drag.x0) < 2) return; drag.started = true; E.checkpoint('Stretch keys'); drag.items = [...sel.values()].map((s) => ({ s, k: findKey(s), t0: s.t })).filter((it) => it.k); }
      const end = snap(xToT(x), e); let f = (end - drag.pivot) / (drag.end - drag.pivot); if (!(f > 0.02)) f = 0.02; // never flips or folds to nothing
      for (const it of drag.items) it.k.t = Math.max(0, e.altKey ? +(drag.pivot + (it.t0 - drag.pivot) * f).toFixed(4) : A.snapTime(drag.pivot + (it.t0 - drag.pivot) * f, S().fps));
      for (const it of drag.items) E.rec(it.s.id)?.keys?.[it.s.ch]?.sort((a, b) => a.t - b.t);
      sel.clear(); for (const it of drag.items) { const s2 = { ...it.s, t: it.k.t }; sel.set(sid(s2.id, s2.ch, s2.t), s2); } notifySel();
      E.onTime(time, false); draw(); return;
    }
    if (drag.kind === 'scrub') { setTime(snap(xToT(x), e)); return; }
    if (drag.kind === 'box') { if (Math.abs(x - drag.x0) + Math.abs(y - drag.y0) > 4) drag.moved = true; if (drag.moved) { boxSel = { x0: drag.x0, y0: drag.y0, x1: x, y1: y }; draw(); } return; }
    if (drag.kind === 'keys') {
      if (!drag.started) { if (Math.abs(x - drag.x0) < 3) return; drag.started = true; E.checkpoint('Move keys'); drag.items = [...sel.values()].map((s) => ({ s, k: findKey(s), t0: s.t })).filter((it) => it.k); canvas.style.cursor = 'grabbing'; }
      let dt = snap(xToT(x), e) - snap(xToT(drag.x0), e); const minT = Math.min(...drag.items.map((it) => it.t0)); if (minT + dt < 0) dt = -minT;
      drag.dt = dt; for (const it of drag.items) it.k.t = +(it.t0 + dt).toFixed(4);
      for (const it of drag.items) E.rec(it.s.id)?.keys?.[it.s.ch]?.sort((a, b) => a.t - b.t);
      sel.clear(); for (const it of drag.items) { const s = { ...it.s, t: it.k.t }; sel.set(sid(s.id, s.ch, s.t), s); } notifySel();
      E.onTime(time, false); draw();
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = drag; drag = null; const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left;
    if (!d) return;
    if (d.kind === 'box') {
      if (d.moved && boxSel) {
        const x0 = Math.min(boxSel.x0, boxSel.x1), x1 = Math.max(boxSel.x0, boxSel.x1), y0 = Math.min(boxSel.y0, boxSel.y1), y1 = Math.max(boxSel.y0, boxSel.y1); const got = [];
        rows.forEach((row, i) => { const cy = RULER_H + i * ROW_H - scrollY + ROW_H / 2; if (cy < y0 || cy > y1) return; for (const t of row.kind === 'obj' ? A.keyTimes(row.rec) : (row.rec.keys[row.ch] || []).map((k) => k.t)) { const kx = tToX(t); if (kx >= x0 && kx <= x1) got.push(...(row.kind === 'obj' ? keysAtTime(row.rec, t) : [{ id: row.id, ch: row.ch, t }])); } });
        boxSel = null; selectKeys(got, d.add);
      } else { boxSel = null; if (!d.add && sel.size) { sel.clear(); notifySel(); } if (x >= NAME_W) setTime(snap(xToT(x), e)); else draw(); }
      return;
    }
    if ((d.kind === 'keys' || d.kind === 'stretch') && d.started) {
      // a key dropped onto another key of the same property replaces it
      const touched = new Set(d.items.map((it) => it.s.id + '|' + it.s.ch)); const moved = new Set(d.items.map((it) => it.k));
      for (const tc of touched) { const [id, ch] = tc.split('|'); const rec = E.rec(id); const list = rec?.keys?.[ch]; if (!list) continue; rec.keys[ch] = list.filter((k) => moved.has(k) || !list.some((m) => m !== k && moved.has(m) && Math.abs(m.t - k.t) < 1e-3)); }
      fitLength(true); E.keysChanged(); draw();
    }
  });
  canvas.addEventListener('dblclick', (e) => { const r = canvas.getBoundingClientRect(); if (e.clientX - r.left < NAME_W) { const row = rowAt(e.clientY - r.top); if (row) E.frame?.(row.id); } });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault(); const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left; const cur = range(); const span = cur.to - cur.from;
    if (e.ctrlKey || e.metaKey) { const f = Math.exp(e.deltaY * 0.0018); const tm = xToT(Math.max(laneX0(), x)); const ns = clamp(span * f, 10 / S().fps, Math.max(5, S().length * 4)); const k = ns / span; view = { from: tm - (tm - cur.from) * k, to: tm + (cur.to - tm) * k }; }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { const d = ((e.deltaX || e.deltaY) / (laneX1() - laneX0())) * span; view = { from: cur.from + d, to: cur.to + d }; }
    else scrollY += e.deltaY * 0.5;
    draw();
  }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault(); const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < RULER_H) {
      const some = E.selIds().length > 0; const timeItems = (sign) => [{ label: 'For the whole scene', onClick: () => insertTime(sign, false) }, { label: 'For the selected objects', disabled: !some, onClick: () => insertTime(sign, true) }];
      return contextMenu(e, [{ label: 'Fit the whole animation', icon: 'maximize-2', onClick: () => { view = null; draw(); } }, '-',
        { label: 'Insert time at the playhead', icon: 'arrow-left-right', hint: 'Keys after it move later', submenu: timeItems(1) }, { label: 'Remove time at the playhead', icon: 'scissors', hint: 'Keys in that time go; later ones move earlier', submenu: timeItems(-1) }]);
    }
    if (x < NAME_W) { const row = rowAt(y); if (!row) return; const rec = row.rec; return contextMenu(e, [{ header: rec.name }, { label: 'Add a key here', icon: 'diamond', onClick: () => { E.select(rec.id); E.keySelected(); } }, { label: 'Motion', icon: 'sparkles', submenu: () => motionItems(rec) }, { label: 'Select all its keys', onClick: () => selectKeys(Object.entries(rec.keys || {}).flatMap(([ch, l]) => l.map((k) => ({ id: rec.id, ch, t: k.t }))), false) }, '-', { label: 'Delete all its keys', icon: 'trash-2', danger: true, disabled: !A.hasKeys(rec), onClick: () => E.edit('Delete keys', () => A.clearKeys(rec, null, time), { soft: true }) }]); }
    const hit = keyHit(x, y); const tAt = snap(xToT(x), e);
    if (hit && !hit.keys.every((s) => isSel(s.id, s.ch, s.t))) selectKeys(hit.keys, false);
    if (!sel.size) return contextMenu(e, [{ label: 'Paste keys here', icon: 'clipboard-paste', disabled: !clip, onClick: () => paste(tAt) }, { label: 'Select all keys', onClick: selectAll }]);
    const cur = [...sel.values()].map(findKey).filter(Boolean); const easeNow = cur.length && cur.every((k) => (k.e || 'smooth') === (cur[0].e || 'smooth')) ? cur[0].e || 'smooth' : null;
    const tanNow = cur.length && cur.every((k) => A.tangentOf(k) === A.tangentOf(cur[0])) ? A.tangentOf(cur[0]) : null;
    contextMenu(e, [{ header: sel.size === 1 ? '1 key' : `${sel.size} keys` },
      { label: 'Tangents', icon: 'spline', submenu: Object.entries(A.TANGENTS).filter(([k]) => k !== 'custom' || tanNow === 'custom').map(([k, d]) => ({ label: d.label, hint: d.desc, checked: tanNow === k, disabled: k === 'custom', onClick: () => setTangents(k) })), subWidth: 260 },
      { label: 'Motion to the next key', icon: 'spline', submenu: Object.entries(A.EASINGS).map(([k, d]) => ({ label: d.label, hint: d.desc, checked: easeNow === k, onClick: () => setEasing(k) })), subWidth: 240 },
      { label: 'Go to this key', icon: 'locate', disabled: !hit, onClick: () => hit && setTime(hit.t) },
      '-', { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: copy }, { label: 'Paste here', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: () => paste(tAt) },
      { label: 'Open in the graph editor', icon: 'spline', onClick: () => E.openGraphEditor?.() },
      '-', { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: deleteSelected }]);
  });

  /* ---------- Key actions ---------- */
  function setEasing(e) { const list = [...sel.values()]; E.edit('Change motion', () => { for (const s of list) { const k = findKey(s); if (k) { if (e === 'smooth') delete k.e; else k.e = e; } } }, { soft: true }); }
  function setTangents(type) {
    const list = [...sel.values()]; E.edit('Change tangents', () => { for (const s of list) { const rec = E.rec(s.id), keys = rec?.keys?.[s.ch]; if (!keys) continue; const tp = A.CHANNELS[s.ch]?.type; if (type !== 'step' && !A.hasTangents(s.ch) && tp !== 'pose') continue; const i = keys.findIndex((k) => Math.abs(k.t - s.t) < 1e-3); if (i >= 0) A.setTangent(rec, s.ch, i, type); } }, { soft: true });
  }
  /** Insert (sign 1) or remove (sign -1) time at the playhead, for the whole scene or the selected objects. */
  async function insertTime(sign, onlySel) {
    const fps = S().fps; const v = await ask({ title: sign > 0 ? 'Insert time' : 'Remove time', label: sign > 0 ? 'Frames to insert at the playhead (keys after it move later)' : 'Frames to remove after the playhead (keys in that time are deleted)', value: String(Math.round(fps / 2)) });
    const n = Math.round(+v); if (!(n > 0)) return; const at = time, dt = (sign * n) / fps;
    const recs = (onlySel ? E.selIds().map((id) => E.rec(id)) : E.doc?.objects || []).filter((r) => r?.keys);
    E.edit(sign > 0 ? 'Insert time' : 'Remove time', () => { for (const r of recs) A.shiftTime(r, at, dt); if (sign > 0) { const doc = E.doc; doc.anim = { ...S(), length: S().length + dt }; } fitLength(true); }, { soft: true });
    sel.clear(); notifySel(); toast(`${sign > 0 ? 'Inserted' : 'Removed'} ${n} frame${n === 1 ? '' : 's'} at frame ${Math.round(at * fps)}.`);
  }
  function deleteSelected() { if (!sel.size) return false; const list = [...sel.values()]; E.edit(list.length === 1 ? 'Delete key' : 'Delete keys', () => { for (const s of list) { const rec = E.rec(s.id); if (rec) A.removeKey(rec, s.ch, s.t); } }, { soft: true }); sel.clear(); draw(); notifySel(); return true; }
  function copy() { const list = [...sel.values()].map((s) => ({ s, k: findKey(s) })).filter((x) => x.k); if (!list.length) return false; const t0 = Math.min(...list.map((x) => x.k.t)); clip = list.map(({ s, k }) => ({ id: s.id, ch: s.ch, dt: k.t - t0, v: JSON.parse(JSON.stringify(k.v)), e: k.e, x: A.keyExtras(k) })); toast(`Copied ${clip.length} key${clip.length === 1 ? '' : 's'}`, { ms: 1400 }); return true; }
  function paste(at = time) {
    if (!clip?.length) return false; const ids = new Set(clip.map((c) => c.id)); const target = E.selectedId && ids.size === 1 && !ids.has(E.selectedId) ? E.selectedId : null; // one object's keys go onto the selected object
    E.edit('Paste keys', () => { for (const c of clip) { const rec = E.rec(target || c.id); if (rec && (!A.CHANNELS[c.ch].when || A.CHANNELS[c.ch].when(rec))) { const k = A.setKey(rec, c.ch, snap(at + c.dt), c.v, c.e || 'smooth'); for (const f of ['tt', 'ti', 'to', 'tb']) delete k[f]; Object.assign(k, JSON.parse(JSON.stringify(c.x || {}))); } } fitLength(true); }, { soft: true });
    sel.clear(); for (const c of clip) { const id = target || c.id; sel.set(sid(id, c.ch, snap(at + c.dt)), { id, ch: c.ch, t: snap(at + c.dt) }); } draw(); notifySel(); return true;
  }
  function selectAll() { const got = []; for (const r of E.doc?.objects || []) for (const [ch, l] of Object.entries(r.keys || {})) for (const k of l) got.push({ id: r.id, ch, t: k.t }); selectKeys(got, false); }
  function jumpKey(dir) {
    const ids = E.selIds().length ? E.selIds() : (E.doc?.objects || []).map((o) => o.id); const ts = new Set(); for (const id of ids) for (const t of A.keyTimes(E.rec(id))) ts.add(t);
    const list = [...ts].sort((a, b) => a - b); const t = dir > 0 ? list.find((x) => x > time + 1e-4) : list.reverse().find((x) => x < time - 1e-4); if (t != null) setTime(t);
  }
  /** Make the animation long enough for its last key. quiet: inside an edit (no extra refresh). */
  function fitLength(quiet) { const doc = E.doc, end = A.lastKeyTime(doc); if (!doc || end <= S().length + 1e-6) return; doc.anim = { ...S(), length: Math.ceil(end * 2) / 2 }; view = null; paintSettings(); if (!quiet) E.keysChanged(); draw(); }

  /* ---------- Menus ---------- */
  function motionItems(rec) {
    if (!rec) return [{ label: 'Select an object first', disabled: true }];
    const groups = {}; for (const [k, m] of A.motionsFor(rec)) (groups[m.group] ||= []).push([k, m]);
    const out = []; for (const [gname, list] of Object.entries(groups)) { out.push({ header: gname === 'Loop' ? 'Loop (fills the whole animation)' : gname }); for (const [k, m] of list) out.push({ label: m.label, icon: m.icon, onClick: () => E.applyMotion(rec.id, k) }); }
    return out.length ? out : [{ label: 'No motions for this kind of object', disabled: true }];
  }
  const motionMenu = () => motionItems(E.rec(E.selectedId));
  function cameraMenu() {
    const cams = (E.doc?.objects || []).filter((o) => o.type === 'camera'); const on = E.lookThrough;
    return [{ label: cams.length ? 'Move the camera to this view' : 'Add a camera at this view', icon: 'camera', hint: 'Saves a camera key at the playhead', onClick: () => E.cameraFromView() },
      { label: 'Look through the camera', icon: 'scan-eye', checked: !!on, disabled: !cams.length, onClick: () => E.toggleLookThrough() },
      ...(cams.length > 1 ? ['-', { header: 'Film through' }, ...cams.map((c) => ({ label: c.name, icon: 'video', checked: E.activeCamera?.() === c.id, onClick: () => E.setActiveCamera?.(c.id) }))] : []),
      '-', { label: 'How camera moves work', icon: 'circle-help', onClick: () => toast('Move the playhead, frame your shot in the view, then choose “Move the camera to this view”. Do it again at another time: the camera glides between the shots.', { ms: 9000 }) }];
  }

  /* ---------- Time and playback ---------- */
  function setTime(t, isPlaying = false) { time = Math.max(0, t); E.onTime(time, isPlaying); paintTime(); draw(); }
  function paintTime() { const st = S(); if (document.activeElement !== frameIn) frameIn.value = Math.round(time * st.fps); timeLbl.textContent = timeText(time); }
  /** A time as the timeline shows it: seconds, or timecode at the scene's frame rate. */
  function timeText(t) { return timeShow === 'timecode' ? timecode(t, S().fps, { full: true }) : t.toFixed(2) + ' s'; }
  function setTimeShow(v) { timeShow = v === 'timecode' ? 'timecode' : 'seconds'; store(); paintTime(); draw(); }
  function step(now) {
    if (!playing) return; const st = S(); const [a, b] = A.playRange(st); const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)) * speed; last = Math.max(last, now); let t = time + dt;
    if (speed < 0 && t <= a) { if (st.loop) t = b - ((a - t) % Math.max(1e-3, b - a)); else { setTime(a, false); pause(); return; } } // playing backwards
    else if (t >= b) { if (st.loop) t = a + ((t - a) % Math.max(1e-3, b - a)); else { setTime(b, false); pause(); return; } }
    setTime(t, true); raf = requestAnimationFrame(step);
  }
  /** Play (dir -1: backwards) within the playback range. */
  function play(dir = 1) {
    if (!E.doc) return; if (playing) { if (Math.sign(speed) === Math.sign(dir)) return; pause(); }
    const st = S(); const [a, b] = A.playRange(st); speed = dir < 0 ? -1 : 1;
    if (time < a - 1e-4 || time > b + 1e-4 || (!st.loop && (speed > 0 ? time >= b - 1e-4 : time <= a + 1e-4))) time = speed > 0 ? a : b;
    playing = true; last = performance.now(); raf = requestAnimationFrame(step); paintPlay();
  }
  function pause() { if (!playing) return; playing = false; cancelAnimationFrame(raf); setTime(A.snapTime(time, S().fps), false); paintPlay(); }
  function toggle() { playing ? pause() : play(); }
  function paintPlay() { playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 15)); playBtn.title = playing ? 'Pause (Space)' : 'Play (Space)'; playBtn.classList.toggle('active', playing); }
  function setAuto(v) { auto = !!v; autoBtn.classList.toggle('active', auto); if (auto) toast('Auto key is on: changes you make are saved as keys at the playhead.', { ms: 2600 }); }
  function setSetting(patch, label) {
    const doc = E.doc; if (!doc) return; const next = { ...S(), ...patch };
    if (label) E.edit(label, () => { doc.anim = next; }, { soft: true }); else { doc.anim = next; E.keysChanged(); }
    view = null; paintSettings(); draw();
  }
  function paintSettings() { const st = S(); const lbl = setBtn.querySelector('span'); if (lbl) lbl.textContent = `${+st.length.toFixed(2)} s · ${st.fps} fps${st.loop ? '' : ' · once'}`; setBtn.classList.toggle('atl-once', !st.loop); }
  function setCollapsed(v) { if (embedded) v = false; collapsed = !!v; el.classList.toggle('collapsed', collapsed); el.style.height = collapsed ? '' : height + 'px'; foldBtn.replaceChildren(icon(collapsed ? 'chevron-up' : 'chevron-down', 15)); foldBtn.title = collapsed ? 'Show the keys' : 'Hide the keys'; store(); if (!collapsed) requestAnimationFrame(resize); }

  /* ---------- Keyboard (from the scene editor while the 3D view or the timeline is in use) ---------- */
  function key(e) {
    const k = e.key, focused = document.activeElement === canvas, plain = !mod(e) && !e.altKey;
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (k === ' ' && plain && !e.shiftKey) return go(toggle);
    if (k === 'Home' && plain) return go(() => setTime(0));
    if (k === 'End' && plain) return go(() => setTime(S().length));
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && plain) return go(() => { pause(); setTime(A.snapTime(time, S().fps) + ((k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1)) / S().fps); });
    if ((k === 'ArrowUp' || k === 'ArrowDown') && plain && !e.shiftKey) return go(() => jumpKey(k === 'ArrowUp' ? 1 : -1));
    if ((k === 'k' || k === 'K' || k === 'i' || k === 'I') && plain && !e.shiftKey) return go(() => E.keySelected());
    if (focused) {
      if ((k === 'Delete' || k === 'Backspace') && sel.size) return go(deleteSelected);
      if (mod(e) && k.toLowerCase() === 'c' && sel.size) return go(copy);
      if (mod(e) && k.toLowerCase() === 'v' && clip) return go(() => paste(time));
      if (mod(e) && k.toLowerCase() === 'a') return go(selectAll);
      if (k === 'Escape' && sel.size) return go(() => { sel.clear(); draw(); notifySel(); });
    }
    return false;
  }

  /** After the scene changed (undo, a new scene, other objects selected). */
  function refresh() {
    let gone = 0; for (const s of [...sel.values()]) if (!findKey(s)) { sel.delete(sid(s.id, s.ch, s.t)); gone++; } if (gone) notifySel();
    paintSettings(); paintTime(); colors = null; draw();
  }
  function expand(id) { if (id) expanded.add(id); if (collapsed && !embedded) setCollapsed(false); else draw(); }
  setCollapsed(collapsed); paintPlay(); paintSettings(); paintTime();
  return {
    el, key, refresh, setTime, play, pause, toggle, expand, fitLength, draw, motionItems,
    get active() { return active; }, set active(v) { active = !!v; if (!active) pause(); else requestAnimationFrame(resize); },
    get time() { return time; }, get playing() { return playing; }, get backwards() { return playing && speed < 0; }, jumpKey, setSetting, get auto() { return auto; }, set auto(v) { setAuto(v); },
    get collapsed() { return collapsed; }, setCollapsed,
    get selectedKeys() { return [...sel.values()]; },
    hide() { pause(); }, reset() { pause(); time = 0; sel.clear(); view = null; scrollY = 0; expanded.clear(); paintTime(); draw(); notifySel(); },
    /** Shared with the graph editor: select keys ([{ id, ch, t }]), hear when the selection changes, copy, paste and delete. */
    selectKeys, watchSel(fn) { selWatch.add(fn); return () => selWatch.delete(fn); }, copy, paste, deleteSelected, selectAll, setTangents, insertTime,
    get hasClip() { return !!clip?.length; }, timeText, xOf: (t) => tToX(t), get canvas() { return canvas; }, get timeShow() { return timeShow; }, setTimeShow,
  };
}
