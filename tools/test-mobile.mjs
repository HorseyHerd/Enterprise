// Phones and tablets: opens every app at phone, phone-held-sideways and tablet sizes with touch, and fails on errors,
// on anything that sticks out past the edge of the screen, and when the phone controls don't work: the tab bar, the
// Apps sheet, the ⋯ menu, side panels as drawers and the back button.
// With --web it also checks the web app made by `node tools/build-web.mjs` (run that first): it installs (manifest,
// icons, offline copy), opens offline, and runs without the desktop service.
// Usage: node tools/test-mobile.mjs [--apps home,ai,...] [--sizes phone,sideways,tablet] [--web] [--shots dir]
import { startServer } from '../server/enterprise-server.js';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const APPS = get('--apps', 'home,ai,video,effects,photo,design,3d,floorplan,audio,code,engine,server,writings,sheets,presents,pdf,plan,diagrams,data,learn').split(',');
const SIZES = get('--sizes', 'phone,sideways,tablet').split(',');
const shots = get('--shots', null); if (shots) fs.mkdirSync(shots, { recursive: true });
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const { chromium, devices } = pw;

const DEVICES = {
  phone: { ...devices['Pixel 7'] },
  sideways: { ...devices['Pixel 7'], viewport: { width: devices['Pixel 7'].viewport.height, height: devices['Pixel 7'].viewport.width } },
  tablet: { ...devices['iPad Pro 11'] },
};
const failures = []; let passed = 0;
const check = (ok, what) => { if (ok) passed++; else { failures.push(what); console.log('  ✗', what); } };
const IGNORE = /favicon|net::ERR_|Failed to load resource|11434|1234/;

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const srv = await startServer({ port: 0, injectToken: true, log: () => { } });

/** Elements of the open app that reach past the screen's sides without being inside something that scrolls or clips. */
const overflowing = () => {
  const vw = innerWidth, view = document.querySelector('.app-view.active');
  const clipped = (el) => {
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.contain.includes('paint')) { const b = a.getBoundingClientRect(); if (b.left >= -1 && b.right <= vw + 1) return true; }
      if (a === view) break;
    }
    return false;
  };
  const bad = [];
  for (const el of view?.querySelectorAll('*') || []) {
    if (el.closest('.app-side, [data-drawer]:not([data-drawer="off"]), .drawer-scrim, .as-drawer')) continue;
    const b = el.getBoundingClientRect(); if (!b.width || !b.height || (b.right <= vw + 1 && b.left >= -1)) continue;
    if (getComputedStyle(el).visibility === 'hidden' || clipped(el)) continue;
    const p = el.parentElement, pb = p?.getBoundingClientRect(); if (pb && (pb.right > vw + 1 || pb.left < -1) && !clipped(p)) continue; // report the outermost only
    bad.push(String((el.className?.baseVal ?? el.className) || el.tagName).split(' ').slice(0, 2).join('.'));
  }
  return { page: document.scrollingElement.scrollWidth > vw + 1, bad: [...new Set(bad)].slice(0, 6) };
};

