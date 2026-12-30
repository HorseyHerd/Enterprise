// Script editor: JavaScript that builds and changes the scene, written by the person (or the AI, or someone who sent a
// scene file). Scripts are kept with their scene and run only when Run is pressed, in a sandbox (src/core/script-sandbox.js):
// no files, network or saved work, only the scene calls below. A whole run is one step to undo.
import * as CM from 'codemirror';
import { h, injectCSS, clamp, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, toast, ask, confirmDialog, popover } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import { runSandboxed } from '../../core/script-sandbox.js';
import { newRecord, PRIMITIVES } from './build.js';
import { PARTICLE_PRESETS } from './fx.js';
import * as A from './anim.js';
import { createCommands } from './studio-cmd.js';

const CSS = `
.scr { display: flex; flex-direction: column; min-height: 0; min-width: 0; height: 100%; background: var(--bg-1); color: var(--text); font-size: 12px; }
.scr-bar { flex: none; display: flex; align-items: center; gap: 4px; padding: 4px 6px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
.scr-bar .grow { flex: 1; min-width: 4px; }
.scr-state { flex: none; padding: 3px 10px; border-bottom: 1px solid var(--line); color: var(--text-3); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 22px; box-sizing: border-box; }
.scr-state:empty { display: none; }
.scr-state.run { color: var(--accent); }
.scr-state.bad { color: var(--danger, #f06464); }
.scr-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.scr-code { flex: 1; min-height: 60px; overflow: hidden; }
.scr-code .cm-editor { height: 100%; }
.scr-code .cm-line.scr-errline { background: rgba(240, 90, 90, .18); }
.scr-split { flex: none; height: 5px; cursor: row-resize; border-top: 1px solid var(--line); background: var(--bg-2); }
.scr-out { flex: none; height: 32%; min-height: 40px; overflow: auto; padding: 6px 10px; font-family: var(--mono); font-size: 12px; line-height: 1.55; background: var(--bg-0, var(--bg-1)); user-select: text; }
.scr-out > div { white-space: pre-wrap; word-break: break-word; }
.scr-out .warn { color: var(--warn, #e3b341); }
.scr-out .error { color: var(--danger, #f06464); }
.scr-out .note { color: var(--text-3); }
.scr-out .error[data-line] { cursor: pointer; text-decoration: underline dotted; }
.scr-out:empty::before { content: attr(data-empty); color: var(--text-3); font-family: var(--font, sans-serif); }
.scr-win { position: absolute; z-index: 58; display: flex; flex-direction: column; background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; min-width: 460px; min-height: 280px; }
.scr-win[hidden] { display: none; }
.scr-win > .scr { flex: 1; height: auto; }
.scr-head { display: flex; align-items: center; gap: 8px; padding: 5px 6px 5px 12px; cursor: move; user-select: none; border-bottom: 1px solid var(--line); background: var(--bg-2); }
.scr-head b { font-size: 13px; font-weight: 600; }
.scr-head .scr-what { color: var(--text-3); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.scr-head .grow { flex: 1; }
.scr-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; }
.scr-ref { max-height: 60vh; overflow: auto; font-size: 12px; line-height: 1.5; padding: 4px 2px; }
.scr-ref h4 { margin: 10px 0 4px; font-size: 12px; }
.scr-ref code { font-family: var(--mono); font-size: 11.5px; color: var(--text); }
.scr-ref div { color: var(--text-2); margin: 1px 0 4px 10px; }
`;

/** What scripts can call, for the reference panel, completions and the AI. */
export const SCRIPT_REFERENCE = [
  ['Read the scene', [
    ['await scene.objects()', 'every object: { id, name, kind, parent, position, rotation (degrees), scale, visible, color }'],
    ['await scene.find(name)', 'the first object with that name (* matches anything), or null'],
    ['await scene.findAll(name)', 'every object whose name matches (* matches anything)'],
    ['await scene.get(object)', 'everything about one object (its name or id)'],
    ['await scene.selected()', 'the selected objects'],
    ['await scene.children(object)', 'the objects directly inside a group or object'],
  ]],
  ['Change the scene', [
    ['await scene.add(kind, { name, position, rotation, scale, color, params, parent })', `adds an object and gives it back. kind: ${Object.keys(PRIMITIVES).join(', ')}, empty (a group), sun, point, spot, area, hemisphere, camera, curve (with points: [[x, y, z], …]) or an effect (${Object.keys(PARTICLE_PRESETS).slice(0, 6).join(', ')}…)`],
    ['await scene.set(object, { position, rotation, scale, name, color, visible, parent, params, material })', 'changes an object. material: { preset, color, metalness, roughness, emissive, opacity }'],
    ['await scene.move(object, [x, y, z])', 'moves an object by that much'],
    ['await scene.duplicate(object)', 'copies an object (and what is inside it) and gives back the copy'],
    ['await scene.remove(object)', 'deletes an object and what is inside it'],
    ['await scene.select(objects)', 'selects objects (names, ids or objects; null selects nothing)'],
  ]],
  ['Animate', [
    ['await scene.key(object, frame, { position, rotation, scale })', 'saves a key at that frame (the values given, or where the object is now)'],
    ['await scene.frame()', 'the frame the playhead is on'],
    ['await scene.setFrame(n)', 'moves the playhead'],
    ['await scene.fps()', 'frames per second'],
  ]],
  ['More', [
    ['await run(command)', 'runs a command, as typed in the command line: run("select Column*"), run("group"), run("material gold")'],
    ['await tool(name, { … })', 'uses one of the AI’s scene tools by name, like tool("scatter", {…}) or tool("add_motion", { object: "Ball", motion: "bounce" })'],
    ['print(…)', 'writes to the output below the script'],
    ['await sleep(ms)', 'waits, and shows the scene so far'],
    ['await scene.refresh()', 'shows the scene so far in the view'],
  ]],
];

