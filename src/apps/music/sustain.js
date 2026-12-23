// Sustained instruments for Enterprise Music: woodwinds, brass, bowed strings, free reeds, organ pipes and voices.
// Each note is rendered once on this computer with additive synthesis shaped like the real instrument (its bore,
// bell or body, breath and bow noise, vibrato), as an attack followed by a seamless loop, so a note can be held
// for as long as it lasts. Nothing is downloaded.
import { midiFreq } from './theory.js';

const SR = 44100;
const TAU = 2 * Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return (s / 4294967296) * 2 - 1; }; }

/** A loop of about `sec` seconds that holds a whole number of periods of f: { L samples, k periods, f exact }. */
export function fitLoop(f, sec) {
  let best = null; const k0 = Math.max(2, Math.round(f * sec * 0.8)), k1 = Math.max(k0, Math.round(f * sec * 1.25));
  for (let k = k0; k <= k1; k++) { const x = (k * SR) / f, e = Math.abs(x - Math.round(x)) / x; if (!best || e < best.e) best = { k, L: Math.round(x), e }; if (e < 2e-7) break; }
  return { k: best.k, L: best.L, f: (best.k * SR) / best.L };
}
/** Gain at f of resonances [[Hz, bandwidth Hz, dB], …]: bell-shaped peaks, or dips for negative dB. */
export function resGain(res, f) { let g = 1; for (const [F, bw, db] of res) { const x = (2 * (f - F)) / bw; g *= 1 + (10 ** (db / 20) - 1) / (1 + x * x); } return g; }
const hpG = (f, fc, o = 1) => { const r = (f / fc) ** (2 * o); return Math.sqrt(r / (1 + r)); };
const lpG = (f, fc, o = 1) => 1 / Math.sqrt(1 + (f / fc) ** (2 * o));

function coefs(type, f, q) { // RBJ cookbook
  const w = (TAU * clamp(f, 20, SR * 0.45)) / SR, cw = Math.cos(w), al = Math.sin(w) / (2 * q); let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; } else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; } else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al; return [b0 / a0, b1 / a0, b2 / a0, (-2 * cw) / a0, (1 - al) / a0];
}
/** Filter x in place as if it repeated forever (two passes, keeping the second), so the result still loops seamlessly. */
function circFilter(x, type, f, q) {
  const [b0, b1, b2, a1, a2] = coefs(type, f, q), n = x.length, y = new Float64Array(n); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = o; if (pass) y[i] = o; }
  x.set(y);
}
function loopNoise(L, seed, filt) {
  const r = rng(seed), x = new Float64Array(L); for (let i = 0; i < L; i++) x[i] = r();
  for (const [t, f, q] of filt) circFilter(x, t, f, q ?? 0.707);
  let s = 0; for (let i = 0; i < L; i++) s += x[i] * x[i]; const k = 1 / Math.sqrt(s / L || 1); for (let i = 0; i < L; i++) x[i] *= k; return x;
}

/**
 * Render one sustained note. Returns { data, start, end }: play from 0 and loop between start and end (samples).
 * sp.partials(n, Hz, f0) is the source spectrum; hp/lp ([Hz, order]) and body (resonances) shape it like a bore,
 * bell or wooden body. attack: { t (seconds before the loop), tau, bright (high partials grow faster, as in brass),
 * over (overshoot) }. vib: vibrato baked into the note (bowed strings and voices, so harmonics move through the body's
 * resonances). voices: extra reeds, ranks or singers ({ cents | beat Hz, mult, gain, rate, depth, partials }).
 * noise: breath or bow noise ({ level relative to the tone, filt(f0) → filters, burst, btau, pulse }). chiff: the
 * upper harmonics that speak first in flutes and pipes.
 */
