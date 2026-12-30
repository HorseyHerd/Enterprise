// Enterprise 3D: assistant tools for rigging and deformers. The on-device assistant (or any model the person chose) can add
// skeletons, bind shapes to them, add IK handles, constraints, blend shapes, driven keys and controls, and bend shapes with
// lattices and the other deformers. Each tool does one undoable change and says plainly what it did.
import * as A from './anim.js';
import { MODIFIERS } from './mesh.js';
import { SKELETONS, CONTROL_SHAPES } from './rig.js';
import { DEFORMERS } from './deform-ui.js';

const COMP = { x: 0, y: 1, z: 2 };
/** "rotation.x" → { ch: 'rotation', c: 0 }; "shape:Smile" → { ch: 'shape:Smile', c: 0 }. */
function parseChannel(s) {
  const str = String(s || '').trim(); if (!str) return null;
  if (/^shape:/i.test(str)) return { ch: 'shape:' + str.slice(6), c: 0 };
  const [name, comp] = str.split('.'); const alias = { move: 'position', translate: 'position', pos: 'position', rotate: 'rotation', rot: 'rotation', turn: 'rotation', size: 'scale' }[name.toLowerCase()] || name;
  return A.CHANNELS[alias] ? { ch: alias, c: COMP[(comp || 'x').toLowerCase()] ?? 0 } : null;
}

