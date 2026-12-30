// Tests Enterprise Engine games: real physics (stacking, tumbling, rolling, players, moving platforms, triggers, joints,
// cars, terrain and exact shapes, explosions), the physics blocks, every template, and the graphics (quality levels,
// looks, time of day, shadows that follow the player, water, particle effects, sun rays, haze, sharpening, background blur),
// controllers of every brand (pause menu, setup wizard, rumble, players), the on-screen controller and the Controls panel,
// imported animations, the editor layouts, 2D games (flat physics, sprites, tile maps, the 2D player, importing art), levels
// and title screens, and paths around walls (chasers, enemies, self.moveTo, scene.findPath, the Walk to blocks).
// Usage: node tools/test-engine.mjs [--shots dir] [--only 2d,levels,paths,stack,player,joints,car,shapes,boom,blocks,templates,quality,looks,time,shadows,water,particles,effects-editor,instancing,spawn,resolution,perf-check,health,doors,combat,rules,swim,gameblocks,controls,pads,gfx,controls-editor,camera,save,animation,layouts]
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
  const r = await p.evaluate(() => { const g = window.game; if (!g?.physics) return null; const pl = g.sceneApi().player; const dyn = g.physics.bodies.filter((b) => b.type === 'dynamic'); return { top2d: !!(g.is2D && g.view2D === 'top'), player: pl ? { name: pl.name, y: +pl.position.y.toFixed(2), ground: pl.onGround, upright: pl.body?.upright, tilt: Math.abs(pl.rotation.x) + Math.abs(pl.rotation.z), kind: pl.body?.kind } : null, bodies: g.physics.bodies.length, dynamic: dyn.length, kinds: [...new Set(g.physics.bodies.map((b) => b.kind))], fallen: g.is2D && g.view2D === 'top' ? [] : g.entities.filter((e) => e.alive && e.position.y < -5).map((e) => e.name), ms: +g.physics.stats.ms.toFixed(2), errors: (g.errors || []).slice(0, 3), over: g.over || null }; }).catch((e) => ({ err: e.message }));
  console.log(id, JSON.stringify(r));
  check(r && !r.err && !logs.length && !r.errors?.length, id + ': plays without errors', { logs, r });
  if (r?.player) check((r.player.ground || r.top2d) && r.player.tilt < 1e-6, id + (r.top2d ? ': the player stands upright (seen from above, nothing falls)' : ': the player stands on the ground, upright'), r.player);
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
    const okPasses = q === 'medium' ? r.passes.join() === 'smaa,sharpen' : r.passes.join() === 'ao,rays,smaa,sharpen'; // rays: the daylight sky has a sun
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


/* ---------------- Controllers: every brand, Nintendo letters, pause menu, setup wizard, rumble, players, phones ---------------- */
if (want('pads')) {
async function runPad(src, { vp = { width: 800, height: 480 }, touch = false, settings = {} } = {}) {
  const html = await page.evaluate(async ({ src, settings }) => { const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const s = B.newScene('Pad test'); Object.assign(s.settings, settings); const R = (k, o = {}) => { const r = B.newRecord(k, o); Object.assign(r, o.extra || {}); return r; }; new Function('B', 'R', 's', src)(B, R, s); return G.gameHTML(s, { assets: [], getBlob: async () => null }); }, { src, settings });
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch });
  const p = await ctx.newPage(); p.logs = []; p.on('pageerror', (e) => p.logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') p.logs.push(m.text()); });
  const fakes = () => {
    const btn = () => ({ pressed: false, value: 0, touched: false });
    window.__mk = (id, mapping = 'standard', nb = 17, na = 4) => { const rumbles = []; const gp = { id, index: 0, connected: true, mapping, buttons: Array.from({ length: nb }, btn), axes: new Array(na).fill(0), timestamp: 0, vibrationActuator: { effects: ['dual-rumble'], playEffect: (t, o) => { rumbles.push([t, o]); return Promise.resolve('complete'); } }, rumbles }; return gp; };
    window.__pads = []; navigator.getGamepads = () => window.__pads.map((p, i) => (p ? Object.assign(p, { index: i }) : null));
    window.__press = (i, b, on = true) => { const x = window.__pads[i].buttons[b]; x.pressed = on; x.value = on ? 1 : 0; };
  };
  await p.setContent(html); await p.waitForFunction(() => window.game?.physics && window.game.time.frame > 2, null, { timeout: 30000 });
  await p.evaluate(fakes);
  p.G = (fn, arg) => p.evaluate(fn, arg);
  p.wait = async (sec) => { await p.evaluate((s) => new Promise((r) => { const t0 = performance.now(); const f = () => (performance.now() - t0 > s * 1000 ? r() : requestAnimationFrame(f)); f(); }), sec); };
  p.ctx = ctx; return p;
}
const HERO = "s.objects.push(R('capsule', { name: 'Hero', position: [0, 1, 0], extra: { behaviors: [{ type: 'player', speed: 6, jump: 7, camera: 'third-person' }, { type: 'shooter' }] } }));";

