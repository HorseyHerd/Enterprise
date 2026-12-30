// Enterprise Photo: layered photo editing with presets and AI that helps (AI Select, heal, enhance…).
import { h, clear, injectCSS, debounce, makeCanvas, canvasToBlob, loadImage, kbd, isTyping, mod, uid, clamp, rafThrottle, hexToRgb } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, select, toggle, segmented, colorInput, tabs, section, contextMenu, dropdown, modal, ask, toast, progress, emptyState, num, textInput, sep, field, swatchRow } from '../../core/ui.js';
import { PhotoDoc, cloneCanvas, renderTextLayer, makeMask, isGroup, hasPixels, touch, adjName } from './doc.js';
import { blendOptions, blendName, blendDraw } from './blend.js';
import { hasFx, fxSummary } from './styles.js';
import { layerStyleDialog, fillEditor, STYLE_CSS } from './style-ui.js';
import { FILL_KINDS, defaultFill, fillName, fillCSS } from './fills.js';
import { adjEditor, histogramView, ADJ_CSS } from './adjust-ui.js';
import { writePSD, readPSD } from './psd.js';
import { writeTIFF } from './tiff.js';
import { ADJ_KINDS, kindName, defaultParams, renderAdjustment, histogram, isIdentity, CURVE_PRESETS, BW_PRESETS, GRADIENT_MAPS, autoLevels, HUESAT_PRESETS, PHOTO_FILTERS, MIXER_PRESETS } from '../../vision/colorops.js';
import { LOOKS } from '../../vision/lut.js';
import { Viewport, createTools, selectionCanvas, combineSelection, quickMaskCanvas, quickMaskSelection, quickMaskTouched } from './tools.js';
import { fixRedEye, seamlessPaste, maskBox, cropMask, shiftMask, clipBox } from './retouch.js';
import { Rulers, Snapper, viewPrefs, setViewPref, setGuides, mapGuides, layoutGuides, unionBounds, drawGrid, drawGuides, drawSnapLines, guideAt } from './guides.js';
import { WARP_PRESETS, perspectiveCrop, quadSize, quadOK, quadToSquare, rotatedSize, rotateCanvasBy, rotatePoint } from './transform.js';
import { activePath, setPaths, mapPaths, pathMask, fillPath, strokePath, selectionToSubs } from './paths.js';
import { ADJ, PRESETS, defaultAdjust, presetParams, applyAdjust, autoEnhance, FILTERS, applyFilter, upscale, smartCrop, isNeutral } from '../../vision/adjust.js';
import { ALL_FILTERS, FILTER_GROUPS, filterById, groupOf, runFilter, scaleParams as scaleFilterParams, filterLayerAdj, filterLayerBox, renderFilterAdj } from './filterlayer.js';
import { selectObject, selectSky } from '../../vision/segment.js';
import { morph, feather, resizeMask } from '../../vision/core.js';
import { expandSelection, contractSelection, borderSelection, smoothSelection, featherSelection, growSelection, similarSelection, colorRangeSelect, COLOR_RANGES, focusArea, strokeBand } from '../../vision/selectops.js';
import { planContentAware, applyContentAware } from '../../vision/seamscale.js';
import { inpaint } from '../../vision/inpaint.js';
import { runAISelect, engineMenu, engineLabel, currentEngine, smartImageFor } from '../../vision/aiselect.js';
import { smartLive, maskPolys, unionMasks, fullMask } from '../../vision/smartselect.js';
import { maskTint, outlinePath } from '../../vision/outline.js';
import { learn } from '../../core/learn.js';
import { ai } from '../../ai/ai.js';
import { createAIImageTools } from './ai-image.js';
import { createGenBar } from './genbar.js';
import { CSS } from './photo-css.js';

const TOOL_ORDER = ['move', 'transform', 'warp', 'aiselect', 'selbrush', 'marquee', 'ellipse', 'lasso', 'wand', 'crop', '-', 'brush', 'eraser', 'clone', 'heal', 'tone', 'smudge', 'liquify', 'fill', 'gradient', '-', 'text', 'shape', 'pen', 'eyedropper', 'hand', 'zoom'];
// Tools that share a button (right-click or hold it for the others); the button shows the one used last.
const TOOL_GROUPS = { brush: ['brush', 'pencil'], clone: ['clone', 'historybrush'], heal: ['heal', 'patch', 'camove', 'redeye'] };
const GROUP_OF = Object.fromEntries(Object.entries(TOOL_GROUPS).flatMap(([g, ids]) => ids.map((id) => [id, g])));
const keyLabel = (k) => (k ? k.split('+').map((p) => p[0].toUpperCase() + p.slice(1)).join('+') : '');
// Tools that can paint in Quick mask.
const QM_TOOLS = ['brush', 'pencil', 'eraser', 'fill', 'gradient'];
/** Layers whose look comes from settings, not painted pixels: 'adjust', 'group' or 'fill' (else null). */
const settingsLayer = (l) => (l && (l.type === 'adjust' || l.type === 'group' || l.type === 'fill') ? l.type : null);
const isPSD = (f) => /\.psd$/i.test(f?.name || '') || f?.type === 'image/vnd.adobe.photoshop';

