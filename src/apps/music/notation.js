// Enterprise Music sheet music: turns one track into a printable part.
// The notes are quantized to a grid (with eighth-note triplets where the playing fits them better), split into
// staves and voices, spelled from the song's key (and transposed for B♭, E♭ and F instruments), then engraved with
// VexFlow as staff notation, guitar-style tablature, fingering diagrams (ocarina, recorder, flute, tin whistle),
// harmonica tab, trumpet valves or trombone slide positions. Drum beats print on a percussion staff.
// Everything up to engrave() is plain data and runs anywhere; engrave() needs a document (it draws SVG).

export const TPB = 24; // ticks per beat: fits 1/32 notes and eighth-note triplets
export const BAR = 4 * TPB; // the app writes everything in 4/4
const mod = (n, m) => ((n % m) + m) % m;

/* ================= Keys and spelling ================= */
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11];
const LETTERS = 'cdefgab';
const NAMES = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// The app names pitch classes C C♯ D E♭ E F F♯ G A♭ A B♭ B; this is each as a major key on the circle of fifths.
const TONIC_FIFTHS = [0, 7, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
const MODE_SHIFT = { major: 0, pentatonic: 0, chromatic: 0, mixolydian: -1, dorian: -2, minor: -3, harmonic: -3, minorpent: -3, blues: -3 };
const MINORISH = new Set(['minor', 'harmonic', 'dorian', 'minorpent', 'blues']);
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6], FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3];
const ACC_TEXT = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };
const ACC_SIGN = { '-2': '𝄫', '-1': '♭', 0: '', 1: '♯', 2: '𝄪' };

/**
 * A key as written: its signature (fifths: + sharps, − flats), the VexFlow key name, and spell(p, next) which
 * names a MIDI pitch with a letter and accidental that fit the key (chromatic notes lean toward where the melody goes).
 */
export function keyInfo(key = { tonic: 0, scale: 'major' }) {
  const t = mod(Math.round(key.tonic || 0), 12), scale = key.scale || 'major';
  let fifths = TONIC_FIFTHS[t] + (MODE_SHIFT[scale] ?? 0);
  if (fifths > 6) fifths -= 12; else if (fifths < -6) fifths += 12;
  const sig = [0, 0, 0, 0, 0, 0, 0];
  if (fifths > 0) for (let i = 0; i < fifths; i++) sig[SHARP_ORDER[i]] = 1;
  else for (let i = 0; i < -fifths; i++) sig[FLAT_ORDER[i]] = -1;
  const pos = fifths + 1, majL = [3, 0, 4, 1, 5, 2, 6][mod(pos, 7)], majA = Math.floor(pos / 7);
  const vf = NAMES[majL] + (majA > 0 ? '#' : majA < 0 ? 'b' : '');
  const diat = (x) => { for (let L = 0; L < 7; L++) if (mod(LETTER_PC[L] + sig[L], 12) === x) return L; return -1; };
  const tonicL = Math.max(0, diat(t));
  const DEG = MINORISH.has(scale) ? [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6] : [0, 0, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];
  const white = (L, a) => (a === 1 && (L === 2 || L === 6)) || (a === -1 && (L === 0 || L === 3));
  const make = (p, L, acc) => { const octave = Math.floor((p - acc - LETTER_PC[L]) / 12) - 1; return { letter: L, acc, octave, key: `${LETTERS[L]}/${octave}`, step: octave * 7 + L }; };
  function spell(p, next) {
    const x = mod(p, 12), d = diat(x); if (d >= 0) return make(p, d, sig[d]);
    const cands = [], ls = diat(mod(x - 1, 12)), lf = diat(mod(x + 1, 12));
    if (ls >= 0) cands.push({ L: ls, acc: sig[ls] + 1, dir: 1 });
    if (lf >= 0) cands.push({ L: lf, acc: sig[lf] - 1, dir: -1 });
    // The key's usual spelling (raised 7th in minor) unless the note passes by step toward the next one.
    const tableL = (tonicL + DEG[mod(x - t, 12)]) % 7, leading = MINORISH.has(scale) && mod(x - t, 12) === 11; let best = null, bs = Infinity;
    for (const c of cands) {
      let s = 0; if (Math.abs(c.acc) >= 2) s += 10; if (white(c.L, c.acc) && Math.abs(fifths) < 5) s += 5;
      if (next != null && next !== p && Math.abs(next - p) <= 2 && Math.sign(next - p) === c.dir) s -= 2;
      if (c.L === tableL) s -= leading ? 2.5 : 1;
      if (s < bs) { bs = s; best = c; }
    }
    if (!best) { const L = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][x]; return make(p, L, x - LETTER_PC[L]); }
    return make(p, best.L, best.acc);
  }
  return { fifths, sig, vf, spell };
}
/** "B♭", "F♯" … for a spelled note (for labels). */
export const spelledName = (sp) => NAMES[sp.letter] + ACC_SIGN[sp.acc];
/** The key a transposing instrument reads: concert key moved up by `semis`. */
export const transposeKey = (key, semis) => ({ tonic: mod((key?.tonic || 0) + semis, 12), scale: key?.scale || 'major' });
/** "in B♭", "in E♭", "in F" for transposing instruments (empty for C instruments and octave transpositions). */
export function transposedName(written) {
  const w = mod(written || 0, 12); return ({ 2: 'in B♭', 9: 'in E♭', 7: 'in F', 3: 'in A', 10: 'in D', 5: 'in G' })[w] || '';
}

/* ================= Quantizing ================= */
/**
 * Snaps notes ({t, d} in beats) to `grid` ticks (12 = eighths, 6 = sixteenths, 3 = 32nds). A beat whose notes sit
 * clearly closer to eighth-note triplets is snapped to thirds of a beat instead and reported in `tri`.
 */
export function quantize(events, { grid = 6, triplets = true } = {}) {
  const raw = events.filter((e) => Number.isFinite(e.t) && Number.isFinite(e.d) && e.d > 0).map((e) => ({ s: Math.max(0, e.t * TPB), e: Math.max(0, (e.t + e.d) * TPB), p: Math.round(e.p), sp: Math.round(e.sp ?? e.p), v: e.v ?? 0.8 }));
  const pts = new Map();
  const add = (x) => { const b = Math.floor(x / TPB + 1e-6), o = x - b * TPB; if (o > 0.5 && o < TPB - 0.5) { if (!pts.has(b)) pts.set(b, []); pts.get(b).push(o); } };
  for (const n of raw) { add(n.s); add(n.e); }
  const tri = new Set();
  if (triplets) for (const [b, os] of pts) {
    let eS = 0, eT = 0, off = 0;
    for (const o of os) { const ds = Math.abs(o - Math.round(o / grid) * grid), dt = Math.abs(o - Math.round(o / 8) * 8); eS += ds * ds; eT += dt * dt; if (ds > 1.5) off++; }
    if (off && eT < eS * 0.5) tri.add(b);
  }
  const snap = (x) => { const b = Math.floor(x / TPB + 1e-6), g = tri.has(b) ? 8 : grid; return b * TPB + Math.round((x - b * TPB) / g) * g; };
  const unit = (x) => (tri.has(Math.floor(x / TPB)) ? 8 : grid);
  const byKey = new Map();
  for (const n of raw) {
    const s = snap(n.s); let e = snap(n.e); if (e <= s) e = s + unit(s);
    const k = s + ':' + n.p, old = byKey.get(k); if (!old || old.e < e) byKey.set(k, { s, e, p: n.p, sp: n.sp, v: n.v });
  }
  const notes = [...byKey.values()].sort((a, b) => a.s - b.s || b.p - a.p);
  // Legato playing: a note that runs a little into the next one is cut where the next starts.
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]; let cut = Infinity;
    for (let j = i + 1; j < notes.length && notes[j].s < n.e; j++) if (notes[j].s > n.s) { cut = notes[j].s; break; }
    if (cut < Infinity && n.e - cut <= Math.max(grid, (n.e - n.s) * 0.25)) n.e = cut;
  }
  return { notes, tri };
}

/* ================= Voices and durations ================= */
/** Splits one staff into a top voice and (only when rhythms differ) a lower voice. */
export function splitVoices(notes) {
  const groups = new Map();
  for (const n of notes) { const k = n.s + ':' + n.e; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); }
  const v1 = [], v2 = [];
  for (const g of groups.values()) {
    const top = Math.max(...g.map((n) => n.p)), s = g[0].s;
    const under = notes.some((n) => !g.includes(n) && n.p > top && n.s <= s && n.e > s);
    (under ? v2 : v1).push(...g);
  }
  return v2.length ? [v1, v2] : [v1];
}

