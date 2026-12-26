// The shared Project: one place where every Enterprise app keeps its work, so switching apps
// carries everything over. Media lives in a shared asset library (blobs in IndexedDB).
import { store, requestPersistence } from './store.js';
import { bus } from './bus.js';
import { uid, debounce } from './dom.js';
import { zip, unzip, zipText } from './zip.js';

const LAST = 'enterprise.lastProject';
const urlCache = new Map();

/**
 * Hidden analysis data (camera tracks, stabilizing, subject masks) that no clip uses any more. Re-tracking and
 * removing keep the old data while the project is open, so Undo can bring it back; it is dropped on the next open.
 */
async function pruneHidden(p) {
  const used = JSON.stringify(p.data || {});
  const drop = (p.assets || []).filter((a) => a.internal && !a.id.startsWith('photo-') && !used.includes(a.id));
  if (!drop.length) return;
  for (const a of drop) { try { await store.del('blobs', a.id); } catch { /* already gone */ } }
  const gone = new Set(drop.map((a) => a.id)); p.assets = p.assets.filter((a) => !gone.has(a.id));
  try { await store.put('projects', p.id, p); } catch { /* saved with the next change */ }
}

function blank(name) {
  const t = Date.now();
  return { id: uid('prj'), name, created: t, modified: t, version: 1, data: {}, assets: [] };
}

