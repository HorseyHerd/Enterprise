// Tests building apps in Enterprise Code (server/builder.js and the Build panel):
//  1. reading errors from every compiler's output format (runs anywhere),
//  2. real builds with the compilers installed on this computer (each is skipped when missing),
//  3. the /api/build routes, and 4. the Build panel in the Code window (needs Playwright).
// Run: npm run test:build            (add --no-ui to skip the browser part, --install to also test a one-click install)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createBuilder, parseDiagnostics } from '../server/builder.js';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ent-build-'));
let fails = 0, passed = 0, skipped = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra ? `\n     ${String(extra).slice(0, 600)}` : ''}`); };
const skip = (msg) => { skipped++; console.log(`skip ${msg}`); };

/* ---------- 1. Compiler output formats ---------- */
const P = (text, dir = '/p', cwd) => parseDiagnostics(text, { dir, cwd: cwd || dir });
const one = (text, want, label, dir) => {
  const d = P(text, dir)[0] || {};
  const bad = Object.entries(want).filter(([k, v]) => (v instanceof RegExp ? !v.test(String(d[k])) : d[k] !== v));
  ok(!bad.length, `parse ${label}`, JSON.stringify(d));
};
one("main.cpp:4:49: error: expected ';' before 'return'", { file: 'main.cpp', line: 4, col: 49, severity: 'error', inProject: true }, 'GCC error');
one("main.cpp:2:18: warning: unused variable 'unused' [-Wunused-variable]", { severity: 'warning', message: /unused variable/ }, 'Clang warning');
one("main.cpp(4,49): error C2143: syntax error: missing ';' before 'return'", { file: 'main.cpp', line: 4, col: 49, code: 'C2143', severity: 'error' }, 'MSVC error');
one('Program.cs(3,5): error CS1002: ; expected [/p/app.csproj]', { file: 'Program.cs', line: 3, col: 5, code: 'CS1002', message: '; expected' }, 'C# error');
one("src/a.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.", { file: 'src/a.ts', code: 'TS2322' }, 'TypeScript error');
one('error[E0425]: cannot find value `x` in this scope\n --> src/main.rs:3:20\n  |', { file: 'src/main.rs', line: 3, col: 20, code: 'E0425' }, 'Rust error');
ok(P('error: aborting due to 1 previous error\nerror: could not compile `bad` (bin "bad") due to 1 previous error').length === 0, 'parse Rust summary lines are skipped');
one('./main.go:4:2: undefined: fmt.Printn', { file: 'main.go', line: 4, col: 2, severity: 'error' }, 'Go error');
one('Main.java:3: error: cannot find symbol\n    int x = y;\n            ^\n  symbol:   variable y', { file: 'Main.java', line: 3, col: 13 }, 'javac error with caret column');
one('[ERROR] /p/src/main/java/ex/App.java:[4,13] incompatible types: java.lang.String cannot be converted to int', { file: 'src/main/java/ex/App.java', line: 4, col: 13 }, 'Maven error');
one("e: file:///p/src/Main.kt:3:5 Unresolved reference 'x'.", { file: 'src/Main.kt', line: 3, col: 5, severity: 'error' }, 'Kotlin error');
one("main.zig:3:5: error: use of undeclared identifier 'x'", { file: 'main.zig', line: 3 }, 'Zig error');
one('CMake Error at CMakeLists.txt:3 (add_executable):\n  Cannot find source file:\n\n    missing.cpp\n', { file: 'CMakeLists.txt', line: 3, message: 'Cannot find source file: missing.cpp' }, 'CMake error');
one("main.cpp:(.text.startup+0x5): undefined reference to `helper()'", { file: 'main.cpp', message: /undefined reference to `helper\(\)'/ }, 'linker error (GNU ld)');
one('main.obj : error LNK2019: unresolved external symbol "int __cdecl helper(void)" (?helper@@YAHXZ) referenced in function main', { file: null, code: 'LNK2019' }, 'linker error (MSVC)');
one('Undefined symbols for architecture arm64:\n  "helper()", referenced from:\n      _main in main-1.o\nld: symbol(s) not found for architecture arm64', { message: /helper\(\)/ }, 'linker error (macOS)');
one('  File "main.py", line 2\n    def f(:\n          ^\nSyntaxError: invalid syntax', { file: 'main.py', line: 2, code: 'SyntaxError' }, 'Python syntax error');
one('/usr/include/stdio.h:12:1: note: declared here', { inProject: false }, 'files outside the project are marked');

