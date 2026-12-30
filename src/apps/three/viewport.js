// Editor viewport shared by Enterprise 3D and Enterprise Engine.
import * as THREE from 'three';
import { OrbitControls, TransformControls, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, SMAAPass, GTAOPass } from 'three/addons';
import { lensBlurPass } from './lens-blur.js';
import { SENSORS, sensorOf, focalFromFov, blurScale, lensLine } from './lens.js';
import { buildObject, applyTransform, setupEnvironment, applyTimeOfDay, poseAt, DEG, loadFont, geometryKey, hdriTexture, aimAreaLight, lightColor, loadAreaLights, sceneHasAreaLights } from './build.js';
import { animSettings } from './anim.js';
import { setWaterTime } from './fx.js';
import { Flipbook } from './sprites.js';
import { encodePNG } from '../../core/png.js';
import { createMotionViz } from './motion-viz.js';
import { RigDisplay, linkSkins, evaluateRig, hasRig, RIG_TYPES } from './rig.js';
import { syncScatters, followScatters } from './scatter.js';
import { ParticleSim, syncSims, makeFieldHelper } from './particle-sim.js';
import { syncRigid, rigidReady } from './rigid-sim.js';
import { syncCloth, applyCloth, finishCloth } from './cloth-sim.js';

/** Distance from the camera along its view, for depth passes (handles skinned, morphing and instanced meshes like three.js's own depth material). */
const DEPTH_VERT = `
#include <common>
#include <batching_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
varying float vDepth;
void main() {
  #include <batching_vertex>
  #include <skinbase_vertex>
  #include <morphinstance_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vDepth = -mvPosition.z;
}`;

const SIG_KEYS = ['type', 'geometry', 'modifiers', 'smooth', 'material', 'light', 'model', 'clips', 'camera', 'character', 'castShadow', 'receiveShadow', 'sprite', 'tilemap', 'curve', 'skin', 'shapes', 'joint', 'control', 'field'];
// Animated values (keyed color, brightness, field of view…) change every frame: they are set on the live object, never rebuilt
const KEYED_FIELDS = { color: ['material', 'color'], opacity: ['material', 'opacity'], intensity: ['light', 'intensity'], lightColor: ['light', 'color'], kelvin: ['light', 'kelvin'], fov: ['camera', 'fov'], focus: ['camera', 'focus'] };
const sigOf = (r) => JSON.stringify(SIG_KEYS.map((k) => {
  if (k === 'geometry') return geometryKey(r.geometry);
  if (k === 'skin') return r.skin ? [r.skin.rev || '', (r.skin.joints || []).join(',')] : null; // weights are long: their revision says when they change
  if (k === 'shapes') return r.shapes?.length ? r.shapes.map((x) => x.name + ':' + (x.rev || '')) : null;
  if (k === 'clips') return r.clips ? [(r.clips.extra || []).map((x) => x.assetId), r.clips.inPlace !== false, r.clips.names || null] : null; // which clip plays, its speed and looping need no rebuild
  let v = r[k]; if (r.keys && v && typeof v === 'object') for (const [ch, [obj, f]] of Object.entries(KEYED_FIELDS)) if (obj === k && r.keys[ch]?.length) v = { ...v, [f]: k === 'material' && f === 'opacity' ? (v.opacity ?? 1) < 1 || r.keys.opacity.some((x) => x.v < 1) : 0 };
  return v;
}));

/** A 2D canvas that takes each rendered frame and draws something over it (frame numbers in a preview render). */
function hudCanvas(width, height, hud) {
  if (!hud) return null; const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height; const g = canvas.getContext('2d');
  return { canvas, draw(src, i, t) { g.clearRect(0, 0, width, height); g.drawImage(src, 0, 0, width, height); g.save(); try { hud(g, i, t, width, height); } finally { g.restore(); } } };
}

