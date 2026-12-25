// Enterprise Engine's tile maps (2D): a grid of square tiles painted from a tileset (one picture cut into tiles).
// A map is drawn as one shape, however many tiles it has, and its solid tiles are merged into a few rectangles for physics.
import * as THREE from 'three';
import { BUILTIN_ART, spriteTexture, wantsPixels, isBuiltin, builtinName, builtinCanvas } from './sprites.js';

export const TILEMAP_DEFAULTS = { image: 'builtin:tiles', cols: 4, rows: 3, tile: 1, cells: {} };
export const cellKey = (x, y) => `${x},${y}`;
export const parseKey = (k) => { const i = k.indexOf(','); return [+k.slice(0, i), +k.slice(i + 1)]; };
const artOf = (tm) => (isBuiltin(tm.image) ? BUILTIN_ART[builtinName(tm.image)] : null);

/** The names of a tileset's tiles (starter tiles have names; others are numbered from 1). */
export function tileName(tm, t) { return artOf(tm)?.names?.[t] || `Tile ${t + 1}`; }

/** A tile's number from its name ("Grass") or number; -1 when the tileset has no such tile. */
export function tileIndex(tm, which) {
  if (which == null || which === '' || which === -1) return -1;
  const n = Math.max(1, tm.cols | 0) * Math.max(1, tm.rows | 0);
  if (typeof which === 'number' || /^\d+$/.test(String(which))) { const t = +which | 0; return t >= 0 && t < n ? t : -1; }
  const want = String(which).trim().toLowerCase(); for (let t = 0; t < n; t++) if (tileName(tm, t).toLowerCase() === want) return t;
  return -1;
}
/** The tiles things stand on and bump into: null means all of them. tm.solid: a list of tile numbers, 'all' or 'none'; starter tiles know theirs. */
export function solidTiles(tm) {
  if (Array.isArray(tm.solid)) return new Set(tm.solid);
  if (tm.solid === 'none') return new Set();
  const art = artOf(tm);
  return tm.solid !== 'all' && art?.solid ? new Set(art.solid) : null;
}
export const isSolidTile = (tm, t, set = solidTiles(tm)) => t != null && t >= 0 && (!set || set.has(t));

/** The solid cells merged into rectangles [x, y, w, h] in the map's own meters: runs along each row, stacked where they line up. */
export function solidRects(tm) {
  const size = +tm.tile || 1; const solid = solidTiles(tm); const rows = new Map();
  for (const [k, t] of Object.entries(tm.cells || {})) { if (!isSolidTile(tm, t, solid)) continue; const [x, y] = parseKey(k); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(x); }
  const out = []; let open = new Map(); // "x0,x1" → the rectangle still growing upward
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const xs = rows.get(y).sort((a, b) => a - b); const next = new Map();
    for (let i = 0; i < xs.length;) {
      let j = i; while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
      const key = xs[i] + ',' + xs[j]; const r = open.get(key);
      if (r && r.y1 === y - 1) { r.y1 = y; next.set(key, r); } else { const n = { x0: xs[i], x1: xs[j], y0: y, y1: y }; next.set(key, n); out.push(n); }
      i = j + 1;
    }
    open = next;
  }
  return out.map((r) => [r.x0 * size, r.y0 * size, (r.x1 - r.x0 + 1) * size, (r.y1 - r.y0 + 1) * size]);
}

/**
 * The tileset again with a 1-pixel border around each tile copied from the tile's own edge. A screen pixel that falls just past a tile's
 * edge (antialiasing and rounding do this) then still shows that tile, never a sliver of its neighbour in the picture. Kept per picture.
 */
