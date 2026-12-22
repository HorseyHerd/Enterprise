// Starter scenes for Enterprise 3D, starter games for Enterprise Engine, and procedural generators.
import { newRecord, newScene, MATERIAL_PRESETS } from './build.js';
import { newNode, compileGraph } from './nodes-core.js';
import { STYLES, presetPose } from './character.js';
import { CHANNELS, applyMotion, pathKeys, setKey, valueAt, walkAlongPath } from './anim.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const mat = (preset, extra = {}) => { const m = { ...MATERIAL_PRESETS[preset], preset, ...extra }; delete m.label; return m; };
const R = (kind, o = {}) => { const r = newRecord(kind, o); if (o.material) r.material = o.material; if (o.behaviors) r.behaviors = o.behaviors; if (o.anim) r.anim = o.anim; if (o.scripts) r.scripts = o.scripts; if (o.castShadow === false) r.castShadow = false; return r; };
const scene = (name, settings, objects, camera) => { const s = newScene(name); s.settings = { ...s.settings, ...settings }; s.objects = objects; if (camera) s.camera = camera; return s; };
const lights = (sunPos = [8, 14, 6], sky = 0.55) => [R('sun', { position: sunPos }), R('hemisphere', { intensity: sky })];
const script = (name, code) => ({ id: 'scr_' + Math.random().toString(36).slice(2, 8), name, code });
/** A character record: style person | mannequin | robot, colors on top of the style's own, a ready-made pose. */
const person = (o = {}) => { const style = o.style || 'person'; const r = R('character', { ...o, style, character: { ...(o.look || {}), colors: { ...STYLES[style].colors, ...(o.colors || {}) } } }); if (o.pose) { r.pose = presetPose(r.character, o.pose); r.posePreset = o.pose; } if (o.tags) r.tags = o.tags; return r; };

/* ============================== Generators ============================== */
function group(name, children, pos = [0, 0, 0]) { const g = newRecord('empty', { name, position: pos }); for (const c of children) c.parent = g.id; return [g, ...children]; }
export const GENERATORS = [
  { name: 'Forest', icon: 'tree-pine', make: () => group('Forest', Array.from({ length: 18 }, () => { const x = rnd(-9, 9), z = rnd(-9, 9), s = rnd(0.7, 1.4), parts = []; const trunk = R('cylinder', { name: 'Trunk', params: { radiusTop: 0.12 * s, radiusBottom: 0.18 * s, height: 1.2 * s, detail: 8 }, position: [x, 0.6 * s, z], material: { color: '#6b4a2b', roughness: 0.9, flat: true } }); const leaves = R(Math.random() < 0.6 ? 'cone' : 'icosahedron', { name: 'Leaves', params: { radius: 0.75 * s, height: 1.8 * s, detail: 7 }, position: [x, 1.9 * s, z], material: { color: pick(['#3f7d35', '#4f9a35', '#2f6b3a', '#5c8f2f']), roughness: 0.85, flat: true } }); parts.push(trunk, leaves); return parts; }).flat()) },
  { name: 'City block', icon: 'building', make: () => { const out = []; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { if (Math.random() < 0.15) continue; const h = rnd(1.5, 9); out.push(R('box', { name: 'Building', params: { width: 1.6, height: h, depth: 1.6 }, position: [i * 2.4, h / 2, j * 2.4], material: { color: pick(['#5b6372', '#7d8796', '#4a5260', '#8b7f72', '#a3a9b3']), pattern: 'grid', repeat: Math.max(1, Math.round(h / 1.5)), roughness: 0.7 } })); } return group('City block', out); } },
  { name: 'Rocks', icon: 'mountain', make: () => group('Rocks', Array.from({ length: 12 }, () => { const s = rnd(0.3, 1.2); return R('icosahedron', { name: 'Rock', params: { radius: s, detail: 1 }, position: [rnd(-7, 7), s * 0.45, rnd(-7, 7)], rotation: [rnd(0, 90), rnd(0, 360), rnd(0, 90)], scale: [1, rnd(0.55, 0.9), rnd(0.8, 1.2)], material: { ...mat('stone'), flat: true } }); })) },
  { name: 'Staircase', icon: 'chart-column', make: () => group('Staircase', Array.from({ length: 10 }, (_, i) => R('box', { name: 'Step', params: { width: 2.5, height: 0.25 * (i + 1), depth: 0.6 }, position: [0, 0.125 * (i + 1), -i * 0.6], material: mat('matte', { color: '#cfd3da' }) }))) },
  { name: 'Arena walls', icon: 'brick-wall', make: () => group('Arena walls', [[0, -12, 24.6, 0.6], [0, 12, 24.6, 0.6], [-12, 0, 0.6, 24], [12, 0, 0.6, 24]].map(([x, z, w, d]) => R('box', { name: 'Wall', params: { width: w, height: 1.5, depth: d }, position: [x, 0.75, z], material: mat('bricks', { repeat: 3 }) }))) },
  { name: 'Ring of coins', icon: 'coins', make: () => group('Coins', Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return coin([Math.cos(a) * 5, 1, Math.sin(a) * 5]); })) },
];
function coin(position) { return R('cylinder', { name: 'Coin', params: { radiusTop: 0.32, radiusBottom: 0.32, height: 0.08, detail: 24 }, position, rotation: [90, 0, 0], material: mat('gold'), behaviors: [{ type: 'collectible', points: 1, sound: 'coin' }, { type: 'spin', axis: 'z', speed: 150 }], castShadow: true }); }

