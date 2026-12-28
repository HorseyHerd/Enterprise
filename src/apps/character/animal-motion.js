// Enterprise Character: how four-legged animals stand, breathe, walk, trot, run, sit and lie down. The body
// moves first (bobbing, swaying, the head nodding, the tail swinging); then each leg is bent so its paw or hoof
// lands where it should: planted on the ground while it carries the animal, lifted and folded while it swings
// forward. Every leg is solved on its own each frame, so the feet stay on the ground for any leg length.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => t * t * (3 - 2 * t);
/** The poses and motions an animal can show. */
export const ANIMAL_POSES = [['bind', 'Shaping pose'], ['stand', 'Stand'], ['idle', 'Breathing'], ['walk', 'Walk'], ['trot', 'Trot'], ['run', 'Run'], ['sit', 'Sit'], ['lie', 'Lie down']];
const MOVING = new Set(['idle', 'walk', 'trot', 'run']);
export const animalMoves = (name) => MOVING.has(name);

// Each gait: how long a foot is on the ground (share of the loop), how far it steps and lifts (in leg lengths),
// when each foot starts its step, and how much the body bobs, pitches and sways.
const GAITS = {
  walk: { period: 0.95, duty: 0.64, stride: 0.5, lift: 0.1, off: { LH: 0, LF: 0.25, RH: 0.5, RF: 0.75 }, bob: 0.012, pitch: 0, spine: 0, sway: 3, nod: 3.5, flexF: 75, flexH: 55, tail: 7 },
  trot: { period: 0.6, duty: 0.42, stride: 0.8, lift: 0.15, off: { LF: 0, RH: 0, RF: 0.5, LH: 0.5 }, bob: 0.022, pitch: 0, spine: 0, sway: 1.5, nod: 2, flexF: 105, flexH: 75, tail: 5 },
  run: { period: 0.45, duty: 0.32, stride: 1.3, lift: 0.2, off: { LH: 0, RH: 0.1, LF: 0.45, RF: 0.55 }, bob: 0.045, pitch: 6, spine: 8, sway: 1, nod: 5, flexF: 115, flexH: 85, tail: 4 },
};
/** Seconds per loop of a motion: big animals step more slowly (by the square root of their size). */
export function animalCycle(name, marks) {
  const k = Math.sqrt(clamp((marks?.Hs || 0.6) / 0.6, 0.15, 12));
  return GAITS[name] ? GAITS[name].period * k : name === 'idle' ? 6.4 : 1;
}

/* ---------- 2D helpers: a leg bends in its own side plane; vectors are [up, forward] ---------- */
const rot = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
const ang = (u, v) => Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
const unit = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

const cache = new WeakMap();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
/** What the poser needs to know about a skeleton, worked out once from its rest pose. */
function rigOf(bones) {
  let r = cache.get(bones); if (r) return r;
  const by = new Map(bones.map((b) => [b.name, b]));
  const restChar = new Map(); // each bone's rest position in the character's own space (the leg chains have no turn at rest)
  const posOf = (b) => { if (restChar.has(b)) return restChar.get(b); const p = b.userData.rest.clone(); if (b.parent && b.parent.isBone) p.add(posOf(b.parent)); restChar.set(b, p); return p; };
  const legs = [];
  for (const L of ['L', 'R']) for (const [fh, names, parent] of [['F', ['frontUpper', 'frontLower', 'frontFoot', 'frontToes'], 'scapula' + L], ['H', ['thigh', 'shin', 'hindFoot', 'hindToes'], 'hips']]) {
    const b = names.map((n) => by.get(n + L)); const pb = by.get(parent); if (b.some((x) => !x) || !pb) continue;
    const v = [b[1], b[2], b[3]].map((x) => [x.userData.rest.y, x.userData.rest.z]);
    legs.push({ id: L + fh, front: fh === 'F', side: L, bones: b, parent: pb, A: [b[0].userData.rest.y, b[0].userData.rest.z], u: v.map(unit), l: v.map((x) => Math.hypot(x[0], x[1])), paw: posOf(b[3]).clone() });
  }
  const tail = []; for (let i = 1; i <= 8; i++) { const t = by.get('tail' + i); if (t) tail.push(t); }
  r = { by, legs, tail, hips: by.get('hips'), restChar };
  cache.set(bones, r); return r;
}

const qTmp = new THREE.Quaternion(), qB = new THREE.Quaternion(), eTmp = new THREE.Euler();
/** Turns a bone by Euler angles (degrees) on top of its own rest turn. */
function turn(b, ex, ey = 0, ez = 0) {
  if (!b) return;
  const bind = b.userData.bind || [0, 0, 0];
  qB.setFromEuler(eTmp.set(bind[0] * D2R, bind[1] * D2R, bind[2] * D2R));
  qTmp.setFromEuler(eTmp.set(ex * D2R, ey * D2R, ez * D2R));
  b.quaternion.copy(qB).multiply(qTmp);
}
function rest(bones) {
  for (const b of bones) { const bind = b.userData.bind || [0, 0, 0]; b.quaternion.setFromEuler(eTmp.set(bind[0] * D2R, bind[1] * D2R, bind[2] * D2R)); b.position.copy(b.userData.rest); }
}

