// Tests the film features of Enterprise Effects and Enterprise Video, in the real apps:
//  1. frame rates and timecode: timecode maths (drop-frame at 29.97 and 59.94, 23.976 non-drop), a 23.976 clip
//     setting a new project's frame rate, the timecode display, typing a timecode to jump, frame steps, drop-frame in
//     Project settings, every frame of a 23.976 export in place, 120 fps footage played as slow motion frame by
//     frame, and a synced sound following its video when the video's speed changes,
//  2. 16-bit color: a regraded gradient bands when kept in 8 bits between passes and stays smooth in 16, and the
//     dithered output keeps the in-between shades.
// Run: npm run test:film
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as R from '../src/apps/video/rates.js';
import { startServer } from '../server/enterprise-server.js';

let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };
const F23 = 24000 / 1001, F29 = 30000 / 1001, F59 = 60000 / 1001;

/* ---------- 1a. Timecode maths ---------- */
{
  const tc = (n, fps, d) => R.frameToTimecode(n, fps, d).join(':');
  ok(tc(1799, F29, true) === '0:0:59:29' && tc(1800, F29, true) === '0:1:0:2' && tc(17982, F29, true) === '0:10:0:0', '29.97 drop-frame skips ;00 and ;01 each minute, except every tenth');
  ok(tc(3599, F59, true) === '0:0:59:59' && tc(3600, F59, true) === '0:1:0:4', '59.94 drop-frame skips four frame numbers each minute');
  let bad = 0; for (const [fps, d] of [[F29, true], [F59, true], [F23, false], [25, false], [F29, false], [48, false]]) for (let n = 0; n < 400000; n += 13) if (R.timecodeToFrame(R.frameToTimecode(n, fps, d), fps, d) !== n) bad++;
  ok(bad === 0, 'timecode → frame → timecode comes back the same at every rate', bad);
  ok(R.timecode(3600, F29, { drop: true, full: true }) === '01:00:00;00' && R.timecode(3600, F59, { drop: true, full: true }) === '01:00:00;00', 'drop-frame timecode keeps pace with the clock: one real hour reads 01:00:00;00');
  ok(R.timecode(3600, F23, { full: true }) === '00:59:56:09', 'at 23.976 timecode runs behind the clock, as on any film timeline (one real hour: 00:59:56:09)');
  ok(R.footageRate(29.98) === F29 && R.footageRate(23.9761) === F23 && R.footageRate(120) === 120 && R.footageRate(119.88) === 120000 / 1001, 'a measured rate snaps to the rate it is meant to be (a phone’s 29.98 is 29.97)');
  ok(R.projectRateFor(120) === 60 && R.projectRateFor(119.88) === F59 && R.projectRateFor(F23) === F23 && R.projectRateFor(12) === 24, 'high-speed footage gets a timeline rate it divides into (120 → 60, 119.88 → 59.94)');
  const sq = { fps: F29 };
  ok(Math.abs(R.parseTimecode('00:01:00;02', sq) - 1800 / F29) < 1e-9 && Math.abs(R.parseTimecode('10002', sq) - 1800 / F29) < 1e-9 && R.parseTimecode('1:00:60', sq) === null && R.parseTimecode('soon', sq) === null,
    'typed timecodes are read (01:00:00;02, or 10002 in pairs), and nonsense is refused');
}

/* ---------- The apps ---------- */
const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
await page.goto(srv.url + '#home'); await page.waitForSelector('.dock', { timeout: 30000 });
const E = (fn, a) => page.evaluate(fn, a);
const fxApp = '.app-view[data-app="effects"]';
await E(() => (location.hash = 'effects'));
await page.waitForSelector(`${fxApp}.active > :not(.loading-block)`, { timeout: 30000 }); await page.waitForTimeout(600);

