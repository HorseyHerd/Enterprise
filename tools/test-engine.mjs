// Tests Enterprise Engine games: real physics (stacking, tumbling, rolling, players, moving platforms, triggers, joints,
// cars, terrain and exact shapes, explosions), the physics blocks, every template, and the graphics (quality levels,
// looks, time of day, shadows that follow the player, water, particle effects).
// Usage: node tools/test-engine.mjs [--shots dir] [--only stack,player,joints,car,shapes,boom,blocks,templates,quality,looks,time,shadows,water,particles,effects-editor,instancing,spawn,resolution,perf-check,health,doors,combat,rules,swim,gameblocks,controls,camera,save]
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
  await p.waitForFunction(() => window.game.sceneApi().find('Drop').velocity.length() < 0.05 || window.game.time.elapsed > 12, null, { timeout: 90000, polling: 100 }); // a slow computer gives the ball longer to roll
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

if (want('gameblocks')) {
const { html, warnings, empties } = await page.evaluate(async () => {
  const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const N = await import('/src/apps/three/nodes-core.js');
  // A graph from blocks [key, type, values] and links 'a.port>b.port' (a plain 'a>b' links next to in).
  const graph = (blocks, links) => {
    const by = {}; const nodes = blocks.map(([k, type, values], i) => { const nd = N.newNode(type, i * 200, 0); Object.assign(nd.values, values || {}); by[k] = nd; return nd; });
    return { nodes, links: links.map((l) => { const [a, b] = l.split('>'); const [an, ap = 'next'] = a.split('.'); const [bn, bp = 'in'] = b.split('.'); return { from: [by[an].id, ap], to: [by[bn].id, bp] }; }) };
  };
  const s = B.newScene('T'); const warnings = []; const empties = [];
  const add = (kind, o, g) => { const r = B.newRecord(kind, o); r.physics = o.physics || { body: 'static' }; if (o.behaviors) r.behaviors = o.behaviors; if (g) { const c = N.compileGraph(g); warnings.push(...c.warnings); if (c.empty) empties.push(o.name); r.graphCode = c.code; } s.objects.push(r); return r; };
  add('capsule', { name: 'Hero', position: [0, 1, 0], physics: { body: 'dynamic' }, behaviors: [{ type: 'player' }, { type: 'health', health: 3, whenOut: 'respawn' }] }, graph(
    [['d', 'event.damaged'], ['c', 'act.changeVar', { name: 'hurt' }], ['r', 'event.respawn'], ['v', 'act.setVar', { name: 'respawned', value: 1 }]],
    ['d>c', 'd.amount>c.amount', 'r>v']));
  add('box', { name: 'Lamp', position: [6, 0.5, 0] }, graph([['w', 'event.switched'], ['on', 'act.color', { color: '#00ff00' }], ['off', 'act.color', { color: '#ff0000' }]], ['w.on>on', 'w.off>off']));
  add('box', { name: 'Pad', position: [-6, 0.1, -4], params: { width: 1.5, height: 0.2, depth: 1.5 } });
  add('sphere', { name: 'Ball', position: [6, 0.5, -6], params: { radius: 0.3 }, physics: { body: 'dynamic' } }, graph([['s', 'event.start'], ['t', 'game.teleport', { target: 'Pad' }]], ['s>t']));
  add('box', { name: 'Rules', position: [0, -5, 8], physics: { body: 'none' } }, graph([
    ['st', 'event.start'], ['gv', 'game.give', { item: 'gold' }], ['ac', 'game.activate', { name: 'Lamp', mode: 'on' }], ['td', 'game.timeOfDay', { hour: 20 }], ['fx', 'game.burst', { effect: 'confetti' }],
    ['k1', 'event.key', { key: '1' }], ['hurt', 'game.damage', { amount: 2 }], ['pl', 'val.player'],
    ['k2', 'event.key', { key: '2' }], ['heal', 'game.heal', { amount: 1 }], ['pl2', 'val.find', { name: 'Hero' }],
    ['k3', 'event.key', { key: '3' }], ['tk', 'game.take', { item: 'gold' }], ['if', 'logic.if'], ['has', 'val.hasItem', { item: 'gold' }], ['yes', 'act.setVar', { name: 'still', value: 'yes' }], ['no', 'act.setVar', { name: 'still', value: 'no' }],
    ['k4', 'event.key', { key: '4' }], ['off', 'game.activate', { name: 'Lamp', mode: 'on or off (flip)' }], ['lv', 'game.lives', { amount: 2 }], ['tm', 'game.time', { seconds: 5 }],
    ['ev', 'event.game', { event: 'an item is picked up' }], ['cnt', 'act.changeVar', { name: 'items' }],
    ['k5', 'event.key', { key: '5' }], ['out', 'game.damage', { amount: 5 }], ['pl3', 'val.player'],
  ], ['st>gv', 'gv>ac', 'ac>td', 'td>fx', 'k1>hurt', 'pl.value>hurt.target', 'k2>heal', 'pl2.value>heal.target', 'k3>tk', 'tk>if', 'has.value>if.cond', 'if.then>yes', 'if.else>no', 'k4>off', 'off>lv', 'lv>tm', 'ev>cnt', 'k5>out', 'pl3.value>out.target']));
  add('box', { name: 'Floor', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0] });
  s.objects = s.objects.filter((o) => o.name !== 'Ground');
  s.settings = { ...s.settings, env: 'daylight', lives: 3, timeLimit: 100 };
  return { html: await G.gameHTML(s, { assets: [], getBlob: async () => null }), warnings, empties };
});
check(!warnings.length && !empties.length, 'the game-piece blocks compile without warnings', { warnings, empties });
const p = await browser.newPage(); const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
const G2 = (fn) => p.evaluate(fn);
await p.setContent(html); await p.waitForFunction(() => window.game?.time.elapsed > 0.6, null, { timeout: 30000, polling: 50 });
const a = await G2(() => { const g = window.game, f = (n) => g.sceneApi().find(n); const pad = f('Pad'); return { lamp: '#' + f('Lamp').object.material.color.getHexString(), items: g.state.items, gold: g.gameApi().has('gold'), hour: g.sceneApi().timeOfDay, ball: f('Ball').position.distanceTo(pad.position), ballAbove: f('Ball').position.y > pad.position.y }; });
check(a.gold && a.items === 1, '"Give an item" gives it, and "When something happens: an item is picked up" hears it', a);
check(a.lamp === '#00ff00', '"Switch something" on reaches "When a switch turns it on"', a.lamp);
check(Math.abs(a.hour - 20) < 0.2, '"Set time of day" changes the time of day', a.hour);
check(a.ball < 1.2 && a.ballAbove, '"Teleport to" moves it onto the pad', a);
await p.bringToFront(); await p.click('canvas');
const tick = async (s = 0.15) => { const t0 = await G2(() => window.game.time.elapsed); await p.waitForFunction((t) => window.game.time.elapsed > t, t0 + s, { timeout: 30000, polling: 30 }); };
await p.keyboard.press('1'); await tick();
const b = await G2(() => ({ hp: window.game.sceneApi().find('Hero').health, hurt: window.game.state.hurt }));
check(b.hp === 1 && b.hurt === 2, '"Hurt" (the player) takes health, and "When it gets hurt" knows how much', b);
await G2(() => { window.game.sceneApi().find('Hero').makeInvincible(0); });
await p.keyboard.press('2'); await tick();
const c = await G2(() => window.game.sceneApi().find('Hero').health);
check(c === 2, '"Heal" (an object by name) gives health back', c);
await p.keyboard.press('3'); await tick();
const d = await G2(() => ({ still: window.game.state.still, gold: window.game.gameApi().has('gold') }));
check(d.still === 'no' && !d.gold, '"Use up an item" takes it, and "Has the item?" sees it is gone', d);
await p.keyboard.press('4'); await tick();
const e = await G2(() => ({ lamp: '#' + window.game.sceneApi().find('Lamp').object.material.color.getHexString(), lives: window.game.gameApi().lives, left: window.game.gameApi().timeLeft }));
check(e.lamp === '#ff0000', 'flipping a switch reaches "When a switch turns it off"', e.lamp);
check(e.lives === 5 && e.left > 100, '"Change lives by" and "Add time" change the lives and the clock', e);
await G2(() => { window.game.sceneApi().find('Hero').makeInvincible(0); });
await p.keyboard.press('5'); await tick(0.4);
const f = await G2(() => ({ respawned: window.game.state.respawned, lives: window.game.gameApi().lives, hp: window.game.sceneApi().find('Hero').health }));
check(f.respawned === 1 && f.lives === 4 && f.hp === 3, 'running out of health respawns the player: "When I respawn" runs and a life is used', f);
const errs = await G2(() => window.game.errors || []);
check(!logs.length && !errs.length, 'game blocks: no errors', { logs, errs });
await p.close();
}

