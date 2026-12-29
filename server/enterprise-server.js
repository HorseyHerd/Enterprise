#!/usr/bin/env node
// Enterprise local service. Started automatically by the desktop app; can also run on its own:
//   node server/enterprise-server.js                 → serve the suite at http://127.0.0.1:7700 (development)
//   node server/enterprise-server.js --relay --port 7700 → public multiplayer relay only (for internet play)
// Security: binds to 127.0.0.1, every API call needs a random per-launch token, and the Host header is checked
// (blocks DNS-rebinding). The relay-only mode exposes nothing but multiplayer rooms.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { LANGS, runCommand } from '../src/core/runners.js';
import { createBuilder } from './builder.js';
import { createClassroom } from './classroom.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.map': 'application/json', '.webmanifest': 'application/manifest+json' };
const mime = (p) => MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';

/* ============================== WebSocket (RFC 6455) ============================== */
function wsAccept(req, socket) {
  const key = req.headers['sec-websocket-key']; if (!key) { socket.destroy(); return null; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.setNoDelay(true);
  const ws = { socket, onmessage: null, onclose: null, open: true };
  let buf = Buffer.alloc(0), frag = [];
  ws.send = (text) => {
    if (!ws.open) return; const data = Buffer.from(text); const len = data.length;
    const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
    socket.write(Buffer.concat([head, data]));
  };
  ws.close = () => { if (!ws.open) return; ws.open = false; try { socket.write(Buffer.from([0x88, 0])); socket.end(); } catch { } ws.onclose?.(); };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80; let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 8 * 1024 * 1024) { ws.close(); return; }
      const maskOff = off; if (masked) off += 4;
      if (buf.length < off + len) return;
      let payload = buf.subarray(off, off + len);
      if (masked) { const m = buf.subarray(maskOff, maskOff + 4); payload = Buffer.from(payload); for (let i = 0; i < payload.length; i++) payload[i] ^= m[i & 3]; }
      buf = buf.subarray(off + len);
      if (op === 0x8) { ws.close(); return; }
      if (op === 0x9) { socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload])); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) { frag.push(payload); if (fin) { const msg = Buffer.concat(frag).toString('utf8'); frag = []; ws.onmessage?.(msg); } }
    }
  });
  socket.on('close', () => { if (ws.open) { ws.open = false; ws.onclose?.(); } });
  socket.on('error', () => { });
  return ws;
}

/* ============================== Multiplayer relay ============================== */
const rooms = new Map(); // room -> Map(id -> {ws, name, joined})
function relayJoin(ws, url) {
  const room = (url.searchParams.get('room') || 'lobby').slice(0, 64);
  const id = (url.searchParams.get('id') || crypto.randomUUID()).slice(0, 64);
  const name = (url.searchParams.get('name') || 'Player').slice(0, 40);
  if (!rooms.has(room)) rooms.set(room, new Map());
  const members = rooms.get(room);
  if (members.size >= 64) { ws.send(JSON.stringify({ t: 'error', error: 'Room is full' })); ws.close(); return; }
  members.set(id, { ws, name, joined: Date.now() });
  const peers = () => JSON.stringify({ t: 'peers', peers: [...members].map(([pid, m]) => ({ id: pid, name: m.name })) });
  const broadcastPeers = () => { const p = peers(); for (const m of members.values()) m.ws.send(p); };
  broadcastPeers();
  let budget = 120, last = Date.now(); // simple rate limit: ~120 msgs/sec burst
  ws.onmessage = (text) => {
    const now = Date.now(); budget = Math.min(240, budget + ((now - last) / 1000) * 120); last = now;
    if (budget < 1) return; budget--;
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.t !== 'msg') return;
    const out = JSON.stringify({ t: 'msg', from: id, data: m.data, to: m.to });
    for (const [pid, other] of members) if (pid !== id && (!m.to || m.to === pid)) other.ws.send(out);
  };
  ws.onclose = () => { members.delete(id); if (!members.size) rooms.delete(room); else broadcastPeers(); };
}

