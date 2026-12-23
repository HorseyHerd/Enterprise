// Instruments and drum kits for Enterprise Music. Everything is synthesized on this computer, so there is
// nothing to download. Struck and plucked instruments (piano, guitars, bells…) are rendered once per note
// with physical-model and additive synthesis and then cached; winds, brass, bowed strings and voices are
// rendered as an attack plus a seamless loop (sustain.js); synths and the section sounds are live Web Audio
// voices. Every function takes any BaseAudioContext, so playback and export sound the same.
import { midiFreq } from './theory.js';
import { SUSTAIN } from './sustain.js';

const SR = 44100;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// written: semitones from sounding pitch to written pitch in sheet music (B♭ trumpet +2, guitar +12…).
// tab: how a part can be shown as tablature or fingering charts (see notation.js).
const GUITAR_TAB = { kind: 'frets', strings: [64, 59, 55, 50, 45, 40], frets: 22 };
const BASS_TAB = { kind: 'frets', strings: [43, 38, 33, 28], frets: 24 };
export const INSTRUMENTS = [
  { id: 'piano', name: 'Grand piano', group: 'Keys', icon: 'piano', range: [21, 108], clef: 'grand' },
  { id: 'honkytonk', name: 'Honky-tonk piano', group: 'Keys', icon: 'piano', range: [21, 108], clef: 'grand' },
  { id: 'epiano', name: 'Electric piano', group: 'Keys', icon: 'keyboard-music', range: [28, 103], clef: 'grand' },
  { id: 'harpsichord', name: 'Harpsichord', group: 'Keys', icon: 'keyboard-music', range: [29, 89], clef: 'grand' },
  { id: 'clavinet', name: 'Clavinet', group: 'Keys', icon: 'keyboard', range: [29, 89], clef: 'grand' },
  { id: 'organ', name: 'Organ', group: 'Keys', icon: 'keyboard-music', range: [36, 96], clef: 'grand' },
  { id: 'churchorgan', name: 'Church organ', group: 'Keys', icon: 'castle', range: [36, 96], clef: 'grand' },
  { id: 'accordion', name: 'Accordion', group: 'Keys', icon: 'keyboard', range: [41, 93] },
  { id: 'guitar', name: 'Acoustic guitar', group: 'Guitars', icon: 'guitar', range: [40, 84], written: 12, tab: { ...GUITAR_TAB, frets: 20 } },
  { id: 'nylonguitar', name: 'Classical guitar', group: 'Guitars', icon: 'guitar', range: [40, 83], written: 12, tab: { ...GUITAR_TAB, frets: 19 } },
  { id: 'twelvestring', name: '12-string guitar', group: 'Guitars', icon: 'guitar', range: [40, 82], written: 12, tab: { ...GUITAR_TAB, frets: 18 } },
  { id: 'jazzguitar', name: 'Jazz guitar', group: 'Guitars', icon: 'guitar', range: [40, 86], written: 12, tab: GUITAR_TAB },
  { id: 'eguitar', name: 'Electric guitar', group: 'Guitars', icon: 'guitar', range: [40, 88], written: 12, tab: { ...GUITAR_TAB, frets: 24 } },
  { id: 'mutedguitar', name: 'Muted guitar', group: 'Guitars', icon: 'guitar', range: [40, 84], written: 12, tab: GUITAR_TAB },
  { id: 'crunchguitar', name: 'Crunch guitar', group: 'Guitars', icon: 'guitar', range: [40, 88], written: 12, tab: { ...GUITAR_TAB, frets: 24 } },
  { id: 'rockguitar', name: 'Rock guitar', group: 'Guitars', icon: 'guitar', range: [40, 88], written: 12, tab: { ...GUITAR_TAB, frets: 24 } },
  { id: 'heavyguitar', name: 'Heavy guitar', group: 'Guitars', icon: 'guitar', range: [40, 88], written: 12, tab: { ...GUITAR_TAB, frets: 24 } },
  { id: 'banjo', name: 'Banjo', group: 'Guitars', icon: 'guitar', range: [50, 84], written: 12, tab: { kind: 'frets', strings: [62, 59, 55, 50, 67], frets: 22, short: 4 } },
  { id: 'mandolin', name: 'Mandolin', group: 'Guitars', icon: 'guitar', range: [55, 88], tab: { kind: 'frets', strings: [76, 69, 62, 55], frets: 20 } },
  { id: 'ukulele', name: 'Ukulele', group: 'Guitars', icon: 'guitar', range: [60, 81], tab: { kind: 'frets', strings: [69, 64, 60, 67], frets: 15 } },
  { id: 'bass', name: 'Bass guitar', group: 'Basses', icon: 'guitar', range: [28, 67], bass: true, written: 12, tab: BASS_TAB },
  { id: 'fretlessbass', name: 'Fretless bass', group: 'Basses', icon: 'guitar', range: [28, 67], bass: true, written: 12, tab: BASS_TAB },
  { id: 'slapbass', name: 'Slap bass', group: 'Basses', icon: 'guitar', range: [28, 67], bass: true, written: 12, tab: BASS_TAB },
  { id: 'uprightbass', name: 'Upright bass', group: 'Basses', icon: 'guitar', range: [28, 62], bass: true, written: 12, tab: { ...BASS_TAB, frets: 19 } },
  { id: 'synthbass', name: 'Synth bass', group: 'Basses', icon: 'audio-waveform', range: [24, 60], bass: true },
  { id: 'subbass', name: 'Sub bass', group: 'Basses', icon: 'speaker', range: [24, 55], bass: true },
  { id: 'acidbass', name: 'Acid bass', group: 'Basses', icon: 'zap', range: [24, 60], bass: true },
  { id: 'bass808', name: '808 bass', group: 'Basses', icon: 'speaker', range: [24, 55], bass: true },
  { id: 'strings', name: 'String section', group: 'Strings', icon: 'audio-lines', range: [36, 100], clef: 'grand' },
  { id: 'violin', name: 'Violin', group: 'Strings', icon: 'audio-lines', range: [55, 100] },
  { id: 'viola', name: 'Viola', group: 'Strings', icon: 'audio-lines', range: [48, 88], clef: 'alto' },
  { id: 'cello', name: 'Cello', group: 'Strings', icon: 'audio-lines', range: [36, 81], clef: 'bass' },
  { id: 'contrabass', name: 'Double bass (bowed)', group: 'Strings', icon: 'audio-lines', range: [28, 67], bass: true, written: 12, clef: 'bass' },
  { id: 'pizzicato', name: 'Pizzicato strings', group: 'Strings', icon: 'sparkle', range: [36, 96], clef: 'grand' },
  { id: 'harp', name: 'Harp', group: 'Strings', icon: 'feather', range: [24, 103], clef: 'grand' },
  { id: 'trumpet', name: 'Trumpet', group: 'Brass', icon: 'megaphone', range: [52, 84], written: 2, tab: { kind: 'valves' } },
  { id: 'mutedtrumpet', name: 'Muted trumpet', group: 'Brass', icon: 'megaphone', range: [52, 82], written: 2, tab: { kind: 'valves' } },
  { id: 'flugelhorn', name: 'Flugelhorn', group: 'Brass', icon: 'megaphone', range: [52, 82], written: 2, tab: { kind: 'valves' } },
  { id: 'trombone', name: 'Trombone', group: 'Brass', icon: 'megaphone', range: [40, 77], clef: 'bass', tab: { kind: 'slide' } },
  { id: 'horn', name: 'French horn', group: 'Brass', icon: 'megaphone', range: [34, 77], written: 7 },
  { id: 'tuba', name: 'Tuba', group: 'Brass', icon: 'megaphone', range: [26, 65], bass: true, clef: 'bass' },
  { id: 'brass', name: 'Brass section', group: 'Brass', icon: 'flame', range: [34, 82], clef: 'grand' },
  { id: 'piccolo', name: 'Piccolo', group: 'Woodwinds', icon: 'wind', range: [74, 108], written: -12, tab: { kind: 'fingers', chart: 'flute', low: 74 } },
  { id: 'flute', name: 'Flute', group: 'Woodwinds', icon: 'wind', range: [60, 96], tab: { kind: 'fingers', chart: 'flute', low: 60 } },
  { id: 'clarinet', name: 'Clarinet', group: 'Woodwinds', icon: 'music-2', range: [50, 94], written: 2 },
  { id: 'oboe', name: 'Oboe', group: 'Woodwinds', icon: 'music-2', range: [58, 91] },
  { id: 'englishhorn', name: 'English horn', group: 'Woodwinds', icon: 'music-2', range: [52, 84], written: 7 },
  { id: 'bassoon', name: 'Bassoon', group: 'Woodwinds', icon: 'music-2', range: [34, 75], clef: 'bass' },
  { id: 'sopranosax', name: 'Soprano sax', group: 'Woodwinds', icon: 'music', range: [56, 87], written: 2 },
  { id: 'altosax', name: 'Alto sax', group: 'Woodwinds', icon: 'music', range: [49, 80], written: 9 },
  { id: 'tenorsax', name: 'Tenor sax', group: 'Woodwinds', icon: 'music', range: [44, 75], written: 14 },
  { id: 'barisax', name: 'Baritone sax', group: 'Woodwinds', icon: 'music', range: [36, 68], written: 21 },
  { id: 'ocarina', name: 'Ocarina (alto C)', group: 'Ocarinas and folk winds', icon: 'droplet', range: [69, 89], tab: { kind: 'fingers', chart: 'ocarina', low: 69 } },
  { id: 'sopranoocarina', name: 'Soprano ocarina (C)', group: 'Ocarinas and folk winds', icon: 'droplet', range: [81, 101], written: -12, tab: { kind: 'fingers', chart: 'ocarina', low: 81 } },
  { id: 'bassocarina', name: 'Bass ocarina (C)', group: 'Ocarinas and folk winds', icon: 'droplet', range: [57, 77], written: 12, tab: { kind: 'fingers', chart: 'ocarina', low: 57 } },
  { id: 'recorder', name: 'Recorder (soprano)', group: 'Ocarinas and folk winds', icon: 'wind', range: [72, 96], written: -12, tab: { kind: 'fingers', chart: 'recorder', low: 72 } },
  { id: 'altorecorder', name: 'Alto recorder', group: 'Ocarinas and folk winds', icon: 'wind', range: [65, 89], tab: { kind: 'fingers', chart: 'recorder', low: 65 } },
  { id: 'tinwhistle', name: 'Tin whistle (D)', group: 'Ocarinas and folk winds', icon: 'wind', range: [74, 98], written: -12, tab: { kind: 'fingers', chart: 'whistle', low: 74 } },
  { id: 'panflute', name: 'Pan flute', group: 'Ocarinas and folk winds', icon: 'wind', range: [60, 96] },
  { id: 'harmonica', name: 'Harmonica (C)', group: 'Ocarinas and folk winds', icon: 'grip-horizontal', range: [60, 96], tab: { kind: 'harmonica' } },
  { id: 'choir', name: 'Choir (aah)', group: 'Voices', icon: 'users', range: [43, 84], clef: 'grand' },
  { id: 'oohchoir', name: 'Choir (ooh)', group: 'Voices', icon: 'users', range: [43, 84], clef: 'grand' },
  { id: 'voice', name: 'Solo voice', group: 'Voices', icon: 'mic', range: [48, 81] },
  { id: 'bells', name: 'Bells', group: 'Mallets and percussion', icon: 'bell', range: [48, 96] },
  { id: 'tubularbells', name: 'Tubular bells', group: 'Mallets and percussion', icon: 'bell', range: [60, 77] },
  { id: 'glockenspiel', name: 'Glockenspiel', group: 'Mallets and percussion', icon: 'sparkles', range: [79, 108], written: -24 },
  { id: 'celesta', name: 'Celesta', group: 'Mallets and percussion', icon: 'sparkle', range: [60, 108], written: -12 },
  { id: 'musicbox', name: 'Music box', group: 'Mallets and percussion', icon: 'gem', range: [60, 103] },
  { id: 'xylophone', name: 'Xylophone', group: 'Mallets and percussion', icon: 'hexagon', range: [65, 108], written: -12 },
  { id: 'marimba', name: 'Marimba', group: 'Mallets and percussion', icon: 'hexagon', range: [45, 96], clef: 'grand' },
  { id: 'vibes', name: 'Vibraphone', group: 'Mallets and percussion', icon: 'circle-dot', range: [53, 89] },
  { id: 'timpani', name: 'Timpani', group: 'Mallets and percussion', icon: 'drum', range: [38, 60], bass: true, clef: 'bass' },
  { id: 'steeldrum', name: 'Steel drum', group: 'World', icon: 'sun', range: [55, 89] },
  { id: 'kalimba', name: 'Kalimba', group: 'World', icon: 'hand', range: [60, 88] },
  { id: 'sitar', name: 'Sitar', group: 'World', icon: 'guitar', range: [48, 84] },
  { id: 'koto', name: 'Koto', group: 'World', icon: 'feather', range: [48, 89] },
  { id: 'bambooflute', name: 'Bamboo flute', group: 'World', icon: 'wind', range: [62, 91] },
  { id: 'pad', name: 'Warm pad', group: 'Synths', icon: 'cloud', range: [24, 96], clef: 'grand' },
  { id: 'lead', name: 'Synth lead', group: 'Synths', icon: 'zap', range: [36, 96] },
  { id: 'supersaw', name: 'Super saw', group: 'Synths', icon: 'waves', range: [36, 96], clef: 'grand' },
  { id: 'squarelead', name: 'Square lead', group: 'Synths', icon: 'audio-waveform', range: [36, 96] },
  { id: 'pluck', name: 'Pluck', group: 'Synths', icon: 'sparkles', range: [36, 96] },
  { id: 'retro', name: 'Retro game (8-bit)', group: 'Synths', icon: 'gamepad-2', range: [36, 96] },
];
export const instrumentById = (id) => INSTRUMENTS.find((i) => i.id === id) || INSTRUMENTS[0];
export const INSTRUMENT_GROUPS = [...new Set(INSTRUMENTS.map((i) => i.group))];
/** A comfortable note to try an instrument with (a C inside its range). */
export function homeNote(inst) {
  const [lo, hi] = inst.range; let m = inst.bass ? 36 : 60;
  while (m < lo) m += 12; while (m + 12 > hi && m - 12 >= lo) m -= 12; return m;
}

