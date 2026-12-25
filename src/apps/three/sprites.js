// 2D games in Enterprise Engine: sprites (pictures that face the screen), sprite sheets, flipbook animations,
// and a little set of original starter art drawn in code (a hero, a slime, coins, a flag, ground tiles, sky and hills).
// A sprite record: { type: 'sprite', sprite: { image, cols, rows, count, frame, size: [w, h], flipX, flipY, faces,
//   color, opacity, filter, lit, repeat: [x, y], parallax }, anims: [{ name, frames: [..], fps, loop }], play }.
// Used by the editor and, packed into the game page, by games (so: no imports beyond three).
import * as THREE from 'three';

/* ---------------- Starter art (original, drawn pixel by pixel) ---------------- */
const INK = '#2a1f3d';
/** Each: the picture's grid (cols × rows of px-sized cells), how big one cell is in the world, and its animations. */
export const BUILTIN_ART = {
  hero: { label: 'Hero', cols: 8, rows: 1, px: 16, size: [1, 1], hitbox: [0.7, 0.9], anims: [{ name: 'Idle', frames: [0, 1], fps: 3, loop: true }, { name: 'Run', frames: [2, 3, 4, 5], fps: 10, loop: true }, { name: 'Jump', frames: [6], fps: 1, loop: false }, { name: 'Fall', frames: [7], fps: 1, loop: false }], play: 'Idle', does: [{ type: 'player2d' }, { type: 'animator' }, { type: 'health', health: 3 }] },
  slime: { label: 'Slime', cols: 4, rows: 1, px: 16, size: [1, 1], hitbox: [0.85, 0.62], anims: [{ name: 'Idle', frames: [0, 1], fps: 3, loop: true }, { name: 'Walk', frames: [0, 2, 1, 3], fps: 7, loop: true }], play: 'Walk', does: [{ type: 'patrol', axis: 'x', distance: 3, speed: 1.5 }, { type: 'enemy', range: 0, points: 5 }], body: 'kinematic' },
  coin: { label: 'Coin', cols: 4, rows: 1, px: 16, size: [0.8, 0.8], anims: [{ name: 'Spin', frames: [0, 1, 2, 3, 2, 1], fps: 10, loop: true }], play: 'Spin', does: [{ type: 'collectible' }] },
  gem: { label: 'Gem', cols: 2, rows: 1, px: 16, size: [0.8, 0.8], anims: [{ name: 'Shine', frames: [0, 0, 0, 1], fps: 6, loop: true }], play: 'Shine', does: [{ type: 'collectible', points: 5 }] },
  flag: { label: 'Goal flag', cols: 2, rows: 1, px: 16, pxH: 32, size: [1, 2], anims: [{ name: 'Wave', frames: [0, 1], fps: 4, loop: true }], play: 'Wave', does: [{ type: 'goal' }] },
  heart: { label: 'Heart', cols: 1, rows: 1, px: 16, size: [0.8, 0.8], anims: [], does: [{ type: 'powerup', kind: 'heal' }] },
  spikes: { label: 'Spikes', cols: 1, rows: 1, px: 16, size: [1, 1], anims: [], does: [{ type: 'hazard' }] },
  crate: { label: 'Crate', cols: 1, rows: 1, px: 16, size: [1, 1], anims: [], body: 'dynamic' },
  tiles: { label: 'Ground tiles', cols: 4, rows: 3, px: 16, size: [1, 1], anims: [], tileset: true, solid: [0, 1, 2, 3, 4, 5, 9, 11], names: ['Grass', 'Dirt', 'Stone', 'Bricks', 'Planks', 'Sand', 'Bush', 'Flowers', 'Meadow', 'Water', 'Path', 'Hedge'] },
  sky: { label: 'Sky', cols: 1, rows: 1, px: 32, pxH: 64, size: [40, 24], anims: [], smooth: true, scenery: { z: -10, parallax: 0 } },
  hills: { label: 'Hills', cols: 1, rows: 1, px: 64, pxH: 32, size: [32, 4], repeat: [4, 1], anims: [], scenery: { z: -6, parallax: 0.3 } },
  clouds: { label: 'Clouds', cols: 1, rows: 1, px: 32, pxH: 16, size: [4, 2], anims: [], scenery: { z: -8, parallax: 0.15 } },
};
export const isBuiltin = (id) => typeof id === 'string' && id.startsWith('builtin:');
export const builtinName = (id) => (isBuiltin(id) ? id.slice(8) : null);

