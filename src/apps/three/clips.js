// Animation clips from model files, for Enterprise 3D and Enterprise Engine: fitting animations from
// another file onto a model's own skeleton, keeping walk cycles in place, friendly clip names, and
// guessing which clip is idle, walk, run or jump. No DOM here (games use it too).
import * as THREE from 'three';

/** Bone names differ in small ways between tools ("mixamorig:Hips", "mixamorig1Hips", "DEF-hips", "Hips"): compare them without that. */
export function boneKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(mixamorig\d*|bip0*1|armature|def)(?=[a-z])/, '');
}

/* Skeletons from different tools name the same parts differently ("LeftArm", "lShldr", "upperarm_l", "upperArmL").
   Each known name maps to one standard name, so animations can move from one kind of skeleton to another. */
const CANON = new Map();
{
  const center = { hips: ['hips', 'hip', 'pelvis'], spine: ['spine', 'abdomen', 'lowerback', 'spine01', 'torso', 'spinelower'], chest: ['chest', 'spine1', 'spine2', 'spine02', 'spine03', 'upperchest', 'chest1', 'spineupper', 'ribcage'], neck: ['neck', 'neck1', 'neck01'], head: ['head'] };
  for (const [k, list] of Object.entries(center)) for (const n of list) CANON.set(n, k);
  const limbs = {
    shoulder: ['{s}shoulder', '{s}collar', '{s}clavicle', 'clavicle{x}', 'shoulder{x}'],
    upperarm: ['{s}arm', '{s}shldr', '{s}upperarm', 'upperarm{x}', '{s}uparm'],
    forearm: ['{s}forearm', '{s}lowerarm', 'lowerarm{x}', 'forearm{x}', '{s}elbow'],
    hand: ['{s}hand', 'hand{x}', '{s}wrist'],
    thigh: ['{s}upleg', '{s}thigh', 'thigh{x}', 'upperleg{x}', '{s}upperleg'],
    shin: ['{s}leg', '{s}shin', 'calf{x}', 'shin{x}', 'lowerleg{x}', '{s}lowerleg', '{s}knee', '{s}calf'],
    foot: ['{s}foot', 'foot{x}', '{s}ankle'],
    toe: ['{s}toebase', '{s}toe', '{s}toes', 'ball{x}', 'toe{x}', 'toes{x}'],
  };
  for (const [side, words] of [['l', ['left', 'l']], ['r', ['right', 'r']]]) {
    for (const [k, list] of Object.entries(limbs)) for (const pat of list) for (const w of words) { const n = pat.replace('{s}', w).replace('{x}', w); if (!CANON.has(n)) CANON.set(n, k + side); }
  }
}
/** The standard name of a part, or null when it is not a known body part. */
export const canonKey = (key) => CANON.get(key) || null;

/**
 * Rest positions of every named part, so animations made at another size still fit (centimeters on a model made in
 * meters), with what retargeting needs: each part's own turn (q), its turn and place in the model's space (wq, mpos),
 * its parent's matrix in the model's space (pm), its nearest named parent and its depth.
 */
export function restPose(root) {
  const out = new Map(); root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(); const m = new THREE.Matrix4(), s = new THREE.Vector3();
  const walk = (o, parent, depth) => {
    let key = parent;
    if (o.name) {
      const k = boneKey(o.name);
      if (!out.has(k)) {
        const wq = new THREE.Quaternion(), mpos = new THREE.Vector3();
        if (o === root) m.identity(); else m.multiplyMatrices(inv, o.matrixWorld);
        m.decompose(mpos, wq, s);
        const pm = o === root || !o.parent ? new THREE.Matrix4() : new THREE.Matrix4().multiplyMatrices(inv, o.parent.matrixWorld);
        out.set(k, { name: o.name, pos: o.position.clone(), q: o === root ? new THREE.Quaternion() : o.quaternion.clone(), wq, mpos, pm, parent, depth });
      }
      key = k;
    }
    for (const c of o.children) walk(c, key, depth + 1);
  };
  walk(root, null, 0);
  return out;
}

/** Names tools give clips that say nothing ("mixamo.com", "Take 001", "Armature|mixamo.com|Layer0"). */
const GENERIC = /mixamo\.com|^take\s*0*\d*$|^animation\s*\d*$|^default$|^anim$|^clip\s*\d*$|^$/i;
export const isGenericClipName = (n) => GENERIC.test(String(n || '').trim());

