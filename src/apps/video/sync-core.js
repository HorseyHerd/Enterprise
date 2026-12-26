// Sound sync: lines up a separately recorded sound file with a camera clip by matching it against the sound the
// camera recorded itself. Pure math with no page or DOM, so it runs in a worker (sync-worker.js) and in tests, and
// everything stays on the device.
//
// 1. Both sounds become a mono 8 kHz signal (Downsampler) and "onset" features: how sharply the level rises in 12
//    frequency bands, 100 times a second. Rises (syllables, steps, claps, a slate) happen at the same moments on every
//    microphone, and comparing rises cancels each microphone's own tone and level, so a camera's built-in microphone
//    across the room still matches a lav or boom recording.
// 2. coarse() compares the features at every offset at once (FFT cross-correlation), normalized over the part that
//    overlaps, so a clip is found anywhere in a long recording, also one that starts late or stops early.
// 3. refine() checks the best offsets on the sound itself, in up to 16 short windows across the clip (GCC-PHAT). That
//    pins the offset to a fraction of a millisecond, measures how fast the two recorders' clocks drift apart, and
//    tells how sure the match is: windows that agree with each other.
export const RATE = 8000; // analysis sample rate
export const HOP = 80; // samples between feature frames (10 ms)
export const FPS = RATE / HOP; // feature frames per second
const WIN = 256, BANDS = 12;

