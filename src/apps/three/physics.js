// Enterprise Engine physics, powered by Rapier (Apache-2.0, https://rapier.rs).
// Real rigid bodies: things tumble, roll, stack and topple, while players and characters stay upright.
// Also: joints (hinges, ropes, springs, sliders, welds), cars, explosions, collision events, raycasts and a debug view.
// The game page loads Rapier as the global RAPIER (vendor/rapier/rapier-game.js). Call loadPhysics() once before new Physics().
import * as THREE from 'three';

let R = null;
/** Loads the physics engine once (it unpacks and compiles its WebAssembly). */
export async function loadPhysics() {
  if (R) return R;
  const lib = globalThis.RAPIER;
  if (!lib) throw new Error('The physics engine is missing from this game page.');
  if (typeof WebAssembly !== 'object') throw new Error('This browser cannot run the physics engine: it needs WebAssembly.');
  if (!lib.__ready) { await lib.init(); lib.__ready = true; }
  return (R = lib);
}

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _e = new THREE.Euler();
const T = { x: 0, y: 0, z: 0 }, Q = { x: 0, y: 0, z: 0, w: 1 }, N = { x: 0, y: 0, z: 0 }; // reused Rapier read targets
const xyz = (v) => ({ x: v.x, y: v.y, z: v.z });
const near = (a, b, e = 1e-6) => Math.abs(a.x - b.x) <= e && Math.abs(a.y - b.y) <= e && Math.abs(a.z - b.z) <= e;
const nearQ = (a, b) => Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w) >= 1 - 1e-10;
const SMALL = 0.6; // bodies smaller than this get continuous collision detection, so fast ones never pass through walls
// 2D games (a flat world): things move across x and y and turn only around z. Shapes are slices of the flat world, this thick
// whatever the object looks like, so things on the same layer touch and scenery drawn far behind or in front does not.
export const FLAT_DEPTH = 0.5; // half the thickness
const X90 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); // a cylinder's axis (y) turned to face the screen (z)
const _q3 = new THREE.Quaternion(), _q4 = new THREE.Quaternion(), _q5 = new THREE.Quaternion(), _zAxis = new THREE.Vector3(0, 0, 1);
/** The turn around z (screen) that a rotation makes, as a rotation of its own: where its x axis points across the screen. */
function flatTurn(q, out) {
  _v.set(1, 0, 0).applyQuaternion(q); let a;
  if (Math.hypot(_v.x, _v.y) > 0.2) a = Math.atan2(_v.y, _v.x); else { _v.set(0, 1, 0).applyQuaternion(q); a = Math.atan2(-_v.x, _v.y); }
  return out.setFromAxisAngle(_zAxis, a);
}

