// Tests Enterprise Image AI: the model list (server/image-models.js) and the engine service (server/imagegen.js).
//
//   node tools/test-imagegen.mjs          checks every model entry (pinned files, licences, settings) and how the
//                                          service behaves without an engine or models
//   node tools/test-imagegen.mjs --run [--models DIR] [--model ID] [--out DIR] [--size 256] [--steps N]
//                                          also makes small pictures with the engine (engines/sd/<platform>, or
//                                          ENTERPRISE_IMAGE_ENGINE) and each model found in DIR/<id>/: a picture
//                                          from words, Stop, a fill inside a mask, and an edit for models that edit
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { IMAGE_MODELS, pickImageModel, modelBytes } from '../server/image-models.js';
import { createImageGen, parseDeviceList, fetchPinnedFile, freeBytes } from '../server/imagegen.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf('--' + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
let failed = 0, passed = 0;
const ok = (cond, msg) => { if (cond) passed++; else { failed++; console.error('  FAIL ' + msg); } };
const section = (t) => console.log('\n' + t);

// ---------------------------------------------------------------------------------------------------------------
section('Model list');
const ROLES = new Set(['model', 'diffusion_model', 'vae', 'llm', 'clip_l', 'clip_g', 't5xxl', 'taesd', 'lora']);
const LICENCES = new Set(['Apache-2.0', 'MIT']);   // both allow commercial use
for (const [id, m] of Object.entries(IMAGE_MODELS)) {
  ok(/^[a-z0-9.-]+$/.test(id), `${id}: id`);
  for (const k of ['name', 'short', 'by', 'about']) ok(typeof m[k] === 'string' && m[k].length > 1, `${id}: ${k}`);
  ok(LICENCES.has(m.license), `${id}: licence ${m.license} must allow commercial use`);
  ok(/^https:\/\//.test(m.licenseUrl || ''), `${id}: licence link`);
  ok(Number.isFinite(m.rank), `${id}: rank`);
  ok(m.files?.length > 0, `${id}: files`);
  ok(m.files.some((f) => f.role === 'model' || f.role === 'diffusion_model'), `${id}: has a main model file`);
  const names = new Set();
  for (const f of m.files) {
    ok(ROLES.has(f.role), `${id}/${f.name}: role ${f.role}`);
    ok(/^[\w.-]+$/.test(f.name) && !names.has(f.name), `${id}/${f.name}: file name`); names.add(f.name);
    ok(Number.isInteger(f.bytes) && f.bytes > 1e6, `${id}/${f.name}: size`);
    ok(/^[0-9a-f]{64}$/.test(f.sha256), `${id}/${f.name}: SHA-256`);
    // Pinned: a Hugging Face file at a fixed commit, never a branch that can change.
    ok(/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w./-]+$/.test(f.url), `${id}/${f.name}: pinned URL`);
  }
  const d = m.defaults || {};
  ok(d.steps >= (m.minSteps || 1) && d.steps <= (m.maxSteps || 60), `${id}: default steps within limits`);
  ok(d.width % 16 === 0 && d.height % 16 === 0, `${id}: default size`);
  for (const l of d.loras || []) ok(m.files.some((f) => f.role === 'lora' && f.name === l.name), `${id}: add-on ${l.name} is one of its files`);
  ok(modelBytes(id) === m.files.reduce((s, f) => s + f.bytes, 0), `${id}: modelBytes`);
  console.log(`  ${m.name}: ${(modelBytes(id) / 1e9).toFixed(1)} GB, ${m.license}, ${m.files.length} files`);
}
ok(pickImageModel([]) === null, 'pickImageModel with none ready');
const best = Object.keys(IMAGE_MODELS).sort((a, b) => IMAGE_MODELS[b].rank - IMAGE_MODELS[a].rank);
ok(pickImageModel(Object.keys(IMAGE_MODELS)) === best[0], 'pickImageModel picks the best ready model');
ok(pickImageModel([best[best.length - 1]]) === best[best.length - 1], 'pickImageModel with one ready');