/* ---------- FFT (in place, radix 2) ---------- */
const plans = new Map();
function plan(n) {
  let p = plans.get(n); if (p) return p;
  const bits = Math.round(Math.log2(n)); if (1 << bits !== n) throw new Error('FFT size must be a power of two');
  const cos = new Float64Array(n >> 1), sin = new Float64Array(n >> 1);
  for (let i = 0; i < n >> 1; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
  const rev = new Uint32Array(n);
  for (let i = 1; i < n; i++) rev[i] = (rev[i >> 1] >> 1) | ((i & 1) << (bits - 1));
  p = { cos, sin, rev }; plans.set(n, p);
  if (plans.size > 6) plans.delete(plans.keys().next().value);
  return p;
}
/** Complex FFT of (re, im) in place. inverse: the unscaled inverse (divide by n yourself). */
export function fft(re, im, inverse = false) {
  const n = re.length; if (n < 2) return;
  const { cos, sin, rev } = plan(n), sg = inverse ? 1 : -1;
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half, wr = cos[k], wi = sg * sin[k];
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}
const pow2 = (n) => { let p = 1; while (p < n) p <<= 1; return p; };

/* ---------- Mono 8 kHz from any rate, a piece at a time ---------- */
function lowpass(sr, fc, q) {
  const w = (2 * Math.PI * fc) / sr, c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
  return { b0: (1 - c) / 2 / a0, b1: (1 - c) / a0, b2: (1 - c) / 2 / a0, a1: (-2 * c) / a0, a2: (1 - al) / a0, z1: 0, z2: 0 };
}
/** Streams mono audio at srcRate down to RATE: a 6th-order low-pass, then interpolation. */
export class Downsampler {
  constructor(srcRate, dstRate = RATE) {
    this.step = srcRate / dstRate; this.pos = 0; this.last = 0;
    this.f = srcRate > dstRate * 1.02 ? [0.5176, 0.7071, 1.9319].map((q) => lowpass(srcRate, dstRate * 0.425, q)) : [];
  }
  push(x) {
    const n = x.length; if (!n) return new Float32Array(0);
    let y = x;
    if (this.f.length) {
      y = Float32Array.from(x);
      for (const s of this.f) {
        const { b0, b1, b2, a1, a2 } = s; let { z1, z2 } = s;
        for (let i = 0; i < n; i++) { const v = y[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; y[i] = o; }
        s.z1 = z1; s.z2 = z2;
      }
    }
    const out = new Float32Array(Math.max(0, Math.ceil((n - 1 - this.pos) / this.step) + 1));
    let k = 0, p = this.pos;
    while (p < n - 1 && k < out.length) { const i = Math.floor(p), f = p - i, a = i < 0 ? this.last : y[i]; out[k++] = a + (y[i + 1] - a) * f; p += this.step; }
    this.pos = p - n; this.last = y[n - 1];
    return k === out.length ? out : out.slice(0, k);
  }
}
/** Joins pieces into one array. */
export function concat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/* ---------- Onset features ---------- */
let EDGES = null, HANN = null;
function setup() {
  if (EDGES) return;
  HANN = new Float64Array(WIN); for (let i = 0; i < WIN; i++) HANN[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN);
  EDGES = []; for (let b = 0; b <= BANDS; b++) EDGES.push(Math.round((150 * Math.pow(3800 / 150, b / BANDS) * WIN) / RATE));
  for (let b = 1; b <= BANDS; b++) if (EDGES[b] <= EDGES[b - 1]) EDGES[b] = EDGES[b - 1] + 1;
}
function boxMean(x, r) {
  const n = x.length, p = new Float64Array(n + 1); for (let i = 0; i < n; i++) p[i + 1] = p[i] + x[i];
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - r), b = Math.min(n, i + r + 1); out[i] = (p[b] - p[a]) / (b - a); }
  return out;
}
/** How sharply one band's level rises, frame by frame, scaled to a similar size in loud and quiet parts. */
function rises(e) {
  const n = e.length, g = new Float32Array(n); if (n < 3) return g;
  const st = Math.max(1, Math.floor(n / 20000)), smp = []; let mean = 0;
  for (let i = 0; i < n; i += st) smp.push(e[i]); smp.sort((a, b) => a - b);
  for (let i = 0; i < n; i++) mean += e[i]; mean /= n;
  // A floor at about the band's typical level: hiss and silence below it make no rises.
  const floor = 0.5 * smp[smp.length >> 1] + 1e-4 * mean + 1e-20;
  let prev2 = Math.log(e[0] + floor), prev1 = Math.log(e[1] + floor);
  for (let i = 2; i < n; i++) { const L = Math.log(e[i] + floor), d = L - prev2; g[i] = d > 0 ? d : 0; prev2 = prev1; prev1 = L; }
  const c = boxMean(g, FPS / 2); const sq = new Float32Array(n); let tot = 0;
  for (let i = 0; i < n; i++) { g[i] -= c[i]; sq[i] = g[i] * g[i]; tot += sq[i]; }
  const v = boxMean(sq, Math.round(FPS * 1.5)), eps = 0.25 * Math.sqrt(tot / n) + 1e-9;
  for (let i = 0; i < n; i++) { const y = g[i] / (Math.sqrt(v[i]) + eps); g[i] = y > 5 ? 5 : y < -3 ? -3 : y; }
  return g;
}
/** Onset features of mono audio at RATE: BANDS arrays with FPS values a second. */
export function features(x) {
  setup();
  const n = x.length >= WIN ? Math.floor((x.length - WIN) / HOP) + 1 : 0;
  const E = []; for (let b = 0; b < BANDS; b++) E.push(new Float32Array(n));
  const re = new Float64Array(WIN), im = new Float64Array(WIN);
  for (let f = 0; f < n; f++) {
    const o = f * HOP; for (let i = 0; i < WIN; i++) { re[i] = x[o + i] * HANN[i]; im[i] = 0; }
    fft(re, im);
    for (let b = 0; b < BANDS; b++) { let s = 0; for (let k = EDGES[b]; k < EDGES[b + 1]; k++) s += re[k] * re[k] + im[k] * im[k]; E[b][f] = s; }
  }
  return E.map(rises);
}
/** All bands summed into one (for a quick first look through many files). */
export function summed(F) {
  const n = F[0]?.length || 0, out = new Float32Array(n);
  for (const b of F) for (let i = 0; i < n; i++) out[i] += b[i];
  return [out];
}
/** How much is going on in the camera's sound around each frame (for placing the check windows). */
function activity(F) {
  const n = F[0]?.length || 0, out = new Float32Array(n);
  for (const b of F) for (let i = 0; i < n; i++) if (b[i] > 0) out[i] += b[i];
  return out;
}

/* ---------- Every offset at once ---------- */
/**
 * Normalized correlation of features a (camera) against b (recording) at every lag, in frames: b[t + lag] lines up
 * with a[t]. Returns the best few lags (at least half a second apart) and how much the best one stands out.
 */