const canvases = new Map();
/** The starter picture as a canvas (made once). */
export function builtinCanvas(name) {
  if (canvases.has(name)) return canvases.get(name);
  const a = BUILTIN_ART[name]; if (!a || typeof document === 'undefined') return null;
  const W = a.px, H = a.pxH || a.px; const cv = document.createElement('canvas'); cv.width = W * a.cols; cv.height = H * a.rows;
  const g = cv.getContext('2d');
  for (let i = 0; i < a.cols * a.rows; i++) {
    const ox = (i % a.cols) * W, oy = Math.floor(i / a.cols) * H;
    const P = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H || !c) return; g.fillStyle = c; g.fillRect(ox + x, oy + y, 1, 1); };
    DRAW[name]?.(P, i, W, H);
  }
  canvases.set(name, cv); return cv;
}
const disc = (P, cx, cy, r, c) => { for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) P(x, y, c); };
const rect = (P, x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) P(x, y, c); };
const noise = (x, y, s = 1) => { const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };
const DRAW = {
  hero(P, f) { // a round little explorer with a sprout on top, facing right
    const pose = [{ by: 0, feet: [[4, 13], [9, 13]] }, { by: 1, feet: [[4, 13], [9, 13]] }, // idle (breathing)
      { by: 0, feet: [[3, 13], [10, 12]] }, { by: -1, feet: [[5, 12], [8, 13]] }, { by: 0, feet: [[10, 13], [3, 12]] }, { by: -1, feet: [[8, 12], [5, 13]] }, // run
      { by: -1, feet: [[5, 12], [9, 11]], arms: true }, { by: 0, feet: [[3, 13], [10, 13]], arms: true }][f]; // jump, fall
    const cy = 7.5 + pose.by;
    for (const [x, y] of pose.feet) { rect(P, x, y, 4, 3, INK); rect(P, x + 1, y + 1, 2, 1, '#e0662f'); }
    disc(P, 8, cy, 6.3, INK); disc(P, 8, cy, 5.3, '#ffcf5a'); disc(P, 6.5, cy - 1.8, 2, '#ffe39a'); // shine
    rect(P, 7, Math.round(cy) - 7, 1, 2, INK); rect(P, 8, Math.round(cy) - 8, 2, 1, '#58c46b'); rect(P, 6, Math.round(cy) - 8, 1, 1, '#58c46b'); // sprout
    const ey = Math.round(cy) - 2; rect(P, 9, ey, 1, 2, INK); rect(P, 11, ey, 1, 2, INK); P(12, ey + 2, '#ff8a8a'); P(8, ey + 2, '#ff8a8a');
    if (pose.arms) { rect(P, 1, Math.round(cy) - 3, 2, 2, INK); rect(P, 13, Math.round(cy) - 3, 2, 2, INK); }
    else { rect(P, 2, Math.round(cy) + 1, 2, 2, INK); rect(P, 12, Math.round(cy) + 1, 2, 2, INK); }
  },
  slime(P, f) { // a purple jelly with one big eye
    const sq = [0, 1, -1, 1][f]; const h = 9 - sq, w = 6.5 + sq * 0.5;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const dx = (x + 0.5 - 8) / (w + 1), dy = (y + 0.5 - (15 - h / 2)) / (h / 2 + 1); if (y <= 15 && dx * dx + dy * dy <= 1) P(x, y, INK); }
    for (let y = 0; y < 15; y++) for (let x = 0; x < 16; x++) { const dx = (x + 0.5 - 8) / w, dy = (y + 0.5 - (15 - h / 2)) / (h / 2); if (dx * dx + dy * dy <= 1) P(x, y, y < 15 - h * 0.6 ? '#b48cf0' : '#9b6bdf'); }
    const ey = Math.round(15 - h * 0.62); disc(P, 9, ey, 2.2, '#ffffff'); rect(P, 10, ey - 1, 1, 2, INK); P(5, ey - 1, '#d9c4ff');
  },
  coin(P, f) { // turns as it spins: round, narrower, a sliver
    const w = [5.5, 4, 2, 0.8][f];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const dx = (x + 0.5 - 8) / (w + 1), dy = (y + 0.5 - 8) / 6.5; if (dx * dx + dy * dy <= 1) P(x, y, INK); }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const dx = (x + 0.5 - 8) / Math.max(0.6, w), dy = (y + 0.5 - 8) / 5.5; if (dx * dx + dy * dy <= 1) P(x, y, dx < -0.3 ? '#fff1a8' : '#ffc928'); }
    if (w > 3) rect(P, 8, 5, 1, 6, '#d99a12');
  },
  gem(P, f) {
    const rows = [[6, 4], [5, 6], [4, 8], [5, 6], [6, 4], [7, 2]]; // a cut stone: [start x, width] per row from y = 4
    rows.forEach(([x, w], i) => { rect(P, x - 1, 4 + i, w + 2, 1, INK); });
    rect(P, 6, 3, 4, 1, INK); rect(P, 7, 10, 2, 1, INK);
    rows.forEach(([x, w], i) => rect(P, x, 4 + i, w, 1, i < 2 ? '#7ff0ff' : '#33b8e6'));
    if (f === 1) { P(6, 4, '#ffffff'); P(5, 5, '#ffffff'); P(12, 2, '#ffffff'); P(13, 1, '#ffffff'); P(11, 1, '#ffffff'); P(12, 0, '#ffffff'); }
  },
  flag(P, f) { // a pole with a waving pennant (16 × 32)
    rect(P, 3, 2, 2, 30, INK); rect(P, 3, 3, 1, 29, '#d7dce6'); disc(P, 4, 2, 1.6, '#ffc928');
    for (let x = 0; x < 10; x++) { const wave = Math.round(Math.sin((x / 9) * Math.PI * 1.5 + f * Math.PI) * 1.2); const h = 8 - Math.round(x * 0.35); for (let y = 0; y < h; y++) P(5 + x, 4 + wave + y + Math.round(x * 0.18), y === 0 || y === h - 1 || x === 9 ? INK : '#e8574a'); }
    rect(P, 1, 30, 6, 2, INK);
  },
  heart(P) { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const X = (x + 0.5 - 8) / 6.5, Y = (8 - (y + 0.5)) / 6.5 + 0.25; const v = (X * X + Y * Y - 0.6) ** 3 - X * X * Y * Y * Y; if (v <= 0) P(x, y, v > -0.012 ? INK : y < 6 && x < 7 ? '#ff9aa8' : '#e8475f'); } },
  spikes(P) { for (let k = 0; k < 4; k++) for (let y = 0; y < 8; y++) { const half = Math.floor((y + 1) / 2); for (let x = -half; x <= half; x++) P(k * 4 + 2 + x, 8 + y, Math.abs(x) === half ? INK : x < 0 ? '#e9ecf2' : '#a9b0c0'); } rect(P, 0, 15, 16, 1, INK); },
  crate(P) { rect(P, 0, 0, 16, 16, INK); rect(P, 1, 1, 14, 14, '#b07a45'); rect(P, 1, 1, 14, 2, '#c9925a'); rect(P, 2, 2, 12, 12, '#a06a3a'); for (let i = 2; i < 14; i++) { P(i, i, '#7d4e28'); P(15 - i, i, '#7d4e28'); } rect(P, 1, 7, 14, 2, '#7d4e28'); },
  tiles(P, i) {
    if (i === 0 || i === 1) { // grass on dirt, dirt
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = noise(x, y, i); P(x, y, n > 0.86 ? '#6b4226' : n < 0.1 ? '#a5714b' : '#8a5a3b'); }
      if (i === 0) for (let x = 0; x < 16; x++) { const d = 4 + Math.round(noise(x, 0, 7) * 1.6); for (let y = 0; y < d; y++) P(x, y, y === 0 ? '#8fe08a' : y === d - 1 ? '#3f9a4f' : '#58c46b'); }
    } else if (i === 2) { // stone blocks
      rect(P, 0, 0, 16, 16, '#5d6275'); for (const [x, y, w, h] of [[0, 0, 7, 7], [8, 0, 8, 7], [0, 8, 4, 8], [5, 8, 11, 8]]) { rect(P, x, y, w, h, '#8d93a6'); rect(P, x, y, w, 1, '#aab0c2'); }
    } else if (i === 3) { // bricks
      rect(P, 0, 0, 16, 16, '#7a3b2c'); for (let r = 0; r < 4; r++) for (let c = -1; c < 2; c++) { const x = c * 8 + (r % 2) * 4; rect(P, x + 1, r * 4, 7, 3, '#c4553d'); rect(P, x + 1, r * 4, 7, 1, '#dd7a5c'); }
    } else if (i === 4) { // planks
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) P(x, y, y % 5 === 4 ? '#6e4424' : (noise(x >> 2, y, 3) > 0.7 ? '#9c6a3c' : '#b07a45'));
      P(2, 1, INK); P(13, 1, INK); P(2, 11, INK); P(13, 11, INK);
    } else if (i === 5) { // sand
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = noise(x, y, 5); P(x, y, n > 0.88 ? '#c9a55a' : n < 0.08 ? '#fff0b8' : '#e8c77a'); }
    } else if (i === 6) { // a bush (scenery: nothing stands on it)
      disc(P, 5, 11, 4.6, INK); disc(P, 11, 11, 4.6, INK); disc(P, 8, 8, 5, INK); disc(P, 5, 11, 3.6, '#3f9a4f'); disc(P, 11, 11, 3.6, '#3f9a4f'); disc(P, 8, 8, 4, '#58c46b'); disc(P, 6.5, 6.5, 1.5, '#8fe08a'); rect(P, 1, 15, 14, 1, INK);
    } else if (i === 7) { // flowers
      for (const [x, c] of [[3, '#ff8a8a'], [8, '#ffffff'], [12, '#ffc928']]) { rect(P, x, 10, 1, 6, '#3f9a4f'); P(x - 1, 9, c); P(x + 1, 9, c); P(x, 8, c); P(x, 10, c); P(x, 9, '#ffcf5a'); }
    } else if (i === 8) { // meadow: grass seen from above (floors of top-down games)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = noise(x, y, 8); P(x, y, n > 0.9 ? '#7fd88a' : n < 0.12 ? '#47a95a' : '#58c46b'); }
      for (const [x, y] of [[3, 4], [11, 2], [7, 10], [13, 12], [2, 13]]) { P(x, y, '#3f9a4f'); P(x + 1, y - 1, '#3f9a4f'); }
    } else if (i === 9) { // water (solid: things walk around it)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) P(x, y, noise(x >> 1, y >> 1, 9) > 0.8 ? '#4a9be0' : '#3d8fd6');
      for (const [x, y] of [[2, 4], [9, 9], [4, 13]]) { rect(P, x, y, 4, 1, '#9fd4f7'); P(x + 4, y - 1, '#9fd4f7'); }
    } else if (i === 10) { // a cobbled path seen from above
      rect(P, 0, 0, 16, 16, '#8f8577');
      for (const [x, y, w, h] of [[0, 0, 6, 5], [7, 0, 9, 4], [0, 6, 4, 5], [5, 5, 6, 5], [12, 5, 4, 6], [0, 12, 7, 4], [8, 11, 8, 5]]) { rect(P, x, y, w, h, '#cbbfa8'); rect(P, x, y, w, 1, '#e1d7c3'); }
    } else if (i === 11) { // a hedge seen from above (solid: a wall)
      rect(P, 0, 0, 16, 16, '#2f7a3e');
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const n = noise(x, y, 11); if (n > 0.62) P(x, y, n > 0.9 ? '#8fe08a' : '#3f9a4f'); }
      rect(P, 0, 15, 16, 1, '#245f30');
    }
  },
  sky(P, f, W, H) { const a = [126, 200, 240], b = [220, 242, 255]; for (let y = 0; y < H; y++) { const t = y / (H - 1); const c = `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`; for (let x = 0; x < W; x++) P(x, y, c); } },
  hills(P, f, W, H) { // two rows of rolling hills that tile side by side
    for (let x = 0; x < W; x++) {
      const back = Math.round(H * 0.35 + Math.sin((x / W) * Math.PI * 2) * 5 + Math.sin((x / W) * Math.PI * 6) * 1.5);
      const front = Math.round(H * 0.6 + Math.sin((x / W) * Math.PI * 4 + 1) * 3);
      for (let y = back; y < H; y++) P(x, y, y === back ? '#a3dfa0' : '#86cf8e');
      for (let y = front; y < H; y++) P(x, y, y === front ? '#7fcf8a' : '#5fb06c');
    }
  },
  clouds(P) { for (const [x, y, r] of [[9, 10, 5], [16, 8, 6.5], [23, 10, 5]]) disc(P, x, y, r, '#ffffff'); rect(P, 5, 10, 22, 5, '#ffffff'); for (let x = 5; x < 27; x++) P(x, 15, '#d6ecfa'); },
};

