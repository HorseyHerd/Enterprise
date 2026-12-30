// Enterprise 3D: particles for film. An effect's particles are worked out step by step along the timeline, the same way
// every time: a frame looks the same when it is scrubbed to, played or rendered, so a shot can be rendered again and match.
// Particles are pushed by force fields (wind, turbulence, vortex, attract, slow down), bounce off the ground and chosen
// objects (or stick to them, or vanish), can come off the surface of an object, and can be drawn as copies of an object
// (leaves, debris, coins), which also show in Photoreal renders.
import * as THREE from 'three';
import { PARTICLE_PRESETS, PARTICLE_LOOKS, PARTICLE_FRAG } from './fx.js';
import { evalChannel, animSettings } from './anim.js';
import { surfaceTriangles, partsOf, rng } from './scatter.js';

const D2R = Math.PI / 180;
export const SIM_MAX = 50000; // particles alive at once, for one effect
const SNAP_BYTES = 96e6; // memory for saved steps (going back in time starts from the nearest one)

/** Settings of the film simulation, besides the look and motion each preset already has (see PARTICLE_PRESETS). */
export const SIM_DEFAULTS = {
  start: 0, // seconds: when particles start coming
  stop: null, // seconds: when they stop coming (null: never)
  warm: null, // already going at the start (null: yes for steady effects such as fire, no for one-off bursts)
  seed: 1, // another number gives other particles
  steps: 2, // steps worked out for each frame (more: fast particles and collisions are more exact)
  lifeVar: 0.25, // each particle lasts its life give or take this share
  fields: true, // pushed by the scene's force fields
  inherit: 0, // share of the emitter's own speed they keep (sparks from a moving car)
  from: null, // an object: particles come off its surface (along its faces' outward direction) instead of the emitter's area
  collide: null, // { ground: bool, height: m, objects: [ids], bounce: 0-1, friction: 0-1, hit: 'bounce' | 'stick' | 'die' }
  copies: null, // an object: each particle is drawn as a copy of it (also in Photoreal)
  copySize: [0.8, 1.2], // copies' size, between these (1 = the object's own size)
  spin: 120, // degrees a second copies turn (at most)
  faceMotion: false, // copies point their up direction along their motion (arrows, streaks of debris)
};
export const COLLIDE_DEFAULTS = { ground: true, height: 0, objects: [], bounce: 0.3, friction: 0.2, hit: 'bounce' };
/** What an effect's particles do when they hit something, at first: rain vanishes, snow and confetti settle, the rest bounce. */
export const collideDefaults = (preset) => ({ ...COLLIDE_DEFAULTS, ...({ rain: { hit: 'die' }, snow: { hit: 'stick' }, confetti: { bounce: 0.1, friction: 0.8 }, bubbles: { hit: 'die' }, steam: { hit: 'die' }, smoke: { bounce: 0, friction: 0.6 } }[preset] || {}) });

/** Force fields: objects in the scene that push particles. strength is in m/s² unless said otherwise; radius 0 = everywhere. */
export const FIELD_KINDS = {
  wind: { label: 'Wind', icon: 'wind', desc: 'blows particles along its arrow (strength: the wind speed in m/s)', params: { strength: 6, pull: 1, gust: 0.3, radius: 0 } },
  turbulence: { label: 'Turbulence', icon: 'waves', desc: 'swirls particles about (size: how big the swirls are)', params: { strength: 4, size: 2, change: 0.5, radius: 0 } },
  vortex: { label: 'Vortex', icon: 'orbit', desc: 'spins particles around its up direction (pull draws them in)', params: { strength: 5, pull: 0.3, radius: 6 } },
  attract: { label: 'Attract', icon: 'magnet', desc: 'pulls particles toward it (a negative strength pushes them away)', params: { strength: 6, radius: 0 } },
  drag: { label: 'Slow down', icon: 'shrink', desc: 'slows particles inside it', params: { strength: 2, radius: 4 } },
};
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4d96ff', '#b388ff', '#ff9f1c'].map((c) => new THREE.Color(c));

/** The film settings of a particles record: its preset, then its own values. */
export function simSettings(rec) {
  const p = rec?.particles || {}; const base = PARTICLE_PRESETS[p.preset] || PARTICLE_PRESETS.fire;
  const s = { ...SIM_DEFAULTS, ...base, ...p };
  if (s.warm == null) s.warm = s.prewarm !== false && !s.burst;
  s.collide = s.collide ? { ...COLLIDE_DEFAULTS, ...s.collide } : null;
  return s;
}

/* ============================== Where things are at a time ============================== */
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
function localAt(rec, t, out) {
  const K = rec.keys, I = rec.inf || {};
  const pos = K?.position?.length ? evalChannel('position', K.position, t, I.position) : rec.position || [0, 0, 0];
  const rot = K?.rotation?.length ? evalChannel('rotation', K.rotation, t, I.rotation) : rec.rotation || [0, 0, 0];
  const sc = K?.scale?.length ? evalChannel('scale', K.scale, t, I.scale) : rec.scale || [1, 1, 1];
  _e.set(rot[0] * D2R, rot[1] * D2R, rot[2] * D2R); _q.setFromEuler(_e);
  return out.compose(_p.fromArray(pos), _q, _s.fromArray(sc));
}
/** An object's world matrix at time t (from its keys and its parents' keys). */
export function worldAt(byId, id, t, out = new THREE.Matrix4()) {
  out.identity(); const chain = []; let r = byId.get(id), guard = 0;
  while (r && guard++ < 64) { chain.push(r); r = r.parent ? byId.get(r.parent) : null; }
  for (let k = chain.length - 1; k >= 0; k--) out.multiply(localAt(chain[k], t, _m));
  return out;
}
export const chainSig = (byId, id) => { const out = []; let r = byId.get(id), guard = 0; while (r && guard++ < 64) { out.push([r.id, r.position, r.rotation, r.scale, r.keys?.position, r.keys?.rotation, r.keys?.scale, r.inf?.position, r.inf?.rotation, r.inf?.scale]); r = r.parent ? byId.get(r.parent) : null; } return out; };

