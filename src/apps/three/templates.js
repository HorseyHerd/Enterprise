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
/** A wall torch: a stick, a small fire and a warm light that casts no shadow (cheap enough to have several). */
function torch(x, z) {
  const glow = R('point', { name: 'Torch light', position: [x * 0.92, 2.7, z], intensity: 2.2, color: '#ffae5c' }); glow.light.distance = 11; glow.light.castShadow = false; glow.castShadow = false;
  return [R('cylinder', { name: 'Torch', params: { radiusTop: 0.09, radiusBottom: 0.06, height: 0.6, detail: 10 }, position: [x, 2.1, z], material: mat('wood', { color: '#6b4a2b' }), physics: { body: 'none' }, castShadow: false }),
    R('fire', { name: 'Torch fire', position: [x, 2.45, z], particles: { rate: 26, size: 0.42, life: 0.7, area: [0.12, 0, 0.12] } }), glow];
}
/** A palm tree: identical trunks and leaves are drawn together (one draw call each, however many trees). */
function palm(x, y, z) {
  return [R('cylinder', { name: 'Palm trunk', params: { radiusTop: 0.14, radiusBottom: 0.22, height: 3.2, detail: 10 }, position: [x, y + 1.6, z], rotation: [0, 0, 6], material: mat('wood', { color: '#8a6a45' }) }),
    R('sphere', { name: 'Palm leaves', params: { radius: 1.1, detail: 12 }, scale: [1.5, 0.45, 1.5], position: [x + 0.18, y + 3.3, z], material: mat('matte', { color: '#3f9d4a' }) })];
}
/** Tile map cells from rows of text, the top row first: each letter is a tile of the starter set (see TILE_KEY), x0 the x of the first column, top the y of the first row. */
const TILE_KEY = { G: 0, D: 1, S: 2, B: 3, P: 4, A: 5, b: 6, f: 7, m: 8, w: 9, p: 10, h: 11 };
const tileRows = (rows, x0, top) => { const cells = {}; rows.forEach((line, i) => [...line].forEach((ch, j) => { if (ch in TILE_KEY) cells[`${x0 + j},${top - i}`] = TILE_KEY[ch]; })); return cells; };
const SPR = (art, x, y, o = {}) => R('sprite', { art, position: [x, y, 0], ...o });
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
  { id: 'platformer2d', name: '2D platformer', desc: 'Run and jump through a pixel-art level: coins, slimes to stomp, a crate, spikes and a flag at the end. No code needed.', icon: 'flag', color: '#58c46b', make: () => scene('2D platformer', { env: 'color', background: '#8ecbf0', game2d: { on: true, view: 'side', height: 12, pixel: true } }, [
    R('sprite', { art: 'sky', name: 'Sky', position: [0, 6, -10] }),
    R('sprite', { art: 'hills', name: 'Hills', position: [20, 1, -6], sprite: { size: [100, 4], repeat: [12, 1] } }),
    ...[[-10, 7], [-2, 8.5], [6, 7.2], [14, 8.2], [22, 7]].map(([x, y], i) => R('sprite', { art: 'clouds', name: 'Cloud ' + (i + 1), position: [x, y, -8] })),
    R('tilemap', { name: 'Ground', cells: tileRows([
      '                                                                               S',
      '                                                                               S',
      '                                            PPP             BBBB               S',
      '              BBBB                    SSSS                                     S',
      '                                     SSSSS              BB                     S',
      '  b  f     b       f       f      b SSSSSS          f   BB       b       f b   S',
      'GGGGGGGGGGGGGGGGGGGGGG   GGGGGGGGGGGGGGGGG        GGGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
      'DDDDDDDDDDDDDDDDDDDDDD   DDDDDDDDDDDDDDDDD        DDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
      'DDDDDDDDDDDDDDDDDDDDDD   DDDDDDDDDDDDDDDDD        DDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
    ], -12, 5) }),
    SPR('hero', -9, 0.5, { name: 'Hero', behaviors: [{ type: 'player2d' }, { type: 'animator' }, { type: 'health', health: 3 }] }),
    ...[[-5, 0.6], [-4, 0.6], [3, 3.5], [4, 3.5], [5, 3.5], [10.5, 2.4], [11.5, 2.4], [32.5, 4.8], [33.5, 4.8], [34.5, 4.8], [40.5, 0.6], [41.5, 1.8]].map(([x, y], i) => SPR('coin', x, y, { name: 'Coin ' + (i + 1) })),
    SPR('gem', 48.5, 4.6, { name: 'Gem 1' }), SPR('gem', 50.5, 4.6, { name: 'Gem 2' }), SPR('heart', 49.5, 4.6, { name: 'Heart' }),
    SPR('slime', 19, 0.5, { name: 'Slime 1' }), SPR('slime', 52, 0.5, { name: 'Slime 2' }),
    SPR('crate', 38.5, 0.5, { name: 'Crate' }),
    SPR('spikes', 58.5, 0.5, { name: 'Spikes 1' }), SPR('spikes', 59.5, 0.5, { name: 'Spikes 2' }),
    SPR('flag', 64.5, 1, { name: 'Goal flag' }),
    RULES(`function start() {\n  game.lives = 3;\n  ui.message('Grab the coins, jump on the slimes and reach the flag!', 4);\n}\n`),
  ], { position: [6, 5, 8], target: [0, 0.5, 0], view2d: { target: [-1, 3], zoom: 1 } }) },
  { id: 'garden2d', name: '2D gem garden', desc: 'Seen from above: find all 8 gems in a hedge garden while slimes chase you. Shows top-down movement, tile walls and water.', icon: 'gem', color: '#3f9a4f', make: () => scene('2D gem garden', { env: 'color', background: '#2f7a3e', game2d: { on: true, view: 'top', height: 12, pixel: true } }, [
    R('tilemap', { name: 'Floor', position: [0, 0, -1], physics: { body: 'none' }, cells: tileRows([
      'mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mppppppppppppppppppppppppppppppm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm',
      'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmpmmmmmmmmmmmmmmm', 'mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm',
    ], -16, 9) }),
    R('tilemap', { name: 'Walls', cells: tileRows([
      'hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh', 'h............................f.h', 'h.b........f...................h', 'h.......h.............wwwww....h',
      'h.......h.............wwwww....h', 'h.......h..........b..wwwww....h', 'h.......h.............wwwww....h', 'h.......h..f................SS.h',
      'h...................f..........h', 'h..............................h', 'h..............................h', 'h...f..........................h',
      'h...........................b..h', 'h...hhhhhhhhh..................h', 'h..................hhhhh.......h', 'h............SS...........h....h',
      'h............SS...........h....h', 'h.f..................b....h....h', 'h.........................h....h', 'hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh',
    ], -16, 9) }),
    SPR('hero', 0.5, 0.5, { name: 'Hero', behaviors: [{ type: 'player2d', speed: 5 }, { type: 'animator' }, { type: 'health', health: 3 }] }),
    ...[[-13.5, 7.5], [-6.5, 4.5], [4.5, 7.5], [13.5, 6.5], [12.5, -7.5], [2.5, -8.5], [-10.5, -7.5], [-13.5, -1.5]].map(([x, y], i) => SPR('gem', x, y, { name: 'Gem ' + (i + 1) })),
    ...[[-10.5, 3.5], [8.5, -3.5], [-5.5, -8.5]].map(([x, y], i) => SPR('slime', x, y, { name: 'Slime ' + (i + 1), behaviors: [{ type: 'enemy', speed: 1.8 + i * 0.3, range: 6, stomp: false }], physics: { body: 'auto' } })),
    SPR('heart', 13.5, 0.5, { name: 'Heart' }),
    RULES(`function start() {\n  ui.message('Find all 8 gems. Keep away from the slimes!', 4);\n  // The collectible behavior sends "allCollected" when the last gem is taken.\n  game.on('allCollected', () => game.win('You found every gem!'));\n}\n`),
  ], { position: [6, 5, 8], target: [0, 0.5, 0], view2d: { target: [0.5, 0.5], zoom: 1 } }) },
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
  { id: 'dungeon', name: 'Dungeon escape', desc: 'Find the key, stomp the slimes, hold the gate open with a crate and cross the crumbling bridge to the treasure. No code needed.', icon: 'key-round', color: '#8e4ec6', make: () => {
    const wall = (name, w, h, d, pos) => R('box', { name, params: { width: w, height: h, depth: d }, position: pos, material: mat('bricks', { color: '#9a8f8a', repeat: Math.max(1, Math.round(Math.max(w, d) / 3)) }) });
    const slime = (name, position, range) => R('sphere', { name, params: { radius: 0.5, detail: 24 }, scale: [1, 0.75, 1], position, material: mat('plastic', { color: '#5bd16b', roughness: 0.25 }), behaviors: [{ type: 'enemy', speed: 2, range, damage: 1, health: 1, points: 5, stomp: true }] });
    const sun = lights([6, 14, 4], 0.5); sun[0].light.intensity = 0.6;
    return scene('Dungeon escape', { env: 'night', bloom: 0.5, lives: 3 }, [
      R('box', { name: 'Floor', params: { width: 16, height: 1, depth: 30 }, position: [0, -0.5, -9], material: mat('stone', { repeat: 8 }) }),
      R('box', { name: 'Far floor', params: { width: 16, height: 1, depth: 10 }, position: [0, -0.5, -35], material: mat('stone', { repeat: 3 }) }),
      R('box', { name: 'Lava', params: { width: 16, height: 0.5, depth: 6 }, position: [0, -1.45, -27], material: mat('neon', { color: '#ff5a1f', emissive: '#ff3d00', emissiveIntensity: 1.8 }), behaviors: [{ type: 'hazard', damage: 1, message: 'Too hot!' }], castShadow: false }),
      wall('Left wall', 0.5, 6, 47, [-8.25, 1, -17]), wall('Right wall', 0.5, 6, 47, [8.25, 1, -17]), wall('Back wall', 17, 6, 0.5, [0, 1, 6.25]), wall('End wall', 17, 6, 0.5, [0, 1, -40.25]),
      wall('Wall 1 left', 6.5, 4, 0.5, [-4.75, 2, -8]), wall('Wall 1 right', 6.5, 4, 0.5, [4.75, 2, -8]), wall('Wall 1 top', 3, 1, 0.5, [0, 3.5, -8]),
      R('box', { name: 'Gold door', params: { width: 3, height: 3, depth: 0.35 }, position: [0, 1.5, -8], material: mat('wood', { color: '#b0773a' }), behaviors: [{ type: 'door', key: 'gold', opens: 'down', message: '', keepKey: false }] }),
      wall('Wall 2 left', 6.5, 4, 0.5, [-4.75, 2, -20]), wall('Wall 2 right', 6.5, 4, 0.5, [4.75, 2, -20]), wall('Wall 2 top', 3, 1, 0.5, [0, 3.5, -20]),
      R('box', { name: 'Iron gate', params: { width: 3, height: 3, depth: 0.3 }, position: [0, 1.5, -20], material: mat('steel'), behaviors: [{ type: 'door', key: '', opens: 'left', message: 'The gate is shut. Something heavy on the plate would hold it open…' }] }),
      player({ position: [0, 1, 3], extra: [{ type: 'health', health: 3, whenOut: 'auto' }] }),
      R('cylinder', { name: 'Altar', params: { radiusTop: 1, radiusBottom: 1.1, height: 0.12, detail: 32 }, position: [-5, 0.06, -3], material: mat('stone', { color: '#6f6a75' }) }),
      R('torus', { name: 'Gold key', params: { radius: 0.22, tube: 0.07, detail: 32 }, position: [-5, 0.9, -3], material: mat('gold'), behaviors: [{ type: 'key', name: 'gold', sound: 'powerup' }, { type: 'spin', axis: 'y', speed: 120 }], castShadow: false }),
      slime('Slime', [4, 0.4, -4], 6),
      R('box', { name: 'Crate', params: { width: 1, height: 1, depth: 1 }, position: [-2, 0.5, -11], material: mat('wood'), physics: { body: 'dynamic', mass: 1 } }),
      R('box', { name: 'Pressure plate', params: { width: 1.6, height: 0.06, depth: 1.6 }, position: [-5, 0.03, -14], material: mat('steel', { color: '#8a8f98' }), physics: { body: 'trigger' }, behaviors: [{ type: 'switch', target: 'Iron gate', press: 'step', action: 'hold', once: false }] }),
      slime('Big slime', [4, 0.4, -15], 6),
      R('box', { name: 'Health potion', params: { width: 0.45, height: 0.45, depth: 0.45 }, position: [6, 0.45, -11], material: mat('neon', { color: '#ff4d6d', emissive: '#ff1f4d', emissiveIntensity: 0.6 }), behaviors: [{ type: 'powerup', kind: 'heal', amount: 1, seconds: 8 }, { type: 'spin', axis: 'y', speed: 90 }], castShadow: false }),
      R('cylinder', { name: 'Checkpoint', params: { radiusTop: 0.9, radiusBottom: 0.9, height: 0.08, detail: 32 }, position: [0, 0.04, -22], material: mat('neon', { color: '#3ddc84', emissive: '#1f9d55', emissiveIntensity: 0.4 }), behaviors: [{ type: 'checkpoint', message: 'Checkpoint!' }], castShadow: false }),
      ...[-25, -27, -29].map((z, i) => R('box', { name: 'Old plank ' + (i + 1), params: { width: 2.2, height: 0.3, depth: 1.8 }, position: [i === 1 ? 0.6 : -0.4, -0.15, z], material: mat('wood', { color: '#8b5a2b' }), behaviors: [{ type: 'crumble', delay: 0.5, comesBack: 4 }] })),
      slime('Guard slime', [3, 0.4, -35], 5),
      R('box', { name: 'Treasure', params: { width: 1.4, height: 0.9, depth: 0.9 }, position: [0, 0.45, -38], material: mat('gold'), behaviors: [{ type: 'goal', message: 'You escaped with the treasure!' }] }),
      coin([5, 0.6, 2]), coin([-5, 0.6, 2]), coin([0, 0.6, -12]), coin([6, 0.6, -18]), coin([-0.4, 0.8, -25]), coin([0.6, 0.8, -27]), coin([-0.4, 0.8, -29]),
      ...torch(-7.7, 2), ...torch(7.7, -4), ...torch(-7.7, -12), ...torch(7.7, -17), ...torch(-7.7, -26), ...torch(7.7, -33),
      RULES(`// Runs once when the game starts.\nfunction start() {\n  ui.message('Find the gold key. Jump on slimes to beat them!', 3.5);\n  game.on('item', () => ui.message('Now find the door it opens!', 2));\n}\n`),
      ...sun,
    ], { position: [0, 10, 14], target: [0, 0, -8] });
  } },
  { id: 'blast', name: 'Barrel blast', desc: 'First-person: shoot the crates and red barrels to bring the tower down before time runs out. Explosions set each other off.', icon: 'flame', color: '#e5484d', make: () => {
    const crate = (x, y, z) => R('box', { name: 'Crate', position: [x, y, z], material: mat('wood'), tags: ['target'], physics: { body: 'dynamic', mass: 1 }, behaviors: [{ type: 'breakable', strength: 7, pieces: 8, points: 10 }] });
    const barrel = (x, y, z) => R('cylinder', { name: 'Barrel', params: { radiusTop: 0.42, radiusBottom: 0.42, height: 1, detail: 20 }, position: [x, y, z], material: mat('plastic', { color: '#d23b3b', roughness: 0.5 }), behaviors: [{ type: 'explosive', radius: 4.5, force: 12, damage: 2, strength: 6 }] });
    return scene('Barrel blast', { env: 'daylight', timeLimit: 60, saveBest: true }, [
      R('box', { name: 'Ground', params: { width: 40, height: 1, depth: 40 }, position: [0, -0.5, 0], material: mat('grass') }),
      player({ position: [0, 1, 8], rotation: [0, 180, 0], camera: 'first-person', extra: [{ type: 'shooter', speed: 30, size: 0.12, color: '#ffd84d' }] }),
      R('box', { name: 'Platform', params: { width: 7, height: 1, depth: 3.5 }, position: [0, 0.5, -8], material: mat('stone', { repeat: 2 }) }),
      crate(-1.02, 1.5, -8), barrel(0, 1.5, -8), crate(1.02, 1.5, -8),
      crate(-1.02, 2.5, -8), crate(0, 2.5, -8), crate(1.02, 2.5, -8),
      crate(-1.02, 3.5, -8), barrel(0, 3.5, -8), crate(1.02, 3.5, -8),
      crate(-0.51, 4.5, -8), crate(0.51, 4.5, -8),
      crate(-7.5, 0.5, -6), crate(-6.5, 0.5, -6), crate(-7, 1.5, -6), barrel(-5.4, 0.5, -6),
      barrel(6.4, 0.5, -6), crate(7.5, 0.5, -6), crate(7, 1.5, -6),
      R('box', { name: 'Backstop', params: { width: 24, height: 7, depth: 0.6 }, position: [0, 3.5, -15], material: mat('bricks', { repeat: 6 }) }),
      RULES(`// Shoot every crate before the clock runs out.\nfunction start() {\n  ui.message('Click to shoot. Red barrels explode!', 3);\n  game.on('broken', () => after(0.2, check));\n}\n\nfunction check() {\n  if (scene.findAll('target').length === 0) game.win('Tower down!');\n}\n`),
      ...lights([8, 14, 10], 0.55),
    ], { position: [0, 4, 12], target: [0, 2, -8] });
  } },
  { id: 'island', name: 'Island hop', desc: 'Swim and jump between islands at sunset to find every coin. Shows water, swimming, a day and night cycle and power-ups.', icon: 'sunset', color: '#f5a524', make: () => {
    const sand = (extra = {}) => mat('matte', { color: '#e6cf98', ...extra });
    const isle = (name, r, x, z, top) => R('cylinder', { name, params: { radiusTop: r, radiusBottom: r * 1.25, height: 5, detail: 40 }, position: [x, top - 2.5, z], material: sand() });
    const shell = (name, kind, position, color) => R('box', { name, params: { width: 0.5, height: 0.5, depth: 0.5 }, position, material: mat('neon', { color, emissive: color, emissiveIntensity: 0.5 }), behaviors: [{ type: 'powerup', kind, amount: 1, seconds: 10 }, { type: 'spin', axis: 'y', speed: 90 }], castShadow: false });
    const pad = (name, position, extra = {}) => R('cylinder', { name, params: { radiusTop: 0.8, radiusBottom: 0.8, height: 0.08, detail: 32 }, position, material: mat('neon', { color: '#a78bfa', emissive: '#7c3aed', emissiveIntensity: 0.4 }), castShadow: false, ...extra });
    const fireLight = R('point', { name: 'Campfire light', position: [3, 2, 2.2], intensity: 2.5, color: '#ffa552' }); fireLight.light.distance = 14; fireLight.light.castShadow = false; fireLight.castShadow = false;
    return scene('Island hop', { env: 'sunset', timeOfDay: 17.4, dayMinutes: 4, winWhenCollected: true, bloom: 0.25 }, [
      R('box', { name: 'Sea floor', params: { width: 140, height: 1, depth: 140 }, position: [0, -4.5, 0], material: sand({ color: '#c9b27c' }) }),
      R('water', { name: 'Sea', params: { width: 140, depth: 140 }, position: [0, 0, 0] }),
      isle('Home island', 7, 0, 0, 1), isle('Palm island', 3, 13, -5, 0.9), isle('Rocky island', 3.2, -12, -9, 1.1), isle('Far island', 3, 3, -19, 1),
      R('box', { name: 'Rock pillar', params: { width: 1.4, height: 3.2, depth: 1.4 }, position: [-12.5, 2.7, -9.5], material: mat('stone') }),
      R('box', { name: 'Log raft', params: { width: 3, height: 0.4, depth: 1.4 }, position: [1.5, 0.75, -10], material: mat('wood', { color: '#8b5a2b' }), behaviors: [{ type: 'patrol', axis: 'z', distance: 2.5, speed: 0.8 }] }),
      player({ position: [0, 2, 4] }),
      ...palm(-3, 1, -2), ...palm(4, 1, -3), ...palm(-4.5, 1, 3), ...palm(13.5, 0.9, -5.5), ...palm(3.5, 1, -19.5),
      ...[[2.6, 1.08, 2.2], [3.4, 1.08, 2.2], [3, 1.08, 2.8], [3, 1.08, 1.6]].map((p) => R('sphere', { name: 'Fire stone', params: { radius: 0.2, detail: 10 }, position: p, material: mat('stone') })),
      R('fire', { name: 'Campfire', position: [3, 1.1, 2.2] }), fireLight,
      shell('Speed shell', 'speed', [-2.5, 1.5, 2.5], '#38bdf8'), shell('Jump shell', 'jump', [-11, 1.6, -8.2], '#facc15'),
      pad('Home pad', [0, 1.04, 5]), pad('Teleporter', [3.6, 1.04, -18.5], { behaviors: [{ type: 'teleporter', target: 'Home pad' }] }),
      coin([13, 1.6, -6]), coin([14.2, 1.6, -4.2]), coin([-12.5, 5, -9.5]), coin([-11, 1.8, -10]), coin([1.5, 1.6, -10]), coin([2.5, 1.7, -18.5]), coin([7, 0.5, -2.5]), coin([-6, 0.5, -12]),
      RULES(`function start() {\n  ui.message('Find all 8 coins! In deep water, hold Space to swim up.', 4);\n}\n`),
      ...lights([-12, 10, -14], 0.5),
    ], { position: [0, 8, 16], target: [0, 1, -4] });
  } },
  { id: 'blank-game', name: 'Blank game', desc: 'A ground and a player you can walk around with. Build from here.', icon: 'gamepad-2', color: '#5b6270', make: () => scene('My game', { env: 'daylight' }, [R('box', { name: 'Ground', params: { width: 30, height: 1, depth: 30 }, position: [0, -0.5, 0], material: mat('grass') }), player(), ...lights()], { position: [6, 6, 14], target: [0, 1, 0] }) },
];