/* ---------------- Pictures as textures ---------------- */
const baseTex = new Map(); // image id + filter → Promise<texture> (shared by every sprite that shows it)
/** The picture for a sprite or tile map. A promise for a texture each user can change (its own frame), sharing the image on the graphics card. */
export function spriteTexture(image, ctx = {}, pixel = true) {
  if (!image) return Promise.resolve(null);
  const key = image + (pixel ? '|px' : '|smooth');
  if (!baseTex.has(key)) {
    const job = (async () => {
      let t;
      if (isBuiltin(image)) { const cv = builtinCanvas(builtinName(image)); if (!cv) return null; t = new THREE.CanvasTexture(cv); }
      else {
        const url = await Promise.resolve(ctx.getAssetURL?.(image)); if (!url) return null;
        t = await new Promise((res) => new THREE.TextureLoader().load(url, res, undefined, () => res(null))); if (!t) return null;
      }
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      if (pixel) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter; } // sharp pixels up close, no shimmer far away
      t.anisotropy = 4; t.needsUpdate = true; return t;
    })();
    baseTex.set(key, job); job.then((t) => { if (!t && baseTex.get(key) === job) baseTex.delete(key); }); // a picture not found now may be found later
  }
  return baseTex.get(key).then((t) => (t ? t.clone() : null));
}
/** Forget a picture (it was replaced). */
export function forgetTexture(image) { for (const k of [...baseTex.keys()]) if (k.startsWith(image + '|')) baseTex.delete(k); }