/* ---------------- Graphics: quality levels, looks, time of day, shadows, water, particles ---------------- */
// Average brightness and saturation of the game's canvas.
const measure = (p) => p.G(() => { const g = window.game; g.pipeline.render(0); const c = g.canvas; const o = document.createElement('canvas'); o.width = 64; o.height = 40; const x = o.getContext('2d'); x.drawImage(c, 0, 0, 64, 40); const d = x.getImageData(0, 0, 64, 40).data; let L = 0, S = 0, edge = 0, mid = 0; for (let i = 0; i < d.length; i += 4) { const r = d[i], gg = d[i + 1], b = d[i + 2]; const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); L += (r + gg + b) / 3; S += mx - mn; const px = (i / 4) % 64, py = Math.floor(i / 4 / 64); const e = (px < 6 || px > 57) && (py < 4 || py > 35); if (e) edge += (r + gg + b) / 3; if (px > 24 && px < 40 && py > 14 && py < 26) mid += (r + gg + b) / 3; } const n = d.length / 4; return { L: L / n, S: S / n, edge: edge / (4 * 6 * 4), mid: mid / (15 * 11) }; });

if (want('quality')) {
  const p = await run('quality', (B, R, s) => {
    s.settings.env = 'daylight';
    s.objects.push(R('box', { name: 'Crate', position: [0, 0.5, 0] }));
    s.objects.push(R('sphere', { name: 'Ball', position: [2, 0.6, 1] }));
  });
  const a = await p.G(() => ({ q: window.game.qualityName, auto: window.game.autoQuality, passes: window.game.pipeline.passes, pr: window.game.renderer.getPixelRatio() }));
  check(a.q === 'low' && a.auto, 'automatic quality picks Low on a software renderer', a);
  check(a.passes.length === 0, 'Low quality draws straight to the screen (no extra passes)', a);
  for (const q of ['medium', 'high', 'ultra']) {
    await p.G((q) => window.game.setQuality(q), q); await p.waitForTimeout(400);
    const r = await p.G(() => ({ q: window.game.qualityName, passes: window.game.pipeline.passes, map: window.game.scene.getObjectByProperty('isDirectionalLight', true)?.shadow.mapSize.x, soft: window.game.renderer.shadowMap.type }));
    const okPasses = q === 'medium' ? r.passes.join() === 'smaa' : r.passes.join() === 'ao,smaa';
    check(r.q === q && okPasses, `${q} quality: ${r.passes.join(', ')}`, r);
    if (q === 'ultra') check(r.map === 4096 && r.soft === 2, 'Ultra uses bigger, soft shadow maps', r);
    await shot(p, `q-${q}.png`);
  }
  await p.G(() => window.game.setQuality('auto'));
  check(await p.G(() => window.game.qualityName === 'low' && window.game.autoQuality), 'back to Automatic');
  check(!p.logs.length, 'quality: no errors', p.logs); await p.close();
}

if (want('looks')) {
  const p = await run('looks', (B, R, s) => {
    s.settings.env = 'daylight';
    s.objects.push(R('box', { name: 'Red', position: [-1, 0.5, 0], color: '#e04040' }));
    s.objects.push(R('box', { name: 'Green', position: [0.4, 0.5, 0], color: '#40c050' }));
    s.objects.push(R('box', { name: 'Blue', position: [1.8, 0.5, 0], color: '#4060e0' }));
  });
  await p.until(0.3);
  const base = await measure(p);
  const res = {};
  for (const look of ['vivid', 'noir', 'moody', 'warm', 'film', 'pixel', 'dreamy']) {
    await p.G((l) => { window.game.sceneApi().look = l; }, look); await p.waitForTimeout(250);
    res[look] = { ...(await measure(p)), passes: await p.G(() => window.game.pipeline.passes) };
    await shot(p, `look-${look}.png`);
  }
  check(res.vivid.S > base.S * 1.1, 'Vivid is more colorful', { base, vivid: res.vivid });
  check(res.noir.S < 3, 'Black and white has no color', res.noir);
  check(res.moody.edge < base.edge * 0.85 && res.moody.passes.includes('grade'), 'Moody darkens the edges', { base, moody: res.moody });
  check(res.pixel.passes.includes('pixel'), 'Pixel art look', res.pixel);
  check(res.dreamy.passes.includes('bloom'), 'Dreamy adds a glow', res.dreamy);
  await p.G(() => { window.game.sceneApi().look = 'natural'; });
  const back = await measure(p); check(Math.abs(back.S - base.S) < 2 && (await p.G(() => window.game.pipeline.passes.length)) === 0, 'back to Natural', { base, back });
  check(!p.logs.length, 'looks: no errors', p.logs); await p.close();
}

if (want('time')) {
  const p = await run('time', (B, R, s) => {
    s.settings.env = 'daylight'; s.settings.timeOfDay = 12;
    s.objects.push(R('box', { name: 'Crate', position: [0, 0.5, 0] }));
  });
  const a = await p.G(() => { const g = window.game; const sun = g.scene.getObjectByProperty('isDirectionalLight', true); return { t: g.timeOfDay, timed: g.env.timed, el: g.env.sun.elevation, I: sun.intensity, api: g.sceneApi().timeOfDay }; });
  check(a.timed && Math.abs(a.el - 62) < 1 && a.I > 1, 'noon: the sun is high and bright', a);
  const noon = await measure(p);
  await p.G(() => { window.game.sceneApi().timeOfDay = 23; });
  await p.waitForTimeout(300);
  const b = await p.G(() => { const g = window.game; const sun = g.scene.getObjectByProperty('isDirectionalLight', true); const stars = g.scene.children.find((c) => c.isPoints && c.userData.envHelper); return { el: g.env.sun.elevation, I: sun.intensity, color: sun.color.getHexString(), stars: stars?.visible && stars.material.opacity, sunY: sun.userData.sunDir?.y }; });
  const night = await measure(p);
  await shot(p, `night.png`);
  check(b.el < -30 && b.I < 0.5 && b.stars > 0.9 && b.sunY > 0, 'night: dim moonlight from above and stars', b);
  check(night.L < noon.L * 0.6, 'night is darker than noon', { noon, night });
  await p.G(() => { window.game.sceneApi().timeOfDay = 17.8; }); await p.waitForTimeout(300);
  const c = await p.G(() => { const sun = window.game.scene.getObjectByProperty('isDirectionalLight', true); return { el: window.game.env.sun.elevation, color: sun.color.getHSL({}), I: sun.intensity }; });
  await shot(p, `sunset.png`);
  check(c.el > 0 && c.el < 8 && c.color.h < 0.15 && c.I > 0.05, 'sunset: the sun is low and orange', c);
  // A day passing by itself
  await p.G(() => { window.game.sceneApi().timeOfDay = 6; window.game.sceneApi().dayLength = 0.05; });
  const t0 = await p.G(() => window.game.timeOfDay); await p.waitForTimeout(800); const t1 = await p.G(() => window.game.timeOfDay);
  check(t1 > t0 + 1, 'time passes when a day has a length', { t0, t1 });
  check(!p.logs.length, 'time: no errors', p.logs); await p.close();
}

