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
//  3e. retouching maths: red eye (finds the pupil, keeps the catch light, leaves skin and lips alone), blending an
//     image AI's fill into the picture (the seam and the model's drift go, what it drew stays, nothing bleeds in) and
//     seamless pasting (the seam disappears, the texture stays),
//  3f. filter maths: known answers for the filter library (blurs, smart sharpen, distortions, stylize, render,
//     dehaze), solid edges after blurs that move pixels, and every filter in the menu running,
//  3g. selection maths: expand, contract, border, smooth, grow, similar, color ranges (skin tones of every shade)
//     and the in-focus area,
//  4. the app: the retouching and painting tools (tool groups, Patch, Content-aware move, Red eye, Quick mask,
//     History brush, Pencil, pen pressure, locked transparency, the Clone stamp),
//  5. the app: filters (the Filter menu and panel, live preview, placing a center, Repeat, Fade, search, filters on
//     layer masks and in Quick mask),
//  6. the app: filter layers (added from the panel or the Layer menu, kept results, editing with undo, masks,
//     clipping, placing a center, merging down, saving),
//  7. the app: selection tools (Modify with a live preview, Reselect, Grow, Similar, Color range, saved selections),
//  8. the app: copy and paste (in place, into a selection), Stroke, content-aware resize, Duplicate, Trim, Crop to
//     selection, Auto contrast, matting, Navigator, Info and Channels,
//  9. the app: the AI tools for filters, filter layers, selections, Stroke, content-aware resize, Auto tone and crop,
// 10. the app: the generate bar by the selection (with a stand-in image AI): placing, words or Remove, progress and
//     Stop, the result as a masked layer, tries, Done, Undo, the area filled from its surroundings, narrow screens,
// 11. the app: a frame sent from Effects or Video to Photo goes back to the app it came from (overlay or freeze frame).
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
page.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR_|Failed to load resource|11434|1234|XNNPACK/.test(m.text())) errors.push('[console] ' + m.text()); });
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

/* ---------- 3e. Retouching maths ---------- */
const rt = await E(async () => {
  const { fixRedEye, seamlessPaste, shiftMask, clipBox, blendFill } = await import('/src/apps/photo/retouch.js');
  const out = {};
  const img = (w, h, f) => { const d = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [r, g, b] = f(x, y); const o = (y * w + x) * 4; d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255; } return new ImageData(d, w, h); };
  const W = 80, H = 60;
  const eye = img(W, H, (x, y) => { const r = Math.hypot(x - 40, y - 30); if (Math.hypot(x - 43, y - 27) < 2.2) return [250, 250, 245]; if (r < 10) return [190 - r * 4, 40, 45]; if (r < 16) return [100, 70, 50]; if (r < 22) return [240, 240, 235]; return [220, 170, 140]; });
  const before = new Uint8ClampedArray(eye.data); const res = fixRedEye(eye, { x: 20, y: 10, w: 40, h: 40 });
  let red = 0, skin = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; const r = Math.hypot(x - 40, y - 30); if (r < 8 && Math.hypot(x - 43, y - 27) > 3.5) red = Math.max(red, eye.data[o] - Math.max(eye.data[o + 1], eye.data[o + 2])); if (r > 11.5 && (eye.data[o] !== before[o] || eye.data[o + 1] !== before[o + 1])) skin++; }
  const cl = (43 * 1 + 27 * W) * 4; out.eye = { n: res.n, red, skin, catch: eye.data[cl] === before[cl] };
  out.skinOnly = fixRedEye(img(40, 40, () => [225, 160, 130]), { x: 0, y: 0, w: 40, h: 40 }).n;
  out.lips = fixRedEye(img(60, 40, (x, y) => (((x - 30) / 22) ** 2 + ((y - 20) / 6) ** 2 < 1 ? [200, 95, 100] : [225, 165, 135])), { x: 0, y: 0, w: 60, h: 40 });
  // Seamless paste: a reddish texture into a brown ramp.
  const S = 120; const noise = (x, y) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
  const dst = img(S, S, (x, y) => { const v = 60 + x * 1.2, t = noise(x, y) * 30; return [v + t, v * 0.8 + t, v * 0.6 + t]; });
  const src = img(S, S, (x, y) => { const t = noise(x + 7, y + 3) * 30; return [180 + t, 60 + t, 40 + t]; });
  const mask = new Float32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) mask[y * S + x] = Math.hypot(x - 60, y - 60) < 30 ? 1 : 0;
  const seam = (im) => { let t = 0, k = 0; for (let y = 0; y < S; y++) for (let x = 1; x < S; x++) if (mask[y * S + x] !== mask[y * S + x - 1]) { for (let c = 0; c < 3; c++) t += Math.abs(im.data[(y * S + x) * 4 + c] - im.data[(y * S + x - 1) * 4 + c]); k += 3; } return t / k; };
  const naive = new ImageData(new Uint8ClampedArray(dst.data), S, S); for (let i = 0; i < S * S; i++) if (mask[i]) for (let c = 0; c < 3; c++) naive.data[i * 4 + c] = src.data[i * 4 + c];
  const outI = new ImageData(new Uint8ClampedArray(dst.data), S, S); seamlessPaste(outI, src, mask);
  const hp = (im, x, y, c) => im.data[(y * S + x) * 4 + c] - (im.data[(y * S + x - 1) * 4 + c] + im.data[(y * S + x + 1) * 4 + c]) / 2;
  let e = 0, k = 0; for (let y = 40; y < 80; y++) for (let x = 40; x < 80; x++) for (let c = 0; c < 3; c++) { e += Math.abs(hp(outI, x, y, c) - hp(src, x, y, c)); k++; }
  const keep = new ImageData(new Uint8ClampedArray(dst.data), S, S); seamlessPaste(keep, src, mask, { adapt: 0.3 });
  out.paste = { naive: seam(naive), blended: seam(outI), texture: e / k, keepMid: Math.abs(keep.data[(60 * S + 60) * 4] - src.data[(60 * S + 60) * 4]), keepSeam: seam(keep) };
  out.helpers = [JSON.stringify(clipBox({ x: -5, y: 3, w: 20, h: 100 }, 10, 50)), shiftMask(new Float32Array([1, 0, 0, 0]), 2, 2, 1, 1).join()];
  // Blending a fill: an orange sky with a dark wall along the bottom; the area (40..120 x 30..96) sits on the wall.
  // The model's fill is too pale (more so further in) and has a red disc in the middle; outside it matches.
  {
    const FW = 160, FH = 120, x0 = 40, x1 = 120, y0 = 30, y1 = 96;
    const sky = (x, y) => [230 - y * 0.3 + noise(x, y) * 8, 140 + y * 0.5 + noise(x + 3, y) * 8, 90 + y * 0.6 + noise(x, y + 5) * 8];
    const wall = [90, 100, 120];
    const orig = img(FW, FH, (x, y) => (y >= y1 ? wall : sky(x, y)));
    const inA = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;
    const disc = (x, y) => Math.hypot(x - 80, y - 62) < 12;
    // Models also change a few pixels past the area: there it is pale too (the layer's mask shows a little of it).
    const out3 = (x, y) => !inA(x, y) && y < y1 && Math.max(x0 - x, x - (x1 - 1), y0 - y, 0) <= 3;
    const gen = img(FW, FH, (x, y) => {
      if (out3(x, y)) { const s0 = sky(x, y); return [s0[0], s0[1] + 18, s0[2] + 25]; }
      if (!inA(x, y)) return y >= y1 ? wall : sky(x, y);
      if (disc(x, y)) return [220, 30, 30];
      const d = Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y), s0 = sky(x, y), k = 18 + Math.min(30, d * 1.2);
      return [s0[0], s0[1] + k, s0[2] + k * 1.4];
    });
    const m = new Float32Array(FW * FH); for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) m[y * FW + x] = inA(x, y) ? 1 : 0;
    const res = new ImageData(new Uint8ClampedArray(gen.data), FW, FH);
    blendFill(orig, res, m, { ref: orig, edge: 6 });
    const meanDiff = (im, cells) => { let t = 0, k = 0; for (const [x, y] of cells) for (let c = 0; c < 3; c++) { t += Math.abs(im.data[(y * FW + x) * 4 + c] - orig.data[(y * FW + x) * 4 + c]); k++; } return t / k; };
    const edgeCells = [], bandCells = [], bottomCells = [], discCells = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const d = Math.min(x - x0, x1 - 1 - x, y - y0); if (disc(x, y)) { discCells.push([x, y]); continue; }
      if (y < y1 - 8 && d < 2) edgeCells.push([x, y]); else if (y < y1 - 8 && d < 10) bandCells.push([x, y]);
      if (y >= y1 - 6) bottomCells.push([x, y]);
    }
    const discMean = [0, 1, 2].map((c) => discCells.reduce((t, [x, y]) => t + res.data[(y * FW + x) * 4 + c], 0) / discCells.length);
    let outsideSame = true; for (let i = 0; i < FW * FH; i++) if (!m[i]) for (let c = 0; c < 3; c++) if (res.data[i * 4 + c] !== gen.data[i * 4 + c]) outsideSame = false;
    // With outside, those pixels get the change too; far away nothing changes.
    const res2 = blendFill(orig, new ImageData(new Uint8ClampedArray(gen.data), FW, FH), m, { ref: orig, edge: 6, outside: true });
    const ringCells = [], farCells = [];
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      if (out3(x, y) && y > y0 + 4 && y < y1 - 8) ringCells.push([x, y]);
      if (Math.max(x0 - x, x - (x1 - 1), y0 - y, y - (y1 - 1)) >= 24) farCells.push([x, y]);
    }
    const farSame = farCells.every(([x, y]) => [0, 1, 2].every((c) => res2.data[(y * FW + x) * 4 + c] === gen.data[(y * FW + x) * 4 + c]));
    out.blend = { edgeBefore: meanDiff(gen, edgeCells), edgeAfter: meanDiff(res, edgeCells), bandBefore: meanDiff(gen, bandCells), bandAfter: meanDiff(res, bandCells),
      bottomBefore: meanDiff(gen, bottomCells), bottomAfter: meanDiff(res, bottomCells), disc: discMean.map(Math.round), outsideSame,
      ringBefore: meanDiff(gen, ringCells), ringAfter: meanDiff(res2, ringCells), farSame };
  }
  // keep (fills with words): the top of the area came out pale; the rest is what was there, with a red disc drawn in it.
  // The old colors hold where the model kept them, so the top's change does not spread down; the disc is not pulled.
  {
    const KW = 160, KH = 120, x0 = 30, x1 = 130, y0 = 20, y1 = 100;
    const sky = (x, y) => [235 - y * 0.2 + noise(x, y) * 6, 150 + y * 0.4 + noise(x + 3, y) * 6, 95 + y * 0.5 + noise(x, y + 5) * 6];
    const orig = img(KW, KH, sky);
    const inA = (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1, r = (x, y) => Math.hypot(x - 80, y - 76);
    const gen = img(KW, KH, (x, y) => { const s0 = sky(x, y); if (!inA(x, y)) return s0; if (r(x, y) < 9) return [200, 30, 30]; return y < 50 ? [s0[0], s0[1] + 30, s0[2] + 40] : s0; });
    const m = new Float32Array(KW * KH); for (let y = 0; y < KH; y++) for (let x = 0; x < KW; x++) m[y * KW + x] = inA(x, y) ? 1 : 0;
    const run = (keep) => blendFill(orig, new ImageData(new Uint8ClampedArray(gen.data), KW, KH), m, { ref: orig, edge: 6, keep });
    const diff = (im, test) => { let t = 0, k = 0; for (let y = 0; y < KH; y++) for (let x = 0; x < KW; x++) if (test(x, y)) { for (let c = 0; c < 3; c++) t += Math.abs(im.data[(y * KW + x) * 4 + c] - orig.data[(y * KW + x) * 4 + c]); k += 3; } return t / k; };
    const low = (x, y) => x >= 45 && x < 115 && y >= 60 && y < 88 && r(x, y) >= 14, rim = (x, y) => r(x, y) >= 10 && r(x, y) < 14, top = (x, y) => x >= 45 && x < 115 && y >= 24 && y < 40;
    const a = run(0), b = run(28);
    let red = [0, 0, 0], kd = 0; for (let y = 0; y < KH; y++) for (let x = 0; x < KW; x++) if (r(x, y) < 7) { kd++; for (let c = 0; c < 3; c++) red[c] += b.data[(y * KW + x) * 4 + c]; }
    out.keep = { without: diff(a, low), with: diff(b, low), rim: diff(b, rim), topBefore: diff(gen, top), topAfter: diff(b, top), disc: red.map((v) => Math.round(v / kd)) };
  }
  return out;
});
ok(rt.eye.n > 250 && rt.eye.red <= 2 && rt.eye.skin === 0 && rt.eye.catch, 'red eye: the pupil turns dark and neutral; the catch light, iris and skin stay', rt.eye);
ok(rt.skinOnly === 0 && rt.lips.n === 0 && rt.lips.notRound, 'red eye leaves skin and lips alone', [rt.skinOnly, rt.lips]);
ok(rt.paste.naive > 30 && rt.paste.blended < 12 && rt.paste.texture < 1, `seamless paste: the seam drops from ${rt.paste.naive.toFixed(1)} to ${rt.paste.blended.toFixed(1)} and the texture is kept`, rt.paste);
ok(rt.paste.keepMid < 8 && rt.paste.keepSeam < 12, 'with less color blending, a moved thing keeps its own colors in the middle and still blends at the edge', rt.paste);
ok(rt.helpers[0] === '{"x":0,"y":3,"w":10,"h":47}' && rt.helpers[1] === '0,0,0,1', 'boxes are clipped to the picture and masks move', rt.helpers);
ok(rt.blend.edgeBefore > 12 && rt.blend.edgeAfter < 4 && rt.blend.bandAfter < rt.blend.bandBefore * 0.35,
  `blending a fill: the step at the edge drops from ${rt.blend.edgeBefore.toFixed(1)} to ${rt.blend.edgeAfter.toFixed(1)}, the model's drift near it from ${rt.blend.bandBefore.toFixed(1)} to ${rt.blend.bandAfter.toFixed(1)}`, rt.blend);
