// Sound for Enterprise Video: the rules for what is heard and how loud (shared by playback and export), the
// export mixer, speed changes that keep the pitch, loudness measurement and WAV files.
//
// Playback runs through the Web Audio graph in engine.js (clip gain → track volume → track pan → master
// volume → limiter). Export mixes the same way here, in plain JavaScript, a few seconds at a time, so long
// projects never need the whole soundtrack in memory and the result does not depend on the computer.
import { evalProp, duckAt, waveform } from './sequence.js';

/* ---------- What is heard, and how loud ---------- */
export const dbToGain = (db) => (db <= -60 ? 0 : Math.pow(10, db / 20));
export const gainToDb = (g) => (g > 0 ? 20 * Math.log10(g) : -Infinity);
export const anySolo = (seq) => seq.tracks.some((t) => t.solo);
/** A track is heard unless it is muted, hidden (video tracks), or another track is soloed. */
export function trackAudible(seq, tr) {
  if (!tr) return true; if (tr.muted || (tr.kind === 'video' && tr.hidden)) return false;
  return !anySolo(seq) || !!tr.solo;
}
export const clipAudible = (seq, c) => !c.muted && (c.type === 'video' || c.type === 'audio') && trackAudible(seq, seq.tracks.find((t) => t.id === c.track));
export const trackVolume = (tr) => (tr?.volume ?? 1);
export const trackPan = (tr) => Math.max(-1, Math.min(1, tr?.pan || 0));
export const masterOf = (seq) => ({ volume: 1, limiter: true, ...(seq.master || {}) });

/** Volume of clip c at timeline time t, before its track: clip volume (keyframes too), fades and voiceover ducking. */
export function clipGainAt(seq, c, t) {
  const local = t - c.start;
  let v = evalProp(c, 'volume', local, c.volume ?? 1);
  if (c.fadeIn && local < c.fadeIn) v *= Math.max(0, local / c.fadeIn);
  if (c.fadeOut && c.dur - local < c.fadeOut) v *= Math.max(0, (c.dur - local) / c.fadeOut);
  if (c.type === 'video' || c.fromVideo) v *= duckAt(seq, t); // a video's sound, also once detached
  return Math.max(0, v);
}
/** Equal-power stereo pan, exactly like the Web Audio StereoPannerNode (stereo in, stereo out). */
export function panGains(p) {
  const x = p <= 0 ? p + 1 : p; const gl = Math.cos((x * Math.PI) / 2), gr = Math.sin((x * Math.PI) / 2);
  return p <= 0 ? { ll: 1, rl: gl, lr: 0, rr: gr } : { ll: gl, rl: 0, lr: gr, rr: 1 }; // outL = ll*L + rl*R, outR = lr*L + rr*R
}

/** Below this much speed change (0.25%, about 4 cents), sound plays faster or slower as tape would, without
 * time-stretching: inaudible, and exact. Sound sync uses tiny speeds like 1.00002 to undo clock drift. */
export const VARISPEED = 0.0025;

/* ---------- Reading a clip's sound in order ---------- */
let MB = null; export const mediabunny = async () => (MB ||= await import('mediabunny'));
const toStereo = (chs) => {
  if (chs.length >= 6) { const [L, R, C, , Ls, Rs] = chs; const n = L.length, l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { l[i] = L[i] + 0.707 * (C[i] + Ls[i]); r[i] = R[i] + 0.707 * (C[i] + Rs[i]); } return [l, r]; }
  return chs.length >= 2 ? [chs[0], chs[1]] : [chs[0], chs[0]];
};

/**
 * The sound of one clip, read forward a window at a time. Decoded with the computer's codecs through Mediabunny
 * (only the part that is needed is read), or from a full decode when Mediabunny cannot read the file.
 * Speed changes keep the pitch: those clips are stretched once, as a whole.
 */
