// Smart Select engine, off the main thread. Runs Google's MediaPipe models on this computer:
//  - two detectors (EfficientDet-Lite0 and the larger Lite2) find people, animals and everyday objects (boxes);
//    each catches some the other misses, and Lite2 tells apart people standing close together;
//  - the interactive segmenter cuts out exactly the thing under a click, a scribble or a box.
// The page sends one job at a time and keeps its own priority queue, so a hover or a click never waits
// behind background work for long.
// Messages in:  {type:'init', base, det: ArrayBuffer, det2: ArrayBuffer|null, seg: ArrayBuffer, prefer: 'auto'|'GPU'|'CPU'}
//               {type:'image', key, bitmap: ImageBitmap, detect: boolean, quick?: boolean (boxes only: no cut-outs from it)}
//               {type:'segment', id, key, strokes: [{brushMode: 1|2|3, point: [{x, y}] (0..1)}]}
// Messages out: {type:'ready', delegate, renderer} | {type:'objects', key, objects: [{label, score, box, src, cut?}], ms}
//               (src: 0 Lite0, 1 Lite2 on the whole picture; 2 + 2i and 3 + 2i the same on square i of it, see detectAll)
//               {type:'mask', id, key, data: ArrayBuffer (Uint8 0..255), w, h, ms} | {type:'error', id, message}

// The MediaPipe loader imports its runtime with import() and expects it to set self.ModuleFactory, which it
// only does the first time a module is evaluated. Hand it the module's export so a second model loads too.
self.import = async (url) => { const m = await import(url); if (!self.ModuleFactory) self.ModuleFactory = m.default; return m; };

let mp = null, detectors = [], segmenter = null, delegate = 'CPU', current = null;

function gpuRenderer() {
  try {
    const c = new OffscreenCanvas(1, 1); const gl = c.getContext('webgl2'); if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const r = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return r;
  } catch { return null; }
}

async function init({ base, det, det2 = null, seg, prefer = 'auto' }) {
  mp = await import(base + '/vision_bundle.mjs');
  const fileset = await mp.FilesetResolver.forVisionTasks(base + '/wasm', true);
  const renderer = gpuRenderer();
  // Software graphics (no GPU, or a blocklisted driver) runs these models far slower than the CPU path.
  const software = !renderer || /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
  const wantGPU = prefer === 'GPU' || (prefer === 'auto' && !software);
  const detector = (buf) => mp.ObjectDetector.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: new Uint8Array(buf), delegate: 'CPU' }, runningMode: 'IMAGE', scoreThreshold: 0.2, maxResults: 40, canvas: new OffscreenCanvas(1, 1) });
  if (det) detectors.push({ src: 0, d: await detector(det) });
  if (det2) { try { detectors.push({ src: 1, d: await detector(det2) }); } catch (e) { console.warn('Smart Select: the second detector did not load', e); } }
  const make = (d) => mp.InteractiveSegmenter.createFromOptions(fileset, { baseOptions: { modelAssetBuffer: new Uint8Array(seg), delegate: d }, canvas: new OffscreenCanvas(1, 1) });
  if (wantGPU) { try { segmenter = await make('GPU'); delegate = 'GPU'; } catch (e) { console.warn('Smart Select: GPU unavailable, using the CPU', e); } }
  if (!segmenter) { segmenter = await make('CPU'); delegate = 'CPU'; }
  return { delegate, renderer: renderer || 'none' };
}

/** What the detectors find in img; r: where img sits in the whole picture (W x H) when it is a square of it. */
function runDetectors(img, r = null, W = 0, H = 0) {
  const out = [];
  for (const { src, d: det } of detectors) {
    for (const d of det.detect(img).detections) {
      const b = d.boundingBox, c = d.categories[0];
      const o = { src: r ? 2 + 2 * r.i + src : src, label: c?.categoryName || 'object', score: c?.score || 0, box: { x: b.originX + (r ? r.x : 0), y: b.originY + (r ? r.y : 0), w: b.width, h: b.height } };
      if (r) { // it runs into an edge of the square that is not an edge of the picture: it may be cut short
        const t = Math.max(2, r.w * 0.012);
        if ((r.x > 0 && b.originX < t) || (r.x + r.w < W && b.originX + b.width > r.w - t) || (r.y > 0 && b.originY < t) || (r.y + r.h < H && b.originY + b.height > r.h - t)) o.cut = true;
      }
      out.push(o);
    }
  }
  return out;
}
/** Overlapping squares along the long side of a wide or tall picture (none for a squarish one). */
function squares(W, H) {
  const long = Math.max(W, H), short = Math.min(W, H); if (long < short * 1.2 || short < 96) return [];
  const n = Math.min(5, Math.ceil((long - short) / (short * 0.65)) + 1); const out = [];
  for (let i = 0; i < n; i++) { const o = Math.round((i * (long - short)) / (n - 1)); out.push(W >= H ? { i, x: o, y: 0, w: short, h: short } : { i, x: 0, y: o, w: short, h: short }); }
  return out;
}
/**
 * Each detector sees the whole picture shrunk to one small square, so in a wide or tall photo everything comes out
 * squeezed and small, and a pet held in someone's arms or a child in front of a parent can go unseen. A closer look
 * at overlapping squares of the picture finds them. The page joins what both looks found (see buildObjects).
 */
async function detectAll(bitmap) {
  const W = bitmap.width, H = bitmap.height; const objects = runDetectors(bitmap);
  for (const r of squares(W, H)) {
    const crop = await createImageBitmap(bitmap, r.x, r.y, r.w, r.h);
    try { objects.push(...runDetectors(crop, r, W, H)); } finally { crop.close?.(); }
  }
  return objects;
}

async function setImage({ key, bitmap, detect, quick = false }) {
  const t0 = performance.now(); let objects = [];
  if (detect) objects = quick ? runDetectors(bitmap) : await detectAll(bitmap);
  if (quick) { bitmap.close?.(); return { objects, ms: performance.now() - t0 }; } // boxes only (tracking video frames)
  segmenter.setImage(bitmap);
  current = { key, w: bitmap.width, h: bitmap.height };
  bitmap.close?.();
  return { objects, ms: performance.now() - t0 };
}

function segment({ key, strokes }) {
  if (!current || current.key !== key) throw new Error('stale');
  const t0 = performance.now();
  const m = segmenter.segment(strokes.map((s) => ({ brushMode: s.brushMode, isCompleted: true, point: s.point })));
  const f = m.getAsFloat32Array(); const w = m.width, h = m.height;
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) { const v = f[i]; out[i] = v <= 0 ? 0 : v >= 1 ? 255 : v * 255 + 0.5; }
  m.close?.();
  return { data: out, w, h, ms: performance.now() - t0 };
}

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'init') self.postMessage({ type: 'ready', ...(await init(m)) });
    else if (m.type === 'image') { const r = await setImage(m); self.postMessage({ type: 'objects', key: m.key, objects: r.objects, ms: r.ms }); }
    else if (m.type === 'segment') { const r = segment(m); self.postMessage({ type: 'mask', id: m.id, key: m.key, data: r.data.buffer, w: r.w, h: r.h, ms: r.ms }, [r.data.buffer]); }
  } catch (e) {
    m.bitmap?.close?.();
    self.postMessage({ type: 'error', id: m.id, key: m.key, req: m.type, message: e?.message || String(e) });
  }
};