/* ============================== Helpers ============================== */
function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !(body instanceof Buffer);
  res.writeHead(status, { 'content-type': isObj ? 'application/json' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}
async function readBody(req, limit = 200 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw new Error('Request too large'); chunks.push(c); }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}
function safeJoin(base, rel) {
  const p = path.resolve(base, '.' + path.sep + String(rel).replace(/^[\\/]+/, ''));
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Path escapes the project folder');
  return p;
}
async function writeFiles(dir, files) {
  for (const [rel, content] of Object.entries(files || {})) {
    const full = safeJoin(dir, rel); await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, typeof content === 'string' && content.startsWith('data:') && content.includes(';base64,') ? Buffer.from(content.split(',')[1], 'base64') : content);
  }
}
const WORK = path.join(os.tmpdir(), 'enterprise-work');

/* ============================== Tools detection ============================== */
let toolsCache = null;
function which(cmd) {
  return new Promise((resolve) => {
    const finder = process.platform === 'win32' ? 'where' : 'which';
    execFile(finder, [cmd], { timeout: 3000 }, (err, stdout) => resolve(!err && stdout.trim() ? stdout.trim().split(/\r?\n/)[0] : null));
  });
}
async function detectTools() {
  if (toolsCache) return toolsCache;
  const result = {};
  await Promise.all(Object.entries(LANGS).map(async ([id, L]) => {
    let p = await which(L.tool); let via = null;
    if (!p && L.tool === 'python3') p = await which('python');
    if (!p && (id === 'c' || id === 'cpp')) { p = (await which(id === 'c' ? 'clang' : 'clang++')) || (await which('zig')); if (p) via = /zig(\.exe)?$/i.test(p) ? 'zig' : 'clang'; }
    result[id] = { name: L.name, tool: L.tool, available: !!p, path: p, via };
  }));
  return (toolsCache = result);
}

/* ============================== Code runner ============================== */
async function runCode({ lang, files, entry, stdin = '', timeout = 60000 }) {
  const L = LANGS[lang]; if (!L) throw new Error('Unsupported language: ' + lang);
  const dir = path.join(WORK, 'run-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'));
  await fsp.mkdir(dir, { recursive: true });
  await writeFiles(dir, { ...(L.extraFiles?.(entry) || {}), ...files });
  let cmd = runCommand(lang, entry, process.platform);
  const via = (lang === 'c' || lang === 'cpp') ? (await detectTools())[lang]?.via : null;
  if (via) cmd = cmd.replace(/^g\+\+ /, via === 'zig' ? 'zig c++ ' : 'clang++ ').replace(/^gcc /, via === 'zig' ? 'zig cc ' : 'clang ');
  const t0 = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, { cwd: dir, shell: true, env: { ...process.env, PYTHONUNBUFFERED: '1', FORCE_COLOR: '0' } });
    let stdout = '', stderr = '', killed = false; const cap = 2 * 1024 * 1024;
    child.stdout.on('data', (d) => { if (stdout.length < cap) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < cap) stderr += d; });
    if (stdin) child.stdin.write(stdin); child.stdin.end();
    const timer = setTimeout(() => { killed = true; killTree(child); }, Math.min(timeout, 300000));
    child.on('close', (code) => { clearTimeout(timer); resolve({ stdout, stderr: stderr + (killed ? `\n[Stopped after ${Math.round(timeout / 1000)}s]` : ''), code, ms: Date.now() - t0, timedOut: killed, cwd: dir }); fsp.rm(dir, { recursive: true, force: true }).catch(() => { }); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ stdout, stderr: String(e.message), code: -1, ms: Date.now() - t0 }); });
  });
}
function killTree(child) {
  try { if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']); else process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { } }
}

/* ============================== Terminal commands & folders ============================== */
async function execCommand({ cmd, cwd, timeout = 120000 }) {
  const dir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  return new Promise((resolve) => {
    const child = spawn(cmd, { cwd: dir, shell: true, env: { ...process.env, FORCE_COLOR: '0' } });
    let out = ''; const cap = 1024 * 1024; const add = (d) => { if (out.length < cap) out += d; };
    child.stdout.on('data', add); child.stderr.on('data', add);
    const t = setTimeout(() => { killTree(child); out += '\n[Stopped: took longer than ' + Math.round(timeout / 1000) + 's. Use Enterprise Server for long-running commands.]'; }, timeout);
    child.on('close', (code) => { clearTimeout(t); resolve({ output: out, code, cwd: dir }); });
    child.on('error', (e) => { clearTimeout(t); resolve({ output: String(e.message), code: -1, cwd: dir }); });
  });
}
const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', 'target', 'dist', 'build', '.next', '.cache', '.idea', '.vscode']);
async function readTree(dir) {
  if (!dir || !fs.existsSync(dir)) throw new Error('Folder not found');
  const files = {}; let count = 0; let bytes = 0;
  async function walk(d, rel) {
    for (const ent of await fsp.readdir(d, { withFileTypes: true })) {
      if (count > 2000 || bytes > 40 * 1024 * 1024) return;
      if (ent.name.startsWith('.') && ent.name !== '.gitignore' && ent.name !== '.env.example') continue;
      const full = path.join(d, ent.name); const r = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) await walk(full, r); continue; }
      const st = await fsp.stat(full); if (st.size > 2 * 1024 * 1024) { files[r] = null; continue; }
      const buf = await fsp.readFile(full); if (buf.includes(0)) { files[r] = null; continue; }
      files[r] = buf.toString('utf8'); count++; bytes += st.size;
    }
  }
  await walk(dir, '');
  return { dir, files };
}

