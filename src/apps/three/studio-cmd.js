// The command language of Enterprise 3D's command line (Studio workspace). One command per line, words separated by
// spaces, "quotes" for names with spaces, flags start with a dash:  cube 2 1 1   move 0 1 0 -r   select -all
// Shelf buttons you make yourself run commands too. JavaScript mode runs code with the editor's API instead.
import * as THREE from 'three';
import { newRecord, PRIMITIVES, MATERIAL_PRESETS } from './build.js';
import * as A from './anim.js';
import { SENSORS, sensorOf, fovFromFocal } from './lens.js';

/** Words of a line: quoted text stays together; flags (-all, -r) are separate from negative numbers (-2). */
export function tokenize(line) {
  const out = []; const re = /"([^"]*)"|'([^']*)'|(\S+)/g; let m;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}
function parseArgs(words) {
  const pos = [], flags = {};
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/^-[a-z]/i.test(w)) { const k = w.slice(1).toLowerCase(); const nx = words[i + 1]; if (nx != null && !/^-[a-z]/i.test(nx) && FLAG_VALUES.has(k)) { flags[k] = nx; i++; } else flags[k] = true; }
    else pos.push(w);
  }
  return { pos, flags, nums: pos.map(Number).filter((n) => Number.isFinite(n)) };
}
const FLAG_VALUES = new Set(['name', 'n', 'type', 't', 'color', 'c', 'preset', 'p', 'at', 'sensor', 'spacing', 'slope', 'seed', 'radius', 'strength', 'hold', 'blast', 'reach', 'mass', 'bounce', 'shape', 'pin', 'weight', 'stiff', 'detail', 'overhang']);