// Test footage: each frame shows its own number (two grey levels), so an export can be checked frame by frame.
await E(async () => {
  const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js');
  window.__ed = () => shell.instance('effects').editor; window.__inst = () => shell.instance('effects'); window.__project = project;
  const M = await import('/vendor/mediabunny.js'); window.__M = M;
  window.__mk = async (fps, seconds, name) => {
    const out = new M.Output({ format: new M.WebMOutputFormat(), target: new M.BufferTarget() });
    const cv = new OffscreenCanvas(64, 36), g = cv.getContext('2d');
    const vs = new M.CanvasSource(cv, { codec: 'vp8', bitrate: 4e5 }); out.addVideoTrack(vs, { frameRate: fps });
    await out.start();
    for (let i = 0; i < Math.round(seconds * fps); i++) { const a = (i % 32) * 8, b = Math.floor(i / 32) * 8; g.fillStyle = `rgb(${a},${a},${a})`; g.fillRect(0, 0, 32, 36); g.fillStyle = `rgb(${b},${b},${b})`; g.fillRect(32, 0, 32, 36); await vs.add(i / fps, 1 / fps); }
    await out.finalize();
    return (await project.assets.add(new File([out.target.buffer], name, { type: 'video/webm' }))).id;
  };
  // The frame numbers shown in a video file, in order, and its measured frame rate.
  window.__frames = async (blob) => {
    const input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS }); const v = await input.getPrimaryVideoTrack();
    const rate = (await v.computeFrameRateMetrics()).bestGuessFrameRate; const sink = new M.CanvasSink(v, { width: 64, height: 36, fit: 'fill' }); const out = [];
    for await (const w of sink.canvases()) { const x = w.canvas.getContext('2d'); const L = x.getImageData(12, 18, 1, 1).data[0], Rr = x.getImageData(48, 18, 1, 1).data[0]; out.push(Math.round(L / 8) + 32 * Math.round(Rr / 8)); }
    return { rate, frames: out };
  };
});