export function rigTools(E, T, { findRec, rig, deform }) {
  const ops = rig?.ops; const tools = [];
  const nf = (n) => ({ error: `No object named "${n}". Use list_objects to see names.` });
  const names = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(String);
  const recsOf = (v) => { const out = []; for (const n of names(v)) { const r = findRec(n); if (!r) return { missing: n }; out.push(r); } return { list: out }; };
  const isJoint = (r) => r?.type === 'joint';

  if (ops) {
    tools.push(T('rig_skeleton', 'Add a skeleton or joints', `Add joints that shapes can be bound to (bind_skin), posed (update_object rotation on a joint) and animated (set_keyframe on joints). kind: ${Object.entries(SKELETONS).map(([k, s]) => `${k} (${s.desc.toLowerCase()})`).join('; ')}; or custom with points [[x, y, z], ...] in meters (a chain from the first to the last) and optional names and parent (a joint to hang it from). fit: a shape to fit a ready-made skeleton to (its size and place). mirror: a joint name; copies that chain to the other side (left/right names swap). Joint names: ${Object.entries(SKELETONS).filter(([k]) => k !== 'chain').map(([k, s]) => `${k}: ${s.joints.map((j) => j[0]).join(', ')}`).join('. ')} (a number is added when a name is taken).`,
      { kind: { type: 'string' }, fit: { type: 'string' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, names: { type: 'array', items: { type: 'string' } }, parent: { type: 'string' }, mirror: { type: 'string' } },
      async (a) => {
        if (a.mirror) { const j = findRec(a.mirror); if (!isJoint(j)) return { error: `"${a.mirror}" is not a joint.` }; const res = ops.mirrorJoints(j.id); return res.error ? res : { ok: true, mirrored: E.rec(res.root)?.name, joints: res.joints }; }
        if ((a.kind || 'custom') === 'custom' || a.points) {
          const pts = (a.points || []).filter((p) => Array.isArray(p) && p.length === 3 && p.every((x) => isFinite(+x))).map((p) => p.map(Number)); if (pts.length < 1) return { error: 'Give points: [[x, y, z], ...] (at least one), or a kind of skeleton.' };
          const parent = a.parent ? findRec(a.parent) : null; if (a.parent && !isJoint(parent)) return { error: `"${a.parent}" is not a joint.` };
          const res = ops.addChain(pts, { parent: parent?.id || null, names: Array.isArray(a.names) ? a.names.map(String) : null, label: 'AI: add joints' }); return res.ok ? { ok: true, joints: res.ids.map((x) => E.rec(x)?.name) } : res;
        }
        const kind = { person: 'human', people: 'human', biped: 'human', human: 'human', animal: 'animal', 'four-legged': 'animal', quadruped: 'animal', dog: 'animal', horse: 'animal', cat: 'animal', chain: 'chain', tail: 'chain', rope: 'chain' }[String(a.kind).toLowerCase()];
        if (!kind) return { error: 'kind: ' + Object.keys(SKELETONS).join(', ') + ', or custom with points.' };
        const fit = a.fit ? findRec(a.fit) : null; if (a.fit && !fit) return nf(a.fit);
        const res = ops.addSkeleton(kind, fit?.id || null); return res.ok ? { ok: true, root: E.rec(res.root)?.name, joints: res.joints, note: 'Bind shapes to it with bind_skin.' } : res;
      }));
    tools.push(T('bind_skin', 'Bind shapes to a skeleton', 'Make shapes follow a skeleton (skinning): each point follows the nearest joints, smoothly. action: bind (default), detach (the shapes stop following and keep their look), bind_pose (every joint back where it was when bound), smooth (smooth the weights of one shape; passes 1-10). shapes: names; skeleton: any joint of it (default: the only skeleton). max_influences: joints per point, 1-4 (4 is smoothest). smoothness: 0-10.',
      { action: { type: 'string' }, shapes: { type: 'array', items: { type: 'string' } }, skeleton: { type: 'string' }, max_influences: { type: 'number' }, smoothness: { type: 'number' }, passes: { type: 'number' } },
      async (a) => {
        const act = String(a.action || 'bind').toLowerCase(); const s = recsOf(a.shapes); if (s.missing) return nf(s.missing);
        if (act === 'bind_pose') { const res = ops.bindPose(s.list.map((r) => r.id)); return res.error ? res : { ok: true }; }
        if (act === 'detach') { const res = ops.unbindSkin(s.list.map((r) => r.id)); return res.error ? res : { ok: true, detached: s.list.map((r) => r.name) }; }
        if (act === 'smooth') { if (!s.list[0]) return { error: 'Name the shape whose weights to smooth.' }; const res = ops.smoothSkin(s.list[0].id, Math.max(1, Math.min(10, Math.round(+a.passes || 2)))); return res.error ? res : { ok: true }; }
        const sk = a.skeleton ? findRec(a.skeleton) : null; if (a.skeleton && !isJoint(sk)) return { error: `"${a.skeleton}" is not a joint.` };
        const res = ops.bindSkin(s.list.map((r) => r.id), sk ? [ops.rootOf(sk.id)?.id || sk.id] : [], { maxInfluences: isFinite(+a.max_influences) && a.max_influences != null ? Math.max(1, Math.min(4, Math.round(+a.max_influences))) : 4, smooth: isFinite(+a.smoothness) && a.smoothness != null ? Math.max(0, Math.min(10, +a.smoothness)) : undefined });
        return res.ok ? { ok: true, shapes: res.shapes.map((x) => x.name), joints: res.joints, note: 'Pose the joints (update_object rotation) or key them (set_keyframe) to move the shapes.' } : res;
      }));
    tools.push(T('ik_handle', 'Add an IK handle', 'Inverse kinematics: move one handle and the whole limb bends to reach it (an arm reaching, a foot planted on the ground). start and end: joints of one chain (e.g. Left arm → Left wrist, Left leg → Left ankle). pole: also add a pole control that sets which way the middle joint (elbow, knee) points (default true for three joints).',
      { start: { type: 'string' }, end: { type: 'string' }, pole: { type: 'boolean' } },
      async (a) => {
        const s = findRec(a.start), e = findRec(a.end); if (!isJoint(s)) return { error: `"${a.start}" is not a joint.` }; if (!isJoint(e)) return { error: `"${a.end}" is not a joint.` };
        const res = ops.addIK(s.id, e.id, { pole: a.pole !== false }); return res.ok ? { ok: true, handle: E.rec(res.handle)?.name, pole: res.pole ? E.rec(res.pole)?.name : null, joints: res.joints, note: 'Move or key the handle to move the limb.' } : res;
      }, ['start', 'end']));
    tools.push(T('constrain', 'Make one object follow another', `Constraints: follower follows targets (several targets share the pull). type: ${Object.entries(ops.CONS).map(([k, v]) => `${k} (${v.toLowerCase()})`).join(', ')}: point follows the position, orient the turn, parent both (like being held), scale the size, aim keeps pointing at the target (eyes, cameras, spotlights). keep_offset: keep the current distance and turn (default true for parent and orient). remove: true takes the follower's constraints off (of this type, or all).`,
      { type: { type: 'string' }, targets: { type: 'array', items: { type: 'string' } }, follower: { type: 'string' }, keep_offset: { type: 'boolean' }, remove: { type: 'boolean' } },
      async (a) => {
        const f = findRec(a.follower); if (!f) return nf(a.follower); const type = String(a.type || '').toLowerCase();
        if (a.remove) { const res = ops.removeConstraints([f.id], ops.CONS[type] ? type : undefined); return res.error ? res : { ok: true }; }
        if (!ops.CONS[type]) return { error: 'type: ' + Object.keys(ops.CONS).join(', ') };
        const t = recsOf(a.targets); if (t.missing) return nf(t.missing); if (!t.list.length) return { error: 'Name at least one target to follow.' };
        const res = ops.constrain(type, t.list.map((r) => r.id), f.id, a.keep_offset == null ? {} : { keepOffset: !!a.keep_offset }); return res.ok ? { ok: true, type: res.type, follows: res.follows } : res;
      }, ['type', 'follower']));
    tools.push(T('blend_shape', 'Blend shapes (face shapes, corrective shapes)', 'Blend shapes morph a shape toward edited copies of it (a smile, a blink, a muscle bulge); each has an amount from 0 to 1 that can be keyed. action: add (targets: edited copies with the same points, base: the shape they change), sculpt (makes a copy of base to sculpt or edit, already linked; name it), amount (set name to amount 0-1; with time, keys it at that second), rename (name → to), delete (name).',
      { action: { type: 'string' }, base: { type: 'string' }, targets: { type: 'array', items: { type: 'string' } }, name: { type: 'string' }, amount: { type: 'number' }, time: { type: 'number' }, to: { type: 'string' } },
      async (a) => {
        const b = findRec(a.base); if (!b) return nf(a.base); if (b.type !== 'mesh') return { error: `${b.name} is not a shape.` }; const act = String(a.action || 'add').toLowerCase();
        if (act === 'add') { const t = recsOf(a.targets); if (t.missing) return nf(t.missing); const res = ops.addBlendShapes(b.id, t.list.map((r) => r.id)); return res.ok ? { ok: true, shapes: res.shapes } : res; }
        if (act === 'sculpt') { const res = ops.sculptTarget(b.id, a.name || 'Shape'); return res.ok ? { ok: true, target: E.rec(res.target)?.name, shape: res.shape, note: 'Edit or sculpt the copy; the base follows it.' } : res; }
        if (act === 'rename') return ops.renameBlendShape(b.id, a.name, a.to);
        if (act === 'delete') return ops.removeBlendShape(b.id, a.name);
        if (act === 'amount') {
          if (!b.shapes?.some((s) => s.name === a.name)) return { error: `No blend shape called "${a.name}". It has: ${(b.shapes || []).map((s) => s.name).join(', ') || 'none'}.` };
          const v = Math.max(0, Math.min(1, +a.amount || 0));
          if (a.time != null && isFinite(+a.time)) { E.edit('AI: key ' + a.name, () => { A.setKey(b, 'shape:' + a.name, Math.max(0, +a.time), v); A.CHANNELS['shape:' + a.name].set(b, v); }, { soft: true }); E.timeline?.fitLength?.(true); return { ok: true, keyed: a.time, amount: v }; }
          return ops.setShapeWeight(b.id, a.name, v, { soft: false });
        }
        return { error: 'action: add, sculpt, amount, rename or delete.' };
      }, ['base']));
    tools.push(T('driven_key', 'Driven keys: one value drives another', 'Link channels: when the driver changes, the driven follows a curve through your pairs (a finger curl driving every knuckle, a slider driving a smile, a door handle driving the door). driver and driven: "Object.channel", channel one of position.x/y/z, rotation.x/y/z (degrees), scale.x/y/z, opacity, shape:Name (a blend shape). pairs: [[driver value, driven value], ...] (two or more). remove: true takes the driven object\'s driven keys off.',
      { driver: { type: 'string' }, driven: { type: 'string' }, pairs: { type: 'array', items: { type: 'array', items: { type: 'number' } } }, remove: { type: 'boolean' } },
      async (a) => {
        const split = (s) => { const str = String(s || ''); const i = str.search(/\.(position|rotation|scale|opacity|visible|color|move|rotate|turn|size|shape:)/i); return i < 0 ? [str, ''] : [str.slice(0, i), str.slice(i + 1)]; };
        const [dn, dch] = split(a.driven); const d = findRec(dn); if (!d) return nf(dn);
        if (a.remove) return ops.removeDriven(d.id);
        const [sn, sch] = split(a.driver); const s = findRec(sn); if (!s) return nf(sn);
        const cd = parseChannel(dch), cs = parseChannel(sch); if (!cd || !cs) return { error: 'Channels look like "Box.rotation.y" or "Face.shape:Smile".' };
        const keys = (a.pairs || []).filter((p) => Array.isArray(p) && p.length === 2 && p.every((x) => isFinite(+x))).map((p) => [+p[0], +p[1]]).sort((x, y) => x[0] - y[0]); if (keys.length < 2) return { error: 'Give two or more pairs: [[driver value, driven value], ...].' };
        E.edit('AI: driven keys', () => { const list = (d.drv ||= []).filter((q) => !(q.ch === cd.ch && (q.c || 0) === cd.c && q.src.id === s.id && q.src.ch === cs.ch && (q.src.c || 0) === cs.c)); list.push({ ch: cd.ch, c: cd.c, src: { id: s.id, ch: cs.ch, c: cs.c }, keys }); d.drv = list; });
        return { ok: true, driver: `${s.name}.${sch}`, driven: `${d.name}.${dch}`, pairs: keys.length };
      }, ['driver', 'driven']));
    tools.push(T('rig_controls', 'Add controls to joints', `Easy-to-grab controls for animators: each joint turns with its control (the top one moves too). joints: names (a single top joint takes its whole chain). shape: ${Object.keys(CONTROL_SHAPES).join(', ')}. color: hex.`,
      { joints: { type: 'array', items: { type: 'string' } }, shape: { type: 'string' }, color: { type: 'string' } },
      async (a) => {
        const j = recsOf(a.joints); if (j.missing) return nf(j.missing); let ids = j.list.filter(isJoint).map((r) => r.id); if (!ids.length) return { error: 'Name the joints that should get controls.' };
        if (ids.length === 1) ids = ops.jointTree(ids[0]).map((r) => r.id);
        const res = ops.addFKControls(ids, { shape: CONTROL_SHAPES[a.shape] ? a.shape : 'circle', color: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : undefined }); return res.error ? res : { ok: true, controls: res.controls };
      }));
  }

  if (deform) {
    tools.push(T('deformer', 'Bend shapes with deformers', `Deformers bend shapes and stay editable (Attributes ▸ Modifiers). action: add (default) with kind: lattice (a cage of points; divisions [x, y, z], 2-10 each), follow_curve (the shapes bend along a curve: give curve), ${DEFORMERS.map((k) => `${k} (${MODIFIERS[k].desc.replace(/\.$/, '').toLowerCase()}; settings ${Object.entries(MODIFIERS[k].params).map(([p, v]) => `${p}=${v}`).join(', ')})`).join('; ')}. move_lattice moves lattice points: moves [{ at: [i, j, k] (counted from 0 along x, y, z), by: [dx, dy, dz] in meters }]. to_blend_shape turns the shape's first deformer into a blend shape whose amount can be keyed.`,
      { action: { type: 'string' }, kind: { type: 'string' }, objects: { type: 'array', items: { type: 'string' } }, curve: { type: 'string' }, settings: { type: 'object' }, divisions: { type: 'array', items: { type: 'number' } }, moves: { type: 'array', items: { type: 'object' } }, name: { type: 'string' } },
      async (a) => {
        const o = recsOf(a.objects); if (o.missing) return nf(o.missing); const shapes = o.list.filter((r) => r.type === 'mesh'); const act = String(a.action || 'add').toLowerCase().replace(/[\s-]+/g, '_');
        if (!shapes.length) return { error: 'Name one or more shapes (objects).' };
        if (act === 'to_blend_shape') return deform.bakeToShape(shapes[0].id, a.name);
        if (act === 'move_lattice') {
          const r = shapes[0]; const m = r.modifiers?.find((x) => x?.type === 'lattice'); if (!m) return { error: `${r.name} has no lattice. Add one first (kind lattice).` };
          const div = (m.div || [3, 3, 3]).map(Number); const n = div[0] * div[1] * div[2]; const pts = Array.isArray(m.pts) && m.pts.length === n * 3 ? m.pts.slice() : new Array(n * 3).fill(0); let moved = 0;
          for (const mv of a.moves || []) { const at = mv?.at, by = mv?.by; if (!Array.isArray(at) || !Array.isArray(by) || at.length !== 3 || by.length !== 3) continue; const [i, j, k] = at.map((x) => Math.round(+x)); if (i < 0 || j < 0 || k < 0 || i >= div[0] || j >= div[1] || k >= div[2]) continue; const q = ((i * div[1] + j) * div[2] + k) * 3; for (let c = 0; c < 3; c++) pts[q + c] = Math.round(((+pts[q + c] || 0) + (+by[c] || 0)) * 10000) / 10000; moved++; }
          if (!moved) return { error: `Give moves like [{ "at": [0, ${div[1] - 1}, 0], "by": [0, 0.5, 0] }] with at inside ${div.join(' × ')}.` };
          E.edit('AI: move lattice points', () => { r.modifiers = r.modifiers.map((x) => (x === m ? { ...x, pts } : x)); }); return { ok: true, moved, divisions: div };
        }
        const kind = String(a.kind || '').toLowerCase().replace(/[\s-]+/g, '_');
        if (kind === 'lattice') { const res = deform.addLattice(shapes.map((r) => r.id), { div: Array.isArray(a.divisions) ? a.divisions : [3, 3, 3], edit: false }); return res.ok ? { ...res, note: 'Move its points with move_lattice (or the person edits them in the view).' } : res; }
        if (kind === 'follow_curve' || kind === 'path' || kind === 'curve') { const c = findRec(a.curve); if (!c || c.type !== 'curve') return { error: a.curve ? `"${a.curve}" is not a curve.` : 'Give the curve to follow.' }; return deform.followCurve([...shapes.map((r) => r.id), c.id]); }
        if (!DEFORMERS.includes(kind)) return { error: 'kind: lattice, follow_curve, ' + DEFORMERS.join(', ') };
        const res = deform.addDeformer(kind, shapes.map((r) => r.id)); if (!res.ok) return res;
        const def = MODIFIERS[kind]; const skipped = [];
        if (a.settings && typeof a.settings === 'object') E.edit('AI: ' + def.label.toLowerCase(), () => {
          for (const r of shapes) { const m = r.modifiers[r.modifiers.length - 1]; if (m?.type !== kind) continue;
            for (const [k, v] of Object.entries(a.settings)) { const d = def.params[k]; if (d === undefined) { if (!skipped.includes(k)) skipped.push(k); continue; } if (typeof d === 'boolean') m[k] = !!v; else if (k === 'axis' || k === 'up') { if (COMP[String(v).toLowerCase()] != null) m[k] = String(v).toLowerCase(); } else if (isFinite(+v)) m[k] = +v; }
            r.modifiers = r.modifiers.slice(); }
        }, { merge: true });
        return { ok: true, added: def.label, shapes: res.shapes, ...(skipped.length ? { skipped } : {}) };
      }, ['objects']));
  }
  return tools;
}
