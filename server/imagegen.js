// Enterprise Image AI: makes and edits pictures on this computer with stable-diffusion.cpp (MIT licence), which
// comes with the desktop app. The engine runs as its own process (sd-server), listening only on 127.0.0.1 and
// answering only requests that carry a key made for that run. It starts when a picture is first asked for and
// stops after a few idle minutes, so its memory goes back to the computer.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { IMAGE_MODELS, pickImageModel } from './image-models.js';

const EXE = process.platform === 'win32' ? 'sd-server.exe' : 'sd-server';
const IDLE_MS = 8 * 60 * 1000;
const ROLE_ARG = { model: '-m', diffusion_model: '--diffusion-model', vae: '--vae', llm: '--llm', clip_l: '--clip_l', clip_g: '--clip_g', t5xxl: '--t5xxl', taesd: '--taesd' };

/**
 * Reads sd-server --list-devices ("name<tab>description" a line) into {list, gpu}: gpu is the first graphics card,
 * or null. The processor, math libraries listed as devices (Accelerate on Macs) and software renderers are not
 * graphics cards.
 */
export function parseDeviceList(text) {
  const list = String(text || '').split(/\r?\n/).filter((l) => l.includes('\t')).map((l) => { const [name, ...rest] = l.split('\t'); return { name: name.trim(), desc: rest.join(' ').trim() }; });
  const gpu = list.find((d) => !/^(cpu|blas)/i.test(d.name) && !/llvmpipe|lavapipe|swiftshader|software|basic render/i.test(d.desc));
  return { list, gpu: gpu ? gpu.desc || gpu.name : null };
}

const sizeOf = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };

/** Free bytes on the drive that holds dir, or null when the system can't say. */
export function freeBytes(dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return null; }
}

const plain = (message) => Object.assign(new Error(message), { plain: true });

/**
 * Downloads one pinned file ({url, bytes, sha256, name}) to dest. A partial download (dest + '.part') carries on
 * where it stopped. The file is checked against its size and SHA-256 before it takes its name; one that fails is
 * deleted. Errors come back in plain words (the technical reason in brackets), except a cancel.
 */
export async function fetchPinnedFile(f, dest, opts = {}) {
  try { return await fetchPinned(f, dest, opts); } catch (e) {
    if (e?.plain || opts.signal?.aborted) throw e;
    const why = e?.cause?.code || e?.code || e?.message || String(e);
    if (e?.code === 'ENOSPC') throw plain('The disk is full. Free up some space and try again: the download carries on from where it stopped.');
    if (e?.syscall && e?.path) throw plain(`Enterprise couldn't save ${f.name} (${why}). Check that the drive isn't full or read-only, then try again.`);
    throw plain(`The download stopped because the connection to Hugging Face failed (${why}). Check the internet connection and try again: it carries on from where it stopped.`);
  }
}

