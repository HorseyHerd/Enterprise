// Optional on-device neural models (downloaded once, then run on this computer via WebGPU/WASM):
//  - Segment Anything (SlimSAM): click a point, get a precise object mask (used by AI Select)
//  - MODNet: portrait background removal
//  - Whisper: speech-to-text for captions
//  - Depth Anything V2: depth maps (portrait blur, 3D photo)
// Uses Transformers.js loaded on first use. Models are cached by the app after the first download.
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';
let tfPromise = null;
const cache = new Map();

export const ML_MODELS = {
  sam: { name: 'Segment Anything (SlimSAM)', repo: 'Xenova/slimsam-77-uniform', size: '≈ 14 MB', license: 'Apache-2.0', by: 'Meta AI / Zigeng Chen' },
  modnet: { name: 'MODNet portrait matting', repo: 'Xenova/modnet', size: '≈ 26 MB', license: 'Apache-2.0', by: 'ZHKKKe' },
  whisper: { name: 'Whisper base (speech to text)', repo: 'onnx-community/whisper-base', size: '≈ 80 MB', license: 'MIT', by: 'OpenAI' },
  depth: { name: 'Depth Anything V2 small', repo: 'onnx-community/depth-anything-v2-small', size: '≈ 27 MB', license: 'Apache-2.0', by: 'Depth Anything team' },
};

async function tf() {
  if (!tfPromise) tfPromise = import(/* @vite-ignore */ TRANSFORMERS_URL).then((m) => { m.env.allowLocalModels = false; m.env.useBrowserCache = true; return m; })
    .catch((e) => { tfPromise = null; throw new Error('Could not load the on-device AI runtime. An internet connection is needed the first time. (' + e.message + ')'); });
  return tfPromise;
}
const device = () => (navigator.gpu ? 'webgpu' : 'wasm');

function progressCb(onProgress) {
  const files = new Map();
  return (p) => {
    if (p.status === 'progress' && p.total) { files.set(p.file, [p.loaded, p.total]); let a = 0, b = 0; for (const [l, t] of files.values()) { a += l; b += t; } onProgress?.(a / b, 'Downloading model… ' + Math.round((a / b) * 100) + '%'); }
    if (p.status === 'ready') onProgress?.(1, 'Model ready');
  };
}

/* ---------- Segment Anything ---------- */
async function loadSAM(onProgress) {
  if (cache.has('sam')) return cache.get('sam');
  const T = await tf();
  const p = (async () => {
    const model = await T.SamModel.from_pretrained(ML_MODELS.sam.repo, { progress_callback: progressCb(onProgress), device: 'wasm', dtype: 'fp32' });
    const processor = await T.AutoProcessor.from_pretrained(ML_MODELS.sam.repo);
    return { T, model, processor, embedKey: null, embeds: null, inputs: null };
  })();
  cache.set('sam', p); p.catch(() => cache.delete('sam'));
  return p;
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
  if (!cache.has('modnet')) cache.set('modnet', (async () => ({
    model: await T.AutoModel.from_pretrained(ML_MODELS.modnet.repo, { progress_callback: progressCb(onProgress), device: 'wasm', dtype: 'fp32' }),
    processor: await T.AutoProcessor.from_pretrained(ML_MODELS.modnet.repo),
  }))());
  const { model, processor } = await cache.get('modnet');
  const image = await T.RawImage.read(canvas.toDataURL('image/png'));
  const { pixel_values } = await processor(image);
  const { output } = await model({ input: pixel_values });
  const matte = await T.RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(canvas.width, canvas.height);
  const res = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < res.length; i++) res[i] = matte.data[i * matte.channels] / 255;
  return { mask: res, width: canvas.width, height: canvas.height };
}

/* ---------- Depth ---------- */
export async function depthMap(canvas, { onProgress } = {}) {
  const T = await tf();
  if (!cache.has('depth')) cache.set('depth', T.pipeline('depth-estimation', ML_MODELS.depth.repo, { progress_callback: progressCb(onProgress), device: device() }));
  const pipe = await cache.get('depth');
  const out = await pipe(canvas.toDataURL('image/png'));
  const d = await out.depth.resize(canvas.width, canvas.height);
  const res = new Float32Array(canvas.width * canvas.height);
  for (let i = 0; i < res.length; i++) res[i] = d.data[i * d.channels] / 255;
  return { depth: res, width: canvas.width, height: canvas.height };
}

/* ---------- Whisper ---------- */
export async function transcribeLocal(audioBlob, { language, onProgress } = {}) {
  const T = await tf();
  if (!cache.has('whisper')) cache.set('whisper', T.pipeline('automatic-speech-recognition', ML_MODELS.whisper.repo, { progress_callback: progressCb(onProgress), device: device(), dtype: navigator.gpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8' }));
  const asr = await cache.get('whisper');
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
