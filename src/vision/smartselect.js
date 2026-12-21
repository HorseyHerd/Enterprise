// Smart Select: finds the people, animals and objects in a picture and cuts out exactly the one you point at,
// on this computer. Shared by Enterprise Photo, Video and Effects.
//
// How it works: when you pick AI Select, the picture goes to a background worker (smart-worker.js) where a
// detector (EfficientDet-Lite0) finds people, animals and objects in about a tenth of a second, and an
// interactive segmenter (MediaPipe "magic touch" v2) traces each one. Hovering shows what you'd select;
// clicking selects it. Clicking anything else (sky, a wall, a shirt) traces that instead.
// Models download once (about 38 MB) from Google's model storage and stay cached.
import { resizeMask, guidedFilterColor, feather } from './core.js';
import { maskOutline, maskBounds } from './outline.js';

const MODELS = {
  det: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  seg: 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task',
};
export const SMART_DOWNLOAD_MB = 38;
const CACHE = 'enterprise-models-v1';
const BASE = new URL('../../vendor/mediapipe', import.meta.url).href;

/* ------------------------------ What the detector finds ------------------------------ */
const ANIMALS = new Set(['bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe']);
export const kindOf = (label) => (label === 'person' ? 'person' : ANIMALS.has(label) ? 'animal' : 'object');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Words people type, mapped to what the detector calls things.
const SYNONYMS = {
  person: ['person', 'people', 'man', 'men', 'woman', 'women', 'boy', 'boys', 'girl', 'girls', 'kid', 'kids', 'child', 'children', 'baby', 'guy', 'guys', 'lady', 'ladies', 'human', 'humans', 'someone', 'player', 'players', 'he', 'she', 'me', 'face', 'portrait', 'model'],
  dog: ['dog', 'dogs', 'puppy', 'puppies', 'pup'], cat: ['cat', 'cats', 'kitten', 'kittens', 'kitty'], horse: ['horse', 'horses', 'pony', 'ponies'],
  bird: ['bird', 'birds', 'eagle', 'parrot', 'duck', 'pigeon', 'owl'], cow: ['cow', 'cows', 'cattle', 'bull'], sheep: ['sheep', 'lamb'],
  car: ['car', 'cars', 'vehicle'], bicycle: ['bike', 'bicycle', 'bikes'], motorcycle: ['motorbike', 'motorcycle'], 'cell phone': ['phone', 'smartphone'],
  'sports ball': ['ball', 'football', 'soccer ball', 'basketball'], 'potted plant': ['plant', 'plants', 'flower pot'], 'dining table': ['table'], couch: ['couch', 'sofa'], tv: ['tv', 'television', 'screen', 'monitor'],
};

/* ------------------------------ Model download (once) ------------------------------ */
async function fetchModel(url, onBytes) {
  let cache = null;
  try { cache = await caches.open(CACHE); const hit = await cache.match(url); if (hit) return await hit.arrayBuffer(); } catch { cache = null; }
  let res;
  try { res = await fetch(url); } catch { throw new Error(`Smart Select needs a one-time download (${SMART_DOWNLOAD_MB} MB). Connect to the internet and try again, or right-click AI Select to choose another AI.`); }
  if (!res.ok) throw new Error(`Could not download the Smart Select model (error ${res.status}). Right-click AI Select to choose another AI.`);
  const total = +res.headers.get('content-length') || 0; const reader = res.body.getReader(); const parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onBytes?.(got, total); }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  try { await cache?.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })); } catch { /* full disk or no cache: download again next time */ }
  return buf.buffer;
}