export class ClipAudio {
  static async open(project, c) {
    const a = new ClipAudio(); a.c = c; a.speed = c.speed || 1; a.chunks = []; a.done = false;
    try {
      const M = await mediabunny(); const blob = await project.assets.blob(c.assetId); if (!blob) return null;
      a.input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
      const tr = await a.input.getPrimaryAudioTrack(); if (!tr) return null; // a video without sound
      if (!(await tr.canDecode())) throw new Error('no decoder');
      a.rate = tr.sampleRate; a.sink = new M.AudioBufferSink(tr);
    } catch {
      const wf = await waveform(project, c.assetId).catch(() => null); if (!wf?.buffer) return null;
      const b = wf.buffer; a.rate = b.sampleRate; a.full = toStereo([...Array(b.numberOfChannels)].map((_, i) => b.getChannelData(i)));
    }
    if (Math.abs(a.speed - 1) >= VARISPEED) await a.stretchAll(); // a tiny speed change (clock drift) plays as varispeed
    return a;
  }
  /** Source time (seconds in the file) heard at clip-local time `local`. */
  srcTime(local) { return (this.c.in || 0) + local * this.speed; }
  async pull(t0, t1) { // decoded chunks covering source times [t0, t1)
    if (!this.it) this.it = this.sink.buffers(Math.max(0, t0 - 0.05));
    this.chunks = this.chunks.filter((k) => k.start + k.len / this.rate > t0 - 0.05);
    while (!this.done && (!this.chunks.length || this.chunks.at(-1).start + this.chunks.at(-1).len / this.rate < t1)) {
      const r = await this.it.next(); if (r.done) { this.done = true; break; }
      const { buffer, timestamp } = r.value; const chs = toStereo([...Array(buffer.numberOfChannels)].map((_, i) => buffer.getChannelData(i)));
      // place chunks back to back (container timestamps are rounded; a one-sample gap would click)
      let ks = Math.round(timestamp * this.rate); if (this.nextKs != null && Math.abs(ks - this.nextKs) <= 2) ks = this.nextKs; this.nextKs = ks + buffer.length;
      this.chunks.push({ start: ks / this.rate, ks, len: buffer.length, data: chs });
    }
  }
  /** Stereo samples at the source rate for source times [t0, t1): { data: [L, R], start }. */
  async window(t0, t1) {
    t0 = Math.max(0, t0);
    const n = Math.max(1, Math.ceil((t1 - t0) * this.rate) + 2); const out = [new Float32Array(n), new Float32Array(n)];
    if (this.full) { const i0 = Math.round(t0 * this.rate); for (let ch = 0; ch < 2; ch++) { const src = this.full[ch]; const end = Math.min(src.length, i0 + n); if (end > i0) out[ch].set(src.subarray(i0, end)); } return { data: out, start: i0 / this.rate }; }
    await this.pull(t0, t1);
    const base = Math.round(t0 * this.rate);
    for (const k of this.chunks) {
      const ks = k.ks; const from = Math.max(base, ks), to = Math.min(base + n, ks + k.len); if (to <= from) continue;
      for (let ch = 0; ch < 2; ch++) out[ch].set(k.data[ch].subarray(from - ks, to - ks), from - base);
    }
    return { data: out, start: base / this.rate };
  }
  /** Read the clip's whole source range and stretch it to the clip's length, keeping the pitch. */
  async stretchAll() {
    const t0 = this.c.in || 0, len = this.c.dur * this.speed;
    if (len > 900) return; // over 15 minutes of source: too long to hold in memory, so it plays faster or slower with the pitch
    const w = await this.window(t0, t0 + len);
    this.full = stretch(w.data, this.rate, this.speed); this.stretched = true; this.sink = null; this.it = null;
  }
  /** Stereo samples for clip-local times [l0, l1) at the source rate (after any stretch). */
  async local(l0, l1) {
    if (this.stretched) { const n = Math.ceil((l1 - l0) * this.rate) + 2, i0 = Math.round(l0 * this.rate); const out = [new Float32Array(n), new Float32Array(n)]; for (let ch = 0; ch < 2; ch++) { const s = this.full[ch]; const end = Math.min(s.length, i0 + n); if (end > i0) out[ch].set(s.subarray(i0, end)); } return { data: out, start: i0 / this.rate, scale: 1, base: 0 }; }
    const w = await this.window(this.srcTime(l0) - 2 / this.rate, this.srcTime(l1) + 2 / this.rate);
    return { data: w.data, start: w.start, scale: this.speed, base: this.c.in || 0 };
  }
  close() { this.it?.return?.(); this.input?.dispose?.(); this.chunks = []; this.full = null; }
}

