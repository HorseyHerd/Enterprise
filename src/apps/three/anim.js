// Keyframe animation for Enterprise 3D and Enterprise Engine: what can be animated, easing, evaluation and motion presets.
// Keys live on scene records: rec.keys = { position: [{ t, v, e }], rotation: [...], ... }
// t is the time in seconds, v the value at that time and e how it moves on to the next key (see EASINGS).
// Scene settings: doc.anim = { length (seconds), fps, loop }.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const round = (v, d = 4) => { const f = 10 ** d; return Math.round(v * f) / f; };
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
const copy = (v) => (Array.isArray(v) ? v.slice() : v);

/** Everything that can have keys. get(rec): the value without animation. */
export const CHANNELS = {
  position: { label: 'Position', type: 'vec3', get: (r) => r.position || [0, 0, 0], set: (r, v) => { r.position = v.slice(); } },
  rotation: { label: 'Rotation', type: 'vec3', get: (r) => r.rotation || [0, 0, 0], set: (r, v) => { r.rotation = v.slice(); } },
  scale: { label: 'Scale', type: 'vec3', get: (r) => r.scale || [1, 1, 1], set: (r, v) => { r.scale = v.slice(); } },
  color: { label: 'Color', type: 'color', when: (r) => r.type === 'mesh', get: (r) => r.material?.color || '#cccccc', set: (r, v) => { r.material = { ...(r.material || {}), color: v }; } },
  opacity: { label: 'Opacity', type: 'number', min: 0, max: 1, when: (r) => r.type === 'mesh', get: (r) => r.material?.opacity ?? 1, set: (r, v) => { r.material = { ...(r.material || {}), opacity: v }; } },
  intensity: { label: 'Brightness', type: 'number', min: 0, when: (r) => r.type === 'light', get: (r) => r.light?.intensity ?? 1, set: (r, v) => { r.light = { ...(r.light || {}), intensity: v }; } },
  lightColor: { label: 'Light color', type: 'color', when: (r) => r.type === 'light', get: (r) => r.light?.color || '#ffffff', set: (r, v) => { r.light = { ...(r.light || {}), color: v }; } },
  fov: { label: 'Field of view', type: 'number', min: 5, max: 150, when: (r) => r.type === 'camera', get: (r) => r.camera?.fov || 60, set: (r, v) => { r.camera = { ...(r.camera || {}), fov: v }; } },
  visible: { label: 'Visible', type: 'bool', get: (r) => r.visible !== false, set: (r, v) => { r.visible = !!v; } },
};
export const TRANSFORM = ['position', 'rotation', 'scale'];
export const channelsFor = (rec) => Object.keys(CHANNELS).filter((c) => !CHANNELS[c].when || CHANNELS[c].when(rec));

/** How a key moves on to the next one. */
export const EASINGS = {
  smooth: { label: 'Smooth', desc: 'Natural motion that flows through keys' },
  linear: { label: 'Linear', desc: 'The same speed all the way' },
  in: { label: 'Ease in', desc: 'Starts slowly' },
  out: { label: 'Ease out', desc: 'Slows down at the end' },
  inout: { label: 'Ease in and out', desc: 'Starts and ends slowly' },
  back: { label: 'Overshoot', desc: 'Goes a little past, then settles' },
  bounce: { label: 'Bounce', desc: 'Bounces to a stop' },
  elastic: { label: 'Springy', desc: 'Wobbles like a spring' },
  step: { label: 'Hold', desc: 'Stays put, then jumps at the next key' },
};
const EASE = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inout: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  back: (u) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2; },
  bounce: (u) => { const n = 7.5625, d = 2.75; if (u < 1 / d) return n * u * u; if (u < 2 / d) { u -= 1.5 / d; return n * u * u + 0.75; } if (u < 2.5 / d) { u -= 2.25 / d; return n * u * u + 0.9375; } u -= 2.625 / d; return n * u * u + 0.984375; },
  elastic: (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin(((u * 10 - 0.75) * 2 * Math.PI) / 3) + 1),
  step: (u) => (u < 1 ? 0 : 1),
  smooth: (u) => u * u * (3 - 2 * u),
};
export const ease = (name, u) => (EASE[name] || EASE.linear)(clamp01(u));

