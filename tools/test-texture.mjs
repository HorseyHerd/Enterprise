// Tests Enterprise Texture:
//  1. the texture document: layers, masks and sets are cleaned on load, old files are brought up to date, and
//     every material, smart material, mask pattern and adjustment the shelf offers is complete and consistent,
//  2. describing a material in words (on the device, no model needed),
//  3. the app in the real suite window (needs Playwright): a practice model opens and its maps bake, the shelf adds
//     a smart material, a brush stroke paints and undoes, a description and the assistant's tools change the
//     layers, the maps export for each preset (16-bit height, packed maps, normal maps), the .glb loads back with
//     its textures, a picture is made seamless, and a model sent from Enterprise 3D opens in Texture.
// Run: npm run test:texture            (add --no-ui to skip the browser part, --shots to save screenshots)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { MATERIALS, SMART_MATERIALS, GENERATORS, FILTERS, materialById, generatorById } from '../src/apps/texture/tex-materials.js';
import { materialLayer, smartLayer, generator, makeMask, filterLayer, paintLayer, plainFill } from '../src/apps/texture/tex-library.js';
import { cleanDoc, newJob, newSet, cleanLayerDeep, allLayers, findLayer, FILTER_KINDS, SAMPLES } from '../src/apps/texture/tex-doc.js';
import { planFromText } from '../src/apps/texture/tex-describe.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };

/* ---------- 1. The texture document and the shelf ---------- */
{
  const ids = MATERIALS.map((m) => m.id);
  ok(new Set(ids).size === ids.length && MATERIALS.length >= 30, `${MATERIALS.length} materials, each with its own id`);
  ok(MATERIALS.every((m) => m.label && Array.isArray(m.params) && m.params.every((p) => p.id && p.def !== undefined)), 'every material has a name and settings with defaults');
  const badSmart = [];
  for (const s of SMART_MATERIALS) {
    const L = smartLayer(s.id);
    if (!L || L.kind !== 'group' || !L.children.length) { badSmart.push(s.id + ': no group'); continue; }
    for (const c of allLayers(L.children)) {
      if (c.fill?.mat && !materialById(c.fill.mat)) badSmart.push(`${s.id}: material ${c.fill.mat}`);
      for (const g of c.mask?.gens || []) if (!generatorById(g.kind)) badSmart.push(`${s.id}: pattern ${g.kind}`);
    }
  }
  ok(SMART_MATERIALS.length >= 12 && !badSmart.length, `${SMART_MATERIALS.length} smart materials build into groups of real materials and mask patterns`, badSmart);
  ok(GENERATORS.every((g) => generator(g.id)?.kind === g.id) && FILTERS.every((f) => FILTER_KINDS.includes(f.id) && filterLayer(f.id)?.filter?.kind === f.id), `${GENERATORS.length} mask patterns and ${FILTERS.length} adjustments make layers of their own kind`);

  // a document with every kind of layer survives cleaning unchanged in shape
  const set = newSet('Body', { size: 1024 });
  const rust = materialLayer('rust'); rust.mask = makeMask([generator('dirt', { amount: 0.4 }, 'replace'), generator('noise', { type: 'clouds' }, 'multiply')]);
  set.layers.push(plainFill({ color: '#336699', rough: 0.4, metal: 0 }, { name: 'Blue' }), smartLayer(SMART_MATERIALS[0].id), rust, paintLayer(), filterLayer('hsl'));
  const job = newJob({ name: 'Test', sets: [set] }); job.set = set.id;
  const doc = cleanDoc(JSON.parse(JSON.stringify({ v: 1, jobs: [job], current: job.id })));
  const back = doc.jobs[0]?.sets[0]; const kinds = (s) => s.layers.map((L) => L.kind).join(',');
  const rustBack = back?.layers.find((L) => L.id === rust.id);
  ok(back && back.size === 1024 && kinds(back) === kinds(set) && kinds(set).includes('group') && rustBack?.mask.gens.length === 2 && rustBack.mask.gens[0].kind === 'dirt', 'a texture set with fills, a smart material, a masked material, paint and an adjustment loads back as it was', { before: kinds(set), after: back && kinds(back) });
  const weird = cleanDoc({ v: 1, jobs: [{ id: 'x', name: 5, sets: [{ id: 's', size: 999, layers: [{ kind: 'nonsense', opacity: 7, blend: 'nope', fill: { mat: 'unknown-stuff', values: { color: 'red' } } }] }], symmetry: { x: true } }] });
  const wl = weird.jobs[0]?.sets[0]?.layers[0];
  ok(weird.jobs.length === 1 && weird.jobs[0].sets[0].size === 2048 && wl && wl.opacity <= 1 && wl.blend === 'normal', 'damaged files are made safe: a bad size, opacity and blend mode fall back to sensible values', wl);
  ok(weird.jobs[0].symmetry?.axis === 'x', 'mirroring saved the old way ({x: true}) becomes the X axis');
  ok(findLayer(back.layers, back.layers[1].id)?.layer === back.layers[1] && cleanLayerDeep({ kind: 'group', children: [{ kind: 'paint' }] }).children.length === 1, 'layers are found by id, and groups keep their layers');
  ok(SAMPLES.length === 7, 'seven practice models');
}