/* ---- brands ---- */
const brands = [
  ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox', 'A', 'Xbox controller connected'],
  ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'playstation', '✕', 'PlayStation controller connected'],
  ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo', 'B', 'Nintendo controller connected'],
  ['054c-09cc-Wireless Controller', 'playstation', '✕'],
  ['Generic   USB  Joystick  (Vendor: 0079 Product: 0006)', 'generic', 'A'],
];
{
  const p = await runPad(HERO);
  for (const [id, fam, label] of brands) {
    await p.G((id) => { window.__pads = [window.__mk(id)]; }, id); await p.wait(0.25);
    const y0 = await p.G(() => window.game.sceneApi().find('Hero').position.y);
    await p.G(() => window.__press(0, 0)); await p.wait(0.2);
    const r = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, vy: window.game.sceneApi().find('Hero').velocity.y, fam: window.game.input.pad.type, glyph: window.game.input.glyph('jump').text, dev: window.game.input.device, name: window.game.input.pad.name }));
    await p.G(() => window.__press(0, 0, false)); await p.wait(1.6); // a jump lasts about 1.4 s: land before the next controller
    check(r.fam === fam && r.glyph === label && (r.y > y0 + 0.15 || r.vy > 1), `${fam} (${r.name}): the bottom button jumps and hints call it ${label}`, { r, y0 });
  }
  // Nintendo by letter: the button printed A (on the right) jumps
  await p.G(() => { window.__pads = [window.__mk('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')]; window.game.prefs.nintendo = 'letters'; }); await p.wait(0.3);
  const y0 = await p.G(() => window.game.sceneApi().find('Hero').position.y);
  await p.G(() => window.__press(0, 1)); await p.wait(0.2);
  const n = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, vy: window.game.sceneApi().find('Hero').velocity.y, glyph: window.game.input.glyph('jump').text, run: window.game.input.glyph('run').text }));
  await p.G(() => { window.__press(0, 1, false); window.game.prefs.nintendo = 'position'; });
  check((n.y > y0 + 0.15 || n.vy > 1) && n.glyph === 'A' && n.run === 'B', 'Nintendo "by letter": the A button (on the right) jumps, hints say A', { n, y0 });
  // svg glyphs
  const svg = await p.G(() => { window.__pads = [window.__mk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')]; return new Promise((r) => setTimeout(() => r(window.game.input.glyph('shoot').svg || ''), 200)); });
  check(svg.includes('<svg') && svg.includes('aria-label="Square"'), 'PlayStation hint pictures show the square for Shoot', svg.slice(0, 200));
  // rumble on getting hurt
  await p.G(() => { const h = window.game.sceneApi().find('Hero'); h.maxHealth = 3; h.health = 3; h.damage(1); });
  const rum = await p.G(() => window.__pads[0].rumbles.length);
  check(rum > 0, 'getting hurt rumbles the controller', rum);
  await p.G(() => { window.game.prefs.vibration = false; window.__pads[0].rumbles.length = 0; window.game.input.rumble(1, 0.2); });
  check((await p.G(() => window.__pads[0].rumbles.length)) === 0, 'Vibration off: no rumble', null);
  await p.G(() => { window.game.prefs.vibration = true; });
  // player 2
  await p.G(() => { window.__pads = [window.__mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), window.__mk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')]; window.__pads[1].axes[0] = 1; }); await p.wait(0.2);
  const p2 = await p.G(() => ({ ax: window.game.input.player(2).axis('horizontal'), type: window.game.input.player(2).type, p1: window.game.input.axis('horizontal'), pads: window.game.input.pads.length }));
  await p.G(() => window.__press(1, 0)); await p.wait(0.05);
  const p2b = await p.G(() => ({ jump2: window.game.input.player(2).action('jump'), jump1: window.game.input.action('jump') }));
  await p.G(() => { window.__press(1, 0, false); window.__pads[1].axes[0] = 0; });
  check(p2.ax > 0.9 && p2.type === 'playstation' && Math.abs(p2.p1) < 0.01 && p2.pads === 2 && p2b.jump2 && !p2b.jump1, 'player 2 has their own controller (stick and buttons)', { p2, p2b });
  // split screen: the second window takes the second controller
  await p.G(() => window.game.input._setSlot(1, 2)); await p.wait(0.1);
  const sl = await p.G(() => window.game.input.pad.type);
  await p.G(() => window.game.input._setSlot(0, 1));
  check(sl === 'playstation', 'split screen: player 2’s window uses the second controller', sl);

  /* ---- pause menu ---- */
  await p.G(() => { window.__pads = [window.__mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')]; }); await p.wait(0.2);
  await p.G(() => window.__press(0, 9)); await p.wait(0.15); await p.G(() => window.__press(0, 9, false)); await p.wait(0.1);
  const m1 = await p.G(() => ({ open: !!document.querySelector('.eg-menu'), paused: window.game.paused, items: [...document.querySelectorAll('.eg-mi')].map((x) => x.textContent), t: window.game.time.elapsed }));
  await p.wait(0.3); const t2 = await p.G(() => window.game.time.elapsed);
  check(m1.open && m1.paused && m1.items[0] === 'Resume' && Math.abs(t2 - m1.t) < 1e-6, 'Start opens the pause menu and the game stops', { m1, t2 });
  // d-pad down twice → Controls, A opens it
  for (let i = 0; i < 2; i++) { await p.G(() => window.__press(0, 13)); await p.wait(0.08); await p.G(() => window.__press(0, 13, false)); await p.wait(0.08); }
  await p.G(() => window.__press(0, 0)); await p.wait(0.1); await p.G(() => window.__press(0, 0, false)); await p.wait(0.1);
  const m2 = await p.G(() => ({ title: document.querySelector('.eg-menu h2')?.textContent, pic: !!document.querySelector('.eg-menu .eg-pad'), binds: document.querySelector('.eg-binds')?.textContent, foot: document.querySelector('.eg-foot')?.textContent }));
  check(m2.title === 'Controls' && m2.pic && /Jump/.test(m2.binds || '') && /Choose/.test(m2.foot || ''), 'the d-pad and A open Controls, with a picture of the controller', m2);
  if (SH) await p.screenshot({ path: SH + '/menu-controls-xbox.png' });
  await p.G(() => window.__press(0, 1)); await p.wait(0.1); await p.G(() => window.__press(0, 1, false)); await p.wait(0.1);
  const m3 = await p.G(() => document.querySelector('.eg-menu h2')?.textContent);
  await p.G(() => window.__press(0, 1)); await p.wait(0.1); await p.G(() => window.__press(0, 1, false)); await p.wait(0.1);
  const m4 = await p.G(() => ({ open: !!document.querySelector('.eg-menu'), paused: window.game.paused }));
  check(m3 !== 'Controls' && !m4.open && !m4.paused, 'B goes back, then closes the menu and the game goes on', { m3, m4 });
  await p.keyboard.press('Escape'); await p.wait(0.15);
  const k1 = await p.G(() => !!document.querySelector('.eg-menu'));
  await p.keyboard.press('Escape'); await p.wait(0.15);
  const k2 = await p.G(() => !!document.querySelector('.eg-menu'));
  check(k1 && !k2, 'Esc opens and closes it on a keyboard', { k1, k2 });
  // PlayStation controller: picture and footer use shapes
  await p.G(() => { window.__pads = [window.__mk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')]; }); await p.wait(0.2);
  await p.G(() => window.game.menu.open('controls')); await p.wait(0.15);
  const ps = await p.G(() => ({ sub: document.querySelector('.eg-sub')?.textContent, labels: [...document.querySelectorAll('.eg-menu svg.eg-glyph')].map((s) => s.getAttribute('aria-label')).slice(0, 20) }));
  check(/PlayStation/.test(ps.sub) && ps.labels.includes('Cross') && ps.labels.includes('Square'), 'with a PlayStation controller the menu shows ✕ and □', ps);
  if (SH) await p.screenshot({ path: SH + '/menu-controls-ps.png' });
  await p.G(() => window.game.menu.close());
  // Nintendo controller: confirm is A (right button) by position
  await p.G(() => { window.__pads = [window.__mk('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')]; }); await p.wait(0.2);
  await p.G(() => window.game.menu.open()); await p.wait(0.1);
  await p.G(() => window.__press(0, 1)); await p.wait(0.1); await p.G(() => window.__press(0, 1, false)); await p.wait(0.1);
  const nin = await p.G(() => ({ open: !!document.querySelector('.eg-menu'), paused: window.game.paused }));
  check(!nin.open && !nin.paused, 'on a Nintendo controller A (the right button) chooses in menus (Resume)', nin);

  /* ---- setup wizard on an unknown controller ---- */
  await p.G(() => { window.__pads = [window.__mk('Odd Pad (Vendor: 1234 Product: 5678)', '', 14, 10)]; window.__pads[0].axes[9] = 1.2857; }); await p.wait(0.2);
  await p.G(() => window.game.menu.open('controls')); await p.wait(0.1);
  await p.G(() => [...document.querySelectorAll('.eg-mi')].find((x) => x.textContent === 'Set up a controller').click()); await p.wait(0.15);
  const raw = { a: 1, b: 2, x: 0, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9, ls: 10, rs: 11 };
  for (const k of ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs']) { await p.G((i) => window.__press(0, i), raw[k]); await p.wait(0.12); await p.G((i) => window.__press(0, i, false), raw[k]); await p.wait(0.12); }
  for (const [d, v] of [['up', -1], ['down', 0.142], ['left', 0.714], ['right', -0.428]]) { await p.G((v) => { window.__pads[0].axes[9] = v; }, v); await p.wait(0.12); await p.G(() => { window.__pads[0].axes[9] = 1.2857; }); await p.wait(0.12); }
  for (const [i, v] of [[0, 1], [1, 1], [3, 1], [4, 1]]) { await p.G(([i, v]) => { window.__pads[0].axes[i] = v; }, [i, v]); await p.wait(0.12); await p.G((i) => { window.__pads[0].axes[i] = 0; }, i); await p.wait(0.12); }
  const wz = await p.G(() => ({ title: document.querySelector('.eg-menu h2')?.textContent, items: [...document.querySelectorAll('.eg-mi')].map((x) => x.textContent) }));
  await p.G(() => [...document.querySelectorAll('.eg-mi')].find((x) => /Shapes/.test(x.textContent))?.click()); await p.wait(0.1);
  const fix = await p.G(() => window.game.prefs.remaps['Odd Pad (Vendor: 1234 Product: 5678)']);
  await p.G(() => window.game.menu.close()); await p.wait(0.1);
  const y1 = await p.G(() => window.game.sceneApi().find('Hero').position.y);
  await p.G(() => window.__press(0, 1)); await p.wait(0.2);
  const after = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, vy: window.game.sceneApi().find('Hero').velocity.y, glyph: window.game.input.glyph('jump').text, fam: window.game.input.pad.type }));
  await p.G(() => window.__press(0, 1, false)); await p.wait(0.6);
  await p.G(() => { window.__pads[0].axes[3] = 1; }); await p.wait(0.4); const cam = await p.G(() => window.game.input.pad.stick('right')); await p.G(() => { window.__pads[0].axes[3] = 0; });
  check(/symbols/.test(wz.title) && fix?.buttons?.a === 1 && fix.buttons.x === 0 && fix.dpad?.up?.axis === 9 && fix.axes?.rx?.i === 3 && fix.family === 'playstation', 'Set up a controller records every button, the d-pad hat and the sticks', { wz, fix });
  check((after.y > y1 + 0.15 || after.vy > 1) && after.glyph === '✕' && after.fam === 'playstation' && Math.abs(cam.x - 1) < 0.01, 'after setup the odd controller jumps with its bottom button and shows its symbols', { after, cam });
  check(!p.logs.length, 'controllers: no errors', p.logs);
  await p.ctx.close();
}

/* ---- on-screen controller ---- */
{
  const p = await runPad(HERO + " s.objects.push(R('box', { name: 'Car', position: [8, 0.5, 0] }));", { vp: { width: 844, height: 390 }, touch: true });
  await p.wait(0.3);
  const ui = await p.G(() => ({ shown: !!document.querySelector('.eg-touch:not(.off)'), pause: !!document.querySelector('.eg-tpause'), pos: [...document.querySelectorAll('.eg-tbtn')].map((b) => [b.textContent, [...b.classList].find((c) => c.startsWith('pos-')) || (b.classList.contains('small') ? 'small' : '')]), stick: !!document.querySelector('.eg-stick') }));
  check(ui.shown && ui.pause && ui.stick && ui.pos.find((x) => x[0] === 'Jump')?.[1] === 'pos-a' && ui.pos.find((x) => x[0] === 'Shoot')?.[1] === 'pos-x' && ui.pos.find((x) => x[0] === 'Run')?.[1] === 'pos-b', 'phones get a stick, a pause button, and buttons where they sit on a controller (Jump at the bottom)', ui);
  if (SH) await p.screenshot({ path: SH + '/touch-phone.png' });
  // floating stick: touch somewhere else on the left, it jumps there
  const zone = await p.G(() => { const r = document.querySelector('.eg-stick-zone').getBoundingClientRect(); return { x: r.left + r.width * 0.6, y: r.top + r.height * 0.5 }; });
  await p.touchscreen.tap(10, 10); // first touch
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: zone.x, y: zone.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: zone.x + 70, y: zone.y, id: 1 }] });
  await p.wait(0.4);
  const fl = await p.G(() => { const r = document.querySelector('.eg-stick').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, ax: window.game.input.axis('horizontal') }; });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.wait(0.1);
  const back = await p.G(() => window.game.input.axis('horizontal'));
  check(Math.abs(fl.cx - zone.x) < 4 && Math.abs(fl.cy - zone.y) < 4 && fl.ax > 0.9 && back === 0, 'the stick jumps to the thumb, moves, and stops when let go', { fl, zone, back });
  // jump button with a real touch
  const jb = await p.G(() => { const r = [...document.querySelectorAll('.eg-tbtn')].find((b) => b.textContent === 'Jump').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const y0 = await p.G(() => window.game.sceneApi().find('Hero').position.y);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: jb.x, y: jb.y, id: 2 }] }); await p.wait(0.15);
  const j = await p.G(() => ({ y: window.game.sceneApi().find('Hero').position.y, vy: window.game.sceneApi().find('Hero').velocity.y, act: window.game.input.action('jump') }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.wait(0.6);
  check((j.y > y0 + 0.1 || j.vy > 1) && j.act, 'the Jump button jumps (and holds the jump action)', { j, y0 });
  // pause button opens the menu
  const pb = await p.G(() => { const r = document.querySelector('.eg-tpause').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await p.touchscreen.tap(pb.x, pb.y); await p.wait(0.2);
  const pm = await p.G(() => ({ open: !!document.querySelector('.eg-menu'), touchHidden: document.querySelector('.eg-touch').classList.contains('off') }));
  check(pm.open && pm.touchHidden, 'the pause button opens the menu (the controls step aside)', pm);
  // controls page → move and resize
  await p.G(() => window.game.menu.open('controls')); await p.wait(0.1);
  if (SH) await p.screenshot({ path: SH + '/menu-touch.png' });
  await p.G(() => [...document.querySelectorAll('.eg-mi')].find((x) => /Move and resize/.test(x.textContent)).click()); await p.wait(0.2);
  const ed = await p.G(() => ({ bar: !!document.querySelector('.eg-tedit-bar'), editing: window.game.touchUI.editing, paused: window.game.paused }));
  const g0 = await p.G(() => { const r = document.querySelector('.eg-tbtns').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g0.x, y: g0.y, id: 3 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: g0.x - 120, y: g0.y - 40, id: 3 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.wait(0.1);
  if (SH) await p.screenshot({ path: SH + '/touch-edit.png' });
  await p.G(() => [...document.querySelectorAll('.eg-tedit-bar button')].find((b) => b.textContent === 'Done').click()); await p.wait(0.1);
  const lay = await p.G(() => ({ L: window.game.prefs.touchLayout, editing: window.game.touchUI.editing, paused: window.game.paused }));
  check(ed.bar && ed.editing && ed.paused && lay.L?.buttons && lay.L.buttons[0] < 0.75 && !lay.editing && !lay.paused, 'players can drag the buttons somewhere else, and it is remembered', { ed, lay });
  // a controller hides the on-screen controls
  await p.G(() => { window.__pads = [window.__mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')]; }); await p.wait(0.1); await p.G(() => window.__press(0, 0)); await p.wait(0.1); await p.G(() => window.__press(0, 0, false)); await p.wait(0.1);
  const hid = await p.G(() => document.querySelector('.eg-touch').classList.contains('off'));
  check(hid, 'using a real controller hides the on-screen controls', hid);
  check(!p.logs.length, 'on-screen controller: no errors', p.logs);
  await p.ctx.close();
}
/* ---- d-pad style ---- */
{
  const p = await runPad(HERO, { vp: { width: 844, height: 390 }, touch: true, settings: { controls: { touchStyle: 'dpad' } } });
  await p.wait(0.3);
  const d = await p.G(() => { const r = document.querySelector('.eg-dpad')?.getBoundingClientRect(); return r ? { x: r.left + r.width * 0.9, y: r.top + r.height * 0.5 } : null; });
  const cdp = await p.context().newCDPSession(p);
  if (d) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: d.x, y: d.y, id: 1 }] }); await p.wait(0.1); }
  const r = await p.G(() => ({ right: window.game.input.key('right'), ax: window.game.input.axis('horizontal') }));
  if (d) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  check(!!d && r.right && r.ax === 1, 'the d-pad style presses arrow keys', { d, r });
  if (SH) await p.screenshot({ path: SH + '/touch-dpad.png' });
  await p.ctx.close();
}
}

/* ---------------- Graphics: sun rays, haze, sharpening, background blur, colors ---------------- */
if (want('gfx')) {
// A morning sky with a row of pillars between the camera and the low sun.
const SCENE = `
  s.settings.env = 'daylight'; s.settings.timeOfDay = 7.5; Object.assign(s.settings, SET);
  s.objects = s.objects.filter((o) => o.type !== 'light' || o.light?.kind === 'sun' || true);
  s.objects.push(R('plane', { name: 'Ground', position: [0, 0, 0], scale: [30, 1, 30] }));
  const dir = [0.846, 0.402, -0.35]; const side = [0.38, 0, 0.92];
  for (let i = -6; i <= 6; i++) { const c = [dir[0] * 14 + side[0] * (i * 1.6 + 0.8), 0, dir[2] * 14 + side[2] * (i * 1.6 + 0.8)]; s.objects.push(R('box', { name: 'Pillar ' + i, position: [c[0], 7, c[2]], scale: [0.8, 14, 0.8], color: '#c8b89a' })); }
  s.objects.push(R('sphere', { name: 'Ball', position: [3.2, 0.6, -1.4], color: '#e05a47' }));
  s.objects.push(R('box', { name: 'Far tower', position: [-60, 6, 40], scale: [6, 12, 6], color: '#8a96a8' }));
  s.camera = { position: [0, 1.7, 0], target: [16.9, 7.5, -7] };
`;
async function runGfx(settings = {}, { quality = 'high', vp = { width: 800, height: 450 } } = {}) {
  const html = await page.evaluate(async ({ src, settings }) => { const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const s = B.newScene('Gfx'); const R = (k, o = {}) => { const r = B.newRecord(k, o); Object.assign(r, o.extra || {}); return r; }; new Function('B', 'R', 's', 'SET', src)(B, R, s, settings); return G.gameHTML(s, { assets: [], getBlob: async () => null }); }, { src: SCENE, settings: { quality, ...settings } });
  const p = await browser.newPage({ viewport: vp }); p.logs = []; p.on('pageerror', (e) => p.logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') p.logs.push(m.text()); });
  await p.setContent(html); await p.waitForFunction(() => window.game?.physics && window.game.time.frame > 3, null, { timeout: 60000 });
  await p.evaluate(() => new Promise((r) => setTimeout(r, 600)));
  p.G = (fn, arg) => p.evaluate(fn, arg); return p;
}
// brightness of the band of sky/gaps between the pillars, and of the area around the sun
const measure = async (p) => { const b64 = (await p.screenshot()).toString('base64'); return p.G(async (b64) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const t = document.createElement('canvas'); t.width = img.width; t.height = img.height; const x = t.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, t.width, t.height).data; let sum = 0, n = 0; for (let i = 0; i < d.length; i += 16) { sum += d[i] + d[i + 1] + d[i + 2]; n++; } return { mean: sum / n / 3 };
}, b64); };

{
  const p = await runGfx({}, { quality: 'high' });
  const a = await p.G(() => ({ q: window.game.qualityName, passes: window.game.pipeline.passes, fog: window.game.scene.fog ? { d: window.game.scene.fog.density, c: window.game.scene.fog.color.toArray() } : null, rays: window.game.pipeline.rays?.lastStrength ?? null, tm: window.game.renderer.toneMapping }));
  check(a.q === 'high' && a.passes.includes('rays') && a.passes.includes('sharpen') && a.passes.includes('ao'), 'High quality: contact shadows, sun rays and sharpening', a);
  check(a.rays > 0.1, 'the sun is in view, so the rays show', a);
  check(a.fog && Math.abs(a.fog.d - 0.0036) < 1e-6 && a.fog.c.every((v) => v > 0.02), 'a sky scene gets a light haze, the color of its horizon', a.fog);
  if (SH) await p.screenshot({ path: SH + '/gfx-high.png' });
  const m1 = await measure(p);
  // turning the camera away from the sun: rays fade out
  await p.G(() => { window.game.camera.lookAt(-16.9, 2, 7); });
  await p.evaluate(() => new Promise((r) => setTimeout(r, 400)));
  const away = await p.G(() => window.game.pipeline.rays.lastStrength);
  check(away < 0.01, 'looking away from the sun: no rays', away);
  check(!p.logs.length, 'high: no errors', p.logs); await p.close();
  const p2 = await runGfx({ sunRays: false }, { quality: 'high' });
  const b = await p2.G(() => window.game.pipeline.passes); const m2 = await measure(p2);
  if (SH) await p2.screenshot({ path: SH + '/gfx-high-norays.png' });
  check(!b.includes('rays') && m1.mean > m2.mean + 0.5, 'sun rays brighten the picture around the sun (and can be turned off)', { b, m1, m2 });
  await p2.close();
}
{
  const p = await runGfx({ dof: true, dofStrength: 1.5, toneMapping: 'soft', haze: 0.8 }, { quality: 'ultra' });
  const a = await p.G(() => ({ passes: window.game.pipeline.passes, tm: window.game.renderer.toneMapping, fogD: window.game.scene.fog?.density, focus: window.game.pipeline.dof?.uniforms.focus.value }));
  check(a.passes.includes('dof') && a.tm === 6 && Math.abs(a.fogD - 0.0096) < 1e-6, 'Ultra with background blur, Soft film tone mapping and thicker haze', a);
  check(a.focus > 5 && a.focus < 40, 'background blur focuses on what the camera looks at', a);
  if (SH) await p.screenshot({ path: SH + '/gfx-ultra-dof.png' });
  check(!p.logs.length, 'ultra: no errors', p.logs); await p.close();
}
{
  const p = await runGfx({ haze: 0 }, { quality: 'medium' });
  const a = await p.G(() => ({ passes: window.game.pipeline.passes, fog: !!window.game.scene.fog, sharp: window.game.pipeline.composer?.passes.find((x) => x.uniforms?.amount)?.uniforms.amount.value }));
  check(a.passes.join() === 'smaa,sharpen' && !a.fog && Math.abs(a.sharp - 0.2) < 1e-6, 'Medium: smooth then sharpened edges, and haze can be turned off', a);
  await p.G(() => window.game.setRenderScale(0.7));
  const s2 = await p.G(() => window.game.pipeline.composer.passes.find((x) => x.uniforms?.amount).uniforms.amount.value);
  check(s2 > 0.5, 'drawn smaller to keep up: sharpened more', s2);
  if (SH) await p.screenshot({ path: SH + '/gfx-medium.png' });
  check(!p.logs.length, 'medium: no errors', p.logs); await p.close();
}
{
  const p = await runGfx({}, { quality: 'low' });
  const a = await p.G(() => ({ passes: window.game.pipeline.passes, fog: !!window.game.scene.fog }));
  check(a.passes.length === 0 && a.fog, 'Low: straight to the screen, haze still on (it costs nothing)', a);
  await p.close();
}
{ // a studio scene gets no haze and no rays
  const html = await page.evaluate(async () => { const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const s = B.newScene('Studio'); s.settings.quality = 'high'; s.objects.push(B.newRecord('box', { position: [0, 0.5, 0] })); return G.gameHTML(s, { assets: [], getBlob: async () => null }); });
  const p = await browser.newPage({ viewport: { width: 640, height: 400 } }); await p.setContent(html); await p.waitForFunction(() => window.game?.physics && window.game.time.frame > 3, null, { timeout: 60000 });
  const a = await p.evaluate(() => ({ passes: window.game.pipeline.passes, fog: !!window.game.scene.fog }));
  check(!a.passes.includes('rays') && !a.fog, 'a studio scene: no haze, no sun rays', a); await p.close();
}
}

/* ---------------- The editor's Controls panel, controls editor, controller tester, blocks and AI tools ---------------- */
if (want('controls-editor')) {
  const E = (fn, arg) => page.evaluate(fn, arg);
  await E(async () => { const { shell } = await import('/src/core/shell.js'); window.__eng = () => shell.instance('engine'); window.__realPads = navigator.getGamepads; const btn = () => ({ pressed: false, value: 0 }); window.__tpads = []; navigator.getGamepads = () => window.__tpads; window.__tmk = (id) => ({ id, index: 0, connected: true, mapping: 'standard', buttons: Array.from({ length: 17 }, btn), axes: [0, 0, 0, 0], vibrationActuator: { playEffect: () => Promise.resolve('complete') } }); });
  await page.keyboard.press('Escape');
  await page.locator('button', { hasText: 'Templates' }).first().click(); await page.waitForTimeout(300);
  await page.locator('.se-tpl-card', { hasText: '3D platformer' }).first().click(); await page.waitForTimeout(1200);
  await page.mouse.click(700, 120); await page.keyboard.press('Escape'); await page.waitForTimeout(400);
  const secs = await E(() => [...document.querySelectorAll('.se-sec-h')].map((x) => x.textContent.trim()));
  check(secs.includes('Controls') && secs.includes('Graphics'), 'scene settings have a Controls section', secs);
  const glyphs = async () => E(() => { const out = {}; const l = document.querySelector('.en-ctl-list'); if (!l) return out; const c = [...l.children]; for (let i = 0; i < c.length; i += 2) out[c[i + 1].textContent] = [...c[i].querySelectorAll('svg, .en-cap')].map((g) => g.getAttribute('aria-label') || g.textContent).join(' '); return out; });
  const tab = async (name) => { await page.locator('.en-ctl-tabs button', { hasText: name }).first().click(); await page.waitForTimeout(150); };
  await tab('Xbox'); const gx = await glyphs(); await tab('PlayStation'); const gp = await glyphs(); await tab('Nintendo'); const gn = await glyphs(); await tab('Keyboard'); const gk = await glyphs();
  check(/\bA\b/.test(gx.Jump) && /Cross/.test(gp.Jump) && /\bB\b/.test(gn.Jump) && /Space/.test(gk.Jump), 'the preview names Jump’s button on Xbox (A), PlayStation (✕), Nintendo (B) and the keyboard', { gx, gp, gn, gk });
  await tab('Xbox'); check(await E(() => !!document.querySelector('.en-ctl-pic svg')), 'the preview draws the controller with the used buttons');
  // change Jump to the right button and add a "Use" action
  await page.locator('.se-sec', { hasText: 'Edit controls' }).first().locator('button', { hasText: 'Edit controls' }).click(); await page.waitForTimeout(300);
  await page.locator('.en-ctl-table select').first().selectOption('b');
  await page.locator('.modal button', { hasText: 'Save' }).click(); await page.waitForTimeout(400);
  const gx2 = await glyphs();
  check(/\bB\b/.test(gx2.Jump || ''), 'after Edit controls, Jump is on the right button', gx2);
  // the AI tool
  const ai = (name, a) => E(async ([n, a]) => { const t = window.__eng().aiTools().find((x) => x.name === n); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + n }; }, [name, a]);
  const r = await ai('set_controls', { actions: [{ id: 'use', label: 'Use', keys: ['e'], buttons: ['circle', 'nonsense'] }, { id: 'jump', buttons: ['a'] }], pause_menu: false, nintendo: 'letters', touch_style: 'dpad' });
  const use = r.actions?.find((x) => x.id === 'use'), jump = r.actions?.find((x) => x.id === 'jump');
  check(use && use.buttons.join() === 'b' && use.keys.join() === 'e' && jump.buttons.join() === 'a' && r.pause_menu === false && r.nintendo === 'letters' && r.touch_style === 'dpad' && r.problems?.length === 1, 'AI set_controls adds a Use action (circle = right button), moves Jump back, turns the pause menu off', r);
  const env = await ai('set_environment', { haze: 0.6, colors: 'soft', sun_rays: false, background_blur: true, blur_strength: 2, sharpen: 'strong' }); await page.waitForTimeout(300);
  // the panels show what the AI set
  const ui = await E(() => { const row = (t) => [...document.querySelectorAll('.se-sec label.row, .se-sec .field')].find((el) => el.textContent.includes(t));
    const sw = (t) => row(t)?.querySelector('input[type=checkbox]')?.checked; const sel = (t) => row(t)?.querySelector('select')?.value;
    const haze = [...document.querySelectorAll('.se-sec .slider, .se-sec [class*=slider]')].find((el) => el.textContent.includes('Haze'));
    return { rays: sw('Sun rays'), blur: sw('Background blur'), sharpen: sel('Sharpening'), colors: sel('Colors'), haze: haze?.querySelector('input')?.value, strength: !![...document.querySelectorAll('.se-sec')].find((el) => el.textContent.includes('Blur strength')) }; });
  check(env.ok && ui.rays === false && ui.blur === true && ui.sharpen === '0.6' && ui.colors === 'soft' && Math.abs(+ui.haze - 0.6) < 0.01 && ui.strength, 'AI set_environment sets haze, colors, sun rays, background blur and sharpening (the panels show them)', { env, ui });
  const back = await ai('set_controls', { reset: true });
  check(back.pause_menu === true && back.nintendo === 'position' && !back.actions.some((x) => x.id === 'use'), 'set_controls reset brings the usual controls back', back);
  // live controller tester
  await page.locator('.se-sec', { hasText: 'Edit controls' }).first().locator('button', { hasText: 'Test a controller' }).click(); await page.waitForTimeout(300);
  await E(() => { window.__tpads = [window.__tmk('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')]; window.__tpads[0].buttons[0].pressed = true; window.__tpads[0].buttons[0].value = 1; });
  await page.waitForTimeout(400);
  const live = await E(() => ({ name: document.querySelector('.en-pad b')?.textContent, kind: document.querySelector('.en-pad .small')?.textContent }));
  await shot(page, 'controller-tester.png');
  check(live.name === 'DualSense Wireless Controller' && /PlayStation/.test(live.kind || ''), 'Test a controller shows the controller and its kind', live);
  await page.locator('.modal button', { hasText: 'Done' }).click();
  await E(() => { navigator.getGamepads = window.__realPads; });
  // blocks: the controller blocks compile to the scripting API
  const code = await E(async () => { const { compileGraph } = await import('/src/apps/three/nodes-core.js'); return compileGraph({ nodes: [{ id: 'a', type: 'event.action', values: { action: 'use' } }, { id: 'b', type: 'act.rumble', values: { player: '2' } }, { id: 'c', type: 'event.button', values: { button: 'x";alert(1)//', player: '7' } }, { id: 'd', type: 'act.prompt', values: { action: 'jump', text: 'to jump' } }], links: [{ from: ['a', 'next'], to: ['b', 'in'] }, { from: ['c', 'next'], to: ['d', 'in'] }] }).code; });
  check(code.includes('input.pressed("use")') && code.includes('input.player(2).rumble(') && code.includes('input.player(4).pad.pressed("a")') && code.includes('input.glyph("jump").text') && !code.includes('alert'), 'controller blocks compile (and odd values are made safe)', code.slice(-600));
}

// A tiny text FBX (7.4): a 1 m cube made in centimeters, with one animation, "Bounce", that lifts it 1 m and back in a second.
function fbxFixture() {
  const T = (n) => '\t'.repeat(n);
  return ['; FBX 7.4.0 project file', 'FBXHeaderExtension:  {', T(1) + 'FBXHeaderVersion: 1003', T(1) + 'FBXVersion: 7400', '}',
    'GlobalSettings:  {', T(1) + 'Version: 1000', T(1) + 'Properties70:  {', T(2) + 'P: "UnitScaleFactor", "double", "Number", "",1', T(1) + '}', '}',
    'Objects:  {',
    T(1) + 'Geometry: 1000, "Geometry::Cube", "Mesh" {',
    T(2) + 'Vertices: *24 {', T(3) + 'a: -50,-50,50,50,-50,50,-50,50,50,50,50,50,-50,50,-50,50,50,-50,-50,-50,-50,50,-50,-50', T(2) + '}',
    T(2) + 'PolygonVertexIndex: *24 {', T(3) + 'a: 0,1,3,-3,2,3,5,-5,4,5,7,-7,6,7,1,-1,1,7,5,-4,6,0,2,-5', T(2) + '}',
    T(2) + 'GeometryVersion: 124', T(1) + '}',
    T(1) + 'Model: 2000, "Model::Cube", "Mesh" {', T(2) + 'Version: 232', T(2) + 'Properties70:  {', T(3) + 'P: "Lcl Translation", "Lcl Translation", "", "A",0,0,0', T(2) + '}', T(1) + '}',
    T(1) + 'Material: 3000, "Material::Red", "" {', T(2) + 'ShadingModel: "phong"', T(2) + 'Properties70:  {', T(3) + 'P: "DiffuseColor", "Color", "", "A",0.8,0.1,0.1', T(3) + 'P: "Shininess", "double", "Number", "",20', T(2) + '}', T(1) + '}',
    T(1) + 'AnimationStack: 4000, "AnimStack::Bounce", "" {', T(1) + '}',
    T(1) + 'AnimationLayer: 4001, "AnimLayer::BaseLayer", "" {', T(1) + '}',
    T(1) + 'AnimationCurveNode: 4002, "AnimCurveNode::T", "" {', T(2) + 'Properties70:  {', T(3) + 'P: "d|X", "Number", "", "A",0', T(3) + 'P: "d|Y", "Number", "", "A",0', T(3) + 'P: "d|Z", "Number", "", "A",0', T(2) + '}', T(1) + '}',
    T(1) + 'AnimationCurve: 4003, "AnimCurve::", "" {', T(2) + 'Default: 0', T(2) + 'KeyVer: 4008', T(2) + 'KeyTime: *3 {', T(3) + 'a: 0,23093079000,46186158000', T(2) + '}', T(2) + 'KeyValueFloat: *3 {', T(3) + 'a: 0,100,0', T(2) + '}', T(1) + '}',
    '}',
    'Connections:  {',
    T(1) + 'C: "OO",2000,0', T(1) + 'C: "OO",1000,2000', T(1) + 'C: "OO",3000,2000', T(1) + 'C: "OO",4001,4000', T(1) + 'C: "OO",4002,4001', T(1) + 'C: "OP",4002,2000, "Lcl Translation"', T(1) + 'C: "OP",4003,4002, "d|Y"',
    '}', ''].join('\n');
}

if (want('animation')) {
  // Imported animations: FBX becomes GLB, clips are listed and previewed, more are borrowed from animation files
  // (matched by bone name and size, kept in place), renamed, started, blended by movement, ended, and used from blocks and AI.
  const E = (fn, arg) => page.evaluate(fn, arg);
  await page.keyboard.press('Escape');
  const made = await E(async (fbxText) => {
    const THREE = await import('three'); const { GLTFExporter } = await import('three/addons');
    const { shell } = await import('/src/core/shell.js'); window.__en = () => shell.instance('engine'); const ed = window.__en().editor; ed.addScene?.();
    const q = (axis, a) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), a).toArray();
    const rig = (prefix, s) => {
      const b = (name, x, y) => { const o = new THREE.Bone(); o.name = prefix + name; o.position.set(x * s, y * s, 0); return o; };
      const hips = b('Hips', 0, 1), spine = b('Spine', 0, 0.3), head = b('Head', 0, 0.4), ll = b('LeftLeg', 0.15, -0.1), rl = b('RightLeg', -0.15, -0.1);
      hips.add(spine, ll, rl); spine.add(head); return [hips, spine, head, ll, rl];
    };
    // A character: a box body on a five-bone skeleton, with "Idle" and "Walk" (the walk carries the hips forward)
    const bones = rig('', 1); const geo = new THREE.BoxGeometry(0.5, 1.8, 0.3, 1, 6, 1); geo.translate(0, 0.9, 0);
    const si = [], sw = []; const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) { const y = P.getY(i); si.push(y > 1.5 ? 2 : y > 1.1 ? 1 : y < 0.8 ? (P.getX(i) > 0 ? 3 : 4) : 0, 0, 0, 0); sw.push(1, 0, 0, 0); }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const body = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x4488ff })); body.name = 'Body';
    const hero = new THREE.Group(); hero.name = 'Hero'; hero.add(bones[0], body); hero.updateMatrixWorld(true); body.bind(new THREE.Skeleton(bones));
    const idle = new THREE.AnimationClip('Idle', 2, [new THREE.QuaternionKeyframeTrack('Spine.quaternion', [0, 1, 2], [...q([1, 0, 0], 0), ...q([1, 0, 0], 0.25), ...q([1, 0, 0], 0)])]);
    const walk = new THREE.AnimationClip('Walk', 1, [new THREE.VectorKeyframeTrack('Hips.position', [0, 0.5, 1], [0, 1, 0, 0, 1.05, 0.6, 0, 1, 1.2]), new THREE.QuaternionKeyframeTrack('LeftLeg.quaternion', [0, 0.5, 1], [...q([1, 0, 0], 0.6), ...q([1, 0, 0], -0.6), ...q([1, 0, 0], 0.6)])]);
    const heroGlb = await new GLTFExporter().parseAsync(hero, { binary: true, animations: [idle, walk] });
    // An animation file: the same skeleton made in centimeters with other bone names, and one clip with a tool's name
    const arm = new THREE.Group(); arm.name = 'Armature'; const ab = rig('mixamorig', 100); arm.add(ab[0]);
    const runClip = new THREE.AnimationClip('mixamo.com', 0.8, [new THREE.VectorKeyframeTrack('mixamorigHips.position', [0, 0.4, 0.8], [0, 100, 0, 0, 108, 90, 0, 100, 180]), new THREE.QuaternionKeyframeTrack('mixamorigRightLeg.quaternion', [0, 0.4, 0.8], [...q([1, 0, 0], -0.9), ...q([1, 0, 0], 0.9), ...q([1, 0, 0], -0.9)])]);
    const runGlb = await new GLTFExporter().parseAsync(arm, { binary: true, animations: [runClip] });
    const a1 = await ed.addModelFile(new File([heroGlb], 'Hero.glb')); const a2 = await ed.addModelFile(new File([runGlb], 'Run.glb')); const a3 = await ed.addModelFile(new File([fbxText], 'Bouncer.fbx'));
    window.__anim = { hero: a1, run: a2, box: a3 };
    return { hero: a1.meta, run: a2.meta, box: a3 && { name: a3.name, meta: a3.meta } };
  }, fbxFixture());
  check(made.hero.meshes === 1 && made.hero.bones === 5 && made.hero.clips.map((c) => c.name).join() === 'Idle,Walk' && !made.hero.animationOnly, 'a character file is read: one mesh, five bones, Idle and Walk', made.hero);
  check(made.run.animationOnly && made.run.clips.length === 1 && made.run.meshes === 0, 'a file with a skeleton and a clip but no mesh counts as an animation file', made.run);
  check(made.box?.name === 'Bouncer.glb' && made.box.meta.from === 'fbx' && made.box.meta.clips[0]?.name === 'Bounce' && Math.abs(made.box.meta.clips[0].duration - 1) < 0.01 && made.box.meta.meshes === 1, 'an FBX file becomes a GLB with its mesh and its animation', made.box);
  const folders = await E(() => window.__en().assets.items().filter((i) => i.asset).map((i) => i.folder + ':' + i.name));
  check(folders.includes('animations:Run.glb') && folders.includes('models:Hero.glb') && folders.includes('models:Bouncer.glb'), 'the Assets panel puts animation files in Animations and characters in Models', folders);

  // Into the scene: the Inspector lists the clips and plays them in the view
  const loaded = (name) => page.waitForFunction((n) => { const ed = window.__en().editor; const r = ed.doc.objects.find((o) => o.name === n); return r && ed.vp.objects.get(r.id)?.userData.modelLoaded; }, name, { timeout: 15000 });
  await E(() => { const ed = window.__en().editor; const r = ed.addModel(window.__anim.hero); ed.edit('x', () => { r.physics = { body: 'none' }; }); window.__heroId = r.id; ed.select(r.id); });
  await loaded('Hero'); await page.waitForTimeout(300);
  const rows = await E(() => [...document.querySelectorAll('.se-clip[data-clip]')].map((r) => r.dataset.clip + '|' + r.querySelector('.small.dim')?.textContent));
  check(rows.join() === 'Idle|2 s,Walk|1 s', 'the Inspector lists the model’s animation clips with their lengths', rows);
  const bone = (n) => E((n) => { const o = window.__en().editor.vp.objects.get(window.__heroId); const b = o.getObjectByName(n); return { q: b.quaternion.toArray().map((v) => +v.toFixed(3)), p: b.position.toArray().map((v) => +v.toFixed(3)) }; }, n);
  const rest = await bone('LeftLeg');
  await page.locator('.se-clip[data-clip="Walk"] .se-clip-play').click(); await page.waitForTimeout(450);
  const mid = await bone('LeftLeg'); const hipsMid = await bone('Hips');
  check(JSON.stringify(mid.q) !== JSON.stringify(rest.q) && await E(() => window.__en().editor.vp.clipPrev?.name === 'Walk'), 'the play button plays the clip in the view', { rest, mid });
  check(Math.abs(hipsMid.p[2]) < 0.01 && Math.abs(hipsMid.p[0]) < 0.01, 'the walk stays in place (the hips do not drift forward)', hipsMid);
  await page.locator('.se-clip[data-clip="Walk"] .se-clip-play').click(); await page.waitForTimeout(200);
  const after = await bone('LeftLeg');
  check(JSON.stringify(after.q) === JSON.stringify(rest.q) && await E(() => !window.__en().editor.vp.clipPrev), 'stopping puts the model back as it stands', { rest, after });

  // Borrow the running clip from the animation file: bones matched by name, centimeters fitted to meters, kept in place
  await E(async () => { const ed = window.__en().editor; await ed.addClipFile(ed.rec(window.__heroId), window.__anim.run); });
  await page.waitForTimeout(300); await loaded('Hero'); await page.waitForTimeout(300);
  const run = await E(() => { const o = window.__en().editor.vp.objects.get(window.__heroId); const c = o.userData.animations.find((x) => x.name === 'Run'); return { names: o.userData.animations.map((x) => x.name), tracks: c?.tracks.map((t) => t.name), hips: c && Array.from(c.tracks.find((t) => t.name === 'Hips.position')?.values || []).map((v) => +v.toFixed(3)) }; });
  check(run.names.join() === 'Idle,Walk,Run' && run.tracks?.includes('RightLeg.quaternion'), 'borrowed clips take the file’s name and find the model’s bones by name', run);
  check(run.hips?.length === 9 && Math.abs(run.hips[1] - 1) < 0.01 && Math.abs(run.hips[4] - 1.08) < 0.01 && run.hips.every((v, i) => i % 3 === 1 || Math.abs(v) < 0.001), 'a clip made in centimeters fits a model made in meters, and stays in place', run.hips);
  check(await E(() => !!document.querySelector('.se-clip-file') && document.querySelectorAll('.se-clip[data-clip]').length === 3), 'the Inspector shows where borrowed clips come from');

  // Rename a clip from its menu, choose what plays at the start, then "Animate as it moves"
  await page.locator('.se-clip[data-clip="Walk"] button[aria-label="More"]').click(); await page.waitForTimeout(150);
  await page.locator('.menu-item', { hasText: 'Rename' }).first().click(); await page.waitForTimeout(200);
  await page.locator('.modal input').fill('Walk cycle'); await page.keyboard.press('Enter'); await page.waitForTimeout(400); await loaded('Hero'); await page.waitForTimeout(300);
  check(await E(() => [...document.querySelectorAll('.se-clip[data-clip]')].map((r) => r.dataset.clip).join() === 'Idle,Walk cycle,Run'), 'a clip can be renamed (scripts and blocks use the new name)');
  const sel = page.locator('.se-sec', { hasText: 'Animation clips' }).locator('select').first(); await sel.selectOption('Idle'); await page.waitForTimeout(200);
  await page.locator('button', { hasText: 'Animate as it moves' }).first().click(); await page.waitForTimeout(300);
  const setup = await E(() => { const r = window.__en().editor.rec(window.__heroId); return { play: r.clips.play, names: r.clips.names, anim: (r.behaviors || []).find((b) => b.type === 'animator') }; });
  check(setup.play === 'Idle' && setup.names?.Walk === 'Walk cycle' && setup.anim?.idle === 'Idle' && setup.anim?.walk === 'Walk cycle' && setup.anim?.run === 'Run', '“Animate as it moves” guesses idle, walk and run from the clip names', setup);
  const choices = await E(() => [...document.querySelectorAll('[data-behavior="animator"] select')].map((s) => s.options.length));
  check(choices.length === 5 && choices.every((n) => n >= 4), 'its settings offer the model’s own clips', choices);

  // The game: starts with Idle, walks and runs as a script moves it, stands again, and tells scripts when a clip ends
  await E(() => {
    const ed = window.__en().editor; const r = ed.rec(window.__heroId);
    ed.edit('x', () => { r.scripts = [{ id: 'scr_mv', name: 'Move', code: 'function update(dt) {\n  const t = time.elapsed;\n  if (t > 1 && t < 2.6) self.position.x += 1.2 * dt;\n  else if (t > 2.6 && t < 4.2) self.position.x += 6 * dt;\n}\n' }]; });
    const b = ed.addModel(window.__anim.box); ed.edit('x', () => { b.physics = { body: 'none' }; b.position = [4, 0, 0]; b.scripts = [{ id: 'scr_b', name: 'Once', code: "function start() { self.playAnimation('Bounce', { loop: false }); }\nfunction onAnimationEnd(name) { game.state.ended = name; }\n" }]; });
  });
  await loaded('Bouncer');
  const html = await E(async () => { const { project } = await import('/src/core/project.js'); const ed = window.__en().editor; const doc = JSON.parse(JSON.stringify(ed.doc)); return window.__G.gameHTML(doc, { assets: project.assets.list(), getBlob: (id) => project.assets.blob(id) }); });
  const g = await browser.newPage({ viewport: { width: 640, height: 400 } }); const glogs = []; g.on('pageerror', (e) => glogs.push('PAGEERROR ' + e.message)); g.on('console', (m) => { if (m.type() === 'error') glogs.push(m.text()); });
  await g.setContent(html); await g.waitForFunction(() => window.game?.time.frame > 2, null, { timeout: 30000 });
  const at = async (t) => { await g.waitForFunction((t) => window.game.time.elapsed >= t, t, { timeout: 60000, polling: 30 }); return g.evaluate(() => { const h = window.game.sceneApi().find('Hero'), b = window.game.sceneApi().find('Bouncer'); const cube = b.object.getObjectByName('Cube'); return { anim: h.animation, names: h.animations, x: +h.position.x.toFixed(2), cubeY: +cube.getWorldPosition(new window.game.camera.position.constructor()).y.toFixed(3), ended: window.game.state?.ended ?? null }; }); };
  const s0 = await at(0.4), s1 = await at(1.9), sB = await at(2.1), s2 = await at(3.6), s3 = await at(5.2);
  check(s0.anim === 'Idle' && s0.names.join() === 'Idle,Walk cycle,Run', 'in the game it starts with the chosen clip, and borrowed clips come along', s0);
  check(s1.anim === 'Walk cycle' && s2.anim === 'Run' && s3.anim === 'Idle', 'it walks, runs and stands again as it moves', { s1, s2, s3 });
  check(sB.ended === 'Bounce' && s0.cubeY > 0.3 && Math.abs(sB.cubeY) < 0.05, 'the FBX model bounces once, and onAnimationEnd hears that it ended', { s0, sB });
  check(!glogs.length, 'animation game: no errors', glogs); await g.close();

  // Blocks and the assistant
  const code = await E(async () => { const { compileGraph } = await import('/src/apps/three/nodes-core.js'); return compileGraph({ nodes: [{ id: 'a', type: 'event.key', values: { key: 'f' }, x: 0, y: 0 }, { id: 'b', type: 'act.anim', values: { name: 'Run', mode: 'once' }, x: 0, y: 0 }, { id: 'c', type: 'event.animEnd', values: { name: 'run' }, x: 0, y: 0 }, { id: 'd', type: 'act.animStop', x: 0, y: 0 }], links: [{ from: ['a', 'next'], to: ['b', 'in'] }, { from: ['c', 'next'], to: ['d', 'in'] }] }).code; });
  check(code.includes('self.playAnimation("Run", { loop: false, speed: 1 })') && code.includes('function onAnimationEnd(__anim)') && code.includes('self.stopAnimation();'), 'blocks play and stop animations and hear when one ends', code.slice(0, 600));
  const ai = await E(async () => { const tools = window.__en().aiTools(); const list = await tools.find((t) => t.name === 'list_clips').run({ object: 'Hero' }); const set = await tools.find((t) => t.name === 'set_model_animation').run({ object: 'Hero', start: 'Run', loop: false }); const bad = await tools.find((t) => t.name === 'set_model_animation').run({ object: 'Hero', start: 'Swim' }); const r = window.__en().editor.rec(window.__heroId); return { list, set, bad, play: r.clips.play, loop: r.clips.loop }; });
  check(ai.list.clips?.map((c) => c.name).join() === 'Idle,Walk cycle,Run' && ai.set.ok && ai.play === 'Run' && ai.loop === false && /No clip named Swim/.test(ai.bad.error || ''), 'the assistant lists clips and sets what plays', ai);
  // Keeping the walk's forward motion is a choice
  await E(() => window.__en().editor.select(window.__heroId)); await page.waitForTimeout(300);
  await page.locator('.se-sec', { hasText: 'Animation clips' }).locator('label', { hasText: 'Stay in place' }).locator('.toggle, input, button').first().click(); await page.waitForTimeout(300); await loaded('Hero'); await page.waitForTimeout(200);
  check(await E(() => document.querySelector('.app-view.active').scrollTop === 0 && document.querySelector('.se').getBoundingClientRect().y < 80), 'clicking a switch low in a scrolled panel keeps the editor in view');
  const drift = await E(() => { const o = window.__en().editor.vp.objects.get(window.__heroId); const c = o.userData.animations.find((x) => x.name === 'Walk cycle'); return Array.from(c.tracks.find((t) => t.name === 'Hips.position').values).map((v) => +v.toFixed(2)); });
  check(drift[8] > 1, 'with “Stay in place” off, the walk keeps its forward motion', drift);
  await shot(page, 'animation-inspector.png');
}

