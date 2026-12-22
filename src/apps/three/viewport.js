// Editor viewport shared by Enterprise 3D and Enterprise Engine.
import * as THREE from 'three';
import { OrbitControls, TransformControls, EffectComposer, RenderPass, UnrealBloomPass, OutputPass, SMAAPass } from 'three/addons';
import { buildObject, applyTransform, setupEnvironment, animatePose, DEG, loadFont, geometryKey } from './build.js';

const SIG_KEYS = ['type', 'geometry', 'modifiers', 'material', 'light', 'model', 'camera', 'castShadow', 'receiveShadow'];
const sigOf = (r) => JSON.stringify(SIG_KEYS.map((k) => (k === 'geometry' ? geometryKey(r.geometry) : r[k])));

export class Viewport {
  /** opts: { getAssetURL(id), onSelect(id|null), onTransformStart(id), onTransform(id, pose), onTransformEnd(id), onContext(e, id) } */
  constructor(container, opts = {}) {
    this.opts = opts; this.container = container; this.objects = new Map(); this.sigs = new Map(); this.proxies = new Map();
    this.selected = null; this.animating = false; this.showGrid = true; this.snap = false; this.needs = 2; this.t0 = performance.now();
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(2, devicePixelRatio)); r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.append(r.domElement); r.domElement.style.display = 'block'; r.domElement.tabIndex = 0; r.domElement.style.outline = 'none';
    this.scene = new THREE.Scene(); this.content = new THREE.Group(); this.content.name = '__content'; this.helpers = new THREE.Group(); this.helpers.name = '__helpers';
    this.scene.add(this.content, this.helpers);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000); this.camera.position.set(6, 5, 8);
    this.grid = new THREE.GridHelper(40, 40, 0x5b6270, 0x3a3f48); this.grid.material.transparent = true; this.grid.material.opacity = 0.55; this.grid.material.depthWrite = false; this.grid.renderOrder = -1; this.grid.position.y = 0.002; this.helpers.add(this.grid);
    this.orbit = new OrbitControls(this.camera, r.domElement); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.12; this.orbit.screenSpacePanning = true; this.orbit.zoomToCursor = true; this.orbit.target.set(0, 0.5, 0);
    this.orbit.addEventListener('change', () => this.request());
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
    container.addEventListener('pointerdown', (e) => { if (e.target === r.domElement && this.tool?.capture?.(e)) { e.stopPropagation(); down = null; r.domElement.focus({ preventScroll: true }); } }, true);
    container.addEventListener('wheel', (e) => { if (e.target === r.domElement && this.tool?.wheel?.(e)) { e.stopPropagation(); e.preventDefault(); } }, { capture: true, passive: false });
    r.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, b: e.button }; r.domElement.focus({ preventScroll: true }); });
    r.domElement.addEventListener('pointermove', (e) => { if (!e.buttons) this.tool?.hover?.(e); });
    r.domElement.addEventListener('pointerleave', (e) => this.tool?.leave?.(e));
    r.domElement.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.gizmo.dragging) { down = null; return; }
      down = null;
      if (e.button === 0 && this.tool?.click) { this.tool.click(e); return; }
      if (e.button === 2 && this.tool?.context) { this.tool.context(e); return; }
      const id = this.pick(e);
      if (e.button === 0) opts.onSelect?.(id, e); // the event says whether Shift or Ctrl adds to the selection
      else if (e.button === 2) { if (id) opts.onSelect?.(id, e); opts.onContext?.(e, id); }
    });
    r.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
    r.domElement.addEventListener('dblclick', (e) => { if (this.tool?.dbl) { this.tool.dbl(e); return; } const id = this.pick(e); if (id) this.frame(id); });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(container);
    const loop = () => { this.raf = requestAnimationFrame(loop); this.tick(); }; this.raf = requestAnimationFrame(loop);
    this.envSig = null; this.env = null;
  }
  request(n = 2) { this.needs = Math.max(this.needs, n); }
  resize() { const w = this.container.clientWidth, h = this.container.clientHeight; if (!w || !h) return; this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.request(); }
  tick() {
    const changed = this.orbit.update();
    if (this.animating && this.doc) { const t = (performance.now() - this.t0) / 1000; for (const rec of this.doc.objects) if (rec.anim?.length) { const o = this.objects.get(rec.id); if (o && o !== this.gizmo.object) animatePose(o, rec, t); } this.selBox?.update(); this.needs = 1; }
    if (this.tool?.tick?.()) this.needs = Math.max(this.needs, 1);
    if (!this.needs && !changed) return; this.needs = Math.max(0, this.needs - 1);
    if (!this.container.isConnected || !this.container.clientWidth) return;
    for (const b of this.extraBoxes.values()) b.update();
    for (const [id, p] of this.proxies) { const o = this.objects.get(id); if (o) { p.position.copy(o.getWorldPosition(new THREE.Vector3())); if (p.userData.kind !== 'point') p.quaternion.copy(o.getWorldQuaternion(new THREE.Quaternion())); p.visible = o.visible || this.selected === id; if (p.userData.line && o.target) { p.updateMatrixWorld(); const l = p.userData.line; l.geometry.setFromPoints([new THREE.Vector3(), p.worldToLocal(o.target.position.clone())]); l.computeLineDistances(); } } }
    this.renderer.render(this.scene, this.camera);
  }

  /** Bring the three.js scene in line with the scene document. Cheap when little changed. */
  async sync(doc) {
    this.doc = doc;
    const envSig = JSON.stringify(doc.settings || {});
    if (envSig !== this.envSig) { this.envSig = envSig; this.env = setupEnvironment(this.scene, this.renderer, doc.settings, this.env); }
    if (doc.objects.some((o) => o.geometry?.kind === 'text')) { const had = !!this.fontReady; this.fontReady = await loadFont(new URL('../../../vendor/three/helvetiker_bold.typeface.json', import.meta.url).href); if (!had && this.fontReady) for (const r of doc.objects) if (r.geometry?.kind === 'text') this.sigs.delete(r.id); }
    const ids = new Set(doc.objects.map((r) => r.id));
    for (const [id, o] of this.objects) if (!ids.has(id)) { this.removeObject(id, o); }
    const ctx = { getAssetURL: this.opts.getAssetURL, onAsync: () => { this.selBox?.update(); this.request(); } };
    let reselect = false;
    for (const rec of doc.objects) {
      let o = this.objects.get(rec.id); const sig = sigOf(rec);
      if (o && this.tool?.holds?.(rec.id)) { /* Sculpt mode shows its own live shape: no rebuild until it is done */ }
      else if (!o || this.sigs.get(rec.id) !== sig) {
        const fresh = buildObject(rec, ctx);
        if (o) { const kids = o.children.filter((c) => c.userData.id); kids.forEach((k) => fresh.add(k)); this.disposeObject(o); o.parent?.remove(o); }
        o = fresh; this.objects.set(rec.id, o); this.sigs.set(rec.id, sig); this.content.add(o); this.tool?.rebuilt?.(rec.id, o);
        if (o.isLight && o.target) { this.helpers.add(o.target); }
        this.makeProxy(rec, o);
        if (this.selected === rec.id) reselect = true;
      }
      if (o !== this.gizmo.object || !this.gizmo.dragging) applyTransform(o, rec);
      o.visible = rec.visible !== false; o.userData.rec = rec; o.name = rec.name || '';
      if (o.isLight && o.target) o.target.position.fromArray(rec.light?.target || [0, 0, 0]);
    }
    // Parenting
    for (const rec of doc.objects) { const o = this.objects.get(rec.id); const parent = rec.parent ? this.objects.get(rec.parent) : this.content; if (o && parent && o.parent !== parent) parent.add(o); }
    if (reselect) this.select(this.selected);
    if (this.extraIds.length) this.setExtra(this.extraIds); // rebuilt objects need new outlines
    this.grid.visible = this.showGrid; this.selBox?.update(); this.request();
  }
  removeObject(id, o) { if (this.gizmo.object === o || this.gizmo.object?.userData.proxyFor === id) this.gizmo.detach(); o.parent?.remove(o); if (o.target) this.helpers.remove(o.target); this.disposeObject(o); this.objects.delete(id); this.sigs.delete(id); const p = this.proxies.get(id); if (p) { this.helpers.remove(p); this.proxies.delete(id); } if (this.selected === id) this.select(null); }
  disposeObject(o) { o.traverse((m) => { if (m.isMesh && !m.userData.shared) { m.geometry?.dispose?.(); const mats = Array.isArray(m.material) ? m.material : [m.material]; mats.forEach((x) => x?.dispose?.()); } }); }
  // Lights and cameras get a small clickable handle in the editor (never in renders or games).
  makeProxy(rec, o) {
    const old = this.proxies.get(rec.id); if (old) { this.helpers.remove(old); this.proxies.delete(rec.id); }
    if (rec.type !== 'light' && rec.type !== 'camera') return;
    const kind = rec.type === 'camera' ? 'camera' : rec.light?.kind || 'directional'; const color = rec.type === 'camera' ? 0x8ab4ff : new THREE.Color(rec.light?.color || '#ffffff').getHex();
    const mat = new THREE.MeshBasicMaterial({ color, wireframe: kind === 'camera', toneMapped: false, depthTest: true });
    let geo; if (kind === 'camera') geo = new THREE.ConeGeometry(0.35, 0.6, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4); else if (kind === 'spot') geo = new THREE.ConeGeometry(0.2, 0.35, 12).rotateX(Math.PI / 2); else if (kind === 'directional') geo = new THREE.SphereGeometry(0.28, 16, 8); else geo = new THREE.SphereGeometry(0.16, 12, 8);
    const p = new THREE.Mesh(geo, mat); p.userData = { proxyFor: rec.id, id: rec.id, kind, helper: true };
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
    this.selected = id; if (this.selBox) { this.helpers.remove(this.selBox); this.selBox.dispose?.(); this.selBox = null; }
    if (!this.tool?.ownsGizmo) this.gizmo.detach();
    if (id && this.objects.has(id) && !this.tool?.ownsGizmo) {
      const o = this.objects.get(id); const rec = this.doc?.objects.find((r) => r.id === id);
      if (rec?.type === 'mesh' || rec?.type === 'model' || rec?.type === 'group') { this.selBox = new THREE.BoxHelper(o, 0xffc53d); this.selBox.material.depthTest = false; this.selBox.material.transparent = true; this.selBox.renderOrder = 999; this.helpers.add(this.selBox); }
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
  setMode(mode) { this.gizmo.setMode(mode); this.request(); }
  setSnap(on) { this.snap = on; this.gizmo.setTranslationSnap(on ? 0.25 : null); this.gizmo.setRotationSnap(on ? 15 * DEG : null); this.gizmo.setScaleSnap(on ? 0.1 : null); }
  setSpace(local) { this.gizmo.setSpace(local ? 'local' : 'world'); }
  setGrid(on) { this.showGrid = on; this.grid.visible = on; this.request(); }
  setAnimating(on) { this.animating = on; this.t0 = performance.now(); if (!on && this.doc) for (const rec of this.doc.objects) { const o = this.objects.get(rec.id); if (o) applyTransform(o, rec); } this.request(); }
  frame(id) {
    const o = id ? this.objects.get(id) : this.content; if (!o) return;
    const box = new THREE.Box3().setFromObject(o); if (box.isEmpty()) box.setFromCenterAndSize(o.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(1, 1, 1));
    const c = box.getCenter(new THREE.Vector3()); const size = Math.max(0.5, box.getSize(new THREE.Vector3()).length());
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize(); this.orbit.target.copy(c); this.camera.position.copy(c).addScaledVector(dir, size * 1.4 + 1); this.request();
  }
  view(name) { const t = this.orbit.target; const d = Math.max(4, this.camera.position.distanceTo(t)); const v = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0.0001], perspective: [0.6, 0.5, 0.8] }[name]; if (!v) return; this.camera.position.copy(t).add(new THREE.Vector3(...v).normalize().multiplyScalar(d)); this.camera.lookAt(t); this.request(); }
  cameraState() { return { position: this.camera.position.toArray().map((v) => +v.toFixed(3)), target: this.orbit.target.toArray().map((v) => +v.toFixed(3)) }; }
  setCameraState(c) { if (!c) return; this.camera.position.fromArray(c.position); this.orbit.target.fromArray(c.target); this.orbit.update(); this.request(); }
  /** World position under the mouse on the ground (or on an object). */
  groundPoint(e) { const rect = this.renderer.domElement.getBoundingClientRect(); const p = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1); const ray = new THREE.Raycaster(); ray.setFromCamera(p, this.camera); const hit = ray.intersectObjects(this.content.children, true)[0]; if (hit) return hit.point; const pt = new THREE.Vector3(); return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), pt) ? pt : new THREE.Vector3(); }
  /** Height that puts a freshly built object on the ground. */
  restingY(rec) { const o = buildObject(rec, { getAssetURL: () => null }); o.position.set(0, 0, 0); o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); this.disposeObject(o); return b.isEmpty() ? 0 : -b.min.y; }
  bounds(id) { const o = this.objects.get(id); return o ? new THREE.Box3().setFromObject(o) : null; }
  worldMatrix(id) { const o = this.objects.get(id); o?.updateWorldMatrix(true, false); return o ? o.matrixWorld.clone() : new THREE.Matrix4(); }
  geometryOf(id) { const o = this.objects.get(id); return o?.isMesh ? o.geometry : null; }

  /* ---------------- High-quality output ---------------- */
  offscreen(width, height) {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true }); r.setPixelRatio(1); r.setSize(width, height, false);
    r.outputColorSpace = THREE.SRGBColorSpace; r.shadowMap.enabled = this.renderer.shadowMap.enabled; r.shadowMap.type = THREE.PCFSoftShadowMap; r.toneMapping = this.renderer.toneMapping; r.toneMappingExposure = this.renderer.toneMappingExposure;
    return r;
  }
  composerFor(r, cam, width, height) {
    const c = new EffectComposer(r); c.setSize(width, height); c.addPass(new RenderPass(this.scene, cam));
    const bloom = this.doc?.settings?.bloom || 0; if (bloom > 0) c.addPass(new UnrealBloomPass(new THREE.Vector2(width, height), bloom, 0.4, 0.82));
    c.addPass(new OutputPass()); c.addPass(new SMAAPass(width, height)); return c;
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
      this.withEnvFor(r, () => this.withHelpersHidden(() => { if (transparent) { this.scene.background = null; r.setClearColor(0, 0); r.render(this.scene, cam); } else { const c = this.composerFor(r, cam, width, height); c.render(); c.dispose?.(); } }));
      return await new Promise((res) => r.domElement.toBlob(res, 'image/png'));
    } finally {
      for (const l of this.content.children) l.traverse((x) => { if (x.isLight && x.shadow && x.userData.ms) { x.shadow.mapSize.set(x.userData.ms, x.userData.ms); x.shadow.map?.dispose(); x.shadow.map = null; } });
      r.dispose(); r.forceContextLoss?.(); this.request();
    }
  }
  /** Spin the camera around the scene and record a video (Blob). onProgress(0..1) */
  async recordTurntable({ seconds = 6, fps = 30, width = 1280, height = 720, orbit = true, onProgress, signal } = {}) {
    const r = this.offscreen(width, height); const cam = this.camera.clone(); cam.aspect = width / height; cam.updateProjectionMatrix();
    const stream = r.domElement.captureStream(0); const track = stream.getVideoTracks()[0];
    const mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8e6 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res)); rec.start();
    const target = this.orbit.target.clone(); const off = cam.position.clone().sub(target); const radius = Math.hypot(off.x, off.z), y = off.y, a0 = Math.atan2(off.x, off.z);
    const c = this.composerFor(r, cam, width, height); const frames = Math.round(seconds * fps); const wasAnim = this.animating; this.animating = false;
    const sc = this.scene; const saved = { bg: sc.background, env: sc.environment, fog: sc.fog, ei: sc.environmentIntensity }; const tmpEnv = setupEnvironment(sc, r, this.doc?.settings || {}, null);
    const ownEnv = { bg: sc.background, env: sc.environment, fog: sc.fog, ei: sc.environmentIntensity };
    try {
      for (let i = 0; i <= frames; i++) {
        Object.assign(sc, { background: ownEnv.bg, environment: ownEnv.env, fog: ownEnv.fog, environmentIntensity: ownEnv.ei });
        if (signal?.aborted) break; const t = i / fps;
        if (orbit) { const a = a0 + (i / frames) * Math.PI * 2; cam.position.set(target.x + Math.sin(a) * radius, target.y + y, target.z + Math.cos(a) * radius); cam.lookAt(target); }
        for (const recd of this.doc.objects) if (recd.anim?.length) { const o = this.objects.get(recd.id); if (o) animatePose(o, recd, t); }
        this.withHelpersHidden(() => c.render()); track.requestFrame?.();
        Object.assign(sc, { background: saved.bg, environment: saved.env, fog: saved.fog, environmentIntensity: saved.ei }); // the editor keeps drawing in between
        onProgress?.(i / frames); await new Promise((res) => setTimeout(res, 1000 / fps));
      }
    } finally {
      tmpEnv.dispose(); Object.assign(sc, { background: saved.bg, environment: saved.env, fog: saved.fog, environmentIntensity: saved.ei });
      rec.stop(); await done; for (const recd of this.doc.objects) { const o = this.objects.get(recd.id); if (o) applyTransform(o, recd); }
      this.animating = wasAnim; c.dispose?.(); r.dispose(); r.forceContextLoss?.(); this.request();
    }
    return new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
  }
  thumbnail(size = 240) { this.withHelpersHidden(() => this.renderer.render(this.scene, this.camera)); const c = document.createElement('canvas'); const src = this.renderer.domElement; c.width = size; c.height = Math.round(size * (src.height / src.width)); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8); }
  /** The scene (without editor helpers) for exporters. */
  exportRoot(onlyId) { const root = onlyId ? this.objects.get(onlyId) : this.content; return root; }
  dispose() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.gizmo.dispose(); this.orbit.dispose(); this.env?.dispose(); this.renderer.dispose(); this.renderer.domElement.remove(); }
}

export function poseOf(o) {
  const r = (v) => Math.round(v * 1000) / 1000;
  return { position: o.position.toArray().map(r), rotation: [o.rotation.x, o.rotation.y, o.rotation.z].map((v) => r(v / DEG)), scale: o.scale.toArray().map(r) };
}