ok(rt.blend.bottomAfter <= rt.blend.bottomBefore + 2 && rt.blend.disc[0] > 190 && rt.blend.disc[1] < 70 && rt.blend.disc[2] < 70 && rt.blend.outsideSame,
  'blending a fill: a wall along the edge does not bleed in, the red disc the model drew stays red, and nothing outside changes', rt.blend);
ok(rt.keep.without > 2 && rt.keep.with < rt.keep.without / 3 && rt.keep.rim < 3 && rt.keep.topAfter < rt.keep.topBefore * 0.5 && rt.keep.disc[0] > 185 && rt.keep.disc[1] < 45,
  `blending a fill with words: where the model kept what was there it stays (${rt.keep.without.toFixed(1)} off without that, ${rt.keep.with.toFixed(1)} with it), the pale part is still fixed, and the drawn disc stays red with no rim`, rt.keep);
ok(rt.blend.ringBefore > 10 && rt.blend.ringAfter < 4 && rt.blend.farSame,
  `blending a fill: the pixels just past the edge that the layer shows get the change too (${rt.blend.ringBefore.toFixed(1)} to ${rt.blend.ringAfter.toFixed(1)}); far away nothing changes`, rt.blend);

/* ---------- 3f. Filter maths ---------- */
const fm = await E(async () => {
  const F = await import('/src/vision/filters.js'); const A = await import('/src/vision/adjust.js');
  const out = {};
  const mkc = (w, h, f) => { const c = new OffscreenCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true }); const im = x.createImageData(w, h); for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) { const v = f(xx, y); const o = (y * w + xx) * 4; im.data[o] = v[0]; im.data[o + 1] = v[1]; im.data[o + 2] = v[2]; im.data[o + 3] = v[3] ?? 255; } x.putImageData(im, 0, 0); return c; };
  const dat = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
  const px = (c, x, y) => Array.from(dat(c).slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 4));
  const diff = (a, b) => { const da = dat(a), db = dat(b); let m = 0, s = 0; for (let i = 0; i < da.length; i++) { if (i % 4 === 3) continue; const e = Math.abs(da[i] - db[i]); s += e; if (e > m) m = e; } return { max: m, mean: s / (da.length * 0.75) }; };
  const noise = (x, y) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
  const photo = mkc(160, 120, (x, y) => { const v = 60 + x + noise(x, y) * 30; return [v + 40 * (y > 60), v * 0.8, v * 0.6 + 60 * (x > 80)]; });
  const run = (id, p, c = photo) => F.runMoreFilter(c, id, { _box: { x: 0, y: 0, w: c.width, h: c.height }, _fg: '#000000', _bg: '#ffffff', ...p });
  const flat = mkc(80, 60, () => [200, 100, 50]);
  out.blurEdge = px(run('blur', { radius: 6 }, flat), 0, 0);
  const dot = mkc(41, 41, (x, y) => (x === 20 && y === 20 ? [255, 255, 255] : [0, 0, 0]));
  const bb = run('boxblur', { radius: 2 }, dot); out.box = [px(bb, 20, 20)[0], px(bb, 22, 22)[0], px(bb, 23, 20)[0]];
  const step = mkc(80, 40, (x, y) => { const v = (x < 40 ? 60 : 190) + (noise(x, y) - 0.5) * 40; return [v, v, v]; });
  const sd = (c) => { const d = dat(c); let s = 0, s2 = 0, n = 0; for (let y = 5; y < 35; y++) for (let x = 5; x < 30; x++) { const v = d[(y * 80 + x) * 4]; s += v; s2 += v * v; n++; } return Math.sqrt(s2 / n - (s / n) ** 2); };
  const sb = run('surface', { radius: 6, threshold: 30 }, step); out.surface = { before: sd(step), after: sd(sb), edge: px(sb, 41, 20)[0] - px(sb, 38, 20)[0] };
  const star = mkc(101, 101, (x, y) => (Math.abs(x - 50) <= 1 && Math.abs(y - 50) <= 1 ? [255, 255, 255] : [10, 10, 10]));
  const area = (c) => { const d = dat(c); let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 16) n++; return n; };
  out.lens = { circle: area(run('lensblur', { radius: 10, bright: 100, threshold: 200 }, star)), hex: area(run('lensblur', { radius: 10, bright: 100, threshold: 200, shape: 'hexagon' }, star)) };
  const soft = run('blur', { radius: 2 }, mkc(80, 40, (x) => (x < 40 ? [70, 70, 70] : [180, 180, 180])));
  const width = (c) => { const d = dat(c); let a = -1, b = -1; for (let x = 0; x < 80; x++) { const v = d[(20 * 80 + x) * 4]; if (a < 0 && v > 81) a = x; if (b < 0 && v > 169) b = x; } return b - a; };
  const range = (c) => { const d = dat(c); let mn = 255, mx = 0; for (let x = 0; x < 80; x++) { const v = d[(20 * 80 + x) * 4]; mn = Math.min(mn, v); mx = Math.max(mx, v); } return [mn, mx]; };
  const sh = run('smartsharpen', { amount: 300, radius: 2, noise: 0, halo: 100 }, soft);
  out.sharpen = { soft: width(soft), sharp: width(sh), lens: width(run('smartsharpen', { amount: 100, radius: 2, noise: 0, halo: 100, method: 'lens' }, soft)), halo: range(sh), noHalo: range(run('smartsharpen', { amount: 300, radius: 2, noise: 0, halo: 0 }, soft)) };
  out.identity = [['pinch', { amount: 0 }], ['twirl', { angle: 0 }], ['spherize', { amount: 0 }], ['wave', { amp: 0 }], ['lenscorr', {}], ['offset', { dx: 0, dy: 0 }]].map(([id, p]) => diff(photo, run(id, p)).max);
  const off = run('offset', { dx: 30, dy: -10, edge: 'wrap' }); out.offset = px(off, 35, 50).join() === px(photo, 5, 60).join() && px(off, 10, 115).join() === px(photo, 140, 5).join();
  const pol = run('polar', { mode: 'torect' }, run('polar', { mode: 'topolar' })); { const a = dat(photo), b = dat(pol); let s = 0, n = 0; for (let y = 20; y < 100; y++) for (let x = 20; x < 140; x++) { s += Math.abs(a[(y * 160 + x) * 4 + 1] - b[(y * 160 + x) * 4 + 1]); n++; } out.polar = s / n; }
  out.minmax = [px(run('maximum', { radius: 2 }, dot), 22, 22)[0], px(run('maximum', { radius: 2 }, dot), 23, 20)[0], px(run('minimum', { radius: 2 }, dot), 20, 20)[0]];
  out.custom = [diff(photo, run('custom', { kernel: '0 0 0 0 1 0 0 0 0' })).max, diff(photo, run('custom', { kernel: 'oops' })).max, px(run('custom', { kernel: '1 1 1 1 1 1 1 1 1' }, dot), 21, 21)[0]];
  out.solarize = px(run('solarize', { level: 128 }, flat), 5, 5).slice(0, 3);
  const ct = run('contour', { level: 128 }, mkc(40, 10, (x) => (x < 20 ? [200, 200, 200] : [40, 40, 40]))); out.contour = [px(ct, 19, 5)[0], px(ct, 10, 5)[0], px(ct, 30, 5)[0]];
  const white = mkc(80, 80, () => [255, 255, 255]), black = mkc(80, 80, () => [0, 0, 0]); const avg = (c) => { const d = dat(c); let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length * 0.75); };
  out.halftone = [avg(run('colorhalftone', {}, white)), avg(run('colorhalftone', {}, black))];
  { const cr = dat(run('crystallize', { size: 20 })); const cols = new Set(); for (let i = 0; i < cr.length; i += 4) cols.add(cr[i] + ',' + cr[i + 1] + ',' + cr[i + 2]); out.cells = cols.size; }
  out.clouds = [diff(run('clouds', { seed: 3 }, flat), run('clouds', { seed: 3 }, flat)).max, diff(run('clouds', { seed: 3 }, flat), run('clouds', { seed: 4 }, flat)).mean];
  const clean = mkc(200, 150, (x, y) => { const v = noise((x * 0.3) | 0, (y * 0.3) | 0); return [40 + v * 180, 90 + v * 100, 60 + v * 60]; }); const cd = dat(clean);
  const hazy = mkc(200, 150, (x, y) => { const o = (y * 200 + x) * 4; const t = 0.35 + 0.6 * (x / 200); return [cd[o] * t + 215 * (1 - t), cd[o + 1] * t + 220 * (1 - t), cd[o + 2] * t + 228 * (1 - t)]; });
  out.dehaze = [diff(clean, hazy).mean, diff(clean, run('dehaze', { amount: 100 }, hazy)).mean];
  // Blurs and lens fixes that move pixels keep the picture's edges solid (no transparency creeps in).
  const edgy = mkc(200, 150, (x, y) => [x, y, 128]);
  out.solid = Object.fromEntries([['spin', { angle: 40, cx: 20, cy: 20 }], ['motion', { length: 40, angle: 30 }], ['lenscorr', { distort: -60, red: 50 }], ['tiltshift', {}], ['lensblur', { radius: 30 }]].map(([id, p]) => { const d = dat(run(id, p, edgy)); let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 250) n++; return [id, n]; }));
  out.clearEdges = (() => { const d = dat(run('lenscorr', { distort: -60, edge: 'clear' }, edgy)); return d[3]; })();
  // Every filter in the menu runs and keeps the picture's size.
  const ids = F.FILTER_GROUPS.flatMap((g) => g.ids); const bad = [];
  for (const id of ids) { const def = F.MORE_FILTERS.find((f) => f.id === id) || A.FILTERS.find((f) => f.id === id); if (!def) { bad.push(id + ': missing'); continue; } const p = Object.fromEntries(def.params.map((q) => [q.id, q.value])); try { const o = run(id, p) || A.applyFilter(photo, id, p); if (!o || o.width !== 160 || o.height !== 120) bad.push(id + ': size'); } catch (e) { bad.push(id + ': ' + e.message); } }
  out.all = { n: ids.length, unique: new Set(ids).size, bad };
  return out;
});
ok(fm.blurEdge[3] === 255 && Math.abs(fm.blurEdge[0] - 200) <= 1, 'Gaussian blur keeps the picture edges solid', fm.blurEdge);
ok(fm.box[0] === 10 && fm.box[1] === 10 && fm.box[2] === 0, 'Box blur spreads one pixel evenly over its box', fm.box);
ok(fm.surface.after < fm.surface.before / 4 && fm.surface.edge > 100, `Surface blur removes noise (${fm.surface.before.toFixed(1)} → ${fm.surface.after.toFixed(1)}) and keeps the edge`, fm.surface);
ok(fm.lens.circle > 330 && fm.lens.circle < 560 && fm.lens.hex < fm.lens.circle && fm.lens.hex > 280, 'Lens blur turns a bright point into a disc (six-sided when asked)', fm.lens);
ok(fm.sharpen.sharp < fm.sharpen.soft && fm.sharpen.lens < fm.sharpen.soft && fm.sharpen.halo[0] >= 69 && fm.sharpen.halo[1] <= 181 && fm.sharpen.noHalo[0] < 60, 'Smart sharpen makes edges crisper; "prevent halos" keeps them inside the old range', fm.sharpen);
ok(fm.identity.every((v) => v === 0), 'distortions at zero leave the picture exactly as it was', fm.identity);
ok(fm.offset && fm.polar < 8, 'Offset wraps around exactly; Polar coordinates turn back into the picture', [fm.offset, fm.polar]);
ok(fm.minmax.join() === '255,0,0' && fm.custom[0] === 0 && fm.custom[1] === 0 && fm.custom[2] === 28, 'Maximum, Minimum and the Custom kernel give the known answers (a bad kernel changes nothing)', [fm.minmax, fm.custom]);
ok(fm.solarize.join() === '55,100,50' && fm.contour.join() === '0,255,255', 'Solarize and Trace contour give the known answers', [fm.solarize, fm.contour]);
ok(fm.halftone[0] === 255 && fm.halftone[1] < 5 && fm.cells > 20, 'Color halftone keeps white white and black black; Crystallize makes flat cells', [fm.halftone, fm.cells]);
ok(fm.clouds[0] === 0 && fm.clouds[1] > 10, 'Clouds are the same for the same variation and different for another', fm.clouds);
ok(fm.dehaze[1] < fm.dehaze[0] * 0.8, `Dehaze brings a hazy picture closer to the clear one (${fm.dehaze[0].toFixed(1)} → ${fm.dehaze[1].toFixed(1)})`, fm.dehaze);
ok(Object.values(fm.solid).every((n) => n === 0) && fm.clearEdges === 0, 'spin and motion blur, lens correction, tilt-shift and lens blur keep the edges solid ("leave transparent" leaves them clear)', [fm.solid, fm.clearEdges]);
ok(fm.all.n === 49 && fm.all.unique === 49 && !fm.all.bad.length, `all ${fm.all.n} filters in the Filter menu run`, fm.all);