if (want('shadows')) {
  const p = await run('shadows', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground');
    s.objects.push(R('box', { name: 'Ground', params: { width: 400, height: 1, depth: 400 }, position: [0, -0.5, 0] }));
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', speed: 6, jump: 7, camera: 'follow' }] } }));
    for (let i = 0; i < 8; i++) s.objects.push(R('box', { name: 'Post' + i, params: { width: 0.5, height: 3, depth: 0.5 }, position: [60 + i * 3, 1.5, 0] }));
  });
  await p.until(0.5);
  const a = await p.G(() => { const g = window.game; const sun = g.scene.getObjectByProperty('isDirectionalLight', true); return { items: g.shadowFollow.items.length, target: sun.target.position.toArray() }; });
  check(a.items === 1 && Math.hypot(a.target[0], a.target[2]) < 1, 'the sun\'s shadows center on the player', a);
  await p.G(() => { const h = window.game.sceneApi().find('Hero'); h.position.set(66, 1, 0); });
  await p.waitForTimeout(500);
  const b = await p.G(() => { const g = window.game; const sun = g.scene.getObjectByProperty('isDirectionalLight', true); const h = g.sceneApi().find('Hero'); return { target: sun.target.position.toArray(), hero: h.position.toArray() }; });
  check(Math.abs(b.target[0] - b.hero[0]) < 1.5, 'and follow the player far from the start', b);
  await shot(p, `far-shadows.png`);
  check(!p.logs.length, 'shadows: no errors', p.logs); await p.close();
}


if (want('water')) {
  const p = await run('water', (B, R, s) => {
    s.settings.env = 'daylight';
    s.objects = s.objects.filter((o) => o.name !== 'Ground');
    s.objects.push(R('box', { name: 'Floor', params: { width: 40, height: 1, depth: 40 }, position: [0, -4.5, 0] }));
    s.objects.push(B.newRecord('water', { name: 'Lake', position: [0, 0, 0], params: { width: 30, depth: 30 } }));
    s.objects.push(R('box', { name: 'Crate', position: [0, 3, 0], extra: { physics: { body: 'dynamic', mass: 2 } } }));
    s.objects.push(R('box', { name: 'Anchor', position: [3, 3, 0], extra: { physics: { body: 'dynamic', mass: 2, floats: 0.3 } } }));
    s.objects.push(R('sphere', { name: 'Ball', params: { radius: 0.4 }, position: [-3, 6, 0], extra: { physics: { body: 'dynamic' } } }));
  });
  const k = await p.G(() => ({ lake: window.game.sceneApi().find('Lake').physics, waters: window.game.waters.length }));
  check(k.lake === 'trigger' && k.waters === 1, 'water is a trigger area (not solid) that the game knows about', k);
  await p.until(1.0);
  const splash = await p.G(() => window.game.emitters.filter((e) => e.temporary).length);
  await p.until(6);
  const r = await p.G(() => { const f = (n) => window.game.sceneApi().find(n); return { crate: f('Crate').position.y, wet: f('Crate').inWater, anchor: f('Anchor').position.y, ball: f('Ball').position.y, vy: f('Crate').velocity.y }; });
  check(r.crate > -0.6 && r.crate < 0.4 && Math.abs(r.vy) < 0.6 && r.wet > 0, 'a crate falls in and floats at the surface', r);
  check(r.anchor < -2.5, 'something set to sink goes to the bottom', r);
  check(r.ball > -0.6 && r.ball < 0.5, 'a ball floats too', r);
  check(splash >= 1, 'falling in makes a splash', splash);
  const mat = await p.G(() => { const m = window.game.sceneApi().find('Lake').object.material; return { water: !!m.userData.water, transparent: m.transparent, physical: !!m.isMeshPhysicalMaterial }; });
  check(mat.water && mat.transparent && !mat.physical, 'the water material is the moving kind (not glass)', mat);
  await p.G(() => window.game.setQuality('high'));
  await p.waitForTimeout(400); await shot(p, `water.png`);
  check(!p.logs.length, 'water: no errors', p.logs); await p.close();
}

if (want('particles')) {
  const p = await run('particles', (B, R, s) => {
    s.settings.env = 'night';
    s.objects.push(B.newRecord('fire', { name: 'Campfire', position: [0, 0.1, 0] }));
    s.objects.push(B.newRecord('smoke', { name: 'Smoke', position: [0, 1.2, 0] }));
    s.objects.push(B.newRecord('snow', { name: 'Snow' }));
    s.objects.push(B.newRecord('sparks', { name: 'Sparks', position: [3, 0.5, 0] }));
    s.objects.push(R('box', { name: 'Kart', position: [-4, 0.5, 0], extra: { behaviors: [{ type: 'patrol', axis: 'x', distance: 3, speed: 3 }] } }));
  });
  await p.until(1.2);
  const a = await p.G(() => { const g = window.game; const live = (em) => { const b = em.points.geometry.attributes.aBirth.array; const L = em.settings.life; let n = 0; for (const x of b) if (em.clock - x >= 0 && em.clock - x <= L) n++; return n; }; const f = (n) => g.sceneApi().find(n); return { n: g.emitters.length, fire: live(f('Campfire').particles), smoke: live(f('Smoke').particles), snow: live(f('Snow').particles), snowY: f('Snow').position.y, camY: g.camera.position.y, kinds: g.emitters.map((e) => e.settings.preset) }; });
  check(a.n === 4, 'four effects run', a);
  check(a.fire > 40 && a.smoke > 25 && a.snow > 500, 'they are full from the start (warmed up) and keep going', a);
  check(Math.abs(a.snowY - (a.camY + 10)) < 0.5, 'snow stays over the camera', a);
  await p.G(() => { const s = window.game.sceneApi(); s.find('Campfire').particles.stop(); s.burst('confetti', [0, 2, 0], { count: 60 }); s.explode([5, 0.5, 4], { radius: 4 }); });
  const b = await p.G(() => window.game.emitters.filter((e) => e.temporary).map((e) => e.settings.preset));
  check(b.includes('confetti') && b.includes('explosion') && b.includes('puff') && b.includes('sparks'), 'bursts and explosions show effects', b);
  await p.waitForTimeout(250); await shot(p, `particles.png`);
  await p.until((await p.G(() => window.game.time.elapsed)) + 4);
  const c = await p.G(() => { const g = window.game; const em = g.sceneApi().find('Campfire').particles; const b = em.points.geometry.attributes.aBirth.array; let n = 0; for (const x of b) if (em.clock - x >= 0 && em.clock - x <= em.settings.life) n++; return { temp: g.emitters.filter((e) => e.temporary).length, fire: n }; });
  check(c.temp === 0, 'finished one-off effects are cleaned up', c);
  check(c.fire === 0, 'a stopped effect empties out', c);
  check(!p.logs.length, 'particles: no errors', p.logs); await p.close();
}