export function renderSustain(m, sp) {
  const fit = fitLoop(midiFreq(m), sp.loop || 0.9), L = fit.L, Ls = L / SR;
  const T = sp.attack?.t ?? 0.2, A = Math.round(SR * T), len = A + L;
  const out = new Float64Array(len), ph0 = new Float64Array(len), rnd = rng(m * 31 + (sp.seed || 7));
  const at = sp.attack || {}, tau = at.tau ?? 0.03, beta = at.bright ?? 0, ov = at.over ?? 0, tp = at.peak ?? tau * 2;
  const env = new Float64Array(A);
  for (let i = 0; i < A; i++) { const t = i / SR, u = t / T; let e = 1 - Math.exp(-t / tau) * (1 - u); if (ov) e += ov * (t / tp) * Math.exp(1 - t / tp) * (1 - u) * (1 - u); env[i] = e > 0 ? e : 0; }
  const shape = (fr) => (sp.hp ? hpG(fr, sp.hp[0], sp.hp[1]) : 1) * (sp.lp ? lpG(fr, sp.lp[0], sp.lp[1]) : 1) * (sp.body ? resGain(sp.body, fr) : 1);
  const vib = sp.vib, sh = sp.shimmer || 0, ch = sp.chiff, maxF = Math.min(sp.maxF || 9000, SR * 0.45);
  const wob = [1, 2, 3].map((c) => [(TAU * c) / L, rnd() * Math.PI]);
  const chEnv = new Float64Array(A);
  if (ch) for (let i = 0; i < A; i++) { const t = i / SR, u = t / T; chEnv[i] = (t / ch.t) * Math.exp(1 - t / ch.t) * (1 - u) * (1 - u); }
  (sp.voices || [{}]).forEach((v, vi) => {
    const mult = v.mult || 1, base = fit.k * mult;
    let beats = v.beat ? v.beat * Ls : v.cents ? fit.f * mult * (2 ** (v.cents / 1200) - 1) * Ls : 0; beats = beats ? Math.sign(beats) * Math.max(1, Math.round(Math.abs(beats))) : 0;
    const fv = ((base + beats) * SR) / L;
    const D = vib ? vib.depth * (v.depth ?? 1) : 0, vr = vib ? (TAU * Math.max(1, Math.round(vib.rate * (v.rate ?? 1) * Ls))) / L : 0, vph = rnd() * Math.PI;
    const vd0 = vib ? Math.round(SR * vib.delay) : 0, vd1 = Math.max(vd0 + 1, A);
    const N = Math.max(1, Math.min(sp.maxN || 160, Math.floor(maxF / (fv * (1 + D)))));
    const P = v.partials || sp.partials, G = 5, H = new Float64Array((N + 2) * G), C = new Float64Array(N + 2);
    for (let n = 1; n <= N; n++) { const a = P(n, n * fv, fv) * (v.gain ?? 1); for (let g = 0; g < G; g++) H[n * G + g] = a * shape(n * fv * (1 + D * (g / 2 - 1))); }
    if (ch && vi === 0) for (const n of ch.harm) if (n <= N) C[n] = ch.amount * H[G + 2];
    const W = sh ? Float64Array.from({ length: (N + 2) * 3 }, () => rnd() * sh) : null;
    let PC = null, PS = null; if (sp.phases) { PC = new Float64Array(N + 2); PS = new Float64Array(N + 2); for (let n = 1; n <= N; n++) { const th = n === 1 ? 0 : rnd() * Math.PI; PC[n] = Math.cos(th); PS[n] = Math.sin(th); } }
    let ph = rnd() * TAU;
    for (let i = 0; i < len; i++) {
      let dl = 0;
      if (D) { const dep = i <= vd0 ? 0 : i >= vd1 ? D : D * smooth((i - vd0) / (vd1 - vd0)); dl = dep * Math.sin(vr * i + vph); }
      ph += (TAU * fv * (1 + dl)) / SR; if (ph >= TAU) ph -= TAU;
      const s1 = Math.sin(ph), c2 = 2 * Math.cos(ph); if (vi === 0) ph0[i] = s1;
      const x = D ? (dl / D + 1) * 2 : 2, g0 = Math.min(3, x | 0), fr = x - g0;
      let w = 1, q = 1, ce = 0;
      if (i < A) { w = env[i]; q = beta ? (w > 0 ? Math.exp(beta * Math.log(w)) : 0) : 1; ce = chEnv[i]; }
      let l0 = 0, l1 = 0, l2 = 0; if (sh) { l0 = Math.sin(wob[0][0] * i + wob[0][1]); l1 = Math.sin(wob[1][0] * i + wob[1][1]); l2 = Math.sin(wob[2][0] * i + wob[2][1]); }
      let acc = 0, sp0 = 0, sn = s1;
      if (PC) { // fixed scattered phases: sin(nφ + θn) from the sin and cos recurrences
        let cp0 = 1, cn = c2 / 2;
        for (let n = 1; n <= N; n++) {
          const k = n * G + g0; let a = H[k] + fr * (H[k + 1] - H[k]);
          if (sh) { const j = n * 3; a *= 1 + W[j] * l0 + W[j + 1] * l1 + W[j + 2] * l2; }
          acc += (a * w + C[n] * ce) * (sn * PC[n] + cn * PS[n]); w *= q;
          const nx = c2 * sn - sp0; sp0 = sn; sn = nx; const cx = c2 * cn - cp0; cp0 = cn; cn = cx;
        }
      } else {
        for (let n = 1; n <= N; n++) {
          const k = n * G + g0; let a = H[k] + fr * (H[k + 1] - H[k]);
          if (sh) { const j = n * 3; a *= 1 + W[j] * l0 + W[j + 1] * l1 + W[j + 2] * l2; }
          acc += (a * w + C[n] * ce) * sn; w *= q;
          const nx = c2 * sn - sp0; sp0 = sn; sn = nx;
        }
      }
      out[i] += acc;
    }
  });
  let r2 = 0; for (let i = A; i < len; i++) r2 += out[i] * out[i]; const rms = Math.sqrt(r2 / L) || 1;
  (sp.noise || []).forEach((nz, j) => {
    const nb = loopNoise(L, m * 7 + j * 101 + 3, nz.filt(fit.f)), lv = nz.level * rms, bu = (nz.burst || 0) * lv, bt = nz.btau || 0.02, pu = nz.pulse || 0;
    for (let i = 0; i < len; i++) {
      let a = lv * (i < A ? env[i] : 1);
      if (bu && i < A) { const t = i / SR, u = t / T; a += bu * (t / bt) * Math.exp(1 - t / bt) * (1 - u) * (1 - u); }
      if (pu) a *= 1 + pu * ph0[i];
      out[i] += a * nb[(((i - A) % L) + L) % L];
    }
  });
  let s2 = 0, pk = 0; for (let i = A; i < len; i++) s2 += out[i] * out[i]; for (let i = 0; i < len; i++) { const a = Math.abs(out[i]); if (a > pk) pk = a; }
  let k = (sp.rms || 0.12) / (Math.sqrt(s2 / L) || 1); if (pk * k > 0.95) k = 0.95 / pk;
  const data = new Float32Array(len); for (let i = 0; i < len; i++) data[i] = out[i] * k;
  return { data, start: A, end: len };
}

