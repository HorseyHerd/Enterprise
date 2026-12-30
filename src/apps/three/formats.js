// More 3D file formats for Enterprise 3D and Enterprise Engine. Every file read here becomes a GLB when it is
// imported, so the editor, games and exports need nothing else to show it: Collada, 3DS, 3MF, PLY, text USD,
// MagicaVoxel, LightWave, AMF, VRML, KMZ, point clouds (PLY, PCD, XYZ, PTS) and motion capture (BVH). OBJ files that
// come with their .mtl, and glTF files that come with their .bin and pictures, are packed into one GLB too.
// Pictures and side files are looked up by name among the files picked or dropped with the model (or inside its zip):
// nothing is ever fetched from the internet or from the paths written inside a file.
// The readers live in vendor/three/formats.js, loaded the first time such a file is used.
import * as THREE from 'three';
import { GLTFLoader, GLTFExporter, OBJLoader } from 'three/addons';
import { packedOnly, toStandard, fbxToGlb } from './model-import.js';
import { fileTitle } from './clips.js';

let lib = null;
/** The extra readers and writers (loaded once, when first needed). */
export const formatsLib = () => (lib ||= import('../../../vendor/three/formats.js'));
const DRACO_PATH = new URL('../../../vendor/three/draco/', import.meta.url).href;

