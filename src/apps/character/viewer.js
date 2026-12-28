// Enterprise Character: the 3D view. It shows the body (with its painted skin), eyes, hair and clothes on one
// skeleton, lights them, poses them (still poses, idle, walking and running) and finds the spot on the body
// under the pointer (for placing scars).
import * as THREE from 'three';
import { OrbitControls, RoomEnvironment } from 'three/addons';
import { Baker, skinSettings, clothSettings } from './bake.js';
import { skinShading, eyeShading, corneaMaterial, eyeGeometries, hairShading } from './shading.js';
import { presetPose, gaitPose, idlePose, IDLE_PERIOD, POSES } from '../three/character.js';

const D2R = Math.PI / 180;
const DRIVEN = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'];
const STOOP = new Set(['spine', 'chest', 'neck', 'head']);
const IDENTITY = new THREE.Matrix4();
/** How long one loop of each motion lasts, in seconds. */
export const CYCLES = { idle: IDLE_PERIOD, walk: 1.1, run: 0.7 };

export const LIGHTS = [['studio', 'Studio'], ['outdoor', 'Outdoors'], ['soft', 'Soft'], ['dramatic', 'Dramatic'], ['night', 'Night']];
export const VIEW_POSES = [['bind', 'Shaping pose'], ['stand', 'Stand'], ['idle', 'Breathing'], ['walk', 'Walk'], ['run', 'Run'], ['tpose', 'T-pose'],
  ...['wave', 'cheer', 'hips', 'hero', 'crossed', 'think', 'phone', 'salute', 'point', 'fight', 'crouch', 'sit', 'kneel', 'jump', 'bow', 'dance'].filter((k) => POSES[k]).map((k) => [k, POSES[k].label])];

