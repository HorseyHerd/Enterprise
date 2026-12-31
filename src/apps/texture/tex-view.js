// Enterprise Texture: the view. One canvas shows the model in 3D and, beside it, its texture laid out flat, each with
// its own camera. The model wears the finished maps under studio lighting, or shows one map at a time (roughness,
// height, the baked shadows, edges, layout pieces...). Navigation: Alt or the right button turns the view, the
// middle button moves it, the wheel zooms, Shift with the right button turns the lighting; on touch, two fingers
// turn and pinch, three fingers move. The left button and one finger belong to the tool in use.
import * as THREE from 'three';
import { setupEnvironment, ENV_PRESETS, TONE_MAPPINGS } from '../three/build.js';

/** What the view can show. */
export const VIEW_CHANNELS = [
  { id: 'material', label: 'Material', mode: 0, key: '1' }, { id: 'color', label: 'Color', mode: 1, key: '2' }, { id: 'rough', label: 'Roughness', mode: 2, key: '3' },
  { id: 'metal', label: 'Metal', mode: 3, key: '4' }, { id: 'height', label: 'Height', mode: 4, key: '5' }, { id: 'normal', label: 'Normal', mode: 5, key: '6' },
  { id: 'emit', label: 'Glow', mode: 6 }, { id: 'alpha', label: 'Opacity', mode: 7 },
  { id: 'ao', label: 'Baked shadows (ambient occlusion)', mode: 8, baked: true }, { id: 'curv', label: 'Baked edges and creases', mode: 9, baked: true },
  { id: 'thick', label: 'Baked thickness', mode: 10, baked: true }, { id: 'ids', label: 'Texture layout pieces', mode: 11, baked: true }, { id: 'parts', label: 'Separate parts', mode: 12, baked: true },
  { id: 'mask', label: 'Selected layer’s mask', mode: 13 }, { id: 'checker', label: 'Checker (shows stretching)', mode: 14 },
];
export const channelView = (id) => VIEW_CHANNELS.find((c) => c.id === id) || VIEW_CHANNELS[0];
/** Lighting for looking at materials (a subset of the 3D app's, plus how bright and which way it comes from). */
export const LIGHTS = ['softbox', 'studio', 'daylight', 'sunset', 'night', 'white'].map((id) => ({ id, label: ENV_PRESETS[id].label }));
export const LOOKS = [{ id: 'neutral', label: 'Neutral (true colors)' }, { id: 'filmic', label: 'Filmic' }, { id: 'soft', label: 'Soft film' }];

