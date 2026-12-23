// Tests block apps in Enterprise Code: lessons, Check my app, the AI tools, undo, exports and every template.
// Usage: node tools/test-block-apps.mjs [--shots dir]
import { startServer } from '../server/enterprise-server.js';
import { createRequire } from 'node:module'; import { execSync } from 'node:child_process'; import path from 'node:path'; import fs from 'node:fs';
const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const args = process.argv.slice(2); const SH = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null; if (SH) fs.mkdirSync(SH, { recursive: true });
const shot = (p, name) => (SH ? p.screenshot({ path: path.join(SH, name) }) : null);
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 920 }, deviceScaleFactor: 1 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/favicon|404|allow-same-origin/.test(m.text())) errors.push(m.type() + ': ' + m.text()); });
const fail = []; const check = (ok, msg, extra) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg + (extra !== undefined && !ok ? '  → ' + JSON.stringify(extra).slice(0, 900) : '')); if (!ok) fail.push(msg); };
const E = (fn, arg) => page.evaluate(fn, arg); const wait = (ms = 250) => page.waitForTimeout(ms);
await page.goto(srv.url + '#code'); await page.waitForSelector('.code', { timeout: 30000 }); await wait(800);
await E(async () => { const { shell } = await import('/src/core/shell.js'); window.__code = () => shell.instance('code'); window.__ba = () => shell.instance('code').blockApp; });
const stepText = () => E(() => document.querySelector('.ba-panel .ba-step.now')?.textContent || (document.querySelector('.ba-celebrate') ? 'DONE' : ''));
const AI = (name, args) => E(async ([n, a]) => { const t = window.__code().aiTools().find((x) => x.name === n); return t ? await t.run(a || {}) : { error: 'no tool ' + n }; }, [name, args]);

/* ---- lesson 1 through the template dialog ---- */
await E(async () => { const { commands } = await import('/src/core/commands.js'); commands.run('code.blockapp'); }); await wait(400);
await page.locator('.modal .code-lessons .code-template', { hasText: 'Your first app' }).click();
await page.waitForSelector('.ba-panel .ba-step.now', { timeout: 20000 }); await wait(400);
check((await stepText()).includes('drag a Button'), 'lesson 1 starts at step 1', await stepText());
await shot(page, 'e2e2-lesson-start.png');
await E(() => window.__ba().designer.addComponent('button')); await wait(700);
check((await stepText()).includes('change its Text'), 'adding a button ticks step 1', await stepText());
await E(() => { const b = window.__ba(); const c = b.app.screens[0].components[0]; b.designer.edit('x', () => { c.props.text = 'Press me'; }); }); await wait(700);
check((await stepText()).includes('drag a Text'), 'changing the text ticks step 2', await stepText());
await E(() => window.__ba().designer.addComponent('label')); await wait(700);
check((await stepText()).includes('Open Blocks'), 'adding a text ticks step 3', await stepText());
check(await page.locator('.ba-panel .btn', { hasText: 'Open Blocks' }).count() === 1, 'the step offers an Open Blocks button');
await page.locator('.ba-panel .btn', { hasText: 'Open Blocks' }).click(); await wait(800);
check(await E(() => window.__ba().view) === 'blocks', 'Open Blocks switches to the Blocks view');
let r = await AI('app_add_blocks', { blocks: { type: 'ea_on_event', fields: { COMP: 'Button1', EVENT: 'click' } } }); await wait(800);
check(r.ok && r.runs, 'AI tool app_add_blocks adds an event block', r);
check((await stepText()).includes('set … Text to'), 'the event ticks step 4', await stepText());
const evId = r.id;
r = await AI('app_remove_blocks', { id: evId }); await wait(300);
r = await AI('app_add_blocks', { blocks: { type: 'ea_on_event', fields: { COMP: 'Button1', EVENT: 'click' }, inputs: { DO: { block: { type: 'ea_set', fields: { COMP: 'Text1', PROP: 'text' }, inputs: { VALUE: { block: { type: 'text', fields: { TEXT: 'Yay!' } } } } } } } } }); await wait(900);
check(r.ok && /Text1\.text = 'Yay!'/.test(r.code), 'nested blocks become readable code', r);
check((await stepText()).includes('Press Run'), 'set Text inside the event ticks step 5', await stepText());
await page.locator('.code-block-host > .ba:visible .ba-bar .btn', { hasText: /^Run/ }).click(); await wait(1500);
const fr = await (await page.$('.code-block-host > .ba:visible .ba-frame')).contentFrame(); await fr.click('.ea-btn'); await wait(900);
check((await stepText()) === 'DONE', 'running and clicking finishes the lesson', await stepText());
await shot(page, 'e2e2-lesson-done.png');
const saved = await E(() => JSON.parse(window.__ba().app ? JSON.stringify(window.__ba().app.lesson) : 'null'));
check(saved && saved.step === 6, 'lesson progress is kept in the app', saved);

