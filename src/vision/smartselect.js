// Smart Select: finds the people, animals and objects in a picture and cuts out exactly the one you point at,
// on this computer. Shared by Enterprise Photo, Video and Effects.
//
// How it works: when you pick AI Select, the picture goes to a background worker (smart-worker.js) where two
// detectors (EfficientDet-Lite0 and Lite2) find people, animals and objects, and an interactive segmenter
// (MediaPipe "magic touch" v2) traces each one. When two people or animals touch or overlap, each is traced again
// with a hint of which one is which, so selecting one doesn't take the other. Hovering shows what you'd select;
// clicking selects it. Clicking anything else (sky, a wall, a shirt) traces that instead.
// The models (about 46 MB) come with the installers, in vendor/models (tools/fetch-models.mjs puts them there and
// checks them). When Enterprise runs from source without them, they download once from Google's model storage
// and stay cached.
import { resizeMask, guidedFilterColor, feather } from './core.js';
import { maskOutline, maskBounds } from './outline.js';

const MODELS = {
  det: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  det2: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite2/int8/1/efficientdet_lite2.tflite',
  seg: 'https://storage.googleapis.com/mediapipe-models/interactive_segmenter_v2/magic_touch/int8/1/interactive_segmentation.task',
};
const BUNDLED = new URL('../../vendor/models/', import.meta.url).href;
const bundledUrl = (url) => BUNDLED + url.slice(url.lastIndexOf('/') + 1);
export const SMART_DOWNLOAD_MB = 46;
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
async function bundledModel(url) {
  try { const res = await fetch(bundledUrl(url)); if (res.ok) { const buf = await res.arrayBuffer(); if (buf.byteLength > 1e5) return buf; } } catch { /* not in this copy of Enterprise */ }
  return null;
}
async function fetchModel(url, onBytes) {
  const own = await bundledModel(url); if (own) return own;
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

/** Start Smart Select (its models come with the app; from source they download the first time). Resolves with {delegate: 'GPU'|'CPU'}. */
export function smartReady({ onProgress } = {}) {
  if (!pool.starting) {
    pool.starting = (async () => {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('Smart Select needs a newer system browser engine. Right-click AI Select to choose another AI.');
      // Progress is only reported while downloading (from source, the first time); bundled and cached models load silently.
      const got = {}, total = {};
      const report = () => {
        const ks = Object.keys(got); const g = ks.reduce((a, k) => a + got[k], 0), t = ks.reduce((a, k) => a + Math.max(total[k], got[k]), 0);
        onProgress?.(Math.min(0.99, g / (t || 1)), `Downloading Smart Select (${Math.max(1, Math.round(t / 1e6))} MB, first time only)…`);
      };
      const load = (k, size) => fetchModel(MODELS[k], (g, t) => { got[k] = g; total[k] = t || size; report(); });
      const [det, det2, seg] = await Promise.all([
        load('det', 7.3e6),
        load('det2', 7.5e6).catch(() => null), // the second detector helps but isn't required (offline: try again next time)
        load('seg', 30.5e6),
      ]);
      const e = new Engine(0);
      let info;
      try { info = await e.call({ type: 'init', base: BASE, det, det2, seg, prefer: 'auto' }, [det, ...(det2 ? [det2] : [])]); } catch (err) { e.terminate(); throw err; }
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
/** True when Smart Select can re-check a tracked shape now and then without slowing tracking down much (GPU, or a quick CPU). */
export const smartQuickEnough = () => smartLive() || (pool.delegate === 'CPU' && (pool.warmMs == null || pool.warmMs < 1200));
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
    if (job.type === 'detect' && job.quick) { // boxes only: the picture this worker cuts out from stays the same
      const bitmap = await job.img.bitmap();
      job.resolve(await e.call({ type: 'image', key: job.img.key, bitmap, detect: true, quick: true }, [bitmap])); return;
    }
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

  /**
   * Find people, animals and objects. Resolves with this.objects (each gets its exact shape later).
   * quick: boxes only; the picture isn't prepared for cut-outs (tracking video frames).
   */
  analyze({ onProgress, quick = false } = {}) {
    if (!this.analyzed) {
      this.analyzed = (async () => {
        await smartReady({ onProgress });
        this.quick = quick; const r = await enqueue({ img: this, type: 'detect', prio: 5, engine: 0, quick });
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
    let list = raw.map((d) => ({ ...d, src: d.src || 0, kind: kindOf(d.label) }))
      .filter((d) => d.score >= (d.kind === 'object' ? 0.42 : this.quick ? 0.2 : 0.28) && d.box.w * d.box.h >= minArea); // tracking: less sure people count too
    list.sort((a, b) => b.score - a.score);
    // The closer look (squares of a wide or tall picture) can cut a box short at the edge of its square. Drop such a
    // box when a whole box of the same kind covers it, join the two parts of one thing cut by neighbouring squares,
    // and keep the rest (a cat held up against someone often shows up only there).
    const whole = list.filter((d) => !d.cut), parts = [];
    for (const d of list) {
      if (!d.cut || whole.some((k) => k.kind === d.kind && insideFrac(d.box, k.box) > 0.6)) continue;
      const j = parts.find((k) => k.kind === d.kind && interArea(k.box, d.box) > 0.5 * Math.min(k.box.w * k.box.h, d.box.w * d.box.h));
      if (j) { const x0 = Math.min(j.box.x, d.box.x), y0 = Math.min(j.box.y, d.box.y); j.box = { x: x0, y: y0, w: Math.max(j.box.x + j.box.w, d.box.x + d.box.w) - x0, h: Math.max(j.box.y + j.box.h, d.box.y + d.box.h) - y0 }; j.score = Math.max(j.score, d.score); }
      else parts.push({ ...d, box: { ...d.box } });
    }
    list = [...whole, ...parts].sort((a, b) => b.score - a.score);
    // Both detectors usually report the same things: merge those into one (the box between theirs, the surer name).
    // A detector also sometimes reports one animal twice under different names: keep the surer one.
    let kept = [];
    for (const d of list) {
      let twin = null, best = 0;
      for (const k of kept) { const v = sameThing(k, d); if (v > best) { best = v; twin = k; } }
      if (!twin) { kept.push({ ...d, srcs: [d.src] }); continue; }
      if (!twin.srcs.includes(d.src)) {
        const a = twin.score, b = d.score, f = (k) => (twin.box[k] * a + d.box[k] * b) / (a + b);
        const x0 = f('x'), y0 = f('y'); twin.box = { x: x0, y: y0, w: (twin.box.x + twin.box.w) * a / (a + b) + (d.box.x + d.box.w) * b / (a + b) - x0, h: (twin.box.y + twin.box.h) * a / (a + b) + (d.box.y + d.box.h) * b / (a + b) - y0 };
        // Only the other detector makes it surer (the same one seeing it again, closer, does not).
        if (!twin.srcs.some((t) => t % 2 === d.src % 2)) twin.score = Math.min(0.99, twin.score + d.score * 0.1);
        twin.srcs.push(d.src);
      }
    }
    // What only the closer look saw needs to be surer: up close, the detectors also see things that are not there (a
    // dark window as a TV, a ball as a cat, blurry faces in a crowd as many more people).
    kept = kept.filter((d) => d.srcs.some((t) => t < 2) || d.score >= (d.kind === 'object' ? 0.5 : 0.4));
    // A second box for part of one person or animal (just the upper body, say) lines up with the whole one on three
    // sides: drop it. Two individuals, one in front of the other, don't line up like that.
    kept = kept.filter((d) => !kept.some((k) => k !== d && k.kind === d.kind && k.box.w * k.box.h > d.box.w * d.box.h * 1.3 && k.score >= d.score * 0.8 && insideFrac(d.box, k.box) > 0.9 && alignedSides(d.box, k.box) >= 3));
    const counts = {};
    return kept.slice(0, 30).map((d, i) => {
      const name = d.kind === 'person' ? 'Person' : d.kind === 'animal' ? (d.score >= 0.6 ? cap(d.label) : 'Animal') : cap(d.label);
      counts[name] = (counts[name] || 0) + 1;
      return { id: i + 1, kind: d.kind, name, label: d.label, score: d.score, box: { x: d.box.x / s, y: d.box.y / s, w: d.box.w / s, h: d.box.h / s }, abox: d.box, mask: null, pending: null, closeOnly: d.srcs.every((t) => t >= 2) };
    });
  }
  /** Trace every found person and animal (then objects) in the background, most important first. */
  prefetch() {
    const order = [...this.objects].sort((a, b) => rank(b) - rank(a));
    order.forEach((o, i) => this.maskFor(o, { prio: i < 4 ? 2 : 1 }).catch(() => { }));
    this.separate().catch(() => { });
  }
  /**
   * People and animals standing close together often come back as one shape (two people side by side, a rider
   * and the horse, someone holding a dog). Where two traced shapes overlap, trace each again with a point on the
   * part that is surely it and a point on the other one marked "not this".
   */
  separate() {
    if (this._sep) return this._sep;
    const living = this.objects.filter((o) => o.kind !== 'object'); const splits = new Map();
    // Each one is checked as soon as it and the ones whose boxes touch its box are traced (not after everything is).
    this._sep = Promise.allSettled(living.map((o) => (o.sepDone = (async () => {
      const near = living.filter((p) => p !== o && overlaps(p.abox, o.abox)); if (!near.length) return;
      await Promise.allSettled([o, ...near].map((p) => this.maskFor(p, { prio: 1 })));
      if (this.disposed || !o.mask || o.empty) return;
      // Two whose boxes differ but whose shapes came back the same (someone holding a cat): one shape holds both.
      for (const p of near) {
        if (!p.mask || p.empty || o.empty || (o.kind === p.kind && iou(o.abox, p.abox) > 0.6) || !sameShape(o.mask, p.mask)) continue;
        const key = Math.min(o.id, p.id) + ':' + Math.max(o.id, p.id);
        if (!splits.has(key)) splits.set(key, this.split(o, p).catch(() => false));
        const ok = await splits.get(key);
        // Two of a kind that could not be told apart: most likely one individual found twice. Keep the surer one.
        if (!ok && o.kind === p.kind && !o.empty && !p.empty) (o.score >= p.score ? p : o).empty = true;
      }
      if (this.disposed || o.empty) return;
      const others = [];
      for (const p of near) {
        if (!p.mask || p.empty || !overlaps(o.mask.bounds, p.mask.bounds)) continue;
        const shared = sharedArea(o.mask, p.mask);
        // Nearly the same shape twice: one individual found twice. Keep the surer one.
        if (o.kind === p.kind && shared > 0.72 * (o.mask.area + p.mask.area - shared)) { const drop = o.score >= p.score ? p : o; drop.empty = true; if (drop === o) return; continue; }
        if (shared > 0.1 * Math.min(o.mask.area, p.mask.area)) others.push(p);
      }
      // A box around two or more of the others (found once for the group as well): its shape is only theirs put
      // together. Unless it is surer than each of them (someone also found in parts), it is not one of its own.
      if (others.length >= 2 && others.every((p) => p.score > o.score)) {
        const M = o.mask.data; let own = 0;
        for (let i = 0; i < M.length; i++) if (M[i] >= 128 && !others.some((p) => p.mask.data[i] >= 128)) own++;
        if (own < 0.15 * o.mask.area) { o.empty = true; return; }
      }
      const rest = others.filter((p) => !p.empty);
      if (rest.length) await this.retrace(o, rest);
      // Seen only in the closer look, and its shape lies inside a surer one's of the same kind, also once that one is
      // traced on its own: a part of that one (a hand, half a face) found again.
      if (!o.closeOnly) return;
      for (const p of near) {
        if (p.empty || !p.mask || p.kind !== o.kind || !(p.score > o.score || (p.score === o.score && p.id < o.id))) continue;
        if (sharedArea(o.mask, p.mask) < 0.9 * o.mask.area) continue;
        await p.sepDone?.catch(() => { });
        if (!this.disposed && !p.empty && p.mask && o.mask && sharedArea(o.mask, p.mask) >= 0.9 * o.mask.area) { o.empty = true; return; }
      }
    })())));
    return this._sep;
  }
  /**
   * The exact shape of a found object, once it is told apart from the found ones it overlaps (see separate): use
   * this for a selection, so a click on someone holding a cat selects them without the cat.
   */
  async shapeOf(o, { prio = 5 } = {}) {
    const m = await this.maskFor(o, { prio });
    if (o.kind === 'object' || this.disposed) return m;
    for (const p of this.objects) if (p !== o && p.kind !== 'object' && overlaps(p.abox, o.abox)) this.maskFor(p, { prio }).catch(() => { });
    this.separate(); await o.sepDone?.catch(() => { });
    return (await this.maskFor(o, { prio })) || m;
  }
  /**
   * Split one shape that holds two found ones (someone holding a cat in front of them). A box takes in all that is
   * inside it, but a point picks out one thing: trace the one that has a part of its box to itself from a point
   * there alone, then the other inside its own box, with "not this" on the first one's parts. Resolves true when
   * both came out as shapes of their own.
   */
  async split(a, b) {
    const { w, h } = this; const blob = Math.max(a.mask.area, b.mask.area);
    const ownPart = (o, p) => deepest((i) => o.mask.data[i] >= 128 && !inBox(i, w, p.abox), w, h, o.abox);
    const ra = ownPart(a, b), rb = ownPart(b, a);
    const [first, second, pos] = (ra?.d || 0) >= (rb?.d || 0) ? [a, b, ra] : [b, a, rb];
    if (!pos || pos.d < 3) return false;
    const pt = (q, mode) => ({ brushMode: mode, point: [{ x: clamp01((q.x + 0.5) / w), y: clamp01((q.y + 0.5) / h) }] });
    const has = (m, q) => m.data[q.y * w + q.x] >= 128;
    const fits = (m) => m.area >= blob * 0.12 && m.area <= blob * 0.92;
    const before = [a.mask, b.mask];
    const m1 = await enqueue({ img: this, type: 'segment', strokes: [pt(pos, 1)], prio: 2 });
    if (!m1 || this.disposed || a.mask !== before[0] || b.mask !== before[1]) return false;
    const one = finishMask(m1, first.abox);
    if (!has(one, pos) || !fits(one)) return false;
    // The second one: the middle of what is left of its shape; "not this" on the first one's parts inside its box,
    // in its upper and its lower half (a face behind a held pet, the arms holding it), and on the point the first
    // one was traced from.
    const S = second.mask.data, O = one.data; const bx = second.abox;
    const pos2 = deepest((i) => S[i] >= 128 && O[i] < 128, w, h, bx);
    if (!pos2 || pos2.d < 3) return false;
    const neg = [deepest((i) => O[i] >= 128, w, h, { ...bx, h: bx.h / 2 }), deepest((i) => O[i] >= 128, w, h, { ...bx, y: bx.y + bx.h / 2, h: bx.h / 2 }), pos]
      .filter((q, k, all) => q && q.d >= 2 && !all.slice(0, k).some((r) => r && Math.hypot(r.x - q.x, r.y - q.y) < q.d));
    let two = null;
    const m2 = await enqueue({ img: this, type: 'segment', strokes: [...boxStrokes(second.abox, w, h), pt(pos2, 1), ...neg.map((q) => pt(q, 2))], prio: 2 });
    if (this.disposed || a.mask !== before[0] || b.mask !== before[1]) return false;
    if (m2) {
      const t = finishMask(m2, second.abox);
      if (has(t, pos2) && !neg.some((q) => has(t, q)) && fits(t) && sharedArea(t, one) < t.area * 0.25) two = t;
    }
    if (!two) { // what the first one's shape leaves of the second one's (without the thin rim along the first one's edge)
      const d = new Uint8Array(S.length); for (let i = 0; i < d.length; i++) d[i] = S[i] >= 128 && O[i] < 128 ? 255 : 0;
      const t = finishMask({ data: openMask(d, w, h, 2), w, h }, second.abox); if (!fits(t)) return false; two = t;
    }
    first.mask = one; second.mask = two; first.separated = second.separated = true;
    return true;
  }
  /** Trace o again, apart from the others its shape ran into (see separate). */
  retrace(o, others) {
    const { w, h } = this; const M = o.mask.data; const before = o.mask;
    // Surely this one: the middle of the part of its shape no other shape claims (or of its whole shape).
    let pos = deepest((i) => M[i] >= 128 && !others.some((p) => p.mask.data[i] >= 128), w, h, o.mask.bounds);
    const ownPart = !!pos && pos.d >= 2;
    if (!ownPart) pos = deepest((i) => M[i] >= 128, w, h, o.mask.bounds);
    if (!pos) return Promise.resolve(o.mask);
    const neg = [];
    for (const p of others) {
      const P = p.mask.data; const shared = sharedArea(o.mask, p.mask);
      // Surely the other one: the middle of its part inside this one's box that this shape left out…
      let q = deepest((i) => P[i] >= 128 && M[i] < 128, w, h, clipBox(p.mask.bounds, o.abox));
      // …or, when this shape swallowed a smaller one whole (a rider, a dog in someone's arms), the middle of that one.
      if ((!q || q.d < 3) && ownPart && shared > 0.6 * p.mask.area && p.mask.area < 0.9 * o.mask.area) q = deepest((i) => P[i] >= 128, w, h, p.mask.bounds);
      if (q && q.d >= 2 && Math.hypot(q.x - pos.x, q.y - pos.y) > (q.d + pos.d) * 0.5) neg.push(q);
    }
    if (!neg.length) return Promise.resolve(o.mask);
    const pt = (q, mode) => ({ brushMode: mode, point: [{ x: clamp01((q.x + 0.5) / w), y: clamp01((q.y + 0.5) / h) }] });
    const strokes = [...boxStrokes(o.abox, w, h), pt(pos, 1), ...neg.sort((a, b) => b.d - a.d).slice(0, 3).map((q) => pt(q, 2))];
    o.refining = enqueue({ img: this, type: 'segment', strokes, prio: 2 }).then((m) => {
      o.refining = null; if (!m || o.mask !== before) return o.mask;
      const fresh = finishMask(m, o.abox);
      // Keep the new shape only if it still holds the point that is surely this one, didn't fall apart and didn't
      // run out into the background.
      if (fresh.data[pos.y * w + pos.x] >= 128 && fresh.area >= before.area * 0.25 && fresh.area <= before.area * 1.25) { o.mask = fresh; o.separated = true; }
      return o.mask;
    }, () => { o.refining = null; return o.mask; });
    return o.refining;
  }
  /** The exact shape of a found object: {data (0..255), w, h, area, bounds}. */
  maskFor(o, { prio = 2 } = {}) {
    if (o.refining) return o.refining;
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
  segment({ points = [], box = null, hover = false, prio = hover ? 3 : 4, avoid = true } = {}) {
    const strokes = [];
    if (box) strokes.push(...boxStrokes({ x: box.x * this.s, y: box.y * this.s, w: box.w * this.s, h: box.h * this.s }, this.w, this.h, 0));
    for (const p of points) strokes.push({ brushMode: p.positive === false ? 2 : 1, point: [{ x: clamp01(p.x / this.W), y: clamp01(p.y / this.H) }] });
    // A click on something the detectors missed, right next to a person or animal they found (someone standing
    // close behind another, say): tell the tracer the found ones are not it, so it doesn't spill into them.
    if (avoid && !box && points.length === 1 && points[0].positive !== false) {
      for (const q of this.avoidPoints(points[0].x * this.s, points[0].y * this.s)) strokes.push({ brushMode: 2, point: [{ x: clamp01((q.x + 0.5) / this.w), y: clamp01((q.y + 0.5) / this.h) }] });
    }
    if (!strokes.length) return Promise.resolve(null);
    return enqueue({ img: this, type: 'segment', strokes, prio, hover }).then((m) => (m ? finishMask(m, box ? { x: box.x * this.s, y: box.y * this.s, w: box.w * this.s, h: box.h * this.s } : null) : null));
  }
  /** Middle points of traced people and animals near (x, y) (analysis pixels) that are clearly not what is there. */
  avoidPoints(x, y) {
    const { w, h } = this; x = Math.min(w - 1, Math.max(0, Math.round(x))); y = Math.min(h - 1, Math.max(0, Math.round(y)));
    const r = Math.max(3, Math.round(Math.max(w, h) * 0.03)); const out = [];
    for (const o of this.objects) {
      if (o.kind === 'object' || !o.mask || o.empty) continue;
      const b = o.abox, mx = b.w * 0.25, my = b.h * 0.25;
      if (x < b.x - mx || x > b.x + b.w + mx || y < b.y - my || y > b.y + b.h + my) continue; // not nearby
      // On it, or just beside its edge (maybe a hand it missed): leave it to the tracer.
      let near = false; const d = o.mask.data;
      for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r) && !near; yy += 2) for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx += 2) if (d[yy * w + xx] >= 128) { near = true; break; }
      if (near) continue;
      const c = (o.core ||= { mask: null, p: null }); if (c.mask !== o.mask) { c.mask = o.mask; c.p = deepest((i) => d[i] >= 128, w, h, o.mask.bounds); }
      if (c.p) out.push({ ...c.p, dist: Math.hypot(c.p.x - x, c.p.y - y) });
    }
    return out.sort((a, b) => a.dist - b.dist).slice(0, 3);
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
    const living = this.objects.filter((o) => o.kind !== 'object' && !o.empty);
    if (living.length) {
      const area = (o) => o.box.w * o.box.h; const big = Math.max(...living.map(area));
      const main = living.filter((o) => area(o) >= big * 0.18);
      // A pet or a child right next to one of them belongs in the picture too, even when much smaller.
      const near = (a, b) => { const gx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0), gy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0); return Math.max(gx, gy) <= Math.max(a.w, a.h, b.w, b.h) * 0.06; };
      return [...main, ...living.filter((o) => !main.includes(o) && area(o) >= big * 0.03 && main.some((m) => near(m.box, o.box)))];
    }
    const objs = [...this.objects].sort((a, b) => b.score * b.box.w * b.box.h - a.score * a.box.w * a.box.h);
    return objs.slice(0, 1);
  }
  dispose() { this.disposed = true; pool.queue = pool.queue.filter((j) => { if (j.img === this) { j.resolve(null); return false; } return true; }); }
}

const rank = (o) => (o.kind === 'object' ? 0 : 2) + o.score + Math.min(1, (o.abox.w * o.abox.h) / 40000);
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const interArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
function iou(a, b) { const i = interArea(a, b); return i / (a.w * a.h + b.w * b.h - i || 1); }
const insideFrac = (a, b) => interArea(a, b) / (a.w * a.h || 1); // how much of box a lies inside box b
/** How many sides of box a line up with the same side of box b (within 6% of b's size). */
function alignedSides(a, b) { const tx = b.w * 0.06, ty = b.h * 0.06; return (Math.abs(a.x - b.x) < tx) + (Math.abs(a.x + a.w - b.x - b.w) < tx) + (Math.abs(a.y - b.y) < ty) + (Math.abs(a.y + a.h - b.y - b.h) < ty); }
/** Two detections of the same thing: the same kind (any two animals count) and boxes that mostly agree. Returns their overlap, or 0. */
function sameThing(k, d) {
  const v = iou(k.box, d.box);
  if (k.kind !== d.kind && !(k.kind === 'animal' && d.kind === 'animal')) return k.kind !== 'object' && d.kind !== 'object' && v > 0.85 ? v : 0;
  return v > (k.srcs.includes(d.src) ? 0.72 : 0.55) ? v : 0;
}
const overlaps = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inBox = (i, w, b) => { const x = i % w, y = (i - x) / w; return x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h; };
/** Binary opening (shrink, then grow back by r pixels): takes away specks and thin rims, keeps the rest. */
function openMask(d, w, h, r) {
  const pass = (src, grow) => { // a (2r+1)-square min (shrink) or max (grow), one direction at a time
    const a = new Uint8Array(src.length), b = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = grow ? 0 : 255; for (let k = -r; k <= r; k++) { const xx = x + k; const u = xx < 0 || xx >= w ? (grow ? 0 : 255) : src[y * w + xx]; v = grow ? Math.max(v, u) : Math.min(v, u); } a[y * w + x] = v; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = grow ? 0 : 255; for (let k = -r; k <= r; k++) { const yy = y + k; const u = yy < 0 || yy >= h ? (grow ? 0 : 255) : a[yy * w + x]; v = grow ? Math.max(v, u) : Math.min(v, u); } b[y * w + x] = v; }
    return b;
  };
  return pass(pass(d, false), true);
}
/** Two traced shapes that are nearly the same pixels. */
function sameShape(a, b) { const s = sharedArea(a, b); return s > 0.85 * Math.min(a.area, b.area) && s > 0.7 * Math.max(a.area, b.area); }
/** Pixels two traced shapes share. */
function sharedArea(a, b) {
  const A = a.data, B = b.data, w = a.w; const ba = a.bounds, bb = b.bounds; if (!overlaps(ba, bb)) return 0;
  const x0 = Math.max(ba.x, bb.x), y0 = Math.max(ba.y, bb.y), x1 = Math.min(ba.x + ba.w, bb.x + bb.w), y1 = Math.min(ba.y + ba.h, bb.y + bb.h); let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0, i = y * w + x0; x < x1; x++, i++) if (A[i] >= 128 && B[i] >= 128) n++;
  return n;
}
/** The part of box a inside box b (null when they don't meet). */
function clipBox(a, b) { if (!overlaps(a, b)) return null; const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y); return { x: x0, y: y0, w: Math.min(a.x + a.w, b.x + b.w) - x0, h: Math.min(a.y + a.h, b.y + b.h) - y0 }; }
/**
 * The point deepest inside a region (farthest from its edge, and from the edge of the box searched), found with a
 * chamfer distance transform over that box. test(i) says whether pixel i (of a w-wide picture) is in the region.
 * Returns {x, y, d} (d: distance to the edge in pixels) or null when the region is empty there.
 */
