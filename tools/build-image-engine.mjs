// Builds Enterprise Image AI's engine, the sd-server program from stable-diffusion.cpp (MIT licence), for this
// computer, into engines/sd/<platform>-<arch>/. The desktop app runs it from there when you work from source, and
// electron-builder puts it in the installers (as resources/image-engine). The GitHub build makes one for each
// platform (.github/workflows/image-engine.yml), so you only need this to make pictures from a source checkout.
//
//   node tools/build-image-engine.mjs           graphics card support: Metal on macOS, Vulkan elsewhere if the
//                                                Vulkan SDK is installed (https://vulkan.lunarg.com), else none
//   node tools/build-image-engine.mjs --cpu     no graphics card support (the processor only)
//   node tools/build-image-engine.mjs --check   only check that a built engine starts
//
// Needs git, CMake 3.18 or newer and a C++17 compiler: Visual Studio 2022 with C++ on Windows (run it from a
// "Developer PowerShell"), the Xcode command line tools on macOS, gcc or clang on Linux. Ninja is used if present.
//
// The engine is pinned to one stable-diffusion.cpp commit (SD_COMMIT below), so every build makes the same program.
// On Windows and Linux the build carries every processor variant (ggml picks the fastest one at run time) and the
// graphics card part is loaded only if this computer has a working driver, so one build runs everywhere.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SD_REPO = 'https://github.com/leejet/stable-diffusion.cpp.git';
export const SD_COMMIT = '400a53052b71177602590abfb33f8a39829d7d0a';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes('--' + name);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 && args[i + 1] ? args[i + 1] : def; };

const plat = { win32: 'win', darwin: 'mac', linux: 'linux' }[process.platform];
if (!plat) fail(`This platform (${process.platform}) is not supported.`);
const win = plat === 'win', mac = plat === 'mac', linux = plat === 'linux';
const arch = opt('arch', process.arch);
// macOS gets one program for both Apple silicon and Intel Macs (two builds joined with lipo).
const universal = mac && !flag('single-arch');
const id = opt('target', universal ? 'mac-universal' : `${plat}-${arch}`);
const out = path.resolve(opt('out', path.join(root, 'engines', 'sd', id)));
const src = path.resolve(opt('src', path.join(root, 'engines', 'src', 'stable-diffusion.cpp')));
const buildRoot = path.resolve(opt('build-dir', path.join(root, 'engines', 'build', id)));
const jobs = opt('jobs', String(Math.max(1, os.availableParallelism?.() || os.cpus().length)));
const EXE = win ? 'sd-server.exe' : 'sd-server';

if (flag('check')) { check(); process.exit(0); }

const backend = opt('backend', flag('cpu') ? 'cpu' : mac ? 'metal' : hasVulkanSdk() ? 'vulkan' : 'cpu');
if (!['cpu', 'vulkan', 'metal'].includes(backend)) fail('--backend must be cpu, vulkan or metal.');
if (backend === 'metal' && !mac) fail('Metal is only on macOS.');
if (!mac && backend === 'cpu' && !flag('cpu')) console.log('No Vulkan SDK found (VULKAN_SDK or glslc), so this engine uses only the processor. Install the Vulkan SDK for graphics card support.');

const t0 = Date.now();
need('git', ['--version']);
need('cmake', ['--version']);
const ninja = run('ninja', ['--version'], { quiet: true, allowFail: true }).status === 0;
getSource();

let built;
if (universal) {
  const a = build('arm64'), b = build('x86_64');
  built = { dir: a.dir, files: [] };
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  run('lipo', ['-create', path.join(a.dir, EXE), path.join(b.dir, EXE), '-output', path.join(out, EXE)]);
} else {
  built = build(arch);
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  for (const f of built.files) fs.copyFileSync(path.join(built.dir, f), path.join(out, f)); // follows links
}
if (!win) fs.chmodSync(path.join(out, EXE), 0o755);
if (win) copyMsvcRuntime();
if (linux) copyLinuxRuntime();
writeLicenses();
fs.writeFileSync(path.join(out, 'engine.json'), JSON.stringify({
  engine: 'stable-diffusion.cpp sd-server', repo: SD_REPO, commit: SD_COMMIT, backend, platform: id, built: new Date().toISOString(),
}, null, 2) + '\n');
check();
console.log(`Image engine ready in ${path.relative(root, out) || out} (${backend}, ${(dirBytes(out) / 1e6).toFixed(0)} MB, ${Math.round((Date.now() - t0) / 1000)} s).`);

