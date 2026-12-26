// Proxies for Enterprise Effects and Video: small, easy-to-play copies of big camera files (4K and up, or heavy
// formats such as 10-bit H.265), made on this device in the background so playback and scrubbing stay smooth.
// Only the editing preview plays a proxy. Export, frame grabs and the AI tools always read the original file, so the
// finished video is exactly as sharp as the camera shot it.
//
// A proxy is kept as a hidden asset of the project; the original's meta.proxy says which one and the original's size.
import { settings } from '../../core/settings.js';
import { probeMedia } from './sequence.js';

export const PROXY_LONG_SIDE = 1280;
/** Footage bigger than this on its long side is worth a proxy (anything above 1080p). */
export const BIG_SIDE = 1920;

let worker = null, nextId = 1;
const jobs = new Map();       // assetId -> { id, p, project, resolve }
const queue = [];             // assetIds waiting their turn (one proxy is made at a time: each one decodes 4K)
const listeners = new Set();  // fn({ assetId, state }) on progress, finish, failure, removal

const emit = (assetId) => { for (const f of listeners) { try { f(assetId); } catch (e) { console.warn(e); } } };
export function onProxyChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Whether the preview plays proxies where they exist (a setting of this device; on unless turned off). */
export const proxiesOn = () => settings.get('video.proxies', true) !== false;
export function setProxiesOn(on) { settings.set('video.proxies', !!on); emit(null); }

/** The ready proxy of an asset ({ id, w, h, ow, oh, codec, audio }) or null. */
export function proxyOf(project, assetId) {
  const p = project?.assets.get(assetId)?.meta?.proxy;
  return p?.id && project.assets.get(p.id) ? p : null;
}
/** 'making' (with p, 0-1), 'waiting', 'ready' or null. */
export function proxyState(project, assetId) {
  const j = jobs.get(assetId); if (j) return { state: j.started ? 'making' : 'waiting', p: j.p || 0 };
  return proxyOf(project, assetId) ? { state: 'ready', p: 1 } : null;
}
/** True when a video is large enough that a proxy would help (needs its size: probeMedia). */
export async function wantsProxy(project, asset) {
  if (asset?.type !== 'video' || asset.internal || proxyOf(project, asset.id) || jobs.has(asset.id)) return false;
  const info = await probeMedia(project, asset).catch(() => null);
  return Math.max(info?.w || 0, info?.h || 0) > BIG_SIDE;
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./proxy-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const m = ev.data; const [assetId, j] = [...jobs].find(([, x]) => x.id === m.id) || [];
    if (!j) return;
    if (m.type === 'progress') { j.p = m.p; emit(assetId); return; }
    if (m.type === 'done') finish(assetId, j, m);
  };
  worker.onerror = (e) => { console.warn('proxy worker', e.message); for (const [assetId, j] of [...jobs]) if (j.started) finish(assetId, j, { ok: false, reason: 'The proxy maker stopped unexpectedly.' }); };
  return worker;
}

async function finish(assetId, j, m) {
  if (j.finishing) return; j.finishing = true; j.p = 1;
  let result = { ok: false, reason: m.reason };
  try {
    if (m.ok && j.project.assets.get(assetId)) {
      const a = j.project.assets.get(assetId);
      const info = await probeMedia(j.project, a).catch(() => null);
      const old = a.meta?.proxy?.id;
      const rec = await j.project.assets.add(new File([m.blob], a.name.replace(/\.[^.]+$/, '') + ' (proxy)' + m.ext, { type: m.blob.type }), { type: 'video', internal: true, meta: { proxyOf: assetId } });
      j.project.assets.setMeta(assetId, { proxy: { id: rec.id, w: m.w, h: m.h, ow: info?.w || null, oh: info?.h || null, codec: m.codec, audio: m.audio, made: Date.now() } });
      if (old && old !== rec.id) await j.project.assets.remove(old);
      result = { ok: true, id: rec.id, w: m.w, h: m.h, codec: m.codec, audio: m.audio, hadAudio: m.hadAudio };
    }
  } catch (e) { result = { ok: false, reason: 'The proxy could not be saved: ' + e.message }; }
  jobs.delete(assetId); emit(assetId); j.resolve(result); pump();
}

