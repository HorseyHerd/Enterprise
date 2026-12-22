// Shared scene model for Enterprise 3D and Enterprise Engine.
// Turns plain JSON scene records into three.js objects. Used by the editors and by the game runtime,
// so it must not import anything app-specific (no project, settings or DOM helpers).
import * as THREE from 'three';
import { RoundedBoxGeometry, TeapotGeometry, TextGeometry, FontLoader, SimplexNoise, RoomEnvironment, Sky, GLTFLoader, OBJLoader, STLLoader } from 'three/addons';
import { csg } from './csg.js';
import { meshFromPrimitive, meshFromGeometry, decodeMesh, encodeMesh, applyModifiers, toGeometry, MODIFIERS } from './mesh.js';
import { applyAnimated } from './anim.js';
import { buildCharacter, applyPose, newCharacter, STYLES, BODIES } from './character.js';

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
  const p = { ...(PRIMITIVES[g.kind]?.params || {}), ...(g.params || {}) };
  return meshFromPrimitive(g.kind, p) || meshFromGeometry(makeGeometry(g, ctx));
}
/** Geometry record for a mesh. Every change gets a new revision so viewers know to rebuild. */
export function meshGeometry(m, from = {}) { return { kind: 'mesh', ...encodeMesh(m), rev: Math.random().toString(36).slice(2, 10), shading: from.shading || 'auto', angle: from.angle ?? 35 }; }
export const activeModifiers = (rec) => (rec.modifiers || []).filter((x) => x && x.enabled !== false && MODIFIERS[x.type]);
/** The mesh a shape shows: its base mesh with its modifiers applied. */
export function finalMesh(rec, ctx = {}) { const mods = activeModifiers(rec); const base = baseMesh(rec.geometry || {}, ctx); return mods.length ? applyModifiers(base, mods) : base; }
const recGeoCache = new Map();
/** three.js geometry for a shape record, with its modifiers (cached: changing a color does not redo a smoothed mesh). */
export function recordGeometry(rec, ctx = {}) {
  const g = rec.geometry || {}; const mods = activeModifiers(rec);
  if (g.kind !== 'mesh' && !mods.length) return makeGeometry(g, ctx);
  if (g.kind === 'text' && !loadedFont) return makeGeometry(g, ctx); // wait for the font before caching
  const key = geometryKey(g) + '|' + JSON.stringify(mods);
  const hit = recGeoCache.get(key); if (hit) { recGeoCache.delete(key); recGeoCache.set(key, hit); return hit.clone(); }
  const geo = toGeometry(finalMesh(rec, ctx), { shading: g.shading || 'auto', angle: g.angle ?? 35 });
  recGeoCache.set(key, geo); if (recGeoCache.size > 24) { const old = recGeoCache.keys().next().value; recGeoCache.get(old).dispose(); recGeoCache.delete(old); }
  return geo.clone();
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
  water: { label: 'Water', color: '#3a8fd1', metalness: 0, roughness: 0.06, transmission: 0.7, thickness: 1, opacity: 0.9 },
  ice: { label: 'Ice', color: '#cfe8ff', metalness: 0, roughness: 0.15, transmission: 0.5, thickness: 0.8 },
};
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
const texCache = new Map();
function assetTexture(assetId, ctx, onLoad) {
  if (texCache.has(assetId)) { const t = texCache.get(assetId); if (t.image) return t; }
  const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; texCache.set(assetId, t);
  Promise.resolve(ctx.getAssetURL?.(assetId)).then((url) => { if (!url) return; const img = new Image(); img.crossOrigin = 'anonymous'; img.onload = () => { t.image = img; t.needsUpdate = true; onLoad?.(); }; img.src = url; });
  return t;
}
export function makeMaterial(m = {}, ctx = {}, opts = {}) {
  const preset = MATERIAL_PRESETS[m.preset] || {}; const s = { ...preset, ...m };
  const physical = s.transmission > 0 || s.clearcoat > 0;
  const mat = new (physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
    color: new THREE.Color(s.color || '#cccccc'), metalness: s.metalness ?? 0, roughness: s.roughness ?? 0.5,
    emissive: new THREE.Color(s.emissive || '#000000'), emissiveIntensity: s.emissiveIntensity ?? (s.emissive ? 1 : 0),
    wireframe: !!s.wireframe, flatShading: !!s.flat, side: s.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: !!opts.vertexColors && !s.map,
  });
  if (physical) { mat.transmission = s.transmission || 0; mat.thickness = s.thickness ?? 0.5; mat.ior = s.ior ?? 1.45; mat.clearcoat = s.clearcoat || 0; mat.clearcoatRoughness = 0.1; }
  const opacity = s.opacity ?? 1; if (opacity < 1) { mat.transparent = true; mat.opacity = opacity; mat.depthWrite = opacity > 0.6; }
  const rep = +s.repeat || 1;
  if (s.map) { mat.map = assetTexture(s.map, ctx, () => { mat.needsUpdate = true; ctx.onAsync?.(); }); mat.map.repeat.set(rep, rep); mat.color.set(s.tintMap ? s.color : '#ffffff'); }
  else if (s.pattern) { const t = patternTexture(s.pattern, s.color || '#cccccc').clone(); t.repeat.set(rep, rep); t.needsUpdate = true; mat.map = t; mat.color.set('#ffffff'); }
  return mat;
}

