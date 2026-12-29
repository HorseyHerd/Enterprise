// Tests the on-device AI models that come with Enterprise (src/ai/ml.js): Segment Anything, the portrait cut-out
// and Whisper speech to text run in the real suite window with every request outside Enterprise's own server
// blocked, which also proves that they work offline and download nothing.
//
// Run: node tools/fetch-models.mjs   (once: puts the models in vendor/models, as the build does)
//      npm run test:ml               (add --speech <file.wav> to time Whisper on a real recording and see its text)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/enterprise-server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
let passed = 0, fails = 0;
const ok = (c, msg) => { if (c) { passed++; console.log('  ok    ' + msg); } else { fails++; console.log('  FAIL  ' + msg); } };

if (!fs.existsSync(path.join(root, 'vendor/models/hf/bundled.json'))) { console.error('The models are not in vendor/models yet: run node tools/fetch-models.mjs first.'); process.exit(1); }
const req = createRequire(import.meta.url); let chromium = null;
try { ({ chromium } = req('playwright')); } catch { try { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); } catch { /* none */ } }
if (!chromium) { console.log('Playwright is not installed: nothing to test.'); process.exit(0); }

const speechFile = args.includes('--speech') ? args[args.indexOf('--speech') + 1] : null;
const srv = await startServer({ port: 0, token: 'test', injectToken: true, log: () => { } });
const origin = new URL(srv.url).origin;
// Like the desktop app, which lets its own pages share memory between threads (desktop/main.js); --one-thread runs as on phones.
const browser = await chromium.launch({ args: args.includes('--one-thread') ? [] : ['--enable-features=SharedArrayBuffer'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const outside = [];
await page.route('**/*', (route) => {
  const u = route.request().url();
  if (u.startsWith(origin)) return route.continue();
  outside.push(u); return route.abort();
});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && /ml\.js|transformers|onnx|ort-wasm|model/i.test(m.text())) errors.push(m.text()); });

