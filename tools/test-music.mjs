// Tests Enterprise Music's instruments and sheet music:
//  1. without a browser: the instrument list (ranges, tabs, fingering charts, drum kits), the sustained instruments
//     (finite, seamless loops), and the sheet music logic: keys and spelling, quantizing (with triplets), note values
//     and ties, voices, string and fret choice for guitar, bass and banjo, every fingering chart against its
//     instrument's range, valves and slide positions, and a part for every instrument;
//  2. in the real suite window (needs Playwright): every instrument plays (finite, not silent), every instrument's part
//     engraves to SVG pages, and the print dialog: preview, layouts, concert pitch, paper, Save PDF (static HTML, no
//     scripts), drum parts from beats, the track menu, Export menu, command and AI tool.
// Run: npm run test:music            (add --no-ui to skip the browser part, --shots to save screenshots)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as N from '../src/apps/music/notation.js';
import { INSTRUMENTS, INSTRUMENT_GROUPS, KITS, homeNote, instrumentById } from '../src/apps/music/instruments.js';
import { SUSTAIN } from '../src/apps/music/sustain.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 600)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };
const ev = (t, d, p, v = 0.8) => ({ t, d, p, v });

/* ---------- 1. The instruments ---------- */
{
  const ids = INSTRUMENTS.map((i) => i.id);
  ok(INSTRUMENTS.length >= 80 && new Set(ids).size === ids.length, `${INSTRUMENTS.length} instruments, every id different`);
  ok(INSTRUMENT_GROUPS.every((g) => INSTRUMENTS.some((i) => i.group === g)) && INSTRUMENTS.every((i) => INSTRUMENT_GROUPS.includes(i.group)), `every instrument is in one of the ${INSTRUMENT_GROUPS.length} groups, and no group is empty`);
  const badRange = INSTRUMENTS.filter((i) => !(Array.isArray(i.range) && i.range[0] < i.range[1] && homeNote(i) >= i.range[0] && homeNote(i) <= i.range[1]));
  ok(!badRange.length, 'every instrument has a range and its demo note is inside it', badRange.map((i) => i.id));
  const want = ['ocarina', 'sopranoocarina', 'bassocarina', 'trumpet', 'mutedtrumpet', 'flugelhorn', 'trombone', 'horn', 'tuba', 'flute', 'piccolo', 'clarinet', 'oboe', 'bassoon', 'altosax', 'tenorsax', 'violin', 'viola', 'cello', 'contrabass', 'banjo', 'mandolin', 'ukulele', 'harmonica', 'accordion', 'recorder', 'tinwhistle', 'nylonguitar', 'twelvestring', 'jazzguitar', 'eguitar'];
  ok(want.every((id) => ids.includes(id)), 'ocarinas, brass, woodwinds, strings, folk instruments and more guitars are all there', want.filter((id) => !ids.includes(id)));
  const badTab = INSTRUMENTS.filter((i) => i.tab && !(
    (i.tab.kind === 'frets' && i.tab.strings?.length >= 4 && i.tab.frets > 0) ||
    (i.tab.kind === 'fingers' && ['ocarina', 'recorder', 'whistle', 'flute'].includes(i.tab.chart) && (i.tab.chart === 'flute' || i.tab.low === i.range[0])) ||
    ['harmonica', 'valves', 'slide'].includes(i.tab.kind)));
  ok(!badTab.length, 'every tab description is complete (strings and frets, a known fingering chart, or a number tab)', badTab.map((i) => i.id));
  ok(INSTRUMENTS.every((i) => Number.isInteger(i.written || 0) && (i.written || 0) % 1 === 0), 'transpositions are whole semitones');
  ok(KITS.length === 7 && KITS.every((k) => k.rows.length === 8), 'seven drum kits with eight sounds each');
  const sus = Object.keys(SUSTAIN);
  ok(sus.length >= 30 && sus.every((id) => ids.includes(id)), `${sus.length} sustained instruments, each in the list`);
  // Sustained instruments: a rendered note is finite and loops without a click.
  const rows = []; let worst = 0, worstAt = '', bad = [];
  for (const id of sus) {
    const inst = instrumentById(id); const [lo, hi] = inst.range;
    for (const m of [lo, Math.round((lo + hi) / 2), hi]) {
      const { data, start, end } = SUSTAIN[id].render(m);
      let s2 = 0, finite = true; for (let i = 0; i < data.length; i++) if (!Number.isFinite(data[i])) { finite = false; break; }
      for (let i = start; i < end; i++) s2 += data[i] * data[i];
      const rms = Math.sqrt(s2 / Math.max(1, end - start));
      let seam = 0; for (let j = 1; j <= 64; j++) seam = Math.max(seam, Math.abs(data[end - j] - data[start - j]));
      if (!finite || !(rms > 0.005) || !(start > 64 && end > start && end <= data.length)) bad.push(`${id}@${m}`);
      if (seam / rms > worst) { worst = seam / rms; worstAt = `${id}@${m}`; }
      rows.push(rms);
    }
  }
  ok(!bad.length, `sustained instruments render finite, audible notes across their range (${rows.length} notes)`, bad);
  ok(worst < 0.02, `their loops are seamless (worst jump ${(worst * 100).toFixed(2)}% of the level, ${worstAt})`);
}

