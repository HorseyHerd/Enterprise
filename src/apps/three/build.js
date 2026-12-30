// Shared scene model for Enterprise 3D and Enterprise Engine.
// Turns plain JSON scene records into three.js objects. Used by the editors and by the game runtime,
// so it must not import anything app-specific (no project, settings or DOM helpers).
import * as THREE from 'three';
import { RoundedBoxGeometry, TeapotGeometry, TextGeometry, FontLoader, SimplexNoise, RoomEnvironment, Sky, GLTFLoader, OBJLoader, STLLoader } from 'three/addons';
import { csg } from './csg.js';
import { meshFromPrimitive, meshFromGeometry, decodeMesh, encodeMesh, applyModifiers, toGeometry, MODIFIERS } from './mesh.js';
import { applyAnimated } from './anim.js';
import { kelvinColor } from './kelvin.js';
import { buildCharacter, applyPose, newCharacter, STYLES, BODIES } from './character.js';
import { makeWater, Emitter, PARTICLE_PRESETS } from './fx.js';
import { fitClips, keepInPlace, nameClips, restPose, fileTitle } from './clips.js';
import { buildSprite, BUILTIN_ART } from './sprites.js';
import { buildTilemap } from './tiles.js';
import { sampleCurve, surfaceMesh, tubeMesh } from './curves.js';
import { buildRigObject, rigGeometry, makeSkinned, RIG_TYPES, KEEPS_POINTS } from './rig.js';

export const DEG = Math.PI / 180;
const rid = () => 'obj_' + Math.random().toString(36).slice(2, 10);

/* ============================== Primitives ============================== */
export const PRIMITIVES = {
  box: { label: 'Cube', icon: 'box', params: { width: 1, height: 1, depth: 1 } },
  sphere: { label: 'Sphere', icon: 'circle', params: { radius: 0.5, detail: 32 } },
  cylinder: { label: 'Cylinder', icon: 'cylinder', params: { radiusTop: 0.5, radiusBottom: 0.5, height: 1, detail: 32 } },
  cone: { label: 'Cone', icon: 'cone', params: { radius: 0.5, height: 1, detail: 32 } },
  pyramid: { label: 'Pyramid', icon: 'pyramid', params: { radius: 0.7, height: 1 } },
  torus: { label: 'Donut', icon: 'torus', params: { radius: 0.5, tube: 0.18, detail: 32 } },
  capsule: { label: 'Capsule', icon: 'pill', params: { radius: 0.35, length: 0.9, detail: 16 } },
  roundedBox: { label: 'Rounded cube', icon: 'cuboid', params: { width: 1, height: 1, depth: 1, radius: 0.12 } },
  plane: { label: 'Floor plane', icon: 'square', params: { width: 10, depth: 10 } },
  icosahedron: { label: 'Gem', icon: 'gem', params: { radius: 0.6, detail: 0 } },
  torusKnot: { label: 'Knot', icon: 'spline', params: { radius: 0.4, tube: 0.12, detail: 128 } },
  teapot: { label: 'Teapot', icon: 'cookie', params: { size: 0.4 } },
  text: { label: '3D text', icon: 'type', params: { text: 'Hello', size: 0.6, depth: 0.2, bevel: true } },
  terrain: { label: 'Terrain', icon: 'mountain', params: { size: 40, segments: 128, height: 5, seed: 7, scale: 0.045, island: true } },
};
export const PARAM_LABELS = { width: 'Width', height: 'Height', depth: 'Depth', radius: 'Radius', detail: 'Smoothness', radiusTop: 'Top radius', radiusBottom: 'Bottom radius', tube: 'Thickness', length: 'Length', size: 'Size', text: 'Text', bevel: 'Rounded edges', segments: 'Detail', seed: 'Seed', scale: 'Feature size', island: 'Island shape' };

let fontPromise = null, loadedFont = null;
/** Load the 3D text font once (url differs between the editor and exported games). */
export function loadFont(url) {
  if (!fontPromise) fontPromise = fetch(url).then((r) => r.json()).then((j) => (loadedFont = new FontLoader().parse(j))).catch(() => null);
  return fontPromise;
}

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const csgCache = new Map();
export function makeGeometry(g = {}, ctx = {}) {
  const p = { ...(PRIMITIVES[g.kind]?.params || {}), ...(g.params || {}) };
  const n = (v, d, lo = 0.001, hi = 1e4) => { v = +v; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const seg = (v, d) => Math.round(n(v, d, 3, 256));
  switch (g.kind) {
    case 'box': return new THREE.BoxGeometry(n(p.width, 1), n(p.height, 1), n(p.depth, 1));
    case 'sphere': return new THREE.SphereGeometry(n(p.radius, 0.5), seg(p.detail, 32), Math.max(6, seg(p.detail, 32) >> 1));
    case 'cylinder': return new THREE.CylinderGeometry(n(p.radiusTop, 0.5, 0), n(p.radiusBottom, 0.5, 0), n(p.height, 1), seg(p.detail, 32));
    case 'cone': return new THREE.ConeGeometry(n(p.radius, 0.5), n(p.height, 1), seg(p.detail, 32));
    case 'pyramid': return new THREE.ConeGeometry(n(p.radius, 0.7), n(p.height, 1), 4).rotateY(Math.PI / 4);
    case 'torus': return new THREE.TorusGeometry(n(p.radius, 0.5), n(p.tube, 0.18), Math.max(8, seg(p.detail, 32) >> 1), seg(p.detail, 32));
    case 'capsule': return new THREE.CapsuleGeometry(n(p.radius, 0.35), n(p.length, 0.9, 0), 6, seg(p.detail, 16));
    case 'roundedBox': { const w = n(p.width, 1), h = n(p.height, 1), d = n(p.depth, 1); return new RoundedBoxGeometry(w, h, d, 4, Math.min(n(p.radius, 0.12), Math.min(w, h, d) / 2 - 0.001)); }
    case 'plane': return new THREE.PlaneGeometry(n(p.width, 10), n(p.depth, 10)).rotateX(-Math.PI / 2);
    case 'icosahedron': return new THREE.IcosahedronGeometry(n(p.radius, 0.6), Math.round(n(p.detail, 0, 0, 5)));
    case 'torusKnot': return new THREE.TorusKnotGeometry(n(p.radius, 0.4), n(p.tube, 0.12), seg(p.detail, 128), 12);
    case 'teapot': return new TeapotGeometry(n(p.size, 0.4), 8);
    case 'text': return textGeometry(p);
    case 'terrain': return terrainGeometry(p);
    case 'mesh': return toGeometry(decodeMesh(g), { shading: g.shading || 'auto', angle: g.angle ?? 35 });
    case 'surface': return toGeometry(surfaceMesh(g), { shading: g.shading || 'auto', angle: g.angle ?? 35 });
    case 'csg': {
      const key = JSON.stringify(g); if (csgCache.has(key)) return csgCache.get(key).clone();
      const a = { geometry: makeGeometry(g.a.geometry, ctx), matrix: new THREE.Matrix4().fromArray(g.a.matrix) };
      const b = { geometry: makeGeometry(g.b.geometry, ctx), matrix: new THREE.Matrix4().fromArray(g.b.matrix) };
      let out; try { out = csg(g.op, a, b, new THREE.Matrix4()); } catch (e) { console.warn(e); out = a.geometry.applyMatrix4(a.matrix); }
      if (csgCache.size > 40) csgCache.delete(csgCache.keys().next().value);
      csgCache.set(key, out); return out.clone();
    }
  }
  return new THREE.BoxGeometry(1, 1, 1);
}
/* ============================== Editable meshes and modifiers ============================== */
/** A short key that changes whenever a shape's geometry changes (mesh data is compared by its revision, not byte by byte). */
export function geometryKey(g) {
  if (!g) return '';
  if (g.kind !== 'mesh') return JSON.stringify(g, (k, v) => (v && v.kind === 'mesh' && typeof v.v === 'string' ? geometryKey(v) : v));
  const v = g.v || '', f = g.f || ''; let sample = '';
  for (let i = 0; i < 16; i++) sample += v.charCodeAt(Math.floor((i / 16) * v.length)) || 0;
  return `mesh:${g.rev || ''}:${v.length}:${f.length}:${g.shading || ''}:${g.angle ?? ''}:${sample}:${v.slice(-12)}:${f.slice(-12)}`;
}
/** The editable polygon mesh behind a shape, before modifiers. */
export function baseMesh(g = {}, ctx = {}) {
  if (g.kind === 'mesh') return decodeMesh(g);
  if (g.kind === 'surface') return surfaceMesh(g);
  const p = { ...(PRIMITIVES[g.kind]?.params || {}), ...(g.params || {}) };
  return meshFromPrimitive(g.kind, p) || meshFromGeometry(makeGeometry(g, ctx));
}
/** Geometry record for a mesh. Every change gets a new revision so viewers know to rebuild. */
export function meshGeometry(m, from = {}) { return { kind: 'mesh', ...encodeMesh(m), rev: Math.random().toString(36).slice(2, 10), shading: from.shading || 'auto', angle: from.angle ?? 35 }; }
export const activeModifiers = (rec) => (rec.modifiers || []).filter((x) => x && x.enabled !== false && MODIFIERS[x.type]);
/** Smooth preview: a shape shown (and rendered) rounded by subdividing it, while its simple cage stays what you edit.
 *  rec.smooth = { on, levels (1-3), cage }. Returns that setting when it applies, else null. */
export function smoothPreview(rec) {
  const s = rec?.smooth; if (!s?.on || rec.type !== 'mesh') return null;
  const k = rec.geometry?.kind; return k === 'text' || k === 'terrain' || k === 'plane' ? null : s;
}
/** The modifiers a shape is shown with: its own, then its smooth preview. */
export function shownModifiers(rec) {
  const mods = activeModifiers(rec); const s = smoothPreview(rec);
  return s ? [...mods, { type: 'subdivide', levels: Math.max(1, Math.min(3, Math.round(s.levels || 2))), smooth: true, preview: true }] : mods;
}
/** The mesh a shape shows: its base mesh with its modifiers applied (and its smooth preview, with preview: true). */
export function finalMesh(rec, ctx = {}, { preview = false } = {}) { const mods = preview ? shownModifiers(rec) : activeModifiers(rec); const base = baseMesh(rec.geometry || {}, ctx); return mods.length ? applyModifiers(base, mods) : base; }
const recGeoCache = new Map();
/** three.js geometry for a shape record, with its modifiers (cached: changing a color does not redo a smoothed mesh). */
/** Two records with the same key have exactly the same shape (games share or instance them). */
export function geometryCacheKey(rec) { return geometryKey(rec.geometry || {}) + '|' + JSON.stringify(shownModifiers(rec)); }
export function recordGeometry(rec, ctx = {}) {
  const g = rec.geometry || {}; const mods = shownModifiers(rec);
  if (g.kind !== 'mesh' && !mods.length) return makeGeometry(g, ctx);
  if (g.kind === 'text' && !loadedFont) return makeGeometry(g, ctx); // wait for the font before caching
  const key = geometryKey(g) + '|' + JSON.stringify(mods);
  const hit = recGeoCache.get(key); if (hit) { recGeoCache.delete(key); recGeoCache.set(key, hit); return hit.clone(); }
  const geo = toGeometry(finalMesh(rec, ctx, { preview: true }), { shading: g.shading || 'auto', angle: g.angle ?? 35 });
  recGeoCache.set(key, geo); if (recGeoCache.size > 24) { const old = recGeoCache.keys().next().value; recGeoCache.get(old).dispose(); recGeoCache.delete(old); }
  return geo.clone();
}
/** Does a shape follow joints (a skin) or have blend shapes? Those are built with weights and morph targets. */
export const isRigged = (rec) => rec?.type === 'mesh' && rec.geometry?.kind !== 'csg' && !!(rec.skin?.joints?.length || rec.shapes?.length);
/** The modifiers a skinned or blend-shaped shape can keep: ones that move points without adding or joining any. */
export const riggedModifiers = (rec) => shownModifiers(rec).filter((x) => x.type === 'subdivide' || KEEPS_POINTS.has(x.type));
const rigGeoCache = new Map();
export function riggedGeometry(rec, ctx = {}) {
  const g = rec.geometry || {}; const mods = riggedModifiers(rec);
  const key = geometryKey(g) + '|' + JSON.stringify(mods) + '|' + (rec.skin?.rev || '') + (rec.skin?.joints?.length || 0) + '|' + (rec.shapes || []).map((x) => x.name + ':' + (x.rev || '')).join(',');
  const hit = rigGeoCache.get(key); if (hit) { rigGeoCache.delete(key); rigGeoCache.set(key, hit); return hit.clone(); }
  const geo = rigGeometry(rec, baseMesh(g, ctx), mods, { shading: g.shading || 'auto', angle: g.angle ?? 35, ctx });
  rigGeoCache.set(key, geo); if (rigGeoCache.size > 12) { const old = rigGeoCache.keys().next().value; rigGeoCache.get(old).dispose(); rigGeoCache.delete(old); }
  return geo.clone();
}
/** Blend shape amounts from the record (keys, when there are any, replace them in applyAnimated). */
export function applyShapeWeights(o, rec) {
  const d = o.morphTargetDictionary; if (!d) return; const w = rec.shapeW || {};
  for (const [name, i] of Object.entries(d)) o.morphTargetInfluences[i] = +w[name] || 0;
}
/** The same shape with its modifiers made permanent (for combining shapes or before editing every detail). */
export function bakedGeometry(rec, ctx = {}) { return meshGeometry(finalMesh(rec, ctx), rec.geometry?.kind === 'mesh' ? rec.geometry : {}); }

function textGeometry(p) {
  const text = String(p.text ?? 'Text').slice(0, 200) || ' ';
  if (!loadedFont) { const g = new THREE.BoxGeometry(Math.max(0.3, text.length * p.size * 0.6), p.size, p.depth); g.userData.placeholder = true; return g; }
  const g = new TextGeometry(text, { font: loadedFont, size: p.size, depth: p.depth, curveSegments: 6, bevelEnabled: !!p.bevel, bevelThickness: p.depth * 0.15, bevelSize: p.size * 0.025, bevelSegments: 3 });
  g.center(); return g;
}
export function terrainHeights(p) {
  const size = +p.size || 40, seg = Math.max(8, Math.min(256, Math.round(+p.segments || 128))), amp = +p.height || 5, sc = +p.scale || 0.045;
  const noise = new SimplexNoise({ random: mulberry32((+p.seed || 1) * 9973) }); const N = seg + 1; const data = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i / seg - 0.5) * size, z = (j / seg - 0.5) * size; let h = 0, a = 1, f = sc, norm = 0;
    for (let o = 0; o < 5; o++) { h += noise.noise(x * f, z * f) * a; norm += a; a *= 0.5; f *= 2.03; }
    h /= norm;
    if (p.island) { const d = Math.min(1, Math.hypot(x, z) / (size * 0.5)); h = h * 0.6 + 0.4 - d * d * 1.3; }
    data[j * N + i] = h * amp;
  }
  return { size, seg, data };
}
function terrainGeometry(p) {
  const hf = terrainHeights(p); const g = new THREE.PlaneGeometry(hf.size, hf.size, hf.seg, hf.seg).rotateX(-Math.PI / 2);
  const pos = g.attributes.position; const col = new Float32Array(pos.count * 3); const c = new THREE.Color(); const amp = Math.max(0.001, +p.height || 5);
  const stops = [[-1, '#2a5d8f'], [-0.05, '#3f7fb5'], [0.02, '#d8c68f'], [0.12, '#6aa84f'], [0.45, '#3f7d35'], [0.65, '#7d7468'], [0.85, '#f2f2f2']];
  for (let i = 0; i < pos.count; i++) {
    // PlaneGeometry vertex order is row-major from -z to +z after rotation, matching our grid.
    const h = hf.data[i]; pos.setY(i, h); const t = h / amp;
    let k = 0; while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
    const [t0, c0] = stops[k], [t1, c1] = stops[k + 1]; c.set(c0).lerp(new THREE.Color(c1), Math.min(1, Math.max(0, (t - t0) / (t1 - t0))));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); g.userData.heightfield = hf; return g;
}

