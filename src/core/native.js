// The Android app's bridge to the phone (Capacitor). Enterprise calls the bridge directly instead of loading
// Capacitor's JavaScript library, because it needs only a handful of calls: saving files with Android's Save dialog,
// printing, the back button and leaving the app. Outside the Android app `native.available` is false and nothing
// here is used.
const C = window.Capacitor;
const available = !!(C && typeof C.isNativePlatform === 'function' && C.isNativePlatform());

export const native = {
  available,
  /** 'android' or 'ios' in the native app, otherwise null. */
  platform: available && typeof C.getPlatform === 'function' ? C.getPlatform() : null,
  /** Whether the app has a native helper with this name (EnterpriseFiles, EnterprisePrint, App...). */
  has(plugin) { return available && Array.isArray(C.PluginHeaders) && C.PluginHeaders.some((p) => p.name === plugin); },
  /** Call a native helper. Resolves with its answer, rejects with its error message. */
  call(plugin, method, options = {}) {
    if (!available) return Promise.reject(new Error('This needs the Enterprise app for Android.'));
    return C.nativePromise(plugin, method, options);
  },
  /** Listen for a native event. Returns a function that stops listening. */
  listen(plugin, eventName, fn) {
    if (!available) return () => { };
    const handle = C.addListener(plugin, eventName, fn);
    return () => { try { handle?.remove?.(); } catch { } };
  },
};

const CHUNK = 512 * 1024;
function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Save a file with Android's Save dialog. The file goes over in pieces so a long video never has to fit in one
 * message. Resolves true when saved, false when the person cancelled.
 */
export async function nativeSave(blob, name, mime) {
  const { id } = await native.call('EnterpriseFiles', 'begin');
  try {
    for (let at = 0; at < blob.size; at += CHUNK) {
      const bytes = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
      await native.call('EnterpriseFiles', 'append', { id, data: toBase64(bytes) });
    }
  } catch (e) { native.call('EnterpriseFiles', 'discard', { id }).catch(() => { }); throw e; }
  const r = await native.call('EnterpriseFiles', 'save', { id, name, mime: mime || blob.type || guessMime(name) });
  return !!r?.saved;
}

/**
 * Print a page (or save it as a PDF) with Android's print dialog. Its JavaScript does not run. pageSize is in inches,
 * as on the desktop; landscape pages are 16:9 slides there, so they are here too.
 */
export async function nativePrint(html, name, { landscape = false, pageSize = null } = {}) {
  const opts = { html, name: String(name || 'Enterprise').replace(/\.pdf$/i, ''), landscape };
  if (pageSize && pageSize.width > 0 && pageSize.height > 0) { opts.width = Math.min(200, +pageSize.width); opts.height = Math.min(200, +pageSize.height); }
  else if (landscape) { opts.width = 13.333; opts.height = 7.5; }
  const r = await native.call('EnterprisePrint', 'print', opts);
  return !!r?.started;
}

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', mid: 'audio/midi', midi: 'audio/midi',
  pdf: 'application/pdf', zip: 'application/zip', json: 'application/json', csv: 'text/csv', txt: 'text/plain', md: 'text/markdown', html: 'text/html',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'model/obj', stl: 'model/stl',
};
export function guessMime(name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}
