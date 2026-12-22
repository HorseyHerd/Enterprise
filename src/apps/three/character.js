// Characters for Enterprise 3D and Enterprise Engine: a jointed figure with body types and outfits, poses,
// ready-made poses, two-bone IK for hands and feet, and walking and running that keep the feet on the ground.
// The same walk makes motion presets in 3D (as keys) and moves characters in games (live).
//
// A pose is { jointName: [x, y, z] degrees, root: [x, y, z] meters }. With every joint at 0 the figure stands
// straight with its arms down, faces +Z, and its left is +X. Rotations are in each joint's own space:
//   hips, spine, chest, neck, head: X bends forward, Y turns left, Z leans right
//   upper arms: X swings back (negative swings forward), Z lifts sideways (left +, right −), Y twists
//   forearms: X bends the elbow (negative)    thighs: X swings back (negative lifts the leg), Z spreads (left +)
//   shins: X bends the knee (positive)        feet: X points the toes down (positive)
// root moves the hips (for crouching, sitting and jumping) without moving the object itself.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, u) => a + (b - a) * u;
const smoothstep = (a, b, x) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const frac = (x) => x - Math.floor(x);
const rnd = (v, d = 1000) => Math.round(v * d) / d;
const ZERO = [0, 0, 0];

/* ============================== Joints ============================== */
export const JOINTS = {
  hips: { label: 'Hips', parent: null },
  spine: { label: 'Lower back', parent: 'hips' },
  chest: { label: 'Chest', parent: 'spine' },
  neck: { label: 'Neck', parent: 'chest' },
  head: { label: 'Head', parent: 'neck' },
  upperArmL: { label: 'Left upper arm', parent: 'chest', twin: 'upperArmR' },
  lowerArmL: { label: 'Left forearm', parent: 'upperArmL', twin: 'lowerArmR' },
  handL: { label: 'Left hand', parent: 'lowerArmL', twin: 'handR' },
  upperArmR: { label: 'Right upper arm', parent: 'chest', twin: 'upperArmL' },
  lowerArmR: { label: 'Right forearm', parent: 'upperArmR', twin: 'lowerArmL' },
  handR: { label: 'Right hand', parent: 'lowerArmR', twin: 'handL' },
  upperLegL: { label: 'Left thigh', parent: 'hips', twin: 'upperLegR' },
  lowerLegL: { label: 'Left shin', parent: 'upperLegL', twin: 'lowerLegR' },
  footL: { label: 'Left foot', parent: 'lowerLegL', twin: 'footR' },
  upperLegR: { label: 'Right thigh', parent: 'hips', twin: 'upperLegL' },
  lowerLegR: { label: 'Right shin', parent: 'upperLegR', twin: 'lowerLegL' },
  footR: { label: 'Right foot', parent: 'lowerLegR', twin: 'footL' },
};
export const JOINT_NAMES = Object.keys(JOINTS);
/** Hands and feet can be dragged; the arm or leg follows (two-bone IK). */
export const LIMBS = {
  handL: { upper: 'upperArmL', lower: 'lowerArmL', arm: true, side: 1 },
  handR: { upper: 'upperArmR', lower: 'lowerArmR', arm: true, side: -1 },
  footL: { upper: 'upperLegL', lower: 'lowerLegL', arm: false, side: 1 },
  footR: { upper: 'upperLegR', lower: 'lowerLegR', arm: false, side: -1 },
};

/* ============================== Looks and bodies ============================== */
export const STYLES = {
  person: { label: 'Person', icon: 'user-round', colors: { skin: '#e0ac85', hair: '#3b2a20', top: '#4f86ff', bottom: '#2f3744', shoes: '#f1f1f1' } },
  mannequin: { label: 'Mannequin', icon: 'person-arms-spread', colors: { skin: '#dcc3a1', accent: '#a7845f' } },
  robot: { label: 'Robot', icon: 'bot', colors: { top: '#c9cfd8', bottom: '#4b525d', accent: '#3ad7ff' } },
};
/** What each look's colors are called. */
export const COLOR_LABELS = {
  person: { skin: 'Skin', hair: 'Hair', top: 'Top', bottom: 'Bottom', shoes: 'Shoes' },
  mannequin: { skin: 'Body', accent: 'Joints' },
  robot: { top: 'Body', bottom: 'Limbs', accent: 'Lights' },
};
export const BODIES = {
  adult: { label: 'Adult', height: 1.75, build: 0.5, head: 1, legs: 1, arms: 1 },
  tall: { label: 'Tall and slim', height: 1.9, build: 0.2, head: 0.95, legs: 1.07, arms: 1.03 },
  strong: { label: 'Strong', height: 1.85, build: 0.95, head: 0.93, legs: 1, arms: 1.02 },
  child: { label: 'Child', height: 1.25, build: 0.35, head: 1.4, legs: 0.86, arms: 0.95 },
  cartoon: { label: 'Cartoon', height: 1.2, build: 0.7, head: 2.1, legs: 0.72, arms: 0.86 },
};
const BODY_NUMS = ['height', 'build', 'head', 'legs', 'arms'];
export const SKIN_TONES = ['#f7dcc8', '#efc19d', '#e0ac85', '#c98d64', '#a66d45', '#7c4c2c', '#55331f'];
export const HAIR_COLORS = ['#1f1a17', '#3b2a20', '#6b4a2b', '#b07d4a', '#e3c27a', '#a8a8a8', '#c0392b'];
export const OUTFIT = {
  hair: { short: 'Short', long: 'Long', bun: 'Bun', none: 'None' },
  sleeves: { short: 'Short sleeves', long: 'Long sleeves' },
  legwear: { pants: 'Pants', shorts: 'Shorts', skirt: 'Skirt' },
};
/** A character's settings with every default filled in. */
export function characterOf(rec) {
  const c = rec?.character || rec || {}; const style = STYLES[c.style] ? c.style : 'person';
  const body = BODIES[c.body] || BODIES.adult; const nums = {}; for (const k of BODY_NUMS) nums[k] = Number.isFinite(+c[k]) && c[k] !== '' && c[k] != null ? +c[k] : body[k];
  return { hair: 'short', sleeves: 'short', legwear: 'pants', ...c, style, body: BODIES[c.body] ? c.body : 'adult', ...nums, colors: { ...STYLES[style].colors, ...(c.colors || {}) } };
}
/** New character settings: a look and a body type. */
export function newCharacter(style = 'person', body = 'adult', extra = {}) {
  const b = BODIES[body] || BODIES.adult; const nums = {}; for (const k of BODY_NUMS) nums[k] = b[k];
  return { style: STYLES[style] ? style : 'person', body: BODIES[body] ? body : 'adult', ...nums, hair: 'short', sleeves: 'short', legwear: 'pants', colors: { ...STYLES[STYLES[style] ? style : 'person'].colors }, ...extra };
}

/** Joint positions (meters, from each joint's parent) and part sizes for a character's body settings. */
export function rig(cIn) {
  const c = characterOf(cIn);
  const build = clamp(c.build, 0, 1), head = clamp(c.head, 0.6, 2.6), legs = clamp(c.legs, 0.5, 1.6), arms = clamp(c.arms, 0.6, 1.5);
  const w = 0.84 + 0.36 * build, wl = 0.9 + 0.22 * build; // width of the upper body and of the legs
  // an adult about 1 tall (scaled to the real height below)
  const ankle = 0.046, shin = 0.245 * legs, thigh = 0.245 * legs, drop = 0.035, hipW = 0.066 * (0.92 + 0.16 * build);
  const spine = 0.065, chest = 0.11, neckH = 0.125, neckLen = 0.048, headH = 0.13 * head;
  const shoulderW = 0.112 * w, shoulderY = 0.104, upperArm = 0.168 * arms, forearm = 0.145 * arms, hand = 0.095 * arms;
  const hipsY = ankle + shin + thigh + drop;
  const crown = hipsY + spine + chest + neckH + neckLen + headH * 0.8;
  const height = clamp(c.height, 0.3, 4), s = height / crown;
  const j = (x, y) => [x * s, y * s, 0];
  return {
    s, w, wl, height, headH: headH * s, bigHead: head >= 1.5,
    joints: {
      hips: j(0, hipsY), spine: j(0, spine), chest: j(0, chest), neck: j(0, neckH), head: j(0, neckLen),
      upperArmL: j(shoulderW, shoulderY), lowerArmL: j(0, -upperArm), handL: j(0, -forearm),
      upperArmR: j(-shoulderW, shoulderY), lowerArmR: j(0, -upperArm), handR: j(0, -forearm),
      upperLegL: j(hipW, -drop), lowerLegL: j(0, -thigh), footL: j(0, -shin),
      upperLegR: j(-hipW, -drop), lowerLegR: j(0, -thigh), footR: j(0, -shin),
    },
    len: { thigh: thigh * s, shin: shin * s, upperArm: upperArm * s, forearm: forearm * s, hand: hand * s, ankle: ankle * s, toe: 0.1 * s, heel: 0.04 * s, hipW: hipW * s, drop: drop * s, neckLen: neckLen * s, leg: (thigh + shin) * s },
  };
}