for (const size of SIZES) {
  console.log(`\n${size} (${DEVICES[size].viewport.width}×${DEVICES[size].viewport.height})`);
  const ctx = await browser.newContext({ ...DEVICES[size], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  let errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.dismiss());
  await page.goto(srv.url + '#home');
  await page.waitForSelector('.dock', { timeout: 20000 });
  await page.waitForTimeout(800);
  const cls = await page.evaluate(() => document.documentElement.className);
  check(/\bis-touch\b/.test(cls), `${size}: the page knows it is a touch screen`);
  if (size === 'phone') check(/\bis-phone\b/.test(cls), 'phone: phone layout');
  if (size === 'sideways') check(/\bis-short\b/.test(cls), 'sideways: short-screen layout');
  if (size === 'tablet') check(/\bis-medium\b/.test(cls), 'tablet: mid-size layout');

  for (const id of APPS) {
    errors = [];
    await page.evaluate((id) => { location.hash = id; }, id);
    try { await page.waitForSelector(`.app-view[data-app="${id}"].active > :not(.loading-block)`, { timeout: 20000 }); } catch { errors.push('did not finish loading'); }
    await page.waitForTimeout(1000);
    const appErr = await page.$(`.app-view[data-app="${id}"] .app-error`);
    if (appErr) errors.push((await appErr.innerText()).slice(0, 300));
    const o = await page.evaluate(overflowing);
    check(!errors.length, `${size} ${id}: opens without errors${errors.length ? ' (' + errors.join(' | ') + ')' : ''}`);
    check(!o.page && !o.bad.length, `${size} ${id}: nothing sticks out past the screen${o.page ? ' (the page scrolls sideways)' : ''}${o.bad.length ? ' (' + o.bad.join(', ') + ')' : ''}`);
    if (shots) await page.screenshot({ path: path.join(shots, `${size}-${id}.png`) });
    await page.keyboard.press('Escape').catch(() => { });
  }

  // The controls that only phones and tablets have.
  const back = () => page.evaluate(async () => (await import('./src/core/device.js')).device.back());
  if (size === 'phone') {
    await page.evaluate(() => { location.hash = 'video'; }); await page.waitForTimeout(1200);
    const tabs = await page.$$eval('.dock.tabbar .tab-item', (b) => b.map((x) => x.textContent.trim()));
    check(tabs.length >= 4 && tabs[0] === 'Home' && tabs.at(-1) === 'Apps', `phone: tab bar with Home, recent apps and Apps (${tabs.join(', ')})`);
    await page.locator('.dock.tabbar .tab-item', { hasText: 'Apps' }).click(); await page.waitForTimeout(500);
    check(await page.locator('.switcher-modal .switch-tile').count() >= 20, 'phone: the Apps sheet lists every app');
    const closedSheet = await back(); await page.waitForTimeout(500);
    check(closedSheet && !(await page.locator('.switcher-modal').count()), 'phone: Back closes the Apps sheet');
    await page.locator('.appbar-more').click(); await page.waitForTimeout(400);
    check(await page.locator('.menu-sheet').count() > 0, 'phone: ⋯ opens the menu as a sheet');
    await back(); await page.waitForTimeout(300);
    check(!(await page.locator('.menu-sheet').count()), 'phone: Back closes the menu');
    const drawerBtns = await page.$$eval('.appbar-drawer', (b) => b.map((x) => x.getAttribute('aria-label') || x.title));
    check(drawerBtns.length >= 2, `phone: Video's side panels become drawers (${drawerBtns.join(', ')})`);
    await page.locator('.appbar-drawer').first().click(); await page.waitForTimeout(400);
    check(await page.locator('.app-view.active .drawer-open').count() === 1 && await page.locator('.drawer-scrim').count() === 1, 'phone: a drawer opens over the app');
    const closedDrawer = await back(); await page.waitForTimeout(400);
    check(closedDrawer && !(await page.locator('.app-view.active .drawer-open').count()), 'phone: Back closes the drawer');
    check(await back() === false, 'phone: with nothing open, Back is left to the app (Home, then leaving)');
  }
  if (size === 'tablet') {
    await page.evaluate(() => { location.hash = '3d'; }); await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const v = document.querySelector('.app-view.active'); const side = v.querySelector('.as-drawer'); const vp = v.querySelector('.se-view');
      return { side: !!side, hidden: side ? getComputedStyle(side).visibility === 'hidden' : false, view: Math.round(vp?.getBoundingClientRect().width || 0) };
    });
    check(r.side && r.hidden, '3D on a tablet: the scene list slides in instead of taking room');
    check(r.view >= 450, `3D on a tablet: the viewport keeps its room (${r.view}px wide)`);
    await page.locator('.appbar-drawer').first().click(); await page.waitForTimeout(400);
    check(await page.locator('.app-view.active .as-drawer.drawer-open').count() === 1, 'tablet: the drawer opens');
    await page.locator('.drawer-scrim').click({ position: { x: 600, y: 300 } }); await page.waitForTimeout(400);
    check(!(await page.locator('.app-view.active .drawer-open').count()), 'tablet: tapping beside the drawer closes it');
  }
  await ctx.close();
}