/* ================= Rendered (sampled) instruments ================= */
function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 * 2 - 1; }; }
/** Adds A·r^n·sin(ωn+φ) (a decaying sine) with a two-multiply recurrence. tau = time constant in seconds. */
function addPartial(out, f, amp, tau, phase = 0) {
  if (f >= SR * 0.46 || f <= 0 || amp < 1e-6) return;
  const w = (2 * Math.PI * f) / SR, r = Math.exp(-1 / (tau * SR)), c = 2 * r * Math.cos(w), r2 = r * r;
  const n = Math.min(out.length, Math.ceil(tau * SR * Math.log(amp / 1e-6)));
  let a = amp * Math.sin(phase), b = amp * r * Math.sin(w + phase);
  if (n > 0) out[0] += a; if (n > 1) out[1] += b;
  for (let i = 2; i < n; i++) { const y = c * b - r2 * a; out[i] += y; a = b; b = y; }
}
function biquad(x, type, f, q = 0.707, gainDb = 0) { // RBJ cookbook, in place
  const w = (2 * Math.PI * Math.min(f, SR * 0.45)) / SR, cw = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; } // peaking
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = x[i]; const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  return x;
}
function finish(out, { peak = 0.45, attackMs = 1.5, fadeMs = 60 } = {}) {
  let p = 0; for (let i = 0; i < out.length; i++) { const a = Math.abs(out[i]); if (a > p) p = a; }
  const k = p > 0 ? peak / p : 1; const na = Math.round((SR * attackMs) / 1000), nf = Math.min(out.length, Math.round((SR * fadeMs) / 1000));
  for (let i = 0; i < out.length; i++) out[i] *= k;
  for (let i = 0; i < na && i < out.length; i++) out[i] *= i / na;
  for (let i = 0; i < nf; i++) out[out.length - 1 - i] *= i / nf;
  return out;
}