/* ------------------------------ Workers and scheduling ------------------------------ */
class Engine {
  constructor(n) {
    this.n = n; this.busy = false; this.ready = false; this.imageKey = null; this.wait = null; this.dead = null;
    this.worker = new Worker(new URL('./smart-worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => { const w = this.wait; this.wait = null; if (!w) return; if (e.data.type === 'error') w.reject(Object.assign(new Error(e.data.message), { code: e.data.message })); else w.resolve(e.data); };
    this.worker.onerror = (e) => { e.preventDefault?.(); this.dead = new Error(e.message || 'Smart Select stopped.'); const w = this.wait; this.wait = null; w?.reject(this.dead); };
  }
  call(msg, transfer = []) {
    if (this.dead) return Promise.reject(this.dead);
    return new Promise((resolve, reject) => { this.wait = { resolve, reject }; this.worker.postMessage(msg, transfer); });
  }
  terminate() { this.worker.terminate(); this.dead = new Error('closed'); }
}

const pool = { engines: [], queue: [], seq: 0, starting: null, delegate: null, warmMs: null, buffers: null };

/** Start Smart Select (downloads the models the first time). Resolves with {delegate: 'GPU'|'CPU'}. */
export function smartReady({ onProgress } = {}) {
  if (!pool.starting) {
    pool.starting = (async () => {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('Smart Select needs a newer system browser engine. Right-click AI Select to choose another AI.');
      // Progress is only reported while downloading (the first time); cached models load silently.
      const got = { det: 0, seg: 0 }, total = { det: 7.3e6, seg: 30.5e6 };
      const report = () => onProgress?.(Math.min(0.99, (got.det + got.seg) / (total.det + total.seg)), `Downloading Smart Select (${SMART_DOWNLOAD_MB} MB, first time only)…`);
      const [det, seg] = await Promise.all([
        fetchModel(MODELS.det, (g, t) => { got.det = g; if (t) total.det = t; report(); }),
        fetchModel(MODELS.seg, (g, t) => { got.seg = g; if (t) total.seg = t; report(); }),
      ]);
      const e = new Engine(0);
      let info;
      try { info = await e.call({ type: 'init', base: BASE, det, seg, prefer: 'auto' }); } catch (err) { e.terminate(); throw err; }
      e.ready = true; pool.engines.push(e); pool.delegate = info.delegate; pool.renderer = info.renderer;
      // On the CPU each cut-out takes a few seconds; a second and third worker trace several things at once.
      const cores = navigator.hardwareConcurrency || 4;
      if (info.delegate === 'CPU' && cores >= 6) { pool.buffers = { seg }; for (let n = 1; n < Math.min(3, Math.floor((cores - 2) / 2) + 1); n++) addEngine(n); }
      pump();
      return { delegate: info.delegate };
    })();
    pool.starting.catch(() => { pool.starting = null; });
  }
  return pool.starting;
}
async function addEngine(n) {
  const e = new Engine(n);
  try { await e.call({ type: 'init', base: BASE, det: null, seg: pool.buffers.seg.slice(0), prefer: 'CPU' }); e.ready = true; pool.engines.push(e); pump(); }
  catch (err) { console.warn('Smart Select helper worker failed', err); e.terminate(); }
}

/** True when a cut-out comes back fast enough to follow the mouse (a GPU). */
export const smartLive = () => pool.delegate === 'GPU' && pool.warmMs != null && pool.warmMs < 250;
export const smartInfo = () => ({ delegate: pool.delegate, renderer: pool.renderer, warmMs: pool.warmMs, workers: pool.engines.length });

function enqueue(job) {
  return new Promise((resolve, reject) => {
    job.resolve = resolve; job.reject = reject; job.seq = ++pool.seq;
    if (job.hover) { // only the newest hover matters
      pool.queue = pool.queue.filter((j) => { if (j.hover && j.img === job.img) { j.resolve(null); return false; } return true; });
    }
    pool.queue.push(job); pump();
  });
}
function pump() {
  if (pool.engines.length && pool.engines.every((e) => e.dead)) { // every worker crashed: fail what waits, start over next time
    const err = pool.engines[0].dead; pool.engines = []; pool.starting = null; pool.delegate = null; pool.warmMs = null;
    for (const j of pool.queue.splice(0)) j.reject(err);
    return;
  }
  for (const e of pool.engines) {
    if (e.busy || !e.ready || e.dead) continue;
    let best = -1;
    for (let i = 0; i < pool.queue.length; i++) {
      const j = pool.queue[i]; if (j.engine != null && j.engine !== e.n) continue;
      if (best < 0 || j.prio > pool.queue[best].prio || (j.prio === pool.queue[best].prio && j.seq < pool.queue[best].seq)) best = i;
    }
    if (best < 0) continue;
    const job = pool.queue.splice(best, 1)[0];
    run(e, job);
  }
}
async function run(e, job) {
  e.busy = true;
  try {
    if (job.img.disposed) { job.resolve(null); return; }
    if (job.type === 'detect' || e.imageKey !== job.img.key) {
      const bitmap = await job.img.bitmap();
      e.imageKey = null; e.decodedKey = null;
      const r = await e.call({ type: 'image', key: job.img.key, bitmap, detect: job.type === 'detect' }, [bitmap]);
      e.imageKey = job.img.key;
      if (job.type === 'detect') { job.resolve(r); return; }
    }
    // The first cut-out of a picture also reads the whole picture (slow); later ones only trace (fast on a GPU).
    const warm = e.decodedKey === job.img.key;
    const r = await e.call({ type: 'segment', id: job.seq, key: job.img.key, strokes: job.strokes });
    e.decodedKey = job.img.key;
    if (warm) pool.warmMs = pool.warmMs == null ? r.ms : pool.warmMs * 0.6 + r.ms * 0.4;
    job.resolve({ data: new Uint8Array(r.data), w: r.w, h: r.h, ms: r.ms });
  } catch (err) {
    if (err?.code === 'stale' && !job.retried) { job.retried = true; e.imageKey = null; pool.queue.push(job); }
    else if (e.dead && !job.retried && pool.engines.some((x) => !x.dead)) { job.retried = true; pool.queue.push(job); } // another worker can do it
    else job.reject(err);
  } finally { e.busy = false; pump(); }
}

/* ------------------------------ One analyzed picture ------------------------------ */
let imgSeq = 0;
/**
 * A picture prepared for Smart Select. source: canvas, image, video (current frame) or ImageBitmap.
 * Boxes and points are in the source's pixels; masks come back at the analysis size (long side <= maxSide).
 */
export class SmartImage {
  constructor(source, { maxSide = 1280 } = {}) {
    const W = source.videoWidth || source.naturalWidth || source.width, H = source.videoHeight || source.naturalHeight || source.height;
    this.W = W; this.H = H; this.s = Math.min(1, maxSide / Math.max(W, H));
    this.w = Math.max(1, Math.round(W * this.s)); this.h = Math.max(1, Math.round(H * this.s));
    this.canvas = new OffscreenCanvas(this.w, this.h);
    const x = this.canvas.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, this.w, this.h);
    this.key = 'img' + ++imgSeq; this.objects = []; this.analyzed = null; this.ready = false; this.disposed = false;
  }
  bitmap() { return createImageBitmap(this.canvas); }
  pixels() { return (this._px ||= this.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, this.w, this.h)); }