function makeJoints(R) {
  const J = {};
  for (const name of JOINT_NAMES) {
    const g = new THREE.Group(); g.name = name; g.userData.joint = name; g.position.fromArray(R.joints[name]); g.userData.rest = g.position.clone();
    J[name] = g; const p = JOINTS[name].parent; if (p) J[p].add(g);
  }
  return J;
}
/** A bare skeleton (no meshes) for working out poses. Cached per body. */
const skeletons = new Map();
export function skeletonFor(cIn) {
  const c = characterOf(cIn); const key = BODY_NUMS.map((k) => rnd(c[k])).join(',');
  let sk = skeletons.get(key);
  if (!sk) { const R = rig(c); sk = new THREE.Group(); const J = makeJoints(R); sk.add(J.hips); sk.userData.joints = J; sk.userData.rig = R; if (skeletons.size > 24) skeletons.clear(); skeletons.set(key, sk); }
  return sk;
}

/* ---------- Building the figure ---------- */
const PELVIS = [[0, -0.075], [0.05, -0.072], [0.082, -0.052], [0.094, -0.02], [0.091, 0.02], [0.083, 0.048], [0, 0.056]];
const ABDOMEN = [[0, -0.036], [0.072, -0.031], [0.082, 0], [0.08, 0.06], [0.079, 0.1], [0, 0.12]];
const CHEST = [[0, -0.02], [0.076, -0.016], [0.086, 0.02], [0.09, 0.06], [0.099, 0.094], [0.094, 0.112], [0.062, 0.127], [0.034, 0.133], [0, 0.135]];
const SKIRT = [[0.092, 0.025], [0.1, -0.04], [0.125, -0.14], [0.152, -0.235]];

/** A rounded body part made by spinning a side view (r, y pairs) around Y; depth flattens it front to back. */
function shell(profile, s, wide, depth, closed = true) {
  const pts = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r * s * wide, y * s))).getPoints(closed ? 30 : 12).map((p) => new THREE.Vector2(Math.max(closed ? 0 : 1e-4, p.x), p.y));
  if (closed) { pts[0].x = 0; pts[pts.length - 1].x = 0; }
  return new THREE.LatheGeometry(pts, 22).scale(1, 1, depth);
}
/** A rounded limb from y = 0 down to y = −len: r0 thick at the top, r1 at the bottom. */
function taper(len, r0, r1, seg = 14) {
  const phi = Math.asin(clamp((r1 - r0) / Math.max(len, 1e-6), -0.95, 0.95)); const pts = []; const N = 6;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * (phi + Math.PI / 2); pts.push(new THREE.Vector2(Math.max(0, r1 * Math.cos(a)), -len + r1 * Math.sin(a))); }
  for (let i = 0; i <= N; i++) { const a = phi + (i / N) * (Math.PI / 2 - phi); pts.push(new THREE.Vector2(Math.max(0, r0 * Math.cos(a)), r0 * Math.sin(a))); }
  const g = new THREE.LatheGeometry(pts, seg); g.normalizeNormals(); return g; // three.js leaves the last ring's normals unscaled
}
const ball = (r) => new THREE.SphereGeometry(r, 18, 12);
const blob = (rx, ry, rz) => new THREE.SphereGeometry(1, 24, 16).scale(rx, ry, rz);

function materialSet() {
  const cache = new Map();
  return (color, kind) => {
    const key = kind + (color || ''); let m = cache.get(key); if (m) return m;
    const c = new THREE.Color(color || '#cccccc');
    if (kind === 'metal') m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.7, roughness: 0.32 });
    else if (kind === 'glow') m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.8, roughness: 0.4 });
    else m = new THREE.MeshStandardMaterial({ color: c, roughness: { skin: 0.55, wood: 0.62, cloth: 0.86, skirt: 0.86, shoe: 0.45, hair: 0.72, eye: 0.25 }[kind] ?? 0.6, side: kind === 'skirt' ? THREE.DoubleSide : THREE.FrontSide });
    cache.set(key, m); return m;
  };
}

function addParts(J, R, c, rec) {
  const s = R.s, w = R.w, wl = R.wl, hh = R.headH, col = c.colors, S = (v) => v * s;
  const person = c.style === 'person', robot = c.style === 'robot', wood = c.style === 'mannequin';
  const mat = materialSet(); const cast = rec?.castShadow !== false, recv = rec?.receiveShadow !== false;
  const add = (j, geo, m, at, rot) => { const mesh = new THREE.Mesh(geo, m); if (at) mesh.position.set(at[0], at[1], at[2]); if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]); mesh.castShadow = cast; mesh.receiveShadow = recv; J[j].add(mesh); return mesh; };
  const skin = person ? mat(col.skin, 'skin') : wood ? mat(col.skin, 'wood') : mat(col.top, 'metal');
  const knob = wood ? mat(col.accent, 'wood') : robot ? mat(col.bottom, 'metal') : null; // ball joints (mannequin and robot)
  const top = person ? mat(col.top, 'cloth') : skin, bottom = person ? mat(col.bottom, 'cloth') : skin;
  const low = robot ? mat(col.bottom, 'metal') : skin; // forearms, hands and shins
  const shoe = person ? mat(col.shoes, 'shoe') : robot ? mat(col.bottom, 'metal') : skin;
  const longSleeves = person && c.sleeves === 'long', pants = !person || c.legwear === 'pants';

  // body
  add('hips', shell(PELVIS, s, wl, 0.72), person ? bottom : skin);
  add('spine', shell(ABDOMEN, s, w, 0.66), top);
  add('chest', shell(CHEST, s, w, 0.62), top);
  if (knob) { add('spine', ball(S(0.052) * w), knob); add('neck', ball(S(0.03) * w), knob); }
  if (robot) add('chest', new THREE.CylinderGeometry(S(0.024), S(0.024), S(0.012), 24).rotateX(Math.PI / 2), mat(col.accent, 'glow'), [0, S(0.068), S(0.056) * w]);
  if (person && c.legwear === 'skirt') add('hips', shell(SKIRT, s, wl, 0.82, false), mat(col.bottom, 'skirt'));
  const neckLen = R.len.neckLen + 0.22 * hh;
  add('neck', taper(neckLen, S(0.026) * w, S(0.03) * w), skin, [0, neckLen, 0]);

  // head
  const hc = [0, 0.3 * hh, 0.03 * hh];
  if (robot) {
    add('head', new RoundedBoxGeometry(0.74 * hh, 0.8 * hh, 0.82 * hh, 3, 0.16 * hh), skin, hc);
    add('head', new RoundedBoxGeometry(0.6 * hh, 0.15 * hh, 0.08 * hh, 2, 0.05 * hh), mat(col.accent, 'glow'), [0, 0.36 * hh, 0.42 * hh]);
  } else add('head', blob(0.37 * hh, 0.5 * hh, 0.45 * hh), skin, hc);
  if (person) {
    const er = (R.bigHead ? 0.072 : 0.05) * hh, ex = (R.bigHead ? 0.16 : 0.14) * hh;
    for (const sx of [1, -1]) add('head', ball(er), mat('#1d1a18', 'eye'), [sx * ex, 0.33 * hh, 0.43 * hh]);
    const hairM = mat(col.hair, 'hair');
    if (c.hair !== 'none') { const cap = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.56); cap.scale(0.395 * hh, 0.53 * hh, 0.48 * hh); add('head', cap, hairM, [0, hc[1] + 0.01 * hh, hc[2] - 0.02 * hh], [-0.42, 0, 0]); }
    if (c.hair === 'long') add('head', new RoundedBoxGeometry(0.74 * hh, 0.78 * hh, 0.22 * hh, 2, 0.1 * hh), hairM, [0, 0.12 * hh, -0.3 * hh]);
    if (c.hair === 'bun') add('head', ball(0.17 * hh), hairM, [0, 0.74 * hh, -0.24 * hh]);
  }

  for (const side of ['L', 'R']) {
    const ua = R.len.upperArm, fa = R.len.forearm, hand = R.len.hand, th = R.len.thigh, sh = R.len.shin;
    // arm
    add('upperArm' + side, ball(S(0.046) * w), person ? top : knob);
    add('upperArm' + side, taper(ua, S(0.037) * w, S(0.03) * w), longSleeves ? top : skin);
    if (person && !longSleeves) add('upperArm' + side, taper(ua * 0.5, S(0.041) * w, S(0.0365) * w), top);
    if (knob) add('lowerArm' + side, ball(S(0.031) * w), knob);
    add('lowerArm' + side, taper(fa, S(0.03) * w, S(0.022) * w), longSleeves ? top : low);
    if (knob) add('hand' + side, ball(S(0.024) * w), knob);
    add('hand' + side, blob(S(0.017) * w, hand * 0.5, S(0.03) * w), low, [0, -hand * 0.45, S(0.004)]);
    add('hand' + side, taper(S(0.038), S(0.011) * w, S(0.009) * w), low, [0, -S(0.012), S(0.02) * w], [-0.55, 0, 0]);
    // leg
    if (knob) add('upperLeg' + side, ball(S(0.056) * wl), knob);
    add('upperLeg' + side, taper(th, S(0.058) * wl, S(0.042) * wl), pants ? bottom : skin);
    if (person && c.legwear === 'shorts') add('upperLeg' + side, taper(th * 0.55, S(0.063) * wl, S(0.05) * wl), bottom);
    if (knob) add('lowerLeg' + side, ball(S(0.044) * wl), knob);
    add('lowerLeg' + side, taper(sh, S(0.044) * wl, S(0.029) * wl), person ? (pants ? bottom : skin) : low);
    if (knob) add('foot' + side, ball(S(0.03) * wl), knob);
    const fh = S(0.058); add('foot' + side, new RoundedBoxGeometry(S(0.06) * wl, fh, S(0.17), 2, S(0.018)), shoe, [0, -R.len.ankle + fh / 2, S(0.045)]);
  }
}