// [ticks, VexFlow duration, dots]
const VALUES = [[96, 'w', 0], [72, 'h', 1], [48, 'h', 0], [36, 'q', 1], [24, 'q', 0], [18, '8', 1], [12, '8', 0], [9, '16', 1], [6, '16', 0], [3, '32', 0]];
const valueOf = (L) => VALUES.find((v) => v[0] === L);
function noteFits(s, L) {
  const e = s + L, crossesBeat = [24, 48, 72].some((b) => s < b && b < e);
  if (!crossesBeat) return true;
  if (s % 24 === 0) return true; // starting on a beat, a note may hold over beats
  if (s % 12 === 0) return (L === 24 || L === 36) && e <= (s < 48 ? 48 : 96); // off-beat syncopation inside half a bar
  return false;
}
/** Breaks a sounding stretch (position s in the bar, L ticks) into notatable, tied pieces. */
export function splitDuration(s, L, rest, triBeat) {
  const out = [];
  while (L > 0) {
    const b = Math.floor(s / 24);
    if (triBeat(b)) { // inside a triplet beat: thirds and two-thirds of the beat
      const o = s - b * 24, room = 24 - o; let v = Math.min(L, room);
      if (o === 0 && v >= 24) { out.push({ s, L: 24, dur: 'q', dots: 0, tri: false }); s += 24; L -= 24; continue; }
      v = v >= 16 && (o % 8 === 0) && !(rest && o === 8) ? 16 : 8; v = Math.min(v, L);
      out.push({ s, L: v, dur: v === 16 ? 'q' : '8', dots: 0, tri: true }); s += v; L -= v; continue;
    }
    let pick = null;
    if (rest) {
      if (s === 0 && L >= 96) pick = valueOf(96);
      else for (const v of [48, 24, 12, 6, 3]) if (v <= L && s % v === 0 && !beatAhead(s, v, triBeat)) { pick = valueOf(v); break; }
    } else {
      for (const v of VALUES) if (v[0] <= L && noteFits(s, v[0]) && (v[0] !== 96 || s === 0) && !beatAhead(s, v[0], triBeat)) { pick = v; break; }
    }
    if (!pick) pick = [Math.min(L, 3), '32', 0];
    out.push({ s, L: pick[0], dur: pick[1], dots: pick[2], tri: false }); s += pick[0]; L -= pick[0];
  }
  return out;
}
// A straight note must not run into a triplet beat (it is cut at that beat and tied).
function beatAhead(s, L, triBeat) { for (let b = Math.floor(s / 24) + 1; b * 24 < s + L; b++) if (triBeat(b)) return true; return false; }

/** One voice → bars of events: rests and chords, with ties between pieces and across bar lines. */
export function voiceBars(notes, nBars, tri, barOffset = 0) {
  const bounds = new Set();
  for (let b = 0; b <= nBars; b++) bounds.add(b * BAR);
  for (const n of notes) { bounds.add(Math.min(n.s, nBars * BAR)); bounds.add(Math.min(n.e, nBars * BAR)); }
  for (const b of tri) { bounds.add(b * TPB); bounds.add((b + 1) * TPB); }
  const xs = [...bounds].filter((x) => x >= 0 && x <= nBars * BAR).sort((a, b) => a - b);
  const bars = Array.from({ length: nBars }, () => []);
  const sorted = [...notes].sort((a, b) => a.s - b.s); let k = 0; const active = new Set();
  for (let i = 0; i + 1 < xs.length; i++) {
    const x = xs[i], y = xs[i + 1]; if (y <= x) continue;
    while (k < sorted.length && sorted[k].s <= x) active.add(sorted[k++]);
    for (const n of [...active]) if (n.e <= x) active.delete(n);
    const bar = Math.floor(x / BAR); if (bar >= nBars) break;
    const sounding = [...active].sort((a, b) => a.p - b.p);
    const triBeat = (beat) => tri.has(bar * 4 + beat);
    const pieces = splitDuration(x - bar * BAR, y - x, !sounding.length, triBeat);
    pieces.forEach((pc, j) => {
      const last = j === pieces.length - 1;
      bars[bar].push({ ...pc, s: pc.s, rest: !sounding.length, notes: sounding.map((n) => ({ n, cont: n.s < x + (pc.s - (x - bar * BAR)), tie: !last || n.e > y })) });
    });
  }
  // Merge rests that the slicing left side by side when they make one tidy rest.
  for (const evs of bars) for (let i = 0; i + 1 < evs.length; i++) {
    const a = evs[i], b = evs[i + 1];
    if (a.rest && b.rest && !a.tri && !b.tri && a.s + a.L === b.s) {
      const m = splitDuration(a.s, a.L + b.L, true, () => false);
      if (m.length === 1) { evs.splice(i, 2, { ...m[0], rest: true, notes: [] }); i--; }
    }
  }
  return bars;
}

/* ================= Fingerings and tabs ================= */
// 12-hole ocarina, from the lowest note (A) up two octaves less a fourth. Holes: 1-4 right hand (1 at the tail),
// 10, 5, 6, 7 left hand (7 at the round end), 11 and 12 the small sub-holes, 8 and 9 the thumb holes.
// Each entry lists the covered holes (checked against two published charts).
const OCARINA = [
  '1 2 3 4 5 6 7 8 9 10 11 12', '1 2 3 4 5 6 7 8 9 10 11', '1 2 3 4 5 6 7 8 9 10 12', '1 2 3 4 5 6 7 8 9 10', '2 3 4 5 6 7 8 9 10 12',
  '2 3 4 5 6 7 8 9 10', '3 4 5 6 7 8 9 10 12', '3 4 5 6 7 8 9 10', '4 5 6 7 8 9 10', '2 5 6 7 8 9 10', '5 6 7 8 9 10', '2 6 7 8 9 10',
  '6 7 8 9 10', '2 7 8 9 10', '7 8 9 10', '8 9 10', '2 9 10', '9 10', '2 10', '10', '',
].map((s) => new Set(s ? s.split(' ').map(Number) : []));
// Baroque (English) recorder fingering from the lowest note: T thumb, t half thumb (pinched), 1-7 holes, h = half (one of a double hole).
const RECORDER = [
  'T 1 2 3 4 5 6 7', 'T 1 2 3 4 5 6 7h', 'T 1 2 3 4 5 6', 'T 1 2 3 4 5 6h', 'T 1 2 3 4 5', 'T 1 2 3 4 6 7', 'T 1 2 3 5 6', 'T 1 2 3', 'T 1 2 4 5 6',
  'T 1 2', 'T 1 3 4', 'T 1', 'T 2', '1 2', '2', '1 2 3 4 5 6', 't 1 2 3 4 5', 't 1 2 3 4 6', 't 1 2 3 5', 't 1 2 3', 't 1 2 4', 't 1 2',
  't 1 2 3 5 6', 't 1 2 4 5', 't 1 4 5',
].map((s) => s.split(' '));
// Six-hole tin whistle from the bottom note; h = half-hole, + = blow harder (second octave).
const WHISTLE = (() => {
  const low = ['1 2 3 4 5 6', '1 2 3 4 5 6h', '1 2 3 4 5', '1 2 3 4 5h', '1 2 3 4', '1 2 3', '1 2 3h', '1 2', '1 2h', '1', '2 3', ''];
  // second octave: the same fingers blown harder; high C♮ half-holes the top hole, top D opens it
  return [...low, ...low.slice(0, 10).map((s) => s + ' +'), '1h +', '+', '2 3 4 5 6 +'].map((s) => s.split(' ').filter(Boolean));
})();
// Boehm flute by written pitch from C4: T thumb B key, Tb thumb B♭ lever, 1-3 left hand, G G♯ key, 4-6 right hand,
// E E♭ key, c foot C♯ roller, C foot C, d / D first / second trill keys.
const FLUTE = [
  'T 1 2 3 4 5 6 C c', 'T 1 2 3 4 5 6 c', 'T 1 2 3 4 5 6', 'T 1 2 3 4 5 6 E', 'T 1 2 3 4 5 E', 'T 1 2 3 4 E', 'T 1 2 3 6 E', 'T 1 2 3 E',
  'T 1 2 3 G E', 'T 1 2 E', 'T 1 4 E', 'T 1 E', '1 E', 'E', 'T 2 3 4 5 6', 'T 2 3 4 5 6 E', 'T 1 2 3 4 5 E', 'T 1 2 3 4 E', 'T 1 2 3 6 E',
  'T 1 2 3 E', 'T 1 2 3 G E', 'T 1 2 E', 'T 1 4 E', 'T 1 E', '1 E', 'E', 'T 2 3 E', 'T 1 2 3 G 4 5 6 E', 'T 1 2 4 5 E', 'T 1 3 4 E',
  'T 1 3 6 E', '1 2 3 E', '2 3 G E', 'T 2 4 E', 'T 4 d', 'T 1 3 D', '1 2 3 G 4',
].map((s) => s.split(' '));
// C diatonic (Richter) harmonica: plain number = blow, −number = draw, ' = bend down a half step each, o = overblow/overdraw.
const HARMONICA = {
  60: '1', 61: "-1'", 62: '-1', 63: '1o', 64: '2', 65: "-2''", 66: "-2'", 67: '-2', 68: "-3'''", 69: "-3''", 70: "-3'", 71: '-3', 72: '4', 73: "-4'",
  74: '-4', 75: '4o', 76: '5', 77: '-5', 78: '5o', 79: '6', 80: "-6'", 81: '-6', 82: '6o', 83: '-7', 84: '7', 85: '7o', 86: '-8', 87: "8'", 88: '8',
  89: '-9', 90: "9'", 91: '9', 92: '9o', 93: '-10', 94: "10''", 95: "10'", 96: '10',
};
// B♭ trumpet valves by written pitch (F♯3 to D6).
const VALVES = { 54: '123', 55: '13', 56: '23', 57: '12', 58: '1', 59: '2', 60: '0', 61: '123', 62: '13', 63: '23', 64: '12', 65: '1', 66: '2', 67: '0', 68: '23', 69: '12', 70: '1', 71: '2', 72: '0', 73: '12', 74: '1', 75: '2', 76: '0', 77: '1', 78: '2', 79: '0', 80: '23', 81: '12', 82: '1', 83: '2', 84: '0', 85: '12', 86: '1' };
// Tenor trombone slide positions by sounding pitch (E2 to F5).
const SLIDE = { 40: 7, 41: 6, 42: 5, 43: 4, 44: 3, 45: 2, 46: 1, 47: 7, 48: 6, 49: 5, 50: 4, 51: 3, 52: 2, 53: 1, 54: 5, 55: 4, 56: 3, 57: 2, 58: 1, 59: 4, 60: 3, 61: 2, 62: 1, 63: 3, 64: 2, 65: 1, 66: 3, 67: 2, 68: 3, 69: 2, 70: 1, 71: 2, 72: 1, 73: 2, 74: 1, 75: 3, 76: 2, 77: 1 };

