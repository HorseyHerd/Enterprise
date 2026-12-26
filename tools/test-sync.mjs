// Tests Sound sync in Enterprise Effects and Enterprise Video (lining up sound from a separate recorder with the
// camera's own sound):
//  1. the matching itself, on test scenes with known answers (sync-scenes.js): clean and very noisy rooms, echo,
//     clock drift, long recordings with other talk or other takes of the same lines, long pauses, a clap and a few
//     words, music, different sample rates, several clips against several files; and that it holds back (does not
//     place) when the sound is not there: another take of the same lines, other talk, noise, silence,
//  2. the real Effects app: a camera file (WebM: VP8 picture, Opus sound) and a recorder file (24-bit WAV), the Sync
//     sound dialog, where the sound lands (in, speed for clock drift, track, mute, link), what an export would mix
//     (lined up at the start and the end of the clip), nudges, Listen to both, linked clips (select, cut, copy),
//     In to Out, several files, a wrong file, the AI tool, and the Video app's menu and panel.
// Run: npm run test:sync
import path from 'node:path';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { scene } from './sync-scenes.js';
import { Downsampler, concat, features, summed, syncPair, quickScore } from '../src/apps/video/sync-core.js';
import { startServer } from '../server/enterprise-server.js';

let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const to8k = (x, sr) => { const d = new Downsampler(sr), parts = []; for (let i = 0; i < x.length; i += 48000) parts.push(d.push(x.subarray(i, i + 48000))); return concat(parts); };
const match = (s) => { const c = to8k(s.cam, s.camRate), r = to8k(s.rec, s.recRate); const t0 = Date.now(); const res = syncPair(c, features(c), r, features(r)); return { res, ms: Date.now() - t0 }; };
const errMs = (s, res) => { const len = s.cam.length / s.camRate, f = (u, m) => u * (1 + m.drift) + m.offset; return [0, len].map((u) => (f(u, res) - f(u, s.truth)) * 1000); };

