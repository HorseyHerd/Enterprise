// Pose mode for Enterprise 3D and Enterprise Engine: pose a character by hand, like a jointed wooden figure.
// Click a joint (or any body part) to turn it with the rotate handle. Drag a hand or foot and the arm or leg follows
// (two-bone IK); drag an elbow, knee or the head to swing that part; drag the hips to crouch or lean while the feet
// stay where they are. Every finished change is one undo step, and becomes a key when the pose is animated.
import * as THREE from 'three';
import { LineSegments2, LineSegmentsGeometry, LineMaterial } from 'three/addons';
import { h, injectCSS, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, num, toast, toggle, segmented, dropdown, contextMenu } from '../../core/ui.js';
import { JOINTS, JOINT_NAMES, LIMBS, POSES, applyPose, readPose, cleanPose, mirrorPose, presetPose, solveLimb, jointOf, clonePose, samePose, unwrapPose } from './character.js';

const SETTINGS_KEY = 'enterprise.pose';
const ENDS = Object.keys(LIMBS); // hands and feet
const SIDE_COLOR = { c: new THREE.Color('#eef3fb'), L: new THREE.Color('#2fd2c3'), R: new THREE.Color('#ff9a3d') };
const HOVER = new THREE.Color('#ffd23d'), SEL = new THREE.Color('#4f8dff');
const sideOf = (j) => (/L$/.test(j) ? 'L' : /R$/.test(j) ? 'R' : 'c');
/** What X, Y and Z do for each kind of joint (shown next to the angle boxes). */
const AXIS_WORDS = {
  hips: ['Tilt forward', 'Turn left', 'Lean right'], spine: ['Bend forward', 'Twist left', 'Lean right'], chest: ['Bend forward', 'Twist left', 'Lean right'],
  neck: ['Nod', 'Turn left', 'Tilt right'], head: ['Nod', 'Turn left', 'Tilt right'],
  upperArm: ['Swing back', 'Twist', 'Raise (left +)'], lowerArm: ['Bend (−)', 'Twist', 'Side'], hand: ['Bend', 'Twist', 'Side'],
  upperLeg: ['Swing back (− lifts)', 'Twist', 'Spread (left +)'], lowerLeg: ['Bend (+)', 'Twist', 'Side'], foot: ['Point toes (+)', 'Turn', 'Roll'],
};
const axisWords = (j) => AXIS_WORDS[j.replace(/[LR]$/, '')] || ['X', 'Y', 'Z'];

const CSS = `
.pm-bar .em-title { display: inline-flex; align-items: center; gap: 5px; min-width: 64px; }
.pm-joint-h { display: flex; align-items: center; gap: 6px; }
.pm-dot { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid rgba(0,0,0,.55); flex: none; }
.pm-angles { display: grid; grid-template-columns: 1fr 74px; gap: 4px 8px; align-items: center; }
.pm-angles .small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pm-poses { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.pm-pose { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 7px 2px 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 11px; cursor: pointer; text-align: center; line-height: 1.15; }
.pm-pose:hover { border-color: var(--line-3); color: var(--text); }
.pm-pose.on { border-color: var(--accent); color: var(--accent); background: rgba(var(--accent-rgb), .1); }
.pm-legend { display: flex; gap: 10px; flex-wrap: wrap; }
.pm-legend span { display: inline-flex; align-items: center; gap: 5px; }
@container se-view (max-width: 760px) { .pm-bar .em-title span, .pm-bar .pm-lbl { display: none; } }
`;