if (want('effects-editor')) {
  // The Add menu and the Effect panel in the engine editor.
  await page.evaluate(() => { const E = window.shell?.instance?.('engine'); window.__E = E; });
  const items = await page.evaluate(async () => {
    const btn = [...document.querySelectorAll('.se button, .se .btn')].find((b) => /^add$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
    if (!btn) return { err: 'no add button' };
    btn.click(); await new Promise((r) => setTimeout(r, 300));
    const fx = [...document.querySelectorAll('.menu-item, .dropdown .item, [role=menuitem]')].find((x) => /Effects & water/.test(x.textContent));
    if (!fx) return { err: 'no Effects item', menu: [...document.querySelectorAll('.menu-item, [role=menuitem]')].map((x) => x.textContent.trim()).slice(0, 30) };
    fx.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); fx.click(); await new Promise((r) => setTimeout(r, 300));
    const sub = [...document.querySelectorAll('.menu-item, [role=menuitem]')].map((x) => x.textContent.trim());
    const fire = [...document.querySelectorAll('.menu-item, [role=menuitem]')].find((x) => x.textContent.trim() === 'Fire');
    fire?.click(); await new Promise((r) => setTimeout(r, 500));
    return { sub: sub.filter((t) => /Fire|Smoke|Rain|Snow|Water/.test(t)), sec: [...document.querySelectorAll('.se-sec-h')].map((x) => x.textContent.trim()) };
  });
  check(items.sub?.includes('Fire') && items.sub?.includes('Water'), 'the Add menu has Effects & water', items);
  check(items.sec?.some((t) => t === 'Effect'), 'adding fire selects it and shows its Effect settings', items);
  const anim = await page.evaluate(async () => { const vp = document.querySelector('.se canvas'); await new Promise((r) => setTimeout(r, 600)); const st = [...document.querySelectorAll('.se-sec')].find((x) => x.querySelector('.se-sec-h')?.textContent.trim() === 'Effect'); return { sliders: st ? st.querySelectorAll('input[type=range]').length : 0 }; });
  check(anim.sliders >= 7, 'the Effect panel has its sliders', anim);
  await shot(page, `editor-fire.png`);
}


/* ---------------- Game systems: health, checkpoints, lives, keys, doors, switches, teleporters, crumbling, breaking, explosives, enemies, power-ups, rules, swimming ---------------- */
if (want('health')) {
  const p = await run('health', (B, R, s) => {
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', speed: 6, jump: 7, camera: 'fixed' }, { type: 'health', health: 3, whenOut: 'auto' }] } }));
    s.objects.push(R('box', { name: 'Lava', color: '#ff5500', params: { width: 2, height: 0.2, depth: 2 }, position: [5, 0.1, 0], extra: { behaviors: [{ type: 'hazard', damage: 1, message: 'Burnt' }] } }));
    s.objects.push(R('box', { name: 'Flag', params: { width: 1, height: 1, depth: 1 }, position: [-5, 0.5, 0], extra: { behaviors: [{ type: 'checkpoint', message: 'Checkpoint!' }] } }));
  });
  const H = (fn) => p.G(new Function(`const s = window.game.sceneApi(), g = window.game, hero = s.find('Hero'); ${fn}`));
  await p.until(0.5);
  const a = await H(`return { hp: hero.health, max: hero.maxHealth, hud: document.querySelector('.eg-hud')?.textContent || '' }`);
  check(a.hp === 3 && a.max === 3 && a.hud.includes('♥♥♥'), 'the Health behavior gives the player 3 hearts on screen', a);
  await H(`hero.position.set(5, 1, 0)`); let t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 0.4);
  const b = await H(`return { hp: hero.health, inv: hero.invincible }`);
  check(b.hp === 2 && b.inv, 'touching a hazard takes one heart, then the player is safe for a moment', b);
  t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 1.5);
  const c = await H(`return { hp: hero.health }`);
  check(c.hp === 1, 'still standing in it hurts again once the safe moment is over', c);
  await H(`hero.position.set(-5, 1, 0)`); t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 1.4);
  const d = await H(`return { cp: g.gameApi().checkpoint?.toArray(), glow: s.find('Flag').object.material.emissive.getHexString() }`);
  check(d.cp && Math.abs(d.cp[0] + 5) < 0.8 && d.glow === '3ddc84', 'touching a checkpoint saves it (and it lights up green)', d);
  await H(`hero.position.set(5, 1, 0)`); t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 0.5);
  const e = await H(`return { hp: hero.health, x: hero.position.x, ended: g.ended }`);
  check(!e.ended && e.hp === 3 && Math.abs(e.x + 5) < 1, 'out of health: back at the checkpoint with full health (not game over)', e);
  await H(`hero.position.set(0, -40, 0)`); t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 0.3);
  const f = await H(`return { x: hero.position.x, y: hero.position.y, ended: g.ended }`);
  check(!f.ended && Math.abs(f.x + 5) < 1 && f.y > 0, 'falling off the world also goes back to the checkpoint', f);
  check(!p.logs.length, 'health: no errors', p.logs); await shot(p, 'health.png'); await p.close();

  const q = await run('lives', (B, R, s) => { s.settings.lives = 2; s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'fixed' }] } })); });
  await q.until(0.4);
  const l1 = await q.G(() => ({ lives: window.game.gameApi().lives, hud: document.querySelector('.eg-hud')?.textContent || '' }));
  await q.G(() => { window.game.sceneApi().find('Hero').position.set(0, -40, 0); }); let tq = await q.G(() => window.game.time.elapsed); await q.until(tq + 0.3);
  const l2 = await q.G(() => { const h = window.game.sceneApi().find('Hero'); return { lives: window.game.gameApi().lives, x: h.position.x, y: h.position.y, z: h.position.z, ended: window.game.ended }; });
  await q.G(() => { window.game.sceneApi().find('Hero').position.set(0, -40, 0); }); await q.waitForFunction(() => window.game.ended, null, { timeout: 10000 }).catch(() => {});
  const l3 = await q.G(() => ({ lives: window.game.gameApi().lives, ended: window.game.ended, panel: document.querySelector('.eg-panel h1')?.textContent }));
  check(l1.lives === 2 && l1.hud.includes('♥ 2'), 'Lives in the Game settings start the game with 2 lives', l1);
  check(l2.lives === 1 && !l2.ended && Math.abs(l2.x) < 0.5 && l2.y > 0 && Math.abs(l2.z) < 0.5, 'a fall costs a life and starts again where the player began', l2);
  check(l3.lives === 0 && l3.ended && /lives/i.test(l3.panel || ''), 'out of lives: game over', l3);
  check(!q.logs.length, 'lives: no errors', q.logs); await q.close();
}