/* ============================== Side files ============================== */
/** Lower-case path tails of a file's path: "Model/Textures/Wood.png" → "model/textures/wood.png", "textures/wood.png", "wood.png". */
function tails(p) {
  const parts = String(p).replace(/\\/g, '/').toLowerCase().split('/').filter(Boolean);
  return parts.map((_, i) => parts.slice(i).join('/'));
}
/** A lookup of the side files by name and path, for one model. `list` holds {file, path}. */
export function sideFiles(list) {
  const map = new Map();
  for (const x of list || []) for (const t of tails(x.path || x.file.name)) if (!map.has(t)) map.set(t, x.file);
  return map;
}
/** Finds the side file a path inside a model file means ("C:\Users\me\tex\wood.png" finds "wood.png"); remembers what was asked for and not found. */
function resolver(sides) {
  const urls = new Map(), used = new Set(), missing = new Set();
  const find = (u) => {
    if (!sides?.size) return null;
    let k = String(u).split(/[?#]/)[0].replace(/\\/g, '/'); try { k = decodeURIComponent(k); } catch { /* keep as written */ }
    for (const t of tails(k.replace(/^[a-z]+:\/+/i, ''))) if (sides.has(t)) return t;
    return null;
  };
  const note = (u) => { const n = String(u).replace(/\\/g, '/').split(/[?#]/)[0].split('/').pop(); if (n && !/^(blob|data):/i.test(u)) missing.add(n); };
  return {
    url(u) {
      if (/^(blob:|data:)/i.test(u)) return u;
      const k = find(u); if (!k) { note(u); return null; }
      used.add(k); if (!urls.has(k)) urls.set(k, URL.createObjectURL(sides.get(k))); return urls.get(k);
    },
    async bytes(u) { const k = find(u); if (!k) { note(u); return null; } used.add(k); return new Uint8Array(await sides.get(k).arrayBuffer()); },
    file(u) { const k = find(u); if (k) used.add(k); return k ? sides.get(k) : null; },
    used, missing,
    revoke() { for (const v of urls.values()) URL.revokeObjectURL(v); urls.clear(); },
  };
}

/* ============================== Shared steps ============================== */
const BLANK_PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
const Z_UP = new THREE.Euler(-Math.PI / 2, 0, 0);

/** Lights and cameras stay out (scenes have their own); Phong and Lambert surfaces become the physically based kind. */
function tidy(root) {
  const drop = []; root.traverse((o) => { if (o.isLight || o.isCamera) drop.push(o); }); drop.forEach((o) => o.removeFromParent());
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry && !o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    o.material = Array.isArray(o.material) ? o.material.map(toStandard) : toStandard(o.material);
  });
}
/** Size of everything in meters (after the wrap's scale), and how many points and triangles it has. */
function measure(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root); let tris = 0, points = 0;
  root.traverse((o) => { const g = o.geometry; if (!g) return; const n = g.index ? g.index.count : g.attributes.position?.count || 0; if (o.isMesh) tris += n / 3; else if (o.isPoints) points += n; });
  return { size: box.isEmpty() ? [0, 0, 0] : box.getSize(new THREE.Vector3()).toArray().map((v) => Math.round(v * 1000) / 1000), tris: Math.round(tris), points };
}
/**
 * Files that do not say their unit: a model more than 500 units across was almost surely made in centimeters
 * (a 5-meter thing in meters is far more common than a 500-meter one); scans of objects are usually in millimeters.
 * The size shows after import, so a wrong guess is easy to see and to fix with Scale.
 */
function guessUnit(root, { scan = false } = {}) {
  root.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return 1; const d = box.getSize(new THREE.Vector3()).length();
  if (scan) return d > 500 ? 0.001 : 1;
  return d > 50000 ? 0.001 : d > 500 ? 0.01 : 1;
}
/**
 * Waits (a few seconds at most) until the pictures on the surfaces have loaded, so the GLB carries them; a picture
 * that never comes is left off its surface.
 */
async function imagesReady(root, ms = 5000) {
  const waiting = () => { const out = []; root.traverse((o) => { for (const m of [].concat(o.material || [])) for (const k of Object.keys(m || {})) { const t = m[k]; if (t?.isTexture && !t.isDataTexture && (!t.image || (t.image instanceof HTMLImageElement && !t.image.complete))) out.push([m, k]); } }); return out; };
  const t0 = performance.now(); let w = waiting();
  while (w.length && performance.now() - t0 < ms) { await new Promise((r) => setTimeout(r, 40)); w = waiting(); }
  for (const [m, k] of w) { m[k] = null; m.needsUpdate = true; }
}
/** Wraps what was read in a group named after the file, turned upright and sized in meters, and writes it as GLB. */
async function toGlb(root, name, { scale = 1, zUp = false, clips = [] } = {}) {
  await imagesReady(root);
  const wrap = new THREE.Group(); wrap.name = fileTitle(name); wrap.add(root);
  if (zUp) wrap.rotation.copy(Z_UP);
  if (scale !== 1) wrap.scale.setScalar(scale);
  const m = measure(wrap);
  const out = await new GLTFExporter().parseAsync(wrap, { binary: true, animations: clips, onlyVisible: false });
  return { blob: new Blob([out], { type: 'model/gltf-binary' }), ...m };
}
const readError = (name, kind, e) => new Error(`“${name}” could not be read as ${kind}: ${String(e?.message || e).replace(/^THREE\.\w+:\s*/, '')}`);

/* ============================== glTF: packed into one GLB, as it is ============================== */
const mimeOf = (bytes, uri = '') => {
  if (bytes?.[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes?.[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes?.[0] === 0x52 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
  const e = (String(uri).split(/[?#]/)[0].split('.').pop() || '').toLowerCase();
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' }[e] || 'image/png';
};
function dataBytes(uri) {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(uri); if (!m) return null;
  if (m[1]) return Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  return new TextEncoder().encode(decodeURIComponent(m[2]));
}
/** Reads the JSON part of a GLB. */
export function glbJson(buf) {
  const dv = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0);
  if (dv.getUint32(0, true) !== 0x46546c67) return null;
  const len = dv.getUint32(12, true); const bytes = new Uint8Array(dv.buffer, dv.byteOffset + 20, len);
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { return null; }
}
/** Writes a GLB from glTF JSON and its one binary chunk. */
function writeGlb(json, bin) {
  const enc = new TextEncoder().encode(JSON.stringify(json)); const jl = (enc.length + 3) & ~3; const bl = bin ? (bin.length + 3) & ~3 : 0;
  const total = 12 + 8 + jl + (bin ? 8 + bl : 0); const out = new Uint8Array(total); const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.set(enc, 20); out.fill(0x20, 20 + enc.length, 20 + jl);
  if (bin) { const at = 20 + jl; dv.setUint32(at, bl, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8); }
  return out;
}
/**
 * A .gltf file with its buffers and pictures (beside it, inside data: links, or among the side files), packed into
 * one GLB without reading it into a scene first: everything in it, extensions included, stays as it was.
 */
export async function packGltf(text, name, sides) {
  let json; try { json = JSON.parse(text); } catch (e) { throw readError(name, 'glTF', e); }
  const res = resolver(sides); const parts = []; let size = 0;
  const add = (u8) => { const at = size; parts.push(u8); size += u8.byteLength; const pad = ((size + 3) & ~3) - size; if (pad) { parts.push(new Uint8Array(pad)); size += pad; } return at; };
  const starts = [];
  for (const [i, b] of (json.buffers || []).entries()) {
    const bytes = b.uri == null ? null : /^data:/i.test(b.uri) ? dataBytes(b.uri) : await res.bytes(b.uri);
    if (!bytes) throw new Error(`“${name}” needs its file “${String(b.uri || 'buffer').split('/').pop()}”. Pick it together with the .gltf file, or import the whole folder as a zip.`);
    starts[i] = add(bytes.subarray(0, Math.min(bytes.byteLength, b.byteLength ?? bytes.byteLength)));
  }
  for (const v of json.bufferViews || []) { v.byteOffset = (v.byteOffset || 0) + (starts[v.buffer] || 0); v.buffer = 0; }
  for (const img of json.images || []) {
    if (img.uri == null) continue;
    let bytes = /^data:/i.test(img.uri) ? dataBytes(img.uri) : await res.bytes(img.uri); let mime = img.mimeType || mimeOf(bytes, img.uri);
    if (!bytes) { bytes = BLANK_PNG; mime = 'image/png'; } // a picture that is not there shows plain
    delete img.uri; json.bufferViews ||= [];
    img.bufferView = json.bufferViews.push({ buffer: 0, byteOffset: add(bytes), byteLength: bytes.byteLength }) - 1; img.mimeType = mime;
  }
  if (size) json.buffers = [{ byteLength: size }]; else delete json.buffers;
  const bin = new Uint8Array(size); let o = 0; for (const p of parts) { bin.set(p, o); o += p.byteLength; }
  return { bytes: writeGlb(json, size ? bin : null), missing: [...res.missing] };
}

/** GLB files with compressed meshes (Draco or meshopt) are opened and written out plainly, so every part of Enterprise can read them. */
export async function plainGlb(buf, name = 'Model.glb') {
  const json = glbJson(buf); const used = json?.extensionsUsed || [];
  if (!used.includes('KHR_draco_mesh_compression') && !used.includes('EXT_meshopt_compression')) return null;
  const L = await formatsLib(); const loader = new GLTFLoader(packedOnly());
  const draco = new L.DRACOLoader().setDecoderPath(DRACO_PATH); loader.setDRACOLoader(draco); loader.setMeshoptDecoder(L.MeshoptDecoder);
  let gltf; try { gltf = await new Promise((res, rej) => loader.parse(buf, '', res, rej)); } catch (e) { throw readError(name, 'a compressed glTF file', e); } finally { draco.dispose(); }
  const out = await new GLTFExporter().parseAsync(gltf.scene, { binary: true, animations: gltf.animations || [], onlyVisible: false });
  return new Uint8Array(out);
}

/* ============================== Point clouds ============================== */
const MAX_POINTS = 20_000_000; // more than this is thinned out evenly (a laptop still turns it smoothly)
/** Points from positions (and colors 0–1 in sRGB, or none), as a points object. */
function pointsObject(pos, col, name) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (col) { const c = new THREE.Color(); for (let i = 0; i < col.length; i += 3) { c.setRGB(col[i], col[i + 1], col[i + 2], THREE.SRGBColorSpace); col[i] = c.r; col[i + 1] = c.g; col[i + 2] = c.b; } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: !!col, color: col ? 0xffffff : 0xb8c0cc })); p.name = name; return p;
}
/**
 * Text point clouds, read piece by piece so big laser scans fit: "x y z", "x y z r g b", "x y z intensity" or
 * "x y z intensity r g b" (PTS files start with the number of points). Colors may be 0–255 or 0–1.
 */
async function readTextPoints(file) {
  const total = file.size; let stride = 1, known = 0, cols = 0, kept = 0, seen = 0, cap = 1 << 20;
  let pos = new Float32Array(cap * 3), col = null, max = 0, intensity = null;
  const grow = () => { cap *= 2; const p = new Float32Array(cap * 3); p.set(pos); pos = p; if (col) { const c = new Float32Array(cap * 3); c.set(col); col = c; } if (intensity) { const t = new Float32Array(cap); t.set(intensity); intensity = t; } };
  let first = true, sampleBytes = 0, sampleLines = 0;
  const line = (s) => {
    if (!s || s[0] === '#' || s[0] === '/') return;
    const v = s.trim().split(/[\s,;]+/); if (!v[0]) return;
    if (first && v.length === 1 && /^\d+$/.test(v[0])) { known = +v[0]; stride = Math.max(1, Math.ceil(known / MAX_POINTS)); first = false; return; }
    if (v.length < 3) return;
    const x = +v[0], y = +v[1], z = +v[2]; if (!Number.isFinite(x + y + z)) return;
    if (!cols) { cols = v.length; if (cols >= 6) col = new Float32Array(cap * 3); else if (cols === 4) intensity = new Float32Array(cap); }
    first = false; if (seen++ % stride) return;
    if (kept >= cap) grow();
    pos[kept * 3] = x; pos[kept * 3 + 1] = y; pos[kept * 3 + 2] = z;
    if (col) { const o = cols >= 7 ? 4 : 3; for (let k = 0; k < 3; k++) { const c = +v[o + k] || 0; col[kept * 3 + k] = c; if (c > max) max = c; } }
    else if (intensity) intensity[kept] = +v[3] || 0;
    kept++;
  };
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    const text = rest + value; const lines = text.split(/\r?\n/); rest = lines.pop();
    if (!known && stride === 1 && sampleLines < 2000) { sampleBytes += value.length; sampleLines += lines.length; if (sampleLines >= 2000) stride = Math.max(1, Math.ceil(total / (sampleBytes / sampleLines) / MAX_POINTS)); }
    for (const l of lines) line(l);
  }
  line(rest);
  if (!kept) throw new Error(`“${file.name}” has no points in it (each line should have x y z).`);
  pos = pos.slice(0, kept * 3);
  if (col) { col = col.slice(0, kept * 3); if (max > 1.0001) for (let i = 0; i < col.length; i++) col[i] /= 255; }
  else if (intensity) { let lo = Infinity, hi = -Infinity; for (let i = 0; i < kept; i++) { lo = Math.min(lo, intensity[i]); hi = Math.max(hi, intensity[i]); } if (hi > lo) { col = new Float32Array(kept * 3); for (let i = 0; i < kept; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = (intensity[i] - lo) / (hi - lo); } }
  return { object: pointsObject(pos, col, fileTitle(file.name)), thinned: stride > 1 ? stride : 0, total: known || seen };
}

/* ============================== Motion capture ============================== */
/** A BVH file becomes an animation-only GLB: the skeleton's parts (no mesh) and one clip, in meters. */
async function bvhToGlb(file, L) {
  let r; try { r = new L.BVHLoader().parse(await file.text()); } catch (e) { throw readError(file.name, 'motion capture (BVH)', e); }
  const root = r.skeleton.bones[0]; root.updateMatrixWorld(true);
  // BVH files have no unit: most are centimeters or inches. A person is about 1.7 m tall, so measure the skeleton.
  let lo = Infinity, hi = -Infinity; const v = new THREE.Vector3();
  for (const b of r.skeleton.bones) { b.getWorldPosition(v); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
  const tall = hi - lo; const scale = tall > 30 ? 0.01 : tall > 3.5 ? 0.0254 : 1;
  const holder = new THREE.Group(); holder.name = 'Skeleton'; holder.add(root);
  // end sites carry no motion and share one name: leave them out
  const ends = []; root.traverse((b) => { if (b.name === 'ENDSITE') ends.push(b); }); ends.forEach((b) => b.removeFromParent());
  const clip = r.clip; clip.name = fileTitle(file.name);
  return toGlb(holder, file.name, { scale, clips: [clip] });
}

/* ============================== Reading a file ============================== */
async function unitsOfUsd(text) {
  const up = /upAxis\s*=\s*"([YZ])"/.exec(text)?.[1]; const mpu = +(/metersPerUnit\s*=\s*([\d.eE+-]+)/.exec(text)?.[1] || 0);
  return { zUp: up === 'Z', scale: mpu > 0 ? mpu : 1 };
}
const isCrate = (b) => b?.[0] === 0x50 && b[1] === 0x58 && b[2] === 0x52 && b[3] === 0x2d && b[4] === 0x55 && b[5] === 0x53 && b[6] === 0x44 && b[7] === 0x43;

/**
 * Reads one model file in a format of CONVERT_EXT (or an OBJ with its .mtl, or a glTF with side files) and writes
 * it as GLB. Returns the GLB, what was read and anything worth telling (pictures not found, points thinned out).
 */
export async function convertToGlb(file, ext, sideList = []) {
  const name = file.name; const sides = sideFiles(sideList); const res = resolver(sides); const L = await formatsLib();
  const manager = packedOnly(res); manager.addHandler(/\.tga$/i, new L.TGALoader(manager));
  let out, notes = [];
  try {
    switch (ext) {
      case 'gltf': { const p = await packGltf(await file.text(), name, sides); const plain = await plainGlb(p.bytes.buffer, name); const bytes = plain || p.bytes; out = { blob: new Blob([bytes], { type: 'model/gltf-binary' }) }; res.missing.clear(); p.missing.forEach((m) => res.missing.add(m)); break; }
      case 'fbx': out = { blob: await fbxToGlb(await file.arrayBuffer(), name, manager) }; break; // with its pictures
      case 'obj': { // with its materials: the .mtl named inside it
        const text = await file.text(); const lib = /^\s*mtllib\s+(.+?)\s*$/m.exec(text)?.[1]; const mtlFile = lib && res.file(lib);
        const loader = new OBJLoader(manager);
        if (mtlFile) { const mtl = new L.MTLLoader(manager).parse(await mtlFile.text(), ''); mtl.preload(); loader.setMaterials(mtl); }
        else if (lib) res.missing.add(lib.split(/[\\/]/).pop());
        const root = loader.parse(text); await manager.settled(); tidy(root); out = await toGlb(root, name, { scale: guessUnit(root) }); break;
      }
      case 'dae': {
        let c; try { c = new L.ColladaLoader(manager).parse(await file.text(), ''); } catch (e) { throw readError(name, 'Collada (DAE)', e); }
        if (!c?.scene) throw readError(name, 'Collada (DAE)', 'nothing in it could be shown');
        await manager.settled(); const clips = c.scene.animations || []; tidy(c.scene); out = await toGlb(c.scene, name, { clips }); break; // the reader applies the file's unit and up axis
      }
      case 'kmz': {
        let c; try { c = new L.KMZLoader().parse(await file.arrayBuffer()); } catch (e) { throw readError(name, 'KMZ', e); }
        tidy(c.scene); out = await toGlb(c.scene, name); break;
      }
      case '3ds': {
        let g; try { g = new L.TDSLoader(manager).parse(await file.arrayBuffer(), ''); } catch (e) { throw readError(name, '3DS', e); }
        await manager.settled(); tidy(g); out = await toGlb(g, name, { zUp: true, scale: guessUnit(g) }); break;
      }
      case '3mf': {
        const buf = await file.arrayBuffer(); let g; try { g = new L.ThreeMFLoader(manager).parse(buf); } catch (e) { throw readError(name, '3MF', e); }
        let unit = 'millimeter'; try { const zip = L.unzipSync(new Uint8Array(buf)); const k = Object.keys(zip).find((n) => /\.model$/i.test(n)); if (k) unit = /<model[^>]*\sunit\s*=\s*"(\w+)"/i.exec(L.strFromU8(zip[k]).slice(0, 4000))?.[1]?.toLowerCase() || unit; } catch { /* the reader managed; the unit stays millimeters */ }
        const scale = { micron: 1e-6, millimeter: 0.001, centimeter: 0.01, inch: 0.0254, foot: 0.3048, meter: 1 }[unit] ?? 0.001;
        await manager.settled(); tidy(g); out = await toGlb(g, name, { zUp: true, scale }); break;
      }
      case 'amf': {
        let g; try { g = new L.AMFLoader().parse(await file.arrayBuffer()); } catch (e) { throw readError(name, 'AMF', e); }
        tidy(g); out = await toGlb(g, name, { zUp: true, scale: 0.001 }); break; // the reader gives millimeters
      }
      case 'ply': {
        let geo; try { geo = new L.PLYLoader().parse(await file.arrayBuffer()); } catch (e) { throw readError(name, 'PLY', e); }
        if (!geo.attributes.position?.count) throw readError(name, 'PLY', 'it has no points');
        const hasColor = !!geo.attributes.color; let obj;
        if (geo.index) { if (!geo.attributes.normal) geo.computeVertexNormals(); obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: hasColor ? 0xffffff : 0xc8ccd2, vertexColors: hasColor, roughness: 0.8 })); }
        else obj = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: hasColor, color: hasColor ? 0xffffff : 0xb8c0cc }));
        obj.name = fileTitle(name); out = await toGlb(obj, name, { scale: guessUnit(obj, { scan: !!geo.index }) }); break;
      }
      case 'pcd': {
        let p; try { p = new L.PCDLoader().parse(await file.arrayBuffer()); } catch (e) { throw readError(name, 'a point cloud (PCD)', e); }
        p.material = new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: !!p.geometry.attributes.color, color: p.geometry.attributes.color ? 0xffffff : 0xb8c0cc }); p.name = fileTitle(name);
        out = await toGlb(p, name); break;
      }
      case 'xyz': case 'pts': {
        const r = await readTextPoints(file); out = await toGlb(r.object, name, { scale: guessUnit(r.object) });
        if (r.thinned) notes.push(`It has ${r.total.toLocaleString()} points; every ${r.thinned === 2 ? 'second' : r.thinned + 'th'} one was kept so it stays smooth to work with.`);
        break;
      }
      case 'vox': {
        let chunks; try { chunks = new L.VOXLoader().parse(await file.arrayBuffer()); } catch (e) { throw readError(name, 'MagicaVoxel (VOX)', e); }
        const g = new THREE.Group(); for (const c of chunks) g.add(new L.VOXMesh(c));
        out = await toGlb(g, name, { scale: 0.05 }); notes.push('Each voxel is 5 cm; change Scale to make it bigger or smaller.'); break;
      }
      case 'lwo': {
        let r; try { r = new L.LWOLoader(manager).parse(await file.arrayBuffer(), '', fileTitle(name)); } catch (e) { throw readError(name, 'LightWave (LWO)', e); }
        const g = new THREE.Group(); for (const m of r.meshes || []) g.add(m); await manager.settled(); tidy(g); out = await toGlb(g, name, { scale: guessUnit(g) }); break;
      }
      case 'wrl': {
        let s; try { s = new L.VRMLLoader(manager).parse(await file.text(), ''); } catch (e) { throw readError(name, 'VRML', e); }
        await manager.settled(); s.background = null; const g = new THREE.Group();
        g.add(...s.children); const dome = []; g.traverse((o) => { if (o.renderOrder === -Infinity) dome.push(o); });
        for (const o of dome) o.removeFromParent(); // the file's sky and ground dome: the scene has its own
        tidy(g); out = await toGlb(g, name); break;
      }
      case 'usdz': case 'usda': case 'usd': {
        let bytes = new Uint8Array(await file.arrayBuffer()); let text = '';
        if (ext === 'usdz') {
          let zip; try { zip = L.unzipSync(bytes); } catch (e) { throw readError(name, 'USDZ', e); }
          const first = Object.keys(zip)[0]; if (first && isCrate(zip[first])) throw new Error(`“${name}” holds binary USD (USDC), which Enterprise cannot read yet. Save it as text USD (.usda), GLB or FBX in the program that made it.`);
          text = first ? L.strFromU8(zip[first]).slice(0, 20000) : '';
        } else {
          if (isCrate(bytes)) throw new Error(`“${name}” is binary USD (USDC), which Enterprise cannot read yet. Save it as text USD (.usda), GLB or FBX in the program that made it.`);
          text = L.strFromU8(bytes); bytes = L.zipSync({ [fileTitle(name).replace(/[^\w.-]+/g, '_') + '.usda']: bytes }); // the reader takes a USDZ package
        }
        let g; try { g = new L.USDZLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); } catch (e) { throw readError(name, 'USD', e); }
        const u = await unitsOfUsd(text); tidy(g); out = await toGlb(g, name, u); break;
      }
      case 'bvh': out = await bvhToGlb(file, L); break;
      default: throw new Error(`Enterprise cannot read “.${ext}” files.`);
    }
  } finally { res.revoke(); }
  const missing = [...res.missing];
  if (missing.length) {
    const pics = missing.every((n) => /\.(png|jpe?g|gif|bmp|webp|avif|tga|tiff?|dds|ktx2?|exr|hdr|psd)$/i.test(n)), one = missing.length === 1;
    const what = pics ? (one ? 'A picture was' : `${missing.length} pictures were`) : (one ? 'A file the model uses was' : `${missing.length} files the model uses were`);
    notes.unshift(`${what} not found (${missing.slice(0, 4).join(', ')}${missing.length > 4 ? '…' : ''}). Import ${one ? 'it' : 'them'} together with the model, or the whole folder as a zip.`);
  }
  return { blob: out.blob, name: name.replace(/\.\w+$/, '.glb'), size: out.size, notes, missing };
}