async function fetchPinned(f, dest, { onBytes = () => { }, signal, fetch = globalThis.fetch }) {
  const part = dest + '.part';
  let have = sizeOf(part);
  if (have > f.bytes) have = 0;
  const drop = async (r) => { try { await r.body?.cancel(); } catch { /* already closed */ } };
  let r = null;
  if (have < f.bytes) {
    // No cookies, and not through the browser's cache: the files are large and only needed once.
    r = await fetch(f.url, { headers: have ? { range: `bytes=${have}-` } : {}, signal, redirect: 'follow', credentials: 'omit', cache: 'no-store' });
    if (r.status === 416) { await drop(r); await fsp.rm(part, { force: true }); throw plain(`${f.name} could not carry on downloading. Try again to start it over.`); }
    if (!r.ok) { await drop(r); throw plain(`Download failed (HTTP ${r.status}). Check the internet connection and try again.`); }
    // A server that can't carry on sends the whole file instead: start again from the beginning.
    if (have && r.status !== 206) have = 0;
    else if (have && !String(r.headers.get('content-range') || '').startsWith(`bytes ${have}-`)) {
      await drop(r); await fsp.rm(part, { force: true }); throw plain(`${f.name} did not download correctly. Try again.`);
    }
  }
  const hash = crypto.createHash('sha256');
  if (have) for await (const c of fs.createReadStream(part, { end: have - 1 })) hash.update(c);
  if (r) {
    let n = have; onBytes(n);
    const tooBig = plain('The download was larger than expected.');
    const meter = new Transform({
      transform(chunk, _enc, cb) {
        n += chunk.length;
        if (n > f.bytes) return cb(tooBig);
        hash.update(chunk); onBytes(n); cb(null, chunk);
      },
    });
    try {
      await pipeline(Readable.fromWeb(r.body), meter, fs.createWriteStream(part, { flags: have ? 'a' : 'w' }), ...(signal ? [{ signal }] : []));
    } catch (e) {
      if (e === tooBig) await fsp.rm(part, { force: true });
      throw e;
    }
  }
  if (sizeOf(part) !== f.bytes || hash.digest('hex') !== f.sha256) {
    await fsp.rm(part, { force: true });
    throw plain(`${f.name} did not download correctly (it failed its check). Try again.`);
  }
  await fsp.rename(part, dest);
}

/**
 * engineDir: the folder with sd-server, or a list of folders to look in (the first one that has it is used).
 * fetch: how model files are downloaded (the desktop app passes Electron's, which follows the system's proxy settings).
 */