try {
  await page.goto(srv.url);
  await page.waitForLoadState('load');
  const E = (fn, arg) => page.evaluate(fn, arg);

  ok(await E(async () => (await import('/src/ai/ml.js')).mlBundled()), 'the models are found next to the app (bundled.json lists all of them)');
  const threads = () => E(async () => (await import('/vendor/transformers/transformers.min.js')).env.backends.onnx.wasm.numThreads);

  // Segment Anything: a click on a red ellipse selects the ellipse and not the gray background or the blue square.
  const sam = await E(async () => {
    const { samSegment } = await import('/src/ai/ml.js');
    const W = 640, H = 480, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#8a8f96'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#2b55d9'; g.fillRect(470, 60, 120, 120);
    g.fillStyle = '#d83a2e'; g.beginPath(); g.ellipse(280, 270, 150, 105, 0, 0, Math.PI * 2); g.fill();
    let t = performance.now();
    const r = await samSegment(c, [{ x: 280, y: 270, positive: true }], { cacheKey: 'test-ellipse' });
    const first = performance.now() - t; t = performance.now();
    const r2 = await samSegment(c, [{ x: 530, y: 120, positive: true }], { cacheKey: 'test-ellipse' });
    const again = performance.now() - t;
    const iou = (m, inside) => { let a = 0, b = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = m[y * W + x] > 0.5, i = inside(x, y); if (s && i) a++; if (s || i) b++; } return a / b; };
    return {
      size: [r.width, r.height], first, again,
      ellipse: iou(r.mask, (x, y) => ((x - 280) / 150) ** 2 + ((y - 270) / 105) ** 2 <= 1),
      square: iou(r2.mask, (x, y) => x >= 470 && x < 590 && y >= 60 && y < 180),
    };
  });
  console.log(`        (models run on ${await threads()} CPU thread(s))`);
  ok(sam.size[0] === 640 && sam.size[1] === 480, `Segment Anything returns a mask the size of the picture (${sam.size.join('×')})`);
  ok(sam.ellipse > 0.9, `Segment Anything selects the clicked shape (overlap ${(sam.ellipse * 100).toFixed(1)}%, ${Math.round(sam.first)} ms with loading)`);
  ok(sam.square > 0.9, `a second click on the same picture reuses its analysis (overlap ${(sam.square * 100).toFixed(1)}%, ${Math.round(sam.again)} ms)`);

  // Portrait cut-out: runs and gives a matte of the picture's size with values from 0 to 1.
  const mod = await E(async () => {
    const { modnetMatte } = await import('/src/ai/ml.js');
    const W = 400, H = 500, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#9cc3e6'); sky.addColorStop(1, '#e9eef2');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    g.fillStyle = '#3a2a22'; g.beginPath(); g.ellipse(200, 150, 70, 85, 0, 0, Math.PI * 2); g.fill(); // hair
    g.fillStyle = '#d9a383'; g.beginPath(); g.ellipse(200, 170, 58, 72, 0, 0, Math.PI * 2); g.fill(); // face
    g.fillStyle = '#2f4f6f'; g.beginPath(); g.moveTo(70, H); g.quadraticCurveTo(80, 270, 200, 260); g.quadraticCurveTo(320, 270, 330, H); g.fill(); // shoulders
    const t = performance.now(); const r = await modnetMatte(c);
    let lo = 1, hi = 0, nan = 0; for (const v of r.mask) { if (!(v >= 0 && v <= 1)) nan++; lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return { size: [r.width, r.height], ms: performance.now() - t, lo, hi, nan };
  });
  ok(mod.size[0] === 400 && mod.size[1] === 500 && !mod.nan, `the portrait cut-out returns a full-size matte of values from 0 to 1 (${Math.round(mod.ms)} ms with loading)`);
  ok(mod.hi - mod.lo > 0.5, `the matte separates something from the background (from ${mod.lo.toFixed(2)} to ${mod.hi.toFixed(2)})`);

  // Whisper: turns sound into text. A plain tone has no words, so only the pipeline is checked unless --speech is given.
  const wav = speechFile ? fs.readFileSync(speechFile).toString('base64') : null;
  const wh = await E(async (b64) => {
    const { transcribeLocal } = await import('/src/ai/ml.js');
    let blob, seconds;
    if (b64) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i); blob = new Blob([u], { type: 'audio/wav' }); }
    else { // three seconds of a soft 220 Hz tone as a 16-bit WAV
      const sr = 16000, n = sr * 3, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
      str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 220 * i) / sr) * 3000), true);
      blob = new Blob([buf], { type: 'audio/wav' });
    }
    { const ctx = new OfflineAudioContext(1, 1, 16000); seconds = (await ctx.decodeAudioData(await blob.arrayBuffer())).duration; }
    const t = performance.now(); const r = await transcribeLocal(blob, { language: 'en' });
    const first = performance.now() - t;
    let again = null; if (b64) { const t2 = performance.now(); await transcribeLocal(blob, { language: 'en' }); again = performance.now() - t2; }
    return { text: r.text, segments: r.segments.length, seconds, first, again };
  }, wav);
  ok(typeof wh.text === 'string', `Whisper runs on this computer (${wh.seconds.toFixed(1)} s of sound in ${(wh.first / 1000).toFixed(1)} s with loading)`);
  if (speechFile) {
    console.log(`        Whisper heard: "${wh.text}"`);
    console.log(`        ${wh.segments} caption(s); once loaded, ${(wh.again / 1000).toFixed(1)} s for ${wh.seconds.toFixed(1)} s of sound (${(wh.seconds / (wh.again / 1000)).toFixed(1)}× real time)`);
    ok(wh.text.trim().split(/\s+/).length >= 3, 'Whisper writes out the words of the recording');
  }

  const modelHosts = outside.filter((u) => /huggingface|hf\.co|jsdelivr|xethub/i.test(u));
  ok(!modelHosts.length, `no model or AI runtime came from the internet${modelHosts.length ? ': ' + modelHosts.slice(0, 3).join(', ') : ''}`);
  if (outside.length) console.log(`        (the app itself tried ${outside.length} outside request(s), blocked: ${[...new Set(outside.map((u) => new URL(u).host))].join(', ')})`);
  ok(!errors.length, `no errors from the models${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
} catch (e) {
  fails++; console.log('  FAIL  ' + (e.stack || e.message));
} finally {
  await browser.close();
  await srv.close?.();
}

console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