export class Viewport {
  /** opts: { getAssetURL(id), onSelect(id|null), onTransformStart(id), onTransform(id, pose), onTransformEnd(id), onContext(e, id) } */
  constructor(container, opts = {}) {
    this.opts = opts; this.container = container; this.objects = new Map(); this.sigs = new Map(); this.proxies = new Map();
    this.selected = null; this.showGrid = true; this.snap = false; this.needs = 2;
    this.time = 0; this.playing = false; this.lookThrough = null; this.renderAspect = 16 / 9; // animation time shown, and the camera being looked through
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(2, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.append(r.domElement); r.domElement.style.display = 'block'; r.domElement.tabIndex = 0; r.domElement.style.outline = 'none';
    this.scene = new THREE.Scene(); this.content = new THREE.Group(); this.content.name = '__content'; this.helpers = new THREE.Group(); this.helpers.name = '__helpers';
    this.scene.add(this.content, this.helpers);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000); this.camera.position.set(6, 5, 8);
    this.mainCam = this.camera; this.camera.userData.kind = 'persp'; this.camera.userData.target = new THREE.Vector3(0, 0.5, 0); // the free perspective camera (other views have their own)
    this.panes = null; this.activePane = null; // split views (Enterprise 3D's Studio workspace): several cameras drawn in one canvas
    this.installPaneRect(r.domElement);
    this.grid = new THREE.GridHelper(40, 40, 0x5b6270, 0x3a3f48); this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.grid.material.depthWrite = false; this.grid.renderOrder = -1; this.grid.position.y = 0.002; this.helpers.add(this.grid);
    this.orbit = new OrbitControls(this.camera, r.domElement); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.12; this.orbit.screenSpacePanning = true; this.orbit.zoomToCursor = true; this.orbit.target.set(0, 0.5, 0);
    this.orbit.addEventListener('change', () => { this.request(); if (this.lookThrough && this.lookDrag) { const pose = this.lookPose(); if (pose) opts.onLookMove?.(this.lookThrough, pose); } });
    // looking through a scene camera: dragging the view moves that camera (frame the shot by hand)
    this.orbit.addEventListener('start', () => { if (this.lookThrough) { this.lookDrag = true; opts.onLookStart?.(this.lookThrough); } });
    this.orbit.addEventListener('end', () => { if (this.lookDrag) { this.lookDrag = false; opts.onLookEnd?.(this.lookThrough); } });
    this.gizmo = new TransformControls(this.camera, r.domElement); this.gizmo.setSize(0.9);
    this.gizmoHelper = this.gizmo.getHelper ? this.gizmo.getHelper() : this.gizmo; this.helpers.add(this.gizmoHelper);
    this.gizmo.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; const id = this.gizmo.object?.userData.id; if (!id) return; if (e.value) opts.onTransformStart?.(id); else opts.onTransformEnd?.(id); });
    this.gizmo.addEventListener('objectChange', () => { const o = this.gizmo.object; if (!o) return; const id = o.userData.proxyFor || o.userData.id; const target = this.objects.get(id); if (o.userData.proxyFor && target) { target.position.copy(o.position); target.quaternion.copy(o.quaternion); } this.selBox?.update(); opts.onTransform?.(id, poseOf(o)); if (this.rigOn) this.evalRig(id); this.request(); });
    this.gizmo.addEventListener('change', () => this.request());
    this.selBox = null; this.extraBoxes = new Map(); this.extraIds = [];
    // Picking: a click without dragging selects.
    // A tool (Edit mode, Sculpt mode) can take over: tool.capture(e) claims a drag before the camera sees it,
    // tool.click / tool.context / tool.dbl / tool.hover get clicks, and tool.ownsGizmo keeps the gizmo for itself.
    this.tool = null;
    let down = null;
    // this.nav (the camera controls of the chosen editor style) can claim a press or a scroll the same way, after the tool.
    container.addEventListener('pointermove', (e) => { if (!e.buttons && e.target === r.domElement) this.paneAt(e.clientX, e.clientY, true); }, true); // the view under the pointer is the one tools and the gizmo work in
    container.addEventListener('pointerdown', (e) => { if (e.target === r.domElement) this.paneAt(e.clientX, e.clientY, true); if (e.target === r.domElement && (this.tool?.capture?.(e) || this.drag2D(e) || this.nav?.down?.(e))) { e.stopPropagation(); down = null; r.domElement.focus({ preventScroll: true }); } }, true);
    container.addEventListener('wheel', (e) => { if (e.target === r.domElement) this.paneAt(e.clientX, e.clientY, true); if (e.target === r.domElement && (this.tool?.wheel?.(e) || this.nav?.wheel?.(e))) { e.stopPropagation(); e.preventDefault(); } }, { capture: true, passive: false });
    r.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, b: e.button }; r.domElement.focus({ preventScroll: true }); });
    r.domElement.addEventListener('pointermove', (e) => { if (!e.buttons) this.tool?.hover?.(e); });
    r.domElement.addEventListener('pointerleave', (e) => this.tool?.leave?.(e));
    r.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.gizmo.dragging) { down = null; return; }
      down = null; this.click(e);
    });
    r.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    r.domElement.addEventListener('dblclick', (e) => { if (this.tool?.dbl) { this.tool.dbl(e); return; } const id = this.pick(e); if (id) this.frame(id); });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    const loop = () => { this.raf = requestAnimationFrame(loop); this.tick(); }; this.raf = requestAnimationFrame(loop);
    this.envSig = null; this.env = null;
  }
  /** A click without dragging: select what is under the pointer, or open the menu for a right-click. */
  click(e) {
    if (e.button === 0 && this.tool?.click) { this.tool.click(e); return; }
    if (e.button === 2 && this.tool?.context) { this.tool.context(e); return; }
    if (e.button === 0 && this.navTool === 'hand') return; // the view tool only moves the view
    const id = this.pick(e);
    if (e.button === 0) this.opts.onSelect?.(id, e); // the event says whether Shift or Ctrl adds to the selection
    else if (e.button === 2) { if (id) this.opts.onSelect?.(id, e); this.opts.onContext?.(e, id); }
  }
  /** The point in the scene under the pointer: on an object, or on the ground (y = 0). */
  groundPoint(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect(); const p = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera);
    if (this.is2D) { const out = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), out) ? out : null; } // 2D: on the flat world (z = 0)
    const hit = ray.intersectObjects(this.content.children, true).find((h) => h.object.visible && !(h.object.isLine || h.object.isPoints));
    if (hit) return hit.point;
    const out = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), out) ? out : null;
  }
  /** Where an object appears on screen (client pixels), or null when it is behind the camera. Used to select with a box. */
  screenRect(id) {
    const o = this.objects.get(id); if (!o) return null; this.camera.updateMatrixWorld();
    const rect = this.renderer.domElement.getBoundingClientRect(); const box = new THREE.Box3().setFromObject(o);
    const pts = box.isEmpty() ? [o.getWorldPosition(new THREE.Vector3())] : [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, front = 0;
    for (const v of pts) { v.project(this.camera); if (v.z > 1 || v.z < -1) continue; front++; const x = rect.left + (v.x + 1) / 2 * rect.width, y = rect.top + (1 - v.y) / 2 * rect.height; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return front ? { x0, y0, x1, y1 } : null;
  }
  request(n = 2) { this.needs = Math.max(this.needs, n); }
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h);
    if (this.panes) { this.layoutPanes(); if (this.lookThrough) this.applyLookThrough(); this.request(); if (!this.is2D) return; }
    if (this.camera.isOrthographicCamera) { const H = VIEW2D_HEIGHT / 2, W = H * (w / h); Object.assign(this.camera, { left: -W, right: W, top: H, bottom: -H }); } else this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix(); if (this.lookThrough) this.applyLookThrough(); this.request();
  }
  /**
   * 2D games: the view looks straight at the flat world (x across, y up) through an orthographic camera.
   * Drag empty space or right-drag to pan, scroll to zoom, drag an object to move it. The gizmo moves and scales along x and y and turns around z.
   */
  set2D(on) {
    on = !!on; if (on === !!this.is2D) return;
    const o = this.orbit, g = this.gizmo;
    if (on) {
      if (this.camera !== this.mainCam) this.useCamera(this.mainCam); // 2D games use one flat view
      this.state3d = { position: this.camera.position.toArray(), target: this.orbit.target.toArray() }; this.cam3d = this.camera;
      if (!this.cam2d) { this.cam2d = new THREE.OrthographicCamera(-1, 1, 1, -1, -1000, 1000); this.cam2d.layers.mask = this.camera.layers.mask; }
      this.is2D = true; this.camera = this.cam2d; o.object = this.camera; g.camera = this.camera;
      o.enableRotate = false; o.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }; o.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
      if (!this.grid2d) { this.grid2d = new THREE.GridHelper(400, 400, 0x5b6270, 0x3a3f48); Object.assign(this.grid2d.material, { transparent: true, opacity: 0.45, depthWrite: false }); this.grid2d.rotation.x = Math.PI / 2; this.grid2d.position.z = -50; this.grid2d.renderOrder = -1; this.helpers.add(this.grid2d); }
      this.apply2DView(this.state2d);
    } else {
      this.state2d = { target: [this.orbit.target.x, this.orbit.target.y], zoom: this.camera.zoom };
      this.is2D = false; this.camera = this.cam3d || this.camera; o.object = this.camera; g.camera = this.camera;
      o.enableRotate = true; o.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }; o.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
      if (this.state3d) { this.camera.position.fromArray(this.state3d.position); this.orbit.target.fromArray(this.state3d.target); }
    }
    this.grid.visible = this.showGrid && !this.is2D; if (this.grid2d) this.grid2d.visible = this.showGrid && this.is2D;
    for (const [id, p] of this.proxies) p.visible = id !== this.lookThrough && !(this.is2D && FLAT_HIDDEN.has(p.userData.kind));
    this.gizmoAxes(); this.resize(); o.update(); this.request();
    this.opts.on2D?.(this.is2D);
  }
  apply2DView(v) {
    const t = v?.target || [this.orbit.target.x, Math.max(2, this.orbit.target.y)];
    this.camera.zoom = THREE.MathUtils.clamp(v?.zoom || 1, 0.02, 60); this.orbit.target.set(t[0], t[1], 0); this.camera.position.set(t[0], t[1], 100);
    this.camera.updateProjectionMatrix(); this.orbit.update(); this.request();
  }
  /** In 2D the gizmo works on the flat world: arrows and scale handles for x and y, the ring that turns around z. */
  gizmoAxes() { const g = this.gizmo; if (!this.is2D) { g.showX = g.showY = g.showZ = true; return; } const rot = g.mode === 'rotate'; g.showX = !rot; g.showY = !rot; g.showZ = rot; }
  /** Is the pointer on one of the gizmo's handles? (Touch has no hover, so this asks the gizmo's own pickers.) */
  overGizmo(e) {
    const g = this.gizmo; if (!g.enabled || !g.object || !g.getHelper?.().visible) return false; if (g.axis) return true;
    const pick = g._gizmo?.picker?.[g.mode]; if (!pick) return false;
    const rect = this.renderer.domElement.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera); g.getHelper().updateMatrixWorld(true);
    return ray.intersectObject(pick, true).some((h) => h.object.visible !== false);
  }
  /** 2D: pressing on an object (not locked) and dragging moves it across the flat world. Returns true when it took the press. */
  drag2D(e) {
    if (!this.is2D || e.button !== 0 || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || this.navTool === 'hand' || this.overGizmo(e)) return false; // Shift/Ctrl-click: add to the selection as usual
    const id = this.pick(e); if (!id || !(this.opts.canDrag?.(id) ?? true)) return false;
    const o = this.objects.get(id); const at = this.groundPoint(e.clientX, e.clientY); if (!o || !at) return false;
    if (this.selected !== id) this.opts.onSelect?.(id, e);
    const start = o.position.clone(), from = at.clone(); let moved = false; const canvas = this.renderer.domElement;
    const move = (ev) => {
      const p = this.groundPoint(ev.clientX, ev.clientY); if (!p) return;
      if (!moved) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return; moved = true; this.opts.onTransformStart?.(id); }
      const step = this.snap ? 0.25 : 0; const snapTo = (v) => (step ? Math.round(v / step) * step : v);
      const parentInv = o.parent && o.parent !== this.content ? new THREE.Matrix4().copy(o.parent.matrixWorld).invert() : null;
      const d = p.sub(from); const wp = o.parent && o.parent !== this.content ? o.parent.localToWorld(start.clone()) : start.clone();
      wp.x = snapTo(wp.x + d.x); wp.y = snapTo(wp.y + d.y); if (parentInv) wp.applyMatrix4(parentInv);
      o.position.set(wp.x, wp.y, start.z); o.updateMatrixWorld(true); this.selBox?.update(); this.opts.onTransform?.(id, poseOf(o)); this.request();
    };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); try { canvas.releasePointerCapture(e.pointerId); } catch { } if (moved) this.opts.onTransformEnd?.(id); };
    try { canvas.setPointerCapture(e.pointerId); } catch { }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return true;
  }
  tick() {
    const changed = this.lookThrough && !this.lookDrag ? false : this.orbit.update(); // keeps a camera's tilt while looking through it
    const hideG = (!!this.lookThrough && (this.gizmo.object?.userData.proxyFor || this.gizmo.object?.userData.id) === this.lookThrough) || (!!this.navTool && !this.tool?.ownsGizmo); // no gizmo on the camera you look through, or with the select and view tools
    if (this.gizmo.enabled === hideG) { this.gizmo.enabled = !hideG; this.gizmoHelper.visible = !hideG && !!this.gizmo.object; }
    if (this.tool?.tick?.()) this.needs = Math.max(this.needs, 1);
    if (this.emitters?.length) this.tickEffects();
    if (this.clipPrev) this.tickClip();
    if (!this.needs && !changed) return; this.needs = Math.max(0, this.needs - 1);
    if (!this.container.isConnected || !this.container.clientWidth) return;
    for (const b of this.extraBoxes.values()) b.update();
    if (this.rigDisplay) this.rigDisplay.update();
    for (const [id, p] of this.proxies) { const o = this.objects.get(id); if (o?.isRectAreaLight) aimAreaLight(o, o.userData.rec); if (o) { p.position.copy(o.getWorldPosition(new THREE.Vector3())); if (p.userData.kind !== 'point') p.quaternion.copy(o.getWorldQuaternion(new THREE.Quaternion())); p.visible = (o.visible || this.selected === id) && id !== this.lookThrough && !(this.is2D && FLAT_HIDDEN.has(p.userData.kind)); if (p.userData.line && (o.target || o.isRectAreaLight)) { p.updateMatrixWorld(); const l = p.userData.line; const L = o.userData.rec?.light; const to = o.target ? o.target.position.clone() : L?.aim !== false && L?.target ? new THREE.Vector3().fromArray(L.target) : null; l.geometry.setFromPoints([new THREE.Vector3(), to ? p.worldToLocal(to) : new THREE.Vector3(0, 0, -1.5)]); l.computeLineDistances(); } } }
    if (this.panes && !this.is2D) { this.renderPanes(); return; }
    if (this.uvChecker && !this.is2D) { this.drawChecker(this.camera); return; }
    this.renderer.render(this.scene, this.camera);
  }
  /** The UV checker look (a numbered test grid on every surface, to see how textures will sit), with the handles drawn on top. */
  drawChecker(cam) {
    const r = this.renderer, sc = this.scene, bg = sc.background; const specials = [...this.specialObjects()];
    try {
      this.helpers.visible = false; for (const o of specials) o.visible = false; sc.overrideMaterial = paneMaterials().checker; r.render(sc, cam);
      sc.overrideMaterial = null; for (const o of specials) o.visible = true; r.autoClear = false; sc.background = null; this.helpers.visible = true; r.render(this.helpers, cam);
    } finally { sc.overrideMaterial = null; sc.background = bg; r.autoClear = true; this.helpers.visible = true; }
  }
  /** Show every surface with the UV checker (on) or as it is (off). */
  setUVChecker(on) { this.uvChecker = !!on; this.paneDirty?.(); this.request(); }

  /** Particle effects move while the timeline plays, and while one of them is selected (to see how it looks). */
  tickEffects() {
    const live = this.emitters.filter((em) => this.playing || em.userData.id === this.selected || this.extraIds?.includes(em.userData.id));
    if (!live.length) { this._fxT = 0; return; }
    const now = performance.now(); const dt = this._fxT ? Math.min(0.05, (now - this._fxT) / 1000) : 1 / 60; this._fxT = now;
    for (const em of live) { em.update(dt); em._stillAt = null; }
    this.needs = Math.max(this.needs, 1);
  }
  /** One of a model's animations playing in the view (the Inspector's play buttons), looping until stopped. */
  previewClip(id, name) {
    this.stopClip(false);
    const sprite = this.objects.get(id)?.userData.sprite;
    if (sprite) { const fb = new Flipbook(this.objects.get(id)); if (!fb.play(name, { loop: true })) return false; this.clipPrev = { id, name, obj: this.objects.get(id), flip: fb, t: performance.now() }; this.request(); return true; } // a sprite's flipbook
    const o = this.objects.get(id); const clip = (o?.userData.animations || []).find((c) => c.name === name); if (!o || !clip) return false;
    const root = o.children.find((c) => !c.userData.id) || o; // the model's own file, not objects placed inside it
    const mixer = new THREE.AnimationMixer(root); mixer.clipAction(clip).play();
    this.clipPrev = { id, name, obj: o, root, mixer, t: performance.now() }; this.request(); return true;
  }
  /** Stopping puts the model back the way it stands in the scene. */
  stopClip(tell = true) {
    const p = this.clipPrev; if (!p) return; this.clipPrev = null;
    if (p.flip) { p.obj.userData.sprite?.setFrame(p.obj.userData.rec?.sprite?.frame | 0); this.request(); if (tell) this.opts.onClipStop?.(p.id); return; }
    p.mixer.stopAllAction(); p.mixer.uncacheRoot(p.root); this.selBox?.update(); this.request();
    if (tell) this.opts.onClipStop?.(p.id);
  }
  tickClip() {
    const p = this.clipPrev; if (this.objects.get(p.id) !== p.obj) { this.stopClip(); return; } // rebuilt or removed
    const now = performance.now(); const dt = Math.min(0.1, (now - p.t) / 1000); p.t = now;
    if (p.flip) p.flip.update(dt); else p.mixer.update(dt);
    this.needs = Math.max(this.needs, 1);
  }
  /** Bring the three.js scene in line with the scene document. Cheap when little changed. */
  async sync(doc) {
    this.doc = doc;
    this.set2D(!!doc.settings?.game2d?.on);
    const { render: _renderSettings, ...envSettings } = doc.settings || {}; const envSig = JSON.stringify(envSettings); // render settings change nothing in the editor
    if (envSig !== this.envSig) { this.envSig = envSig; this.env = setupEnvironment(this.scene, this.renderer, doc.settings, this.env, this.envCtx()); for (const [id, o] of this.objects) if (o.isLight) this.sigs.delete(id); } // lights start again from their own settings
    if (doc.objects.some((o) => o.geometry?.kind === 'text')) { const had = !!this.fontReady; this.fontReady = await loadFont(new URL('../../../vendor/three/helvetiker_bold.typeface.json', import.meta.url).href); if (!had && this.fontReady) for (const r of doc.objects) if (r.geometry?.kind === 'text') this.sigs.delete(r.id); }
    const ids = new Set(doc.objects.map((r) => r.id));
    for (const [id, o] of this.objects) if (!ids.has(id)) { this.removeObject(id, o); }
    const pixelArt = !!doc.settings?.game2d?.pixel; // 2D pictures: sharp pixels or smooth
    const ctx = { getAssetURL: this.opts.getAssetURL, pixelArt, particles: this.opts.film ? () => new ParticleSim() : null, onAsync: (o) => { this.selBox?.update(); this.paneDirty(); this.request(); if (o?.userData?.modelLoaded && o.userData.rec?.type === 'model') this.opts.onModelLoaded?.(o.userData.id); } };
    let reselect = false;
    for (const rec of doc.objects) {
      let o = this.objects.get(rec.id); const sig = sigOf(rec) + (rec.sprite || rec.tilemap ? (pixelArt ? '|px' : '') : '');
      if (o && this.tool?.holds?.(rec.id)) { /* Sculpt mode shows its own live shape: no rebuild until it is done */ }
      else if (!o || this.sigs.get(rec.id) !== sig) {
        const fresh = buildObject(rec, ctx);
        if (o) { const kids = o.children.filter((c) => c.userData.id); kids.forEach((k) => fresh.add(k)); this.disposeObject(o); o.parent?.remove(o); }
        o = fresh; this.objects.set(rec.id, o); this.sigs.set(rec.id, sig); this.content.add(o); this.tool?.rebuilt?.(rec.id, o);
        if (o.isLight && o.target) { this.helpers.add(o.target); }
        this.makeProxy(rec, o);
        if (this.selected === rec.id) reselect = true;
      }
      if (o.isEmitter) { const ps = JSON.stringify(rec.particles || {}); if (o.userData.psig !== ps) { if (o.userData.psig != null) o.configure(rec.particles || {}); o.userData.psig = ps; } } // new settings from the panel
      o.visible = rec.visible !== false; o.userData.rec = rec; o.name = rec.name || '';
      if (o !== this.gizmo.object || !this.gizmo.dragging) poseAt(o, rec, this.time, this.playing); // after visibility: keys can hide and show
      const L = this.layerOf(rec); if (L?.visible === false) o.visible = false; this.templateLook(o, L?.lock === 'template'); // display layers
      if (o.isLight && o.target) o.target.position.fromArray(rec.light?.target || [0, 0, 0]);
    }
    // Parenting
    for (const rec of doc.objects) { const o = this.objects.get(rec.id); const parent = rec.parent ? this.objects.get(rec.parent) : this.content; if (o && parent && o.parent !== parent) parent.add(o); }
    linkSkins(this.objects); this.rigOn = hasRig(doc); this.rigShown = doc.objects.some((r) => RIG_TYPES.has(r.type)); if (this.rigOn) this.evalRig(this.gizmo.dragging ? this.gizmo.object?.userData.id : null);
    if (this.rigShown && !this.rigDisplay) this.rigDisplay = new RigDisplay(this);
    syncScatters(this); // copies of objects over surfaces, after everything they copy is built and placed
    syncSims(this); // film particles: worked out along the timeline, pushed by force fields
    syncRigid(this); // film rigid bodies: falling, colliding and breaking, worked out along the timeline
    syncCloth(this); // film cloth: hanging, draping and flapping, worked out along the timeline
    applyTimeOfDay(this.content, this.env);
    this.emitters = [...this.objects.values()].filter((o) => o.isEmitter); for (const em of this.emitters) em.showStill(); // particles: a still picture until selected or played
    if (reselect) this.select(this.selected);
    if (this.extraIds.length) this.setExtra(this.extraIds); // rebuilt objects need new outlines
    this.paneDirty();
    this.grid.visible = this.showGrid && !this.is2D; if (this.grid2d) this.grid2d.visible = this.showGrid && this.is2D; this.selBox?.update(); if (this.lookThrough) this.applyLookThrough(); this._mv?.refresh(); this.request();
  }
  /** Ghosts and motion trails of the selected objects (made the first time they are wanted). */
  get motionViz() { return (this._mv ||= createMotionViz(this)); }
  /* ---------------- Animation time ---------------- */
  /** Pose every animated object for time t (loops such as spin only while playing). */
  poseAll(t, loops = false, budget = Infinity) {
    if (!this.doc) return;
    for (const rec of this.doc.objects) {
      const o = this.objects.get(rec.id); if (!o || (!rec.keys && !rec.anim?.length && !o.userData.animated && !o.userData.looped)) continue;
      if (o === this.gizmo.object && this.gizmo.dragging) continue;
      poseAt(o, rec, t, loops); o.userData.looped = loops && !!rec.anim?.length;
    }
    if (this.rigid) { try { this.rigid.apply(t); } catch (e) { console.error('Rigid bodies', e); this.rigid.error = e.message; } } // falling objects, where the simulation has them
    if (this.rigOn) this.evalRig(this.gizmo.dragging ? this.gizmo.object?.userData.id : null);
    if (this.scatters?.length) followScatters(this);
    if (this.sims?.length) for (const sim of this.sims) { if (!sim.visible) continue; try { sim.setTime(t); } catch (e) { console.error('Particles', e); } } // film particles: exactly as they are at this time (hidden ones wait)
    if (this.cloths?.size) applyCloth(this, t, budget); // cloth, last: it follows whatever holds it (a far jump with a budget shows what is worked out so far)
  }
  /** IK, constraints and driven keys, after keys have posed everything (skip: an object being dragged). */
  evalRig(skip = null) {
    if (!this.doc) return; this.content.updateMatrixWorld(true);
    evaluateRig(this.objects, this.doc, (o, r) => poseAt(o, r, this.time, this.playing), { skip, pausedDriven: this.drivenPaused || null });
    for (const o of this.objects.values()) if (o.isSkinnedMesh) { o.boundingBox = null; o.boundingSphere = null; } // posed skins: boxes and picking measure them again
  }
  /** Before a picture: simulations that may lag behind a far jump (cloth) worked out exactly for the current time. */
  finishSims() { finishCloth(this); }
  /** Show the scene at time t (seconds). */
  setTime(t, playing = false, budget = Infinity) {
    this.time = Math.max(0, t); this.playing = playing; this.poseAll(this.time, playing, budget); setWaterTime(this.time);
    this.selBox?.update(); for (const b of this.extraBoxes.values()) b.update(); this._mv?.onTime(this.time, playing);
    if (this.lookThrough) this.applyLookThrough(); this.request();
  }
  /** Look through a camera in the scene (null: back to the free view). A frame shows what a render will contain. */
  setLookThrough(id) {
    if (id && (!this.objects.get(id)?.isCamera || this.is2D)) id = null;
    if (id && this.camera !== this.mainCam && this.panes) this.useCamera(this.mainCam); // looking through a camera happens in the perspective view
    if (id && !this.lookThrough) this.savedView = { ...this.cameraState(), fov: this.mainCam.fov };
    this.lookThrough = id || null; this.orbit.enableDamping = !this.lookThrough; this.lookDrag = false;
    for (const [pid, p] of this.proxies) p.visible = pid !== this.lookThrough;
    if (this.lookThrough) this.applyLookThrough();
    else { if (this.savedView) { this.mainCam.fov = this.savedView.fov; this.mainCam.updateProjectionMatrix(); this.setCameraState(this.savedView); } this.savedView = null; this.frameGuide?.remove(); this.frameGuide = null; }
    this.request();
  }
  /** The pose (in its parent's space) that puts the camera being looked through where the view is. */
  lookPose() {
    const o = this.objects.get(this.lookThrough); if (!o) return null;
    const m = new THREE.Matrix4().compose(this.mainCam.position, this.mainCam.quaternion, new THREE.Vector3(1, 1, 1));
    if (o.parent) { o.parent.updateWorldMatrix(true, false); m.premultiply(o.parent.matrixWorld.clone().invert()); }
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s); const e = new THREE.Euler().setFromQuaternion(q);
    const r3 = (v) => Math.round(v * 1000) / 1000; return { position: p.toArray().map(r3), rotation: [e.x, e.y, e.z].map((v) => r3(v / DEG)) };
  }
  applyLookThrough() {
    if (this.lookDrag) return; // the view is moving the camera
    const o = this.objects.get(this.lookThrough); if (!o?.isCamera) { this.setLookThrough(null); return; }
    const cam = this.mainCam; o.updateWorldMatrix(true, false); const s = new THREE.Vector3(); o.matrixWorld.decompose(cam.position, cam.quaternion, s);
    const R = this.perspRect(); const w = R.w || 1, hh = R.h || 1, a = w / hh, ra = this.renderAspect || 16 / 9;
    // the render's picture fits inside the window: widen the view when the window is narrower than the picture
    cam.fov = a < ra ? (2 * Math.atan(Math.tan((o.fov * DEG) / 2) * (ra / a))) / DEG : o.fov; cam.aspect = a; cam.updateProjectionMatrix();
    const tgt = cam === this.camera ? this.orbit.target : cam.userData.target;
    const d = Math.max(1, cam.position.distanceTo(tgt)); tgt.copy(cam.position).add(new THREE.Vector3(0, 0, -d).applyQuaternion(cam.quaternion));
    if (!this.frameGuide) { this.frameGuide = document.createElement('div'); this.frameGuide.className = 'vp-frame-wrap'; this.frameGuide.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1'; this.frameGuide.innerHTML = '<div class="vp-gate" style="position:absolute;box-shadow:0 0 0 9999px rgba(0,0,0,var(--gate-mask,.45));outline:1px solid rgba(255,255,255,.55)"></div>'; this.container.append(this.frameGuide); }
    Object.assign(this.frameGuide.style, R.pane ? { inset: 'auto', left: R.x + 'px', top: R.y + 'px', width: w + 'px', height: hh + 'px' } : { inset: '0', left: '', top: '', width: '', height: '' });
    const fw = a < ra ? w : hh * ra, fh = a < ra ? w / ra : hh; Object.assign(this.frameGuide.firstChild.style, { left: (w - fw) / 2 + 'px', top: (hh - fh) / 2 + 'px', width: fw + 'px', height: fh + 'px' });
    this.drawGuides(this.frameGuide.firstChild, fw, fh);
    this.opts.onGate?.(this.frameGuide.firstChild, { width: fw, height: fh });
    this.request();
  }
  /**
   * Guides over the picture when looking through a camera (camera.guides): safe action (90 %), safe title (80 %),
   * thirds, the centre, a mask for the shape the film will be cut to, and a line about the lens.
   */
  drawGuides(gate, w, h) {
    const rec = this.doc?.objects?.find((o) => o.id === this.lookThrough); const C = rec?.camera || {}; const G = C.guides || {};
    const key = JSON.stringify([G, Math.round(w), Math.round(h), Math.round((C.fov || 60) * 100), C.fstop, C.dof, C.sensor, C.focus, C.focusOn, this.renderAspect]);
    if (gate.dataset.key === key) return; gate.dataset.key = key;
    const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', w); svg.setAttribute('height', h); svg.style.cssText = 'position:absolute;inset:0;overflow:visible';
    const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); return e; };
    const line = { fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke' };
    const ratio = parseFloat(G.mask);
    if (ratio > 0) { // bars where the film will be cut away
      const a = w / h, o = G.maskOpacity ?? 0.85, fill = `rgba(0,0,0,${o})`;
      if (ratio > a + 1e-3) { const bh = (h - w / ratio) / 2; el('rect', { x: 0, y: 0, width: w, height: bh, fill }); el('rect', { x: 0, y: h - bh, width: w, height: bh, fill }); el('line', { ...line, x1: 0, x2: w, y1: bh, y2: bh }); el('line', { ...line, x1: 0, x2: w, y1: h - bh, y2: h - bh }); }
      else if (ratio < a - 1e-3) { const bw = (w - h * ratio) / 2; el('rect', { x: 0, y: 0, width: bw, height: h, fill }); el('rect', { x: w - bw, y: 0, width: bw, height: h, fill }); el('line', { ...line, x1: bw, x2: bw, y1: 0, y2: h }); el('line', { ...line, x1: w - bw, x2: w - bw, y1: 0, y2: h }); }
    }
    const box = (inset, dash) => el('rect', { ...line, x: w * inset, y: h * inset, width: w * (1 - 2 * inset), height: h * (1 - 2 * inset), 'stroke-dasharray': dash });
    if (G.action) box(0.05, '6 4');
    if (G.title) box(0.1, '2 3');
    if (G.thirds) for (const f of [1 / 3, 2 / 3]) { el('line', { ...line, x1: w * f, x2: w * f, y1: 0, y2: h, stroke: 'rgba(255,255,255,.35)' }); el('line', { ...line, x1: 0, x2: w, y1: h * f, y2: h * f, stroke: 'rgba(255,255,255,.35)' }); }
    if (G.center) { const c = Math.min(w, h) * 0.03; el('line', { ...line, x1: w / 2 - c, x2: w / 2 + c, y1: h / 2, y2: h / 2 }); el('line', { ...line, x1: w / 2, x2: w / 2, y1: h / 2 - c, y2: h / 2 + c }); }
    const hud = document.createElement('div'); hud.className = 'vp-lens'; hud.style.cssText = 'position:absolute;left:8px;bottom:6px;right:8px;display:flex;gap:10px;justify-content:space-between;font:11px/1.3 var(--font-mono, monospace);color:rgba(255,255,255,.85);text-shadow:0 1px 2px rgba(0,0,0,.8);pointer-events:none';
    const left = document.createElement('span'); left.textContent = lensLine(C, this.renderAspect || 16 / 9); hud.append(left);
    if (C.dof) { const right = document.createElement('span'); const t = C.focusOn ? this.doc?.objects?.find((o) => o.id === C.focusOn)?.name : null; right.textContent = t ? `Focus: ${t}` : `Focus ${C.focus != null ? (C.focus < 1 ? Math.round(C.focus * 100) + ' cm' : +C.focus.toFixed(2) + ' m') : 'auto'}`; hud.append(right); }
    gate.replaceChildren(svg, hud);
  }
  removeObject(id, o) { if (this.gizmo.object === o || this.gizmo.object?.userData.proxyFor === id) this.gizmo.detach(); o.parent?.remove(o); if (o.target) this.helpers.remove(o.target); this.disposeObject(o); this.objects.delete(id); this.sigs.delete(id); const p = this.proxies.get(id); if (p) { this.helpers.remove(p); this.proxies.delete(id); } if (this.selected === id) this.select(null); }
  disposeObject(o) { if (o.isEmitter || o.isParticleSim) o.dispose(); o.traverse((m) => { if (m.userData.tplOrig) { m.material = m.userData.tplOrig; delete m.userData.tplOrig; } if (m.isMesh && !m.userData.shared) { m.geometry?.dispose?.(); const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach((x) => x?.dispose?.()); } }); }
  // Lights and cameras get a small clickable handle in the editor (never in renders or games).
  makeProxy(rec, o) {
    const old = this.proxies.get(rec.id); if (old) { this.helpers.remove(old); this.proxies.delete(rec.id); }
    if (rec.type === 'field') { const p = makeFieldHelper(rec); p.userData = { proxyFor: rec.id, id: rec.id, kind: 'field', helper: true }; p.visible = rec.id !== this.lookThrough; this.helpers.add(p); this.proxies.set(rec.id, p); return; } // arrows, swirls or rings that show what it does
    if (rec.type !== 'light' && rec.type !== 'camera' && rec.type !== 'particles') return;
    const kind = rec.type === 'camera' ? 'camera' : rec.type === 'particles' ? 'particles' : rec.light?.kind || 'directional'; const color = rec.type === 'camera' ? 0x8ab4ff : rec.type === 'particles' ? 0xff9a3c : lightColor(rec.light).getHex();
    const mat = new THREE.MeshBasicMaterial({ color, wireframe: kind === 'camera' || kind === 'particles', toneMapped: false, depthTest: true });
    let geo; if (kind === 'particles') geo = new THREE.OctahedronGeometry(0.28); else if (kind === 'camera') geo = new THREE.ConeGeometry(0.35, 0.6, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4); else if (kind === 'spot') geo = new THREE.ConeGeometry(0.2, 0.35, 12).rotateX(Math.PI / 2); else if (kind === 'directional') geo = new THREE.SphereGeometry(0.28, 16, 8); else geo = new THREE.SphereGeometry(0.16, 12, 8);
    if (kind === 'area') { const w = Math.max(0.01, +rec.light.width || 1.5), hh = rec.light.round ? w : Math.max(0.01, +rec.light.height || 1); geo = rec.light.round ? new THREE.CircleGeometry(w / 2, 40) : new THREE.PlaneGeometry(w, hh); Object.assign(mat, { transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }); }
    const p = new THREE.Mesh(geo, mat); p.userData = { proxyFor: rec.id, id: rec.id, kind, helper: true }; p.visible = rec.id !== this.lookThrough && !(this.is2D && FLAT_HIDDEN.has(kind));
    if (kind === 'area') { const edge = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color, toneMapped: false })); edge.raycast = () => {}; p.add(edge); }
    if (kind === 'directional' || kind === 'spot' || kind === 'area') { const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color, dashSize: 0.2, gapSize: 0.12, transparent: true, opacity: 0.6 })); p.add(line); p.userData.line = line; }
    this.helpers.add(p); this.proxies.set(rec.id, p);
  }
  /** Mouse position in -1..1 viewport coordinates. */
  ndc(e) { const rect = this.renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); }
  pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera);
    const targets = [...this.content.children, ...this.proxies.values()]; ray.params.Line.threshold = Math.max(0.01, this.camera.position.distanceTo(this.orbit?.target || new THREE.Vector3()) * 0.012); // curves can be clicked near their line
    const rigId = this.rigDisplay?.pick(ray); if (rigId && !this.unpickable(rigId)) return rigId; // joints and handles are drawn on top, so they win
    let hits = ray.intersectObjects(targets, true).filter((h) => h.object.visible && (!(h.object.isLine || h.object.isPoints) || h.object.userData.pickable));
    const line = hits.find((h) => h.object.isLine); // a curve wins over the ground or a shape it lies on
    if (line && hits[0] !== line && line.distance - hits[0].distance < ray.params.Line.threshold * 3) hits = [line, ...hits.filter((h) => h !== line)];
    for (const h of hits) { let o = h.object; while (o && !o.userData.id) o = o.parent; if (!o) continue; const id = o.userData.pickAs || o.userData.proxyFor || o.userData.id; if (this.unpickable(id)) continue; return id; }
    return null;
  }
  /* ---------------- Display layers ---------------- */
  // doc.layers: [{ id, name, color, visible, lock: '' | 'template' (grey wireframe, not selectable) | 'reference' (not selectable) }]; rec.layer: its id.
  layerOf(rec) { return rec?.layer ? this.doc?.layers?.find((l) => l.id === rec.layer) || null : null; }
  /** Objects on a template or reference layer (or inside an object on one) can be seen but not picked in the view. */
  unpickable(id) {
    let rec = this.doc?.objects.find((r) => r.id === id), n = 0;
    while (rec && n++ < 64) { const L = this.layerOf(rec); if (L?.lock) return true; rec = rec.parent ? this.doc.objects.find((r) => r.id === rec.parent) : null; }
    return false;
  }
  templateLook(o, on) {
    if (!on && !o.userData.tplOn) return; o.userData.tplOn = on;
    TEMPLATE_MAT ||= new THREE.MeshBasicMaterial({ color: 0x8a919c, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false });
    o.traverse((m) => { if (!m.isMesh || m.userData.helper) return; if (on) { if (!m.userData.tplOrig) { m.userData.tplOrig = m.material; m.material = TEMPLATE_MAT; } } else if (m.userData.tplOrig) { m.material = m.userData.tplOrig; delete m.userData.tplOrig; } });
  }
  select(id) {
    if (this.clipPrev && this.clipPrev.id !== id) this.stopClip();
    this.selected = id; if (this.selBox) { this.helpers.remove(this.selBox); this.selBox.dispose?.(); this.selBox = null; }
    if (!this.tool?.ownsGizmo) this.gizmo.detach();
    if (id && this.objects.has(id) && !this.tool?.ownsGizmo) {
      const o = this.objects.get(id); const rec = this.doc?.objects.find((r) => r.id === id);
      if ((rec?.type === 'mesh' || rec?.type === 'model' || rec?.type === 'group' || rec?.type === 'character' || rec?.type === 'sprite' || rec?.type === 'tilemap') && !(this.selectionStyle === 'wire' && this.panes && rec.type !== 'sprite' && rec.type !== 'tilemap')) { this.selBox = new THREE.BoxHelper(o, 0xffc53d); this.selBox.material.depthTest = false; this.selBox.material.transparent = true; this.selBox.renderOrder = 999; this.helpers.add(this.selBox); }
      if (rec?.type !== 'scatter') this.attach(id); // a scatter's copies sit on their surface: nothing to move by hand
    }
    this.applyHighlight(); this._mv?.refresh(); this.request();
  }
  /** The other selected objects (besides the one with the gizmo) get a lighter outline. */
  setExtra(ids = []) {
    for (const b of this.extraBoxes.values()) { this.helpers.remove(b); b.dispose?.(); }
    this.extraBoxes.clear(); this.extraIds = ids.filter((id) => id !== this.selected && this.objects.has(id));
    for (const id of this.extraIds) {
      if (this.selectionStyle === 'wire' && this.panes) continue; // the split views show selected objects as wireframes
      const o = this.proxies.get(id) || this.objects.get(id);
      const b = new THREE.BoxHelper(o, 0xf59e0b); b.material.depthTest = false; b.material.transparent = true; b.material.opacity = 0.9; b.renderOrder = 998;
      this.helpers.add(b); this.extraBoxes.set(id, b);
    }
    this.applyHighlight(); this._mv?.refresh(); this.request();
  }
  /** Move one object to its record's pose right away (used while several selected objects move together). */
  pose(id, rec) { const o = this.objects.get(id); if (!o) return; applyTransform(o, rec); this.extraBoxes.get(id)?.update(); this.request(); }
  attach(id) { const proxy = this.proxies.get(id); const o = proxy || this.objects.get(id); if (!o) return; if (proxy) { const t = this.objects.get(id); proxy.position.copy(t.position); proxy.quaternion.copy(t.quaternion); } this.gizmo.attach(o); }
  setMode(mode) { this.gizmo.setMode(mode); this.gizmoAxes(); this.request(); }
  setSnap(on) { this.snap = on; this.gizmo.setTranslationSnap(on ? 0.25 : null); this.gizmo.setRotationSnap(on ? 15 * DEG : null); this.gizmo.setScaleSnap(on ? 0.1 : null); }
  setSpace(local) { this.gizmo.setSpace(local ? 'local' : 'world'); }
  setGrid(on) { this.showGrid = on; this.grid.visible = on && !this.is2D; if (this.grid2d) this.grid2d.visible = on && this.is2D; this.request(); }
  frame(id) {
    let box;
    if (Array.isArray(id)) { box = new THREE.Box3(); for (const x of id) { const ob = this.objects.get(x); if (ob) box.expandByObject(ob); } if (box.isEmpty()) return; } // several objects
    else { const o = id ? this.objects.get(id) : this.content; if (!o) return; box = new THREE.Box3().setFromObject(o); if (box.isEmpty()) box.setFromCenterAndSize(o.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(1, 1, 1)); }
    const c = box.getCenter(new THREE.Vector3()); const size = Math.max(0.5, box.getSize(new THREE.Vector3()).length());
    if (this.is2D) { const sz = box.getSize(new THREE.Vector3()); const a = this.container.clientWidth / Math.max(1, this.container.clientHeight); const need = Math.max(sz.y, sz.x / a, 1) * 1.3 + 0.5; this.apply2DView({ target: [c.x, c.y], zoom: VIEW2D_HEIGHT / need }); return; }
    if (this.camera.isOrthographicCamera) { const sz = box.getSize(new THREE.Vector3()); const R = this.activePane?.rect; const a = R ? R.w / Math.max(1, R.h) : 1; const dir = this.camera.position.clone().sub(this.orbit.target).normalize(); const k = this.camera.userData.kind; const across = k === 'top' || k === 'bottom' ? [sz.x, sz.z] : k === 'left' || k === 'right' ? [sz.z, sz.y] : [sz.x, sz.y]; this.orbit.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, 500); this.camera.zoom = THREE.MathUtils.clamp(ORTHO_H / (Math.max(across[1], across[0] / a, 0.2) * 1.35), 0.01, 500); this.camera.updateProjectionMatrix(); this.request(); return; }
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize(); this.orbit.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, size * 1.4 + 1); this.request();
  }
  view(name) { if (this.is2D) return; if (this.panes && this.activePane) { this.setPaneCamera(this.activePane, name === 'perspective' ? 'persp' : name); return; } const t = this.orbit.target; const d = Math.max(4, this.camera.position.distanceTo(t)); const v = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], perspective: [0.6, 0.5, 0.8] }[name]; if (!v) return; this.camera.position.copy(t).add(new THREE.Vector3(...v).normalize().multiplyScalar(d)); this.camera.lookAt(t); this.request(); }
  cameraState() {
    const r = (a) => a.map((v) => +(+v).toFixed(3));
    const s3 = this.is2D ? this.state3d : { position: this.mainCam.position.toArray(), target: this.mainTarget().toArray() };
    const s2 = this.is2D ? { target: [this.orbit.target.x, this.orbit.target.y], zoom: this.camera.zoom } : this.state2d;
    const out = s3 ? { position: r(s3.position), target: r(s3.target) } : { position: [6, 5, 8], target: [0, 0.5, 0] };
    if (s2) out.view2d = { target: r(s2.target), zoom: +s2.zoom.toFixed(4) }; // the 2D view (where it looks and how close) is kept too
    return out;
  }
  setCameraState(c) {
    if (!c) return;
    this.state2d = c.view2d || null; if (c.position) this.state3d = { position: c.position, target: c.target };
    if (this.is2D) this.apply2DView(this.state2d);
    else if (c.position) { this.mainCam.position.fromArray(c.position); this.mainTarget().fromArray(c.target); if (this.camera === this.mainCam) this.orbit.update(); else this.mainCam.lookAt(this.mainTarget()); }
    this.request();
  }
  /** World position under the mouse on the ground (or on an object). */
  /** Height that puts a freshly built object on the ground. */
  restingY(rec) { const o = buildObject(rec, { getAssetURL: () => null }); o.position.set(0, 0, 0); o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); this.disposeObject(o); return b.isEmpty() ? 0 : -b.min.y; }
  bounds(id) { const o = this.objects.get(id); return o ? new THREE.Box3().setFromObject(o) : null; }
  /** 2D: the highest top of what is under x, at or below y (sprites and tile maps too, which a ray along the screen would miss). */
  surfaceBelow(x, y, skip = null) {
    let best = null; const b = new THREE.Box3();
    for (const [id, o] of this.objects) {
      if (id === skip || !o.visible || o.isLight || o.isCamera || o.userData.rec?.parent) continue;
      const rects = o.userData.rects2d;
      if (rects) { o.updateMatrixWorld(true); for (const [rx, ry, rw, rh] of rects) { b.min.set(rx, ry, 0); b.max.set(rx + rw, ry + rh, 0); b.applyMatrix4(o.matrixWorld); if (x >= b.min.x && x <= b.max.x && b.max.y <= y + 1e-6 && (best == null || b.max.y > best)) best = b.max.y; } continue; }
      b.setFromObject(o); if (b.isEmpty() || x < b.min.x || x > b.max.x || b.max.y > y + 1e-6) continue;
      if (best == null || b.max.y > best) best = b.max.y;
    }
    return best;
  }
  worldMatrix(id) { const o = this.objects.get(id); o?.updateWorldMatrix(true, false); return o ? o.matrixWorld.clone() : new THREE.Matrix4(); }
  geometryOf(id) { const o = this.objects.get(id); return o?.isMesh ? o.geometry : null; }


  /* ---------------- Split views ---------------- */
  /**
   * The canvas reports the rectangle of the view under the pointer as its own, so picking, the gizmo, the camera
   * controls and every tool (Edit, Sculpt, Pose…) work inside that view without knowing about split views.
   */
  installPaneRect(canvas) {
    const rectOf = Element.prototype.getBoundingClientRect, cw = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth').get, ch = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight').get;
    const pane = () => (this.panes && !this.is2D && this.activePane?.rect ? this.activePane : null);
    this.canvasRect = () => rectOf.call(canvas);
    canvas.getBoundingClientRect = () => { const p = pane(), c = rectOf.call(canvas); return p ? new DOMRect(c.left + p.rect.x, c.top + p.rect.y, p.rect.w, p.rect.h) : c; };
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => pane()?.rect.w ?? cw.call(canvas) });
    Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => pane()?.rect.h ?? ch.call(canvas) });
  }
  /**
   * Split views (null: the usual single view). list: [{ el (the element whose box the view fills), kind ('persp', 'top', 'front',
   * 'right', 'left', 'back', 'bottom'), shading ('smooth', 'wire', 'wireOnShaded', 'xray'), lighting ('scene' or 'default': a light
   * from the camera), show: { grid, lights, cameras, effects, gizmo, selection, axis } (false hides), isolate: [ids], gl (false: the pane
   * shows an editor instead) }]. Returns the panes with their cameras.
   */
  setPanes(list) {
    if (!list) { if (this.panes) { this.useCamera(this.mainCam); this.panes = null; this.activePane = null; this.paneRO?.disconnect(); this.paneDirty(); this.select(this.selected); this.resize(); } return null; }
    const was = !!this.panes;
    this.panes = list.map((p, i) => ({ shading: 'smooth', lighting: 'scene', ...p, show: { ...(p.show || {}) }, kind: p.kind === 'side' ? 'right' : p.kind || 'persp', index: i, gl: p.gl !== false, rect: null, cam: null }));
    for (const p of this.panes) if (p.gl) p.cam = this.camFor(p.kind);
    this.paneRO?.disconnect(); this.paneRO = new ResizeObserver(() => { this.layoutPanes(); if (this.lookThrough) this.applyLookThrough(); this.request(); });
    for (const p of this.panes) if (p.el) this.paneRO.observe(p.el);
    this.layoutPanes();
    const keep = this.panes.find((p) => p.gl && p.cam === this.camera) || this.panes.find((p) => p.gl && p.cam === this.mainCam) || this.panes.find((p) => p.gl);
    this.activePane = null; if (keep) this.setActivePane(keep);
    this.paneDirty(); if (!was) this.select(this.selected); // the selection's look changes
    if (this.lookThrough) this.applyLookThrough();
    this.request(); return this.panes;
  }
  /** Read where each view is (after the layout changed). */
  layoutPanes() {
    if (!this.panes) return; const c = this.canvasRect();
    for (const p of this.panes) { if (!p.el || !p.el.isConnected) { p.rect = null; continue; } const r = p.el.getBoundingClientRect(); p.rect = { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height }; }
  }
  /** The view at a point on screen; with activate, it becomes the view the tools work in. */
  paneAt(x, y, activate = false) {
    if (!this.panes || this.is2D) return null; const c = this.canvasRect(), px = x - c.left, py = y - c.top;
    const p = this.panes.find((q) => q.gl && q.rect && px >= q.rect.x && px < q.rect.x + q.rect.w && py >= q.rect.y && py < q.rect.y + q.rect.h) || null;
    if (p && activate && p !== this.activePane && !this.gizmo.dragging && !this.nav?.busy && !this.tool?.busy) this.setActivePane(p);
    return p;
  }
  setActivePane(p) { if (!p?.gl) return; const prev = this.activePane; this.activePane = p; this.useCamera(p.cam); if (prev !== p) this.opts.onPane?.(p, prev); this.request(); }
  /** The camera the controls, the gizmo and the tools use. */
  useCamera(cam) {
    if (!cam || cam === this.camera) return;
    (this.camera.userData.target ||= new THREE.Vector3()).copy(this.orbit.target);
    const o = this.orbit; o.object = cam; o.target.copy(cam.userData.target || new THREE.Vector3()); o._sphericalDelta?.set(0, 0, 0); o._panOffset?.set(0, 0, 0); if (o._scale != null) o._scale = 1;
    o.enableRotate = !cam.isOrthographicCamera; this.camera = cam; this.gizmo.camera = cam; o.update(); this.request();
  }
  /** The point the free perspective camera turns around. */
  mainTarget() { return this.camera === this.mainCam ? this.orbit.target : this.mainCam.userData.target; }
  /** The camera renders and videos start from: the free perspective one (or the flat 2D one). */
  outCam() { return this.is2D ? this.camera : this.mainCam; }
  camFor(kind) {
    if (!kind || kind === 'persp') return this.mainCam;
    if (kind === 'side') kind = 'right';
    this.orthos ||= {}; if (this.orthos[kind]) return this.orthos[kind];
    const d = ORTHO_DIRS[kind] || ORTHO_DIRS.front;
    const c = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 5000); c.userData.kind = kind; c.userData.target = this.mainTarget().clone();
    c.up.fromArray(d.up); c.position.copy(c.userData.target).addScaledVector(new THREE.Vector3(...d.dir), 500); c.lookAt(c.userData.target); c.zoom = 0.5; c.layers.mask = this.mainCam.layers.mask; c.updateProjectionMatrix();
    this.orthos[kind] = c; return c;
  }
  /** Show another camera in a view: 'persp', 'top', 'front', 'right' (side), 'left', 'back' or 'bottom'. */
  setPaneCamera(p, kind) {
    if (!p?.gl) return; kind = kind === 'side' ? 'right' : kind === 'perspective' ? 'persp' : kind;
    const cam = this.camFor(kind); if (p.cam === cam) return;
    p.kind = kind; p.cam = cam; if (this.activePane === p) this.useCamera(cam);
    this.opts.onPane?.(p, p); if (this.lookThrough) this.applyLookThrough(); this.request();
  }
  /** Where the free perspective camera is shown, in canvas pixels. */
  perspRect() {
    const p = this.panes && !this.is2D ? (this.activePane?.cam === this.mainCam ? this.activePane : this.panes.find((q) => q.gl && q.cam === this.mainCam)) : null;
    if (p?.rect) return { ...p.rect, pane: p };
    return { x: 0, y: 0, w: this.container.clientWidth, h: this.container.clientHeight, pane: null };
  }
  fitCam(cam, w, h) {
    const a = w / Math.max(1, h);
    if (cam.isOrthographicCamera) { const H = ORTHO_H / 2; if (cam.top !== H || Math.abs(cam.right - H * a) > 1e-6) { Object.assign(cam, { left: -H * a, right: H * a, top: H, bottom: -H }); cam.updateProjectionMatrix(); } }
    else if (Math.abs(cam.aspect - a) > 1e-6) { cam.aspect = a; cam.updateProjectionMatrix(); }
  }
  paneDirty() { this.isoDirty = true; this.specials = null; this.lightList = null; if (this.selectionStyle === 'wire') this.applyHighlight(); }
  /** Selected objects get a highlight layer: the split views draw them as a bright wireframe. */
  applyHighlight() {
    for (const o of this.hlObjs || []) o.traverse((m) => m.layers.disable(HL_LAYER));
    this.hlObjs = []; this.hlCount = 0;
    if (this.selectionStyle !== 'wire' || !this.panes) return;
    for (const id of [this.selected, ...(this.extraIds || [])]) {
      if (!id) continue; const o = this.proxies.get(id) || this.objects.get(id); if (!o) continue;
      o.traverse((m) => { m.layers.enable(HL_LAYER); if (m.isMesh) this.hlCount++; }); this.hlObjs.push(o);
    }
  }
  /** Isolated objects (Show ▸ Isolate) get the layer of their view. Lights stay, so the view keeps its lighting. */
  applyIsolate() {
    this.isoDirty = false; if (!this.panes) return;
    const sets = this.panes.slice(0, 4).map((p) => (p.gl && p.isolate?.length ? p.isolate : null));
    const all = (m) => { for (let i = 0; i < 4; i++) m.layers.disable(ISO_LAYER0 + i); };
    this.content.traverse(all);
    sets.forEach((ids, i) => {
      if (!ids) return; const L = ISO_LAYER0 + i;
      this.content.traverse((m) => { if (m.isLight) m.layers.enable(L); });
      for (const id of ids) this.objects.get(id)?.traverse((m) => m.layers.enable(L));
    });
  }
  /** Points, lines and sprites keep their own look in wireframe and see-through shading. */
  specialObjects() { if (!this.specials) { this.specials = []; this.content.traverse((m) => { if ((m.isPoints || m.isLine || m.isSprite) && m.visible) this.specials.push(m); }); } return this.specials; }
  renderPanes() {
    const r = this.renderer, H = this.canvasRect().height; if (!H) return;
    if (this.isoDirty) this.applyIsolate();
    const active = this.camera, sm = r.shadowMap, autoShadow = sm.autoUpdate; sm.autoUpdate = false; sm.needsUpdate = autoShadow || sm.needsUpdate; // shadows once a frame, shared by every view
    r.setScissorTest(true);
    try {
      for (const p of this.panes) {
        if (!p.gl || !p.rect || p.rect.w < 2 || p.rect.h < 2) continue;
        const { x, y, w, h } = p.rect, gy = H - y - h;
        r.setViewport(x, gy, w, h); r.setScissor(x, gy, w, h);
        this.fitCam(p.cam, w, h); this.gizmo.camera = p.cam;
        this.drawPane(p);
        if (p.show.axis !== false) this.drawAxes(p.cam, x, gy, h);
      }
    } finally {
      r.setScissorTest(false); sm.autoUpdate = autoShadow; this.gizmo.camera = active; this.gizmoHelper.updateMatrixWorld(true); // the gizmo's handles match the view under the pointer
    }
  }
  drawPane(p) {
    const r = this.renderer, sc = this.scene, cam = p.cam, show = p.show, M = paneMaterials();
    const shading = p.shading || 'smooth', back = [], mask = cam.layers.mask, bg = sc.background;
    const hide = (o) => { if (o?.visible) { back.push(o); o.visible = false; } };
    if (show.grid === false) hide(this.grid);
    for (const px of this.proxies.values()) { const k = px.userData.kind; if ((show.lights === false && k !== 'camera' && k !== 'particles' && k !== 'field') || (show.cameras === false && k === 'camera') || (show.effects === false && (k === 'particles' || k === 'field'))) hide(px); }
    if (show.gizmo === false) hide(this.gizmoHelper);
    if (show.selection === false) { hide(this.selBox); for (const b of this.extraBoxes.values()) hide(b); }
    const iso = p.isolate?.length && p.index < 4 ? ISO_LAYER0 + p.index : -1;
    const lit = p.lighting === 'default' ? this.headlightOn(cam) : null;
    const specials = (on) => { for (const m of this.specialObjects()) m.visible = !on; };
    const pass = (mat, layer) => { if (layer != null) cam.layers.set(layer); sc.overrideMaterial = mat || null; if (mat) specials(true); r.render(sc, cam); if (mat) specials(false); sc.overrideMaterial = null; cam.layers.mask = mask; };
    try {
      this.helpers.visible = false;
      pass(shading === 'wire' ? M.wire : shading === 'xray' ? M.xray : this.uvChecker || shading === 'uvcheck' ? M.checker : null, iso >= 0 ? iso : null); // the objects
      r.autoClear = false; sc.background = null;
      if (shading === 'wireOnShaded') pass(M.wireOver, iso >= 0 ? iso : null); // their wireframe over the shading
      if (this.hlCount && show.selection !== false && this.selectionStyle === 'wire') pass(shading === 'wire' ? M.hlWire : M.hl, HL_LAYER); // the selection, as a bright wireframe
      this.helpers.visible = true; r.render(this.helpers, cam); // grid, gizmo, light and camera handles
    } finally {
      sc.overrideMaterial = null; sc.background = bg; r.autoClear = true; cam.layers.mask = mask; this.helpers.visible = true;
      lit?.(); for (const o of back) o.visible = true;
    }
  }
  /** Default lighting: the scene's lights off, one light from the camera (to model without setting up lights). */
  headlightOn(cam) {
    if (!this.headlight) {
      this.headlight = new THREE.DirectionalLight(0xffffff, 2.2); this.headFill = new THREE.HemisphereLight(0xe8eef6, 0x404650, 1.15);
      for (const l of [this.headlight, this.headFill]) { l.visible = false; l.layers.enableAll(); } this.headlight.target.layers.enableAll();
      this.scene.add(this.headlight, this.headlight.target, this.headFill);
    }
    if (!this.lightList) { this.lightList = []; this.content.traverse((m) => { if (m.isLight) this.lightList.push(m); }); }
    const off = this.lightList.filter((l) => l.visible); for (const l of off) l.visible = false;
    cam.updateMatrixWorld(); this.headlight.position.copy(cam.position); this.headlight.target.position.copy(cam === this.camera ? this.orbit.target : cam.userData.target || new THREE.Vector3());
    this.headlight.visible = this.headFill.visible = true;
    return () => { for (const l of off) l.visible = true; this.headlight.visible = this.headFill.visible = false; };
  }
  /** The little X, Y, Z axes in the corner of each view. */
  drawAxes(cam, x, gy, h) {
    const r = this.renderer, S = 58;
    if (!this.axisScene) {
      const sc = (this.axisScene = new THREE.Scene()); this.axisCam = new THREE.OrthographicCamera(-1.35, 1.35, 1.35, -1.35, 0.1, 10);
      const arm = (dir, color, label) => {
        const m = new THREE.MeshBasicMaterial({ color, toneMapped: false, depthTest: true });
        const g = new THREE.CylinderGeometry(0.045, 0.045, 0.82, 8).translate(0, 0.41, 0); const c = new THREE.Mesh(g, m);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir)); sc.add(c);
        const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g2 = cv.getContext('2d'); g2.fillStyle = color; g2.font = 'bold 44px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText(label, 32, 34);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), toneMapped: false, depthTest: false })); sp.scale.setScalar(0.42); sp.position.set(...dir.map((v) => v * 1.06)); sc.add(sp);
      };
      arm([1, 0, 0], '#ef5350', 'X'); arm([0, 1, 0], '#5fd068', 'Y'); arm([0, 0, 1], '#4f8cff', 'Z');
    }
    const a = this.axisCam; a.quaternion.copy(cam.quaternion); a.position.set(0, 0, 4).applyQuaternion(cam.quaternion); a.updateMatrixWorld();
    const sz = Math.min(S, h * 0.3); r.setViewport(x + 4, gy + 4, sz, sz); r.setScissor(x + 4, gy + 4, sz, sz);
    r.autoClear = false; r.clearDepth(); r.render(this.axisScene, a); r.autoClear = true;
  }
  /** Polygon counts for a view's heads-up display: the scene's, and the selection's. */
  polyCount(ids = null) {
    const out = { objects: 0, verts: 0, faces: 0, tris: 0 }; const seen = new Set();
    const add = (o) => o.traverse((m) => {
      if (!m.isMesh || seen.has(m) || m.userData.helper || !m.geometry?.attributes?.position) return; seen.add(m);
      const g = m.geometry, n = m.isInstancedMesh ? m.count : 1, t = ((g.index ? g.index.count : g.attributes.position.count) / 3) * n; const topo = m.userData.topo;
      out.tris += t; out.verts += (topo?.verts ?? g.attributes.position.count) * n; out.faces += (topo?.faces ?? t) * n;
    });
    if (ids) for (const id of ids) { const o = this.objects.get(id); if (o) { out.objects++; add(o); } }
    else for (const [, o] of this.objects) { out.objects++; add(o); }
    return out;
  }

  /* ---------------- High-quality output ---------------- */
  offscreen(width, height) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true }); r.setPixelRatio(1); r.setSize(width, height, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = this.renderer.shadowMap.enabled; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = this.renderer.toneMapping; r.toneMappingExposure = this.renderer.toneMappingExposure;
    return r;
  }
  /**
   * The finished look for renders: soft contact shadows (ambient occlusion, on unless settings.ao is false), glow,
   * depth of field (settings.dof: focus on settings.dofFocus or on what the middle of the picture shows), smooth edges.
   */
  composerFor(r, cam, width, height, { still = false } = {}) {
    const s = this.doc?.settings || {}; const c = new EffectComposer(r); c.setSize(width, height); c.addPass(new RenderPass(this.scene, cam));
    if (s.ao !== false) {
      const ao = new GTAOPass(this.scene, cam, width, height); const d = this.focusDepth(cam, null); // its reach suits what the camera is looking at
      ao.updateGtaoMaterial({ radius: THREE.MathUtils.clamp(0.06 * d, 0.12, 1.5), distanceExponent: 1, thickness: 1, scale: 1, samples: still ? 32 : 16 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: still ? 8 : 5, rings: 2, samples: still ? 24 : 16 }); // stills take longer for a smoother result
      ao.blendIntensity = THREE.MathUtils.clamp(s.aoStrength ?? 1, 0, 2); c.addPass(ao);
    }
    const bloom = s.bloom || 0; if (bloom > 0) c.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), bloom, 0.4, 0.82));
    const lens = this.lensFor(cam, width, height, still); if (lens) c.addPass(lensBlurPass(this.scene, cam, lens)); // focuses again every frame: the camera and the subject can move
    c.addPass(new OutputPass()); c.addPass(new SMAAPass(width, height));
    const dispose = c.dispose.bind(c); c.dispose = () => { for (const p of c.passes) p.dispose?.(); dispose(); }; // the passes' own buffers too
    return c;
  }
  /**
   * Depth of field for a render camera: a scene camera with Depth of field on uses its own lens (focal length, f-stop,
   * sensor, focus); otherwise the scene's Depth of field setting blurs like a 50 mm lens opened by its Blur amount.
   * Returns lens() for the lens blur pass, or null.
   */
  lensFor(cam, width, height, still = false) {
    const s = this.doc?.settings || {}; const aspect = width / height;
    const id = cam.userData?.lensOf || cam.userData?.id; const rec = id ? this.doc?.objects?.find((o) => o.id === id && o.type === 'camera') : null; const C = rec?.camera;
    let L = null;
    if (C?.dof) { const sensor = sensorOf(C); const live = this.objects.get(id); L = { focal: focalFromFov(live?.isPerspectiveCamera ? live.fov : C.fov || 60, sensor, aspect), fstop: C.fstop || 2.8, sensor, focusOn: C.focusOn || null, fixed: () => (C.focusOn ? null : this.objects.get(id)?.userData.focus ?? C.focus ?? null) }; }
    else if (s.dof) { const blur = THREE.MathUtils.clamp(s.dofBlur ?? 0.5, 0, 1); L = { focal: 50, fstop: 22 * Math.pow(2, -blur * 6), sensor: SENSORS.ff, focusOn: s.dofFocus || null, fixed: () => null }; }
    if (!L) return null;
    const lens = () => {
      const live = this.objects.get(id); if (C?.dof && live?.isPerspectiveCamera) L.focal = focalFromFov(live.fov, L.sensor, aspect); // a zoom animates the lens
      const focus = L.fixed() ?? this.focusDepth(cam, L.focusOn);
      return { focus, scale: blurScale({ focal: L.focal, fstop: L.fstop, focus, sensor: L.sensor, aspect }), nearest: this.nearestDepth(cam), samples: still ? 700 : 260, focal: L.focal, fstop: L.fstop };
    };
    return lens;
  }
  /** The real lens of a render camera for the photoreal renderer: { focus (m), aperture (mm across), focal, fstop }, or null when nothing is blurred. */
  lensOf(cam, width, height) { const f = this.lensFor(cam, width, height, true); if (!f) return null; const l = f(); return { focus: l.focus, aperture: l.focal / Math.max(0.5, l.fstop), focal: l.focal, fstop: l.fstop }; }
  /** How far the nearest visible thing is in front of the camera (metres, along the view), roughly: from bounding spheres. */
  nearestDepth(cam) {
    cam.updateMatrixWorld(); const from = cam.getWorldPosition(new THREE.Vector3()), fwd = cam.getWorldDirection(new THREE.Vector3());
    const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); const sph = new THREE.Sphere(); let best = Infinity;
    this.content.traverseVisible((m) => { if (!m.isMesh || !m.geometry) return; if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); sph.copy(m.geometry.boundingSphere).applyMatrix4(m.matrixWorld); if (fr.intersectsSphere(sph)) best = Math.min(best, sph.center.clone().sub(from).dot(fwd) - sph.radius); });
    return Math.max(cam.near, best);
  }
  /** How far in front of the camera (along its view) an object is, or what the middle of the picture shows. */
  focusDepth(cam, id) {
    cam.updateMatrixWorld(); const from = cam.getWorldPosition(new THREE.Vector3()), fwd = cam.getWorldDirection(new THREE.Vector3());
    const o = id ? this.objects.get(id) : null;
    if (o) { const b = new THREE.Box3().setFromObject(o); if (!b.isEmpty()) return Math.max(0.05, b.getCenter(new THREE.Vector3()).sub(from).dot(fwd)); }
    const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(0, 0), cam);
    const shown = (x) => { for (let p = x; p; p = p.parent) if (!p.visible) return false; return true; };
    const hit = ray.intersectObjects(this.content.children, true).find((hh) => hh.object.isMesh && shown(hh.object));
    if (hit) return Math.max(0.05, hit.point.clone().sub(from).dot(fwd));
    return Math.max(0.5, this.orbit.target.clone().sub(from).dot(fwd));
  }
  /** What environments need from the editor: pictures for image lighting, and a redraw once one has loaded. */
  envCtx() { return { getAssetURL: this.opts.getAssetURL, onReady: () => { this.paneDirty?.(); this.request(); }, onError: (e) => this.opts.onEnvError?.(e) }; }
  /** Waits for the scene's lighting image (if it has one) so renders never start without it. */
  async envReady() { const s = this.doc?.settings; if (s?.env === 'hdri' && s.hdri?.asset) { try { await hdriTexture(s.hdri.asset, this.envCtx(), s.hdri.kind).promise; } catch { /* rendered without it */ } } if (sceneHasAreaLights(this.doc)) await loadAreaLights(); }
  /** Environment maps belong to the renderer that made them, so offscreen renders get their own. */
  withEnvFor(r, fn) {
    const sc = this.scene; const saved = { bg: sc.background, env: sc.environment, fog: sc.fog, ei: sc.environmentIntensity, bb: sc.backgroundBlurriness };
    const hiddenStars = []; sc.children.forEach((c) => { if (c.isPoints && c.material?.sizeAttenuation === false) { hiddenStars.push(c); c.visible = false; } });
    const tmp = setupEnvironment(sc, r, this.doc?.settings || {}, null, this.envCtx());
    const restore = () => { tmp.dispose(); Object.assign(sc, { background: saved.bg, environment: saved.env, fog: saved.fog, environmentIntensity: saved.ei, backgroundBlurriness: saved.bb }); hiddenStars.forEach((c) => (c.visible = true)); };
    try { const out = fn(); if (out?.then) return out.finally(restore); restore(); return out; } catch (e) { restore(); throw e; }
  }
  withHelpersHidden(fn) {
    const g = this.helpers.visible; const sel = this.selBox?.visible; this.helpers.visible = false;
    const cages = []; this.content.traverse((m) => { if ((m.userData.cage || m.userData.editorOnly) && m.visible) { m.visible = false; cages.push(m); } }); // smooth-preview cages and curve lines are for the editor only
    try { return fn(); } finally { this.helpers.visible = g; if (this.selBox) this.selBox.visible = sel; cages.forEach((m) => { m.visible = true; }); this.request(); }
  }
  /**
   * A render pass for compositing, from the render camera (PNG Blob): matte (white where things are), depth (16-bit gray,
   * near white unless nearBlack; the file notes the distances it covers), normal (which way surfaces face, as seen from
   * the camera, normal maps included), id (one flat color per object; the file lists which color is which).
   */
  async renderPass(kind, { width = 1920, height = 1080, nearBlack = false, cam: useCam = null } = {}) {
    await rigidReady(this); finishCloth(this);
    await this.envReady();
    const r = new THREE.WebGLRenderer({ antialias: kind === 'matte' || kind === 'normal', preserveDrawingBuffer: true, alpha: true }); r.setPixelRatio(1); r.setSize(width, height, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.setClearColor(0x000000, kind === 'matte' ? 1 : 0);
    const cam = useCam || this.renderCam(width, height); const sc = this.scene; const made = []; const swapped = []; const hidden = [];
    const saved = { bg: sc.background, fog: sc.fog }; sc.background = null; sc.fog = null;
    for (const c of sc.children) if (c !== this.content && c.visible && !c.isLight) { c.visible = false; hidden.push(c); } // the sky's sun, stars, helpers
    const recOf = (o) => { while (o && o !== this.content) { if (o.userData?.id && o.parent === this.content) return o.userData.rec || { id: o.userData.id, name: o.name }; o = o.parent; } return null; };
    const legend = new Map(); const idColor = (rec) => {
      // The same object gets the same color in every render (from its id), well mixed so similar ids look nothing alike.
      let x = 2166136261; for (const ch of String(rec?.id || '')) x = Math.imul(x ^ ch.charCodeAt(0), 16777619);
      x ^= x >>> 16; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; x >>>= 0;
      const c = new THREE.Color().setHSL((x & 0xffff) / 65536, 0.55 + ((x >>> 16) & 0xff) / 255 * 0.4, 0.38 + ((x >>> 24) & 0xff) / 255 * 0.3);
      if (rec) legend.set(rec.id, { name: rec.name || rec.id, hex: '#' + c.getHexString() }); return c;
    };
    const depthMat = kind === 'depth' ? new THREE.ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: 'varying float vDepth; void main() { gl_FragColor = vec4(vDepth, 0.0, 0.0, 1.0); }', side: THREE.DoubleSide }) : null; if (depthMat) made.push(depthMat);
    this.content.traverse((o) => {
      if ((o.isPoints || o.isLine || o.isSprite) && o.visible) { o.visible = false; hidden.push(o); return; }
      if (!o.isMesh || !o.material) return;
      const one = (m) => {
        if (kind === 'depth') return depthMat;
        if (kind === 'normal') { const n = new THREE.MeshNormalMaterial({ normalMap: m.normalMap || null, normalScale: m.normalScale || new THREE.Vector2(1, 1), side: m.side, flatShading: !!m.flatShading }); made.push(n); return n; }
        const b = new THREE.MeshBasicMaterial({ color: kind === 'id' ? idColor(recOf(o)) : 0xffffff, side: m.side, toneMapped: false, alphaMap: m.alphaMap || null, alphaTest: m.alphaTest || 0 }); made.push(b); return b;
      };
      swapped.push([o, o.material]); o.material = Array.isArray(o.material) ? o.material.map(one) : one(o.material);
    });
    let restored = false; const restore = () => {
      if (restored) return; restored = true;
      for (const [o, m] of swapped) o.material = m; made.forEach((m) => m.dispose()); hidden.forEach((o) => { o.visible = true; }); sc.background = saved.bg; sc.fog = saved.fog;
    };
    try {
      // Draw and read back at once, then put the scene back before the slower file writing (the editor keeps drawing).
      const px = this.withHelpersHidden(() => {
        if (kind === 'depth') {
          const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType }); const f = new Float32Array(width * height * 4);
          try { r.setRenderTarget(rt); r.setClearColor(0, 0); r.clear(); r.render(sc, cam); r.readRenderTargetPixels(rt, 0, 0, width, height, f); } finally { r.setRenderTarget(null); rt.dispose(); }
          return f;
        }
        r.render(sc, cam); const gl = r.getContext(); const b = new Uint8Array(width * height * 4); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, b); return b;
      });
      restore();
      const row = (y) => (height - 1 - y) * width * 4; // GL rows run from the bottom
      if (kind === 'depth') {
        let near = Infinity, far = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 0.5) { const z = px[i]; if (z < near) near = z; if (z > far) far = z; }
        if (!(far > 0)) { near = cam.near; far = cam.far; } const span = Math.max(1e-6, far - near); const out = new Uint16Array(width * height);
        for (let y = 0; y < height; y++) for (let x = 0, i = row(y); x < width; x++, i += 4) { if (px[i + 3] <= 0.5) continue; const t = (px[i] - near) / span; out[y * width + x] = Math.round(65535 * (nearBlack ? 0.0001 + 0.9999 * t : 1 - 0.9999 * t)); }
        const [lo, hi] = nearBlack ? ['black', 'white'] : ['white', 'black'];
        return await encodePNG({ width, height, data: out, channels: 1, bitDepth: 16, text: { Software: 'Enterprise 3D', Description: `Depth from the camera: ${lo} is ${near.toFixed(3)} m, ${hi} is ${far.toFixed(3)} m; the empty background is 0.`, 'Depth near (m)': near.toFixed(4), 'Depth far (m)': far.toFixed(4) } });
      }
      const ch = kind === 'matte' ? 1 : 4; const out = new Uint8Array(width * height * ch);
      for (let y = 0; y < height; y++) for (let x = 0, i = row(y); x < width; x++, i += 4) { const o = (y * width + x) * ch; if (ch === 1) out[o] = px[i]; else { out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2]; out[o + 3] = px[i + 3]; } }
      const text = { Software: 'Enterprise 3D', Description: { matte: 'Matte: white where things are', normal: 'Surface directions seen from the camera (red right, green up, blue toward the camera)', id: 'One flat color per object' }[kind] };
      if (kind === 'id' && legend.size) text.Objects = [...legend.values()].map((v) => `${v.hex} ${v.name}`).join('; ');
      return await encodePNG({ width, height, data: out, channels: ch, text });
    } finally {
      restore(); r.dispose(); r.forceContextLoss?.(); this.request();
    }
  }
  /** Render a still image (PNG Blob). transparent: drop the background. */
  /** The camera a render uses: the view, or the scene camera looked through with its own field of view (the window may show more). */
  renderCam(width, height) {
    const cam = this.outCam().clone(); const o = this.lookThrough && !this.is2D ? this.objects.get(this.lookThrough) : null;
    if (o?.isPerspectiveCamera) { cam.fov = o.fov; cam.userData.lensOf = this.lookThrough; }
    cam.aspect = width / height; cam.updateProjectionMatrix(); return cam;
  }
  async renderImage({ width = 1920, height = 1080, transparent = false, cam: useCam = null } = {}) {
    await rigidReady(this); finishCloth(this); // cloth exactly as it is now, never half worked out
    await this.envReady();
    const r = this.offscreen(width, height); const cam = useCam || this.renderCam(width, height);
    for (const l of this.content.children) l.traverse((x) => { if (x.isLight && x.shadow) { x.userData.ms = x.shadow.mapSize.x; x.shadow.mapSize.set(4096, 4096); x.shadow.map?.dispose(); x.shadow.map = null; } });
    try {
      this.withEnvFor(r, () => this.withHelpersHidden(() => { if (transparent) { this.scene.background = null; r.setClearColor(0, 0); r.render(this.scene, cam); } else { const c = this.composerFor(r, cam, width, height, { still: true }); c.render(); c.dispose?.(); } }));
      return await new Promise((res) => r.domElement.toBlob(res, 'image/png'));
    } finally {
      for (const l of this.content.children) l.traverse((x) => { if (x.isLight && x.shadow && x.userData.ms) { x.shadow.mapSize.set(x.userData.ms, x.userData.ms); x.shadow.map?.dispose(); x.shadow.map = null; } });
      r.dispose(); r.forceContextLoss?.(); this.request();
    }
  }
  /**
   * Render frames to a video file, frame by frame (exact timing, faster than real time on most computers).
   * frame(i, t, cam) poses the scene for frame i and returns the camera to use (or nothing for `cam`).
   * Returns { blob, ext, codec }, or null when cancelled. Throws an error with code NO_ENCODER when this computer cannot encode video.
   * fast: draw as the view does (no finishing effects), for quick previews. hud(g, i, t, width, height) draws on top of each frame.
   */
  async encodeVideo({ width, height, fps = 30, frames, format = 'mp4', bitrate, signal, onProgress, frame, fast = false, hud = null }) {
    await this.envReady();
    const M = await import('mediabunny'); const fmt = format === 'webm' ? 'webm' : 'mp4';
    bitrate ||= Math.round(Math.min(60e6, Math.max(2e6, width * height * fps * 0.12)));
    const codec = await M.getFirstEncodableVideoCodec(fmt === 'webm' ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate }).catch(() => null);
    if (!codec) { const e = new Error('This computer has no video encoder for ' + fmt.toUpperCase() + ' files.'); e.code = 'NO_ENCODER'; throw e; }
    const r = this.offscreen(width, height); const cam = this.renderCam(width, height); const over = hudCanvas(width, height, hud);
    const output = new M.Output({ format: fmt === 'webm' ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const src = new M.CanvasSource(over?.canvas || r.domElement, { codec, quality: new M.Quality({ bitrate, bitrateMode: 'variable' }), keyFrameInterval: 2 });
    output.addVideoTrack(src, { frameRate: fps });
    const sc = this.scene; const saved = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity };
    const tmpEnv = setupEnvironment(sc, r, this.doc?.settings || {}, null, this.envCtx()); // environment maps belong to the renderer that made them
    const own = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; Object.assign(sc, saved);
    let composer = null, composerCam = null;
    try {
      await output.start();
      for (let i = 0; i < frames; i++) {
        if (signal?.aborted) { await output.cancel(); return null; }
        const t = i / fps; const use = frame?.(i, t, cam) || cam;
        if (!fast && composerCam !== use) { composer?.dispose?.(); composer = this.composerFor(r, use, width, height); composerCam = use; }
        Object.assign(sc, own);
        try { this.withHelpersHidden(() => (fast ? r.render(sc, use) : composer.render())); } finally { Object.assign(sc, saved); } // the editor keeps drawing in between
        over?.draw(r.domElement, i, t);
        await src.add(t, 1 / fps); onProgress?.((i + 1) / frames);
        if (i % 3 === 2) await new Promise((res) => setTimeout(res, 0)); // keep the window responsive (and Cancel clickable)
      }
      await output.finalize();
      return { blob: new Blob([output.target.buffer], { type: output.format.mimeType }), ext: output.format.fileExtension.replace(/^\./, ''), codec };
    } catch (e) {
      try { if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel(); } catch { }
      throw e;
    } finally { tmpEnv.dispose(); Object.assign(sc, saved); composer?.dispose?.(); r.dispose(); r.forceContextLoss?.(); this.request(); }
  }
  /** Fallback for computers without a video encoder: record the canvas in real time (MediaRecorder). Same frame() as encodeVideo. */
  async recordRealtime({ width, height, fps = 30, frames, signal, onProgress, frame, fast = false, hud = null }) {
    await this.envReady();
    const r = this.offscreen(width, height); const cam = this.renderCam(width, height); const over = hudCanvas(width, height, hud);
    const stream = (over?.canvas || r.domElement).captureStream(0); const track = stream.getVideoTracks()[0];
    const mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res)); rec.start();
    const sc = this.scene; const saved = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; const tmpEnv = setupEnvironment(sc, r, this.doc?.settings || {}, null, this.envCtx());
    const own = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; Object.assign(sc, saved);
    let composer = null, composerCam = null;
    try {
      for (let i = 0; i < frames; i++) {
        if (signal?.aborted) break; const use = frame?.(i, i / fps, cam) || cam;
        if (!fast && composerCam !== use) { composer?.dispose?.(); composer = this.composerFor(r, use, width, height); composerCam = use; }
        Object.assign(sc, own); try { this.withHelpersHidden(() => (fast ? r.render(sc, use) : composer.render())); } finally { Object.assign(sc, saved); }
        over?.draw(r.domElement, i, i / fps); track.requestFrame?.(); onProgress?.((i + 1) / frames); await new Promise((res) => setTimeout(res, 1000 / fps));
      }
    } finally { tmpEnv.dispose(); Object.assign(sc, saved); rec.stop(); await done; composer?.dispose?.(); r.dispose(); r.forceContextLoss?.(); this.request(); }
    if (signal?.aborted) return null;
    const type = (mime || 'video/webm').split(';')[0]; return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', codec: null };
  }
  async encodeOrRecord(opts) { try { return await this.encodeVideo(opts); } catch (e) { if (e.code !== 'NO_ENCODER' || typeof MediaRecorder === 'undefined') throw e; return this.recordRealtime(opts); } }
  /** Spin the camera around the scene and record a video (Blob, or null when cancelled). Animations play along. onProgress(0..1) */
  async recordTurntable({ seconds = 6, fps = 30, width = 1280, height = 720, orbit = true, onProgress, signal } = {}) {
    await rigidReady(this);
    const target = this.mainTarget().clone(); const off = this.mainCam.position.clone().sub(target); const radius = Math.hypot(off.x, off.z), y = off.y, a0 = Math.atan2(off.x, off.z);
    const frames = Math.max(1, Math.round(seconds * fps));
    try {
      const out = await this.encodeOrRecord({ width, height, fps, frames, signal, onProgress, frame: (i, t, cam) => {
        if (orbit) { const a = a0 + (i / frames) * Math.PI * 2; cam.position.set(target.x + Math.sin(a) * radius, target.y + y, target.z + Math.cos(a) * radius); cam.lookAt(target); }
        this.poseAll(t, true); return cam;
      } });
      return out?.blob || null;
    } finally { this.setTime(this.time, false); }
  }
  /**
   * Render the keyframe animation to a video: { blob, ext, codec } or null when cancelled.
   * cameraId: a camera in the scene to film through (it can be animated); without one the current view is used.
   */
  async renderAnimation({ width = 1920, height = 1080, fps, from = 0, to, cameraId, format = 'mp4', bitrate, onProgress, signal, fast = false, hud = null } = {}) {
    await rigidReady(this); // falling objects are never left hanging because the physics engine was still loading
    const S = animSettings(this.doc); fps ||= S.fps; to ??= S.length;
    const frames = Math.max(1, Math.round((to - from) * fps)); const camObj = cameraId ? this.objects.get(cameraId) : null; const aspect0 = camObj?.aspect;
    try {
      return await this.encodeOrRecord({ width, height, fps, frames, format, bitrate, signal, onProgress, fast, hud: hud && ((g, i, t, w, h) => hud(g, i, from + t, w, h)), frame: (i, t, cam) => {
        this.poseAll(from + t, true);
        if (camObj?.isPerspectiveCamera) { camObj.aspect = width / height; camObj.updateProjectionMatrix(); camObj.updateWorldMatrix(true, false); return camObj; }
        return cam;
      } });
    } finally { if (camObj?.isPerspectiveCamera) { camObj.aspect = aspect0; camObj.updateProjectionMatrix(); } this.setTime(this.time, false); }
  }
  thumbnail(size = 240) {
    const r = this.renderer, src = r.domElement, cam = this.outCam(); const a0 = cam.aspect;
    if (this.panes) { r.setScissorTest(false); r.setViewport(0, 0, src.width / r.getPixelRatio(), src.height / r.getPixelRatio()); if (cam.isPerspectiveCamera) { cam.aspect = src.width / src.height; cam.updateProjectionMatrix(); } }
    this.withHelpersHidden(() => r.render(this.scene, cam));
    const c = document.createElement('canvas'); c.width = size; c.height = Math.round(size * (src.height / src.width)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    if (this.panes && cam.isPerspectiveCamera) { cam.aspect = a0; cam.updateProjectionMatrix(); this.request(); }
    return c.toDataURL('image/jpeg', 0.8);
  }
  /** The scene (without editor helpers) for exporters. */
  exportRoot(onlyId) { const root = onlyId ? this.objects.get(onlyId) : this.content; return root; }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.gizmo.dispose(); this.orbit.dispose(); this.env?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }
}