/* ============================== Process manager (servers) ============================== */
const procs = new Map();
async function procStart({ name, cmd, files, env = {}, cwd }) {
  const id = 'proc_' + crypto.randomBytes(4).toString('hex');
  const dir = cwd && fs.existsSync(cwd) ? cwd : path.join(WORK, 'srv-' + id); await fsp.mkdir(dir, { recursive: true });
  if (!cwd) await writeFiles(dir, files);
  const child = spawn(cmd, { cwd: dir, shell: true, detached: process.platform !== 'win32', env: { ...process.env, ...env, PYTHONUNBUFFERED: '1' } });
  const p = { id, name: name || cmd, cmd, dir, child, running: true, code: null, started: Date.now(), lines: [], seq: 0 };
  const push = (stream) => (d) => { for (const line of String(d).split(/\r?\n/)) { if (!line) continue; p.lines.push({ n: ++p.seq, s: stream, t: line.slice(0, 4000) }); if (p.lines.length > 5000) p.lines.shift(); const port = line.match(/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::\]|port)[^\d]{0,3}(\d{2,5})/i); if (port && !p.port) p.port = +port[1]; } };
  child.stdout.on('data', push('out')); child.stderr.on('data', push('err'));
  child.on('close', (code) => { p.running = false; p.code = code; p.lines.push({ n: ++p.seq, s: 'sys', t: `Process exited with code ${code}` }); });
  child.on('error', (e) => { p.running = false; p.lines.push({ n: ++p.seq, s: 'err', t: e.message }); });
  procs.set(id, p);
  return { id };
}
const procInfo = (p) => ({ id: p.id, name: p.name, cmd: p.cmd, running: p.running, code: p.code, started: p.started, port: p.port || null });

