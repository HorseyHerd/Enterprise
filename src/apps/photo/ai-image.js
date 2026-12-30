// Photo's picture-making tools: Generate image, Generative fill, Restyle, Edit with words and Generative expand.
// They run on this computer with Enterprise Image AI (or with an image AI key) and always add a new layer,
// so the original picture is never changed. A result made for a selection keeps the whole generated area in the
// layer and shows it through a soft-edged mask of the selection: paint the mask to show more or less of it. Its colors
// and light are first blended into the picture around the area (blendFill), so it does not show as a patch.
import { h, makeCanvas, canvasToBlob, loadImage } from '../../core/dom.js';
import { modal, toast, select } from '../../core/ui.js';
import { ai } from '../../ai/ai.js';
import { imageDialog, sizeFor, nearestAspect, IMAGE_ASPECTS } from '../../ai/imagegen-ui.js';
import { inpaint } from '../../vision/inpaint.js';
import { blendFill } from './retouch.js';
import { selectionCanvas } from './tools.js';
import { touch } from './doc.js';

/** What is sent when the description is left empty: remove what is in the area / continue the picture into it. */
export const REMOVE_PROMPT = 'clean empty background that continues the surroundings seamlessly, same lighting, perspective and texture';
export const REMOVE_NEGATIVE = 'person, people, animal, object, text, letters, watermark, logo, frame, border';
export const CONTINUE_PROMPT = 'the same scene continued seamlessly beyond its edges, same lighting, perspective and style';
/** How far (pixels at the model's size) image models fade from the old picture into their own colors at an edge. */
const MODEL_FADE = 40;
/** How close (RGB) a word fill must still be to what was there for the old colors to count as right (blendFill keep). */
const KEEP_OLD = 28;

/** The box around a selection (values above 0.02), grown by a share of its size for context, kept inside the picture. */
export function contextBox(mask, w, hh, grow = 0.35, minPad = 48) {
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) { const o = y * w; for (let x = 0; x < w; x++) if (mask[o + x] > 0.02) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const px = Math.max(minPad, Math.round(bw * grow)), py = Math.max(minPad, Math.round(bh * grow));
  let bx0 = Math.max(0, x0 - px), by0 = Math.max(0, y0 - py), bx1 = Math.min(w, x1 + 1 + px), by1 = Math.min(hh, y1 + 1 + py);
  // Very thin boxes give the model too little to go on: widen them toward a 1:3 shape at most.
  const minSide = Math.min(w, hh, Math.max(bx1 - bx0, by1 - by0) / 3);
  if (bx1 - bx0 < minSide) { const c = (bx0 + bx1) / 2; bx0 = Math.max(0, Math.round(c - minSide / 2)); bx1 = Math.min(w, bx0 + Math.round(minSide)); }
  if (by1 - by0 < minSide) { const c = (by0 + by1) / 2; by0 = Math.max(0, Math.round(c - minSide / 2)); by1 = Math.min(hh, by0 + Math.round(minSide)); }
  return { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 };
}

/** The model-sized picture of a part of the image, and (with a selection) its mask: see-through = may change. */
export function regionInputs(flat, sel, docW, docH, box, { grow = 6 } = {}) {
  const g = sizeFor(box.w, box.h, 1);
  const img = makeCanvas(g.w, g.h); const ix = img.getContext('2d');
  ix.imageSmoothingQuality = 'high'; ix.drawImage(flat, box.x, box.y, box.w, box.h, 0, 0, g.w, g.h);
  let mask = null;
  if (sel) {
    // The area may change a little past the selection's edge, so the new part blends into the old.
    const m = makeCanvas(g.w, g.h); const mx = m.getContext('2d');
    mx.fillStyle = '#000'; mx.fillRect(0, 0, g.w, g.h);
    mx.globalCompositeOperation = 'destination-out';
    const sc = selectionCanvas({ selection: sel, w: docW, h: docH });
    if (grow > 0) mx.filter = `blur(${grow}px)`;
    mx.drawImage(sc, box.x, box.y, box.w, box.h, 0, 0, g.w, g.h);
    if (grow > 0) { mx.filter = 'none'; for (let i = 0; i < 2; i++) mx.drawImage(sc, box.x, box.y, box.w, box.h, 0, 0, g.w, g.h); }
    mask = m;
  }
  return { img, mask, gw: g.w, gh: g.h };
}