/* ---------- 1. The matching ---------- */
{
  const POS = {
    'a quiet set': [{ seed: 1, snr: 25, rt60: 0.3, wet: 0.4 }],
    'a noisy, echoey room (camera at 44.1 kHz, its level riding up and down)': [{ seed: 2, snr: 3, rt60: 0.7, wet: 1.0, camRate: 44100, agc: 6 }],
    'a very noisy room (the voice below the noise)': [{ seed: 3, snr: -3, rt60: 0.8, wet: 1.2, agc: 6 }],
    'a 10-minute take whose clocks run 1000 ppm apart (as between 23.976 and 24)': [{ seed: 4, perf: 620, camAt: 5, camSeconds: 600, drift: 0.001, snr: 15 }],
    'an 8-minute take whose clocks run 20 ppm apart': [{ seed: 5, perf: 500, camAt: 5, camSeconds: 480, drift: 20e-6, snr: 15 }],
    'a 12-minute recording with other talk before and after': [{ seed: 6, perf: 60, camAt: 20, camSeconds: 30, recBefore: 300, recAfter: 300, snr: 12 }],
    'a recording that started after the camera': [{ seed: 7, perf: 40, recStart: 0, camAt: -4, camSeconds: 50, snr: 15 }],
    'music instead of talk': [{ seed: 8, kind: 'music', perf: 90, camAt: 15, camSeconds: 40, snr: 15 }],
    'a 6-second clip': [{ seed: 9, perf: 30, camAt: 8, camSeconds: 6, snr: 15 }],
    'a recording holding three takes of the same lines': [{ seed: 21, perf: 45, camAt: 3, camSeconds: 38, recBefore: 45, recAfter: 45, takes: true, snr: 10, rt60: 0.6, wet: 0.9 }],
    'a take that is mostly a long pause': [{ seed: 51, perf: 60, camAt: 5, camSeconds: 50, quiet: [15, 55], snr: 15 }],
    'a long pause in a noisy room': [{ seed: 54, perf: 60, camAt: 5, camSeconds: 50, quiet: [12, 50], snr: 3, wet: 1 }],
    'a camera at 32 kHz against a recorder at 192 kHz': [{ seed: 5, perf: 40, camAt: 3, camSeconds: 30, camRate: 32000, recRate: 192000, snr: 15 }],
    'a camera at 48 kHz against a recorder at 44.1 kHz': [{ seed: 5, perf: 40, camAt: 3, camSeconds: 30, recRate: 44100, snr: 15 }],
  };
  for (const [name, [o]] of Object.entries(POS)) {
    const s = scene(o), { res, ms } = match(s);
    if (!res) { ok(false, `${name}: found`, 'no result'); continue; }
    const [e0, e1] = errMs(s, res);
    ok(Math.abs(e0) < 1 && Math.abs(e1) < 1 && res.level === 'high', `${name}: lined up within ${Math.max(Math.abs(e0), Math.abs(e1)).toFixed(2)} ms at both ends, sure (${res.agree} of ${res.windows} checks agree, ${ms} ms)`, { e0, e1, level: res.level, agree: res.agree, windows: res.windows });
    if (s.truth.drift) ok(Math.abs(res.drift - s.truth.drift) < 5e-6, `${name}: the clock drift is measured (${(res.drift * 1e6).toFixed(1)} ppm)`);
  }
  { const s = scene({ seed: 55, perf: 40, camAt: 2, camSeconds: 35, quiet: [6, 40], snr: 12 }), { res } = match(s); const [e0] = errMs(s, res || { offset: 0, drift: 0 });
    ok(res && Math.abs(e0) < 1 && res.level !== 'low', `a clap and a few words, then silence: lined up within ${Math.abs(e0).toFixed(2)} ms and placed (${res?.level})`); }
  { const s = scene({ seed: 1, snr: 25 }), { ms } = match(s); ok(ms < 1500, `a 30-second clip against a 40-second recording takes ${ms} ms`); }

  const NEG = {
    'another take of the same lines (the camera’s take is not in the file)': { seed: 41, perf: 45, camAt: 3, camSeconds: 38, recBefore: 45, recAfter: 45, takes: true, omitTake: true, snr: 10 },
    'another take, a clean room': { seed: 42, perf: 30, camAt: 2, camSeconds: 25, recBefore: 30, recAfter: 30, takes: true, omitTake: true, snr: 20, wet: 0.3 },
    'another take, a long one': { seed: 43, perf: 60, camAt: 5, camSeconds: 50, recBefore: 60, recAfter: 60, takes: true, omitTake: true, snr: 25, wet: 0.2 },
    'other talk': { seed: 45, camOther: true, snr: 20 },
    'other talk against a long recording': { seed: 46, camOther: true, recBefore: 120, recAfter: 120 },
    'speech against music': { seed: 47, kind: 'music', camOther: true },
    'a 5-second clip of other talk': { seed: 48, camOther: true, camSeconds: 5 },
    'only the hum and hiss of the room': { seed: 44, camNoise: true },
  };
  for (const [name, o] of Object.entries(NEG)) { const { res } = match(scene(o)); ok(!res || res.level === 'low', `${name}: held back, not placed (${res ? res.level : 'nothing found'})`); }
  { const { res } = match(scene({ seed: 11, camSilent: true })); ok(!res, 'a silent camera: nothing found'); }

  // several clips against several files: a quick look picks the file, the full match lines it up
  const sc = [31, 32, 33, 34].map((seed, i) => scene({ seed, perf: 40 + i * 5, camAt: 2 + i, camSeconds: 25 + i * 3, snr: 12 }));
  const recs = sc.map((s) => { const a = to8k(s.rec, s.recRate); return { a, f: features(a) }; }); let right = 0, worst = 0;
  for (let i = 0; i < sc.length; i++) {
    const a = to8k(sc[i].cam, sc[i].camRate), f = features(a), fs = summed(f);
    const ranked = recs.map((r, j) => ({ j, q: quickScore(fs, summed(r.f)) })).sort((x, y) => y.q.score - x.q.score);
    let best = null; for (const k of ranked.slice(0, 2)) { const r = syncPair(a, f, recs[k.j].a, recs[k.j].f); if (r && (!best || r.score > best.r.score)) best = { j: k.j, r }; }
    if (best?.j === i) { right++; worst = Math.max(worst, Math.abs(errMs(sc[i], best.r)[0])); }
  }
  ok(right === 4 && worst < 1, `four clips against four recorder files: each finds its own file (${right}/4), within ${worst.toFixed(2)} ms`);
}

