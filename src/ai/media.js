// AI media: image generation/inpainting, speech-to-text, text-to-speech.
import { ai } from './ai.js';
import { platform } from '../core/platform.js';
import { blobToBase64, dataURLToBlob } from '../core/dom.js';
import { errorFrom } from './adapters/sse.js';

const b64ToBlob = (b64, type = 'image/png') => dataURLToBlob(`data:${type};base64,${b64}`);

/**
 * generateImage({prompt, engine, size:'1024x1024', image?: Blob, mask?: Blob (transparent = area to change), n})
 * Returns Blob[]
 * On-device extras (Enterprise Image AI): negative, seed, steps, strength (how much a picture may change, 0-1),
 * mode ('edit' redraws the whole picture as asked; Enterprise keeps what is outside the mask), onProgress({fraction, label, preview}).
 */
export async function generateImage({ prompt, engine, size = '1024x1024', image, mask, n = 1, signal, negative, seed, steps, quality, strength, mode, onProgress }) {
  const eng = ai.resolve('image', engine);
  if (!eng) throw new Error('No image generator is set up. In the Enterprise desktop app, pictures are made on the computer; otherwise add an OpenAI, Gemini or Stability key, or connect a local Stable Diffusion WebUI in Settings → AI models & keys.');
  const c = ai.config(eng.provider);
  const [w, hgt] = size.split('x').map(Number);
  switch (eng.provider) {
    case 'localimage': {
      const { generateLocal } = await import('./localimage.js');
      return generateLocal({ model: eng.model, prompt, negative, width: w, height: hgt, image, mask: mask ? await invertMaskForStability(mask) : null, strength, mode, count: n, seed, steps, quality, signal, onProgress });
    }
    case 'openai': {
      if (image) {
        const fd = new FormData(); fd.append('model', 'gpt-image-1'); fd.append('prompt', prompt); fd.append('image', image, 'image.png'); if (mask) fd.append('mask', mask, 'mask.png'); fd.append('size', pickOpenAISize(w, hgt));
        const r = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { authorization: 'Bearer ' + c.key }, body: fd, signal });
        if (!r.ok) throw await errorFrom(r, 'OpenAI Images');
        return Promise.all((await r.json()).data.map((d) => b64ToBlob(d.b64_json)));
      }
      const r = await fetch('https://api.openai.com/v1/images/generations', { method: 'POST', headers: { authorization: 'Bearer ' + c.key, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-image-1', prompt, n, size: pickOpenAISize(w, hgt) }), signal });
      if (!r.ok) throw await errorFrom(r, 'OpenAI Images');
      return Promise.all((await r.json()).data.map((d) => b64ToBlob(d.b64_json)));
    }
    case 'gemini': {
      const parts = [{ text: prompt + (image ? '' : `\nAspect ratio about ${w}:${hgt}.`) }];
      if (image) parts.push({ inline_data: { mime_type: image.type || 'image/png', data: await blobToBase64(image) } });
      if (mask) parts.push({ text: 'Only change the regions that are transparent in this mask:' }, { inline_data: { mime_type: 'image/png', data: await blobToBase64(mask) } });
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${eng.model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': c.key }, body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['IMAGE', 'TEXT'] } }), signal });
      if (!r.ok) throw await errorFrom(r, 'Gemini');
      const j = await r.json(); const out = [];
      for (const p of j.candidates?.[0]?.content?.parts || []) { const d = p.inline_data || p.inlineData; if (d?.data) out.push(await b64ToBlob(d.data, d.mime_type || d.mimeType || 'image/png')); }
      if (!out.length) throw new Error('Gemini did not return an image. Try rephrasing the prompt.');
      return out;
    }
    case 'stability': {
      const fd = new FormData(); fd.append('prompt', prompt); fd.append('output_format', 'png');
      let url = 'https://api.stability.ai/v2beta/stable-image/generate/core';
      if (image) { url = 'https://api.stability.ai/v2beta/stable-image/edit/inpaint'; fd.append('image', image, 'image.png'); if (mask) fd.append('mask', await invertMaskForStability(mask), 'mask.png'); }
      else fd.append('aspect_ratio', aspect(w, hgt));
      const r = await fetch(url, { method: 'POST', headers: { authorization: 'Bearer ' + c.key, accept: 'image/*' }, body: fd, signal });
      if (!r.ok) throw await errorFrom(r, 'Stability AI');
      return [await r.blob()];
    }
    case 'a1111': {
      const base = (c.baseUrl || 'http://127.0.0.1:7860').replace(/\/$/, '');
      const body = { prompt, steps: 28, width: Math.min(1024, w), height: Math.min(1024, hgt), cfg_scale: 6.5, sampler_name: 'DPM++ 2M' };
      let endpoint = '/sdapi/v1/txt2img';
      if (image) { endpoint = '/sdapi/v1/img2img'; body.init_images = [await blobToBase64(image)]; body.denoising_strength = 0.75; if (mask) { body.mask = await blobToBase64(await invertMaskForStability(mask)); body.inpainting_fill = 1; body.inpaint_full_res = true; } }
      const r = await platform.fetch(base + endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
      if (!r.ok) throw await errorFrom(r, 'Stable Diffusion WebUI');
      const j = await r.json();
      return Promise.all((j.images || []).slice(0, n).map((b) => b64ToBlob(b)));
    }
  }
  throw new Error('That provider cannot generate images.');
}
function pickOpenAISize(w, h) { const r = w / h; return r > 1.2 ? '1536x1024' : r < 0.83 ? '1024x1536' : '1024x1024'; }
function aspect(w, h) { const opts = { '1:1': 1, '16:9': 16 / 9, '9:16': 9 / 16, '3:2': 1.5, '2:3': 2 / 3, '4:5': 0.8, '5:4': 1.25, '21:9': 21 / 9 }; const r = w / h; return Object.entries(opts).sort((a, b) => Math.abs(a[1] - r) - Math.abs(b[1] - r))[0][0]; }
/** Enterprise masks: transparent = change. Stability/A1111 expect white = change. */
async function invertMaskForStability(mask) {
  const bmp = await createImageBitmap(mask); const c = new OffscreenCanvas(bmp.width, bmp.height); const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) { const v = d.data[i + 3] < 128 ? 255 : 0; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0); return c.convertToBlob({ type: 'image/png' });
}

/**
 * transcribe({audio: Blob, engine, language}) -> {text, segments:[{start, end, text}]}
 * Engines: OpenAI Whisper, Groq Whisper, or on-device Whisper (comes with Enterprise).
 */
export async function transcribe({ audio, engine, language, onProgress, signal }) {
  let eng = ai.resolve('stt', engine);
  if (engine === 'local-whisper' || !eng) {
    const { transcribeLocal } = await import('./ml.js');
    return transcribeLocal(audio, { language, onProgress });
  }
  const c = ai.config(eng.provider);
  const base = eng.provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1';
  const fd = new FormData();
  fd.append('file', audio, 'audio.' + (audio.type.includes('wav') ? 'wav' : audio.type.includes('mp4') ? 'm4a' : 'webm'));
  fd.append('model', eng.model); fd.append('response_format', 'verbose_json'); fd.append('timestamp_granularities[]', 'segment');
  if (language) fd.append('language', language);
  const r = await fetch(base + '/audio/transcriptions', { method: 'POST', headers: { authorization: 'Bearer ' + c.key }, body: fd, signal });
  if (!r.ok) throw await errorFrom(r, eng.providerName);
  const j = await r.json();
  return { text: j.text, segments: (j.segments || []).map((s) => ({ start: s.start, end: s.end, text: s.text.trim() })) };
}

/** speak(text, {engine:'system'|'openai', voice}) -> Blob|undefined (system voices play immediately). */
export async function speak(text, { engine = 'system', voice = 'alloy', signal } = {}) {
  if (engine === 'openai' && ai.ready('openai')) {
    const r = await fetch('https://api.openai.com/v1/audio/speech', { method: 'POST', headers: { authorization: 'Bearer ' + ai.config('openai').key, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3' }), signal });
    if (!r.ok) throw await errorFrom(r, 'OpenAI voice');
    return r.blob();
  }
  await platform.speak(text, { voice: engine === 'system' ? undefined : voice });
}

/** Record system speech synthesis is not capturable; for voiceovers we need a Blob, so offer OpenAI or recording. */
export const canMakeVoiceFile = () => ai.ready('openai');