/* ============================== Static hosting of projects ============================== */
const hosts = new Map();
function hostStart({ name, files, port = 0, lan = false }) {
  return new Promise((resolve, reject) => {
    const id = 'host_' + crypto.randomBytes(4).toString('hex');
    const map = new Map(Object.entries(files || {}).map(([k, v]) => ['/' + k.replace(/^\/+/, ''), v]));
    const srv = http.createServer((req, res) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
      let body = map.get(p); if (body == null && !path.extname(p)) body = map.get(p + '/index.html') ?? map.get('/index.html');
      if (body == null) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found'); return; }
      const buf = typeof body === 'string' && body.startsWith('data:') && body.includes(';base64,') ? Buffer.from(body.split(',')[1], 'base64') : Buffer.from(body);
      res.writeHead(200, { 'content-type': mime(p), 'cache-control': 'no-store' }); res.end(buf);
    });
    srv.on('error', reject);
    srv.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
      const actual = srv.address().port;
      hosts.set(id, { id, name, srv, port: actual, lan, started: Date.now(), files: map.size });
      resolve({ id, port: actual, url: `http://127.0.0.1:${actual}/`, lanUrls: lan ? lanAddresses().map((a) => `http://${a}:${actual}/`) : [] });
    });
  });
}

/* ============================== LAN multiplayer relay ============================== */
let lanRelay = null;
function startLanRelay(port = 7777) {
  return new Promise((resolve, reject) => {
    if (lanRelay) return resolve(lanRelayInfo());
    const srv = http.createServer((req, res) => send(res, 200, 'Enterprise multiplayer relay'));
    srv.on('upgrade', (req, socket) => { const url = new URL(req.url, 'http://x'); if (url.pathname !== '/ws') return socket.destroy(); const ws = wsAccept(req, socket); if (ws) relayJoin(ws, url); });
    srv.on('error', reject);
    srv.listen(port, '0.0.0.0', () => { lanRelay = { srv, port: srv.address().port }; resolve(lanRelayInfo()); });
  });
}
const lanRelayInfo = () => lanRelay ? { running: true, port: lanRelay.port, urls: lanAddresses().map((a) => `ws://${a}:${lanRelay.port}/ws`) } : { running: false };

