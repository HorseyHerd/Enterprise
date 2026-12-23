// Tests Enterprise Floor Plan:
//  1. the plan engine: walls, rooms, doors and windows (geometry), lengths and units, the furniture catalogue,
//     templates, the offline planner and furnisher, the plan checker and reading an AI model's answer,
//  2. the app in the real suite window (needs Playwright): templates, drawing rooms and walls by typing sizes,
//     doors, furniture suggestions, the checker, floors, 3D, export, AI tools, tracing, saving and reopening.
// Run: npm run test:floorplan            (add --no-ui to skip the browser part, --shots to save screenshots)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as G from '../src/apps/floorplan/geom.js';
import * as M from '../src/apps/floorplan/model.js';
import * as U from '../src/apps/floorplan/units.js';
import * as C from '../src/apps/floorplan/catalog.js';
import * as AI from '../src/apps/floorplan/fp-ai.js';
import { TEMPLATES, buildTemplate } from '../src/apps/floorplan/templates.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };
const near = (a, b, e = 0.5) => Math.abs(a - b) <= e;

/* ---------- 1. Walls, rooms, doors and windows ---------- */
{
  let n = 0; const mk = () => 'w' + (++n);
  const wallArea = (lv) => { const J = G.wallJoints(lv.walls); return lv.walls.reduce((s, w) => s + Math.abs(G.polyArea(G.wallPoly(w, J))), 0); };
  const L = { walls: [], openings: [], rooms: [], items: [] };
  G.addLoop(L, [[0, 0], [400, 0], [400, 300], [0, 300]], { t: 20 }, { mkId: mk });
  let R = G.findRooms(L.walls);
  ok(L.walls.length === 4 && R.length === 1 && near(R[0].area, 380 * 280, 1), 'a drawn room makes 4 walls and one room with the floor inside them', { walls: L.walls.length, areas: R.map((r) => r.area) });
  ok(near(wallArea(L), 420 * 320 - 380 * 280, 1), 'corners are mitred: the walls cover their frame with no gaps or overlaps', wallArea(L));
  G.addLoop(L, [[400, 0], [700, 0], [700, 300], [400, 300]], { t: 20 }, { mkId: mk });
  R = G.findRooms(L.walls);
  ok(L.walls.length === 7 && R.length === 2, 'a room drawn next to it shares the wall between them', L.walls.length);
  ok(near(wallArea(L), 720 * 320 - 380 * 280 - 280 * 280, 1), 'T-joins cover their frame exactly too', wallArea(L));
  const top = L.walls.find((w) => w.a[1] === 0 && w.b[1] === 0 && Math.max(w.a[0], w.b[0]) === 400);
  const dir = G.wallDir(top); const atOf = (x) => (dir[0] > 0 ? x - top.a[0] : top.a[0] - x);
  L.openings.push({ id: 'd1', wall: top.id, at: atOf(100), w: 80, kind: 'door' }, { id: 'n1', wall: top.id, at: atOf(300), w: 100, kind: 'window' });
  const pos = (o) => { const w = L.walls.find((x) => x.id === o.wall); return G.wallAt(w, o.at); };
  G.addWall(L, [200, 0], [200, 300], { t: 10 }, { mkId: mk });
  ok(G.findRooms(L.walls).length === 3, 'a wall across a room splits it in two');
  ok(near(pos(L.openings[0])[0], 100, 0.01) && near(pos(L.openings[1])[0], 300, 0.01), 'a door and a window stay put when their wall is split', L.openings.map(pos));
  G.removeWall(L, L.walls.find((w) => w.t === 10)); G.normalize(L, { mkId: mk });
  ok(L.walls.length === 7 && G.findRooms(L.walls).length === 2 && near(pos(L.openings[0])[0], 100, 0.01), 'removing it joins the wall again, openings in place', L.walls.length);
  G.moveWall(L, L.walls.find((w) => w.a[0] === 400 && w.b[0] === 400), 50, 0); G.normalize(L, { mkId: mk });
  const areas = G.findRooms(L.walls).map((r) => Math.round(r.area)).sort((a, b) => a - b);
  ok(areas[0] === 230 * 280 && areas[1] === 430 * 280 && near(pos(L.openings[0])[0], 100, 0.01), 'moving the shared wall resizes both rooms; the door stays', areas);
  const L2 = { walls: [], openings: [] };
  G.addLoop(L2, [[0, 0], [500, 0], [500, 500], [0, 500]], { t: 10 }, { mkId: mk });
  G.addWall(L2, [250, -100], [250, 600], { t: 10 }, { mkId: mk }); G.addWall(L2, [-100, 250], [600, 250], { t: 10 }, { mkId: mk });
  ok(G.findRooms(L2.walls).length === 4, 'crossing walls make four rooms (stubs outside are ignored)');
  const L3 = { walls: [], openings: [] };
  G.addLoop(L3, [[0, 0], [600, 0], [600, 600], [0, 600]], { t: 10 }, { mkId: mk }); G.addLoop(L3, [[250, 250], [350, 250], [350, 350], [250, 350]], { t: 10 }, { mkId: mk });
  R = G.findRooms(L3.walls).sort((a, b) => b.area - a.area);
  ok(R.length === 2 && R[0].holes.length === 1 && near(R[0].area, 590 * 590 - 110 * 110, 1), 'a closed box of walls inside a room is taken out of its floor', R.map((r) => [r.area, r.holes.length]));
  const before = L3.walls.length; G.addWall(L3, [100, 0], [500, 0], { t: 10 }, { mkId: mk });
  ok(L3.walls.length === before, 'drawing a wall over an existing one adds nothing');
  const L4 = { walls: [], openings: [] };
  G.addLoop(L4, [[0, 0], [400, 0], [400, 300], [100, 300], [0, 200]], { t: 20 }, { mkId: mk });
  const J4 = G.wallJoints(L4.walls);
  ok(G.findRooms(L4.walls)[0]?.inner.length === 5 && L4.walls.every((w) => G.wallPoly(w, J4).every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]))), 'a room with a cut corner has a five-sided floor and finite wall outlines');
  ok(G.snapPoint([452, 3], { walls: L.walls, step: 10, tol: 12 }).kind === 'corner', 'snapping: to a nearby corner');
  ok(G.snapPoint([200, 6], { walls: L.walls, step: 10, tol: 12 }).p[1] === 0, 'snapping: onto a wall');
  const s3 = G.snapPoint([1003, 456], { walls: L.walls, step: 10, tol: 12 }); ok(s3.p[0] === 1000 && s3.p[1] === 460, 'snapping: to the grid when nothing is near', s3);
}