/* ---------- 2. The apps ---------- */
const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
await page.goto(srv.url + '#home'); await page.waitForSelector('.dock', { timeout: 30000 });
const lib = fs.readFileSync(new URL('./sync-scenes.js', import.meta.url), 'utf8') + '\nwindow.SS = { scene, speech };\n';
await page.addScriptTag({ type: 'module', content: lib }); await page.waitForFunction(() => !!window.SS, null, { timeout: 30000 });
const E = (fn, a) => page.evaluate(fn, a);
const fxApp = '.app-view[data-app="effects"]';
await E(() => (location.hash = 'effects'));
await page.waitForSelector(`${fxApp}.active > :not(.loading-block)`, { timeout: 30000 }); await page.waitForTimeout(600);

// The media: a 30-second camera take (VP8 + Opus in WebM) whose clock runs 1000 ppm fast against the recorder,
// a 24-bit WAV from the recorder, and a WAV of other talk.
const TRUTH = await E(async () => {
  const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js');
  window.__ed = () => shell.instance('effects').editor; window.__inst = () => shell.instance('effects'); window.__project = project;
  const M = await import('/vendor/mediabunny.js');
  const s = window.SS.scene({ seed: 61, perf: 50, recStart: 3, camAt: 4, camSeconds: 30, snr: 12, drift: 0.001 });
  const wav = (x, sr) => { // 24-bit PCM
    const n = x.length, b = new ArrayBuffer(44 + n * 3), v = new DataView(b), w = (o, t) => [...t].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 3, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, sr, true); v.setUint32(28, sr * 3, true); v.setUint16(32, 3, true); v.setUint16(34, 24, true); w(36, 'data'); v.setUint32(40, n * 3, true);
    for (let i = 0; i < n; i++) { const q = Math.max(-8388608, Math.min(8388607, Math.round(x[i] * 8388607))); v.setUint8(44 + i * 3, q & 255); v.setUint8(45 + i * 3, (q >> 8) & 255); v.setUint8(46 + i * 3, (q >> 16) & 255); }
    return new Blob([b], { type: 'audio/wav' });
  };
  const out = new M.Output({ format: new M.WebMOutputFormat(), target: new M.BufferTarget() });
  const cv = new OffscreenCanvas(64, 36), g = cv.getContext('2d');
  const vs = new M.CanvasSource(cv, { codec: 'vp8', bitrate: 2e5 }); out.addVideoTrack(vs, { frameRate: 10 });
  const as = new M.AudioBufferSource({ codec: 'opus', bitrate: 128e3 }); out.addAudioTrack(as);
  await out.start();
  const sec = s.cam.length / s.camRate;
  for (let k = 0; k < Math.ceil(sec); k++) {
    for (let f = 0; f < 10 && k + f / 10 < sec; f++) { g.fillStyle = `hsl(${(k * 10 + f) * 7 % 360} 60% 50%)`; g.fillRect(0, 0, 64, 36); await vs.add(k + f / 10, 0.1); }
    const a = Math.round(k * s.camRate), b = Math.min(s.cam.length, Math.round((k + 1) * s.camRate)); if (b <= a) continue;
    const ab = new AudioBuffer({ length: b - a, numberOfChannels: 1, sampleRate: s.camRate }); ab.copyToChannel(s.cam.subarray(a, b), 0); await as.add(ab);
  }
  await out.finalize();
  const cam = await project.assets.add(new File([out.target.buffer], 'Scene 4 take 2.webm', { type: 'video/webm' }));
  const rec = await project.assets.add(new File([wav(s.rec, s.recRate)], 'ZOOM0007.WAV', { type: 'audio/wav' }));
  const other = window.SS.scene({ seed: 62, perf: 40, camSeconds: 20, snr: 20 });
  const oth = await project.assets.add(new File([wav(other.rec, other.recRate)], 'ZOOM0008.WAV', { type: 'audio/wav' }));
  window.__ids = { cam: cam.id, rec: rec.id, other: oth.id };
  window.__camPcm = s.cam; window.__camRate = s.camRate;
  // the camera clip on the timeline, trimmed: it starts 2 s into the file (the first 2 s are its handle)
  const E1 = window.__ed(); const c = await E1.addAsset(cam.id);
  E1.edit('Trim', (sq) => { const v = sq.clips.find((x) => x.id === c.id); v.in = 2; v.dur = 25; v.start = 1; });
  E1.select([c.id]);
  return { offset: s.truth.offset, drift: s.truth.drift, clip: c.id };
});
const clips = () => E(() => JSON.parse(JSON.stringify(window.__ed().seqCtx.seq.clips)));
const expectIn = (inV) => inV * (1 + TRUTH.drift) + TRUTH.offset;

