// UV editor: see and arrange where a picture goes on a shape (its texture layout, or "UVs"). The square is the picture;
// every face of the shape has a place in it. Points, edges, faces or whole pieces are selected and moved, turned and
// scaled; the menus project, unfold, cut, sew and pack the layout. In Edit mode it follows the 3D selection (and the
// 3D view follows it); otherwise it works on the selected shape as a whole. It sits in a Studio view or floats.
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, segmented, toast, num, contextMenu, ask } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import * as M from './mesh.js';
import * as UV from './uv.js';
import { baseMesh, meshGeometry, materialMaps } from './build.js';
import { uvTestCanvas } from './viewport.js';

const CSS = `
.uve { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg-1); color: var(--text); font-size: 12px; }
.uve-bar { flex: none; display: flex; flex-direction: column; border-bottom: 1px solid var(--line); }
.uve-menus { display: flex; align-items: center; gap: 1px; padding: 2px 4px; border-bottom: 1px solid var(--line); overflow: hidden; }
.uve-menus button { flex: none; border: 0; background: transparent; color: var(--text-2); padding: 3px 8px; border-radius: 5px; font-size: 12px; white-space: nowrap; }
.uve-menus button:hover { background: var(--bg-3); color: var(--text); }
.uve-tools { display: flex; align-items: center; gap: 4px; padding: 3px 6px; flex-wrap: wrap; }
.uve-tools .grow, .uve-foot .grow { flex: 1; min-width: 4px; }
.uve-tools .segmented button { padding: 3px 7px; }
.uve-stage { position: relative; flex: 1; min-height: 120px; overflow: hidden; outline: none; touch-action: none; }
.uve-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.uve-stage:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }
.uve-empty[hidden], .uve-key[hidden] { display: none; }
.uve-empty { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; color: var(--text-3); padding: 24px; pointer-events: none; line-height: 1.5; }
.uve-hud { position: absolute; left: 8px; top: 6px; font: 11px/1.5 var(--mono); color: #dfe3ea; text-shadow: 0 1px 2px #000; pointer-events: none; white-space: pre; }
.uve-key { position: absolute; right: 8px; bottom: 6px; font-size: 11px; color: #dfe3ea; text-shadow: 0 1px 2px #000; pointer-events: none; display: flex; gap: 10px; }
.uve-key i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
.uve-foot { flex: none; display: flex; align-items: center; gap: 5px; padding: 4px 8px; border-top: 1px solid var(--line); flex-wrap: wrap; color: var(--text-2); }
.uve-foot .lbl { color: var(--text-3); }
.uve-foot input.num { height: 24px; }
.uve-sep { width: 1px; height: 16px; background: var(--line); margin: 0 3px; }
.uve-win { position: absolute; z-index: 59; display: flex; flex-direction: column; background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; min-width: 440px; min-height: 360px; }
.uve-win[hidden] { display: none; }
.uve-win > .uve { flex: 1; }
.uve-head { display: flex; align-items: center; gap: 8px; padding: 5px 6px 5px 12px; cursor: move; user-select: none; border-bottom: 1px solid var(--line); background: var(--bg-2); }
.uve-head b { font-size: 13px; font-weight: 600; }
.uve-head .uve-what { color: var(--text-3); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.uve-head .grow { flex: 1; }
.uve-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; }
`;

const DEFAULTS = { mode: 'face', tool: 'select', bg: 'checker', stretch: false, grid: true, onlySel: false, size: 1024, padding: 4, rotate: true, angle: 66, win: { x: null, y: null, w: 600, h: 560 } };
const MODES = [{ value: 'point', icon: 'dot', title: 'UV points (1)' }, { value: 'edge', icon: 'minus', title: 'Edges (2)' }, { value: 'face', icon: 'square', title: 'Faces (3)' }, { value: 'shell', icon: 'shapes', title: 'Whole pieces (4)' }];
const TOOLS = [{ value: 'select', icon: 'mouse-pointer-2', title: 'Select (Q): click or drag a box; drag a selected part to move it' }, { value: 'move', icon: 'move', title: 'Move (W): drag anywhere' }, { value: 'rotate', icon: 'rotate-cw', title: 'Turn (E): drag around the middle; Ctrl snaps to 15°' }, { value: 'scale', icon: 'scaling', title: 'Scale (R): drag away from the middle; Shift scales across and up separately' }];
const SEL = '#ffa03a', SEL_FILL = 'rgba(255,160,58,.34)', HOVER = '#ffffff';
const PIECE_FILL = 'rgba(96,150,255,.10)', EDGE = 'rgba(214,222,235,.55)', BORDER = '#eef2f8';
const lerpC = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));
const NEUTRAL = [120, 132, 152], STRETCH = [235, 72, 72], SQUEEZE = [64, 128, 255];

/**
 * The UV editor of a scene editor E. settings: the app's settings store (get/set) for the editor's choices.
 * Returns { el, open() (floating), close(), mount(container) (in a view), unmount(), refresh() }.
 */