/** A round dot (or ring) picture for the joint handles. */
function dotTexture(ring) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 29, 0, Math.PI * 2); g.fillStyle = 'rgba(16,18,22,.9)'; g.fill();
  g.beginPath(); g.arc(32, 32, 23, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  if (ring) { g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(32, 32, 12, 0, Math.PI * 2); g.fill(); g.globalCompositeOperation = 'source-over'; g.beginPath(); g.arc(32, 32, 12, 0, Math.PI * 2); g.strokeStyle = 'rgba(16,18,22,.9)'; g.lineWidth = 5; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/**
 * E: the scene editor. Returns the Pose mode controller (same hooks as Edit mode and Sculpt mode: key, refresh, inspector, exit).
 */
export function createPoseMode(E) {
  injectCSS('pose-mode', CSS);
  const vp = E.vp; const canvas = vp.renderer.domElement;
  let id = null, sel = null, hover = null, drag = null, barEl = null, angleIns = null, shownAngles = '', prevMode = 'translate', dirty = true;
  const opt = { mirror: false, pin: true, xray: true, mode: 'turn' };
  try { Object.assign(opt, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { }
  const save = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ mirror: opt.mirror, pin: opt.pin, xray: opt.xray })); } catch { } };
  let clip = null; // copied pose

  /* ---------- Overlay: bones and joint dots, drawn on top ---------- */
  const ov = new THREE.Group(); ov.name = 'pose-overlay';
  const res = new THREE.Vector2();
  const boneMat = new LineMaterial({ color: 0xffffff, linewidth: 2, worldUnits: false, transparent: true, opacity: 0.55, depthTest: false });
  const bones = new LineSegments2(new LineSegmentsGeometry(), boneMat); bones.renderOrder = 30; bones.frustumCulled = false; bones.onBeforeRender = (r) => { r.getSize(res); boneMat.resolution.copy(res); };
  let discTex = null, ringTex = null;
  const ptsMat = (size, map) => new THREE.PointsMaterial({ size, sizeAttenuation: false, map, vertexColors: true, transparent: true, alphaTest: 0.05, depthTest: false, depthWrite: false });
  const BODY = JOINT_NAMES.filter((j) => !ENDS.includes(j));
  const pointsFor = (n, size, ring) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const p = new THREE.Points(g, ptsMat(size, ring ? ringTex : discTex)); p.frustumCulled = false; return p; };
  let dots = null, ends = null, hoverDot = null, selDot = null;
  function makeOverlay() {
    if (dots) return;
    discTex = dotTexture(false); ringTex = dotTexture(true);
    dots = pointsFor(BODY.length, 11, false); dots.renderOrder = 31;
    ends = pointsFor(ENDS.length, 17, true); ends.renderOrder = 32;
    hoverDot = pointsFor(1, 19, false); hoverDot.renderOrder = 33; selDot = pointsFor(1, 16, false); selDot.renderOrder = 34;
    for (const [p, c] of [[hoverDot, HOVER], [selDot, SEL]]) c.toArray(p.geometry.attributes.color.array, 0);
    BODY.forEach((j, i) => SIDE_COLOR[sideOf(j)].toArray(dots.geometry.attributes.color.array, i * 3));
    ENDS.forEach((j, i) => SIDE_COLOR[sideOf(j)].toArray(ends.geometry.attributes.color.array, i * 3));
    ov.add(bones, dots, ends, hoverDot, selDot);
  }
  const obj = () => (id ? vp.objects.get(id) : null);
  const rec = () => (id ? E.rec(id) : null);
  const joints = () => obj()?.userData.joints || null;
  const W = {}; for (const j of JOINT_NAMES) W[j] = new THREE.Vector3(); // world positions, refreshed each frame
  const segPos = new Float32Array((JOINT_NAMES.length - 1) * 6);
  function updateOverlay() {
    const o = obj(), J = joints(); if (!o || !J || !dots) return;
    o.updateMatrixWorld(true);
    for (const j of JOINT_NAMES) J[j].getWorldPosition(W[j]);
    let k = 0; for (const j of JOINT_NAMES) { const p = JOINTS[j].parent; if (!p) continue; W[p].toArray(segPos, k); W[j].toArray(segPos, k + 3); k += 6; }
    bones.geometry.setPositions(segPos);
    BODY.forEach((j, i) => W[j].toArray(dots.geometry.attributes.position.array, i * 3)); dots.geometry.attributes.position.needsUpdate = true;
    ENDS.forEach((j, i) => W[j].toArray(ends.geometry.attributes.position.array, i * 3)); ends.geometry.attributes.position.needsUpdate = true;
    hoverDot.visible = !!hover && hover !== sel && !drag; if (hover) { W[hover].toArray(hoverDot.geometry.attributes.position.array, 0); hoverDot.geometry.attributes.position.needsUpdate = true; }
    selDot.visible = !!sel; if (sel) { W[sel].toArray(selDot.geometry.attributes.position.array, 0); selDot.geometry.attributes.position.needsUpdate = true; }
    for (const m of [boneMat, dots.material, ends.material]) m.depthTest = !opt.xray;
    ov.visible = o.visible !== false;
  }

  /** How much of the view's height the character fills (0…1). */
  function screenHeight() {
    const o = obj(); if (!o) return 1; const b = new THREE.Box3().setFromObject(o); if (b.isEmpty()) return 1;
    const lo = b.getCenter(new THREE.Vector3()).setY(b.min.y).project(vp.camera), hi = b.getCenter(new THREE.Vector3()).setY(b.max.y).project(vp.camera);
    return lo.z > 1 || hi.z > 1 ? 0 : Math.abs(hi.y - lo.y) / 2;
  }

  /* ---------- Picking ---------- */
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); const tmp = new THREE.Vector3();
  function toNdc(e) { const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); return r; }
  /** The joint dot under the pointer (within a few pixels), or the joint of the body part under it. */
  function pickJoint(e, { parts = true } = {}) {
    const o = obj(); if (!o || o.visible === false) return null; updateOverlay();
    const r = toNdc(e); let best = null, bestD = Infinity;
    for (const j of JOINT_NAMES) {
      tmp.copy(W[j]).project(vp.camera); if (tmp.z > 1) continue;
      const sx = ((tmp.x + 1) / 2) * r.width, sy = ((1 - tmp.y) / 2) * r.height; const d = Math.hypot(sx - (e.clientX - r.left), sy - (e.clientY - r.top)) - (ENDS.includes(j) ? 3 : 0);
      if (d < bestD) { bestD = d; best = j; }
    }
    if (best && bestD < 11) return { joint: best, dot: true };
    if (!parts) return null;
    ray.setFromCamera(ndc, vp.camera); const hit = ray.intersectObject(o, true).find((x) => x.object.isMesh);
    const j = hit && jointOf(hit.object); return j ? { joint: j, dot: false, point: hit.point } : null;
  }

  /* ---------- Changing the pose ---------- */
  const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3();
  /** Where an elbow or knee should point while its hand or foot moves: the way it bends now (or the natural way when straight). */
  function poleFor(end) {
    const L = LIMBS[end], J = joints(), o = obj(); o.updateMatrixWorld(true);
    const a = J[L.upper].getWorldPosition(new THREE.Vector3()), m = J[L.lower].getWorldPosition(new THREE.Vector3()), b = J[end].getWorldPosition(new THREE.Vector3());
    const ab = V1.subVectors(b, a); const len = ab.length() || 1; ab.divideScalar(len);
    const off = V2.subVectors(m, a); off.addScaledVector(ab, -off.dot(ab));
    if (off.length() < 0.02 * len) { // straight: knees bend forward, elbows back
      off.set(0, 0, L.arm ? -1 : 1).applyQuaternion(J.hips.getWorldQuaternion(Q)); off.addScaledVector(ab, -off.dot(ab));
    }
    return m.clone().add(off.normalize().multiplyScalar(len));
  }
  function mirrorJoints(list) {
    const J = joints(); if (!opt.mirror || !J) return;
    for (const j of list) { const t = JOINTS[j]?.twin; if (!t) continue; const r = J[j].rotation; J[t].rotation.set(r.x, -r.y, -r.z); }
  }
  function captureFeet() {
    const J = joints(); const o = obj(); o.updateMatrixWorld(true);
    return { L: { at: J.footL.getWorldPosition(new THREE.Vector3()), q: J.footL.getWorldQuaternion(new THREE.Quaternion()), pole: poleFor('footL') }, R: { at: J.footR.getWorldPosition(new THREE.Vector3()), q: J.footR.getWorldQuaternion(new THREE.Quaternion()), pole: poleFor('footR') } };
  }
  function keepFeet(feet) {
    if (!opt.pin || !feet) return; const o = obj();
    for (const s of ['L', 'R']) solveLimb(o, 'foot' + s, feet[s].at, feet[s].pole, feet[s].q);
  }
  /** Set a joint's local turn so that its world turn becomes q. */
  function setWorldQuat(j, q) { const J = joints(), P = J[j].parent; P.updateWorldMatrix(true, false); P.getWorldQuaternion(Q2); J[j].quaternion.copy(Q2.invert().multiply(q)); }

  function beginChange(kind, joint, e) {
    E.timeline?.pause(); const o = obj(); o.updateMatrixWorld(true); const J = joints();
    drag = { kind, joint, start: readPose(o), feet: joint === 'hips' || joint === 'spine' || /^upperLeg/.test(joint) ? captureFeet() : null };
    if (LIMBS[joint]) { drag.pole = poleFor(joint); drag.keep = J[joint].getWorldQuaternion(new THREE.Quaternion()); }
    if (e) { // dragging a dot: move on a plane facing the camera, through the joint
      const at = J[joint].getWorldPosition(new THREE.Vector3()); drag.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(vp.camera.getWorldDirection(new THREE.Vector3()).negate(), at);
      toNdc(e); ray.setFromCamera(ndc, vp.camera); drag.grab = ray.ray.intersectPlane(drag.plane, new THREE.Vector3()) || at.clone(); drag.offset = at.clone().sub(drag.grab);
      drag.hips = J.hips.position.clone();
    }
    dirty = true;
  }
  /** Pull a dot to a point: hands and feet reach (IK), the hips move, any other joint swings its parent part toward it. */
  function pullTo(target) {
    const o = obj(), J = joints(), j = drag.joint;
    if (LIMBS[j]) { solveLimb(o, j, target, drag.pole, drag.keep); const L = LIMBS[j]; mirrorJoints([L.upper, L.lower, j]); }
    else if (j === 'hips') { const P = J.hips.parent; P.updateWorldMatrix(true, false); const now = P.localToWorld(drag.hips.clone()).add(V3.copy(target).sub(drag.offset).sub(drag.grab)); J.hips.position.copy(P.worldToLocal(now)); }
    else {
      const p = JOINTS[j].parent; if (!p) return; o.updateMatrixWorld(true);
      const pivot = J[p].getWorldPosition(V1), cur = J[j].getWorldPosition(V2).sub(pivot), want = V3.copy(target).sub(pivot);
      if (cur.lengthSq() < 1e-10 || want.lengthSq() < 1e-10) return;
      Q.setFromUnitVectors(cur.normalize(), want.normalize()); J[p].getWorldQuaternion(Q2); setWorldQuat(p, Q.multiply(Q2)); mirrorJoints([p]);
    }
    keepFeet(drag.feet); o.updateMatrixWorld(true); dirty = true; vp.request();
  }
  function endChange(label) {
    const d = drag; drag = null; dirty = true; if (!d) return;
    const o = obj(), r = rec(); if (!o || !r) return;
    const now = unwrapPose(r.pose, readPose(o));
    if (samePose(now, r.pose || {})) applyPose(o, r.pose);
    else setPose(now, label || 'Pose ' + (JOINTS[d.joint]?.label.toLowerCase() || 'character'));
    if (d.kind === 'gizmo') attachGizmo(); // the move handle goes back to the hand or foot (it may not have reached)
    vp.request();
  }
  /** The one way the pose changes: one undo step, and a key when the pose is animated (or Auto key is on). */
  function setPose(p, label, { preset = null } = {}) {
    const r = rec(); if (!r) return; const next = cleanPose(p);
    if (samePose(next, r.pose || {}) && (preset || null) === (r.posePreset || null)) return; // nothing changed (e.g. a box losing focus)
    E.edit(label, () => { r.pose = next; if (preset) r.posePreset = preset; else delete r.posePreset; }, { soft: true });
    dirty = true; panelAngles(true);
  }

  /* ---------- Gizmo (turning a joint precisely, or moving a hand, foot or the hips) ---------- */
  const pin = new THREE.Object3D(); pin.name = 'pose-pin';
  function attachGizmo() {
    const J = joints(); if (!J || !sel) { if (vp.gizmo.object && (vp.gizmo.object === pin || jointOf(vp.gizmo.object) || vp.gizmo.object.userData.joint)) vp.gizmo.detach(); vp.request(); return; }
    const moving = opt.mode === 'move' && (LIMBS[sel] || sel === 'hips');
    if (moving) { obj().updateMatrixWorld(true); J[sel].getWorldPosition(pin.position); pin.quaternion.identity(); vp.gizmo.attach(pin); vp.setMode('translate'); vp.setSpace(false); }
    else { vp.gizmo.attach(J[sel]); vp.setMode('rotate'); vp.setSpace(true); }
    vp.request();
  }
  function onDragChange(e) {
    if (!id || !gizmoOurs()) return;
    if (e.value) beginChange('gizmo', sel); else endChange((opt.mode === 'move' && (LIMBS[sel] || sel === 'hips') ? 'Move ' : 'Turn ') + JOINTS[sel].label.toLowerCase());
  }
  function onObjChange() {
    if (!id || !drag || !gizmoOurs()) return;
    const J = joints();
    if (vp.gizmo.object === pin) { if (LIMBS[sel]) { solveLimb(obj(), sel, pin.position, drag.pole, drag.keep); const L = LIMBS[sel]; mirrorJoints([L.upper, L.lower, sel]); } else if (sel === 'hips') J.hips.position.copy(J.hips.parent.worldToLocal(pin.position.clone())); }
    else mirrorJoints([sel]);
    keepFeet(drag.feet); dirty = true; panelAngles();
  }
  const gizmoOurs = () => { const g = vp.gizmo.object; return !!g && (g === pin || !!joints() && Object.values(joints()).includes(g)); };

  /* ---------- Entering and leaving ---------- */
  function enter(objId, { joint } = {}) {
    const r = E.rec(objId); if (!r || r.type !== 'character') { toast('Select a character to pose it.', { kind: 'warn' }); return false; }
    if (E.tool && E.tool !== api) E.tool.exit();
    if (id) exit();
    if (!vp.objects.get(objId)) return false;
    id = objId; makeOverlay(); prevMode = vp.gizmo.mode || 'translate';
    vp.tool = tool; vp.select(null); vp.gizmo.detach(); vp.helpers.add(ov, pin);
    vp.gizmo.addEventListener('dragging-changed', onDragChange); vp.gizmo.addEventListener('objectChange', onObjChange);
    sel = joint && JOINTS[joint] ? joint : null; hover = null; drag = null; dirty = true;
    E.setTool(api); bar(); attachGizmo(); hint();
    updateOverlay(); if (screenHeight() < 0.4) vp.frame(id); // small on screen: come closer so the joints are easy to grab
    vp.request(); return true;
  }
  function exit() {
    if (!id) return;
    if (drag) endChange();
    const was = id; id = null; sel = hover = null; angleIns = null;
    vp.gizmo.removeEventListener('dragging-changed', onDragChange); vp.gizmo.removeEventListener('objectChange', onObjChange);
    vp.gizmo.detach(); vp.setSpace(false); vp.setMode(prevMode);
    vp.helpers.remove(ov, pin); barEl?.remove(); barEl = null; canvas.style.cursor = '';
    vp.tool = null; E.setTool(null); E.hint(null);
    E.refresh(); E.select(was);
  }
  function refresh() {
    if (!id) return; const r = rec(); if (!r || r.type !== 'character') { exit(); return; }
    if (drag) return;
    const o = obj(); if (o) applyPose(o, r.pose); // undo, redo and the timeline change the record
    attachGizmo(); dirty = true; panelAngles(true); vp.request();
  }
  const hint = () => E.hint(sel && LIMBS[sel] ? `${JOINTS[sel].label}: drag the dot and the ${LIMBS[sel].arm ? 'arm' : 'leg'} follows · W moves · E turns · Tab when done`
    : sel ? `${JOINTS[sel].label}: drag the rings to turn it · Drag dots to pose · Click a body part to pick it · Tab when done`
      : 'Click a joint or body part to turn it · Drag a hand or foot and the limb follows · Drag the hips to crouch · Tab when done');

  /* ---------- Choosing joints, modes and options ---------- */
  function select(j) {
    if (j && !JOINTS[j]) return; sel = j || null; if (sel && opt.mode === 'move' && !LIMBS[sel] && sel !== 'hips') opt.mode = 'turn';
    attachGizmo(); hint(); bar(); E.refreshPanel(); dirty = true; vp.request();
  }
  function setMode(m) { opt.mode = m === 'move' ? 'move' : 'turn'; attachGizmo(); hint(); bar(); E.refreshPanel(); }
  function setOption(k, v) { if (!(k in opt)) return; opt[k] = v; save(); bar(); E.refreshPanel(); dirty = true; vp.request(); }
  function resetJoint(j = sel) {
    const r = rec(); if (!r || !j) return; const p = clonePose(r.pose); delete p[j]; if (opt.mirror && JOINTS[j].twin) delete p[JOINTS[j].twin];
    if (j === 'hips') delete p.root;
    setPose(p, 'Reset ' + JOINTS[j].label.toLowerCase());
  }
  function applyPreset(name) {
    const r = rec(); if (!r || !POSES[name]) return;
    setPose(presetPose(r.character, name), 'Pose: ' + POSES[name].label, { preset: name });
  }
  const mirrorWhole = () => { const r = rec(); if (r) setPose(mirrorPose(r.pose), 'Mirror pose'); };
  const resetAll = () => setPose({}, 'Reset pose');
  const copyPose = () => { const r = rec(); if (!r) return; clip = clonePose(r.pose); toast('Pose copied', { ms: 1200 }); bar(); };
  const pastePose = (mirrored) => { if (!clip) return; setPose(mirrored ? mirrorPose(clip) : clip, mirrored ? 'Paste pose mirrored' : 'Paste pose'); };
  function setAngle(j, axis, v) {
    const r = rec(); if (!r) return; const p = clonePose(r.pose); const cur = (p[j] || [0, 0, 0]).slice(); cur[axis] = v; p[j] = cur;
    if (opt.mirror && JOINTS[j].twin) p[JOINTS[j].twin] = [cur[0], -cur[1], -cur[2]];
    setPose(p, 'Turn ' + JOINTS[j].label.toLowerCase());
  }

  /* ---------- Keys ---------- */
  function key(e) {
    if (!id) return false;
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    const k = e.key.toLowerCase();
    if (drag) return go(() => { });
    if (e.key === 'Tab' || e.key === 'Enter') return go(exit);
    if (e.key === 'Escape') return go(() => (sel ? select(null) : exit()));
    if (e.key === ' ' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || (k === 'k' && !mod(e))) return false; // the timeline: play, step, key
    if (mod(e) && k === 'c' && !e.shiftKey) return go(copyPose);
    if (mod(e) && k === 'v') return go(() => pastePose(e.shiftKey));
    if (mod(e) || e.altKey) return false; // undo, redo and the suite's shortcuts
    if (k === 'w') return go(() => setMode('move'));
    if (k === 'e' || k === 'r') return go(() => setMode('turn'));
    if (k === 'x') return go(() => setOption('mirror', !opt.mirror));
    if (k === 'f') return go(() => vp.frame(id));
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) return go(() => resetJoint());
    if (e.key === 'PageUp' && sel) return go(() => JOINTS[sel].parent && select(JOINTS[sel].parent));
    if (/^F\d+$/.test(e.key)) return false;
    return go(() => { }); // other keys would act on whole objects (delete, duplicate): not while posing
  }

  /* ---------- Panels ---------- */
  function bar() {
    if (!id) return; const old = barEl; const canMove = sel && (LIMBS[sel] || sel === 'hips');
    barEl = h('div.em-bar.pm-bar', h('span.em-title', { title: 'Posing ' + (rec()?.name || '') }, icon('person-standing', 14), h('span', sel ? JOINTS[sel].label : 'Posing')),
      segmented({ options: [{ value: 'turn', icon: 'rotate-3d', title: 'Turn the joint (E)' }, { value: 'move', icon: 'move', title: canMove ? (sel === 'hips' ? 'Move the hips; the feet stay put (W)' : 'Move the hand or foot; the limb follows (W)') : 'Move works for hands, feet and the hips' }], value: canMove ? opt.mode : 'turn', onChange: (v) => setMode(v) }),
      h('div.sep'),
      button({ icon: 'flip-horizontal-2', title: 'Mirror: the other side copies what you do (X)', size: 'sm', variant: 'ghost', active: opt.mirror, onClick: () => setOption('mirror', !opt.mirror) }),
      button({ icon: 'footprints', title: 'Keep the feet on the ground while the hips move', size: 'sm', variant: 'ghost', active: opt.pin, onClick: () => setOption('pin', !opt.pin) }),
      button({ icon: 'sparkles', label: 'Poses', cls: 'pm-lbl-btn', title: 'Ready-made poses', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, poseMenu(), { minWidth: 210 }) }),
      sel ? button({ icon: 'rotate-ccw', title: 'Reset this joint (Delete)', size: 'sm', variant: 'ghost', onClick: () => resetJoint() }) : null,
      button({ icon: 'check', label: 'Done', title: 'Finish posing (Tab)', size: 'sm', variant: 'primary', onClick: exit }));
    if (old?.isConnected) old.replaceWith(barEl); else { old?.remove(); vp.container.append(barEl); }
  }
  function poseMenu() {
    return [...Object.entries(POSES).map(([k, p]) => ({ label: p.label, icon: p.icon, checked: rec()?.posePreset === k, onClick: () => applyPreset(k) })), '-',
      { label: 'Mirror the pose', icon: 'flip-horizontal-2', onClick: mirrorWhole }, { label: 'Stand straight (reset)', icon: 'rotate-ccw', onClick: resetAll },
      { label: 'Copy pose', icon: 'copy', shortcut: 'Ctrl+C', onClick: copyPose }, { label: 'Paste pose', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: () => pastePose(false) },
      { label: 'Paste mirrored', icon: 'clipboard-paste', shortcut: 'Ctrl+Shift+V', disabled: !clip, onClick: () => pastePose(true) }];
  }
  /** Keep the angle boxes in step with the joint (while dragging and when the playhead moves). */
  function panelAngles(force) {
    if (!angleIns || !sel) return; const J = joints(); if (!J) return; const r = J[sel].rotation;
    const vals = [r.x, r.y, r.z].map((v) => Math.round((v * 180) / Math.PI * 10) / 10); const sig = sel + vals.join(',');
    if (!force && sig === shownAngles) return; shownAngles = sig;
    angleIns.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = vals[i]; });
  }
  function inspector() {
    const r = rec(); if (!r) return [];
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...kids.filter(Boolean));
    angleIns = null; shownAngles = '';
    const out = [sec(h('span.grow', h('span.row', icon('person-standing', 14), ' Posing ', h('b', r.name))),
      h('div.small.muted', 'Click a joint or a body part to turn it. Drag a hand or foot and the arm or leg follows. Drag the hips to crouch or lean, and the feet stay put.'),
      h('div.pm-legend.small.muted', h('span', h('span.pm-dot', { style: 'background:#2fd2c3' }), 'Left side'), h('span', h('span.pm-dot', { style: 'background:#ff9a3d' }), 'Right side'), h('span', h('span.pm-dot', { style: 'background:#eef3fb' }), 'Middle')),
      button({ icon: 'check', label: 'Done posing', size: 'sm', variant: 'primary', onClick: exit }))];
    if (sel) {
      const J = joints(); const rot = J ? J[sel].rotation : { x: 0, y: 0, z: 0 }; const words = axisWords(sel);
      angleIns = [0, 1, 2].map((i) => num({ value: Math.round(([rot.x, rot.y, rot.z][i] * 180) / Math.PI * 10) / 10, step: 5, width: 70, title: `${words[i]} (degrees)`, onChange: (v) => setAngle(sel, i, v) }));
      const twin = JOINTS[sel].twin, parent = JOINTS[sel].parent;
      out.push(sec(h('span.grow.pm-joint-h', h('span.pm-dot', { style: `background:${'#' + SIDE_COLOR[sideOf(sel)].getHexString()}` }), JOINTS[sel].label),
        h('div.pm-angles', ...[0, 1, 2].flatMap((i) => [h('span.small', { title: `${'XYZ'[i]}: ${words[i]}` }, `${'XYZ'[i]} · ${words[i]}`), angleIns[i]])),
        h('div.row.wrap', button({ icon: 'rotate-ccw', label: 'Reset joint', size: 'sm', variant: 'ghost', onClick: () => resetJoint() }),
          twin ? button({ icon: 'arrow-left-right', label: 'Other side', size: 'sm', variant: 'ghost', title: 'Pick ' + JOINTS[twin].label.toLowerCase(), onClick: () => select(twin) }) : null,
          parent ? button({ icon: 'arrow-up', label: JOINTS[parent].label, size: 'sm', variant: 'ghost', title: 'Pick the joint above (Page Up)', onClick: () => select(parent) }) : null),
        LIMBS[sel] ? h('div.small.muted', `Tip: with Move (W) the ${LIMBS[sel].arm ? 'hand' : 'foot'} keeps its angle and the ${LIMBS[sel].arm ? 'elbow' : 'knee'} bends the way it already does.`) : null));
    }
    out.push(sec('Ready-made poses', h('div.pm-poses', ...Object.entries(POSES).map(([k, p]) => h('button.pm-pose' + (r.posePreset === k ? '.on' : ''), { type: 'button', title: 'Pose: ' + p.label, onclick: () => applyPreset(k) }, icon(p.icon, 16), p.label))),
      h('div.row.wrap', button({ icon: 'flip-horizontal-2', label: 'Mirror', size: 'sm', variant: 'ghost', title: 'Swap left and right', onClick: mirrorWhole }), button({ icon: 'rotate-ccw', label: 'Reset', size: 'sm', variant: 'ghost', title: 'Stand straight', onClick: resetAll }),
        button({ icon: 'copy', label: 'Copy', size: 'sm', variant: 'ghost', onClick: copyPose }), button({ icon: 'clipboard-paste', label: 'Paste', size: 'sm', variant: 'ghost', disabled: !clip, onClick: () => pastePose(false) }))));
    out.push(sec('Options', h('label.row.small', toggle({ value: opt.mirror, onChange: (v) => setOption('mirror', v) }), 'Mirror: the other side copies what you do'),
      h('label.row.small', toggle({ value: opt.pin, onChange: (v) => setOption('pin', v) }), 'Keep the feet on the ground while the hips move'),
      h('label.row.small', toggle({ value: opt.xray, onChange: (v) => setOption('xray', v) }), 'Show joints through the body'),
      h('div.small.muted', 'To animate: move the playhead, pose, and press K (or turn on Auto key). The character moves smoothly between poses.')));
    return out;
  }

  /* ---------- Viewport hooks ---------- */
  function onMove(e) {
    if (!drag?.plane) return; toNdc(e); ray.setFromCamera(ndc, vp.camera);
    const p = ray.ray.intersectPlane(drag.plane, new THREE.Vector3()); if (!p) return;
    drag.moved = true; pullTo(p.add(drag.offset)); panelAngles();
  }
  function onUp() {
    window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); window.removeEventListener('pointercancel', onUp);
    vp.orbit.enabled = true; canvas.style.cursor = '';
    if (drag && !drag.moved) { const j = drag.joint; drag = null; select(j); return; } // a click on a dot picks the joint
    const j = drag?.joint; endChange(drag && (LIMBS[j] ? 'Move ' : 'Pose ') + JOINTS[j].label.toLowerCase());
  }
  const tool = {
    ownsGizmo: true,
    capture(e) {
      if (e.button !== 0 || !id) return false;
      const hit = pickJoint(e, { parts: false }); if (!hit) return false; // dots come first; elsewhere the rings, arrows or the view
      beginChange('pull', hit.joint, e); vp.orbit.enabled = false; canvas.style.cursor = 'grabbing';
      window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp); window.addEventListener('pointercancel', onUp);
      return true;
    },
    click(e) { const hit = pickJoint(e); if (hit) select(hit.joint); else if (sel) select(null); else { const other = vp.pick(e); if (other && other !== id) { exit(); E.select(other); } } },
    dbl(e) { const hit = pickJoint(e); if (hit && LIMBS[hit.joint]) { select(hit.joint); setMode('move'); } else vp.frame(id); },
    context(e) { const hit = pickJoint(e); if (hit) select(hit.joint); contextMenu(e, [...(sel ? [{ header: JOINTS[sel].label }, { label: 'Reset joint', icon: 'rotate-ccw', onClick: () => resetJoint() }, JOINTS[sel].twin ? { label: 'Pick the other side', icon: 'arrow-left-right', onClick: () => select(JOINTS[sel].twin) } : null, '-'] : []), ...poseMenu(), '-', { label: 'Done posing', icon: 'check', shortcut: 'Tab', onClick: exit }].filter(Boolean)); },
    hover(e) {
      if (drag) return; const hit = pickJoint(e); const j = hit?.joint || null;
      canvas.style.cursor = hit?.dot ? 'grab' : hit ? 'pointer' : '';
      if (j !== hover) { hover = j; dirty = true; vp.request(); }
    },
    leave() { if (hover) { hover = null; dirty = true; vp.request(); } canvas.style.cursor = ''; },
    tick() { if (!id) return false; updateOverlay(); panelAngles(); const d = dirty; dirty = false; return d; },
    rebuilt(oid) { if (oid === id) { dirty = true; attachGizmo(); } },
  };

  const api = {
    name: 'pose', get active() { return !!id; }, get id() { return id; }, get joint() { return sel; }, get options() { return { ...opt }; }, timelineKeys: true,
    enter, exit, key, refresh, inspector, select, setMode, setOption, resetJoint, applyPreset, mirror: mirrorWhole, reset: resetAll, copyPose, pastePose, setAngle, tool,
    /** For tests and the AI: drag a hand or foot (IK) or the hips to a world point, as one undoable change. */
    moveTo(joint, point) { if (!id || !JOINTS[joint]) return false; beginChange('api', joint); const p = new THREE.Vector3().fromArray(point); if (joint !== 'hips') { if (!LIMBS[joint]) { drag = null; return false; } drag.plane = null; } else { drag.grab = joints().hips.getWorldPosition(new THREE.Vector3()); drag.offset = new THREE.Vector3(); drag.hips = joints().hips.position.clone(); } pullTo(p); endChange('Move ' + JOINTS[joint].label.toLowerCase()); return true; },
    worldOf(joint) { const J = joints(); if (!J?.[joint]) return null; obj().updateMatrixWorld(true); return J[joint].getWorldPosition(new THREE.Vector3()).toArray(); },
    screenOf(joint) { const J = joints(); if (!J?.[joint]) return null; obj().updateMatrixWorld(true); const r = canvas.getBoundingClientRect(); const p = J[joint].getWorldPosition(new THREE.Vector3()).project(vp.camera); return [r.left + ((p.x + 1) / 2) * r.width, r.top + ((1 - p.y) / 2) * r.height]; },
  };
  return api;
}