export default async function create(ctx) {
  injectCSS('photo', CSS); injectCSS('photo-adjust', ADJ_CSS); injectCSS('photo-style', STYLE_CSS);
  const { project, shell, platform } = ctx;
  const state = project.data('photo', () => ({ docs: [], activeId: null }));
  let docs = []; let doc = null;
  let tool = 'aiselect'; let spaceHand = false; const groupPick = { brush: 'brush', clone: 'clone', heal: 'heal' };
  let adjust = defaultAdjust(); let previewSrc = null; let filterSel = null; let filterParams = {};
  // Filters: the search text, slider handles (to move the center by clicking), a filter to open next, the preview source,
  // the last filter used (Repeat) and what the last filter or adjustment changed (Fade).
  let filterQuery = ''; let filterSliders = {}; let pendingFilter = null; let fpSrc = null; let lastFilter = null; let lastFade = null; let centerDrag = false; let centerCursor = false; let centerArm = null; let boxCache = null;
  let adjKind = 'adjust'; const opParams = {}; let histView = null; let lookName = ''; let adjEd = null;
  let genbar = null; // the generate bar by the selection (genbar.js), made once the picture tools exist

  /* ---------- Layout ---------- */
  const optionsBar = h('div.app-toolbar.photo-options');
  const vtools = h('div.vtools');
  const tabsBar = h('div.photo-doctabs');
  const stage = h('div.canvas-area.photo-stage');
  const view = new Viewport(stage);
  const empty = h('div.photo-empty');
  const panelTabs = h('div');
  const panelBody = h('div.panel-body.photo-panel-body');
  const side = h('aside.app-side.right.photo-side', panelTabs, panelBody);
  const zoomLabel = h('button.chip.photo-zoom', { type: 'button', onclick: (e) => dropdown(e.currentTarget, [25, 50, 100, 200, 400].map((z) => ({ label: z + '%', onClick: () => view.setZoom(z / 100) })).concat(['-', { label: 'Fit to screen', shortcut: 'Ctrl+0', onClick: () => view.fit() }])) });
  const stageWrap = h('div.photo-stage-wrap', stage, empty, zoomLabel);
  const el = h('div.photo', optionsBar, h('div.app-layout', vtools, h('div.app-center', tabsBar, stageWrap), side));
  view.onZoom = (z) => (zoomLabel.textContent = Math.round(z * 100) + '%');

  /* ---------- Fast drawing while you work ---------- */
  // During a drag on a big image, adjustment layers are drawn from a smaller copy; redraw sharp when it stops.
  function sharpen() { if (doc?._proxyUsed) { doc.interactive = false; doc.render(); view.draw(); } }
  const settle = debounce(() => { if (doc) { doc.interactive = false; sharpen(); } }, 220);
  function liveRender() { if (!doc) return; doc.interactive = true; doc.render(); view.draw(); settle(); }

  /* ---------- Tool context shared with tools.js ---------- */
  const T = {
    get doc() { return doc; }, view,
    fg: '#ffffff', bg: '#000000',
    brush: { size: 40, hardness: 0.7, opacity: 1, flow: 1, pressure: 'size' }, pencilSize: 1,
    wandTolerance: 28, wandContiguous: true, wandAllLayers: true,
    selBrush: { size: 60, mode: 'add', snap: true, hardness: 0.75 }, selAlt: false,
    cropRect: null, cropAspect: 0, cloneSource: null, cloneOffset: null, cloneAligned: true, cloneSampleAll: true,
    shapeKind: 'rectangle', shapeStroke: 0, shapeRadius: 0, cursor: null,
    tfKeep: true, warpN: 4, liquifyMode: 'push', liquifySize: 120, liquifyStrength: 0.6,
    toneMode: 'dodge', toneRange: 'mid', toneStrength: 0.3, smudgeMode: 'blur', smudgeStrength: 0.5,
    lassoMode: 'free', tfMode: 'free', cropMode: 'rect', cropQuad: null,
    patchMode: 'source', patchBlend: 1, camoveMode: 'move', camoveBlend: 0.35, redEye: { pupil: 0.5, darken: 0.5 },
    get cropPerspective() { return this.cropMode === 'perspective'; }, get cropStraighten() { return this.cropMode === 'straighten'; },
    straighten: (a, b) => straightenAlong(a, b),
    toast: (m, k) => toast(m, { kind: k || 'info' }),
    setFg: (c) => { T.fg = c; renderTools(); }, setBg: (c) => { T.bg = c; renderTools(); },
    // maskOk: the tool can paint on a layer mask (brush, eraser, fill, gradient).
    canPaint: ({ maskOk = false } = {}) => {
      if (doc?.quickMask) { if (maskOk) return true; toast('Quick mask is on. Paint the selection with the Brush, Pencil, Eraser, Fill or Gradient, then press Q.', { kind: 'warn' }); return false; }
      const l = doc?.active; if (!l) return false;
      if (l.locked) { toast('This layer is locked.', { kind: 'warn' }); return false; }
      if (!doc.shownDeep(l)) { toast(l.visible ? 'This layer is in a hidden folder.' : 'This layer is hidden.', { kind: 'warn' }); return false; }
      const kind = settingsLayer(l);
      if (l.mask && (doc.maskEdit || kind)) {
        if (maskOk) return true;
        toast(kind === 'adjust' ? 'Adjustment layers have no pixels. Paint where the adjustment shows with the Brush, Eraser, Fill or Gradient.' : kind === 'group' ? 'Folders have no pixels of their own. Choose a layer in the folder, or paint its mask with the Brush, Eraser, Fill or Gradient.'
          : kind === 'fill' ? 'Fill layers are made from settings. Paint where the fill shows with the Brush, Eraser, Fill or Gradient, or right-click the layer > Rasterize to paint on it.' : 'You are editing the layer mask. Click the picture thumbnail in Layers to edit the picture.', { kind: 'warn' }); return false;
      }
      if (kind === 'group') { toast('Folders have no pixels of their own. Choose a layer inside the folder, or add a mask to the folder to hide parts of it.', { kind: 'warn' }); return false; }
      if (kind) {
        if (maskOk) { doc.addMask(l, 'reveal'); return true; } // painting on an adjustment or fill layer paints where it shows
        if (kind === 'fill') toast('Fill layers are made from settings. Rasterize it to paint on its pixels.', { kind: 'warn', action: { label: 'Rasterize', onClick: () => { doc.rasterize(l); renderPanel(); } } });
        else toast('Adjustment layers have no pixels. Choose a picture layer, or use the Brush to paint where the adjustment shows.', { kind: 'warn' });
        return false;
      }
      return true;
    },
    /** Where paint goes: the active layer's pixels, or its mask (always the mask for adjustment, fill layers and folders). */
    paintTarget: () => { if (doc.quickMask) { const q = quickMaskCanvas(doc); return { layer: q.layer, canvas: q.canvas, mask: true, qm: true }; } const l = doc.active; const m = !!l.mask && (doc.maskEdit || !!settingsLayer(l)); return { layer: l, canvas: m ? l.mask : l.canvas, mask: m }; },
    runAISelect: (points, e, prompt, box) => doAISelect(points, e, prompt, box),
    // The flattened picture as pixels, kept while the Selection brush is out (it reads it on every stroke).
    compositeImage: () => { const k = doc.id + ':' + doc.pixelVersion; if (T._ci?.k !== k) T._ci = { k, img: compositeData() }; return T._ci.img; },
    dropCompositeImage: () => { T._ci = null; },
    smartHover: (p, e) => smartHover(p, e),
    healFrom: (mc) => healWith(mc),
    editText: (l, isNew) => editText(l, isNew),
    refreshOptions: () => renderOptions(),
    // Quick mask: each stroke becomes the selection (one undo step).
    commitQuickMask: (label) => { const m = quickMaskSelection(doc); if (!m) return; doc.quickMask.for = m; doc.setSelection(m, label); view.drawOverlay(); },
    historySource: (id) => historySource(id),
    areaMove: (kind, off) => areaMove(kind, off),
    fixRedEye: (box, p) => redEyeAt(box, p),
  };
  const tools = createTools(T);
  view.overlay = (c, v) => { tools[spaceHand ? 'hand' : tool]?.overlay?.(c, v); if (T.snap?.lines.length) drawSnapLines(c, v, T.snap.lines); drawGuideDrag(c, v); drawFilterCenter(c, v); };

  /* ---------- Rulers, guides, grid and snapping ---------- */
  let vp = viewPrefs(); let guideDrag = null; let layoutPreview = null;
  const rulers = new Rulers(stageWrap, view, { onDown: (e, axis, el) => rulerDown(e, axis, el) });
  T.snap = new Snapper(() => doc, view);
  function setPref(k, v) { setViewPref(k, v); vp = viewPrefs(); applyView(); }
  var floatsOn = null; // the Navigator and Info boxes (set up further down)
  function applyView() { const on = !!(vp.rulers && doc); stageWrap.classList.toggle('rulers-on', on); rulers.show(on); view.drawOverlay(); floatsOn?.(); }
  view.underlay = (c, v) => {
    drawGrid(c, v, vp); drawGuides(c, v, vp, { active: guideDrag?.g || null });
    if (layoutPreview) { const W = v.over.width / (v.dpr || 1), H = v.over.height / (v.dpr || 1); c.save(); c.strokeStyle = vp.guideColor; c.setLineDash([6, 4]); c.lineWidth = 1; c.beginPath(); for (const g of layoutPreview) { if (g.axis === 'x') { const X = Math.round(v.panX + g.pos * v.zoom) + 0.5; c.moveTo(X, 0); c.lineTo(X, H); } else { const Y = Math.round(v.panY + g.pos * v.zoom) + 0.5; c.moveTo(0, Y); c.lineTo(W, Y); } } c.stroke(); c.restore(); }
  };
  view.onDraw = () => rulers.drawSoon();
  const fmtPos = (n) => String(Math.round(n * 10) / 10);
  const guideUnder = (e) => { const r = view.canvas.getBoundingClientRect(); return guideAt(doc, view, e.clientX - r.left, e.clientY - r.top, e.pointerType === 'touch' ? 12 : 4); };
  function guideHover(e) {
    const g = vp.guides && !vp.lockGuides ? guideUnder(e) : null; const c = g ? (g.axis === 'x' ? 'ew-resize' : 'ns-resize') : tools.move.cursor || 'default';
    if (view.canvas.style.cursor !== c) view.canvas.style.cursor = c;
  }
  function drawGuideDrag(c, v) {
    const d = guideDrag; if (!d || d.pos == null) return;
    if (!d.g || d.out) {
      const W = v.over.width / (v.dpr || 1), H = v.over.height / (v.dpr || 1);
      c.save(); c.strokeStyle = d.out ? 'rgba(255,90,90,.9)' : vp.guideColor; c.lineWidth = 1; if (d.out) c.setLineDash([5, 4]); c.beginPath();
      if (d.axis === 'x') { const X = Math.round(v.panX + d.pos * v.zoom) + 0.5; c.moveTo(X, 0); c.lineTo(X, H); } else { const Y = Math.round(v.panY + d.pos * v.zoom) + 0.5; c.moveTo(0, Y); c.lineTo(W, Y); }
      c.stroke(); c.restore();
    }
    drawSnapLines(c, v, [], { x: d.sx, y: d.sy, text: d.out ? (d.g ? 'Let go to remove this guide' : 'Let go to cancel') : `${d.axis === 'x' ? 'X' : 'Y'}: ${fmtPos(d.pos)} px` });
  }
  function rulerDown(e, axis, rulerEl) {
    if (!doc || e.button !== 0 || guideDrag) return; e.preventDefault();
    if (vp.lockGuides) { toast('Guides are locked. Unlock them in View > Lock guides.', { kind: 'warn' }); return; }
    if (!vp.guides) setPref('guides', true);
    startGuideDrag(e, axis, null, rulerEl);
  }
  /** Drag a guide: a new one out of a ruler (g null) or one already there. Let go over a ruler or outside the view to remove it. */
  function startGuideDrag(e, axis, g, target) {
    try { target.setPointerCapture(e.pointerId); } catch { }
    const d = guideDrag = { axis, g, before: doc.guides.map((x) => ({ ...x })), pos: g ? g.pos : null, out: !g, sx: 0, sy: 0 };
    T.snap.start({ skipGuide: g });
    const move = (ev) => guideMove(ev), up = (ev) => guideEnd(ev, false), cancel = (ev) => guideEnd(ev, true);
    d.off = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel); try { target.releasePointerCapture(e.pointerId); } catch { } };
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel);
    if (g) guideMove(e); else view.drawOverlay();
  }
  function guideMove(e) {
    const d = guideDrag; if (!d) return; const r = view.canvas.getBoundingClientRect();
    d.sx = e.clientX - r.left; d.sy = e.clientY - r.top;
    const along = d.axis === 'x' ? d.sx : d.sy, len = d.axis === 'x' ? r.width : r.height;
    d.out = along < 0 || along > len || rulers.over(e);
    const p = view.toDoc(e); const raw = d.axis === 'x' ? p.x : p.y; const s = T.snap.value(d.axis, raw, e);
    d.pos = s !== raw ? s : Math.round(raw); if (d.g) d.g.pos = d.pos;
    if (rulers.on) rulers.setCursor(p);
    view.drawOverlay();
  }
  function guideEnd(e, cancelled) {
    const d = guideDrag; if (!d) return; guideDrag = null; d.off(); T.snap.end();
    const idx = d.g ? doc.guides.indexOf(d.g) : -1; const after = doc.guides.map((x) => ({ ...x }));
    doc.guides = d.before;
    if (!cancelled && d.pos != null) {
      if (d.g) { if (d.out) { after.splice(idx, 1); setGuides(doc, after, 'Remove guide'); } else setGuides(doc, after, 'Move guide'); }
      else if (!d.out) setGuides(doc, [...d.before, { axis: d.axis, pos: d.pos }], 'Add guide');
    }
    view.drawOverlay();
  }
  /** New guide, or change one (g): orientation and position in pixels or percent. */
  function guideDialog(g = null) {
    withDoc(() => {
      let axis = g?.axis || 'y', unit = 'px', pos = g ? g.pos : Math.round(doc.h / 2);
      const size = () => (axis === 'x' ? doc.w : doc.h); const toPx = () => (unit === '%' ? (pos / 100) * size() : pos);
      const posI = num({ value: pos, min: -100000, max: 100000, step: 1, width: 110, onChange: (v) => (pos = v) });
      const unitS = select({ options: [{ value: 'px', label: 'pixels' }, { value: '%', label: 'percent' }], value: unit, onChange: (v) => { const px = toPx(); unit = v; pos = v === '%' ? Math.round((px / size()) * 1000) / 10 : Math.round(px * 10) / 10; posI.value = pos; } });
      const axisS = segmented({ options: [{ value: 'y', label: 'Horizontal' }, { value: 'x', label: 'Vertical' }], value: axis, onChange: (v) => { if (unit === 'px' && !g && pos === Math.round(size() / 2)) { axis = v; pos = Math.round(size() / 2); posI.value = pos; } else axis = v; } });
      modal({ title: g ? 'Guide' : 'New guide', icon: 'ruler', width: 400, body: h('div.stack', field('Orientation', axisS), h('div.row', field('Position', posI), field('Unit', unitS)), h('div.small.muted', 'Horizontal guides are measured from the top, vertical guides from the left edge.')),
        actions: [g ? { label: 'Remove', danger: true, onClick: () => { setGuides(doc, doc.guides.filter((x) => x !== g).map((x) => ({ ...x })), 'Remove guide'); } } : null, { label: 'Cancel' },
          { label: g ? 'Move' : 'Add guide', primary: true, onClick: () => { if (!vp.guides) setPref('guides', true); const list = doc.guides.map((x) => (x === g ? { axis, pos: toPx() } : { ...x })); if (!g) list.push({ axis, pos: toPx() }); setGuides(doc, list, g ? 'Move guide' : 'Add guide'); } }].filter(Boolean) });
    });
  }
  const LAYOUTS = [
    { id: 'thirds', name: 'Rule of thirds', o: { cols: 3, colGutter: 0, rows: 3, rowGutter: 0, margin: 0, center: false } },
    { id: 'center', name: 'Center lines', o: { cols: 0, rows: 0, margin: 0, center: true } },
    { id: 'cols2', name: '2 columns', o: { cols: 2, colGutter: 40, rows: 0, margin: 60, center: false } },
    { id: 'cols3', name: '3 columns', o: { cols: 3, colGutter: 30, rows: 0, margin: 60, center: false } },
    { id: 'cols12', name: '12 columns', o: { cols: 12, colGutter: 20, rows: 0, margin: 60, center: false } },
    { id: 'safe', name: 'Safe margins (5%)', o: { cols: 0, rows: 0, margin: -5, center: false } },
  ];
  /** Columns, rows, gutters and margins as guides, shown on the picture while the dialog is open. */
  function guideLayoutDialog() {
    withDoc(() => {
      const o = { cols: 3, colGutter: 0, rows: 3, rowGutter: 0, margin: 0, center: false, replace: true, ...(vp.layout || {}) };
      const marginPx = () => (o.margin < 0 ? Math.round((Math.min(doc.w, doc.h) * -o.margin) / 100) : o.margin);
      const make = () => layoutGuides(doc.w, doc.h, { cols: o.cols, colGutter: o.colGutter, rows: o.rows, rowGutter: o.rowGutter, top: marginPx(), left: marginPx(), bottom: marginPx(), right: marginPx(), center: o.center });
      const preview = () => { layoutPreview = make(); view.drawOverlay(); count.textContent = `${layoutPreview.length} guide${layoutPreview.length === 1 ? '' : 's'}`; };
      const n = (k, min, max, w = 76) => num({ value: o[k], min, max, width: w, onChange: (v) => { o[k] = v; preview(); } });
      const inputs = { cols: n('cols', 0, 48), colGutter: n('colGutter', 0, 4000), rows: n('rows', 0, 48), rowGutter: n('rowGutter', 0, 4000), margin: n('margin', -40, 4000) };
      const count = h('span.small.muted');
      const presetRow = h('div.photo-layout-presets', LAYOUTS.map((L) => button({ label: L.name, size: 'sm', onClick: () => { Object.assign(o, { colGutter: 0, rowGutter: 0 }, L.o); for (const k in inputs) inputs[k].value = o[k]; centerT.set(!!o.center); preview(); } })));
      const centerT = toggle({ label: 'Center lines', value: !!o.center, onChange: (v) => { o.center = v; preview(); } });
      const replaceT = toggle({ label: 'Replace the guides already there', value: o.replace !== false, onChange: (v) => (o.replace = v) });
      preview();
      modal({ title: 'New guide layout', icon: 'layout-grid', width: 480, onClose: () => { layoutPreview = null; view.drawOverlay(); },
        body: h('div.stack', presetRow, h('div.row', field('Columns', inputs.cols), field('Gutter (px)', inputs.colGutter)), h('div.row', field('Rows', inputs.rows), field('Gutter (px)', inputs.rowGutter)),
          h('div.row', field('Margin (px)', inputs.margin), h('span.small.muted', { style: 'align-self:end;padding-bottom:6px' }, 'A negative margin is a percent of the shorter side.')), centerT, replaceT, count),
        actions: [{ label: 'Cancel' }, { label: 'Add guides', primary: true, onClick: () => { const list = make(); setViewPref('layout', { cols: o.cols, colGutter: o.colGutter, rows: o.rows, rowGutter: o.rowGutter, margin: o.margin, center: o.center, replace: o.replace }); vp = viewPrefs(); if (!vp.guides) setPref('guides', true); const base = o.replace ? [] : doc.guides.map((x) => ({ ...x })); for (const g of list) if (!base.some((b) => b.axis === g.axis && Math.abs(b.pos - g.pos) < 0.01)) base.push(g); setGuides(doc, base, 'Guide layout'); } }] });
    });
  }
  function guidesAroundLayer() {
    withDoc(() => {
      const l = doc.active; const b = l && unionBounds(doc, [l]);
      if (!b) { toast('This layer has no pixels to put guides around.', { kind: 'warn' }); return; }
      const list = doc.guides.map((x) => ({ ...x }));
      for (const g of [{ axis: 'x', pos: b.x }, { axis: 'x', pos: b.x + b.w / 2 }, { axis: 'x', pos: b.x + b.w }, { axis: 'y', pos: b.y }, { axis: 'y', pos: b.y + b.h / 2 }, { axis: 'y', pos: b.y + b.h }]) if (!list.some((x) => x.axis === g.axis && Math.abs(x.pos - g.pos) < 0.01)) list.push(g);
      if (!vp.guides) setPref('guides', true); setGuides(doc, list, 'Guides around layer');
    });
  }
  function viewSettingsDialog() {
    const o = { ...vp };
    const gridI = num({ value: o.gridSize, min: 2, max: 10000, width: 90, onChange: (v) => { o.gridSize = v; live(); } });
    const subI = num({ value: o.gridSub, min: 1, max: 20, width: 70, onChange: (v) => { o.gridSub = v; live(); } });
    const live = () => { for (const k of ['gridSize', 'gridSub', 'gridColor', 'guideColor', 'pixelGrid']) setViewPref(k, o[k]); vp = viewPrefs(); view.drawOverlay(); };
    modal({ title: 'Grid and guides', icon: 'grid-3x3', width: 420, body: h('div.stack',
      h('div.row', field('Grid line every (px)', gridI), field('Subdivisions', subI)),
      h('div.row', field('Grid color', colorInput({ value: o.gridColor, onInput: (v) => { o.gridColor = v; live(); } })), field('Guide color', colorInput({ value: o.guideColor, onInput: (v) => { o.guideColor = v; live(); } }))),
      toggle({ label: 'Pixel grid when zoomed in close', value: o.pixelGrid, onChange: (v) => { o.pixelGrid = v; live(); } }),
      !vp.grid ? button({ label: 'Show the grid', icon: 'grid-3x3', size: 'sm', onClick: (e) => { setPref('grid', true); e.currentTarget.remove(); } }) : null),
      actions: [{ label: 'Done', primary: true }] });
  }
  function viewItems() {
    const tg = (k) => () => setPref(k, !vp[k]);
    return [
      { label: 'Zoom in', icon: 'zoom-in', disabled: !doc, onClick: () => view.setZoom(view.zoom * 1.25) },
      { label: 'Zoom out', icon: 'zoom-out', disabled: !doc, onClick: () => view.setZoom(view.zoom / 1.25) },
      { label: 'Fit on screen', shortcut: 'Ctrl+0', disabled: !doc, onClick: () => view.fit() },
      { label: 'Actual size (100%)', shortcut: 'Ctrl+Alt+0', disabled: !doc, onClick: () => view.setZoom(1) },
      '-',
      { label: 'Rulers', icon: 'ruler', shortcut: 'Ctrl+R', checked: vp.rulers, onClick: tg('rulers') },
      { label: 'Grid', icon: 'grid-3x3', shortcut: "Ctrl+'", checked: vp.grid, onClick: tg('grid') },
      { label: 'Guides', shortcut: 'Ctrl+;', checked: vp.guides, onClick: tg('guides') },
      { label: 'Pixel grid (zoomed in)', checked: vp.pixelGrid, onClick: tg('pixelGrid') },
      '-',
      { label: 'Snap', icon: 'magnet', shortcut: 'Ctrl+Shift+;', checked: vp.snap, onClick: tg('snap') },
      { label: 'Snap to', submenu: () => [
        { label: 'Guides', checked: vp.snapGuides, onClick: tg('snapGuides') },
        { label: 'Grid', checked: vp.snapGrid, hint: vp.grid ? '' : 'when shown', onClick: tg('snapGrid') },
        { label: 'Layers (edges and centers)', checked: vp.snapLayers, onClick: tg('snapLayers') },
        { label: 'Picture edges and center', checked: vp.snapDoc, onClick: tg('snapDoc') },
        '-', { label: 'Hold Ctrl while dragging to not snap', disabled: true },
      ] },
      '-',
      { label: 'New guide…', icon: 'plus', disabled: !doc, onClick: () => guideDialog() },
      { label: 'New guide layout…', icon: 'layout-grid', disabled: !doc, onClick: guideLayoutDialog },
      { label: 'Guides around layer', icon: 'frame', disabled: !doc, onClick: guidesAroundLayer },
      { label: 'Lock guides', icon: 'lock', shortcut: 'Ctrl+Alt+;', checked: vp.lockGuides, onClick: tg('lockGuides') },
      { label: 'Clear guides', icon: 'trash-2', disabled: !doc?.guides.length, onClick: () => withDoc(() => setGuides(doc, [], 'Clear guides')) },
      '-',
      { label: 'Grid and guide settings…', icon: 'settings', onClick: viewSettingsDialog },
      '-',
      { label: 'Navigator', icon: 'compass', checked: vp.navigator, onClick: tg('navigator') },
      { label: 'Info (colors under the pointer)', icon: 'info', checked: vp.info, onClick: tg('info') },
      { label: 'Channels', icon: 'layers', disabled: !doc, onClick: () => { panel = 'channels'; renderPanel(); } },
    ];
  }

  /* ---------- Pointer & keyboard ---------- */
  let pointerDown = false;
  view.canvas.addEventListener('pointerdown', (e) => {
    if (!doc || guideDrag) return; if (e.button === 2) return;
    // While a filter with a center is open (spin blur, iris blur, lens flare…), clicking or dragging places the center.
    if (e.button === 0 && !spaceHand && filterHasCenter()) { view.canvas.setPointerCapture(e.pointerId); centerDrag = true; setFilterCenter(view.toDoc(e)); return; }
    // The Move tool drags guides (unless they are locked).
    if (e.button === 0 && !spaceHand && tool === 'move' && vp.guides && !vp.lockGuides) { const g = guideUnder(e); if (g) { startGuideDrag(e, g.axis, g, view.canvas); return; } }
    view.canvas.setPointerCapture(e.pointerId); pointerDown = true; doc.interactive = true;
    const t = e.button === 1 || spaceHand ? 'hand' : tool; tools[t].down?.(e, view.toDoc(e));
  });
  view.canvas.addEventListener('pointermove', (e) => {
    if (!doc || guideDrag) return; const p = view.toDoc(e); if (rulers.on) rulers.setCursor(p); showInfoAt(p);
    if (centerDrag) { setFilterCenter(p); return; }
    // A filter's center is being placed: a crosshair, and the tool doesn't react to hovering.
    const placing = filterHasCenter() && !pointerDown;
    if (placing !== centerCursor) { centerCursor = placing; view.canvas.style.cursor = placing ? 'crosshair' : tools[tool].cursor || 'default'; }
    if (placing) return;
    if (!pointerDown && tool === 'move' && !spaceHand) guideHover(e);
    const t = spaceHand || (pointerDown && e.buttons === 4) ? 'hand' : tool; tools[t].move?.(e, p);
  });
  view.canvas.addEventListener('pointerup', (e) => { if (!doc || guideDrag) return; if (centerDrag) { centerDrag = false; if (centerLayer()) setFilterCenter(view.toDoc(e), true); return; } pointerDown = false; doc.interactive = false; const t = spaceHand ? 'hand' : tool; tools[t].up?.(e, view.toDoc(e)); sharpen(); });
  view.canvas.addEventListener('pointercancel', () => { pointerDown = false; if (doc) { doc.interactive = false; tools[tool].abort?.(); sharpen(); } });
  view.canvas.addEventListener('pointerleave', () => { T.cursor = null; rulers.setCursor(null); showInfoAt(null); if (tool === 'aiselect') smartHover(null); view.draw(); });
  view.canvas.addEventListener('dblclick', (e) => { if (!doc || tool !== 'move' || !vp.guides) return; const g = guideUnder(e); if (g) guideDialog(g); });
  view.canvas.addEventListener('wheel', (e) => {
    if (!doc) return; e.preventDefault(); const r = view.canvas.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) view.setZoom(view.zoom * Math.exp(-e.deltaY * 0.0022), e.clientX - r.left, e.clientY - r.top);
    else { view.panX -= e.deltaX; view.panY -= e.deltaY; view.draw(); }
  }, { passive: false });
  view.canvas.addEventListener('contextmenu', (e) => {
    if (!doc) return; e.preventDefault();
    if (tool === 'aiselect') return contextMenu(e, engineMenu(() => { renderOptions(); toast('AI Select will use ' + engineLabel()); }));
    contextMenu(e, canvasMenu());
  });
  view.canvas.addEventListener('dblclick', (e) => { if (tool === 'crop' && !T.cropStraighten && (T.cropPerspective ? T.cropQuad : T.cropRect)) applyCrop(); });
  const onKey = (e) => {
    if (shell.current !== 'photo' || isTyping(e) || document.querySelector('.modal-backdrop:not(.closing)')) return;
    if (e.key === ' ' && !spaceHand) { spaceHand = true; view.canvas.style.cursor = 'grab'; e.preventDefault(); return; }
    if (mod(e) && !e.shiftKey && e.key.toLowerCase() === 't') { e.preventDefault(); withDoc(() => setTool('transform')); return; }
    if (e.key === 'Enter' && mod(e) && tool === 'pen') { e.preventDefault(); const p = activePath(doc); if (p) pathToSelection(p, e); return; }
    if (e.key === 'Enter' && tools[tool].apply) { tools[tool].apply(); return; }
    if (e.key === 'Escape' && tools[tool].cancel) { tools[tool].cancel(); return; }
    if (mod(e) && doc && e.code === 'KeyC' && !e.altKey) { e.preventDefault(); copyPixels({ merged: e.shiftKey }); return; }
    if (mod(e) && doc && e.code === 'KeyX' && !e.altKey && !e.shiftKey) { e.preventDefault(); copyPixels({ cut: true }); return; }
    if (mod(e) && e.code === 'KeyV' && e.shiftKey) { e.preventDefault(); pasteCommand(e.altKey ? 'into' : 'inplace'); return; }
    if (mod(e) || e.altKey) return;
    if (tool === 'move' && doc && e.key.startsWith('Arrow')) { const k = e.shiftKey ? 10 : 1; const d = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[e.key]; if (d) { e.preventDefault(); tools.move.nudge(...d); return; } }
    if (e.key === '[') { if (tool === 'pencil') T.pencilSize = Math.max(1, T.pencilSize <= 10 ? T.pencilSize - 1 : Math.round(T.pencilSize * 0.85)); else if (tool === 'liquify') T.liquifySize = Math.max(10, Math.round(T.liquifySize * 0.85)); else if (tool === 'selbrush') T.selBrush.size = Math.max(2, Math.round(T.selBrush.size * 0.85)); else T.brush.size = Math.max(1, Math.round(T.brush.size * 0.85)); renderOptions(); view.draw(); return; }
    if (e.key === ']') { if (tool === 'pencil') T.pencilSize = Math.min(500, T.pencilSize < 10 ? T.pencilSize + 1 : Math.round(T.pencilSize * 1.18 + 1)); else if (tool === 'liquify') T.liquifySize = Math.min(2000, Math.round(T.liquifySize * 1.18 + 1)); else if (tool === 'selbrush') T.selBrush.size = Math.min(2000, Math.round(T.selBrush.size * 1.18 + 1)); else T.brush.size = Math.min(1500, Math.round(T.brush.size * 1.18 + 1)); renderOptions(); view.draw(); return; }
    if (e.key === 'Enter' && tool === 'crop' && (T.cropPerspective ? T.cropQuad : T.cropRect)) { applyCrop(); return; }
    if (e.key === 'Escape') { if (tool === 'crop') { T.cropRect = null; if (T.cropPerspective) T.cropQuad = defaultCropQuad(); view.draw(); } return; }
    if (tools[tool].onKey?.(e)) { e.preventDefault(); return; }
    if (e.shiftKey && e.key.toLowerCase() === 'l') { if (tool !== 'lasso') { setTool('lasso'); return; } const order = ['free', 'poly', 'magnetic']; tools.lasso.cancel(); T.lassoMode = order[(order.indexOf(T.lassoMode) + 1) % 3]; renderOptions(); toast({ free: 'Freehand lasso', poly: 'Polygon lasso', magnetic: 'Magnetic lasso' }[T.lassoMode], { ms: 1200 }); return; }
    if (!e.shiftKey && e.key.toLowerCase() === 'q') { withDoc(() => toggleQuickMask()); return; }
    if (e.key === 'x') { [T.fg, T.bg] = [T.bg, T.fg]; renderTools(); return; }
    if (e.key === 'd') { T.fg = '#ffffff'; T.bg = '#000000'; renderTools(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { clearSelectionArea(); return; }
    const k = (e.shiftKey ? 'shift+' : '') + e.key.toLowerCase();
    const id = Object.keys(tools).find((t) => tools[t].key === k); if (id) setTool(id);
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', (e) => { if (e.key === ' ') { spaceHand = false; view.canvas.style.cursor = tools[tool].cursor || 'default'; } });
  const modsChanged = (e) => {
    if (shell.current !== 'photo' || (e.key !== 'Alt' && e.key !== 'Shift')) return;
    if (tool === 'aiselect' && smart.last) { if (e.key === 'Alt') e.preventDefault(); smartHover(smart.last.p, e); }
    if (tool === 'selbrush' && e.key === 'Alt') { e.preventDefault(); T.selAlt = e.type === 'keydown'; view.drawOverlay(); }
  };
  window.addEventListener('keydown', modsChanged); window.addEventListener('keyup', modsChanged);
  window.addEventListener('paste', async (e) => {
    if (shell.current !== 'photo' || isTyping(e)) return;
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'));
    // Enterprise's own copy wins when the computer's clipboard could not take it and nothing else was copied since.
    if (doc && clip && !clip.sys && (!f || !clip.left)) { e.preventDefault(); pasteClip('normal'); return; }
    if (!f) return;
    e.preventDefault(); if (!doc) return openDoc(await PhotoDoc.fromImage(f, 'Pasted image'));
    const img = await loadImage(f);
    if (clip && sameAsClip(img)) pasteClip('normal'); else pasteImage(img);
  });

  /* ---------- Tools column ---------- */
  function setTool(id) { if (GROUP_OF[id]) groupPick[GROUP_OF[id]] = id; if (id !== tool) tools[tool]?.leave?.(); tool = id; T.cursor = null; tools[id].enter?.(); view.canvas.style.cursor = tools[id].cursor || 'default'; if (id === 'crop' && !T.cropRect && doc) T.cropRect = { x: 0, y: 0, w: doc.w, h: doc.h }; if (id === 'crop' && T.cropPerspective && !T.cropQuad && doc) T.cropQuad = defaultCropQuad(); renderTools(); renderOptions(); view.draw(); }
  function renderTools() {
    clear(vtools);
    for (const id of TOOL_ORDER) {
      if (id === '-') { vtools.append(h('div.vtools-sep')); continue; }
      const group = TOOL_GROUPS[id]; const shown = group ? (group.includes(tool) ? tool : groupPick[id]) : id; const t = tools[shown];
      const b = button({ icon: t.icon, title: t.tip + (group ? '. Right-click or hold for more' : ''), variant: 'ghost', active: group ? group.includes(tool) : tool === id, onClick: () => { if (b._held) { b._held = false; return; } setTool(shown); } });
      if (group) {
        b.classList.add('tool-group');
        const open = () => { const r = b.getBoundingClientRect(); contextMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.right + 4, clientY: r.top }, group.map((tid) => ({ label: tools[tid].name, icon: tools[tid].icon, shortcut: keyLabel(tools[tid].key), checked: tool === tid, onClick: () => setTool(tid) }))); };
        // A long press on a touch screen can also fire the browser's own context menu: open the list only once.
        b.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!b._held) open(); });
        let timer = 0; const stop = () => { clearTimeout(timer); timer = 0; };
        b.addEventListener('pointerdown', (e) => { if (e.button) return; stop(); b._held = false; timer = setTimeout(() => { timer = 0; b._held = true; open(); }, 420); });
        for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
      }
      if (id === 'aiselect') { b.classList.add('ai-tool'); b.addEventListener('contextmenu', (e) => contextMenu(e, engineMenu(() => { setTool('aiselect'); toast('AI Select will use ' + engineLabel()); }))); }
      vtools.append(b);
    }
    const fgI = colorInput({ value: T.fg, title: 'Foreground color', onInput: (c) => (T.fg = c) });
    const bgI = colorInput({ value: T.bg, title: 'Background color', onInput: (c) => (T.bg = c) });
    vtools.append(h('div.vtools-sep'), h('div.photo-colors', fgI, bgI, iconBtn('repeat', 'Swap colors (X)', () => { [T.fg, T.bg] = [T.bg, T.fg]; renderTools(); }, { size: 'sm' })),
      button({ icon: 'venetian-mask', title: 'Quick mask (Q): see the selection as a red film and paint it. White selects, black unselects', variant: 'ghost', active: !!doc?.quickMask, cls: 'photo-qm-btn', onClick: () => withDoc(() => toggleQuickMask()) }));
  }

  /* ---------- Tool options bar ---------- */
  function renderOptions() {
    clear(optionsBar);
    const t = tools[tool];
    optionsBar.append(h('div.photo-tool-name', icon(t.icon, 15), t.name), sep());
    if (doc?.quickMask) optionsBar.append(h('span.chip.qm-chip', { dataset: { tip: 'The red film covers what is not selected. Paint with white to select and black to unselect (X swaps the colors).' } }, icon('venetian-mask', 12), QM_TOOLS.includes(tool) ? 'Quick mask' : 'Quick mask: use the Brush to paint'),
      button({ label: 'Done', icon: 'check', size: 'sm', variant: 'primary', title: 'Use what you painted as the selection (Q)', onClick: () => toggleQuickMask(false) }), sep());
    const onMask = !doc?.quickMask && doc?.active?.mask && (doc.maskEdit || !!settingsLayer(doc.active));
    if (onMask && ['brush', 'pencil', 'eraser', 'fill', 'gradient'].includes(tool)) optionsBar.append(h('span.chip.mask-chip', { dataset: { tip: 'You are painting on the layer mask. Click the picture thumbnail in Layers to paint on the picture.' } }, icon('square-dashed', 13), 'Mask: white shows, black hides'), sep());
    const brushOpts = () => [
      h('span.opt-label', 'Size'), num({ value: T.brush.size, min: 1, max: 1500, width: 60, onChange: (v) => { T.brush.size = v; view.draw(); } }),
      slider({ min: 1, max: 400, value: Math.min(400, T.brush.size), onInput: (v) => { T.brush.size = v; view.draw(); }, cls: 'opt-slider' }).el,
      h('span.opt-label', 'Hardness'), slider({ min: 0, max: 100, value: T.brush.hardness * 100, unit: '%', onInput: (v) => (T.brush.hardness = v / 100), cls: 'opt-slider sm' }).el,
      h('span.opt-label', 'Opacity'), slider({ min: 1, max: 100, value: T.brush.opacity * 100, unit: '%', onInput: (v) => (T.brush.opacity = v / 100), cls: 'opt-slider sm' }).el,
    ];
    const pressureOpt = () => select({ options: [{ value: 'size', label: 'Pen pressure: size' }, { value: 'opacity', label: 'Pen pressure: opacity' }, { value: 'both', label: 'Pen pressure: both' }, { value: 'off', label: 'Pen pressure: off' }], value: T.brush.pressure, onChange: (v) => (T.brush.pressure = v) });
    switch (tool) {
      case 'aiselect': {
        optionsBar.append(
          button({ label: engineLabel(), icon: 'brain', iconRight: 'chevron-down', size: 'sm', title: 'Choose the AI (or right-click the tool)', onClick: (e) => dropdown(e.currentTarget, engineMenu(() => { smartHover(null); renderOptions(); }), { minWidth: 340 }) }),
          doc?.selection ? null : h('span.opt-hint', currentEngine() === 'smart' ? 'Point at something to see it in blue, then click. Drag a box around it, too. Shift adds, Alt removes.' : 'Click a person or object. Shift adds, Alt removes.'), sep(),
          button({ label: 'Select subject', icon: 'scan-face', size: 'sm', onClick: () => selectSubject() }),
          ...smartKindButtons(),
          button({ label: 'Select sky', icon: 'cloud', size: 'sm', onClick: () => withDoc(() => { const img = compositeData(); doc.setSelection(selectSky(img), 'Select sky'); view.draw(); }) }),
          h('div.opt-prompt', textInput({ placeholder: 'Or type what to select…', onEnter: (v) => v.trim() && doAISelect([], null, v.trim()) })),
          ...selectionActions());
        [...optionsBar.childNodes].forEach((n) => { if (n.nodeType === 3) n.remove(); });
        break;
      }
      case 'selbrush': {
        const sb = T.selBrush; const setSize = (v) => { sb.size = v; view.drawOverlay(); };
        optionsBar.append(...[
          segmented({ options: [
            { value: 'add', label: 'Add', icon: 'plus', title: 'Paint over what to add. The edges snap to the picture.' },
            { value: 'remove', label: 'Remove', icon: 'minus', title: 'Paint over what to take away. The edges snap to the picture.' },
            { value: 'edges', label: 'Soft edges', icon: 'feather', title: 'Paint along hair, fur or a blurry edge so it blends in naturally.' }], value: sb.mode, onChange: (v) => { sb.mode = v; renderOptions(); view.drawOverlay(); } }),
          h('span.opt-label', 'Size'), num({ value: sb.size, min: 2, max: 2000, width: 60, onChange: setSize }),
          slider({ min: 2, max: 500, value: Math.min(500, sb.size), onInput: setSize, cls: 'opt-slider' }).el,
          sb.mode === 'edges' ? null : toggle({ label: 'Snap to edges', value: sb.snap, onChange: (v) => { sb.snap = v; renderOptions(); } }),
          sb.mode === 'edges' || sb.snap ? null : h('span.opt-label', 'Hardness'),
          sb.mode === 'edges' || sb.snap ? null : slider({ min: 0, max: 100, value: Math.round(sb.hardness * 100), unit: '%', onInput: (v) => (sb.hardness = v / 100), cls: 'opt-slider sm' }).el,
          doc?.selection && doc.selection.length ? null : h('span.opt-hint', sb.mode === 'edges' ? 'Select something first, then paint along its edge.' : 'Paint over something to select it. The edges snap to the picture.'),
          doc?.selection ? h('span.opt-hint', { edges: 'Paint along hair or fur.', add: 'Hold Alt to remove.', remove: 'Hold Alt to add.' }[sb.mode]) : null,
          ...selectionActions()].filter(Boolean));
        break;
      }
      case 'marquee': case 'ellipse': optionsBar.append(h('span.opt-hint', 'Drag to select. Shift adds, Alt subtracts.'), ...selectionActions()); break;
      case 'lasso':
        optionsBar.append(
          segmented({ options: [['free', 'Freehand', 'lasso', 'Drag around an area'], ['poly', 'Polygon', 'pentagon', 'Click from corner to corner'], ['magnetic', 'Magnetic', 'magnet', 'The line sticks to edges in the picture']].map(([value, label, ic, title]) => ({ value, label, icon: ic, title: title + ' (Shift+L switches)' })), value: T.lassoMode, onChange: (v) => { tools.lasso.cancel(); T.lassoMode = v; renderOptions(); } }),
          h('span.opt-hint', { free: 'Drag around an area. Shift adds, Alt subtracts.', poly: 'Click from corner to corner. Double-click, press Enter or click the first point to finish. Backspace removes a point.', magnetic: 'Click on an edge, then move along it: the line sticks to the edge. Click to pin it; double-click or Enter finishes.' }[T.lassoMode]),
          ...(tools.lasso.pending() ? [sep(), button({ label: 'Finish', icon: 'check', size: 'sm', variant: 'primary', title: 'Close the shape and select it (Enter)', onClick: () => tools.lasso.apply() }), button({ label: 'Remove last point', icon: 'undo-2', size: 'sm', variant: 'ghost', title: 'Backspace', onClick: () => tools.lasso.undoPoint() }), button({ label: 'Cancel', size: 'sm', variant: 'ghost', title: 'Esc', onClick: () => tools.lasso.cancel() })] : selectionActions()));
        break;
      case 'pen': {
        const paths = doc?.paths || []; const ap = activePath(doc);
        optionsBar.append(...[
          h('span.opt-label', 'Path'),
          paths.length ? select({ options: paths.map((p) => ({ value: p.id, label: p.name })), value: ap?.id || '', onChange: (v) => { doc.activePathId = v; tools.pen.reset(); view.draw(); renderOptions(); } }) : h('span.opt-hint', 'None yet'),
          iconBtn('plus', 'New path', () => newPath(), { size: 'sm' }),
          ap ? iconBtn('pencil', 'Rename path', () => renamePath(ap), { size: 'sm' }) : null,
          ap ? iconBtn('trash', 'Delete path', () => deletePath(ap), { size: 'sm' }) : null,
          ap ? sep() : null,
          ap ? button({ label: 'Make selection', icon: 'square-dashed', size: 'sm', title: 'Turn the path into a selection (Ctrl+Enter). Shift adds to the selection, Alt takes away', onClick: (e) => pathToSelection(ap, e) }) : null,
          ap ? button({ label: 'Fill', icon: 'paint-bucket', size: 'sm', title: 'Fill the path with the foreground color on a new layer', onClick: () => fillActivePath() }) : null,
          ap ? button({ label: 'Stroke', icon: 'brush', size: 'sm', title: `Draw along the path with the foreground color, ${T.brush.size}px wide (the brush size), on a new layer`, onClick: () => strokeActivePath() }) : null,
          ap && tools.pen.selected() ? button({ label: 'Delete point', icon: 'trash', size: 'sm', variant: 'ghost', title: 'Delete the chosen point (Backspace)', onClick: () => tools.pen.onKey({ key: 'Delete' }) && renderOptions() }) : null,
          ap && tools.pen.drawing?.() ? button({ label: 'Done', icon: 'check', size: 'sm', variant: 'ghost', title: 'Stop adding points to this shape (Enter)', onClick: () => tools.pen.apply() }) : null,
          doc?.selection ? button({ label: 'Path from selection', icon: 'spline', size: 'sm', title: 'Make a new path from the outline of the selection', onClick: () => pathFromSelection() }) : null,
          h('span.opt-hint', ap?.subs.length ? 'Click: corner. Drag: curve. Click the first point to close. Click a line to add a point; Alt-click a point: corner or curve.' : 'Click to place corners, or click and drag to make smooth curves.'),
        ].filter(Boolean));
        break;
      }
      case 'wand': optionsBar.append(h('span.opt-label', 'Tolerance'), slider({ min: 0, max: 100, value: T.wandTolerance, onInput: (v) => (T.wandTolerance = v), cls: 'opt-slider sm' }).el, toggle({ label: 'Contiguous', value: T.wandContiguous, onChange: (v) => (T.wandContiguous = v) }), toggle({ label: 'All layers', value: T.wandAllLayers, onChange: (v) => (T.wandAllLayers = v) }), ...selectionActions()); break;
      case 'brush': optionsBar.append(...brushOpts(), pressureOpt()); break;
      case 'pencil':
        optionsBar.append(h('span.opt-label', 'Size'), num({ value: T.pencilSize, min: 1, max: 500, width: 56, onChange: (v) => { T.pencilSize = v; view.draw(); } }),
          slider({ min: 1, max: 64, value: Math.min(64, T.pencilSize), onInput: (v) => { T.pencilSize = v; view.draw(); }, cls: 'opt-slider sm' }).el,
          h('span.opt-label', 'Opacity'), slider({ min: 1, max: 100, value: T.brush.opacity * 100, unit: '%', onInput: (v) => (T.brush.opacity = v / 100), cls: 'opt-slider sm' }).el,
          pressureOpt(), h('span.opt-hint', 'Hard edges with no smoothing, for pixel art and crisp lines.'));
        break;
      case 'historybrush':
        optionsBar.append(...brushOpts(), pressureOpt(), sep(), h('span.opt-label', 'Paints from'),
          button({ label: historySourceName(), icon: 'history', iconRight: 'chevron-right', size: 'sm', title: 'Choose the step in History: click the clock next to it', onClick: () => { panel = 'history'; renderPanel(true); } }));
        break;
      case 'patch':
        optionsBar.append(
          segmented({ options: [{ value: 'source', label: 'Source', title: 'Drag the area onto clean texture: that texture is copied into the area' }, { value: 'destination', label: 'Destination', title: 'Drag the area to where it should be copied' }], value: T.patchMode, onChange: (v) => { T.patchMode = v; renderOptions(); } }),
          h('span.opt-label', 'Color blend'), slider({ min: 0, max: 100, value: Math.round(T.patchBlend * 100), unit: '%', onInput: (v) => (T.patchBlend = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', !doc?.selection ? 'Draw around the area to fix.' : T.patchMode === 'source' ? 'Drag the area onto clean texture.' : 'Drag the area to where it should go.'),
          ...selectionActions());
        break;
      case 'camove':
        optionsBar.append(
          segmented({ options: [{ value: 'move', label: 'Move', icon: 'move', title: 'Move it, and fill in the place it left' }, { value: 'extend', label: 'Extend', icon: 'copy', title: 'Copy it to the new place and keep the original' }], value: T.camoveMode, onChange: (v) => (T.camoveMode = v) }),
          h('span.opt-label', 'Color blend'), slider({ min: 0, max: 100, value: Math.round(T.camoveBlend * 100), unit: '%', onInput: (v) => (T.camoveBlend = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', doc?.selection ? 'Drag it to its new place.' : 'Draw around it, leaving a little room.'),
          ...selectionActions());
        break;
      case 'redeye':
        optionsBar.append(h('span.opt-label', 'Pupil size'), slider({ min: 0, max: 100, value: Math.round(T.redEye.pupil * 100), unit: '%', onInput: (v) => (T.redEye.pupil = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-label', 'Darken'), slider({ min: 0, max: 100, value: Math.round(T.redEye.darken * 100), unit: '%', onInput: (v) => (T.redEye.darken = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', 'Click a red pupil, or drag a box around the eye.'));
        break;
      case 'tone': {
        const dodgeBurn = T.toneMode === 'dodge' || T.toneMode === 'burn';
        optionsBar.append(...[
          segmented({ options: [['dodge', 'Lighten', 'sun'], ['burn', 'Darken', 'moon'], ['saturate', 'More color', 'palette'], ['desaturate', 'Less color', 'droplet']].map(([value, label, ic]) => ({ value, label, icon: ic })), value: T.toneMode, onChange: (v) => { T.toneMode = v; renderOptions(); } }),
          dodgeBurn ? h('span.opt-label', 'Tones') : null,
          dodgeBurn ? segmented({ options: [{ value: 'shadows', label: 'Shadows' }, { value: 'mid', label: 'Midtones' }, { value: 'highlights', label: 'Highlights' }], value: T.toneRange, onChange: (v) => (T.toneRange = v) }) : null,
          h('span.opt-label', 'Size'), slider({ min: 1, max: 400, value: Math.min(400, T.brush.size), onInput: (v) => { T.brush.size = v; view.draw(); }, cls: 'opt-slider' }).el,
          h('span.opt-label', 'Strength'), slider({ min: 1, max: 100, value: Math.round(T.toneStrength * 100), unit: '%', onInput: (v) => (T.toneStrength = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', 'Hold Alt to do the opposite.')].filter(Boolean));
        break;
      }
      case 'smudge':
        optionsBar.append(
          segmented({ options: [['blur', 'Blur', 'droplet'], ['sharpen', 'Sharpen', 'triangle'], ['smudge', 'Smudge', 'pointer']].map(([value, label, ic]) => ({ value, label, icon: ic })), value: T.smudgeMode, onChange: (v) => { T.smudgeMode = v; renderOptions(); } }),
          h('span.opt-label', 'Size'), slider({ min: 1, max: 400, value: Math.min(400, T.brush.size), onInput: (v) => { T.brush.size = v; view.draw(); }, cls: 'opt-slider' }).el,
          h('span.opt-label', 'Strength'), slider({ min: 5, max: 100, value: Math.round(T.smudgeStrength * 100), unit: '%', onInput: (v) => (T.smudgeStrength = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', { blur: 'Paint to soften details, like skin or a busy background.', sharpen: 'Paint to bring out detail, like eyes.', smudge: 'Drag to push color, like a finger through wet paint.' }[T.smudgeMode]));
        break;
      case 'eraser': optionsBar.append(...brushOpts(), pressureOpt(), doc?.active?.lockAlpha && !doc.quickMask ? h('span.opt-hint', 'Transparent pixels are locked, so the eraser paints the background color.') : null); break;
      case 'clone': optionsBar.append(...brushOpts(), pressureOpt(), toggle({ label: 'Aligned', value: T.cloneAligned, onChange: (v) => { T.cloneAligned = v; T.cloneOffset = null; } }), toggle({ label: 'All layers', value: T.cloneSampleAll, onChange: (v) => (T.cloneSampleAll = v) }), h('span.opt-hint', 'Alt+click sets the source')); break;
      case 'heal': optionsBar.append(h('span.opt-label', 'Size'), slider({ min: 2, max: 400, value: T.brush.size, onInput: (v) => { T.brush.size = v; view.draw(); }, cls: 'opt-slider' }).el, h('span.opt-hint', 'Paint over a blemish, wire or object. Enterprise fills it in on this computer.')); break;
      case 'fill': optionsBar.append(h('span.opt-label', 'Tolerance'), slider({ min: 0, max: 100, value: T.wandTolerance, onInput: (v) => (T.wandTolerance = v), cls: 'opt-slider sm' }).el); break;
      case 'gradient': optionsBar.append(toggle({ label: 'Fade to transparent', value: !!T.gradientToTransparent, onChange: (v) => (T.gradientToTransparent = v) })); break;
      case 'shape': optionsBar.append(segmented({ options: ['rectangle', 'ellipse', 'triangle', 'star', 'line', 'arrow'].map((k) => ({ value: k, icon: { rectangle: 'square', ellipse: 'circle', triangle: 'triangle', star: 'star', line: 'minus', arrow: 'arrow-right' }[k], title: k })), value: T.shapeKind, onChange: (v) => (T.shapeKind = v) }), h('span.opt-label', 'Corner radius'), num({ value: T.shapeRadius, min: 0, max: 500, onChange: (v) => (T.shapeRadius = v) }), h('span.opt-label', 'Outline'), num({ value: T.shapeStroke, min: 0, max: 100, onChange: (v) => (T.shapeStroke = v) }), h('span.opt-hint', 'Fill uses the foreground color')); break;
      case 'text': optionsBar.append(h('span.opt-hint', 'Click to add text, or click existing text to edit it.')); break;
      case 'crop': {
        const modeSeg = segmented({ options: [{ value: 'rect', label: 'Crop', icon: 'crop', title: 'Trim to a rectangle' }, { value: 'perspective', label: 'Perspective', icon: 'scan', title: 'Straighten something flat photographed at an angle, like a page, sign or screen' }, { value: 'straighten', label: 'Straighten', icon: 'ruler', title: 'Draw along the horizon or a wall to level the picture' }], value: T.cropMode, onChange: (v) => { T.cropMode = v; if (v === 'perspective' && !T.cropQuad) T.cropQuad = defaultCropQuad(); view.draw(); renderOptions(); } });
        if (T.cropStraighten) { optionsBar.append(modeSeg, h('span.opt-hint', 'Drag along the horizon or a wall. The picture turns to make it level and crops the empty corners.'), sep(), button({ label: 'Rotate canvas…', icon: 'rotate-cw-square', size: 'sm', title: 'Turn the picture by any angle', onClick: () => rotateCanvasDialog() })); break; }
        if (T.cropPerspective) {
          optionsBar.append(modeSeg, h('span.opt-hint', 'Drag the 4 corners onto something flat, like a page, sign or screen. It comes out straight.'),
            sep(), button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', title: 'Apply (Enter)', onClick: () => applyCrop() }), button({ label: 'Reset corners', size: 'sm', variant: 'ghost', onClick: () => { T.cropQuad = defaultCropQuad(); view.draw(); } }), button({ label: 'Cancel', size: 'sm', variant: 'ghost', onClick: () => { T.cropQuad = null; T.cropMode = 'rect'; setTool('move'); } }));
          break;
        }
        const ratios = [['Free', 0], ['Original', -1], ['1:1', 1], ['4:5', 0.8], ['3:2', 1.5], ['16:9', 16 / 9], ['9:16', 9 / 16]];
        optionsBar.append(modeSeg, segmented({ options: ratios.map(([l, v]) => ({ value: String(v), label: l })), value: String(T.cropAspect), onChange: (v) => { let a = +v; if (a === -1) a = doc.w / doc.h; T.cropAspect = a; if (a && T.cropRect) { T.cropRect.h = T.cropRect.w / a; view.draw(); } } }),
          button({ label: 'AI suggest', icon: 'sparkles', size: 'sm', title: 'Find the best framing for this aspect ratio', onClick: () => withDoc(() => { const a = T.cropAspect || doc.w / doc.h; T.cropRect = smartCrop(compositeData(), a); view.draw(); }) }),
          sep(), button({ label: 'Apply crop', icon: 'check', size: 'sm', variant: 'primary', onClick: () => applyCrop() }), button({ label: 'Cancel', size: 'sm', variant: 'ghost', onClick: () => { T.cropRect = null; setTool('move'); } }));
        break;
      }
      case 'transform': {
        const st = tools.transform.state();
        if (!st) { optionsBar.append(h('span.opt-hint', 'Choose a layer with something on it, then drag the corners to resize it.')); break; }
        const modeSeg = st.text ? null : segmented({ options: [{ value: 'free', label: 'Free', icon: 'scaling', title: 'Resize and rotate' }, { value: 'distort', label: 'Distort', icon: 'vector-square', title: 'Drag each corner anywhere (or Ctrl-drag a corner in Free)' }, { value: 'perspective', label: 'Perspective', icon: 'scan', title: 'Corners move in pairs, like tilting the picture away from you' }], value: st.quad ? (T.tfMode === 'perspective' ? 'perspective' : 'distort') : 'free', onChange: (v) => tools.transform.setMode(v) });
        if (st.quad) {
          optionsBar.append(modeSeg, h('span.opt-hint', T.tfMode === 'perspective' ? 'Drag a corner: the corner next to it moves the opposite way. Drag inside to move.' : 'Drag any corner anywhere. Drag inside to move everything.'),
            button({ label: 'Fit to canvas', size: 'sm', variant: 'ghost', onClick: () => tools.transform.fitCanvas() }), button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => tools.transform.reset() }), sep(),
            button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', title: 'Apply (Enter)', onClick: () => tools.transform.apply() }), button({ label: 'Cancel', size: 'sm', variant: 'ghost', title: 'Cancel (Esc)', onClick: () => tools.transform.cancel() }));
          break;
        }
        const pct = (v) => Math.round(v * 1000) / 10;
        const wI = num({ value: pct(st.w / st.w0), min: 1, max: 5000, step: 1, width: 62, suffix: '%', title: 'Width', onChange: (v) => { const k = v / 100; tools.transform.set(T.tfKeep || st.text ? { w: st.w0 * k, h: st.h0 * k } : { w: st.w0 * k }); renderOptions(); } });
        const hI = num({ value: pct(st.h / st.h0), min: 1, max: 5000, step: 1, width: 62, suffix: '%', title: 'Height', onChange: (v) => { const k = v / 100; tools.transform.set(T.tfKeep || st.text ? { w: st.w0 * k, h: st.h0 * k } : { h: st.h0 * k }); renderOptions(); } });
        const items = [modeSeg, h('span.opt-label', 'Width'), wI, h('span.opt-label', 'Height'), hI,
          st.text ? null : h('span.opt-label', 'Angle'), st.text ? null : num({ value: Math.round(((st.rot * 180) / Math.PI) * 10) / 10, min: -360, max: 360, width: 58, suffix: '°', title: 'Rotation', onChange: (v) => { tools.transform.set({ rot: (v * Math.PI) / 180 }); renderOptions(); } }),
          toggle({ label: 'Keep proportions', value: T.tfKeep, onChange: (v) => (T.tfKeep = v) }),
          st.text ? null : iconBtn('flip-horizontal-2', 'Flip horizontally', () => { tools.transform.set({ flipX: !st.flipX }); renderOptions(); }, { size: 'sm' }),
          st.text ? null : iconBtn('flip-vertical-2', 'Flip vertically', () => { tools.transform.set({ flipY: !st.flipY }); renderOptions(); }, { size: 'sm' }),
          button({ label: 'Fit to canvas', size: 'sm', variant: 'ghost', onClick: () => tools.transform.fitCanvas() }),
          button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => tools.transform.reset() }), sep(),
          button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', title: 'Apply (Enter)', onClick: () => tools.transform.apply() }),
          button({ label: 'Cancel', size: 'sm', variant: 'ghost', title: 'Cancel (Esc)', onClick: () => tools.transform.cancel() })];
        optionsBar.append(...items.filter(Boolean));
        break;
      }
      case 'warp': {
        optionsBar.append(
          h('span.opt-label', 'Grid'), segmented({ options: [3, 4, 5].map((n) => ({ value: String(n), label: `${n}×${n}` })), value: String(T.warpN), onChange: (v) => tools.warp.setGrid(+v) }),
          h('span.opt-label', 'Shape'), select({ options: [{ value: '', label: 'Custom' }, ...Object.entries(WARP_PRESETS).map(([k, p]) => ({ value: k, label: p.label }))], value: T.warpPreset || '', onChange: (v) => { T.warpPreset = v; if (v) tools.warp.preset(v, T.warpAmount ?? 0.5); else tools.warp.reset(); } }),
          h('span.opt-label', 'Amount'), slider({ min: -100, max: 100, value: Math.round((T.warpAmount ?? 0.5) * 100), unit: '%', cls: 'opt-slider sm', onInput: (v) => { T.warpAmount = v / 100; if (T.warpPreset) tools.warp.preset(T.warpPreset, T.warpAmount); } }).el,
          button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => { T.warpPreset = ''; tools.warp.reset(); renderOptions(); } }), sep(),
          button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', title: 'Apply (Enter)', onClick: () => tools.warp.apply() }),
          button({ label: 'Cancel', size: 'sm', variant: 'ghost', title: 'Cancel (Esc)', onClick: () => tools.warp.cancel() }),
          h('span.opt-hint', 'Drag a point, or drag between points to bend smoothly.'));
        break;
      }
      case 'liquify': {
        optionsBar.append(
          segmented({ options: [['push', 'Push', 'move'], ['bloat', 'Enlarge', 'maximize-2'], ['pinch', 'Shrink', 'minimize-2'], ['twirl', 'Twirl', 'rotate-cw']].map(([value, label, ic]) => ({ value, label, icon: ic })), value: T.liquifyMode, onChange: (v) => (T.liquifyMode = v) }),
          h('span.opt-label', 'Size'), slider({ min: 10, max: 800, value: T.liquifySize, onInput: (v) => { T.liquifySize = v; view.draw(); }, cls: 'opt-slider' }).el,
          h('span.opt-label', 'Strength'), slider({ min: 5, max: 100, value: Math.round(T.liquifyStrength * 100), unit: '%', onInput: (v) => (T.liquifyStrength = v / 100), cls: 'opt-slider sm' }).el,
          h('span.opt-hint', 'Hold the mouse down to keep enlarging, shrinking or twirling. Alt twirls the other way.'));
        break;
      }
      default: optionsBar.append(h('span.opt-hint', t.tip));
    }
    genbar?.update();
  }
  /** "People" / "Animals" buttons once Smart Select has found some in this picture. */
  function smartKindButtons() {
    const si = smartOn() && smart.key === smartKey() ? smart.si : null; if (!si?.objects.length) return [];
    const n = (k) => si.objects.filter((o) => o.kind === k).length; const people = n('person'), animals = n('animal');
    return [
      people ? button({ label: people > 1 ? `People (${people})` : 'Person', icon: 'users', size: 'sm', title: 'Select every person Smart Select found', onClick: () => selectKind('person') }) : null,
      animals ? button({ label: animals > 1 ? `Animals (${animals})` : 'Animal', icon: 'rabbit', size: 'sm', title: 'Select every animal Smart Select found', onClick: () => selectKind('animal') }) : null,
    ].filter(Boolean);
  }
  function selectionActions() {
    if (!doc?.selection) return [];
    return [sep(),
      tool === 'selbrush' ? null : button({ label: 'Touch up', icon: 'selection-brush', size: 'sm', title: 'Add to it, take away from it or soften its edges with the Selection brush (Shift+A)', onClick: () => setTool('selbrush') }),
      button({ label: 'Invert', icon: 'repeat', size: 'sm', onClick: invertSelection }),
      button({ label: 'Refine', icon: 'sliders-horizontal', size: 'sm', onClick: (e) => refineMenu(e.currentTarget) }),
      button({ label: 'Remove background', icon: 'eraser', size: 'sm', onClick: () => keepSelectionOnly() }),
      button({ label: 'New layer', icon: 'layers', size: 'sm', title: 'Copy selection to a new layer (Ctrl+J)', onClick: () => layerFromSelection() }),
      ai.canMakeImages() ? button({ label: 'Generative fill', icon: 'sparkles', size: 'sm', title: 'Describe what should be in the selected area, or leave it empty to remove what is there', onClick: () => generativeFill() }) : null,
      iconBtn('x', 'Deselect (Ctrl+D)', () => { doc.setSelection(null, 'Deselect'); renderOptions(); view.draw(); }, { size: 'sm' })].filter(Boolean);
  }

  /* ---------- Documents ---------- */
  function withDoc(fn) { if (!doc) { toast('Open an image first.', { kind: 'warn' }); return; } return fn(); }
  function openDoc(d, { activate = true } = {}) {
    docs.push(d); d.onChange = (selOnly) => { if (d === doc) { view.draw(); if (!selOnly) { renderPanel(false); docStatus(); } renderOptions(); saveSoon(); } };
    if (activate) activate_(d); renderTabs(); saveSoon(); return d;
  }
  let lastStatus = '';
  function docStatus() { const d = doc; const t = d ? `${d.name} · ${d.w} × ${d.h}px · ${d.layers.length} layer${d.layers.length > 1 ? 's' : ''}` : ''; if (t !== lastStatus) { lastStatus = t; ctx.setStatus(t); } }
  function activate_(d) {
    if (d !== doc) tools[tool]?.leave?.();
    if (view.channel) { view.channel = null; chanChip.style.display = 'none'; }
    doc = d; previewSrc = null; adjust = defaultAdjust(); filterSel = null; T.cropRect = null; T.cropQuad = null; tools.pen.reset?.();
    view.setDoc(d); applyView(); zoomLabel.textContent = Math.round(view.zoom * 100) + '%'; if (d) tools[tool]?.enter?.();
    empty.style.display = d ? 'none' : ''; zoomLabel.style.display = d ? '' : 'none';
    renderTabs(); renderPanel(); renderOptions(); docStatus();
    state.activeId = d?.id || null;
  }
  async function closeDoc(d) {
    const i = docs.indexOf(d); if (i < 0) return; docs.splice(i, 1);
    await d.removeFrom(project); state.docs = state.docs.filter((m) => m.id !== d.id); project.touch('photo');
    activate_(docs[Math.min(i, docs.length - 1)] || null); renderTabs();
  }
  function renderTabs() {
    clear(tabsBar);
    for (const d of docs) tabsBar.append(h('div', { class: 'photo-doctab' + (d === doc ? ' on' : ''), onclick: () => activate_(d) }, icon('image', 13), h('span', d.name), iconBtn('x', 'Close', (e) => { e.stopPropagation(); closeDoc(d); }, { size: 'sm' })));
    tabsBar.append(iconBtn('plus', 'New or open', (e) => dropdown(e.currentTarget, [{ label: 'Open image…', icon: 'folder-open', shortcut: 'Ctrl+Shift+O', onClick: openFile }, { label: 'New canvas…', icon: 'file-plus', onClick: newDialog }, { label: 'From media library', icon: 'images', submenu: () => mediaItems() }]), { size: 'sm' }));
    tabsBar.style.display = docs.length ? '' : 'none';
  }
  function mediaItems() { const imgs = project.assets.list('image'); return imgs.length ? imgs.slice(-20).reverse().map((a) => ({ label: a.name, icon: 'image', onClick: () => openAsset(a.id) })) : [{ label: 'No images in this project yet', disabled: true }]; }
  async function openAsset(id) { const a = project.assets.get(id); const b = await project.assets.blob(id); if (b) openDoc(await PhotoDoc.fromImage(b, (a?.name || 'Image').replace(/\.\w+$/, ''))); }
  async function openFile() {
    const files = await platform.openFiles({ accept: 'image/*,.psd', multiple: true });
    for (const f of files) {
      if (isPSD(f)) { await openPSD(f); continue; }
      try { openDoc(await PhotoDoc.fromImage(f, f.name.replace(/\.\w+$/, ''))); project.assets.add(f); } catch { toast(`Could not open “${f.name}”. Enterprise Photo opens PNG, JPEG, WebP, GIF, BMP, AVIF and Photoshop (.psd) files.`, { kind: 'error', ms: 6000 }); }
    }
  }
  /** Open a PSD file with its layers, folders, clipping masks, masks, opacity and blend modes. */
  async function openPSD(file) {
    const busy = toast('Opening ' + file.name + '…', { ms: 0 });
    try {
      const psd = await readPSD(await file.arrayBuffer());
      const d = new PhotoDoc({ name: file.name.replace(/\.psd$/i, ''), w: psd.width, h: psd.height });
      const putMask = (l, m) => { // PSD masks: a rectangle of gray values plus a color for everything outside it
        if (!m) return; const c = makeMask(d.w, d.h, m.def >= 128); const x = c.getContext('2d');
        if (m.data && m.width > 0 && m.height > 0) { const id = x.createImageData(m.width, m.height); for (let i = 0; i < m.data.length; i++) { const j = i * 4; id.data[j] = id.data[j + 1] = id.data[j + 2] = 255; id.data[j + 3] = m.data[i]; } x.putImageData(id, m.left, m.top); }
        l.mask = c; l.maskOn = !m.disabled;
      };
      if (!psd.layers.length) { const l = d.addLayer({ name: 'Background', record: false }); if (psd.merged) l.canvas.getContext('2d').putImageData(psd.merged, 0, 0); }
      const folders = new Map(); const links = [];
      for (const L of psd.layers) { // bottom first; a folder comes right after the layers in it
        const at = d.layers.length;
        const l = L.group ? d.addLayer({ type: 'group', name: L.name || 'Group', index: at, record: false })
          : L.adj ? d.addLayer({ type: 'adjust', adj: L.adj, name: L.name, index: at, record: false }) : d.addLayer({ name: L.name || 'Layer', index: at, record: false });
        if (!L.adj && !L.group && L.pixels && L.width > 0 && L.height > 0) l.canvas.getContext('2d').putImageData(new ImageData(L.pixels, L.width, L.height), L.left, L.top);
        l.opacity = L.opacity; l.blend = L.blend; l.visible = !L.hidden; l.clip = !!L.clip; l.fillOpacity = L.fillOpacity ?? 1; if (L.lockAlpha && !L.group) l.lockAlpha = true;
        if (L.group) { l.collapsed = !!L.collapsed; folders.set(L.key, l.id); }
        putMask(l, L.mask); links.push([l, L.parentKey]);
      }
      for (const [l, key] of links) l.parent = key != null ? folders.get(key) || null : null;
      d.fixTree(); d.activeId = d.layers[d.layers.length - 1]?.id;
      d.history.clear(); d.maskEdit = false; d.render(); openDoc(d);
      if (psd.notes.length) toast(psd.notes.join(' '), { kind: 'warn', ms: 9000 });
    } catch (e) { toast(e.message || 'Could not open that PSD file.', { kind: 'error' }); } finally { busy(); }
  }
  function newDialog() {
    const presets = [['HD 1920 × 1080', 1920, 1080], ['Square 1080 × 1080', 1080, 1080], ['Story 1080 × 1920', 1080, 1920], ['4K 3840 × 2160', 3840, 2160], ['A4 print 2480 × 3508', 2480, 3508], ['Thumbnail 1280 × 720', 1280, 720]];
    let w = 1920, hgt = 1080, bgMode = 'white', bgColor = '#ffffff';
    const wI = num({ value: w, min: 1, max: 12000, width: 90, onChange: (v) => (w = v) }), hI = num({ value: hgt, min: 1, max: 12000, width: 90, onChange: (v) => (hgt = v) });
    modal({ title: 'New canvas', icon: 'file-plus', width: 520, body: h('div.stack',
      h('div.preset-list', presets.map(([n, pw, ph]) => h('button.chip', { type: 'button', onclick: () => { w = pw; hgt = ph; wI.value = pw; hI.value = ph; } }, n))),
      h('div.row', field('Width', wI), field('Height', hI)),
      field('Background', segmented({ options: [{ value: 'white', label: 'White' }, { value: 'transparent', label: 'Transparent' }, { value: 'color', label: 'Color' }], value: 'white', onChange: (v) => (bgMode = v) })),
      field('Color', colorInput({ value: bgColor, onChange: (v) => (bgColor = v) }))),
      actions: [{ label: 'Cancel' }, { label: 'Create', primary: true, onClick: () => openDoc(PhotoDoc.blank(w, hgt, bgMode === 'white' ? '#ffffff' : bgMode === 'color' ? bgColor : null, 'Untitled ' + (docs.length + 1))) }] });
  }
  function exportDialog() {
    withDoc(() => {
      let fmt = 'image/png', q = 92, scale = 1, compress = true;
      const qS = slider({ label: 'Quality', min: 30, max: 100, value: q, unit: '%', onInput: (v) => (q = v) });
      const sizeS = segmented({ options: [{ value: '0.5', label: '50%' }, { value: '1', label: '100%' }, { value: '2', label: '200%' }], value: '1', onChange: (v) => { scale = +v; info(); } });
      const compT = toggle({ label: 'Compress (smaller file, no quality loss)', value: true, onChange: (v) => (compress = v) });
      const note = h('div.muted.small'); const sizeF = field('Size', sizeS);
      const info = () => {
        const psd = fmt === 'psd'; const lossy = fmt === 'image/jpeg' || fmt === 'image/webp';
        qS.el.style.display = lossy ? '' : 'none'; compT.style.display = fmt === 'image/tiff' ? '' : 'none'; sizeF.style.display = psd ? 'none' : '';
        const adj = doc.layers.some((l) => l.type === 'adjust'); const fx = doc.layers.some((l) => hasFx(l.fx)); const fills = doc.layers.some((l) => l.type === 'fill');
        const n = doc.layers.filter((l) => !isGroup(l)).length;
        note.textContent = psd ? `${doc.w} × ${doc.h}px with ${n} layer${n > 1 ? 's' : ''}, folders, clipping masks, layer masks, opacity and blend modes. Opens in most photo editors that read PSD files.${adj ? ' Adjustment layers are saved as picture layers that look the same.' : ''}${fx ? ' Layer styles are saved as part of the layer’s pixels (same look, but no longer editable as a style).' : ''}${fills ? ' Fill layers are saved as picture layers.' : ''}`
          : `${Math.round(doc.w * scale)} × ${Math.round(doc.h * scale)}px. ` + ({ 'image/png': 'PNG keeps transparency.', 'image/jpeg': 'JPEG is smallest for photos (no transparency).', 'image/webp': 'WebP is small and keeps transparency.', 'image/tiff': 'TIFF is lossless and used for print. Keeps transparency.' }[fmt]);
      };
      modal({ title: 'Export image', icon: 'download', width: 480, body: h('div.stack',
        field('Format', segmented({ options: [{ value: 'image/png', label: 'PNG' }, { value: 'image/jpeg', label: 'JPEG' }, { value: 'image/webp', label: 'WebP' }, { value: 'image/tiff', label: 'TIFF' }, { value: 'psd', label: 'PSD (layers)' }], value: fmt, onChange: (v) => { fmt = v; info(); } })),
        sizeF, qS.el, compT, note),
        actions: [{ label: 'Cancel' }, { label: 'Export', primary: true, onClick: () => exportAs(fmt, { q, scale, compress }) }] });
      info();
    });
  }
  async function exportAs(fmt, { q = 92, scale = 1, compress = true } = {}) {
    const busy = fmt === 'psd' || fmt === 'image/tiff' ? toast('Preparing the file…', { ms: 0 }) : null;
    try {
      if (fmt === 'psd') { await platform.download(psdBlob(), `${doc.name}.psd`); return; }
      if (fmt === 'image/tiff') {
        let c = doc.flatten(); if (scale !== 1) { const s = makeCanvas(Math.round(c.width * scale), Math.round(c.height * scale)); const x = s.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, s.width, s.height); c = s; }
        await platform.download(await writeTIFF(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height), { compress }), `${doc.name}.tif`); return;
      }
      const b = await doc.toBlob(fmt, q / 100, scale); await platform.download(b, `${doc.name}.${fmt.split('/')[1].replace('jpeg', 'jpg')}`);
    } catch (e) { toast(e.message || 'Export failed.', { kind: 'error' }); } finally { busy?.(); }
  }
  /** A layered PSD file of the open image: folders and clipping masks are kept; styles, fill and adjustment layers become pixels that look the same. */
  function psdBlob() {
    const get = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h);
    const maskOf = (l) => { if (!l.mask) return null; const d = get(l.mask).data; const m = new Uint8Array(doc.w * doc.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3]; return m; };
    const kids = doc.childMap(); const layers = [];
    const walk = (pid) => {
      for (const l of kids.get(pid) || []) {
        const base = { name: l.name, opacity: l.opacity, hidden: !l.visible, clip: !!l.clip };
        if (isGroup(l) && !hasFx(l.fx)) {
          layers.push({ name: '</Layer group>', section: 'end', imageData: null, opacity: 1, blend: 'source-over' });
          walk(l.id);
          layers.push({ ...base, section: l.collapsed ? 'closed' : 'open', imageData: null, blend: l.blend, mask: maskOf(l), maskDisabled: l.maskOn === false, fillOpacity: l.fillOpacity ?? 1 });
        } else if (l.type === 'adjust') { // other apps cannot use Enterprise's adjustment layers: save how it looks as a picture layer
          const under = doc.compositeUnder(l); const out = makeCanvas(doc.w, doc.h); const x = out.getContext('2d'); x.drawImage(under, 0, 0);
          const look = l.adj?.kind === 'filter' ? renderFilterAdj(under, l.adj, l.blend) : l.adj && !isIdentity(l.adj) ? renderAdjustment(under, l.adj, l.blend) : null; if (look) { x.globalCompositeOperation = 'source-atop'; x.drawImage(look, 0, 0); }
          layers.push({ ...base, name: `${l.name} (adjustment, flattened)`, imageData: get(out), blend: 'source-over', mask: maskOf(l), maskDisabled: l.maskOn === false });
        } else if (hasFx(l.fx)) { // a styled layer (or folder): its whole look, mask and fill opacity included
          layers.push({ ...base, imageData: get(doc.renderAlone(l, { kids })), blend: l.blend === 'pass-through' ? 'source-over' : l.blend });
        } else layers.push({ ...base, imageData: get(l.canvas), blend: l.blend, mask: maskOf(l), maskDisabled: l.maskOn === false, fillOpacity: l.fillOpacity ?? 1, lockAlpha: !!l.lockAlpha });
      }
    };
    walk('');
    return writePSD({ width: doc.w, height: doc.h, layers, merged: get(doc.flatten()) });
  }
  async function saveToLibrary() { await withDoc(async () => { const b = await doc.toBlob(); await project.assets.add(b, { name: doc.name + '.png' }); toast('Saved to the project’s media library', { kind: 'ok' }); }); }

  /* ---------- Persistence ---------- */
  const saveSoon = debounce(async () => {
    try { const metas = []; for (const d of docs) metas.push(await d.save(project)); state.docs = metas; state.activeId = doc?.id || null; project.touch('photo'); if (doc) project.setThumb?.(thumbOf(doc)); } catch (e) { console.warn('photo save', e); }
  }, 2500);
  function thumbOf(d) { const c = makeCanvas(240, Math.round((240 * d.h) / d.w)); c.getContext('2d').drawImage(d.composite, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7); }
  async function loadState() {
    docs = []; doc = null;
    for (const m of state.docs || []) { try { const d = await PhotoDoc.load(m, project); openDoc(d, { activate: false }); } catch (e) { console.warn('could not load photo doc', e); } }
    activate_(docs.find((d) => d.id === state.activeId) || docs[0] || null);
  }

  /* ---------- Selection helpers ---------- */
  function compositeData() { return doc.composite.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h); }
  async function doAISelect(points, e, prompt, box) {
    await withDoc(async () => {
      // Smart Select: use exactly what the preview showed, when it showed something.
      let shown = !box && !prompt && points.length === 1 ? smartShownAt(points[0]) : null;
      smartHover(null);
      // Someone holding a cat comes back as one shape at first, then is told apart: wait for that, then take
      // what is under the click.
      const si = shown && smart.si, o = si?.objectAt(points[0].x, points[0].y);
      if (o && o.kind !== 'object' && o.mask === shown) { await si.shapeOf(o); const now = si.objectAt(points[0].x, points[0].y); if (now?.mask) shown = now.mask; }
      const busy = shown ? () => { } : toast('AI Select is working… (' + engineLabel() + ')', { ms: 0 });
      try {
        const edge = learn.pref('photo.selectEdges', 'natural');
        const mask = shown ? fullMask(shown, doc.w, doc.h, doc.composite, { edge })
          : await runAISelect({ image: compositeData(), canvas: doc.composite, points, box, prompt, edge, cacheKey: smartKey(), onProgress: (p, t) => t && ctx.setStatus(t) });
        let m = mask;
        if (doc.selection && e && (e.shiftKey || e.altKey)) { const s = doc.selection; m = new Float32Array(mask.length); for (let i = 0; i < m.length; i++) m[i] = e.altKey ? Math.max(0, s[i] - mask[i]) : Math.max(s[i], mask[i]); }
        doc.setSelection(m, 'AI Select'); renderOptions(); view.draw();
        ctx.setStatus('Selected. Touch it up with the Selection brush (Shift+A), or try Remove background, Blur background or Generative fill.');
        learn.signal('photo.ai-select');
      } catch (err) { toast(err.message, { kind: 'error' }); }
      finally { busy(); }
    });
  }
  /* ---------- Smart Select: live preview of what a click would select ---------- */
  const smart = { si: null, key: null, last: null, live: null, timer: 0, toast: null, failedKey: null };
  const smartKey = () => (doc ? doc.id + ':' + doc.pixelVersion : '');
  const smartOn = () => !!doc && tool === 'aiselect' && currentEngine() === 'smart';
  /** The analyzed picture for the current image (analysis starts the first time it's needed). */
  function smartImage() {
    if (!smartOn()) return null;
    const key = smartKey();
    if (smart.failedKey === key) return null; // it could not start (offline?): clicking still works with the fallback
    if (smart.key !== key || !smart.si || smart.si.disposed) {
      const si = smartImageFor(doc.composite, key); smart.si = si; smart.key = key; smart.live = null;
      si.analyze({
        onProgress: (p, text) => {
          if (!smart.toast) smart.toast = toast(text, { ms: 0 });
          ctx.setStatus(`${text} ${Math.round(p * 100)}%`);
        },
      }).then(() => {
        if (smart.toast) { smart.toast(); smart.toast = null; ctx.setStatus(''); }
        if (smart.si !== si) return;
        si.prefetch(); renderOptions();
        if (smart.last) smartHover(smart.last.p, smart.last.mods);
        // Shapes that ran together (someone holding a cat) are told apart in the background: show the new ones.
        si.separate().then(() => { if (smart.si === si && smart.last) smartHover(smart.last.p, smart.last.mods); }, () => { });
      }, (err) => {
        if (smart.toast) { smart.toast(); smart.toast = null; ctx.setStatus(''); }
        if (smart.si === si) { smart.si = null; smart.key = null; smart.failedKey = key; view.setHover(null); }
        toast(err.message, { kind: 'warn', ms: 8000 });
      });
    }
    return smart.si;
  }
  const insideMask = (m, p) => { const x = Math.floor((p.x / doc.w) * m.w), y = Math.floor((p.y / doc.h) * m.h); return x >= 0 && y >= 0 && x < m.w && y < m.h && m.data[y * m.w + x] >= 128; };
  /** What the preview currently shows under point p (a traced mask), so a click selects exactly that. */
  function smartShownAt(p) {
    if (!smartOn() || !smart.si || smart.key !== smartKey()) return null;
    const o = smart.si.objectAt(p.x, p.y); if (o?.mask) return o.mask;
    if (!o && smart.live?.key === smart.key && insideMask(smart.live.m, p)) return smart.live.m;
    return null;
  }
  function hoverOf(m, label, p, subtract) {
    const c = (m._hover ||= {});
    const tintKey = subtract ? 'red' : 'blue';
    if (!c[tintKey]) c[tintKey] = maskTint(m.data, m.w, m.h, subtract ? { color: [255, 80, 80], alpha: 0.32 } : {});
    c.path ||= outlinePath(maskPolys(m), doc.w / m.w, doc.h / m.h);
    const hv = (c.hv ||= { path: c.path });
    hv.tint = c[tintKey]; hv.subtract = subtract; hv.label = label; hv.at = p; hv.box = null; hv.pending = false; hv.animate = false;
    return hv;
  }
  /** Pointer moved with AI Select (p in image pixels, or null when it left the picture or the tool). */
  function smartHover(p, e) {
    clearTimeout(smart.timer);
    if (!p) { smart.last = null; if (view.hover) view.setHover(null); return; }
    const mods = { altKey: !!e?.altKey, shiftKey: !!e?.shiftKey };
    smart.last = { p, mods };
    const si = smartImage(); if (!si) { if (view.hover) view.setHover(null); return; }
    if (p.x < 0 || p.y < 0 || p.x >= doc.w || p.y >= doc.h) { view.setHover(null); return; }
    const subtract = mods.altKey && !!doc.selection, adding = mods.shiftKey && !!doc.selection;
    const verb = subtract ? 'click to remove' : adding ? 'click to add' : 'click to select';
    if (!si.ready) { view.setHover({ label: 'Finding people, animals and objects…', at: p, subtract }); return; }
    const o = si.objectAt(p.x, p.y);
    if (o) {
      if (o.mask) { view.setHover(hoverOf(o.mask, `${o.name} · ${verb}`, p, subtract)); return; }
      view.setHover({ box: o.box, pending: true, animate: true, label: `${o.name} · finding the edges…`, at: p, subtract });
      si.maskFor(o, { prio: 3 }).then(() => { if (smart.last?.p === p) smartHover(p, mods); }, () => { });
      return;
    }
    // Not a person, animal or object the detector found: trace whatever is here (sky, wall, a shirt…).
    if (smart.live?.key === smart.key && insideMask(smart.live.m, p)) { view.setHover(hoverOf(smart.live.m, verb[0].toUpperCase() + verb.slice(1), p, subtract)); return; }
    if (smartLive()) {
      smart.timer = setTimeout(() => {
        si.segment({ points: [p], hover: true }).then((m) => {
          if (!m || smart.si !== si || !m.area) return;
          smart.live = { m, key: smart.key };
          if (smart.last) smartHover(smart.last.p, smart.last.mods);
        }, () => { });
      }, 35);
      if (view.hover?.tint) view.setHover({ label: verb[0].toUpperCase() + verb.slice(1), at: p, subtract });
    } else view.setHover({ label: subtract ? 'Click to remove what is here' : 'Click to select what is here', at: p, subtract });
  }
  /** Select every found person or every found animal (or whatever matches a kind). */
  async function selectKind(kind) {
    await withDoc(async () => {
      const si = smartImage(); if (!si) return;
      const busy = toast(kind === 'person' ? 'Selecting everyone…' : 'Selecting the animals…', { ms: 0 });
      try {
        await si.analyze();
        const list = si.objects.filter((o) => o.kind === kind);
        if (!list.length) { toast(kind === 'person' ? 'No people were found in this picture.' : 'No animals were found in this picture.', { kind: 'warn' }); return; }
        const shapes = await Promise.all(list.map((o) => si.shapeOf(o))); // told apart from the others first
        const m = unionMasks(shapes.filter((x, i) => x && !list[i].empty));
        doc.setSelection(fullMask(m, doc.w, doc.h, doc.composite, { edge: learn.pref('photo.selectEdges', 'natural') }), kind === 'person' ? 'Select people' : 'Select animals'); renderOptions(); view.draw();
        learn.signal('photo.ai-select');
      } catch (err) { toast(err.message, { kind: 'error' }); } finally { busy(); }
    });
  }

  async function selectSubject() {
    await withDoc(async () => {
      const busy = toast('Finding the main subject…', { ms: 0 });
      try { const eng = currentEngine(); const mask = await runAISelect({ engine: eng === 'sam' ? 'subject' : eng, image: compositeData(), canvas: doc.composite, cacheKey: smartKey(), edge: learn.pref('photo.selectEdges', 'natural') }); doc.setSelection(mask, 'Select subject'); learn.signal('photo.ai-select'); renderOptions(); view.draw(); }
      catch (err) { toast(err.message, { kind: 'error' }); } finally { busy(); }
    });
  }
  function invertSelection() {
    if (!doc) return;
    if (!doc.selection) { toast('Nothing is selected yet. Select an area first (AI Select, the marquee or lasso), then invert it to get everything else.', { ms: 4500 }); return; }
    doc.setSelection(Float32Array.from(doc.selection, (v) => 1 - v), 'Invert selection'); view.draw();
  }
  /* ---------- Copy and paste ---------- */
  // Enterprise keeps its own copy of what was copied (and where it came from, for Paste in place) and also puts the
  // picture on the computer's clipboard for other apps. `left`: the window lost focus since (something else may have
  // been copied); `sys`: the computer's clipboard took the picture.
  let clip = null;
  window.addEventListener('blur', () => { if (clip) clip.left = true; });
  /** The box around a selection (values above t), or null when it is empty. */
  function maskBounds(m, w, hh, t = 0.004) {
    let x0 = w, y0 = hh, x1 = -1, y1 = -1;
    for (let y = 0; y < hh; y++) {
      const o = y * w; let a = -1, b = -1;
      for (let x = 0; x < w; x++) if (m[o + x] > t) { a = x; break; }
      if (a < 0) continue; for (let x = w - 1; x >= a; x--) if (m[o + x] > t) { b = x; break; }
      if (a < x0) x0 = a; if (b > x1) x1 = b; if (y < y0) y0 = y; y1 = y;
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
  /** Copy (or cut) the selected pixels of the active layer, or of everything you see with `merged`. */
  function copyPixels({ merged = false, cut = false } = {}) {
    withDoc(() => {
      const l = doc.active;
      if (!merged && !hasPixels(l)) { toast(isGroup(l) ? 'This is a folder. Choose a layer inside it, or use Copy merged (Ctrl+Shift+C) to copy what you see.' : 'This layer holds settings, not pixels. Use Copy merged (Ctrl+Shift+C) to copy what you see.', { kind: 'warn', ms: 4500 }); return; }
      if (cut && (merged || !T.canPaint())) return;
      const b = doc.selection ? maskBounds(doc.selection, doc.w, doc.h) : { x: 0, y: 0, w: doc.w, h: doc.h };
      if (!b) { toast('The selection is empty.', { kind: 'warn' }); return; }
      if (merged) doc.render();
      const c = makeCanvas(b.w, b.h); const x = c.getContext('2d'); x.drawImage(merged ? doc.composite : l.canvas, -b.x, -b.y);
      if (doc.selection) { x.globalCompositeOperation = 'destination-in'; x.drawImage(selectionCanvas(doc), -b.x, -b.y); x.globalCompositeOperation = 'source-over'; }
      const cl = clip = { canvas: c, x: b.x, y: b.y, sys: false, left: false };
      canvasToBlob(c, 'image/png').then((blob) => navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])).then(() => { cl.sys = true; }).catch(() => {});
      if (cut) clearSelectionArea('Cut');
      toast(`${cut ? 'Cut' : 'Copied'} ${b.w} × ${b.h}px${merged ? ' of everything you see' : ''}. Paste with Ctrl+V.`, { ms: 2200 });
    });
  }
  /** Is a picture from the clipboard the one copied here (so Paste can put it back where it was)? */
  function sameAsClip(img) {
    if (!clip) return false; const w = clip.canvas.width, hh = clip.canvas.height;
    if ((img.naturalWidth || img.width) !== w || (img.naturalHeight || img.height) !== hh) return false;
    const t = makeCanvas(w, hh); const tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(img, 0, 0);
    const cx = clip.canvas.getContext('2d', { willReadFrequently: true });
    for (let k = 0; k < 48; k++) {
      const x = Math.floor((((k * 29) % 48) + 0.5) / 48 * w), y = Math.floor((k + 0.5) / 48 * hh);
      const a = tx.getImageData(x, y, 1, 1).data, b = cx.getImageData(x, y, 1, 1).data;
      if (Math.abs(a[3] - b[3]) > 6) return false;
      if (b[3] > 32 && (Math.abs(a[0] - b[0]) > 8 || Math.abs(a[1] - b[1]) > 8 || Math.abs(a[2] - b[2]) > 8)) return false;
    }
    return true;
  }
  /** The part of the picture you can see. */
  function visibleRect() {
    const r = stage.getBoundingClientRect(); const ax = -view.panX / view.zoom, ay = -view.panY / view.zoom;
    const x0 = clamp(ax, 0, doc.w), y0 = clamp(ay, 0, doc.h), x1 = clamp(ax + r.width / view.zoom, 0, doc.w), y1 = clamp(ay + r.height / view.zoom, 0, doc.h);
    return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
  }
  /** Put copied pixels on a new layer. mode: 'normal' (where they were, if that is in view; else the middle of the
   * view), 'inplace' (exactly where they were) or 'into' (inside the selection, which becomes the layer's mask). */
  function pasteClip(mode = 'normal', src = clip) {
    if (!src || !doc) return;
    const cw = src.canvas.width, ch = src.canvas.height; let x = src.x ?? 0, y = src.y ?? 0;
    const sel = mode === 'into' ? doc.selection && maskBounds(doc.selection, doc.w, doc.h) : null;
    if (mode === 'into' && !sel) { toast('Select an area first: Paste into puts the picture inside the selection.', { kind: 'warn', ms: 3500 }); return; }
    if (sel) { x = Math.round(sel.x + (sel.w - cw) / 2); y = Math.round(sel.y + (sel.h - ch) / 2); }
    else if (mode === 'normal' || src.x == null) {
      const v = visibleRect(); const ow = Math.min(x + cw, v.x + v.w) - Math.max(x, v.x), oh = Math.min(y + ch, v.y + v.h) - Math.max(y, v.y);
      const shown = src.x != null && ow > 0 && oh > 0 && (ow * oh) / (cw * ch) > 0.5;
      if (!shown) { x = Math.round(v.x + (v.w - cw) / 2); y = Math.round(v.y + (v.h - ch) / 2); }
    }
    const c = makeCanvas(doc.w, doc.h); c.getContext('2d').drawImage(src.canvas, x, y);
    doc.addLayer({ name: sel ? 'Pasted into selection' : 'Pasted', canvas: c, mask: sel ? doc.selectionMask() : null });
    if (sel) doc.setSelection(null, 'Deselect');
    renderPanel(); renderOptions(); view.draw();
  }
  /** A picture from another app: made to fit the canvas if it is bigger. */
  function pasteImage(img, mode = 'normal') {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height; const s = Math.min(1, doc.w / iw, doc.h / ih);
    const c = makeCanvas(Math.max(1, Math.round(iw * s)), Math.max(1, Math.round(ih * s))); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, 0, 0, c.width, c.height);
    pasteClip(mode === 'inplace' ? 'normal' : mode, { canvas: c, x: null, y: null });
  }
  /** Paste from the menu (or Ctrl+Shift+V): the computer's clipboard when it can be read, else Enterprise's copy. */
  async function pasteCommand(mode = 'normal') {
    let img = null, blob = null;
    if (!(clip && !clip.sys && !clip.left)) {
      try { for (const it of await navigator.clipboard.read()) { const t = it.types.find((k) => k.startsWith('image/')); if (t) { blob = await it.getType(t); img = await loadImage(blob); break; } } } catch { /* reading isn't allowed here: use Enterprise's own copy */ }
    }
    if (!doc) { if (blob) openDoc(await PhotoDoc.fromImage(blob, 'Pasted image')); else toast('Open an image first, or copy a picture to paste it as a new image.', { kind: 'warn' }); return; }
    if (img && !(clip && sameAsClip(img))) return pasteImage(img, mode);
    if (clip) return pasteClip(mode);
    toast('Nothing to paste yet. Copy part of a picture first (Ctrl+C).', { ms: 3000 });
  }

  /* ---------- Stroke ---------- */
  const strokePrefs = { width: 4, where: 'center', opacity: 100, newLayer: true };
  let strokePreview = null;
  function drawStrokePreview(c, v) { if (!strokePreview || !doc) return; c.save(); c.globalAlpha = strokePreview.alpha; c.imageSmoothingEnabled = true; c.drawImage(strokePreview.canvas, v.panX, v.panY, doc.w * v.zoom, doc.h * v.zoom); c.restore(); }
  /** A line of `px` pixels along the edge of mask m (w × hh), in a color, at an opacity (0–1). */
  function strokeCanvas(m, w, hh, px, where, color, alpha = 1) {
    const band = strokeBand(m, w, hh, px, where); const c = makeCanvas(w, hh); const x = c.getContext('2d'); const id = x.createImageData(w, hh); const [r, g, b] = hexToRgb(color);
    for (let i = 0; i < band.length; i++) { const j = i * 4; id.data[j] = r; id.data[j + 1] = g; id.data[j + 2] = b; id.data[j + 3] = band[i] * alpha * 255; }
    x.putImageData(id, 0, 0); return c;
  }
  /** Stroke the selection: o = { width, where, color, opacity (1–100), newLayer }. */
  function strokeSelection(o) {
    const c = strokeCanvas(doc.selection, doc.w, doc.h, o.width, o.where, o.color, o.opacity / 100);
    if (o.newLayer) doc.addLayer({ name: 'Stroke', canvas: c });
    else { if (!T.canPaint()) return false; const l = doc.active; const commit = doc.beginEdit(l, 'Stroke'); l.canvas.getContext('2d').drawImage(c, 0, 0); if (l.type === 'text') l.type = 'raster'; commit(); }
    renderPanel(); view.draw(); return true;
  }
  /** Edit > Stroke: a line along the edge of the selection, inside, centered on or outside it. */
  function strokeDialog() {
    withDoc(() => {
      if (!doc.selection) { toast('Select something first: Stroke draws a line along the edge of the selection.', { kind: 'warn', ms: 3500 }); return; }
      const o = { ...strokePrefs, color: T.fg || '#000000' }; const sel = doc.selection; const W = doc.w, H = doc.h; let closed = false;
      const s = Math.min(1, Math.sqrt(2e6 / (W * H))); const pw = Math.max(1, Math.round(W * s)), ph = Math.max(1, Math.round(H * s));
      const small = s < 1 ? resizeMask(sel, W, H, pw, ph) : sel;
      const preview = debounce(() => { if (closed) return; strokePreview = { canvas: strokeCanvas(small, pw, ph, Math.max(0.5, o.width * s), o.where, o.color), alpha: o.opacity / 100 }; view.drawOverlay(); }, 60);
      preview();
      modal({ title: 'Stroke', icon: 'square', width: 420, body: h('div.stack',
        h('div.small.muted', 'Draws a line along the edge of the selection.'),
        slider({ label: 'Width', min: 1, max: 250, value: o.width, unit: ' px', onInput: (v) => { o.width = v; preview(); } }).el,
        field('Color', colorInput({ value: o.color, onInput: (v) => { o.color = v; preview(); } })),
        field('Where', segmented({ options: [{ value: 'inside', label: 'Inside' }, { value: 'center', label: 'Center' }, { value: 'outside', label: 'Outside' }], value: o.where, onChange: (v) => { o.where = v; preview(); } })),
        slider({ label: 'Opacity', min: 1, max: 100, value: o.opacity, unit: '%', onInput: (v) => { o.opacity = v; if (strokePreview) { strokePreview.alpha = v / 100; view.drawOverlay(); } } }).el,
        toggle({ label: 'Put the stroke on a new layer', value: o.newLayer, onChange: (v) => { o.newLayer = v; } })),
      actions: [{ label: 'Cancel', value: false }, { label: 'Stroke', primary: true, value: true }],
      onClose: (ok) => {
        closed = true; preview.cancel(); strokePreview = null; view.drawOverlay();
        if (!ok) return; Object.assign(strokePrefs, { width: o.width, where: o.where, opacity: o.opacity, newLayer: o.newLayer });
        strokeSelection(o);
      } });
    });
  }

  /* ---------- Content-aware resize ---------- */
  /** What a content-aware resize keeps as it is, on a w × hh copy of the picture: the selection and/or skin tones. */
  function caProtect(w, hh, img, protSel, protSkin) {
    let p = protSel && doc.selection ? resizeMask(doc.selection, doc.w, doc.h, w, hh) : null;
    if (protSkin) { const sk = colorRangeSelect(img, { mode: 'skin', fuzz: 30 }); if (p) for (let i = 0; i < p.length; i++) p[i] = Math.max(p[i], sk[i]); else p = sk; }
    return p;
  }
  /** Resize the whole image to w2 × h2, taking out (or adding) what shows least. One undo step. */
  async function contentAwareResize(w2, h2, { protSel = !!doc.selection, protSkin = false, amount = 100 } = {}) {
    const W = doc.w, H = doc.h; if (w2 === W && h2 === H) return false;
    const busy = toast('Resizing…', { ms: 0 }); await new Promise((r) => setTimeout(r, 30));
    try {
      doc.render(); const k = Math.min(1, 560 / Math.max(W, H)); const sw = Math.max(2, Math.round(W * k)), sh = Math.max(2, Math.round(H * k));
      const sc = makeCanvas(sw, sh); const sx = sc.getContext('2d', { willReadFrequently: true }); sx.imageSmoothingQuality = 'high'; sx.drawImage(doc.composite, 0, 0, sw, sh); const img = sx.getImageData(0, 0, sw, sh);
      const plan = planContentAware(img, W, H, w2, h2, { protect: caProtect(sw, sh, img, protSel, protSkin) });
      const before = doc.structSnap(true);
      eachCanvas((src) => applyContentAware(src, plan, amount / 100));
      for (const l of doc.layers) if (l.type === 'text') l.type = 'raster';
      const kx = w2 / W, ky = h2 / H; mapGuides(doc, (g) => ({ ...g, pos: g.pos * (g.axis === 'x' ? kx : ky) }), w2, h2); mapPaths(doc, (q) => ({ x: q.x * kx, y: q.y * ky }));
      doc.w = w2; doc.h = h2; doc.selection = null; doc.refreshFills(); doc.pushStruct('Content-aware resize', before, true); doc.changed(); view.fit();
      toast(`Resized to ${w2} × ${h2}px.`, { kind: 'ok' }); return true;
    } catch (e) { toast('Could not resize: ' + e.message, { kind: 'error' }); return false; } finally { busy(); }
  }
  /** Image > Content-aware resize: change the picture's shape while people and important things keep theirs. */
  function contentAwareDialog() {
    withDoc(() => {
      const W = doc.w, H = doc.h, sel = doc.selection; let w2 = W, h2 = H, amount = 100, protSel = !!sel, protSkin = false;
      const t = thumbOf(300); const cv = h('canvas.photo-selprev'); const note = h('div.small.muted');
      const protectAt = (w, hh, img) => caProtect(w, hh, img, protSel, protSkin);
      const preview = debounce(() => {
        const tw2 = Math.max(2, Math.round((w2 * t.w) / W)), th2 = Math.max(2, Math.round((h2 * t.h) / H));
        const res = applyContentAware(t.canvas, planContentAware(t.img, t.w, t.h, tw2, th2, { protect: protectAt(t.w, t.h, t.img) }), amount / 100);
        cv.width = res.width; cv.height = res.height; cv.getContext('2d').drawImage(res, 0, 0);
        const pct = (a, b) => (a === b ? 'same' : (a > b ? '+' : '') + Math.round((a / b - 1) * 100) + '%');
        note.textContent = `${w2} × ${h2}px · width ${pct(w2, W)}, height ${pct(h2, H)}`;
      }, 140);
      const wI = num({ value: w2, min: 8, max: 16000, width: 90, onChange: (v) => { w2 = v; preview(); } });
      const hI = num({ value: h2, min: 8, max: 16000, width: 90, onChange: (v) => { h2 = v; preview(); } });
      const shape = (r) => { if (r < W / H) { h2 = H; w2 = Math.max(8, Math.round(H * r)); } else { w2 = W; h2 = Math.max(8, Math.round(W / r)); } wI.value = w2; hI.value = h2; preview(); };
      preview.flush();
      modal({ title: 'Content-aware resize', icon: 'scaling', width: 470, body: h('div.stack',
        h('div.small.muted', 'Changes the width or height by taking out (or adding) the parts that show least, like plain sky, walls or water, so people and shapes keep their proportions.'),
        h('div.row', field('Width', wI), field('Height', hI)),
        h('div.row.wrap', h('span.small.muted', 'Shape:'), ...[['Square', 1], ['4:5', 4 / 5], ['3:2', 3 / 2], ['16:9', 16 / 9], ['9:16', 9 / 16]].map(([label, r]) => button({ label, size: 'sm', variant: 'ghost', onClick: () => shape(r) }))),
        h('div.photo-selprev-wrap', cv), note,
        slider({ label: 'Content-aware amount', min: 0, max: 100, value: amount, unit: '%', onInput: (v) => { amount = v; preview(); } }).el,
        sel ? toggle({ label: 'Protect the selection (keep it from changing)', value: protSel, onChange: (v) => { protSel = v; preview(); } }) : h('div.small.muted', 'Tip: select people or things first (Select > Subject) to keep them from changing at all.'),
        toggle({ label: 'Protect skin tones', value: protSkin, onChange: (v) => { protSkin = v; preview(); } })),
      actions: [{ label: 'Cancel', value: false }, { label: 'Resize', primary: true, value: true }],
      onClose: async (ok) => {
        preview.cancel(); if (!ok || (w2 === W && h2 === H)) return;
        if (w2 * h2 > 120e6) { toast('That would make a very large image.', { kind: 'warn' }); return; }
        await contentAwareResize(w2, h2, { protSel, protSkin, amount });
      } });
    });
  }

  /* ---------- Trim, crop to selection, duplicate ---------- */
  /** Cut the whole picture (every layer, mask and saved selection) down to a rectangle. */
  function cropDocTo(x0, y0, w, hh, label) {
    const before = doc.structSnap(true);
    eachCanvas((src) => { const c = makeCanvas(w, hh); c.getContext('2d').drawImage(src, -x0, -y0); return c; });
    for (const l of doc.layers) if (l.text) { l.text.x -= x0; l.text.y -= y0; }
    mapGuides(doc, (g) => ({ ...g, pos: g.pos - (g.axis === 'x' ? x0 : y0) }), w, hh); mapPaths(doc, (q) => ({ x: q.x - x0, y: q.y - y0 }));
    doc.w = w; doc.h = hh; doc.selection = null; doc.refreshFills(); doc.pushStruct(label, before, true); doc.changed(); view.fit();
  }
  function cropToSelection() {
    withDoc(() => {
      const b = doc.selection && maskBounds(doc.selection, doc.w, doc.h, 0.5);
      if (!b) { toast('Select an area first, then crop the picture to it.', { kind: 'warn' }); return; }
      cropDocTo(b.x, b.y, b.w, b.h, 'Crop to selection');
    });
  }
  /** Cut away see-through edges (based 'transparent') or edges the color of the top-left ('tl') or bottom-right
   * ('br') pixel. Returns a message for the user. */
  function trimDoc(based = 'transparent', sides = { top: true, bottom: true, left: true, right: true }) {
    doc.render(); const d = compositeData().data; const W = doc.w, H = doc.h;
    const ref = based === 'tl' ? 0 : (W * H - 1) * 4; const rr = d[ref], rg = d[ref + 1], rb = d[ref + 2], ra = d[ref + 3];
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4; const keep = based === 'transparent' ? d[i + 3] > 0 : Math.abs(d[i] - rr) + Math.abs(d[i + 1] - rg) + Math.abs(d[i + 2] - rb) + Math.abs(d[i + 3] - ra) > 12;
      if (keep) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    }
    if (x1 < 0) return { ok: false, msg: 'Nothing would be left: the whole picture matches.' };
    if (!sides.left) x0 = 0; if (!sides.right) x1 = W - 1; if (!sides.top) y0 = 0; if (!sides.bottom) y1 = H - 1;
    const w = x1 - x0 + 1, hh = y1 - y0 + 1; if (w === W && hh === H) return { ok: false, msg: 'There was nothing to trim.' };
    cropDocTo(x0, y0, w, hh, 'Trim'); return { ok: true, msg: `Trimmed to ${w} × ${hh}px.` };
  }
  /** Image > Trim: cut away see-through or plain edges. */
  function trimDialog() {
    withDoc(() => {
      let based = 'transparent'; const sides = { top: true, bottom: true, left: true, right: true };
      modal({ title: 'Trim', icon: 'crop', width: 400, body: h('div.stack',
        h('div.small.muted', 'Cuts away empty or plain edges around the picture.'),
        field('Based on', select({ options: [{ value: 'transparent', label: 'See-through pixels' }, { value: 'tl', label: 'Top-left pixel color' }, { value: 'br', label: 'Bottom-right pixel color' }], value: based, onChange: (v) => { based = v; } })),
        h('div.row.wrap', ...['top', 'bottom', 'left', 'right'].map((k) => toggle({ label: k[0].toUpperCase() + k.slice(1), value: true, onChange: (v) => { sides[k] = v; } })))),
      actions: [{ label: 'Cancel', value: false }, { label: 'Trim', primary: true, value: true }],
      onClose: (ok) => {
        if (!ok) return; const r = trimDoc(based, sides);
        toast(r.msg, { kind: r.ok ? 'ok' : 'warn', ms: r.ok ? 3000 : 2500 });
      } });
    });
  }
  /** Image > Duplicate: a copy of the whole image (layers, masks, guides, saved selections) as a new image. */
  function duplicateDoc() {
    withDoc(() => {
      const d = new PhotoDoc({ name: doc.name + ' copy', w: doc.w, h: doc.h });
      d.restoreStruct(doc.structSnap(true)); d.selection = doc.selection ? Float32Array.from(doc.selection) : null; d.history.clear(); d.render();
      openDoc(d); toast('Made a copy as a new image.', { kind: 'ok', ms: 2000 });
    });
  }

  /* ---------- Auto tone, contrast and color ---------- */
  /** kind: 'tone' (each color stretched to the full range), 'contrast' (all together, colors unchanged) or 'color'
   * (stretched, with neutral middle tones). Works on the active layer, inside the selection if there is one. */
  function autoTone(kind) {
    withDoc(() => {
      const l = doc.active; if (!hasPixels(l) || !T.canPaint()) return;
      const W = doc.w, H = doc.h, n = W * H; const x = l.canvas.getContext('2d', { willReadFrequently: true }); const id = x.getImageData(0, 0, W, H); const d = id.data; const sel = doc.selection;
      const hist = [new Float64Array(256), new Float64Array(256), new Float64Array(256)]; let total = 0;
      for (let i = 0, j = 0; i < n; i++, j += 4) { const wt = (sel ? sel[i] : 1) * (d[j + 3] / 255); if (wt <= 0.01) continue; hist[0][d[j]] += wt; hist[1][d[j + 1]] += wt; hist[2][d[j + 2]] += wt; total += wt; }
      if (!total) { toast('There are no pixels here to work on.', { kind: 'warn' }); return; }
      const ends = (hs) => { const lim = total * 0.001; let acc = 0, lo = 0, hi = 255; for (; lo < 254; lo++) { acc += hs[lo]; if (acc > lim) break; } acc = 0; for (; hi > lo + 1; hi--) { acc += hs[hi]; if (acc > lim) break; } return [lo, Math.max(lo + 1, hi)]; };
      const luts = [0, 1, 2].map(() => new Float32Array(256)); const stretch = (c, [lo, hi]) => { for (let v = 0; v < 256; v++) luts[c][v] = clamp(((v - lo) / (hi - lo)) * 255, 0, 255); };
      if (kind === 'contrast') { const all = new Float64Array(256); for (let v = 0; v < 256; v++) all[v] = (hist[0][v] + hist[1][v] + hist[2][v]) / 3; const e = ends(all); for (let c = 0; c < 3; c++) stretch(c, e); }
      else for (let c = 0; c < 3; c++) stretch(c, ends(hist[c]));
      if (kind === 'color') {
        // Neutral middle tones: what is nearly gray in the middle tones (walls, clouds, clothes, roads) is made
        // truly gray. Pictures with almost nothing gray are only stretched, so their colors are not pushed off.
        const sum = [0, 0, 0]; let m = 0;
        for (let i = 0, j = 0; i < n; i++, j += 4) {
          const wt0 = (sel ? sel[i] : 1) * (d[j + 3] / 255); if (wt0 <= 0.01) continue; const r = luts[0][d[j]], g = luts[1][d[j + 1]], b = luts[2][d[j + 2]];
          const L = (r + g + b) / 3; if (L < 45 || L > 215) continue; const mx = Math.max(r, g, b), sat = mx ? (mx - Math.min(r, g, b)) / mx : 0; if (sat > 0.3) continue;
          const wt = wt0 * (1 - sat / 0.3); sum[0] += r * wt; sum[1] += g * wt; sum[2] += b * wt; m += wt;
        }
        if (m > total * 0.003) { const avg = sum.map((v) => clamp(v / m / 255, 0.02, 0.98)); const target = (avg[0] + avg[1] + avg[2]) / 3; for (let c = 0; c < 3; c++) { const gm = clamp(Math.log(target) / Math.log(avg[c]), 0.6, 1.6); for (let v = 0; v < 256; v++) luts[c][v] = 255 * Math.pow(luts[c][v] / 255, gm); } }
      }
      const commit = doc.beginEdit(l, { tone: 'Auto tone', contrast: 'Auto contrast', color: 'Auto color' }[kind]);
      for (let i = 0, j = 0; i < n; i++, j += 4) { const k = sel ? sel[i] : 1; if (k <= 0) continue; for (let c = 0; c < 3; c++) { const v = d[j + c]; d[j + c] = v + (luts[c][v] - v) * k; } }
      x.putImageData(id, 0, 0); commit(); renderPanel(false); view.draw();
    });
  }

  /* ---------- Matting ---------- */
  /** Layer > Matting: clean up the edges of a cut-out. 'defringe' gives see-through edge pixels the colors of the
   * solid pixels next to them; 'black' and 'white' take out the glow left from a black or white background. */
  function matting(kind, px = 2) {
    withDoc(() => {
      const l = doc.active; if (!hasPixels(l) || !T.canPaint()) return;
      const W = doc.w, H = doc.h, n = W * H; const x = l.canvas.getContext('2d', { willReadFrequently: true }); const id = x.getImageData(0, 0, W, H); const d = id.data;
      let edge = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0 && d[i] < 250) edge++;
      if (!edge) { toast('This layer has no soft or see-through edges to clean up. Cut something out first.', { kind: 'warn', ms: 3500 }); return; }
      const commit = doc.beginEdit(l, { defringe: 'Defringe', black: 'Remove black matte', white: 'Remove white matte' }[kind]);
      if (kind === 'defringe') {
        const known = new Uint8Array(n); for (let i = 0; i < n; i++) known[i] = d[i * 4 + 3] >= 250 ? 1 : 0;
        for (let it = 0; it < px; it++) {
          const add = [];
          for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) {
            const i = y * W + X; if (known[i] || d[i * 4 + 3] === 0) continue; let r = 0, g = 0, b = 0, c = 0;
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = X + dx; if (yy < 0 || xx < 0 || yy >= H || xx >= W) continue; const k = yy * W + xx; if (!known[k]) continue; r += d[k * 4]; g += d[k * 4 + 1]; b += d[k * 4 + 2]; c++; }
            if (c) add.push(i, r / c, g / c, b / c);
          }
          if (!add.length) break;
          for (let a = 0; a < add.length; a += 4) { const j = add[a] * 4; d[j] = add[a + 1]; d[j + 1] = add[a + 2]; d[j + 2] = add[a + 3]; known[add[a]] = 1; }
        }
      } else {
        for (let j = 0; j < d.length; j += 4) {
          const a = d[j + 3] / 255; if (a <= 0 || a >= 1) continue;
          for (let c = 0; c < 3; c++) d[j + c] = kind === 'black' ? d[j + c] / a : (d[j + c] - 255 * (1 - a)) / a;
        }
      }
      x.putImageData(id, 0, 0); commit(); view.draw();
    });
  }
  function defringeDialog() {
    withDoc(() => {
      let px = 2;
      modal({ title: 'Defringe', icon: 'scissors', width: 380, body: h('div.stack', h('div.small.muted', 'Gives the soft edge of a cut-out the colors of the pixels just inside it, so no halo of the old background shows.'),
        slider({ label: 'Width', min: 1, max: 20, value: px, unit: ' px', onInput: (v) => { px = v; } }).el),
      actions: [{ label: 'Cancel', value: false }, { label: 'Defringe', primary: true, value: true }], onClose: (ok) => { if (ok) matting('defringe', px); } });
    });
  }

  /* ---------- Navigator and Info ---------- */
  const navPic = h('canvas.photo-nav-pic');
  const LZ0 = Math.log(0.02), LZ1 = Math.log(32);
  const navZoom = h('input.photo-nav-zoom', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': 'Zoom' });
  navZoom.addEventListener('input', () => { if (doc) view.setZoom(Math.exp(LZ0 + (navZoom.value / 1000) * (LZ1 - LZ0))); });
  const navBox = h('div.photo-nav', { style: { display: 'none' } },
    h('div.photo-float-head', h('span', 'Navigator'), h('div.spacer'), iconBtn('x', 'Hide the navigator (View > Navigator)', () => setPref('navigator', false), { size: 'sm' })),
    navPic, h('div.photo-nav-row', iconBtn('zoom-out', 'Zoom out', () => view.setZoom(view.zoom / 1.25), { size: 'sm' }), navZoom, iconBtn('zoom-in', 'Zoom in', () => view.setZoom(view.zoom * 1.25), { size: 'sm' })));
  let navThumb = null, navKey = '', navK = 1;
  const drawNav = rafThrottle(() => {
    if (!vp.navigator || !doc) return;
    const k = navK = Math.min(200 / doc.w, 140 / doc.h); const tw = Math.max(1, Math.round(doc.w * k)), th = Math.max(1, Math.round(doc.h * k)); const dpr = devicePixelRatio || 1;
    if (navPic.width !== Math.round(tw * dpr) || navPic.height !== Math.round(th * dpr)) { navPic.width = Math.round(tw * dpr); navPic.height = Math.round(th * dpr); navPic.style.width = tw + 'px'; navPic.style.height = th + 'px'; }
    const key = doc.id + ':' + (doc.renders || 0) + ':' + tw + 'x' + th + ':' + (view.channel || '');
    if (key !== navKey) { navKey = key; navThumb = makeCanvas(navPic.width, navPic.height); const tx = navThumb.getContext('2d'); tx.imageSmoothingQuality = 'high'; tx.drawImage(view.channel ? view.channelImage() : doc.composite, 0, 0, navPic.width, navPic.height); }
    const x = navPic.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, navPic.width, navPic.height); x.drawImage(navThumb, 0, 0); x.setTransform(dpr, 0, 0, dpr, 0, 0);
    const r = stage.getBoundingClientRect(); const vx = (-view.panX / view.zoom) * k, vy = (-view.panY / view.zoom) * k, vw = (r.width / view.zoom) * k, vh = (r.height / view.zoom) * k;
    x.strokeStyle = '#ff3b30'; x.lineWidth = 2; x.strokeRect(Math.max(1, vx), Math.max(1, vy), Math.min(tw - 2, vx + vw) - Math.max(1, vx), Math.min(th - 2, vy + vh) - Math.max(1, vy));
    navZoom.value = Math.round(((Math.log(view.zoom) - LZ0) / (LZ1 - LZ0)) * 1000);
  });
  /** Drag on the navigator to look at another part of the picture. */
  const navGo = (e) => { const r = navPic.getBoundingClientRect(); const s = stage.getBoundingClientRect(); const px = (e.clientX - r.left) / navK, py = (e.clientY - r.top) / navK; view.panX = s.width / 2 - px * view.zoom; view.panY = s.height / 2 - py * view.zoom; view.draw(); };
  navPic.addEventListener('pointerdown', (e) => { if (!doc) return; navPic.setPointerCapture(e.pointerId); navGo(e); });
  navPic.addEventListener('pointermove', (e) => { if (e.buttons && navPic.hasPointerCapture(e.pointerId)) navGo(e); });
  const infoBody = h('div.photo-info-grid');
  const infoBox = h('div.photo-info', { style: { display: 'none' } }, h('div.photo-float-head', h('span', 'Info'), h('div.spacer'), iconBtn('x', 'Hide (View > Info)', () => setPref('info', false), { size: 'sm' })), infoBody);
  stageWrap.append(navBox, infoBox);
  let infoSel = { for: null, b: null }, infoPt = null;
  const infoAt = rafThrottle(() => {
    if (!vp.info || !doc) return;
    const p = infoPt; const X = p ? Math.floor(p.x) : -1, Y = p ? Math.floor(p.y) : -1; const inside = X >= 0 && Y >= 0 && X < doc.w && Y < doc.h;
    let c = null; if (inside) c = doc.composite.getContext('2d', { willReadFrequently: true }).getImageData(X, Y, 1, 1).data;
    if (infoSel.for !== doc.selection) infoSel = { for: doc.selection, b: doc.selection ? maskBounds(doc.selection, doc.w, doc.h) : null };
    const rows = [['X, Y', inside ? `${X}, ${Y}` : '—']];
    if (c) {
      const [r, g, b] = c; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dl = mx - mn;
      let hue = !dl ? 0 : mx === r ? ((g - b) / dl) % 6 : mx === g ? (b - r) / dl + 2 : (r - g) / dl + 4; hue = Math.round(hue * 60 + 360) % 360;
      rows.push(['R G B', `${r} ${g} ${b}`], ['H S B', `${hue}° ${mx ? Math.round((dl / mx) * 100) : 0}% ${Math.round((mx / 255) * 100)}%`], ['Hex', '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')], ['Opacity', Math.round((c[3] / 255) * 100) + '%']);
    } else rows.push(['R G B', '—'], ['H S B', '—'], ['Hex', '—'], ['Opacity', '—']);
    rows.push(['Selection', infoSel.b ? `${infoSel.b.w} × ${infoSel.b.h}px` : 'none'], ['Picture', `${doc.w} × ${doc.h}px`]);
    clear(infoBody); for (const [k, v] of rows) infoBody.append(h('span.muted', k), h('span', v));
  });
  function showInfoAt(p) { if (!vp.info) return; infoPt = p; infoAt(); }

  /* ---------- Channels ---------- */
  const CHANNELS = [[null, 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']];
  const chanChip = h('button.chip.photo-chanchip', { type: 'button', style: { display: 'none' }, onclick: () => setChannelView(null) });
  stageWrap.append(chanChip);
  function setChannelView(c) {
    view.channel = c || null; view.draw();
    chanChip.style.display = c ? '' : 'none'; chanChip.textContent = c ? `Showing only ${CHANNELS.find((x) => x[0] === c)[1].toLowerCase()} · show all` : '';
    if (panel === 'channels') renderPanel();
  }
  /** Select by brightness: of everything you see, or of one color channel. */
  function selectFromChannel(c) {
    withDoc(() => {
      doc.render(); const d = compositeData().data; const m = new Float32Array(doc.w * doc.h);
      for (let i = 0, j = 0; i < m.length; i++, j += 4) { const v = c === 'r' ? d[j] : c === 'g' ? d[j + 1] : c === 'b' ? d[j + 2] : d[j] * 0.2126 + d[j + 1] * 0.7152 + d[j + 2] * 0.0722; m[i] = (v / 255) * (d[j + 3] / 255); }
      doc.setSelection(m, 'Select from brightness'); renderOptions(); view.draw();
    });
  }
  function channelsPanel() {
    const W = 44, H = 30; const k = Math.min(W / doc.w, H / doc.h); const tw = Math.max(1, Math.round(doc.w * k)), th = Math.max(1, Math.round(doc.h * k));
    const base = makeCanvas(tw, th); const bx = base.getContext('2d', { willReadFrequently: true }); bx.imageSmoothingQuality = 'high'; bx.drawImage(doc.composite, 0, 0, tw, th); const bd = bx.getImageData(0, 0, tw, th);
    const thumb = (c) => { const t = makeCanvas(tw, th); const x = t.getContext('2d'); if (!c) { x.drawImage(base, 0, 0); return t; } const id = x.createImageData(tw, th); const o = { r: 0, g: 1, b: 2 }[c]; for (let i = 0; i < tw * th; i++) { const v = bd.data[i * 4 + o]; id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; } x.putImageData(id, 0, 0); return t; };
    const list = h('div.list.photo-chanlist');
    for (const [c, name] of CHANNELS) {
      const on = (view.channel || null) === c;
      list.append(h('div', { class: 'list-row' + (on ? ' sel' : ''), title: c ? `Show only the ${name.toLowerCase()} channel, in gray` : 'Show all colors', onclick: () => setChannelView(c) },
        h('span.photo-chanthumb', thumb(c)), h('span.grow', name),
        iconBtn('square-dashed', c ? `Select by the ${name.toLowerCase()} channel's brightness` : 'Select by brightness (brighter is more selected)', (e) => { e.stopPropagation(); selectFromChannel(c); }, { size: 'sm' })));
    }
    const saved = h('div.list.photo-chanlist');
    for (const ch of doc.channels) {
      const t = makeCanvas(tw, th); const x = t.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, tw, th); x.drawImage(ch.canvas, 0, 0, tw, th);
      const load = (how) => { let m = canvasToSel(ch.canvas); m = combineSel(m, how); doc.setSelection(m, 'Load selection'); renderOptions(); view.draw(); };
      saved.append(h('div.list-row', { title: 'Click to load this selection', onclick: () => load('new') }, h('span.photo-chanthumb', t), h('span.grow', ch.name),
        iconBtn('ellipsis', 'More', (e) => { e.stopPropagation(); dropdown(e.currentTarget, [
          { label: 'Load (replace the selection)', onClick: () => load('new') }, { label: 'Add to the selection', disabled: !doc.selection, onClick: () => load('add') },
          { label: 'Subtract from the selection', disabled: !doc.selection, onClick: () => load('subtract') }, { label: 'Keep only where both are', disabled: !doc.selection, onClick: () => load('intersect') }, '-',
          { label: 'Rename…', icon: 'pencil', onClick: async () => { const name = await ask({ title: 'Rename saved selection', label: 'Name', value: ch.name, okLabel: 'Rename' }); if (!name?.trim()) return; const before = doc.structSnap(false); doc.channels = doc.channels.map((c) => (c === ch ? { ...c, name: name.trim().slice(0, 80) } : c)); doc.pushStruct('Rename saved selection', before); doc.changed(true); renderPanel(); } },
          { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => { const before = doc.structSnap(false); doc.channels = doc.channels.filter((c) => c !== ch); doc.pushStruct('Delete saved selection', before); doc.changed(true); renderPanel(); } }]); }, { size: 'sm' })));
    }
    panelBody.append(h('div.pad.stack', h('div.small.muted', 'Click a color channel to see it on its own. The square button selects by brightness.'), list,
      h('div.row', h('b', 'Saved selections'), h('div.spacer'), button({ label: 'Save selection', icon: 'save', size: 'sm', disabled: !doc.selection, onClick: saveSelectionDialog })),
      doc.channels.length ? saved : h('div.small.muted', 'None yet. Select something, then Save selection to use it again later. Saved selections are kept with the image.')));
  }
  // Hooks for the parts above (set up here, after everything they use exists).
  { const prevDraw = view.onDraw; view.onDraw = () => { prevDraw?.(); if (vp.navigator) drawNav(); }; }
  { const prevOver = view.overlay; view.overlay = (c, v) => { prevOver(c, v); drawStrokePreview(c, v); }; }
  floatsOn = () => { navBox.style.display = vp.navigator && doc ? '' : 'none'; infoBox.style.display = vp.info && doc ? '' : 'none'; if (vp.navigator) drawNav(); if (vp.info) infoAt(); };
  floatsOn();

  /* ---------- Selection tools ---------- */
  const selPrefs = { expand: 5, contract: 5, border: 10, smooth: 4, feather: 8, fuzz: 40, crMode: 'sampled', focus: 50, combine: 'new' };
  const MODIFY = {
    expand: { title: 'Expand selection', label: 'Expand by', min: 1, max: 500, run: expandSelection, help: 'Grows the selection outward, with round corners.' },
    contract: { title: 'Contract selection', label: 'Contract by', min: 1, max: 500, run: contractSelection, help: 'Shrinks the selection inward.' },
    border: { title: 'Border selection', label: 'Width', min: 1, max: 200, run: borderSelection, help: 'Selects a band along the edge of the selection, half inside and half outside it. Good for strokes, glows and cleaning up halos.' },
    smooth: { title: 'Smooth selection', label: 'Radius', min: 1, max: 100, run: smoothSelection, help: 'Rounds off jagged edges and drops specks smaller than the radius.' },
    feather: { title: 'Feather selection', label: 'Feather', min: 1, max: 250, run: featherSelection, help: 'Softens the edge, so whatever you do to the selection fades out gradually.' },
  };
  /** Show a selection while a dialog is open, without an undo step. */
  function showSelection(mask) { doc.selection = mask; doc.changed(true); }
  /** Select > Modify: Expand, Contract, Border, Smooth or Feather by a number of pixels, shown live. */
  function modifySelection(kind) {
    withDoc(() => {
      if (!doc.selection) { toast('Select something first, then change the selection.', { ms: 3000 }); return; }
      const m = MODIFY[kind]; const orig = doc.selection; const W = doc.w, H = doc.h; let val = selPrefs[kind]; let closed = false;
      const s = Math.min(1, Math.sqrt(3e6 / (W * H))); const pw = Math.max(1, Math.round(W * s)), ph = Math.max(1, Math.round(H * s));
      const small = s < 1 ? resizeMask(orig, W, H, pw, ph) : orig;
      const preview = debounce(() => { if (closed) return; const r = m.run(small, pw, ph, val * s); showSelection(s < 1 ? resizeMask(r, pw, ph, W, H) : r); }, 90);
      preview();
      modal({ title: m.title, icon: 'square-dashed', width: 400, body: h('div.stack', h('div.small.muted', m.help),
        slider({ label: m.label, min: m.min, max: m.max, value: val, unit: ' px', onInput: (v) => { val = v; preview(); } }).el),
      actions: [{ label: 'Cancel', value: false }, { label: 'OK', primary: true, value: true }],
      onClose: (ok) => {
        closed = true; preview.cancel(); doc.selection = orig;
        if (ok) { selPrefs[kind] = val; doc.setSelection(m.run(orig, W, H, val), m.title.replace(' selection', '')); } else doc.changed(true);
        renderOptions(); view.draw();
      } });
    });
  }
  /** The picture the selection tools look at: all layers, or the active one when the wand is set to one layer. */
  function selectSource() { if (T.wandAllLayers === false) return doc.active.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h); doc.render(); return compositeData(); }
  function growOrSimilar(similar) {
    withDoc(() => {
      if (!doc.selection) { toast('Select something first: Grow and Similar add pixels with colors like the selected ones.', { ms: 3500 }); return; }
      const m = (similar ? similarSelection : growSelection)(selectSource(), doc.selection, T.wandTolerance ?? 32);
      doc.setSelection(m, similar ? 'Similar' : 'Grow'); renderOptions(); view.draw();
    });
  }
  function reselect() {
    withDoc(() => { if (!doc.lastSelection) { toast('There is no earlier selection to bring back.', { ms: 2500 }); return; } doc.setSelection(doc.lastSelection, 'Reselect'); renderOptions(); view.draw(); });
  }
  /** Combine a new selection with the current one: new, add, subtract or intersect. */
  function combineSel(mask, how) {
    const s = doc.selection; if (!s || how === 'new') return mask;
    const out = new Float32Array(mask.length);
    for (let i = 0; i < out.length; i++) out[i] = how === 'add' ? Math.max(s[i], mask[i]) : how === 'subtract' ? Math.max(0, s[i] - mask[i]) : Math.min(s[i], mask[i]);
    return out;
  }
  const COMBINE = [{ value: 'new', label: 'New', title: 'Replace the selection' }, { value: 'add', label: 'Add', title: 'Add to the selection' }, { value: 'subtract', label: 'Subtract', title: 'Take away from the selection' }, { value: 'intersect', label: 'Intersect', title: 'Keep only what is in both' }];
  /** A small copy of the picture (for dialog previews) and its pixels. */
  function thumbOf(max = 360) {
    doc.render(); const k = Math.min(1, max / Math.max(doc.w, doc.h)); const tw = Math.max(1, Math.round(doc.w * k)), th = Math.max(1, Math.round(doc.h * k));
    const c = makeCanvas(tw, th); const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(doc.composite, 0, 0, tw, th);
    return { canvas: c, img: x.getImageData(0, 0, tw, th), w: tw, h: th };
  }
  /** Draw a selection preview: the selection in white on black, or the picture with what is not selected dimmed. */
  function drawSelPreview(cv, t, m, show) {
    const x = cv.getContext('2d'); const id = x.createImageData(t.w, t.h); const d = t.img.data;
    for (let i = 0; i < m.length; i++) {
      const o = i * 4; const v = m[i];
      if (show === 'mask') { id.data[o] = id.data[o + 1] = id.data[o + 2] = v * 255; }
      else { const k = 0.25 + 0.75 * v; id.data[o] = d[o] * k; id.data[o + 1] = d[o + 1] * k; id.data[o + 2] = d[o + 2] * k; }
      id.data[o + 3] = 255;
    }
    x.putImageData(id, 0, 0);
  }
  /** Select > Color range: pick colors on the picture (Shift adds, Alt takes away) or a color family, tones or skin. */
  function colorRangeDialog() {
    withDoc(() => {
      const t = thumbOf(); const fg = [1, 3, 5].map((i) => parseInt((T.fg || '#000000').slice(i, i + 2), 16) || 0);
      let samples = [fg], mode = selPrefs.crMode, fuzz = selPrefs.fuzz, invert = false, how = doc.selection ? selPrefs.combine : 'new', show = 'mask', pick = 'set';
      const cv = h('canvas.photo-selprev', { width: t.w, height: t.h, dataset: { tip: 'Click to pick a color. Shift+click adds a color, Alt+click takes one away.' } });
      const skinTip = h('div.small.muted', doc.selection ? 'Skin tones picks colors like skin, so wood, sand or warm light can come too. To keep only people\'s skin, choose Intersect below with the people selected.' : 'Skin tones picks colors like skin, so wood, sand or warm light can come too. To keep only people\'s skin, select the people first (Select > Subject), then use Color range with Intersect.');
      const redraw = () => { skinTip.hidden = mode !== 'skin'; drawSelPreview(cv, t, colorRangeSelect(t.img, { mode, samples, fuzz, invert }), show); };
      const modeSel = select({ options: COLOR_RANGES.map(([value, label]) => ({ value, label })), value: mode, onChange: (v) => { mode = v; redraw(); } });
      cv.addEventListener('pointerdown', (e) => {
        const r = cv.getBoundingClientRect(); const px = clamp(Math.floor(((e.clientX - r.left) / r.width) * t.w), 0, t.w - 1), py = clamp(Math.floor(((e.clientY - r.top) / r.height) * t.h), 0, t.h - 1);
        const j = (py * t.w + px) * 4; const c = [t.img.data[j], t.img.data[j + 1], t.img.data[j + 2]];
        const act = e.shiftKey ? 'add' : e.altKey ? 'remove' : pick;
        if (mode !== 'sampled') { mode = 'sampled'; modeSel.value = 'sampled'; samples = [c]; }
        else if (act === 'add') samples.push(c);
        else if (act === 'remove') { if (samples.length > 1) { let bi = 0, bd = Infinity; samples.forEach((s, i) => { const dd = (s[0] - c[0]) ** 2 + (s[1] - c[1]) ** 2 + (s[2] - c[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } }); samples.splice(bi, 1); } }
        else samples = [c];
        redraw();
      });
      redraw();
      modal({ title: 'Color range', icon: 'pipette', width: 460, body: h('div.stack',
        field('Select', modeSel), skinTip,
        h('div.row', segmented({ options: [{ value: 'set', label: 'Pick', icon: 'pipette' }, { value: 'add', label: 'Add', icon: 'plus' }, { value: 'remove', label: 'Remove', icon: 'minus' }], value: pick, onChange: (v) => { pick = v; } }), h('div.spacer'),
          segmented({ options: [{ value: 'mask', label: 'Selection' }, { value: 'pic', label: 'Picture' }], value: show, onChange: (v) => { show = v; redraw(); } })),
        h('div.photo-selprev-wrap', cv),
        slider({ label: 'Fuzziness', min: 0, max: 200, value: fuzz, onInput: (v) => { fuzz = v; redraw(); } }).el,
        toggle({ label: 'Invert', value: false, onChange: (v) => { invert = v; redraw(); } }),
        doc.selection ? field('Current selection', segmented({ options: COMBINE, value: how, onChange: (v) => { how = v; } })) : null),
      actions: [{ label: 'Cancel', value: false }, { label: 'OK', primary: true, value: true }],
      onClose: (ok) => {
        if (!ok) return;
        selPrefs.crMode = mode; selPrefs.fuzz = fuzz; selPrefs.combine = how;
        const m = colorRangeSelect(selectSource(), { mode, samples, fuzz, invert });
        doc.setSelection(combineSel(m, how), 'Color range'); renderOptions(); view.draw();
      } });
    });
  }
  /** Select > Focus area: the sharp, in-focus part of a photo (the subject of a shallow-focus shot). */
  function focusAreaDialog() {
    withDoc(() => {
      const work = thumbOf(1400); const t = thumbOf(360); let range = selPrefs.focus, soften = true, show = 'pic', how = doc.selection ? selPrefs.combine : 'new';
      const cv = h('canvas.photo-selprev', { width: t.w, height: t.h });
      let last = null;
      const compute = () => { last = focusArea(work.img, { range, soften }); return last; };
      const redraw = debounce(() => { const m = compute(); drawSelPreview(cv, t, resizeMask(m, work.w, work.h, t.w, t.h), show); }, 120);
      redraw.flush();
      modal({ title: 'Focus area', icon: 'focus', width: 460, body: h('div.stack',
        h('div.small.muted', 'Selects what is sharp and in focus, like the subject of a photo with a soft background.'),
        h('div.row', h('div.spacer'), segmented({ options: [{ value: 'pic', label: 'Picture' }, { value: 'mask', label: 'Selection' }], value: show, onChange: (v) => { show = v; redraw(); } })),
        h('div.photo-selprev-wrap', cv),
        slider({ label: 'In-focus range', min: 0, max: 100, value: range, onInput: (v) => { range = v; redraw(); } }).el,
        h('div.small.muted', 'Higher takes in softer parts too; lower keeps only the sharpest.'),
        toggle({ label: 'Soften the edge (follows the picture)', value: soften, onChange: (v) => { soften = v; redraw(); } }),
        doc.selection ? field('Current selection', segmented({ options: COMBINE, value: how, onChange: (v) => { how = v; } })) : null),
      actions: [{ label: 'Cancel', value: false }, { label: 'OK', primary: true, value: true }],
      onClose: (ok) => {
        redraw.cancel(); if (!ok) return; selPrefs.focus = range; selPrefs.combine = how;
        const m = resizeMask(last || compute(), work.w, work.h, doc.w, doc.h);
        doc.setSelection(combineSel(m, how), 'Focus area'); renderOptions(); view.draw();
      } });
    });
  }
  /** A saved selection as a canvas (white, the selection in its transparency) and back. */
  function selToCanvas(m) { const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); const id = x.createImageData(doc.w, doc.h); for (let i = 0; i < m.length; i++) { const o = i * 4; id.data[o] = id.data[o + 1] = id.data[o + 2] = 255; id.data[o + 3] = m[i] * 255; } x.putImageData(id, 0, 0); return c; }
  function canvasToSel(c) { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h).data; const m = new Float32Array(doc.w * doc.h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] / 255; return m; }
  async function saveSelectionDialog() {
    if (!doc) return; if (!doc.selection) { toast('Select something first, then save it to use again later.', { ms: 3000 }); return; }
    const name = await ask({ title: 'Save selection', label: 'Name', value: 'Selection ' + (doc.channels.length + 1), okLabel: 'Save' }); if (!name?.trim()) return;
    const before = doc.structSnap(false); doc.channels = [...doc.channels, { id: uid('ch'), name: name.trim().slice(0, 80), canvas: selToCanvas(doc.selection) }];
    doc.pushStruct('Save selection', before); doc.changed(true); renderPanel();
    toast(`Saved “${name.trim()}”. Bring it back with Select > Load selection.`, { kind: 'ok', ms: 3500 });
  }
  function loadSelectionDialog(id) {
    if (!doc) return; if (!doc.channels.length) { toast('No saved selections yet. Use Select > Save selection first.', { ms: 3000 }); return; }
    let pick = id && doc.channels.some((c) => c.id === id) ? id : doc.channels[doc.channels.length - 1].id, how = doc.selection ? selPrefs.combine : 'new', invert = false;
    modal({ title: 'Load selection', icon: 'square-dashed', width: 400, body: h('div.stack',
      field('Selection', select({ options: doc.channels.map((c) => ({ value: c.id, label: c.name })), value: pick, onChange: (v) => { pick = v; } })),
      toggle({ label: 'Invert', value: false, onChange: (v) => { invert = v; } }),
      doc.selection ? field('Current selection', segmented({ options: COMBINE, value: how, onChange: (v) => { how = v; } })) : null),
    actions: [{ label: 'Delete', danger: true, value: 'delete' }, { label: 'Cancel', value: false }, { label: 'Load', primary: true, value: true }],
    onClose: (v) => {
      const ch = doc.channels.find((c) => c.id === pick); if (!ch) return;
      if (v === 'delete') { const before = doc.structSnap(false); doc.channels = doc.channels.filter((c) => c !== ch); doc.pushStruct('Delete saved selection', before); doc.changed(true); renderPanel(); return; }
      if (v !== true) return;
      let m = canvasToSel(ch.canvas); if (invert) m = m.map((x) => 1 - x);
      selPrefs.combine = how; doc.setSelection(combineSel(m, how), 'Load selection'); renderOptions(); view.draw();
    } });
  }
  function selectMenu() {
    const sel = !!doc?.selection;
    return [{ label: 'All', shortcut: 'Ctrl+A', onClick: () => withDoc(() => doc.setSelection(new Float32Array(doc.w * doc.h).fill(1), 'Select all')) },
      { label: 'Deselect', shortcut: 'Ctrl+D', disabled: !sel, onClick: () => withDoc(() => doc.setSelection(null, 'Deselect')) },
      { label: 'Reselect', shortcut: 'Ctrl+Shift+D', disabled: !doc?.lastSelection, onClick: reselect },
      { label: 'Inverse', shortcut: 'Ctrl+Shift+I', onClick: invertSelection }, '-',
      { label: 'Subject', icon: 'scan-face', onClick: selectSubject },
      { label: 'Sky', icon: 'cloud', onClick: () => withDoc(() => doc.setSelection(selectSky(compositeData()), 'Select sky')) },
      { label: 'Focus area…', icon: 'focus', hint: 'The sharp, in-focus part of a photo', onClick: focusAreaDialog },
      { label: 'Color range…', icon: 'pipette', hint: 'Picked colors, a color family, highlights, shadows or skin tones', onClick: colorRangeDialog }, '-',
      { label: 'Modify', icon: 'square-dashed', disabled: !sel, submenu: () => [
        { label: 'Border…', onClick: () => modifySelection('border') }, { label: 'Smooth…', onClick: () => modifySelection('smooth') },
        { label: 'Expand…', onClick: () => modifySelection('expand') }, { label: 'Contract…', onClick: () => modifySelection('contract') },
        { label: 'Feather…', shortcut: 'Shift+F6', onClick: () => modifySelection('feather') }] },
      { label: 'Grow', disabled: !sel, hint: 'Add neighboring pixels with similar colors (uses the magic wand tolerance)', onClick: () => growOrSimilar(false) },
      { label: 'Similar', disabled: !sel, hint: 'Add every pixel with similar colors, anywhere in the picture', onClick: () => growOrSimilar(true) }, '-',
      { label: 'Save selection…', icon: 'save', disabled: !sel, onClick: saveSelectionDialog },
      { label: 'Load selection…', icon: 'folder-open', disabled: !doc?.channels?.length, onClick: () => loadSelectionDialog() }, '-',
      { label: 'AI Select engine', icon: 'brain', submenu: () => engineMenu(() => renderOptions()), subWidth: 330 }, '-',
      { label: 'Make path from selection', icon: 'spline', onClick: pathFromSelection },
      { label: 'Quick mask on or off', icon: 'venetian-mask', shortcut: 'Q', onClick: () => withDoc(() => toggleQuickMask()) },
      { label: 'Polygon lasso', icon: 'pentagon', onClick: () => withDoc(() => { T.lassoMode = 'poly'; setTool('lasso'); }) },
      { label: 'Magnetic lasso', icon: 'magnet', onClick: () => withDoc(() => { T.lassoMode = 'magnetic'; setTool('lasso'); }) }];
  }
  function refineMenu(anchor) {
    dropdown(anchor, [
      { label: 'Feather…', onClick: () => modifySelection('feather') },
      { label: 'Expand…', onClick: () => modifySelection('expand') },
      { label: 'Contract…', onClick: () => modifySelection('contract') },
      { label: 'Border…', onClick: () => modifySelection('border') },
      { label: 'Smooth edges', onClick: () => doc.setSelection(Float32Array.from(feather(doc.selection, doc.w, doc.h, 3), (v) => clamp((v - 0.5) * 2.2 + 0.5, 0, 1)), 'Smooth') },
    ]);
  }
  function maskOrAll() { return doc.selection; }
  function clearSelectionArea(label = 'Delete') {
    withDoc(() => {
      const l = doc.active; if (!T.canPaint()) return; const sel = selectionCanvas(doc);
      const commit = doc.beginEdit(l, label); const x = l.canvas.getContext('2d');
      if (sel) { x.globalCompositeOperation = 'destination-out'; x.drawImage(sel, 0, 0); x.globalCompositeOperation = 'source-over'; } else x.clearRect(0, 0, doc.w, doc.h);
      commit();
    });
  }
  function keepSelectionOnly() {
    withDoc(() => {
      if (!doc.selection || !T.canPaint()) return; const l = doc.active; const commit = doc.beginEdit(l, 'Remove background'); const x = l.canvas.getContext('2d');
      x.globalCompositeOperation = 'destination-in'; x.drawImage(selectionCanvas(doc), 0, 0); x.globalCompositeOperation = 'source-over'; commit();
      doc.setSelection(null, 'Deselect'); renderOptions();
    });
  }
  function layerFromSelection() {
    withDoc(() => {
      const src = doc.active; if (!hasPixels(src)) { toast(isGroup(src) ? 'Choose a layer inside the folder to copy from (this is a folder).' : 'Choose a picture layer to copy from (this is an adjustment layer).', { kind: 'warn' }); return; }
      const c = cloneCanvas(src.canvas); const sel = selectionCanvas(doc);
      if (sel) { const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-in'; x.drawImage(sel, 0, 0); }
      doc.addLayer({ name: src.name + ' (selection)', canvas: c }); view.draw();
    });
  }
  async function subjectMask() { return doc.selection || (await runAISelect({ engine: currentEngine() === 'sam' ? 'subject' : currentEngine(), image: compositeData(), canvas: doc.composite, cacheKey: smartKey() })); }

  /* ---------- AI actions ---------- */
  async function removeBackground() {
    await withDoc(async () => {
      const busy = toast('Removing background on this computer…', { ms: 0 });
      try { const m = await runAISelect({ engine: currentEngine() === 'sam' ? 'subject' : currentEngine(), image: compositeData(), canvas: doc.composite, cacheKey: smartKey() }); doc.selection = m; keepSelectionOnly(); toast('Background removed. Export as PNG to keep transparency.', { kind: 'ok' }); }
      catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
    });
  }
  async function blurBackground(amount = 14) {
    await withDoc(async () => {
      const busy = toast('Blurring the background…', { ms: 0 });
      try {
        const m = await subjectMask(); const base = doc.flatten(); const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d');
        x.filter = `blur(${Math.max(2, Math.round(Math.max(doc.w, doc.h) * amount / 1000))}px)`; x.drawImage(base, 0, 0); x.filter = 'none';
        const inv = Float32Array.from(feather(m, doc.w, doc.h, 3), (v) => 1 - v); const mc = makeCanvas(doc.w, doc.h); const mx = mc.getContext('2d'); const d = mx.createImageData(doc.w, doc.h); for (let i = 0; i < inv.length; i++) d.data[i * 4 + 3] = inv[i] * 255; mx.putImageData(d, 0, 0);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0);
        doc.addLayer({ name: 'Background blur', canvas: c, index: doc.layers.length }); view.draw(); toast('Added a “Background blur” layer. Lower its opacity to taste.', { kind: 'ok' });
      } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
    });
  }
  async function colorPop() {
    await withDoc(async () => {
      const busy = toast('Keeping color only on the subject…', { ms: 0 });
      try {
        const m = await subjectMask(); const base = doc.flatten(); const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); x.filter = 'grayscale(1)'; x.drawImage(base, 0, 0); x.filter = 'none';
        const mc = makeCanvas(doc.w, doc.h); const mx = mc.getContext('2d'); const d = mx.createImageData(doc.w, doc.h); const f = feather(m, doc.w, doc.h, 2); for (let i = 0; i < f.length; i++) d.data[i * 4 + 3] = (1 - f[i]) * 255; mx.putImageData(d, 0, 0);
        x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0); doc.addLayer({ name: 'Color pop', canvas: c, index: doc.layers.length }); view.draw();
      } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
    });
  }
  async function replaceSky(kind = 'blue') {
    await withDoc(async () => {
      const img = compositeData(); const m = feather(selectSky(img), doc.w, doc.h, 6); if (!m.some((v) => v > 0.5)) { toast('No sky found in this image.', { kind: 'warn' }); return; }
      const c = makeCanvas(doc.w, doc.h); const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, doc.h * 0.7);
      const skies = { blue: ['#2f6fd6', '#8ec5f2', '#dff0fb'], sunset: ['#2d1b5a', '#e2546a', '#ffc46b'], dusk: ['#0e1638', '#3a3f86', '#e88a6a'], overcast: ['#8e98a3', '#c3cad1', '#e6e9ec'] }[kind];
      skies.forEach((col, i) => g.addColorStop(i / (skies.length - 1), col)); x.fillStyle = g; x.fillRect(0, 0, doc.w, doc.h);
      const mc = makeCanvas(doc.w, doc.h); const mx = mc.getContext('2d'); const d = mx.createImageData(doc.w, doc.h); for (let i = 0; i < m.length; i++) d.data[i * 4 + 3] = m[i] * 255; mx.putImageData(d, 0, 0);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(mc, 0, 0); doc.addLayer({ name: 'New sky', canvas: c, index: doc.layers.length }); view.draw();
    });
  }
  async function healWith(maskCanvas) {
    if (!T.canPaint()) return; const l = doc.active; const md = maskCanvas.getContext('2d').getImageData(0, 0, doc.w, doc.h).data;
    let mask = new Float32Array(doc.w * doc.h); let any = false; for (let i = 0; i < mask.length; i++) { mask[i] = md[i * 4 + 3] > 20 ? 1 : 0; if (mask[i]) any = true; }
    if (!any) return; mask = morph(mask, doc.w, doc.h, 2);
    const busy = toast('Healing…', { ms: 0 });
    try {
      const x = l.canvas.getContext('2d', { willReadFrequently: true }); const img = x.getImageData(0, 0, doc.w, doc.h);
      const commit = doc.beginEdit(l, 'Heal'); const out = await inpaint(img, mask); x.putImageData(out, 0, 0); commit();
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); view.draw(); }
  }
  /* ---------- Quick mask, History brush, Patch, Content-aware move, Red eye ---------- */
  /** Quick mask: show the selection as a red film over what is not selected, and paint it (white selects, black unselects). */
  function toggleQuickMask(on = !doc?.quickMask) {
    if (!doc || on === !!doc.quickMask) return;
    if (tools[tool].pending?.()) tools[tool].cancel?.();
    if (on) {
      doc.quickMask = { layer: { id: '__quickmask', name: 'Quick mask', type: 'raster' }, canvas: null, for: undefined, rev: 0 };
      if (!QM_TOOLS.includes(tool)) setTool('brush');
      toast('Quick mask: paint with white to select and black to unselect (X swaps the colors). Press Q when you are done.', { ms: 5000 });
    } else doc.quickMask = null;
    view.draw(); renderTools(); renderOptions();
  }
  // Each step in History gets a number the first time it is asked for (to remember pictures made from it).
  const stepIds = new WeakMap(); let stepN = 0;
  const stepId = (c) => { if (!c) return 'none'; if (!stepIds.has(c)) stepIds.set(c, ++stepN); return stepIds.get(c); };
  let histCache = null;
  function historySourceName() {
    const src = doc?._histSrc; return src && doc.history.undoStack.includes(src) ? src.label : 'Opened';
  }
  /**
   * The pixels of layer `id` as they were at the History brush's step (the clock in History; at first the
   * oldest step kept): {canvas} or {error}. Steps are undone and redone quietly to get there, and the picture
   * is kept while that step stays in History.
   */
  function historySource(id) {
    const stack = doc.history.undoStack; let src = doc._histSrc || null;
    if (src && !stack.includes(src)) { src = doc._histSrc = null; toast('That step is no longer in History, so the History brush paints from the oldest step instead.', { kind: 'warn' }); }
    const n = src ? stack.length - 1 - stack.indexOf(src) : stack.length;
    const L0 = doc.layerById(id); if (!L0?.canvas || !hasPixels(L0)) return { error: 'The History brush paints on picture layers. Choose one in Layers.' };
    if (!n) return { canvas: cloneCanvas(L0.canvas) };
    const key = doc.id + '|' + id + '|' + (src ? 's' + stepId(src) : 'o' + stepId(stack[0]));
    if (histCache?.key === key) return histCache.out;
    const keep = { selection: doc.selection, picked: new Set(doc.picked), maskEdit: doc.maskEdit, viewMask: doc.viewMask, w: doc.w, h: doc.h };
    const cmds = stack.slice(stack.length - n); let undone = 0, out;
    doc.quiet = (doc.quiet || 0) + 1;
    try {
      for (let k = cmds.length - 1; k >= 0; k--) { cmds[k].undo(); undone++; }
      const L = doc.layerById(id);
      out = doc.w !== keep.w || doc.h !== keep.h ? { error: 'The picture was a different size at that step, so the History brush cannot paint from it.' }
        : !L?.canvas || !hasPixels(L) ? { error: 'This layer was not there yet at that step. Choose a later step in History (click its clock).' } : { canvas: cloneCanvas(L.canvas) };
    } catch (err) { out = { error: 'The History brush could not go back to that step: ' + err.message }; }
    finally {
      for (const c of cmds.slice(cmds.length - undone)) c.redo();
      doc.quiet--; doc.selection = keep.selection; doc.picked = keep.picked; doc.maskEdit = keep.maskEdit; doc.viewMask = keep.viewMask;
      doc.changed(); view.draw();
    }
    histCache = { key, out }; return out;
  }
  /** Patch and Content-aware move, after the area was dragged by `off` (whole pixels). */
  async function areaMove(kind, off) {
    const l = doc.active, sel = doc.selection; if (!sel) return; const W = doc.w, H = doc.h;
    const x = l.canvas.getContext('2d', { willReadFrequently: true });
    const b0 = maskBox(sel, W, H, 2); if (!b0) return;
    // dsh: how far the area that changes is from the selection; ssh: how far the pixels copied into it are.
    const paste = (img, dsh, ssh, adapt, srcImg) => {
      const box = clipBox({ x: b0.x + dsh.x, y: b0.y + dsh.y, w: b0.w, h: b0.h }, W, H); if (!box) return false;
      const dst = img ? new ImageData(box.w, box.h) : x.getImageData(box.x, box.y, box.w, box.h);
      if (img) for (let y = 0; y < box.h; y++) dst.data.set(img.data.subarray(((box.y + y) * W + box.x) * 4, ((box.y + y) * W + box.x + box.w) * 4), y * box.w * 4);
      const sx0 = box.x - dsh.x + ssh.x, sy0 = box.y - dsh.y + ssh.y; let src;
      if (srcImg) { src = new ImageData(box.w, box.h); for (let y = 0; y < box.h; y++) { const sy = sy0 + y; if (sy < 0 || sy >= H) continue; for (let xx = 0; xx < box.w; xx++) { const sx = sx0 + xx; if (sx < 0 || sx >= W) continue; const o = (sy * W + sx) * 4, q = (y * box.w + xx) * 4; src.data[q] = srcImg.data[o]; src.data[q + 1] = srcImg.data[o + 1]; src.data[q + 2] = srcImg.data[o + 2]; src.data[q + 3] = srcImg.data[o + 3]; } } }
      else src = x.getImageData(sx0, sy0, box.w, box.h);
      const mask = cropMask(sel, W, box, dsh.x, dsh.y, H);
      for (let y = 0; y < box.h; y++) for (let xx = 0; xx < box.w; xx++) { const sx = sx0 + xx, sy = sy0 + y; if (sx < 0 || sy < 0 || sx >= W || sy >= H) mask[y * box.w + xx] = 0; }
      seamlessPaste(dst, src, mask, { adapt, open: { left: box.x === 0, top: box.y === 0, right: box.x + box.w === W, bottom: box.y + box.h === H } });
      if (img) for (let y = 0; y < box.h; y++) img.data.set(dst.data.subarray(y * box.w * 4, (y + 1) * box.w * 4), ((box.y + y) * W + box.x) * 4);
      else x.putImageData(dst, box.x, box.y);
      return true;
    };
    if (kind === 'patch') {
      const dest = T.patchMode === 'destination'; const commit = doc.beginEdit(l, 'Patch');
      paste(null, dest ? off : { x: 0, y: 0 }, dest ? { x: 0, y: 0 } : off, T.patchBlend); commit(); view.draw(); return;
    }
    const busy = T.camoveMode === 'extend' ? null : toast('Moving…', { ms: 0 });
    try {
      const orig = x.getImageData(0, 0, W, H); let img = new ImageData(new Uint8ClampedArray(orig.data), W, H);
      if (T.camoveMode !== 'extend') { // fill in where it was, from what is around it
        const hole = new Float32Array(W * H); for (let i = 0; i < hole.length; i++) hole[i] = sel[i] > 0.1 ? 1 : 0;
        img = await inpaint(img, morph(hole, W, H, 2));
      }
      const mark = doc.history.mark(); const commit = doc.beginEdit(l, 'Content-aware move');
      paste(img, off, { x: 0, y: 0 }, T.camoveBlend, orig);
      x.putImageData(img, 0, 0); commit();
      doc.setSelection(shiftMask(sel, W, H, off.x, off.y), 'Content-aware move'); doc.history.combineSince(mark, 'Content-aware move');
    } catch (err) { toast(err.message, { kind: 'error' }); } finally { busy?.(); view.draw(); }
  }
  /** Red eye: a click (p) searches a growing box around it; a dragged box is searched as it is. */
  function redEyeAt(box, p) {
    const l = doc.active; const x = l.canvas.getContext('2d', { willReadFrequently: true });
    const attempt = (b) => { const c = clipBox(b, doc.w, doc.h); if (!c || c.w < 3 || c.h < 3) return null; const img = x.getImageData(c.x, c.y, c.w, c.h); return { c, img, r: fixRedEye(img, { x: 0, y: 0, w: c.w, h: c.h }, T.redEye) }; };
    let res = null;
    if (box) res = attempt(box);
    else for (let rad = 14; rad <= 224; rad *= 2) { const t = attempt({ x: p.x - rad, y: p.y - rad, w: rad * 2, h: rad * 2 }); if (!t) break; res = t; if (t.r.n && !t.r.edge) break; if (!t.r.n && rad >= 56) break; }
    if (res?.r.notRound) { toast('That red area is not round like a pupil, so it was left alone. Drag a box around just the eye.', { kind: 'warn' }); return; }
    if (!res?.r.n) { toast('No red eye found there. Click the middle of a red pupil, or drag a box around the eye.', { kind: 'warn' }); return; }
    if (!box && res.r.edge) { toast('That does not look like a red pupil (the red goes on too far). Drag a box around just the eye instead.', { kind: 'warn' }); return; }
    const commit = doc.beginEdit(l, 'Red eye'); x.putImageData(res.img, res.c.x, res.c.y); commit(); view.draw();
  }
  async function contentAwareFill() { await withDoc(async () => { if (!doc.selection) { toast('Select the area to remove first (try AI Select).', { kind: 'warn' }); return; } const mc = selectionCanvas(doc); await healWith(mc); doc.setSelection(null, 'Deselect'); renderOptions(); }); }
  /** Generative fill opens the bar by the selection (the full window is under its More button). */
  async function generativeFill() { return genbar ? genbar.open() : aiImg.generativeFill(); }
  async function describeImage() {
    await withDoc(async () => {
      if (!ai.hasAny('vision')) { toast('Add a vision-capable model (Claude, GPT, Gemini or an Ollama vision model) in Settings.', { kind: 'warn' }); return; }
      const busy = toast('Looking at the image…', { ms: 0 });
      try { const s = Math.min(1, 1092 / Math.max(doc.w, doc.h)); const c = makeCanvas(doc.w * s, doc.h * s); c.getContext('2d').drawImage(doc.composite, 0, 0, c.width, c.height); const txt = await ai.vision(await canvasToBlob(c, 'image/jpeg', 0.9), 'Describe this image in 2-3 sentences, then give a one-line alt text starting with "Alt text:". Also suggest 2 specific edits that would improve it.'); modal({ title: 'About this image', icon: 'sparkles', body: h('div.selectable', { style: 'white-space:pre-wrap;line-height:1.6' }, txt), actions: [{ label: 'Close', primary: true }] }); }
      catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
    });
  }
  /** Replace every layer's picture and mask with fn(canvas, isMask) (adjustment layers and folders only have a mask). Fill layers are drawn again at the new size by the caller (doc.refreshFills). */
  function eachCanvas(fn) { for (const l of doc.layers) { if (hasPixels(l)) l.canvas = fn(l.canvas, false); if (l.mask) l.mask = fn(l.mask, true); } doc.channels = doc.channels.map((c) => ({ ...c, canvas: fn(c.canvas, 'channel') })); }
  async function upscaleDoc() {
    await withDoc(async () => {
      if (doc.w * doc.h * 4 > 64e6) { toast('This image is already very large.', { kind: 'warn' }); return; }
      const before = doc.structSnap(true);
      eachCanvas((src, isMask) => { if (isMask) { const c = makeCanvas(src.width * 2, src.height * 2); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return c; } const up = upscale(src, 2); const c = makeCanvas(up.width, up.height); c.getContext('2d').drawImage(up, 0, 0); return c; });
      mapGuides(doc, (g) => ({ ...g, pos: g.pos * 2 }), doc.w * 2, doc.h * 2); mapPaths(doc, (q) => ({ x: q.x * 2, y: q.y * 2 }));
      doc.w *= 2; doc.h *= 2; doc.selection = null; doc.refreshFills(); doc.pushStruct('Upscale 2×', before, true); doc.changed(); view.fit(); toast(`Upscaled to ${doc.w} × ${doc.h}px`, { kind: 'ok' });
    });
  }
  function applyCrop() {
    if (doc && T.cropPerspective) return applyPerspectiveCrop();
    const r = T.cropRect; if (!doc || !r) return; const x0 = Math.round(Math.max(0, r.x)), y0 = Math.round(Math.max(0, r.y)), w = Math.round(Math.min(doc.w - x0, r.w)), hh = Math.round(Math.min(doc.h - y0, r.h)); if (w < 2 || hh < 2) return;
    T.cropRect = null; cropDocTo(x0, y0, w, hh, 'Crop'); setTool('move');
  }
  /** The starting corners for a perspective crop: the crop box, or the picture with a margin. */
  function defaultCropQuad() { if (!doc) return null; const mx = doc.w * 0.1, my = doc.h * 0.1; return [{ x: mx, y: my }, { x: doc.w - mx, y: my }, { x: doc.w - mx, y: doc.h - my }, { x: mx, y: doc.h - my }]; }
  /** Straighten what is inside the four corners into a flat rectangle the size of its longest sides. */
  function applyPerspectiveCrop() {
    const q = T.cropQuad; if (!q) return;
    if (!quadOK(q)) { toast('The sides cross over each other. Drag the corners into a four-sided shape first.', { kind: 'warn' }); return; }
    const { w, h: hh } = quadSize(q); if (w < 2 || hh < 2) return;
    if (w * hh > 120e6) { toast('That would make a very large image. Drag the corners closer together.', { kind: 'warn' }); return; }
    const before = doc.structSnap(true); const inv = quadToSquare(q);
    eachCanvas((src) => perspectiveCrop(src, q, w, hh));
    for (const l of doc.layers) if (l.type === 'text') l.type = 'raster';
    // Paths follow the straightened picture; guides would no longer line up, so they are cleared.
    mapPaths(doc, (p) => { const t = inv(p.x, p.y); return { x: t.u * w, y: t.v * hh }; }); doc.guides = [];
    doc.w = w; doc.h = hh; doc.selection = null; doc.refreshFills(); T.cropQuad = null; T.cropRect = null; doc.pushStruct('Perspective crop', before, true); doc.changed(); view.fit(); T.cropMode = 'rect'; setTool('move');
    toast(`Straightened to ${w} × ${hh}px.`, { kind: 'ok' });
  }
  /** Turn the whole picture by any angle. mode: 'grow' (nothing is cut off), 'crop' (no empty corners) or 'same' (keep the size). */
  function rotateDoc(deg, mode = 'grow') {
    if (!doc) return false; deg = ((((deg + 180) % 360) + 360) % 360) - 180; if (Math.abs(deg) < 0.005) return false;
    tools[tool]?.leave?.();
    const W0 = doc.w, H0 = doc.h; const { w: nw, h: nh } = rotatedSize(W0, H0, deg, mode);
    const before = doc.structSnap(true);
    eachCanvas((src, isMask) => rotateCanvasBy(src, deg, nw, nh, { fill: isMask === true ? '#fff' : null }));
    for (const l of doc.layers) if (l.type === 'text') l.type = 'raster';
    mapGuides(doc, (g) => ({ ...g, pos: g.pos + (g.axis === 'x' ? (nw - W0) / 2 : (nh - H0) / 2) }), nw, nh);
    mapPaths(doc, (p) => rotatePoint(p, W0, H0, deg, nw, nh));
    doc.w = nw; doc.h = nh; doc.selection = null; doc.refreshFills(); T.cropRect = null; T.cropQuad = null;
    doc.pushStruct(`Rotate ${Math.round(Math.abs(deg) * 10) / 10}° ${deg > 0 ? 'right' : 'left'}`, before, true); doc.changed(); view.fit(); renderPanel(); tools[tool]?.enter?.();
    return true;
  }
  /** Straighten tool: turn the picture so the dragged line becomes level (or upright, if it is closer to upright). */
  function straightenAlong(a, b) {
    let ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI; if (Math.abs(ang) > 90) ang -= Math.sign(ang) * 180;
    const off = Math.abs(ang) > 45 ? Math.sign(ang) * 90 - ang : -ang;
    if (Math.abs(off) < 0.05) { toast('That line is already straight.'); return; }
    rotateDoc(off, 'crop'); T.cropMode = 'rect'; T.cropRect = { x: 0, y: 0, w: doc.w, h: doc.h }; renderOptions(); view.draw();
    toast(`Turned ${Math.abs(off).toFixed(1)}° ${off > 0 ? 'right' : 'left'} and cropped away the empty corners.`, { kind: 'ok', action: { label: 'Undo', onClick: () => undoAction() } });
  }
  function rotateCanvasDialog(start = 0) {
    withDoc(() => {
      let deg = start, mode = 'grow';
      const ts = Math.min(1, 360 / Math.max(doc.w, doc.h)); const thumb = makeCanvas(Math.max(1, Math.round(doc.w * ts)), Math.max(1, Math.round(doc.h * ts))); thumb.getContext('2d').drawImage(doc.composite, 0, 0, thumb.width, thumb.height);
      const pv = h('canvas.photo-rotate-preview', { width: 360, height: 250 }); const note = h('div.small.muted');
      const draw = () => {
        const x = pv.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, pv.width, pv.height);
        const r = rotatedSize(thumb.width, thumb.height, deg, mode); const k = Math.min((pv.width - 24) / Math.max(r.w, thumb.width), (pv.height - 24) / Math.max(r.h, thumb.height));
        x.translate(pv.width / 2, pv.height / 2); x.scale(k, k);
        x.save(); x.rotate((deg * Math.PI) / 180); x.globalAlpha = 0.25; x.drawImage(thumb, -thumb.width / 2, -thumb.height / 2); x.restore();
        x.save(); x.beginPath(); x.rect(-r.w / 2, -r.h / 2, r.w, r.h); x.clip(); x.fillStyle = 'rgba(128,128,128,.25)'; x.fillRect(-r.w / 2, -r.h / 2, r.w, r.h); x.rotate((deg * Math.PI) / 180); x.drawImage(thumb, -thumb.width / 2, -thumb.height / 2); x.restore();
        x.strokeStyle = '#4fd1ff'; x.lineWidth = 1.5 / k; x.strokeRect(-r.w / 2, -r.h / 2, r.w, r.h);
        const R = rotatedSize(doc.w, doc.h, deg, mode); note.textContent = `New size: ${R.w} × ${R.h}px`;
      };
      const angI = num({ value: deg, min: -180, max: 180, step: 0.1, width: 84, suffix: '°', title: 'Angle (positive turns right)', onChange: (v) => { deg = v; sl.set(Math.max(-45, Math.min(45, v))); draw(); } });
      const sl = slider({ min: -45, max: 45, step: 0.1, value: Math.max(-45, Math.min(45, deg)), unit: '°', onInput: (v) => { deg = v; angI.value = v; draw(); } });
      const modeSeg = segmented({ options: [{ value: 'grow', label: 'Grow canvas', title: 'Make the canvas bigger so nothing is cut off' }, { value: 'crop', label: 'Crop corners', title: 'Crop away the empty corners' }, { value: 'same', label: 'Keep size', title: 'Keep the canvas size; the corners are cut off' }], value: mode, onChange: (v) => { mode = v; draw(); } });
      modal({ title: 'Rotate canvas', icon: 'rotate-cw-square', width: 440, body: h('div.stack', pv, h('div.row', field('Angle', angI), h('div', { style: 'flex:1' }, sl.el)), modeSeg, note), actions: [{ label: 'Cancel' }, { label: 'Rotate', primary: true, onClick: () => { if (!rotateDoc(deg, mode)) toast('Choose an angle first.'); } }] });
      draw();
    });
  }
  /* ---------- Paths (Pen tool) ---------- */
  function newPath() { withDoc(() => { const p = { id: uid(), name: `Path ${(doc.paths || []).length + 1}`, subs: [] }; setPaths(doc, [...(doc.paths || []), p], 'New path', p.id); tools.pen.reset(); if (tool !== 'pen') setTool('pen'); else renderOptions(); }); }
  async function renamePath(p) { const name = await ask({ title: 'Rename path', label: 'Name', value: p.name, okLabel: 'Rename' }); if (!name?.trim()) return; setPaths(doc, doc.paths.map((x) => (x.id === p.id ? { ...x, name: name.trim().slice(0, 80) } : x)), 'Rename path'); renderOptions(); }
  function deletePath(p) { const list = doc.paths.filter((x) => x.id !== p.id); setPaths(doc, list, 'Delete path', list[list.length - 1]?.id || null); tools.pen.reset(); view.draw(); renderOptions(); }
  const pathHasArea = (p) => p?.subs.some((s) => s.pts.length > 2);
  function pathToSelection(p, e) {
    if (!pathHasArea(p)) { toast('Place at least three points to make a shape first.', { kind: 'warn' }); return; }
    doc.setSelection(combineSelection(doc, pathMask(p.subs, doc.w, doc.h), e), 'Selection from path'); view.draw(); renderOptions();
  }
  function fillActivePath() {
    const p = activePath(doc); if (!pathHasArea(p)) { toast('Place at least three points to make a shape first.', { kind: 'warn' }); return; }
    const c = makeCanvas(doc.w, doc.h); fillPath(c.getContext('2d'), p.subs, T.fg); doc.addLayer({ name: `${p.name} fill`, canvas: c }); doc.render(); view.draw(); renderPanel();
  }
  function strokeActivePath() {
    const p = activePath(doc); if (!p?.subs.some((s) => s.pts.length > 1)) { toast('Place at least two points first.', { kind: 'warn' }); return; }
    const c = makeCanvas(doc.w, doc.h); strokePath(c.getContext('2d'), p.subs, T.fg, Math.max(1, T.brush.size)); doc.addLayer({ name: `${p.name} stroke`, canvas: c }); doc.render(); view.draw(); renderPanel();
  }
  function pathFromSelection() {
    withDoc(() => {
      if (!doc.selection) { toast('Make a selection first.', { kind: 'warn' }); return; }
      const subs = selectionToSubs(doc.selection, doc.w, doc.h); if (!subs.length) { toast('The selection is too small to outline.', { kind: 'warn' }); return; }
      const p = { id: uid(), name: `Path ${(doc.paths || []).length + 1}`, subs }; setPaths(doc, [...(doc.paths || []), p], 'Path from selection', p.id); tools.pen.reset(); setTool('pen');
      toast(`Made “${p.name}” from the selection outline (${subs.reduce((n, s) => n + s.pts.length, 0)} points).`, { kind: 'ok' });
    });
  }
  function transformDoc(kind) {
    withDoc(() => {
      const before = doc.structSnap(true); const rot = kind === 'cw' || kind === 'ccw';
      const nw = rot ? doc.h : doc.w, nh = rot ? doc.w : doc.h;
      eachCanvas((src) => { const c = makeCanvas(nw, nh); const x = c.getContext('2d'); x.translate(nw / 2, nh / 2); if (kind === 'cw') x.rotate(Math.PI / 2); if (kind === 'ccw') x.rotate(-Math.PI / 2); if (kind === 'fliph') x.scale(-1, 1); if (kind === 'flipv') x.scale(1, -1); x.drawImage(src, -doc.w / 2, -doc.h / 2); return c; });
      for (const l of doc.layers) if (l.type === 'text') l.type = 'raster';
      const W0 = doc.w, H0 = doc.h;
      mapGuides(doc, (g) => kind === 'cw' ? (g.axis === 'x' ? { axis: 'y', pos: g.pos } : { axis: 'x', pos: H0 - g.pos }) : kind === 'ccw' ? (g.axis === 'x' ? { axis: 'y', pos: W0 - g.pos } : { axis: 'x', pos: g.pos })
        : kind === 'fliph' ? (g.axis === 'x' ? { ...g, pos: W0 - g.pos } : g) : (g.axis === 'y' ? { ...g, pos: H0 - g.pos } : g), nw, nh);
      mapPaths(doc, (q) => (kind === 'cw' ? { x: H0 - q.y, y: q.x } : kind === 'ccw' ? { x: q.y, y: W0 - q.x } : kind === 'fliph' ? { x: W0 - q.x, y: q.y } : { x: q.x, y: H0 - q.y }));
      doc.w = nw; doc.h = nh; doc.selection = null; doc.refreshFills(); doc.pushStruct({ cw: 'Rotate right', ccw: 'Rotate left', fliph: 'Flip horizontal', flipv: 'Flip vertical' }[kind], before, true); doc.changed(); view.fit();
    });
  }
  /** Add pictures to the open image as new layers (fitted inside the canvas), then show the Transform handles. */
  async function placeImages(files) {
    if (!files?.length) return;
    if (!doc) { for (const f of files) openDoc(await PhotoDoc.fromImage(f, (f.name || 'Image').replace(/\.\w+$/, ''))); return; }
    tools[tool]?.leave?.();
    for (const f of files) {
      let img; try { img = await loadImage(f); } catch { toast(`Could not read “${f.name || 'that file'}”`, { kind: 'error' }); continue; }
      const k = Math.min(1, (doc.w * 0.9) / img.width, (doc.h * 0.9) / img.height); const w = img.width * k, hh = img.height * k;
      const l = doc.addLayer({ name: (f.name || 'Image').replace(/\.\w+$/, '') });
      const x = l.canvas.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(img, (doc.w - w) / 2, (doc.h - hh) / 2, w, hh);
      if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
      if (f instanceof File) project.assets.add(f).catch(() => { });
    }
    doc.render(); renderPanel(); setTool('transform');
    toast(files.length > 1 ? `Added ${files.length} images as layers. Drag the corners to resize, then press Enter.` : 'Added as a new layer. Drag the corners to resize it, then press Enter.', { kind: 'ok', ms: 4000 });
  }
  async function addImageLayer() { const files = await platform.openFiles({ accept: 'image/*', multiple: true }); if (files.length) await placeImages(files); }
  async function placeAsset(id) { const a = project.assets.get(id); const b = await project.assets.blob(id); if (!b) return; const f = new File([b], a?.name || 'Image.png', { type: b.type }); await placeImages([f]); }
  function canvasSizeDialog() {
    withDoc(() => {
      let w = doc.w, hh = doc.h, anchor = 'center';
      const wI = num({ value: w, min: 1, max: 16000, width: 90, onChange: (v) => (w = v) }); const hI = num({ value: hh, min: 1, max: 16000, width: 90, onChange: (v) => (hh = v) });
      const anchors = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'];
      const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(3,28px);gap:4px' }, anchors.map((a) => h('button', { type: 'button', class: 'btn btn-sm' + (a === anchor ? ' btn-primary' : ''), dataset: { a }, style: 'width:28px;height:28px;padding:0', onclick: (e) => { anchor = a; grid.querySelectorAll('button').forEach((b) => b.classList.toggle('btn-primary', b.dataset.a === a)); } }, '')));
      modal({ title: 'Canvas size', width: 420, body: h('div.stack', h('div.small.muted', 'Make the canvas bigger (adds empty space) or smaller (trims the edges) without stretching the picture.'), h('div.row', field('Width', wI), field('Height', hI)), h('div.row', h('span.small.muted', 'Keep the picture at'), grid)), actions: [{ label: 'Cancel' }, { label: 'Change canvas', primary: true, onClick: () => {
        tools[tool]?.leave?.();
        const ox = anchor.includes('left') ? 0 : anchor.includes('right') ? w - doc.w : Math.round((w - doc.w) / 2);
        const oy = anchor.startsWith('top') ? 0 : anchor.startsWith('bottom') ? hh - doc.h : Math.round((hh - doc.h) / 2);
        const before = doc.structSnap(true);
        // New space is empty on picture layers and shown (white) on masks.
        eachCanvas((src, isMask) => { const c = isMask === true ? makeMask(w, hh, true) : makeCanvas(w, hh); const x = c.getContext('2d'); if (isMask === true) x.clearRect(ox, oy, doc.w, doc.h); x.drawImage(src, ox, oy); return c; });
        for (const l of doc.layers) if (l.type === 'text' && l.text) { l.text.x += ox; l.text.y += oy; }
        mapGuides(doc, (g) => ({ ...g, pos: g.pos + (g.axis === 'x' ? ox : oy) }), w, hh); mapPaths(doc, (q) => ({ x: q.x + ox, y: q.y + oy }));
        doc.w = w; doc.h = hh; doc.selection = null; doc.refreshFills(); doc.pushStruct('Canvas size', before, true); doc.changed(); view.fit();
      } }] });
    });
  }
  function resizeDialog() {
    withDoc(() => {
      let w = doc.w, hh = doc.h, lock = true; const ratio = doc.w / doc.h;
      const wI = num({ value: w, min: 1, max: 16000, width: 90, onChange: (v) => { w = v; if (lock) { hh = Math.round(v / ratio); hI.value = hh; } } });
      const hI = num({ value: hh, min: 1, max: 16000, width: 90, onChange: (v) => { hh = v; if (lock) { w = Math.round(v * ratio); wI.value = w; } } });
      modal({ title: 'Resize image', width: 400, body: h('div.stack', h('div.row', field('Width', wI), field('Height', hI)), toggle({ label: 'Keep proportions', value: true, onChange: (v) => (lock = v) })), actions: [{ label: 'Cancel' }, { label: 'Resize', primary: true, onClick: () => {
        const before = doc.structSnap(true); eachCanvas((src) => { const c = makeCanvas(w, hh); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, w, hh); return c; });
        for (const l of doc.layers) if (l.type === 'text') l.type = 'raster';
        const kx = w / doc.w, ky = hh / doc.h; mapGuides(doc, (g) => ({ ...g, pos: g.pos * (g.axis === 'x' ? kx : ky) }), w, hh); mapPaths(doc, (q) => ({ x: q.x * kx, y: q.y * ky }));
        doc.w = w; doc.h = hh; doc.selection = null; doc.refreshFills(); doc.pushStruct('Resize image', before, true); doc.changed(); view.fit();
      } }] });
    });
  }

  /* ---------- Text editing ---------- */
  function editText(l, isNew) {
    const t = l.text; const ta = h('textarea.input', { rows: 3, value: t.content });
    const sizeI = num({ value: t.size, min: 4, max: 2000, width: 70, onChange: (v) => { t.size = v; upd(); } });
    const upd = rafThrottle(() => { t.content = ta.value; renderTextLayer(l, doc.w, doc.h); doc.render(); view.draw(); });
    ta.addEventListener('input', upd);
    const commit = doc.beginEdit(l, isNew ? 'Add text' : 'Edit text');
    const fonts = ['Inter, system-ui, sans-serif', 'Georgia, serif', '"Times New Roman", serif', 'Impact, sans-serif', '"Arial Black", sans-serif', '"Courier New", monospace', '"Comic Sans MS", cursive', '"Trebuchet MS", sans-serif', 'Verdana, sans-serif', '"JetBrains Mono", monospace'];
    modal({ title: isNew ? 'Add text' : 'Edit text', icon: 'type', width: 460, body: h('div.stack', ta,
      h('div.row.wrap', select({ options: fonts.map((f) => ({ value: f, label: f.split(',')[0].replace(/"/g, '') })), value: t.font, onChange: (v) => { t.font = v; upd(); } }), sizeI, colorInput({ value: t.color, onInput: (v) => { t.color = v; upd(); } }),
        segmented({ options: [{ value: 'left', icon: 'align-left' }, { value: 'center', icon: 'align-center' }, { value: 'right', icon: 'align-right' }], value: t.align, onChange: (v) => { t.align = v; upd(); } })),
      h('div.row.wrap', segmented({ options: [{ value: '400', label: 'Regular' }, { value: '700', label: 'Bold' }, { value: '900', label: 'Black' }], value: String(t.weight || 700), onChange: (v) => { t.weight = +v; upd(); } }), toggle({ label: 'Shadow', value: !!t.shadow, onChange: (v) => { t.shadow = v; upd(); } }), toggle({ label: 'Outline', value: !!t.stroke, onChange: (v) => { t.stroke = v; upd(); } }))),
      actions: [{ label: 'Done', primary: true }], onClose: () => { upd(); commit(); renderPanel(); } });
    setTimeout(() => { ta.focus(); ta.select(); }, 50);
  }

  /* ---------- Right panel ---------- */
  let panel = 'layers';
  function renderPanel(full = true) {
    if (full) clear(panelTabs).append(tabs({ items: [{ value: 'layers', label: 'Layers' }, { value: 'channels', label: 'Channels' }, { value: 'adjust', label: 'Adjust' }, { value: 'looks', label: 'Looks' }, { value: 'filters', label: 'Filters' }, { value: 'ai', label: 'AI' }, { value: 'history', label: 'History' }], value: panel, onChange: (v) => { if (v !== panel) { clearPreview(); adjust = defaultAdjust(); filterSel = null; for (const k in opParams) delete opParams[k]; } panel = v; renderPanel(); }, cls: 'photo-tabs' }));
    if (!full && panel !== 'layers' && panel !== 'history') return;
    const same = panelBody.dataset.panel === panel; const scroll = panelBody.scrollTop; histView = null;
    clear(panelBody); panelBody.dataset.panel = panel;
    if (!doc) { panelBody.append(h('div.muted.pad', 'Open an image to start.')); return; }
    ({ layers: layersPanel, channels: channelsPanel, adjust: adjustPanel, looks: looksPanel, filters: filtersPanel, ai: aiPanel, history: historyPanel })[panel]();
    if (same) panelBody.scrollTop = scroll;
  }
  function thumbOfLayer(L, mask = false) {
    const W = 44, H = 30; const c = makeCanvas(W, H); const x = c.getContext('2d'); const k = Math.min(W / doc.w, H / doc.h); const dx = (W - doc.w * k) / 2, dy = (H - doc.h * k) / 2;
    if (mask) { x.fillStyle = '#000'; x.fillRect(dx, dy, doc.w * k, doc.h * k); }
    x.drawImage(mask ? L.mask : L.canvas, dx, dy, doc.w * k, doc.h * k); return c;
  }
  /** Rows of the Layers panel, top first: folders open or closed, clipped layers marked. */
  function layerRows() {
    const rows = []; const kids = doc.childMap();
    const walk = (pid, depth) => {
      const list = kids.get(pid) || []; const units = doc.unitsOf(list);
      const clipped = new Set(units.flatMap((u) => u.clipped)); const bases = new Set(units.filter((u) => u.clipped.length).map((u) => u.base));
      for (let i = list.length - 1; i >= 0; i--) { const L = list[i]; rows.push({ L, depth, clipped: clipped.has(L), base: bases.has(L) }); if (isGroup(L) && !L.collapsed) walk(L.id, depth + 1); }
    };
    walk('', 0); return rows;
  }
  /** Make L the active layer; onMask: paint on its mask instead of its picture. Ctrl/Cmd+click adds or removes a layer, Shift+click picks a run of layers. */
  function selectLayer(L, onMask = false, e = null) {
    if (e && (mod(e) || e.shiftKey) && doc.activeId && doc.activeId !== L.id || (e && mod(e) && doc.picked.size)) {
      if (e.shiftKey) {
        const rows = layerRows().map((r) => r.L); const a = rows.indexOf(doc.active), b = rows.indexOf(L);
        if (a >= 0 && b >= 0) { const [i, j] = a < b ? [a, b] : [b, a]; doc.picked = new Set(rows.slice(i, j + 1).map((r) => r.id)); }
      } else if (doc.picked.has(L.id) || L.id === doc.activeId) {
        doc.picked.delete(L.id); if (L.id === doc.activeId) { const next = [...doc.picked][0]; if (next) { doc.activeId = next; doc.picked.delete(next); } }
      } else { doc.picked.add(doc.activeId); doc.picked.add(L.id); doc.activeId = L.id; }
      doc.picked.delete(doc.activeId); doc.maskEdit = false; doc.viewMask = false; renderPanel(false); renderOptions(); return;
    }
    onMask = !!(onMask && L.mask); const had = doc.picked.size; doc.picked.clear();
    if (doc.activeId === L.id && doc.maskEdit === onMask) { if (had) renderPanel(false); return; }
    if (doc.activeId !== L.id) { doc.activeId = L.id; doc.viewMask = false; tools[tool]?.layerChanged?.(); }
    doc.maskEdit = onMask; doc.render(); view.draw(); renderPanel(false); renderOptions();
  }
  const chosenIds = () => doc.pickedLayers().map((l) => l.id);
  function groupChosen() { return withDoc(() => { const g = doc.groupLayers(chosenIds()); if (g) { panel = 'layers'; renderPanel(); } return g; }); }
  function ungroupActive() { return withDoc(() => { const l = doc.active; const g = isGroup(l) ? l : doc.parentOf(l); if (!g) { toast('This layer is not in a folder.', { kind: 'warn' }); return; } doc.ungroup(g.id); }); }
  function toggleClip(L = doc?.active) {
    return withDoc(() => {
      if (!L) return; if (L.clip) { doc.setClip(L, false); return; }
      const s = doc.siblings(L); const below = s[s.indexOf(L) - 1];
      if (!below) { toast('There is no layer below this one (in its folder) to clip it to.', { kind: 'warn' }); return; }
      if (below.type === 'adjust' && !below.clip) toast('Clipping to an adjustment layer has no effect: move a picture layer under this one.', { kind: 'warn' });
      doc.setClip(L, true);
    });
  }
  function mergeDown(L) {
    if (doc.picked.size) { doc.mergeLayers(chosenIds()); return; }
    const r = doc.mergeDown(L.id);
    if (r === 'adjust') toast('Can not merge onto an adjustment layer. Move this layer or merge the adjustment down first.', { kind: 'warn' });
    else if (r === 'group') toast('The layer below is a folder. Merge the folder first (right-click it > Merge folder), or move this layer into it.', { kind: 'warn' });
    else if (r === 'bottom') toast(doc.parentOf(L) ? 'This is the bottom layer of its folder: there is nothing below it in the folder to merge into.' : 'There is no layer below this one.', { kind: 'warn' });
  }
  let styleClip = null;
  function openLayerStyle(L = doc?.active, start) {
    return withDoc(() => {
      if (!L || L.type === 'adjust') { toast('Layer styles go on picture, text, fill layers and folders, not on adjustment layers.', { kind: 'warn' }); return; }
      layerStyleDialog({ layer: L, start, fg: T.fg, bg: T.bg, onLive: () => liveRender(), onDone: (keep, before) => { if (keep) doc.commitStyle(L, before); else { doc.render(); view.draw(); } renderPanel(false); } });
    });
  }
  function layersPanel() {
    const l = doc.active; const kids = doc.childMap();
    const list = h('div.layer-list');
    for (const { L, depth, clipped, base } of layerRows()) {
      const isAdj = L.type === 'adjust', grp = isGroup(L); const isFilt = isAdj && L.adj?.kind === 'filter';
      const kind = isFilt ? { name: adjName(L.adj), icon: groupOf(filterById(L.adj.params?.id))?.icon || 'droplet' } : isAdj ? ADJ_KINDS.find((k) => k.id === L.adj?.kind) : null;
      const onMask = L === l && !!L.mask && (doc.maskEdit || isAdj || grp);
      const thumbClick = (e) => { e.stopPropagation(); if (mod(e)) { doc.setSelection(doc.layerToSelection(L), 'Select layer pixels'); renderOptions(); view.draw(); return; } selectLayer(L, false, e); };
      const pic = isAdj ? h('div.layer-thumb.adj', { dataset: { tip: isFilt ? kind.name + ' filter layer: filters the layers below it. Change it below the list; paint its mask to filter only parts.' : (kind?.name || 'Adjustment') + ' adjustment layer: changes the layers below it. Edit it below the list.' } }, icon(kind?.icon || 'sliders-horizontal', 16))
        : grp ? h('div.layer-thumb.adj.folder', { dataset: { tip: 'Folder. Ctrl+click to select what is in it.' }, onclick: thumbClick }, icon(L.collapsed ? 'folder' : 'folder-open', 17))
        : L.type === 'fill' ? h('div', { class: 'layer-thumb fillthumb', style: { background: fillCSS(L.fill) }, dataset: { tip: fillName(L.fill) + ' layer: double-click its settings below to change it. Ctrl+click to select it.' }, onclick: thumbClick })
        : h('div', { class: 'layer-thumb' + (L === l && L.mask && !onMask ? ' edit' : ''), dataset: { tip: 'Ctrl+click to select the layer’s pixels' }, onclick: thumbClick }, thumbOfLayer(L));
      const mk = L.mask ? h('div', { class: 'layer-thumb mask' + (onMask ? ' edit' : '') + (L.maskOn === false ? ' off' : ''), dataset: { tip: 'Layer mask: click to paint on it (white shows, black hides). Alt+click to see it. Shift+click to turn it off or on.' },
        onclick: (e) => {
          e.stopPropagation();
          if (e.shiftKey) { doc.setProp(L, 'maskOn', L.maskOn === false, L.maskOn === false ? 'Turn mask on' : 'Turn mask off'); return; }
          selectLayer(L, true); if (e.altKey) { doc.viewMask = !doc.viewMask; doc.render(); view.draw(); renderPanel(false); }
        } }, thumbOfLayer(L, true)) : null;
      const n = grp ? (kids.get(L.id) || []).length : 0;
      list.append(h('div', { class: 'layer-row' + (L === l ? ' sel' : doc.picked.has(L.id) ? ' picked' : '') + (doc.shownDeep(L) ? '' : ' off') + (clipped ? ' clipped' : '') + (grp ? ' group' : ''), dataset: { id: L.id }, style: { paddingLeft: 4 + depth * 16 + 'px' },
        onclick: (e) => { if (dnd?.justDropped) return; selectLayer(L, isAdj || grp || L.type === 'fill', e); },
        ondblclick: async (e) => { if (e.target.closest('.layer-fx')) return; if (L.type === 'text') { editText(L); return; } const nm = await ask({ title: grp ? 'Rename folder' : 'Rename layer', value: L.name }); if (nm?.trim()) doc.setProp(L, 'name', nm.trim(), grp ? 'Rename folder' : 'Rename layer'); },
        oncontextmenu: (e) => { if (!doc.picked.has(L.id) && L !== l) selectLayer(L, isAdj); contextMenu(e, layerMenu(L)); } },
        iconBtn(L.visible ? 'eye' : 'eye-off', L.visible ? 'Hide' : 'Show', (e) => { e.stopPropagation(); doc.setProp(L, 'visible', !L.visible, L.visible ? 'Hide layer' : 'Show layer'); }, { size: 'sm' }),
        grp ? iconBtn(L.collapsed ? 'chevron-right' : 'chevron-down', L.collapsed ? 'Open folder' : 'Close folder', (e) => { e.stopPropagation(); L.collapsed = !L.collapsed; doc.version++; renderPanel(false); }, { size: 'sm', cls: 'layer-twisty' }) : null,
        clipped ? h('span.layer-clip', { dataset: { tip: 'Clipped: shows only where the layer below it has pixels' } }, icon('corner-down-right', 13)) : null,
        pic, mk,
        h('div', { class: 'layer-name' + (base ? ' base' : '') }, L.type === 'text' ? icon('type', 12) : null, h('span.layer-label', L.name), grp ? h('span.layer-count', String(n)) : null),
        hasFx(L.fx) ? h('button', { type: 'button', class: 'layer-fx', dataset: { tip: 'Layer style: ' + fxSummary(L.fx) + '. Click to change it.' }, onclick: (e) => { e.stopPropagation(); selectLayer(L); openLayerStyle(L); } }, 'fx') : null,
        L.lockAlpha ? h('span.layer-lock', { dataset: { tip: 'Transparent pixels are locked: paint only changes pixels that are there' } }, icon('grid-2x2', 12)) : null,
        L.locked ? h('span.layer-lock', { dataset: { tip: 'Locked' } }, icon('lock', 12)) : null,
        h('span.layer-grip', { dataset: { tip: 'Drag to move' } }, icon('grip-vertical', 14))));
    }
    attachLayerDrag(list);
    const opS = slider({ label: 'Opacity', min: 0, max: 100, value: Math.round(l.opacity * 100), unit: '%', onInput: (v) => { l._op ??= l.opacity; l.opacity = v / 100; liveRender(); }, onChange: (v) => { const v0 = l._op ?? l.opacity; delete l._op; l.opacity = v0; doc.setProp(l, 'opacity', v / 100, 'Layer opacity'); } });
    const fillS = l.type === 'adjust' ? null : slider({ label: 'Fill', min: 0, max: 100, value: Math.round((l.fillOpacity ?? 1) * 100), unit: '%', onInput: (v) => { l._fo ??= l.fillOpacity ?? 1; l.fillOpacity = v / 100; liveRender(); }, onChange: (v) => { const v0 = l._fo ?? l.fillOpacity; delete l._fo; l.fillOpacity = v0; doc.setProp(l, 'fillOpacity', v / 100, 'Fill opacity'); } });
    if (fillS) fillS.el.dataset.tip = 'Fill fades the layer’s own pixels but not its layer style (Opacity fades both)';
    const pickN = doc.pickedLayers().length;
    panelBody.append(h('div.pad.stack.layer-head',
      field('Blend', select({ options: blendOptions({ group: isGroup(l) }), value: l.blend, onChange: (v) => doc.setProp(l, 'blend', v, 'Blend mode') })),
      h('div.layer-sliders', opS.el, fillS?.el),
      h('div.row.layer-locks', h('span.small.muted', 'Lock'),
        hasPixels(l) && l.type === 'raster' ? button({ icon: 'grid-2x2', size: 'sm', variant: l.lockAlpha ? 'primary' : 'ghost', title: 'Lock transparent pixels: paint only where the layer already has pixels', onClick: () => doc.setProp(l, 'lockAlpha', !l.lockAlpha, l.lockAlpha ? 'Unlock transparency' : 'Lock transparency') }) : null,
        button({ icon: l.locked ? 'lock' : 'lock-open', size: 'sm', variant: l.locked ? 'primary' : 'ghost', title: l.locked ? 'Unlock the layer' : 'Lock the layer (no painting or moving)', onClick: () => doc.setProp(l, 'locked', !l.locked, l.locked ? 'Unlock layer' : 'Lock layer') }),
        pickN > 1 ? h('span.small.layer-picked', `${pickN} layers chosen`) : null)),
      list,
      h('div.layer-actions', iconBtn('plus', 'New layer (Ctrl+Shift+N)', () => { doc.addLayer({}); view.draw(); }),
        iconBtn('folder-plus', pickN > 1 ? 'Put the chosen layers in a folder (Ctrl+G)' : 'New folder (Ctrl+G puts the chosen layers in one)', () => { if (pickN > 1) groupChosen(); else doc.addLayer({ type: 'group' }); }),
        iconBtn('image-plus', 'Add an image as a new layer', () => addImageLayer()),
        iconBtn('paint-bucket', 'New fill layer (solid color, gradient or pattern)', (e) => dropdown(e.currentTarget, fillMenu())),
        iconBtn('contrast', 'New adjustment layer (Curves, Levels, Color mixer…): changes everything below it and can be edited any time', (e) => dropdown(e.currentTarget, adjMenu())),
        iconBtn('square-dashed', l.mask ? 'This layer already has a mask' : doc.selection ? 'Add a mask that shows only the selection' : 'Add a layer mask (paint black to hide parts of this layer)', () => { if (!l.mask) doc.addMask(l, doc.selection ? 'selection' : 'reveal'); }),
        iconBtn('sparkles', 'Layer style: shadow, stroke, glow, bevel, overlays…', () => openLayerStyle(l)),
        iconBtn('copy', 'Duplicate', () => doc.duplicateLayer(l.id)),
        iconBtn('merge', pickN > 1 ? 'Merge the chosen layers (Ctrl+E)' : isGroup(l) ? 'Merge the folder into one layer (Ctrl+E)' : 'Merge down (Ctrl+E)', () => mergeDown(l)),
        h('div.spacer'), iconBtn('trash-2', pickN > 1 ? 'Delete the chosen layers' : isGroup(l) ? 'Delete the folder and what is in it' : 'Delete layer', () => deleteChosen())));
    if (l.type === 'adjust') panelBody.append(l.adj?.kind === 'filter' ? filterLayerProps(l) : adjProps(l));
    if (l.type === 'fill') panelBody.append(fillProps(l));
    if (isGroup(l)) panelBody.append(section(h('span.props-title', icon('folder-open', 14), 'Folder'), h('div.pad.stack', h('div.small.muted', l.blend === 'pass-through'
      ? 'Pass through: the layers in this folder mix with everything below it, as if they were not in a folder (adjustment layers inside change the layers below too). Pick another blend mode to keep the folder’s effects inside it.'
      : 'The folder is drawn as one picture first, then blended with the layers below. Adjustment layers inside change only the folder’s own layers.'),
    h('div.row.wrap', button({ label: 'Ungroup', icon: 'ungroup', size: 'sm', onClick: () => doc.ungroup(l.id) }), button({ label: 'Merge folder', icon: 'merge', size: 'sm', onClick: () => doc.mergeGroup(l.id) }), button({ label: 'Layer style…', icon: 'sparkles', size: 'sm', onClick: () => openLayerStyle(l) }))), { cls: 'photo-props' }));
    if (l.mask) panelBody.append(maskProps(l));
  }
  /** The layer list as text for the AI: folders, clipping, styles and settings. */
  function describeLayers() {
    const kids = doc.childMap(); const out = [];
    const walk = (pid, depth) => {
      const list = kids.get(pid) || [];
      for (let i = list.length - 1; i >= 0 && out.length < 80; i--) {
        const l = list[i]; const tags = [];
        if (isGroup(l)) tags.push('folder' + (l.blend === 'pass-through' ? '' : ', ' + blendName(l.blend)) + (l.collapsed ? ', closed' : ''));
        else if (l.type === 'adjust') tags.push(l.adj?.kind === 'filter' ? adjName(l.adj) + ' filter layer' : kindName(l.adj?.kind) + ' adjustment layer');
        else if (l.type === 'fill') tags.push(fillName(l.fill).toLowerCase() + ' layer');
        else if (l.type === 'text') tags.push('text: "' + String(l.text?.content || '').slice(0, 40) + '"');
        if (l.clip) tags.push('clipped to the layer below');
        if (hasFx(l.fx)) tags.push('style: ' + fxSummary(l.fx));
        if (!isGroup(l) && l.type !== 'adjust' && l.blend !== 'source-over') tags.push(blendName(l.blend) + ' blend');
        if (l.opacity < 1) tags.push(Math.round(l.opacity * 100) + '% opacity'); if ((l.fillOpacity ?? 1) < 1) tags.push(Math.round(l.fillOpacity * 100) + '% fill');
        if (l.mask) tags.push(l.maskOn === false ? 'mask off' : 'masked'); if (!l.visible) tags.push('hidden'); if (l.locked) tags.push('locked'); if (l.lockAlpha) tags.push('transparency locked');
        out.push('  '.repeat(depth) + '- ' + l.name + (tags.length ? ' [' + tags.join(', ') + ']' : ''));
        if (isGroup(l)) walk(l.id, depth + 1);
      }
    };
    walk('', 0); return out.join('\n');
  }
  function deleteChosen() {
    const ids = chosenIds(); if (!doc.removeLayers(ids)) toast('A picture needs at least one layer.', { kind: 'warn' });
  }
  /** Ctrl+] / Ctrl+[ move the active layer one step; front and back move the chosen layers to the top or bottom of their folder. */
  function arrange(how) {
    return withDoc(() => {
      const l = doc.active;
      if (how === 'up' || how === 'down') { doc.moveLayer(l.id, how === 'up' ? 1 : -1); return; }
      const ids = chosenIds(); const sib = doc.siblings(l).filter((x) => !ids.includes(x.id)); if (!sib.length) return;
      doc.moveLayersTo(ids, (how === 'front' ? sib[sib.length - 1] : sib[0]).id, how === 'front' ? 'above' : 'below');
    });
  }
  /** Move the selected pixels to a new layer (Ctrl+Shift+J): one undo step. */
  function layerViaCut() {
    withDoc(() => {
      const src = doc.active; if (!hasPixels(src) || src.type === 'fill') { toast('Choose a picture layer to cut from.', { kind: 'warn' }); return; }
      if (!doc.selection) { toast('Select the part to cut first.', { kind: 'warn' }); return; }
      if (!T.canPaint()) return;
      const mark = doc.history.mark(); const sel = selectionCanvas(doc);
      const c = cloneCanvas(src.canvas); const cx = c.getContext('2d'); cx.globalCompositeOperation = 'destination-in'; cx.drawImage(sel, 0, 0);
      const commit = doc.beginEdit(src, 'Cut'); const x = src.canvas.getContext('2d'); x.globalCompositeOperation = 'destination-out'; x.drawImage(sel, 0, 0); x.globalCompositeOperation = 'source-over'; commit();
      doc.addLayer({ name: src.name + ' (cut)', canvas: c }); doc.history.combineSince(mark, 'Layer via cut'); view.draw();
    });
  }
  function alignMenu() {
    const n = doc ? doc.topmostOnly(doc.pickedLayers()).length : 0; const to = n > 1 ? 'layers' : 'canvas';
    const al = (how) => withDoc(() => { if (!doc.alignLayers(chosenIds(), how, to)) toast('Nothing to line up: the chosen layers are empty.', { kind: 'warn' }); });
    const ds = (how) => withDoc(() => { if (!doc.distributeLayers(chosenIds(), how)) toast('Choose three or more layers to spread them out evenly (Ctrl+click in Layers).', { kind: 'warn' }); });
    return [{ label: n > 1 ? 'Line up the chosen layers' : 'Line up with the canvas', disabled: true },
      { label: 'Left edges', icon: 'align-start-vertical', onClick: () => al('left') }, { label: 'Centers (across)', icon: 'align-center-vertical', onClick: () => al('hcenter') }, { label: 'Right edges', icon: 'align-end-vertical', onClick: () => al('right') },
      { label: 'Top edges', icon: 'align-start-horizontal', onClick: () => al('top') }, { label: 'Middles (up and down)', icon: 'align-center-horizontal', onClick: () => al('vcenter') }, { label: 'Bottom edges', icon: 'align-end-horizontal', onClick: () => al('bottom') },
      '-', { label: 'Spread evenly across', icon: 'align-horizontal-space-around', disabled: n < 3, onClick: () => ds('hspace') }, { label: 'Spread evenly up and down', icon: 'align-vertical-space-around', disabled: n < 3, onClick: () => ds('vspace') },
      { label: 'Spread centers across', disabled: n < 3, onClick: () => ds('hcenter') }, { label: 'Spread middles up and down', disabled: n < 3, onClick: () => ds('vcenter') }];
  }
  /** Drag rows to reorder layers, or onto a folder to put them in it. Touch: drag by the handle on the right. */
  let dnd = null;
  function attachLayerDrag(list) {
    const mark = h('div.layer-drop'); list.append(mark);
    list.addEventListener('pointerdown', (e) => {
      const row = e.target.closest('.layer-row'); if (!row || e.button !== 0) return;
      if (e.target.closest('button, input, select, .layer-thumb.mask')) return;
      if (e.pointerType === 'touch' && !e.target.closest('.layer-grip')) return;
      dnd = { id: row.dataset.id, x: e.clientX, y: e.clientY, on: false, target: null, where: null, list, mark };
      if (e.pointerType === 'touch') e.preventDefault();
    });
  }
  window.addEventListener('pointermove', (e) => {
    if (!dnd || !dnd.list.isConnected) { dnd = null; return; }
    if (!dnd.on && Math.hypot(e.clientX - dnd.x, e.clientY - dnd.y) < 6) return;
    dnd.on = true; dnd.list.classList.add('dragging');
    const rows = [...dnd.list.querySelectorAll('.layer-row')]; let hit = null;
    for (const r of rows) { const b = r.getBoundingClientRect(); if (e.clientY >= b.top && e.clientY <= b.bottom) { hit = { r, b }; break; } }
    if (!hit && rows.length) { const first = rows[0].getBoundingClientRect(), last = rows[rows.length - 1].getBoundingClientRect(); if (e.clientY < first.top) hit = { r: rows[0], b: first }; else if (e.clientY > last.bottom) hit = { r: rows[rows.length - 1], b: last }; }
    dnd.list.querySelectorAll('.layer-row.drop-into').forEach((r) => r.classList.remove('drop-into'));
    if (!hit) { dnd.target = null; dnd.mark.style.display = 'none'; return; }
    const L = doc.layerById(hit.r.dataset.id); const rel = (e.clientY - hit.b.top) / hit.b.height;
    const where = isGroup(L) && rel > 0.28 && rel < 0.72 ? 'into' : rel < 0.5 ? 'above' : 'below';
    dnd.target = L.id; dnd.where = where;
    const lr = dnd.list.getBoundingClientRect();
    if (where === 'into') { hit.r.classList.add('drop-into'); dnd.mark.style.display = 'none'; }
    else { dnd.mark.style.display = 'block'; dnd.mark.style.top = (where === 'above' ? hit.b.top : hit.b.bottom) - lr.top + dnd.list.scrollTop - 1 + 'px'; dnd.mark.style.left = hit.r.style.paddingLeft; }
  });
  window.addEventListener('pointerup', () => {
    if (!dnd) return; const d = dnd; dnd = null;
    if (!d.on || !doc) return;
    d.list.classList.remove('dragging'); d.mark.style.display = 'none';
    const ids = doc.picked.has(d.id) || d.id === doc.activeId ? chosenIds() : [d.id];
    if (d.target && !ids.includes(d.target)) doc.moveLayersTo(ids, d.target, d.where);
    dnd = { justDropped: true }; setTimeout(() => { if (dnd?.justDropped) dnd = null; }, 0);
  });
  function adjMenu() { return [...adjGroups((k) => ({ label: k.name, icon: k.icon, hint: k.desc, onClick: () => newAdjLayer(k.id) })), '-', { label: 'Filter layer', icon: 'droplet', hint: 'A filter you can change or remove later', submenu: () => filterLayerMenu() }]; }
  /** Filters by group, each added as a filter layer with its usual settings. */
  function filterLayerMenu() { return FILTER_GROUPS.map((g) => ({ label: g.name, icon: g.icon, submenu: () => ALL_FILTERS.filter((f) => f.group === g.id).map((f) => ({ label: f.name, hint: f.desc, onClick: () => addFilterLayer(f, null) })) })); }
  /** The adjustment kinds for a menu, in three groups: light, color, special. */
  function adjGroups(item) { const out = []; ADJ_KINDS.forEach((k) => { if (k.id === 'huesat' || k.id === 'bw') out.push('-'); out.push(item(k)); }); return out; }
  function fillMenu() { return FILL_KINDS.map((k) => ({ label: k.name, icon: k.icon, onClick: () => newFillLayer(k.id) })); }
  /** Add an adjustment layer above the active layer. With a selection, it only changes the selected area. */
  function newAdjLayer(kind, params, name) {
    return withDoc(() => {
      const before = doc.structSnap(false);
      const l = doc.addAdjustment(kind, params ? JSON.parse(JSON.stringify(params)) : undefined, { name, record: false });
      if (doc.selection) { l.mask = doc.selectionMask(); l.maskOn = true; }
      doc.pushStruct('New ' + adjName(l.adj) + ' layer', before); doc.changed();
      panel = 'layers'; renderPanel(); return l;
    });
  }
  /** Add a fill layer (solid, gradient or pattern) above the active layer; with a selection it only fills the selection. */
  function newFillLayer(kind = 'solid', fill) {
    return withDoc(() => {
      const before = doc.structSnap(false);
      const l = doc.addFill(fill || defaultFill(kind, T.fg, T.bg), { record: false });
      if (doc.selection) { l.mask = doc.selectionMask(); l.maskOn = true; }
      doc.pushStruct('New ' + fillName(l.fill).toLowerCase() + ' layer', before); doc.changed();
      panel = 'layers'; renderPanel(); return l;
    });
  }
  function fillProps(l) {
    let before = JSON.parse(JSON.stringify(l.fill));
    const live = rafThrottle(() => { doc.refreshFill(l); liveRender(); });
    const ed = fillEditor(l.fill, { fg: T.fg, bg: T.bg, onInput: live, onCommit: (label) => { doc.refreshFill(l); doc.commitFill(l, before, label); before = JSON.parse(JSON.stringify(l.fill)); } });
    return section(h('span.props-title', icon('paint-bucket', 14), fillName(l.fill)), h('div.pad.stack', ed, h('div.small.muted', 'A fill layer always covers the whole picture; add a mask to limit where it shows. Rasterize it (right-click) to paint on it.')), { cls: 'photo-props' });
  }
  /** Settings of the active adjustment layer. The editor stays open while you work in it (it is rebuilt only when the settings change some other way, like Undo). */
  function adjProps(l) {
    const json = JSON.stringify(l.adj);
    if (adjEd && adjEd.layerId === l.id && adjEd.json === json) return adjEd.el;
    const kind = ADJ_KINDS.find((k) => k.id === l.adj.kind); let before = JSON.parse(json);
    const live = rafThrottle(liveRender);
    const under = () => doc.compositeUnder(l, 512);
    const set = (p) => { l.adj.params = p; adjEd.json = JSON.stringify(l.adj); };
    const below = under();
    const ed = adjEditor(l.adj.kind, l.adj.params, {
      hist: histogram(below), src: below,
      auto: l.adj.kind === 'adjust' ? () => { const c = under(); return autoEnhance(c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height)); } : null,
      onInput: (p) => { set(p); live(); },
      onCommit: (p, label) => { set(p); doc.commitAdj(l, before, label); before = JSON.parse(adjEd.json); },
    });
    const el = section(h('span.props-title', icon(kind?.icon || 'sliders-horizontal', 14), kindName(l.adj.kind)), h('div.pad.stack', ed), {
      cls: 'photo-props', actions: [iconBtn('rotate-ccw', 'Reset to no change', () => { const b = JSON.parse(JSON.stringify(l.adj)); l.adj.params = defaultParams(l.adj.kind); doc.commitAdj(l, b, 'Reset ' + kindName(l.adj.kind)); }, { size: 'sm' })] });
    adjEd = { layerId: l.id, json, el };
    return el;
  }
  /** Keep a filter as a layer above the active layer (with a selection, a mask limits it to the selected area). */
  function addFilterLayer(f = filterSel, params = filterParams) {
    if (!doc || !f) return null;
    const adj = filterLayerAdj(f.id, params || undefined, { box: params && f.more ? filterExtras()._box : null, w: doc.w, h: doc.h, fg: T.fg, bg: T.bg });
    if (f === filterSel) filterSel = null;
    dropPreview();
    const l = newAdjLayer('filter', adj.params, f.name);
    if (l) toast(`Added a ${f.name} layer. Change it any time in Layers, paint black on its mask to filter only parts, or hide it to compare.`, { kind: 'ok', ms: 5000 });
    return l;
  }
  /** Settings of the active filter layer: the filter's controls, changed live; dragging a slider is one undo step. */
  function filterLayerProps(l) {
    const json = JSON.stringify(l.adj);
    if (adjEd && adjEd.layerId === l.id && adjEd.json === json) return adjEd.el;
    const f = filterById(l.adj.params?.id); let before = JSON.parse(json);
    if (!f) return section(h('span.props-title', icon('droplet', 14), 'Filter'), h('div.pad.small.muted', 'This filter is not available in this version of Enterprise Photo.'), { cls: 'photo-props' });
    const live = rafThrottle(liveRender); const sliders = {};
    const P = () => l.adj.params.params || {};
    const set = (vals, commit) => {
      l.adj.params = { ...l.adj.params, params: { ...P(), ...vals } }; adjEd.json = JSON.stringify(l.adj);
      if (commit) { doc.commitAdj(l, before, 'Edit ' + f.name); before = JSON.parse(adjEd.json); } else live();
    };
    const ctl = (q) => {
      const v = P()[q.id] ?? q.value;
      if (q.type === 'bool') return toggle({ label: q.label, value: !!v, onChange: (x) => set({ [q.id]: x }, true) });
      if (q.type === 'select') return field(q.label, select({ options: q.options.map(([value, label]) => ({ value, label })), value: v, onChange: (x) => set({ [q.id]: x }, true) }));
      if (q.type === 'text') return field(q.label, textInput({ value: v ?? '', onChange: (x) => set({ [q.id]: x }, true) }));
      const sl = slider({ label: q.label, min: q.min, max: q.max, step: q.step || 1, value: v, onInput: (x) => set({ [q.id]: x }, false), onChange: (x) => set({ [q.id]: x }, true) });
      sliders[q.id] = sl; return sl.el;
    };
    const hasCenter = f.params.some((q) => q.id === 'cx');
    const el = section(h('span.props-title', icon(groupOf(f)?.icon || 'droplet', 14), f.name), h('div.pad.stack',
      f.desc ? h('div.small.muted', f.desc.replace(/ ?Click the picture to place the center\.?/, '')) : null,
      ...f.params.map(ctl),
      hasCenter ? button({ label: 'Place the center on the picture', icon: 'crosshair', size: 'sm', onClick: () => { centerArm = l.id; view.drawOverlay(); toast('Click or drag on the picture to place the center.', { ms: 3000 }); } }) : null,
      h('div.small.muted', 'A filter layer filters everything below it. Paint black on its mask to keep parts unfiltered, clip it (Alt+click between layers) to filter one layer, or merge it down to make it permanent.')), {
      cls: 'photo-props', actions: [iconBtn('rotate-ccw', 'Back to the usual settings', () => { const b = JSON.parse(JSON.stringify(l.adj)); l.adj.params = { ...l.adj.params, params: { ...P(), ...Object.fromEntries(f.params.map((q) => [q.id, q.value])) } }; doc.commitAdj(l, b, 'Reset ' + f.name); }, { size: 'sm' })] });
    adjEd = { layerId: l.id, json, el, setCenter: (cx, cy, done) => { sliders.cx?.set(cx); sliders.cy?.set(cy); set({ cx, cy }, !!done); } };
    return el;
  }
  function maskProps(l) {
    const isAdj = l.type === 'adjust';
    return section('Layer mask', h('div.pad.stack',
      h('div.small.muted', 'White shows this layer, black hides it, gray shows it partly. Paint on the mask with the Brush (white or black), Eraser, Fill or Gradient.'),
      isAdj || isGroup(l) ? null : segmented({ options: [{ value: 'pixels', label: 'Edit picture', icon: 'image' }, { value: 'mask', label: 'Edit mask', icon: 'square-dashed' }], value: doc.maskEdit && doc.active === l ? 'mask' : 'pixels', onChange: (v) => selectLayer(l, v === 'mask') }),
      h('div.row.wrap',
        button({ label: doc.viewMask ? 'Back to picture' : 'View mask', icon: doc.viewMask ? 'image' : 'eye', size: 'sm', onClick: () => { doc.viewMask = !doc.viewMask; doc.render(); view.draw(); renderPanel(false); } }),
        button({ label: l.maskOn === false ? 'Turn on' : 'Turn off', icon: l.maskOn === false ? 'toggle-left' : 'power', size: 'sm', onClick: () => doc.setProp(l, 'maskOn', l.maskOn === false, l.maskOn === false ? 'Turn mask on' : 'Turn mask off') }),
        button({ label: 'Invert', icon: 'repeat', size: 'sm', onClick: () => doc.invertMask(l) }),
        button({ label: 'Soften edges…', icon: 'circle-dashed', size: 'sm', onClick: () => softenMask(l) }),
        button({ label: 'Select', icon: 'square-dashed', size: 'sm', title: 'Make a selection from the mask', onClick: () => { doc.setSelection(doc.maskToSelection(l), 'Selection from mask'); renderOptions(); view.draw(); } }),
        isAdj || isGroup(l) ? null : button({ label: 'Apply', icon: 'check', size: 'sm', title: 'Make the hidden parts transparent and remove the mask', onClick: () => doc.applyMask(l) }),
        button({ label: 'Delete', icon: 'trash-2', size: 'sm', variant: 'ghost', onClick: () => doc.deleteMask(l) }))), { cls: 'photo-props' });
  }
  async function softenMask(l) {
    const v = await ask({ title: 'Soften mask edges', label: 'How many pixels of softness? (feather)', value: String(Math.max(2, Math.round(Math.max(doc.w, doc.h) / 300))), okLabel: 'Soften' });
    const r = parseFloat(v); if (!(r > 0) || !l.mask) return;
    const commit = doc.beginEdit(l, 'Soften mask edges', { mask: true }); const src = cloneCanvas(l.mask); const m = Math.ceil(r * 3);
    // Blur with the edges repeated outward, so the borders of the picture do not fade.
    const pad = makeCanvas(doc.w + m * 2, doc.h + m * 2); const px = pad.getContext('2d'); px.drawImage(src, m, m);
    px.drawImage(src, 0, 0, doc.w, 1, m, 0, doc.w, m); px.drawImage(src, 0, doc.h - 1, doc.w, 1, m, doc.h + m, doc.w, m);
    px.drawImage(pad, m, 0, 1, pad.height, 0, 0, m, pad.height); px.drawImage(pad, m + doc.w - 1, 0, 1, pad.height, m + doc.w, 0, m, pad.height);
    const x = l.mask.getContext('2d'); x.globalCompositeOperation = 'copy'; x.filter = `blur(${r}px)`; x.drawImage(pad, -m, -m); x.filter = 'none'; x.globalCompositeOperation = 'source-over';
    commit();
  }
  function layerMenu(L) {
    const isAdj = L.type === 'adjust', grp = isGroup(L); const many = doc.pickedLayers().length > 1;
    return [{ label: grp ? 'Rename folder…' : 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: grp ? 'Rename folder' : 'Rename layer', value: L.name }); if (n?.trim()) doc.setProp(L, 'name', n.trim(), grp ? 'Rename folder' : 'Rename layer'); } },
      { label: grp ? 'Duplicate folder' : 'Duplicate', icon: 'copy', onClick: () => doc.duplicateLayer(L.id) },
      many ? { label: 'Merge chosen layers', icon: 'merge', shortcut: 'Ctrl+E', onClick: () => doc.mergeLayers(chosenIds()) } : grp ? { label: 'Merge folder', icon: 'merge', shortcut: 'Ctrl+E', onClick: () => doc.mergeGroup(L.id) } : { label: 'Merge down', icon: 'merge', shortcut: 'Ctrl+E', onClick: () => mergeDown(L) },
      L.type === 'text' ? { label: 'Edit text', icon: 'type', onClick: () => editText(L) } : null,
      L.type === 'text' || L.type === 'fill' ? { label: 'Rasterize (turn into pixels)', icon: 'image', onClick: () => doc.rasterize(L) } : null,
      '-',
      { label: many ? 'Group chosen layers' : 'Put in a new folder', icon: 'folder-plus', shortcut: 'Ctrl+G', onClick: groupChosen },
      grp || L.parent ? { label: grp ? 'Ungroup' : 'Ungroup its folder', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', onClick: ungroupActive } : null,
      { label: L.clip ? 'Release clipping mask' : 'Create clipping mask', icon: 'corner-down-right', shortcut: 'Ctrl+Alt+G', hint: L.clip ? '' : 'Show this layer only where the layer below it has pixels', onClick: () => toggleClip(L) },
      '-',
      !isAdj ? { label: 'Layer style…', icon: 'sparkles', onClick: () => openLayerStyle(L) } : null,
      !isAdj && hasFx(L.fx) ? { label: 'Copy layer style', icon: 'copy', onClick: () => { styleClip = JSON.parse(JSON.stringify(L.fx)); toast('Layer style copied. Right-click another layer to paste it.'); } } : null,
      !isAdj && styleClip ? { label: many ? 'Paste layer style on the chosen layers' : 'Paste layer style', icon: 'clipboard-paste', onClick: () => doc.setStyles(doc.pickedLayers(), styleClip, 'Paste layer style') } : null,
      !isAdj && hasFx(L.fx) ? { label: 'Clear layer style', icon: 'eraser', onClick: () => doc.setStyles(doc.pickedLayers(), undefined, 'Clear layer style') } : null,
      !isAdj ? { label: 'Select layer pixels', icon: 'square-dashed', hint: 'Ctrl+click the thumbnail', onClick: () => { doc.setSelection(doc.layerToSelection(L), 'Select layer pixels'); renderOptions(); view.draw(); } } : null,
      '-',
      L.mask ? { label: L.maskOn === false ? 'Turn mask on' : 'Turn mask off', onClick: () => doc.setProp(L, 'maskOn', L.maskOn === false, L.maskOn === false ? 'Turn mask on' : 'Turn mask off') } : { label: 'Add layer mask', icon: 'square-dashed', onClick: () => doc.addMask(L, 'reveal') },
      !L.mask && doc.selection ? { label: 'Add mask from selection', icon: 'square-dashed', onClick: () => doc.addMask(L, 'selection') } : null,
      !L.mask ? { label: 'Add mask that hides everything', onClick: () => doc.addMask(L, 'hide') } : null,
      L.mask ? { label: 'Invert mask', icon: 'repeat', onClick: () => doc.invertMask(L) } : null,
      L.mask ? { label: 'Selection from mask', icon: 'square-dashed', onClick: () => { doc.setSelection(doc.maskToSelection(L), 'Selection from mask'); renderOptions(); view.draw(); } } : null,
      L.mask && hasPixels(L) ? { label: 'Apply mask', icon: 'check', onClick: () => doc.applyMask(L) } : null,
      L.mask ? { label: 'Delete mask', icon: 'trash-2', onClick: () => doc.deleteMask(L) } : null,
      '-', { label: many ? 'Delete chosen layers' : grp ? 'Delete folder and its layers' : 'Delete layer', icon: 'trash-2', danger: true, onClick: deleteChosen }].filter(Boolean);
  }

  // Live preview: adjustments/filters render on a downscaled copy, then apply at full resolution.
  function getPreviewSrc() {
    const l = doc.active; if (previewSrc && previewSrc.layerId === l.id && previewSrc.version === doc.version) return previewSrc;
    const s = Math.min(1, 1400 / Math.max(doc.w, doc.h)); const c = makeCanvas(doc.w * s, doc.h * s); c.getContext('2d').drawImage(l.canvas, 0, 0, c.width, c.height);
    previewSrc = { layerId: l.id, version: doc.version, canvas: c, scale: s, data: c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height) };
    return previewSrc;
  }
  const updatePreview = rafThrottle(() => {
    if (!doc) return;
    if (panel === 'filters' && filterSel) { showFilterPreview(); return; }
    const src = getPreviewSrc(); let out;
    const mask = doc.selection ? resizeMask(doc.selection, doc.w, doc.h, src.canvas.width, src.canvas.height) : null;
    if (panel === 'adjust' && adjKind !== 'adjust') { out = adjustOn(src.canvas, { kind: adjKind, params: opParams[adjKind] || defaultParams(adjKind) }); if (mask) out = maskBlend(src.canvas, out, mask); }
    else { const img = applyAdjust(src.data, adjust, { mask }); out = makeCanvas(img.width, img.height); out.getContext('2d').putImageData(img, 0, 0); }
    doc.preview = { layerId: src.layerId, canvas: out }; liveRender();
    if (histView && panel === 'adjust') histView.update(histogram(out));
  });
  /** `src` changed by an adjustment (Curves, Levels…), keeping its transparency. */
  function adjustOn(src, adj) {
    const out = makeCanvas(src.width, src.height); const x = out.getContext('2d'); x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'source-atop'; x.drawImage(renderAdjustment(src, adj, 'source-over'), 0, 0); x.globalCompositeOperation = 'source-over'; return out;
  }
  /** Forget any live preview (layer pixels, a layer mask or Quick mask) without redrawing. Returns whether the picture needs a redraw. */
  function dropPreview() {
    if (!doc) return false; let redraw = false;
    if (doc.preview) { doc.preview = null; redraw = true; }
    if (doc.previewMask) { const l = doc.layerById(doc.previewMask.layerId); doc.previewMask = null; if (l) touch(l); redraw = true; }
    if (doc.quickMask?.preview) { doc.quickMask.preview = null; view.drawOverlay(); }
    return redraw;
  }
  function clearPreview() { if (dropPreview()) { doc.render(); view.draw(); } }
  /** Filter settings for the small live preview: sizes in pixels shrink with it. */
  function scaleParams(p, s, f = filterSel) { return scaleFilterParams(p, s, f); }
  function maskBlend(orig, filtered, mask) { const c = makeCanvas(orig.width, orig.height); const x = c.getContext('2d'); x.drawImage(orig, 0, 0); const f = makeCanvas(orig.width, orig.height); const fx = f.getContext('2d'); fx.drawImage(filtered, 0, 0); const m = fx.createImageData(orig.width, orig.height); for (let i = 0; i < mask.length; i++) m.data[i * 4 + 3] = mask[i] * 255; const mc = makeCanvas(orig.width, orig.height); mc.getContext('2d').putImageData(m, 0, 0); fx.globalCompositeOperation = 'destination-in'; fx.drawImage(mc, 0, 0); x.drawImage(f, 0, 0); return c; }

  async function applyAdjustFull(p = adjust, label = 'Adjustments') {
    const l = doc.active; if (!T.canPaint()) return; const x = l.canvas.getContext('2d', { willReadFrequently: true });
    const img = x.getImageData(0, 0, doc.w, doc.h); const before = cloneCanvas(l.canvas); const commit = doc.beginEdit(l, label);
    x.putImageData(applyAdjust(img, p, { mask: doc.selection }), 0, 0); if (l.type === 'text') l.type = 'raster';
    doc.preview = null; commit(); rememberFade({ layer: l, canvas: l.canvas }, before, label); adjust = defaultAdjust(); renderPanel();
  }
  function applyOpFull(adj, label) {
    const l = doc.active; if (!T.canPaint()) return;
    const before = cloneCanvas(l.canvas); const commit = doc.beginEdit(l, label); let out = adjustOn(l.canvas, adj); if (doc.selection) out = maskBlend(l.canvas, out, doc.selection);
    const x = l.canvas.getContext('2d'); x.globalCompositeOperation = 'copy'; x.drawImage(out, 0, 0); x.globalCompositeOperation = 'source-over'; if (l.type === 'text') l.type = 'raster';
    doc.preview = null; commit(); rememberFade({ layer: l, canvas: l.canvas }, before, label); delete opParams[adj.kind]; renderPanel();
  }
  function adjustPanel() {
    const l = doc.active;
    if (l.type === 'adjust') {
      panelBody.append(h('div.pad.stack', h('div.small.muted', `“${l.name}” is an adjustment layer. Change its settings in Layers, or choose a picture layer to adjust it here.`),
        h('div.row', button({ label: 'Edit in Layers', icon: 'layers', size: 'sm', onClick: () => { panel = 'layers'; renderPanel(); } }))));
      return;
    }
    const src = getPreviewSrc(); const hist = histogram(src.canvas);
    histView = histogramView(hist);
    const kinds = h('div.adj-kinds', ADJ_KINDS.map((k) => h('button', { type: 'button', class: 'chip' + (k.id === adjKind ? ' on' : ''), dataset: { tip: k.desc }, onclick: () => { if (adjKind === k.id) return; adjKind = k.id; renderPanel(); updatePreview(); } }, icon(k.icon, 13), k.name)));
    const params = adjKind === 'adjust' ? adjust : (opParams[adjKind] ||= defaultParams(adjKind));
    const set = (p) => { if (adjKind === 'adjust') adjust = { ...p }; else opParams[adjKind] = p; updatePreview(); };
    const ed = adjEditor(adjKind, params, {
      hist, src: src.canvas,
      auto: adjKind === 'adjust' ? () => autoEnhance(l.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h)) : null,
      onInput: set, onCommit: set,
    });
    const reset = () => { if (adjKind === 'adjust') adjust = defaultAdjust(); else delete opParams[adjKind]; clearPreview(); renderPanel(); };
    panelBody.append(h('div.pad.stack', histView, kinds,
      h('div.row.wrap', h('div.spacer'),
        button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: reset }),
        button({ label: 'Add as layer', icon: 'layers-plus', size: 'sm', title: 'Keep it as an adjustment layer you can change, mask or delete any time (the picture itself is not changed)', onClick: addAdjAsLayer }),
        button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', title: 'Change the pixels of this layer', onClick: () => (adjKind === 'adjust' ? applyAdjustFull() : applyOpFull({ kind: adjKind, params: opParams[adjKind] || defaultParams(adjKind) }, kindName(adjKind))) })),
      doc.selection ? h('div.small.muted', 'Changes apply only inside the selection.') : null, ed));
    updatePreview();
  }
  function addAdjAsLayer() {
    const kind = adjKind; const params = kind === 'adjust' ? { ...adjust } : opParams[kind] || defaultParams(kind);
    clearPreview(); if (kind === 'adjust') adjust = defaultAdjust(); else delete opParams[kind];
    newAdjLayer(kind, params); toast(`Added a ${kindName(kind)} layer. Change it any time in Layers, or paint black on its mask to hide it in places.`, { kind: 'ok', ms: 5000 });
  }
  function looksPanel() {
    const grid = h('div.preset-grid');
    const src = getPreviewSrc(); const ts = Math.min(1, 160 / Math.max(src.canvas.width, src.canvas.height));
    const tc = makeCanvas(src.canvas.width * ts, src.canvas.height * ts); tc.getContext('2d').drawImage(src.canvas, 0, 0, tc.width, tc.height); const tdata = tc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, tc.width, tc.height);
    for (const p of PRESETS) {
      const thumb = h('div.preset-thumb'); const b = h('button.preset', { type: 'button', onclick: () => { adjust = p.auto ? autoEnhance(src.data) : presetParams(p); lookName = p.name; updatePreview(); for (const x of grid.children) x.classList.remove('on'); b.classList.add('on'); } }, thumb, h('span', p.name));
      grid.append(b);
      setTimeout(() => { const params = p.auto ? autoEnhance(tdata) : presetParams(p); const img = applyAdjust(tdata, params); const c = makeCanvas(img.width, img.height); c.getContext('2d').putImageData(img, 0, 0); thumb.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.8)})`; }, 0);
    }
    panelBody.append(h('div.pad.stack', h('div.muted.small', 'Click a look to preview it. Fine-tune it in Adjust, then Apply.'), grid,
      h('div.row.wrap', h('div.spacer'), button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => { adjust = defaultAdjust(); clearPreview(); } }), button({ label: 'Tweak in Adjust', size: 'sm', onClick: () => { panel = 'adjust'; adjKind = 'adjust'; renderPanel(); } }),
        button({ label: 'Add as layer', icon: 'layers-plus', size: 'sm', title: 'Add the look as an adjustment layer you can change or remove later', onClick: () => { if (isNeutral(adjust)) { toast('Pick a look first.', { kind: 'warn' }); return; } const p = { ...adjust }; clearPreview(); adjust = defaultAdjust(); newAdjLayer('adjust', p, lookName || 'Look'); } }),
        button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', onClick: () => applyAdjustFull(adjust, 'Look') }))));
  }
  /* ---------- Filters ---------- */
  function filtersPanel() {
    const where = doc.quickMask ? 'Quick mask' : doc.active?.mask && (doc.maskEdit || settingsLayer(doc.active)) ? 'the layer mask' : '';
    const list = h('div.filter-list.photo-flist'); const params = h('div.stack');
    const pick = (f, preset) => {
      filterSel = f; filterParams = preset ? { ...preset } : Object.fromEntries(f.params.map((p) => [p.id, p.value]));
      for (const x of list.querySelectorAll('.list-row')) x.classList.toggle('sel', x.dataset.id === f.id);
      filterSliders = {};
      const ctl = (p) => {
        const set = (v) => { filterParams[p.id] = v; updatePreview(); };
        if (p.type === 'bool') return toggle({ label: p.label, value: !!filterParams[p.id], onChange: set });
        if (p.type === 'select') return field(p.label, select({ options: p.options.map(([value, label]) => ({ value, label })), value: filterParams[p.id], onChange: set }));
        if (p.type === 'text') return field(p.label, textInput({ value: filterParams[p.id] ?? '', onInput: debounce(set, 250) }));
        const sl = slider({ label: p.label, min: p.min, max: p.max, step: p.step || 1, value: filterParams[p.id], onInput: set }); filterSliders[p.id] = sl; return sl.el;
      };
      clear(params).append(h('div.photo-fcard.stack',
        h('div.photo-fcard-title', f.name), f.desc ? h('div.small.muted', f.desc) : null,
        ...f.params.map(ctl),
        doc.selection && !doc.quickMask ? h('div.small.muted', 'It changes only the selected area.') : null,
        h('div.row.wrap',
          where ? null : button({ label: 'Add as layer', icon: 'layers-plus', size: 'sm', title: 'Keep the filter as a layer: change its settings, paint its mask, hide or remove it any time', onClick: () => addFilterLayer() }),
          h('div.spacer'),
          button({ label: 'Cancel', size: 'sm', variant: 'ghost', onClick: () => { filterSel = null; clearPreview(); renderPanel(); } }),
          button({ label: 'Apply', icon: 'check', size: 'sm', variant: 'primary', onClick: () => applyFilterFull() }))));
      updatePreview(); view.drawOverlay();
    };
    const fill = () => {
      clear(list); const q = filterQuery.trim().toLowerCase();
      for (const g of FILTER_GROUPS) {
        const fs = ALL_FILTERS.filter((f) => f.group === g.id && (!q || `${f.name} ${f.desc} ${g.name}`.toLowerCase().includes(q)));
        if (!fs.length) continue;
        list.append(h('div.photo-fgroup', icon(g.icon, 12), g.name));
        for (const f of fs) list.append(h('div', { class: 'list-row' + (filterSel?.id === f.id ? ' sel' : ''), dataset: { id: f.id }, onclick: () => pick(f) }, h('span', f.name)));
      }
      if (!list.children.length) list.append(h('div.small.muted.pad', 'No filter matches that.'));
    };
    fill();
    panelBody.append(h('div.pad.stack',
      textInput({ placeholder: 'Search filters', value: filterQuery, onInput: (v) => { filterQuery = v; fill(); } }),
      where ? h('div.small.photo-fwhere', icon('square-dashed', 12), `Filters change ${where}.`) : null,
      list, params));
    const want = pendingFilter || (filterSel && { id: filterSel.id, preset: filterParams }); pendingFilter = null;
    const f = want && filterById(want.id);
    if (f) { pick(f, want.preset); list.querySelector(`[data-id="${f.id}"]`)?.scrollIntoView({ block: 'nearest' }); }
  }
  /** Extra inputs for filters: the colors, and the area a filter centers on (the selection's bounds, else the picture). */
  function filterExtras() {
    if (boxCache?.sel !== doc.selection || boxCache.w !== doc.w || boxCache.h !== doc.h) boxCache = { sel: doc.selection, w: doc.w, h: doc.h, box: (doc.selection && maskBox(doc.selection, doc.w, doc.h)) || { x: 0, y: 0, w: doc.w, h: doc.h } };
    return { _fg: T.fg, _bg: T.bg, _box: boxCache.box };
  }
  /** Filters change the layer, its mask while that is being edited, or Quick mask. */
  function canFilter() {
    if (!doc) return false; if (doc.quickMask) return true;
    const l = doc.active; return l && l.mask && (doc.maskEdit || settingsLayer(l)) ? T.canPaint({ maskOk: true }) : T.canPaint();
  }
  /** The pixels a filter reads. Masks and Quick mask keep their shape in transparency; they turn into gray
   * (white = shows / selected) so every filter works on them. */
  function filterSource(tg) {
    if (!tg.mask) return tg.canvas;
    const g = makeCanvas(doc.w, doc.h); const x = g.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, doc.w, doc.h); x.drawImage(tg.canvas, 0, 0); return g;
  }
  /** Gray (white = shows / selected) back to a mask: white, with the shape in the transparency. */
  function grayToMask(g) {
    const img = g.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, g.width, g.height); const d = img.data;
    for (let i = 0; i < d.length; i += 4) { d[i + 3] = (d[i] * d[i + 3]) / 255; d[i] = d[i + 1] = d[i + 2] = 255; }
    const c = makeCanvas(g.width, g.height); c.getContext('2d').putImageData(img, 0, 0); return c;
  }
  /** A small copy of what the filter reads, for the live preview. */
  function filterPreviewSrc(tg) {
    const key = `${doc.id}:${doc.version}:${doc.w}x${doc.h}:` + (tg.qm ? 'qm' + doc.quickMask.rev : tg.layer.id + (tg.mask ? ':mask' : ''));
    if (fpSrc?.key === key) return fpSrc;
    const k = Math.min(1, 1400 / Math.max(doc.w, doc.h)); const c = makeCanvas(Math.max(1, Math.round(doc.w * k)), Math.max(1, Math.round(doc.h * k)));
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(filterSource(tg), 0, 0, c.width, c.height);
    return (fpSrc = { key, canvas: c, scale: c.width / doc.w });
  }
  function showFilterPreview() {
    const tg = T.paintTarget(); const src = filterPreviewSrc(tg);
    let out = runFilter(src.canvas, filterSel.id, scaleParams({ ...filterParams, ...filterExtras() }, src.scale));
    if (doc.selection && !tg.qm) {
      if (src.selFor !== doc.selection) { src.selFor = doc.selection; src.sel = resizeMask(doc.selection, doc.w, doc.h, src.canvas.width, src.canvas.height); }
      out = maskBlend(src.canvas, out, src.sel);
    }
    showTargetPreview(tg, out);
  }
  /** Show `out` (any size) in place of the target's pixels until the change is applied or cancelled. */
  function showTargetPreview(tg, out) {
    if (tg.qm) { const q = doc.quickMask; q.preview = grayToMask(out); q.previewRev = (q.previewRev || 0) + 1; view.drawOverlay(); return; }
    if (tg.mask) {
      const c = doc.previewMask?.layerId === tg.layer.id ? doc.previewMask.canvas : makeCanvas(doc.w, doc.h);
      const x = c.getContext('2d'); x.globalCompositeOperation = 'copy'; x.imageSmoothingQuality = 'high'; x.drawImage(grayToMask(out), 0, 0, doc.w, doc.h); x.globalCompositeOperation = 'source-over';
      doc.previewMask = { layerId: tg.layer.id, canvas: c }; touch(tg.layer); liveRender(); return;
    }
    doc.preview = { layerId: tg.layer.id, canvas: out }; liveRender();
  }
  /** Put a finished result into the target as one undo step. */
  function writeTarget(tg, out, label) {
    if (tg.qm) { const x = tg.canvas.getContext('2d'); x.globalCompositeOperation = 'copy'; x.drawImage(grayToMask(out), 0, 0); x.globalCompositeOperation = 'source-over'; quickMaskTouched(doc); T.commitQuickMask(label); return; }
    const commit = doc.beginEdit(tg.layer, label, { mask: !!tg.mask });
    const x = tg.canvas.getContext('2d'); x.globalCompositeOperation = 'copy'; x.drawImage(tg.mask ? grayToMask(out) : out, 0, 0); x.globalCompositeOperation = 'source-over';
    if (!tg.mask && tg.layer.type === 'text') tg.layer.type = 'raster';
    commit();
  }
  async function applyFilterFull(f = filterSel, params = filterParams, { keepOpen = false } = {}) {
    if (!f || !canFilter()) return;
    const tg = T.paintTarget(); const busy = toast(`Applying ${f.name}…`, { ms: 0 });
    await new Promise((r) => setTimeout(r, 20));
    try {
      const src = filterSource(tg); let out = runFilter(src, f.id, { ...params, ...filterExtras() });
      if (doc.selection && !tg.qm) out = maskBlend(src, out, doc.selection);
      const before = tg.mask ? src : cloneCanvas(src);
      dropPreview(); writeTarget(tg, out, f.name);
      lastFilter = { id: f.id, params: { ...params } }; rememberFade(tg, before, f.name);
    } catch (err) { console.error(err); toast(`${f.name} didn't work: ${err?.message || err}`, { kind: 'error' }); }
    finally { busy(); }
    if (!keepOpen) { filterSel = null; renderPanel(); } else if (panel === 'filters' && filterSel) updatePreview();
  }
  /** Run the last filter again with the same settings (Ctrl+Alt+F). */
  function repeatFilter() {
    const f = lastFilter && filterById(lastFilter.id);
    if (!f) { toast('Use a filter first, then this repeats it.', { kind: 'warn' }); return; }
    applyFilterFull(f, lastFilter.params, { keepOpen: true });
  }
  /** Open a filter in the Filters panel (filters with nothing to set are applied right away; Fade can soften them). */
  function openFilter(id, preset) {
    withDoc(() => {
      const f = filterById(id); if (!f) return;
      if (!f.params.length) { applyFilterFull(f, {}, { keepOpen: true }); return; }
      clearPreview(); panel = 'filters'; filterQuery = ''; pendingFilter = { id, preset }; renderPanel();
    });
  }
  function filterMenu() {
    const lf = lastFilter && filterById(lastFilter.id);
    return [
      { label: lf ? `Repeat ${lf.name}` : 'Repeat last filter', icon: 'repeat', shortcut: 'Ctrl+Alt+F', disabled: !doc || !lf, onClick: repeatFilter },
      lf && lf.params.length ? { label: `${lf.name} with new settings…`, disabled: !doc, onClick: () => openFilter(lf.id, lastFilter.params) } : null,
      { label: canFade() ? `Fade ${lastFade.label}…` : 'Fade…', icon: 'blend', shortcut: 'Ctrl+Shift+F', disabled: !canFade(), onClick: fadeDialog },
      '-',
      ...FILTER_GROUPS.map((g) => ({ label: g.name, icon: g.icon, disabled: !doc, submenu: () => ALL_FILTERS.filter((f) => f.group === g.id).map((f) => ({ label: f.name + (f.params.length ? '…' : ''), onClick: () => openFilter(f.id) })) })),
      '-',
      { label: 'Filters panel', icon: 'sliders-horizontal', hint: 'Search every filter and see it live', disabled: !doc, onClick: () => withDoc(() => { clearPreview(); panel = 'filters'; renderPanel(); }) },
    ].filter(Boolean);
  }
  /* Fade: mix the last filter or adjustment with how the pixels looked before it (any blend mode). */
  function rememberFade(tg, before, label) { lastFade = { doc, qm: !!tg.qm, mask: !!tg.mask && !tg.qm, layerId: tg.layer?.id, before, label, cmd: doc.history.undoStack.at(-1) }; }
  function canFade() { return !!(doc && lastFade && lastFade.doc === doc && lastFade.cmd && doc.history.undoStack.at(-1) === lastFade.cmd); }
  function fadeDialog() {
    if (!canFade()) { toast('Fade works right after a filter or adjustment.', { kind: 'warn' }); return; }
    const F = lastFade; const l = F.qm ? null : doc.layerById(F.layerId);
    const tg = F.qm ? T.paintTarget() : l && { layer: l, canvas: F.mask ? l.mask : l.canvas, mask: F.mask };
    if (!tg?.canvas) return;
    const after = F.qm || F.mask ? filterSource(tg) : cloneCanvas(tg.canvas);
    const k = Math.min(1, 1400 / Math.max(doc.w, doc.h)); const sw = Math.max(1, Math.round(doc.w * k)), sh = Math.max(1, Math.round(doc.h * k));
    const small = (c) => { const o = makeCanvas(sw, sh); const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, sw, sh); return o; };
    const bS = small(F.before), aS = small(after); let amount = 100, mode = 'source-over', done = false;
    const mix = (b, a) => { const o = makeCanvas(b.width, b.height); const x = o.getContext('2d'); x.drawImage(b, 0, 0); blendDraw(x, a, mode, amount / 100); return o; };
    const preview = rafThrottle(() => { if (!done) showTargetPreview(tg, mix(bS, aS)); });
    modal({
      title: `Fade ${F.label}`, icon: 'blend', width: 400,
      body: h('div.stack', h('div.small.muted', 'Mix the change with how it looked before. 100% keeps all of it.'),
        slider({ label: 'Amount', min: 0, max: 100, value: 100, unit: '%', onInput: (v) => { amount = v; preview(); } }).el,
        field('Mode', select({ options: blendOptions(), value: mode, onChange: (v) => { mode = v; preview(); } }))),
      onClose: () => { if (!done) clearPreview(); },
      actions: [{ label: 'Cancel' }, { label: 'Fade', primary: true, onClick: () => { done = true; dropPreview(); writeTarget(tg, mix(F.before, after), `Fade ${F.label}`); lastFade = null; } }],
    });
  }
  /* A filter's center (spin blur, iris blur, lens flare, zoom blur): click or drag on the picture to place it. */
  /** The filter layer whose center is being placed (Place center in its settings), if it is still the active layer. */
  function centerLayer() { const l = doc?.active; return centerArm && l && l.id === centerArm && l.type === 'adjust' && l.adj?.kind === 'filter' ? l : null; }
  function filterHasCenter() { return !!(doc && ((panel === 'filters' && filterSel?.params.some((p) => p.id === 'cx')) || centerLayer())); }
  function centerBox() {
    const L = centerLayer(); if (L) return filterById(L.adj.params.id)?.more ? filterLayerBox(L.adj, doc.w, doc.h) : { x: 0, y: 0, w: doc.w, h: doc.h };
    return filterSel.more ? filterExtras()._box : { x: 0, y: 0, w: doc.w, h: doc.h };
  }
  function centerNow() { const L = centerLayer(); return L ? L.adj.params.params : filterParams; }
  function setFilterCenter(p, done) {
    const b = centerBox(); const cx = clamp(Math.round(((p.x - b.x) / b.w) * 100), 0, 100), cy = clamp(Math.round(((p.y - b.y) / b.h) * 100), 0, 100);
    const L = centerLayer();
    if (L) { adjEd?.setCenter?.(cx, cy, done); if (done) { centerArm = null; view.canvas.style.cursor = tools[tool].cursor || 'default'; centerCursor = false; } view.drawOverlay(); return; }
    filterParams.cx = cx; filterParams.cy = cy; filterSliders.cx?.set(cx); filterSliders.cy?.set(cy); updatePreview(); view.drawOverlay();
  }
  function drawFilterCenter(c, v) {
    if (!filterHasCenter()) return;
    const P = centerNow(); const b = centerBox(); const X = v.panX + (b.x + (b.w * (P.cx ?? 50)) / 100) * v.zoom, Y = v.panY + (b.y + (b.h * (P.cy ?? 50)) / 100) * v.zoom;
    c.save(); c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,.55)'; c.beginPath(); c.arc(X, Y, 9, 0, Math.PI * 2); c.moveTo(X - 15, Y); c.lineTo(X + 15, Y); c.moveTo(X, Y - 15); c.lineTo(X, Y + 15); c.stroke();
    c.lineWidth = 1.5; c.strokeStyle = '#fff'; c.stroke(); c.restore();
  }
  // Generate image, Generative fill, Restyle, Edit with words and Generative expand (ai-image.js).
  const aiImg = createAIImageTools({ getDoc: () => doc, withDoc, view, openDoc, newDoc: (blob, name) => PhotoDoc.fromImage(blob, name), cropDocTo, renderPanel: () => renderPanel() });
  // The generate bar: select an area, describe what goes there, Generate. It follows the selection as the view moves.
  genbar = createGenBar({ wrap: stageWrap, stage, view, getDoc: () => doc, getTool: () => tool, aiImg });
  { const prevOver = view.overlay; view.overlay = (c, v) => { prevOver?.(c, v); genbar.drawOverlay(c, v); }; }
  { const prevDraw = view.onDraw; view.onDraw = () => { prevDraw?.(); genbar.update(); }; }
  function aiPanel() {
    const act = (ic, label, desc, fn, local = true) => h('button.ai-action', { type: 'button', onclick: fn }, h('div.ai-action-icon', icon(ic, 18)), h('div', h('div.ai-action-title', label, local ? h('span.badge.ok', { style: 'margin-left:6px' }, 'on device') : null), h('div.small.muted', desc)));
    const hasImg = ai.canMakeImages(), hasVis = ai.hasAny('vision');
    const imgLocal = ai.resolve('image')?.provider === 'localimage';
    const needImg = 'Needs an image AI: Enterprise Image AI comes with the desktop app; otherwise add an OpenAI, Gemini or Stability key.';
    panelBody.append(h('div.pad.stack',
      act('ai-select', 'AI Select', 'Point at any person, animal or object to see it in blue, then click. Right-click the tool to choose the AI.', () => setTool('aiselect')),
      act('eraser', 'Remove background', 'Cut out the main subject.', removeBackground),
      act('focus', 'Blur background', 'Portrait mode: keep the subject sharp.', () => blurBackground()),
      act('droplet', 'Color pop', 'Black & white everywhere except the subject.', colorPop),
      act('cloud-sun', 'Replace sky', 'Swap in a clear, sunset or dusk sky.', (e) => dropdown(e.currentTarget, [['blue', 'Blue sky'], ['sunset', 'Sunset'], ['dusk', 'Dusk'], ['overcast', 'Overcast']].map(([k, n]) => ({ label: n, onClick: () => replaceSky(k) })))),
      act('wand-sparkles', 'Auto enhance', 'Suggests light and color settings you can tweak.', () => { panel = 'adjust'; adjKind = 'adjust'; adjust = autoEnhance(doc.active.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h)); renderPanel(); updatePreview(); }),
      act('bandage', 'Erase selected area', 'Content-aware fill from the surroundings.', contentAwareFill),
      act('maximize', 'Upscale 2×', 'Double the resolution with smart sharpening.', upscaleDoc),
      act('image-plus', 'Generate image', hasImg ? 'Describe a picture; it is added as a new layer (or a new image).' : needImg, aiImg.generateImage, imgLocal),
      act('sparkles', 'Generative fill', hasImg ? 'Select an area, then describe what should appear there (or leave it empty to remove what is there).' : needImg, generativeFill, imgLocal),
      act('expand', 'Generative expand', hasImg ? 'Make the canvas bigger and continue the picture into the new space.' : needImg, aiImg.generativeExpand, imgLocal),
      act('palette', 'Restyle', hasImg ? 'Redraw the picture (or the selection) in a new look: painting, night, winter, film…' : needImg, aiImg.restyle, imgLocal),
      act('message-square-text', 'Edit with words', hasImg ? 'Say what to change: "make the jacket red", "add snow". Needs FLUX.2 klein (free download) or an OpenAI/Gemini key.' : needImg, aiImg.editWithWords, imgLocal && aiImg.engineIsEdit()),
      act('scan-eye', 'Describe & suggest', hasVis ? 'Get alt text and edit ideas.' : 'Needs a vision-capable AI model.', describeImage, false)));
  }
  function historyPanel() {
    const stack = doc.history.undoStack; const src = doc._histSrc && stack.includes(doc._histSrc) ? doc._histSrc : null;
    // The clock on the left: where the History brush paints from.
    const mark = (cmd) => h('button', { class: 'photo-hsrc' + (cmd === src ? ' on' : ''), type: 'button', 'aria-label': 'History brush paints from here', dataset: { tip: 'History brush paints from here' },
      onclick: (ev) => { ev.stopPropagation(); doc._histSrc = cmd; renderPanel(); if (tool === 'historybrush') renderOptions(); } }, icon('history', 12));
    const list = h('div.history-list', h('div.list-row', { onclick: () => { while (doc.history.canUndo) doc.history.undo(); renderPanel(); } }, mark(null), icon('image', 14), 'Opened'));
    stack.forEach((cmd, i) => list.append(h('div', { class: 'list-row' + (i === stack.length - 1 ? ' sel' : ''), onclick: () => { let n = stack.length - 1 - i; while (n-- > 0) doc.history.undo(); renderPanel(); } }, mark(cmd), icon('history', 14), cmd.label)));
    panelBody.append(h('div.pad', list, h('div.row', { style: 'margin-top:8px' }, button({ label: 'Undo', icon: 'undo-2', size: 'sm', onClick: undoAction }), button({ label: 'Redo', icon: 'redo-2', size: 'sm', onClick: redoAction }))),
      h('p.muted.small.pad', 'The clock next to a step is where the History brush (Y) paints from.'));
  }

  function canvasMenu() {
    return [
      { label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: !doc.history.canUndo && !tools[tool]?.pending?.(), onClick: undoAction },
      '-', { label: 'Select subject', icon: 'scan-face', onClick: selectSubject }, { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => doc.setSelection(new Float32Array(doc.w * doc.h).fill(1), 'Select all') },
      doc.selection ? { label: 'Deselect', shortcut: 'Ctrl+D', onClick: () => doc.setSelection(null, 'Deselect') } : null,
      doc.selection ? { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection } : null,
      doc.selection ? { label: 'Erase selected area (content-aware)', icon: 'bandage', onClick: contentAwareFill } : null,
      '-', { label: 'New layer', icon: 'plus', onClick: () => doc.addLayer({}) }, { label: 'Flatten image', onClick: () => doc.flattenAll() },
    ];
  }

  /* ---------- Empty state ---------- */
  empty.append(emptyState({ icon: 'image', title: 'Edit a photo', text: 'Open or drop an image to start. Use AI Select to pick out people and objects, try a Look, or retouch with Heal.', actions: [
    button({ label: 'Open image', icon: 'folder-open', variant: 'primary', onClick: openFile }), button({ label: 'New canvas', icon: 'file-plus', onClick: newDialog }),
    button({ label: 'From media library', icon: 'images', onClick: (e) => dropdown(e.currentTarget, mediaItems()) }),
    button({ label: 'Generate image', icon: 'image-plus', onClick: () => (ai.canMakeImages() ? aiImg.generateImage() : toast('Image AI needs the Enterprise desktop app, or an OpenAI, Gemini or Stability key in Settings → AI models & keys.', { kind: 'warn', ms: 6000 })) })] }));

  renderTools(); renderOptions(); renderPanel();
  await loadState();

  /* ---------- Cross-app hand-off ---------- */
  let banner = null;
  function showReturnBanner(d, src) {
    banner?.remove();
    banner = h('div.handoff-banner', icon('clapperboard', 16), h('span.grow', `Editing a frame from Enterprise ${src.app === 'effects' ? 'Effects' : 'Video'}. When you are done, send it back.`),
      button({ label: 'Apply as freeze frame', icon: 'check', size: 'sm', variant: 'primary', onClick: () => sendBack('freeze') }),
      button({ label: 'Overlay on this frame', size: 'sm', onClick: () => sendBack('overlay') }),
      iconBtn('x', 'Dismiss', () => { banner.remove(); banner = null; }, { size: 'sm' }));
    el.insertBefore(banner, el.children[1]);
    async function sendBack(mode) { const blob = await d.toBlob(); const rec = await project.assets.add(blob, { name: d.name + '.png' }); banner?.remove(); banner = null; shell.send(src.app === 'effects' ? 'effects' : 'video', { kind: 'frame-return', assetId: rec.id, mode, source: src }); }
  }

  // Undo/redo that knows about an unfinished Transform/Warp session: the first undo
  // cancels the session (nothing was committed yet), later ones walk the history.
  /** Undo or redo; when the picture's size changes back (crop, rotate, resize), the view fits it again. */
  const keepFit = (fn) => { const w = doc?.w, hh = doc?.h; fn(); if (doc && (doc.w !== w || doc.h !== hh)) view.fit(); };
  function undoAction() { const t = tools[tool]; if (t?.pending?.()) { t.cancel(); return; } if (!t?.keepOnUndo) t?.cancel?.(); keepFit(() => doc?.history.undo()); renderPanel(); t?.enter?.(); }
  /** AI edits change pixels: make sure a picture layer (not an adjustment or fill layer, a folder or a mask) is active. */
  function pixelLayerForAI() {
    doc.maskEdit = false; doc.viewMask = false; const l = doc.active; if (hasPixels(l) && l.type !== 'fill') return null;
    const below = doc.layers.slice(0, doc.layers.indexOf(l)).reverse().find((x) => hasPixels(x) && x.type !== 'fill' && doc.shownDeep(x) && !x.locked);
    const what = isGroup(l) ? 'a folder' : l.type === 'fill' ? 'a fill layer' : 'an adjustment layer';
    if (!below) return { error: `The active layer is ${what} and there is no picture layer below it to edit.`, fix: 'Use add_adjustment_layer instead, or ask the user to select a picture layer.' };
    doc.activeId = below.id; renderPanel(false); return null;
  }
  function redoAction() { const t = tools[tool]; if (!t?.keepOnUndo) t?.cancel?.(); keepFit(() => doc?.history.redo()); renderPanel(); t?.enter?.(); }
  // Settings left at 0 change nothing (a tint hue matters only with its amount): keep what really changes.
  const realChanges = (a) => Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== 0 && (k !== 'shadowTint' || a.shadowAmt) && (k !== 'highlightTint' || a.highlightAmt)));
  /** Check filter settings from the AI against the filter's controls: numbers are kept in range and choices must be
   * ones the filter offers. { params } or { error, fix } naming the settings it has. */
  function filterSettingsFor(f, settings) {
    const out = Object.fromEntries(f.params.map((q) => [q.id, q.value]));
    const list = () => f.params.map((q) => q.type === 'select' ? `${q.id} (${q.options.map((o) => o[0]).join('|')})` : q.type === 'bool' ? `${q.id} (true|false)` : q.type === 'text' ? `${q.id} (text)` : `${q.id} (${q.min} to ${q.max})`).join(', ') || 'none';
    for (const [k, v] of Object.entries(settings && typeof settings === 'object' ? settings : {})) {
      const q = f.params.find((x) => x.id === k || String(x.label || '').toLowerCase() === String(k).toLowerCase());
      if (!q) return { error: `${f.name} has no setting "${k}".`, fix: `Its settings are: ${list()}. Leave settings out for the usual ones.` };
      if (q.type === 'select') { const o = q.options.find((o) => o[0] === v || String(o[1]).toLowerCase() === String(v).toLowerCase()); if (!o) return { error: `"${v}" is not a choice for ${q.id}.`, fix: `Use one of: ${q.options.map((o) => o[0]).join(', ')}.` }; out[q.id] = o[0]; }
      else if (q.type === 'bool') out[q.id] = v === true || v === 'true' || v === 1;
      else if (q.type === 'text') out[q.id] = String(v);
      else { const n = Number(v); if (!isFinite(n)) return { error: `${q.id} must be a number.`, fix: `${q.id}: ${q.min} to ${q.max}.` }; out[q.id] = Math.max(q.min, Math.min(q.max, n)); }
    }
    return { params: out };
  }
  const SEL_AREAS = ['sky', 'all', 'none', 'reselect', 'in_focus', ...COLOR_RANGES.map((r) => r[0]).filter((r) => r !== 'sampled')];
  const tool_ = (name, title, description, parameters, run, extra = {}) => ({ name, title, description, parameters: { type: 'object', properties: parameters, required: extra.required || [] }, run, mutates: extra.mutates ?? true, summarize: extra.summarize });
  return {
    el,
    get doc() { return doc; },
    get view() { return view; },
    onShow: () => { view.resize(); },
    onHide: () => { clearPreview(); saveSoon.flush?.(); },
    onProject: async () => { docs = []; Object.assign(state, project.data('photo', () => ({ docs: [], activeId: null }))); await loadState(); },
    undo: undoAction, invertSelection,
    redo: redoAction,
    acceptFiles: async (files) => {
      const psds = files.filter(isPSD); for (const f of psds) await openPSD(f);
      const imgs = files.filter((f) => f.type.startsWith('image/') && !isPSD(f)); if (imgs.length) await placeImages(imgs);
      return !!(psds.length || imgs.length);
    },
    async receive(p) {
      if (p.kind === 'image' || p.kind === 'video-frame') { const d = openDoc(await PhotoDoc.fromImage(p.blob, p.name || 'Image')); if (p.source) { d.source = p.source; showReturnBanner(d, p.source); } }
      else if (p.kind === 'asset') await openAsset(p.assetId);
      else if (p.kind === 'tool' && p.tool === 'remove-bg') { if (!doc) await openFile(); if (doc) removeBackground(); }
    },
    sendTargets: () => doc ? [
      ...(doc.source?.app === 'video' ? [{ app: 'video', label: 'Send the edited frame back to Video', run: () => showReturnBanner(doc, doc.source) }] : []),
      { app: 'video', label: 'Add this image to the Video timeline', run: async () => { const rec = await project.assets.add(await doc.toBlob(), { name: doc.name + '.png' }); shell.send('video', { kind: 'asset', assetId: rec.id }); } },
      { app: 'presents', label: 'Put this image on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await doc.toBlob(), name: doc.name }) },
      { app: 'writings', label: 'Insert into a document', run: async () => shell.send('writings', { kind: 'image', blob: await doc.toBlob('image/jpeg', 0.9), name: doc.name }) },
      { app: '3d', label: 'Use as a texture in 3D', run: async () => { const rec = await project.assets.add(await doc.toBlob(), { name: doc.name + '.png' }); shell.send('3d', { kind: 'texture', assetId: rec.id }); } },
      { app: 'floorplan', label: 'Trace this picture as a floor plan', run: async () => shell.send('floorplan', { kind: 'image', blob: await doc.toBlob(), name: doc.name }) },
    ] : [],
    menus: () => [
      { label: 'File', items: [{ label: 'New canvas…', icon: 'file-plus', onClick: newDialog }, { label: 'Open image…', icon: 'folder-open', shortcut: 'Ctrl+Shift+O', onClick: openFile }, { label: 'Open from media library', icon: 'images', submenu: () => mediaItems() }, '-', { label: 'Add image as layer…', icon: 'image-plus', onClick: () => withDoc(addImageLayer) }, { label: 'Add image from media library', icon: 'images', disabled: !doc, submenu: () => { const list = project.assets.list('image').slice(-20).reverse(); return list.length ? list.map((a) => ({ label: a.name, icon: 'image', onClick: () => placeAsset(a.id) })) : [{ label: 'No images in the media library yet', disabled: true }]; } }, '-', { label: 'Save to media library', icon: 'save', onClick: saveToLibrary }, { label: 'Export…', icon: 'download', shortcut: 'Ctrl+Shift+E', onClick: exportDialog }, { label: 'Export as PSD (keeps layers)', icon: 'file-output', disabled: !doc, onClick: () => withDoc(() => exportAs('psd')) }, { label: 'Export as TIFF', icon: 'file-output', disabled: !doc, onClick: () => withDoc(() => exportAs('image/tiff')) }, '-', { label: 'Close image', disabled: !doc, onClick: () => doc && closeDoc(doc) }] },
      { label: 'Edit', items: () => [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', onClick: undoAction }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', onClick: redoAction }, '-',
        { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', disabled: !doc, onClick: () => copyPixels({ cut: true }) }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !doc, onClick: () => copyPixels() },
        { label: 'Copy merged', shortcut: 'Ctrl+Shift+C', hint: 'Everything you see, from all layers', disabled: !doc, onClick: () => copyPixels({ merged: true }) },
        { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', onClick: () => pasteCommand('normal') }, { label: 'Paste in place', shortcut: 'Ctrl+Shift+V', hint: 'Exactly where it was copied from', disabled: !doc, onClick: () => pasteCommand('inplace') },
        { label: 'Paste into selection', shortcut: 'Ctrl+Alt+Shift+V', hint: 'The selection becomes a mask for it', disabled: !doc?.selection, onClick: () => pasteCommand('into') }, '-',
        { label: canFade() ? `Fade ${lastFade.label}…` : 'Fade…', icon: 'blend', shortcut: 'Ctrl+Shift+F', hint: 'Soften the last filter or adjustment', disabled: !canFade(), onClick: fadeDialog }, '-', { label: 'Transform (resize, rotate)', icon: 'scaling', shortcut: 'Ctrl+T', onClick: () => withDoc(() => setTool('transform')) }, { label: 'Distort', icon: 'vector-square', onClick: () => withDoc(() => { setTool('transform'); tools.transform.setMode('distort'); }) }, { label: 'Perspective', icon: 'scan', onClick: () => withDoc(() => { setTool('transform'); tools.transform.setMode('perspective'); }) }, { label: 'Warp', icon: 'spline', onClick: () => withDoc(() => setTool('warp')) }, { label: 'Liquify', icon: 'waves', onClick: () => withDoc(() => setTool('liquify')) }, '-', { label: 'Delete selected pixels', shortcut: 'Delete', onClick: () => clearSelectionArea() }, { label: 'Fill selection with color', onClick: () => withDoc(() => { const l = doc.active; const c = doc.beginEdit(l, 'Fill'); const x = l.canvas.getContext('2d'); const t = makeCanvas(doc.w, doc.h); const tx = t.getContext('2d'); tx.fillStyle = T.fg; tx.fillRect(0, 0, doc.w, doc.h); const s = selectionCanvas(doc); if (s) { tx.globalCompositeOperation = 'destination-in'; tx.drawImage(s, 0, 0); } x.drawImage(t, 0, 0); c(); }) },
        { label: 'Stroke…', icon: 'square', hint: 'A line along the edge of the selection', disabled: !doc?.selection, onClick: strokeDialog }] },
      { label: 'Image', items: () => [{ label: 'Auto enhance', icon: 'wand-sparkles', onClick: () => { panel = 'adjust'; adjKind = 'adjust'; adjust = autoEnhance(doc.active.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h)); renderPanel(); updatePreview(); } }, { label: 'Auto tone', shortcut: 'Ctrl+Shift+L', hint: 'Each color stretched to the full range', onClick: () => autoTone('tone') }, { label: 'Auto contrast', shortcut: 'Ctrl+Alt+Shift+L', hint: 'Lights and darks, colors unchanged', onClick: () => autoTone('contrast') }, { label: 'Auto color', shortcut: 'Ctrl+Shift+B', hint: 'Full range and neutral grays', onClick: () => autoTone('color') }, '-',
        { label: 'Remove background', icon: 'eraser', onClick: removeBackground }, { label: 'Blur background', icon: 'focus', onClick: () => blurBackground() }, { label: 'Upscale 2×', icon: 'maximize', onClick: upscaleDoc }, '-',
        { label: 'Adjustments', icon: 'sliders-horizontal', disabled: !doc, submenu: () => adjGroups((k) => ({ label: k.name, icon: k.icon, onClick: () => withDoc(() => { clearPreview(); panel = 'adjust'; adjKind = k.id; renderPanel(); }) })) }, '-', { label: 'Resize image…', icon: 'scaling', onClick: resizeDialog }, { label: 'Content-aware resize…', icon: 'scaling', hint: 'Change the shape, people keep theirs', onClick: contentAwareDialog }, { label: 'Canvas size…', icon: 'crop', onClick: canvasSizeDialog }, { label: 'Generative expand…', icon: 'expand', hint: 'Bigger canvas, filled by AI', disabled: !doc || !ai.canMakeImages(), onClick: () => aiImg.generativeExpand() }, { label: 'Crop', icon: 'crop', onClick: () => setTool('crop') }, { label: 'Crop to selection', icon: 'crop', disabled: !doc?.selection, onClick: cropToSelection }, { label: 'Trim…', icon: 'crop', hint: 'Cut away see-through or plain edges', onClick: trimDialog }, { label: 'Rotate right', icon: 'rotate-cw', onClick: () => transformDoc('cw') }, { label: 'Rotate left', icon: 'rotate-ccw', onClick: () => transformDoc('ccw') }, { label: 'Rotate canvas…', icon: 'rotate-cw-square', onClick: () => rotateCanvasDialog() }, { label: 'Straighten', icon: 'ruler', onClick: () => withDoc(() => { T.cropMode = 'straighten'; setTool('crop'); }) }, { label: 'Perspective crop', icon: 'scan', onClick: () => withDoc(() => { T.cropMode = 'perspective'; setTool('crop'); }) }, { label: 'Flip horizontal', icon: 'flip-horizontal-2', onClick: () => transformDoc('fliph') }, { label: 'Flip vertical', icon: 'flip-vertical-2', onClick: () => transformDoc('flipv') }, '-', { label: 'Duplicate image', icon: 'copy', hint: 'A copy as a new image', onClick: duplicateDoc }] },
      { label: 'Layer', items: () => [{ label: 'New layer', icon: 'plus', shortcut: 'Ctrl+Shift+N', onClick: () => withDoc(() => doc.addLayer({})) },
        { label: 'New folder', icon: 'folder-plus', onClick: () => withDoc(() => doc.addLayer({ type: 'group' })) },
        { label: 'New fill layer', icon: 'paint-bucket', disabled: !doc, submenu: () => fillMenu() },
        { label: 'New adjustment layer', icon: 'contrast', disabled: !doc, submenu: () => adjMenu() },
        { label: 'New filter layer', icon: 'droplet', disabled: !doc, hint: 'A filter you can change or remove later', submenu: () => filterLayerMenu() },
        { label: 'New layer from AI image…', icon: 'image-plus', disabled: !ai.canMakeImages(), hint: 'Generate image', onClick: () => aiImg.generateImage() }, '-',
        { label: 'Duplicate layer', icon: 'copy', onClick: () => withDoc(() => doc.duplicateLayer(doc.active.id)) },
        { label: 'Layer via copy', shortcut: 'Ctrl+J', hint: 'The selected pixels on a new layer', onClick: layerFromSelection },
        { label: 'Layer via cut', shortcut: 'Ctrl+Shift+J', hint: 'Move the selected pixels to a new layer', onClick: layerViaCut },
        { label: 'Delete layer', icon: 'trash-2', onClick: () => withDoc(deleteChosen) }, '-',
        { label: 'Group layers', icon: 'folder-plus', shortcut: 'Ctrl+G', onClick: groupChosen },
        { label: 'Ungroup layers', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', onClick: ungroupActive },
        { label: doc?.active?.clip ? 'Release clipping mask' : 'Create clipping mask', icon: 'corner-down-right', shortcut: 'Ctrl+Alt+G', onClick: () => toggleClip() },
        { label: 'Arrange', icon: 'layers', disabled: !doc, submenu: () => [{ label: 'Bring to front', shortcut: 'Ctrl+Shift+]', onClick: () => arrange('front') }, { label: 'Bring forward', shortcut: 'Ctrl+]', onClick: () => arrange('up') }, { label: 'Send backward', shortcut: 'Ctrl+[', onClick: () => arrange('down') }, { label: 'Send to back', shortcut: 'Ctrl+Shift+[', onClick: () => arrange('back') }] },
        { label: 'Align and spread', icon: 'align-center-vertical', disabled: !doc, submenu: () => alignMenu() }, '-',
        { label: 'Layer style…', icon: 'sparkles', disabled: !doc || doc.active?.type === 'adjust', onClick: () => openLayerStyle() },
        { label: 'Matting', icon: 'scissors', disabled: !doc, submenu: () => [{ label: 'Defringe…', hint: 'Edge colors from just inside', onClick: defringeDialog }, { label: 'Remove black matte', hint: 'A dark halo from a black background', onClick: () => matting('black') }, { label: 'Remove white matte', hint: 'A light halo from a white background', onClick: () => matting('white') }] },
        { label: 'Rasterize layer', icon: 'image', disabled: !(doc?.active?.type === 'text' || doc?.active?.type === 'fill'), onClick: () => withDoc(() => doc.rasterize(doc.active)) },
        { label: doc?.selection ? 'Add mask from selection' : 'Add layer mask', icon: 'square-dashed', disabled: !doc || !!doc.active?.mask, onClick: () => withDoc(() => doc.addMask(doc.active, doc.selection ? 'selection' : 'reveal')) },
        { label: 'Layer mask', disabled: !doc?.active?.mask, submenu: () => layerMenu(doc.active).filter((it) => it !== '-' && /mask/i.test(it.label)) }, '-',
        { label: 'Merge down', icon: 'merge', shortcut: 'Ctrl+E', onClick: () => withDoc(() => mergeDown(doc.active)) },
        { label: 'Merge visible', hint: 'All visible layers become one', onClick: () => withDoc(() => doc.mergeVisible()) },
        { label: 'Stamp visible', shortcut: 'Ctrl+Alt+Shift+E', hint: 'A new layer of everything you see; the layers stay', onClick: () => withDoc(() => doc.stampVisible()) },
        { label: 'Flatten image', onClick: () => withDoc(() => doc.flattenAll()) }] },
      { label: 'Select', items: () => selectMenu() },
      { label: 'Filter', items: () => filterMenu() },
      { label: 'View', items: () => viewItems() },
    ],
    commands: [
      { id: 'photo.open', title: 'Open image', icon: 'folder-open', shortcut: 'Ctrl+Shift+O', run: openFile },
      { id: 'photo.export', title: 'Export image', icon: 'download', shortcut: 'Ctrl+Shift+E', run: exportDialog },
      { id: 'photo.selectAll', title: 'Select all', shortcut: 'Ctrl+A', noWhileTyping: true, run: () => withDoc(() => doc.setSelection(new Float32Array(doc.w * doc.h).fill(1), 'Select all')) },
      { id: 'photo.deselect', title: 'Deselect', shortcut: 'Ctrl+D', run: () => withDoc(() => doc.setSelection(null, 'Deselect')) },
      { id: 'photo.reselect', title: 'Reselect', shortcut: 'Ctrl+Shift+D', run: reselect },
      { id: 'photo.copyMerged', title: 'Copy merged (everything you see)', icon: 'copy', run: () => copyPixels({ merged: true }) },
      { id: 'photo.pasteInPlace', title: 'Paste in place', icon: 'clipboard-paste', run: () => pasteCommand('inplace') },
      { id: 'photo.pasteInto', title: 'Paste into selection', icon: 'clipboard-paste', run: () => pasteCommand('into') },
      { id: 'photo.stroke', title: 'Stroke the selection', icon: 'square', keywords: ['outline', 'border', 'frame'], run: strokeDialog },
      { id: 'photo.contentAware', title: 'Content-aware resize', icon: 'scaling', keywords: ['seam', 'aspect ratio', 'reshape', 'scale'], run: contentAwareDialog },
      { id: 'photo.trim', title: 'Trim edges', icon: 'crop', keywords: ['transparent', 'border'], run: trimDialog },
      { id: 'photo.cropSel', title: 'Crop to selection', icon: 'crop', run: cropToSelection },
      { id: 'photo.duplicate', title: 'Duplicate image', icon: 'copy', run: duplicateDoc },
      { id: 'photo.autoTone', title: 'Auto tone', shortcut: 'Ctrl+Shift+L', keywords: ['levels', 'fix'], run: () => autoTone('tone') },
      { id: 'photo.autoContrast', title: 'Auto contrast', shortcut: 'Ctrl+Alt+Shift+L', run: () => autoTone('contrast') },
      { id: 'photo.autoColor', title: 'Auto color', shortcut: 'Ctrl+Shift+B', keywords: ['white balance', 'color cast'], run: () => autoTone('color') },
      { id: 'photo.defringe', title: 'Defringe (clean cut-out edges)', icon: 'scissors', keywords: ['halo', 'matte', 'edge'], run: defringeDialog },
      { id: 'photo.navigator', title: 'Show or hide the Navigator', icon: 'compass', run: () => setPref('navigator', !vp.navigator) },
      { id: 'photo.info', title: 'Show or hide Info (colors under the pointer)', icon: 'info', run: () => setPref('info', !vp.info) },
      { id: 'photo.channels', title: 'Channels and saved selections', icon: 'layers', run: () => withDoc(() => { panel = 'channels'; renderPanel(); }) },
      { id: 'photo.feather', title: 'Feather selection', shortcut: 'Shift+F6', keywords: ['soft edge'], run: () => modifySelection('feather') },
      { id: 'photo.colorRange', title: 'Select a color range', icon: 'pipette', keywords: ['skin tones', 'highlights', 'shadows', 'reds', 'blues'], run: colorRangeDialog },
      { id: 'photo.focusArea', title: 'Select the in-focus area', icon: 'focus', keywords: ['focus', 'sharp', 'subject'], run: focusAreaDialog },
      { id: 'photo.saveSel', title: 'Save selection', keywords: ['channel', 'alpha'], run: saveSelectionDialog },
      { id: 'photo.loadSel', title: 'Load selection', keywords: ['channel', 'alpha'], run: () => loadSelectionDialog() },
      { id: 'photo.layerFromSel', title: 'New layer from selection', shortcut: 'Ctrl+J', run: layerFromSelection },
      { id: 'photo.newLayer', title: 'New layer', shortcut: 'Ctrl+Shift+N', run: () => withDoc(() => doc.addLayer({})) },
      { id: 'photo.layerViaCut', title: 'Layer via cut', shortcut: 'Ctrl+Shift+J', run: layerViaCut },
      { id: 'photo.group', title: 'Group layers into a folder', icon: 'folder-plus', shortcut: 'Ctrl+G', keywords: ['folder', 'group'], run: groupChosen },
      { id: 'photo.ungroup', title: 'Ungroup layers', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', run: ungroupActive },
      { id: 'photo.clip', title: 'Create or release clipping mask', icon: 'corner-down-right', shortcut: 'Ctrl+Alt+G', keywords: ['clip', 'clipping'], run: () => toggleClip() },
      { id: 'photo.merge', title: 'Merge down', icon: 'merge', shortcut: 'Ctrl+E', run: () => withDoc(() => mergeDown(doc.active)) },
      { id: 'photo.stamp', title: 'Stamp visible (new merged layer)', shortcut: 'Ctrl+Alt+Shift+E', run: () => withDoc(() => doc.stampVisible()) },
      { id: 'photo.mergeVisible', title: 'Merge visible layers', run: () => withDoc(() => doc.mergeVisible()) },
      { id: 'photo.forward', title: 'Bring layer forward', shortcut: 'Ctrl+]', run: () => arrange('up') },
      { id: 'photo.backward', title: 'Send layer backward', shortcut: 'Ctrl+[', run: () => arrange('down') },
      { id: 'photo.front', title: 'Bring layer to front', shortcut: ['Ctrl+Shift+]', 'Ctrl+Shift+}'], run: () => arrange('front') },
      { id: 'photo.back', title: 'Send layer to back', shortcut: ['Ctrl+Shift+[', 'Ctrl+Shift+{'], run: () => arrange('back') },
      { id: 'photo.style', title: 'Layer style (shadow, stroke, glow…)', icon: 'sparkles', keywords: ['drop shadow', 'stroke', 'outline', 'glow', 'bevel', 'emboss', 'effects', 'fx'], run: () => openLayerStyle() },
      { id: 'photo.fillLayer', title: 'New fill layer (color, gradient, pattern)', icon: 'paint-bucket', run: () => withDoc(() => newFillLayer('solid')) },
      { id: 'photo.fit', title: 'Fit image to screen', shortcut: 'Ctrl+0', run: () => view.fit() },
      { id: 'photo.repeatFilter', title: 'Repeat the last filter', icon: 'repeat', shortcut: 'Ctrl+Alt+F', keywords: ['again', 'last filter', 'reapply'], run: () => withDoc(repeatFilter) },
      { id: 'photo.fade', title: 'Fade the last filter or adjustment', icon: 'blend', shortcut: 'Ctrl+Shift+F', keywords: ['fade', 'soften', 'strength', 'opacity', 'blend'], run: () => withDoc(fadeDialog) },
      { id: 'photo.filters', title: 'Filters (blur, sharpen, distort, stylize…)', icon: 'sparkles', keywords: ['filter', 'effect', 'blur', 'sharpen', 'distort', 'noise', 'lens', 'dehaze', 'clouds'], run: () => withDoc(() => { clearPreview(); panel = 'filters'; renderPanel(); }) },
      { id: 'photo.rulers', title: 'Show or hide rulers', icon: 'ruler', shortcut: 'Ctrl+R', run: () => setPref('rulers', !vp.rulers) },
      { id: 'photo.grid', title: 'Show or hide the grid', icon: 'grid-3x3', shortcut: "Ctrl+'", run: () => setPref('grid', !vp.grid) },
      { id: 'photo.guides', title: 'Show or hide guides', shortcut: 'Ctrl+;', run: () => setPref('guides', !vp.guides) },
      { id: 'photo.snap', title: 'Turn snapping on or off', icon: 'magnet', shortcut: ['Ctrl+Shift+;', 'Ctrl+Shift+:'], keywords: ['snap', 'align'], run: () => { setPref('snap', !vp.snap); toast(vp.snap ? 'Snapping is on' : 'Snapping is off', { ms: 1500 }); } },
      { id: 'photo.lockGuides', title: 'Lock or unlock guides', icon: 'lock', shortcut: 'Ctrl+Alt+;', run: () => { setPref('lockGuides', !vp.lockGuides); toast(vp.lockGuides ? 'Guides are locked' : 'Guides are unlocked', { ms: 1500 }); } },
      { id: 'photo.newGuide', title: 'New guide', icon: 'ruler', keywords: ['guide', 'line'], run: () => guideDialog() },
      { id: 'photo.guideLayout', title: 'New guide layout (columns, rows, margins)', icon: 'layout-grid', keywords: ['columns', 'grid', 'thirds', 'margins', 'guides'], run: guideLayoutDialog },
      { id: 'photo.clearGuides', title: 'Clear guides', run: () => withDoc(() => setGuides(doc, [], 'Clear guides')) },
      { id: 'photo.zoom100', title: 'Actual size', shortcut: 'Ctrl+Alt+0', run: () => view.setZoom(1) },
      { id: 'photo.removeBg', title: 'Remove background', icon: 'eraser', keywords: ['cutout', 'transparent', 'background'], run: removeBackground },
      { id: 'photo.blurBg', title: 'Blur background (portrait mode)', icon: 'focus', keywords: ['bokeh', 'background', 'blur'], run: () => blurBackground() },
      { id: 'photo.subject', title: 'Select subject', icon: 'scan-face', keywords: ['person', 'people', 'object'], run: selectSubject },
      { id: 'photo.enhance', title: 'Auto enhance photo', icon: 'wand-sparkles', keywords: ['improve', 'fix', 'better'], run: () => { panel = 'adjust'; adjKind = 'adjust'; withDoc(() => { adjust = autoEnhance(doc.active.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, doc.w, doc.h)); renderPanel(); updatePreview(); }); } },
      { id: 'photo.brighter', title: 'Make photo brighter', icon: 'sun', keywords: ['brightness', 'lighter', 'exposure up'], run: (a) => withDoc(() => applyAdjustFull({ ...defaultAdjust(), exposure: 0.25 * Math.abs(a?.number ? a.number / 20 : 1) }, 'Brighter')) },
      { id: 'photo.darker', title: 'Make photo darker', icon: 'moon', keywords: ['brightness down', 'darken', 'exposure'], run: () => withDoc(() => applyAdjustFull({ ...defaultAdjust(), exposure: -0.25 }, 'Darker')) },
      { id: 'photo.warmer', title: 'Make photo warmer', keywords: ['temperature', 'warm'], run: () => withDoc(() => applyAdjustFull({ ...defaultAdjust(), temperature: 18 }, 'Warmer')) },
      { id: 'photo.bw', title: 'Make photo black and white', keywords: ['grayscale', 'monochrome', 'bw'], run: () => withDoc(() => applyAdjustFull(presetParams(PRESETS.find((p) => p.id === 'bw')), 'Black & white')) },
      { id: 'photo.upscale', title: 'Upscale image 2×', icon: 'maximize', run: upscaleDoc },
    ],
    aiPlaceholder: 'Ask for an edit, e.g. “make it cinematic” or “remove the background”…',
    aiSuggestions: ['Make this photo look cinematic', 'Remove the background', 'Brighten the shadows and add a little warmth', 'What would improve this photo?'],
    aiGuide: 'You can edit the open image with tools. Prefer adjustment and filter layers when the user may want to change things later; every edit can be undone. Describe what you changed in one sentence.',
    getContext: () => doc ? `Image "${doc.name}", ${doc.w}x${doc.h}px. Layers (top first; indented layers are inside the folder above them):\n${describeLayers()}\nActive layer: ${doc.active.name}${doc.picked.size ? ` (${doc.pickedLayers().length} layers chosen)` : ''}. Selection: ${doc.selection ? 'yes' : 'none'}. Pending adjustments: ${isNeutral(adjust) ? 'none' : JSON.stringify(Object.fromEntries(Object.entries(adjust).filter(([k, v]) => v && !k.endsWith('Tint'))))}.` : 'No image open.',
    aiTools: () => doc ? [
      tool_('apply_adjustments', 'Adjust the photo', 'Change the light and color of the active layer (undoable). Values are changes to the image as it is now, not totals: to go a bit further, call again with a small value such as {"exposure": 0.2}. Include only the settings to change, as numbers. Examples: brighter {"exposure": 0.5}; much brighter {"exposure": 1}; slightly darker {"exposure": -0.2}; warmer {"temperature": 25}; cooler {"temperature": -25}; more contrast {"contrast": 20}; softer contrast {"contrast": -15}; more colorful {"vibrance": 25}; muted colors {"vibrance": -30}; brighten dark areas {"shadows": 30}; tone down a bright sky {"highlights": -30}; crisper {"clarity": 20}; dreamy {"clarity": -25}; dark edges {"vignette": 25}. Several at once: {"temperature": 20, "contrast": 15}.', Object.fromEntries(ADJ.map((a) => [a.id, { type: 'number', minimum: a.min, maximum: a.max }])), async (args) => { args = realChanges(args); if (!Object.keys(args).length) return { error: 'No settings given', fix: 'Include at least one setting, like {"exposure": 0.5}.' }; const err = pixelLayerForAI(); if (err) return err; await applyAdjustFull({ ...defaultAdjust(), ...args }, 'AI adjustments'); return { ok: true, changed: args }; }, { summarize: (a) => Object.entries(realChanges(a)).map(([k, v]) => `${k} ${v > 0 ? '+' : ''}${v}`).join(', ') }),
      tool_('apply_look', 'Apply a look', 'Apply a preset look (black and white = bw). Options: ' + PRESETS.filter((p) => !p.auto).map((p) => p.id).join(', '), { look: { type: 'string', enum: PRESETS.filter((p) => !p.auto).map((p) => p.id) } }, async ({ look }) => { const p = PRESETS.find((x) => !x.auto && (x.id === look || x.name.toLowerCase() === String(look).toLowerCase())); if (!p) return { error: `Unknown look "${look}"`, fix: 'Use one of: ' + PRESETS.filter((x) => !x.auto).map((x) => x.id).join(', ') + '.' }; const err = pixelLayerForAI(); if (err) return err; await applyAdjustFull(presetParams(p), 'Look: ' + p.name); return { ok: true }; }, { required: ['look'], summarize: (a) => a.look }),
      tool_('add_adjustment_layer', 'Add an adjustment layer', 'Add an adjustment layer above the active layer. It changes how everything below it looks without changing the pixels, so the user can tweak, mask or delete it later. kind and preset: curves (preset: ' + CURVE_PRESETS.filter((c) => c.id !== 'linear').map((c) => c.id).join(', ') + '), levels (automatic), huesat = hue and saturation (preset: ' + HUESAT_PRESETS.map((x) => x.id).join(', ') + '), colorbalance, selectivecolor, channelmixer (preset: ' + MIXER_PRESETS.map((x) => x.id).join(', ') + '), photofilter (preset = filter color: ' + PHOTO_FILTERS.map((x) => x.id).join(', ') + '), lookup = a film look (preset: ' + LOOKS.map((x) => x.id).join(', ') + '), bw = black and white (preset: ' + BW_PRESETS.map((b) => b.id).join(', ') + '), gradientmap (preset: ' + GRADIENT_MAPS.map((g) => g.id).join(', ') + '), invert, posterize, threshold. amount (0-100) sets the strength of photofilter (density) and lookup.',
        { kind: { type: 'string', enum: ['curves', 'levels', 'huesat', 'colorbalance', 'selectivecolor', 'channelmixer', 'photofilter', 'lookup', 'bw', 'gradientmap', 'invert', 'posterize', 'threshold'] }, preset: { type: 'string', description: 'preset for curves, huesat, channelmixer, photofilter, lookup, bw or gradientmap' }, amount: { type: 'number', minimum: 0, maximum: 100 } },
        async ({ kind, preset, amount }) => {
          if (!ADJ_KINDS.some((k) => k.id === kind)) return { error: `Unknown kind "${kind}"`, fix: 'Use curves, levels, huesat, colorbalance, selectivecolor, channelmixer, photofilter, lookup, bw, gradientmap, invert, posterize or threshold.' };
          const params = defaultParams(kind); const list = { curves: CURVE_PRESETS, bw: BW_PRESETS, gradientmap: GRADIENT_MAPS, huesat: HUESAT_PRESETS, channelmixer: MIXER_PRESETS, photofilter: PHOTO_FILTERS, lookup: LOOKS }[kind];
          if (preset && list) {
            const p = list.find((x) => x.id === preset || x.name.toLowerCase() === String(preset).toLowerCase()); if (!p) return { error: `Unknown preset "${preset}" for ${kind}`, fix: 'Use one of: ' + list.map((x) => x.id).join(', ') + ', or leave preset out.' };
            if (kind === 'curves') params.rgb = p.pts.map((q) => [...q]); else if (kind === 'bw') params.w = [...p.w]; else if (kind === 'gradientmap') params.stops = [...p.stops];
            else if (kind === 'huesat' || kind === 'channelmixer') { Object.assign(params, JSON.parse(JSON.stringify(p))); delete params.id; delete params.name; }
            else if (kind === 'photofilter') params.color = p.color; else if (kind === 'lookup') params.look = p.id;
          } else if (kind === 'curves') params.rgb = CURVE_PRESETS.find((c) => c.id === 'contrast').pts.map((q) => [...q]);
          if (amount != null && isFinite(amount)) { if (kind === 'photofilter') params.density = Math.max(0, Math.min(100, amount)); else if (kind === 'lookup') params.amount = Math.max(0, Math.min(100, amount)); }
          if (kind === 'levels') { const i = doc.layers.indexOf(doc.active); const above = doc.layers[i + 1]; Object.assign(params, autoLevels(histogram(above ? doc.compositeUnder(above, 512) : doc.flatten()))); }
          const l = newAdjLayer(kind, params); return { ok: true, layer: l?.name, note: kind === 'colorbalance' || kind === 'selectivecolor' ? 'Added with no change yet: set its sliders in the Layers panel, or tell the user to.' : undefined };
        }, { required: ['kind'], summarize: (a) => kindName(a.kind) + (a.preset ? ` (${a.preset})` : '') }),
      tool_('remove_background', 'Remove the background', 'Cut out the main subject and make the background transparent.', {}, async () => { const err = pixelLayerForAI(); if (err) return err; await removeBackground(); return { ok: true }; }),
      tool_('blur_background', 'Blur the background', 'Portrait-mode background blur. amount 4-40.', { amount: { type: 'number', minimum: 4, maximum: 40 } }, async ({ amount }) => { await blurBackground(amount || 14); return { ok: true }; }),
      tool_('select_subject', 'Select the subject', 'Select the main person/object (needed before edits limited to the subject).', {}, async () => { await selectSubject(); return { ok: true, selected: !!doc.selection }; }, { mutates: false }),
      tool_('add_text', 'Add text', `Add a text layer. The image is ${doc.w}x${doc.h} pixels; x,y place the text's top-left corner (0,0 = top-left of the image).`, { text: { type: 'string', description: 'the words to show' }, x: { type: 'number', minimum: 0, maximum: doc.w }, y: { type: 'number', minimum: 0, maximum: doc.h }, size: { type: 'number', minimum: 6, maximum: Math.max(60, doc.h), description: 'letter height in pixels' }, color: { type: 'string', description: 'CSS color, like white or #ffcc00' } }, async (a) => { const l = doc.addLayer({ name: 'Text', type: 'text', text: { content: a.text, x: a.x ?? doc.w * 0.08, y: a.y ?? doc.h * 0.08, size: a.size || Math.round(doc.h * 0.07), color: a.color || '#ffffff', weight: 800, align: 'left', shadow: true } }); renderTextLayer(l, doc.w, doc.h); doc.render(); view.draw(); return { ok: true }; }, { required: ['text'], summarize: (a) => a.text }),
      tool_('apply_filter', 'Apply a filter', 'Run a filter on the active layer (only inside the selection if there is one). Undoable. Use add_filter_layer instead when the user may want to change or remove it later. settings: optional, by name (e.g. {"radius": 8}); leave out for the usual settings. Filters: ' + ALL_FILTERS.map((f) => f.id).join(', '),
        { filter: { type: 'string', enum: ALL_FILTERS.map((f) => f.id) }, settings: { type: 'object', description: 'the filter settings to change, by name' } },
        async ({ filter, settings }) => {
          const f = filterById(filter); if (!f) return { error: `Unknown filter "${filter}"`, fix: 'Use one of: ' + ALL_FILTERS.map((x) => x.id).join(', ') };
          const err = pixelLayerForAI(); if (err) return err; const r = filterSettingsFor(f, settings); if (r.error) return r;
          const top = doc.history.undoStack.at(-1); await applyFilterFull(f, r.params);
          return doc.history.undoStack.at(-1) !== top ? { ok: true, filter: f.name, settings: r.params, note: 'Edit > Fade can soften it.' } : { error: `${f.name} could not be applied to the active layer.`, fix: 'Ask the user to select a picture layer that is not locked.' };
        }, { required: ['filter'], summarize: (a) => filterById(a.filter)?.name || a.filter }),
      tool_('add_filter_layer', 'Add a filter layer', 'Add a filter as a layer above the active layer: it changes how the picture below looks without changing its pixels, and can be changed, masked, hidden or deleted later. With a selection, only the selected area is filtered. settings as in apply_filter.',
        { filter: { type: 'string', enum: ALL_FILTERS.map((f) => f.id) }, settings: { type: 'object', description: 'the filter settings to change, by name' } },
        async ({ filter, settings }) => {
          const f = filterById(filter); if (!f) return { error: `Unknown filter "${filter}"`, fix: 'Use one of: ' + ALL_FILTERS.map((x) => x.id).join(', ') };
          const r = filterSettingsFor(f, settings); if (r.error) return r;
          const l = addFilterLayer(f, r.params); return l ? { ok: true, layer: l.name, settings: r.params } : { error: 'Could not add the filter layer.' };
        }, { required: ['filter'], summarize: (a) => (filterById(a.filter)?.name || a.filter) + ' layer' }),
      tool_('select_area', 'Select an area', 'Select part of the picture: sky, all, none (deselect), reselect (bring back the last selection), in_focus (the sharp part of a shallow-focus photo), a color family (reds, yellows, greens, cyans, blues, magentas), tones (highlights, midtones, shadows) or skin (skin-like colors; wood or sand can come too, so for only the skin of people call select_subject first, then skin with combine intersect). fuzz 0-200 widens a color or tone selection. combine: new (default), add, subtract or intersect with the current selection. For people or the main object use select_subject.',
        { what: { type: 'string', enum: SEL_AREAS }, fuzz: { type: 'number', minimum: 0, maximum: 200 }, combine: { type: 'string', enum: ['new', 'add', 'subtract', 'intersect'] } },
        async ({ what, fuzz, combine = 'new' }) => {
          if (!SEL_AREAS.includes(what)) return { error: `Unknown area "${what}"`, fix: 'Use one of: ' + SEL_AREAS.join(', ') };
          const W = doc.w, H = doc.h; const how = ['new', 'add', 'subtract', 'intersect'].includes(combine) ? combine : 'new';
          if (what === 'none') { doc.setSelection(null, 'Deselect'); view.draw(); return { ok: true, selected: false }; }
          if (what === 'reselect') { if (!doc.lastSelection) return { error: 'There is no earlier selection to bring back.' }; doc.setSelection(doc.lastSelection, 'Reselect'); view.draw(); return { ok: true, selected: true }; }
          let m;
          if (what === 'all') m = new Float32Array(W * H).fill(1);
          else if (what === 'sky') m = selectSky(compositeData());
          else if (what === 'in_focus') { const work = thumbOf(1400); m = resizeMask(focusArea(work.img, { range: selPrefs.focus, soften: true }), work.w, work.h, W, H); }
          else m = colorRangeSelect(selectSource(), { mode: what, fuzz: fuzz ?? selPrefs.fuzz });
          m = combineSel(m, how); const amount = m.reduce((a, v) => a + v, 0) / (W * H);
          if (amount < 0.0005) return { ok: false, selected: false, note: `Nothing matched "${what}" in this picture, so the selection was not changed.` };
          doc.setSelection(m, what === 'all' ? 'Select all' : 'Select ' + (COLOR_RANGES.find((r) => r[0] === what)?.[1] || what).toLowerCase()); renderOptions(); view.draw();
          return { ok: true, selected: true, share: Math.round(amount * 100) + '% of the picture' };
        }, { required: ['what'], mutates: false, summarize: (a) => 'Select ' + a.what }),
      tool_('change_selection', 'Change the selection', 'Change the current selection: expand, contract, border (a band along its edge), smooth, feather (soft edge) by pixels; grow (add touching pixels of similar color), similar (add similar colors everywhere) or invert.',
        { how: { type: 'string', enum: ['expand', 'contract', 'border', 'smooth', 'feather', 'grow', 'similar', 'invert'] }, pixels: { type: 'number', minimum: 1, maximum: 500 } },
        async ({ how, pixels }) => {
          if (!doc.selection) return { error: 'Nothing is selected.', fix: 'Select something first with select_subject or select_area.' };
          if (how === 'invert') { invertSelection(); return { ok: true }; }
          if (how === 'grow' || how === 'similar') { growOrSimilar(how === 'similar'); return { ok: true }; }
          const m = MODIFY[how]; if (!m) return { error: `Unknown change "${how}"`, fix: 'Use expand, contract, border, smooth, feather, grow, similar or invert.' };
          const px = Math.max(m.min, Math.min(m.max, Number(pixels) || selPrefs[how]));
          doc.setSelection(m.run(doc.selection, doc.w, doc.h, px), m.title.replace(' selection', '')); renderOptions(); view.draw();
          return { ok: true, pixels: px };
        }, { required: ['how'], mutates: false, summarize: (a) => a.how[0].toUpperCase() + a.how.slice(1) + ' selection' + (a.pixels ? ` ${a.pixels}px` : '') }),
      tool_('stroke_selection', 'Stroke the selection', 'Draw a line along the edge of the selection on a new layer. width 1-250 px; color as #rrggbb (default: the foreground color); where: inside, center or outside; opacity 1-100.',
        { width: { type: 'number', minimum: 1, maximum: 250 }, color: { type: 'string' }, where: { type: 'string', enum: ['inside', 'center', 'outside'] }, opacity: { type: 'number', minimum: 1, maximum: 100 } },
        async ({ width = 4, color, where = 'center', opacity = 100 }) => {
          if (!doc.selection) return { error: 'Nothing is selected.', fix: 'Select something first, then stroke it.' };
          const c = /^#[0-9a-f]{6}$/i.test(String(color || '')) ? color : T.fg || '#000000';
          strokeSelection({ width: Math.max(1, Math.min(250, Number(width) || 4)), where: ['inside', 'center', 'outside'].includes(where) ? where : 'center', color: c, opacity: Math.max(1, Math.min(100, Number(opacity) || 100)), newLayer: true });
          return { ok: true, layer: 'Stroke' };
        }, { summarize: (a) => `Stroke ${a.width || 4}px` }),
      tool_('content_aware_resize', 'Content-aware resize', `Change the image's width and/or height (it is ${doc.w}x${doc.h}) by taking out or adding the parts that show least (plain sky, walls), so people and things keep their shape. protect_selection keeps the selected area as it is (select the subject first for best results); protect_skin keeps skin tones.`,
        { width: { type: 'number', minimum: 8, maximum: 16000 }, height: { type: 'number', minimum: 8, maximum: 16000 }, protect_selection: { type: 'boolean' }, protect_skin: { type: 'boolean' } },
        async ({ width, height, protect_selection, protect_skin }) => {
          const w2 = Math.round(Number(width) || doc.w), h2 = Math.round(Number(height) || doc.h);
          if (w2 < 8 || h2 < 8 || w2 * h2 > 120e6) return { error: 'That size is too small or too large.', fix: 'Use a width and height between 8 and 16000 pixels.' };
          if (w2 === doc.w && h2 === doc.h) return { ok: true, note: 'The image already has that size.' };
          const done = await contentAwareResize(w2, h2, { protSel: protect_selection ?? !!doc.selection, protSkin: !!protect_skin });
          return done ? { ok: true, size: `${doc.w}x${doc.h}` } : { error: 'The resize did not work.' };
        }, { summarize: (a) => `Content-aware resize to ${a.width || doc.w}×${a.height || doc.h}` }),
      tool_('auto_tone', 'Auto tone', 'Fix the light and color of the active layer automatically: tone (each color stretched to the full range), contrast (stronger contrast, colors kept) or color (also makes grays neutral, removing a color cast). Works inside the selection if there is one.',
        { kind: { type: 'string', enum: ['tone', 'contrast', 'color'] } },
        async ({ kind = 'tone' }) => { const err = pixelLayerForAI(); if (err) return err; autoTone(['tone', 'contrast', 'color'].includes(kind) ? kind : 'tone'); return { ok: true }; },
        { summarize: (a) => 'Auto ' + (a.kind || 'tone') }),
      tool_('crop_image', 'Crop the image', 'Crop the whole image: to the selection (how: selection) or cut away see-through edges (how: trim).',
        { how: { type: 'string', enum: ['selection', 'trim'] } },
        async ({ how = 'selection' }) => {
          if (how === 'trim') { const r = trimDoc('transparent'); return r.ok ? { ok: true, size: `${doc.w}x${doc.h}` } : { error: r.msg }; }
          const b = doc.selection && maskBounds(doc.selection, doc.w, doc.h, 0.5); if (!b) return { error: 'Nothing is selected.', fix: 'Select the area to keep first.' };
          cropDocTo(b.x, b.y, b.w, b.h, 'Crop to selection'); return { ok: true, size: `${doc.w}x${doc.h}` };
        }, { summarize: (a) => a.how === 'trim' ? 'Trim' : 'Crop to selection' }),
    ] : [],
  };
}