/** "Walking (2).glb" → "Walking". */
export const fileTitle = (n) => String(n || 'Animation').replace(/\.\w+$/, '').replace(/\s*\(\d+\)$/, '').replace(/[_-]+/g, ' ').trim() || 'Animation';

/** The rotation from a part's parent up to the model's own root (not the scene), to know which way is up for the model. */
function upAxisOf(node, root) {
  const q = new THREE.Quaternion();
  for (let p = node.parent; p; p = p.parent) { q.premultiply(p.quaternion); if (p === root) break; }
  const ups = [0, 1, 2].map((i) => Math.abs(new THREE.Vector3().setComponent(i, 1).applyQuaternion(q).y));
  return ups.indexOf(Math.max(...ups));
}

/**
 * Walk and run cycles often carry the whole body forward. Games move characters themselves, so this keeps
 * the hips over the same spot: up and down still moves (steps and jumps look right), the drift does not.
 */
export function keepInPlace(clip, root) {
  for (const t of clip.tracks) {
    const p = THREE.PropertyBinding.parseTrackName(t.name); if (p.propertyName !== 'position') continue;
    const node = root.getObjectByName(p.nodeName); if (!node || !node.parent) continue;
    if (!(node.isBone && !node.parent.isBone) && !/hips|pelvis/i.test(node.name)) continue;
    const keep = upAxisOf(node, root); const v = t.values; const n = v.length / 3;
    for (let i = 1; i < n; i++) for (let a = 0; a < 3; a++) if (a !== keep) v[i * 3 + a] = v[a];
  }
  return clip;
}

/**
 * Animations from another file, matched to this model's parts by name (the usual case: a character and
 * separate walk, run and jump files made for the same skeleton). Returns the clips that fit and how many
 * animated parts found a match, so the editor can say when a file was made for a different skeleton.
 */
export function fitClips(clips, root, { source = null, inPlace = true, title = '' } = {}) {
  const own = restPose(root); const exact = new Set(); root.traverse((o) => { if (o.name) exact.add(o.name); });
  const byCanon = new Map(); for (const [k, v] of own) { const c = canonKey(k); if (c && !byCanon.has(c)) byCanon.set(c, v); } // parents come first
  const targetOf = (node) => { if (exact.has(node)) return node; const k = boneKey(node); return own.get(k)?.name || byCanon.get(canonKey(k))?.name; };
  const depthOf = (x) => source?.get(x.srcKey)?.depth ?? 0;
  // Made with a skeleton whose parts rest at other turns (motion capture onto a character, one tool's rig onto another's)?
  // Then turns are carried over as changes from each part's own rest pose, in the model's space.
  const pairs = new Map();
  for (const clip of clips) for (const tr of clip.tracks) { const node = THREE.PropertyBinding.parseTrackName(tr.name).nodeName; const name = targetOf(node); if (name) pairs.set(boneKey(node), boneKey(name)); }
  // every part the two skeletons share (animated or not) tells which way its parent points
  const shared = new Map(); if (source) for (const [k, v] of source) { const name = targetOf(v.name); if (name) shared.set(k, boneKey(name)); }
  const aims = source ? restAims(shared, source, own) : new Map();
  const turn = !!source && needsTurn(pairs, source, own, aims);
  // Made at another size? Compare leg lengths (hips go up, down and along in step with the legs), else the hips' height.
  let scale = 1;
  if (source) {
    const a = legLength(source), b = legLength(own);
    if (a > 1e-4 && b > 1e-4) scale = b / a;
    else {
      for (const k of ['hips', 'pelvis', 'hip', ...source.keys()]) {
        const x = source.get(k), y = own.get(k) || byCanon.get(canonKey(k)); if (!x || !y) continue;
        const la = x.mpos.length(), lb = y.mpos.length(); if (la > 1e-5 && lb > 1e-5) { scale = lb / la; break; }
      }
    }
    if (!(scale > 0.0005 && scale < 2000) || Math.abs(scale - 1) < 0.02) scale = 1;
  }
  const out = []; let matched = 0, total = 0;
  for (const clip of clips) {
    const mapped = [];
    for (const tr of clip.tracks) {
      const p = THREE.PropertyBinding.parseTrackName(tr.name); const node = p.nodeName; total++;
      const name = targetOf(node);
      if (!name || !tr.name.startsWith(node)) continue;
      matched++;
      const t = tr.clone(); t.name = name + tr.name.slice(node.length);
      mapped.push({ t, prop: p.propertyName, srcKey: boneKey(node), tgtKey: boneKey(name) });
    }
    if (!mapped.length) continue;
    // two parts landing on one (three spine parts onto a two-part back): the one nearest the arms and head moves it
    const one = new Map(); for (const x of mapped) { const had = one.get(x.t.name); if (!had || depthOf(x) > depthOf(had)) one.set(x.t.name, x); }
    if (one.size < mapped.length) mapped.splice(0, mapped.length, ...one.values());
    // the part that carries the body: the highest moved part in the source skeleton (the hips)
    let rootKey = null; for (const x of mapped) if (x.prop === 'position' && (rootKey === null || depthOf(x) < (source?.get(rootKey)?.depth ?? 0))) rootKey = x.srcKey;
    if (!turn && source) for (const x of mapped) if (x.prop === 'position') moveInto(x.t.values, source.get(x.srcKey), own.get(x.tgtKey), scale, x.srcKey === rootKey);
    const tracks = turn ? retargetTracks(mapped, source, own, scale, clip.duration, rootKey, aims) : mapped.map((x) => x.t);
    const named = clips.length === 1 && title ? title : isGenericClipName(clip.name) && title ? `${title} ${out.length + 1}` : clip.name;
    const c = new THREE.AnimationClip(named, clip.duration, tracks, clip.blendMode);
    out.push(inPlace ? keepInPlace(c, root) : c);
  }
  return { clips: out, matched, total, retargeted: turn };
}