/* ================= The instruments ================= */
const table = (arr) => (n) => arr[n] || 0;
const power = (p) => (n) => 1 / n ** p;
/** Many small resonances, like the dense modes of a wooden body (deterministic). */
function bumpy(seed, lo, hi, count, db) { const r = rng(seed), out = []; for (let i = 0; i < count; i++) { const F = lo * (hi / lo) ** ((i + 0.5 + 0.4 * r()) / count); out.push([F, F * (0.035 + 0.015 * r()), db * r()]); } return out; }

// Bowed strings: a Helmholtz (sawtooth) motion from the bow, through the bridge and body.
const bowed = (n) => (0.62 + 0.38 * Math.abs(Math.sin((n * Math.PI) / 8.6))) / n;
const bowedSpec = (body, hp, lp, o = {}) => ({
  loop: 1.2, partials: bowed, body, hp: [hp, 2], lp: [lp, 2], maxF: 9000,
  attack: { t: 0.42, tau: o.tau ?? 0.05, bright: 0.12 }, vib: { rate: o.rate ?? 5.6, depth: o.depth ?? 0.0065, delay: 0.16 }, shimmer: 0.05,
  noise: [{ level: 0.022, filt: () => [['bandpass', o.nf ?? 3200, 0.9]], burst: 5, btau: 0.022, pulse: 0.8 }], seed: o.seed ?? 1,
});
const VIOLIN = bowedSpec([[275, 45, 9], [410, 60, 3], [465, 45, 10], [550, 55, 8], [720, 90, 4], [1350, 700, -5], [2600, 1300, 8], [3400, 700, 3], ...bumpy(11, 600, 5200, 16, 5)], 190, 5500, { seed: 2 });
const VIOLA = bowedSpec([[230, 40, 8], [350, 50, 3], [395, 40, 9], [470, 50, 8], [620, 80, 3], [1150, 600, -4], [2100, 1100, 7], [2900, 600, 3], ...bumpy(12, 500, 4500, 15, 5)], 125, 4500, { rate: 5.5, nf: 2800, seed: 3 });
const CELLO = bowedSpec([[102, 16, 8], [172, 25, 4], [195, 25, 9], [218, 28, 8], [300, 50, 4], [700, 350, -3], [1300, 700, 6], [2000, 700, 3], ...bumpy(13, 250, 3500, 16, 5)], 62, 3500, { rate: 5.3, depth: 0.006, nf: 2200, seed: 4 });
const CONTRABASS = bowedSpec([[62, 10, 8], [102, 16, 8], [132, 22, 7], [200, 45, 3], [900, 500, 5], [1500, 600, 2], ...bumpy(14, 150, 2500, 14, 4)], 38, 2200, { rate: 5, depth: 0.005, tau: 0.065, nf: 1600, seed: 5 });

