// Enterprise 3D: drawing curves and changing them point by point.
// Draw: click to place points on the ground, upright facing the view, or on shapes; Enter, a double-click or a right-click
// finishes, and clicking the first point closes the curve. Edit (Tab on a curve): click points to select them, move them
// with the arrows, double-click the line to add a point, Delete to remove. Every finished change is one undo step.
import * as THREE from 'three';
import { h, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, segmented, toast, toggle, num, slider } from '../../core/ui.js';
import { sampleCurve } from './curves.js';
import { newRecord } from './build.js';

let dotTex = null;
function dotTexture() {
  if (dotTex) return dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(16, 16, 13, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#15171c'; g.lineWidth = 3; g.stroke();
  return (dotTex = new THREE.CanvasTexture(c));
}
const r4 = (v) => Math.round(v * 10000) / 10000;
const PLANES = [{ value: 'ground', label: 'Ground', icon: 'grid-2x2', title: 'Draw on the ground (flat)' }, { value: 'view', label: 'Upright', icon: 'square', title: 'Draw standing up, facing the view (for profiles to revolve)' }, { value: 'surface', label: 'On shapes', icon: 'magnet', title: 'Draw on the surface of shapes' }];

export function createCurveMode(E) {
  const vp = E.vp; const canvas = vp.renderer.domElement;
  let draw = null; // { pts, on, smooth, hover }
  let id = null, sel = new Set(), drag = null, barEl = null, pts = []; // editing: the curve's own points (local)
  const rec = () => (id ? E.rec(id) : null);

  /* ---------- Overlay ---------- */
  const ov = new THREE.Group(); ov.name = '__curve_overlay'; ov.matrixAutoUpdate = false;
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffd84d, depthTest: false, transparent: true });
  const hullMat = new THREE.LineBasicMaterial({ color: 0x9aa3b2, depthTest: false, transparent: true, opacity: 0.55 });
  const ptMat = new THREE.PointsMaterial({ size: 11, sizeAttenuation: false, color: 0xffffff, depthTest: false, transparent: true, alphaTest: 0.4 });
  const selMat = new THREE.PointsMaterial({ size: 13, sizeAttenuation: false, color: 0xffa03a, depthTest: false, transparent: true, alphaTest: 0.4 });
  const line = new THREE.Line(new THREE.BufferGeometry(), lineMat); line.renderOrder = 30; line.frustumCulled = false;
  const hull = new THREE.Line(new THREE.BufferGeometry(), hullMat); hull.renderOrder = 29; hull.frustumCulled = false;
  const dots = new THREE.Points(new THREE.BufferGeometry(), ptMat); dots.renderOrder = 31; dots.frustumCulled = false;
  const selDots = new THREE.Points(new THREE.BufferGeometry(), selMat); selDots.renderOrder = 32; selDots.frustumCulled = false;
  ov.add(hull, line, dots, selDots);
  const setPts = (o, list) => { o.geometry.dispose(); o.geometry = new THREE.BufferGeometry(); if (list.length) o.geometry.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3)); o.visible = list.length > 0; };
  function paintCurve(points, closed, smooth, { hullOn = true } = {}) {
    const s = sampleCurve({ points, closed, smooth }, 12); if (closed && s.length > 2) s.push(s[0]);
    setPts(line, s.length >= 2 ? s : []); setPts(hull, hullOn && smooth && points.length > 2 ? (closed ? [...points, points[0]] : points) : []);
    ptMat.map = selMat.map = dotTexture(); setPts(dots, points); vp.request();
  }

  /* ---------- Where the pointer is ---------- */
  const ray = new THREE.Raycaster();
  function rayFrom(e) { const r = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), vp.camera); return ray; }
  /** The plane drawing happens on: the ground, or standing up through the middle of the view, facing the camera along X or Z. */
  function drawPlane(on) {
    if (on === 'ground' || on === 'surface') return new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const d = vp.camera.getWorldDirection(new THREE.Vector3()); const n = Math.abs(d.x) > Math.abs(d.z) ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    if (Math.abs(d.y) > 0.9 && vp.camera.isOrthographicCamera) return new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // looking straight down: the ground
    const through = draw?.pts.length ? new THREE.Vector3(...draw.pts[0]) : new THREE.Vector3(); return new THREE.Plane().setFromNormalAndCoplanarPoint(n, n.x ? new THREE.Vector3(through.x, 0, 0) : new THREE.Vector3(0, 0, through.z));
  }
  function spotFor(e) {
    const r = rayFrom(e);
    if (draw.on === 'surface') {
      const hit = r.intersectObjects(vp.content.children, true).find((x) => x.object.visible && x.object.isMesh && !x.object.userData.editorOnly);
      if (hit) { const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : new THREE.Vector3(0, 1, 0); return hit.point.clone().addScaledVector(n, 0.002).toArray().map(r4); }
    }
    const out = new THREE.Vector3(); if (!r.ray.intersectPlane(drawPlane(draw.on), out)) return null;
    const step = vp.snap ? 0.25 : 0; if (step > 0 && !e.altKey) out.set(Math.round(out.x / step) * step, Math.round(out.y / step) * step, Math.round(out.z / step) * step); // grid snapping, when it is on
    return out.toArray().map(r4);
  }
  function screenOf(p, m) { const v = new THREE.Vector3(...p); if (m) v.applyMatrix4(m); v.project(vp.camera); const r = canvas.getBoundingClientRect(); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height, v.z]; }
  function nearPoint(e, list, m, px = 12) { let best = -1, bd = px; list.forEach((p, i) => { const [x, y, z] = screenOf(p, m); if (z > 1) return; const d = Math.hypot(x - e.clientX, y - e.clientY); if (d < bd) { bd = d; best = i; } }); return best; }

  /* ---------- Drawing ---------- */
  function startDraw({ on = 'ground', smooth = true } = {}) {
    if (E.tool && E.tool !== api) E.tool.exit(); else if (id) exit();
    draw = { pts: [], on, smooth, hover: null };
    ov.matrix.identity(); ov.matrixWorldNeedsUpdate = true; vp.helpers.add(ov);
    E.setTool(api); vp.tool = tool; vp.select(null); vp.gizmo.detach(); canvas.style.cursor = 'crosshair';
    bar(); drawHint(); paintCurve([], false, smooth); E.refreshPanel();
  }
  const drawHint = () => E.hint('Click to place points · Click the first point to close the curve · Enter, double-click or right-click to finish · Backspace takes one back · Esc to stop');
  function finishDraw(closed = false) {
    if (!draw) return null; const d = draw; const n = d.pts.length; stopDraw();
    if (n < 2) { toast('Place two or more points for a curve.', { ms: 1800 }); return null; }
    const r = newRecord('curve', { name: E.uniqueName(closed ? 'Closed curve' : 'Curve'), points: d.pts, closed: closed && n >= 3, smooth: d.smooth });
    E.edit('Draw curve', () => { E.doc.objects.push(r); }); E.select(r.id);
    toast(closed ? 'Closed curve drawn. Make a surface from it in the panel, or Tab to change its points.' : 'Curve drawn. Make a surface from it in the panel, or Tab to change its points.', { ms: 2600 });
    return r.id;
  }
  function stopDraw() { if (!draw) return; draw = null; leave(); }

  /* ---------- Editing points ---------- */
  function worldMatrix() { const o = vp.objects.get(id); o?.updateWorldMatrix(true, false); return o ? o.matrixWorld.clone() : new THREE.Matrix4(); }
  function enter(objId) {
    const r = E.rec(objId); if (!r || r.type !== 'curve') { toast('Select a curve to change its points.'); return false; }
    if (E.tool && E.tool !== api) E.tool.exit(); if (draw) stopDraw();
    id = objId; sel = new Set(); drag = null; pts = r.curve.points.map((p) => p.slice());
    vp.helpers.add(ov); E.setTool(api); vp.tool = tool; vp.select(null); vp.gizmo.detach();
    vp.gizmo.addEventListener('dragging-changed', onDragChange); vp.gizmo.addEventListener('objectChange', onObjChange);
    syncOverlay(); bar(); editHint(); E.refreshPanel(); return true;
  }
  const editHint = () => E.hint('Click a point to select it · Shift+click for more · Move it with the arrows · Double-click the line to add a point · Delete removes · Tab when done');
  function syncOverlay() { ov.matrix.copy(worldMatrix()); ov.matrixWorldNeedsUpdate = true; const c = rec()?.curve || {}; paintCurve(pts, !!c.closed, c.smooth !== false); setPts(selDots, [...sel].filter((i) => pts[i]).map((i) => pts[i])); placePivot(); }
  function save(label) { const r = rec(); if (!r) return; E.edit(label, () => { r.curve = { ...r.curve, points: pts.map((p) => p.map(r4)) }; }, { soft: true }); }
  function setSel(s) { sel = s; syncOverlay(); E.refreshPanel(); }
  const pivot = new THREE.Object3D(); pivot.name = '__curve_pivot';
  function placePivot() {
    if (drag) return; if (!id || !sel.size) { if (vp.gizmo.object === pivot) vp.gizmo.detach(); return; }
    const wm = worldMatrix(); const c = new THREE.Vector3(); for (const i of sel) c.add(new THREE.Vector3(...pts[i]).applyMatrix4(wm)); c.divideScalar(sel.size);
    if (!pivot.parent) vp.helpers.add(pivot); pivot.position.copy(c); pivot.quaternion.identity(); pivot.scale.set(1, 1, 1); pivot.updateMatrixWorld(true);
    if (vp.gizmo.object !== pivot) vp.gizmo.attach(pivot); vp.request();
  }
  function onDragChange(ev) { if (vp.gizmo.object !== pivot) return; if (ev.value) { const wm = worldMatrix(); drag = { start: pts.map((p) => p.slice()), wm, inv: wm.clone().invert(), P0: pivot.matrixWorld.clone() }; } else if (drag) { const moved = drag.start.some((p, i) => p.some((x, k) => x !== pts[i][k])); drag = null; if (moved) save('Move curve points'); placePivot(); } }
  function onObjChange() {
    if (!drag || vp.gizmo.object !== pivot) return;
    const D = pivot.matrixWorld.clone().multiply(drag.P0.clone().invert()); const L = drag.inv.clone().multiply(D).multiply(drag.wm); const v = new THREE.Vector3();
    for (const i of sel) { v.fromArray(drag.start[i]).applyMatrix4(L); pts[i] = [v.x, v.y, v.z]; }
    const c = rec()?.curve || {}; paintCurve(pts, !!c.closed, c.smooth !== false); setPts(selDots, [...sel].map((i) => pts[i]));
    liveObject();
  }
  let livePending = false;
  function liveObject() { // show the curve (and its tube) changing while dragging, without an undo step for every frame
    if (livePending) return; livePending = true;
    requestAnimationFrame(() => { // surfaces made from this curve follow along; everything is put back after drawing, so the undo step stays whole
      livePending = false; const r = rec(); if (!r || !drag) return; const saved = r.curve; r.curve = { ...saved, points: pts };
      const changed = E.syncSurfaces?.() || []; vp.sync(E.doc); r.curve = saved; for (const [s, g, mods] of changed) { s.geometry = g; if (mods) s.modifiers = mods; }
    });
  }
  function insertAt(e) {
    const c = rec()?.curve; if (!c) return; const wm = worldMatrix(); const closed = !!c.closed; const n = pts.length; let best = null;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = screenOf(pts[i], wm), b = screenOf(pts[(i + 1) % n], wm); const dx = b[0] - a[0], dy = b[1] - a[1]; const L2 = dx * dx + dy * dy || 1;
      const t = clamp(((e.clientX - a[0]) * dx + (e.clientY - a[1]) * dy) / L2, 0, 1); const d = Math.hypot(a[0] + dx * t - e.clientX, a[1] + dy * t - e.clientY);
      if (!best || d < best.d) best = { d, i, t };
    }
    if (!best || best.d > 24) return;
    const a = pts[best.i], b = pts[(best.i + 1) % n]; const p = a.map((x, k) => x + (b[k] - x) * best.t);
    pts.splice(best.i + 1, 0, p); setSel(new Set([best.i + 1])); save('Add curve point');
  }
  function removeSelected() {
    if (!sel.size) return; const c = rec()?.curve; const left = pts.filter((_, i) => !sel.has(i)); const min = c?.closed ? 3 : 2;
    if (left.length < min) { toast(`A curve needs at least ${min} points.`, { ms: 1800 }); return; }
    pts = left; sel = new Set(); save('Delete curve points'); syncOverlay(); E.refreshPanel();
  }
  function setCurve(label, patch) { const r = rec(); if (!r) return; E.edit(label, () => { r.curve = { ...r.curve, ...patch }; }); syncOverlay(); }

  /* ---------- Leaving ---------- */
  function exit() {
    if (!draw && !id) return;
    if (draw) { draw = null; } if (id) { vp.gizmo.removeEventListener('dragging-changed', onDragChange); vp.gizmo.removeEventListener('objectChange', onObjChange); if (vp.gizmo.object === pivot) vp.gizmo.detach(); }
    const was = id; id = null; sel = new Set(); drag = null; leave(); if (was) E.select(was);
  }
  function leave() { vp.helpers.remove(ov); pivot.parent?.remove(pivot); barEl?.remove(); barEl = null; canvas.style.cursor = ''; vp.tool = null; E.setTool(null); E.hint(null); E.refreshPanel(); vp.request(); }

  /* ---------- Viewport hooks ---------- */
  const tool = {
    ownsGizmo: true,
    capture(e) {
      if (e.button !== 0) return false;
      if (draw) {
        if (draw.pts.length >= 3 && nearPoint(e, [draw.pts[0]], null) === 0) { finishDraw(true); return true; } // back on the first point: closed
        const p = spotFor(e); if (!p) return true; const last = draw.pts[draw.pts.length - 1];
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 1e-4) draw.pts.push(p);
        draw.hover = null; paintCurve(draw.pts, false, draw.smooth, { hullOn: false }); return true;
      }
      if (id) { if (vp.gizmo.axis && vp.gizmo.object === pivot) return false; const i = nearPoint(e, pts, worldMatrix()); const s = e.shiftKey || mod(e) ? new Set(sel) : new Set(); if (i >= 0) { if (s.has(i) && (e.shiftKey || mod(e))) s.delete(i); else s.add(i); } setSel(s); return true; }
      return false;
    },
    dbl(e) { if (draw) { finishDraw(false); return; } if (id) insertAt(e); },
    context(e) { if (draw) { e.preventDefault?.(); finishDraw(false); return; } if (id) exit(); },
    hover(e) {
      if (draw) { const p = spotFor(e); draw.hover = p; const closing = draw.pts.length >= 3 && nearPoint(e, [draw.pts[0]], null) === 0; canvas.style.cursor = closing ? 'cell' : 'crosshair'; paintCurve(p && !closing ? [...draw.pts, p] : draw.pts, closing, draw.smooth, { hullOn: false }); return; }
      if (id) canvas.style.cursor = nearPoint(e, pts, worldMatrix()) >= 0 ? 'pointer' : '';
    },
    tick() { if (!id) return false; const m = worldMatrix(); if (ov.matrix.equals(m)) return false; ov.matrix.copy(m); ov.matrixWorldNeedsUpdate = true; return true; },
  };

  /* ---------- Keys ---------- */
  function key(e) {
    if (!draw && !id) return false; const go = (fn) => { e.preventDefault(); fn(); return true; }; const k = e.key.toLowerCase();
    if (draw) {
      if (e.key === 'Enter') return go(() => finishDraw(false));
      if (e.key === 'Escape') return go(stopDraw);
      if (e.key === 'Backspace' || e.key === 'Delete') return go(() => { draw.pts.pop(); paintCurve(draw.pts, false, draw.smooth, { hullOn: false }); });
      if (k === 'c' && !mod(e)) return go(() => finishDraw(true));
      return false;
    }
    if (e.key === 'Tab' || e.key === 'Enter') return go(exit);
    if (e.key === 'Escape') return go(() => (sel.size ? setSel(new Set()) : exit()));
    if (e.key === 'Delete' || e.key === 'Backspace') return go(removeSelected);
    if (k === 'a' && !e.altKey) return go(() => setSel(new Set(pts.map((_, i) => i))));
    if (mod(e) && k === 'z') return false;
    return false;
  }

  /* ---------- Bar and panel ---------- */
  function bar() {
    const old = barEl;
    if (draw) {
      barEl = h('div.em-bar.cm-bar', h('span.em-title', 'Draw curve'), segmented({ options: PLANES, value: draw.on, onChange: (v) => { draw.on = v; } }), h('div.sep'),
        h('label.row.small', toggle({ value: draw.smooth, onChange: (v) => { draw.smooth = v; paintCurve(draw.pts, false, v, { hullOn: false }); } }), 'Smooth'), h('div.sep'),
        button({ icon: 'check', label: 'Done', title: 'Finish the curve (Enter)', size: 'sm', variant: 'primary', onClick: () => finishDraw(false) }),
        button({ icon: 'circle', label: 'Close', title: 'Finish and join the ends (C)', size: 'sm', onClick: () => finishDraw(true) }), iconBtn('x', 'Stop drawing (Esc)', stopDraw, { size: 'sm' }));
    } else {
      barEl = h('div.em-bar.cm-bar', h('span.em-title', 'Curve points'), iconBtn('plus', 'Add a point: double-click the line', () => toast('Double-click the line where the new point goes.', { ms: 1800 }), { size: 'sm' }),
        iconBtn('trash-2', 'Delete the selected points (Delete)', removeSelected, { size: 'sm' }), h('div.sep'), button({ icon: 'check', label: 'Done', title: 'Finish (Tab)', size: 'sm', variant: 'primary', onClick: exit }));
    }
    if (old) old.replaceWith(barEl); else vp.container.append(barEl);
  }
  function inspector() {
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...kids.filter(Boolean));
    if (draw) return [sec(h('span.grow', h('span.row', icon('spline', 14), ' Drawing a curve')), h('div.small.muted', 'Click in the view to place points. Ground draws flat paths; Upright draws standing profiles (draw a vase’s outline to the right of the middle line, then Revolve). On shapes draws on their surface.'),
      h('div.small.muted', `${draw.pts.length} point${draw.pts.length === 1 ? '' : 's'} so far.`), h('div.row.wrap', button({ icon: 'check', label: 'Done', size: 'sm', variant: 'primary', onClick: () => finishDraw(false) }), button({ icon: 'circle', label: 'Close the curve', size: 'sm', onClick: () => finishDraw(true) })))];
    const r = rec(); if (!r) return []; const c = r.curve; const out = [sec(h('span.grow', h('span.row', icon('spline', 14), ' Points of ', h('b', r.name))), h('div.small.muted', 'Click points to select them and move them with the arrows. Double-click the line to add a point.'),
      h('label.row.small', toggle({ value: !!c.closed, onChange: (v) => setCurve('Close curve', { closed: v }) }), 'Closed'), h('label.row.small', toggle({ value: c.smooth !== false, onChange: (v) => setCurve('Smooth curve', { smooth: v }) }), 'Smooth'),
      button({ icon: 'check', label: 'Done', size: 'sm', variant: 'primary', onClick: exit }))];
    if (sel.size === 1) {
      const i = [...sel][0]; const p = pts[i];
      out.push(sec(`Point ${i + 1} of ${pts.length}`, h('div.cm-xyz', h('span.small.muted', 'Position'), ...[0, 1, 2].map((a) => num({ value: r4(p[a]), step: 0.05, title: 'XYZ'[a], onChange: (v) => { pts[i][a] = v; save('Move curve point'); syncOverlay(); } })))));
    } else if (sel.size) out.push(sec(`${sel.size} points selected`, h('div.small.muted', 'Move them together with the arrows, or press Delete.')));
    else out.push(sec(`${pts.length} points`, slider({ label: 'Thickness', min: 0, max: 0.5, step: 0.005, value: c.tube || 0, format: (v) => (v ? `${Math.round(v * 1000) / 10} cm` : 'Line'), onChange: (v) => setCurve('Curve thickness', { tube: v }) }).el));
    return out;
  }
  function refresh() { if (!id) return; const r = rec(); if (!r || r.type !== 'curve') { exit(); return; } if (!drag) { pts = r.curve.points.map((p) => p.slice()); sel = new Set([...sel].filter((i) => i < pts.length)); } syncOverlay(); bar(); }

  const api = {
    name: 'curve', get active() { return !!(draw || id); }, get drawing() { return !!draw; }, get id() { return id; }, get selection() { return [...sel]; }, get points() { return draw ? draw.pts.map((p) => p.slice()) : pts.map((p) => p.slice()); },
    startDraw, finishDraw, enter, exit, key, inspector, refresh, tool, timelineKeys: false,
    /** Select points by number (tests and the AI). */
    setSelection(list) { setSel(new Set(list.filter((i) => i >= 0 && i < pts.length))); },
    /** Move the selected points by d (world units, tests and the AI). */
    moveSelected(d) { const inv = worldMatrix().invert(); const wm = worldMatrix(); for (const i of sel) { const v = new THREE.Vector3(...pts[i]).applyMatrix4(wm).add(new THREE.Vector3(...d)).applyMatrix4(inv); pts[i] = v.toArray(); } save('Move curve points'); syncOverlay(); },
    insertPoint(i, p) { pts.splice(i, 0, p.slice()); save('Add curve point'); syncOverlay(); },
    deleteSelected: removeSelected,
  };
  return api;
}
