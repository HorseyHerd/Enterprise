// Animation clips from model files, for Enterprise 3D and Enterprise Engine: fitting animations from
// another file onto a model's own skeleton, keeping walk cycles in place, friendly clip names, and
// guessing which clip is idle, walk, run or jump. No DOM here (games use it too).
import * as THREE from 'three';

/** Bone names differ in small ways between tools ("mixamorig:Hips", "mixamorig1Hips", "DEF-hips", "Hips"): compare them without that. */
export function boneKey(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(mixamorig\d*|bip0*1|armature|def)(?=[a-z])/, '');
}

/** Rest positions of every named part, so animations made at another size still fit (centimeters on a model made in meters). */
export function restPose(root) {
  const out = new Map();
  root.traverse((o) => { if (!o.name) return; const k = boneKey(o.name); if (!out.has(k)) out.set(k, { name: o.name, pos: o.position.clone() }); });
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
  // Made at another size? Compare the hips (or the first part both have) standing still.
  let scale = 1;
  if (source) {
    for (const k of ['hips', 'pelvis', ...source.keys()]) {
      const a = source.get(k), b = own.get(k); if (!a || !b) continue;
      const la = a.pos.length(), lb = b.pos.length(); if (la > 1e-5 && lb > 1e-5) { scale = lb / la; break; }
    }
    if (!(scale > 0.0005 && scale < 2000) || Math.abs(scale - 1) < 0.02) scale = 1;
  }
  const out = []; let matched = 0, total = 0;
  for (const clip of clips) {
    const tracks = [];
    for (const tr of clip.tracks) {
      const p = THREE.PropertyBinding.parseTrackName(tr.name); const node = p.nodeName; total++;
      const name = exact.has(node) ? node : own.get(boneKey(node))?.name;
      if (!name || !tr.name.startsWith(node)) continue;
      matched++;
      const t = tr.clone(); t.name = name + tr.name.slice(node.length);
      if (scale !== 1 && p.propertyName === 'position') for (let i = 0; i < t.values.length; i++) t.values[i] *= scale;
      tracks.push(t);
    }
    if (!tracks.length) continue;
    const named = clips.length === 1 && title ? title : isGenericClipName(clip.name) && title ? `${title} ${out.length + 1}` : clip.name;
    const c = new THREE.AnimationClip(named, clip.duration, tracks, clip.blendMode);
    out.push(inPlace ? keepInPlace(c, root) : c);
  }
  return { clips: out, matched, total };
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