// Voices: a glottal source through the vowel's formants.
const VOWELS = {
  a: [[730, 90, 15], [1100, 110, 11], [2550, 160, 6], [3000, 220, 4], [3600, 260, 2]],
  u: [[330, 70, 15], [780, 90, 8], [2350, 150, 3], [3000, 220, 1]],
};
const choirSpec = (vowel) => ({
  loop: 1.2, phases: true, partials: power(1.15), body: VOWELS[vowel], hp: [110, 1], lp: [4200, 2], maxF: 5500, attack: { t: 0.5, tau: 0.09 },
  vib: { rate: 5.2, depth: 0.0042, delay: 0.18 }, shimmer: 0.04,
  voices: [{}, { cents: 7, rate: 0.9, gain: 0.9 }, { cents: -6, rate: 1.1, gain: 0.85 }, { cents: 12, rate: 0.96, gain: 0.75, depth: 1.2 }],
  noise: [{ level: 0.03, filt: () => [['bandpass', 2400, 0.7]], pulse: 0.6 }],
});
const SOLO_VOICE = {
  loop: 1.2, phases: true, partials: power(1.05), body: [...VOWELS.a, [2900, 320, 6]], hp: [120, 1], lp: [5000, 2], maxF: 6500, attack: { t: 0.45, tau: 0.06, bright: 0.1 },
  vib: { rate: 5.6, depth: 0.009, delay: 0.22 }, shimmer: 0.04, noise: [{ level: 0.02, filt: () => [['bandpass', 2600, 0.8]], pulse: 0.6 }],
};

// Woodwinds.
const FLUTE = {
  partials: (n, fr, f0) => { const lo = [0, 1, 0.7, 0.36, 0.2, 0.1, 0.05], hi = [0, 1, 0.3, 0.12, 0.05, 0.02, 0.008], w = clamp((f0 - 350) / 400, 0, 1); return (lo[n] || 0) * (1 - w) + (hi[n] || 0) * w; },
  maxN: 6, attack: { t: 0.18, tau: 0.035 }, chiff: { harm: [2, 3], amount: 0.25, t: 0.015 },
  noise: [{ level: 0.05, filt: (f) => [['bandpass', f * 2, 2]], pulse: 0.5 }, { level: 0.03, filt: () => [['highpass', 3000, 0.7]] }],
};
const PICCOLO = { partials: table([0, 1, 0.18, 0.06, 0.02]), maxN: 4, attack: { t: 0.14, tau: 0.025 }, chiff: { harm: [2], amount: 0.12, t: 0.01 }, noise: [{ level: 0.04, filt: () => [['highpass', 3000, 0.7]] }, { level: 0.03, filt: (f) => [['bandpass', f, 6]] }] };
const CLARINET = {
  partials: (n, fr) => { const ek = fr < 1100 ? 0.07 : fr < 2600 ? 0.07 + (0.55 * (fr - 1100)) / 1500 : 0.62; return (n % 2 ? 1 : ek) / n ** 0.5; },
  hp: [120, 1], lp: [2300, 2], attack: { t: 0.16, tau: 0.02, bright: 0.25 }, shimmer: 0.03,
  noise: [{ level: 0.02, filt: () => [['bandpass', 2800, 0.9]], burst: 3, btau: 0.008, pulse: 0.5 }],
};
const reedSpec = (body, hp, lp, o = {}) => ({ partials: power(o.p ?? 0.3), hp: [hp, 1], body, lp: [lp, 2], attack: { t: 0.16, tau: o.tau ?? 0.02, bright: 0.2 }, shimmer: 0.03, noise: [{ level: 0.012, filt: () => [['bandpass', 2500, 1]], burst: 2.5, btau: 0.008, pulse: 0.6 }] });
const OBOE = reedSpec([[1100, 450, 11], [2750, 900, 6], [4200, 1200, 2]], 500, 5200);
const ENGLISH_HORN = reedSpec([[950, 400, 10], [2300, 800, 5], [3600, 1000, 2]], 400, 4200);
const BASSOON = reedSpec([[470, 220, 10], [1150, 420, 6], [2050, 700, 3]], 70, 2700, { p: 0.35, tau: 0.025 });
const saxSpec = (body, lp, hp) => ({
  partials: power(0.45), hp: [hp, 1], body, lp: [lp, 1.6], attack: { t: 0.16, tau: 0.016, bright: 0.55, over: 0.1, peak: 0.03 }, shimmer: 0.04,
  noise: [{ level: 0.045, filt: () => [['bandpass', 1800, 0.7]], burst: 2, btau: 0.012, pulse: 0.7 }],
});