/* ============================== Noise (for turbulence and gusts) ============================== */
export function makeNoise(seed = 1) {
  const r = rng(seed); const perm = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp; }
  const P = new Uint8Array(512); for (let i = 0; i < 512; i++) P[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (hh, x, y, z) => { const h = hh & 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  return (x, y, z) => {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z); const X = fx & 255, Y = fy & 255, Z = fz & 255; x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z); const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
    const l = (a, b, t) => a + t * (b - a);
    return l(l(l(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u), l(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
      l(l(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u), l(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v), w);
  };
}

/* ============================== Colliders ============================== */
const ROUND = new Set(['sphere', 'icosahedron', 'dodecahedron', 'octahedron', 'capsule']);
const FLAT = new Set(['plane', 'terrain', 'circle']);
/**
 * What particles bounce off, in the object's own space: a box, a ball, or a height grid (the top of a landscape or a floor).
 * parts: [{ geometry, matrix }] relative to the object.
 */
export function makeCollider(parts, kind = null) {
  const box = new THREE.Box3(), tb = new THREE.Box3();
  for (const p of parts) { if (!p.geometry.boundingBox) p.geometry.computeBoundingBox(); tb.copy(p.geometry.boundingBox).applyMatrix4(p.matrix); box.union(tb); }
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const type = kind === 'round' ? 'sphere' : kind === 'flat' || size.y < 0.15 * Math.max(size.x, size.z) ? 'height' : 'box';
  if (type === 'sphere') { const c = box.getCenter(new THREE.Vector3()); return { type, c, r: Math.max(size.x, size.y, size.z) / 2 }; }
  if (type === 'box') return { type, min: box.min.clone(), max: box.max.clone() };
  // the top surface on a grid, from the triangles seen from above
  const G = 128; const hts = new Float32Array(G * G).fill(-Infinity); const x0 = box.min.x, z0 = box.min.z; const sx = Math.max(1e-6, size.x) / (G - 1), sz = Math.max(1e-6, size.z) / (G - 1);
  const tris = surfaceTriangles(parts); const P = tris.pos;
  for (let t = 0; t < tris.n; t++) {
    const o = t * 9; const ax = P[o], ay = P[o + 1], az = P[o + 2], bx = P[o + 3], by = P[o + 4], bz = P[o + 5], cx = P[o + 6], cy = P[o + 7], cz = P[o + 8];
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-12) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / sx)), i1 = Math.min(G - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / sx));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / sz)), j1 = Math.min(G - 1, Math.ceil((Math.max(az, bz, cz) - z0) / sz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + i * sx, z = z0 + j * sz; const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const y = l1 * ay + l2 * by + l3 * cy; const k = j * G + i; if (y > hts[k]) hts[k] = y;
    }
  }
  let lowest = Infinity; for (let k = 0; k < hts.length; k++) if (hts[k] > -Infinity) lowest = Math.min(lowest, hts[k]);
  if (lowest === Infinity) return { type: 'box', min: box.min.clone(), max: box.max.clone() };
  for (let k = 0; k < hts.length; k++) if (hts[k] === -Infinity) hts[k] = NaN; // holes: nothing to land on there
  return { type, G, x0, z0, sx, sz, hts, depth: Math.max(1, size.y + 0.5) };
}
export function heightAt(c, x, z) {
  const fx = (x - c.x0) / c.sx, fz = (z - c.z0) / c.sz; if (fx < 0 || fz < 0 || fx > c.G - 1 || fz > c.G - 1) return null;
  const i = Math.min(c.G - 2, Math.floor(fx)), j = Math.min(c.G - 2, Math.floor(fz)); const u = fx - i, v = fz - j; const G = c.G, H = c.hts;
  const a = H[j * G + i], b = H[j * G + i + 1], d = H[(j + 1) * G + i], e = H[(j + 1) * G + i + 1];
  if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(d) || Number.isNaN(e)) return null;
  return { y: (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v, dx: ((b - a) * (1 - v) + (e - d) * v) / c.sx, dz: ((d - a) * (1 - u) + (e - b) * u) / c.sz };
}

/* ============================== The simulation ============================== */
/**
 * The particles of one effect, worked out along the timeline. spec: { s (simSettings), byId, emitterId, fps, fields: [records],
 * colliders: [{ id, shape (makeCollider) }], source: { id, tris (surfaceTriangles in the object's own space) } | null }.
 * stepTo(n) works the particles out to step n (from the nearest snapshot when going back).
 */