/* ============================== Lights & objects ============================== */
export function makeLight(l = {}) {
  const color = new THREE.Color(l.color || '#ffffff'); const k = { point: 20, spot: 40, hemisphere: 1, ambient: 1 }[l.kind] ?? 2; const I = (l.intensity ?? 1) * k; let o;
  switch (l.kind) {
    case 'point': o = new THREE.PointLight(color, I, l.distance ?? 0, 2); break;
    case 'spot': o = new THREE.SpotLight(color, I, l.distance ?? 0, (l.angle ?? 35) * DEG, l.penumbra ?? 0.35, 2); break;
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

/** Build a three.js object for a record. ctx: { getAssetURL(id) -> url|Promise<url>, onAsync() } */
export function buildObject(rec, ctx = {}) {
  let o;
  if (rec.type === 'mesh') {
    const geo = recordGeometry(rec, ctx);
    o = new THREE.Mesh(geo, makeMaterial(rec.material, ctx, { vertexColors: !!geo.attributes.color }));
    o.castShadow = rec.castShadow !== false; o.receiveShadow = rec.receiveShadow !== false;
  } else if (rec.type === 'light') o = makeLight(rec.light);
  else if (rec.type === 'camera') o = new THREE.PerspectiveCamera(rec.camera?.fov || 60, 16 / 9, 0.1, 2000);
  else if (rec.type === 'character') o = buildCharacter(rec);
  else if (rec.type === 'model') {
    o = new THREE.Group();
    loadModel(rec.model || {}, ctx).then((m) => {
      if (!m) return; o.add(m); o.userData.animations = m.userData.animations || [];
      if (rec.material?.override) m.traverse((x) => { if (x.isMesh) x.material = makeMaterial(rec.material, ctx); });
      m.traverse((x) => { if (x.isMesh) { x.castShadow = rec.castShadow !== false; x.receiveShadow = rec.receiveShadow !== false; } });
      ctx.onAsync?.(o);
    }).catch((e) => console.warn('Model failed to load', e));
  } else o = new THREE.Group();
  o.name = rec.name || ''; o.userData.id = rec.id; o.userData.rec = rec;
  applyTransform(o, rec); o.visible = rec.visible !== false;
  return o;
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
  gltf.scene.userData.animations = gltf.animations || []; return gltf.scene;
}

/* ============================== Environments ============================== */
export const ENV_PRESETS = {
  studio: { label: 'Studio', background: '#262a31', env: 'room', envIntensity: 0.9, exposure: 1 },
  daylight: { label: 'Daylight', sky: { elevation: 42, azimuth: 150, turbidity: 2, rayleigh: 1.2 }, envIntensity: 0.9, exposure: 0.85 },
  sunset: { label: 'Sunset', sky: { elevation: 3, azimuth: 205, turbidity: 8, rayleigh: 2.5 }, envIntensity: 0.8, exposure: 0.75, fog: 0.006, fogColor: '#e8a37a' },
  night: { label: 'Night', background: '#070a12', env: 'room', envIntensity: 0.12, exposure: 1.1, fog: 0.018, fogColor: '#070a12', stars: true },
  white: { label: 'Bright white', background: '#f2f3f5', env: 'room', envIntensity: 1.1, exposure: 1 },
  space: { label: 'Space', background: '#000000', env: 'none', envIntensity: 0, exposure: 1, stars: true },
  color: { label: 'Plain color', background: '#1d2026', env: 'room', envIntensity: 0.6, exposure: 1 },
};
export const DEFAULT_SETTINGS = { env: 'studio', background: null, exposure: 1, bloom: 0, shadows: true, fog: null, gravity: -9.81, relayUrl: '', playerName: 'Player' };

/** Applies environment settings to a scene. Returns { dispose(), sunDir }. */
export function setupEnvironment(scene, renderer, settings = {}, prev) {
  prev?.dispose?.();
  const s = { ...DEFAULT_SETTINGS, ...settings }; const pre = ENV_PRESETS[s.env] || ENV_PRESETS.studio;
  const pmrem = new THREE.PMREMGenerator(renderer); const disposables = [pmrem]; const added = [];
  scene.background = null; scene.environment = null; scene.fog = null;
  let envTex = null;
  if (pre.sky) {
    const sky = new Sky(); sky.scale.setScalar(4500); const u = sky.material.uniforms;
    u.turbidity.value = pre.sky.turbidity; u.rayleigh.value = pre.sky.rayleigh; u.mieCoefficient.value = 0.005; u.mieDirectionalG.value = 0.8;
    const sun = new THREE.Vector3().setFromSphericalCoords(1, (90 - pre.sky.elevation) * DEG, pre.sky.azimuth * DEG); u.sunPosition.value.copy(sun);
    const envScene = new THREE.Scene(); envScene.add(sky);
    envTex = pmrem.fromScene(envScene).texture; disposables.push(envTex, sky.geometry, sky.material);
    scene.background = envTex; scene.backgroundBlurriness = 0; // the prefiltered sky doubles as the background (no giant sky mesh to clip)
  } else {
    scene.background = new THREE.Color(s.background || pre.background || '#222');
    if (pre.env === 'room') { const room = new RoomEnvironment(); envTex = pmrem.fromScene(room, 0.04).texture; disposables.push(envTex); room.dispose?.(); }
  }
  if (s.background && pre.sky) scene.background = new THREE.Color(s.background); // a custom color replaces the sky
  scene.environment = envTex; scene.environmentIntensity = pre.envIntensity ?? 1;
  const fogD = s.fog ?? pre.fog; if (fogD) scene.fog = new THREE.FogExp2(new THREE.Color(pre.fogColor || s.background || '#888'), fogD);
  if (pre.stars) {
    const N = 2500, pos = new Float32Array(N * 3); const rnd = mulberry32(5);
    for (let i = 0; i < N; i++) { const v = new THREE.Vector3(rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1).normalize().multiplyScalar(900); pos.set([v.x, s.env === 'night' ? Math.abs(v.y) : v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false })); pts.userData.envHelper = true; scene.add(pts); added.push(pts); disposables.push(g, pts.material);
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = (s.exposure ?? 1) * (pre.exposure ?? 1);
  renderer.shadowMap.enabled = s.shadows !== false; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return { settings: s, dispose() { added.forEach((a) => scene.remove(a)); disposables.forEach((d) => d.dispose?.()); } };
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
  applyTransform(o, rec);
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
export function newRecord(kind, o = {}) {
  const base = { id: o.id || rid(), name: o.name, type: 'mesh', parent: o.parent ?? null, position: o.position || [0, 0, 0], rotation: o.rotation || [0, 0, 0], scale: o.scale || [1, 1, 1], visible: true, castShadow: true, receiveShadow: true, anim: [], behaviors: [], scripts: [], graph: null, tags: o.tags || [], physics: o.physics || { body: 'auto' } };
  if (PRIMITIVES[kind]) {
    base.name ||= PRIMITIVES[kind].label; base.geometry = { kind, params: { ...PRIMITIVES[kind].params, ...(o.params || {}) } };
    base.material = o.material || { preset: kind === 'plane' ? 'matte' : 'plastic', color: o.color || (kind === 'plane' ? '#9aa1ab' : kind === 'terrain' ? '#ffffff' : PALETTE[paletteI++ % PALETTE.length]), metalness: 0, roughness: kind === 'plane' ? 0.9 : 0.4 };
    if (kind === 'plane' || kind === 'terrain') base.castShadow = false;
    return base;
  }
  if (['sun', 'point', 'spot', 'hemisphere', 'ambient'].includes(kind)) {
    Object.assign(base, { type: 'light', castShadow: kind !== 'hemisphere' && kind !== 'ambient', name: base.name || { sun: 'Sun', point: 'Light bulb', spot: 'Spotlight', hemisphere: 'Sky light', ambient: 'Ambient light' }[kind], light: { kind: kind === 'sun' ? 'directional' : kind, color: o.color || '#ffffff', intensity: o.intensity ?? (kind === 'hemisphere' ? 0.45 : kind === 'ambient' ? 0.3 : 1), target: [0, 0, 0] } });
    if (!o.position) base.position = kind === 'sun' ? [6, 10, 4] : kind === 'spot' ? [3, 5, 3] : [0, 3, 0];
    return base;
  }
  if (kind === 'camera') return Object.assign(base, { type: 'camera', name: base.name || 'Camera', camera: { fov: 60, main: true }, position: o.position || [0, 3, 8], castShadow: false });
  if (kind === 'character') { const c = newCharacter(o.style, o.body, o.character || {}); return Object.assign(base, { type: 'character', name: base.name || (c.body !== 'adult' ? BODIES[c.body].label : STYLES[c.style].label), character: c, pose: o.pose || {}, ...(o.posePreset ? { posePreset: o.posePreset } : {}) }); }
  if (kind === 'model') return Object.assign(base, { type: 'model', name: base.name || 'Model', model: { assetId: o.assetId, format: o.format || 'glb' }, material: o.material || { override: false, color: '#cccccc' } });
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
