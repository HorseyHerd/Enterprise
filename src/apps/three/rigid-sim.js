// Rigid bodies for film: things fall, tumble, stack, collide and break, worked out along the timeline (a frame always looks
// the same: scrubbing, playing and rendering). The physics engine (Rapier, Apache-2.0) loads the first time a scene uses it.
// - "Falls and tumbles" (active): moved by the simulation. It can follow its own keys until a set time (then flies on with
//   the speed the keys gave it), start with a push and a spin, or wait until something hits it.
// - "Collider" (passive): stays put, or follows its keys and pushes things out of the way.
// - Broken objects (see breakApart in effects-ui.js): a group of pieces that holds together until something hits it hard
//   enough or until a set time, or falls apart at once.
// Results are kept for every frame, so going back is instant and going on picks up where it stopped.
import * as THREE from 'three';
import { Physics, loadPhysics } from './physics.js';
import { worldAt, chainSig } from './particle-sim.js';
import { animSettings } from './anim.js';

export const RIGID_DEFAULTS = { role: 'active', shape: 'auto', mass: 1, bounce: 0.2, friction: 0.5, damping: 0.05, velocity: [0, 0, 0], spin: [0, 0, 0], startAt: null, sleep: false };
export const BREAK_DEFAULTS = { hold: 'hit', strength: 3, at: 1, blast: 0, reach: 0.3, anchored: false };
export const SIM_DEFAULTS = { start: 0, gravity: 9.81, steps: 120 };
export const RIGID_SHAPES = { auto: 'Automatic', box: 'Box', sphere: 'Ball', cylinder: 'Cylinder', capsule: 'Capsule', hull: 'Wrapped (convex)', mesh: 'Exact (colliders only)' };
export const HOLD_KINDS = { hit: 'Until something hits it hard', time: 'Until a set time', none: 'Not at all (falls apart)' };
const NOT_SOLID = new Set(['light', 'camera', 'curve', 'joint', 'control', 'ik', 'particles', 'field', 'tilemap', 'sprite', 'scatter']);
/** A body goes back to the speed it had before this step (a hit that broke something took less out of it). */
function undoHit(b) { if (b._vPre) b.velocity.copy(b._vPre); if (b._wPre) b.angularVelocity.copy(b._wPre); }
/** Can this object take part (it has a shape)? */
export const canBeRigid = (rec) => !!rec && !NOT_SOLID.has(rec.type);
export const rigidOf = (rec) => (rec?.rigid ? { ...RIGID_DEFAULTS, ...rec.rigid } : null);
export const breakOf = (rec) => (rec?.breakable ? { ...BREAK_DEFAULTS, ...rec.breakable } : null);
export const simOf = (doc) => ({ ...SIM_DEFAULTS, ...(doc?.rigidSim || {}) });
const MAX_FRAMES = 36000;
const SHRINK = 0.97; // pieces' collision hulls, a little smaller than the pieces

/* ------------------------------ Loading the engine ------------------------------ */
let loading = null;
export const physicsLoaded = () => !!globalThis.RAPIER?.__ready;
/** Loads the physics engine once (a script with its WebAssembly inside). */
export function loadRigidPhysics() {
  if (physicsLoaded()) return Promise.resolve();
  return (loading ||= new Promise((res, rej) => {
    if (globalThis.RAPIER) return res();
    const s = document.createElement('script'); s.src = new URL('../../../vendor/rapier/rapier-game.js', import.meta.url).href; s.async = true;
    s.onload = () => res(); s.onerror = () => { loading = null; rej(new Error('The physics engine could not be loaded.')); };
    document.head.appendChild(s);
  }).then(() => loadPhysics()).catch((e) => { loading = null; throw e; }));
}