/* ============================== Writing ============================== */
/** PLY: one file with every shape (and point cloud), in world space, with vertex colors when they have them. */
export async function exportPLY(root) {
  const L = await formatsLib(); root.updateMatrixWorld(true);
  const out = new L.PLYExporter().parse(root, null, { binary: true, littleEndian: true });
  if (!out || !out.byteLength) throw new Error('There is nothing to export as PLY.');
  return new Blob([out], { type: 'application/octet-stream' });
}
/** USDZ: shapes with their materials and pictures, for Apple devices (AR Quick Look) and USD pipelines. */
export async function exportUSDZ(root) {
  const L = await formatsLib(); const swapped = [];
  root.traverse((o) => { // USDZ files only know the physically based surface
    if (!o.isMesh) return; const mats = Array.isArray(o.material) ? o.material : [o.material];
    const conv = mats.map((m) => (m && !m.isMeshStandardMaterial ? toStandard(m.isMeshBasicMaterial ? new THREE.MeshLambertMaterial({ color: m.color, map: m.map }) : m) : m));
    if (conv.some((m, i) => m !== mats[i])) { swapped.push([o, o.material]); o.material = Array.isArray(o.material) ? conv : conv[0]; }
  });
  try { const out = await new L.USDZExporter().parseAsync(root, { maxTextureSize: 2048 }); return new Blob([out], { type: 'model/vnd.usdz+zip' }); }
  finally { for (const [o, m] of swapped) o.material = m; }
}
