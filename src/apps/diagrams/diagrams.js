// Enterprise Diagrams: flowcharts, mind maps, org charts, network and database diagrams, swimlanes, wireframes.
// Smart lines that find their way around shapes, one-click tidy up, themes, Mermaid and draw.io files in and out.
// The AI helps (it drafts a diagram from a description, explains one, checks for loose ends and suggests next
// steps); you decide what stays.
import { h, clear, injectCSS, debounce, isTyping, pickFiles, fmtDate, copyText, blobToDataURL } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, popover, modal, ask, confirmDialog, toast, segmented, progress } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { renderMarkdown } from '../../ai/markdown.js';
import { registerFonts, ensureFont, embeddedFontCSS, fontStack, FONT_PICKER_CSS } from '../../core/fonts.js';
import * as M from './model.js';
import { SHAPES, shapeOf, isContainer } from './shapes.js';
import { THEMES, TONES, themeById, BRANCH_TONES } from './themes.js';
import { computeRoutes } from './route.js';
import { relayoutTree, tidy as tidyLayout } from './layout.js';
import { fitNode } from './text.js';
import * as IO from './io.js';
import { standaloneSVG, clearTextCache } from './render.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import * as AI from './diagram-ai.js';
import { createEditor } from './editor.js';
import { createLibrary, createFormat } from './panels.js';
import { CSS } from './diagrams-css.js';

const safeName = (s) => String(s || 'Diagram').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Diagram';
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const put = (node, ...kids) => { clear(node).append(...kids.flat().filter((k) => k != null && k !== false)); return node; };
const svgEl = (markup, cls) => { const s = h('span' + (cls ? '.' + cls : '')); s.innerHTML = markup; return s; };
const EXAMPLES = ['How a support request is handled', 'Signing in to an app', 'Hiring a new person', 'Mind map: planning a trip', 'Org chart for a small company', 'Releasing code'];
const FILE_ACCEPT = '.drawio,.xml,.mmd,.mermaid,.md,.markdown,.txt,.csv,.tsv';
const lastTheme = () => { const t = localStorage.getItem('enterprise.diagrams.theme'); return THEMES.some((x) => x.id === t) ? t : 'clean'; };
const BASIC = new Set(['rect', 'rounded', 'ellipse', 'diamond', 'terminator', 'parallelogram', 'hexagon', 'cylinder', 'document', 'cloud', 'octagon', 'pentagon', 'triangle', 'trapezoid', 'predefined']);