/* ---------- 2. Lengths and units ---------- */
{
  ok(U.fmtLen(260, 'metric', { precise: true }) === '2.60 m' && U.fmtLen(260.5, 'metric', { precise: true }) === '2.605 m' && U.fmtLen(85, 'metric') === '85 cm', 'metric lengths: 2.60 m, 2.605 m, 85 cm', [U.fmtLen(260, 'metric', { precise: true }), U.fmtLen(260.5, 'metric', { precise: true })]);
  ok(U.fmtLen(U.CM_PER_FT * 8 + U.CM_PER_IN * 6, 'imperial') === '8′ 6″' && U.fmtLen(U.CM_PER_IN * 7.5, 'imperial', { precise: true }) === '7½″', 'imperial lengths: 8′ 6″ and 7½″');
  ok(U.fmtArea(12.34e4, 'metric') === '12.3 m²' && U.fmtArea(U.CM_PER_FT ** 2 * 133, 'imperial') === '133 sq ft', 'areas in m² and sq ft');
  ok(near(U.parseLen('12\' 6"', 'imperial'), 381) && near(U.parseLen('6 1/2 in', 'imperial'), 16.51, 0.01) && near(U.parseLen('4ft', 'metric'), 121.92, 0.01), 'reads 12\' 6", 6 1/2 in and 4ft');
  ok(U.parseLen('3.5', 'metric', { plain: 'm' }) === 350 && U.parseLen('350', 'metric', { plain: 'cm' }) === 350 && U.parseLen('2 m 40', 'metric') === 240 && U.parseLen('abc', 'metric') === null, 'reads 3.5 (metres), 350 (cm), 2 m 40; nonsense is nothing');
  ok(U.defaultUnits('en-US') === 'imperial' && U.defaultUnits('en-GB') === 'metric' && U.defaultUnits('de-DE') === 'metric', 'feet and inches for the US, metres elsewhere');
}