export const project = {
  current: null,
  dirty: false,
  saving: false,

  async init() {
    await store.ready(); requestPersistence();
    let id = null; try { id = localStorage.getItem(LAST); } catch { }
    let p = id ? await store.get('projects', id) : null;
    if (!p) { const all = await project.list(); if (all.length) p = await store.get('projects', all[0].id); }
    if (!p) { p = blank('My First Project'); p.data.__new = true; await store.put('projects', p.id, p); }
    project.current = p; remember(p.id);
    bus.emit('project:open', p);
    return p;
  },

  async list() {
    const all = (await store.all('projects')) || [];
    return all.map((p) => ({ id: p.id, name: p.name, modified: p.modified, created: p.created, assets: p.assets?.length || 0, thumb: p.thumb || null, apps: Object.keys(p.data || {}).filter((k) => !k.startsWith('__')) }))
      .sort((a, b) => b.modified - a.modified);
  },

  async open(id) {
    if (project.dirty) await project.save();
    const p = await store.get('projects', id); if (!p) throw new Error('Project not found');
    revokeAll(); project.current = p; remember(id);
    await pruneHidden(p);
    bus.emit('project:open', p);
    return p;
  },

  async create(name = 'Untitled Project') {
    if (project.dirty) await project.save();
    const p = blank(name); await store.put('projects', p.id, p);
    revokeAll(); project.current = p; remember(p.id); bus.emit('project:open', p);
    return p;
  },

  async rename(name) { project.current.name = name; project.touch(); bus.emit('project:renamed', name); },

  async remove(id) {
    const p = await store.get('projects', id); if (!p) return;
    for (const a of p.assets || []) await store.del('blobs', a.id);
    await store.del('projects', id);
    if (project.current?.id === id) { const all = await project.list(); if (all.length) await project.open(all[0].id); else await project.create('My Project'); }
  },

  /** Per-app data object stored inside the project. init() creates the first version. */
  data(appId, init) {
    const d = project.current.data;
    if (!(appId in d) && init) d[appId] = init();
    return d[appId];
  },
  setData(appId, value) { project.current.data[appId] = value; project.touch(appId); },

  touch(appId) {
    if (!project.current) return;
    project.current.modified = Date.now(); project.dirty = true;
    bus.emit('project:dirty', appId); saveSoon();
  },

  async save() {
    if (!project.current) return;
    project.saving = true; bus.emit('project:saving');
    const p = project.current; delete p.data.__new;
    try { await store.put('projects', p.id, p); project.dirty = false; bus.emit('project:saved'); }
    catch (e) { console.error(e); bus.emit('toast', { message: 'Could not save project: ' + e.message, kind: 'error' }); }
    project.saving = false;
  },

  async setThumb(dataUrl) { project.current.thumb = dataUrl; project.touch(); },

  /* ---------- Asset library ---------- */
  assets: {
    list(type) { return (project.current?.assets || []).filter((a) => !a.internal && (!type || a.type === type)); },
    get(id) { return project.current?.assets.find((a) => a.id === id) || null; },
    /** Add a Blob/File. Returns the asset record. internal assets are hidden from the media library. */
    async add(blob, { name, type, meta = {}, internal = false, id } = {}) {
      name = name || blob.name || 'Untitled';
      type = type || typeFromMime(blob.type, name);
      const rec = { id: id || uid('ast'), name, type, mime: blob.type || mimeFromName(name), size: blob.size, created: Date.now(), meta, internal };
      await store.put('blobs', rec.id, blob);
      const list = project.current.assets; const i = list.findIndex((a) => a.id === rec.id);
      if (i >= 0) list[i] = rec; else list.push(rec);
      urlCache.get(rec.id) && URL.revokeObjectURL(urlCache.get(rec.id)); urlCache.delete(rec.id);
      project.touch(); bus.emit('assets:changed', rec);
      return rec;
    },
    async replace(id, blob, metaPatch) {
      const rec = project.assets.get(id); if (!rec) return null;
      await store.put('blobs', id, blob); rec.size = blob.size; rec.mime = blob.type || rec.mime; if (metaPatch) Object.assign(rec.meta, metaPatch);
      if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
      project.touch(); bus.emit('assets:changed', rec); return rec;
    },
    /** Change an asset's meta (a key set to null is removed). */
    setMeta(id, patch) {
      const rec = project.assets.get(id); if (!rec) return null;
      rec.meta = { ...(rec.meta || {}), ...patch }; for (const k in patch) if (patch[k] == null) delete rec.meta[k];
      project.touch(); bus.emit('assets:changed', rec); return rec;
    },
    async blob(id) { return store.get('blobs', id); },
    async url(id) {
      if (urlCache.has(id)) return urlCache.get(id);
      const b = await store.get('blobs', id); if (!b) return null;
      const u = URL.createObjectURL(b); urlCache.set(id, u); return u;
    },
    urlSync(id) { return urlCache.get(id) || null; },
    async remove(id) {
      const list = project.current.assets; const i = list.findIndex((a) => a.id === id); if (i < 0) return;
      const proxy = list[i].meta?.proxy?.id; // a video's proxy goes with it
      list.splice(i, 1); await store.del('blobs', id);
      if (proxy && proxy !== id) await project.assets.remove(proxy);
      if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
      project.touch(); bus.emit('assets:changed', { id, removed: true });
    },
    rename(id, name) { const a = project.assets.get(id); if (a) { a.name = name; project.touch(); bus.emit('assets:changed', a); } },
  },

  /* ---------- Import / export ---------- */
  async exportZip() {
    const p = project.current; await project.save();
    const files = [{ name: 'project.json', data: JSON.stringify({ format: 'enterprise-project', ...p }) }];
    for (const a of p.assets) { const b = await store.get('blobs', a.id); if (b) files.push({ name: 'assets/' + a.id, data: b }); }
    return zip(files);
  },
  async importZip(file) {
    const entries = await unzip(file);
    const json = entries.get('project.json'); if (!json) throw new Error('This is not an Enterprise project file.');
    const p = JSON.parse(zipText(json)); delete p.format;
    const existing = await store.get('projects', p.id); if (existing) { p.id = uid('prj'); p.name += ' (imported)'; }
    for (const a of p.assets || []) { const bytes = entries.get('assets/' + a.id); if (bytes) await store.put('blobs', a.id, new Blob([bytes], { type: a.mime })); }
    p.modified = Date.now(); await store.put('projects', p.id, p);
    return project.open(p.id);
  },
};

const saveSoon = debounce(() => project.save(), 1200);
function remember(id) { try { localStorage.setItem(LAST, id); } catch { } }
function revokeAll() { for (const u of urlCache.values()) URL.revokeObjectURL(u); urlCache.clear(); }
window.addEventListener('beforeunload', () => { if (project.dirty) saveSoon.flush(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && project.dirty) saveSoon.flush(); });

export function typeFromMime(mime = '', name = '') {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'].includes(ext)) return 'image';
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv'].includes(ext)) return 'video';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'].includes(ext)) return 'audio';
  if (['glb', 'gltf', 'obj', 'stl', 'fbx'].includes(ext)) return 'model';
  if (['ttf', 'otf', 'woff', 'woff2'].includes(ext)) return 'font';
  if (['txt', 'md', 'html', 'docx', 'rtf'].includes(ext)) return 'doc';
  if (['csv', 'tsv', 'xlsx'].includes(ext)) return 'table';
  return 'file';
}
export function mimeFromName(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'text/plain', stl: 'model/stl', txt: 'text/plain', md: 'text/markdown', html: 'text/html', json: 'application/json', csv: 'text/csv', pdf: 'application/pdf' }[ext] || 'application/octet-stream';
}
