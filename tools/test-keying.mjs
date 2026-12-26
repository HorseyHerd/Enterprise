// Tests the green screen (Chroma key effect) of Enterprise Effects and Enterprise Video:
//  1. keying quality on test shots with known answers (an even studio screen; an uneven home screen with dark corners,
//     wrinkles, the subject's shadow and strong green spill; a blue screen), each with fine hair, a motion-blurred arm and
//     a see-through glass panel: matte, edges, leftovers, holes, color, spill, against fixed limits and against the keyer
//     it replaced (its numbers on the same shots in 2.0.0-dev.5),
//  2. the controls: gamma 0-100, clean up, solid subject, spill, shrink, evening out the screen's light (the clean plate),
//     the presets, and the preview views (matte, status, screen),
//  3. the panel in the real Effects app: one-click Green screen, Auto, Presets, Show (preview only, never in exports),
//     More settings, settings of an older project, and the AI tool.
// Run: npm run test:keying              (add --pics dir to save each keyed shot next to its source)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { startServer } from '../server/enterprise-server.js';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes('--' + k) ? args[args.indexOf('--' + k) + 1] : d);
const PICS = opt('pics', null); if (PICS) fs.mkdirSync(PICS, { recursive: true });
let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 700)}` : ''}`); };

const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
await page.goto(srv.url + '#home'); await page.waitForSelector('.dock', { timeout: 30000 });
const lib = fs.readFileSync(new URL('./keying-scenes.js', import.meta.url), 'utf8') + '\nwindow.KB = { makeScene, autoKey, keyShot, score, picture, seeThrough };\n';
await page.addScriptTag({ type: 'module', content: lib }); await page.waitForFunction(() => !!window.KB, null, { timeout: 30000 });

const E = (fn, a) => page.evaluate(fn, a);
await E(() => { window.__s = {}; for (const k of ['studio', 'home', 'blue']) { const s = (window.__s[k] = window.KB.makeScene(k)); s.key = window.KB.autoKey(s.canvas); } });
/** Key a shot with these settings: its scores, plus the mean opacity of what is see-through in truth. */
const key = (kind, params = {}, pic = null) => E(async ([kind, params, pic]) => {
  const s = window.__s[kind]; const out = window.KB.keyShot(s, [{ id: 'chromakey', params: { key: s.key, ...params } }]);
  const r = { ...window.KB.score(s, out), see: +window.KB.seeThrough(s, out).toFixed(4) };
  let opaque = 0; for (let i = 0; i < out.K.length; i += 4) if (out.Wt[i] - out.K[i] < 128) opaque++; r.opaque = opaque;
  if (pic) r.pic = await window.KB.picture(s, out);
  return r;
}, [kind, params, pic]);
const save = (r, name) => { if (PICS && r.pic) fs.writeFileSync(path.join(PICS, name), Buffer.from(r.pic.split(',')[1], 'base64')); };

/* ---------- 1. Keying quality ---------- */
{
  const OLD = { studio: { matte: 1.915, rmseEdge: 29.79, rmse: 11.01 }, home: { matte: 3.533, rmseEdge: 30.05, rmse: 16.06, bgBad: 3.28 }, blue: { matte: 2.67, rmseEdge: 46.62, rmse: 17.39 } };
  const LIMIT = {
    studio: { matte: 0.9, edge: 7, rmseEdge: 12, bgBad: 0.3, fgBad: 0.3, holes: 0.3 },
    home: { matte: 2.2, edge: 14, rmseEdge: 23, bgBad: 0.5, fgBad: 2, holes: 1, rmse: 10.5 },
    blue: { matte: 1.5, edge: 10, rmseEdge: 18, bgBad: 0.3, fgBad: 2, holes: 1, rmse: 8 },
  };
  for (const kind of ['studio', 'home', 'blue']) {
    const r = await key(kind, {}, PICS ? 1 : null); save(r, kind + '.png');
    console.log(`     ${kind}: ` + JSON.stringify({ ...r, pic: undefined }));
    const L = LIMIT[kind], O = OLD[kind];
    for (const [m, lim] of Object.entries(L)) ok(r[m] <= lim, `${kind} screen: ${m} ${r[m]} (limit ${lim})`);
    ok(r.rmseEdge <= O.rmseEdge * 0.65, `${kind} screen: edges (hair, blur, glass) far closer to the truth than the old keyer (${r.rmseEdge} vs ${O.rmseEdge})`);
    ok(r.rmse <= O.rmse * 0.6 && r.matte <= O.matte * 0.65, `${kind} screen: the whole picture far closer to the truth than the old keyer (${r.rmse} vs ${O.rmse})`);
    if (O.bgBad) ok(r.bgBad <= O.bgBad / 10, `${kind} screen: almost no screen left in dark corners, wrinkles and shadows (${r.bgBad}% vs ${O.bgBad}%)`);
    ok(Math.abs(r.spill) < 6, `${kind} screen: the subject's colors are not left green (or blue), nor pushed the other way (${r.spill})`);
  }
}