export const SCRIPT_EXAMPLES = [
  { name: 'A row of columns', code: `// Ten columns in a row, each a little taller than the last.
for (let i = 0; i < 10; i++) {
  const height = 1 + i * 0.3;
  await scene.add('cylinder', {
    name: 'Column',
    position: [i * 1.2 - 5.4, height / 2, -3],
    params: { radiusTop: 0.25, radiusBottom: 0.3, height },
    color: '#d9d2c3',
  });
}
print('Done: 10 columns');
` },
  { name: 'Spiral staircase', code: `// Steps turning around a pole as they climb.
const steps = 24, turn = 20, rise = 0.18;
await scene.add('cylinder', { name: 'Pole', position: [0, steps * rise / 2, 0], params: { radiusTop: 0.12, radiusBottom: 0.12, height: steps * rise } });
for (let i = 0; i < steps; i++) {
  const a = i * turn * Math.PI / 180;
  await scene.add('box', {
    name: 'Step',
    position: [Math.cos(a) * 0.8, i * rise + rise / 2, -Math.sin(a) * 0.8],
    rotation: [0, i * turn, 0],
    params: { width: 1.4, height: 0.06, depth: 0.45 },
    color: '#8a6a4a',
  });
}
` },
  { name: 'Scatter rocks', code: `// Rocks of different sizes spread at random over a 20 m square.
// Change the seed for a different arrangement.
let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const group = await scene.add('empty', { name: 'Rocks' });
for (let i = 0; i < 40; i++) {
  const s = 0.2 + random() * 0.8;
  await scene.add('icosahedron', {
    name: 'Rock', parent: group.id,
    position: [random() * 20 - 10, s * 0.35, random() * 20 - 10],
    rotation: [random() * 360, random() * 360, random() * 360],
    scale: [s * (0.8 + random() * 0.6), s * 0.7, s],
    params: { radius: 0.6, detail: 1 },
    color: '#7d7a73',
  });
}
` },
  { name: 'Rename the selection', code: `// Names the selected objects Prop 01, Prop 02, …
const picked = await scene.selected();
if (!picked.length) print('Select some objects first.');
for (const [i, o] of picked.entries()) {
  await scene.set(o, { name: 'Prop ' + String(i + 1).padStart(2, '0') });
}
print('Renamed', picked.length, 'objects');
` },
  { name: 'Bouncing ball', code: `// A ball that bounces three times, getting lower each time.
const ball = await scene.add('sphere', { name: 'Ball', position: [0, 2, 0], color: '#e8553a' });
const fps = await scene.fps();
let frame = 0, height = 2;
for (let bounce = 0; bounce < 3; bounce++) {
  await scene.key(ball, frame, { position: [bounce * 1.5, height, 0] });
  frame += Math.round(fps * 0.4);
  await scene.key(ball, frame, { position: [bounce * 1.5 + 0.75, 0.5, 0] });
  frame += Math.round(fps * 0.4);
  height *= 0.6;
}
await scene.key(ball, frame, { position: [4.5, 0.5, 0] });
print('Keys up to frame', frame, '— press Play to watch');
` },
  { name: 'Color by height', code: `// Colors shapes from blue (low) to orange (high).
const shapes = (await scene.objects()).filter((o) => o.color && o.kind !== 'plane');
if (!shapes.length) { print('Add some shapes first.'); }
else {
  const ys = shapes.map((o) => o.position[1]);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  for (const o of shapes) {
    const t = hi > lo ? (o.position[1] - lo) / (hi - lo) : 0.5;
    const mix = (a, b) => Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
    await scene.set(o, { color: '#' + mix(0x3a, 0xf2) + mix(0x7b, 0x8a) + mix(0xe8, 0x2b) });
  }
  print('Colored', shapes.length, 'shapes');
}
` },
  { name: 'Three-point lighting', code: `// A key, a fill and a back light around the selected object (or the middle of the scene).
const [target] = await scene.selected();
const c = target ? target.position : [0, 1, 0];
const at = (x, y, z) => [c[0] + x, c[1] + y, c[2] + z];
await scene.add('area', { name: 'Key light', position: at(3, 3, 3), color: '#fff1dd' });
await scene.add('area', { name: 'Fill light', position: at(-3.5, 2, 2.5), color: '#dde8ff' });
await scene.add('spot', { name: 'Back light', position: at(0, 4, -4) });
print('Lights placed around', target ? target.name : 'the middle');
` },
  { name: 'Use commands', code: `// Commands work as in the command line.
await run('select Column*');
const picked = await scene.selected();
if (picked.length) {
  await run('material stone');
  await run('group');
  print('Grouped', picked.length, 'stone columns');
} else print('Run “A row of columns” first.');
` },
];