/* ============================== Materials ============================== */
export const MATERIAL_PRESETS = {
  plastic: { label: 'Plastic', color: '#e5484d', metalness: 0, roughness: 0.4 },
  matte: { label: 'Matte clay', color: '#d9d4cc', metalness: 0, roughness: 0.95 },
  chrome: { label: 'Chrome', color: '#f2f4f7', metalness: 1, roughness: 0.06 },
  gold: { label: 'Gold', color: '#ffc95c', metalness: 1, roughness: 0.25 },
  copper: { label: 'Copper', color: '#e08a5f', metalness: 1, roughness: 0.3 },
  steel: { label: 'Brushed steel', color: '#b8bec7', metalness: 1, roughness: 0.42 },
  glass: { label: 'Glass', color: '#ffffff', metalness: 0, roughness: 0.03, transmission: 1, thickness: 0.6 },
  rubber: { label: 'Rubber', color: '#25292f', metalness: 0, roughness: 0.92 },
  wood: { label: 'Wood', color: '#a06b3c', metalness: 0, roughness: 0.7, pattern: 'wood' },
  stone: { label: 'Stone', color: '#8d9095', metalness: 0, roughness: 0.9, pattern: 'noise' },
  bricks: { label: 'Bricks', color: '#a4533c', metalness: 0, roughness: 0.85, pattern: 'bricks' },
  checker: { label: 'Checker floor', color: '#e8e8e8', metalness: 0, roughness: 0.6, pattern: 'checker', repeat: 4 },
  grid: { label: 'Grid floor', color: '#2a3140', metalness: 0, roughness: 0.8, pattern: 'grid', repeat: 4 },
  grass: { label: 'Grass', color: '#4f9a35', metalness: 0, roughness: 0.95, pattern: 'noise' },
  neon: { label: 'Neon glow', color: '#ff3cac', emissive: '#ff3cac', emissiveIntensity: 2.5, metalness: 0, roughness: 0.4 },
  carpaint: { label: 'Car paint', color: '#1f5fbf', metalness: 0.55, roughness: 0.25, clearcoat: 1 },
  water: { label: 'Water', color: '#2f8fc9', metalness: 0, roughness: 0.05, opacity: 0.86 },
  ice: { label: 'Ice', color: '#cfe8ff', metalness: 0, roughness: 0.15, transmission: 0.5, thickness: 0.8 },
  concrete: { label: 'Concrete', color: '#9b9a95', metalness: 0, roughness: 0.95, pattern: 'noise' },
  asphalt: { label: 'Asphalt', color: '#3b3c3f', metalness: 0, roughness: 0.92, pattern: 'noise', repeat: 3 },
  velvet: { label: 'Velvet', color: '#6e1a36', metalness: 0, roughness: 0.9, sheen: 1, sheenColor: '#ff9cbf', sheenRoughness: 0.35 },
  aluminum: { label: 'Brushed aluminum', color: '#d6dae0', metalness: 1, roughness: 0.32, anisotropy: 0.8 },
  mirror: { label: 'Mirror', color: '#ffffff', metalness: 1, roughness: 0 },
  frosted: { label: 'Frosted glass', color: '#ffffff', metalness: 0, roughness: 0.45, transmission: 1, thickness: 0.5 },
  bottle: { label: 'Bottle glass', color: '#ffffff', metalness: 0, roughness: 0.04, transmission: 1, thickness: 0.6, tint: '#3fae6e', tintDistance: 2 },
  diamond: { label: 'Diamond', color: '#ffffff', metalness: 0, roughness: 0, transmission: 1, thickness: 1, ior: 2.42, dispersion: 0.6 },
  ceramic: { label: 'Glazed ceramic', color: '#f3efe7', metalness: 0, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.04 },
  bubble: { label: 'Soap film', color: '#ffffff', metalness: 0, roughness: 0.02, transmission: 1, thickness: 0.02, iridescence: 1, iridescenceThickness: 650 },
};
/** Load a material's pictures (any it has) before using it once, for previews. Resolves after at most `ms`. */
export function whenMaterialReady(m = {}, ctx = {}, ms = 2500) {
  const ids = [...new Set(Object.values(materialMaps(m)))]; if (!ids.length) return Promise.resolve();
  return Promise.race([Promise.all(ids.map((id) => new Promise((res) => { const t = mapTexture(id, ctx, {}, () => res()); t.dispose(); }))), new Promise((res) => setTimeout(res, ms))]);
}
const PATTERN_CACHE = new Map();
function patternTexture(kind, color) {
  const key = kind + color; if (PATTERN_CACHE.has(key)) return PATTERN_CACHE.get(key);
  const S = 256; const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const base = new THREE.Color(color); const hex = (k) => '#' + base.clone().multiplyScalar(k).getHexString();
  if (kind === 'checker') { x.fillStyle = hex(1); x.fillRect(0, 0, S, S); x.fillStyle = hex(0.55); x.fillRect(0, 0, S / 2, S / 2); x.fillRect(S / 2, S / 2, S / 2, S / 2); }
  else if (kind === 'grid') { x.fillStyle = hex(1); x.fillRect(0, 0, S, S); x.strokeStyle = '#' + base.clone().lerp(new THREE.Color('#ffffff'), 0.35).getHexString(); x.lineWidth = 3; x.strokeRect(1.5, 1.5, S - 3, S - 3); x.lineWidth = 1; x.globalAlpha = 0.5; for (let i = 1; i < 4; i++) { x.beginPath(); x.moveTo((i * S) / 4, 0); x.lineTo((i * S) / 4, S); x.moveTo(0, (i * S) / 4); x.lineTo(S, (i * S) / 4); x.stroke(); } }
  else if (kind === 'bricks') { x.fillStyle = '#c9c2b8'; x.fillRect(0, 0, S, S); const bh = S / 8; for (let r = 0; r < 8; r++) for (let k = -1; k < 4; k++) { const off = r % 2 ? S / 8 : 0; x.fillStyle = hex(0.8 + Math.random() * 0.35); x.fillRect(k * (S / 4) + off + 3, r * bh + 3, S / 4 - 6, bh - 6); } }
  else if (kind === 'wood') { for (let y = 0; y < S; y++) { const t = Math.sin(y * 0.15 + Math.sin(y * 0.031) * 4) * 0.5 + 0.5; x.fillStyle = hex(0.75 + t * 0.35); x.fillRect(0, y, S, 1); } x.globalAlpha = 0.08; for (let i = 0; i < 400; i++) { x.fillStyle = '#000'; x.fillRect(Math.random() * S, Math.random() * S, 30 + Math.random() * 60, 1); } }
  else { const img = x.createImageData(S, S); const noise = new SimplexNoise({ random: mulberry32(42) }); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { let v = 0, a = 0.5, f = 1 / 32; for (let o = 0; o < 4; o++) { v += a * noise.noise(i * f, j * f); a *= 0.5; f *= 2; } const k = 0.82 + v * 0.35; const o4 = (j * S + i) * 4; img.data[o4] = Math.min(255, base.r * 255 * k); img.data[o4 + 1] = Math.min(255, base.g * 255 * k); img.data[o4 + 2] = Math.min(255, base.b * 255 * k); img.data[o4 + 3] = 255; } x.putImageData(img, 0, 0); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  PATTERN_CACHE.set(key, t); return t;
}
/* One decoded image per picture asset, shared by every texture made from it (the GPU keeps one copy per color space). */
const texSources = new Map(); // assetId -> { source, ready, waiting: [fn] }
/** A texture of an image asset with its own placement. onReady(texture, late) runs at once if the image is
 *  already loaded (late = false), or when it arrives (late = true): a map is only put on a material with its picture. */
export function mapTexture(assetId, ctx, { linear = false, repeat = [1, 1], offset = [0, 0], rotation = 0 } = {}, onReady) {
  let e = texSources.get(assetId);
  if (!e) {
    e = { source: new THREE.Source(null), ready: false, waiting: [] }; texSources.set(assetId, e); const entry = e;
    Promise.resolve(ctx.getAssetURL?.(assetId)).then((url) => {
      if (!url) { texSources.delete(assetId); return; }
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { entry.source.data = img; entry.ready = true; const w = entry.waiting; entry.waiting = []; w.forEach((f) => f()); };
      img.onerror = () => texSources.delete(assetId); img.src = url;
    }, () => texSources.delete(assetId));
  }
  const t = new THREE.Texture(); t.source = e.source; t.colorSpace = linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.set(+repeat[0] || 1, +repeat[1] || 1); t.offset.set(+offset[0] || 0, +offset[1] || 0);
  t.center.set(0.5, 0.5); t.rotation = (+rotation || 0) * DEG;
  const done = (late) => { t.needsUpdate = true; onReady?.(t, late); };
  if (e.ready) done(false); else e.waiting.push(() => done(true));
  return t;
}
/** Forget a picture (after it was replaced) so materials load it again. */
export function forgetTexture(assetId) { texSources.delete(assetId); hdrCache.delete(assetId); }
/** The image maps a material uses: { color, normal, roughness, metalness, ao, height, emissive, opacity } (asset ids). */
export const materialMaps = (m = {}) => { const maps = { ...(m.maps || {}) }; if (m.map && !maps.color) maps.color = m.map; for (const k of Object.keys(maps)) if (!maps[k]) delete maps[k]; return maps; };
/** Values that need the physical material (cloth sheen, rainbow films, brushed metal, tinted glass and the like). */
const PHYSICAL_KEYS = ['transmission', 'clearcoat', 'sheen', 'iridescence', 'anisotropy', 'dispersion'];
const GLOSS_CHUNK = () => THREE.ShaderChunk.roughnessmap_fragment.replace('roughnessFactor *= texelRoughness.g;', 'roughnessFactor *= 1.0 - texelRoughness.g;');

export function makeMaterial(m = {}, ctx = {}, opts = {}) {
  const preset = MATERIAL_PRESETS[m.preset] || {}; const s = { ...preset, ...m };
  const water = m.preset === 'water'; // moving water (waves, sky reflections) instead of see-through glass
  const maps = water ? {} : materialMaps(s);
  const physical = !water && (PHYSICAL_KEYS.some((k) => s[k] > 0) || s.specular != null || !!s.tint);
  const mat = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
    color: new THREE.Color(s.color || '#cccccc'), metalness: s.metalness ?? 0, roughness: s.roughness ?? 0.5,
    emissive: new THREE.Color(s.emissive || '#000000'), emissiveIntensity: s.emissiveIntensity ?? (s.emissive ? 1 : 0),
    wireframe: !!s.wireframe, flatShading: !!s.flat, side: s.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: !!opts.vertexColors && !maps.color,
  });
  if (physical) {
    mat.transmission = s.transmission || 0; mat.thickness = s.thickness ?? 0.5; mat.ior = s.ior ?? 1.45; mat.clearcoat = s.clearcoat || 0; mat.clearcoatRoughness = s.clearcoatRoughness ?? 0.1;
    if (s.sheen > 0) { mat.sheen = s.sheen; mat.sheenColor.set(s.sheenColor || '#ffffff'); mat.sheenRoughness = s.sheenRoughness ?? 0.6; } // cloth and velvet
    if (s.specular != null) { mat.specularIntensity = s.specular; mat.specularColor.set(s.specularColor || '#ffffff'); }
    if (s.iridescence > 0) { mat.iridescence = s.iridescence; mat.iridescenceIOR = s.iridescenceIOR ?? 1.3; mat.iridescenceThicknessRange = [100, s.iridescenceThickness ?? 400]; } // soap bubbles, oil films
    if (s.anisotropy > 0) { mat.anisotropy = s.anisotropy; mat.anisotropyRotation = (s.anisotropyRotation || 0) * DEG; } // brushed metal
    if (s.tint) { mat.attenuationColor.set(s.tint); mat.attenuationDistance = s.tintDistance ?? 0.5; } // tinted glass and liquids
    if (s.dispersion > 0) mat.dispersion = s.dispersion; // glass that splits light into colors
  }
  const opacity = s.opacity ?? 1; if (opacity < 1) { mat.transparent = true; mat.opacity = opacity; mat.depthWrite = opacity > 0.6; }
  // Image maps share one image per picture; each material has its own repeat, offset and turn.
  const uv = s.uv || {}; const r0 = Array.isArray(uv.repeat) ? uv.repeat : [+uv.repeat || +s.repeat || 1, +uv.repeat || +s.repeat || 1];
  const place = { repeat: r0, offset: uv.offset || [0, 0], rotation: uv.rotation || 0 };
  const use = (key, prop, linear, after) => { if (maps[key]) mapTexture(maps[key], ctx, { linear, ...place }, (t, late) => { mat[prop] = t; after?.(t); if (late) { mat.needsUpdate = true; ctx.onAsync?.(); } }); };
  use('color', 'map', false, () => mat.color.set(s.tintMap ? s.color || '#ffffff' : '#ffffff'));
  use('normal', 'normalMap', true, () => { const k = s.normalStrength ?? 1; mat.normalScale.set(k, s.normalFlipY ? -k : k); });
  use('roughness', 'roughnessMap', true);
  use('metalness', 'metalnessMap', true);
  use('ao', 'aoMap', true, () => { mat.aoMapIntensity = s.aoStrength ?? 1; });
  if (s.heightMode === 'displace') use('height', 'displacementMap', true, () => { const a = s.heightAmount ?? 0.05; mat.displacementScale = a; mat.displacementBias = -a / 2; });
  else use('height', 'bumpMap', true, () => { mat.bumpScale = s.heightAmount ?? 1; });
  use('emissive', 'emissiveMap', false, () => { if (!s.emissive || s.emissive === '#000000') mat.emissive.set('#ffffff'); mat.emissiveIntensity = s.emissiveIntensity || 1; });
  use('opacity', 'alphaMap', true, () => { if (s.cutout === false) { mat.transparent = true; mat.depthWrite = false; } else mat.alphaTest = 0.5; }); // leaves and fences are cut out cleanly
  if (s.gloss && maps.roughness) { mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', GLOSS_CHUNK()); }; mat.customProgramCacheKey = () => 'gloss'; } // a gloss map is roughness the other way round
  if (!maps.color && s.pattern && !water) { const t = patternTexture(s.pattern, s.color || '#cccccc').clone(); t.repeat.set(r0[0], r0[1]); t.needsUpdate = true; mat.map = t; mat.color.set('#ffffff'); }
  if (water) makeWater(mat, s);
  return mat;
}

