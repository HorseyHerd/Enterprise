// Tests Enterprise Engine games: real physics (stacking, tumbling, rolling, players, moving platforms, triggers, joints,
// cars, terrain and exact shapes, explosions), the physics blocks, and that every template plays without errors.
// Usage: node tools/test-engine.mjs [--shots dir] [--only stack,player,joints,car,shapes,boom,blocks,templates]
import { startServer } from '../server/enterprise-server.js';
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const args = process.argv.slice(2); const SH = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (SH) fs.mkdirSync(SH, { recursive: true });
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : []; const want = (k) => !ONLY.length || ONLY.includes(k);
const shot = (p, name) => (SH ? p.screenshot({ path: path.join(SH, name) }) : null);
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = []; page.on('pageerror', (e) => errors.push('PAGEERROR ' + (e.stack || e.message)));
const fail = []; const check = (ok, msg, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (extra !== undefined && !ok ? '  → ' + JSON.stringify(extra).slice(0, 900) : '')); if (!ok) fail.push(msg); };
await page.goto(srv.url + '#engine'); await page.waitForSelector('.se', { timeout: 30000 }); await page.waitForTimeout(800);
await page.evaluate(async () => { window.__B = await import('/src/apps/three/build.js'); window.__G = await import('/src/apps/three/bundle.js'); window.__T = await import('/src/apps/three/templates.js'); });

