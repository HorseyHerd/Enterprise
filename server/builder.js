// Builds apps from Enterprise Code projects. It finds the compilers on this computer (or ones Enterprise installed
// in its own folder), works out the build commands for the project, runs them while streaming the output, then
// reads the errors and finds the finished app. It can also install some compilers for Enterprise with one click
// (from their official download sites, checked against published checksums).
// Used by enterprise-server.js (the /api/build/* routes). No UI here.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { spawn } from 'node:child_process';
import { TOOLCHAINS, TARGETS, hostTarget, osKey } from '../src/core/toolchains.js';
import { langFromPath } from '../src/core/runners.js';

const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const EXE = WIN ? '.exe' : '';
const HOST = hostTarget(process.platform, process.arch);
const ALL_TARGETS = TARGETS.map((t) => t.id);
const posix = path.posix;
const inflateRaw = promisify(zlib.inflateRaw);
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '.hg', '.venv', 'venv', 'env', '__pycache__', 'target', 'dist', 'build', 'bin', 'obj', 'out', 'zig-out', '.zig-cache', 'zig-cache', '.gradle', '.idea', '.vscode', '.next', '.cache', 'CMakeFiles', 'cmake-build-debug', 'cmake-build-release']);
const SAFE_ARG = WIN ? /^[\w./:@%+=,\\-]+$/ : /^[\w./:@%+=,-]+$/;
/** Quote one argument for the system shell. */
export const quoteArg = (s) => { s = String(s); return s && SAFE_ARG.test(s) ? s : WIN ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`; };
const show = (argv) => argv.map(quoteArg).join(' ');
const pathKey = (env) => Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
const dirOf = (rel) => (rel && rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '');
const under = (rel, d) => !d || rel.startsWith(d + '/');
const secs = (ms) => (ms < 10000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)) + ' s';
export const fmtSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' bytes');
const sanitize = (s) => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]+/g, '-').replace(/\s+/g, ' ').replace(/^[-. ]+|[-. ]+$/g, '').slice(0, 60);
const GENERIC_NAME = /^(main|index|app|program|prog|lib|mod|init|source|code|test|untitled)$/i;
const MAIN_C = /\b(?:int|void)\s+(?:w?main|w?WinMain)\s*\(/;
const MAIN_GO = /^func\s+main\s*\(\s*\)/m;
const MAIN_JAVA = /\bstatic\s+void\s+main\s*\(|^\s*(?:public\s+)?void\s+main\s*\(\s*\)/m;
const GUI_PY = /^\s*(?:import|from)\s+(?:tkinter|pygame|PyQt[56]|PySide[26]|kivy|wx|customtkinter|arcade|pyglet|flet)\b/m;
const CHECK_PY = "import ast,sys\nbad=0\nfor f in sys.argv[1:]:\n  try: ast.parse(open(f,encoding='utf-8').read(),f)\n  except SyntaxError as e:\n    bad=1; print(f'{e.filename}:{e.lineno or 1}:{e.offset or 1}: error: {e.msg}')\nsys.exit(bad)";

/** Find a program on a PATH string, like `which`, without starting a process. */
export function findOnPath(cmd, PATH = process.env[pathKey(process.env)] || '') {
  if (path.isAbsolute(cmd)) return fs.existsSync(cmd) ? cmd : null;
  const exts = WIN ? (path.extname(cmd) ? [''] : (process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean)) : [''];
  for (const raw of PATH.split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, ''); if (!dir) continue;
    for (const e of exts) {
      const p = path.join(dir, cmd + e.toLowerCase());
      try { const st = fs.statSync(p); if (st.isFile() && (WIN || st.mode & 0o111)) return p; } catch { /* not here */ }
    }
  }
  return null;
}
function safeJoin(base, rel) {
  const p = path.resolve(base, '.' + path.sep + String(rel).replace(/^[\\/]+/, ''));
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Path escapes the project folder: ' + rel);
  return p;
}
function killTree(child) {
  try { if (WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); else process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } }
}
/** Run a program and collect what it prints. */
function capture(argv, { env = process.env, cwd, timeout = 15000, cap = 4 * 1024 * 1024 } = {}) {
  return new Promise((resolve) => {
    const [cmd, ...args] = argv; let child;
    try {
      const shell = WIN && /\.(cmd|bat)$/i.test(findOnPath(cmd, env[pathKey(env)]) || cmd);
      child = shell ? spawn(show(argv), { env, cwd, shell: true, windowsHide: true }) : spawn(cmd, args, { env, cwd, windowsHide: true });
    } catch (e) { resolve({ code: -1, out: '', stdout: '', stderr: String(e.message) }); return; }
    let stdout = '', stderr = '', done = false;
    child.stdout?.on('data', (d) => { if (stdout.length < cap) stdout += d; });
    child.stderr?.on('data', (d) => { if (stderr.length < cap) stderr += d; });
    const t = setTimeout(() => { try { child.kill(); } catch { /* gone */ } }, timeout);
    const end = (code) => { if (done) return; done = true; clearTimeout(t); resolve({ code, out: stdout + stderr, stdout, stderr }); };
    child.on('error', () => end(-1)); child.on('close', (code) => end(code ?? -1));
  });
}
function parseVersion(text, id) {
  const t = String(text || '');
  if (id === 'swift') { const m = t.match(/Swift version (\S+)/); if (m) return m[1]; }
  const line = t.split(/\r?\n/).find((l) => /\d+\.\d+/.test(l)) || '';
  const m = line.match(/(\d+\.\d+(?:\.\d+)?)/); return m ? m[1] : null;
}
async function walk(root, max = 6000) {
  const out = [];
  async function rec(rel) {
    let ents; try { ents = await fsp.readdir(rel ? path.join(root, rel) : root, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of ents) {
      if (out.length >= max) return;
      if (e.name.startsWith('.')) continue;
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await rec(r); } else if (e.isFile()) out.push(r);
    }
  }
  await rec('');
  return out;
}
const readText = async (dir, rel) => { try { return await fsp.readFile(path.join(dir, ...rel.split('/')), 'utf8'); } catch { return ''; } };
/** Split extra compiler options typed by the user ("-lSDL2 -DDEBUG" or with quotes). */
function splitArgs(s) { const out = []; String(s || '').replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (m, a, b, c) => { out.push(a ?? b ?? c); return ''; }); return out.slice(0, 60); }

/* ============================== Errors and warnings ============================== */
const RX = {
  msvc: /^\s*(.+?)\((\d+)(?:,(\d+))?(?:,\d+,\d+)?\)\s*:\s*(fatal error|error|warning)\s+([A-Za-z]+\d+)\s*:\s*(.*?)(?:\s+\[[^\]]*\])?\s*$/,
  gcc: /^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note)(?:\s*\[[\w-]+\])?:\s*(.*)$/,
  go: /^(.+?\.go):(\d+):(\d+):\s+(.*)$/,
  rust: /^(error|warning)(?:\[(E\d{4})\])?: (.*)$/,
  rustLoc: /^\s*--> (.+?):(\d+):(\d+)\s*$/,
  rustSummary: /^(aborting due to|could not compile|\d+ warnings? emitted|.*generated \d+ warnings?|build failed)/,
  javac: /^(.+?\.java):(\d+): (error|warning): (.*)$/,
  maven: /^\[(ERROR|WARNING)\]\s+(.+?):\[(\d+),(\d+)\]\s*(.*)$/,
  kotlinGradle: /^([ew]): (?:file:\/\/)?(.+?):(\d+):(\d+)\s+(.*)$/,
  cmakeAt: /^CMake (Error|Warning)(?: \(dev\))? at (.+?):(\d+)(?: \((.*?)\))?:?\s*$/,
  cmakeGen: /^CMake (Error|Warning)(?: \(dev\))?: (.*)$/,
  ldUndef: /^(.+?):\(\.[\w.$]+\+0x[0-9a-f]+\): (undefined reference to .*)$/i,
  ld: /^(?:\S*[\\/])?(?:ld|ld\.lld|ld64\.lld|lld-link)(?:\.exe)?: (?:error: )?(.*)$/,
  ccTool: /^(?:\S*[\\/])?(?:clang|clang\+\+|gcc|g\+\+|cc|c\+\+|zig|swiftc|cl)(?:\.exe)?: (fatal error|error): (.*)$/,
  collect2: /^collect2(?:\.exe)?: error: (.*)$/,
  make: /^(?:g?make|mingw32-make)(?:\.exe)?(?:\[\d+\])?: \*\*\* (.*)$/,
  lnk: /^(.+?) : (fatal error|error|warning) ([A-Z]+\d+): (.*)$/,
  goTool: /^go: (?!downloading|finding|extracting|upgraded|added|found)(.*)$/,
  pyFile: /^\s*File "(.+?)", line (\d+)/,
  pyErr: /^(\w*(?:Error|Exception)|SyntaxError): (.*)$/,
  pyi: /^\d+\s+ERROR: (.*)$/,
  npm: /^npm (?:ERR!|error) (.*)$/,
  macUndef: /^Undefined symbols for architecture (\S+):/,
};
const sevOf = (s) => (/^(fatal error|error|e)$/i.test(s) ? 'error' : /^(warning|w)$/i.test(s) ? 'warning' : 'note');
function mapFile(f, cwd, dir) {
  let s = String(f).trim().replace(/^file:\/\//, '');
  if (WIN && /^\/[A-Za-z]:\//.test(s)) s = s.slice(1);
  const abs = path.isAbsolute(s) ? path.normalize(s) : path.resolve(cwd || dir, s);
  const rel = path.relative(dir, abs);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return { file: rel.split(path.sep).join('/'), inProject: true };
  return { file: abs, inProject: false };
}
/**
 * Read compiler output and return its errors and warnings:
 * [{ file (relative to the project when inside it), line, col, severity: error|warning|note, code, message, inProject, summary }]
 * Understands GCC, Clang, Zig, Swift, Kotlin, Go, Rust, MSVC, C#, Java (javac, Maven, Gradle), CMake, Python and linkers.
 */
export function parseDiagnostics(text, { dir, cwd } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const out = []; const seen = new Set();
  const add = (d) => {
    if (d.file) Object.assign(d, mapFile(d.file, cwd, dir)); else { d.file = null; d.inProject = false; }
    d.message = String(d.message || '').trim(); if (!d.message) return;
    d.line = d.line || 0; d.col = d.col || 0;
    const k = [d.file, d.line, d.col, d.severity, d.message].join('|'); if (seen.has(k) || out.length >= 300) return;
    seen.add(k); out.push(d);
  };
  let pyFile = null;
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i]; let m;
    if (!L.trim()) continue;
    if ((m = L.match(RX.msvc))) { add({ file: m[1], line: +m[2], col: +m[3] || 1, severity: sevOf(m[4]), code: m[5], message: m[6] }); continue; }
    if ((m = L.match(RX.maven))) { add({ file: m[2], line: +m[3], col: +m[4], severity: sevOf(m[1]), message: m[5] }); continue; }
    if ((m = L.match(RX.kotlinGradle))) { add({ file: m[2], line: +m[3], col: +m[4], severity: sevOf(m[1]), message: m[5] }); continue; }
    if ((m = L.match(RX.javac))) {
      let col = 1; const caret = lines[i + 2]; if (caret && /^\s*\^\s*$/.test(caret)) col = caret.indexOf('^') + 1;
      add({ file: m[1], line: +m[2], col, severity: sevOf(m[3]), message: m[4] }); continue;
    }
    if ((m = L.match(RX.gcc))) { add({ file: m[1], line: +m[2], col: +m[3] || 1, severity: sevOf(m[4]), message: m[5] }); continue; }
    if ((m = L.match(RX.go))) { add({ file: m[1], line: +m[2], col: +m[3], severity: 'error', message: m[4] }); continue; }
    if ((m = L.match(RX.rust))) {
      if (RX.rustSummary.test(m[3])) continue;
      let loc = null;
      for (let j = i + 1; j < Math.min(lines.length, i + 8); j++) { const mm = lines[j].match(RX.rustLoc); if (mm) { loc = mm; break; } if (RX.rust.test(lines[j])) break; }
      add({ file: loc?.[1] || null, line: loc ? +loc[2] : 0, col: loc ? +loc[3] : 0, severity: m[1], code: m[2], message: m[3] }); continue;
    }
    if ((m = L.match(RX.cmakeAt))) {
      const msg = []; for (let j = i + 1; j < Math.min(lines.length, i + 10); j++) { const t = lines[j].trim(); if (!t) { if (msg.length && !/:$/.test(msg[msg.length - 1])) break; continue; } if (/^CMake /.test(t)) break; msg.push(t); }
      add({ file: m[2], line: +m[3], col: 1, severity: sevOf(m[1]), message: msg.join(' ') || (m[4] ? `Problem in ${m[4]}` : 'CMake problem') }); continue;
    }
    if ((m = L.match(RX.cmakeGen))) { add({ severity: sevOf(m[1]), message: m[2] }); continue; }
    if ((m = L.match(RX.ldUndef))) { add({ file: m[1], severity: 'error', message: m[2] }); continue; }
    if ((m = L.match(RX.collect2))) { add({ severity: 'error', message: m[1], summary: true }); continue; }
    if ((m = L.match(RX.ccTool))) { add({ severity: 'error', message: m[2], summary: /linker command failed|no input files/.test(m[2]) }); continue; }
    if ((m = L.match(RX.ld))) { if (!/in function|\.o:$/.test(m[1])) add({ severity: 'error', message: 'Linker: ' + m[1] }); continue; }
    if ((m = L.match(RX.macUndef))) {
      const syms = []; for (let j = i + 1; j < Math.min(lines.length, i + 12); j++) { const mm = lines[j].match(/^\s+"([^"]+)", referenced from/); if (mm) syms.push(mm[1]); }
      add({ severity: 'error', message: `Undefined symbols: ${syms.join(', ') || '(see the output)'} — a function is declared but not defined, or a library is missing.` }); continue;
    }
    if ((m = L.match(RX.lnk))) { add({ file: /\.(obj|o|lib|exe|dll)$/i.test(m[1]) ? null : m[1], severity: sevOf(m[2]), code: m[3], message: m[4] }); continue; }
    if ((m = L.match(RX.make))) { add({ severity: 'error', message: m[1], summary: /\] Error \d+$/.test(m[1]) }); continue; }
    if ((m = L.match(RX.pyFile))) { pyFile = { file: m[1], line: +m[2] }; continue; }
    if ((m = L.match(RX.pyErr))) { add({ file: pyFile?.file || null, line: pyFile?.line || 0, col: 1, severity: 'error', code: m[1], message: `${m[1]}: ${m[2]}` }); pyFile = null; continue; }
    if ((m = L.match(RX.pyi))) { add({ severity: 'error', message: m[1] }); continue; }
    if ((m = L.match(RX.goTool))) { if (/cannot|no Go files|not found|requires|error|invalid|malformed|missing/i.test(m[1])) add({ severity: 'error', message: 'go: ' + m[1] }); continue; }
    if ((m = L.match(RX.npm))) { if (out.filter((d) => d.code === 'npm').length < 5) add({ severity: 'error', code: 'npm', message: m[1] }); continue; }
  }
  return out;
}

/* ============================== Zip reading (for downloads) ============================== */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('The download is not a valid zip file.');
  let count = buf.readUInt16LE(eocd + 10), off = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || off === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && buf.readUInt32LE(loc) === 0x07064b50) { const z = Number(buf.readBigUInt64LE(loc + 8)); if (buf.readUInt32LE(z) === 0x06064b50) { count = Number(buf.readBigUInt64LE(z + 32)); off = Number(buf.readBigUInt64LE(z + 48)); } }
  }
  const entries = [];
  for (let i = 0, p = off; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const madeBy = buf.readUInt16LE(p + 4), method = buf.readUInt16LE(p + 10);
    let csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const n = buf.readUInt16LE(p + 28), x = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32);
    const attr = buf.readUInt32LE(p + 38); let lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + n);
    if (usize === 0xffffffff || csize === 0xffffffff || lho === 0xffffffff) {
      for (let e = p + 46 + n, end = e + x; e + 4 <= end;) {
        const id = buf.readUInt16LE(e), sz = buf.readUInt16LE(e + 2);
        if (id === 1) { let k = e + 4; if (usize === 0xffffffff) { usize = Number(buf.readBigUInt64LE(k)); k += 8; } if (csize === 0xffffffff) { csize = Number(buf.readBigUInt64LE(k)); k += 8; } if (lho === 0xffffffff) lho = Number(buf.readBigUInt64LE(k)); break; }
        e += 4 + sz;
      }
    }
    entries.push({ name, method, csize, usize, lho, mode: madeBy >> 8 === 3 ? attr >>> 16 : 0, dir: name.endsWith('/') });
    p += 46 + n + x + c;
  }
  const data = async (en) => {
    const h = en.lho; if (buf.readUInt32LE(h) !== 0x04034b50) throw new Error('The zip file is damaged.');
    const start = h + 30 + buf.readUInt16LE(h + 26) + buf.readUInt16LE(h + 28); const raw = buf.subarray(start, start + en.csize);
    if (en.method === 0) return raw; if (en.method === 8) return inflateRaw(raw);
    throw new Error('Unsupported compression in ' + en.name);
  };
  return { entries, data };
}
async function pool(items, n, fn, stopped) {
  let i = 0;
  const worker = async () => { while (i < items.length) { if (stopped?.()) throw new Error('Stopped.'); await fn(items[i++]); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}
const sha256File = (f) => new Promise((res, rej) => { const h = crypto.createHash('sha256'); fs.createReadStream(f).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });

/* ============================== Project kinds ============================== */
const KINDS = [
  { kind: 'cargo', test: (n) => n === 'Cargo.toml', langs: ['rust'] },
  { kind: 'cmake', test: (n) => n === 'CMakeLists.txt', langs: ['c', 'cpp'] },
  { kind: 'dotnet', test: (n) => /\.(sln|slnx|csproj|fsproj|vbproj)$/i.test(n), langs: ['csharp'] },
  { kind: 'gomod', test: (n) => n === 'go.mod', langs: ['go'] },
  { kind: 'maven', test: (n) => n === 'pom.xml', langs: ['java', 'kotlin'] },
  { kind: 'gradle', test: (n) => /^(build|settings)\.gradle(\.kts)?$/.test(n), langs: ['java', 'kotlin'] },
  { kind: 'zigbuild', test: (n) => n === 'build.zig', langs: ['zig'] },
  { kind: 'make', test: (n) => /^(GNUmakefile|makefile|Makefile)$/.test(n), langs: ['c', 'cpp'] },
  { kind: 'npm', test: (n) => n === 'package.json', langs: ['javascript', 'typescript'] },
];
/** Which kinds can build for other systems, and with what. */
const CROSS = { single: true, gomod: true, dotnet: true, zigbuild: true };

/**
 * Create the build service.
 * @param {{toolchainsDir?: string, buildsDir?: string, log?: Function, onChange?: Function}} opts
 *   toolchainsDir: where Enterprise installs compilers; buildsDir: where projects that live only in Enterprise are built.
 */
export function createBuilder({ toolchainsDir, buildsDir, log = () => { }, onChange = () => { } } = {}) {
  const T = path.resolve(toolchainsDir || path.join(os.homedir(), '.enterprise', 'toolchains'));
  const B = path.resolve(buildsDir || path.join(os.homedir(), '.enterprise', 'builds'));
  const jobs = new Map();
  let detected = null, detectedAt = 0, detecting = null;

  /* ---------- Tools installed by Enterprise ---------- */
  const venvDir = () => path.join(T, 'pyinstaller', 'venv');
  const venvPython = () => (WIN ? path.join(venvDir(), 'Scripts', 'python.exe') : path.join(venvDir(), 'bin', 'python'));
  const managedDirs = () => [
    path.join(T, 'zig'), path.join(T, 'rust', 'cargo', 'bin'), path.join(T, 'go', 'bin'), path.join(T, 'jdk', 'bin'),
    path.join(T, 'cmake', 'bin'), path.join(T, 'cmake', 'CMake.app', 'Contents', 'bin'), path.join(T, 'ninja', 'bin'),
  ].filter((d) => fs.existsSync(d));
  /** Let everything the service starts (Run, Terminal, servers, builds) find the tools Enterprise installed. */
  function applyGlobalEnv() {
    const k = pathKey(process.env); const parts = (process.env[k] || '').split(path.delimiter).filter(Boolean);
    for (const d of managedDirs()) if (!parts.includes(d)) parts.push(d);
    process.env[k] = parts.join(path.delimiter);
    const cargo = findOnPath('cargo'); if (cargo && cargo.startsWith(T + path.sep)) { process.env.RUSTUP_HOME = path.join(T, 'rust', 'rustup'); process.env.CARGO_HOME = path.join(T, 'rust', 'cargo'); }
    const javac = findOnPath('javac'); if (javac && javac.startsWith(T + path.sep) && !process.env.JAVA_HOME) process.env.JAVA_HOME = path.join(T, 'jdk');
  }
  applyGlobalEnv();
  const buildEnv = (extra = {}) => ({ ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CLICOLOR: '0', CARGO_TERM_COLOR: 'never', DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', ...extra });

  /* ---------- Finding compilers ---------- */
  let macTools = null, macJdk = null;
  const macDevTools = () => (macTools ??= capture(['xcode-select', '-p']).then((r) => r.code === 0));
  const macJava = () => (macJdk ??= capture(['/usr/libexec/java_home']).then((r) => r.code === 0));
  async function findMsvc(PATH, env) {
    const direct = findOnPath('cl.exe', PATH);
    if (direct) { const v = await capture([direct], { env }); return { path: direct, direct: true, version: parseVersion(v.out) }; }
    const pf = process.env['ProgramFiles(x86)'] || process.env.ProgramFiles || 'C:\\Program Files (x86)';
    const vswhere = path.join(pf, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
    if (!fs.existsSync(vswhere)) return null;
    const r = await capture([vswhere, '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-format', 'json', '-utf8'], { env });
    let inst = null; try { inst = JSON.parse(r.stdout || '[]')[0]; } catch { /* no output */ }
    if (!inst) return null;
    const vcvars = path.join(inst.installationPath, 'VC', 'Auxiliary', 'Build', process.arch === 'arm64' ? 'vcvarsarm64.bat' : 'vcvars64.bat');
    return fs.existsSync(vcvars) ? { path: vcvars, direct: false, version: inst.catalog?.productDisplayVersion || inst.installationVersion || null } : null;
  }
  const canManage = (id) => ['x64', 'arm64'].includes(process.arch) && ['zig', 'rust', 'go', 'jdk', 'cmake', 'ninja', 'pyinstaller'].includes(id);
  async function detectOne(t, PATH, env) {
    const inst = t.install || {};
    const r = { id: t.id, name: t.name, group: t.group, langs: t.langs, about: t.about, available: false, version: null, path: null, bins: {}, managed: false, install: { ...(inst[osKey(process.platform)] || {}), url: inst.url }, canInstall: !!t.managed && canManage(t.id) };
    if (t.id === 'msvc') { const m = await findMsvc(PATH, env); if (m) Object.assign(r, { available: true, version: m.version, path: m.path, direct: m.direct }); return r; }
    if (t.id === 'python') {
      for (const argv of WIN ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']]) {
        const p = findOnPath(argv[0], PATH); if (!p) continue;
        const v = await capture([p, ...argv.slice(1), '--version'], { env });
        if (v.code === 0 && /\d+\.\d+/.test(v.out)) { Object.assign(r, { available: true, version: parseVersion(v.out), path: p, argv: [p, ...argv.slice(1)] }); break; }
      }
      return r;
    }
    for (const b of t.find || []) r.bins[b] = findOnPath(b, PATH);
    const main = (t.find || []).find((b) => r.bins[b]);
    if (!main) return r;
    r.path = r.bins[main]; r.managed = r.path.startsWith(T + path.sep);
    if (MAC && r.path.startsWith('/usr/bin/')) {
      if (['gcc', 'clang', 'make', 'swift'].includes(t.id) && !(await macDevTools())) return r; // Apple's stubs: they only offer to install the tools
      if (t.id === 'jdk' && !(await macJava())) return r;
    }
    if (t.version) {
      const exe = r.bins[t.version[0]] || findOnPath(t.version[0], PATH); if (!exe) return r;
      const v = await capture([exe, ...t.version.slice(1)], { env, timeout: t.slow ? 40000 : 20000 });
      if (v.code !== 0) return r;
      r.version = parseVersion(v.out, t.id);
    }
    r.available = true;
    return r;
  }
  async function detectPyinstaller(t, py, env) {
    const inst = t.install || {};
    const r = { id: t.id, name: t.name, group: t.group, langs: t.langs, about: t.about, available: false, version: null, path: null, bins: {}, managed: false, install: { ...(inst[osKey(process.platform)] || {}), url: inst.url }, canInstall: canManage('pyinstaller') && !!py?.available };
    const tries = [];
    if (fs.existsSync(venvPython())) tries.push({ argv: [venvPython()], managed: true });
    if (py?.available) tries.push({ argv: py.argv, managed: false });
    for (const x of tries) {
      const v = await capture([...x.argv, '-m', 'PyInstaller', '--version'], { env, timeout: 30000 });
      if (v.code === 0 && /\d+\.\d+/.test(v.out)) { Object.assign(r, { available: true, version: parseVersion(v.out), path: x.argv[0], argv: x.argv, managed: x.managed }); break; }
    }
    return r;
  }
  /** Every compiler and build tool Enterprise knows, with whether it is installed, its version and how to install it. */
  async function compilers({ refresh = false } = {}) {
    if (!refresh && detected && Date.now() - detectedAt < 10 * 60000) return detected;
    if (detecting) return detecting;
    detecting = (async () => {
      const env = buildEnv(); const PATH = env[pathKey(env)] || '';
      const list = TOOLCHAINS.filter((t) => !t.only || t.only === process.platform);
      const found = await Promise.all(list.filter((t) => t.id !== 'pyinstaller').map((t) => detectOne(t, PATH, env)));
      const byId = Object.fromEntries(found.map((r) => [r.id, r]));
      const pyiDef = list.find((t) => t.id === 'pyinstaller'); if (pyiDef) byId.pyinstaller = await detectPyinstaller(pyiDef, byId.python, env);
      detected = { os: process.platform, arch: process.arch, host: HOST, toolchainsDir: T, buildsDir: B, targets: TARGETS, tools: list.map((t) => byId[t.id]) };
      detectedAt = Date.now();
      return detected;
    })().finally(() => { detecting = null; });
    return detecting;
  }
  const toolsChanged = () => { detected = null; applyGlobalEnv(); try { onChange(); } catch { /* ignore */ } };

  /* ---------- Projects that live only in Enterprise get a build folder of their own ---------- */
  async function syncWorkDir(key, files) {
    const k = String(key || 'project');
    const dir = path.join(B, (sanitize(k) || 'project').slice(0, 40) + '-' + crypto.createHash('sha1').update(k).digest('hex').slice(0, 8));
    await fsp.mkdir(dir, { recursive: true });
    const man = path.join(dir, '.enterprise-files.json'); let old = [];
    try { old = JSON.parse(await fsp.readFile(man, 'utf8')); } catch { /* first build */ }
    const names = Object.keys(files).filter((n) => files[n] != null && !n.endsWith('.keep')); const set = new Set(names);
    for (const n of old) if (!set.has(n)) await fsp.rm(safeJoin(dir, n), { force: true }).catch(() => { });
    for (const n of names) {
      const full = safeJoin(dir, n); const v = files[n];
      const buf = typeof v === 'string' && v.startsWith('data:') && v.includes(';base64,') ? Buffer.from(v.split(',')[1], 'base64') : Buffer.from(String(v));
      try { if ((await fsp.readFile(full)).equals(buf)) continue; } catch { /* new file */ }
      await fsp.mkdir(path.dirname(full), { recursive: true }); await fsp.writeFile(full, buf);
    }
    await fsp.writeFile(man, JSON.stringify(names));
    return dir;
  }
  async function hasBuildScript(file) { try { return !!JSON.parse(await fsp.readFile(file, 'utf8')).scripts?.build; } catch { return false; } }
  async function detectKind(rels, entry, lang, dir) {
    const byDir = new Map();
    for (const r of rels) { const d = dirOf(r); if (!byDir.has(d)) byDir.set(d, []); byDir.get(d).push(r.slice(d ? d.length + 1 : 0)); }
    const chain = [];
    if (entry) { let d = dirOf(entry); for (; ;) { chain.push(d); if (!d) break; d = dirOf(d); } } else chain.push('');
    for (const d of chain) {
      const names = byDir.get(d) || [];
      for (const K of KINDS) {
        const hit = names.find(K.test); if (!hit) continue;
        if (lang && !K.langs.includes(lang)) continue;
        const marker = d ? d + '/' + hit : hit;
        if (K.kind === 'npm' && !(await hasBuildScript(path.join(dir, ...marker.split('/'))))) continue;
        return { kind: K.kind, root: d, marker };
      }
    }
    return null;
  }
  const need = (what, tools, recommended) => ({ what, tools: tools.filter((id) => TOOLCHAINS.some((t) => t.id === id && (!t.only || t.only === process.platform))), recommended });
  const tName = (id) => TOOLCHAINS.find((t) => t.id === id)?.name || id;

  /* ---------- Build plans ---------- */
  const targetOf = (c) => TARGETS.find((t) => t.id === (c.target === 'native' ? HOST : c.target));
  const targetOs = (c) => targetOf(c)?.os || process.platform;
  const outDirFor = (c, root = '') => posix.join(root || '', 'build', c.target === 'native' ? c.mode : `${c.target}-${c.mode}`);
  const abs = (c, rel) => (rel ? path.join(c.dir, ...rel.split('/')) : c.dir);
  async function filesWithout(c, list, re, keepFirst) {
    const withMain = [], rest = [];
    for (const r of list) (re.test(await readText(c.dir, r)) ? withMain : rest).push(r);
    const main = withMain.includes(keepFirst) ? keepFirst : withMain.find((r) => /(^|\/)main\.\w+$/i.test(r)) || withMain[0];
    return { main, sources: main ? [main, ...rest] : rest };
  }

  async function planCc(c) {
    const isCpp = c.lang === 'cpp'; const label = isCpp ? 'C++' : 'C';
    const ed = dirOf(c.entry); const pat = isCpp ? /\.(cpp|cc|cxx|c\+\+)$/i : /\.c$/i;
    const cand = c.rels.filter((r) => under(r, ed) && pat.test(r)).slice(0, 400);
    const { main, sources } = await filesWithout(c, cand, MAIN_C, c.entry);
    if (!main) return { error: `None of the ${label} files next to ${c.entry} has a main() function, so there is no program to build yet.` };
    const cross = c.target !== 'native';
    const can = { gcc: c.tool.gcc?.available && c.tool.gcc.bins[isCpp ? 'g++' : 'gcc'], clang: c.tool.clang?.available && c.tool.clang.bins[isCpp ? 'clang++' : 'clang'], msvc: c.tool.msvc?.available, zig: c.tool.zig?.available };
    const want = ['gcc', 'clang', 'msvc', 'zig'].includes(c.o.compiler) ? c.o.compiler : null;
    const order = cross ? ['zig'] : WIN ? ['gcc', 'msvc', 'clang', 'zig'] : MAC ? ['clang', 'gcc', 'zig'] : ['gcc', 'clang', 'zig'];
    const cc = want ? (can[want] && (!cross || want === 'zig') ? want : null) : order.find((x) => can[x]);
    if (!cc) {
      if (cross) return { missing: [need('Zig, to build for other systems', ['zig'], 'zig')] };
      if (want) return { missing: [need(`${tName(want)} (chosen in Build settings)`, [want], want)] };
      return { missing: [need(`a ${label} compiler`, WIN ? ['zig', 'msvc', 'gcc', 'clang'] : MAC ? ['clang', 'zig', 'gcc'] : ['zig', 'gcc', 'clang'], MAC ? 'clang' : 'zig')] };
    }
    const tos = targetOs(c); const out = outDirFor(c); const outFile = posix.join(out, c.name + (tos === 'win32' ? '.exe' : ''));
    const p = { kind: 'single', title: `${c.name} (${label})`, tool: cc, compiler: cc, outputs: [out], expect: { file: abs(c, outFile), type: 'exe' }, targets: can.zig ? ALL_TARGETS : ['native'], crossNote: can.zig ? null : 'Install Zig (in Compilers and tools) to build for other systems.' };
    if (cc === 'msvc') {
      const obj = posix.join(out, 'obj'); const w = (s) => s.replace(/\//g, '\\');
      const argv = ['cl', '/nologo', '/EHsc', '/utf-8', '/W3', isCpp ? '/std:c++20' : '/std:c17', ...(c.mode === 'release' ? ['/O2', '/DNDEBUG'] : ['/Zi', '/Od']), `/Fe:${w(outFile)}`, `/Fo:${w(obj)}\\`, `/Fd:${w(obj)}\\`, ...sources.map(w), ...c.extra];
      p.steps = [c.tool.msvc.direct ? { argv } : { shell: `call ${quoteArg(c.tool.msvc.path)} >nul && ${show(argv)}`, display: show(argv) }];
      p.mkdirs = [abs(c, obj)];
    } else {
      const head = cc === 'zig' ? ['zig', isCpp ? 'c++' : 'cc'] : [cc === 'gcc' ? (isCpp ? 'g++' : 'gcc') : (isCpp ? 'clang++' : 'clang')];
      p.steps = [{ argv: [...head, isCpp ? '-std=c++20' : '-std=c17', ...(c.mode === 'release' ? ['-O2', '-DNDEBUG'] : ['-g', '-O0', '-Wextra']), '-Wall', '-fdiagnostics-color=never', ...(cc === 'gcc' && parseInt(c.tool.gcc?.version, 10) >= 11 ? ['-fdiagnostics-column-unit=byte'] : []), ...(cross ? ['-target', targetOf(c).zig] : []), ...sources, '-o', outFile, ...(isCpp || tos === 'win32' ? [] : ['-lm']), ...(tos === 'win32' && cc === 'gcc' && c.mode === 'release' ? ['-static'] : []), ...c.extra] }];
    }
    p.title = `${c.name} (${label}, ${cc === 'gcc' ? (isCpp ? 'g++' : 'gcc') : cc === 'clang' ? (isCpp ? 'clang++' : 'clang') : cc === 'msvc' ? 'MSVC' : 'Zig'})`;
    return p;
  }
  async function planRustc(c) {
    if (!c.tool.rust?.bins?.rustc) return { missing: [need('Rust', ['rust'], 'rust')] };
    const out = outDirFor(c); const outFile = posix.join(out, c.name + EXE);
    return { kind: 'single', title: `${c.name} (Rust)`, tool: 'rust', outputs: [out], expect: { file: abs(c, outFile), type: 'exe' },
      steps: [{ argv: ['rustc', '--edition', '2021', '--color', 'never', ...(c.mode === 'release' ? ['-C', 'opt-level=3'] : ['-g']), c.entry, '-o', outFile, ...c.extra] }] };
  }
  async function planCargo(c) {
    if (!c.tool.rust?.bins?.cargo) return { missing: [need('Rust and Cargo', ['rust'], 'rust')] };
    const root = abs(c, c.root); const toml = await readText(c.dir, c.marker);
    const bin = toml.match(/\[\[bin\]\][^[]*?name\s*=\s*"([^"]+)"/)?.[1] || toml.match(/\[package\][^[]*?name\s*=\s*"([^"]+)"/)?.[1];
    const prof = c.mode === 'release' ? 'release' : 'debug'; const tdir = path.join(root, 'target', prof);
    return { kind: 'cargo', title: `${bin || c.name} (Cargo project)`, tool: 'rust', cwd: root, clean: [path.join(root, 'target')],
      steps: [{ argv: ['cargo', 'build', '--color', 'never', ...(prof === 'release' ? ['--release'] : []), ...c.extra] }],
      expect: { file: bin ? path.join(tdir, bin + EXE) : null, type: 'exe', search: [{ dir: tdir, depth: 0, type: 'exe' }] } };
  }
  async function planGo(c) {
    if (!c.tool.go?.available) return { missing: [need('Go', ['go'], 'go')] };
    const t = targetOf(c); const exe = targetOs(c) === 'win32' ? '.exe' : '';
    const env = c.target === 'native' ? {} : { GOOS: t.goos, GOARCH: t.goarch, CGO_ENABLED: '0' };
    const flags = c.mode === 'release' ? ['-trimpath', '-ldflags=-s -w'] : ['-gcflags=all=-N -l'];
    if (c.kindHit === 'gomod') {
      const mod = (await readText(c.dir, c.marker)).match(/^module\s+(\S+)/m)?.[1];
      // Build the main package: the open file's folder when it is one, else the module's own main package.
      const isMainDir = async (d) => { for (const r of c.rels) if (dirOf(r) === d && r.endsWith('.go') && !r.endsWith('_test.go') && /^\s*package\s+main\b/m.test(await readText(c.dir, r))) return true; return false; };
      let ed = c.entry ? dirOf(c.entry) : c.root;
      if (!(await isMainDir(ed))) {
        const dirs = [...new Set(c.rels.filter((r) => under(r, c.root) && r.endsWith('.go')).map(dirOf))].sort((a, b) => a.split('/').length - b.split('/').length || (a < b ? -1 : 1));
        let found = null; for (const d of dirs) if (await isMainDir(d)) { found = d; break; }
        if (found == null) return { error: 'This Go module has no main package (package main with func main), so there is no program to build. It is a library.' };
        ed = found;
      }
      const pkg = ed === c.root ? '.' : './' + posix.relative(c.root, ed);
      const name = c.entry && !GENERIC_NAME.test(posix.basename(ed)) && ed !== c.root ? sanitize(posix.basename(ed)) : sanitize(mod?.split('/').pop()) || c.name;
      const out = outDirFor(c, c.root); const outFile = posix.join(posix.relative(c.root, out) || '.', name + exe);
      return { kind: 'gomod', title: `${name} (Go module)`, tool: 'go', cwd: abs(c, c.root), env, outputs: [out], targets: ALL_TARGETS,
        steps: [{ argv: ['go', 'build', ...flags, ...c.extra, '-o', outFile, pkg] }], expect: { file: abs(c, posix.join(out, name + exe)), type: 'exe' } };
    }
    const ed = dirOf(c.entry); const cand = c.rels.filter((r) => dirOf(r) === ed && r.endsWith('.go') && !r.endsWith('_test.go'));
    const { main, sources } = await filesWithout(c, cand, MAIN_GO, c.entry);
    if (!main) return { error: `None of the Go files next to ${c.entry} has a main function, so there is no program to build yet.` };
    const out = outDirFor(c); const outFile = posix.join(out, c.name + exe);
    return { kind: 'single', title: `${c.name} (Go)`, tool: 'go', env, outputs: [out], targets: ALL_TARGETS,
      steps: [{ argv: ['go', 'build', ...flags, ...c.extra, '-o', outFile, ...sources] }], expect: { file: abs(c, outFile), type: 'exe' } };
  }
  const dotnetTfm = (c) => { const m = String(c.tool.dotnet?.version || '').match(/^(\d+)\./); return `net${m ? Math.max(6, +m[1]) : 8}.0`; };
  async function planCsSingle(c) {
    if (!c.tool.dotnet?.available) return { missing: [need('the .NET SDK', ['dotnet'], 'dotnet')] };
    const ed = dirOf(c.entry); const projDir = 'build/csproj'; const back = posix.relative(projDir, ed || '.') || '.';
    const asm = c.name.replace(/ /g, '-'); const csproj = posix.join(projDir, asm + '.csproj'); const exe = targetOs(c) === 'win32' ? '.exe' : '';
    const xml = `<Project Sdk="Microsoft.NET.Sdk">\n  <!-- Made by Enterprise Code to build ${c.entry}. -->\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n    <TargetFramework>${dotnetTfm(c)}</TargetFramework>\n    <ImplicitUsings>enable</ImplicitUsings>\n    <Nullable>disable</Nullable>\n    <AssemblyName>${asm}</AssemblyName>\n    <RootNamespace>App</RootNamespace>\n    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>\n    <InvariantGlobalization>true</InvariantGlobalization>\n    <SatelliteResourceLanguages>en</SatelliteResourceLanguages>\n  </PropertyGroup>\n  <ItemGroup>\n    <Compile Include="${back}/**/*.cs" Exclude="${back}/build/**;${back}/**/bin/**;${back}/**/obj/**" />\n  </ItemGroup>\n</Project>\n`;
    const out = outDirFor(c); const rel = c.mode === 'release';
    const argv = rel ? ['dotnet', 'publish', csproj, '-c', 'Release', '-r', targetOf(c).rid, '--self-contained', 'true', '-p:PublishSingleFile=true', '-nologo', '-clp:NoSummary', '-o', out, ...c.extra]
      : ['dotnet', 'build', csproj, '-c', 'Debug', '-nologo', '-clp:NoSummary', '-o', out, ...c.extra];
    return { kind: 'single', title: `${c.name} (C#)`, tool: 'dotnet', steps: [{ argv }], writes: [{ path: abs(c, csproj), content: xml }], outputs: [projDir, out],
      targets: rel ? ALL_TARGETS : ['native'], crossNote: rel ? null : 'Switch to Release to build C# apps for other systems.',
      notes: rel ? ['Release builds include .NET, so the app runs on computers without .NET. The first one downloads those files, so it needs the internet.'] : [],
      expect: { file: abs(c, posix.join(out, asm + exe)), type: 'exe', search: [{ dir: abs(c, out), depth: 0, type: 'exe' }] } };
  }
  async function planDotnet(c) {
    if (!c.tool.dotnet?.available) return { missing: [need('the .NET SDK', ['dotnet'], 'dotnet')] };
    const projs = c.rels.filter((r) => under(r, c.root) && /\.(cs|fs|vb)proj$/i.test(r));
    const exeProjs = [];
    for (const r of projs) if (/<OutputType>\s*(Win)?Exe\s*<\/OutputType>/i.test(await readText(c.dir, r))) exeProjs.push(r);
    const near = (list) => (c.entry ? list.filter((r) => under(c.entry, dirOf(r))).sort((a, b) => b.length - a.length)[0] : null) || list[0];
    const exeProj = near(exeProjs); const rel = c.mode === 'release';
    const projRel = exeProj || near(projs) || c.marker;
    const x = await readText(c.dir, projRel);
    const name = sanitize(x.match(/<AssemblyName>\s*([^<]+?)\s*<\/AssemblyName>/)?.[1] || posix.basename(projRel).replace(/\.\w+$/, '')) || c.name;
    const root = abs(c, c.root); const projArg = posix.relative(c.root, projRel); const projDirAbs = abs(c, dirOf(projRel));
    const cleanDirs = projs.flatMap((r) => [abs(c, posix.join(dirOf(r), 'bin')), abs(c, posix.join(dirOf(r), 'obj'))]);
    if (rel && exeProj) {
      const out = outDirFor(c, c.root); const outArg = posix.relative(c.root, out); const exe = targetOs(c) === 'win32' ? '.exe' : '';
      return { kind: 'dotnet', title: `${name} (.NET project)`, tool: 'dotnet', cwd: root, outputs: [out], clean: cleanDirs, targets: ALL_TARGETS,
        notes: ['Release builds include .NET, so the app runs on computers without .NET. The first one downloads those files, so it needs the internet.'],
        steps: [{ argv: ['dotnet', 'publish', projArg, '-c', 'Release', '-r', targetOf(c).rid, '--self-contained', 'true', '-p:PublishSingleFile=true', '-nologo', '-clp:NoSummary', '-o', outArg, ...c.extra] }],
        expect: { file: abs(c, posix.join(out, name + exe)), type: 'exe', search: [{ dir: abs(c, out), depth: 0, type: 'exe' }] } };
    }
    const cfg = rel ? 'Release' : 'Debug';
    return { kind: 'dotnet', title: `${name} (.NET project)`, tool: 'dotnet', cwd: root, clean: cleanDirs,
      notes: exeProj ? [] : ['This project makes a library, not an app, so there is nothing to run.'], noArtifact: !exeProj,
      steps: [{ argv: ['dotnet', 'build', projArg, '-c', cfg, '-nologo', '-clp:NoSummary', ...c.extra] }],
      expect: { search: [{ dir: path.join(projDirAbs, 'bin', cfg), depth: 2, type: 'exe', name }, { dir: path.join(projDirAbs, 'bin', cfg), depth: 2, type: 'dll', name }] } };
  }
  async function planJava(c) {
    const jdk = c.tool.jdk; if (!jdk?.available || !jdk.bins.javac || !jdk.bins.jar) return { missing: [need('Java (the JDK)', ['jdk'], 'jdk')] };
    const ed = dirOf(c.entry); const sources = c.rels.filter((r) => under(r, ed) && r.endsWith('.java')).slice(0, 3000);
    let mainSrc = MAIN_JAVA.test(await readText(c.dir, c.entry)) ? c.entry : null;
    if (!mainSrc) for (const r of sources) if (MAIN_JAVA.test(await readText(c.dir, r))) { mainSrc = r; break; }
    if (!mainSrc) return { error: `None of the Java files next to ${c.entry} has a main method (public static void main), so there is no program to build yet.` };
    const pkg = (await readText(c.dir, mainSrc)).match(/^\s*package\s+([\w.]+)\s*;/m)?.[1];
    const cls = (pkg ? pkg + '.' : '') + posix.basename(mainSrc, '.java');
    const out = outDirFor(c); const classes = posix.join(out, 'classes'); const jar = posix.join(out, c.name + '.jar');
    const list = posix.join(out, 'sources.txt'); const many = sources.length > 150;
    return { kind: 'single', title: `${c.name} (Java)`, tool: 'jdk', outputs: [out], removes: [abs(c, classes)], mkdirs: [abs(c, classes)], portable: 'Runs on any computer that has Java.',
      writes: many ? [{ path: abs(c, list), content: sources.map((s) => `"${s}"`).join('\n') }] : [],
      steps: [{ argv: ['javac', '-d', classes, '-encoding', 'UTF-8', ...(c.mode === 'debug' ? ['-g'] : []), ...c.extra, ...(many ? ['@' + list] : sources)] },
        { argv: ['jar', 'cfe', jar, cls, '-C', classes, '.'] }],
      expect: { file: abs(c, jar), type: 'jar' } };
  }
  async function planKotlin(c) {
    const missing = [];
    if (!c.tool.kotlin?.available) missing.push(need('the Kotlin compiler', ['kotlin'], 'kotlin'));
    if (!c.tool.jdk?.bins?.java) missing.push(need('Java (the JDK)', ['jdk'], 'jdk'));
    if (missing.length) return { missing };
    const ed = dirOf(c.entry); const sources = c.rels.filter((r) => under(r, ed) && r.endsWith('.kt')).slice(0, 2000);
    const out = outDirFor(c); const jar = posix.join(out, c.name + '.jar');
    return { kind: 'single', title: `${c.name} (Kotlin)`, tool: 'kotlin', outputs: [out], portable: 'Runs on any computer that has Java.',
      steps: [{ argv: ['kotlinc', ...sources, '-include-runtime', '-d', jar, ...c.extra] }], expect: { file: abs(c, jar), type: 'jar' } };
  }
  async function planSwift(c) {
    if (!c.tool.swift?.available) return { missing: [need('Swift', ['swift'], 'swift')] };
    const ed = dirOf(c.entry); const sources = c.rels.filter((r) => under(r, ed) && r.endsWith('.swift')).slice(0, 2000);
    const out = outDirFor(c); const outFile = posix.join(out, c.name + EXE);
    return { kind: 'single', title: `${c.name} (Swift)`, tool: 'swift', outputs: [out],
      steps: [{ argv: ['swiftc', ...(c.mode === 'release' ? ['-O'] : ['-Onone', '-g']), ...sources, '-o', outFile, ...c.extra] }], expect: { file: abs(c, outFile), type: 'exe' } };
  }
  async function planZig(c) {
    if (!c.tool.zig?.available) return { missing: [need('Zig', ['zig'], 'zig')] };
    const out = outDirFor(c); const outFile = posix.join(out, c.name + (targetOs(c) === 'win32' ? '.exe' : ''));
    return { kind: 'single', title: `${c.name} (Zig)`, tool: 'zig', outputs: [out, 'build/.zig-cache'], targets: ALL_TARGETS,
      steps: [{ argv: ['zig', 'build-exe', c.entry, '-O', c.mode === 'release' ? 'ReleaseSafe' : 'Debug', `-femit-bin=${outFile}`, '--cache-dir', 'build/.zig-cache', ...(c.target !== 'native' ? ['-target', targetOf(c).zig] : []), ...c.extra] }],
      expect: { file: abs(c, outFile), type: 'exe' } };
  }
  async function planZigBuild(c) {
    if (!c.tool.zig?.available) return { missing: [need('Zig', ['zig'], 'zig')] };
    const root = abs(c, c.root);
    return { kind: 'zigbuild', title: `${c.name} (Zig project)`, tool: 'zig', cwd: root, targets: ALL_TARGETS, clean: [path.join(root, 'zig-out'), path.join(root, '.zig-cache')],
      steps: [{ argv: ['zig', 'build', `-Doptimize=${c.mode === 'release' ? 'ReleaseSafe' : 'Debug'}`, ...(c.target !== 'native' ? [`-Dtarget=${targetOf(c).zig}`] : []), ...c.extra] }],
      expect: { search: [{ dir: path.join(root, 'zig-out', 'bin'), depth: 0, type: 'exe' }] } };
  }
  async function planPython(c) {
    const py = c.tool.python; if (!py?.available) return { missing: [need('Python', ['python'], 'python')] };
    const pyi = c.tool.pyinstaller; if (!pyi?.available) return { missing: [need('PyInstaller, which packs Python programs into apps', ['pyinstaller'], 'pyinstaller')] };
    const ed = dirOf(c.entry); const sources = c.rels.filter((r) => under(r, ed) && r.endsWith('.py')).slice(0, 800);
    let gui = false; if (WIN) for (const r of sources) if (GUI_PY.test(await readText(c.dir, r))) { gui = true; break; }
    const out = outDirFor(c);
    const pyiArgs = ['--noconfirm', '--onefile', ...(gui ? ['--windowed'] : []), '--name', c.name, '--distpath', out, '--workpath', 'build/pyinstaller/work', '--specpath', 'build/pyinstaller', '--log-level', 'WARN', ...c.extra, c.entry];
    return { kind: 'single', title: `${c.name} (Python)`, tool: 'pyinstaller', outputs: [out, 'build/pyinstaller'],
      notes: ['The app includes Python, so it runs on computers without Python. Files your program opens (pictures, sounds) are not packed in: keep them next to the app.'],
      steps: [{ label: 'Check the code', argv: [...py.argv, '-c', CHECK_PY, ...sources], display: `${posix.basename(py.argv[0].replace(/\\/g, '/'))} (check ${sources.length} file${sources.length === 1 ? '' : 's'} for mistakes)` },
        { argv: [...pyi.argv, '-m', 'PyInstaller', ...pyiArgs], display: show(['pyinstaller', ...pyiArgs]) }],
      expect: { file: abs(c, posix.join(out, c.name + EXE)), type: 'exe' } };
  }
  async function planCmake(c) {
    const t = c.tool; const missing = [];
    if (!t.cmake?.available) missing.push(need('CMake', ['cmake'], 'cmake'));
    const cxx = t.gcc?.available || t.clang?.available || t.msvc?.available;
    if (!cxx && !t.zig?.available) missing.push(need('a C++ compiler', WIN ? ['zig', 'msvc', 'gcc'] : MAC ? ['clang', 'zig'] : ['zig', 'gcc', 'clang'], MAC ? 'clang' : 'zig'));
    let gen = [];
    const useMsvc = WIN && t.msvc?.available && !t.gcc?.available;
    if (t.ninja?.available) gen = ['-G', 'Ninja'];
    else if (WIN && !useMsvc) { if (t.make?.bins?.['mingw32-make'] || t.make?.bins?.make) gen = ['-G', 'MinGW Makefiles']; else missing.push(need('Ninja, which CMake uses to run the build', ['ninja'], 'ninja')); }
    else if (!WIN && !t.make?.available) missing.push(need('Ninja, which CMake uses to run the build', ['ninja'], 'ninja'));
    if (missing.length) return { missing };
    const cfg = c.mode === 'release' ? 'Release' : 'Debug'; const bdir = posix.join('build', `cmake-${c.mode}`);
    const env = !cxx ? { CC: 'zig cc', CXX: 'zig c++' } : {};
    const conf = ['cmake', '-S', '.', '-B', bdir, `-DCMAKE_BUILD_TYPE=${cfg}`, ...gen, ...c.extra]; const build = ['cmake', '--build', bdir, '--config', cfg, '--parallel'];
    const steps = useMsvc && gen[1] === 'Ninja' && !t.msvc.direct
      ? [{ shell: `call ${quoteArg(t.msvc.path)} >nul && ${show(conf)} && ${show(build)}`, display: `${show(conf)} && ${show(build)}` }]
      : [{ argv: conf }, { argv: build }];
    const pname = (await readText(c.dir, c.marker)).match(/^\s*project\s*\(\s*([\w.+-]+)/im)?.[1];
    return { kind: 'cmake', title: `${pname || c.name} (CMake project)`, tool: 'cmake', cwd: abs(c, c.root), env, outputs: [posix.join(c.root, bdir)], steps,
      expect: { search: [{ dir: abs(c, posix.join(c.root, bdir)), depth: 3, type: 'exe', skip: ['CMakeFiles'] }] } };
  }
  async function planMake(c) {
    const mk = c.tool.make; const bin = mk?.bins?.make ? 'make' : WIN && mk?.bins?.['mingw32-make'] ? 'mingw32-make' : null;
    if (!bin || !mk.available) return { missing: [need('Make', ['make'], 'make')] };
    const root = abs(c, c.root);
    return { kind: 'make', title: `${c.name} (Makefile)`, tool: 'make', cwd: root, steps: [{ argv: [bin, `-j${Math.max(1, Math.min(16, os.cpus().length))}`, ...c.extra] }],
      notes: ['Your Makefile decides how the app is built. Use its own targets (like make clean) in the Terminal.'],
      expect: { search: [{ dir: root, depth: 0, type: 'exe', newer: true }, { dir: path.join(root, 'bin'), depth: 1, type: 'exe', newer: true }, { dir: path.join(root, 'build'), depth: 2, type: 'exe', newer: true }, { dir: path.join(root, 'out'), depth: 1, type: 'exe', newer: true }] } };
  }
  async function planMaven(c) {
    const missing = []; if (!c.tool.maven?.available) missing.push(need('Maven', ['maven'], 'maven')); if (!c.tool.jdk?.available) missing.push(need('Java (the JDK)', ['jdk'], 'jdk'));
    if (missing.length) return { missing };
    const root = abs(c, c.root);
    return { kind: 'maven', title: `${c.name} (Maven project)`, tool: 'maven', cwd: root, clean: [path.join(root, 'target')], portable: 'Runs on any computer that has Java.',
      steps: [{ argv: ['mvn', '-B', '-q', 'package', '-DskipTests', ...c.extra] }],
      expect: { search: [{ dir: path.join(root, 'target'), depth: 0, type: 'jar', exclude: /(-sources|-javadoc|-tests)\.jar$|^original-/ }] } };
  }
  async function planGradle(c) {
    const root = abs(c, c.root); const wrapper = c.rels.includes(posix.join(c.root, 'gradlew')) || c.rels.includes(posix.join(c.root, 'gradlew.bat'));
    const missing = []; if (!wrapper && !c.tool.gradle?.available) missing.push(need('Gradle', ['gradle'], 'gradle')); if (!c.tool.jdk?.available) missing.push(need('Java (the JDK)', ['jdk'], 'jdk'));
    if (missing.length) return { missing };
    const args = ['build', '-x', 'test', '--console=plain', ...c.extra];
    const step = wrapper ? (WIN ? { shell: show(['gradlew.bat', ...args]), display: show(['gradlew.bat', ...args]) } : { argv: ['sh', 'gradlew', ...args] }) : { argv: ['gradle', ...args] };
    return { kind: 'gradle', title: `${c.name} (Gradle project)`, tool: 'gradle', cwd: root, clean: [path.join(root, 'build')], portable: 'Runs on any computer that has Java.', steps: [step],
      expect: { search: [{ dir: path.join(root, 'build', 'libs'), depth: 0, type: 'jar', exclude: /-plain\.jar$|(-sources|-javadoc)\.jar$/ }, { dir: path.join(root, 'app', 'build', 'libs'), depth: 0, type: 'jar', exclude: /-plain\.jar$/ }] } };
  }
  async function planNpm(c) {
    if (!c.tool.node?.bins?.npm) return { missing: [need('Node.js and npm', ['node'], 'node')] };
    const root = abs(c, c.root); const steps = [];
    if (!fs.existsSync(path.join(root, 'node_modules'))) steps.push({ argv: ['npm', 'install', '--no-audit', '--no-fund'] });
    steps.push({ argv: ['npm', 'run', 'build'] });
    return { kind: 'npm', title: `${c.name} (npm project)`, tool: 'node', cwd: root, steps, notes: ['This builds a web project. Its files go in a folder you can upload or host.'],
      expect: { dirs: ['dist', 'build', 'out'].map((d) => path.join(root, d)) } };
  }
  const SINGLE = { c: planCc, cpp: planCc, rust: planRustc, go: planGo, csharp: planCsSingle, java: planJava, kotlin: planKotlin, swift: planSwift, zig: planZig, python: planPython };
  const PROJECT = { cargo: planCargo, cmake: planCmake, dotnet: planDotnet, gomod: planGo, maven: planMaven, gradle: planGradle, zigbuild: planZigBuild, make: planMake, npm: planNpm };
  const KIND_NAMES = { javascript: 'JavaScript', typescript: 'TypeScript', html: 'HTML', css: 'CSS', ruby: 'Ruby', php: 'PHP', lua: 'Lua', bash: 'Bash', powershell: 'PowerShell', perl: 'Perl', r: 'R' };

  /** Work out how to build a project. Returns a plan, { missing: [...] } when tools are missing, or { error }. */
  async function makePlan(o = {}) {
    const det = await compilers();
    const tool = Object.fromEntries(det.tools.map((t) => [t.id, t]));
    const mode = o.mode === 'debug' ? 'debug' : 'release';
    let target = ALL_TARGETS.includes(o.target) && o.target !== HOST ? o.target : 'native';
    let dir, inEnterprise = false;
    if (o.dir) { dir = path.resolve(String(o.dir)); if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { error: 'This project’s folder was not found: ' + dir }; }
    else { if (!o.files || !Object.keys(o.files).length) return { error: 'There are no files to build yet.' }; dir = await syncWorkDir(o.key || o.name, o.files); inEnterprise = true; }
    const rels = await walk(dir);
    let entry = o.entry ? String(o.entry).replace(/\\/g, '/').replace(/^\/+/, '') : null;
    if (entry && !rels.includes(entry)) entry = null;
    let lang = entry ? langFromPath(entry) : null;
    if (lang === 'c' && /\.h$/i.test(entry)) { const ed = dirOf(entry); if (!rels.some((r) => under(r, ed) && /\.c$/i.test(r)) && rels.some((r) => under(r, ed) && /\.(cpp|cc|cxx)$/i.test(r))) lang = 'cpp'; }
    const hit = await detectKind(rels, entry, lang, dir);
    const kind = hit ? hit.kind : entry && SINGLE[lang] ? 'single' : null;
    if (!kind) {
      if (!entry) return { error: o.entry ? `${o.entry} is not in the project folder anymore.` : 'Open the file you want to build (for example main.cpp), then press Build.' };
      if (KIND_NAMES[lang] || /\.(html?|css|json|md)$/i.test(entry)) return { error: `${KIND_NAMES[lang] || 'This file'} runs as it is, so there is nothing to compile. Press Run to try it.` };
      return { error: `Enterprise can’t build ${posix.basename(entry)} into an app. Builds work for C, C++, C#, Rust, Go, Java, Kotlin, Swift, Zig and Python, and for projects with Cargo.toml, CMakeLists.txt, .csproj, go.mod, pom.xml, build.gradle, build.zig, a Makefile or a package.json build script.` };
    }
    const notes = [];
    if (target !== 'native' && !CROSS[kind]) { notes.push('This kind of project can only be built for this computer here, so Enterprise built it for this computer.'); target = 'native'; }
    const root = hit ? hit.root : '';
    const base = entry ? sanitize(posix.basename(entry).replace(/\.[^.]+$/, '')) : '';
    const folder = sanitize(root ? posix.basename(root) : inEnterprise ? o.name : path.basename(dir));
    const name = (o.appName ? sanitize(String(o.appName)) : '') || (base && !GENERIC_NAME.test(base) ? base : folder || base) || 'app';
    const c = { o, tool, mode, target, dir, rels, entry, lang, name, extra: splitArgs(o.flags), root, marker: hit?.marker, kindHit: hit?.kind };
    const p = hit ? await PROJECT[hit.kind](c) : await SINGLE[lang](c);
    if (p.error || p.missing) return { ...p, dir, kind };
    if (target !== 'native' && !(p.targets || ['native']).includes(target)) {
      notes.push(p.crossNote || 'This build can only be made for this computer here.');
      return makePlan({ ...o, target: 'native', _notes: [...(o._notes || []), ...notes] });
    }
    p.notes = [...(o._notes || []), ...notes, ...(p.notes || [])];
    Object.assign(p, { dir, inEnterprise, entry, lang, mode, target, native: target === 'native', name, root, targets: p.targets || ['native'] });
    p.cwd = p.cwd || dir;
    for (const s of p.steps) s.cwd = s.cwd || p.cwd;
    p.runCwd = kind === 'single' ? abs(c, dirOf(entry)) : p.cwd;
    p.targetName = TARGETS.find((t) => t.id === (target === 'native' ? HOST : target))?.name;
    return p;
  }
  const publicPlan = (p) => p && ({
    kind: p.kind, title: p.title, lang: p.lang, tool: p.tool, compiler: p.compiler, mode: p.mode, target: p.target, targetName: p.targetName, native: p.native, targets: p.targets,
    steps: (p.steps || []).map((s) => s.display || show(s.argv)), dir: p.dir, inEnterprise: p.inEnterprise, out: p.outputs?.[0] || null, notes: p.notes || [], portable: p.portable || null, crossNote: p.crossNote || null,
  });
  async function plan(o) { const p = await makePlan(o); return p.error || p.missing ? { error: p.error, missing: p.missing, kind: p.kind } : publicPlan(p); }

  /* ---------- The finished app ---------- */
  function typeOf(f, st) {
    const b = path.basename(f).toLowerCase();
    if (b.endsWith('.jar')) return 'jar';
    if (b.endsWith('.exe')) return 'exe';
    if (b.endsWith('.dll')) return 'dll';
    if (WIN) return 'file';
    if (/\.(so|dylib|a|o|obj|d|rlib|rmeta|pdb|json|txt|sh|py|cmake|ninja|make|log|bin|lib|cfg|ini)$/i.test(b) || b.includes('.so.')) return 'file';
    return st && st.mode & 0o111 ? 'exe' : 'file';
  }
  async function listFiles(dir, depth, skip = []) {
    const out = [];
    const rec = async (d, left) => { let ents; try { ents = await fsp.readdir(d, { withFileTypes: true }); } catch { return; } for (const e of ents) { const f = path.join(d, e.name); if (e.isDirectory()) { if (left > 0 && !skip.includes(e.name) && !e.name.startsWith('.')) await rec(f, left - 1); } else if (e.isFile()) out.push(f); } };
    await rec(dir, depth); return out;
  }
  async function dirSize(d) { let n = 0; for (const f of await listFiles(d, 6)) { try { n += (await fsp.stat(f)).size; } catch { /* gone */ } } return n; }
  async function findArtifact(p, since) {
    const e = p.expect || {}; const stat = async (f) => { try { const s = await fsp.stat(f); return s.isFile() ? s : null; } catch { return null; } };
    const art = (f, st, type) => ({ path: f, rel: path.relative(p.dir, f).split(path.sep).join('/'), name: path.basename(f), size: st.size, mtime: st.mtimeMs, type });
    if (e.file) { const st = await stat(e.file); if (st) return art(e.file, st, e.type || typeOf(e.file, st)); }
    for (const d of e.dirs || []) if (fs.existsSync(d) && fs.statSync(d).isDirectory()) return { path: d, rel: path.relative(p.dir, d).split(path.sep).join('/'), name: path.basename(d), size: await dirSize(d), mtime: Date.now(), type: 'dir' };
    let best = null;
    for (const s of e.search || []) {
      for (const f of await listFiles(s.dir, s.depth || 0, s.skip)) {
        const st = await stat(f); if (!st) continue;
        if (s.newer && st.mtimeMs < since - 2000) continue;
        if (typeOf(f, st) !== s.type) continue;
        if (s.exclude && s.exclude.test(path.basename(f))) continue;
        if (s.name && path.basename(f).replace(/\.(exe|dll)$/i, '') !== s.name) continue;
        if (!best || st.mtimeMs > best.st.mtimeMs) best = { f, st, type: s.type };
      }
      if (best) break;
    }
    return best ? art(best.f, best.st, best.type) : null;
  }
  function runFor(job) {
    const a = job.artifact, p = job.plan; if (!a || !p.native) return null;
    const cwd = p.runCwd && fs.existsSync(p.runCwd) ? p.runCwd : path.dirname(a.path);
    const full = (cmd) => findOnPath(cmd) || cmd;
    let argv = null;
    if (a.type === 'exe') argv = [a.path];
    else if (a.type === 'jar') argv = [full('java'), '-jar', a.path];
    else if (a.type === 'dll') argv = [full('dotnet'), a.path];
    if (!argv) return null;
    // Programs print to a pipe inside Enterprise, where C and C++ hold back their output; stdbuf (Linux) lets it through at once.
    const stdbuf = process.platform === 'linux' && a.type === 'exe' ? findOnPath('stdbuf') : null;
    return { argv, cwd, live: stdbuf ? [stdbuf, '-o0', '-e0', ...argv] : null };
  }
  /** Run the finished app in a terminal window of its own (a real console, for programs that ask for typed input). */
  async function runInTerminal({ id } = {}) {
    const j = jobs.get(id); const r = j?.run; if (!r) return { error: 'There is no app from this build to run.' };
    const tmp = path.join(os.tmpdir(), 'enterprise-run'); await fsp.mkdir(tmp, { recursive: true });
    const quiet = (child) => { child.on('error', () => { }); child.unref(); };
    if (WIN) {
      const bat = path.join(tmp, `run-${id}.bat`); const title = (j.artifact?.name || 'App').replace(/[&|<>^%"!]/g, '');
      await fsp.writeFile(bat, `@echo off\r\ntitle ${title}\r\ncd /d "${r.cwd}"\r\n${r.argv.map((x) => `"${x}"`).join(' ')}\r\necho.\r\necho The app has finished. Press any key to close this window.\r\npause >nul\r\n`);
      quiet(spawn('cmd.exe', ['/d', '/s', '/c', `start "Enterprise" "${bat}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }));
      return { ok: true };
    }
    const script = path.join(tmp, `run-${id}.${MAC ? 'command' : 'sh'}`);
    await fsp.writeFile(script, `#!/bin/sh\ncd ${quoteArg(r.cwd)} || exit 1\n${show(r.argv)}\necho\nprintf 'The app has finished. Press Enter to close this window. '\nread _\n`, { mode: 0o755 });
    if (MAC) { quiet(spawn('open', ['-a', 'Terminal', script], { detached: true, stdio: 'ignore' })); return { ok: true }; }
    const terms = [['x-terminal-emulator', ['-e', script]], ['gnome-terminal', ['--', script]], ['konsole', ['-e', script]], ['xfce4-terminal', ['-x', script]], ['mate-terminal', ['-x', script]], ['tilix', ['-e', script]], ['kitty', [script]], ['alacritty', ['-e', script]], ['wezterm', ['start', '--', script]], ['foot', [script]], ['xterm', ['-e', script]]];
    for (const [t, args] of terms) { const exe = findOnPath(t); if (exe) { quiet(spawn(exe, args, { detached: true, stdio: 'ignore', cwd: r.cwd })); return { ok: true, terminal: t }; } }
    return { error: 'No terminal app was found on this computer. Use Run instead: the app runs inside Enterprise.' };
  }
  const OUT_MANIFEST = (dir) => path.join(dir, 'build', '.enterprise-outputs.json');
  async function recordOutputs(p) {
    if (!p.outputs?.length) return;
    const f = OUT_MANIFEST(p.dir); let list = [];
    try { list = JSON.parse(await fsp.readFile(f, 'utf8')); } catch { /* none yet */ }
    const next = [...new Set([...list, ...p.outputs])];
    await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, JSON.stringify(next));
  }

  /* ---------- Jobs: builds and installs, with output that the app polls ---------- */
  function newJob(kind, title) {
    const id = (kind === 'install' ? 'inst_' : 'build_') + crypto.randomBytes(5).toString('hex');
    const job = { id, kind, title, lines: [], seq: 0, running: true, ok: null, code: null, started: Date.now(), ended: null, progress: null, child: null, stopped: false, texts: [], diagnostics: [], artifact: null, run: null, plan: null };
    jobs.set(id, job);
    const old = [...jobs.values()].filter((j) => !j.running).sort((a, b) => a.started - b.started);
    while (jobs.size > 30 && old.length) jobs.delete(old.shift().id);
    return job;
  }
  const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*\x07/g;
  const say = (job, s, t) => { job.lines.push({ n: ++job.seq, s, t: String(t).replace(ANSI, '').slice(0, 4000) }); if (job.lines.length > 20000) job.lines.splice(0, 2000); };
  function runChild(job, step, env) {
    return new Promise((resolve) => {
      let child; const cwd = step.cwd; let text = ''; let finished = false;
      const end = (code) => { if (finished) return; finished = true; o.end(); e.end(); job.child = null; job.texts.push({ text, cwd }); resolve(code); };
      const splitter = (s) => { let buf = ''; return { push(d) { buf += d; const parts = buf.split(/\r\n|\n|\r/); buf = parts.pop(); for (const l of parts) { say(job, s, l); if (text.length < 4e6) text += l.replace(ANSI, '') + '\n'; } }, end() { if (buf) { say(job, s, buf); text += buf.replace(ANSI, '') + '\n'; buf = ''; } } }; };
      const o = splitter('out'), e = splitter('err');
      try {
        if (step.shell) child = spawn(step.shell, { cwd, env, shell: true, detached: !WIN, windowsHide: true });
        else {
          const [cmd, ...args] = step.argv; const resolved = WIN ? findOnPath(cmd, env[pathKey(env)]) : null;
          child = WIN && resolved && /\.(cmd|bat)$/i.test(resolved) ? spawn(show(step.argv), { cwd, env, shell: true, windowsHide: true }) : spawn(cmd, args, { cwd, env, detached: !WIN, windowsHide: true });
        }
      } catch (err) { say(job, 'err', err.message); end(-1); return; }
      job.child = child;
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (d) => o.push(d)); child.stderr?.on('data', (d) => e.push(d));
      child.on('error', (err) => { say(job, 'err', err.code === 'ENOENT' ? `Could not start ${step.argv?.[0] || 'the command'}. Is it installed?` : err.message); end(-1); });
      child.on('close', (code, signal) => end(code ?? (signal ? -2 : -1)));
    });
  }
  async function runBuild(job) {
    const p = job.plan; const env = buildEnv(p.env);
    say(job, 'sys', `Building ${p.title} · ${p.mode === 'release' ? 'Release' : 'Debug'}${p.native ? '' : ' · for ' + p.targetName}`);
    for (const n of p.notes || []) say(job, 'note', n);
    try {
      for (const r of p.removes || []) await fsp.rm(r, { recursive: true, force: true });
      for (const d of [...(p.mkdirs || []), ...(p.outputs || []).map((o) => path.join(p.dir, ...o.split('/')))]) await fsp.mkdir(d, { recursive: true });
      for (const w of p.writes || []) { await fsp.mkdir(path.dirname(w.path), { recursive: true }); await fsp.writeFile(w.path, w.content); }
      await recordOutputs(p);
    } catch (err) { say(job, 'err', err.message); return finishBuild(job, -1); }
    let code = 0;
    for (const s of p.steps) {
      if (job.stopped) break;
      const where = s.cwd !== p.dir ? `(${path.relative(p.dir, s.cwd).split(path.sep).join('/') || '.'}) ` : '';
      say(job, 'cmd', `${where}$ ${s.display || show(s.argv)}`);
      code = await runChild(job, s, env);
      if (code !== 0) break;
    }
    return finishBuild(job, job.stopped ? -2 : code);
  }
  async function finishBuild(job, code) {
    const p = job.plan;
    let diags = []; const seen = new Set();
    for (const { text, cwd } of job.texts) for (const d of parseDiagnostics(text, { dir: p.dir, cwd })) { const k = [d.file, d.line, d.col, d.severity, d.message].join('|'); if (!seen.has(k)) { seen.add(k); diags.push(d); } }
    if (code === 0) diags = diags.filter((d) => d.severity !== 'error');
    const real = diags.filter((d) => d.severity === 'error' && !d.summary);
    if (real.length) diags = diags.filter((d) => !d.summary);
    if (code > 0 && !diags.some((d) => d.severity === 'error')) {
      const last = job.lines.filter((l) => l.s === 'err' && l.t.trim() && !/^Picked up \w+OPTIONS/.test(l.t)).slice(-3).map((l) => l.t.trim());
      diags.push({ file: null, line: 0, col: 0, severity: 'error', message: last.join(' ') || `The build stopped with exit code ${code}. See the output for details.`, inProject: false });
    }
    job.diagnostics = diags;
    if (code === 0) job.artifact = await findArtifact(p, job.started).catch(() => null);
    job.code = code; job.ok = code === 0; job.ended = Date.now(); job.running = false; job.run = runFor(job);
    const ms = job.ended - job.started; const errs = diags.filter((d) => d.severity === 'error').length; const warns = diags.filter((d) => d.severity === 'warning').length;
    if (code === -2) say(job, 'sys', 'Build stopped.');
    else if (code === 0) say(job, 'ok', `Build succeeded in ${secs(ms)}${warns ? ` with ${warns} warning${warns === 1 ? '' : 's'}` : ''}.` + (job.artifact ? ` The app: ${job.artifact.rel} (${fmtSize(job.artifact.size)})` : p.noArtifact ? '' : ' (Enterprise could not find the app file it made.)'));
    else say(job, 'fail', `Build failed${errs ? ` with ${errs} error${errs === 1 ? '' : 's'}` : ''}${code > 0 ? ` (exit code ${code})` : ''}.`);
    log('[build]', p.title, code === 0 ? 'ok' : 'failed', secs(ms));
  }
  /** Start a build. Returns { id, plan } or { missing } / { error } without starting. */
  async function start(o = {}) {
    const p = await makePlan(o);
    if (p.error || p.missing) return { error: p.error, missing: p.missing, kind: p.kind };
    for (const j of jobs.values()) if (j.kind === 'build' && j.running && j.plan?.dir === p.dir) stop({ id: j.id });
    const job = newJob('build', p.title); job.plan = p;
    runBuild(job).catch((err) => { say(job, 'err', err.message); job.running = false; job.ok = false; job.code = -1; job.ended = Date.now(); });
    return { id: job.id, plan: publicPlan(p) };
  }
  function poll({ id, since = 0 } = {}) {
    const j = jobs.get(id); if (!j) return { error: 'That build is no longer available.' };
    let lines = j.lines.filter((l) => l.n > since); const more = lines.length > 3000; if (more) lines = lines.slice(0, 3000);
    return { id: j.id, kind: j.kind, title: j.title, running: j.running, ok: j.ok, code: j.code, started: j.started, ms: (j.ended || Date.now()) - j.started, seq: j.seq, lines, more, progress: j.progress,
      ...(j.running ? {} : { diagnostics: j.diagnostics, artifact: j.artifact, run: j.run && { argv: j.run.argv, cwd: j.run.cwd, cmd: show(j.run.argv), liveCmd: j.run.live ? show(j.run.live) : null }, version: j.version || null }), plan: publicPlan(j.plan), tool: j.tool || null };
  }
  function stop({ id } = {}) { const j = jobs.get(id); if (!j) return { ok: false }; j.stopped = true; if (j.child) killTree(j.child); return { ok: true }; }

  /** Remove what builds made: Enterprise's own output folders, and the standard output folders of known project kinds. */
  async function clean(o = {}) {
    let dir;
    if (o.dir) dir = path.resolve(String(o.dir)); else if (o.files) dir = await syncWorkDir(o.key || o.name, o.files); else return { error: 'Nothing to clean.' };
    const removed = [];
    const rm = async (f) => { if (!fs.existsSync(f)) return; await fsp.rm(f, { recursive: true, force: true }); removed.push(path.relative(dir, f).split(path.sep).join('/') || '.'); };
    try { for (const rel of JSON.parse(await fsp.readFile(OUT_MANIFEST(dir), 'utf8'))) await rm(safeJoin(dir, rel)); } catch { /* none */ }
    await fsp.rm(OUT_MANIFEST(dir), { force: true });
    const rels = await walk(dir); const entry = o.entry && rels.includes(o.entry) ? o.entry : null;
    const hit = await detectKind(rels, entry, entry ? langFromPath(entry) : null, dir);
    if (hit) {
      const root = path.join(dir, ...hit.root.split('/').filter(Boolean));
      const extra = { cargo: ['target'], maven: ['target'], gradle: ['build'], zigbuild: ['zig-out', '.zig-cache'] }[hit.kind] || [];
      for (const d of extra) await rm(path.join(root, d));
      if (hit.kind === 'dotnet') for (const r of rels.filter((x) => under(x, hit.root) && /\.(cs|fs|vb)proj$/i.test(x))) { await rm(path.join(dir, ...dirOf(r).split('/').filter(Boolean), 'bin')); await rm(path.join(dir, ...dirOf(r).split('/').filter(Boolean), 'obj')); }
    }
    try { const b = path.join(dir, 'build'); if (fs.existsSync(b) && !(await fsp.readdir(b)).length) await fsp.rmdir(b); } catch { /* keep */ }
    return { removed };
  }
  /** Copy a finished app to the Downloads folder (used when there is no save dialog). */
  async function exportArtifact({ id } = {}) {
    const a = jobs.get(id)?.artifact; if (!a || a.type === 'dir') return { error: 'There is no finished app to copy.' };
    let dl = path.join(os.homedir(), 'Downloads'); if (!fs.existsSync(dl)) dl = os.homedir();
    const ext = path.extname(a.name); const base = a.name.slice(0, a.name.length - ext.length);
    let to = path.join(dl, a.name); for (let i = 2; fs.existsSync(to); i++) to = path.join(dl, `${base} (${i})${ext}`);
    await fsp.copyFile(a.path, to); try { await fsp.chmod(to, (await fsp.stat(a.path)).mode); } catch { /* Windows */ }
    return { path: to };
  }

  /* ---------- Installing compilers for Enterprise ---------- */
  async function getText(url) {
    const curl = findOnPath('curl');
    if (curl) {
      const r = await capture([curl, '-fsSL', '--retry', '2', '--connect-timeout', '30', url], { timeout: 180000, cap: 64 * 1024 * 1024 });
      if (r.code !== 0) throw new Error(`Could not reach ${new URL(url).host}: ${(r.stderr || '').trim().split('\n').pop() || 'error ' + r.code}`);
      return r.stdout;
    }
    const res = await fetch(url, { headers: { 'user-agent': 'Enterprise' } });
    if (!res.ok) throw new Error(`Could not reach ${new URL(url).host} (HTTP ${res.status})`);
    return res.text();
  }
  async function download(job, url, dest, { size = 0, label = 'Downloading' } = {}) {
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    job.progress = { label, received: 0, total: size, unit: 'bytes' };
    const timer = setInterval(() => { try { job.progress.received = fs.statSync(dest).size; } catch { /* not yet */ } }, 300);
    try {
      const curl = findOnPath('curl');
      if (curl) {
        const code = await runChild(job, { argv: [curl, '-fL', '--retry', '2', '--connect-timeout', '30', '-sS', '-o', dest, url], cwd: path.dirname(dest) }, process.env);
        if (job.stopped) throw new Error('Stopped.');
        if (code !== 0) throw new Error(`The download from ${new URL(url).host} failed.`);
      } else {
        const res = await fetch(url, { headers: { 'user-agent': 'Enterprise' } }); if (!res.ok) throw new Error(`The download from ${new URL(url).host} failed (HTTP ${res.status}).`);
        job.progress.total = +res.headers.get('content-length') || size;
        const { Readable } = await import('node:stream'); const { pipeline } = await import('node:stream/promises');
        await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(dest));
      }
    } finally { clearInterval(timer); }
    job.progress.received = (await fsp.stat(dest)).size;
  }
  async function verify(file, want) {
    const got = await sha256File(file);
    if (got.toLowerCase() !== String(want).toLowerCase()) throw new Error('The download was damaged (its checksum does not match the published one). Please try again.');
  }
  /** Unpack a zip into a folder. map(name) gives the path inside the folder, or null to skip the file. */
  async function unzipTo(job, file, dest, map, onFile) {
    const z = readZip(await fsp.readFile(file));
    const items = z.entries.map((e) => ({ e, rel: e.dir ? null : map(e.name) }));
    const todo = items.filter((x) => x.rel || onFile);
    let done = 0; job.progress = { label: 'Unpacking', received: 0, total: todo.length, unit: 'files' };
    await pool(todo, 12, async ({ e, rel }) => {
      const buf = e.dir ? Buffer.alloc(0) : await z.data(e);
      if (onFile) onFile(e, buf);
      if (rel) {
        const out = safeJoin(dest, rel); await fsp.mkdir(path.dirname(out), { recursive: true });
        if (!WIN && (e.mode & 0o170000) === 0o120000) { await fsp.rm(out, { force: true }); await fsp.symlink(buf.toString('utf8'), out); }
        else await fsp.writeFile(out, buf, { mode: e.mode & 0o111 ? 0o755 : 0o644 });
      }
      job.progress.received = ++done;
    }, () => job.stopped);
    return z;
  }
  async function swapInto(tmp, dest) { await fsp.rm(dest, { recursive: true, force: true }); await fsp.mkdir(path.dirname(dest), { recursive: true }); await fsp.rename(tmp, dest); }
  const tmpDir = async () => { await fsp.mkdir(T, { recursive: true }); return fsp.mkdtemp(path.join(T, '.tmp-')); };
  function pickWheel(urls) {
    const a = process.arch; const tagsOf = (u) => u.filename.slice(0, -4).split('-').pop().split('.');
    const ok = (tags) => tags.some((t) => (WIN ? t === (a === 'arm64' ? 'win_arm64' : 'win_amd64') : MAC ? t.startsWith('macosx_') && (t.endsWith(a === 'arm64' ? '_arm64' : '_x86_64') || t.endsWith('_universal2')) : t.startsWith('manylinux') && t.endsWith(a === 'arm64' ? '_aarch64' : '_x86_64')));
    const list = urls.filter((u) => u.packagetype === 'bdist_wheel' && u.filename.endsWith('.whl') && ok(tagsOf(u)));
    list.sort((x, y) => Number(tagsOf(x).some((t) => t.endsWith('_universal2'))) - Number(tagsOf(y).some((t) => t.endsWith('_universal2'))));
    return list[0] || null;
  }
  const WHEELS = {
    zig: { pkg: 'ziglang', dest: 'zig', map: (n) => (n.startsWith('ziglang/') && !/^ziglang\/[^/]+\.py$/.test(n) ? n.slice(8) : null), check: ['zig', 'version'] },
    cmake: { pkg: 'cmake', dest: 'cmake', map: (n) => (n.startsWith('cmake/data/') ? n.slice(11) : null), check: ['cmake', '--version'] },
    ninja: { pkg: 'ninja', dest: 'ninja', map: (n) => { const m = n.match(/^ninja-[^/]+\.data\/scripts\/(ninja(?:\.exe)?)$/); return m ? 'bin/' + m[1] : null; }, check: ['ninja', '--version'] },
  };
  async function installWheel(job, spec) {
    say(job, 'sys', `Looking up the latest ${spec.pkg} on PyPI…`);
    const meta = JSON.parse(await getText(`https://pypi.org/pypi/${spec.pkg}/json`));
    const w = pickWheel(meta.urls || []); if (!w) throw new Error(`${tName(job.tool)} is not available for this kind of computer.`);
    say(job, 'sys', `Downloading ${spec.pkg} ${meta.info.version} (${fmtSize(w.size)})…`);
    const tmp = await tmpDir();
    try {
      const file = path.join(tmp, w.filename);
      await download(job, w.url, file, { size: w.size });
      await verify(file, w.digests.sha256); say(job, 'sys', 'Checksum OK. Unpacking…');
      const out = path.join(tmp, 'out'); await unzipTo(job, file, out, spec.map);
      await swapInto(out, path.join(T, spec.dest));
      job.version = meta.info.version;
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => { }); }
  }
  /** Go's own zip hash ("h1:"), as the Go checksum database records it. */
  function goDirHash(hashes) {
    const h = crypto.createHash('sha256');
    for (const n of [...hashes.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) h.update(`${hashes.get(n)}  ${n}\n`);
    return 'h1:' + h.digest('base64');
  }
  async function installGo(job) {
    const goos = WIN ? 'windows' : MAC ? 'darwin' : 'linux'; const goarch = process.arch === 'arm64' ? 'arm64' : 'amd64'; const plat = `${goos}-${goarch}`;
    say(job, 'sys', 'Looking up the latest Go release…');
    const list = (await getText('https://proxy.golang.org/golang.org/toolchain/@v/list')).split(/\s+/).filter(Boolean);
    const best = list.map((v) => ({ v, m: v.match(/^v0\.0\.1-go(\d+)\.(\d+)(?:\.(\d+))?\.(\S+)$/) })).filter((x) => x.m && x.m[4] === plat)
      .map((x) => ({ v: x.v, n: [+x.m[1], +x.m[2], +(x.m[3] || 0)] })).sort((a, b) => b.n[0] - a.n[0] || b.n[1] - a.n[1] || b.n[2] - a.n[2])[0];
    if (!best) throw new Error('Go is not available for this kind of computer.');
    let lookup;
    try { lookup = await getText(`https://sum.golang.org/lookup/golang.org/toolchain@${best.v}`); } catch (e) { throw new Error(`Could not check Go against the Go checksum database (sum.golang.org), so it was not installed. ${e.message}`); }
    const want = lookup.split('\n').map((l) => l.trim().split(' ')).find((p) => p[0] === 'golang.org/toolchain' && p[1] === best.v)?.[2];
    if (!want) throw new Error('Could not get the checksum for Go.');
    say(job, 'sys', `Downloading Go ${best.n.join('.')}…`);
    const tmp = await tmpDir();
    try {
      const file = path.join(tmp, 'go.zip'); await download(job, `https://proxy.golang.org/golang.org/toolchain/@v/${best.v}.zip`, file);
      const out = await unpackGo(job, file, best.v, want, tmp);
      await swapInto(out, path.join(T, 'go'));
      job.version = best.n.join('.');
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => { }); }
  }
  async function unpackGo(job, file, ver, want, tmp) {
    const prefix = `golang.org/toolchain@${ver}/`; const hashes = new Map(); const out = path.join(tmp, 'out');
    await unzipTo(job, file, out, (n) => (n.startsWith(prefix) ? n.slice(prefix.length) : null), (e, buf) => hashes.set(e.name, crypto.createHash('sha256').update(buf).digest('hex')));
    if (goDirHash(hashes) !== want) throw new Error('The Go download was damaged (its checksum does not match the Go checksum database). Please try again.');
    say(job, 'sys', 'Checksum OK.');
    if (!WIN) for (const d of ['bin', ...(await fsp.readdir(path.join(out, 'pkg', 'tool')).catch(() => [])).map((x) => path.join('pkg', 'tool', x))]) for (const f of await fsp.readdir(path.join(out, d)).catch(() => [])) await fsp.chmod(path.join(out, d, f), 0o755).catch(() => { });
    return out;
  }
  /** The latest Java 21 (Eclipse Temurin) for this computer: from Adoptium's API, or its GitHub releases. */
  async function findJdk() {
    const osName = WIN ? 'windows' : MAC ? 'mac' : 'linux'; const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
    try {
      const list = JSON.parse(await getText(`https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=${arch}&image_type=jdk&os=${osName}&vendor=eclipse`));
      const it = (Array.isArray(list) ? list : []).find((x) => x.binary?.package?.link && /\.(tar\.gz|zip)$/.test(x.binary.package.name));
      if (it) return { name: it.binary.package.name, url: it.binary.package.link, size: it.binary.package.size, sha256: it.binary.package.checksum, version: it.version?.openjdk_version || it.release_name };
    } catch { /* try GitHub next */ }
    const rel = JSON.parse(await getText('https://api.github.com/repos/adoptium/temurin21-binaries/releases/latest'));
    const re = new RegExp(`^OpenJDK21U-jdk_${arch}_${osName}_hotspot_[\\w.]+\\.(tar\\.gz|zip)$`);
    const asset = (rel.assets || []).find((a) => re.test(a.name)); if (!asset) throw new Error('Java is not available for this kind of computer.');
    const shaAsset = rel.assets.find((a) => a.name === asset.name + '.sha256.txt');
    const sha256 = shaAsset ? (await getText(shaAsset.browser_download_url)).trim().split(/\s+/)[0] : String(asset.digest || '').replace(/^sha256:/, '');
    return { name: asset.name, url: asset.browser_download_url, size: asset.size, sha256, version: String(rel.name || '').replace(/^jdk-/, '') };
  }
  async function installJdk(job) {
    say(job, 'sys', 'Looking up the latest Java 21 (Eclipse Temurin)…');
    const jdk = await findJdk();
    if (!/^[0-9a-f]{64}$/i.test(jdk.sha256 || '')) throw new Error('Could not get the checksum for Java.');
    say(job, 'sys', `Downloading Java ${jdk.version} (${fmtSize(jdk.size || 0)})…`);
    const tmp = await tmpDir();
    try {
      const file = path.join(tmp, jdk.name); await download(job, jdk.url, file, { size: jdk.size });
      await verify(file, jdk.sha256); say(job, 'sys', 'Checksum OK. Unpacking…');
      await swapInto(await unpackJdk(job, file, tmp), path.join(T, 'jdk'));
      job.version = jdk.version;
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => { }); }
  }
  async function unpackJdk(job, file, tmp) {
    const out = path.join(tmp, 'out');
    if (file.endsWith('.zip')) { await unzipTo(job, file, out, (n) => n.split('/').slice(1).join('/') || null); return out; }
    const x = path.join(tmp, 'x'); await fsp.mkdir(x, { recursive: true });
    job.progress = { label: 'Unpacking', received: 0, total: 0, unit: 'files' };
    const code = await runChild(job, { argv: ['tar', '-xzf', file, '-C', x], cwd: tmp }, process.env); if (code !== 0) throw new Error('Could not unpack Java.');
    const top = (await fsp.readdir(x)).find((n) => !n.startsWith('.')); if (!top) throw new Error('The Java download was empty.');
    const home = MAC && fs.existsSync(path.join(x, top, 'Contents', 'Home')) ? path.join(x, top, 'Contents', 'Home') : path.join(x, top);
    await fsp.rename(home, out);
    return out;
  }
  async function installRust(job) {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    const triple = WIN ? `${arch}-pc-windows-msvc` : MAC ? `${arch}-apple-darwin` : `${arch}-unknown-linux-gnu`;
    const url = `https://static.rust-lang.org/rustup/dist/${triple}/rustup-init${EXE}`;
    say(job, 'sys', 'Downloading the Rust installer (rustup)…');
    const want = (await getText(url + '.sha256')).trim().split(/\s+/)[0];
    const dir = path.join(T, 'rust'); const init = path.join(dir, 'rustup-init' + EXE);
    await download(job, url, init); await verify(init, want); await fsp.chmod(init, 0o755).catch(() => { });
    const det = await compilers();
    const host = WIN && arch === 'x86_64' && !det.tools.find((t) => t.id === 'msvc')?.available ? 'x86_64-pc-windows-gnu' : null;
    say(job, 'sys', 'Installing Rust. This downloads about 150 MB and takes a few minutes…'); job.progress = { label: 'Installing', received: 0, total: 0 };
    const env = { ...process.env, RUSTUP_HOME: path.join(dir, 'rustup'), CARGO_HOME: path.join(dir, 'cargo'), RUSTUP_INIT_SKIP_PATH_CHECK: 'yes' };
    const code = await runChild(job, { argv: [init, '-y', '--no-modify-path', '--profile', 'minimal', '--default-toolchain', 'stable', ...(host ? ['--default-host', host] : [])], cwd: dir }, env);
    await fsp.rm(init, { force: true }).catch(() => { });
    if (job.stopped) throw new Error('Stopped.');
    if (code !== 0) throw new Error('The Rust installer stopped with an error (see above).');
    say(job, 'note', 'Enterprise finds this Rust by itself, so you can skip the PATH advice above. To use it in your own terminal too, follow that advice.');
  }
  async function installPyinstaller(job) {
    const det = await compilers(); const py = det.tools.find((t) => t.id === 'python');
    if (!py?.available) throw new Error('Install Python first (see Python in this list), then try again.');
    const venv = venvDir(); await fsp.rm(path.join(T, 'pyinstaller'), { recursive: true, force: true }); await fsp.mkdir(path.dirname(venv), { recursive: true });
    say(job, 'sys', 'Making a private Python environment for PyInstaller (it can still see your installed Python packages)…'); job.progress = { label: 'Installing', received: 0, total: 0 };
    let code = await runChild(job, { argv: [...py.argv, '-m', 'venv', '--system-site-packages', venv], cwd: T }, buildEnv());
    if (code !== 0) throw new Error(MAC || WIN ? 'Could not make the Python environment (see above).' : 'Could not make the Python environment. On Ubuntu or Debian, install python3-venv first: sudo apt install python3-venv');
    say(job, 'sys', 'Installing PyInstaller from PyPI…');
    code = await runChild(job, { argv: [venvPython(), '-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '--progress-bar', 'off', '--upgrade', 'pyinstaller'], cwd: T }, buildEnv());
    if (job.stopped) throw new Error('Stopped.');
    if (code !== 0) throw new Error('pip could not install PyInstaller (see above).');
  }
  const INSTALLERS = { zig: (j) => installWheel(j, WHEELS.zig), cmake: (j) => installWheel(j, WHEELS.cmake), ninja: (j) => installWheel(j, WHEELS.ninja), go: installGo, jdk: installJdk, rust: installRust, pyinstaller: installPyinstaller };
  const MANAGED_DIR = { zig: 'zig', cmake: 'cmake', ninja: 'ninja', go: 'go', jdk: 'jdk', rust: 'rust', pyinstaller: 'pyinstaller' };
  /** Install a compiler into Enterprise's own folder. Returns { id } of a job to poll. */
  async function install({ id } = {}) {
    if (!INSTALLERS[id] || !canManage(id)) return { error: `Enterprise can’t install ${tName(id)} by itself on this computer. Use the install steps shown instead.` };
    const running = [...jobs.values()].find((j) => j.kind === 'install' && j.running && j.tool === id); if (running) return { id: running.id };
    const job = newJob('install', `Installing ${tName(id)}`); job.tool = id;
    say(job, 'sys', `Installing ${tName(id)} for Enterprise into ${path.join(T, MANAGED_DIR[id])} (no admin rights needed).`);
    (async () => {
      try {
        await INSTALLERS[id](job);
        toolsChanged();
        const det = await compilers({ refresh: true }); const t = det.tools.find((x) => x.id === id);
        if (!t?.available) throw new Error('It was installed, but Enterprise could not start it. See the output above.');
        job.version = job.version || t.version; job.ok = true; job.code = 0;
        say(job, 'ok', `${tName(id)}${job.version ? ' ' + job.version : ''} is ready.`);
      } catch (err) { job.ok = false; job.code = -1; say(job, 'fail', err.message || String(err)); }
      finally { job.running = false; job.ended = Date.now(); job.progress = null; log('[build] install', id, job.ok ? 'ok' : 'failed'); }
    })();
    return { id: job.id };
  }
  /** Remove a compiler that Enterprise installed. */
  async function uninstall({ id } = {}) {
    if (!MANAGED_DIR[id]) return { error: 'Unknown tool.' };
    if ([...jobs.values()].some((j) => j.running && (j.tool === id || j.plan?.tool === id))) return { error: 'It is in use right now. Try again when the build or install finishes.' };
    await fsp.rm(path.join(T, MANAGED_DIR[id]), { recursive: true, force: true });
    if (id === 'rust') { delete process.env.RUSTUP_HOME; delete process.env.CARGO_HOME; }
    if (id === 'jdk' && process.env.JAVA_HOME === path.join(T, 'jdk')) delete process.env.JAVA_HOME;
    toolsChanged(); return { ok: true };
  }
  function close() { for (const j of jobs.values()) if (j.running) stop({ id: j.id }); }

  return { compilers, plan, start, poll, stop, clean, install, uninstall, exportArtifact, runInTerminal, close, toolchainsDir: T, buildsDir: B, _test: { makePlan, unpackGo, unpackJdk, goDirHash, newJob } };
}