/* ------------------------------ Helpers ------------------------------ */
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _q2 = new THREE.Quaternion();
const hasKeys = (byId, id) => { let r = byId.get(id), guard = 0; while (r && guard++ < 64) { if (['position', 'rotation', 'scale'].some((c) => r.keys?.[c]?.length)) return true; r = r.parent ? byId.get(r.parent) : null; } return false; };
/** The meshes that make up an object and the objects under it (but not those that are rigid bodies of their own), relative to it. */
function meshesOf(root, skip, byId, t0) {
  // Measured from where things are at the start, never from the current frame, so the shapes come out the same
  // whenever the simulation is (re)built: the object itself is exactly where it is; other objects under it are placed
  // where their records put them at the start; parts inside one object keep their own (fixed) offsets.
  root.updateWorldMatrix(true, true); const out = []; const rootId = root.userData?.id;
  const inv0 = rootId && byId?.has(rootId) ? worldAt(byId, rootId, t0, new THREE.Matrix4()).invert() : null;
  const walk = (o, rel) => {
    if (o !== root && o.userData?.id && skip.has(o.userData.id)) return;
    if (o.userData?.editorOnly || o.userData?.helper || o.isPoints || o.isLine || o.isSprite) return;
    if (o.isMesh && !o.isInstancedMesh && o.geometry?.attributes?.position) out.push({ geometry: o.geometry, rel });
    for (const c of o.children) {
      const id = c.userData?.id;
      walk(c, id && inv0 && byId.has(id) ? inv0.clone().multiply(worldAt(byId, id, t0, new THREE.Matrix4())) : rel.clone().multiply(c.matrix));
    }
  };
  walk(root, new THREE.Matrix4()); return out;
}
/** A stand-in for the physics world: the object's meshes (sharing their geometry), placed at `world`. */
function standIn(parts, world, single) {
  let o;
  if (single && parts.length === 1 && parts[0].rel.equals(new THREE.Matrix4())) o = new THREE.Mesh(parts[0].geometry);
  else { o = new THREE.Group(); for (const p of parts) { const m = new THREE.Mesh(p.geometry); p.rel.decompose(m.position, m.quaternion, m.scale); o.add(m); } }
  world.decompose(o.position, o.quaternion, o.scale); return o;
}