/* ---------- 2. Keys and spelling ---------- */
{
  const majors = [[0, 0, 'C'], [7, 1, 'G'], [2, 2, 'D'], [9, 3, 'A'], [4, 4, 'E'], [11, 5, 'B'], [6, 6, 'F#'], [1, -5, 'Db'], [8, -4, 'Ab'], [3, -3, 'Eb'], [10, -2, 'Bb'], [5, -1, 'F']];
  const badMaj = majors.filter(([t, f, vf]) => { const k = N.keyInfo({ tonic: t, scale: 'major' }); return k.fifths !== f || k.vf !== vf; });
  ok(!badMaj.length, 'every major key gets the usual key signature (D♭ rather than C♯ major)', badMaj);
  const minors = [[9, 0, 'C'], [4, 1, 'G'], [11, 2, 'D'], [6, 3, 'A'], [1, 4, 'E'], [8, 5, 'B'], [2, -1, 'F'], [7, -2, 'Bb'], [0, -3, 'Eb'], [5, -4, 'Ab'], [10, -5, 'Db'], [3, -6, 'Gb']];
  const badMin = minors.filter(([t, f]) => N.keyInfo({ tonic: t, scale: 'minor' }).fifths !== f);
  ok(!badMin.length, 'minor keys use their relative major\'s signature (G♯ minor: five sharps)', badMin);
  ok(N.keyInfo({ tonic: 2, scale: 'dorian' }).fifths === 0 && N.keyInfo({ tonic: 7, scale: 'mixolydian' }).fifths === 0 && N.keyInfo({ tonic: 9, scale: 'blues' }).fifths === 0, 'modes: D dorian and G mixolydian have no sharps or flats');
  const C = N.keyInfo({ tonic: 0, scale: 'major' }), Am = N.keyInfo({ tonic: 9, scale: 'minor' }), F = N.keyInfo({ tonic: 5, scale: 'major' }), Eb = N.keyInfo({ tonic: 3, scale: 'major' }), Ebm = N.keyInfo({ tonic: 3, scale: 'minor' });
  const name = (k, p, next) => { const s = k.spell(p, next); return N.spelledName(s) + s.octave; };
  ok(name(C, 60) === 'C4' && name(C, 59) === 'B3' && name(C, 72) === 'C5' && C.spell(60).key === 'c/4', 'notes get letter, octave and the VexFlow key (middle C = c/4)');
  ok(name(C, 61, 62) === 'C♯4' && name(C, 61, 60) === 'D♭4' && name(C, 70, 69) === 'B♭4', 'chromatic passing notes follow the melody (C♯ going up, D♭ coming down)');
  ok(name(Am, 68, 69) === 'G♯4' && name(Am, 68, 64) === 'G♯4' && name(Am, 80, 68) === 'G♯5', 'the leading tone in A minor is G♯, even when the melody leaps away');
  ok(name(F, 70) === 'B♭4' && F.spell(70).acc === -1 && name(F, 71) === 'B4' && name(Eb, 68) === 'A♭4' && name(Eb, 70) === 'B♭4', 'notes in the key take the key signature\'s accidentals (B♭ in F major, A♭ in E♭)');
  ok(name(Ebm, 59) === 'C♭4' && Ebm.spell(59).key === 'c/4' && name(Ebm, 66) === 'G♭4', 'E♭ minor spells its sixth as C♭ (in its own octave) and its third as G♭');
  ok(N.transposeKey({ tonic: 3, scale: 'major' }, 2).tonic === 5 && N.transposedName(2) === 'in B♭' && N.transposedName(9) === 'in E♭' && N.transposedName(7) === 'in F' && N.transposedName(14) === 'in B♭' && N.transposedName(12) === '', 'transposing instruments: E♭ concert reads F for a B♭ trumpet; names in B♭, E♭ and F');
}