/* ---------- 3g. Selection maths ---------- */
const sm = await E(async () => {
  const S = await import('/src/vision/selectops.js'); const out = {};
  const W = 60, H = 60; const sq = new Float32Array(W * H); for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) sq[y * W + x] = 1;
  const at = (m, x, y) => +m[y * W + x].toFixed(2);
  const ex = S.expandSelection(sq, W, H, 5); out.expand = [at(ex, 15, 30), at(ex, 14, 30), at(ex, 16, 16), at(ex, 15, 15)];
  const ct = S.contractSelection(sq, W, H, 3); out.contract = [at(ct, 22, 30), at(ct, 23, 30), at(ct, 30, 30)];
  const bd = S.borderSelection(sq, W, H, 6); out.border = [at(bd, 30, 30), at(bd, 17, 30), at(bd, 22, 30), at(bd, 16, 30), at(bd, 23, 30)];
  const speck = Float32Array.from(sq); for (let y = 5; y < 8; y++) for (let x = 5; x < 8; x++) speck[y * W + x] = 1;
  const smo = S.smoothSelection(speck, W, H, 4); out.smooth = [at(smo, 6, 6), at(smo, 30, 30)];
  const img = new ImageData(W, H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; const red = (x < 25 && y < 25) || (x > 40 && y > 40); img.data.set(red ? [200 + ((x * 7 + y * 3) % 20), 30, 40, 255] : [30, 60, 200, 255], o); }
  const seed = new Float32Array(W * H); seed[10 * W + 10] = 1; const cnt = (m) => m.reduce((a, v) => a + (v >= 0.5 ? 1 : 0), 0);
  out.grow = cnt(S.growSelection(img, seed, 20)); out.similar = cnt(S.similarSelection(img, seed, 20));
  const tones = [[255, 224, 196], [241, 194, 167], [224, 172, 135], [198, 134, 96], [161, 102, 71], [120, 74, 50], [87, 52, 36], [60, 38, 28]];
  const non = [[40, 90, 200], [60, 160, 70], [128, 128, 128], [250, 250, 250], [10, 10, 10], [200, 40, 160], [230, 220, 60], [40, 180, 200]];
  const all = [...tones, ...non]; const ci = new ImageData(all.length, 1); all.forEach((c, i) => ci.data.set([...c, 255], i * 4));
  out.skin = Array.from(S.colorRangeSelect(ci, { mode: 'skin', fuzz: 40 }));
  out.sampled = Array.from(S.colorRangeSelect(ci, { mode: 'sampled', samples: [[60, 160, 70]], fuzz: 40 }));
  out.blues = Array.from(S.colorRangeSelect(ci, { mode: 'blues', fuzz: 40 }));
  const FW = 400, FH = 300; const fi = new ImageData(FW, FH); const noise = (x, y) => ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
  const base = new Float32Array(FW * FH); for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) base[y * FW + x] = noise(x, y);
  const { gaussF } = await import('/src/vision/filters.js'); const bl = gaussF(base, FW, FH, 4);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { const v = (x < FW / 2 ? base[y * FW + x] : bl[y * FW + x]) * 160 + 50; fi.data.set([v, v * 0.9, v * 0.8, 255], (y * FW + x) * 4); }
  const fa = S.focusArea(fi, {}); let l = 0, r = 0; for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) { if (x < FW / 2 - 20) l += fa[y * FW + x]; else if (x > FW / 2 + 20) r += fa[y * FW + x]; }
  out.focus = [l / ((FW / 2 - 20) * FH), r / ((FW / 2 - 20) * FH)];
  return out;
});
ok(sm.expand.join() === '1,0,0.34,0' && sm.contract.join() === '0,1,1', 'Expand grows with round corners; Contract shrinks by the exact amount', [sm.expand, sm.contract]);
ok(sm.border.join() === '0,1,1,0,0' && sm.smooth.join() === '0,1', 'Border selects a band along the edge; Smooth drops small specks', [sm.border, sm.smooth]);
ok(sm.grow === 625 && sm.similar === 986, 'Grow adds touching pixels of similar color; Similar adds them anywhere', [sm.grow, sm.similar]);
ok(sm.skin.slice(0, 8).every((v) => v > 0.7) && sm.skin.slice(8).every((v) => v === 0), 'Color range: skin tones finds skin from very light to very dark, and nothing else', sm.skin);
ok(sm.sampled.findIndex((v) => v === 1) === 9 && sm.sampled.filter((v) => v > 0).length === 1 && sm.blues[8] === 1, 'Color range: sampled colors and color families', [sm.sampled, sm.blues]);
ok(sm.focus[0] > 0.9 && sm.focus[1] < 0.1, `Focus area finds the sharp half (${sm.focus.map((v) => v.toFixed(2)).join(' vs ')})`, sm.focus);

/* ---------- 4. The app: retouching and painting tools ---------- */
await page.evaluate(() => (location.hash = 'photo'));
await page.waitForSelector('.app-view[data-app="photo"].active > :not(.loading-block)', { timeout: 30000 }); await page.waitForTimeout(400);
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
  const im = x.createImageData(1200, 800); const d = im.data; const noise = (a, b) => ((Math.sin(a * 12.9898 + b * 78.233) * 43758.5453) % 1 + 1) % 1;
  for (let y = 0; y < 800; y++) for (let xx = 0; xx < 1200; xx++) { const o = (y * 1200 + xx) * 4; const n = noise(xx, y) * 22; if (y > 470) { d[o] = 60 + n; d[o + 1] = 130 + n * 1.5; d[o + 2] = 50 + n; } else { d[o] = 214 + n; d[o + 1] = 168 + n; d[o + 2] = 140 + n; } d[o + 3] = 255; }
  x.putImageData(im, 0, 0);
  x.fillStyle = '#4a2c22'; x.beginPath(); x.arc(200, 200, 12, 0, 7); x.fill();
  x.fillStyle = '#f3f1ec'; x.beginPath(); x.ellipse(900, 200, 44, 24, 0, 0, 7); x.fill(); x.fillStyle = '#6b4a32'; x.beginPath(); x.arc(900, 200, 17, 0, 7); x.fill();
  x.fillStyle = '#c8202c'; x.beginPath(); x.arc(900, 200, 10, 0, 7); x.fill(); x.fillStyle = '#fbfbf8'; x.beginPath(); x.arc(904, 196, 2.5, 0, 7); x.fill();
  x.fillStyle = '#2f5fd0'; x.beginPath(); x.arc(300, 620, 40, 0, 7); x.fill();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Retouch test' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(300);
const toScreen = (x, y) => E(async ([x, y]) => { const { shell } = await import('/src/core/shell.js'); const v = shell.instance('photo').view; const r = v.canvas.getBoundingClientRect(); return { x: r.left + v.panX + x * v.zoom, y: r.top + v.panY + y * v.zoom }; }, [x, y]);
const px = (x, y) => E(async ([x, y]) => { const { shell } = await import('/src/core/shell.js'); return Array.from(shell.instance('photo').doc.active.canvas.getContext('2d').getImageData(x, y, 1, 1).data); }, [x, y]);
const docInfo = () => E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return { steps: d.history.undoStack.length, last: d.history.undoStack.at(-1)?.label, layers: d.layers.length, qm: !!d.quickMask, sel: !!d.selection }; });
const selAt = (x, y) => E(async ([x, y]) => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return d.selection ? +d.selection[y * d.w + x].toFixed(2) : null; }, [x, y]);
const drag = async (pts, steps = 4) => { let q = await toScreen(...pts[0]); await page.mouse.move(q.x, q.y); await page.mouse.down(); for (const p of pts.slice(1)) { q = await toScreen(...p); await page.mouse.move(q.x, q.y, { steps }); } await page.mouse.up(); await page.waitForTimeout(120); };
const circle = (cx, cy, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * Math.PI * 2), cy + r * Math.sin((i / n) * Math.PI * 2)]);
const toolName = () => page.locator('.photo-tool-name').innerText();
const fromGroup = async (tip, name) => { await page.locator(`.vtools .tool-group[data-tip^="${tip}"]`).first().click({ button: 'right' }); await page.waitForTimeout(150); await page.locator('.menu .menu-item', { hasText: name }).first().click(); await page.waitForTimeout(150); };
const setFg = (c) => E((c) => { const el = document.querySelector('.photo-colors input[type=color]'); el.value = c; el.dispatchEvent(new Event('input', { bubbles: true })); }, c);
const lum = (p) => 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
const waitStep = async (label) => { for (let i = 0; i < 300; i++) { if ((await docInfo()).last === label) return true; await page.waitForTimeout(100); } return false; };
await page.mouse.click(1300, 860);
const pupil0 = await px(897, 203);

await page.locator('.vtools .tool-group[data-tip^="Heal"]').first().click({ button: 'right' }); await page.waitForTimeout(150);
const healMenu = await page.locator('.menu .menu-item').allInnerTexts();
await page.locator('.menu .menu-item', { hasText: 'Patch' }).first().click(); await page.waitForTimeout(150);
ok(healMenu.length === 4 && /Patch/.test(healMenu[1]) && /Red eye/.test(healMenu[3]) && (await toolName()) === 'Patch' && (await page.locator('.vtools .tool-group.active[data-tip^="Patch"]').count()) === 1,
  'tools share buttons: right-click Heal for Patch, Content-aware move and Red eye; the button then shows the tool picked', healMenu);

await drag(circle(200, 200, 22)); const patchSel = (await docInfo()).sel;
await drag([[200, 200], [260, 205], [330, 200]]);
const patched = await px(200, 200), skinNear = await px(200, 226);
ok(patchSel && lum(patched) > 160 && Math.abs(lum(patched) - lum(skinNear)) < 25 && (await docInfo()).last === 'Patch', `Patch: draw around a blemish and drag it onto clean skin; it is gone (brightness ${Math.round(lum(patched))}, skin ${Math.round(lum(skinNear))})`, [patched, skinNear]);
await page.keyboard.press('Control+d'); await page.waitForTimeout(100);