// ---------------------------------------------------------------------------------------------------------------

function getSource() {
  if (!fs.existsSync(path.join(src, '.git'))) {
    fs.mkdirSync(src, { recursive: true });
    run('git', ['init', '-q', src]);
    run('git', ['-C', src, 'remote', 'add', 'origin', SD_REPO]);
  }
  const head = run('git', ['-C', src, 'rev-parse', 'HEAD'], { quiet: true, allowFail: true }).stdout?.trim();
  if (head !== SD_COMMIT) {
    console.log(`Getting stable-diffusion.cpp ${SD_COMMIT.slice(0, 10)}…`);
    run('git', ['-C', src, 'fetch', '-q', '--depth', '1', 'origin', SD_COMMIT]);
    run('git', ['-C', src, 'checkout', '-q', '--detach', SD_COMMIT]);
  }
  // Only ggml is needed: the web page, WebP/WebM, Opus and CUDA parts are switched off below.
  const sub = ['-C', src, '-c', 'protocol.version=2', 'submodule', 'update', '--init', '--depth', '1', 'ggml'];
  if (run('git', sub, { allowFail: true }).status !== 0) run('git', ['-C', src, 'submodule', 'update', '--init', 'ggml']);
}

function build(a) {
  const dir = universal ? path.join(buildRoot, a) : buildRoot;
  const cfg = [
    '-S', src, '-B', dir, '-DCMAKE_BUILD_TYPE=Release',
    '-DSD_WEBP=OFF', '-DSD_WEBM=OFF', '-DSD_OPENSSL=OFF', '-DSD_SERVER_BUILD_FRONTEND=OFF', '-DGGML_NATIVE=OFF',
  ];
  if (ninja) cfg.push('-G', 'Ninja');
  if (win || linux) {
    // Shared libraries, so ggml can load the best processor variant and the graphics card part at run time.
    cfg.push('-DSD_BUILD_SHARED_LIBS=ON', '-DSD_BUILD_SHARED_GGML_LIB=ON', '-DGGML_BACKEND_DL=ON', '-DGGML_CPU_ALL_VARIANTS=ON');
  }
  if (linux) cfg.push('-DCMAKE_BUILD_WITH_INSTALL_RPATH=ON', '-DCMAKE_INSTALL_RPATH=$ORIGIN', '-DCMAKE_PLATFORM_NO_VERSIONED_SONAME=ON');
  if (win && ninja) cfg.push('-DCMAKE_C_COMPILER=cl', '-DCMAKE_CXX_COMPILER=cl');
  // Visual C++'s usual flags plus /bigobj. /EHs, not /EHsc: ggml's C functions can pass C++ exceptions on (as
  // stable-diffusion.cpp sets for its own library). Setting CMAKE_CXX_FLAGS replaces the defaults, so all are given.
  if (win) cfg.push('-DCMAKE_CXX_FLAGS=/DWIN32 /D_WINDOWS /GR /EHs /bigobj');
  // stable-diffusion.cpp's own Vulkan kernels link its library straight to the Vulkan loader (vulkan-1.dll). On a
  // computer without a Vulkan driver the engine would then not start at all, so the loader is loaded only when
  // first used: those kernels run only with a Vulkan graphics card, and without one the engine uses the processor.
  // (Not the module linker flags: ggml's Vulkan part must keep failing to load when there is no loader.)
  if (win && backend === 'vulkan') {
    const delay = `/machine:${arch === 'arm64' ? 'ARM64' : 'x64'} /DELAYLOAD:vulkan-1.dll delayimp.lib`;
    cfg.push(`-DCMAKE_SHARED_LINKER_FLAGS=${delay}`, `-DCMAKE_EXE_LINKER_FLAGS=${delay}`);
  }
  if (linux && a === 'arm64') armSmeVariants();
  if (backend === 'vulkan') cfg.push('-DSD_VULKAN=ON');
  if (backend === 'metal') cfg.push('-DSD_METAL=ON');
  if (mac) {
    cfg.push(`-DCMAKE_OSX_ARCHITECTURES=${a === 'x64' ? 'x86_64' : a}`, '-DCMAKE_OSX_DEPLOYMENT_TARGET=12.0');
    // Every Intel Mac that runs macOS 12 or newer has AVX2, FMA and F16C.
    if (a === 'x86_64' || a === 'x64') cfg.push('-DGGML_AVX=ON', '-DGGML_AVX2=ON', '-DGGML_FMA=ON', '-DGGML_F16C=ON');
  }
  console.log(`Configuring the engine (${backend}${universal ? ', ' + a : ''})…`);
  run('cmake', cfg);
  console.log('Building (this takes a while the first time)…');
  // On Windows and Linux everything is built: the processor variants and the graphics card part are separate files.
  run('cmake', ['--build', dir, '--config', 'Release', '-j', jobs, ...(mac ? ['--target', 'sd-server'] : [])]);
  const bin = [path.join(dir, 'bin', 'Release'), path.join(dir, 'bin')].find((d) => fs.existsSync(path.join(d, EXE)));
  if (!bin) fail(`The build finished but ${EXE} is missing.`);
  const files = fs.readdirSync(bin).filter((f) => f === EXE || (win ? /\.dll$/i.test(f) : linux ? /\.so$/.test(f) : false));
  return { dir: bin, files };
}