/* ============================== Lights & objects ============================== */
/** The color a light shines with: its temperature when it has one, else its color. */
export const lightColor = (l = {}) => (l.kelvin ? kelvinColor(l.kelvin) : new THREE.Color(l.color || '#ffffff'));
/* Area lights need lookup tables from the render extras; they load the first time a scene has one. */
let areaLib = null;
/** HDR/EXR loaders and soft-light tables: the game copy when an exported game carries it, else the module. */
const renderExtras = () => (globalThis.__TX ? Promise.resolve(globalThis.__TX) : import('../../../vendor/three/render-extras.js'));
export function loadAreaLights() { areaLib ||= renderExtras().then((X) => { X.RectAreaLightUniformsLib.init(); areaLib.done = true; }); return areaLib; }
export const sceneHasAreaLights = (doc) => !!doc?.objects?.some((o) => o.type === 'light' && o.light?.kind === 'area');

export function makeLight(l = {}, ctx = {}) {
  const color = lightColor(l); const k = { point: 20, spot: 40, area: 12, hemisphere: 1, ambient: 1 }[l.kind] ?? 2; const I = (l.intensity ?? 1) * k; let o;
  switch (l.kind) {
    case 'area': { // a glowing panel or disc: soft light and soft shadows (fully in the photoreal renderer)
      const w = Math.max(0.01, +l.width || 1.5), hh = Math.max(0.01, +(l.round ? l.width : l.height) || 1);
      o = new THREE.RectAreaLight(color, I, w, hh); o.userData.round = !!l.round; o.isCircular = !!l.round; // a disc in the photoreal renderer
      if (!areaLib?.done) loadAreaLights().then(() => ctx.onAsync?.(o));
      break;
    }
    case 'point': o = new THREE.PointLight(color, I, l.distance ?? 0, 2); break;
    case 'spot': o = new THREE.SpotLight(color, I, l.distance ?? 0, (l.angle ?? 35) * DEG, l.penumbra ?? 0.35, 2); o.radius = Math.max(0, l.size ?? 0.05); break; // radius: the bulb's size, for soft shadows in the photoreal renderer
    case 'hemisphere': o = new THREE.HemisphereLight(color, new THREE.Color(l.groundColor || '#3a3027'), I); break;
    case 'ambient': o = new THREE.AmbientLight(color, I); break;
    default: o = new THREE.DirectionalLight(color, I);
  }
  o.userData.intensityScale = k; // animated brightness uses the same scale
  if (o.shadow && l.castShadow !== false && l.kind !== 'hemisphere' && l.kind !== 'ambient') {
    o.castShadow = true; o.shadow.mapSize.set(2048, 2048); o.shadow.bias = -0.0004; o.shadow.normalBias = 0.03;
    if (o.isDirectionalLight) { const r = l.shadowArea ?? 25; Object.assign(o.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 0.5, far: 200 }); }
  }
  if (o.target) o.target.position.fromArray(l.target || [0, 0, 0]);
  return o;
}

