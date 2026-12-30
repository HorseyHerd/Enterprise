// Keyframe animation for Enterprise 3D and Enterprise Engine: what can be animated, easing, evaluation and motion presets.
// Keys live on scene records: rec.keys = { position: [{ t, v, e }], rotation: [...], ... }
// t is the time in seconds, v the value at that time and e how it moves on to the next key (see EASINGS).
// Scene settings: doc.anim = { length (seconds), fps, loop }.
// Characters also have a pose channel (every joint's angles, see character.js), which keys like any other.
import * as THREE from 'three';
import { applyPose, cleanPose, clonePose, samePose, CHAR_MOTIONS, motionKeys, walkKeys } from './character.js';
import { kelvinColor } from './kelvin.js';

const D2R = Math.PI / 180;
const round = (v, d = 4) => { const f = 10 ** d; return Math.round(v * f) / f; };
const clamp01 = (u) => (u < 0 ? 0 : u > 1 ? 1 : u);
const copy = (v) => (Array.isArray(v) ? v.slice() : v && typeof v === 'object' ? clonePose(v) : v);

/** Everything that can have keys. get(rec): the value without animation. */
export const CHANNELS = {
  position: { label: 'Position', type: 'vec3', get: (r) => r.position || [0, 0, 0], set: (r, v) => { r.position = v.slice(); } },
  rotation: { label: 'Rotation', type: 'vec3', get: (r) => r.rotation || [0, 0, 0], set: (r, v) => { r.rotation = v.slice(); } },
  scale: { label: 'Scale', type: 'vec3', get: (r) => r.scale || [1, 1, 1], set: (r, v) => { r.scale = v.slice(); } },
  color: { label: 'Color', type: 'color', when: (r) => r.type === 'mesh', get: (r) => r.material?.color || '#cccccc', set: (r, v) => { r.material = { ...(r.material || {}), color: v }; } },
  opacity: { label: 'Opacity', type: 'number', min: 0, max: 1, when: (r) => r.type === 'mesh', get: (r) => r.material?.opacity ?? 1, set: (r, v) => { r.material = { ...(r.material || {}), opacity: v }; } },
  intensity: { label: 'Brightness', type: 'number', min: 0, when: (r) => r.type === 'light', get: (r) => r.light?.intensity ?? 1, set: (r, v) => { r.light = { ...(r.light || {}), intensity: v }; } },
  lightColor: { label: 'Light color', type: 'color', when: (r) => r.type === 'light' && !r.light?.kelvin, get: (r) => r.light?.color || '#ffffff', set: (r, v) => { r.light = { ...(r.light || {}), color: v }; } },
  kelvin: { label: 'Color temperature', type: 'number', min: 1000, max: 25000, when: (r) => r.type === 'light' && !!r.light?.kelvin, get: (r) => r.light?.kelvin ?? 6500, set: (r, v) => { r.light = { ...(r.light || {}), kelvin: Math.round(v) }; } },
  fov: { label: 'Field of view', type: 'number', min: 5, max: 150, when: (r) => r.type === 'camera', get: (r) => r.camera?.fov || 60, set: (r, v) => { r.camera = { ...(r.camera || {}), fov: v }; } },
  focus: { label: 'Focus distance', type: 'number', min: 0.05, max: 100000, when: (r) => r.type === 'camera' && !!r.camera?.dof && !r.camera?.focusOn, get: (r) => r.camera?.focus ?? 5, set: (r, v) => { r.camera = { ...(r.camera || {}), focus: v }; } },
  visible: { label: 'Visible', type: 'bool', get: (r) => r.visible !== false, set: (r, v) => { r.visible = !!v; } },
  pose: { label: 'Pose', type: 'pose', when: (r) => r.type === 'character', get: (r) => r.pose || {}, set: (r, v) => { r.pose = cleanPose(v); } },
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
function slope(keys, i, c, get = (k) => comp(k.v, c)) {
  if (i <= 0 || i >= keys.length - 1) return 0;
  const k0 = keys[i - 1], k1 = keys[i], k2 = keys[i + 1]; const h0 = k1.t - k0.t, h1 = k2.t - k1.t; if (h0 <= 0 || h1 <= 0) return 0;
  const y0 = get(k0), y1 = get(k1), y2 = get(k2); const d0 = (y1 - y0) / h0, d1 = (y2 - y1) / h1;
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
  if (type === 'pose') { // every joint's angles, each moving like a number
    const out = {}; const ue = e === 'smooth' ? 0 : ease(e, u); const u2 = u * u, u3 = u2 * u;
    for (const j of new Set([...Object.keys(k0.v || {}), ...Object.keys(k1.v || {})])) {
      const r = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const get = (k) => (k.v?.[j] ? +k.v[j][c] || 0 : 0); const y0 = get(k0), y1 = get(k1);
        r[c] = e === 'smooth' ? (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * h * slope(keys, i, c, get) + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * h * slope(keys, i + 1, c, get) : y0 + (y1 - y0) * ue;
      }
      out[j] = r;
    }
    return out;
  }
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
/** Frame rates for animation and video, film rates included: [frames a second, label]. */
export const FRAME_RATES = [[23.976, '23.976 (film for video)'], [24, '24 (film)'], [25, '25 (PAL)'], [29.97, '29.97 (NTSC)'], [30, '30'], [48, '48 (high frame rate film)'], [50, '50'], [59.94, '59.94'], [60, '60']];
/** The part of the animation that plays and loops, in seconds: anim.playStart to anim.playEnd (the whole length by default). */
export function playRange(st) {
  const len = Math.max(1e-3, st.length); let a = Math.max(0, Math.min(len, +st.playStart || 0)), b = st.playEnd == null ? len : Math.max(0, Math.min(len, +st.playEnd));
  if (b - a < 1e-3) { a = 0; b = len; } return [a, b];
}
export const snapTime = (t, fps) => round(Math.round(t * fps) / fps, 4);

/* ---------------- Editing keys ---------------- */
const SAME = 1e-3; // keys closer than this are the same key
const clean = (ch, v) => { const type = CHANNELS[ch]?.type; if (type === 'vec3') return [0, 1, 2].map((i) => round(comp(v, i))); if (type === 'number') return round(+v || 0); if (type === 'bool') return !!v; if (type === 'pose') return cleanPose(v); return v; };
/** Whether two channel values are the same (numbers within a hair). */
export function sameValue(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-4);
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-6;
  if (a && b && typeof a === 'object' && typeof b === 'object') return samePose(a, b);
  return a === b;
}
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
  else if (ch === 'kelvin') { if (o.isLight) o.color.copy(kelvinColor(v)); }
  else if (ch === 'fov') { if (o.isPerspectiveCamera) { o.fov = v; o.updateProjectionMatrix(); } }
  else if (ch === 'focus') { if (o.isCamera) o.userData.focus = v; } // a focus pull: renders read it (lens blur)
}
const PROPS = ['color', 'opacity', 'intensity', 'lightColor', 'kelvin', 'fov', 'focus'];
/** Pose the object as its keys say at time t (call after the record's own transform has been applied). */
export function applyAnimated(o, rec, t) {
  const K = rec.keys; const flags = (o.userData.animated ||= {});
  if (K) {
    if (K.position?.length) o.position.fromArray(evalChannel('position', K.position, t));
    if (K.rotation?.length) { const r = evalChannel('rotation', K.rotation, t); o.rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R); }
    if (K.scale?.length) o.scale.fromArray(evalChannel('scale', K.scale, t));
    if (K.visible?.length) o.visible = !!evalChannel('visible', K.visible, t); // keys decide (the record holds the value at the playhead)
    if (K.pose?.length && o.userData.joints) applyPose(o, evalChannel('pose', K.pose, t));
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
// Characters: walking, gestures and more (see character.js). Walks last `duration` seconds.
for (const [name, m] of Object.entries(CHAR_MOTIONS)) {
  MOTIONS[name] = { label: m.label, group: m.forward || /Loop$/.test(name) ? 'Character: walk and run' : 'Character', icon: m.icon, char: true, whole: !!m.whole,
    make: (b, c) => motionKeys(name, b.pose || {}, { c: c.rec?.character, length: c.length, position: b.position, rotation: b.rotation, duration: c.duration || 4 }) };
}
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
export const motionsFor = (rec) => {
  const list = Object.entries(MOTIONS).filter(([k, m]) => (m.char ? rec.type === 'character' : m.camera ? rec.type === 'camera' : rec.type !== 'camera' || k === 'shake') && (!m.when || m.when(rec)));
  return rec.type === 'character' ? [...list.filter(([, m]) => m.char), ...list.filter(([, m]) => !m.char)] : list; // a character's own motions first
};
/**
 * Add a motion preset's keys to a record, starting at time t0 (loops always start at 0).
 * It replaces keys of the same channels inside the time it covers. Returns { start, end }.
 */
export function applyMotion(rec, name, t0, c = {}) {
  const m = MOTIONS[name]; if (!m) throw new Error('Unknown motion: ' + name);
  const length = c.length || 5; const start = m.whole ? 0 : Math.max(0, t0);
  const b = { position: valueAt(rec, 'position', start), rotation: valueAt(rec, 'rotation', start), scale: valueAt(rec, 'scale', start), opacity: rec.type === 'mesh' ? valueAt(rec, 'opacity', start) : 1, pose: rec.type === 'character' ? valueAt(rec, 'pose', start) : null };
  if (rec.type === 'mesh' && b.opacity < 0.05) b.opacity = 1; // fading in to nothing would be invisible
  const keys = m.make(b, { length, target: c.target || [0, 0, 0], rec, duration: c.duration }); let end = start;
  for (const [ch, list] of Object.entries(keys)) {
    const t1 = start + Math.max(...list.map((k) => k[0]));
    if (rec.keys?.[ch]) rec.keys[ch] = rec.keys[ch].filter((k) => k.t < start - SAME || k.t > t1 + SAME);
    for (const [dt, v, e] of list) setKey(rec, ch, start + dt, v, e || 'smooth');
    end = Math.max(end, t1);
  }
  return { start, end };
}

/**
 * Steps for a character that match its position keys (it walks or runs as fast as the keys move it) and, with `turn`,
 * turn it to face the way it goes. Replaces the pose (and rotation) keys in that time. Returns how many pose keys it made.
 */
export function walkAlongPath(rec, { turn = true } = {}) {
  const pk = rec?.keys?.position; if (rec?.type !== 'character' || !pk || pk.length < 2) return 0;
  const t0 = pk[0].t, t1 = pk[pk.length - 1].t; if (t1 - t0 < 0.05) return 0;
  const r0 = valueAt(rec, 'rotation', t0);
  const w = walkKeys(rec.character, { t0, t1, posAt: (t) => evalChannel('position', pk, t), yaw0: r0[1], turn });
  const keep = (list) => (list || []).filter((k) => k.t < t0 - SAME || k.t > t1 + SAME);
  if (rec.keys.pose) rec.keys.pose = keep(rec.keys.pose);
  for (const k of w.pose) setKey(rec, 'pose', k.t, k.v);
  if (turn && w.yaw.length) {
    rec.keys.rotation = keep(rec.keys.rotation); let last = null;
    for (let i = 0; i < w.yaw.length; i++) { const k = w.yaw[i]; if (last == null || i === w.yaw.length - 1 || Math.abs(k.v - last) > 1.5) { setKey(rec, 'rotation', k.t, [r0[0], k.v, r0[2]]); last = k.v; } } // only where it turns
    if (!rec.keys.rotation.length) delete rec.keys.rotation;
  }
  return w.pose.length;
}

/**
 * Position keys for going through ground points ([x, z]) at a steady speed v (m/s): corners are rounded so it
 * keeps moving through them, it speeds up at the start and slows down at the end. y: the height it stays at.
 * Returns { keys: [{ t, v: [x, y, z] }], length (meters), duration (seconds) }; key times start at t0.
 */
export function pathKeys(points, { v = 1.35, t0 = 0, y = 0, radius = 0.5 } = {}) {
  const P = []; for (const p of points) if (!P.length || Math.hypot(p[0] - P[P.length - 1][0], p[1] - P[P.length - 1][1]) > 0.02) P.push([+p[0], +p[1]]);
  if (P.length < 2) return { keys: [], length: 0, duration: 0 };
  const pieces = []; let from = P[0]; // straight lines and arcs, each with its length and a point along it
  const line = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L > 1e-4) pieces.push({ L, at: (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u] }); };
  for (let i = 1; i < P.length - 1; i++) {
    const a = P[i - 1], c = P[i], b = P[i + 1]; const la = Math.hypot(c[0] - a[0], c[1] - a[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const da = [(c[0] - a[0]) / la, (c[1] - a[1]) / la], db = [(b[0] - c[0]) / lb, (b[1] - c[1]) / lb]; const th = Math.acos(Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1])));
    if (th < 0.17 || th > 2.6) { line(from, c); from = c; continue; } // nearly straight on, or a sharp turn (it stops and turns)
    const dT = Math.min(radius * Math.tan(th / 2), 0.45 * Math.min(la, lb)), r = dT / Math.tan(th / 2);
    const A = [c[0] - da[0] * dT, c[1] - da[1] * dT], B = [c[0] + db[0] * dT, c[1] + db[1] * dT]; const side = Math.sign(da[0] * db[1] - da[1] * db[0]);
    const C = [A[0] - da[1] * r * side, A[1] + da[0] * r * side], a0 = Math.atan2(A[1] - C[1], A[0] - C[0]);
    line(from, A); pieces.push({ L: r * th, arc: true, at: (u) => [C[0] + r * Math.cos(a0 + side * th * u), C[1] + r * Math.sin(a0 + side * th * u)] }); from = B;
  }
  line(from, P[P.length - 1]);
  const L = pieces.reduce((n, q) => n + q.L, 0); if (L < 1e-3) return { keys: [], length: 0, duration: 0 };
  const ta = Math.min(Math.max(0.4, Math.min(1.2, 0.25 + 0.15 * v)), L / v), T = L / v + ta, sa = (v * ta) / 2; // speeding up takes ta seconds (and slowing down)
  const timeAt = (sv) => (sv <= sa ? Math.sqrt((2 * ta * sv) / v) : sv >= L - sa ? T - Math.sqrt((2 * ta * Math.max(0, L - sv)) / v) : ta + (sv - sa) / v);
  const pointAt = (sv) => { let acc = 0; for (const q of pieces) { if (sv <= acc + q.L + 1e-9) return q.at(Math.max(0, Math.min(1, (sv - acc) / q.L))); acc += q.L; } return pieces[pieces.length - 1].at(1); };
  // keys inside the speed-up and slow-down and just past them (so smooth keys keep the speed steady), and through each arc
  const q8 = (v * ta) / 8, S = [0, q8, sa, sa + 4 * q8, L - sa - 4 * q8, L - sa, L - q8, L]; let acc = 0;
  for (const q of pieces) { S.push(acc); if (q.arc) for (const u of [0.5, 1]) S.push(acc + q.L * u); acc += q.L; }
  const list = [...new Set(S.map((x) => Math.max(0, Math.min(L, x))))].sort((x, w) => x - w).map((sv) => ({ sv, t: timeAt(sv) }));
  const keep = [list[0]]; for (const k of list.slice(1)) if (k.t - keep[keep.length - 1].t >= 0.08) keep.push(k); // none crowded closer than 0.08 s
  if (keep[keep.length - 1].sv !== L) { if (keep.length > 1 && T - keep[keep.length - 1].t < 0.08) keep.pop(); keep.push({ sv: L, t: T }); }
  const keys = keep.map(({ sv, t }) => { const p = pointAt(sv); return { t: round(t0 + t, 3), v: [round(p[0]), y, round(p[1])] }; });
  return { keys, length: L, duration: T };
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
    const J = node.userData.joints; if (!J || !rec.keys?.pose?.length) continue;
    // a posed character: every joint turns, and the hips move
    const e = new THREE.Euler(); const poses = []; for (let i = 0; i <= n; i++) poses.push(valueAt(rec, 'pose', times[i]));
    for (const [name, j] of Object.entries(J)) {
      const JQ = new Float32Array((n + 1) * 4); let jp = null;
      for (let i = 0; i <= n; i++) { const r = poses[i][name] || [0, 0, 0]; q.setFromEuler(e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R)); if (jp && jp.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); q.toArray(JQ, i * 4); jp = (jp || new THREE.Quaternion()).copy(q); }
      tracks.push(new THREE.QuaternionKeyframeTrack(j.uuid + '.quaternion', times, JQ));
      if (name === 'hips') { const HP = new Float32Array((n + 1) * 3); const rest = j.userData.rest; for (let i = 0; i <= n; i++) { const rt = poses[i].root || [0, 0, 0]; HP[i * 3] = rest.x + rt[0]; HP[i * 3 + 1] = rest.y + rt[1]; HP[i * 3 + 2] = rest.z + rt[2]; } tracks.push(new THREE.VectorKeyframeTrack(j.uuid + '.position', times, HP)); }
    }
  }
  return new THREE.AnimationClip(name, length, tracks);
}