/* ============================== Main server ============================== */
export async function startServer({ port = 0, token = crypto.randomBytes(24).toString('hex'), injectToken = false, relayOnly = false, host = '127.0.0.1', modelsDir, toolchainsDir, buildsDir, imageEngineDir, imageModelsDir, imageDataDir, fetch: fetchImpl, log = console.log } = {}) {
  const builder = relayOnly ? null : createBuilder({ toolchainsDir, buildsDir, log, onChange: () => { toolsCache = null; } });
  let llm = null;
  const getLLM = async () => { if (!llm) { const mod = await import('./llm.js'); llm = mod.createLLM({ modelsDir: modelsDir || path.join(os.homedir(), '.enterprise', 'models'), log }); } return llm; };
  // Enterprise Image AI. The installers put the engine and the built-in model in the app's resources (the desktop
  // app passes those folders); from source they are in engines/ (node tools/build-image-engine.mjs, fetch-models --image).
  let imagegen = null;
  const getImage = async () => {
    if (!imagegen) {
      const mod = await import('./imagegen.js');
      const osName = { win32: 'win', darwin: 'mac' }[process.platform] || process.platform;
      const md = modelsDir || path.join(os.homedir(), '.enterprise', 'models');
      const sd = (id) => path.join(ROOT, 'engines', 'sd', id);
      imagegen = mod.createImageGen({
        // The installed app's own engine, else one built from source (tools/build-image-engine.mjs). macOS has one
        // program for both kinds of Mac; Windows on Arm runs the x64 engine through Windows' x64 emulation.
        engineDir: [imageEngineDir, process.env.ENTERPRISE_IMAGE_ENGINE, sd(`${osName}-${process.arch}`), sd(`${osName}-universal`), osName === 'win' ? sd('win-x64') : null],
        bundledDir: imageModelsDir || path.join(ROOT, 'engines', 'image-models'),
        modelsDir: path.join(imageDataDir || md, 'image'), workDir: path.join(imageDataDir || md, 'image-work'), log, fetch: fetchImpl,
      });
    }
    return imagegen;
  };
  const previews = new Map();
  const classroom = relayOnly ? null : createClassroom({ log });
  let actualPort = port;

  const authed = (req, url) => {
    const t = req.headers['x-enterprise-token'] || url.searchParams.get('token');
    return t && t.length === token.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(token));
  };
  const hostOk = (req) => { const hh = (req.headers.host || '').toLowerCase(); return hh === `127.0.0.1:${actualPort}` || hh === `localhost:${actualPort}`; };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (relayOnly) return send(res, 200, 'Enterprise multiplayer relay. Connect with WebSocket at /ws');
      if (!hostOk(req)) return send(res, 403, 'Forbidden host');
      const isLocalhostOrigin = (req.headers.host || '').startsWith('localhost:');

      // Isolated previews for Code projects (different origin than the app: localhost vs 127.0.0.1).
      if (url.pathname.startsWith('/preview/')) {
        const [, , id, ...rest] = url.pathname.split('/');
        const files = previews.get(id); if (!files) return send(res, 404, 'Preview expired. Run the project again.');
        let p = decodeURIComponent('/' + rest.join('/')); if (p.endsWith('/')) p += 'index.html';
        let body = files.get(p) ?? (!path.extname(p) ? files.get('/index.html') : undefined);
        if (body == null) return send(res, 404, 'Not found: ' + p);
        const buf = typeof body === 'string' && body.startsWith('data:') && body.includes(';base64,') ? Buffer.from(body.split(',')[1], 'base64') : Buffer.from(body);
        res.writeHead(200, { 'content-type': mime(p), 'cache-control': 'no-store' }); return res.end(buf);
      }
      if (isLocalhostOrigin) return send(res, 403, 'Use 127.0.0.1');

      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/v1/')) {
        if (!authed(req, url)) return send(res, 401, { error: 'Missing or invalid token' });
        const body = req.method === 'POST' && !url.pathname.startsWith('/api/proxy') && !url.pathname.startsWith('/v1/') ? await readBody(req) : null;
        switch (url.pathname) {
          case '/api/info': return send(res, 200, { version: VERSION, os: process.platform, arch: process.arch, cpus: os.cpus().length, memory: os.totalmem(), port: actualPort, lan: lanAddresses(), node: process.version });
          case '/api/tools': return send(res, 200, await detectTools());
          case '/api/probe': {
            const out = {};
            await Promise.all((body.targets || []).slice(0, 8).map(async (t) => {
              if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(t.url)) { out[t.id] = null; return; }
              try { const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 1200); const r = await fetch(t.url, { signal: ctrl.signal }); clearTimeout(tm); out[t.id] = r.ok ? await r.json() : null; } catch { out[t.id] = null; }
            }));
            return send(res, 200, out);
          }
          case '/api/run': return send(res, 200, await runCode(body));
          case '/api/exec': return send(res, 200, await execCommand(body));
          case '/api/build/compilers': return send(res, 200, await builder.compilers(body || {}));
          case '/api/build/plan': return send(res, 200, await builder.plan(body || {}));
          case '/api/build/start': return send(res, 200, await builder.start(body || {}));
          case '/api/build/poll': return send(res, 200, builder.poll(body || {}));
          case '/api/build/stop': return send(res, 200, builder.stop(body || {}));
          case '/api/build/clean': return send(res, 200, await builder.clean(body || {}));
          case '/api/build/install': return send(res, 200, await builder.install(body || {}));
          case '/api/build/uninstall': return send(res, 200, await builder.uninstall(body || {}));
          case '/api/build/export': return send(res, 200, await builder.exportArtifact(body || {}));
          case '/api/build/terminal': return send(res, 200, await builder.runInTerminal(body || {}));
          case '/api/fs/readdir': return send(res, 200, await readTree(body.dir));
          case '/api/fs/readfile': { const st = await fsp.stat(body.path); if (st.size > 5 * 1024 * 1024) return send(res, 413, { error: 'File is larger than 5 MB' }); const buf = await fsp.readFile(body.path); const bin = buf.includes(0); return send(res, 200, { content: bin ? 'data:application/octet-stream;base64,' + buf.toString('base64') : buf.toString('utf8'), binary: bin }); }
          case '/api/fs/writefile': { await fsp.mkdir(path.dirname(body.path), { recursive: true }); await fsp.writeFile(body.path, body.content.startsWith?.('data:') && body.content.includes(';base64,') ? Buffer.from(body.content.split(',')[1], 'base64') : body.content); return send(res, 200, { ok: true }); }
          case '/api/fs/delete': { await fsp.rm(body.path, { recursive: true, force: true }); return send(res, 200, { ok: true }); }
          case '/api/preview': { const id = crypto.randomBytes(6).toString('hex'); previews.set(id, new Map(Object.entries(body.files || {}).map(([k, v]) => ['/' + k.replace(/^\/+/, ''), v]))); if (previews.size > 30) previews.delete(previews.keys().next().value); return send(res, 200, { id, url: `http://localhost:${actualPort}/preview/${id}/${body.entry || ''}` }); }
          case '/api/proc/start': return send(res, 200, await procStart(body));
          case '/api/proc/list': return send(res, 200, [...procs.values()].map(procInfo));
          case '/api/proc/logs': { const p = procs.get(url.searchParams.get('id')); if (!p) return send(res, 404, { error: 'No such process' }); const since = +url.searchParams.get('since') || 0; return send(res, 200, { ...procInfo(p), lines: p.lines.filter((l) => l.n > since) }); }
          case '/api/proc/stop': { const p = procs.get(body.id); if (p?.running) killTree(p.child); return send(res, 200, { ok: true }); }
          case '/api/proc/remove': { const p = procs.get(body.id); if (p) { if (p.running) killTree(p.child); procs.delete(body.id); if (p.dir.startsWith(WORK)) fsp.rm(p.dir, { recursive: true, force: true }).catch(() => { }); } return send(res, 200, { ok: true }); }
          case '/api/proc/input': { const p = procs.get(body.id); p?.child.stdin.write(body.text); return send(res, 200, { ok: !!p }); }
          case '/api/host/start': return send(res, 200, await hostStart(body));
          case '/api/host/stop': { const hst = hosts.get(body.id); if (hst) { hst.srv.close(); hosts.delete(body.id); } return send(res, 200, { ok: true }); }
          case '/api/host/list': return send(res, 200, [...hosts.values()].map((x) => ({ id: x.id, name: x.name, port: x.port, lan: x.lan, started: x.started, files: x.files, url: `http://127.0.0.1:${x.port}/`, lanUrls: x.lan ? lanAddresses().map((a) => `http://${a}:${x.port}/`) : [] })));
          case '/api/relay/start': return send(res, 200, await startLanRelay(body.port || 7777));
          case '/api/relay/stop': { if (lanRelay) { lanRelay.srv.close(); lanRelay = null; } return send(res, 200, { ok: true }); }
          case '/api/class/start': return send(res, 200, await classroom.start(body || {}));
          case '/api/class/poll': return send(res, 200, classroom.poll(body || {}));
          case '/api/class/control': return send(res, 200, classroom.control(body || {}));
          case '/api/class/stop': return send(res, 200, classroom.stop(body || {}));
          case '/api/relay/status': return send(res, 200, { ...lanRelayInfo(), rooms: [...rooms].map(([name, m]) => ({ name, players: m.size })) });
          case '/api/proxy': {
            const b = await readBody(req);
            if (!/^https?:\/\//.test(b.url)) return send(res, 400, { error: 'Bad URL' });
            const headers = { ...(b.headers || {}) }; delete headers.host; delete headers['x-enterprise-token'];
            const up = await fetch(b.url, { method: b.method || 'GET', headers, body: ['GET', 'HEAD'].includes((b.method || 'GET').toUpperCase()) ? undefined : b.body });
            const outHeaders = {}; up.headers.forEach((v, k) => { if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)) outHeaders[k] = v; });
            res.writeHead(up.status, outHeaders);
            if (up.body) for await (const chunk of up.body) res.write(chunk);
            return res.end();
          }
          case '/api/llm/status': return send(res, 200, await (await getLLM()).status());
          case '/api/llm/download': return send(res, 200, await (await getLLM()).download(body));
          case '/api/llm/cancel': return send(res, 200, await (await getLLM()).cancel(body.id));
          case '/api/llm/delete': return send(res, 200, await (await getLLM()).remove(body.id));
          case '/api/llm/import': return send(res, 200, await (await getLLM()).importFile(body.path));
          case '/api/llm/unload': return send(res, 200, await (await getLLM()).unload());
          case '/api/image/status': return send(res, 200, await (await getImage()).statusFull());
          case '/api/image/generate': return send(res, 200, await (await getImage()).generate(body || {}));
          case '/api/image/job': return send(res, 200, await (await getImage()).job(body?.id, body || {}));
          case '/api/image/cancel': return send(res, 200, await (await getImage()).cancel(body?.id));
          case '/api/image/download': return send(res, 200, await (await getImage()).download(body || {}));
          case '/api/image/download-cancel': return send(res, 200, await (await getImage()).cancelDownload(body?.id));
          case '/api/image/delete': return send(res, 200, await (await getImage()).remove(body?.id));
          case '/api/image/stop': return send(res, 200, (await (await getImage()).stop(), { ok: true }));
          case '/v1/models': return send(res, 200, await (await getLLM()).openaiModels());
          case '/v1/chat/completions': return (await getLLM()).chatCompletions(await readBody(req), res);
        }
        return send(res, 404, { error: 'Unknown endpoint' });
      }

      // Static files of the suite.
      let p = decodeURIComponent(url.pathname); if (p === '/') p = '/index.html';
      const file = safeJoin(ROOT, p);
      { const rel = path.relative(ROOT, file).split(path.sep).join('/'); if (!(rel === 'index.html' || rel === 'manifest.webmanifest' || /^(src|vendor|assets)\//.test(rel))) return send(res, 404, 'Not found'); }
      let data = await fsp.readFile(file);
      if (p === '/index.html' && injectToken) data = Buffer.from(String(data).replace('<head>', `<head><script>window.__ENTERPRISE_SERVER__=${JSON.stringify({ token, version: VERSION })}</script>`));
      res.writeHead(200, { 'content-type': mime(file), 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
      res.end(data);
    } catch (e) {
      if (e.code === 'ENOENT') return send(res, 404, 'Not found');
      if (!res.headersSent) send(res, 500, { error: e.message }); else res.end();
    }
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/ws') return socket.destroy();
    if (!relayOnly && (!hostOk(req) || !authed(req, url))) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); return socket.destroy(); }
    const ws = wsAccept(req, socket); if (ws) relayJoin(ws, url);
  });

  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, relayOnly ? '0.0.0.0' : host, resolve); });
  actualPort = server.address().port;
  const close = async () => {
    for (const p of procs.values()) if (p.running) killTree(p.child);
    builder?.close();
    for (const x of hosts.values()) x.srv.close();
    if (lanRelay) lanRelay.srv.close();
    classroom?.stop();
    if (llm) await llm.dispose().catch(() => { });
    if (imagegen) await imagegen.dispose().catch(() => { });
    server.close();
  };
  return { port: actualPort, token, close, url: `http://127.0.0.1:${actualPort}/` };
}

/* ============================== CLI ============================== */
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const relayOnly = args.includes('--relay');
  const port = +get('--port', relayOnly ? 7700 : 7700);
  startServer({ port, relayOnly, injectToken: !relayOnly }).then((s) => {
    if (relayOnly) { console.log(`Enterprise multiplayer relay running on port ${s.port}`); for (const a of lanAddresses()) console.log(`  ws://${a}:${s.port}/ws`); console.log('Players: Settings → Multiplayer → Internet relay address.'); }
    else { console.log(`\n  Enterprise is running at ${s.url}\n  (For the full desktop app, run: npm run desktop)\n`); }
  }).catch((e) => { console.error('Could not start Enterprise service:', e.message); process.exit(1); });
  process.on('SIGINT', () => process.exit(0));
}