  /** Find people, animals and objects. Resolves with this.objects (each gets its exact shape later). */
  analyze({ onProgress } = {}) {
    if (!this.analyzed) {
      this.analyzed = (async () => {
        await smartReady({ onProgress });
        const r = await enqueue({ img: this, type: 'detect', prio: 5, engine: 0 });
        if (!r) return this.objects;
        this.objects = this.buildObjects(r.objects); this.ready = true;
        return this.objects;
      })();
      this.analyzed.catch(() => { this.analyzed = null; });
    }
    return this.analyzed;
  }
  buildObjects(raw) {
    const { w, h, s } = this; const minArea = w * h * 0.0006;
    let list = raw.map((d) => ({ ...d, kind: kindOf(d.label) }))
      .filter((d) => d.score >= (d.kind === 'object' ? 0.42 : 0.28) && d.box.w * d.box.h >= minArea);
    // The detector sometimes reports one animal twice under different names: keep the surer one.
    list.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const d of list) if (!kept.some((k) => (k.kind === d.kind || (k.kind !== 'object' && d.kind !== 'object')) && iou(k.box, d.box) > 0.72)) kept.push(d);
    const counts = {};
    return kept.slice(0, 30).map((d, i) => {
      const name = d.kind === 'person' ? 'Person' : d.kind === 'animal' ? (d.score >= 0.6 ? cap(d.label) : 'Animal') : cap(d.label);
      counts[name] = (counts[name] || 0) + 1;
      return { id: i + 1, kind: d.kind, name, label: d.label, score: d.score, box: { x: d.box.x / s, y: d.box.y / s, w: d.box.w / s, h: d.box.h / s }, abox: d.box, mask: null, pending: null };
    });
  }
  /** Trace every found person and animal (then objects) in the background, most important first. */
  prefetch() {
    const order = [...this.objects].sort((a, b) => rank(b) - rank(a));
    order.forEach((o, i) => this.maskFor(o, { prio: i < 4 ? 2 : 1 }).catch(() => { }));
  }
  /** The exact shape of a found object: {data (0..255), w, h, area, bounds}. */
  maskFor(o, { prio = 2 } = {}) {
    if (o.mask) return Promise.resolve(o.mask);
    if (o.pending) { if (o.job && prio > o.job.prio) { o.job.prio = prio; pump(); } return o.pending; }
    const job = { img: this, type: 'segment', strokes: boxStrokes(o.abox, this.w, this.h), prio };
    o.job = job;
    o.pending = enqueue(job).then((m) => { o.pending = null; o.job = null; if (!m) return null; o.mask = finishMask(m, o.abox); o.empty = o.mask.area < o.abox.w * o.abox.h * 0.04; return o.mask; }, (e) => { o.pending = null; o.job = null; throw e; });
    return o.pending;
  }
  /** The found object under (x, y) in source pixels: its traced shape if ready, else its box. Smallest wins. */
  objectAt(x, y) {
    const mx = Math.min(this.w - 1, Math.max(0, Math.floor(x * this.s))), my = Math.min(this.h - 1, Math.max(0, Math.floor(y * this.s)));
    let best = null, bestArea = Infinity;
    for (const o of this.objects) {
      if (o.empty) continue;
      const b = o.abox; if (mx < b.x || my < b.y || mx > b.x + b.w || my > b.y + b.h) continue;
      let area;
      if (o.mask) { if (o.mask.data[my * this.w + mx] < 128) continue; area = o.mask.area; }
      else area = b.w * b.h * 0.6;
      if (area < bestArea) { best = o; bestArea = area; }
    }
    return best;
  }
  /**
   * Trace whatever is at the given points (source pixels; positive: false marks what to leave out),
   * optionally inside a box. hover: true drops it as soon as a newer hover arrives (resolves null).
   */
  segment({ points = [], box = null, hover = false, prio = hover ? 3 : 4 } = {}) {
    const strokes = [];
    if (box) strokes.push(...boxStrokes({ x: box.x * this.s, y: box.y * this.s, w: box.w * this.s, h: box.h * this.s }, this.w, this.h, 0));
    for (const p of points) strokes.push({ brushMode: p.positive === false ? 2 : 1, point: [{ x: clamp01(p.x / this.W), y: clamp01(p.y / this.H) }] });
    if (!strokes.length) return Promise.resolve(null);
    return enqueue({ img: this, type: 'segment', strokes, prio, hover }).then((m) => (m ? finishMask(m, box ? { x: box.x * this.s, y: box.y * this.s, w: box.w * this.s, h: box.h * this.s } : null) : null));
  }
  /** The found object a drawn box (source pixels) was drawn around, if any. */
  objectForBox(box) {
    let best = null, bestIou = 0.68;
    for (const o of this.objects) { if (o.empty) continue; const v = iou(o.box, box); if (v > bestIou) { best = o; bestIou = v; } }
    return best;
  }
  /** Objects whose detector name or display name matches typed words ("the dog", "people", "animals"). */
  match(text) {
    const words = String(text).toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    if (words.some((w) => /^(animals?|pets?|creatures?)$/.test(w))) return this.objects.filter((o) => o.kind === 'animal');
    if (words.some((w) => /^(everyone|everybody|all)$/.test(w)) && words.some((w) => /^(people|persons?|everyone|everybody)$/.test(w))) return this.objects.filter((o) => o.kind === 'person');
    return this.objects.filter((o) => words.some((w) => w === o.label || (SYNONYMS[o.label] || []).includes(w) || w === o.name.toLowerCase()));
  }
  /** The main subjects: people and animals that are not tiny next to the biggest one, else the biggest object. */
  subjects() {
    const living = this.objects.filter((o) => o.kind !== 'object');
    if (living.length) { const big = Math.max(...living.map((o) => o.box.w * o.box.h)); return living.filter((o) => o.box.w * o.box.h >= big * 0.18); }
    const objs = [...this.objects].sort((a, b) => b.score * b.box.w * b.box.h - a.score * a.box.w * a.box.h);
    return objs.slice(0, 1);
  }
  dispose() { this.disposed = true; pool.queue = pool.queue.filter((j) => { if (j.img === this) { j.resolve(null); return false; } return true; }); }
}

