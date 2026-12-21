// Music theory for Enterprise Music: note names, keys and scales, chords, progressions and key finding.
// Notes are MIDI numbers (60 = middle C). Keys are { tonic: 0-11, scale: 'major' | 'minor' | ... }.

export const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const pc = (m) => ((Math.round(m) % 12) + 12) % 12;
export const midiName = (m) => NOTE_NAMES[pc(m)] + (Math.floor(Math.round(m) / 12) - 1);
export const midiFreq = (m) => 440 * 2 ** ((m - 69) / 12);
export const freqMidi = (f) => 69 + 12 * Math.log2(f / 440);
export const isBlack = (m) => [1, 3, 6, 8, 10].includes(pc(m));

export const SCALES = {
  major: { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  minor: { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  harmonic: { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  dorian: { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  mixolydian: { name: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  pentatonic: { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  minorpent: { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  blues: { name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
  chromatic: { name: 'Chromatic (every note)', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
};
export const DEFAULT_KEY = { tonic: 0, scale: 'major' };
const isMinorish = (scale) => ['minor', 'harmonic', 'dorian', 'minorpent', 'blues'].includes(scale);
export const keyName = (key = DEFAULT_KEY) => `${NOTE_NAMES[key.tonic]} ${key.scale === 'major' ? 'major' : key.scale === 'minor' ? 'minor' : SCALES[key.scale]?.name.toLowerCase() || 'major'}`;
export const scaleSteps = (key = DEFAULT_KEY) => SCALES[key.scale]?.steps || SCALES.major.steps;
export const inScale = (m, key = DEFAULT_KEY) => scaleSteps(key).includes((((Math.round(m) - key.tonic) % 12) + 12) % 12);

/** The nearest note of the key to a (fractional) MIDI pitch. */
export function nearestInScale(x, key = DEFAULT_KEY) {
  const steps = scaleSteps(key); let best = Math.round(x), bd = Infinity;
  for (let o = Math.floor(x) - 13; o <= Math.ceil(x) + 13; o++) {
    if (!steps.includes((((o - key.tonic) % 12) + 12) % 12)) continue;
    const d = Math.abs(o - x); if (d < bd) { bd = d; best = o; }
  }
  return best;
}
/** Move a note onto the scale (up when it is exactly between two scale notes). */
export const snapToScale = (m, key) => (inScale(m, key) ? m : inScale(m + 1, key) ? m + 1 : inScale(m - 1, key) ? m - 1 : nearestInScale(m, key));

/** The scale notes from `low` to `high` (inclusive). */
export function scaleNotes(key, low, high) { const out = []; for (let m = low; m <= high; m++) if (inScale(m, key)) out.push(m); return out; }

/* ---------------- Chords ---------------- */
export const CHORD_TYPES = {
  '': { name: 'major', notes: [0, 4, 7] }, m: { name: 'minor', notes: [0, 3, 7] }, dim: { name: 'diminished', notes: [0, 3, 6] }, aug: { name: 'augmented', notes: [0, 4, 8] },
  sus2: { name: 'sus2', notes: [0, 2, 7] }, sus4: { name: 'sus4', notes: [0, 5, 7] }, 7: { name: 'dominant 7th', notes: [0, 4, 7, 10] }, maj7: { name: 'major 7th', notes: [0, 4, 7, 11] },
  m7: { name: 'minor 7th', notes: [0, 3, 7, 10] }, m7b5: { name: 'half-diminished', notes: [0, 3, 6, 10] }, dim7: { name: 'diminished 7th', notes: [0, 3, 6, 9] }, 6: { name: 'major 6th', notes: [0, 4, 7, 9] },
  m6: { name: 'minor 6th', notes: [0, 3, 7, 9] }, add9: { name: 'add 9', notes: [0, 4, 7, 14] }, madd9: { name: 'minor add 9', notes: [0, 3, 7, 14] }, 9: { name: '9th', notes: [0, 4, 7, 10, 14] },
  maj9: { name: 'major 9th', notes: [0, 4, 7, 11, 14] }, m9: { name: 'minor 9th', notes: [0, 3, 7, 10, 14] }, 5: { name: 'power chord', notes: [0, 7, 12] },
};
const TYPE_LABEL = { m7b5: 'm7♭5' };
export const chordName = (root, type = '') => NOTE_NAMES[pc(root)] + (TYPE_LABEL[type] ?? type);

/** "Am7", "F#", "Bbmaj7", "C/E" (slash bass ignored) → { root, type } */
export function parseChord(s) {
  const m = String(s).trim().replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-Ga-g])([#b]?)([^/\s]*)/); if (!m) return null;
  let root = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  let t = m[3].replace(/^min(?!or)/, 'm').replace(/^minor/, 'm').replace(/^maj$/, '').replace(/^major$/, '').replace(/^M7/, 'maj7').replace(/^-/, 'm').replace(/^°7/, 'dim7').replace(/^°/, 'dim').replace(/^ø7?/, 'm7b5').replace(/^\+/, 'aug');
  if (!(t in CHORD_TYPES)) { const base = Object.keys(CHORD_TYPES).filter((k) => k && t.startsWith(k)).sort((a, b) => b.length - a.length)[0]; t = base ?? (t.startsWith('m') ? 'm' : ''); }
  root = ((root % 12) + 12) % 12; return { root, type: t };
}
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** The seven chords built on each step of the key (triads, or 7th chords). */
export function diatonicChords(key = DEFAULT_KEY, sevenths = false) {
  const parent = SCALES[key.scale]?.steps.length === 7 ? scaleSteps(key) : isMinorish(key.scale) ? SCALES.minor.steps : SCALES.major.steps;
  return parent.map((st, i) => {
    const third = (parent[(i + 2) % 7] - st + 12) % 12, fifth = (parent[(i + 4) % 7] - st + 12) % 12, sev = (parent[(i + 6) % 7] - st + 12) % 12;
    let type = third === 4 ? (fifth === 8 ? 'aug' : '') : fifth === 6 ? 'dim' : 'm';
    if (sevenths) type = type === '' ? (sev === 11 ? 'maj7' : '7') : type === 'm' ? 'm7' : type === 'dim' ? (sev === 9 ? 'dim7' : 'm7b5') : type;
    const root = (key.tonic + st) % 12; const r = ROMAN[i];
    const roman = type.startsWith('m') && !type.startsWith('maj') ? r.toLowerCase() : type.startsWith('dim') || type === 'm7b5' ? r.toLowerCase() + '°' : r;
    return { degree: i, root, type, name: chordName(root, type), roman };
  });
}

export const PROGRESSIONS = [
  { id: 'pop', name: 'Pop', hint: 'I – V – vi – IV', degrees: [0, 4, 5, 3] },
  { id: 'emotional', name: 'Emotional', hint: 'vi – IV – I – V', degrees: [5, 3, 0, 4] },
  { id: 'fifties', name: '50s / doo-wop', hint: 'I – vi – IV – V', degrees: [0, 5, 3, 4] },
  { id: 'rock', name: 'Rock', hint: 'I – IV – V – IV', degrees: [0, 3, 4, 3] },
  { id: 'jazz', name: 'Jazz', hint: 'ii7 – V7 – Imaj7', degrees: [1, 4, 0, 0], sevenths: true },
  { id: 'lofi', name: 'Lo-fi / neo soul', hint: 'IVmaj7 – iii7 – ii7 – Imaj7', degrees: [3, 2, 1, 0], sevenths: true },
  { id: 'canon', name: 'Canon', hint: 'I – V – vi – iii – IV – I – IV – V', degrees: [0, 4, 5, 2, 3, 0, 3, 4] },
  { id: 'epic', name: 'Epic (minor)', hint: 'i – VI – III – VII', degrees: [0, 5, 2, 6], minor: true },
  { id: 'flamenco', name: 'Flamenco (minor)', hint: 'i – VII – VI – V', degrees: [0, 6, 5, 4], minor: true, majorLast: true },
  { id: 'blues', name: '12-bar blues', hint: 'I7 – IV7 – V7', degrees: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4], dominant: true },
];

/** Chords ({ root, type, name }) for a named progression in a key. */
export function progressionChords(id, key = DEFAULT_KEY) {
  const p = PROGRESSIONS.find((x) => x.id === id) || PROGRESSIONS[0];
  const k = p.minor && !isMinorish(key.scale) ? { tonic: (key.tonic + 9) % 12, scale: 'minor' } : key; // relative minor
  const dia = diatonicChords(k, !!p.sevenths);
  return p.degrees.map((d, i) => {
    let { root, type } = dia[d];
    if (p.dominant) type = '7';
    if (p.majorLast && i === p.degrees.length - 1) type = '';
    return { root, type, name: chordName(root, type) };
  });
}

/** Choose the voicing of a chord closest to the previous one (smooth voice leading), around middle C. */
export function voiceChord(root, type, prev = null, { low = 52, high = 79, center = 62 } = {}) {
  const iv = (CHORD_TYPES[type] || CHORD_TYPES['']).notes.map((x) => x % 12); const n = iv.length; const pitches = [...new Set(iv)];
  let best = null, bestCost = Infinity;
  for (let inv = 0; inv < pitches.length; inv++) {
    for (let base = low - 12; base <= high; base++) {
      if (pc(base) !== (root + pitches[inv]) % 12) continue;
      const notes = [base]; let last = base;
      for (let j = 1; j < pitches.length; j++) { const want = (root + pitches[(inv + j) % pitches.length]) % 12; let m = last + 1; while (pc(m) !== want) m++; notes.push(m); last = m; }
      if (notes[0] < low || notes[notes.length - 1] > high) continue;
      const mid = (notes[0] + notes[notes.length - 1]) / 2;
      const cost = prev?.length ? notes.reduce((s, m) => s + Math.min(...prev.map((p) => Math.abs(p - m))), 0) + prev.reduce((s, p) => s + Math.min(...notes.map((m) => Math.abs(p - m))), 0) * 0.5 : Math.abs(mid - center) + inv * 0.5;
      if (cost < bestCost) { bestCost = cost; best = notes; }
    }
  }
  if (n > pitches.length && best) best.push(best[0] + 12); // add9 / power chord keep their upper note
  return best || iv.map((x) => 60 + root + x);
}
/** A bass note for a chord root, low on the neck (E1–D#3). */
export const bassNote = (root, low = 28) => { let m = low; while (pc(m) !== pc(root)) m++; return m < 31 ? m + 12 : m; };

/* ---------------- Key finding (Krumhansl–Kessler) ---------------- */
const KK_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KK_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function corr(a, b) { const n = a.length; const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let sab = 0, saa = 0, sbb = 0; for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sab += x * y; saa += x * x; sbb += y * y; } return sab / Math.sqrt(saa * sbb || 1); }
/** hist: 12 pitch-class weights (C..B) → the best matching key, with a 0–1 confidence. */
export function detectKey(hist) {
  const scores = [];
  for (let t = 0; t < 12; t++) {
    const rot = hist.map((_, i) => hist[(i + t) % 12]);
    scores.push({ tonic: t, scale: 'major', r: corr(rot, KK_MAJOR) }, { tonic: t, scale: 'minor', r: corr(rot, KK_MINOR) });
  }
  scores.sort((a, b) => b.r - a.r);
  const [a, b] = scores; return { tonic: a.tonic, scale: a.scale, confidence: Math.max(0, Math.min(1, (a.r - b.r) * 4 + a.r * 0.5)), name: keyName(a) };
}
export const sharpName = (m) => SHARP_NAMES[pc(m)] + (Math.floor(Math.round(m) / 12) - 1);

/** The chord a set of pitch classes most likely is → { root, type }. */
export function identifyChord(pcs) {
  const set = new Set([...pcs].map((p) => ((p % 12) + 12) % 12)); let best = null, bs = -Infinity;
  for (const r of set) for (const [type, def] of Object.entries(CHORD_TYPES)) {
    if (type === '5') continue; const tones = [...new Set(def.notes.map((x) => (r + x) % 12))];
    const hit = tones.filter((t) => set.has(t)).length, extra = [...set].filter((p) => !tones.includes(p)).length;
    const s = hit * 2 - extra * 1.5 - (tones.length - hit) * 1.6 + (type === '' || type === 'm' ? 0.4 : 0);
    if (s > bs) { bs = s; best = { root: r, type }; }
  }
  return best;
}
/** "A minor", "F# major", "Bb", "D dorian", "C# minor pentatonic" → { tonic, scale } or null. */
export function parseKey(s) {
  const m = String(s || '').trim().replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-Ga-g])([#b]?)\s*(.*)$/); if (!m) return null;
  const tonic = ((({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0)) % 12 + 12) % 12;
  const rest = m[3].toLowerCase().trim(); let scale = 'major';
  if (/pent/.test(rest)) scale = /min|^m\b/.test(rest) ? 'minorpent' : 'pentatonic';
  else if (/harm/.test(rest)) scale = 'harmonic'; else if (/dor/.test(rest)) scale = 'dorian'; else if (/mix/.test(rest)) scale = 'mixolydian';
  else if (/blues/.test(rest)) scale = 'blues'; else if (/chrom/.test(rest)) scale = 'chromatic'; else if (/^(m|min|minor)\b/.test(rest) || rest === 'm') scale = 'minor';
  return { tonic, scale };
}