/* ------------------------------ The simulation ------------------------------ */
export class RigidSim {
  constructor(vp) { this.vp = vp; this.key = null; this.phys = null; this.frames = []; this.units = []; this.unitOf = new Map(); this.ms = 0; this.broken = 0; }
  /** Settings and objects as they are now: start again when anything that matters changed. */
  prepare(env) {
    const { doc, byId } = env; const st = animSettings(doc), sim = simOf(doc);
    const solids = doc.objects.filter((r) => r.rigid && canBeRigid(r) && r.visible !== false && (rigidOf(r).role === 'active' || rigidOf(r).role === 'passive'));
    const ids = new Set(solids.map((r) => r.id));
    const kids = new Map(); for (const r of doc.objects) if (r.parent) (kids.get(r.parent) || kids.set(r.parent, []).get(r.parent)).push(r.id);
    const below = (id, out = []) => { for (const k of kids.get(id) || []) { if (!ids.has(k)) { out.push(k); below(k, out); } } return out; };
    const breakers = doc.objects.filter((r) => r.breakable && r.visible !== false && (kids.get(r.id) || []).some((k) => ids.has(k)));
    const key = JSON.stringify([sim, st.fps, solids.map((r) => [r.id, r.parent, r.rigid, chainSig(byId, r.id), this.vp.sigs.get(r.id), below(r.id).map((k) => [k, this.vp.sigs.get(k), byId.get(k)?.position, byId.get(k)?.rotation, byId.get(k)?.scale, byId.get(k)?.visible])]),
      breakers.map((r) => [r.id, r.breakable, chainSig(byId, r.id)])]);
    this.env = { doc, byId, st, sim, solids, breakers, ids, pieceIds: new Map(breakers.map((g) => [g.id, solids.filter((r) => r.parent === g.id).map((r) => r.id)])) };
    if (key !== this.key) { this.reset(); this.key = key; }
    return this;
  }
  reset() { this.phys = null; this.frames = []; this.units = []; this.unitOf = new Map(); this.built = false; this.broken = 0; this.error = null; }
  get fps() { return this.env.st.fps; }
  /** Does the simulation move this object (building it first if it has not been yet)? */
  has(id) { if (!this.built && this.env?.solids.length) this.build(); return this.unitOf.has(id); }
  /** How many objects it moves. */
  get count() { if (!this.built && this.env?.solids.length) this.build(); return this.unitOf.size; }
  /** Builds the physics world as it is at the start. */
  build() {
    const { byId, sim, solids, breakers, ids } = this.env; const vp = this.vp; const R = globalThis.RAPIER;
    const phys = new Physics({ gravity: -Math.max(0, +sim.gravity || 0) }); phys.world.numSolverIterations = 10;
    const scene = new THREE.Scene(); this.phys = phys; this.scene = scene; this.units = []; this.unitOf = new Map(); this.kin = []; this.waiting = []; this.compounds = []; this.byCol = new Map();
    const t0 = sim.start; const groupOf = new Map();
    for (const g of breakers) { const b = breakOf(g); if (b.hold === 'none') continue; for (const r of solids) if (r.parent === g.id && rigidOf(r).role === 'active') groupOf.set(r.id, g); }
    const unit = (u) => { u.i = this.units.length; this.units.push(u); this.unitOf.set(u.id, u); return u; };
    // Plain bodies.
    for (const r of solids) {
      if (groupOf.has(r.id)) continue;
      const o = vp.objects.get(r.id); if (!o) continue; const s = rigidOf(r);
      const parts = meshesOf(o, ids, byId, t0); if (!parts.length) continue;
      const W = worldAt(byId, r.id, t0, new THREE.Matrix4()); const proxy = standIn(parts, W, true); scene.add(proxy);
      const active = s.role === 'active'; const keyed = hasKeys(byId, r.id);
      const later = active && s.startAt != null && +s.startAt > t0 + 1e-6;
      const opts = { type: active ? 'dynamic' : keyed ? 'kinematic' : 'static', shape: s.shape || 'auto', mass: Math.max(0.01, +s.mass || 1), restitution: Math.max(0, Math.min(1, +s.bounce || 0)), friction: Math.max(0, +s.friction || 0), damping: Math.max(0, +s.damping || 0), ccd: active ? true : null };
      const b = r.piece && active ? this.hullBody(proxy, opts) : phys.add(proxy, opts);
      if (later) { phys.setType(b, 'kinematic'); this.kin.push({ b, id: r.id, until: +s.startAt, proxy }); }
      else if (!active && keyed) this.kin.push({ b, id: r.id, until: Infinity, proxy });
      if (active) {
        const u = unit({ id: r.id, b, proxy, scale: new THREE.Vector3(), from: later ? +s.startAt : t0 }); W.decompose(_p, _q, u.scale);
        if (!later) { b.velocity.fromArray(s.velocity || [0, 0, 0]); b.angularVelocity.fromArray((s.spin || [0, 0, 0]).map((d) => (d * Math.PI) / 180)); if (s.sleep) this.waiting.push(b); }
        else u.push = { velocity: s.velocity, spin: s.spin };
      }
    }
    // Broken objects that hold together: one body made of every piece, which lets pieces go when hit hard enough or at a set time.
    // The pieces' shapes are exact here (shapes on one body never collide with each other), so it rests on what holds it.
    for (const g of breakers) {
      const bs = breakOf(g); if (bs.hold === 'none') continue;
      const pieces = solids.filter((r) => groupOf.get(r.id) === g); if (!pieces.length) continue;
      const GW = worldAt(byId, g.id, t0, new THREE.Matrix4()); const proxy = new THREE.Group(); GW.decompose(proxy.position, proxy.quaternion, proxy.scale); scene.add(proxy);
      const gScale = proxy.scale.clone(); const ginv = GW.clone().invert();
      const list = []; let mass = 0;
      for (const r of pieces) {
        const o = vp.objects.get(r.id); if (!o) continue; const parts = meshesOf(o, ids, byId, t0); if (!parts.length) continue;
        const W = worldAt(byId, r.id, t0, new THREE.Matrix4()); const rel = ginv.clone().multiply(W); // the piece in the group's space
        const s = rigidOf(r); const m = Math.max(0.001, +s.mass || 1); mass += m;
        const offP = new THREE.Vector3().setFromMatrixPosition(rel).multiply(gScale);
        const pts = []; for (const p of parts) { const pos = p.geometry.attributes.position; const step = Math.max(1, Math.ceil(pos.count / 600)); for (let i = 0; i < pos.count; i += step) { _v.fromBufferAttribute(pos, i).applyMatrix4(p.rel).applyMatrix4(rel).multiply(gScale); pts.push(_v.x, _v.y, _v.z); } }
        const ws = new THREE.Vector3(); W.decompose(_p, _q, ws); const offQ = new THREE.Quaternion(); rel.decompose(_p, offQ, _s);
        list.push({ r, s, parts, pts: new Float32Array(pts), mass: m, offP, offQ, scale: ws, col: null });
      }
      if (!list.length) continue;
      const b = phys.add(proxy, { type: 'dynamic', shape: 'box', mass, restitution: rigidOf(list[0].r).bounce, friction: rigidOf(list[0].r).friction, damping: rigidOf(list[0].r).damping, ccd: true });
      for (const c of b.colliders) { phys.byCollider.delete(c.handle); phys.world.removeCollider(c, false); } b.colliders = [];
      const comp = { g, bs, b, proxy, list, mass, size: new THREE.Box3().setFromObject(proxy).getSize(new THREE.Vector3()).length() || 1, threshold: Math.max(0.01, +bs.strength || 0) * mass * Math.max(0.1, +sim.gravity || 9.81), done: false };
      for (const p of list) {
        const d = R.ColliderDesc.convexHull(p.pts); if (!d) continue;
        d.setFriction(rigidOf(p.r).friction).setRestitution(rigidOf(p.r).bounce).setRestitutionCombineRule(R.CoefficientCombineRule.Max).setMass(p.mass);
        d.setActiveEvents(R.ActiveEvents.COLLISION_EVENTS | (bs.hold === 'hit' ? R.ActiveEvents.CONTACT_FORCE_EVENTS : 0)); if (bs.hold === 'hit') d.setContactForceEventThreshold(comp.threshold);
        p.col = phys.world.createCollider(d, b.rb); b.colliders.push(p.col); phys.byCollider.set(p.col.handle, b); this.byCol.set(p.col.handle, { comp, p });
        p.unit = unit({ id: p.r.id, comp, p, scale: p.scale, from: t0 });
      }
      const s0 = rigidOf(list[0].r);
      if (bs.anchored) phys.setType(b, 'static'); // a wall stays standing: only the pieces that break off move
      else { b.velocity.fromArray(s0.velocity || [0, 0, 0]); b.angularVelocity.fromArray((s0.spin || [0, 0, 0]).map((d) => (d * Math.PI) / 180)); if (s0.sleep) this.waiting.push(b); }
      this.compounds.push(comp);
    }
    this.frames = []; this.record(); this.built = true; this.t = t0;
    for (const b of this.waiting) b.rb?.sleep();
  }
  /** Where every moving thing is now, as one frame. */
  record() {
    const f = new Float32Array(this.units.length * 7);
    for (const u of this.units) {
      let p, q;
      if (u.b) { p = u.proxy.position; q = u.proxy.quaternion; }
      else if (u.free) { p = u.free.obj.position; q = u.free.obj.quaternion; }
      else { const c = u.comp.proxy; _p.copy(u.p.offP).applyQuaternion(c.quaternion).add(c.position); _q.copy(c.quaternion).multiply(u.p.offQ); p = _p; q = _q; }
      f.set([p.x, p.y, p.z, q.x, q.y, q.z, q.w], u.i * 7);
    }
    this.frames.push(f);
  }
  /** One small step, ending at time t. */
  step(t, h) {
    const { byId } = this.env; const phys = this.phys;
    for (const k of this.kin) {
      if (t > k.until + 1e-9) { // its keys end here: it flies on with the speed they gave it
        worldAt(byId, k.id, k.until, _m); worldAt(byId, k.id, k.until - h, _m2); _m.decompose(_p, _q, _s); _m2.decompose(_v, _q2, _s);
        const vel = _p.clone().sub(_v).divideScalar(h); _q2.invert().premultiply(_q); if (_q2.w < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w); const half = Math.acos(Math.min(1, _q2.w)), sn = Math.sin(half);
        const w = sn > 1e-8 ? new THREE.Vector3(_q2.x, _q2.y, _q2.z).multiplyScalar((2 * half) / sn / h) : new THREE.Vector3();
        phys.setType(k.b, 'dynamic'); const u = this.unitOf.get(k.id);
        k.b.velocity.copy(vel).add(_v.fromArray(u?.push?.velocity || [0, 0, 0])); k.b.angularVelocity.copy(w).add(_v.fromArray((u?.push?.spin || [0, 0, 0]).map((d) => (d * Math.PI) / 180)));
        k.until = -Infinity; k.done = true; continue;
      }
      if (k.done) continue;
      worldAt(byId, k.id, t, _m); _m.decompose(k.proxy.position, k.proxy.quaternion, k.proxy.scale);
    }
    this.kin = this.kin.filter((k) => !k.done);
    for (const c of this.compounds) if (!c.done && c.bs.hold === 'time' && t >= +c.bs.at - 1e-9) this.release(c, c.list.filter((p) => p.col), null, false);
    const breakable = this.compounds.some((c) => !c.done && c.bs.hold === 'hit');
    if (breakable) for (const b of phys.bodies) if (b.type === 'dynamic') (b._wPre ||= new THREE.Vector3()).copy(b.angularVelocity); // (the engine keeps the speed itself)
    phys.step(h);
    if (!breakable) return;
    // Hits hard enough to break: let go of the pieces near where it was hit.
    const hits = new Map();
    phys.queue.drainContactForceEvents((ev) => {
      const h1 = ev.collider1(), h2 = ev.collider2(), f = ev.totalForceMagnitude();
      for (const [hnd, other] of [[h1, h2], [h2, h1]]) { const e = this.byCol.get(hnd); if (!e || !e.p.col) continue; const prev = hits.get(e.comp); if (!prev || prev.f < f) hits.set(e.comp, { p: e.p, f, other }); }
    });
    const comps = new Set(this.compounds.map((c) => c.b));
    for (const [comp, hit] of hits) {
      if (comp.done) continue; const live = comp.list.filter((p) => p.col); const c = comp.proxy;
      const at = (p) => _v.copy(p.offP).applyQuaternion(c.quaternion).add(c.position).clone();
      const center = at(hit.p); const reach = Math.max(1e-3, +comp.bs.reach || 0) * comp.size * Math.min(2, Math.sqrt(hit.f / comp.threshold)); // harder hits break off more, up to twice as far
      // The hit went into the whole object during this step. What broke off should have taken it instead: the pieces start
      // with the speed the object had before the hit, and so does the rest of it; what hit it keeps its speed and carries on
      // into the loose pieces (each later step breaks off more while it still hits hard enough).
      this.release(comp, live.filter((p) => p === hit.p || at(p).distanceTo(center) <= reach), center, true);
      if (!comp.done && comp.b.type === 'dynamic') undoHit(comp.b);
      const ob = phys.byCollider.get(hit.other); if (ob?.rb && ob.type === 'dynamic' && !comps.has(ob)) undoHit(ob);
    }
  }
  /** A falling body wrapped in a slightly smaller hull than its shape (pieces of a broken object touch their neighbours without pushing them). */
  hullBody(proxy, opts) {
    const phys = this.phys, R = globalThis.RAPIER; const b = phys.add(proxy, { ...opts, shape: 'box' });
    proxy.updateMatrixWorld(true); const inv = proxy.matrixWorld.clone().invert(); const sc = proxy.scale; const pts = []; const c = new THREE.Vector3(); let n = 0;
    proxy.traverse((m) => { if (!m.isMesh) return; const rel = m === proxy ? new THREE.Matrix4() : inv.clone().multiply(m.matrixWorld); const pos = m.geometry.attributes.position; const step = Math.max(1, Math.ceil(pos.count / 1500)); for (let i = 0; i < pos.count; i += step) { _v.fromBufferAttribute(pos, i).applyMatrix4(rel).multiply(sc); pts.push(_v.x, _v.y, _v.z); c.add(_v); n++; } });
    if (n < 4) return b; c.divideScalar(n); for (let i = 0; i < pts.length; i += 3) { pts[i] = c.x + (pts[i] - c.x) * SHRINK; pts[i + 1] = c.y + (pts[i + 1] - c.y) * SHRINK; pts[i + 2] = c.z + (pts[i + 2] - c.z) * SHRINK; }
    const d = R.ColliderDesc.convexHull(new Float32Array(pts)); if (!d) return b;
    for (const col of b.colliders) { phys.byCollider.delete(col.handle); phys.world.removeCollider(col, false); }
    d.setFriction(b.friction).setRestitution(b.restitution).setRestitutionCombineRule(R.CoefficientCombineRule.Max).setMass(b.mass).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    const col = phys.world.createCollider(d, b.rb); b.colliders = [col]; phys.byCollider.set(col.handle, b); b.kind = 'hull'; return b;
  }
  /** Pieces leave the group as bodies of their own, moving as the group moved at that point (plus any blast). */
  release(comp, pieces, center, before) {
    const phys = this.phys, b = comp.b; if (!pieces.length || !b.rb) return;
    const dyn = b.type === 'dynamic'; const lin = !dyn ? { x: 0, y: 0, z: 0 } : before && b._vPre ? b._vPre : b.rb.linvel(); const ang = !dyn ? { x: 0, y: 0, z: 0 } : before && b._wPre ? b._wPre : b.rb.angvel();
    const com = b.rb.worldCom(); const c = comp.proxy;
    const mid = center || new THREE.Vector3(com.x, com.y, com.z);
    for (const p of pieces) {
      phys.byCollider.delete(p.col.handle); this.byCol.delete(p.col.handle); phys.world.removeCollider(p.col, true); b.colliders = b.colliders.filter((x) => x !== p.col); p.col = null;
      const pos = p.offP.clone().applyQuaternion(c.quaternion).add(c.position); const quat = c.quaternion.clone().multiply(p.offQ);
      const W = new THREE.Matrix4().compose(pos, quat, p.scale); const proxy = standIn(p.parts, W, true); this.scene.add(proxy);
      const nb = this.hullBody(proxy, { type: 'dynamic', mass: p.mass, restitution: rigidOf(p.r).bounce, friction: rigidOf(p.r).friction, damping: rigidOf(p.r).damping, ccd: true });
      const r = new THREE.Vector3(pos.x - com.x, pos.y - com.y, pos.z - com.z); const w = new THREE.Vector3(ang.x, ang.y, ang.z);
      nb.velocity.set(lin.x, lin.y, lin.z).add(w.clone().cross(r)); nb.angularVelocity.copy(w);
      const blast = +comp.bs.blast || 0; if (blast) { const d = pos.clone().sub(mid); if (d.lengthSq() < 1e-8) d.set(0, 1, 0); nb.velocity.addScaledVector(d.normalize(), blast); }
      p.unit.free = { obj: proxy, b: nb }; this.broken++; if (comp.brokeAt == null) comp.brokeAt = this.frames.length; // the frame being worked out
    }
    if (!b.colliders.length) { phys.remove(b); comp.done = true; }
    else b.rb.wakeUp();
  }
  /** Works out frames up to `n` (counted from the start). */
  stepTo(n) {
    if (!this.built) this.build();
    const fps = this.fps, sim = this.env.sim; const k = Math.max(1, Math.ceil((+sim.steps || 120) / fps)); const h = 1 / (fps * k);
    n = Math.min(n, MAX_FRAMES); const t0 = performance.now();
    while (this.frames.length <= n) {
      const f = this.frames.length - 1;
      for (let j = 1; j <= k; j++) this.step(sim.start + (f + j / k) / fps, h);
      this.record();
    }
    this.ms += performance.now() - t0;
  }
  /** Puts the moving objects where the simulation has them at time t, and shows broken objects whole until they break. */
  apply(t) {
    if (!this.env || !this.env.solids.length) return;
    this.applyUnits(t); this.showWhole(t);
  }
  applyUnits(t) {
    const start = this.env.sim.start; if (t < start - 1e-9) return;
    const end = Math.max(start, this.env.st.length); const tt = Math.min(t, end + 1 / this.fps);
    const x = (tt - start) * this.fps; const f0 = Math.floor(x + 1e-6), a = Math.max(0, x - f0);
    this.stepTo(f0 + (a > 1e-6 ? 1 : 0));
    const A = this.frames[Math.min(f0, this.frames.length - 1)], B = this.frames[Math.min(f0 + 1, this.frames.length - 1)];
    const vp = this.vp;
    for (const u of this.units) {
      if (t < u.from - 1e-9) continue; // still following its keys
      const o = vp.objects.get(u.id); if (!o || (o === vp.gizmo?.object && vp.gizmo.dragging)) continue;
      const i = u.i * 7;
      _p.set(A[i], A[i + 1], A[i + 2]); _q.set(A[i + 3], A[i + 4], A[i + 5], A[i + 6]);
      if (a > 1e-6 && B !== A) { _p.lerp(_v.set(B[i], B[i + 1], B[i + 2]), a); _q.slerp(_q2.set(B[i + 3], B[i + 4], B[i + 5], B[i + 6]), a); }
      _m.compose(_p, _q, u.scale);
      if (o.parent) { o.parent.updateWorldMatrix(true, false); _m.premultiply(_m2.copy(o.parent.matrixWorld).invert()); }
      _m.decompose(o.position, o.quaternion, o.scale);
    }
  }
  /**
   * Until a broken object first lets go of a piece, it shows as the object itself (exactly as it was made, no seams
   * between pieces), moving the way its pieces move. Baked pieces keep this through the time stored when they were baked.
   */
  showWhole(t) {
    const { byId, breakers, sim, pieceIds } = this.env; if (!breakers.length) return;
    if (!this.built) this.build();
    const vp = this.vp, start = sim.start, x = (t - start) * this.fps;
    for (const g of breakers) {
      const from = g.breakable?.from; const orig = from && vp.objects.get(from); const ids = pieceIds.get(g.id) || [];
      if (!orig?.isMesh || !byId.has(from) || !ids.length) continue;
      const comp = this.compounds.find((c) => c.g === g); let until = null; // in frames: whole while x <= until
      if (comp && comp.list.length === ids.length) until = comp.brokeAt == null ? Infinity : comp.brokeAt - 1;
      else if (ids.every((id) => rigidOf(byId.get(id))?.baked) && Number.isFinite(+g.breakable.wholeUntil)) until = (+g.breakable.wholeUntil - start) * this.fps;
      const whole = until != null && x <= until + 1e-6;
      for (const id of ids) { const o = vp.objects.get(id); if (o) o.visible = !whole && byId.get(id).visible !== false; }
      if (!whole) { orig.visible = byId.get(from).visible !== false; delete orig.userData.pickAs; continue; }
      // where the pieces say the object is: a piece now, less where it was at the start, then the object at the start
      const po = vp.objects.get(ids[0]); if (!po) continue; po.updateWorldMatrix(true, false);
      const C = po.matrixWorld.clone().multiply(worldAt(byId, ids[0], start, _m2).invert()).multiply(worldAt(byId, g.id, start, new THREE.Matrix4()));
      if (orig.parent) { orig.parent.updateWorldMatrix(true, false); C.premultiply(_m2.copy(orig.parent.matrixWorld).invert()); }
      C.decompose(orig.position, orig.quaternion, orig.scale); orig.visible = true; orig.userData.pickAs = g.id; // a click on it selects the pieces
    }
  }
  /** When a broken object first lets go of a piece (seconds), for baking; null when it is not one body of all its pieces. */
  wholeUntil(gid) {
    if (!this.built) this.build(); const c = this.compounds.find((x) => x.g.id === gid); const n = this.env.pieceIds.get(gid)?.length || 0;
    if (!c || c.list.length !== n) return null;
    this.stepTo(Math.max(0, Math.round((this.env.st.length - this.env.sim.start) * this.fps)));
    return c.brokeAt == null ? this.env.st.length : this.env.sim.start + (c.brokeAt - 1) / this.fps;
  }
  /** Where a moving object is at time t, in the world (for baking to keys). */
  worldPose(id, t) {
    const u = this.unitOf.get(id); if (!u) return null; const start = this.env.sim.start; if (t < u.from - 1e-9) return null;
    const x = Math.max(0, (t - start) * this.fps); const f0 = Math.floor(x + 1e-6), a = x - f0; this.stepTo(f0 + 1);
    const A = this.frames[f0], B = this.frames[f0 + 1] || A; const i = u.i * 7;
    const p = new THREE.Vector3(A[i], A[i + 1], A[i + 2]).lerp(new THREE.Vector3(B[i], B[i + 1], B[i + 2]), a); const q = new THREE.Quaternion(A[i + 3], A[i + 4], A[i + 5], A[i + 6]).slerp(new THREE.Quaternion(B[i + 3], B[i + 4], B[i + 5], B[i + 6]), a);
    return new THREE.Matrix4().compose(p, q, u.scale);
  }
  info() { return { bodies: this.phys?.bodies.length || 0, moving: this.units.length, frames: this.frames.length, upTo: this.env ? this.env.sim.start + Math.max(0, this.frames.length - 1) / this.fps : 0, ms: Math.round(this.ms), broken: this.broken }; }
}

