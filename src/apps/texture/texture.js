// Enterprise Texture: paint 3D models. Open a model (or a practice one), and its maps are baked on this device:
// shadows in the creases, worn edges, thickness. Then build the look in layers: materials and smart materials
// that wear at the edges and collect dirt in the corners by themselves, masks from the model's shape, and brush
// strokes painted right on the model or on its flat texture. Export the maps for games, film and 3D, or send the
// textured model to the other apps. Everything runs here; nothing is uploaded.
import { h, clear, injectCSS, debounce, isTyping, pickFiles } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, confirmDialog, toast, segmented, select as uiSelect, slider, popover, ask } from '../../core/ui.js';
import { JsonHistory } from '../../core/history.js';
import { device } from '../../core/device.js';
import { CSS } from './tex-css.js';
import { createView, VIEW_CHANNELS, LIGHTS, LOOKS } from './tex-view.js';
import { Session } from './tex-session.js';
import { defaultBrush } from './tex-paint.js';
import { blankDoc, cleanDoc, newJob, newLayer, findLayer, allLayers, cloneLayer, paintAssets, SAMPLES, cleanMask } from './tex-doc.js';
import { MATERIALS, MATERIAL_GROUPS, materialById } from './tex-materials.js';
import { paintLayer, filterLayer, generator } from './tex-library.js';
import { createSide } from './tex-panels.js';
import { Thumbs, createShelf } from './tex-shelf.js';
import { GUIDE, tools as aiToolsFor, contextOf, describeMaterial, materialFromPhoto, generateTexture } from './tex-ai.js';

