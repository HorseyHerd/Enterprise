// Enterprise Image AI: the picture maker that comes with the Enterprise desktop app. It runs on this computer
// (stable-diffusion.cpp in the desktop service), so prompts and pictures never leave it and there is no limit.
import { platform } from '../core/platform.js';
import { blobToBase64, dataURLToBlob } from '../core/dom.js';

let cached = null, cachedAt = 0;

/** What the desktop service has: {available, reason, models:[{id, name, ready, bundled, edit, ...}], default, gpu}. */
export async function localImageStatus({ fresh = false } = {}) {
  if (!platform.service) return { available: false, reason: 'Pictures are made on the computer by the Enterprise desktop app.', models: [] };
  if (!fresh && cached && Date.now() - cachedAt < 4000) return cached;
  cached = await platform.api('/api/image/status'); cachedAt = Date.now();
  return cached;
}

const STAGES = {
  queued: 'Waiting for the picture before it…', waiting: 'Waiting for the picture before it…',
  loading: 'Loading the image model (the first picture takes longer)…', preparing: 'Reading the description…',
  conditioning: 'Reading the description…', sampling: 'Drawing…', vae_encode: 'Reading the picture…', vae_decode: 'Finishing the picture…',
  upscaling: 'Adding detail…', encoding: 'Saving the picture…',
};

/**
 * Make pictures on this computer. Returns Blob[] (PNG).
 * mask: white = change, black = keep (Enterprise's own masks are converted by the caller).
 * onProgress({fraction, label, preview: dataURL|null, step, steps})
 */
export async function generateLocal({ model, prompt, negative, width = 1024, height = 1024, image, mask, strength, mode, count = 1, seed, steps, quality, cfg, signal, onProgress }) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const body = { model, prompt, negative, width, height, count, seed, steps, quality, cfg, strength, mode };
  if (image) body.image = await blobToBase64(image);
  if (mask) body.mask = await blobToBase64(mask);
  onProgress?.({ fraction: 0.02, label: 'Starting the image engine…', preview: null });
  const started = await platform.api('/api/image/generate', body);
  const id = started.id;
  const onAbort = () => { platform.api('/api/image/cancel', { id }).catch(() => { }); };
  signal?.addEventListener('abort', onAbort, { once: true });
  let since = 0, lastPreview = null, pass = 1;
  const total = Math.max(1, count);
  try {
    for (let wait = 250; ; wait = Math.min(900, wait + 100)) {
      await new Promise((r) => setTimeout(r, wait));
      const j = await platform.api('/api/image/job', { id, since });
      if (j.preview) { since = j.previewKey; lastPreview = 'data:image/png;base64,' + j.preview; }
      if (j.pass) pass = j.pass;
      const inPass = j.steps ? (j.step || 0) / j.steps : 0;
      const frac = j.status === 'completed' ? 1 : Math.min(0.98, 0.05 + 0.93 * (((Math.min(pass, total) - 1) + (j.stage === 'sampling' ? inPass : j.stage === 'vae_decode' || j.stage === 'encoding' ? 1 : 0)) / total));
      const what = STAGES[j.stage] || 'Working…';
      const label = j.stage === 'sampling' && j.steps ? `${total > 1 ? `Picture ${Math.min(pass, total)} of ${total}: drawing` : 'Drawing'}, step ${j.step || 0} of ${j.steps}` : what;
      onProgress?.({ fraction: frac, label, preview: lastPreview, step: j.step, steps: j.steps, seed: started.seed });
      if (j.status === 'completed') return Promise.all((j.images || []).map((b) => dataURLToBlob('data:image/png;base64,' + b)));
      if (j.status === 'failed' || j.status === 'cancelled') {
        if (signal?.aborted || j.status === 'cancelled') throw new DOMException('Cancelled', 'AbortError');
        throw new Error(j.error || 'The picture could not be made.');
      }
    }
  } finally { signal?.removeEventListener('abort', onAbort); }
}