/* ---------------- Evaluation ---------------- */
const comp = (v, c) => (Array.isArray(v) ? +v[c] || 0 : +v || 0);
/** Slope at key i for a smooth curve (Steffen's method: smooth through the keys, flat at the ends and at peaks, never overshoots). */
function slope(keys, i, c) {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const k0 = keys[i - 1], k1 = keys[i], k2 = keys[i + 1]; const h0 = k1.t - k0.t, h1 = k2.t - k1.t; if (h0 <= 0 || h1 <= 0) return 0;
  const y0 = comp(k0.v, c), y1 = comp(k1.v, c), y2 = comp(k2.v, c); const d0 = (y1 - y0) / h0, d1 = (y2 - y1) / h1;
  if (d0 * d1 <= 0) return 0;
  const p = (d0 * h1 + d1 * h0) / (h0 + h1); return 2 * Math.sign(d0) * Math.min(Math.abs(d0), Math.abs(d1), 0.5 * Math.abs(p));
}
const C1 = new THREE.Color(), C2 = new THREE.Color();
function lerpColor(a, b, u) { C1.set(a || '#000000'); C2.set(b || '#000000'); return '#' + C1.lerp(C2, u).getHexString(); }
function findSeg(keys, t) { let lo = 0, hi = keys.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (keys[m].t <= t) lo = m; else hi = m; } return lo; }