/* ---------- 2. Real builds ---------- */
const b = createBuilder({ toolchainsDir: path.join(tmp, 'toolchains'), buildsDir: path.join(tmp, 'builds'), log: () => { } });
const det = await b.compilers({ refresh: true });
const has = (id) => det.tools.find((t) => t.id === id)?.available;
console.log(`     compilers here: ${det.tools.filter((t) => t.available).map((t) => `${t.id} ${t.version || ''}`.trim()).join(', ') || 'none'}`);
async function build(o) {
  const r = await b.start(o); if (!r.id) return { notStarted: r };
  for (;;) { const j = b.poll({ id: r.id }); if (!j.running) { j.log = b.poll({ id: r.id, since: 0 }).lines.map((l) => l.t).join('\n'); return j; } await new Promise((x) => setTimeout(x, 150)); }
}
const runArt = (j, input) => execFileSync(j.run.argv[0], j.run.argv.slice(1), { cwd: j.run.cwd, input, timeout: 20000, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const proj = (name, files) => { const d = path.join(tmp, 'proj', name); for (const [k, v] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, k)), { recursive: true }); fs.writeFileSync(path.join(d, k), v); } return d; };
const magic = (f) => fs.readFileSync(f).subarray(0, 4);
async function caseOf(label, need, fn) { if (need.some((id) => !has(id))) return skip(`${label} (needs ${need.filter((id) => !has(id)).join(', ')})`); try { await fn(); } catch (e) { ok(false, label, e.stack); } }
const cc = ['gcc', 'clang', 'zig', 'msvc'].find(has);