/* ---------- Speed changes that keep the pitch (WSOLA) ---------- */
/** Stretch stereo audio to 1/rate of its length without changing the pitch. */
export function stretch(chs, sr, rate) {
  const n = chs[0].length; if (Math.abs(rate - 1) < 1e-3 || n < 4096) return chs.map((c) => c.slice());
  const N = Math.round(sr * 0.04) & ~1, Hs = N / 2, tol = Math.round(sr * 0.012), outLen = Math.floor(n / rate);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const mono = new Float32Array(n); for (let i = 0; i < n; i++) mono[i] = 0.5 * (chs[0][i] + chs[1][i]);
  const out = [new Float32Array(outLen + N), new Float32Array(outLen + N)], norm = new Float32Array(outLen + N);
  let prev = 0; // input position of the last frame used
  for (let k = 0, op = 0; op < outLen; k++, op += Hs) {
    const nominal = Math.round(k * Hs * rate); let best = Math.min(Math.max(0, nominal), n - N);
    if (k > 0) {
      // find the offset whose start looks most like the natural continuation of the previous frame
      const nat = prev + Hs; let bestScore = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = nominal + d; if (p < 0 || p + N > n || nat + Hs > n) continue;
        let s = 0; for (let i = 0; i < Hs; i += 4) s += mono[nat + i] * mono[p + i];
        if (s > bestScore) { bestScore = s; best = p; }
      }
    }
    prev = best;
    for (let i = 0; i < N && op + i < out[0].length; i++) { const w = win[i]; out[0][op + i] += chs[0][best + i] * w; out[1][op + i] += chs[1][best + i] * w; norm[op + i] += w; }
  }
  for (let i = 0; i < outLen; i++) { const w = norm[i] > 1e-3 ? norm[i] : 1; out[0][i] /= w; out[1][i] /= w; }
  return [out[0].subarray(0, outLen), out[1].subarray(0, outLen)];
}

/* ---------- Master limiter (the same look-ahead limiter as playback and Enterprise Music) ---------- */
export class Limiter {
  constructor(sr, { ceiling = 0.89, lookahead = 0.005, release = 0.08 } = {}) {
    const L = (this.L = Math.max(16, Math.round(sr * lookahead))); this.ceil = ceiling; this.rel = Math.exp(-1 / (sr * release));
    this.dl = new Float32Array(L); this.dr = new Float32Array(L); this.dpos = 0;
    this.mins = new Float64Array(L); this.minIdx = new Int32Array(L); this.qHead = 0; this.qLen = 0; this.n = 0;
    this.box = new Float64Array(L).fill(1); this.bpos = 0; this.bsum = L; this.s = 1;
  }
  /** Limit in place. The output lags the input by `delay` samples. */
  process(l, r) {
    const L = this.L, ceil = this.ceil, rel = this.rel;
    for (let i = 0; i < l.length; i++) {
      const a = l[i], b = r[i]; const p = Math.max(Math.abs(a), Math.abs(b)); const need = p > ceil ? ceil / p : 1;
      const n = this.n++;
      while (this.qLen && this.mins[(this.qHead + this.qLen - 1) % L] >= need) this.qLen--;
      const tail = (this.qHead + this.qLen) % L; this.mins[tail] = need; this.minIdx[tail] = n; this.qLen++;
      while (this.minIdx[this.qHead] <= n - L) { this.qHead = (this.qHead + 1) % L; this.qLen--; }
      const hm = this.mins[this.qHead]; this.s = hm < this.s ? hm : hm + (this.s - hm) * rel;
      this.bsum += this.s - this.box[this.bpos]; this.box[this.bpos] = this.s; this.bpos = (this.bpos + 1) % L;
      const g = Math.min(1, this.bsum / L);
      const j = this.dpos; const yl = this.dl[j], yr = this.dr[j]; this.dl[j] = a; this.dr[j] = b; this.dpos = (j + 1) % (L - 1);
      l[i] = yl * g; r[i] = yr * g;
    }
  }
  get delay() { return this.L - 1; }
}