// Brass: the lips buzz every harmonic; the bell lets the low ones through and the louder the note, the brighter.
const brassSpec = (o) => ({
  partials: () => 1, hp: [o.hp, o.hpo ?? 1], body: o.body, lp: [o.lp, o.lo ?? 2], maxF: 11000, maxN: 60,
  attack: { t: 0.15, tau: o.tau, bright: o.bright, over: o.over ?? 0.1, peak: o.tau * 1.6 },
  noise: [{ level: o.noise ?? 0.012, filt: () => [['highpass', 1800, 0.7]], burst: 3, btau: 0.008, pulse: 0.8 }],
});

// Flutes, whistles and ocarinas: nearly pure tones with breath.
const OCARINA = (h, hiss) => ({
  partials: table(h), maxN: h.length - 1, attack: { t: 0.16, tau: 0.026, over: 0.03, peak: 0.05 }, chiff: { harm: [2, 3], amount: 0.1, t: 0.012 },
  noise: [{ level: 0.05, filt: (f) => [['bandpass', f, 9]] }, { level: hiss, filt: () => [['highpass', 2500, 0.7], ['lowpass', 9000, 0.7]], burst: 2.5, btau: 0.015 }],
});
const RECORDER = (h) => ({
  partials: table(h), maxN: h.length - 1, attack: { t: 0.14, tau: 0.014 }, chiff: { harm: [2, 3, 4], amount: 0.35, t: 0.009 },
  noise: [{ level: 0.03, filt: (f) => [['bandpass', f * 2, 3]], pulse: 0.4 }, { level: 0.02, filt: () => [['highpass', 3500, 0.7]] }],
});
const WHISTLE = { partials: table([0, 1, 0.3, 0.13, 0.05, 0.02]), maxN: 5, attack: { t: 0.12, tau: 0.012 }, chiff: { harm: [2, 3], amount: 0.28, t: 0.008 }, noise: [{ level: 0.045, filt: (f) => [['bandpass', f * 3, 2]], pulse: 0.5 }, { level: 0.02, filt: () => [['highpass', 4000, 0.7]] }] };
const PANFLUTE = { partials: table([0, 1, 0.02, 0.15, 0.01, 0.05, 0, 0.02]), maxN: 7, attack: { t: 0.2, tau: 0.035 }, noise: [{ level: 0.11, filt: (f) => [['bandpass', f, 5]], pulse: 0.3 }, { level: 0.05, filt: () => [['highpass', 1500, 0.7], ['lowpass', 8000, 0.7]], burst: 3, btau: 0.03 }] };
const BAMBOO = { partials: table([0, 1, 0.25, 0.1, 0.04, 0.02]), maxN: 5, attack: { t: 0.2, tau: 0.04 }, noise: [{ level: 0.09, filt: (f) => [['bandpass', f, 4]], burst: 2, btau: 0.04 }, { level: 0.05, filt: () => [['bandpass', 2000, 0.6]], burst: 2, btau: 0.04 }] };

