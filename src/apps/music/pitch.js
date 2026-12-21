// Pitch tracking (YIN), pitch correction curves and pitch shifting (pitch-synchronous overlap-add, which keeps
// the voice's character), plus key and tempo finding. No DOM here, so all of it runs in a worker.
import { freqMidi, nearestInScale, inScale, pc } from './theory.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function toMono(channels) {
  if (channels.length === 1) return channels[0];
  const n = channels[0].length, out = new Float32Array(n);
  for (const ch of channels) for (let i = 0; i < n; i++) out[i] += ch[i] / channels.length;
  return out;
}
function biquadLP(x, sr, fc, q) {
  const w = (2 * Math.PI * fc) / sr, cw = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = (1 - cw) / 2 / a0, b1 = (1 - cw) / a0, a1 = (-2 * cw) / a0, a2 = (1 - al) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { const v = x[i]; const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y; }
  return out;
}
/** Low-pass (4th order) and keep every D-th sample. */
export function decimate(x, sr, target = 11025) {
  const D = Math.max(1, Math.round(sr / target)); if (D === 1) return { y: x, sr, D };
  const fc = (sr / D) * 0.42; const f = biquadLP(biquadLP(x, sr, fc, 0.5412), sr, fc, 1.3066);
  const y = new Float32Array(Math.floor(x.length / D)); for (let i = 0; i < y.length; i++) y[i] = f[i * D];
  return { y, sr: sr / D, D };
}

/**
 * YIN pitch tracking. Returns frames every `hop` seconds (first frame centered at t0):
 * f0 (Hz), conf (0–1), rms and voiced (1 = a sung or spoken pitch).
 */
export function trackPitch(x, sr, { fmin = 65, fmax = 1100, hopSec = 0.005, threshold = 0.15, onProgress } = {}) {
  const { y, sr: sd, D } = decimate(x, sr);
  const W = Math.round(sd * 0.03), tauMin = Math.max(2, Math.floor(sd / fmax)), tauMax = Math.ceil(sd / fmin), hop = Math.max(1, Math.round(sd * hopSec));
  const nF = Math.max(0, Math.floor((y.length - W - tauMax - 1) / hop) + 1);
  const f0 = new Float32Array(nF), conf = new Float32Array(nF), rms = new Float32Array(nF), d = new Float64Array(tauMax + 2);
  for (let k = 0; k < nF; k++) {
    const s = k * hop; let e = 0; for (let j = 0; j < W; j++) e += y[s + j] * y[s + j]; rms[k] = Math.sqrt(e / W);
    if (e < 1e-9) { f0[k] = 0; conf[k] = 0; continue; }
    for (let tau = 1; tau <= tauMax; tau++) { let sum = 0; for (let j = 0; j < W; j++) { const v = y[s + j] - y[s + j + tau]; sum += v * v; } d[tau] = sum; }
    let run = 0; for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; d[tau] = run > 0 ? (d[tau] * tau) / run : 1; }
    let T = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) if (d[tau] < threshold) { while (tau + 1 <= tauMax && d[tau + 1] < d[tau]) tau++; T = tau; break; }
    if (T < 0) { T = tauMin; for (let tau = tauMin + 1; tau <= tauMax; tau++) if (d[tau] < d[T]) T = tau; }
    let Tf = T; if (T > 1 && T < tauMax) { const a = d[T - 1], b = d[T], c = d[T + 1], den = a + c - 2 * b; if (den > 0) Tf = T + (0.5 * (a - c)) / den; }
    f0[k] = sd / Tf; conf[k] = clamp(1 - d[T], 0, 1);
    if (onProgress && k % 400 === 0) onProgress(k / nF);
  }
  // Voicing: clear pitch and enough level.
  let maxR = 0; for (const r of rms) if (r > maxR) maxR = r;
  const gate = Math.max(0.0006, maxR * 0.03); const voiced = new Uint8Array(nF);
  for (let k = 0; k < nF; k++) voiced[k] = conf[k] > 0.55 && rms[k] > gate && f0[k] >= fmin && f0[k] <= fmax ? 1 : 0;
  // Fix octave slips against the local median, then remove one-frame spikes.
  const lg = Float32Array.from(f0, (v) => (v > 0 ? Math.log2(v) : 0));
  for (let k = 0; k < nF; k++) {
    if (!voiced[k]) continue; const w = []; for (let j = Math.max(0, k - 12); j <= Math.min(nF - 1, k + 12); j++) if (voiced[j]) w.push(lg[j]);
    w.sort((a, b) => a - b); const med = w[w.length >> 1]; const off = Math.round(med - lg[k]); if (off && Math.abs(med - lg[k]) > 0.7) { lg[k] += off; f0[k] *= 2 ** off; }
  }
  for (let k = 1; k < nF - 1; k++) if (voiced[k - 1] && voiced[k] && voiced[k + 1]) { const a = lg[k - 1], b = lg[k], c = lg[k + 1]; const m = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c)); if (Math.abs(b - m) > 0.05) f0[k] = 2 ** m; }
  // Drop voiced blips shorter than 25 ms; fill unvoiced gaps shorter than 20 ms inside a note.
  const runs = (val, fn) => { let k = 0; while (k < nF) { if (voiced[k] !== val) { k++; continue; } let e = k; while (e < nF && voiced[e] === val) e++; fn(k, e); k = e; } };
  const minOn = Math.ceil(0.025 / hopSec), maxGap = Math.floor(0.02 / hopSec);
  runs(1, (a, b) => { if (b - a < minOn) for (let k = a; k < b; k++) voiced[k] = 0; });
  runs(0, (a, b) => { if (a > 0 && b < nF && b - a <= maxGap) for (let k = a; k < b; k++) { voiced[k] = 1; const t = (k - a + 1) / (b - a + 1); f0[k] = 2 ** (Math.log2(f0[a - 1]) * (1 - t) + Math.log2(f0[b]) * t); } });
  onProgress?.(1);
  return { hop: (hop * D) / sr, t0: ((W / 2) * D) / sr, f0, conf, rms, voiced, sr };
}

