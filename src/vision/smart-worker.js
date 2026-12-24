// Smart Select engine, off the main thread. Runs Google's MediaPipe models on this computer:
//  - two detectors (EfficientDet-Lite0 and the larger Lite2) find people, animals and everyday objects (boxes);
//    each catches some the other misses, and Lite2 tells apart people standing close together;
//  - the interactive segmenter cuts out exactly the thing under a click, a scribble or a box.
// The page sends one job at a time and keeps its own priority queue, so a hover or a click never waits
// behind background work for long.
// Messages in:  {type:'init', base, det: ArrayBuffer, det2: ArrayBuffer|null, seg: ArrayBuffer, prefer: 'auto'|'GPU'|'CPU'}
//               {type:'image', key, bitmap: ImageBitmap, detect: boolean, quick?: boolean (boxes only: no cut-outs from it)}
//               {type:'segment', id, key, strokes: [{brushMode: 1|2|3, point: [{x, y}] (0..1)}]}
// Messages out: {type:'ready', delegate, renderer} | {type:'objects', key, objects: [{label, score, box, src: 0|1}], ms}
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

function setImage({ key, bitmap, detect, quick = false }) {
  const t0 = performance.now(); let objects = [];
  if (detect) {
    for (const { src, d: det } of detectors) {
      const r = det.detect(bitmap);
      for (const d of r.detections) objects.push({ src, label: d.categories[0]?.categoryName || 'object', score: d.categories[0]?.score || 0, box: { x: d.boundingBox.originX, y: d.boundingBox.originY, w: d.boundingBox.width, h: d.boundingBox.height } });
    }
  }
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
    else if (m.type === 'image') { const r = setImage(m); self.postMessage({ type: 'objects', key: m.key, objects: r.objects, ms: r.ms }); }
    else if (m.type === 'segment') { const r = segment(m); self.postMessage({ type: 'mask', id: m.id, key: m.key, data: r.data.buffer, w: r.w, h: r.h, ms: r.ms }, [r.data.buffer]); }
  } catch (e) {
    m.bitmap?.close?.();
    self.postMessage({ type: 'error', id: m.id, key: m.key, req: m.type, message: e?.message || String(e) });
  }
};