export function coarse(a, b, { top = 5, minOverlap = null } = {}) {
  const B = a.length, Na = a[0]?.length || 0, Nb = b[0]?.length || 0;
  if (Na < FPS || Nb < FPS) return { cands: [], prominence: 0 };
  const N = pow2(Na + Nb);
  const sr = new Float64Array(N), si = new Float64Array(N), zr = new Float64Array(N), zi = new Float64Array(N);
  for (let k = 0; k < B; k++) {
    zr.fill(0); zi.fill(0); zr.set(a[k]); zi.set(b[k]); fft(zr, zi); // two real signals in one FFT: z = a + i b
    for (let f = 0; f < N; f++) {
      const g = f ? N - f : 0;
      const Ar = 0.5 * (zr[f] + zr[g]), Ai = 0.5 * (zi[f] - zi[g]), Br = 0.5 * (zi[f] + zi[g]), Bi = -0.5 * (zr[f] - zr[g]);
      sr[f] += Ar * Br + Ai * Bi; si[f] += Ar * Bi - Ai * Br; // conj(A) * B
    }
  }
  fft(sr, si, true);
  const PA = new Float64Array(Na + 1), PB = new Float64Array(Nb + 1);
  for (let t = 0; t < Na; t++) { let s = 0; for (let k = 0; k < B; k++) s += a[k][t] * a[k][t]; PA[t + 1] = PA[t] + s; }
  for (let t = 0; t < Nb; t++) { let s = 0; for (let k = 0; k < B; k++) s += b[k][t] * b[k][t]; PB[t + 1] = PB[t] + s; }
  const short = Math.min(Na, Nb), ref = Math.min(short, 20 * FPS);
  const mo = Math.round(Math.min(short, minOverlap ?? Math.max(2 * FPS, 0.25 * short)));
  const lo = -(Na - mo), hi = Nb - mo, len = hi - lo + 1;
  if (len < 3) return { cands: [], prominence: 0 };
  const score = new Float32Array(len); let sum = 0, sum2 = 0;
  for (let lag = lo; lag <= hi; lag++) {
    const t0 = Math.max(0, -lag), t1 = Math.min(Na, Nb - lag), ov = t1 - t0;
    const ea = PA[t1] - PA[t0], eb = PB[t1 + lag] - PB[t0 + lag];
    const r = (lag >= 0 ? sr[lag] : sr[N + lag]) / N;
    const s = (r / Math.sqrt(ea * eb + 1e-9)) * Math.sqrt(Math.min(1, ov / ref));
    score[lag - lo] = s; sum += s; sum2 += s * s;
  }
  const mean = sum / len, sd = Math.sqrt(Math.max(1e-12, sum2 / len - mean * mean));
  const peaks = [];
  for (let i = 1; i < len - 1; i++) if (score[i] > 0 && score[i] >= score[i - 1] && score[i] > score[i + 1] && score[i] > mean + 2 * sd) peaks.push(i);
  peaks.sort((x, y) => score[y] - score[x]);
  const cands = [];
  for (const i of peaks) {
    if (cands.length >= top) break;
    if (cands.some((c) => Math.abs(c.i - i) < FPS / 2)) continue;
    const y0 = score[i - 1], y1 = score[i], y2 = score[i + 1], den = y0 - 2 * y1 + y2;
    const frac = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
    cands.push({ i, lag: i + lo + frac, score: y1 });
  }
  const second = cands[1]?.score ?? mean;
  return { cands, prominence: cands.length ? (cands[0].score - mean) / sd : 0, margin: cands.length ? cands[0].score - second : 0, mean, sd };
}

/* ---------- Pinning it down on the sound itself ---------- */
/**
 * GCC-PHAT: where window x (camera) sits in y (recording), when y covers x's spot plus M samples either side.
 * Returns the offset in samples (with a fraction) and how clearly it stands out (peak over the rest).
 */