/**
 * Pitch correction in semitones per frame. key: { tonic, scale }; amount 0–1; speed: seconds to reach
 * the target note (0 = instant, robotic); shift: semitones added everywhere.
 */
export function tuneCurve(track, { key, amount = 1, speed = 0.05, shift = 0, humanize = 0 } = {}) {
  const n = track.f0.length, corr = new Float32Array(n), target = new Float32Array(n);
  const a = speed > 0 ? 1 - Math.exp(-track.hop / speed) : 1; let held = null, cs = 0, wasVoiced = false;
  for (let k = 0; k < n; k++) {
    if (!track.voiced[k]) { wasVoiced = false; held = null; corr[k] = 0; target[k] = 0; continue; }
    const m = freqMidi(track.f0[k]);
    if (held == null || !inScale(held, key) || Math.abs(m - held) > 0.62) held = nearestInScale(m, key);
    target[k] = held; const want = (held - m) * amount * (1 - humanize * Math.min(1, Math.abs(held - m)));
    cs = wasVoiced ? cs + (want - cs) * a : want; wasVoiced = true; corr[k] = cs + shift;
  }
  return { corr, target };
}

/** Pitch-synchronous overlap-add. corr: semitones per pitch frame (from tuneCurve). Keeps the length. */
export function psola(channels, sr, track, corr) {
  const N = channels[0].length, mono = toMono(channels), nF = track.f0.length;
  const look = biquadLP(mono, sr, 900, 0.7); // smoother signal for finding pitch peaks
  const frameOf = (i) => clamp(Math.round((i / sr - track.t0) / track.hop), 0, nF - 1);
  const periodAt = (i) => { const k = frameOf(i); return track.voiced[k] && track.f0[k] > 0 ? sr / track.f0[k] : 0; };
  const U = Math.round(sr * 0.008); const marks = [], vflag = [];
  let pos = 0, prevV = false;
  while (pos < N) {
    const T = periodAt(pos);
    if (!T) { marks.push(pos); vflag.push(0); pos += U; prevV = false; continue; }
    const lo = prevV ? Math.round(pos - 0.22 * T) : pos, hi = prevV ? Math.round(pos + 0.22 * T) : Math.round(pos + T);
    let p = clamp(pos, 0, N - 1), best = -Infinity; for (let i = Math.max(0, lo); i <= Math.min(N - 1, hi); i++) if (look[i] > best) { best = look[i]; p = i; }
    const last = marks[marks.length - 1]; if (last != null && p <= last + 0.5 * T) p = Math.round(last + T);
    if (p >= N) break; marks.push(p); vflag.push(1); prevV = true; pos = Math.round(p + T);
  }
  const M = marks.length; if (!M) return channels.map((c) => Float32Array.from(c));
  const L = new Float64Array(M), R = new Float64Array(M);
  for (let k = 0; k < M; k++) { const r = k + 1 < M ? marks[k + 1] - marks[k] : (k ? marks[k] - marks[k - 1] : U); const l = k ? marks[k] - marks[k - 1] : r; L[k] = Math.max(2, Math.min(l, 3 * r)); R[k] = Math.max(2, Math.min(r, 3 * l)); }
  const out = channels.map(() => new Float32Array(N)), wsum = new Float32Array(N); let ts = marks[0], k = 0;
  while (ts < N) {
    while (k + 1 < M && Math.abs(marks[k + 1] - ts) <= Math.abs(marks[k] - ts)) k++;
    const ratio = vflag[k] ? 2 ** (corr[frameOf(ts)] / 12) : 1; const c0 = Math.round(ts), mk = marks[k], l = L[k], r = R[k];
    const j0 = Math.max(-l, -c0, -mk) | 0, j1 = Math.min(r, N - c0, N - mk) | 0;
    for (let j = j0; j < j1; j++) {
      const w = j < 0 ? 0.5 + 0.5 * Math.cos((Math.PI * j) / l) : 0.5 + 0.5 * Math.cos((Math.PI * j) / r);
      for (let c = 0; c < channels.length; c++) out[c][c0 + j] += channels[c][mk + j] * w; wsum[c0 + j] += w;
    }
    ts += Math.max(1, r / clamp(ratio, 0.25, 4));
  }
  for (const o of out) for (let i = 0; i < N; i++) if (wsum[i] > 1) o[i] /= wsum[i];
  return out;
}