/** The three.js object for a character record. Its joints are in userData.joints. */
export function buildCharacter(rec) {
  const c = characterOf(rec); const R = rig(c);
  const root = new THREE.Group(); const J = makeJoints(R); root.add(J.hips);
  root.userData.joints = J; root.userData.rig = R; root.userData.isCharacter = true;
  addParts(J, R, c, rec);
  applyPose(root, rec?.pose);
  return root;
}
/** The joint a picked part belongs to. */
export function jointOf(obj) { for (let o = obj; o; o = o.parent) { if (o.userData?.joint) return o.userData.joint; if (o.userData?.isCharacter) return null; } return null; }

/* ============================== Poses ============================== */
export function clonePose(p) { const o = {}; if (p) for (const k in p) if (Array.isArray(p[k])) o[k] = p[k].slice(); return o; }
/** A pose with rounded numbers and without joints at rest. */
export function cleanPose(p) {
  const o = {}; if (!p) return o;
  for (const k of [...JOINT_NAMES, 'root']) { const v = p[k]; if (!Array.isArray(v)) continue; const d = k === 'root' ? 1e4 : 1e3; const r = [0, 1, 2].map((i) => rnd(+v[i] || 0, d)); if (r.some((x) => Math.abs(x) > 1 / d)) o[k] = r; }
  return o;
}
export function samePose(a, b, tol = 1e-3) {
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { const x = a?.[k] || ZERO, y = b?.[k] || ZERO; for (let i = 0; i < 3; i++) if (Math.abs((+x[i] || 0) - (+y[i] || 0)) > tol) return false; }
  return true;
}
/** The same pose, left and right swapped. */
export function mirrorPose(p) {
  const o = {};
  for (const k in p || {}) { const v = p[k]; if (!Array.isArray(v)) continue; if (k === 'root') { o.root = [-v[0], v[1], v[2]]; continue; } o[JOINTS[k]?.twin || k] = [v[0], -v[1], -v[2]]; }
  return o;
}
export function blendPose(a, b, u) {
  if (u <= 0) return clonePose(a); if (u >= 1) return clonePose(b);
  const o = {}; for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) { const x = a?.[k] || ZERO, y = b?.[k] || ZERO; o[k] = [lerp(x[0], y[0], u), lerp(x[1], y[1], u), lerp(x[2], y[2], u)]; }
  return o;
}
/** Put a pose on a character object (or a bare skeleton). */
export function applyPose(o, pose) {
  const J = o?.userData?.joints; if (!J) return;
  for (const name of JOINT_NAMES) { const r = pose?.[name]; if (r) J[name].rotation.set(r[0] * D2R, r[1] * D2R, r[2] * D2R); else J[name].rotation.set(0, 0, 0); }
  const h = J.hips; h.position.copy(h.userData.rest); const rt = pose?.root; if (rt) { h.position.x += +rt[0] || 0; h.position.y += +rt[1] || 0; h.position.z += +rt[2] || 0; }
}
/** The pose a character object shows now. */
export function readPose(o) {
  const J = o.userData.joints; const p = {};
  for (const n of JOINT_NAMES) { const r = J[n].rotation; p[n] = [r.x * R2D, r.y * R2D, r.z * R2D]; }
  const h = J.hips; p.root = [h.position.x - h.userData.rest.x, h.position.y - h.userData.rest.y, h.position.z - h.userData.rest.z];
  return cleanPose(p);
}
/** Angles (degrees) for the same rotation as `cur`, as close as possible to `prev` (no sudden flips between keys). */
export function nearEuler(prev, cur) {
  if (!prev) return cur.slice();
  const wrap = (a, p) => a + Math.round((p - a) / 360) * 360;
  const opts = [cur, [cur[0] + 180, 180 - cur[1], cur[2] + 180]].map((c) => c.map((a, i) => wrap(a, prev[i])));
  const cost = (c) => c.reduce((s, a, i) => s + Math.abs(a - prev[i]), 0);
  return cost(opts[1]) + 1e-6 < cost(opts[0]) ? opts[1] : opts[0];
}
/** Keep each joint's angles close to the previous pose's (for a series of poses that become keys). */
export function unwrapPose(prev, cur) { if (!prev) return cur; const o = { ...cur }; for (const k of JOINT_NAMES) if (cur[k] && prev[k]) o[k] = nearEuler(prev[k], cur[k]).map((v) => rnd(v)); return o; }

/* ============================== Two-bone IK ============================== */
const V = Array.from({ length: 10 }, () => new THREE.Vector3()); const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), M1 = new THREE.Matrix4();
/**
 * Turn a limb's upper and lower joints so its end (hand or foot joint) reaches `target`, with the elbow or knee
 * pointing toward `pole` (both in world space). `keep` (a world quaternion) sets the hand or foot's own turn.
 */
export function solveLimb(o, end, target, pole, keep) {
  const L = LIMBS[end], J = o.userData.joints; const U = J[L.upper], W = J[L.lower], E = J[end], P = U.parent;
  o.updateWorldMatrix(true, true);
  const a = W.position.length(), b = E.position.length();
  const t = P.worldToLocal(V[0].copy(target)); const sock = U.position;
  const d = V[1].subVectors(t, sock); let D = d.length(); if (D < 1e-6) { d.set(0, -1, 0); D = 1e-6; }
  const dn = V[2].copy(d).divideScalar(D); D = clamp(D, Math.abs(a - b) + 1e-4, (a + b) * 0.9999);
  const pl = P.worldToLocal(V[3].copy(pole)).sub(sock); const n = V[4].copy(pl).addScaledVector(dn, -pl.dot(dn));
  if (n.lengthSq() < 1e-10) { n.set(0, 0, L.arm ? -1 : 1); n.addScaledVector(dn, -n.dot(dn)); if (n.lengthSq() < 1e-10) n.set(0, L.arm ? -1 : 1, 0).addScaledVector(dn, -dn.y * (L.arm ? -1 : 1)); }
  n.normalize();
  const cosA = clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  const u = V[5].copy(dn).multiplyScalar(cosA).addScaledVector(n, sinA); // the upper bone's direction
  // the upper joint's frame: Y up along the bone, Z the front of the knee (legs) or away from the elbow (arms), X the hinge
  const Y = V[6].copy(u).negate(); const Z = V[7].copy(n).multiplyScalar(L.arm ? -1 : 1); Z.addScaledVector(Y, -Z.dot(Y)).normalize(); const X = V[8].crossVectors(Y, Z);
  M1.makeBasis(X, Y, Z); U.quaternion.setFromRotationMatrix(M1);
  const cosK = clamp((a * a + b * b - D * D) / (2 * a * b), -1, 1); const bend = Math.PI - Math.acos(cosK);
  W.rotation.set(L.arm ? -bend : bend, 0, 0);
  if (keep) { W.updateWorldMatrix(true, false); W.getWorldQuaternion(Q1); E.quaternion.copy(Q1.invert().multiply(keep)); }
  o.updateWorldMatrix(true, true);
}
/** Turn a hand around its own length so the palm faces `dir` (world space). */
export function turnPalm(o, end, dir) {
  const J = o.userData.joints, E = J[end], W = E.parent; o.updateWorldMatrix(true, true);
  const d = V[9].copy(dir).normalize().applyQuaternion(W.getWorldQuaternion(Q2).invert()); d.y = 0; if (d.lengthSq() < 1e-8) return; d.normalize();
  const px = end === 'handL' ? -1 : 1; // palms face the body when the arm hangs
  E.rotation.set(0, Math.atan2(-px * d.z, px * d.x), 0); o.updateWorldMatrix(true, true);
}