/** The value of one channel at time t (keys sorted by time). */
export function evalChannel(name, keys, t) {
  const n = keys?.length; if (!n) return undefined;
  const type = CHANNELS[name]?.type || 'number';
  if (n === 1 || t <= keys[0].t) return copy(keys[0].v);
  if (t >= keys[n - 1].t) return copy(keys[n - 1].v);
  const i = findSeg(keys, t); const k0 = keys[i], k1 = keys[i + 1]; const e = k0.e || 'smooth'; const h = k1.t - k0.t; const u = h > 0 ? (t - k0.t) / h : 1;
  if (type === 'bool' || e === 'step') return copy(k0.v);
  if (type === 'color') return lerpColor(k0.v, k1.v, ease(e, u));
  const dims = type === 'vec3' ? 3 : 1; const out = new Array(dims);
  for (let c = 0; c < dims; c++) {
    const y0 = comp(k0.v, c), y1 = comp(k1.v, c);
    if (e === 'smooth') { const m0 = slope(keys, i, c), m1 = slope(keys, i + 1, c); const u2 = u * u, u3 = u2 * u; out[c] = (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * h * m1; }
    else out[c] = y0 + (y1 - y0) * ease(e, u);
  }
  return dims === 3 ? out : out[0];
}
export const hasKeys = (rec) => !!rec?.keys && Object.values(rec.keys).some((l) => l?.length);
export const keysOf = (rec, ch) => rec?.keys?.[ch] || [];
/** The value a channel shows at time t: its keys when it has some, otherwise the record's own value. */
export function valueAt(rec, ch, t) { const k = rec?.keys?.[ch]; return k?.length ? evalChannel(ch, k, t) : copy(CHANNELS[ch].get(rec)); }
/** Every time with a key (any channel, or only the channels given), sorted. */
export function keyTimes(rec, chans) { const s = new Set(); for (const [ch, list] of Object.entries(rec?.keys || {})) if (!chans || chans.includes(ch)) for (const k of list || []) s.add(round(k.t)); return [...s].sort((a, b) => a - b); }
/** When the last key of the scene is. */
export function lastKeyTime(doc) { let m = 0; for (const r of doc?.objects || []) for (const list of Object.values(r.keys || {})) for (const k of list || []) m = Math.max(m, k.t); return m; }
export const animSettings = (doc) => ({ length: 5, fps: 30, loop: true, ...(doc?.anim || {}) });
export const snapTime = (t, fps) => round(Math.round(t * fps) / fps, 4);

/* ---------------- Editing keys ---------------- */
const SAME = 1e-3; // keys closer than this are the same key
const clean = (ch, v) => { const type = CHANNELS[ch]?.type; if (type === 'vec3') return [0, 1, 2].map((i) => round(comp(v, i))); if (type === 'number') return round(+v || 0); if (type === 'bool') return !!v; return v; };
/** Add a key, or change the one already at time t. Returns the key. */
export function setKey(rec, ch, t, v, e) {
  rec.keys ||= {}; const list = (rec.keys[ch] ||= []); t = round(Math.max(0, t));
  let k = list.find((x) => Math.abs(x.t - t) < SAME);
  if (k) k.v = clean(ch, v); else { k = { t, v: clean(ch, v) }; list.push(k); list.sort((a, b) => a.t - b.t); }
  if (e) { if (e === 'smooth') delete k.e; else k.e = e; }
  return k;
}
/** Remove the key at time t. The channel keeps the value it had there, so nothing jumps. */
export function removeKey(rec, ch, t) {
  const list = rec.keys?.[ch]; if (!list) return false; const i = list.findIndex((x) => Math.abs(x.t - t) < SAME); if (i < 0) return false;
  if (list.length === 1) CHANNELS[ch]?.set(rec, list[0].v);
  list.splice(i, 1); if (!list.length) delete rec.keys[ch]; if (!Object.keys(rec.keys).length) delete rec.keys; return true;
}
/** Remove all keys of a channel (or of the whole object), keeping the values shown at time t. */
export function clearKeys(rec, ch, t = 0) {
  for (const c of ch ? [ch] : Object.keys(rec.keys || {})) { const list = rec.keys?.[c]; if (!list?.length) continue; CHANNELS[c]?.set(rec, evalChannel(c, list, t)); delete rec.keys[c]; }
  if (rec.keys && !Object.keys(rec.keys).length) delete rec.keys;
}
export const keyAt = (rec, ch, t) => (rec?.keys?.[ch] || []).find((x) => Math.abs(x.t - t) < SAME) || null;
/** Angles (degrees) equal to `cur` but as close as possible to `prev`, so turning from 170° to -170° goes 20°, not 340°. */
export function nearAngles(prev, cur) {
  if (!prev) return cur.slice();
  const wrap = (a, p) => a + Math.round((p - a) / 360) * 360;
  const opts = [cur, [cur[0] + 180, 180 - cur[1], cur[2] + 180]].map((c) => c.map((a, i) => wrap(a, prev[i]))); // the same orientation, written two ways
  const cost = (c) => c.reduce((s, a, i) => s + Math.abs(a - prev[i]), 0);
  return (cost(opts[1]) + 1e-6 < cost(opts[0]) ? opts[1] : opts[0]).map((a) => round(a, 3));
}
/** The rotation key next to time t (before it, else after it), to keep new rotations close to it. */
export function neighborRotation(rec, t) { const list = rec.keys?.rotation; if (!list?.length) return null; let best = null; for (const k of list) if (k.t <= t + SAME) best = k; return (best || list[0]).v; }

/* ---------------- Putting the pose on a three.js object ---------------- */
function setMaterial(o, fn) { o.traverse((x) => { if (x.isMesh && x.material) for (const m of [].concat(x.material)) fn(m); }); }
function setProp(o, rec, ch, v, list) {
  if (ch === 'color') setMaterial(o, (m) => m.color?.set(v));
  else if (ch === 'opacity') { const fade = (list || []).some((k) => k.v < 0.999) || (rec.material?.opacity ?? 1) < 1; setMaterial(o, (m) => { m.opacity = v; if (m.transparent !== fade) { m.transparent = fade; m.needsUpdate = true; } m.depthWrite = !fade || v > 0.6; }); }
  else if (ch === 'intensity') { if (o.isLight) o.intensity = v * (o.userData.intensityScale ?? 1); }
  else if (ch === 'lightColor') { if (o.isLight) o.color.set(v); }
  else if (ch === 'fov') { if (o.isPerspectiveCamera) { o.fov = v; o.updateProjectionMatrix(); } }
}
const PROPS = ['color', 'opacity', 'intensity', 'lightColor', 'fov'];
/** Pose the object as its keys say at time t (call after the record's own transform has been applied). */
export function applyAnimated(o, rec, t) {
  const K = rec.keys; const flags = (o.userData.animated ||= {});
  if (K) {
    if (K.position?.length) o.position.fromArray(evalChannel('position', K.position, t));
    if (K.rotation?.length) { const r = evalChannel('rotation', K.rotation, t); o.rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R); }
    if (K.scale?.length) o.scale.fromArray(evalChannel('scale', K.scale, t));
    if (K.visible?.length) o.visible = !!evalChannel('visible', K.visible, t); // keys decide (the record holds the value at the playhead)
  }
  for (const ch of PROPS) {
    const list = K?.[ch];
    if (list?.length) { setProp(o, rec, ch, evalChannel(ch, list, t), list); flags[ch] = true; }
    else if (flags[ch]) { setProp(o, rec, ch, CHANNELS[ch].get(rec)); delete flags[ch]; } // keys removed: back to the record's value
  }
}

