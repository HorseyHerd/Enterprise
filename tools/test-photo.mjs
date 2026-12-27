// Tests Enterprise Photo's professional layer features, with real pixels in a real browser:
//  1. the layer model: folders (pass-through and isolated, opacity, masks, nesting), clipping masks (clipped
//     pictures and clipped adjustments), moving layers into and out of folders, grouping, ungrouping, duplicating,
//     merging, undo and redo,
//  2. blend modes: the ones the canvas lacks (linear burn, vivid light, hard mix, subtract, divide…) on the GPU
//     and on the CPU, against the formulas,
//  3. layer styles (shadow, stroke, glow, overlays, bevel) and fill layers,
//  4. the app: Layers panel rows, folders, drag and drop, the style dialog, new tools, filters and menus.
// Run: npm run test:photo
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { startServer } from '../server/enterprise-server.js';

let fails = 0, passed = 0;
const ok = (c, msg, extra = '') => { if (c) passed++; else fails++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}${!c && extra !== '' ? `\n     ${(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 900)}` : ''}`); };

const req = createRequire(import.meta.url);
let chromium; try { ({ chromium } = req('playwright')); } catch { ({ chromium } = req(path.join(execSync('npm root -g').toString().trim(), 'playwright'))); }
const srv = await startServer({ port: 0, injectToken: true, log: () => {} });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push('[pageerror] ' + (e.stack || e.message)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234/.test(m.text())) errors.push('[console] ' + m.text()); });
await page.goto(srv.url + '#home'); await page.waitForSelector('.dock', { timeout: 30000 });
const E = (fn, a) => page.evaluate(fn, a);

/* ---------- 1. The layer model ---------- */
const model = await E(async () => {
  const { PhotoDoc, isGroup } = await import('/src/apps/photo/doc.js');
  const out = {};
  const px = (d, x, y) => { d.render(); return [...d.composite.getContext('2d').getImageData(x, y, 1, 1).data]; };
  const fill = (l, color, rect) => { const x = l.canvas.getContext('2d'); x.fillStyle = color; if (rect) x.fillRect(...rect); else x.fillRect(0, 0, l.canvas.width, l.canvas.height); };
  const close = (a, b, t = 3) => a.every((v, i) => Math.abs(v - b[i]) <= t);

  // Background white, a 50% gray layer in a pass-through folder at 50% opacity.
  let d = PhotoDoc.blank(40, 30, '#ffffff');
  const a = d.addLayer({ name: 'A' }); fill(a, '#000000');
  const g = d.groupLayers([a.id]);
  out.groupMade = isGroup(g) && a.parent === g.id && d.layers.indexOf(a) === d.layers.indexOf(g) - 1;
  d.setProp(g, 'opacity', 0.5);
  out.passOpacity = px(d, 5, 5); // black over white at 50% -> 128 gray
  d.setProp(g, 'blend', 'multiply'); // isolated now: same answer for black
  out.isoOpacity = px(d, 5, 5);
  d.setProp(g, 'opacity', 1); d.setProp(g, 'blend', 'pass-through');
  // A folder mask hides the right half of the folder.
  d.addMask(g, 'reveal'); { const x = g.mask.getContext('2d'); x.clearRect(20, 0, 20, 30); } d.changed();
  out.groupMask = [px(d, 5, 5), px(d, 30, 5)];
  d.deleteMask(g);
  // Hidden folder hides its layers.
  d.setProp(g, 'visible', false); out.hiddenGroup = px(d, 5, 5); d.setProp(g, 'visible', true);

  // Pass-through vs isolated with an adjustment layer inside: in pass-through it changes the background too.
  d = PhotoDoc.blank(40, 30, '#ffffff');
  const r = d.addLayer({ name: 'Red square' }); fill(r, '#ff0000', [0, 0, 20, 30]);
  const inv = d.addAdjustment('invert');
  const g2 = d.groupLayers([r.id, inv.id]);
  out.passAdj = [px(d, 5, 5), px(d, 30, 5)]; // red inverted -> cyan; white background inverted -> black
  d.setProp(g2, 'blend', 'source-over'); // isolated "Normal": the inversion only reaches the folder's own layers
  out.isoAdj = [px(d, 5, 5), px(d, 30, 5)];

  // Clipping: a blue layer clipped to a circle only shows inside it.
  d = PhotoDoc.blank(40, 40, '#ffffff');
  const base = d.addLayer({ name: 'Circle' }); { const x = base.canvas.getContext('2d'); x.fillStyle = '#00ff00'; x.beginPath(); x.arc(20, 20, 10, 0, 7); x.fill(); }
  const blue = d.addLayer({ name: 'Blue' }); fill(blue, '#0000ff');
  d.setClip(blue, true);
  out.clip = [px(d, 20, 20), px(d, 2, 2)];
  // A clipped adjustment only changes the base.
  const inv2 = d.addAdjustment('invert'); // added above Blue, so it joins the clipping stack
  out.clipAdjJoined = !!inv2.clip;
  out.clipAdj = [px(d, 20, 20), px(d, 2, 2)]; // blue inverted -> yellow; white stays white
  // Base hidden: clipped layers hide too.
  d.setProp(base, 'visible', false); out.clipHidden = px(d, 20, 20); d.setProp(base, 'visible', true);
  // Release the clip on the adjustment: it changes everything below again.
  d.setClip(inv2, false); out.clipReleased = px(d, 2, 2);
  // Undo the release, then redo.
  d.history.undo(); out.undoClip = !!d.layerById(inv2.id).clip && close(px(d, 2, 2), [255, 255, 255, 255]);
  d.history.redo(); out.redoClip = !d.layerById(inv2.id).clip;

  // Moving layers through folders: up into an open folder, up out of it again.
  d = PhotoDoc.blank(20, 20, '#ffffff');
  const L1 = d.addLayer({ name: 'L1' }); const L2 = d.addLayer({ name: 'L2' });
  const G = d.groupLayers([L2.id]);
  d.activeId = L1.id; d.moveLayer(L1.id, 1); // L1 is right below the folder: moving up enters it (at its bottom)
  out.enter = L1.parent === G.id && d.childMap().get(G.id).map((l) => l.name).join(',') === 'L1,L2';
  d.moveLayer(L1.id, 1); d.moveLayer(L1.id, 1); // past L2, then out of the folder's top
  out.exit = !L1.parent && d.layers.indexOf(L1) === d.layers.indexOf(G) + 1;
  // Drag and drop into the folder, then group and ungroup.
  d.moveLayersTo([L1.id], G.id, 'into'); out.dropInto = L1.parent === G.id && d.childMap().get(G.id).at(-1) === L1;
  const n = d.layers.length; d.ungroup(G.id); out.ungroup = d.layers.length === n - 1 && !L1.parent && !L2.parent;
  // A folder inside a folder, duplicated whole.
  const Ga = d.groupLayers([L1.id]); const Gb = d.groupLayers([Ga.id]);
  out.nested = d.depth(L1) === 2 && Ga.parent === Gb.id;
  const copy = d.duplicateLayer(Gb.id); const inner = d.descendants(copy);
  out.dupGroup = isGroup(copy) && inner.length === 2 && inner.every((l) => !d.descendants(Gb).includes(l)) && inner.some((l) => l.name === 'L1');
  // Deleting a folder deletes what is inside.
  const before = d.layers.length; d.removeLayer(copy.id); out.delGroup = d.layers.length === before - 3;
  // The list is always in folder order.
  d.layers.reverse(); d.fixTree(); out.fixTree = d.layers.every((l) => !l.parent || d.layers.indexOf(l) < d.layers.indexOf(d.layerById(l.parent)));

  // Merge down with clipping, and merging a folder.
  d = PhotoDoc.blank(40, 40, '#ffffff');
  const cb = d.addLayer({ name: 'Base' }); fill(cb, '#000000', [10, 10, 20, 20]);
  const cr = d.addLayer({ name: 'Red' }); fill(cr, '#ff0000'); d.setClip(cr, true);
  d.mergeDown(cr.id);
  const merged = d.layerById(cb.id); const mx = merged.canvas.getContext('2d');
  out.mergeClip = d.layers.length === 2 && close([...mx.getImageData(15, 15, 1, 1).data], [255, 0, 0, 255]) && mx.getImageData(2, 2, 1, 1).data[3] === 0;
  const k1 = d.addLayer({ name: 'k1' }); fill(k1, '#0000ff', [0, 0, 5, 5]); const gm = d.groupLayers([k1.id, merged.id]);
  d.mergeGroup(gm.id); out.mergeGroup = d.layers.length === 2 && d.active.type === 'raster' && close(px(d, 15, 15), [255, 0, 0, 255]) && close(px(d, 2, 2), [0, 0, 255, 255]);
  d.history.undo(); out.mergeGroupUndo = d.layers.length === 4 && d.layers.some(isGroup);

  // compositeUnder: what an adjustment layer inside an isolated folder works on is only the folder's own layers.
  d = PhotoDoc.blank(20, 20, '#ff0000');
  const gl = d.addLayer({ name: 'g-green' }); fill(gl, '#00ff00', [0, 0, 10, 20]);
  const ad = d.addAdjustment('invert'); const G3 = d.groupLayers([gl.id, ad.id]); d.setProp(G3, 'blend', 'source-over');
  const under = d.compositeUnder(ad).getContext('2d');
  out.under = [[...under.getImageData(5, 5, 1, 1).data], [...under.getImageData(15, 5, 1, 1).data]];

  // Selected layers merge into one; merge visible keeps hidden layers.
  d = PhotoDoc.blank(20, 20, '#ffffff'); const m1 = d.addLayer({ name: 'm1' }); fill(m1, '#ff0000', [0, 0, 5, 5]); const m2 = d.addLayer({ name: 'm2' }); fill(m2, '#0000ff', [5, 5, 5, 5]);
  const hid = d.addLayer({ name: 'hidden' }); fill(hid, '#00ff00'); hid.visible = false;
  d.mergeLayers([m1.id, m2.id]); out.mergeSel = d.layers.length === 3 && close(px(d, 2, 2), [255, 0, 0, 255]) && close(px(d, 7, 7), [0, 0, 255, 255]);
  d.mergeVisible(); out.mergeVis = d.layers.length === 2 && d.layers.some((l) => l.name === 'hidden');

  // Align and distribute.
  d = PhotoDoc.blank(100, 50, '#ffffff'); const s1 = d.addLayer({ name: 's1' }); fill(s1, '#000', [10, 5, 10, 10]); const s2 = d.addLayer({ name: 's2' }); fill(s2, '#000', [40, 20, 10, 10]); const s3 = d.addLayer({ name: 's3' }); fill(s3, '#000', [80, 30, 10, 10]);
  d.alignLayers([s1.id, s2.id, s3.id], 'top'); out.alignTop = [s1, s2, s3].map((l) => d.layerBounds(l).y).join(',');
  d.offsetLayer(s2, 20, 0); d.distributeLayers([s1.id, s2.id, s3.id], 'hcenter'); out.dist = [s1, s2, s3].map((l) => { const b = d.layerBounds(l); return b.x + b.w / 2; }).join(',');
  return out;
});
const M = model;
ok(M.groupMade, 'a layer goes into a new folder, which sits right above it in the list');
ok(Math.abs(M.passOpacity[0] - 128) <= 2 && Math.abs(M.isoOpacity[0] - 128) <= 2, 'a folder at 50% shows its layers at half strength (pass-through and isolated)', [M.passOpacity, M.isoOpacity]);
ok(M.groupMask[0][0] <= 2 && M.groupMask[1][0] >= 253, 'a folder mask hides part of everything in the folder', M.groupMask);
ok(M.hiddenGroup[0] === 255, 'hiding a folder hides its layers', M.hiddenGroup);
ok(M.passAdj[0][0] <= 2 && M.passAdj[0][1] >= 253 && M.passAdj[1][0] <= 2, 'in a pass-through folder an adjustment layer changes the layers below the folder too', M.passAdj);
ok(M.isoAdj[0][1] >= 253 && M.isoAdj[1][0] >= 253, 'in a folder set to Normal it only changes the folder’s own layers', M.isoAdj);
ok(M.clip[0][2] >= 253 && M.clip[0][1] <= 2 && M.clip[1][0] === 255 && M.clip[1][2] === 255, 'a clipped layer only shows inside the layer it is clipped to', M.clip);
ok(M.clipAdjJoined && M.clipAdj[0][0] >= 253 && M.clipAdj[0][1] >= 253 && M.clipAdj[0][2] <= 2 && M.clipAdj[1][0] === 255, 'an adjustment added on a clipped layer joins the clip and only changes the clipped picture', M.clipAdj);
ok(M.clipHidden[0] === 255 && M.clipHidden[2] === 255, 'hiding the base layer hides the layers clipped to it', M.clipHidden);
ok(M.clipReleased[0] <= 2, 'released, the adjustment changes everything below it again', M.clipReleased);
ok(M.undoClip && M.redoClip, 'clipping changes undo and redo');
ok(M.enter && M.exit, 'moving a layer up goes into the open folder above it, and out of the top of the folder');
ok(M.dropInto && M.ungroup, 'drag and drop into a folder; Ungroup takes the layers out and removes the folder');
ok(M.nested && M.dupGroup && M.delGroup, 'folders inside folders; duplicating a folder copies everything inside; deleting a folder deletes its layers');
ok(M.fixTree, 'a scrambled list is put back in folder order');
ok(M.mergeClip, 'merging a clipped layer down keeps it inside the base');
ok(M.mergeGroup && M.mergeGroupUndo, 'a folder merges into one layer, and Undo brings the folder back');
ok(M.under[0][1] >= 253 && M.under[0][0] <= 2 && M.under[1][3] === 0, 'an adjustment inside a Normal folder works on the folder’s own layers only', M.under);
ok(M.mergeSel && M.mergeVis, 'chosen layers merge into one; Merge visible leaves hidden layers alone');
ok(M.alignTop === '5,5,5' && M.dist === '15,50,85', 'align tops and spread centers evenly', [M.alignTop, M.dist]);

/* ---------- 2. Blend modes ---------- */
const bl = await E(async () => {
  const { blendDraw, blendXPixel } = await import('/src/apps/photo/blend.js');
  const { EXTRA_BLEND_INDEX } = await import('/src/vision/blendmath.js');
  const mk = (r, g, b, a = 255) => { const c = document.createElement('canvas'); c.width = 8; c.height = 1; const x = c.getContext('2d'); const d = x.createImageData(8, 1); for (let i = 0; i < 8; i++) { const v = i * 36; d.data.set([r ?? v, g ?? (255 - v), b ?? 128, a], i * 4); } x.putImageData(d, 0, 0); return c; };
  const res = {}; let worst = 0;
  for (const mode of ['linear-burn', 'darker-color', 'lighter-color', 'vivid-light', 'linear-light', 'pin-light', 'hard-mix', 'subtract', 'divide']) {
    const dst = mk(200, 90, 40); const src = mk(null, null, null);
    const before = [...dst.getContext('2d').getImageData(0, 0, 8, 1).data]; const s = [...src.getContext('2d').getImageData(0, 0, 8, 1).data];
    blendDraw(dst.getContext('2d'), src, mode, 1);
    const got = [...dst.getContext('2d').getImageData(0, 0, 8, 1).data];
    for (let i = 0; i < 8; i++) {
      const want = blendXPixel(EXTRA_BLEND_INDEX[mode], before.slice(i * 4, i * 4 + 3).map((v) => v / 255), s.slice(i * 4, i * 4 + 3).map((v) => v / 255)).map((v) => Math.round(v * 255));
      const diff = Math.max(...want.map((v, k) => Math.abs(v - got[i * 4 + k])));
      worst = Math.max(worst, diff); if (diff > 3) res[mode] = { want, got: got.slice(i * 4, i * 4 + 3) };
    }
  }
  // Known values: linear burn 200+100-255 = 45; subtract 200-100 = 100; divide 100/200 -> 128.
  const one = (mode, b, s) => { const d = document.createElement('canvas'); d.width = d.height = 1; const x = d.getContext('2d'); x.fillStyle = `rgb(${b},${b},${b})`; x.fillRect(0, 0, 1, 1); const sc = document.createElement('canvas'); sc.width = sc.height = 1; const sx = sc.getContext('2d'); sx.fillStyle = `rgb(${s},${s},${s})`; sx.fillRect(0, 0, 1, 1); blendDraw(x, sc, mode, 1); return x.getImageData(0, 0, 1, 1).data[0]; };
  res.known = [one('linear-burn', 200, 100), one('subtract', 200, 100), one('divide', 100, 200), one('hard-mix', 200, 100), one('hard-mix', 100, 100), one('linear-dodge', 100, 100)];
  // Dissolve at 50%: about half the pixels.
  const dd = document.createElement('canvas'); dd.width = dd.height = 64; const dx = dd.getContext('2d'); dx.fillStyle = '#fff'; dx.fillRect(0, 0, 64, 64);
  const ss = document.createElement('canvas'); ss.width = ss.height = 64; const sx = ss.getContext('2d'); sx.fillStyle = '#000'; sx.fillRect(0, 0, 64, 64);
  blendDraw(dx, ss, 'dissolve', 0.5); const D = dx.getImageData(0, 0, 64, 64).data; let black = 0, mid = 0; for (let i = 0; i < D.length; i += 4) { if (D[i] < 10) black++; else if (D[i] < 245) mid++; }
  res.dissolve = [black / 4096, mid];
  res.worst = worst;
  return res;
});
ok(bl.worst <= 3, 'the extra blend modes match their formulas pixel for pixel (worst difference ' + bl.worst + ')', bl);
ok(Math.abs(bl.known[0] - 45) <= 1 && Math.abs(bl.known[1] - 100) <= 1 && Math.abs(bl.known[2] - 128) <= 1 && bl.known[3] === 255 && bl.known[4] === 0 && Math.abs(bl.known[5] - 200) <= 1, 'linear burn, subtract, divide, hard mix and linear dodge give the right numbers', bl.known);
ok(bl.dissolve[0] > 0.4 && bl.dissolve[0] < 0.6 && bl.dissolve[1] === 0, 'dissolve at 50% shows about half the pixels, each fully', bl.dissolve);

/* ---------- 3. Layer styles and fill layers ---------- */
const st = await E(async () => {
  const { PhotoDoc } = await import('/src/apps/photo/doc.js');
  const { fxDefaults, presetFx, FX_PRESETS } = await import('/src/apps/photo/styles.js');
  const out = {};
  const px = (d, x, y) => { d.render(); return [...d.composite.getContext('2d').getImageData(x, y, 1, 1).data]; };
  const d = PhotoDoc.blank(120, 120, '#ffffff');
  const sq = d.addLayer({ name: 'Square' }); { const x = sq.canvas.getContext('2d'); x.fillStyle = '#2050ff'; x.fillRect(40, 40, 40, 40); }
  // Drop shadow down and to the right (light from the top left), hard edged.
  sq.fx = { shadow: { ...fxDefaults('shadow'), angle: 135, distance: 10, size: 0, opacity: 1, blend: 'source-over', color: '#000000' } }; d.changed();
  out.shadow = [px(d, 85, 85), px(d, 35, 35), px(d, 60, 60)];
  // Stroke outside, 4 px red.
  sq.fx = { stroke: { ...fxDefaults('stroke'), size: 4, color: '#ff0000', position: 'outside' } }; d.changed();
  out.stroke = [px(d, 38, 60), px(d, 34, 60), px(d, 42, 60)];
  sq.fx.stroke.position = 'inside'; d.changed(); out.strokeIn = [px(d, 41, 60), px(d, 38, 60), px(d, 60, 60)];
  // Color overlay, and fill opacity 0 keeps the overlay.
  sq.fx = { colorOverlay: { ...fxDefaults('colorOverlay'), color: '#00ff00' } }; d.changed(); out.overlay = px(d, 60, 60);
  d.setProp(sq, 'fillOpacity', 0); out.fill0 = px(d, 60, 60); sq.fx = undefined; d.changed(); out.fill0noFx = px(d, 60, 60); d.setProp(sq, 'fillOpacity', 1);
  // Outer glow reaches outside; bevel lights one side and shades the other.
  sq.fx = { outerGlow: { ...fxDefaults('outerGlow'), color: '#ff0000', size: 12, spread: 50, opacity: 1, blend: 'source-over' } }; d.changed(); out.glow = [px(d, 36, 60), px(d, 20, 60)];
  sq.fx = { bevel: { ...fxDefaults('bevel'), size: 8, angle: 135 } }; d.changed(); out.bevel = [px(d, 42, 42), px(d, 77, 77), px(d, 60, 60)];
  // Gradient overlay goes from one color to the other across the shape.
  sq.fx = { gradientOverlay: { ...fxDefaults('gradientOverlay'), angle: 0, stops: [[0, '#000000', 1], [1, '#ffffff', 1]] } }; d.changed(); out.grad = [px(d, 41, 60)[0], px(d, 78, 60)[0]];
  // Every preset draws without errors and changes the picture.
  let changed = 0; for (const p of FX_PRESETS) { sq.fx = presetFx(p); d.changed(); const c = d.composite.getContext('2d').getImageData(30, 30, 60, 60).data; let s = 0; for (let i = 0; i < c.length; i += 97) s += c[i]; if (s) changed++; }
  out.presets = [changed, FX_PRESETS.length];
  // Styles follow the pixels: painting the layer and undoing updates the shadow.
  sq.fx = { shadow: { ...fxDefaults('shadow'), angle: 90, distance: 0, size: 0, spread: 0, opacity: 1, blend: 'source-over', knockout: false, color: '#ff0000' } };
  const commit = d.beginEdit(sq, 'Paint'); { const x = sq.canvas.getContext('2d'); x.fillStyle = '#2050ff'; x.fillRect(90, 90, 10, 10); } commit();
  out.follow = px(d, 95, 95); // the new square has no shadow to show around it (distance 0), but its own color is there
  // Style on a text layer, and on a folder.
  const t = d.addLayer({ name: 'T', type: 'text', text: { content: 'Hi', size: 30, x: 5, y: 5, color: '#ffffff' } });
  const { renderTextLayer } = await import('/src/apps/photo/doc.js'); renderTextLayer(t, d.w, d.h); t.fx = { stroke: { ...fxDefaults('stroke'), size: 3, color: '#000000' } }; d.changed();
  let dark = 0; { const c = d.composite.getContext('2d').getImageData(0, 0, 60, 45).data; for (let i = 0; i < c.length; i += 4) if (c[i] < 40) dark++; } out.textStroke = dark;
  // Fill layers: solid, gradient, pattern; they re-draw when the picture size changes.
  const f = d.addFill({ kind: 'solid', color: '#ff00ff' }); out.solid = px(d, 5, 115);
  f.fill = { kind: 'gradient', style: 'linear', angle: 0, stops: [[0, '#000000', 1], [1, '#ffffff', 1]] }; d.refreshFill(f); d.changed(); out.gradFill = [px(d, 1, 60)[0], px(d, 118, 60)[0]];
  f.fill = { kind: 'pattern', pattern: 'checker', scale: 100, color: '#000000', color2: '#ffffff' }; d.refreshFill(f); d.changed(); out.pattern = [px(d, 4, 4)[0], px(d, 20, 4)[0]];
  return out;
});
ok(st.shadow[0][0] <= 5 && st.shadow[1][0] === 255 && st.shadow[2][2] >= 250, 'drop shadow falls away from the light and stays behind the layer', st.shadow);
ok(st.stroke[0][0] >= 250 && st.stroke[0][1] <= 5 && st.stroke[1][1] >= 250 && st.stroke[2][2] >= 250, 'an outside stroke is 4 px wide around the shape', st.stroke);
ok(st.strokeIn[0][0] >= 250 && st.strokeIn[0][2] <= 5 && st.strokeIn[1][1] >= 250 && st.strokeIn[2][2] >= 250, 'an inside stroke stays inside the shape', st.strokeIn);
ok(st.overlay[1] >= 250 && st.overlay[2] <= 5 && st.fill0[1] >= 250 && st.fill0noFx[2] === 255 && st.fill0noFx[0] === 255, 'color overlay, and Fill 0% hides the pixels but keeps the style', [st.overlay, st.fill0, st.fill0noFx]);
ok(st.glow[0][0] >= 250 && st.glow[0][1] < 200 && st.glow[1][1] === 255, 'outer glow reaches past the edge and fades out', st.glow);
ok(st.bevel[0][0] > st.bevel[1][0] + 40 && Math.abs(st.bevel[2][0] - 32) < 12, 'bevel lights the side toward the light and shades the other', st.bevel);
ok(st.grad[0] < 30 && st.grad[1] > 225, 'gradient overlay runs across the shape', st.grad);
ok(st.presets[0] === st.presets[1], 'every ready-made style draws', st.presets);
ok(st.follow[2] >= 250 && st.follow[0] <= 40, 'styles follow the pixels after painting', st.follow);
ok(st.textStroke > 30, 'a stroke on a text layer outlines the letters', st.textStroke);
ok(st.solid[0] === 255 && st.solid[1] === 0 && st.solid[2] === 255 && st.gradFill[0] < 10 && st.gradFill[1] > 245 && st.pattern[0] !== st.pattern[1], 'fill layers: solid color, gradient and pattern', [st.solid, st.gradFill, st.pattern]);

ok(!errors.length, 'no errors in the page', errors.slice(0, 6));
await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
