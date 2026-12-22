// The page view of Enterprise PDF: pages scroll continuously, render sharply at any zoom (only the ones on screen),
// text can be selected and copied, form fields can be typed into, links work, and markups are drawn on top.
import { h, clamp, rafThrottle, debounce } from '../../core/dom.js';
import * as M from './model.js';
import * as K from './markup.js';
import * as E from './engine.js';

export const TEXT_TOOLS = new Set(['highlight', 'underline', 'strike', 'squiggly', 'redact']);
const CLICK_TOOLS = new Set(['text', 'note', 'stamp', 'check', 'cross', 'dot', 'date']);
const GAP = 14, PAD = 24;

/**
 * A = {
 *   doc(), source(srcId) -> engine source (opened), url(assetId), tool(), style(tool) -> {color, width, opacity, size, font, bold, fill, kind},
 *   commit(label, fn, pageIds) (checkpoint, change, redraw), selected() -> ids, select(ids), onPage(index), context(e, info),
 *   placing() -> null | {w, h, svg}, place(pageId, u, v), field(key) -> value, setField(key, value), editNote(mark), afterCreate(mark),
 *   goToSource(srcId, pageIndex), openLink(url)
 * }
 */
export function createViewer(A) {
  const el = h('div.pv', { tabIndex: 0 });
  const pagesEl = h('div.pv-pages'); el.append(pagesEl);
  const ghost = h('div.pv-ghost'); document.body.append(ghost);
  const slots = new Map(); // page id -> slot
  let zoom = 1, fitMode = 'width', current = 0, editing = null, find = null, preview = null;
  const scale = () => zoom * M.CSS_PER_PT;
  const ordered = () => (A.doc()?.pages || []).map((p) => slots.get(p.id)).filter(Boolean);

  /* ---------------- Layout ---------------- */
  function sizeOf(pe) {
    if (pe.blank) return { w: pe.blank[0], h: pe.blank[1], rotate: 0, view: [0, 0, pe.blank[0], pe.blank[1]] };
    const S = A.source(pe.src); const inf = S?.info[pe.i] || S?.info.find(Boolean);
    return inf || { w: 612, h: 792, rotate: 0, view: [0, 0, 612, 792], guess: true };
  }
  function makeSlot(pe) {
    // Highlights sit in their own layer that multiplies with the page (like a real highlighter); it must be a sibling
    // of the canvas, because a transformed parent would keep the blending from reaching the page underneath.
    const canvas = h('canvas.pv-canvas'); const layer = h('div.pv-layer'); const unit = h('div.pv-unit');
    const hlBox = h('div.pv-svg'), mkBox = h('div.pv-svg'); const hlLayer = h('div.pv-hl-layer', hlBox);
    layer.append(unit, mkBox);
    const pageEl = h('div.pv-page', { dataset: { id: pe.id } }, canvas, hlLayer, layer, h('div.pv-pnum'));
    const slot = { id: pe.id, el: pageEl, canvas, layer, hlLayer, unit, hlBox, mkBox, tl: null, textDivs: null, key: '', task: null, textDone: false, formsDone: false, hasForms: false, inputs: [] };
    slots.set(pe.id, slot); return slot;
  }
  function layout() {
    const d = A.doc(); if (!d) return;
    const anchor = anchorOf(); const s = scale(); const ids = new Set(d.pages.map((p) => p.id));
    for (const [id, sl] of slots) if (!ids.has(id)) { sl.task?.cancel(); sl.el.remove(); slots.delete(id); }
    let prev = null;
    d.pages.forEach((pe, k) => {
      const sl = slots.get(pe.id) || makeSlot(pe); const inf = sizeOf(pe); const R = M.norm360(inf.rotate + (pe.rot || 0));
      if (sl.R !== R || sl.w !== inf.w || sl.h !== inf.h || sl.src !== pe.src || sl.i !== pe.i) { if (sl.R != null) { sl.key = ''; sl.textDone = false; sl.tl?.remove(); sl.tl = null; sl.textDivs = null; } if (sl.src !== pe.src || sl.i !== pe.i) { sl.formsDone = false; sl.unit.replaceChildren(); sl.hasForms = false; } }
      Object.assign(sl, { pe, w: inf.w, h: inf.h, R, view: inf.view, src: pe.src, i: pe.i, index: k, guess: !!inf.guess });
      const [W, H] = M.screenSize(R, inf.w, inf.h, s);
      Object.assign(sl.el.style, { width: W + 'px', height: H + 'px' });
      sl.el.style.setProperty('--scale-factor', s); sl.el.style.setProperty('--total-scale-factor', s);
      for (const L of [sl.layer, sl.hlLayer]) Object.assign(L.style, { width: inf.w * s + 'px', height: inf.h * s + 'px', transform: M.layerMatrix(R, inf.w, inf.h, s) });
      Object.assign(sl.unit.style, { width: inf.w + 'px', height: inf.h + 'px', transform: `scale(${s})` });
      sl.el.querySelector('.pv-pnum').textContent = k + 1;
      if (prev ? prev.nextSibling !== sl.el : pagesEl.firstChild !== sl.el) prev ? prev.after(sl.el) : pagesEl.prepend(sl.el);
      prev = sl.el;
    });
    restoreAnchor(anchor); drawAllMarks(); schedule();
  }
  function fitZoom() {
    const d = A.doc(); if (!d || !fitMode) return; const cw = el.clientWidth - PAD * 2 - 14, ch = el.clientHeight - PAD * 2;
    if (cw < 50) return;
    const sizes = d.pages.map((pe) => { const inf = sizeOf(pe); const R = M.norm360(inf.rotate + (pe.rot || 0)); return R % 180 ? [inf.h, inf.w] : [inf.w, inf.h]; });
    if (!sizes.length) return;
    const maxW = Math.max(...sizes.map((x) => x[0])) * M.CSS_PER_PT;
    const cur = sizes[clamp(current, 0, sizes.length - 1)];
    zoom = clamp(fitMode === 'page' ? Math.min(cw / (cur[0] * M.CSS_PER_PT), ch / (cur[1] * M.CSS_PER_PT)) : Math.min(cw / maxW, 4), 0.1, 8);
  }
  /** Keeps the same spot of the same page under the given screen point (or the top of the view) across re-layouts. */
  function anchorOf(clientY, clientX) {
    const r = el.getBoundingClientRect(); const y = clientY ?? r.top + 4, x = clientX ?? r.left + r.width / 2;
    for (const sl of ordered()) { const b = sl.el.getBoundingClientRect(); if (b.bottom + GAP >= y) return { id: sl.id, fy: (y - b.top) / Math.max(1, b.height), fx: (x - b.left) / Math.max(1, b.width), y: y - r.top, x: x - r.left }; }
    return null;
  }
  function restoreAnchor(a) {
    if (!a) return; const sl = slots.get(a.id); if (!sl) return;
    const top = sl.el.offsetTop + a.fy * sl.el.offsetHeight, left = sl.el.offsetLeft + a.fx * sl.el.offsetWidth;
    el.scrollTop = top - a.y; if (el.scrollWidth > el.clientWidth) el.scrollLeft = left - a.x;
  }
  new ResizeObserver(() => { if (fitMode) { fitZoom(); layout(); } else schedule(); }).observe(el);

  /* ---------------- Rendering (visible pages only) ---------------- */
  let running = 0;
  const visible = () => { const r = el.getBoundingClientRect(); const out = []; for (const sl of slots.values()) { const b = sl.el.getBoundingClientRect(); const dist = b.bottom < r.top ? r.top - b.bottom : b.top > r.bottom ? b.top - r.bottom : 0; if (dist < r.height * 1.2) out.push([dist, sl]); } return out.sort((a, b) => a[0] - b[0]).map((x) => x[1]); };
  const schedule = rafThrottle(() => {
    const vis = visible(); const keep = new Set(vis.map((s) => s.id));
    for (const sl of slots.values()) if (!keep.has(sl.id) && sl.key && Math.abs(sl.index - current) > 6) release(sl);
    for (const sl of vis) { if (running >= 2) break; const key = keyOf(sl); if (sl.key !== key && !sl.busy) renderSlot(sl, key); }
    trackPage();
  });
  const keyOf = (sl) => `${scale().toFixed(4)}:${sl.R}:${window.devicePixelRatio}:${sl.hasForms ? 1 : 0}`;
  function release(sl) { sl.task?.cancel(); sl.key = ''; sl.canvas.width = sl.canvas.height = 1; sl.el.classList.remove('ready'); if (Math.abs(sl.index - current) > 12 && sl.tl) { sl.tl.remove(); sl.tl = null; sl.textDivs = null; sl.textDone = false; } }
  async function renderSlot(sl, key) {
    sl.busy = true; running++;
    try {
      if (!sl.pe.blank) {
        const S = A.source(sl.src); if (!S) { sl.key = key; return; } // the app calls invalidate() once the file is open
        if (!sl.formsDone) await buildForms(sl, S);
        const s = scale(); let px = s * (window.devicePixelRatio || 1); const maxPx = 16e6; if (sl.w * sl.h * px * px > maxPx) px = Math.sqrt(maxPx / (sl.w * sl.h));
        const off = document.createElement('canvas'); off.className = 'pv-canvas';
        sl.task?.cancel(); sl.task = E.render(S, sl.i, off, { scale: px * (S.info[sl.i]?.userUnit || 1), rotation: sl.R, forms: sl.hasForms });
        await sl.task.promise; sl.canvas.replaceWith(off); sl.canvas = off;
        if (!sl.textDone) await buildText(sl, S);
      } else { sl.textDone = sl.formsDone = true; }
      sl.key = keyOf(sl) === key ? key : ''; sl.el.classList.add('ready');
    } catch (e) { if (e?.name !== 'RenderingCancelledException') { console.warn(e); sl.key = key; } }
    finally { sl.busy = false; running--; schedule(); }
  }
  async function buildText(sl, S) {
    const T = await E.text(S, sl.i); const p = await E.page(S, sl.i);
    const tl = h('div.textLayer'); sl.tl?.remove(); sl.el.insertBefore(tl, sl.hlLayer);
    const layer = new S.lib.TextLayer({ textContentSource: T.raw, container: tl, viewport: p.getViewport({ scale: scale(), rotation: sl.R }) });
    await layer.render(); sl.tl = tl; sl.textDivs = layer.textDivs; sl.textDone = true;
    // While selecting, this covers the empty parts of the page so the selection doesn't jump to the top.
    tl.append(h('div.endOfContent'));
    tl.addEventListener('pointerdown', () => tl.classList.add('selecting'));
  }
  window.addEventListener('pointerup', () => { for (const t of pagesEl.querySelectorAll('.textLayer.selecting')) t.classList.remove('selecting'); });
  /** Makes sure a page's text layer exists (to measure exact text positions), even off screen. */
  async function ensureText(pageId) {
    const sl = slots.get(pageId); if (!sl || sl.pe.blank) return null; if (!sl.textDone) await buildText(sl, A.source(sl.src)); return sl;
  }

  /* ---------------- Form fields ---------------- */
  async function buildForms(sl, S) {
    sl.formsDone = true; const ws = await E.widgets(S, sl.i); const links = await E.links(S, sl.i);
    const [x0, , , y1] = sl.view; const box = (r) => ({ left: r[0] - x0 + 'px', top: y1 - r[3] + 'px', width: r[2] - r[0] + 'px', height: r[3] - r[1] + 'px' });
    for (const L of links) sl.unit.append(h('a.pv-link', { style: box(L.rect), title: L.url || 'Go to page', role: 'link', onclick: async (e) => { e.preventDefault(); if (L.url) A.openLink(L.url); else { const pi = await E.destPage(S, L.dest); if (pi != null) A.goToSource(sl.src, pi); } } }));
    if (!ws.length) return; sl.hasForms = true; sl.inputs = [];
    for (const w of ws) {
      const key = sl.src + '|' + w.fieldName; const st = box(w.rect); const da = w.defaultAppearanceData || {};
      // The file's own text size, kept within the box (some files ask for 70pt+ in a multi-line box); 0 means "fit".
      const hgt = w.rect[3] - w.rect[1]; const fs = da.fontSize ? Math.min(da.fontSize, w.multiLine ? Math.min(18, Math.max(9, hgt / 4)) : hgt * 0.8) : Math.min(12, Math.max(7, hgt * (w.multiLine ? 0.4 : 0.68)));
      const color = da.fontColor ? `rgb(${da.fontColor[0]},${da.fontColor[1]},${da.fontColor[2]})` : '#111';
      const common = { class: 'pv-field' + (w.required ? ' req' : ''), title: (w.alternativeText || w.fieldName || '').slice(0, 120), disabled: !!w.readOnly, dataset: { key } };
      let inp;
      if (w.fieldType === 'Tx') {
        inp = h(w.multiLine ? 'textarea' : 'input', { ...common, type: w.password ? 'password' : 'text', maxLength: w.maxLen || undefined, spellcheck: false, style: { ...st, fontSize: fs + 'px', color, textAlign: ['left', 'center', 'right'][w.textAlignment || 0] || 'left', letterSpacing: w.comb && w.maxLen ? `calc(${(w.rect[2] - w.rect[0]) / w.maxLen}px - 0.6em)` : null } });
        const v = A.field(key) ?? w.fieldValue ?? ''; inp.value = Array.isArray(v) ? v.join(', ') : String(v);
        inp.addEventListener('input', () => A.setField(key, inp.value, 'text'));
      } else if (w.fieldType === 'Btn' && (w.checkBox || w.radioButton)) {
        const on = w.radioButton ? w.buttonValue : (w.exportValue || 'Yes');
        const cur = A.field(key); const checked = cur != null ? (w.radioButton ? cur === on : !!cur && cur !== 'Off') : (w.radioButton ? w.fieldValue === on : !!w.fieldValue && w.fieldValue !== 'Off');
        inp = h('button', { ...common, type: 'button', class: common.class + (w.radioButton ? ' radio' : ' check') + (checked ? ' on' : ''), style: { ...st, fontSize: Math.min(w.rect[2] - w.rect[0], w.rect[3] - w.rect[1]) * 0.8 + 'px' }, dataset: { key, on, kind: w.radioButton ? 'radio' : 'check' } });
        inp.addEventListener('click', () => { const nowOn = !inp.classList.contains('on'); if (w.radioButton) { if (!nowOn && !w.radiosInUnison) A.setField(key, 'Off', 'check'); else A.setField(key, on, 'check'); } else A.setField(key, nowOn ? on : false, 'check'); });
      } else if (w.fieldType === 'Ch') {
        inp = h('select', { ...common, multiple: !!w.multiSelect, style: { ...st, fontSize: fs + 'px', color } }, (w.combo && !w.multiSelect ? [h('option', { value: '' }, '')] : []).concat((w.options || []).map((o) => h('option', { value: o.exportValue ?? o.displayValue }, o.displayValue ?? o.exportValue))));
        const v = A.field(key) ?? w.fieldValue; const vals = Array.isArray(v) ? v : [v]; for (const o of inp.options) o.selected = vals.includes(o.value);
        inp.addEventListener('change', () => A.setField(key, w.multiSelect ? [...inp.selectedOptions].map((o) => o.value) : inp.value, 'choice'));
      } else continue;
      inp._w = w; sl.inputs.push(inp); sl.unit.append(inp);
    }
    markEmpty(sl);
  }
  function markEmpty(sl) { for (const inp of sl.inputs) if (inp.classList.contains('req')) inp.classList.toggle('empty', inp.tagName === 'BUTTON' ? !document.querySelector(`.pv-field[data-key="${CSS.escape(inp.dataset.key)}"].on`) : !inp.value); }
  /** Puts a field's value into every widget that shows it (the same field can appear more than once). */
  function syncAll() { const keys = new Set(); for (const sl of slots.values()) for (const inp of sl.inputs) keys.add(inp.dataset.key); for (const k of keys) syncField(k); }
  function syncField(key) {
    const v = A.field(key);
    for (const sl of slots.values()) for (const inp of sl.inputs) {
      if (inp.dataset.key !== key) continue;
      if (inp.tagName === 'BUTTON') inp.classList.toggle('on', inp.dataset.kind === 'radio' ? v === inp.dataset.on : !!v && v !== 'Off');
      else if (inp.tagName === 'SELECT') { const vals = Array.isArray(v) ? v : [v]; for (const o of inp.options) o.selected = vals.includes(o.value); }
      else if (document.activeElement !== inp) inp.value = v ?? '';
      markEmpty(sl);
    }
  }
  /** All form fields seen so far: [{key, name, type, value, options, page, required, readOnly, multiLine}] */
  async function allFields() {
    const d = A.doc(); const out = new Map();
    for (const pe of d.pages) {
      if (pe.blank) continue; const S = A.source(pe.src); if (!S) continue;
      for (const w of await E.widgets(S, pe.i)) {
        const key = pe.src + '|' + w.fieldName; const k = d.pages.indexOf(pe);
        const type = w.fieldType === 'Tx' ? 'text' : w.fieldType === 'Ch' ? 'choice' : w.radioButton ? 'radio' : w.checkBox ? 'checkbox' : 'other';
        const f0 = out.get(key) || { key, name: w.fieldName, label: w.alternativeText || '', type, value: A.field(key) ?? w.fieldValue ?? (type === 'checkbox' ? false : ''), options: type === 'radio' ? [] : (w.options || []).map((o) => o.displayValue ?? o.exportValue), page: k, required: !!w.required, readOnly: !!w.readOnly, multiLine: !!w.multiLine };
        if (type === 'radio' && w.buttonValue && !f0.options.includes(w.buttonValue)) f0.options.push(w.buttonValue);
        if (type === 'checkbox') f0.on = w.exportValue || 'Yes';
        out.set(key, f0);
      }
    }
    return [...out.values()];
  }

  /* ---------------- Markups ---------------- */
  const marksOn = (id) => A.doc().marks.filter((m) => m.page === id);
  function drawMarks(sl) {
    const d = A.doc(); if (!d) return; const s = scale();
    const ms = marksOn(sl.id).filter((m) => m.id !== editing?.id); const selIds = new Set(A.selected());
    let extra = '';
    if (find) for (const [k, r] of (find.byPage.get(sl.id) || []).entries()) extra += `<rect class="pv-find${find.cur?.page === sl.id && find.cur.k === k ? ' cur' : ''}" x="${r[0] - 1}" y="${r[1] - 1}" width="${r[2] + 2}" height="${r[3] + 2}" rx="1.5"/>`;
    if (preview?.page === sl.id) extra += preview.svg;
    extra += K.overlaySVG(d, sl.index, d.pages.length, sl.w, sl.h, sl.R);
    extra += K.selectionSVG(ms.filter((m) => selIds.has(m.id)), s);
    const svgs = K.pageSVGs(ms, sl.w, sl.h, s, { url: A.url, extra });
    sl.hlBox.innerHTML = svgs.hl; sl.mkBox.innerHTML = svgs.marks;
  }
  function drawAllMarks(ids) { for (const sl of slots.values()) if (!ids || ids.includes(sl.id)) drawMarks(sl); }

  /* ---------------- Coordinates ---------------- */
  const slotAt = (target) => { const p = target.closest?.('.pv-page'); return p ? slots.get(p.dataset.id) : null; };
  function toUV(sl, cx, cy) { const b = sl.el.getBoundingClientRect(); return M.screenToUV(sl.R, sl.w, sl.h, scale(), cx - b.left, cy - b.top); }
  function slotUnder(cx, cy) { for (const sl of slots.values()) { const b = sl.el.getBoundingClientRect(); if (cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom) return sl; } return null; }

  /** The current text selection as page rectangles (one list per page) and its text. */
  function selectionInfo() {
    const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0); if (!pagesEl.contains(range.commonAncestorContainer)) return null;
    const byPage = new Map(); const s = scale();
    const walker = document.createTreeWalker(range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
    for (let n = walker.currentNode.nodeType === 3 ? walker.currentNode : walker.nextNode(); n; n = walker.nextNode()) {
      if (!range.intersectsNode(n) || !n.parentElement?.closest('.textLayer')) continue;
      const sl = slotAt(n.parentElement); if (!sl) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      if (n === range.startContainer) r.setStart(n, range.startOffset); if (n === range.endContainer) r.setEnd(n, range.endOffset);
      const b = sl.el.getBoundingClientRect();
      for (const cr of r.getClientRects()) { if (cr.width < 0.5 || cr.height < 0.5) continue; const list = byPage.get(sl.id) || []; list.push(M.screenRectToUV(sl.R, sl.w, sl.h, s, { left: cr.left - b.left, top: cr.top - b.top, width: cr.width, height: cr.height })); byPage.set(sl.id, list); }
    }
    if (!byPage.size) return null;
    return { text: sel.toString().replace(/\s+\n/g, '\n').trim(), pages: [...byPage].map(([page, rs]) => ({ page, rects: M.mergeLineRects(rs) })) };
  }
  /** Exact page rectangles for text at [start, end) of the page's plain text (from the engine). */
  async function textRects(pageId, start, end) {
    const sl = await ensureText(pageId); if (!sl) return [];
    const T = await E.text(A.source(sl.src), sl.i); const s = scale(); const b = sl.el.getBoundingClientRect(); const rects = [];
    T.items.forEach((x, k) => {
      const a = Math.max(start, x.start), z = Math.min(end, x.start + x.it.str.length); if (z <= a) return;
      const div = sl.textDivs?.[k]; const node = div?.firstChild;
      if (node?.nodeType === 3 && node.length >= z - x.start) {
        const r = document.createRange(); r.setStart(node, a - x.start); r.setEnd(node, z - x.start);
        for (const cr of r.getClientRects()) if (cr.width > 0.3) rects.push(M.screenRectToUV(sl.R, sl.w, sl.h, s, { left: cr.left - b.left, top: cr.top - b.top, width: cr.width, height: cr.height }));
      } else { // estimate from the item's position
        const t = x.it.transform, fh = Math.hypot(t[2], t[3]) || x.it.height || 10, len = x.it.str.length || 1, [x0, , , y1] = sl.view;
        rects.push({ x: t[4] - x0 + x.it.width * (a - x.start) / len, y: y1 - t[5] - fh * 0.85, w: x.it.width * (z - a) / len, h: fh * 1.1 });
      }
    });
    return M.mergeLineRects(rects);
  }

  /* ---------------- Pointer tools ---------------- */
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; const sl = slotAt(e.target);
    if (e.target.closest('.pv-field, .pv-link, .pv-edit, .pv-notepop')) return;
    if (editing && !e.target.closest('.pv-edit')) finishEdit();
    const tool = A.tool();
    if (A.placing()) { if (sl) { e.preventDefault(); const [u, v] = toUV(sl, e.clientX, e.clientY); A.place(sl.id, u, v); } return; }
    if (tool === 'hand' || (e.button === 0 && e.altKey && !sl)) { startPan(e); return; }
    if (!sl) { if (tool === 'select' && !e.shiftKey) A.select([]); return; }
    const [u, v] = toUV(sl, e.clientX, e.clientY);
    const hd = e.target.closest('.pv-handle'); if (hd) { e.preventDefault(); startResize(e, sl, hd.dataset.handle); return; }
    if (tool === 'select') return selectDown(e, sl, u, v);
    if (TEXT_TOOLS.has(tool)) return textToolDown(e, sl, u, v, tool);
    e.preventDefault(); el.focus({ preventScroll: true });
    if (CLICK_TOOLS.has(tool)) return clickTool(sl, u, v, tool);
    drawTool(e, sl, u, v, tool);
  });
  function hitAt(sl, u, v) {
    const ms = marksOn(sl.id).reverse(); const tol = 4 / scale();
    return ms.find((m) => !M.TEXT_MARKUPS.includes(m.type) && m.type !== 'redact' && M.hitMark(m, u, v, tol)) || ms.find((m) => M.hitMark(m, u, v, tol));
  }
  function selectDown(e, sl, u, v) {
    const hit = hitAt(sl, u, v); const sel = A.selected();
    const soft = hit && (M.TEXT_MARKUPS.includes(hit.type) || hit.type === 'redact');
    if (hit && !soft) {
      e.preventDefault(); getSelection()?.removeAllRanges(); el.focus({ preventScroll: true });
      if (e.shiftKey) { A.select(sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id]); return; }
      if (!sel.includes(hit.id)) A.select([hit.id]);
      return startMove(e, sl, hit);
    }
    const sx = e.clientX, sy = e.clientY;
    const up = (ev) => { window.removeEventListener('pointerup', up, true); const moved = Math.hypot(ev.clientX - sx, ev.clientY - sy) > 3; if (moved || selectionInfo()) return; if (hit) A.select(e.shiftKey ? [...new Set([...sel, hit.id])] : [hit.id]); else if (!e.shiftKey) A.select([]); };
    window.addEventListener('pointerup', up, true);
  }
  function startMove(e, sl, hit) {
    const ids = A.selected().includes(hit.id) ? A.selected() : [hit.id];
    const ms = () => A.doc().marks.filter((m) => ids.includes(m.id) && m.page === sl.id);
    const [u0, v0] = toUV(sl, e.clientX, e.clientY); let last = [u0, v0], began = false;
    const move = (ev) => {
      const [u, v] = toUV(sl, ev.clientX, ev.clientY);
      if (!began) { if (Math.hypot(u - u0, v - v0) * scale() < 3) return; began = true; A.commit('Move', () => {}, []); }
      const dx = u - last[0], dy = v - last[1]; last = [u, v];
      for (const m of ms()) M.moveMark(m, dx, dy); drawMarks(sl);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (began) A.commit(null, () => {}, [sl.id]); else if (e.detail >= 2) dbl(sl, hit); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function dbl(sl, m) { if (m.type === 'text') startEdit(m); else if (m.type === 'note' || m.note != null) A.editNote(m); }
  el.addEventListener('dblclick', (e) => { const sl = slotAt(e.target); if (!sl || A.tool() !== 'select') return; const [u, v] = toUV(sl, e.clientX, e.clientY); const m = hitAt(sl, u, v); if (m && (m.type === 'note' || (M.TEXT_MARKUPS.includes(m.type) && !selectionInfo()))) { getSelection()?.removeAllRanges(); A.editNote(m); } });
  function startResize(e, sl, k) {
    const [id] = A.selected(); const m0 = A.doc().marks.find((x) => x.id === id); if (!m0) return;
    const b0 = M.markBox(m0); const keep = ['image', 'stamp', 'check', 'cross', 'dot'].includes(m0.type) || (m0.type === 'ink' && e.shiftKey); let began = false;
    const move = (ev) => {
      const [u, v] = toUV(sl, ev.clientX, ev.clientY); const m = A.doc().marks.find((x) => x.id === id); if (!m) return;
      if (!began) { began = true; A.commit('Resize', () => {}, []); }
      if (k === 'p1' || k === 'p2') { let x = u, y = v; if (ev.shiftKey) { const ox = k === 'p1' ? m.x2 : m.x1, oy = k === 'p1' ? m.y2 : m.y1; const ang = Math.round(Math.atan2(y - oy, x - ox) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(x - ox, y - oy); x = ox + Math.cos(ang) * L; y = oy + Math.sin(ang) * L; } if (k === 'p1') { m.x1 = x; m.y1 = y; } else { m.x2 = x; m.y2 = y; } drawMarks(sl); return; }
      let x1 = b0.x, y1 = b0.y, x2 = b0.x + b0.w, y2 = b0.y + b0.h;
      if (k.includes('w')) x1 = Math.min(u, x2 - 4); if (k.includes('e')) x2 = Math.max(u, x1 + 4); if (k.includes('n')) y1 = Math.min(v, y2 - 4); if (k.includes('s')) y2 = Math.max(v, y1 + 4);
      if ((keep !== ev.shiftKey) && k.length === 2) { const r = b0.w / b0.h; const W = x2 - x1, H = y2 - y1; if (W / H > r) { const nw = H * r; if (k.includes('w')) x1 = x2 - nw; else x2 = x1 + nw; } else { const nh = W / r; if (k.includes('n')) y1 = y2 - nh; else y2 = y1 + nh; } }
      const nb = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
      if (m.type === 'text') { m.x = nb.x; m.w = nb.w; m.h = K.textHeight(m); } else M.fitMark(m, M.markBox(m), nb);
      drawMarks(sl);
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (began) A.commit(null, () => {}, [sl.id]); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function startPan(e) {
    e.preventDefault(); const sx = e.clientX, sy = e.clientY, st = el.scrollTop, sl0 = el.scrollLeft; el.classList.add('panning');
    const move = (ev) => { el.scrollTop = st - (ev.clientY - sy); el.scrollLeft = sl0 - (ev.clientX - sx); };
    const up = () => { el.classList.remove('panning'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function textToolDown(e, sl, u0, v0, tool) {
    const sx = e.clientX, sy = e.clientY;
    const move = (ev) => {
      if (!(tool === 'highlight' || tool === 'redact') || selectionInfo()) { if (preview) { preview = null; drawMarks(sl); } return; }
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      const [u, v] = toUV(sl, ev.clientX, ev.clientY); const r = { x: Math.min(u, u0), y: Math.min(v, v0), w: Math.abs(u - u0), h: Math.abs(v - v0) };
      preview = { page: sl.id, r, svg: `<rect class="pv-preview" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>` }; drawMarks(sl);
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true);
      const info = selectionInfo(); const st = A.style(tool);
      if (info) { getSelection().removeAllRanges(); for (const p of info.pages) A.add({ type: tool, page: p.page, rects: p.rects, color: st.color, opacity: st.opacity, text: info.text }); }
      else if (preview && preview.r.w > 3 && preview.r.h > 3) { const r = preview.r; A.add({ type: tool, page: sl.id, rects: [[r.x, r.y, r.w, r.h]], color: st.color, opacity: st.opacity, text: '' }); }
      if (preview) { preview = null; drawMarks(sl); }
    };
    window.addEventListener('pointermove', move, true); window.addEventListener('pointerup', up, true);
  }
  function clickTool(sl, u, v, tool) {
    const st = A.style(tool); const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    let m;
    if (tool === 'text' || tool === 'date') { const size = st.size || 12; const txt = tool === 'date' ? today : ''; m = { type: 'text', page: sl.id, x: u - 2, y: v - size * 0.75, w: tool === 'date' ? K.measure(txt, size, st.font, st.bold) + 8 : 180, text: txt, size, font: st.font || 'sans', bold: !!st.bold, color: st.color || '#111111', align: 'left' }; m.h = K.textHeight(m); }
    else if (tool === 'note') m = { type: 'note', page: sl.id, x: u - 10, y: v - 10, w: 20, h: 20, color: st.color || '#ffd84d', note: '' };
    else if (tool === 'stamp') { const H = 34, sub = st.withDate ? `${st.name ? st.name + ' · ' : ''}${today}` : ''; const W = K.stampWidth(st.kind || 'approved', H, sub); m = { type: 'stamp', page: sl.id, kind: st.kind || 'approved', sub, x: u - W / 2, y: v - H / 2, w: W, h: H, color: (M.STAMPS[st.kind] || [])[1] }; }
    else { const S = st.size || 14; m = { type: tool, page: sl.id, x: u - S / 2, y: v - S / 2, w: S, h: S, color: st.color || '#111111' }; }
    const made = A.add(m); if (tool === 'text') setTimeout(() => startEdit(made, true), 0); if (tool === 'note') setTimeout(() => A.editNote(made, true), 0);
  }
  function drawTool(e, sl, u0, v0, tool) {
    const st = A.style(tool); const pts = [[u0, v0]]; let last = [u0, v0];
    try { el.setPointerCapture(e.pointerId); } catch { }
    const shape = (u, v) => {
      if (tool === 'pen' || tool === 'marker') return { type: 'ink', paths: [pts], color: st.color, width: st.width, opacity: st.opacity, marker: tool === 'marker' || undefined };
      if (tool === 'line' || tool === 'arrow') { let x = u, y = v; if (e.shiftKey || shiftDown) { const ang = Math.round(Math.atan2(v - v0, u - u0) / (Math.PI / 4)) * Math.PI / 4, L = Math.hypot(u - u0, v - v0); x = u0 + Math.cos(ang) * L; y = v0 + Math.sin(ang) * L; } return { type: tool, x1: u0, y1: v0, x2: x, y2: y, color: st.color, width: st.width, opacity: st.opacity }; }
      let w = u - u0, hh = v - v0; if (shiftDown) { const m = Math.max(Math.abs(w), Math.abs(hh)); w = Math.sign(w || 1) * m; hh = Math.sign(hh || 1) * m; }
      return { type: tool, x: Math.min(u0, u0 + w), y: Math.min(v0, v0 + hh), w: Math.abs(w), h: Math.abs(hh), color: st.color, fill: st.fill || null, width: st.width, opacity: st.opacity };
    };
    let shiftDown = e.shiftKey;
    const move = (ev) => {
      shiftDown = ev.shiftKey; const [u, v] = toUV(sl, ev.clientX, ev.clientY);
      if (tool === 'pen' || tool === 'marker') { if (Math.hypot(u - last[0], v - last[1]) * scale() < 1.5) return; pts.push([u, v]); last = [u, v]; }
      const m = { id: 'preview', ...shape(u, v) }; preview = { page: sl.id, svg: (tool === 'marker' ? '' : '') + K.markSVG(m), m }; drawMarks(sl);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const [u, v] = toUV(sl, ev.clientX, ev.clientY); preview = null;
      let m = shape(u, v);
      if (m.type === 'ink') { if (pts.length === 1) pts.push([u0 + 0.01, v0]); m.paths = [M.round2(M.simplify(pts, 0.3 / Math.max(0.5, zoom)))]; }
      else if (m.x1 != null) { if (Math.hypot(m.x2 - m.x1, m.y2 - m.y1) < 3) { m.x2 = m.x1 + 90; m.y2 = m.y1; } }
      else if (m.w < 3 && m.h < 3) { m.w = tool === 'ellipse' ? 80 : 100; m.h = tool === 'ellipse' ? 80 : 60; m.x = u0 - m.w / 2; m.y = v0 - m.h / 2; }
      A.add({ page: sl.id, ...m }); drawMarks(sl);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }

  /* ---------------- Editing text boxes in place ---------------- */
  function startEdit(m, fresh = false) {
    const sl = slots.get(m.page); if (!sl) return; finishEdit(); editing = { id: m.id, fresh };
    const ta = h('textarea.pv-edit', { spellcheck: true, value: m.text || '', placeholder: 'Type here', style: { left: m.x + 'px', top: m.y + 'px', width: m.w + 'px', minHeight: K.textHeight(m) + 'px', font: `${m.bold ? 'bold ' : ''}${m.size || 12}px ${M.fontCSS(m.font).replace(/^bold /, '')}`, color: m.color || '#111', textAlign: m.align || 'left', lineHeight: '1.2', background: m.bg || 'rgba(255,255,255,.6)' } });
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };
    let began = false;
    ta.addEventListener('input', () => { const mk = A.doc().marks.find((x) => x.id === m.id); if (!mk) return; if (!began) { began = true; A.commit('Type', () => {}, []); } mk.text = ta.value; mk.h = K.textHeight(mk); grow(); });
    ta.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Escape') { ev.preventDefault(); finishEdit(); el.focus({ preventScroll: true }); } });
    ta.addEventListener('blur', () => setTimeout(() => { if (editing?.id === m.id && document.activeElement !== ta) finishEdit(); }, 0));
    sl.unit.append(ta); editing.ta = ta; drawMarks(sl); grow(); ta.focus(); if (!fresh) ta.select();
  }
  function finishEdit() {
    if (!editing) return; const { id, ta } = editing; editing = null; ta?.remove();
    const mk = A.doc().marks.find((x) => x.id === id);
    if (mk && !mk.text?.trim()) A.commit(null, () => { const d = A.doc(); d.marks = d.marks.filter((x) => x.id !== id); }, [mk.page]);
    else if (mk) A.commit(null, () => {}, [mk.page]);
  }

  /* ---------------- Placing pictures (signatures, images) ---------------- */
  el.addEventListener('pointermove', (e) => {
    const p = A.placing(); if (!p) { ghost.style.display = 'none'; return; }
    const sl = slotAt(e.target); if (!sl) { ghost.style.display = 'none'; return; }
    const s = scale(); ghost.innerHTML = p.svg; Object.assign(ghost.style, { display: 'block', width: p.w * s + 'px', height: p.h * s + 'px', left: e.clientX - p.w * s / 2 + 'px', top: e.clientY - p.h * s / 2 + 'px' });
  });
  el.addEventListener('pointerleave', () => { ghost.style.display = 'none'; });
  // A move cursor over markups you can pick up with the Select tool.
  el.addEventListener('pointermove', rafThrottle((e) => {
    if (A.tool() !== 'select' || e.buttons || A.placing()) { if (el.dataset.hover) delete el.dataset.hover; return; }
    const sl = slotAt(e.target); let over = '';
    if (sl && !e.target.closest('.pv-field, .pv-link, .pv-edit')) { if (e.target.closest('.pv-handle')) over = ''; else { const [u, v] = toUV(sl, e.clientX, e.clientY); const m = hitAt(sl, u, v); if (m) over = M.TEXT_MARKUPS.includes(m.type) || m.type === 'redact' ? 'soft' : 'mark'; } }
    if (over) el.dataset.hover = over; else delete el.dataset.hover;
  }));

  /* ---------------- Context menu, zoom with Ctrl+wheel, page tracking ---------------- */
  el.addEventListener('contextmenu', (e) => {
    const sl = slotAt(e.target); if (e.target.closest('.pv-field, .pv-edit')) return;
    const info = { sel: selectionInfo(), page: sl?.id, index: sl?.index };
    if (sl) { const [u, v] = toUV(sl, e.clientX, e.clientY); info.u = u; info.v = v; info.mark = hitAt(sl, u, v); }
    A.context(e, info);
  });
  el.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0022)), e.clientX, e.clientY);
  }, { passive: false });
  el.addEventListener('scroll', () => { schedule(); });
  function trackPage() {
    const r = el.getBoundingClientRect(); const line = r.top + Math.min(r.height * 0.35, 260); let best = current;
    for (const sl of slots.values()) { const b = sl.el.getBoundingClientRect(); if (b.top - GAP / 2 <= line && b.bottom + GAP / 2 >= line) { best = sl.index; break; } }
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2 && slots.size) best = slots.size - 1;
    if (best !== current) { current = best; A.onPage(current); }
  }
  const relayoutSoon = debounce(() => { drawAllMarks(); schedule(); }, 120);
  function setZoom(z, cx, cy) {
    const a = anchorOf(cy, cx); zoom = clamp(z, 0.1, 8); fitMode = null;
    layoutSizesOnly(); restoreAnchor(a); relayoutSoon(); A.onZoom?.(zoom);
  }
  /** Fast path while zooming: resize pages now, re-render and redraw shortly after. */
  function layoutSizesOnly() {
    const s = scale();
    for (const sl of slots.values()) {
      const [W, H] = M.screenSize(sl.R, sl.w, sl.h, s);
      Object.assign(sl.el.style, { width: W + 'px', height: H + 'px' }); sl.el.style.setProperty('--scale-factor', s); sl.el.style.setProperty('--total-scale-factor', s);
      for (const L of [sl.layer, sl.hlLayer]) Object.assign(L.style, { width: sl.w * s + 'px', height: sl.h * s + 'px', transform: M.layerMatrix(sl.R, sl.w, sl.h, s) }); sl.unit.style.transform = `scale(${s})`;
      for (const svg of sl.el.querySelectorAll('.pv-svg > svg')) { svg.setAttribute('width', sl.w * s); svg.setAttribute('height', sl.h * s); }
    }
  }

  function scrollToPage(k, { v = null, smooth = false, center = false } = {}) {
    const d = A.doc(); const pe = d?.pages[clamp(k, 0, d.pages.length - 1)]; const sl = pe && slots.get(pe.id); if (!sl) return;
    let top = sl.el.offsetTop - 12;
    if (v != null) { const [, sy] = M.uvToScreen(sl.R, sl.w, sl.h, scale(), 0, v); top = sl.el.offsetTop + sy - (center ? el.clientHeight / 2 : 60); }
    el.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' }); current = sl.index; A.onPage(current); schedule();
  }

  return {
    el, layout, drawMarks: (ids) => drawAllMarks(ids), schedule, scrollToPage, selectionInfo, textRects, ensureText, syncField, syncAll, allFields, startEdit, finishEdit,
    get zoom() { return zoom; }, get fitMode() { return fitMode; }, get current() { return current; },
    setZoom, fit(mode) { fitMode = mode; fitZoom(); layout(); A.onZoom?.(zoom); }, refit() { if (fitMode) fitZoom(); },
    setFind(f) { find = f; drawAllMarks(); },
    invalidate(ids) { for (const sl of slots.values()) if (!ids || ids.includes(sl.id)) { sl.key = ''; } schedule(); }, slot: (id) => slots.get(id), slotAtPoint: slotUnder, toUV,
    pageCanvas: (id) => slots.get(id)?.canvas, isEditing: () => !!editing,
    reset() { for (const sl of slots.values()) { sl.task?.cancel(); sl.el.remove(); } slots.clear(); editing = null; find = null; preview = null; el.scrollTop = 0; },
    destroy() { ghost.remove(); },
  };
}