await fromGroup('Patch', 'Content-aware move');
await drag(circle(300, 620, 56)); const camSteps = (await docInfo()).steps;
await drag([[300, 620], [400, 622], [480, 620]]); const camDone = await waitStep('Content-aware move'); await page.waitForTimeout(150);
const oldSpot = await px(300, 620), newSpot = await px(480, 620);
const camInfo = await docInfo(); const selMoved = [await selAt(480, 620), await selAt(300, 620)];
ok(camDone && oldSpot[1] > oldSpot[2] + 30 && newSpot[2] > newSpot[1] + 30 && camInfo.steps - camSteps === 1 && selMoved.join() === '1,0', 'Content-aware move: the ball moves, grass fills where it was, the selection follows, one undo step', [oldSpot, newSpot, camInfo, selMoved]);
await page.keyboard.press('Control+z'); await page.waitForTimeout(200);
const undone = [await px(300, 620), await px(480, 620)];
ok(undone[0][2] > 150 && undone[1][1] > undone[1][2], 'one undo puts the ball back', undone);
await page.keyboard.press('Control+y'); await page.keyboard.press('Control+d'); await page.waitForTimeout(150);

await fromGroup('Content-aware move', 'Red eye');
let q = await toScreen(900, 200); await page.mouse.click(q.x, q.y); await page.waitForTimeout(150);
const fixedEye = await px(897, 203), catchL = await px(904, 196);
ok(pupil0[0] > 150 && fixedEye[0] < 60 && Math.abs(fixedEye[0] - fixedEye[1]) < 15 && catchL[0] > 240 && (await docInfo()).last === 'Red eye', 'Red eye: one click turns the red pupil dark and keeps the catch light', [pupil0, fixedEye, catchL]);
const stepsNow = (await docInfo()).steps; q = await toScreen(600, 300); await page.mouse.click(q.x, q.y); await page.waitForTimeout(150);
ok((await docInfo()).steps === stepsNow && /No red eye/.test(await page.locator('.toast').last().innerText()), 'Red eye on plain skin changes nothing and says why');

await page.keyboard.press('m'); await drag([[600, 400], [800, 560]]);
await page.keyboard.press('q'); await page.waitForTimeout(100); const qmOn = await docInfo(); const qmTool = await toolName();
await drag([[560, 330], [840, 330]], 8); const added = await selAt(700, 330);
await page.keyboard.press('x'); await drag([[650, 480], [750, 480]], 8); const removed = await selAt(700, 480), kept = await selAt(620, 420);
const film = await E(async () => { const { shell } = await import('/src/core/shell.js'); const v = shell.instance('photo').view; const dpr = v.dpr || 1; const s = v.toScreen(100, 100); return Array.from(v.octx.getImageData(Math.round(s.x * dpr), Math.round(s.y * dpr), 1, 1).data); });
await page.keyboard.press('q'); await page.waitForTimeout(100); const qmOff = await docInfo();
const after = [await selAt(700, 330), await selAt(700, 480)];
await page.keyboard.press('Control+z'); await page.waitForTimeout(100); const undoQm = await selAt(700, 480);
ok(qmOn.qm && qmTool === 'Brush' && added === 1 && removed === 0 && kept === 1 && film[0] > 200 && film[1] < 80 && film[3] > 60, 'Quick mask: Q shows a red film; painting white selects, black unselects', { qmOn, qmTool, added, removed, kept, film });
ok(!qmOff.qm && after.join() === '1,0' && undoQm === 1, 'Q again keeps what was painted as the selection; each stroke is one undo step', { qmOff, after, undoQm });
await page.keyboard.press('x'); await page.keyboard.press('Control+d'); await page.waitForTimeout(100);

await page.keyboard.press('b'); await setFg('#ff00ff'); await drag([[560, 120], [760, 120]], 6); await setFg('#00ffff'); await drag([[560, 120], [760, 120]], 6);
await page.keyboard.press('y'); await page.waitForTimeout(100); const hbTool = await toolName();
await drag([[600, 120], [620, 120]], 3); const fromOpened = await px(610, 120);
await page.locator('.photo-tabs button', { hasText: 'History' }).first().click(); await page.waitForTimeout(200);
const rows = page.locator('.history-list .list-row'); const nRows = await rows.count();
await rows.nth(nRows - 3).locator('.photo-hsrc').click(); await page.waitForTimeout(150);
const srcBtn = await page.locator('.photo-options button', { hasText: 'Brush' }).count();
const hb0 = await docInfo(); await drag([[700, 120], [720, 120]], 3); const fromStep = await px(710, 120); const hb1 = await docInfo();
ok(hbTool === 'History brush' && fromOpened[0] > 200 && fromOpened[1] > 150 && fromOpened[1] < 190, 'History brush: paints back the picture as it was when opened', fromOpened);
ok(srcBtn === 1 && fromStep.slice(0, 3).join() === '255,0,255' && hb1.steps === hb0.steps + 1 && hb1.layers === hb0.layers, 'History brush: the clock in History picks the step to paint from (the magenta stroke under the cyan one)', [fromStep, hb0, hb1]);
await page.locator('.photo-tabs button', { hasText: 'Layers' }).first().click(); await page.waitForTimeout(150);

await E(async () => { const { shell } = await import('/src/core/shell.js'); shell.instance('photo').doc.addLayer({ name: 'Pencil test' }); });
await fromGroup('Brush', 'Pencil'); await setFg('#202020'); await drag([[100.3, 50.2], [180.7, 50.2]], 10);
const pencil = await E(async () => { const { shell } = await import('/src/core/shell.js'); const a = shell.instance('photo').doc.active.canvas.getContext('2d').getImageData(90, 40, 100, 20).data; let partial = 0, solid = 0; const rows2 = new Set(); for (let y = 0; y < 20; y++) for (let x = 0; x < 100; x++) { const v = a[(y * 100 + x) * 4 + 3]; if (v > 0 && v < 255) partial++; if (v === 255) { solid++; rows2.add(y + 40); } } return { partial, solid, rows: [...rows2] }; });
ok(pencil.partial === 0 && pencil.rows.join() === '50' && pencil.solid >= 75, 'Pencil: a 1-pixel line with hard edges (no soft pixels)', pencil);

await page.keyboard.press('b');
const pen = async (y, pressure) => { const a = await toScreen(300, y), b = await toScreen(500, y); await E(([x0, x1, sy, pressure]) => { const v = document.querySelector('.app-view[data-app="photo"] canvas.photo-canvas'); const ev = (type, x) => v.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'pen', pressure, clientX: x, clientY: sy, buttons: type === 'pointerup' ? 0 : 1, button: 0, bubbles: true })); ev('pointerdown', x0); for (let x = x0; x <= x1; x += 6) ev('pointermove', x); ev('pointerup', x1); }, [a.x, b.x, a.y, pressure]); await page.waitForTimeout(80); };
await pen(200, 0.25); await pen(300, 1);
const widths = await E(async () => { const { shell } = await import('/src/core/shell.js'); const c = shell.instance('photo').doc.active.canvas.getContext('2d'); const col = (y0) => { const a = c.getImageData(400, y0 - 40, 1, 80).data; let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 128) n++; return n; }; return [col(200), col(300)]; });
ok(widths[0] >= 6 && widths[0] <= 14 && widths[1] >= 30, `pen pressure: a light stroke is thin (${widths[0]}px), a firm one full size (${widths[1]}px)`, widths);

await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; const l = d.addLayer({ name: 'Locked' }); const x = l.canvas.getContext('2d'); x.fillStyle = '#ffffff'; x.beginPath(); x.arc(1000, 600, 50, 0, 7); x.fill(); l.lockAlpha = true; d.changed(); });
await setFg('#ff0000'); await drag([[900, 600], [1100, 600]], 8); const lockIn = await px(1000, 600), lockOut = await px(920, 600);
await page.keyboard.press('e'); await drag([[960, 640], [1040, 640]], 6); const erIn = await px(1000, 640), erOut = await px(1080, 640);
ok(lockIn.join() === '255,0,0,255' && lockOut[3] === 0 && erIn[3] === 255 && erIn[0] === 0 && erOut[3] === 0, 'locked transparency: paint changes only pixels that are there; the eraser paints the background color', [lockIn, lockOut, erIn, erOut]);