/**
 * Called by the viewport after it builds the scene (film only). Loads the engine when a scene first needs it,
 * then shows the objects where the simulation has them at the current time.
 */
export function syncRigid(vp) {
  for (const o of vp.objects.values()) if (o.userData.pickAs) delete o.userData.pickAs; // set again below while it applies
  const doc = vp.doc; if (!vp.opts.film || !doc) { vp.rigid = null; return; }
  const any = doc.objects.some((r) => r.rigid && canBeRigid(r) && r.visible !== false);
  if (!any) { vp.rigid = null; return; }
  if (!physicsLoaded()) {
    vp.rigidState = 'loading';
    vp.rigidLoading ||= loadRigidPhysics().then(() => { vp.rigidState = 'ready'; vp.rigidLoading = null; if (vp.doc) { syncRigid(vp); vp.poseAll(vp.time || 0, vp.playing); vp.request(); vp.opts.onRigid?.(); } })
      .catch((e) => { vp.rigidState = 'error'; vp.rigidError = e.message; vp.rigidLoading = null; console.error(e); vp.opts.onRigid?.(); });
    return;
  }
  vp.rigidState = 'ready';
  const byId = new Map(doc.objects.map((r) => [r.id, r])); vp.content.updateMatrixWorld(true);
  try { (vp.rigid ||= new RigidSim(vp)).prepare({ doc, byId }); vp.rigid.apply(vp.time || 0); }
  catch (e) { console.error('Rigid bodies', e); if (vp.rigid) vp.rigid.error = e.message; }
}
/** Resolves once the physics engine is ready (renders wait for it, so falling objects are never left hanging in a picture). */
export async function rigidReady(vp) { if (vp.rigidLoading) { try { await vp.rigidLoading; } catch { /* reported */ } } }

