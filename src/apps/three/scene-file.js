// Scene files (.e3d): one scene together with every picture, model and sound it uses, to take it to another project
// or another computer. A zip holding scene.json (the scene and a list of its assets) and assets/<id>.<ext>.
// Nothing in a scene file runs when it opens: game scripts run only inside the game's own sandboxed frame when Play is
// pressed, and editor scripts only when someone presses Run.
import { zip, unzip, zipText } from '../../core/zip.js';
import { uid } from '../../core/dom.js';
import { mimeFromName, typeFromMime } from '../../core/project.js';

export const SCENE_FILE_EXT = 'e3d';
export const isSceneFile = (f) => /\.e3d$/i.test(f?.name || '');
const FORMAT = 'enterprise-3d-scene';
const VERSION = 1;
const ASSET_ID = /\bast_[a-z0-9]+\b/g;
const OBJECT_ID = /\bobj_[a-z0-9]+\b/g;
const TYPES = new Set(['image', 'video', 'audio', 'model', 'font', 'pdf', 'doc', 'table', 'file', 'data']);
const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1] || 'bin').toLowerCase();
// only kinds of file that cannot run as a page (no HTML, no SVG): anything else is kept as plain bytes
const SAFE_MIME = /^(image\/(png|jpeg|webp|gif|bmp|avif)|video\/[\w.+-]+|audio\/[\w.+-]+|model\/[\w.+-]+|font\/[\w.+-]+|application\/(pdf|zip|octet-stream))$/;
const safeMime = (name) => { const m = mimeFromName(name); return SAFE_MIME.test(m) ? m : 'application/octet-stream'; };

/** Ids of the project assets a scene uses, with the assets those use in turn (a video's proxy, say). */
export function sceneAssetIds(scene, project) {
  const found = new Set(); const queue = [JSON.stringify(scene)];
  while (queue.length) {
    for (const id of queue.pop().match(ASSET_ID) || []) {
      if (found.has(id)) continue;
      const a = project.assets.get(id); if (!a) continue;
      found.add(id); queue.push(JSON.stringify(a.meta || {}));
    }
  }
  return [...found];
}

/** The scene as a .e3d file (a zip Blob), and how many assets went with it. */
export async function writeSceneFile(scene, project) {
  const files = [], assets = [];
  for (const id of sceneAssetIds(scene, project)) {
    const a = project.assets.get(id); const b = await project.assets.blob(id); if (!a || !b) continue;
    const file = `assets/${id}.${extOf(a.name)}`;
    assets.push({ id, name: a.name, type: a.type, size: b.size, meta: a.meta || {}, internal: !!a.internal, file });
    files.push({ name: file, data: b });
  }
  const head = { format: FORMAT, version: VERSION, made: new Date().toISOString(), scene, assets };
  const blob = await zip([{ name: 'scene.json', data: JSON.stringify(head) }, ...files]);
  return { blob, assets: assets.length };
}

/** Reads a .e3d file: { head, entries, newer }. Throws a clear message for anything else. */
export async function readSceneFile(file) {
  const bad = () => new Error(`“${file?.name || 'This file'}” is not an Enterprise 3D scene file.`);
  let entries; try { entries = await unzip(file); } catch { throw bad(); }
  const j = entries.get('scene.json'); if (!j) throw bad();
  let head; try { head = JSON.parse(zipText(j)); } catch { throw bad(); }
  if (head?.format !== FORMAT || !head.scene || typeof head.scene !== 'object' || !Array.isArray(head.scene.objects)) throw bad();
  return { head, entries, newer: Number(head.version) > VERSION };
}

/** A copy of a JSON value with ids (matching `pattern`) changed by `map`; ids not in the map stay. */
export function remapIds(value, map, pattern = ASSET_ID) {
  const text = JSON.stringify(value ?? null);
  return JSON.parse(map.size ? text.replace(new RegExp(pattern.source, 'g'), (m) => map.get(m) || m) : text);
}

/**
 * Puts a scene file's assets into the project. One already there (same id, name and size) is used as it is; one whose
 * id is taken by something else comes in under a new id. The file's own idea of a picture's kind is not trusted: the
 * kind follows the file name, so nothing in a scene file can become a page that runs.
 * Returns { map (old id -> new id), added, reused }.
 */
export async function addSceneAssets(head, entries, project) {
  const map = new Map(), pending = []; let reused = 0;
  for (const a of Array.isArray(head.assets) ? head.assets : []) {
    if (typeof a?.id !== 'string' || !/^ast_[a-z0-9]+$/.test(a.id)) continue;
    const bytes = entries.get(typeof a.file === 'string' ? a.file : 'assets/' + a.id); if (!bytes) continue;
    const have = project.assets.get(a.id);
    if (have && have.size === bytes.length && have.name === a.name) { reused++; continue; }
    const id = have ? uid('ast') : a.id; if (id !== a.id) map.set(a.id, id);
    const name = String(a.name || 'Asset').slice(0, 200); const mime = safeMime(name);
    pending.push({ id, name, mime, type: TYPES.has(a.type) ? a.type : typeFromMime(mime, name), meta: a.meta && typeof a.meta === 'object' && !Array.isArray(a.meta) ? a.meta : {}, internal: !!a.internal, bytes });
  }
  for (const p of pending) await project.assets.add(new Blob([p.bytes], { type: p.mime }), { id: p.id, name: p.name, type: p.type, meta: remapIds(p.meta, map), internal: p.internal });
  return { map, added: pending.length, reused };
}

/** The file's scene, ready to join this project: assets renamed to their ids here, and an id of its own. */
export function sceneFromFile(head, map) {
  const s = remapIds(head.scene, map);
  s.id = 'scn_' + Math.random().toString(36).slice(2, 10);
  s.name = String(s.name || 'Imported scene').slice(0, 120);
  if (!Array.isArray(s.editorScripts)) delete s.editorScripts;
  return s;
}

/**
 * The file's objects for adding to the open scene: every object gets a new id (links between them, such as parents,
 * constraint targets and skin joints, follow), asset ids follow `map`, and names already used here get a number.
 */
export function objectsFromFile(head, map, takenNames = new Set()) {
  const objs = remapIds(head.scene.objects, map);
  const ids = new Map(); for (const r of objs) if (typeof r?.id === 'string') ids.set(r.id, 'obj_' + Math.random().toString(36).slice(2, 10));
  const out = remapIds(objs, ids, OBJECT_ID).filter((r) => r && typeof r === 'object' && typeof r.id === 'string');
  const known = new Set(out.map((r) => r.id));
  for (const r of out) {
    if (r.parent && !known.has(r.parent)) r.parent = null;
    let n = String(r.name || 'Object').slice(0, 120), base = n.replace(/ \d+$/, ''), i = 2;
    while (takenNames.has(n)) n = `${base} ${i++}`;
    r.name = n; takenNames.add(n);
  }
  return out;
}

/** How many scripts a scene holds (game scripts on objects, and editor scripts). */
export function countScripts(scene) {
  let n = Array.isArray(scene?.editorScripts) ? scene.editorScripts.length : 0;
  for (const r of scene?.objects || []) n += Array.isArray(r?.scripts) ? r.scripts.length : 0;
  return n;
}