// Build a game page from records made in the editor's page, and run it in its own tab.
async function run(name, make) {
  const html = await page.evaluate(async (src) => { const B = window.__B; const R = (k, o = {}) => { const r = B.newRecord(k, o); Object.assign(r, o.extra || {}); return r; }; const s = B.newScene('T'); const f = new Function('B', 'R', 's', src); f(B, R, s); return window.__G.gameHTML(s, { assets: [], getBlob: async () => null }); }, make.toString().replace(/^[^{]*\{/, '').replace(/\}\s*$/, ''));
  const p = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const logs = []; p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  await p.setContent(html); await p.waitForFunction(() => window.game?.physics && window.game.time.frame > 2, null, { timeout: 30000 });
  p.logs = logs; p.G = (fn, arg) => p.evaluate(fn, arg);
  p.until = (t) => p.waitForFunction((t) => window.game.time.elapsed >= t, t, { timeout: 120000, polling: 50 });
  return p;
}
const deg = (r) => r * 180 / Math.PI;

if (want('stack')) {
  const p = await run('stack', (B, R, s) => {
    for (let i = 0; i < 6; i++) s.objects.push(R('box', { name: 'Crate' + i, position: [0, 0.5 + i, 0], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('box', { name: 'Ledge', params: { width: 2, height: 1, depth: 2 }, position: [6, 0.5, 0] }));
    s.objects.push(R('box', { name: 'Tipper', position: [7.3, 1.5, 0], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('box', { name: 'Ramp', params: { width: 6, height: 0.3, depth: 3 }, position: [-6, 1.2, 0], rotation: [0, 0, 20] }));
    s.objects.push(R('sphere', { name: 'Ball', params: { radius: 0.4, detail: 24 }, position: [-4, 3.2, 0], extra: { physics: { body: 'dynamic' } } }));
  });
  const t0 = await p.G(() => ({ ball: window.game.sceneApi().find('Ball').position.toArray() }));
  await p.until(3.5);
  const r = await p.G(() => { const f = (n) => window.game.sceneApi().find(n); const top = f('Crate5'), tip = f('Tipper'), ball = f('Ball'); return { top: top.position.toArray(), topRot: [top.rotation.x, top.rotation.z], tip: tip.position.toArray(), tipRot: [tip.rotation.x, tip.rotation.y, tip.rotation.z], ball: ball.position.toArray(), ballSpin: ball.angularVelocity.length(), kinds: [top.body.kind, f('Ball').body.kind, f('Ramp').body.kind] }; });
  check(Math.abs(r.top[1] - 5.5) < 0.15 && Math.abs(r.top[0]) < 0.15 && Math.abs(r.topRot[0]) < 0.05, 'a stack of six crates stays standing', r);
  check(r.tip[1] < 1.2 && Math.max(...r.tipRot.map(Math.abs)) > 0.3, 'a crate hanging over a ledge tips over and falls off, turning as it goes', r);
  check(r.ball[0] < t0.ball[0] - 1.5, 'a ball rolls down a ramp', { t0, r });
  check(r.kinds[0] === 'box' && r.kinds[1] === 'sphere' && r.kinds[2] === 'box', 'shapes are measured from the objects', r.kinds);
  await shot(p, 'stack.png');
  check(!p.logs.length, 'stack: no errors', p.logs); await p.close();
}

if (want('player')) {
  const p = await run('player', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground');
    s.objects.push(R('box', { name: 'Ground', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0] }));
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 6], extra: { behaviors: [{ type: 'player', speed: 6, jump: 7, camera: 'fixed' }] } }));
    s.objects.push(R('box', { name: 'Lift', params: { width: 3, height: 0.4, depth: 3 }, position: [-8, 1, 0], extra: { behaviors: [{ type: 'patrol', axis: 'x', distance: 3, speed: 1.5 }] } }));
    s.objects.push(R('box', { name: 'Rider', position: [-8, 1.7, 0], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('cylinder', { name: 'Coin', params: { radiusTop: 0.3, radiusBottom: 0.3, height: 0.1 }, position: [3, 0.8, 6], extra: { behaviors: [{ type: 'collectible', points: 5 }] } }));
    s.objects.push(R('box', { name: 'Pad', params: { width: 2, height: 0.2, depth: 2 }, position: [0, 0.1, 0], extra: { behaviors: [{ type: 'bounce', force: 12 }] } }));
    s.objects.push(R('box', { name: 'Wall', params: { width: 1, height: 3, depth: 6 }, position: [-4, 1.5, 6] }));
  });
  await p.until(1.0);
  const a = await p.G(() => { const h = window.game.sceneApi().find('Hero'); return { y: h.position.y, ground: h.onGround, upright: h.body.upright, kind: h.body.kind }; });
  check(a.ground && a.upright && a.kind === 'capsule' && a.y > 0.4 && a.y < 1.4, 'the player stands on the ground, upright, as a capsule', a);
  await p.bringToFront(); await p.keyboard.down('d'); const tD = await p.G(() => window.game.time.elapsed); await p.until(tD + 1.2); await p.keyboard.up('d');
  const b = await p.G(() => { const h = window.game.sceneApi().find('Hero'); return { x: h.position.x, score: window.game.gameApi().score, rx: h.rotation.x, rz: h.rotation.z }; });
  check(b.x > 2 && b.score === 5 && Math.abs(b.rx) < 1e-6 && Math.abs(b.rz) < 1e-6, 'D walks right, picks up the coin (trigger) and stays upright', b);
  // walk into the wall: never tips over
  await p.keyboard.down('a'); const tA = await p.G(() => window.game.time.elapsed); await p.until(tA + 2.2); await p.keyboard.up('a');
  const c = await p.G(() => { const h = window.game.sceneApi().find('Hero'); return { x: h.position.x, rx: h.rotation.x, rz: h.rotation.z, y: h.position.y }; });
  check(c.x > -3.6 && c.x < -2.9 && Math.abs(c.rx) < 1e-6 && Math.abs(c.rz) < 1e-6, 'walking into a wall stops at it, still upright', c);
  // jump
  await p.keyboard.press('Space'); const tJ = await p.G(() => window.game.time.elapsed); await p.until(tJ + 0.25);
  const j = await p.G(() => { const h = window.game.sceneApi().find('Hero'); return { y: h.position.y, vy: h.velocity.y }; });
  check(j.y > c.y + 0.4, 'Space jumps', { before: c.y, j });
  // lift carries what is on it
  const l0 = await p.G(() => { const f = (n) => window.game.sceneApi().find(n); return { lift: f('Lift').position.x, rider: f('Rider').position.x }; });
  const tL = await p.G(() => window.game.time.elapsed); await p.until(tL + 0.8);
  const l1 = await p.G(() => { const f = (n) => window.game.sceneApi().find(n); return { lift: f('Lift').position.x, rider: f('Rider').position.x, ry: f('Rider').position.y, ly: f('Lift').position.y }; });
  const dl = l1.lift - l0.lift, dr = l1.rider - l0.rider;
  check(Math.abs(dl) > 0.3 && Math.abs(dr - dl) < 0.15 && l1.ry > l1.ly + 0.4, 'a moving platform carries the crate on it', { l0, l1 });
  // bounce pad
  await p.G(() => { const h = window.game.sceneApi().find('Hero'); h.position.set(0, 1.2, 0); h.velocity.set(0, 0, 0); });
  const tB = await p.G(() => window.game.time.elapsed); await p.until(tB + 0.45);
  const bp = await p.G(() => { const h = window.game.sceneApi().find('Hero'); return { y: h.position.y, vy: h.velocity.y }; });
  check(bp.y > 2.2, 'a bounce pad launches the player (collision events with the right normal)', bp);
  check(!p.logs.length, 'player: no errors', p.logs); await p.close();
}

if (want('joints')) {
  const p = await run('joints', (B, R, s) => {
    s.objects.push(R('box', { name: 'Door', params: { width: 1.2, height: 2.2, depth: 0.15 }, position: [0, 1.15, 0], extra: { physics: { body: 'dynamic', joint: { type: 'hinge', point: 'left', axis: 'y', limits: [-120, 120] } } } }));
    s.objects.push(R('sphere', { name: 'Bob', params: { radius: 0.3 }, position: [5, 3, 0], extra: { physics: { body: 'dynamic', joint: { type: 'rope', length: 2.5 } } } }));
    s.objects.push(R('box', { name: 'Weight', params: { width: 0.6, height: 0.6, depth: 0.6 }, position: [-5, 4, 0], extra: { physics: { body: 'dynamic', mass: 2, joint: { type: 'spring', length: 1.5, stiffness: 30, damping: 0.5 } } } }));
    s.objects.push(R('box', { name: 'Glued', params: { width: 0.5, height: 0.5, depth: 0.5 }, position: [0, 3.5, 4], extra: { physics: { body: 'dynamic', joint: { type: 'fixed' } } } }));
  });
  await p.until(0.3);
  const d0 = await p.G(() => { const d = window.game.sceneApi().find('Door'); const hinge = window.game.pointOf(d, 'left'); d.pushAt(new __T.Vector3(0, 0, 4), window.game.pointOf(d, 'right')); window.__hinge = hinge.toArray(); return { hinge: hinge.toArray(), rot: d.rotation.y }; }).catch((e) => ({ err: e.message }));
  check(!d0.err, 'the door can be pushed (pushAt)', d0);
  await p.until(1.5);
  const d1 = await p.G(() => { const d = window.game.sceneApi().find('Door'); const hinge = window.game.pointOf(d, 'left'); return { hinge: hinge.toArray(), rotY: d.rotation.y, q: d.object.quaternion.toArray() }; });
  const ang = 2 * Math.acos(Math.min(1, Math.abs(d1.q[3]))) * 180 / Math.PI;
  check(ang > 15 && Math.hypot(d1.hinge[0] - d0.hinge?.[0], d1.hinge[2] - d0.hinge?.[2]) < 0.08, 'a door on a hinge swings open around its edge', { d0, d1, ang });
  // pendulum
  await p.G(() => { const b = window.game.sceneApi().find('Bob'); b.velocity.set(4, 0, 0); });
  let maxD = 0, xs = [];
  for (let i = 0; i < 12; i++) { const t = await p.G(() => window.game.time.elapsed); await p.until(t + 0.2); const r = await p.G(() => { const b = window.game.sceneApi().find('Bob'); const line = window.game.scene.children.find((c) => c.isLine && !c.isLineSegments && c.material.color.getHexString() === 'c8c2b4'); const pos = line.geometry.attributes.position; const d = Math.hypot(pos.getX(0) - pos.getX(1), pos.getY(0) - pos.getY(1), pos.getZ(0) - pos.getZ(1)); return { d, x: b.position.x, anchorY: pos.getY(1) }; }); maxD = Math.max(maxD, r.d); xs.push(r.x); }
  check(maxD < 2.56 && maxD > 2.3 && Math.max(...xs) > 5.8 && Math.min(...xs) < 4.4, 'a ball on a rope swings like a pendulum and never goes further than the rope', { maxD, xs });
  const sp = await p.G(() => { const w = window.game.sceneApi().find('Weight'); const g = window.game.sceneApi().find('Glued'); return { y: w.position.y, gy: g.position.y }; });
  check(sp.y > 2.8 && sp.y < 4.8 && Math.abs(sp.gy - 3.5) < 0.05, 'a spring holds its weight up; a glued (fixed) block stays put', sp);
  const lines = await p.G(() => window.game.scene.children.filter((c) => c.isLine && !c.isLineSegments).length);
  check(lines >= 2, 'ropes and springs are drawn as lines', lines);
  await shot(p, 'joints.png');
  check(!p.logs.length, 'joints: no errors', p.logs); await p.close();
}

if (want('car')) {
  const p = await run('car', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground');
    s.objects.push(R('box', { name: 'Ground', params: { width: 300, height: 1, depth: 300 }, position: [0, -0.5, 0] }));
    s.objects.push(R('box', { name: 'Car', params: { width: 1.8, height: 0.7, depth: 3.6 }, position: [0, 1.2, 0], extra: { behaviors: [{ type: 'car' }] } }));
  });
  await p.until(1.2);
  const c0 = await p.G(() => { const c = window.game.sceneApi().find('Car'); const up = new __T.Vector3(0, 1, 0).applyQuaternion(c.object.quaternion); return { p: c.position.toArray(), up: up.y, wheels: window.game.physics.vehicles[0]?.wheels.map((w) => w.contact), mass: c.body.mass, kind: c.body.kind }; });
  check(c0.up > 0.98 && c0.wheels?.every(Boolean) && c0.p[1] > 0.5 && c0.p[1] < 1.6, 'a car rests on its four wheels', c0);
  await p.bringToFront(); await p.keyboard.down('w'); const t1 = await p.G(() => window.game.time.elapsed); await p.until(t1 + 2.5);
  const c1 = await p.G(() => { const c = window.game.sceneApi().find('Car'); const v = window.game.physics.vehicles[0]; return { p: c.position.toArray(), speed: v.speed, yaw: new __T.Euler().setFromQuaternion(c.object.quaternion, 'YXZ').y }; });
  check(c1.p[2] > c0.p[2] + 5 && c1.speed > 4, 'W drives the car forward', { c0: c0.p, c1 });
  await p.keyboard.down('d'); const t2 = await p.G(() => window.game.time.elapsed); await p.until(t2 + 1.5); await p.keyboard.up('d');
  const c2 = await p.G(() => { const c = window.game.sceneApi().find('Car'); const up = new __T.Vector3(0, 1, 0).applyQuaternion(c.object.quaternion); return { p: c.position.toArray(), yaw: new __T.Euler().setFromQuaternion(c.object.quaternion, 'YXZ').y, up: up.y }; });
  check(c2.yaw < c1.yaw - 0.3 && c2.up > 0.8, 'D steers right and the car stays on its wheels', { c1, c2 });
  await p.keyboard.up('w'); await p.keyboard.down('Space'); const t3 = await p.G(() => window.game.time.elapsed); await p.until(t3 + 2.5); await p.keyboard.up('Space');
  const c3 = await p.G(() => Math.abs(window.game.physics.vehicles[0].speed));
  check(c3 < 1.5, 'Space brakes to a stop', c3);
  const wheelsDrawn = await p.G(() => window.game.scene.children.filter((c) => c.isMesh && c.geometry.type === 'CylinderGeometry').length);
  check(wheelsDrawn === 4, 'the car gets four wheels drawn', wheelsDrawn);
  await shot(p, 'car.png');
  check(!p.logs.length, 'car: no errors', p.logs); await p.close();
}

