// Tests Enterprise Photo's professional layer features, with real pixels in a real browser:
//  1. the layer model: folders (pass-through and isolated, opacity, masks, nesting), clipping masks (clipped
//     pictures and clipped adjustments), moving layers into and out of folders, grouping, ungrouping, duplicating,
//     merging, undo and redo,
//  2. blend modes: the ones the canvas lacks (linear burn, vivid light, hard mix, subtract, divide…) on the GPU
//     and on the CPU, against the formulas,
//  3. layer styles (shadow, stroke, glow, overlays, bevel) and fill layers,
//  3b. the newer adjustment kinds (hue & saturation, color balance, selective color, channel mixer, photo filter,
//     color lookup with built-in looks and .cube files): GPU and CPU give the same pixels, and known answers,
//  3c. guides, guide layouts, snapping (points, boxes, grid) and guides following crops,
//  3d. perspective maths (corner mapping, perspective crop), turning by any angle, the magnetic lasso's edge
//     following, and paths (curves, selection masks, outlines from selections, undo, saving),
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

/* ---------- 3b. More adjustment kinds ---------- */
const adj = await E(async () => {
  const C = await import('/src/vision/colorops.js');
  const L = await import('/src/vision/lut.js');
  const { PhotoDoc } = await import('/src/apps/photo/doc.js');
  const out = { gpu: C.gpuAvailable() };
  // A test picture: hues across, light to dark down, plus a gray ramp.
  const W = 48, H = 24; const src = document.createElement('canvas'); src.width = W; src.height = H; const sx = src.getContext('2d');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { sx.fillStyle = y >= 20 ? `rgb(${x * 5},${x * 5},${x * 5})` : `hsl(${x * 7.5} ${30 + y * 3}% ${12 + y * 4}%)`; sx.fillRect(x, y, 1, 1); }
  const img = sx.getImageData(0, 0, W, H);
  const read = (c, w, h) => { const t = document.createElement('canvas'); t.width = w; t.height = h; const x = t.getContext('2d'); x.drawImage(c, 0, 0); return x.getImageData(0, 0, w, h).data; };
  const run = (kind, params) => { const a = { kind, params: { ...C.defaultParams(kind), ...params } }; const gd = read(C.renderAdjustment(src, a), W, H); const cd = C.applyOpsCPU(img, a).data; let worst = 0; for (let i = 0; i < gd.length; i += 4) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(gd[i + k] - cd[i + k])); return { worst, gpu: gd, cpu: cd }; };
  const one = (kind, params, rgb) => { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.fillStyle = `rgb(${rgb})`; x.fillRect(0, 0, 1, 1); return [...read(C.renderAdjustment(c, { kind, params: { ...C.defaultParams(kind), ...params } }), 1, 1)].slice(0, 3); };
  const custom = L.lutFromFn((r, g, b) => [r, g, b], 17); const fileParams = { look: 'file', name: 'identity', size: 17, data: L.encodeLUT(custom), amount: 100 };
  const cases = {
    huesat: { hue: 40, sat: 30, light: -10 }, huesatColorize: { colorize: true, cHue: 200, cSat: 50, light: 10 },
    colorbalance: { shadows: [20, -10, 30], midtones: [40, 10, -20], highlights: [-15, 25, 10], preserve: true }, colorbalanceFree: { midtones: [60, 0, -40], preserve: false },
    photofilter: { color: '#f2a03d', density: 60, preserve: true }, channelmixer: { r: [80, 30, -10, 5], g: [10, 90, 0, 0], b: [0, 20, 80, -5] }, channelmixerMono: { mono: true, gray: [-60, 200, -40, 0] },
    selectivecolor: { relative: true, v: [[30, -40, 20, 10], [0, 0, -50, 0], [60, 0, 0, 20], [0, 0, 0, 0], [-20, 30, 0, 0], [0, 0, 0, 0], [10, 0, 0, 0], [0, 10, -10, 5], [0, 0, 0, -30]] },
    selectivecolorAbs: { relative: false, v: [[50, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 20], [0, 0, 0, 0]] },
    lookup: { look: 'teal-orange', amount: 80 }, lookupFile: fileParams,
  };
  out.worst = {}; for (const [name, prm] of Object.entries(cases)) out.worst[name] = run(name.replace(/Colorize|Free|Mono|Abs|File/, ''), prm).worst;
  // Every built-in look draws, and GPU = CPU for each.
  out.looks = L.LOOKS.map((lk) => run('lookup', { look: lk.id }).worst);
  // Known answers.
  out.swap = one('channelmixer', C.MIXER_PRESETS[0], '255,0,0');
  out.hue120 = one('huesat', { hue: 120 }, '255,0,0'); out.gray = one('huesat', { sat: -100 }, '255,0,0');
  out.colorize = one('huesat', { colorize: true, cHue: 0, cSat: 100 }, '128,128,128');
  out.filterFull = one('photofilter', { color: '#ff0000', density: 100, preserve: false }, '255,255,255');
  const lumB = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  const pf = one('photofilter', { color: '#3d8bff', density: 70, preserve: true }, '200,120,60'); out.filterKeeps = [lumB(pf), lumB([200, 120, 60]), pf];
  const cb = one('colorbalance', { midtones: [100, 0, 0], preserve: true }, '128,128,128'); out.balance = [cb, lumB(cb)];
  const sv = (i, row) => C.SEL_COLORS.map((_, k) => (k === i ? row : [0, 0, 0, 0]));
  out.selAbs = [one('selectivecolor', { relative: false, v: sv(0, [100, 0, 0, 0]) }, '255,0,0'), one('selectivecolor', { relative: false, v: sv(0, [100, 0, 0, 0]) }, '0,0,255')];
  out.selRel = one('selectivecolor', { relative: true, v: sv(0, [0, -100, 0, 0]) }, '255,51,51');
  out.lutSame = run('lookup', fileParams); { let w = 0; for (let i = 0; i < img.data.length; i += 4) for (let k = 0; k < 3; k++) w = Math.max(w, Math.abs(out.lutSame.gpu[i + k] - img.data[i + k])); out.lutSame = w; }
  out.mono = one('lookup', { look: 'matte-bw' }, '200,80,40');
  out.identity = [C.isIdentity({ kind: 'photofilter', params: { density: 0 } }), C.isIdentity({ kind: 'lookup', params: { look: 'film', amount: 0 } }), C.isIdentity({ kind: 'colorbalance', params: C.defaultParams('colorbalance') }), C.isIdentity({ kind: 'selectivecolor', params: C.defaultParams('selectivecolor') }), C.isIdentity({ kind: 'channelmixer', params: C.defaultParams('channelmixer') }), !C.isIdentity({ kind: 'channelmixer', params: { ...C.defaultParams('channelmixer'), mono: true } })];
  // .cube files: read, shrink big ones to 33 points, store and read back.
  const cubeText = ['TITLE "Test"', 'LUT_3D_SIZE 2', '0 0 0', '1 0 0', '0 1 0', '1 1 0', '0 0 1', '1 0 1', '0 1 1', '1 1 1'].join('\n');
  const cube = L.parseCube(cubeText); const big = L.resampleLUT(cube, 33); const back = L.decodeLUT(L.encodeLUT(big), 33);
  out.cube = [cube.size, cube.title, big.size, L.sampleLUT(back, 0.25, 0.5, 0.75).map((v) => Math.round(v * 100))];
  try { L.parseCube('LUT_1D_SIZE 4'); out.cube1d = false; } catch (e) { out.cube1d = /1D/.test(e.message); }
  // As layers in a document: each kind renders and saves.
  const d = PhotoDoc.blank(16, 16, '#c86432'); const before = (() => { d.render(); return [...d.composite.getContext('2d').getImageData(4, 4, 1, 1).data]; })();
  out.layers = {};
  for (const k of ['huesat', 'photofilter', 'channelmixer', 'lookup']) { const l = d.addAdjustment(k, k === 'huesat' ? { ...C.defaultParams(k), hue: 90 } : k === 'channelmixer' ? { ...C.defaultParams(k), ...C.MIXER_PRESETS[0] } : undefined); d.render(); out.layers[k] = [...d.composite.getContext('2d').getImageData(4, 4, 1, 1).data].join() !== before.join(); d.removeLayers ? d.removeLayers([l.id]) : d.removeLayer(l.id); }
  return out;
});
const worstAll = Math.max(...Object.values(adj.worst), ...adj.looks);
ok(worstAll <= 3, `new adjustment kinds: GPU and CPU give the same pixels (worst difference ${worstAll}${adj.gpu ? '' : ', no GPU here'})`, adj.worst);
ok(adj.looks.length >= 10, `${adj.looks.length} built-in film looks draw`, adj.looks);
ok(adj.swap[0] <= 2 && adj.swap[2] >= 253, 'channel mixer: swap red and blue turns red into blue', adj.swap);
ok(adj.hue120[1] >= 253 && adj.hue120[0] <= 2 && adj.gray.every((v) => Math.abs(v - 128) <= 2) && adj.colorize[0] >= 253 && adj.colorize[1] <= 2, 'hue & saturation: hue +120 makes red green, saturation −100 makes gray, colorize tints', [adj.hue120, adj.gray, adj.colorize]);
ok(adj.filterFull[0] >= 253 && adj.filterFull[1] <= 2 && Math.abs(adj.filterKeeps[0] - adj.filterKeeps[1]) <= 3, 'photo filter: full density colors white, Keep brightness keeps the brightness', [adj.filterFull, adj.filterKeeps]);
ok(adj.balance[0][0] > adj.balance[0][1] + 40 && Math.abs(adj.balance[1] - 128) <= 3, 'color balance: red midtones turn gray reddish at the same brightness', adj.balance);
ok(adj.selAbs[0].every((v) => v <= 2) && adj.selAbs[1][2] >= 253 && adj.selAbs[1][0] <= 2, 'selective color (absolute): cyan in the reds darkens red and leaves blue alone', adj.selAbs);
ok(adj.selRel[0] >= 253 && adj.selRel[1] > 190 && adj.selRel[2] <= 55, 'selective color (relative): less magenta in the reds turns red toward orange', adj.selRel);
ok(adj.lutSame <= 2 && adj.mono[0] === adj.mono[1] && adj.mono[1] === adj.mono[2], 'color lookup: an identity LUT file changes nothing, the black & white look is gray', [adj.lutSame, adj.mono]);
ok(adj.identity.every(Boolean), 'settings that change nothing are skipped (and monochrome is not)', adj.identity);
ok(adj.cube[0] === 2 && adj.cube[1] === 'Test' && adj.cube[2] === 33 && adj.cube[3].join() === '25,50,75' && adj.cube1d, '.cube files: read, resized to 33 points, stored and read back; 1D LUTs are refused clearly', adj.cube);
ok(Object.values(adj.layers).every(Boolean), 'the new kinds work as adjustment layers in a document', adj.layers);

