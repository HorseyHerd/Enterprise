// Photo's picture-making tools: Generate image, Generative fill, Restyle, Edit with words and Generative expand.
// They run on this computer with Enterprise Image AI (or with an image AI key) and always add a new layer,
// so the original picture is never changed and every result can be masked, faded or deleted.
import { h, makeCanvas, canvasToBlob, loadImage } from '../../core/dom.js';
import { modal, toast, select } from '../../core/ui.js';
import { ai } from '../../ai/ai.js';
import { imageDialog, sizeFor, nearestAspect, IMAGE_ASPECTS } from '../../ai/imagegen-ui.js';
import { selectionCanvas } from './tools.js';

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

/** A full-size layer with the result drawn back into its box, kept only inside the selection (if any). */
export function resultLayer(result, docW, docH, box, sel) {
  const c = makeCanvas(docW, docH); const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high'; x.drawImage(result, box.x, box.y, box.w, box.h);
  if (sel) { x.globalCompositeOperation = 'destination-in'; x.drawImage(selectionCanvas({ selection: sel, w: docW, h: docH }), 0, 0); }
  return c;
}

export function createAIImageTools({ getDoc, withDoc, view, openDoc, newDoc, cropDocTo, renderPanel }) {
  const engineIsEdit = () => {
    const e = ai.resolve('image');
    if (!e) return false;
    if (e.provider === 'localimage') return !!ai.detected?.localImage?.find((m) => m.id === e.model)?.edit;
    return e.provider === 'openai' || e.provider === 'gemini';
  };
  const label = (s, n = 28) => (s || '').trim().replace(/\s+/g, ' ').slice(0, n);

  async function addResult(doc, blob, box, sel, name) {
    const img = await loadImage(blob);
    const c = resultLayer(img, doc.w, doc.h, box, sel);
    doc.addLayer({ name, canvas: c }); view.draw(); renderPanel?.();
    toast('Added as a new layer: hide, mask or fade it to blend.', { kind: 'ok', ms: 2600 });
  }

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

  /** Generative fill: describe what goes in the selected area (or leave it empty to fill with the background). */
  async function generativeFill() {
    await withDoc(async () => {
      const doc = getDoc();
      if (!doc.selection) { toast('Select an area first (lasso, AI Select or the brush), then use Generative fill.', { kind: 'warn' }); return; }
      const box = contextBox(doc.selection, doc.w, doc.h); if (!box) { toast('The selection is empty.', { kind: 'warn' }); return; }
      const sel = Float32Array.from(doc.selection);
      const { img, mask, gw, gh } = regionInputs(doc.flatten(), sel, doc.w, doc.h, box);
      const r = await imageDialog({ title: 'Generative fill', aspect: { w: gw, h: gh }, lockAspect: true, style: 'none', single: false,
        image: await canvasToBlob(img), mask: await canvasToBlob(mask), useLabel: 'Add as a layer',
        note: 'Describe what should appear in the selected area, or leave it empty to fill it with what is around it.' });
      if (!r) return;
      await addResult(doc, r.chosen, box, sel, 'Generated: ' + (label(r.prompt) || 'fill'));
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
        note: 'Optionally describe what the new space should show, then press Make. Leave it empty to continue the picture.' });
      if (!r) { toast('The canvas was made bigger; Undo puts it back.', { ms: 3000 }); return; }
      await addResult(doc, r.chosen, box, sel, 'Generated: expand');
    });
  }

  return { generateImage, generativeFill, restyle, editWithWords, generativeExpand, engineIsEdit, nearestAspect };
}