/* ============================== 3D scenes ============================== */
export const SCENE_TEMPLATES = [
  { id: 'blank', name: 'Empty scene', desc: 'A floor, a sun and a sky light.', icon: 'square', color: '#5b6270', make: () => newScene('Empty scene') },
  { id: 'product', name: 'Product shot', desc: 'Studio lighting and a pedestal for showing off an object.', icon: 'aperture', color: '#f5a524', make: () => scene('Product shot', { env: 'white', exposure: 1.05 }, [
    R('plane', { name: 'Floor', params: { width: 30, depth: 30 }, material: mat('matte', { color: '#f2f2f2' }) }),
    R('cylinder', { name: 'Pedestal', params: { radiusTop: 1.2, radiusBottom: 1.2, height: 0.6, detail: 64 }, position: [0, 0.3, 0], material: mat('matte', { color: '#e9e6e1' }) }),
    R('torusKnot', { name: 'Hero object', params: { radius: 0.55, tube: 0.18, detail: 200 }, position: [0, 1.45, 0], material: mat('chrome'), anim: [{ type: 'spin', axis: 'y', speed: 30 }] }),
    R('spot', { name: 'Key light', position: [3, 6, 3], intensity: 1.6 }), R('point', { name: 'Rim light', position: [-3, 2.5, -2.5], intensity: 0.8, color: '#a8c8ff' }), R('hemisphere', { intensity: 0.5 }),
  ], { position: [3.4, 2.6, 4.4], target: [0, 1.2, 0] }) },
  { id: 'landscape', name: 'Low-poly island', desc: 'Terrain, water and a little forest.', icon: 'mountain', color: '#30a46c', make: () => scene('Low-poly island', { env: 'daylight' }, [
    R('terrain', { name: 'Island', params: { size: 40, segments: 96, height: 5, seed: 7, scale: 0.05, island: true }, material: { color: '#ffffff', roughness: 0.95, flat: true } }),
    R('plane', { name: 'Sea', params: { width: 200, depth: 200 }, position: [0, 0.15, 0], material: mat('water'), castShadow: false }),
    ...GENERATORS[0].make().map((r) => { if (r.type === 'mesh') r.position[1] += 1.6; return r; }), ...lights([20, 25, 10], 0.5),
  ], { position: [22, 16, 26], target: [0, 1, 0] }) },
  { id: 'solar', name: 'Solar system', desc: 'Glowing sun and orbiting planets on a starry sky.', icon: 'orbit', color: '#7c5cff', make: () => scene('Solar system', { env: 'space', bloom: 1.1 }, [
    R('sphere', { name: 'Sun', params: { radius: 1.6, detail: 48 }, position: [0, 2, 0], material: mat('neon', { color: '#ffb347', emissive: '#ff9a1f', emissiveIntensity: 3 }), castShadow: false }),
    R('point', { name: 'Sunlight', position: [0, 2, 0], intensity: 3, color: '#ffe2b0' }),
    ...[[3.2, 40, '#9aa4b2', 0.25], [4.6, 28, '#e3b07b', 0.4], [6.4, 20, '#3e7bfa', 0.45], [8.4, 15, '#d4553f', 0.35], [11, 9, '#d9b38c', 0.9]].map(([r, sp, c, size], i) => R('sphere', { name: ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter'][i], params: { radius: size, detail: 32 }, position: [r, 2, 0], material: { color: c, roughness: 0.8 }, anim: [{ type: 'orbit', radius: r, speed: sp }, { type: 'spin', axis: 'y', speed: 60 }] })),
    R('torus', { name: 'Asteroid belt', params: { radius: 9.6, tube: 0.05, detail: 64 }, position: [0, 2, 0], rotation: [90, 0, 0], material: mat('stone', { color: '#6e6a66' }), castShadow: false }),
    R('ambient', { intensity: 0.15 }),
  ].filter((o) => o.name !== 'Ground'), { position: [0, 14, 18], target: [0, 2, 0] }) },
  { id: 'room', name: 'Cozy room', desc: 'Warm lamp light, a table and chairs.', icon: 'house', color: '#c2723b', make: () => { const floor = R('box', { name: 'Floor', params: { width: 8, height: 0.2, depth: 8 }, position: [0, -0.1, 0], material: mat('wood', { repeat: 3 }) }); const walls = [R('box', { name: 'Back wall', params: { width: 8, height: 4, depth: 0.2 }, position: [0, 2, -4], material: mat('matte', { color: '#d9cbb8' }) }), R('box', { name: 'Side wall', params: { width: 0.2, height: 4, depth: 8 }, position: [-4, 2, 0], material: mat('matte', { color: '#cfbfa9' }) })]; const table = group('Table', [R('box', { name: 'Top', params: { width: 2, height: 0.1, depth: 1.2 }, position: [0, 0.8, 0], material: mat('wood') }), ...[[-0.9, -0.5], [0.9, -0.5], [-0.9, 0.5], [0.9, 0.5]].map(([x, z]) => R('box', { name: 'Leg', params: { width: 0.08, height: 0.75, depth: 0.08 }, position: [x, 0.375, z], material: mat('wood') }))]); const chairs = [[0, 1.1, 180], [0, -1.1, 0]].flatMap(([x, z, ry]) => group('Chair', [R('box', { name: 'Seat', params: { width: 0.55, height: 0.08, depth: 0.55 }, position: [0, 0.48, 0], material: mat('carpaint', { color: '#7d2e2e', metalness: 0.1, roughness: 0.6 }) }), R('box', { name: 'Back', params: { width: 0.55, height: 0.6, depth: 0.06 }, position: [0, 0.8, -0.25], material: mat('wood') }), ...[[-0.24, -0.24], [0.24, -0.24], [-0.24, 0.24], [0.24, 0.24]].map(([lx, lz]) => R('cylinder', { name: 'Leg', params: { radiusTop: 0.025, radiusBottom: 0.025, height: 0.46, detail: 8 }, position: [lx, 0.23, lz], material: mat('wood') }))], [x, 0, z]).map((r, i) => { if (i === 0) r.rotation = [0, ry, 0]; return r; })); return scene('Cozy room', { env: 'night', exposure: 1.1 }, [floor, ...walls, ...table, ...chairs, R('sphere', { name: 'Lamp shade', params: { radius: 0.25, detail: 24 }, position: [0, 2.6, 0], material: mat('neon', { color: '#ffd9a0', emissive: '#ffb45c', emissiveIntensity: 2 }), castShadow: false }), R('point', { name: 'Lamp', position: [0, 2.4, 0], intensity: 2.2, color: '#ffc98a' }), R('hemisphere', { intensity: 0.25 })], { position: [4.5, 2.8, 5], target: [0, 1, 0] }); } },
  { id: 'people', name: 'People', desc: 'Characters to pose and animate: one waves, one walks over, a robot dances.', icon: 'users', color: '#3e7bfa', make: () => {
    const ava = person({ name: 'Ava', position: [-1.7, 0, 0.2], rotation: [0, 18, 0], look: { hair: 'long' }, colors: { top: '#e5484d', skin: '#e0ac85', hair: '#3b2a20' } });
    const sam = person({ name: 'Sam', body: 'strong', position: [3.6, 0, -4.5], look: { sleeves: 'long' }, colors: { top: '#30a46c', skin: '#a66d45', hair: '#1f1a17' } });
    const robo = person({ name: 'Robo', style: 'robot', position: [0.1, 0, -1.4] });
    const model = person({ name: 'Mannequin', style: 'mannequin', position: [-3.4, 0, -1.8], rotation: [0, 35, 0], pose: 'think' });
    applyMotion(ava, 'wave', 2.8, { length: 7 }); applyMotion(robo, 'dance', 0, { length: 7 });
    const walk = pathKeys([[3.6, -4.5], [2.6, -1.6], [1.7, 0.4]], { v: 1.35, t0: 0.4 }); for (const k of walk.keys) setKey(sam, 'position', k.t, k.v);
    walkAlongPath(sam); applyMotion(sam, 'nod', 0.4 + walk.duration + 0.3, { length: 7 });
    const s = scene('People', { env: 'studio' }, [
      R('plane', { name: 'Floor', params: { width: 40, depth: 40 }, material: mat('matte', { color: '#d9dde3' }) }),
      ava, sam, robo, model, ...lights([5, 12, 8], 0.6),
    ], { position: [0.2, 1.75, 6.4], target: [-0.2, 0.95, -1.2] });
    for (const r of s.objects) for (const ch of Object.keys(r.keys || {})) CHANNELS[ch].set(r, valueAt(r, ch, 0)); // show the first frame
    s.anim = { length: 7, fps: 30, loop: false }; return s;
  } },
  { id: 'city', name: 'Night city', desc: 'Procedural buildings with neon glow.', icon: 'building', color: '#e93d82', make: () => scene('Night city', { env: 'night', bloom: 0.9 }, [R('plane', { name: 'Ground', params: { width: 60, depth: 60 }, material: mat('grid', { color: '#1a1f2a', repeat: 12 }) }), ...GENERATORS[1].make(), ...Array.from({ length: 8 }, () => R('box', { name: 'Neon sign', params: { width: rnd(0.8, 1.6), height: 0.25, depth: 0.05 }, position: [rnd(-7, 7), rnd(1, 4), rnd(-7, 7)], material: mat('neon', { color: pick(['#ff3cac', '#22d3ee', '#a3e635', '#ffd84d']), emissive: pick(['#ff3cac', '#22d3ee', '#a3e635', '#ffd84d']) }), castShadow: false })), R('hemisphere', { intensity: 0.3, color: '#7aa2ff' }), R('sun', { position: [10, 18, 6], intensity: 0.25, color: '#9ab4ff' })], { position: [16, 12, 18], target: [0, 2, 0] }) },
];

/* ============================== Games ============================== */
function clickerGraph() {
  const N = (type, x, y, values) => { const nd = newNode(type, x, y); Object.assign(nd.values, values || {}); return nd; };
  const click = N('event.click', 40, 40), color = N('act.randomColor', 300, 40), score = N('act.score', 520, 40, { amount: 1 }), sound = N('act.sound', 740, 40, { sound: 'coin' }), iff = N('logic.if', 960, 40), cmp = N('logic.compare', 740, 200, { op: '≥' }), sc = N('val.score', 520, 220), ten = N('val.number', 520, 300, { value: 10 }), win = N('act.win', 1180, 40, { text: 'You clicked 10 times!' }), upd = N('event.update', 40, 360), spin = N('act.rotate', 300, 360, { x: 0, y: 60, z: 0 });
  const nodes = [click, color, score, sound, iff, cmp, sc, ten, win, upd, spin];
  const L = (a, ap, b, bp) => ({ from: [a.id, ap], to: [b.id, bp] });
  const links = [L(click, 'next', color, 'in'), L(color, 'next', score, 'in'), L(score, 'next', sound, 'in'), L(sound, 'next', iff, 'in'), L(cmp, 'value', iff, 'cond'), L(sc, 'value', cmp, 'a'), L(ten, 'value', cmp, 'b'), L(iff, 'then', win, 'in'), L(upd, 'next', spin, 'in')];
  return { nodes, links };
}
const RULES = (code) => { const r = newRecord('empty', { name: 'Game rules', position: [0, 0, 0] }); r.scripts = [script('Rules', code)]; return r; };
const player = (o = {}) => R('capsule', { name: 'Player', position: o.position || [0, 1, 6], rotation: o.rotation || [0, 0, 0], material: mat('plastic', { color: o.color || '#3e7bfa' }), behaviors: [{ type: 'player', speed: 6, jump: 7.5, camera: o.camera || 'third-person' }, ...(o.extra || [])], tags: ['player'], physics: { body: 'auto' } });

export const GAME_TEMPLATES = [
  { id: 'platformer', name: '3D platformer', desc: 'Jump across platforms, grab coins, reach the glowing ring. No code needed.', icon: 'footprints', color: '#3e7bfa', make: () => scene('3D platformer', { env: 'daylight' }, [
    R('box', { name: 'Ground', params: { width: 24, height: 1, depth: 24 }, position: [0, -0.5, 0], material: mat('grass') }),
    player(),
    R('box', { name: 'Platform 1', params: { width: 3, height: 0.5, depth: 3 }, position: [0, 0.9, 1], material: mat('plastic', { color: '#f5a524' }) }),
    R('box', { name: 'Platform 2', params: { width: 3, height: 0.5, depth: 3 }, position: [3.5, 1.9, -2], material: mat('plastic', { color: '#f5a524' }) }),
    R('box', { name: 'Moving platform', params: { width: 2.6, height: 0.4, depth: 2.6 }, position: [0, 2.9, -5.2], material: mat('plastic', { color: '#8e4ec6' }), behaviors: [{ type: 'patrol', axis: 'x', distance: 3, speed: 1.6 }] }),
    R('box', { name: 'Platform 3', params: { width: 3, height: 0.5, depth: 3 }, position: [-3.5, 3.9, -8.5], material: mat('plastic', { color: '#f5a524' }) }),
    R('box', { name: 'Goal platform', params: { width: 4, height: 0.5, depth: 4 }, position: [0, 4.9, -12], material: mat('plastic', { color: '#30a46c' }) }),
    R('torus', { name: 'Goal ring', params: { radius: 0.9, tube: 0.12, detail: 48 }, position: [0, 6.4, -12.5], material: mat('neon', { color: '#22d3ee', emissive: '#22d3ee' }), behaviors: [{ type: 'goal', message: 'You made it!' }, { type: 'spin', axis: 'y', speed: 60 }], castShadow: false }),
    R('box', { name: 'Lava', params: { width: 5, height: 0.15, depth: 5 }, position: [5, 0.05, -7], material: mat('neon', { color: '#ff5a1f', emissive: '#ff3d00', emissiveIntensity: 1.6 }), behaviors: [{ type: 'hazard', message: 'Too hot! Try again.' }] }),
    coin([0, 1.8, 1]), coin([3.5, 2.8, -2]), coin([-3.5, 4.8, -8.5]), coin([0, 5.8, -12]), coin([-4, 0.6, 4]), coin([4, 0.6, 4]),
    RULES(`// Runs once when the game starts.\nfunction start() {\n  ui.message('Collect the coins and reach the glowing ring!', 3);\n}\n`),
    ...lights([10, 16, 8], 0.55),
  ], { position: [7, 7, 14], target: [0, 2, -3] }) },
  { id: 'arena', name: 'Arena chase', desc: 'Top-down: grab every coin while the red blobs chase you.', icon: 'ghost', color: '#e5484d', make: () => scene('Arena chase', { env: 'studio', bloom: 0.3 }, [
    R('plane', { name: 'Floor', params: { width: 24, depth: 24 }, material: mat('grid', { color: '#2a3140', repeat: 6 }) }),
    ...GENERATORS[4].make(),
    R('sphere', { name: 'Player', params: { radius: 0.45, detail: 32 }, position: [0, 0.5, 0], material: mat('plastic', { color: '#30a46c' }), behaviors: [{ type: 'topdown', speed: 7, height: 16 }], tags: ['player'], physics: { body: 'auto' } }),
    ...Array.from({ length: 10 }, () => coin([rnd(-10, 10), 0.6, rnd(-10, 10)])),
    ...[[-8, -8], [8, -8], [8, 8]].map(([x, z], i) => R('capsule', { name: 'Chaser ' + (i + 1), params: { radius: 0.4, length: 0.5 }, position: [x, 0.7, z], material: mat('neon', { color: '#ff4d5e', emissive: '#ff1f3d', emissiveIntensity: 0.8 }), behaviors: [{ type: 'chase', speed: 2.2 + i * 0.4, range: 40 }, { type: 'hazard', message: 'Caught! Try again.' }], physics: { body: 'auto' } })),
    RULES(`function start() {\n  game.score = 0;\n  ui.message('Grab all the coins. Avoid the red blobs!', 3);\n  // The collectible behavior sends "allCollected" when the last coin is taken.\n  game.on('allCollected', () => game.win('All coins collected!'));\n}\n`),
    ...lights([6, 14, 6], 0.6),
  ], { position: [0, 18, 10], target: [0, 0, 0] }) },
  { id: 'targets', name: 'Target practice', desc: 'First-person: click to shoot moving targets before time runs out. Shows a typed script.', icon: 'crosshair', color: '#f5a524', make: () => scene('Target practice', { env: 'sunset' }, [
    R('box', { name: 'Ground', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0], material: mat('checker', { repeat: 8 }) }),
    player({ position: [0, 1, 6], rotation: [0, 180, 0], camera: 'first-person', extra: [{ type: 'shooter', speed: 26, size: 0.12, color: '#ffd84d' }] }),
    R('box', { name: 'Backstop', params: { width: 20, height: 6, depth: 0.5 }, position: [0, 3, -14], material: mat('bricks', { repeat: 4 }) }),
    RULES(`// Typed scripts can do anything the blocks can, and more.\nlet timeLeft = 45;\n\nfunction start() {\n  ui.message('Click to shoot the targets! 45 seconds.', 3);\n  for (let i = 0; i < 4; i++) spawnTarget();\n}\n\nfunction spawnTarget() {\n  const t = scene.spawn('sphere', { position: vec3(random(-8, 8), random(1.5, 5), random(-12, -5)), color: '#ff4d5e', physics: 'kinematic', tags: ['target'] });\n  t.data.speed = random(1, 3) * (Math.random() < 0.5 ? -1 : 1);\n}\n\nfunction update(dt) {\n  timeLeft -= dt;\n  ui.text('timer', 'Time: ' + Math.max(0, Math.ceil(timeLeft)), { right: 16, y: 14 });\n  for (const t of scene.findAll('target')) {\n    t.position.x += t.data.speed * dt;\n    if (Math.abs(t.position.x) > 9) t.data.speed *= -1;\n    for (const b of scene.findAll('bullet')) {\n      if (b.distanceTo(t) < 0.75) {\n        b.destroy(); t.destroy();\n        game.score += 1; audio.sfx('explosion'); camera.shake(0.15, 0.2);\n        spawnTarget();\n        break;\n      }\n    }\n  }\n  if (timeLeft <= 0) game.over('Time is up!');\n}\n`),
    ...lights([-10, 12, 8], 0.5),
  ], { position: [0, 3, 10], target: [0, 2, -6] }) },
  { id: 'multiplayer', name: 'Multiplayer playground', desc: 'Run around with friends on the same network or a relay. Everyone sees each other.', icon: 'users', color: '#12a594', make: () => scene('Multiplayer playground', { env: 'daylight' }, [
    R('box', { name: 'Ground', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0], material: mat('grass') }),
    player({ color: '#12a594' }),
    ...[[-5, 1, -4], [5, 2, -4], [0, 3, -9]].map((p, i) => R('roundedBox', { name: 'Block ' + (i + 1), params: { width: 3, height: 0.5, depth: 3, radius: 0.1 }, position: p, material: mat('plastic', { color: '#f5a524' }) })),
    ...GENERATORS[5].make(),
    (() => { const r = RULES(`function start() {\n  // Everyone who opens this game joins the same room and sees each other.\n  const me = scene.player;\n  net.syncPlayer(me);\n  net.onJoin(() => audio.sfx('powerup'));\n  ui.message('Waiting for friends… open this game on another device!', 3);\n}\n\nfunction update() {\n  ui.text('players', 'Players: ' + Math.max(1, net.players.length), { right: 16, y: 14 });\n}\n`); return r; })(),
    ...lights([10, 16, 8], 0.55),
  ], { position: [8, 8, 16], target: [0, 1, 0] }) },
  { id: 'blocks', name: 'Visual scripting demo', desc: 'A clicker made only with blocks: click the cube 10 times to win.', icon: 'blocks', color: '#8e4ec6', make: () => { const cube = R('roundedBox', { name: 'Clicky cube', params: { width: 1.4, height: 1.4, depth: 1.4, radius: 0.15 }, position: [0, 1.5, 0], material: mat('plastic', { color: '#8e4ec6' }), physics: { body: 'static' } }); cube.graph = clickerGraph(); cube.graphCode = compileGraph(cube.graph).code; const label = R('text', { name: 'Title', params: { text: 'Click the cube!', size: 0.45, depth: 0.12, bevel: true }, position: [0, 3.2, 0], material: mat('neon', { color: '#ffd84d', emissive: '#ffb800', emissiveIntensity: 0.6 }), physics: { body: 'none' } }); return scene('Visual scripting demo', { env: 'studio', bloom: 0.4 }, [R('plane', { name: 'Floor', params: { width: 20, depth: 20 }, material: mat('checker', { repeat: 6 }) }), cube, label, ...lights()], { position: [0, 2.5, 7], target: [0, 1.6, 0] }); } },
  { id: 'adventure', name: 'Character adventure', desc: 'Play as a person who walks, runs and jumps by themselves. Collect the coins and say hi to the robot.', icon: 'person-running', color: '#3e7bfa', make: () => scene('Character adventure', { env: 'daylight' }, [
    R('box', { name: 'Ground', params: { width: 40, height: 1, depth: 40 }, position: [0, -0.5, 0], material: mat('grass') }),
    person({ name: 'Player', position: [0, 0, 6], rotation: [0, 180, 0], look: { hair: 'bun' }, colors: { top: '#3e7bfa', skin: '#c98d64', hair: '#1f1a17' }, behaviors: [{ type: 'player', speed: 4.5, jump: 6.5, camera: 'third-person' }], tags: ['player'], physics: { body: 'auto' } }),
    person({ name: 'Robot friend', style: 'robot', position: [5, 0, -2], rotation: [0, -40, 0], scripts: [script('Say hi', `// The robot waves when you come close.\nfunction update(dt) {\n  const p = scene.player;\n  if (!p) return;\n  const d = self.distanceTo(p);\n  if (d < 3 && !self.data.waved) {\n    self.data.waved = true;\n    self.face(p);\n    self.playAnimation('wave');\n    ui.message('Robot: Hi there! Grab all the coins!', 2.5);\n    audio.sfx('powerup');\n  }\n  if (d > 6) self.data.waved = false; // ready to wave again\n}`)] }),
    ...[[-3, 0.6, 0], [-5, 1.2, -3], [-3, 1.8, -6], [0, 2.4, -8]].map((p, i) => R('roundedBox', { name: 'Step ' + (i + 1), params: { width: 2.4, height: 0.4, depth: 2.4, radius: 0.08 }, position: p, material: mat('plastic', { color: '#f5a524' }) })),
    ...[[-3, 1.4, 0], [-5, 2, -3], [-3, 2.6, -6], [0, 3.2, -8], [3, 0.7, 2], [6, 0.7, 3], [2, 0.7, -5]].map((p) => coin(p)),
    RULES(`function start() {\n  ui.message('WASD or arrow keys to move, Shift to run, Space to jump.', 4);\n  game.on('allCollected', () => game.win('You found every coin!'));\n}`),
    ...lights(),
  ], { position: [0, 4, 14], target: [0, 1, 4] }) },
  { id: 'blank-game', name: 'Blank game', desc: 'A ground and a player you can walk around with. Build from here.', icon: 'gamepad-2', color: '#5b6270', make: () => scene('My game', { env: 'daylight' }, [R('box', { name: 'Ground', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0], material: mat('grass') }), player(), ...lights()], { position: [6, 6, 14], target: [0, 1, 0] }) },
];