/* ---------------- Motion presets ---------------- */
// Each preset gets the object's pose where it starts (b) and returns keys per channel as [time from start, value, easing].
const add = (a, d) => a.map((x, i) => x + (d[i] || 0)); const mul = (a, s) => a.map((x, i) => x * (Array.isArray(s) ? s[i] : s));
const isMesh = (r) => r.type === 'mesh';
export const MOTIONS = {
  popIn: { label: 'Pop in', group: 'Appear', icon: 'sparkle', make: (b) => ({ scale: [[0, mul(b.scale, 0.001), 'back'], [0.5, b.scale]] }) },
  dropIn: { label: 'Drop in', group: 'Appear', icon: 'arrow-down-to-line', make: (b) => ({ position: [[0, add(b.position, [0, 3, 0]), 'bounce'], [0.9, b.position]] }) },
  slideIn: { label: 'Slide in', group: 'Appear', icon: 'arrow-right-to-line', make: (b) => ({ position: [[0, add(b.position, [-4, 0, 0]), 'out'], [0.7, b.position]] }) },
  riseIn: { label: 'Rise and fade in', group: 'Appear', icon: 'arrow-up-from-line', when: isMesh, make: (b) => ({ position: [[0, add(b.position, [0, -1, 0]), 'out'], [0.8, b.position]], opacity: [[0, 0, 'out'], [0.8, b.opacity]] }) },
  fadeIn: { label: 'Fade in', group: 'Appear', icon: 'sunrise', when: isMesh, make: (b) => ({ opacity: [[0, 0, 'inout'], [0.6, b.opacity]] }) },
  spinIn: { label: 'Spin in', group: 'Appear', icon: 'rotate-cw', make: (b) => ({ scale: [[0, mul(b.scale, 0.001), 'out'], [0.8, b.scale]], rotation: [[0, add(b.rotation, [0, -360, 0]), 'out'], [0.8, b.rotation]] }) },
  bounce: { label: 'Bounce', group: 'Attention', icon: 'arrow-up-down', make: (b) => ({
    position: [[0, b.position, 'out'], [0.3, add(b.position, [0, 1, 0]), 'in'], [0.6, b.position, 'out'], [0.78, add(b.position, [0, 0.3, 0]), 'in'], [0.96, b.position]],
    scale: [[0, b.scale], [0.22, mul(b.scale, [0.92, 1.12, 0.92])], [0.56, b.scale, 'out'], [0.62, mul(b.scale, [1.14, 0.84, 1.14]), 'out'], [0.76, b.scale]], // squash and stretch
  }) },
  pulse: { label: 'Pulse', group: 'Attention', icon: 'heart-pulse', make: (b) => ({ scale: [[0, b.scale, 'inout'], [0.25, mul(b.scale, 1.2), 'inout'], [0.5, b.scale]] }) },
  shake: { label: 'Shake', group: 'Attention', icon: 'vibrate', make: (b) => ({ position: [0, 0.15, -0.15, 0.1, -0.1, 0.05, 0].map((d, i) => [i * 0.09, add(b.position, [d, 0, 0]), 'linear']) }) },
  wobble: { label: 'Wobble', group: 'Attention', icon: 'activity', make: (b) => ({ rotation: [0, 15, -10, 6, -3, 0].map((d, i) => [i * 0.18, add(b.rotation, [0, 0, d])]) }) },
  spin: { label: 'Spin once', group: 'Attention', icon: 'rotate-3d', make: (b) => ({ rotation: [[0, b.rotation, 'inout'], [1, add(b.rotation, [0, 360, 0])]] }) },
  flip: { label: 'Flip', group: 'Attention', icon: 'flip-vertical-2', make: (b) => ({ position: [[0, b.position, 'out'], [0.4, add(b.position, [0, 1.2, 0]), 'in'], [0.8, b.position]], rotation: [[0, b.rotation, 'inout'], [0.8, add(b.rotation, [360, 0, 0])]] }) },
  popOut: { label: 'Pop out', group: 'Leave', icon: 'circle-off', make: (b) => ({ scale: [[0, b.scale, 'out'], [0.15, mul(b.scale, 1.12), 'in'], [0.45, mul(b.scale, 0.001)]] }) },
  fadeOut: { label: 'Fade out', group: 'Leave', icon: 'sunset', when: isMesh, make: (b) => ({ opacity: [[0, b.opacity, 'inout'], [0.6, 0]] }) },
  flyAway: { label: 'Fly away', group: 'Leave', icon: 'plane-takeoff', make: (b) => ({ position: [[0, b.position, 'in'], [0.9, add(b.position, [0, 6, 0])]], scale: [[0, b.scale, 'in'], [0.9, mul(b.scale, 0.4)]] }) },
  fallAway: { label: 'Fall away', group: 'Leave', icon: 'arrow-down', make: (b) => ({ position: [[0, b.position, 'in'], [0.6, add(b.position, [0, -4, 0])]] }) },
  slideOut: { label: 'Slide out', group: 'Leave', icon: 'arrow-right-from-line', make: (b) => ({ position: [[0, b.position, 'in'], [0.6, add(b.position, [4, 0, 0])]] }) },
  // Loops fill the whole animation and end where they start, so looping playback is seamless.
  turntable: { label: 'Turntable', group: 'Loop', icon: 'refresh-cw', whole: true, make: (b, c) => ({ rotation: [[0, b.rotation, 'linear'], [c.length, add(b.rotation, [0, 360, 0])]] }) },
  float: { label: 'Float', group: 'Loop', icon: 'cloud', whole: true, make: (b, c) => { const n = Math.max(1, Math.round(c.length / 2)), p = c.length / n; const k = []; for (let i = 0; i <= n * 2; i++) k.push([(i * p) / 2, add(b.position, [0, i % 2 ? 0.25 : 0, 0])]); return { position: k }; } },
  // Camera moves. c.target: the point the camera looks at.
  orbit: { label: 'Orbit around', group: 'Camera', icon: 'orbit', whole: true, camera: true, make: (b, c) => orbitKeys(b, c) },
  pushIn: { label: 'Push in', group: 'Camera', icon: 'zoom-in', camera: true, make: (b, c) => ({ position: [[0, b.position, 'inout'], [2.5, towards(b.position, c.target, 0.35)]] }) },
  pullOut: { label: 'Pull out', group: 'Camera', icon: 'zoom-out', camera: true, make: (b, c) => ({ position: [[0, b.position, 'inout'], [2.5, towards(b.position, c.target, -0.4)]] }) },
  craneUp: { label: 'Crane up', group: 'Camera', icon: 'move-up', camera: true, make: (b, c) => { const p = add(b.position, [0, 2.5, 0]); return { position: [[0, b.position, 'inout'], [3, p]], rotation: [[0, b.rotation, 'inout'], [3, nearAngles(b.rotation, lookAngles(p, c.target))]] }; } },
};
const towards = (p, target, f) => p.map((x, i) => x + (target[i] - x) * f);
/** Rotation (degrees) that points a camera at `target` from `p`. */
export function lookAngles(p, target) {
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...p), new THREE.Vector3(...target), new THREE.Vector3(0, 1, 0));
  const e = new THREE.Euler().setFromRotationMatrix(m); return [e.x, e.y, e.z].map((a) => round(a / D2R, 3));
}
function orbitKeys(b, c) {
  const tg = c.target, dx = b.position[0] - tg[0], dz = b.position[2] - tg[2]; const r = Math.hypot(dx, dz) || 4, a0 = Math.atan2(dx, dz), y = b.position[1];
  const pos = [], rot = []; let prev = b.rotation;
  const N = 16; // enough keys for the smooth curve to follow the circle closely; it eases in and out at the ends
  for (let i = 0; i <= N; i++) {
    const a = a0 + (i / N) * Math.PI * 2, p = [tg[0] + Math.sin(a) * r, y, tg[2] + Math.cos(a) * r], t = (i / N) * c.length;
    const ang = nearAngles(prev, lookAngles(p, tg)); prev = ang; pos.push([t, p.map((x) => round(x))]); rot.push([t, ang]);
  }
  return { position: pos, rotation: rot };
}
/** Presets that suit a record: camera moves for cameras (plus Shake), the rest for everything else. */
export const motionsFor = (rec) => Object.entries(MOTIONS).filter(([k, m]) => (m.camera ? rec.type === 'camera' : rec.type !== 'camera' || k === 'shake') && (!m.when || m.when(rec)));
/**
 * Add a motion preset's keys to a record, starting at time t0 (loops always start at 0).
 * It replaces keys of the same channels inside the time it covers. Returns { start, end }.
 */