function pump() {
  if ([...jobs.values()].some((j) => j.started)) return;
  const assetId = queue.shift(); const j = assetId && jobs.get(assetId); if (!j) { if (queue.length) pump(); return; }
  j.started = true; emit(assetId);
  j.project.assets.blob(assetId).then((blob) => {
    if (!jobs.has(assetId)) return;
    if (j.cancelled) return finish(assetId, j, { ok: false, reason: 'cancelled' }); // stopped while the file was read
    if (!blob) return finish(assetId, j, { ok: false, reason: 'The original file is missing.' });
    ensureWorker().postMessage({ type: 'make', id: j.id, blob, long: PROXY_LONG_SIDE, codecs: j.codecs });
  }, (e) => finish(assetId, j, { ok: false, reason: e.message }));
}

/** Make (or remake) a proxy for a video asset in the background. Resolves { ok, reason?, ... } when it is done.
 * codecs: the picture formats to try, in order (normally H.264, then VP8, then VP9). */
export function makeProxy(project, assetId, { codecs } = {}) {
  const a = project.assets.get(assetId);
  if (!a || a.type !== 'video') return Promise.resolve({ ok: false, reason: 'Only videos get proxies.' });
  if (jobs.has(assetId)) return jobs.get(assetId).promise;
  const j = { id: nextId++, p: 0, project, started: false, codecs }; j.promise = new Promise((r) => { j.resolve = r; });
  jobs.set(assetId, j); queue.push(assetId); emit(assetId); pump();
  return j.promise;
}
/** Stop making a proxy (waiting or in progress). */
export function cancelProxy(assetId) {
  const j = jobs.get(assetId); if (!j) return;
  const qi = queue.indexOf(assetId); if (qi >= 0) queue.splice(qi, 1);
  if (j.started) { j.cancelled = true; worker?.postMessage({ type: 'cancel', id: j.id }); }
  else { jobs.delete(assetId); emit(assetId); j.resolve({ ok: false, reason: 'cancelled' }); }
}
/** Delete an asset's proxy (the preview goes back to the original file). */
export async function removeProxy(project, assetId) {
  cancelProxy(assetId);
  const p = project.assets.get(assetId)?.meta?.proxy; if (!p) return;
  project.assets.setMeta(assetId, { proxy: null });
  if (p.id && project.assets.get(p.id)) await project.assets.remove(p.id);
  emit(assetId);
}
/** Make proxies for every large video of the project that has none. Resolves the number queued. */
export async function makeAllProxies(project) {
  let n = 0;
  for (const a of project.assets.list('video')) if (await wantsProxy(project, a)) { makeProxy(project, a.id); n++; }
  return n;
}
export const proxiesBusy = () => jobs.size;

/** The assistant's tool: make proxies for the big videos, turn their use on or off, or say how things stand. */
export function proxyAiTool(E) {
  return {
    name: 'proxies', title: 'Proxies for smooth editing',
    description: 'Proxies are small copies of big videos (bigger than 1080p) that the preview plays for smooth editing; export always uses the original files. action: "make" starts making proxies for every big video without one (in the background), "on"/"off" sets whether the preview plays them, "status" lists them.',
    parameters: { type: 'object', properties: { action: { type: 'string', enum: ['make', 'on', 'off', 'status'] } }, required: ['action'] },
    run: async ({ action }) => {
      const project = E.ctx.project;
      if (action === 'on' || action === 'off') { setProxiesOn(action === 'on'); return { ok: true, proxies: action }; }
      if (action === 'make') { const n = await makeAllProxies(project); return { ok: true, started: n, note: n ? 'They are made in the background; the preview switches to each one when it is ready.' : 'Every video bigger than 1080p already has a proxy (or is being given one).' }; }
      return { ok: true, on: proxiesOn(), videos: project.assets.list('video').map((a) => ({ name: a.name, proxy: proxyState(project, a.id)?.state || 'none' })) };
    },
  };
}