/* ---------- The export mixer ---------- */
/**
 * Mixes the timeline's sound from `from` to `to` (seconds) at `sampleRate`, `seconds` at a time:
 * for await (const [L, R] of mixer.chunks()) ... Each chunk is a pair of Float32Arrays.
 */
export class Mixer {
  constructor(project, seq, { from = 0, to, sampleRate = 48000, seconds = 1 } = {}) {
    Object.assign(this, { project, seq, from, to, sr: sampleRate, seconds });
    this.total = Math.max(0, Math.round((to - from) * sampleRate));
    this.clips = seq.clips.filter((c) => clipAudible(seq, c) && c.assetId && c.start < to && c.start + c.dur > from).sort((a, b) => a.start - b.start);
    this.readers = new Map(); const m = masterOf(seq); this.master = m.volume ?? 1;
    this.limiter = m.limiter !== false ? new Limiter(sampleRate) : null; this.skip = this.limiter ? this.limiter.delay : 0;
  }
  get hasSound() { return this.clips.length > 0; }
  async reader(c) {
    if (!this.readers.has(c.id)) this.readers.set(c.id, ClipAudio.open(this.project, c).catch(() => null));
    return this.readers.get(c.id);
  }
  /** Mix output samples [i0, i1) (relative to `from`) without the limiter. */
  async mixRange(i0, i1) {
    const n = i1 - i0, L = new Float32Array(n), R = new Float32Array(n); const sr = this.sr, seq = this.seq;
    const t0 = this.from + i0 / sr, t1 = this.from + i1 / sr;
    for (const c of this.clips) {
      const a = Math.max(t0, c.start), b = Math.min(t1, c.start + c.dur); if (b <= a) { if (c.start + c.dur <= t0) this.release(c); continue; }
      const rd = await this.reader(c); if (!rd) continue;
      const w = await rd.local(a - c.start, b - c.start); const rate = rd.rate; const [sl, sR] = w.data;
      const tr = seq.tracks.find((t) => t.id === c.track); const vol = trackVolume(tr) * this.master; const pg = panGains(trackPan(tr));
      // the clip's volume curve at 1 ms steps, interpolated per sample
      const ms = Math.max(2, Math.ceil((b - a) * 1000) + 2); const curve = new Float32Array(ms);
      for (let k = 0; k < ms; k++) curve[k] = clipGainAt(seq, c, Math.min(b, a + k / 1000)) * vol;
      const s0 = Math.ceil((a - this.from) * sr - 1e-6), s1 = Math.min(i1, Math.ceil((b - this.from) * sr - 1e-6));
      for (let s = Math.max(i0, s0); s < s1; s++) {
        const t = this.from + s / sr; const local = t - c.start;
        const st = w.base + local * w.scale; const x = (st - w.start) * rate; const i = Math.floor(x), f = x - i;
        if (i < 0 || i + 1 >= sl.length) continue;
        const l = sl[i] + (sl[i + 1] - sl[i]) * f, r = sR[i] + (sR[i + 1] - sR[i]) * f;
        const kx = (t - a) * 1000; const k = Math.floor(kx), kf = kx - k; const g = curve[k] + ((curve[k + 1] ?? curve[k]) - curve[k]) * kf;
        L[s - i0] += (pg.ll * l + pg.rl * r) * g; R[s - i0] += (pg.lr * l + pg.rr * r) * g;
      }
    }
    return [L, R];
  }
  release(c) { const p = this.readers.get(c.id); if (p) { p.then((r) => r?.close()); this.readers.delete(c.id); } }
  /** The mix in chunks of `seconds`, limited, with the limiter's delay taken out so sound and picture line up. */
  async *chunks() {
    const step = Math.max(1, Math.round(this.seconds * this.sr));
    const need = this.total + this.skip; // the limiter's delay is dropped at the start and flushed with silence at the end
    let pos = 0, skip = this.skip;
    while (pos < need) {
      const end = Math.min(need, pos + step); let L, R;
      if (pos < this.total) { [L, R] = await this.mixRange(pos, Math.min(end, this.total)); if (end > this.total) { L = cat(L, end - pos); R = cat(R, end - pos); } }
      else { L = new Float32Array(end - pos); R = new Float32Array(end - pos); }
      pos = end;
      if (this.limiter) this.limiter.process(L, R);
      if (skip) { const k = Math.min(skip, L.length); L = L.subarray(k); R = R.subarray(k); skip -= k; }
      if (L.length) yield [L, R];
    }
    for (const id of [...this.readers.keys()]) this.release({ id });
  }
}
function cat(a, n) { if (a.length >= n) return a; const o = new Float32Array(n); o.set(a); return o; }

