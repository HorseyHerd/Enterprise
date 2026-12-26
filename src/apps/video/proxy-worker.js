// Proxy worker: makes a small, easy-to-play copy of a big camera file (picture at most 1280 pixels on its long side,
// a key frame every half second so scrubbing lands fast, sound kept), away from the page so editing stays smooth.
// Everything stays on the device; the copy only ever stands in for the original in the editing preview.
let MB = null;
const mediabunny = async () => (MB ||= await import(new URL('../../../vendor/mediabunny.js', import.meta.url).href));
const running = new Map(); // id -> Conversion
const cancelled = new Set();
const post = (m) => self.postMessage(m);
const even = (v) => Math.max(2, Math.round(v / 2) * 2);
/** Sound formats every player in the app can play, so they are copied into the proxy as they are. */
const PLAYABLE_AUDIO = ['aac', 'opus', 'mp3', 'vorbis'];

/** A target that writes straight into a list of Blobs (the browser can keep big ones on disk), so memory stays flat
 * however long the file is. Writes that go back to change earlier bytes are kept aside and put in at the end. */
function blobTarget(M) {
  const parts = [], patches = []; let end = 0;
  const target = new M.StreamTarget(new WritableStream({
    write(ch) {
      const pos = ch.position ?? end, data = ch.data;
      if (pos > end) { parts.push(new Blob([new Uint8Array(pos - end)])); end = pos; }
      if (pos === end) { parts.push(new Blob([data])); end += data.byteLength; return; }
      const inside = Math.min(data.byteLength, end - pos); patches.push({ pos, data: data.slice(0, inside) });
      if (inside < data.byteLength) { parts.push(new Blob([data.slice(inside)])); end += data.byteLength - inside; }
    },
  }), { chunked: true });
  const blob = (type) => { let b = new Blob(parts, { type }); for (const p of patches) b = new Blob([b.slice(0, p.pos), p.data, b.slice(p.pos + p.data.byteLength)], { type }); return b; };
  return { target, blob };
}

async function make({ id, blob, long, codecs }) {
  const M = await mediabunny();
  const input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) return { ok: false, reason: 'This file has no picture, so it needs no proxy.' };
    if (!(await vt.canDecode())) return { ok: false, reason: `This computer cannot read this file’s picture format (${vt.codec || 'unknown'}), so no proxy can be made.` };
    const dw = vt.displayWidth, dh = vt.displayHeight, s = Math.min(1, long / Math.max(dw, dh));
    const W = even(dw * s), H = even(dh * s);
    // H.264 plays back on every computer's video chip; VP8 and VP9 are the fallbacks where it cannot be encoded
    const codec = await M.getFirstEncodableVideoCodec(codecs || ['avc', 'vp8', 'vp9'], { width: W, height: H });
    if (!codec) return { ok: false, reason: 'This computer cannot make video files, so proxies are not available here.' };
    const mp4 = codec !== 'vp8';
    const at = await input.getPrimaryAudioTrack();
    let audio = {};
    if (at && !PLAYABLE_AUDIO.includes(at.codec)) { // e.g. a camera's uncompressed sound: re-encoded so the preview can play it
      const ac = await M.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus'] : ['opus', 'vorbis'], { numberOfChannels: Math.min(2, at.numberOfChannels || 2), sampleRate: at.sampleRate || 48000 });
      audio = ac ? { codec: ac, bitrate: 192000, numberOfChannels: Math.min(2, at.numberOfChannels || 2) } : { discard: true };
    }
    const out = mp4 ? blobTarget(M) : { target: new M.BufferTarget() };
    // fragmented MP4 is written strictly front to back and still has an index for seeking
    const output = new M.Output({ format: mp4 ? new M.Mp4OutputFormat({ fastStart: 'fragmented' }) : new M.WebMOutputFormat(), target: out.target });
    const rate = Math.round(Math.min(6e6, Math.max(1.2e6, 4e6 * (W * H) / (1280 * 720))));
    const conv = await M.Conversion.init({
      input, output,
      video: { ...(dw >= dh ? { width: W } : { height: H }), codec, bitrate: rate, keyFrameInterval: 0.5, forceTranscode: true },
      audio,
    });
    if (cancelled.has(id)) return { ok: false, reason: 'cancelled' };
    if (!conv.isValid) return { ok: false, reason: 'This file cannot be turned into a proxy: ' + (conv.discardedTracks || []).map((d) => `${d.track?.type || 'track'} (${d.reason})`).join(', ') };
    running.set(id, conv);
    let last = 0;
    conv.onProgress = (p) => { const now = Date.now(); if (now - last > 250) { last = now; post({ type: 'progress', id, p }); } };
    await conv.execute();
    const type = mp4 ? 'video/mp4' : 'video/webm';
    const file = mp4 ? out.blob(type) : new Blob([out.target.buffer], { type });
    const sound = !!at && !conv.discardedTracks?.some((d) => d.track?.type === 'audio');
    return { ok: true, blob: file, w: W, h: H, codec, audio: sound, hadAudio: !!at, ext: mp4 ? '.mp4' : '.webm' };
  } catch (e) {
    if (String(e?.name).includes('Cancel') || /cancel/i.test(e?.message || '')) return { ok: false, reason: 'cancelled' };
    throw e;
  } finally { running.delete(id); cancelled.delete(id); input.dispose?.(); }
}

self.onmessage = async (ev) => {
  const m = ev.data || {};
  if (m.type === 'cancel') { cancelled.add(m.id); running.get(m.id)?.cancel?.(); return; }
  if (m.type !== 'make') return;
  try { post({ type: 'done', id: m.id, ...(await make(m)) }); }
  catch (e) { post({ type: 'done', id: m.id, ok: false, reason: 'The proxy could not be made: ' + (e?.message || e) }); }
};