export function createViewer(host, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.0; // AgX keeps skin tones true where others turn them orange
  // filtered over a few texels: shadows from a large studio light have soft edges (a hair's shadow on the cheek
  // is a soft fall-off, not a hard stripe)
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'char-canvas'; host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer); const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = env;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.02, 60); camera.position.set(0.6, 1.3, 4.2);
  const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.dampingFactor = 0.12; controls.target.set(0, 0.95, 0);
  controls.minDistance = 0.25; controls.maxDistance = 14; controls.addEventListener('change', () => request());
  const baker = new Baker(renderer);

  // lights
  const key = new THREE.DirectionalLight(0xffffff, 2); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.4, bottom: -0.3, near: 0.5, far: 12 });
  const fill = new THREE.DirectionalLight(0xffffff, 0.6); const rim = new THREE.DirectionalLight(0xffffff, 1.2); const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a3026, 0.4);
  scene.add(key, key.target, fill, rim, hemi);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 64), new THREE.ShadowMaterial({ opacity: 0.28 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 64), new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false })); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.0005; scene.add(disc);

  const root = new THREE.Group(); root.name = 'Character'; scene.add(root);
  const S = { skeleton: null, bones: [], byName: new Map(), body: null, eyes: [], corneas: [], hair: null, clothes: [], marks: null, H: 1.75, pose: 'bind', poseData: null, anim: null, t0: performance.now(), turntable: false, light: 'studio', params: null, scars: [], quality: 1, kind: 'human' };
  const mats = { skin: skinShading(new THREE.MeshPhysicalMaterial({ roughness: 1, sheen: 0.15, sheenRoughness: 0.55, ior: 1.4, specularIntensity: 0.75 })), hair: hairMaterial(), eye: null, cornea: corneaMaterial() };
  let dirty = true, raf = 0, disposed = false;

  /* ---------- building ---------- */
  function clearChar() {
    for (const o of [S.body, S.hair, ...S.clothes, ...S.eyes, ...S.corneas]) if (o) { o.parent?.remove(o); o.geometry.dispose(); if (o.userData.ownMat) o.material.dispose(); }
    S.body = null; S.hair = null; S.clothes = []; S.eyes = []; S.corneas = [];
    if (S.bones[0]) root.remove(S.bones[0]);
    S.bones = []; S.byName.clear(); S.skeleton = null;
  }
  /** A new body from the worker: mesh, bones, marks (and maybe hair and clothes). */
  function setBody(msg) {
    clearChar();
    S.marks = msg.marks; S.H = msg.marks.H; S.kind = msg.marks.kind || 'human';
    const bones = msg.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name; o.position.fromArray(b.offset); o.quaternion.setFromEuler(new THREE.Euler(b.bind[0] * D2R, b.bind[1] * D2R, b.bind[2] * D2R)); o.userData.bind = b.bind.slice(); o.userData.rest = o.position.clone(); return o; });
    msg.bones.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
    root.add(bones[0]); root.updateMatrixWorld(true);
    S.bones = bones; bones.forEach((b) => S.byName.set(b.name, b));
    S.skeleton = new THREE.Skeleton(bones);
    const g = bodyGeometry(msg.mesh);
    const body = new THREE.SkinnedMesh(g, mats.skin); body.name = 'Body'; body.castShadow = true; body.receiveShadow = true; body.frustumCulled = false;
    root.add(body); body.bind(S.skeleton, IDENTITY); S.body = body;
    if (S.kind === 'human') addEyes();
    if (msg.hair) setHair(msg.hair);
    if (msg.clothes) setClothes(msg.clothes);
    applyPose(); request();
  }
  function addEyes() {
    const M = S.marks; mats.eye ||= eyeMaterial();
    for (const side of ['L', 'R']) {
      const bone = S.byName.get('eye' + side); if (!bone) continue;
      const { ball, shell } = eyeGeometries(M.eyeRadius * 0.985);
      const eye = new THREE.Mesh(ball, mats.eye); eye.name = 'Eye' + side; eye.castShadow = false; eye.receiveShadow = true;
      // the clear, wet cornea over it, drawn after the solid parts so it only adds reflections
      const cornea = new THREE.Mesh(shell, mats.cornea); cornea.name = 'Cornea' + side; cornea.castShadow = false; cornea.renderOrder = 2; eye.add(cornea); S.corneas.push(cornea);
      bone.updateMatrixWorld(true); eye.position.copy(bone.worldToLocal(new THREE.Vector3(...M['eye' + side])));
      // undo the bone's own turn so the eye looks straight ahead
      eye.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(root.getWorldQuaternion(new THREE.Quaternion())));
      bone.add(eye); S.eyes.push(eye);
    }
  }
  function setHair(hd) {
    if (S.hair) { S.hair.parent?.remove(S.hair); S.hair.geometry.dispose(); S.hair = null; }
    if (!hd || !hd.index?.length || !S.skeleton) { request(); return; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(hd.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(hd.normal, 3)); g.setAttribute('uv', new THREE.BufferAttribute(hd.uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(hd.skinIndex, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(hd.skinWeight, 4));
    g.setAttribute('strand', new THREE.BufferAttribute(hd.strand, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array((hd.position.length / 3) * 3), 3));
    if (hd.tangent) { const n = hd.position.length / 3, d = new Float32Array(n * 3); for (let i = 0; i < n; i++) { d[i * 3] = hd.tangent[i * 4]; d[i * 3 + 1] = hd.tangent[i * 4 + 1]; d[i * 3 + 2] = hd.tangent[i * 4 + 2]; } g.setAttribute('hairDir', new THREE.BufferAttribute(d, 3)); }
    g.setIndex(new THREE.BufferAttribute(hd.index, 1));
    const m = new THREE.SkinnedMesh(g, mats.hair); m.name = 'Hair'; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    root.add(m); m.bind(S.skeleton, IDENTITY); S.hair = m;
    if (S.params) colorHair(S.params);
    request();
  }
  function setClothes(list) {
    for (const c of S.clothes) { c.parent?.remove(c); c.geometry.dispose(); c.material.dispose(); }
    S.clothes = [];
    if (!S.skeleton) return;
    for (const piece of list || []) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(piece.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(piece.normal, 3)); g.setAttribute('uv', new THREE.BufferAttribute(piece.uv, 2));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(piece.skinIndex, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(piece.skinWeight, 4));
      if (piece.ao) g.setAttribute('ao', new THREE.BufferAttribute(piece.ao, 1));
      g.setIndex(new THREE.BufferAttribute(piece.index, 1)); withTangents(g);
      const mat = new THREE.MeshPhysicalMaterial({ roughness: 1, sheen: 0.35, sheenRoughness: 0.85, specularIntensity: 0.4, side: piece.ownUV ? THREE.DoubleSide : THREE.FrontSide });
      const m = new THREE.SkinnedMesh(g, mat); m.name = { top: 'Top', bottom: 'Bottom', skirt: 'Skirt', dress: 'Dress skirt' }[piece.name] || piece.name; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      m.userData.piece = { name: piece.name, garment: piece.garment, fabric: piece.fabric, ownUV: piece.ownUV }; m.userData.ownMat = true;
      root.add(m); m.bind(S.skeleton, IDENTITY); S.clothes.push(m);
    }
    if (S.params) paintClothes(S.params);
    request();
  }

  /* ---------- painting ---------- */
  function texSize() { return S.quality === 0 ? 1024 : (renderer.capabilities.maxTextureSize >= 4096 && !opts.small ? 2048 : 1024); }
  function paintSkin(p, scars = S.scars) {
    S.params = p; S.scars = scars;
    if (!S.body || S.kind !== 'human') return;
    const t = baker.skin(S.body.geometry, skinSettings(p, S.marks, scars), texSize());
    mats.skin.map = t.color.texture; mats.skin.roughnessMap = t.data.texture; mats.skin.normalMap = t.normal.texture; mats.skin.aoMap = t.data.texture;
    mats.skin.sheenColor.set(p.skinColor).multiplyScalar(0.6); mats.skin.needsUpdate = true;
    request();
  }
  function paintClothes(p) {
    S.params = p;
    for (const m of S.clothes) {
      const piece = m.userData.piece; const t = baker.cloth(m.name, m.geometry, clothSettings(p, S.marks, piece), piece.ownUV ? 512 : 1024);
      m.material.map = t.color.texture; m.material.roughnessMap = t.data.texture; m.material.normalMap = t.normal.texture; m.material.aoMap = t.data.texture;
      m.material.sheenColor.set(piece.name === 'top' || piece.name === 'dress' ? p.topColor : p.bottomColor); m.material.needsUpdate = true;
    }
    request();
  }
  function colorHair(p) {
    S.params = p; if (!S.hair) return;
    const st = S.hair.geometry.getAttribute('strand'), col = S.hair.geometry.getAttribute('color');
    const base = new THREE.Color(p.hairColor), hi = new THREE.Color(p.hairHighlightColor || p.hairColor), gray = new THREE.Color('#c9c7c2'), white = new THREE.Color('#f1efea');
    const beard = new THREE.Color(p.beardColor || p.hairColor), brow = new THREE.Color(p.browColor || p.hairColor);
    const hk = (p.hairHighlight || 0) / 100, gk = (p.hairGray || 0) / 100; const c = new THREE.Color();
    for (let i = 0; i < st.count; i++) {
      const t = st.getX(i), r = st.getY(i), kind = st.getZ(i);
      if (kind === 3) { c.copy(base).multiplyScalar(0.35); col.setXYZ(i, c.r, c.g, c.b); continue; } // lashes
      if (kind === 4) { col.setXYZ(i, 0.05, 0.05, 0.06); continue; } // hair tie
      c.copy(kind === 1 ? beard : kind === 2 ? brow : base);
      const v = 0.88 + 0.24 * fract(r * 7.13);
      c.multiplyScalar(v * (kind === 0 ? 0.6 + 0.4 * Math.min(1, t * 2.5) : 0.8 + 0.2 * Math.min(1, t * 3))); // darker toward the roots, where less light gets in
      if (fract(r * 3.7) < hk) c.lerp(hi, 0.65 * Math.min(1, 0.3 + t));
      if (fract(r * 11.3) < gk) c.lerp(fract(r * 5.1) < 0.5 ? gray : white, 0.85);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true; mats.hair.sheenColor.copy(base).lerp(new THREE.Color(1, 1, 1), 0.35); request();
  }
  function setEyes(p) {
    mats.eye ||= eyeMaterial();
    drawEye(mats.eye.userData.canvas, mats.eye.userData.glowCanvas, p.eyeColor, p.pupil, p.eyeGlow);
    mats.eye.map.needsUpdate = true; mats.eye.emissiveMap.needsUpdate = true; mats.eye.emissiveIntensity = (p.eyeGlow || 0) / 100 * 3; request();
  }

  /* ---------- posing ---------- */
  function figure() {
    const M = S.marks; if (!M) return { height: 1.75 };
    const legs = clamp(((M.hipY - M.ankleY) / M.H) / 0.479, 0.6, 1.5);
    return { height: M.H, legs, head: clamp(M.h / M.H / 0.13 * 1.0, 0.7, 2.2) };
  }
  function setBonePose(pose, bones = S.bones) {
    for (const b of bones) {
      const bind = b.userData.bind; const r = DRIVEN.includes(b.name) && pose ? pose[b.name] : null;
      let e;
      if (!pose) e = bind;
      else if (DRIVEN.includes(b.name)) { e = r ? r.slice() : [0, 0, 0]; if (STOOP.has(b.name)) e[0] += bind[0]; }
      else e = bind;
      b.quaternion.setFromEuler(new THREE.Euler(e[0] * D2R, e[1] * D2R, e[2] * D2R));
      b.position.copy(b.userData.rest);
    }
    const hips = bones[0]; if (pose?.root && hips) { hips.position.x += pose.root[0] || 0; hips.position.y += pose.root[1] || 0; hips.position.z += pose.root[2] || 0; }
  }
  /** The pose for a named pose or motion at time t (seconds); null is the shaping pose. */
  function poseAt(name, t = 0) {
    if (name === 'bind') return null;
    if (name === 'idle') return idlePose(t);
    if (name === 'walk') return gaitPose(figure(), (t / CYCLES.walk) % 1, 1.35, t);
    if (name === 'run') return gaitPose(figure(), (t / CYCLES.run) % 1, 4.2, t);
    return safePose(name);
  }
  function applyPose(t = 0) {
    if (!S.bones.length) return;
    const name = S.pose;
    if (S.kind !== 'human') { opts.animalPose?.(S, name, t); return; }
    if (name === 'idle' || name === 'walk' || name === 'run' || name === 'bind') setBonePose(poseAt(name, t));
    else { if (!S.poseData || S.poseData.name !== name) S.poseData = { name, pose: safePose(name) }; setBonePose(S.poseData.pose); }
  }
  function safePose(name) { try { return presetPose(figure(), name); } catch { return null; } }
  function setPose(name) { S.pose = name; S.poseData = null; S.t0 = performance.now(); applyPose(0); loop(); request(); }
  const animated = () => S.turntable || S.pose === 'idle' || S.pose === 'walk' || S.pose === 'run' || (S.kind !== 'human' && S.pose !== 'bind' && S.pose !== 'stand');

  /* ---------- lights and framing ---------- */
  function setLighting(name) {
    S.light = name; const L = { studio: [2.25, 0.4, 1.3, 0.28, 0.36, 0xfff4ea, 0xd6e4ff], outdoor: [2.6, 0.25, 0.6, 0.8, 0.9, 0xfff0dc, 0xbcd4ff], soft: [1.1, 0.9, 0.5, 0.6, 1.0, 0xffffff, 0xffffff], dramatic: [2.8, 0.06, 2.0, 0.08, 0.25, 0xffe2c4, 0x7aa2ff], night: [0.5, 0.15, 1.6, 0.15, 0.25, 0x9fb6ff, 0x6f8cff] }[name] || [2, 0.55, 1.3, 0.35, 0.7, 0xffffff, 0xffffff];
    key.intensity = L[0]; fill.intensity = L[1]; rim.intensity = L[2]; hemi.intensity = L[3]; scene.environmentIntensity = L[4]; key.color.setHex(L[5]); rim.color.setHex(L[6]);
    const H = S.H || 1.75;
    if (name === 'dramatic') key.position.set(2.6, 2.2 * H, 0.6); else if (name === 'outdoor') key.position.set(1.6, 3.4 * H, 2.2); else key.position.set(1.8, 2.2 * H, 2.6);
    fill.position.set(-2.4, 1.2 * H, 1.6); rim.position.set(-0.8, 1.6 * H, -2.8); key.target.position.set(0, H * 0.5, 0);
    Object.assign(key.shadow.camera, { left: -H * 0.9, right: H * 0.9, top: H * 1.3, bottom: -0.2 * H }); key.shadow.camera.updateProjectionMatrix();
    request();
  }
  function frame(what = 'body', instant = false) {
    const M = S.marks; if (!M) return;
    let target, dist;
    const bb = S.body ? new THREE.Box3().setFromObject(S.body, true) : null;
    if (what === 'face' && M.headCenter) { target = new THREE.Vector3(M.O[0], M.O[1] - 0.05 * M.h, M.O[2]); dist = M.h * 4.2; }
    else { const size = bb ? bb.getSize(new THREE.Vector3()) : new THREE.Vector3(0.6, M.H, 0.4); const c = bb ? bb.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, M.H / 2, 0); target = c; const fit = Math.max(size.y, size.x * 0.8, size.z * 0.6); dist = fit / (2 * Math.tan((camera.fov * D2R) / 2)) * 1.18; }
    const dir = camera.position.clone().sub(controls.target); if (dir.lengthSq() < 1e-6) dir.set(0.15, 0.08, 1);
    dir.normalize(); if (what === 'face') dir.set(0.25, 0.05, 1).normalize();
    controls.target.copy(target); camera.position.copy(target.clone().add(dir.multiplyScalar(dist))); controls.update(); request();
  }

  /* ---------- picking a spot on the body ---------- */
  const ray = new THREE.Raycaster(); const tri = new THREE.Triangle(); const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), bary = new THREE.Vector3();
  function pick(clientX, clientY) {
    if (!S.body) return null;
    const r = renderer.domElement.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
    const hit = ray.intersectObject(S.body, false)[0]; if (!hit || !hit.face) return null;
    const { a, b, c } = hit.face; S.body.getVertexPosition(a, va); S.body.getVertexPosition(b, vb); S.body.getVertexPosition(c, vc);
    const local = S.body.worldToLocal(hit.point.clone()); tri.set(va, vb, vc); tri.getBarycoord(local, bary);
    const P = S.body.geometry.getAttribute('position'), N = S.body.geometry.getAttribute('normal');
    const rest = new THREE.Vector3(), n = new THREE.Vector3();
    for (const [i, w] of [[a, bary.x], [b, bary.y], [c, bary.z]]) { rest.x += P.getX(i) * w; rest.y += P.getY(i) * w; rest.z += P.getZ(i) * w; n.x += N.getX(i) * w; n.y += N.getY(i) * w; n.z += N.getZ(i) * w; }
    n.normalize(); let t = new THREE.Vector3(0, 1, 0).cross(n); if (t.lengthSq() < 1e-4) t.set(1, 0, 0); t.normalize();
    return { p: rest.toArray().map(r4), n: n.toArray().map(r4), t: t.toArray().map(r4), point: hit.point };
  }

  /* ---------- drawing ---------- */
  function resize() { const w = host.clientWidth || 1, hh = host.clientHeight || 1; renderer.setSize(w, hh, false); renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = hh + 'px'; camera.aspect = w / hh; camera.updateProjectionMatrix(); request(); }
  const ro = new ResizeObserver(resize); ro.observe(host);
  function request() { dirty = true; if (!raf && !disposed) raf = requestAnimationFrame(tick); }
  function loop() { if (animated()) request(); }
  function tick() {
    raf = 0; if (disposed) return;
    const t = (performance.now() - S.t0) / 1000;
    if (animated()) { applyPose(t); if (S.turntable) root.rotation.y += 0.006; dirty = true; }
    controls.update();
    if (dirty) { renderer.render(scene, camera); dirty = false; }
    if (animated()) raf = requestAnimationFrame(tick);
  }
  /** A picture of the view (PNG blob), optionally at a given size. */
  async function snapshot(w, hh, bg) {
    const prev = renderer.getSize(new THREE.Vector2()); const prevPR = renderer.getPixelRatio(); const prevBg = scene.background;
    if (w && hh) { renderer.setPixelRatio(1); renderer.setSize(w, hh, false); camera.aspect = w / hh; camera.updateProjectionMatrix(); }
    if (bg) scene.background = new THREE.Color(bg);
    renderer.render(scene, camera);
    const blob = await new Promise((res) => renderer.domElement.toBlob(res, 'image/png'));
    scene.background = prevBg; if (w && hh) { renderer.setPixelRatio(prevPR); renderer.setSize(prev.x, prev.y, false); resize(); }
    renderer.render(scene, camera); return blob;
  }
  /** A small picture for lists: the whole body from the front, framed on its own, as a data URL. */
  function thumbnail(w = 120, hh = 150) {
    if (!S.body) return '';
    const prevPos = camera.position.clone(), prevTarget = controls.target.clone(), prevAspect = camera.aspect, prevRot = root.rotation.y;
    const prev = renderer.getSize(new THREE.Vector2()), prevPR = renderer.getPixelRatio();
    root.rotation.y = 0; root.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(S.body, true); const size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    camera.aspect = w / hh; camera.updateProjectionMatrix();
    const fitH = Math.max(size.y, (size.x * hh) / w) * 1.08; const dist = fitH / (2 * Math.tan((camera.fov * D2R) / 2));
    camera.position.set(c.x + dist * 0.2, c.y + size.y * 0.04, c.z + dist); camera.lookAt(c);
    renderer.setPixelRatio(1); renderer.setSize(w, hh, false);
    const groundWas = [ground.visible, disc.visible]; ground.visible = false; disc.visible = false;
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/webp', 0.86);
    ground.visible = groundWas[0]; disc.visible = groundWas[1];
    root.rotation.y = prevRot; camera.position.copy(prevPos); controls.target.copy(prevTarget); camera.aspect = prevAspect;
    renderer.setPixelRatio(prevPR); renderer.setSize(prev.x, prev.y, false); camera.updateProjectionMatrix(); controls.update(); resize();
    return url.startsWith('data:image/webp') ? url : renderer.domElement.toDataURL('image/jpeg', 0.86);
  }
  /** The skin nearest a point in the shaping pose, looking along a direction (for scars on named spots). */
  const restMesh = new THREE.Mesh(undefined, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  function surfaceAt(at, n, dir) {
    if (!S.body) return null;
    restMesh.geometry = S.body.geometry; restMesh.updateMatrixWorld(true);
    const A = new THREE.Vector3().fromArray(at), N = new THREE.Vector3().fromArray(n).normalize();
    ray.set(A.clone().addScaledVector(N, 0.4), N.clone().negate()); ray.far = 0.8;
    let best = null, bd = Infinity;
    for (const hit of ray.intersectObject(restMesh, false)) {
      if (!hit.face || hit.face.normal.dot(N) <= 0.05) continue;
      const d = hit.point.distanceTo(A); if (d < bd) { bd = d; best = hit; }
    }
    ray.far = Infinity; if (!best) return null;
    const { a, b, c } = best.face; const P = S.body.geometry.getAttribute('position'), NN = S.body.geometry.getAttribute('normal');
    va.fromBufferAttribute(P, a); vb.fromBufferAttribute(P, b); vc.fromBufferAttribute(P, c); tri.set(va, vb, vc); tri.getBarycoord(best.point, bary);
    const nn = new THREE.Vector3();
    for (const [i, w] of [[a, bary.x], [b, bary.y], [c, bary.z]]) { nn.x += NN.getX(i) * w; nn.y += NN.getY(i) * w; nn.z += NN.getZ(i) * w; }
    nn.normalize();
    const D = new THREE.Vector3().fromArray(dir || [1, 0, 0]); let t = D.addScaledVector(nn, -D.dot(nn));
    if (t.lengthSq() < 1e-6) { t = new THREE.Vector3(0, 1, 0).cross(nn); if (t.lengthSq() < 1e-4) t.set(1, 0, 0); }
    t.normalize();
    return { p: best.point.toArray().map(r4), n: nn.toArray().map(r4), t: t.toArray().map(r4) };
  }
  function dispose() { disposed = true; cancelAnimationFrame(raf); ro.disconnect(); clearChar(); baker.dispose(); controls.dispose(); renderer.dispose(); env.dispose(); pmrem.dispose(); renderer.domElement.remove(); }
  setLighting('studio'); resize();
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); opts.onContextLost?.(); });

  return {
    renderer, scene, camera, controls, root, baker, state: S, mats,
    setBody, setHair, setClothes, paintSkin, paintClothes, colorHair, setEyes, setPose, setLighting, frame, pick, surfaceAt, thumbnail, snapshot, request, dispose,
    setQuality(q) { S.quality = q; },
    /** Puts other bones (made like this character's, with userData.bind and userData.rest) into a pose at time t. */
    poseInto(bones, name, t = 0) { setBonePose(poseAt(name, t), bones); },
    setTurntable(on) { S.turntable = !!on; if (!on) root.rotation.y = 0; loop(); request(); },
    get hasBody() { return !!S.body; },
  };
}

