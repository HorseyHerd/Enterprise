// Sound sync worker: reads the sound of media files (only the part that is needed), brings it to mono 8 kHz and
// matches camera sound against recordings, away from the page so editing stays smooth. Everything stays on the
// device. How the matching works: sync-core.js.
import { RATE, Downsampler, concat, features, summed, syncPair, quickScore } from './sync-core.js';

let MB = null;
const mediabunny = async () => (MB ||= await import(new URL('../../../vendor/mediabunny.js', import.meta.url).href));
const store = new Map(); // key -> { audio, feat, sum }
const cancelled = new Set();
const post = (m, t) => self.postMessage(m, t || []);

/** Mono 8 kHz sound of a file from t0 to t1 seconds (t1 null: to the end), lined up sample for sample with the file's
 * own clock: gaps between pieces become silence, overlaps are dropped. */
async function decode(key, blob, t0 = 0, t1 = null, id) {
  const M = await mediabunny();
  const input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
  try {
    const tr = await input.getPrimaryAudioTrack();
    if (!tr) return { ok: true, hasAudio: false };
    if (!(await tr.canDecode())) return { ok: false, reason: 'codec' };
    let dur = null; try { dur = await tr.computeDuration(); } catch { try { dur = await input.computeDuration(); } catch { } }
    const end = Math.min(t1 ?? dur ?? 1e7, t0 + 4 * 3600), sr = tr.sampleRate, ds = new Downsampler(sr), parts = [];
    let cursor = Math.round(t0 * sr), lastPost = 0; const span = Math.max(1e-3, (t1 ?? dur ?? 1) - t0);
    const sink = new M.AudioSampleSink(tr);
    for await (const smp of sink.samples(t0, end)) {
      if (cancelled.has(key)) { smp.close(); return { ok: false, reason: 'cancelled' }; }
      const n = smp.numberOfFrames, ch = smp.numberOfChannels, mono = new Float32Array(n), tmp = new Float32Array(n);
      for (let c = 0; c < ch; c++) { smp.copyTo(tmp, { planeIndex: c, format: 'f32-planar' }); for (let i = 0; i < n; i++) mono[i] += tmp[i]; }
      if (ch > 1) for (let i = 0; i < n; i++) mono[i] /= ch;
      let ks = Math.round(smp.timestamp * sr); smp.close();
      if (Math.abs(ks - cursor) <= 2) ks = cursor; // container timestamps are rounded: keep pieces back to back
      let from = 0;
      if (ks < cursor) from = cursor - ks; // starts before what is needed, or overlaps it
      else if (ks > cursor) { const gap = Math.min(ks - cursor, sr * 600); parts.push(ds.push(new Float32Array(gap))); }
      if (from < n) { parts.push(ds.push(from ? mono.subarray(from) : mono)); cursor = ks + n; }
      const now = Date.now(); if (now - lastPost > 200) { lastPost = now; post({ type: 'progress', id, p: Math.min(1, (cursor / sr - t0) / span) }); }
      if (cursor / sr >= end) break;
    }
    let audio = concat(parts); const want = Math.round((end - t0) * RATE);
    if (audio.length > want) audio = audio.slice(0, want);
    put(key, audio);
    return { ok: true, hasAudio: true, seconds: audio.length / RATE, duration: dur, peak: peakOf(audio) };
  } finally { try { input.dispose?.(); } catch { } }
}
function peakOf(a) { let m = 0; for (let i = 0; i < a.length; i += 7) { const v = Math.abs(a[i]); if (v > m) m = v; } return m; }
const MAX_SAMPLES = 32e6; // about 66 minutes of sound kept for quick re-syncs; the oldest goes first
function put(key, audio) {
  store.delete(key); store.set(key, { audio, feat: features(audio), sum: null });
  let total = 0; for (const e of store.values()) total += e.audio.length;
  for (const [k, e] of store) { if (total <= MAX_SAMPLES || k === key) break; store.delete(k); total -= e.audio.length; }
}
const get = (key) => { const e = store.get(key); if (e) { store.delete(key); store.set(key, e); } return e; };
const sumOf = (e) => (e.sum ||= summed(e.feat));

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'decode') { cancelled.delete(m.key); post({ type: 'done', id: m.id, ...(await decode(m.key, m.blob, m.t0, m.t1, m.id)) }); }
    else if (m.type === 'add') { put(m.key, m.samples); post({ type: 'done', id: m.id, ok: true, hasAudio: true, seconds: m.samples.length / RATE, peak: peakOf(m.samples) }); }
    else if (m.type === 'quick') {
      const c = get(m.cam);
      post({ type: 'done', id: m.id, scores: m.recs.map((k) => { const r = get(k); return { key: k, ...(c && r ? quickScore(sumOf(c), sumOf(r)) : { score: 0, prominence: 0 }) }; }) });
    } else if (m.type === 'pair') {
      const c = get(m.cam), r = get(m.rec);
      if (!c || !r) { post({ type: 'done', id: m.id, missing: [!c && m.cam, !r && m.rec].filter(Boolean) }); return; } // let go to make room: read again
      const res = syncPair(c.audio, c.feat, r.audio, r.feat); if (res) delete res.wins;
      post({ type: 'done', id: m.id, result: res });
    } else if (m.type === 'has') post({ type: 'done', id: m.id, has: store.has(m.key) });
    else if (m.type === 'drop') { for (const k of m.keys || [...store.keys()]) store.delete(k); post({ type: 'done', id: m.id }); }
    else if (m.type === 'cancel') cancelled.add(m.key);
  } catch (err) { post({ type: 'done', id: m.id, ok: false, error: String(err?.message || err) }); }
};
