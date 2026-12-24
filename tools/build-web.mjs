// Builds the web version of Enterprise into www/: the installable web app (iPhone, iPad, any browser) and the files
// the Android app is made from (Capacitor copies www/ into it). The same files as the desktop app, minus the desktop
// side (desktop/, server/): no local service, so other languages, servers and the native local AI stay desktop-only.
// Usage: node tools/build-web.mjs [--out www]
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const out = path.resolve(root, args.includes('--out') ? args[args.indexOf('--out') + 1] : 'www');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

if (!fs.existsSync(path.join(root, 'vendor/three/three.module.min.js'))) { console.error('vendor/ is missing: run npm run vendor first'); process.exit(1); }
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });

let files = 0, bytes = 0;
const skip = (p) => p.endsWith('.map') || path.basename(p) === '.DS_Store';
function copy(rel) {
  const from = path.join(root, rel), to = path.join(out, rel);
  const st = fs.statSync(from);
  if (st.isDirectory()) { for (const e of fs.readdirSync(from)) copy(path.join(rel, e)); return; }
  if (skip(from)) return;
  fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); files++; bytes += st.size;
}
for (const rel of ['index.html', 'manifest.webmanifest', 'src', 'vendor', 'assets']) copy(rel);

// The service worker gets this version's name (so an update replaces the old cache) and the list of files that make
// up the shell, cached on install so Enterprise opens without a connection. Everything else is cached when first used.
const shell = ['./', 'index.html', 'manifest.webmanifest', 'assets/icon-64.png', 'assets/icon-192.png', 'assets/icon-512.png'];
const walk = (rel) => { const abs = path.join(out, rel); for (const e of fs.readdirSync(abs, { withFileTypes: true })) { const r = path.posix.join(rel, e.name); if (e.isDirectory()) walk(r); else if (/\.(js|css)$/.test(e.name)) shell.push(r); } };
walk('src/core'); walk('src/styles'); walk('src/ai');
shell.push('src/main.js', 'src/apps/registry.js', 'src/apps/home.js');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8')
  .replace("'__VERSION__'", JSON.stringify(pkg.version))
  .replace('/*__SHELL__*/[]', JSON.stringify([...new Set(shell)]));
fs.writeFileSync(path.join(out, 'sw.js'), sw); files++;

console.log(`Built the web app ${pkg.version} in ${path.relative(root, out) || '.'}: ${files} files, ${(bytes / 1048576).toFixed(1)} MB (shell: ${shell.length} files cached for offline use).`);