export class Sim {
  constructor(spec) {
    this.spec = spec; const s = spec.s;
    this.steps = Math.max(1, Math.min(8, Math.round(+s.steps || 2)));
    this.h = 1 / (Math.max(1, spec.fps || 24) * this.steps);
    this.life = Math.max(0.05, +s.life || 1); this.lifeVar = Math.max(0, Math.min(0.9, +s.lifeVar || 0));
    this.rate = Math.max(0, +s.rate || 0); this.burst = Math.max(0, Math.round(+s.burst || 0));
    const start = +s.start || 0; this.start = start; this.stop = s.stop == null || s.stop === '' ? Infinity : +s.stop;
    const warmFor = s.warm && !this.burst ? this.life * (1 + this.lifeVar) * 1.1 : 0;
    this.emitFrom = start - warmFor; // continuous emission begins (before the start when already going)
    this.t0 = Math.floor(Math.min(this.emitFrom, start) / this.h) * this.h; // steps line up with frames
    const maxLife = this.life * (1 + this.lifeVar);
    this.C = Math.max(8, Math.min(SIM_MAX, Math.ceil(this.rate * maxLife * 1.05) + this.burst + 8));
    this.pos = new Float32Array(this.C * 3); this.vel = new Float32Array(this.C * 3); this.born = new Float32Array(this.C); this.lifeOf = new Float32Array(this.C);
    this.seedOf = new Float32Array(this.C); this.stuck = new Float32Array(this.C).fill(-1);
    this.n = -1; this.spawned = 0; this.snaps = new Map(); this.snapEvery = Math.max(1, Math.round(1 / this.h)); // a snapshot each second
    this.noise = makeNoise((+s.seed || 1) * 31 + 7);
    this.gust = makeNoise((+s.seed || 1) * 17 + 3);
    this.M0 = new THREE.Matrix4(); this.M1 = new THREE.Matrix4(); this.S0 = new THREE.Matrix4(); this.S1 = new THREE.Matrix4();
    if (spec.source?.tris?.n) { const T = spec.source.tris; const cum = new Float64Array(T.n); let sum = 0; for (let t = 0; t < T.n; t++) { const o = t * 9; const ux = T.pos[o + 3] - T.pos[o], uy = T.pos[o + 4] - T.pos[o + 1], uz = T.pos[o + 5] - T.pos[o + 2], vx = T.pos[o + 6] - T.pos[o], vy = T.pos[o + 7] - T.pos[o + 1], vz = T.pos[o + 8] - T.pos[o + 2]; sum += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); cum[t] = sum; } this.srcCum = cum; this.srcSum = sum; }
  }
  /** Particles born by time t (all of them, counted from the first). */
  bornBy(t) {
    let n = 0; if (this.burst && t >= this.start) n += this.burst;
    if (this.rate > 0) { const end = Math.min(t, this.stop); if (end > this.emitFrom) n += Math.floor((end - this.emitFrom) * this.rate + 0.5); }
    return n;
  }
  birthTime(i) { return i < this.burst ? this.start : this.emitFrom + (i - this.burst + 0.5) / this.rate; }
  timeOf(n) { return this.t0 + n * this.h; }
  stepFor(t) { return Math.floor((t - this.t0) / this.h + 1e-6); }
  /** Work the particles out to step n. */
  stepTo(n) {
    if (n < 0) { this.reset(); return; }
    let best = -1; for (const k of this.snaps.keys()) if (k <= n && k > best) best = k;
    if (n < this.n) { if (best >= 0) this.restore(best); else this.reset(); }
    else if (best > this.n) this.restore(best); // far ahead, worked out before: start from there
    if (this.n < 0) { this.n = 0; this.spawned = 0; this.lifeOf.fill(0); this.stuck.fill(-1); this.emitterAt(this.timeOf(0), this.M1); this.sourceAt(this.timeOf(0), this.S1); this.spawn(0); this.save(0); }
    while (this.n < n) { this.step(this.n + 1); if (this.n % this.snapEvery === 0) this.save(this.n); }
  }
  reset() { this.n = -1; this.spawned = 0; this.lifeOf.fill(0); }
  save(n) {
    if (this.snaps.has(n)) return;
    if ((this.snaps.size + 1) * this.C * 40 > SNAP_BYTES) { this.snapEvery *= 2; for (const k of [...this.snaps.keys()]) if (k % this.snapEvery !== 0) this.snaps.delete(k); if (n % this.snapEvery !== 0) return; } // too many: keep every other one
    this.snaps.set(n, { spawned: this.spawned, pos: this.pos.slice(), vel: this.vel.slice(), born: this.born.slice(), life: this.lifeOf.slice(), seed: this.seedOf.slice(), stuck: this.stuck.slice() }); }
  restore(n) { const sn = this.snaps.get(n); this.n = n; this.spawned = sn.spawned; this.pos.set(sn.pos); this.vel.set(sn.vel); this.born.set(sn.born); this.lifeOf.set(sn.life); this.seedOf.set(sn.seed); this.stuck.set(sn.stuck); this.emitterAt(this.timeOf(n), this.M1); this.sourceAt(this.timeOf(n), this.S1); }
  emitterAt(t, out) { return worldAt(this.spec.byId, this.spec.emitterId, t, out); }
  sourceAt(t, out) { return this.spec.source ? worldAt(this.spec.byId, this.spec.source.id, t, out) : out.identity(); }
  /** The fields and colliders where they are at time t, ready to use. */
  prepareWorld(t) {
    const { byId } = this.spec; const s = this.spec.s;
    this.F = !s.fields ? [] : this.spec.fields.map((r) => {
      const f = { ...(FIELD_KINDS[r.field?.kind]?.params || {}), ...(r.field || {}) }; const M = worldAt(byId, r.id, t, new THREE.Matrix4());
      const c = new THREE.Vector3().setFromMatrixPosition(M); const e = M.elements; const z = new THREE.Vector3(e[8], e[9], e[10]).normalize(), y = new THREE.Vector3(e[4], e[5], e[6]).normalize();
      return { kind: f.kind, strength: +f.strength || 0, pull: +f.pull || 0, gust: +f.gust || 0, size: Math.max(0.05, +f.size || 1), change: +f.change || 0, radius: Math.max(0, +f.radius || 0), c, z, y };
    });
    this.K = (this.spec.colliders || []).map((col) => { const W = worldAt(byId, col.id, t, new THREE.Matrix4()); return { shape: col.shape, W, Wi: W.clone().invert(), N: new THREE.Matrix3().getNormalMatrix(W) }; });
  }
  step(n) {
    const h = this.h, t1 = this.timeOf(n); const s = this.spec.s;
    this.M0.copy(this.M1); this.emitterAt(t1, this.M1); this.S0.copy(this.S1); this.sourceAt(t1, this.S1);
    this.prepareWorld(t1);
    const g = +s.gravity || 0; const drag = Math.exp(-Math.max(0, +s.drag || 0) * h);
    const P = this.pos, V = this.vel, L = this.lifeOf, B = this.born, ST = this.stuck; const F = this.F, K = this.K; const col = s.collide;
    const lp = new THREE.Vector3(), nW = new THREE.Vector3(), pp = new THREE.Vector3();
    for (let i = 0; i < this.C; i++) {
      if (L[i] <= 0) continue; const age = t1 - B[i]; if (age >= L[i]) { L[i] = 0; continue; }
      if (ST[i] >= 0) continue;
      const o = i * 3; let px = P[o], py = P[o + 1], pz = P[o + 2], vx = V[o], vy = V[o + 1], vz = V[o + 2];
      let ax = 0, ay = g, az = 0;
      for (const f of F) {
        let dx = px - f.c.x, dy = py - f.c.y, dz = pz - f.c.z; let d;
        if (f.kind === 'vortex') { const al = dx * f.y.x + dy * f.y.y + dz * f.y.z; dx -= f.y.x * al; dy -= f.y.y * al; dz -= f.y.z * al; }
        d = Math.hypot(dx, dy, dz); const R = f.radius; const w = R > 0 ? 1 - smooth(R * 0.6, R, d) : 1; if (w <= 0) continue;
        if (f.kind === 'wind') { const sp = f.strength * (1 + f.gust * this.gust(px * 0.15, t1 * 0.6, pz * 0.15) * 1.5); const along = vx * f.z.x + vy * f.z.y + vz * f.z.z; const k = (sp - along) * f.pull * w; ax += f.z.x * k; ay += f.z.y * k; az += f.z.z * k; }
        else if (f.kind === 'turbulence') { const q = 1 / f.size, tt = t1 * f.change; const k = f.strength * w; ax += this.noise(px * q + 11.3, py * q + tt, pz * q) * k; ay += this.noise(px * q + tt, py * q + 41.7, pz * q + 5.2) * k; az += this.noise(px * q + 3.1, py * q + 7.9, pz * q + tt + 23.4) * k; }
        else if (f.kind === 'vortex') { if (d > 1e-5) { const ux = dx / d, uy = dy / d, uz = dz / d; const tx = f.y.y * uz - f.y.z * uy, ty = f.y.z * ux - f.y.x * uz, tz = f.y.x * uy - f.y.y * ux; const k = f.strength * w; ax += tx * k - ux * f.pull * k; ay += ty * k - uy * f.pull * k; az += tz * k - uz * f.pull * k; } }
        else if (f.kind === 'attract') { if (d > 1e-4) { const k = (f.strength * w) / d; ax -= dx * k; ay -= dy * k; az -= dz * k; } }
        else if (f.kind === 'drag') { const k = f.strength * w; ax -= vx * k; ay -= vy * k; az -= vz * k; }
      }
      vx = (vx + ax * h) * drag; vy = (vy + ay * h) * drag; vz = (vz + az * h) * drag;
      px += vx * h; py += vy * h; pz += vz * h;
      // collisions
      if (col) {
        let hit = false;
        if (col.ground && py < col.height) { py = col.height; nW.set(0, 1, 0); hit = true; }
        if (!hit) for (const k of K) {
          lp.set(px, py, pz).applyMatrix4(k.Wi); const c = k.shape; let ln = null;
          if (c.type === 'box') { if (lp.x > c.min.x && lp.x < c.max.x && lp.y > c.min.y && lp.y < c.max.y && lp.z > c.min.z && lp.z < c.max.z) { const pen = [lp.x - c.min.x, c.max.x - lp.x, lp.y - c.min.y, c.max.y - lp.y, lp.z - c.min.z, c.max.z - lp.z]; let m = 0; for (let q = 1; q < 6; q++) if (pen[q] < pen[m]) m = q; const ax2 = m >> 1, sgn = m & 1 ? 1 : -1; const key = ['x', 'y', 'z'][ax2]; lp[key] = sgn > 0 ? c.max[key] : c.min[key]; ln = new THREE.Vector3(); ln[key] = sgn; } }
          else if (c.type === 'sphere') { const dx2 = lp.x - c.c.x, dy2 = lp.y - c.c.y, dz2 = lp.z - c.c.z; const d2 = Math.hypot(dx2, dy2, dz2); if (d2 < c.r) { const u = d2 > 1e-6 ? 1 / d2 : 0; ln = new THREE.Vector3(dx2 * u, d2 > 1e-6 ? dy2 * u : 1, dz2 * u); lp.set(c.c.x + ln.x * c.r, c.c.y + ln.y * c.r, c.c.z + ln.z * c.r); } }
          else { const hh = heightAt(c, lp.x, lp.z); if (hh && lp.y < hh.y && lp.y > hh.y - c.depth) { lp.y = hh.y; ln = new THREE.Vector3(-hh.dx, 1, -hh.dz).normalize(); } }
          if (ln) { pp.copy(lp).applyMatrix4(k.W); px = pp.x; py = pp.y; pz = pp.z; nW.copy(ln).applyMatrix3(k.N).normalize(); hit = true; break; }
        }
        if (hit) {
          if (col.hit === 'die') { L[i] = 0; continue; }
          if (col.hit === 'stick') { vx = vy = vz = 0; ST[i] = age; }
          else {
            const vn = vx * nW.x + vy * nW.y + vz * nW.z;
            if (vn < 0) { const b = 1 + Math.max(0, Math.min(1, +col.bounce || 0)); vx -= nW.x * vn * b; vy -= nW.y * vn * b; vz -= nW.z * vn * b; }
            const vn2 = vx * nW.x + vy * nW.y + vz * nW.z; const fr = 1 - Math.max(0, Math.min(1, +col.friction || 0));
            vx = (vx - nW.x * vn2) * fr + nW.x * vn2; vy = (vy - nW.y * vn2) * fr + nW.y * vn2; vz = (vz - nW.z * vn2) * fr + nW.z * vn2;
          }
        }
      }
      P[o] = px; P[o + 1] = py; P[o + 2] = pz; V[o] = vx; V[o + 1] = vy; V[o + 2] = vz;
    }
    this.spawn(n); this.n = n;
  }
  /** New particles born up to step n, each starting where (and as fast as) the emitter was when it was born. */
  spawn(n) {
    const t1 = this.timeOf(n); const want = this.bornBy(t1); if (want <= this.spawned) return;
    const s = this.spec.s; const h = this.h; const tPrev = t1 - h;
    const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), s0 = new THREE.Vector3(), p1 = new THREE.Vector3(), q1 = new THREE.Quaternion(), s1 = new THREE.Vector3();
    this.M0.decompose(p0, q0, s0); this.M1.decompose(p1, q1, s1); if (n === 0) { p0.copy(p1); q0.copy(q1); s0.copy(s1); }
    const ev = new THREE.Vector3().subVectors(p1, p0).multiplyScalar(n === 0 ? 0 : 1 / h);
    const pos = new THREE.Vector3(), dir = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), nrm = new THREE.Vector3(), M = new THREE.Matrix4(), NM = new THREE.Matrix3();
    const area = s.area || [0, 0, 0]; const spread = Math.min(1, Math.max(0, s.spread ?? 0.2)) * Math.PI; const speed = +s.speed || 0; const g = +s.gravity || 0;
    const src = this.spec.source; const SP = src?.tris?.pos, SN = src?.tris?.nrm;
    for (let i = this.spawned; i < want; i++) {
      const tb = this.birthTime(i); const f = n === 0 ? 1 : Math.max(0, Math.min(1, (tb - tPrev) / h));
      const r = rng(((+s.seed || 1) * 7919 + i * 104729 + 13) | 0);
      const slot = i % this.C; const o = slot * 3;
      q.slerpQuaternions(q0, q1, f); sc.lerpVectors(s0, s1, f);
      if (src && this.srcCum) {
        // off the surface of the source object, along the face's outward direction
        const x = r() * this.srcSum; let lo = 0, hi = this.srcCum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (this.srcCum[mid] < x) lo = mid + 1; else hi = mid; }
        const t = lo * 9; let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
        pos.set(SP[t] + u * (SP[t + 3] - SP[t]) + v * (SP[t + 6] - SP[t]), SP[t + 1] + u * (SP[t + 4] - SP[t + 1]) + v * (SP[t + 7] - SP[t + 1]), SP[t + 2] + u * (SP[t + 5] - SP[t + 2]) + v * (SP[t + 8] - SP[t + 2]));
        M.copy(this.S0); if (n > 0 && f > 0) lerpMatrix(this.S0, this.S1, f, M); else M.copy(this.S1);
        pos.applyMatrix4(M); NM.getNormalMatrix(M); nrm.set(SN[lo * 3], SN[lo * 3 + 1], SN[lo * 3 + 2]).applyMatrix3(NM).normalize();
        coneDir(r, spread, dir); alignTo(dir, nrm);
      } else {
        pos.set((r() - 0.5) * (area[0] || 0) * sc.x, (r() - 0.5) * (area[1] || 0) * sc.y, (r() - 0.5) * (area[2] || 0) * sc.z).applyQuaternion(q);
        pos.add(new THREE.Vector3().lerpVectors(p0, p1, f));
        coneDir(r, spread, dir); if (s.direction === 'down') dir.y = -dir.y; dir.applyQuaternion(q);
      }
      dir.multiplyScalar(speed * (0.65 + r() * 0.7)); if (s.inherit) dir.addScaledVector(ev, +s.inherit);
      const left = Math.max(0, t1 - tb); // born part way through the step: move it on by the time left
      this.pos[o] = pos.x + dir.x * left; this.pos[o + 1] = pos.y + dir.y * left + 0.5 * g * left * left; this.pos[o + 2] = pos.z + dir.z * left;
      this.vel[o] = dir.x; this.vel[o + 1] = dir.y + g * left; this.vel[o + 2] = dir.z;
      this.born[slot] = tb; this.lifeOf[slot] = this.life * (1 + this.lifeVar * (r() * 2 - 1)); this.seedOf[slot] = r(); this.stuck[slot] = -1;
      if (this.lifeOf[slot] <= left) this.lifeOf[slot] = 0;
    }
    this.spawned = want;
  }
  /** How many particles are alive at step n (after stepTo). */
  aliveCount() { let k = 0; for (let i = 0; i < this.C; i++) if (this.lifeOf[i] > 0) k++; return k; }
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function coneDir(r, spread, out) { const cos = 1 - r() * (1 - Math.cos(spread)); const sin = Math.sqrt(Math.max(0, 1 - cos * cos)); const phi = r() * Math.PI * 2; return out.set(sin * Math.cos(phi), cos, sin * Math.sin(phi)); }
const _qa = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0);
function alignTo(dir, n) { _qa.setFromUnitVectors(_up, n); return dir.applyQuaternion(_qa); }
const _la = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
function lerpMatrix(A, B, f, out) { const [pa, qa, sa, pb, qb, sb] = _la; A.decompose(pa, qa, sa); B.decompose(pb, qb, sb); return out.compose(pa.lerp(pb, f), qa.slerp(qb, f), sa.lerp(sb, f)); }

