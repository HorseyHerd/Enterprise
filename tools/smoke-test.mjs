// Smoke test: starts the local service, opens every app in Chromium, and fails on console errors.
// Usage: node tools/smoke-test.mjs [--shots dir] [--apps home,ai,...] [--size 1280x720]
import { startServer } from '../server/enterprise-server.js';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const shots = get('--shots', null);
const only = get('--apps', null);
const APPS = (only || 'home,ai,video,effects,photo,design,3d,audio,code,engine,server,writings,sheets,presents,pdf,plan,diagrams').split(',');
if (shots) fs.mkdirSync(shots, { recursive: true });
const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }

const srv = await startServer({ port: 0, injectToken: true, log: () => { } });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const [vw, vh] = (get('--size', '1440x900') || '1440x900').split('x').map(Number);
const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));

await page.goto(srv.url + '#home');
await page.waitForSelector('.dock', { timeout: 20000 });
await page.waitForTimeout(800);
for (const id of APPS) {
  await page.evaluate((id) => (location.hash = id), id);
  try { await page.waitForSelector(`.app-view[data-app="${id}"].active > :not(.loading-block)`, { timeout: 20000 }); } catch { errors.push(`[timeout] ${id} did not finish loading`); }
  await page.waitForTimeout(1200);
  const err = await page.$(`.app-view[data-app="${id}"] .app-error`);
  if (err) errors.push(`[app-error] ${id}: ` + (await err.innerText()).slice(0, 600));
  if (shots) await page.screenshot({ path: path.join(shots, id + '.png') });
  console.log('opened', id);
}
await browser.close(); await srv.close();
if (errors.length) { console.log('\nERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('\nAll apps opened without errors.');
process.exit(0);
