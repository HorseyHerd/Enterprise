// Enterprise Engine physics: gravity, collisions between boxes (oriented), spheres, capsules and terrain,
// bounciness, friction, moving platforms, triggers, collision events and raycasts.
// Bodies move without tumbling (no angular dynamics), which keeps games stable and predictable.
import * as THREE from 'three';

const V = () => new THREE.Vector3();
const SLOP = 0.002, PERCENT = 0.85;

export class Body {
  constructor(obj, o = {}) {
    this.obj = obj; this.type = o.type || 'static'; this.shape = o.shape || 'auto';
    this.mass = Math.max(0.01, +o.mass || 1); this.restitution = o.restitution ?? 0.05; this.friction = o.friction ?? 0.6;
    this.trigger = !!o.trigger; this.gravityScale = o.gravityScale ?? 1; this.damping = o.damping ?? 0.05;
    this.velocity = V(); this.onGround = false; this.ground = null; this.groundNormal = new THREE.Vector3(0, 1, 0); this.enabled = true;
    this.local = { center: V(), half: new THREE.Vector3(0.5, 0.5, 0.5), radius: 0.5, halfLen: 0, hf: null };
    this.w = { center: V(), axes: [V(), V(), V()], half: V(), r: 0, a: V(), b: V(), min: V(), max: V(), inv: new THREE.Matrix4(), sy: 1 };
    this.lastPos = V(); this.kVel = V(); this.id = ++Body.count; this.userData = {};
  }
  get invMass() { return this.type === 'dynamic' && this.enabled ? 1 / this.mass : 0; }
}
Body.count = 0;

/** Measure an object's collision shape in its local space. shape: auto | box | sphere | capsule | terrain */
export function measureShape(body) {
  const obj = body.obj; obj.updateMatrixWorld(true);
  const box = new THREE.Box3(); const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert(); const tmp = new THREE.Box3(); const m = new THREE.Matrix4();
  obj.traverse((x) => { if (x.isMesh && x.geometry && !x.userData.helper) { if (!x.geometry.boundingBox) x.geometry.computeBoundingBox(); tmp.copy(x.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, x.matrixWorld)); box.union(tmp); } });
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
  const g = obj.isMesh ? obj.geometry : null; let kind = body.shape;
  if (kind === 'auto' || !kind) kind = g?.userData?.heightfield ? 'terrain' : g?.type === 'SphereGeometry' || g?.type === 'IcosahedronGeometry' ? 'sphere' : g?.type === 'CapsuleGeometry' ? 'capsule' : 'box';
  if (kind === 'terrain' && !g?.userData?.heightfield) kind = 'box';
  const size = box.getSize(V()); const L = body.local;
  box.getCenter(L.center); L.half.copy(size).multiplyScalar(0.5);
  L.radius = kind === 'sphere' ? Math.max(size.x, size.y, size.z) / 2 : Math.max(size.x, size.z) / 2;
  L.halfLen = kind === 'capsule' ? Math.max(0, size.y / 2 - L.radius) : 0; L.hf = kind === 'terrain' ? g.userData.heightfield : null;
  body.shape = kind; return body;
}

function updateWorld(b) {
  const o = b.obj; o.updateMatrixWorld(); const m = o.matrixWorld; const e = m.elements; const w = b.w; const L = b.local;
  const sx = Math.hypot(e[0], e[1], e[2]) || 1, sy = Math.hypot(e[4], e[5], e[6]) || 1, sz = Math.hypot(e[8], e[9], e[10]) || 1;
  w.center.copy(L.center).applyMatrix4(m); w.sy = sy;
  w.axes[0].set(e[0] / sx, e[1] / sx, e[2] / sx); w.axes[1].set(e[4] / sy, e[5] / sy, e[6] / sy); w.axes[2].set(e[8] / sz, e[9] / sz, e[10] / sz);
  if (b.shape === 'sphere') { w.r = L.radius * Math.max(sx, sy, sz); w.min.copy(w.center).subScalar(w.r); w.max.copy(w.center).addScalar(w.r); }
  else if (b.shape === 'capsule') {
    w.r = L.radius * Math.max(sx, sz); const hl = L.halfLen * sy;
    w.a.copy(w.axes[1]).multiplyScalar(-hl).add(w.center); w.b.copy(w.axes[1]).multiplyScalar(hl).add(w.center);
    w.min.copy(w.a).min(w.b).subScalar(w.r); w.max.copy(w.a).max(w.b).addScalar(w.r);
  } else {
    w.half.set(L.half.x * sx, L.half.y * sy, L.half.z * sz);
    for (let k = 0; k < 3; k++) { const ext = Math.abs(w.axes[0].getComponent(k)) * w.half.x + Math.abs(w.axes[1].getComponent(k)) * w.half.y + Math.abs(w.axes[2].getComponent(k)) * w.half.z; w.min.setComponent(k, w.center.getComponent(k) - ext); w.max.setComponent(k, w.center.getComponent(k) + ext); }
    if (b.shape === 'terrain') w.inv.copy(m).invert();
  }
}