const paddedSets = new WeakMap();
function paddedTileset(img, cols, rows) {
  if (!img?.width || typeof document === 'undefined') return null;
  let byGrid = paddedSets.get(img); if (!byGrid) paddedSets.set(img, (byGrid = new Map()));
  const key = cols + 'x' + rows; if (byGrid.has(key)) return byGrid.get(key);
  const tw = img.width / cols, th = img.height / rows; let out = null;
  if (tw >= 2 && th >= 2 && Number.isInteger(tw) && Number.isInteger(th) && cols * rows <= 4096) {
    const W = cols * (tw + 2), H = rows * (th + 2); const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const sx = c * tw, sy = r * th, dx = c * (tw + 2) + 1, dy = r * (th + 2) + 1;
      g.drawImage(img, sx, sy, tw, th, dx, dy, tw, th);
      g.drawImage(img, sx, sy, tw, 1, dx, dy - 1, tw, 1); g.drawImage(img, sx, sy + th - 1, tw, 1, dx, dy + th, tw, 1); // the top and bottom rows once more
      g.drawImage(cv, dx, dy - 1, 1, th + 2, dx - 1, dy - 1, 1, th + 2); g.drawImage(cv, dx + tw - 1, dy - 1, 1, th + 2, dx + tw, dy - 1, 1, th + 2); // the sides (and corners)
    }
    out = { canvas: cv, W, H, tw, th };
  }
  byGrid.set(key, out); return out;
}
/** Where tile t sits in the picture the map draws with: [u0, v0, u1, v1]. */
function tileUV(t, cols, rows, texW, texH, pixel, pad) {
  const c = t % cols, r = Math.floor(t / cols);
  if (pad) { const x0 = c * (pad.tw + 2) + 1, y0 = r * (pad.th + 2) + 1; return [x0 / pad.W, 1 - (y0 + pad.th) / pad.H, (x0 + pad.tw) / pad.W, 1 - y0 / pad.H]; }
  const iu = (pixel ? 0.01 : 0.5) / texW, iv = (pixel ? 0.01 : 0.5) / texH; // a hair inside the tile, so neighbours bleed in less
  return [c / cols + iu, 1 - (r + 1) / rows + iv, (c + 1) / cols - iu, 1 - r / rows - iv];
}
/** Every painted tile as one shape: a square per tile showing its part of the tileset. */
function fillGeometry(geo, tm, texW, texH, pixel, pad) {
  const size = +tm.tile || 1, cols = Math.max(1, tm.cols | 0), rows = Math.max(1, tm.rows | 0), n = cols * rows;
  const list = Object.entries(tm.cells || {}).filter(([, t]) => t != null && t >= 0 && t < n);
  const pos = new Float32Array(list.length * 12), nrm = new Float32Array(list.length * 12), uv = new Float32Array(list.length * 8);
  const idx = new (list.length * 4 > 65535 ? Uint32Array : Uint16Array)(list.length * 6);
  const z = -0.01; // a little behind sprites on the same layer
  list.forEach(([k, t], i) => {
    const [x, y] = parseKey(k); const x0 = x * size, y0 = y * size, x1 = x0 + size, y1 = y0 + size;
    pos.set([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z], i * 12);
    for (let v = 0; v < 4; v++) nrm[i * 12 + v * 3 + 2] = 1;
    const [u0, v0, u1, v1] = tileUV(t, cols, rows, texW, texH, pixel, pad);
    uv.set([u0, v0, u1, v0, u1, v1, u0, v1], i * 8);
    const b = i * 4; idx.set([b, b + 1, b + 2, b, b + 2, b + 3], i * 6);
  });
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.computeBoundingBox(); geo.computeBoundingSphere();
}