export function applyTransform(o, rec) {
  o.position.fromArray(rec.position || [0, 0, 0]);
  const r = rec.rotation || [0, 0, 0]; o.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
  o.scale.fromArray(rec.scale || [1, 1, 1]);
}

const CAGE_MAT = new THREE.LineBasicMaterial({ color: 0x9aa4b4, transparent: true, opacity: 0.55, depthTest: true });
/** The edges of a smoothed shape's cage (its mesh before smoothing), drawn over it in the editor only. */
function cageLines(rec, ctx) {
  const mods = activeModifiers(rec); let m = baseMesh(rec.geometry || {}, ctx); if (mods.length) m = applyModifiers(m, mods);
  const pos = []; const seen = new Set();
  for (const f of m.f) for (let i = 0; i < f.length; i++) {
    const a = f[i], b = f[(i + 1) % f.length]; const k = a < b ? a * 4194304 + b : b * 4194304 + a; if (seen.has(k)) continue; seen.add(k);
    pos.push(...m.v[a], ...m.v[b]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const l = new THREE.LineSegments(g, CAGE_MAT); l.userData = { helper: true, cage: true }; l.raycast = () => {}; l.renderOrder = 2; return l;
}

/** Build a three.js object for a record. ctx: { getAssetURL(id) -> url|Promise<url>, onAsync(), cages: false to leave out smooth-preview cages, particles(rec): makes particle effects (else game particles) } */
export function buildObject(rec, ctx = {}) {
  let o;
  if (rec.type === 'mesh') {
    const rigged = isRigged(rec); const geo = rigged ? riggedGeometry(rec, ctx) : recordGeometry(rec, ctx);
    const mat = makeMaterial(rec.material, ctx, { vertexColors: !!geo.attributes.color });
    o = rigged && rec.skin?.joints?.length && geo.attributes.skinIndex ? makeSkinned(geo, mat, rec) : new THREE.Mesh(geo, mat);
    if (geo.morphAttributes.position?.length) { o.updateMorphTargets(); applyShapeWeights(o, rec); }
    o.castShadow = rec.castShadow !== false; o.receiveShadow = rec.receiveShadow !== false;
    if (smoothPreview(rec)?.cage && ctx.cages !== false && !o.isSkinnedMesh) o.add(cageLines(rec, ctx));
  } else if (rec.type === 'curve') o = buildCurve(rec, ctx);
  else if (rec.type === 'light') o = makeLight(rec.light, ctx);
  else if (rec.type === 'camera') { o = new THREE.PerspectiveCamera(rec.camera?.fov || 60, 16 / 9, 0.1, 2000); if (rec.camera?.focus != null) o.userData.focus = rec.camera.focus; }
  else if (rec.type === 'character') o = buildCharacter(rec);
  else if (rec.type === 'particles') o = ctx.particles?.(rec) || new Emitter(rec.particles || {}); // the 3D app works film particles out along the timeline (particle-sim.js); games use these
  else if (rec.type === 'field') o = new THREE.Group(); // a force field: it pushes film particles (particle-sim.js); the editor shows its handle
  else if (rec.type === 'scatter') o = new THREE.Group(); // its copies are made by syncScatters (scatter.js), once the surface and sources are built
  else if (rec.type === 'sprite') o = buildSprite(rec, ctx);
  else if (rec.type === 'tilemap') o = buildTilemap(rec, ctx);
  else if (RIG_TYPES.has(rec.type)) o = buildRigObject(rec);
  else if (rec.type === 'model') {
    o = new THREE.Group();
    loadModel(rec.model || {}, ctx).then(async (m) => {
      if (!m) return;
      const c = rec.clips || {}; const inPlace = c.inPlace !== false; const own = m.userData.animations || [];
      if (inPlace) own.forEach((clip) => keepInPlace(clip, m)); // before it joins the scene: "up" is the model's own
      o.add(m);
      if (rec.material?.override) m.traverse((x) => { if (x.isMesh) x.material = makeMaterial(rec.material, ctx); });
      m.traverse((x) => { if (x.isMesh) { x.castShadow = rec.castShadow !== false; x.receiveShadow = rec.receiveShadow !== false; } });
      const extra = [];
      for (const x of c.extra || []) { const f = await clipFile(x.assetId, ctx); if (f) extra.push(...fitClips(f.clips, m, { source: f.rest, inPlace, title: x.name || fileTitle(f.name) }).clips); }
      o.userData.animations = nameClips([...nameClips(own, { title: fileTitle(rec.model?.name || '') }), ...extra], { names: c.names || {} });
      o.userData.modelLoaded = true;
      ctx.onAsync?.(o);
    }).catch((e) => console.warn('Model failed to load', e));
  } else o = new THREE.Group();
  o.name = rec.name || ''; o.userData.id = rec.id; o.userData.rec = rec;
  applyTransform(o, rec); o.visible = rec.visible !== false;
  if (o.isRectAreaLight) aimAreaLight(o, rec);
  return o;
}
/** Area lights face what they aim at (or keep their own turn when they aim at nothing). */
export function aimAreaLight(o, rec) {
  const t = rec?.light?.target; if (!t || rec.light.aim === false) return;
  o.updateMatrixWorld(); const w = new THREE.Vector3().fromArray(t); if (o.parent) o.parent.updateMatrixWorld();
  if (w.distanceToSquared(o.getWorldPosition(new THREE.Vector3())) > 1e-8) o.lookAt(w);
}

const modelBytes = new Map();
export async function loadModel(model, ctx) {
  if (!model.assetId) return null;
  if (!modelBytes.has(model.assetId)) modelBytes.set(model.assetId, Promise.resolve(ctx.getAssetURL?.(model.assetId)).then((url) => (url ? fetch(url).then((r) => r.arrayBuffer()) : null)));
  const buf = await modelBytes.get(model.assetId); if (!buf) return null;
  const fmt = String(model.format || 'glb').toLowerCase();
  const fallback = () => new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.55 });
  if (fmt === 'obj') { const g = new OBJLoader().parse(new TextDecoder().decode(buf)); g.traverse((m) => { if (m.isMesh) m.material = fallback(); }); return g; }
  if (fmt === 'stl') { const geo = new STLLoader().parse(buf); geo.computeVertexNormals(); geo.center(); return new THREE.Mesh(geo, fallback()); }
  // Parse fresh each time (instead of cloning) so skinned characters keep working skeletons.
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(buf.slice(0), '', res, rej));
  gltf.scene.traverse((o) => { if (o.isPoints && o.material?.size === 1) o.material.size = 2; }); // point clouds (scans): glTF draws single pixels, two read better
  gltf.scene.userData.animations = gltf.animations || []; return gltf.scene;
}
/** A file whose animations a model borrows (same skeleton): read once, shared by every model that uses it. */
const clipFiles = new Map();
export function clipFile(assetId, ctx) {
  if (!assetId) return Promise.resolve(null);
  if (!clipFiles.has(assetId)) {
    clipFiles.set(assetId, Promise.resolve(ctx.getAssetURL?.(assetId)).then((url) => (url ? fetch(url).then((r) => r.arrayBuffer()) : null))
      .then((buf) => (buf ? new Promise((res, rej) => new GLTFLoader().parse(buf.slice(0), '', res, rej)) : null))
      .then((g) => (g ? { clips: g.animations || [], rest: restPose(g.scene), name: ctx.getAssetName?.(assetId) || '' } : null))
      .catch((e) => { console.warn('Animation file failed to load', e); return null; }));
  }
  return clipFiles.get(assetId);
}