export function phat(x, y, M) {
  const W = x.length, N = pow2(W + 2 * M + 1);
  const xr = new Float64Array(N), xi = new Float64Array(N), yr = new Float64Array(N), yi = new Float64Array(N);
  for (let i = 0; i < W; i++) xr[i] = x[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / W));
  const ny = Math.min(y.length, N); for (let i = 0; i < ny; i++) yr[i] = y[i];
  fft(xr, xi); fft(yr, yi);
  const lo = Math.max(1, Math.floor((100 * N) / RATE)), hi = Math.min((N >> 1) - 1, Math.ceil((3800 * N) / RATE));
  const gr = new Float64Array(N), gi = new Float64Array(N); let msum = 0;
  for (let f = lo; f <= hi; f++) {
    const r = xr[f] * yr[f] + xi[f] * yi[f], i = xr[f] * yi[f] - xi[f] * yr[f];
    gr[f] = r; gi[f] = i; msum += Math.pow(r * r + i * i, 0.4);
  }
  if (msum <= 0) return { lag: 0, p: 0 };
  const eps = (1e-3 * msum) / (hi - lo + 1);
  for (let f = lo; f <= hi; f++) {
    const m = Math.pow(gr[f] * gr[f] + gi[f] * gi[f], 0.4) + eps; gr[f] /= m; gi[f] /= m; // weight by 1/|G|^0.8
    gr[N - f] = gr[f]; gi[N - f] = -gi[f];
  }
  fft(gr, gi, true);
  let best = -Infinity, bi = 0; const L = Math.min(2 * M, N - 2);
  for (let t = 0; t <= L; t++) if (gr[t] > best) { best = gr[t]; bi = t; }
  let frac = 0;
  if (bi > 0 && bi < L) { const y0 = gr[bi - 1], y2 = gr[bi + 1], den = y0 - 2 * best + y2; if (den < 0) frac = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)); }
  let s2 = 0, cnt = 0; const guard = Math.round(RATE * 0.002);
  for (let t = 0; t <= L; t++) if (Math.abs(t - bi) > guard) { s2 += gr[t] * gr[t]; cnt++; }
  const rms = Math.sqrt(s2 / Math.max(1, cnt)) || 1e-12;
  return { lag: bi + frac - M, p: best / rms };
}

const median = (v) => { if (!v.length) return 0; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]); };
const P_MIN = 6.5; // a window's peak must stand out at least this much to count
const AGREE = 0.0015; // windows within 1.5 ms of the fitted line agree

/**
 * Checks one guess in up to 16 windows across the clip and fits offset + drift through the windows that agree.
 * guess: { lag0, mid, drift, free } in samples: around cam index i, rec index = i + lag0 + drift * (i - mid); free:
 * the drift is not known yet (search wider away from mid). Offsets returned in seconds: rec time = u + offset +
 * drift * u, with u the time in the camera sound given (from its start).
 */