// Free reeds and organ pipes.
const HARMONICA = { phases: true, partials: power(0.5), hp: [220, 1], body: [[1250, 650, 6], [2700, 1000, 4]], lp: [4800, 2], attack: { t: 0.12, tau: 0.012, bright: 0.3 }, shimmer: 0.05, noise: [{ level: 0.02, filt: () => [['bandpass', 2500, 0.7]], pulse: 0.5 }] };
const ACCORDION = { phases: true, partials: power(0.4), hp: [180, 1], body: [[1600, 1000, 4]], lp: [4200, 1.5], attack: { t: 0.14, tau: 0.018 }, voices: [{}, { beat: 3.6, gain: 0.85 }, { beat: -3.2, gain: 0.7 }], noise: [{ level: 0.01, filt: () => [['bandpass', 3000, 0.7]] }] };
const CHURCH_ORGAN = {
  phases: true, partials: (n) => (n <= 14 ? 1 / n ** 1.15 : 0), maxN: 14, attack: { t: 0.16, tau: 0.035 }, chiff: { harm: [2, 3, 4], amount: 0.18, t: 0.018 },
  voices: [{}, { mult: 2, beat: 0.6, partials: (n) => (n <= 8 ? 0.5 / n ** 1.3 : 0) }, { mult: 4, beat: -0.8, partials: (n) => (n <= 5 ? 0.28 / n ** 1.5 : 0) }, { mult: 3, beat: 0.45, partials: (n) => (n <= 4 ? 0.16 / n ** 1.6 : 0) }],
  noise: [{ level: 0.008, filt: () => [['bandpass', 1500, 0.6]] }],
};

/**
 * Sustained instruments: render(m) → { data, start, end }; gain; release (seconds after a note ends); bright: [base,
 * velocity] × f for a low-pass (softer notes are darker); vib: live vibrato [rate Hz, cents, delay s, tremolo];
 * scoop: [cents, seconds] to slide up into each note.
 */