/** The fingering for a sounding pitch on a fingered wind instrument, or null when the chart has none. */
export function fingering(inst, p) {
  const tab = inst?.tab; if (!tab) return null;
  if (tab.kind === 'fingers') {
    if (tab.chart === 'flute') { const i = p + (inst.written || 0) - 60; return FLUTE[i] ? { chart: 'flute', keys: FLUTE[i] } : null; }
    const i = p - tab.low, table = { ocarina: OCARINA, recorder: RECORDER, whistle: WHISTLE }[tab.chart];
    const f = table?.[i]; if (!f) return null;
    return tab.chart === 'ocarina' ? { chart: 'ocarina', holes: f } : { chart: tab.chart, keys: f };
  }
  return null;
}
/** Short text written under a note: harmonica holes, trumpet valves or trombone positions. */
export function tabText(inst, p) {
  const k = inst?.tab?.kind;
  if (k === 'harmonica') return HARMONICA[p] ?? null;
  if (k === 'valves') return VALVES[p + (inst.written || 0)] ?? null;
  if (k === 'slide') return SLIDE[p] != null ? String(SLIDE[p]) : null;
  return null;
}
/** Harmonica chords: neighbouring holes played together read "4 5 6" (blow) or "-4 5 6" (draw). */
function harmonicaChord(ps) {
  const t = ps.map((p) => HARMONICA[p]); if (t.some((x) => x == null)) return HARMONICA[Math.max(...ps)] ?? null;
  const draw = t.every((x) => x.startsWith('-')), blow = t.every((x) => /^\d+$/.test(x));
  const holes = t.map((x) => parseInt(x.replace('-', ''), 10)).sort((a, b) => a - b);
  if ((draw || blow) && holes.every((h, i) => !i || h === holes[i - 1] + 1)) return (draw ? '-' : '') + holes.join(' ');
  return HARMONICA[Math.max(...ps)];
}

/**
 * Chooses a string and fret for every note of every chord so the hand moves as little as possible
 * (dynamic programming over the whole part). strings are open-string MIDI pitches, highest string first.
 */
export function assignFrets(chords, tab) {
  const S = tab.strings, maxF = tab.frets ?? 20;
  const fretOf = (si, p) => {
    if (tab.short === si) { if (p === S[si]) return 0; const f = p - S[si] + 5; return f > 5 && f <= maxF ? f : -1; }
    const f = p - S[si]; return f >= 0 && f <= maxF ? f : -1;
  };
  const local = (c) => {
    const fr = c.pos.filter((x) => x.fret > 0).map((x) => x.fret);
    const span = fr.length > 1 ? Math.max(...fr) - Math.min(...fr) : 0;
    return (span > 3 ? (span - 3) * 4 : 0) + span * 0.3 + (fr.length ? fr.reduce((a, b) => a + b, 0) / fr.length : 0) * 0.06 + c.missing * 25;
  };
  const center = (c) => { const fr = c.pos.filter((x) => x.fret > 0).map((x) => x.fret); return fr.length ? fr.reduce((a, b) => a + b, 0) / fr.length : null; };
  const options = chords.map((ps) => {
    const pitches = [...new Set(ps)].sort((a, b) => b - a).slice(0, S.length), res = [];
    const rec = (i, used, pos, missing) => {
      if (res.length > 400) return;
      if (i === pitches.length) { res.push({ pos: [...pos], missing }); return; }
      let any = false;
      for (let si = 0; si < S.length; si++) { if (used & (1 << si)) continue; const f = fretOf(si, pitches[i]); if (f < 0) continue; any = true; pos.push({ str: si + 1, fret: f, p: pitches[i] }); rec(i + 1, used | (1 << si), pos, missing); pos.pop(); }
      if (!any || pitches.length > 1) rec(i + 1, used, pos, missing + 1);
    };
    rec(0, 0, [], 0);
    return res.map((c) => ({ ...c, cost: local(c), ctr: center(c) })).sort((a, b) => a.cost - b.cost).slice(0, 24);
  });
  // Viterbi over the choices
  let prev = null;
  const back = [];
  for (let i = 0; i < options.length; i++) {
    const cur = options[i].map((c) => ({ c, total: c.cost, from: -1 }));
    if (prev) for (const x of cur) {
      let best = Infinity, bi = -1;
      prev.forEach((pv, j) => { const a = pv.c.ctr ?? pv.lastCtr, b = x.c.ctr; const move = a == null || b == null ? 0 : Math.abs(a - b) * 0.6; const t = pv.total + move; if (t < best) { best = t; bi = j; } });
      x.total += best === Infinity ? 0 : best; x.from = bi; x.lastCtr = x.c.ctr ?? prev[bi]?.lastCtr ?? prev[bi]?.c.ctr ?? null;
    } else for (const x of cur) x.lastCtr = x.c.ctr;
    back.push(cur); prev = cur.length ? cur : prev;
  }
  const out = new Array(options.length).fill(null).map(() => []);
  let idx = -1, bestT = Infinity; const lastRow = back[back.length - 1] || [];
  lastRow.forEach((x, j) => { if (x.total < bestT) { bestT = x.total; idx = j; } });
  for (let i = back.length - 1; i >= 0 && idx >= 0; i--) { const x = back[i][idx]; if (!x) break; out[i] = x.c.pos; idx = x.from; }
  return out;
}
/** Open-string names, lowest string first ("E A D G B E"). */
export function tuningName(tab) {
  const N = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const order = tab.strings.map((p, i) => ({ p, i })).filter((x) => x.i !== tab.short).sort((a, b) => a.p - b.p).map((x) => N[mod(x.p, 12)]);
  if (tab.short != null) order.unshift(N[mod(tab.strings[tab.short], 12)].toLowerCase());
  return order.join(' ');
}

/* ================= Building a part ================= */
const CLEF_LINES = { treble: 30, bass: 18, alto: 24, percussion: 30 }; // diatonic step of each clef's bottom line
export const REST_KEY = { treble: ['b/4', 'e/5', 'f/4'], bass: ['d/3', 'g/3', 'a/2'], alto: ['c/4', 'f/4', 'g/3'], percussion: ['b/4', 'e/5', 'f/4'] };