/* ---------- 2. Describing a material in words ---------- */
{
  const names = (plan) => plan.layers.map((L) => L.name);
  const deep = (plan) => plan.layers.flatMap((L) => allLayers([L]));
  const p1 = planFromText('rusty red metal with peeling paint');
  const paint = deep(p1).find((L) => L.fill?.mat === 'painted');
  ok(p1.layers[0]?.kind === 'group' && paint?.fill.params.color === '#a8322a' && deep(p1).some((L) => L.fill?.mat === 'rust'), '"rusty red metal with peeling paint": worn painted metal, painted red, with rust', names(p1));
  const p2 = planFromText('shiny black plastic');
  ok(p2.layers.length === 1 && p2.layers[0].fill.mat === 'plastic' && p2.layers[0].fill.params.color === '#1b1b1c' && p2.layers[0].fill.params.rough < 0.3, '"shiny black plastic": black, glossy plastic', p2.layers[0]?.fill);
  const p3 = planFromText('add dust on top', { hasLayers: true });
  ok(p3.layers.length === 1 && p3.layers[0].fill.mat === 'dust' && p3.layers[0].mask.gens[0].kind === 'up', '"add dust on top" adds only dust, where it settles', p3.layers.map((L) => L.name));
  const p4 = planFromText('dark green painted steel, chipped and dirty');
  ok(deep(p4).find((L) => L.fill?.mat === 'painted')?.fill.params.color === '#24452a', '"dark green" is read before "green"');
  const p5 = planFromText('mossy stone');
  ok(deep(p5).some((L) => L.fill?.mat === 'moss') && deep(p5).some((L) => L.fill?.mat === 'stone'), '"mossy stone": stone with moss', names(p5));
  const p6 = planFromText('something nice');
  ok(!p6.layers.length && /couldn’t tell/.test(p6.summary), 'a description with no material in it adds nothing and says what words help');
  ok(planFromText('a #3a7bd5 fill').layers[0]?.fill?.values?.color === '#3a7bd5', 'a color code alone makes a plain fill of that color');
}

/* ---------- 3. The app ---------- */
if (args.includes('--no-ui')) skip('the app window (--no-ui)');
else {
  const req = createRequire(import.meta.url); let chromium = null;
  try { ({ chromium } = req('playwright')); } catch { try { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); } catch { /* none */ } }
  if (!chromium) skip('the app window (Playwright is not installed)');
  else await uiTests(chromium);
}