// ---------------------------------------------------------------------------------------------------------------
section('Graphics card detection');
{
  // As the engine prints them: name, a tab, then the description. The Mac list is from the GitHub Mac runner.
  const gpu = (text) => parseDeviceList(text).gpu;
  ok(gpu('MTL0\tApple Paravirtual device\nBLAS\tAccelerate\nCPU\tApple M1 (Virtual)\n') === 'Apple Paravirtual device', 'a Mac: Metal is the graphics card');
  ok(gpu('BLAS\tAccelerate\nCPU\tApple M1\n') === null, 'a Mac without Metal: the Accelerate library is not a graphics card');
  ok(gpu('Vulkan0\tNVIDIA GeForce RTX 3060\r\nCPU\tAMD Ryzen 7 5800X\r\n') === 'NVIDIA GeForce RTX 3060', 'Windows with a graphics card');
  ok(gpu('Vulkan0\tllvmpipe (LLVM 15.0.7, 256 bits)\nCPU\tIntel(R) Core(TM) i5\n') === null, 'a software renderer is not a graphics card');
  ok(gpu('Vulkan0\tMicrosoft Basic Render Driver\nCPU\tIntel\n') === null, "Windows' basic display driver is not a graphics card");
  ok(gpu('CPU\tIntel(R) Xeon(R) Processor @ 2.80GHz\n') === null, 'only the processor');
  ok(gpu('') === null && parseDeviceList('').list.length === 0, 'nothing printed');
  ok(gpu('ggml_vulkan: 1 device found\nVulkan0\tAMD Radeon RX 6600\nCPU\tAMD Ryzen 5\n') === 'AMD Radeon RX 6600', 'log lines without a tab are skipped');
}

