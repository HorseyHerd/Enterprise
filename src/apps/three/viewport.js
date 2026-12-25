// Editor viewport shared by Enterprise 3D and Enterprise Engine.
import * as THREE from 'three';
import { OrbitControls, TransformControls, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, SMAAPass, GTAOPass, BokehPass } from 'three/addons';
import { buildObject, applyTransform, setupEnvironment, applyTimeOfDay, poseAt, DEG, loadFont, geometryKey } from './build.js';
import { animSettings } from './anim.js';
import { setWaterTime } from './fx.js';
import { Flipbook } from './sprites.js';

const SIG_KEYS = ['type', 'geometry', 'modifiers', 'material', 'light', 'model', 'clips', 'camera', 'character', 'castShadow', 'receiveShadow', 'sprite', 'tilemap'];
// Animated values (keyed color, brightness, field of view…) change every frame: they are set on the live object, never rebuilt
const KEYED_FIELDS = { color: ['material', 'color'], opacity: ['material', 'opacity'], intensity: ['light', 'intensity'], lightColor: ['light', 'color'], fov: ['camera', 'fov'] };
const sigOf = (r) => JSON.stringify(SIG_KEYS.map((k) => {
  if (k === 'geometry') return geometryKey(r.geometry);
  if (k === 'clips') return r.clips ? [(r.clips.extra || []).map((x) => x.assetId), r.clips.inPlace !== false, r.clips.names || null] : null; // which clip plays, its speed and looping need no rebuild
  let v = r[k]; if (r.keys && v && typeof v === 'object') for (const [ch, [obj, f]] of Object.entries(KEYED_FIELDS)) if (obj === k && r.keys[ch]?.length) v = { ...v, [f]: k === 'material' && f === 'opacity' ? (v.opacity ?? 1) < 1 || r.keys.opacity.some((x) => x.v < 1) : 0 };
  return v;
}));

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
    this.grid = new THREE.GridHelper(40, 40, 0x5b6270, 0x3a3f48); this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.grid.material.depthWrite = false; this.grid.renderOrder = -1; this.grid.position.y = 0.002; this.helpers.add(this.grid);
    this.orbit = new OrbitControls(this.camera, r.domElement); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.12; this.orbit.screenSpacePanning = true; this.orbit.zoomToCursor = true; this.orbit.target.set(0, 0.5, 0);
    this.orbit.addEventListener('change', () => { this.request(); if (this.lookThrough && this.lookDrag) { const pose = this.lookPose(); if (pose) opts.onLookMove?.(this.lookThrough, pose); } });
    // looking through a scene camera: dragging the view moves that camera (frame the shot by hand)
    this.orbit.addEventListener('start', () => { if (this.lookThrough) { this.lookDrag = true; opts.onLookStart?.(this.lookThrough); } });
    this.orbit.addEventListener('end', () => { if (this.lookDrag) { this.lookDrag = false; opts.onLookEnd?.(this.lookThrough); } });
    this.gizmo = new TransformControls(this.camera, r.domElement); this.gizmo.setSize(0.9);
    this.gizmoHelper = this.gizmo.getHelper ? this.gizmo.getHelper() : this.gizmo; this.helpers.add(this.gizmoHelper);
    this.gizmo.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !e.value; const id = this.gizmo.object?.userData.id; if (!id) return; if (e.value) opts.onTransformStart?.(id); else opts.onTransformEnd?.(id); });
    this.gizmo.addEventListener('objectChange', () => { const o = this.gizmo.object; if (!o) return; const id = o.userData.proxyFor || o.userData.id; const target = this.objects.get(id); if (o.userData.proxyFor && target) { target.position.copy(o.position); target.quaternion.copy(o.quaternion); } this.selBox?.update(); opts.onTransform?.(id, poseOf(o)); this.request(); });
    this.gizmo.addEventListener('change', () => this.request());
    this.selBox = null; this.extraBoxes = new Map(); this.extraIds = [];
    // Picking: a click without dragging selects.
    // A tool (Edit mode, Sculpt mode) can take over: tool.capture(e) claims a drag before the camera sees it,
    // tool.click / tool.context / tool.dbl / tool.hover get clicks, and tool.ownsGizmo keeps the gizmo for itself.
    this.tool = null;
    let down = null;
    // this.nav (the camera controls of the chosen editor style) can claim a press or a scroll the same way, after the tool.
    container.addEventListener('pointerdown', (e) => { if (e.target === r.domElement && (this.tool?.capture?.(e) || this.drag2D(e) || this.nav?.down?.(e))) { e.stopPropagation(); down = null; r.domElement.focus({ preventScroll: true }); } }, true);
    container.addEventListener('wheel', (e) => { if (e.target === r.domElement && (this.tool?.wheel?.(e) || this.nav?.wheel?.(e))) { e.stopPropagation(); e.preventDefault(); } }, { capture: true, passive: false });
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
    for (const [id, p] of this.proxies) { const o = this.objects.get(id); if (o) { p.position.copy(o.getWorldPosition(new THREE.Vector3())); if (p.userData.kind !== 'point') p.quaternion.copy(o.getWorldQuaternion(new THREE.Quaternion())); p.visible = (o.visible || this.selected === id) && id !== this.lookThrough && !(this.is2D && FLAT_HIDDEN.has(p.userData.kind)); if (p.userData.line && o.target) { p.updateMatrixWorld(); const l = p.userData.line; l.geometry.setFromPoints([new THREE.Vector3(), p.worldToLocal(o.target.position.clone())]); l.computeLineDistances(); } } }
    this.renderer.render(this.scene, this.camera);
  }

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
    const envSig = JSON.stringify(doc.settings || {});
    if (envSig !== this.envSig) { this.envSig = envSig; this.env = setupEnvironment(this.scene, this.renderer, doc.settings, this.env); for (const [id, o] of this.objects) if (o.isLight) this.sigs.delete(id); } // lights start again from their own settings
    if (doc.objects.some((o) => o.geometry?.kind === 'text')) { const had = !!this.fontReady; this.fontReady = await loadFont(new URL('../../../vendor/three/helvetiker_bold.typeface.json', import.meta.url).href); if (!had && this.fontReady) for (const r of doc.objects) if (r.geometry?.kind === 'text') this.sigs.delete(r.id); }
    const ids = new Set(doc.objects.map((r) => r.id));
    for (const [id, o] of this.objects) if (!ids.has(id)) { this.removeObject(id, o); }
    const pixelArt = !!doc.settings?.game2d?.pixel; // 2D pictures: sharp pixels or smooth
    const ctx = { getAssetURL: this.opts.getAssetURL, pixelArt, onAsync: (o) => { this.selBox?.update(); this.request(); if (o?.userData?.modelLoaded && o.userData.rec?.type === 'model') this.opts.onModelLoaded?.(o.userData.id); } };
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
      o.visible = rec.visible !== false; o.userData.rec = rec; o.name = rec.name || '';
      if (o !== this.gizmo.object || !this.gizmo.dragging) poseAt(o, rec, this.time, this.playing); // after visibility: keys can hide and show
      if (o.isLight && o.target) o.target.position.fromArray(rec.light?.target || [0, 0, 0]);
    }
    // Parenting
    for (const rec of doc.objects) { const o = this.objects.get(rec.id); const parent = rec.parent ? this.objects.get(rec.parent) : this.content; if (o && parent && o.parent !== parent) parent.add(o); }
    applyTimeOfDay(this.content, this.env);
    this.emitters = [...this.objects.values()].filter((o) => o.isEmitter); for (const em of this.emitters) em.showStill(); // particles: a still picture until selected or played
    if (reselect) this.select(this.selected);
    if (this.extraIds.length) this.setExtra(this.extraIds); // rebuilt objects need new outlines
    this.grid.visible = this.showGrid && !this.is2D; if (this.grid2d) this.grid2d.visible = this.showGrid && this.is2D; this.selBox?.update(); if (this.lookThrough) this.applyLookThrough(); this.request();
  }
  /* ---------------- Animation time ---------------- */
  /** Pose every animated object for time t (loops such as spin only while playing). */
  poseAll(t, loops = false) {
    if (!this.doc) return;
    for (const rec of this.doc.objects) {
      const o = this.objects.get(rec.id); if (!o || (!rec.keys && !rec.anim?.length && !o.userData.animated && !o.userData.looped)) continue;
      if (o === this.gizmo.object && this.gizmo.dragging) continue;
      poseAt(o, rec, t, loops); o.userData.looped = loops && !!rec.anim?.length;
    }
  }
  /** Show the scene at time t (seconds). */
  setTime(t, playing = false) {
    this.time = Math.max(0, t); this.playing = playing; this.poseAll(this.time, playing); setWaterTime(this.time);
    this.selBox?.update(); for (const b of this.extraBoxes.values()) b.update();
    if (this.lookThrough) this.applyLookThrough(); this.request();
  }
  /** Look through a camera in the scene (null: back to the free view). A frame shows what a render will contain. */
  setLookThrough(id) {
    if (id && (!this.objects.get(id)?.isCamera || this.is2D)) id = null;
    if (id && !this.lookThrough) this.savedView = { ...this.cameraState(), fov: this.camera.fov };
    this.lookThrough = id || null; this.orbit.enableDamping = !this.lookThrough; this.lookDrag = false;
    for (const [pid, p] of this.proxies) p.visible = pid !== this.lookThrough;
    if (this.lookThrough) this.applyLookThrough();
    else { if (this.savedView) { this.camera.fov = this.savedView.fov; this.camera.updateProjectionMatrix(); this.setCameraState(this.savedView); } this.savedView = null; this.frameGuide?.remove(); this.frameGuide = null; }
    this.request();
  }
  /** The pose (in its parent's space) that puts the camera being looked through where the view is. */
  lookPose() {
    const o = this.objects.get(this.lookThrough); if (!o) return null;
    const m = new THREE.Matrix4().compose(this.camera.position, this.camera.quaternion, new THREE.Vector3(1, 1, 1));
    if (o.parent) { o.parent.updateWorldMatrix(true, false); m.premultiply(o.parent.matrixWorld.clone().invert()); }
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(p, q, s); const e = new THREE.Euler().setFromQuaternion(q);
    const r3 = (v) => Math.round(v * 1000) / 1000; return { position: p.toArray().map(r3), rotation: [e.x, e.y, e.z].map((v) => r3(v / DEG)) };
  }
  applyLookThrough() {
    if (this.lookDrag) return; // the view is moving the camera
    const o = this.objects.get(this.lookThrough); if (!o?.isCamera) { this.setLookThrough(null); return; }
    o.updateWorldMatrix(true, false); const s = new THREE.Vector3(); o.matrixWorld.decompose(this.camera.position, this.camera.quaternion, s);
    const w = this.container.clientWidth || 1, hh = this.container.clientHeight || 1, a = w / hh, ra = this.renderAspect || 16 / 9;
    // the render's picture fits inside the window: widen the view when the window is narrower than the picture
    this.camera.fov = a < ra ? (2 * Math.atan(Math.tan((o.fov * DEG) / 2) * (ra / a))) / DEG : o.fov; this.camera.updateProjectionMatrix();
    const d = Math.max(1, this.camera.position.distanceTo(this.orbit.target)); this.orbit.target.copy(this.camera.position).add(new THREE.Vector3(0, 0, -d).applyQuaternion(this.camera.quaternion));
    if (!this.frameGuide) { this.frameGuide = document.createElement('div'); this.frameGuide.className = 'vp-frame-wrap'; this.frameGuide.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1'; this.frameGuide.innerHTML = '<div style="position:absolute;box-shadow:0 0 0 9999px rgba(0,0,0,.45);outline:1px solid rgba(255,255,255,.55)"></div>'; this.container.append(this.frameGuide); }
    const fw = a < ra ? w : hh * ra, fh = a < ra ? w / ra : hh; Object.assign(this.frameGuide.firstChild.style, { left: (w - fw) / 2 + 'px', top: (hh - fh) / 2 + 'px', width: fw + 'px', height: fh + 'px' });
    this.request();
  }
  removeObject(id, o) { if (this.gizmo.object === o || this.gizmo.object?.userData.proxyFor === id) this.gizmo.detach(); o.parent?.remove(o); if (o.target) this.helpers.remove(o.target); this.disposeObject(o); this.objects.delete(id); this.sigs.delete(id); const p = this.proxies.get(id); if (p) { this.helpers.remove(p); this.proxies.delete(id); } if (this.selected === id) this.select(null); }
  disposeObject(o) { if (o.isEmitter) o.dispose(); o.traverse((m) => { if (m.isMesh && !m.userData.shared) { m.geometry?.dispose?.(); const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach((x) => x?.dispose?.()); } }); }
  // Lights and cameras get a small clickable handle in the editor (never in renders or games).
  makeProxy(rec, o) {
    const old = this.proxies.get(rec.id); if (old) { this.helpers.remove(old); this.proxies.delete(rec.id); }
    if (rec.type !== 'light' && rec.type !== 'camera' && rec.type !== 'particles') return;
    const kind = rec.type === 'camera' ? 'camera' : rec.type === 'particles' ? 'particles' : rec.light?.kind || 'directional'; const color = rec.type === 'camera' ? 0x8ab4ff : rec.type === 'particles' ? 0xff9a3c : new THREE.Color(rec.light?.color || '#ffffff').getHex();
    const mat = new THREE.MeshBasicMaterial({ color, wireframe: kind === 'camera' || kind === 'particles', toneMapped: false, depthTest: true });
    let geo; if (kind === 'particles') geo = new THREE.OctahedronGeometry(0.28); else if (kind === 'camera') geo = new THREE.ConeGeometry(0.35, 0.6, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4); else if (kind === 'spot') geo = new THREE.ConeGeometry(0.2, 0.35, 12).rotateX(Math.PI / 2); else if (kind === 'directional') geo = new THREE.SphereGeometry(0.28, 16, 8); else geo = new THREE.SphereGeometry(0.16, 12, 8);
    const p = new THREE.Mesh(geo, mat); p.userData = { proxyFor: rec.id, id: rec.id, kind, helper: true }; p.visible = rec.id !== this.lookThrough && !(this.is2D && FLAT_HIDDEN.has(kind));
    if (kind === 'directional' || kind === 'spot') { const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color, dashSize: 0.2, gapSize: 0.12, transparent: true, opacity: 0.6 })); p.add(line); p.userData.line = line; }
    this.helpers.add(p); this.proxies.set(rec.id, p);
  }
  /** Mouse position in -1..1 viewport coordinates. */
  ndc(e) { const rect = this.renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); }
  pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera);
    const targets = [...this.content.children, ...this.proxies.values()];
    const hits = ray.intersectObjects(targets, true).filter((h) => h.object.visible && !(h.object.isLine || h.object.isPoints));
    for (const h of hits) { let o = h.object; while (o && !o.userData.id) o = o.parent; if (o) return o.userData.proxyFor || o.userData.id; }
    return null;
  }
  select(id) {
    if (this.clipPrev && this.clipPrev.id !== id) this.stopClip();
    this.selected = id; if (this.selBox) { this.helpers.remove(this.selBox); this.selBox.dispose?.(); this.selBox = null; }
    if (!this.tool?.ownsGizmo) this.gizmo.detach();
    if (id && this.objects.has(id) && !this.tool?.ownsGizmo) {
      const o = this.objects.get(id); const rec = this.doc?.objects.find((r) => r.id === id);
      if (rec?.type === 'mesh' || rec?.type === 'model' || rec?.type === 'group' || rec?.type === 'character' || rec?.type === 'sprite' || rec?.type === 'tilemap') { this.selBox = new THREE.BoxHelper(o, 0xffc53d); this.selBox.material.depthTest = false; this.selBox.material.transparent = true; this.selBox.renderOrder = 999; this.helpers.add(this.selBox); }
      this.attach(id);
    }
    this.request();
  }
  /** The other selected objects (besides the one with the gizmo) get a lighter outline. */
  setExtra(ids = []) {
    for (const b of this.extraBoxes.values()) { this.helpers.remove(b); b.dispose?.(); }
    this.extraBoxes.clear(); this.extraIds = ids.filter((id) => id !== this.selected && this.objects.has(id));
    for (const id of this.extraIds) {
      const o = this.proxies.get(id) || this.objects.get(id);
      const b = new THREE.BoxHelper(o, 0xf59e0b); b.material.depthTest = false; b.material.transparent = true; b.material.opacity = 0.9; b.renderOrder = 998;
      this.helpers.add(b); this.extraBoxes.set(id, b);
    }
    this.request();
  }
  /** Move one object to its record's pose right away (used while several selected objects move together). */
  pose(id, rec) { const o = this.objects.get(id); if (!o) return; applyTransform(o, rec); this.extraBoxes.get(id)?.update(); this.request(); }
  attach(id) { const proxy = this.proxies.get(id); const o = proxy || this.objects.get(id); if (!o) return; if (proxy) { const t = this.objects.get(id); proxy.position.copy(t.position); proxy.quaternion.copy(t.quaternion); } this.gizmo.attach(o); }
  setMode(mode) { this.gizmo.setMode(mode); this.gizmoAxes(); this.request(); }
  setSnap(on) { this.snap = on; this.gizmo.setTranslationSnap(on ? 0.25 : null); this.gizmo.setRotationSnap(on ? 15 * DEG : null); this.gizmo.setScaleSnap(on ? 0.1 : null); }
  setSpace(local) { this.gizmo.setSpace(local ? 'local' : 'world'); }
  setGrid(on) { this.showGrid = on; this.grid.visible = on && !this.is2D; if (this.grid2d) this.grid2d.visible = on && this.is2D; this.request(); }
  frame(id) {
    const o = id ? this.objects.get(id) : this.content; if (!o) return;
    const box = new THREE.Box3().setFromObject(o); if (box.isEmpty()) box.setFromCenterAndSize(o.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(1, 1, 1));
    const c = box.getCenter(new THREE.Vector3()); const size = Math.max(0.5, box.getSize(new THREE.Vector3()).length());
    if (this.is2D) { const sz = box.getSize(new THREE.Vector3()); const a = this.container.clientWidth / Math.max(1, this.container.clientHeight); const need = Math.max(sz.y, sz.x / a, 1) * 1.3 + 0.5; this.apply2DView({ target: [c.x, c.y], zoom: VIEW2D_HEIGHT / need }); return; }
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize(); this.orbit.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, size * 1.4 + 1); this.request();
  }
  view(name) { if (this.is2D) return; const t = this.orbit.target; const d = Math.max(4, this.camera.position.distanceTo(t)); const v = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], perspective: [0.6, 0.5, 0.8] }[name]; if (!v) return; this.camera.position.copy(t).add(new THREE.Vector3(...v).normalize().multiplyScalar(d)); this.camera.lookAt(t); this.request(); }
  cameraState() {
    const r = (a) => a.map((v) => +(+v).toFixed(3));
    const s3 = this.is2D ? this.state3d : { position: this.camera.position.toArray(), target: this.orbit.target.toArray() };
    const s2 = this.is2D ? { target: [this.orbit.target.x, this.orbit.target.y], zoom: this.camera.zoom } : this.state2d;
    const out = s3 ? { position: r(s3.position), target: r(s3.target) } : { position: [6, 5, 8], target: [0, 0.5, 0] };
    if (s2) out.view2d = { target: r(s2.target), zoom: +s2.zoom.toFixed(4) }; // the 2D view (where it looks and how close) is kept too
    return out;
  }
  setCameraState(c) {
    if (!c) return;
    this.state2d = c.view2d || null; if (c.position) this.state3d = { position: c.position, target: c.target };
    if (this.is2D) this.apply2DView(this.state2d);
    else if (c.position) { this.camera.position.fromArray(c.position); this.orbit.target.fromArray(c.target); this.orbit.update(); }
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
    let bokeh = null; if (s.dof) { bokeh = new BokehPass(this.scene, cam, { focus: 5, aperture: 0.002, maxblur: 0.01 }); c.addPass(bokeh); }
    c.addPass(new OutputPass()); c.addPass(new SMAAPass(width, height));
    const dispose = c.dispose.bind(c); c.dispose = () => { for (const p of c.passes) p.dispose?.(); dispose(); }; // the passes' own buffers too
    if (bokeh) { // focus again every frame: the camera and the subject can move
      const blur = THREE.MathUtils.clamp(s.dofBlur ?? 0.5, 0, 1); const render = c.render.bind(c);
      c.render = (dt) => { const f = this.focusDepth(cam, s.dofFocus); const u = bokeh.uniforms; u.focus.value = f; u.aperture.value = (0.02 * blur) / Math.max(0.1, f); u.maxblur.value = 0.003 + 0.017 * blur; u.nearClip.value = cam.near; u.farClip.value = cam.far; render(dt); };
    }
    return c;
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
  /** Environment maps belong to the renderer that made them, so offscreen renders get their own. */
  withEnvFor(r, fn) {
    const sc = this.scene; const saved = { bg: sc.background, env: sc.environment, fog: sc.fog, ei: sc.environmentIntensity, bb: sc.backgroundBlurriness };
    const hiddenStars = []; sc.children.forEach((c) => { if (c.isPoints && c.material?.sizeAttenuation === false) { hiddenStars.push(c); c.visible = false; } });
    const tmp = setupEnvironment(sc, r, this.doc?.settings || {}, null);
    const restore = () => { tmp.dispose(); Object.assign(sc, { background: saved.bg, environment: saved.env, fog: saved.fog, environmentIntensity: saved.ei, backgroundBlurriness: saved.bb }); hiddenStars.forEach((c) => (c.visible = true)); };
    try { const out = fn(); if (out?.then) return out.finally(restore); restore(); return out; } catch (e) { restore(); throw e; }
  }
  withHelpersHidden(fn) { const g = this.helpers.visible; const sel = this.selBox?.visible; this.helpers.visible = false; try { return fn(); } finally { this.helpers.visible = g; if (this.selBox) this.selBox.visible = sel; this.request(); } }
  /** Render a still image (PNG Blob). transparent: drop the background. */
  async renderImage({ width = 1920, height = 1080, transparent = false } = {}) {
    const r = this.offscreen(width, height); const cam = this.camera.clone(); cam.aspect = width / height; cam.updateProjectionMatrix();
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
   */
  async encodeVideo({ width, height, fps = 30, frames, format = 'mp4', bitrate, signal, onProgress, frame }) {
    const M = await import('mediabunny'); const fmt = format === 'webm' ? 'webm' : 'mp4';
    bitrate ||= Math.round(Math.min(60e6, Math.max(2e6, width * height * fps * 0.12)));
    const codec = await M.getFirstEncodableVideoCodec(fmt === 'webm' ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate }).catch(() => null);
    if (!codec) { const e = new Error('This computer has no video encoder for ' + fmt.toUpperCase() + ' files.'); e.code = 'NO_ENCODER'; throw e; }
    const r = this.offscreen(width, height); const cam = this.camera.clone(); cam.aspect = width / height; cam.updateProjectionMatrix();
    const output = new M.Output({ format: fmt === 'webm' ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const src = new M.CanvasSource(r.domElement, { codec, quality: new M.Quality({ bitrate, bitrateMode: 'variable' }), keyFrameInterval: 2 });
    output.addVideoTrack(src, { frameRate: fps });
    const sc = this.scene; const saved = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity };
    const tmpEnv = setupEnvironment(sc, r, this.doc?.settings || {}, null); // environment maps belong to the renderer that made them
    const own = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; Object.assign(sc, saved);
    let composer = null, composerCam = null;
    try {
      await output.start();
      for (let i = 0; i < frames; i++) {
        if (signal?.aborted) { await output.cancel(); return null; }
        const t = i / fps; const use = frame?.(i, t, cam) || cam;
        if (composerCam !== use) { composer?.dispose?.(); composer = this.composerFor(r, use, width, height); composerCam = use; }
        Object.assign(sc, own);
        try { this.withHelpersHidden(() => composer.render()); } finally { Object.assign(sc, saved); } // the editor keeps drawing in between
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
  async recordRealtime({ width, height, fps = 30, frames, signal, onProgress, frame }) {
    const r = this.offscreen(width, height); const cam = this.camera.clone(); cam.aspect = width / height; cam.updateProjectionMatrix();
    const stream = r.domElement.captureStream(0); const track = stream.getVideoTracks()[0];
    const mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res)); rec.start();
    const sc = this.scene; const saved = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; const tmpEnv = setupEnvironment(sc, r, this.doc?.settings || {}, null);
    const own = { background: sc.background, environment: sc.environment, fog: sc.fog, environmentIntensity: sc.environmentIntensity }; Object.assign(sc, saved);
    let composer = null, composerCam = null;
    try {
      for (let i = 0; i < frames; i++) {
        if (signal?.aborted) break; const use = frame?.(i, i / fps, cam) || cam;
        if (composerCam !== use) { composer?.dispose?.(); composer = this.composerFor(r, use, width, height); composerCam = use; }
        Object.assign(sc, own); try { this.withHelpersHidden(() => composer.render()); } finally { Object.assign(sc, saved); }
        track.requestFrame?.(); onProgress?.((i + 1) / frames); await new Promise((res) => setTimeout(res, 1000 / fps));
      }
    } finally { tmpEnv.dispose(); Object.assign(sc, saved); rec.stop(); await done; composer?.dispose?.(); r.dispose(); r.forceContextLoss?.(); this.request(); }
    if (signal?.aborted) return null;
    const type = (mime || 'video/webm').split(';')[0]; return { blob: new Blob(chunks, { type }), ext: type.includes('mp4') ? 'mp4' : 'webm', codec: null };
  }
  async encodeOrRecord(opts) { try { return await this.encodeVideo(opts); } catch (e) { if (e.code !== 'NO_ENCODER' || typeof MediaRecorder === 'undefined') throw e; return this.recordRealtime(opts); } }
  /** Spin the camera around the scene and record a video (Blob, or null when cancelled). Animations play along. onProgress(0..1) */
  async recordTurntable({ seconds = 6, fps = 30, width = 1280, height = 720, orbit = true, onProgress, signal } = {}) {
    const target = this.orbit.target.clone(); const off = this.camera.position.clone().sub(target); const radius = Math.hypot(off.x, off.z), y = off.y, a0 = Math.atan2(off.x, off.z);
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
  async renderAnimation({ width = 1920, height = 1080, fps, from = 0, to, cameraId, format = 'mp4', bitrate, onProgress, signal } = {}) {
    const S = animSettings(this.doc); fps ||= S.fps; to ??= S.length;
    const frames = Math.max(1, Math.round((to - from) * fps)); const camObj = cameraId ? this.objects.get(cameraId) : null; const aspect0 = camObj?.aspect;
    try {
      return await this.encodeOrRecord({ width, height, fps, frames, format, bitrate, signal, onProgress, frame: (i, t, cam) => {
        this.poseAll(from + t, true);
        if (camObj?.isPerspectiveCamera) { camObj.aspect = width / height; camObj.updateProjectionMatrix(); camObj.updateWorldMatrix(true, false); return camObj; }
        return cam;
      } });
    } finally { if (camObj?.isPerspectiveCamera) { camObj.aspect = aspect0; camObj.updateProjectionMatrix(); } this.setTime(this.time, false); }
  }
  thumbnail(size = 240) { this.withHelpersHidden(() => this.renderer.render(this.scene, this.camera)); const c = document.createElement('canvas'); const src = this.renderer.domElement; c.width = size; c.height = Math.round(size * (src.height / src.width)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); }
  /** The scene (without editor helpers) for exporters. */
  exportRoot(onlyId) { const root = onlyId ? this.objects.get(onlyId) : this.content; return root; }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.gizmo.dispose(); this.orbit.dispose(); this.env?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }
}

/** How many meters tall the 2D view is at zoom 1. */
export const VIEW2D_HEIGHT = 12;
const FLAT_HIDDEN = new Set(['directional', 'hemisphere', 'ambient']); // 2D: the sun and sky light have no place on the screen (pictures are not lit unless asked)
export function poseOf(o) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { position: o.position.toArray().map(r), rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => r(v / DEG)), scale: o.scale.toArray().map(r) };
}