export class Body {
  constructor(phys, obj, o = {}) {
    this.phys = phys; this.obj = obj;
    this.type = o.type || 'static'; // static | dynamic | kinematic
    this.shape = o.shape || 'auto'; // auto | box | sphere | capsule | cylinder | cone | hull | mesh | terrain
    this.mass = Math.max(0.01, +o.mass || 1); this.restitution = o.restitution ?? 0.05; this.friction = o.friction ?? 0.6;
    this.trigger = !!o.trigger; this.gravityScale = o.gravityScale ?? 1; this.damping = o.damping ?? 0.05;
    this.upright = !!o.upright; // never tips over (players, characters, chasers)
    this.ccd = o.ccd ?? null; // null: decided by size
    this.grip = null; // walkers: 1 = stand firm, 0 = glide (their own movement code sets the speed)
    this.velocity = new THREE.Vector3(); this.angularVelocity = new THREE.Vector3();
    this.enabled = true; this.userData = {}; this.id = ++Body.count;
    this.rb = null; this.colliders = []; this.kind = null; this.size = new THREE.Vector3(1, 1, 1);
    this._p = new THREE.Vector3(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
    this._scale = new THREE.Vector3(1, 1, 1); this._lp = new THREE.Vector3(); this._lq = new THREE.Quaternion(); this._ls = new THREE.Vector3(1, 1, 1);
    this._p0 = new THREE.Vector3(); this._q0 = new THREE.Quaternion(); this._m0 = new THREE.Matrix4(); this._m1 = new THREE.Matrix4();
    this._groundFrame = -1; this._ground = null; this._groundNormal = new THREE.Vector3(0, 1, 0);
    this._enabledSent = true; this._gs = this.gravityScale; this._gripSent = null; this._moving = false;
    this._vPrev = new THREE.Vector3(); this._wPrev = new THREE.Vector3(); this._gv = new THREE.Vector3(); this._carried = -1;
  }
  get invMass() { return this.type === 'dynamic' && this.enabled ? 1 / this.mass : 0; }
  /** Standing on something (worked out on demand, once per frame). */
  get onGround() { this.phys._groundOf(this); return !!this._ground; }
  get ground() { this.phys._groundOf(this); return this._ground; }
  get groundNormal() { this.phys._groundOf(this); return this._groundNormal; }
  /** How fast the ground under it is moving (a moving platform, a spinning disc, a car roof), so walkers can ride along. */
  get groundVelocity() { const g = this.ground; return g ? this.phys.pointVelocity(g, this.obj.position, this._gv) : this._gv.set(0, 0, 0); }
  get sleeping() { return !!this.rb?.isSleeping(); }
  /** A sudden push. With a point (in the world), it also makes the body spin. */
  applyImpulse(impulse, point) {
    if (this.type !== 'dynamic' || !this.rb) return;
    this.velocity.addScaledVector(impulse, 1 / this.mass);
    if (point && !this.upright) { const com = this.rb.worldCom(); const r = _v2.set(point.x - com.x, point.y - com.y, point.z - com.z); this.rb.applyTorqueImpulse(xyz(r.cross(impulse)), true); }
    this.rb.wakeUp();
  }
  /** A steady push for this frame (call it every frame, like a rocket engine). */
  applyForce(force) { if (this.type !== 'dynamic' || !this.rb) return; this.rb.addForce(xyz(force), true); this.phys._forced.add(this); }
  /** Spin it: a sudden twist around the x, y and z axes. */
  applyTorqueImpulse(t) { if (this.type !== 'dynamic' || !this.rb || this.upright) return; this.rb.applyTorqueImpulse(xyz(t), true); }
  applyTorque(t) { if (this.type !== 'dynamic' || !this.rb || this.upright) return; this.rb.addTorque(xyz(t), true); this.phys._forced.add(this); }
  wake() { this.rb?.wakeUp(); }
  /** Rebuild the collision shape (after a model loads or the object changes size). */
  rebuild() { this.phys._colliders(this); }
}
Body.count = 0;

/* ---------------- Measuring shapes ---------------- */
/** Meshes that belong to this object (not to other objects parented under it), with their transform relative to it. */
function ownMeshes(obj) {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(); const out = []; const id = obj.userData.id;
  const walk = (o) => {
    if (o !== obj && o.userData.rec && o.userData.id !== id) return;
    if (o.isMesh && o.geometry?.attributes?.position && !o.userData.helper) out.push({ mesh: o, rel: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
    for (const c of o.children) walk(c);
  };
  walk(obj); return out;
}
function boundsOf(parts) {
  const box = new THREE.Box3(), tb = new THREE.Box3();
  for (const { mesh, rel } of parts) { const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox(); tb.copy(g.boundingBox).applyMatrix4(rel); box.union(tb); }
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  return box;
}
/** Every vertex (scaled into body space), at most `limit` of them (evenly sampled), and the triangles when asked. */
function pointsOf(parts, s, { limit = Infinity, tris = false } = {}) {
  let total = 0; for (const p of parts) total += p.mesh.geometry.attributes.position.count;
  const step = tris ? 1 : Math.max(1, Math.ceil(total / limit));
  const pts = []; const idx = []; let base = 0;
  for (const { mesh, rel } of parts) {
    const g = mesh.geometry, pos = g.attributes.position;
    for (let i = 0; i < pos.count; i += step) { _v.fromBufferAttribute(pos, i).applyMatrix4(rel).multiply(s); pts.push(_v.x, _v.y, _v.z); }
    if (tris) { if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx.push(a[i] + base); } else for (let i = 0; i < pos.count; i++) idx.push(base + i); base += pos.count; }
  }
  return { pts: new Float32Array(pts), idx: new Uint32Array(idx) };
}
function autoKind(b, parts) {
  const g = b.obj.isMesh ? b.obj.geometry : null; const t = g?.type, p = g?.parameters || {};
  if (g?.userData?.heightfield) return 'terrain';
  if (t === 'SphereGeometry') return 'sphere';
  if (t === 'CapsuleGeometry') return 'capsule';
  if (t === 'IcosahedronGeometry') return (p.detail ?? 0) >= 2 ? 'sphere' : b.trigger ? 'sphere' : 'hull';
  if (t === 'ConeGeometry') return 'cone';
  if (t === 'CylinderGeometry') return Math.abs(p.radiusTop - p.radiusBottom) < 1e-3 ? 'cylinder' : p.radiusTop < 1e-3 ? 'cone' : 'hull';
  if (t === 'BoxGeometry' || t === 'RoundedBoxGeometry' || t === 'PlaneGeometry') return 'box';
  if (b.trigger || !parts.length) return 'box'; // trigger areas are the space around the object (you pass through a ring's hole)
  return b.type === 'dynamic' ? 'hull' : 'mesh';
}

/* ---------------- The physics world ---------------- */
export class Physics {
  constructor({ gravity = -9.81, flat = false } = {}) {
    if (!R) throw new Error('Call loadPhysics() before making a physics world.');
    this.flat = !!flat; // a 2D game: see FLAT_DEPTH
    this.gravity = new THREE.Vector3(0, gravity, 0);
    this.world = new R.World({ x: 0, y: gravity, z: 0 });
    this.world.numSolverIterations = 8; // steadier stacks
    this.queue = new R.EventQueue(false);
    this.bodies = []; this.byCollider = new Map(); this.joints = []; this.vehicles = [];
    this.sceneryVersion = 0; // goes up when fixed scenery is added, removed, turned off or moved (paths are found again)
    this.frame = 0; this._forced = new Set(); this._movers = []; this._stopped = []; this._evs = []; this._anchors = [];
    this.onCollision = null; this.onTrigger = null; this.onTriggerExit = null;
    this.stats = { bodies: 0, awake: 0, ms: 0 };
  }

  add(obj, opts = {}) {
    const b = new Body(this, obj, opts);
    // Moving bodies are simulated in world space: take them out of a parent object, keeping where they are.
    if (b.type === 'dynamic' && obj.parent && !obj.parent.isScene) { let root = obj; while (root.parent) root = root.parent; if (root.isScene) root.attach(obj); }
    obj.updateMatrixWorld(true); obj.matrixWorld.decompose(_v, _q, _s);
    const desc = b.type === 'dynamic' ? R.RigidBodyDesc.dynamic() : b.type === 'kinematic' ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed();
    desc.setTranslation(_v.x, _v.y, _v.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    if (b.type === 'dynamic') { desc.setLinearDamping(b.damping).setAngularDamping(0.25).setGravityScale(b.gravityScale); if (b.upright) desc.lockRotations(); }
    if (b.type === 'dynamic' && this.flat) { desc.enabledTranslations(true, true, false); if (!b.upright) desc.enabledRotations(false, false, true); }
    b.rb = this.world.createRigidBody(desc);
    b._p.copy(_v); b._q.copy(_q); b._p0.copy(_v); b._q0.copy(_q); b._m0.copy(obj.matrixWorld); b._m1.copy(obj.matrixWorld);
    b._lp.copy(obj.position); b._lq.copy(obj.quaternion); b._ls.copy(obj.scale);
    this._colliders(b);
    if (b.type === 'dynamic') b.rb.enableCcd(b.ccd ?? Math.max(b.size.x, b.size.y, b.size.z) < SMALL); else this.sceneryVersion++;
    this.bodies.push(b); obj.userData.body = b; return b;
  }

  /** (Re)build a body's collision shape from its object as it is now. */
  _colliders(b) {
    for (const c of b.colliders) { this.byCollider.delete(c.handle); this.world.removeCollider(c, false); }
    b.colliders = [];
    const o = b.obj; o.updateMatrixWorld(true); o.matrixWorld.decompose(_v, _q, _s);
    const s = new THREE.Vector3(Math.max(1e-4, Math.abs(_s.x)), Math.max(1e-4, Math.abs(_s.y)), Math.max(1e-4, Math.abs(_s.z)));
    b._scale.copy(s);
    const parts = ownMeshes(o); const box = boundsOf(parts);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    let kind = b.shape && b.shape !== 'auto' ? b.shape : autoKind(b, parts);
    if (kind === 'terrain' && !o.geometry?.userData?.heightfield) kind = 'box';
    if (kind === 'mesh' && b.type === 'dynamic') kind = 'hull'; // exact shapes cannot fall and spin; a wrapped shape can
    const ws = size.clone().multiply(s); b.size.copy(ws);
    let d = null; let centered = true;
    if ((this.flat && kind !== 'terrain') || o.userData.rects2d) return this._flatColliders(b, kind, parts, s, _q.clone()); // (tile maps are flat in 3D scenes too)
    if (kind === 'sphere') d = R.ColliderDesc.ball(Math.max(0.01, Math.max(ws.x, ws.y, ws.z) / 2));
    else if (kind === 'capsule') { const r = Math.max(0.01, Math.max(ws.x, ws.z) / 2); d = R.ColliderDesc.capsule(Math.max(0.005, ws.y / 2 - r), r); }
    else if (kind === 'cylinder') d = R.ColliderDesc.cylinder(Math.max(0.005, ws.y / 2), Math.max(0.01, Math.max(ws.x, ws.z) / 2));
    else if (kind === 'cone') d = R.ColliderDesc.cone(Math.max(0.005, ws.y / 2), Math.max(0.01, Math.max(ws.x, ws.z) / 2));
    else if (kind === 'terrain') {
      const hf = o.geometry.userData.heightfield; const n = hf.seg + 1; const h = new Float32Array(n * n);
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) h[z + x * n] = hf.data[z * n + x]; // Rapier wants columns along x, rows along z
      d = R.ColliderDesc.heightfield(hf.seg, hf.seg, h, { x: hf.size * s.x, y: s.y, z: hf.size * s.z }, R.HeightFieldFlags?.FIX_INTERNAL_EDGES);
      centered = false;
    } else if (kind === 'mesh') {
      const { pts, idx } = pointsOf(parts, s, { tris: true });
      if (idx.length / 3 <= 400000 && idx.length >= 3) { d = R.ColliderDesc.trimesh(pts, idx, R.TriMeshFlags.FIX_INTERNAL_EDGES); centered = false; }
      else kind = 'box';
    } else if (kind === 'hull') {
      const { pts } = pointsOf(parts, s, { limit: 3000 });
      d = pts.length >= 12 ? R.ColliderDesc.convexHull(pts) : null;
      if (d) centered = false; else kind = 'box';
    }
    if (!d) {
      kind = 'box'; const half = ws.clone().multiplyScalar(0.5);
      // Flat things (a floor made from a plane) get some thickness below their surface, so nothing falls through.
      const thin = ['x', 'y', 'z'].find((k) => ws[k] < 0.05);
      if (thin && !b.trigger) {
        const n = this._flatNormal(parts, thin); const extra = 0.25; half[thin] = (ws[thin] + extra) / 2;
        c[thin] -= (n * extra) / 2 / s[thin];
      }
      d = R.ColliderDesc.cuboid(Math.max(0.005, half.x), Math.max(0.005, half.y), Math.max(0.005, half.z));
    }
    if (centered) d.setTranslation(c.x * s.x, c.y * s.y, c.z * s.z);
    b.kind = kind; this._addCollider(b, d);
  }
  _addCollider(b, d, flatPose = null) {
    d.setFriction(b.friction).setRestitution(b.restitution).setRestitutionCombineRule(R.CoefficientCombineRule.Max);
    if (b.type === 'dynamic') d.setMass(b.mass / Math.max(1, b._nCols || 1));
    if (b.trigger) d.setSensor(true).setActiveCollisionTypes(R.ActiveCollisionTypes.DEFAULT | R.ActiveCollisionTypes.KINEMATIC_FIXED);
    d.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const col = this.world.createCollider(d, b.rb); col._flat = flatPose; b.colliders.push(col); this.byCollider.set(col.handle, b);
    b._gripSent = null; return col;
  }
  /**
   * 2D: shapes that face the screen. Worked out across the screen (x, y) whatever way the object itself is turned (a model that
   * faces left or right keeps the same shape), FLAT_DEPTH thick. Tile maps give their solid areas as rectangles (userData.rects2d).
   */
  _flatColliders(b, kind, parts, s, q) {
    const qc = this._flatOffset(q, _q3).clone(), inv = qc.clone().invert(), D = FLAT_DEPTH;
    const box = new THREE.Box3(), p = new THREE.Vector3();
    for (const { mesh, rel } of parts) { const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox; if (bb.isEmpty()) continue; for (let i = 0; i < 8; i++) box.expandByPoint(p.set(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(rel).multiply(s).applyQuaternion(inv)); }
    if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3()); c.z = 0;
    const hb = b.obj.userData.hitbox; // a sprite that bumps with less than its whole picture (its feet stay where they are)
    if (hb) { c.y -= (size.y / 2) * (1 - hb[1]); size.x *= hb[0]; size.y *= hb[1]; }
    const hx = Math.max(0.005, size.x / 2), hy = Math.max(0.005, size.y / 2); b.size.copy(size);
    const rects = b.obj.userData.rects2d; // [[x, y, w, h], …] in the object's own space (unscaled)
    if (rects) { // a tile map: one box per solid area (none while nothing solid is painted)
      b._nCols = rects.length; b.kind = 'tiles'; if (!rects.length) { b._nCols = 0; return; }
      for (const [x, y, w, h] of rects) {
        const t = new THREE.Vector3((x + w / 2) * s.x, (y + h / 2) * s.y, 0); const d = R.ColliderDesc.cuboid(Math.max(0.005, (w * s.x) / 2), Math.max(0.005, (h * s.y) / 2), D);
        if (!this.flat) d.setTranslation(t.x, t.y, 0); // a tile map in a 3D scene turns with its object
        this._addCollider(b, d, { t, r: new THREE.Quaternion() });
      }
      b._nCols = 0; this._flatAlign(b, q); return;
    }
    let d = null, extra = new THREE.Quaternion();
    if (kind === 'sphere' || kind === 'cylinder' || kind === 'cone') { d = R.ColliderDesc.cylinder(D, Math.max(0.01, Math.max(hx, hy))); extra = X90.clone(); kind = 'circle'; }
    else if (kind === 'capsule') { const r = Math.min(hx, hy) * 0.45; d = R.ColliderDesc.roundCuboid(Math.max(0.002, hx - r), Math.max(0.002, hy - r), Math.max(0.002, D - r), r); kind = 'rounded'; } // corners rounded: walkers glide over seams and small steps
    else if (kind === 'hull' && b.type === 'dynamic' && parts.length) { // the outline across the screen, as deep as the world is
      const { pts } = pointsOf(parts, s, { limit: 1500 }); const out = new Float32Array(pts.length * 2);
      for (let i = 0; i < pts.length; i += 3) { p.set(pts[i], pts[i + 1], pts[i + 2]).applyQuaternion(inv); out.set([p.x, p.y, -D, p.x, p.y, D], i * 2); }
      d = out.length >= 24 ? R.ColliderDesc.convexHull(out) : null; if (d) c.set(0, 0, 0);
    }
    if (!d) { d = R.ColliderDesc.cuboid(hx, hy, D); kind = 'box'; }
    b.kind = kind; this._addCollider(b, d, { t: c.clone(), r: extra }); this._flatAlign(b, q);
  }
  /** The turn that takes a body's rotation to its flat (screen-facing) frame. */
  _flatOffset(q, out) { return out.copy(q).invert().multiply(flatTurn(q, _q5)); }
  /** 2D: keep a body's shapes facing the screen however its object is turned (and in the same place across the screen). */
  _flatAlign(b, q) {
    if (!this.flat || !b.colliders.length) return;
    const qc = this._flatOffset(q, _q4);
    for (const col of b.colliders) { const f = col._flat; if (!f) continue; const r = _q2.copy(qc).multiply(f.r); col.setRotationWrtParent({ x: r.x, y: r.y, z: r.z, w: r.w }); const t = _v3.copy(f.t).applyQuaternion(qc); col.setTranslationWrtParent(xyz(t)); }
  }
  // Which way a flat part faces (+1 or -1 along the thin local axis), from its first vertex normal.
  _flatNormal(parts, axis) {
    for (const { mesh, rel } of parts) { const nrm = mesh.geometry.attributes.normal; if (!nrm) continue; _v.fromBufferAttribute(nrm, 0).transformDirection(rel); const k = _v[axis]; if (Math.abs(k) > 0.5) return Math.sign(k); }
    return 1;
  }

  remove(b) {
    if (!b?.rb) return;
    if (b.type !== 'dynamic') this.sceneryVersion++;
    for (const c of b.colliders) this.byCollider.delete(c.handle);
    this.vehicles = this.vehicles.filter((v) => { if (v.body !== b) return true; this.world.removeVehicleController(v.ctrl); return false; });
    this.joints = this.joints.filter((j) => { if (j.a !== b && j.b !== b) return true; if (j.anchor) { this.world.removeRigidBody(j.anchor); this._anchors = this._anchors.filter((x) => x !== j.anchor); } return false; }); // Rapier removes a body's joints with it
    this.world.removeRigidBody(b.rb); b.rb = null; b.colliders = [];
    const i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1);
    this._forced.delete(b);
    if (b.obj.userData.body === b) delete b.obj.userData.body;
  }

  /** Change how a body behaves while the game runs: 'dynamic' (falls), 'kinematic' (moved by scripts) or 'static'. */
  setType(b, type) {
    if (!b?.rb || b.type === type) return;
    this.sceneryVersion++;
    if (type === 'dynamic' && b.obj.parent && !b.obj.parent.isScene) { let root = b.obj; while (root.parent) root = root.parent; if (root.isScene) { root.attach(b.obj); b._lp.copy(b.obj.position); b._lq.copy(b.obj.quaternion); } }
    b.type = type;
    b.rb.setBodyType(type === 'dynamic' ? R.RigidBodyType.Dynamic : type === 'kinematic' ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Fixed, true);
    if (type === 'dynamic') {
      for (const c of b.colliders) c.setMass(b.mass);
      b.rb.lockRotations(b.upright, true); b.rb.setGravityScale(b.gravityScale, true); b.rb.setLinearDamping(b.damping); b.rb.setAngularDamping(0.25);
      if (this.flat) { b.rb.setEnabledTranslations(true, true, false, true); if (!b.upright) b.rb.setEnabledRotations(false, false, true, true); }
      b._p.copy(b.obj.position); b._q.copy(b.obj.quaternion); b.velocity.set(0, 0, 0); b._v.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b._w.set(0, 0, 0);
      b.rb.enableCcd(b.ccd ?? Math.max(b.size.x, b.size.y, b.size.z) < SMALL); b.rb.wakeUp();
    } else { // it stays exactly where its object is now (and moves with it from here on)
      b.obj.updateWorldMatrix(true, false); b._m1.copy(b.obj.matrixWorld); b._m0.copy(b._m1); b._m1.decompose(b._p, b._q, _s);
      b.rb.setTranslation(xyz(b._p), true); b.rb.setRotation({ x: b._q.x, y: b._q.y, z: b._q.z, w: b._q.w }, true);
      b._p0.copy(b._p); b._q0.copy(b._q); b._lp.copy(b.obj.position); b._lq.copy(b.obj.quaternion); b._ls.copy(b.obj.scale);
      b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b._vPrev?.set(0, 0, 0); b._wPrev?.set(0, 0, 0); b._moving = false;
    }
  }

  step(dt) {
    dt = Math.min(dt, 1 / 20); if (dt <= 0) return;
    const t0 = performance.now(); this.frame++;
    const g = this.world.gravity; if (g.x !== this.gravity.x || g.y !== this.gravity.y || g.z !== this.gravity.z) this.world.gravity = xyz(this.gravity);
    // 1) What scripts and animations changed this frame goes into the simulation.
    this._movers.length = 0; this._stopped.length = 0;
    for (const b of this.bodies) this._push(b, dt);
    for (const b of this.bodies) (b._vPre ||= new THREE.Vector3()).copy(b.velocity); // how fast things went into a hit
    // 2) Simulate in small steps (moving platforms glide through each step).
    const n = Math.max(1, Math.ceil(dt * 60 - 1e-6)), h = dt / n; this.world.timestep = h;
    for (let k = 1; k <= n; k++) {
      for (const b of this._movers) this._kinematicTarget(b, k / n);
      for (const v of this.vehicles) v._update(h);
      this.world.step(this.queue);
    }
    for (const b of this._forced) if (b.rb) { b.rb.resetForces(false); b.rb.resetTorques(false); } this._forced.clear();
    if (this._movers.length || this._stopped.length) this._carryRiders(); // after the step: its contacts say who stands on what
    // 3) Read where everything ended up.
    let awake = 0;
    for (const b of this.bodies) if (b.type === 'dynamic' && this._pull(b)) awake++;
    for (const v of this.vehicles) v._afterStep();
    // 4) Tell scripts what touched.
    this._events();
    this.stats.bodies = this.bodies.length; this.stats.awake = awake; this.stats.ms = performance.now() - t0;
  }

  _push(b, dt) {
    const rb = b.rb; if (!rb) return;
    if (b.enabled !== b._enabledSent) { rb.setEnabled(b.enabled); b._enabledSent = b.enabled; if (b.type !== 'dynamic') this.sceneryVersion++; }
    if (!b.enabled) return;
    const o = b.obj;
    if (b.type === 'dynamic') {
      if (!near(o.scale, b._ls, 1e-5)) { b._ls.copy(o.scale); this._colliders(b); rb.wakeUp(); }
      if (!near(o.position, b._p)) { rb.setTranslation(xyz(o.position), true); b._p.copy(o.position); }
      if (!nearQ(o.quaternion, b._q)) { rb.setRotation({ x: o.quaternion.x, y: o.quaternion.y, z: o.quaternion.z, w: o.quaternion.w }, true); b._q.copy(o.quaternion); if (this.flat) this._flatAlign(b, o.quaternion); }
      if (!near(b.velocity, b._v)) { rb.setLinvel(xyz(b.velocity), true); b._v.copy(b.velocity); }
      if (!near(b.angularVelocity, b._w)) { rb.setAngvel(xyz(b.angularVelocity), true); b._w.copy(b.angularVelocity); }
      if (b.gravityScale !== b._gs) { rb.setGravityScale(b.gravityScale, true); b._gs = b.gravityScale; }
      if (b.grip !== b._gripSent && b.grip != null) {
        for (const c of b.colliders) { c.setFriction(b.grip ? Math.max(1, b.friction) : 0); c.setFrictionCombineRule(b.grip ? R.CoefficientCombineRule.Max : R.CoefficientCombineRule.Min); }
        b._gripSent = b.grip;
      }
      return;
    }
    // Static and kinematic bodies follow their objects (scripts, behaviors and keyframes move them).
    const parentMoved = o.parent && !o.parent.isScene; // its world transform may change with its parent
    if (!parentMoved && near(o.position, b._lp) && nearQ(o.quaternion, b._lq) && near(o.scale, b._ls, 1e-5)) { if (b._moving) this._stopMoving(b); return; }
    o.updateWorldMatrix(true, false);
    if (parentMoved && b._m1.equals(o.matrixWorld)) { if (b._moving) this._stopMoving(b); return; }
    const scaled = !near(o.scale, b._ls, 1e-5);
    b._lp.copy(o.position); b._lq.copy(o.quaternion); b._ls.copy(o.scale);
    b._m0.copy(b._m1); b._m1.copy(o.matrixWorld);
    if (scaled) this._colliders(b);
    // Something moved a solid object: from now on it pushes things out of its way.
    if (rb.isFixed()) { rb.setBodyType(R.RigidBodyType.KinematicPositionBased, true); this.sceneryVersion++; }
    b._p0.copy(b._p); b._q0.copy(b._q); b._m1.decompose(b._p, b._q, _s);
    if (this.flat && !nearQ(b._q, b._q0)) this._flatAlign(b, b._q);
    b._vPrev.copy(b.velocity); b._wPrev.copy(b.angularVelocity);
    b.velocity.subVectors(b._p, b._p0).multiplyScalar(1 / dt);
    // Turning speed from the change in rotation (axis × angle per second).
    _q.copy(b._q).multiply(_q2.copy(b._q0).invert()); if (_q.w < 0) { _q.x = -_q.x; _q.y = -_q.y; _q.z = -_q.z; _q.w = -_q.w; }
    const half = Math.acos(Math.min(1, _q.w)), sin = Math.sin(half);
    if (sin > 1e-8) b.angularVelocity.set(_q.x, _q.y, _q.z).multiplyScalar((2 * half) / sin / dt); else b.angularVelocity.set(0, 0, 0);
    b._moving = true; this._movers.push(b);
  }
  _stopMoving(b) { b._moving = false; b._vPrev.copy(b.velocity); b._wPrev.copy(b.angularVelocity); b.velocity.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b._m0.copy(b._m1); b._p0.copy(b._p); b._q0.copy(b._q); this._stopped.push(b); }
  /** Velocity of a point that moves with a body (world space). */
  pointVelocity(b, p, out = new THREE.Vector3()) {
    if (!b?.rb) return out.set(0, 0, 0);
    if (b.type === 'dynamic') { b.rb.linvel(T); out.set(T.x, T.y, T.z); b.rb.angvel(T); const c = b.rb.worldCom(); _v3.set(T.x, T.y, T.z).cross(_v2.set(p.x - c.x, p.y - c.y, p.z - c.z)); return out.add(_v3); }
    return out.copy(b.velocity).add(_v3.crossVectors(b.angularVelocity, _v2.subVectors(p, b._p)));
  }
  _kinematicTarget(b, t) {
    _v.lerpVectors(b._p0, b._p, t); _q.slerpQuaternions(b._q0, b._q, t);
    b.rb.setNextKinematicTranslation(xyz(_v)); b.rb.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
  }
  // Things standing on a moving platform keep up with it: they take on every change in its speed (friction
  // alone lets them slide off when it turns around), and walkers turn with it. Their own speed stays theirs.
  _carryRiders() {
    for (const list of [this._movers, this._stopped]) for (const p of list) {
      if (p.trigger) continue;
      let yaw = 0;
      if (p.angularVelocity.lengthSq() || p._wPrev.lengthSq()) { _q.copy(p._q).multiply(_q2.copy(p._q0).invert()); yaw = _e.setFromQuaternion(_q, 'YXZ').y; }
      for (const c of p.colliders) this.world.contactPairsWith(c, (other) => {
        const r = this.byCollider.get(other.handle); if (!r || r.type !== 'dynamic' || r.trigger || !r.rb || r._carried === this.frame) return;
        let on = false;
        this.world.contactPair(c, other, (m, flipped) => { if (m.numContacts() < 1) return; const n = m.normal(N); const ny = flipped ? -n.y : n.y; if (ny > 0.55) on = true; }); // normal from the platform toward the rider
        if (!on) return;
        r._carried = this.frame;
        const rp = r.obj.position; // change in the platform's velocity where the rider stands
        _v.subVectors(p.velocity, p._vPrev).add(_v3.crossVectors(p.angularVelocity, _v2.subVectors(rp, p._p))).sub(_v3.crossVectors(p._wPrev, _v2.subVectors(rp, p._p0)));
        if (_v.x || _v.z) { r.velocity.x += _v.x; r.velocity.z += _v.z; r.rb.setLinvel(xyz(r.velocity), true); r._v.copy(r.velocity); }
        if (yaw && r.upright) r.obj.rotation.y += yaw;
      });
    }
  }
  _pull(b) {
    const rb = b.rb; if (!rb || !b.enabled) return false;
    if (rb.isSleeping()) { if (b._v.lengthSq() || b._w.lengthSq()) { b.velocity.set(0, 0, 0); b._v.set(0, 0, 0); b.angularVelocity.set(0, 0, 0); b._w.set(0, 0, 0); } return false; }
    const o = b.obj; rb.translation(T); rb.rotation(Q);
    o.position.set(T.x, T.y, T.z); if (!b.upright) o.quaternion.set(Q.x, Q.y, Q.z, Q.w);
    b._p.copy(o.position); b._q.copy(o.quaternion);
    rb.linvel(T); b.velocity.set(T.x, T.y, T.z); b._v.copy(b.velocity);
    if (!b.upright) { rb.angvel(T); b.angularVelocity.set(T.x, T.y, T.z); b._w.copy(b.angularVelocity); }
    return true;
  }
  _groundOf(b) {
    if (b._groundFrame === this.frame) return; b._groundFrame = this.frame; b._ground = null;
    if (!b.rb || b.type !== 'dynamic' || !b.enabled) return;
    let best = 0.55;
    for (const c of b.colliders) this.world.contactPairsWith(c, (other) => {
      const g = this.byCollider.get(other.handle); if (!g || g.trigger) return;
      this.world.contactPair(c, other, (m, flipped) => {
        if (m.numContacts() < 1) return; let close = false;
        for (let i = 0; i < m.numContacts(); i++) if (m.contactDist(i) < 0.06) { close = true; break; }
        if (!close) return;
        const n = m.normal(N); const k = flipped ? 1 : -1; // normal from the other thing toward this body
        if (n.y * k > best) { best = n.y * k; b._ground = g; b._groundNormal.set(n.x * k, n.y * k, n.z * k); }
      });
    });
  }
  _events() {
    const evs = this._evs; evs.length = 0;
    this.queue.drainCollisionEvents((h1, h2, started) => { evs.push(h1, h2, started); });
    for (let i = 0; i < evs.length; i += 3) {
      const A = this.byCollider.get(evs[i]), B = this.byCollider.get(evs[i + 1]), started = evs[i + 2];
      if (!A || !B || A === B || !A.rb || !B.rb) continue;
      if (A.trigger || B.trigger) { const t = A.trigger ? A : B, o = t === A ? B : A; if (started) this.onTrigger?.(t, o); else this.onTriggerExit?.(t, o); continue; }
      if (!started || !this.onCollision) continue;
      const swap = A.type !== 'dynamic' && B.type === 'dynamic'; const P = swap ? B : A, Q2 = swap ? A : B;
      const cp = this.world.getCollider(swap ? evs[i + 1] : evs[i]), cq = this.world.getCollider(swap ? evs[i] : evs[i + 1]);
      const n = new THREE.Vector3(); let found = false;
      if (cp && cq) this.world.contactPair(cp, cq, (m, flipped) => { if (found) return; const k = m.normal(N); const s = flipped ? 1 : -1; n.set(k.x * s, k.y * s, k.z * s); found = true; }); // from Q toward P
      if (!found || !n.lengthSq()) n.subVectors(P.obj.position, Q2.obj.position).normalize();
      const speed = P._vPre && Q2._vPre ? Math.abs(_v.subVectors(P._vPre, Q2._vPre).dot(n)) : 0; // closing speed along the hit
      this.onCollision(P, Q2, n, speed);
    }
  }

  /** True while two bodies touch (solid contact, or overlapping when one is a trigger area). */
  touching(a, b) {
    if (!a?.rb || !b?.rb || !a.enabled || !b.enabled) return false;
    for (const c1 of a.colliders) for (const c2 of b.colliders) {
      if (a.trigger || b.trigger) { if (this.world.intersectionPair(c1, c2)) return true; continue; }
      let hit = false; this.world.contactPair(c1, c2, (m) => { if (m.numContacts() > 0) hit = true; }); if (hit) return true;
    }
    return false;
  }
  /** The bodies touching this one right now (for a trigger area: what is inside it). */
  touchingBodies(b) {
    const out = new Set(); if (!b?.rb || !b.enabled) return [];
    for (const c of b.colliders) {
      if (b.trigger) this.world.intersectionPairsWith(c, (other) => { const o = this.byCollider.get(other.handle); if (o && o !== b) out.add(o); });
      else this.world.contactPairsWith(c, (other) => { const o = this.byCollider.get(other.handle); if (!o || o === b || o.trigger) return; let hit = false; this.world.contactPair(c, other, (m) => { if (m.numContacts() > 0) hit = true; }); if (hit) out.add(o); });
    }
    return [...out];
  }
  /** Nearest hit along a ray: { body, point, normal, distance } or null. */
  raycast(origin, dir, maxDist = 100, { ignore, triggers = false, moving = true } = {}) {
    const d = _v.copy(dir); if (d.lengthSq() < 1e-12) return null; d.normalize();
    const ray = new R.Ray(xyz(origin), xyz(d));
    const flags = (triggers ? 0 : R.QueryFilterFlags.EXCLUDE_SENSORS) | (moving ? 0 : R.QueryFilterFlags.EXCLUDE_DYNAMIC); // moving: false sees only scenery
    const hit = this.world.castRayAndGetNormal(ray, maxDist, true, flags || undefined, undefined, undefined, ignore?.rb || undefined);
    if (!hit) return null; const b = this.byCollider.get(hit.collider.handle); if (!b) return null;
    return { body: b, point: new THREE.Vector3(origin.x + d.x * hit.timeOfImpact, origin.y + d.y * hit.timeOfImpact, origin.z + d.z * hit.timeOfImpact), normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), distance: hit.timeOfImpact };
  }
  /** Everything within `radius` of a point (solid things and trigger areas). */
  overlapSphere(center, radius) {
    const out = new Set(); const shape = new R.Ball(radius);
    this.world.intersectionsWithShape(xyz(center), { x: 0, y: 0, z: 0, w: 1 }, shape, (c) => { const b = this.byCollider.get(c.handle); if (b) out.add(b); return true; });
    return [...out];
  }
  /** Query filter for fixed scenery only: no moving bodies (dynamic or moved by scripts) and no trigger areas. */
  get _scenery() { return R.QueryFilterFlags.EXCLUDE_SENSORS | R.QueryFilterFlags.EXCLUDE_DYNAMIC | R.QueryFilterFlags.EXCLUDE_KINEMATIC; }
  /** How far below a point the first fixed scenery is (up to `max`), or null. 0 when the point is inside it. */
  sceneryDown(origin, max, ignore) {
    const hit = this.world.castRay(new R.Ray(xyz(origin), { x: 0, y: -1, z: 0 }), max, true, this._scenery, undefined, undefined, ignore?.rb || undefined);
    return hit ? hit.timeOfImpact : null;
  }
  /** Whether fixed scenery overlaps a box (its middle and half sizes; not turned). */
  sceneryInBox(center, half, ignore) {
    return !!this.world.intersectionWithShape(xyz(center), { x: 0, y: 0, z: 0, w: 1 }, new R.Cuboid(half.x, half.y, half.z), this._scenery, undefined, undefined, ignore?.rb || undefined);
  }
  /** Blast things away from a point. Returns the bodies it pushed. */
  explode(center, radius = 5, force = 12) {
    const hit = [];
    for (const b of this.bodies) {
      if (b.type !== 'dynamic' || !b.rb || !b.enabled || b.trigger) continue;
      const d = _v.subVectors(b.obj.position, center); const dist = d.length(); if (dist > radius) continue;
      const k = (1 - dist / radius) * force * b.mass; if (dist < 1e-3) d.set(0, 1, 0); else d.multiplyScalar(1 / dist);
      d.y += 0.35; d.normalize();
      const point = b.obj.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.3).multiply(b.size));
      b.applyImpulse(d.multiplyScalar(k), point); hit.push(b);
    }
    return hit;
  }

  /**
   * Connect two bodies (or a body and the world, b = null) with a joint at a world point.
   * spec: { type: 'hinge' | 'ball' | 'fixed' | 'spring' | 'rope' | 'slider', point (world Vector3), axis (world Vector3),
   *         limits: [min, max] (degrees for hinges, units for sliders), length, stiffness, damping, motor (speed) }
   */
  addJoint(a, b, spec = {}) {
    if (!a?.rb) return null;
    const type = spec.type || 'ball', stretchy = type === 'spring' || type === 'rope';
    const pA = spec.point ? spec.point.clone() : a.obj.position.clone(); // where it holds on to body a
    const pB = stretchy && spec.point2 ? spec.point2.clone() : pA.clone(); // where it holds on to the other body (or the world)
    let other = b;
    if (!other) { // a fixed anchor in the world, turned like body a so hinge axes line up
      const rb = this.world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(pB.x, pB.y, pB.z).setRotation(a.rb.rotation()));
      other = { rb, anchor: true }; this._anchors.push(rb);
    }
    const local = (body, p) => { const t = body.rb.translation(), r = body.rb.rotation(); return _v2.set(p.x - t.x, p.y - t.y, p.z - t.z).applyQuaternion(_q.set(r.x, r.y, r.z, r.w).invert()).clone(); };
    const a1 = local(a, pA), a2 = local(other, pB);
    const ra = a.rb.rotation(); const axis = (spec.axis || new THREE.Vector3(0, 1, 0)).clone().normalize().applyQuaternion(_q.set(ra.x, ra.y, ra.z, ra.w).invert());
    let data;
    if (type === 'hinge') data = R.JointData.revolute(xyz(a1), xyz(a2), xyz(axis));
    else if (type === 'slider') data = R.JointData.prismatic(xyz(a1), xyz(a2), xyz(axis));
    else if (type === 'fixed') { const r2 = other.rb.rotation(); const f2 = new THREE.Quaternion(r2.x, r2.y, r2.z, r2.w).invert().multiply(new THREE.Quaternion(ra.x, ra.y, ra.z, ra.w)); data = R.JointData.fixed(xyz(a1), { x: 0, y: 0, z: 0, w: 1 }, xyz(a2), { x: f2.x, y: f2.y, z: f2.z, w: f2.w }); }
    else if (stretchy) {
      const len = spec.length ?? Math.max(0.05, pA.distanceTo(pB));
      data = type === 'rope' ? R.JointData.rope(len, xyz(a1), xyz(a2)) : R.JointData.spring(len, spec.stiffness ?? 40, spec.damping ?? 2, xyz(a1), xyz(a2));
    } else data = R.JointData.spherical(xyz(a1), xyz(a2));
    const j = this.world.createImpulseJoint(data, a.rb, other.rb, true);
    if ((type === 'hinge' || type === 'slider') && spec.limits && j.setLimits) { const k = type === 'hinge' ? Math.PI / 180 : 1; j.setLimits(spec.limits[0] * k, spec.limits[1] * k); }
    if ((type === 'hinge' || type === 'slider') && spec.motor && j.configureMotorVelocity) j.configureMotorVelocity(type === 'hinge' ? spec.motor * Math.PI / 180 : spec.motor, 0.8);
    const rec = { joint: j, a, b: b || null, type, anchor: other.anchor ? other.rb : null };
    this.joints.push(rec); return rec;
  }
  removeJoint(rec) {
    if (!rec) return; const i = this.joints.indexOf(rec); if (i >= 0) this.joints.splice(i, 1);
    try { if (rec.joint.isValid?.() !== false) this.world.removeImpulseJoint(rec.joint, true); } catch { /* already gone with its body */ }
    if (rec.anchor) { try { this.world.removeRigidBody(rec.anchor); } catch { /* ignore */ } this._anchors = this._anchors.filter((x) => x !== rec.anchor); }
  }

  /** Turn a body into a car: four wheels with suspension. Returns a Vehicle. */
  addVehicle(body, opts) { if (!body?.rb || body.type !== 'dynamic') return null; const v = new Vehicle(this, body, opts); this.vehicles.push(v); return v; }

  /** Lines that outline every collision shape (for the debug view). */
  debugLines() { return this.world.debugRender(); }

  dispose() { try { this.queue.free(); } catch { /* ignore */ } try { this.world.free(); } catch { /* ignore */ } this.bodies = []; this.byCollider.clear(); this.vehicles = []; this.joints = []; }
}