// the dialog
await page.locator(`${fxApp} button`, { hasText: 'Sync sound' }).first().click();
await page.waitForSelector('.modal.ed-sync-dialog', { timeout: 10000 });
const dlg = await E(() => { const m = document.querySelector('.modal.ed-sync-dialog'); return { radio: [...m.querySelectorAll('.ed-sync-choice input')].map((i) => ({ on: i.checked, off: i.disabled })), files: [...m.querySelectorAll('.ed-sync-file')].map((l) => ({ name: l.textContent.trim(), on: l.querySelector('input').checked })) }; });
ok(dlg.radio[0]?.on && dlg.radio[1]?.off, 'Sync sound opens on the selected clip (In to Out greyed out while none is set)', dlg.radio);
ok(dlg.files.length === 2 && dlg.files.every((f) => f.on), 'the sound files not on the timeline yet are ticked (the recorder’s files)', dlg.files);
await page.locator('.modal.ed-sync-dialog .ed-sync-file', { hasText: 'ZOOM0008' }).locator('input').uncheck();
const t0 = Date.now();
await page.locator('.modal.ed-sync-dialog .modal-foot .btn-primary').click();
await page.waitForFunction(() => [...document.querySelectorAll('.modal-title')].some((t) => t.textContent === 'Sound synced'), null, { timeout: 60000 });
const took = Date.now() - t0;
const rows = await E(() => [...document.querySelectorAll('.ed-sync-row')].map((r) => r.textContent));
const ppm = +(rows[0]?.match(/(\d+) parts per million/)?.[1] || 0);
ok(rows.length === 1 && /Sure/.test(rows[0]) && /ZOOM0007/.test(rows[0]) && Math.abs(ppm - 1000) <= 40, `the result says it is sure, names the file and the corrected clock drift (${ppm} ppm; ${took} ms)`, rows);
await page.locator('.modal .modal-foot .btn-primary', { hasText: 'Done' }).click(); await page.waitForTimeout(200);
let cs = await clips(); let v = cs.find((c) => c.id === TRUTH.clip), a = cs.find((c) => c.type === 'audio');
const inErr = a ? (a.in - expectIn(2)) * 1000 : NaN;
ok(a && Math.abs(a.start - 1) < 1e-6 && Math.abs(a.dur - 25) < 1e-3 && Math.abs(inErr) < 2, `the recording lands under the clip, lined up to ${inErr.toFixed(2)} ms`, a && { start: a.start, dur: a.dur, in: a.in, want: expectIn(2) });
ok(a && Math.abs(a.speed - 1.001) < 40e-6, `its speed undoes the clock drift (${a?.speed.toFixed(6)}; over a 30-second clip that is within a millisecond)`);
ok(v.muted && a?.link && a.link === v.link && a.sync?.clip === v.id && a.sync.level === 'high', 'the camera’s own sound is muted and the two are linked');
ok(a && cs.filter((c) => c.type === 'audio').length === 1 && (await E((id) => window.__ed().seqCtx.seq.tracks.find((t) => t.id === id)?.name, a.track)) !== 'Music', 'it goes on a free audio track (not Music)');
const insp = await E(() => document.querySelector('.app-view[data-app="effects"] .ed-sync-sec')?.textContent || '');
ok(/Sound sync/.test(insp) && /Sure/.test(insp) && /−1 fr/.test(insp) && /Listen to both/.test(insp), 'the panel shows Sound sync: sure, nudges, Listen to both', insp.slice(0, 200));