const vW = new THREE.Vector3(), qP = new THREE.Quaternion(), qR = new THREE.Quaternion(), zAx = new THREE.Vector3();
/** A leg's parent's forward pitch relative to the character (radians, nose-down positive). */
function pitchOf(parent, rootObj) {
  parent.getWorldQuaternion(qP); if (rootObj) { rootObj.getWorldQuaternion(qR); qP.premultiply(qR.invert()); }
  zAx.set(0, 0, 1).applyQuaternion(qP); return Math.atan2(-zAx.y, zAx.z);
}
/**
 * Bends a leg so its paw joint reaches T (character space). low: the wanted direction of the lowest long bone
 * (carpus or hock down to the paw joint) in character space, as [up, forward]; toe: extra turn of the toes.
 */
function reach(leg, T, low, toe, rootObj) {
  if (rootObj) vW.copy(T).applyMatrix4(rootObj.matrixWorld); else vW.copy(T);
  leg.parent.worldToLocal(vW);
  const q = pitchOf(leg.parent, rootObj);
  const t = [vW.y, vW.z], m = rot(low, -q);
  const l1 = leg.l[0], l2 = leg.l[1], l3 = leg.l[2];
  const C = [t[0] - m[0] * l3, t[1] - m[1] * l3];
  let dx = C[0] - leg.A[0], dz = C[1] - leg.A[1]; let d = Math.hypot(dx, dz) || 1e-6;
  const dMax = (l1 + l2) * 0.998, dMin = Math.abs(l1 - l2) * 1.05 + 1e-5;
  if (d > dMax) { dx *= dMax / d; dz *= dMax / d; d = dMax; } else if (d < dMin) { dx *= dMin / d; dz *= dMin / d; d = dMin; }
  const u = [dx / d, dz / d];
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const b1 = rot(u, leg.front ? a : -a); // the elbow bends backward, the stifle forward
  const B = [leg.A[0] + b1[0] * l1, leg.A[1] + b1[1] * l1], Cc = [leg.A[0] + dx, leg.A[1] + dz];
  const b2 = unit([Cc[0] - B[0], Cc[1] - B[1]]), b3 = unit([t[0] - Cc[0], t[1] - Cc[1]]);
  const t1 = ang(leg.u[0], b1), t2 = ang(leg.u[1], b2) - t1, t3 = ang(leg.u[2], b3) - t1 - t2;
  const t4 = -q - t1 - t2 - t3 + toe;
  const [b0, bb1, bb2, bb3] = leg.bones;
  b0.quaternion.setFromAxisAngle(X, t1); bb1.quaternion.setFromAxisAngle(X, t2); bb2.quaternion.setFromAxisAngle(X, t3); bb3.quaternion.setFromAxisAngle(X, t4);
}

/**
 * Poses an animal's skeleton (bones made like the viewer's: userData.bind and userData.rest). name: a pose or
 * motion from ANIMAL_POSES; t: seconds into the motion; marks: the animal's marks (for its size).
 */