/* ---------------- Narrow phase. Each returns { n (pointing from B to A), d (depth) } or null ---------------- */
const _d = V(), _q = V(), _t = V(), _p = V();
function closestOnBox(p, w, out) {
  _d.subVectors(p, w.center); out.copy(w.center);
  for (let i = 0; i < 3; i++) { const h = w.half.getComponent(i); let dist = _d.dot(w.axes[i]); dist = dist > h ? h : dist < -h ? -h : dist; out.addScaledVector(w.axes[i], dist); }
  return out;
}
function sphereBox(c, r, w) {
  closestOnBox(c, w, _q); const diff = V().subVectors(c, _q); const dist = diff.length();
  if (dist > r) return null;
  if (dist > 1e-6) return { n: diff.multiplyScalar(1 / dist), d: r - dist };
  // Center inside the box: push out through the nearest face.
  _d.subVectors(c, w.center); let best = Infinity, n = null;
  for (let i = 0; i < 3; i++) { const p = _d.dot(w.axes[i]); const pen = w.half.getComponent(i) - Math.abs(p); if (pen < best) { best = pen; n = w.axes[i].clone().multiplyScalar(p < 0 ? -1 : 1); } }
  return { n, d: best + r };
}
function sphereSphere(c1, r1, c2, r2) {
  const diff = V().subVectors(c1, c2); const dist = diff.length(); if (dist >= r1 + r2) return null;
  return { n: dist > 1e-6 ? diff.multiplyScalar(1 / dist) : new THREE.Vector3(0, 1, 0), d: r1 + r2 - dist };
}
function closestOnSegment(a, b, p, out) { const ab = _t.subVectors(b, a); const L = ab.lengthSq(); const t = L < 1e-12 ? 0 : Math.max(0, Math.min(1, _p.subVectors(p, a).dot(ab) / L)); return out.copy(a).addScaledVector(ab, t); }
function capsulePointNear(w, target, out) { return closestOnSegment(w.a, w.b, target, out); }
function capsuleBox(wc, wb) {
  const pt = V().addVectors(wc.a, wc.b).multiplyScalar(0.5); const q = V();
  for (let k = 0; k < 4; k++) { closestOnBox(pt, wb, q); capsulePointNear(wc, q, pt); }
  return sphereBox(pt, wc.r, wb);
}
function segSeg(p1, q1, p2, q2) {
  const d1 = V().subVectors(q1, p1), d2 = V().subVectors(q2, p2), r = V().subVectors(p1, p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r); let s = 0, t = 0;
  if (a <= 1e-9 && e <= 1e-9) return [p1.clone(), p2.clone()];
  if (a <= 1e-9) t = Math.max(0, Math.min(1, f / e));
  else { const c = d1.dot(r); if (e <= 1e-9) s = Math.max(0, Math.min(1, -c / a)); else { const bb = d1.dot(d2), den = a * e - bb * bb; s = den !== 0 ? Math.max(0, Math.min(1, (bb * f - c * e) / den)) : 0; t = (bb * s + f) / e; if (t < 0) { t = 0; s = Math.max(0, Math.min(1, -c / a)); } else if (t > 1) { t = 1; s = Math.max(0, Math.min(1, (bb - c) / a)); } } }
  return [p1.clone().addScaledVector(d1, s), p2.clone().addScaledVector(d2, t)];
}
function boxBox(A, B) {
  const T = V().subVectors(A.center, B.center); let best = Infinity, bestAxis = null;
  const test = (L, bias) => {
    const len = L.length(); if (len < 1e-6) return true; L.multiplyScalar(1 / len);
    const ra = A.half.x * Math.abs(A.axes[0].dot(L)) + A.half.y * Math.abs(A.axes[1].dot(L)) + A.half.z * Math.abs(A.axes[2].dot(L));
    const rb = B.half.x * Math.abs(B.axes[0].dot(L)) + B.half.y * Math.abs(B.axes[1].dot(L)) + B.half.z * Math.abs(B.axes[2].dot(L));
    const dist = T.dot(L); const overlap = ra + rb - Math.abs(dist); if (overlap < 0) return false;
    if (overlap * bias < best) { best = overlap * bias; bestAxis = L.clone().multiplyScalar(dist < 0 ? -1 : 1); bestAxis.overlap = overlap; }
    return true;
  };
  for (let i = 0; i < 3; i++) if (!test(A.axes[i].clone(), 1)) return null;
  for (let i = 0; i < 3; i++) if (!test(B.axes[i].clone(), 1)) return null;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (!test(V().crossVectors(A.axes[i], B.axes[j]), 1.15)) return null;
  return bestAxis ? { n: bestAxis, d: bestAxis.overlap } : null;
}
// Height of a terrain body under a world point (x, z), with a normal. Returns null outside the terrain.
function terrainAt(tb, x, z) {
  const w = tb.w; const hf = tb.local.hf; const p = V().set(x, 0, z).applyMatrix4(w.inv);
  const gx = (p.x / hf.size + 0.5) * hf.seg, gz = (p.z / hf.size + 0.5) * hf.seg; if (gx < 0 || gz < 0 || gx > hf.seg || gz > hf.seg) return null;
  const N = hf.seg + 1; const H = (i, j) => hf.data[Math.min(hf.seg, Math.max(0, j)) * N + Math.min(hf.seg, Math.max(0, i))];
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const h = (H(i, j) * (1 - fx) + H(i + 1, j) * fx) * (1 - fz) + (H(i, j + 1) * (1 - fx) + H(i + 1, j + 1) * fx) * fz;
  const cell = hf.size / hf.seg; const dhdx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell), dhdz = (H(i, j + 1) - H(i, j - 1)) / (2 * cell);
  const world = V().set(p.x, h, p.z).applyMatrix4(tb.obj.matrixWorld); const n = new THREE.Vector3(-dhdx * w.sy, 1, -dhdz * w.sy).normalize();
  return { y: world.y, n };
}
function vsTerrain(A, T) {
  const w = A.w; let bottom, cx = w.center.x, cz = w.center.z;
  if (A.shape === 'sphere') bottom = w.center.y - w.r;
  else if (A.shape === 'capsule') { const low = w.a.y < w.b.y ? w.a : w.b; bottom = low.y - w.r; cx = low.x; cz = low.z; }
  else bottom = w.min.y;
  const g = terrainAt(T, cx, cz); if (!g || bottom >= g.y) return null;
  return { n: g.n, d: (g.y - bottom) * g.n.y };
}
function collide(A, B) {
  const a = A.w, b = B.w, sa = A.shape, sb = B.shape;
  if (sb === 'terrain') return sa === 'terrain' ? null : vsTerrain(A, B);
  if (sa === 'terrain') { const c = vsTerrain(B, A); if (c) c.n.negate(); return c; }
  if (sa === 'sphere' && sb === 'sphere') return sphereSphere(a.center, a.r, b.center, b.r);
  if (sa === 'sphere' && sb === 'box') return sphereBox(a.center, a.r, b);
  if (sa === 'box' && sb === 'sphere') { const c = sphereBox(b.center, b.r, a); if (c) c.n.negate(); return c; }
  if (sa === 'capsule' && sb === 'box') return capsuleBox(a, b);
  if (sa === 'box' && sb === 'capsule') { const c = capsuleBox(b, a); if (c) c.n.negate(); return c; }
  if (sa === 'capsule' && sb === 'sphere') { const p = capsulePointNear(a, b.center, V()); return sphereSphere(p, a.r, b.center, b.r); }
  if (sa === 'sphere' && sb === 'capsule') { const p = capsulePointNear(b, a.center, V()); return sphereSphere(a.center, a.r, p, b.r); }
  if (sa === 'capsule' && sb === 'capsule') { const [p, q] = segSeg(a.a, a.b, b.a, b.b); return sphereSphere(p, a.r, q, b.r); }
  return boxBox(a, b);
}