if (want('doors')) {
  const p = await run('doors', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground'); s.objects.push(R('box', { name: 'Ground', params: { width: 40, height: 1, depth: 40 }, position: [0, -0.5, 0] }));
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, -2], extra: { behaviors: [{ type: 'player', speed: 5, camera: 'fixed' }] } }));
    s.objects.push(R('box', { name: 'Gold key', color: '#ffcc00', params: { width: 0.4, height: 0.4, depth: 0.4 }, position: [3, 0.5, 4], extra: { behaviors: [{ type: 'key', name: 'gold' }] } }));
    s.objects.push(R('box', { name: 'Door', params: { width: 2, height: 3, depth: 0.3 }, position: [0, 1.5, -5], extra: { behaviors: [{ type: 'door', key: 'gold', opens: 'up', message: 'Locked' }] } }));
    s.objects.push(R('box', { name: 'Gate', params: { width: 2, height: 3, depth: 0.3 }, position: [8, 1.5, -5], extra: { behaviors: [{ type: 'door', key: '', opens: 'up' }] } }));
    s.objects.push(R('box', { name: 'Plate', color: '#888888', params: { width: 1.6, height: 0.2, depth: 1.6 }, position: [8, 0.1, 0], extra: { behaviors: [{ type: 'switch', target: 'Gate', press: 'step', action: 'hold' }] } }));
    s.objects.push(R('box', { name: 'Crate', params: { width: 0.8, height: 0.8, depth: 0.8 }, position: [8, 0.5, 5], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('box', { name: 'Pad', color: '#8a5cff', params: { width: 1.6, height: 0.2, depth: 1.6 }, position: [-6, 0.1, 0], extra: { behaviors: [{ type: 'teleporter', target: 'Exit' }] } }));
    s.objects.push(R('box', { name: 'Exit', params: { width: 1, height: 0.2, depth: 1 }, position: [-6, 0.1, 10] }));
    s.objects.push(R('box', { name: 'Bridge', color: '#8b5a2b', params: { width: 2, height: 0.3, depth: 2 }, position: [14, 3, 0], extra: { behaviors: [{ type: 'crumble', delay: 0.4, comesBack: 2 }] } }));
  });
  const G = (fn) => p.G(new Function(`const s = window.game.sceneApi(), g = window.game; ${fn}`));
  const wait = async (sec) => { const t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + sec); };
  await p.until(0.4); await p.bringToFront();
  await p.keyboard.down('w'); await wait(1.0); await p.keyboard.up('w');
  const a = await G(`return { door: s.find('Door').position.y, hero: s.find('Hero').position.z, msg: [...document.querySelectorAll('.eg-msg')].map((x) => x.textContent) }`);
  check(Math.abs(a.door - 1.5) < 0.01 && a.hero > -4.8 && a.msg.includes('Locked'), 'a locked door stops the player and says why', a);
  await G(`s.find('Hero').position.set(3, 1, 4)`); await wait(0.4);
  const b = await G(`return { has: g.gameApi().has('gold'), key: !!s.find('Gold key'), hud: document.querySelector('.eg-hud')?.textContent || '' }`);
  check(b.has && !b.key && /Keys: gold/.test(b.hud), 'picking up the key puts it in the inventory (and on screen)', b);
  await G(`s.find('Hero').position.set(0, 1, -3)`); await wait(0.3); await p.keyboard.down('w'); await wait(0.6); await p.keyboard.up('w'); await wait(1.0);
  const c = await G(`return { door: s.find('Door').position.y, has: g.gameApi().has('gold') }`);
  check(c.door > 4 && !c.has, 'with the key the door slides up out of the way (and uses the key)', c);
  await G(`s.find('Crate').position.set(8, 1, 0)`); await wait(1.4);
  const d = await G(`return { gate: s.find('Gate').position.y, plate: s.find('Plate').object.material.emissive.getHexString() }`);
  check(d.gate > 4 && d.plate === '3ddc84', 'a crate on the pressure plate holds the gate open', d);
  await G(`s.find('Crate').position.set(8, 1, 5)`); await wait(1.4);
  const e = await G(`return { gate: s.find('Gate').position.y }`);
  check(Math.abs(e.gate - 1.5) < 0.05, 'taking the crate off closes the gate again', e);
  await G(`s.find('Hero').position.set(-6, 1, 0)`); await wait(0.5);
  const f = await G(`const h = s.find('Hero'); return { x: h.position.x, z: h.position.z }`);
  check(Math.abs(f.x + 6) < 0.6 && Math.abs(f.z - 10) < 0.6, 'the teleporter sends the player to its target', f);
  await G(`s.find('Hero').position.set(14, 4.5, 0)`); await wait(1.3);
  const g1 = await G(`return { y: s.find('Bridge').position.y, kind: s.find('Bridge').body.type }`);
  await wait(2.4);
  const g2 = await G(`return { y: s.find('Bridge').position.y, kind: s.find('Bridge').body.type }`);
  check(g1.y < 2.6 && g1.kind === 'dynamic', 'a crumbling bridge shakes, then falls when stepped on', g1);
  check(Math.abs(g2.y - 3) < 0.01 && g2.kind === 'static', 'and comes back after a while', g2);
  check(!p.logs.length, 'doors: no errors', p.logs); await shot(p, 'doors.png'); await p.close();
}

if (want('combat')) {
  const p = await run('combat', (B, R, s) => {
    s.objects = s.objects.filter((o) => o.name !== 'Ground'); s.objects.push(R('box', { name: 'Ground', params: { width: 40, height: 1, depth: 40 }, position: [0, -0.5, 0] }));
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 12], extra: { behaviors: [{ type: 'player', camera: 'fixed' }, { type: 'health', health: 3 }] } }));
    s.objects.push(R('box', { name: 'Crate', color: '#a8743f', position: [-4, 0.5, 0], extra: { behaviors: [{ type: 'breakable', strength: 6, pieces: 8, points: 2 }] } }));
    s.objects.push(R('sphere', { name: 'Ball', params: { radius: 0.35 }, position: [-4, 0.5, 5], extra: { physics: { body: 'dynamic' } } }));
    s.objects.push(R('cylinder', { name: 'Barrel 1', color: '#d33', params: { radiusTop: 0.4, radiusBottom: 0.4, height: 1.1 }, position: [4, 0.55, 0], extra: { behaviors: [{ type: 'explosive', radius: 5, force: 10, damage: 2 }] } }));
    s.objects.push(R('cylinder', { name: 'Barrel 2', color: '#d33', params: { radiusTop: 0.4, radiusBottom: 0.4, height: 1.1 }, position: [6.5, 0.55, 0], extra: { behaviors: [{ type: 'explosive', radius: 5, force: 10, damage: 2 }] } }));
    s.objects.push(R('capsule', { name: 'Grunt', position: [4, 1, -3], extra: { behaviors: [{ type: 'enemy', range: 0, health: 5, points: 5 }] } }));
    s.objects.push(R('capsule', { name: 'Stompy', position: [-10, 1, -8], extra: { behaviors: [{ type: 'enemy', range: 0, health: 1, points: 7 }] } }));
    s.objects.push(R('capsule', { name: 'Target', position: [10, 1, -8], extra: { behaviors: [{ type: 'enemy', range: 0, health: 3 }] } }));
    s.objects.push(R('box', { name: 'Medkit', color: '#ff4466', params: { width: 0.5, height: 0.5, depth: 0.5 }, position: [-12, 0.4, 12], extra: { behaviors: [{ type: 'powerup', kind: 'heal', amount: 1 }] } }));
    s.objects.push(R('box', { name: 'Boots', color: '#44ddff', params: { width: 0.5, height: 0.5, depth: 0.5 }, position: [-14, 0.4, 12], extra: { behaviors: [{ type: 'powerup', kind: 'speed', seconds: 8 }] } }));
  });
  const G = (fn) => p.G(new Function(`const s = window.game.sceneApi(), g = window.game; ${fn}`));
  const wait = async (sec) => { const t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + sec); };
  await p.until(0.5);
  await G(`s.find('Ball').body.velocity.set(0, 0, -14)`); await wait(0.8);
  const a = await G(`return { crate: !!s.find('Crate'), pieces: g.entities.filter((e) => e.alive && e.name === 'Crate piece').length, score: g.gameApi().score }`);
  check(!a.crate && a.pieces === 8 && a.score === 2, 'a fast ball breaks the crate into pieces (and scores)', a);
  await wait(3.8);
  const a2 = await G(`return { pieces: g.entities.filter((e) => e.alive && e.name === 'Crate piece').length }`);
  check(a2.pieces === 0, 'the pieces fade away after a few seconds', a2);
  await G(`s.find('Barrel 1').damage(1)`); await wait(0.6);
  const b = await G(`return { b1: !!s.find('Barrel 1'), b2: !!s.find('Barrel 2'), grunt: s.find('Grunt')?.health ?? 0 }`);
  check(!b.b1 && !b.b2, 'a hit barrel explodes and sets off the barrel next to it', b);
  check(b.grunt < 5, 'the blast hurts the enemy nearby', b);
  await G(`s.find('Hero').position.set(-10, 3.4, -8)`); await wait(1.0);
  const c = await G(`return { stompy: !!s.find('Stompy'), score: g.gameApi().score, hp: s.find('Hero').health }`);
  check(!c.stompy && c.score >= 9 && c.hp === 3, 'jumping on an enemy defeats it (and scores) without getting hurt', c);
  await G(`const t = s.find('Target'); const b = s.spawn('sphere', { position: [10, 1, -6], params: { radius: 0.15 }, physics: 'dynamic', tags: ['bullet'], name: 'Bullet' }); b.body.gravityScale = 0; b.body.velocity.set(0, 0, -20);`); await wait(0.5);
  const d = await G(`return { hp: s.find('Target')?.health, bullets: g.entities.filter((e) => e.alive && e.has('bullet')).length }`);
  check(d.hp === 2 && d.bullets === 0, 'a bullet hurts an enemy and is used up', d);
  await G(`s.find('Hero').position.set(-6, 1, 16); s.spawn('Grunt', { position: [-4.5, 1, 12] })`); await wait(0.3);
  await G(`s.find('Hero').position.set(-5.1, 1, 12)`); await wait(1.0);
  const e1 = await G(`return { hp: s.find('Hero').health }`);
  check(e1.hp < 3, 'touching an enemy hurts the player', e1);
  await G(`s.find('Hero').position.set(-12, 1, 12)`); await wait(0.4);
  const f = await G(`const h = s.find('Hero'); return { hp: h.health, medkit: !!s.find('Medkit') }`);
  check(!f.medkit && f.hp === e1.hp + 1, 'a health power-up gives a heart back', { e1, f });
  await G(`s.find('Hero').position.set(-14, 1, 12)`); await wait(0.4);
  const g2 = await G(`const h = s.find('Hero'); return { boost: h._boosts?.speed?.k, boots: !!s.find('Boots') }`);
  check(!g2.boots && g2.boost === 1.6, 'a speed power-up makes the player faster for a while', g2);
  check(!p.logs.length, 'combat: no errors', p.logs); await shot(p, 'combat.png'); await p.close();
}