const rank = (o) => (o.kind === 'object' ? 0 : 2) + o.score + Math.min(1, (o.abox.w * o.abox.h) / 40000);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
function iou(a, b) { const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h); const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0); return i / (a.w * a.h + b.w * b.h - i || 1); }
/** A box prompt: a closed lasso around the box (a little padding, inside the picture), in 0..1 coordinates. */
function boxStrokes(b, w, h, pad = 0.03) {
  const px = b.w * pad, py = b.h * pad;
  const x0 = clamp01((b.x - px) / w), y0 = clamp01((b.y - py) / h), x1 = clamp01((b.x + b.w + px) / w), y1 = clamp01((b.y + b.h + py) / h);
  return [{ brushMode: 3, point: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 }] }];
}
/** Clean a traced mask: drop specks far outside the box it was asked for, measure it. */
function finishMask(m, box) {
  const { w, h } = m; const d = m.data;
  if (box) {
    const mx = Math.max(4, box.w * 0.08), my = Math.max(4, box.h * 0.08);
    const x0 = Math.floor(box.x - mx), y0 = Math.floor(box.y - my), x1 = Math.ceil(box.x + box.w + mx), y1 = Math.ceil(box.y + box.h + my);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < x0 || x > x1 || y < y0 || y > y1) d[y * w + x] = 0;
  }
  let area = 0; for (let i = 0; i < d.length; i++) if (d[i] >= 128) area++;
  return { data: d, w, h, area, bounds: maskBounds(d, w, h, 128) };
}