/* ============================== Environments ============================== */
export const ENV_PRESETS = {
  studio: { label: 'Studio', background: '#262a31', env: 'room', envIntensity: 0.9, exposure: 1 },
  softbox: { label: 'Softbox studio', background: '#2b2e34', proc: 'softbox', envIntensity: 1, exposure: 1 },
  hdri: { label: 'HDRI image', background: '#1e2229', hdri: true, envIntensity: 1, exposure: 1 },
  daylight: { label: 'Daylight', sky: { elevation: 42, azimuth: 150, turbidity: 2, rayleigh: 1.2 }, envIntensity: 0.9, exposure: 0.85 },
  sunset: { label: 'Sunset', sky: { elevation: 3, azimuth: 205, turbidity: 8, rayleigh: 2.5 }, envIntensity: 0.8, exposure: 0.75, fog: 0.006, fogColor: '#e8a37a' },
  night: { label: 'Night', background: '#070a12', env: 'room', envIntensity: 0.12, exposure: 1.1, fog: 0.018, fogColor: '#070a12', stars: true },
  white: { label: 'Bright white', background: '#f2f3f5', env: 'room', envIntensity: 1.1, exposure: 1 },
  space: { label: 'Space', background: '#000000', env: 'none', envIntensity: 0, exposure: 1, stars: true },
  color: { label: 'Plain color', background: '#1d2026', env: 'room', envIntensity: 0.6, exposure: 1 },
};
export const DEFAULT_SETTINGS = { env: 'studio', background: null, exposure: 1, bloom: 0, shadows: true, fog: null, gravity: -9.81, relayUrl: '', playerName: 'Player' };
/** How bright light is turned into screen colors. Filmic is the classic movie look; Soft film keeps bright colors; Neutral changes colors least. */
export const TONE_MAPPINGS = {
  filmic: { label: 'Filmic', value: THREE.ACESFilmicToneMapping },
  soft: { label: 'Soft film', value: THREE.AgXToneMapping },
  neutral: { label: 'Neutral', value: THREE.NeutralToneMapping },
  none: { label: 'None (exact colors)', value: THREE.NoToneMapping }, // 2D games: pixel art keeps its colors
};
/** Haze (0–1) when a scene with a sky does not choose: a little, so far-off things fade into the sky like outdoors. */
export const AUTO_HAZE = 0.3;
const HAZE_DENSITY = 0.012; // fog density at haze 1

/**
 * The color of the sky along the horizon, measured by drawing the sky in a ring of small views (in linear light,
 * so it can be brighter than white). Haze fades far-off things into this color, so they meet the sky without a seam.
 */
function horizonColor(renderer, skyScene) {
  try {
    if (!renderer.capabilities.isWebGL2 || !renderer.extensions.has('EXT_color_buffer_float')) return null;
    const W = 8, H = 2, rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false });
    const cam = new THREE.PerspectiveCamera(6, 7, 1, 20000); const px = new Float32Array(W * H * 4); let r = 0, g = 0, b = 0, n = 0;
    const prev = renderer.getRenderTarget(), tm = renderer.toneMapping;
    for (let i = 0; i < 7; i++) {
      cam.rotation.set(0.035, (i / 7) * Math.PI * 2, 0, 'YXZ'); cam.updateMatrixWorld();
      renderer.setRenderTarget(rt); renderer.render(skyScene, cam); renderer.readRenderTargetPixels(rt, 0, 0, W, H, px);
      for (let k = 0; k < W * H; k++) { const x = px[k * 4], y = px[k * 4 + 1], z = px[k * 4 + 2]; if (Number.isFinite(x + y + z)) { r += x; g += y; b += z; n++; } }
    }
    renderer.setRenderTarget(prev); renderer.toneMapping = tm; rt.dispose();
    if (!n || r + g + b < 1e-4) return null;
    return new THREE.Color(r / n, g / n, b / n);
  } catch { return null; }
}

/** Where the sun is at a time of day (hours, 0–24): it rises in the east at 6, is highest at noon and sets at 18. */
export function sunAt(hours) {
  const t = ((hours % 24) + 24) % 24; const a = ((t - 6) / 24) * Math.PI * 2;
  return { elevation: 62 * Math.sin(a), azimuth: 90 + ((t - 6) / 12) * 180 };
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Sky look for a sun elevation: hazy and orange near the horizon, clear and blue high up. */
function skyFor(elevation) {
  const k = smooth(2, 25, elevation);
  return { turbidity: 8 + (2 - 8) * k, rayleigh: 2.5 + (1.2 - 2.5) * k, exposure: elevation < -2 ? 1.1 : 0.75 + 0.1 * k, envIntensity: 0.12 + 0.78 * smooth(-6, 10, elevation),
    fogColor: new THREE.Color('#0b1020').lerp(new THREE.Color('#e8a37a'), smooth(-8, 0, elevation)).lerp(new THREE.Color('#bcd7f2'), k), stars: 1 - smooth(-10, -1, elevation) };
}

/**
 * The sun itself, a bright disc with a soft halo: the blurred sky image used as the background loses it. It is drawn
 * first and writes no depth, so everything in the world covers it, and it stays at the same spot in the sky however
 * far the camera travels.
 */
function makeSunDisc() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(1, 0.95, 0.85) }, power: { value: 12 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 color; uniform float power; varying vec2 vUv; void main() { float r = length(vUv); float core = smoothstep(0.27, 0.22, r); float halo = pow(max(0.0, 1.0 - r), 3.0); gl_FragColor = vec4(color * (core * power + halo * 1.2), 1.0); }',
    blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false, toneMapped: true,
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  disc.frustumCulled = false; disc.renderOrder = -1000; disc.castShadow = disc.receiveShadow = false; disc.raycast = () => {}; // clicks go through the sky
  disc.userData.envHelper = true; disc.userData.sunDisc = true; disc.userData.dir = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Vector3();
  disc.onBeforeRender = (r, sc, cam) => { // follow the camera: the sun is infinitely far away
    const d = cam.far * 0.5; cam.getWorldPosition(tmp); disc.position.copy(tmp).addScaledVector(disc.userData.dir, d);
    disc.scale.setScalar(d * 0.11); disc.quaternion.copy(cam.quaternion); disc.updateMatrixWorld(); disc.modelViewMatrix.multiplyMatrices(cam.matrixWorldInverse, disc.matrixWorld);
  };
  return disc;
}
const SUN_WARM = new THREE.Color(1, 0.55, 0.28), SUN_WHITE = new THREE.Color(1, 0.95, 0.86);
function placeSun(disc, sun) {
  if (!disc) return; disc.userData.dir.copy(sun.dir); disc.visible = sun.elevation > -2;
  const k = smooth(-1, 14, sun.elevation); disc.material.uniforms.color.value.copy(SUN_WARM).lerp(SUN_WHITE, k).multiplyScalar(0.35 + 0.65 * smooth(-2, 4, sun.elevation));
}

/**
 * Applies environment settings to a scene. Returns { settings, sun: { dir, elevation }, setTime(hours), dispose() }.
 * A sky environment with settings.timeOfDay (hours) puts the sun where it is at that time; setTime moves it later.
 */
/* ---------- Image-based lighting: HDR, EXR or panorama pictures light the scene and can be its background ---------- */
const hdrCache = new Map(); // assetId -> { tex, promise }
/** kind: 'hdr' | 'exr' | 'image' (a JPEG or PNG panorama). Loads once; later calls get the same entry. */
export function hdriTexture(assetId, ctx = {}, kind = 'hdr') {
  let e = hdrCache.get(assetId); if (e) return e;
  e = { tex: null, promise: null }; hdrCache.set(assetId, e); const entry = e;
  e.promise = (async () => {
    const url = await ctx.getAssetURL?.(assetId); if (!url) throw new Error('The lighting image is missing from the project.');
    let tex;
    if (kind === 'image') { tex = await new THREE.TextureLoader().loadAsync(url); tex.colorSpace = THREE.SRGBColorSpace; }
    else { const X = await renderExtras(); const L = kind === 'exr' ? new X.EXRLoader() : new X.RGBELoader(); L.setDataType(THREE.HalfFloatType); tex = await L.loadAsync(url); }
    tex.mapping = THREE.EquirectangularReflectionMapping; entry.tex = tex; return tex;
  })();
  e.promise.catch(() => hdrCache.delete(assetId));
  return e;
}
/** Where a loaded HDR picture is brightest (its sun or main lamp): { dir: [x, y, z] toward the light, color, strength }. */
export function hdriSun(assetId, rotationDeg = 0) {
  const tex = hdrCache.get(assetId)?.tex; const img = tex?.image; if (!img?.data || !img.width) return null;
  const { width: w, height: hgt, data } = img; const ch = Math.round(data.length / (w * hgt)) || 4; const half = data instanceof Uint16Array;
  const f = half ? THREE.DataUtils.fromHalfFloat : (x) => x; const lum = (i) => 0.2126 * f(data[i]) + 0.7152 * f(data[i + 1]) + 0.0722 * f(data[i + 2]);
  const step = Math.max(1, Math.floor(w / 1024)); let best = -1, bx = 0, by = 0, sum = 0, n = 0;
  for (let y = 0; y < hgt; y += step) for (let x = 0; x < w; x += step) { const L = lum((y * w + x) * ch); sum += L; n++; if (L > best) { best = L; bx = x; by = y; } }
  // The middle of the bright spot (a sun is a disc, not a pixel) and its color, from the pixels around the peak.
  const c = [0, 0, 0]; let cx = 0, cy = 0, cw = 0; const rad = Math.max(3, Math.round(w / 36));
  for (let y = Math.max(0, by - rad); y <= Math.min(hgt - 1, by + rad); y++) for (let dx = -rad; dx <= rad; dx++) {
    const i = (y * w + ((bx + dx + w) % w)) * ch; const L = lum(i); if (L < best * 0.5) continue;
    cx += dx * L; cy += y * L; cw += L; c[0] += f(data[i]); c[1] += f(data[i + 1]); c[2] += f(data[i + 2]);
  }
  const px = bx + cx / cw, py = cy / cw;
  // Turning the environment by +a moves what it shows the other way round the up axis.
  const v = tex.flipY ? 1 - (py + 0.5) / hgt : (py + 0.5) / hgt; const lat = (v - 0.5) * Math.PI, lon = ((px + 0.5) / w - 0.5) * Math.PI * 2 - (rotationDeg || 0) * DEG;
  const m = Math.max(c[0], c[1], c[2]) || 1; const col = new THREE.Color(c[0] / m, c[1] / m, c[2] / m);
  return { dir: [Math.cos(lon) * Math.cos(lat), Math.sin(lat), Math.sin(lon) * Math.cos(lat)], color: '#' + col.getHexString(), strength: best / Math.max(1e-6, sum / n) };
}
/** A photo studio drawn as light: large soft boxes over, beside and behind the subject on a dark backdrop. */
let softboxTex = null;
function softboxHDR() {
  if (softboxTex) return softboxTex;
  const w = 512, hgt = 256, data = new Uint16Array(w * hgt * 4), H = THREE.DataUtils.toHalfFloat;
  // [around (degrees; 90 = toward the default camera), up, width, height, brightness, color]
  const boxes = [[90, 72, 80, 26, 5, [1, 1, 1]], [140, 28, 34, 42, 9, [1, 0.97, 0.92]], [35, 18, 30, 34, 2.4, [1, 1, 1]], [-55, 24, 20, 52, 6, [0.9, 0.95, 1]]];
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
    const lat = ((y + 0.5) / hgt - 0.5) * 180, lon = ((x + 0.5) / w - 0.5) * 360;
    const base = lat > 0 ? 0.05 + 0.05 * (lat / 90) : 0.025 + 0.02 * (1 + lat / 90); let r = base, g = base, b = base * 1.04;
    for (const [az, el, bw, bh, I, col] of boxes) {
      const dl = ((lon - az + 540) % 360) - 180, de = lat - el; const e = Math.max(Math.abs(dl) / (bw / 2), Math.abs(de) / (bh / 2));
      if (e < 1) { const k = e < 0.8 ? 1 : (1 - e) / 0.2; r += I * col[0] * k; g += I * col[1] * k; b += I * col[2] * k; }
    }
    const i = (y * w + x) * 4; data[i] = H(r); data[i + 1] = H(g); data[i + 2] = H(b); data[i + 3] = H(1);
  }
  const t = new THREE.DataTexture(data, w, hgt, THREE.RGBAFormat, THREE.HalfFloatType); t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; softboxTex = t; return t;
}