if (want('rules')) {
  const p = await run('rules', (B, R, s) => { s.settings.timeLimit = 2; s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'fixed' }] } })); });
  await p.until(0.3);
  const a = await p.G(() => document.querySelector('.eg-hud')?.textContent || '');
  await p.waitForFunction(() => window.game.ended, null, { timeout: 15000 }).catch(() => {});
  const b = await p.G(() => ({ ended: window.game.ended, elapsed: window.game.time.elapsed, panel: document.querySelector('.eg-panel h1')?.textContent }));
  check(/0:0[12]/.test(a) && b.ended && b.elapsed > 1.9 && b.elapsed < 2.3 && /time/i.test(b.panel || ''), 'a time limit counts down on screen and ends the game', { a, b });
  await p.close();
  const q = await run('collect', (B, R, s) => {
    s.settings.winWhenCollected = true;
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'fixed' }] } }));
    s.objects.push(R('sphere', { name: 'Coin', params: { radius: 0.3 }, position: [4, 0.5, 0], extra: { behaviors: [{ type: 'collectible', points: 1 }] } }));
  });
  await q.until(0.3); await q.G(() => { window.game.sceneApi().find('Hero').position.set(4, 1, 0); }); await q.waitForFunction(() => window.game.ended, null, { timeout: 10000 }).catch(() => {});
  const c = await q.G(() => ({ ended: window.game.ended, panel: document.querySelector('.eg-panel h1')?.textContent }));
  check(c.ended && /all/i.test(c.panel || ''), '“Win when everything is collected” wins after the last coin', c);
  check(!p.logs.length && !q.logs.length, 'rules: no errors', [...p.logs, ...q.logs]); await q.close();
}

if (want('swim')) {
  const p = await run('swim', (B, R, s) => {
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'fixed' }], physics: { floats: 0.85 } } }));
    s.objects.push(R('water', { name: 'Lake', params: { width: 20, depth: 20 }, position: [0, 3, 0] }));
  });
  await p.until(1.5);
  const a = await p.G(() => window.game.sceneApi().find('Hero').position.y);
  await p.bringToFront(); await p.keyboard.down('Space'); const t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 1.2); await p.keyboard.up('Space');
  const b = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, wet: window.game.sceneApi().find('Hero').inWater }));
  check(a < 1.4 && b.y > a + 0.8, 'in deep water the player sinks slowly, and holding Space swims up', { a, b });
  check(!p.logs.length, 'swim: no errors', p.logs); await p.close();
}