/* ---- Check my app ---- */
r = await AI('app_add_blocks', { blocks: { type: 'ea_on_event', fields: { COMP: 'Gone9', EVENT: 'click' } } }); await wait(400);
await AI('app_add_thing', { type: 'button', name: 'Lonely' }); await wait(400);
await page.locator('.code-block-host > .ba:visible .ba-bar .btn', { hasText: 'Check my app' }).click(); await wait(600);
const checks = await E(() => [...document.querySelectorAll('.code-block-host > .ba:not([style*="none"]) .ba-check')].map((x) => x.className.replace('ba-check ', '') + ': ' + x.textContent));
check(checks.some((t) => t.startsWith('error') && t.includes('Gone9')), 'the checker finds a block that uses a missing name', checks);
check(checks.some((t) => t.startsWith('tip') && t.includes('Lonely')), 'the checker finds a button that does nothing', checks);
check(checks.some((t) => t.includes('nothing inside')), 'the checker finds an empty event', checks);
await shot(page, 'e2e2-check.png');
const tc = await AI('app_check'); check(/Gone9/.test(tc), 'AI tool app_check reports the same problems', tc);
await page.locator('.ba-check.error .btn', { hasText: 'Show block' }).first().click(); await wait(500);
check(await E(() => window.__ba().view) === 'blocks', 'Show block opens the Blocks view');

/* ---- AI describe / set property / run ---- */
const d = await AI('app_describe'); check(/Button1/.test(d) && /Text1/.test(d) && /Top blocks/.test(d), 'AI tool app_describe lists things and blocks', d.slice(0, 300));
const ref = await AI('app_block_reference'); check(/ea_on_event \[event \(top block\)\]/.test(ref) && /ea_set \[statement\]/.test(ref) && ref.length > 3000, 'AI tool app_block_reference lists the blocks', ref.slice(0, 200));
r = await AI('app_set_property', { name: 'Text1', prop: 'fontSize', value: '40' }); check(r.ok && r.value === 40, 'app_set_property converts numbers', r);
r = await AI('app_set_property', { name: 'Text1', prop: 'nope', value: 1 }); check(!!r.error && /fontSize/.test(r.error), 'app_set_property explains unknown settings', r);
r = await AI('app_add_blocks', { blocks: { type: 'ea_on_start', inputs: { DO: { block: { type: 'ea_print', inputs: { WRONG: { block: { type: 'text', fields: { TEXT: 'x' } } } } } } } } });
check(/ea_print has no input WRONG \(its inputs: VALUE\)/.test(r.error || ''), 'wrong input names get a helpful error', r);
r = await AI('app_add_blocks', { blocks: { type: 'ea_on_start', inputs: { DO: { block: { type: 'ea_print', inputs: { VALUE: { block: { type: 'text', fields: { TEXT: 'hello from AI' } } } } } } } } });
check(r.ok, 'a start block with a print is added', r);
r = await AI('app_run', { seconds: 1.5 }); check(/hello from AI/.test(r.console), 'AI tool app_run returns what the app printed', r);
r = await AI('app_add_blocks', { blocks: { type: 'not_a_block' } }); check(/Unknown block type/.test(r.error || ''), 'bad block types are refused with a reason', r);

/* ---- undo in Blocks: one Ctrl+Z undoes one change ---- */
await E(() => window.__ba().show('blocks')); await wait(400);
const count0 = await E(() => window.__ba().workspace.getTopBlocks(false).length);
await page.click('.code-block-host > .ba:visible .blk-host .blocklyMainBackground', { position: { x: 400, y: 600 } }); await wait(200);
await page.keyboard.press('Control+z'); await wait(500);
const count1 = await E(() => window.__ba().workspace.getTopBlocks(false).length);
check(count1 === count0 - 1, 'Ctrl+Z in Blocks undoes exactly one change', { count0, count1 });
await page.keyboard.press('Control+Shift+z'); await wait(500);
const count2 = await E(() => window.__ba().workspace.getTopBlocks(false).length);
check(count2 === count0, 'Ctrl+Shift+Z redoes it', { count0, count2 });