const CHAN_VERT = /* glsl */`
varying vec2 vUv; varying vec3 vN;
void main() { vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CHAN_FRAG = /* glsl */`
uniform sampler2D tC, tO, tN, tE, tH, tM1, tM2, tK; uniform float uMode, uLit, uHasK;
varying vec2 vUv; varying vec3 vN;
vec3 srgb(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 idColor(float id) { float h = fract(id * 0.6180339 + 0.11); return 0.55 + 0.4 * cos(6.2831853 * (h + vec3(0.0, 0.33, 0.67))); }
void main() {
  int m = int(uMode + 0.5); vec3 c = vec3(0.5);
  if (m == 1) c = srgb(texture2D(tC, vUv).rgb);
  else if (m == 2) c = vec3(texture2D(tO, vUv).g);
  else if (m == 3) c = vec3(texture2D(tO, vUv).b);
  else if (m == 4) c = texture2D(tH, vUv).rgb;
  else if (m == 5) c = texture2D(tN, vUv).rgb;
  else if (m == 6) c = srgb(texture2D(tE, vUv).rgb);
  else if (m == 7) c = vec3(texture2D(tC, vUv).a);
  else if (m == 8) c = vec3(texture2D(tM1, vUv).w);
  else if (m == 9) { float k = texture2D(tM2, vUv).x; c = k > 0.0 ? mix(vec3(0.5), vec3(1.0, 0.66, 0.3), k) : mix(vec3(0.5), vec3(0.22, 0.45, 1.0), -k); }
  else if (m == 10) c = vec3(texture2D(tM2, vUv).y);
  else if (m == 11) c = texture2D(tM2, vUv).x > -2.0 ? idColor(texture2D(tM2, vUv).z) : vec3(0.0);
  else if (m == 12) c = idColor(texture2D(tM2, vUv).w * 1.37 + 0.21);
  else if (m == 13) c = uHasK > 0.5 ? srgb(texture2D(tK, vUv).rgb) : vec3(1.0);
  else if (m == 14) { vec2 g = floor(vUv * 24.0); float ch = mod(g.x + g.y, 2.0); c = mix(vec3(0.27, 0.3, 0.36), vec3(0.86, 0.87, 0.9), ch); vec2 big = floor(vUv * 4.0); c *= 0.82 + 0.18 * idColor(big.x * 4.0 + big.y); }
  if (uLit > 0.5) { float l = 0.6 + 0.4 * max(dot(normalize(vN), normalize(vec3(0.3, 0.55, 0.78))), 0.0); c *= l; }
  gl_FragColor = vec4(c, 1.0);
}`;
const placeholder = (v) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1, THREE.RGBAFormat); t.needsUpdate = true; return t; };

/** The view of an open texture job. host: the element it fills. */
export function createView(host, { onContextLost, onTool, onHover, onLeave, onCamera, getTool } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = 'tex-canvas'; canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Model and texture view');
  host.appendChild(canvas);
  const cursor = document.createElement('div'); cursor.className = 'tex-cursor'; host.appendChild(cursor);
  const divider = document.createElement('div'); divider.className = 'tex-divider'; divider.title = 'Drag to resize the 3D and flat views'; host.appendChild(divider);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onContextLost?.(); });
  const blank = { c: placeholder([128, 128, 128, 255]), o: placeholder([255, 128, 0, 255]), n: placeholder([128, 128, 255, 255]), e: placeholder([0, 0, 0, 255]), h: placeholder([128, 128, 128, 255]) };

  /* ---------------- the 3D scene ---------------- */
  const scene = new THREE.Scene(); const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 1000);
  const nav = { target: new THREE.Vector3(), radius: 2, theta: 0.6, phi: 1.15, envRot: 0 };
  let env = null, light = 'softbox', look = 'neutral', exposure = 1;
  function applyEnv() {
    env = setupEnvironment(scene, renderer, { env: light, toneMapping: look, exposure, shadows: false }, env);
    scene.environmentRotation?.set(0, nav.envRot, 0); scene.backgroundRotation?.set(0, nav.envRot, 0);
    request();
  }
  let mesh = null, model = null, physMats = [], chanMats = [], channel = 'material';
  const makeChanMat = (lit) => new THREE.ShaderMaterial({ vertexShader: CHAN_VERT, fragmentShader: CHAN_FRAG, side: THREE.DoubleSide,
    uniforms: { tC: { value: blank.c }, tO: { value: blank.o }, tN: { value: blank.n }, tE: { value: blank.e }, tH: { value: blank.h }, tM1: { value: blank.c }, tM2: { value: blank.e }, tK: { value: blank.c }, uMode: { value: 1 }, uLit: { value: lit ? 1 : 0 }, uHasK: { value: 0 } } });

  /* ---------------- the flat (2D) scene ---------------- */
  const scene2 = new THREE.Scene(); scene2.background = new THREE.Color('#15171b');
  const cam2 = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10); const flat = { cx: 0.5, cy: 0.5, zoom: 300, si: 0, wire: true, fitted: false };
  const back2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x23262c })); back2.position.set(0.5, 0.5, -1); scene2.add(back2);
  const chan2 = makeChanMat(false); const quad2 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), chan2); quad2.position.set(0.5, 0.5, 0); scene2.add(quad2);
  const frame2 = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)), new THREE.LineBasicMaterial({ color: 0x5a6070 })); frame2.position.set(0.5, 0.5, 0.5); scene2.add(frame2);
  let wire2 = null; const wireMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, depthTest: false });

  /* ---------------- layout of the two views ---------------- */
  let split = 'both', ratio = 0.6, W = 1, H = 1;
  function rects() {
    if (split === '3d') return { r3: { x: 0, y: 0, w: W, h: H }, r2: null };
    if (split === '2d') return { r3: null, r2: { x: 0, y: 0, w: W, h: H } };
    const narrow = W < 640 && H > W; // phones held upright: one above the other
    if (narrow) { const h3 = Math.round(H * ratio); return { r3: { x: 0, y: 0, w: W, h: h3 }, r2: { x: 0, y: h3 + 1, w: W, h: H - h3 - 1 }, vertical: true }; }
    const w3 = Math.round(W * ratio); return { r3: { x: 0, y: 0, w: w3, h: H }, r2: { x: w3 + 1, y: 0, w: W - w3 - 1, h: H } };
  }
  function placeDivider() {
    const R = rects(); divider.style.display = R.r3 && R.r2 ? '' : 'none'; if (!(R.r3 && R.r2)) return;
    divider.classList.toggle('vertical', !!R.vertical);
    if (R.vertical) Object.assign(divider.style, { left: '0px', top: R.r3.h - 3 + 'px', width: W + 'px', height: '7px' }); else Object.assign(divider.style, { left: R.r3.w - 3 + 'px', top: '0px', width: '7px', height: H + 'px' });
  }
  function resize() {
    const r = host.getBoundingClientRect(); W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false); canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; placeDivider(); request();
  }
  const ro = new ResizeObserver(() => resize()); ro.observe(host);
  divider.addEventListener('pointerdown', (e) => {
    e.preventDefault(); divider.setPointerCapture(e.pointerId); const R = rects(); const vertical = !!R.vertical;
    const move = (ev) => { const r = host.getBoundingClientRect(); ratio = THREE.MathUtils.clamp(vertical ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width, 0.15, 0.85); placeDivider(); request(); };
    const up = () => { divider.removeEventListener('pointermove', move); divider.removeEventListener('pointerup', up); divider.removeEventListener('pointercancel', up); onCamera?.(); };
    divider.addEventListener('pointermove', move); divider.addEventListener('pointerup', up); divider.addEventListener('pointercancel', up);
  });

  /* ---------------- cameras ---------------- */
  function applyNav() {
    const r = nav.radius; const sp = Math.sin(nav.phi);
    camera.position.set(nav.target.x + r * sp * Math.sin(nav.theta), nav.target.y + r * Math.cos(nav.phi), nav.target.z + r * sp * Math.cos(nav.theta));
    camera.up.set(0, 1, 0); camera.lookAt(nav.target);
    const d = model ? model.diag : 2; camera.near = Math.max(r * 0.01, d * 0.002); camera.far = r + d * 20; camera.updateProjectionMatrix();
  }
  function frame(box = model?.box) {
    if (!box) return; const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()); const R = rects().r3 || { w: W, h: H };
    const fov = camera.fov * Math.PI / 180, aspect = R.w / Math.max(1, R.h); const rad = Math.max(s.length() / 2, 1e-4);
    const fit = rad / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * aspect)) / 2);
    nav.target.copy(c); nav.radius = fit * 1.08; applyNav(); request(); onCamera?.();
  }
  function frameFlat() { const R = rects().r2; if (!R) return; flat.zoom = Math.min(R.w, R.h) * 0.92; flat.cx = 0.5; flat.cy = 0.5; flat.fitted = true; request(); }
  function applyFlatCam(R) {
    const hw = R.w / 2 / flat.zoom, hh = R.h / 2 / flat.zoom;
    cam2.left = flat.cx - hw; cam2.right = flat.cx + hw; cam2.top = flat.cy + hh; cam2.bottom = flat.cy - hh; cam2.updateProjectionMatrix();
  }
  const orbit = (dx, dy) => { nav.theta -= dx * 0.0085; nav.phi = THREE.MathUtils.clamp(nav.phi - dy * 0.0085, 0.02, Math.PI - 0.02); applyNav(); };
  function pan(dx, dy, R) {
    const scale = 2 * nav.radius * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, R.h);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    nav.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale); applyNav();
  }
  function dolly(f, toward = null) {
    const before = nav.radius; const min = (model?.diag || 1) * 0.02, max = (model?.diag || 1) * 30;
    nav.radius = THREE.MathUtils.clamp(nav.radius * f, min, max);
    if (toward) nav.target.lerp(toward, 1 - nav.radius / before); // zoom toward the point under the cursor
    applyNav();
  }
  /** A point at the target's depth under a screen position (for zooming toward the cursor). */
  function pointAtDepth(ndc) {
    const ray = rayAt(ndc); const n = camera.getWorldDirection(new THREE.Vector3()); const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, nav.target);
    return ray.intersectPlane(plane, new THREE.Vector3());
  }
  function rayAt(ndc) { const rc = new THREE.Raycaster(); rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera); return rc.ray; }

  /* ---------------- pointer input ---------------- */
  function where(e) {
    const r = canvas.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; const R = rects();
    const inside = (q) => q && x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
    if (inside(R.r3)) { const q = R.r3; return { pane: '3d', x, y, rect: q, ndc: { x: ((x - q.x) / q.w) * 2 - 1, y: -((y - q.y) / q.h) * 2 + 1 } }; }
    if (inside(R.r2)) { const q = R.r2; return { pane: '2d', x, y, rect: q, uv: { u: flat.cx + (x - q.x - q.w / 2) / flat.zoom, v: flat.cy - (y - q.y - q.h / 2) / flat.zoom } }; }
    return null;
  }
  const pointers = new Map(); let drag = null; // drag: { kind: 'tool' | 'orbit' | 'pan' | 'zoom' | 'light' | 'multi', pane, ... }
  function multiState() { const ps = [...pointers.values()]; const cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length; const d = ps.length > 1 ? Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y) : 0; return { n: ps.length, cx, cy, d }; }
  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus({ preventScroll: true }); const w = where(e); if (!w) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    try { canvas.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
    if (e.pointerType === 'touch' && pointers.size >= 2) { // two or three fingers: navigate (and cancel a stroke just started)
      if (drag?.kind === 'tool') onTool?.('cancel', e, w);
      drag = { kind: 'multi', pane: drag?.pane || w.pane, rect: w.rect, ...multiState() }; e.preventDefault(); return;
    }
    const tool = getTool?.() || 'navigate';
    let kind = null;
    if (e.button === 0 && !e.altKey) kind = tool === 'navigate' ? (w.pane === '3d' ? 'orbit' : 'pan') : 'tool';
    else if (e.button === 0 && e.altKey) kind = w.pane === '3d' ? 'orbit' : 'pan';
    else if (e.button === 1) kind = 'pan';
    else if (e.button === 2) kind = e.shiftKey && w.pane === '3d' ? 'light' : e.altKey ? 'zoom' : w.pane === '3d' ? 'orbit' : 'pan';
    if (!kind) return;
    drag = { kind, pane: w.pane, rect: w.rect, x: e.clientX, y: e.clientY, moved: 0 };
    if (kind === 'tool') onTool?.('down', e, w);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; }
    const w = where(e);
    if (!drag) { if (w) onHover?.(e, w); else onLeave?.(); return; }
    if (drag.kind === 'multi') {
      if (!pointers.has(e.pointerId)) return; const m = multiState(); const dx = m.cx - drag.cx, dy = m.cy - drag.cy;
      if (drag.pane === '3d') {
        if (m.n >= 3) pan(dx, dy, drag.rect); else orbit(dx, dy);
        if (m.n >= 2 && drag.d > 0 && m.d > 0) dolly(drag.d / m.d);
      } else { flat.cx -= dx / flat.zoom; flat.cy += dy / flat.zoom; if (m.n >= 2 && drag.d > 0 && m.d > 0) flat.zoom = THREE.MathUtils.clamp(flat.zoom * m.d / drag.d, 20, 40000); }
      Object.assign(drag, m); request(); return;
    }
    if (drag.kind === 'tool') { onTool?.('move', e, w || { pane: drag.pane, outside: true }); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.pane === '2d') {
      if (drag.kind === 'zoom') flat.zoom = THREE.MathUtils.clamp(flat.zoom * Math.exp(dx * 0.01), 20, 40000); else { flat.cx -= dx / flat.zoom; flat.cy += dy / flat.zoom; }
    } else if (drag.kind === 'orbit') orbit(dx, dy);
    else if (drag.kind === 'pan') pan(dx, dy, drag.rect);
    else if (drag.kind === 'zoom') dolly(Math.exp(-dx * 0.008));
    else if (drag.kind === 'light') { nav.envRot += dx * 0.01; scene.environmentRotation?.set(0, nav.envRot, 0); scene.backgroundRotation?.set(0, nav.envRot, 0); }
    request();
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (!drag) return;
    if (drag.kind === 'multi') { if (pointers.size < 2) { drag = null; onCamera?.(); } else Object.assign(drag, multiState()); return; }
    const k = drag.kind; drag = null;
    if (k === 'tool') onTool?.(e.type === 'pointercancel' ? 'cancel' : 'up', e, where(e) || {}); else onCamera?.();
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { if (!drag) onLeave?.(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    const w = where(e); if (!w) return; e.preventDefault();
    const f = Math.exp((e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) * 0.0012);
    if (w.pane === '3d') { dolly(f, f < 1 ? pointAtDepth(w.ndc) : null); onCamera?.(); }
    else { const before = w.uv; flat.zoom = THREE.MathUtils.clamp(flat.zoom / f, 20, 40000); const after = where(e).uv; flat.cx += before.u - after.u; flat.cy += before.v - after.v; }
    request(); if (w) onHover?.(e, where(e));
  }, { passive: false });

  /* ---------------- drawing ---------------- */
  let raf = 0; const afterDraw = [];
  function request() { if (!raf) raf = requestAnimationFrame(draw); }
  function draw() {
    raf = 0; const R = rects();
    if (R.r3 && (R.r3.w < 1 || R.r3.h < 1)) R.r3 = null; if (R.r2 && (R.r2.w < 1 || R.r2.h < 1)) R.r2 = null; // hidden or squeezed to nothing: skip that pane
    if (!R.r3 && !R.r2) { while (afterDraw.length) afterDraw.shift()(); return; }
    renderer.setScissorTest(true);
    if (R.r3) {
      const q = R.r3; renderer.setViewport(q.x, H - q.y - q.h, q.w, q.h); renderer.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      camera.aspect = q.w / Math.max(1, q.h); camera.updateProjectionMatrix(); renderer.render(scene, camera);
    }
    if (R.r2) {
      const q = R.r2; if (!flat.fitted) frameFlat(); applyFlatCam(q);
      renderer.setViewport(q.x, H - q.y - q.h, q.w, q.h); renderer.setScissor(q.x, H - q.y - q.h, q.w, q.h);
      const tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; renderer.render(scene2, cam2); renderer.toneMapping = tm;
    }
    renderer.setScissorTest(false);
    while (afterDraw.length) afterDraw.shift()();
  }

  /* ---------------- the model and its maps ---------------- */
  function setModel(m) {
    if (mesh) { scene.remove(mesh); physMats.forEach((x) => x.dispose()); chanMats.forEach((x) => x.dispose()); }
    model = m; if (!m) { mesh = null; request(); return; }
    physMats = m.sets.map(() => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 1, metalness: 1, emissive: 0xffffff, side: THREE.DoubleSide, map: blank.c, roughnessMap: blank.o, metalnessMap: blank.o, aoMap: blank.o, normalMap: blank.n, emissiveMap: blank.e }));
    chanMats = m.sets.map(() => makeChanMat(true));
    mesh = new THREE.Mesh(m.geometry, channel === 'material' ? physMats : chanMats); mesh.frustumCulled = false; scene.add(mesh);
    setChannel(channel); frame(); request();
  }
  /** Puts a set's finished maps on the model (and the flat view when it shows that set). mesh: the set's baked maps. */
  function setMaps(si, finals, meshMaps, mask = null) {
    const m = physMats[si]; if (!m || !finals) return;
    const [c, o, n, e] = finals.maps.textures;
    if (m.map !== c) { Object.assign(m, { map: c, roughnessMap: o, metalnessMap: o, aoMap: o, normalMap: n, emissiveMap: e }); m.needsUpdate = true; }
    for (const u of [chanMats[si]?.uniforms, si === flat.si ? chan2.uniforms : null]) {
      if (!u) continue; u.tC.value = c; u.tO.value = o; u.tN.value = n; u.tE.value = e; u.tH.value = finals.height.texture;
      if (meshMaps) { u.tM1.value = meshMaps.m1; u.tM2.value = meshMaps.m2; }
      u.tK.value = mask?.maps.textures[0] || blank.c; u.uHasK.value = mask ? 1 : 0;
    }
    request();
  }
  /** How see-through parts show: 'none', 'cutout' (sharp, for leaves and fences) or 'blend' (glass, smoke). */
  function setAlpha(si, mode) {
    const m = physMats[si]; if (!m) return; const cut = mode === 'cutout', blend = mode === 'blend';
    if (m.transparent !== blend || (m.alphaTest > 0) !== cut) { m.transparent = blend; m.alphaTest = cut ? 0.5 : 0; m.depthWrite = !blend; m.needsUpdate = true; request(); }
  }
  function setChannel(id) {
    channel = channelView(id).id; const mode = channelView(channel).mode;
    if (mesh) mesh.material = channel === 'material' ? physMats : chanMats;
    chanMats.forEach((cm) => { cm.uniforms.uMode.value = mode; }); chan2.uniforms.uMode.value = channel === 'material' ? 1 : mode;
    request();
  }
  /** Which set the flat view shows, and its layout lines. */
  function setFlatSet(si) {
    flat.si = si; if (wire2) { scene2.remove(wire2); wire2.geometry.dispose(); wire2 = null; }
    const s = model?.sets[si]; if (!s) { request(); return; }
    const U = model.geometry.attributes.uv.array; const seen = new Set(); const pts = [];
    const key = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
    for (let t = s.start; t < s.start + s.count; t++) for (let k = 0; k < 3; k++) {
      const i = t * 6 + k * 2, j = t * 6 + ((k + 1) % 3) * 2;
      const ka = Math.round(U[i] * 8192) + ',' + Math.round(U[i + 1] * 8192), kb = Math.round(U[j] * 8192) + ',' + Math.round(U[j + 1] * 8192);
      const kk = key(ka, kb); if (seen.has(kk)) continue; seen.add(kk); pts.push(U[i], U[i + 1], 0.2, U[j], U[j + 1], 0.2);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    wire2 = new THREE.LineSegments(g, wireMat); wire2.visible = flat.wire; wire2.renderOrder = 2; scene2.add(wire2);
    const u = chanMats[si]?.uniforms; if (u) for (const k of ['tC', 'tO', 'tN', 'tE', 'tH', 'tM1', 'tM2', 'tK', 'uHasK']) chan2.uniforms[k].value = u[k].value;
    request();
  }

  /* ---------------- brush cursor ---------------- */
  function showCursor(x, y, radius, { erase = false, mask = false } = {}) {
    cursor.style.display = 'block'; const d = Math.max(4, radius * 2);
    Object.assign(cursor.style, { left: x - d / 2 + 'px', top: y - d / 2 + 'px', width: d + 'px', height: d + 'px' });
    cursor.classList.toggle('erase', erase); cursor.classList.toggle('mask', mask);
  }
  const hideCursor = () => { cursor.style.display = 'none'; };

  /** A picture of the 3D view (for thumbnails and saving). */
  function snapshot(w = 512, hh = 512) {
    const rt = new THREE.WebGLRenderTarget(w * 2, hh * 2, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    const cam = camera.clone(); cam.aspect = w / hh; cam.updateProjectionMatrix();
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(prev); // rt's own viewport (setViewport is scaled by the pixel density)
    const px = new Uint8Array(w * 2 * hh * 2 * 4); renderer.readRenderTargetPixels(rt, 0, 0, w * 2, hh * 2, px); rt.dispose();
    const c = document.createElement('canvas'); c.width = w; c.height = hh; const x = c.getContext('2d'); const big = document.createElement('canvas'); big.width = w * 2; big.height = hh * 2;
    const im = new ImageData(w * 2, hh * 2); for (let y = 0; y < hh * 2; y++) im.data.set(px.subarray((hh * 2 - 1 - y) * w * 8, (hh * 2 - y) * w * 8), y * w * 8);
    big.getContext('2d').putImageData(im, 0, 0); x.imageSmoothingQuality = 'high'; x.drawImage(big, 0, 0, w, hh); request();
    return c;
  }

  applyEnv(); resize(); applyNav();
  return {
    renderer, scene, camera, canvas, nav, flat,
    request, frame, frameFlat, setModel, setMaps, setAlpha, setChannel, setFlatSet, showCursor, hideCursor, snapshot, rayAt, rects, where,
    get channel() { return channel; }, get split() { return split; }, get model() { return model; },
    setSplit(v) { split = ['both', '3d', '2d'].includes(v) ? v : 'both'; placeDivider(); flat.fitted = false; request(); },
    setWire(on) { flat.wire = !!on; if (wire2) wire2.visible = flat.wire; request(); },
    setLight(v) { if (!ENV_PRESETS[v]) return; light = v; applyEnv(); },
    setLook(v) { if (!TONE_MAPPINGS[v]) return; look = v; applyEnv(); },
    setExposure(v) { exposure = THREE.MathUtils.clamp(+v || 1, 0.1, 4); applyEnv(); },
    setEnvRotation(rad) { nav.envRot = +rad || 0; scene.environmentRotation?.set(0, nav.envRot, 0); scene.backgroundRotation?.set(0, nav.envRot, 0); request(); },
    get light() { return light; }, get look() { return look; }, get exposure() { return exposure; },
    /** Runs fn once the next frame is drawn. */
    afterDraw: (fn) => { afterDraw.push(fn); request(); },
    /** Camera state to save with the job, and to put back. */
    getCamera: () => ({ target: nav.target.toArray(), radius: nav.radius, theta: nav.theta, phi: nav.phi, envRot: nav.envRot, split, ratio }),
    setCamera(c) {
      if (!c) return; if (Array.isArray(c.target) && c.target.length === 3 && c.target.every(Number.isFinite)) nav.target.fromArray(c.target);
      if (Number.isFinite(c.radius) && c.radius > 0) nav.radius = c.radius; if (Number.isFinite(c.theta)) nav.theta = c.theta; if (Number.isFinite(c.phi)) nav.phi = THREE.MathUtils.clamp(c.phi, 0.02, Math.PI - 0.02);
      if (Number.isFinite(c.envRot)) this.setEnvRotation(c.envRot); if (c.split) split = ['both', '3d', '2d'].includes(c.split) ? c.split : 'both'; if (Number.isFinite(c.ratio)) ratio = THREE.MathUtils.clamp(c.ratio, 0.15, 0.85);
      applyNav(); placeDivider(); request();
    },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); env?.dispose?.(); if (mesh) scene.remove(mesh); physMats.forEach((x) => x.dispose()); chanMats.forEach((x) => x.dispose()); chan2.dispose();
      wire2?.geometry.dispose(); wireMat.dispose(); Object.values(blank).forEach((t) => t.dispose()); renderer.dispose(); canvas.remove(); cursor.remove(); divider.remove();
    },
  };
}