const HL_LAYER = 2, ISO_LAYER0 = 3; // three.js layers: the selection's wireframe, and each split view's isolated objects
const ORTHO_H = 10; // meters an orthographic view shows top to bottom at zoom 1
const ORTHO_DIRS = { top: { dir: [0, 1, 0], up: [0, 0, -1] }, bottom: { dir: [0, -1, 0], up: [0, 0, 1] }, front: { dir: [0, 0, 1], up: [0, 1, 0] }, back: { dir: [0, 0, -1], up: [0, 1, 0] }, right: { dir: [1, 0, 0], up: [0, 1, 0] }, left: { dir: [-1, 0, 0], up: [0, 1, 0] } };
let paneMats = null, TEMPLATE_MAT = null;
function paneMaterials() {
  if (paneMats) return paneMats;
  const biased = (m, key) => { m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tgl_Position.z -= 0.0007 * gl_Position.w;'); }; m.customProgramCacheKey = () => key; return m; }; // drawn just in front of the surface
  paneMats = {
    wire: new THREE.MeshBasicMaterial({ color: 0xa9b6c8, wireframe: true, toneMapped: false }),
    wireOver: biased(new THREE.MeshBasicMaterial({ color: 0x07090c, wireframe: true, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }), 'wo'),
    hl: biased(new THREE.MeshBasicMaterial({ color: 0x3fe0a5, wireframe: true, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false }), 'hl'),
    hlWire: biased(new THREE.MeshBasicMaterial({ color: 0x5cffb8, wireframe: true, depthWrite: false, toneMapped: false }), 'hw'),
    xray: new THREE.MeshLambertMaterial({ color: 0xc8d0dc, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }),
    checker: (() => { const t = new THREE.CanvasTexture(uvTestCanvas()); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }); })(),
  };
  return paneMats;
}
let testCanvas = null;
/**
 * A UV test picture (1024 px): an 8 × 8 checker with a name in every square (A1 at the bottom left, H8 at the top right),
 * so stretching, squashing, turned or mirrored pieces show at a glance. Shared by the 3D view and the UV editor.
 */