// ggml's two Armv9.2 processor variants (SME) need GCC 14 or a recent clang. With an older compiler, such as
// Ubuntu 22.04's GCC 11 (built there so the engine runs on Linux systems from 2022 on), they are left out: those
// processors then use the Armv8.6 variant.
function armSmeVariants() {
  run('git', ['-C', path.join(src, 'ggml'), 'checkout', '-q', '--', 'src/CMakeLists.txt'], { quiet: true, allowFail: true });
  const probe = spawnSync(process.env.CC || 'cc', ['-march=armv9.2-a+dotprod+fp16+sve+i8mm+sme', '-x', 'c', '-c', '-', '-o', os.devNull], { input: 'int x;\n', encoding: 'utf8' });
  if (probe.status === 0) return;
  const file = path.join(src, 'ggml', 'src', 'CMakeLists.txt');
  const text = fs.readFileSync(file, 'utf8');
  const cut = text.replace(/^(\s*)(ggml_add_cpu_backend_variant\(armv9\.2_\d[^\n]*)$/gm, '$1# $2  # left out: this compiler does not support SME');
  if (cut === text) return;
  fs.writeFileSync(file, cut);
  console.log('This compiler does not support Armv9.2 SME, so those two processor variants are left out (those processors use the Armv8.6 variant).');
}

// Microsoft's C++ runtime and OpenMP DLLs go next to the engine (Microsoft allows these app-local copies), so it
// also runs on computers that don't have the Visual C++ Redistributable installed.
function copyMsvcRuntime() {
  const redist = process.env.VCToolsRedistDir;
  if (!redist || !fs.existsSync(redist)) {
    console.log('VCToolsRedistDir is not set (run this from a Developer PowerShell), so the Visual C++ runtime was not copied: computers without the Visual C++ Redistributable could not run this engine.');
    return;
  }
  const base = path.join(redist, arch === 'arm64' ? 'arm64' : 'x64');
  let n = 0;
  for (const sub of fs.existsSync(base) ? fs.readdirSync(base) : []) {
    if (!/^Microsoft\.VC\d+\.(CRT|OpenMP)$/i.test(sub)) continue;
    for (const f of fs.readdirSync(path.join(base, sub))) {
      if (/\.dll$/i.test(f)) { fs.copyFileSync(path.join(base, sub, f), path.join(out, f)); n++; }
    }
  }
  console.log(n ? `Copied ${n} Visual C++ runtime files next to the engine.` : `No Visual C++ runtime files found in ${base}.`);
}

// GCC's OpenMP library (libgomp) is not on every Linux system, so a copy goes next to the engine when the engine
// uses it. The GCC Runtime Library Exception allows this; its notice goes in licenses/.
function copyLinuxRuntime() {
  const uses = (lib) => fs.readdirSync(out).some((f) => (f === EXE || f.endsWith('.so')) && fs.readFileSync(path.join(out, f)).includes(lib));
  for (const lib of ['libgomp.so.1']) {
    if (!uses(lib)) continue;
    const r = run(process.env.CC || 'cc', ['-print-file-name=' + lib], { quiet: true, allowFail: true });
    const p = r.status === 0 ? r.stdout.trim() : '';
    if (!p || !path.isAbsolute(p) || !fs.existsSync(p)) { console.log(`${lib} was not found, so the engine needs it installed (package libgomp1).`); continue; }
    fs.copyFileSync(p, path.join(out, lib)); // follows the link to the library itself
    console.log(`Copied ${lib} next to the engine.`);
  }
}

function writeLicenses() {
  const lic = path.join(out, 'licenses');
  fs.mkdirSync(lic, { recursive: true });
  const copy = (from, to) => { const p = path.join(src, from); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(lic, to)); };
  copy('LICENSE', 'stable-diffusion.cpp.txt');
  copy('ggml/LICENSE', 'ggml.txt');
  copy('thirdparty/oniguruma/COPYING', 'oniguruma.txt');
  copy('thirdparty/utf8proc/LICENSE.md', 'utf8proc.txt');
  copy('thirdparty/LICENSE.darts_clone.txt', 'darts-clone.txt');
  // Header-only libraries carry their licence at the top of the file: keep that comment as it is.
  const heads = [['httplib.h', 'cpp-httplib'], ['json.hpp', 'nlohmann-json'], ['miniz.h', 'miniz'], ['zip.h', 'kuba-zip'],
    ['stb_image.h', 'stb_image'], ['stb_image_write.h', 'stb_image_write'], ['stb_image_resize.h', 'stb_image_resize']];
  const parts = [];
  for (const [file, name] of heads) {
    const p = path.join(src, 'thirdparty', file);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    // stb and miniz keep the licence in a comment near the end; the others at the top of the file.
    const phrase = ['This software is available under 2 licenses', 'This is free and unencumbered software released into the public domain'].find((x) => text.includes(x));
    let block;
    if (phrase) { const i = text.indexOf(phrase); block = text.slice(text.lastIndexOf('/*', i), text.indexOf('*/', i) + 2); }
    else block = text.slice(0, text.search(/\n\s*#|\n\s*(namespace|extern|typedef)\b/) + 1);
    parts.push(`==== ${name} (thirdparty/${file}) ====\n${block.trim()}\n`);
  }
  fs.writeFileSync(path.join(lic, 'header-libraries.txt'), parts.join('\n'));
  if (fs.existsSync(path.join(out, 'libgomp.so.1'))) {
    const doc = ['/usr/share/doc/libgomp1/copyright', '/usr/share/licenses/libgomp/COPYING.RUNTIME'].find((f) => fs.existsSync(f));
    fs.writeFileSync(path.join(lic, 'libgomp.txt'), 'libgomp.so.1 is the OpenMP runtime library of GCC (https://gcc.gnu.org), under the GNU General Public\n'
      + 'License version 3 with the GCC Runtime Library Exception 3.1 (https://www.gnu.org/licenses/gcc-exception-3.1.html).\n'
      + (doc ? `\n==== ${doc} ====\n${fs.readFileSync(doc, 'utf8')}` : ''));
  }
}

function check() {
  const exe = path.join(out, EXE);
  if (!fs.existsSync(exe)) fail(`No engine in ${out}. Run node tools/build-image-engine.mjs first.`);
  // --list-devices loads the backends (processor variants, graphics cards) and exits, without a model.
  const r = spawnSync(exe, ['--list-devices'], { cwd: out, encoding: 'utf8', timeout: 60000, env: { ...process.env, ...(linux ? { LD_LIBRARY_PATH: out } : {}) } });
  if (r.status !== 0) fail(`The engine did not start (exit ${r.status ?? r.signal}).\n${(r.stderr || '').slice(-2000)}${r.error ? '\n' + r.error.message : ''}`);
  const devices = (r.stdout || '').trim().split('\n').filter((l) => l.includes('\t')).map((l) => l.split('\t')[1] || l);
  console.log(`Engine starts. Devices: ${devices.join('; ') || 'processor'}`);
  // The computer that builds the engine has the Vulkan SDK, so starting proves little about computers without a
  // Vulkan driver: also make sure no file the engine needs at start asks for the Vulkan loader (only ggml's Vulkan
  // part may, which is loaded later and only if it can be).
  if (win) {
    const bad = fs.readdirSync(out).filter((f) => /\.(exe|dll)$/i.test(f) && !/^ggml-vulkan\.dll$/i.test(f))
      .filter((f) => peImports(path.join(out, f)).includes('vulkan-1.dll'));
    if (bad.length) fail(`${bad.join(', ')} would stop the engine starting on computers without a Vulkan driver (vulkan-1.dll must be delay-loaded).`);
  }
}

/** The DLLs a Windows program or DLL loads when it starts (its import table; delay-loaded ones are not in it). */
function peImports(file) {
  const b = fs.readFileSync(file);
  const pe = b.readUInt32LE(0x3c); if (b.readUInt32LE(pe) !== 0x4550) return [];
  const nSec = b.readUInt16LE(pe + 6), optSize = b.readUInt16LE(pe + 20), opt = pe + 24;
  const dirs = opt + (b.readUInt16LE(opt) === 0x20b ? 112 : 96); // PE32+ or PE32
  const importRva = b.readUInt32LE(dirs + 8); if (!importRva) return [];
  const secs = []; for (let i = 0, s = opt + optSize; i < nSec; i++, s += 40) secs.push({ va: b.readUInt32LE(s + 12), size: Math.max(b.readUInt32LE(s + 8), b.readUInt32LE(s + 16)), raw: b.readUInt32LE(s + 20) });
  const off = (rva) => { const s = secs.find((x) => rva >= x.va && rva < x.va + x.size); return s ? rva - s.va + s.raw : -1; };
  const names = [];
  for (let d = off(importRva); d >= 0 && d + 20 <= b.length; d += 20) {
    const nameRva = b.readUInt32LE(d + 12); if (!nameRva) break;
    const n = off(nameRva); if (n < 0) break;
    names.push(b.toString('latin1', n, b.indexOf(0, n)).toLowerCase());
  }
  return names;
}

function hasVulkanSdk() {
  if (process.env.VULKAN_SDK && fs.existsSync(process.env.VULKAN_SDK)) return true;
  return run('glslc', ['--version'], { quiet: true, allowFail: true }).status === 0;
}

function dirBytes(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirBytes(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size;
  return n;
}

function need(cmd, a) { if (run(cmd, a, { quiet: true, allowFail: true }).status !== 0) fail(`${cmd} is needed to build the image engine. Install it and try again.`); }

function run(cmd, a, { quiet = false, allowFail = false } = {}) {
  const r = spawnSync(cmd, a, { stdio: quiet ? 'pipe' : 'inherit', encoding: 'utf8', shell: false });
  if (r.error && !allowFail) fail(`${cmd}: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) fail(`${cmd} ${a.slice(0, 3).join(' ')}… failed (exit ${r.status}).`);
  return r;
}

function fail(msg) { console.error('build-image-engine: ' + msg); process.exit(1); }