/* ---------- 3. Rhythm: quantizing, note values, ties, voices ---------- */
{
  const q = N.quantize([ev(0.02, 0.47, 60), ev(0.51, 0.5, 62), ev(0.98, 1.05, 64)], { grid: 6 });
  ok(q.notes.map((n) => [n.s, n.e]).join() === '0,12,12,24,24,48', 'notes played a little early or late snap to the grid');
  const t = N.quantize([ev(0, 1 / 3, 60), ev(1 / 3, 1 / 3, 62), ev(2 / 3, 1 / 3, 64), ev(1, 0.25, 65), ev(1.25, 0.25, 67), ev(1.5, 0.5, 69)], { grid: 6 });
  ok(t.tri.has(0) && !t.tri.has(1) && t.notes.slice(0, 3).map((n) => n.s).join() === '0,8,16', 'triplets are found where they were played (and straight sixteenths stay straight)');
  const nt = N.quantize([ev(0, 1 / 3, 60), ev(1 / 3, 1 / 3, 62), ev(2 / 3, 1 / 3, 64)], { grid: 6, triplets: false });
  ok(!nt.tri.size, 'triplet finding can be switched off');
  const lg = N.quantize([ev(0, 1.1, 60), ev(1, 1, 62)], { grid: 6 });
  ok(lg.notes[0].e === 24, 'legato notes that run into the next one are cut where it starts');
  const dup = N.quantize([ev(0, 1, 60), ev(0.01, 0.5, 60)], { grid: 6 });
  ok(dup.notes.length === 1 && dup.notes[0].e === 24, 'the same note played twice at once is printed once');
  const sd = (s, L, rest = false) => N.splitDuration(s, L, rest, () => false).map((x) => x.dur + (x.dots ? '.' : ''));
  ok(sd(0, 96).join() === 'w' && sd(0, 72).join() === 'h.' && sd(0, 36).join() === 'q.' && sd(12, 24).join() === 'q' && sd(12, 36).join() === 'q.', 'whole, dotted and syncopated values where the beat allows them');
  ok(sd(36, 24).join() === '8,8' && sd(60, 36).join() === 'q.' && sd(6, 18).join() === '8.', 'a note across the middle of the bar is split and tied; dotted values elsewhere');
  ok(sd(12, 84, true).join() === '8,q,h' && sd(0, 96, true).join() === 'w' && sd(24, 48, true).join() === 'q,q', 'rests show the beats (an eighth rest, a quarter rest, then a half rest)');
  const bars = N.voiceBars([{ s: 72, e: 120, p: 60, spell: C4() }], 2, new Set());
  const last = bars[0][bars[0].length - 1], first = bars[1][0];
  ok(last.notes[0]?.tie && first.notes[0]?.cont && !first.rest, 'a note over the bar line is tied into the next bar');
  const two = N.splitVoices([{ s: 0, e: 96, p: 48 }, { s: 0, e: 24, p: 64 }, { s: 24, e: 48, p: 65 }]);
  ok(two.length === 2 && two[0].every((n) => n.p > 60) && two[1].every((n) => n.p === 48), 'a held low note under a moving melody gets its own voice');
  ok(N.splitVoices([{ s: 0, e: 24, p: 60 }, { s: 0, e: 24, p: 64 }]).length === 1, 'chords stay in one voice');
}
function C4() { return N.keyInfo().spell(60); }