/* ---------------- Controls and progress: gamepad, on-screen touch controls, sounds placed in the world, saved progress ---------------- */
if (want('controls')) {
  const p = await run('controls', (B, R, s) => {
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', speed: 6, jump: 7, camera: 'third-person' }, { type: 'shooter' }] } }));
  });
  const wait = async (sec) => { const t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + sec); };
  await p.until(0.6);
  await p.G(() => { const btn = () => ({ pressed: false, value: 0 }); window.__pad = { id: 'Test pad', buttons: Array.from({ length: 17 }, btn), axes: [0, 0, 0, 0] }; navigator.getGamepads = () => [window.__pad]; });
  const a0 = await p.G(() => window.game.sceneApi().find('Hero').position.toArray());
  await p.G(() => { window.__pad.axes[0] = 1; }); await wait(0.6); await p.G(() => { window.__pad.axes[0] = 0; });
  const a1 = await p.G(() => window.game.sceneApi().find('Hero').position.toArray());
  check(Math.hypot(a1[0] - a0[0], a1[2] - a0[2]) > 1.5, 'the gamepad’s left stick moves the player', { a0, a1 });
  await wait(0.4); await p.G(() => { window.__pad.buttons[0].pressed = true; }); await wait(0.2);
  const j = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, vy: window.game.sceneApi().find('Hero').velocity.y }));
  await p.G(() => { window.__pad.buttons[0].pressed = false; });
  check(j.y > 1.2 || j.vy > 1, 'A jumps', j);
  await wait(0.8);
  const yaw0 = await p.G(() => window.game.camCtl.yaw); await p.G(() => { window.__pad.axes[2] = 1; }); await wait(0.5); await p.G(() => { window.__pad.axes[2] = 0; });
  const yaw1 = await p.G(() => window.game.camCtl.yaw);
  check(Math.abs(yaw1 - yaw0) > 0.3, 'the right stick turns the camera', { yaw0, yaw1 });
  const b0 = await p.G(() => window.game.entities.filter((e) => e.alive && e.has('bullet')).length);
  await p.G(() => { window.__pad.buttons[7].pressed = true; }); await wait(0.15); await p.G(() => { window.__pad.buttons[7].pressed = false; });
  const b1 = await p.G(() => window.game.entities.filter((e) => e.alive && e.has('bullet')).length);
  check(b1 === b0 + 1, 'the right trigger shoots (once per press)', { b0, b1 });
  await p.G(() => { navigator.getGamepads = () => []; });

  await p.G(() => window.game.showTouchControls());
  const ui = await p.G(() => ({ stick: !!document.querySelector('.eg-stick'), buttons: [...document.querySelectorAll('.eg-tbtn')].map((b) => b.textContent), touch: window.game.input.touch }));
  check(ui.stick && ui.buttons.join() === 'Jump,Shoot,Run' && ui.touch, 'on phones: a joystick and Jump, Shoot and Run buttons', ui);
  const ev = `(el, type, id, dx = 0) => { const r = el.getBoundingClientRect(); el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2, bubbles: true, cancelable: true })); }`;
  const ax = await p.G(`(${ev})(document.querySelector('.eg-stick'), 'pointerdown', 7); (${ev})(document.querySelector('.eg-stick'), 'pointermove', 7, 60); window.game.input.axis('horizontal')`);
  const ax2 = await p.G(`(${ev})(document.querySelector('.eg-stick'), 'pointerup', 7, 60); window.game.input.axis('horizontal')`);
  check(ax > 0.9 && ax2 === 0, 'dragging the joystick moves, letting go stops', { ax, ax2 });
  const jb = `[...document.querySelectorAll('.eg-tbtn')].find((x) => x.textContent === 'Jump')`, rb = `[...document.querySelectorAll('.eg-tbtn')].find((x) => x.textContent === 'Run')`;
  const k1 = await p.G(`(${ev})(${jb}, 'pointerdown', 8); window.game.input.key('space')`);
  const k2 = await p.G(`(${ev})(${jb}, 'pointerup', 8); window.game.input.key('space')`);
  const r1 = await p.G(`(${ev})(${rb}, 'pointerdown', 9); (${ev})(${rb}, 'pointerup', 9); window.game.input.key('shift')`);
  const r2 = await p.G(`(${ev})(${rb}, 'pointerdown', 9); (${ev})(${rb}, 'pointerup', 9); window.game.input.key('shift')`);
  check(k1 && !k2, 'holding Jump holds Space', { k1, k2 });
  check(r1 && !r2, 'Run switches running on and off', { r1, r2 });
  const added = await p.G(() => { window.game.input.touchButton('e', 'Use'); return [...document.querySelectorAll('.eg-tbtn')].map((b) => b.textContent); });
  check(added.includes('Use'), 'scripts can add their own on-screen buttons', added);

  const au = await p.G(() => new Promise((res) => { const a = window.game.audio; a.unlock(); a.sfx('hit', { at: [5, 1, 0] }); a.sfx('coin', { at: window.game.sceneApi().find('Hero'), volume: 0.5 }); a.volume = 0.5; setTimeout(() => { const L = a.context.listener; const c = window.game.camera.getWorldPosition(new window.__T.Vector3()); res({ vol: a.volume, lx: L.positionX ? L.positionX.value : c.x, lz: L.positionZ ? L.positionZ.value : c.z, cx: c.x, cz: c.z }); }, 250); }));
  check(au.vol === 0.5 && Math.abs(au.lx - au.cx) < 0.6 && Math.abs(au.lz - au.cz) < 0.6, 'sounds can be placed in the world, and the listener follows the camera', au);
  check(!p.logs.length, 'controls: no errors', p.logs); await shot(p, 'controls.png'); await p.close();
}

if (want('camera')) {
  const p = await run('camera', (B, R, s) => {
    s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'third-person' }] } }));
    s.objects.push(R('box', { name: 'Wall', params: { width: 10, height: 6, depth: 0.5 }, position: [0, 3, 2.2] }));
    s.objects.push(R('box', { name: 'Crate', params: { width: 1, height: 1, depth: 1 }, position: [-3, 0.5, 1], extra: { physics: { body: 'dynamic' } } }));
  });
  await p.until(1.5);
  const a = await p.G(() => ({ cam: window.game.camera.position.toArray(), hero: window.game.sceneApi().find('Hero').position.toArray() }));
  check(a.cam[2] < 1.95 && a.cam[2] > a.hero[2], 'a following camera stops in front of a wall instead of hiding the player behind it', a);
  await p.G(() => { window.game.sceneApi().find('Hero').position.set(0, 1, -8); });
  const t0 = await p.G(() => window.game.time.elapsed); await p.until(t0 + 1.5);
  const b = await p.G(() => ({ cam: window.game.camera.position.toArray(), hero: window.game.sceneApi().find('Hero').position.toArray(), want: window.game.camCtl.distance }));
  check(b.cam[2] - b.hero[2] > b.want * 0.7, 'away from the wall it goes back to its usual distance', b);
  check(!p.logs.length, 'camera: no errors', p.logs); await p.close();
}

if (want('save')) {
  const p = await run('save', (B, R, s) => { s.settings.saveBest = true; s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', camera: 'fixed' }] } })); });
  await p.until(0.3);
  const a = await p.G(() => {
    const g = window.game.gameApi(); g.save('level', 3); g.save({ coins: 12, name: 'Sam' });
    let bad = ''; try { g.save('fn', () => 1); } catch (e) { bad = e.message; }
    g.score = 5; const hud = document.querySelector('.eg-hud')?.textContent || '';
    const out = { level: g.load('level'), coins: g.load('coins'), missing: g.load('nope', 7), all: Object.keys(g.load()).sort().join(), bad, hud, best: g.load('best') };
    g.clearSave(); out.cleared = Object.keys(g.load()).length; return out;
  });
  check(a.level === 3 && a.coins === 12 && a.missing === 7 && a.all === 'best,coins,level,name', 'game.save and game.load keep numbers, words and objects', a);
  check(/keeps numbers/.test(a.bad), 'saving something that cannot be kept says what can', a.bad);
  check(/Best: 5/.test(a.hud) && a.best === 5, '“Remember the best score” shows and keeps the best', a.hud);
  check(a.cleared === 0, 'game.clearSave() forgets everything', a.cleared);
  check(!p.logs.length, 'save: no errors', p.logs); await p.close();

  // Inside Enterprise, progress saved while testing is still there the next time you press Play.
  await page.evaluate(async () => { const { shell } = await import('/src/core/shell.js'); const E = shell.instance('engine').editor; E.addScene(); E.addObject(window.__B.newRecord('capsule', { name: 'Hero', position: [0, 1, 0] }), { select: false }); E.select(null); });
  const playBtn = page.locator('button', { hasText: /^Play$/ }).first();
  const gameFrame = async () => { for (let i = 0; i < 100; i++) { const f = page.frames().find((x) => x !== page.mainFrame() && x.url() === 'about:srcdoc'); if (f && await f.evaluate(() => !!window.game?.physics && window.game.time.frame > 2).catch(() => false)) return f; await page.waitForTimeout(150); } return null; };
  await playBtn.click(); let f = await gameFrame();
  await f.evaluate(() => window.game.gameApi().save('level', 4)); await page.waitForTimeout(300);
  const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('enterprise.gameSave.')).map((k) => localStorage.getItem(k)));
  await page.locator('button', { hasText: /^Stop$/ }).first().click(); await page.waitForTimeout(300);
  await playBtn.click(); f = await gameFrame();
  const level = await f.evaluate(() => window.game.gameApi().load('level'));
  await page.locator('button', { hasText: /^Stop$/ }).first().click(); await page.waitForTimeout(300);
  check(stored.some((v) => v.includes('"level":4')) && level === 4, 'progress saved while testing is there the next time you press Play', { stored, level });
  const row = await page.evaluate(() => [...document.querySelectorAll('.se-sec')].map((x) => x.textContent).find((t) => /saved progress/i.test(t)) || '');
  await page.locator('.se-sec button', { hasText: 'Clear' }).first().click(); await page.waitForTimeout(200);
  const left = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('enterprise.gameSave.')).map((k) => localStorage.getItem(k)).filter((v) => v.includes('"level":4')).length);
  check(/1 value/.test(row) && left === 0, 'the Game settings show saved progress and can clear it', { row: row.slice(-120), left });
}