/** env: { E, studio }. Returns { run(line) -> { ok, result } | { error }, list, help(name) }. */
export function createCommands(env) {
  const { E } = env;
  const sel = () => E.selIds().map((id) => E.rec(id)).filter(Boolean);
  const need = () => { const s = sel(); if (!s.length) throw new Error('Select something first.'); return s; };
  const names = (recs) => recs.map((r) => r.name).join(', ');
  const fps = () => A.animSettings(E.doc).fps;
  const aspect = () => { const [w, hh] = String(E.doc?.anim?.size || '1920x1080').split('x').map(Number); return w / hh || 16 / 9; };
  const vec3 = (n, base) => (n.length >= 3 ? n.slice(0, 3) : n.length === 1 ? [n[0], n[0], n[0]] : null) || base;
  function add(kind, o = {}, opts = {}) { const r = newRecord(kind, o); E.addObject(r, opts); return r.name; }
  function transform(ch, { nums, flags }, label) {
    const recs = need(); const v = vec3(nums, null); if (!v) throw new Error(`Give three numbers (x y z)${ch === 'scale' ? ', or one for every axis' : ''}.`);
    E.edit(label, () => { for (const r of recs) { const cur = A.CHANNELS[ch].get(r); A.CHANNELS[ch].set(r, flags.r || flags.relative ? cur.map((x, i) => (ch === 'scale' ? x * v[i] : x + v[i])) : v); } });
    return names(recs);
  }
  const C = {
    help: { args: '[command]', desc: 'List the commands, or explain one', run: ({ pos }) => (pos[0] ? help(pos[0]) : 'Commands: ' + Object.keys(C).sort().join(', ') + '. Type help and a command for more.') },
    ls: { args: '', desc: 'List the objects in the scene', run: () => E.doc.objects.map((r) => r.name).join(', ') || '(the scene is empty)' },
    select: { args: 'names… | -all | -none | -add names… | -type mesh|light|camera…', desc: 'Select objects by name (* matches anything)', run: ({ pos, flags }) => {
      if (flags.none) { E.select(null); return 'Nothing selected'; }
      let recs = flags.all ? E.doc.objects.filter((r) => r.visible !== false) : [];
      if (flags.type || flags.t) { const t = String(flags.type || flags.t).toLowerCase(); recs = E.doc.objects.filter((r) => r.type === t || r.light?.kind === t || r.geometry?.kind === t); }
      for (const n of pos) { const re = new RegExp('^' + n.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i'); const hit = E.doc.objects.filter((r) => re.test(r.name)); if (!hit.length) throw new Error(`No object named “${n}”.`); recs.push(...hit); }
      if (flags.add) recs = [...sel(), ...recs];
      if (!recs.length) throw new Error('Name what to select, or use -all.');
      E.setSelection(recs.map((r) => r.id), recs[recs.length - 1].id); return names(recs);
    } },
    move: { args: 'x y z [-r]', desc: 'Place the selection (-r: move it by that much)', run: (a) => transform('position', a, 'Move') },
    rotate: { args: 'x y z [-r]', desc: 'Turn the selection, in degrees (-r: by that much)', run: (a) => transform('rotation', a, 'Rotate') },
    scale: { args: 'x y z | s [-r]', desc: 'Size the selection (-r: multiply)', run: (a) => transform('scale', a, 'Scale') },
    delete: { args: '', desc: 'Delete the selection', run: () => { const n = need().length; E.removeSelected(); return `${n} deleted`; } },
    duplicate: { args: '', desc: 'Copy the selection', run: () => { need(); E.duplicate(E.topSelected()); return names(sel()); } },
    group: { args: '', desc: 'Put the selection in a group', run: () => { need(); E.groupSelected(); return E.selected?.name; } },
    parent: { args: 'name', desc: 'Put the selection inside an object (none: take it out)', run: ({ pos }) => { const recs = need(); const p = pos[0] && pos[0] !== 'none' ? E.findRec(pos[0]) : null; if (pos[0] && pos[0] !== 'none' && !p) throw new Error(`No object named “${pos[0]}”.`); for (const r of recs) if (r !== p) E.setParent(r.id, p?.id || null); return p ? `Inside ${p.name}` : 'Taken out of groups'; } },
    hide: { args: '', desc: 'Hide the selection', run: () => { const recs = need(); E.edit('Hide', () => { for (const r of recs) r.visible = false; }); return names(recs); } },
    show: { args: '[-all]', desc: 'Show the selection (or everything)', run: ({ flags }) => { const recs = flags.all ? E.doc.objects : need(); E.edit('Show', () => { for (const r of recs) r.visible = true; }); return flags.all ? 'Everything shown' : names(recs); } },
    rename: { args: 'name', desc: 'Rename the selected object', run: ({ pos }) => { const r = need()[0]; if (!pos[0]) throw new Error('Give the new name.'); E.edit('Rename', () => { r.name = E.uniqueName(pos.join(' ')); }); return r.name; } },
    color: { args: '#rrggbb', desc: 'Color the selected shapes', run: ({ pos }) => { const c = pos[0]; if (!/^#?[0-9a-f]{6}$/i.test(c || '')) throw new Error('Give a color like #ff8800.'); const recs = need().filter((r) => r.material); E.edit('Color', () => { for (const r of recs) r.material = { ...r.material, color: c[0] === '#' ? c : '#' + c }; }); return names(recs); } },
    material: { args: 'preset', desc: 'Give the selection a material: ' + Object.keys(MATERIAL_PRESETS).join(', '), run: ({ pos }) => { const p = MATERIAL_PRESETS[pos[0]]; if (!p) throw new Error('Materials: ' + Object.keys(MATERIAL_PRESETS).join(', ')); const recs = need().filter((r) => r.material); E.edit('Material', () => { for (const r of recs) { r.material = { ...p, preset: pos[0] }; delete r.material.label; } }); return names(recs); } },
    light: { args: 'sun|point|spot|area|sky', desc: 'Add a light (area: a soft box)', run: ({ pos }) => add({ sun: 'sun', point: 'point', bulb: 'point', spot: 'spot', area: 'area', softbox: 'area', sky: 'hemisphere' }[pos[0] || 'point'] || 'point', {}, { ground: false }) },
    camera: { args: '', desc: 'Add a camera where you are looking from', run: () => { E.cameraFromView(); return E.selected?.name || 'Camera'; } },
    lens: { args: 'mm [-sensor ff|s35|lf|f65|apsc|t43|s16|phone]', desc: 'Put a lens on the selected camera (focal length in mm)', run: ({ nums, flags }) => {
      const cams = need().filter((r) => r.type === 'camera'); if (!cams.length) throw new Error('Select a camera.'); const mm = nums[0]; if (!(mm > 0)) throw new Error('Give a focal length in mm, like lens 35.');
      const sensor = flags.sensor && SENSORS[flags.sensor] ? flags.sensor : null; if (flags.sensor && !sensor) throw new Error('Sensors: ' + Object.keys(SENSORS).join(', '));
      E.edit('Lens', () => { for (const r of cams) { r.camera = { ...r.camera, ...(sensor ? { sensor } : {}), focal: mm }; r.camera.fov = Math.round(fovFromFocal(mm, sensorOf(r.camera), aspect()) * 1000) / 1000; } });
      return `${mm} mm on ${names(cams)}`;
    } },
    kelvin: { args: 'k|off', desc: 'Set the selected lights’ color temperature, like kelvin 3200 (off: back to their color)', run: ({ pos, nums }) => { const ls = need().filter((r) => r.type === 'light' && !['ambient', 'hemisphere'].includes(r.light?.kind)); if (!ls.length) throw new Error('Select a light.'); const off = pos[0] === 'off'; const k = Math.round(nums[0]); if (!off && !(k >= 1000 && k <= 25000)) throw new Error('Give a temperature from 1000 to 25000, like kelvin 5600.'); E.edit('Color temperature', () => { for (const r of ls) { r.light = { ...r.light }; if (off) delete r.light.kelvin; else r.light.kelvin = k; } }); return off ? 'Lights use their colors again' : `${k} K`; } },
    fstop: { args: 'n', desc: 'Set the selected camera’s aperture and turn on its depth of field', run: ({ nums }) => { const cams = need().filter((r) => r.type === 'camera'); if (!cams.length) throw new Error('Select a camera.'); if (!(nums[0] > 0)) throw new Error('Give an f-stop, like fstop 2.8.'); E.edit('Aperture', () => { for (const r of cams) r.camera = { ...r.camera, dof: true, fstop: nums[0], focus: r.camera.focus ?? 5 }; }); return `f/${nums[0]}`; } },
    focus: { args: 'metres | object', desc: 'Focus the selected camera at a distance, or on an object', run: ({ pos, nums }) => {
      const cams = need().filter((r) => r.type === 'camera'); if (!cams.length) throw new Error('Select a camera.');
      if (nums.length) { E.edit('Focus distance', () => { for (const r of cams) { r.camera = { ...r.camera, dof: true, focus: nums[0] }; delete r.camera.focusOn; } }); return `Focus ${nums[0]} m`; }
      const o = pos[0] && E.findRec(pos.join(' ')); if (!o) throw new Error('Give a distance in metres or the name of an object.');
      E.edit('Focus', () => { for (const r of cams) r.camera = { ...r.camera, dof: true, focusOn: o.id }; }); return `Focus on ${o.name}`;
    } },
    smooth: { args: 'on|off|cage [levels]', desc: 'Smooth preview for the selected shapes (rounded by subdividing, in the view and in renders)', run: ({ pos, nums }) => {
      const recs = need().filter((r) => r.type === 'mesh'); if (!recs.length) throw new Error('Select a shape.'); const mode = ['off', 'cage'].includes(pos[0]) ? pos[0] : 'on';
      E.setSmooth(mode, recs.map((r) => r.id)); if (mode !== 'off' && nums[0] > 0) E.edit('Smoothness', () => { for (const r of recs) r.smooth = { ...r.smooth, levels: Math.max(1, Math.min(3, Math.round(nums[0]))) }; });
      return `Smooth preview ${mode === 'off' ? 'off' : 'on'}: ${names(recs)}`;
    } },
    key: { args: '', desc: 'Key the selection at the playhead', run: () => { E.keySelected(); return `Key at frame ${Math.round(E.timeline.time * fps())}`; } },
    frame: { args: 'n', desc: 'Go to a frame (also: currentTime)', run: ({ nums }) => { if (!nums.length) return `Frame ${Math.round(E.timeline.time * fps())}`; E.timeline.setTime(nums[0] / fps()); return `Frame ${nums[0]}`; } },
    play: { args: '[-back]', desc: 'Play the animation (backwards with -back)', run: ({ flags }) => { E.timeline.play(flags.back || flags.b ? -1 : 1); return 'Playing'; } },
    stop: { args: '', desc: 'Stop playing', run: () => { E.timeline.pause(); return 'Stopped'; } },
    range: { args: 'start end', desc: 'The frames that play and loop (range -all: the whole animation)', run: ({ nums, flags }) => {
      if (flags.all) { E.timeline.setSetting({ playStart: undefined, playEnd: undefined }, 'Playback range'); return 'The whole animation plays'; }
      if (nums.length < 2) throw new Error('Give the first and last frame.'); const f = fps(); const a = Math.min(nums[0], nums[1]) / f, b = Math.max(nums[0], nums[1]) / f;
      E.timeline.setSetting({ playStart: a, playEnd: b, length: Math.max(A.animSettings(E.doc).length, b) }, 'Playback range'); return `Frames ${Math.round(a * f)} to ${Math.round(b * f)}`;
    } },
    fps: { args: 'rate', desc: 'Frame rate: ' + A.FRAME_RATES.map(([v]) => v).join(', '), run: ({ nums }) => { if (!nums.length) return `${fps()} frames a second`; E.timeline.setSetting({ fps: nums[0] }, 'Frame rate'); return `${nums[0]} frames a second`; } },
    length: { args: 'seconds', desc: 'How long the animation is', run: ({ nums }) => { if (!nums.length) return `${A.animSettings(E.doc).length} s`; E.timeline.setSetting({ length: Math.max(0.1, nums[0]) }, 'Animation length'); return `${nums[0]} s`; } },
    render: { args: '', desc: 'Render the current view', run: () => { env.render?.(); return 'Rendering'; } },
    export: { args: 'glb|gltf|usdz|obj|ply|stl [-selected]', desc: 'Export the scene (or the selected object) as a 3D model file', run: async ({ pos, flags }) => {
      const fmt = String(pos[0] || 'glb').toLowerCase().replace(/^\./, '');
      if (!['glb', 'gltf', 'usdz', 'obj', 'ply', 'stl'].includes(fmt)) throw new Error('Formats: glb, gltf, usdz, obj, ply, stl.');
      const r = await E.exportModel(fmt, !!(flags.selected || flags.s)); if (r?.error) throw new Error(r.error); return r?.file || 'Exported';
    } },
    script: { args: 'list | open [name] | run [name] | new [name]', desc: 'The scene’s scripts: list them, open the script editor, run one (in its sandbox) or start a new one', run: async ({ pos }) => {
      const what = String(pos[0] || 'open').toLowerCase(), name = pos.slice(1).join(' ').trim(); const S = E.scriptEditor;
      if (what === 'list') { const l = S.list(); return l.length ? l.map((s) => `${s.name} (${s.lines} lines)`).join(', ') : 'This scene has no scripts yet'; }
      if (what === 'new') { E.openScriptEditor(); return S.add(name || 'Script', '// Write your script here, then press Run.\n').name; }
      if (what === 'open') { E.openScriptEditor(); if (name && !S.openScript(name)) throw new Error(`No script named “${name}”.`); return S.current?.name || 'Script editor'; }
      if (what === 'run') {
        if (name && !S.openScript(name)) throw new Error(`No script named “${name}”.`); if (!S.current) throw new Error('This scene has no scripts yet.');
        const r = await S.run(S.current.code, { name: S.current.name }); if (!r.ok) throw new Error(r.line ? `Line ${r.line}: ${r.error}` : r.error);
        return r.output.length ? r.output.slice(-3).join(' · ') : `Ran ${S.current.name}`;
      }
      throw new Error('Use script list, script open, script run or script new.');
    } },
    scenefile: { args: 'save | open | import', desc: 'Save the scene with everything it uses as an .e3d file, open one as its own scene, or bring one into this scene', run: async ({ pos }) => {
      const what = String(pos[0] || 'save').toLowerCase();
      const r = what === 'save' ? await E.saveSceneFile() : what === 'open' ? await E.openSceneFile() : what === 'import' ? await E.importSceneFile() : null;
      if (r === null) { if (!['save', 'open', 'import'].includes(what)) throw new Error('Use scenefile save, scenefile open or scenefile import.'); return 'Nothing picked'; }
      if (r?.error) throw new Error(r.error); return r.file || r.scene || (r.group ? `${r.objects} objects in “${r.group}”` : 'Done');
    } },
    layout: { args: 'single|four|twoH|twoV|threeL|threeT|viewDope', desc: 'Arrange the views', run: ({ pos }) => { env.studio.setLayout(pos[0]); return env.studio.layout; } },
    workspace: { args: 'name', desc: 'Switch workspace (general, modeling, sculpting, animation, rigging, rendering, simple)', run: ({ pos }) => { env.studio.setWorkspace(pos[0]); return pos[0]; } },
    task: { args: 'model|rig|animate|effects|render', desc: 'Switch the task menus', run: ({ pos }) => { env.studio.setTask(pos[0]); return pos[0]; } },
    fit: { args: '[-all]', desc: 'Frame the selection (or everything) in the active view', run: ({ flags }) => { const ids = E.selIds(); E.vp.frame(flags.all || !ids.length ? null : ids.length === 1 ? ids[0] : ids); return 'Framed'; } },
    undo: { args: '', desc: 'Undo', run: () => { E.undo(); return 'Undone'; } },
    redo: { args: '', desc: 'Redo', run: () => { E.redo(); return 'Redone'; } },
    edit: { args: '', desc: 'Edit the selected shape point by point', run: () => { const r = need()[0]; if (r.type !== 'mesh') throw new Error('Select a shape.'); E.editMode.enter(r.id); return 'Editing ' + r.name; } },
    sculpt: { args: '[brush]', desc: 'Sculpt the selected shape', run: ({ pos }) => { const r = need()[0]; if (r.type !== 'mesh') throw new Error('Select a shape.'); E.sculptMode.enter(r.id); if (pos[0]) E.sculptMode.setBrush(pos[0]); return 'Sculpting ' + r.name; } },
  };
  // Shapes: cube 2 1 1, sphere 0.5, cylinder 0.5 2 …
  const shapeArgs = { box: ['width', 'height', 'depth'], sphere: ['radius'], cylinder: ['radiusTop', 'height'], cone: ['radius', 'height'], torus: ['radius', 'tube'], plane: ['width', 'depth'], capsule: ['radius', 'length'], pyramid: ['radius', 'height'] };
  for (const k of Object.keys(PRIMITIVES)) {
    const keys = shapeArgs[k] || []; const nm = k === 'box' ? 'cube' : k;
    C[nm] = { args: keys.join(' ') + (k === 'text' ? '"words"' : ''), desc: `Add a ${PRIMITIVES[k].label.toLowerCase()}`, run: ({ pos, nums, flags }) => {
      const params = {}; keys.forEach((p, i) => { if (Number.isFinite(nums[i]) && p in PRIMITIVES[k].params) params[p] = nums[i]; if (p === 'radiusTop' && Number.isFinite(nums[i])) params.radiusBottom = nums[i]; });
      if (k === 'text' && pos.length) params.text = pos.filter((w) => !Number.isFinite(+w)).join(' ');
      return add(k, { params, name: flags.name || flags.n || undefined, color: flags.color || flags.c || undefined });
    } };
  }
  C.box = C.cube; C.currentTime = C.frame; C.time = C.frame; C.del = C.delete; C.dup = C.duplicate;

  // Rigging and deformers (3D scenes only: the game editor has no rig tools)
  const ops = E.rig?.ops, deform = E.deform;
  if (ops) {
    const ok = (res, msg) => { if (res?.error) throw new Error(res.error); return typeof msg === 'function' ? msg(res) : msg; };
    const shapes = () => { const m = sel().filter((r) => r.type === 'mesh'); if (!m.length) throw new Error('Select one or more shapes.'); return m; };
    const joints = () => sel().filter((r) => r.type === 'joint');
    const order = () => E.selOrder().map((id) => E.rec(id)).filter(Boolean);
    Object.assign(C, {
      skeleton: { args: 'human|animal|chain', desc: 'Add a ready-made skeleton (fitted to the selected shape, if one is selected)', run: ({ pos }) => { const kind = { person: 'human', biped: 'human', quadruped: 'animal' }[pos[0]] || pos[0] || 'human'; const fit = sel().find((r) => r.type === 'mesh'); return ok(ops.addSkeleton(kind, fit?.id || null), (r) => `${E.rec(r.root)?.name}: ${r.joints} joints`); } },
      joints: { args: '', desc: 'Place joints by clicking in the view (click a joint to branch from it, Enter to finish)', run: () => { E.rig.startJoints(); return 'Click to place joints'; } },
      bind: { args: '[-max 1-4] [-smooth 0-10]', desc: 'Bind the selected shapes to the selected skeleton (or the only one)', run: ({ flags }) => { const m = shapes(); const o = {}; if (Number.isFinite(+flags.max)) o.maxInfluences = Math.max(1, Math.min(4, Math.round(+flags.max))); if (Number.isFinite(+flags.smooth)) o.smooth = Math.max(0, Math.min(10, +flags.smooth)); return ok(ops.bindSkin(m.map((r) => r.id), joints().map((r) => r.id), o), (r) => `Bound ${r.shapes.map((x) => x.name).join(', ')} to ${r.joints} joints`); } },
      unbind: { args: '', desc: 'Detach the selected shapes from their skeleton (they keep their look)', run: () => ok(ops.unbindSkin(shapes().map((r) => r.id)), 'Detached') },
      bindpose: { args: '', desc: 'Put every joint of the selected shapes back where it was when bound', run: () => ok(ops.bindPose(shapes().map((r) => r.id)), 'Back to the bind pose') },
      weights: { args: '', desc: 'Paint the skin weights of the selected shape', run: () => { const r = shapes()[0]; if (!r.skin) throw new Error(r.name + ' is not bound to a skeleton yet (bind).'); E.rig.paint?.enter(r.id); return 'Painting ' + r.name; } },
      ik: { args: '', desc: 'Add an IK handle: select the first and last joints of a limb (or just the last)', run: () => { const before = E.doc.objects.length; E.rig.ikHandle(); if (E.doc.objects.length === before) throw new Error('Select the first and the last joint of a chain.'); return E.selected?.name || 'IK handle'; } },
      constrain: { args: 'point|orient|parent|scale|aim [-keep|-nokeep]', desc: 'The last selected object follows the others', run: ({ pos, flags }) => { const t = (pos[0] || '').toLowerCase(); if (!ops.CONS[t]) throw new Error('Say which: ' + Object.keys(ops.CONS).join(', ')); const o = order(); if (o.length < 2) throw new Error('Select the target first, then the object that follows it.'); const keepOffset = flags.nokeep ? false : flags.keep ? true : t !== 'aim'; return ok(ops.constrain(t, o.slice(0, -1).map((r) => r.id), o.at(-1).id, { keepOffset }), (r) => `${o.at(-1).name} follows ${r.follows.join(', ')}`); } },
      unconstrain: { args: '[type]', desc: 'Take the constraints off the selection (of one type, or all)', run: ({ pos }) => ok(ops.removeConstraints(need().map((r) => r.id), ops.CONS[pos[0]] ? pos[0] : undefined), 'Constraints removed') },
      controls: { args: '[circle|square|…]', desc: 'Easy-to-grab controls for the selected joints (one joint: its whole chain)', run: ({ pos }) => { let j = joints().map((r) => r.id); if (!j.length) throw new Error('Select the joints.'); if (j.length === 1) j = ops.jointTree(j[0]).map((r) => r.id); return ok(ops.addFKControls(j, pos[0] ? { shape: pos[0] } : {}), (r) => `${r.controls} controls`); } },
      mirrorjoints: { args: '', desc: 'Copy the selected joint’s chain to the other side (left and right swap)', run: () => { const j = joints()[0]; if (!j) throw new Error('Select a joint.'); return ok(ops.mirrorJoints(j.id), (r) => `${E.rec(r.root)?.name}: ${r.joints} joints`); } },
      blendshape: { args: '[name]', desc: 'Select edited copies, then the base shape last: they become its blend shapes. With one shape and a name: make a copy to sculpt', run: ({ pos }) => { const o = order().filter((r) => r.type === 'mesh'); if (o.length >= 2) return ok(ops.addBlendShapes(o.at(-1).id, o.slice(0, -1).map((r) => r.id)), (r) => 'Blend shapes: ' + r.shapes.join(', ')); if (o.length === 1 && pos[0]) return ok(ops.sculptTarget(o[0].id, pos.join(' ')), (r) => `Edit ${E.rec(r.target)?.name}; ${o[0].name} follows it`); throw new Error('Select the edited copies, then the base shape (or one shape and a name).'); } },
    });
  }
  if (deform) Object.assign(C, {
    lattice: { args: '[across up deep]', desc: 'Put a lattice of points around the selected shapes (2-10 a side) and edit it', run: ({ nums }) => { const m = sel().filter((r) => r.type === 'mesh'); if (!m.length) throw new Error('Select one or more shapes.'); const res = deform.addLattice(m.map((r) => r.id), { div: nums.length >= 3 ? nums.slice(0, 3) : nums.length === 1 ? [nums[0], nums[0], nums[0]] : undefined }); if (res?.error) throw new Error(res.error); return `Lattice ${res.div.join(' × ')}`; } },
    deform: { args: 'bend|twist|taper|flare|squash|wave', desc: 'Add a deformer to the selected shapes (its settings are in Attributes)', run: ({ pos }) => { const m = sel().filter((r) => r.type === 'mesh'); if (!m.length) throw new Error('Select one or more shapes.'); const res = deform.addDeformer((pos[0] || '').toLowerCase(), m.map((r) => r.id)); if (res?.error) throw new Error(res.error); return res.shapes?.join(', ') || 'Added'; } },
    follow: { args: '', desc: 'The selected shapes bend along the selected curve (select the curve last)', run: () => { const res = deform.followCurve(); if (res?.error) throw new Error(res.error); return `${res.shapes.join(', ')} ${res.shapes.length === 1 ? 'follows' : 'follow'} ${res.curve}`; } },
  });

  // Film effects
  const fx = E.fx;
  if (fx) Object.assign(C, {
    scatter: { args: '[copies] [-spacing m] [-slope degrees] [-seed n]', desc: 'Spread copies of the selected objects over the surface selected last', run: ({ nums, flags }) => {
      const settings = {}; if (flags.slope != null) settings.slope = +flags.slope; if (flags.seed != null) settings.seed = +flags.seed;
      const res = fx.addScatter(E.selOrder(), { ...(Number.isFinite(nums[0]) ? { count: nums[0] } : {}), ...(flags.spacing != null ? { spacing: +flags.spacing } : {}), settings });
      if (res.error) throw new Error(res.error); return `${res.copies} copies of ${res.sources.join(', ')} over ${res.surface}`;
    } },
    ...(E.vp.opts.film ? { field: { args: '[wind|turbulence|vortex|attract|repel|slow] [strength] [-radius m] [-name text]', desc: 'Add a force field that pushes the particle effects (next to the selected one)', run: ({ pos, nums, flags }) => {
      const word = (pos.find((w) => !Number.isFinite(+w)) || 'wind').toLowerCase();
      const kind = { wind: 'wind', turbulence: 'turbulence', vortex: 'vortex', attract: 'attract', repel: 'attract', slow: 'drag', drag: 'drag' }[word];
      if (!kind) throw new Error(`There is no “${word}” force field. Choose wind, turbulence, vortex, attract, repel or slow.`);
      const o = {}; const st = Number.isFinite(nums[0]) ? nums[0] : flags.strength != null && Number.isFinite(+flags.strength) ? +flags.strength : null;
      if (st != null) o.strength = word === 'repel' ? -Math.abs(st) : st; else if (word === 'repel') o.strength = -6;
      if (flags.radius != null && Number.isFinite(+flags.radius)) o.radius = Math.max(0, +flags.radius); if (typeof (flags.name ?? flags.n) === 'string') o.name = flags.name ?? flags.n;
      const res = fx.addField(kind, o); if (res.error) throw new Error(res.error);
      return `${res.name} pushes ${res.effects} particle effect${res.effects === 1 ? '' : 's'}`;
    } } } : {}),
    ...(E.vp.opts.film ? {
      fall: { args: '[-mass kg] [-bounce 0-1] [-shape box|ball|cylinder|capsule|wrapped] [-off]', desc: 'The selected objects fall, bounce and tumble (worked out along the timeline); -off: they stop taking part', run: ({ flags }) => {
        const ids = E.selIds(); if (flags.off) { const res = fx.setRigid(ids, null); if (res.error) throw new Error(res.error); return `${res.objects.join(', ')}: no longer simulated`; }
        const res = fx.setRigid(ids, 'active', rigidFlags(flags, false)); if (res.error) throw new Error(res.error);
        return `${res.objects.join(', ')} ${res.objects.length === 1 ? 'falls' : 'fall'}${res.ground ? `; ${res.ground} is a collider too` : ''}`;
      } },
      collider: { args: '[-bounce 0-1] [-shape exact|box|ball|wrapped]', desc: 'Falling things land on and bounce off the selected objects (they stay put or follow their keys)', run: ({ flags }) => {
        const res = fx.setRigid(E.selIds(), 'passive', rigidFlags(flags, true)); if (res.error) throw new Error(res.error); return `Falling things hit ${res.objects.join(', ')} now`;
      } },
      shatter: { args: '[pieces] [-hold hit|time|none] [-at seconds] [-blast m/s] [-strength times] [-reach 0-1] [-stay] [-seed n]', desc: 'Break the selected shape into pieces that hold together until hit hard (or until a time, or not at all)', run: ({ nums, flags }) => {
        const n = (k) => (flags[k] != null && Number.isFinite(+flags[k]) ? +flags[k] : undefined);
        if (flags.hold != null && !['hit', 'time', 'none'].includes(String(flags.hold))) throw new Error('-hold is hit, time or none.');
        const res = fx.breakApart(E.selectedId, { pieces: Number.isFinite(nums[0]) ? nums[0] : 20, hold: flags.hold, at: n('at'), blast: n('blast'), strength: n('strength'), reach: n('reach'), anchored: flags.stay ? true : undefined, seed: n('seed') ?? Math.floor(Math.random() * 1e6) });
        if (res.error) throw new Error(res.error); return `${res.pieces} pieces in ${res.group}`;
      } },
      bake: { args: '', desc: 'Turn the simulation into keys for the selected objects (or all of them when none of the selected is simulated)', run: () => {
        const ids = E.selIds().filter((id) => E.vp.rigid?.has?.(id) || E.rec(id)?.breakable);
        const res = fx.bakeRigid(ids); if (res.error) throw new Error(res.error); return `Baked ${res.objects} object${res.objects === 1 ? '' : 's'} to ${res.keys} keys`;
      } },
      cloth: { args: '[fabric] [-pin none|top|top-corners|left|right|corners|border|middle] [-weight g/m²] [-stiff 0-1] [-detail squares] [-off]', desc: 'The selected shapes become cloth that hangs, drapes and folds (cotton, silk, denim, wool, velvet, leather, flag, rubber, paper); -off: they stop being cloth', run: ({ pos, flags }) => {
        const ids = E.selIds(); if (flags.off) { const res = fx.setCloth(ids, false); if (res.error) throw new Error(res.error); return `${res.objects.join(', ')}: no longer cloth`; }
        const res = fx.setCloth(ids, true, clothFlags(pos, flags)); if (res.error) throw new Error(res.error);
        return `${res.objects.join(', ')} ${res.objects.length === 1 ? 'is' : 'are'} cloth${res.notes.length ? ` (${fx.clothNotes(res)})` : ''}`;
      } },
      drape: { args: '[fabric] [-overhang m] [-detail squares]', desc: 'A cloth falls over the selected object (a sheet over a table, a cover over a car)', run: ({ pos, flags }) => {
        const o = clothFlags(pos, flags); if (flags.overhang != null && Number.isFinite(+flags.overhang)) o.overhang = Math.max(0, Math.min(20, +flags.overhang));
        const res = fx.drapeOver(E.selectedId, o); if (res.error) throw new Error(res.error); return `${res.name} (${res.size[0]} × ${res.size[1]} m) falls over ${res.over}`;
      } },
      keepshape: { args: '', desc: 'The selected cloth keeps the shape it has on this frame and stops being cloth', run: () => {
        const res = fx.keepClothShape(E.selectedId); if (res.error) throw new Error(res.error); return `${res.name} keeps this shape`;
      } },
    } : {}),
  });
  function clothFlags(pos, flags) {
    const o = {}; const word = pos.find((w) => !Number.isFinite(+w)); if (word) o.preset = String(word).toLowerCase();
    const n = (k, lo, hi) => (flags[k] != null && Number.isFinite(+flags[k]) ? Math.max(lo, Math.min(hi, +flags[k])) : undefined);
    if (flags.pin != null) o.pin = String(flags.pin).toLowerCase(); if (n('weight', 20, 3000) !== undefined) o.weight = n('weight', 20, 3000);
    if (n('stiff', 0, 1) !== undefined) o.bend = n('stiff', 0, 1); if (n('detail', 8, 128) !== undefined) o.detail = n('detail', 8, 128);
    return o;
  }
  function rigidFlags(flags, collider) {
    const o = {}; const n = (k, lo, hi) => (flags[k] != null && Number.isFinite(+flags[k]) ? Math.max(lo, Math.min(hi, +flags[k])) : undefined);
    if (n('mass', 0.001, 1e6) !== undefined) o.mass = n('mass', 0.001, 1e6); if (n('bounce', 0, 1) !== undefined) o.bounce = n('bounce', 0, 1);
    if (flags.shape != null) {
      const sh = { auto: 'auto', box: 'box', ball: 'sphere', sphere: 'sphere', cylinder: 'cylinder', capsule: 'capsule', wrapped: 'hull', hull: 'hull', exact: 'mesh', mesh: 'mesh' }[String(flags.shape).toLowerCase()];
      if (!sh) throw new Error('-shape is auto, box, ball, cylinder, capsule, wrapped' + (collider ? ' or exact.' : '.'));
      if (sh === 'mesh' && !collider) throw new Error('Falling objects collide as simple shapes: exact is for colliders. Use -shape wrapped.');
      o.shape = sh;
    }
    return o;
  }

  function help(name) { const c = C[name]; return c ? `${name} ${c.args} — ${c.desc}` : `There is no command “${name}”. Type help for the list.`; }
  async function run(line) {
    const words = tokenize(line.trim()); if (!words.length) return { ok: true, result: '' };
    const name = words[0]; const c = C[name] || C[name.toLowerCase()];
    if (!c) return { error: `Unknown command “${name}”. Type help for the list.` };
    try { const result = await c.run(parseArgs(words.slice(1))); return { ok: true, result: result == null ? '' : String(result) }; }
    catch (e) { return { error: e.message || String(e) }; }
  }
  /** JavaScript with the editor's API: E (the editor), vp (the viewport), doc (the scene), sel (selected records), THREE. */
  async function runJS(code) {
    try {
      const AsyncFunction = Object.getPrototypeOf(async function () { }).constructor;
      const fn = new AsyncFunction('E', 'vp', 'doc', 'sel', 'THREE', 'studio', 'cmd', code.includes('return') || code.includes(';') || code.includes('\n') ? code : 'return (' + code + ')');
      const v = await fn(E, E.vp, E.doc, sel(), THREE, env.studio, (l) => run(l));
      return { ok: true, result: v === undefined ? '' : typeof v === 'object' ? safeJSON(v) : String(v) };
    } catch (e) { return { error: e.message || String(e) }; }
  }
  return { run, runJS, help, get list() { return Object.keys(C).sort(); } };
}
function safeJSON(v) { try { const s = JSON.stringify(v, (k, x) => (x && typeof x === 'object' && x.isObject3D ? `[${x.type} ${x.name || ''}]` : x)); return s.length > 400 ? s.slice(0, 400) + '…' : s; } catch { return String(v); } }