/* ---------------- World ---------------- */
export class Physics {
  constructor({ gravity = -9.81 } = {}) {
    this.bodies = []; this.gravity = new THREE.Vector3(0, gravity, 0);
    this.pairs = new Map(); // key -> {a, b, trigger} from the last step
    this.onCollision = null; this.onTrigger = null; this.onTriggerExit = null;
  }
  add(obj, opts) { const b = measureShape(new Body(obj, opts)); updateWorld(b); b.lastPos.copy(obj.position); this.bodies.push(b); obj.userData.body = b; return b; }
  remove(b) { const i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1); if (b.obj.userData.body === b) delete b.obj.userData.body; for (const [k, p] of this.pairs) if (p.a === b || p.b === b) this.pairs.delete(k); }
  step(dt) {
    dt = Math.min(dt, 1 / 20); if (dt <= 0) return;
    const subs = Math.max(1, Math.ceil(dt / (1 / 120))); const h = dt / subs; this._frac = 1 / subs;
    const live = this.bodies.filter((b) => b.enabled);
    for (const b of live) {
      if (b.type === 'kinematic') { b.kVel.subVectors(b.obj.position, b.lastPos).multiplyScalar(1 / dt); b.delta = V().subVectors(b.obj.position, b.lastPos); }
      if (b.type !== 'dynamic') updateWorld(b);
      else { b.onGround = false; b.ground = null; }
    }
    const touching = new Map();
    for (let s = 0; s < subs; s++) {
      for (const b of live) if (b.type === 'dynamic') {
        b.velocity.addScaledVector(this.gravity, b.gravityScale * h); b.velocity.multiplyScalar(Math.max(0, 1 - b.damping * h));
        b.obj.position.addScaledVector(b.velocity, h); updateWorld(b);
      }
      // Broad phase: sweep and prune along x.
      const order = live.slice().sort((p, q) => p.w.min.x - q.w.min.x);
      for (let i = 0; i < order.length; i++) {
        const A = order[i];
        for (let j = i + 1; j < order.length; j++) {
          const B = order[j]; if (B.w.min.x > A.w.max.x) break;
          if (A.type !== 'dynamic' && B.type !== 'dynamic' && !(A.trigger && B.type === 'kinematic') && !(B.trigger && A.type === 'kinematic')) continue;
          if (A.w.min.y > B.w.max.y || B.w.min.y > A.w.max.y || A.w.min.z > B.w.max.z || B.w.min.z > A.w.max.z) continue;
          // Keep the dynamic body as A so normals point toward it.
          const [P, Q] = A.type === 'dynamic' ? [A, B] : [B, A];
          const c = collide(P, Q); if (!c || c.d <= 0) continue;
          const key = P.id < Q.id ? P.id + ':' + Q.id : Q.id + ':' + P.id;
          if (P.trigger || Q.trigger) { touching.set(key, { a: P, b: Q, trigger: true }); continue; }
          touching.set(key, { a: P, b: Q, n: c.n.clone() });
          this.resolve(P, Q, c, h);
        }
      }
    }
    // Events: enter (new pairs) and trigger exit.
    for (const [k, p] of touching) if (!this.pairs.has(k)) { if (p.trigger) this.onTrigger?.(p.a.trigger ? p.a : p.b, p.a.trigger ? p.b : p.a); else this.onCollision?.(p.a, p.b, p.n); }
    for (const [k, p] of this.pairs) if (!touching.has(k) && p.trigger) this.onTriggerExit?.(p.a.trigger ? p.a : p.b, p.a.trigger ? p.b : p.a);
    this.pairs = touching;
    for (const b of live) b.lastPos.copy(b.obj.position);
  }
  resolve(A, B, c, h) {
    const ia = A.invMass, ib = B.invMass, sum = ia + ib; if (sum === 0) return;
    const n = c.n; const corr = (Math.max(c.d - SLOP, 0) * PERCENT) / sum;
    A.obj.position.addScaledVector(n, corr * ia); if (ib) B.obj.position.addScaledVector(n, -corr * ib);
    if (n.y > 0.55) {
      A.onGround = true; A.ground = B; A.groundNormal.copy(n);
      // Ride moving platforms: carry the body sideways by the platform's motion (vertical motion comes from the contact).
      if (B.type === 'kinematic' && B.delta) { A.obj.position.x += B.delta.x * this._frac; A.obj.position.z += B.delta.z * this._frac; }
    }
    if (-n.y > 0.55 && B.type === 'dynamic') { B.onGround = true; B.ground = A; B.groundNormal.copy(n).negate(); }
    const vbN = B.type === 'kinematic' ? B.kVel : B.velocity;
    const vn = V().subVectors(A.velocity, vbN).dot(n);
    let jn = 0;
    if (vn < 0) { const e = -vn < 1.2 ? 0 : Math.max(A.restitution, B.restitution); jn = (-(1 + e) * vn) / sum; A.velocity.addScaledVector(n, jn * ia); if (ib) B.velocity.addScaledVector(n, -jn * ib); }
    // Friction (Coulomb), including the resting weight so things stay put on slopes. Platforms carry explicitly, so friction uses their frame.
    const rest = Math.max(0, -this.gravity.dot(n)) * h / sum; const mu = Math.sqrt(A.friction * B.friction);
    const rv = B.type === 'dynamic' ? V().subVectors(A.velocity, B.velocity) : A.velocity.clone();
    const tang = rv.addScaledVector(n, -rv.dot(n)); const tl = tang.length();
    if (tl > 1e-6) { let jt = tl / sum; const maxF = mu * (jn + rest); if (jt > maxF) jt = maxF; tang.multiplyScalar(1 / tl); A.velocity.addScaledVector(tang, -jt * ia); if (ib) B.velocity.addScaledVector(tang, jt * ib); }
    updateWorld(A); if (ib) updateWorld(B);
  }
  /** Nearest hit along a ray. Returns { body, point, normal, distance } or null. */
  raycast(origin, dir, maxDist = 100, { ignore, triggers = false } = {}) {
    const d = dir.clone().normalize(); let best = null; const ray = new THREE.Ray(origin, d); const hit = V();
    for (const b of this.bodies) {
      if (!b.enabled || b === ignore || (b.trigger && !triggers)) continue; updateWorld(b); const w = b.w;
      if (b.shape === 'terrain') {
        let t = 0, prevAbove = true; const step = 0.25;
        for (; t <= maxDist; t += step) { const p = ray.at(t, V()); const g = terrainAt(b, p.x, p.z); if (!g) continue; if (p.y < g.y) { prevAbove = false; break; } }
        if (!prevAbove) { let lo = Math.max(0, t - step), hi = t; for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; const p = ray.at(mid, V()); const g = terrainAt(b, p.x, p.z); if (g && p.y < g.y) hi = mid; else lo = mid; } const p = ray.at(hi, V()); const g = terrainAt(b, p.x, p.z); if (!best || hi < best.distance) best = { body: b, point: p, normal: g ? g.n : new THREE.Vector3(0, 1, 0), distance: hi }; }
        continue;
      }
      let t = null, normal = null;
      if (b.shape === 'sphere') { if (ray.intersectSphere(new THREE.Sphere(w.center, w.r), hit)) { t = hit.distanceTo(origin); normal = hit.clone().sub(w.center).normalize(); } }
      else {
        // OBB (capsules approximated by their box): intersect in the box's local frame.
        const half = b.shape === 'capsule' ? new THREE.Vector3(w.r, w.a.distanceTo(w.b) / 2 + w.r, w.r) : w.half;
        const rot = new THREE.Matrix4().makeBasis(w.axes[0], w.axes[1], w.axes[2]); const inv = rot.clone().transpose();
        const lo = origin.clone().sub(w.center).applyMatrix4(inv), ld = d.clone().applyMatrix4(inv);
        const lray = new THREE.Ray(lo, ld); const box = new THREE.Box3(half.clone().negate(), half.clone());
        if (lray.intersectBox(box, hit)) { t = hit.distanceTo(lo); const ax = ['x', 'y', 'z'].map((k) => Math.abs(Math.abs(hit[k]) - half[k])); const k = ax.indexOf(Math.min(...ax)); const ln = new THREE.Vector3(); ln.setComponent(k, Math.sign(hit.getComponent(k)) || 1); normal = ln.applyMatrix4(rot); }
      }
      if (t != null && t <= maxDist && (!best || t < best.distance)) best = { body: b, point: ray.at(t, V()), normal, distance: t };
    }
    return best;
  }
}