export function createUVEditor(E, { settings } = {}) {
  injectCSS('uv-editor', CSS);
  const KEY = '3d.uvEditor';
  const P = (() => { let s = {}; try { s = settings?.get?.(KEY, {}) || JSON.parse(localStorage.getItem('enterprise.' + KEY) || '{}'); } catch { s = {}; } return { ...DEFAULTS, ...s, win: { ...DEFAULTS.win, ...(s.win || {}) } }; })();
  const save = () => { const s = { ...P }; try { if (settings?.set) settings.set(KEY, s); else localStorage.setItem('enterprise.' + KEY, JSON.stringify(s)); } catch { /* not saved */ } };

  let view = { k: 300, ox: 40, oy: 340, fitted: false }; // px per UV unit; screen = (ox + u·k, oy − v·k)
  let W = 0, H = 0, dpr = 1, raf = 0, mounted = false, host = null, win = null;
  let sel = { pts: new Set(), faces: new Set(), edges: new Set() }; // edges: "face:side" (side k runs from corner k to k + 1)
  let cache = { key: '', mesh: null };
  let ver = 0, D = { ver: -1 }; // D: data worked out from the shown mesh (borders, pieces, stretch)
  let drag = null, hover = null, pushing = false, applying = false, liveAt = 0, liveTimer = 0, pollToken = 0, hoverRaf = 0, hoverAt = null;
  let tex = { id: '', img: null };
  const warned = new Set();

  /* ---------- What it shows ---------- */
  function target() {
    const em = E.editMode;
    if (em?.active) { const r = E.rec(em.id); return r && em.mesh ? { r, mesh: em.mesh, edit: true } : null; }
    const r = E.selected; if (!r || r.type !== 'mesh') return null;
    const g = r.geometry || {}; const key = r.id + '|' + (g.kind === 'mesh' ? 'mesh:' + g.rev : JSON.stringify(g));
    if (cache.key !== key) {
      let m = null; try { m = baseMesh(g); } catch { m = null; }
      if (m?.f?.length) UV.ensureUV(m); else m = null;
      const same = cache.key.split('|')[0] === r.id; cache = { key, mesh: m }; ver++; if (!same) clearSel();
    }
    return cache.mesh ? { r, mesh: cache.mesh, edit: false } : null;
  }
  /** Change the layout: fn(mesh) changes mesh.uv / mesh.fu. live: while dragging (no undo step; one was made when the drag began). */
  function apply(label, fn, { live = false } = {}) {
    const t = target(); if (!t) { toast('Select a shape to change where its texture goes.', { ms: 2400 }); return false; }
    if (t.edit) { const ok = E.editMode.applyUV(label, fn, { noUndo: live, seams: !live }); ver++; request(); return ok; }
    const m = t.mesh;
    try { UV.ensureUV(m); fn?.(m); } catch (e) { console.warn(e); toast('That did not work on this selection.', { kind: 'warn' }); return false; }
    const r = t.r; const was = r.geometry?.kind;
    applying = true; try { E.edit(label, () => { r.geometry = meshGeometry(m, was === 'mesh' ? r.geometry : {}); }, { soft: true, noUndo: live }); } finally { applying = false; }
    cache.key = r.id + '|mesh:' + r.geometry.rev; ver++;
    if (was !== 'mesh' && !warned.has(r.id)) {
      warned.add(r.id);
      toast(was === 'surface' ? 'The surface is now an editable shape so it keeps its texture layout. It no longer follows its curves.' : 'The shape is now an editable mesh so it keeps its texture layout. Scale it to change its size.', { ms: 4200 });
    }
    request(); return true;
  }
  const facesAll = (m) => m.f.map((_, i) => i);
  /** The faces an action works on: the selected ones (in point and edge mode, faces whose corners are all selected), or null for the whole shape. */
  function opFaces(m) {
    if (P.mode === 'face' || P.mode === 'shell') { const s = [...sel.faces].filter((fi) => m.fu?.[fi]); return s.length ? new Set(s) : null; }
    const pts = selPoints(m); if (!pts.size) return null; const out = new Set();
    m.fu.forEach((fu, fi) => { if (fu && fu.every((j) => pts.has(j))) out.add(fi); }); return out.size ? out : null;
  }
  /** The UV points the selection covers. */
  function selPoints(m) {
    const out = new Set(); if (!m?.fu) return out;
    if (P.mode === 'point') { for (const j of sel.pts) if (j < m.uv.length) out.add(j); }
    else if (P.mode === 'edge') { for (const e of sel.edges) { const [fi, k] = e.split(':').map(Number); const fu = m.fu[fi]; if (fu && k < fu.length) { out.add(fu[k]); out.add(fu[(k + 1) % fu.length]); } } }
    else for (const fi of sel.faces) { const fu = m.fu[fi]; if (fu) for (const j of fu) out.add(j); }
    return out;
  }
  const hasSel = () => sel.pts.size + sel.faces.size + sel.edges.size > 0;
  function clearSel() { sel = { pts: new Set(), faces: new Set(), edges: new Set() }; }

  /* ---------- Worked out from the mesh ---------- */
  function derive(m) {
    if (D.ver === ver && D.mesh === m && D.stretchOn === P.stretch) return D;
    const nU = m.uv.length; const vertOf = UV.uvVertexOf(m);
    const seen = new Map(); const edges = []; // unique UV edges: { fi, k, a, b, n }
    m.f.forEach((f, fi) => { const fu = m.fu[fi]; if (!fu) return; for (let k = 0; k < fu.length; k++) { const a = fu[k], b = fu[(k + 1) % fu.length]; const key = a < b ? a * nU + b : b * nU + a; const e = seen.get(key); if (e) e.n++; else { const x = { fi, k, a, b, n: 1 }; seen.set(key, x); edges.push(x); } } });
    const pieces = UV.shells(m); const shellOf = new Int32Array(m.f.length).fill(-1); pieces.forEach((fs, si) => { for (const fi of fs) shellOf[fi] = si; });
    let stretch = null; if (P.stretch) { try { stretch = UV.distortion(m); } catch { stretch = null; } }
    D = { ver, mesh: m, stretchOn: P.stretch, vertOf, edges, pieces, shellOf, stretch };
    return D;
  }
  /** Faces shown (in Edit mode, optionally only those selected in 3D). */
  function shownFaces(m) {
    if (P.onlySel && E.editMode?.active) { const s = E.editMode.selection; const fs = s.mode === 'face' ? s.faces : M.convertSelection(m, s, 'face').faces; if (fs.size) return [...fs].filter((fi) => m.fu[fi]); }
    return facesAll(m).filter((fi) => m.fu[fi]);
  }

  /* ---------- In step with the 3D selection (Edit mode) ---------- */
  function push(m) {
    const em = E.editMode; if (!em?.active || !m) return;
    pushing = true;
    try {
      if (P.mode === 'point') { const vs = new Set(); const vo = derive(m).vertOf; for (const j of sel.pts) if (vo[j] >= 0) vs.add(vo[j]); em.setSelection('vert', [...vs]); }
      else if (P.mode === 'edge') { const ks = new Set(); for (const e of sel.edges) { const [fi, k] = e.split(':').map(Number); const f = m.f[fi]; if (f) ks.add(M.ekey(f[k], f[(k + 1) % f.length])); } em.setSelection('edge', [...ks]); }
      else em.setSelection('face', [...sel.faces]);
    } finally { pushing = false; }
  }
  function pull() {
    const em = E.editMode; const t = target(); if (!em?.active || !t) return; const m = t.mesh; if (!m.fu) return;
    const s = em.selection; clearSel();
    if (s.mode === 'vert') { P.mode = 'point'; m.f.forEach((f, fi) => { const fu = m.fu[fi]; if (fu) f.forEach((v, k) => { if (s.verts.has(v)) sel.pts.add(fu[k]); }); }); }
    else if (s.mode === 'edge') { P.mode = 'edge'; m.f.forEach((f, fi) => { if (m.fu[fi]) for (let k = 0; k < f.length; k++) if (s.edges.has(M.ekey(f[k], f[(k + 1) % f.length]))) sel.edges.add(fi + ':' + k); }); }
    else { if (P.mode !== 'shell') P.mode = 'face'; sel.faces = new Set([...s.faces].filter((fi) => m.fu[fi])); }
    paintBar(); request();
  }
  function changed() { const t = target(); if (t?.edit) push(t.mesh); paintFoot(); request(); }
  function setMode(mode) {
    if (P.mode === mode) return; const t = target(); const m = t?.mesh;
    if (m?.fu) { // keep what is selected, in the new terms
      const pts = selPoints(m); const faces = new Set(); const vo = derive(m).vertOf;
      if (mode === 'face' || mode === 'shell') { m.fu.forEach((fu, fi) => { if (fu && fu.every((j) => pts.has(j))) faces.add(fi); }); if (P.mode === 'face' || P.mode === 'shell') for (const fi of sel.faces) faces.add(fi); }
      clearSel(); P.mode = mode;
      if (mode === 'point') sel.pts = pts;
      else if (mode === 'edge') m.fu.forEach((fu, fi) => { if (fu) for (let k = 0; k < fu.length; k++) if (pts.has(fu[k]) && pts.has(fu[(k + 1) % fu.length])) sel.edges.add(fi + ':' + k); });
      else { sel.faces = faces; if (mode === 'shell') growToPieces(m); }
      void vo;
    } else P.mode = mode;
    save(); paintBar(); changed();
  }
  function growToPieces(m) { const d = derive(m); const want = new Set([...sel.faces].map((fi) => d.shellOf[fi])); sel.faces = new Set(); m.f.forEach((_, fi) => { if (want.has(d.shellOf[fi])) sel.faces.add(fi); }); }

  /* ---------- The canvas ---------- */
  const cv = h('canvas');
  const empty = h('div.uve-empty');
  const hud = h('div.uve-hud');
  const keyEl = h('div.uve-key', { hidden: true }, h('span', h('i', { style: { background: 'rgb(64,128,255)' } }), 'Squeezed'), h('span', h('i', { style: { background: 'rgb(235,72,72)' } }), 'Stretched'), h('span', h('i', { style: { background: '#d04fd0' } }), 'Mirrored'));
  const stage = h('div.uve-stage', { tabIndex: 0, dataset: { help: 'UV editor: the square is the picture. Click or drag a box to select; drag what is selected to move it. W moves, E turns, R scales. Alt+drag or the middle button pans; the wheel zooms. F frames the selection, A everything.' } }, cv, empty, hud, keyEl);
  const toS = (u, v) => [view.ox + u * view.k, view.oy - v * view.k];
  const toUV = (x, y) => [(x - view.ox) / view.k, (view.oy - y) / view.k];
  const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function request() { if (!raf && mounted) raf = requestAnimationFrame(draw); }
  function measure() { const r = stage.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); W = Math.round(r.width); H = Math.round(r.height); cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr); }
  new ResizeObserver(() => { measure(); if (!view.fitted && W && H) frameAll(); request(); }).observe(stage);

  function frameBox(b) {
    if (!W || !H) return; const pad = 30; const w = Math.max(b.x1 - b.x0, 1e-3), hh = Math.max(b.y1 - b.y0, 1e-3);
    view.k = clamp(Math.min((W - pad * 2) / w, (H - pad * 2) / hh), 2, 1e6); view.ox = W / 2 - ((b.x0 + b.x1) / 2) * view.k; view.oy = H / 2 + ((b.y0 + b.y1) / 2) * view.k; view.fitted = true; request();
  }
  const frameSquare = () => frameBox({ x0: 0, y0: 0, x1: 1, y1: 1 });
  function frameAll() { const t = target(); if (!t?.mesh.uv?.length) return frameSquare(); const b = UV.boundsOf(t.mesh, new Set(t.mesh.fu.flat().filter((j) => j != null))); frameBox({ x0: Math.min(0, b.x0), y0: Math.min(0, b.y0), x1: Math.max(1, b.x1), y1: Math.max(1, b.y1) }); }
  function frameSel() { const t = target(); const pts = t ? selPoints(t.mesh) : new Set(); if (!pts.size) return frameAll(); const b = UV.boundsOf(t.mesh, pts); const m = Math.max(b.w, b.h) * 0.08 + 1e-3; frameBox({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m }); }

  function loadTexture(r) {
    const id = r ? materialMaps(r.material || {}).color || '' : '';
    if (id === tex.id) return; tex = { id, img: null }; if (!id) return;
    Promise.resolve(E.vp?.opts?.getAssetURL?.(id)).then((url) => { if (!url || tex.id !== id) return; const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => { if (tex.id === id) { tex.img = img; request(); } }; img.src = url; }).catch(() => {});
  }

  function draw() {
    raf = 0; if (!mounted || !W || !H) return;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#15171c'; g.fillRect(0, 0, W, H);
    const t = target(); loadTexture(t?.r);
    // the picture: the texture or the test grid in the 0-1 square, fainter repeats around it (UVs outside the square repeat the picture)
    const [sx, sy] = toS(0, 1); const sk = view.k; const pic = P.bg === 'texture' && tex.img ? tex.img : P.bg !== 'none' ? uvTestCanvas() : null;
    if (pic) {
      g.imageSmoothingQuality = 'high';
      g.globalAlpha = 0.16; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if (i || j) g.drawImage(pic, sx + i * sk, sy + j * sk, sk, sk);
      g.globalAlpha = pic === tex.img ? 0.92 : 0.62; g.drawImage(pic, sx, sy, sk, sk); g.globalAlpha = 1;
    } else { g.fillStyle = '#1f232b'; g.fillRect(sx, sy, sk, sk); }
    if (P.grid) {
      g.lineWidth = 1; const step = sk > 1600 ? 1 / 64 : sk > 700 ? 1 / 16 : sk > 250 ? 1 / 8 : 1 / 4;
      const [u0, v1] = toUV(0, 0), [u1, v0] = toUV(W, H);
      g.strokeStyle = 'rgba(255,255,255,.07)'; g.beginPath();
      for (let u = Math.floor(u0 / step) * step; u <= u1; u += step) { const x = Math.round(toS(u, 0)[0]) + 0.5; g.moveTo(x, 0); g.lineTo(x, H); }
      for (let v = Math.floor(v0 / step) * step; v <= v1; v += step) { const y = Math.round(toS(0, v)[1]) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.beginPath(); // whole squares
      for (let u = Math.floor(u0); u <= u1; u++) { const x = Math.round(toS(u, 0)[0]) + 0.5; g.moveTo(x, 0); g.lineTo(x, H); }
      for (let v = Math.floor(v0); v <= v1; v++) { const y = Math.round(toS(0, v)[1]) + 0.5; g.moveTo(0, y); g.lineTo(W, y); }
      g.stroke();
    }
    g.strokeStyle = 'rgba(240,244,250,.75)'; g.lineWidth = 1.5; g.strokeRect(Math.round(sx) + 0.5, Math.round(sy) + 0.5, Math.round(sk), Math.round(sk));
    keyEl.hidden = !(t && P.stretch);
    if (win && host === win) win._what.textContent = t ? t.r.name : '';
    if (!t) { empty.hidden = false; empty.textContent = E.selected ? 'This kind of object has no texture layout. Select a shape.' : 'Select a shape to see where its texture goes.'; hud.textContent = ''; return; }
    empty.hidden = true;
    const m = t.mesh; const d = derive(m); const shown = shownFaces(m); const U = m.uv;
    const poly = (path, fi) => { const fu = m.fu[fi]; const [x0, y0] = toS(...U[fu[0]]); path.moveTo(x0, y0); for (let k = 1; k < fu.length; k++) { const [x, y] = toS(...U[fu[k]]); path.lineTo(x, y); } path.closePath(); };
    // faces
    if (d.stretch) {
      const buckets = new Map(); const mirrored = new Path2D();
      for (const fi of shown) { if (UV.uvArea(m, fi) < 0) { poly(mirrored, fi); continue; } const x = d.stretch[fi] || 0; const q = Math.round(clamp(x, -1, 1) * 8); let p = buckets.get(q); if (!p) buckets.set(q, (p = new Path2D())); poly(p, fi); }
      for (const [q, p] of buckets) { const c = lerpC(NEUTRAL, q > 0 ? STRETCH : SQUEEZE, Math.abs(q) / 8); g.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${0.3 + (Math.abs(q) / 8) * 0.45})`; g.fill(p); }
      g.fillStyle = 'rgba(208,79,208,.7)'; g.fill(mirrored);
    } else { const p = new Path2D(); for (const fi of shown) poly(p, fi); g.fillStyle = PIECE_FILL; g.fill(p); }
    const selFaces = P.mode === 'face' || P.mode === 'shell' ? [...sel.faces].filter((fi) => m.fu[fi]) : [];
    if (selFaces.length) { const p = new Path2D(); for (const fi of selFaces) poly(p, fi); g.fillStyle = SEL_FILL; g.fill(p); }
    // edges: inner ones thin, the outline of each piece bright
    const shownSet = shown.length === m.f.length ? null : new Set(shown);
    const inner = new Path2D(), border = new Path2D();
    for (const e of d.edges) { if (shownSet && !shownSet.has(e.fi)) continue; const [x0, y0] = toS(...U[e.a]), [x1, y1] = toS(...U[e.b]); const p = e.n === 1 ? border : inner; p.moveTo(x0, y0); p.lineTo(x1, y1); }
    g.lineJoin = 'round'; g.strokeStyle = EDGE; g.lineWidth = 1; g.stroke(inner); g.strokeStyle = BORDER; g.lineWidth = 1.6; g.stroke(border);
    if (P.mode === 'edge' && sel.edges.size) { const p = new Path2D(); for (const e of sel.edges) { const [fi, k] = e.split(':').map(Number); const fu = m.fu[fi]; if (!fu) continue; const [x0, y0] = toS(...U[fu[k]]), [x1, y1] = toS(...U[fu[(k + 1) % fu.length]]); p.moveTo(x0, y0); p.lineTo(x1, y1); } g.strokeStyle = SEL; g.lineWidth = 3; g.stroke(p); }
    if (P.mode === 'point') {
      const pts = new Set(); for (const fi of shown) for (const j of m.fu[fi]) pts.add(j);
      g.fillStyle = '#d5dbe5'; for (const j of pts) { if (sel.pts.has(j)) continue; const [x, y] = toS(...U[j]); g.fillRect(x - 2, y - 2, 4, 4); }
      g.fillStyle = SEL; for (const j of sel.pts) { if (!U[j]) continue; const [x, y] = toS(...U[j]); g.fillRect(x - 3.5, y - 3.5, 7, 7); }
    }
    // what the pointer is over
    if (hover && !drag) {
      g.strokeStyle = HOVER; g.lineWidth = 2;
      if (hover.pt != null && U[hover.pt]) { const [x, y] = toS(...U[hover.pt]); g.strokeRect(x - 5, y - 5, 10, 10); }
      else if (hover.edge) { const [fi, k] = hover.edge.split(':').map(Number); const fu = m.fu[fi]; if (fu) { const [x0, y0] = toS(...U[fu[k]]), [x1, y1] = toS(...U[fu[(k + 1) % fu.length]]); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); } }
      else if (hover.face != null && m.fu[hover.face]) { const p = new Path2D(); if (P.mode === 'shell') for (const fi of d.pieces[d.shellOf[hover.face]] || []) poly(p, fi); else poly(p, hover.face); g.lineWidth = 1.5; g.stroke(p); }
    }
    // the transform handle
    const pts = selPoints(m);
    if (pts.size && P.tool !== 'select') {
      const c = drag?.kind === 'xf' ? drag.pivot : UV.centerOf(m, pts); const [cx, cy] = toS(...c);
      g.strokeStyle = SEL; g.fillStyle = SEL; g.lineWidth = 1.5; g.beginPath();
      if (P.tool === 'rotate') { g.arc(cx, cy, 46, 0, Math.PI * 2); g.stroke(); }
      else if (P.tool === 'scale') { g.strokeRect(cx - 40, cy - 40, 80, 80); for (const [ax, ay] of [[-40, -40], [40, -40], [40, 40], [-40, 40]]) g.fillRect(cx + ax - 4, cy + ay - 4, 8, 8); }
      else { g.moveTo(cx - 44, cy); g.lineTo(cx + 44, cy); g.moveTo(cx, cy - 44); g.lineTo(cx, cy + 44); g.stroke(); g.beginPath(); g.moveTo(cx + 44, cy - 5); g.lineTo(cx + 52, cy); g.lineTo(cx + 44, cy + 5); g.moveTo(cx - 5, cy - 44); g.lineTo(cx, cy - 52); g.lineTo(cx + 5, cy - 44); g.fill(); }
      g.beginPath(); g.arc(cx, cy, 4, 0, Math.PI * 2); g.fill();
    }
    if (drag?.kind === 'box') { const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1); g.fillStyle = 'rgba(255,160,58,.1)'; g.fillRect(x, y, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)); g.strokeStyle = SEL; g.lineWidth = 1; g.setLineDash([4, 3]); g.strokeRect(x + 0.5, y + 0.5, Math.abs(drag.x1 - drag.x0), Math.abs(drag.y1 - drag.y0)); g.setLineDash([]); }
    const nSel = P.mode === 'point' ? sel.pts.size : P.mode === 'edge' ? sel.edges.size : sel.faces.size;
    hud.textContent = `${t.r.name}${t.edit ? ' (editing)' : ''}\n${d.pieces.length} piece${d.pieces.length === 1 ? '' : 's'} · ${m.f.length} faces${nSel ? ` · ${nSel} selected` : ''}`;
  }

  /* ---------- Picking ---------- */
  function hit(m, x, y) {
    const [u, v] = toUV(x, y); const tol = 8 / view.k; const U = m.uv; const shown = shownFaces(m);
    if (P.mode === 'point') {
      let best = -1, bd = tol * tol; const seen = new Set();
      for (const fi of shown) for (const j of m.fu[fi]) { if (seen.has(j)) continue; seen.add(j); const dx = U[j][0] - u, dy = U[j][1] - v; const dd = dx * dx + dy * dy; if (dd <= bd) { bd = dd; best = j; } }
      return best >= 0 ? { pt: best } : null;
    }
    if (P.mode === 'edge') {
      let best = null, bd = tol;
      for (const fi of shown) { const fu = m.fu[fi]; for (let k = 0; k < fu.length; k++) { const a = U[fu[k]], b = U[fu[(k + 1) % fu.length]]; const dd = segDist(u, v, a, b); if (dd < bd) { bd = dd; best = fi + ':' + k; } } }
      return best ? { edge: best } : null;
    }
    for (let i = shown.length - 1; i >= 0; i--) { const fi = shown[i]; if (inPoly(u, v, m.fu[fi].map((j) => U[j]))) return { face: fi }; }
    return null;
  }
  const segDist = (px, py, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy; let t = L > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy) / L : 0; t = clamp(t, 0, 1); return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy); };
  const inPoly = (x, y, Q) => { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) { const [xi, yi] = Q[i], [xj, yj] = Q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  function isSelected(m, hh) {
    if (hh.pt != null) return sel.pts.has(hh.pt);
    if (hh.edge) return sel.edges.has(hh.edge);
    if (hh.face != null) return sel.faces.has(hh.face);
    return false;
  }
  /** Select what was clicked. how: 'set', 'add', 'toggle' or 'remove'. */
  function pick(m, hh, how) {
    if (how === 'set') clearSel();
    const put = (set, x) => { if (how === 'remove') set.delete(x); else if (how === 'toggle' && set.has(x)) set.delete(x); else set.add(x); };
    if (hh?.pt != null) put(sel.pts, hh.pt);
    else if (hh?.edge) put(sel.edges, hh.edge);
    else if (hh?.face != null) {
      if (P.mode === 'shell') { const d = derive(m); const fs = d.pieces[d.shellOf[hh.face]] || []; const on = how === 'toggle' ? !sel.faces.has(hh.face) : how !== 'remove'; for (const fi of fs) on ? sel.faces.add(fi) : sel.faces.delete(fi); }
      else put(sel.faces, hh.face);
    }
    changed();
  }
  function boxSelect(m, x0, y0, x1, y1, how) {
    const [ua, va] = toUV(Math.min(x0, x1), Math.max(y0, y1)), [ub, vb] = toUV(Math.max(x0, x1), Math.min(y0, y1));
    const inside = (p) => p[0] >= ua && p[0] <= ub && p[1] >= va && p[1] <= vb; const U = m.uv; const shown = shownFaces(m);
    if (how === 'set') clearSel(); const on = how !== 'remove';
    const put = (set, x) => (on ? set.add(x) : set.delete(x));
    if (P.mode === 'point') { for (const fi of shown) for (const j of m.fu[fi]) if (inside(U[j])) put(sel.pts, j); }
    else if (P.mode === 'edge') { for (const fi of shown) { const fu = m.fu[fi]; for (let k = 0; k < fu.length; k++) if (inside(U[fu[k]]) && inside(U[fu[(k + 1) % fu.length]])) put(sel.edges, fi + ':' + k); } }
    else {
      const hitF = shown.filter((fi) => { const fu = m.fu[fi]; let cx = 0, cy = 0; for (const j of fu) { cx += U[j][0]; cy += U[j][1]; } return inside([cx / fu.length, cy / fu.length]); });
      if (P.mode === 'shell') { const d = derive(m); const want = new Set(hitF.map((fi) => d.shellOf[fi])); for (const fi of shown) if (want.has(d.shellOf[fi])) put(sel.faces, fi); }
      else for (const fi of hitF) put(sel.faces, fi);
    }
    changed();
  }
  function selectAll() { const t = target(); if (!t) return; const m = t.mesh; clearSel(); if (P.mode === 'point') for (const fu of m.fu) { if (fu) for (const j of fu) sel.pts.add(j); } else if (P.mode === 'edge') m.fu.forEach((fu, fi) => { if (fu) for (let k = 0; k < fu.length; k++) sel.edges.add(fi + ':' + k); }); else m.fu.forEach((fu, fi) => { if (fu) sel.faces.add(fi); }); changed(); }
  function selectNone() { clearSel(); changed(); }
  function invertSel() {
    const t = target(); if (!t) return; const m = t.mesh;
    if (P.mode === 'point') { const all = new Set(); for (const fu of m.fu) if (fu) for (const j of fu) all.add(j); sel.pts = new Set([...all].filter((j) => !sel.pts.has(j))); }
    else if (P.mode === 'edge') { const out = new Set(); m.fu.forEach((fu, fi) => { if (fu) for (let k = 0; k < fu.length; k++) if (!sel.edges.has(fi + ':' + k)) out.add(fi + ':' + k); }); sel.edges = out; }
    else { sel.faces = new Set(facesAll(m).filter((fi) => m.fu[fi] && !sel.faces.has(fi))); }
    changed();
  }
  /** Grow the selection to whole pieces. */
  function selectPieces() { const t = target(); if (!t) return; const m = t.mesh; const pts = selPoints(m); const d = derive(m); const want = new Set(); m.fu.forEach((fu, fi) => { if (fu && fu.some((j) => pts.has(j))) want.add(d.shellOf[fi]); }); setMode('face'); sel.faces = new Set(facesAll(m).filter((fi) => want.has(d.shellOf[fi]))); changed(); }

  /* ---------- Pointer ---------- */
  stage.addEventListener('pointerdown', (e) => {
    stage.focus({ preventScroll: true });
    const [x, y] = local(e);
    if (e.button === 1 || (e.button === 0 && e.altKey && !e.ctrlKey)) { drag = { kind: 'pan', x, y, ox: view.ox, oy: view.oy }; capture(e); return; }
    if (e.button === 2 && e.altKey) { drag = { kind: 'zoom', x, y, k: view.k, at: toUV(x, y), sx: x, sy: y }; capture(e); return; }
    if (e.button !== 0) return;
    const t = target(); if (!t) return; const m = t.mesh; if (!m.fu) return;
    const how = e.shiftKey ? 'toggle' : mod(e) ? 'remove' : 'set';
    const hh = hit(m, x, y);
    if (P.tool !== 'select' && hasSel() && !e.shiftKey && !mod(e)) { startXf(m, x, y, P.tool); capture(e); return; }
    if (hh && !e.shiftKey && !mod(e)) { if (!isSelected(m, hh)) pick(m, hh, 'set'); startXf(m, x, y, 'move'); capture(e); return; }
    if (hh) { pick(m, hh, how); return; }
    drag = { kind: 'box', x0: x, y0: y, x1: x, y1: y, how: e.shiftKey ? 'add' : mod(e) ? 'remove' : 'set' }; capture(e);
  });
  function capture(e) { try { stage.setPointerCapture(e.pointerId); } catch { /* fine */ } }
  stage.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (!drag) { hoverAt = [x, y]; if (!hoverRaf) hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; const t = target(); const nh = t?.mesh.fu && hoverAt ? hit(t.mesh, ...hoverAt) : null; if (JSON.stringify(nh) !== JSON.stringify(hover)) { hover = nh; request(); } }); return; }
    if (drag.kind === 'pan') { view.ox = drag.ox + x - drag.x; view.oy = drag.oy + y - drag.y; request(); return; }
    if (drag.kind === 'zoom') { const k = clamp(drag.k * Math.exp((x - drag.sx - (y - drag.sy)) * 0.006), 2, 1e6); zoomAt(drag.sx, drag.sy, k, drag.at); return; }
    if (drag.kind === 'box') { drag.x1 = x; drag.y1 = y; request(); return; }
    if (drag.kind === 'xf') moveXf(x, y, e);
  });
  const endDrag = (e) => {
    if (!drag) return; const d = drag; drag = null;
    if (d.kind === 'box') { const t = target(); if (t && (Math.abs(d.x1 - d.x0) > 3 || Math.abs(d.y1 - d.y0) > 3)) boxSelect(t.mesh, d.x0, d.y0, d.x1, d.y1, d.how); else if (d.how === 'set' && hasSel()) selectNone(); }
    else if (d.kind === 'xf' && d.moved) { clearTimeout(liveTimer); apply(d.label, null, { live: true }); paintFoot(); }
    void e; request();
  };
  stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
  stage.addEventListener('pointerleave', () => { hoverAt = null; if (hover && !drag) { hover = null; request(); } });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); zoomAt(x, y, clamp(view.k * Math.exp(-e.deltaY * 0.0015), 2, 1e6)); }, { passive: false });
  stage.addEventListener('contextmenu', (e) => { if (e.altKey) { e.preventDefault(); return; } contextMenu(e, quickMenu()); });
  function zoomAt(x, y, k, at = toUV(x, y)) { view.k = k; view.ox = x - at[0] * k; view.oy = y + at[1] * k; view.fitted = true; request(); }

  /* ---------- Moving, turning and scaling ---------- */
  function startXf(m, x, y, tool) {
    const pts = [...selPoints(m)]; if (!pts.length) return;
    const orig = new Map(pts.map((j) => [j, m.uv[j].slice()])); const pivot = UV.centerOf(m, new Set(pts));
    drag = { kind: 'xf', tool, m, pts, orig, pivot, start: toUV(x, y), sx: x, sy: y, moved: false, label: tool === 'rotate' ? 'Turn UVs' : tool === 'scale' ? 'Scale UVs' : 'Move UVs' };
  }
  function moveXf(x, y, e) {
    const d = drag; if (!d.moved && Math.hypot(x - d.sx, y - d.sy) < 3) return;
    if (!d.moved) { d.moved = true; E.checkpoint?.(d.label); }
    const [u, v] = toUV(x, y); const [cx, cy] = d.pivot; const snap = mod(e); const m = d.m;
    let f;
    if (d.tool === 'rotate') {
      let a = Math.atan2(v - cy, u - cx) - Math.atan2(d.start[1] - cy, d.start[0] - cx); if (snap) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
      const c = Math.cos(a), s = Math.sin(a); f = ([pu, pv]) => [cx + (pu - cx) * c - (pv - cy) * s, cy + (pu - cx) * s + (pv - cy) * c];
    } else if (d.tool === 'scale') {
      const r0 = Math.hypot(d.start[0] - cx, d.start[1] - cy) || 1e-9; let sxk, syk;
      if (e.shiftKey) { sxk = Math.abs(d.start[0] - cx) > 1e-9 ? (u - cx) / (d.start[0] - cx) : 1; syk = Math.abs(d.start[1] - cy) > 1e-9 ? (v - cy) / (d.start[1] - cy) : 1; }
      else sxk = syk = Math.hypot(u - cx, v - cy) / r0;
      if (snap) { sxk = Math.round(sxk * 10) / 10; syk = Math.round(syk * 10) / 10; }
      f = ([pu, pv]) => [cx + (pu - cx) * sxk, cy + (pv - cy) * syk];
    } else {
      let du = u - d.start[0], dv = v - d.start[1];
      if (e.shiftKey) { if (Math.abs(du) > Math.abs(dv)) dv = 0; else du = 0; } // along one direction
      if (snap) { const px = 1 / P.size; du = Math.round(du / px) * px; dv = Math.round(dv / px) * px; } // whole texture pixels
      f = ([pu, pv]) => [pu + du, pv + dv];
    }
    for (const j of d.pts) m.uv[j] = f(d.orig.get(j));
    ver++; request(); live(d.label);
  }
  /** While dragging, the 3D view follows every few frames. */
  function live(label) {
    const now = performance.now(); clearTimeout(liveTimer);
    if (now - liveAt > 70) { liveAt = now; apply(label, null, { live: true }); } else liveTimer = setTimeout(() => { liveAt = performance.now(); apply(label, null, { live: true }); }, 80);
  }
  function nudge(du, dv) {
    const t = target(); if (!t) return; const pts = selPoints(t.mesh); if (!pts.size) return;
    apply('Nudge UVs', (m) => UV.transformPoints(m, pts, ([u, v]) => [u + du, v + dv]));
  }

  /* ---------- Actions ---------- */
  /** Closed but used from a menu: take the 3D selection (in Edit mode) as the editor's own. */
  function fresh() { if (!mounted && E.editMode?.active) pull(); }
  const scopeWord = () => { const t = target(); return t && opFaces(t.mesh) ? 'the selected faces' : 'the whole shape'; };
  function act(label, fn, { keepSel = true } = {}) {
    fresh(); const t = target(); if (!t) { toast('Select a shape first.', { ms: 2000 }); return; }
    const F = opFaces(t.mesh); let note;
    const ok = apply(label, (m) => { note = fn(m, F); });
    if (!ok) return; if (!keepSel) selectNone(); else paintFoot();
    if (typeof note === 'string' && note) toast(note, { ms: 2200 });
  }
  const pack = (m, F) => UV.layout(m, F, { padding: P.padding, size: P.size, rotate: P.rotate });
  const ACTIONS = {
    unwrap: () => act('Unwrap', (m, F) => { const r = UV.autoUnwrap(m, F, { angle: P.angle, padding: P.padding, size: P.size }); return r.shells === 1 ? 'Laid out as 1 piece.' : `Laid out as ${r.shells} pieces.`; }),
    auto: () => act('Automatic projection', (m, F) => { UV.projectAuto(m, F, { planes: 6, padding: P.padding, size: P.size }); }),
    planar: (axis) => act('Flat projection', (m, F) => { UV.projectPlanar(m, F, { axis }); }),
    cylinder: (axis) => act('Cylinder projection', (m, F) => { UV.projectCylinder(m, F, { axis }); }),
    sphere: (axis) => act('Ball projection', (m, F) => { UV.projectSphere(m, F, { axis, fit: false }); }),
    box: () => act('Box projection', (m, F) => { UV.projectBox(m, F); }),
    unitize: () => act('Each face fills the square', (m, F) => { UV.unitize(m, F); }),
    unfold: () => act('Unfold UVs', (m, F) => { const r = UV.unfold(m, F); return r.opened ? `Cut ${r.opened} closed piece${r.opened === 1 ? '' : 's'} open first.` : ''; }),
    optimize: () => act('Relax UVs', (m, F) => { UV.optimize(m, F); }),
    cut: () => {
      fresh(); const t = target(); if (!t) return; const m = t.mesh;
      if (P.mode === 'face' || P.mode === 'shell') { const F = opFaces(m); if (!F) { toast('Select faces to cut off, or edges to cut along.', { ms: 2400 }); return; } apply('Cut UVs', (mm) => UV.cutLoose(mm, F)); return; }
      const keys = edgeKeys(m); if (!keys.length) { toast('Select edges to cut along (or faces to cut off).', { ms: 2400 }); return; }
      apply('Cut UVs', (mm) => UV.cutEdges(mm, keys));
    },
    sew: (move = false) => {
      fresh(); const t = target(); if (!t) return; const m = t.mesh; let keys = edgeKeys(m);
      if (P.mode === 'face' || P.mode === 'shell') { const F = opFaces(m) || new Set(facesAll(m)); keys = [...M.edgeMap(m)].filter(([, e]) => e.faces.length === 2 && e.faces.every((fi) => F.has(fi))).map(([k]) => k); }
      if (!keys.length) { toast('Select edges along a cut to sew them.', { ms: 2400 }); return; }
      let n = 0; apply(move ? 'Move and sew' : 'Sew UVs', (mm) => { n = UV.sewEdges(mm, keys, { move }); });
      toast(n ? `Sewed ${n} edge${n === 1 ? '' : 's'}.` : 'Those edges are already joined.', { ms: 2000 });
    },
    seams: () => act('Automatic seams', (m, F) => { const keys = UV.autoSeams(m, F, { angle: P.angle }); UV.cutEdges(m, [...keys]); return `Cut along ${keys.size} edges.`; }),
    split: () => { fresh(); const t = target(); if (!t) return; const F = opFaces(t.mesh); if (!F) { toast('Select faces to split off.', { ms: 2000 }); return; } apply('Split off UVs', (m) => UV.cutLoose(m, F)); },
    layout: () => act('Pack UVs', (m, F) => { const r = pack(m, F); return r.shells ? `Packed ${r.shells} piece${r.shells === 1 ? '' : 's'}.` : 'They do not fit. Try less padding.'; }),
    orient: () => act('Straighten pieces', (m, F) => { UV.orientShells(m, F); }),
    fit: () => { fresh(); const t = target(); if (!t) return; const F = opFaces(t.mesh); apply('Fit in the square', (m) => UV.fitUVs(m, F, { margin: P.padding / P.size })); },
    flip: (axis) => withPts(axis === 'u' ? 'Flip UVs across' : 'Flip UVs up and down', (m, pts) => UV.flipPoints(m, pts, axis)),
    rotate: (deg) => withPts('Turn UVs', (m, pts) => UV.rotatePoints(m, pts, deg)),
    alignPts: (to) => withPts('Line up UV points', (m, pts) => UV.alignPoints(m, pts, to)),
    alignPieces: (to) => alignPieces(to),
    density: () => setDensityDialog(),
    matchDensity: () => act('Same texel density', (m, F) => { const all = F ? [...F] : facesAll(m); const ppm = UV.texelDensity(m, all, P.size); for (const fs of UV.shells(m, all)) UV.setTexelDensity(m, fs, ppm, P.size); return `Every piece now has ${Math.round(ppm)} pixels per meter.`; }),
  };
  function edgeKeys(m) {
    const ks = new Set();
    if (P.mode === 'edge') for (const e of sel.edges) { const [fi, k] = e.split(':').map(Number); const f = m.f[fi]; if (f) ks.add(M.ekey(f[k], f[(k + 1) % f.length])); }
    else if (P.mode === 'point') { const pts = sel.pts; m.f.forEach((f, fi) => { const fu = m.fu[fi]; if (fu) for (let k = 0; k < f.length; k++) if (pts.has(fu[k]) && pts.has(fu[(k + 1) % f.length])) ks.add(M.ekey(f[k], f[(k + 1) % f.length])); }); }
    return [...ks];
  }
  function withPts(label, fn) { fresh(); const t = target(); if (!t) return; const pts = selPoints(t.mesh); if (!pts.size) { toast('Select some UVs first.', { ms: 1800 }); return; } apply(label, (m) => fn(m, pts)); paintFoot(); }
  function alignPieces(to) {
    fresh(); const t = target(); if (!t) return; const m = t.mesh; const F = opFaces(m); if (!F) { toast('Select the pieces to line up.', { ms: 1800 }); return; }
    const parts = UV.shells(m, [...F]); if (parts.length < 2) { toast('Select two or more pieces to line them up.', { ms: 2000 }); return; }
    const all = UV.boundsOf(m, UV.pointsOf(m, [...F]));
    apply('Line up pieces', (mm) => { for (const fs of parts) { const pts = UV.pointsOf(mm, fs); const b = UV.boundsOf(mm, pts); const du = to === 'left' ? all.x0 - b.x0 : to === 'right' ? all.x1 - b.x1 : to === 'middle-u' ? all.cx - b.cx : 0; const dv = to === 'bottom' ? all.y0 - b.y0 : to === 'top' ? all.y1 - b.y1 : to === 'middle-v' ? all.cy - b.cy : 0; UV.transformPoints(mm, pts, ([u, v]) => [u + du, v + dv]); } });
  }
  async function setDensityDialog() {
    fresh(); const t = target(); if (!t) return; const m = t.mesh; const F = opFaces(m); const now = UV.texelDensity(m, F ? [...F] : facesAll(m), P.size);
    const v = await ask({ title: 'Texel density', label: `How many texture pixels per meter of surface, with a ${P.size} px texture. ${F ? 'The selected pieces' : 'Every piece'} now ${F ? 'have' : 'has'} about ${Math.round(now)}.`, value: String(Math.round(now)) });
    const ppm = parseFloat(v); if (!(ppm > 0)) return;
    apply('Set texel density', (mm) => { for (const fs of UV.shells(mm, F ? [...F] : facesAll(mm))) UV.setTexelDensity(mm, fs, ppm, P.size); });
    paintFoot();
  }

  /* ---------- Menus ---------- */
  const axisItems = (fn) => [{ label: 'Best fit', onClick: () => fn('best') }, { label: 'From the side (X)', onClick: () => fn('x') }, { label: 'From the top (Y)', onClick: () => fn('y') }, { label: 'From the front (Z)', onClick: () => fn('z') }];
  const createMenu = () => [{ header: `Makes a new layout for ${scopeWord()}` },
    { label: 'Unwrap (finds seams, unfolds and packs)', icon: 'scan', onClick: ACTIONS.unwrap },
    { label: 'Automatic (from six sides)', icon: 'box', onClick: ACTIONS.auto }, '-',
    { label: 'Flat', icon: 'square', submenu: axisItems(ACTIONS.planar) },
    { label: 'Cylinder (like a label on a can)', icon: 'cylinder', submenu: axisItems(ACTIONS.cylinder).filter((x) => x.label !== 'Best fit').concat([{ label: 'Along the longest side', onClick: () => ACTIONS.cylinder('best') }]) },
    { label: 'Ball (like a globe)', icon: 'globe', submenu: [{ label: 'Poles at the top and bottom (Y)', onClick: () => ACTIONS.sphere('y') }, { label: 'Poles at the sides (X)', onClick: () => ACTIONS.sphere('x') }, { label: 'Poles at front and back (Z)', onClick: () => ACTIONS.sphere('z') }] },
    { label: 'Box (each face from its nearest side)', icon: 'package', onClick: ACTIONS.box },
    { label: 'Each face fills the square', icon: 'layout-grid', onClick: ACTIONS.unitize }];
  const cutMenu = () => [
    { label: 'Cut', icon: 'scissors', hint: P.mode === 'face' || P.mode === 'shell' ? 'cut the selected faces off' : 'along the selected edges', onClick: ACTIONS.cut },
    { label: 'Sew', icon: 'link-2', hint: 'join along the selected edges', onClick: () => ACTIONS.sew(false) },
    { label: 'Move and sew', icon: 'combine', hint: 'the smaller piece moves to join', onClick: () => ACTIONS.sew(true) }, '-',
    { label: 'Split off the selected faces', icon: 'ungroup', onClick: ACTIONS.split },
    { label: 'Automatic seams', icon: 'wand-sparkles', hint: 'cut where the shape bends', onClick: ACTIONS.seams }];
  const unfoldMenu = () => [
    { label: 'Unfold', icon: 'expand', hint: 'flatten with the least stretching', onClick: ACTIONS.unfold },
    { label: 'Relax', icon: 'waves', hint: 'even out stretching, keep the outline close', onClick: ACTIONS.optimize }];
  const arrangeMenu = () => [
    { label: 'Pack pieces into the square', icon: 'layout-dashboard', onClick: ACTIONS.layout },
    { label: 'Packing settings', icon: 'sliders-horizontal', submenu: [
      { header: 'Space between pieces' }, ...[2, 4, 8, 16].map((p) => ({ label: `${p} px`, checked: P.padding === p, onClick: () => { P.padding = p; save(); } })), '-',
      { header: 'Texture size' }, ...[512, 1024, 2048, 4096].map((s) => ({ label: `${s} px`, checked: P.size === s, onClick: () => { P.size = s; save(); paintFoot(); } })), '-',
      { label: 'Turn pieces to fit better', checked: P.rotate, onClick: () => { P.rotate = !P.rotate; save(); } }] },
    { label: 'Fit in the square', icon: 'maximize-2', onClick: ACTIONS.fit },
    { label: 'Straighten pieces', icon: 'align-start-horizontal', onClick: ACTIONS.orient }, '-',
    { label: 'Line up pieces', icon: 'align-center-horizontal', submenu: [['left', 'Left edges'], ['right', 'Right edges'], ['top', 'Tops'], ['bottom', 'Bottoms'], ['middle-u', 'Middles, across'], ['middle-v', 'Middles, up and down']].map(([k, l]) => ({ label: l, onClick: () => ACTIONS.alignPieces(k) })) },
    { label: 'Line up points', icon: 'align-start-vertical', submenu: [['left', 'On the leftmost'], ['right', 'On the rightmost'], ['top', 'On the highest'], ['bottom', 'On the lowest'], ['middle-u', 'In a straight upright line'], ['middle-v', 'In a straight level line']].map(([k, l]) => ({ label: l, onClick: () => ACTIONS.alignPts(k) })) }, '-',
    { label: 'Flip across', icon: 'flip-horizontal-2', onClick: () => ACTIONS.flip('u') }, { label: 'Flip up and down', icon: 'flip-vertical-2', onClick: () => ACTIONS.flip('v') },
    { label: 'Turn 90° left', icon: 'rotate-ccw', onClick: () => ACTIONS.rotate(90) }, { label: 'Turn 90° right', icon: 'rotate-cw', onClick: () => ACTIONS.rotate(-90) }, '-',
    { label: 'Set texel density…', icon: 'ruler', onClick: ACTIONS.density }, { label: 'Same texel density everywhere', icon: 'gauge', onClick: ACTIONS.matchDensity }];
  const viewMenu = () => [{ header: 'Behind the layout' },
    { label: 'Test grid', checked: P.bg === 'checker', onClick: () => setP('bg', 'checker') }, { label: 'The shape’s texture', checked: P.bg === 'texture', hint: tex.id ? '' : 'none yet', onClick: () => setP('bg', 'texture') }, { label: 'Nothing', checked: P.bg === 'none', onClick: () => setP('bg', 'none') }, '-',
    { label: 'Show stretching', checked: P.stretch, onClick: () => setP('stretch', !P.stretch) },
    { label: 'Grid lines', checked: P.grid, onClick: () => setP('grid', !P.grid) },
    { label: 'Only faces selected in 3D', checked: P.onlySel, hint: 'in Edit mode', onClick: () => setP('onlySel', !P.onlySel) }, '-',
    { label: 'Test grid on shapes in the 3D view', checked: !!E.vp?.uvChecker, onClick: () => { E.vp?.setUVChecker?.(!E.vp.uvChecker); paintBar(); } },
    ...(E.editMode?.active ? [{ label: 'UV seams in the 3D view', checked: E.editMode.options.seams !== false, onClick: () => E.editMode.setOption('seams', E.editMode.options.seams === false) }] : []), '-',
    { label: 'Frame the selection', shortcut: 'F', onClick: frameSel }, { label: 'Frame everything', shortcut: 'A', onClick: frameAll }, { label: 'Frame the square', onClick: frameSquare }];
  const selectMenu = () => [{ label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Select none', shortcut: 'Esc', onClick: selectNone }, { label: 'Invert selection', onClick: invertSel }, { label: 'Grow to whole pieces', onClick: selectPieces }];
  const quickMenu = () => [...selectMenu(), '-', { label: 'Unwrap', icon: 'scan', onClick: ACTIONS.unwrap }, { label: 'Unfold', icon: 'expand', onClick: ACTIONS.unfold }, { label: 'Cut', icon: 'scissors', onClick: ACTIONS.cut }, { label: 'Sew', icon: 'link-2', onClick: () => ACTIONS.sew(false) }, { label: 'Move and sew', icon: 'combine', onClick: () => ACTIONS.sew(true) }, '-',
    { label: 'Pack pieces', icon: 'layout-dashboard', onClick: ACTIONS.layout }, { label: 'Straighten pieces', icon: 'align-start-horizontal', onClick: ACTIONS.orient }, { label: 'Flip across', icon: 'flip-horizontal-2', onClick: () => ACTIONS.flip('u') }, { label: 'Turn 90° right', icon: 'rotate-cw', onClick: () => ACTIONS.rotate(-90) }, '-', { label: 'Frame everything', shortcut: 'A', onClick: frameAll }];
  function setP(k, v) { P[k] = v; save(); if (k === 'stretch') ver++; paintBar(); request(); }

  /* ---------- Bars ---------- */
  const modeSeg = segmented({ options: MODES, value: P.mode, onChange: (v) => setMode(v) });
  const toolSeg = segmented({ options: TOOLS, value: P.tool, onChange: (v) => { P.tool = v; save(); request(); } });
  const menuBtn = (label, items) => h('button', { type: 'button', onclick: (e) => dropdown(e.currentTarget, items(), { minWidth: 270 }) }, label);
  const stretchBtn = iconBtn('waves', 'Show stretching (blue squeezed, red stretched)', () => setP('stretch', !P.stretch), { size: 'sm' });
  const checkBtn = iconBtn('grid-3x3', 'Test grid on shapes in the 3D view', () => { E.vp?.setUVChecker?.(!E.vp.uvChecker); paintBar(); }, { size: 'sm' });
  const bar = h('div.uve-bar',
    h('div.uve-menus', menuBtn('Create', createMenu), menuBtn('Cut and sew', cutMenu), menuBtn('Unfold', unfoldMenu), menuBtn('Arrange', arrangeMenu), menuBtn('Select', selectMenu), menuBtn('View', viewMenu)),
    h('div.uve-tools', modeSeg, h('span.uve-sep'), toolSeg, h('span.grow'), stretchBtn, checkBtn, iconBtn('focus', 'Frame the selection (F)', () => frameSel(), { size: 'sm' })));
  function paintBar() { modeSeg.set(P.mode); toolSeg.set(P.tool); stretchBtn.classList.toggle('active', !!P.stretch); checkBtn.classList.toggle('active', !!E.vp?.uvChecker); }
  const uIn = num({ value: 0, step: 0.01, width: 70, title: 'Middle of the selection, across (U)', onChange: (v) => moveCenterTo(v, null) });
  const vIn = num({ value: 0, step: 0.01, width: 70, title: 'Middle of the selection, up (V)', onChange: (v) => moveCenterTo(null, v) });
  const densEl = h('span.small'); const infoEl = h('span.small.muted');
  const foot = h('div.uve-foot', h('span.lbl', 'U'), uIn, h('span.lbl', 'V'), vIn, h('span.uve-sep'),
    iconBtn('rotate-ccw', 'Turn 90° left', () => ACTIONS.rotate(90), { size: 'sm' }), iconBtn('rotate-cw', 'Turn 90° right', () => ACTIONS.rotate(-90), { size: 'sm' }),
    iconBtn('flip-horizontal-2', 'Flip across', () => ACTIONS.flip('u'), { size: 'sm' }), iconBtn('flip-vertical-2', 'Flip up and down', () => ACTIONS.flip('v'), { size: 'sm' }), h('span.uve-sep'),
    button({ icon: 'scan', label: 'Unwrap', size: 'sm', variant: 'subtle', title: 'Find seams, unfold and pack (the selected faces, or the whole shape)', onClick: ACTIONS.unwrap }),
    button({ icon: 'layout-dashboard', label: 'Pack', size: 'sm', variant: 'subtle', title: 'Pack the pieces into the square', onClick: ACTIONS.layout }),
    h('span.grow'), densEl, infoEl);
  function moveCenterTo(u, v) { const t = target(); if (!t) return; const pts = selPoints(t.mesh); if (!pts.size) { toast('Select some UVs first.', { ms: 1600 }); paintFoot(); return; } const [cx, cy] = UV.centerOf(t.mesh, pts); const du = u == null ? 0 : u - cx, dv = v == null ? 0 : v - cy; apply('Move UVs', (m) => UV.transformPoints(m, pts, ([a, b]) => [a + du, b + dv])); paintFoot(); }
  function paintFoot() {
    const t = target(); if (!t?.mesh.fu) { uIn.value = ''; vIn.value = ''; densEl.textContent = ''; infoEl.textContent = ''; return; }
    const m = t.mesh; const pts = selPoints(m);
    if (pts.size) { const [cx, cy] = UV.centerOf(m, pts); if (document.activeElement !== uIn) uIn.value = +cx.toFixed(4); if (document.activeElement !== vIn) vIn.value = +cy.toFixed(4); } else { uIn.value = ''; vIn.value = ''; }
    let dens = 0; try { const F = opFaces(m); dens = UV.texelDensity(m, F ? [...F] : facesAll(m), P.size); } catch { dens = 0; }
    densEl.textContent = dens > 0 ? `${Math.round(dens)} px/m at ${P.size} px` : ''; densEl.title = 'Texel density: texture pixels per meter of surface (Arrange → Set texel density)';
  }

  /* ---------- Keys ---------- */
  stage.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase(); let used = true;
    if (mod(e) && k === 'a') selectAll();
    else if (mod(e) || e.altKey) used = false;
    else if (k === 'q') { P.tool = 'select'; paintBar(); request(); }
    else if (k === 'w') { P.tool = 'move'; paintBar(); request(); }
    else if (k === 'e') { P.tool = 'rotate'; paintBar(); request(); }
    else if (k === 'r') { P.tool = 'scale'; paintBar(); request(); }
    else if (['1', '2', '3', '4'].includes(k)) setMode(MODES[+k - 1].value);
    else if (k === 'f') frameSel();
    else if (k === 'a') frameAll();
    else if (k === 'escape') { if (drag) { cancelDrag(); } else selectNone(); }
    else if (k === 'delete' || k === 'backspace') { /* nothing to delete in a layout */ }
    else if (k.startsWith('arrow')) { const s = (e.shiftKey ? 10 : 1) / P.size; nudge(k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0, k === 'arrowup' ? s : k === 'arrowdown' ? -s : 0); }
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  });
  function cancelDrag() { const d = drag; drag = null; if (d?.kind === 'xf' && d.moved) { for (const [j, q] of d.orig) d.m.uv[j] = q; ver++; apply(d.label, null, { live: true }); } request(); }

  /* ---------- Staying in step ---------- */
  const root = h('div.uve', bar, stage, foot);
  let offEdit = null;
  function hook() {
    offEdit?.(); offEdit = E.editMode?.watch?.((what) => {
      if (what === 'select') { if (!pushing) pull(); }
      else if (what === 'enter') { ver++; pull(); }
      else if (what === 'exit') { ver++; clearSel(); cache.key = ''; }
      else ver++;
      paintFoot(); request();
    }) || null;
  }
  bus.on('scene:changed', () => { if (!mounted || applying) return; ver++; request(); requestAnimationFrame(() => paintFoot()); });
  let lastSel = null;
  const pollSel = (token) => { if (!mounted || token !== pollToken) return; const id = E.editMode?.active ? 'edit:' + E.editMode.id : E.selected?.id || ''; if (id !== lastSel) { lastSel = id; ver++; if (!E.editMode?.active) clearSel(); paintFoot(); request(); } setTimeout(() => pollSel(token), 250); };

  function mount(container) {
    const moved = host !== container; host = container; container.append(root); mounted = true; hook(); paintBar(); lastSel = null; pollSel(++pollToken);
    if (moved) view.fitted = false; // a new place: frame the layout again
    requestAnimationFrame(() => { measure(); if (!view.fitted && W && H) frameAll(); request(); paintFoot(); });
    if (E.editMode?.active) pull();
  }
  function unmount() { mounted = false; root.remove(); offEdit?.(); offEdit = null; host = null; cancelAnimationFrame(raf); raf = 0; }

  /* ---------- Floating window ---------- */
  function buildWin() {
    const what = h('span.uve-what');
    const head = h('div.uve-head', icon('layout-grid', 15), h('b', 'UV editor'), what, h('span.grow'), iconBtn('x', 'Close the UV editor', () => close(), { size: 'sm' }));
    const grip = h('div.uve-resize', { title: 'Drag to resize' });
    win = h('div.uve-win', { hidden: true }, head, grip); win._what = what; win._grip = grip;
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return; e.preventDefault();
      const hostR = E.el.getBoundingClientRect(); const r = win.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mv = (ev) => { win.style.left = clamp(ev.clientX - hostR.left - dx, -r.width + 120, hostR.width - 120) + 'px'; win.style.top = clamp(ev.clientY - hostR.top - dy, 0, hostR.height - 40) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const r = win.getBoundingClientRect(); const sx = e.clientX, sy = e.clientY;
      const mv = (ev) => { win.style.width = Math.max(440, r.width + ev.clientX - sx) + 'px'; win.style.height = Math.max(360, r.height + ev.clientY - sy) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative';
    E.el.append(win);
  }
  function remember() { const r = win.getBoundingClientRect(), hr = E.el.getBoundingClientRect(); P.win = { x: Math.round(r.left - hr.left), y: Math.round(r.top - hr.top), w: Math.round(r.width), h: Math.round(r.height) }; save(); }
  function place() {
    const hr = E.el.getBoundingClientRect(); const w = Math.min(P.win.w, hr.width - 24), hh = Math.min(P.win.h, hr.height - 24);
    const x = P.win.x != null ? clamp(P.win.x, 0, Math.max(0, hr.width - 160)) : Math.max(12, hr.width - w - 24), y = P.win.y != null ? clamp(P.win.y, 0, Math.max(0, hr.height - 80)) : 64;
    Object.assign(win.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
  }
  /** Open as a floating window (or bring it back to the front). */
  function open() {
    if (host && host !== win) { stage.focus({ preventScroll: true }); return; } // already shown in a view
    if (!win) buildWin();
    if (!win.isConnected) { if (host === win) unmount(); win.hidden = true; if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative'; E.el.append(win); } // the layout changed under it
    if (win.hidden) { win.hidden = false; place(); mount(win); win.append(win._grip); }
    stage.focus({ preventScroll: true });
  }
  function close() { if (win && !win.hidden) { win.hidden = true; if (host === win) unmount(); } }

  return {
    el: root, open, close, toggle: () => (win && !win.hidden ? close() : open()), get isOpen() { return mounted; },
    mount(container) { if (win && !win.hidden) close(); mount(container); }, unmount,
    refresh: () => { ver++; request(); paintFoot(); },
    /** For tests and the AI: the selection mode and the selected items. */
    get mode() { return P.mode; }, setMode, select(list) { clearSel(); for (const x of list) (P.mode === 'point' ? sel.pts : P.mode === 'edge' ? sel.edges : sel.faces).add(x); changed(); },
    get selection() { return { mode: P.mode, pts: [...sel.pts], edges: [...sel.edges], faces: [...sel.faces] }; },
    actions: ACTIONS, frameAll, frameSel, frameSquare, get view() { return { ...view }; }, toScreen: toS,
  };
}
