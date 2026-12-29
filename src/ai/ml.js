// On-device neural models, run on this computer with Transformers.js and ONNX Runtime (WebAssembly):
//  - Segment Anything (SlimSAM): click a point, get a precise object mask (AI Select's Segment Anything engine)
//  - MODNet: portrait cut-out with hair detail (AI Select's Portrait engine)
//  - Whisper base: speech to text (on-device captions, Learn's speaking questions)
// The runtime is in vendor/transformers and the models come with the installers and the Android app, in
// vendor/models/hf (tools/fetch-models.mjs puts them there), so nothing is downloaded and they work offline.
// Only when Enterprise runs from source without those files do the models download once from Hugging Face.
const VENDOR = new URL('../../vendor/', import.meta.url).href;
const RUNTIME = VENDOR + 'transformers/';
const BUNDLED = VENDOR + 'models/hf/';
let tfPromise = null;
let bundledNow = false;
const cache = new Map();

export const ML_MODELS = {
  sam: { name: 'Segment Anything (SlimSAM)', repo: 'Xenova/slimsam-77-uniform', size: '40 MB', license: 'Apache-2.0', by: 'Meta AI / Zigeng Chen' },
  modnet: { name: 'MODNet portrait cut-out', repo: 'Xenova/modnet', size: '26 MB', license: 'Apache-2.0', by: 'Zhanghan Ke' },
  whisper: { name: 'Whisper base (speech to text)', repo: 'onnx-community/whisper-base', size: '80 MB', license: 'MIT', by: 'OpenAI' },
};