export function applyMotion(rec, name, t0, c = {}) {
  const m = MOTIONS[name]; if (!m) throw new Error('Unknown motion: ' + name);
  const length = c.length || 5; const start = m.whole ? 0 : Math.max(0, t0);
  const b = { position: valueAt(rec, 'position', start), rotation: valueAt(rec, 'rotation', start), scale: valueAt(rec, 'scale', start), opacity: rec.type === 'mesh' ? valueAt(rec, 'opacity', start) : 1 };
  if (rec.type === 'mesh' && b.opacity < 0.05) b.opacity = 1; // fading in to nothing would be invisible
  const keys = m.make(b, { length, target: c.target || [0, 0, 0] }); let end = start;
  for (const [ch, list] of Object.entries(keys)) {
    const t1 = start + Math.max(...list.map((k) => k[0]));
    if (rec.keys?.[ch]) rec.keys[ch] = rec.keys[ch].filter((k) => k.t < start - SAME || k.t > t1 + SAME);
    for (const [dt, v, e] of list) setKey(rec, ch, start + dt, v, e || 'smooth');
    end = Math.max(end, t1);
  }
  return { start, end };
}

/* ---------------- Export ---------------- */
/**
 * A three.js animation clip for exporters (GLB): samples each object's pose at every frame.
 * entries: [{ node (the exported object), rec }]. pose(o, rec, t): puts the full pose on a stand-in object.
 */
export function sampleClip(entries, { fps = 30, length = 5, name = 'Animation', pose }) {
  const n = Math.max(1, Math.round(length * fps)); const times = new Float32Array(n + 1); for (let i = 0; i <= n; i++) times[i] = i / fps;
  const tracks = []; const tmp = new THREE.Object3D(); const q = new THREE.Quaternion();
  for (const { node, rec } of entries) {
    const P = new Float32Array((n + 1) * 3), Q = new Float32Array((n + 1) * 4), S = new Float32Array((n + 1) * 3); let qp = null;
    for (let i = 0; i <= n; i++) {
      pose(tmp, rec, times[i]); tmp.position.toArray(P, i * 3); tmp.scale.toArray(S, i * 3); q.setFromEuler(tmp.rotation);
      if (qp && qp.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // keep turning the short way between samples
      q.toArray(Q, i * 4); qp = (qp || new THREE.Quaternion()).copy(q);
    }
    tracks.push(new THREE.VectorKeyframeTrack(node.uuid + '.position', times, P), new THREE.QuaternionKeyframeTrack(node.uuid + '.quaternion', times, Q), new THREE.VectorKeyframeTrack(node.uuid + '.scale', times, S));
  }
  return new THREE.AnimationClip(name, length, tracks);
}
