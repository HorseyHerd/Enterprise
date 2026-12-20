// Persistent storage: IndexedDB (projects, blobs, key-value) with an in-memory fallback
// so Enterprise still runs where storage is blocked (private windows, sandboxed frames).

const DB_NAME = 'enterprise-suite';
const STORES = ['projects', 'blobs', 'kv', 'files'];
let dbPromise = null;
const memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
export let persistent = true;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(DB_NAME, 2); } catch { persistent = false; resolve(null); return; }
    req.onupgradeneeded = () => { const db = req.result; for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { persistent = false; resolve(null); };
    req.onblocked = () => { persistent = false; resolve(null); };
    setTimeout(() => { if (!req.readyState || req.readyState === 'pending') { /* keep waiting */ } }, 3000);
  });
  return dbPromise;
}

async function tx(store, mode, fn) {
  const db = await open();
  if (!db) return fn(null, memory[store]);
  return new Promise((resolve, reject) => {
    let t;
    try { t = db.transaction(store, mode); } catch (e) { resolve(fn(null, memory[store])); return; }
    const os = t.objectStore(store);
    let result;
    const r = fn(os, null);
    if (r && 'onsuccess' in r) { r.onsuccess = () => { result = r.result; }; r.onerror = () => reject(r.error); }
    else result = r;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const store = {
  async get(s, key) { return tx(s, 'readonly', (os, mem) => (os ? os.get(key) : mem.get(key))); },
  async put(s, key, val) {
    try { return await tx(s, 'readwrite', (os, mem) => (os ? os.put(val, key) : mem.set(key, val))); }
    catch (e) { console.warn('Storage write failed, keeping in memory', e); memory[s].set(key, val); persistent = false; }
  },
  async del(s, key) { return tx(s, 'readwrite', (os, mem) => (os ? os.delete(key) : mem.delete(key))); },
  async keys(s) { return tx(s, 'readonly', (os, mem) => (os ? os.getAllKeys() : [...mem.keys()])); },
  async all(s) { return tx(s, 'readonly', (os, mem) => (os ? os.getAll() : [...mem.values()])); },
  async ready() { await open(); return persistent; },
};

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistence() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { }
}
export async function storageEstimate() { try { return await navigator.storage.estimate(); } catch { return null; } }