function renderPiano(m, o = {}) {
  const f0 = midiFreq(m), rnd = rng(m + 11);
  const tFund = clamp(14 * 2 ** (-(m - 21) / 22), 0.7, 14); // seconds to fade by 60 dB
  const out = new Float32Array(Math.round(SR * clamp(tFund * 0.7, 1.6, 6)));
  const B = clamp(0.00007 * 2 ** ((m - 60) / 14), 0.00002, 0.002); // string stiffness (inharmonicity)
  const tilt = clamp(0.6 + (m - 40) / 44, 0.6, 1.7), beta = 1 / 7.3; // hammer strikes 1/7 of the way along
  const nMax = Math.min(34, Math.floor(9000 / f0));
  for (let n = 1; n <= Math.max(1, nMax); n++) {
    const fn = n * f0 * Math.sqrt(1 + B * n * n); if (fn > 16000) break;
    let amp = (Math.abs(Math.sin(Math.PI * n * beta)) / (Math.PI * beta)) / n ** tilt; if (n === 1 && m < 36) amp *= 0.55;
    const t60 = tFund / (1 + 0.13 * (n - 1) + 0.004 * (n - 1) ** 2), tau = t60 / 6.9, det = (o.honky ? 0.0034 : 0.00035) * (1 + 0.3 * rnd());
    addPartial(out, fn * (1 - det), amp * (o.honky ? 0.5 : 0.62), o.honky ? tau / 1.6 : tau / 3.2, rnd() * Math.PI); // prompt sound
    addPartial(out, fn * (1 + det), amp * (o.honky ? 0.5 : 0.38), tau, rnd() * Math.PI); // aftersound (strings beating gently; out of tune on a honky-tonk)
  }
  const hl = Math.round(SR * 0.012); let lp = 0; const kc = clamp((f0 * 8) / SR, 0.05, 0.6); // hammer knock
  for (let i = 0; i < hl; i++) { lp += (rnd() - lp) * kc; out[i] += lp * 0.08 * (1 - i / hl) ** 2; }
  return finish(out, { peak: 0.42 });
}
function renderEPiano(m) {
  const f = midiFreq(m), T = clamp(2.8 * 2 ** (-(m - 60) / 30), 0.7, 4.5), len = Math.round(SR * Math.min(T * 1.1, 5)), out = new Float32Array(len);
  const tine = 14 * f < 17000; const w = (2 * Math.PI * f) / SR;
  for (let i = 0; i < len; i++) {
    const t = i / SR, env = Math.exp((-t * 4.6) / T), idx = 1.7 * Math.exp(-t / 0.45) + 0.22;
    let y = Math.sin(w * i + idx * Math.sin(w * i)) * env;
    if (tine) y += 0.22 * Math.exp(-t / 0.25) * Math.sin(w * i + 2.4 * Math.exp(-t / 0.018) * Math.sin(14 * w * i));
    y += 0.08 * Math.sin(2 * w * i) * Math.exp((-t * 9) / T); out[i] = y;
  }
  return finish(out, { peak: 0.42, attackMs: 1 });
}
/**
 * Karplus–Strong string with a tuned allpass, pluck position and brightness. cents detunes it (paired courses);
 * buzz makes it graze a curved bridge like a sitar; eq is a list of [type, Hz, q, dB] filters; click adds a slap;
 * raw returns it unnormalized so several strings can be mixed.
 */
function renderString(m, { decay, S = 0.5, pick = 0.13, excite = 0.6, seconds = 3, body = null, bodyMix = 1, drive = 0, heavy = false, tone = 0, cents = 0, buzz = 0, eq = null, click = 0, raw = false, seed = 0 }) {
  const f = midiFreq(m) * 2 ** (cents / 1200), rnd = rng(m * 7 + 3 + seed * 977), N = SR / f;
  const L = Math.max(2, Math.floor(N - S - 0.1)), frac = N - S - L, a = (1 - frac) / (1 + frac);
  const ex = new Float64Array(L); let lp = 0; for (let i = 0; i < L; i++) { lp += (rnd() - lp) * excite; ex[i] = lp; }
  const P = Math.max(1, Math.round(pick * L)); const exc = new Float64Array(L); let mean = 0;
  for (let i = 0; i < L; i++) { exc[i] = ex[i] - (i >= P ? ex[i - P] : 0); mean += exc[i]; } mean /= L; for (let i = 0; i < L; i++) exc[i] -= mean;
  const g = Math.pow(0.001, 1 / (f * decay)); const len = Math.round(SR * seconds); const y = new Float64Array(len);
  let apIn = 0, apOut = 0, envT = 0; const bz = 1 - buzz;
  for (let n = 0; n < len; n++) {
    const d0 = n >= L ? y[n - L] : 0, d1 = n > L ? y[n - L - 1] : 0;
    const v = (1 - S) * d0 + S * d1; const ap = a * v + apIn - a * apOut; apIn = v; apOut = ap;
    let fb = g * ap;
    if (buzz) { const av = fb < 0 ? -fb : fb; envT = av > envT ? av : envT * 0.9997; const th = bz * envT; if (fb < -th) fb = -th + (fb + th) * 0.2; }
    y[n] = (n < L ? exc[n] : 0) + fb;
  }
  let out = Float32Array.from(y);
  biquad(out, 'highpass', 30, 0.7);
  if (body) { const b1 = biquad(Float32Array.from(out), 'bandpass', body[0], 2.5), b2 = biquad(Float32Array.from(out), 'bandpass', body[1], 3); for (let i = 0; i < len; i++) out[i] += (b1[i] * 1.3 + b2[i] * 0.8) * bodyMix; }
  if (click) { const n = Math.round(SR * 0.006); let p = 0, lp = 0; for (const v of out) p = Math.max(p, Math.abs(v)); for (let i = 0; i < n; i++) { lp += (rnd() - lp) * 0.5; out[i] += lp * click * p * (1 - i / n) ** 2; } }
  if (drive) {
    let p = 0; for (const v of out) p = Math.max(p, Math.abs(v)); const k = drive / (p || 1); for (let i = 0; i < len; i++) out[i] = Math.tanh(out[i] * k);
    if (heavy) { biquad(out, 'highpass', 90, 0.7); biquad(out, 'peaking', 700, 0.9, -7); biquad(out, 'peaking', 2600, 0.9, 5); biquad(out, 'lowpass', 6000, 0.7); biquad(out, 'lowpass', 7000, 0.6); }
    else { biquad(out, 'highpass', 90, 0.7); biquad(out, 'peaking', 1600, 0.8, 4); biquad(out, 'lowpass', 4300, 0.8); biquad(out, 'lowpass', 5200, 0.6); }
  }
  for (const [t, fq, q, db] of eq || []) biquad(out, t, fq, q, db);
  if (tone) biquad(out, 'lowpass', tone, 0.6);
  return raw ? out : finish(out, { peak: drive ? 0.34 : 0.45, attackMs: 0.6, fadeMs: 120 });
}
function renderModal(m, partials, { T, seconds, mallet = 0, malletMs = 4, mtone = 0.3, trem = 0 }) {
  const f = midiFreq(m), rnd = rng(m * 13 + 5), out = new Float32Array(Math.round(SR * seconds));
  for (const [ratio, amp, dk] of partials) addPartial(out, f * ratio, amp, (T * dk) / 6.9, rnd() * Math.PI);
  if (mallet) { const n = Math.round((SR * malletMs) / 1000); let lp = 0; for (let i = 0; i < n; i++) { lp += (rnd() - lp) * mtone; out[i] += lp * mallet * (1 - i / n); } }
  if (trem) for (let i = 0; i < out.length; i++) out[i] *= 1 - trem * (0.5 - 0.5 * Math.cos((2 * Math.PI * 5.4 * i) / SR));
  return finish(out, { peak: 0.42, attackMs: 0.8, fadeMs: 150 });
}
function render808(m) {
  const f = midiFreq(m), len = Math.round(SR * 2.4), out = new Float32Array(len); let ph = 0;
  for (let i = 0; i < len; i++) { const t = i / SR; ph += (2 * Math.PI * f * (1 + 1.3 * Math.exp(-t / 0.014))) / SR; out[i] = Math.tanh(1.7 * Math.sin(ph)) * Math.exp(-t / 0.62); }
  return finish(out, { peak: 0.5, attackMs: 1, fadeMs: 200 });
}