if (want('layouts')) {
  // Editor layouts: Enterprise, Unity-style, Unreal-style and Godot-style, with their camera controls, keys and panels.
  const E = (fn, arg) => page.evaluate(fn, arg);
  await page.keyboard.press('Escape');
  await E(async () => { const { shell } = await import('/src/core/shell.js'); const B = await import('/src/apps/three/build.js'); window.__en = () => shell.instance('engine');
    const ed = window.__en().editor; ed.addScene?.(); for (let i = 0; i < 4; i++) ed.addObject(B.newRecord('box', { name: 'Crate ' + i }), { select: false, at: { x: i * 1.6 - 2.4, z: 0 } }); ed.select(null); });
  await page.waitForTimeout(500);
  const L = () => E(() => { const en = window.__en(); const se = document.querySelector('.se'); return { id: en.layout.id, attr: se.dataset.layout || null, heads: [...document.querySelectorAll('.se .lay-tab')].map((t) => t.textContent.trim()), tabs: document.querySelector('.en-tabs-slot')?.textContent.trim(), playing: en.playing }; });
  const banner = await E(() => !!document.querySelector('.lay-banner') || window.__en().layout.chosen !== 'enterprise');
  check(banner, 'a first-run banner offers the layouts');
  const viaMenu = async (label) => { await page.locator('.menubar-item', { hasText: 'View' }).click(); await page.waitForTimeout(150); await page.locator('.menu-item', { hasText: label }).first().click(); await page.waitForTimeout(500); };
  await viaMenu('Unity-style'); let st = await L();
  check(st.attr === 'unity' && st.heads.includes('Hierarchy') && st.heads.includes('Inspector') && st.heads.includes('Scene') && /Project.*Console/.test(st.tabs), 'View ▸ Layout ▸ Unity-style: Hierarchy, Scene, Inspector, Project and Console', st);
  check(await E(() => !document.querySelector('.lay-banner')), 'choosing a layout hides the banner');
  await shot(page, 'layout-unity.png');
  // play, pause, step and stop from the top bar
  await page.click('.lay-play .lay-run'); await page.waitForSelector('.en-play iframe', { timeout: 30000 }); await page.waitForTimeout(1500);
  await page.click('.lay-play .btn[aria-label^="Pause"]'); await page.waitForTimeout(200);
  const paused = await E(() => ({ on: document.querySelector('.lay-play .btn[aria-label^="Pause"]').classList.contains('on'), bar: document.querySelector('.en-playbar')?.textContent.includes('Resume'), tab: document.querySelector('.lay-center .lay-tab')?.textContent.trim() }));
  check(paused.on && paused.bar && paused.tab === 'Game', 'Unity-style: Play shows the Game tab, Pause pauses (the play bar says Resume)', paused);
  await page.click('.lay-play .btn[aria-label^="Step"]'); await page.waitForTimeout(200);
  await page.keyboard.press('Control+p'); await page.waitForTimeout(400);
  check(!(await L()).playing, 'Ctrl+P stops the game in the Unity-style layout');
  // camera: right-drag looks around (the camera stays put), Alt+drag orbits (the target stays put)
  const canvas = await E(() => { const b = document.querySelector('.se-view canvas').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height * 0.7 }; });
  const cam = () => E(() => { const v = window.__en().editor.vp; return { p: v.camera.position.toArray(), t: v.orbit.target.toArray() }; });
  const moved = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const drag = async (button, dx, dy, mods = []) => { for (const m of mods) await page.keyboard.down(m); await page.mouse.move(canvas.x, canvas.y); await page.mouse.down({ button }); for (let i = 1; i <= 8; i++) await page.mouse.move(canvas.x + dx * i / 8, canvas.y + dy * i / 8); await page.mouse.up({ button }); for (const m of mods) await page.keyboard.up(m); await page.waitForTimeout(150); };
  let a = await cam(); await drag('right', 60, 0); let b = await cam();
  check(moved(a.p, b.p) < 0.01 && moved(a.t, b.t) > 0.1, 'Unity-style: right-drag looks around', { a, b });
  a = b; await drag('left', 100, 0, ['Alt']); b = await cam();
  check(moved(a.t, b.t) < 0.01 && moved(a.p, b.p) > 0.1, 'Unity-style: Alt+drag orbits', { a, b });
  a = b; await page.mouse.move(canvas.x, canvas.y); await page.mouse.down({ button: 'right' }); await page.mouse.move(canvas.x + 6, canvas.y); await page.mouse.move(canvas.x + 12, canvas.y); await page.keyboard.down('w'); await page.waitForTimeout(500); await page.keyboard.up('w'); await page.mouse.up({ button: 'right' }); await page.waitForTimeout(100); b = await cam();
  const mode = await E(() => window.__en().editor.tb.modeSeg.get());
  check(moved(a.p, b.p) > 0.3 && mode === 'translate', 'holding the right button and W flies forward (and does not switch tools)', { a, b, mode });
  // box select: the crates, not the floor
  await E(() => { const ed = window.__en().editor; ed.select(null); ed.vp.frame(null); }); await page.waitForTimeout(400);
  const rects = (await E(() => { const ed = window.__en().editor; return ed.doc.objects.filter((o) => /Crate/.test(o.name)).map((o) => ed.vp.screenRect(o.id)); })).filter(Boolean);
  if (rects.length === 4) {
    const x0 = Math.min(...rects.map((r) => r.x0)) - 8, y0 = Math.min(...rects.map((r) => r.y0)) - 8, x1 = Math.max(...rects.map((r) => r.x1)) + 8, y1 = Math.max(...rects.map((r) => r.y1)) + 8;
    await page.mouse.move(x0, y0); await page.mouse.down(); for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + (x1 - x0) * i / 8, y0 + (y1 - y0) * i / 8); await page.mouse.up(); await page.waitForTimeout(200);
  }
  const boxed = await E(() => window.__en().editor.selectedIds.map((id) => window.__en().editor.rec(id).name).sort());
  check(boxed.length === 4 && boxed.every((n) => /^Crate/.test(n)), 'dragging a box selects the crates inside it, not the floor', { boxed, rects: rects.length });
  // Unreal-style
  await viaMenu('Unreal-style'); st = await L();
  check(st.attr === 'unreal' && st.heads.includes('Outliner') && st.heads.includes('Details') && await E(() => document.querySelector('.lay-bottom').classList.contains('lay-closed')), 'Unreal-style: Outliner over Details, the bottom panel starts closed', st);
  await page.click('.lay-sbtn[data-tab="assets"]'); await page.waitForTimeout(400);
  const drawer = await E(() => ({ open: !document.querySelector('.lay-bottom').classList.contains('lay-closed'), name: document.querySelector('.lay-panel-name')?.textContent, tiles: document.querySelectorAll('.lay-bottom .eas-tile').length }));
  check(drawer.open && drawer.name === 'Content Drawer' && drawer.tiles > 5, 'the Content Drawer button opens the assets', drawer);
  await shot(page, 'layout-unreal.png');
  await page.keyboard.press('Control+Space'); await page.waitForTimeout(300);
  check(await E(() => document.querySelector('.lay-bottom').classList.contains('lay-closed')), 'Ctrl+Space closes the Content Drawer again');
  await E(() => { const ed = window.__en().editor; const c = ed.doc.objects.find((o) => o.name === 'Crate 0'); ed.select(c.id); ed.edit('lift', () => { c.position = [c.position[0], 3, c.position[2]]; }); });
  await page.mouse.move(canvas.x, canvas.y - 150);
  await page.keyboard.press('End'); await page.waitForTimeout(150);
  await page.keyboard.press('Space'); await page.waitForTimeout(100);
  const keysU = await E(() => { const ed = window.__en().editor; return { y: ed.doc.objects.find((o) => o.name === 'Crate 0').position[1], tool: ed.tb.modeSeg.get() }; });
  await page.keyboard.press('h'); await page.waitForTimeout(150); const hid = await E(() => window.__en().editor.doc.objects.find((o) => o.name === 'Crate 0').visible);
  await page.keyboard.press('Control+h'); await page.waitForTimeout(150); const back = await E(() => window.__en().editor.doc.objects.find((o) => o.name === 'Crate 0').visible);
  check(keysU.y === 0.5 && keysU.tool === 'rotate' && hid === false && back === true, 'Unreal-style keys: End drops to the floor, Space changes the tool, H hides, Ctrl+H shows all', { keysU, hid, back });
  a = await cam(); await drag('left', 80, -60); b = await cam();
  check(Math.abs(a.p[1] - b.p[1]) < 0.01 && moved(a.p, b.p) > 0.1, 'Unreal-style: left-drag in empty space moves along the floor', { a, b });
  // Godot-style
  await viaMenu('Godot-style'); st = await L();
  check(st.attr === 'godot' && st.heads.includes('Scene') && st.heads.includes('FileSystem') && st.heads.includes('Inspector') && await E(() => !!document.querySelector('.lay-left .eas[data-mode="list"]')), 'Godot-style: Scene and FileSystem docks, Inspector, a res:// file list', st);
  a = await cam(); await drag('middle', 90, 0); b = await cam();
  check(moved(a.t, b.t) < 0.01 && moved(a.p, b.p) > 0.1, 'Godot-style: middle-drag orbits', { a, b });
  await page.keyboard.press('t'); await page.keyboard.press('y'); await page.waitForTimeout(100);
  const ty = await E(() => ({ local: window.__en().editor.localSpace, snap: window.__en().editor.vp.snap }));
  await page.keyboard.press('t'); await page.keyboard.press('y');
  await page.keyboard.press('Control+F3'); await page.waitForTimeout(400);
  const ws = await E(() => ({ ws: window.__en().layout.workspace, shown: getComputedStyle(document.querySelector('.lay-ws')).display !== 'none', view: getComputedStyle(document.querySelector('.se-view')).display }));
  check(ty.local && ty.snap && ws.ws === 'script' && ws.shown && ws.view === 'none', 'Godot-style: T for local axes, Y for snap, Ctrl+F3 opens the Script workspace', { ty, ws });
  await shot(page, 'layout-godot-script.png');
  await page.keyboard.press('Control+F2'); await page.waitForTimeout(300);
  const count0 = await E(() => window.__en().editor.doc.objects.length);
  const placed = await E(async ({ x, y }) => { const en = window.__en(); const it = en.assets.items().find((i) => i.name === 'Sphere'); const view = document.querySelector('.se-view'); const dt = new DataTransfer(); dt.setData('application/x-enterprise-asset', it.key);
    view.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y })); view.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y }));
    await new Promise((r) => setTimeout(r, 500)); return { n: en.editor.doc.objects.length, sel: en.editor.selected?.name }; }, canvas);
  check(placed.n === count0 + 1 && placed.sel === 'Sphere', 'dragging a ready-made shape from the assets into the view places it there', { count0, placed });
  // the choice is remembered
  await page.reload(); await page.waitForSelector('.se', { timeout: 30000 }); await page.waitForTimeout(1200);
  await E(async () => { const { shell } = await import('/src/core/shell.js'); window.__en = () => shell.instance('engine'); });
  check(await E(() => document.querySelector('.se').dataset.layout === 'godot'), 'the chosen layout is remembered');
  // phones keep the usual layout with drawers
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.goto(srv.url + '#engine'); await phone.waitForSelector('.se', { timeout: 30000 }); await phone.waitForTimeout(1000);
  const ph = await phone.evaluate(() => ({ attr: document.querySelector('.se').dataset.layout || null, left: !!document.querySelector('.se > .se-left') }));
  check(ph.attr == null && ph.left, 'on a phone the editor keeps its phone layout', ph); await phone.close();
  await E(() => window.__en().layout.set('enterprise')); await page.waitForTimeout(300);
  check(await E(() => !document.querySelector('.se').dataset.layout && !!document.querySelector('.se > .se-left') && !!document.querySelector('.se-center > .se-toolbar')), 'back to the Enterprise layout: everything is where it was');
}