/* ---------------- Sprites ---------------- */
export const SPRITE_DEFAULTS = { image: null, cols: 1, rows: 1, count: 0, frame: 0, size: [1, 1], flipX: false, flipY: false, faces: 'right', color: '#ffffff', opacity: 1, filter: 'auto', lit: false, repeat: null, parallax: null };
/** How many frames a sheet holds (its grid, or fewer when the last row is not full). */
export const frameCount = (sp = {}) => { const all = Math.max(1, (sp.cols | 0) || 1) * Math.max(1, (sp.rows | 0) || 1); return sp.count > 0 ? Math.min(all, sp.count | 0) : all; };
/** Wants sharp pixels? ('auto' follows the scene's Pixel art setting; starter art is pixel art unless it is smooth by nature). */
export const wantsPixels = (sp = {}, ctx = {}) => (sp.filter === 'pixel' ? true : sp.filter === 'smooth' ? false : isBuiltin(sp.image) ? !BUILTIN_ART[builtinName(sp.image)]?.smooth : !!ctx.pixelArt);

/** Shows one frame of a sheet on a texture (and mirrors it for flipX / flipY). */
export function showFrame(tex, sp, frame, flipX = !!sp.flipX, flipY = !!sp.flipY) {
  if (!tex) return;
  const cols = Math.max(1, sp.cols | 0 || 1), rows = Math.max(1, sp.rows | 0 || 1), n = frameCount(sp);
  const f = ((Math.round(frame) % n) + n) % n; const c = f % cols, r = Math.floor(f / cols);
  const img = tex.image; const iw = img?.width || 64, ih = img?.height || 64; const pix = tex.magFilter === THREE.NearestFilter;
  const iu = (pix ? 0.01 : 0.5) / iw, iv = (pix ? 0.01 : 0.5) / ih; // a hair inside the frame, so neighbours never bleed in
  const rep = cols * rows === 1 && Array.isArray(sp.repeat) ? [Math.max(0.01, +sp.repeat[0] || 1), Math.max(0.01, +sp.repeat[1] || 1)] : null;
  if (rep) { tex.wrapS = rep[0] !== 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; tex.wrapT = rep[1] !== 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; /* wraps only the way it repeats (else an edge row shows at the other edge) */ tex.repeat.set(rep[0] * (flipX ? -1 : 1), rep[1] * (flipY ? -1 : 1)); tex.offset.set(flipX ? rep[0] : 0, flipY ? rep[1] : 0); tex.needsUpdate = true; return; }
  const u0 = c / cols + iu, u1 = (c + 1) / cols - iu, v1 = 1 - r / rows - iv, v0 = 1 - (r + 1) / rows + iv;
  tex.repeat.set((u1 - u0) * (flipX ? -1 : 1), (v1 - v0) * (flipY ? -1 : 1)); tex.offset.set(flipX ? u1 : u0, flipY ? v1 : v0);
}

