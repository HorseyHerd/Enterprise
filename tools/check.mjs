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
// injectCSS(name, css) adds a stylesheet once per name, so two different stylesheets under one name means the second never loads.
const sheets = new Map();
for (const f of files.filter((f) => f.includes(path.sep + 'src' + path.sep))) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/injectCSS\(\s*'([^']+)'\s*,\s*([A-Za-z_$][\w$]*)\s*\)/g)) {
    const [, name, ident] = m; const imp = s.match(new RegExp(`import\\s*\\{[^}]*\\b${ident.replace(/\$/g, '\\$')}\\b[^}]*\\}\\s*from\\s*'([^']+)'`));
    const where = imp ? path.resolve(path.dirname(f), imp[1]) + '#' + ident : f + '#' + ident;
    if (!sheets.has(name)) sheets.set(name, new Map()); sheets.get(name).set(where, path.relative(root, f));
  }
}
for (const [name, defs] of sheets) if (defs.size > 1) { bad++; console.error(`✗ two different stylesheets are both named '${name}' (${[...defs.values()].join(', ')}); give each its own name`); }
// Every stylesheet stays loaded once its app has opened, so two apps (or an app and a shared part) styling the same
// class name change each other's layout. Checks the stylesheets kept in constants named like CSS (const CSS = `...`).
const classOwners = new Map();
const DEVICE_MARKS = /^\.is-(touch|compact|phone|short|medium|native|standalone|ios|android)\s+/; // put on <html> by core/device.js: the class after it is the app's
for (const f of files.filter((f) => f.includes(path.sep + 'src' + path.sep))) {
  const rel = path.relative(path.join(root, 'src'), f).split(path.sep);
  const owner = rel[0] === 'apps' && rel.length > 2 ? 'apps/' + rel[1] : rel.join('/');
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/\b[A-Z_]*CSS[A-Z_]*\s*=\s*`([^`]*)`/g)) {
    const css = m[1].replace(/\$\{[^}]*\}/g, '0').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const r of css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/g)) for (const sel of r[1].split(',')) {
      const c = sel.trim().replace(DEVICE_MARKS, '').match(/^\.([A-Za-z][\w-]*)/)?.[1]; if (!c) continue;
      if (!classOwners.has(c)) classOwners.set(c, new Set()); classOwners.get(c).add(owner);
    }
  }
}
for (const [c, owners] of classOwners) if (owners.size > 1) { bad++; console.error(`✗ the class .${c} is styled by more than one part (${[...owners].join(', ')}); give each its own name`); }
// The game exporter (bundle.js) packs a fixed list of 3D modules into one script, in order: each module's own imports
// must be in that list, earlier, in a form it can rewrite.
{
  const dir = path.join(root, 'src/apps/three'); const b = fs.readFileSync(path.join(dir, 'bundle.js'), 'utf8');
  const list = JSON.parse((b.match(/const MODULES = (\[[^\]]*\])/)?.[1] || '[]').replace(/'/g, '"'));
  list.forEach((id, i) => {
    const src = fs.readFileSync(path.join(dir, id + '.js'), 'utf8');
    for (const m of src.matchAll(/^import\s+(.+?)\s+from\s+'([^']+)';/gm)) {
      const [, what, from] = m; if (from === 'three' || from === 'three/addons') continue;
      const dep = from.match(/^\.\/([\w-]+)\.js$/)?.[1];
      if (!dep || !(/^\{[^}]*\}$/.test(what) || /^\* as \w+$/.test(what))) { bad++; console.error(`✗ games cannot carry the import of '${from}' in three/${id}.js`); continue; }
      const at = list.indexOf(dep); if (at < 0 || at > i) { bad++; console.error(`✗ three/${id}.js uses ${dep}.js, which games ${at < 0 ? 'do not carry (add it to MODULES in bundle.js)' : 'load after it (move it earlier in MODULES)'}`); }
    }
  });
}
console.log(bad ? `${bad} problem(s) found` : `All ${files.length} files parse and all apps are present.`);
process.exit(bad ? 1 : 0);