/**
 * A full-size layer canvas with the result drawn into its box and, with a selection, a mask that shows it only inside
 * the selection. The mask's edge fades outward over `feather` pixels (the model was allowed to change a little past the
 * selection, so the new part blends into the picture instead of ending on a hard line).
 */
export function resultLayers(result, docW, docH, box, sel, { feather = 0, selCanvas } = {}) {
  const c = makeCanvas(docW, docH); const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(result, box.x, box.y, box.w, box.h);
  if (!sel) return { canvas: c, mask: null };
  const sc = selCanvas || selectionCanvas({ selection: sel, w: docW, h: docH });
  const m = makeCanvas(docW, docH); const mx = m.getContext('2d');
  mx.save(); mx.beginPath(); mx.rect(box.x, box.y, box.w, box.h); mx.clip();
  if (feather >= 0.5) { mx.filter = `blur(${feather}px)`; mx.drawImage(sc, 0, 0); mx.filter = 'none'; }
  mx.drawImage(sc, 0, 0); mx.restore();
  // Masks are white where the layer shows (as painted ones are), so they look right in the Layers panel.
  mx.globalCompositeOperation = 'source-in'; mx.fillStyle = '#fff'; mx.fillRect(0, 0, docW, docH);
  return { canvas: c, mask: m };
}

/** The area under a model-sized mask (see-through = may change), filled from its surroundings (content-aware fill). */
export async function fillFromSurroundings(img, mask) {
  const w = img.width, hh = img.height;
  const pic = img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, hh);
  const md = mask.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, hh).data;
  const hole = new Float32Array(w * hh); for (let i = 0; i < hole.length; i++) hole[i] = 1 - md[i * 4 + 3] / 255;
  const out = await inpaint(pic, hole);
  const c = makeCanvas(w, hh); c.getContext('2d').putImageData(out, 0, 0); return c;
}

/** How much of each pixel of a box is selected, at another size (selCanvas: the selection as an alpha canvas). */
export function selectionAt(selCanvas, box, w, hh) {
  const c = makeCanvas(w, hh); const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(selCanvas, box.x, box.y, box.w, box.h, 0, 0, w, hh);
  const d = x.getImageData(0, 0, w, hh).data; const m = new Float32Array(w * hh);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255;
  return m;
}

/**
 * The model's picture blended into the picture around the area (blendFill), as a canvas of the model's size.
 * fit: { gw, gh, mask (how much of each pixel is the area), orig (the picture as it was, a canvas), ref () => a
 * promise of the picture with the area filled from its surroundings }. keepOld (for a fill with words): where the
 * result is still close to what was there, the old colors count as right. Anything that goes wrong leaves the result
 * as the model made it.
 */
export async function blendedResult(fit, result, { keepOld = false } = {}) {
  const { gw, gh } = fit;
  const c = makeCanvas(gw, gh); const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(result, 0, 0, gw, gh);
  try {
    const px = (cv) => cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, gw, gh);
    const ref = await fit.ref?.();
    const g = x.getImageData(0, 0, gw, gh);
    // outside: the layer's mask shows it a few pixels past the area's edge, so those get the change too.
    blendFill(px(fit.orig), g, fit.mask, { ref: ref ? px(ref) : null, edge: MODEL_FADE, outside: true, keep: keepOld ? KEEP_OLD : 0 });
    x.putImageData(g, 0, 0);
  } catch (e) { console.warn('[photo] blending the generated picture was skipped:', e); }
  return c;
}

