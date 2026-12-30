// Bringing model files into Enterprise 3D and Enterprise Engine. FBX and most other formats become GLB when they are
// added (formats.js reads them), so games load them fast and need no extra code to read them; the project notes what
// each file holds (meshes, a skeleton, animations) so the editor can tell characters from animation-only files.
// A model's pictures and side files come along when they are picked or dropped with it, or packed in a zip with it.
import * as THREE from 'three';
import { GLTFLoader, GLTFExporter, FBXLoader } from 'three/addons';
import { fileTitle, isGenericClipName } from './clips.js';
import { unzip } from '../../core/zip.js';

/** Formats turned into GLB by formats.js, by file extension. */
export const CONVERT_EXT = ['dae', '3ds', '3mf', 'ply', 'usdz', 'usda', 'usd', 'vox', 'bvh', 'lwo', 'amf', 'pcd', 'xyz', 'pts', 'wrl', 'kmz'];
export const MODEL_EXT = new RegExp(`\\.(glb|gltf|fbx|obj|stl|${CONVERT_EXT.join('|')})$`, 'i');
/** Files that can come along with a model: pictures, glTF buffers and OBJ materials. */
export const SIDE_EXT = /\.(png|jpe?g|webp|gif|bmp|tga|tiff?|bin|mtl|ktx2|dds)$/i;
export const MODEL_ACCEPT = '.glb,.gltf,.fbx,.obj,.stl,' + CONVERT_EXT.map((e) => '.' + e).join(',');
/** For the Import 3D model picker: models, the files that come with them, and zips holding both. */
export const MODEL_PICK_ACCEPT = MODEL_ACCEPT + ',.zip,.bin,.mtl,.png,.jpg,.jpeg,.webp,.tga,.bmp';
export const ANIM_ACCEPT = '.glb,.gltf,.fbx,.bvh,.dae';
export const isModelFile = (f) => MODEL_EXT.test(f?.name || '');
const extOf = (n) => (String(n).split('.').pop() || '').toLowerCase();
/** Plain names for the formats, for messages and menus. */
export const FORMAT_NAMES = {
  glb: 'GLB', gltf: 'glTF', fbx: 'FBX', obj: 'OBJ', stl: 'STL', dae: 'Collada (DAE)', '3ds': '3DS', '3mf': '3MF', ply: 'PLY', usdz: 'USDZ', usda: 'USD (text)', usd: 'USD',
  vox: 'MagicaVoxel (VOX)', bvh: 'motion capture (BVH)', lwo: 'LightWave (LWO)', amf: 'AMF', pcd: 'point cloud (PCD)', xyz: 'point cloud (XYZ)', pts: 'point cloud (PTS)', wrl: 'VRML', kmz: 'KMZ',
};
/** The formats in one line, for help and messages. */
export const FORMATS_TEXT = 'GLB, glTF, FBX, OBJ, STL, USDZ and text USD, Collada (DAE), 3DS, 3MF, PLY, KMZ, VRML, LightWave, AMF, MagicaVoxel, point clouds (PLY, PCD, XYZ, PTS) and motion capture (BVH)';

// A 1×1 clear picture: texture files an FBX names on its maker's computer cannot be reached from here, and nothing is fetched for them.
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';

/**
 * Loading manager that only opens pictures packed inside the file (or, given a lookup of the side files that came
 * with it, those), and says when they are all read. Nothing is fetched from paths written inside a file.
 */
export function packedOnly(sides = null) {
  const m = new THREE.LoadingManager(); m.setURLModifier((u) => (/^(blob:|data:)/i.test(u) ? u : sides?.url(u) || BLANK));
  let pending = 0; const waiting = [];
  const start = m.itemStart.bind(m), end = m.itemEnd.bind(m);
  m.itemStart = (u) => { pending++; start(u); };
  m.itemEnd = (u) => { pending = Math.max(0, pending - 1); end(u); if (!pending) waiting.splice(0).forEach((f) => f()); };
  m.settled = () => (pending ? new Promise((res) => { waiting.push(res); setTimeout(res, 8000); }) : Promise.resolve());
  return m;
}