/* ---------- Pose recipes: angles for some joints, places for hands and feet ---------- */
/**
 * A pose from a recipe, for this character's body. recipe: { fk: pose or (k) => pose, root: [x, y, z] in heights or
 * (k) => meters, ik: (k) => ({ feet: { L, R }, hands: { L, R } }) } where each hand or foot is { at, pole, palm, pitch, yaw }
 * (or a function of k, worked out after the ones before it). k.at(joint, offset in heights) and k.loc(joint, [x, y, z] m) give places.
 */
export function makePose(cIn, recipe) {
  const c = characterOf(cIn); const sk = skeletonFor(c); const J = sk.userData.joints; const R = sk.userData.rig; const H = R.height;
  const k = {
    c, R, H, J,
    at: (j, off = ZERO) => J[j].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(off[0] * H, off[1] * H, off[2] * H)),
    loc: (j, p) => J[j].localToWorld(new THREE.Vector3(p[0], p[1], p[2])),
    v: (x, y, z) => new THREE.Vector3(x * H, y * H, z * H),
  };
  const fk = clonePose(typeof recipe.fk === 'function' ? recipe.fk(k) : recipe.fk);
  if (recipe.root) fk.root = typeof recipe.root === 'function' ? recipe.root(k) : recipe.root.map((v) => v * H);
  applyPose(sk, fk); sk.updateMatrixWorld(true);
  const ik = recipe.ik?.(k) || {};
  for (const side of Object.keys(ik.feet || {})) {
    const f = typeof ik.feet[side] === 'function' ? ik.feet[side](k) : ik.feet[side]; if (!f) continue; const end = 'foot' + side, sx = side === 'L' ? 1 : -1;
    const pole = f.pole || k.at('upperLeg' + side, [sx * 0.05, -0.2, 0.45]);
    solveLimb(sk, end, f.at, pole, Q1.setFromEuler(new THREE.Euler((f.pitch || 0) * D2R, (f.yaw || 0) * D2R * sx, 0)).clone());
  }
  for (const side of Object.keys(ik.hands || {})) {
    const f = typeof ik.hands[side] === 'function' ? ik.hands[side](k) : ik.hands[side]; if (!f) continue; const end = 'hand' + side, sx = side === 'L' ? 1 : -1;
    solveLimb(sk, end, f.at, f.pole || k.at('upperArm' + side, [sx * 0.15, -0.25, -0.25]));
    if (f.palm) turnPalm(sk, end, new THREE.Vector3(...f.palm)); else J[end].rotation.set((f.flex || 0) * D2R, 0, 0);
  }
  return readPose(sk);
}
/** Where a joint is (character space, meters) for a pose. */
export function jointPositions(cIn, pose) {
  const sk = skeletonFor(cIn); applyPose(sk, pose); sk.updateMatrixWorld(true); const out = {};
  for (const n of JOINT_NAMES) out[n] = sk.userData.joints[n].getWorldPosition(new THREE.Vector3()).toArray().map((v) => rnd(v, 1e4));
  return out;
}

/* ============================== Walking and running ============================== */
/** How a character walks or runs at speed v (m/s): seconds per stride (T), share of it a foot is down (beta), half the step (A). */
export function gaitParams(v, leg) {
  const k = Math.sqrt(leg / 0.86), vs = Math.max(0, v) / k; const run = smoothstep(1.9, 2.6, vs);
  const T = lerp(clamp(1.3 - 0.17 * vs, 0.86, 1.3), clamp(0.78 - 0.035 * (vs - 2.5), 0.58, 0.78), run) * k;
  const stride = Math.max(0, v) * T; const Amax = lerp(0.42, 0.5, run) * leg;
  let beta = lerp(0.6, 0.33, run); if (stride > 1e-6) beta = Math.max(0.18, Math.min(beta, (2 * Amax) / stride));
  return { run, T, beta, A: (beta * stride) / 2, lift: lerp(0.09, 0.32, run) * leg * Math.min(1, vs / 1.1 + 0.2) };
}
/** Standing at rest, breathing (t in seconds). It repeats every 7.6 seconds (two breaths and one look around). */
export const IDLE_PERIOD = 7.6;
export function idlePose(t = 0) {
  const u = frac(t / IDLE_PERIOD), b = Math.sin(4 * Math.PI * u), look = Math.sin(2 * Math.PI * u);
  return {
    root: [0, -0.003 + 0.0015 * b, 0], spine: [1 + 0.6 * b, 0, 0], chest: [-1.5 - 1.2 * b, 0, 0], neck: [1, 2 * look, 0], head: [2 + 0.8 * b, 5 * look, 0],
    upperArmL: [2, 0, 5 + 1.2 * b], lowerArmL: [-11, 0, 0], handL: [-5, 0, 0], upperArmR: [2, 0, -5 - 1.2 * b], lowerArmR: [-11, 0, 0], handR: [-5, 0, 0],
    upperLegL: [0, 4, 1.5], lowerLegL: [1, 0, 0], footL: [-1, -4, -1.5], upperLegR: [0, -4, -1.5], lowerLegR: [1, 0, 0], footR: [-1, 4, 1.5],
  };
}
/**
 * The pose for walking or running at speed v (m/s), ph (0–1) of the way through a stride (both feet once).
 * The feet stay planted on the ground while the body moves forward at v.
 */
export function gaitPose(cIn, ph, v, t = 0) {
  const c = characterOf(cIn); const sk = skeletonFor(c), J = sk.userData.joints, R = sk.userData.rig, Lg = R.len.leg, H = R.height;
  const g = gaitParams(v, Lg), run = g.run, moving = smoothstep(0.03, 0.4, v);
  if (moving <= 0) return cleanPose(idlePose(t));
  const two = 2 * Math.PI;
  const yaw = -lerp(5, 9, run) * Math.cos(two * ph), roll = lerp(3, 1.5, run) * Math.cos(two * (ph - g.beta / 2));
  const lean = lerp(2, 10, run) * Math.min(1, v / 1.3);
  const bob = Math.cos(2 * two * (ph - g.beta / 2));
  let dy = lerp(-0.022 * Lg + 0.012 * Lg * bob, -0.075 * Lg - 0.03 * Lg * bob, run);
  // where the feet go (character space)
  const feet = {};
  for (const side of ['L', 'R']) {
    const sx = side === 'L' ? 1 : -1, p = frac(ph + (side === 'L' ? 0 : 0.5)); let z, y = R.len.ankle, pitch;
    if (p < g.beta) { // on the ground, rolling from heel to toe
      const u = p / g.beta; z = g.A - 2 * g.A * u;
      pitch = run > 0.5 ? lerp(4, 0, smoothstep(0, 0.25, u)) + 32 * smoothstep(0.55, 1, u) ** 1.5 : -14 * (1 - smoothstep(0, 0.14, u)) + 28 * smoothstep(0.62, 1, u) ** 1.5;
      pitch *= moving;
      if (pitch > 0) y += R.len.toe * Math.sin(pitch * D2R) * 0.9; else y += R.len.heel * Math.sin(-pitch * D2R);
    } else { // swinging forward
      const u = (p - g.beta) / (1 - g.beta), e = (1 - Math.cos(Math.PI * u)) / 2; z = -g.A + 2 * g.A * e;
      y += g.lift * Math.sin(Math.PI * u ** 0.75) * moving; pitch = lerp(lerp(28, 34, run), -6, smoothstep(0, 0.85, u)) * moving;
    }
    feet[side] = { pos: new THREE.Vector3(sx * R.len.hipW * lerp(0.95, 0.72, run), y, z), pitch, yaw: lerp(6, 2, run) * sx };
  }
  // the hips go no higher than the legs can reach
  const sockY = R.joints.hips[1] - R.len.drop;
  for (const f of Object.values(feet)) { const reach = 0.995 * Lg; const dz = f.pos.z; if (Math.abs(dz) < reach) dy = Math.min(dy, f.pos.y + Math.sqrt(reach * reach - dz * dz) - sockY); }
  const armAmp = lerp(20, 42, run) * Math.min(1, v / 1.2 + 0.1) * moving;
  const swL = -Math.cos(two * (ph - 0.5)), swR = -Math.cos(two * ph); // +1: the arm is forward
  const elbow = lerp(14, 80, run), elbowSwing = lerp(12, 10, run);
  const pose = {
    root: [0, dy, 0], hips: [lean * 0.5, yaw * moving, roll * moving], spine: [lean * 0.4, -yaw * 0.8 * moving, -roll * 0.6 * moving], chest: [lean * 0.2, -yaw * 0.9 * moving, -roll * 0.3 * moving],
    neck: [-lean * 0.35, 0, 0], head: [-lean * 0.45 + 1, 0.7 * yaw * moving, 0],
    upperArmL: [-armAmp * swL + lerp(0, 6, run), 0, lerp(5, 11, run)], lowerArmL: [-(elbow + elbowSwing * Math.max(0, swL)), 0, 0], handL: [-6, 0, 0],
    upperArmR: [-armAmp * swR + lerp(0, 6, run), 0, -lerp(5, 11, run)], lowerArmR: [-(elbow + elbowSwing * Math.max(0, swR)), 0, 0], handR: [-6, 0, 0],
  };
  applyPose(sk, pose); sk.updateMatrixWorld(true);
  for (const side of ['L', 'R']) {
    const f = feet[side], sock = J['upperLeg' + side].getWorldPosition(V[9]);
    solveLimb(sk, 'foot' + side, f.pos, new THREE.Vector3(sock.x + (side === 'L' ? 0.05 : -0.05) * H, sock.y - 0.2 * H, sock.z + 0.5 * H), Q2.setFromEuler(new THREE.Euler(f.pitch * D2R, f.yaw * D2R, 0)).clone());
  }
  const out = readPose(sk);
  return moving < 1 ? cleanPose(blendPose(idlePose(t), out, moving)) : out;
}
/** Poses for the air (vy: going up or down, m/s). */
function airPose(vy) {
  const up = smoothstep(-2, 2, vy);
  return blendPose(
    { root: [0, 0, 0], spine: [4, 0, 0], upperArmL: [-25, 0, 45], lowerArmL: [-25, 0, 0], upperArmR: [-25, 0, -45], lowerArmR: [-25, 0, 0], upperLegL: [-20, 0, 4], lowerLegL: [25, 0, 0], footL: [15, 0, 0], upperLegR: [-8, 0, -4], lowerLegR: [15, 0, 0], footR: [20, 0, 0] },
    { root: [0, 0, 0], spine: [6, 0, 0], head: [-6, 0, 0], upperArmL: [-40, 0, 25], lowerArmL: [-40, 0, 0], upperArmR: [-40, 0, -25], lowerArmR: [-40, 0, 0], upperLegL: [-55, 0, 4], lowerLegL: [85, 0, 0], footL: [25, 0, 0], upperLegR: [-15, 0, -4], lowerLegR: [55, 0, 0], footR: [25, 0, 0] },
    up);
}
/**
 * Moves a character in a game by itself: stands, walks, runs and jumps from how it moves.
 * update(dt, { speed, grounded, vy }) returns the pose to show.
 */