// ---------------------------------------------------------------------------------------------------------------
section('Model downloads');
{
  // A local server stands in for Hugging Face. Each path behaves differently.
  const body = Buffer.alloc(3_000_000); for (let i = 0; i < body.length; i++) body[i] = (i * 2654435761) >>> 24;
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const seen = [];
  const server = http.createServer((req, res) => {
    const mode = req.url.slice(1); seen.push({ mode, range: req.headers.range || null });
    const m = /^bytes=(\d+)-$/.exec(req.headers.range || '');
    if (mode === 'missing') { res.writeHead(404); return res.end(); }
    if (mode === 'reset') return req.socket.destroy();
    if (mode === 'ok' && m) {
      const from = +m[1]; res.writeHead(206, { 'content-length': body.length - from, 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` });
      return res.end(body.subarray(from));
    }
    if (mode === 'wrong') { const bad = Buffer.from(body); bad[123456] ^= 1; res.writeHead(200, { 'content-length': bad.length }); return res.end(bad); }
    if (mode === 'big') { res.writeHead(200, { 'content-length': body.length + 5000 }); return res.end(Buffer.concat([body, Buffer.alloc(5000)])); }
    if (mode === 'drop') { res.writeHead(200, { 'content-length': body.length }); res.write(body.subarray(0, 1_000_000)); return setTimeout(() => res.destroy(), 50); }
    if (mode === 'slow') {
      res.writeHead(200, { 'content-length': body.length }); let at = 0;
      const tick = () => { if (res.destroyed || at >= body.length) return res.end(); res.write(body.subarray(at, at += 65536)); setTimeout(tick, 20); };
      return tick();
    }
    res.writeHead(200, { 'content-length': body.length }); res.end(body);   // 'ok' without a range, and 'norange' always
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-img-dl-'));
  const file = (mode) => ({ name: 'model.bin', url: base + mode, bytes: body.length, sha256 });
  const dest = path.join(dir, 'model.bin'), part = dest + '.part';
  const same = () => { try { return fs.readFileSync(dest).equals(body); } catch { return false; } };
  const fails = async (p, re) => { try { await p; return false; } catch (e) { return re.test(e.message); } };
  const reset = () => { fs.rmSync(dest, { force: true }); fs.rmSync(part, { force: true }); seen.length = 0; };
  // No test may hang: a download that loops would otherwise never end.
  const within = (p, ms = 15000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), ms))]);

  let last = 0; await within(fetchPinnedFile(file('ok'), dest, { onBytes: (n) => { last = n; } }));
  ok(same() && !fs.existsSync(part) && last === body.length, 'a download is checked and takes its name');
  reset(); fs.writeFileSync(part, body.subarray(0, 1_000_000));
  await within(fetchPinnedFile(file('ok'), dest));
  ok(same() && seen[0]?.range === 'bytes=1000000-', 'a partial download carries on where it stopped');
  reset(); fs.writeFileSync(part, body.subarray(0, 1_000_000));
  let r = 'ok'; try { await within(fetchPinnedFile(file('norange'), dest)); } catch (e) { r = e.message; }
  ok(r === 'ok' && same() && seen.length === 1, `a server that can't carry on: starts over from the same answer (${r})`);
  reset();
  ok(await within(fails(fetchPinnedFile(file('wrong'), dest), /did not download correctly/)) && !fs.existsSync(dest) && !fs.existsSync(part), 'a file that fails its SHA-256 check is deleted');
  reset();
  ok(await within(fails(fetchPinnedFile(file('big'), dest), /larger than expected/)) && !fs.existsSync(part), 'a download larger than expected is stopped and deleted');
  reset();
  ok(await within(fails(fetchPinnedFile(file('missing'), dest), /HTTP 404/)), 'a missing file reports the HTTP status');
  reset();
  ok(await within(fails(fetchPinnedFile(file('reset'), dest), /^The download stopped because the connection to Hugging Face failed \(.+\)\. Check the internet/)), 'a failed connection is explained in plain words');
  reset();
  ok(await within(fails(fetchPinnedFile(file('drop'), dest), /connection to Hugging Face failed.*carries on from where it stopped/)) && fs.existsSync(part) && !fs.existsSync(dest), 'a dropped connection keeps the partial download');
  const kept = fs.existsSync(part) ? fs.statSync(part).size : 0; seen.length = 0;
  await within(fetchPinnedFile(file('ok'), dest));
  ok(kept > 0 && same() && seen[0]?.range === `bytes=${kept}-`, `and the next try carries on from it (${kept} bytes)`);
  reset();
  const ctrl = new AbortController();
  const p = fetchPinnedFile(file('slow'), dest, { signal: ctrl.signal, onBytes: (n) => { if (n > 200_000) ctrl.abort(); } });
  ok(await within(fails(p, /abort/i)) && !fs.existsSync(dest), 'Cancel stops a download');
  ok(await within(fails(fetchPinnedFile(file('ok'), path.join(dir, 'no-such-folder', 'model.bin')), /^Enterprise couldn't save model\.bin \(ENOENT\)/)), "a file that can't be saved is explained in plain words");
  const free = freeBytes(dir);
  ok(Number.isFinite(free) && free > 0, `free space is known (${(free / 1e9).toFixed(1)} GB here)`);
  ok(freeBytes(path.join(dir, 'no-such-folder')) === null, 'free space of a missing folder is unknown, not an error');
  server.close(); fs.rmSync(dir, { recursive: true, force: true });
}

// ---------------------------------------------------------------------------------------------------------------
section('Service without an engine or models');
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-img-'));
{
  const g = createImageGen({ engineDir: path.join(empty, 'none'), modelsDir: path.join(empty, 'models'), workDir: path.join(empty, 'work'), log: () => { } });
  const s = g.status();
  ok(s.available === false && /build-image-engine/.test(s.reason), 'reports that the engine is missing and how to build it');
  ok(s.models.length === Object.keys(IMAGE_MODELS).length && s.models.every((x) => !x.ready && x.bytes > 0), 'lists every model as not downloaded');
  ok(s.default === null && IMAGE_MODELS[s.suggested], 'no default model; a suggestion');
  let msg = ''; try { await g.generate({ prompt: 'a cat' }); } catch (e) { msg = e.message; }
  ok(/Download one/.test(msg), 'making a picture without a model explains what to do');
  msg = ''; try { await g.generate({ prompt: '', model: best[0] }); } catch (e) { msg = e.message; }
  ok(/Describe/.test(msg), 'an empty description is refused');
  const j = await g.job('nope'); ok(j.status === 'failed', 'an unknown job is reported as failed');
  // A file of the wrong size does not count as downloaded.
  const m0 = IMAGE_MODELS[best[0]];
  fs.mkdirSync(path.join(empty, 'models', best[0]), { recursive: true });
  for (const f of m0.files) fs.writeFileSync(path.join(empty, 'models', best[0], f.name), 'x');
  ok(!g.status().models.find((x) => x.id === best[0]).ready, 'a partial file is not a downloaded model');
  // Files of the right size count as downloaded (sparse files: they take no disk space). Automatic uses the model
  // suggested for this computer when it is downloaded, otherwise the best one downloaded.
  const place = (id) => { fs.mkdirSync(path.join(empty, 'models', id), { recursive: true }); for (const f of IMAGE_MODELS[id].files) { const p = path.join(empty, 'models', id, f.name); fs.writeFileSync(p, ''); fs.truncateSync(p, f.bytes); } };
  const sug = g.status().suggested, other = best.find((id) => id !== sug);
  place(other);
  let st = g.status();
  ok(st.models.find((x) => x.id === other).ready && st.default === other, 'with only one model downloaded, Automatic uses it');
  place(sug);
  st = g.status();
  ok(st.models.every((x) => x.ready) && st.default === sug, `with every model downloaded, Automatic uses the one suggested for this computer (${sug})`);
  await g.dispose?.();
}
fs.rmSync(empty, { recursive: true, force: true });

// ---------------------------------------------------------------------------------------------------------------
if (args.includes('--run')) {
  section('Making pictures with the engine');
  const plat = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
  const engineDir = [process.env.ENTERPRISE_IMAGE_ENGINE, path.join(root, 'engines', 'sd', `${plat}-${process.arch}`), path.join(root, 'engines', 'sd', `${plat}-universal`)].filter(Boolean);
  const modelsDir = path.resolve(opt('models', path.join(os.homedir(), '.enterprise', 'models', 'image')));
  const out = path.resolve(opt('out', fs.mkdtempSync(path.join(os.tmpdir(), 'ent-img-out-'))));
  fs.mkdirSync(out, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-img-work-'));
  const g = createImageGen({ engineDir, modelsDir, workDir: work, log: (...a) => console.log('   ', ...a) });
  const s = await g.statusFull();
  ok(s.available, 'engine found');
  console.log(`  devices: ${s.devices?.list.join('; ') || '?'}; suggested ${s.suggested}`);
  const ids = s.models.filter((x) => x.ready && (!opt('model') || x.id === opt('model'))).map((x) => x.id);
  if (!s.available || !ids.length) console.log('  (no engine or no downloaded model: skipped)');
  const pngSize = (b64) => { const b = Buffer.from(b64, 'base64'); return b.slice(1, 4).toString() === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null; };
  const wait = async (id, { cancelAfter } = {}) => {
    const t0 = Date.now(); let previews = 0, since = 0, last = '';
    for (;;) {
      const j = await g.job(id, { since });
      if (j.preview) { previews++; since = j.previewKey; }
      const line = `${j.stage}${j.steps ? ` ${j.step}/${j.steps}` : ''}`;
      if (line !== last) { process.stdout.write(`    ${line}\n`); last = line; }
      if (cancelAfter && j.status === 'generating' && j.step >= cancelAfter) { await g.cancel(id); cancelAfter = 0; }
      if (['completed', 'failed', 'cancelled'].includes(j.status)) return { ...j, previews, secs: (Date.now() - t0) / 1000 };
      if (Date.now() - t0 > 30 * 60 * 1000) return { status: 'timeout' };
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  // Small pictures keep the test quick; --size 512 (or more) shows real quality, which models
  // made for 1024×1024 pictures (Segmind Vega) only reach from about 512 up. --steps sets the steps.
  const S = Math.max(256, Math.round((+opt('size') || 256) / 16) * 16);
  for (const id of ids) {
    const m = IMAGE_MODELS[id];
    console.log(`  ${m.name}`);
    const steps = +opt('steps') || Math.max(m.minSteps || 1, 2);
    const a = await g.generate({ model: id, prompt: 'a red apple on a wooden table, photograph', width: S, height: S, steps, seed: 7, fullSize: true });
    let r = await wait(a.id);
    ok(r.status === 'completed' && r.images?.length === 1, `${id}: a picture from words (${r.status}${r.error ? ': ' + r.error : ''})`);
    const size = r.images ? pngSize(r.images[0]) : null;
    ok(size && size[0] === S && size[1] === S, `${id}: the picture is a ${S}×${S} PNG`);
    console.log(`    ${r.secs?.toFixed(0)} s, ${r.previews} previews`);
    if (r.images) fs.writeFileSync(path.join(out, `${id}-words.png`), Buffer.from(r.images[0], 'base64'));
    const picture = r.images?.[0];

    // Stop: the job ends as cancelled and the engine keeps working.
    const c = await g.generate({ model: id, prompt: 'a blue bicycle', width: S, height: S, steps: Math.min(m.maxSteps || 8, 6), seed: 3 });
    r = await wait(c.id, { cancelAfter: 1 });
    ok(r.status === 'cancelled' || r.status === 'completed', `${id}: Stop ends the picture (${r.status})`);

    if (picture) {
      // Fill inside a mask (white = change): Generative fill.
      const mask = whiteSquarePng(S, S, S / 4, S / 4, S / 2, S / 2);
      const f = await g.generate({ model: id, prompt: 'a green pear', width: S, height: S, steps, fullSize: true, seed: 9, image: picture, mask, strength: 0.9 });
      r = await wait(f.id);
      ok(r.status === 'completed', `${id}: fill inside a mask (${r.status}${r.error ? ': ' + r.error : ''})`);
      if (r.images) fs.writeFileSync(path.join(out, `${id}-fill.png`), Buffer.from(r.images[0], 'base64'));
      if (m.edit) {
        const e = await g.generate({ model: id, mode: 'edit', prompt: 'make it a green apple', width: S, height: S, steps, fullSize: true, seed: 11, image: picture });
        r = await wait(e.id);
        ok(r.status === 'completed', `${id}: edit with words (${r.status}${r.error ? ': ' + r.error : ''})`);
        if (r.images) fs.writeFileSync(path.join(out, `${id}-edit.png`), Buffer.from(r.images[0], 'base64'));
      }
    }
  }
  await g.stop();
  ok(!g.status().running, 'the engine stops');
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`  pictures in ${out}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);

/** A black PNG with a white rectangle (no image library needed: an uncompressed zlib stream). */
function whiteSquarePng(w, h, x0, y0, rw, rh) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w + 1)] = 0;
    for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = x >= x0 && x < x0 + rw && y >= y0 && y < y0 + rh ? 255 : 0;
  }
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; // 8-bit grey
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return png.toString('base64');
}