if (want('shapes')) {
  const p = await run('shapes', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground');
    s.objects.push(R('terrain', { name: 'Hills', params: { size: 40, segments: 64, height: 5, seed: 3, scale: 0.05, island: false } }));
    s.objects.push(R('sphere', { name: 'Drop', params: { radius: 0.3 }, position: [3, 12, 2], extra: { physics: { body: 'dynamic', bounciness: 0 } } }));
    s.objects.push(R('box', { name: 'Floor', params: { width: 8, height: 1, depth: 8 }, position: [30, -0.5, 0] }));
    s.objects.push(R('torus', { name: 'Ring', params: { radius: 1, tube: 0.2, detail: 32 }, position: [30, 1.2, 0], rotation: [90, 0, 0] }));
    s.objects.push(R('sphere', { name: 'Through', params: { radius: 0.3 }, position: [30, 3, 0], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('sphere', { name: 'OnTube', params: { radius: 0.3 }, position: [31, 3, 0], extra: { physics: { body: 'dynamic', bounciness: 0 } } }));
    s.objects.push(R('plane', { name: 'Thin floor', params: { width: 6, depth: 6 }, position: [-30, 0, 0] }));
    s.objects.push(R('sphere', { name: 'Fast', params: { radius: 0.15 }, position: [-30, 20, 0], extra: { physics: { body: 'dynamic' } } }));
  });
  await p.G(() => { window.game.sceneApi().find('Fast').velocity.set(0, -40, 0); });
  await p.until(4);
  const r = await p.G(() => { const f = (n) => window.game.sceneApi().find(n); const d = f('Drop'); const hit = window.game.sceneApi().raycast(new __T.Vector3(d.position.x, 30, d.position.z), new __T.Vector3(0, -1, 0), 60); return { drop: d.position.toArray(), ground: hit ? 30 - hit.distance : null, hitName: hit?.entity?.name, through: f('Through').position.y, onTube: f('OnTube').position.y, fast: f('Fast').position.y, kinds: [f('Hills').body.kind, f('Ring').body.kind, f('Thin floor').body.kind] }; });
  check(r.hitName === 'Drop' || r.hitName === 'Hills', 'raycasts hit things', r.hitName);
  const groundAt = await p.G(() => { const d = window.game.sceneApi().find('Drop'); const hit = window.game.physics.raycast(new __T.Vector3(d.position.x + 0.0, 30, d.position.z), new __T.Vector3(0, -1, 0), 60, { ignore: d.body }); return hit ? 30 - hit.distance : null; });
  check(groundAt != null && Math.abs(r.drop[1] - 0.3 - groundAt) < 0.12, 'a ball comes to rest on hilly terrain', { drop: r.drop, groundAt });
  check(r.kinds[0] === 'terrain' && r.kinds[1] === 'mesh' && r.kinds[2] === 'box', 'terrain, exact (mesh) and flat shapes', r.kinds);
  check(r.through < 0.5, 'a ball dropped into a donut falls through its hole (exact shape)', r.through);
  check(r.onTube > 1.2, 'a ball dropped on the donut itself rests on it', r.onTube);
  check(r.fast > -0.2 && r.fast < 0.6, 'a small, fast ball does not pass through a thin floor', r.fast);
  check(!p.logs.length, 'shapes: no errors', p.logs); await p.close();
}

if (want('boom')) {
  const p = await run('boom', (B, R, s) => {
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; s.objects.push(R('box', { name: 'B' + i, params: { width: 0.6, height: 0.6, depth: 0.6 }, position: [Math.cos(a) * 2, 0.3, Math.sin(a) * 2], extra: { physics: { body: 'dynamic' } } })); }
    s.objects.push(R('box', { name: 'Far', position: [12, 0.5, 0], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('box', { name: 'Floater', position: [8, 3, -8], extra: { physics: { body: 'static' } } }));
  });
  await p.until(0.8);
  const r = await p.G(async () => { const S = window.game.sceneApi(); const before = S.findAll('B0').length; const hit = S.explode(new __T.Vector3(0, 0, 0), { radius: 6, force: 10 }); return { n: hit.length, names: hit.map((e) => e.name) }; });
  await p.until(2.0);
  const r2 = await p.G(() => { const S = window.game.sceneApi(); const d = []; for (let i = 0; i < 8; i++) d.push(S.find('B' + i).position.length()); return { d, far: S.find('Far').position.toArray(), spun: S.find('B0').rotation.toArray().slice(0, 3).some((v) => Math.abs(v) > 0.2) }; });
  check(r.n === 8 && !r.names.includes('Far'), 'an explosion pushes everything near it, not things far away', r);
  check(Math.min(...r2.d) > 3 && r2.spun && Math.abs(r2.far[0] - 12) < 0.01, 'things fly away from the blast, spinning', r2);
  // falling platform: a static thing becomes dynamic
  const f0 = await p.G(() => { const f = window.game.sceneApi().find('Floater'); const ok = f.setPhysics('dynamic'); return { ok, y: f.position.y, type: f.physics }; });
  await p.until(3.4);
  const f1 = await p.G(() => window.game.sceneApi().find('Floater').position.y);
  check(f0.ok && f0.type === 'dynamic' && f1 < 1.5 && f1 > 0.3, 'setPhysics("dynamic") makes a fixed block fall', { f0, f1 });
  await p.G(() => window.game.setDebug(true)); await p.until(3.6);
  const dbg = await p.G(() => window.game.debugMesh?.geometry.attributes.position?.count || 0);
  check(dbg > 50, 'the debug view outlines collision shapes', dbg);
  await shot(p, 'boom.png');
  check(!p.logs.length, 'boom: no errors', p.logs); await p.close();
}

if (want('templates')) {
const ids = await page.evaluate(async () => { const T = await import('/src/apps/three/templates.js'); return [...T.GAME_TEMPLATES.map((t) => 'g:' + t.id), ...T.SCENE_TEMPLATES.map((t) => 's:' + t.id)]; });
for (const id of ids) {
  const html = await page.evaluate(async (id) => { const T = await import('/src/apps/three/templates.js'); const G = await import('/src/apps/three/bundle.js'); const [k, i] = id.split(':'); const t = (k === 'g' ? T.GAME_TEMPLATES : T.SCENE_TEMPLATES).find((x) => x.id === i); const s = t.make(); return G.gameHTML(s, { assets: [], getBlob: async () => null, fontURL: '/vendor/three/helvetiker_regular.typeface.json' }); }, id);
  const p = await browser.newPage({ viewport: { width: 640, height: 400 } });
  const logs = []; p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FILE|Failed to load/.test(m.text())) logs.push(m.text()); });
  await p.setContent(html);
  try { await p.waitForFunction(() => window.game?.time.elapsed > 3, null, { timeout: 60000, polling: 100 }); } catch (e) { logs.push('did not run: ' + e.message.split('\n')[0]); }
  const r = await p.evaluate(() => { const g = window.game; if (!g?.physics) return null; const pl = g.sceneApi().player; const dyn = g.physics.bodies.filter((b) => b.type === 'dynamic'); return { player: pl ? { name: pl.name, y: +pl.position.y.toFixed(2), ground: pl.onGround, upright: pl.body?.upright, tilt: Math.abs(pl.rotation.x) + Math.abs(pl.rotation.z), kind: pl.body?.kind } : null, bodies: g.physics.bodies.length, dynamic: dyn.length, kinds: [...new Set(g.physics.bodies.map((b) => b.kind))], fallen: g.entities.filter((e) => e.alive && e.position.y < -5).map((e) => e.name), ms: +g.physics.stats.ms.toFixed(2), errors: (g.errors || []).slice(0, 3), over: g.over || null }; }).catch((e) => ({ err: e.message }));
  console.log(id, JSON.stringify(r));
  check(r && !r.err && !logs.length && !r.errors?.length, id + ': plays without errors', { logs, r });
  if (r?.player) check(r.player.ground && r.player.tilt < 1e-6, id + ': the player stands on the ground, upright', r.player);
  check(r && !r.fallen?.length, id + ': nothing falls out of the world', r?.fallen);
  await shot(p, `tpl-${id.replace(':', '-')}.png`);
  await p.close();
}
}
if (want('blocks')) {
const { html, warnings } = await page.evaluate(async () => {
  const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const N = await import('/src/apps/three/nodes-core.js');
  const graph = (chain) => { const nodes = chain.map(([type, values], i) => { const nd = N.newNode(type, i * 200, 0); Object.assign(nd.values, values || {}); return nd; }); const links = []; for (let i = 0; i < nodes.length - 1; i++) links.push({ from: [nodes[i].id, 'next'], to: [nodes[i + 1].id, 'in'] }); return { nodes, links }; };
  const s = B.newScene('T'); const warnings = [];
  const add = (kind, o, g) => { const r = B.newRecord(kind, o); r.physics = o.physics || { body: 'dynamic' }; if (g) { const c = N.compileGraph(g); warnings.push(...c.warnings); r.graphCode = c.code; } s.objects.push(r); return r; };
  add('box', { name: 'Spinner', position: [-6, 0.5, 0] }, graph([['event.start'], ['phys.spin', { y: 360 }]]));
  add('box', { name: 'Rocket', position: [6, 0.5, 0], params: { width: 0.5, height: 1, depth: 0.5 } }, graph([['event.update'], ['phys.force', { y: 30 }]]));
  add('box', { name: 'Floater', position: [0, 4, 6], physics: { body: 'static' } }, graph([['event.timer', { seconds: 0.5 }], ['phys.mode', { mode: 'fall' }]]));
  add('sphere', { name: 'Bomb', position: [0, 0.3, 0], params: { radius: 0.3 }, physics: { body: 'static' } }, graph([['event.timer', { seconds: 1 }], ['phys.explode', { radius: 5, force: 10 }], ['act.destroy']]));
  for (let i = 0; i < 4; i++) add('box', { name: 'Crate' + i, position: [Math.cos(i * 1.57) * 1.5, 0.3, Math.sin(i * 1.57) * 1.5], params: { width: 0.6, height: 0.6, depth: 0.6 } });
  add('box', { name: 'Zero', position: [0, 3, -8] }, graph([['event.timer', { seconds: 1.9 }], ['phys.gravity', { value: 0 }]]));
  for (const r of s.objects) if (r.graph) delete r.graph;
  return { html: await G.gameHTML(s, { assets: [], getBlob: async () => null }), warnings };
});
check(!warnings.length, 'the physics blocks compile without warnings', warnings);
const p = await browser.newPage(); const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
await p.setContent(html); await p.waitForFunction(() => window.game?.time.elapsed > 0.2, null, { timeout: 30000, polling: 50 });
const a = await p.evaluate(() => { const f = (n) => window.game.sceneApi().find(n); return { spin: f('Spinner').angularVelocity.y, rocketY: f('Rocket').position.y }; });
await p.waitForFunction(() => window.game.time.elapsed > 1.5, null, { timeout: 30000, polling: 50 });
const m = await p.evaluate(() => { const f = (n) => window.game.sceneApi().find(n); return { turned: Math.abs(f('Spinner').rotation.y), floater: f('Floater').position.y }; });
await p.waitForFunction(() => window.game.time.elapsed > 2.2, null, { timeout: 30000, polling: 50 });
const b = await p.evaluate(() => { const f = (n) => window.game.sceneApi().find(n); const d = []; for (let i = 0; i < 4; i++) d.push(f('Crate' + i).position.length()); return { rocketY: f('Rocket').position.y, floater: f('Floater').position.y, bomb: !!f('Bomb'), crates: d, gravity: window.game.physics.gravity.y, errs: window.game.errors || [] }; });
check(m.turned > 0.3, '"Give it a spin" spins it', m);
check(b.rocketY > a.rocketY + 1, '"Push steadily" every frame lifts a rocket', { a, b });
check(m.floater < 1, '"Physics: make it fall" drops a fixed block', m);
check(!b.bomb && Math.min(...b.crates) > 2.5, '"Explode here" blows the crates away (and the bomb is removed)', b);
check(b.gravity === 0, '"Set gravity" changes gravity', b.gravity);
check(!logs.length && !b.errs.length, 'no errors', { logs, errs: b.errs });
  await p.close();
}

check(!errors.length, 'the editor page had no errors', errors.slice(0, 5));
console.log(fail.length ? `\n${fail.length} FAILED` : '\nALL PASSED');
await browser.close(); await srv.close(); process.exit(fail.length ? 1 : 0);