await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; d.activeId = d.layers[0].id; d.changed(); });
await page.keyboard.press('s'); q = await toScreen(900, 200); await page.keyboard.down('Alt'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Alt'); await page.waitForTimeout(100);
await drag([[700, 700], [740, 700]], 4); const cloned = await px(725, 700);
ok(cloned[0] > 200 && cloned[1] > 200 && cloned[2] > 200 && (await docInfo()).last === 'Clone stamp', 'Clone stamp copies from the Alt+clicked spot (the white of the eye onto the grass)', cloned);

/* ---------- 5. The app: filters ---------- */
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 800); g.addColorStop(0, '#1d3b6e'); g.addColorStop(0.5, '#d98a3a'); g.addColorStop(1, '#2c6b3f'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
  for (let i = 0; i < 14; i++) { x.fillStyle = i % 2 ? '#f4f1e8' : '#1a1a1a'; x.fillRect(80 + i * 70, 300, 35, 200); }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Filter test' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(300); await page.mouse.click(1380, 870);
const finfo = () => E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return { steps: d.history.undoStack.map((c) => c.label), preview: !!d.preview, previewMask: !!d.previewMask, qmPreview: !!d.quickMask?.preview }; });
const fpx = (x, y, part = 'canvas') => E(async ([x, y, part]) => { const { shell } = await import('/src/core/shell.js'); const c = shell.instance('photo').doc.active[part]; return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data); }, [x, y, part]);
const menuOpen = async (top) => { await page.locator('.menubar-item', { hasText: top }).first().click(); await page.waitForTimeout(150); };
const menuPath = async (...labels) => { await menuOpen(labels[0]); for (const l of labels.slice(1)) { const it = page.locator('.menu .menu-item', { hasText: l }).last(); await it.hover(); await page.waitForTimeout(120); if (l === labels.at(-1)) await it.click(); } await page.waitForTimeout(250); };
const menuTexts = async (top) => { await menuOpen(top); const t = (await page.locator('.menu .menu-item').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim()); await page.keyboard.press('Escape'); await page.waitForTimeout(100); return t; };
const setRange = (sel, v) => page.locator(sel).first().evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const fmenu = await menuTexts('Filter');
ok(['Blur', 'Sharpen', 'Noise', 'Distort', 'Stylize', 'Pixelate', 'Render', 'Photo fixes', 'Other'].every((g) => fmenu.includes(g)) && fmenu.some((t) => t.startsWith('Repeat')), 'the Filter menu has Repeat, Fade and nine groups', fmenu);
const fBefore = await fpx(600, 400);
await menuPath('Filter', 'Blur', 'Spin blur'); await page.waitForTimeout(400);
const spin = { card: await page.locator('.photo-fcard-title').innerText().catch(() => ''), ...(await finfo()) };
q = await toScreen(300, 200); await page.mouse.click(q.x, q.y); await page.waitForTimeout(300);
const centre = await page.locator('.photo-fcard .slider-val').evaluateAll((els) => els.map((e) => e.textContent));
ok(spin.card === 'Spin blur' && spin.preview && !spin.steps.length && centre[1] === '25' && centre[2] === '25', 'a filter opens in the Filters panel with a live preview; clicking the picture places its center', { spin, centre });
await page.locator('.photo-fcard .btn', { hasText: 'Apply' }).click(); await page.waitForTimeout(1200);
const applied = await finfo(); const fOnce = await fpx(1000, 650);
ok(applied.steps.join() === 'Spin blur' && !applied.preview && (await fpx(600, 400)).join() !== fBefore.join(), 'Apply changes the pixels as one undo step', applied);
await page.keyboard.press('Control+Alt+KeyF'); await page.waitForTimeout(1200);
const rep2 = await finfo();
ok(rep2.steps.join() === 'Spin blur,Spin blur' && (await fpx(1000, 650)).join() !== fOnce.join(), 'Ctrl+Alt+F repeats the last filter with the same settings', rep2.steps);
const pair = await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; const g = () => Array.from(d.active.canvas.getContext('2d').getImageData(1000, 650, 1, 1).data); d.history.undo(); const a = g(); d.history.redo(); return { a, b: g() }; });
const editFade = (await menuTexts('Edit')).filter((t) => t.startsWith('Fade'));
await page.keyboard.press('Control+Shift+KeyF'); await page.waitForTimeout(300);
const fadeTitle = await page.locator('.modal-title').innerText().catch(() => '');
await setRange('.modal input[type=range]', 50); await page.waitForTimeout(300);
await page.locator('.modal .btn', { hasText: 'Fade' }).last().click(); await page.waitForTimeout(500);
const faded = await fpx(1000, 650);
ok(editFade[0]?.startsWith('Fade Spin blur') && fadeTitle === 'Fade Spin blur' && faded.slice(0, 3).every((v, i) => Math.abs(v - (pair.a[i] + pair.b[i]) / 2) <= 1.5) && (await finfo()).steps.at(-1) === 'Fade Spin blur', 'Edit > Fade (Ctrl+Shift+F) at 50% gives halfway between before and after', { editFade, fadeTitle, pair, faded });
await page.locator('.panel-body input.input').first().fill('lens'); await page.waitForTimeout(150);
const found = await page.locator('.photo-flist .list-row').allInnerTexts(); await page.locator('.panel-body input.input').first().fill('');
ok(['Lens blur', 'Lens flare', 'Lens correction'].every((n) => found.includes(n)), 'the filter search finds filters by name and description', found);
await menuPath('Filter', 'Other', 'Invert colors'); await page.waitForTimeout(500);
ok((await finfo()).steps.at(-1) === 'Invert colors', 'filters with nothing to set apply straight from the menu', (await finfo()).steps.slice(-2));
await page.keyboard.press('Control+KeyZ'); await page.waitForTimeout(200);
await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; const sel = new Float32Array(d.w * d.h); for (let y = 300; y < 500; y++) for (let x = 400; x < 800; x++) sel[y * d.w + x] = 1; d.setSelection(sel, 'Rect'); d.addMask(d.active, 'selection'); d.setSelection(null, 'Deselect'); });
await page.waitForTimeout(200); const picB = await fpx(390, 400); const edgeB = (await fpx(392, 400, 'mask'))[3];
await menuPath('Filter', 'Other', 'Maximum'); await page.waitForTimeout(300); const mPrev = (await finfo()).previewMask;
await setRange('.photo-fcard input[type=range]', 12); await page.waitForTimeout(300);
await page.locator('.photo-fcard .btn', { hasText: 'Apply' }).click(); await page.waitForTimeout(800);
const edgeA = (await fpx(392, 400, 'mask'))[3], farA = (await fpx(300, 400, 'mask'))[3], picA = await fpx(390, 400);
await page.keyboard.press('Control+KeyZ'); await page.waitForTimeout(200); const edgeU = (await fpx(392, 400, 'mask'))[3];
ok(edgeB === 0 && mPrev && edgeA === 255 && farA === 0 && picA.join() === picB.join() && edgeU === 0, 'filters work on a layer mask (with a live preview): Maximum grows the mask, the picture stays, undo puts it back', { edgeB, mPrev, edgeA, farA, edgeU });
await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; d.deleteMask(d.active); const sel = new Float32Array(d.w * d.h); for (let y = 200; y < 600; y++) for (let x = 200; x < 600; x++) sel[y * d.w + x] = 1; d.setSelection(sel, 'Rect'); });
await page.keyboard.press('q'); await page.waitForTimeout(200);
await menuPath('Filter', 'Blur', 'Gaussian blur'); await page.waitForTimeout(300); const qPrev = (await finfo()).qmPreview;
await setRange('.photo-fcard input[type=range]', 20); await page.waitForTimeout(300);
await page.locator('.photo-fcard .btn', { hasText: 'Apply' }).click(); await page.waitForTimeout(800);
const qs = await E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; const s = d.selection; return [s[400 * d.w + 400], s[400 * d.w + 200], s[400 * d.w + 150]].map((v) => +v.toFixed(2)); });
await page.keyboard.press('q'); await page.waitForTimeout(200);
ok(qPrev && qs[0] === 1 && qs[1] > 0.3 && qs[1] < 0.7 && qs[2] === 0, 'in Quick mask, a blur softens the selection edge (with a live preview)', { qPrev, qs });

/* ---------- 6. The app: filter layers ---------- */
{
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1200, 800); g.addColorStop(0, '#1d3b6e'); g.addColorStop(0.5, '#d98a3a'); g.addColorStop(1, '#2c6b3f'); x.fillStyle = g; x.fillRect(0, 0, 1200, 800);
  for (let i = 0; i < 14; i++) { x.fillStyle = i % 2 ? '#f4f1e8' : '#1a1a1a'; x.fillRect(80 + i * 70, 300, 35, 200); }
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Filter layers' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(300);
const comp = (x, y) => E(async ([x, y]) => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; d.render(); return Array.from(d.composite.getContext('2d').getImageData(x, y, 1, 1).data); }, [x, y]);
const linfo = () => E(async () => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return { layers: d.layers.map((l) => [l.name, l.adj?.kind || l.type, l.clip ? 'clip' : '', l.mask ? 'mask' : ''].join(':')), steps: d.history.undoStack.map((c) => c.label), active: d.active?.name }; });
const fdoc = (fn, a) => E(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return (0, eval)(src)(d, a); }, [fn.toString(), a]);
const origA = await comp(150, 400);
await menuPath('Filter', 'Blur', 'Gaussian blur'); await page.waitForTimeout(300);
await setRange('.photo-fcard input[type=range]', 20); await page.waitForTimeout(300);
await page.locator('.photo-fcard .btn', { hasText: 'Add as layer' }).click(); await page.waitForTimeout(1200);
const fl1 = await linfo(); const picKept = await fdoc((d) => Array.from(d.layers[0].canvas.getContext('2d').getImageData(150, 400, 1, 1).data)); const blurred = await comp(150, 400);
ok(fl1.layers.join() === 'Background:raster::,Gaussian blur:filter::' && fl1.steps.at(-1) === 'New Gaussian blur layer' && picKept.join() === origA.join() && blurred.join() !== origA.join() && blurred[3] === 255,
  '"Add as layer" keeps the filter as a layer: the picture changes, its pixels stay as they were', { fl1, picKept, blurred, origA });