const PLUCK_FINISH = { peak: 0.45, attackMs: 0.6, fadeMs: 120 };
/** Sum raw renders [[data, gain], …] of any lengths. */
function mix(parts) { const len = Math.max(...parts.map(([d]) => d.length)), out = new Float32Array(len); for (const [d, g] of parts) for (let i = 0; i < d.length; i++) out[i] += d[i] * g; return out; }
const peakOf = (d) => { let p = 0; for (const v of d) { const a = Math.abs(v); if (a > p) p = a; } return p || 1; };
function renderTwelve(m) { // six courses: the low four have an octave string, the high two a unison pair
  const d = clamp(4.5 * 2 ** (-(m - 52) / 30), 1.5, 6), s = clamp(3.8 * 2 ** (-(m - 52) / 40), 1.6, 4);
  const o = (mm, c, g, seed) => [renderString(mm, { decay: d, S: 0.42, pick: 0.12, excite: 0.65, seconds: s, body: [105, 215], cents: c, raw: true, seed }), g];
  return finish(mix([o(m, 0, 1, 0), m < 67 ? o(m + 12, 4, 0.55, 1) : o(m, 5, 0.8, 1)]), PLUCK_FINISH);
}
function renderHarpsichord(m) { // two 8' choirs a hair apart and a 4' choir, plucked by quills
  const d = clamp(6 * 2 ** (-(m - 36) / 18), 1.2, 7), s = clamp(4.5 * 2 ** (-(m - 36) / 24), 1.2, 4.5);
  const o = (mm, c, g, seed) => [renderString(mm, { decay: d, S: 0.22, pick: 0.09, excite: 1, seconds: s, cents: c, raw: true, seed, eq: [['highpass', 90, 0.7]] }), g];
  const out = mix([o(m, -1.5, 1, 0), o(m, 1.5, 0.9, 1), ...(m + 12 <= 100 ? [o(m + 12, 0.5, 0.35, 2)] : [])]);
  const r = rng(m + 5), n = Math.round(SR * 0.004), k = 0.12 * peakOf(out); let lp = 0; for (let i = 0; i < n; i++) { lp += (r() - lp) * 0.6; out[i] += lp * k * (1 - i / n); }
  return finish(out, PLUCK_FINISH);
}
function renderSitar(m) { // a buzzing bridge, and sympathetic strings that bloom an octave and a fifth above
  const main = renderString(m, { decay: clamp(6 * 2 ** (-(m - 55) / 30), 2.5, 7), S: 0.3, pick: 0.07, excite: 1, seconds: 4, buzz: 0.45, raw: true, eq: [['peaking', 2400, 0.8, 4]] });
  const pk = peakOf(main), sym = (mm, seed) => { const d = renderString(mm, { decay: 6, S: 0.5, pick: 0.3, excite: 0.4, seconds: 4, raw: true, seed }); for (let i = 0; i < d.length; i++) d[i] *= 1 - Math.exp(-i / (SR * 0.25)); return [d, (0.1 * pk) / peakOf(d)]; };
  return finish(mix([[main, 1], sym(m + 12, 3), sym(m + 19, 4)]), { peak: 0.42, attackMs: 0.6, fadeMs: 200 });
}
function renderSteelDrum(m) {
  const f = midiFreq(m), T = clamp(2.2 * 2 ** (-(m - 67) / 30), 0.9, 2.8), out = new Float32Array(Math.round(SR * clamp(2 * 2 ** (-(m - 67) / 30), 0.9, 2.4))), rnd = rng(m * 17 + 9);
  for (const [r, a, k] of [[1, 1, 1], [2, 0.55, 0.7], [3, 0.2, 0.45], [4.02, 0.07, 0.3], [5.1, 0.03, 0.2]]) {
    const ph = rnd() * Math.PI; addPartial(out, f * r, a, (T * k) / 6.9, ph);
    if (r === 2) addPartial(out, f * r, a * 0.6, (T * 0.05) / 6.9, ph + Math.PI); // the second partial blooms just after the stroke
  }
  const n = Math.round(SR * 0.006); let lp = 0; for (let i = 0; i < n; i++) { lp += (rnd() - lp) * 0.15; out[i] += lp * 0.12 * (1 - i / n); }
  return finish(out, { peak: 0.42, attackMs: 1.2, fadeMs: 150 });
}