if (want('2d')) {
  // 2D games: flat physics on one plane, sprites (hitboxes, flipbooks, facing), parallax scenery, tile maps (collisions, tiles
  // changed in play), the 2D player (jump height you control, coyote time, jump buffer), stomping, blocks, the two starter games,
  // and in the editor: AI tools, tile painting with undo, importing sprite sheets, frames and GIFs, and the Assets panel folders.
  const open = async (html) => {
    const p = await browser.newPage({ viewport: { width: 800, height: 450 } });
    const logs = []; p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FILE|Failed to load/.test(m.text())) logs.push(m.text()); });
    await p.setContent(html); await p.waitForFunction(() => window.game?.physics && window.game.time.frame > 2, null, { timeout: 30000 });
    p.logs = logs; return p;
  };
  // Frame by frame: the game is paused and stepped 1/60 s at a time, so the timing tests do not depend on how fast the machine is.
  const step = (p, n = 1) => p.evaluate(async (n) => { const g = window.game; g.paused = true; for (let i = 0; i < n; i++) { g._step = true; await new Promise((r) => { const chk = () => (g._step ? requestAnimationFrame(chk) : r()); requestAnimationFrame(chk); }); } }, n);
  const key = (p, k, d = true) => p.evaluate(([k, d]) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { key: k })), [k, d]);
  // a key pressed for exactly one stepped frame, or pressed and held from the next frame (a paused game forgets presses between steps)
  const down = (p, k) => p.evaluate(async (k) => { const g = window.game; g.paused = true; dispatchEvent(new KeyboardEvent('keydown', { key: k })); g._step = true; await new Promise((r) => { const chk = () => (g._step ? requestAnimationFrame(chk) : r()); requestAnimationFrame(chk); }); }, k);
  const press = (p, k) => p.evaluate(async (k) => { const g = window.game; g.paused = true; dispatchEvent(new KeyboardEvent('keydown', { key: k })); g._step = true; await new Promise((r) => { const chk = () => (g._step ? requestAnimationFrame(chk) : r()); requestAnimationFrame(chk); }); dispatchEvent(new KeyboardEvent('keyup', { key: k })); }, k);
  const st = (p, n = 'Hero') => p.evaluate((n) => {
    const g = window.game; const e = g.sceneApi().find(n); const r = (v) => +(+v).toFixed(3); if (!e) return null;
    return { x: r(e.position.x), y: r(e.position.y), z: r(e.position.z), vx: r(e.body?.velocity.x || 0), vy: r(e.body?.velocity.y || 0), ground: !!e.onGround, flipX: !!e.flipX, anim: e.animation, hp: e.health, alive: e.alive !== false, rot: [r(e.object.rotation.x), r(e.object.rotation.y), r(e.object.rotation.z)], size: e.body ? [r(e.body.size.x), r(e.body.size.y)] : null, score: g.gameApi().score };
  }, n);
  const until = async (p, test, max = 120, n = 'Hero') => { let s; for (let i = 0; i < max; i++) { await step(p, 1); s = await st(p, n); if (s && test(s)) return { ...s, frames: i + 1 }; } return { ...s, frames: -1 }; };
  const teleport = (p, x, y, n = 'Hero') => p.evaluate(([x, y, n]) => { const e = window.game.sceneApi().find(n); e.position.set(x, y, 0); e.body?.velocity.set(0, 0, 0); }, [x, y, n]);

  const built = await page.evaluate(async () => {
    const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const N = await import('/src/apps/three/nodes-core.js');
    const graph = (blocks, links) => { const by = {}; const nodes = blocks.map(([k, type, values], i) => { const nd = N.newNode(type, i * 200, 0); Object.assign(nd.values, values || {}); by[k] = nd; return nd; }); return { nodes, links: links.map((l) => { const [a, b] = l.split('>'); const [an, ap = 'next'] = a.split('.'); const [bn, bp = 'in'] = b.split('.'); return { from: [by[an].id, ap], to: [by[bn].id, bp] }; }) }; };
    const s = B.newScene('2D'); s.settings.game2d = { on: true, view: 'side' }; s.objects = s.objects.filter((o) => o.name !== 'Ground'); const warnings = [];
    const add = (kind, o, extra) => { const r = B.newRecord(kind, o); Object.assign(r, o.extra || {}, extra || {}); if (o.graph) { const c = N.compileGraph(o.graph); warnings.push(...c.warnings); r.graphCode = c.code; } s.objects.push(r); return r; };
    const cells = {}; for (let x = -30; x < 30; x++) { cells[`${x},-1`] = 0; cells[`${x},-2`] = 1; } // grass on dirt: the ground's top is at y 0
    for (let x = 12; x < 18; x++) cells[`${x},2`] = 3; // a brick ledge from x 12 to 18, its top at y 3
    for (let x = -9; x < -6; x++) cells[`${x},2`] = 4; // a plank shelf from x -9 to -6 (a crate sits on it)
    cells['8,0'] = 6; // a bush: scenery, things pass through it
    for (let x = 22; x < 28; x++) cells[`${x},6`] = 4; // a high plank platform from x 22 to 28, its top at y 7 (a walker paces on it)
    const snip = async (name) => (await import('/src/apps/three/engine.js')).SNIPPETS?.find((x) => x[0] === name)?.[1];
    add('tilemap', { name: 'Tiles', cells });
    add('sprite', { art: 'slime', name: 'Walker', position: [24.5, 7.6, 0] }, { behaviors: [], physics: { body: 'dynamic' }, scripts: [{ id: 'scr_w', name: 'Script', code: await snip('2D: turn around at walls and edges') }] });
    add('sprite', { art: 'hero', name: 'Hero', position: [0, 0.5, 0], extra: { scripts: [{ id: 'scr_b', name: 'Script', code: await snip('2D: break bricks from below') }] }, graph: graph([['k', 'event.key', { key: 'f' }], ['fc', 'act.face2d', { dir: 'the other way' }], ['g', 'event.key', { key: 'g' }], ['sv', 'act.setVar', { name: 'under' }], ['ta', 'val.tileAt', { where: 'below this object' }]], ['k>fc', 'g>sv', 'ta.value>sv.value']) });
    add('sprite', { art: 'coin', name: 'Coin', position: [3, 0.6, 0] });
    add('sprite', { art: 'crate', name: 'Shelf crate', position: [-7.5, 4.5, 0] });
    add('sprite', { art: 'crate', name: 'Bush crate', position: [8.5, 3, 0] });
    add('sprite', { art: 'crate', name: 'Tilted', position: [27, 5, 0], rotation: [0, 0, 30] });
    add('sprite', { art: 'hills', name: 'Hills', position: [0, 2, -6] });
    add('sprite', { art: 'slime', name: 'Slime 1', position: [-15, 0.5, 0] });
    add('sprite', { art: 'slime', name: 'Slime 2', position: [-24, 0.5, 0] });
    add('empty', { name: 'Rules', position: [0, 8, 0], graph: graph([['s', 'event.start'], ['t', 'act.setTile', { tile: 'Stone', where: 'at x and y', x: 10.5, y: 0.5 }]], ['s>t']) });
    const codes = Object.fromEntries(s.objects.filter((r) => r.graphCode).map((r) => [r.name, r.graphCode]));
    return { html: await G.gameHTML(s, { assets: [], getBlob: async () => null, fontURL: '/vendor/three/helvetiker_regular.typeface.json' }), warnings, codes };
  });
  check(!built.warnings.length && /scene\.setTile\(10\.5, 0\.5, "Stone"\)/.test(built.codes.Rules) && /self\.flipX = !self\.flipX/.test(built.codes.Hero) && /scene\.tileNameAt\(self\.position\.x, self\.position\.y - /.test(built.codes.Hero), 'the 2D blocks (face left or right, set a tile, tile at) compile', built);
  const p = await open(built.html);
  await p.waitForFunction(() => window.game.time.elapsed > 1.5, null, { timeout: 60000, polling: 50 });
  const a = await p.evaluate(() => { const g = window.game, s = g.sceneApi(); const one = (n) => { const e = s.find(n); return e && { p: e.position.toArray().map((v) => +v.toFixed(3)), r: [e.object.rotation.x, e.object.rotation.y].map((v) => +v.toFixed(4)) }; }; return { is2D: g.gameApi().is2D, view: g.gameApi().view2D, shelf: one('Shelf crate'), bush: one('Bush crate'), tilted: one('Tilted'), stone: s.tileNameAt(10.5, 0.5), brick: s.tileNameAt(12.2, 2.5), none: s.tileNameAt(0, 5), num: s.tileAt(12.2, 2.5) }; });
  check(a.is2D === true && a.view === 'side', 'a 2D game knows it is 2D (game.is2D, game.view2D)', a);
  check(Math.abs(a.shelf.p[1] - 3.5) < 0.06 && Math.abs(a.bush.p[1] - 0.5) < 0.06, 'tiles are solid where they should be: a crate lands on a plank shelf, another falls through a bush onto the grass', a);
  check(a.tilted.p[2] === 0 && a.tilted.r.every((v) => Math.abs(v) < 1e-3), 'flat physics: a tumbling crate stays on the play plane and only turns in it', a.tilted);
  check(a.stone === 'Stone' && a.brick === 'Bricks' && a.num === 3 && !a.none, 'the "set a tile" block ran when the game started, and tiles can be read by name and number', a);
  const h0 = await st(p);
  check(h0.ground && Math.abs(h0.y - 0.5) < 0.06 && h0.size[0] === 0.7 && h0.size[1] === 0.9 && h0.anim === 'Idle' && h0.hp === 3, 'the starter hero stands on the grass with a hitbox smaller than its picture, playing Idle, with 3 health', h0);
  // run right: the flipbook plays Run, the coin is collected, and the hills scroll slower than the camera
  const cam0 = await p.evaluate(() => ({ cam: window.game.camera.position.x, hills: window.game.sceneApi().find('Hills').position.x }));
  await key(p, 'd'); await step(p, 40); const run1 = await st(p);
  const cam1 = await p.evaluate(() => ({ cam: window.game.camera.position.x, hills: window.game.sceneApi().find('Hills').position.x, coin: window.game.sceneApi().find('Coin')?.alive !== false && !!window.game.sceneApi().find('Coin') }));
  check(Math.abs(run1.vx - 6) < 0.3 && run1.anim === 'Run' && !run1.flipX && run1.x > 3 && !cam1.coin && run1.score > 0, 'the 2D player runs right at its speed, playing Run, and picks up a coin', { run1, cam1 });
  const ratio = (cam1.hills - cam0.hills) / (cam1.cam - cam0.cam);
  check(cam1.cam - cam0.cam > 0.5 && Math.abs(ratio - 0.7) < 0.08, 'parallax: the camera follows the player and far hills move with it at 70% (they look further away)', { cam0, cam1, ratio });
  await key(p, 'd', false); await key(p, 'a'); await step(p, 20); const left = await st(p); await key(p, 'a', false);
  check(left.vx < -3 && left.flipX, 'running left turns the sprite around', left);
  await until(p, (s) => Math.abs(s.vx) < 0.05, 60); // (while it moves, a sprite faces the way it goes)
  await press(p, 'f'); await step(p, 1); const flipped = await st(p); await press(p, 'g'); await step(p, 1);
  const under = await p.evaluate(() => window.game.state.under);
  check(!flipped.flipX && under === 'Grass', 'blocks: "face the other way" turns the hero, "tile at below this object" finds the grass', { flipped: flipped.flipX, under });
  // the jump: holding it reaches the jump height, a tap is a short hop
  await step(p, 30); const g0 = await st(p);
  await down(p, ' '); const held = await until(p, (s) => s.vy <= 0 && !s.ground, 90); await key(p, ' ', false);
  const land1 = await until(p, (s) => s.ground, 120);
  await step(p, 10); const g1 = await st(p); await down(p, ' '); await step(p, 3); await key(p, ' ', false); const tap = await until(p, (s) => s.vy <= 0, 60);
  const holdH = held.y - g0.y, tapH = tap.y - g1.y;
  check(g0.ground && Math.abs(holdH - 3.2) < 0.4 && land1.frames > 0 && tapH > 0.4 && tapH < holdH * 0.6, 'jumping: holding the button jumps the set height (3.2 m), a quick tap only hops', { holdH, tapH, g0, held, tap });
  await until(p, (s) => s.ground, 120);
  check(held.anim === 'Jump' || held.anim === 'Fall', 'the hero plays Jump in the air', held.anim);
  // coyote time: a jump pressed just after running off a ledge still works, one pressed much later does not
  const offLedge = async (late) => {
    await teleport(p, 16.8, 3.6); await step(p, 20); const on = await st(p); await key(p, 'd');
    const off = await until(p, (s) => !s.ground, 90); await step(p, late); await down(p, ' '); await step(p, 4); const s = await st(p); await key(p, ' ', false); await key(p, 'd', false);
    await until(p, (s) => s.ground && Math.abs(s.vy) < 0.1, 180); return { on, off, s };
  };
  const soon = await offLedge(3), late = await offLedge(14);
  check(soon.on.ground && Math.abs(soon.on.y - 3.5) < 0.06 && soon.off.frames > 0 && soon.s.vy > 4, 'coyote time: a jump pressed 1/20 s after running off a ledge still jumps', soon);
  check(late.s.vy < 0, '…but not one pressed a quarter of a second later (no double jump unless it is turned on)', late);
  // jump buffer: a jump pressed just before landing happens on landing
  await teleport(p, 4, 3.5); const near = await until(p, (s) => s.y < 0.95 && s.vy < 0, 90); await down(p, ' ');
  const buffered = await until(p, (s) => s.vy > 4, 12); await key(p, ' ', false); await until(p, (s) => s.ground && Math.abs(s.vy) < 0.1, 180);
  check(near.frames > 0 && buffered.frames > 0, 'jump buffer: a jump pressed a moment before landing still happens', { near, buffered });
  // stomping: landing on a slime beats it and bounces; walking into one hurts
  const pts0 = (await st(p)).score;
  await p.evaluate(() => { for (const n of ['Slime 1', 'Slime 2']) window.game.entities.find((e) => e.name === n).scripts.find((x) => x._label === 'Patrol')?.onActivate(false); });
  await step(p, 2); const sx = (await st(p, 'Slime 1')).x; await teleport(p, sx + 0.1, 2.4);
  let bounce = 0; let slime; for (let i = 0; i < 60; i++) { await step(p, 1); const h = await st(p); bounce = Math.max(bounce, h.vy); slime = await st(p, 'Slime 1'); if (!slime?.alive) break; }
  const afterStomp = await st(p);
  check((!slime || !slime.alive) && bounce > 3 && afterStomp.hp === 3 && afterStomp.score >= pts0 + 5, 'jumping on a slime beats it, bounces the hero up and scores, without hurting', { slime, bounce, afterStomp, pts0 });
  await until(p, (s) => s.ground, 120); const s2x = (await st(p, 'Slime 2')).x; await teleport(p, s2x + 1.6, 0.6); await step(p, 10);
  await key(p, 'a'); const bumped = await until(p, (s) => s.hp < 3, 60); await key(p, 'a', false);
  check(bumped.frames > 0 && bumped.hp === 2, 'walking into a slime from the side hurts', bumped);
  // tiles changed in play: take the shelf away and the crate falls; a new tile is solid at once
  await p.evaluate(() => { const s = window.game.sceneApi(); for (const x of [-8.5, -7.5, -6.5]) s.setTile(x, 2.5, null); s.setTile(20.5, 0.5, 'Bricks'); });
  await step(p, 60); const fell = await st(p, 'Shelf crate');
  await teleport(p, 20.5, 3, 'Bush crate'); await step(p, 60); const onNew = await st(p, 'Bush crate');
  check(Math.abs(fell.y - 0.5) < 0.06 && Math.abs(onNew.y - 1.5) < 0.06, 'tiles changed while playing: the crate falls when its shelf is removed, and lands on a brick put down', { fell, onNew });
  const solid = await p.evaluate(() => { const s = window.game.sceneApi(); return [s.solidAt(12.5, 2.5), s.solidAt(8.5, 0.5), s.solidAt(0, 5), s.solidAt(0, -0.5)]; });
  check(JSON.stringify(solid) === '[true,false,false,true]', 'scene.solidAt finds solid tiles (bricks, grass) and not scenery (a bush) or empty air', solid);
  let wmin = Infinity, wmax = -Infinity, wy = []; for (let i = 0; i < 8; i++) { await step(p, 30); const w = await st(p, 'Walker'); wmin = Math.min(wmin, w.x); wmax = Math.max(wmax, w.x); wy.push(w.y); }
  check(wmin > 21.9 && wmax < 28.1 && wmax - wmin > 3 && wy.every((y) => Math.abs(y - 7.5) < 0.1), 'the "turn around at walls and edges" example paces a platform without falling off', { wmin, wmax, wy });
  await teleport(p, 13, 0.6); await step(p, 20); const sc0 = (await st(p)).score; await down(p, ' '); await step(p, 40); await key(p, ' ', false); await until(p, (s) => s.ground && Math.abs(s.vy) < 0.1, 180);
  const broke = await p.evaluate(() => ({ tile: window.game.sceneApi().tileNameAt(13, 2.5), next: window.game.sceneApi().tileNameAt(14.5, 2.5), score: window.game.gameApi().score }));
  check(broke.tile === null && broke.next === 'Bricks' && broke.score === sc0 + 1, 'the "break bricks from below" example breaks the brick the hero jumps into, and only that one', { broke, sc0 });
  await teleport(p, 27, 0.6); await step(p, 120); const far = await p.evaluate(() => ({ cam: window.game.camera.position.x, hills: window.game.sceneApi().find('Hills').position.x }));
  check(far.cam > 12 && Math.abs(far.hills - far.cam) <= 4.01, 'repeating background scenery never ends: the hills keep up with the camera a whole repeat at a time', far);
  await shot(p, '2d-game.png');
  check(!p.logs.length, '2D game: no errors', p.logs); await p.close();

  // top view: nothing falls, the player walks in eight directions at the same speed, no jump button
  const top = await page.evaluate(async () => {
    const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js');
    const s = B.newScene('Top'); s.settings.game2d = { on: true, view: 'top' }; s.objects = s.objects.filter((o) => o.name !== 'Ground');
    const walls = {}; for (let i = -6; i <= 6; i++) { walls[`${i},6`] = 11; walls[`${i},-7`] = 11; walls[`6,${i}`] = 11; walls[`-7,${i}`] = 11; }
    s.objects.push(B.newRecord('tilemap', { name: 'Walls', cells: walls }), B.newRecord('sprite', { art: 'hero', name: 'Hero', position: [0.5, 0.5, 0] }), B.newRecord('sprite', { art: 'crate', name: 'Box', position: [-3, 3, 0] }));
    return G.gameHTML(s, { assets: [], getBlob: async () => null, fontURL: '/vendor/three/helvetiker_regular.typeface.json' });
  });
  const q = await open(top); await q.waitForFunction(() => window.game.time.elapsed > 1, null, { timeout: 60000, polling: 50 });
  const t0 = await st(q); const box0 = await st(q, 'Box');
  await key(q, 'd'); await key(q, 'w'); await step(q, 30); const diag = await st(q); await key(q, 'd', false); await key(q, 'w', false);
  const speed = Math.hypot(diag.vx, diag.vy);
  await key(q, 'w'); await step(q, 150); const wall = await st(q); await key(q, 'w', false); await step(q, 30); const box1 = await st(q, 'Box');
  check(Math.abs(t0.y - 0.5) < 0.01 && Math.abs(box1.y - box0.y) < 0.01, 'seen from above, nothing falls', { t0, box0, box1 });
  check(Math.abs(speed - 6) < 0.4 && diag.vx > 3 && diag.vy > 3, 'seen from above, the player walks diagonally at the same speed as straight', { diag, speed });
  check(Math.abs(wall.y - 5.6) < 0.05, 'a hedge wall stops the player (its hitbox touches the hedge)', wall);
  check(!q.logs.length, 'top view: no errors', q.logs); await q.close();

  // the starter games: run, collect, fall in the pit and lose a life, reach the flag; walk the garden and gather every gem
  for (const id of ['platformer2d', 'garden2d']) {
    const html = await page.evaluate(async (id) => { const T = await import('/src/apps/three/templates.js'); const G = await import('/src/apps/three/bundle.js'); return G.gameHTML(T.GAME_TEMPLATES.find((x) => x.id === id).make(), { assets: [], getBlob: async () => null, fontURL: '/vendor/three/helvetiker_regular.typeface.json' }); }, id);
    const g = await open(html); await g.waitForFunction(() => window.game.time.elapsed > 1, null, { timeout: 60000, polling: 50 });
    const info = (pg) => pg.evaluate(() => { const g = window.game; return { score: g.gameApi().score, lives: g.gameApi().lives, ended: g.ended, panel: g.endPanel?.textContent || '' }; });
    if (id === 'platformer2d') {
      await key(g, 'd'); await step(g, 50); await key(g, 'd', false); const ran = { ...(await st(g)), ...(await info(g)) };
      await teleport(g, 11, 1); await step(g, 150); const pit = { ...(await st(g)), ...(await info(g)) };
      await teleport(g, 62.5, 1.5); await step(g, 20); await key(g, 'd'); await step(g, 60); await key(g, 'd', false); const end = await info(g);
      check(ran.score > 0 && ran.anim === 'Run', '2D platformer: the hero runs and collects coins', ran);
      check(pit.lives === 2 && pit.x < -5, '2D platformer: falling into the pit costs a life and starts again', pit);
      check(end.ended, '2D platformer: reaching the flag ends the level', end);
    } else {
      const gems = await g.evaluate(async () => { const g = window.game; const pl = g.sceneApi().player; g.paused = false; for (const e of g.entities.filter((e) => e.alive && /Gem/.test(e.name))) { pl.position.set(e.position.x, e.position.y, 0); pl.body.velocity.set(0, 0, 0); await new Promise((r) => setTimeout(r, 300)); } await new Promise((r) => setTimeout(r, 400)); return { score: g.gameApi().score, ended: g.ended }; });
      check(gems.score >= 40 && gems.ended, '2D gem garden: gathering every gem wins', gems);
    }
    await shot(g, `2d-${id}.png`);
    check(!g.logs.length, id + ': no errors', g.logs); await g.close();
  }

  // the editor: AI tools build a 2D level, tiles are painted with undo, and pictures become sprites and tilesets
  const E2 = (fn, arg) => page.evaluate(fn, arg);
  await page.keyboard.press('Escape');
  await E2(async () => { const { shell } = await import('/src/core/shell.js'); window.__en = () => shell.instance('engine'); window.__en().editor.addScene?.(); localStorage.setItem('enterprise.engine.layoutChosen', '1'); });
  await page.waitForTimeout(400);
  const ai = (name, a) => E2(async ([n, a]) => { const t = window.__en().aiTools().find((x) => x.name === n); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + n }; }, [name, a]);
  const m = await ai('set_2d_mode', { mode: 'side', pixel_art: true });
  const mode = await E2(() => { const ed = window.__en().editor; return { g2: ed.doc.settings.game2d, is2D: ed.vp.is2D, bg: ed.doc.settings.background }; });
  check(m.ok && mode.g2?.on && mode.g2.view === 'side' && mode.g2.pixel && mode.is2D && mode.bg, 'AI: set_2d_mode makes the scene a 2D side view (pixel art, a sky colour)', { m, mode });
  await E2(() => { const ed = window.__en().editor; const gr = ed.doc.objects.find((o) => o.name === 'Ground'); if (gr) ed.removeObject(gr.id); });
  const p1 = await ai('paint_tiles', { tile: 'Grass', rect: { x: -10, y: -1, width: 20, height: 1 } });
  const p2 = await ai('paint_tiles', { map: 'Ground', tile: 'dirt', rect: { x: -10, y: -3, width: 20, height: 2 } });
  const p3 = await ai('paint_tiles', { map: 'Ground', tile: 'none', cells: [[0, -1], [1, -1]] });
  const bad = await ai('paint_tiles', { tile: 'Lava', cells: [[0, 0]] });
  const s1 = await ai('add_sprite', { art: 'hero', x: -6 }); const s2 = await ai('add_sprite', { art: 'slime', x: 4, name: 'Blob' }); const s3 = await ai('add_sprite', { art: 'dragon' });
  check(p1.ok && p1.map === 'Ground' && p1.changed === 20 && p2.ok && p2.tiles === 60 && p3.ok && p3.tiles === 58 && /No tile called Lava/.test(bad.error) && /Grass/.test(bad.error), 'AI: paint_tiles makes a ground tile map, paints rectangles, clears tiles, and lists the tiles when one is unknown', { p1, p2, p3, bad });
  check(s1.ok && s1.behaviors.includes('player2d') && s1.animations.includes('Run') && Math.abs(s1.position[1] - 0.5) < 1e-6 && s2.name === 'Blob' && s2.behaviors.includes('patrol') && /Starter art/.test(s3.error), 'AI: add_sprite places starter sprites standing on the ground, with their behaviors and animations', { s1, s2, s3 });
  // the hitbox can be changed in the Inspector
  const hbx = await E2(async () => {
    const ed = window.__en().editor; const r = ed.doc.objects.find((o) => o.name === 'Blob'); ed.select(r.id); await new Promise((res) => setTimeout(res, 300));
    const inp = (t) => [...document.querySelectorAll('.field')].find((f) => f.querySelector('.field-label')?.textContent === t)?.querySelector('input');
    const w = inp('Hitbox width %'), hh = inp('Hitbox height %'); const before = [w?.value, hh?.value];
    if (w) { w.value = '50'; w.dispatchEvent(new Event('change')); } await new Promise((res) => setTimeout(res, 200));
    return { before, after: ed.rec(r.id).sprite.hitbox, built: ed.vp.objects.get(r.id)?.userData.hitbox };
  });
  check(hbx.before[0] === '85' && hbx.before[1] === '62' && hbx.after?.[0] === 0.5 && hbx.after[1] === 0.62 && hbx.built?.[0] === 0.5, 'the Inspector shows a sprite’s hitbox and changes it', hbx);
  // painting by hand: the brush, a box, and undo
  const tm = await E2(async () => { const ed = window.__en().editor; const r = ed.doc.objects.find((o) => o.name === 'Ground'); ed.select(r.id); ed.tileMode.enter(r.id); await new Promise((res) => setTimeout(res, 200)); const n0 = Object.keys(r.tilemap.cells).length; const T = ed.tileMode; const c = []; for (let x = 3; x < 7; x++) c.push([x, 2]); T.paint(c, 3); const n1 = Object.keys(ed.rec(r.id).tilemap.cells).length; ed.undo(); const n2 = Object.keys(ed.rec(r.id).tilemap.cells).length; ed.redo(); const n3 = Object.keys(ed.rec(r.id).tilemap.cells).length; return { n0, n1, n2, n3, tool: ed.tool?.name, pal: document.querySelectorAll('.tm-pal button').length }; });
  check(tm.n1 === tm.n0 + 4 && tm.n2 === tm.n0 && tm.n3 === tm.n1 && tm.pal === 12, 'tile painting: four bricks painted, undone and redone; the palette shows all 12 starter tiles', tm);
  await shot(page, '2d-editor-paint.png');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // sprite sheets, frames and GIFs dropped in become animated sprites, and land in the Assets panel's Sprites folder
  const imp = await E2(async () => {
    const ed = window.__en().editor; const en = window.__en();
    const file = (w, h, draw, name) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return new Promise((res) => c.toBlob((b) => res(new File([b], name, { type: 'image/png' })))); };
    const sheet = await file(6 * 24, 24, (g) => { for (let i = 0; i < 6; i++) { g.fillStyle = '#e44'; g.fillRect(i * 24 + 3, 3 + (i % 2), 18, 17); } }, 'walker.png');
    await ed.acceptFiles([sheet]); const a = ed.selected;
    const frames = []; for (const [n, i] of [['knight_run_2.png', 1], ['knight_run_1.png', 0], ['knight_run_3.png', 2], ['knight_idle_1.png', 0], ['knight_idle_2.png', 1]]) frames.push(await file(20, 30, (g) => { g.fillStyle = '#4a4'; g.fillRect(2 + i, 2, 14, 26); }, n));
    await ed.acceptFiles(frames); const b = ed.selected;
    // a tiny animated GIF: 3 frames of 8 × 8, 120 ms each (a clear code every 2 pixels keeps the codes 3 bits wide)
    const W = 8, H = 8; const bytes = []; const push = (...v) => bytes.push(...v); const u16 = (v) => push(v & 255, v >> 8);
    push(...[...'GIF89a'].map((c) => c.charCodeAt(0))); u16(W); u16(H); push(0x80, 0, 0); push(0, 0, 0, 255, 60, 60);
    push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);
    for (let f = 0; f < 3; f++) {
      push(0x21, 0xf9, 4, 0x09, 12, 0, 0, 0); push(0x2c); u16(0); u16(0); u16(W); u16(H); push(0);
      const px = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.push(x >= f * 2 && x < f * 2 + 3 && y > 1 && y < 6 ? 1 : 0);
      const codes = []; for (let i = 0; i < px.length; i++) { if (i % 2 === 0) codes.push(4); codes.push(px[i]); } codes.push(5);
      let acc = 0, n = 0; const data = []; for (const c of codes) { acc |= c << n; n += 3; while (n >= 8) { data.push(acc & 255); acc >>= 8; n -= 8; } } if (n) data.push(acc & 255);
      push(2); for (let i = 0; i < data.length; i += 255) { const part = data.slice(i, i + 255); push(part.length, ...part); } push(0);
    }
    push(0x3b);
    await ed.acceptFiles([new File([new Uint8Array(bytes)], 'blink_walk.gif', { type: 'image/gif' })]); const c = ed.selected;
    en.assets.refresh(); const items = en.assets.items().filter((x) => x.folder === 'sprites').map((x) => x.name);
    // using a sprite from the Assets panel makes the same animated sprite again
    const it = en.assets.items().find((x) => x.folder === 'sprites' && /knight/i.test(x.name)); const n0 = ed.doc.objects.length; const again = await en.assets.use(it.key); const added = ed.doc.objects.length - n0;
    // a tileset picture goes to Tilesets, and using it makes a tile map that paints with it
    const ts = await file(64, 32, (g) => { const cols = ['#c33', '#3c3', '#33c', '#cc3', '#3cc', '#c3c', '#999', '#555']; for (let i = 0; i < 8; i++) { g.fillStyle = cols[i]; g.fillRect((i % 4) * 16, Math.floor(i / 4) * 16, 16, 16); } }, 'dungeon_tiles.png');
    const asset = await en.editor.project.assets.add(ts, { name: 'dungeon_tiles.png', type: 'image', meta: { tileset: true } }); en.assets.refresh();
    const tsItem = en.assets.items().find((x) => x.key === 'asset:' + asset.id); ed.select(null); const map = await en.assets.use(tsItem.key);
    await new Promise((r) => setTimeout(r, 300)); if (ed.tool?.name) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const pick = (r) => r && { name: r.name, type: r.type, cols: r.sprite?.cols, rows: r.sprite?.rows, count: r.sprite?.count, anims: (r.anims || []).map((x) => `${x.name}:${x.frames.length}@${x.fps}`) };
    return { sheet: pick(a), frames: pick(b), gif: pick(c), items, again: pick(again), added, tsFolder: tsItem?.folder, map: map && { type: map.type, cols: map.tilemap?.cols, rows: map.tilemap?.rows, image: map.tilemap?.image === asset.id, px: map.tilemap?.px } };
  });
  check(imp.sheet?.type === 'sprite' && imp.sheet.cols === 6 && imp.sheet.anims.length === 1 && imp.sheet.anims[0].startsWith('Animation:6'), 'a dropped sprite sheet is cut into its 6 frames and animated', imp.sheet);
  check(imp.frames?.type === 'sprite' && imp.frames.anims.some((x) => x.startsWith('Run:3')) && imp.frames.anims.some((x) => x.startsWith('Idle:2')) && /knight/i.test(imp.frames.name), 'separate frame pictures become one sprite, with Run and Idle animations named from the files', imp.frames);
  check(imp.gif?.type === 'sprite' && imp.gif.cols * imp.gif.rows >= 3 && imp.gif.anims[0]?.startsWith('Animation:3'), 'an animated GIF becomes a sprite with its frames and speed', imp.gif);
  check(imp.items.length >= 3 && imp.again?.type === 'sprite' && imp.again.anims.length === imp.frames.anims.length && imp.added === 1, 'the Assets panel keeps imported sprites in a Sprites folder, and using one adds the same animated sprite', imp);
  check(imp.tsFolder === 'tilesets' && imp.map?.type === 'tilemap' && imp.map.cols === 4 && imp.map.rows === 2 && imp.map.image && imp.map.px === 16, 'a tileset goes in the Tilesets folder, and using it makes a tile map cut into its 16-pixel tiles', imp.map);
  await shot(page, '2d-editor.png');
  const touch = await E2(async () => { const C = await import('/src/apps/three/controls.js'); const B = await import('/src/apps/three/build.js'); const plan = (view) => { const s = B.newScene('T'); s.settings.game2d = { on: true, view }; s.objects.push(B.newRecord('sprite', { art: 'hero', name: 'Hero' })); return C.touchPlan ? C.touchPlan(s) : null; }; return { side: plan('side'), top: plan('top') }; });
  const names = (pl) => JSON.stringify(pl || {});
  check(/jump/i.test(names(touch.side)) && !/jump/i.test(names(touch.top)), 'on phones the 2D side view gets a jump button, the top view does not', touch);
}