/** ctx (optional): { getAssetURL(id), onReady() when a lighting image finished loading, onError(err) } */
/* ---------------- Surroundings for the photoreal renderer ---------------- */
// A path tracer reads the surroundings pixel by pixel, so it needs plain panoramas, not the blurred maps the editor
// uses: skies and the studio room are photographed into a cube from the middle and unwrapped; pictures are used as
// they are. Panoramas here are { data: Float32Array RGBA, width, height } with rows from the bottom (up is +y).
const PANO_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const PANO_FRAG = `uniform samplerCube cube; varying vec2 vUv;
void main() { float t = (vUv.x - 0.5) * 6.283185307; float p = (1.0 - vUv.y) * 3.141592654; float sp = sin(p);
  gl_FragColor = vec4(textureCube(cube, vec3(sp * cos(t), cos(p), sp * sin(t))).rgb, 1.0); }`;
function capturePanorama(renderer, envScene, cubeSize = 256) {
  const cubeRT = new THREE.WebGLCubeRenderTarget(cubeSize, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.05, 20000, cubeRT).update(renderer, envScene);
  const width = cubeSize * 4, height = cubeSize * 2; const rt = new THREE.WebGLRenderTarget(width, height, { type: THREE.FloatType, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { cube: { value: cubeRT.texture } }, vertexShader: PANO_VERT, fragmentShader: PANO_FRAG, depthTest: false, depthWrite: false }));
  quad.frustumCulled = false; const sc = new THREE.Scene(); sc.add(quad);
  const prevRT = renderer.getRenderTarget(), prevTM = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  const data = new Float32Array(width * height * 4);
  try { renderer.setRenderTarget(rt); renderer.render(sc, new THREE.Camera()); renderer.readRenderTargetPixels(rt, 0, 0, width, height, data); }
  finally { renderer.setRenderTarget(prevRT); renderer.toneMapping = prevTM; rt.dispose(); cubeRT.dispose(); quad.geometry.dispose(); quad.material.dispose(); }
  return { data, width, height };
}
/** A loaded panorama texture (HDR/EXR data or a JPEG/PNG picture) as a linear float panorama. */
function textureToPano(tex) {
  const img = tex.image; const { width, height } = img;
  const data = new Float32Array(width * height * 4);
  if (img.data) { // HDR/EXR: half or full floats; flipY says whether the rows run from the top
    const half = tex.type === THREE.HalfFloatType, src = img.data, F = THREE.DataUtils.fromHalfFloat;
    for (let y = 0; y < height; y++) { const sy = tex.flipY ? height - 1 - y : y; for (let i = 0; i < width * 4; i++) { const v = src[sy * width * 4 + i]; data[y * width * 4 + i] = half ? F(v) : v; } }
  } else { // a picture: draw it, then undo its sRGB curve
    const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, width, height).data; const lin = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    for (let y = 0; y < height; y++) { const sy = height - 1 - y; for (let x = 0; x < width; x++) { const s = (sy * width + x) * 4, d = (y * width + x) * 4; data[d] = lin[px[s]]; data[d + 1] = lin[px[s + 1]]; data[d + 2] = lin[px[s + 2]]; data[d + 3] = 1; } }
  }
  return { data, width, height };
}
function panoTexture({ data, width, height }) {
  const H = THREE.DataUtils.toHalfFloat, half = new Uint16Array(data.length); for (let i = 0; i < data.length; i++) half[i] = H(Math.min(65000, data[i]));
  const t = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  Object.assign(t, { mapping: THREE.EquirectangularReflectionMapping, colorSpace: THREE.LinearSRGBColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, generateMipmaps: false, needsUpdate: true });
  return t;
}
/**
 * The scene's surroundings for the photoreal renderer: { environment (lights the scene), background (seen behind it:
 * a texture or a color), environmentIntensity, backgroundIntensity, backgroundBlurriness, rotation (radians, about the
 * vertical), dispose() }. fill: { ambient, sky, ground } (linear colors, already scaled) from sky lights and ambient
 * lights, which a path tracer has no use for as lights: they are painted into the surroundings, which lights the
 * scene the same way (a sky light is exactly a sky of one color above a ground of another).
 */
export async function traceEnvironment(renderer, settings = {}, ctx = {}, fill = null) {
  const s = { ...DEFAULT_SETTINGS, ...settings }; const pre = ENV_PRESETS[s.env] || ENV_PRESETS.studio;
  const hd = pre.hdri ? s.hdri || {} : null; const timed = !!pre.sky && typeof s.timeOfDay === 'number' && isFinite(s.timeOfDay) && !s.background;
  const out = { environment: null, background: null, environmentIntensity: 1, backgroundIntensity: 1, backgroundBlurriness: 0, rotation: 0, textures: [], dispose() { this.textures.forEach((t) => t.dispose()); } };
  let pano = null, envI = pre.envIntensity ?? 1;
  if (pre.sky) {
    const sky = new Sky(); sky.scale.setScalar(4500); const u = sky.material.uniforms; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    let el = pre.sky.elevation, az = pre.sky.azimuth;
    if (timed) { ({ elevation: el, azimuth: az } = sunAt(s.timeOfDay)); const look = skyFor(el); u.turbidity.value = look.turbidity; u.rayleigh.value = look.rayleigh; envI = look.envIntensity; }
    else { u.turbidity.value = pre.sky.turbidity; u.rayleigh.value = pre.sky.rayleigh; }
    u.sunPosition.value.setFromSphericalCoords(1, (90 - el) * DEG, az * DEG);
    const envScene = new THREE.Scene(); envScene.add(sky); pano = capturePanorama(renderer, envScene, 256); sky.geometry.dispose(); sky.material.dispose();
  } else if (pre.proc === 'softbox') pano = textureToPano(softboxHDR());
  else if (hd?.asset) { const e = hdriTexture(hd.asset, ctx, hd.kind); pano = textureToPano(e.tex || await e.promise); envI = hd.intensity ?? 1; out.rotation = (+hd.rotation || 0) * DEG; }
  else if (pre.env === 'room') { const room = new RoomEnvironment(); pano = capturePanorama(renderer, room, 128); room.dispose?.(); }
  // What is seen behind the scene: the sky or the picture itself, else a color.
  const showsPano = pano && ((pre.sky && !s.background) || (hd && (hd.background || 'image') !== 'color' && !s.background));
  if (showsPano) {
    out.background = panoTexture(pano); out.textures.push(out.background);
    if (hd) { out.backgroundBlurriness = hd.background === 'blur' ? THREE.MathUtils.clamp(hd.blur ?? 0.35, 0, 1) : 0; out.backgroundIntensity = hd.backgroundIntensity ?? hd.intensity ?? 1; }
  } else out.background = new THREE.Color(s.background || pre.background || '#222');
  // The light: the panorama at its strength, plus the fill lights painted in.
  const F = fill && (fill.ambient || fill.sky || fill.ground) ? fill : null;
  if (pano || F) {
    const p = pano || { data: new Float32Array(64 * 32 * 4), width: 64, height: 32 }; const { width, height } = p; const d = new Float32Array(p.data.length);
    const a = F?.ambient || { r: 0, g: 0, b: 0 }, sk = F?.sky || { r: 0, g: 0, b: 0 }, gr = F?.ground || { r: 0, g: 0, b: 0 }; const k = pano ? envI : 0;
    for (let y = 0; y < height; y++) {
      const up = y >= height / 2; const add = [a.r + (up ? sk.r : gr.r), a.g + (up ? sk.g : gr.g), a.b + (up ? sk.b : gr.b)];
      for (let x = 0, i = y * width * 4; x < width; x++, i += 4) { d[i] = p.data[i] * k + add[0]; d[i + 1] = p.data[i + 1] * k + add[1]; d[i + 2] = p.data[i + 2] * k + add[2]; d[i + 3] = 1; }
    }
    out.environment = panoTexture({ data: d, width, height }); out.textures.push(out.environment);
  }
  return out;
}