/* ---------- 2. The controls ---------- */
{
  const g = {}; for (const v of [0, 20, 50, 80, 100]) g[v] = await key('studio', { gamma: v });
  ok(g[0].see > g[20].see && g[20].see > g[50].see + 0.03 && g[50].see > g[80].see + 0.03 && g[80].see > g[100].see, 'gamma: higher removes more of what is see-through (hair, blur, glass), lower keeps it more solid', Object.values(g).map((r) => r.see));
  ok(g[50].matte < g[20].matte && g[50].matte < g[80].matte, 'gamma 50 leaves the matte as measured, closest to the truth', [g[20].matte, g[50].matte, g[80].matte]);
  ok(g[100].fgBad <= 0.3 && g[0].bgBad <= 0.3, 'gamma never opens holes in the solid subject or brings the screen back', [g[100].fgBad, g[0].bgBad]);
  const c0 = await key('home', { clean: 0 }), c40 = await key('home', { clean: 40 });
  ok(c40.bgLeft <= c0.bgLeft && c40.bgBad === 0 && c40.see < c0.see, 'Clean up the background clears faint leftovers (and thins see-through parts a little)', [c0.bgLeft, c40.bgLeft, c0.see, c40.see]);
  const s0 = await key('studio', { solid: 0 }), s60 = await key('studio', { solid: 60 });
  ok(s60.see > s0.see + 0.05, 'Solid subject makes see-through parts more solid', [s0.see, s60.see]);
  const p0 = await key('home', { plate: false }), p1 = await key('home', {});
  ok(p0.matte > p1.matte * 1.3 && p0.bgBad + p0.fgBad > p1.bgBad + p1.fgBad + 1, 'evening out the screen\'s light keys dark corners, wrinkles and shadows that one screen color cannot', { off: [p0.matte, p0.bgBad, p0.fgBad], on: [p1.matte, p1.bgBad, p1.fgBad] });
  const sp0 = await key('home', { spill: 0 }), sp100 = await key('home', { spill: 100 });
  ok(sp0.spill > p1.spill + 1 && p1.spill > sp100.spill, 'Spill removal takes the green light off the subject', [sp0.spill, p1.spill, sp100.spill]);
  const sh = await key('studio', { shrink: 2 }), gr = await key('studio', { shrink: -2 });
  ok(sh.opaque < g[50].opaque && gr.opaque > g[50].opaque, 'Shrink edges pulls the edge in; below zero it grows it', [sh.opaque, g[50].opaque, gr.opaque]);
  const fe = await key('studio', { feather: 4 });
  ok(fe.edge !== g[50].edge && fe.fgBad <= 0.3, 'Edge softness softens the edge without opening the subject', [fe.edge, fe.fgBad]);
  const { KEY_PRESETS } = await import('../src/apps/video/effects-lib.js');
  const pr = {}; for (const p of KEY_PRESETS) pr[p.id] = await key('studio', p.params);
  ok(Object.values(pr).every((r) => Number.isFinite(r.matte) && r.matte < 2.5 && r.bgBad <= 0.5), 'every preset keys the studio shot cleanly', Object.fromEntries(Object.entries(pr).map(([k, r]) => [k, [r.matte, r.bgBad]])));
  ok(pr.hair.see > pr.studio.see && pr.studio.see > pr.hard.see, 'Hair and fine detail keeps the most see-through detail, Hard edges the least', [pr.hair.see, pr.studio.see, pr.hard.see]);
  const home = { studio: await key('home', KEY_PRESETS.find((p) => p.id === 'studio').params), uneven: await key('home', KEY_PRESETS.find((p) => p.id === 'uneven').params) };
  ok(home.uneven.bgLeft <= home.studio.bgLeft && home.uneven.bgBad <= 0.3, 'Home or uneven screen leaves nothing of the uneven screen', [home.studio.bgLeft, home.uneven.bgLeft]);
  // the preview views
  const views = await E(() => {
    const s = window.__s.home; const tones = (v) => { const out = window.KB.keyShot(s, [{ id: 'chromakey', params: { key: s.key, view: v } }]); const K = out.K, W = out.Wt; let gray = true, opaque = true, greenish = 0; const set = new Set();
      for (let i = 0; i < K.length; i += 4) { if (Math.abs(K[i] - K[i + 1]) > 2 || Math.abs(K[i + 1] - K[i + 2]) > 10) gray = false; if (Math.abs(K[i] - W[i]) > 2) opaque = false; if (K[i + 1] > K[i] + 20 && K[i + 1] > K[i + 2] + 20) greenish++; set.add(Math.round(K[i] / 8)); } // nearest step of 8: the output's dither (±1 level) stays in its tone
      return { gray, opaque, tones: set.size, greenish: greenish / (K.length / 4) }; };
    return { matte: tones(1), status: tones(2), screen: tones(3) };
  });
  ok(views.matte.gray && views.matte.opaque && views.matte.tones > 8, 'Show Matte: an opaque black-and-white matte with soft grays', views.matte);
  ok(views.status.gray && views.status.opaque && views.status.tones <= 3, 'Show Status: kept, removed and see-through in three tones', views.status);
  ok(views.screen.opaque && views.screen.greenish > 0.99, 'Show Screen: the screen Enterprise found, filled in behind the subject', views.screen);
}