/** FBX materials (Phong and Lambert) become the physically based kind the engine's lighting and GLB expect. */
export function toStandard(m) {
  if (!m || m.isMeshStandardMaterial || m.isMeshBasicMaterial) return m;
  const s = new THREE.MeshStandardMaterial({
    name: m.name, color: m.color ? m.color.clone() : new THREE.Color(0xcccccc), map: m.map || null, normalMap: m.normalMap || null,
    emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0), emissiveMap: m.emissiveMap || null, emissiveIntensity: m.emissiveIntensity ?? 1,
    alphaMap: m.alphaMap || null, aoMap: m.aoMap || null, transparent: !!m.transparent, opacity: m.opacity ?? 1, side: m.side ?? THREE.FrontSide,
    vertexColors: !!m.vertexColors, alphaTest: m.alphaTest || 0, flatShading: !!m.flatShading, metalness: 0,
    roughness: m.shininess != null ? Math.min(0.95, Math.max(0.15, Math.sqrt(2 / (m.shininess + 2)))) : 0.7,
  });
  if (m.bumpMap) { s.bumpMap = m.bumpMap; s.bumpScale = m.bumpScale ?? 1; }
  return s;
}

/** Turns an FBX file (binary or text, version 7 or newer) into a GLB file with the same meshes, skeleton and animations. */
export async function fbxToGlb(buf, name = 'Model.fbx', manager = packedOnly()) {
  let root;
  try { root = new FBXLoader(manager).parse(buf, ''); }
  catch (e) { throw new Error(`“${name}” could not be read as an FBX file: ${String(e?.message || e).replace(/^THREE\.FBXLoader: /, '')}`); }
  await manager.settled();
  const clips = root.animations || [];
  const drop = []; root.traverse((o) => { if (o.isLight || o.isCamera) drop.push(o); }); drop.forEach((o) => o.removeFromParent()); // scenes have their own lights and cameras
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.material = Array.isArray(o.material) ? o.material.map(toStandard) : toStandard(o.material);
  });
  // FBX files say how long one of their units is (most use centimeters); Enterprise uses meters.
  const unit = +root.userData.unitScaleFactor; let scale = unit > 0 ? unit / 100 : 1;
  const box = new THREE.Box3().setFromObject(root);
  if (!box.isEmpty() && box.getSize(new THREE.Vector3()).length() * scale > 60) scale *= 0.01; // still giant: it was made in centimeters
  const wrap = new THREE.Group(); wrap.name = fileTitle(name); wrap.add(root); wrap.scale.setScalar(scale);
  const out = await new GLTFExporter().parseAsync(wrap, { binary: true, animations: clips, onlyVisible: false });
  return new Blob([out], { type: 'model/gltf-binary' });
}

/** What a model file holds: how many meshes and bones, and its animations (names and lengths in seconds). */
export async function readModelInfo(blob, format = 'glb') {
  if (format === 'obj' || format === 'stl') return { meshes: 1, bones: 0, clips: [] };
  const buf = await blob.arrayBuffer();
  const gltf = await new Promise((res, rej) => new GLTFLoader(packedOnly()).parse(buf, '', res, rej));
  gltf.scene.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = box.isEmpty() ? null : box.getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 1000) / 1000);
  let meshes = 0, bones = 0, points = 0; gltf.scene.traverse((o) => { if (o.isMesh || o.isLine) meshes++; if (o.isPoints) { meshes++; points += o.geometry?.attributes.position?.count || 0; } if (o.isBone) bones++; });
  const clips = (gltf.animations || []).map((c) => ({ name: c.name || '', duration: Math.round(c.duration * 100) / 100, generic: isGenericClipName(c.name) }));
  return { meshes, bones, clips, ...(points ? { points } : {}), ...(size ? { size } : {}) };
}

/**
 * A picked or dropped model file, made into a project asset: FBX and the other formats become GLB, compressed
 * glTF is opened up, and the asset notes what the file holds. `sides` are the files that came with it ({file, path}:
 * pictures, .bin, .mtl). A file with animations but no meshes is an animation file (it lends its clips to models).
 * The asset carries `notes` (not saved): things worth telling, such as pictures that were not found.
 */