// what an export mixes: the recording, lined up with the camera's own sound at the start and the end of the clip
const mixErr = await E(async () => {
  const { Mixer } = await import('/src/apps/video/audio-mix.js'); const E1 = window.__ed(); const s = E1.seqCtx.seq;
  const v = s.clips.find((c) => c.type === 'video'), a = s.clips.find((c) => c.type === 'audio');
  const sr = 48000, out = [];
  for (const T of [v.start + 2, v.start + v.dur - 4]) {
    const mx = new Mixer(window.__project, { ...s, clips: [a], master: { volume: 1, limiter: false } }, { from: T, to: T + 2, sampleRate: sr, seconds: 2 });
    const L = []; for await (const [l] of mx.chunks()) L.push(...l);
    // the camera's own sound at the same timeline times, straight from the test scene
    const cam = new Float32Array(L.length); for (let i = 0; i < cam.length; i++) { const u = (v.in + (T - v.start) + i / sr); const x = u * window.__camRate; const k = Math.floor(x); cam[i] = window.__camPcm[k] ?? 0; }
    let best = -1e9, lag = 0; const N = 1.2 * sr | 0, R = 0.03 * sr | 0;
    for (let d = -R; d <= R; d++) { let c = 0; for (let i = R; i < N; i += 2) c += L[i + d] * cam[i]; if (c > best) { best = c; lag = d; } }
    out.push((lag / sr) * 1000);
  }
  return out;
});
ok(mixErr.every((e) => Math.abs(e) <= 2), `an export mixes the recording in sync with the picture at the start and the end of the clip (${mixErr.map((e) => e.toFixed(2)).join(' / ')} ms)`, mixErr);

// nudges
const fr = await E(() => 1 / window.__ed().seqCtx.seq.fps);
await page.locator(`${fxApp} .ed-sync-sec button`, { hasText: '+1 fr' }).click(); await page.waitForTimeout(150);
cs = await clips(); a = cs.find((c) => c.type === 'audio');
ok(Math.abs(a.in - (expectIn(2) - fr * 1.001)) < 0.002 && Math.abs(a.sync.nudge - fr) < 1e-6, 'one frame later: the sound moves one frame to the right under the picture');
await page.locator(`${fxApp} .ed-sync-sec button`, { hasText: '−¼' }).click(); await page.waitForTimeout(150);
const insp2 = await E(() => document.querySelector('.app-view[data-app="effects"] .ed-sync-sec')?.textContent || '');
ok(/Nudged \d+ ms later \(0\.75 frames\)/.test(insp2), 'the panel says how far it was nudged', insp2.match(/Nudged[^)]*\)/)?.[0]);
await page.locator(`${fxApp} .ed-sync-sec button`, { hasText: 'Reset' }).click(); await page.waitForTimeout(150);
cs = await clips(); a = cs.find((c) => c.type === 'audio');
ok(Math.abs(a.in - expectIn(2)) < 0.002 && Math.abs(a.sync.nudge) < 1e-9 && Math.abs(a.start - 1) < 1e-6, 'Reset puts it back where the match put it');

// listen to both
const lis = await E(async () => { const { listenBoth, stopListening } = await import('/src/apps/video/sound-sync.js'); const s = window.__ed().seqCtx.seq; const r = await listenBoth(window.__ed(), s.clips.find((c) => c.type === 'audio')); stopListening(); return r; });
ok(lis && lis.to - lis.from > 5, 'Listen to both plays the camera’s sound and the recording together', lis);