/**
 * Dragging an object the simulation moves, after it started: the drag nudges where it starts by as much as it moved it here
 * (so a ball that came to rest can be pushed a little to the left). Returns a function from the dragged pose to the record's, or null.
 */
export function rigidDrag(vp, rec) {
  const sim = vp.rigid, u = sim?.unitOf?.get(rec.id); const o = vp.objects.get(rec.id);
  if (!u || !o || !sim.env || (vp.time || 0) < u.from + 1e-6 || hasKeys(sim.env.byId, rec.id)) return null;
  const D = Math.PI / 180; const p0 = o.position.clone(), q0 = o.quaternion.clone(), s0 = o.scale.clone();
  const sp = new THREE.Vector3().fromArray(rec.position || [0, 0, 0]), sq = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rec.rotation || [0, 0, 0]).map((x) => x * D))), ss = new THREE.Vector3().fromArray(rec.scale || [1, 1, 1]);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  return (pose) => {
    const p = new THREE.Vector3().fromArray(pose.position), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...pose.rotation.map((x) => x * D))), s = new THREE.Vector3().fromArray(pose.scale);
    const np = sp.clone().add(p.sub(p0)); const nq = q.multiply(q0.clone().invert()).multiply(sq); const e = new THREE.Euler().setFromQuaternion(nq);
    const ns = ss.clone().multiply(s.divide(s0));
    return { position: np.toArray().map(r3), rotation: [e.x, e.y, e.z].map((x) => r3(x / D)), scale: ns.toArray().map(r3) };
  };
}