export function poseAnimal(bones, name, t = 0, marks = {}) {
  if (!bones?.length) return;
  rest(bones);
  if (name === 'bind' || name === 'stand') return;
  const R = rigOf(bones); const by = R.by; const rootObj = bones[0].parent || null;
  const legLen = R.legs.length ? R.legs.reduce((s, g) => s + g.l[0] + g.l[1] + g.l[2], 0) / R.legs.length : 0.5;
  const tailAll = (fn) => R.tail.forEach((b, i) => fn(b, i));
  const update = () => { if (rootObj) rootObj.updateMatrixWorld(true); else bones[0].updateMatrixWorld(true); };
  const hoof = !!marks.hoof;

  if (name === 'idle') {
    const breathe = Math.sin((2 * Math.PI * t) / 3.2);
    turn(by.get('chest'), 0.8 * breathe); turn(by.get('spine'), -0.4 * breathe);
    turn(by.get('neck'), 2 * Math.sin((2 * Math.PI * t) / 7.1), 0, 0);
    turn(by.get('head'), 3 * Math.sin((2 * Math.PI * t) / 6.4 + 1), 9 * Math.sin((2 * Math.PI * t) / 9.3), 2 * Math.sin((2 * Math.PI * t) / 11));
    tailAll((b, i) => turn(b, 0, 6 * Math.sin((2 * Math.PI * t) / 4.1 - i * 0.45), 0));
    const flick = (ph) => { const x = ((t + ph) % 5.3) - 0.25; return 14 * Math.exp(-(x * x) / 0.004); };
    turn(by.get('earL'), -flick(0), 0, flick(0) * 0.5); turn(by.get('earR'), -flick(2.6), 0, -flick(2.6) * 0.5);
    update();
    for (const leg of R.legs) reach(leg, leg.paw, leg.u[2], 0, rootObj);
    return;
  }

  const g = GAITS[name];
  if (g) {
    const T = animalCycle(name, marks); const ph = (t / T) % 1;
    const hips = R.hips;
    const bob = name === 'run' ? g.bob * legLen * Math.sin(2 * Math.PI * ph) : -g.bob * legLen * Math.cos(4 * Math.PI * ph);
    hips.position.y += bob;
    turn(hips, g.pitch * Math.sin(2 * Math.PI * ph + 0.6), g.sway * Math.sin(2 * Math.PI * ph), 1.2 * Math.sin(2 * Math.PI * ph));
    turn(by.get('spine'), g.spine * Math.sin(2 * Math.PI * ph), -g.sway * 0.6 * Math.sin(2 * Math.PI * ph));
    turn(by.get('chest'), -g.spine * 0.7 * Math.sin(2 * Math.PI * ph), -g.sway * 0.6 * Math.sin(2 * Math.PI * ph));
    const nod = (hoof ? 1.4 : 0.8) * g.nod * Math.sin(4 * Math.PI * ph + 0.5);
    turn(by.get('neck'), nod * 0.6); turn(by.get('head'), nod * 0.4 - g.pitch * 0.5 * Math.sin(2 * Math.PI * ph + 0.6));
    tailAll((b, i) => turn(b, (name === 'run' ? -4 : 0) + 2 * Math.sin(4 * Math.PI * ph - i * 0.5), g.tail * Math.sin(2 * Math.PI * ph - i * 0.55), 0));
    update();
    const S = g.stride * legLen, lift = g.lift * legLen;
    for (const leg of R.legs) {
      const p = (ph + (g.off[leg.id] ?? 0)) % 1;
      let z, y = 0, flex = 0;
      if (p < g.duty) { const u = p / g.duty; z = S / 2 - S * u; }
      else {
        const u = (p - g.duty) / (1 - g.duty);
        z = -S / 2 + S * smooth(u); y = lift * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 1.2);
        flex = (leg.front ? g.flexF : g.flexH) * D2R * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 1.3);
      }
      const target = leg.paw.clone(); target.y += y; target.z += z;
      reach(leg, target, rot(leg.u[2], flex), flex * (leg.front ? 0.6 : 0.4), rootObj);
    }
    return;
  }

  const hipsY = R.hips.userData.rest.y;
  if (name === 'sit') {
    // the rump goes down near the ground; the body tips up about the hips until the front legs stand straight
    const drop = Math.max(0, hipsY - 0.24 * legLen - 0.02);
    R.hips.position.y -= drop;
    const front = R.legs.filter((g2) => g2.front);
    const want = front.length ? front[0].paw.y + (front[0].l[0] + front[0].l[1] + front[0].l[2]) * 0.985 : 0;
    let lo = 0, hi = 75; // degrees of tip
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2; turn(R.hips, -mid); update();
      const sh = front[0]?.bones[0].getWorldPosition(new THREE.Vector3()); if (rootObj && sh) rootObj.worldToLocal(sh);
      if (!sh || sh.y < want) lo = mid; else hi = mid;
    }
    const tip = (lo + hi) / 2;
    turn(R.hips, -tip); turn(by.get('neck'), tip * 0.55); turn(by.get('head'), tip * 0.3);
    tailAll((b, i) => turn(b, i === 0 ? tip + 25 : -4, 0, 0));
    update();
    for (const leg of R.legs) {
      if (leg.front) { reach(leg, leg.paw, leg.u[2], 0, rootObj); continue; }
      // the hind leg folds: the hock rests on the ground behind the hip, the foot lies flat pointing forward
      const hip = leg.bones[0].getWorldPosition(new THREE.Vector3()); if (rootObj) rootObj.worldToLocal(hip);
      const hockGround = 0.035 * legLen;
      const target = new THREE.Vector3(leg.paw.x, leg.paw.y, hip.z - 0.12 * legLen + leg.l[2]);
      target.y = Math.max(leg.paw.y, hockGround * 0.6);
      reach(leg, target, [0.08, 1], 0, rootObj);
    }
    return;
  }
  if (name === 'lie') {
    // lying on the chest and belly, front legs stretched forward on the ground, hind legs folded at the sides
    const chestLow = (marks.chestY ?? hipsY * 0.7);
    const drop = Math.max(0, chestLow - 0.04 * legLen);
    R.hips.position.y -= drop;
    turn(R.hips, -3); turn(by.get('neck'), -6); turn(by.get('head'), 4);
    tailAll((b, i) => turn(b, i === 0 ? 35 : -3, i === 0 ? 20 : 6, 0));
    update();
    for (const leg of R.legs) {
      const top = leg.bones[0].getWorldPosition(new THREE.Vector3()); if (rootObj) rootObj.worldToLocal(top);
      const ground = Math.max(leg.paw.y, 0.02 * legLen);
      if (leg.front) {
        const target = new THREE.Vector3(leg.paw.x, ground, top.z + (leg.l[1] + leg.l[2]) * 0.92);
        reach(leg, target, [0.05, 1], 0, rootObj);
      } else {
        const target = new THREE.Vector3(leg.paw.x, ground, top.z - 0.05 * legLen + leg.l[2]);
        reach(leg, target, [0.06, 1], 0, rootObj);
      }
    }
  }
}