// Commands that only change the scene (no files, windows or undo of their own).
const SCRIPT_COMMANDS = new Set(['ls', 'select', 'move', 'rotate', 'scale', 'delete', 'duplicate', 'group', 'parent', 'hide', 'show', 'rename', 'color', 'material', 'light', 'lens', 'kelvin', 'fstop', 'focus', 'smooth', 'key', 'frame', 'range', 'fps', 'length', 'lattice', 'deform', 'follow', 'scatter', 'play', 'stop']);
const LIGHTS = ['sun', 'point', 'spot', 'area', 'hemisphere', 'ambient'];
const KINDS = new Set([...Object.keys(PRIMITIVES), ...LIGHTS, 'camera', 'empty', 'curve', 'joint', 'control', ...Object.keys(PARTICLE_PRESETS)]);
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i;
const MAX_OBJECTS = 20000;

/**
 * The calls a scene script can make, on the scene that was open when it started. Every change goes straight into the
 * scene (the run is one undo step, see run()); the view catches up a few times a second and at the end.
 */
export function sceneScriptAPI(E, { onShow = () => {} } = {}) {
  const doc0 = E.doc;
  const live = () => { if (E.doc !== doc0) throw new Error('Another scene was opened, so the script stopped.'); return doc0; };
  const rec = (ref) => {
    live(); const id = ref && typeof ref === 'object' ? ref.id : ref;
    if (typeof id !== 'string' || !id) throw new Error('Name an object (its name, its id, or an object from scene.find).');
    const r = E.findRec(id); if (!r) throw new Error(`There is no object “${String(id).slice(0, 80)}”.`); return r;
  };
  const kindOf = (r) => r.geometry?.kind || (r.type === 'light' ? (r.light?.kind === 'directional' ? 'sun' : r.light?.kind) : null) || r.particles?.preset || r.type;
  const brief = (r) => ({ id: r.id, name: r.name, kind: kindOf(r), parent: r.parent || null, position: [...(r.position || [0, 0, 0])], rotation: [...(r.rotation || [0, 0, 0])], scale: [...(r.scale || [1, 1, 1])], visible: r.visible !== false, color: r.material?.color ?? r.light?.color ?? null });
  const vec3 = (v, what) => {
    if (!Array.isArray(v) || v.length !== 3) throw new Error(`${what} needs three numbers, like [0, 1, 0].`);
    const out = v.map(Number); if (!out.every((x) => Number.isFinite(x) && Math.abs(x) < 1e7)) throw new Error(`${what} needs three numbers, like [0, 1, 0].`); return out;
  };
  const text = (v, what, max = 120) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} needs some text.`); return v.trim().slice(0, max); };
  const color = (v) => { if (typeof v !== 'string' || !COLOR.test(v.trim())) throw new Error(`“${String(v).slice(0, 30)}” is not a color (use '#ff8800' or a color name).`); return v.trim(); };
  const pattern = (p) => { const s = String(p ?? '*'); const re = new RegExp('^' + s.slice(0, 200).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'); return (r) => re.test(r.name || ''); };
  const descendants = (id) => { const out = []; const walk = (pid) => { for (const o of doc0.objects) if (o.parent === pid) { out.push(o.id); walk(o.id); } }; walk(id); return out; };
  const params = (r, p) => {
    if (p == null) return; if (typeof p !== 'object' || Array.isArray(p) || !r.geometry) throw new Error('params is for shapes, like { width: 2 }.');
    const known = PRIMITIVES[r.geometry.kind]?.params || {}; const next = { ...r.geometry.params };
    for (const [k, v] of Object.entries(p)) {
      if (!(k in known)) throw new Error(`A ${r.geometry.kind} has no “${k}” (it has ${Object.keys(known).join(', ')}).`);
      if (typeof known[k] === 'number') { const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > 1e5) throw new Error(`${k} needs a number.`); next[k] = n; }
      else if (typeof known[k] === 'boolean') next[k] = !!v; else next[k] = String(v).slice(0, 500);
    }
    r.geometry = { ...r.geometry, params: next };
  };
  const setParent = (r, ref) => {
    if (ref == null) { r.parent = null; return; }
    const p = rec(ref); if (p.id === r.id || descendants(r.id).includes(p.id)) throw new Error(`“${r.name}” cannot go inside itself.`); r.parent = p.id;
  };
  const apply = (r, o) => {
    if (o == null) return; if (typeof o !== 'object' || Array.isArray(o)) throw new Error('Give the changes as { … }, like { position: [0, 1, 0] }.');
    for (const k of ['position', 'rotation', 'scale']) if (o[k] != null) r[k] = vec3(o[k], k);
    if (o.name != null) r.name = text(o.name, 'name');
    if (o.visible != null) r.visible = !!o.visible;
    if (o.color != null) { if (r.material) r.material = { ...r.material, color: color(o.color) }; else if (r.light) r.light = { ...r.light, color: color(o.color) }; else if (r.control) r.control = { ...r.control, color: color(o.color) }; else throw new Error(`“${r.name}” has no color.`); }
    if (o.intensity != null && r.light) { const n = Number(o.intensity); if (!Number.isFinite(n) || n < 0 || n > 1e6) throw new Error('intensity needs a number, 0 or more.'); r.light = { ...r.light, intensity: n }; }
    if (o.material != null) {
      if (!r.material) throw new Error(`“${r.name}” has no material.`); const m = o.material; if (typeof m !== 'object') throw new Error('material is { preset, color, metalness, roughness, emissive, opacity }.');
      const next = { ...r.material };
      if (m.preset != null) next.preset = text(m.preset, 'preset', 40);
      if (m.color != null) next.color = color(m.color);
      if (m.emissive != null) next.emissive = color(m.emissive);
      for (const k of ['metalness', 'roughness', 'opacity']) if (m[k] != null) { const n = Number(m[k]); if (!Number.isFinite(n)) throw new Error(`${k} needs a number from 0 to 1.`); next[k] = clamp(n, 0, 1); }
      if (next.opacity != null && next.opacity < 1) next.transparent = true;
      r.material = next;
    }
    params(r, o.params);
    if ('parent' in o) setParent(r, o.parent);
  };
  let commands = null;
  const fps = () => A.animSettings(live()).fps;
  const api = {
    'scene.objects': () => live().objects.map(brief),
    'scene.find': (name) => { const m = pattern(name); const r = live().objects.find((o) => o.id === name) || live().objects.find(m); return r ? brief(r) : null; },
    'scene.findAll': (name) => live().objects.filter(pattern(name)).map(brief),
    'scene.get': (ref) => JSON.parse(JSON.stringify(rec(ref))),
    'scene.selected': () => { live(); return E.selIds().map((id) => E.rec(id)).filter(Boolean).map(brief); },
    'scene.children': (ref) => { const r = rec(ref); return doc0.objects.filter((o) => o.parent === r.id).map(brief); },
    'scene.add': (kind, o = {}) => {
      live(); kind = String(kind || ''); if (!KINDS.has(kind)) throw new Error(`“${kind.slice(0, 40)}” is not something scenes have. Try: ${[...Object.keys(PRIMITIVES).slice(0, 8), 'empty', 'sun', 'point', 'camera'].join(', ')}…`);
      if (doc0.objects.length >= MAX_OBJECTS) throw new Error(`The scene already has ${MAX_OBJECTS} objects.`);
      if (o != null && (typeof o !== 'object' || Array.isArray(o))) throw new Error('Give the settings as { … }.');
      o ||= {};
      const init = {};
      if (kind === 'curve' && o.points != null) { if (!Array.isArray(o.points) || o.points.length < 2 || o.points.length > 5000) throw new Error('points needs 2 or more [x, y, z].'); init.points = o.points.map((p, i) => vec3(p, `point ${i + 1}`)); init.closed = !!o.closed; }
      const r = newRecord(kind, { ...init, color: o.color != null ? color(o.color) : undefined });
      r.name = E.uniqueName(o.name != null ? text(o.name, 'name') : r.name || kind);
      const { color: _c, points: _p, closed: _x, name: _n, ...rest } = o; apply(r, rest);
      doc0.objects.push(r); onShow(); return brief(r);
    },
    'scene.set': (ref, o) => { const r = rec(ref); const prev = JSON.stringify(r); try { apply(r, o); } catch (e) { Object.assign(r, JSON.parse(prev)); throw e; } onShow(); return brief(r); },
    'scene.move': (ref, by) => { const r = rec(ref); const d = vec3(by, 'move'); r.position = r.position.map((x, i) => x + d[i]); onShow(); return brief(r); },
    'scene.duplicate': (ref) => {
      const r = rec(ref); const ids = [r.id, ...descendants(r.id)]; if (doc0.objects.length + ids.length > MAX_OBJECTS) throw new Error(`The scene already has ${doc0.objects.length} objects.`);
      const map = new Map(ids.map((x) => [x, 'obj_' + Math.random().toString(36).slice(2, 10)])); let top = null;
      for (const x of ids) { const c = JSON.parse(JSON.stringify(E.rec(x))); c.id = map.get(x); if (c.parent && map.has(c.parent)) c.parent = map.get(c.parent); if (x === r.id) { c.name = E.uniqueName(c.name); top = c; } doc0.objects.push(c); }
      onShow(); return brief(top);
    },
    'scene.remove': (ref) => { const r = rec(ref); const gone = new Set([r.id, ...descendants(r.id)]); doc0.objects = doc0.objects.filter((o) => !gone.has(o.id)); onShow(); return gone.size; },
    'scene.select': (refs) => { live(); const list = refs == null ? [] : Array.isArray(refs) ? refs : [refs]; const ids = list.slice(0, MAX_OBJECTS).map((x) => rec(x).id); onShow(); if (ids.length) E.setSelection(ids, ids[ids.length - 1]); else E.select(null); return ids.length; },
    'scene.key': (ref, frame, values) => {
      const r = rec(ref); const f = frame == null ? Math.round(E.timeline.time * fps()) : Number(frame);
      if (!Number.isFinite(f) || f < 0 || f > 1e6) throw new Error('frame needs a number, 0 or more.');
      if (values != null && (typeof values !== 'object' || Array.isArray(values))) throw new Error('Give the values as { position: [x, y, z] }.');
      const t = f / fps(); const chans = values ? Object.keys(values) : [...A.TRANSFORM, ...Object.keys(r.keys || {}).filter((c) => !A.TRANSFORM.includes(c))];
      for (const ch of chans) {
        if (!A.CHANNELS[ch] || (A.CHANNELS[ch].when && !A.CHANNELS[ch].when(r))) throw new Error(`“${ch}” cannot be keyed on “${r.name}”.`);
        const v = values ? (A.TRANSFORM.includes(ch) ? vec3(values[ch], ch) : values[ch]) : A.CHANNELS[ch].get(r);
        A.setKey(r, ch, t, v);
      }
      if (values) for (const ch of chans) if (A.TRANSFORM.includes(ch)) A.CHANNELS[ch].set(r, A.valueAt(r, ch, E.timeline.time));
      onShow({ keys: true }); return f;
    },
    'scene.frame': () => Math.round(E.timeline.time * fps()),
    'scene.setFrame': (n) => { const f = Number(n); if (!Number.isFinite(f) || f < 0) throw new Error('setFrame needs a frame number.'); live(); E.timeline.setTime(f / fps()); return Math.round(f); },
    'scene.fps': () => fps(),
    'scene.refresh': () => { live(); onShow({ now: true }); return true; },
    run: async (line) => {
      live(); line = String(line ?? '').trim(); const name = line.split(/\s+/)[0]?.toLowerCase();
      if (!SCRIPT_COMMANDS.has(name)) throw new Error(`Scripts cannot run “${name || line}”. They can run: ${[...SCRIPT_COMMANDS].join(', ')}.`);
      commands ||= createCommands({ E, studio: null, render: () => {} });
      const r = await commands.run(line); if (r.error) throw new Error(r.error); return r.result;
    },
    tool: async (name, args = {}) => {
      live(); const t = E.baseTools().find((x) => x.name === name);
      if (!t) throw new Error(`There is no tool “${String(name).slice(0, 40)}”. Tools: ${E.baseTools().map((x) => x.name).join(', ')}.`);
      if (args != null && (typeof args !== 'object' || Array.isArray(args))) throw new Error('Give the tool its settings as { … }.');
      const r = await t.run(args || {}); if (r?.error) throw new Error(r.error); return r;
    },
  };
  return api;
}

/** The script editor: a Studio view or a floating window. */
export function createScriptEditor(E, { settings } = {}) {
  injectCSS('script-3d', CSS);
  const P = { win: { x: null, y: null, w: 720, h: 520 }, out: 0.32, ...(settings?.get?.('3d.scriptEditor', {}) || {}) };
  const save = () => { try { settings?.set?.('3d.scriptEditor', { win: P.win, out: P.out }); } catch { /* not saved */ } };
  let current = null; // the id of the open script
  let running = null; // { handle, name, start }
  let host = null, win = null, mounted = false;

  /* ---------- Scripts kept with the scene ---------- */
  const scripts = () => (E.doc?.editorScripts || []);
  const store = (fn, label = 'Scripts') => E.edit(label, () => { E.doc.editorScripts ||= []; fn(E.doc.editorScripts); }, { noUndo: true, soft: true });
  const cur = () => scripts().find((s) => s.id === current) || null;
  const newId = () => 'esc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const uniqueScriptName = (base) => { const names = new Set(scripts().map((s) => s.name)); if (!names.has(base)) return base; let i = 2; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`; };
  function addScript(name = 'Script', code = '') {
    const s = { id: newId(), name: uniqueScriptName(String(name).slice(0, 80) || 'Script'), code: String(code) };
    store((list) => list.push(s), 'New script'); open(s.id); return s;
  }
  function open(id) { const s = scripts().find((x) => x.id === id); if (!s) return; current = id; setDoc(s.code); paintBar(); }

  /* ---------- Code ---------- */
  const isDark = () => document.documentElement.dataset.theme !== 'light';
  const themeC = new CM.Compartment();
  const themeExt = () => isDark() ? [CM.oneDark] : [CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }), CM.EditorView.theme({ '&': { backgroundColor: '#ffffff' }, '.cm-gutters': { backgroundColor: '#f6f7f9', borderRight: '1px solid #e3e6eb' } })];
  const WORDS = { scene: ['objects()', 'find(', 'findAll(', 'get(', 'selected()', 'children(', 'add(', 'set(', 'move(', 'duplicate(', 'remove(', 'select(', 'key(', 'frame()', 'setFrame(', 'fps()', 'refresh()'], Math: ['PI', 'sin(', 'cos(', 'tan(', 'atan2(', 'sqrt(', 'abs(', 'min(', 'max(', 'floor(', 'round(', 'random()', 'hypot('] };
  const complete = (c) => {
    const m = c.matchBefore(/(\w+)\.(\w*)$/);
    if (m) { const [obj] = m.text.split('.'); const words = WORDS[obj]; if (!words) return null; return { from: m.from + obj.length + 1, options: words.map((w) => ({ label: w, type: w.endsWith('(') || w.endsWith(')') ? 'method' : 'property' })), validFor: /^\w*$/ }; }
    const w = c.matchBefore(/\w+$/); if (!w && !c.explicit) return null;
    return { from: w ? w.from : c.pos, options: ['scene', 'await', 'print(', 'sleep(', 'run(', 'tool(', 'const', 'let', 'for (let i = 0; i < 10; i++) {', 'for (const o of await scene.objects()) {', 'Math'].map((l) => ({ label: l, type: 'keyword' })) };
  };
  const errLine = CM.StateEffect.define();
  const errField = CM.StateField.define({
    create: () => CM.Decoration.none,
    update(deco, tr) { deco = deco.map(tr.changes); for (const e of tr.effects) if (e.is(errLine)) deco = e.value ? CM.Decoration.set([CM.Decoration.line({ class: 'scr-errline' }).range(e.value)]) : CM.Decoration.none; return tr.docChanged ? CM.Decoration.none : deco; },
    provide: (f) => CM.EditorView.decorations.from(f),
  });
  let loading = false;
  const saveCode = debounce((text) => { const s = cur(); if (!s || s.code === text) return; store(() => { s.code = text; }, 'Edit script'); }, 400);
  const codeHost = h('div.scr-code');
  const cm = new CM.EditorView({ parent: codeHost, state: CM.EditorState.create({ doc: '', extensions: [
    CM.lineNumbers(), CM.highlightActiveLineGutter(), CM.history(), CM.drawSelection(), CM.indentOnInput(), CM.bracketMatching(), CM.closeBrackets(), CM.highlightActiveLine(), CM.highlightSelectionMatches(),
    CM.autocompletion({ override: [complete] }), CM.javascript(), themeC.of(themeExt()), errField,
    CM.keymap.of([...CM.closeBracketsKeymap, ...CM.defaultKeymap, ...CM.historyKeymap, ...CM.completionKeymap, CM.indentWithTab, { key: 'Mod-Enter', run: () => { run(); return true; } }]),
    CM.EditorView.updateListener.of((u) => { if (u.docChanged && !loading) { if (!cur()) { const text = u.state.doc.toString(); addScript('Script', text); return; } saveCode(u.state.doc.toString()); } }),
    CM.EditorView.theme({ '&': { height: '100%', fontSize: '13px' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' } }),
  ] }) });
  bus.on('theme', () => cm.dispatch({ effects: themeC.reconfigure(themeExt()) }));
  codeHost.addEventListener('keydown', (e) => e.stopPropagation());
  function setDoc(text) { loading = true; cm.dispatch({ changes: { from: 0, to: cm.state.doc.length, insert: text || '' }, effects: errLine.of(null) }); loading = false; }
  function markLine(n) {
    if (!n || n > cm.state.doc.lines) { cm.dispatch({ effects: errLine.of(null) }); return; }
    const line = cm.state.doc.line(n); cm.dispatch({ effects: errLine.of(line.from), selection: { anchor: line.from }, scrollIntoView: true });
  }

  /* ---------- Output ---------- */
  const out = h('div.scr-out', { 'data-empty': 'Output shows here. Press Run (Ctrl + Enter).' });
  let outLines = 0;
  function write(text, kind = 'out', line = 0) {
    if (outLines > 4000) out.firstChild?.remove(); else outLines++;
    const row = h('div', { class: kind }); row.textContent = String(text); // script output is shown as text, never as HTML
    if (line) { row.dataset.line = line; row.title = 'Go to line ' + line; row.onclick = () => { markLine(line); cm.focus(); }; }
    out.append(row); out.scrollTop = out.scrollHeight;
  }
  const clearOut = () => { out.replaceChildren(); outLines = 0; };

  /* ---------- Running ---------- */
  const state = h('div.scr-state');
  function setState(text, cls = '') { state.textContent = text; state.title = text; state.className = 'scr-state' + (cls ? ' ' + cls : ''); }
  // The view catches up a few times a second while a script runs, and fully when it ends.
  let showTimer = 0, keysTouched = false;
  const onShow = ({ now = false, keys = false } = {}) => {
    if (keys) keysTouched = true;
    if (now) { clearTimeout(showTimer); showTimer = 0; E.showNow(); return; }
    if (!showTimer) showTimer = setTimeout(() => { showTimer = 0; if (running) E.showNow(); }, 250);
  };
  /** Runs a script (the open one, or the code given). Resolves when it ends with { ok, error?, line?, output }. */
  async function run(code, { name } = {}) {
    if (running) { toast('A script is already running. Stop it first.', { kind: 'warn' }); return { ok: false, error: 'A script is already running.' }; }
    if (!E.doc) return { ok: false, error: 'No scene is open.' };
    const s = code == null ? cur() : null; const src = code == null ? cm.state.doc.toString() : String(code);
    if (!src.trim()) { setState('Nothing to run'); return { ok: false, error: 'The script is empty.' }; }
    const label = name || s?.name || 'Script'; const hist = E.history(); const doc0 = E.doc;
    const printed = []; keysTouched = false;
    if (mounted) { clearOut(); markLine(0); }
    hist.begin('Run ' + label);
    const start = performance.now();
    setState('Running…', 'run'); paintBar();
    const handle = runSandboxed(src, {
      api: sceneScriptAPI(E, { onShow }),
      print: (text, kind) => { if (printed.length < 5000) printed.push(text); if (mounted) write(text, kind); },
    });
    running = { handle, name: label, start }; paintBar();
    const r = await handle.done;
    running = null; clearTimeout(showTimer); showTimer = 0;
    if (E.doc === doc0) {
      E.edit('Run ' + label, () => {}, { noUndo: true }); // the full refresh: animated values, panels, saving
      if (keysTouched) E.keysChanged?.();
    }
    hist.end();
    const secs = ((performance.now() - start) / 1000).toFixed(secsDigits(performance.now() - start));
    if (r.ok) { setState(`Done in ${secs} s. Undo takes back the whole run.`); if (mounted && !printed.length) write('Done. The script printed nothing (print(…) writes here).', 'note'); }
    else if (r.stopped) setState(`Stopped after ${secs} s. Undo takes back what it did.`, 'bad');
    else {
      setState(r.line ? `Line ${r.line}: ${r.error}` : r.error, 'bad');
      if (mounted) { write(r.line ? `Line ${r.line}: ${r.error}` : r.error, 'error', r.line); if (r.line && code == null) markLine(r.line); }
    }
    paintBar();
    return { ok: !!r.ok, ...(r.ok ? {} : { error: r.error, line: r.line || undefined, stopped: r.stopped || undefined }), output: printed.slice(0, 200) };
  }
  const secsDigits = (ms) => (ms < 10000 ? 2 : 1);
  function stop() { running?.handle.stop(); }
  E.setScriptStopper?.(() => stop());

  /* ---------- Bar ---------- */
  const runBtn = button({ icon: 'play', label: 'Run', size: 'sm', variant: 'primary', title: 'Run the script (Ctrl + Enter)', onClick: () => run() });
  const stopBtn = iconBtn('circle-stop', 'Stop the script', () => stop(), { size: 'sm' });
  const pickBtn = button({ icon: 'scroll-text', label: 'Script', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', title: 'The scene’s scripts and examples', onClick: (e) => dropdown(e.currentTarget, scriptMenu(), { minWidth: 260 }) });
  const refBtn = iconBtn('book-open-text', 'What scripts can do', (e) => showReference(e.currentTarget), { size: 'sm' });
  const clearBtn = iconBtn('eraser', 'Clear the output', () => clearOut(), { size: 'sm' });
  const bar = h('div.scr-bar', pickBtn, runBtn, stopBtn, h('span.grow'), refBtn, clearBtn);
  function paintBar() {
    const s = cur(); const lbl = pickBtn.querySelector(':scope > span'); if (lbl) lbl.textContent = s ? s.name : 'Script';
    runBtn.disabled = !!running; stopBtn.disabled = !running; win?._what && (win._what.textContent = s ? s.name : '');
  }
  function scriptMenu() {
    const list = scripts();
    return [
      ...(list.length ? [{ header: 'In this scene' }, ...list.map((s) => ({ label: s.name, icon: 'file-code', checked: s.id === current, onClick: () => open(s.id) }))] : [{ label: 'This scene has no scripts yet', disabled: true }]),
      '-',
      { label: 'New script', icon: 'plus', onClick: () => addScript('Script', '// Write your script here, then press Run.\n') },
      { label: 'Rename…', icon: 'pencil', disabled: !cur(), onClick: async () => { const s = cur(); const v = await ask({ title: 'Rename script', value: s.name }); if (v && v.trim()) { store(() => { s.name = uniqueScriptName(v.trim().slice(0, 80)); }, 'Rename script'); paintBar(); } } },
      { label: 'Duplicate', icon: 'copy', disabled: !cur(), onClick: () => { const s = cur(); addScript(s.name, s.code); } },
      { label: 'Delete', icon: 'trash-2', disabled: !cur(), onClick: async () => { const s = cur(); if (!await confirmDialog({ title: `Delete “${s.name}”?`, message: 'The script is taken out of this scene. What it already did stays.', okLabel: 'Delete', danger: true })) return; store((l) => { const i = l.findIndex((x) => x.id === s.id); if (i >= 0) l.splice(i, 1); }, 'Delete script'); current = null; const next = scripts()[0]; if (next) open(next.id); else { setDoc(''); paintBar(); } } },
      '-', { header: 'Examples (a copy goes in this scene)' },
      ...SCRIPT_EXAMPLES.map((x) => ({ label: x.name, icon: 'book-open-text', onClick: () => addScript(x.name, x.code) })),
    ];
  }
  function showReference(anchor) {
    const body = h('div.scr-ref', h('div.small.muted', { style: 'margin:0 0 6px' }, 'Scripts are JavaScript. Every scene call needs await. Objects can be named by their name, their id, or an object a call gave back. Positions are in meters, rotations in degrees; y is up.'),
      ...SCRIPT_REFERENCE.flatMap(([title, rows]) => [h('h4', title), ...rows.flatMap(([sig, what]) => [h('code', sig), h('div', what)])]),
      h('h4', 'Safe to run'), h('div', 'Scripts run in a sandbox: they cannot open files, use the network or see your other work. They run only when you press Run, and Undo takes back a whole run.'));
    popover(anchor, body, { width: 470, placement: 'bottom', align: 'end' });
  }

  /* ---------- Layout ---------- */
  const split = h('div.scr-split', { title: 'Drag to resize the output' });
  const root = h('div.scr', bar, state, h('div.scr-body', codeHost, split, out));
  split.addEventListener('pointerdown', (e) => {
    e.preventDefault(); const body = root.querySelector('.scr-body').getBoundingClientRect();
    const mv = (ev) => { P.out = clamp((body.bottom - ev.clientY) / body.height, 0.1, 0.8); out.style.height = Math.round(P.out * 100) + '%'; };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up);
  });
  out.style.height = Math.round(P.out * 100) + '%';
  function sync() {
    const list = scripts();
    if (!cur()) { current = null; const first = list[0]; if (first) { current = first.id; setDoc(first.code); } else setDoc(''); }
    else if (cm.state.doc.toString() !== cur().code && !running) setDoc(cur().code);
    paintBar();
  }
  bus.on('scene:changed', (e) => { if (e?.source === 'history' && mounted) sync(); });
  function mount(container) { host = container; container.append(root); mounted = true; sync(); requestAnimationFrame(() => cm.requestMeasure()); }
  function unmount() { mounted = false; root.remove(); host = null; }

  /* ---------- Floating window ---------- */
  function buildWin() {
    const what = h('span.scr-what');
    const head = h('div.scr-head', icon('square-terminal', 15), h('b', 'Script editor'), what, h('span.grow'), iconBtn('x', 'Close the script editor', () => close(), { size: 'sm' }));
    const grip = h('div.scr-resize', { title: 'Drag to resize' });
    win = h('div.scr-win', { hidden: true }, head, grip); win._what = what; win._grip = grip;
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return; e.preventDefault();
      const hostR = E.el.getBoundingClientRect(); const r = win.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mv = (ev) => { win.style.left = clamp(ev.clientX - hostR.left - dx, -r.width + 120, hostR.width - 120) + 'px'; win.style.top = clamp(ev.clientY - hostR.top - dy, 0, hostR.height - 40) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const r = win.getBoundingClientRect(); const sx0 = e.clientX, sy0 = e.clientY;
      const mv = (ev) => { win.style.width = Math.max(460, r.width + ev.clientX - sx0) + 'px'; win.style.height = Math.max(280, r.height + ev.clientY - sy0) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
  }
  function remember() { const r = win.getBoundingClientRect(), hr = E.el.getBoundingClientRect(); P.win = { x: Math.round(r.left - hr.left), y: Math.round(r.top - hr.top), w: Math.round(r.width), h: Math.round(r.height) }; save(); }
  function place() {
    const hr = E.el.getBoundingClientRect(); const w = Math.min(P.win.w, hr.width - 24), hh = Math.min(P.win.h, hr.height - 24);
    const x = P.win.x != null ? clamp(P.win.x, 0, Math.max(0, hr.width - 160)) : Math.max(12, hr.width - w - 24), y = P.win.y != null ? clamp(P.win.y, 0, Math.max(0, hr.height - 80)) : 48;
    Object.assign(win.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
  }
  function openWin() {
    if (host && host !== win) { cm.focus(); return; } // already shown in a view
    if (!win) buildWin();
    if (!win.isConnected) { if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative'; E.el.append(win); }
    if (win.hidden) { win.hidden = false; place(); mount(win); win.append(win._grip); }
    cm.focus();
  }
  function close() { if (win && !win.hidden) { win.hidden = true; if (host === win) unmount(); } }

  return {
    el: root, open: openWin, close, toggle: () => (win && !win.hidden ? close() : openWin()), get isOpen() { return mounted; },
    mount(container) { if (win && !win.hidden) close(); mount(container); }, unmount,
    run, stop, get running() { return !!running; },
    /** Scripts of the open scene: list, add, open by name or id. */
    list: () => scripts().map((s) => ({ id: s.id, name: s.name, lines: s.code.split('\n').length })),
    add: (name, code) => addScript(name, code),
    openScript: (ref) => { const s = scripts().find((x) => x.id === ref || x.name === ref || x.name.toLowerCase() === String(ref).toLowerCase()); if (s) open(s.id); return s || null; },
    get current() { return cur(); },
    get code() { return cm.state.doc.toString(); },
    setCode: (text) => { if (!cur()) addScript('Script', text); else { setDoc(text); store(() => { cur().code = String(text); }, 'Edit script'); } },
  };
}