export function setupEnvironment(scene, renderer, settings = {}, prev, ctx = {}) {
  prev?.dispose?.();
  const s = { ...DEFAULT_SETTINGS, ...settings }; const pre = ENV_PRESETS[s.env] || ENV_PRESETS.studio;
  const pmrem = new THREE.PMREMGenerator(renderer); const disposables = [pmrem]; const added = []; let disposed = false;
  scene.background = null; scene.environment = null; scene.fog = null;
  scene.backgroundBlurriness = 0; scene.backgroundIntensity = 1; scene.environmentRotation?.set(0, 0, 0); scene.backgroundRotation?.set(0, 0, 0);
  const hd = pre.hdri ? s.hdri || {} : null;
  const timed = !!pre.sky && typeof s.timeOfDay === 'number' && isFinite(s.timeOfDay) && !s.background;
  const sun = { dir: new THREE.Vector3(0, 1, 0), elevation: 45, hours: timed ? s.timeOfDay : null };
  let envTex = null, sky = null, envScene = null, stars = null, look = null;
  // Fog: a scene's own fog wins; then its haze setting; then the preset's fog; skies with nothing set get a light haze.
  const hazeD = (h) => THREE.MathUtils.clamp(+h || 0, 0, 1) * HAZE_DENSITY;
  const fogD = s.fog ?? (s.haze != null ? hazeD(s.haze) : pre.fog ?? (pre.sky && !s.background ? hazeD(AUTO_HAZE) : null));
  if (pre.sky) {
    sky = new Sky(); sky.scale.setScalar(4500); const u = sky.material.uniforms; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    envScene = new THREE.Scene(); envScene.add(sky);
    let el = pre.sky.elevation, az = pre.sky.azimuth;
    if (timed) { ({ elevation: el, azimuth: az } = sunAt(s.timeOfDay)); look = skyFor(el); u.turbidity.value = look.turbidity; u.rayleigh.value = look.rayleigh; }
    else { u.turbidity.value = pre.sky.turbidity; u.rayleigh.value = pre.sky.rayleigh; }
    sun.dir.setFromSphericalCoords(1, (90 - el) * DEG, az * DEG); sun.elevation = el; u.sunPosition.value.copy(sun.dir);
    envTex = pmrem.fromScene(envScene).texture;
    scene.background = envTex; scene.backgroundBlurriness = 0; // the prefiltered sky doubles as the background (no giant sky mesh to clip)
  } else if (pre.proc === 'softbox') {
    scene.background = new THREE.Color(s.background || pre.background);
    envTex = pmrem.fromEquirectangular(softboxHDR()).texture; disposables.push(envTex);
  } else if (hd) {
    scene.background = new THREE.Color(s.background || pre.background);
    const rot = (+hd.rotation || 0) * DEG; scene.environmentRotation?.set(0, rot, 0); scene.backgroundRotation?.set(0, rot, 0);
    const apply = (tex, late) => {
      if (disposed) return; const pm = pmrem.fromEquirectangular(tex).texture; disposables.push(pm); envTex = pm;
      if (late) scene.environment = pm;
      if ((hd.background || 'image') !== 'color' && !s.background) { scene.background = tex; scene.backgroundBlurriness = hd.background === 'blur' ? THREE.MathUtils.clamp(hd.blur ?? 0.35, 0, 1) : 0; scene.backgroundIntensity = hd.backgroundIntensity ?? hd.intensity ?? 1; }
    };
    if (hd.asset) { const e = hdriTexture(hd.asset, ctx, hd.kind); if (e.tex) apply(e.tex, false); else e.promise.then((t) => { apply(t, true); ctx.onReady?.(); }, (err) => ctx.onError?.(err)); }
  } else {
    scene.background = new THREE.Color(s.background || pre.background || '#222');
    if (pre.env === 'room') { const room = new RoomEnvironment(); envTex = pmrem.fromScene(room, 0.04).texture; disposables.push(envTex); room.dispose?.(); }
  }
  if (s.background && pre.sky) scene.background = new THREE.Color(s.background); // a custom color replaces the sky
  let disc = null;
  if (pre.sky && !s.background && s.sunDisc !== false) { disc = makeSunDisc(); placeSun(disc, sun); scene.add(disc); added.push(disc); disposables.push(disc.geometry, disc.material); }
  scene.environment = envTex; scene.environmentIntensity = look ? look.envIntensity : hd ? hd.intensity ?? 1 : pre.envIntensity ?? 1;
  let horizon = null; const measureSky = () => (horizon = envScene && !s.background ? horizonColor(renderer, envScene) : null);
  if (fogD) {
    if (pre.sky && !s.background && !pre.fogColor) measureSky(); // haze the color of the sky's own horizon
    scene.fog = new THREE.FogExp2(horizon || (look && !pre.fogColor ? look.fogColor : pre.sky && !pre.fogColor && !s.background ? skyFor(pre.sky.elevation).fogColor : new THREE.Color(pre.fogColor || s.background || '#888')), fogD);
  }
  if (pre.stars || timed) {
    const N = 2500, pos = new Float32Array(N * 3); const rnd = mulberry32(5);
    for (let i = 0; i < N; i++) { const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize().multiplyScalar(900); pos.set([v.x, s.env === 'night' || timed ? Math.abs(v.y) : v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: timed, opacity: timed ? look.stars : 1, depthWrite: false }));
    stars.userData.envHelper = true; stars.visible = !timed || look.stars > 0.01; scene.add(stars); added.push(stars); disposables.push(g, stars.material);
  }
  renderer.toneMapping = (TONE_MAPPINGS[s.toneMapping] || (s.game2d?.on ? TONE_MAPPINGS.none : TONE_MAPPINGS.filmic)).value; renderer.toneMappingExposure = (s.exposure ?? 1) * (look ? look.exposure : pre.exposure ?? 1);
  renderer.shadowMap.enabled = s.shadows !== false; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return {
    settings: s, sun, timed, canTime: !!pre.sky && !s.background,
    /** Move the sun (timed skies only). Returns true when the sky changed enough to be redrawn. */
    setTime(hours) {
      if (!timed || !sky) return false;
      const { elevation, azimuth } = sunAt(hours); sun.hours = hours;
      if (Math.abs(elevation - sun.elevation) < 0.35 && Math.abs(azimuth - (this._az ?? azimuth)) < 0.7) return false;
      this._az = azimuth; look = skyFor(elevation); const u = sky.material.uniforms;
      u.turbidity.value = look.turbidity; u.rayleigh.value = look.rayleigh;
      sun.dir.setFromSphericalCoords(1, (90 - elevation) * DEG, azimuth * DEG); sun.elevation = elevation; u.sunPosition.value.copy(sun.dir);
      const old = envTex; envTex = pmrem.fromScene(envScene).texture; scene.background = envTex; scene.environment = envTex; old?.dispose();
      scene.environmentIntensity = look.envIntensity; renderer.toneMappingExposure = (s.exposure ?? 1) * look.exposure;
      if (scene.fog && !pre.fogColor) scene.fog.color.copy(measureSky() || look.fogColor);
      placeSun(disc, sun);
      if (stars) { stars.material.opacity = look.stars; stars.visible = look.stars > 0.01; }
      return true;
    },
    dispose() { disposed = true; added.forEach((a) => scene.remove(a)); disposables.forEach((d) => d.dispose?.()); envTex?.dispose?.(); if (sky) { sky.geometry.dispose(); sky.material.dispose(); } },
  };
}

const WARM = new THREE.Color('#ffb36b'), MOON = new THREE.Color('#9db6ff');
/**
 * Lights a scene for its sky's time of day: suns point where the sun is (or the moon, at night), warm and low at
 * sunrise and sunset; sky lights dim at night. Their designed strength and color come from their records.
 */
export function applyTimeOfDay(root, env) {
  if (!env?.timed) return;
  const { sun } = env; const e = sun.elevation; const day = smooth(-2, 10, e), moon = smooth(-4, -12, e);
  root.traverse((o) => {
    if (!o.isLight || o.userData.rec?.keys) return; // animated lights keep their keys
    const l = o.userData.rec?.light || {}; const base = (l.intensity ?? 1) * (o.userData.intensityScale ?? 1); const color = lightColor(l);
    if (o.isDirectionalLight) {
      const night = e < -4; const dir = night ? new THREE.Vector3(-sun.dir.x, Math.abs(sun.dir.y) + 0.35, -sun.dir.z).normalize() : sun.dir.clone();
      if (!o.parent || o.parent.isScene) { const t = o.target.position; const dist = Math.max(20, o.position.distanceTo(t)); o.position.copy(t).addScaledVector(dir, dist); }
      o.intensity = base * (night ? 0.14 * moon : day); o.color.copy(night ? MOON : WARM.clone().lerp(color, smooth(3, 28, e)));
      o.userData.sunDir = dir;
    } else if (o.isHemisphereLight) o.intensity = base * (0.18 + 0.82 * smooth(-6, 10, e));
  });
}

/* ============================== Visual behaviors (3D animation presets) ============================== */
export const ANIMATIONS = {
  spin: { label: 'Spin', params: { axis: 'y', speed: 90 } },
  bob: { label: 'Float up and down', params: { height: 0.25, speed: 0.5 } },
  pulse: { label: 'Pulse', params: { amount: 0.08, speed: 1 } },
  orbit: { label: 'Orbit', params: { radius: 2, speed: 30 } },
  sway: { label: 'Sway', params: { angle: 10, speed: 0.5 } },
};
/**
 * The pose an object shows at time t (seconds): its own transform, then its keyframes, then (when `loops`)
 * its looping animations (spin, float, …). Loops only show while playing, rendering and in games.
 */
export function poseAt(o, rec, t, loops = true) {
  applyTransform(o, rec); if (o.morphTargetDictionary) applyShapeWeights(o, rec);
  if (rec.type === 'character') applyPose(o, rec.pose); // keys (below) replace it while it has pose keys
  if (rec.keys || o.userData.animated) applyAnimated(o, rec, t);
  if (loops && rec.anim?.length) addLoops(o, rec, t);
}
export const animatePose = (o, rec, t) => poseAt(o, rec, t, true);
function addLoops(o, rec, t) {
  for (const b of rec.anim) {
    const p = { ...(ANIMATIONS[b.type]?.params || {}), ...b };
    if (b.type === 'spin') o.rotation[p.axis || 'y'] += p.speed * DEG * t;
    else if (b.type === 'bob') o.position.y += Math.sin(t * p.speed * Math.PI * 2) * p.height;
    else if (b.type === 'pulse') o.scale.multiplyScalar(1 + Math.sin(t * p.speed * Math.PI * 2) * p.amount);
    else if (b.type === 'orbit') { const a = t * p.speed * DEG; o.position.x += Math.cos(a) * p.radius - p.radius; o.position.z += Math.sin(a) * p.radius; }
    else if (b.type === 'sway') o.rotation.z += Math.sin(t * p.speed * Math.PI * 2) * p.angle * DEG;
  }
}