/** Everything a fill of the selection needs, taken now (the selection may change while the picture is made). */
export function prepareFill(doc) {
  if (!doc?.selection) return null;
  const sel = Float32Array.from(doc.selection);
  const box = contextBox(sel, doc.w, doc.h); if (!box) return null;
  const selCanvas = selectionCanvas({ selection: sel, w: doc.w, h: doc.h });
  const { img, mask, gw, gh } = regionInputs(doc.flatten(), sel, doc.w, doc.h, box);
  // The model may change ~6 of its pixels past the selection: the layer's mask fades over about half of that.
  const feather = Math.max(1, Math.round((3 * box.w) / gw));
  const prep = { doc, selRef: doc.selection, sel, box, selCanvas, img, mask, gw, gh, feather };
  // The area filled from its surroundings: the start for Remove, and the background guess for blending results.
  prep.clean = () => (prep.cleanPromise ||= fillFromSurroundings(img, mask));
  prep.fit = { gw, gh, mask: selectionAt(selCanvas, box, gw, gh), orig: img, ref: prep.clean };
  return prep;
}

/**
 * What to send for a fill. With words, the model draws them into the area (it starts from what is there, which
 * helps the new thing fit in). Without words, what is there is removed: the area is first filled from its
 * surroundings, then the model makes that fill look natural.
 */
export async function fillParams(prep, prompt) {
  prep.maskBlob ||= await canvasToBlob(prep.mask);
  if ((prompt || '').trim()) return { image: (prep.imageBlob ||= await canvasToBlob(prep.img)), mask: prep.maskBlob, strength: 0.9 };
  prep.cleanBlob ||= await canvasToBlob(await prep.clean());
  return { prompt: REMOVE_PROMPT, negative: REMOVE_NEGATIVE, image: prep.cleanBlob, mask: prep.maskBlob, strength: 0.75 };
}