if (want('levels')) {
  // Levels and a title screen: the title waits for the player; a Goal leads on to the next level (the score, lives and game.state
  // carry on, keys stay behind); collecting everything can also lead on; the last level's Goal wins; game.goTo opens a scene by
  // name; a Goal can name the scene it leads to; Restart goes back to the start. In the editor: the Levels panel, the AI tools,
  // taking a level out, deleting one, and exporting the whole game from its first level.
  const openGame = async (html, ready) => {
    const p = await browser.newPage({ viewport: { width: 800, height: 450 } });
    const logs = []; p.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FILE|Failed to load/.test(m.text())) logs.push(m.text()); });
    await p.setContent(html); await p.waitForFunction(ready, null, { timeout: 30000 });
    p.logs = logs; return p;
  };
  const lv = (p) => p.evaluate(() => { const g = window.game, a = g.gameApi(); return { level: a.level, name: a.levelName, levels: a.levels, next: a.hasNextLevel, score: a.score, lives: a.lives, state: { ...a.state }, key: a.has('Gold key'), ended: g.ended, panel: g.endPanel?.textContent || '', title: !!g.titleEl, frame: g.time.frame, hero: g.sceneApi().find('Hero') ? +g.sceneApi().find('Hero').position.x.toFixed(2) : null, hud: [...document.querySelectorAll('.eg-text')].map((e) => e.textContent).join(' | ') }; });
  const onto = (p, name) => p.evaluate((n) => { const g = window.game, s = g.sceneApi(); const t = s.find(n), h = s.find('Hero'); h.position.set(t.position.x, t.position.y, 0); h.body?.velocity.set(0, 0, 0); }, name);
  const tap = (p, k) => p.evaluate(async (k) => { dispatchEvent(new KeyboardEvent('keydown', { key: k })); await new Promise((r) => setTimeout(r, 120)); dispatchEvent(new KeyboardEvent('keyup', { key: k })); }, k);
  const waitLevel = (p, test) => p.waitForFunction(test, null, { timeout: 8000, polling: 30 }).then(() => true, () => false);

  const made = await page.evaluate(async () => {
    const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const N = await import('/src/apps/three/nodes-core.js');
    const level = (name, settings, extra) => {
      const s = B.newScene(name); s.settings.game2d = { on: true, view: 'side' }; Object.assign(s.settings, settings || {}); s.objects = s.objects.filter((o) => o.name !== 'Ground');
      const cells = {}; for (let x = -12; x < 30; x++) cells[`${x},-1`] = 0;
      const add = (kind, o, more) => { const r = B.newRecord(kind, o); Object.assign(r, more || {}); s.objects.push(r); return r; };
      add('tilemap', { name: 'Tiles', cells }); add('sprite', { art: 'hero', name: 'Hero', position: [0, 0.5, 0] });
      extra?.(add); return s;
    };
    const graph = (blocks, links) => { const by = {}; const nodes = blocks.map(([k, type, values], i) => { const nd = N.newNode(type, i * 200, 0); Object.assign(nd.values, values || {}); by[k] = nd; return nd; }); return { nodes, links: links.map((l) => { const [a, b] = l.split('>'); return { id: 'l' + a + b, from: [by[a].id, 'next'], to: [by[b].id, 'in'] }; }) }; };
    const blocks = graph([['k', 'event.key', { key: 'n' }], ['nx', 'game.nextLevel']], ['k>nx']); const c1 = N.compileGraph(blocks);
    const c2 = N.compileGraph(graph([['k', 'event.key', { key: 'b' }], ['go', 'game.goTo', { scene: 'Boss room' }]], ['k>go']));
    const c3 = N.compileGraph({ nodes: [Object.assign(N.newNode('act.setVar', 0, 0), { id: 'sv' }), Object.assign(N.newNode('val.level', 0, 100), { id: 'vl' }), Object.assign(N.newNode('event.start', 0, -100), { id: 'st' })], links: [{ id: 'a', from: ['st', 'next'], to: ['sv', 'in'] }, { id: 'b', from: ['vl', 'value'], to: ['sv', 'value'] }] });
    const L1 = level('Level 1', { lives: 3 }, (add) => {
      add('sprite', { art: 'flag', name: 'Flag', position: [8, 1, 0] });
      add('empty', { name: 'Rules', position: [0, 6, 0] }, { scripts: [{ id: 'scr_r', name: 'Script', code: "function start() { game.state.visits = (game.state.visits || 0) + 1; }\nfunction update() { if (input.pressed('k')) game.goTo('Secret'); }\n" }], graphCode: c1.code });
    });
    const L2 = level('Level 2', { lives: 9, winWhenCollected: true }, (add) => { add('sprite', { art: 'coin', name: 'Coin', position: [4, 0.6, 0] }); add('sprite', { art: 'flag', name: 'Far flag', position: [25, 1, 0] }); });
    const L3 = level('Boss room', {}, (add) => { add('sprite', { art: 'flag', name: 'Flag', position: [8, 1, 0] }, { behaviors: [{ type: 'goal', message: 'The end!' }] }); });
    const S = level('Secret', {}, (add) => { add('sprite', { art: 'flag', name: 'Door', position: [8, 1, 0] }, { behaviors: [{ type: 'goal', scene: 'boss ROOM' }] }); });
    const html = await G.gameHTML(L1, { levels: [L1, L2, L3], scenes: [S], titleScreen: { on: true, text: 'Slime Quest', subtitle: 'Three short levels' }, assets: [], getBlob: async () => null });
    return { html, codes: [c1.code, c2.code, c3.code], warnings: [...c1.warnings, ...c2.warnings, ...c3.warnings] };
  });
  check(!made.warnings.length && /game\.nextLevel\(\)/.test(made.codes[0]) && /game\.goTo\(String\("Boss room"\)\)/.test(made.codes[1]) && /game\.level/.test(made.codes[2]), 'the level blocks (go to the next level, go to scene, level number) compile', made.codes);
  const p = await openGame(made.html, () => !!window.game?.titleEl);
  await p.waitForTimeout(400);
  const t0 = await p.evaluate(() => ({ h1: document.querySelector('.eg-title h1')?.textContent, sub: document.querySelector('.eg-title .sub')?.textContent, how: document.querySelector('.eg-title .how')?.textContent, frame: window.game.time.frame, page: document.title, z: getComputedStyle(document.querySelector('.eg-title')).zIndex }));
  await shot(p, 'levels-title.png');
  check(t0.h1 === 'Slime Quest' && t0.sub === 'Three short levels' && /Enter or Space/.test(t0.how) && t0.frame === 0 && t0.page === 'Slime Quest' && +t0.z > 5, 'a title screen shows before the game, which waits for the player', t0);
  await tap(p, 'Enter');
  await p.waitForFunction(() => !window.game.titleEl && window.game.time.frame > 5, null, { timeout: 8000 });
  const s1 = await lv(p);
  check(s1.level === 1 && s1.name === 'Level 1' && JSON.stringify(s1.levels) === '["Level 1","Level 2","Boss room"]' && s1.next && s1.lives === 3 && s1.state.visits === 1, 'Enter starts the game on level 1, which knows its levels', s1);
  await p.evaluate(() => { const a = window.game.gameApi(); a.score = 7; a.give('Gold key'); a.state.carried = 'yes'; });
  await onto(p, 'Flag');
  await p.waitForFunction(() => window.game._lv, null, { timeout: 5000, polling: 20 });
  await p.waitForTimeout(200);
  const fade = await p.evaluate(() => ({ text: window.game._fadeEl?.textContent, op: window.game._fadeEl?.style.opacity, z: getComputedStyle(window.game._fadeEl).zIndex }));
  await shot(p, 'levels-fade.png');
  const reached2 = await waitLevel(p, () => window.game.gameApi().level === 2 && !window.game._lv);
  const s2 = await lv(p);
  check(fade.text === 'Level 2' && fade.op === '1' && +fade.z > 5, 'reaching the Goal fades to the next level, showing its name', fade);
  check(reached2 && s2.name === 'Level 2' && s2.score === 7 && s2.lives === 3 && s2.state.carried === 'yes' && s2.state.visits === 1 && !s2.key && s2.hero === 0 && /Score: 7/.test(s2.hud) && /♥ 3/.test(s2.hud), 'on level 2 the score, lives and game.state carried on (not level 2’s own 9 lives), keys stayed behind, and the player starts at its start', s2);
  await onto(p, 'Coin');
  const reached3 = await waitLevel(p, () => window.game.gameApi().level === 3 && !window.game._lv);
  const s3 = await lv(p);
  check(reached3 && s3.name === 'Boss room' && !s3.next && s3.score > 7, 'collecting everything on a level set to win that way leads on to the next level instead', s3);
  await onto(p, 'Flag');
  await p.waitForFunction(() => window.game.ended, null, { timeout: 5000 });
  const s4 = await lv(p);
  check(s4.ended && /The end!/.test(s4.panel) && s4.level === 3, 'the last level’s Goal wins the game, with its message', s4);
  await p.evaluate(() => window.game.restart()); await p.waitForTimeout(300);
  const s5 = await lv(p);
  check(s5.level === 1 && s5.score === 0 && s5.lives === 3 && !s5.title && !s5.ended && s5.state.visits === 1 && !s5.state.carried, 'Play again goes back to level 1 with a fresh score and lives (no title screen in between)', s5);
  await tap(p, 'n');
  const viaBlock = await waitLevel(p, () => window.game.gameApi().level === 2 && !window.game._lv);
  check(viaBlock, 'the "go to the next level" block moves on to level 2', await lv(p));
  await p.evaluate(() => window.game.restart()); await p.waitForTimeout(300);
  await tap(p, 'k');
  const secret = await waitLevel(p, () => window.game.gameApi().levelName === 'Secret' && !window.game._lv);
  const s6 = await lv(p);
  const bad = await p.evaluate(() => window.game.gameApi().goTo('Nope'));
  check(secret && s6.level === 0 && !s6.next && bad === false && p.logs.some((l) => /no scene called “Nope”/.test(l)), 'game.goTo opens a scene by name (not one of the levels: level 0), and an unknown name is reported', { s6, bad, logs: p.logs });
  await onto(p, 'Door');
  const named = await waitLevel(p, () => window.game.gameApi().levelName === 'Boss room' && !window.game._lv);
  const fin = await p.evaluate(() => { const a = window.game.gameApi(); a.nextLevel(); return { ended: window.game.ended, panel: window.game.endPanel?.textContent || '' }; });
  check(named && fin.ended && /finished the game/.test(fin.panel), 'a Goal set to a scene goes there (any capitals), and game.nextLevel() on the last level wins', { named, fin });
  const logs = p.logs.filter((l) => !/no scene called “Nope”/.test(l));
  check(!logs.length, 'levels: no errors', logs); await p.close();

  // the editor: AI tools add levels and a title screen, the Levels panel lists them, a level can be taken out or deleted, and the export starts at the first level
  const E3 = (fn, arg) => page.evaluate(fn, arg);
  await page.keyboard.press('Escape');
  await E3(async () => { const { shell } = await import('/src/core/shell.js'); window.__en = () => shell.instance('engine'); localStorage.setItem('enterprise.engine.layoutChosen', '1'); });
  await page.waitForTimeout(300);
  await E3(async () => { const E = window.__en().editor; E.addScene(); E.edit('Rename scene', () => { E.doc.name = 'World 1'; }); });
  const ai3 = (name, a) => E3(async ([n, a]) => { const t = window.__en().aiTools().find((x) => x.name === n); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + n }; }, [name, a]);
  await ai3('set_2d_mode', { mode: 'side' }); await ai3('paint_tiles', { tile: 'Grass', rect: { x: -10, y: -1, width: 30, height: 1 } });
  await ai3('add_sprite', { art: 'hero' }); await ai3('add_sprite', { art: 'flag', x: 12 });
  const a1 = await ai3('add_level', { how: 'copy' });
  const a2 = await ai3('add_level', { how: 'empty', name: 'Boss room' });
  const bossObjs = await E3(() => { const E = window.__en().editor; return { name: E.doc.name, objs: E.doc.objects.map((o) => o.name), g2: !!E.doc.settings.game2d?.on }; });
  const a3 = await ai3('set_title_screen', { title: 'Slime Quest', subtitle: 'Three short levels' });
  const a4 = await ai3('add_level', { how: 'World 1' });
  check(a1.ok && a1.level === 'World 2' && a1.number === 2 && a2.ok && a2.level === 'Boss room' && a2.number === 3 && JSON.stringify(a2.levels) === '["World 1","World 2","Boss room"]', 'AI: add_level adds the next level (a copy, then an empty one) after the open scene', { a1, a2 });
  check(bossObjs.name === 'Boss room' && bossObjs.objs.includes('Hero') && bossObjs.g2, 'an empty level keeps the player and the 2D view', bossObjs);
  check(a3.ok && a3.scene === 'World 1' && a3.title?.on && a3.title.text === 'Slime Quest' && a4.error && /already/.test(a4.error), 'AI: set_title_screen puts the title on the first level; a level cannot be added twice', { a3, a4 });
  const panel = await E3(async () => { const E = window.__en().editor; E.select(null); E.refresh(); await new Promise((r) => setTimeout(r, 250)); document.querySelector('.en-lvs')?.scrollIntoView({ block: 'center' }); document.querySelectorAll('.toast').forEach((t) => t.remove()); return { rows: [...document.querySelectorAll('.en-lv')].map((r) => r.querySelector('.en-lv-name')?.textContent), on: document.querySelector('.en-lv.on .en-lv-name')?.textContent, title: [...document.querySelectorAll('label.row.small')].some((l) => /Title screen/.test(l.textContent)), names: window.__en().levelNames() }; });
  await shot(page, 'levels-editor.png');
  check(JSON.stringify(panel.rows) === '["World 1","World 2","Boss room"]' && panel.on === 'Boss room' && panel.title && panel.names.length === 3, 'the scene settings list the levels in order, the open one marked, with a title screen switch', panel);
  const ex = await E3(async () => {
    const E = window.__en().editor; const w1 = E.scenes.find((s) => s.name === 'World 1'); const B = await import('/src/apps/three/build.js');
    const sec = B.newScene('Secret room'); E.scenes.push(sec);
    const holder = B.newRecord('empty', { name: 'Door script' }); holder.scripts = [{ id: 'scr_d', name: 'Script', code: "function update() { if (input.pressed('k')) game.goTo('Secret room'); }" }]; w1.objects.push(holder);
    const { doc, html } = await window.__en().exportGame(); const data = JSON.parse(html.match(/window\.__GAME__ = (.*?);<\/script>/s)[1]);
    return { html, start: doc.name, open: E.doc.name, levelIds: data.levelIds?.length, scenes: (data.scenes || []).map((s) => s.name).sort(), title: data.title, page: /<title>Slime Quest<\/title>/.test(html) };
  });
  check(ex.start === 'World 1' && ex.open === 'Boss room' && ex.levelIds === 3 && JSON.stringify(ex.scenes) === '["Boss room","Secret room","World 2"]' && ex.title?.text === 'Slime Quest' && ex.page, 'exporting the game starts at its first level and carries every level, the scenes scripts go to and the title screen', { ...ex, html: undefined });
  const q = await openGame(ex.html, () => !!window.game?.titleEl);
  await q.waitForTimeout(400); await tap(q, ' ');
  await q.waitForFunction(() => !window.game.titleEl && window.game.time.frame > 3, null, { timeout: 8000 });
  const qs = await lv(q);
  check(JSON.stringify(qs.levels) === '["World 1","World 2","Boss room"]' && qs.level === 1 && !q.logs.length, 'the exported game plays from its title screen (Space starts it) into level 1 of 3', { qs, logs: q.logs }); await q.close();
  const cut = await E3(async () => {
    const en = window.__en(), E = en.editor; const row = [...document.querySelectorAll('.en-lv')].find((r) => r.querySelector('.en-lv-name')?.textContent === 'World 2');
    row.querySelector('button[aria-label^="Take it out"]').click(); await new Promise((r) => setTimeout(r, 200));
    const afterUnlink = { names: en.levelNames(), kept: E.scenes.some((s) => s.name === 'World 2') };
    E.openScene(E.scenes.find((s) => s.name === 'World 1').id); const back = await en.aiTools().find((x) => x.name === 'add_level').run({ how: 'World 2' });
    const relinked = en.levelNames();
    const del = E.sceneMenu().find((x) => x.label === 'Delete scene'); const pr = del.onClick(); await new Promise((r) => setTimeout(r, 300));
    [...document.querySelectorAll('.modal button')].find((b) => b.textContent.trim() === 'Delete')?.click(); await pr; await new Promise((r) => setTimeout(r, 200));
    E.openScene(E.scenes.find((s) => s.name === 'World 1').id);
    return { afterUnlink, back: back.ok, relinked, afterDelete: en.levelNames(), gone: !E.scenes.some((s) => s.name === 'World 2') };
  });
  check(JSON.stringify(cut.afterUnlink.names) === '["World 1","Boss room"]' && cut.afterUnlink.kept && cut.back && JSON.stringify(cut.relinked) === '["World 1","World 2","Boss room"]', 'a level can be taken out of the levels (the scene stays) and put back', cut);
  check(cut.gone && JSON.stringify(cut.afterDelete) === '["World 1","Boss room"]', 'deleting a level joins the level before it to the one after it', cut);
}