/* ---------- 4. Tabs, fingering charts, valves and slide ---------- */
{
  const guitar = instrumentById('guitar').tab, bass = instrumentById('bass').tab, banjo = instrumentById('banjo').tab;
  const frets = (chords, tab) => N.assignFrets(chords, tab).map((c) => c.map((x) => `${x.str}:${x.fret}`).sort().join(' '));
  ok(frets([[43, 47, 50, 55, 59, 67]], guitar)[0] === '1:3 2:0 3:0 4:0 5:2 6:3', 'an open G chord gets the usual frets');
  ok(frets([[48, 52, 55, 60, 64]], guitar)[0] === '1:0 2:1 3:0 4:2 5:3', 'and so does C');
  const run = frets([[64], [65], [67], [69], [71], [72]], guitar);
  ok(run.every((c) => /^1:/.test(c)), 'a run up from E4 stays on the top string', run);
  ok(frets([[28], [31], [33], [35]], bass).join() === '4:0,4:3,3:0,3:2', 'bass: E G A B on the low strings');
  ok(frets([[67]], banjo)[0] === '5:0' && N.tuningName(banjo) === 'g D G B D', 'banjo: the short fifth string plays its open G; tuning reads g D G B D');
  ok(N.tuningName(guitar) === 'E A D G B E' && N.tuningName(bass) === 'E A D G', 'tunings are printed lowest string first');
  const seven = N.assignFrets([[40, 45, 50, 55, 59, 64, 76]], guitar)[0];
  ok(seven.length === 6, 'a chord with more notes than strings keeps six');
  // Every fingered instrument has a chart for every note in its range.
  const missing = [];
  for (const inst of INSTRUMENTS.filter((i) => ['fingers', 'harmonica', 'valves', 'slide'].includes(i.tab?.kind))) {
    for (let p = inst.range[0]; p <= inst.range[1]; p++) {
      const has = inst.tab.kind === 'fingers' ? N.fingering(inst, p) : N.tabText(inst, p);
      if (!has) missing.push(`${inst.id} ${p}`);
    }
  }
  ok(!missing.length, 'every note in range has a fingering chart, harmonica hole, valve combination or slide position', missing);
  const oc = instrumentById('ocarina'); const naturals = [0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20].map((i) => N.fingering(oc, 69 + i).holes.size);
  ok(naturals.every((n, i) => !i || n < naturals[i - 1]) && naturals[0] === 12 && naturals.at(-1) === 0, '12-hole ocarina: all holes covered for the low A, one fewer for each step up the scale, none for the top F');
  const fl = instrumentById('flute'), keysOf = (p) => N.fingering(fl, p).keys.join(' ');
  ok(keysOf(60) === 'T 1 2 3 4 5 6 C c' && keysOf(62) === 'T 1 2 3 4 5 6' && keysOf(74) === 'T 2 3 4 5 6' && keysOf(72) === '1 E', 'flute: low C needs the foot keys; D5 lifts the first finger; C5 is one finger and the E♭ key');
  const pic = instrumentById('piccolo'); ok(N.fingering(pic, 86).keys.join(' ') === N.fingering(fl, 74).keys.join(' '), 'piccolo reads flute fingerings an octave up');
  const rec = instrumentById('recorder'); ok(N.fingering(rec, 72).keys.join(' ') === 'T 1 2 3 4 5 6 7' && N.fingering(rec, 84).keys.join(' ') === 'T 2', 'recorder: everything covered for its lowest note; the thumb and second finger an octave up');
  const tw = instrumentById('tinwhistle'); ok(N.fingering(tw, 74).keys.length === 6 && N.fingering(tw, 86).keys.includes('+') && N.fingering(tw, 85).keys.length === 0, 'tin whistle: six holes for D, blow harder for the second octave, all open for C♯');
  const hm = instrumentById('harmonica'), tp = instrumentById('trumpet'), tb = instrumentById('trombone');
  ok(['60', '62', '64', '65', '67', '69', '71', '72'].map((p) => N.tabText(hm, +p)).join(' ') === '1 -1 2 -2\'\' -2 -3\'\' -3 4', 'harmonica: the C scale in holes (blow, draw and bends)');
  ok([58, 60, 62, 63, 65, 67, 69, 70].map((p) => N.tabText(tp, p)).join(' ') === '0 13 12 1 0 12 2 0', 'trumpet valves for the B♭ concert scale (written C D E F G A B C)');
  ok([46, 53, 58, 62, 65, 40, 52].map((p) => N.tabText(tb, p)).join(' ') === '1 1 1 1 1 7 2', 'trombone: B♭ and F partials in first position, low E in seventh');
}

