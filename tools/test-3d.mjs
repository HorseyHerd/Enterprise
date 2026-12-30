// Enterprise 3D's professional tools in the real app: the Studio workspace, modeling, texture layouts, animation
// curves, rigging and deformers, effects for film (scatter, particles, rigid bodies, cloth), file formats in and out,
// scene files and the script editor with its sandbox.
// Usage: node tools/test-3d.mjs [--only studio,model,uv,anim,rig,effects,files,scenefile,scripts]
import { startServer } from '../server/enterprise-server.js';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? new Set(process.argv[i + 1].split(',')) : null; })();
const want = (s) => !only || only.has(s);
let passed = 0, failed = 0;
const check = (c, msg, extra) => { if (c) passed++; else failed++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== undefined ? '\n     ' + JSON.stringify(extra).slice(0, 600) : ''}`); };

const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR|Failed to load resource|Content Security Policy|Refused to connect/.test(m.text())) errors.push(m.text().slice(0, 300)); });
await page.goto(srv.url + '#3d');
await page.waitForSelector('.app-view[data-app="3d"].active > :not(.loading-block)', { timeout: 40000 });
await page.waitForTimeout(1200);
const E = (fn, arg) => page.evaluate(fn, arg);
// A fresh scene for each section, and handy names in the page.
await E(async () => {
  const { shell } = await import('/src/core/shell.js');
  window.__I = shell.instance('3d'); window.__E = window.__I.editor;
  window.__B = await import('/src/apps/three/build.js'); window.__A = await import('/src/apps/three/anim.js');
  window.__wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
  window.__tool = async (name, a) => { const t = window.__I.aiTools().find((x) => x.name === name); if (!t) return { error: 'no tool ' + name }; try { return JSON.parse(JSON.stringify(await t.run(a || {}) ?? null)); } catch (e) { return { thrown: String(e?.message || e) }; } };
  window.__fresh = async () => { window.__E.addScene(); await window.__wait(250); return window.__E.doc.id; };
  window.__add = (kind, o) => { const r = window.__B.newRecord(kind, o); window.__E.addObject(r, { ground: false }); return window.__E.rec(r.id); };
});

/* ---------- The Studio workspace ---------- */
if (want('studio')) {
  const s = await E(async () => {
    const se = document.querySelector('.app-view[data-app="3d"] .se');
    const menus = [...document.querySelectorAll('.menubar-item')].map((b) => b.textContent.trim());
    const four = document.querySelector('.st-tools button[title="Four views"]'); four?.click(); await __wait(500);
    const panes4 = document.querySelectorAll('.stp').length;
    document.querySelector('.st-tools button[title="Single view"]')?.click(); await __wait(300);
    const panes1 = document.querySelectorAll('.stp').length;
    __I.studio.setWorkspace('animation'); await __wait(500);
    const anim = { panes: document.querySelectorAll('.stp').length, graph: !!document.querySelector('.stp .ge, .stp [class*="graph"]') };
    __I.studio.setWorkspace('general'); await __wait(400);
    const { createCommands } = await import('/src/apps/three/studio-cmd.js'); const C = createCommands({ E: __E, studio: __I.studio, render: () => {} });
    return { layout: se?.dataset.layout, menus, panes4, panes1, anim, ls: await C.run('ls'), bad: await C.run('nothere 1 2') };
  });
  check(s.layout === 'studio', 'computers get the Studio workspace', s.layout);
  check(['Create', 'Select', 'Modify', 'Display', 'Windows'].every((m) => s.menus.includes(m)), 'its menus are there (Create, Select, Modify, Display, Windows)', s.menus);
  check(s.panes4 === 4 && s.panes1 === 1, 'four views and back to one', [s.panes4, s.panes1]);
  check(s.anim.panes >= 2, 'the Animation workspace shows more than one view (graph editor and dope sheet)', s.anim);
  check(s.ls.ok && !s.bad.ok && /nothere|unknown|no command/i.test(s.bad.error || ''), 'the command line runs commands and explains an unknown one', { ls: s.ls, bad: s.bad });
}

/* ---------- Modeling ---------- */
if (want('model')) {
  const m = await E(async () => {
    await __fresh(); const n0 = __E.doc.objects.length;
    const a = __add('box', { name: 'A', position: [-2, 0.5, 0] }), b = __add('sphere', { name: 'B', position: [0, 1, 0] }), c = __add('cylinder', { name: 'C', position: [2, 0.5, 1] });
    await __wait(200); __E.setSelection([a.id, b.id, c.id], a.id); const id = __E.combineSelected(); await __wait(300);
    const combined = { count: __E.doc.objects.length - n0, kind: __E.rec(id)?.geometry?.kind };
    __E.undo(); await __wait(300); const undone = __E.doc.objects.length - n0;
    __E.redo(); await __wait(300); const parts = __E.separateParts(__E.findRec(__E.rec(id)?.name || 'A')?.id || id); await __wait(300);
    const cube = __add('box', { name: 'Cube', position: [0, 0.5, 4] }); __E.select(cube.id); await __wait(150);
    const { createCommands } = await import('/src/apps/three/studio-cmd.js'); const C = createCommands({ E: __E, studio: null, render: () => {} });
    const sm = await C.run('smooth on 2'); const smooth = JSON.parse(JSON.stringify(__E.rec(cube.id).smooth ?? null));
    return { combined, undone, parts: parts?.length, sm, smooth };
  });
  check(m.combined.count === 1 && m.combined.kind === 'mesh', 'three shapes combine into one editable shape', m.combined);
  check(m.undone === 3, 'one undo brings the three shapes back', m.undone);
  check(m.parts === 3, 'separate splits the combined shape into its three loose parts', m.parts);
  check(m.sm.ok && m.smooth && (m.smooth.level === 2 || m.smooth === 2 || m.smooth.levels === 2), 'smooth preview on a cube, two levels, from the command line', { sm: m.sm, smooth: m.smooth });
}

/* ---------- Texture layouts ---------- */
if (want('uv')) {
  const u = await E(async () => {
    await __fresh(); const s = __add('cylinder', { name: 'Pipe', position: [0, 1, 0] }); __E.select(s.id); await __wait(150);
    const unwrap = await __tool('texture_layout', { object: 'Pipe', action: 'unwrap' });
    const report = await __tool('texture_layout', { object: 'Pipe', action: 'check' });
    const flat = await __tool('texture_layout', { object: 'Pipe', action: 'flat', axis: 'y' });
    const bad = await __tool('texture_layout', { object: 'Pipe', action: 'wobble' });
    return { unwrap, report, flat, bad, kind: __E.rec(s.id).geometry?.kind };
  });
  check(u.unwrap?.ok, 'unwrap lays out a cylinder’s texture', u.unwrap);
  check(u.report && !u.report.error && JSON.stringify(u.report).match(/piece|stretch|density/i), 'check reports pieces and stretching', u.report);
  check(u.flat?.ok, 'a flat projection from above', u.flat);
  check(u.bad?.error, 'an unknown action is refused with a message', u.bad);
}

/* ---------- Animation curves ---------- */
if (want('anim')) {
  const a = await E(async () => {
    await __fresh(); const r = __add('box', { name: 'Crate', position: [0, 0.5, 0] });
    for (const [t, x] of [[0, 0], [0.5, 2], [1, 0], [1.5, 2], [2, 0]]) __A.setKey(r, 'position', t, [x, 0.5, 0]);
    __A.setKey(r, 'rotation', 0, [0, 170, 0]); __A.setKey(r, 'rotation', 1, [0, -170, 0]); __E.keysChanged(); __E.select(null);
    const rr = () => __E.rec(r.id);
    const tan = await __tool('animation_curves', { action: 'tangents', object: 'Crate', type: 'flat', channel: 'position' });
    const tans = rr().keys.position.map((k) => k.tt || 'auto');
    const cyc = await __tool('animation_curves', { action: 'cycle', object: 'Crate', after: 'cycle', channel: 'position' });
    const inf = JSON.parse(JSON.stringify(rr().inf || null));
    const flips = await __tool('animation_curves', { action: 'fix_flips', object: 'Crate' });
    const rot = rr().keys.rotation.map((k) => k.v[1]);
    const before = rr().keys.position.map((k) => k.t);
    const ins = await __tool('animation_curves', { action: 'insert_time', object: 'Crate', time: 1, frames: 15 });
    const after = rr().keys.position.map((k) => k.t);
    __E.undo(); await __wait(200); const undone = rr().keys.position.map((k) => k.t);
    __E.select(r.id); const trail = await __tool('motion_view', { action: 'trail', on: true }); await __wait(400);
    const pts = __E.vp.motionViz?.trailOf(r.id)?.points ?? null; await __tool('motion_view', { action: 'trail', on: false });
    return { tan, tans, cyc, inf, flips, rot, before, ins, after, undone, trail, pts };
  });
  check(a.tan?.ok && a.tans.every((t) => t === 'flat'), 'flat tangents on every position key', a.tans);
  check(a.cyc?.ok && JSON.stringify(a.inf).includes('cycle'), 'the motion cycles after its last key', a.inf);
  check(a.flips?.ok && Math.abs(a.rot[1] - a.rot[0]) < 180, 'a rotation flip from 170° to −170° is fixed', a.rot);
  check(a.ins?.ok && a.after.at(-1) - a.before.at(-1) > 0.4 && a.after[0] === a.before[0], 'inserting 15 frames at 1 s moves the later keys only', { before: a.before, after: a.after });
  check(JSON.stringify(a.undone) === JSON.stringify(a.before), 'undo takes the inserted time back out', a.undone);
  check(a.trail?.ok && a.pts > 10, 'a motion trail follows the box', { trail: a.trail, pts: a.pts });
}

/* ---------- Rigging and deformers ---------- */
if (want('rig')) {
  const r = await E(async () => {
    await __fresh(); const body = __add('capsule', { name: 'Body', position: [0, 1, 0], scale: [0.6, 1.6, 0.4] }); await __wait(200);
    const skel = await __tool('rig_skeleton', { kind: 'person', fit: 'Body' });
    const joints = __E.doc.objects.filter((o) => o.type === 'joint').length;
    const bind = await __tool('bind_skin', { action: 'bind', shapes: ['Body'] });
    const skinned = !!__E.rec(body.id).skin;
    const jn = __E.doc.objects.filter((o) => o.type === 'joint').map((o) => o.name);
    const upper = jn.find((n) => /arm/i.test(n) && /l/i.test(n)) || jn[3], hand = jn.find((n) => /hand|wrist/i.test(n)) || jn.at(-1);
    const ik = await __tool('ik_handle', { start: upper, end: hand, pole: true });
    const box = __add('box', { name: 'Box', position: [3, 0.5, 0] }); await __wait(150);
    const lat = await __tool('deformer', { action: 'add', kind: 'lattice', objects: ['Box'] });
    const bend = await __tool('deformer', { action: 'add', kind: 'bend', objects: ['Box'], settings: { amount: 45 } });
    const mods = (__E.rec(box.id).modifiers || []).map((m) => m.type);
    const ball = __add('sphere', { name: 'Ball', position: [-3, 1, 0] }); const lamp = __add('box', { name: 'Lamp', position: [-3, 3, 0], scale: [0.2, 0.2, 0.2] }); await __wait(150);
    const con = await __tool('constrain', { type: 'point', targets: ['Ball'], follower: 'Lamp', keep_offset: true });
    const drv = await __tool('driven_key', { driver: 'Ball.position.x', driven: 'Lamp.scale.y', pairs: [[0, 1], [2, 3]] });
    __E.edit('Move the ball', () => { __E.rec(ball.id).position[0] = 2; }); await __wait(300);
    const lampY = __E.vp.objects.get(lamp.id)?.scale.y;
    return { skel, joints, bind, skinned, ik, lat, bend, mods, con, drv, stored: !!__E.rec(lamp.id).drv, lampY };
  });
  check(r.skel?.ok && r.joints >= 12, 'a ready-made person skeleton is fitted to a shape', { skel: r.skel, joints: r.joints });
  check(r.bind?.ok && r.skinned, 'the shape is bound to the skeleton', r.bind);
  check(r.ik?.ok, 'an IK handle from the upper arm to the hand', r.ik);
  check(r.lat?.ok && r.bend?.ok && r.mods.includes('lattice') && r.mods.includes('bend'), 'lattice and bend deformers on a box', r.mods);
  check(r.con?.ok, 'a point constraint', r.con);
  check(r.drv?.ok && r.stored && Math.abs(r.lampY - 3) < 0.05, 'a driven key: moving the ball to x = 2 sizes the lamp to 3', { drv: r.drv, lampY: r.lampY });
}

/* ---------- Effects for film ---------- */
if (want('effects')) {
  const f = await E(async () => {
    await __fresh();
    const rock = __add('icosahedron', { name: 'Rock', position: [0, 0.3, 0], scale: [0.3, 0.3, 0.3] });
    const hill = __add('plane', { name: 'Hill', position: [0, 0, 0], scale: [8, 1, 8] }); await __wait(200);
    const sc = await __tool('scatter', { action: 'add', objects: ['Rock'], surface: 'Hill', count: 60, seed: 3 });
    const sc2 = await __tool('scatter', { action: 'add', objects: ['Rock'], surface: 'Hill', count: 60, seed: 3 }); await __wait(400);
    const placed = (name) => { const r = __E.findRec(name); const o = r && __E.vp.objects.get(r.id); let m = null; o?.traverse((x) => { if (!m && x.isInstancedMesh) m = Array.from(x.instanceMatrix.array.slice(0, 160)).map((v) => +v.toFixed(4)); }); return m; };
    const same = { a: placed(sc.scatter), b: placed(sc2.scatter) };
    const part = await __tool('particles', { action: 'add', name: 'Sparks', effect: 'sparks', position: [0, 1, -3], seed: 5 });
    const wind = await __tool('force_field', { action: 'add', kind: 'wind', strength: 4 });
    const crate = __add('box', { name: 'Crate', position: [4, 3, 0] }); await __wait(150);
    const rb = await __tool('rigid_body', { action: 'add', objects: ['Crate'], role: 'falls' });
    for (let i = 0; i < 60 && !__E.vp.rigidSim?.ready?.(); i++) await __wait(100);
    __E.timeline.setTime(1.5); await __wait(800);
    const y15 = __E.vp.objects.get(crate.id)?.position.y;
    __E.timeline.setTime(1.5); await __wait(300); const y15b = __E.vp.objects.get(crate.id)?.position.y;
    __E.timeline.setTime(0); await __wait(300);
    const flag = await __tool('cloth', { action: 'flag', preset: 'flag' }); await __wait(300);
    __E.timeline.setTime(1); await __wait(1500);
    const cl = __E.doc.objects.find((o) => o.cloth); const mesh = cl && __E.vp.objects.get(cl.id); let finite = !!mesh;
    mesh?.traverse((o) => { const p = o.geometry?.attributes?.position; if (p) for (let i = 0; i < p.array.length; i++) if (!isFinite(p.array[i])) finite = false; });
    __E.timeline.setTime(0); await __wait(200);
    const vase = __add('cylinder', { name: 'Vase', position: [-4, 0.5, 0] }); await __wait(150);
    const br = await __tool('break_apart', { action: 'break', object: 'Vase', pieces: 8, hold: 'none', seed: 2 });
    return { sc, sc2, same: { equal: !!same.a && JSON.stringify(same.a) === JSON.stringify(same.b), n: same.a?.length }, part, wind, rb, y15, y15b, flag, cloth: !!cl, finite, br };
  });
  check(f.sc?.ok && f.sc.copies === 60, 'scatter 60 rocks over a hill', f.sc);
  check(f.same.equal && f.same.n === 160 && f.sc2?.scatter !== f.sc?.scatter, 'the same seed places the copies the same way', f.same);
  check(f.part?.ok && f.wind?.ok, 'film particles with a wind field', { part: f.part, wind: f.wind });
  check(f.rb?.ok && typeof f.y15 === 'number' && f.y15 < 2.5, 'a rigid body falls along the timeline', { rb: f.rb, y15: f.y15 });
  check(f.y15 === f.y15b, 'the same frame gives the same place every time', [f.y15, f.y15b]);
  check(f.flag?.ok && f.cloth && f.finite, 'a cloth flag simulates with finite positions', f.flag);
  check(f.br?.ok, 'a closed shape breaks into pieces', f.br);
}

/* ---------- File formats ---------- */
if (want('files')) {
  const x = await E(async () => {
    await __fresh(); __add('box', { name: 'Crate', position: [0, 0.5, 0] }); __add('sphere', { name: 'Ball', position: [2, 0.5, 0] }); await __wait(300);
    const { platform } = await import('/src/core/platform.js'); const real = platform.download; const got = [];
    platform.download = async (data, name) => { got.push({ data, name }); return true; };
    const out = {};
    try {
      for (const fmt of ['glb', 'gltf', 'usdz', 'obj', 'ply', 'stl']) {
        got.length = 0; const r = await __E.exportModel(fmt); const f = got[0];
        if (!f) { out[fmt] = { error: r?.error || 'nothing saved' }; continue; }
        const buf = new Uint8Array(await (f.data instanceof Blob ? f.data : new Blob([f.data])).arrayBuffer());
        const head = new TextDecoder().decode(buf.slice(0, 5));
        const extra = fmt === 'obj' ? { verts: (new TextDecoder().decode(buf).match(/^v /gm) || []).length, faces: (new TextDecoder().decode(buf).match(/^f /gm) || []).length }
          : fmt === 'stl' ? { tris: new DataView(buf.buffer).getUint32(80, true) } : {};
        out[fmt] = { name: f.name, bytes: buf.length, head, ...extra, blob: f.data instanceof Blob ? f.data : new Blob([f.data]) };
      }
    } finally { platform.download = real; }
    const F = await import('/src/apps/three/formats.js');
    // Read exported files back through the importer.
    const back = {};
    try { const r = await F.convertToGlb(new File([out.ply.blob], 'Back.ply'), 'ply', []); back.ply = { magic: new TextDecoder().decode(new Uint8Array(await r.blob.arrayBuffer()).slice(0, 4)) }; } catch (e) { back.ply = { error: e.message }; }
    // An OBJ whose material file is missing, and one whose picture is missing.
    const obj = 'mtllib parts.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0 0\nvt 1 0\nvt 0 1\nf 1/1 2/2 3/3\n';
    let noMtl, noPic;
    try { noMtl = (await F.convertToGlb(new File([obj], 'tri.obj'), 'obj', [])).notes; } catch (e) { noMtl = ['error ' + e.message]; }
    try { noPic = (await F.convertToGlb(new File([obj], 'tri.obj'), 'obj', [{ file: new File(['newmtl m\nmap_Kd skin.png\n'], 'parts.mtl') }])).notes; } catch (e) { noPic = ['error ' + e.message]; }
    // A tiny motion capture file.
    const bvh = 'HIERARCHY\nROOT Hips\n{\n OFFSET 0 0 0\n CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation\n JOINT Spine\n {\n  OFFSET 0 10 0\n  CHANNELS 3 Zrotation Xrotation Yrotation\n  End Site\n  {\n   OFFSET 0 10 0\n  }\n }\n}\nMOTION\nFrames: 3\nFrame Time: 0.0333333\n0 90 0 0 0 0 0 0 0\n0 91 0 0 10 0 5 0 0\n0 92 0 0 20 0 10 0 0\n';
    let mocap; try { const r = await F.convertToGlb(new File([bvh], 'walk.bvh'), 'bvh', []); const j = F.glbJson(await r.blob.arrayBuffer()); mocap = { animations: j?.animations?.length ?? 0, nodes: j?.nodes?.length ?? 0 }; } catch (e) { mocap = { error: e.message }; }
    for (const k in out) delete out[k].blob;
    return { out, back, noMtl, noPic, mocap };
  });
  const o = x.out;
  check(o.glb?.head?.startsWith('glTF'), 'exports GLB', o.glb);
  check(o.gltf?.head?.trim().startsWith('{'), 'exports glTF as text', o.gltf);
  check(o.usdz?.head?.startsWith('PK'), 'exports USDZ', o.usdz);
  check(o.obj?.verts >= 8 && o.obj.faces >= 6, 'exports OBJ with its points and faces', o.obj);
  check(o.ply?.head?.startsWith('ply'), 'exports PLY', o.ply);
  check(o.stl?.tris >= 12 && o.stl.bytes === 84 + 50 * o.stl.tris, 'exports binary STL with every triangle', o.stl);
  check(x.back.ply?.magic === 'glTF', 'an exported PLY imports again', x.back);
  check((x.noMtl || []).some((n) => /file the model uses was not found \(parts\.mtl\)/.test(n)), 'a missing material file is named as a file', x.noMtl);
  check((x.noPic || []).some((n) => /picture was not found \(skin\.png\)/.test(n)), 'a missing picture is named as a picture', x.noPic);
  check(x.mocap?.animations === 1 && x.mocap.nodes >= 2, 'a BVH motion capture file becomes a skeleton with its motion', x.mocap);
}

/* ---------- Scene files ---------- */
if (want('scenefile')) {
  const s = await E(async () => {
    await __fresh(); __E.doc.name = 'Stage'; const crate = __add('box', { name: 'Crate', position: [0, 0.5, 0] }); const lid = __add('box', { name: 'Lid', position: [0, 1.1, 0], scale: [1, 0.2, 1] });
    __E.edit('Parent', () => { __E.rec(lid.id).parent = crate.id; }); await __wait(200);
    const n = __E.doc.objects.length;
    const { platform } = await import('/src/core/platform.js'); const real = platform.download; let saved = null;
    platform.download = async (data, name) => { saved = new File([data], name); return true; };
    let r; try { r = await __E.saveSceneFile(); } finally { platform.download = real; }
    await __E.openSceneFile(saved); await __wait(400);
    const opened = { name: __E.doc.name, n: __E.doc.objects.length, lidParent: __E.findRec('Lid')?.parent === __E.findRec('Crate')?.id };
    const steps0 = __E.history().labels().length; const n0 = __E.doc.objects.length;
    await __E.importSceneFile(saved); await __wait(400);
    const imported = __E.doc.objects.length - n0; const grp = __E.doc.objects.find((o) => o.type === 'group' && /Stage/.test(o.name));
    const oneStep = __E.history().labels().length - steps0;
    __E.undo(); await __wait(300); const afterUndo = __E.doc.objects.length - n0;
    let bad; try { bad = await __E.openSceneFile(new File(['not a scene'], 'x.e3d')); } catch (e) { bad = { thrown: e.message }; }
    return { r, n, opened, imported, group: !!grp, oneStep, afterUndo, bad };
  });
  check(s.r?.ok && /Stage\.e3d$/.test(s.r.file), 'a scene saves as one .e3d file', s.r);
  check(/Stage/.test(s.opened.name) && s.opened.n === s.n && s.opened.lidParent, 'it opens as a scene of its own with its objects and parents', s.opened);
  check(s.imported === s.n + 1 && s.group, 'importing brings its objects into the open scene, in a group', { imported: s.imported, n: s.n });
  check(s.oneStep === 1 && s.afterUndo === 0, 'the import is one step to undo', { steps: s.oneStep, left: s.afterUndo });
  check(!s.bad?.ok, 'a file that is not a scene is refused', s.bad);
}

/* ---------- Scripts ---------- */
if (want('scripts')) {
  const s = await E(async () => {
    await __fresh(); __E.openScriptEditor(); await __wait(200); const S = __E.scriptEditor;
    const { SCRIPT_EXAMPLES } = await import('/src/apps/three/script-editor.js'); const ex = (n) => SCRIPT_EXAMPLES.find((x) => x.name === n).code;
    const n0 = __E.doc.objects.length, steps0 = __E.history().labels().length;
    S.add('Columns', ex('A row of columns')); await __wait(450);
    const run = await S.run(); const added = __E.doc.objects.length - n0, steps = __E.history().labels().length - steps0;
    S.setCode(ex('A row of columns').replace('Ten columns', 'TEN COLUMNS')); await __wait(450);
    __E.undo(); await __wait(300); const undo = { left: __E.doc.objects.length - n0, codeKept: S.code.includes('TEN COLUMNS') };
    const err = await S.run("print('one');\nawait scene.set('Nope', { position: [1, 2, 3] });", { name: 'Broken' });
    const bad = await S.run("await scene.add('box', { position: [1, 2] });", { name: 'Bad' });
    const p = S.run('while (true) {}', { name: 'Loop' }); await __wait(400); S.stop(); const stop = await p;
    const net = await S.run("await fetch('https://example.com');", { name: 'Net' });
    const nofile = await S.run("await run('export glb');", { name: 'Export' });
    const examples = {}; for (const n of ['Spiral staircase', 'Scatter rocks', 'Bouncing ball', 'Color by height', 'Three-point lighting']) { const r = await S.run(ex(n), { name: n }); examples[n] = r.ok || r.error; }
    const write = await __tool('write_script', { name: 'Fence', code: "for (let i = 0; i < 8; i++) await scene.add('box', { name: 'Post', position: [i, 0.5, 5] });\nprint('8 posts');" });
    const runIt = await __tool('run_script', { name: 'Fence' });
    return { run, added, steps, undo, err, bad, stop, net, nofile, examples, write, runIt, kept: __E.doc.editorScripts?.length };
  });
  check(s.run.ok && s.added === 10 && s.steps === 1, 'a script adds ten columns as one step to undo', { run: s.run, added: s.added, steps: s.steps });
  check(s.undo.left === 0 && s.undo.codeKept, 'undo takes the run back and keeps the script’s text', s.undo);
  check(!s.err.ok && s.err.line === 2 && s.err.output[0] === 'one', 'an error names its line, after what was printed', s.err);
  check(!s.bad.ok && /three numbers/.test(s.bad.error), 'bad values are refused with a plain message', s.bad);
  check(s.stop.stopped, 'Stop ends a script that never finishes', s.stop);
  check(!s.net.ok, 'scripts cannot use the network', s.net);
  check(!s.nofile.ok && /cannot run/i.test(s.nofile.error), 'scripts cannot run commands that save files', s.nofile);
  check(Object.values(s.examples).every((v) => v === true), 'the examples run', s.examples);
  check(s.write?.ok && s.runIt?.ok && s.runIt.output?.[0] === '8 posts', 'the assistant writes a script and runs it', { write: s.write, run: s.runIt });
  check(s.kept >= 2, 'scripts are kept with the scene', s.kept);
}

check(errors.length === 0, 'no errors on the page', errors.slice(0, 8));
console.log(`\n${passed} passed, ${failed} failed`);
await browser.close(); await srv.close?.();
process.exit(failed ? 1 : 0);