/* ------------------------------ Full-resolution result ------------------------------ */
/**
 * Turn a traced mask (analysis size, 0..255) into a selection at full size (Float32 0..1), with edges snapped
 * to the picture (hair and fur keep soft, natural edges). guide: the full picture (canvas/image) or null.
 */
export function fullMask(m, W, H, guide = null, { edge = 'natural' } = {}) {
  const f = new Float32Array(m.w * m.h); for (let i = 0; i < f.length; i++) f[i] = m.data[i] / 255;
  if (!guide) {
    const r = resizeMask(f, m.w, m.h, W, H); if (edge === 'soft') return feather(r, W, H, Math.max(1, Math.round(Math.max(W, H) / 600)));
    if (edge === 'sharp') for (let i = 0; i < r.length; i++) r[i] = Math.min(1, Math.max(0, (r[i] - 0.5) * 2.2 + 0.5));
    return r;
  }
  const slope = edge === 'sharp' ? 2.6 : edge === 'soft' ? 0.85 : 1.5; // how quickly the edge goes from out to in
  const s = Math.min(1, 1600 / Math.max(W, H)); const rw = Math.max(1, Math.round(W * s)), rh = Math.max(1, Math.round(H * s));
  const c = new OffscreenCanvas(rw, rh); const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(guide, 0, 0, rw, rh);
  const img = x.getImageData(0, 0, rw, rh);
  const p = resizeMask(f, m.w, m.h, rw, rh);
  const r = Math.max(2, Math.round(Math.max(rw, rh) / 320));
  const q = guidedFilterColor(img.data, rw, rh, p, r, 4e-4);
  // Keep the model's confident inside and outside; let the guided filter decide the edge band only.
  for (let i = 0; i < q.length; i++) {
    const v = p[i]; const e = v > 0.96 ? 1 : v < 0.04 ? 0 : Math.min(1, Math.max(0, (q[i] - 0.5) * slope + 0.5));
    q[i] = e;
  }
  return resizeMask(edge === 'soft' ? feather(q, rw, rh, Math.max(1, Math.round(Math.max(rw, rh) / 700))) : q, rw, rh, W, H);
}

/** Union of several traced masks (same size). */
export function unionMasks(list) {
  if (!list.length) return null; const { w, h } = list[0]; const d = new Uint8Array(w * h);
  for (const m of list) for (let i = 0; i < d.length; i++) if (m.data[i] > d[i]) d[i] = m.data[i];
  let area = 0; for (let i = 0; i < d.length; i++) if (d[i] >= 128) area++;
  return { data: d, w, h, area, bounds: maskBounds(d, w, h, 128) };
}

/** Outline polylines of a traced mask (cached on the mask). */
export function maskPolys(m) { return (m._polys ||= maskOutline(m.data, m.w, m.h, { thr: 128 })); }
