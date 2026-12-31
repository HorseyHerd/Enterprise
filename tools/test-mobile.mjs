// Phones and tablets: opens every app at phone, phone-held-sideways and tablet sizes with touch, and fails on errors,
// on anything that sticks out past the edge of the screen, and when the phone controls don't work: the tab bar, the
// Apps sheet, the ⋯ menu, side panels as drawers and the back button. Music is also played with real finger gestures
// (swipes, taps, long presses, pinches): a swipe scrolls and never moves a clip or adds a note.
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
const APPS = get('--apps', 'home,ai,video,effects,photo,design,3d,character,texture,floorplan,audio,code,engine,server,writings,sheets,presents,pdf,plan,diagrams,data,learn').split(',');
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

/** Real finger input (pointerType "touch", native scrolling, touch-action applies), sent the way a touch screen sends it. */
async function fingers(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i, radiusX: 4, radiusY: 4, force: 1 })) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const move = async (from, to, steps, ms) => { for (let i = 1; i <= steps; i++) { await send('touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * i / steps, y + (to[k][1] - y) * i / steps])); await wait(ms / steps); } };
  return {
    async tap(x, y) { await send('touchStart', [[x, y]]); await wait(40); await send('touchEnd', []); await wait(60); },
    async doubleTap(x, y) { await this.tap(x, y); await wait(90); await this.tap(x, y); },
    async press(x, y, ms = 800) { await send('touchStart', [[x, y]]); await wait(ms); await send('touchEnd', []); await wait(80); },
    async swipe(x0, y0, x1, y1, { hold = 0 } = {}) { await send('touchStart', [[x0, y0]]); if (hold) await wait(hold); await move([[x0, y0]], [[x1, y1]], 12, 250); await send('touchEnd', []); await wait(80); },
    async pinch(cx, cy, d0, d1) { const a = [[cx - d0 / 2, cy], [cx + d0 / 2, cy]]; await send('touchStart', a); await move(a, [[cx - d1 / 2, cy], [cx + d1 / 2, cy]], 10, 250); await send('touchEnd', []); await wait(80); },
  };
}

/** Music with fingers: the gestures people use on a phone (and the layouts on the other sizes). */
async function musicChecks(page, size) {
  const T = await fingers(page); const wait = (ms) => page.waitForTimeout(ms);
  const box = (sel) => page.evaluate((sel) => { const e = [...document.querySelectorAll('.app-view.active ' + sel)].find((x) => x.getBoundingClientRect().width > 0); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; }, sel);
  const song = () => page.evaluate(async () => { const { project } = await import('./src/core/project.js'); const st = project.data('audio', () => ({})); return JSON.parse(JSON.stringify(st.sessions.find((x) => x.id === st.active))); });
  const dock = () => page.evaluate(() => { const d = document.querySelector('.app-view.active .au-dock'); return d.style.display === 'none' ? 0 : Math.round(d.getBoundingClientRect().height); });
  const room = () => page.evaluate(() => { const v = document.querySelector('.app-view.active'); return v.querySelector('.au').clientHeight - v.querySelector('.au-toolbar').offsetHeight; });
  const sel = () => page.evaluate(() => document.querySelector('.app-view.active .au-clip.sel')?.dataset.clip || null);
  const back = () => page.evaluate(async () => (await import('./src/core/device.js')).device.back());
  await page.evaluate(() => { location.hash = 'audio'; }); await wait(1000);
  await page.evaluate(() => [...document.querySelectorAll('.app-view.active .au-empty button')].find((b) => /Song starter/.test(b.textContent))?.click()); await wait(500);
  await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => /Create song/.test(b.textContent))?.click()); await wait(4000);
  await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
  const S = await song(); const ch = S.clips.find((c) => c.type === 'notes');
  check(!!ch, `${size} music: the song starter makes a song`); if (!ch) return;
  const wide = page.viewportSize().width > 760; // tablets keep the computer's toolbar, which may take two rows
  const tb = await box('.au-toolbar'); check(tb.h <= (wide ? 90 : 56), `${size} music: the toolbar is ${wide ? 'at most two rows' : 'one row'} (${Math.round(tb.h)}px)`);
  const sc = await box('.au-scroll'); check(sc.h > 150 && sc.w >= 250, `${size} music: the tracks have room (${Math.round(sc.w)}×${Math.round(sc.h)})`);
  if (size === 'tablet') { check(await page.locator('.app-view.active .au-side.as-drawer').count() === 1, 'tablet music: the track settings slide in instead of taking room'); return; }
  let cb = await box(`.au-clip[data-clip="${ch.id}"]`); const lane = (x) => Math.max(cb.l, sc.l) + x;
  await T.swipe(Math.min(cb.r, sc.r) - 20, cb.y, lane(20), cb.y); await wait(600);
  const left = await page.evaluate(() => document.querySelector('.app-view.active .au-scroll').scrollLeft);
  check(left > 50 && (await song()).clips.find((c) => c.id === ch.id).start === ch.start && !(await sel()), `${size} music: a swipe across a clip scrolls and leaves the clip where it was`);
  await page.evaluate(() => { document.querySelector('.app-view.active .au-scroll').scrollLeft = 0; }); await wait(200);
  cb = await box(`.au-clip[data-clip="${ch.id}"]`); await T.tap(lane(40), cb.y); await wait(400);
  check((await sel()) === ch.id && !!(await box('.au-clipbar.on')), `${size} music: tapping a clip selects it and shows its buttons`);
  await T.swipe(lane(40), cb.y, lane(170), cb.y); const moved = (await song()).clips.find((c) => c.id === ch.id).start;
  check(moved > ch.start, `${size} music: a selected clip drags to a new time`);
  await page.locator('.appbar-undo, .appbar button[aria-label="Undo"]').first().click(); await wait(300);
  check((await song()).clips.find((c) => c.id === ch.id).start === ch.start, `${size} music: Undo in the app bar puts the clip back`);
  await page.locator('.app-view.active .au-clipbar button[aria-label="Done"]').click().catch(() => { }); await wait(300);
  const beat = S.clips.find((c) => c.type !== 'notes'); const bb = await box(`.au-clip[data-clip="${beat.id}"]`);
  await T.press(Math.max(bb.l, sc.l) + 40, bb.y, 800); await wait(300);
  check(await page.locator('.menu-sheet, .menu').count() > 0 && (await song()).clips.find((c) => c.id === beat.id).start === beat.start, `${size} music: holding a clip opens its menu and does not move it`);
  await back(); await wait(300);
  if (await page.locator('.app-view.active .au-clipbar.on').count()) { await page.locator('.app-view.active .au-clipbar button[aria-label="Done"]').click(); await wait(300); }
  await T.pinch(sc.x, Math.min((await box('.au-lanes')).b, sc.b) - 20, 60, 200); await wait(500);
  check(await page.evaluate(() => document.querySelector('.app-view.active .au-lanes').getBoundingClientRect().width) > 2500, `${size} music: two fingers on the tracks zoom in`);
  await page.evaluate(() => { const v = document.querySelector('.app-view.active'); v.querySelector('.au-scroll').scrollLeft = 0; }); await wait(300);
  cb = await box(`.au-clip[data-clip="${ch.id}"]`); await T.doubleTap(lane(40), cb.y); await wait(800);
  const d = await dock(), R = await room();
  check(d > 0 && (size === 'sideways' ? d >= R - 2 : d / R > 0.5 && d / R < 0.75), `${size} music: double-tapping a clip opens the piano roll (${d} of ${R}px)`);
  const grip = await box('.au-grip'); check(grip?.h >= 20, `${size} music: the piano roll's handle is easy to grab (${grip && Math.round(grip.h)}px)`);
  if (size === 'phone') { await T.swipe(grip.x, grip.y, grip.x, grip.y - 120); check((await dock()) > d + 90, 'phone music: dragging the handle up makes the piano roll taller'); }
  const cv = await box('.proll-canvas'); const notes = async () => (await song()).clips.find((c) => c.id === ch.id).notes.length; const n0 = await notes();
  await T.swipe(cv.x + 40, cv.t + cv.h * 0.55, cv.x + 40, cv.t + cv.h * 0.3); await T.swipe(cv.x + 120, cv.t + cv.h * 0.45, cv.x - 60, cv.t + cv.h * 0.45); await wait(700);
  await T.pinch(cv.x + 30, cv.t + cv.h * 0.45, 60, 200); await wait(300);
  check((await notes()) === n0, `${size} music: swiping and pinching the piano roll add no notes`);
  for (let i = 0; i < 4; i++) await T.swipe(cv.x - 30, cv.t + cv.h * 0.3, cv.x - 30, cv.t + cv.h * 0.85); // up to the high notes, where the chords aren't
  await wait(900); await T.tap(cv.x + 30, cv.t + cv.h * 0.4); await wait(300);
  check((await notes()) === n0 + 1, `${size} music: tapping an empty spot in the piano roll adds a note`);
  check(await back() && (await dock()) === 0, `${size} music: Back closes the piano roll`);
}