export function uvTestCanvas() {
  if (testCanvas) return testCanvas;
  const S = 1024, n = 8, c = S / n; const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d');
  const hues = [8, 32, 52, 140, 175, 205, 255, 300]; // one hue per row, so a piece's place in the picture is easy to read
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    const x = col * c, y = (n - 1 - row) * c; const dark = (row + col) % 2 === 0;
    g.fillStyle = dark ? '#3a3f48' : '#c9ced6'; g.fillRect(x, y, c, c);
    g.fillStyle = `hsla(${hues[row]}, 70%, ${dark ? 62 : 42}%, 0.9)`; g.fillRect(x + c * 0.1, y + c * 0.1, c * 0.12, c * 0.12); // a corner mark shows which way is up and whether it is mirrored
    g.fillStyle = dark ? '#e9ecf1' : '#20242b'; g.font = `600 ${Math.round(c * 0.3)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String.fromCharCode(65 + col) + (row + 1), x + c / 2, y + c / 2 + c * 0.02);
    g.strokeStyle = dark ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.16)'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, c - 2, c - 2);
  }
  g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 4; g.strokeRect(2, 2, S - 4, S - 4);
  testCanvas = cv; return cv;
}
/** How many meters tall the 2D view is at zoom 1. */
export const VIEW2D_HEIGHT = 12;
const FLAT_HIDDEN = new Set(['directional', 'hemisphere', 'ambient']); // 2D: the sun and sky light have no place on the screen (pictures are not lit unless asked)
export function poseOf(o) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { position: o.position.toArray().map(r), rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => r(v / DEG)), scale: o.scale.toArray().map(r) };
}