/* ---------------- Cars ---------------- */
export class Vehicle {
  constructor(phys, body, o = {}) {
    this.phys = phys; this.body = body; this.throttle = 0; this.steer = 0; this.brake = 0;
    this.maxSteer = (o.steer ?? 32) * Math.PI / 180; this.accel = o.accel ?? 14; this.topSpeed = o.topSpeed ?? 28; this.grip = o.grip ?? 2.2;
    const ctrl = phys.world.createVehicleController(body.rb); this.ctrl = ctrl;
    ctrl.indexUpAxis = 1; ctrl.setIndexForwardAxis = 2; // the car's front is its +z side
    // Wheels at the corners of its lower half.
    const sz = body.size, parts = ownMeshes(body.obj), box = boundsOf(parts), c = box.getCenter(new THREE.Vector3()).multiply(body._scale);
    const r = o.wheelRadius ?? Math.min(0.6, Math.max(0.18, sz.y * 0.42));
    const rest = o.suspension ?? Math.max(0.12, sz.y * 0.3);
    const hx = sz.x / 2 * 0.92, hz = sz.z / 2 * 0.68, y = c.y - sz.y * 0.2;
    this.wheels = [[-hx, hz, true], [hx, hz, true], [-hx, -hz, false], [hx, -hz, false]].map(([x, z, front], i) => {
      ctrl.addWheel({ x: c.x + x, y, z: c.z + z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, r);
      ctrl.setWheelSuspensionStiffness(i, 30); ctrl.setWheelSuspensionCompression(i, 2.4); ctrl.setWheelSuspensionRelaxation(i, 3.2);
      ctrl.setWheelMaxSuspensionTravel(i, rest * 1.5); ctrl.setWheelFrictionSlip(i, this.grip); ctrl.setWheelSideFrictionStiffness(i, 1);
      ctrl.setWheelMaxSuspensionForce(i, body.mass * 200);
      return { front, radius: r, x: c.x + x, y, z: c.z + z, rest, spin: 0 };
    });
    body.rb.setAngularDamping(1.2); body.rb.setLinearDamping(0.12);
  }
  /** Forward speed in meters per second (negative when reversing). */
  get speed() {
    const rb = this.body.rb; if (!rb || rb.isSleeping()) return 0;
    rb.linvel(T); rb.rotation(Q); _v.set(0, 0, 1).applyQuaternion(_q.set(Q.x, Q.y, Q.z, Q.w));
    return T.x * _v.x + T.y * _v.y + T.z * _v.z;
  }
  /** throttle and steer from -1 to 1; brake 0 to 1 */
  control(throttle = 0, steer = 0, brake = 0) { this.throttle = Math.max(-1, Math.min(1, throttle)); this.steer = Math.max(-1, Math.min(1, steer)); this.brake = Math.max(0, Math.min(1, brake)); if (throttle || steer) this.body.rb.wakeUp(); }
  _update(h) {
    const m = this.body.mass, ctrl = this.ctrl, sp = this.speed;
    const limit = Math.abs(sp) > this.topSpeed && Math.sign(sp) === Math.sign(this.throttle) ? 0 : 1;
    const reversing = this.throttle < 0 && sp > 1; // pressing back while rolling forward brakes first
    const force = reversing ? 0 : this.throttle * m * this.accel * 0.5 * limit;
    const steer = this.steer * this.maxSteer * (1 / (1 + Math.abs(sp) * 0.04));
    const brake = (this.brake + (reversing ? 1 : 0) + (!this.throttle && !this.brake ? 0.04 : 0)) * m * 0.12;
    this.wheels.forEach((w, i) => {
      ctrl.setWheelEngineForce(i, w.front ? 0 : force);
      ctrl.setWheelSteering(i, w.front ? steer : 0);
      ctrl.setWheelBrake(i, brake);
    });
    ctrl.updateVehicle(h);
  }
  _afterStep() { this.wheels.forEach((w, i) => { w.spin = this.ctrl.wheelRotation(i) || 0; w.steer = this.ctrl.wheelSteering(i) || 0; w.len = this.ctrl.wheelSuspensionLength(i) ?? w.rest; w.contact = this.ctrl.wheelIsInContact(i); }); }
  /** Where wheel i is in the car's own space, and how it is turned (for drawing it). */
  wheelLocal(i, pos, quat) {
    const w = this.wheels[i]; pos.set(w.x, w.y - (w.len ?? w.rest), w.z);
    quat.setFromEuler(new THREE.Euler(w.spin, w.steer || 0, 0, 'YXZ')); return w;
  }
  get onGround() { return this.wheels.some((w) => w.contact); }
}