/** Rest length of the legs in the model's space (thigh to foot, both sides averaged), or 0 when there are none. */
function legLength(pose) {
  const by = new Map(); for (const [k, v] of pose) { const c = canonKey(k); if (c && !by.has(c)) by.set(c, v); }
  const one = (s) => { const a = by.get('thigh' + s), b = by.get('shin' + s), c = by.get('foot' + s); return a && b && c ? a.mpos.distanceTo(b.mpos) + b.mpos.distanceTo(c.mpos) : 0; };
  const l = one('l'), r = one('r'); return l && r ? (l + r) / 2 : l || r;
}
/**
 * A move track from one skeleton into another. The values are in each part's parent space, which can differ in size
 * and turn (one tool exports in centimeters under a 0.01-scaled parent, another in meters). The part that carries the
 * body (the hips) keeps its place, scaled to the new body; every other part keeps its own length and takes only the
 * change from its rest place, so the new body keeps its proportions. Same parents, size and rest places leave the
 * values exactly as they were.
 */
function moveInto(values, from, to, scale, root) {
  if (!from?.pm || !to?.pm) { if (scale !== 1) for (let i = 0; i < values.length; i++) values[i] *= scale; return values; }
  const m = new THREE.Matrix3().setFromMatrix4(to.pm).invert().multiply(new THREE.Matrix3().setFromMatrix4(from.pm).multiplyScalar(scale));
  const e = m.elements, same = [1, 0, 0, 0, 1, 0, 0, 0, 1].every((x, i) => Math.abs(e[i] - x) < 1e-6);
  if (same && (root || from.pos.distanceTo(to.pos) < 1e-9)) return values;
  const v = new THREE.Vector3(), a = root ? null : from.pos, b = root ? null : to.pos;
  for (let i = 0; i + 2 < values.length; i += 3) {
    v.set(values[i], values[i + 1], values[i + 2]); if (a) v.sub(a); v.applyMatrix3(m); if (b) v.add(b);
    values[i] = v.x; values[i + 1] = v.y; values[i + 2] = v.z;
  }
  return values;
}
/** Do the matched parts rest at different turns, or point different ways, in the two skeletons (more than about 3 degrees)? */
function needsTurn(pairs, source, own, aims) {
  const close = (a, b) => Math.abs(a.dot(b)) > 0.9997;
  for (const [sk, tk] of pairs) { const a = source.get(sk), b = own.get(tk); if (!a?.q || !b?.q) continue; if (!close(a.q, b.q) || !close(a.wq, b.wq)) return true; }
  for (const a of aims.values()) if (a.angle > 0.05) return true;
  return false;
}
// which part a part points at, by standard name: the hips at the back, the upper arm at the forearm and so on
const NEXT = { hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head' };
for (const s of ['l', 'r']) Object.assign(NEXT, { ['shoulder' + s]: 'upperarm' + s, ['upperarm' + s]: 'forearm' + s, ['forearm' + s]: 'hand' + s, ['thigh' + s]: 'shin' + s, ['shin' + s]: 'foot' + s, ['foot' + s]: 'toe' + s });
/**
 * For each matched part, the turn that makes it point (in the model's space, at rest) the way its source part points:
 * a skeleton standing with arms straight out can then drive a character resting with arms down, and both point the
 * same way all through the animation.
 */
function restAims(pairs, source, own) {
  const out = new Map();
  const below = (pose, upper, k) => { for (let p = pose.get(k)?.parent, n = 0; p && n < 64; p = pose.get(p)?.parent, n++) if (p === upper) return true; return false; };
  for (const [sk, tk] of pairs) {
    const s = source.get(sk), b = own.get(tk); if (!s?.mpos || !b?.mpos) continue;
    const want = NEXT[canonKey(sk)] || NEXT[canonKey(tk)];
    let pick = null;
    for (const [sk2, tk2] of pairs) {
      if (sk2 === sk || !source.get(sk2) || !own.get(tk2) || !below(source, sk, sk2) || !below(own, tk, tk2)) continue;
      const c = canonKey(sk2) || canonKey(tk2);
      if (want) { if (c === want) { pick = [sk2, tk2]; break; } }
      else if (!pick || source.get(sk2).depth < source.get(pick[0]).depth) pick = [sk2, tk2];
    }
    if (!pick) continue;
    const ds = source.get(pick[0]).mpos.clone().sub(s.mpos), dt = own.get(pick[1]).mpos.clone().sub(b.mpos);
    if (ds.lengthSq() < 1e-12 || dt.lengthSq() < 1e-12) continue;
    ds.normalize(); dt.normalize();
    out.set(tk, { q: new THREE.Quaternion().setFromUnitVectors(dt, ds), angle: dt.angleTo(ds) });
  }
  return out;
}

const IDENT = new THREE.Quaternion();
/**
 * Retargets turn and move tracks from the source skeleton onto this one. For every sampled moment each source part's
 * turn in the model's space is worked out, its change from rest is put onto the matching part's own rest turn, and
 * that is turned back into a turn relative to the part's parent. Moves (the hips going up, down and along) are carried
 * over the same way, sized to fit. Parts with no match stay at rest. Each part first points the way its source part
 * points at rest, so different rest poses (arms out, arms down) do not show as a steady difference.
 */
function retargetTracks(mapped, source, own, scale, duration, rootKey = null, aims = new Map()) {
  const qt = new Map(), pt = new Map(); const keep = [];
  for (const x of mapped) { if (x.prop === 'quaternion' && source.has(x.srcKey) && own.has(x.tgtKey)) qt.set(x.srcKey, x); else if (x.prop === 'position' && source.has(x.srcKey) && own.has(x.tgtKey)) pt.set(x.srcKey, x); else keep.push(x.t); }
  const out = [];
  if (qt.size) {
    let times = new Set(); for (const x of qt.values()) for (const v of x.t.times) times.add(v);
    times = Float32Array.from([...times].sort((a, b) => a - b));
    if (times.length > Math.max(2, duration * 120)) { const n = Math.max(2, Math.round(duration * 60) + 1); times = Float32Array.from({ length: n }, (_, i) => (i / (n - 1)) * duration); }
    const byDepth = (m) => [...m.entries()].sort((a, b) => a[1].depth - b[1].depth);
    const srcOrder = byDepth(source), tgtOrder = byDepth(own);
    // the steady part between a part and its named parent: Wr(parent)^-1 * Wr(part) * Lr(part)^-1
    const steady = (v, map) => (v.parent ? map.get(v.parent).wq.clone().invert() : new THREE.Quaternion()).multiply(v.wq).multiply(v.q.clone().invert());
    const Cs = new Map(srcOrder.map(([k, v]) => [k, steady(v, source)])), Ct = new Map(tgtOrder.map(([k, v]) => [k, steady(v, own)]));
    const CtInv = new Map([...Ct].map(([k, c]) => [k, c.clone().invert()]));
    const interp = new Map([...qt].map(([k, x]) => [k, x.t.createInterpolant()]));
    const fromSrc = new Map([...qt.values()].map((x) => [x.tgtKey, x.srcKey]));
    const vals = new Map([...qt.values()].map((x) => [x.tgtKey, new Float32Array(times.length * 4)]));
    const Ws = new Map(srcOrder.map(([k]) => [k, new THREE.Quaternion()])), Wt = new Map(tgtOrder.map(([k]) => [k, new THREE.Quaternion()]));
    const L = new THREE.Quaternion(), D = new THREE.Quaternion(), P = new THREE.Quaternion();
    for (let i = 0; i < times.length; i++) {
      const t = times[i];
      for (const [k, v] of srcOrder) {
        const ip = interp.get(k); if (ip) L.fromArray(ip.evaluate(t)).normalize(); else L.copy(v.q);
        Ws.get(k).copy(v.parent ? Ws.get(v.parent) : IDENT).multiply(Cs.get(k)).multiply(L);
      }
      for (const [k, v] of tgtOrder) {
        const w = Wt.get(k); const sk = fromSrc.get(k);
        if (!sk) { w.copy(v.parent ? Wt.get(v.parent) : IDENT).multiply(Ct.get(k)).multiply(v.q); continue; } // stays at rest
        D.copy(Ws.get(sk)).multiply(P.copy(source.get(sk).wq).invert()); // the source part's change from rest, in the model's space
        const aim = aims.get(k); w.copy(D); if (aim) w.multiply(aim.q); w.multiply(v.wq); // pointing the way the source part points
        L.copy(CtInv.get(k)).multiply(P.copy(v.parent ? Wt.get(v.parent) : IDENT).invert()).multiply(w).normalize();
        const arr = vals.get(k);
        if (i) { const o = (i - 1) * 4; if (arr[o] * L.x + arr[o + 1] * L.y + arr[o + 2] * L.z + arr[o + 3] * L.w < 0) L.set(-L.x, -L.y, -L.z, -L.w); }
        L.toArray(arr, i * 4);
      }
    }
    for (const x of qt.values()) out.push(new THREE.QuaternionKeyframeTrack(x.t.name, times, vals.get(x.tgtKey)));
  }
  for (const [sk, x] of pt) out.push(new THREE.VectorKeyframeTrack(x.t.name, x.t.times, moveInto(x.t.values.slice(), source.get(sk), own.get(x.tgtKey), scale, sk === rootKey)));
  return [...out, ...keep];
}

/** Gives clips names people can use: a file's single clip takes the file's name, and two clips never share one. */
export function nameClips(clips, { title = '', names = {} } = {}) {
  const bases = new Set(), used = new Set();
  const uniq = (n, set) => { let k = n, j = 2; while (set.has(k.toLowerCase())) k = `${n} ${j++}`; set.add(k.toLowerCase()); return k; };
  clips.forEach((c, i) => {
    let n = c.name;
    if (isGenericClipName(n)) n = clips.length === 1 && title ? title : `${title || 'Animation'} ${i + 1}`;
    c.baseName = uniq(String(n).trim() || `Animation ${i + 1}`, bases); // the name before the person renamed it: renames are kept by this
    c.name = uniq(String(names[c.baseName] ?? c.baseName).trim() || c.baseName, used);
  });
  return clips;
}

const WORDS = { idle: ['idle', 'stand', 'breath', 'wait', 'rest', 'still'], walk: ['walk', 'move', 'step'], run: ['run', 'sprint', 'jog', 'dash'], jump: ['jump', 'leap', 'hop'], fall: ['fall', 'air', 'drop', 'jumploop', 'midair'] };
/** Which clip looks like idle, walk, run, jump or fall, from its name (empty when none does). */
export function guessClip(names, state) {
  const low = names.map((n) => String(n).toLowerCase().replace(/[^a-z]/g, ''));
  for (const w of WORDS[state] || [state]) { const i = low.findIndex((n) => n.includes(w)); if (i >= 0) return names[i]; }
  return '';
}

/** What plays when the game starts: a clip's name, the first clip (0) or nothing (null). */
export function startClip(rec) {
  const c = rec.clips || {};
  if (c.play === '' || c.play === false) return null;
  if (c.play != null) return c.play;
  return rec.model?.autoplay === false ? null : 0;
}