console.log(`\n${passed} passed, ${fails} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(fails ? 1 : 0);

async function uiTests(chromium) {
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-texture-shots-')) : null;
  if (shots) console.log(`     screenshots: ${shots}`);
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234|GPU stall/.test(m.text())) errors.push(m.text()); });
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`), timeout: 120000 }); };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const baked = (ms = 240000) => page.waitForFunction(() => { const A = window.__A?.(); return !!A?.session?.model && A.session.sets.length > 0 && A.session.sets.every((S) => S.baked >= 1); }, null, { timeout: ms, polling: 500 });
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + name }; }, [name, a]);
  try {
    // software graphics in the test browser: a small texture size keeps it quick
    await page.goto(srv.url + '#home'); await E(() => localStorage.setItem('enterprise.texture.size', '512'));
    await page.goto(srv.url + '#texture');
    await page.waitForSelector('.app-view[data-app="texture"].active .texs-card', { timeout: 30000 });
    await E(async () => { const { shell } = await import('/src/core/shell.js'); window.__inst = () => shell.instance('texture'); window.__A = () => window.__inst()?.textureApi; });
    const practice = await page.locator('.texs-card[title^="Practice on"]').count();
    ok(practice === 7, `the start screen offers ${practice} practice models`);
    await shot('01-start');

    // a practice model: open, bake, the default layers
    await page.click('.texs-card[title="Practice on a crate"]');
    await baked();
    const opened = await E(() => { const A = window.__A(); return { sets: A.session.sets.map((S) => S.set.size), layers: A.set().layers.map((L) => L.name) }; });
    ok(opened.sets.length >= 1 && opened.sets.every((s) => s === 512) && opened.layers.length >= 1, 'the crate opens and its helper maps bake', opened);
    await shot('02-crate');

    // the shelf: a smart material
    const before = await E(() => window.__A().set().layers.length);
    await page.locator('.tex-shelf .tex-item').first().click(); await wait(800);
    ok((await E(() => window.__A().set().layers.length)) === before + 1 && (await E(() => window.__A().layer()?.kind)) === 'group', 'clicking a smart material on the shelf adds it as a group');

    // the shelf's material balls on a 2x screen (most laptops): drawn whole and centered, not a zoomed corner
    const ball = await E(async () => {
      const { Thumbs } = await import('/src/apps/texture/tex-shelf.js'); const { materialLayer } = await import('/src/apps/texture/tex-library.js');
      const r = window.__A().view.renderer; const pr = r.getPixelRatio(); r.setPixelRatio(2);
      const t = new Thumbs(r); t.cache = { v: 0, pics: {} };
      try {
        await t.init(); const url = t.render([materialLayer('gold')]);
        const img = new Image(); img.src = url; await img.decode();
        const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
        const px = (u, v) => [...x.getImageData(u, v, 1, 1).data.slice(0, 3)];
        const bg = (p) => Math.abs(p[0] - 0x2a) + Math.abs(p[1] - 0x2e) + Math.abs(p[2] - 0x36) < 30;
        return { center: !bg(px(48, 48)), left: !bg(px(26, 48)), right: !bg(px(70, 48)), top: !bg(px(48, 26)), bottom: !bg(px(48, 70)), corner: bg(px(3, 3)) && bg(px(92, 92)) };
      } finally { r.setPixelRatio(pr); t.dispose(); }
    });
    ok(Object.values(ball).every(Boolean), 'material balls are drawn whole and centered on 2x screens', ball);

    // a brush stroke on the model, then undo and redo
    await page.keyboard.press('b'); await wait(150);
    const box = await page.locator('.tex-host canvas').first().boundingBox();
    const r3 = await E(() => window.__A().view.rects().r3);
    const sx = box.x + r3.x + r3.w * 0.4, sy = box.y + r3.y + r3.h * 0.5;
    await page.mouse.move(sx, sy); await page.mouse.down();
    for (let i = 1; i <= 20; i++) { await page.mouse.move(sx + i * r3.w * 0.012, sy + Math.sin(i / 3) * 20); await wait(16); }
    await page.mouse.up(); await wait(1500);
    const painted = await E(() => { const L = window.__A().layer(); return { kind: L?.kind, rev: L?.paint?.rev || 0 }; });
    ok(painted.kind === 'paint' && painted.rev >= 1, 'a stroke on the model adds a paint layer and paints it', painted);
    await page.keyboard.press('Control+z'); await wait(800);
    const undone = await E(() => window.__A().layer()?.paint?.rev ?? -1);
    await page.keyboard.press('Control+Shift+z'); await wait(800);
    const redone = await E(() => window.__A().layer()?.paint?.rev ?? -1);
    ok(undone === 0 && redone >= 1, 'the stroke undoes and redoes', { undone, redone });
    await shot('03-painted');

    // words and the assistant
    const said = await E(async () => { const m = await import('/src/apps/texture/tex-ai.js'); return m.describeMaterial(window.__A(), 'shiny red plastic'); });
    const top = await E(() => { const L = window.__A().set().layers.at(-1); return { mat: L.fill?.mat, color: L.fill?.params?.color }; });
    ok(/plastic/.test(said) && top.mat === 'plastic' && top.color === '#a8322a', 'AI ▸ Describe a material adds red plastic on top', { said, top });
    const names = await E(() => window.__inst().aiTools().map((t) => t.name));
    ok(['texture_read', 'texture_options', 'texture_describe', 'texture_add_layer', 'texture_change_layer', 'texture_add_mask_pattern', 'texture_remove_layer', 'texture_move_layer', 'texture_view'].every((n) => names.includes(n)), 'the assistant has tools to read and change the layers', names);
    const read = await tool('texture_read');
    ok(read.layers?.[0]?.material === 'plastic' && read.sets?.length >= 1, 'texture_read lists the layers, top first', read.layers?.map((l) => l.name));
    const ch = await tool('texture_change_layer', { layer: read.layers[0].id, settings: { color: '#2255cc' }, opacity: 0.9, name: 'Blue plastic' });
    const mk = await tool('texture_add_mask_pattern', { layer: 'Blue plastic', pattern: 'edges', settings: { amount: 0.5 }, invert: true });
    const after = await E(() => { const L = window.__A().set().layers.at(-1); return { name: L.name, color: L.fill.params.color, opacity: L.opacity, gens: L.mask?.gens.map((g) => g.kind), invert: L.mask?.invert }; });
    ok(ch.changed?.includes('color') && after.color === '#2255cc' && after.name === 'Blue plastic' && Math.abs(after.opacity - 0.9) < 1e-6, 'texture_change_layer renames and recolors a layer', { ch, after });
    ok(mk.added && after.gens?.[0] === 'edges' && after.invert === true, 'texture_add_mask_pattern masks it away from the edges', { mk, after });
    const add = await tool('texture_add_layer', { type: 'material', id: 'brass' });
    const mv = await tool('texture_move_layer', { layer: add.added?.id, to: 'bottom' });
    const rm = await tool('texture_remove_layer', { layer: add.added?.id });
    ok(add.added && mv.moved && rm.deleted && !(await E((id) => !!window.__A().set().layers.find((L) => L.id === id), add.added.id)), 'layers are added, moved and deleted by the assistant', { add, mv, rm });
    // the covering plastic (opacity 0.9, hidden at the edges) colors the middle of the map blue
    await E(() => { const A = window.__A(); A.edit('test', () => { const L = A.set().layers.at(-1); L.mask = null; L.opacity = 1; }, { merge: false, render: true }); });
    await wait(2500);

    // exports
    const ex = await E(async () => {
      const A = window.__A(); const X = await import('/src/apps/texture/tex-export.js'); const P = await import('/src/core/png.js');
      const ctx = { job: A.job, session: A.session, project: A.project };
      const out = {};
      for (const preset of ['color', 'packed', 'separate', 'smooth']) {
        const files = await X.buildFiles(ctx, { preset, normal: 'auto', flip: 'auto', scale: preset === 'smooth' ? 0.5 : 1, sets: 'current' });
        out[preset] = [];
        for (const f of files) {
          const d = await P.decodePNG(f.blob); const n = d.width * d.height; let r = 0, g = 0, b = 0;
          for (let i = 0; i < n; i++) { const o = i * d.channels; r += d.data[o]; g += d.data[o + (d.channels > 2 ? 1 : 0)]; b += d.data[o + (d.channels > 2 ? 2 : 0)]; }
          out[preset].push({ file: f.name, w: d.width, ch: d.channels, bits: d.bitDepth, mean: [r / n, g / n, b / n].map((v) => Math.round(d.bitDepth === 16 ? v / 257 : v)) });
        }
      }
      return out;
    });
    const f = (p, n) => ex[p]?.find((x) => x.file.endsWith('_' + n + '.png'));
    ok(f('color', 'color')?.w === 512 && f('color', 'color').mean[2] > f('color', 'color').mean[0] + 60, 'Color only: a 512 color map, blue from the plastic on top', ex.color);
    ok(f('packed', 'orm')?.ch === 3 && f('packed', 'normal')?.mean[2] > 200 && f('packed', 'color'), 'Packed for game engines: color, ORM and a normal map that faces out', ex.packed);
    ok(f('separate', 'height')?.bits === 16 && f('separate', 'height').ch === 1 && ['roughness', 'metal', 'ao', 'normal'].every((n) => f('separate', n)), 'Separate PBR maps: one file each, with a 16-bit height map', ex.separate);
    ok(f('smooth', 'metal_smoothness')?.ch === 4 && f('smooth', 'metal_smoothness').w === 256, 'Metal and smoothness in alpha, at half size', ex.smooth);
    const glb = await E(async () => {
      const A = window.__A(); const X = await import('/src/apps/texture/tex-export.js');
      const blob = await X.glbBlob({ job: A.job, session: A.session, project: A.project }); const { GLTFLoader } = await import('three/addons');
      const g = await new GLTFLoader().parseAsync(await blob.arrayBuffer(), ''); const mats = [];
      g.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) mats.push({ map: !!m.map, normal: !!m.normalMap, orm: !!m.roughnessMap && m.roughnessMap === m.metalnessMap, ao: !!m.aoMap }); });
      return { bytes: blob.size, mats };
    });
    ok(glb.mats.length >= 1 && glb.mats.every((m) => m.map && m.normal && m.orm && m.ao), `the .glb loads back with its color, normal and packed maps on every material (${(glb.bytes / 1e6).toFixed(1)} MB)`, glb);

    // a picture made seamless: its left and right edges meet
    const seam = await E(async () => {
      const { makeSeamless } = await import('/src/apps/texture/tex-ai.js');
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      const grd = g.createLinearGradient(0, 0, 128, 0); grd.addColorStop(0, '#000'); grd.addColorStop(1, '#fff'); g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
      const edge = () => { const d = g.getImageData(0, 0, 128, 128).data; let s = 0; for (let y = 0; y < 128; y++) s += Math.abs(d[(y * 128) * 4] - d[(y * 128 + 127) * 4]); return s / 128; };
      const was = edge(); makeSeamless(c); return { was, now: edge() };
    });
    ok(seam.was > 200 && seam.now < 8, `a picture made seamless repeats without a seam (edge difference ${seam.was.toFixed(0)} → ${seam.now.toFixed(1)})`, seam);
    await shot('04-exported');

    // Enterprise 3D sends a model to Texture
    await page.goto(srv.url + '#3d'); await wait(2500);
    const sent = await E(async () => {
      const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('3d'); if (!inst) return { error: 'no 3D app' };
      const add = inst.aiTools().find((t) => t.name === 'add_object'); const made = add ? await add.run({ kind: 'box', name: 'Test box' }) : null;
      if (!made || made.error) return { error: 'could not add a box', made };
      const target = inst.sendTargets().find((t) => t.app === 'texture'); if (!target) return { error: 'no Send to Texture' };
      await target.run(); return { ok: true };
    });
    ok(sent.ok, 'Enterprise 3D offers Send to ▸ Texture', sent);
    if (sent.ok) {
      await page.waitForFunction(() => window.__A?.()?.job?.model?.from === 'asset' && !!window.__A().session?.model, null, { timeout: 120000, polling: 500 }).catch(() => { });
      await baked();
      const job = await E(() => { const A = window.__A(); const lay = A.session.model.sets[0].layout; return { name: A.job?.name, from: A.job?.model?.from, sets: A.session.sets.length, relaid: A.session.autoLaidOut?.length || 0, problem: lay?.problem || null, depth: lay?.depth }; });
      ok(job.from === 'asset' && job.sets >= 1, 'the box from 3D opens in Texture, ready to paint', job);
      ok(job.relaid >= 1 && !job.problem, 'its box layout (every face on the same square) is replaced by one where each face has its own place', job);
      await shot('05-from-3d');
    }
    ok(!errors.length, 'no errors in the app', errors.slice(0, 5));
  } catch (err) { ok(false, 'the app tests ran to the end', err.stack || err.message); await shot('99-failed').catch(() => { }); }
  await browser.close(); srv.close?.();
}
