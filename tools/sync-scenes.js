// Test recordings with known answers for sound sync (tools/test-sync.mjs): the same performance heard by a sound
// recorder (a close, clean microphone) and by a camera (across the room: echo, a different tone, noise, automatic
// gain, its own sample rate and a clock that may drift). The truth for every scene: rec time = (1 + drift) * cam time
// + offset. Plain JavaScript (no page needed), deterministic for a given seed.

export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function biquad(type, sr, f, q, gainDb = 0) {
  const w = (2 * Math.PI * f) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; } // peaking
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}
function filt(x, k) { const { b0, b1, b2, a1, a2 } = k; let z1 = 0, z2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + z1; z1 = b1 * v - a1 * o + z2; z2 = b2 * v - a2 * o; x[i] = o; } return x; }

/** A speech-like performance: syllables (buzzy vowels through formants, hissy consonants), words, pauses, steps. */
export function speech(seconds, sr = 48000, seed = 1, { voice = 0, vary = 0 } = {}) {
  // vary: the same lines delivered again (another take): same syllables, slightly different timing and level
  const R = rng(seed), J = rng(seed * 7919 + vary * 104729), jt = (x) => (vary ? x * (0.8 + 0.4 * J()) : x), out = new Float32Array(Math.round(seconds * sr));
  const f0base = [120, 210, 160, 95][voice % 4];
  let t = 0.3 + R() * 0.4;
  while (t < seconds - 0.5) {
    const words = 2 + Math.floor(R() * 7);
    for (let w = 0; w < words && t < seconds - 0.5; w++) {
      const syl = 1 + Math.floor(R() * 3);
      for (let s = 0; s < syl; s++) {
        if (R() < 0.45) { // a consonant: a burst of filtered noise
          const d = 0.025 + R() * 0.07, n = Math.round(d * sr), i0 = Math.round(t * sr), buf = new Float32Array(n);
          for (let i = 0; i < n; i++) buf[i] = (R() * 2 - 1) * Math.sin((Math.PI * i) / n);
          filt(buf, biquad('bp', sr, 2200 + R() * 4500, 1.5)); const g = 0.15 + R() * 0.25;
          for (let i = 0; i < n && i0 + i < out.length; i++) out[i0 + i] += g * buf[i];
          t += d * 0.8;
        }
        const d = 0.08 + R() * 0.22, n = Math.round(d * sr), i0 = Math.round(t * sr), buf = new Float32Array(n);
        const f0 = f0base * (0.85 + R() * 0.3), glide = (R() - 0.5) * 0.25; let ph = 0;
        for (let i = 0; i < n; i++) { const f = f0 * (1 + glide * (i / n)) * (1 + 0.01 * Math.sin(i * 0.002)); ph += f / sr; if (ph >= 1) { ph -= 1; buf[i] = 1; } }
        filt(buf, biquad('lp', sr, 700, 0.6)); // the glottal pulse's soft roll-off
        const F = [300 + R() * 550, 900 + R() * 1500, 2400 + R() * 900], mix = new Float32Array(n);
        for (let k = 0; k < 3; k++) { const b = Float32Array.from(buf); filt(b, biquad('bp', sr, F[k], F[k] / 90)); const g = [1, 0.6, 0.3][k]; for (let i = 0; i < n; i++) mix[i] += g * b[i]; }
        const att = Math.round(0.015 * sr), rel = Math.round(0.04 * sr), amp = 3 + R() * 4;
        for (let i = 0; i < n && i0 + i < out.length; i++) { const e = Math.min(1, i / att, (n - i) / rel); out[i0 + i] += amp * e * mix[i]; }
        t += jt(d) + jt(0.02 + R() * 0.08);
      }
      t += jt(0.06 + R() * 0.16);
      if (R() < 0.08) { // a footstep
        const n = Math.round(0.09 * sr), i0 = Math.round(t * sr), f = 60 + R() * 60, g = 0.3 + R() * 0.4;
        for (let i = 0; i < n && i0 + i < out.length; i++) out[i0 + i] += g * Math.sin((2 * Math.PI * f * i) / sr) * Math.exp(-i / (0.02 * sr));
      }
    }
    t += jt(0.35 + R() * 0.8);
  }
  let pk = 0; for (let i = 0; i < out.length; i++) pk = Math.max(pk, Math.abs(out[i]));
  const k = pk > 0 ? 0.5 / pk : 1; for (let i = 0; i < out.length; i++) out[i] *= k;
  return out;
}

/** Rhythmic music: a steady beat with chords and a bass line that change every bar. */
export function music(seconds, sr = 48000, seed = 1, bpm = 120) {
  const R = rng(seed), out = new Float32Array(Math.round(seconds * sr)), beat = 60 / bpm;
  for (let b = 0; b * beat < seconds - 0.3; b++) {
    const i0 = Math.round(b * beat * sr);
    const kick = b % 2 === 0, n = Math.round(0.12 * sr);
    for (let i = 0; i < n && i0 + i < out.length; i++) { const e = Math.exp(-i / (0.03 * sr)); out[i0 + i] += (kick ? 0.8 * Math.sin(2 * Math.PI * (55 + 80 * e) * (i / sr)) : 0.3 * (R() * 2 - 1)) * e; }
    if (b % 4 === 0) { // a chord for the bar
      const root = 110 * Math.pow(2, Math.floor(R() * 12) / 12), m = Math.round(4 * beat * sr);
      for (const r of [1, 1.26, 1.5, 2]) for (let i = 0; i < m && i0 + i < out.length; i++) out[i0 + i] += 0.06 * Math.sin(2 * Math.PI * root * r * (i / sr)) * Math.min(1, i / 2000) * Math.exp(-i / (1.5 * sr));
    }
  }
  return out;
}