// linked clips: picked, moved, cut and copied together
const tlClip = (id) => page.locator(`${fxApp} .tl-clip[data-id="${id}"]`).first();
await E(() => window.__ed().select([]));
await tlClip(TRUTH.clip).click({ position: { x: 40, y: 32 } }); await page.waitForTimeout(150);
let sel = await E(() => window.__ed().seqCtx.seq.selection);
if (sel.length !== 2) console.log('     debug', sel, await E((id) => { const el = document.querySelector(`.app-view[data-app="effects"] .tl-clip[data-id="${id}"]`); const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.left + 40, r.top + 32); return { r: [r.left, r.top, r.width, r.height], hit: t?.className }; }, TRUTH.clip));
ok(sel.length === 2 && sel[0] === TRUTH.clip, 'clicking the video clip picks its synced sound too');
await tlClip(a.id).click({ position: { x: 40, y: 32 }, modifiers: ['Alt'] }); await page.waitForTimeout(150);
sel = await E(() => window.__ed().seqCtx.seq.selection);
ok(sel.length === 1 && sel[0] === a.id, 'Alt+click picks just the one clip');
const badge = await E((id) => !!document.querySelector(`.app-view[data-app="effects"] .tl-clip[data-id="${id}"] .tl-link`), a.id);
ok(badge, 'linked clips show a link mark on the timeline');
await E(async (id) => { const E1 = window.__ed(); E1.select([id, ...E1.seqCtx.seq.clips.filter((c) => c.id !== id && c.link).map((c) => c.id)]); await E1.engine.seek(11); E1.splitAtPlayhead(); }, TRUTH.clip);
cs = await clips();
const vids = cs.filter((c) => c.type === 'video').sort((x, y) => x.start - y.start), auds = cs.filter((c) => c.type === 'audio').sort((x, y) => x.start - y.start);
ok(vids.length === 2 && auds.length === 2 && vids[0].link === auds[0].link && vids[1].link === auds[1].link && vids[0].link !== vids[1].link && auds[1].sync.clip === vids[1].id && auds[0].sync.clip === vids[0].id,
  'cutting a synced pair leaves two synced pairs, each piece linked to its own partner', cs.map((c) => [c.type, c.link, c.sync?.clip]));
const before = new Set((await clips()).map((c) => c.id));
await E(() => { const E1 = window.__ed(); const s = E1.seqCtx.seq; E1.select(s.clips.filter((c) => c.start > 5).map((c) => c.id)); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true })); });
await page.waitForTimeout(200);
cs = await clips();
const copies = cs.filter((c) => !before.has(c.id));
ok(copies.length === 2 && copies[0].link && copies[0].link === copies[1].link && !cs.some((c) => before.has(c.id) && c.link === copies[0].link) && copies.find((c) => c.type === 'audio')?.sync?.clip === copies.find((c) => c.type === 'video')?.id && Math.abs(copies[0].start - copies[1].start) < 1e-6,
  'duplicating a synced pair makes a new synced pair, still lined up', copies.map((c) => [c.type, c.start, c.link, c.sync?.clip]));
await E(() => { const inst = window.__inst(); inst.undo(); inst.undo(); }); await page.waitForTimeout(200);
cs = await clips(); ok(cs.length === 2 && cs.filter((c) => c.type === 'audio').length === 1, 'undo takes the copy and the cut back');

// sync again after moving the sound off by hand: it finds its place again
await E(() => { const E1 = window.__ed(); const a = E1.seqCtx.seq.clips.find((c) => c.type === 'audio'); E1.edit('Slip', () => { a.in += 0.3; }); E1.select([a.id]); });
await page.waitForTimeout(150);
await page.locator(`${fxApp} .ed-sync-sec button`, { hasText: 'Sync again' }).click();
await page.waitForFunction(() => [...document.querySelectorAll('.modal-title')].some((t) => t.textContent === 'Sound synced'), null, { timeout: 60000 });
await page.locator('.modal .modal-foot .btn-primary', { hasText: 'Done' }).click(); await page.waitForTimeout(150);
cs = await clips(); a = cs.find((c) => c.type === 'audio');
ok(cs.filter((c) => c.type === 'audio').length === 1 && Math.abs(a.in - expectIn(2)) < 0.002, 'Sync again replaces the sound clip, lined up again');