/** Pitch-class weights of a sung part, for key finding. */
export function pitchHistogram(track) {
  const h = new Array(12).fill(0); let maxR = 0; for (const r of track.rms) maxR = Math.max(maxR, r);
  for (let k = 0; k < track.f0.length; k++) { if (!track.voiced[k]) continue; const m = freqMidi(track.f0[k]), r = Math.round(m); h[pc(r)] += track.conf[k] * Math.min(1, (track.rms[k] / (maxR || 1)) * 4) * (1 - Math.min(0.9, 2 * Math.abs(m - r))); }
  return h;
}

/* ---------------- Key and tempo of any recording ---------------- */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let j = 0; j < len / 2; j++) { const a = i + j, b = a + len / 2; const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
function spectra(y, size, hop, fn) {
  const win = new Float64Array(size); for (let i = 0; i < size; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  const re = new Float64Array(size), im = new Float64Array(size), mag = new Float64Array(size / 2);
  for (let s = 0, k = 0; s + size <= y.length; s += hop, k++) { for (let i = 0; i < size; i++) { re[i] = y[s + i] * win[i]; im[i] = 0; } fft(re, im); for (let i = 0; i < size / 2; i++) mag[i] = Math.hypot(re[i], im[i]); fn(mag, k); }
}
/** Chroma (12 pitch-class energies) and tempo (BPM) of a recording. */
export function analyzeMusic(x, sr) {
  const { y, sr: sd } = decimate(x, sr);
  const chroma = new Array(12).fill(0); const size = 4096, binHz = sd / size;
  spectra(y, size, 2048, (mag) => {
    for (let i = Math.ceil(60 / binHz); i < Math.min(size / 2, 2100 / binHz); i++) { const m = freqMidi(i * binHz), r = Math.round(m), w = 1 - 2 * Math.abs(m - r); if (w > 0) chroma[pc(r)] += Math.log1p(mag[i] * 4) * w; }
  });
  const hop = 256, hopSec = hop / sd, flux = [];
  let prev = null; spectra(y, 1024, hop, (mag) => { let f = 0; const cur = Float64Array.from(mag, (v) => Math.log1p(v * 10)); if (prev) for (let i = 1; i < cur.length; i++) f += Math.max(0, cur[i] - prev[i]); flux.push(f); prev = cur; });
  let bpm = 0, conf = 0;
  if (flux.length > 64) {
    const mean = flux.reduce((s, v) => s + v, 0) / flux.length; const o = flux.map((v) => v - mean);
    const lagFor = (b) => 60 / b / hopSec; let best = -Infinity, bestLag = 0; const scores = [];
    for (let lag = Math.floor(lagFor(200)); lag <= Math.ceil(lagFor(55)); lag++) {
      let s = 0; for (let i = lag; i < o.length; i++) s += o[i] * o[i - lag]; s /= o.length - lag;
      const b = 60 / (lag * hopSec); const prior = Math.exp(-0.5 * (Math.log2(b / 115) / 0.7) ** 2); scores[lag] = s; if (s * prior > best) { best = s * prior; bestLag = lag; }
    }
    const a = scores[bestLag - 1] ?? 0, b = scores[bestLag], c = scores[bestLag + 1] ?? 0, den = a + c - 2 * b; const lag = den < 0 ? bestLag + (0.5 * (a - c)) / den : bestLag;
    bpm = Math.round((60 / (lag * hopSec)) * 10) / 10; let e = 0; for (const v of o) e += v * v; conf = clamp(b / (e / o.length || 1), 0, 1);
  }
  return { chroma, bpm, tempoConfidence: conf };
}
