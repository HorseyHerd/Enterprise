// The on-device image models Enterprise knows. Shared by the desktop service (server/imagegen.js), the tests
// and Settings, so each model is described in one place.
//
// The models are too big for the installers (GitHub release files and Windows installers stop at 2 GB), so
// Enterprise downloads the one you choose once, the first time you make a picture, and keeps it across updates.
// Every file is pinned: the exact Hugging Face revision, its size and its SHA-256, checked before it is used.
// Licences: each model here allows commercial use (Apache-2.0, checked on its model card when it was added).

const hf = (repo, rev, file) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`;

export const IMAGE_MODELS = {
  'flux2-klein-4b': {
    name: 'FLUX.2 klein 4B', short: 'FLUX.2 klein', by: 'Black Forest Labs', license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/black-forest-labs/FLUX.2-klein-4B',
    about: 'Best quality: follows long descriptions closely, writes legible text and edits pictures from instructions ("make it night"). Works best with 16 GB of memory or a graphics card with 8 GB.',
    quality: 'best', rank: 2, edit: true, inpaint: true, ram: 10,
    files: [
      { role: 'diffusion_model', name: 'flux-2-klein-4b-Q4_0.gguf', bytes: 2460378560, sha256: 'd1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4',
        url: hf('leejet/FLUX.2-klein-4B-GGUF', '3b1f5a9dc3abb32238b053aeb3d823c30afdacbd', 'flux-2-klein-4b-Q4_0.gguf') },
      { role: 'llm', name: 'Qwen3-4B-Q4_K_M.gguf', bytes: 2497281312, sha256: 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a',
        url: hf('unsloth/Qwen3-4B-GGUF', '22c9fc8a8c7700b76a1789366280a6a5a1ad1120', 'Qwen3-4B-Q4_K_M.gguf') },
      { role: 'vae', name: 'flux2-vae.safetensors', bytes: 336211292, sha256: '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3',
        url: hf('Comfy-Org/Flux-2-Klein-4B', '5b3abca5c0dc1ecd4eaf3340868d09063fc1c965', 'split_files/vae/flux2-vae.safetensors') },
    ],
    // Distilled to four steps; it does not use a negative description (guidance 1).
    defaults: { steps: 4, cfg: 1, width: 1024, height: 1024 },
    noNegative: true, minSteps: 2, maxSteps: 10, maxSide: 2048, maxPixels: 1024 * 1024 * 2,
  },
  'vega-rt': {
    name: 'Segmind Vega (fast)', short: 'Vega', by: 'Segmind', license: 'Apache-2.0',
    licenseUrl: 'https://huggingface.co/segmind/Segmind-Vega',
    about: 'Lighter and faster, for computers without a strong graphics card: good photos and art in a few steps. Works with 8 GB of memory.',
    quality: 'good', rank: 1, edit: false, inpaint: true, ram: 6,
    files: [
      { role: 'model', name: 'segmind-vega.safetensors', bytes: 3293395670, sha256: '94762e983e5942056be73c5c1d4464b8ffa1ada500b4fef1267550e2447953ce',
        url: hf('segmind/Segmind-Vega', '7714c4363e5856ff974a4f4b068e8691f26d0b40', 'segmind-vega.safetensors') },
      // VegaRT: the few-step (LCM) add-on made for Vega by the same team, also Apache-2.0.
      { role: 'lora', name: 'vegart.safetensors', bytes: 239224692, sha256: '9b6e8cd833fa205eaeeed391ca623a6f2546e447470bd1c5dcce3fa8d2f26afb',
        url: hf('segmind/Segmind-VegaRT', '3162e917016cef536fa040ceeeeadd9e09d93e7a', 'pytorch_lora_weights.safetensors') },
    ],
    defaults: { steps: 6, cfg: 1.5, sampler: 'lcm', width: 1024, height: 1024, negative: 'blurry, low quality, deformed, watermark, text', loras: [{ name: 'vegart.safetensors', strength: 1 }] },
    minSteps: 3, maxSteps: 12, maxSide: 1536, maxPixels: 1024 * 1024 * 1.25,
  },
};

/** The model Automatic uses: the best one that is on this computer. */
export function pickImageModel(ready) {
  return Object.keys(IMAGE_MODELS).filter((id) => ready.includes(id)).sort((a, b) => (IMAGE_MODELS[b].rank || 0) - (IMAGE_MODELS[a].rank || 0))[0] || null;
}

export const modelBytes = (id) => IMAGE_MODELS[id]?.files.reduce((s, f) => s + f.bytes, 0) || 0;