/** A sprite: a picture on a flat card facing the screen, as big as size [w, h] (meters). */
export function buildSprite(rec, ctx = {}) {
  const sp = { ...SPRITE_DEFAULTS, ...(rec.sprite || {}) }; const [w, h] = sp.size || [1, 1];
  const geo = new THREE.PlaneGeometry(Math.max(0.01, +w || 1), Math.max(0.01, +h || 1));
  const pixel = wantsPixels(sp, ctx);
  const opts = { color: new THREE.Color(sp.color || '#ffffff'), transparent: true, opacity: sp.opacity ?? 1, alphaTest: pixel ? 0.5 : 0.02, side: THREE.DoubleSide, depthWrite: true };
  const mat = sp.lit ? new THREE.MeshStandardMaterial({ ...opts, roughness: 1, metalness: 0 }) : new THREE.MeshBasicMaterial({ ...opts, toneMapped: false });
  mat.visible = false; // until its picture arrives
  const o = new THREE.Mesh(geo, mat); o.castShadow = !!sp.lit && rec.castShadow === true; o.receiveShadow = !!sp.lit;
  const state = { sp, frame: sp.frame | 0, flipX: !!sp.flipX, flipY: !!sp.flipY, tex: null };
  if (Array.isArray(sp.hitbox) && sp.hitbox.length === 2) o.userData.hitbox = sp.hitbox.map((v) => Math.min(1, Math.max(0.05, +v || 1))); // what it bumps with: a share of its width and height (standing on its feet)
  const api = o.userData.sprite = {
    get clips() { return (rec.anims || []).filter((a) => a?.frames?.length); },
    get frame() { return state.frame; }, get frames() { return frameCount(sp); },
    setFrame(i) { state.frame = i | 0; showFrame(state.tex, sp, state.frame, state.flipX !== (sp.faces === 'left'), state.flipY); },
    /** Facing: true mirrors it left to right (a picture drawn facing left mirrors the other way round). */
    get flipX() { return state.flipX; }, set flipX(v) { v = !!v; if (v === state.flipX) return; state.flipX = v; this.setFrame(state.frame); },
    get flipY() { return state.flipY; }, set flipY(v) { v = !!v; if (v === state.flipY) return; state.flipY = v; this.setFrame(state.frame); },
    get loaded() { return !!state.tex; },
  };
  spriteTexture(sp.image, ctx, pixel).then((t) => {
    if (!t) { mat.visible = true; mat.map = null; mat.color.set('#ff00ff'); mat.opacity = 0.35; ctx.onAsync?.(o); return; } // a missing picture: a see-through pink card shows where it is
    state.tex = t; mat.map = t; mat.visible = true; mat.needsUpdate = true; api.setFrame(state.frame); ctx.onAsync?.(o);
  });
  o.userData.modelLoaded = true; // its animations are known from the start
  return o;
}