// damp: seconds a note takes to stop when released (null = it rings out); bright: [base, velocity] × f low-pass.
const SAMPLED = {
  piano: { render: renderPiano, damp: 0.16, gain: 1.33, bright: [5, 40], ringAbove: 89 },
  epiano: { render: renderEPiano, damp: 0.12, gain: 0.7, bright: [4, 30] },
  guitar: { render: (m) => renderString(m, { decay: clamp(4.5 * 2 ** (-(m - 52) / 30), 1.5, 6), S: 0.45, pick: 0.13, excite: 0.6, seconds: clamp(3.8 * 2 ** (-(m - 52) / 40), 1.6, 4), body: [105, 215] }), damp: 0.12, gain: 1.41, bright: [6, 40] },
  eguitar: { render: (m) => renderString(m, { decay: clamp(5.5 * 2 ** (-(m - 52) / 30), 2, 7), S: 0.4, pick: 0.2, excite: 0.8, seconds: 3.5, tone: 5200 }), damp: 0.1, gain: 1 },
  rockguitar: { render: (m) => renderString(m, { decay: 7, S: 0.38, pick: 0.1, excite: 0.9, seconds: 3.5, drive: 7 }), damp: 0.09, gain: 0.63 },
  bass: { render: (m) => renderString(m, { decay: clamp(3.6 * 2 ** (-(m - 40) / 30), 1.8, 4.5), S: 0.5, pick: 0.22, excite: 0.25, seconds: 2.8, tone: 2600 }), damp: 0.08, gain: 1.01 },
  harp: { render: (m) => renderString(m, { decay: clamp(6 * 2 ** (-(m - 48) / 26), 1.2, 8), S: 0.5, pick: 0.5, excite: 0.35, seconds: clamp(5 * 2 ** (-(m - 48) / 36), 1.5, 5) }), damp: null, gain: 1.29 },
  bass808: { render: render808, damp: 0.07, gain: 0.43 },
  bells: { render: (m) => renderModal(m, [[0.5, 0.2, 1.1], [1, 1, 1], [1.004, 0.45, 0.95], [2, 0.55, 0.6], [2.4, 0.33, 0.45], [3, 0.28, 0.35], [4.05, 0.17, 0.25], [5.4, 0.1, 0.16]], { T: clamp(8 * 2 ** (-(m - 60) / 30), 2.5, 9), seconds: clamp(6 * 2 ** (-(m - 60) / 30), 2.5, 5), mallet: 0.05 }), damp: null, gain: 0.69 },
  musicbox: { render: (m) => renderModal(m, [[1, 1, 1], [5.96, 0.2, 0.12], [16.7, 0.05, 0.05]], { T: clamp(3.2 * 2 ** (-(m - 72) / 24), 0.9, 4), seconds: clamp(2.6 * 2 ** (-(m - 72) / 30), 1, 3.2), mallet: 0.12, malletMs: 2 }), damp: null, gain: 0.65 },
  marimba: { render: (m) => renderModal(m, [[1, 1, 1], [3.93, 0.35, 0.25], [9.2, 0.12, 0.1]], { T: clamp(1.7 * 2 ** (-(m - 60) / 24), 0.35, 2.6), seconds: clamp(1.5 * 2 ** (-(m - 60) / 30), 0.5, 2.2), mallet: 0.2, malletMs: 5 }), damp: null, gain: 0.93 },
  vibes: { render: (m) => renderModal(m, [[1, 1, 1], [4, 0.3, 0.3], [10, 0.08, 0.1]], { T: clamp(5.5 * 2 ** (-(m - 65) / 30), 2, 7), seconds: clamp(4 * 2 ** (-(m - 65) / 30), 1.8, 4.5), mallet: 0.08, trem: 0.28 }), damp: 0.3, gain: 0.7 },
  honkytonk: { render: (m) => renderPiano(m, { honky: true }), damp: 0.16, gain: 1.33, bright: [5, 40], ringAbove: 89 },
  harpsichord: { render: renderHarpsichord, damp: 0.08, gain: 1.45 },
  clavinet: { render: (m) => renderString(m, { decay: clamp(2.2 * 2 ** (-(m - 60) / 30), 0.6, 3), S: 0.3, pick: 0.05, excite: 1, seconds: 2, eq: [['highpass', 180, 0.7], ['peaking', 2000, 0.8, 6], ['lowpass', 7000, 0.7]] }), damp: 0.05, gain: 1.2 },
  nylonguitar: { render: (m) => renderString(m, { decay: clamp(4 * 2 ** (-(m - 52) / 30), 1.4, 5), S: 0.5, pick: 0.17, excite: 0.38, seconds: clamp(3.4 * 2 ** (-(m - 52) / 40), 1.5, 3.6), body: [98, 205], tone: 4200 }), damp: 0.12, gain: 1, bright: [4, 30] },
  twelvestring: { render: renderTwelve, damp: 0.12, gain: 1.3, bright: [6, 40] },
  jazzguitar: { render: (m) => renderString(m, { decay: clamp(3.2 * 2 ** (-(m - 52) / 30), 1.2, 4), S: 0.5, pick: 0.25, excite: 0.45, seconds: 3, body: [120, 260], tone: 2300 }), damp: 0.1, gain: 1 },
  mutedguitar: { render: (m) => renderString(m, { decay: 0.3, S: 0.55, pick: 0.15, excite: 0.5, seconds: 0.55, tone: 2600 }), damp: 0.06, gain: 1.6 },
  crunchguitar: { render: (m) => renderString(m, { decay: 6, S: 0.4, pick: 0.12, excite: 0.85, seconds: 3.5, drive: 2.6 }), damp: 0.09, gain: 0.8 },
  heavyguitar: { render: (m) => renderString(m, { decay: 8, S: 0.36, pick: 0.09, excite: 0.95, seconds: 3.5, drive: 16, heavy: true }), damp: 0.08, gain: 0.6 },
  banjo: { render: (m) => renderString(m, { decay: clamp(2 * 2 ** (-(m - 55) / 30), 0.7, 2.6), S: 0.3, pick: 0.09, excite: 0.95, seconds: 2.2, body: [420, 1600], bodyMix: 1.8, eq: [['highpass', 120, 0.7], ['peaking', 2500, 0.9, 4]] }), damp: 0.15, gain: 1.15 },
  mandolin: { render: (m) => { const o = (c, seed) => [renderString(m, { decay: clamp(1.8 * 2 ** (-(m - 67) / 30), 0.8, 2.4), S: 0.35, pick: 0.11, excite: 0.85, seconds: 2.2, body: [190, 420], cents: c, raw: true, seed }), 1]; return finish(mix([o(-3, 0), o(3, 1)]), PLUCK_FINISH); }, damp: 0.12, gain: 1.55 },
  ukulele: { render: (m) => renderString(m, { decay: clamp(2.2 * 2 ** (-(m - 64) / 30), 0.9, 2.6), S: 0.5, pick: 0.2, excite: 0.42, seconds: 2.2, body: [260, 520], tone: 4800 }), damp: 0.12, gain: 1.05, bright: [4, 30] },
  fretlessbass: { render: (m) => renderString(m, { decay: clamp(4 * 2 ** (-(m - 40) / 30), 2, 5), S: 0.55, pick: 0.2, excite: 0.3, seconds: 3, tone: 2400, eq: [['peaking', 800, 1.2, 5]] }), damp: 0.1, gain: 0.91 },
  slapbass: { render: (m) => renderString(m, { decay: clamp(2.6 * 2 ** (-(m - 40) / 30), 1.2, 3), S: 0.35, pick: 0.05, excite: 1, seconds: 2.2, click: 0.5, eq: [['peaking', 300, 1, -3], ['peaking', 2800, 0.9, 6]] }), damp: 0.08, gain: 1.44 },
  uprightbass: { render: (m) => renderString(m, { decay: clamp(2.2 * 2 ** (-(m - 40) / 30), 1, 3), S: 0.55, pick: 0.3, excite: 0.22, seconds: 2.5, body: [70, 140], tone: 1500 }), damp: 0.1, gain: 1.19 },
  pizzicato: { render: (m) => { const o = (c, seed) => [renderString(m, { decay: clamp(0.9 * 2 ** (-(m - 60) / 30), 0.35, 1.5), S: 0.5, pick: 0.35, excite: 0.35, seconds: 1.5, body: [280, 480], cents: c, raw: true, seed }), 1]; return finish(mix([o(-7, 0), o(0, 1), o(6, 2)]), PLUCK_FINISH); }, damp: null, gain: 1.6 },
  sitar: { render: renderSitar, damp: null, gain: 1 },
  koto: { render: (m) => renderString(m, { decay: clamp(3.5 * 2 ** (-(m - 60) / 30), 1.2, 4), S: 0.35, pick: 0.08, excite: 0.85, seconds: 3, body: [150, 330] }), damp: 0.2, gain: 1.25 },
  xylophone: { render: (m) => renderModal(m, [[1, 1, 1], [3, 0.3, 0.3], [6.1, 0.08, 0.15], [9.9, 0.03, 0.08]], { T: clamp(1 * 2 ** (-(m - 72) / 24), 0.3, 1.6), seconds: clamp(1.1 * 2 ** (-(m - 72) / 30), 0.4, 1.6), mallet: 0.35, malletMs: 3 }), damp: null, gain: 0.9 },
  glockenspiel: { render: (m) => renderModal(m, [[1, 1, 1], [2.76, 0.3, 0.45], [5.4, 0.12, 0.25], [8.93, 0.05, 0.12]], { T: clamp(4.5 * 2 ** (-(m - 84) / 30), 1.5, 6), seconds: clamp(3.5 * 2 ** (-(m - 84) / 30), 1.5, 4), mallet: 0.15, malletMs: 1.5 }), damp: null, gain: 0.6 },
  celesta: { render: (m) => renderModal(m, [[1, 1, 1], [3.98, 0.07, 0.25], [10.4, 0.02, 0.08]], { T: clamp(2.4 * 2 ** (-(m - 72) / 30), 0.8, 3), seconds: clamp(2.2 * 2 ** (-(m - 72) / 30), 0.8, 2.8), mallet: 0.06, malletMs: 3, mtone: 0.15 }), damp: 0.3, gain: 0.75 },
  tubularbells: { render: (m) => renderModal(m, [[0.617, 0.06, 1.3], [1.21, 0.22, 1], [2, 1, 1], [2.99, 0.7, 0.85], [4.17, 0.42, 0.65], [5.56, 0.2, 0.5], [7.14, 0.1, 0.35]], { T: clamp(9 * 2 ** (-(m - 60) / 30), 5, 10), seconds: 6, mallet: 0.12, malletMs: 2 }), damp: null, gain: 0.6 },
  timpani: { render: (m) => renderModal(m, [[1, 1, 1], [1.5, 0.55, 0.8], [1.98, 0.35, 0.6], [2.44, 0.18, 0.5], [2.9, 0.1, 0.4], [0.62, 0.5, 0.06]], { T: clamp(3.8 * 2 ** (-(m - 45) / 24), 1.5, 4.5), seconds: 3.2, mallet: 0.35, malletMs: 9, mtone: 0.05 }), damp: 0.45, gain: 0.85 },
  kalimba: { render: (m) => renderModal(m, [[1, 1, 1], [6, 0.14, 0.12], [15.4, 0.035, 0.05]], { T: clamp(2.6 * 2 ** (-(m - 67) / 30), 0.9, 3.2), seconds: clamp(2.2 * 2 ** (-(m - 67) / 30), 0.9, 2.8), mallet: 0.12, malletMs: 3, mtone: 0.2 }), damp: null, gain: 0.7 },
  steeldrum: { render: renderSteelDrum, damp: null, gain: 0.8 },
};
const cache = new Map(), loops = new WeakMap(); // loops: AudioBuffer → [loop start, loop end] in seconds
const rendered = (id) => SAMPLED[id] || SUSTAIN[id];
export const isSampled = (id) => !!rendered(id);
function noteBuffer(id, m) {
  const k = id + ':' + m; let b = cache.get(k);
  if (b) { cache.delete(k); cache.set(k, b); return b; } // most recently used last
  const r = rendered(id).render(m), data = r.data || r; b = new AudioBuffer({ length: data.length, numberOfChannels: 1, sampleRate: SR }); b.copyToChannel(data, 0);
  if (r.data) loops.set(b, [r.start / SR, r.end / SR]);
  cache.set(k, b); if (cache.size > 360) cache.delete(cache.keys().next().value);
  return b;
}
/** Render the notes an arrangement needs before playback ([[instrumentId, midi], …]). Returns how many were new. */
export function prepareNotes(list) { let n = 0; for (const [id, m] of list) if (rendered(id) && !cache.has(id + ':' + m)) { noteBuffer(id, m); n++; } return n; }
export const needsRender = (id, m) => !!rendered(id) && !cache.has(id + ':' + m);