/* ---------- 5. A part for every instrument ---------- */
{
  const bad = [], key = { tonic: 0, scale: 'major' };
  for (const inst of INSTRUMENTS) {
    const [lo, hi] = inst.range, base = Math.max(lo, Math.min(hi - 12, homeNote(inst)));
    const events = [0, 2, 4, 5, 7, 9, 11, 12].map((d, i) => ev(i * 0.5, 0.5, Math.min(hi, base + d))).concat([ev(4, 2, base), ev(4, 2, Math.min(hi, base + 4)), ev(4, 2, Math.min(hi, base + 7))]);
    try {
      const part = N.buildPart(events, inst, { key });
      const staves = inst.clef === 'grand' ? 2 : 1;
      if (part.count !== events.length || part.staves.length !== (inst.tab?.kind === 'frets' && part.layout === 'tab' ? 0 : staves) || (inst.tab?.kind === 'frets') !== !!part.tab || part.outside) bad.push(inst.id);
    } catch (e) { bad.push(`${inst.id}: ${e.message}`); }
  }
  ok(!bad.length, `every instrument (${INSTRUMENTS.length}) makes a part: staves, tab and range checks`, bad);
  const g = N.buildPart([ev(0, 1, 52)], instrumentById('guitar'), { key: { tonic: 0, scale: 'major' }, layout: 'tab' });
  ok(!g.staves.length && g.tab && g.tab.bars[0].some((e) => e.frets?.length), 'guitar can print tab only');
  const tr = N.buildPart([ev(0, 1, 63)], instrumentById('trumpet'), { key: { tonic: 3, scale: 'major' } });
  const trc = N.buildPart([ev(0, 1, 63)], instrumentById('trumpet'), { key: { tonic: 3, scale: 'major' }, concert: true });
  ok(tr.key.vf === 'F' && tr.staves[0].notes[0].p === 65 && trc.key.vf === 'Eb' && trc.staves[0].notes[0].p === 63, 'B♭ trumpet: written a tone up in F major, or at concert pitch in E♭');
  const gs = N.buildPart([ev(0, 1, 40)], instrumentById('guitar'), { key: { tonic: 0, scale: 'major' } });
  ok(gs.staves[0].clef === 'treble' && gs.staves[0].clefAnno === '8vb' && gs.staves[0].notes[0].p === 52, 'guitar reads an octave up on a treble clef with an 8 below');
  const vc = N.buildPart([ev(0, 1, 36)], instrumentById('cello'), { key: { tonic: 0, scale: 'major' } });
  const va = N.buildPart([ev(0, 1, 60)], instrumentById('viola'), { key: { tonic: 0, scale: 'major' } });
  ok(vc.staves[0].clef === 'bass' && va.staves[0].clef === 'alto', 'cello on the bass clef, viola on the alto clef');
  const synth = N.buildPart([ev(0, 1, 40), ev(1, 1, 43)], instrumentById('synthbass') || INSTRUMENTS.find((i) => i.bass), { key: { tonic: 0, scale: 'major' } });
  ok(synth.staves[0].clef === 'bass', 'low synth parts go on the bass clef');
  const wide = N.buildPart([ev(0, 1, 40), ev(1, 1, 100)], instrumentById('flute'), { key: { tonic: 0, scale: 'major' } });
  ok(wide.outside === 2, 'notes outside an instrument\'s range are counted (the dialog warns)');
  const off = N.buildPart([ev(0, 1, 72)], instrumentById('ocarina'), { key: { tonic: 0, scale: 'major' }, marks: false });
  ok(off.extra === null && N.buildPart([ev(0, 1, 72)], instrumentById('ocarina'), { key: { tonic: 0, scale: 'major' } }).extra === 'fingers', 'fingering charts can be left out');
  const hits = []; for (let s = 0; s < 16; s += 2) hits.push({ s, row: 'Closed hat' }); hits.push({ s: 0, row: 'Kick' }, { s: 8, row: 'Kick' }, { s: 4, row: 'Snare' }, { s: 12, row: 'Snare' });
  const dp = N.buildDrumPart(hits, { name: 'Beat' });
  ok(dp.drums && dp.nBars === 1 && dp.staves[0].clef === 'percussion' && dp.staves[0].voices.length === 2 && dp.count === hits.length, 'beats become a drum part: hands above, kick below, on a percussion staff');
  const allRows = KITS.flatMap((k) => k.rows.map((row, i) => ({ s: i, row })));
  ok(N.buildDrumPart(allRows).count === allRows.length, 'every sound of every drum kit has a place on the drum staff');
}

/* ---------- 6. In the real suite window ---------- */
if (args.includes('--no-ui')) skip('browser tests (--no-ui)');
else {
  let chromium = null;
  try { const require = createRequire(path.join(execSync('npm root -g').toString().trim(), 'x')); ({ chromium } = require('playwright')); }
  catch { try { ({ chromium } = await import('playwright')); } catch { /* not installed */ } }
  if (!chromium) skip('browser tests (Playwright is not installed)');
  else await uiTests(chromium);
}

console.log(`\n${passed} passed, ${fails} failed${skipped ? `, ${skipped} skipped` : ''}`);
process.exit(fails ? 1 : 0);