export function refine(cam, rec, guess, camFeat) {
  const len = cam.length; if (len < RATE * 0.5) return null;
  const { lag0, mid = len / 2, drift = 0, free = true } = guess;
  const W = Math.min(16384, 1 << Math.floor(Math.log2(len)));
  const K = Math.max(1, Math.min(16, Math.round(len / RATE / 4)));
  const act = camFeat ? activity(camFeat) : null, wf = Math.floor(W / HOP);
  const wins = [];
  for (let k = 0; k < K; k++) {
    const segA = Math.floor((k * (len - W)) / K), segB = Math.max(segA, Math.floor(((k + 1) * (len - W)) / K));
    let s = Math.round((segA + segB) / 2);
    if (act && act.length > wf) {
      // the busiest stretch of this part of the clip: the most rises to match
      const fa = Math.floor(segA / HOP), fb = Math.min(act.length - wf, Math.floor(segB / HOP)); let bestA = -1;
      let run = 0; for (let i = fa; i < fa + wf && i < act.length; i++) run += act[i];
      for (let i = fa; i <= fb; i++) { if (run > bestA) { bestA = run; s = i * HOP; } run += (act[i + wf] || 0) - act[i]; }
    }
    s = Math.max(0, Math.min(len - W, s));
    const dist = Math.abs(s + W / 2 - mid), exp = lag0 + drift * (s + W / 2 - mid);
    // room to search: a quarter second, plus clock drift away from where the guess was made
    const M = Math.round(RATE * 0.25 + (free ? 0.0012 : 0.0004) * dist);
    const y0 = Math.round(s + exp - M);
    if (y0 < 0 || y0 + W + 2 * M > rec.length) continue;
    const r = phat(cam.subarray(s, s + W), rec.subarray(y0, y0 + W + 2 * M), M);
    // how much is going on in this window: rises in the camera's sound, and its loudness
    let a = 0; if (act) for (let i = Math.floor(s / HOP), e = Math.min(act.length, i + wf); i < e; i++) a += act[i];
    let e2 = 0; for (let i = s; i < s + W; i += 2) e2 += cam[i] * cam[i];
    wins.push({ t: (s + W / 2) / RATE, lag: (y0 + M - s + r.lag) / RATE, p: r.p, a, rms: Math.sqrt(e2 / (W / 2)) });
  }
  return fit(wins);
}
/** A line (offset + drift) through the windows that agree, found robustly (Theil-Sen), then least squares. */
export function fit(wins) {
  const good = wins.filter((w) => w.p >= P_MIN);
  const res = { windows: wins.length, agree: 0, offset: 0, drift: 0, strength: 0, wins };
  if (!good.length) { if (wins.length) { const b = wins.reduce((x, y) => (y.p > x.p ? y : x)); res.offset = b.lag - 0 * b.t; res.strength = b.p; } return res; }
  let drift = 0, offset = median(good.map((w) => w.lag));
  const span = Math.max(...good.map((w) => w.t)) - Math.min(...good.map((w) => w.t));
  if (good.length >= 3 && span >= 10) {
    const sl = [];
    for (let i = 0; i < good.length; i++) for (let j = i + 1; j < good.length; j++) { const dt = good[j].t - good[i].t; if (Math.abs(dt) >= 3) sl.push((good[j].lag - good[i].lag) / dt); }
    if (sl.length) { drift = median(sl); offset = median(good.map((w) => w.lag - drift * w.t)); }
  }
  let inl = good.filter((w) => Math.abs(w.lag - (offset + drift * w.t)) <= AGREE);
  if (!inl.length) { const b = good.reduce((x, y) => (y.p > x.p ? y : x)); offset = b.lag; drift = 0; inl = [b]; }
  // least squares through the windows that agree, weighted by how clear each one is
  if (inl.length >= 3 && span >= 10) {
    let sw = 0, st = 0, sl = 0, stt = 0, stl = 0;
    for (const w of inl) { const k = w.p; sw += k; st += k * w.t; sl += k * w.lag; stt += k * w.t * w.t; stl += k * w.t * w.lag; }
    const den = sw * stt - st * st;
    if (den > 1e-9) { drift = (sw * stl - st * sl) / den; offset = (sl - drift * st) / sw; }
  } else if (inl.length) { drift = 0; let sw = 0, s = 0; for (const w of inl) { sw += w.p; s += w.p * w.lag; } offset = s / sw; }
  // tiny drifts are noise: keep them only when they add up to half a millisecond over the clip
  const tspan = wins.length ? Math.max(...wins.map((w) => w.t)) - Math.min(...wins.map((w) => w.t)) : 0;
  if (Math.abs(drift) < 4e-6 || Math.abs(drift) * tspan < 0.0005) {
    const mid = inl.reduce((s, w) => s + w.t, 0) / inl.length; offset += drift * mid; drift = 0;
  }
  for (const w of wins) w.ok = inl.includes(w);
  res.offset = offset; res.drift = drift; res.agree = inl.length; res.strength = median(inl.map((w) => w.p));
  return res;
}

/** How many check windows had something to hear: windows near the camera's noise floor (nobody talking, a long
 * pause) say nothing either way and are not held against a match. */
function informative(wins) {
  if (!wins?.length || wins[0].rms == null) return wins?.length || 0;
  const r = wins.map((w) => w.rms).sort((a, b) => a - b), floor = r[0], ref = r[r.length - 1];
  const thr = Math.min(2 * floor, 0.5 * ref);
  return wins.filter((w) => w.ok || w.rms >= thr).length;
}

/** How sure a result is, from its windows and how much the coarse match stood out: 'high', 'medium' or 'low'. */
export function confidence(r, prominence = 0) {
  if (!r || !r.agree) return { level: 'low', score: 0 };
  const inf = Math.max(r.agree, informative(r.wins)), frac = r.agree / Math.max(1, inf);
  const score = Math.max(0, Math.min(1, 0.55 * Math.min(1, frac / 0.7) + 0.25 * Math.min(1, r.strength / 14) + 0.2 * Math.min(1, prominence / 8)));
  // Several windows across the clip must land on the same offset. One window alone (or two of many) can line up
  // by chance, for instance with another take of the same lines: that stays 'low' and is not placed. A clip with
  // little to hear (a clap, a few words) can rest on one or two windows when the overall match stands out clearly.
  const level = (r.agree >= 3 && frac >= 0.6 && (r.strength >= 10 || prominence >= 8)) || (r.agree === 2 && inf === 2 && r.strength >= 12 && prominence >= 8) ? 'high'
    : (r.agree >= 3 && frac >= 0.35) || (r.agree >= 2 && frac >= 0.5 && prominence >= 6) || (inf <= 2 && r.strength >= 12 && prominence >= 8) ? 'medium' : 'low';
  return { level, score: Math.round(score * 100) / 100, informative: inf };
}

