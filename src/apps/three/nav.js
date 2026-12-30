// Camera controls in the editor viewport, in the style of other editors people may know.
// "enterprise" keeps the usual controls (OrbitControls: drag to orbit, right-drag to pan, scroll to zoom).
// The other schemes take mouse presses before OrbitControls sees them; touch always keeps the usual gestures.
import * as THREE from 'three';

export const NAV_SCHEMES = {
  enterprise: { label: 'Enterprise', hint: 'Drag to orbit · Right-drag to pan · Scroll to zoom · Click to select',
    help: [['Drag', 'Orbit around the scene'], ['Right-drag', 'Pan'], ['Scroll', 'Zoom'], ['Click', 'Select'], ['Double-click', 'Frame an object']] },
  unity: { label: 'Unity-style', hint: 'Alt+drag to orbit · Middle-drag to pan · Right-drag to look, W A S D to fly · Drag to select a box',
    help: [['Alt + drag', 'Orbit'], ['Middle-drag', 'Pan'], ['Alt + right-drag', 'Zoom'], ['Right-drag', 'Look around'], ['Right-drag + W A S D, Q E', 'Fly (Shift: faster, scroll: speed)'], ['Drag', 'Select with a box'], ['Q', 'View tool: drag to pan']] },
  unreal: { label: 'Unreal-style', hint: 'Drag to move · Right-drag to look, W A S D to fly · Middle-drag to pan · Alt+drag to orbit',
    help: [['Drag', 'Move forward and back, turn'], ['Right-drag', 'Look around'], ['Right-drag + W A S D, Q E', 'Fly (scroll: speed)'], ['Middle-drag', 'Pan'], ['Left + right drag', 'Move up and down'], ['Alt + drag', 'Orbit'], ['Alt + right-drag', 'Zoom'], ['Ctrl + Alt + drag', 'Select with a box']] },
  studio: { label: 'Studio', hint: 'Alt+drag to tumble · Alt+middle-drag to track · Alt+right-drag to dolly · Drag to select · Right-click for the radial menu',
    help: [['Alt + drag', 'Tumble (orbit around the view’s center)'], ['Alt + middle-drag, or middle-drag', 'Track (pan)'], ['Alt + right-drag', 'Dolly (move in and out)'], ['Scroll', 'Zoom toward the pointer'], ['Drag', 'Select with a box (Shift adds, Ctrl takes away)'], ['Right-click or right-drag', 'Radial menu: what to select and edit'], ['F  /  A', 'Frame the selection  /  everything'], ['Space (tap)', 'The view under the pointer fills the panel, or goes back']] },
  godot: { label: 'Godot-style', hint: 'Middle-drag to orbit · Shift+middle-drag to pan · Right-drag to look, W A S D to fly · Drag to select a box',
    help: [['Middle-drag', 'Orbit'], ['Shift + middle-drag', 'Pan'], ['Ctrl + middle-drag', 'Zoom'], ['Right-drag', 'Look around'], ['Right-drag + W A S D, Q E', 'Fly (Shift: faster, scroll: speed)'], ['Drag', 'Select with a box'], ['Alt + drag', 'Orbit (no middle button)']] },
};
export const NAV_SPEEDS = [0.5, 1, 2, 4, 8, 16, 32, 64]; // meters per second for camera speed 1..8

const FLY = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyE: 'u', KeyQ: 'd', ShiftLeft: 'fast', ShiftRight: 'fast' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * opts: { selectable(id) -> bool, onMarquee(ids, additive), onSpeed(level) }
 * Returns the controller the viewport asks first about each press (vp.nav).
 */