async function uiTests(chromium) {
  const shots = args.includes('--shots') ? fs.mkdtempSync(path.join(os.tmpdir(), 'ent-music-shots-')) : null;
  const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push(m.text()); });
  const wait = (ms = 300) => page.waitForTimeout(ms);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, `${n}.png`) }); };
  const E = (fn, arg) => page.evaluate(fn, arg);
  const V = '.app-view[data-app="audio"]';
  const tool = (name, a) => E(async ([name, a]) => { const t = window.__inst().aiTools().find((x) => x.name === name); try { return t ? JSON.stringify(await t.run(a || {})) : 'no tool ' + name; } catch (e) { return 'error: ' + e.message; } }, [name, a]);
  try {
    await page.goto(srv.url + '#audio'); await page.waitForSelector(`${V}.active`, { timeout: 30000 }); await wait(500);
    await E(async () => {
      const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js'); const { platform } = await import('/src/core/platform.js');
      window.__P = project; window.__inst = () => shell.instance('audio'); window.__pdf = [];
      platform.savePDF = async (html, name, opts) => { window.__pdf.push({ name, html, opts }); return true; };
    });

    /* every instrument plays */
    const played = await E(async () => {
      const { INSTRUMENTS, playNote, homeNote, prepareNotes } = await import('/src/apps/music/instruments.js');
      const out = [];
      for (const inst of INSTRUMENTS) for (const m of [inst.range[0], homeNote(inst), inst.range[1]]) {
        const SR = 22050, off = new OfflineAudioContext(1, SR * 1.6, SR); prepareNotes([[inst.id, m]]);
        playNote(off, off.destination, inst.id, m, 0.02, 0.8, 0.8);
        const d = (await off.startRendering()).getChannelData(0); let pk = 0, bad = 0; for (const v of d) { if (!Number.isFinite(v)) bad++; else pk = Math.max(pk, Math.abs(v)); }
        out.push({ id: inst.id, m, pk, bad });
      }
      return out;
    });
    const silent = played.filter((r) => r.bad || !(r.pk > 0.003) || r.pk > 2);
    ok(played.length === INSTRUMENTS.length * 3 && !silent.length, `every instrument plays its lowest, middle and highest note (${played.length} notes, finite, not silent)`, silent);

    /* every instrument's part engraves */
    const engraved = await E(async () => {
      const N = await import('/src/apps/music/notation.js'); const { INSTRUMENTS, homeNote } = await import('/src/apps/music/instruments.js');
      const out = []; const t0 = performance.now();
      for (const inst of INSTRUMENTS) {
        const [lo, hi] = inst.range, base = Math.max(lo, Math.min(hi - 12, homeNote(inst)));
        const events = [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0].map((d, i) => ({ t: i * 0.5, d: 0.5, p: Math.min(hi, base + d) })).concat([{ t: 8, d: 4, p: base }, { t: 8, d: 4, p: Math.min(hi, base + 7) }]);
        try {
          const part = N.buildPart(events, inst, { key: { tonic: 7, scale: 'major' } });
          const r = await N.engrave(part, { title: 'Test', partName: inst.name, tempo: 100 });
          const svg = r.pages[0];
          out.push({ id: inst.id, pages: r.pages.length, notes: svg.querySelectorAll('.vf-stavenote').length, tab: svg.querySelectorAll('.vf-tabnote').length, charts: svg.querySelectorAll('.fg').length, kind: inst.tab?.kind || '', texts: [...svg.querySelectorAll('text')].filter((t) => t.getAttribute('font-weight') === '700').length, html: N.partHTML(r.pages, {}).length });
        } catch (e) { out.push({ id: inst.id, error: e.message }); }
      }
      return { out, ms: performance.now() - t0 };
    });
    const badEng = engraved.out.filter((r) => r.error || r.pages < 1 || r.notes < 10 || (r.kind === 'frets' && r.tab < 10) || (r.kind === 'fingers' && r.charts < 15) || (['harmonica', 'valves', 'slide'].includes(r.kind) && r.texts < 15));
    ok(!badEng.length, `every instrument's part engraves: notes, tabs, fingering charts and numbers (${engraved.out.length} parts in ${Math.round(engraved.ms)} ms)`, badEng);

    /* fast runs: the fingering charts under the notes shrink so that they never overlap */
    const crowd = await E(async () => {
      const N = await import('/src/apps/music/notation.js'); const { instrumentById } = await import('/src/apps/music/instruments.js');
      const run = [69, 71, 72, 74, 76, 77, 79, 81], events = Array.from({ length: 64 }, (_, i) => ({ t: i * 0.25, d: 0.25, p: run[i % 8] }));
      const r = await N.engrave(N.buildPart(events, instrumentById('ocarina'), { key: { tonic: 0, scale: 'major' } }), { title: 'Fast', partName: 'Ocarina', tempo: 100 });
      const rows = new Map(); let charts = 0, minScale = Infinity;
      for (const svg of r.pages) for (const g of svg.querySelectorAll('.fg')) {
        const m = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+)\)/.exec(g.getAttribute('transform') || ''); if (!m) continue;
        const row = rows.get(g.parentNode) || new Map(); rows.set(g.parentNode, row);
        const list = row.get(m[2]) || []; row.set(m[2], list); list.push({ x: +m[1], w: 58 * +m[3] });
        charts++; minScale = Math.min(minScale, +m[3]);
      }
      let overlaps = 0;
      for (const row of rows.values()) for (const list of row.values()) { list.sort((a, b) => a.x - b.x); for (let i = 1; i < list.length; i++) if (list[i].x < list[i - 1].x + list[i - 1].w - 0.5) overlaps++; }
      return { charts, overlaps, minScale: +minScale.toFixed(3) };
    });
    ok(crowd.charts >= 64 && crowd.overlaps === 0 && crowd.minScale >= 0.6, `a fast ocarina run: ${crowd.charts} fingering charts, none overlapping (smallest at ${Math.round(crowd.minScale / 1.15 * 100)}% size)`, crowd);
    const html = await E(async () => { const N = await import('/src/apps/music/notation.js'); const { instrumentById } = await import('/src/apps/music/instruments.js'); const r = await N.engrave(N.buildPart([{ t: 0, d: 1, p: 72 }], instrumentById('ocarina'), { key: { tonic: 0, scale: 'major' } }), { title: '<b>x</b>', paper: 'a4' }); return N.partHTML(r.pages, { title: '<b>x</b>', paper: 'a4' }); });
    ok(/@page \{ size: 8.27in 11.69in; margin: 0; \}/.test(html) && !/<script/i.test(html) && !html.includes('<b>x</b>') && html.includes('&lt;b&gt;x&lt;/b&gt;') && /<svg[^>]+viewBox/.test(html), 'the PDF page is static HTML at the paper size, with the title escaped and no scripts');

    /* the print dialog with a real song */
    await E(() => window.__inst().commands.find((c) => c.id === 'audio.print')?.run());
    await wait(300);
    ok(!(await page.$('.au-pp')), 'with nothing written yet, printing explains what to do instead of opening an empty dialog');
    ok((await tool('set_tempo_key', { key: 'Eb major' })).includes('"ok":true'), 'the song is set to E♭ major');
    ok((await tool('write_melody', { track: 'Trumpet', instrument: 'trumpet', notes: [{ pitch: 'Eb4', start: 0, length: 1 }, { pitch: 'F4', start: 1, length: 1 }, { pitch: 'G4', start: 2, length: 1.5 }, { pitch: 'Ab4', start: 3.5, length: 0.5 }, { pitch: 'Bb4', start: 4, length: 4 }] })).includes('"ok":true'), 'a trumpet melody is written');
    ok((await tool('write_melody', { track: 'Guitar', instrument: 'guitar', notes: [{ pitch: 'G2', start: 0, length: 2 }, { pitch: 'B2', start: 0, length: 2 }, { pitch: 'D3', start: 0, length: 2 }, { pitch: 'G3', start: 0, length: 2 }, { pitch: 'E2', start: 2, length: 1 }, { pitch: 'A2', start: 3, length: 1 }] })).includes('"ok":true'), 'a guitar part is written');
    ok((await tool('write_melody', { track: 'Ocarina', instrument: 'ocarina', notes: [{ pitch: 'C5', start: 0, length: 1 }, { pitch: 'E5', start: 1, length: 1 }, { pitch: 'G5', start: 2, length: 1 }, { pitch: 'C6', start: 3, length: 1 }] })).includes('"ok":true'), 'an ocarina part is written');
    ok((await tool('make_beat', { style: 'rock', bars: 1 })).includes('"ok":true'), 'a beat is made');
    await wait(300);
    const r1 = await tool('print_part', { track: 'Trumpet' });
    await page.waitForSelector('.au-pp-view > svg', { timeout: 20000 }); await wait(300);
    ok(r1.includes('"ok":true') && ['Trumpet', 'Guitar', 'Ocarina', 'Beat'].every((n) => r1.includes(n)), 'the AI tool opens the print dialog and lists every printable part', r1);
    const info = async () => (await page.textContent('.au-pp-info')) || '';
    const header = async () => E(() => [...document.querySelectorAll('.au-pp-view > svg text')].map((t) => t.textContent).join(' | '));
    ok((await header()).includes('Trumpet in B♭') && (await header()).includes('Sounds a major 2nd lower than written') && /key of F \(written\)/.test(await info()), 'the trumpet part is written in B♭: F major, with a note about how it sounds', await header());
    ok(await E(() => [...document.querySelectorAll('.au-pp-view > svg text')].filter((t) => t.getAttribute('font-weight') === '700').map((t) => t.textContent).join(' ')) === '1 0 12 1 0', 'valve numbers sit under the trumpet notes');
    await shot('01-trumpet');
    await page.locator('.au-pp-opts label.toggle', { hasText: 'Concert pitch' }).click(); await wait(600);
    ok(/key of E♭/.test(await info()) && (await header()).includes('Trumpet (concert pitch)'), 'concert pitch shows the part as it sounds (E♭ major)', await info());
    await page.locator('.au-pp-opts .segmented button', { hasText: 'A4' }).click(); await wait(600);
    ok(await E(() => document.querySelector('.au-pp-view > svg')?.getAttribute('height')) === '11.69in', 'A4 paper');
    await page.click('.modal .btn-primary'); await page.waitForFunction(() => window.__pdf.length === 1, null, { timeout: 15000 }).catch(() => { });
    const pdf = await E(() => window.__pdf[0] && { name: window.__pdf[0].name, opts: window.__pdf[0].opts, svgs: (window.__pdf[0].html.match(/<svg/g) || []).length, script: /<script/i.test(window.__pdf[0].html) });
    ok(pdf && /Trumpet/.test(pdf.name) && pdf.name.endsWith('.pdf') && pdf.opts.pageSize.width === 8.27 && pdf.svgs >= 1 && !pdf.script, 'Save PDF sends the pages at the chosen paper size', pdf);
    // guitar: notes and tab, then tab only
    const partSel = page.locator('.au-pp-opts select').first();
    await partSel.selectOption({ label: 'Guitar · Acoustic guitar' }); await page.waitForFunction(() => document.querySelector('.au-pp-view > svg .vf-tabnote'), null, { timeout: 15000 }).catch(() => { }); await wait(300);
    ok(await E(() => document.querySelectorAll('.au-pp-view > svg .vf-tabnote').length > 0 && document.querySelectorAll('.au-pp-view > svg .vf-stavenote').length > 0) && (await header()).includes('Tuning: E A D G B E'), 'guitar prints notes with tab underneath, and its tuning');
    const gh = await header();
    ok(!gh.includes('concert') && !gh.includes('Sounds') && !(await page.$('.au-pp-opts label.toggle:has-text("Concert pitch")')) && !/written/.test(await info()), 'concert pitch (still on from the trumpet) does not leak into the guitar part, which has no such switch', gh);
    await shot('02-guitar');
    await page.locator('.au-pp-opts select').nth(1).selectOption('tab'); await wait(700);
    ok(await E(() => document.querySelectorAll('.au-pp-view > svg .vf-tabnote').length > 0 && document.querySelectorAll('.au-pp-view > svg .vf-stavenote').length === 0), 'or tab only');
    await partSel.selectOption({ label: 'Ocarina (alto C)' }); await wait(800);
    ok(await E(() => document.querySelectorAll('.au-pp-view > svg .fg').length) >= 8, 'ocarina prints a fingering chart under every note, plus a chart of the fingerings used');
    await shot('03-ocarina');
    await page.locator('.au-pp-opts select').nth(1).selectOption('notes'); await wait(700);
    ok(await E(() => document.querySelectorAll('.au-pp-view > svg .fg').length) === 0, 'or notes only');
    await partSel.selectOption({ label: 'Beat (drums)' }); await wait(800);
    ok(await E(() => document.querySelectorAll('.au-pp-view > svg .vf-stavenote').length) >= 8 && !(await page.$('.au-pp-opts label.toggle')), 'a beat from the beat maker prints as a drum part');
    await shot('04-drums');
    await page.keyboard.press('Escape'); await wait(300);
    // the other ways in: track menu, side panel, Export menu
    const head = page.locator(`${V} .au-head .nm`, { hasText: 'Ocarina' }).first();
    await head.click({ button: 'right' }); await wait(250);
    ok(await page.locator('.menu-item', { hasText: 'Print sheet music or tabs' }).count() === 1, 'printing is in the track menu');
    await page.keyboard.press('Escape'); await wait(150);
    await head.click(); await wait(300);
    ok(await page.locator(`${V} button`, { hasText: 'Sheet music / tabs' }).count() === 1, 'and in the instrument panel');
    ok(await E(() => window.__inst().menus()[0].items.some((i) => i.label?.startsWith('Print a part'))), 'and in the File / Export menu');
    await page.locator(`${V} button`, { hasText: 'Sheet music / tabs' }).click(); await page.waitForSelector('.au-pp-view > svg', { timeout: 15000 }).catch(() => { });
    ok(await E(() => document.querySelector('.au-pp-opts select')?.selectedOptions[0]?.textContent) === 'Ocarina (alto C)', 'the panel button opens the dialog on that track');
    await page.keyboard.press('Escape'); await wait(200);
    ok(!errors.length, 'no errors in the window', errors.slice(0, 5));
    if (shots) console.log(`     screenshots: ${shots}`);
  } catch (e) {
    ok(false, 'browser tests ran to the end', e.stack || e.message);
  } finally { await browser.close(); await srv.close?.(); }
}