const TOOLS = [
  { id: 'navigate', label: 'Move the view', icon: 'hand', key: 'V', hint: 'Turn, move and zoom the view with the left button' },
  { id: 'brush', label: 'Brush', icon: 'paintbrush', key: 'B', hint: 'Paint on the model or the flat texture' },
  { id: 'eraser', label: 'Eraser', icon: 'eraser', key: 'E', hint: 'Take paint away' },
  { id: 'fill', label: 'Fill a piece', icon: 'paint-bucket', key: 'G', hint: 'Fill a whole piece, part or the set in one click' },
  { id: 'picker', label: 'Pick a color', icon: 'pipette', key: 'I', hint: 'Take the color, roughness and metal under the pointer for the brush' },
];
const BRUSH_KEY = 'enterprise.texture.brush.v1';
const safeName = (s) => String(s || 'Texture').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Texture';
const baseName = (n) => String(n || 'Model').replace(/\.[a-z0-9]+$/i, '').slice(0, 60) || 'Model';
const ago = (t) => { const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago'; return new Date(t).toLocaleDateString(); };
function loadBrush() {
  const d = defaultBrush(); try { const b = JSON.parse(localStorage.getItem(BRUSH_KEY) || 'null'); if (b && typeof b === 'object') return { ...d, ...b, values: { ...d.values, ...(b.values || {}) }, chans: { ...d.chans, ...(b.chans || {}) } }; } catch { /* default brush */ }
  return d;
}

export default async function create(ctx) {
  injectCSS('texture', CSS);
  const { project, shell } = ctx;
  let doc = project.data('texture', blankDoc); cleanDoc(doc);
  let job = null, sel = null, maskEdit = false, tool = 'brush', fillBy = 'piece', spaceDown = false, partsPick = null;
  let view = null, session = null, thumbs = null, shelf = null, viewFailed = false, opening = null;
  let brush = loadBrush();

  const saveSoon = debounce(() => project.touch('texture'), 1200);
  const touch = () => { if (job) job.updated = Date.now(); saveSoon(); };
  const history = new JsonHistory(() => (job ? { sets: job.sets, set: job.set, layer: sel, symmetry: job.symmetry } : null), (d) => restore(d), { limit: 200, onChange: () => updateUndo() });

  /* ============================== layout ============================== */
  const el = h('div.tex'); el.tabIndex = -1;
  const start = h('div.texs'); const work = h('div.tex-work', { style: { display: 'none' } });
  const bar = h('div.tex-bar'); const main = h('div.tex-main');
  const toolsEl = h('div.tex-tools', { role: 'toolbar', 'aria-label': 'Tools', 'aria-orientation': 'vertical' });
  const host = h('div.tex-host');
  const hud = h('div.tex-hud'); const bakeEl = h('div.tex-bake', h('span'), h('i', h('b')));
  const failEl = h('div.tex-fail', h('div', h('h3', 'The 3D view can’t start here'), h('p', 'This device’s graphics don’t allow 3D drawing in the app right now. Updating the graphics driver, or restarting the app, usually fixes it.')));
  const helpEl = h('div.tex-help');
  const viewWrap = h('div.tex-viewwrap', host, hud, bakeEl, failEl, helpEl);
  const center = h('div.tex-center', viewWrap);
  const A = makeApi();
  const side = createSide(A);
  main.append(toolsEl, center, side.el); work.append(bar, main); el.append(start, work);

  /* ---------------- top bar ---------------- */
  const titleIn = h('input.tex-title', { spellcheck: false, title: 'Name (click to rename)', 'aria-label': 'Texture name' });
  titleIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleIn.value = job?.name || ''; titleIn.blur(); } });
  titleIn.addEventListener('change', () => { const v = titleIn.value.trim().slice(0, 80); if (job && v) { job.name = v; touch(); } else titleIn.value = job?.name || ''; });
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => history.undo(), { cls: 'tex-wide' }), redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo(), { cls: 'tex-wide' }); // phones: in the app bar
  const splitSeg = segmented({ options: [{ value: '3d', icon: 'box', title: '3D model only (1)' }, { value: 'both', icon: 'columns-2', title: 'Model and flat texture side by side (2)' }, { value: '2d', icon: 'image', title: 'Flat texture only (3)' }], value: 'both', onChange: (v) => setSplit(v) });
  const chanSel = uiSelect({ options: VIEW_CHANNELS.map((c) => ({ value: c.id, label: c.label })), value: 'material', title: 'What the view shows', onChange: (v) => setChannel(v) });
  const lightBtn = button({ icon: 'sun', label: 'Lighting', size: 'sm', cls: 'tex-lbl', onClick: () => dropdown(lightBtn, lightMenu(), { minWidth: 240 }) });
  const statusEl = h('span.tex-status');
  const aiBtn = button({ icon: 'wand-sparkles', label: 'AI materials', title: 'Describe a material, or make one from a photo or with the image AI', size: 'sm', cls: 'tex-lbl', onClick: () => dropdown(aiBtn, aiMenu(), { minWidth: 280 }) });
  const exportBtn = button({ icon: 'download', label: 'Export', size: 'sm', variant: 'primary', cls: 'tex-lbl', onClick: () => dropdown(exportBtn, exportMenu(), { minWidth: 290, alignRight: true }) });
  const shelfBtn = iconBtn('panel-bottom', 'Shelf of materials', () => togglePanel('shelf'), { cls: 'tex-wide' }), sideBtn = iconBtn('panel-right', 'Layers panel', () => togglePanel('side'), { cls: 'tex-wide' }); // phones: drawers
  bar.append(iconBtn('layout-grid', 'All textures and models', () => showStart()), titleIn, undoBtn, redoBtn, h('span', { style: { width: '6px' } }), splitSeg, chanSel, lightBtn, h('span.spacer'), statusEl, aiBtn, exportBtn, shelfBtn, sideBtn);
  // a phone on its side has no height to spare: there the shelf and the layers panel slide in from the app bar too
  function fitPanels() {
    for (const p of [side.el, shelf?.el]) if (p) { if (device.short) p.dataset.drawerMedium = ''; else delete p.dataset.drawerMedium; }
    shell.refreshPanels?.();
  }
  device.onChange(() => fitPanels());
  function togglePanel(which) { const k = `enterprise.texture.${which}`; localStorage.setItem(k, localStorage.getItem(k) === 'off' ? 'on' : 'off'); applyPanels(); }
  function applyPanels() {
    side.el.classList.toggle('off', localStorage.getItem('enterprise.texture.side') === 'off'); shelf?.el.classList.toggle('off', localStorage.getItem('enterprise.texture.shelf') === 'off');
    sideBtn.classList.toggle('active', !side.el.classList.contains('off')); shelfBtn.classList.toggle('active', !!shelf && !shelf.el.classList.contains('off'));
  }
  function updateUndo() { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; }
  let statusText = ''; const setStatus = (t) => { statusText = t || ''; statusEl.textContent = statusText; };

  /* ---------------- tools ---------------- */
  const swatch = h('button.tex-swatch', { type: 'button', title: 'Brush color: click to change' });
  const swatchIn = h('input', { type: 'color', style: { position: 'absolute', opacity: '0', pointerEvents: 'none', width: '1px', height: '1px' } });
  swatch.addEventListener('click', () => { swatchIn.value = brush.values.color; swatchIn.click(); });
  swatchIn.addEventListener('input', () => { setBrush({ values: { ...brush.values, color: swatchIn.value } }); side.render(); });
  function renderTools() {
    clear(toolsEl);
    for (const t of TOOLS) {
      const b = h('button', { type: 'button', class: 'tex-tool' + (tool === t.id ? ' active' : ''), title: `${t.label} (${t.key}): ${t.hint}`, 'aria-pressed': String(tool === t.id), 'aria-label': t.label }, icon(t.icon, 18), h('kbd', t.key));
      b.addEventListener('click', () => setTool(t.id)); toolsEl.appendChild(b);
    }
    toolsEl.append(h('hr'));
    const mir = h('button', { type: 'button', class: 'tex-tool' + (job?.symmetry?.axis ? ' active' : ''), title: `Mirror painting (X): ${job?.symmetry?.axis ? 'on, across ' + job.symmetry.axis.toUpperCase() : 'off'}` }, icon('flip-horizontal-2', 18));
    mir.addEventListener('click', () => { if (!job) return; job.symmetry.axis = job.symmetry.axis ? null : 'x'; touch(); renderTools(); side.render(); renderHud(); });
    const frameB = h('button', { type: 'button', class: 'tex-tool', title: 'Frame the model (F)' }, icon('focus', 18)); frameB.addEventListener('click', () => { view?.frame(); view?.frameFlat(); });
    toolsEl.append(mir, frameB, swatch, swatchIn);
    swatch.style.background = brush.values.color;
  }
  function setTool(t) {
    if (!TOOLS.some((x) => x.id === t)) return; tool = t; stopPartsPick(false);
    renderTools(); side.render(); renderHud(); updateCursorClass(); if (t !== 'brush' && t !== 'eraser') view?.hideCursor();
  }
  function updateCursorClass() {
    const t = effectiveTool(); viewWrap.classList.toggle('painting', t === 'brush' || t === 'eraser'); viewWrap.classList.toggle('picking', t === 'picker' || t === 'pick'); viewWrap.classList.toggle('filling', t === 'fill');
    helpEl.textContent = '';
    if (device.touch) helpEl.append(h('div', t === 'navigate' ? 'One finger: turn (3D) or move (flat) · Pinch: zoom' : 'Two fingers: turn and zoom · Three fingers: move'));
    else helpEl.append(h('div', t === 'navigate' ? 'Drag: turn (3D) or move (flat) · Wheel: zoom' : 'Alt + drag or right drag: turn · Middle drag: move · Wheel: zoom'), h('div', 'Shift + right drag: turn the light · [ ]: brush size'));
  }
  const effectiveTool = () => (spaceDown ? 'navigate' : partsPick ? 'pick' : tool);
  function setBrush(patch) { brush = { ...brush, ...patch }; try { localStorage.setItem(BRUSH_KEY, JSON.stringify(brush)); } catch { /* full */ } swatch.style.background = brush.values.color; }

  /* ============================== the view ============================== */
  function ensureView() {
    if (view || viewFailed) return view;
    try {
      view = createView(host, { onTool, onHover, onLeave: () => view?.hideCursor(), onCamera: () => saveCamSoon(), getTool: effectiveTool, onContextLost: () => failEl.classList.add('on') });
    } catch (err) { console.warn('Texture: no 3D view', err); viewFailed = true; failEl.classList.add('on'); return null; }
    session = new Session({ view, project, onStatus: (t) => setStatus(t), onProgress: bakeProgress, onComposed: () => {}, onSaved: () => saveSoon() });
    session.defaultSize = [512, 1024, 2048, 4096].includes(+localStorage.getItem('enterprise.texture.size')) ? +localStorage.getItem('enterprise.texture.size') : 2048; // new texture sets start at this size
    thumbs = new Thumbs(view.renderer);
    shelf = createShelf({ thumbs, onPick: (it) => pickShelf(it) }); center.append(shelf.el); applyPanels(); fitPanels();
    viewWrap.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/x-enterprise-texture')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    viewWrap.addEventListener('drop', (e) => { const d = e.dataTransfer.getData('text/x-enterprise-texture'); if (!d) return; e.preventDefault(); dropShelf(JSON.parse(d)); });
    return view;
  }
  const saveCamSoon = debounce(() => { if (job && view) { job.view.cam = view.getCamera(); saveSoon(); } }, 600);
  function bakeProgress(si, p) {
    if (!session || !job) return;
    const todo = session.sets.filter((S) => S.baked < 1);
    if (!todo.length) { bakeEl.classList.remove('on'); side.render(); return; }
    const S = todo[0]; bakeEl.classList.add('on'); bakeEl.firstChild.textContent = `Baking ${session.sets.length > 1 ? '“' + S.set.name + '”' : 'shadows and edges'}… ${Math.round(S.baked * 100)}%`;
    bakeEl.querySelector('b').style.width = Math.round(S.baked * 100) + '%';
    if (p >= 1) side.render();
  }

  /* ---------------- painting and the other tools ---------------- */
  let stroke = null;
  function paintTarget(erase) {
    const L = curLayer();
    if (maskEdit && L?.mask) return { id: L.id, mask: true };
    if (L?.kind === 'paint') return { id: L.id, mask: false };
    if (erase) { toast('Pick a paint layer or a mask to erase on.', { ms: 2600 }); return null; }
    const P = paintLayer(); addLayer(P); toast('Added a paint layer for your strokes.', { ms: 2200 });
    return { id: P.id, mask: false };
  }
  const strokeBrush = () => ({ ...brush, values: { ...brush.values }, chans: { ...brush.chans }, material: brush.material ? { ...brush.material, params: { ...brush.material.params } } : null });
  function pressureOf(ev) { if (ev.pointerType === 'pen') return ev.pressure > 0 ? ev.pressure : 0.01; return 1; }
  function feed(e) {
    const list = (e.getCoalescedEvents?.() || []).length ? e.getCoalescedEvents() : [e]; const r = view.canvas.getBoundingClientRect();
    for (const ev of list) {
      const x = ev.clientX - r.left, y = ev.clientY - r.top; const q = stroke.rect;
      if (stroke.pane === '3d') session.strokePoint(x - q.x, y - q.y, pressureOf(ev));
      else { const u = view.flat.cx + (x - q.x - q.w / 2) / view.flat.zoom, v = view.flat.cy - (y - q.y - q.h / 2) / view.flat.zoom; const size = session.sets[curSi()].st.size; session.strokePoint(u * size, v * size, pressureOf(ev)); }
    }
    view.showCursor(e.clientX - r.left, e.clientY - r.top, brush.size, { erase: stroke.erase, mask: maskEdit });
  }
  function onTool(phase, e, w) {
    if (!job || !session?.model) return;
    const t = effectiveTool();
    if (t === 'brush' || t === 'eraser') {
      const erase = t === 'eraser';
      if (phase === 'down') {
        if (!w || w.outside) return; const tgt = paintTarget(erase); if (!tgt) return;
        const live = session.beginStroke({ si: curSi(), layerId: tgt.id, mask: tgt.mask, erase, brush: strokeBrush(), space: w.pane, zoom: view.flat.zoom, mirror: job.symmetry.axis || null });
        if (!live) { toast('Choose what the brush paints (color, roughness…) in the brush settings.', { ms: 3200 }); return; }
        stroke = { pane: w.pane, rect: w.rect, erase }; feed(e);
      } else if (phase === 'move') { if (stroke) feed(e); }
      else if (phase === 'up') {
        if (!stroke) return; const er = stroke.erase; stroke = null;
        const rev = session.endStroke(() => history.checkpoint(er ? 'Erase' : maskEdit ? 'Paint the mask' : 'Paint stroke', { merge: false }));
        if (rev) { picturesSoon(); touch(); jobThumbSoon(); }
      } else if (phase === 'cancel') { stroke = null; session.cancelStroke(); }
      return;
    }
    if (phase === 'move' && t === 'picker' && w && !w.outside && e.buttons) { pickColor(w); return; }
    if (phase !== 'down' || !w || w.outside) return;
    if (t === 'fill') fillAt(w); else if (t === 'picker') pickColor(w); else if (t === 'pick') pickPart(w);
  }
  function onHover(e, w) {
    const t = effectiveTool();
    if ((t === 'brush' || t === 'eraser') && w && job) view.showCursor(w.x, w.y, brush.size, { erase: t === 'eraser', mask: maskEdit }); else view.hideCursor();
  }
  /** What is under a point of the view: { si, uv, island, part } (in the 2D view, of the set shown). */
  function probe(w) {
    if (w.pane === '3d') { const hit = session.hit(view.rayAt(w.ndc)); return hit ? { si: hit.si, uv: hit.uv, island: hit.island, part: hit.part } : null; }
    const si = curSi(); const S = session.sets[si]; if (!S?.st?.mesh) return null; const { u, v } = w.uv; if (u < 0 || u > 1 || v < 0 || v > 1) return null;
    const m0 = session.gpu.readAt(S.st.mesh.m0, u, v); if (!(m0[3] > 0.5)) return null; const m2 = session.gpu.readAt(S.st.mesh.m2, u, v);
    return { si, uv: { u, v }, island: Math.round(m2[2]), part: Math.round(m2[3]) };
  }
  function fillAt(w) {
    const which = fillBy === 'part' ? 1 : fillBy === 'set' ? 2 : 0; let id = 0;
    if (which < 2) {
      const p = probe(w); if (!p) return;
      if (p.si !== curSi()) { selectSet(p.si); toast(`That belongs to the texture set “${curSet().name}”. Click again to fill it.`, { ms: 3000 }); return; }
      id = which === 1 ? p.part : p.island;
    }
    const tgt = paintTarget(false); if (!tgt) return;
    const live = session.beginStroke({ si: curSi(), layerId: tgt.id, mask: tgt.mask, erase: false, brush: strokeBrush(), space: '2d', zoom: 1, mirror: null }); if (!live) return;
    session.strokePiece(id, which);
    const rev = session.endStroke(() => history.checkpoint('Fill', { merge: false })); if (rev) { picturesSoon(); touch(); jobThumbSoon(); }
  }
  let pickToast = 0;
  function pickColor(w) {
    const p = probe(w); if (!p) return; const v = session.sample(p.si, p.uv.u, p.uv.v); if (!v) return;
    setBrush({ values: { ...brush.values, color: v.color, rough: v.rough, metal: v.metal, height: Math.max(-1, Math.min(1, v.height)), emit: v.emit } });
    clearTimeout(pickToast); pickToast = setTimeout(() => side.render(), 120);
  }
  function pickPart(w) {
    const pp = partsPick; const x = pp && findLayer(curSet().layers, pp.layerId); const g = x?.layer.mask?.gens.find((q) => q.id === pp.genId); if (!g) { stopPartsPick(); return; }
    const p = probe(w); if (!p || p.si !== curSi()) return; const id = (g.params.by || 'part') === 'piece' ? p.island : p.part;
    edit('Pick a part', () => { const ids = Array.isArray(g.params.ids) ? g.params.ids.slice() : []; const i = ids.indexOf(id); if (i >= 0) ids.splice(i, 1); else if (ids.length < 32) ids.push(id); g.params.ids = ids; }, { merge: false, render: true });
  }
  function startPartsPick(layerId, genId) { partsPick = { layerId, genId }; select(layerId, { mask: false }); renderHud(); updateCursorClass(); view?.hideCursor(); }
  function stopPartsPick(re = true) { if (!partsPick) return; partsPick = null; if (re) { renderHud(); updateCursorClass(); side.render(); } }

  /* ---------------- the HUD over the view ---------------- */
  function renderHud() {
    clear(hud); if (!job) return;
    if (partsPick) { const done = h('button.tex-chip', { type: 'button' }, icon('check', 13), 'Done picking'); done.addEventListener('click', () => stopPartsPick()); hud.append(h('span.tex-chip.warn', icon('mouse-pointer-2', 13), 'Click parts of the model to add or remove them'), done); return; }
    const L = curLayer(); const t = tool;
    if (t === 'brush' || t === 'eraser' || t === 'fill') {
      const what = maskEdit && L?.mask ? `Mask of “${L.name}”` : L?.kind === 'paint' ? `“${L.name}”` : 'a new paint layer';
      hud.append(h('span.tex-chip', icon(t === 'eraser' ? 'eraser' : t === 'fill' ? 'paint-bucket' : 'paintbrush', 13), `${t === 'eraser' ? 'Erasing' : 'Painting'} on ${what}`));
    }
    if (job.symmetry?.axis && (t === 'brush' || t === 'eraser')) hud.append(h('span.tex-chip', icon('flip-horizontal-2', 13), `Mirror ${job.symmetry.axis.toUpperCase()}`));
    if (maskEdit && L?.mask) { const ex = h('button.tex-chip', { type: 'button', title: 'Stop painting the mask (Esc)' }, icon('x', 13), 'Leave the mask'); ex.addEventListener('click', () => select(L.id, { mask: false })); hud.append(ex); }
    if (session?.model && session.sets.length > 1) hud.append(h('span.tex-chip', icon('layers', 13), curSet().name));
  }

  /* ============================== the document ============================== */
  const curSet = () => (job ? job.sets.find((s) => s.id === job.set) || job.sets[0] : null);
  const curSi = () => Math.max(0, job ? job.sets.indexOf(curSet()) : 0);
  const curLayer = () => { const s = curSet(); return s && sel ? findLayer(s.layers, sel)?.layer || null : null; };
  /** Every change to the layers goes through here: one undo step, then the maps are made again. */
  function edit(label, fn, { merge = true, compose = true, render = false } = {}) {
    if (!job) return; history.checkpoint(label, { merge }); fn(); touch();
    if (compose) session?.invalidate(curSi());
    if (render) { side.render(); renderHud(); }
    jobThumbSoon();
  }
  function select(id, { mask = false } = {}) {
    sel = id; if (job) job.layer = id; const L = curLayer(); maskEdit = !!(mask && L?.mask);
    session?.setMaskLayer(maskEdit ? id : null);
    if (maskEdit) setChannel('mask', true); else if (view?.channel === 'mask') setChannel(job?.view.prevChannel || 'material', true);
    side.render(); renderHud();
  }
  function selectSet(i) {
    const s = job?.sets[i]; if (!s) return; job.set = s.id; sel = s.layers[s.layers.length - 1]?.id || null; job.layer = sel; maskEdit = false;
    session?.setMaskLayer(null); view?.setFlatSet(i); touch(); side.render(); renderHud();
  }
  function addLayer(L, { at = null } = {}) {
    edit('Add layer', () => {
      const set = curSet(); const x = (at || sel) ? findLayer(set.layers, at || sel) : null;
      if (x) x.list.splice(x.index + 1, 0, L); else set.layers.push(L);
      sel = L.id; job.layer = L.id; maskEdit = false; session?.setMaskLayer(null);
    }, { merge: false, render: true });
  }
  function deleteLayer(id) {
    const set = curSet(); const x = findLayer(set.layers, id); if (!x) return;
    edit('Delete layer', () => {
      x.list.splice(x.index, 1); for (const L of allLayers([x.layer])) session?.detach(L.id);
      const next = x.list[Math.min(x.index, x.list.length - 1)] || x.parent || set.layers[set.layers.length - 1]; sel = next?.id || null; job.layer = sel; maskEdit = false;
    }, { merge: false, render: true });
  }
  function duplicateLayer(id) {
    const set = curSet(); const x = findLayer(set.layers, id); if (!x) return;
    const copy = cloneLayer(x.layer); const a = allLayers([x.layer]), b = allLayers([copy]);
    b.forEach((L, i) => { if (L.paint) { L.paint.maps = {}; L.paint.rev = 0; } if (L.mask) { L.mask.paint = null; L.mask.rev = 0; } session?.copyPictures(a[i].id, L.id); });
    copy.name = x.layer.name + ' copy';
    edit('Duplicate layer', () => { x.list.splice(x.index + 1, 0, copy); sel = copy.id; job.layer = sel; }, { merge: false, render: true });
    picturesSoon();
  }
  function moveLayer(id, targetId, where) {
    const set = curSet(); const x = findLayer(set.layers, id), t = findLayer(set.layers, targetId); if (!x || !t) return;
    if (findLayer([x.layer], targetId)) return; // not into itself
    edit('Move layer', () => {
      x.list.splice(x.index, 1); const t2 = findLayer(set.layers, targetId);
      if (where === 'in' && t2.layer.kind === 'group') { t2.layer.children.push(x.layer); t2.layer.open = true; }
      else t2.list.splice(where === 'above' ? t2.index + 1 : t2.index, 0, x.layer);
    }, { merge: false, render: true });
  }
  function groupLayer(id) {
    const set = curSet(); const x = findLayer(set.layers, id); if (!x) return;
    const g = newLayer('group', { name: 'Group', children: [] });
    edit('Group', () => { x.list.splice(x.index, 1, g); g.children.push(x.layer); sel = g.id; job.layer = sel; }, { merge: false, render: true });
  }
  function ungroup(id) {
    const set = curSet(); const x = findLayer(set.layers, id); if (!x || x.layer.kind !== 'group') return;
    edit('Ungroup', () => { x.list.splice(x.index, 1, ...x.layer.children); sel = x.layer.children[x.layer.children.length - 1]?.id || null; job.layer = sel; }, { merge: false, render: true });
  }
  async function clearPainting(id, kind) {
    if (!(await confirmDialog({ title: kind === 'mask' ? 'Clear the painted mask?' : 'Clear this layer’s painting?', message: 'Undo (Ctrl+Z) brings it back.', okLabel: 'Clear', danger: true }))) return;
    if (session?.clearPicture(id, kind, () => history.checkpoint('Clear painting', { merge: false }))) { picturesSoon(); touch(); side.render(); }
  }
  /** Undo and redo put a saved state back. Painted pictures follow by their revision numbers. */
  function restore(d) {
    if (!job || !d) return;
    const live = new Map(); for (const s of job.sets) for (const L of allLayers(s.layers)) live.set(L.id, { maps: L.paint?.maps, mp: L.mask?.paint });
    job.sets = d.sets; job.set = d.set; job.symmetry = d.symmetry || job.symmetry; sel = d.layer; job.layer = sel;
    for (const s of job.sets) for (const L of allLayers(s.layers)) { const x = live.get(L.id); if (!x) continue; if (L.paint && x.maps) L.paint.maps = { ...x.maps }; if (L.mask && x.mp) L.mask.paint = x.mp; }
    if (!curLayer()?.mask) maskEdit = false;
    if (session?.model) { if (!session.resync()) toast('Some older painting couldn’t be brought back: undo keeps the most recent strokes.', { kind: 'warn', ms: 4200 }); view.setFlatSet(curSi()); }
    touch(); side.render(); renderHud(); renderTools();
  }

  /* ---------------- the shelf ---------------- */
  function pickShelf(it, { onto = null } = {}) {
    if (!job) return;
    if (it.tab === 'masks') {
      const L = onto ? findLayer(curSet().layers, onto)?.layer : curLayer(); if (!L) { toast('Select a layer first: the pattern goes into its mask.'); return; }
      edit('Add mask pattern', () => { if (!L.mask) L.mask = cleanMask({ base: 1, gens: [] }); L.mask.gens.push(generator(it.id, {}, L.mask.gens.length ? 'multiply' : 'replace')); sel = L.id; job.layer = sel; }, { merge: false, render: true });
      toast(`“${it.label}” now shapes the mask of “${L.name}”.`, { ms: 2400 }); return;
    }
    if (it.tab === 'filters') { addLayer(filterLayer(it.id), { at: onto }); return; }
    const L = it.make(); if (!L) return; addLayer(L, { at: onto });
  }
  function dropShelf(d, { onto = null } = {}) { const it = shelf?.items.find((x) => x.tab === d.tab && x.id === d.id); if (it) pickShelf(it, { onto }); }
  function openShelf(tab) { if (!shelf) return; if (shelf.el.classList.contains('off')) togglePanel('shelf'); shelf.setTab(tab); }
  function pickMaterial(anchor, cb) {
    dropdown(anchor, [{ label: 'Plain values (no material)', icon: 'square', onClick: () => cb(null) }, '-', ...MATERIAL_GROUPS.map((g) => ({ label: g, submenu: () => MATERIALS.filter((m) => m.group === g).map((m) => ({ label: m.label, onClick: () => cb(m.id) })) }))], { minWidth: 240 });
  }
  async function imageFill() {
    const [f] = await pickFiles({ accept: 'image/png,image/jpeg,image/webp' }); if (!f) return;
    const rec = await project.assets.add(f, { name: f.name, type: 'image', internal: true });
    addLayer(newLayer('fill', { name: baseName(f.name), fill: { images: { color: rec.id }, proj: 'tri' }, chans: { color: true, rough: false, metal: false, height: false, emit: false, alpha: false } }));
  }

  /* ---------------- settings of the view ---------------- */
  function setSplit(v) { if (!job) return; job.view.split = v; splitSeg.set(v); view?.setSplit(v); touch(); }
  function setChannel(id, quiet = false) {
    if (!job) return; if (id !== 'mask') job.view.prevChannel = id; job.view.channel = id; chanSel.value = id;
    if (id === 'mask' && !curLayer()?.mask) { const L = allLayers(curSet().layers).reverse().find((x) => x.mask); if (L && !quiet) { select(L.id, { mask: true }); return; } }
    session?.setMaskLayer(id === 'mask' ? (curLayer()?.mask ? sel : null) : null); view?.setChannel(id); if (!quiet) touch();
  }
  function lightMenu() {
    const e = job?.env || {};
    return [{ header: 'Lighting' }, ...LIGHTS.map((l) => ({ label: l.label, checked: (e.preset || 'softbox') === l.id, onClick: () => { job.env.preset = l.id; view?.setLight(l.id); touch(); } })),
      { header: 'Look' }, ...LOOKS.map((l) => ({ label: l.label, checked: (e.look || 'neutral') === l.id, onClick: () => { job.env.look = l.id; view?.setLook(l.id); touch(); } })),
      '-', { label: 'Brightness…', icon: 'sun-dim', onClick: () => { const s = slider({ label: 'Brightness', min: 0.2, max: 3, step: 0.05, value: job.env.exposure ?? 1, reset: 1, format: (v) => v.toFixed(2) + '×', onInput: (v) => { job.env.exposure = v; view?.setExposure(v); touch(); } }); popover(lightBtn, h('div', { style: { padding: '10px', width: '240px' } }, s.el)); } },
      { label: 'Reset the light’s direction', icon: 'rotate-ccw', onClick: () => { view?.setEnvRotation(0); job.env.rotate = 0; touch(); } },
      { label: 'Show the texture layout lines', checked: job?.view.wire !== false, onClick: () => { job.view.wire = job.view.wire === false; view?.setWire(job.view.wire); touch(); } }];
  }

  /* ============================== jobs ============================== */
  async function openJob(id) {
    const j = doc.jobs.find((x) => x.id === id); if (!j) return;
    if (job && job !== j) await leaveJob();
    job = j; doc.current = j.id; saveSoon();
    showWork(); if (!ensureView()) return;
    history.clear(); sel = null; maskEdit = false; partsPick = null;
    titleIn.value = job.name; renderTools(); side.render(); renderHud(); setStatus('Opening…');
    const run = (opening = Symbol('open'));
    try {
      const ok = await session.open(job); if (!ok || run !== opening) return;
    } catch (err) { console.warn(err); toast('Couldn’t open this model: ' + (err.message || err), { kind: 'error', ms: 5000 }); setStatus(''); showStart(); return; }
    if (job !== j) return;
    const s = curSet(); if (!job.layer || !findLayer(s.layers, job.layer)) job.layer = s.layers[s.layers.length - 1]?.id || null;
    sel = job.layer;
    view.setFlatSet(curSi()); view.setSplit(job.view.split || 'both'); splitSeg.set(job.view.split || 'both'); view.setWire(job.view.wire !== false);
    view.setLight(job.env.preset || 'softbox'); view.setLook(job.env.look || 'neutral'); view.setExposure(job.env.exposure ?? 1); view.setEnvRotation(job.env.rotate || 0);
    const ch = job.view.channel === 'mask' ? 'material' : job.view.channel || 'material'; setChannel(ch, true);
    if (job.view.cam) view.setCamera(job.view.cam); else view.frame();
    setStatus(''); side.render(); renderHud(); renderTools(); updateCursorClass(); touch();
    if (session.autoLaidOut?.length) toast('This model got a new texture layout, so every part of it can be painted on its own.', { ms: 4200 });
    jobThumbSoon();
  }
  async function leaveJob() {
    if (!job || !session) return;
    try { await session.savePictures(); await saveJobThumb(); } catch (err) { console.warn('Texture: saving', err); }
    session.close(true); project.touch('texture');
  }
  function newJobFrom(model, name) {
    const j = newJob({ name, model }); doc.jobs.unshift(j); doc.current = j.id; saveSoon(); return j;
  }
  async function fromSample(id) { const s = SAMPLES.find((x) => x.id === id) || SAMPLES[0]; const j = newJobFrom({ from: 'sample', sample: s.id, name: s.label }, s.label); await openJob(j.id); return j; }
  async function fromAsset(assetId) {
    const rec = project.assets.get(assetId); if (!rec) { toast('That model isn’t in this project anymore.', { kind: 'error' }); return null; }
    const j = newJobFrom({ from: 'asset', assetId, name: baseName(rec.name) }, baseName(rec.name)); await openJob(j.id); return j;
  }
  async function openModelFiles(files) {
    const M = await import('../three/model-import.js'); const { models } = M.gatherModelFiles(files);
    if (!models.length) { toast('Pick a 3D model file: GLB, glTF, OBJ, FBX, STL and more.', { kind: 'error' }); return null; }
    setStatus('Reading the model…');
    try { const { file, sides } = models[0]; const rec = await M.importModelFile(project, file, sides); for (const n of rec.notes || []) toast(n, { ms: 4000 }); return await fromAsset(rec.id); }
    catch (err) { console.warn(err); toast(err.message || String(err), { kind: 'error', ms: 5000 }); return null; }
    finally { setStatus(''); }
  }
  async function openModelDialog() { const M = await import('../three/model-import.js'); const files = await pickFiles({ accept: M.MODEL_PICK_ACCEPT, multiple: true }); if (files.length) return openModelFiles(files); return null; }
  async function deleteJob(j) {
    if (!(await confirmDialog({ title: `Delete “${j.name}”?`, message: 'Its layers and painting are deleted. The model file stays in the project.', okLabel: 'Delete', danger: true }))) return;
    if (job === j) { session?.close(true); job = null; }
    const ids = new Set(); for (const s of j.sets) paintAssets(s.layers).forEach((x) => ids.add(x)); if (j.thumb) ids.add(j.thumb); if (j.model?.layoutCopy && j.model.assetId) ids.add(j.model.assetId);
    for (const id of ids) { const r = project.assets.get(id); if (r?.internal) await project.assets.remove(id); }
    doc.jobs = doc.jobs.filter((x) => x !== j); if (doc.current === j.id) doc.current = null; project.touch('texture'); drawStart();
  }
  async function duplicateJob(j) {
    await session?.savePictures();
    const c = JSON.parse(JSON.stringify(j)); const fresh = newJob(); c.id = fresh.id; c.name = j.name + ' copy'; c.created = c.updated = Date.now(); c.thumb = null;
    // painted pictures get their own files, so the two can be painted apart
    for (const s of c.sets) for (const L of allLayers(s.layers)) {
      if (L.paint) for (const [k, id] of Object.entries(L.paint.maps)) { const b = await project.assets.blob(id); if (b) L.paint.maps[k] = (await project.assets.add(b, { name: `${L.name} ${k}.png`, type: 'texture-paint', internal: true })).id; else delete L.paint.maps[k]; }
      if (L.mask?.paint) { const b = await project.assets.blob(L.mask.paint); L.mask.paint = b ? (await project.assets.add(b, { name: `${L.name} mask.png`, type: 'texture-paint', internal: true })).id : null; }
    }
    if (c.model?.layoutCopy && c.model.assetId) { const b = await project.assets.blob(c.model.assetId); if (b) c.model.assetId = (await project.assets.add(b, { name: (c.model.name || 'Model') + ' (texture layout).glb', type: 'model', internal: true })).id; }
    doc.jobs.unshift(c); project.touch('texture'); return c;
  }

  /* ---------------- saving painting and pictures of jobs ---------------- */
  const picturesSoon = debounce(() => { if (session && !session.live) session.savePictures().then((n) => { if (n) saveSoon(); }).catch((e) => console.warn(e)); }, 5000);
  const jobThumbSoon = debounce(() => saveJobThumb(), 4000);
  async function saveJobThumb() {
    if (!job || !view || !session?.model || start.style.display !== 'none') return;
    try {
      const c = view.snapshot(256, 256); const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)); if (!blob) return;
      if (job.thumb && project.assets.get(job.thumb)) await project.assets.replace(job.thumb, blob);
      else { job.thumb = (await project.assets.add(blob, { name: `${job.name} picture.jpg`, type: 'image', internal: true })).id; saveSoon(); }
    } catch (err) { console.warn('Texture: picture of the job', err); }
  }

  /* ============================== start screen ============================== */
  function showStart() {
    if (job) { leaveJob(); job = null; doc.current = null; saveSoon(); }
    work.style.display = 'none'; start.style.display = ''; drawStart(); panelsAsDrawers(false); shell.refreshPanels?.();
  }
  function showWork() { start.style.display = 'none'; work.style.display = ''; panelsAsDrawers(true); shell.refreshPanels?.(); applyPanels(); }
  // phones: no drawer buttons for the layers and the shelf while the start screen shows
  function panelsAsDrawers(on) { side.el.dataset.drawer = on ? 'right' : 'off'; if (shelf) shelf.el.dataset.drawer = on ? 'bottom' : 'off'; }
  function drawStart() {
    clear(start); const inner = h('div.texs-in'); start.append(inner);
    const openBtn = button({ icon: 'folder-open', label: 'Open a model…', variant: 'primary', onClick: () => openModelDialog() });
    inner.append(h('div.texs-hero', h('div.texs-logo', icon('texture', 28)), h('div', h('h1', 'Enterprise Texture'), h('p', 'Paint 3D models: materials that wear at the edges and gather dirt in the creases by themselves, masks from the model’s shape, and brush strokes right on the model. Export the maps for games, film and 3D.')), h('span.spacer'), openBtn));
    const drop = h('div.texs-drop', icon('upload', 26), h('div', h('b', 'Drop a model file here'), h('small', 'GLB, glTF, OBJ, FBX, STL, DAE, 3DS, PLY and more. Models without a texture layout get one automatically.')));
    drop.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const files = [...e.dataTransfer.files]; if (files.length) openModelFiles(files); });
    inner.append(drop);
    if (doc.jobs.length) {
      const grid = h('div.texs-grid');
      for (const j of doc.jobs) {
        const thumb = h('div.texs-thumb', icon('texture', 30));
        if (j.thumb) project.assets.url(j.thumb).then((u) => { if (u) thumb.replaceChildren(h('img', { src: u, alt: '' })); });
        const del = iconBtn('trash-2', 'Delete', (e) => { e.stopPropagation(); deleteJob(j); }, { size: 'sm', cls: 'texs-del' });
        const card = h('button.texs-card', { type: 'button', title: `Open “${j.name}”` }, thumb, h('div.texs-name', j.name, h('small', `${j.model?.name || 'Model'} · ${ago(j.updated)}`)), del);
        card.addEventListener('click', () => openJob(j.id)); card.addEventListener('contextmenu', (e) => { e.preventDefault(); dropdown(card, [{ label: 'Open', icon: 'folder-open', onClick: () => openJob(j.id) }, { label: 'Duplicate', icon: 'copy', onClick: async () => { await duplicateJob(j); drawStart(); } }, { label: 'Rename…', icon: 'type', onClick: async () => { const n = await ask({ title: 'Rename', value: j.name, okLabel: 'Rename' }); if (n?.trim()) { j.name = n.trim().slice(0, 80); project.touch('texture'); drawStart(); } } }, '-', { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deleteJob(j) }]); });
        grid.appendChild(card);
      }
      inner.append(h('div.texs-sec', h('h2', 'Your textures'), grid));
    }
    const models = project.assets.list('model');
    if (models.length) {
      const grid = h('div.texs-grid');
      for (const m of models.slice(0, 24)) { const card = h('button.texs-card', { type: 'button', title: `Texture “${m.name}”` }, h('div.texs-thumb', icon('box', 30)), h('div.texs-name', baseName(m.name), h('small', 'In this project'))); card.addEventListener('click', () => fromAsset(m.id)); grid.appendChild(card); }
      inner.append(h('div.texs-sec', h('h2', 'Models in this project'), grid));
    }
    const grid = h('div.texs-grid');
    for (const s of SAMPLES) { const card = h('button.texs-card', { type: 'button', title: `Practice on a ${s.label.toLowerCase()}` }, h('div.texs-thumb', icon(s.icon, 34)), h('div.texs-name', s.label, h('small', 'Practice model'))); card.addEventListener('click', () => fromSample(s.id)); grid.appendChild(card); }
    inner.append(h('div.texs-sec', h('h2', 'Practice models'), grid));
  }

  /* ============================== export, send and AI ============================== */
  const X = () => import('./tex-export.js');
  async function exportWith(fn, ...args) {
    if (!job || !session?.model) return; setStatus('Preparing the export…');
    try { await session.savePictures(); const m = await X(); await m[fn]({ job, session, project, view }, ...args); }
    catch (err) { console.warn(err); toast('Couldn’t export: ' + (err.message || err), { kind: 'error', ms: 5000 }); }
    finally { setStatus(''); }
  }
  function exportMenu() {
    return [{ label: 'Export textures…', icon: 'download', hint: 'Choose a preset: game engines, separate maps…', onClick: () => exportWith('exportDialog') },
      { label: 'Export the model with its textures (.glb)', icon: 'box', onClick: () => exportWith('saveGLB') },
      { header: 'Send to' }, ...sendTargets().map((s) => ({ label: s.label, icon: 'send', onClick: s.run }))];
  }
  const sendTargets = () => (job && session?.model ? [
    { app: '3d', label: 'Open the textured model in 3D', run: () => exportWith('sendModel', shell, '3d') },
    { app: 'engine', label: 'Use the textured model in a game (Engine)', run: () => exportWith('sendModel', shell, 'engine') },
    { app: 'photo', label: 'Edit the color map in Photo', run: () => exportWith('sendMap', shell, 'photo') },
  ] : []);
  function aiMenu() {
    return [{ label: 'Describe a material…', icon: 'wand-sparkles', hint: 'For example: “rusty red metal with peeling paint”', onClick: async () => { const t = await ask({ title: 'Describe a material', label: 'What should it look like?', okLabel: 'Make' }); if (t?.trim()) describe(t.trim()); } },
      { label: 'Material from a photo…', icon: 'image-plus', hint: 'A seamless material made from a picture', onClick: () => materialFromPhoto(A) },
      { label: 'Generate a seamless texture…', icon: 'sparkles', hint: 'With the on-device image AI', onClick: () => generateTexture(A) }];
  }
  function describe(text) { return describeMaterial(A, text); }

  /* ============================== keys ============================== */
  el.addEventListener('keydown', (e) => {
    if (isTyping(e) || work.style.display === 'none' || !job) return;
    if (e.key === ' ' && !e.repeat) { spaceDown = true; updateCursorClass(); view?.hideCursor(); e.preventDefault(); return; }
    if (e.key === 'Escape') { if (partsPick) { stopPartsPick(); e.preventDefault(); return; } if (maskEdit) { select(sel, { mask: false }); e.preventDefault(); return; } }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase(); const t = TOOLS.find((x) => x.key.toLowerCase() === k);
    if (t) { setTool(t.id); e.preventDefault(); return; }
    if (k === '[' || k === ']') { setBrush({ size: Math.max(1, Math.min(400, Math.round(brush.size * (k === ']' ? 1.18 : 1 / 1.18)))) }); side.render(); e.preventDefault(); return; }
    if (k === 'f') { view?.frame(); view?.frameFlat(); e.preventDefault(); }
    else if (k === '1' || k === '2' || k === '3') { setSplit({ 1: '3d', 2: 'both', 3: '2d' }[k]); e.preventDefault(); }
    else if (k === 'x') { job.symmetry.axis = job.symmetry.axis ? null : 'x'; touch(); renderTools(); renderHud(); side.render(); e.preventDefault(); }
    else if (k === 'm') { const L = curLayer(); if (L?.mask) select(L.id, { mask: !maskEdit }); e.preventDefault(); }
  });
  el.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceDown = false; updateCursorClass(); } });
  window.addEventListener('blur', () => { if (spaceDown) { spaceDown = false; updateCursorClass(); } });

  /* ============================== the app's api ============================== */
  function makeApi() {
    return {
      get job() { return job; }, set: () => curSet(), si: () => curSi(), layer: () => curLayer(), sel: () => sel,
      get session() { return session; }, get view() { return view; }, get tool() { return tool; }, get brush() { return brush; }, get maskEdit() { return maskEdit; }, get fillBy() { return fillBy; },
      edit, select, selectSet, addLayer, deleteLayer, duplicateLayer, moveLayer, groupLayer, ungroup, clearPainting, touch, setTool, setBrush,
      resetBrush: () => { brush = defaultBrush(); setBrush({}); }, setFillBy: (v) => { fillBy = v; },
      setSize: (si, size) => { const s = job.sets[si]; if (!s || s.size === size) return; history.checkpoint('Texture size', { merge: false }); session.setSize(si, size); touch(); side.render(); picturesSoon(); },
      relayout: async (si) => {
        if (!(await confirmDialog({ title: 'Make a new texture layout?', message: 'The model gets a fresh automatic layout for this texture set. Materials stay as they are, but painting on this set is cleared, and this can’t be undone.', okLabel: 'Make a new layout' }))) return;
        setStatus('Making a texture layout…'); await new Promise((r) => setTimeout(r, 30));
        try { const r = await session.relayout(si); if (!r.ok) toast(r.error || 'Couldn’t make a layout.', { kind: 'error' }); else { history.clear(); toast(`New layout: ${r.pieces} pieces.`, { ms: 2600 }); } }
        finally { setStatus(''); touch(); side.render(); }
      },
      rebake: () => { session?.rebake(); bakeProgress(null, 0); }, bakeState: (si) => session?.sets[si]?.baked ?? 0,
      pickParts: (layerId, genId) => startPartsPick(layerId, genId), openShelf, pickMaterial, imageFill, dropShelf,
      ballFor: (key, cb) => { const it = shelf?.items.find((x) => x.key === key); if (it && thumbs) thumbs.want(key, it.layers, cb); },
      render: () => { side.render(); renderHud(); }, project, shell, toast, setStatus: (t) => setStatus(t), history,
      setChannel: (id) => setChannel(id), setLight: (id) => { if (!job) return; job.env.preset = id; view?.setLight(id); touch(); },
    };
  }

  /* ============================== start up ============================== */
  function boot() {
    doc = project.data('texture', blankDoc); cleanDoc(doc);
    job = null; const j = doc.jobs.find((x) => x.id === doc.current);
    if (j) openJob(j.id); else showStart();
  }
  renderTools(); updateUndo(); boot();

  return {
    el,
    onShow: () => { if (job) { view?.request(); side.render(); } else drawStart(); },
    onHide: () => { if (session) session.savePictures().catch(() => {}); },
    onProject: async () => { if (job) await leaveJob(); job = null; boot(); },
    undo: () => (job ? history.undo() : false), redo: () => (job ? history.redo() : false),
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'asset' && p.assetId) { const rec = project.assets.get(p.assetId); if (rec?.type === 'model') await fromAsset(p.assetId); else toast('Send a 3D model to texture it.'); return; }
      if ((p.kind === 'describe' || p.kind === 'goal') && p.text) { if (!job) await fromSample('sphere'); describe(p.text); }
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [{ label: 'Open a model…', icon: 'folder-open', onClick: () => openModelDialog() }, { label: 'All textures', icon: 'layout-grid', onClick: () => showStart() },
        { label: 'Practice models', icon: 'box', submenu: () => SAMPLES.map((s) => ({ label: s.label, onClick: () => fromSample(s.id) })) }, '-',
        { label: 'Export textures…', icon: 'download', disabled: !job, onClick: () => exportWith('exportDialog') }, { label: 'Export the model with its textures (.glb)', icon: 'box', disabled: !job, onClick: () => exportWith('saveGLB') },
        { label: 'Send to', icon: 'send', disabled: !job, submenu: () => sendTargets().map((s) => ({ label: s.label, onClick: s.run })) }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: !history.canUndo, onClick: () => history.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', disabled: !history.canRedo, onClick: () => history.redo() }, '-',
        { label: 'Add a paint layer', icon: 'paintbrush', disabled: !job, onClick: () => { addLayer(paintLayer()); setTool('brush'); } },
        { label: 'Duplicate the layer', icon: 'copy', disabled: !curLayer(), onClick: () => duplicateLayer(sel) }, { label: 'Delete the layer', icon: 'trash-2', disabled: !curLayer(), onClick: () => deleteLayer(sel) }] },
      { label: 'View', items: [{ label: '3D model only', shortcut: '1', checked: job?.view.split === '3d', disabled: !job, onClick: () => setSplit('3d') }, { label: 'Model and flat texture', shortcut: '2', checked: job?.view.split === 'both', disabled: !job, onClick: () => setSplit('both') }, { label: 'Flat texture only', shortcut: '3', checked: job?.view.split === '2d', disabled: !job, onClick: () => setSplit('2d') }, '-',
        { label: 'Show', disabled: !job, submenu: () => VIEW_CHANNELS.map((c) => ({ label: c.label, checked: job?.view.channel === c.id, onClick: () => setChannel(c.id) })) },
        { label: 'Lighting', disabled: !job, submenu: () => lightMenu() }, { label: 'Frame the model', shortcut: 'F', disabled: !job, onClick: () => { view?.frame(); view?.frameFlat(); } }, '-',
        { label: 'Layers panel', checked: !side.el.classList.contains('off'), onClick: () => togglePanel('side') }, { label: 'Shelf of materials', checked: !!shelf && !shelf.el.classList.contains('off'), onClick: () => togglePanel('shelf') }] },
      { label: 'Tools', items: [...TOOLS.map((t) => ({ label: t.label, icon: t.icon, shortcut: t.key, checked: tool === t.id, onClick: () => setTool(t.id) })), '-',
        { label: 'Mirror painting', disabled: !job, submenu: () => [null, 'x', 'y', 'z'].map((a) => ({ label: a ? `Across ${a.toUpperCase()}` : 'Off', checked: (job?.symmetry.axis || null) === a, onClick: () => { job.symmetry.axis = a; touch(); renderTools(); renderHud(); side.render(); } })) },
        { label: 'Bigger brush', shortcut: ']', onClick: () => { setBrush({ size: Math.min(400, Math.round(brush.size * 1.18)) }); side.render(); } }, { label: 'Smaller brush', shortcut: '[', onClick: () => { setBrush({ size: Math.max(1, Math.round(brush.size / 1.18)) }); side.render(); } }] },
      { label: 'AI', items: aiMenu() }],
    commands: [
      { id: 'texture.new', title: 'Texture a 3D model', icon: 'texture', keywords: ['texture', 'texturing', 'paint a model', 'pbr', 'materials', 'smart materials', 'uv', 'bake', 'normal map', 'roughness', 'game textures', 'weathering', 'rust', 'worn edges'], run: () => { shell.open?.('texture'); showStart(); } },
      { id: 'texture.open', title: 'Open a model to texture', icon: 'folder-open', keywords: ['texture model', 'paint model', 'import model texture'], run: () => { shell.open?.('texture'); openModelDialog(); } },
      { id: 'texture.describe', title: 'Make a material from a description', icon: 'wand-sparkles', takesText: true, keywords: ['describe material', 'ai material', 'text to material'], run: (a) => { shell.open?.('texture'); if (a?.text) describe(a.text); } },
      { id: 'texture.export', title: 'Export textures', icon: 'download', keywords: ['export textures', 'texture maps', 'normal map', 'orm'], run: () => exportWith('exportDialog'), when: () => !!job },
    ],
    aiPlaceholder: 'Ask AI to texture the model…',
    aiSuggestions: ['Make it rusty iron with bare metal edges', 'Add dust on top', 'Paint the handle dark leather', 'Make the paint look old and chipped'],
    aiGuide: GUIDE,
    getContext: () => contextOf(A),
    aiTools: () => aiToolsFor(A),
    textureApi: A,
  };
}