export async function importModelFile(project, file, sides = []) {
  const ext = extOf(file.name);
  let blob = file, name = file.name, notes = [], from = null, size = null;
  const convert = CONVERT_EXT.includes(ext) || ext === 'gltf' || ext === 'obj' || (ext === 'fbx' && sides.length); // OBJ too: its unit is guessed the same way with or without materials
  if (convert) {
    const F = await import('./formats.js');
    const r = await F.convertToGlb(file, ext, sides); blob = r.blob; name = r.name; notes = r.notes; size = r.size; from = ext;
  } else if (ext === 'fbx') { blob = await fbxToGlb(await file.arrayBuffer(), file.name); name = file.name.replace(/\.fbx$/i, '.glb'); from = 'fbx'; }
  else if (ext === 'glb') { // compressed meshes are opened up, so games and every tool here read them
    const head = await file.slice(0, 20).arrayBuffer(); const dv = new DataView(head);
    const jsonLen = dv.byteLength >= 20 && dv.getUint32(0, true) === 0x46546c67 ? dv.getUint32(12, true) : 0;
    const packed = jsonLen && /KHR_draco_mesh_compression|EXT_meshopt_compression/.test(await file.slice(20, 20 + jsonLen).text());
    if (packed) {
      const F = await import('./formats.js'); const buf = await file.arrayBuffer(); const plain = await F.plainGlb(buf, file.name);
      if (plain) { blob = new Blob([plain], { type: 'model/gltf-binary' }); notes.push('Its compressed meshes were opened up so everything in Enterprise can read them.'); }
    }
  }
  let info = null;
  try { info = await readModelInfo(blob, ext === 'obj' && !from ? 'obj' : ext === 'stl' ? 'stl' : 'glb'); }
  catch (e) { if (from || ext === 'glb') throw new Error(`“${file.name}” could not be read: ${String(e?.message || e).replace(/^THREE\.\w+:\s*/, '')}`); }
  const meta = info ? { ...info, animationOnly: info.meshes === 0 && info.clips.length > 0 } : {};
  if (from) meta.from = from;
  if (size) meta.size = size;
  const a = await project.assets.add(blob, { name, type: 'model', meta });
  if (a) Object.defineProperty(a, 'notes', { value: notes, enumerable: false, configurable: true, writable: true });
  return a;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', tga: 'image/x-tga', tif: 'image/tiff', tiff: 'image/tiff' };
/** The best of several files that hold the same model (asset packs often carry GLB, FBX and OBJ of one thing). */
const PREFER = ['glb', 'gltf', 'fbx', 'usdz', 'dae', 'obj', '3ds', '3mf', 'kmz', 'ply', 'stl'];
function bestOf(models) {
  const byTitle = new Map();
  for (const m of models) {
    const t = fileTitle(m.file.name).toLowerCase(); const i = PREFER.indexOf(extOf(m.file.name)); const rank = i < 0 ? 99 : i;
    const cur = byTitle.get(t); if (!cur || rank < cur.rank) byTitle.set(t, { m, rank });
  }
  return [...byTitle.values()].map((x) => x.m);
}
/**
 * Picked or dropped files, sorted out: each model file with the files it needs (pictures, .bin, .mtl) that were
 * picked or dropped with it, or packed in the same zip. Returns { models: [{file, sides}], others } where others are
 * the files that belong to no model (they go on as usual: pictures, sounds, lighting).
 */
export async function gatherModelFiles(files) {
  const loose = [], others = [], groups = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      let entries; try { entries = await unzip(f); } catch { others.push(f); continue; }
      const list = [];
      for (const [path, bytes] of entries) {
        if (path.endsWith('/') || /(^|\/)(__MACOSX\/|\._)/.test(path)) continue;
        const n = path.split('/').pop(); list.push({ file: new File([bytes], n, { type: MIME[extOf(n)] || '' }), path });
      }
      const zm = list.filter((x) => isModelFile(x.file));
      if (zm.length) groups.push({ models: bestOf(zm), sides: list.filter((x) => !isModelFile(x.file) && SIDE_EXT.test(x.file.name)) });
      else others.push(f);
    } else if (isModelFile(f) || SIDE_EXT.test(f.name)) loose.push({ file: f, path: f.webkitRelativePath || f.name });
    else others.push(f);
  }
  const lm = loose.filter((x) => isModelFile(x.file));
  if (lm.length) groups.unshift({ models: lm, sides: loose.filter((x) => !isModelFile(x.file)) });
  else others.push(...loose.map((x) => x.file)); // pictures with no model: the usual way (textures, sprites)
  return { models: groups.flatMap((g) => g.models.map((m) => ({ file: m.file, sides: g.sides }))), others };
}

/** Model files in the project whose animations another model could borrow. */
export function animationFiles(project, exceptId) {
  return project.assets.list('model').filter((a) => a.id !== exceptId && a.meta?.clips?.length);
}