/* ---- exports ---- */
const page2 = await browser.newPage({ viewport: { width: 420, height: 760 } }); const err2 = []; page2.on('pageerror', (e) => err2.push(e.message));
const exported = await E(async () => { const m = await import('/src/apps/code/blocks/app-runtime.js'); const b = window.__ba(); return m.appPage(b.app, b.code('export'), { title: b.app.name }); });
await page2.setContent(exported); await page2.waitForTimeout(800);
await page2.click('.ea-btn'); await page2.waitForTimeout(400);
check((await page2.textContent('.ea-label')).includes('Yay!'), 'the exported web page runs the blocks', await page2.textContent('.ea-label'));
// code files
const files = await E(async () => { const b = window.__ba(); b.show('code'); await new Promise((r) => setTimeout(r, 300)); document.querySelector('.code-block-host > .ba:not([style*="none"]) .ba-code-note .btn:last-child').click(); await new Promise((r) => setTimeout(r, 600)); const { project } = await import('/src/core/project.js'); const st = project.data('code'); return Object.fromEntries(Object.entries(st.files).filter(([k]) => k.includes('-code/'))); });
const names = Object.keys(files); check(names.some((n) => n.endsWith('/app.js')) && names.some((n) => n.endsWith('/runtime.js')) && names.some((n) => n.endsWith('/index.html')), 'Turn into code files makes index.html, app.js and runtime.js', names);
check(await E(() => window.__code().blockApp === null || !document.querySelector('.code-blocks-mode')), 'after turning into code files the code editor shows app.js');
const dir = names[0].split('/')[0];
await page2.route('http://exported.test/**', (route) => { const f = files[dir + '/' + route.request().url().replace('http://exported.test/', '')]; route.fulfill({ status: f == null ? 404 : 200, body: f || '', contentType: route.request().url().endsWith('.js') ? 'text/javascript' : route.request().url().endsWith('.css') ? 'text/css' : 'text/html' }); });
await page2.goto('http://exported.test/index.html'); await page2.waitForTimeout(800);
await page2.click('.ea-btn'); await page2.waitForTimeout(400);
check((await page2.textContent('.ea-label')).includes('Yay!'), 'the code files run on their own in a browser', await page2.textContent('body'));
check(err2.length === 0, 'no errors in exported pages', err2);
await shot(page2, 'e2e2-exported.png');

/* ---- every template runs without errors ---- */
const tpl = await E(async () => (await import('/src/apps/code/blocks/templates-blocks.js')).BLOCK_TEMPLATES.map((t) => t.id));
for (const id of tpl) {
  const before = errors.length;
  let file;
  if (id === 'blank') { await E(() => { window.__nb = window.__code().newBlockApp('blank'); }); await page.waitForSelector('.modal input'); await page.fill('.modal input', 'Empty test'); await page.press('.modal input', 'Enter'); file = await E(() => window.__nb); }
  else file = await E(async (id) => window.__code().newBlockApp(id), id);
  await wait(1400);
  if (!file) { check(false, 'template ' + id + ' made a file'); continue; }
  await page.locator('.code-block-host > .ba:visible .ba-bar .btn', { hasText: /^Run/ }).click(); await wait(1600);
  const logs = await E(() => [...document.querySelectorAll('.ba:not([style*="none"]) .ba-log-error')].map((x) => x.textContent));
  check(errors.length === before && logs.length === 0, 'template ' + id + ' runs without errors', { logs, errs: errors.slice(before) });
  if (['turtle', 'catch', 'quiz', 'todo'].includes(id)) { await wait(id === 'turtle' ? 400 : 600); await shot(page, `template-${id}.png`); }
}
console.log('errors:', errors.length ? errors.slice(0, 12) : 'none');
console.log(fail.length ? `FAILED ${fail.length}` : 'ALL PASSED');
await browser.close(); await srv.close?.(); process.exit(fail.length ? 1 : 0);