/* ================= Live (synthesized) voices ================= */
const waves = new WeakMap();
function periodic(ac, name) {
  let m = waves.get(ac); if (!m) waves.set(ac, (m = new Map()));
  if (m.has(name)) return m.get(name);
  const H = 40, real = new Float32Array(H), imag = new Float32Array(H);
  if (name === 'organ') { const bars = { 1: 8, 3: 6, 2: 8, 4: 5, 6: 0, 8: 3, 10: 0, 12: 0, 16: 2 }; for (const [k, lv] of Object.entries(bars)) if (lv) imag[+k] = 10 ** (((lv - 8) * 3) / 20); }
  else if (name === 'flute') [0, 1, 0.24, 0.09, 0.035, 0.012].forEach((v, i) => (imag[i] = v));
  else if (name === 'pulse') for (let n = 1; n < H; n++) imag[n] = ((2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25));
  const w = ac.createPeriodicWave(real, imag); m.set(name, w); return w;
}
// osc: oscillators (ratio × f, detune in cents); filter: k × f + add Hz, clamped; fenv: [from, to] multipliers over t seconds.
const SYNTH = {
  organ: { osc: [{ wave: 'organ', ratio: 0.5 }], amp: [0.006, 0.05, 1, 0.07], vib: [6.4, 5, 0], gain: 0.19, perc: [3, 0.35, 0.2], click: 0.05 },
  strings: { osc: [{ type: 'sawtooth', detune: -9 }, { type: 'sawtooth' }, { type: 'sawtooth', detune: 9 }], filter: { k: 2.2, add: 600, min: 900, max: 6500, q: 0.6 }, amp: [0.28, 0.3, 0.85, 0.55], vib: [5.3, 7, 0.35], gain: 0.375 },
  pad: { osc: [{ type: 'sawtooth', detune: -12 }, { type: 'sawtooth', detune: 12 }, { type: 'triangle', ratio: 0.5, gain: 0.6 }], filter: { k: 2.5, add: 400, min: 500, max: 3200, q: 1.2, lfo: [0.18, 300] }, amp: [0.7, 0.6, 0.85, 1.6], gain: 0.35 },
  lead: { osc: [{ type: 'sawtooth', detune: -4 }, { type: 'square', detune: 4, gain: 0.55 }], filter: { k: 5, add: 0, min: 600, max: 12000, q: 2.5, env: [2.8, 1, 0.25] }, amp: [0.006, 0.25, 0.75, 0.14], vib: [5.6, 14, 0.3], gain: 0.35 },
  synthbass: { osc: [{ type: 'sawtooth' }, { type: 'square', ratio: 0.5, gain: 0.65 }], filter: { k: 2.5, add: 150, min: 120, max: 9000, q: 5, env: [8, 1, 0.22] }, amp: [0.004, 0.3, 0.7, 0.09], gain: 0.46 },
  brass: { osc: [{ type: 'sawtooth', detune: -5 }, { type: 'sawtooth', detune: 6 }], filter: { k: 4.5, add: 0, min: 300, max: 9000, q: 0.9, env: [0.3, 1, 0.07], peak: 1.6 }, amp: [0.045, 0.25, 0.85, 0.16], vib: [5.2, 9, 0.35], scoop: 45, gain: 0.32 },
  supersaw: { osc: [-24, -15, -7, 0, 7, 15, 24].map((d) => ({ type: 'sawtooth', detune: d })), filter: { k: 6, add: 0, min: 1500, max: 14000, q: 0.7 }, amp: [0.01, 0.3, 0.85, 0.25], gain: 0.5 },
  squarelead: { osc: [{ type: 'square' }, { type: 'square', ratio: 0.5, gain: 0.4 }], filter: { k: 6, add: 200, min: 800, max: 12000, q: 1.5, env: [2, 1, 0.2] }, amp: [0.005, 0.2, 0.8, 0.12], vib: [5.6, 12, 0.35], gain: 0.3 },
  subbass: { osc: [{ type: 'sine' }, { type: 'triangle', gain: 0.15 }], amp: [0.005, 0.2, 0.9, 0.08], gain: 0.36 },
  acidbass: { osc: [{ type: 'sawtooth' }], filter: { k: 1.5, add: 100, min: 150, max: 8000, q: 12, env: [10, 1, 0.18] }, amp: [0.003, 0.25, 0.6, 0.06], gain: 0.3 },
  retro: { osc: [{ wave: 'pulse' }], amp: [0.002, 0.08, 0.75, 0.03], vib: [6, 22, 0.35], gain: 0.44 },
};
let noiseB = null, metalB = null, shaper = null;
function noiseBuffer() { if (noiseB) return noiseB; const len = SR * 2, d = new Float32Array(len), r = rng(99); for (let i = 0; i < len; i++) d[i] = r(); noiseB = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: SR }); noiseB.copyToChannel(d, 0); return noiseB; }
function metalBuffer() { // six detuned square waves, as in classic drum machines
  if (metalB) return metalB; const len = SR, d = new Float32Array(len); const fs = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * 1.45);
  for (let i = 0; i < len; i++) { let s = 0; for (const f of fs) s += Math.sin((2 * Math.PI * f * i) / SR) > 0 ? 1 : -1; d[i] = s / 6; }
  metalB = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: SR }); metalB.copyToChannel(d, 0); return metalB;
}
function softClip() { if (shaper) return shaper; shaper = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; shaper[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); } return shaper; }
const velCurve = (v) => 0.15 + 0.85 * Math.pow(clamp(v, 0, 1), 1.6);

function synthVoice(ac, out, spec, f, when, dur, vel) {
  const [A, D, Sus, R] = spec.amp; const a = dur != null ? Math.min(A, Math.max(0.003, dur * 0.7)) : A;
  const peak = spec.gain * velCurve(vel); const vca = ac.createGain(); vca.gain.setValueAtTime(0, when); vca.gain.linearRampToValueAtTime(peak, when + a); vca.gain.setTargetAtTime(peak * Sus, when + a, Math.max(0.01, D / 3));
  let dest = vca; const nodes = [];
  if (spec.filter) {
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = spec.filter.q; const base = clamp(f * spec.filter.k + spec.filter.add, spec.filter.min, spec.filter.max);
    if (spec.filter.env) { const [from, to, t] = spec.filter.env; const pk = spec.filter.peak || 1; fl.frequency.setValueAtTime(clamp(base * from, 40, 18000), when); if (pk !== 1) { fl.frequency.exponentialRampToValueAtTime(clamp(base * pk, 40, 18000), when + t); fl.frequency.setTargetAtTime(base * to, when + t, 0.15); } else fl.frequency.setTargetAtTime(clamp(base * to, 40, 18000), when, t / 2.5); }
    else fl.frequency.value = base;
    if (spec.filter.lfo) { const l = ac.createOscillator(); l.frequency.value = spec.filter.lfo[0]; const lg = ac.createGain(); lg.gain.value = spec.filter.lfo[1]; l.connect(lg).connect(fl.frequency); l.start(when); nodes.push(l); }
    fl.connect(vca); dest = fl;
  }
  if (spec.formants) { const sum = ac.createGain(); for (const [ff, q, g] of spec.formants) { const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = q; const gg = ac.createGain(); gg.gain.value = g; sum.connect(bp).connect(gg).connect(vca); } dest = sum; }
  let vib = null; if (spec.vib) { const [rate, depth, delay] = spec.vib; const l = ac.createOscillator(); l.frequency.value = rate; vib = ac.createGain(); vib.gain.setValueAtTime(0, when); vib.gain.linearRampToValueAtTime(0, when + delay); vib.gain.linearRampToValueAtTime(depth, when + delay + 0.35); l.connect(vib); l.start(when); nodes.push(l); }
  for (const o of spec.osc) {
    const osc = ac.createOscillator(); if (o.wave) osc.setPeriodicWave(periodic(ac, o.wave)); else osc.type = o.type;
    osc.frequency.value = f * (o.ratio || 1); osc.detune.value = o.detune || 0;
    if (spec.scoop) { osc.detune.setValueAtTime((o.detune || 0) - spec.scoop, when); osc.detune.linearRampToValueAtTime(o.detune || 0, when + 0.06); }
    if (vib) vib.connect(osc.detune);
    const g = ac.createGain(); g.gain.value = (o.gain ?? 1) / spec.osc.length; osc.connect(g).connect(dest); osc.start(when); nodes.push(osc);
  }
  if (spec.perc) { const [ratio, amt, tau] = spec.perc; const o = ac.createOscillator(); o.frequency.value = f * ratio; const g = ac.createGain(); g.gain.setValueAtTime(amt, when); g.gain.setTargetAtTime(0, when, tau / 3); o.connect(g).connect(vca); o.start(when); o.stop(when + tau * 3); }
  if (spec.click) { const s = ac.createBufferSource(); s.buffer = noiseBuffer(); const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; const g = ac.createGain(); g.gain.setValueAtTime(spec.click / (spec.gain || 1), when); g.gain.setTargetAtTime(0, when, 0.002); s.connect(bp).connect(g).connect(vca); s.start(when, Math.random()); s.stop(when + 0.02); }
  if (spec.breath) { const s = ac.createBufferSource(); s.buffer = noiseBuffer(); s.loop = true; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 3; const g = ac.createGain(); g.gain.value = spec.breath; s.connect(bp).connect(g).connect(dest); s.start(when, Math.random()); nodes.push(s); }
  vca.connect(out);
  let stopped = false;
  const stop = (at) => {
    if (stopped) return; stopped = true; at = Math.max(at, when + 0.005);
    if (vca.gain.cancelAndHoldAtTime) vca.gain.cancelAndHoldAtTime(at); else { vca.gain.cancelScheduledValues(at); }
    vca.gain.setTargetAtTime(0, at, Math.max(0.008, R / 4)); const end = at + R * 1.6 + 0.05; for (const n of nodes) try { n.stop(end); } catch { /* already stopped */ }
  };
  if (dur != null) stop(when + Math.max(0.02, dur));
  return { stop };
}