export class CharacterAnimator {
  constructor(c) { this.c = characterOf(c); this.ph = 0; this.v = 0; this.t = 0; this.air = 0; this.land = 0; this.leg = rig(this.c).len.leg; this.H = rig(this.c).height; }
  update(dt, { speed = 0, grounded = true, vy = 0 } = {}) {
    dt = Math.min(0.1, Math.max(0, dt)); this.t += dt;
    this.v += (speed - this.v) * Math.min(1, dt * 9);
    const g = gaitParams(this.v, this.leg); this.ph = frac(this.ph + dt / g.T);
    let pose = gaitPose(this.c, this.ph, this.v, this.t);
    const wasAir = this.air > 0.5;
    this.air += ((grounded ? 0 : 1) - this.air) * Math.min(1, dt * (grounded ? 16 : 7));
    if (wasAir && this.air <= 0.5) this.land = 0.22; // just landed: bend the knees a moment
    if (this.air > 0.01) pose = blendPose(pose, airPose(vy), this.air);
    if (this.land > 0) {
      this.land = Math.max(0, this.land - dt); const s = Math.sin((this.land / 0.22) * Math.PI) * 0.8;
      pose = blendPose(pose, makePose(this.c, LAND_RECIPE), s);
    }
    return pose;
  }
}
const LAND_RECIPE = { fk: { spine: [14, 0, 0], head: [-10, 0, 0], upperArmL: [-25, 0, 20], lowerArmL: [-30, 0, 0], upperArmR: [-25, 0, -20], lowerArmR: [-30, 0, 0] }, root: [0, -0.08, 0], ik: (k) => ({ feet: { L: { at: k.v(0.064, 0.026, 0.02) }, R: { at: k.v(-0.064, 0.026, 0.02) } } }) };