/* ---------------- Performance: instancing, shared spawns, dynamic resolution, Check performance ---------------- */
if (want('instancing')) {
  const make = (inst) => run('instancing', new Function('B', 'R', 's', `
    s.settings.instancing = ${inst};
    for (let i = 0; i < 15; i++) for (let j = 0; j < 14; j++) s.objects.push(R('box', { name: 'Brick ' + i + '-' + j, color: '#c0573e', params: { width: 0.9, height: 0.5, depth: 0.9 }, position: [i - 7, 0.25 + (j % 2) * 0.5, j - 7] }));
    s.objects.push(R('sphere', { name: 'Ball', position: [0, 4, 0], extra: { physics: { body: 'dynamic' } } }));
  `));
  const off = await make(false); await off.until(0.6);
  const a = await off.G(() => ({ calls: window.game.renderer.info.render.calls, groups: window.game.instGroups.length }));
  await off.close();
  const p = await make(true); await p.until(0.6);
  const b = await p.G(() => ({ calls: window.game.renderer.info.render.calls, groups: window.game.instGroups.length, count: window.game._instCount, bodies: window.game.physics.bodies.length }));
  check(b.groups === 1 && b.count === 210, '210 identical bricks are drawn together', b);
  check(b.calls < a.calls / 5, `far fewer draw calls (${a.calls} → ${b.calls})`, { a, b });
  check(b.bodies >= 212, 'every brick is still solid', b);
  const c = await p.G(async () => {
    const s = window.game.sceneApi(); const one = s.find('Brick 0-0'), two = s.find('Brick 1-0'), three = s.find('Brick 2-0'), four = s.find('Brick 3-0');
    one.position.y += 3; two.visible = false; three.destroy(); four.setColor('#00ff00');
    await new Promise((r) => setTimeout(r, 200));
    const g = window.game.instGroups[0]; const m = new window.__T.Matrix4(); const at = (e) => { const i = g.members.findIndex((x) => x.e === e); g.im.getMatrixAt(i, m); return new window.__T.Vector3().setFromMatrixPosition(m).y; };
    const sc = (e) => { const i = g.members.findIndex((x) => x.e === e); g.im.getMatrixAt(i, m); return new window.__T.Vector3().setFromMatrixScale(m).x; };
    return { moved: at(one), hidden: sc(two), gone: sc(three), recolored: sc(four), ownDraw: four.object.layers.mask, count: window.game._instCount };
  });
  check(c.moved > 3, 'moving a grouped brick moves its drawing', c);
  check(c.hidden === 0 && c.gone === 0, 'hiding or removing one hides its drawing', c);
  check(c.recolored === 0 && c.ownDraw === 1, 'recoloring one takes it out of the group and draws it on its own', c);
  await shot(p, 'instancing.png');
  check(!p.logs.length, 'instancing: no errors', p.logs); await p.close();
}

if (want('spawn')) {
  const p = await run('spawn', (B, R, s) => { s.objects.push(R('box', { name: 'Floor', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0] })); });
  const r = await p.G(async () => {
    const s = window.game.sceneApi(); const made = [];
    for (let i = 0; i < 40; i++) made.push(s.spawn('sphere', { position: [(i % 8) - 4, 2 + Math.floor(i / 8), 0], color: '#3388ff' }));
    const geos = new Set(made.map((e) => e.object.geometry)), mats = new Set(made.map((e) => e.object.material));
    made[0].destroy(); made[1].setEmissive('#ff0000', 2);
    await new Promise((res) => setTimeout(res, 300));
    return { geos: geos.size, mats: mats.size, alive: made.filter((e) => e.alive).length, attrs: !!made[5].object.geometry.attributes.position, sameEmissive: made[5].object.material.emissive.getHexString(), own: made[1].object.material.emissive.getHexString() };
  });
  check(r.geos === 1 && r.mats === 1, '40 spawned balls share one shape and one material', r);
  check(r.attrs && r.alive === 39, 'removing one leaves the others drawn', r);
  check(r.own === 'ff0000' && r.sameEmissive === '000000', 'making one glow does not change the others', r);
  check(!p.logs.length, 'spawn: no errors', p.logs); await p.close();
}

if (want('resolution')) {
  const p = await run('resolution', (B, R, s) => { s.objects.push(R('box', { name: 'Crate', position: [0, 0.5, 0] })); });
  await p.until(1.6);
  const r = await p.G(() => {
    const g = window.game; const base = g.renderer.getPixelRatio(); const seen = [];
    for (let k = 0; k < 8 * 30; k++) { g.watchSpeed(1 / 30); if (k % 30 === 29) seen.push(g.renderScale); } // 8 seconds at 30 frames a second
    const low = g.renderScale; const lowPR = g.renderer.getPixelRatio();
    for (let k = 0; k < 20 * 60; k++) g.watchSpeed(1 / 60); // then 20 smooth seconds
    return { base, low, lowPR, back: g.renderScale, seen, q: g.qualityName };
  });
  check(r.low <= 0.65 && Math.abs(r.lowPR - r.base * r.low) < 0.01, 'a slow game draws less sharply to keep up', r);
  check(r.back === 1, 'and sharpens back up when there is room', r);
  check(!p.logs.length, 'resolution: no errors', p.logs); await p.close();
}

if (want('perf-check')) {
  const r = await page.evaluate(async () => {
    const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('engine'); const E = inst.editor; const B = window.__B;
    E.addScene();
    for (let i = 0; i < 4; i++) E.addObject(B.newRecord('point', { name: 'Bulb ' + i, position: [i * 2, 3, 0] }), { select: false });
    await new Promise((res) => setTimeout(res, 400));
    const btn = [...document.querySelectorAll('.se button')].find((b) => /Check performance/.test(b.textContent));
    if (!btn) { E.select(null); await new Promise((res) => setTimeout(res, 300)); }
    const b2 = [...document.querySelectorAll('.se button')].find((b) => /Check performance/.test(b.textContent));
    if (!b2) return { err: 'no button' };
    b2.click(); await new Promise((res) => setTimeout(res, 300));
    const rows = [...document.querySelectorAll('.modal .en-perf')].map((x) => x.textContent.trim());
    const fix = [...document.querySelectorAll('.modal .en-perf button')].find((x) => /light bulb shadows/i.test(x.textContent)); fix?.click();
    await new Promise((res) => setTimeout(res, 300));
    const after = [...document.querySelectorAll('.modal .en-perf')].map((x) => x.textContent.trim());
    const bulbs = E.doc.objects.filter((o) => o.light?.kind === 'point').map((o) => o.light.castShadow);
    document.querySelector('.modal .modal-foot button')?.click();
    return { rows, after, bulbs };
  });
  check(r.rows?.[0]?.includes('triangles') && r.rows.some((x) => /light bulbs cast shadows/.test(x)), 'Check performance counts triangles and flags shadow-casting light bulbs', r);
  check(r.bulbs?.length >= 4 && r.bulbs.every((x) => x === false) && !r.after.some((x) => /light bulbs cast shadows/.test(x)), 'its quick fix turns their shadows off', r);
}

check(!errors.length, 'the editor page had no errors', errors.slice(0, 5));
console.log(fail.length ? `\n${fail.length} FAILED` : '\nALL PASSED');
await browser.close(); await srv.close(); process.exit(fail.length ? 1 : 0);
