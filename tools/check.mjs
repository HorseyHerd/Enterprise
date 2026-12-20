// Quick checks that run anywhere (CI included): every JavaScript file parses, and every app in the registry exists.
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(m|c)?js$/.test(e.name)) files.push(p); } };
for (const d of ['src', 'server', 'desktop', 'tools']) walk(path.join(root, d));
let bad = 0;
for (const f of files) { const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }); if (r.status !== 0) { bad++; console.error('✗', path.relative(root, f), '\n', r.stderr.trim()); } }
const reg = fs.readFileSync(path.join(root, 'src/apps/registry.js'), 'utf8');
for (const m of reg.matchAll(/import\('(\.\/[^']+)'\)/g)) { const p = path.join(root, 'src/apps', m[1]); if (!fs.existsSync(p)) { bad++; console.error('✗ missing app module', m[1]); } }
for (const v of ['vendor/three/three.module.min.js', 'vendor/three/three-game.js', 'vendor/three/addons.js', 'vendor/codemirror.js', 'vendor/anthropic-sdk.js', 'src/core/icon-data.js', 'assets/icon.png']) if (!fs.existsSync(path.join(root, v))) { bad++; console.error('✗ missing', v, '(run npm run vendor)'); }
console.log(bad ? `${bad} problem(s) found` : `All ${files.length} files parse and all apps are present.`);
process.exit(bad ? 1 : 0);