// In to Out: just the part of the clip between them
await E(async () => { const E1 = window.__ed(); const s = E1.seqCtx.seq; E1.edit('Clear', (sq) => { sq.clips = sq.clips.filter((c) => c.type !== 'audio'); const v = sq.clips[0]; delete v.link; v.muted = false; sq.inPoint = 8; sq.outPoint = 14; sq.selection = []; }); });
const io = await E(async () => { const { syncTargets, runAndPlace } = await import('/src/apps/video/sound-sync.js'); const E1 = window.__ed(); const t = syncTargets(E1, 'inout'); await runAndPlace(E1, t, [window.__ids.rec], { quiet: true }); return JSON.parse(JSON.stringify(E1.seqCtx.seq.clips.find((c) => c.type === 'audio') || null)); });
ok(io && Math.abs(io.start - 8) < 1e-6 && Math.abs(io.dur - 6) < 1e-3 && Math.abs(io.in - expectIn(2 + 7)) < 0.002, 'In to Out: the sound goes under just that part, lined up', io && { start: io.start, dur: io.dur, in: io.in, want: expectIn(9) });

// several files: it picks the right one; a wrong file alone places nothing
const multi = await E(async () => {
  const { syncTargets, runAndPlace } = await import('/src/apps/video/sound-sync.js'); const E1 = window.__ed();
  E1.edit('Clear', (sq) => { sq.clips = sq.clips.filter((c) => c.type !== 'audio'); delete sq.inPoint; delete sq.outPoint; sq.selection = [sq.clips[0].id]; });
  const r1 = await runAndPlace(E1, syncTargets(E1, 'selection'), [window.__ids.other, window.__ids.rec], { quiet: true });
  E1.edit('Clear', (sq) => { sq.clips = sq.clips.filter((c) => c.type !== 'audio'); sq.selection = [sq.clips[0].id]; });
  const r2 = await runAndPlace(E1, syncTargets(E1, 'selection'), [window.__ids.other], { quiet: true });
  return { pick: r1.items[0].recId === window.__ids.rec && !!r1.items[0].placed, wrong: { placed: !!r2.items[0].placed, level: r2.items[0].result?.level || null, problem: r2.items[0].problem || null }, audio: E1.seqCtx.seq.clips.filter((c) => c.type === 'audio').length };
});
ok(multi.pick, 'given two recorder files, it finds the one that holds the take');
ok(!multi.wrong.placed && multi.audio === 0, `given only a file that does not hold the take, it places nothing (${multi.wrong.level || multi.wrong.problem})`, multi.wrong);

// the AI tool
const ai = await E(async () => { const t = window.__inst().aiTools().find((x) => x.name === 'sync_sound'); const r = await t.run({}); return { r, n: window.__ed().seqCtx.seq.clips.filter((c) => c.type === 'audio').length }; });
ok(ai.r.clips?.[0]?.placed && ai.r.clips[0].confidence === 'high' && ai.n === 1, 'the AI assistant’s sync_sound tool lines it up too', ai.r);

// the Video app: the clip menu and the panel
await E(() => (location.hash = 'video'));
await page.waitForSelector('.app-view[data-app="video"].active > :not(.loading-block)', { timeout: 30000 }); await page.waitForTimeout(500);
const vid = await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const E2 = shell.instance('video').editor; const s = E2.seqCtx.seq;
  const v = s.clips.find((c) => c.type === 'video'), a = s.clips.find((c) => c.type === 'audio');
  const labels = (E2.extraClipMenu?.(v) || []).filter((x) => x && x.label).map((x) => x.label);
  E2.select([a.id, v.id]); await new Promise((r) => setTimeout(r, 200));
  return { labels, panel: document.querySelector('.app-view[data-app="video"] .ed-sync-sec')?.textContent || '', cmd: shell.instance('video').commands.some((c) => c.id === 'video.syncsound') };
});
ok(vid.labels.includes('Sync sound again…') && vid.labels.includes('Listen to both together'), 'Video’s clip menu has Sync sound again and Listen to both', vid.labels);
ok(/Sound sync/.test(vid.panel) && vid.cmd, 'Video shows the Sound sync panel, and Sync sound is in the command search', vid.panel.slice(0, 80));

ok(errors.length === 0, 'no errors in the page', errors.slice(0, 5));
await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