/* ---------- 3. The panel in the Effects app ---------- */
{
  const fxApp = '.app-view[data-app="effects"]';
  await E(() => (location.hash = 'effects'));
  await page.waitForSelector(`${fxApp}.active > :not(.loading-block)`, { timeout: 30000 }); await page.waitForTimeout(600);
  await E(async () => {
    const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js');
    window.__ed = () => shell.instance('effects').editor; window.__inst = () => shell.instance('effects');
    const b = await window.__s.studio.canvas.convertToBlob({ type: 'image/png' });
    const a = await project.assets.add(new File([b], 'green-screen-test.png', { type: 'image/png' }));
    await window.__ed().addAsset(a?.id || a); await new Promise((r) => setTimeout(r, 300));
    const E1 = window.__ed(); const c = E1.seqCtx.seq.clips.find((x) => x.type === 'image'); E1.select([c.id]); E1.engine.seek?.(c.start + 0.1);
  });
  await page.waitForTimeout(500);
  await page.locator(`${fxApp} button`, { hasText: 'Green screen' }).first().click();
  await page.waitForFunction(() => !!document.querySelector('.app-view[data-app="effects"] .ed-key-view'), null, { timeout: 15000 }).catch(() => {});
  const fxState = () => E(() => { const c = window.__ed().primary(); const fx = c?.effects?.find((e) => e.type === 'chromakey'); return fx ? { id: fx.id, params: JSON.parse(JSON.stringify(fx.params)) } : null; });
  const st = await fxState();
  ok(!!st && /^#[0-9a-f]{6}$/.test(st.params.key) && parseInt(st.params.key.slice(3, 5), 16) > parseInt(st.params.key.slice(1, 3), 16) + 40, 'one-click Green screen adds the keyer with the screen color it found', st?.params.key);
  const labels = () => E(() => [...document.querySelectorAll('.app-view[data-app="effects"] .ed-fx-body .field-label, .app-view[data-app="effects"] .ed-fx-body .prop-label, .app-view[data-app="effects"] .ed-fx-body label, .app-view[data-app="effects"] .ed-fx-body span')].filter((el) => el.offsetParent).map((el) => el.textContent.trim()));
  let L = await labels();
  ok(['Screen color', 'Gamma', 'Clean up the background', 'Solid subject', 'Spill removal', 'Edge softness', 'Shrink edges'].every((t) => L.includes(t)), 'the main settings are in the panel: screen color, gamma, clean up, solid subject, spill, edge softness, shrink', L.slice(0, 40));
  ok(!L.includes('Strength') && !L.includes('Noise reduction'), 'the finer settings wait under More settings');
  await page.locator(`${fxApp} .ed-fx-more-head`).first().click(); await page.waitForTimeout(150); L = await labels();
  ok(['Strength', 'Screen balance', 'Noise reduction', 'Remove specks', 'Light wrap'].every((t) => L.includes(t)) && !L.includes('xmax'), 'More settings opens strength, balance, noise reduction, specks and light wrap', L.slice(0, 60));
  const tip = await E(() => [...document.querySelectorAll('.app-view[data-app="effects"] .ed-fx-body [data-tip]')].map((el) => el.dataset.tip).find((t) => /haze/.test(t)) || '');
  ok(/higher removes more/i.test(tip), 'Gamma explains itself in its tip', tip);
  // presets
  await page.locator(`${fxApp} .ed-key-tools button`, { hasText: 'Presets' }).first().click(); await page.waitForTimeout(200);
  await page.locator('.menu .menu-item', { hasText: 'Hair and fine detail' }).first().click(); await page.waitForTimeout(300);
  ok((await fxState()).params.gamma === 42 && (await fxState()).params.despot === 0, 'Presets: Hair and fine detail sets its gamma and keeps every speck of hair');
  await E(() => window.__inst().undo?.()); await page.waitForTimeout(200);
  ok((await fxState()).params.gamma === 50, 'a preset is one undo step');
  // the preview views never reach an export
  const segBtn = (t) => page.locator(`${fxApp} .ed-key-view button`, { hasText: t }).first();
  await segBtn('Matte').click(); await page.waitForTimeout(700);
  const mv = await E(async () => {
    const E1 = window.__ed(); const c = E1.primary(); const fx = c.effects.find((e) => e.type === 'chromakey'); const t = c.start + 0.1;
    const prev = await E1.engine.buildLayers(t), exp = await E1.engine.buildLayers(t, { forExport: true });
    const pv = (Ls) => Ls.flatMap((l) => l.effects || []).find((e) => e.id === 'chromakey')?.params.view;
    E1.engine.renderFrame?.(t); await new Promise((r) => setTimeout(r, 300));
    const cv = E1.engine.comp.canvas; const x = new OffscreenCanvas(cv.width, cv.height).getContext('2d'); x.drawImage(cv, 0, 0); const d = x.getImageData(0, 0, cv.width, cv.height).data;
    let gray = true, white = 0, black = 0; for (let i = 0; i < d.length; i += 16) { if (Math.abs(d[i] - d[i + 1]) > 3 || Math.abs(d[i + 1] - d[i + 2]) > 12) gray = false; if (d[i] > 240) white++; if (d[i] < 15) black++; }
    return { view: E1.engine.fxView?.get(fx.id), preview: pv(prev), exported: pv(exp), saved: fx.params.view, gray, white, black, hint: !!document.querySelector('.app-view[data-app="effects"] .ed-fx-body')?.textContent.includes('Exports always show the result') };
  });
  ok(mv.view === 1 && mv.preview === 1 && mv.gray && mv.white > 0 && mv.black > 0 && mv.hint, 'Show Matte turns the preview into the black-and-white matte', mv);
  ok(!mv.exported && !mv.saved, 'exports and the saved project always get the result, never the matte view', mv);
  await segBtn('Result').click(); await page.waitForTimeout(300);
  ok(await E(() => { const E1 = window.__ed(); const fx = E1.primary().effects.find((e) => e.type === 'chromakey'); return !E1.engine.fxView?.has(fx.id); }), 'Show Result goes back to the keyed picture');
  // Auto finds the screen color again
  await E(() => { const E1 = window.__ed(); const fx = E1.primary().effects.find((e) => e.type === 'chromakey'); E1.edit('test', () => { fx.params.key = '#ff00ff'; }); });
  await page.locator(`${fxApp} .ed-key-tools button`, { hasText: 'Auto' }).first().click(); await page.waitForTimeout(800);
  ok((await fxState()).params.key === st.params.key, 'Auto finds the screen color again', [(await fxState()).params.key, st.params.key]);
  // a project saved with the earlier keyer
  await E(() => { const E1 = window.__ed(); const fx = E1.primary().effects.find((e) => e.type === 'chromakey'); E1.edit('old', () => { fx.params = { key: '#2aad40', tolerance: 32, softness: 14, spill: 60, choke: 0, protect: false, protectEdge: 4, protectSpill: false }; }); E1.refresh(); });
  await page.waitForTimeout(400);
  const old = await fxState();
  ok(old.params.gamma === 50 && old.params.clean === 5 && old.params.plate === true && old.params.spill === 60 && old.params.key === '#2aad40', 'a project from the earlier keyer opens with the new settings at their defaults, keeping its screen color and spill', old.params);
  // the AI tool
  const ai = await E(async () => { const t = window.__inst().aiTools().find((x) => x.name === 'green_screen'); return t ? JSON.parse(JSON.stringify(await t.run({ gamma: 65, solid_subject: 25 }))) : { error: 'no tool' }; });
  ok(ai.ok && ai.gamma === 65 && ai.solid_subject === 25 && (await fxState()).params.gamma === 65, 'the AI tool can fine-tune gamma and the other settings when asked', ai);
  const ai2 = await E(async () => { const t = window.__inst().aiTools().find((x) => x.name === 'green_screen'); return JSON.parse(JSON.stringify(await t.run({ preset: 'uneven' }))); });
  ok(ai2.ok && ai2.preset === 'Home or uneven screen' && (await fxState()).params.clean === 12, 'the AI tool can apply a preset', ai2);
  // image clips are the right way up (WebGL does not turn a decoded ImageBitmap over; the engine hands it a canvas)
  const upright = await E(async () => {
    const { project } = await import('/src/core/project.js'); const E1 = window.__ed();
    const cv = new OffscreenCanvas(320, 180); const x = cv.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 320, 90); x.fillStyle = '#0000ff'; x.fillRect(0, 90, 320, 90);
    const a = await project.assets.add(new File([await cv.convertToBlob({ type: 'image/png' })], 'up-and-down.png', { type: 'image/png' }));
    const c = await E1.addAsset(a.id, { track: 'v1', start: 40 }); await new Promise((r) => setTimeout(r, 300));
    await E1.engine.renderFrame(41); await new Promise((r) => setTimeout(r, 200));
    const k = E1.engine.comp.canvas; const o = new OffscreenCanvas(k.width, k.height).getContext('2d'); o.drawImage(k, 0, 0);
    return { top: [...o.getImageData(k.width / 2, k.height * 0.25, 1, 1).data].slice(0, 3), bottom: [...o.getImageData(k.width / 2, k.height * 0.75, 1, 1).data].slice(0, 3), clip: !!c };
  });
  ok(upright.top[0] > 200 && upright.top[2] < 50 && upright.bottom[2] > 200 && upright.bottom[0] < 50, 'an image clip shows the right way up in the preview (it was upside down)', upright);
}

ok(errors.length === 0, 'no errors in the page', errors.slice(0, 5));
console.log(`\n${passed} ok, ${fails} failed`);
console.log(fails ? 'SOME CHECKS FAILED' : 'ALL PASSED');
await browser.close(); await srv.close?.();
process.exit(fails ? 1 : 0);