/* ---------- 3. Furniture catalogue ---------- */
{
  const ids = Object.keys(C.ITEMS); const bad = { group: [], fields: [], plan: [], model: [], numbers: new Set(), mats: [] };
  const chk = (name, a) => { for (const x of a) if (typeof x === 'number' && !Number.isFinite(x)) bad.numbers.add(name); };
  const obj = (kind, a) => { chk(kind, a); return { kind, args: a }; };
  const kit = { box: (...a) => obj('box', a), rbox: (...a) => obj('rbox', a), cyl: (...a) => obj('cyl', a), sphere: (...a) => obj('sphere', a), light: (...a) => obj('light', a), lift: (m, dy) => (chk('lift', [dy]), m), shift: (m, dx, dz) => (chk('shift', [dx, dz]), m), place: (m, x, z, r, o = {}) => (chk('place', [x, z, r, o.tilt ?? 0, o.y ?? 0, o.z ?? 0]), m), scaleZ: (m, s) => (chk('scaleZ', [s]), m) };
  const MATS = new Set(['main', 'main2', 'wood', 'darkwood', 'metal', 'chrome', 'black', 'white', 'offwhite', 'stone', 'glass', 'mirror', 'screen', 'ceramic', 'water', 'rubber', 'bark', 'pot', 'lampshade', 'canvas']);
  for (const id of ids) {
    const d = C.ITEMS[id];
    if (!C.CATS.some((c) => c.id === d.cat)) bad.group.push(id);
    if (!(d.name && d.keywords && d.w > 0 && d.d > 0 && d.h > 0 && /^#[0-9a-f]{6}$/i.test(d.color))) bad.fields.push(id);
    for (const [w, dd, h] of [[d.w, d.d, d.h], [d.w * 1.7, d.d * 0.6, d.h * 1.2], [d.w * 0.4, d.d * 1.5, d.h * 0.5]]) {
      const svg = d.plan(w, dd); if (typeof svg !== 'string' || svg.length < 20 || /NaN|undefined|Infinity/.test(svg) || (svg.match(/<g\b/g) || []).length !== (svg.match(/<\/g>/g) || []).length) bad.plan.push(id);
      const parts = d.model(kit, w, dd, h); if (!Array.isArray(parts) || !parts.length || !parts.every((p) => p?.kind)) { bad.model.push(id); continue; }
      const mats = parts.filter((p) => p.kind !== 'light').map((p) => (p.kind === 'rbox' ? p.args[7] : p.kind === 'cyl' ? p.args[5] : p.kind === 'sphere' ? p.args[4] : p.args[6]));
      if (!mats.every((m) => MATS.has(m) || /^#[0-9a-f]{6}$/i.test(m))) bad.mats.push(id);
    }
  }
  ok(ids.length >= 70, `the catalogue has ${ids.length} pieces of furniture and fixtures`);
  ok(!bad.group.length && !bad.fields.length, 'every piece has a group, a name, search words, a size and a colour', { group: bad.group, fields: bad.fields });
  ok(!bad.plan.length, 'every piece draws from above at any size (no NaN, balanced tags)', [...new Set(bad.plan)]);
  ok(!bad.model.length && !bad.numbers.size && !bad.mats.length, 'every piece builds a 3D model at any size, with finite numbers and known materials', { model: bad.model, numbers: [...bad.numbers], mats: [...new Set(bad.mats)] });
  ok(C.searchItems('couch')[0]?.id === 'sofa' && C.searchItems('queen bed')[0]?.id === 'bed-double' && C.searchItems('zzz').length === 0, 'search: "couch" finds the sofa, "queen bed" the double bed, nonsense nothing');
  const it = C.newItem('bed-double', 100, 200, 'imperial'); ok(near(it.w, 152.4, 0.1) && near(it.d, 203.2, 0.1), 'plans in feet get a 60 × 80 in queen bed', it);
}

/* ---------- 4. The plan model ---------- */
{
  const p = M.newPlan('Test', { units: 'metric' }); ok(p.levels.length === 1 && p.wallT === 12, 'a new plan has one floor and 12 cm inside walls');
  const lv = M.levelOf(p); let n = 0; const mk = () => 'w' + ++n;
  G.addLoop(lv, [[0, 0], [500, 0], [500, 400], [0, 400]], { t: 25 }, { mkId: mk }); G.addWall(lv, [300, 0], [300, 400], { t: 12 }, { mkId: mk });
  let shapes = M.syncRooms(lv); ok(lv.rooms.length === 2 && shapes.size === 2, 'two rooms get records');
  lv.rooms.find((r) => r.at[0] < 300).name = 'Kitchen'; lv.rooms.find((r) => r.at[0] > 300).name = 'Bedroom';
  G.moveWall(lv, lv.walls.find((w) => w.t === 12), 40, 0); G.normalize(lv, { mkId: mk }); shapes = M.syncRooms(lv);
  ok(lv.rooms.some((r) => r.name === 'Kitchen' && r.at[0] < 340) && lv.rooms.some((r) => r.name === 'Bedroom'), 'room names stay with their rooms when the wall between them moves', lv.rooms);
  G.removeWall(lv, lv.walls.find((w) => w.t === 12)); G.normalize(lv, { mkId: mk }); shapes = M.syncRooms(lv);
  ok(lv.rooms.length === 1 && lv.rooms[0].name, 'joining two rooms keeps one of the names');
  lv.items.push(C.newItem('bathtub', 100, 100), C.newItem('toilet', 200, 100));
  ok(M.guessRoomName(lv, shapes.get(lv.rooms[0].id), C.ITEMS) === 'Bathroom', 'a room with a bath is guessed to be a bathroom');
  ok(near(M.areas(lv).total, 475 * 375, 1), 'the floor area of a level');
  const np = M.normalizePlan({ title: 'x', levels: [{ walls: [{ a: [0, 0], b: [100, 0] }, { a: 'bad' }], openings: [{ wall: 'nope' }], items: [{ type: 'sofa', x: 'NaN' }, { type: 'nope', x: 1, y: 1 }] }] });
  ok(np.levels[0].walls.length === 1 && np.levels[0].openings.length === 0, 'broken data is cleaned up (bad walls and doors on no wall are dropped)', np.levels[0]);
  const again = M.normalizePlan(JSON.parse(JSON.stringify(p)));
  ok(again.levels[0].walls.length === lv.walls.length && again.levels[0].items.length === lv.items.length, 'a plan reads back the same from its saved JSON');
}

/* ---------- 5. Templates ---------- */
{
  const problems = [];
  for (const units of ['metric', 'imperial']) for (const t of TEMPLATES) {
    const plan = buildTemplate(t, { units }); const lv = M.levelOf(plan); const shapes = M.roomShapes(lv);
    const box = (it) => G.boxCorners(it.x, it.y, it.w, it.d, it.rot || 0);
    for (const o of lv.openings) { const w = M.wallById(lv, o.wall); if (!w) problems.push(`${t.id}: a door or window on no wall`); else if (o.at - o.w / 2 < -0.5 || o.at + o.w / 2 > G.wallLen(w) + 0.5) problems.push(`${t.id}: ${o.kind} hangs off its wall`); }
    for (const it of lv.items) {
      if (!C.ITEMS[it.type]) { problems.push(`${t.id}: unknown ${it.type}`); continue; }
      if (!lv.rooms.some((r) => { const s = shapes.get(r.id); return s && G.inPoly([it.x, it.y], s.inner); })) problems.push(`${t.id} (${units}): ${it.type} is outside every room`);
      for (const w of lv.walls) { const d = G.wallDir(w), nn = G.perp(d), ht = w.t / 2 - 0.6; const q = [G.add(w.a, G.mul(nn, ht)), G.add(w.b, G.mul(nn, ht)), G.add(w.b, G.mul(nn, -ht)), G.add(w.a, G.mul(nn, -ht))]; if (G.convexOverlap(box(it), q, 0.6)) problems.push(`${t.id} (${units}): ${it.type} is in a wall`); }
    }
    for (const i of AI.checkPlan(plan, lv, shapes)) if (i.kind === 'warn') problems.push(`${t.id} (${units}): ${i.text}`);
    if (t.id !== 'blank' && lv.rooms.some((r) => !r.name)) problems.push(`${t.id}: a room without a name`);
  }
  ok(TEMPLATES.length >= 5 && !problems.length, `all ${TEMPLATES.length} templates are clean in metres and feet (no furniture in walls or doorways, nothing overlapping)`, problems);
}

/* ---------- 6. The offline planner and furnisher ---------- */
{
  const descs = ['3 bedroom house with 2 bathrooms, an office and a double garage', 'two bedroom apartment, open kitchen', 'a one bedroom flat', '4 bed 2.5 bath home with laundry and dining room and separate kitchen, 160 m2', 'office for 12 people', 'café for 40 guests', 'small shop', 'house with kids room and a walk-in closet, 1200 sq ft'];
  const problems = []; let rooms = 0;
  for (const d of descs) {
    const prog = AI.parseDescription(d); if (!prog || prog.template) { problems.push(`${d}: not planned`); continue; }
    const plan = AI.layoutProgram(prog, {}); const lv = M.levelOf(plan); const shapes = M.roomShapes(lv); rooms += lv.rooms.length;
    if (lv.rooms.some((r) => !r.name)) problems.push(`${d}: unnamed rooms`);
    if (lv.rooms.length < 3 || lv.items.length < 10 || !lv.openings.some((o) => M.isDoor(o))) problems.push(`${d}: too little (${lv.rooms.length} rooms, ${lv.items.length} items)`);
    for (const i of AI.checkPlan(plan, lv, shapes)) if (i.kind === 'warn') problems.push(`${d}: ${i.text}`);
  }
  ok(!problems.length, `${descs.length} descriptions become furnished plans with doors to every room and no problems (${rooms} rooms)`, problems);
  ok(AI.parseDescription('studio')?.template === 'studio' && !AI.parseDescription('hello there'), '"studio" opens the studio template; "hello there" is not a plan');
  const house = AI.layoutProgram(AI.parseDescription('3 bedroom house with an office and a double garage'), {}); const hl = M.levelOf(house);
  ok(hl.items.filter((i) => i.type === 'car').length === 2 && hl.openings.some((o) => o.kind === 'garage' && o.w >= 400), 'a double garage gets a wide garage door and two cars parked in front of it', hl.items.filter((i) => i.type === 'car'));
  ok(hl.rooms.find((r) => /kitchen/i.test(r.name)) && hl.items.some((i) => i.type === 'stove') && hl.items.some((i) => i.type === 'bed-double'), 'it has a kitchen with a stove and bedrooms with beds');

  const fp = []; let pieces = 0;
  for (const t of TEMPLATES.filter((x) => x.id !== 'blank')) {
    const plan = buildTemplate(t, {}); const lv = M.levelOf(plan); lv.items = []; const shapes = M.roomShapes(lv);
    for (const seed of [1, 2, 3]) {
      const copy = structuredClone(lv);
      for (const r of copy.rooms) for (const s of AI.furnishRoom(copy, r.id, shapes, { seed })) { copy.items.push({ id: M.uid('it'), ...s }); pieces++; }
      for (const i of AI.checkPlan(plan, copy, shapes)) if (i.kind === 'warn') fp.push(`${t.id} seed ${seed}: ${i.text}`);
    }
  }
  ok(!fp.length && pieces > 100, `furnishing every template room three ways puts ${pieces} pieces in without blocking doors or overlapping`, fp);
  const tb = buildTemplate(TEMPLATES.find((t) => t.id === 'twobed'), {}); const tl = M.levelOf(tb); tl.items = []; const ts = M.roomShapes(tl);
  const bed = tl.rooms.find((r) => r.name === 'Bedroom'); const liv = tl.rooms.find((r) => r.name === 'Living room');
  const ess = AI.furnishRoom(tl, liv.id, ts, { amount: 'essentials' }), bal = AI.furnishRoom(tl, liv.id, ts, {}), full = AI.furnishRoom(tl, bed.id, ts, { amount: 'full' });
  ok(!ess.some((i) => /rug|plant|lamp/.test(i.type)) && bal.some((i) => i.type === 'rug') && full.some((i) => /^plant/.test(i.type)), '"just the essentials" leaves out rugs and plants; "plants and extras" adds a plant', { ess: ess.map((i) => i.type), full: full.map((i) => i.type) });
  ok(ess.some((i) => i.type === 'sofa') && AI.furnishRoom(tl, liv.id, ts, { seed: 2 }).map((i) => `${i.x},${i.y}`).join() !== bal.map((i) => `${i.x},${i.y}`).join(), 'essentials keep the sofa; "Try another" gives a different arrangement');
}

/* ---------- 7. Reading an AI model's answer ---------- */
{
  const prompt = AI.programPrompt('a cabin with two bedrooms');
  ok(prompt.includes('a cabin with two bedrooms') && /bedroom/.test(prompt) && /json/i.test(prompt), 'the prompt for a model carries the request and asks for JSON');
  const read = AI.readProgram('Sure! ```json\n{"title":"Cabin <b>","rooms":[{"name":"Living <script>","kind":"living","area":25},{"name":"Bedroom","kind":"bedroom","area":12},{"name":"Hallway","kind":"hall","area":6},{"name":"Bath","area":5}]}\n```');
  ok(read && read.rooms.length === 3 && !/[<>]/.test(read.title + read.rooms.map((r) => r.name).join()) && read.rooms[2].kind === 'bathroom', 'the answer is read from a code block; halls are dropped, kinds guessed from names, < and > removed', read);
  ok(AI.readProgram('no idea') === null && AI.readProgram('{"rooms": "lots"}') === null, 'an answer without rooms is ignored');
  const plan = AI.layoutProgram(read, { units: 'imperial' });
  const names = M.levelOf(plan).rooms.map((r) => r.name);
  ok(plan.units === 'imperial' && names.length === 4 && names.includes('Hall') && names.includes('Bedroom') && plan.title === read.title, 'the local planner lays out the rooms the model asked for (and a hall to reach them), in the chosen units', names);
  const desc = AI.describePlan(plan, M.levelOf(plan), M.roomShapes(M.levelOf(plan)));
  ok(typeof desc === 'string' && /Bedroom/.test(desc) && /sq ft/.test(desc), 'a plan can be described in words (for a document)', desc.slice(0, 200));
}

/* ---------- 8. The app ---------- */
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
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-floorplan-shots-')) : null;
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push(m.text()); });
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const hooks = () => E(async () => {
    const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js'); const { platform } = await import('/src/core/platform.js'); const { learn } = await import('/src/core/learn.js');
    window.__P = project; window.__inst = () => shell.instance('floorplan'); window.__shell = shell; window.__learn = learn; window.__dl = []; window.__pdf = [];
    platform.download = async (blob, name) => { const text = /svg|json|text/.test(blob.type) || /\.(svg|fplan|obj)$/.test(name) ? await blob.text() : ''; const head = Array.from(new Uint8Array(await blob.slice(0, 8).arrayBuffer())); window.__dl.push({ name, size: blob.size, type: blob.type, head, text: text.slice(0, 400000) }); };
    platform.savePDF = async (html, name, opts) => { window.__pdf.push({ name, len: html.length, pages: (html.match(/class="fpx-page"/g) || []).length, imgs: (html.match(/<img|<svg/g) || []).length, opts }); return true; };
  });
  // what the app holds: the open plan, its floors and what is on the current one
  const state = () => E(() => { const st = window.__P.data('floorplan'); const p = st.plans.find((x) => x.id === st.active); if (!p) return null; const lv = p.levels[p.li]; return { title: p.title, units: p.units, plans: st.plans.length, levels: p.levels.length, li: p.li, walls: lv.walls.length, openings: lv.openings.map((o) => o.kind), items: lv.items.length, types: lv.items.map((i) => i.type), rooms: lv.rooms.map((r) => r.name || ''), trace: !!lv.trace, wallLens: lv.walls.map((w) => Math.round(Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]))) }; });
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + name }; }, [name, a]);
  // a point on the plan (cm) to a point on the screen
  const screenOf = (p) => E(([x, y]) => { const g = document.querySelector('.app-view[data-app="floorplan"] .fp-plan'); const m = g.getScreenCTM(); const q = new DOMPoint(x, y).matrixTransform(m); return [q.x, q.y]; }, p);
  // picks an Export menu entry and waits (up to 30 s) for the file it saves
  const exportItem = async (text) => {
    const n0 = await E(() => window.__dl.length + window.__pdf.length);
    await page.locator('.fpw-bar button', { hasText: 'Export' }).click(); await wait(150); await page.locator('.menu-item', { hasText: text }).first().click();
    await page.waitForFunction((n) => window.__dl.length + window.__pdf.length > n, n0, { timeout: 30000 }).catch(() => { });
  };
  const lastDl = () => E(() => window.__dl[window.__dl.length - 1] || null);
  try {
    await page.goto(srv.url + '#floorplan'); await page.waitForSelector('.app-view[data-app="floorplan"].active .fps-in', { timeout: 30000 }); await wait(500);
    await hooks();

    /* start screen and a template */
    ok(await page.locator('.fps-tpl').count() === TEMPLATES.length, `the start screen offers the ${TEMPLATES.length} templates`, await page.locator('.fps-tpl').count());
    await page.click('.fps-units button:has-text("Metres")');
    await page.click('.fps-tpl:has-text("Two-bedroom apartment")'); await page.waitForSelector('.fpw-bar', { state: 'visible' }); await wait(600);
    let s = await state();
    ok(s && s.rooms.length === 6 && s.items > 30 && s.units === 'metric', 'the two-bedroom template opens with 6 named rooms and furniture', s);
    await shot('01-template');
    const ctx = await E(() => window.__inst().getContext());
    ok(/Rooms: /.test(ctx) && /Living room/.test(ctx), 'the AI panel is told what is in the plan', ctx.slice(0, 200));
    await page.setViewportSize({ width: 1024, height: 680 }); await wait(500);
    const overflow = await E(() => { const bar = document.querySelector('.app-view[data-app="floorplan"] .fpw-bar'); return bar.scrollWidth - bar.clientWidth; });
    ok(overflow <= 1, 'the toolbar fits a small window', overflow);
    await page.setViewportSize({ width: 1440, height: 900 }); await wait(400);

    /* a room, furniture suggestions, the checker, undo */
    const liv = await E(() => { const st = window.__P.data('floorplan'); const p = st.plans.find((x) => x.id === st.active); const lv = p.levels[p.li]; return lv.rooms.find((r) => r.name === 'Living room').at; });
    const [lx, ly] = await screenOf([liv[0] - 160, liv[1] + 140]); await page.mouse.click(lx, ly); await wait(250);
    ok(/Living room/i.test(await page.locator('.fpp').innerText().catch(() => '')) || await page.locator('.fpp-sec').count() > 0, 'clicking a room shows its details on the right');
    const itemsBefore = s.items;
    const eb = await page.locator('.app-view[data-app="floorplan"] .fpe').boundingBox(); await page.mouse.click(eb.x + 15, eb.y + eb.height - 90); await wait(150); // nothing selected: Furnish picks the biggest empty room
    await page.click('.fpw-bar button:has-text("Furnish")'); await page.waitForSelector('.fpw-sug', { state: 'visible' }); await wait(200);
    const sugText = await page.locator('.fpw-sug').innerText();
    ok(/suggested/i.test(sugText) && (await state()).items === itemsBefore, 'Furnish shows suggestions first and adds nothing yet', sugText);
    await shot('02-suggest');
    await page.click('.fpw-sug button:has-text("Try another")'); await wait(150);
    await page.click('.fpw-sug button:has-text("Keep")'); await wait(250);
    s = await state(); const added = s.items - itemsBefore;
    ok(!(await page.locator('.fpw-sug').isVisible()) && added > 0, `Keep adds the suggested pieces (${added})`);
    await page.keyboard.press('Control+z'); await wait(200);
    ok((await state()).items === itemsBefore, 'one undo takes them all out again');
    await page.keyboard.press('Control+Shift+z'); await wait(200);
    ok((await state()).items === itemsBefore + added, 'redo puts them back');
    await page.click('.fpw-bar button:has-text("Check")'); await page.waitForSelector('.fpw-check', { state: 'visible' }); await wait(200);
    ok(/look at|all good/i.test(await page.locator('.fpw-check').innerText()), 'Check lists what to look at (or says all is well)', await page.locator('.fpw-check').innerText());
    await page.keyboard.press('Escape'); await wait(150);
    ok(!(await page.locator('.fpw-check').isVisible()), 'Escape closes the check panel');

    /* drawing: a room by its size, walls by their lengths, a door on a wall */
    await page.click('.fpw-bar .btn-icon >> nth=0'); await page.waitForSelector('.fps-in', { state: 'visible' });
    await page.click('.fps-tpl:has-text("Blank plan")'); await page.waitForSelector('.fpe-empty', { state: 'visible' });
    await page.keyboard.press('r'); const box = await page.locator('.app-view[data-app="floorplan"] .fpe').boundingBox();
    await page.mouse.move(box.x + 300, box.y + 200); await page.mouse.down(); await page.mouse.move(box.x + 420, box.y + 300, { steps: 5 });
    await page.keyboard.type('5 x 4'); await page.keyboard.press('Enter'); await page.mouse.up(); await wait(300);
    const area = await E(() => { const st = window.__P.data('floorplan'); const p = st.plans.find((x) => x.id === st.active); return window.__inst().getContext().match(/[\d.]+ m²/g); });
    s = await state();
    ok(s.walls === 4 && s.rooms.length === 1 && area?.some((a) => a.startsWith('20')), 'typing “5 x 4” while drawing a room makes a 5 × 4 m room (20 m² inside)', { s, area });
    /* the "how much furniture" answer from the learning questions is used */
    const roomId = (await tool('floorplan_read')).rooms?.[0]?.id; const furnishWith = async (v) => { await E((v) => window.__learn.set('floorplan.amount', v), v); const r = await tool('floorplan_furnish', { room: roomId, kind: 'living' }); await page.keyboard.press('Escape'); return r.suggested; };
    const nEss = await furnishWith('essentials'), nFull = await furnishWith('balanced'); await E(() => window.__learn.set('floorplan.amount', null));
    ok(nEss > 0 && nEss < nFull, `furnishing follows the “how much furniture” answer (${nEss} pieces for just the essentials, ${nFull} otherwise)`, { nEss, nFull });
    // walls drawn well to the right of the room
    await page.keyboard.press('Escape');
    const rb = await E(() => { const st = window.__P.data('floorplan'); const p = st.plans.find((x) => x.id === st.active); const lv = p.levels[p.li]; const xs = lv.walls.flatMap((w) => [w.a[0], w.b[0]]), ys = lv.walls.flatMap((w) => [w.a[1], w.b[1]]); return { x1: Math.max(...xs), y0: Math.min(...ys) }; });
    let p0, p1, p2; const inBox = (q) => q[0] > box.x + 30 && q[0] < box.x + box.width - 30 && q[1] > box.y + 30 && q[1] < box.y + box.height - 60;
    for (let k = 0; k < 8; k++) { // zoom out until the spot for the walls is on screen
      p0 = await screenOf([rb.x1 + 200, rb.y0]); p1 = await screenOf([rb.x1 + 500, rb.y0]); p2 = await screenOf([rb.x1 + 500, rb.y0 + 250]);
      if ([p0, p1, p2].every(inBox)) break; await page.keyboard.press('Control+-'); await wait(120);
    }
    await page.keyboard.press('w');
    await page.mouse.click(p0[0], p0[1]); await page.mouse.move(p1[0], p1[1], { steps: 4 });
    await page.keyboard.type('3'); await page.keyboard.press('Enter'); await page.mouse.move(p2[0], p2[1], { steps: 4 }); await page.keyboard.type('2.5'); await page.keyboard.press('Enter');
    await page.keyboard.press('Escape'); await wait(150);
    s = await state();
    ok(s.walls === 6 && s.wallLens.includes(300) && s.wallLens.includes(250), 'typing 3 and 2.5 while drawing walls makes walls 3 m and 2.5 m long', s.wallLens);
    const topWall = await E((x1) => { const st = window.__P.data('floorplan'); const p = st.plans.find((x) => x.id === st.active); const lv = p.levels[p.li]; const room = lv.walls.filter((w) => Math.max(w.a[0], w.b[0]) <= x1 + 1); const w = room.reduce((a, b) => (Math.min(a.a[1], a.b[1]) <= Math.min(b.a[1], b.b[1]) ? a : b)); return [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]; }, rb.x1);
    await page.keyboard.press('d'); const [dx, dy] = await screenOf(topWall); await page.mouse.move(dx - 5, dy + 1); await page.mouse.move(dx, dy, { steps: 3 }); await page.mouse.click(dx, dy); await wait(250);
    s = await state();
    ok(s.openings.length === 1 && ['door', 'double', 'sliding', 'french', 'opening'].includes(s.openings[0]), 'the Door tool puts a door where you click on a wall', s.openings);
    await page.keyboard.press('Escape'); await page.keyboard.press('v');
    await shot('03-drawn');

    /* floors */
    await page.click('button.fpw-level[title="Add a floor above this one"]'); await wait(300);
    s = await state();
    ok(s.levels === 2 && s.li === 1 && s.walls >= 4, '+ Floor adds a floor above with the same outside walls', s);
    await page.locator('button.fpw-level').first().click(); await wait(200);
    ok((await state()).li === 0, 'clicking a floor goes back to it');

    /* a plan from a description, then 3D */
    await page.click('.fpw-bar .btn-icon >> nth=0'); await page.waitForSelector('.fps-in', { state: 'visible' });
    await page.fill('.fps-ask-in', '3 bedroom house with an office and a double garage'); await page.click('.fps-ask button:has-text("Plan it")');
    await page.waitForSelector('.fpw-bar', { state: 'visible' }); await wait(800);
    s = await state();
    ok(s.rooms.includes('Garage') && s.rooms.filter((r) => /bedroom/i.test(r)).length === 3 && s.types.filter((t) => t === 'car').length === 2, 'a description becomes a furnished plan (three bedrooms, office, garage with two cars)', s.rooms);
    await shot('04-house');
    await page.keyboard.press('3'); await page.waitForSelector('.fp3-canvas', { state: 'visible', timeout: 20000 }); await wait(1800);
    ok(await page.locator('.fp3-canvas').isVisible(), 'pressing 3 shows the plan in 3D');
    await shot('05-3d');
    await page.click('.fp3-bar .segmented button:has-text("Walk through")'); await wait(800);
    ok(await page.locator('.fp3-lock').isVisible(), 'Walk through asks for a click before taking the mouse');
    await shot('06-walk');
    await page.click('.fp3-bar .segmented button:has-text("Look around")'); await wait(400);
    await exportItem('Picture of the 3D view'); let dl = await lastDl();
    ok(dl && /3D\.png$/.test(dl.name) && dl.head[0] === 0x89 && dl.size > 20000, 'a picture of the 3D view is saved as a PNG', dl && { name: dl.name, size: dl.size });
    await exportItem('3D model (.glb)'); dl = await lastDl();
    ok(dl && /\.glb$/.test(dl.name) && String.fromCharCode(...dl.head.slice(0, 4)) === 'glTF' && dl.size > 50000, 'the building exports as a 3D model (.glb)', dl && { name: dl.name, size: dl.size });
    await exportItem('3D model (.obj)'); dl = await lastDl();
    ok(dl && /\.obj$/.test(dl.name) && /\nv -?\d/.test(dl.text) && /\nf \d/.test(dl.text), 'and as .obj', dl && { name: dl.name, size: dl.size });
    await page.keyboard.press('p'); await wait(300);
    ok(await page.locator('.app-view[data-app="floorplan"] .fpe').isVisible(), 'P goes back to the plan');

    /* 2D export */
    await exportItem('PNG image'); dl = await lastDl();
    ok(dl && /\.png$/.test(dl.name) && dl.head[0] === 0x89 && dl.size > 20000, 'the plan saves as a PNG', dl && { name: dl.name, size: dl.size });
    await exportItem('SVG'); dl = await lastDl();
    ok(dl && /\.svg$/.test(dl.name) && /<svg[\s\S]*Garage/.test(dl.text) && !/NaN/.test(dl.text), 'as an SVG with room names', dl && { name: dl.name, size: dl.size });
    await exportItem('PDF to print'); const pdf = await E(() => window.__pdf[window.__pdf.length - 1] || null);
    ok(pdf && pdf.imgs >= 1 && pdf.opts?.pageSize, 'and as a PDF to print', pdf);
    await exportItem('Floor plan file'); dl = await lastDl(); let fplan = null; try { fplan = JSON.parse(dl.text); } catch { /* not JSON */ }
    ok(fplan?.type === 'enterprise-floorplan' && fplan.plan.levels[0].walls.length > 10, 'the plan saves as an .fplan file', dl && dl.name);
    const opened = await E(async (text) => { const r = await window.__inst().acceptFiles([new File([text], 'copy.fplan', { type: 'application/json' })]); const st = window.__P.data('floorplan'); return { r, n: st.plans.length }; }, dl.text);
    ok(opened.r && opened.n === s.plans + 1, 'an .fplan file opens as a new plan', opened);

    /* names from files and models are shown as text, never run */
    const safe = await E(async () => {
      const R = await import('/src/apps/floorplan/render2d.js'); const Mo = await import('/src/apps/floorplan/model.js'); const Ge = await import('/src/apps/floorplan/geom.js');
      const p = Mo.newPlan('<img src=x onerror="window.__pwned=1">'); const lv = Mo.levelOf(p); Ge.addLoop(lv, [[0, 0], [400, 0], [400, 300], [0, 300]], { t: 12 }); const sh = Mo.syncRooms(lv); lv.rooms[0].name = '<img src=x onerror="window.__pwned=1">'; lv.rooms[0].floor = 'wood'; lv.rooms[0].color = 'red;background:url(x)';
      const doc = R.planSVGDocument(p, lv, sh, { title: p.title }); const text = new XMLSerializer().serializeToString(doc.svg);
      const host = document.createElement('div'); host.innerHTML = text; document.body.appendChild(host); await new Promise((r) => setTimeout(r, 200)); host.remove();
      return { pwned: !!window.__pwned, escaped: text.includes('&lt;img'), color: /url\(x\)/.test(text) };
    });
    ok(!safe.pwned && safe.escaped && !safe.color, 'room names with HTML in them are drawn as text, and colours are checked', safe);

    /* AI tools */
    const read = await tool('floorplan_read');
    const room = read.rooms?.find((r) => /living/i.test(r.name)) || read.rooms?.[0];
    const add = await tool('floorplan_add_furniture', { type: 'piano', room: room?.id });
    const win = await tool('floorplan_add_opening', { kind: 'window', room: room?.id, side: 'top' });
    const shed = await tool('floorplan_add_room', { name: 'Shed', x: 3000, y: 0, w: 300, d: 250 });
    const fu = await tool('floorplan_furnish', { room: shed.room?.id }); await page.keyboard.press('Escape');
    const chk = await tool('floorplan_check');
    ok(read.rooms?.length >= 10 && add.ok && win.ok && shed.room?.name === 'Shed' && fu.suggested >= 0 && Array.isArray(chk.issues), 'the AI assistant can read the plan, add furniture, windows and rooms, suggest furniture and check the plan', { rooms: read.rooms?.length, add, win, shed: shed.room, fu, issues: chk.issues?.length });
    const bad = await tool('floorplan_add_furniture', { type: 'spaceship', x: 0, y: 0 });
    ok(!!bad.error, 'asking for furniture that does not exist gives a clear error', bad);

    /* a picture sent from another app is traced */
    await E(async () => {
      const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300); g.strokeStyle = '#000'; g.lineWidth = 8; g.strokeRect(40, 40, 320, 220);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png')); await window.__shell.send('floorplan', { kind: 'image', blob, name: 'Sketch' });
    });
    await wait(800); s = await state();
    ok(s.trace, 'a picture sent from another app is put under a plan to trace', s);
    await page.keyboard.press('Escape');

    /* saved and opened again */
    const plansNow = (await state()).plans;
    await E(async () => { await window.__P.save?.(); }); await wait(500);
    await page.reload(); await page.waitForSelector('.app-view[data-app="floorplan"].active .fp', { timeout: 30000 }); await wait(1500); await hooks();
    const after = await E(() => window.__P.data('floorplan').plans.length);
    ok(after === plansNow, 'after a restart every plan is still there', { before: plansNow, after });

    ok(!errors.length, 'no errors in the console', errors.slice(0, 8).join('\n'));
  } catch (e) {
    ok(false, 'the app window test ran to the end', e.stack || e.message);
    await shot('99-failed').catch(() => { });
    if (errors.length) console.log(errors.slice(0, 8).join('\n'));
  } finally {
    await browser.close(); await srv.close?.();
    if (shots) console.log(`screenshots: ${shots}`);
  }
}