/* ============================== Drawing ============================== */
const VERT = `
attribute float aT; attribute float aSeed; attribute vec3 aColor;
uniform float uSize, uSizeEnd, uScale;
varying float vT; varying float vSeed; varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  vT = aT; vSeed = aSeed; vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  float size = mix(uSize, uSizeEnd, aT) * (0.7 + 0.6 * fract(aSeed * 7.13));
  gl_PointSize = size * uScale / max(0.05, -mvPosition.z);
  #include <fog_vertex>
}`;
const _sz = new THREE.Vector2();

/** A particle effect worked out along the timeline: the object the scene holds (its particles live in the world). */
export class ParticleSim extends THREE.Object3D {
  constructor() {
    super(); this.isParticleSim = true; this.type = 'ParticleSim';
    this.sim = null; this.key = ''; this.drawKey = ''; this.copyParts = []; this.t = 0;
    const g = new THREE.BufferGeometry(); g.boundingBox = new THREE.Box3(); // no size of its own: framing the emitter ignores its particles
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uSize: { value: 0.2 }, uSizeEnd: { value: 0.2 }, uScale: { value: 400 }, uColor: { value: new THREE.Color() }, uColor2: { value: new THREE.Color() }, uAlpha: { value: 1 }, uLook: { value: 0 }, uColorful: { value: false }, uBlink: { value: false } }]),
      vertexShader: VERT, fragmentShader: PARTICLE_FRAG, transparent: true, depthWrite: false, fog: true,
    });
    const pts = (this.points = new THREE.Points(g, this.material));
    pts.frustumCulled = false; pts.matrixAutoUpdate = false; pts.matrixWorldAutoUpdate = false; pts.raycast = () => {}; pts.userData.helperFree = true; pts.userData.noExport = true; // an effect, not part of a model file
    pts.onBeforeRender = (renderer, scene, camera) => { renderer.getDrawingBufferSize(_sz); const fov = camera.isPerspectiveCamera ? camera.fov : 50; this.material.uniforms.uScale.value = _sz.y / (2 * Math.tan((fov * Math.PI) / 360)); if (this._sortNeeded) this.sortFor(camera); };
    this.add(pts);
  }
  /** Ready the simulation for the scene as it is now (the cache stays while nothing it depends on has changed). */
  prepare(env) {
    const { vp, byId, fps } = env; const rec = this.userData.rec; if (!rec) return;
    const s = simSettings(rec); this.settings = s;
    const fields = s.fields ? env.fields : [];
    const colIds = s.collide ? (s.collide.objects || []).filter((id) => byId.has(id) && vp.objects.get(id) && id !== rec.id) : [];
    const srcId = s.from && byId.has(s.from) && vp.objects.get(s.from) && s.from !== rec.id ? s.from : null;
    const key = JSON.stringify([{ ...s, copies: null, copySize: null, spin: null, faceMotion: null, color: null, color2: null, alpha: null, look: null, blend: null, size: null, sizeEnd: null, colorful: null, blink: null, label: null, icon: null, wobble: null }, fps, chainSig(byId, rec.id),
      fields.map((f) => [f.field, chainSig(byId, f.id)]), colIds.map((id) => [vp.sigs.get(id), chainSig(byId, id)]), srcId ? [vp.sigs.get(srcId), chainSig(byId, srcId)] : null]);
    if (key !== this.key || !this.sim) {
      this.key = key;
      const colliders = colIds.map((id) => { const r = byId.get(id); const parts = partsOf(vp.objects.get(id), { children: true }).map((p) => ({ geometry: p.mesh.geometry, matrix: p.rel })); const kind = r.type === 'mesh' && ROUND.has(r.geometry?.kind) ? 'round' : r.type === 'mesh' && FLAT.has(r.geometry?.kind) ? 'flat' : null; const shape = parts.length ? makeCollider(parts, kind) : null; return shape ? { id, shape } : null; }).filter(Boolean);
      const source = srcId ? { id: srcId, tris: surfaceTriangles(partsOf(vp.objects.get(srcId), { children: true }).map((p) => ({ geometry: p.mesh.geometry, matrix: p.rel }))) } : null;
      this.sim = new Sim({ s, byId, emitterId: rec.id, fps, fields, colliders, source });
      this.allocate(this.sim.C);
    } else this.sim.spec.byId = byId; // the same scene, newer records
    this.look(s);
    this.prepareCopies(env, s); this.points.visible = !this.copyParts.length; // copies of an object, or dots
  }
  allocate(C) {
    const g = this.points.geometry; if (this.cap === C) return; this.cap = C;
    const mk = (n) => { const a = new THREE.BufferAttribute(new Float32Array(C * n), n); a.setUsage(THREE.DynamicDrawUsage); return a; };
    g.setAttribute('position', mk(3)); g.setAttribute('aT', mk(1)); g.setAttribute('aSeed', mk(1)); g.setAttribute('aColor', mk(3)); g.setDrawRange(0, 0);
    this.live = { pos: new Float32Array(C * 3), t: new Float32Array(C), seed: new Float32Array(C), color: new Float32Array(C * 3), n: 0 };
  }
  look(s) {
    const u = this.material.uniforms;
    u.uSize.value = +s.size || 0.2; u.uSizeEnd.value = s.sizeEnd ?? u.uSize.value; u.uColor.value.set(s.color || '#ffffff'); u.uColor2.value.set(s.color2 || s.color || '#ffffff');
    u.uAlpha.value = s.alpha ?? 1; u.uLook.value = PARTICLE_LOOKS[s.look] ?? 0; u.uColorful.value = !!s.colorful; u.uBlink.value = !!s.blink;
    const add = s.blend === 'add'; if (this._add !== add) { this._add = add; this.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending; this.material.needsUpdate = true; }
    this.points.renderOrder = add ? 3 : 2;
  }
  /** Copies of an object instead of dots: one instanced shape for each part of it. */
  prepareCopies(env, s) {
    const { vp, byId } = env; const id = s.copies && byId.has(s.copies) && vp.objects.get(s.copies) && s.copies !== this.userData.rec?.id ? s.copies : null;
    const obj = id ? vp.objects.get(id) : null; const parts = obj ? partsOf(obj, { children: true }) : [];
    const objs = parts.map((p) => p.mesh.geometry);
    const key = JSON.stringify([id, id && vp.sigs.get(id), id && byId.get(id).rotation, id && byId.get(id).scale, parts.length, this.cap]);
    if (key === this.drawKey && objs.every((g, i) => this.copyParts[i]?.mesh.geometry === g)) return;
    this.drawKey = key;
    for (const p of this.copyParts) { this.remove(p.im); p.im.dispose(); } this.copyParts = [];
    if (!obj) return;
    const t = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); obj.matrixWorld.decompose(t, q, sc); const rs = new THREE.Matrix4().compose(new THREE.Vector3(), q, sc);
    for (const p of parts) {
      const im = new THREE.InstancedMesh(p.mesh.geometry, p.mesh.material, this.cap); im.count = 0; im.frustumCulled = false; im.matrixAutoUpdate = false; im.matrixWorldAutoUpdate = false;
      im.castShadow = true; im.receiveShadow = p.mesh.receiveShadow; im.userData = { shared: true, particleCopy: true, noExport: true }; im.raycast = () => {}; im.boundingBox = new THREE.Box3(); // the effect's own box stays small
      this.add(im); this.copyParts.push({ im, mesh: p.mesh, rel: new THREE.Matrix4().multiplyMatrices(rs, p.rel) });
    }
  }
  /** Show the particles as they are at time t. */
  setTime(t) {
    const sim = this.sim; if (!sim) return; this.t = t; const s = this.settings;
    sim.stepTo(sim.stepFor(t)); this._sortSig = null;
    const L = this.live; const P = sim.pos, V = sim.vel, B = sim.born, LF = sim.lifeOf, SD = sim.seedOf, ST = sim.stuck; const wob = +s.wobble || 0;
    let k = 0; const tn = sim.n >= 0 ? sim.timeOf(sim.n) : t;
    for (let i = 0; i < sim.C; i++) {
      if (LF[i] <= 0 || B[i] > tn) continue; const age = tn - B[i]; const o = i * 3;
      let x = P[o], y = P[o + 1], z = P[o + 2]; if (wob && ST[i] < 0) { const m = Math.min(age, 1) * wob; x += Math.sin(age * 1.9 + SD[i] * 40) * m; z += Math.cos(age * 1.6 + SD[i] * 31) * m; }
      L.pos[k * 3] = x; L.pos[k * 3 + 1] = y; L.pos[k * 3 + 2] = z; L.t[k] = Math.min(1, age / LF[i]); L.seed[k] = SD[i];
      if (s.colorful) { const c = CONFETTI[Math.floor(SD[i] * 977) % CONFETTI.length]; L.color[k * 3] = c.r; L.color[k * 3 + 1] = c.g; L.color[k * 3 + 2] = c.b; }
      if (this.copyParts.length) this.placeCopy(k, i, x, y, z, age, s);
      k++;
    }
    L.n = k; this.material.uniforms.uTime.value = t;
    if (this.copyParts.length) for (const p of this.copyParts) { p.im.count = k; p.im.instanceMatrix.needsUpdate = true; }
    this._sortNeeded = !s.copies && s.blend !== 'add' && k > 1; this.upload(null);
  }
  placeCopy(k, i, x, y, z, age, s) {
    const sim = this.sim; const sd = sim.seedOf[i]; const r = rng(Math.floor(sd * 1e9) | 0);
    const [a, b] = Array.isArray(s.copySize) ? s.copySize : [1, 1]; const ratio = (+s.size || 0) > 0 ? (s.sizeEnd ?? s.size) / s.size : 1;
    const t = Math.min(1, age / sim.lifeOf[i]); const size = (a + (b - a) * r()) * (1 + (ratio - 1) * t);
    const q = this._q || (this._q = new THREE.Quaternion());
    if (s.faceMotion) { const o = i * 3; const v = (this._v ||= new THREE.Vector3()).set(sim.vel[o], sim.vel[o + 1], sim.vel[o + 2]); if (v.lengthSq() > 1e-8) q.setFromUnitVectors(_up, v.normalize()); else q.identity(); }
    else { const ax = (this._ax ||= new THREE.Vector3()).set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); if (ax.lengthSq() < 1e-6) ax.set(0, 1, 0); ax.normalize(); const spinAge = sim.stuck[i] >= 0 ? sim.stuck[i] : age; q.setFromAxisAngle(ax, r() * Math.PI * 2 + (+s.spin || 0) * D2R * (0.4 + r() * 0.6) * spinAge); }
    const M = (this._M ||= new THREE.Matrix4()).compose((this._pv ||= new THREE.Vector3()).set(x, y, z), q, (this._sv ||= new THREE.Vector3()).setScalar(Math.max(1e-4, size)));
    const W = (this._W ||= new THREE.Matrix4());
    for (const p of this.copyParts) { W.multiplyMatrices(M, p.rel); p.im.setMatrixAt(k, W); }
  }
  /** Hands the live particles to the graphics card (back to front for see-through dots, so they blend right). */
  upload(order) {
    const g = this.points.geometry; const L = this.live; const n = L.n; const A = g.attributes;
    if (!order) { A.position.array.set(L.pos.subarray(0, n * 3)); A.aT.array.set(L.t.subarray(0, n)); A.aSeed.array.set(L.seed.subarray(0, n)); A.aColor.array.set(L.color.subarray(0, n * 3)); }
    else for (let j = 0; j < n; j++) { const i = order[j]; A.position.array[j * 3] = L.pos[i * 3]; A.position.array[j * 3 + 1] = L.pos[i * 3 + 1]; A.position.array[j * 3 + 2] = L.pos[i * 3 + 2]; A.aT.array[j] = L.t[i]; A.aSeed.array[j] = L.seed[i]; A.aColor.array[j * 3] = L.color[i * 3]; A.aColor.array[j * 3 + 1] = L.color[i * 3 + 1]; A.aColor.array[j * 3 + 2] = L.color[i * 3 + 2]; }
    for (const k of ['position', 'aT', 'aSeed', 'aColor']) A[k].needsUpdate = true;
    g.setDrawRange(0, n);
  }
  sortFor(camera) {
    const L = this.live; const n = L.n; const e = camera.matrixWorldInverse.elements; const sig = e.join(',') + '|' + this.t;
    if (sig === this._sortSig) return; this._sortSig = sig;
    const depth = (this._depth && this._depth.length >= n) ? this._depth : (this._depth = new Float32Array(this.cap)); const order = (this._order && this._order.length >= n) ? this._order : (this._order = new Uint32Array(this.cap));
    for (let i = 0; i < n; i++) { depth[i] = e[2] * L.pos[i * 3] + e[6] * L.pos[i * 3 + 1] + e[10] * L.pos[i * 3 + 2]; order[i] = i; }
    const ord = order.subarray(0, n); ord.sort((a, b) => depth[a] - depth[b]); // most negative (furthest) first
    this.upload(ord);
  }
  /** Counts for the panel: particles alive now. */
  info() { return { alive: this.live?.n || 0, step: this.sim?.n ?? -1, cap: this.cap || 0 }; }
  dispose() { this.points.geometry.dispose(); this.material.dispose(); for (const p of this.copyParts) p.im.dispose(); this.copyParts = []; }
}