/* ============================== Ready-made poses ============================== */
const STAND = { upperArmL: [3, 0, 6], lowerArmL: [-12, 0, 0], handL: [-4, 0, 0], upperArmR: [3, 0, -6], lowerArmR: [-12, 0, 0], handR: [-4, 0, 0], head: [2, 0, 0] };
const planted = (k, dx = 0, dzL = 0, dzR = 0, extra = {}) => ({ L: { at: new THREE.Vector3(k.R.len.hipW + dx * k.H, k.R.len.ankle, dzL * k.H), ...(extra.L || {}) }, R: { at: new THREE.Vector3(-k.R.len.hipW - dx * k.H, k.R.len.ankle, dzR * k.H), ...(extra.R || {}) } });
const outPole = (k, side, up = -0.25, back = -0.2) => k.at('upperArm' + side, [(side === 'L' ? 1 : -1) * 0.3, up, back]);
const sx = (side) => (side === 'L' ? 1 : -1);
const handsOnHips = (k) => Object.fromEntries(['L', 'R'].map((s) => [s, { at: k.at('hips', [sx(s) * 0.1, 0.005, -0.012]), pole: outPole(k, s, -0.12, -0.3) }]));
export const POSES = {
  stand: { label: 'Stand', icon: 'person-ellipse', recipe: { fk: STAND } },
  tpose: { label: 'T-pose', icon: 'person-arms-spread', recipe: { fk: { upperArmL: [0, 0, 90], upperArmR: [0, 0, -90] } } },
  walk: { label: 'Walk', icon: 'person-walking', gait: [0.05, 1.35] },
  run: { label: 'Run', icon: 'person-running', gait: [0.06, 4.5] },
  wave: { label: 'Wave', icon: 'hand', recipe: { fk: { ...STAND, chest: [0, -5, 0], head: [0, -8, 4] }, ik: (k) => ({ hands: { R: { at: k.at('upperArmR', [-0.13, 0.19, 0.04]), pole: k.at('upperArmR', [-0.4, -0.15, -0.05]), palm: [0, 0, 1] } } }) } },
  point: { label: 'Point', icon: 'pointer', recipe: { fk: { ...STAND, chest: [0, -8, 0], head: [0, -4, 0] }, ik: (k) => ({ hands: { R: { at: k.at('upperArmR', [-0.12, 0.06, 0.5]), pole: k.at('upperArmR', [-0.1, -0.4, 0]), palm: [-1, 0, 0] } } }) } },
  cheer: { label: 'Cheer', icon: 'party-popper', recipe: { fk: { chest: [-6, 0, 0], head: [-12, 0, 0] }, ik: (k) => ({ hands: { L: { at: k.at('upperArmL', [0.13, 0.3, 0.04]), pole: outPole(k, 'L', -0.05, -0.1), palm: [0, 0, 1] }, R: { at: k.at('upperArmR', [-0.13, 0.3, 0.04]), pole: outPole(k, 'R', -0.05, -0.1), palm: [0, 0, 1] } } }) } },
  hips: { label: 'Hands on hips', icon: 'user-round', recipe: { fk: { chest: [-3, 0, 0], head: [-2, 0, 0] }, ik: (k) => ({ hands: handsOnHips(k) }) } },
  hero: { label: 'Hero', icon: 'shield', recipe: { fk: { chest: [-7, 0, 0], head: [-6, 0, 0] }, ik: (k) => ({ feet: planted(k, 0.045, 0, 0, { L: { yaw: 10 }, R: { yaw: 10 } }), hands: handsOnHips(k) }) } },
  crossed: { label: 'Arms crossed', icon: 'x', recipe: { fk: { head: [-2, 0, 0] }, ik: (k) => ({ hands: { L: { at: k.at('chest', [-0.085, 0.045, 0.085]), pole: outPole(k, 'L', -0.2, 0) }, R: { at: k.at('chest', [0.085, 0.03, 0.07]), pole: outPole(k, 'R', -0.2, 0) } } }) } },
  think: { label: 'Thinking', icon: 'brain', recipe: { fk: { head: [6, 8, -6], neck: [3, 0, 0] }, ik: (k) => ({ hands: { R: (kk) => ({ at: kk.loc('head', [-0.02 * kk.H, -0.1 * kk.R.headH, 0.55 * kk.R.headH]), pole: kk.at('upperArmR', [-0.05, -0.3, 0.1]), palm: [1, 0.5, 0] }), L: (kk) => ({ at: kk.at('lowerArmR', [0.02, -0.005, 0.03]), pole: outPole(kk, 'L', -0.25, 0) }) } }) } },
  phone: { label: 'On the phone', icon: 'smartphone', recipe: { fk: { neck: [12, 0, 0], head: [16, 0, 0], spine: [3, 0, 0] }, ik: (k) => ({ hands: { L: { at: k.at('chest', [0.03, 0.02, 0.16]), pole: outPole(k, 'L', -0.3, -0.05), palm: [0, 1, 0] }, R: { at: k.at('chest', [-0.03, 0.02, 0.16]), pole: outPole(k, 'R', -0.3, -0.05), palm: [0, 1, 0] } } }) } },
  salute: { label: 'Salute', icon: 'hand', recipe: { fk: { ...STAND, chest: [-3, 0, 0], head: [-3, 0, 0] }, ik: (k) => ({ hands: { R: (kk) => ({ at: kk.loc('head', [-0.32 * kk.R.headH, 0.48 * kk.R.headH, 0.45 * kk.R.headH]), pole: kk.at('upperArmR', [-0.4, -0.05, 0]), palm: [0, -0.3, -1] }) } }) } },
  reach: { label: 'Reach up', icon: 'arrow-up', recipe: { fk: { ...STAND, chest: [-6, 0, -4], head: [-20, 0, 0] }, root: [0, 0.02, 0], ik: (k) => ({ feet: planted(k, 0, 0, 0, { L: { pitch: 30 }, R: { pitch: 30 } }), hands: { R: { at: k.at('upperArmR', [-0.04, 0.6, 0.04]), pole: outPole(k, 'R', 0, -0.1), palm: [0, 0, 1] } } }) } },
  push: { label: 'Push', icon: 'hand', recipe: { fk: { hips: [12, 0, 0], spine: [6, 0, 0], head: [-14, 0, 0] }, root: [0, -0.03, 0], ik: (k) => ({ feet: { L: { at: k.v(0.07, 0.026, 0.12) }, R: { at: k.v(-0.07, 0.026, -0.2), pitch: 30 } }, hands: { L: { at: k.at('upperArmL', [-0.02, 0.0, 0.34]), pole: outPole(k, 'L', -0.3, 0), palm: [0, 0, 1] }, R: { at: k.at('upperArmR', [0.02, 0.0, 0.34]), pole: outPole(k, 'R', -0.3, 0), palm: [0, 0, 1] } } }) } },
  fight: { label: 'Fighting stance', icon: 'swords', recipe: { fk: { hips: [0, 25, 0], spine: [4, -10, 0], chest: [4, -8, 0], head: [-6, -8, 0] }, root: [0, -0.04, 0], ik: (k) => ({ feet: { L: { at: k.v(0.075, 0.026, 0.11), yaw: 15 }, R: { at: k.v(-0.07, 0.026, -0.1), yaw: 35, pitch: 10 } }, hands: { L: (kk) => ({ at: kk.loc('head', [0.62 * kk.R.headH, -0.62 * kk.R.headH, 1.3 * kk.R.headH]), pole: kk.at('upperArmL', [0.1, -0.45, 0.06]), palm: [-1, 0, 0.3] }), R: (kk) => ({ at: kk.loc('head', [-0.7 * kk.R.headH, -0.55 * kk.R.headH, 0.72 * kk.R.headH]), pole: kk.at('upperArmR', [-0.1, -0.45, 0.06]), palm: [1, 0, 0.3] }) } }) } },
  crouch: { label: 'Crouch', icon: 'arrow-down', recipe: { fk: { spine: [24, 0, 0], chest: [10, 0, 0], neck: [-12, 0, 0], head: [-18, 0, 0] }, root: [0, -0.2, -0.03], ik: (k) => ({ feet: planted(k, 0.012, 0.03, -0.01, { R: { pitch: 18 } }), hands: { L: (kk) => ({ at: kk.at('lowerLegL', [0.0, 0.04, 0.04]), pole: outPole(kk, 'L', -0.2, -0.1) }), R: (kk) => ({ at: kk.at('lowerLegR', [0.0, 0.04, 0.04]), pole: outPole(kk, 'R', -0.2, -0.1) }) } }) } },
  sit: { label: 'Sit on a chair', icon: 'armchair', recipe: { fk: { spine: [-3, 0, 0], head: [4, 0, 0] }, root: (k) => [0, -k.R.len.thigh + 0.015 * k.H, 0], ik: (k) => ({ feet: { L: { at: new THREE.Vector3(k.R.len.hipW * 1.1, k.R.len.ankle, k.R.len.thigh) }, R: { at: new THREE.Vector3(-k.R.len.hipW * 1.1, k.R.len.ankle, k.R.len.thigh) } }, hands: { L: (kk) => ({ at: kk.at('lowerLegL', [0.0, 0.045, -0.08]), pole: outPole(kk, 'L', -0.3, -0.1), palm: [0, -1, 0] }), R: (kk) => ({ at: kk.at('lowerLegR', [0.0, 0.045, -0.08]), pole: outPole(kk, 'R', -0.3, -0.1), palm: [0, -1, 0] }) } }) } },
  floor: { label: 'Sit on the floor', icon: 'person-sitting', recipe: { fk: { spine: [-12, 0, 0], chest: [-4, 0, 0], head: [10, 0, 0] }, root: (k) => [0, 0.055 * k.H - (k.R.joints.hips[1] - k.R.len.drop), 0], ik: (k) => ({ feet: { L: { at: k.v(0.075, 0.08, 0.6), pitch: -70 }, R: { at: k.v(-0.075, 0.08, 0.6), pitch: -70 } }, hands: { L: { at: k.v(0.14, 0.015, -0.16), pole: outPole(k, 'L', 0, -0.3), palm: [0, -1, 0] }, R: { at: k.v(-0.14, 0.015, -0.16), pole: outPole(k, 'R', 0, -0.3), palm: [0, -1, 0] } } }) } },
  kneel: { label: 'Kneel', icon: 'arrow-down', recipe: { fk: { head: [3, 0, 0] }, root: (k) => [0, 0.035 * k.H + k.R.len.thigh - (k.R.joints.hips[1] - k.R.len.drop), 0], ik: (k) => ({ feet: { L: { at: new THREE.Vector3(k.R.len.hipW, k.R.len.ankle, k.R.len.thigh + 0.02 * k.H) }, R: { at: new THREE.Vector3(-k.R.len.hipW, 0.05 * k.H, -k.R.len.shin + 0.06 * k.H), pitch: 62, pole: k.v(-0.06, -0.3, 0.4) } }, hands: { L: (kk) => ({ at: kk.at('lowerLegL', [0.0, 0.045, -0.02]), pole: outPole(kk, 'L', -0.3, -0.1), palm: [0, -1, 0] }) } }) } },
  jump: { label: 'Jump', icon: 'arrow-up', recipe: { root: [0, 0.18, 0], fk: { spine: [6, 0, 0], head: [-10, 0, 0], upperArmL: [-10, 0, 140], lowerArmL: [-20, 0, 0], upperArmR: [-10, 0, -140], lowerArmR: [-20, 0, 0], upperLegL: [-70, 0, 6], lowerLegL: [110, 0, 0], footL: [30, 0, 0], upperLegR: [-15, 0, -4], lowerLegR: [95, 0, 0], footR: [35, 0, 0] } } },
  bow: { label: 'Bow', icon: 'arrow-down-right', recipe: { fk: { spine: [30, 0, 0], chest: [14, 0, 0], neck: [6, 0, 0], upperArmL: [-44, 0, 3], lowerArmL: [-8, 0, 0], upperArmR: [-44, 0, -3], lowerArmR: [-8, 0, 0] }, root: [0, -0.004, -0.035], ik: (k) => ({ feet: planted(k) }) } },
  dance: { label: 'Dance', icon: 'music', recipe: { fk: { hips: [0, 0, -6], spine: [0, 0, 5], chest: [0, -8, 4], head: [0, -10, 8] }, root: [0, -0.015, 0], ik: (k) => ({ feet: { L: { at: k.v(0.07, 0.026, 0.0) }, R: { at: k.v(-0.12, 0.05, 0.05), pitch: 35, yaw: 20 } }, hands: { R: { at: k.at('upperArmR', [-0.24, 0.3, 0.06]), pole: outPole(k, 'R', 0, -0.1), palm: [-1, 0, 0.3] }, L: (kk) => ({ at: kk.at('hips', [0.1, 0.005, -0.012]), pole: outPole(kk, 'L', -0.12, -0.3) }) } }) } },
};
/** A ready-made pose for a character's body. */
/** A ready-made pose from its name or its label ("sit", "Sit on a chair"), or null. */
export function poseName(s) { return findName(POSES, s); }
/** A character motion from its name or its label ("wave", "Wave hello"), or null. */
export function motionName(s) { return findName(CHAR_MOTIONS, s); }
function findName(table, s) {
  if (s == null || s === '') return null; if (table[s]) return s; const w = String(s).toLowerCase().replace(/[^a-z]/g, ''), keys = Object.keys(table), flat = (k) => table[k].label.toLowerCase().replace(/[^a-z]/g, '');
  return keys.find((k) => k.toLowerCase() === w) || keys.find((k) => flat(k) === w) || (w.length >= 3 ? keys.find((k) => flat(k).includes(w)) : null) || null;
}
export function presetPose(cIn, name) {
  const p = POSES[name]; if (!p) throw new Error('Unknown pose: ' + name);
  if (p.gait) return gaitPose(cIn, p.gait[0], p.gait[1]);
  return makePose(cIn, p.recipe);
}