/** Whether an object is in a selection box: at least half of it on screen is inside (so dragging across the floor does not pick the floor). */
function inBox(s, m) {
  if (!s) return false;
  const w = s.x1 - s.x0, hh = s.y1 - s.y0;
  if (w < 1 && hh < 1) return s.x0 >= m.x0 && s.x0 <= m.x1 && s.y0 >= m.y0 && s.y0 <= m.y1; // a light or an empty: its point
  const ix = Math.max(0, Math.min(s.x1, m.x1) - Math.max(s.x0, m.x0)), iy = Math.max(0, Math.min(s.y1, m.y1) - Math.max(s.y0, m.y0));
  return ix * iy >= 0.5 * Math.max(1, w) * Math.max(1, hh);
}
export function attachNav(vp, opts = {}) {
  let cam = vp.camera; const orbit = vp.orbit, canvas = vp.renderer.domElement, box = vp.container; // cam: the 3D or the 2D camera, whichever the view uses
  let scheme = 'enterprise', drag = null, level = 4, raf = 0, last = 0, speedTip = null, speedTimer = 0;
  const held = new Set();
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), sph = new THREE.Spherical();

  /* ---------- Camera moves ---------- */
  const changed = () => { orbit.dispatchEvent({ type: 'change' }); vp.request(); };
  const speed = () => NAV_SPEEDS[level - 1];
  function orbitBy(dx, dy) { // turn the camera around the point it looks at
    if (cam.isOrthographicCamera) return; // flat side views do not turn
    const k = (2 * Math.PI) / Math.max(1, canvas.clientHeight); // the height of the view under the pointer
    v1.subVectors(cam.position, orbit.target); sph.setFromVector3(v1);
    sph.theta -= dx * k; sph.phi = clamp(sph.phi - dy * k, 0.02, Math.PI - 0.02);
    v1.setFromSpherical(sph); cam.position.copy(orbit.target).add(v1); changed();
  }
  function lookBy(dx, dy) { // turn the camera where it stands
    const dist = Math.max(0.5, cam.position.distanceTo(orbit.target));
    v1.subVectors(orbit.target, cam.position).normalize(); sph.setFromVector3(v1);
    sph.theta -= dx * 0.0035; sph.phi = clamp(sph.phi + dy * 0.0035, 0.03, Math.PI - 0.03);
    v1.setFromSpherical(sph); orbit.target.copy(cam.position).addScaledVector(v1, dist); changed();
  }
  function panBy(dx, dy) { // slide the camera so the scene follows the pointer
    const dist = cam.position.distanceTo(orbit.target);
    const perPx = cam.isOrthographicCamera ? (cam.top - cam.bottom) / cam.zoom / Math.max(1, canvas.clientHeight) : (2 * dist * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(1, canvas.clientHeight);
    cam.updateMatrix(); v1.setFromMatrixColumn(cam.matrix, 0).multiplyScalar(-dx * perPx); v2.setFromMatrixColumn(cam.matrix, 1).multiplyScalar(dy * perPx);
    v1.add(v2); cam.position.add(v1); orbit.target.add(v1); changed();
  }
  function dollyBy(amount) { // closer (positive) or farther from the point it looks at
    if (cam.isOrthographicCamera) { cam.zoom = clamp(cam.zoom * Math.exp(amount), 0.02, 60); cam.updateProjectionMatrix(); changed(); return; } // 2D: zoom in and out
    v1.subVectors(cam.position, orbit.target); const len = v1.length();
    v1.setLength(clamp(len * Math.exp(-amount), 0.05, 1500)); cam.position.copy(orbit.target).add(v1); changed();
  }
  function moveBy(fwd, right, up) { // move the camera and the point it looks at together
    cam.updateMatrix(); v1.subVectors(orbit.target, cam.position).normalize().multiplyScalar(fwd);
    v2.setFromMatrixColumn(cam.matrix, 0).multiplyScalar(right); v1.add(v2); v1.y += up;
    cam.position.add(v1); orbit.target.add(v1); changed();
  }
  function walkBy(dx, dy) { // Unreal-style left-drag: up and down moves along the ground, sideways turns
    v1.subVectors(orbit.target, cam.position); v1.y = 0; if (v1.lengthSq() < 1e-8) v1.set(0, 0, -1); v1.normalize().multiplyScalar(-dy * speed() * 0.012);
    cam.position.add(v1); orbit.target.add(v1); lookBy(dx, 0);
  }

  /* ---------- Flying with the keyboard while the right button is held ---------- */
  function flyFrame(t) {
    raf = 0; if (!drag || drag.mode !== 'look') return;
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 1 / 60); last = t;
    const f = (held.has('f') ? 1 : 0) - (held.has('b') ? 1 : 0), r = (held.has('r') ? 1 : 0) - (held.has('l') ? 1 : 0), u = (held.has('u') ? 1 : 0) - (held.has('d') ? 1 : 0);
    if (f || r || u) { const s = speed() * (held.has('fast') ? 3 : 1) * dt / Math.hypot(f, r, u); moveBy(f * s, r * s, u * s); drag.moved = true; started(); }
    raf = requestAnimationFrame(flyFrame);
  }
  function keydown(e) {
    const k = FLY[e.code]; if (!k) return;
    if (k === 'fast') { held.add(k); return; }
    if (!drag || drag.mode !== 'look' || e.ctrlKey || e.metaKey || e.altKey) return;
    held.add(k); e.preventDefault(); e.stopPropagation(); // W, E and R fly instead of picking a tool
  }
  const keyup = (e) => { const k = FLY[e.code]; if (k) held.delete(k); };
  const blur = () => { held.clear(); if (drag) end(null); };
  addEventListener('keydown', keydown, true); addEventListener('keyup', keyup, true); addEventListener('blur', blur);
  const noAutoScroll = (e) => { if (e.button === 1 && scheme !== 'enterprise') e.preventDefault(); };
  canvas.addEventListener('mousedown', noAutoScroll);

  /* ---------- Presses ---------- */
  function startMode(e) {
    const b = e.button, alt = e.altKey, ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey, tool = !!vp.tool;
    if (vp.is2D) { // a flat world: every camera move pans, Alt+right-drag zooms, and a drag on empty space selects with a box
      if (b === 0) return alt || vp.navTool === 'hand' ? 'pan' : tool ? null : 'pick';
      return b === 2 && alt ? 'dolly' : 'pan';
    }
    if (scheme === 'unity') {
      if (b === 0) return alt ? 'orbit' : vp.navTool === 'hand' ? 'pan' : tool ? null : 'pick';
      if (b === 1) return 'pan';
      if (b === 2) return alt ? 'dolly' : 'look';
    } else if (scheme === 'unreal') {
      if (b === 0) return ctrl && alt ? (tool ? null : 'pick') : alt ? 'orbit' : 'walk';
      if (b === 1) return 'pan';
      if (b === 2) return alt ? 'dolly' : 'look';
    } else if (scheme === 'studio') {
      if (b === 0) return alt ? 'orbit' : vp.navTool === 'hand' ? 'pan' : tool ? null : 'pick';
      if (b === 1) return 'pan';
      if (b === 2) return alt ? 'dolly' : opts.onRadial ? 'radial' : null;
    } else if (scheme === 'godot') {
      if (b === 0) return alt ? 'orbit' : tool ? null : 'pick';
      if (b === 1) return shift ? 'pan' : ctrl ? 'dolly' : 'orbit';
      if (b === 2) return 'look';
    }
    return null;
  }
  function down(e) {
    if (scheme === 'enterprise' || e.pointerType !== 'mouse' || drag) return false;
    cam = vp.camera;
    if (e.button === 0 && !e.altKey && vp.gizmo.enabled && vp.gizmo.object && vp.gizmo.axis) return false; // a gizmo handle moves the object
    const mode = startMode(e); if (!mode) return false;
    let radial = null; if (mode === 'radial') { radial = opts.onRadial(e, vp.pick(e)); if (!radial) return false; } // a menu around the pointer: release over a choice
    drag = { id: e.pointerId, button: e.button, mode, x: e.clientX, y: e.clientY, dist: 0, moved: false, started: false, marquee: null, locked: false, radial };
    try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer already went away */ }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel);
    if (mode === 'pan') box.style.cursor = 'grabbing';
    if (mode === 'look') { last = 0; if (!raf) raf = requestAnimationFrame(flyFrame); }
    return true;
  }
  function started() { if (!drag || drag.started) return; drag.started = true; orbit.dispatchEvent({ type: 'start' }); }
  function move(e) {
    if (!drag || (e.pointerId !== drag.id && !drag.locked)) return;
    const dx = e.movementX || 0, dy = e.movementY || 0;
    drag.dist += Math.abs(dx) + Math.abs(dy);
    if (drag.radial) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true; drag.radial.move?.(e); return; }
    if (!drag.moved) { if (drag.dist <= 4 && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= 4) return; drag.moved = true; }
    let mode = drag.mode;
    if (scheme === 'unreal' && mode !== 'pick' && !vp.is2D) { const bs = e.buttons; mode = drag.mode = (bs & 3) === 3 ? 'pedestal' : bs & 4 ? 'pan' : bs & 1 ? (e.altKey ? 'orbit' : 'walk') : bs & 2 ? (e.altKey ? 'dolly' : 'look') : mode; }
    if (mode === 'pick') return marqueeTo(e);
    started();
    if (mode === 'look' && !raf) { last = 0; raf = requestAnimationFrame(flyFrame); }
    if (mode === 'look' && !drag.locked && canvas.requestPointerLock) { drag.locked = true; try { const p = canvas.requestPointerLock(); p?.catch?.(() => { if (drag) drag.locked = false; }); } catch { drag.locked = false; } }
    if (mode === 'orbit') orbitBy(dx, dy);
    else if (mode === 'pan') panBy(dx, dy);
    else if (mode === 'dolly') dollyBy((dx - dy) * 0.006);
    else if (mode === 'look') lookBy(dx, dy);
    else if (mode === 'walk') walkBy(dx, dy);
    else if (mode === 'pedestal') moveBy(0, dx * speed() * 0.012, -dy * speed() * 0.012);
  }
  function marqueeTo(e) {
    const r = box.getBoundingClientRect();
    if (!drag.marquee) { drag.marquee = document.createElement('div'); drag.marquee.className = 'nav-marquee'; box.append(drag.marquee); box.style.cursor = 'crosshair'; }
    const x0 = Math.min(drag.x, e.clientX), y0 = Math.min(drag.y, e.clientY), x1 = Math.max(drag.x, e.clientX), y1 = Math.max(drag.y, e.clientY);
    drag.rect = { x0, y0, x1, y1 };
    Object.assign(drag.marquee.style, { left: x0 - r.left + 'px', top: y0 - r.top + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
  }
  function up(e) { if (!drag || (e.pointerId !== drag.id && !drag.locked)) return; end(e); }
  function cancel() { if (drag) end(null); }
  function end(e) {
    const d = drag; drag = null;
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel);
    try { canvas.releasePointerCapture(d.id); } catch { }
    if (d.locked && document.pointerLockElement === canvas) document.exitPointerLock?.();
    box.style.cursor = ''; if (raf) { cancelAnimationFrame(raf); raf = 0; }
    for (const k of [...held]) if (k !== 'fast') held.delete(k);
    if (d.radial) { d.radial.up?.(e, d.moved); return; }
    if (d.marquee) {
      d.marquee.remove(); const m = d.rect; const ids = [];
      if (m) for (const id of vp.objects.keys()) { if (opts.selectable && !opts.selectable(id)) continue; if (inBox(vp.screenRect(id), m)) ids.push(id); }
      opts.onMarquee?.(ids, !!(e && (e.shiftKey || e.ctrlKey || e.metaKey)));
    } else if (e && !d.moved && d.button !== 1) {
      vp.click({ button: d.button, clientX: d.x, clientY: d.y, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, preventDefault() { }, stopPropagation() { } });
    }
    if (d.started) orbit.dispatchEvent({ type: 'end' });
  }

  /* ---------- Scroll ---------- */
  function wheel(e) {
    if (scheme === 'enterprise' || !drag || drag.mode !== 'look') return false;
    setLevel(level + (e.deltaY < 0 ? 1 : -1), true); return true; // while flying, scrolling sets the camera speed
  }
  function setLevel(n, show) {
    level = clamp(Math.round(n), 1, NAV_SPEEDS.length); opts.onSpeed?.(level);
    if (!show) return;
    if (!speedTip) { speedTip = document.createElement('div'); speedTip.className = 'nav-speed'; }
    speedTip.textContent = `Camera speed ${level}`; box.append(speedTip); clearTimeout(speedTimer); speedTimer = setTimeout(() => speedTip.remove(), 900);
  }

  const nav = {
    get scheme() { return scheme; },
    setScheme(id) { if (drag) end(null); scheme = NAV_SCHEMES[id] ? id : 'enterprise'; vp.request(); },
    /** A radial menu for a right-press in the Studio scheme: fn(event, pickedId) returns { move, up } or null. */
    setRadial(fn) { opts.onRadial = fn || null; },
    get flying() { return !!drag && drag.mode === 'look'; }, get busy() { return !!drag; },
    get speed() { return level; }, setSpeed: (n) => setLevel(n, false),
    down, wheel,
    dispose() { if (drag) end(null); removeEventListener('keydown', keydown, true); removeEventListener('keyup', keyup, true); removeEventListener('blur', blur); canvas.removeEventListener('mousedown', noAutoScroll); },
  };
  vp.nav = nav;
  return nav;
}

export const NAV_CSS = `
.nav-marquee { position: absolute; z-index: 4; border: 1px solid var(--accent); background: color-mix(in srgb, var(--accent) 16%, transparent); pointer-events: none; }
.nav-speed { position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%); z-index: 4; background: rgba(15,16,20,.78); color: #fff; font: 600 13px var(--font, sans-serif); padding: 6px 12px; border-radius: 8px; pointer-events: none; }
`;