function deepest(test, w, h, bb) {
  if (!bb) return null;
  const x0 = Math.max(0, Math.floor(bb.x)), y0 = Math.max(0, Math.floor(bb.y)), x1 = Math.min(w - 1, Math.ceil(bb.x + bb.w) - 1), y1 = Math.min(h - 1, Math.ceil(bb.y + bb.h) - 1);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (bw < 1 || bh < 1) return null;
  const d = new Float32Array(bw * bh); const D = Math.SQRT2;
  for (let y = 0; y < bh; y++) for (let x = 0, i = y * bw, j = (y0 + y) * w + x0; x < bw; x++, i++, j++) d[i] = test(j) ? 1e9 : 0;
  for (let y = 0; y < bh; y++) for (let x = 0, i = y * bw; x < bw; x++, i++) {
    if (!d[i]) continue;
    let v = d[i]; const l = x > 0, u = y > 0, r = x < bw - 1;
    v = Math.min(v, (l ? d[i - 1] : 0) + 1, (u ? d[i - bw] : 0) + 1, (l && u ? d[i - bw - 1] : 0) + D, (r && u ? d[i - bw + 1] : 0) + D); d[i] = v;
  }
  let best = -1, bi = -1;
  for (let y = bh - 1; y >= 0; y--) for (let x = bw - 1, i = y * bw + bw - 1; x >= 0; x--, i--) {
    if (!d[i]) continue;
    let v = d[i]; const l = x > 0, dn = y < bh - 1, r = x < bw - 1;
    v = Math.min(v, (r ? d[i + 1] : 0) + 1, (dn ? d[i + bw] : 0) + 1, (r && dn ? d[i + bw + 1] : 0) + D, (l && dn ? d[i + bw - 1] : 0) + D); d[i] = v;
    if (v > best) { best = v; bi = i; }
  }
  return bi < 0 ? null : { x: x0 + (bi % bw), y: y0 + Math.floor(bi / bw), d: best };
}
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