let bundledP = null;
/** Resolves true when the models came with this copy of Enterprise (always, in the installers and the Android app). */
export function mlBundled() {
  if (!bundledP) {
    bundledP = fetch(BUNDLED + 'bundled.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !!j && Array.isArray(j.repos) && Object.values(ML_MODELS).every((m) => j.repos.includes(m.repo)))
      .catch(() => false);
  }
  return bundledP;
}

async function tf() {
  if (!tfPromise) {
    tfPromise = (async () => {
      const [m, bundled] = await Promise.all([import(/* @vite-ignore */ RUNTIME + 'transformers.min.js'), mlBundled()]);
      const env = m.env;
      env.backends.onnx.wasm.wasmPaths = RUNTIME; // the WebAssembly engine comes with Enterprise too
      // Several CPU threads where the page may share memory between them (the desktop app allows it), else one.
      if (typeof SharedArrayBuffer !== 'undefined') env.backends.onnx.wasm.numThreads = Math.min(4, Math.ceil((navigator.hardwareConcurrency || 2) / 2));
      env.allowLocalModels = bundled;
      env.localModelPath = BUNDLED;
      env.allowRemoteModels = !bundled; // an installed Enterprise never goes online for a model
      env.useBrowserCache = !bundled; // bundled files are read where they are, not copied into a cache
      bundledNow = bundled;
      return m;
    })().catch((e) => { tfPromise = null; throw new Error('Could not start the on-device AI (' + e.message + ').'); });
  }
  return tfPromise;
}

/** Loads a model once (shared by later calls); a failed load is forgotten so the next call tries again. */
function once(key, name, load) {
  if (!cache.has(key)) {
    const p = load().catch((e) => {
      cache.delete(key);
      const msg = String(e?.message || e);
      if (bundledNow) throw new Error(`The ${name} model could not be loaded from this copy of Enterprise (${msg}). Reinstalling Enterprise puts it back.`);
      if (/fetch|network|Failed to load|HTTP|40\d|50\d/i.test(msg)) throw new Error(`The ${name} model downloads once (internet needed the first time) when Enterprise runs from source. (${msg})`);
      throw e;
    });
    cache.set(key, p);
  }
  return cache.get(key);
}

function progressCb(onProgress) {
  const files = new Map();
  return (p) => {
    if (p.status === 'progress' && p.total) {
      files.set(p.file, [p.loaded, p.total]); let a = 0, b = 0; for (const [l, t] of files.values()) { a += l; b += t; }
      onProgress?.(a / b, (bundledNow ? 'Loading the model… ' : 'Downloading the model… ') + Math.round((a / b) * 100) + '%');
    }
    if (p.status === 'ready') onProgress?.(1, 'Model ready');
  };
}

/* ---------- Segment Anything ---------- */
async function loadSAM(onProgress) {
  const T = await tf();
  return once('sam', ML_MODELS.sam.name, async () => {
    const model = await T.SamModel.from_pretrained(ML_MODELS.sam.repo, { progress_callback: progressCb(onProgress), device: 'wasm', dtype: 'fp32' });
    const processor = await T.AutoProcessor.from_pretrained(ML_MODELS.sam.repo);
    return { T, model, processor, embedKey: null, embeds: null, inputs: null };
  });
}

/**
 * Segment the object at points. canvas: HTMLCanvasElement|ImageData source; points: [{x, y, positive}] in canvas pixels.
 * Returns Float32Array alpha mask (0..1) at canvas size.
 */
export async function samSegment(canvas, points, { onProgress, cacheKey } = {}) {
  const S = await loadSAM(onProgress);
  const { T, model, processor } = S;
  if (!S.embeds || S.embedKey !== cacheKey) {
    onProgress?.(0.5, 'Analyzing image…');
    const url = canvas.toDataURL('image/png');
    const image = await T.RawImage.read(url);
    S.inputs = await processor(image);
    S.embeds = await model.get_image_embeddings(S.inputs);
    S.embedKey = cacheKey; S.size = [canvas.width, canvas.height];
  }
  // Points are given in original pixel coords; the processor rescales them via reshaped_input_sizes.
  const reshaped = S.inputs.reshaped_input_sizes[0]; const orig = S.inputs.original_sizes[0];
  const sx = reshaped[1] / orig[1], sy = reshaped[0] / orig[0];
  const pts = points.map((p) => [p.x * sx, p.y * sy]);
  const labels = points.map((p) => (p.positive === false ? 0n : 1n));
  const input_points = new T.Tensor('float32', pts.flat(), [1, 1, pts.length, 2]);
  const input_labels = new T.Tensor('int64', labels, [1, 1, labels.length]);
  const out = await model({ ...S.embeds, input_points, input_labels });
  const masks = await processor.post_process_masks(out.pred_masks, S.inputs.original_sizes, S.inputs.reshaped_input_sizes);
  const scores = out.iou_scores.data; let best = 0; for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  const m = masks[0]; // [1, 3, H, W] booleans
  const [, , H, W] = m.dims; const data = m.data; const res = new Float32Array(W * H); const off = best * W * H;
  for (let i = 0; i < W * H; i++) res[i] = data[off + i] ? 1 : 0;
  return { mask: res, width: W, height: H, score: scores[best] };
}

/* ---------- Portrait matting ---------- */
export async function modnetMatte(canvas, { onProgress } = {}) {
  const T = await tf();
  const { model, processor } = await once('modnet', ML_MODELS.modnet.name, async () => ({
    model: await T.AutoModel.from_pretrained(ML_MODELS.modnet.repo, { progress_callback: progressCb(onProgress), device: 'wasm', dtype: 'fp32' }),
    processor: await T.AutoProcessor.from_pretrained(ML_MODELS.modnet.repo),
  }));
  const image = await T.RawImage.read(canvas.toDataURL('image/png'));
  const { pixel_values } = await processor(image);
  const { output } = await model({ input: pixel_values });
  const matte = await T.RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(canvas.width, canvas.height);
  const res = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < res.length; i++) res[i] = matte.data[i * matte.channels] / 255;
  return { mask: res, width: canvas.width, height: canvas.height };
}

/* ---------- Whisper ---------- */
export async function transcribeLocal(audioBlob, { language, onProgress } = {}) {
  const T = await tf();
  // 8-bit Whisper on the CPU: the same files on every computer and phone, and many times faster than real time.
  const asr = await once('whisper', ML_MODELS.whisper.name, () => T.pipeline('automatic-speech-recognition', ML_MODELS.whisper.repo, { progress_callback: progressCb(onProgress), device: 'wasm', dtype: 'q8' }));
  onProgress?.(0.9, 'Listening…');
  const pcm = await decodeTo16kMono(audioBlob);
  const out = await asr(pcm, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5, language: language || null, task: 'transcribe' });
  const segments = (out.chunks || []).map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? (c.timestamp[0] ?? 0) + 2, text: c.text.trim() })).filter((s) => s.text);
  return { text: out.text?.trim() || '', segments };
}

export async function decodeTo16kMono(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await ctx.decodeAudioData(buf.slice(0)); ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = decoded; src.connect(off.destination); src.start();
  const r = await off.startRendering();
  return r.getChannelData(0);
}