export function createImageGen({ engineDir, bundledDir, modelsDir, workDir, log = console.log, fetch: fetchImpl = globalThis.fetch }) {
  const engineDirs = (Array.isArray(engineDir) ? engineDir : [engineDir]).filter(Boolean);
  let proc = null;            // the running engine: { child, port, key, modelId, ready, exited, lines }
  let starting = null;
  const jobs = new Map();     // engine job id -> { modelId, created, size }
  const downloads = {};       // model id -> { received, total, done, error, ctrl }
  let idleTimer = null;
  let gpuInfo = null;
  let cpuOnly = process.env.ENTERPRISE_IMAGE_CPU === '1';   // set after a graphics driver fails to start the engine

  const foundDir = () => engineDirs.find((d) => fs.existsSync(path.join(d, EXE))) || null;
  const exePath = () => { const d = foundDir(); return d ? path.join(d, EXE) : null; };
  const engineInfo = () => { try { return JSON.parse(fs.readFileSync(path.join(foundDir(), 'engine.json'), 'utf8')); } catch { return null; } };

  /**
   * The program to run. On macOS a program inside a downloaded app keeps the download's quarantine mark, which can
   * stop it from starting, and a folder copied without file permissions can't run either: then Enterprise runs its
   * own copy from its data folder (made once per engine build).
   */
  function runnableExe() {
    const exe = exePath(); if (!exe) return null;
    if (process.platform === 'win32') return { exe, dir: path.dirname(exe) };
    const inBundle = process.platform === 'darwin' && exe.includes('.app/Contents/');
    let executable = true; try { fs.accessSync(exe, fs.constants.X_OK); } catch { executable = false; }
    if (!executable && !inBundle) { try { fs.chmodSync(exe, 0o755); executable = true; } catch { /* read-only: copy below */ } }
    if (executable && !inBundle) return { exe, dir: path.dirname(exe) };
    const src = path.dirname(exe); const st = fs.statSync(exe);
    const dir = path.join(workDir, 'engine', `${st.size}-${Math.round(st.mtimeMs)}`);
    const copy = path.join(dir, EXE);
    if (!fs.existsSync(copy) || fs.statSync(copy).size !== st.size) {
      fs.rmSync(path.join(workDir, 'engine'), { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      // Read and write (not copyFile) so extended attributes such as the quarantine mark don't come along.
      for (const f of fs.readdirSync(src)) { const from = path.join(src, f); if (fs.statSync(from).isFile()) fs.writeFileSync(path.join(dir, f), fs.readFileSync(from)); }
      fs.chmodSync(copy, 0o755);
      if (process.platform === 'darwin') spawnSync('xattr', ['-d', 'com.apple.quarantine', copy], { stdio: 'ignore' });
    }
    return { exe: copy, dir };
  }

  /** Where a model's files are, or null when one is missing. Bundled files come first, then downloaded ones. */
  function filesOf(id) {
    const m = IMAGE_MODELS[id]; if (!m) return null;
    const out = [];
    for (const f of m.files) {
      const hit = [bundledDir, modelsDir].filter(Boolean).map((b) => path.join(b, id, f.name)).find((p) => { try { return fs.statSync(p).size === f.bytes; } catch { return false; } });
      if (!hit) return null;
      out.push({ ...f, path: hit });
    }
    return out;
  }
  const isBundled = (id) => { const m = IMAGE_MODELS[id]; return !!(bundledDir && m?.files.every((f) => { try { return fs.statSync(path.join(bundledDir, id, f.name)).size === f.bytes; } catch { return false; } })); };
  const readyModels = () => Object.keys(IMAGE_MODELS).filter((id) => filesOf(id));
  // Automatic uses the model that suits this computer when it is downloaded (on a computer without a graphics card
  // the lighter one is several times faster), otherwise the best one downloaded. "Use for pictures" overrides it.
  const defaultModel = () => { const ready = readyModels(); const s = suggested(); return ready.includes(s) ? s : pickImageModel(ready); };
  /**
   * Which model to suggest before any is downloaded: the best one with a graphics card and enough memory; the
   * lighter one when only the processor makes pictures (several times faster there) or memory is short.
   */
  const suggested = () => {
    const ram = os.totalmem() / 2 ** 30;
    if (devices) return devices.gpu && ram >= 10 ? 'flux2-klein-4b' : 'vega-rt';
    return ram >= 16 ? 'flux2-klein-4b' : 'vega-rt';
  };

  // The engine's own list of devices (graphics cards and the processor), read once with sd-server --list-devices.
  let devices = null, listing = null;
  function listDevices() {
    if (devices) return Promise.resolve(devices);
    if (listing) return listing;
    let run = null; try { run = runnableExe(); } catch { /* reported by status() */ }
    if (!run) return Promise.resolve(null);
    listing = new Promise((resolve) => {
      const env = { ...process.env };
      if (process.platform === 'linux') env.LD_LIBRARY_PATH = [run.dir, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
      let out = '', finished = false;
      const child = spawn(run.exe, ['--list-devices'], { cwd: run.dir, env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
      const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, 30000);
      child.stdout.on('data', (d) => { out += d; });
      const done = () => {
        if (finished) return; finished = true; clearTimeout(timer);
        devices = parseDeviceList(out);
        listing = null; resolve(devices);
      };
      child.on('exit', done); child.on('error', done);
    });
    return listing;
  }
  /** status(), after the device list is known (the first time this waits a few seconds for it). */
  async function statusFull() {
    await Promise.race([listDevices(), new Promise((r) => setTimeout(r, 10000))]);
    return status();
  }

  function status() {
    const exe = exePath();
    const models = Object.entries(IMAGE_MODELS).map(([id, m]) => {
      const ready = !!filesOf(id);
      const d = downloads[id];
      return {
        id, name: m.name, short: m.short, by: m.by, license: m.license, licenseUrl: m.licenseUrl, about: m.about, quality: m.quality,
        bytes: m.files.reduce((s, f) => s + f.bytes, 0), ready, bundled: ready && isBundled(id), edit: !!m.edit, inpaint: !!m.inpaint, ram: m.ram,
        sizes: m.sizes, defaults: m.defaults,
        download: d ? { received: d.received, total: d.total, done: d.done, error: d.error } : null,
      };
    });
    return {
      available: !!exe, reason: exe ? null : 'The image engine is not part of this copy of Enterprise. The installers include it; when running from source, build it with: node tools/build-image-engine.mjs',
      engine: exe ? { backend: engineInfo()?.backend || null, commit: engineInfo()?.commit || null, cpuOnly } : null,
      running: !!(proc && !proc.exited), model: proc && !proc.exited ? proc.modelId : null, gpu: gpuInfo,
      models, default: defaultModel(), suggested: suggested(), ramGB: Math.round(os.totalmem() / 2 ** 30), queued: jobs.size,
      devices: devices ? { gpu: devices.gpu, list: devices.list.map((d) => d.desc || d.name) } : null,
    };
  }

  function freePort() {
    return new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
  }

  const touch = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => { if (![...jobs.values()].some((j) => !j.done)) stop(); else touch(); }, IDLE_MS); idleTimer.unref?.(); };

  async function sd(p, opts = {}) {
    if (!proc || proc.exited) throw new Error('The image engine is not running.');
    const r = await fetch(`http://127.0.0.1:${proc.port}${p}`, { ...opts, headers: { 'content-type': 'application/json', 'x-api-key': proc.key, ...(opts.headers || {}) } });
    return r;
  }

  function lastLines(n = 6) { return (proc?.lines || []).slice(-n).join('\n'); }
  function engineError(text) {
    const t = String(text || '');
    if (/out of memory|failed to allocate|ErrorOutOfDeviceMemory|bad_alloc|cudaMalloc/i.test(t)) return 'The computer ran out of memory for this picture. Try a smaller size, close other programs, or use the built-in model.';
    return t.split('\n').filter(Boolean).slice(-2).join(' ').slice(0, 400) || 'The image engine stopped.';
  }

  async function start(modelId) {
    if (proc && !proc.exited && proc.modelId === modelId) return proc.ready;
    if (starting) { await starting.catch(() => { }); if (proc && !proc.exited && proc.modelId === modelId) return proc.ready; }
    starting = (async () => {
      try { await launch(modelId); } catch (e) {
        // A graphics driver that fails (old, broken or out of memory while starting): try once with the processor.
        const lines = proc?.lines?.join('\n') || '';
        if (cpuOnly || !/vulkan|metal|VK_ERROR|device lost/i.test(lines + e.message)) throw e;
        log('[image] the image engine did not start with the graphics card; trying the processor');
        cpuOnly = true; gpuInfo = null;
        // Keep using the processor only if that works; otherwise the problem was something else.
        try { await launch(modelId); } catch { cpuOnly = false; throw e; }
      }
    })();
    try { await starting; } finally { starting = null; }
    return proc.ready;
  }

  async function launch(modelId) {
    await stop();
    const run = runnableExe(); if (!run) throw new Error(status().reason);
    const exe = run.exe;
    const m = IMAGE_MODELS[modelId]; const files = filesOf(modelId);
    if (!m) throw new Error('Unknown image model: ' + modelId);
    if (!files) throw new Error(`${m.name} is not on this computer yet. Download it in Settings → AI models & keys → Enterprise Image AI.`);
    await fsp.mkdir(path.join(workDir, 'output'), { recursive: true }); await fsp.mkdir(path.join(workDir, 'dgl'), { recursive: true });
    const port = await freePort(); const key = crypto.randomBytes(24).toString('hex');
    const keyFile = path.join(workDir, 'engine.key'); await fsp.writeFile(keyFile, key + '\n', { mode: 0o600 });
    const args = ['--listen-ip', '127.0.0.1', '--listen-port', String(port), '--api-key-file', keyFile,
      '--output-dir', path.join(workDir, 'output'), '--dgl-dir', path.join(workDir, 'dgl'), '--no-media-view', '--completed-ttl-seconds', '600',
      // Enterprise stops the engine after IDLE_MS. Should Enterprise itself be killed before it can, the engine
      // still gives back the model's memory a minute later.
      '--weight-residency-ttl', String(Math.round(IDLE_MS / 1000) + 60)];
    for (const f of files) { const a = ROLE_ARG[f.role]; if (a) args.push(a, f.path); else if (f.role === 'lora') args.push('--lora-model-dir', path.dirname(f.path)); }
    args.push(...(m.serverArgs || []));
    if (cpuOnly) args.push('--backend', 'cpu');
    const env = { ...process.env };
    if (process.platform === 'linux') env.LD_LIBRARY_PATH = [run.dir, env.LD_LIBRARY_PATH].filter(Boolean).join(':');
    log('[image] starting the image engine with', m.name);
    const child = spawn(exe, args, { cwd: workDir, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    // The engine never outlives Enterprise: quitting (even without stop()) ends it too.
    const endWithUs = () => { try { child.kill(); } catch { /* already gone */ } };
    process.once('exit', endWithUs);
    child.once('exit', () => process.removeListener('exit', endWithUs));
    const p = proc = { child, port, key, modelId, exited: false, lines: [] };
    const onData = (d) => {
      for (const line of String(d).split(/\r?\n/)) {
        if (!line.trim()) continue;
        p.lines.push(line); if (p.lines.length > 200) p.lines.shift();
        // The engine names the GPU (or the CPU) it uses while starting.
        const g = line.match(/(?:ggml_vulkan|Vulkan)[^:]*:\s*\d+\s*=\s*([^|(]+)/i) || line.match(/ggml_metal[^:]*: (?:found device|GPU name):\s*(.+)/i) || line.match(/using (Metal|Vulkan|CUDA|CPU) backend/i);
        if (g && !gpuInfo) gpuInfo = g[1].trim();
      }
    };
    child.stdout.on('data', onData); child.stderr.on('data', onData);
    p.ready = new Promise((resolve, reject) => {
      child.on('error', (e) => { p.exited = true; reject(new Error('Could not start the image engine: ' + e.message)); });
      child.on('exit', (code) => { p.exited = true; for (const j of jobs.values()) if (!j.done) { j.done = true; j.error = engineError(lastLines()); } reject(new Error(engineError(lastLines()) + (code ? ` (engine exit ${code})` : ''))); log('[image] engine stopped', code ?? ''); });
      const t0 = Date.now();
      const poll = async () => {
        if (p.exited) return;
        try { const r = await fetch(`http://127.0.0.1:${port}/sdcpp/v1/capabilities`, { headers: { 'x-api-key': key } }); if (r.ok) { resolve(); return; } } catch { /* not listening yet */ }
        if (Date.now() - t0 > 180000) { reject(new Error('The image engine took too long to start.')); return stop(); }
        setTimeout(poll, 400);
      };
      poll();
    });
    p.ready.catch(() => { });
    await p.ready;
    if (cpuOnly && !gpuInfo) gpuInfo = 'Processor';
    log('[image] engine ready on port', port);
  }

  async function stop() {
    clearTimeout(idleTimer);
    const p = proc; proc = null;
    if (!p || p.exited) return;
    p.child.kill();
    await new Promise((r) => { const t = setTimeout(() => { try { p.child.kill('SIGKILL'); } catch { } r(); }, 4000); p.child.once('exit', () => { clearTimeout(t); r(); }); });
  }

  const b64 = (s) => (s ? String(s).replace(/^data:[^,]*,/, '') : null);
  const snap = (v, step = 16, lo = 256, hi = 2048) => Math.max(lo, Math.min(hi, Math.round((+v || 1024) / step) * step));

  /** Start making a picture. Returns {id}; ask job(id) for progress, previews and the result. */
  async function generate(req = {}) {
    const modelId = req.model && req.model !== 'auto' ? req.model : defaultModel();
    if (!modelId) throw new Error('No image model is on this computer. Download one in Settings → AI models & keys → Enterprise Image AI.');
    const m = IMAGE_MODELS[modelId]; if (!m) throw new Error('Unknown image model: ' + req.model);
    const prompt = String(req.prompt || '').trim(); if (!prompt) throw new Error('Describe the picture first.');
    await start(modelId); touch();
    const d = m.defaults || {};
    const max = m.maxSide || 1536;
    let width = snap(req.width || d.width, 16, 256, max), height = snap(req.height || d.height, 16, 256, max);
    // Quality: Fast, Balanced (the model's own number of steps) or Best.
    const scale = Math.max(0.3, Math.min(3, +req.quality || 1));
    // Very large pictures are made at the model's size, keeping their shape (Photo scales the result up to fit).
    // Without a graphics card, Fast and Balanced make smaller pictures so each one takes minutes, not half an hour.
    let area = m.maxPixels || 1024 * 1024 * 1.5;
    const processorOnly = cpuOnly || (devices && !devices.gpu);
    if (processorOnly && !req.fullSize) area = Math.min(area, (scale >= 1.5 ? 1 : scale >= 1 ? 0.6 : 0.4) * 1024 * 1024);
    if (width * height > area) { const k = Math.sqrt(area / (width * height)); width = snap(width * k, 16, 256, max); height = snap(height * k, 16, 256, max); }
    const steps = Math.max(m.minSteps || 1, Math.min(m.maxSteps || 60, Math.round(+req.steps || (d.steps || 20) * scale)));
    const body = {
      prompt: (m.promptPrefix || '') + prompt + (m.promptSuffix || ''),
      negative_prompt: m.noNegative ? '' : [d.negative, req.negative].filter(Boolean).join(', '),
      width, height,
      seed: Number.isFinite(+req.seed) && +req.seed >= 0 ? Math.floor(+req.seed) : Math.floor(Math.random() * 2 ** 31),
      batch_count: Math.max(1, Math.min(4, Math.floor(+req.count || 1))),
      preview: 'proj', preview_interval: 1,
      // The sampler and schedule are sent only when the model needs particular ones; otherwise the engine picks
      // the right ones for the model (flow models such as FLUX need their own schedule).
      sample_params: { sample_steps: steps, ...(d.sampler ? { sample_method: d.sampler } : {}), ...(d.scheduler ? { scheduler: d.scheduler } : {}), guidance: { txt_cfg: +req.cfg || d.cfg || 5 } },
      output_format: 'png',
    };
    if (d.loras?.length) body.lora = d.loras.map((l) => ({ path: l.name, multiplier: l.strength ?? 1 }));
    if (req.image && m.edit && req.mode === 'edit') {
      // Edit models take the picture as a reference and redraw it as asked; Enterprise then keeps the parts outside the mask.
      body.ref_images = [b64(req.image), ...(req.refs || []).map(b64)];
    } else if (req.image) {
      body.init_image = b64(req.image);
      body.strength = Math.max(0.05, Math.min(1, +req.strength || (req.mask ? 0.9 : 0.6)));
      if (req.mask) body.mask_image = b64(req.mask);   // white = change, black = keep
    }
    if (width * height > 1024 * 1024 * 1.6) body.vae_tiling_params = { enabled: true };
    if (d.distilledGuidance) body.sample_params.guidance.distilled_guidance = d.distilledGuidance;
    const r = await sd('/sdcpp/v1/img_gen', { method: 'POST', body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || j?.error || `The image engine refused the request (${r.status}).`);
    jobs.set(j.id, { modelId, created: Date.now(), done: false, seed: body.seed, width, height });
    return { id: j.id, model: modelId, seed: body.seed, width, height };
  }

  async function job(id, { since = 0 } = {}) {
    const meta = jobs.get(id);
    if (!meta) return { status: 'failed', error: 'That picture is no longer being made.' };
    if (meta.done && meta.error) return { status: 'failed', error: meta.error };
    touch();
    let j;
    try { const r = await sd('/sdcpp/v1/jobs/' + encodeURIComponent(id)); j = await r.json(); if (!r.ok) throw new Error(j?.error?.message || 'gone'); }
    catch (e) { meta.done = true; meta.error = proc?.exited || !proc ? engineError(lastLines()) : e.message; return { status: 'failed', error: meta.error }; }
    const pr = j.progress || {};
    const out = { status: j.status, stage: pr.stage || j.status, detail: pr.detail || '', pass: pr.pass || 0, step: pr.unit === 'steps' ? pr.completed : null, steps: pr.unit === 'steps' ? pr.total : null, elapsed: pr.elapsed_ms || 0, queue: j.queue_position || 0, seed: meta.seed, model: meta.modelId };
    if (j.preview?.b64_json && (j.preview.step || 0) * 100 + (j.preview.pass || 0) > since) { out.preview = j.preview.b64_json; out.previewKey = (j.preview.step || 0) * 100 + (j.preview.pass || 0); }
    if (j.status === 'completed') { out.images = (j.result?.images || []).map((x) => x.b64_json); meta.done = true; jobs.delete(id); }
    if (j.status === 'failed' || j.status === 'cancelled') { out.error = j.status === 'cancelled' ? 'Cancelled' : engineError(j.error?.message || lastLines()); meta.done = true; jobs.delete(id); }
    return out;
  }

  async function cancel(id) {
    const meta = jobs.get(id); if (!meta) return { ok: true };
    try { await sd('/sdcpp/v1/jobs/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }); } catch { }
    return { ok: true };
  }

  /* ---------- Downloads of the models that do not come with the installers ---------- */
  async function download({ id }) {
    const m = IMAGE_MODELS[id]; if (!m) throw new Error('Unknown image model');
    if (downloads[id] && !downloads[id].done && !downloads[id].error) return { ok: true, already: true };
    const d = downloads[id] = { received: 0, total: m.files.reduce((s, f) => s + f.bytes, 0), done: false, error: null, ctrl: new AbortController() };
    (async () => {
      try {
        const dir = path.join(modelsDir, id); await fsp.mkdir(dir, { recursive: true });
        const left = m.files.reduce((sum, f) => {
          const dest = path.join(dir, f.name);
          return sizeOf(dest) === f.bytes ? sum : sum + f.bytes - Math.min(sizeOf(dest + '.part'), f.bytes);
        }, 0);
        const free = freeBytes(dir), spare = 256 * 1024 * 1024;
        if (free !== null && free < left + spare) {
          const gb = (b) => (b / 1e9).toFixed(1) + ' GB';
          throw new Error(`There isn't enough free space on this drive: ${m.name} needs ${gb(left + spare)} and ${gb(free)} is free. Free up some space and try again.`);
        }
        let base = 0;
        for (const f of m.files) {
          const dest = path.join(dir, f.name);
          if (sizeOf(dest) === f.bytes) { base += f.bytes; d.received = base; continue; }
          await fetchPinnedFile(f, dest, { onBytes: (n) => { d.received = base + n; }, signal: d.ctrl.signal, fetch: fetchImpl });
          base += f.bytes;
        }
        d.done = true; d.received = d.total; log('[image] downloaded', m.name);
      } catch (e) { d.error = d.ctrl.signal.aborted ? 'Cancelled' : e.message; log('[image] download failed', id, e.message); }
    })();
    return { ok: true };
  }

  async function cancelDownload(id) { downloads[id]?.ctrl.abort(); return { ok: true }; }

  async function remove(id) {
    const m = IMAGE_MODELS[id]; if (!m) return { ok: true };
    if (proc?.modelId === id) await stop();
    await fsp.rm(path.join(modelsDir, id), { recursive: true, force: true });
    delete downloads[id];
    return { ok: true };
  }

  async function dispose() { for (const d of Object.values(downloads)) d.ctrl?.abort(); await stop(); }

  return { status, statusFull, listDevices, generate, job, cancel, download, cancelDownload, remove, stop, dispose, _files: filesOf };
}