/** Room tone: soft filtered noise. */
export function roomTone(n, sr, seed, level) {
  const R = rng(seed), x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = R() * 2 - 1;
  filt(x, biquad('lp', sr, 1200, 0.7)); for (let i = 0; i < n; i++) x[i] *= level * 3;
  return x;
}

/** A room's echo (Schroeder reverb) for a sound heard from across the room. */
function reverb(x, sr, rt60, wet) {
  const combs = [0.0297, 0.0371, 0.0411, 0.0437].map((d) => ({ n: Math.round(d * sr), g: Math.pow(10, (-3 * d) / rt60) }));
  const out = new Float32Array(x.length);
  for (const c of combs) { const buf = new Float32Array(c.n); let p = 0; for (let i = 0; i < x.length; i++) { const y = buf[p]; buf[p] = x[i] + c.g * y; out[i] += y * 0.25; p = (p + 1) % c.n; } }
  for (const d of [0.005, 0.0017]) { const n = Math.round(d * sr), buf = new Float32Array(n); let p = 0; for (let i = 0; i < out.length; i++) { const z = buf[p], v = out[i] + 0.7 * z; buf[p] = v; out[i] = z - 0.7 * v; p = (p + 1) % n; } }
  for (let i = 0; i < x.length; i++) out[i] = x[i] + wet * out[i];
  return out;
}
const at = (s, pos) => { const i = Math.floor(pos); if (i < 0 || i + 1 >= s.length) return 0; const f = pos - i; return s[i] + (s[i + 1] - s[i]) * f; };

/**
 * One scene. The performance (src) is written into the recorder file from recStart, and the camera hears it from
 * the room for camSeconds, starting at camAt seconds of the performance, with its own clock (drift) and rate.
 * Returns { rec, recRate, cam, camRate, truth: { offset, drift } } with rec time = (1 + drift) * cam time + offset.
 */
export function scene({ seed = 1, kind = 'speech', perf = 60, recStart = 5, recTail = 5, camAt = 10, camSeconds = 30, camRate = 48000, recRate = 48000,
  drift = 0, rt60 = 0.35, wet = 0.6, snr = 20, agc = 4, recBefore = null, recAfter = null, camSilent = false, camOther = false, takes = false, omitTake = false, camNoise = false, quiet = null } = {}) {
  const SR = 48000;
  const src = kind === 'music' ? music(perf, SR, seed) : speech(perf, SR, seed, { vary: takes ? 2 : 0 });
  if (quiet) src.fill(0, Math.round(quiet[0] * SR), Math.round(quiet[1] * SR)); // a long pause: nobody talks from quiet[0] to quiet[1]
  // The recorder: close and clean (a touch of presence), with room tone, maybe other takes before and after.
  // other takes of the same lines before and after (takes: true), or other talk
  const pre = recBefore ? (takes ? speech(recBefore, SR, seed, { vary: 1 }) : speech(recBefore, SR, seed + 101, { voice: 1 })) : null;
  const post = recAfter ? (takes ? speech(recAfter, SR, seed, { vary: 3 }) : speech(recAfter, SR, seed + 202, { voice: 2 })) : null;
  const preLen = pre ? pre.length : 0, recLen = Math.round((preLen / SR + recStart + perf + recTail + (post ? post.length / SR : 0)) * recRate);
  const rec = roomTone(recLen, recRate, seed + 7, 0.002);
  const startS = preLen / SR + recStart; // where the performance starts in the recorder (seconds)
  const put = (x, from) => { for (let i = 0; i < rec.length; i++) { const p = (i / recRate - from) * SR; if (p >= 0 && p < x.length - 1) rec[i] += at(x, p); } };
  if (pre) put(pre, 0); if (!omitTake) put(src, startS); if (post) put(post, startS + perf + recTail); // omitTake: the camera's take is not in this file
  filt(rec, biquad('hp', recRate, 80, 0.7)); filt(rec, biquad('pk', recRate, 4000, 1, 3));
  // The camera: the same performance from across the room, its own clock: perf time heard at camera time u is
  // camAt + u * (1 + drift), so rec time = startS + camAt + (1 + drift) * u.
  const n = Math.round(camSeconds * camRate); let cam = new Float32Array(n);
  const other = camOther ? speech(camSeconds + 2, SR, seed + 999, { voice: 3 }) : null;
  for (let i = 0; i < n; i++) { const u = i / camRate; cam[i] = other ? at(other, u * SR) : at(src, (camAt + u * (1 + drift)) * SR); }
  if (!other && wet > 0) cam = reverb(cam, camRate, rt60, wet);
  filt(cam, biquad('hp', camRate, 160, 0.7)); filt(cam, biquad('lp', camRate, 6500, 0.7)); filt(cam, biquad('pk', camRate, 2800, 1.2, 5));
  let p = 0; for (let i = 0; i < n; i++) p += cam[i] * cam[i]; p = Math.sqrt(p / Math.max(1, n));
  const noise = roomTone(n, camRate, seed + 13, 1); let pn = 0; for (let i = 0; i < n; i++) pn += noise[i] * noise[i]; pn = Math.sqrt(pn / n);
  const k = (p / Math.pow(10, snr / 20)) / (pn || 1);
  for (let i = 0; i < n; i++) { const u = i / camRate, g = Math.pow(10, (agc * Math.sin(u * 0.9) + 0.5 * agc * Math.sin(u * 2.7 + 1)) / 20); cam[i] = (cam[i] * g + noise[i] * k) * 0.8; }
  if (camSilent) cam.fill(0);
  if (camNoise) for (let i = 0; i < n; i++) cam[i] = noise[i] * 0.02; // only the room's hum and hiss
  return { rec, recRate, cam, camRate, truth: { offset: startS + camAt, drift } };
}