/** Guesses for a long clip: each minute of it is looked up on its own (clock drift smears a long match), and lags
 * that agree across minutes are put together into a lag at the middle of the clip and a drift. */
function chunkGuesses(F, R) {
  const Na = F[0].length, L = 60 * FPS, n = Math.min(6, Math.max(2, Math.floor(Na / L)));
  const all = [];
  for (let j = 0; j < n; j++) {
    const c0 = Math.round((j * (Na - L)) / (n - 1)), c = coarse(F.map((b) => b.subarray(c0, c0 + L)), R, { top: 3 });
    for (const k of c.cands) all.push({ j, t: c0 + L / 2, lag: k.lag - c0, score: k.score, prom: c.prominence });
  }
  all.sort((a, b) => b.score - a.score);
  const groups = [];
  for (const h of all) {
    let g = groups.find((x) => Math.abs(x.lag - h.lag) <= 1.0 * FPS);
    if (!g) groups.push((g = { lag: h.lag, members: [] }));
    if (!g.members.some((m) => m.j === h.j)) g.members.push(h);
  }
  for (const g of groups) g.score = g.members.reduce((s, m) => s + m.score, 0);
  groups.sort((a, b) => b.score - a.score);
  return groups.slice(0, 3).map((g) => {
    const ms = g.members, mid = Na / 2; let drift = 0, lag = ms[0].lag;
    if (ms.length >= 2) {
      let sw = 0, st = 0, sl = 0, stt = 0, stl = 0;
      for (const m of ms) { const w = m.score; sw += w; st += w * m.t; sl += w * m.lag; stt += w * m.t * m.t; stl += w * m.t * m.lag; }
      const den = sw * stt - st * st; if (den > 1e-9) { drift = (sw * stl - st * sl) / den; lag = (sl - drift * st) / sw + drift * mid; }
    }
    return { lag0: lag * HOP, mid: mid * HOP, drift, free: ms.length < 2, score: g.score / n, prominence: Math.max(...ms.map((m) => m.prom)) };
  });
}

/**
 * Lines up one camera sound (cam, with features camFeat) with one recording (rec, recFeat), all at RATE.
 * Returns null when nothing matches, else { offset, drift, level, score, agree, windows, coarse }: rec time =
 * u * (1 + drift) + offset for u seconds into the camera sound given.
 */
export function syncPair(cam, camFeat, rec, recFeat) {
  const Na = camFeat[0]?.length || 0;
  let guesses;
  if (Na > 90 * FPS) guesses = chunkGuesses(camFeat, recFeat);
  else { const c = coarse(camFeat, recFeat, { top: 4 }); guesses = c.cands.map((k) => ({ lag0: k.lag * HOP, mid: cam.length / 2, drift: 0, free: true, score: k.score, prominence: c.prominence })); }
  if (!guesses.length) return null;
  let best = null;
  for (const g of guesses.slice(0, 3)) {
    if (best && g.score < 0.45 * guesses[0].score) break;
    const r = refine(cam, rec, g, camFeat); if (!r) continue;
    r.guess = g;
    if (!best || r.agree > best.agree || (r.agree === best.agree && r.strength > best.strength)) best = r;
    if (r.agree >= Math.max(3, 0.8 * r.windows)) break; // clearly right: no need to look at the others
  }
  if (!best) { const g = guesses[0]; best = { offset: g.lag0 / RATE, drift: 0, agree: 0, windows: 0, strength: 0, guess: g, wins: [] }; }
  const conf = confidence(best, best.guess.prominence);
  return { offset: best.offset, drift: best.drift, level: conf.level, score: conf.score, agree: best.agree, windows: best.windows, strength: best.strength, coarse: { score: best.guess.score, prominence: best.guess.prominence }, wins: best.wins };
}

/** A quick score for which recording a clip is in (summed features): the best normalized match, 0..1. */
export function quickScore(camSum, recSum) {
  const c = coarse(camSum, recSum, { top: 1 });
  return c.cands.length ? { score: c.cands[0].score, prominence: c.prominence } : { score: 0, prominence: 0 };
}