/** Which animation a sprite plays when the game starts (null: none). */
export function startAnim(rec) {
  const list = (rec.anims || []).filter((a) => a?.frames?.length); if (!list.length || rec.play === 'none') return null;
  return rec.play && list.some((a) => a.name === rec.play) ? rec.play : list[0].name;
}

/** Plays a sprite's animations frame by frame. update(dt) returns the name of a clip that just finished (played once). */
export class Flipbook {
  constructor(obj) { this.obj = obj; this.clip = null; this.t = 0; this.timeScale = 1; this.loop = true; this.done = false; }
  get api() { return this.obj.userData.sprite; }
  get name() { return this.clip?.name || null; }
  get playing() { return !!this.clip && !this.done; }
  find(which) {
    const clips = this.api?.clips || []; if (typeof which === 'number') return clips[which] || null;
    const want = String(which).toLowerCase(); return clips.find((c) => c.name === which) || clips.find((c) => c.name.toLowerCase() === want) || clips.find((c) => c.name.toLowerCase().includes(want)) || null;
  }
  play(which, { loop, speed = 1 } = {}) {
    const clip = this.find(which); if (!clip) return false;
    this.timeScale = speed;
    if (clip === this.clip && !this.done) return true; // already playing: keeps going
    this.clip = clip; this.loop = loop ?? clip.loop !== false; this.t = 0; this.done = false; this.api.setFrame(clip.frames[0]); return true;
  }
  stop() { this.clip = null; this.done = false; }
  update(dt) {
    const c = this.clip; if (!c || this.done) return null;
    const n = c.frames.length, fps = Math.max(0.1, +c.fps || 8); this.t += dt * this.timeScale;
    let i = Math.floor(this.t * fps);
    if (i >= n) { if (this.loop) { i %= n; } else { i = n - 1; this.done = true; this.api.setFrame(c.frames[i]); return c.name; } }
    if (i < 0) i = ((i % n) + n) % n;
    this.api.setFrame(c.frames[i]); return null;
  }
}

/* ---------------- Frames as text ("0-3, 6") ---------------- */
/** "1-4, 6" (counting from 1, as people do) → [0, 1, 2, 3, 5]. */
export function parseFrames(text, max = 999) {
  const out = [];
  for (const part of String(text || '').split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) { const a = +m[1], b = +m[2]; const step = a <= b ? 1 : -1; for (let k = a; step > 0 ? k <= b : k >= b; k += step) if (k >= 1 && k <= max) out.push(k - 1); }
    else if (/^\d+$/.test(part) && +part >= 1 && +part <= max) out.push(+part - 1);
    if (out.length > 600) break;
  }
  return out;
}
/** [0, 1, 2, 3, 5] → "1-4, 6". */
export function formatFrames(frames = []) {
  const out = []; let i = 0;
  while (i < frames.length) { let j = i; while (j + 1 < frames.length && frames[j + 1] === frames[j] + 1) j++; out.push(j - i >= 2 ? `${frames[i] + 1}-${frames[j] + 1}` : frames.slice(i, j + 1).map((f) => f + 1).join(', ')); i = j + 1; }
  return out.join(', ');
}