/* ---------- 3c. Guides, grid and snapping ---------- */
const gd = await E(async () => {
  const { PhotoDoc, alphaBox } = await import('/src/apps/photo/doc.js');
  const G = await import('/src/apps/photo/guides.js');
  const out = {};
  // The faster pixel-bounds search gives the same box as reading every pixel.
  const naive = (c) => { const w = c.width, h = c.height; const d = c.getContext('2d').getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; };
  let same = 0, total = 0; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 40; t++) {
    const c = document.createElement('canvas'); c.width = 30 + Math.floor(rnd() * 300); c.height = 30 + Math.floor(rnd() * 300); const x = c.getContext('2d');
    const n = t % 8 === 0 ? 0 : 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) { x.fillStyle = `rgba(200,50,50,${t % 5 === 0 ? 0.02 : 1})`; x.fillRect(Math.floor(rnd() * c.width), Math.floor(rnd() * c.height), 1 + Math.floor(rnd() * 60), 1 + Math.floor(rnd() * 60)); }
    if (t === 3) { x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#000'; x.fillRect(c.width - 1, c.height - 1, 1, 1); }
    if (t === 4) { x.clearRect(0, 0, c.width, c.height); x.fillStyle = '#000'; x.fillRect(0, 0, 1, 1); }
    total++; if (JSON.stringify(alphaBox(c)) === JSON.stringify(naive(c))) same++;
  }
  out.box = [same, total];
  // Guide layouts.
  const th = G.layoutGuides(300, 300, { cols: 3, rows: 3 }); out.thirds = th.map((g) => g.axis + g.pos).join(',');
  const cols = G.layoutGuides(1000, 500, { cols: 4, colGutter: 20, left: 50, right: 50 }); out.cols = cols.filter((g) => g.axis === 'x').map((g) => g.pos);
  out.center = G.layoutGuides(400, 200, { center: true }).map((g) => g.axis + g.pos).join(',');
  // Snapping: points, boxes, the grid, holding Ctrl.
  const d = PhotoDoc.blank(400, 300, '#ffffff'); d.guides = [{ axis: 'x', pos: 120 }, { axis: 'y', pos: 80 }];
  const sq = d.addLayer({ name: 'sq' }); sq.canvas.getContext('2d').fillRect(250, 200, 50, 40);
  const prefs = { ...G.VIEW_DEFAULTS, snap: true, guides: true, grid: false };
  const T = G.snapTargets(d, prefs);
  const sp = G.snapPoint({ x: 123, y: 77 }, T, 6); out.point = [sp.x, sp.y, sp.lines.length];
  out.layerEdge = G.snapPoint({ x: 297, y: 150 }, T, 6).x; out.docCenter = G.snapPoint({ x: 10, y: 153 }, T, 6).y;
  out.far = G.snapPoint({ x: 60, y: 30 }, T, 6);
  const sb = G.snapBox({ x: 117, y: 10, w: 40, h: 40 }, T, 6); out.box2 = [sb.dx, sb.lines.map((l) => l.axis + l.pos).join()];
  const sbr = G.snapBox({ x: 75, y: 10, w: 40, h: 40 }, T, 6); out.boxRight = sbr.dx; // right edge 115 → guide 120
  const Tg = G.snapTargets(d, { ...prefs, grid: true, gridSize: 100, gridSub: 4 }); out.grid = G.snapPoint({ x: 52, y: 199 }, Tg, 4); // grid step 25
  const Tx = G.snapTargets(d, prefs, { exclude: [sq] }); out.excluded = !Tx.xs.includes(250) && T.xs.includes(250);
  out.off = G.snapTargets(d, { ...prefs, snap: false }).on === false;
  // Guides as undo steps; picture changes move them.
  G.setGuides(d, [...d.guides, { axis: 'x', pos: 300 }], 'Add guide'); out.added = d.guides.length;
  d.history.undo(); out.undone = d.guides.length; d.history.redo(); out.redone = d.guides.length;
  out.same = G.setGuides(d, d.guides.map((g) => ({ ...g })), 'Nothing');
  G.mapGuides(d, (g) => ({ ...g, pos: g.pos - (g.axis === 'x' ? 100 : 50) }), 150, 200); out.cropped = d.guides.map((g) => g.axis + g.pos).join(',');
  return out;
});
ok(gd.box[0] === gd.box[1], `the faster pixel-bounds search matches reading every pixel (${gd.box[0]}/${gd.box[1]} canvases)`, gd.box);
ok(gd.thirds === 'x0,x100,x200,x300,y0,y100,y200,y300' && gd.cols.join() === '50,260,280,490,510,720,740,950' && gd.center === 'x200,y100', 'guide layouts: thirds, columns with gutters and margins, center lines', [gd.thirds, gd.cols, gd.center]);
ok(gd.point.join() === '120,80,2' && gd.layerEdge === 300 && gd.docCenter === 150 && gd.far.x === 60 && gd.far.lines.length === 0, 'snapping a point to guides, layer edges and the picture center (and not when far away)', gd);
ok(gd.box2[0] === 3 && gd.boxRight === 5 && gd.grid.x === 50 && gd.grid.y === 200, 'snapping a moved box by its left or right edge, and to the grid', [gd.box2, gd.boxRight, gd.grid]);
ok(gd.excluded && gd.off, 'a layer being moved does not snap to itself; snapping can be turned off', [gd.excluded, gd.off]);
ok(gd.added === 3 && gd.undone === 2 && gd.redone === 3 && gd.same === false, 'adding a guide is one undo step, and nothing changed is no step', gd);
ok(gd.cropped === 'x20,y30', 'cropping moves the guides with the picture and drops the ones cut away', gd.cropped);