/* ============================== Motions (become keys in 3D, play once in games) ============================== */
// make(base, k) returns keys as [[time, pose, easing], ...]; base is the pose the character has where the motion starts.
const ARM_R = ['upperArmR', 'lowerArmR', 'handR'], ARM_L = ['upperArmL', 'lowerArmL', 'handL'], ARMS = [...ARM_L, ...ARM_R], LEGS = ['upperLegL', 'lowerLegL', 'footL', 'upperLegR', 'lowerLegR', 'footR'];
const over = (base, pose, joints) => { const o = clonePose(base); for (const j of joints) { if (pose[j]) o[j] = pose[j].slice(); else delete o[j]; } return o; };
function seq(base, list) { let prev = null; return list.map(([t, p, e]) => { const v = unwrapPose(prev, cleanPose(p)); prev = v; return [t, v, e]; }); }
function loopKeys(len, period, perCycle, at) { const n = Math.max(1, Math.round(len / period)), T = len / n, out = []; for (let i = 0; i <= n * perCycle; i++) { const t = (i * T) / perCycle; out.push([rnd(t, 1e4), at(frac(i / perCycle), t), 'smooth']); } return out; }
export const CHAR_MOTIONS = {
  walk: { label: 'Walk forward', icon: 'person-walking', forward: 1.35 },
  run: { label: 'Run forward', icon: 'person-running', forward: 4.2 },
  walkLoop: { label: 'Walk in place', icon: 'person-walking', whole: true, make: (base, k) => loopKeys(k.length, gaitParams(1.35, rig(k.c).len.leg).T, 8, (ph) => gaitPose(k.c, ph, 1.35)) },
  runLoop: { label: 'Run in place', icon: 'person-running', whole: true, make: (base, k) => loopKeys(k.length, gaitParams(4.2, rig(k.c).len.leg).T, 8, (ph) => gaitPose(k.c, ph, 4.2)) },
  idle: { label: 'Idle (breathing)', icon: 'wind', whole: true, make: (base, k) => loopKeys(k.length, IDLE_PERIOD, 12, (u) => idlePose(u * IDLE_PERIOD)) },
  wave: { label: 'Wave hello', icon: 'hand', joints: [...ARM_R, 'chest', 'head'], make: (base, k) => { const up = (dx) => makePose(k.c, { fk: { ...base, chest: [0, -5, 0], head: [0, -8, 4] }, ik: (kk) => ({ hands: { R: { at: kk.at('upperArmR', [-0.13 + dx, 0.19, 0.04]), pole: kk.at('upperArmR', [-0.4, -0.15, -0.05]), palm: [0, 0, 1] } } }) }); return [[0, base], [0.35, up(0)], [0.6, up(-0.05)], [0.85, up(0.05)], [1.1, up(-0.05)], [1.35, up(0.05)], [1.6, up(0)], [2.0, base]]; } },
  nod: { label: 'Nod yes', icon: 'check', joints: ['head', 'neck'], make: (base) => { const h = (x) => ({ ...base, head: [x, 0, 0], neck: [x * 0.3, 0, 0] }); return [[0, base], [0.25, h(16)], [0.5, h(-4)], [0.75, h(14)], [1.0, h(-2)], [1.3, base]]; } },
  headShake: { label: 'Shake head no', icon: 'x', joints: ['head', 'neck'], make: (base) => { const h = (y) => ({ ...base, head: [2, y, 0], neck: [0, y * 0.3, 0] }); return [[0, base], [0.22, h(26)], [0.48, h(-26)], [0.74, h(22)], [1.0, h(-16)], [1.35, base]]; } },
  look: { label: 'Look around', icon: 'eye', joints: ['head', 'neck', 'chest'], make: (base) => { const h = (y) => ({ ...base, head: [0, y * 0.6, 0], neck: [0, y * 0.2, 0], chest: [0, y * 0.25, 0] }); return [[0, base], [0.8, h(60), 'inout'], [1.6, h(60), 'inout'], [2.5, h(-60), 'inout'], [3.3, h(-60), 'inout'], [4.0, base]]; } },
  clap: { label: 'Clap', icon: 'hand', joints: ARMS, make: (base, k) => { const c = (gap) => makePose(k.c, { fk: base, ik: (kk) => ({ hands: { L: { at: kk.at('chest', [gap, 0.0, 0.15]), pole: outPole(kk, 'L', -0.3, -0.1), palm: [-1, 0, 0] }, R: { at: kk.at('chest', [-gap, 0.0, 0.15]), pole: outPole(kk, 'R', -0.3, -0.1), palm: [1, 0, 0] } } }) }); const keys = [[0, base], [0.3, c(0.06)]]; for (let i = 0; i < 4; i++) keys.push([0.42 + i * 0.32, c(0.012), 'out'], [0.58 + i * 0.32, c(0.06)]); keys.push([1.9, base]); return keys; } },
  point: { label: 'Point', icon: 'pointer', joints: [...ARM_R, 'chest', 'head'], make: (base, k) => { const p = over(base, presetPose(k.c, 'point'), [...ARM_R, 'chest', 'head']); return [[0, base], [0.45, p, 'out'], [1.7, p], [2.2, base]]; } },
  cheer: { label: 'Cheer', icon: 'party-popper', make: (base, k) => { const up = presetPose(k.c, 'cheer'); const low = makePose(k.c, LAND_RECIPE); return [[0, base], [0.3, low], [0.55, { ...up, root: [0, 0.06 * k.H, 0] }, 'out'], [0.8, up, 'out'], [1.4, up], [1.9, base]]; } },
  bow: { label: 'Bow', icon: 'arrow-down-right', make: (base, k) => { const b = presetPose(k.c, 'bow'); return [[0, base, 'inout'], [0.7, b], [1.4, b, 'inout'], [2.1, base]]; } },
  jump: { label: 'Jump', icon: 'arrow-up', make: (base, k) => {
    const H = k.H, down = makePose(k.c, { fk: { ...LAND_RECIPE.fk, upperArmL: [30, 0, 10], upperArmR: [30, 0, -10] }, root: [0, -0.1, 0], ik: LAND_RECIPE.ik });
    const go = makePose(k.c, { fk: { spine: [4, 0, 0], upperArmL: [-60, 0, 30], lowerArmL: [-20, 0, 0], upperArmR: [-60, 0, -30], lowerArmR: [-20, 0, 0], footL: [30, 0, 0], footR: [30, 0, 0] }, root: [0, 0.06, 0] });
    const top = presetPose(k.c, 'jump'); top.root = [0, 0.3 * H, 0];
    const land = makePose(k.c, { fk: { spine: [6, 0, 0], upperArmL: [-30, 0, 35], upperArmR: [-30, 0, -35], lowerArmL: [-20, 0, 0], lowerArmR: [-20, 0, 0] }, ik: (kk) => ({ feet: planted(kk) }) });
    return [[0, base], [0.3, down, 'out'], [0.45, go, 'out'], [0.75, top, 'in'], [1.0, land, 'out'], [1.15, down, 'inout'], [1.55, base]];
  } },
  dance: { label: 'Dance', icon: 'music', whole: true, make: (base, k) => loopKeys(k.length, 1, 4, (u) => {
    const s = Math.sin(u * 2 * Math.PI), c2 = Math.cos(u * 4 * Math.PI);
    return makePose(k.c, { fk: { hips: [0, 0, 7 * s], spine: [4, 6 * s, -5 * s], chest: [0, 8 * s, -3 * s], head: [6 - 6 * c2, -6 * s, 5 * s] }, root: [0.02 * s, -0.022 - 0.014 * c2, 0], ik: (kk) => ({ feet: planted(kk, 0.03, 0, 0, { L: { pitch: Math.max(0, -s) * 25 }, R: { pitch: Math.max(0, s) * 25 } }), hands: { L: { at: kk.at('upperArmL', [0.14, -0.02 + 0.16 * Math.max(0, s), 0.12]), pole: outPole(kk, 'L', -0.3, -0.1), palm: [0, 0, 1] }, R: { at: kk.at('upperArmR', [-0.14, -0.02 + 0.16 * Math.max(0, -s), 0.12]), pole: outPole(kk, 'R', -0.3, -0.1), palm: [0, 0, 1] } } }) });
  }) },
  punch: { label: 'Punch', icon: 'swords', make: (base, k) => { const guard = presetPose(k.c, 'fight'); const hit = makePose(k.c, { fk: { hips: [0, 10, 0], spine: [4, -20, 0], chest: [4, -16, 0], head: [-6, 4, 0] }, root: [0, -0.04, 0], ik: (kk) => ({ feet: { L: { at: kk.v(0.075, 0.026, 0.11), yaw: 15 }, R: { at: kk.v(-0.07, 0.026, -0.1), yaw: 35, pitch: 10 } }, hands: { L: (k2) => ({ at: k2.loc('head', [0.25 * k2.R.headH, -0.15 * k2.R.headH, 1.5 * k2.R.headH]), pole: outPole(k2, 'L', -0.3, -0.05) }), R: { at: kk.at('upperArmR', [0.05, 0.05, 0.6]), pole: outPole(kk, 'R', -0.4, -0.1), palm: [0, -1, 0] } } }) }); return [[0, base], [0.35, guard, 'out'], [0.55, hit, 'out'], [0.75, guard], [1.0, hit, 'out'], [1.2, guard], [1.7, base]]; } },
  kick: { label: 'Kick', icon: 'zap', make: (base, k) => { const ready = makePose(k.c, { fk: { spine: [-4, 0, 0], upperArmL: [-20, 0, 30], upperArmR: [10, 0, -30], lowerArmL: [-40, 0, 0], lowerArmR: [-40, 0, 0] }, root: [0, -0.02, 0], ik: (kk) => ({ feet: planted(kk) }) }); const knee = { ...ready, upperLegR: [-85, 0, -2], lowerLegR: [100, 0, 0], footR: [20, 0, 0] }; const ext = { ...ready, spine: [-10, 0, 0], upperLegR: [-85, 0, -2], lowerLegR: [5, 0, 0], footR: [30, 0, 0] }; return [[0, base], [0.3, ready], [0.5, knee, 'out'], [0.65, ext, 'out'], [0.85, knee], [1.05, ready], [1.4, base]]; } },
  sitDown: { label: 'Sit down', icon: 'person-sitting', make: (base, k) => { const sit = presetPose(k.c, 'sit'); const mid = makePose(k.c, { fk: { spine: [28, 0, 0], head: [-16, 0, 0], upperArmL: [-30, 0, 8], upperArmR: [-30, 0, -8] }, root: (kk) => [0, -kk.R.len.thigh * 0.45, -0.03 * kk.H], ik: (kk) => ({ feet: { L: { at: new THREE.Vector3(kk.R.len.hipW * 1.05, kk.R.len.ankle, kk.R.len.thigh * 0.5) }, R: { at: new THREE.Vector3(-kk.R.len.hipW * 1.05, kk.R.len.ankle, kk.R.len.thigh * 0.5) } } }) }); return [[0, base, 'inout'], [0.6, mid, 'out'], [1.3, sit]]; } },
  standUp: { label: 'Stand up', icon: 'arrow-up', make: (base, k) => { const stand = presetPose(k.c, 'stand'); const mid = makePose(k.c, { fk: { spine: [32, 0, 0], head: [-18, 0, 0], upperArmL: [-30, 0, 8], upperArmR: [-30, 0, -8] }, root: (kk) => [0, -kk.R.len.thigh * 0.5, 0.02 * kk.H], ik: (kk) => ({ feet: { L: { at: new THREE.Vector3(kk.R.len.hipW * 1.05, kk.R.len.ankle, kk.R.len.thigh * 0.55) }, R: { at: new THREE.Vector3(-kk.R.len.hipW * 1.05, kk.R.len.ankle, kk.R.len.thigh * 0.55) } } }) }); return [[0, base, 'in'], [0.6, mid, 'out'], [1.3, stand]]; } },
};
/**
 * Keys for a character motion: { pose: [[t, pose, e]], position?: [[t, [x, y, z], e]] }.
 * ctx: { c (character settings), length (seconds, for loops), position, rotation (degrees), duration (for walks) }
 */