/* ---------- Loudness (ITU-R BS.1770 / EBU R128) ---------- */
function biquad(b0, b1, b2, a1, a2) { let x1 = 0, x2 = 0, y1 = 0, y2 = 0; return (x) => { const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }; }
function kWeighting(sr) {
  // pre-filter (high shelf) and RLB high-pass, recomputed for this sample rate
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr); const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K; const s1 = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan((Math.PI * f0) / sr); a0 = 1 + K / Q + K * K;
  const s2 = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  return () => { const f1 = biquad(...s1), f2 = biquad(...s2); return (x) => f2(f1(x)); };
}
/** Measures integrated loudness (LUFS) and sample peak of stereo audio fed in pieces. */
export class LoudnessMeter {
  constructor(sr) { const mk = kWeighting(sr); this.fl = mk(); this.fr = mk(); this.hop = Math.round(sr * 0.1); this.acc = 0; this.cnt = 0; this.subs = []; this.peak = 0; }
  push(L, R) {
    // mean square per 100 ms; 400 ms blocks with 75% overlap are formed from these at the end
    for (let i = 0; i < L.length; i++) {
      const l = this.fl(L[i]), r = this.fr(R[i]); this.acc += l * l + r * r; this.peak = Math.max(this.peak, Math.abs(L[i]), Math.abs(R[i]));
      if (++this.cnt === this.hop) { this.subs.push(this.acc); this.acc = 0; this.cnt = 0; }
    }
  }
  result() {
    const blocks = []; for (let j = 0; j + 4 <= this.subs.length; j++) { const ms = (this.subs[j] + this.subs[j + 1] + this.subs[j + 2] + this.subs[j + 3]) / (4 * this.hop); if (ms > 0) blocks.push(ms); }
    const lufs = (ms) => -0.691 + 10 * Math.log10(ms); const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    let gated = blocks.filter((ms) => lufs(ms) > -70); if (!gated.length) return { lufs: null, peakDb: gainToDb(this.peak) };
    const rel = lufs(mean(gated)) - 10; gated = gated.filter((ms) => lufs(ms) > rel);
    return { lufs: gated.length ? lufs(mean(gated)) : null, peakDb: gainToDb(this.peak) };
  }
}
export function loudness(chs, sr) { const m = new LoudnessMeter(sr); m.push(chs[0], chs[1]); return m.result(); }
/** Loudness of a clip's sound as it plays, before its volume, fades and track (read 10 seconds at a time). */
export async function clipLoudness(project, c) {
  const rd = await ClipAudio.open(project, c); if (!rd) return null;
  try {
    const m = new LoudnessMeter(rd.rate);
    for (let l = 0; l < c.dur; l += 10) {
      const e = Math.min(c.dur, l + 10); const w = await rd.local(l, e); const n = Math.max(0, Math.round((e - l) * rd.rate));
      // local() pads a little at both ends; measure only the samples that belong to [l, e)
      const off = Math.max(0, Math.round(((rd.stretched ? l : rd.srcTime(l)) - w.start) * rd.rate)); m.push(w.data[0].subarray(off, off + n), w.data[1].subarray(off, off + n));
    }
    return m.result();
  } finally { rd.close(); }
}

/* ---------- WAV ---------- */
/** 16-bit PCM WAV from stereo chunks. */
export function wavBlob(chunks, sr) {
  const n = chunks.reduce((a, [l]) => a + l.length, 0); const dv = new DataView(new ArrayBuffer(44 + n * 4)); const w = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 4, true);
  let o = 44; for (const [l, r] of chunks) for (let i = 0; i < l.length; i++) { for (const v0 of [l[i], r[i]]) { const v = Math.max(-1, Math.min(1, v0)); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; } }
  return new Blob([dv.buffer], { type: 'audio/wav' });
}
