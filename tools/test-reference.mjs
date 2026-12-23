// Checks the command lists in Enterprise Code (src/apps/code/reference/*.txt):
// every entry has a title, an example and an explanation, titles don't repeat, and, where the language's
// own tools are installed on this computer, every example's syntax is valid. Run: npm run test:reference
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { REF_LANGS, parseReference } from '../src/apps/code/reference/index.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, 'src/apps/code/reference');
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
let failures = 0, checked = 0;
const fail = (lang, title, msg) => { failures++; console.log(`FAIL ${lang} · ${title}: ${String(msg).trim().split('\n').slice(0, 6).join('\n    ')}`); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-ref-'));
const has = (cmd) => spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' }).status === 0;
const run = (cmd, args, input) => spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 30000 });
const write = (name, text) => { const p = path.join(tmp, name); fs.writeFileSync(p, text); return p; };

/** Try each way of wrapping a snippet; also try each blank-line-separated chunk on its own. */
function parsesSomeWay(code, ways, test) {
  if (ways.some((w) => test(w(code)))) return true;
  const chunks = code.split(/\n\s*\n/).filter((c) => c.trim());
  return chunks.length > 1 && chunks.every((c) => ways.some((w) => test(w(c))));
}

const SYNTAX = {
  python: { tool: 'python3', batch: (items) => {
    const r = run('python3', ['-I', '-c', 'import ast,json,sys\nfor i,c in enumerate(json.load(sys.stdin)):\n  try: ast.parse(c)\n  except SyntaxError as e: print(i, "line", e.lineno, e.msg)'], JSON.stringify(items.map((it) => it.code)));
    return Object.fromEntries((r.stdout || '').trim().split('\n').filter(Boolean).map((l) => { const [i, ...m] = l.split(' '); return [i, m.join(' ')]; }));
  } },
  sql: { tool: 'python3', batch: (items) => {
    const prog = 'import json,sqlite3,sys\nfor i,c in enumerate(json.load(sys.stdin)):\n  db=sqlite3.connect(":memory:")\n  for s in [x for x in c.split(";") if x.strip() and not all(l.strip().startswith("--") or not l.strip() for l in x.splitlines())]:\n    try: db.execute(s)\n    except sqlite3.Error as e:\n      m=str(e)\n      if "syntax error" in m or "incomplete input" in m or "unrecognized token" in m: print(i, m)';
    const r = run('python3', ['-I', '-c', prog], JSON.stringify(items.map((it) => it.code)));
    return Object.fromEntries((r.stdout || '').trim().split('\n').filter(Boolean).map((l) => { const [i, ...m] = l.split(' '); return [i, m.join(' ')]; }));
  } },
  javascript: { tool: 'node', one: (it) => {
    if (/^\s*</.test(it.code)) return null;
    const check = (src) => run(process.execPath, ['--check', write('s.mjs', src)]);
    return parsesSomeWay(it.code, [(c) => c], (src) => check(src).status === 0) ? null : (check(it.code).stderr || '').split('\n').slice(0, 5).join('\n');
  } },
  typescript: { tool: 'tsc', one: (it) => {
    const ts = loadTS(); if (!ts) return null;
    const out = ts.transpileModule(it.code, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext } });
    return out.diagnostics?.length ? out.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; ') : null;
  } },
  ruby: { tool: 'ruby', one: (it) => { const r = run('ruby', ['-c', write('s.rb', it.code)]); return r.status === 0 ? null : r.stderr; } },
  php: { tool: 'php', one: (it) => { const r = run('php', ['-l', write('s.php', it.code.startsWith('<?php') ? it.code : '<?php\n' + it.code)]); return r.status === 0 ? null : (r.stdout + r.stderr); } },
  lua: { tool: 'luac', one: (it) => { const r = run('luac', ['-p', write('s.lua', it.code)]); return r.status === 0 ? null : r.stderr; } },
  bash: { tool: 'bash', one: (it) => { const r = run('bash', ['-n', write('s.sh', it.code)]); return r.status === 0 ? null : r.stderr; } },
  rust: { tool: 'rustfmt', one: (it) => parsesSomeWay(it.code, [(c) => c, (c) => `fn main() {\n${c}\n}`], (src) => run('rustfmt', ['--edition', '2021', '--emit', 'stdout', write('s.rs', src)]).status === 0) ? null : run('rustfmt', ['--edition', '2021', '--emit', 'stdout', write('s.rs', `fn main() {\n${it.code}\n}`)]).stderr },
  go: { tool: 'gofmt', one: (it) => {
    const split = (c) => { const m = c.match(/^((?:import\s*\([^)]*\)\s*|import\s+"[^"]*"\s*\n)*)([\s\S]*)$/); return [m[1], m[2]]; };
    const ways = [(c) => (/^\s*package\s/.test(c) ? c : `package main\n${c}`), (c) => { const [imp, rest] = split(c); return `package main\n${imp}\nfunc _() {\n${rest}\n}`; }];
    return parsesSomeWay(it.code, ways, (src) => run('gofmt', ['-e', write('s.go', src)]).status === 0) ? null : run('gofmt', ['-e', write('s.go', ways[1](it.code))]).stderr;
  } },
  cpp: { tool: 'g++', one: (it) => (/int main\s*\(/.test(it.code) ? compileErr('g++', ['-std=c++20', '-fsyntax-only', '-x', 'c++'], it.code) : null) },
  c: { tool: 'gcc', one: (it) => (/int main\s*\(/.test(it.code) ? compileErr('gcc', ['-std=c17', '-fsyntax-only', '-x', 'c'], it.code) : null) },
  java: { tool: 'javac', one: (it) => { if (!/public static void main/.test(it.code)) return null; const d = fs.mkdtempSync(path.join(tmp, 'j')); fs.writeFileSync(path.join(d, 'Main.java'), it.code); const r = run('javac', ['-d', d, path.join(d, 'Main.java')]); return r.status === 0 ? null : r.stderr; } },
};
function compileErr(cmd, args, code) { const r = run(cmd, [...args, write('s.src', code)]); return r.status === 0 ? null : r.stderr; }
let tsMod;
function loadTS() {
  if (tsMod !== undefined) return tsMod;
  tsMod = null;
  for (const base of [root, spawnSync('npm', ['root', '-g'], { encoding: 'utf8', shell: process.platform === 'win32' }).stdout?.trim()].filter(Boolean)) {
    try { tsMod = createRequire(path.join(base, 'x.js'))(path.join(base, base === root ? 'node_modules/typescript' : 'typescript')); break; } catch { }
  }
  return tsMod;
}

for (const { id, name } of REF_LANGS) {
  if (only.length && !only.includes(id)) continue;
  const file = path.join(dir, id + '.txt');
  if (!fs.existsSync(file)) { fail(id, '(file)', 'missing ' + file); continue; }
  const ref = parseReference(fs.readFileSync(file, 'utf8'), id);
  const items = ref.sections.flatMap((s) => s.items.map((it) => ({ ...it, section: s.title })));
  const titles = new Set();
  if (ref.sections.length < 3) fail(id, '(file)', 'fewer than 3 sections');
  for (const it of items) {
    if (!it.title) fail(id, '(untitled)', 'an entry has no title');
    if (titles.has(it.title)) fail(id, it.title, 'title used twice'); titles.add(it.title);
    if (!it.code.trim()) fail(id, it.title, 'no example');
    if (!it.desc) fail(id, it.title, 'no explanation');
    if (!it.keys) fail(id, it.title, 'no search words');
  }
  const syn = SYNTAX[id]; let note = '';
  const codeItems = items.filter((it) => !it.terminal);
  if (syn && has(syn.tool)) {
    if (syn.batch) { const errs = syn.batch(codeItems); for (const [i, m] of Object.entries(errs)) fail(id, codeItems[i].title, m); }
    else for (const it of codeItems) { const e = syn.one(it); if (e) fail(id, it.title, e); }
    note = ' · syntax checked';
  } else note = syn ? ` · syntax not checked (${syn.tool} not installed)` : ' · syntax not checked';
  checked += items.length;
  console.log(`ok   ${name}: ${ref.sections.length} sections, ${items.length} entries${note}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failures ? `\n${failures} problem(s) in ${checked} entries` : `\nALL PASSED (${checked} entries)`);
process.exit(failures ? 1 : 0);