export function motionKeys(name, base, ctx) {
  const m = CHAR_MOTIONS[name]; if (!m) throw new Error('Unknown motion: ' + name);
  const c = characterOf(ctx.c); const k = { c, H: rig(c).height, length: ctx.length || 5 };
  if (m.forward) { // walk or run straight ahead: steps that match the distance
    // speed up for `ramp` seconds, walk at v, slow down at the end (the keys ease in and out the same way)
    const dur = Math.max(1.5, ctx.duration || 4), v = m.forward, ramp = Math.min(0.5, dur / 4), yaw = (ctx.rotation?.[1] || 0) * D2R, p0 = ctx.position || [0, 0, 0];
    const dir = [Math.sin(yaw), 0, Math.cos(yaw)], at = (d) => p0.map((x, i) => rnd(x + dir[i] * d, 1e4));
    const dRamp = (v * ramp) / 3, total = v * (dur - 2 * ramp) + 2 * dRamp;
    const dist = (t) => (t <= 0 ? 0 : t < ramp ? dRamp * (t / ramp) ** 3 : t < dur - ramp ? dRamp + v * (t - ramp) : t < dur ? total - dRamp * (1 - (t - dur + ramp) / ramp) ** 3 : total);
    const w = walkKeys(c, { t0: 0, t1: dur, posAt: (t) => at(dist(t)), turn: false });
    return { pose: w.pose.map((x) => [x.t, x.v]), position: [[0, at(0), 'in'], [ramp, at(dRamp), 'linear'], [rnd(dur - ramp, 1e4), at(total - dRamp), 'out'], [dur, at(total)]] };
  }
  const keys = m.make(clonePose(base), k);
  return { pose: seq(base, m.joints ? keys.map(([t, p, e]) => [t, over(base, p, m.joints), e]) : keys) };
}

/* ============================== Walking along a path ============================== */
/**
 * Steps that match how a character moves between t0 and t1. posAt(t): where it is (world, meters).
 * Returns { pose: [{ t, v, e }], yaw: [{ t, v }] } where yaw is the direction it walks (degrees) when `turn`.
 */
export function walkKeys(cIn, { t0, t1, posAt, yaw0 = 0, turn = true }) {
  const c = characterOf(cIn); const leg = rig(c).len.leg; const dt = 1 / 60; const n = Math.max(1, Math.ceil((t1 - t0) / dt));
  const P = []; for (let i = 0; i <= n; i++) { const t = Math.min(t1, t0 + i * dt); P.push({ t, p: posAt(t) }); }
  // speed along the ground, smoothed over ±0.08 s
  const win = 5; const speed = P.map((s, i) => { const a = P[Math.max(0, i - win)], b = P[Math.min(n, i + win)]; const T = b.t - a.t; return T > 0 ? Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) / T : 0; });
  let ph = 0, yaw = yaw0, lastStep = -1, lastT = -1; const pose = [], yawK = []; let prev = null;
  for (let i = 0; i <= n; i++) {
    const { t } = P[i], v = speed[i]; const g = gaitParams(v, leg);
    if (i) ph += dt / g.T;
    if (turn && v > 0.15) { const j = Math.min(n, i + 3), a = P[Math.max(0, i - 3)]; const dx = P[j].p[0] - a.p[0], dz = P[j].p[2] - a.p[2]; if (Math.hypot(dx, dz) > 1e-4) { let target = Math.atan2(dx, dz) * R2D; target += Math.round((yaw - target) / 360) * 360; yaw += (target - yaw) * Math.min(1, dt / 0.15); } }
    const step = Math.floor(ph * 8);
    if (i === 0 || i === n || step !== lastStep || (v < 0.1 && t - lastT > 0.3)) {
      lastStep = step; lastT = t; const v2 = unwrapPose(prev, gaitPose(c, ph, v, t - t0)); prev = v2;
      pose.push({ t: rnd(t, 1e4), v: v2 }); if (turn) yawK.push({ t: rnd(t, 1e4), v: rnd(yaw, 100) });
    }
  }
  return { pose, yaw: yawK };
}