/** A tile map: o.userData.tilemap reads and changes its tiles, o.userData.rects2d holds its solid areas. */
export function buildTilemap(rec, ctx = {}) {
  const tm = { ...TILEMAP_DEFAULTS, ...(rec.tilemap || {}) }; tm.cells = { ...(tm.cells || {}) };
  const pixel = wantsPixels(tm, ctx);
  const opts = { color: new THREE.Color(tm.color || '#ffffff'), transparent: true, opacity: tm.opacity ?? 1, alphaTest: pixel ? 0.5 : 0.02, side: THREE.DoubleSide };
  const mat = tm.lit ? new THREE.MeshStandardMaterial({ ...opts, roughness: 1, metalness: 0 }) : new THREE.MeshBasicMaterial({ ...opts, toneMapped: false });
  mat.visible = false; // until its picture arrives
  const geo = new THREE.BufferGeometry(); const o = new THREE.Mesh(geo, mat); o.castShadow = false; o.receiveShadow = !!tm.lit;
  let texW = 64, texH = 32; const cv = isBuiltin(tm.image) ? builtinCanvas(builtinName(tm.image)) : null; if (cv) { texW = cv.width; texH = cv.height; }
  let pad = null; // the tileset with a border round each tile, once the picture is in
  const redraw = () => fillGeometry(geo, tm, texW, texH, pixel, pad);
  redraw(); o.userData.rects2d = solidRects(tm);
  const size = () => +tm.tile || 1;
  o.userData.tilemap = {
    get data() { return tm; },
    get count() { return Object.keys(tm.cells).length; },
    /** The tile in a cell (-1: none). */
    get(x, y) { const t = tm.cells[cellKey(x, y)]; return t == null ? -1 : t; },
    /** Changes cells, [[x, y, tile (-1 clears)], …], and draws them. True when the solid areas changed (physics then needs them again). */
    set(list) {
      const solid = solidTiles(tm); let changed = false;
      for (const [x, y, t] of list) { const k = cellKey(x, y); const was = tm.cells[k] ?? -1; if (t == null || t < 0) delete tm.cells[k]; else tm.cells[k] = t | 0; if (isSolidTile(tm, was, solid) !== isSolidTile(tm, t, solid)) changed = true; }
      redraw(); if (changed) o.userData.rects2d = solidRects(tm); return changed;
    },
    /** The cell under a point of the world. */
    cellAt(world) { o.updateWorldMatrix(true, false); const p = o.worldToLocal(world.clone()); return [Math.floor(p.x / size()), Math.floor(p.y / size())]; },
    /** The middle of a cell, in the world. */
    cellCenter(x, y) { o.updateWorldMatrix(true, false); return o.localToWorld(new THREE.Vector3((x + 0.5) * size(), (y + 0.5) * size(), 0)); },
    get tileSize() { return size(); },
    get pixel() { return pixel; },
    get texture() { return mat.map; },
    /** Where tile t is in that texture: [u0, v0, u1, v1]. */
    uvOf(t) { return tileUV(t | 0, Math.max(1, tm.cols | 0), Math.max(1, tm.rows | 0), texW, texH, pixel, pad); },
  };
  spriteTexture(tm.image, ctx, pixel).then((t) => {
    if (!t) { mat.visible = true; mat.map = null; mat.color.set('#ff00ff'); mat.opacity = 0.35; ctx.onAsync?.(o); return; } // a missing picture: see-through pink tiles show where they are
    texW = t.image?.width || texW; texH = t.image?.height || texH;
    pad = paddedTileset(t.image, Math.max(1, tm.cols | 0), Math.max(1, tm.rows | 0));
    if (pad) { const p = new THREE.CanvasTexture(pad.canvas); for (const k of ['colorSpace', 'magFilter', 'minFilter', 'anisotropy', 'wrapS', 'wrapT']) p[k] = t[k]; t.dispose(); t = p; }
    mat.map = t; mat.visible = true; mat.needsUpdate = true; redraw(); ctx.onAsync?.(o);
  });
  o.userData.modelLoaded = true;
  return o;
}

/** A sensible tile size in pixels for a tileset picture (16 or 32 when they divide it, else the largest that does, up to 128). */
export function guessTilePixels(w, h) {
  for (const p of [16, 32, 24, 48, 64, 8]) if (w % p === 0 && h % p === 0 && w / p <= 64 && h / p <= 64) return p;
  let a = w, b = h; while (b) [a, b] = [b, a % b]; return Math.max(1, Math.min(128, a));
}