export const SUSTAIN = {
  flute: { render: (m) => renderSustain(m, FLUTE), gain: 1, release: 0.1, vib: [5.2, 9, 0.3, 0.06] },
  piccolo: { render: (m) => renderSustain(m, PICCOLO), gain: 0.85, release: 0.08, vib: [5.6, 10, 0.25, 0.05] },
  clarinet: { render: (m) => renderSustain(m, CLARINET), gain: 1, release: 0.06, bright: [4, 20], vib: [5, 3, 0.45] },
  oboe: { render: (m) => renderSustain(m, OBOE), gain: 0.72, release: 0.06, bright: [5, 20], vib: [5.2, 10, 0.3] },
  englishhorn: { render: (m) => renderSustain(m, ENGLISH_HORN), gain: 0.9, release: 0.07, bright: [5, 20], vib: [5, 9, 0.32] },
  bassoon: { render: (m) => renderSustain(m, BASSOON), gain: 1, release: 0.08, bright: [5, 20], vib: [5, 7, 0.35] },
  sopranosax: { render: (m) => renderSustain(m, saxSpec([[720, 350, 6], [1900, 700, 8], [3300, 1000, 3]], 4200, 220)), gain: 0.9, release: 0.08, bright: [4, 22], vib: [5.6, 14, 0.35], scoop: [30, 0.05] },
  altosax: { render: (m) => renderSustain(m, saxSpec([[560, 300, 6], [1500, 650, 9], [2800, 1000, 3]], 3400, 160)), gain: 0.95, release: 0.08, bright: [4, 22], vib: [5.6, 14, 0.35], scoop: [30, 0.05] },
  tenorsax: { render: (m) => renderSustain(m, saxSpec([[380, 220, 6], [1080, 450, 9], [2300, 900, 4]], 2700, 110)), gain: 1, release: 0.09, bright: [4, 22], vib: [5.4, 15, 0.35], scoop: [30, 0.06] },
  barisax: { render: (m) => renderSustain(m, saxSpec([[260, 160, 6], [780, 350, 8], [1800, 700, 3]], 2000, 60)), gain: 1.05, release: 0.1, bright: [4, 22], vib: [5.2, 12, 0.4], scoop: [25, 0.06] },
  trumpet: { render: (m) => renderSustain(m, brassSpec({ hp: 300, body: [[1250, 1400, 6]], lp: 2300, tau: 0.02, bright: 0.55, over: 0.12 })), gain: 0.9, release: 0.07, bright: [3, 24], vib: [5.5, 7, 0.4], scoop: [35, 0.045] },
  mutedtrumpet: { render: (m) => renderSustain(m, brassSpec({ hp: 900, hpo: 2, body: [[1800, 700, 12], [3600, 1200, 4]], lp: 4200, tau: 0.018, bright: 0.3, over: 0.05, noise: 0.02 })), gain: 0.78, release: 0.06, bright: [4, 20], vib: [5.6, 5, 0.4], scoop: [20, 0.04] },
  flugelhorn: { render: (m) => renderSustain(m, brassSpec({ hp: 200, body: [[800, 800, 4]], lp: 1100, lo: 2.2, tau: 0.03, bright: 0.35, over: 0.05 })), gain: 1, release: 0.09, bright: [3, 18], vib: [5.3, 8, 0.4], scoop: [25, 0.05] },
  trombone: { render: (m) => renderSustain(m, brassSpec({ hp: 120, body: [[620, 700, 6]], lp: 1000, tau: 0.028, bright: 0.6, over: 0.1 })), gain: 0.95, release: 0.09, bright: [3, 24], vib: [5.2, 6, 0.45], scoop: [25, 0.06] },
  horn: { render: (m) => renderSustain(m, brassSpec({ hp: 70, body: [[380, 400, 4]], lp: 620, lo: 2.5, tau: 0.04, bright: 0.4, over: 0.05, noise: 0.006 })), gain: 1.05, release: 0.15, bright: [3, 16], vib: [5, 4, 0.5] },
  tuba: { render: (m) => renderSustain(m, brassSpec({ hp: 35, body: [[230, 250, 4]], lp: 380, lo: 2.2, tau: 0.045, bright: 0.45, over: 0.06 })), gain: 1.1, release: 0.15, bright: [3, 16], vib: [4.8, 5, 0.5] },
  violin: { render: (m) => renderSustain(m, VIOLIN), gain: 0.95, release: 0.12, bright: [6, 24] },
  viola: { render: (m) => renderSustain(m, VIOLA), gain: 0.95, release: 0.13, bright: [6, 24] },
  cello: { render: (m) => renderSustain(m, CELLO), gain: 1, release: 0.15, bright: [6, 24] },
  contrabass: { render: (m) => renderSustain(m, CONTRABASS), gain: 0.95, release: 0.16, bright: [6, 24] },
  choir: { render: (m) => renderSustain(m, choirSpec('a')), gain: 1, release: 0.35 },
  oohchoir: { render: (m) => renderSustain(m, choirSpec('u')), gain: 0.95, release: 0.35 },
  voice: { render: (m) => renderSustain(m, SOLO_VOICE), gain: 0.95, release: 0.25 },
  ocarina: { render: (m) => renderSustain(m, OCARINA([0, 1, 0.045, 0.024, 0.009, 0.004], 0.025)), gain: 0.9, release: 0.06, vib: [5.2, 7, 0.32, 0.06] },
  sopranoocarina: { render: (m) => renderSustain(m, OCARINA([0, 1, 0.06, 0.03, 0.012], 0.035)), gain: 0.8, release: 0.05, vib: [5.4, 7, 0.3, 0.06] },
  bassocarina: { render: (m) => renderSustain(m, OCARINA([0, 1, 0.09, 0.05, 0.02, 0.01], 0.02)), gain: 1, release: 0.08, vib: [5, 7, 0.35, 0.06] },
  recorder: { render: (m) => renderSustain(m, RECORDER([0, 1, 0.22, 0.12, 0.05, 0.03, 0.015])), gain: 0.85, release: 0.04, vib: [4.8, 3, 0.45] },
  altorecorder: { render: (m) => renderSustain(m, RECORDER([0, 1, 0.18, 0.1, 0.04, 0.02])), gain: 0.9, release: 0.05, vib: [4.8, 3, 0.45] },
  tinwhistle: { render: (m) => renderSustain(m, WHISTLE), gain: 0.8, release: 0.035, vib: [5.6, 6, 0.38, 0.03] },
  panflute: { render: (m) => renderSustain(m, PANFLUTE), gain: 0.95, release: 0.12, vib: [5, 10, 0.3, 0.1] },
  bambooflute: { render: (m) => renderSustain(m, BAMBOO), gain: 0.95, release: 0.12, vib: [5.4, 14, 0.25, 0.12], scoop: [40, 0.09] },
  harmonica: { render: (m) => renderSustain(m, HARMONICA), gain: 0.85, release: 0.05, bright: [4, 20], vib: [5.8, 8, 0.3, 0.12], scoop: [30, 0.06] },
  accordion: { render: (m) => renderSustain(m, ACCORDION), gain: 0.8, release: 0.06, bright: [5, 20] },
  churchorgan: { render: (m) => renderSustain(m, CHURCH_ORGAN), gain: 0.9, release: 0.25 },
};