/**
 * Everything needed to print one instrument's part.
 * events: [{t, d, p, v}] in beats from the song start (sounding pitch). opts: key, grid, triplets, concert, layout
 * ('notes' | 'tab' | 'notes+tab' for fretted instruments), marks (false: no fingering charts or numbers under the
 * notes), bars (force a length).
 */
export function buildPart(events, inst, opts = {}) {
  const written = opts.concert ? 0 : inst.written || 0;
  const key = keyInfo(opts.concert ? opts.key : transposeKey(opts.key, written));
  const grid = opts.grid || 6, triplets = opts.triplets !== false;
  const end = events.reduce((m, e) => Math.max(m, e.t + e.d), 0);
  const nBars = Math.max(1, opts.bars || Math.ceil(end / 4 - 1e-6));
  const tabDef = inst.tab?.kind === 'frets' ? inst.tab : null;
  const layout = tabDef ? opts.layout || 'notes+tab' : 'notes';
  const staves = [];
  if (layout !== 'tab') {
    let defs;
    if (inst.clef === 'grand') defs = [{ clef: 'treble', pick: (p) => p >= 60 }, { clef: 'bass', pick: (p) => p < 60 }];
    else {
      let clef = inst.clef === 'alto' ? 'alto' : inst.clef === 'bass' || inst.bass ? 'bass' : 'treble';
      if (!inst.clef && !inst.bass && !inst.written && events.length) { // free instruments (synths, voice) pick the clef that fits
        const ps = events.map((e) => e.p).sort((a, b) => a - b); if (ps[Math.floor(ps.length / 2)] < 55) clef = 'bass';
      }
      defs = [{ clef, pick: () => true }];
    }
    for (const d of defs) {
      const q = quantize(events.filter((e) => d.pick(e.p)).map((e) => ({ ...e, p: e.p + written, sp: e.p })), { grid, triplets });
      const voices = q.notes.length ? splitVoices(q.notes) : [[]];
      for (const v of voices) spellVoice(v, key);
      staves.push({ clef: d.clef, clefAnno: d.clef === 'treble' && inst.clef !== 'grand' ? (written === 12 && !inst.bass ? '8vb' : written === -12 ? '8va' : '') : '', tri: q.tri, voices: voices.map((v) => voiceBars(v, nBars, q.tri)), notes: q.notes });
    }
  }
  let tab = null;
  if (tabDef) {
    const q = quantize(events, { grid, triplets });
    const bars = voiceBars(q.notes, nBars, q.tri);
    const attacks = []; for (const evs of bars) for (const ev of evs) if (!ev.rest) { const fresh = ev.notes.filter((x) => !x.cont).map((x) => x.n.p); if (fresh.length) attacks.push({ ev, ps: fresh }); }
    const frets = assignFrets(attacks.map((a) => a.ps), tabDef);
    attacks.forEach((a, i) => { a.ev.frets = frets[i]; });
    tab = { def: tabDef, tri: q.tri, bars, tuning: tuningName(tabDef) };
  }
  const extra = opts.marks === false ? null : inst.tab?.kind === 'fingers' ? 'fingers' : ['harmonica', 'valves', 'slide'].includes(inst.tab?.kind) ? 'text' : null;
  const range = inst.range || [0, 127];
  const outside = events.filter((e) => e.p < range[0] || e.p > range[1]).length;
  return { inst, key, written, nBars, staves, tab, extra, layout, outside, count: events.length };
}
function spellVoice(notes, key) {
  const sorted = [...notes].sort((a, b) => a.s - b.s || a.p - b.p);
  for (let i = 0; i < sorted.length; i++) {
    const n = sorted[i]; let next = null;
    for (let j = i + 1; j < sorted.length; j++) if (sorted[j].s > n.s) { const s0 = sorted[j].s; let best = null; for (let k = j; k < sorted.length && sorted[k].s === s0; k++) if (best == null || Math.abs(sorted[k].p - n.p) < Math.abs(best - n.p)) best = sorted[k].p; next = best; break; }
    n.spell = key.spell(n.p, next);
  }
}
/**
 * A drum part from hits: [{ s: sixteenth-note step from the song start, row: kit row name ("Kick", "Closed hat"…) }].
 * Hands are written with stems up, kick (and other foot sounds) with stems down, on a percussion staff.
 */
export function buildDrumPart(hits, opts = {}) {
  const hands = [], feet = [];
  for (const hit of hits) { const m = DRUM_MAP(hit.row); if (!m || !(hit.s >= 0)) continue; const s = Math.round(hit.s) * 6; (m.foot ? feet : hands).push({ s, e: s + 6, p: m.step, d: m }); }
  const last = Math.max(0, ...hands.map((n) => n.e), ...feet.map((n) => n.e));
  const bars = Math.max(1, opts.bars || Math.ceil(last / BAR));
  const mk = (list) => { const byS = new Map(); for (const n of list) { const k = n.s + ':' + n.p; if (!byS.has(k)) byS.set(k, n); } return [...byS.values()]; };
  const tri = new Set();
  // A hit rings until the next hit in its voice or the next beat, whichever is first: that reads like a drummer's part.
  const ring = (list) => { const starts = [...new Set(list.map((n) => n.s))].sort((a, b) => a - b); for (const n of list) { const nx = starts.find((x) => x > n.s) ?? Infinity; const beatEnd = (Math.floor(n.s / 24) + 1) * 24; n.e = Math.min(nx, Math.max(n.s + 6, Math.min(beatEnd, nx))); } return list; };
  const voices = [ring(mk(hands)), ring(mk(feet))].filter((v, i) => v.length || i === 0);
  for (const v of voices) for (const n of v) n.spell = { key: n.d.key, letter: 0, acc: 0, octave: 0, step: n.d.stepNo, head: n.d.head, drum: n.d };
  return {
    inst: { id: 'drums', name: opts.name || 'Drums' }, drums: true, key: keyInfo({ tonic: 0, scale: 'major' }), written: 0, nBars: bars, layout: 'notes', extra: null, outside: 0,
    count: hands.length + feet.length,
    staves: [{ clef: 'percussion', clefAnno: '', tri, voices: voices.map((v) => voiceBars(v, bars, tri)), notes: voices.flat() }], tab: null,
  };
}
// Drum kit rows → staff position and notehead (standard drum-set notation).
function DRUM_MAP(row) {
  const r = row.toLowerCase();
  const at = (key, stepNo, head = '', foot = false) => ({ key: key + (head ? '/' + head : ''), stepNo, head, foot, step: stepNo });
  if (/kick|808 kick|bass drum/.test(r)) return at('f/4', 31, '', true);
  if (/cross-stick|rim/.test(r)) return at('c/5', 35, 'x2');
  if (/snare|clap|brush snare/.test(r)) return at('c/5', 35, /clap/.test(r) ? 'x2' : '');
  if (/closed hat|hat|hi-hat/.test(r) && !/open/.test(r)) return at('g/5', 39, 'x2');
  if (/open hat/.test(r)) return { ...at('g/5', 39, 'x2'), open: true };
  if (/crash/.test(r)) return at('a/5', 40, 'x2');
  if (/ride/.test(r)) return at('f/5', 38, 'x2');
  if (/swirl/.test(r)) return at('c/5', 35, 'x2');
  if (/low conga|floor tom/.test(r)) return at('a/4', 33);
  if (/high conga|tom|bongo/.test(r)) return at('e/5', 37);
  if (/cajón|cajon/.test(r)) return at('f/4', 31, '', true);
  if (/tambourine|shaker|cowbell|claves/.test(r)) return at('b/5', 41, /cowbell/.test(r) ? 'tu' : 'x2');
  return at('c/5', 35, 'x2');
}

// With two voices on a staff, a rest in one voice moves up (top voice) or down (lower voice) until it clears the other.
const REST_HALF = { w: 1, h: 1, q: 3, 8: 2, 16: 3, 32: 4 };
function restKey(st, vi, bar, ev) {
  const base = CLEF_LINES[st.clef], other = st.voices[1 - vi]?.[bar] || [], s0 = ev.s, s1 = ev.s + ev.L, hh = REST_HALF[ev.dur] ?? 2;
  let lo = Infinity, hi = -Infinity;
  for (const o of other) if (!o.rest && o.s < s1 && o.s + o.L > s0) for (const x of o.notes) { lo = Math.min(lo, x.n.spell.step); hi = Math.max(hi, x.n.spell.step); }
  let r;
  if (vi === 0) { r = base + 6; if (hi > -Infinity) while (r - hh < hi + 2) r += 2; }
  else { r = base + 2; if (lo < Infinity) while (r + hh > lo - 2) r -= 2; }
  return `${LETTERS[mod(r, 7)]}/${Math.floor(r / 7)}`;
}