/** The open drawer can be seen: not hidden, a real size, and inside the screen. */
const shownDrawer = () => {
  const p = document.querySelector('.app-view.active .drawer-open'); if (!p) return false;
  const b = p.getBoundingClientRect();
  return getComputedStyle(p).visibility === 'visible' && b.width >= 200 && b.height >= 150 && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1;
};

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
    check(await page.locator('.app-view.active .drawer-open').count() === 1 && await page.locator('.drawer-scrim').count() === 1 && await page.evaluate(shownDrawer), 'phone: a drawer opens over the app, in view');
    const closedDrawer = await back(); await page.waitForTimeout(400);
    check(closedDrawer && !(await page.locator('.app-view.active .drawer-open').count()), 'phone: Back closes the drawer');
    check(await back() === false, 'phone: with nothing open, Back is left to the app (Home, then leaving)');
  }
  if (APPS.includes('audio')) await musicChecks(page, size);
  if (size === 'tablet') {
    await page.evaluate(() => { location.hash = '3d'; }); await page.waitForTimeout(1500);
    const r = await page.evaluate(() => {
      const v = document.querySelector('.app-view.active'); const side = v.querySelector('.as-drawer'); const vp = v.querySelector('.se-view');
      return { side: !!side, hidden: side ? getComputedStyle(side).visibility === 'hidden' : false, view: Math.round(vp?.getBoundingClientRect().width || 0) };
    });
    check(r.side && r.hidden, '3D on a tablet: the scene list slides in instead of taking room');
    check(r.view >= 450, `3D on a tablet: the viewport keeps its room (${r.view}px wide)`);
    await page.locator('.appbar-drawer').first().click(); await page.waitForTimeout(400);
    check(await page.locator('.app-view.active .as-drawer.drawer-open').count() === 1 && await page.evaluate(shownDrawer), 'tablet: the drawer opens, in view');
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