/* ---------- 1b. A 23.976 clip on an empty timeline ---------- */
const first = await E(async () => {
  const id = await window.__mk(24000 / 1001, 12, 'A001_C003_23976.webm'); window.__c23 = id;
  const E1 = window.__ed(); const before = E1.seq.fps; const c = await E1.addAsset(id); await new Promise((r) => setTimeout(r, 300));
  const toast = [...document.querySelectorAll('.toast .toast-msg')].map((t) => t.textContent).find((t) => /matches this clip/.test(t)) || '';
  return { before, fps: E1.seq.fps, w: E1.seq.w, h: E1.seq.h, toast, clip: c.id };
});
ok(Math.abs(first.fps - F23) < 1e-9 && first.w === 64 && first.h === 36, `the first clip sets the project to its size and frame rate (${first.before} → ${R.rateLabel(first.fps)} fps)`, first);
ok(/64 × 36 at 23\.976 frames per second/.test(first.toast), 'and says so', first.toast);
await E(async () => { await window.__ed().engine.seek(10); });
await page.waitForTimeout(150);
let shown = await E(() => document.querySelector('.app-view[data-app="effects"] .ed-time').textContent);
ok(shown === '00:00:09:23', `the time display shows timecode at 23.976 (10 s in: ${shown})`);
await page.locator(`${fxApp} .ed-time`).click();
await page.locator(`${fxApp} .ed-time-input`).fill('00:00:05:12'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
let t = await E(() => window.__ed().engine.time);
ok(Math.abs(t - 132 / F23) < 1e-6, `typing a timecode jumps there (00:00:05:12 = frame 132, ${t.toFixed(4)} s)`);
await page.locator(`${fxApp} .ed-time`).click();
await page.locator(`${fxApp} .ed-time-input`).fill('+12'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
t = await E(() => window.__ed().engine.time);
ok(Math.abs(t - 144 / F23) < 1e-6, '+12 moves twelve frames on');
await page.locator(`${fxApp} button[aria-label="Next frame (→)"]`).click(); await page.waitForTimeout(100);
t = await E(() => window.__ed().engine.time); shown = await E(() => document.querySelector('.app-view[data-app="effects"] .ed-time').textContent);
ok(Math.abs(t - 145 / F23) < 1e-6 && shown === '00:00:06:01', `Next frame steps exactly one frame (${shown})`);

// every frame of a 23.976 export is the right one
const ex23 = await E(async () => {
  const { renderVideo } = await import('/src/apps/video/render.js'); const s = window.__ed().seq;
  const r = await renderVideo(window.__ed(), { format: 'webm', width: 64, height: 36, fps: s.fps, from: 0, to: 4, bitrate: 6e5 });
  return window.__frames(r.blob);
});
const seq23 = ex23.frames.every((f, i) => f === i);
ok(ex23.frames.length === Math.round(4 * F23) && seq23 && Math.abs(ex23.rate - F23) < 1e-6, `a 23.976 export holds every frame once, in order (${ex23.frames.length} frames, ${ex23.rate.toFixed(3)} fps)`, ex23.frames.slice(0, 60).join(','));

// Project settings: the film and TV rates, drop-frame at 29.97
await E(() => window.__ed().select([]));
await page.waitForTimeout(150);
const opts = await E(() => [...document.querySelectorAll('.app-view[data-app="effects"] .ed-inspector select option')].map((o) => o.value));
ok(['23.976', '24', '25', '29.97', '30', '47.952', '48', '50', '59.94', '60'].every((v) => opts.includes(v)), 'Project settings (in Effects, with nothing selected) offer 23.976, 29.97, 47.952 and 59.94 with the others', opts);
await E(() => { const sel = [...document.querySelectorAll('.app-view[data-app="effects"] .ed-inspector select')].find((s) => [...s.options].some((o) => o.value === '29.97')); sel.value = '29.97'; sel.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(200);
const df = await E(async () => {
  const { makeClip } = await import('/src/apps/video/sequence.js'); const E1 = window.__ed();
  E1.edit('A long title', (s) => { s.clips.push(makeClip('color', { id: 'long', track: 'v2', start: 0, dur: 80, color: '#000000' })); }); // so the timeline runs past a minute
  await E1.engine.seek(1800 / (30000 / 1001)); await new Promise((r) => setTimeout(r, 100)); return { fps: window.__ed().seq.fps, text: document.querySelector('.app-view[data-app="effects"] .ed-time').textContent, seg: [...document.querySelectorAll('.app-view[data-app="effects"] .ed-inspector .segmented button')].map((b) => b.textContent).join('|') }; });
ok(Math.abs(df.fps - F29) < 1e-9 && df.seg === 'Drop-frame|Non-drop', 'choosing 29.97 offers drop-frame or non-drop timecode', df);
ok(df.text === '00:01:00;02', `drop-frame timecode shows ; and skips ;00 and ;01 at the minute (frame 1800: ${df.text})`);
await page.locator(`${fxApp} .ed-inspector button`, { hasText: 'Non-drop' }).first().click(); await page.waitForTimeout(150);
shown = await E(() => document.querySelector('.app-view[data-app="effects"] .ed-time').textContent);
ok(shown === '00:01:00:00', `non-drop counts every frame number (${shown})`);

/* ---------- 1c. 120 fps footage, slow motion frame by frame ---------- */
const slow = await E(async () => {
  const E1 = window.__ed();
  E1.edit('Reset', (s) => { s.clips = []; });
  const id = await window.__mk(120, 2, 'slowmo_120fps.webm'); const c = await E1.addAsset(id, { start: 0 }); await new Promise((r) => setTimeout(r, 200));
  const matched = E1.seq.fps; E1.edit('Film rate', (s) => { s.fps = 24; });
  E1.select([c.id]); await new Promise((r) => setTimeout(r, 400));
  const note = document.querySelector('.app-view[data-app="effects"] .ed-rate-note')?.textContent || '';
  const btn = [...document.querySelectorAll('.app-view[data-app="effects"] .ed-rate-note button')][0]; btn?.click(); await new Promise((r) => setTimeout(r, 150));
  const cl = E1.seq.clips.find((x) => x.id === c.id);
  const { renderVideo } = await import('/src/apps/video/render.js');
  const r = await renderVideo(E1, { format: 'webm', width: 64, height: 36, fps: 24, from: 0, to: 2, bitrate: 6e5 });
  return { matched, note, speed: cl.speed, dur: cl.dur, fps: E1.seq.fps, ...(await window.__frames(r.blob)) };
});
ok(slow.matched === 60, `120 fps footage on an empty timeline makes it 60 fps (${slow.matched})`);
ok(/Shot at 120 fps; the project is 24 fps/.test(slow.note) && /Slow motion: play every frame \(20% speed\)/.test(slow.note), 'a 120 fps clip on a 24 fps timeline offers slow motion that plays every frame', slow.note);
ok(Math.abs(slow.speed - 0.2) < 1e-9 && Math.abs(slow.dur - 10) < 1e-6, `one click: 20% speed, the clip now lasts ${slow.dur.toFixed(2)} s`);
ok(slow.frames.length === 48 && slow.frames.every((f, i) => f === i), 'and each of its frames plays once, in order', slow.frames.join(','));

/* ---------- 1d. A synced sound follows its video's speed ---------- */
const follow = await E(async () => {
  const E1 = window.__ed(); const { conformClip } = await import('/src/apps/video/panels.js');
  const v0 = E1.seq.clips[0];
  E1.edit('Fake sync', (s) => { const v = s.clips[0]; v.link = 'L1'; v.speed = 1; v.dur = 2; s.clips.push({ id: 'snd1', type: 'audio', track: 'a1', start: 0, dur: 2, in: 3, speed: 1.0001, volume: 1, link: 'L1', effects: [], keyframes: {}, sync: { clip: v.id, level: 'high', off0: 3, drift: 0.0001, nudge: 0, cam: [0, 2], rec: 60 } }); });
  const v = E1.seq.clips.find((x) => x.id === v0.id); conformClip(E1, v, 0.5);
  const a = E1.seq.clips.find((x) => x.id === 'snd1'); return { vs: v.speed, vd: v.dur, as: a.speed, ad: a.dur, ain: a.in };
});
ok(Math.abs(follow.vs - 0.5) < 1e-9 && Math.abs(follow.as - 0.5 * 1.0001) < 1e-9 && Math.abs(follow.ad - follow.vd) < 1e-6 && Math.abs(follow.ain - 3) < 1e-9, 'when the video’s speed changes, its synced sound changes with it and stays lined up', follow);

/* ---------- 2. 16-bit color ---------- */
// A smooth gradient, darkened 3 stops by the grade and brought back up by a steep curve in the next pass. Kept in 8 bits
// between the passes, only 33 levels survive (wide bands); in 16 bits the gradient stays smooth.
const band = await E(async () => {
  const E1 = window.__ed(), project = window.__project, comp = E1.engine.comp;
  const cv = new OffscreenCanvas(512, 64), g = cv.getContext('2d'), img = g.createImageData(512, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 512; x++) { const v = Math.round((x / 511) * 255), i = (y * 512 + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0); const a = await project.assets.add(new File([await cv.convertToBlob({ type: 'image/png' })], 'gradient.png', { type: 'image/png' }));
  E1.edit('Reset', (s) => { s.clips = []; }); const c = await E1.addAsset(a.id, { start: 0 });
  E1.edit('Grade', (s) => { s.w = 512; s.h = 64; const cl = s.clips.find((x) => x.id === c.id); cl.fit = 'fill'; cl.color = { exposure: -3 }; cl.colorPro = { curves: { rgb: [[0, 0], [32, 255], [255, 255]] } }; });
  const measure = async () => {
    E1.engine.applySize(1); await E1.engine.renderFrame(0.5);
    const o = new OffscreenCanvas(comp.w, comp.h), x = o.getContext('2d'); x.drawImage(comp.canvas, 0, 0); const d = x.getImageData(0, 0, comp.w, comp.h).data;
    const prof = []; for (let i = 0; i < comp.w; i++) { let sum = 0; for (let y = 0; y < comp.h; y++) sum += d[(y * comp.w + i) * 4]; prof.push(sum / comp.h); }
    let jump = 0; for (let i = 24; i < 120; i++) jump = Math.max(jump, prof[i + 1] - prof[i]); // the steep part of the curve
    const row = new Set(); for (let i = 0; i < 128; i++) row.add(d[(10 * comp.w + i) * 4]);
    return { depth: comp.depth, jump: +jump.toFixed(2), levels: new Set(prof.slice(0, 128).map((v) => Math.round(v))).size, row: row.size, w: comp.w };
  };
  const hi = await measure();
  comp.canFloat = false; comp.setSize(comp.w, comp.h, 512, 64); const lo = await measure();
  comp.canFloat = !!comp.gl.getExtension('EXT_color_buffer_float'); comp.setSize(comp.w, comp.h, 512, 64); const back = await measure();
  return { hi, lo, back };
});
ok(band.hi.depth === 16, 'the graphics run the passes in 16-bit floating point', band);
ok(band.lo.depth === 8 && band.lo.jump >= 6, `kept in 8 bits between passes, a regraded gradient bands (steps of ${band.lo.jump} levels, ${band.lo.levels} levels left)`, band.lo);
ok(band.hi.jump <= 2.5 && band.hi.levels > 3 * band.lo.levels, `in 16 bits the same grade stays smooth (largest step ${band.hi.jump}, ${band.hi.levels} levels)`, band.hi);
ok(band.hi.row > band.lo.row, `and the dithered 8-bit output keeps the in-between shades as fine grain (${band.hi.row} shades in a row against ${band.lo.row})`);
ok(band.back.depth === 16 && Math.abs(band.back.jump - band.hi.jump) < 0.5, 'switching back gives the same result');

ok(errors.length === 0, 'no errors in the page', errors.slice(0, 5));
await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