/** Ready every film particle effect for the scene as it is (after the viewport has built and placed everything). */
export function syncSims(vp) {
  const sims = [...vp.objects.values()].filter((o) => o.isParticleSim); vp.sims = sims; if (!sims.length || !vp.doc) return;
  const doc = vp.doc; const byId = new Map(doc.objects.map((r) => [r.id, r])); const fps = animSettings(doc).fps || 24;
  const fields = doc.objects.filter((r) => r.type === 'field' && r.visible !== false);
  vp.content.updateMatrixWorld(true);
  for (const sim of sims) { try { sim.prepare({ vp, byId, fps, fields }); if (sim.visible) sim.setTime(vp.time || 0); } catch (e) { console.error('Particles', e); } }
}

/* ============================== Force field handles (editor only) ============================== */
/** What a force field looks like in the editor: arrows, swirls or rings in its own color, readable from any side; nothing in pictures. */
export function makeFieldHelper(rec) {
  const f = { ...(FIELD_KINDS[rec.field?.kind]?.params || {}), ...(rec.field || {}) }; const kind = FIELD_KINDS[f.kind] ? f.kind : 'wind';
  const g = new THREE.Group(); const color = { wind: 0x3aa0ff, turbulence: 0x9b6bff, vortex: 0x14b8a0, attract: 0xff9f1c, drag: 0xff6b6b }[kind];
  const mat = new THREE.LineBasicMaterial({ color, toneMapped: false });
  const line = (pts) => { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))), mat); g.add(l); return l; };
  const ring = (r, y = 0, n = 48) => line([...Array(n + 1)].map((_, i) => [Math.cos((i / n) * Math.PI * 2) * r, y, Math.sin((i / n) * Math.PI * 2) * r]));
  /** An arrow from a to b with a head that reads from any side. */
  const arrow = (a, b, head = 0.22) => {
    line([a, b]); const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize(); const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const s1 = new THREE.Vector3().crossVectors(d, up).normalize(), s2 = new THREE.Vector3().crossVectors(d, s1).normalize(); const tip = new THREE.Vector3(...b); const back = tip.clone().addScaledVector(d, -head);
    for (const sd of [s1, s2]) line([back.clone().addScaledVector(sd, head * 0.6).toArray(), tip.toArray(), back.clone().addScaledVector(sd, -head * 0.6).toArray()]);
  };
  if (kind === 'wind') { for (const [x, y, z0] of [[0, 0, -0.9], [-0.35, 0.3, -0.6], [0.35, 0.3, -0.6], [-0.35, -0.3, -0.6], [0.35, -0.3, -0.6]]) arrow([x, y, z0], [x, y, z0 + (z0 < -0.8 ? 1.8 : 1.2)]); }
  else if (kind === 'turbulence') { // three curls in three directions
    const curl = (axis, off) => { const pts = []; for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * Math.PI * 3, r = 0.08 + 0.42 * t; const u = Math.cos(a) * r, v = Math.sin(a) * r; pts.push(axis === 'z' ? [u + off[0], v + off[1], off[2]] : axis === 'x' ? [off[0], u + off[1], v + off[2]] : [u + off[0], off[1], v + off[2]]); } line(pts); };
    curl('z', [0, 0, 0]); curl('x', [0, 0, 0]); curl('y', [0, 0, 0]);
  }
  else if (kind === 'vortex') { ring(0.7); ring(0.45, 0.35); ring(0.25, 0.65); arrow([0, -0.6, 0], [0, 1.1, 0]); for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; const p = [Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7]; const t = [-Math.sin(a) * 0.25, 0, Math.cos(a) * 0.25]; arrow(p.map((x, i) => x - t[i]), p.map((x, i) => x + t[i]), 0.14); } }
  else if (kind === 'attract') { const inward = (f.strength || 0) >= 0; for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const far = [x * 0.9, y * 0.9, z * 0.9], near = [x * 0.25, y * 0.25, z * 0.25]; if (inward) arrow(far, near, 0.16); else arrow(near, far, 0.16); } ring(0.12); }
  else { ring(0.55); const r2 = ring(0.55); r2.rotation.x = Math.PI / 2; const r3 = ring(0.55); r3.rotation.z = Math.PI / 2; for (const x of [-0.3, 0, 0.3]) line([[x, -0.2, 0.75], [x, 0.2, 0.75]]); }
  if (f.radius > 0) { const r = ring(f.radius, 0, 96); r.material = new THREE.LineDashedMaterial({ color, dashSize: 0.3, gapSize: 0.2, toneMapped: false, transparent: true, opacity: 0.55 }); r.computeLineDistances(); }
  g.traverse((o) => { o.userData.editorOnly = true; o.raycast = () => {}; });
  // something to click on: an invisible ball
  const hit = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.editorOnly = true; g.add(hit);
  return g;
}
