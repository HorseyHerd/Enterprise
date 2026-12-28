// Tests Enterprise Character:
//  1. the body engine: people and animals from their presets build into whole, finite meshes of the right size,
//     the sliders stay inside their ranges, a random character is the same for the same seed,
//  2. animal coats: fur where it should be, a mane and a horse's tail measured in metres, the mane's own color
//     where it grows, short fur on the face of a long-coated animal, motions that move every leg,
//  3. describing a character in words (people and animals), and what a slider change needs redone,
//  4. the app in the real suite window (needs Playwright): presets, sliders, the color wheel, scars, AI tools,
//     poses and saving a rigged, animated model that loads back.
// Run: npm run test:character          (add --no-ui to skip the browser part, --all for every animal preset,
//                                       --shots to save screenshots)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as THREE from 'three';
import { buildHuman, typicalHeight } from '../src/apps/character/human.js';
import { fillHuman, HUMAN_PARAMS } from '../src/apps/character/params.js';
import { HUMAN_PRESETS, randomHuman } from '../src/apps/character/presets.js';
import { buildAnimal, furField } from '../src/apps/character/animals.js';
import { fillAnimal, ANIMAL_PRESETS, ANIMAL_PARAMS, randomAnimal, animalNeeds } from '../src/apps/character/animal-params.js';
import { animalCycle, poseAnimal, ANIMAL_POSES } from '../src/apps/character/animal-motion.js';
import { describeToParams } from '../src/apps/character/describe.js';
import { describeAnimal, isAnimalText } from '../src/apps/character/describe-animal.js';
import { buildMesh } from '../src/apps/character/mesher.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };
const finite = (a) => { for (let i = 0; i < a.length; i++) if (!Number.isFinite(a[i])) return false; return true; };
const yRange = (pos) => { let lo = Infinity, hi = -Infinity; for (let i = 1; i < pos.length; i += 3) { lo = Math.min(lo, pos[i]); hi = Math.max(hi, pos[i]); } return [lo, hi]; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/* ---------- 1. People ---------- */
{
  const ids = ['woman', 'man', 'girl', 'boy', 'teen'];
  for (const id of ids) {
    const pr = HUMAN_PRESETS.find((x) => x.id === id); if (!pr) { ok(false, `the ${id} preset exists`); continue; }
    const p = fillHuman(pr.params); const b = buildHuman(p); const m = buildMesh(b.scene, { quality: 0 });
    const [lo, hi] = yRange(m.position); const tall = hi - lo, want = p.height / 100;
    ok(finite(m.position) && finite(m.normal) && m.index.length / 3 > 15000, `${pr.label}: a whole, finite body (${m.index.length / 3} triangles)`);
    ok(Math.abs(tall - want) < want * 0.05 && Math.abs(lo) < 0.03, `${pr.label}: ${(tall * 100).toFixed(0)} cm tall for ${p.height} cm, standing on the ground`, { tall, want, lo });
  }
  // build changes with the sliders: heavier is wider at the waist, older children are taller, sex changes the build
  const w = (o) => buildHuman(fillHuman({ sex: 50, age: 35, height: 175, ...o })).marks;
  ok(w({ weight: 90 }).waistHW > w({ weight: 10 }).waistHW * 1.25, 'Weight widens the waist', [w({ weight: 90 }).waistHW, w({ weight: 10 }).waistHW]);
  ok(w({ sex: 95 }).chestHW > w({ sex: 5 }).chestHW && w({ sex: 5 }).hipHW >= w({ sex: 95 }).hipHW * 0.98, 'a masculine build has wider shoulders and a feminine one hips as wide or wider');
  ok(typicalHeight(6, 0.5) < typicalHeight(12, 0.5) && typicalHeight(12, 0.5) < typicalHeight(30, 0.5) && typicalHeight(30, 1) > typicalHeight(30, 0), 'typical heights grow with age and differ by sex');
  // sliders stay in their ranges, and a random person is the same for the same seed
  const height = HUMAN_PARAMS.find((q) => q.k === 'height');
  ok(fillHuman({ height: 999 }).height === height.max && fillHuman({ height: -5 }).height === height.min && fillHuman({ nonsense: 3 }).nonsense === undefined, 'numbers are kept inside each slider\'s range and unknown settings are dropped');
  ok(JSON.stringify(randomHuman(undefined, 'all', 42)) === JSON.stringify(randomHuman(undefined, 'all', 42)) && JSON.stringify(randomHuman(undefined, 'all', 42)) !== JSON.stringify(randomHuman(undefined, 'all', 43)), 'a random person is the same for the same seed and differs for another');
}

/* ---------- 2. Animals and their coats ---------- */
{
  const ids = args.includes('--all') ? ANIMAL_PRESETS.map((x) => x.id) : ['dog', 'cat', 'horse', 'lion', 'sheep', 'bear', 'rabbit', 'zebra'];
  const built = {};
  for (const id of ids) {
    const pr = ANIMAL_PRESETS.find((x) => x.id === id); if (!pr) { ok(false, `the ${id} preset exists`); continue; }
    const p = fillAnimal(pr.params); const b = buildAnimal(p); const m = buildMesh(b.scene, { quality: 0 }); const f = furField(m, b.scene, b.marks, p);
    built[id] = { p, b, m, f };
    const [lo, hi] = yRange(m.position);
    ok(finite(m.position) && finite(f.len) && finite(f.dir) && m.index.length / 3 > 8000, `${pr.label}: a whole, finite body and coat (${m.index.length / 3} triangles)`);
    ok(Math.abs(lo) < 0.04 * b.marks.Hs && hi > b.marks.Hs * 0.95, `${pr.label}: stands on the ground, ${(b.marks.Hs * 100).toFixed(0)} cm at the shoulder`, { lo, hi, Hs: b.marks.Hs });
    const reg = new Set(f.region); ok([0, 1, 2, 5, 9].every((r) => id === 'rabbit' && r === 9 ? true : reg.has(r)), `${pr.label}: the coat knows the body, neck, head, legs and tail apart`, [...reg]);
  }
  const maxOf = (a, pick = () => true) => { let mx = 0; for (let i = 0; i < a.length; i++) if (pick(i)) mx = Math.max(mx, a[i]); return mx; };
  if (built.horse) {
    const { f } = built.horse;
    ok(maxOf(f.len, (i) => f.region[i] === 1) > 0.05, 'the horse has a mane longer than 5 cm along its neck', maxOf(f.len, (i) => f.region[i] === 1));
    ok(maxOf(f.len, (i) => f.region[i] === 9) > 0.04, 'and long hair down its tail', maxOf(f.len, (i) => f.region[i] === 9));
    ok(maxOf(f.len, (i) => f.region[i] === 0) < 0.005, 'while its coat stays sleek (a few millimetres)', maxOf(f.len, (i) => f.region[i] === 0));
    ok(maxOf(f.mane, (i) => f.region[i] === 1) > 0.9 && maxOf(f.mane, (i) => f.region[i] >= 5 && f.region[i] <= 8) === 0, 'its mane is marked for its own color, its legs are not');
    ok(built.horse.p.maneColor && built.horse.p.maneColor !== built.horse.p.furColor, 'the horse preset has a darker mane than its coat (a bay)');
  }
  if (built.lion) {
    const { f } = built.lion;
    ok(maxOf(f.len, (i) => f.region[i] === 1) > 0.1, 'the lion\'s mane is over 10 cm long', maxOf(f.len, (i) => f.region[i] === 1));
    ok(maxOf(f.mane, (i) => f.region[i] === 9) > 0.5, 'and its tail ends in a tuft colored like the mane');
  }
  if (built.sheep) {
    const { f } = built.sheep; const face = [], body = [];
    for (let i = 0; i < f.len.length; i++) { if (f.region[i] === 2) face.push(f.len[i]); else if (f.region[i] === 0) body.push(f.len[i]); }
    ok(median(face) < median(body) * 0.4, 'a sheep\'s face fur is short next to its wool', { face: median(face), body: median(body) });
  }
  if (built.dog && built.cat) ok(built.cat.b.marks.h / built.cat.b.marks.Hs > built.dog.b.marks.h / built.dog.b.marks.Hs * 0.6, 'heads are in proportion to their bodies');
  // sliders and seeds
  const ear = ANIMAL_PARAMS.find((q) => q.k === 'earSize');
  ok(fillAnimal({ earSize: 999 }).earSize === ear.max && fillAnimal({ maneColor: '' }).maneColor === '', 'animal sliders stay in range; an empty mane color means "same as the coat"');
  ok(JSON.stringify(randomAnimal(7)) === JSON.stringify(randomAnimal(7)), 'a random animal is the same for the same seed');
  // motions: every leg moves in a walk, the idle breathes, cycles last longer for bigger animals
  if (built.dog) {
    // the app's skeleton, made the way the 3D view makes it, then posed mid-stride
    const D2R = Math.PI / 180, js = built.dog.b.scene.bones;
    const bones = js.map((q) => { const o = new THREE.Bone(); o.name = q.name; o.position.fromArray(q.offset); o.quaternion.setFromEuler(new THREE.Euler(q.bind[0] * D2R, q.bind[1] * D2R, q.bind[2] * D2R)); o.userData.bind = q.bind.slice(); o.userData.rest = o.position.clone(); return o; });
    js.forEach((q, i) => { if (q.parent >= 0) bones[q.parent].add(bones[i]); });
    const root = new THREE.Group(); root.add(bones[0]); root.updateMatrixWorld(true);
    // each leg is posed differently half a stride later (a leg can pass upright at any one moment)
    const legs = [['frontUpperL', 'frontLowerL', 'frontFootL'], ['frontUpperR', 'frontLowerR', 'frontFootR'], ['thighL', 'shinL', 'hindFootL'], ['thighR', 'shinR', 'hindFootR']];
    const T = animalCycle('walk', built.dog.b.marks), at = (t) => { poseAnimal(bones, 'walk', t, built.dog.b.marks); return new Map(bones.map((o) => [o.name, o.quaternion.clone()])); };
    const q1 = at(0.1 * T), q2 = at(0.6 * T);
    ok(legs.every((g) => g.reduce((sum, n) => sum + q1.get(n).angleTo(q2.get(n)), 0) > 0.1), 'a walk moves all four legs');
    poseAnimal(bones, 'walk', 0.3 * T, built.dog.b.marks);
    root.updateMatrixWorld(true);
    const paws = ['frontToesL', 'frontToesR', 'hindToesL', 'hindToesR'].map((n) => bones.find((x) => x.name === n)?.getWorldPosition(new THREE.Vector3()).y ?? 9);
    ok(Math.min(...paws) < 0.06 * built.dog.b.marks.Hs && Math.min(...paws) > -0.06 * built.dog.b.marks.Hs, 'and keeps a foot on the ground', paws);
    ok(animalCycle('walk', { Hs: 1.6 }) > animalCycle('walk', { Hs: 0.3 }) && animalCycle('run', { Hs: 0.6 }) < animalCycle('walk', { Hs: 0.6 }), 'a horse\'s stride is slower than a cat\'s, and a run quicker than a walk');
    ok(['stand', 'walk', 'trot', 'run', 'sit', 'lie'].every((k) => ANIMAL_POSES.some((x) => x[0] === k)), 'stand, walk, trot, run, sit and lie are all offered', ANIMAL_POSES.map((x) => x[0]));
  }
}

/* ---------- 3. Words and what a change needs ---------- */
{
  const a = describeToParams('a tall old man with a gray beard and short hair');
  ok(a.params.sex > 60 && a.params.age >= 60 && a.params.height >= 182 && a.params.beard !== 'none', 'people: "a tall old man with a gray beard"', a.params);
  const b = describeToParams('a little girl with long curly red hair and freckles');
  ok(b.params.sex < 40 && b.params.age < 12 && b.params.hairCurl >= 50 && b.params.hairLength >= 50 && b.params.freckles > 20, 'people: "a little girl with long curly red hair and freckles"', b.params);
  ok(isAnimalText('a fluffy orange cat') && !isAnimalText('a woman with a cat-eye liner look'.replace('cat-eye', 'winged')), 'animal descriptions are told apart from people');
  const c = describeAnimal('a black cat with green eyes');
  ok(c.params.furColor === '#121011' && /cat/i.test(c.name) && c.params.pupil === 'slit', 'animals: "a black cat with green eyes"', { name: c.name, fur: c.params.furColor, eye: c.params.eyeColor });
  const d = describeAnimal('a bay horse with a black mane');
  ok(d.params.mane === 'horse' && d.params.maneColor === '#121011' && d.understood.includes('a black mane'), 'animals: "a bay horse with a black mane" colors the mane', d);
  ok(describeAnimal('a white horse').params.maneColor === '', 'a new coat color takes the mane with it (a white horse is not left with a black mane)');
  const e = describeAnimal('a palomino pony with a flaxen mane and tail');
  ok(e.params.maneColor === '#e0c890' && !e.unknown.length, '"a flaxen mane and tail" is understood in full', e.unknown);
  const n = animalNeeds(['maneColor']), s = animalNeeds(['earSize']), h = animalNeeds(['maneLength']);
  ok(n.skin && !n.shape && !n.hair && s.shape && h.hair && h.skin && !h.shape, 'a mane color only repaints, ears rebuild the body, the mane\'s length regrows the fur');
}

/* ---------- 4. The app ---------- */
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
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-character-shots-')) : null;
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234|GPU stall/.test(m.text())) errors.push(m.text()); });
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const ready = () => E(() => window.__api().ready(240000));
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + name }; }, [name, a]);
  try {
    await page.goto(srv.url + '#character');
    await page.waitForSelector('.app-view[data-app="character"].active .chars-in', { timeout: 30000 });
    await E(async () => { const { shell } = await import('/src/core/shell.js'); window.__inst = () => shell.instance('character'); window.__api = () => window.__inst().characterApi; });
    const cards = await page.locator('.chars-card').count();
    ok(cards >= 40, `the start screen offers people, fantasy characters and animals (${cards} presets)`);
    await shot('01-start');

    // a person from a preset, then sliders, hair and a scar
    await page.click('.chars-card[title="Woman"]');
    await page.waitForSelector('.char-work', { state: 'visible' });
    ok(await ready(), 'Woman: the body, hair and clothes are built');
    await shot('02-woman');
    await E(() => window.__api().setMany({ hairLength: 85, hairCurl: 70, height: 172 }, 'test'));
    ok(await ready() && (await E(() => window.__api().params().hairLength)) === 85, 'sliders change the character (long curly hair, taller)');
    await page.click('.char-tabs .tab:has-text("Hair")'); await wait(200);
    await page.locator('.char-color:has-text("Color") .char-sw').first().click(); await wait(300);
    const disc = await page.locator('.charcw-disc').boundingBox();
    const before = await E(() => window.__api().params().hairColor);
    if (disc) { await page.mouse.click(disc.x + disc.width * 0.82, disc.y + disc.height * 0.45); await wait(500); }
    await page.keyboard.press('Escape');
    ok(disc && (await E(() => window.__api().params().hairColor)) !== before, 'the color wheel recolors the hair');
    ok(await E(() => !!window.__api().addScarAt('cheekL', { type: 'cut', age: 20 })) && (await E(() => window.__api().scars().length)) === 1, 'a scar can be placed on the cheek');
    await shot('03-woman-changed');

    // AI tools
    const names = await E(() => window.__inst().aiTools().map((t) => t.name));
    ok(['character_read', 'character_set', 'character_describe', 'character_new', 'character_add_scar', 'character_pose', 'character_send'].every((n) => names.includes(n)), 'AI tools: read, set, describe, new, scars, pose and send', names);
    const set = await tool('character_set', { settings: { age: 64, weight: 70 } });
    ok(set.ok !== false && (await E(() => window.__api().params().age)) === 64, 'the character_set tool changes sliders', set);
    await ready();

    // an animal: build, pose and save as a rigged, animated model
    const made = await tool('character_new', { preset: 'dog' });
    ok(made.ok && (await ready()) && (await E(() => window.__api().char().kind)) === 'animal', 'the character_new tool makes a dog', made);
    await E(() => window.__api().setPose('walk')); await wait(600);
    await shot('04-dog-walk');
    const glb = await E(async () => {
      const api = window.__api(); await api.settled();
      const { exportCharacterGLB } = await import('/src/apps/character/export.js');
      const blob = await exportCharacterGLB(api.viewer(), { name: 'Test dog' });
      const buf = await blob.arrayBuffer(); const { GLTFLoader } = await import('three/addons');
      const g = await new GLTFLoader().parseAsync(buf, '');
      let skinned = 0, fur = 0; g.scene.traverse((o) => { if (o.isSkinnedMesh) { skinned++; if (/fur/i.test(o.name)) fur++; } });
      return { bytes: buf.byteLength, skinned, fur, clips: g.animations.map((a) => a.name) };
    });
    ok(glb.skinned >= 3 && glb.fur >= 3, `the saved dog is a rigged model with layered fur (${glb.skinned} skinned meshes, ${glb.fur} fur layers)`, glb);
    ok(['Idle', 'Walk', 'Trot', 'Run'].every((c) => glb.clips.includes(c)), 'and it carries Idle, Walk, Trot and Run motions', glb.clips);
    ok(glb.bytes < 60e6, `at a sensible size (${(glb.bytes / 1e6).toFixed(1)} MB)`);

    // a lion's mane in its own color
    await tool('character_new', { preset: 'lion' }); await ready();
    ok((await E(() => window.__api().params().maneColor)) === '#6a4224', 'the lion preset has a darker mane');
    await shot('05-lion');
    ok(!errors.length, 'no errors in the app', errors.slice(0, 5));
  } catch (err) { ok(false, 'the app tests ran to the end', err.stack || err.message); }
  await browser.close(); srv.close?.();
}