/* ---------- 3d. Perspective, rotation, magnetic lasso and paths ---------- */
const geo = await E(async () => {
  const X = await import('/src/apps/photo/transform.js');
  const { LiveWire } = await import('/src/vision/livewire.js');
  const P = await import('/src/apps/photo/paths.js');
  const { PhotoDoc } = await import('/src/apps/photo/doc.js');
  const out = {};
  const canvas = (w, h, bg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; if (bg) { const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); } return c; };
  // Corner mapping: the unit square's corners land exactly on the quad's corners, and the inverse undoes it.
  const q = [{ x: 40, y: 30 }, { x: 330, y: 60 }, { x: 300, y: 250 }, { x: 60, y: 220 }];
  const H = X.squareToQuad(q), I = X.quadToSquare(q); let worst = 0;
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1], [0.25, 0.6], [0.9, 0.1]]) { const p = H(u, v); const b = I(p.x, p.y); worst = Math.max(worst, Math.abs(b.u - u), Math.abs(b.v - v)); }
  out.corners = [H(0, 0), H(1, 0), H(1, 1), H(0, 1)].map((p) => Math.round(p.x) + ',' + Math.round(p.y)).join(' '); out.inverse = worst;
  out.quadOK = [X.quadOK(q), X.quadOK([q[0], q[2], q[1], q[3]])];
  // Perspective crop undoes a perspective drawing: draw a known picture into the quad, then straighten it back.
  const src = canvas(240, 160, '#ffffff'); { const x = src.getContext('2d'); x.fillStyle = '#d02020'; x.fillRect(0, 0, 120, 160); x.fillStyle = '#2040d0'; x.fillRect(120, 80, 120, 80); x.fillStyle = '#000'; x.fillRect(150, 20, 40, 30); }
  const scene = canvas(400, 300, '#808080'); X.drawPerspective(scene.getContext('2d'), src, q, 48);
  const sz = X.quadSize(q); out.size = [sz.w, sz.h];
  const back = X.perspectiveCrop(scene, q, 240, 160, 48);
  const A = src.getContext('2d').getImageData(0, 0, 240, 160).data, B = back.getContext('2d').getImageData(0, 0, 240, 160).data; let err = 0, n = 0;
  for (let y = 6; y < 154; y += 2) for (let x = 6; x < 234; x += 2) { const i = (y * 240 + x) * 4; err += Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]); n += 3; }
  out.cropErr = err / n;
  // Turning by any angle: canvas sizes, and a dot lands where rotatePoint says.
  out.rot = [X.rotatedSize(1200, 800, 10, 'grow'), X.rotatedSize(1200, 800, 10, 'crop'), X.rotatedSize(1200, 800, 90, 'grow'), X.rotatedSize(1200, 800, 33, 'same')].map((r) => r.w + 'x' + r.h).join(' ');
  const dot = canvas(100, 60); { const x = dot.getContext('2d'); x.fillStyle = '#000'; x.fillRect(28, 18, 4, 4); }
  const R = X.rotatedSize(100, 60, 30, 'grow'); const rc = X.rotateCanvasBy(dot, 30, R.w, R.h); const rd = rc.getContext('2d').getImageData(0, 0, R.w, R.h).data; let sx = 0, sy = 0, sw = 0;
  for (let y = 0; y < R.h; y++) for (let x = 0; x < R.w; x++) { const a = rd[(y * R.w + x) * 4 + 3]; sx += (x + 0.5) * a; sy += (y + 0.5) * a; sw += a; }
  const want = X.rotatePoint({ x: 30, y: 20 }, 100, 60, 30, R.w, R.h); out.dot = Math.hypot(sx / sw - want.x, sy / sw - want.y);
  const mc = X.rotateCanvasBy(canvas(100, 60, '#000000'), 30, R.w, R.h, { fill: '#fff' }); const md = mc.getContext('2d').getImageData(0, 0, R.w, R.h).data; out.maskCorner = [md[3], md[0]];
  // The magnetic lasso follows an edge: a path between two points on a dark disk's rim stays on the rim.
  const disk = canvas(240, 240, '#f4f1ea'); { const x = disk.getContext('2d'); x.fillStyle = '#3a3f55'; x.beginPath(); x.arc(120, 120, 70, 0, Math.PI * 2); x.fill(); x.fillStyle = 'rgba(0,0,0,.08)'; for (let i = 0; i < 300; i++) x.fillRect((i * 37) % 240, (i * 91) % 240, 2, 2); }
  const t0 = performance.now(); const lw = new LiveWire(disk.getContext('2d').getImageData(0, 0, 240, 240)); const path = lw.path({ x: 120, y: 50 }, { x: 190, y: 120 }); out.lwMs = performance.now() - t0;
  const off = path.map((p) => Math.abs(Math.hypot(p.x - 120, p.y - 120) - 70)); out.lw = [off.filter((d) => d <= 2.5).length / off.length, Math.max(...off), path.length];
  const chord = []; for (let t = 0; t <= 1; t += 0.05) chord.push(Math.abs(Math.hypot(120 + 70 * t - 120, 50 + 70 * t - 120) - 70)); out.chordMax = Math.max(...chord);
  // Paths: a closed square becomes a selection of the right size; even-odd makes holes.
  const sq = (x0, y0, x1, y1) => ({ closed: true, pts: [P.newPt(x0, y0), P.newPt(x1, y0), P.newPt(x1, y1), P.newPt(x0, y1)] });
  const sum = (m) => m.reduce((a, b) => a + b, 0);
  out.area = Math.round(sum(P.pathMask([sq(10, 10, 50, 50)], 64, 64))); out.hole = Math.round(sum(P.pathMask([sq(4, 4, 60, 60), sq(20, 20, 40, 40)], 64, 64)));
  // Adding a point to a curve keeps its shape.
  const curve = { closed: false, pts: [{ x: 10, y: 80, ix: 10, iy: 80, ox: 40, oy: 0 }, { x: 120, y: 70, ix: 90, iy: 140, ox: 120, oy: 70 }] };
  const bez = (a, b, t) => { const m = 1 - t; return { x: m * m * m * a.x + 3 * m * m * t * a.ox + 3 * m * t * t * b.ix + t * t * t * b.x, y: m * m * m * a.y + 3 * m * m * t * a.oy + 3 * m * t * t * b.iy + t * t * t * b.y }; };
  const sample = (s) => { const pts = []; for (let i = 1; i < s.pts.length; i++) for (let k = 0; k <= 300; k++) pts.push(bez(s.pts[i - 1], s.pts[i], k / 300)); return pts; };
  const before = sample(curve); const hit = P.nearestSegment([curve], { x: 62, y: 62 }, 30); const at = P.splitSegment(curve, hit.i, hit.t); const after = sample(curve);
  const far = Math.max(...after.map((p) => Math.min(...before.map((q) => Math.hypot(p.x - q.x, p.y - q.y)))));
  out.split = [curve.pts.length, at, far];
  P.setSmooth(curve, 1, false); const cp = curve.pts[1]; out.corner = cp.ix === cp.x && cp.ox === cp.x && cp.iy === cp.y;
  P.setSmooth(curve, 1, true); const cs = curve.pts[1]; out.smooth = Math.abs((cs.ix - cs.x) * (cs.oy - cs.y) - (cs.iy - cs.y) * (cs.ox - cs.x)) < 1e-6 && Math.hypot(cs.ox - cs.x, cs.oy - cs.y) > 1;
  // A selection outline becomes a path that selects (almost) the same pixels.
  const W = 160, Hh = 120; const sel = new Float32Array(W * Hh); for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) sel[y * W + x] = Math.hypot(x + 0.5 - 70, y + 0.5 - 60) <= 40 || (x >= 115 && x < 150 && y >= 20 && y < 100) ? 1 : 0;
  const subs = P.selectionToSubs(sel, W, Hh); const back2 = P.pathMask(subs, W, Hh); let inter = 0, uni = 0;
  for (let i = 0; i < sel.length; i++) { const a = sel[i] > 0.5, b = back2[i] > 0.5; if (a && b) inter++; if (a || b) uni++; }
  out.fromSel = [subs.length, inter / uni, subs.reduce((n2, s) => n2 + s.pts.length, 0)];
  // Messy saved data is cleaned; paths are undo steps; they are saved and loaded with the picture and follow crops.
  const cl = P.cleanPaths([{ subs: [{ pts: [{ x: 'a' }] }] }, null, { id: 'x', name: 5, subs: [{ closed: 1, pts: [{ x: 1, y: 2 }] }] }, 'junk']);
  out.clean = [cl.length, cl[1].subs[0].pts[0].ix, cl[1].name, cl[1].subs[0].closed];
  const d = PhotoDoc.blank(200, 100, '#ffffff'); const p1 = { id: 'p1', name: 'Outline', subs: [sq(10, 10, 60, 40)] };
  P.setPaths(d, [p1], 'New path', 'p1'); out.undo = [d.paths.length, P.activePath(d)?.name]; d.history.undo(); out.undo.push(d.paths.length, d.activePathId); d.history.redo(); out.undo.push(d.paths.length, P.activePath(d)?.name);
  const snap = d.structSnap(false); d.paths = []; d.restoreStruct(snap); out.snap = d.paths.length;
  const store = new Map(); const project = { assets: { add: async (b, o) => { store.set(o.id, b); }, blob: async (id) => store.get(id), remove: async (id) => store.delete(id) }, current: { assets: [] } };
  const meta = JSON.parse(JSON.stringify(await d.save(project))); const d2 = await PhotoDoc.load(meta, project); out.saved = [d2.paths.length, d2.activePathId, d2.paths[0].subs[0].pts[2].x];
  P.mapPaths(d2, (pt) => ({ x: pt.x - 5, y: pt.y - 5 })); out.mapped = d2.paths[0].subs[0].pts[0].x + ',' + d2.paths[0].subs[0].pts[0].y;
  return out;
});
ok(geo.corners === '40,30 330,60 300,250 60,220' && geo.inverse < 1e-9 && geo.quadOK[0] && !geo.quadOK[1], 'perspective maths: corners land exactly, the inverse undoes it, crossed shapes are refused', geo);
ok(geo.cropErr < 10 && geo.size[0] >= 280 && geo.size[1] >= 190, `perspective crop straightens a tilted picture back (average error ${geo.cropErr.toFixed(1)} of 255)`, [geo.cropErr, geo.size]);
ok(geo.rot === '1321x997 963x642 800x1200 1200x800' && geo.dot < 1, 'turning by any angle: grow, crop and keep-size canvas sizes, and points land where they should', [geo.rot, geo.dot]);
ok(geo.maskCorner[0] === 255 && geo.maskCorner[1] === 255, 'a turned mask shows (white) in the new corners', geo.maskCorner);
ok(geo.lw[0] >= 0.9 && geo.lw[1] <= 4 && geo.chordMax > 15, `the magnetic lasso follows the edge (${Math.round(geo.lw[0] * 100)}% of the path within 2.5px of the rim; a straight line strays ${Math.round(geo.chordMax)}px) in ${Math.round(geo.lwMs)}ms`, geo.lw);
ok(Math.abs(geo.area - 1600) <= 45 && Math.abs(geo.hole - (56 * 56 - 400)) <= 60, 'paths: a closed square selects the right area, and a shape inside another makes a hole', [geo.area, geo.hole]);
ok(geo.split[0] === 3 && geo.split[1] === 1 && geo.split[2] < 0.5 && geo.corner && geo.smooth, 'adding a point to a curve keeps its shape; points switch between corner and smooth', [geo.split, geo.corner, geo.smooth]);
ok(geo.fromSel[0] === 2 && geo.fromSel[1] > 0.97, `a selection outline becomes a path that selects the same pixels (${(geo.fromSel[1] * 100).toFixed(1)}% overlap, ${geo.fromSel[2]} points)`, geo.fromSel);
ok(geo.clean.join() === '2,1,5,true' && geo.undo.join() === '1,Outline,0,,1,Outline' && geo.snap === 1, 'messy saved paths are cleaned; making a path is one undo step', [geo.clean, geo.undo, geo.snap]);
ok(geo.saved.join() === '1,p1,60' && geo.mapped === '5,5', 'paths are saved with the picture, load back, and move with crops', [geo.saved, geo.mapped]);

ok(!errors.length, 'no errors in the page', errors.slice(0, 6));
await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
