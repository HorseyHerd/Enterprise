// Rigging operations for the 3D editor: skeletons, joints, binding skins, IK handles, constraints, blend shapes,
// driven keys and controls. Each changes the scene records through the editor (so it can be undone) and returns
// { ok, ... } or { error }. The menus, the panels and the AI tools all use these.
import * as THREE from 'three';
import { newRecord, recordMatrix, DEG, baseMesh, meshGeometry, activeModifiers, geometryKey, bakedGeometry } from './build.js';
import { applyModifiers, pointNormals, MODIFIERS } from './mesh.js';
import * as A from './anim.js';
import * as R from './rig.js';

const r5 = (v) => Math.round(v * 1e5) / 1e5;
const V = () => new THREE.Vector3();
const KEEPS = (m) => m.type === 'subdivide' || R.KEEPS_POINTS.has(m.type);

export function createRigOps(E) {
  const vp = E.vp;
  const recs = () => E.doc?.objects || [];
  const byId = () => new Map(recs().map((r) => [r.id, r]));
  const live = (id) => { const o = vp.objects.get(id); if (o) o.updateWorldMatrix(true, false); return o || null; };
  const liveWorld = (id) => live(id)?.matrixWorld.clone() || null;
  const livePos = (id) => { const o = live(id); return o ? V().setFromMatrixPosition(o.matrixWorld) : null; };
  const isJoint = (r) => r?.type === 'joint';
  const kids = (id, map = recs()) => map.filter((r) => r.parent === id);
  /** A joint and every joint below it. */
  function jointTree(id) { const out = []; const walk = (x) => { const r = E.rec(x); if (!isJoint(r)) return; out.push(r); for (const k of kids(x)) walk(k.id); }; walk(id); return out; }
  /** The top joint of the skeleton a joint is in. */
  function rootOf(id) { let r = E.rec(id); while (r && isJoint(E.rec(r.parent))) r = E.rec(r.parent); return r; }
  /** Set a record's local transform so it lands at world matrix W (its parent as the records have it). */
  function setWorld(r, W, map) {
    const P = r.parent && map.get(r.parent) ? recordMatrix(map.get(r.parent), map) : new THREE.Matrix4(); const L = P.invert().multiply(W);
    const p = V(), q = new THREE.Quaternion(), s = V(); L.decompose(p, q, s); const e = new THREE.Euler().setFromQuaternion(q);
    r.position = p.toArray().map(r5); r.rotation = [e.x, e.y, e.z].map((v) => r5(v / DEG)); r.scale = s.toArray().map((v) => r5(v));
  }
  /** A turn whose X axis points along dir, keeping Y as close to up as it can (Z forward for bones that point up or down). */
  function boneQuat(dir) {
    const X = dir.clone().normalize(); const up = Math.abs(X.y) > 0.85 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const Y = up.addScaledVector(X, -up.dot(X)).normalize(); const Z = V().crossVectors(X, Y);
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  }

  /* ---------------- Joints and skeletons ---------------- */
  /** Joints at world points (a chain, each the child of the one before). parent: where the chain hangs from. */
  function addChain(points, { parent = null, names = null, orient = true, size = 1, label = 'Add joints', merge = false } = {}) {
    if (!points?.length) return { error: 'No points for joints.' };
    const made = []; let pid = parent;
    E.edit(label, () => {
      const map = byId();
      points.forEach((p, i) => {
        const r = newRecord('joint', { name: E.uniqueName(names?.[i] || 'Joint'), parent: pid, size });
        E.doc.objects.push(r); map.set(r.id, r); setWorld(r, new THREE.Matrix4().makeTranslation(p[0], p[1], p[2]), map); made.push(r.id); pid = r.id;
      });
      if (orient) orientIn(made, map, true);
    }, { merge });
    return { ok: true, ids: made };
  }
  /** Turn joints so each points its X axis down its bone (children stay where they are). */
  function orientIn(ids, map, alsoEnds = true) {
    const all = recs(); const W = new Map(all.map((r) => [r.id, recordMatrix(r, map)]));
    const want = new Map();
    for (const id of ids) {
      const r = map.get(id); if (!isJoint(r)) continue; const child = all.find((k) => k.parent === id && isJoint(k)); const p = V().setFromMatrixPosition(W.get(id));
      let q;
      if (child) q = boneQuat(V().setFromMatrixPosition(W.get(child.id)).sub(p));
      else if (alsoEnds && isJoint(map.get(r.parent))) { const pp = V().setFromMatrixPosition(W.get(r.parent)); q = p.distanceToSquared(pp) > 1e-12 ? boneQuat(p.clone().sub(pp)) : null; }
      if (q) want.set(id, new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)));
    }
    if (!want.size) return 0;
    // Parents before children, so every child keeps its place in the world
    const depth = (r) => { let d = 0; for (let x = r; x?.parent && map.get(x.parent); x = map.get(x.parent)) d++; return d; };
    const order = [...all].sort((a, b) => depth(a) - depth(b));
    for (const r of order) { const w = want.get(r.id) || W.get(r.id); if (want.has(r.id) || (r.parent && want.has(r.parent)) || changedAbove(r, want, map)) setWorld(r, w, map); }
    return want.size;
  }
  const changedAbove = (r, want, map) => { for (let x = map.get(r.parent); x; x = map.get(x.parent)) if (want.has(x.id)) return true; return false; };
  function orientJoints(ids) {
    const list = (ids?.length ? ids : E.selIds()).flatMap((id) => (isJoint(E.rec(id)) ? jointTree(id).map((r) => r.id) : [])); const uniq = [...new Set(list)];
    if (!uniq.length) return { error: 'Select joints to orient.' };
    let n = 0; E.edit('Orient joints', () => { n = orientIn(uniq, byId()); }); return { ok: true, oriented: n };
  }
  /** A ready-made skeleton (person, four-legged animal, chain, arm), fitted to a shape when one is given. */
  function addSkeleton(kind, fitId = null) {
    if (!R.SKELETONS[kind]) return { error: 'Unknown skeleton. Use one of: ' + Object.keys(R.SKELETONS).join(', ') };
    let fit = null; const fo = fitId ? live(fitId) : null;
    if (fo) { const b = new THREE.Box3().setFromObject(fo); if (!b.isEmpty()) fit = { min: b.min.toArray(), max: b.max.toArray() }; }
    const c = vp.orbit?.target || V(); const shift = fit ? [0, 0, 0] : [r5(c.x), 0, r5(c.z)]; // with no shape to fit, it stands where the view looks
    const list = R.skeletonJoints(kind, fit).map((j) => ({ ...j, world: j.world.map((x, i) => x + shift[i]) })); const ids = new Map(); let root = null;
    E.edit('Add ' + R.SKELETONS[kind].label.toLowerCase() + ' skeleton', () => {
      const map = byId(); const names = new Set(recs().map((r) => r.name)); const clash = list.some((j) => names.has(j.name)); const prefix = clash ? E.uniqueName(R.SKELETONS[kind].label) + ' ' : '';
      for (const j of list) {
        const r = newRecord('joint', { name: prefix + j.name, parent: j.parent ? ids.get(j.parent) : null }); E.doc.objects.push(r); map.set(r.id, r); ids.set(j.name, r.id);
        setWorld(r, new THREE.Matrix4().makeTranslation(...j.world), map); if (!j.parent) root = r.id;
      }
      orientIn([...ids.values()], map);
    });
    return { ok: true, root, joints: ids.size };
  }
  /** Copy a joint chain to the other side (left to right), with names swapped. */
  function mirrorJoints(id, axis = 'x') {
    const r0 = E.rec(id); if (!isJoint(r0)) return { error: 'Select the first joint of a chain to mirror (an arm or a leg).' };
    const tree = jointTree(id); const a = { x: 0, y: 1, z: 2 }[axis] ?? 0; const ids = new Map(); const made = [];
    E.edit('Mirror joints', () => {
      const map = byId(); const W = new Map(tree.map((r) => [r.id, recordMatrix(r, map)]));
      for (const r of tree) {
        const p = V().setFromMatrixPosition(W.get(r.id)); p.setComponent(a, -p.getComponent(a));
        const parent = r.id === id ? r.parent : ids.get(r.parent); const n = newRecord('joint', { name: E.uniqueName(R.mirrorName(r.name) || r.name + ' (mirrored)'), parent, size: r.joint?.size || 1 });
        E.doc.objects.push(n); map.set(n.id, n); setWorld(n, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z), map); ids.set(r.id, n.id); made.push(n.id);
      }
      orientIn(made, map);
    });
    return { ok: true, root: ids.get(id), joints: made.length };
  }

  /* ---------------- Skins ---------------- */
  /** Joints to bind to: the hierarchies of the selected joints, or the only skeleton in the scene. */
  function jointsFor(ids) {
    const sel = (ids || []).filter((x) => isJoint(E.rec(x)));
    if (sel.length) return [...new Map(sel.flatMap((x) => jointTree(x)).map((r) => [r.id, r])).values()];
    const roots = recs().filter((r) => isJoint(r) && !isJoint(E.rec(r.parent)));
    return roots.length === 1 ? jointTree(roots[0].id) : null;
  }
  /** Bind shapes to joints: the shapes bend with the joints from now on. opts: { maxInfluences 1-4, smooth 0-10 } */
  function bindSkin(meshIds, jointIds, opts = {}) {
    const meshes = (meshIds || []).map((x) => E.rec(x)).filter((r) => r?.type === 'mesh'); if (!meshes.length) return { error: 'Select the shapes to bind, and the joints (or the top joint of the skeleton).' };
    const joints = jointsFor(jointIds); if (!joints?.length) return { error: recs().some(isJoint) ? 'Select the top joint of the skeleton to bind to, as well as the shapes.' : 'There are no joints yet. Add a skeleton or draw joints first.' };
    if (joints.length > 255) return { error: 'A skin can follow at most 255 joints.' };
    const maxInf = Math.max(1, Math.min(4, Math.round(opts.maxInfluences || 4))); const smooth = Math.max(0, Math.min(10, Math.round(opts.smooth ?? 3)));
    const jw = joints.map((j) => liveWorld(j.id)); if (jw.some((m) => !m)) return { error: 'The joints are not ready yet. Try again in a moment.' };
    const bones = R.bonesOf(joints, (id) => livePos(id).toArray());
    const out = [];
    E.edit(meshes.length > 1 ? `Bind ${meshes.length} shapes` : 'Bind ' + meshes[0].name, () => {
      for (const r of meshes) {
        // A skin follows the shape's own points: make it an editable shape, with modifiers that add or join points made permanent
        if (r.geometry?.kind === 'csg') r.geometry = bakedGeometry(r);
        const mods = r.modifiers || []; const act = activeModifiers(r); let last = -1; act.forEach((m, i) => { if (!KEEPS(m)) last = i; });
        let base = baseMesh(r.geometry || {});
        if (last >= 0) { base = applyModifiers(base, act.slice(0, last + 1)); const gone = new Set(act.slice(0, last + 1)); r.modifiers = mods.filter((m) => !gone.has(m)); }
        if (r.geometry?.kind !== 'mesh' || last >= 0) r.geometry = meshGeometry(base, r.geometry?.kind === 'mesh' ? r.geometry : {});
        const M = liveWorld(r.id) || recordMatrix(r, byId()); const nm = new THREE.Matrix3().getNormalMatrix(M);
        const pts = base.v.map((p) => V().fromArray(p).applyMatrix4(M).toArray()); const nrm = pointNormals(base).map((n) => V().fromArray(n).applyMatrix3(nm).normalize().toArray());
        let W = R.autoWeights(pts, nrm, bones, R.adjacencyOf(base), { smooth });
        if (maxInf < 4) W = limitInfluences(W, maxInf);
        const pose = Object.fromEntries(joints.map((j) => [j.id, { position: j.position.slice(), rotation: j.rotation.slice(), scale: j.scale.slice() }]));
        r.skin = R.encodeSkin({ joints: joints.map((j) => j.id), bind: { mesh: M.toArray().map((x) => +x.toFixed(6)), joints: jw.map((m) => m.clone().invert().toArray().map((x) => +x.toFixed(6))) }, pose, maxInf }, W.idx, W.w);
        out.push({ id: r.id, name: r.name, points: base.v.length });
      }
    });
    return { ok: true, shapes: out, joints: joints.length };
  }
  function limitInfluences(W, n) {
    const nv = W.idx.length / 4; const idx = W.idx.slice(), w = W.w.slice();
    for (let i = 0; i < nv; i++) { const e = [0, 1, 2, 3].map((k) => [W.idx[i * 4 + k], W.w[i * 4 + k]]).sort((a, b) => b[1] - a[1]).slice(0, n); const s = e.reduce((t, x) => t + x[1], 0) || 1; for (let k = 0; k < 4; k++) { idx[i * 4 + k] = e[k]?.[0] ?? 0; w[i * 4 + k] = e[k] ? e[k][1] / s : 0; } }
    return { idx, w };
  }
  function unbindSkin(meshIds) {
    const list = (meshIds || []).map((x) => E.rec(x)).filter((r) => r?.skin); if (!list.length) return { error: 'Select a shape that has a skin.' };
    E.edit(list.length > 1 ? 'Detach skins' : 'Detach skin', () => { for (const r of list) delete r.skin; }); return { ok: true, detached: list.length };
  }
  /** Put joints back as they were when the shapes were bound. */
  function bindPose(meshIds) {
    const skins = ((meshIds?.length ? meshIds : recs().filter((r) => r.skin).map((r) => r.id)).map((x) => E.rec(x)).filter((r) => r?.skin?.pose));
    if (!skins.length) return { error: 'There are no bound shapes.' };
    let n = 0; E.edit('Go to bind pose', () => { for (const s of skins) for (const [id, p] of Object.entries(s.skin.pose)) { const j = E.rec(id); if (!j) continue; j.position = p.position.slice(); j.rotation = p.rotation.slice(); j.scale = p.scale.slice(); n++; } });
    return { ok: true, joints: n };
  }
  /** Smooth a skin's weights everywhere (passes 1-10). */
  function smoothSkin(id, passes = 2) {
    const r = E.rec(id); if (!r?.skin) return { error: 'Select a shape that has a skin.' }; const base = baseMesh(r.geometry || {}); const nv = base.v.length;
    const W = R.fillNewPoints(R.decodeSkin(r.skin, nv), base.v); const S = R.smoothWeights(W, R.adjacencyOf(base), Math.max(1, Math.min(10, passes)));
    E.edit('Smooth skin weights', () => { R.encodeSkin(r.skin, S.idx, S.w); }); return { ok: true };
  }

  /* ---------------- IK ---------------- */
  /** An IK handle from start joint to end joint (two-bone chains get a pole control the knee or elbow points at). */
  function addIK(startId, endId, { pole = true } = {}) {
    const s = E.rec(startId), e = E.rec(endId); if (!isJoint(s) || !isJoint(e)) return { error: 'Choose two joints: where the chain starts (a hip or shoulder) and where it ends (an ankle or wrist).' };
    const chain = R.chainOf({ start: startId, end: endId }, byId()); if (!chain) return { error: `${e.name} is not below ${s.name} in the skeleton.` };
    const P = chain.map((id) => livePos(id)); const endQ = new THREE.Quaternion(); live(endId).matrixWorld.decompose(V(), endQ, V());
    let handle = null, poleId = null;
    E.edit('Add IK handle', () => {
      const h = newRecord('ik', { name: E.uniqueName(e.name + ' IK'), start: startId, end: endId, position: P[P.length - 1].toArray().map(r5) });
      h.ik.endOff = endQ.toArray().map((x) => +x.toFixed(6)); E.doc.objects.push(h); handle = h.id;
      if (pole && chain.length === 3) {
        const root = P[0], mid = P[1], goal = P[2]; const u = goal.clone().sub(root); const len = root.distanceTo(mid) + mid.distanceTo(goal); u.normalize();
        let bend = mid.clone().sub(root); bend.addScaledVector(u, -bend.dot(u)); if (bend.lengthSq() < 1e-8) { const q = new THREE.Quaternion(); live(chain[1]).matrixWorld.decompose(V(), q, V()); bend = new THREE.Vector3(0, 0, -1).applyQuaternion(q); bend.addScaledVector(u, -bend.dot(u)); if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1); }
        const at = mid.clone().addScaledVector(bend.normalize(), len * 0.6);
        const c = newRecord('control', { name: E.uniqueName(e.name + ' pole'), shape: 'diamond', size: Math.max(0.03, len * 0.06), color: '#b48cff', position: at.toArray().map(r5) });
        E.doc.objects.push(c); poleId = c.id; h.ik.poleId = c.id;
      }
    });
    return { ok: true, handle, pole: poleId, joints: chain.length };
  }

  /* ---------------- Constraints ---------------- */
  const CONS = { point: 'Point', orient: 'Orient', parent: 'Parent', scale: 'Scale', aim: 'Aim' };
  /** Constrain an object to targets (the last one chosen is the one that follows, the way most rigging tools work). */
  function constrain(type, targetIds, drivenId, { keepOffset = type === 'parent' || type === 'orient', aim = [0, 0, 1], up = [0, 1, 0], upId = null } = {}) {
    if (!CONS[type]) return { error: 'Unknown constraint. Use one of: ' + Object.keys(CONS).join(', ') };
    const d = E.rec(drivenId); const T = (targetIds || []).filter((x) => x !== drivenId && E.rec(x)); if (!d || !T.length) return { error: 'Select the target first, then the object that should follow it last.' };
    if (T.some((x) => x === drivenId || descendantOf(x, drivenId))) return { error: 'An object cannot follow something inside itself.' };
    const off = keepOffset ? R.constraintOffset(type, live(drivenId), T.map((x) => live(x))) : null;
    E.edit(CONS[type] + ' constraint', () => {
      const c = { type, targets: T.map((id) => ({ id, w: 1 })), on: true }; if (off) c.off = off; if (type === 'aim') { c.aim = aim; c.up = up; if (upId) c.upId = upId; }
      d.cons = [...(d.cons || []).filter((x) => x.type !== type && !(type === 'parent' && (x.type === 'point' || x.type === 'orient'))), c];
    });
    return { ok: true, type, follows: T.map((x) => E.rec(x).name) };
  }
  const descendantOf = (id, of) => { for (let r = E.rec(id); r; r = E.rec(r.parent)) if (r.parent === of) return true; return false; };
  function removeConstraints(ids, type = null) {
    const list = (ids || []).map((x) => E.rec(x)).filter((r) => r?.cons?.length); if (!list.length) return { error: 'Nothing selected has constraints.' };
    E.edit('Remove constraints', () => { for (const r of list) { r.cons = type ? r.cons.filter((c) => c.type !== type) : []; if (!r.cons.length) delete r.cons; } }); return { ok: true };
  }

  /* ---------------- Blend shapes ---------------- */
  /** Add target shapes to a base shape (they must have the same points, like an edited copy of it). */
  function addBlendShapes(baseId, targetIds, { hideTargets = true } = {}) {
    const b = E.rec(baseId); if (b?.type !== 'mesh') return { error: 'Select the target shapes first, then the base shape last.' };
    const base = baseMesh(b.geometry || {}); const nv = base.v.length; const T = (targetIds || []).map((x) => E.rec(x)).filter((r) => r?.type === 'mesh' && r.id !== baseId);
    if (!T.length) return { error: 'Select one or more target shapes (edited copies of the base), then the base shape last.' };
    const bad = T.filter((t) => baseMesh(t.geometry || {}).v.length !== nv); if (bad.length) return { error: `${bad.map((t) => t.name).join(', ')} ${bad.length > 1 ? 'have' : 'has'} a different number of points than ${b.name}. A target must be an edited copy of the base.` };
    const names = [];
    E.edit('Add blend shapes', () => {
      if (b.geometry?.kind !== 'mesh') b.geometry = meshGeometry(base, {});
      const have = new Set((b.shapes || []).map((s) => s.name)); b.shapes = [...(b.shapes || [])];
      for (const t of T) {
        let name = t.name || 'Shape'; let i = 2; while (have.has(name)) name = `${t.name} ${i++}`; have.add(name); names.push(name);
        b.shapes.push({ name, d: R.encodeDeltas(deltas(base, baseMesh(t.geometry || {}))), src: t.id, srev: geometryKey(t.geometry), rev: rid() });
        if (hideTargets) t.visible = false;
      }
    });
    return { ok: true, shapes: names };
  }
  const rid = () => Math.random().toString(36).slice(2, 9);
  function deltas(base, target) { const f = new Float32Array(base.v.length * 3); base.v.forEach((p, i) => { const q = target.v[i] || p; f[i * 3] = q[0] - p[0]; f[i * 3 + 1] = q[1] - p[1]; f[i * 3 + 2] = q[2] - p[2]; }); return f; }
  /** Blend shapes whose target was edited take its new shape (called after every change). Returns true if any changed. */
  function followTargets() {
    let changed = false;
    for (const b of recs()) {
      if (!b.shapes?.length) continue; let base = null;
      for (const s of b.shapes) {
        const t = s.src && E.rec(s.src); if (!t || t.type !== 'mesh') continue; const k = geometryKey(t.geometry); if (k === s.srev) continue;
        base ||= baseMesh(b.geometry || {}); const tm = baseMesh(t.geometry || {}); if (tm.v.length !== base.v.length) continue;
        s.d = R.encodeDeltas(deltas(base, tm)); s.srev = k; s.rev = rid(); changed = true;
      }
    }
    return changed;
  }
  /** A copy of the base beside it, linked as a new blend shape: change the copy (Edit or Sculpt mode) and the shape follows. */
  function sculptTarget(baseId, name = 'Shape') {
    const b = E.rec(baseId); if (b?.type !== 'mesh') return { error: 'Select a shape first.' };
    const base = baseMesh(b.geometry || {}); const o = live(baseId); const size = o ? new THREE.Box3().setFromObject(o).getSize(V()) : new THREE.Vector3(1, 1, 1);
    let tid = null, sname = name;
    E.edit('Add a shape to sculpt', () => {
      if (b.geometry?.kind !== 'mesh') b.geometry = meshGeometry(base, {});
      const t = newRecord('box', { name: E.uniqueName(b.name + ' ' + name) }); t.geometry = meshGeometry(base, b.geometry); t.material = { ...(b.material || {}) };
      t.position = [b.position[0] + Math.max(0.5, size.x * 1.3), b.position[1], b.position[2]]; t.rotation = b.rotation.slice(); t.scale = b.scale.slice(); E.doc.objects.push(t); tid = t.id;
      const have = new Set((b.shapes || []).map((s) => s.name)); let i = 2; while (have.has(sname)) sname = `${name} ${i++}`;
      b.shapes = [...(b.shapes || []), { name: sname, d: R.encodeDeltas(new Float32Array(base.v.length * 3)), src: t.id, srev: geometryKey(t.geometry), rev: rid() }];
      b.shapeW = { ...(b.shapeW || {}), [sname]: 1 };
    });
    return { ok: true, target: tid, shape: sname };
  }
  function removeBlendShape(baseId, name) {
    const b = E.rec(baseId); if (!b?.shapes?.some((s) => s.name === name)) return { error: 'No blend shape called ' + name };
    E.edit('Delete blend shape', () => { b.shapes = b.shapes.filter((s) => s.name !== name); if (!b.shapes.length) delete b.shapes; if (b.shapeW) delete b.shapeW[name]; if (b.keys) delete b.keys['shape:' + name]; });
    return { ok: true };
  }
  function renameBlendShape(baseId, from, to) {
    const b = E.rec(baseId); to = String(to || '').trim(); if (!to || !b?.shapes?.some((s) => s.name === from)) return { error: 'Nothing to rename.' };
    if (b.shapes.some((s) => s.name === to)) return { error: 'There is already a shape called ' + to };
    E.edit('Rename blend shape', () => { b.shapes = b.shapes.map((s) => (s.name === from ? { ...s, name: to } : s)); A.renameShapeChannel(b, from, to); });
    return { ok: true };
  }
  function setShapeWeight(baseId, name, w, { soft = true } = {}) {
    const b = E.rec(baseId); if (!b?.shapes?.some((s) => s.name === name)) return { error: 'No blend shape called ' + name };
    E.edit('Blend shape amount', () => { A.CHANNELS['shape:' + name].set(b, Math.max(0, Math.min(1, +w || 0))); }, { soft, merge: soft }); return { ok: true };
  }

  /* ---------------- Driven keys ---------------- */
  /** Remember: when the driver's channel has its value now, the driven channel has its value now. */
  function setDrivenKey(drivenId, ch, c, src) {
    const d = E.rec(drivenId), s = E.rec(src?.id); if (!d || !s) return { error: 'Choose a driver and a driven object.' };
    if (!A.CHANNELS[ch] || !A.CHANNELS[src.ch]) return { error: 'Unknown channel.' };
    const val = (r, chn, k) => { const v = A.CHANNELS[chn].get(r); return Array.isArray(v) ? +v[k || 0] : typeof v === 'boolean' ? (v ? 1 : 0) : +v; };
    const x = +val(s, src.ch, src.c).toFixed(4), y = +val(d, ch, c).toFixed(5);
    E.edit('Set driven key', () => {
      const list = (d.drv ||= []); let e = list.find((q) => q.ch === ch && (q.c || 0) === (c || 0) && q.src.id === src.id && q.src.ch === src.ch && (q.src.c || 0) === (src.c || 0));
      if (!e) { e = { ch, c: c || 0, src: { id: src.id, ch: src.ch, c: src.c || 0 }, keys: [] }; list.push(e); }
      e.keys = [...e.keys.filter((k) => Math.abs(k[0] - x) > 1e-4), [x, y]].sort((a, b) => a[0] - b[0]);
    });
    return { ok: true, driver: x, driven: y };
  }
  function removeDriven(drivenId, i = null) {
    const d = E.rec(drivenId); if (!d?.drv?.length) return { error: 'Nothing is driven here.' };
    E.edit('Remove driven keys', () => { d.drv = i == null ? [] : d.drv.filter((_, k) => k !== i); if (!d.drv.length) delete d.drv; }); return { ok: true };
  }

  /* ---------------- Controls ---------------- */
  /** A control for each selected joint (nested like the joints); each joint turns with its control (the top one moves too). */
  function addFKControls(ids, { shape = 'circle', color = '#f5c242' } = {}) {
    const joints = [...new Map((ids || []).flatMap((x) => (isJoint(E.rec(x)) ? [E.rec(x)] : [])).map((r) => [r.id, r])).values()];
    if (!joints.length) return { error: 'Select the joints that should get controls.' };
    const set = new Set(joints.map((j) => j.id)); const made = new Map();
    const depth = (r) => { let d = 0; for (let x = r; x?.parent; x = E.rec(x.parent)) d++; return d; };
    joints.sort((a, b) => depth(a) - depth(b));
    E.edit('Add controls', () => {
      const map = byId();
      for (const j of joints) {
        let up = j.parent; while (up && !set.has(up)) up = E.rec(up)?.parent; const parent = up ? made.get(up) : null;
        const child = recs().find((k) => k.parent === j.id && isJoint(k)); const P = livePos(j.id); const len = child ? P.distanceTo(livePos(child.id)) : 0.2;
        const c = newRecord('control', { name: E.uniqueName(j.name + ' control'), shape, size: Math.max(0.05, Math.min(1, len * 0.45)), color, parent }); c.control.axis = 'x';
        E.doc.objects.push(c); map.set(c.id, c); setWorld(c, liveWorld(j.id), map); made.set(j.id, c.id);
        j.cons = [...(j.cons || []).filter((x) => x.type !== 'orient' && x.type !== 'parent'), { type: up ? 'orient' : 'parent', targets: [{ id: c.id, w: 1 }], on: true }];
      }
    });
    return { ok: true, controls: made.size };
  }
  function addControl(shape = 'circle', at = null) {
    const r = newRecord('control', { name: E.uniqueName('Control'), shape }); if (at) r.position = at.map(r5);
    E.addObject(r); return { ok: true, id: r.id };
  }

  /** Ids a duplicated rig points at, moved to the copies (skins, IK, constraints, driven keys). */
  function remapRefs(copies, map) {
    const m = (x) => map.get(x) || x;
    for (const r of copies) {
      if (r.skin?.joints) { r.skin.joints = r.skin.joints.map(m); if (r.skin.pose) r.skin.pose = Object.fromEntries(Object.entries(r.skin.pose).map(([k, v]) => [m(k), v])); }
      if (r.ik) r.ik = { ...r.ik, start: m(r.ik.start), end: m(r.ik.end), poleId: r.ik.poleId ? m(r.ik.poleId) : r.ik.poleId };
      if (r.cons) r.cons = r.cons.map((c) => ({ ...c, targets: c.targets.map((t) => ({ ...t, id: m(t.id) })), ...(c.upId ? { upId: m(c.upId) } : {}) }));
      if (r.drv) r.drv = r.drv.map((d) => ({ ...d, src: { ...d.src, id: m(d.src.id) } }));
      if (r.shapes) r.shapes = r.shapes.map((s) => (s.src ? { ...s, src: m(s.src) } : s));
    }
  }

  return { jointTree, rootOf, jointsFor, addChain, orientJoints, addSkeleton, mirrorJoints, bindSkin, unbindSkin, bindPose, smoothSkin, addIK, constrain, removeConstraints, CONS,
    addBlendShapes, followTargets, sculptTarget, removeBlendShape, renameBlendShape, setShapeWeight, setDrivenKey, removeDriven, addFKControls, addControl, remapRefs, setWorld, boneQuat, live, livePos, liveWorld, byId };
}
export { MODIFIERS };