/* ================= Legacy pluck (keeps old beats sounding the same) ================= */
function pluck(ac, out, freq, t, d = 0.45, vel = 0.8) {
  const k = velCurve(vel) / velCurve(0.8);
  const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = freq; const o2 = ac.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = freq * 1.005;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(400, t + d);
  const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28 * k, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  const mg = ac.createGain(); mg.gain.value = 0.3; o2.connect(mg).connect(f); o.connect(f).connect(g).connect(out); o.start(t); o2.start(t); o.stop(t + d + 0.05); o2.stop(t + d + 0.05);
  return { stop: () => {} };
}

/**
 * Play one note. dur in seconds, or null to hold until handle.stop(time). vel 0–1.
 * Returns { stop(time) }.
 */
export function playNote(ac, out, id, midi, when, dur = null, vel = 0.8) {
  const f = midiFreq(midi);
  if (id === 'pluck') return pluck(ac, out, f, when, dur == null ? 0.45 : clamp(dur + 0.2, 0.25, 1.2), vel);
  const sp = SAMPLED[id];
  if (sp) {
    const src = ac.createBufferSource(); src.buffer = noteBuffer(id, midi); let node = src;
    if (sp.bright) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = clamp(f * (sp.bright[0] + sp.bright[1] * vel * vel), 700, 18000); src.connect(lp); node = lp; }
    const g = ac.createGain(); g.gain.value = sp.gain * velCurve(vel); node.connect(g).connect(out); src.start(when);
    let stopped = false; const rings = !sp.damp || (sp.ringAbove && midi >= sp.ringAbove);
    const stop = (at) => { if (stopped || rings) return; stopped = true; at = Math.max(at, when + 0.01); g.gain.setValueAtTime(sp.gain * velCurve(vel), at); g.gain.setTargetAtTime(0, at, sp.damp / 4); try { src.stop(at + sp.damp * 1.8 + 0.05); } catch { /* ended */ } };
    if (dur != null) stop(when + Math.max(0.03, dur));
    return { stop };
  }
  const su = SUSTAIN[id];
  if (su) return sustainVoice(ac, out, id, su, midi, f, when, dur, vel);
  return synthVoice(ac, out, SYNTH[id] || SYNTH.strings, f, when, dur, vel);
}
/** A rendered sustained note: its attack, then its loop for as long as the note is held. */
function sustainVoice(ac, out, id, su, midi, f, when, dur, vel) {
  const buf = noteBuffer(id, midi), [ls, le] = loops.get(buf) || [0, buf.duration];
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = ls; src.loopEnd = le; let node = src; const nodes = [src];
  if (su.bright) { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.5; lp.frequency.value = clamp(f * (su.bright[0] + su.bright[1] * vel * vel), 300, 18000); node.connect(lp); node = lp; }
  if (su.scoop) { src.detune.setValueAtTime(-su.scoop[0], when); src.detune.linearRampToValueAtTime(0, when + su.scoop[1]); }
  if (su.vib) {
    const [rate, cents, delay, trem] = su.vib, l = ac.createOscillator(); l.frequency.value = rate * (0.97 + 0.06 * Math.random());
    const vg = ac.createGain(); vg.gain.setValueAtTime(0, when); vg.gain.setValueAtTime(0, when + delay); vg.gain.linearRampToValueAtTime(cents, when + delay + 0.4); l.connect(vg).connect(src.detune);
    if (trem) { const tr = ac.createGain(), tg = ac.createGain(); tr.gain.value = 1; tg.gain.setValueAtTime(0, when); tg.gain.setValueAtTime(0, when + delay); tg.gain.linearRampToValueAtTime(trem, when + delay + 0.4); l.connect(tg).connect(tr.gain); node.connect(tr); node = tr; }
    l.start(when); nodes.push(l);
  }
  const lvl = su.gain * velCurve(vel), g = ac.createGain(); g.gain.value = lvl; node.connect(g).connect(out); src.start(when);
  let stopped = false;
  const stop = (at) => { if (stopped) return; stopped = true; at = Math.max(at, when + 0.01); g.gain.setValueAtTime(lvl, at); g.gain.setTargetAtTime(0, at, su.release / 4); const end = at + su.release * 2 + 0.05; for (const n of nodes) try { n.stop(end); } catch { /* ended */ } };
  if (dur != null) stop(when + Math.max(0.03, dur));
  return { stop };
}
/** Seconds a note can keep sounding after it ends (for export length). */
export const noteTail = (id) => (SAMPLED[id] ? (SAMPLED[id].damp ? 0.4 : 5) : SUSTAIN[id] ? SUSTAIN[id].release * 1.6 + 0.1 : (SYNTH[id]?.amp[3] || 0.3) * 1.6 + 0.1);

/* ================= Drum kits ================= */
export const KITS = [
  { id: 'classic', name: 'Classic', rows: ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Shaker'] },
  { id: 'acoustic', name: 'Acoustic drums', rows: ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Crash', 'Tom', 'Rim', 'Ride'] },
  { id: 'trap', name: '808 / trap', rows: ['808 kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Cowbell'] },
  { id: 'house', name: 'Electronic / house', rows: ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Shaker'] },
  { id: 'lofi', name: 'Lo-fi', rows: ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Snap', 'Tom', 'Rim', 'Shaker'] },
  { id: 'jazz', name: 'Jazz (brushes)', rows: ['Kick', 'Brush snare', 'Closed hat', 'Open hat', 'Ride', 'Tom', 'Cross-stick', 'Brush swirl'] },
  { id: 'percussion', name: 'Hand percussion', rows: ['Low conga', 'High conga', 'Bongo', 'Cajón', 'Tambourine', 'Shaker', 'Cowbell', 'Claves'] },
];
export const kitById = (id) => KITS.find((k) => k.id === id) || KITS[0];

function classic(ac, out, kind, t, vel) { // the original Enterprise Audio kit
  const g = ac.createGain(); g.connect(out); const env = (a, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * vel, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + d); };
  const osc = (type, f0, f1, d) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + d); o.connect(g); o.start(t); o.stop(t + d + 0.05); };
  const noise = (type, f, d, q = 1) => { const s = ac.createBufferSource(); s.buffer = noiseBuffer(); const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl).connect(g); s.start(t, Math.random() * 1.5); s.stop(t + d + 0.05); };
  switch (kind) {
    case 0: env(1, 0.45); osc('sine', 150, 42, 0.16); break;
    case 1: env(0.58, 0.2); noise('highpass', 1200, 0.2); osc('triangle', 190, 120, 0.1); break;
    case 2: env(0.35, 0.05); noise('highpass', 7500, 0.05); break;
    case 3: env(0.3, 0.32); noise('highpass', 7000, 0.32); break;
    case 4: env(0.6, 0.18); noise('bandpass', 1500, 0.18, 0.8); break;
    case 5: env(0.8, 0.35); osc('sine', 220, 100, 0.3); break;
    case 6: env(0.4, 0.05); osc('square', 1700, null, 0.03); noise('bandpass', 2500, 0.04); break;
    case 7: env(0.25, 0.08); noise('bandpass', 6000, 0.08, 2); break;
  }
}