if (want('paths')) {
  // Paths around walls: a Chase behavior gets out of a U-shaped wall and around to the player where a straight-line chase
  // stays stuck; scene.findPath goes around walls (and finds no way into a closed room); a script walks up a ramp to a
  // platform with self.moveTo and onArrive runs once; the Walk to blocks; an Enemy in a 2D game seen from above gets
  // around a tile wall; 2D games seen from the side keep the straight chase.
  const openHtml = async (html) => {
    const q = await browser.newPage({ viewport: { width: 640, height: 400 } });
    const logs = []; q.on('pageerror', (e) => logs.push('PAGEERROR ' + e.message)); q.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
    await q.setContent(html); await q.waitForFunction(() => window.game?.physics && window.game.time.frame > 2, null, { timeout: 30000 });
    q.logs = logs; q.until = (t) => q.waitForFunction((t) => window.game.time.elapsed >= t || window.game.ended, t, { timeout: 120000, polling: 50 }); return q;
  };
  const made = await page.evaluate(async () => {
    const B = await import('/src/apps/three/build.js'); const G = await import('/src/apps/three/bundle.js'); const N = await import('/src/apps/three/nodes-core.js');
    const graph = (blocks, links) => { const by = {}; const nodes = blocks.map(([k, type, values], i) => { const nd = N.newNode(type, i * 200, 0); Object.assign(nd.values, values || {}); by[k] = nd; return nd; }); return { nodes, links: links.map((l) => { const [a, b] = l.split('>'); return { id: 'l' + a + b, from: [by[a].id, 'next'], to: [by[b].id, 'in'] }; }) }; };
    const walk = N.compileGraph(graph([['s', 'event.start'], ['w', 'act.walkTo', { target: 'Post' }], ['a', 'event.arrive'], ['sc', 'act.score'], ['st', 'act.stopWalking']], ['s>w', 'a>sc', 'sc>st']));
    const chase = N.compileGraph(graph([['u', 'event.update'], ['w', 'act.walkTo', {}]], ['u>w']));
    const s = B.newScene('Paths'); s.objects[0].geometry.params = { width: 44, depth: 44 };
    const R = (k, o, x) => { const r = B.newRecord(k, o); Object.assign(r, x || {}); s.objects.push(r); return r; };
    R('box', { name: 'Back', params: { width: 8, height: 2, depth: 0.5 }, position: [0, 1, 3] }); // a U open away from the player
    R('box', { name: 'Left', params: { width: 0.5, height: 2, depth: 6 }, position: [-4, 1, 0.25] });
    R('box', { name: 'Right', params: { width: 0.5, height: 2, depth: 6 }, position: [4, 1, 0.25] });
    R('sphere', { name: 'Hero', params: { radius: 0.45 }, position: [0, 0.5, 7] }, { tags: ['player'], physics: { body: 'static' } });
    R('sphere', { name: 'Smart', params: { radius: 0.45 }, position: [-1.5, 0.5, 0] }, { behaviors: [{ type: 'chase', speed: 3, range: 30 }], physics: { body: 'auto' } });
    R('sphere', { name: 'Plain', params: { radius: 0.45 }, position: [1.5, 0.5, 0] }, { behaviors: [{ type: 'chase', speed: 3, range: 30, smart: false }], physics: { body: 'auto' } });
    for (const [n, x, z, w, d] of [['Vault N', 0, -10, 4, 0.5], ['Vault S', 0, -14, 4, 0.5], ['Vault W', -2, -12, 0.5, 4], ['Vault E', 2, -12, 0.5, 4]]) R('box', { name: n, params: { width: w, height: 2, depth: d }, position: [x, 1, z] }); // a room with no door
    R('box', { name: 'Platform', params: { width: 6, height: 1.5, depth: 6 }, position: [14, 0.75, 0] }); // only reached by the ramp
    R('box', { name: 'Ramp', params: { width: 2.4, height: 0.2, depth: 4.6 }, position: [14, 0.7, -5.1], rotation: [-20, 0, 0] });
    R('box', { name: 'Pad', params: { width: 1, height: 0.1, depth: 1 }, position: [14, 1.55, 1.5] }, { physics: { body: 'none' } });
    R('box', { name: 'Shelf', params: { width: 4, height: 1.5, depth: 4 }, position: [-14, 0.75, -14] }); // as high, with no way up
    R('capsule', { name: 'Climber', params: { radius: 0.3, length: 0.6 }, position: [14, 0.6, 6] }, { physics: { body: 'dynamic', upright: true }, scripts: [{ id: 'scr_c', name: 'Script', code: "function start() { game.state.first = self.moveTo('Pad', 3.5); }\nfunction onArrive(t) { game.state.arrived = (game.state.arrived || 0) + 1; game.state.at = t.name; }\n" }] });
    R('box', { name: 'Fence', params: { width: 6, height: 2, depth: 0.4 }, position: [-12, 1, 0] });
    R('box', { name: 'Post', params: { width: 0.3, height: 1, depth: 0.3 }, position: [-12, 0.5, 5] }, { physics: { body: 'none' } });
    R('box', { name: 'Guard', params: { width: 0.6, height: 1.2, depth: 0.6 }, position: [-12, 0.6, -5] }, { physics: { body: 'dynamic', upright: true }, graphCode: walk.code });
    const html = await G.gameHTML(s, { assets: [], getBlob: async () => null });
    const t = B.newScene('Top'); t.settings.game2d = { on: true, view: 'top', height: 14 }; t.objects = t.objects.filter((o) => o.name !== 'Ground');
    const cells = {}; for (let x = -3; x <= 3; x++) cells[`${x},2`] = 0; for (let y = -2; y <= 2; y++) { cells[`-3,${y}`] = 0; cells[`3,${y}`] = 0; } // a U of tiles, open at the bottom
    const T = (k, o, x) => { const r = B.newRecord(k, o); Object.assign(r, x || {}); t.objects.push(r); return r; };
    T('tilemap', { name: 'Walls', cells }); T('sprite', { art: 'hero', name: 'Hero', position: [0.5, 5.5, 0] }, { tags: ['player'], physics: { body: 'static' } });
    T('sprite', { art: 'slime', name: 'Smart slime', position: [-0.5, 0.5, 0] }, { behaviors: [{ type: 'enemy', speed: 2.5, range: 20, stomp: false }], physics: { body: 'auto' } });
    T('sprite', { art: 'slime', name: 'Plain slime', position: [1.5, 0.5, 0] }, { behaviors: [{ type: 'enemy', speed: 2.5, range: 20, stomp: false, smart: false }], physics: { body: 'auto' } });
    const html2 = await G.gameHTML(t, { assets: [], getBlob: async () => null });
    const sv = B.newScene('Side'); sv.settings.game2d = { on: true, view: 'side' }; sv.objects = sv.objects.filter((o) => o.name !== 'Ground');
    const sc = {}; for (let x = -10; x < 10; x++) sc[`${x},-1`] = 0; sc['2,0'] = 0; sc['2,1'] = 0; // the floor and a wall two tiles high
    const V = (k, o, x) => { const r = B.newRecord(k, o); Object.assign(r, x || {}); sv.objects.push(r); return r; };
    V('tilemap', { name: 'Tiles', cells: sc }); V('sprite', { art: 'hero', name: 'Hero', position: [6.5, 0.5, 0] }, { tags: ['player'], physics: { body: 'static' } });
    V('sprite', { art: 'slime', name: 'Slime', position: [-2.5, 0.5, 0] }, { behaviors: [{ type: 'chase', speed: 2.5, range: 20 }], physics: { body: 'auto' } });
    const html3 = await G.gameHTML(sv, { assets: [], getBlob: async () => null });
    return { html, html2, html3, walk: walk.code, chase: chase.code, warnings: [...walk.warnings, ...chase.warnings] };
  });
  check(!made.warnings.length && /self\.moveTo\(scene\.find\("Post"\), 3\)/.test(made.walk) && /function onArrive\(\)/.test(made.walk) && /self\.stopMoving\(\)/.test(made.walk) && /self\.moveTo\(scene\.player, 3\)/.test(made.chase), 'the Walk to, When it gets there and Stop walking blocks compile', made);
  const insp = await page.evaluate(async () => {
    const { shell } = await import('/src/core/shell.js'); const ed = shell.instance('engine').editor; ed.addScene();
    window.__B ||= await import('/src/apps/three/build.js'); // the page was reloaded since the start
    const r = window.__B.newRecord('sphere', { name: 'Ghost', position: [0, 0.5, 0] }); r.behaviors = [{ type: 'chase', speed: 2.5, range: 14 }];
    ed.addObject(r, { select: false }); ed.select(r.id); await new Promise((f) => setTimeout(f, 500));
    const row = [...document.querySelectorAll('[data-behavior="chase"] label.row')].find((l) => /Finds a way around walls/.test(l.textContent));
    const sw = row?.querySelector('input[role="switch"]'); const on = !!sw?.checked; sw?.click(); await new Promise((f) => setTimeout(f, 300));
    const after = ed.rec(r.id)?.behaviors?.[0]?.smart; ed.select(null); return { row: !!row, on, after };
  });
  check(insp.row && insp.on && insp.after === false, 'the Chase settings show “Finds a way around walls”, on by default, and it can be turned off', insp);
  const p = await openHtml(made.html);
  let far = 0; const sample = () => p.evaluate(() => { const g = window.game, s = g.sceneApi(), h = s.find('Hero'); const at = (n) => { const e = s.find(n); return { x: e.position.x, y: e.position.y, z: e.position.z, d: e.distanceTo(h) }; }; return { t: g.time.elapsed, smart: at('Smart'), plain: at('Plain'), climber: at('Climber'), guard: at('Guard'), state: { ...g.gameApi().state }, score: g.gameApi().score, stats: { ...g.nav().stats } }; });
  for (let t = 1; t <= 12; t++) { await p.until(t); const st = await sample(); far = Math.max(far, Math.abs(st.smart.x)); }
  const end = await sample();
  check(end.smart.d < 1.6 && far > 4.3, 'a chaser finds its way out of a U-shaped wall and around to the player', { end: end.smart, far });
  check(end.plain.d > 3.5 && end.plain.z < 3, 'with "Finds a way around walls" off, a chaser still runs straight into the wall (as before)', end.plain);
  const fp = await p.evaluate(() => {
    const s = window.game.sceneApi(); const a = s.findPath(s.find('Plain'), s.find('Hero')); const inU = (q) => Math.abs(q.x) < 4.3 && q.z > -2.8 && q.z < 3.3 && !(Math.abs(q.x) < 3.7 && q.z < 2.7);
    let len = 0, at = s.find('Plain').position; for (const q of a || []) { len += Math.hypot(q.x - at.x, q.z - at.z); at = q; }
    return { n: a?.length, len, straight: s.find('Plain').distanceTo(s.find('Hero')), crosses: (a || []).some(inU), vault: s.findPath(s.find('Plain'), [0, 0, -12]), open: s.findPath([-8, 0, -8], [-8, 0, 8])?.length, shelf: s.findPath([-8, 0, -14], [-12.3, 1.5, -14]), top: s.findPath([0, 0, -6], [14, 1.5, 0])?.map((q) => +q.y.toFixed(1)) };
  });
  check(fp.n >= 2 && !fp.crosses && fp.len > fp.straight + 4 && fp.vault === null && fp.shelf === null && fp.open === 1, 'scene.findPath goes around walls (corners clear of them), straight when nothing is in the way, and finds no way into a closed room or up a ledge with no ramp', fp);
  check(fp.top?.length >= 2 && fp.top[fp.top.length - 1] === 1.5 && fp.top.some((y) => y > 0 && y < 1.5), 'scene.findPath climbs a ramp to reach a platform', fp.top);
  check(end.climber.y > 1.5 && end.state.arrived === 1 && end.state.at === 'Pad' && end.state.first === false, 'self.moveTo walks up the ramp onto the platform and onArrive runs once', { climber: end.climber, state: end.state });
  check(end.score === 1 && Math.hypot(end.guard.x + 12, end.guard.z - 5) < 1.5, 'the Walk to blocks take a guard around a fence to its post, and When it gets there runs', { guard: end.guard, score: end.score });
  check(end.stats.searches > 5 && end.stats.ms / end.stats.searches < 12, 'finding ways is quick (milliseconds per search, cells remembered)', end.stats);
  check(!p.logs.length, 'the path game ran without errors', p.logs); await p.close();
  const q = await openHtml(made.html2);
  let d2 = 99; for (let t = 1; t <= 14; t++) { await q.until(t); const st = await q.evaluate(() => { const g = window.game, s = g.sceneApi(), h = s.find('Hero'); const a = s.find('Smart slime'), b = s.find('Plain slime'); return { ended: g.ended, d: Math.hypot(a.position.x - h.position.x, a.position.y - h.position.y), plainY: b.position.y, path: s.findPath(a, h)?.length }; }); d2 = Math.min(d2, st.d); if (st.ended || d2 < 1.2) { d2 = st.ended ? Math.min(d2, 1.1) : d2; break; } }
  const st2 = await q.evaluate(() => { const g = window.game, s = g.sceneApi(); const b = s.find('Plain slime'); return { plainY: b.position.y, ended: g.ended, panel: g.endPanel?.textContent || '' }; });
  check(d2 < 1.3 && st2.plainY < 2, 'in a 2D game seen from above, an Enemy gets around a tile wall to the player (a straight one stays stuck)', { d2, st2 });
  check(!q.logs.length, 'the 2D path game ran without errors', q.logs); await q.close();
  const r = await openHtml(made.html3);
  await r.until(3); const sv = await r.evaluate(() => { const s = window.game.sceneApi(); const sl = s.find('Slime'); return { x: sl.position.x, y: sl.position.y, path: s.findPath(sl, s.find('Hero')) }; });
  check(sv.x > -2.5 && sv.x < 2.1 && sv.path === null && !r.logs.length, 'in a 2D game seen from the side, a chaser still walks straight at the player (no paths there)', sv); await r.close();
}

check(!errors.length, 'the editor page had no errors', errors.slice(0, 5));
console.log(fail.length ? `\n${fail.length} FAILED` : '\nALL PASSED');
await browser.close(); await srv.close(); process.exit(fail.length ? 1 : 0);