/* ---------- helpers ---------- */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fract = (x) => x - Math.floor(x);
const r4 = (v) => Math.round(v * 10000) / 10000;
function bodyGeometry(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3)); g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(m.skinIndex, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4));
  g.setAttribute('slots', new THREE.BufferAttribute(m.slots, 4));
  const ib = new THREE.InterleavedBuffer(m.coords, 6); g.setAttribute('coordsA', new THREE.InterleavedBufferAttribute(ib, 3, 0)); g.setAttribute('coordsB', new THREE.InterleavedBufferAttribute(ib, 3, 3));
  if (m.ao) g.setAttribute('ao', new THREE.BufferAttribute(m.ao, 1));
  g.setIndex(new THREE.BufferAttribute(m.index, 1)); g.computeBoundingSphere(); g.computeBoundingBox();
  withTangents(g);
  return g;
}
/** Tangents along the texture's u direction, which the painted normal maps are measured against. */
/**
 * Tangents for the normal maps. Where a triangle has no area in the texture (a hem strip, a sliver) the
 * computed tangent is not a number and the normal map turned those spots black: they get any direction
 * across the normal instead (such spots show no texture detail anyway).
 */
function withTangents(g) {
  try { g.computeTangents(); } catch { return g; } // the normal maps then fall back to screen-space tangents
  const t = g.getAttribute('tangent'), n = g.getAttribute('normal'); if (!t || !n) return g;
  for (let i = 0; i < t.count; i++) {
    const x = t.getX(i), y = t.getY(i), z = t.getZ(i);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && x * x + y * y + z * z > 1e-12 && Number.isFinite(t.getW(i))) continue;
    const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i); const up = Math.abs(ny) < 0.9;
    const ax = up ? 0 : 1, ay = up ? 1 : 0; // any axis not along the normal
    const tx = ay * nz, ty = -ax * nz, tz = ax * ny - ay * nx; const l = Math.hypot(tx, ty, tz) || 1;
    t.setXYZW(i, tx / l, ty / l, tz / l, 1);
  }
  t.needsUpdate = true; return g;
}
function radialTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  const gr = x.createRadialGradient(128, 128, 10, 128, 128, 128); gr.addColorStop(0, 'rgba(255,255,255,0.10)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** Hair: a strip of fibers with soft sides and uneven tips; the strands' own colors tint it. */
/** Hair cards: many fine strands per card, thinning toward the card's edges and tip so no card edge shows. */
function hairMaterial() {
  const W = 256, H = 1024; const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) / 1.5; // about -1..1, most near 0
  x.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const fx = W / 2 + gauss() * W * 0.46, edge = Math.abs(fx - W / 2) / (W / 2); // strands near the edges are fewer, shorter and fainter
    const end = H * (0.02 + Math.pow(rnd(), 1.6) * 0.45 + edge * 0.3), w = 1.1 + rnd() * 1.6, v = Math.round(185 + rnd() * 70);
    x.strokeStyle = `rgba(${v},${v},${v},${(0.55 + rnd() * 0.45) * (1 - 0.55 * edge * edge)})`; x.lineWidth = w; x.beginPath();
    let px = fx, dx = (rnd() - 0.5) * 0.6; x.moveTo(px, H);
    for (let y = H; y > end; y -= 24) { dx += (rnd() - 0.5) * 0.5; dx *= 0.9; px += dx; x.lineTo(px, y); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return hairShading(new THREE.MeshPhysicalMaterial({ map: t, vertexColors: true, alphaTest: 0.35, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.5, specularIntensity: 0.5 }));
}
function eyeMaterial() {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 1024; const glowCanvas = document.createElement('canvas'); glowCanvas.width = 256; glowCanvas.height = 256;
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const glow = new THREE.CanvasTexture(glowCanvas); glow.colorSpace = THREE.SRGBColorSpace;
  // the shine is on the cornea above it; the eyeball itself is the soft, moist white and the iris under it
  const m = eyeShading(new THREE.MeshPhysicalMaterial({ map, roughness: 0.5, specularIntensity: 0.4, emissive: 0xffffff, emissiveMap: glow, emissiveIntensity: 0 }));
  m.userData.canvas = canvas; m.userData.glowCanvas = glowCanvas; drawEye(canvas, glowCanvas, '#5a3a22', 42, 0);
  return m;
}
/**
 * An eye laid out round its front (the texture's top edge is the centre of the pupil; down the texture is
 * the angle from the front, across it the angle round): pupil, iris, the white and the back. The iris has
 * fibres running out from the pupil, a ring of a different shade round the pupil, small dark crypts and a
 * dark rim; the white has fine blood vessels where it shows between the lids (left and right).
 */
export function drawEye(canvas, glowCanvas, color = '#5a3a22', pupil = 42, glowAmt = 0) {
  const W = canvas.width, H = canvas.height; const x = canvas.getContext('2d');
  const irisY = H * (31 / 180), pupY = irisY * clamp(pupil / 100, 0.15, 0.85);
  const base = hexRgb(color).map((v) => v / 255); const lum = base[0] * 0.3 + base[1] * 0.55 + base[2] * 0.15;
  // the ring round the pupil: amber in light eyes (as in hazel and many green or blue eyes), deeper in brown ones
  const amber = [0.62, 0.42, 0.16].map((v) => v * clamp(lum * 1.6 + 0.25, 0.35, 1.1));
  const inner = base.map((v, i) => v * (1 - clamp(1.2 - lum * 2.4, 0, 0.55)) + amber[i] * clamp(1.2 - lum * 2.4, 0, 0.55));
  const hash = (i) => { let h = Math.imul(i | 0, 374761393) ^ 0x5bd1e995; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const n1 = (t, per, salt = 0) => { const i = Math.floor(t), f = t - i, s = f * f * (3 - 2 * f); const a = hash((((i % per) + per) % per) + salt * 7919), b = hash(((((i + 1) % per) + per) % per) + salt * 7919); return a + (b - a) * s; };
  const n2 = (u, v, per, salt = 0) => { const j = Math.floor(v), f = v - j, s = f * f * (3 - 2 * f); const a = n1(u, per, salt + j * 31), b = n1(u, per, salt + (j + 1) * 31); return a + (b - a) * s; };
  const img = x.createImageData(W, H); const d = img.data;
  // (an off-white: a paper-white eye reads as painted, and it is what the lids shade that keeps it from glowing)
  const scl0 = [0.85, 0.82, 0.785], scl1 = [0.8, 0.69, 0.65], back = [0.6, 0.38, 0.36];
  for (let py = 0; py < H; py++) {
    const y = py + 0.5, theta = (y / H) * 180;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W; let r, g, b;
      if (y < irisY + 1.5) {
        const t = clamp((y - pupY) / (irisY - pupY), 0, 1);
        const tc = 0.3 + 0.07 * (n1(u * 14, 14, 3) - 0.5); // the collarette, a wavy ring a third of the way out
        const fib = 0.55 * n1(u * 150 + t * 2.5, 150, 1) + 0.3 * n1(u * 420 - t * 4, 420, 2) + 0.15 * n1(u * 900, 900, 5);
        const zone = t < tc ? inner : base;
        let k = 0.62 + 0.62 * fib; // fibres
        k *= 1 + 0.45 * Math.exp(-(((t - tc) / 0.045) ** 2)); // the collarette is raised and catches light
        k *= 0.88 + 0.24 * Math.sin(Math.PI * clamp(t, 0, 1)); // a little lighter mid-iris
        if (t > tc) { const cr = n2(u * 46, t * 7, 46, 9); k *= 1 - 0.45 * clamp((cr - 0.68) / 0.12, 0, 1); } // crypts
        k *= 1 - 0.12 * Math.exp(-(((t - 0.72) / 0.025) ** 2)) - 0.1 * Math.exp(-(((t - 0.83) / 0.02) ** 2)); // contraction furrows
        const rim = clamp((t - 0.78) / 0.22, 0, 1); k *= 1 - 0.72 * rim * rim; // the dark rim at the iris's edge
        const ruff = clamp(1 - (y - pupY) / 2.2, 0, 1); k *= 1 - 0.7 * ruff; // the dark edge of the pupil
        r = zone[0] * k; g = zone[1] * k; b = zone[2] * k;
        if (y < pupY) { const e = clamp((pupY - y) / 1.5, 0, 1); r = r * (1 - e) + 0.012 * e; g = g * (1 - e) + 0.01 * e; b = b * (1 - e) + 0.01 * e; }
        if (y > irisY - 1.5) { const e = clamp((y - (irisY - 1.5)) / 3, 0, 1) * 0.5; r = r * (1 - e) + 0.55 * e; g = g * (1 - e) + 0.52 * e; b = b * (1 - e) + 0.52 * e; } // a soft limbus
      } else {
        // the white: a soft grey-blue just past the iris, warmer and pinker toward the corners and the back
        const a = clamp((theta - 33) / 50, 0, 1), c = clamp((theta - 85) / 30, 0, 1);
        const limb = Math.exp(-(((theta - 31) / 3.5) ** 2));
        const mott = 0.97 + 0.06 * n2(u * 60, theta / 6, 60, 11);
        r = (scl0[0] * (1 - a) + scl1[0] * a) * (1 - c) + back[0] * c; g = (scl0[1] * (1 - a) + scl1[1] * a) * (1 - c) + back[1] * c; b = (scl0[2] * (1 - a) + scl1[2] * a) * (1 - c) + back[2] * c;
        r = (r * (1 - 0.25 * limb)) * mott; g = (g * (1 - 0.22 * limb)) * mott; b = (b * (1 - 0.16 * limb)) * mott;
      }
      const o = (py * W + px) * 4; d[o] = Math.round(clamp(r, 0, 1) * 255); d[o + 1] = Math.round(clamp(g, 0, 1) * 255); d[o + 2] = Math.round(clamp(b, 0, 1) * 255); d[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  // blood vessels: fine, branching, coming in from the corners and fading before they reach the iris
  let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  x.lineCap = 'round';
  const vein = (px0, py0, ang, len, w, alpha, depth) => {
    let px = px0, py = py0;
    for (let k = 0; k < len; k++) {
      const nx = px + Math.cos(ang) * W * 0.004, ny = py - Math.abs(Math.sin(ang)) * H * 0.006 - H * 0.002;
      const fade = clamp((ny - irisY * 1.15) / (H * 0.12), 0, 1);
      x.strokeStyle = `rgba(165,38,38,${(alpha * fade).toFixed(3)})`; x.lineWidth = w; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
      px = nx; py = ny; ang += (rnd() - 0.5) * 0.7; w *= 0.96;
      if (depth < 2 && rnd() < 0.12) vein(px, py, ang + (rnd() < 0.5 ? 0.9 : -0.9), Math.round(len * 0.4), w * 0.7, alpha * 0.8, depth + 1);
      if (ny < irisY * 1.1) break;
    }
  };
  for (let i = 0; i < 26; i++) {
    const side = i % 2 ? 0.5 : (i % 4 === 0 ? 0 : 1); const px0 = (side + (rnd() - 0.5) * 0.16) * W, py0 = H * (0.36 + rnd() * 0.16);
    vein(px0, py0, -Math.PI / 2 + (rnd() - 0.5) * 1.2, 14 + Math.round(rnd() * 16), (0.8 + rnd() * 1.2) * W / 512, 0.18 + rnd() * 0.22, 0);
  }
  if (glowCanvas) {
    const light = hexRgb(color).map((v) => Math.min(255, v * 1.55 + 25));
    const g = glowCanvas.getContext('2d'); const gh = glowCanvas.height, gi = gh * (31 / 180), gp = gi * clamp(pupil / 100, 0.15, 0.85);
    g.fillStyle = '#000'; g.fillRect(0, 0, glowCanvas.width, gh); if (glowAmt > 0) { g.fillStyle = `rgb(${light.map(Math.round)})`; g.fillRect(0, gp, glowCanvas.width, gi - gp); }
  }
}
function hexRgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0x5a3a22; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