/** Play drum `row` (0–7) of a kit. */
export function playDrum(ac, out, kitId, row, t, vel = 1) {
  if (kitId === 'classic' || !KITS.some((k) => k.id === kitId)) return classic(ac, out, row, t, vel);
  let bus = out; if (kitId === 'lofi') { const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.connect(out); bus = lp; }
  const hit = (src, peak, tau, { a = 0.001, at = t, filter, clip } = {}) => {
    const g = ac.createGain(); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak * vel, at + a); g.gain.setTargetAtTime(0, at + a, tau);
    let n = src; for (const [type, f, q] of filter || []) { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q ?? 0.7; n.connect(fl); n = fl; }
    if (clip) { const ws = ac.createWaveShaper(); ws.curve = softClip(); n.connect(ws); n = ws; }
    n.connect(g).connect(bus); src.start(at, src.buffer ? Math.random() * 0.8 : 0); src.stop(at + a + tau * 8 + 0.02);
  };
  const tone = (type, f0, f1, sweep, peak, tau, o = {}) => { const s = ac.createOscillator(); s.type = type; s.frequency.setValueAtTime(f0, o.at ?? t); if (f1) s.frequency.exponentialRampToValueAtTime(f1, (o.at ?? t) + sweep); hit(s, peak, tau, o); };
  const noise = (filter, peak, tau, o = {}) => { const s = ac.createBufferSource(); s.buffer = noiseBuffer(); s.loop = true; hit(s, peak, tau, { ...o, filter }); };
  const metal = (hp, peak, tau, o = {}) => { const s = ac.createBufferSource(); s.buffer = metalBuffer(); s.loop = true; hit(s, peak * 4, tau, { ...o, filter: [['bandpass', o.bp || 10000, 0.8], ['highpass', hp, 0.7]] }); };
  const clap = (f, tail) => { for (let i = 0; i < 3; i++) noise([['bandpass', f, 1.2]], 0.55, 0.006, { at: t + i * 0.011 }); noise([['bandpass', f, 1]], 0.5, tail, { at: t + 0.033 }); };
  const K = {
    acoustic: [
      () => { tone('sine', 120, 48, 0.07, 0.85, 0.12); noise([['lowpass', 2500]], 0.3, 0.008); },
      () => { tone('triangle', 185, 160, 0.03, 0.42, 0.05); tone('triangle', 330, null, 0, 0.23, 0.03); noise([['highpass', 1800]], 0.5, 0.07); noise([['bandpass', 4500, 0.8]], 0.2, 0.1); },
      () => metal(7000, 0.35, 0.018), () => metal(7000, 0.3, 0.12),
      () => { metal(5000, 0.16, 0.45); noise([['highpass', 6000]], 0.15, 0.5); },
      () => { tone('sine', 165, 115, 0.18, 0.85, 0.11); noise([['lowpass', 1500]], 0.1, 0.02); },
      () => { tone('triangle', 1650, null, 0, 0.4, 0.008); noise([['bandpass', 2200, 2]], 0.35, 0.015); },
      () => { metal(4000, 0.09, 0.5); tone('sine', 3200, null, 0, 0.06, 0.3); },
    ],
    trap: [
      () => tone('sine', 160, 45, 0.06, 0.62, 0.3, { clip: true }),
      () => { tone('sine', 238, null, 0, 0.34, 0.04); tone('sine', 476, null, 0, 0.21, 0.03); noise([['highpass', 2000]], 0.5, 0.06); },
      () => metal(8000, 0.32, 0.012), () => metal(7500, 0.28, 0.09), () => clap(1100, 0.06),
      () => tone('sine', 210, 150, 0.1, 0.8, 0.12),
      () => { tone('square', 1700, null, 0, 0.25, 0.006, { filter: [['bandpass', 1700, 4]] }); noise([['bandpass', 2500]], 0.2, 0.01); },
      () => { tone('square', 540, null, 0, 0.22, 0.08, { filter: [['bandpass', 1500, 1.5]] }); tone('square', 800, null, 0, 0.22, 0.08, { filter: [['bandpass', 1500, 1.5]] }); },
    ],
    house: [
      () => { tone('sine', 200, 55, 0.03, 0.88, 0.1); noise([['highpass', 1000]], 0.22, 0.004); },
      () => { tone('triangle', 200, 180, 0.03, 0.38, 0.035); noise([['highpass', 1500]], 0.5, 0.06); noise([['bandpass', 7000]], 0.17, 0.08); },
      () => { metal(7500, 0.3, 0.02); noise([['highpass', 9000]], 0.1, 0.015); }, () => metal(7000, 0.3, 0.1), () => clap(1300, 0.09),
      () => tone('sine', 180, 120, 0.12, 0.75, 0.1),
      () => { tone('triangle', 1800, null, 0, 0.35, 0.007); noise([['bandpass', 2400, 2]], 0.3, 0.012); },
      () => noise([['bandpass', 6000, 2]], 0.25, 0.025, { a: 0.01 }),
    ],
    lofi: [
      () => { tone('sine', 95, 48, 0.08, 0.9, 0.1); noise([['lowpass', 1200]], 0.15, 0.01); },
      () => { tone('triangle', 180, null, 0, 0.35, 0.04); noise([['bandpass', 2000, 0.6]], 0.45, 0.06); },
      () => metal(2800, 0.2, 0.015, { bp: 4300 }), () => metal(2600, 0.18, 0.07, { bp: 4000 }),
      () => { noise([['highpass', 2500]], 0.45, 0.012); tone('sine', 1100, null, 0, 0.1, 0.01); },
      () => tone('sine', 150, 110, 0.12, 0.7, 0.1),
      () => { tone('triangle', 1500, null, 0, 0.25, 0.008); noise([['bandpass', 2000, 2]], 0.22, 0.012); },
      () => noise([['bandpass', 5000, 1.5]], 0.2, 0.02, { a: 0.008 }),
    ],
    jazz: [
      () => { tone('sine', 110, 50, 0.08, 0.7, 0.14); noise([['lowpass', 800]], 0.1, 0.01); },
      () => { noise([['bandpass', 3500, 0.6]], 0.42, 0.09, { a: 0.004 }); tone('triangle', 190, null, 0, 0.12, 0.04); },
      () => metal(7000, 0.25, 0.02), () => metal(6500, 0.22, 0.15),
      () => { metal(4500, 0.12, 0.6, { bp: 6000 }); tone('sine', 3200, null, 0, 0.05, 0.4); tone('sine', 4700, null, 0, 0.025, 0.3); },
      () => tone('sine', 140, 100, 0.2, 0.7, 0.18),
      () => { tone('triangle', 1800, null, 0, 0.3, 0.01); noise([['bandpass', 1900, 3]], 0.3, 0.02); },
      () => noise([['bandpass', 2500, 0.7]], 0.25, 0.25, { a: 0.12 }),
    ],
    percussion: [
      () => { tone('sine', 230, 190, 0.04, 0.7, 0.13); noise([['bandpass', 800, 1]], 0.12, 0.01); },
      () => { tone('sine', 330, 290, 0.03, 0.65, 0.1); noise([['bandpass', 1200, 1]], 0.12, 0.008); },
      () => { tone('sine', 520, 470, 0.02, 0.55, 0.07); noise([['bandpass', 2000, 1]], 0.1, 0.005); },
      () => { tone('sine', 95, 60, 0.05, 0.8, 0.11); noise([['bandpass', 1800, 0.8]], 0.35, 0.05); },
      () => { metal(6000, 0.25, 0.12, { bp: 8000 }); metal(6000, 0.2, 0.1, { bp: 8000, at: t + 0.012 }); noise([['highpass', 6000]], 0.2, 0.08); },
      () => noise([['bandpass', 6000, 2]], 0.25, 0.03, { a: 0.012 }),
      () => { tone('square', 540, null, 0, 0.22, 0.08, { filter: [['bandpass', 1500, 1.5]] }); tone('square', 800, null, 0, 0.22, 0.08, { filter: [['bandpass', 1500, 1.5]] }); },
      () => { tone('triangle', 2500, null, 0, 0.45, 0.025); tone('sine', 5000, null, 0, 0.08, 0.01); },
    ],
  };
  K[kitId][row]?.();
}

/** Metronome click. */
export function click(ac, out, t, accent = false) {
  const o = ac.createOscillator(); o.frequency.value = accent ? 2400 : 1600; const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(accent ? 0.5 : 0.32, t + 0.001); g.gain.setTargetAtTime(0, t + 0.001, 0.012);
  o.connect(g).connect(out); o.start(t); o.stop(t + 0.12);
}

/* Master limiter: a look-ahead limiter on the audio thread (AudioWorklet). Until its module has loaded in a
   context (or where worklets are missing) a soft clipper stands in. */
const limiterLoads = new WeakMap(), limiterReady = new WeakSet();
export function loadLimiter(ctx) {
  let p = limiterLoads.get(ctx);
  if (!p) { p = (ctx.audioWorklet ? ctx.audioWorklet.addModule(new URL('./limiter-worklet.js', import.meta.url).href).then(() => { limiterReady.add(ctx); return true; }) : Promise.resolve(false)).catch(() => false); limiterLoads.set(ctx, p); }
  return p;
}
/** Connect a limiter to dest and return its input. Call loadLimiter(ctx) first (await it for offline renders). */
export function masterLimit(ctx, dest) {
  if (limiterReady.has(ctx)) { try { const n = new AudioWorkletNode(ctx, 'enterprise-limiter', { outputChannelCount: [2] }); n.connect(dest); return n; } catch { /* use the clipper */ } }
  return softLimit(ctx, dest);
}
let limitCurve = null;
/** A safety limiter for mixes: untouched below 0.8, then a soft knee that never passes full scale (for input up to ±2). Returns the input node. */
export function softLimit(ac, dest) {
  if (!limitCurve) { const n = 4097; limitCurve = new Float32Array(n); for (let i = 0; i < n; i++) { const x = ((i / (n - 1)) * 2 - 1) * 2, a = Math.abs(x); limitCurve[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2)); } }
  const pre = ac.createGain(); pre.gain.value = 0.5; const ws = ac.createWaveShaper(); ws.curve = limitCurve; ws.oversample = '2x'; pre.connect(ws).connect(dest); return pre;
}