/* ================= Fingering diagrams (SVG) ================= */
const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
// Ocarina holes in a 100 × 64 box, seen from above as you play (mouthpiece toward you, round end on the left).
const OC_HOLES = {
  7: [11, 35, 5.2], 6: [23, 31, 5.2], 5: [33, 25, 5.2], 10: [40, 16, 5.2], 4: [56, 24, 5.2], 3: [63, 15.5, 5.2], 2: [73, 10.5, 5.2], 1: [85, 8.5, 5.2],
  11: [25, 41.5, 3.3], 12: [53, 12.5, 3.3], 8: [25, 58, 4.6], 9: [55, 54, 4.6],
};
// Drawing sizes (w, h) and the scale each chart is printed at.
const DIAGRAM = { ocarina: { w: 58, h: 38, k: 1.15 }, recorder: { w: 15, h: 66, k: 1.3 }, whistle: { w: 10, h: 56, k: 1.3 }, flute: { w: 20, h: 74, k: 1.4 } };
/** The printed size of one fingering chart. */
export const diagramSize = (chart) => { const d = DIAGRAM[chart]; return d ? { w: d.w * d.k, h: d.h * d.k } : null; };
/** Draws one fingering diagram into an SVG group at (x, y) = top-left. */
export function drawFingering(parent, f, x, y, mul = 1) {
  const g = el('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${((DIAGRAM[f.chart]?.k ?? 1) * mul).toFixed(3)})`, class: 'fg' }); parent.appendChild(g);
  const hole = (cx, cy, r, state, extra = {}) => {
    g.appendChild(el('circle', { cx, cy, r, fill: state === 1 ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.8, ...extra }));
    if (state === 0.5) g.appendChild(el('path', { d: `M${cx} ${cy - r} A${r} ${r} 0 0 0 ${cx} ${cy + r} Z`, fill: '#111' }));
  };
  if (f.chart === 'ocarina') {
    const s = DIAGRAM.ocarina.w / 100; const gg = el('g', { transform: `scale(${s})` }); g.appendChild(gg);
    gg.appendChild(el('path', { d: 'M4 41 C1 30 10 24 26 18 C46 10 70 3 92 2 C98 2 99 8 95 11 C82 20 68 29 52 35 L50 47 C47 49 41 49 38 47 L37 41 C28 45 8 50 4 41 Z', fill: '#fff', stroke: '#111', 'stroke-width': 1.6 }));
    gg.appendChild(el('line', { x1: 6, y1: 52, x2: 70, y2: 52, stroke: '#999', 'stroke-width': 0.8, 'stroke-dasharray': '2 2' }));
    for (const [id, [cx, cy, r]] of Object.entries(OC_HOLES)) {
      gg.appendChild(el('circle', { cx, cy, r, fill: f.holes.has(+id) ? '#111' : '#fff', stroke: '#111', 'stroke-width': 1.3 }));
    }
    return g;
  }
  const keys = new Set(f.keys); const has = (k) => keys.has(k);
  if (f.chart === 'recorder') {
    const cx = 9, r = 2.6; let yy = 4;
    hole(2.8, yy + 1, 2.3, has('T') ? 1 : has('t') ? 0.5 : 0); // thumb, behind the instrument
    for (const i of [1, 2, 3]) { yy += 7; hole(cx, yy, r, has(String(i)) ? 1 : 0); }
    g.appendChild(el('line', { x1: cx - 4, y1: yy + 4.5, x2: cx + 4, y2: yy + 4.5, stroke: '#111', 'stroke-width': 0.6 }));
    for (const i of [4, 5]) { yy += 8; hole(cx, yy, r, has(String(i)) ? 1 : 0); }
    for (const i of [6, 7]) { // double holes: big + small; "h" covers only the big one
      yy += 8; const full = has(String(i)), half = has(i + 'h');
      hole(cx - 1.6, yy, 2.1, full || half ? 1 : 0); hole(cx + 2.6, yy, 1.4, full ? 1 : 0);
    }
    return g;
  }
  if (f.chart === 'whistle') {
    const cx = 5, r = 2.7; let yy = 2;
    for (const i of [1, 2, 3]) { yy += 7; hole(cx, yy, r, has(String(i)) ? 1 : has(i + 'h') ? 0.5 : 0); }
    g.appendChild(el('line', { x1: 0.5, y1: yy + 4.5, x2: 9.5, y2: yy + 4.5, stroke: '#111', 'stroke-width': 0.6 }));
    for (const i of [4, 5, 6]) { yy += 7; hole(cx, yy, r, has(String(i)) ? 1 : has(i + 'h') ? 0.5 : 0); }
    if (has('+')) { const t = el('text', { x: cx, y: yy + 11, 'text-anchor': 'middle', 'font-size': 9, 'font-family': 'Arial, Helvetica, sans-serif', 'font-weight': 700, fill: '#111' }); t.textContent = '+'; g.appendChild(t); }
    return g;
  }
  if (f.chart === 'flute') {
    const cx = 9, r = 2.6; let yy = 3;
    // thumb keys: B (round) with the B♭ lever beside it
    hole(cx - 5, yy + 1.5, 2.1, has('T') ? 1 : 0); g.appendChild(el('rect', { x: cx - 2.4, y: yy - 0.5, width: 2.4, height: 4, rx: 1, fill: has('Tb') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.7 }));
    for (const i of [1, 2, 3]) { yy += 7; hole(cx, yy, r, has(String(i)) ? 1 : 0); }
    g.appendChild(el('ellipse', { cx: cx + 6.5, cy: yy + 1.5, rx: 2.2, ry: 1.5, fill: has('G') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.7 })); // G♯ key
    g.appendChild(el('line', { x1: cx - 4, y1: yy + 4.8, x2: cx + 4, y2: yy + 4.8, stroke: '#111', 'stroke-width': 0.6 }));
    yy += 8; hole(cx, yy, r, has('4') ? 1 : 0);
    g.appendChild(el('rect', { x: cx + 4.2, y: yy + 1.5, width: 3.4, height: 1.8, rx: 0.8, fill: has('d') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.6 })); // trill keys
    g.appendChild(el('rect', { x: cx + 4.2, y: yy + 4.3, width: 3.4, height: 1.8, rx: 0.8, fill: has('D') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.6 }));
    for (const i of [5, 6]) { yy += 7; hole(cx, yy, r, has(String(i)) ? 1 : 0); }
    g.appendChild(el('ellipse', { cx: cx + 6.5, cy: yy + 1.5, rx: 2.2, ry: 1.5, fill: has('E') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.7 })); // E♭ key
    yy += 7.5; // foot joint: C♯ roller and C key
    g.appendChild(el('rect', { x: cx - 3.6, y: yy, width: 3.2, height: 2.2, rx: 1, fill: has('c') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.6 }));
    g.appendChild(el('rect', { x: cx + 0.6, y: yy, width: 3.2, height: 2.2, rx: 1, fill: has('C') ? '#111' : '#fff', stroke: '#111', 'stroke-width': 0.6 }));
    return g;
  }
  return g;
}

/* ================= Engraving ================= */
const PAGE = { letter: { w: 1100, h: 1100 * 11 / 8.5, in: [8.5, 11] }, a4: { w: 1100, h: 1100 * 297 / 210, in: [8.27, 11.69] } };
export const pageInches = (size) => (PAGE[size] || PAGE.letter).in;
const FONT = 'Georgia, "Times New Roman", serif';

/**
 * Engraves a part into pages of SVG. opts: title, subtitle, composer, tempo (BPM), paper ('letter' | 'a4'), swing.
 * Returns { pages: SVGSVGElement[] }.
 */
export async function engrave(part, opts = {}) {
  const VF = await import('../../../vendor/vexflow.js');
  const { Renderer, Stave, TabStave, StaveNote, TabNote, GhostNote, Voice, Formatter, Beam, Accidental, Dot, StaveTie, Tuplet, StaveConnector, Annotation, MultiMeasureRest, StaveTempo } = VF;
  const P = PAGE[opts.paper] || PAGE.letter, M = 72, W = P.w - M * 2;
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;visibility:hidden;pointer-events:none';
  document.body.appendChild(host);
  try {
    const nBars = part.nBars, keySpec = part.key.vf;
    const hasTab = !!part.tab, tabOnly = part.layout === 'tab';
    const diag = part.extra === 'fingers' ? diagramSize(part.inst.tab.chart) : null;
    /* ---- 1. which bars are empty everywhere (they become multi-bar rests) ---- */
    const emptyBar = (b) => part.staves.every((st) => st.voices.every((v) => v[b].every((e) => e.rest))) && (!hasTab || part.tab.bars[b].every((e) => e.rest));
    const units = []; // { bars: [b...], rest: n }
    for (let b = 0; b < nBars;) {
      if (emptyBar(b)) { let e = b; while (e + 1 < nBars && emptyBar(e + 1)) e++; const n = e - b + 1; if (n >= 2) { units.push({ bars: [b], mm: n, first: b }); b = e + 1; continue; } }
      units.push({ bars: [b], mm: 0, first: b }); b++;
    }
    /* ---- 2. make VexFlow notes for one unit (fresh objects each time they are drawn) ---- */
    const clefOf = (st) => st.clef;
    function notesFor(u) {
      const b = u.first, out = { staves: [], tab: null, ties: [], tuplets: [], beams: [], annots: [], attacks: [] };
      if (u.mm) return out;
      part.staves.forEach((st, si) => {
        const two = st.voices.length > 1 && st.voices[1][b].some((e) => !e.rest);
        const voices = [];
        st.voices.forEach((vb, vi) => {
          if (vi > 0 && !two) return;
          const evs = vb[b], tickables = [];
          const state = new Map(); // accidentals already shown in this bar
          for (const ev of evs) {
            let n;
            if (ev.rest) {
              const whole = ev.L === 96 && evs.length === 1;
              n = new StaveNote({ keys: [two ? restKey(st, vi, b, ev) : REST_KEY[clefOf(st)][0]], duration: (whole ? 'w' : ev.dur) + 'r', dots: ev.dots, clef: clefOf(st), align_center: whole && !two });
            } else {
              const ks = ev.notes.map((x) => x.n.spell);
              const keys = ks.map((s) => s.key);
              const dir = part.drums ? (vi === 0 ? 1 : -1) : two ? (vi === 0 ? 1 : -1) : 0;
              n = new StaveNote({ keys, duration: ev.dur, dots: ev.dots, clef: clefOf(st), ...(dir ? { stem_direction: dir } : { auto_stem: true }) });
              if (!part.drums) ev.notes.forEach((x, i) => {
                const s = x.n.spell, k = s.letter + ':' + s.octave; const cur = state.has(k) ? state.get(k) : part.key.sig[s.letter];
                if (!x.cont && cur !== s.acc) { n.addModifier(new Accidental(ACC_TEXT[s.acc]), i); state.set(k, s.acc); }
              });
              if (part.drums && ev.notes.some((x) => x.n.d?.open && !x.cont)) n.addModifier(new Annotation('o').setVerticalJustification(1).setFont('Arial', 10), 0);
              ev.notes.forEach((x, i) => { if (x.tie) out.ties.push({ from: n, i, n: x.n, pc: ev }); if (x.cont) out.ties.push({ to: n, i, n: x.n }); });
              if (si === 0 && vi === 0) out.attacks.push({ note: n, ev });
            }
            if (ev.dots) Dot.buildAndAttach([n], { all: true });
            n.__ev = ev; tickables.push(n);
          }
          const voice = new Voice({ num_beats: 4, beat_value: 4 }).setStrict(false);
          // triplets
          let group = [], gBeat = -1;
          const flush = () => { if (group.length) out.tuplets.push({ notes: group, loc: vi === 1 ? -1 : 1 }); group = []; };
          for (const n of tickables) { const ev = n.__ev; if (ev.tri) { const bt = Math.floor(ev.s / 24); if (bt !== gBeat) { flush(); gBeat = bt; } group.push(n); } else { flush(); gBeat = -1; } }
          flush();
          for (const t of out.tuplets.filter((x) => !x.made)) { t.made = new Tuplet(t.notes, { num_notes: 3, notes_occupied: 2, location: t.loc, bracketed: true, ratioed: false }); }
          voice.addTickables(tickables);
          const beamable = tickables.filter((n) => !n.isRest());
          const fixed = two || part.drums;
          out.beams.push(...Beam.generateBeams(tickables, { groups: [new VF.Fraction(1, 4)], beam_rests: false, maintain_stem_directions: fixed, ...(fixed ? { stem_direction: vi === 0 ? 1 : -1 } : {}) }));
          void beamable; voices.push(voice);
        });
        out.staves.push(voices);
      });
      if (hasTab) {
        const evs = part.tab.bars[b], tickables = [];
        for (const ev of evs) {
          let n;
          const fresh = ev.rest ? [] : (ev.frets || []).filter((f) => ev.notes.some((x) => !x.cont && x.n.p === f.p));
          if (!fresh.length) n = new GhostNote({ duration: ev.dur, dots: ev.dots });
          else n = new TabNote({ positions: fresh.map((f) => ({ str: f.str, fret: f.fret })), duration: ev.dur, dots: ev.dots }, tabOnly);
          if (ev.dots && tabOnly && fresh.length) Dot.buildAndAttach([n], { all: true });
          n.__ev = ev; tickables.push(n);
        }
        let group = [], gBeat = -1; const tups = [];
        const flush = () => { if (group.length) tups.push(group); group = []; };
        for (const n of tickables) { const ev = n.__ev; if (ev.tri) { const bt = Math.floor(ev.s / 24); if (bt !== gBeat) { flush(); gBeat = bt; } group.push(n); } else { flush(); gBeat = -1; } }
        flush();
        for (const g of tups) { const t = new Tuplet(g, { num_notes: 3, notes_occupied: 2, location: -1, bracketed: tabOnly, ratioed: false }); if (tabOnly) out.tuplets.push({ made: t }); }
        const voice = new Voice({ num_beats: 4, beat_value: 4 }).setStrict(false); voice.addTickables(tickables);
        if (tabOnly) out.beams.push(...Beam.generateBeams(tickables.filter((n) => n instanceof TabNote), { groups: [new VF.Fraction(1, 4)], beam_rests: false, stem_direction: -1 }));
        out.tab = voice;
      }
      // text tabs (harmonica holes, valves, slide positions)
      if (part.extra === 'text') for (const a of out.attacks) {
        const ps = a.ev.notes.filter((x) => !x.cont).map((x) => x.n.sp ?? x.n.p - part.written);
        if (!ps.length) continue;
        const txt = part.inst.tab.kind === 'harmonica' ? harmonicaChord(ps) : tabText(part.inst, Math.max(...ps));
        if (txt != null) a.text = String(txt);
      }
      return out;
    }
    /* ---- 3. measure every unit ---- */
    const minW = units.map((u) => {
      if (u.mm) return 150;
      const nn = notesFor(u); const all = [...nn.staves.flat(), ...(nn.tab ? [nn.tab] : [])];
      const f = new Formatter(); nn.staves.forEach((vs) => f.joinVoices(vs)); if (nn.tab) f.joinVoices([nn.tab]);
      let w = f.preCalculateMinTotalWidth(all) + 28;
      if (diag) w = Math.max(w, nn.attacks.length * (diag.w + 6) + 30);
      if (part.extra === 'text') w = Math.max(w, nn.attacks.reduce((sum, a) => sum + (a.text ? a.text.length * 7.5 + 10 : 12), 30));
      return Math.max(w, 70);
    });
    // width of clef + key (+ time) at the start of a line
    const startW = (first) => {
      if (tabOnly) { const t = new TabStave(0, 0, 500, { num_lines: part.tab.def.strings.length }); t.addClef('tab'); if (first) t.addTimeSignature('4/4'); return t.getNoteStartX() + 8; }
      const s = new Stave(0, 0, 500); s.addClef(part.staves[0]?.clef || 'treble'); if (!part.drums) s.addKeySignature(keySpec); if (first) s.addTimeSignature('4/4'); return s.getNoteStartX() + 8;
    };
    const W0 = startW(true), W1 = startW(false);
    /* ---- 4. break into lines ---- */
    const lines = []; let cur = [], used = 0;
    units.forEach((u, i) => {
      const lead = lines.length === 0 && !cur.length ? W0 : !cur.length ? W1 : 0; const w = minW[i] * 1.18;
      if (cur.length && (used + w > W || cur.length >= 6)) { lines.push(cur); cur = []; used = 0; }
      cur.push(i); used += w + (cur.length === 1 ? (lines.length === 0 ? W0 : W1) : 0); void lead;
    });
    if (cur.length) lines.push(cur);
    /* ---- 5. where the staves of a line sit (the whole line is measured once drawn) ---- */
    const extent = (st, idx) => {
      const base = CLEF_LINES[st.clef]; let lo = Infinity, hi = -Infinity;
      for (const i of idx) {
        const u = units[i]; if (u.mm) continue;
        st.voices.forEach((vb, vi) => {
          for (const ev of vb[u.first]) {
            if (ev.rest) continue;
            const steps = ev.notes.map((x) => x.n.spell.step), top = Math.max(...steps), bot = Math.min(...steps);
            const up = st.voices.length > 1 || part.drums ? vi === 0 : (top + bot) / 2 < base + 4, stem = ev.dur === 'w' ? 0 : 7;
            hi = Math.max(hi, top + (up ? stem : 0)); lo = Math.min(lo, bot - (up ? 0 : stem));
          }
        });
      }
      return { above: hi === -Infinity ? 0 : Math.max(0, (hi - (base + 8)) * 5 + 10), below: lo === Infinity ? 0 : Math.max(0, (base - lo) * 5 + 10) };
    };
    const lineLayout = lines.map((idx) => {
      const blocks = []; let y = 0, prevBelow = 0;
      part.staves.forEach((st, si) => {
        const { above, below } = extent(st, idx);
        if (si > 0) y += Math.max(54, prevBelow + above + 18);
        blocks.push({ kind: 'staff', si, y }); y += 40; prevBelow = below; // y = the staff's top line
      });
      if (hasTab) { if (part.staves.length) y += Math.max(36, prevBelow + 18); blocks.push({ kind: 'tab', y }); y += (part.tab.def.strings.length - 1) * 13; }
      return { idx, blocks, h: y };
    });
    /* ---- 6. pages ---- */
    const pages = []; let page = null, y = 0, pageTop = 0;
    const header = (svg, firstPage) => {
      const text = (s, x, yy, size, anchor = 'start', style = '') => { const t = el('text', { x, y: yy, 'font-family': FONT, 'font-size': size, 'text-anchor': anchor, fill: '#111', ...(style ? { 'font-style': style } : {}) }); t.textContent = s; svg.appendChild(t); return t; };
      if (firstPage) {
        text(opts.title || 'Untitled', P.w / 2, M + 18, 30, 'middle');
        if (opts.subtitle) text(opts.subtitle, P.w / 2, M + 46, 15, 'middle', 'italic');
        text(opts.partName || part.inst.name, M, M + 80, 15, 'start');
        if (part.tab) text(`Tuning: ${part.tab.tuning}${part.tab.def.capo ? ` · capo ${part.tab.def.capo}` : ''}`, M, M + 98, 11.5, 'start', 'italic');
        if (opts.composer) text(opts.composer, P.w - M, M + 80, 14, 'end');
        if (opts.note) text(opts.note, P.w - M, M + 98, 11.5, 'end', 'italic');
        return M + (opts.note || part.tab ? 108 : 92);
      }
      text(`${opts.title || ''}${opts.title ? ' — ' : ''}${opts.partName || part.inst.name}`, M, M - 22, 12, 'start', 'italic');
      return M - 6;
    };
    const newPage = () => {
      const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${P.w} ${P.h.toFixed(1)}`, width: `${P.in[0]}in`, height: `${P.in[1]}in` });
      svg.appendChild(el('rect', { x: 0, y: 0, width: P.w, height: P.h, fill: '#fff' }));
      page = { svg, n: pages.length + 1 }; pages.push(page); y = pageTop = header(svg, pages.length === 1);
    };
    newPage();
    if (opts.swing) { const t = el('text', { x: M, y: y + 14, 'font-family': FONT, 'font-size': 13, 'font-style': 'italic', fill: '#111' }); t.textContent = 'Swing'; page.svg.appendChild(t); y += 18; }
    const legend = opts.legend === false ? null : fingeringLegend(part);
    if (legend?.length && diag) { // every fingering this part uses, as a reference chart
      const cell = Math.max(diag.w + 14, 34), perRow = Math.max(1, Math.floor(W / cell)); const rows = Math.ceil(legend.length / perRow);
      const cap = el('text', { x: M, y: y + 16, 'font-family': FONT, 'font-size': 12, fill: '#333' }); cap.textContent = legendCaption(part.inst.tab.chart); page.svg.appendChild(cap); y += 26;
      legend.forEach((it, i) => {
        const cx = M + (i % perRow) * cell + cell / 2, yy = y + Math.floor(i / perRow) * (diag.h + 30);
        if (it.f) drawFingering(page.svg, it.f, cx - diag.w / 2, yy);
        else { const t = el('text', { x: cx, y: yy + diag.h / 2, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 11, fill: '#a00' }); t.textContent = '?'; page.svg.appendChild(t); }
        const t = el('text', { x: cx, y: yy + diag.h + 15, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 11, fill: '#111' }); t.textContent = spelledName(it.spell) + (it.spell.octave ?? ''); page.svg.appendChild(t);
      });
      y += rows * (diag.h + 30);
    }
    const OFF = 200; // room above the first staff while a line is drawn
    const openTies = []; // ties waiting for a note on the next line
    for (let li = 0; li < lineLayout.length; li++) {
      const L = lineLayout[li];
      host.textContent = '';
      const r = new Renderer(host, Renderer.Backends.SVG); r.resize(P.w, L.h + OFF + 260); const ctx = r.getContext();
      const lineUnits = L.idx.map((i) => units[i]);
      const natural = L.idx.map((i) => minW[i]);
      const lead = li === 0 ? W0 : W1;
      const isLast = li === lineLayout.length - 1;
      const sum = natural.reduce((a, b) => a + b, 0);
      let avail = W - lead;
      if (isLast && sum < avail * 0.62) avail = Math.min(avail, sum * 1.3);
      const widths = natural.map((w, k) => w / sum * avail + (k === 0 ? lead : 0));
      let x = M; const made = []; let firstStave = null, bottomLine = 0;
      lineUnits.forEach((u, k) => {
        const w = widths[k]; const nn = notesFor(u); const staves = [];
        for (const bl of L.blocks) {
          if (bl.kind === 'staff') {
            const st = part.staves[bl.si];
            const s = new Stave(x, bl.y + OFF - 40, w); // VexFlow puts the top line 4 spaces below y
            if (k === 0) { s.addClef(st.clef, 'default', st.clefAnno || undefined); if (!part.drums) s.addKeySignature(keySpec); if (li === 0) s.addTimeSignature('4/4'); }
            if (isLast && k === lineUnits.length - 1) s.setEndBarType(VF.BarlineType ? VF.BarlineType.END : 3);
            staves.push({ s, bl }); if (!firstStave) firstStave = s; bottomLine = Math.max(bottomLine, bl.y + OFF + 40);
          } else if (bl.kind === 'tab') {
            const n = part.tab.def.strings.length;
            const s = new TabStave(x, bl.y + OFF - 52, w, { num_lines: n });
            if (k === 0) { // the TAB sign, sized and centred for 4, 5, 6 or more strings
              const c = new VF.Clef('tab', n < 6 ? 'small' : 'default'); c.clef = { ...c.clef, line: (n - 1) / 2 }; s.addModifier(c);
              if (li === 0 && tabOnly) s.addTimeSignature('4/4');
            }
            if (isLast && k === lineUnits.length - 1) s.setEndBarType(VF.BarlineType ? VF.BarlineType.END : 3);
            staves.push({ s, bl }); if (!firstStave) firstStave = s; bottomLine = Math.max(bottomLine, bl.y + OFF + (n - 1) * 13);
          }
        }
        // line up where notes start on every staff of this bar
        const startX = Math.max(...staves.map((o) => o.s.getNoteStartX())); staves.forEach((o) => o.s.setNoteStartX(startX));
        staves.forEach((o) => o.s.setContext(ctx).draw());
        if (u.mm) {
          for (const o of staves) if (o.bl.kind === 'staff') new MultiMeasureRest(u.mm, { number_of_measures: u.mm }).setStave(o.s).setContext(ctx).draw();
        } else {
          const voicesAll = []; const f = new Formatter();
          staves.forEach((o) => { if (o.bl.kind === 'staff') { const vs = nn.staves[o.bl.si]; f.joinVoices(vs); voicesAll.push(...vs.map((v) => [v, o.s])); } else if (o.bl.kind === 'tab' && nn.tab) { f.joinVoices([nn.tab]); voicesAll.push([nn.tab, o.s]); } });
          f.format(voicesAll.map((v) => v[0]), Math.max(20, x + w - startX - 14));
          for (const [v, s] of voicesAll) v.draw(ctx, s);
          nn.beams.forEach((bm) => bm.setContext(ctx).draw());
          nn.tuplets.forEach((t) => t.made?.setContext(ctx).draw());
          made.push(nn);
        }
        // measure number at the start of each line
        if (k === 0 && u.first > 0) { ctx.save(); ctx.setFont('Arial', 10, 'normal', 'italic'); ctx.fillText(String(u.first + 1), x + 2, L.blocks[0].y + OFF - 12); ctx.restore(); }
        x += w;
        if (part.staves.length > 1) {
          const a = staves.find((o) => o.bl.kind === 'staff' && o.bl.si === 0), b = staves.find((o) => o.bl.kind === 'staff' && o.bl.si === 1);
          if (a && b) {
            if (k === 0) { new StaveConnector(a.s, b.s).setType('brace').setContext(ctx).draw(); new StaveConnector(a.s, b.s).setType('singleLeft').setContext(ctx).draw(); }
            new StaveConnector(a.s, b.s).setType(isLast && k === lineUnits.length - 1 ? 'boldDoubleRight' : 'singleRight').setContext(ctx).draw();
          }
        }
      });
      // ties: within this line, and from the line before
      const pendingTo = [];
      for (const nn of made) for (const t of nn.ties) if (t.to) pendingTo.push(t);
      const froms = []; for (const nn of made) for (const t of nn.ties) if (t.from) froms.push(t);
      const matched = new Set();
      for (const t of froms) {
        const to = pendingTo.find((q) => q.n === t.n && !matched.has(q) && q.to !== t.from && isAfter(q.to, t.from, made));
        if (to) { matched.add(to); new StaveTie({ first_note: t.from, last_note: to.to, first_indices: [t.i], last_indices: [to.i] }).setContext(ctx).draw(); }
        else openTies.push(t);
      }
      for (const q of pendingTo) if (!matched.has(q)) {
        const k = openTies.findIndex((t) => t.n === q.n);
        if (k >= 0) { openTies.splice(k, 1); new StaveTie({ first_note: null, last_note: q.to, first_indices: [q.i], last_indices: [q.i] }).setContext(ctx).draw(); }
      }
      // ties that run off the end of this line: draw the first half now
      for (const t of openTies.filter((t) => made.some((nn) => nn.ties.includes(t)))) new StaveTie({ first_note: t.from, last_note: null, first_indices: [t.i], last_indices: [t.i] }).setContext(ctx).draw();
      const svgLine = host.querySelector('svg');
      // fingering diagrams in a row under the notes (below whatever hangs under the staff)
      if (diag) {
        const bb = svgLine.getBBox(), dy = Math.max(bb.y + bb.height + 10, bottomLine + 26);
        const row = [];
        for (const nn of made) for (const a of nn.attacks) {
          const ps = a.ev.notes.filter((x) => !x.cont).map((x) => x.n.sp); if (!ps.length) continue;
          row.push({ f: fingering(part.inst, Math.max(...ps)), cx: headCenter(a.note) });
        }
        // In fast runs the notes stand closer than a chart is wide: shrink this line's charts to keep a small gap.
        const xs = row.map((r) => r.cx).sort((a, b) => a - b);
        let gap = Infinity; for (let i = 1; i < xs.length; i++) gap = Math.min(gap, xs[i] - xs[i - 1]);
        const mul = Math.max(0.55, Math.min(1, (gap - 5) / diag.w));
        for (const { f, cx } of row) {
          if (f) drawFingering(svgLine, f, cx - diag.w * mul / 2, dy, mul);
          else { const t = el('text', { x: cx, y: dy + 14, 'text-anchor': 'middle', 'font-family': 'Arial, sans-serif', 'font-size': 10, fill: '#a00' }); t.textContent = '–'; svgLine.appendChild(t); }
        }
      }
      // harmonica holes, valves or slide positions in one row under the notes
      if (part.extra === 'text') {
        const bb = svgLine.getBBox(), ty = Math.max(bb.y + bb.height + 16, bottomLine + 26);
        for (const nn of made) for (const a of nn.attacks) {
          if (!a.text) continue;
          const t = el('text', { x: headCenter(a.note).toFixed(1), y: ty.toFixed(1), 'text-anchor': 'middle', 'font-family': 'Arial, Helvetica, sans-serif', 'font-size': 12, 'font-weight': 700, fill: '#111' });
          t.textContent = a.text; svgLine.appendChild(t);
        }
      }
      // tempo above the first bar, clear of the highest note
      if (li === 0 && opts.tempo && firstStave) {
        const bb = svgLine.getBBox(), yTop = firstStave.getYForTopText(1);
        const tempo = new StaveTempo({ duration: 'q', bpm: Math.round(opts.tempo) }, firstStave.getX(), Math.min(-8, bb.y - 11 - yTop));
        tempo.draw(firstStave, 0);
      }
      // measure the line and put it on the page (a new page when it does not fit)
      const bb = svgLine.getBBox();
      let gap = y === pageTop ? 12 : 26;
      if (y + gap + bb.height > P.h - M + 18 && y > pageTop) { newPage(); gap = 12; }
      const g = el('g', { transform: `translate(0 ${(y + gap - bb.y).toFixed(1)})` });
      for (const a of [...svgLine.attributes]) if (!['width', 'height', 'viewBox', 'xmlns', 'style', 'class', 'id'].includes(a.name)) g.setAttribute(a.name, a.value); // VexFlow sets stroke and fill on its <svg>; stems inherit them
      for (const c of [...svgLine.childNodes]) g.appendChild(c);
      page.svg.appendChild(g);
      y += gap + bb.height;
    }
    // page numbers
    if (pages.length > 1) pages.forEach((pg) => { const t = el('text', { x: P.w / 2, y: P.h - M / 2, 'text-anchor': 'middle', 'font-family': FONT, 'font-size': 12, fill: '#444' }); t.textContent = `${pg.n} / ${pages.length}`; pg.svg.appendChild(t); });
    return { pages: pages.map((p) => p.svg), paper: P };
  } finally { host.remove(); }
}
function legendCaption(chart) {
  return ({
    ocarina: 'Fingerings used (12-hole ocarina, seen from above as you play; filled = covered; the two small holes are the sub-holes, the circles under the line are the thumb holes)',
    recorder: 'Fingerings used (baroque recorder; thumb hole drawn at the left; half-filled thumb = pinched; small circles = the double holes)',
    whistle: 'Fingerings used (tin whistle, top hole first; half-filled = half-holed; + = blow harder for the upper octave)',
    flute: 'Fingerings used (Boehm flute: thumb keys at the top left, then left hand, G♯ key, right hand with trill keys, E♭ key, foot keys)',
  })[chart] || 'Fingerings used';
}
// The middle of a note's head (where a chart or number under it is centred).
function headCenter(n) {
  try { const a = n.getNoteHeadBeginX(), b = n.getNoteHeadEndX(); if (Number.isFinite(a) && Number.isFinite(b)) return (a + b) / 2; } catch { /* fall through */ }
  return n.getAbsoluteX() + 6;
}
// Is note b drawn after note a? (both inside the made bars of one line)
function isAfter(b, a, made) {
  let seenA = false;
  for (const nn of made) for (const vs of nn.staves) for (const v of vs) for (const t of v.getTickables()) { if (t === a) seenA = true; else if (t === b) return seenA; }
  return false;
}

/** A printable page (for the PDF) from engraved SVG pages. */
export function partHTML(pages, { title = 'Part', paper = 'letter' } = {}) {
  const [w, h] = pageInches(paper);
  const ser = new XMLSerializer();
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page { size: ${w}in ${h}in; margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } .pg { width: ${w}in; height: ${h}in; overflow: hidden; page-break-after: always; break-after: page; } .pg:last-child { page-break-after: auto; break-after: auto; } svg { display: block; }</style></head><body>${pages.map((s) => `<div class="pg">${ser.serializeToString(s)}</div>`).join('')}</body></html>`;
}

/** A reference chart of every fingering a part uses (drawn as one extra SVG block on the first page or alone). */
export function fingeringLegend(part) {
  if (part.extra !== 'fingers') return null;
  const used = new Map();
  for (const st of part.staves.slice(0, 1)) for (const n of st.notes) used.set(n.sp, n);
  const list = [...used.keys()].sort((a, b) => a - b);
  return list.map((p) => ({ p, f: fingering(part.inst, p), spell: used.get(p).spell }));
}
export { ACC_SIGN, NAMES as LETTER_NAMES };
