// Bringing model files into Enterprise 3D and Enterprise Engine. FBX files become GLB when they are added,
// so games load them fast and need no extra code to read them; the project notes what each file holds
// (meshes, a skeleton, animations) so the editor can tell characters from animation-only files.
import * as THREE from 'three';
import { GLTFLoader, GLTFExporter, FBXLoader } from 'three/addons';
import { fileTitle, isGenericClipName } from './clips.js';

export const MODEL_EXT = /\.(glb|gltf|fbx|obj|stl)$/i;
export const MODEL_ACCEPT = '.glb,.gltf,.fbx,.obj,.stl';
export const ANIM_ACCEPT = '.glb,.gltf,.fbx';
export const isModelFile = (f) => MODEL_EXT.test(f?.name || '');

// A 1×1 clear picture: texture files an FBX names on its maker's computer cannot be reached from here, and nothing is fetched for them.
const BLANK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';

/** Loading manager that only opens pictures packed inside the file, and says when they are all read. */
function packedOnly() {
  const m = new THREE.LoadingManager(); m.setURLModifier((u) => (/^(blob:|data:)/i.test(u) ? u : BLANK));
  let pending = 0; const waiting = [];
  const start = m.itemStart.bind(m), end = m.itemEnd.bind(m);
  m.itemStart = (u) => { pending++; start(u); };
  m.itemEnd = (u) => { pending = Math.max(0, pending - 1); end(u); if (!pending) waiting.splice(0).forEach((f) => f()); };
  m.settled = () => (pending ? new Promise((res) => { waiting.push(res); setTimeout(res, 8000); }) : Promise.resolve());
  return m;
}

/** FBX materials (Phong and Lambert) become the physically based kind the engine's lighting and GLB expect. */
function toStandard(m) {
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
export async function fbxToGlb(buf, name = 'Model.fbx') {
  const manager = packedOnly(); let root;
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
  let meshes = 0, bones = 0; gltf.scene.traverse((o) => { if (o.isMesh) meshes++; if (o.isBone) bones++; });
  const clips = (gltf.animations || []).map((c) => ({ name: c.name || '', duration: Math.round(c.duration * 100) / 100, generic: isGenericClipName(c.name) }));
  return { meshes, bones, clips };
}

/**
 * A picked or dropped model file, made into a project asset: FBX becomes GLB, and the asset notes what the
 * file holds. A file with animations but no meshes is an animation file (it lends its clips to models).
 */
export async function importModelFile(project, file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  let blob = file, name = file.name;
  if (ext === 'fbx') { blob = await fbxToGlb(await file.arrayBuffer(), file.name); name = file.name.replace(/\.fbx$/i, '.glb'); }
  let info = null;
  try { info = await readModelInfo(blob, ext === 'fbx' || ext === 'gltf' ? 'glb' : ext); } catch (e) { if (ext === 'fbx') throw e; } // a glTF that needs side files still goes in, as before
  const meta = info ? { ...info, animationOnly: info.meshes === 0 && info.clips.length > 0 } : {};
  if (ext === 'fbx') meta.from = 'fbx';
  return project.assets.add(blob, { name, type: 'model', meta });
}

/** Model files in the project whose animations another model could borrow. */
export function animationFiles(project, exceptId) {
  return project.assets.list('model').filter((a) => a.id !== exceptId && a.meta?.clips?.length);
}
