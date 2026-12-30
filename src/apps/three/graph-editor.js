// Graph editor: the motion between keys as curves, value over time. Every animated property of the selected objects
// is a curve (X red, Y green, Z blue). Keys move in time and value, tangents shape the curve through them (auto,
// spline, flat, linear, stepped or free handles) and each property can cycle before its first key and after its last.
// It shares the key selection, the clipboard and the playhead with the timeline (dope sheet). It sits in a Studio view
// or floats over the editor.
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, toast, num, contextMenu } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import * as A from './anim.js';

const CSS = `
.crv { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg-1); color: var(--text); font-size: 12px; }
.crv-bar { flex: none; display: flex; flex-direction: column; border-bottom: 1px solid var(--line); }
.crv-menus { display: flex; align-items: center; gap: 1px; padding: 2px 4px; border-bottom: 1px solid var(--line); overflow: hidden; }
.crv-menus > button { flex: none; border: 0; background: transparent; color: var(--text-2); padding: 3px 8px; border-radius: 5px; font-size: 12px; white-space: nowrap; }
.crv-menus > button:hover { background: var(--bg-3); color: var(--text); }
.crv-tools { display: flex; align-items: center; gap: 3px; padding: 3px 6px; flex-wrap: wrap; }
.crv-tools .grow { flex: 1; min-width: 4px; }
.crv-tools .btn.active { background: var(--accent); color: #111; border-color: var(--accent); }
.crv-tools .lbl { color: var(--text-3); padding: 0 2px 0 6px; }
.crv-tools input.num { height: 24px; }
.crv-sep { width: 1px; height: 16px; background: var(--line); margin: 0 3px; flex: none; }
.crv-main { flex: 1; display: flex; min-height: 0; }
.crv-list { flex: none; overflow: auto; border-right: 1px solid var(--line); padding: 4px 0; background: var(--bg-1); }
.crv-obj { display: flex; align-items: center; gap: 6px; padding: 4px 8px 2px; font-weight: 600; color: var(--text); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.crv-obj:hover { color: var(--accent); }
.crv-ch { display: flex; align-items: center; gap: 4px; padding: 2px 8px 2px 18px; white-space: nowrap; }
.crv-ch .crv-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--text-2); cursor: pointer; }
.crv-ch .crv-name:hover { color: var(--text); }
.crv-ch .crv-name.solo { color: var(--accent); }
.crv-ch .crv-cyc { color: var(--text-3); font-size: 11px; }
.crv-chip { flex: none; width: 18px; height: 18px; border-radius: 4px; border: 1px solid var(--line-2); background: transparent; color: var(--text-3); font-size: 10px; font-weight: 700; padding: 0; display: grid; place-items: center; }
.crv-chip.on { background: color-mix(in srgb, var(--c) 30%, transparent); border-color: var(--c); color: var(--text); }
.crv-listfoot { padding: 6px 8px; }
.crv-none { padding: 10px; color: var(--text-3); line-height: 1.5; }
.crv-stage { position: relative; flex: 1; min-width: 120px; min-height: 120px; overflow: hidden; outline: none; touch-action: none; }
.crv-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.crv-stage:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }
.crv-split { flex: none; width: 4px; margin-left: -2px; margin-right: -2px; cursor: col-resize; position: relative; z-index: 2; }
.crv-win { position: absolute; z-index: 58; display: flex; flex-direction: column; background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; min-width: 520px; min-height: 300px; }
.crv-win[hidden] { display: none; }
.crv-win > .crv { flex: 1; }
.crv-head { display: flex; align-items: center; gap: 8px; padding: 5px 6px 5px 12px; cursor: move; user-select: none; border-bottom: 1px solid var(--line); background: var(--bg-2); }
.crv-head b { font-size: 13px; font-weight: 600; }
.crv-head .crv-what { color: var(--text-3); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.crv-head .grow { flex: 1; }
.crv-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; }
`;

const KEY = '3d.graphEditor';
const DEFAULTS = { showAll: false, normalize: false, handles: 'selected', snap: true, autoFrame: true, listW: 170, win: { x: null, y: null, w: 760, h: 430 } };
const AXIS = ['#ff6363', '#5fd068', '#5aa2ff']; // X, Y, Z
const CH_COLOR = { opacity: '#f5c518', intensity: '#ffb224', kelvin: '#ff8b3e', fov: '#b48cff', focus: '#33d1e6', visible: '#a3adbd' };
const TYPES = new Set(['vec3', 'number', 'bool']); // what can be drawn as curves (colors and poses stay in the dope sheet)
const GUT = 52, RUL = 22, HIT = 6, HL = 42; // value labels, time ruler, pick distance and handle length (px)
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const tk = (t) => (+t).toFixed(4);
const niceStep = (v) => { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1e-9))); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
const fmtVal = (v, step) => { const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(Math.max(step, 1e-9))))); return (Math.abs(v) < step / 1e3 ? 0 : v).toFixed(d); };