// The web app (GitHub Pages, iPhone and iPad, the zip): the www folder served under a sub-path, like Pages does.
if (args.includes('--web')) {
  console.log('\nweb app');
  const www = path.join(root, 'www');
  if (!fs.existsSync(path.join(www, 'index.html'))) { check(false, 'web: www/index.html exists (run node tools/build-web.mjs first)'); }
  else {
    const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
    let offline = false;
    const web = http.createServer((q, s) => {
      if (offline) { q.socket.destroy(); return; }
      const u = decodeURIComponent(new URL(q.url, 'http://x').pathname);
      if (!u.startsWith('/Enterprise/')) { s.writeHead(404).end(); return; }
      const f = path.join(www, u.slice('/Enterprise/'.length) || 'index.html');
      if (!f.startsWith(www + path.sep) && f !== www) { s.writeHead(403).end(); return; }
      fs.readFile(fs.existsSync(f) && fs.statSync(f).isDirectory() ? path.join(f, 'index.html') : f, (e, b) => {
        if (e) { s.writeHead(404).end(); return; }
        s.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }).end(b);
      });
    });
    await new Promise((r) => web.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${web.address().port}/Enterprise/`;
    const ctx = await browser.newContext({ ...DEVICES.phone, deviceScaleFactor: 1 });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(m.text().slice(0, 300)); });
    let loads = 0; page.on('load', () => loads++);
    await page.goto(base + '#home'); await page.waitForSelector('.dock', { timeout: 20000 });
    const info = await page.evaluate(async () => {
      const { platform } = await import('./src/core/platform.js');
      const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 15000))]);
      const man = await (await fetch(document.querySelector('link[rel=manifest]').href)).json();
      const icons = await Promise.all(man.icons.map(async (i) => (await fetch(new URL(i.src, document.querySelector('link[rel=manifest]').href))).status));
      await new Promise((r) => setTimeout(r, 1500)); // the offline copy is filled when the worker installs
      const names = await caches.keys(); const c = names.length ? await caches.open(names[0]) : null;
      return { kind: platform.kind, service: !!platform.service, sw: !!reg?.active, scope: reg?.scope, name: man.name, display: man.display, icons, maskable: man.icons.some((i) => i.purpose === 'maskable'), cache: names[0], cached: c ? (await c.keys()).length : 0 };
    });
    await page.waitForTimeout(1000);
    check(loads === 1, `web: the first visit is not reloaded when the offline copy takes over (${loads} loads)`);
    check(info.kind === 'web' && !info.service, `web: runs on its own, without the desktop service (${info.kind})`);
    check(info.sw && info.scope === base, `web: the offline copy is installed for the whole app (${info.scope})`);
    check(info.name === 'Enterprise' && info.display === 'standalone' && info.maskable && info.icons.every((s) => s === 200), 'web: installable (name, full-screen, icons including a maskable one)');
    check(/^enterprise-\d/.test(info.cache || '') && info.cached >= 40, `web: the app's own files are kept for offline use (${info.cache}, ${info.cached} files)`);
    offline = true; await ctx.setOffline(true);
    await page.reload(); await page.waitForSelector('.dock', { timeout: 20000 }).catch(() => { });
    await page.evaluate(() => { location.hash = 'writings'; });
    await page.waitForSelector('.app-view[data-app="writings"].active > :not(.loading-block)', { timeout: 20000 }).catch(() => { });
    check(await page.locator('.app-view[data-app="writings"].active').count() === 1, 'web: opens and starts an app with no internet');
    check(!errors.filter((e) => !/Failed to fetch|NetworkError|net::/.test(e)).length, `web: no errors${errors.length ? ' (' + errors.slice(0, 3).join(' | ') + ')' : ''}`);
    await ctx.close(); web.close();
  }
}

await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