const kept = await fdoc((d) => { const l = d.layers.find((x) => x.adj?.kind === 'filter'); const a = l._filt; d.render(); d.render(); return !!a && a === l._filt; });
await fdoc((d) => { d.layers.find((x) => x.adj?.kind === 'filter').visible = false; d.changed(); }); const hiddenA = await comp(150, 400);
await fdoc((d) => { d.layers.find((x) => x.adj?.kind === 'filter').visible = true; d.changed(); });
ok(kept && hiddenA.join() === origA.join(), 'a filter layer keeps its result until something below changes; hiding it shows the picture as it was', { kept, hiddenA });
await setRange('.photo-props input[type=range]', 60); await page.locator('.photo-props input[type=range]').first().dispatchEvent('change'); await page.waitForTimeout(800);
const edited = await comp(150, 400); const editStep = (await linfo()).steps.at(-1);
await page.keyboard.press('Control+KeyZ'); await page.waitForTimeout(600); const undone = await comp(150, 400);
ok(edited.join() !== blurred.join() && editStep === 'Edit Gaussian blur' && undone.join() === blurred.join(), 'its settings stay editable in Layers; a change is one undo step', { blurred, edited, editStep, undone });
await fdoc((d) => { const l = d.layers.find((x) => x.adj?.kind === 'filter'); const sel = new Float32Array(d.w * d.h); for (let y = 0; y < d.h; y++) for (let x = 0; x < 600; x++) sel[y * d.w + x] = 1; d.setSelection(sel, 'Rect'); d.addMask(l, 'selection'); d.setSelection(null, 'Deselect'); });
await page.waitForTimeout(300);
const mLeft = await comp(150, 400), mRight = await comp(1000, 650), origB = await fdoc((d) => Array.from(d.layers[0].canvas.getContext('2d').getImageData(1000, 650, 1, 1).data));
ok(mLeft.join() === blurred.join() && mRight.join() === origB.join(), 'its mask limits where it filters', { mLeft, mRight, origB });
const fmenuL = (await menuTexts('Layer')).some((t) => t.startsWith('New filter layer'));
await fdoc((d) => { d.activeId = d.layers[0].id; d.changed(); });
await menuPath('Layer', 'New filter layer', 'Blur', 'Spin blur'); await page.waitForTimeout(1500);
await page.locator('.photo-props .btn', { hasText: 'Place the center' }).click(); await page.waitForTimeout(200);
q = await toScreen(300, 200); await page.mouse.click(q.x, q.y); await page.waitForTimeout(1500);
const cen = await fdoc((d) => ({ p: d.active.adj.params.params, name: d.active.name, last: d.history.undoStack.at(-1)?.label }));
ok(fmenuL && cen.name === 'Spin blur' && cen.p.cx === 25 && cen.p.cy === 25 && cen.last === 'Edit Spin blur', 'Layer > New filter layer; "Place the center" then a click on the picture moves the center (one undo step)', { fmenuL, cen });
await fdoc((d) => {
  for (const l of d.layers) if (l.adj?.kind === 'filter') l.visible = false;
  const top = d.addLayer({ name: 'Card' }); const x = top.canvas.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(700, 100, 300, 200); x.fillStyle = '#000000'; x.fillRect(840, 100, 20, 200);
  d.activeId = top.id; d.changed();
});
await menuPath('Layer', 'New filter layer', 'Blur', 'Box blur'); await page.waitForTimeout(1200);
await fdoc((d) => { d.active.clip = true; d.changed(); }); await page.waitForTimeout(400);
const cIn = await comp(836, 200), cOut = await comp(690, 200), cBg = await comp(150, 400), cOutOrig = await fdoc((d) => Array.from(d.layers[0].canvas.getContext('2d').getImageData(690, 200, 1, 1).data));
ok(cIn[0] > 100 && cIn[0] < 240 && cOut.join() === cOutOrig.join() && cBg.join() === origA.join(), 'clipped to a layer, a filter layer filters only that layer and stays inside it', { cIn, cOut, cOutOrig, cBg });
await page.keyboard.press('Control+KeyE'); await page.waitForTimeout(800);
const merged = await linfo(); const mergedPx = await fdoc((d) => Array.from(d.active.canvas.getContext('2d').getImageData(836, 200, 1, 1).data));
ok(!merged.layers.some((l) => l.startsWith('Box blur')) && merged.active === 'Card' && mergedPx[0] === cIn[0], 'Merge down makes a filter layer permanent on the layer below', { merged, mergedPx, cIn });
const keptAbove = await fdoc(async (d) => { for (const l of d.layers) l.visible = true; d.changed(); d.render(); const fl = d.layers.filter((x) => x.adj?.kind === 'filter'); const keep = fl.map((l) => l._filt); const top = d.layers.at(-1); d.activeId = top.id; const x = top.canvas.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(10, 10, 30, 30); const { touch } = await import('/src/apps/photo/doc.js'); touch(top); d.changed(); d.render(); return fl.map((l, i) => l._filt === keep[i]); });
const round = await fdoc(async (d) => {
  const { PhotoDoc } = await import('/src/apps/photo/doc.js');
  const store = new Map(); const project = { assets: { add: async (b, o) => { store.set(o.id, b); }, blob: async (id) => store.get(id), remove: async (id) => store.delete(id) }, current: { assets: [] } };
  d.render(); const a = Array.from(d.composite.getContext('2d').getImageData(150, 400, 1, 1).data);
  const d2 = await PhotoDoc.load(JSON.parse(JSON.stringify(await d.save(project))), project); d2.render();
  return { a, b: Array.from(d2.composite.getContext('2d').getImageData(150, 400, 1, 1).data), n: d2.layers.filter((l) => l.adj?.kind === 'filter').length };
});
const psdOK = await E(async () => { const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo'); try { const { writePSD } = await import('/src/apps/photo/psd.js'); return typeof writePSD === 'function'; } catch (e) { return e.message; } });
ok(keptAbove.every(Boolean) && round.n === 2 && round.a.join() === round.b.join() && psdOK === true, 'painting above a filter layer does not run it again; filter layers are saved with the project', { keptAbove, round });
}

/* ---------- 7. The app: selection tools ---------- */
{
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 800; c.height = 600; const x = c.getContext('2d');
  x.fillStyle = '#2a4cc8'; x.fillRect(0, 0, 800, 600);
  x.fillStyle = '#d03228'; x.fillRect(50, 50, 200, 200); x.fillRect(550, 350, 200, 200);
  x.fillStyle = '#c68660'; x.fillRect(300, 400, 150, 150);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Selections' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(300);
const sel = (pts) => E(async (pts) => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return pts.map(([x, y]) => (d.selection ? +d.selection[y * d.w + x].toFixed(2) : null)); }, pts);
const sdoc = (fn, a) => E(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc; return (0, eval)(src)(d, a); }, [fn.toString(), a]);
const last = () => sdoc((d) => d.history.undoStack.at(-1)?.label);
await sdoc((d) => { const m = new Float32Array(d.w * d.h); for (let y = 100; y < 200; y++) for (let x = 100; x < 200; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Rect'); });
const smenu = await menuTexts('Select');
await menuPath('Select', 'Modify', 'Expand…'); await page.waitForTimeout(300);
await setRange('.modal input[type=range]', 10); await page.waitForTimeout(400);
const live = await sel([[92, 150]]);
await page.locator('.modal .btn', { hasText: 'OK' }).click(); await page.waitForTimeout(300);
const grown = await sel([[92, 150], [89, 150], [150, 150]]);
ok(['Focus area…', 'Color range…', 'Modify', 'Grow', 'Similar', 'Save selection…', 'Load selection…', 'Reselect'].every((t) => smenu.some((m) => m.startsWith(t))) && live[0] === 1 && grown.join() === '1,0,1' && (await last()) === 'Expand',
  'Select > Modify > Expand… shows the change live and grows the selection by the pixels set', { smenu, live, grown });
await page.keyboard.press('Control+KeyD'); await page.waitForTimeout(150); const gone = await sel([[150, 150]]);
await page.keyboard.press('Control+Shift+KeyD'); await page.waitForTimeout(150); const back = await sel([[92, 150], [150, 150]]);
ok(gone[0] === null && back.join() === '1,1' && (await last()) === 'Reselect', 'Reselect (Ctrl+Shift+D) brings back the last selection', { gone, back });
await sdoc((d) => { const m = new Float32Array(d.w * d.h); m[100 * d.w + 100] = 1; d.setSelection(m, 'Dot'); });
await menuPath('Select', 'Grow'); await page.waitForTimeout(300); const g1 = await sel([[60, 60], [240, 240], [600, 400], [20, 20]]);
await menuPath('Select', 'Similar'); await page.waitForTimeout(300); const g2 = await sel([[600, 400], [20, 20]]);
ok(g1.join() === '1,1,0,0' && g2.join() === '1,0', 'Grow fills the touching red square; Similar adds the other red square', { g1, g2 });
await sdoc((d) => d.setSelection(null, 'Deselect'));
await menuPath('Select', 'Color range…'); await page.waitForTimeout(400);
await page.locator('.modal select').first().selectOption('skin'); await page.waitForTimeout(300);
await page.locator('.modal .btn', { hasText: 'OK' }).click(); await page.waitForTimeout(500);
const skinSel = await sel([[375, 475], [150, 150], [20, 20]]);
await menuPath('Select', 'Color range…'); await page.waitForTimeout(400);
const box = await page.locator('.modal canvas.photo-selprev').boundingBox();
await page.mouse.click(box.x + box.width * (30 / 800), box.y + box.height * (30 / 600)); await page.waitForTimeout(300);
await page.locator('.modal .btn', { hasText: 'OK' }).click(); await page.waitForTimeout(500);
const blueSel = await sel([[20, 20], [150, 150], [375, 475]]);
ok(skinSel.join() === '1,0,0' && blueSel.join() === '1,0,0' && (await last()) === 'Color range', 'Color range: Skin tones selects the skin-colored patch; clicking the preview picks a color', { skinSel, blueSel });
await sdoc((d) => { d.setSelection(null, 'Deselect'); const m = new Float32Array(d.w * d.h); for (let y = 50; y < 250; y++) for (let x = 50; x < 250; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Rect'); });
await menuPath('Select', 'Save selection…'); await page.waitForTimeout(300);
await page.locator('.modal input.input').first().fill('Red square'); await page.locator('.modal .btn', { hasText: 'Save' }).click(); await page.waitForTimeout(300);
await sdoc((d) => d.setSelection(null, 'Deselect'));
await menuPath('Select', 'Load selection…'); await page.waitForTimeout(300);
await page.locator('.modal .btn', { hasText: 'Load' }).click(); await page.waitForTimeout(300);
const loaded = await sel([[150, 150], [20, 20]]);
const chs = await sdoc((d) => d.channels.map((c) => [c.name, c.canvas.width, c.canvas.height].join(':')));
await sdoc((d) => { d.setSelection(null, 'Deselect'); });
const cropped = await E(async () => { const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo'); const d = inst.doc; const T = inst.tools ? null : null; return null; });
const round = await sdoc(async (d) => {
  const { PhotoDoc } = await import('/src/apps/photo/doc.js');
  const store = new Map(); const project = { assets: { add: async (b, o) => { store.set(o.id, b); }, blob: async (id) => store.get(id), remove: async (id) => store.delete(id) }, current: { assets: [] } };
  const d2 = await PhotoDoc.load(JSON.parse(JSON.stringify(await d.save(project))), project);
  const c = d2.channels[0]; const a = c && c.canvas.getContext('2d').getImageData(150, 150, 1, 1).data[3];
  return { n: d2.channels.length, name: c?.name, a };
});
ok(loaded.join() === '1,0' && chs.join() === 'Red square:800:600' && round.n === 1 && round.name === 'Red square' && round.a === 255, 'Save selection and Load selection; saved selections are kept with the project', { loaded, chs, round });
}

/* ---------- 8. The app: copy and paste, stroke, content-aware resize, trim, auto tone, matting, channels ---------- */
{
const sdoc = (fn, a) => E(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo'); return (0, eval)(src)(inst.doc, a, inst); }, [fn.toString(), a]);
const last = () => sdoc((d) => d.history.undoStack.at(-1)?.label);
const rectSel = (x0, y0, x1, y1) => sdoc((d, r) => { const m = new Float32Array(d.w * d.h); for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Rect'); }, [x0, y0, x1, y1]);
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 600); g.addColorStop(0, '#5b8fd8'); g.addColorStop(1, '#b8d4f2'); x.fillStyle = g; x.fillRect(0, 0, 900, 600);
  x.fillStyle = '#4a7a3a'; x.fillRect(0, 470, 900, 130); x.fillStyle = '#c0392b'; x.beginPath(); x.arc(250, 330, 110, 0, Math.PI * 2); x.fill(); x.fillStyle = '#f1c40f'; x.fillRect(560, 250, 140, 220);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Utilities' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(300);
await rectSel(140, 220, 360, 440);
await page.keyboard.press('Control+KeyC'); await page.waitForTimeout(200);
await page.keyboard.press('Control+Shift+KeyV'); await page.waitForTimeout(300);
const pip = await sdoc((d) => { const x = d.active.canvas.getContext('2d'); return { name: d.active.name, at: Array.from(x.getImageData(250, 330, 1, 1).data), out: x.getImageData(100, 100, 1, 1).data[3], n: d.layers.length }; });
await rectSel(560, 260, 700, 460);
await page.keyboard.press('Control+Alt+Shift+KeyV'); await page.waitForTimeout(300);
const into = await sdoc((d) => ({ name: d.active.name, mi: d.active.mask?.getContext('2d').getImageData(630, 360, 1, 1).data[3], mo: d.active.mask?.getContext('2d').getImageData(450, 360, 1, 1).data[3] }));
ok(pip.name === 'Pasted' && pip.at.join() === '192,57,43,255' && pip.out === 0 && into.name === 'Pasted into selection' && into.mi === 255 && into.mo === 0,
  'Copy, Paste in place (same spot, new layer) and Paste into selection (the selection becomes its mask)', { pip, into });
await sdoc((d) => { d.activeId = d.layers[0].id; }); await rectSel(0, 0, 100, 100);
await page.keyboard.press('Control+KeyX'); await page.waitForTimeout(200);
const cut = await sdoc((d) => ({ a: d.layers[0].canvas.getContext('2d').getImageData(50, 50, 1, 1).data[3] }));
const cutLabel = await last(); await sdoc((d) => d.history.undo());
await rectSel(200, 300, 300, 360); await page.keyboard.press('Control+Shift+KeyC'); await page.waitForTimeout(200);
await sdoc((d) => d.setSelection(null, 'Deselect')); await menuOpen('Edit'); await page.locator('.menu .menu-item').filter({ hasText: /^\s*Paste\s*Ctrl\+V\s*$/ }).first().click(); await page.waitForTimeout(300);
const merged = await sdoc((d) => ({ name: d.active.name, n: d.layers.length }));
ok(cut.a === 0 && cutLabel === 'Cut' && merged.name === 'Pasted', 'Cut takes the pixels out; Copy merged and Edit > Paste', { cut, cutLabel, merged });
await sdoc((d) => { while (d.layers.length > 1) d.removeLayers([d.layers[d.layers.length - 1].id]); d.activeId = d.layers[0].id; });
await rectSel(400, 100, 520, 200);
await menuPath('Edit', 'Stroke…'); await page.waitForTimeout(300);
await setRange('.modal input[type=range]', 10);
await page.locator('.modal .segmented button', { hasText: 'Inside' }).click(); await page.waitForTimeout(150);
await page.locator('.modal .btn', { hasText: 'Stroke' }).last().click(); await page.waitForTimeout(400);
const st = await sdoc((d) => { const x = d.active.canvas.getContext('2d'); const a = (X, Y) => x.getImageData(X, Y, 1, 1).data[3]; return { name: d.active.name, edge: a(401, 150), in9: a(409, 150), in11: a(411, 150), mid: a(460, 150), out: a(398, 150) }; });
ok(st.name === 'Stroke' && st.edge === 255 && st.in9 === 255 && st.in11 === 0 && st.mid === 0 && st.out === 0, 'Edit > Stroke draws a line of the chosen width along the selection (inside)', st);
await sdoc((d) => { d.removeLayers([d.active.id]); d.setSelection(null, 'Deselect'); d.activeId = d.layers[0].id; });
await menuPath('Image', 'Content-aware resize…'); await page.waitForTimeout(400);
await page.locator('.modal .btn', { hasText: 'Square' }).click(); await page.waitForTimeout(600);
await page.locator('.modal .btn', { hasText: 'Resize' }).last().click(); await page.waitForTimeout(3500);
const ca = await sdoc((d) => { const row = d.layers[0].canvas.getContext('2d').getImageData(0, 330, d.w, 1).data; let red = 0, yel = 0; for (let X = 0; X < d.w; X++) { const o = X * 4; if (row[o] > 150 && row[o + 1] < 90 && row[o + 2] < 90) red++; if (row[o] > 200 && row[o + 1] > 150 && row[o + 2] < 80) yel++; } return { w: d.w, h: d.h, red, yel, label: d.history.undoStack.at(-1)?.label }; });
await sdoc((d) => d.history.undo()); const caUndo = await sdoc((d) => [d.w, d.h]);
ok(ca.w === 600 && ca.h === 600 && ca.red >= 214 && ca.yel >= 136 && ca.label === 'Content-aware resize' && caUndo.join() === '900,600',
  `Content-aware resize to a square keeps the circle and the sign their full width (${ca.red} and ${ca.yel}px of 220 and 140)`, { ca, caUndo });
await menuPath('Image', 'Duplicate image'); await page.waitForTimeout(400);
const dup = await sdoc((d) => ({ name: d.name, n: d.layers.length, w: d.w }));
await sdoc((d) => { const x = d.layers[0].canvas.getContext('2d'); x.clearRect(0, 0, d.w, 40); x.clearRect(0, 0, 30, d.h); d.render(); });
await menuPath('Image', 'Trim…'); await page.waitForTimeout(300); await page.locator('.modal .btn', { hasText: 'Trim' }).last().click(); await page.waitForTimeout(400);
const trim = await sdoc((d) => [d.w, d.h]);
await rectSel(100, 100, 400, 300); await menuPath('Image', 'Crop to selection'); await page.waitForTimeout(300);
const cropSel = await sdoc((d) => [d.w, d.h, d.history.undoStack.at(-1)?.label]);
ok(dup.name === 'Utilities copy' && dup.n === 1 && dup.w === 900 && trim.join() === '870,560' && cropSel.join() === '300,200,Crop to selection', 'Duplicate image, Trim (see-through edges) and Crop to selection', { dup, trim, cropSel });
await sdoc((d) => { const l = d.layers[0]; const x = l.canvas.getContext('2d'); const id = x.getImageData(0, 0, d.w, d.h); for (let i = 0; i < id.data.length; i += 4) { const v = 90 + ((i / 4) % d.w) / d.w * 70; id.data[i] = v; id.data[i + 1] = v * 0.95; id.data[i + 2] = v * 0.9; id.data[i + 3] = 255; } x.putImageData(id, 0, 0); d.setSelection(null, 'Deselect'); d.render(); });
await menuPath('Image', 'Auto contrast'); await page.waitForTimeout(300);
const ac = await sdoc((d) => { const id = d.layers[0].canvas.getContext('2d').getImageData(0, 0, d.w, d.h).data; let mn = 255, mx = 0; for (let i = 0; i < id.length; i += 4) for (let c = 0; c < 3; c++) { if (id[i + c] < mn) mn = id[i + c]; if (id[i + c] > mx) mx = id[i + c]; } return { mn, mx, label: d.history.undoStack.at(-1)?.label }; });
ok(ac.mn <= 4 && ac.mx >= 250 && ac.label === 'Auto contrast', 'Auto contrast stretches a flat picture to the full range', ac);
await sdoc((d) => { const l = d.addLayer({ name: 'Cutout' }); const x = l.canvas.getContext('2d'); const id = x.createImageData(d.w, d.h); for (let i = 0; i < d.w * d.h; i++) { const X = i % d.w; const a = X < 100 ? 255 : X < 140 ? 128 : 0; id.data.set([200 * (a / 255), 40 * (a / 255), 40 * (a / 255), a], i * 4); } x.putImageData(id, 0, 0); d.render(); });
await menuPath('Layer', 'Matting', 'Remove black matte'); await page.waitForTimeout(300);
const matte = await sdoc((d) => ({ px: Array.from(d.active.canvas.getContext('2d').getImageData(120, 50, 1, 1).data), label: d.history.undoStack.at(-1)?.label }));
ok(Math.abs(matte.px[0] - 200) <= 3 && Math.abs(matte.px[1] - 40) <= 3 && matte.label === 'Remove black matte', 'Layer > Matting > Remove black matte takes out a dark halo', matte);
await menuPath('View', 'Navigator'); await menuPath('View', 'Info'); await page.waitForTimeout(200);
const stb = await page.locator('.photo-stage').boundingBox(); await page.mouse.move(stb.x + stb.width / 2, stb.y + stb.height / 2); await page.waitForTimeout(250);
const info = await page.locator('.photo-info-grid').innerText(); const navShown = await page.locator('.photo-nav').isVisible();
await page.locator('.tabs button, .tab', { hasText: 'Channels' }).first().click(); await page.waitForTimeout(250);
await page.locator('.photo-chanlist .list-row', { hasText: 'Green' }).click(); await page.waitForTimeout(250);
const chip = await page.locator('.photo-chanchip').innerText(); const chanView = await E(async () => (await import('/src/core/shell.js')).shell.instance('photo').view.channel);
await page.locator('.photo-chanchip').click(); await page.waitForTimeout(150);
await page.locator('.photo-chanlist .list-row', { hasText: 'RGB' }).locator('button').click(); await page.waitForTimeout(250);
const lum = await last();
await menuPath('View', 'Navigator'); await menuPath('View', 'Info');
ok(/R G B/.test(info) && /\d+ \d+ \d+/.test(info) && navShown && chanView === 'g' && /green/.test(chip) && lum === 'Select from brightness', 'Navigator, Info (colors under the pointer), Channels (one color on its own) and selecting by brightness', { info, navShown, chip, chanView, lum });
}

/* ---------- 9. The app: AI tools for filters, selections, stroke, content-aware resize, auto tone, crop ---------- */
{
const sdoc = (fn, a) => E(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo'); return (0, eval)(src)(inst.doc, a, inst); }, [fn.toString(), a]);
const ai = (name, a) => E(async ([n, a]) => { const { shell } = await import('/src/core/shell.js'); const t = shell.instance('photo').aiTools().find((x) => x.name === n); return t ? JSON.parse(JSON.stringify(await t.run(a || {}))) : { error: 'no tool ' + n }; }, [name, a]);
const last = () => sdoc((d) => d.history.undoStack.at(-1)?.label);
await E(async () => {
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 800; c.height = 500; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 500); g.addColorStop(0, '#4f86d9'); g.addColorStop(1, '#a9cdf2'); x.fillStyle = g; x.fillRect(0, 0, 800, 500);
  x.fillStyle = '#3f7a35'; x.fillRect(0, 380, 800, 120); x.fillStyle = '#c0392b'; x.fillRect(120, 200, 160, 160); x.fillStyle = '#e0b090'; x.beginPath(); x.arc(560, 260, 70, 0, 7); x.fill();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'AI tools' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(200);
const bad = await ai('apply_filter', { filter: 'blur', settings: { strength: 3 } });
const f1 = await ai('apply_filter', { filter: 'blur', settings: { radius: 500 } }); const f1l = await last();
const fl = await ai('add_filter_layer', { filter: 'pixelate', settings: { size: 12 } });
const flInfo = await sdoc((d) => ({ type: d.active.type, kind: d.active.adj?.kind, id: d.active.adj?.params?.id, size: d.active.adj?.params?.params?.size }));
ok(/no setting "strength"/.test(bad.error || '') && /radius/.test(bad.fix || '') && f1.ok && f1.settings.radius === 100 && f1l === 'Gaussian blur' && fl.ok && flInfo.kind === 'filter' && flInfo.id === 'pixelate' && flInfo.size === 12,
  'AI: apply_filter (settings checked and kept in range) and add_filter_layer', { bad, f1, f1l, fl, flInfo });
await sdoc((d) => { d.history.undo(); d.history.undo(); d.activeId = d.layers[0].id; });
const sk = await ai('select_area', { what: 'skin' }); const skinAt = await sdoc((d) => [+(d.selection?.[260 * d.w + 560] ?? 0).toFixed(2), +(d.selection?.[280 * d.w + 200] ?? 0).toFixed(2)]);
const sky = await ai('select_area', { what: 'blues', combine: 'add' }); const skyAt = await sdoc((d) => [+d.selection[50 * d.w + 400].toFixed(2), +d.selection[260 * d.w + 560].toFixed(2)]);
const exp = await ai('change_selection', { how: 'expand', pixels: 6 }); const expL = await last();
const inv = await ai('change_selection', { how: 'invert' }); const invAt = await sdoc((d) => +d.selection[280 * d.w + 200].toFixed(2));
const none = await ai('select_area', { what: 'none' }); const noSel = await sdoc((d) => d.selection);
ok(sk.ok && skinAt[0] > 0.9 && skinAt[1] < 0.1 && sky.ok && skyAt[0] > 0.9 && skyAt[1] > 0.9 && exp.ok && expL === 'Expand' && inv.ok && invAt > 0.9 && none.ok && noSel === null,
  'AI: select_area (skin, blues added) and change_selection (expand, invert)', { sk, skinAt, sky, skyAt, exp, expL, invAt, none });
await sdoc((d) => { const m = new Float32Array(d.w * d.h); for (let y = 200; y < 360; y++) for (let x = 120; x < 280; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Rect'); });
const st = await ai('stroke_selection', { width: 6, color: '#ffffff', where: 'outside' });
const stInfo = await sdoc((d) => { const x = d.active.canvas.getContext('2d'); return { name: d.active.name, a: x.getImageData(117, 280, 1, 1).data[3], inA: x.getImageData(125, 280, 1, 1).data[3] }; });
const crop = await ai('crop_image', { how: 'selection' }); const cropSize = await sdoc((d) => [d.w, d.h]);
await sdoc((d) => d.history.undo());
ok(st.ok && stInfo.name === 'Stroke' && stInfo.a === 255 && stInfo.inA === 0 && crop.ok && cropSize.join() === '160,160', 'AI: stroke_selection and crop_image (to the selection)', { st, stInfo, crop, cropSize });
await sdoc((d) => { d.removeLayers([d.layers[d.layers.length - 1].id]); d.activeId = d.layers[0].id; d.setSelection(null, 'Deselect'); });
const at = await ai('auto_tone', { kind: 'contrast' }); const atL = await last();
const ca = await ai('content_aware_resize', { width: 560 }); const caInfo = await sdoc((d) => ({ w: d.w, h: d.h, label: d.history.undoStack.at(-1)?.label }));
ok(at.ok && atL === 'Auto contrast' && ca.ok && caInfo.w === 560 && caInfo.h === 500 && caInfo.label === 'Content-aware resize', 'AI: auto_tone and content_aware_resize', { at, atL, ca, caInfo });
}

/* ---------- 10. The app: the generate bar by the selection ---------- */
{
const sdoc = (fn, a) => E(async ([src, a]) => { const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo'); return (0, eval)(src)(inst.doc, a, inst); }, [fn.toString(), a]);
// Pure parts: the bounds of a selection and where the bar goes (under, above, or at the bottom when neither fits).
const pure = await E(async () => {
  const { selectionBounds, barPosition } = await import('/src/apps/photo/genbar.js');
  const m = new Float32Array(100 * 80); for (let y = 20; y < 40; y++) for (let x = 10; x < 70; x++) m[y * 100 + x] = 1;
  return { b: selectionBounds(m, 100, 80), none: selectionBounds(new Float32Array(16), 4, 4),
    under: barPosition({ x: 100, y: 100 }, { x: 300, y: 200 }, 200, 40, 800, 600), above: barPosition({ x: 100, y: 400 }, { x: 300, y: 580 }, 200, 40, 800, 600),
    neither: barPosition({ x: 0, y: 5 }, { x: 800, y: 595 }, 200, 40, 800, 600), edge: barPosition({ x: 700, y: 100 }, { x: 790, y: 200 }, 200, 40, 800, 600) };
});
ok(JSON.stringify(pure.b) === '{"x":10,"y":20,"w":60,"h":20}' && pure.none === null && pure.under.x === 100 && pure.under.y === 212 && pure.above.y === 348 && pure.neither.y === 544 && pure.edge.x === 592,
  'generate bar: selection bounds and placing (under, above, at the bottom, kept inside)', pure);
// A stand-in image AI: progress with a preview, then the area with a colored ellipse in the middle (or, for Remove,
// the picture it was given, which is the area filled from what is around it).
await E(async () => {
  const { ai } = await import('/src/ai/ai.js'); const hasAny = ai.hasAny.bind(ai);
  ai.canMakeImages = () => true; ai.hasAny = (k) => (k === 'image' ? true : hasAny(k));
  window.__calls = []; window.__color = '#dd2222'; window.__slow = 120;
  ai.image = async (o) => {
    window.__calls.push({ prompt: o.prompt, strength: o.strength, negative: o.negative, mask: !!o.mask, size: o.size });
    const bmp = await createImageBitmap(o.image); const [w, h] = o.size.split('x').map(Number);
    const c = new OffscreenCanvas(w, h); const x = c.getContext('2d'); x.drawImage(bmp, 0, 0, w, h);
    for (let i = 1; i <= 3; i++) { if (o.signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); o.onProgress?.({ fraction: i / 4, label: `Drawing, step ${i} of 3` }); await new Promise((r) => setTimeout(r, window.__slow)); }
    if (!/background/.test(o.prompt)) { x.fillStyle = window.__color; x.beginPath(); x.ellipse(w / 2, h / 2, w * 0.2, h * 0.2, 0, 0, 7); x.fill(); }
    return [await c.convertToBlob({ type: 'image/png' })];
  };
  const { shell } = await import('/src/core/shell.js'); const inst = shell.instance('photo');
  const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 600); g.addColorStop(0, '#3a6fc4'); g.addColorStop(1, '#9cc4ee'); x.fillStyle = g; x.fillRect(0, 0, 900, 600);
  x.fillStyle = '#4b7d3a'; x.fillRect(0, 470, 900, 130); x.fillStyle = '#c0392b'; x.fillRect(620, 300, 80, 80);
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  await inst.receive({ kind: 'image', blob, name: 'Generate bar' }); await new Promise((r) => setTimeout(r, 300)); inst.view.fit();
});
await page.waitForTimeout(200);
const bar = () => E(async () => {
  const b = document.querySelector('.photo-genbar'); const r = b.getBoundingClientRect(); const vis = (sel) => { const e = b.querySelector(sel); return !!e && !e.hidden && e.offsetParent !== null; };
  const { shell } = await import('/src/core/shell.js'); const d = shell.instance('photo').doc;
  return { shown: !b.hidden, top: Math.round(r.top), docked: b.classList.contains('docked'), progress: vis('.genbar-progress'), input: vis('.genbar-input'),
    count: vis('.genbar-tries') ? b.querySelector('.genbar-count').textContent : null, btns: [...b.querySelectorAll('.btn')].filter((x) => !x.hidden).map((x) => x.textContent.trim()).filter(Boolean),
    layers: d.layers.map((l) => l.name + (l.mask ? ' [mask]' : '')), focused: document.activeElement?.classList.contains('genbar-input') };
});
const pix = (x, y) => sdoc((d, [x, y]) => { d.render(); return [...d.composite.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3); }, [x, y]);
const selBottom = () => E(async () => { const { shell } = await import('/src/core/shell.js'); const v = shell.instance('photo').view; const r = v.canvas.getBoundingClientRect(); return Math.round(r.top + v.panY + 260 * v.zoom); });
const doneShown = () => page.waitForFunction(() => [...document.querySelectorAll('.photo-genbar .btn')].some((b) => !b.hidden && b.textContent.trim() === 'Done'), null, { timeout: 20000 });
let b0 = await bar();
await sdoc((d) => { const m = new Float32Array(d.w * d.h); for (let y = 60; y < 260; y++) for (let x = 100; x < 360; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Select'); });
await page.waitForTimeout(150);
let b1 = await bar(); const sb = await selBottom();
ok(!b0.shown && b1.shown && b1.top > sb && b1.top < sb + 30 && b1.btns.includes('Remove'), 'generate bar: appears under a new selection; with no words its button says Remove', { b0, b1, sb });
// A long tooltip (the Remove button's) wraps inside its box and stays on screen.
await page.hover('.photo-genbar .btn-primary'); await page.waitForTimeout(650);
const tip = await E(() => { const t = document.querySelector('.tooltip.show'); if (!t) return null; const r = t.getBoundingClientRect();
  return { text: t.textContent, sw: t.scrollWidth, cw: t.clientWidth, sh: t.scrollHeight, ch: t.clientHeight, left: Math.round(r.left), right: Math.round(r.right), lines: Math.round(r.height / 15), vw: innerWidth }; });
await page.mouse.move(5, 5); await page.waitForTimeout(50);
ok(tip && tip.text.length > 60 && tip.sw <= tip.cw + 1 && tip.sh <= tip.ch + 1 && tip.left >= 0 && tip.right <= tip.vw, 'tooltips: a long tip wraps inside its box and stays on screen', tip);
// Dragging on the picture hides it; letting go brings it back.
const cv = await E(async () => { const { shell } = await import('/src/core/shell.js'); const r = shell.instance('photo').view.canvas.getBoundingClientRect(); return { x: r.left + 40, y: r.top + 40 }; });
await E(async () => { const { shell } = await import('/src/core/shell.js'); shell.instance('photo').view.canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9, button: 2, buttons: 2 })); });
const bDrag = await bar(); await E(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 }))); await page.waitForTimeout(100); const bUp = await bar();
ok(!bDrag.shown && bUp.shown, 'generate bar: out of the way while dragging on the picture', { bDrag, bUp, cv });
// Words, Enter: progress and Stop, then a new layer with a mask; only the selected area changes.
const outside0 = await pix(500, 100);
await page.click('.photo-genbar .genbar-input'); await page.keyboard.type('a red hot air balloon'); const bWords = await bar();
await E(() => { window.__slow = 300; }); await page.keyboard.press('Enter'); await page.waitForTimeout(250); const bRun = await bar();
await doneShown(); await page.waitForTimeout(150);
const bRes = await bar(); let calls = await E(() => window.__calls);
const inside = await pix(230, 160), outside1 = await pix(500, 100);
ok(bWords.btns.includes('Generate') && bRun.progress && bRun.btns.includes('Stop') && bRes.layers.at(-1) === 'Generated: a red hot air balloon [mask]' && bRes.btns.join() === 'Try again,Done'
  && calls[0].prompt === 'a red hot air balloon' && calls[0].mask && calls[0].strength === 0.9 && inside[0] > 180 && inside[2] < 80 && outside1.join() === outside0.join(),
  'generate bar: words and Enter make a masked layer in the selected area (progress and Stop meanwhile)', { bWords, bRun, bRes, call: calls[0], inside, outside0, outside1 });
// Try again keeps both tries in the same layer; flip back to the first.
await E(() => { window.__color = '#22aa66'; }); await page.click('.photo-genbar .btn-primary');
await page.waitForFunction(() => document.querySelector('.photo-genbar .genbar-count')?.textContent === '2 / 2', null, { timeout: 20000 });
const second = await pix(230, 160); await page.click('.photo-genbar .genbar-tries button:first-child'); await page.waitForTimeout(250);
const first = await pix(230, 160); const bTries = await bar();
ok(second[1] > 140 && second[0] < 100 && first[0] > 180 && bTries.count === '1 / 2' && bTries.layers.length === 2, 'generate bar: Try again adds a try to the same layer; arrows flip between them', { second, first, bTries });
// Done closes it; Undo takes the layer away.
await page.click('.photo-genbar button:has-text("Done")'); await page.waitForTimeout(150); const bDone = await bar();
await sdoc((d) => d.history.undo()); await page.waitForTimeout(150); const bUndo = await bar();
ok(!bDone.shown && bUndo.layers.length === 1, 'generate bar: Done closes it; Undo takes the generated layer away', { bDone, bUndo });
// Remove (no words): the red square goes; the area is filled from around it and the model is asked for background.
await sdoc((d) => { const m = new Float32Array(d.w * d.h); for (let y = 290; y < 390; y++) for (let x = 610; x < 710; x++) m[y * d.w + x] = 1; d.setSelection(m, 'Select'); });
await page.waitForTimeout(150); const redBefore = await pix(660, 340);
await page.click('.photo-genbar .btn-primary'); await doneShown(); await page.waitForTimeout(150);
calls = await E(() => window.__calls); const rm = calls.at(-1); const redAfter = await pix(660, 340); const bRm = await bar();
ok(redBefore[0] > 150 && redAfter[0] < 120 && redAfter[2] > redAfter[0] && /background/.test(rm.prompt) && rm.strength === 0.75 && /person/.test(rm.negative) && bRm.layers.at(-1) === 'Removed [mask]',
  'generate bar: Remove fills the area from what is around it (the red square is gone) and asks for background', { redBefore, redAfter, rm, bRm });
// Generative fill opens the bar with the cursor in it; Esc closes; Stop ends a picture with no layer.
await page.click('.photo-genbar button:has-text("Done")'); await page.waitForTimeout(100);
await page.locator('.vtools button[aria-label^="Rectangle select"]').first().click(); await page.waitForTimeout(100);
await page.locator('.photo-options button', { hasText: 'Generative fill' }).first().click(); await page.waitForTimeout(150); const bOpen = await bar();
await page.keyboard.press('Escape'); await page.waitForTimeout(100); const bEsc = await bar();
await page.locator('.photo-options button', { hasText: 'Generative fill' }).first().click(); await page.waitForTimeout(100);
await E(() => { window.__slow = 1500; }); await page.keyboard.type('a boat'); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
await page.click('.photo-genbar button:has-text("Stop")'); await page.waitForTimeout(1800); const bStop = await bar();
ok(bOpen.shown && bOpen.focused && !bEsc.shown && bStop.input && !bStop.progress && bStop.layers.length === 2, 'generate bar: Generative fill opens it ready to type, Esc closes it, Stop adds nothing', { bOpen, bEsc, bStop });
// A narrow window: docked at the bottom.
await page.setViewportSize({ width: 520, height: 820 }); await page.waitForTimeout(300); const bNarrow = await bar();
await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(300);
ok(bNarrow.docked, 'generate bar: docks at the bottom on a narrow screen', bNarrow);
}

/* ---------- 11. A frame from Effects or Video comes back to the app that sent it ---------- */
{
  const active = () => E(() => document.querySelector('.app-view.active')?.dataset.app);
  const banner = () => E(() => document.querySelector('.app-view[data-app="photo"] .handoff-banner')?.textContent || '');
  await E(() => (location.hash = 'effects'));
  await page.waitForSelector('.app-view[data-app="effects"].active > :not(.loading-block)', { timeout: 30000 }); await page.waitForTimeout(400);
  await E(async () => {
    const { project } = await import('/src/core/project.js'); const { shell } = await import('/src/core/shell.js');
    const cv = new OffscreenCanvas(320, 180); const g = cv.getContext('2d'); g.fillStyle = '#c83232'; g.fillRect(0, 0, 320, 180);
    const a = await project.assets.add(new File([await cv.convertToBlob({ type: 'image/png' })], 'red-shot.png', { type: 'image/png' }));
    const E1 = shell.instance('effects').editor; E1.edit('Reset', (sq) => { sq.clips = []; }); await E1.addAsset(a?.id || a, { start: 0 }); await new Promise((r) => setTimeout(r, 300));
    E1.engine.seek(1);
    shell.instance('effects').sendTargets().find((t) => t.app === 'photo').run();
  });
  await page.waitForFunction(() => !!document.querySelector('.app-view[data-app="photo"].active .handoff-banner'), null, { timeout: 20000 });
  const fxBanner = await banner();
  await page.locator('.handoff-banner button', { hasText: 'Overlay on this frame' }).click();
  await page.waitForFunction(() => document.querySelector('.app-view.active')?.dataset.app !== 'photo', null, { timeout: 20000 }); await page.waitForTimeout(300);
  const fxBack = await active();
  const fxClips = await E(async () => { const { shell } = await import('/src/core/shell.js'); return shell.instance('effects').editor.seq.clips.map((c) => c.name); });
  ok(/Enterprise Effects/.test(fxBanner) && fxBack === 'effects' && fxClips.filter((n) => n === 'Edited frame').length === 1,
    'a frame sent from Effects to Photo comes back to Effects as an overlay (the banner names Effects)', { fxBanner, fxBack, fxClips });
  // From Video: back to Video, as a 2-second freeze frame.
  await E(() => (location.hash = 'video'));
  await page.waitForSelector('.app-view[data-app="video"].active > :not(.loading-block)', { timeout: 30000 }); await page.waitForTimeout(400);
  await E(async () => { const { shell } = await import('/src/core/shell.js'); const v = shell.instance('video'); v.editor.engine.seek(0.5); v.sendTargets().find((t) => t.app === 'photo').run(); });
  await page.waitForFunction(() => /Enterprise Video/.test(document.querySelector('.app-view[data-app="photo"].active .handoff-banner')?.textContent || ''), null, { timeout: 20000 });
  const vBanner = await banner();
  await page.locator('.handoff-banner button', { hasText: 'Apply as freeze frame' }).click();
  await page.waitForFunction(() => document.querySelector('.app-view.active')?.dataset.app !== 'photo', null, { timeout: 20000 }); await page.waitForTimeout(300);
  const vBack = await active();
  const vClips = await E(async () => { const { shell } = await import('/src/core/shell.js'); return shell.instance('video').editor.seq.clips.filter((c) => c.name === 'Edited frame').map((c) => +c.dur.toFixed(2)); });
  ok(/Enterprise Video/.test(vBanner) && vBack === 'video' && vClips.length === 2 && vClips.includes(2),
    'a frame sent from Video comes back to Video as a 2-second freeze frame', { vBanner, vBack, vClips });
}

ok(!errors.length, 'no errors in the page', errors.slice(0, 6));
await browser.close(); await srv.close?.();
console.log(`\n${passed} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