await caseOf('C++ app from several files', [cc || 'gcc'], async () => {
  const j = await build({ key: 'test-cpp', name: 'Space Game', entry: 'main.cpp', files: { 'main.cpp': '#include <iostream>\n#include "util.h"\nint main() { std::cout << "sum " << add(2, 3) << "\\n"; }\n', 'util.h': 'int add(int a, int b);\n', 'util.cpp': '#include "util.h"\nint add(int a, int b) { return a + b; }\n', 'tools/other.cpp': 'int main() { return 1; }\n' } });
  ok(j.ok && j.artifact?.name.startsWith('Space Game') && runArt(j) === 'sum 5', 'C++ app from several files (a second main elsewhere is left out)', j.log);
});
await caseOf('C++ error with file and line', [cc || 'gcc'], async () => {
  const j = await build({ key: 'test-cpp-err', name: 'bad', entry: 'main.cpp', files: { 'main.cpp': '#include <iostream>\nint main() {\n  std::cout << "x"\n  return 0;\n}\n' } });
  const e = j.diagnostics?.find((d) => d.severity === 'error');
  ok(!j.ok && e && e.file === 'main.cpp' && (e.line === 3 || e.line === 4), 'C++ error points at main.cpp line 3 or 4', JSON.stringify(j.diagnostics));
});
await caseOf('C app with an app name setting', [cc || 'gcc'], async () => {
  const j = await build({ key: 'test-c', name: 'x', appName: 'Hello Tool', entry: 'main.c', files: { 'main.c': '#include <stdio.h>\n#include <math.h>\nint main(void) { printf("%.0f\\n", sqrt(81.0)); return 0; }\n' } });
  ok(j.ok && /^Hello Tool(\.exe)?$/.test(j.artifact?.name) && runArt(j) === '9', 'C app named by the App name setting', j.log);
});
await caseOf('Rust app and error', ['rust'], async () => {
  const j = await build({ key: 'test-rs', name: 'rs', entry: 'main.rs', files: { 'main.rs': 'fn main() { println!("rust ok"); }\n' } });
  ok(j.ok && runArt(j) === 'rust ok', 'Rust app', j.log);
  const e = await build({ key: 'test-rs-err', name: 'rs', entry: 'main.rs', files: { 'main.rs': 'fn main() {\n    let n: i32 = "x";\n}\n' } });
  ok(!e.ok && e.diagnostics.some((d) => d.file === 'main.rs' && d.line === 2 && d.code === 'E0308'), 'Rust error E0308 at main.rs:2', JSON.stringify(e.diagnostics));
});
await caseOf('Cargo project', ['rust'], async () => {
  const d = proj('cargo', { 'Cargo.toml': '[package]\nname = "my-tool"\nversion = "0.1.0"\nedition = "2021"\n', 'src/main.rs': 'mod util;\nfn main() { println!("{}", util::twice(21)); }\n', 'src/util.rs': 'pub fn twice(x: i32) -> i32 { x * 2 }\n' });
  const j = await build({ dir: d, entry: 'src/util.rs' });
  ok(j.ok && /target\/release\/my-tool/.test(j.artifact?.rel) && runArt(j) === '42', 'Cargo project (built from a non-main file)', j.log);
  const c = await b.clean({ dir: d }); ok(!fs.existsSync(j.artifact.path) && c.removed.length > 0, 'Clean deletes what the build made', JSON.stringify(c));
});
await caseOf('Go module and cross build', ['go'], async () => {
  const d = proj('gomod', { 'go.mod': 'module example.com/greeter\n\ngo 1.21\n', 'main.go': 'package main\n\nimport (\n\t"fmt"\n\t"example.com/greeter/hello"\n)\n\nfunc main() { fmt.Println(hello.Say("you")) }\n', 'hello/hello.go': 'package hello\n\nfunc Say(n string) string { return "hello " + n }\n' });
  const j = await build({ dir: d, entry: 'hello/hello.go' });
  ok(j.ok && j.artifact?.name.startsWith('greeter') && runArt(j) === 'hello you', 'Go module (built from a library file)', j.log);
  const w = await build({ dir: d, entry: 'main.go', target: 'windows-x64' });
  ok(w.ok && w.artifact?.name === 'greeter.exe' && magic(w.artifact.path).subarray(0, 2).toString() === 'MZ' && !w.run, 'Go app for Windows from this computer', w.log);
});
await caseOf('Java app (jar)', ['jdk'], async () => {
  const j = await build({ key: 'test-java', name: 'Greeter', entry: 'Main.java', files: { 'Main.java': 'public class Main { public static void main(String[] a) { System.out.println(Helper.greet()); } }\n', 'Helper.java': 'class Helper { static String greet() { return "java ok"; } }\n' } });
  ok(j.ok && j.artifact?.type === 'jar' && runArt(j).split('\n').pop() === 'java ok', 'Java app as a .jar that runs', j.log);
});
await caseOf('Zig builds C++ for Windows and macOS', ['zig'], async () => {
  const files = { 'main.cpp': '#include <cstdio>\nint main() { std::puts("hi"); }\n' };
  const w = await build({ key: 'test-zig-win', name: 'z', entry: 'main.cpp', files, target: 'windows-x64' });
  ok(w.ok && magic(w.artifact.path).subarray(0, 2).toString() === 'MZ', 'C++ app for Windows', w.log);
  const m = await build({ key: 'test-zig-mac', name: 'z', entry: 'main.cpp', files, target: 'macos-arm64' });
  ok(m.ok && magic(m.artifact.path).readUInt32LE(0) === 0xfeedfacf, 'C++ app for macOS (Apple silicon)', m.log);
});
await caseOf('CMake project', ['cmake', cc || 'gcc'], async () => {
  const d = proj('cmake', { 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.16)\nproject(Shapes CXX)\nadd_executable(shapes src/main.cpp)\n', 'src/main.cpp': '#include <iostream>\nint main() { std::cout << "shapes\\n"; }\n' });
  const j = await build({ dir: d, entry: 'src/main.cpp' });
  ok(j.ok && j.artifact?.name.startsWith('shapes') && runArt(j) === 'shapes', 'CMake project', j.log);
});
await caseOf('Makefile project', ['make', cc || 'gcc'], async () => {
  if (process.platform === 'win32') return skip('Makefile project (Unix test)');
  const d = proj('make', { Makefile: 'app: main.c\n\tcc -o app main.c\n', 'main.c': '#include <stdio.h>\nint main(void){puts("made");return 0;}\n' });
  const j = await build({ dir: d, entry: 'main.c' });
  ok(j.ok && j.artifact?.name === 'app' && runArt(j) === 'made', 'Makefile project', j.log);
});
await caseOf('Python app', ['pyinstaller'], async () => {
  const j = await build({ key: 'test-py', name: 'Dice', entry: 'main.py', files: { 'main.py': 'from helpers import roll\nprint("rolled", roll())\n', 'helpers.py': 'def roll():\n    return 4\n' } });
  ok(j.ok && runArt(j) === 'rolled 4', 'Python app with Python packed in', j.log);
});
await caseOf('Python mistake found before packing', ['pyinstaller'], async () => {
  const j = await build({ key: 'test-py-err', name: 'bad', entry: 'main.py', files: { 'main.py': 'print("hi")\ndef f(:\n    pass\n' } });
  ok(!j.ok && j.diagnostics?.[0]?.file === 'main.py' && j.diagnostics[0].line === 2, 'Python syntax error at main.py:2', JSON.stringify(j.diagnostics || j.notStarted));
});
await caseOf('C# app', ['dotnet'], async () => {
  const j = await build({ key: 'test-cs', name: 'Hello', entry: 'Program.cs', files: { 'Program.cs': 'System.Console.WriteLine("cs ok");\n' }, mode: 'debug' });
  ok(j.ok && runArt(j) === 'cs ok', 'C# app', j.log);
});
{
  const r = await b.start({ key: 'test-rb', name: 'x', entry: 'a.rb', files: { 'a.rb': 'puts 1\n' } });
  ok(!r.id && /Press Run/.test(r.error || ''), 'Ruby is run, not built', JSON.stringify(r));
  const s = await b.start({ key: 'test-swift', name: 'x', entry: 'a.swift', files: { 'a.swift': 'print(1)\n' } });
  ok(has('swift') ? !!s.id : s.missing?.[0]?.tools?.includes('swift'), 'a missing compiler is reported with what to install', JSON.stringify(s));
  if (s.id) b.stop({ id: s.id });
}
if (args.includes('--install')) {
  const t0 = Date.now(); const r = await b.install({ id: 'ninja' }); let j;
  for (;;) { j = b.poll({ id: r.id }); if (!j.running) break; await new Promise((x) => setTimeout(x, 300)); }
  const n = (await b.compilers({ refresh: true })).tools.find((t) => t.id === 'ninja');
  ok(j.ok && n.available && n.managed, `one-click install of Ninja (${((Date.now() - t0) / 1000).toFixed(1)} s)`, JSON.stringify(b.poll({ id: r.id, since: 0 }).lines.slice(-5)));
  const u = await b.uninstall({ id: 'ninja' }); ok(!u.error, 'remove an installed tool', JSON.stringify(u));
}
b.close();

/* ---------- 3. Routes ---------- */
const srv = await startServer({ port: 0, token: 'test', injectToken: true, toolchainsDir: path.join(tmp, 'toolchains'), buildsDir: path.join(tmp, 'builds-srv'), log: () => { } });
const call = async (p, body) => (await fetch(new URL(p, srv.url), { method: 'POST', headers: { 'content-type': 'application/json', 'x-enterprise-token': 'test' }, body: JSON.stringify(body || {}) })).json();
{
  const c = await call('/api/build/compilers'); ok(Array.isArray(c.tools) && c.tools.length > 10 && c.targets?.length === 7, '/api/build/compilers lists the tools');
  const denied = await fetch(new URL('/api/build/compilers', srv.url), { method: 'POST', body: '{}' }); ok(denied.status === 401 || denied.status === 403, 'build routes need the token');
  if (cc) {
    const files = { 'main.c': '#include <stdio.h>\nint main(void){puts("via http");return 0;}\n' };
    const pl = await call('/api/build/plan', { key: 'http', name: 'Http', files, entry: 'main.c' }); ok(pl.kind === 'single' && pl.steps?.length === 1, '/api/build/plan', JSON.stringify(pl));
    const st = await call('/api/build/start', { key: 'http', name: 'Http', files, entry: 'main.c' }); let j;
    for (;;) { j = await call('/api/build/poll', { id: st.id }); if (!j.running) break; await new Promise((x) => setTimeout(x, 150)); }
    ok(j.ok && j.run?.cmd, '/api/build/start and /api/build/poll', JSON.stringify(j).slice(0, 400));
  }
}

/* ---------- 4. The Build panel ---------- */
if (args.includes('--no-ui') || !cc) { if (!args.includes('--no-ui')) skip('Build panel (needs a C compiler)'); }
else {
  const req = createRequire(import.meta.url); let chromium = null;
  try { ({ chromium } = req('playwright')); } catch { try { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); } catch { /* none */ } }
  if (!chromium) skip('Build panel (Playwright is not installed)');
  else {
    const browser = await chromium.launch(); const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const C = (fn, arg) => page.evaluate(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); return (0, eval)('(' + src + ')')(shell.instance('code'), a); }, [fn.toString(), arg]);
    try {
      await page.goto(srv.url + '#code'); await page.waitForSelector('.code .app-toolbar', { timeout: 30000 });
      ok(await page.locator('.code-build-btn').count() === 1, 'Build button in the Code toolbar');
      await C((c) => c.receive({ kind: 'files', files: { 'main.cpp': '#include <iostream>\n#include "util.h"\nint main() {\n  std::cout << "Sum: " << add(2, 3) << std::endl\n  return 0;\n}\n', 'util.h': 'int add(int a, int b);\n', 'util.cpp': '#include "util.h"\nint add(int a, int b) { return a + b; }\n' }, open: 'main.cpp' }));
      await page.click('.code-build-btn .btn:first-child');
      await page.waitForSelector('.code-build-state.bad, .code-build-state.ok', { timeout: 60000 });
      const probs = await page.locator('.code-problem.error').allTextContents();
      ok(probs.some((p) => /main\.cpp:4/.test(p)), 'a failed build lists the error with its line', probs.join(' | '));
      await page.waitForTimeout(300);
      ok(await page.locator('.cm-lintRange-error').count() >= 1 && await page.locator('.code-tab-badge.err').count() === 1, 'the error is underlined in the code and counted on the Build tab');
      await page.locator('.code-problem.error').first().click(); await page.waitForTimeout(150);
      ok(/std::cout/.test(await page.locator('.cm-activeLine').first().textContent()), 'clicking a problem goes to its line');
      const r = await C(async (c) => { const T = c.aiTools(); await T.find((t) => t.name === 'edit_file').run({ path: 'main.cpp', old_text: 'std::endl\n', new_text: 'std::endl;\n' }); return T.find((t) => t.name === 'build_project').run({}); });
      ok(r.ok === true && r.app?.runs_here, 'the AI tool build_project builds and reports the app', JSON.stringify(r).slice(0, 300));
      await page.waitForSelector('.code-build-state.ok', { timeout: 30000 });
      ok(await page.locator('.cm-lintRange-error').count() === 0, 'underlines go away after a good build');
      await page.click('.code-build-state.ok .btn-primary');
      await page.waitForFunction(() => /finished with code/.test(document.querySelector('.code-output')?.textContent || ''), null, { timeout: 20000 });
      ok(/Sum: 5/.test(await page.locator('.code-output').first().textContent()), 'Run shows what the app printed');
      await C((c) => c.receive({ kind: 'files', files: { 'ask.c': '#include <stdio.h>\nint main(void) {\n  char name[64];\n  printf("Name? ");\n  fflush(stdout);\n  if (scanf("%63s", name) == 1) printf("Hi %s\\n", name);\n  return 0;\n}\n' }, open: 'ask.c' }));
      await page.click('.cm-content'); await page.keyboard.press('F5');
      await page.waitForFunction(() => /Name\?/.test(document.querySelector('.code-output')?.textContent || ''), null, { timeout: 30000 });
      await page.fill('.code-run-row input', 'Ada'); await page.press('.code-run-row input', 'Enter');
      await page.waitForFunction(() => /finished with code/.test(document.querySelector('.code-output')?.textContent || ''), null, { timeout: 20000 });
      ok(/Hi Ada/.test(await page.locator('.code-output').first().textContent()), 'F5 builds and runs, and typed input reaches the app');
      await page.click('.code-build-btn .btn + .btn'); await page.click('.menu-item:has-text("Compilers and tools")');
      await page.waitForSelector('.code-tool', { timeout: 20000 });
      ok(await page.locator('.code-tools-group').count() >= 5, 'the Compilers and tools window lists the tools by language');
      await page.keyboard.press('Escape');
      ok(!errors.length, 'no errors in the page', errors.join('\n'));
    } catch (e) { ok(false, 'Build panel', e.stack); }
    await browser.close();
  }
}
await srv.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${fails} failed, ${skipped} skipped`);
process.exit(fails ? 1 : 0);