export function createAIImageTools({ getDoc, withDoc, view, openDoc, newDoc, cropDocTo, renderPanel }) {
  const engineIsEdit = () => {
    const e = ai.resolve('image');
    if (!e) return false;
    if (e.provider === 'localimage') return !!ai.detected?.localImage?.find((m) => m.id === e.model)?.edit;
    return e.provider === 'openai' || e.provider === 'gemini';
  };
  const label = (s, n = 28) => (s || '').trim().replace(/\s+/g, ' ').slice(0, n);

  /**
   * A new layer with the result, shown through a soft-edged mask of the selection (if any). With fit (see
   * blendedResult) its colors are first blended into the picture around the area. Returns the layer.
   */
  async function placeResult(doc, blob, box, sel, name, { feather = 2, selCanvas, quiet = false, fit, keepOld = false } = {}) {
    const img = fit ? await blendedResult(fit, await loadImage(blob), { keepOld }) : await loadImage(blob);
    const { canvas, mask } = resultLayers(img, doc.w, doc.h, box, sel, { feather, selCanvas });
    const l = doc.addLayer({ name, canvas, mask }); view.draw(); renderPanel?.();
    if (!quiet) toast(mask ? 'Added as a new layer with a mask: paint the mask to show more or less of it.' : 'Added as a new layer: hide, mask or fade it to blend.', { kind: 'ok', ms: 3200 });
    return l;
  }
  /** Show another of the pictures made for the same area in a layer placeResult made (no new undo step). */
  async function swapResult(doc, l, blob, box, name, { fit, keepOld = false } = {}) {
    const img = fit ? await blendedResult(fit, await loadImage(blob), { keepOld }) : await loadImage(blob);
    const x = l.canvas.getContext('2d'); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, l.canvas.width, l.canvas.height);
    x.imageSmoothingQuality = 'high'; x.drawImage(img, box.x, box.y, box.w, box.h); x.restore();
    if (name) l.name = name;
    touch(l); doc.changed();
  }
  const addResult = (doc, blob, box, sel, name, o) => placeResult(doc, blob, box, sel, name, o);

  /** Generate image: a new layer that fits the picture, or a new image when none is open. */
  async function generateImage() {
    const doc = getDoc();
    const r = await imageDialog({ title: 'Generate image', aspect: doc ? { w: doc.w, h: doc.h } : undefined, useLabel: doc ? 'Add as a layer' : 'Open as a new image' });
    if (!r) return;
    if (!doc) { openDoc(await newDoc(r.chosen, label(r.prompt, 40) || 'Generated')); return; }
    const img = await loadImage(r.chosen);
    // Fit inside the picture, centered; it is an ordinary layer, so it can be moved and transformed.
    const k = Math.min(doc.w / img.width, doc.h / img.height); const w = Math.round(img.width * k), hh = Math.round(img.height * k);
    const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.drawImage(img, Math.round((doc.w - w) / 2), Math.round((doc.h - hh) / 2), w, hh);
    doc.addLayer({ name: 'Generated: ' + label(r.prompt), canvas: c }); view.draw(); renderPanel?.();
  }

  /** Generative fill in the full window: describe what goes in the selected area, or leave it empty to remove what is there. */
  async function generativeFill({ prompt = '' } = {}) {
    await withDoc(async () => {
      const doc = getDoc();
      if (!doc.selection) { toast('Select an area first (lasso, AI Select or the brush), then use Generative fill.', { kind: 'warn' }); return; }
      const prep = prepareFill(doc); if (!prep) { toast('The selection is empty.', { kind: 'warn' }); return; }
      prep.clean().catch(() => {}); // the background guess for blending, made while the window is open
      const r = await imageDialog({ title: 'Generative fill', prompt, aspect: { w: prep.gw, h: prep.gh }, lockAspect: true, style: 'none', single: false,
        image: (prep.imageBlob = await canvasToBlob(prep.img)), mask: (prep.maskBlob = await canvasToBlob(prep.mask)), useLabel: 'Add as a layer',
        beforeMake: ({ prompt: words }) => fillParams(prep, words),
        note: 'Describe what should appear in the selected area, or leave it empty to remove what is there.' });
      if (!r) return;
      await addResult(doc, r.chosen, prep.box, prep.sel, r.prompt?.trim() ? 'Generated: ' + label(r.prompt) : 'Removed', { feather: prep.feather, selCanvas: prep.selCanvas, fit: prep.fit, keepOld: !!r.prompt?.trim() });
    });
  }

  /** Restyle: the same picture (or the selected part) redrawn as described. "How much it may change" sets how far it goes. */
  async function restyle() {
    await withDoc(async () => {
      const doc = getDoc();
      const sel = doc.selection ? Float32Array.from(doc.selection) : null;
      const box = sel ? contextBox(sel, doc.w, doc.h, 0.15, 24) : { x: 0, y: 0, w: doc.w, h: doc.h };
      if (!box) { toast('The selection is empty.', { kind: 'warn' }); return; }
      const { img, gw, gh } = regionInputs(doc.flatten(), null, doc.w, doc.h, box);
      const r = await imageDialog({ title: sel ? 'Restyle the selected area' : 'Restyle the picture', aspect: { w: gw, h: gh }, lockAspect: true, image: await canvasToBlob(img), strength: 0.5, useLabel: 'Add as a layer',
        note: 'Describe the look you want, for example "oil painting", "at night with neon lights" or "winter, snow on the ground". Lower "How much it may change" keeps more of the original.' });
      if (!r) return;
      await addResult(doc, r.chosen, box, sel, 'Restyled: ' + label(r.prompt));
    });
  }

  /** Edit with words: tell an edit model what to change ("make the jacket red", "add a hat"). */
  async function editWithWords() {
    await withDoc(async () => {
      const doc = getDoc();
      if (!engineIsEdit()) {
        toast('Edit with words needs an image AI that understands instructions: download FLUX.2 klein in Settings → AI models & keys → Enterprise Image AI (free, runs on this computer), or add an OpenAI or Gemini key.', { kind: 'warn', ms: 9000 });
        return;
      }
      const sel = doc.selection ? Float32Array.from(doc.selection) : null;
      const box = { x: 0, y: 0, w: doc.w, h: doc.h };
      const { img, gw, gh } = regionInputs(doc.flatten(), null, doc.w, doc.h, box);
      const r = await imageDialog({ title: 'Edit with words', aspect: { w: gw, h: gh }, lockAspect: true, style: 'none', image: await canvasToBlob(img), mode: 'edit', useLabel: 'Add as a layer',
        note: sel ? 'Say what to change. Only the selected area of the result is kept.' : 'Say what to change, for example "make it sunset", "turn the car red" or "remove the people in the back".' });
      if (!r) return;
      await addResult(doc, r.chosen, box, sel, 'Edited: ' + label(r.prompt));
    });
  }

  /** Generative expand: make the canvas bigger to a new shape and fill the new space to match the picture. */
  async function generativeExpand() {
    await withDoc(async () => {
      const doc = getDoc();
      const cur = doc.w / doc.h;
      const opts = [
        { value: 'pad10', label: 'A little more all around (+10%)' }, { value: 'pad25', label: 'More all around (+25%)' },
        ...IMAGE_ASPECTS.filter((a) => Math.abs(Math.log(a.w / a.h / cur)) > 0.04).map((a) => ({ value: a.id, label: `Make it ${a.name}` })),
      ];
      let choice = opts[0].value; let ok = false;
      await new Promise((res) => {
        modal({ title: 'Generative expand', width: 420, body: h('div.stack', h('div.small.muted', 'The canvas grows and the new space is drawn to continue the picture. The original stays exactly as it is.'),
          select({ options: opts, value: choice, onChange: (v) => { choice = v; } })),
        actions: [{ label: 'Cancel' }, { label: 'Expand', primary: true, onClick: () => { ok = true; } }], onClose: res });
      });
      if (!ok) return;
      let W = doc.w, H = doc.h;
      if (choice === 'pad10' || choice === 'pad25') { const k = choice === 'pad10' ? 1.1 : 1.25; W = Math.round(doc.w * k); H = Math.round(doc.h * k); }
      else { const a = IMAGE_ASPECTS.find((x) => x.id === choice); const r = a.w / a.h; if (r > cur) W = Math.round(doc.h * r); else H = Math.round(doc.w / r); }
      if (W * H > 64e6) { toast('That would make a very large picture. Make it smaller first.', { kind: 'warn' }); return; }
      const left = Math.floor((W - doc.w) / 2), top = Math.floor((H - doc.h) / 2);
      const oldW = doc.w, oldH = doc.h;
      cropDocTo(-left, -top, W, H, 'Canvas size');
      // The new space, reaching a few pixels into the old picture so the seam blends.
      const overlap = Math.max(4, Math.round(Math.min(oldW, oldH) * 0.01));
      const sel = new Float32Array(W * H).fill(1);
      for (let y = top + overlap; y < top + oldH - overlap; y++) sel.fill(0, y * W + left + overlap, y * W + left + oldW - overlap);
      const box = { x: 0, y: 0, w: W, h: H };
      const { img, mask, gw, gh } = regionInputs(doc.flatten(), sel, W, H, box, { grow: 0 });
      // The empty space starts as a blurred continuation of the edges, which gives the model a better start than black.
      const ix = img.getContext('2d'); const kx = gw / W, ky = gh / H;
      const ref = makeCanvas(gw, gh); const rx = ref.getContext('2d'); rx.drawImage(img, 0, 0);
      ix.save(); ix.filter = 'blur(24px)'; ix.drawImage(ref, left * kx, top * ky, oldW * kx, oldH * ky, -gw * 0.05, -gh * 0.05, gw * 1.1, gh * 1.1); ix.restore();
      ix.drawImage(ref, left * kx, top * ky, oldW * kx, oldH * ky, left * kx, top * ky, oldW * kx, oldH * ky);
      const r = await imageDialog({ title: 'Generative expand', aspect: { w: gw, h: gh }, lockAspect: true, style: 'none', image: await canvasToBlob(img), mask: await canvasToBlob(mask), useLabel: 'Add as a layer',
        beforeMake: ({ prompt: words }) => (words ? null : { prompt: CONTINUE_PROMPT }),
        note: 'Optionally describe what the new space should show, then press Make. Leave it empty to continue the picture.' });
      if (!r) { toast('The canvas was made bigger; Undo puts it back.', { ms: 3000 }); return; }
      // Blended into the old picture along the seam; the blurred continuation is the background guess.
      const fit = { gw, gh, mask: selectionAt(selectionCanvas({ selection: sel, w: W, h: H }), box, gw, gh), orig: ref, ref: async () => img };
      await addResult(doc, r.chosen, box, sel, 'Generated: expand', { feather: Math.max(1, Math.round((2 * W) / gw)), fit });
    });
  }

  return { generateImage, generativeFill, restyle, editWithWords, generativeExpand, engineIsEdit, nearestAspect, prepareFill, fillParams, placeResult, swapResult };
}