export default async function create(ctx) {
  injectCSS('diagrams', CSS); injectCSS('font-picker', FONT_PICKER_CSS); registerFonts();
  const { project, shell, platform } = ctx;
  const blank = () => ({ docs: [], active: null, views: {} });
  let st = project.data('diagrams', blank);
  let doc = null; const sel = new Set(); let tool = 'select'; let clip = null; let ICONS = null, iconsP = null;
  const history = new JsonHistory(() => doc, (d) => { restoreInto(doc, d); M.normalizeDoc(doc); prune(); editor.pageChanged(); renderAll(); warmImages(); }, { limit: 200, onChange: () => updateUndo() });

  /* ---------------- Measuring text with the real fonts ---------------- */
  const mctx = document.createElement('canvas').getContext('2d'); const mcache = new Map(); const loaded = new Set();
  const canvasFont = (font) => { const m = /^(.*?[\d.]+px)\s+(.+)$/.exec(font); return m ? `${m[1]} ${fontStack(m[2].replace(/["']/g, '').trim())}` : font; };
  function measure(str, font) {
    const k = font + '\u0001' + str; let v = mcache.get(k);
    if (v === undefined) { mctx.font = canvasFont(font); v = mctx.measureText(str).width; if (mcache.size > 40000) mcache.clear(); mcache.set(k, v); }
    return v;
  }
  /** Loads the fonts a diagram (or a theme) uses; text is measured again once they are in. */
  async function ensureFonts(families) {
    const need = [...new Set(families.filter(Boolean))].filter((f) => !loaded.has(f)); if (!need.length) return false;
    await Promise.all(need.flatMap((f) => [ensureFont(f, 400), ensureFont(f, 700)]));
    for (const f of need) loaded.add(f);
    mcache.clear(); clearTextCache(); return true;
  }
  const docFonts = (d) => { const out = [themeById(d?.theme).font]; for (const pg of d?.pages || []) for (const n of pg.items) if (n.font) out.push(n.font); return out; };

  /* ---------------- Helpers the canvas and panels use ---------------- */
  const theme = () => themeById(doc?.theme);
  const flowOf = () => page()?.flow || doc?.flow || 'TB';
  const page = () => (doc ? doc.pages[doc.pi] || doc.pages[0] : null);
  const touch = () => { if (doc) doc.updated = Date.now(); project.touch('diagrams'); };
  function loadIcons() {
    iconsP ||= import('../design/icon-library.js').then((m) => { ICONS = m.default; editor.invalidate(); library.render(); format.render(); return ICONS; }).catch(() => null);
    return iconsP;
  }
  const imageUrl = (id) => project.assets.urlSync(id);
  async function warmImages() {
    if (!doc) return; const ids = new Set(); for (const pg of doc.pages) for (const n of pg.items) if (n.img) ids.add(n.img);
    let fresh = false; for (const id of ids) if (!project.assets.urlSync(id)) { await project.assets.url(id); fresh = true; }
    if (fresh) editor.invalidate();
  }

  const E = {
    page, doc: () => doc, theme, measure, sel, icons: () => ICONS, loadIcons, imageUrl,
    tool: () => tool, setTool,
    select, edit, placeTool, placeItem, startPlace: (item, e, ghost) => editor.startPlace(item, e, ghost),
    addChild, addSibling, quickAdd, connect, treeDrop, afterResize, setText, freshEmpty, menu: canvasMenu,
    viewOf: (id) => st.views?.[id] || null, storeView: (id, v) => { st.views ||= {}; st.views[id] = v; saveViewsSoon(); }, viewChanged: () => zoomLabel(),
    setTheme, setFlow, tidy, check, iconPicker: (a, fn) => library.iconPicker(a, fn), pickImage, addChildAndEdit: (id) => { const n = addChild(id); if (n) editor.editText(n.id, { fresh: true }); },
    addSiblingAndEdit: (id) => { const n = addSibling(id); if (n) editor.editText(n.id, { fresh: true }); }, relayout: (root) => relayoutTree(page(), root), suggest,
    moveTo, fitToText: (n) => fitOne(n, { full: true }), removeSelection, align, removeLane, addLane, changeShape,
  };
  const saveViewsSoon = debounce(() => project.touch('diagrams'), 1500);

  /* ---------------- Layout ---------------- */
  const el = h('div.dg');
  const start = h('div.dgs'); const work = h('div.dgw', { style: { display: 'none' } });
  const bar = h('div.dgw-bar'); const pagesBar = h('div.dgw-pages'); const main = h('div.dgw-main');
  const editor = createEditor(E); const library = createLibrary(E); const format = createFormat(E);
  const left = h('div.dgw-left', { dataset: { drawer: 'left', drawerLabel: 'Shapes', drawerIcon: 'shapes' } }, library.el), right = h('div.dgw-right', { dataset: { drawer: 'right', drawerLabel: 'Format', drawerIcon: 'paintbrush' } }, format.el);
  const checkBox = h('div.dgw-check', { style: { display: 'none' } });
  main.append(left, h('div.dgw-center', editor.el, checkBox), right);
  work.append(bar, main, pagesBar); el.append(start, work);

  const titleInput = h('input.dgw-title', { spellcheck: false, title: 'Diagram name (click to rename)' });
  titleInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleInput.value = doc?.title || ''; titleInput.blur(); } });
  titleInput.addEventListener('change', () => { const v = titleInput.value.trim(); if (doc && v && v !== doc.title) edit('Rename', () => { doc.title = v; }); else titleInput.value = doc?.title || ''; });
  const toolSeg = segmented({ cls: 'dgw-tools', value: 'select', onChange: (v) => setTool(v), options: [
    { value: 'select', icon: 'mouse-pointer-2', title: 'Select and move (V)' }, { value: 'hand', icon: 'hand', title: 'Move around (H, or hold Space)' },
    { value: 'line', icon: 'spline', title: 'Draw a line (L)' }, { value: 'rect', icon: 'square', title: 'Shape (R)' }, { value: 'text', icon: 'type', title: 'Text (T)' }, { value: 'sticky', icon: 'sticky-note', title: 'Sticky note (N)' }] });
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => history.undo()), redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo());
  const zoomBtn = h('button.btn.btn-sm.dgw-zoom', { type: 'button', title: 'Zoom', onclick: () => dropdown(zoomBtn, [
    { label: 'Fit to window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => editor.fit() }, { label: 'Fit the selection', icon: 'scan-search', disabled: !sel.size, onClick: () => editor.fit(selNodeIds()) }, '-',
    ...[0.5, 0.75, 1, 1.5, 2].map((z) => ({ label: `${z * 100}%`, checked: Math.abs(editor.zoom() - z) < 0.01, onClick: () => editor.setZoom(z) }))], { minWidth: 190 }) });
  const tidyBtn = button({ icon: 'wand-sparkles', label: 'Tidy up', size: 'sm', cls: 'dgw-lbl', title: 'Line everything up neatly (Ctrl+Shift+T)', onClick: () => tidy() });
  const themeBtn = button({ icon: 'palette', label: 'Theme', size: 'sm', cls: 'dgw-lbl', onClick: () => dropdown(themeBtn, THEMES.map((T) => ({ label: T.name, checked: doc?.theme === T.id, onClick: () => setTheme(T.id) })), { minWidth: 180 }) });
  const aiBtn = button({ icon: 'sparkles', label: 'AI', size: 'sm', cls: 'dgw-lbl', onClick: () => dropdown(aiBtn, aiMenu(), { minWidth: 280 }) });
  const exportBtn = button({ icon: 'download', label: 'Export', size: 'sm', cls: 'dgw-lbl', onClick: () => dropdown(exportBtn, exportMenu(), { minWidth: 250, alignRight: true }) });
  const leftBtn = iconBtn('panel-left', 'Shapes panel', () => togglePanel('left')), rightBtn = iconBtn('panel-right', 'Format panel', () => togglePanel('right'));
  bar.append(iconBtn('layout-grid', 'All diagrams', () => showStart()), titleInput, toolSeg, undoBtn, redoBtn, h('span.spacer'), zoomBtn, tidyBtn, themeBtn, aiBtn, exportBtn, leftBtn, rightBtn);
  function togglePanel(which) { const k = `enterprise.diagrams.${which}`; localStorage.setItem(k, localStorage.getItem(k) === 'off' ? 'on' : 'off'); applyPanels(); }
  function applyPanels() { left.classList.toggle('off', localStorage.getItem('enterprise.diagrams.left') === 'off'); right.classList.toggle('off', localStorage.getItem('enterprise.diagrams.right') === 'off'); leftBtn.classList.toggle('active', !left.classList.contains('off')); rightBtn.classList.toggle('active', !right.classList.contains('off')); }
  applyPanels();

  /* ---------------- Editing ---------------- */
  const formatSoon = debounce(() => format.render(), 120);
  /** Every change goes through here: one undo step, then save and redraw. */
  function edit(label, fn, { soft = false, refit = false } = {}) {
    if (!doc) return undefined;
    history.checkpoint(label, { merge: soft });
    const r = fn();
    if (refit) { for (const id of sel) { const n = M.nodeById(page(), id); if (n) fitOne(n); } ensureFonts(docFonts(doc)).then((fresh) => { if (fresh) { for (const id of sel) { const n = M.nodeById(page(), id); if (n) fitOne(n); } editor.invalidate(); } }); }
    afterChange(soft);
    return r;
  }
  function afterChange(soft = false) { touch(); prune(); editor.render(); if (soft) formatSoon(); else format.render(); renderPages(); updateUndo(); thumbs.delete(doc?.id); }
  function prune() { const P = page(); if (!P) { sel.clear(); return; } for (const id of [...sel]) if (!M.itemById(P, id)) sel.delete(id); }
  function updateUndo() { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; }
  function renderAll() { if (!doc) return; renderBar(); renderPages(); editor.render(); format.render(); updateUndo(); }
  function renderBar() { if (document.activeElement !== titleInput) titleInput.value = doc.title; toolSeg.set(tool); zoomLabel(); }
  function zoomLabel() { zoomBtn.textContent = `${Math.round(editor.zoom() * 100)}%`; }
  function setTool(t) { tool = t; toolSeg.set(t); editor.el.classList.toggle('tool-hand', t === 'hand'); editor.render(); }

  function select(ids, { quiet = false } = {}) {
    sel.clear(); for (const id of ids) if (id) sel.add(id);
    editor.render(); if (quiet) formatSoon(); else format.render(); renderPages();
  }
  const selNodes = () => [...sel].map((id) => M.nodeById(page(), id)).filter(Boolean);
  const selNodeIds = () => selNodes().map((n) => n.id);
  function invertSelection() { const P = page(); if (!P) return; select([...P.items, ...P.conns].map((x) => x.id).filter((id) => !sel.has(id))); }

  /** Makes text fit after it changed. Mind map topics and plain text take the size of their words. */
  function fitOne(n, { full = false } = {}) {
    const P = page(), T = theme(); const info = M.treeInfo(P, BRANCH_TONES).get(n.id) || {}; const role = shapeOf(n).role;
    if (role === 'mind' || role === 'table' || (role === 'text' && !n.fixed)) fitNode(n, T, measure, info);
    else if (role === 'text') fitNode(n, T, measure, info, { keepW: true });
    else fitNode(n, T, measure, info, { keepW: !full && n.tree === 'org' });
    if (M.isTree(n)) { const root = M.rootOf(P, n); if (root.tree === 'org') unifyOrg(P, root); relayoutTree(P, root); }
  }
  function unifyOrg(P, root) {
    const cards = M.subtree(P, root.id).map((id) => M.nodeById(P, id)).filter(Boolean); if (cards.length < 2) return;
    const w = Math.min(300, Math.max(...cards.map((n) => n.w))), hh = Math.max(...cards.map((n) => n.h)); for (const n of cards) { n.w = w; n.h = hh; }
  }
  function refitPage(P) {
    const T = theme(); const info = M.treeInfo(P, BRANCH_TONES);
    for (const n of P.items) { const r = shapeOf(n).role; if (r === 'mind' || r === 'table' || (r === 'text' && !n.fixed)) fitNode(n, T, measure, info.get(n.id) || {}); else if (r !== 'container') fitNode(n, T, measure, info.get(n.id) || {}, { keepW: n.tree === 'org' }); }
    for (const root of P.items.filter((n) => M.isTree(n) && !n.parent)) { if (root.tree === 'org') unifyOrg(P, root); relayoutTree(P, root); }
  }

  function setText(ed, v) {
    const P = page();
    if (ed.kind === 'conn') { const c = M.connById(P, ed.id); if (c) edit('Edit label', () => { c.text = v; }); return; }
    const n = M.nodeById(P, ed.id); if (!n) return;
    if (ed.lane >= 0) { edit('Rename lane', () => { if (n.lanes?.[ed.lane]) n.lanes[ed.lane].name = v; }); return; }
    edit('Edit text', () => { n.text = v; fitOne(n, { full: ed.fresh }); });
    if (M.isTree(n)) editor.reveal([n.id]);
  }
  function freshEmpty(id) { // a new topic left empty goes away again
    const n = M.nodeById(page(), id); if (n && M.isTree(n) && n.parent && !n.text) { edit('Remove empty topic', () => { M.removeItems(page(), [id]); relayoutTree(page(), M.rootOf(page(), M.nodeById(page(), n.parent) || n)); }); select([n.parent]); }
  }
  function afterResize(n) { if (shapeOf(n).role === 'table') fitNode(n, theme(), measure); for (const c of page().conns) if (c.from.id === n.id || c.to.id === n.id) delete c.pts; }
  function moveTo(n, x, y) { const dx = x - n.x, dy = y - n.y; const ids = [n.id]; if (isContainer(n)) ids.push(...M.containedIn(page(), n).map((m) => m.id)); if (M.isTree(n)) ids.push(...M.subtree(page(), n.id).slice(1)); M.moveNodes(page(), [...new Set(ids)], dx, dy); }

  /* ---------------- Adding things ---------------- */
  const snapOn = () => doc?.snap !== false;
  function centerAt(n, [x, y]) { n.x = x - n.w / 2; n.y = y - n.h / 2; if (snapOn()) { n.x = Math.round(n.x / 10) * 10; n.y = Math.round(n.y / 10) * 10; } return n; }
  function makeNode(shape, extra = {}) {
    const S = SHAPES[shape] || SHAPES.rect; const n = M.newNode(S.id, { ...structuredClone(extra) });
    if (extra.w == null && S.w) n.w = S.w; if (extra.h == null && S.h) n.h = S.h;
    if (n.text && shapeOf(n).role !== 'container') fitNode(n, theme(), measure, {});
    return n;
  }
  function placeTool(t, at) {
    const shape = t === 'default' ? (localStorage.getItem('enterprise.diagrams.shape') || 'rounded') : t;
    const extra = t === 'text' ? { text: '' } : t === 'sticky' ? { tone: 'yellow' } : {};
    if (!SHAPES[shape]) return null;
    return edit('Add shape', () => { const n = centerAt(makeNode(shape, extra), at); page().items.push(n); return n; });
  }
  function placeItem(item, at) {
    if (!doc) return null;
    const P = page(); const ex = item.extra || {};
    if (item.shape === 'mind' && ex.mindmap) { // a new mind map
      const c = at || editor.center();
      const r = edit('Add mind map', () => { const root = IO.buildTree({ text: 'Main idea', children: [{ text: 'Idea', children: [] }, { text: 'Idea', children: [] }, { text: 'Idea', children: [] }] }, { page: P, theme: doc.theme, measure, at: [Math.round(c[0] - 80), Math.round(c[1] - 30)] }); return root; });
      if (r) { select([r.id]); editor.reveal(M.subtree(P, r.id)); } return r;
    }
    if (item.shape === 'person' && !at && sel.size === 1) { const s = selNodes()[0]; if (s?.tree === 'org') { const n = addChild(s.id); if (n) editor.editText(n.id, { fresh: true }); return n; } }
    if (BASIC.has(item.shape)) localStorage.setItem('enterprise.diagrams.shape', item.shape);
    const n = makeNode(item.shape, { ...ex, ...(item.shape === 'person' ? { tree: 'org' } : {}) });
    const c = at || freeSpot(n);
    const made = edit('Add ' + (item.name || SHAPES[item.shape]?.name || 'shape').toLowerCase(), () => { centerAt(n, c); if (isContainer(n)) P.items.unshift(n); else P.items.push(n); return n; });
    select([made.id]); editor.reveal([made.id]); learn.signal?.('diagrams.add');
    if (item.shape === 'image' && !ex.img) pickImage(made);
    return made;
  }
  /** Somewhere near the middle of the view where a new shape doesn't cover another. */
  function freeSpot(n) {
    const P = page(); let [cx, cy] = editor.center();
    for (let k = 0; k < 40; k++) {
      const b = { x: cx - n.w / 2, y: cy - n.h / 2, w: n.w, h: n.h };
      if (!P.items.some((m) => !isContainer(m) && M.overlaps(m, b, 16))) return [cx, cy];
      const ring = Math.floor(k / 8) + 1, a = (k % 8) * Math.PI / 4; cx += Math.cos(a) * (n.w + 30) * ring * 0.5; cy += Math.sin(a) * (n.h + 30) * ring * 0.5;
    }
    return editor.center();
  }
  /** Click on a shape's arrow: the next shape of the same kind, connected. Drag it to an empty spot: there. */
  function quickAdd(fromId, side, at) {
    const P = page(); const a = M.nodeById(P, fromId); if (!a) return null;
    const plain = ['terminator', 'diamond', 'dot', 'target', 'connector', 'offpage', 'bar', 'text'].includes(a.shape);
    const keep = ['tone', 'strong', 'r', 'font', 'size', 'sw', 'dash', 'fill', 'stroke', 'color', 'icon'];
    const extra = plain ? { r: 6 } : Object.fromEntries(keep.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));
    const shape = plain ? 'rounded' : a.shape;
    const n = makeNode(shape, { ...extra, w: plain ? 140 : a.w, h: plain ? 64 : a.h, text: '' });
    if (shape === 'rounded' && plain) n.r = 10;
    const gap = 70; const [ax, ay] = M.center(a); const d = M.NORMAL[side] || [1, 0];
    let c = at ? at : [ax + d[0] * (a.w / 2 + gap + n.w / 2), ay + d[1] * (a.h / 2 + gap + n.h / 2)];
    if (!at) for (let k = 0; k < 12; k++) { // slide sideways until it doesn't cover anything
      const b = { x: c[0] - n.w / 2, y: c[1] - n.h / 2, w: n.w, h: n.h }; const hit = P.items.find((m) => !isContainer(m) && m.id !== a.id && M.overlaps(m, b, 14)); if (!hit) break;
      c = d[0] ? [c[0], c[1] + (k % 2 ? -1 : 1) * (Math.ceil((k + 1) / 2)) * (n.h + 30)] : [c[0] + (k % 2 ? -1 : 1) * (Math.ceil((k + 1) / 2)) * (n.w + 30), c[1]];
    }
    const made = edit('Add connected shape', () => { centerAt(n, c); P.items.push(n); P.conns.push(M.newConn({ id: a.id, side: 'auto' }, { id: n.id, side: 'auto' }, { route: doc.lineRoute || 'ortho', text: decisionLabel(P, a) })); return n; });
    select([made.id]); editor.reveal([made.id]); return made;
  }
  /** Lines out of a decision get Yes and No to start with. */
  function decisionLabel(P, a) {
    if (a.shape !== 'diamond') return '';
    const outs = M.outgoing(P, a.id).map((c) => (c.text || '').trim().toLowerCase());
    if (!outs.length) return 'Yes'; if (outs.length === 1 && outs[0] === 'yes') return 'No'; if (outs.length === 1 && outs[0] === 'no') return 'Yes'; return '';
  }
  function connect(fromEnd, toEnd) {
    const P = page(); const a = fromEnd.id ? M.nodeById(P, fromEnd.id) : null;
    return edit('Add line', () => { const c = M.newConn(fromEnd, toEnd, { route: doc.lineRoute || 'ortho', text: a ? decisionLabel(P, a) : '' }); P.conns.push(c); return c; });
  }
  /* Mind maps and org charts */
  function addChild(id, side) {
    const P = page(); const p = M.nodeById(P, id); if (!p || !M.isTree(p)) return null;
    const org = p.tree === 'org';
    const n = org ? M.newNode('person', { tree: 'org', text: '', w: p.w, h: p.h }) : M.newNode('mind', { tree: 'mind', text: '' });
    n.parent = p.id; const ks = M.kids(P, p.id);
    if (!org && !p.parent) { n.side = side === 'l' ? 'l' : side === 'r' ? 'r' : undefined; if (!n.side) delete n.side; }
    // after the last child (the layouts order children by position)
    if (org) { const root = M.rootOf(P, p); const lr = root.dir === 'LR'; const last = ks.sort((a, b) => (lr ? a.y - b.y : a.x - b.x))[ks.length - 1]; n.x = last ? last.x + (lr ? 0 : 1) : p.x; n.y = last ? last.y + (lr ? 1 : 0) + (lr ? 0 : 1) : p.y + p.h + 40; }
    else { const same = ks.filter((k) => (p.parent ? true : (k.side || 'r') === (n.side || k.side || 'r'))); const last = same.sort((a, b) => a.y - b.y)[same.length - 1]; n.x = p.x + p.w + 40; n.y = last ? last.y + 1 : p.y; }
    const made = edit('Add topic', () => { P.items.push(n); relayoutTree(P, M.rootOf(P, p)); return n; });
    select([made.id]); revealTree(made); return made;
  }
  function addSibling(id) {
    const P = page(); const s = M.nodeById(P, id); if (!s || !M.isTree(s)) return null; if (!s.parent) return addChild(id);
    const p = M.nodeById(P, s.parent); const org = s.tree === 'org';
    const n = org ? M.newNode('person', { tree: 'org', text: '', w: s.w, h: s.h }) : M.newNode('mind', { tree: 'mind', text: '' });
    n.parent = p.id; if (s.side) n.side = s.side;
    if (org) { const root = M.rootOf(P, s); const lr = root.dir === 'LR'; const stacked = p.stack; n.x = s.x + (lr || stacked ? 0 : 0.5); n.y = s.y + (lr || stacked ? 0.5 : 0); }
    else { n.x = s.x; n.y = s.y + 0.5; }
    const made = edit('Add topic', () => { P.items.splice(P.items.indexOf(s) + 1, 0, n); relayoutTree(P, M.rootOf(P, p)); return n; });
    select([made.id]); revealTree(made); return made;
  }
  /** Shows the whole tree when it fits at this zoom, else just the topic. */
  function revealTree(n) {
    const P = page(); const all = M.subtree(P, M.rootOf(P, n).id); const b = M.unionBounds(all.map((id) => M.nodeById(P, id)).filter(Boolean)); const r = editor.el.getBoundingClientRect(); const z = editor.zoom();
    editor.reveal(b.w * z < r.width - 120 && b.h * z < r.height - 120 ? all : [n.id]);
  }
  function treeDrop(id, targetId, at) { // called inside the Move edit
    const P = page(); const n = M.nodeById(P, id); if (!n) return;
    const t = targetId ? M.nodeById(P, targetId) : null;
    if (t && t.tree === n.tree && M.canAdopt(P, n.id, t.id) && t.id !== n.parent) { n.parent = t.id; if (n.tree === 'mind' && !t.parent) n.side = at[0] < t.x + t.w / 2 ? 'l' : 'r'; else delete n.side; n.y = at[1]; n.x = at[0]; }
    else if (n.tree === 'mind') { const p = M.nodeById(P, n.parent); if (p && !p.parent) n.side = at[0] < p.x + p.w / 2 ? 'l' : 'r'; }
    relayoutTree(P, M.rootOf(P, n));
  }
  function navTree(n, key) {
    const P = page(); const org = n.tree === 'org'; const root = M.rootOf(P, n); const lr = org && root.dir === 'LR';
    const kidsOf = (x) => M.kids(P, x.id);
    const sibs = n.parent ? M.kids(P, n.parent).filter((k) => !org && !M.nodeById(P, n.parent).parent ? (k.side || 'r') === (n.side || 'r') : true).sort((a, b) => (org && !lr && !M.nodeById(P, n.parent).stack ? a.x - b.x : a.y - b.y)) : [];
    const i = sibs.indexOf(n); let to = null;
    const outward = (k) => { if (!org && !n.parent) return kidsOf(n).filter((x) => (x.side || 'r') === k)[0]; return kidsOf(n)[0]; };
    if (!org) {
      const side = n.parent ? (n.side || topSide(P, n)) : null;
      if (key === 'ArrowRight') to = !n.parent ? outward('r') : side === 'l' ? M.nodeById(P, n.parent) : kidsOf(n).sort((a, b) => a.y - b.y)[0];
      if (key === 'ArrowLeft') to = !n.parent ? outward('l') : side === 'l' ? kidsOf(n).sort((a, b) => a.y - b.y)[0] : M.nodeById(P, n.parent);
      if (key === 'ArrowUp') to = sibs[i - 1]; if (key === 'ArrowDown') to = sibs[i + 1];
    } else {
      const into = lr ? 'ArrowRight' : 'ArrowDown', back = lr ? 'ArrowLeft' : 'ArrowUp', prev = lr ? 'ArrowUp' : 'ArrowLeft', next = lr ? 'ArrowDown' : 'ArrowRight';
      const stacked = n.parent && M.nodeById(P, n.parent)?.stack;
      if (key === into) to = stacked && !lr ? sibs[i + 1] || null : kidsOf(n).sort((a, b) => (lr ? a.y - b.y : a.x - b.x || a.y - b.y))[0];
      if (key === back) to = stacked && !lr && i > 0 ? sibs[i - 1] : n.parent ? M.nodeById(P, n.parent) : null;
      if (key === prev && !(stacked && !lr)) to = sibs[i - 1]; if (key === next && !(stacked && !lr)) to = sibs[i + 1];
    }
    if (to) { select([to.id]); editor.reveal([to.id]); }
  }
  function topSide(P, n) { let cur = n; let g = 0; while (cur.parent && g++ < 300) { const p = M.nodeById(P, cur.parent); if (!p) break; if (!p.parent) return cur.side || 'r'; cur = p; } return 'r'; }

  /* ---------------- Changing things ---------------- */
  function removeSelection() {
    const P = page(); if (!P || !sel.size) return; const ids = [...sel].filter((id) => !M.nodeById(P, id)?.locked);
    if (!ids.length) { toast('Locked shapes can’t be deleted. Unlock them first.', { kind: 'warn' }); return; }
    const roots = new Set(); for (const id of ids) { const n = M.nodeById(P, id); if (n?.parent) roots.add(M.rootOf(P, n).id); }
    edit('Delete', () => { M.removeItems(P, ids); for (const r of roots) { const root = M.nodeById(P, r); if (root) relayoutTree(P, root); } });
    select([]);
  }
  function duplicate() {
    const P = page(); const ids = [...sel]; if (!ids.length) return;
    const trees = ids.filter((id) => M.nodeById(P, id)?.parent); if (trees.length && trees.length === ids.length) { const n = addSibling(trees[0]); if (n) { const src = M.nodeById(P, trees[0]); edit('Duplicate', () => { n.text = src.text; fitOne(n); }); } return; }
    const all = new Set(ids); for (const id of ids) { const n = M.nodeById(P, id); if (n && isContainer(n)) for (const m of M.containedIn(P, n)) all.add(m.id); if (n && M.isTree(n) && !n.parent) for (const d of M.subtree(P, id)) all.add(d); }
    const out = M.cloneItems(P, [...all].filter((id) => !M.nodeById(P, id)?.parent || all.has(M.nodeById(P, id).parent)), { dx: 30, dy: 30 });
    edit('Duplicate', () => { P.items.push(...out.items); P.conns.push(...out.conns); });
    select([...out.items.map((n) => n.id), ...out.conns.map((c) => c.id)]);
  }
  function copySel(cut = false) {
    const P = page(); const ids = [...sel]; if (!P || !ids.length) return false;
    const all = new Set(ids); for (const id of ids) { const n = M.nodeById(P, id); if (n && isContainer(n)) for (const m of M.containedIn(P, n)) all.add(m.id); if (n && M.isTree(n)) for (const d of M.subtree(P, id)) all.add(d); }
    const c = M.cloneItems(P, [...all]); clip = { items: c.items, conns: c.conns, n: 0 };
    if (cut) removeSelection();
    return true;
  }
  function paste() {
    const P = page(); if (!P || !clip?.items.length && !clip?.conns.length) return;
    clip.n++; const tmp = M.newPage('clip'); tmp.items = structuredClone(clip.items); tmp.conns = structuredClone(clip.conns);
    const out = M.cloneItems(tmp, [...tmp.items.map((n) => n.id), ...tmp.conns.map((c) => c.id)], { dx: 20 * clip.n, dy: 20 * clip.n });
    edit('Paste', () => { P.items.push(...out.items); P.conns.push(...out.conns); });
    select([...out.items.map((n) => n.id), ...out.conns.map((c) => c.id)]); editor.reveal(out.items.map((n) => n.id));
  }
  function arrange(how) {
    const P = page(); const ids = new Set(selNodeIds()); if (!ids.size) return;
    edit('Arrange', () => {
      const moving = P.items.filter((n) => ids.has(n.id)), rest = P.items.filter((n) => !ids.has(n.id));
      if (how === 'front') P.items = [...rest, ...moving]; else if (how === 'back') P.items = [...moving, ...rest];
      else { const step = how === 'forward' ? 1 : -1; const list = P.items.slice(); const order = step > 0 ? [...list.keys()].reverse() : [...list.keys()]; for (const i of order) { if (!ids.has(list[i].id)) continue; const j = i + step; if (j < 0 || j >= list.length || ids.has(list[j].id)) continue; [list[i], list[j]] = [list[j], list[i]]; } P.items = list; }
    });
  }
  function group() { const ns = selNodes().filter((n) => !n.parent); if (ns.length < 2) return; const g = M.uid(); edit('Group', () => { for (const n of ns) n.group = g; }); toast('Grouped. Click any of them to pick up the group; Alt+click picks one.', { ms: 3500 }); }
  function ungroup() { const ns = selNodes().filter((n) => n.group); if (!ns.length) return; edit('Ungroup', () => { for (const n of ns) delete n.group; }); }
  function lockToggle() { const ns = selNodes(); if (!ns.length) return; const all = ns.every((n) => n.locked); edit(all ? 'Unlock' : 'Lock', () => { for (const n of ns) { if (all) delete n.locked; else n.locked = true; } }); }
  function align(how) {
    const ns = selNodes().filter((n) => !n.locked); if (ns.length < 2) return; const b = M.unionBounds(ns);
    edit('Align', () => {
      const ids = new Set(ns.map((n) => n.id)); const mv = (n, x, y) => { const dx = x - n.x, dy = y - n.y; if (dx || dy) M.moveNodes(page(), [n.id, ...(isContainer(n) ? M.containedIn(page(), n).filter((m) => !ids.has(m.id)).map((m) => m.id) : [])], dx, dy); };
      if (how === 'left') ns.forEach((n) => mv(n, b.x, n.y)); if (how === 'right') ns.forEach((n) => mv(n, b.x + b.w - n.w, n.y)); if (how === 'center') ns.forEach((n) => mv(n, b.x + b.w / 2 - n.w / 2, n.y));
      if (how === 'top') ns.forEach((n) => mv(n, n.x, b.y)); if (how === 'bottom') ns.forEach((n) => mv(n, n.x, b.y + b.h - n.h)); if (how === 'middle') ns.forEach((n) => mv(n, n.x, b.y + b.h / 2 - n.h / 2));
      if (how === 'hspace') { const s = ns.slice().sort((a, c) => a.x - c.x); const gap = (b.w - s.reduce((t, n) => t + n.w, 0)) / (s.length - 1); let x = b.x; for (const n of s) { mv(n, x, n.y); x += n.w + gap; } }
      if (how === 'vspace') { const s = ns.slice().sort((a, c) => a.y - c.y); const gap = (b.h - s.reduce((t, n) => t + n.h, 0)) / (s.length - 1); let y = b.y; for (const n of s) { mv(n, n.x, y); y += n.h + gap; } }
      if (how === 'size') { const w = ns[0].w, hh = ns[0].h; for (const n of ns) { const cx = n.x + n.w / 2, cy = n.y + n.h / 2; n.w = w; n.h = hh; n.x = cx - w / 2; n.y = cy - hh / 2; } }
    });
  }
  function changeShape(shape) {
    const ns = selNodes().filter((n) => !M.isTree(n) && !isContainer(n)); if (!ns.length) return;
    edit('Change shape', () => { for (const n of ns) { n.shape = shape; const S = SHAPES[shape]; if (S.role === 'sticky' && !n.tone) n.tone = 'yellow'; if (shape === 'ellipse' && Math.abs(n.w - n.h) < 2) { /* stays a circle */ } fitOne(n); } });
    learn.signal?.('diagrams.shape');
  }
  function addLane(n) { edit('Add lane', () => { n.lanes = [...(n.lanes || []), { name: n.dir === 'v' ? 'Column' : 'Lane' }]; const k = n.lanes.length; if (n.dir === 'v') n.w = Math.round(n.w * k / (k - 1)); else n.h = Math.round(n.h * k / (k - 1)); }); }
  function removeLane(n, i) { if ((n.lanes || []).length <= 1) return; edit('Remove lane', () => { const k = n.lanes.length; n.lanes.splice(i, 1); if (n.dir === 'v') n.w = Math.round(n.w * (k - 1) / k); else n.h = Math.round(n.h * (k - 1) / k); }); }
  async function pickImage(n) {
    const f = (await pickFiles({ accept: 'image/*' }))?.[0]; if (!f) return;
    const rec = await project.assets.add(f, { name: f.name, type: 'image' }); await project.assets.url(rec.id);
    edit(n.img ? 'Replace picture' : 'Add picture', () => { n.img = rec.id; delete n.src; if (n.shape === 'image' && !n.w0) { /* keep the frame size */ } });
    if (n.shape === 'image') { const img = new Image(); img.src = project.assets.urlSync(rec.id); try { await img.decode(); const k = Math.min(320 / img.naturalWidth, 240 / img.naturalHeight, 1); edit('Picture size', () => { n.w = Math.round(img.naturalWidth * k); n.h = Math.round(img.naturalHeight * k); }, { soft: true }); } catch { /* keep size */ } }
  }

  async function setTheme(id) {
    if (!doc || doc.theme === id) return;
    history.checkpoint('Theme', { merge: false }); doc.theme = id; localStorage.setItem('enterprise.diagrams.theme', id); afterChange();
    await ensureFonts(docFonts(doc)); if (doc.theme !== id) return;
    for (const P of doc.pages) refitPage(P);
    editor.invalidate(); afterChange(); learn.signal?.('diagrams.theme');
  }
  function setFlow(v) { if (!doc) return; edit('Direction', () => { page().flow = v; doc.flow = v; }); tidy(); }
  function tidy() {
    const P = page(); if (!P) return; const ids = sel.size > 1 ? selNodeIds() : null; let moved = [];
    edit('Tidy up', () => {
      moved = tidyLayout(P, { dir: flowOf(), ids });
      for (const root of P.items.filter((n) => M.isTree(n) && !n.parent)) relayoutTree(P, root);
    });
    if (!moved.length && !P.items.some((n) => M.isTree(n))) toast(P.items.length < 2 ? 'Add a few shapes and lines first.' : 'Tidy up arranges connected shapes. Connect some shapes with lines first.', { kind: 'warn' });
    editor.fit(); learn.signal?.('diagrams.tidy');
  }

  /* ---------------- Checking ---------------- */
  function check() {
    const P = page(); if (!P) return; const issues = AI.checkPage(P, theme(), measure);
    if (!issues.length) { checkBox.style.display = 'none'; toast('Looks good: no loose ends or overlaps found.', { kind: 'ok' }); return; }
    put(checkBox, h('div.dgw-check-h', icon('stethoscope', 15), h('b', `${plural(issues.length, 'thing')} to look at`), h('span.spacer'), iconBtn('x', 'Close', () => { checkBox.style.display = 'none'; })),
      h('div.dgw-check-list', ...issues.map((it) => h('div.dgw-issue.' + it.level, icon(it.level === 'warn' ? 'triangle-alert' : 'lightbulb', 14), h('span', it.text), h('span.spacer'),
        it.fix === 'tidy' ? button({ label: 'Tidy up', size: 'sm', onClick: () => { tidy(); check(); } }) : null,
        it.fix === 'fit' ? button({ label: 'Make it fit', size: 'sm', onClick: () => { const ids = it.ids; edit('Fit text', () => { for (const id of ids) { const n = M.nodeById(P, id); if (n) fitOne(n, { full: true }); } }); check(); } }) : null,
        it.ids.length ? button({ label: 'Show', size: 'sm', variant: 'ghost', onClick: () => { select(it.ids); editor.reveal(it.ids.filter((id) => M.nodeById(P, id))); } }) : null))));
    checkBox.style.display = ''; learn.signal?.('diagrams.check');
  }

  /* ---------------- Context menus ---------------- */
  function canvasMenu(e, target) {
    const P = page(); const ns = selNodes(); const one = ns.length === 1 ? ns[0] : null;
    let items;
    if (target.kind === 'canvas') {
      items = [{ label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: paste }, '-',
        { label: 'Add a shape here', icon: 'square', submenu: ['rounded', 'rect', 'ellipse', 'diamond', 'terminator', 'parallelogram', 'cylinder', 'document', 'cloud'].map((s) => ({ label: SHAPES[s].name, onClick: () => { const n = placeTool(s, target.at); if (n) editor.editText(n.id, { fresh: true }); } })) },
        { label: 'Add text here', icon: 'type', onClick: () => { const n = placeTool('text', target.at); if (n) editor.editText(n.id, { fresh: true }); } },
        { label: 'Add a sticky note here', icon: 'sticky-note', onClick: () => { const n = placeTool('sticky', target.at); if (n) editor.editText(n.id, { fresh: true }); } }, '-',
        { label: 'Select all', shortcut: 'Ctrl+A', disabled: !P.items.length, onClick: () => select([...P.items, ...P.conns].map((x) => x.id)) },
        { label: 'Tidy up', icon: 'wand-sparkles', disabled: P.items.length < 2, onClick: tidy }, { label: 'Fit to window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => editor.fit() },
        { label: 'Theme', icon: 'palette', submenu: THEMES.map((T) => ({ label: T.name, checked: doc.theme === T.id, onClick: () => setTheme(T.id) })) },
        { label: 'Check for problems', icon: 'stethoscope', disabled: !P.items.length, onClick: check }];
    } else if (target.kind === 'conn') {
      const c = M.connById(P, target.id);
      items = [{ label: c?.text ? 'Edit label' : 'Add a label', icon: 'type', onClick: () => editor.editConnLabel(target.id) },
        { label: 'Line', icon: 'spline', submenu: [['ortho', 'Elbow'], ['straight', 'Straight'], ['curve', 'Curved']].map(([v, l]) => ({ label: l, checked: c?.route === v, onClick: () => edit('Line route', () => { for (const x of selConns()) { x.route = v; delete x.pts; } }) })) },
        { label: 'Swap the ends', icon: 'arrow-left-right', onClick: () => edit('Swap ends', () => { for (const x of selConns()) { const a = x.from; x.from = x.to; x.to = a; const s = x.start; x.start = x.end; x.end = s; if (x.pts) x.pts.reverse(); } }) },
        { label: 'Reset the route', icon: 'rotate-ccw', disabled: !selConns().some((x) => x.pts), onClick: () => edit('Reset route', () => { for (const x of selConns()) delete x.pts; }) }, '-',
        { label: 'Delete', icon: 'trash-2', shortcut: 'Del', danger: true, onClick: removeSelection }];
    } else {
      const tree = one && M.isTree(one);
      items = [
        one ? { label: 'Edit text', icon: 'type', shortcut: 'F2', onClick: () => editor.editText(one.id) } : null,
        tree ? { label: one.tree === 'mind' ? 'Add topic under it' : 'Add a report', icon: 'corner-down-right', shortcut: 'Tab', onClick: () => E.addChildAndEdit(one.id) } : null,
        tree && one.parent ? { label: 'Add topic next to it', icon: 'plus', shortcut: 'Enter', onClick: () => E.addSiblingAndEdit(one.id) } : null,
        one && (tree || (P.conns.length && !isContainer(one))) ? { label: tree && one.tree === 'mind' ? 'Suggest topics' : 'Suggest what comes next', icon: 'sparkles', onClick: () => suggest(one.id) } : null, '-',
        { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', onClick: () => copySel(true) }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: () => copySel() },
        { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: paste }, { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', onClick: duplicate }, '-',
        !tree && one && !isContainer(one) ? { label: 'Change shape', icon: 'shapes', submenu: ['rect', 'rounded', 'ellipse', 'diamond', 'terminator', 'parallelogram', 'hexagon', 'cylinder', 'document', 'cloud', 'note', 'sticky'].map((s) => ({ label: SHAPES[s].name, checked: one.shape === s, onClick: () => changeShape(s) })) } : null,
        { label: 'Color', icon: 'palette', submenu: [{ label: 'No color', onClick: () => edit('Color', () => { for (const n of selNodes()) { delete n.tone; delete n.fill; } }) }, ...TONES.map(([k, name]) => ({ label: name, onClick: () => edit('Color', () => { for (const n of selNodes()) { n.tone = k; delete n.fill; } }) }))] },
        { label: 'Order', icon: 'layers', submenu: [{ label: 'Bring to front', shortcut: 'Ctrl+Shift+]', onClick: () => arrange('front') }, { label: 'Bring forward', shortcut: 'Ctrl+]', onClick: () => arrange('forward') }, { label: 'Send backward', shortcut: 'Ctrl+[', onClick: () => arrange('backward') }, { label: 'Send to back', shortcut: 'Ctrl+Shift+[', onClick: () => arrange('back') }] },
        ns.length > 1 ? { label: 'Group', icon: 'group', shortcut: 'Ctrl+G', onClick: group } : null, ns.some((n) => n.group) ? { label: 'Ungroup', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', onClick: ungroup } : null,
        { label: ns.every((n) => n.locked) ? 'Unlock' : 'Lock', icon: ns.every((n) => n.locked) ? 'lock-open' : 'lock', shortcut: 'Ctrl+Shift+L', onClick: lockToggle },
        ns.length > 1 ? { label: 'Tidy up these', icon: 'wand-sparkles', onClick: tidy } : null,
        { label: 'Select connected', icon: 'git-branch', disabled: !one, onClick: () => one && select(connectedTo(one.id)) },
        { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection }, '-',
        { label: 'Delete', icon: 'trash-2', shortcut: 'Del', danger: true, onClick: removeSelection }];
    }
    contextMenu(e, items.filter((x, i, a) => x && !(x === '-' && (i === 0 || a[i - 1] === '-' || !a[i - 1]))), { minWidth: 230 });
  }
  const selConns = () => [...sel].map((id) => M.connById(page(), id)).filter(Boolean);
  function connectedTo(id) { const P = page(); const out = new Set([id]); const q = [id]; while (q.length) { const x = q.shift(); for (const c of M.connsOf(P, x)) { out.add(c.id); for (const y of [c.from.id, c.to.id]) if (y && !out.has(y)) { out.add(y); q.push(y); } } } return [...out]; }

  /* ---------------- Pages ---------------- */
  function renderPages() {
    if (!doc) return;
    put(pagesBar, ...doc.pages.map((pg, i) => {
      const b = h('button.dgw-page' + (i === doc.pi ? '.on' : ''), { type: 'button', onclick: () => goPage(i), ondblclick: () => renamePage(i), oncontextmenu: (e) => contextMenu(e, [
        { label: 'Rename…', icon: 'pencil', onClick: () => renamePage(i) }, { label: 'Duplicate', icon: 'copy', onClick: () => duplicatePage(i) },
        { label: 'Move left', icon: 'arrow-left', disabled: i === 0, onClick: () => movePage(i, -1) }, { label: 'Move right', icon: 'arrow-right', disabled: i === doc.pages.length - 1, onClick: () => movePage(i, 1) }, '-',
        { label: 'Delete page', icon: 'trash-2', danger: true, disabled: doc.pages.length < 2, onClick: () => deletePage(i) }]) }, pg.name);
      return b;
    }), iconBtn('plus', 'Add a page', () => addPage()), h('span.spacer'), h('span.dgw-hint', sel.size ? `${plural(sel.size, 'item')} selected` : ''));
  }
  function goPage(i) { if (!doc || i === doc.pi) return; if (editor.editing) editor.commitText(); doc.pi = i; touch(); sel.clear(); editor.pageChanged(); renderAll(); checkBox.style.display = 'none'; }
  function addPage(pg) { const p = pg || M.newPage(`Page ${doc.pages.length + 1}`); edit('Add page', () => { doc.pages.splice(doc.pi + 1, 0, p); doc.pi += 1; }); sel.clear(); editor.pageChanged(); renderAll(); return p; }
  async function renamePage(i) { const v = await ask({ title: 'Rename page', value: doc.pages[i].name }); if (v?.trim()) edit('Rename page', () => { doc.pages[i].name = v.trim(); }); }
  function duplicatePage(i) { const src = doc.pages[i]; const c = M.cloneItems(src, [...src.items.map((n) => n.id), ...src.conns.map((x) => x.id)]); const p = M.newPage(src.name + ' (copy)'); p.items = c.items; p.conns = c.conns; edit('Duplicate page', () => { doc.pages.splice(i + 1, 0, p); doc.pi = i + 1; }); editor.pageChanged(); renderAll(); }
  function movePage(i, d) { const j = i + d; if (j < 0 || j >= doc.pages.length) return; edit('Move page', () => { const [p] = doc.pages.splice(i, 1); doc.pages.splice(j, 0, p); doc.pi = j; }); editor.pageChanged(); renderAll(); }
  async function deletePage(i) { if (doc.pages.length < 2) return; const pg = doc.pages[i]; if (pg.items.length && !(await confirmDialog({ title: `Delete “${pg.name}”?`, message: `${plural(pg.items.length, 'shape')} go with it. You can undo this.`, okLabel: 'Delete page', danger: true }))) return; edit('Delete page', () => { doc.pages.splice(i, 1); doc.pi = Math.min(doc.pi, doc.pages.length - 1); }); sel.clear(); editor.pageChanged(); renderAll(); }

  /* ---------------- Diagrams (documents) ---------------- */
  function persistActive(id) { if (st.active !== id) { st.active = id; project.touch('diagrams'); } }
  async function openDoc(id) {
    const d = st.docs.find((x) => x.id === id); if (!d) { showStart(); return; }
    if (editor.editing) editor.commitText();
    doc = M.normalizeDoc(d); persistActive(d.id); sel.clear(); history.clear(); tool = 'select'; checkBox.style.display = 'none';
    start.style.display = 'none'; work.style.display = '';
    editor.pageChanged(); renderAll(); warmImages();
    if (docUsesIcons(doc)) loadIcons();
    ensureFonts(docFonts(doc)).then((fresh) => { if (fresh && doc?.id === id) editor.invalidate(); });
    setTimeout(() => editor.el.focus({ preventScroll: true }), 30);
  }
  const docUsesIcons = (d) => d.pages.some((pg) => pg.items.some((n) => n.shape === 'icon'));
  function showStart() {
    if (editor.editing) editor.commitText();
    doc = null; sel.clear(); history.clear(); persistActive(null); checkBox.style.display = 'none';
    work.style.display = 'none'; start.style.display = ''; drawStart();
  }
  function addDoc(d) { st.docs.unshift(d); project.touch('diagrams'); openDoc(d.id); return d; }
  async function newFromTemplate(t, { title } = {}) {
    const themeId = lastTheme(); await ensureFonts([themeById(themeId).font]);
    const r = buildTemplate(t, { theme: themeId, measure });
    const d = M.newDoc(title || (t.id === 'blank' ? 'Untitled diagram' : t.name), { theme: themeId, flow: r.flow || 'TB', pages: r.pages.map((p, i) => ({ ...p, flow: p.flow || r.flow || 'TB', name: `Page ${i + 1}` })) });
    addDoc(d); if (t.id !== 'blank') toast(`“${t.name}” is ready. The words are examples: double-click to change them.`, { ms: 4500 });
    if (r.pages.some((pg) => pg.items.some((n) => n.shape === 'icon'))) loadIcons();
    learn.signal?.('diagrams.template'); return d;
  }
  function cloneDoc(d) { const c = structuredClone(d); c.id = M.uid(); c.title = d.title + ' (copy)'; c.created = c.updated = Date.now(); for (const pg of c.pages) { const old = pg.id; pg.id = M.uid(); if (st.views?.[old]) (st.views ||= {})[pg.id] = { ...st.views[old] }; } return c; }
  async function deleteDoc(d) {
    if (!d) return; const ok = await confirmDialog({ title: `Delete “${d.title}”?`, message: 'The diagram and all its pages are deleted.', okLabel: 'Delete diagram', danger: true }); if (!ok) return;
    const i = st.docs.indexOf(d); st.docs.splice(i, 1); project.touch('diagrams'); if (doc === d) showStart(); else drawStart();
    toast(`Deleted “${d.title}”.`, { action: { label: 'Undo', onClick: () => { st.docs.splice(i, 0, d); project.touch('diagrams'); openDoc(d.id); } } });
  }

  /* ---------------- Start screen ---------------- */
  const thumbs = new Map();
  function thumbSVG(d) {
    const c = thumbs.get(d.id); if (c && c.u === d.updated) return c.svg;
    const pg = d.pages[0]; const T = themeById(d.theme);
    let svg = ''; try { svg = pg.items.length ? standaloneSVG(pg, T, { routes: computeRoutes(pg), measure, icons: ICONS || {}, imageUrl, margin: 24 }) : ''; } catch { svg = ''; }
    thumbs.set(d.id, { u: d.updated, svg }); return svg;
  }
  const tplThumbs = new Map();
  function tplThumb(t) {
    if (tplThumbs.has(t.id)) return tplThumbs.get(t.id);
    let svg = ''; try { const r = buildTemplate(t, { theme: 'clean', measure }); const pg = r.pages[0]; svg = pg.items.length ? standaloneSVG(pg, themeById('clean'), { routes: computeRoutes(pg), measure, icons: ICONS || {}, margin: 30 }) : ''; } catch (e) { console.warn('template', t.id, e); }
    if (ICONS || !t.build.toString().includes('icon')) tplThumbs.set(t.id, svg); return svg;
  }
  function drawStart() {
    const inp = h('input.dgs-ask-in', { placeholder: 'Describe a diagram, like “how a support request is handled”', spellcheck: true });
    const go = () => { const v = inp.value.trim(); if (v) drawFromText(v); else inp.focus(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    const card = (d) => h('button.dgs-doc', { type: 'button', onclick: () => openDoc(d.id), oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', icon: 'workflow', onClick: () => openDoc(d.id) },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename diagram', value: d.title }); if (v?.trim()) { d.title = v.trim(); d.updated = Date.now(); project.touch('diagrams'); drawStart(); } } },
      { label: 'Make a copy', icon: 'copy', onClick: () => { st.docs.unshift(cloneDoc(d)); project.touch('diagrams'); drawStart(); } }, '-',
      { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deleteDoc(d) }]) },
    h('div.dgs-thumb', { style: { background: themeById(d.theme).bg } }, svgEl(thumbSVG(d) || '', 'dgs-svg')), h('div.dgs-doc-meta', h('b', d.title), h('span.dim', `${plural(d.pages.length, 'page')} · ${fmtDate(d.updated)}`)));
    const tpl = (t) => h('button.dgs-tpl', { type: 'button', onclick: () => newFromTemplate(t), title: t.desc },
      h('div.dgs-thumb', t.id === 'blank' ? h('div.dgs-blank', icon('plus', 26)) : svgEl(tplThumb(t), 'dgs-svg')), h('div.dgs-doc-meta', h('b', t.name), h('span.dim', t.desc)));
    put(start, h('div.dgs-in',
      h('div.dgs-hero', h('div.dgs-logo', icon('workflow', 26)), h('div', h('h1', 'Enterprise Diagrams'), h('p', 'Flowcharts, mind maps, org charts, network and database diagrams, swimlanes and wireframes.'))),
      h('div.dgs-ask', icon('wand-sparkles', 18), inp, button({ label: 'Draw it', icon: 'sparkles', variant: 'primary', onClick: go })),
      h('div.dgs-chips', ...EXAMPLES.map((x) => h('button.dgs-chip', { type: 'button', onclick: () => drawFromText(x) }, x))),
      h('div.dgs-hint', ai.hasAny('chat') ? 'Your AI model draws a first version. You change anything you like.' : 'Built-in diagrams for many everyday processes (no AI model needed). Add a model in Settings to have AI draw exactly what you describe.'),
      st.docs.length ? h('div.dgs-sec', h('div.dgs-sech', h('h2', 'Your diagrams')), h('div.dgs-docs', ...st.docs.map(card))) : null,
      h('div.dgs-sec', h('div.dgs-sech', h('h2', 'Start from a template'), h('span.spacer'),
        button({ label: 'Open a file', icon: 'folder-open', size: 'sm', variant: 'ghost', title: 'draw.io (.drawio), Mermaid (.mmd), an outline (.md, .txt) or an org chart spreadsheet (.csv)', onClick: () => importFile() }),
        button({ label: 'Paste text', icon: 'clipboard-paste', size: 'sm', variant: 'ghost', title: 'Mermaid code, an outline or a list of steps', onClick: () => pasteDialog() })),
      h('div.dgs-tpls', ...TEMPLATES.map(tpl)))));
    if (!ICONS && TEMPLATES.some((t) => t.id === 'network')) loadIcons().then(() => { if (!doc) { tplThumbs.clear(); thumbs.clear(); drawStart(); } });
  }

  /* ---------------- Making diagrams from text ---------------- */
  /** Builds a diagram from Mermaid, an outline, steps or an org chart table. Returns pages and a direction. */
  async function buildFromText(text, { kind = IO.sniff(text), title } = {}) {
    const themeId = doc?.theme || lastTheme(); await ensureFonts([themeById(themeId).font]);
    const opts = { theme: themeId, measure };
    if (kind === 'drawio') { const pages = await IO.parseDrawio(text); await absorbImages(pages); return { pages, flow: 'TB', kind }; }
    if (kind === 'mermaid' || kind === 'steps') {
      const g = IO.parseMermaidFlow(kind === 'steps' ? IO.stepsToMermaid(text) : text); if (!g.nodes.length) throw new Error('No shapes were found in that text.');
      const r = IO.buildFlow(g, opts); return { pages: [r.page], flow: r.dir, kind, warnings: g.warnings };
    }
    if (kind === 'mindmap' || kind === 'outline') { const tree = kind === 'mindmap' ? IO.parseMermaidMind(text) : IO.parseOutline(text, { title }); const page = M.newPage(); IO.buildTree(tree, { ...opts, page }); return { pages: [page], flow: 'TB', kind }; }
    if (kind === 'org') { const forest = IO.parseOrgCSV(text); if (!forest.length) throw new Error('No people were found. The first row should name the columns, like Name, Title, Manager.'); return { pages: [IO.buildOrg(forest, opts).page], flow: 'TB', kind }; }
    throw new Error('That text isn’t a diagram Enterprise can read. Try Mermaid code, an indented outline or a list of steps.');
  }
  /** Pictures inside imported files become project assets (so diagrams stay small). */
  async function absorbImages(pages) {
    for (const pg of pages) for (const n of pg.items) if (typeof n.src === 'string' && n.src.startsWith('data:')) {
      try { const b = await (await fetch(n.src)).blob(); const rec = await project.assets.add(b, { name: 'Diagram picture', type: 'image', internal: true }); n.img = rec.id; delete n.src; } catch { /* keep the data URL */ }
    }
  }
  /** Puts built pages into the open diagram (on a new page) or a new diagram. */
  function adopt(r, { title, asNew = !doc }) {
    if (asNew) { const themeId = lastTheme(); const d = M.newDoc(title || 'Untitled diagram', { theme: doc?.theme || themeId, flow: r.flow || 'TB', pages: r.pages.map((p, i) => ({ ...p, flow: p.flow || r.flow || 'TB', name: p.name && p.name !== 'Page 1' ? p.name : `Page ${i + 1}` })) }); addDoc(d); }
    else { const P = page(); if (!P.items.length) { edit('Add diagram', () => { const src = r.pages[0]; P.items.push(...src.items); P.conns.push(...src.conns); if (r.flow) P.flow = r.flow; for (const extra of r.pages.slice(1)) doc.pages.push({ ...extra, flow: extra.flow || r.flow || 'TB' }); }); editor.pageChanged(); renderAll(); }
      else { for (const [i, p] of r.pages.entries()) { p.name = (title || 'Diagram') + (r.pages.length > 1 ? ` ${i + 1}` : ''); p.flow = p.flow || r.flow || 'TB'; } edit('Add diagram', () => { doc.pages.splice(doc.pi + 1, 0, ...r.pages); doc.pi += 1; }); sel.clear(); editor.pageChanged(); renderAll(); } }
    if (r.pages.some((pg) => pg.items.some((n) => n.shape === 'icon'))) loadIcons();
    setTimeout(() => editor.fit(), 40); warmImages();
  }
  async function drawFromText(text, { asNew = !doc } = {}) {
    const kind = AI.intentOf(text); let built = null, by = 'local', note = '', title = '';
    if (ai.hasAny('chat')) {
      const pr = progress({ title: 'Drawing your diagram…' });
      try {
        const out = await ai.complete(AI.drawPrompt(text, kind, learn.pref('diagrams.detail', 'balanced')), { temperature: 0.3, maxTokens: 1600, signal: pr.signal }); if (pr.cancelled) return;
        const code = AI.extractCode(out, kind === 'org' ? 'csv' : 'mermaid');
        try { built = await buildFromText(code, { kind: kind === 'org' ? 'org' : IO.sniff(code) === 'mindmap' ? 'mindmap' : 'mermaid' }); by = 'ai'; } catch { built = null; note = 'The AI’s answer couldn’t be read, so this is a built-in diagram.'; }
      } catch (e) { if (pr.cancelled) return; note = `The AI model didn’t answer (${String(e?.message || e).slice(0, 100)}), so this is a built-in diagram.`; }
      finally { pr.close(); }
    }
    let matched = by === 'ai';
    if (!built) {
      const loc = AI.localDiagram(text); matched = loc.matched; title = loc.title;
      if (loc.kind === 'flow') built = await buildFromText(loc.mermaid, { kind: 'mermaid' });
      else if (loc.kind === 'org') built = await buildFromText(loc.csv, { kind: 'org' });
      else { const page = M.newPage(); IO.buildTree(loc.tree, { theme: doc?.theme || lastTheme(), measure, page }); built = { pages: [page], flow: 'TB' }; }
    }
    title = title || cap(text.replace(/^(mind ?map|org chart|flowchart)\s*[:\-–]\s*/i, '').slice(0, 60));
    adopt(built, { title, asNew });
    const msg = by === 'ai' ? 'Drawn by your AI model. Check it and change anything you like.' : matched ? `A built-in diagram for “${title}”. Change anything you like.${note ? ' ' + note : ''}` : `A starting point to build on.${note ? ' ' + note : ' Add an AI model in Settings to have it drawn for exactly what you describe.'}`;
    toast(msg, { kind: 'ok', ms: 6000, action: asNew ? null : { label: 'Undo', onClick: () => history.undo() } });
    learn.signal?.('diagrams.draw');
  }
  function describeDialog() {
    const inp = h('textarea.dgd-in', { rows: 3, placeholder: 'For example “how a refund request is handled”, “mind map of our marketing ideas” or “org chart: Sam leads design and sales”' });
    const m = modal({ title: 'Draw a diagram', icon: 'wand-sparkles', width: 560, body: h('div.dgd', h('div.muted', 'Describe the process, idea or team. A first version is drawn for you to change.'), inp, h('div.dim', ai.hasAny('chat') ? 'Uses your AI model.' : 'Without an AI model, built-in diagrams are used for common processes.')),
      actions: [{ label: 'Cancel' }, doc ? { label: 'Draw on a new page', onClick: () => { const v = inp.value.trim(); if (!v) return false; drawFromText(v, { asNew: false }); return true; } } : null, { label: doc ? 'New diagram' : 'Draw it', primary: true, icon: 'sparkles', onClick: () => { const v = inp.value.trim(); if (!v) return false; drawFromText(v, { asNew: true }); return true; } }].filter(Boolean) });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && inp.value.trim()) { e.preventDefault(); const v = inp.value.trim(); m.close(); drawFromText(v, { asNew: !doc }); } });
    setTimeout(() => inp.focus(), 30);
  }
  function pasteDialog() {
    const ta = h('textarea.dgd-in.mono', { rows: 12, placeholder: 'flowchart TD\n  A[Start] --> B{Ready?}\n  B -->|Yes| C[Go]\n  B -->|No| A\n\nor an indented outline, or one step per line' });
    const what = h('div.dim', 'Paste Mermaid code (flowchart or mindmap), an indented outline (becomes a mind map), a list of steps (becomes a flowchart) or an org chart table (Name, Title, Manager).');
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    ta.addEventListener('input', debounce(() => { const k = IO.sniff(ta.value); what.textContent = { mermaid: 'Looks like a Mermaid flowchart.', mindmap: 'Looks like a Mermaid mind map.', outline: 'Looks like an outline: it becomes a mind map.', steps: 'Looks like a list of steps: it becomes a flowchart. Lines ending in ? become decisions.', org: 'Looks like an org chart table.', drawio: 'Looks like a draw.io diagram.' }[k] || 'Paste Mermaid code, an outline, steps or an org chart table.'; }, 150));
    modal({ title: 'Make a diagram from text', icon: 'clipboard-paste', width: 600, body: h('div.dgd', ta, what), actions: [{ label: 'Cancel' }, { label: 'Make diagram', primary: true, onClick: async () => {
      const v = ta.value.trim(); if (!v) return false;
      try { const r = await buildFromText(v); adopt(r, { title: r.kind === 'mindmap' || r.kind === 'outline' ? 'Mind map' : 'Diagram', asNew: !doc }); if (r.warnings?.length) toast(`Made it, with ${plural(r.warnings.length, 'part')} skipped: ${r.warnings[0]}`, { kind: 'warn', ms: 6000 }); }
      catch (e) { toast(e.message || String(e), { kind: 'error', ms: 6000 }); return false; }
      return true;
    } }] });
    setTimeout(() => ta.focus(), 30);
  }
  async function importFile(files) {
    const fs = files || await pickFiles({ accept: FILE_ACCEPT, multiple: false }); const f = fs?.[0]; if (!f) return false;
    const text = await f.text(); const base = f.name.replace(/\.[^.]+$/, '') || 'Imported diagram';
    let kind = IO.sniff(text); if (/\.(drawio|xml)$/i.test(f.name) && kind !== 'drawio' && /<mxGraphModel|<mxfile/.test(text)) kind = 'drawio';
    if (/\.csv$|\.tsv$/i.test(f.name) && kind !== 'org') { toast('That spreadsheet doesn’t look like an org chart. It needs columns like Name, Title and Manager.', { kind: 'warn', ms: 6000 }); return true; }
    try { const r = await buildFromText(text, { kind, title: cap(base) }); adopt(r, { title: cap(base), asNew: true }); toast(`Opened “${f.name}”.`, { kind: 'ok' }); }
    catch (e) { toast(`Couldn’t open “${f.name}”: ${e.message || e}`, { kind: 'error', ms: 7000 }); }
    return true;
  }

  /* ---------------- AI helpers (they suggest; you choose) ---------------- */
  const aiMenu = () => [
    { label: 'Draw a diagram from a description…', icon: 'wand-sparkles', onClick: describeDialog },
    { label: 'Make a diagram from text or Mermaid…', icon: 'clipboard-paste', onClick: pasteDialog },
    { label: 'Explain this diagram', icon: 'message-square-text', disabled: !page()?.items.length, onClick: explain },
    { label: 'Check for problems', icon: 'stethoscope', disabled: !page()?.items.length, onClick: check },
    { label: sel.size === 1 && selNodes()[0]?.tree === 'mind' ? 'Suggest topics for the selected topic' : 'Suggest what comes after the selected shape', icon: 'sparkles', disabled: selNodes().length !== 1, onClick: () => suggest(selNodes()[0].id) }];
  async function explain() {
    const P = page(); if (!P) return; let md = AI.explainLocal(P); let by = 'Walk-through made from the diagram (no AI needed).';
    if (ai.hasAny('chat')) {
      const pr = progress({ title: 'Reading the diagram…' });
      try { const out = (await ai.complete(AI.explainPrompt(P), { temperature: 0.3, maxTokens: 600, signal: pr.signal })).trim(); if (out.length > 30) { md = out; by = 'Explained by your AI model. Check it before sharing.'; } } catch { /* keep the built-in walk-through */ } finally { pr.close(); }
    }
    modal({ title: 'What this diagram shows', icon: 'message-square-text', width: 600, body: h('div.dgx', h('div.dim', by), h('div.dgx-md', renderMarkdown(md))), actions: [
      { label: 'Copy', icon: 'copy', onClick: () => { copyText(md); toast('Copied.'); return false; } },
      { label: 'Open in Writings', icon: 'feather', onClick: () => shell.send('writings', { kind: 'markdown', markdown: `# ${doc.title}\n\n${md}`, title: doc.title }) }, { label: 'Close', primary: true }] });
    learn.signal?.('diagrams.explain');
  }
  async function suggest(id) {
    const P = page(); const n = M.nodeById(P, id); if (!n) return; const mind = n.tree === 'mind';
    if (n.tree === 'org') { E.addChildAndEdit(id); return; }
    let items = null; let by = mind ? 'Built-in ideas.' : 'Built-in suggestions.';
    if (ai.hasAny('chat')) {
      const pr = progress({ title: 'Thinking…' });
      try { items = AI.parseList(await ai.complete(AI.suggestPrompt(P, n, mind ? 'mind' : 'flow'), { temperature: 0.6, maxTokens: 300, signal: pr.signal })); if (items?.length) by = 'Suggested by your AI model.'; } catch { items = null; } finally { pr.close(); }
    }
    if (!items?.length) items = mind ? AI.localIdeas(P, n) : n.shape === 'diamond' ? [{ label: 'Yes', step: 'Next step' }, { label: 'No', step: 'Another step' }] : ['Next step'];
    const rows = items.map((x) => (typeof x === 'string' ? { text: x, label: '', on: true } : { text: String(x.step || x.text || ''), label: String(x.label || ''), on: true })).filter((r) => r.text.trim());
    const body = h('div.dgx', h('div.dim', `${by} Untick or edit anything; nothing is added until you click Add.`), h('div.dgx-list', ...rows.map((r) => {
      const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => { r.on = cb.checked; });
      const inp = h('input.dgx-in', { value: r.text }); inp.addEventListener('input', () => { r.text = inp.value; }); inp.addEventListener('keydown', (e) => e.stopPropagation());
      return h('label.dgx-row', cb, r.label ? h('span.dgx-lbl', r.label) : null, inp);
    })));
    modal({ title: mind ? `Ideas for “${M.label(n)}”` : `After “${M.label(n)}”`, icon: 'sparkles', width: 480, body, actions: [{ label: 'Cancel' }, { label: 'Add', primary: true, onClick: () => {
      const add = rows.filter((r) => r.on && r.text.trim()); if (!add.length) return true;
      if (mind) { edit('Add topics', () => { for (const r of add) { const k = M.newNode('mind', { tree: 'mind', text: r.text.trim(), parent: n.id }); const ks = M.kids(P, n.id); k.y = (ks.length ? Math.max(...ks.map((x) => x.y)) : n.y) + 1; k.x = n.x + n.w + 40; P.items.push(k); fitNode(k, theme(), measure, { depth: M.depthOf(P, n) + 1 }); } relayoutTree(P, M.rootOf(P, n)); }); }
      else {
        const made = []; edit('Add steps', () => {
          const d = flowOf() === 'LR' ? 'e' : 's'; let k = 0;
          for (const r of add) {
            const s = makeNode('rounded', { text: r.text.trim(), r: 10 }); const [cx, cy] = M.center(n); const off = (k - (add.length - 1) / 2) * (s.w + 40);
            if (d === 's') centerAt(s, [cx + off, n.y + n.h + 70 + s.h / 2]); else centerAt(s, [n.x + n.w + 90 + s.w / 2, cy + off * (s.h / s.w)]);
            P.items.push(s); P.conns.push(M.newConn({ id: n.id, side: 'auto' }, { id: s.id, side: 'auto' }, { route: doc.lineRoute || 'ortho', text: r.label })); made.push(s.id); k++;
          }
        });
        select(made); editor.reveal(made);
      }
      learn.signal?.('diagrams.suggest'); return true;
    } }] });
  }

  /* ---------------- Exporting ---------------- */
  const exportMenu = () => [
    { header: 'Picture' }, { label: 'PNG image', icon: 'file-image', onClick: () => exportAs('png') }, { label: 'PNG with transparent background', icon: 'file-image', onClick: () => exportAs('png', { transparent: true }) },
    { label: 'JPG image', icon: 'file-image', onClick: () => exportAs('jpg') }, { label: 'SVG (sharp at any size)', icon: 'file-code', onClick: () => exportAs('svg') }, { label: 'PDF (every page)', icon: 'file-text', onClick: () => exportAs('pdf') },
    { header: 'Diagram file' }, { label: 'draw.io file (.drawio)', icon: 'file-down', onClick: () => exportAs('drawio') }, { label: 'Mermaid text (.mmd)', icon: 'file-code', onClick: () => exportAs('mermaid') },
    { label: 'Copy as Mermaid text', icon: 'copy', onClick: () => { copyText(IO.toMermaid(page(), { dir: flowOf(), theme: doc.theme })); toast('Copied Mermaid text. Paste it into a document, a wiki or a chat.'); } },
    { header: 'Send to' }, ...sendTargets().map((s) => ({ label: s.label, icon: 'send', onClick: s.run }))];
  async function exportSVG(pg, { scale = 1, transparent = false, only = null } = {}) {
    const T = themeById(doc.theme); if (pg.items.some((n) => n.shape === 'icon')) await loadIcons();
    await ensureFonts(docFonts(doc));
    const fams = [...new Set([T.font, ...pg.items.map((n) => n.font).filter(Boolean)])];
    const css = await embeddedFontCSS(fams);
    const urls = new Map(); for (const n of pg.items) if (n.img && !urls.has(n.img)) { const b = await project.assets.blob(n.img); if (b) urls.set(n.img, await blobToDataURL(b)); }
    return standaloneSVG(pg, T, { routes: computeRoutes(pg), measure, icons: ICONS || {}, imageUrl: (id) => urls.get(id), only, background: !transparent, fontCSS: css, scale });
  }
  async function pngBlob(pg, { scale = 2, transparent = false, type = 'png', only = null } = {}) {
    const svg = await exportSVG(pg, { scale, transparent, only }); const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image(); img.src = url; await img.decode(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const W = img.naturalWidth, H = img.naturalHeight; if (W * H > 16384 * 16384 / 4) throw new Error('This page is too big to save as a picture. Try SVG or PDF.');
      const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); if (type === 'jpg') { x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H); } x.drawImage(img, 0, 0);
      return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the picture.'))), type === 'jpg' ? 'image/jpeg' : 'image/png', 0.92));
    } finally { URL.revokeObjectURL(url); }
  }
  async function exportAs(kind, opts = {}) {
    if (!doc) return; const P = page(); const name = safeName(doc.title) + (doc.pages.length > 1 && kind !== 'pdf' && kind !== 'drawio' ? ` - ${safeName(P.name)}` : '');
    if (!P.items.length && kind !== 'drawio') { toast('This page is empty.', { kind: 'warn' }); return; }
    try {
      if (kind === 'png' || kind === 'jpg') { const b = await pngBlob(P, { scale: 2, transparent: !!opts.transparent, type: kind }); await platform.download(b, `${name}.${kind}`); }
      else if (kind === 'svg') { await platform.download(new Blob([await exportSVG(P)], { type: 'image/svg+xml' }), `${name}.svg`); }
      else if (kind === 'pdf') {
        const svgs = []; for (const pg of doc.pages) if (pg.items.length) svgs.push(await exportSVG(pg));
        const sizes = svgs.map((s) => { const m = /width="(\d+)" height="(\d+)"/.exec(s); return [+m[1], +m[2]]; }); const W = Math.max(...sizes.map((s) => s[0])), H = Math.max(...sizes.map((s) => s[1]));
        const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${W}px ${H}px; margin: 0; } html, body { margin: 0; padding: 0; } .pg { width: ${W}px; height: ${H}px; display: flex; align-items: center; justify-content: center; break-after: page; overflow: hidden; background: ${themeById(doc.theme).bg}; } .pg:last-child { break-after: auto; } svg { display: block; }</style></head><body>${svgs.map((s) => `<div class="pg">${s}</div>`).join('')}</body></html>`;
        await platform.savePDF(html, `${safeName(doc.title)}.pdf`, { pageSize: { width: W / 96, height: H / 96 } });
      } else if (kind === 'drawio') await platform.download(new Blob([IO.toDrawio(doc)], { type: 'application/xml' }), `${safeName(doc.title)}.drawio`);
      else if (kind === 'mermaid') await platform.download(new Blob([IO.toMermaid(P, { dir: flowOf(), theme: doc.theme }) + '\n'], { type: 'text/plain' }), `${name}.mmd`);
      learn.signal?.('diagrams.export');
    } catch (e) { toast(`Couldn’t export: ${e.message || e}`, { kind: 'error', ms: 6000 }); }
  }
  const sendTargets = () => (doc && page()?.items.length ? [
    { app: 'presents', label: 'Put this diagram on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await pngBlob(page(), { scale: 2 }) }) },
    { app: 'writings', label: 'Put this diagram in a document', run: async () => shell.send('writings', { kind: 'image', blob: await pngBlob(page(), { scale: 2 }) }) },
    { app: 'design', label: 'Use this diagram in a design', run: async () => shell.send('design', { kind: 'image', blob: await pngBlob(page(), { scale: 2, transparent: true }), name: doc.title }) },
    { app: 'photo', label: 'Edit this diagram as a picture in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await pngBlob(page(), { scale: 2 }), name: doc.title }) },
  ] : []);

  /* ---------------- Tools for the AI assistant ---------------- */
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.text || a.title || a.id || a.theme || (Array.isArray(a.shapes) ? plural(a.shapes.length, 'shape') : '') });
  const needDoc = (title) => { if (!doc) addDoc(M.newDoc(title || 'Untitled diagram', { theme: lastTheme() })); };
  const findNode = (ref) => { const P = page(); if (!P || ref == null) return null; const s = String(ref).trim(), low = s.toLowerCase(); return M.nodeById(P, s) || P.items.find((n) => M.label(n).toLowerCase() === low) || P.items.find((n) => M.label(n).toLowerCase().includes(low)) || null; };
  const shapeArg = (v) => { const s = String(v || 'rounded').toLowerCase().trim(); if (SHAPES[s]) return s; const alias = { process: 'rect', step: 'rounded', box: 'rect', rectangle: 'rect', circle: 'ellipse', oval: 'ellipse', decision: 'diamond', question: 'diamond', start: 'terminator', end: 'terminator', pill: 'terminator', database: 'cylinder', data: 'parallelogram', io: 'parallelogram', input: 'parallelogram', output: 'parallelogram', doc: 'document', note: 'note', sticky: 'sticky', person: 'person', actor: 'actor', label: 'text', frame: 'frame', group: 'frame', table: 'entity', class: 'class' }; return alias[s] || 'rounded'; };
  const toneArg = (v) => { if (!v) return undefined; const s = String(v).toLowerCase().trim(); return TONES.some(([k]) => k === s) ? s : { grey: 'gray', violet: 'purple', cyan: 'teal', lime: 'green', amber: 'yellow', indigo: 'blue', rose: 'pink' }[s]; };
  const nodeOut = (n) => ({ id: n.id, shape: n.shape, text: n.text, x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h), tone: n.tone || undefined, parent: n.parent || undefined });
  const aiTools = () => [
    T('diagram_read', 'Read the diagram', 'Read the shapes (ids, shape, text, position) and lines of the current page of the open diagram.', {}, async () => {
      if (!doc) return { error: 'No diagram is open. Use diagram_from_mermaid or diagram_add to start one.' }; const P = page();
      return { title: doc.title, page: P.name, pages: doc.pages.map((p) => p.name), theme: doc.theme, shapes: P.items.slice(0, 200).map(nodeOut), lines: P.conns.slice(0, 300).map((c) => ({ id: c.id, from: c.from.id || null, to: c.to.id || null, text: c.text || undefined, route: c.route })) };
    }, [], false),
    T('diagram_from_mermaid', 'Draw from Mermaid', 'Draw a whole diagram from Mermaid code ("flowchart TD" / "flowchart LR" or "mindmap"). Use this to create flowcharts, processes and mind maps. where: "new" (a new diagram, the default when none is open) or "page" (a new page in the open diagram).', { mermaid: { type: 'string' }, title: { type: 'string' }, where: { type: 'string', enum: ['new', 'page'] } }, async (a) => {
      const code = AI.extractCode(a.mermaid || ''); if (!/^(flowchart|graph|mindmap)\b/im.test(code)) return { error: 'Give Mermaid code that starts with "flowchart TD" or "mindmap".' };
      const r = await buildFromText(code, { kind: /^\s*mindmap/im.test(code) ? 'mindmap' : 'mermaid' }); adopt(r, { title: a.title || 'Diagram', asNew: a.where !== 'page' || !doc });
      return { ok: true, shapes: page().items.length, lines: page().conns.length };
    }, ['mermaid']),
    T('diagram_add', 'Add shapes', 'Add shapes to the current page, optionally connected. Each shape: text, shape (rect, rounded, ellipse, diamond, terminator, parallelogram, cylinder, document, cloud, note, sticky, person, text, frame...), tone (gray, red, orange, yellow, green, teal, blue, purple, pink), and either x/y or after (the id or text of a shape to place it after and connect from) with an optional label for that line.', {
      shapes: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, shape: { type: 'string' }, tone: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, after: { type: 'string' }, label: { type: 'string' } } } } }, async (a) => {
      needDoc(); const P = page(); const list = (Array.isArray(a.shapes) ? a.shapes : []).slice(0, 60); if (!list.length) return { error: 'Give at least one shape.' };
      const made = [];
      edit('AI added shapes', () => {
        for (const x of list) {
          const n = makeNode(shapeArg(x.shape), { text: String(x.text || ''), ...(toneArg(x.tone) ? { tone: toneArg(x.tone) } : {}) });
          const prev = x.after ? (made.find((m) => M.label(m).toLowerCase() === String(x.after).toLowerCase()) || findNode(x.after)) : null;
          if (Number.isFinite(x.x) && Number.isFinite(x.y)) { n.x = x.x; n.y = x.y; }
          else if (prev) { const [cx] = M.center(prev); const below = P.items.filter((m) => M.incoming(P, m.id).some((c) => c.from.id === prev.id)).length + made.filter((m) => m._after === prev.id).length; centerAt(n, flowOf() === 'LR' ? [prev.x + prev.w + 80 + n.w / 2, prev.y + prev.h / 2 + below * (n.h + 40)] : [cx + below * (n.w + 40), prev.y + prev.h + 70 + n.h / 2]); n._after = prev.id; }
          else { const b = P.items.length ? M.unionBounds(P.items) : { x: 0, y: 0, w: 0, h: 0 }; n.x = b.x + b.w + 60; n.y = b.y; }
          P.items.push(n); made.push(n);
          if (prev) P.conns.push(M.newConn({ id: prev.id, side: 'auto' }, { id: n.id, side: 'auto' }, { route: doc.lineRoute || 'ortho', text: String(x.label || '') }));
        }
        for (const n of made) delete n._after;
      });
      editor.reveal(made.map((n) => n.id)); return { ok: true, added: made.map(nodeOut) };
    }, ['shapes']),
    T('diagram_connect', 'Connect shapes', 'Draw a line from one shape to another (ids or text), with an optional label and style: route ortho|straight|curve, end arrow|none|triangle|diamond|open, dash solid|dash|dot.', { from: { type: 'string' }, to: { type: 'string' }, label: { type: 'string' }, route: { type: 'string' }, end: { type: 'string' }, dash: { type: 'string' } }, async (a) => {
      const f = findNode(a.from), t = findNode(a.to); if (!f || !t) return { error: 'Couldn’t find both shapes.' };
      const c = edit('AI connected shapes', () => { const k = M.newConn({ id: f.id, side: 'auto' }, { id: t.id, side: 'auto' }, { route: ['ortho', 'straight', 'curve'].includes(a.route) ? a.route : doc.lineRoute || 'ortho', text: String(a.label || ''), end: a.end || 'arrow', ...(a.dash && a.dash !== 'solid' ? { dash: a.dash } : {}) }); page().conns.push(k); return k; });
      return { ok: true, id: c.id };
    }, ['from', 'to']),
    T('diagram_update', 'Change a shape or line', 'Change a shape (by id or text): text, shape, tone, x, y, w, h, bold; or a line (by id): text (label), route, end, start, dash.', { id: { type: 'string' }, text: { type: 'string' }, shape: { type: 'string' }, tone: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' }, bold: { type: 'boolean' }, route: { type: 'string' }, end: { type: 'string' }, start: { type: 'string' }, dash: { type: 'string' } }, async (a) => {
      const P = page(); if (!P) return { error: 'No diagram is open.' }; const c = M.connById(P, a.id);
      if (c) { edit('AI changed a line', () => { if (a.text != null) c.text = String(a.text); if (['ortho', 'straight', 'curve'].includes(a.route)) { c.route = a.route; delete c.pts; } if (a.end) c.end = a.end; if (a.start) c.start = a.start; if (a.dash) c.dash = a.dash; }); return { ok: true }; }
      const n = findNode(a.id); if (!n) return { error: 'No shape or line with that id or text.' };
      edit('AI changed a shape', () => { if (a.text != null) n.text = String(a.text); if (a.shape && !M.isTree(n)) n.shape = shapeArg(a.shape); const t = toneArg(a.tone); if (t) n.tone = t; if (Number.isFinite(a.x) || Number.isFinite(a.y)) moveTo(n, Number.isFinite(a.x) ? a.x : n.x, Number.isFinite(a.y) ? a.y : n.y); if (Number.isFinite(a.w)) n.w = Math.max(10, a.w); if (Number.isFinite(a.h)) n.h = Math.max(10, a.h); if (a.bold != null) n.bold = !!a.bold; fitOne(n); });
      return { ok: true, shape: nodeOut(n) };
    }, ['id']),
    T('diagram_delete', 'Delete shapes or lines', 'Delete shapes or lines by id or text. Only delete what the user asked to remove.', { ids: { type: 'array', items: { type: 'string' } } }, async (a) => {
      const P = page(); if (!P) return { error: 'No diagram is open.' }; const ids = (a.ids || []).map((r) => M.connById(P, r)?.id || findNode(r)?.id).filter(Boolean); if (!ids.length) return { error: 'Nothing matched.' };
      edit('AI deleted', () => { M.removeItems(P, ids); }); prune(); return { ok: true, deleted: ids.length };
    }, ['ids']),
    T('diagram_layout', 'Tidy up the layout', 'Arrange the shapes on the current page neatly in layers. direction: TB (top to bottom) or LR (left to right).', { direction: { type: 'string', enum: ['TB', 'LR'] } }, async (a) => { if (!doc) return { error: 'No diagram is open.' }; if (a.direction === 'TB' || a.direction === 'LR') edit('Direction', () => { page().flow = a.direction; }); tidy(); return { ok: true }; }),
    T('diagram_theme', 'Change the theme', 'Change the look of the whole diagram. Themes: ' + THEMES.map((t) => `${t.id} (${t.name})`).join(', ') + '.', { theme: { type: 'string' } }, async (a) => { if (!doc) return { error: 'No diagram is open.' }; const t = THEMES.find((x) => x.id === a.theme || x.name.toLowerCase() === String(a.theme).toLowerCase()); if (!t) return { error: 'Unknown theme.' }; await setTheme(t.id); return { ok: true, theme: t.id }; }, ['theme']),
    T('diagram_check', 'Check the diagram', 'List loose ends and small problems on the current page (unconnected shapes, decisions with one way out, overlaps, text that doesn’t fit).', {}, async () => { const P = page(); if (!P) return { error: 'No diagram is open.' }; return { issues: AI.checkPage(P, theme(), measure).map((i) => i.text) }; }, [], false),
  ];

  /* ---------------- Keyboard ---------------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'diagrams' || !doc || work.style.display === 'none' || isTyping(e) || e.defaultPrevented || editor.editing || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop, .menu, .popover')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.length === 1 ? k.toLowerCase() : k; const done = () => { e.preventDefault(); e.stopPropagation(); };
    const P = page(); const ns = selNodes(); const one = ns.length === 1 && sel.size === 1 ? ns[0] : null;
    if (ctrl) {
      if (lower === 'a' && !e.shiftKey) { select([...P.items, ...P.conns].map((x) => x.id)); return done(); }
      if (lower === 'i' && e.shiftKey) { invertSelection(); return done(); }
      if (lower === 'd') { duplicate(); return done(); }
      if (lower === 'g') { if (e.shiftKey) ungroup(); else group(); return done(); }
      if (lower === 'l' && e.shiftKey) { lockToggle(); return done(); }
      if (lower === 't' && e.shiftKey) { tidy(); return done(); }
      if (k === ']' || k === '}') { arrange(e.shiftKey ? 'front' : 'forward'); return done(); }
      if (k === '[' || k === '{') { arrange(e.shiftKey ? 'back' : 'backward'); return done(); }
      if (k === '0') { editor.fit(); return done(); }
      if (k === '1') { editor.setZoom(1); return done(); }
      if (k === '=' || k === '+') { editor.zoomBy(1.2); return done(); }
      if (k === '-') { editor.zoomBy(1 / 1.2); return done(); }
      if ((lower === 'b' || lower === 'i') && ns.length) { const key = lower === 'b' ? 'bold' : 'italic'; const T0 = theme(); const on = ns.every((n) => (n[key] ?? (key === 'bold' ? shapeOf(n).defaults?.bold : false))); void T0; edit(key === 'bold' ? 'Bold' : 'Italic', () => { for (const n of ns) n[key] = !on; }, { refit: true }); return done(); }
      if (k.startsWith('Arrow') && one && !M.isTree(one)) { const side = { ArrowUp: 'n', ArrowDown: 's', ArrowLeft: 'w', ArrowRight: 'e' }[k]; const n = quickAdd(one.id, side); if (n) editor.editText(n.id, { fresh: true }); return done(); }
      return;
    }
    if (k === 'Escape') { if (tool !== 'select') setTool('select'); else if (sel.size) select([]); checkBox.style.display = 'none'; return done(); }
    if (k === 'Delete' || k === 'Backspace') { if (sel.size) { removeSelection(); return done(); } return; }
    if (one && M.isTree(one)) {
      if (k === 'Tab') { E.addChildAndEdit(one.id); return done(); }
      if (k === 'Enter') { if (e.shiftKey || !one.parent) E.addChildAndEdit(one.id); else E.addSiblingAndEdit(one.id); return done(); }
      if (k.startsWith('Arrow')) { navTree(one, k); return done(); }
    }
    if ((k === 'F2' || k === 'Enter') && one) { editor.editText(one.id); return done(); }
    if ((k === 'F2' || k === 'Enter') && sel.size === 1 && M.connById(P, [...sel][0])) { editor.editConnLabel([...sel][0]); return done(); }
    if (k.startsWith('Arrow') && ns.length) {
      const step = e.shiftKey ? 10 : 1; const d = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[k];
      const ids = new Set(); for (const n of ns) { if (n.locked) continue; ids.add(n.id); if (isContainer(n)) for (const m of M.containedIn(P, n)) ids.add(m.id); }
      edit('Nudge', () => M.moveNodes(P, [...ids, ...selConns().map((c) => c.id)], d[0], d[1]), { soft: true }); return done();
    }
    if (e.altKey) return;
    // Typing with one shape selected starts writing in it; with nothing selected, letters pick tools.
    if (one && k.length === 1 && /\S/.test(k) && !one.locked && !['icon', 'image'].includes(shapeOf(one).role) && !['lines', 'avatar', 'imgph', 'dot', 'bar', 'slider'].includes(one.shape)) { editor.editText(one.id, { replace: k }); return done(); }
    if (!sel.size && !e.shiftKey) {
      const tools = { v: 'select', h: 'hand', l: 'line', r: 'rect', t: 'text', n: 'sticky' };
      if (tools[lower]) { setTool(tools[lower]); return done(); }
      if (lower === 'o') { setTool('ellipse'); return done(); }
      if (lower === 'd') { setTool('diamond'); return done(); }
    }
  });
  el.addEventListener('copy', (e) => { if (isTyping(e) || !doc || editor.editing) return; if (copySel()) { e.preventDefault(); e.clipboardData.setData('text/plain', IO.toMermaid({ ...page(), items: page().items.filter((n) => sel.has(n.id)), conns: page().conns.filter((c) => sel.has(c.from.id) && sel.has(c.to.id)) }, { dir: flowOf() })); } });
  el.addEventListener('cut', (e) => { if (isTyping(e) || !doc || editor.editing) return; if (copySel(true)) e.preventDefault(); });
  el.addEventListener('paste', async (e) => {
    if (isTyping(e) || !doc || editor.editing || work.style.display === 'none') return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); const rec = await project.assets.add(files[0], { name: files[0].name || 'Pasted picture', type: 'image' }); await project.assets.url(rec.id); const n = placeItem({ shape: 'image', name: 'Picture', extra: { img: rec.id } }, null); if (n) fitImage(n); return; }
    const text = e.clipboardData?.getData('text/plain') || '';
    if (clip && text && text === clipText()) { e.preventDefault(); paste(); return; }
    const kind = IO.sniff(text);
    if (text.trim() && ['mermaid', 'mindmap', 'drawio'].includes(kind)) { e.preventDefault(); try { const r = await buildFromText(text, { kind }); adopt(r, { title: 'Pasted diagram', asNew: false }); toast('Made a diagram from the pasted text.', { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } }); } catch (err) { toast(err.message || String(err), { kind: 'error' }); } return; }
    if (clip) { e.preventDefault(); paste(); return; }
    if (text.trim()) { e.preventDefault(); const n = placeItem({ shape: text.length > 60 ? 'note' : 'rounded', name: 'Text', extra: { text: text.trim().slice(0, 600) } }, null); if (n) select([n.id]); }
  });
  const clipText = () => { try { const tmp = M.newPage('clip'); tmp.items = clip.items; tmp.conns = clip.conns; return IO.toMermaid(tmp, { dir: flowOf() }); } catch { return ''; } };
  async function fitImage(n) { const u = project.assets.urlSync(n.img); if (!u) return; const img = new Image(); img.src = u; try { await img.decode(); const k = Math.min(360 / img.naturalWidth, 260 / img.naturalHeight, 1); edit('Picture size', () => { n.w = Math.round(img.naturalWidth * k); n.h = Math.round(img.naturalHeight * k); }, { soft: true }); } catch { /* keep */ } }

  /* ---------------- Start ---------------- */
  function boot() {
    st = project.data('diagrams', blank); if (!Array.isArray(st.docs)) st.docs = []; st.views ||= {};
    doc = null; thumbs.clear(); const d = st.docs.find((x) => x.id === st.active);
    if (d) openDoc(d.id); else showStart();
  }
  boot();
  setTimeout(() => loadIcons(), 1500);

  return {
    el,
    onShow: () => { if (doc) { editor.pageChanged(); renderAll(); } else drawStart(); },
    onProject: () => boot(),
    undo: () => { if (editor.editing) return false; return history.undo(); }, redo: () => { if (editor.editing) return false; return history.redo(); }, invertSelection,
    acceptFiles: async (files) => {
      const img = files.find((f) => f.type.startsWith('image/'));
      const f = files.find((x) => /\.(drawio|xml|mmd|mermaid|md|markdown|txt|csv|tsv)$/i.test(x.name));
      if (f) { await importFile([f]); return true; }
      if (img && doc) { const rec = await project.assets.add(img, { name: img.name, type: 'image' }); await project.assets.url(rec.id); const n = placeItem({ shape: 'image', name: 'Picture', extra: { img: rec.id } }, null); if (n) fitImage(n); return true; }
      return false;
    },
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'describe' || p.kind === 'goal') { if (p.text) drawFromText(p.text, { asNew: !doc }); else describeDialog(); return; }
      if (p.kind === 'template') { const t = TEMPLATES.find((x) => x.id === p.template); if (t) newFromTemplate(t); return; }
      if (p.kind === 'mermaid' || p.kind === 'text' || p.kind === 'markdown' || p.kind === 'outline') {
        const text = p.mermaid || p.text || p.markdown || ''; if (!text.trim()) return;
        try { const r = await buildFromText(text, { kind: p.kind === 'mermaid' ? IO.sniff(text) || 'mermaid' : p.kind === 'outline' ? 'outline' : IO.sniff(text) || 'outline', title: p.title }); adopt(r, { title: p.title || (r.kind === 'outline' || r.kind === 'mindmap' ? 'Mind map' : 'Diagram'), asNew: true }); }
        catch (e) { toast(e.message || String(e), { kind: 'error' }); }
        return;
      }
      if (p.kind === 'table' && Array.isArray(p.rows)) { const csv = p.rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n'); try { const r = await buildFromText(csv, { kind: 'org' }); adopt(r, { title: p.name ? `${p.name} org chart` : 'Org chart', asNew: true }); } catch (e) { toast(e.message || String(e), { kind: 'warn', ms: 6000 }); } return; }
      if (p.kind === 'image' && p.blob) { if (!doc) await newFromTemplate(TEMPLATES[0], { title: p.name || 'Diagram' }); const rec = await project.assets.add(p.blob, { name: (p.name || 'Picture') + '.png', type: 'image' }); await project.assets.url(rec.id); const n = placeItem({ shape: 'image', name: 'Picture', extra: { img: rec.id } }, null); if (n) fitImage(n); return; }
      if (p.kind === 'file' && p.file) importFile([p.file]);
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [{ label: 'New diagram…', icon: 'plus', onClick: showStart }, { label: 'All diagrams', icon: 'layout-grid', onClick: showStart }, '-',
        { label: 'Open a file…', icon: 'folder-open', onClick: () => importFile() }, { label: 'Make a diagram from text…', icon: 'clipboard-paste', onClick: pasteDialog }, '-',
        { label: 'Export', icon: 'download', disabled: !doc, submenu: () => exportMenu() }, '-',
        { label: 'Make a copy', icon: 'copy', disabled: !doc, onClick: () => { const c = cloneDoc(doc); st.docs.unshift(c); project.touch('diagrams'); openDoc(c.id); } },
        { label: 'Delete this diagram…', icon: 'trash-2', danger: true, disabled: !doc, onClick: () => deleteDoc(doc) }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: !history.canUndo, onClick: () => history.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', disabled: !history.canRedo, onClick: () => history.redo() }, '-',
        { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', disabled: !sel.size, onClick: () => copySel(true) }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !sel.size, onClick: () => copySel() }, { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: paste },
        { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', disabled: !sel.size, onClick: duplicate }, { label: 'Delete', icon: 'trash-2', shortcut: 'Del', disabled: !sel.size, onClick: removeSelection }, '-',
        { label: 'Select all', shortcut: 'Ctrl+A', disabled: !doc, onClick: () => select([...page().items, ...page().conns].map((x) => x.id)) }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !doc, onClick: invertSelection }] },
      { label: 'Insert', items: [{ label: 'Shape', icon: 'square', disabled: !doc, submenu: ['rounded', 'rect', 'ellipse', 'diamond', 'terminator', 'parallelogram', 'cylinder', 'document', 'hexagon', 'cloud', 'star'].map((s) => ({ label: SHAPES[s].name, onClick: () => placeItem({ shape: s, name: SHAPES[s].name, extra: {} }, null) })) },
        { label: 'Text', icon: 'type', disabled: !doc, onClick: () => { const n = placeItem({ shape: 'text', name: 'Text', extra: { text: 'Text' } }, null); if (n) editor.editText(n.id); } },
        { label: 'Sticky note', icon: 'sticky-note', disabled: !doc, onClick: () => placeItem({ shape: 'sticky', name: 'Sticky note', extra: {} }, null) },
        { label: 'Mind map', icon: 'brain', disabled: !doc, onClick: () => placeItem({ shape: 'mind', name: 'Mind map', extra: { mindmap: true } }, null) },
        { label: 'Person (org chart)', icon: 'user', disabled: !doc, onClick: () => placeItem({ shape: 'person', name: 'Person', extra: { text: 'Name\nJob title' } }, null) },
        { label: 'Frame', icon: 'frame', disabled: !doc, onClick: () => placeItem({ shape: 'frame', name: 'Frame', extra: { text: 'Frame' } }, null) },
        { label: 'Swimlanes', icon: 'rows-3', disabled: !doc, onClick: () => placeItem({ shape: 'pool', name: 'Swimlanes', extra: { lanes: [{ name: 'Lane 1' }, { name: 'Lane 2' }, { name: 'Lane 3' }] } }, null) },
        { label: 'Table (database)', icon: 'table', disabled: !doc, onClick: () => placeItem({ shape: 'entity', name: 'Table', extra: { text: 'Table\n---\nid: int PK\nname: text' } }, null) },
        { label: 'Picture…', icon: 'image-plus', disabled: !doc, onClick: () => placeItem({ shape: 'image', name: 'Picture', extra: {} }, null) },
        { label: 'Icon…', icon: 'shapes', disabled: !doc, onClick: () => library.iconPicker(exportBtn, (name) => placeItem({ shape: 'icon', name, extra: { icon: name, text: cap(name.replace(/-/g, ' ')) } }, null)) }, '-',
        { label: 'Page', icon: 'file-plus', disabled: !doc, onClick: () => addPage() }] },
      { label: 'Arrange', items: [{ label: 'Tidy up', icon: 'wand-sparkles', shortcut: 'Ctrl+Shift+T', disabled: !doc, onClick: tidy },
        { label: 'Direction', icon: 'arrow-down', disabled: !doc, submenu: [{ label: 'Top to bottom', checked: flowOf() !== 'LR', onClick: () => setFlow('TB') }, { label: 'Left to right', checked: flowOf() === 'LR', onClick: () => setFlow('LR') }] }, '-',
        { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', disabled: !sel.size, onClick: () => arrange('front') }, { label: 'Send to back', shortcut: 'Ctrl+Shift+[', disabled: !sel.size, onClick: () => arrange('back') },
        { label: 'Group', icon: 'group', shortcut: 'Ctrl+G', disabled: selNodes().length < 2, onClick: group }, { label: 'Ungroup', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', disabled: !selNodes().some((n) => n.group), onClick: ungroup },
        { label: 'Lock or unlock', icon: 'lock', shortcut: 'Ctrl+Shift+L', disabled: !sel.size, onClick: lockToggle }, '-',
        { label: 'Align', icon: 'align-center-vertical', disabled: selNodes().length < 2, submenu: [['left', 'Left edges'], ['center', 'Centers'], ['right', 'Right edges'], ['top', 'Top edges'], ['middle', 'Middles'], ['bottom', 'Bottom edges'], ['hspace', 'Space evenly across'], ['vspace', 'Space evenly down']].map(([k, l]) => ({ label: l, onClick: () => align(k) })) }] },
      { label: 'View', items: [{ label: 'Fit to window', icon: 'scan', shortcut: 'Ctrl+0', disabled: !doc, onClick: () => editor.fit() }, { label: 'Actual size', shortcut: 'Ctrl+1', disabled: !doc, onClick: () => editor.setZoom(1) },
        { label: 'Zoom in', icon: 'zoom-in', shortcut: 'Ctrl+=', disabled: !doc, onClick: () => editor.zoomBy(1.2) }, { label: 'Zoom out', icon: 'zoom-out', shortcut: 'Ctrl+-', disabled: !doc, onClick: () => editor.zoomBy(1 / 1.2) }, '-',
        { label: 'Theme', icon: 'palette', disabled: !doc, submenu: THEMES.map((t) => ({ label: t.name, checked: doc?.theme === t.id, onClick: () => setTheme(t.id) })) },
        { label: 'Grid', checked: doc?.grid !== false, disabled: !doc, onClick: () => edit('Grid', () => { doc.grid = doc.grid === false; }) },
        { label: 'Shapes panel', checked: !left.classList.contains('off'), onClick: () => togglePanel('left') }, { label: 'Format panel', checked: !right.classList.contains('off'), onClick: () => togglePanel('right') }] },
      { label: 'AI', items: aiMenu() }],
    commands: [
      { id: 'diagrams.new', title: 'New diagram', icon: 'workflow', keywords: ['flowchart', 'flow chart', 'diagram', 'chart', 'process map', 'mind map', 'org chart', 'organization chart', 'network diagram', 'erd', 'uml', 'swimlane', 'wireframe', 'whiteboard'], run: () => { shell.open?.('diagrams'); showStart(); } },
      { id: 'diagrams.draw', title: 'Draw a diagram from a description', icon: 'wand-sparkles', takesText: true, keywords: ['flowchart', 'process', 'mind map', 'org chart', 'ai diagram'], run: (a) => { shell.open?.('diagrams'); if (a?.text) drawFromText(a.text, { asNew: true }); else describeDialog(); } },
      { id: 'diagrams.mindmap', title: 'New mind map', icon: 'brain', keywords: ['brainstorm', 'ideas', 'mindmap'], run: () => { shell.open?.('diagrams'); newFromTemplate(TEMPLATES.find((t) => t.id === 'mindmap')); } },
      { id: 'diagrams.org', title: 'New org chart', icon: 'network', keywords: ['organization chart', 'team structure', 'hierarchy', 'reporting lines'], run: () => { shell.open?.('diagrams'); newFromTemplate(TEMPLATES.find((t) => t.id === 'org')); } },
      { id: 'diagrams.tidy', title: 'Tidy up the diagram', icon: 'wand-sparkles', keywords: ['auto layout', 'arrange', 'align'], run: tidy, when: () => !!doc },
      { id: 'diagrams.check', title: 'Check the diagram for problems', icon: 'stethoscope', keywords: ['lint', 'validate', 'loose ends'], run: check, when: () => !!doc },
      { id: 'diagrams.export', title: 'Export the diagram', icon: 'download', keywords: ['png', 'svg', 'pdf', 'drawio', 'mermaid', 'save image'], run: () => dropdown(exportBtn, exportMenu(), { minWidth: 250, alignRight: true }), when: () => !!doc },
    ],
    aiPlaceholder: 'Ask AI to draw or change the diagram…',
    aiSuggestions: ['Draw a flowchart of how a refund request is handled', 'Make a mind map about planning a product launch', 'Explain this diagram', 'Add a step after “Review” for legal approval'],
    aiGuide: 'You can read and change the open diagram with tools. To draw a whole new flowchart or mind map, write Mermaid code and use diagram_from_mermaid (keep labels short; label decision branches like -->|Yes|). For small changes use diagram_add, diagram_connect, diagram_update and diagram_delete with the ids from diagram_read or the context. Use diagram_layout after adding several shapes. Only delete what the user asked to remove.',
    getContext: () => AI.contextOf(doc, page(), sel),
    aiTools,
  };
}