/** The graph editor for a scene editor E. Returns { el, open, close, toggle, isOpen, mount, unmount, refresh, … }. */
export function createGraphEditor(E, { settings } = {}) {
  injectCSS('graph-3d', CSS);
  const P = (() => { let s = {}; try { s = settings?.get?.(KEY, {}) || JSON.parse(localStorage.getItem('enterprise.' + KEY) || '{}'); } catch { s = {}; } return { ...DEFAULTS, ...s, win: { ...DEFAULTS.win, ...(s.win || {}) } }; })();
  const save = () => { const s = { ...P }; try { if (settings?.set) settings.set(KEY, s); else localStorage.setItem('enterprise.' + KEY, JSON.stringify(s)); } catch { /* not saved */ } };
  let view = { t0: 0, t1: 5, v0: -1, v1: 1 }, fitted = false;
  let W = 0, H = 0, dpr = 1, raf = 0, mounted = false, host = null, win = null, pollToken = 0, colors = null;
  const hidden = new Set(); let solo = null; // curves switched off in the list ('id|ch|c'), or the only ones shown
  const gsel = new Set(); // selected key points: 'id|ch|c|t'
  const norms = new Map(); // normalized view: cid -> { mid, half } (kept still while dragging)
  let curves = [], drag = null, boxSel = null, hover = null, pushing = false, lastIds = null, liveAt = 0, liveTimer = 0;
  const tl = () => E.timeline;
  const fps = () => A.animSettings(E.doc).fps;

  /* ---------- Curves ---------- */
  function objectsShown() {
    const doc = E.doc; if (!doc) return [];
    return P.showAll ? doc.objects.filter((r) => A.hasKeys(r)) : E.selIds().map((id) => E.rec(id)).filter(Boolean);
  }
  /** Every curve of the shown objects (switched-off ones too), in list order. */
  function allCurves() {
    const out = [];
    for (const r of objectsShown()) for (const ch of Object.keys(A.CHANNELS)) {
      const list = r.keys?.[ch], type = A.CHANNELS[ch].type; if (!list?.length || !TYPES.has(type)) continue; const dims = type === 'vec3' ? 3 : 1;
      for (let c = 0; c < dims; c++) out.push({ cid: `${r.id}|${ch}|${c}`, id: r.id, rec: r, ch, c, type, list, dims, color: dims === 3 ? AXIS[c] : CH_COLOR[ch] || '#d5dae3', name: A.CHANNELS[ch].label + (dims === 3 ? ' ' + 'XYZ'[c] : '') });
    }
    return out;
  }
  const shown = (cid) => (solo ? solo.has(cid) : !hidden.has(cid));
  const val = (cv, k) => (cv.type === 'bool' ? (k.v ? 1 : 0) : Array.isArray(k.v) ? +k.v[cv.c] || 0 : +k.v || 0);
  const at = (cv, t) => { const v = A.evalChannel(cv.ch, cv.list, t, cv.rec.inf?.[cv.ch]); return cv.type === 'bool' ? (v ? 1 : 0) : Array.isArray(v) ? v[cv.c] : v; };
  function normOf(cv) {
    if (!P.normalize) return { mid: 0, half: 1 };
    if (drag && norms.has(cv.cid)) return norms.get(cv.cid);
    let lo = Infinity, hi = -Infinity; for (const k of cv.list) { const v = val(cv, k); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const a = cv.list[0].t, b = cv.list[cv.list.length - 1].t; if (b > a) for (let i = 0; i <= 48; i++) { const v = at(cv, a + ((b - a) * i) / 48); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const n = { mid: (lo + hi) / 2, half: Math.max((hi - lo) / 2, 1e-6) }; norms.set(cv.cid, n); return n;
  }
  function derive() { curves = allCurves().filter((cv) => shown(cv.cid)); for (const cv of curves) Object.assign(cv, normOf(cv)); return curves; }
  const D = (cv, v) => (v - cv.mid) / cv.half; // a value as drawn (the same unless normalized)
  const pid = (cv, k) => `${cv.cid}|${tk(k.t)}`;

  /* ---------- View ---------- */
  const sx = () => (W - GUT) / Math.max(1e-9, view.t1 - view.t0), sy = () => (H - RUL) / Math.max(1e-12, view.v1 - view.v0);
  const tx = (t) => GUT + (t - view.t0) * sx(), xt = (x) => view.t0 + (x - GUT) / sx();
  const vy = (v) => RUL + (view.v1 - v) * sy(), yv = (y) => view.v1 - (y - RUL) / sy();
  function frameCurves(list, onlySel) {
    let t0 = Infinity, t1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const cv of list) for (const k of cv.list) { if (onlySel && !gsel.has(pid(cv, k))) continue; const d = D(cv, val(cv, k)); t0 = Math.min(t0, k.t); t1 = Math.max(t1, k.t); v0 = Math.min(v0, d); v1 = Math.max(v1, d); }
    if (!isFinite(t0)) { t0 = 0; t1 = A.animSettings(E.doc).length; v0 = -1; v1 = 1; }
    else if (!onlySel) for (const cv of list) { const a = cv.list[0].t, b = cv.list[cv.list.length - 1].t; if (b > a) for (let i = 0; i <= 80; i++) { const d = D(cv, at(cv, a + ((b - a) * i) / 80)); v0 = Math.min(v0, d); v1 = Math.max(v1, d); } } // overshoot between keys counts
    if (t1 - t0 < 1e-3) { t0 -= 0.5; t1 += 0.5; } if (v1 - v0 < 1e-6) { v0 -= 1; v1 += 1; }
    const pt = (t1 - t0) * 0.06 + 2 / fps(), pv = (v1 - v0) * 0.12;
    view = { t0: t0 - pt, t1: t1 + pt, v0: v0 - pv, v1: v1 + pv }; fitted = true; request();
  }
  const frameAll = () => { derive(); frameCurves(curves, false); };
  const frameSel = () => { derive(); if ([...gsel].length) frameCurves(curves, true); else frameAll(); };
  function framePlayRange() { const [a, b] = A.playRange(A.animSettings(E.doc)); const pad = (b - a) * 0.04; view = { ...view, t0: a - pad, t1: b + pad }; request(); }

  /* ---------- Drawing ---------- */
  const canvas = h('canvas'); const g = canvas.getContext('2d');
  const stage = h('div.crv-stage', { tabindex: 0 }, canvas);
  function readColors() {
    const cs = getComputedStyle(stage); const v = (n, d) => cs.getPropertyValue(n).trim() || d; const light = document.documentElement.dataset.theme === 'light';
    colors = { bg: v('--bg-1', '#16181d'), bg2: v('--bg-2', '#1c1f25'), bg3: v('--bg-3', '#23272e'), line: v('--line', '#2a2e36'), text: v('--text', '#e8eaee'), text2: v('--text-2', '#aab0bb'), text3: v('--text-3', '#7d8491'), accent: v('--accent', '#f5c518'), sel: light ? '#d99a00' : v('--accent', '#f5c518'), selStroke: light ? '#5c4300' : '#fff', light };
  }
  function measure() { const r = stage.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = Math.round(r.width); H = Math.round(r.height); canvas.width = Math.max(1, W * dpr); canvas.height = Math.max(1, H * dpr); }
  new ResizeObserver(() => { if (!mounted) return; measure(); if (!fitted && W && H) frameAll(); request(); }).observe(stage);
  function request() { if (!raf && mounted) raf = requestAnimationFrame(draw); }
  /** Where the handles of key i are on screen (null on a side whose motion is not smooth). */
  function handlesOf(cv, i) {
    const k = cv.list[i], n = cv.list.length, s = A.keySlopes(cv.list, i, cv.c); const kx = tx(k.t), ky = vy(D(cv, val(cv, k)));
    const dir = (m) => { const dx = sx(), dy = -(m / cv.half) * sy(); const L = Math.hypot(dx, dy) || 1; return [(dx / L) * HL, (dy / L) * HL]; };
    const smoothIn = i > 0 && (!cv.list[i - 1].e || cv.list[i - 1].e === 'smooth'), smoothOut = i < n - 1 && (!k.e || k.e === 'smooth');
    const vi = dir(s.in), vo = dir(s.out); return { kx, ky, in: smoothIn ? [kx - vi[0], ky - vi[1]] : null, out: smoothOut ? [kx + vo[0], ky + vo[1]] : null };
  }
  const showHandles = (cv, k) => A.hasTangents(cv.ch) && (P.handles === 'all' || gsel.has(pid(cv, k)));
  function draw() {
    raf = 0; if (!mounted || !W || !H) return; if (!colors) readColors(); const C = colors; derive();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    const st = A.animSettings(E.doc), f = st.fps, [pa, pb] = A.playRange(st);
    const xa = Math.max(GUT, tx(0)), xb = Math.min(W, tx(st.length)); if (xb > xa) { g.fillStyle = C.bg2; g.fillRect(xa, RUL, xb - xa, H - RUL); }
    if (pa > 0 || pb < st.length) { g.fillStyle = 'rgba(245,197,24,.05)'; const x0 = Math.max(GUT, tx(pa)), x1 = Math.min(W, tx(pb)); if (x1 > x0) g.fillRect(x0, RUL, x1 - x0, H - RUL); }
    // grid
    const fStep = niceStep(Math.max(1, (70 / sx()) * f)), tStep = fStep / f; // frames between labels
    const vStep = niceStep((view.v1 - view.v0) / Math.max(2, (H - RUL) / 44));
    g.save(); g.beginPath(); g.rect(GUT, RUL, W - GUT, H - RUL); g.clip();
    g.fillStyle = C.line;
    for (let t = Math.ceil(view.t0 / tStep) * tStep; t <= view.t1; t += tStep) g.fillRect(Math.round(tx(t)), RUL, 1, H - RUL);
    for (let v = Math.ceil(view.v0 / vStep) * vStep; v <= view.v1; v += vStep) g.fillRect(GUT, Math.round(vy(v)), W - GUT, 1);
    if (view.v0 < 0 && view.v1 > 0) { g.fillStyle = C.text3; g.globalAlpha = 0.45; g.fillRect(GUT, Math.round(vy(0)), W - GUT, 1); g.globalAlpha = 1; }
    // curves: each channel is worked out once per column, then each of its X/Y/Z drawn
    const groups = new Map(); for (const cv of curves) { const key = cv.id + '|' + cv.ch; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(cv); }
    const selCurves = new Set([...gsel].map((p) => p.slice(0, p.lastIndexOf('|'))));
    for (const list of groups.values()) {
      const cv0 = list[0], inf = cv0.rec.inf?.[cv0.ch], xs = [], vs = [];
      for (let x = GUT; x <= W + 2; x += 2) { xs.push(x); vs.push(A.evalChannel(cv0.ch, cv0.list, xt(x), inf)); }
      const ta = cv0.list[0].t, tb = cv0.list[cv0.list.length - 1].t;
      for (const cv of list) {
        const y = (v) => vy(D(cv, cv.type === 'bool' ? (v ? 1 : 0) : Array.isArray(v) ? v[cv.c] : v));
        const strong = selCurves.has(cv.cid) || hover?.cv === cv;
        g.strokeStyle = cv.color; g.lineWidth = strong ? 2 : 1.4; g.lineJoin = 'round';
        // inside the keys: solid
        g.beginPath(); let on = false;
        for (let i = 0; i < xs.length; i++) { const t = xt(xs[i]); if (t < ta || t > tb) continue; const yy = y(vs[i]); if (!on) { g.moveTo(Math.max(xs[i], tx(ta)), y(A.evalChannel(cv.ch, cv.list, Math.max(t, ta), inf))); on = true; } g.lineTo(xs[i], yy); }
        if (on) g.lineTo(tx(tb), vy(D(cv, val(cv, cv.list[cv.list.length - 1])))); g.stroke();
        // before and after: dashed (holding, carrying on or cycling)
        g.setLineDash([4, 4]); g.globalAlpha = 0.6;
        for (const part of [(t) => t < ta, (t) => t > tb]) { g.beginPath(); let started = false; for (let i = 0; i < xs.length; i++) { const t = xt(xs[i]); if (!part(t)) { continue; } const yy = y(vs[i]); if (!started) { g.moveTo(xs[i], yy); started = true; } else g.lineTo(xs[i], yy); } if (started) g.stroke(); }
        g.setLineDash([]); g.globalAlpha = 1;
      }
    }
    // keys and handles
    for (const cv of curves) {
      for (let i = 0; i < cv.list.length; i++) {
        const k = cv.list[i], x = tx(k.t), yy = vy(D(cv, val(cv, k))); if (x < GUT - 8 || x > W + 8 || yy < RUL - 8 || yy > H + 8) continue;
        const on = gsel.has(pid(cv, k));
        if (showHandles(cv, k)) {
          const hv = handlesOf(cv, i); g.lineWidth = 1;
          for (const [side, p] of [['in', hv.in], ['out', hv.out]]) { if (!p) continue; g.strokeStyle = k.tb ? '#ff9f5a' : C.text2; g.beginPath(); g.moveTo(x, yy); g.lineTo(p[0], p[1]); g.stroke(); g.fillStyle = hover?.handle && hover.k === k && hover.side === (side === 'in' ? -1 : 1) && hover.cv === cv ? C.sel : C.bg; g.beginPath(); g.arc(p[0], p[1], 3.5, 0, Math.PI * 2); g.fill(); g.stroke(); }
        }
        const r = on ? 4 : 3.2; g.fillStyle = on ? C.sel : C.bg; g.strokeStyle = on ? C.selStroke : cv.color; g.lineWidth = 1.5;
        if (k.e === 'step') { g.fillRect(x - r, yy - r, r * 2, r * 2); g.strokeRect(x - r, yy - r, r * 2, r * 2); } else { g.beginPath(); g.moveTo(x, yy - r - 1); g.lineTo(x + r + 1, yy); g.lineTo(x, yy + r + 1); g.lineTo(x - r - 1, yy); g.closePath(); g.fill(); g.stroke(); }
      }
    }
    // playhead
    const time = tl()?.time || 0, xp = tx(time);
    if (xp >= GUT && xp <= W) { g.fillStyle = C.accent; g.fillRect(Math.round(xp) - 0.5, RUL, 1.5, H - RUL); }
    if (boxSel) { const x = Math.min(boxSel.x0, boxSel.x1), y = Math.min(boxSel.y0, boxSel.y1), w = Math.abs(boxSel.x1 - boxSel.x0), hh = Math.abs(boxSel.y1 - boxSel.y0); g.fillStyle = 'rgba(245,197,24,.12)'; g.fillRect(x, y, w, hh); g.strokeStyle = C.accent; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w, hh); }
    g.restore();
    // value scale
    g.fillStyle = C.bg3; g.fillRect(0, RUL, GUT, H - RUL); g.fillStyle = C.line; g.fillRect(GUT - 1, RUL, 1, H - RUL);
    g.font = '10.5px Inter, system-ui, sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.fillStyle = C.text3;
    for (let v = Math.ceil(view.v0 / vStep) * vStep; v <= view.v1; v += vStep) { const y = vy(v); if (y > RUL + 6 && y < H - 4) g.fillText(fmtVal(v, vStep), GUT - 6, y); }
    // frame ruler
    g.fillStyle = C.bg3; g.fillRect(0, 0, W, RUL); g.fillStyle = C.line; g.fillRect(0, RUL - 1, W, 1); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.save(); g.beginPath(); g.rect(GUT, 0, W - GUT, RUL); g.clip();
    for (let t = Math.ceil(view.t0 / tStep) * tStep; t <= view.t1; t += tStep) { const x = Math.round(tx(t)) + 0.5; g.fillStyle = C.text3; g.fillRect(x, RUL - 7, 1, 7); g.fillStyle = C.text2; g.fillText(String(Math.round(t * f)), x + 3, 14); }
    if (xp >= GUT - 20 && xp <= W + 20) { const label = String(Math.round(time * f)); g.font = '600 11px Inter, system-ui, sans-serif'; const tw = g.measureText(label).width + 10; g.fillStyle = C.accent; g.beginPath(); if (g.roundRect) g.roundRect(xp - tw / 2, 2, tw, 16, 4); else g.rect(xp - tw / 2, 2, tw, 16); g.fill(); g.fillStyle = '#111'; g.textAlign = 'center'; g.fillText(label, xp, 14); g.textAlign = 'left'; }
    g.restore();
    g.fillStyle = C.text3; g.font = '10.5px Inter, system-ui, sans-serif'; g.fillText(P.normalize ? '−1 … 1' : 'frame', 8, 14);
    // a word when there is nothing to show, and what the pointer is over
    if (!curves.length) {
      g.fillStyle = C.text3; g.font = '12.5px Inter, system-ui, sans-serif'; g.textAlign = 'center';
      const any = objectsShown().length; g.fillText(!E.doc ? '' : !any ? (P.showAll ? 'Nothing in the scene has keys yet.' : 'Select an animated object to see its curves.') : allCurves().length ? 'Every curve is switched off in the list.' : 'No keys yet: move the playhead, change something and press S (or K).', GUT + (W - GUT) / 2, RUL + (H - RUL) / 2); g.textAlign = 'left';
    } else if (hover?.k) {
      const cv = hover.cv, k = hover.k; const txt = `${cv.rec.name || 'Object'} · ${cv.name} · frame ${+(k.t * f).toFixed(2)} · ${+val(cv, k).toFixed(4)}`;
      g.font = '11px Inter, system-ui, sans-serif'; const tw = g.measureText(txt).width + 12; g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(GUT + 6, H - 24, tw, 18); g.fillStyle = '#e8eaee'; g.fillText(txt, GUT + 12, H - 11);
    }
  }

  /* ---------- Picking ---------- */
  const pos = (e) => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  function keyAt(x, y) {
    let best = null, bd = HIT + 1;
    for (const cv of curves) for (let i = 0; i < cv.list.length; i++) { const k = cv.list[i]; const d = Math.max(Math.abs(tx(k.t) - x), Math.abs(vy(D(cv, val(cv, k))) - y)); if (d < bd || (d === bd && gsel.has(pid(cv, k)))) { bd = d; best = { cv, i, k }; } }
    return best;
  }
  function handleAt(x, y) {
    for (const cv of curves) for (let i = 0; i < cv.list.length; i++) { const k = cv.list[i]; if (!showHandles(cv, k)) continue; const hv = handlesOf(cv, i); for (const [side, p] of [[-1, hv.in], [1, hv.out]]) if (p && Math.hypot(p[0] - x, p[1] - y) <= HIT) return { cv, k, side }; }
    return null;
  }
  /** The curve under the pointer. Where curves overlap, one with selected keys wins (the curve being worked on). */
  function curveAt(x, y) {
    const t = xt(x), selC = new Set([...gsel].map((p) => p.slice(0, p.lastIndexOf('|')))); let best = null, bd = Infinity;
    for (const cv of curves) { const d = Math.abs(vy(D(cv, at(cv, t))) - y); if (d > 6) continue; const score = d - (selC.has(cv.cid) ? 4 : 0); if (score < bd) { bd = score; best = { cv, t }; } }
    return best;
  }

  /* ---------- The shared selection (the timeline holds it) ---------- */
  function pushSel() {
    const T = tl(); if (!T?.selectKeys) return; const seen = new Map();
    for (const p of gsel) { const parts = p.split('|'); const t = +parts[3]; const key = `${parts[0]}|${parts[1]}|${tk(t)}`; if (!seen.has(key)) seen.set(key, { id: parts[0], ch: parts[1], t }); }
    pushing = true; try { T.selectKeys([...seen.values()], false); } finally { pushing = false; }
    paintTools();
  }
  function pullSel() {
    if (pushing || drag) return; const T = tl(); gsel.clear(); const list = mounted ? derive() : allCurves(); // closed: every curve of the selection
    for (const s of T?.selectedKeys || []) for (const cv of list) if (cv.id === s.id && cv.ch === s.ch) gsel.add(`${cv.cid}|${tk(s.t)}`);
    paintTools(); request();
  }
  /** Menus elsewhere (Studio, the AI) act on the timeline's selection while the graph editor is closed. */
  const sync = () => { if (!mounted) pullSel(); };
  /** The selected keys as whole keys (a key holds X, Y and Z together): [{ rec, ch, k, comps }]. */
  function selectedKeys() {
    const out = new Map();
    for (const p of gsel) { const [id, ch, c, t] = p.split('|'); const rec = E.rec(id); const k = rec?.keys?.[ch]?.find((x) => Math.abs(x.t - +t) < 1e-3); if (!k) continue; const key = id + '|' + ch + '|' + tk(k.t); if (!out.has(key)) out.set(key, { rec, id, ch, k, comps: new Set() }); out.get(key).comps.add(+c); }
    return [...out.values()];
  }
  const idx = (s) => s.rec.keys?.[s.ch]?.indexOf(s.k) ?? -1;
  function selectPoints(list, mode = 'set') { if (mode === 'set') gsel.clear(); for (const p of list) { if (mode === 'sub') gsel.delete(p); else gsel.add(p); } pushSel(); request(); }
  function selectAll() { derive(); selectPoints(curves.flatMap((cv) => cv.list.map((k) => pid(cv, k)))); }

  /* ---------- Editing ---------- */
  /** Keep the 3D view in step while dragging (a few times a second is plenty). */
  function live() { const now = performance.now(); clearTimeout(liveTimer); if (now - liveAt > 60) { liveAt = now; E.onTime?.(tl()?.time || 0, false); } else liveTimer = setTimeout(() => { liveAt = performance.now(); E.onTime?.(tl()?.time || 0, false); }, 70); }
  function finishMove(items) {
    // a key dropped onto another key of the same property replaces it
    const touched = new Map(); for (const it of items) touched.set(it.rec.id + '|' + it.ch, it);
    const moved = new Set(items.map((it) => it.k));
    for (const it of touched.values()) { const list = it.rec.keys?.[it.ch]; if (!list) continue; it.rec.keys[it.ch] = list.filter((k) => moved.has(k) || !list.some((m) => m !== k && moved.has(m) && Math.abs(m.t - k.t) < 1e-3)).sort((a, b) => a.t - b.t); }
    tl()?.fitLength?.(true); E.keysChanged();
  }
  function setTangents(type) {
    sync(); const list = selectedKeys(); if (!list.length) { toast('Select keys first.'); return; }
    E.edit('Change tangents', () => { for (const s of list) { const i = idx(s); if (i >= 0 && (A.hasTangents(s.ch) || type === 'step')) A.setTangent(s.rec, s.ch, i, type); } }, { soft: true });
  }
  function breakTangents(broken) {
    sync(); const list = selectedKeys().filter((s) => A.hasTangents(s.ch)); if (!list.length) { toast('Select keys first.'); return; }
    E.edit(broken ? 'Break tangents' : 'Unify tangents', () => { for (const s of list) { const i = idx(s); if (i >= 0) A.breakTangents(s.rec, s.ch, i, broken); } }, { soft: true });
  }
  function setEase(e) { const list = selectedKeys(); if (!list.length) { toast('Select keys first.'); return; } E.edit('Change motion', () => { for (const s of list) { if (e === 'smooth') delete s.k.e; else { s.k.e = e; } } }, { soft: true }); }
  /** The properties to change: those of the selected keys, or of every curve shown when no key is selected. */
  function channelsTarget() {
    const m = new Map(); const add = (rec, ch) => m.set(rec.id + '|' + ch, { rec, ch });
    sync(); if (gsel.size) for (const s of selectedKeys()) add(s.rec, s.ch); else for (const cv of mounted ? derive() : allCurves()) add(cv.rec, cv.ch);
    return [...m.values()];
  }
  function setCycles(patch) {
    const list = channelsTarget(); if (!list.length) { toast('Select an animated object first.'); return; }
    E.edit('Change cycles', () => { for (const { rec, ch } of list) A.setInfinity(rec, ch, patch); }, { soft: true }); paintList();
  }
  function deleteKeys() {
    sync(); const list = selectedKeys(); if (!list.length) return false;
    E.edit(list.length === 1 ? 'Delete key' : 'Delete keys', () => { for (const s of list) if (idx(s) >= 0) A.removeKey(s.rec, s.ch, s.k.t); }, { soft: true });
    gsel.clear(); pushSel(); return true;
  }
  function insertKey(cv, t, e) {
    const tt = P.snap && !e?.altKey ? A.snapTime(t, fps()) : r4(Math.max(0, t));
    E.edit('Add key', () => { A.setKey(cv.rec, cv.ch, tt, A.valueAt(cv.rec, cv.ch, tt)); tl()?.fitLength?.(true); }, { soft: true });
    gsel.clear(); for (const c of curves.filter((x) => x.id === cv.id && x.ch === cv.ch)) gsel.add(`${c.cid}|${tk(tt)}`); pushSel();
  }
  function keyAtPlayhead() {
    const t = tl()?.time || 0; const m = new Map(); for (const cv of derive()) m.set(cv.id + '|' + cv.ch, cv);
    if (!m.size) { toast('Select an animated object first.'); return; }
    E.edit('Add keys', () => { for (const cv of m.values()) A.setKey(cv.rec, cv.ch, t, A.valueAt(cv.rec, cv.ch, t)); }, { soft: true });
  }
  function fixFlips() {
    const recs = new Set(channelsTarget().filter((x) => x.ch === 'rotation').map((x) => x.rec)); if (!recs.size) { toast('Show a rotation curve (or select rotation keys) first.'); return; }
    let n = 0; E.edit('Fix rotation flips', () => { for (const r of recs) n += A.eulerFilter(r); }, { soft: true });
    toast(n ? `Fixed ${n} rotation key${n === 1 ? '' : 's'}: each now turns the short way.` : 'No rotation flips found.');
  }
  function bake() {
    const list = channelsTarget(); if (!list.length) { toast('Select an animated object first.'); return; } const st = A.animSettings(E.doc);
    let n = 0; E.edit('Bake keys', () => { for (const { rec, ch } of list) n += A.bakeChannel(rec, ch, 0, st.length, st.fps); }, { soft: true });
    gsel.clear(); pushSel(); toast(`Baked ${list.length} propert${list.length === 1 ? 'y' : 'ies'} to a key every frame (${n} keys).`);
  }
  function simplify() {
    const list = channelsTarget().filter((x) => A.hasTangents(x.ch)); if (!list.length) { toast('Select an animated object first.'); return; }
    let n = 0; E.edit('Simplify curves', () => { for (const { rec, ch } of list) n += A.simplifyChannel(rec, ch); }, { soft: true });
    gsel.clear(); pushSel(); toast(n ? `Removed ${n} key${n === 1 ? '' : 's'} the curves did not need.` : 'Every key is needed: nothing to remove.');
  }
  function copyKeys() { if (!gsel.size) return false; pushSel(); return tl()?.copy?.(); }
  function pasteKeys() { const T = tl(); if (!T?.hasClip) return false; T.paste(T.time); requestAnimationFrame(pullSel); return true; }

  /* ---------- Pointer ---------- */
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('pointerdown', (e) => {
    stage.focus({ preventScroll: true }); const { x, y } = pos(e); derive();
    if (e.button === 1 || (e.button === 0 && e.altKey)) { e.preventDefault(); drag = { kind: 'pan', x0: x, y0: y, v: { ...view } }; stage.setPointerCapture(e.pointerId); return; }
    if (e.button === 2 && e.altKey) { drag = { kind: 'zoom', x0: x, y0: y, v: { ...view }, t: xt(x), val: yv(y) }; stage.setPointerCapture(e.pointerId); return; }
    if (e.button === 2) { openContext(e, x, y); return; }
    if (e.button !== 0) return;
    if (y < RUL && x >= GUT) { tl()?.pause?.(); scrubTo(x, e); drag = { kind: 'scrub' }; stage.setPointerCapture(e.pointerId); return; }
    const hd = handleAt(x, y);
    if (hd) { drag = { kind: 'handle', ...hd, started: false }; stage.setPointerCapture(e.pointerId); return; }
    const hit = keyAt(x, y);
    if (hit) {
      const id = pid(hit.cv, hit.k), on = gsel.has(id);
      if (e.shiftKey) gsel.add(id); else if (mod(e)) { if (on) gsel.delete(id); else gsel.add(id); } else if (!on) { gsel.clear(); gsel.add(id); }
      pushSel(); request();
      if (!(mod(e) && on)) { drag = { kind: 'move', x0: x, y0: y, started: false, axis: null }; stage.setPointerCapture(e.pointerId); }
      return;
    }
    drag = { kind: 'box', x0: x, y0: y, mode: e.shiftKey ? 'add' : mod(e) ? 'sub' : 'set', moved: false, curve: curveAt(x, y)?.cv || null }; stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('dblclick', (e) => { const { x, y } = pos(e); if (y < RUL) return; derive(); if (keyAt(x, y)) return; const c = curveAt(x, y); if (c) insertKey(c.cv, c.t, e); });
  function scrubTo(x, e) { const t = Math.max(0, xt(x)); tl()?.setTime?.(e.altKey ? t : A.snapTime(t, fps())); }
  stage.addEventListener('pointermove', (e) => {
    const { x, y } = pos(e);
    if (!drag) {
      derive(); const hd = handleAt(x, y), hit = !hd && keyAt(x, y); const before = hover; hover = hd ? { ...hd, handle: true } : hit ? { cv: hit.cv, k: hit.k } : null;
      if (!hover) { const c = y > RUL && curveAt(x, y); if (c) hover = { cv: c.cv }; }
      stage.style.cursor = hd ? 'crosshair' : hit ? 'grab' : y < RUL && x >= GUT ? 'ew-resize' : 'default';
      if (before?.k !== hover?.k || before?.cv !== hover?.cv || before?.side !== hover?.side) request(); return;
    }
    if (drag.kind === 'pan') { const dt = (x - drag.x0) / sx(), dv = (y - drag.y0) / sy(); view = { t0: drag.v.t0 - dt, t1: drag.v.t1 - dt, v0: drag.v.v0 + dv, v1: drag.v.v1 + dv }; request(); return; }
    if (drag.kind === 'zoom') {
      const ft = Math.exp(-(x - drag.x0) * 0.008), fv = Math.exp((y - drag.y0) * 0.008), v = drag.v;
      view = { t0: drag.t - (drag.t - v.t0) * ft, t1: drag.t + (v.t1 - drag.t) * ft, v0: drag.val - (drag.val - v.v0) * fv, v1: drag.val + (v.v1 - drag.val) * fv }; request(); return;
    }
    if (drag.kind === 'scrub') { scrubTo(x, e); request(); return; }
    if (drag.kind === 'box') { if (Math.abs(x - drag.x0) + Math.abs(y - drag.y0) > 4) drag.moved = true; if (drag.moved) { boxSel = { x0: drag.x0, y0: drag.y0, x1: x, y1: y }; request(); } return; }
    if (drag.kind === 'handle') {
      const cv = drag.cv, i = cv.list.indexOf(drag.k); if (i < 0) return;
      if (!drag.started) { drag.started = true; E.checkpoint('Change tangent'); for (const c of curves) norms.set(c.cid, { mid: c.mid, half: c.half }); }
      const kx = tx(drag.k.t), ky = vy(D(cv, val(cv, drag.k))); let dx = x - kx; const dy = y - ky; dx = drag.side < 0 ? Math.min(dx, -2) : Math.max(dx, 2);
      const m = (-(dy / sy()) / (dx / sx())) * cv.half; A.setSlope(cv.rec, cv.ch, i, cv.c, drag.side, m); live(); request(); return;
    }
    if (drag.kind === 'move') {
      if (!drag.started) {
        if (Math.abs(x - drag.x0) + Math.abs(y - drag.y0) < 3) return; drag.started = true; E.checkpoint('Move keys'); stage.style.cursor = 'grabbing';
        for (const c of curves) norms.set(c.cid, { mid: c.mid, half: c.half });
        const sk = selectedKeys(); drag.items = sk.map((s) => ({ ...s, t0: s.k.t, v0: Array.isArray(s.k.v) ? s.k.v.slice() : s.k.v }));
        drag.cvOf = new Map(curves.map((c) => [c.cid, c])); drag.minT = Math.min(...drag.items.map((it) => it.t0));
      }
      let dt = xt(x) - xt(drag.x0), dvd = yv(y) - yv(drag.y0);
      if (e.shiftKey) { if (!drag.axis && Math.abs(x - drag.x0) + Math.abs(y - drag.y0) > 6) drag.axis = Math.abs(x - drag.x0) >= Math.abs(y - drag.y0) ? 't' : 'v'; if (drag.axis === 't') dvd = 0; else if (drag.axis === 'v') dt = 0; } else drag.axis = null;
      if (P.snap && !e.altKey) dt = Math.round(dt * fps()) / fps(); if (drag.minT + dt < 0) dt = -drag.minT;
      for (const it of drag.items) {
        it.k.t = r4(it.t0 + dt);
        const type = A.CHANNELS[it.ch].type; if (type === 'bool' || !dvd) { it.k.v = Array.isArray(it.v0) ? it.v0.slice() : it.v0; continue; }
        if (Array.isArray(it.v0)) { const v = it.v0.slice(); for (const c of it.comps) { const cv = drag.cvOf.get(`${it.id}|${it.ch}|${c}`); if (cv) v[c] = r4(it.v0[c] + dvd * cv.half); } it.k.v = v; } // only curves on show change value
        else { const cv = drag.cvOf.get(`${it.id}|${it.ch}|0`); if (!cv) continue; let v = it.v0 + dvd * (cv?.half || 1); const lim = A.CHANNELS[it.ch]; if (lim.min != null) v = Math.max(lim.min, v); if (lim.max != null) v = Math.min(lim.max, v); it.k.v = r4(v); }
      }
      for (const it of drag.items) it.rec.keys?.[it.ch]?.sort((a, b) => a.t - b.t);
      gsel.clear(); for (const it of drag.items) for (const c of it.comps) gsel.add(`${it.id}|${it.ch}|${c}|${tk(it.k.t)}`);
      live(); paintTools(); request();
    }
  });
  stage.addEventListener('pointerup', (e) => {
    const d = drag; drag = null; if (!d) return; const { x, y } = pos(e);
    if (d.kind === 'box') {
      if (d.moved && boxSel) {
        const x0 = Math.min(boxSel.x0, boxSel.x1), x1 = Math.max(boxSel.x0, boxSel.x1), y0 = Math.min(boxSel.y0, boxSel.y1), y1 = Math.max(boxSel.y0, boxSel.y1); const got = [];
        for (const cv of curves) for (const k of cv.list) { const kx = tx(k.t), ky = vy(D(cv, val(cv, k))); if (kx >= x0 && kx <= x1 && ky >= y0 && ky <= y1) got.push(pid(cv, k)); }
        boxSel = null; selectPoints(got, d.mode);
      } else if (d.curve) selectPoints(d.curve.list.map((k) => pid(d.curve, k)), d.mode === 'set' ? 'set' : d.mode); // a click on a curve selects its keys
      else { boxSel = null; if (d.mode === 'set' && gsel.size) selectPoints([], 'set'); else request(); if (x < GUT || y < RUL) return; }
      return;
    }
    if (d.kind === 'handle' && d.started) { norms.clear(); E.keysChanged(); request(); return; }
    if (d.kind === 'move') { stage.style.cursor = 'default'; if (d.started) { finishMove(d.items); norms.clear(); pushSel(); } request(); return; }
    request();
  });
  stage.addEventListener('pointerleave', () => { if (hover && !drag) { hover = null; request(); } });
  stage.addEventListener('wheel', (e) => {
    e.preventDefault(); const { x, y } = pos(e); const f = Math.exp(e.deltaY * 0.0016); const t = xt(x), v = yv(y);
    const zt = !e.shiftKey, zv = !(e.ctrlKey || e.metaKey); // Ctrl: only time; Shift: only values
    view = { t0: zt ? t - (t - view.t0) * f : view.t0, t1: zt ? t + (view.t1 - t) * f : view.t1, v0: zv ? v - (v - view.v0) * f : view.v0, v1: zv ? v + (view.v1 - v) * f : view.v1 }; request();
  }, { passive: false });
  stage.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase(), plain = !mod(e) && !e.altKey; let used = true;
    if (k === 'escape') { if (drag) { const d = drag; drag = null; boxSel = null; if (d.started && (d.kind === 'move' || d.kind === 'handle')) { norms.clear(); E.undo?.(); } request(); } else if (gsel.size) selectPoints([], 'set'); else used = false; }
    else if (k === 'a' && plain && !e.shiftKey) frameAll();
    else if (k === 'f' && plain && !e.shiftKey) frameSel();
    else if ((k === 'delete' || k === 'backspace') && plain) { if (!deleteKeys()) used = false; }
    else if (mod(e) && k === 'a') selectAll();
    else if (mod(e) && k === 'c') { if (!copyKeys()) used = false; }
    else if (mod(e) && k === 'v') { if (!pasteKeys()) used = false; }
    else if (k === ' ' && plain) tl()?.toggle?.();
    else if ((k === 'arrowleft' || k === 'arrowright') && plain) { const T = tl(); if (T) { T.pause(); T.setTime(A.snapTime(T.time, fps()) + ((k === 'arrowright' ? 1 : -1) * (e.shiftKey ? 10 : 1)) / fps()); } }
    else if ((k === ',' || k === '.') && plain) tl()?.jumpKey?.(k === '.' ? 1 : -1);
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  });

  /* ---------- Menus ---------- */
  const tanItems = () => { const cur = selectedKeys(); const now = cur.length && cur.every((s) => A.tangentOf(s.k) === A.tangentOf(cur[0].k)) ? A.tangentOf(cur[0].k) : null; return Object.entries(A.TANGENTS).map(([k, d]) => ({ label: d.label, hint: d.desc, checked: now === k, disabled: !cur.length, onClick: () => setTangents(k) })); };
  const cycleItems = (side) => { const list = channelsTarget(); const now = list.length && list.every((x) => A.infOf(x.rec, x.ch)[side] === A.infOf(list[0].rec, list[0].ch)[side]) ? A.infOf(list[0].rec, list[0].ch)[side] : null; return Object.entries(A.INFINITY).map(([k, d]) => ({ label: d.label, hint: d.desc, checked: now === k, disabled: !list.length, onClick: () => setCycles({ [side]: k }) })); };
  const editMenu = () => [
    { label: 'Copy keys', icon: 'copy', shortcut: 'Ctrl+C', disabled: !gsel.size, onClick: copyKeys }, { label: 'Paste at the playhead', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !tl()?.hasClip, onClick: pasteKeys },
    { label: 'Delete keys', icon: 'trash-2', shortcut: 'Del', disabled: !gsel.size, onClick: deleteKeys }, '-',
    { label: 'Select every key shown', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Select none', disabled: !gsel.size, onClick: () => selectPoints([], 'set') }, '-',
    { label: 'Key the shown properties at the playhead', icon: 'diamond', onClick: keyAtPlayhead },
  ];
  const viewMenu = () => [
    { label: 'Frame every curve', icon: 'maximize-2', shortcut: 'A', onClick: frameAll }, { label: 'Frame the selected keys', icon: 'focus', shortcut: 'F', onClick: frameSel }, { label: 'Frame the playback range', onClick: framePlayRange }, '-',
    { header: 'Curves of' }, { label: 'The selected objects', checked: !P.showAll, onClick: () => setPref('showAll', false) }, { label: 'Every animated object', checked: P.showAll, onClick: () => setPref('showAll', true) }, '-',
    { label: 'Normalize (fit each curve to −1…1)', checked: P.normalize, onClick: () => setPref('normalize', !P.normalize) },
    { label: 'Handles on every key', checked: P.handles === 'all', onClick: () => setPref('handles', P.handles === 'all' ? 'selected' : 'all') },
    { label: 'Snap keys to whole frames', checked: P.snap, hint: 'Hold Alt while dragging to place keys between frames', onClick: () => setPref('snap', !P.snap) },
    { label: 'Frame the curves when the selection changes', checked: P.autoFrame, onClick: () => setPref('autoFrame', !P.autoFrame) },
    ...(solo || hidden.size ? ['-', { label: 'Show every curve', icon: 'eye', onClick: showEvery }] : []),
  ];
  const keysMenu = () => [{ header: 'Tangents' }, ...tanItems(), '-',
    { label: 'Break tangents', icon: 'unlink', hint: 'Each side of the key moves on its own', disabled: !gsel.size, onClick: () => breakTangents(true) }, { label: 'Unify tangents', icon: 'link', disabled: !gsel.size, onClick: () => breakTangents(false) }, '-',
    { label: 'Motion to the next key', icon: 'spline', disabled: !gsel.size, submenu: Object.entries(A.EASINGS).map(([k, d]) => ({ label: d.label, hint: d.desc, onClick: () => setEase(k) })), subWidth: 240 }];
  const curvesMenu = () => [{ label: 'Before the first key', icon: 'chevrons-left', submenu: () => cycleItems('pre'), subWidth: 280 }, { label: 'After the last key', icon: 'chevrons-right', submenu: () => cycleItems('post'), subWidth: 280 },
    { label: 'Cycle both ways', icon: 'repeat', onClick: () => setCycles({ pre: 'cycle', post: 'cycle' }) }, { label: 'Hold both ways (no cycles)', onClick: () => setCycles({ pre: 'constant', post: 'constant' }) }, '-',
    { label: 'Fix rotation flips', icon: 'rotate-3d', hint: 'Rotation keys turn the short way round', onClick: fixFlips },
    { label: 'Bake to a key every frame', icon: 'stairs', hint: 'Follows the curve, cycles included', onClick: bake },
    { label: 'Simplify (remove keys the curves do not need)', icon: 'scissors', onClick: simplify }];
  function openContext(e, x, y) {
    const hit = keyAt(x, y); if (hit && !gsel.has(pid(hit.cv, hit.k))) { gsel.clear(); gsel.add(pid(hit.cv, hit.k)); pushSel(); request(); }
    const c = !hit && curveAt(x, y); const n = selectedKeys().length;
    contextMenu(e, [...(n ? [{ header: n === 1 ? '1 key' : `${n} keys` }, { label: 'Tangents', icon: 'spline', submenu: tanItems, subWidth: 270 }, { label: 'Break tangents', icon: 'unlink', onClick: () => breakTangents(true) }, { label: 'Unify tangents', icon: 'link', onClick: () => breakTangents(false) }, { label: 'Motion to the next key', submenu: Object.entries(A.EASINGS).map(([k, d]) => ({ label: d.label, hint: d.desc, onClick: () => setEase(k) })), subWidth: 240 }, '-'] : []),
      ...(c ? [{ label: `Add a key on ${c.cv.name}`, icon: 'diamond', onClick: () => insertKey(c.cv, c.t, e) }] : []),
      { label: 'Before the first key', icon: 'chevrons-left', submenu: () => cycleItems('pre'), subWidth: 280 }, { label: 'After the last key', icon: 'chevrons-right', submenu: () => cycleItems('post'), subWidth: 280 }, '-',
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !n, onClick: copyKeys }, { label: 'Paste at the playhead', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !tl()?.hasClip, onClick: pasteKeys }, { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', disabled: !n, onClick: deleteKeys }, '-',
      { label: 'Frame every curve', icon: 'maximize-2', shortcut: 'A', onClick: frameAll }, { label: 'Frame the selected keys', icon: 'focus', shortcut: 'F', onClick: frameSel }]);
  }
  function setPref(k, v) { P[k] = v; save(); norms.clear(); if (k === 'showAll') { paintList(); frameAll(); } else if (k === 'normalize') frameAll(); paintTools(); request(); }
  function showEvery() { solo = null; hidden.clear(); paintList(); request(); }

  /* ---------- Bars and the curve list ---------- */
  const menuBtn = (label, items) => { const b = h('button', { type: 'button' }, label); b.addEventListener('click', () => dropdown(b, items(), { minWidth: 250 })); return b; };
  const menus = h('div.crv-menus', menuBtn('Edit', editMenu), menuBtn('View', viewMenu), menuBtn('Keys', keysMenu), menuBtn('Curves', curvesMenu));
  const tanBtns = ['auto', 'spline', 'flat', 'linear', 'step'].map((k) => { const b = button({ label: A.TANGENTS[k].label, title: `${A.TANGENTS[k].label} tangents: ${A.TANGENTS[k].desc.toLowerCase()}`, size: 'sm', variant: 'ghost', onClick: () => setTangents(k) }); b._t = k; return b; });
  const frameIn = num({ value: 0, step: 1, width: 64, title: 'Frame of the selected key', onChange: (v) => setField('frame', v) });
  const valIn = num({ value: 0, step: 0.1, width: 78, title: 'Value of the selected keys', onChange: (v) => setField('value', v) });
  const normBtn = iconBtn('move-vertical', 'Normalize: fit every curve to −1…1 to compare their shapes', () => setPref('normalize', !P.normalize), { size: 'sm' });
  const tools = h('div.crv-tools', ...tanBtns, h('span.crv-sep'),
    iconBtn('unlink', 'Break tangents: each side of the key moves on its own', () => breakTangents(true), { size: 'sm' }), iconBtn('link', 'Unify tangents', () => breakTangents(false), { size: 'sm' }), h('span.crv-sep'),
    button({ icon: 'repeat', label: 'Cycles', title: 'What the curves do before their first key and after their last', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, [{ header: 'Before the first key' }, ...cycleItems('pre'), '-', { header: 'After the last key' }, ...cycleItems('post')], { minWidth: 280 }) }),
    h('span.grow'), h('span.lbl', 'Frame'), frameIn, h('span.lbl', 'Value'), valIn, h('span.crv-sep'),
    normBtn, iconBtn('maximize-2', 'Frame every curve (A)', () => frameAll(), { size: 'sm' }), iconBtn('focus', 'Frame the selected keys (F)', () => frameSel(), { size: 'sm' }));
  const bar = h('div.crv-bar', menus, tools);
  function paintTools() {
    const sk = selectedKeys(); const now = sk.length && sk.every((s) => A.tangentOf(s.k) === A.tangentOf(sk[0].k)) ? A.tangentOf(sk[0].k) : null;
    for (const b of tanBtns) b.classList.toggle('active', now === b._t);
    normBtn.classList.toggle('active', P.normalize);
    frameIn.disabled = sk.length !== 1; valIn.disabled = !gsel.size;
    if (document.activeElement !== frameIn) frameIn.value = sk.length === 1 ? +(sk[0].k.t * fps()).toFixed(2) : '';
    if (document.activeElement !== valIn) { const vals = [...gsel].map((p) => { const [id, ch, c, t] = p.split('|'); const k = E.rec(id)?.keys?.[ch]?.find((x) => Math.abs(x.t - +t) < 1e-3); return !k ? null : A.CHANNELS[ch].type === 'bool' ? (k.v ? 1 : 0) : Array.isArray(k.v) ? k.v[+c] : k.v; }).filter((v) => v != null); valIn.value = vals.length && vals.every((v) => Math.abs(v - vals[0]) < 1e-9) ? +(+vals[0]).toFixed(4) : ''; }
  }
  function setField(which, v) {
    if (which === 'frame') { const sk = selectedKeys(); if (sk.length !== 1) return; const s = sk[0], t = Math.max(0, r4(v / fps())); E.edit('Move key', () => { const list = s.rec.keys[s.ch]; const other = list.find((k) => k !== s.k && Math.abs(k.t - t) < 1e-3); if (other) list.splice(list.indexOf(other), 1); s.k.t = t; list.sort((a, b) => a.t - b.t); tl()?.fitLength?.(true); }, { soft: true }); gsel.clear(); for (const c of s.comps) gsel.add(`${s.id}|${s.ch}|${c}|${tk(t)}`); pushSel(); return; }
    const pts = [...gsel].map((p) => p.split('|')); if (!pts.length) return;
    E.edit('Change key values', () => { for (const [id, ch, c, t] of pts) { const k = E.rec(id)?.keys?.[ch]?.find((x) => Math.abs(x.t - +t) < 1e-3); if (!k) continue; const type = A.CHANNELS[ch].type; if (type === 'bool') k.v = v >= 0.5; else if (Array.isArray(k.v)) { const nv = k.v.slice(); nv[+c] = r4(v); k.v = nv; } else k.v = r4(v); } }, { soft: true });
  }
  const list = h('div.crv-list', { style: { width: P.listW + 'px' } });
  const split = h('div.crv-split', { title: 'Drag to resize the list' });
  split.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const x0 = e.clientX, w0 = list.getBoundingClientRect().width; split.setPointerCapture(e.pointerId);
    const mv = (ev) => { P.listW = clamp(Math.round(w0 + ev.clientX - x0), 110, 360); list.style.width = P.listW + 'px'; };
    const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); save(); };
    split.addEventListener('pointermove', mv); split.addEventListener('pointerup', up);
  });
  function paintList() {
    const all = allCurves(); const byObj = new Map();
    for (const cv of all) { if (!byObj.has(cv.id)) byObj.set(cv.id, { rec: cv.rec, chans: new Map() }); const o = byObj.get(cv.id); if (!o.chans.has(cv.ch)) o.chans.set(cv.ch, []); o.chans.get(cv.ch).push(cv); }
    const rows = [];
    for (const { rec, chans } of byObj.values()) {
      const ids = [...chans.values()].flat().map((c) => c.cid);
      rows.push(h('div.crv-obj', { title: 'Click: show only this object’s curves', onclick: () => { solo = new Set(ids); paintList(); frameAll(); } }, icon('box', 12), rec.name || 'Object'));
      for (const [ch, cvs] of chans) {
        const cids = cvs.map((c) => c.cid); const isSolo = solo && cids.every((c) => solo.has(c)) && solo.size === cids.length; const inf = A.infOf(rec, ch);
        const name = h('span.crv-name' + (isSolo ? '.solo' : ''), { title: 'Click: show only this. Ctrl or Shift + click: show it too. Double-click: frame it.' }, A.CHANNELS[ch].label);
        name.addEventListener('click', (e) => { if (e.shiftKey || mod(e)) { solo ||= new Set(all.filter((c) => shown(c.cid)).map((c) => c.cid)); for (const c of cids) solo.add(c); } else solo = new Set(cids); paintList(); request(); });
        name.addEventListener('dblclick', () => { solo = new Set(cids); paintList(); derive(); frameCurves(curves, false); });
        const cyc = inf.pre !== 'constant' || inf.post !== 'constant' ? h('span.crv-cyc', { title: `Before: ${A.INFINITY[inf.pre].label} · After: ${A.INFINITY[inf.post].label}` }, '↻') : null;
        const chips = cvs.map((cv) => { const b = h('button.crv-chip' + (shown(cv.cid) ? '.on' : ''), { type: 'button', style: { '--c': cv.color }, title: (shown(cv.cid) ? 'Hide ' : 'Show ') + cv.name }, cv.dims === 3 ? 'XYZ'[cv.c] : '•'); b.addEventListener('click', () => { if (solo) { if (solo.has(cv.cid)) solo.delete(cv.cid); else solo.add(cv.cid); if (!solo.size) solo = null; } else if (hidden.has(cv.cid)) hidden.delete(cv.cid); else hidden.add(cv.cid); paintList(); request(); }); return b; });
        rows.push(h('div.crv-ch', name, cyc, ...chips));
      }
    }
    if (!rows.length) rows.push(h('div.crv-none', P.showAll ? 'Nothing in the scene has keys yet.' : 'Select an animated object to see its curves here.'));
    else if (solo || hidden.size) rows.push(h('div.crv-listfoot', button({ icon: 'eye', label: 'Show every curve', size: 'sm', variant: 'ghost', onClick: showEvery })));
    list.replaceChildren(...rows);
    if (win) win._what.textContent = byObj.size === 1 ? [...byObj.values()][0].rec.name || '' : byObj.size ? `${byObj.size} objects` : '';
  }
  const root = h('div.crv', bar, h('div.crv-main', list, split, stage));

  /* ---------- Staying in step ---------- */
  E.watchTime?.(() => { if (mounted) request(); });
  bus.on('scene:changed', () => {
    if (!mounted || drag) return; norms.clear();
    for (const p of [...gsel]) { const [id, ch, , t] = p.split('|'); if (!E.rec(id)?.keys?.[ch]?.some((k) => Math.abs(k.t - +t) < 1e-3)) gsel.delete(p); } // keys that are gone
    paintList(); paintTools(); request();
  });
  let offSel = null;
  const poll = (token) => {
    if (!mounted || token !== pollToken) return;
    const ids = P.showAll ? 'all:' + (E.doc?.objects || []).filter((r) => A.hasKeys(r)).length : E.selIds().join(',');
    if (ids !== lastIds) { const first = lastIds == null; lastIds = ids; solo = null; hidden.clear(); norms.clear(); paintList(); pullSel(); if (P.autoFrame || first || !fitted) frameAll(); paintTools(); request(); }
    setTimeout(() => poll(token), 250);
  };
  function mount(container) {
    const moved = host !== container; host = container; container.append(root); mounted = true; colors = null;
    offSel?.(); offSel = tl()?.watchSel?.(pullSel) || null; lastIds = null; poll(++pollToken);
    if (moved) fitted = false;
    requestAnimationFrame(() => { measure(); paintList(); pullSel(); if (!fitted && W && H) frameAll(); request(); paintTools(); });
  }
  function unmount() { mounted = false; root.remove(); offSel?.(); offSel = null; host = null; cancelAnimationFrame(raf); raf = 0; }

  /* ---------- Floating window ---------- */
  function buildWin() {
    const what = h('span.crv-what');
    const head = h('div.crv-head', icon('spline', 15), h('b', 'Graph editor'), what, h('span.grow'), iconBtn('x', 'Close the graph editor', () => close(), { size: 'sm' }));
    const grip = h('div.crv-resize', { title: 'Drag to resize' });
    win = h('div.crv-win', { hidden: true }, head, grip); win._what = what; win._grip = grip;
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return; e.preventDefault();
      const hostR = E.el.getBoundingClientRect(); const r = win.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mv = (ev) => { win.style.left = clamp(ev.clientX - hostR.left - dx, -r.width + 120, hostR.width - 120) + 'px'; win.style.top = clamp(ev.clientY - hostR.top - dy, 0, hostR.height - 40) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const r = win.getBoundingClientRect(); const sx0 = e.clientX, sy0 = e.clientY;
      const mv = (ev) => { win.style.width = Math.max(520, r.width + ev.clientX - sx0) + 'px'; win.style.height = Math.max(300, r.height + ev.clientY - sy0) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative';
    E.el.append(win);
  }
  function remember() { const r = win.getBoundingClientRect(), hr = E.el.getBoundingClientRect(); P.win = { x: Math.round(r.left - hr.left), y: Math.round(r.top - hr.top), w: Math.round(r.width), h: Math.round(r.height) }; save(); }
  function place() {
    const hr = E.el.getBoundingClientRect(); const w = Math.min(P.win.w, hr.width - 24), hh = Math.min(P.win.h, hr.height - 24);
    const x = P.win.x != null ? clamp(P.win.x, 0, Math.max(0, hr.width - 160)) : Math.max(12, (hr.width - w) / 2), y = P.win.y != null ? clamp(P.win.y, 0, Math.max(0, hr.height - 80)) : Math.max(12, hr.height - hh - 230);
    Object.assign(win.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
  }
  /** Open as a floating window (or bring it to the front). */
  function open() {
    if (host && host !== win) { stage.focus({ preventScroll: true }); return; } // already shown in a view
    if (!win) buildWin();
    if (!win.isConnected) { if (host === win) unmount(); win.hidden = true; if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative'; E.el.append(win); }
    if (win.hidden) { win.hidden = false; place(); mount(win); win.append(win._grip); }
    stage.focus({ preventScroll: true });
  }
  function close() { if (win && !win.hidden) { win.hidden = true; if (host === win) unmount(); } }

  return {
    el: root, open, close, toggle: () => (win && !win.hidden ? close() : open()), get isOpen() { return mounted; },
    mount(container) { if (win && !win.hidden) close(); mount(container); }, unmount,
    refresh: () => { norms.clear(); paintList(); paintTools(); request(); },
    frameAll, frameSel, setTangents, breakTangents, setCycles, deleteKeys, fixFlips, bake, simplify, selectAll,
    /** For tests and the AI: the curves shown, the selected key points and where things are on screen. */
    get curves() { return derive().map((cv) => ({ id: cv.id, ch: cv.ch, c: cv.c, name: cv.name, keys: cv.list.length })); },
    get selection() { return [...gsel]; }, select(points) { selectPoints(points, 'set'); },
    get view() { return { ...view }; }, toScreen: (t, v) => ({ x: tx(t), y: vy(v) }), get size() { return { W, H, GUT, RUL }; },
    /** Where key i's handles are on screen (stage pixels), for tests: { kx, ky, in, out }. */
    handles(id, ch, c, i) { const cv = derive().find((x) => x.id === id && x.ch === ch && x.c === c); return cv && cv.list[i] ? handlesOf(cv, i) : null; },
    get prefs() { return { ...P }; }, setPref,
  };
}
