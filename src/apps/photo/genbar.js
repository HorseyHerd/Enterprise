// Photo's generate bar: select an area, say what should be there and press Generate (or Enter). It sits next to the
// selection, draws the picture inside it while it is being made, and adds the result as a new layer shown through a
// soft-edged mask of the selection. Every try for the same area is kept, so people flip through them and keep the one
// they like. Leaving the words empty removes what is in the area. AI helps here: people choose the area, the words and
// which result stays, and the original picture is never changed.
import { h, makeCanvas, loadImage } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, textInput, dropdown, toast } from '../../core/ui.js';
import { settings } from '../../core/settings.js';
import { ai } from '../../ai/ai.js';
import { imagePrefs } from '../../ai/imagegen-ui.js';

/** The bounds of a selection (values above 0.02) in picture pixels, or null when it is empty. */
export function selectionBounds(mask, w, hh) {
  let x0 = w, y0 = hh, x1 = -1, y1 = -1;
  for (let y = 0; y < hh; y++) {
    const o = y * w; let first = -1, last = -1;
    for (let x = 0; x < w; x++) if (mask[o + x] > 0.02) { if (first < 0) first = x; last = x; }
    if (first >= 0) { if (first < x0) x0 = first; if (last > x1) x1 = last; if (y < y0) y0 = y; y1 = y; }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Where the bar goes: centred under the area, above it when there is no room below, at the bottom of the view when
 * there is room for neither. a/b are the area's corners in the view (pixels); bw/bh the bar's size; W/H the view's.
 */
export function barPosition(a, b, bw, bh, W, H, gap = 12, margin = 8) {
  let x = (a.x + b.x) / 2 - bw / 2, y = b.y + gap;
  if (y + bh > H - margin) { y = a.y - bh - gap; if (y < margin) y = H - bh - margin * 2; }
  x = Math.max(margin, Math.min(W - bw - margin, x)); y = Math.max(margin, Math.min(H - bh - margin, y));
  return { x: Math.round(x), y: Math.round(y) };
}

const short = (s, n = 28) => (s || '').trim().replace(/\s+/g, ' ').slice(0, n);
const HIDE_WITH = new Set(['crop', 'transform', 'warp']);

/**
 * wrap: the element the bar is placed in (the picture's frame); stage: the view's element inside it.
 * aiImg: Photo's picture tools (prepareFill, fillParams, placeResult, swapResult, generativeFill).
 */
export function createGenBar({ wrap, stage, view, getDoc, getTool, aiImg }) {
  let mode = 'idle';            // 'idle' | 'running' | 'results'
  let job = null;               // the picture being made: {doc, prep, ctrl, prompt, again}
  let res = null;               // the tries for one area: {doc, prep, layer, list: [{blob, prompt}], i}
  let closedFor = null, openedFor = null; // the selection the bar was closed (or asked for) on
  let dragging = false, lastPreview = null, preview = null;
  let bounds = { for: null, b: null };
  const auto = () => settings.get('photo.genbarAuto') !== false;

  const input = textInput({ placeholder: 'Describe what to add here…', onEnter: () => generate(), onInput: () => syncButton() });
  input.classList.add('genbar-input');
  input.setAttribute('aria-label', 'What to generate in the selected area');
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); input.blur(); if (mode === 'idle') close(); } });
  const genBtn = button({ label: 'Generate', icon: 'sparkles', size: 'sm', variant: 'primary', title: 'Make it in the selected area (Enter)', onClick: () => generate() });
  const stopBtn = button({ label: 'Stop', icon: 'square', size: 'sm', onClick: () => job?.ctrl.abort() });
  const doneBtn = button({ label: 'Done', icon: 'check', size: 'sm', title: 'Keep this one and close the bar', onClick: () => finish() });
  const prevBtn = iconBtn('chevron-left', 'Previous try', () => step(-1), { size: 'sm' });
  const nextBtn = iconBtn('chevron-right', 'Next try', () => step(1), { size: 'sm' });
  const count = h('span.genbar-count', '');
  const tries = h('div.genbar-tries', prevBtn, count, nextBtn);
  const fill = h('div.progress-fill'); const status = h('span.genbar-status', '');
  const progress = h('div.genbar-progress', h('div.progress', fill), status);
  const moreBtn = iconBtn('ellipsis', 'More', (e) => moreMenu(e.currentTarget), { size: 'sm' });
  const closeBtn = iconBtn('x', 'Close (Esc)', () => close(), { size: 'sm' });
  const el = h('div.photo-genbar', { role: 'toolbar', 'aria-label': 'Generate in the selected area' },
    h('span.genbar-icon', icon('sparkles', 15)), tries, input, progress, genBtn, stopBtn, doneBtn, moreBtn, closeBtn);
  el.hidden = true;
  wrap.append(el);

  // Out of the way while people drag on the picture (selecting, painting, moving), back when they let go.
  view.canvas.addEventListener('pointerdown', () => { dragging = true; update(); });
  const up = () => { if (dragging) { dragging = false; requestAnimationFrame(update); } };
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);

  function syncButton() {
    const words = input.value.trim();
    genBtn.querySelector('span').textContent = words ? (mode === 'results' ? 'Try again' : 'Generate') : 'Remove';
    genBtn.dataset.tip = words ? 'Make it in the selected area (Enter)' : 'Remove what is in the selected area: it is filled to match what is around it (Enter)';
  }
  function render() {
    const running = mode === 'running', results = mode === 'results';
    input.hidden = running; progress.hidden = !running; stopBtn.hidden = !running; genBtn.hidden = running;
    tries.hidden = !results || res.list.length < 2; doneBtn.hidden = !results; closeBtn.hidden = results || running; moreBtn.hidden = running;
    if (results) count.textContent = `${res.i + 1} / ${res.list.length}`;
    syncButton(); update();
  }

  /** The area the bar belongs to: the one being made or shown, else the selection now. */
  function area(doc) {
    const own = job || res;
    if (own && mode !== 'idle') return own.doc === doc ? own.prep.bounds : null;
    if (!doc?.selection) return null;
    if (bounds.for !== doc.selection) bounds = { for: doc.selection, b: selectionBounds(doc.selection, doc.w, doc.h) };
    return bounds.b;
  }
  function visible(doc, b) {
    if (!doc || !b || dragging || !wrap.isConnected) return false;
    if (mode !== 'idle') return true;
    if (!ai.canMakeImages() || doc.quickMask || HIDE_WITH.has(getTool())) return false;
    if (closedFor === doc.selection) return false;
    return auto() || openedFor === doc.selection;
  }
  /** Show, hide and place the bar (after selection, tool, document, zoom and scroll changes). */
  function update() {
    const doc = getDoc();
    // The tries end when their layer is undone or deleted, or when another area is selected.
    if (mode === 'results' && (res.doc !== doc || !doc.layers.includes(res.layer) || doc.selection !== res.prep.selRef)) { res = null; mode = 'idle'; render(); return; }
    const b = area(doc); const show = visible(doc, b);
    if (el.hidden === show) el.hidden = !show;
    if (!show) return;
    const W = wrap.clientWidth, H = wrap.clientHeight;
    const docked = W < 560;
    el.classList.toggle('docked', docked);
    if (docked) { el.style.transform = ''; return; }
    const ox = stage.offsetLeft, oy = stage.offsetTop;
    const a = view.toScreen(b.x, b.y), c = view.toScreen(b.x + b.w, b.y + b.h);
    const p = barPosition({ x: a.x + ox, y: a.y + oy }, { x: c.x + ox, y: c.y + oy }, el.offsetWidth, el.offsetHeight, W, H);
    el.style.transform = `translate(${p.x}px, ${p.y}px)`;
  }

  /** Bring the bar up for the selection now and put the cursor in it (the Generative fill button). */
  function open({ prompt } = {}) {
    const doc = getDoc();
    if (!doc?.selection) { toast('Select an area first (lasso, AI Select or the brush), then describe what should be there.', { kind: 'warn' }); return; }
    if (!ai.canMakeImages()) { aiImg.generativeFill({ prompt }); return; }
    closedFor = null; openedFor = doc.selection;
    if (prompt != null) input.value = prompt;
    render(); requestAnimationFrame(() => { if (!input.hidden) { input.focus(); input.select(); } });
  }
  function close() { const doc = getDoc(); closedFor = doc?.selection || null; openedFor = null; input.blur(); update(); }
  function finish() { const doc = getDoc(); res = null; mode = 'idle'; closedFor = doc?.selection || null; input.value = ''; render(); }

  async function generate() {
    const doc = getDoc(); if (!doc || mode === 'running') return;
    const prompt = input.value.trim();
    const again = mode === 'results' && res.doc === doc;
    if (!again && !doc.selection) { toast('Select an area first.', { kind: 'warn' }); return; }
    // The model is set up (downloaded once) in the full window.
    if (!ai.hasAny('image')) { aiImg.generativeFill({ prompt }); return; }
    let prep = again ? res.prep : aiImg.prepareFill(doc);
    if (!prep) { toast('The selection is empty.', { kind: 'warn' }); return; }
    if (!prep.bounds) prep.bounds = selectionBounds(prep.sel, doc.w, doc.h);
    const ctrl = new AbortController();
    job = { doc, prep, ctrl, prompt, again }; mode = 'running';
    fill.style.width = '2%'; status.textContent = prompt ? 'Starting…' : 'Filling the area from what is around it…';
    render();
    try {
      const req = await aiImg.fillParams(prep, prompt);
      if (ctrl.signal.aborted) throw new DOMException('Cancelled', 'AbortError');
      const p = imagePrefs();
      // Meanwhile, the area filled from its surroundings: the background guess the result is blended toward.
      prep.clean?.().catch(() => {});
      const blobs = await ai.image({
        prompt: req.prompt || prompt, image: req.image, mask: req.mask, strength: req.strength,
        negative: [p.negative, req.negative].filter(Boolean).join(', '), engine: p.engine, n: p.count, quality: p.quality,
        size: `${prep.gw}x${prep.gh}`, signal: ctrl.signal, onProgress: progressed,
      });
      if (!blobs?.length) throw new Error('No picture came back. Try again.');
      fill.style.width = '100%'; status.textContent = 'Blending it into the picture…';
      const name = prompt ? 'Generated: ' + short(prompt) : 'Removed';
      const list = blobs.map((blob) => ({ blob, prompt, name }));
      if (again && doc.layers.includes(res.layer)) {
        res.list.push(...list); res.i = res.list.length - list.length;
        await aiImg.swapResult(doc, res.layer, list[0].blob, prep.box, name, { fit: prep.fit, keepOld: !!prompt });
      } else {
        const layer = await aiImg.placeResult(doc, list[0].blob, prep.box, prep.sel, name, { feather: prep.feather, selCanvas: prep.selCanvas, quiet: true, fit: prep.fit, keepOld: !!prompt });
        res = { doc, prep, layer, list, i: 0 };
        if (doc !== getDoc()) toast(`Added to ${doc.name} as a new layer.`, { kind: 'ok' });
      }
      mode = 'results';
    } catch (e) {
      mode = again && res ? 'results' : 'idle';
      if (e.name !== 'AbortError' && !ctrl.signal.aborted) toast(e.message, { kind: 'error', ms: 9000 });
    } finally {
      job = null; preview = null; lastPreview = null; view.drawOverlay(); render();
    }
  }

  function progressed(q) {
    fill.style.width = Math.round((q.fraction || 0) * 100) + '%';
    status.textContent = q.label || 'Working…';
    if (q.preview && q.preview !== lastPreview && job) { lastPreview = q.preview; showPreview(q.preview, job); }
  }
  /** The picture as it is being drawn, cut to the selection and shown in place. */
  async function showPreview(url, j) {
    let img; try { img = await loadImage(url); } catch { return; }
    if (job !== j) return;
    const { box, selCanvas } = j.prep;
    const k = Math.min(1, 1024 / Math.max(box.w, box.h)); const pw = Math.max(1, Math.round(box.w * k)), ph = Math.max(1, Math.round(box.h * k));
    const c = makeCanvas(pw, ph); const x = c.getContext('2d');
    x.drawImage(img, 0, 0, pw, ph);
    x.globalCompositeOperation = 'destination-in'; x.drawImage(selCanvas, box.x, box.y, box.w, box.h, 0, 0, pw, ph);
    preview = { canvas: c, box, doc: j.doc }; view.drawOverlay();
  }
  /** Drawn on the view's overlay (Photo chains it in). */
  function drawOverlay(ctx, v) {
    if (!preview || preview.doc !== getDoc()) return;
    const { canvas, box } = preview; const a = v.toScreen(box.x, box.y);
    ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(canvas, a.x, a.y, box.w * v.zoom, box.h * v.zoom); ctx.restore();
  }

  async function step(d) {
    if (mode !== 'results' || res.list.length < 2) return;
    res.i = (res.i + d + res.list.length) % res.list.length;
    const t = res.list[res.i];
    await aiImg.swapResult(res.doc, res.layer, t.blob, res.prep.box, t.name, { fit: res.prep.fit, keepOld: !!t.prompt });
    input.value = t.prompt; render();
  }

  function moreMenu(anchor) {
    const results = mode === 'results';
    dropdown(anchor, [
      { label: 'More options…', icon: 'sliders-horizontal', hint: 'Style, how many pictures, quality, seed', onClick: () => { const prompt = input.value; finish(); aiImg.generativeFill({ prompt }); } },
      { label: 'Remove what is selected', icon: 'eraser', hint: 'Filled to match what is around it', disabled: mode === 'running', onClick: () => { input.value = ''; generate(); } },
      results ? { label: 'Delete this layer', icon: 'trash-2', danger: true, onClick: () => { const { doc, layer } = res; res = null; mode = 'idle'; doc.removeLayer(layer.id); render(); } } : null,
      '-',
      { label: 'Show this bar when I select', checked: auto(), onClick: () => { settings.set('photo.genbarAuto', !auto()); if (!auto()) toast('The bar now opens from Generative fill (in the bar at the top when something is selected).', { ms: 5000 }); update(); } },
    ].filter(Boolean), { alignRight: true, minWidth: 240 });
  }

  render();
  return { update, open, drawOverlay, el, get busy() { return mode === 'running'; } };
}