/* ============================== Records ============================== */
const PALETTE = ['#4f86ff', '#e5484d', '#30a46c', '#f5a524', '#8e4ec6', '#12a594', '#e93d82', '#ff7a45'];
let paletteI = 0;
/** New scene object record. kind: a primitive name, 'sun' | 'point' | 'spot' | 'hemisphere' | 'camera' | 'empty' | 'model' | 'character' (o.style, o.body). */
/** A curve: a thin line in the editor (never in pictures or games), and a round tube when it has a thickness. */
function buildCurve(rec, ctx = {}) {
  const c = rec.curve || {}; const g = new THREE.Group();
  if (ctx.cages !== false) {
    const pts = sampleCurve(c, 12); if (c.closed && pts.length > 2) pts.push(pts[0]);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: c.color || '#45c2ff' })); line.userData.editorOnly = true; line.userData.pickable = true; line.renderOrder = 2; g.add(line);
  }
  if (c.tube > 0) {
    const tube = new THREE.Mesh(toGeometry(tubeMesh(c, c.tube, c.sides || 8), { shading: 'smooth' }), makeMaterial(rec.material, ctx));
    tube.castShadow = rec.castShadow !== false; tube.receiveShadow = rec.receiveShadow !== false; g.add(tube);
  }
  return g;
}
export function newRecord(kind, o = {}) {
  const base = { id: o.id || rid(), name: o.name, type: 'mesh', parent: o.parent ?? null, position: o.position || [0, 0, 0], rotation: o.rotation || [0, 0, 0], scale: o.scale || [1, 1, 1], visible: true, castShadow: true, receiveShadow: true, anim: [], behaviors: [], scripts: [], graph: null, tags: o.tags || [], physics: o.physics || { body: 'auto' } };
  if (PRIMITIVES[kind]) {
    base.name ||= PRIMITIVES[kind].label; base.geometry = { kind, params: { ...PRIMITIVES[kind].params, ...(o.params || {}) } };
    base.material = o.material || { preset: kind === 'plane' ? 'matte' : 'plastic', color: o.color || (kind === 'plane' ? '#9aa1ab' : kind === 'terrain' ? '#ffffff' : PALETTE[paletteI++ % PALETTE.length]), metalness: 0, roughness: kind === 'plane' ? 0.9 : 0.4 };
    if (kind === 'plane' || kind === 'terrain') base.castShadow = false;
    return base;
  }
  if (['sun', 'point', 'spot', 'area', 'hemisphere', 'ambient'].includes(kind)) {
    Object.assign(base, { type: 'light', castShadow: kind !== 'hemisphere' && kind !== 'ambient' && kind !== 'area', name: base.name || { sun: 'Sun', point: 'Light bulb', spot: 'Spotlight', area: 'Soft box', hemisphere: 'Sky light', ambient: 'Ambient light' }[kind], light: { kind: kind === 'sun' ? 'directional' : kind, color: o.color || '#ffffff', intensity: o.intensity ?? (kind === 'hemisphere' ? 0.45 : kind === 'ambient' ? 0.3 : 1), target: o.target || (kind === 'area' ? [0, 1, 0] : [0, 0, 0]), ...(kind === 'area' ? { width: o.width ?? 1.5, height: o.height ?? 1 } : {}), ...(o.kelvin ? { kelvin: o.kelvin } : {}) } });
    if (!o.position) base.position = kind === 'sun' ? [6, 10, 4] : kind === 'spot' ? [3, 5, 3] : kind === 'area' ? [2.5, 3, 2.5] : [0, 3, 0];
    return base;
  }
  if (kind === 'curve') return Object.assign(base, { type: 'curve', name: base.name || 'Curve', curve: { points: (o.points || [[0, 0, 0], [1, 0, 0]]).map((p) => p.slice()), closed: !!o.closed, smooth: o.smooth !== false, tube: o.tube || 0, sides: o.sides || 8 }, material: o.material || { preset: 'plastic', color: '#c9ced6', metalness: 0, roughness: 0.5 } });
  if (kind === 'joint') return Object.assign(base, { type: 'joint', name: base.name || 'Joint', joint: { size: o.size || 1 }, castShadow: false, receiveShadow: false });
  if (kind === 'control') return Object.assign(base, { type: 'control', name: base.name || 'Control', control: { shape: o.shape || 'circle', size: o.size || 0.5, color: o.color || '#f5c242' }, castShadow: false, receiveShadow: false });
  if (kind === 'ik') return Object.assign(base, { type: 'ik', name: base.name || 'IK handle', ik: { start: o.start || null, end: o.end || null, poleId: o.poleId || null, twist: 0, on: true, ...(o.ik || {}) }, castShadow: false, receiveShadow: false });
  if (kind === 'camera') return Object.assign(base, { type: 'camera', name: base.name || 'Camera', camera: { fov: 60, main: true }, position: o.position || [0, 3, 8], castShadow: false });
  if (kind === 'character') { const c = newCharacter(o.style, o.body, o.character || {}); return Object.assign(base, { type: 'character', name: base.name || (c.body !== 'adult' ? BODIES[c.body].label : STYLES[c.style].label), character: c, pose: o.pose || {}, ...(o.posePreset ? { posePreset: o.posePreset } : {}) }); }
  if (kind === 'particles' || PARTICLE_PRESETS[kind]) {
    const preset = PARTICLE_PRESETS[kind] ? kind : o.preset || 'fire'; const pr = PARTICLE_PRESETS[preset];
    return Object.assign(base, { type: 'particles', name: base.name || pr.label, particles: { preset, ...(o.particles || {}) }, castShadow: false, receiveShadow: false, position: o.position || (pr.follow ? [0, 12, 0] : [0, 0.3, 0]) });
  }
  if (kind === 'field') return Object.assign(base, { type: 'field', name: base.name || 'Force field', field: { kind: o.field?.kind || 'wind', ...(o.field || {}) }, castShadow: false, receiveShadow: false, position: o.position || [0, 1, 0] }); // settings left out come from FIELD_KINDS (particle-sim.js)
  if (kind === 'water') return Object.assign(newRecord('plane', { ...o, name: base.name || 'Water', params: { width: 20, depth: 20, ...(o.params || {}) } }), { material: { preset: 'water', color: MATERIAL_PRESETS.water.color, roughness: 0.05, metalness: 0 }, castShadow: false });
  if (kind === 'tilemap') { // 2D: tiles painted from a tileset. o.image: an asset or 'builtin:tiles'; o.cols/o.rows: the tileset's grid; o.cells: { "x,y": tile }
    const image = o.image || 'builtin:tiles'; const art = String(image).startsWith('builtin:') ? BUILTIN_ART[image.slice(8)] : null;
    const tilemap = { image, cols: o.cols || art?.cols || 1, rows: o.rows || art?.rows || 1, tile: o.tile || 1, cells: { ...(o.cells || {}) }, ...(o.solid ? { solid: o.solid } : {}), ...(o.tilemap || {}) };
    return Object.assign(base, { type: 'tilemap', name: base.name || 'Tiles', tilemap, castShadow: false, receiveShadow: false });
  }
  if (kind === 'sprite') { // 2D: a picture facing the screen. o.art: one of the starter pictures; o.image: an asset (or 'builtin:…'); o.cols/o.rows: a sheet's grid
    const art = BUILTIN_ART[o.art] || null; const image = o.image || (art ? 'builtin:' + o.art : null);
    const sc = art?.scenery; // sky, hills, clouds: far behind, drifting with the view
    const sprite = { image, cols: o.cols || art?.cols || 1, rows: o.rows || art?.rows || 1, size: [...(o.size || art?.size || [1, 1])], ...(o.count ? { count: o.count } : {}), ...(art?.repeat ? { repeat: [...art.repeat] } : {}), ...(art?.hitbox ? { hitbox: [...art.hitbox] } : {}), ...(sc ? { parallax: sc.parallax } : {}), ...(o.sprite || {}) };
    const anims = o.anims || (art?.anims || []).map((a) => ({ ...a, frames: [...a.frames] }));
    return Object.assign(base, { type: 'sprite', name: base.name || art?.label || 'Sprite', sprite, anims, ...(o.play || art?.play ? { play: o.play || art.play } : {}), castShadow: false, receiveShadow: false,
      behaviors: o.behaviors || (art?.does || []).map((b) => ({ ...b })), physics: o.physics || (sc ? { body: 'none' } : art?.body ? { body: art.body } : base.physics), ...(sc && !o.position ? { position: [0, art.size[1] / 2 - 1, sc.z] } : {}) });
  }
  if (kind === 'scatter') { // copies of o.sources ([{ id, weight }]) spread over o.surface (see scatter.js for the settings)
    const { surface = null, sources = [], ...rest } = o.scatter || {};
    return Object.assign(base, { type: 'scatter', name: base.name || 'Scatter', scatter: { surface, sources: sources.map((x) => ({ id: x.id, weight: x.weight ?? 1 })), ...rest }, position: [0, 0, 0], castShadow: true, receiveShadow: true });
  }
  if (kind === 'model') return Object.assign(base, { type: 'model', name: base.name || 'Model', model: { assetId: o.assetId, format: o.format || 'glb', ...(o.fileName ? { name: o.fileName } : {}) }, material: o.material || { override: false, color: '#cccccc' } });
  return Object.assign(base, { type: 'group', name: base.name || 'Group' });
}

export function newScene(name = 'Untitled scene') {
  return { id: 'scn_' + Math.random().toString(36).slice(2, 10), name, settings: { ...DEFAULT_SETTINGS }, objects: [newRecord('plane', { name: 'Ground', params: { width: 20, depth: 20 } }), newRecord('sun'), newRecord('hemisphere')], camera: { position: [6, 5, 8], target: [0, 0.5, 0] }, created: Date.now() };
}

/** World matrix of a record, following its parents. */
export function recordMatrix(rec, byId) {
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rec.rotation || [0, 0, 0]).map((v) => v * DEG)));
  m.compose(new THREE.Vector3().fromArray(rec.position || [0, 0, 0]), q, new THREE.Vector3().fromArray(rec.scale || [1, 1, 1]));
  const parent = rec.parent && byId?.get(rec.parent); return parent ? recordMatrix(parent, byId).multiply(m) : m;
}
