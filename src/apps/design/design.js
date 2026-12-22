// Enterprise Design: graphic design for everyone. Social posts, posters, flyers, logos, cards, thumbnails and
// more, from a template or a blank page. AI helps (checks that text is easy to read, suggests colors and
// headlines, cuts photos out), but every choice stays yours.
import { h, clear, injectCSS, clamp, debounce, isTyping, pickFiles, loadImage, fmtDate } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, sep, dropdown, contextMenu, popover, modal, ask, confirmDialog, toast, select, num, segmented, toggle } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { registerFonts, FONT_PICKER_CSS, FONT_PAIRS, nearestWeight } from '../../core/fonts.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { zip } from '../../core/zip.js';
import * as M from './model.js';
import * as R from './render.js';
import { createCanvas } from './canvas.js';
import { createPanels, shapeDefaults, searchIcons } from './panels.js';
import { createProps } from './props.js';
import { TEMPLATES } from './templates.js';
import * as X from './export.js';

const CSS = `
.dz { display: flex; height: 100%; min-height: 0; position: relative; }
.dz-editor { display: flex; flex: 1; min-width: 0; min-height: 0; }
.dz-center { flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.dz-center > .dz-canvas { flex: 1; min-height: 0; }
.dz-title { background: transparent; border: 1px solid transparent; color: var(--text); font-weight: 600; font-size: 13px; padding: 4px 8px; border-radius: 6px; flex: 0 1 170px; width: 170px; min-width: 64px; text-overflow: ellipsis; }
.dz-center { container-type: inline-size; }
.dz-center > .app-toolbar { flex-wrap: nowrap; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.dz-center > .app-toolbar::-webkit-scrollbar { display: none; }
@container (max-width: 940px) { .dz-tb-lbl > span { display: none; } .dz-tb-lbl { padding-left: 8px; padding-right: 8px; } }
@container (max-width: 820px) { .dz-tools .dz-extra2 { display: none; } }
@container (max-width: 700px) { .dz-tools .dz-extra { display: none; } }
@container (max-width: 620px) { .dz-tb-dl > span { display: none; } .dz-tb-dl { padding-left: 9px; padding-right: 9px; } }
@container (max-width: 600px) { .dz-tb-hist { display: none; } }
.dz-title:hover { border-color: var(--line-2); }
.dz-title:focus { border-color: var(--accent); background: var(--bg-2); outline: none; }
.dz-tools { display: inline-flex; gap: 2px; padding: 2px; background: var(--bg-3); border-radius: 9px; border: 1px solid var(--line); flex: none; }
.dz-tools button { width: 32px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; gap: 1px; padding: 0; }
.dz-tools button:hover { color: var(--text); }
.dz-tools button.on { background: var(--bg-5); color: var(--text); box-shadow: var(--shadow-sm); }
.dz-tools button.wide { width: 42px; }
.dz-pages { height: 88px; flex: none; display: flex; align-items: center; gap: 10px; padding: 0 10px 0 12px; border-top: 1px solid var(--line); background: var(--bg-1); }
.dz-pages-list { flex: 1; min-width: 0; display: flex; gap: 10px; overflow-x: auto; align-items: center; height: 100%; padding: 8px 2px; scrollbar-width: thin; }
.dz-pg { flex: none; height: 62px; border-radius: 6px; overflow: hidden; box-shadow: 0 0 0 1px var(--line-2); cursor: pointer; position: relative; background: #fff; }
.dz-pg:hover { box-shadow: 0 0 0 1px var(--text-3); }
.dz-pg.on { box-shadow: 0 0 0 2px var(--accent); }
.dz-pg svg { display: block; height: 62px; width: auto; }
.dz-pg .n { position: absolute; left: 4px; bottom: 3px; font-size: 10px; background: rgba(0,0,0,.6); color: #fff; padding: 0 5px; border-radius: 4px; line-height: 15px; }
.dz-addpg { flex: none; width: 44px; height: 62px; border-radius: 6px; border: 1.5px dashed var(--line-2); background: none; color: var(--text-3); display: grid; place-items: center; }
.dz-addpg:hover { color: var(--text); border-color: var(--accent); }
.dz-zoom { display: flex; align-items: center; gap: 2px; flex: none; }
.dz-zoom .pct { min-width: 52px; height: 28px; text-align: center; font-size: 12px; color: var(--text-2); background: none; border: 1px solid transparent; border-radius: 6px; }
.dz-zoom .pct:hover { border-color: var(--line-2); color: var(--text); }
.dz-modehint { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); background: rgba(20,22,28,.92); color: #fff; font-size: 12px; padding: 6px 12px; border-radius: 16px; pointer-events: none; z-index: 3; box-shadow: 0 4px 16px rgba(0,0,0,.3); white-space: nowrap; }
.dz-canvas-wrap { position: relative; flex: 1; min-height: 0; display: flex; }
.dz-canvas-wrap > .dz-canvas { flex: 1; }
.dz-start { position: absolute; inset: 0; overflow-y: auto; background: var(--bg); z-index: 5; }
.dz-start-inner { max-width: 1120px; margin: 0 auto; padding: 36px 32px 64px; display: flex; flex-direction: column; gap: 16px; }
.dz-start h1 { font-size: 28px; font-weight: 700; margin: 0; letter-spacing: -.01em; }
.dz-start .sub { color: var(--text-3); margin-top: -8px; }
.dz-start h2 { font-size: 15px; font-weight: 600; margin: 18px 0 0; color: var(--text-2); display: flex; align-items: center; gap: 10px; }
.dz-fmts { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 12px; }
.dz-fmt { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 14px 8px 12px; border-radius: 12px; border: 1px solid var(--line); background: var(--bg-2); color: var(--text); cursor: pointer; }
.dz-fmt:hover { border-color: var(--accent); background: var(--bg-3); }
.dz-fmt .box { height: 66px; width: 100%; display: grid; place-items: center; }
.dz-fmt .box span { display: block; border-radius: 4px; box-shadow: 0 2px 10px rgba(0,0,0,.3); }
.dz-fmt .nm { font-size: 12.5px; font-weight: 600; text-align: center; line-height: 1.25; }
.dz-fmt .sz { font-size: 11px; color: var(--text-3); }
.dz-custom { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--text-2); font-size: 13px; }
.dz-start-tpls { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 16px; align-items: start; }
.dz-mine { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 16px; align-items: start; }
.dz-card { display: flex; flex-direction: column; gap: 6px; cursor: pointer; background: none; border: 0; padding: 0; text-align: left; color: var(--text); }
.dz-card .pv { border-radius: 10px; overflow: hidden; background: var(--bg-3); box-shadow: 0 0 0 1px var(--line); display: grid; place-items: center; aspect-ratio: 4 / 3; }
.dz-card .pv svg { display: block; max-width: 100%; max-height: 100%; width: auto; height: auto; }
.dz-card:hover .pv { box-shadow: 0 0 0 2px var(--accent); }
.dz-card .nm { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-card .meta { font-size: 11px; color: var(--text-3); margin-top: -3px; }
.dz-dl { display: flex; flex-direction: column; gap: 12px; }
.dz-dl .lbl { font-size: 11.5px; font-weight: 600; color: var(--text-2); text-transform: uppercase; letter-spacing: .05em; margin-bottom: -6px; }
.dz-dl .types { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.dz-dl .types button { text-align: left; padding: 8px 10px; border-radius: 9px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text); display: flex; flex-direction: column; gap: 2px; }
.dz-dl .types button small { color: var(--text-3); font-size: 11px; }
.dz-dl .types button.on { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
.dz-resize-list { max-height: 330px; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; margin: 0 -4px; }
.dz-resize-list .g { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; padding: 8px 6px 4px; }
.dz-resize-list label { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; font-size: 12.5px; cursor: pointer; }
.dz-resize-list label:hover { background: var(--bg-3); }
.dz-resize-list label small { margin-left: auto; color: var(--text-3); }
.dz-issues { display: flex; flex-direction: column; gap: 8px; max-height: 50vh; overflow-y: auto; }
.dz-issue { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 9px; background: var(--bg-3); }
.dz-issue .s { width: 40px; height: 28px; border-radius: 6px; display: grid; place-items: center; font-weight: 700; font-size: 13px; flex: none; box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
.dz-issue .t { flex: 1; min-width: 0; font-size: 12.5px; }
.dz-issue .t div:first-child { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.dz-issue .t div:last-child { color: var(--text-3); font-size: 11.5px; }
.dz-ideas { display: flex; flex-direction: column; gap: 6px; }
.dz-ideas button { text-align: left; padding: 10px 12px; border-radius: 9px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text); font-size: 14px; }
.dz-ideas button:hover { border-color: var(--accent); }
.dz-iconpick { display: flex; flex-direction: column; gap: 8px; }
.dz-iconpick .dz-icons { max-height: 280px; overflow-y: auto; }
`;

const START_FORMATS = ['ig-post', 'story', 'ig-portrait', 'yt-thumb', 'fb-post', 'pin', 'a4', 'letter', 'a3', 'poster', 'card', 'invite', 'postcard', 'logo', 'slide', 'li-banner', 'certificate', 'email-header'];
const FMT_COLORS = { 'Social media': ['#ff7a45', '#e8467c'], 'Video and streaming': ['#ff4d5e', '#b91d73'], 'Banners and headers': ['#00c6ff', '#0072ff'], Print: ['#43cea2', '#185a9d'], Brand: ['#f7971e', '#ffd200'], Other: ['#7c3aed', '#ec4899'] };
const SHAPE_TOOLS = [['rect', 'square', 'Rectangle', 'R'], ['ellipse', 'circle', 'Circle', 'O'], ['triangle', 'triangle', 'Triangle'], ['star', 'star', 'Star'], ['heart', 'heart', 'Heart'], ['polygon', 'hexagon', 'Hexagon'], ['diamond', 'diamond', 'Diamond'], ['speech', 'message-square', 'Speech bubble'], ['arrow', 'arrow-big-right', 'Arrow shape']];

export const TEXT_STYLES = [
  { id: 'plain', name: 'Plain', tile: { color: '#16181d' }, apply: (t) => { t.stroke = null; t.shadow = null; t.bg = null; t.blur = 0; if (!t.fill || t.fill.type !== 'solid') t.fill = M.solid('#16181d'); } },
  { id: 'shadow', name: 'Shadow', tile: { color: '#16181d', textShadow: '0 3px 6px rgba(0,0,0,.45)' }, apply: (t) => { t.shadow = { kind: 'drop', x: 0, y: Math.round(t.size * 0.06), blur: Math.round(t.size * 0.12), color: '#000000', opacity: 0.45 }; } },
  { id: 'lift', name: 'Lift', tile: { color: '#16181d', textShadow: '0 4px 14px rgba(0,0,0,.25)' }, apply: (t) => { t.shadow = { kind: 'drop', x: 0, y: Math.round(t.size * 0.04), blur: Math.round(t.size * 0.3), color: '#000000', opacity: 0.25 }; } },
  { id: 'retro', name: 'Retro', tile: { color: '#16181d', textShadow: '3px 3px 0 #ff3d7f', fontWeight: '800' }, apply: (t) => { t.shadow = { kind: 'drop', x: Math.round(t.size * 0.05), y: Math.round(t.size * 0.05), blur: 0, color: '#ff3d7f', opacity: 1 }; } },
  { id: 'outline', name: 'Outline', tile: { color: '#ffffff', WebkitTextStroke: '1.5px #16181d', fontWeight: '800' }, apply: (t) => { t.stroke = { color: M.luminance(solidOf(t.fill)) > 0.5 ? '#16181d' : '#ffffff', width: Math.max(1, Math.round(t.size * 0.08)), dash: 'solid' }; } },
  { id: 'hollow', name: 'Hollow', tile: { color: 'transparent', WebkitTextStroke: '1.2px #16181d', fontWeight: '800' }, apply: (t) => { const c = solidOf(t.fill); t.stroke = { color: c, width: Math.max(1, Math.round(t.size * 0.035)), dash: 'solid' }; t.fill = { type: 'none' }; } },
  { id: 'neon', name: 'Neon', tile: { color: '#fff', textShadow: '0 0 6px #ff3cac, 0 0 14px #ff3cac', background: '#14111c' }, apply: (t) => { const c = solidOf(t.fill); const glow = M.luminance(c) > 0.85 ? '#ff3cac' : c; t.fill = M.solid('#ffffff'); t.shadow = { kind: 'glow', x: 0, y: 0, blur: Math.round(t.size * 0.3), color: glow, opacity: 0.95 }; } },
  { id: 'highlight', name: 'Highlight', tile: { color: '#16181d', background: 'linear-gradient(transparent 22%, #ffe066 22% 82%, transparent 82%)' }, apply: (t) => { t.bg = '#ffe066'; } },
  { id: 'gradient', name: 'Gradient', tile: { background: 'linear-gradient(90deg,#ff7a45,#e8467c)', WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', fontWeight: '800' }, apply: (t) => { t.fill = M.linear(0, '#ff7a45', '#e8467c'); } },
  { id: 'glow', name: 'Soft glow', tile: { color: '#fff', textShadow: '0 0 10px rgba(255,255,255,.9)', background: '#3b4a6b' }, apply: (t) => { t.shadow = { kind: 'glow', x: 0, y: 0, blur: Math.round(t.size * 0.25), color: '#ffffff', opacity: 0.7 }; } },
];
const solidOf = (p) => (p?.type === 'solid' ? p.color.slice(0, 7) : p?.stops?.[0]?.color?.slice(0, 7) || '#16181d');

export default async function create(ctx) {
  injectCSS('design', CSS); injectCSS('font-picker', FONT_PICKER_CSS); registerFonts();
  const { project, shell, platform } = ctx;
  const ICONS = (await import('./icon-library.js')).default;
  const blank = () => ({ designs: [], active: null, brand: { colors: [], heading: null, body: null } });
  let st = project.data('design', blank); if (!st.brand) st.brand = blank().brand;
  let doc = null, pi = 0, clip = null, pasteN = 0;
  const pencil = { color: '#16181d', width: 6 };
  const page = () => doc?.pages[pi] || null;
  const history = new JsonHistory(() => doc, (d) => { restoreInto(doc, d); pi = clamp(pi, 0, doc.pages.length - 1); cv.select(cv.selection.filter((id) => M.findItem(page(), id))); renderAll(); }, { limit: 200 });

  /* ---------------- Editing ---------------- */
  const touch = () => { if (doc) doc.updated = Date.now(); project.touch('design'); };
  const thumbsSoon = debounce(() => renderPages(), 300);
  function edit(label, fn, { soft = false, merge } = {}) {
    if (!doc) return; history.checkpoint(label, { merge: merge ?? soft }); fn(); after(soft ? 'soft' : 'edit');
  }
  function after(what) {
    touch(); cv.requestRender(); thumbsSoon();
    if (what !== 'soft') { props.render(); panels.refresh(what); } else propsSoon();
  }
  const propsSoon = debounce(() => { if (!document.activeElement?.closest?.('.dz-props, .popover')) props.render(); panels.refresh('soft'); }, 600);
  const sel = () => cv.selection.map((id) => M.findItem(page(), id)?.item).filter(Boolean);
  const loadingAssets = new Set();
  function assetURL(id) {
    const u = project.assets.urlSync(id); if (u) return u;
    if (!loadingAssets.has(id)) { loadingAssets.add(id); project.assets.url(id).then(() => { loadingAssets.delete(id); cv.requestRender(); thumbsSoon(); }); }
    return null;
  }
  async function preloadAssets(pages) { await Promise.all(R.assetsUsed(pages).map((id) => project.assets.url(id))); }
  const exportOpts = () => ({ project, icons: ICONS });

  /* ---------------- Colors and defaults ---------------- */
  function bgColorOf(pg) {
    const bg = pg?.bg; if (!bg || bg.type === 'none') return '#ffffff'; if (bg.type === 'image') return '#555555';
    if (bg.type === 'solid') return bg.color.slice(0, 7);
    const cs = bg.stops.map((s) => M.hexToRgb(s.color)); const avg = (k) => cs.reduce((a, c) => a + c[k], 0) / cs.length; return M.rgbToHex(avg('r'), avg('g'), avg('b'));
  }
  const ink = () => (M.luminance(bgColorOf(page())) < 0.4 ? '#ffffff' : '#16181d');
  function accent() {
    if (st.brand.colors.length) return st.brand.colors[0];
    const bg = bgColorOf(page()); const c = M.colorsUsed([page()]).find((x) => { const { r, g, b } = M.hexToRgb(x); return M.rgbToHsl(r, g, b).s > 0.35 && Math.abs(M.luminance(x) - M.luminance(bg)) > 0.15; });
    return c || '#4f86ff';
  }
  function makeItem(type, p = {}) {
    const pg = page(); const S = Math.min(pg.w, pg.h);
    if (type === 'text') return M.newItem('text', { font: st.brand.body || 'Inter', size: Math.max(8, Math.round(S * 0.06)), fill: M.solid(ink()), ...p });
    if (type === 'shape') return M.newItem('shape', { fill: M.solid(accent()), ...shapeDefaults(p.shape), ...p });
    if (type === 'line') return M.newItem('line', { stroke: { color: ink(), width: Math.max(2, Math.round(S * 0.006)), dash: 'solid' }, ...p });
    if (type === 'path') return M.newItem('path', { stroke: { color: ink(), width: Math.max(2, Math.round(S * 0.006)), dash: 'solid' }, ...p });
    return M.newItem(type, p);
  }

  /* ---------------- Layout ---------------- */
  const titleInput = h('input.dz-title', { spellcheck: false, title: 'Design name (click to rename)' });
  titleInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleInput.value = doc?.title || ''; titleInput.blur(); } });
  titleInput.addEventListener('change', () => { if (doc && titleInput.value.trim()) { doc.title = titleInput.value.trim(); touch(); } else titleInput.value = doc?.title || ''; });
  const toolBtns = {};
  const toolBtn = (id, ic, title, cls = '') => (toolBtns[id] = h('button', { type: 'button', class: cls, dataset: { tip: title }, onclick: () => setTool(id) }, icon(ic, 17)));
  const shapeBtn = h('button.wide', { type: 'button', dataset: { tip: 'Draw a shape (R rectangle, O circle)' }, onclick: (e) => dropdown(e.currentTarget, SHAPE_TOOLS.map(([k, ic, n, key]) => ({ label: n, icon: ic, shortcut: key, onClick: () => { lastShape = k; shapeBtn.firstChild.replaceWith(icon(ic, 17)); setTool('shape:' + k); } })), { minWidth: 200 }) }, icon('square', 17), icon('chevron-down', 11));
  let lastShape = 'rect';
  const tools = h('div.dz-tools', toolBtn('select', 'mouse-pointer-2', 'Select and move (V)'), toolBtn('hand', 'hand', 'Move around the page (H, or hold Space)', 'dz-extra2'), toolBtn('text', 'type', 'Text (T): click to type, or drag a box'), shapeBtn,
    toolBtn('line', 'minus', 'Line (L)', 'dz-extra'), toolBtn('arrow', 'move-up-right', 'Arrow (A)', 'dz-extra'), toolBtn('pen', 'pen-tool', 'Pen (P): click for corners, drag for curves', 'dz-extra'), toolBtn('pencil', 'pencil', 'Pencil (B): draw freehand', 'dz-extra'));
  const resizeBtn = button({ icon: 'scaling', label: 'Resize', size: 'sm', variant: 'ghost', cls: 'dz-tb-lbl', title: 'Resize for another use (copies or changes this design)', onClick: () => openResize(resizeBtn) });
  const downloadBtn = button({ icon: 'download', label: 'Download', size: 'sm', variant: 'primary', cls: 'dz-tb-dl', title: 'Download as PNG, JPG, PDF or SVG', onClick: () => openDownload(downloadBtn) });
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => history.undo(), { cls: 'dz-tb-hist' }), redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo(), { cls: 'dz-tb-hist' });
  const toolbar = h('div.app-toolbar',
    iconBtn('layout-grid', 'All designs', () => showStart(true)), titleInput, h('div.sep.dz-tb-hist'), undoBtn, redoBtn, sep(), tools, h('div.spacer'),
    button({ icon: 'sparkles', label: 'AI', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', cls: 'dz-tb-lbl', title: 'AI helpers', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 270 }) }),
    resizeBtn, downloadBtn);
  const modeHint = h('div.dz-modehint', { style: { display: 'none' } });
  const pagesList = h('div.dz-pages-list');
  const zoomPct = h('button.pct', { type: 'button', title: 'Fit the page to the window (Ctrl+0)', onclick: () => cv.fit() }, '100%');
  const pagesBar = h('div.dz-pages', pagesList, h('div.dz-zoom', iconBtn('zoom-out', 'Zoom out (Ctrl+-)', () => cv.zoomAt(cv.zoom / 1.25), { size: 'sm' }), zoomPct, iconBtn('zoom-in', 'Zoom in (Ctrl+=)', () => cv.zoomAt(cv.zoom * 1.25), { size: 'sm' })));

  const cv = createCanvas({
    page, assetURL, icons: () => ICONS,
    begin: (label) => history.checkpoint(label, { merge: false }),
    changed: (what) => after(what),
    makeItem,
    add: (item, o = {}) => { page().items.push(item); if (!o.keepTool) setTool('select'); after('add'); },
    remove: (ids) => { for (const id of ids) { const f = M.findItem(page(), id); if (f) f.list.splice(f.index, 1); } cleanGroups(); after('remove'); },
    onSelection: () => { props.render(); panels.refresh('select'); },
    onTool: (t) => { for (const [id, b] of Object.entries(toolBtns)) b.classList.toggle('on', id === t); shapeBtn.classList.toggle('on', t.startsWith('shape:')); },
    onMode: (m) => { const txt = { text: 'Typing. Press Esc or click outside to finish.', crop: 'Cropping. Drag the photo to move it, drag the corners to change the frame, scroll to zoom. Esc or double-click when done.', nodes: 'Editing points. Drag points and handles; click the line to add a point; double-click a point to make it sharp or smooth. Esc when done.', pen: 'Pen. Click for corners, drag for curves. Click the first point to close; Enter or double-click to finish.' }[m]; modeHint.textContent = txt || ''; modeHint.style.display = txt ? '' : 'none'; },
    onZoom: (z) => { zoomPct.textContent = Math.round(z * 100) + '%'; },
    onContextMenu: (e) => canvasMenu(e),
    onDropFiles: (files, p, hit) => importPhotos(files.filter((f) => f.type.startsWith('image/')), p, hit),
    onDropElement: (spec, p, hit) => addElement(spec, p, hit),
    onEmptyFrame: (id) => { const it = M.findItem(page(), id)?.item; if (it) replacePhoto(it); },
    onTextShortcut: (k) => textShortcut(k),
    onFontsLoaded: () => thumbsSoon(),
    pencil: () => pencil,
    accentColor: () => accent(),
  });
  const D = {
    project, icons: ICONS, cv, pencil, TEXT_STYLES,
    doc: () => doc, page, pageIndex: () => pi, sel, edit, assetURL,
    brand: () => st.brand, saveBrand: () => project.touch('design'),
    docColors: () => (doc ? M.colorsUsed(doc.pages) : []),
    recolor: (a, b) => M.recolor(doc.pages, { [a.toLowerCase()]: b }),
    setTool: (t) => setTool(t), addElement: (spec, at, hit) => addElement(spec, at, hit),
    applyTemplate: (t) => applyTemplate(t), importPhotos: (files) => importPhotos(files), genImage, setBackgroundPhoto,
    applyPalette, applyBrandFonts, useBrandColor, paletteFromPhoto: (it) => paletteFromPhoto(it), paletteFromAsset,
    setPageSize, openResize, replacePhoto, removeBg, photoAsBackground, pickBgPhoto, shapeToFrame,
    group, ungroup, arrange, align, alignToPage, distribute, duplicate, remove: removeSel, lock, flip, moveLayer,
    iconPicker, applyTextStyle, panelToggled: () => setTimeout(() => cv.refreshOverlay(), 0),
  };
  const panels = createPanels(D);
  const props = createProps(D);
  const canvasWrap = h('div.dz-canvas-wrap', cv.el, modeHint);
  const editor = h('div.dz-editor', panels.rail, panels.panel, h('div.dz-center', toolbar, canvasWrap, pagesBar), props.el);
  const start = h('div.dz-start', { style: { display: 'none' } });
  const el = h('div.dz', editor, start);

  /* ---------------- Designs ---------------- */
  function newDesign({ w = 1080, h: hh = 1080, title, pageData } = {}) {
    const d = M.newDesign(title || 'Untitled design', w, hh);
    if (pageData) d.pages = [pageData];
    st.designs.unshift(d); touch(); openDesign(d.id); return d;
  }
  async function openDesign(id) {
    const d = st.designs.find((x) => x.id === id); if (!d) return;
    doc = d; st.active = id; pi = 0; history.clear(); clip = clip || null;
    showStart(false); titleInput.value = doc.title; cv.select([]); setTool('select');
    await preloadAssets(doc.pages); cv.resetFit(); renderAll();
  }
  function renderAll() { if (!doc) return; cv.render(); renderPages(); props.render(); panels.refresh('all'); syncSize(); titleInput.value = doc.title; }
  function syncSize() { const pg = page(); if (!pg) return; const f = M.formatFor(pg.w, pg.h); resizeBtn.dataset.tip = `Now ${f ? f.name.replace(/ \(.+\)/, '') + ', ' : ''}${f?.print || `${pg.w} × ${pg.h} px`}. Resize for another use`; }

  function showStart(on) {
    start.style.display = on ? '' : 'none'; editor.style.visibility = on ? 'hidden' : '';
    if (on) { cv.exitMode(); drawStart(); }
  }
  function drawStart() {
    clear(start);
    const inner = h('div.dz-start-inner', h('h1', 'What will you design today?'), h('div.sub', 'Pick a size to start from a blank page, or start from a template. You can change the size later.'));
    const fmts = h('div.dz-fmts', START_FORMATS.map((id) => {
      const f = M.formatById(id); const k = Math.min(64 / f.w, 60 / f.h); const [c1, c2] = FMT_COLORS[f.group] || ['#4f86ff', '#8b5cf6'];
      return h('button', { type: 'button', class: 'dz-fmt', onclick: () => newDesign({ w: f.w, h: f.h, title: f.name.replace(/ \(.+\)/, '') }) },
        h('div.box', h('span', { style: { width: Math.round(f.w * k) + 'px', height: Math.round(f.h * k) + 'px', background: `linear-gradient(135deg, ${c1}, ${c2})` } })), h('div.nm', f.name), h('div.sz', f.print || `${f.w} × ${f.h} px`));
    }));
    const cw = num({ value: 1200, min: 16, max: 8000, width: 80 }), ch = num({ value: 800, min: 16, max: 8000, width: 80 });
    const custom = h('div.dz-custom', 'Custom size:', cw, '×', ch, 'px', button({ label: 'Create', size: 'sm', variant: 'primary', onClick: () => newDesign({ w: Math.round(+cw.value || 1200), h: Math.round(+ch.value || 800), title: 'Custom design' }) }));
    inner.append(fmts, custom);
    if (st.designs.length) {
      const mine = h('div.dz-mine');
      for (const d of st.designs) {
        const pg = d.pages[0]; const card = h('button', { type: 'button', class: 'dz-card', onclick: () => openDesign(d.id) },
          h('div.pv', { innerHTML: R.pageSVG(pg, { idp: 'm' + d.id + '_', icons: ICONS, assetURL }, { width: 160, height: Math.round(160 * pg.h / pg.w) }) }),
          h('div.nm', d.title), h('div.meta', `${d.pages.length} page${d.pages.length > 1 ? 's' : ''} · ${fmtDate(d.updated || d.created)}`));
        card.addEventListener('contextmenu', (e) => contextMenu(e, [{ label: 'Open', icon: 'folder-open', onClick: () => openDesign(d.id) }, { label: 'Rename…', icon: 'pencil', onClick: async () => { const t = await ask({ title: 'Rename design', value: d.title }); if (t?.trim()) { d.title = t.trim(); touch(); drawStart(); } } }, { label: 'Make a copy', icon: 'copy', onClick: () => { const c = copyDesign(d); st.designs.unshift(c); touch(); drawStart(); } }, '-', { label: 'Delete', icon: 'trash', danger: true, onClick: () => deleteDesign(d) }]));
        mine.append(card);
      }
      inner.append(h('h2', 'Your designs'), mine);
    }
    const tpls = h('div.dz-start-tpls', TEMPLATES.map((t) => { const pg = t.build(); const f = M.formatById(t.format); return h('button', { type: 'button', class: 'dz-card', onclick: () => { const p2 = t.build(); newDesign({ w: p2.w, h: p2.h, title: t.name, pageData: p2 }); } }, h('div.pv', { innerHTML: R.pageSVG(pg, { idp: 's' + t.id + '_', icons: ICONS }, { width: 150, height: Math.round(150 * pg.h / pg.w) }) }), h('div.nm', t.name), h('div.meta', f?.name || '')); }));
    inner.append(h('h2', 'Start from a template'), tpls);
    if (doc) inner.prepend(h('div', button({ icon: 'arrow-left', label: 'Back to ' + doc.title, size: 'sm', variant: 'ghost', onClick: () => showStart(false) })));
    start.append(inner);
  }
  function copyDesign(d) { const c = JSON.parse(JSON.stringify(d)); c.id = M.uid(); c.title = d.title + ' (copy)'; c.created = c.updated = Date.now(); for (const pg of c.pages) { pg.id = M.uid(); M.walk(pg.items, (it) => { it.id = M.uid(); }); } return c; }
  async function deleteDesign(d) {
    if (!(await confirmDialog({ title: 'Delete this design?', message: `“${d.title}” will be deleted. Its photos stay in the project.`, okLabel: 'Delete', danger: true }))) return;
    st.designs = st.designs.filter((x) => x !== d); if (doc === d) { doc = null; st.active = null; } touch(); drawStart(); showStart(true);
  }

  /* ---------------- Pages ---------------- */
  function renderPages() {
    if (!doc) return; clear(pagesList);
    doc.pages.forEach((pg, i) => {
      const th = h('div', { class: 'dz-pg' + (i === pi ? ' on' : ''), title: `Page ${i + 1}`, innerHTML: R.pageSVG(pg, { idp: 'pg' + i + '_', icons: ICONS, assetURL }, { width: Math.round(62 * pg.w / pg.h), height: 62 }), onclick: () => setPage(i) });
      th.append(h('span.n', String(i + 1)));
      th.addEventListener('contextmenu', (e) => contextMenu(e, pageMenu(i)));
      pagesList.append(th);
    });
    pagesList.append(h('button.dz-addpg', { type: 'button', dataset: { tip: 'Add a page' }, onclick: () => addPage() }, icon('plus', 18)));
  }
  const pageMenu = (i) => [{ label: 'Add a page after this', icon: 'plus', onClick: () => addPage(i) }, { label: 'Duplicate page', icon: 'copy', onClick: () => duplicatePage(i) }, '-', { label: 'Move left', icon: 'arrow-left', disabled: i === 0, onClick: () => movePage(i, -1) }, { label: 'Move right', icon: 'arrow-right', disabled: i === doc.pages.length - 1, onClick: () => movePage(i, 1) }, '-', { label: 'Delete page', icon: 'trash', danger: true, disabled: doc.pages.length < 2, onClick: () => deletePage(i) }];
  function setPage(i) { if (!doc || i === pi) return; cv.exitMode(); pi = clamp(i, 0, doc.pages.length - 1); cv.select([]); cv.render(); renderPages(); props.render(); panels.refresh('all'); syncSize(); }
  function addPage(after = pi, pageData) {
    const cur = page(); const pg = pageData || M.newPage(cur.w, cur.h);
    edit('Add page', () => { doc.pages.splice(after + 1, 0, pg); }); setPage(after + 1); return pg;
  }
  function duplicatePage(i) { const c = JSON.parse(JSON.stringify(doc.pages[i])); c.id = M.uid(); M.walk(c.items, (it) => { it.id = M.uid(); }); edit('Duplicate page', () => { doc.pages.splice(i + 1, 0, c); }); setPage(i + 1); }
  function movePage(i, d) { const j = i + d; if (j < 0 || j >= doc.pages.length) return; edit('Move page', () => { const [p] = doc.pages.splice(i, 1); doc.pages.splice(j, 0, p); }); pi = j; renderAll(); }
  function deletePage(i) { if (doc.pages.length < 2) return; edit('Delete page', () => { doc.pages.splice(i, 1); }); pi = clamp(pi >= i ? pi - 1 : pi, 0, doc.pages.length - 1); cv.select([]); renderAll(); toast(`Page ${i + 1} deleted.`, { action: { label: 'Undo', onClick: () => history.undo() } }); }

  /* ---------------- Tools and selection ---------------- */
  function setTool(t) { cv.setTool(t); }
  function selectAll() { const items = (cv.scope ? M.findItem(page(), cv.scope)?.item.children : page().items) || []; cv.select(items.filter((it) => !it.locked && !it.hidden).map((it) => it.id), { keepScope: true }); }
  function invertSelection() {
    if (!doc) return; const cur = new Set(cv.selection); const items = (cv.scope ? M.findItem(page(), cv.scope)?.item.children : page().items) || [];
    const ids = items.filter((it) => !cur.has(it.id) && !it.locked && !it.hidden).map((it) => it.id);
    cv.select(ids, { keepScope: true }); toast(ids.length ? `Selected the other ${ids.length} item${ids.length > 1 ? 's' : ''} on this page.` : 'Nothing else to select on this page.');
  }
  function cleanGroups() { // groups left with one child dissolve; empty ones go
    const fix = (list) => { for (let i = list.length - 1; i >= 0; i--) { const it = list[i]; if (it.type !== 'group') continue; fix(it.children); if (!it.children.length) list.splice(i, 1); else if (it.children.length === 1) list.splice(i, 1, it.children[0]); else M.fitGroup(it); } };
    fix(page().items);
  }

  /* ---------------- Adding things ---------------- */
  function placeAt(it, at) { const c = at || { x: page().w / 2, y: page().h / 2 }; it.x = c.x - it.w / 2; it.y = c.y - it.h / 2; return it; }
  function addItems(items, label = 'Add') {
    edit(label, () => { page().items.push(...items); });
    setTool('select'); cv.select(items.map((i) => i.id)); return items;
  }
  function textItem(role, text, o = {}) {
    const pg = page(); const S = Math.min(pg.w, pg.h);
    const spec = { heading: { size: S * 0.1, weight: 800, font: st.brand.heading || 'Montserrat' }, subheading: { size: S * 0.055, weight: 600, font: st.brand.heading || st.brand.body || 'Inter' }, body: { size: S * 0.035, weight: 400, font: st.brand.body || 'Inter' } }[role] || { size: S * 0.06, weight: 400 };
    const it = makeItem('text', { text, autoW: true, align: 'center', ...spec, size: Math.max(8, Math.round(spec.size)), ...o });
    it.weight = nearestWeight(it.font, it.weight); R.fitText(it);
    it.autoW = false; it.w = Math.min(pg.w * 0.9, Math.ceil(it.w) + 4); R.fitText(it); return it;
  }
  async function addElement(spec, at, hitId) {
    if (!doc) return; const pg = page(); const S = Math.min(pg.w, pg.h);
    if (spec.kind === 'shape') {
      const s = Math.round(S * 0.32); const ratio = { arrow: 1.8, semicircle: 2, parallelogram: 1.5, speech: 1.25 }[spec.shape] || 1;
      const it = makeItem('shape', { shape: spec.shape, w: s * (ratio > 1 ? Math.sqrt(ratio) : 1), h: s / (ratio > 1 ? Math.sqrt(ratio) : 1) });
      if (spec.radius) it.radius = Math.round(Math.min(it.w, it.h) * spec.radius);
      addItems([placeAt(it, at)], 'Add shape');
    } else if (spec.kind === 'line') {
      const L = S * 0.4; const c = at || { x: pg.w / 2, y: pg.h / 2 };
      const it = makeItem('line', { x: 0, y: 0, pts: [[c.x - L / 2, c.y], [c.x + L / 2, c.y]], start: spec.start || 'none', end: spec.end || 'none' });
      if (spec.dash) it.stroke.dash = spec.dash; M.normalizeLine(it); addItems([it], 'Add line');
    } else if (spec.kind === 'curve') {
      const L = S * 0.4; const c = at || { x: pg.w / 2, y: pg.h / 2 };
      const it = makeItem('path', { x: 0, y: 0, w: 1, h: 1, closed: false, fill: { type: 'none' }, name: 'Curved line', nodes: [{ x: c.x - L / 2, y: c.y + L * 0.15, ix: null, iy: null, ox: c.x - L / 6, oy: c.y - L * 0.45 }, { x: c.x + L / 2, y: c.y - L * 0.15, ix: c.x + L / 6, iy: c.y + L * 0.45, ox: null, oy: null }] });
      M.normalizePath(it); addItems([it], 'Add line');
    } else if (spec.kind === 'frame') {
      const s = Math.round(S * 0.42); const it = M.newItem('image', { w: s, h: spec.mask === 'semicircle' ? s / 2 : s, mask: spec.mask || null, radius: spec.mask === 'rect' ? Math.round(s * 0.12) : 0, ...(shapeDefaults(spec.mask)) });
      addItems([placeAt(it, at)], 'Add photo frame');
    } else if (spec.kind === 'icon') {
      const s = Math.round(S * 0.18); addItems([placeAt(M.newItem('icon', { icon: spec.icon, w: s, h: s, color: ink(), sw: 2 }), at)], 'Add icon');
    } else if (spec.kind === 'text') {
      const it = placeAt(textItem(spec.role, spec.text || { heading: 'Add a heading', subheading: 'Add a subheading', body: 'Add a little bit of body text' }[spec.role] || 'Your text'), at);
      addItems([it], 'Add text'); setTimeout(() => cv.startTextEdit(it.id, { selectAll: true }), 30);
    } else if (spec.kind === 'pair') {
      const p = FONT_PAIRS.find((x) => x.name === spec.pair) || FONT_PAIRS[0];
      const a = textItem('heading', 'Heading goes here', { font: p.head, weight: p.headW, size: Math.round(S * 0.09) });
      const b = textItem('body', 'Add a little text to go with it.', { font: p.body, weight: p.bodyW });
      const gap = S * 0.025; const c = at || { x: pg.w / 2, y: pg.h / 2 }; const total = a.h + gap + b.h;
      a.x = c.x - a.w / 2; a.y = c.y - total / 2; b.x = c.x - b.w / 2; b.y = a.y + a.h + gap;
      addItems([M.newItem('group', { children: [a, b], name: p.name + ' text' })], 'Add text');
    } else if (spec.kind === 'photo') await addPhoto(spec.asset, at, hitId);
  }
  async function imageSize(assetId) {
    const u = await project.assets.url(assetId); if (!u) return null;
    try { const img = await loadImage(u); return { iw: img.naturalWidth, ih: img.naturalHeight }; } catch { return null; }
  }
  async function addPhoto(assetId, at, hitId) {
    const size = await imageSize(assetId); if (!size) { toast('That photo could not be opened.', { kind: 'error' }); return; }
    const pg = page();
    // Dropped on (or added while picking) an empty or filled photo frame: the photo goes into the frame.
    const target = [hitId, ...cv.selection].map((id) => id && M.findItem(pg, id)?.item).find((it) => it?.type === 'image');
    if (target && (hitId === target.id || !target.asset)) {
      edit('Fill photo frame', () => { Object.assign(target, { asset: assetId, ...size, crop: { x: 0, y: 0, w: 1, h: 1 } }); M.fitCrop(target); });
      cv.select([target.id]); return target;
    }
    const k = Math.min((pg.w * 0.6) / size.iw, (pg.h * 0.6) / size.ih, 1);
    const it = placeAt(M.newItem('image', { asset: assetId, ...size, w: Math.round(size.iw * k), h: Math.round(size.ih * k) }), at);
    addItems([it], 'Add photo'); return it;
  }
  async function importPhotos(files, at, hitId) {
    if (!files?.length) return; let first = true;
    for (const f of files) { const rec = await project.assets.add(f, { type: 'image' }); await addPhoto(rec.id, at, first ? hitId : null); first = false; if (at) at = { x: at.x + 24, y: at.y + 24 }; }
    panels.refresh('assets');
  }
  async function replacePhoto(it) {
    const files = await pickFiles({ accept: 'image/*' }); if (!files?.length) return;
    const rec = await project.assets.add(files[0], { type: 'image' }); const size = await imageSize(rec.id); if (!size) return;
    edit('Replace photo', () => { Object.assign(it, { asset: rec.id, ...size, crop: { x: 0, y: 0, w: 1, h: 1 } }); M.fitCrop(it); });
    panels.refresh('assets');
  }
  async function setBackgroundPhoto(assetId) { await project.assets.url(assetId); edit('Background photo', () => { page().bg = { type: 'image', asset: assetId }; }); }
  async function pickBgPhoto() { const files = await pickFiles({ accept: 'image/*' }); if (!files?.length) return; const rec = await project.assets.add(files[0], { type: 'image' }); await setBackgroundPhoto(rec.id); panels.refresh('assets'); }
  function photoAsBackground(it) { if (!it.asset) return; edit('Use as background', () => { page().bg = { type: 'image', asset: it.asset }; const f = M.findItem(page(), it.id); if (f) f.list.splice(f.index, 1); cleanGroups(); }); cv.select([]); }
  function shapeToFrame(it) {
    const f = M.findItem(page(), it.id); if (!f) return;
    const fr = M.newItem('image', { x: it.x, y: it.y, w: it.w, h: it.h, rot: it.rot, mask: it.shape === 'rect' ? (it.radius ? 'rect' : null) : it.shape, radius: it.radius, points: it.points, inner: it.inner, sides: it.sides, stroke: it.stroke, shadow: it.shadow, opacity: it.opacity });
    edit('Photo frame', () => { f.list.splice(f.index, 1, fr); }); cv.select([fr.id]); toast('Now drop a photo on it, or choose one on the right.');
  }
  async function genImage() {
    const prompt = await ask({ title: 'Create an image with AI', label: 'Describe the picture you want.', placeholder: 'a cozy coffee shop at sunrise, warm light, photo' }); if (!prompt?.trim()) return;
    const pg = page(); const busy = toast('Creating your image…', { ms: 0 });
    try { const [blob] = await ai.image({ prompt, size: pg.w > pg.h * 1.2 ? '1536x1024' : pg.h > pg.w * 1.2 ? '1024x1536' : '1024x1024' }); const rec = await project.assets.add(blob, { name: prompt.slice(0, 40) + '.png', type: 'image' }); await addPhoto(rec.id); panels.refresh('assets'); }
    catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }

  /* ---------------- Arranging ---------------- */
  function removeSel() { const ids = cv.selection; if (!ids.length) return; edit('Delete', () => { for (const id of ids) { const f = M.findItem(page(), id); if (f && !f.item.locked) f.list.splice(f.index, 1); } cleanGroups(); }); cv.select([]); }
  function duplicate() { if (!cv.selection.length) return; history.checkpoint('Duplicate', { merge: false }); cv.duplicateSelection(true); after('add'); }
  function lock() { const items = sel(); if (!items.length) return; const v = !items.every((x) => x.locked); edit(v ? 'Lock' : 'Unlock', () => { for (const it of items) it.locked = v; }); }
  function siblings() { const fs = cv.selection.map((id) => M.findItem(page(), id)).filter(Boolean); if (!fs.length) return null; const list = fs[0].list; return fs.every((f) => f.list === list) ? { list, fs } : null; }
  function group() {
    const s = siblings(); if (!s || s.fs.length < 2) { toast('Select two or more things to group them.'); return; }
    const items = s.fs.map((f) => f.item); const idx = Math.max(...s.fs.map((f) => f.index)) - (items.length - 1);
    const g = M.newItem('group', { children: s.list.filter((it) => items.includes(it)) });
    edit('Group', () => { for (let i = s.list.length - 1; i >= 0; i--) if (items.includes(s.list[i])) s.list.splice(i, 1); s.list.splice(Math.max(0, idx), 0, g); });
    cv.select([g.id]);
  }
  function ungroup() {
    const groups = sel().filter((it) => it.type === 'group'); if (!groups.length) return; const ids = [];
    edit('Ungroup', () => { for (const g of groups) { const f = M.findItem(page(), g.id); f.list.splice(f.index, 1, ...g.children); ids.push(...g.children.map((c) => c.id)); } });
    cv.scope = null; cv.select(ids);
  }
  function arrange(dir) {
    const s = siblings(); if (!s) return;
    edit('Arrange', () => {
      const items = s.fs.map((f) => f.item); const list = s.list;
      if (dir === 'front' || dir === 'back') { const rest = list.filter((it) => !items.includes(it)); const moved = list.filter((it) => items.includes(it)); list.splice(0, list.length, ...(dir === 'front' ? [...rest, ...moved] : [...moved, ...rest])); }
      else if (dir === 'forward') { for (let i = list.length - 2; i >= 0; i--) if (items.includes(list[i]) && !items.includes(list[i + 1])) [list[i], list[i + 1]] = [list[i + 1], list[i]]; }
      else { for (let i = 1; i < list.length; i++) if (items.includes(list[i]) && !items.includes(list[i - 1])) [list[i], list[i - 1]] = [list[i - 1], list[i]]; }
    });
  }
  function moveBy(items, dx, dy) { for (const it of items) if (!it.locked) M.moveItem(it, dx, dy); }
  function align(where) {
    const items = sel(); if (items.length < 2) return alignToPage(where); const U = M.unionBox(items);
    edit('Align', () => { for (const it of items) { const b = M.aabb(it); moveBy([it], where === 'left' ? U.x - b.x : where === 'right' ? U.x + U.w - b.x - b.w : where === 'hcenter' ? U.x + U.w / 2 - b.x - b.w / 2 : 0, where === 'top' ? U.y - b.y : where === 'bottom' ? U.y + U.h - b.y - b.h : where === 'vcenter' ? U.y + U.h / 2 - b.y - b.h / 2 : 0); } });
  }
  function alignToPage(where) {
    const items = sel(); if (!items.length) return; const U = M.unionBox(items); const pg = page();
    const dx = where === 'left' ? -U.x : where === 'right' ? pg.w - U.x - U.w : where === 'hcenter' ? pg.w / 2 - U.x - U.w / 2 : 0;
    const dy = where === 'top' ? -U.y : where === 'bottom' ? pg.h - U.y - U.h : where === 'vcenter' ? pg.h / 2 - U.y - U.h / 2 : 0;
    edit('Align to page', () => moveBy(items, dx, dy));
  }
  function distribute(axis) {
    const items = sel(); if (items.length < 3) return;
    const boxes = items.map((it) => ({ it, b: M.aabb(it) })).sort((a, b) => (axis === 'x' ? a.b.x - b.b.x : a.b.y - b.b.y));
    const first = boxes[0].b, last = boxes[boxes.length - 1].b; const size = boxes.reduce((s, x) => s + (axis === 'x' ? x.b.w : x.b.h), 0);
    const gap = ((axis === 'x' ? last.x + last.w - first.x : last.y + last.h - first.y) - size) / (boxes.length - 1);
    edit('Space evenly', () => { let pos = axis === 'x' ? first.x : first.y; for (const { it, b } of boxes) { moveBy([it], axis === 'x' ? pos - b.x : 0, axis === 'y' ? pos - b.y : 0); pos += (axis === 'x' ? b.w : b.h) + gap; } });
  }
  function flip(axis) {
    const items = sel(); if (!items.length) return;
    edit('Flip', () => {
      const flipOne = (it, cx, cy) => {
        if (it.type === 'group') { for (const c of it.children) flipOne(c, cx, cy); M.fitGroup(it); return; }
        const c = M.center(it); if (axis === 'x') { it.x = 2 * cx - c.x - it.w / 2; it.flipX = !it.flipX; it.rot = M.normDeg(-(it.rot || 0)); } else { it.y = 2 * cy - c.y - it.h / 2; it.flipY = !it.flipY; it.rot = M.normDeg(-(it.rot || 0)); }
      };
      for (const it of items) { if (it.locked) continue; const c = M.center(it); flipOne(it, c.x, c.y); }
    });
  }
  function moveLayer(id, targetId) {
    const pg = page(); const a = M.findItem(pg, id), b = M.findItem(pg, targetId); if (!a || !b) return;
    if (M.walk([a.item], (x) => x.id !== targetId) === false) return; // can't drop a group into itself
    edit('Change order', () => { a.list.splice(a.index, 1); const t = M.findItem(pg, targetId); t.list.splice(t.index + 1, 0, a.item); cleanGroups(); });
  }
  function nudge(dx, dy) { const items = sel().filter((x) => !x.locked); if (!items.length) return; edit('Nudge', () => moveBy(items, dx, dy), { merge: true }); }

  /* ---------------- Copy and paste ---------------- */
  function copySel(cut = false) { const items = sel(); if (!items.length) return false; clip = { items: JSON.parse(JSON.stringify(items)), page: page().id }; pasteN = 0; if (cut) removeSel(); return true; }
  function paste() {
    if (!clip?.items.length) return false; pasteN++;
    const off = clip.page === page().id ? 20 * pasteN : 0; const items = clip.items.map((it) => { const c = M.cloneItem(it); M.moveItem(c, off, off); return c; });
    addItems(items, 'Paste'); return true;
  }
  el.addEventListener('copy', (e) => { if (isTyping(e) || !doc || cv.mode === 'text') return; if (copySel()) { e.preventDefault(); e.clipboardData.setData('text/plain', sel().filter((x) => x.type === 'text').map((x) => x.text).join('\n')); } });
  el.addEventListener('cut', (e) => { if (isTyping(e) || !doc || cv.mode === 'text') return; if (copySel(true)) e.preventDefault(); });
  el.addEventListener('paste', async (e) => {
    if (isTyping(e) || !doc || cv.mode === 'text') return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); await importPhotos(files, cv.pagePointAtCenter()); return; }
    if (clip?.items.length) { e.preventDefault(); paste(); return; }
    const text = e.clipboardData?.getData('text/plain'); if (text?.trim()) { e.preventDefault(); addItems([placeAt(textItem('body', text.trim().slice(0, 2000)))], 'Paste text'); }
  });

  /* ---------------- Text helpers ---------------- */
  function textShortcut(k) {
    const ts = sel().filter((x) => x.type === 'text'); if (!ts.length) return;
    edit({ b: 'Bold', i: 'Italic', u: 'Underline' }[k], () => { for (const t of ts) { if (k === 'b') t.weight = t.weight >= 700 ? 400 : nearestWeight(t.font, 700); if (k === 'i') t.italic = !t.italic; if (k === 'u') t.underline = !t.underline; R.fitText(t); } });
  }
  function applyTextStyle(id) {
    const s = TEXT_STYLES.find((x) => x.id === id); if (!s || !doc) return;
    const ts = sel().filter((x) => x.type === 'text');
    if (ts.length) { edit('Text style: ' + s.name, () => { for (const t of ts) s.apply(t); }); return; }
    const it = placeAt(textItem('heading', s.name)); s.apply(it); addItems([it], 'Add text');
  }

  /* ---------------- Colors ---------------- */
  function applyPalette(colors) {
    if (!doc) return; const map = M.paletteMap(doc.pages, colors);
    if (!Object.keys(map).length) { toast('Add some colored shapes or text first, then try a palette.'); return; }
    const ends = [...colors].sort((x, y) => M.luminance(x) - M.luminance(y));
    edit('Apply palette', () => { M.recolor(doc.pages, map); M.fixTextContrast(doc.pages, [ends[0], ends[ends.length - 1]]); }); // text stays easy to read
    toast('Recolored the design. Undo (Ctrl+Z) to go back.', { action: { label: 'Undo', onClick: () => history.undo() } });
  }
  function applyBrandFonts() {
    if (!doc) return; const head = st.brand.heading || 'Montserrat', body = st.brand.body || 'Inter';
    edit('Brand fonts', () => { for (const pg of doc.pages) { const texts = []; M.walk(pg.items, (it) => { if (it.type === 'text') texts.push(it); }); const big = Math.max(...texts.map((t) => t.size), 0); for (const t of texts) { t.font = t.size >= big * 0.6 ? head : body; t.weight = nearestWeight(t.font, t.weight); } } });
    R.clearTextCache();
  }
  function useBrandColor(c) {
    const items = sel(); if (!items.length) { toast('Select something to give it this color.'); return; }
    edit('Brand color', () => { for (const it of items) { if (it.type === 'icon') it.color = c; else if (it.type === 'line') it.stroke = { ...(it.stroke || {}), color: c }; else if ('fill' in it) it.fill = M.solid(c); } });
  }
  async function imageDataOf(assetId, max = 400) {
    const u = await project.assets.url(assetId); const img = await loadImage(u); const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height); return { data: x.getImageData(0, 0, c.width, c.height), canvas: c, img };
  }
  async function paletteFromAsset(assetId) { const { data } = await imageDataOf(assetId, 200); const cs = M.extractPalette(data, 6).slice(0, 5); return cs.sort((a, b) => M.luminance(a) - M.luminance(b)); }
  async function paletteFromPhoto(it) {
    let id = it?.asset || sel().find((x) => x.type === 'image' && x.asset)?.asset;
    if (!id) { const files = await pickFiles({ accept: 'image/*' }); if (!files?.length) return null; id = (await project.assets.add(files[0], { type: 'image' })).id; }
    const colors = await paletteFromAsset(id); panels.show('colors'); learn.signal('design.palette');
    setTimeout(() => panels.refresh('all'), 0); extractedHook(colors); return colors;
  }
  let extractedHook = () => {};

  /* ---------------- AI helpers ---------------- */
  async function removeBg(it) {
    if (!it?.asset) return; const busy = toast('Cutting out the main subject on this computer…', { ms: 0 });
    try {
      const { runAISelect, currentEngine } = await import('../../vision/aiselect.js');
      const { data, canvas } = await imageDataOf(it.asset, 1600);
      const m = await runAISelect({ engine: currentEngine() === 'sam' ? 'subject' : currentEngine(), image: data, canvas, cacheKey: 'design:' + it.asset });
      if (!m) throw new Error('No subject found in this photo.');
      const out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height; const x = out.getContext('2d'); x.drawImage(canvas, 0, 0);
      const d = x.getImageData(0, 0, out.width, out.height); for (let i = 0; i < m.length; i++) d.data[i * 4 + 3] = Math.round(d.data[i * 4 + 3] * Math.max(0, Math.min(1, m[i]))); x.putImageData(d, 0, 0);
      const blob = await new Promise((r) => out.toBlob(r, 'image/png'));
      const rec = await project.assets.add(blob, { name: 'Cutout.png', type: 'image' }); await project.assets.url(rec.id);
      edit('Remove background', () => { it.asset = rec.id; it.iw = out.width; it.ih = out.height; });
      learn.signal('design.cutout'); toast('Background removed. The original photo is still in Photos.', { kind: 'ok', action: { label: 'Undo', onClick: () => history.undo() } });
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  async function checkReadability() {
    const pg = page(); const texts = []; M.walk(pg.items, (it) => { if (it.type === 'text' && !it.hidden && it.text.trim()) texts.push(it); });
    if (!texts.length) { toast('There’s no text on this page to check.'); return; }
    const busy = toast('Checking how easy the text is to read…', { ms: 0 }); const issues = [];
    try {
      for (const t of texts) {
        const fg = solidOf(t.fill); const bg = await X.colorBehind(pg, M.aabb(t), t.id, exportOpts()); const ratio = M.contrastRatio(fg, bg);
        const large = t.size >= 24 || (t.size >= 18.7 && t.weight >= 700); const need = large ? 3 : 4.5;
        if (ratio < need && !(t.stroke?.width >= t.size * 0.04) && !t.bg) issues.push({ t, fg, bg, ratio, need });
      }
    } finally { busy(); }
    learn.signal('design.readability');
    if (!issues.length) { toast(`All ${texts.length} text item${texts.length > 1 ? 's are' : ' is'} easy to read on this page.`, { kind: 'ok' }); return; }
    const fix = (x) => { x.t.fill = M.solid(M.readableOn(x.fg, x.bg, x.need)); };
    const list = h('div.dz-issues', issues.map((x) => h('div.dz-issue', h('div.s', { style: { background: x.bg, color: x.fg } }, 'Aa'), h('div.t', h('div', x.t.text.split('\n')[0]), h('div', `Contrast ${x.ratio.toFixed(1)}:1, needs ${x.need}:1 to read easily`)),
      button({ label: 'Fix', size: 'sm', onClick: (e) => { edit('Fix readability', () => fix(x)); e.currentTarget.disabled = true; e.currentTarget.textContent = 'Fixed'; } }), button({ icon: 'locate', size: 'sm', variant: 'ghost', title: 'Show me', onClick: () => cv.select([x.t.id]) }))));
    modal({ title: `${issues.length} text item${issues.length > 1 ? 's are' : ' is'} hard to read`, width: 520, body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, h('div.muted', 'Text needs enough contrast with what’s behind it. “Fix” makes the text color lighter or darker just enough. You can always pick another color yourself.'), list),
      actions: [{ label: 'Close' }, { label: 'Fix all', primary: true, onClick: () => edit('Fix readability', () => issues.forEach(fix)) }] });
  }
  async function headlineIdeas() {
    const t = sel().find((x) => x.type === 'text') || (() => { let best = null; M.walk(page().items, (it) => { if (it.type === 'text' && (!best || it.size > best.size)) best = it; }); return best; })();
    if (!t) { toast('Add a heading first, then ask for ideas.'); return; }
    const tone = learn.pref('design.headlineTone', 'punchy'); const f = M.formatFor(page().w, page().h);
    const toneText = { punchy: 'short and punchy', friendly: 'warm and friendly', professional: 'clear and professional', playful: 'playful and fun' }[tone] || 'short and punchy';
    const busy = toast('Writing headline ideas…', { ms: 0 });
    try {
      const out = await ai.complete(`Write 6 different headline options for a ${f ? f.name.toLowerCase() : 'graphic design'} titled “${doc.title}”. The current headline is: “${t.text}”. Other text on the design: ${allTexts().filter((x) => x !== t.text).join(' | ').slice(0, 400) || 'none'}. Style: ${toneText}. Keep each under 8 words. Return one per line, no numbers, no quotes.`, { purpose: 'fast', effort: 'low' });
      const ideas = out.split('\n').map((l) => l.replace(/^[\s\-*•\d.)]+/, '').replace(/^["“]|["”]$/g, '').trim()).filter((l) => l && l.length < 90).slice(0, 6);
      if (!ideas.length) throw new Error('The AI didn’t return any ideas. Try again.');
      const m = modal({ title: 'Headline ideas', width: 460, body: h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, h('div.muted', 'Click one to use it. Your current text: “' + t.text.slice(0, 80) + '”.'), h('div.dz-ideas', ideas.map((s) => h('button', { type: 'button', onclick: () => { edit('Headline', () => { t.text = s; R.fitText(t); }); learn.signal('design.headlines'); m.close(); } }, s)))), actions: [{ label: 'Close' }] });
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  const allTexts = () => { const out = []; for (const pg of doc.pages) M.walk(pg.items, (it) => { if (it.type === 'text') out.push(it.text); }); return out; };
  async function askAIToDesign() {
    const topic = await ask({ title: 'Ask AI to lay out this page', label: 'What is it for? AI adds a background, a headline, text and a few shapes or icons that you can then change.', placeholder: 'a grand opening for my bakery on Saturday, 20% off everything' });
    if (!topic?.trim()) return; const f = M.formatFor(page().w, page().h);
    shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Lay out the current page (${f ? f.name : page().w + '×' + page().h + ' px'}) for: ${topic.trim()}. Use the design tools: set a background, add a clear headline, a short line of supporting text, and 2–4 shapes or icons for interest. Keep text big and readable, and leave some empty space.`);
  }
  function aiMenu() {
    const img = sel().find((x) => x.type === 'image' && x.asset);
    return [
      { header: 'Works on this computer' },
      { label: 'Check that text is easy to read', icon: 'eye', onClick: checkReadability },
      { label: 'Palette ideas', icon: 'palette', onClick: () => panels.show('colors') },
      { label: 'Colors from a photo…', icon: 'pipette', onClick: () => paletteFromPhoto(img) },
      { label: 'Remove photo background', icon: 'eraser', disabled: !img, hint: img ? '' : 'select a photo', onClick: () => removeBg(img) },
      { label: 'Resize for another use…', icon: 'scaling', onClick: () => openResize(resizeBtn) },
      '-', { header: 'Uses your AI model' },
      { label: 'Headline ideas…', icon: 'lightbulb', onClick: headlineIdeas },
      { label: 'Ask AI to lay out this page…', icon: 'sparkles', onClick: askAIToDesign },
      { label: 'Create an image…', icon: 'image-plus', onClick: genImage },
    ];
  }

  /* ---------------- Icon picker ---------------- */
  function iconPicker(anchor, onPick) {
    const grid = h('div.dz-icons'); const inp = h('input.input', { placeholder: 'Search 2,000+ icons', spellcheck: false });
    const fill = () => { clear(grid); const q = inp.value.trim(); const names = q ? searchIcons(ICONS, q).slice(0, 180) : ['star', 'heart', 'sparkles', 'sun', 'moon', 'leaf', 'coffee', 'gift', 'camera', 'phone', 'mail', 'map-pin', 'globe', 'calendar', 'clock', 'check', 'circle-check', 'arrow-right', 'thumbs-up', 'face-slightly-smiling', 'shopping-bag', 'tag', 'house', 'briefcase', 'trophy', 'award', 'crown', 'rocket', 'flame', 'zap'];
      for (const n of names) if (ICONS[n]) grid.append(h('button', { type: 'button', title: n.replace(/-/g, ' '), onclick: () => { onPick(n); p.close(); }, innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>` }));
      if (!grid.children.length) grid.append(h('div.muted', 'No icon matches.'));
    };
    inp.addEventListener('input', debounce(fill, 120)); inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') p.close(); });
    fill(); const p = popover(anchor, h('div.dz-iconpick', inp, grid), { width: 300, placement: 'left' }); setTimeout(() => inp.focus(), 0);
  }

  /* ---------------- Resizing ---------------- */
  function setPageSize(w, hh) {
    w = Math.round(clamp(w, 16, 8000)); hh = Math.round(clamp(hh, 16, 8000)); if (!doc || (w === page().w && hh === page().h)) return;
    edit('Resize', () => { for (const pg of doc.pages) M.resizePage(pg, w, hh); }); cv.resetFit(); syncSize();
  }
  function openResize(anchor) {
    if (!doc) return; const pg = page(); let pick = M.formatFor(pg.w, pg.h)?.id || null;
    const cw = num({ value: pg.w, min: 16, max: 8000, width: 74, onChange: () => { pick = null; sync(); } }), ch = num({ value: pg.h, min: 16, max: 8000, width: 74, onChange: () => { pick = null; sync(); } });
    const list = h('div.dz-resize-list'); const radios = [];
    for (const g of [...new Set(M.FORMATS.map((f) => f.group))]) {
      list.append(h('div.g', g));
      for (const f of M.FORMATS.filter((x) => x.group === g)) { const r = h('input', { type: 'radio', name: 'dz-resize', checked: f.id === pick, onchange: () => { pick = f.id; cw.value = f.w; ch.value = f.h; } }); radios.push(r); list.append(h('label', r, f.name, h('small', f.print || `${f.w} × ${f.h}`))); }
    }
    const sync = () => radios.forEach((r) => { r.checked = false; });
    const target = () => { const f = M.formatById(pick); return f ? { w: f.w, h: f.h, name: f.name.replace(/ \(.+\)/, '') } : { w: Math.round(+cw.value), h: Math.round(+ch.value), name: `${Math.round(+cw.value)} × ${Math.round(+ch.value)}` }; };
    const p = popover(anchor, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('div', { style: { fontWeight: '600' } }, 'Resize for another use'), h('div.muted', { style: { fontSize: '12px' } }, 'Everything is scaled and moved to fit the new size. Backgrounds and bands stretch edge to edge.'),
      list, h('div.dz-custom', 'Custom:', cw, '×', ch, 'px'),
      h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
        button({ label: 'Resize this design', size: 'sm', onClick: () => { const t = target(); p.close(); setPageSize(t.w, t.h); } }),
        button({ label: 'Make a resized copy', size: 'sm', variant: 'primary', onClick: async () => { const t = target(); p.close(); const c = copyDesign(doc); c.title = doc.title + ' (' + t.name + ')'; for (const pg2 of c.pages) M.resizePage(pg2, t.w, t.h); st.designs.unshift(c); touch(); await openDesign(c.id); toast('Made a resized copy. The original is in All designs.', { kind: 'ok' }); } }))), { width: 340 });
  }

  /* ---------------- Templates ---------------- */
  function applyTemplate(t) {
    if (!doc) { const pg = t.build(); newDesign({ w: pg.w, h: pg.h, title: t.name, pageData: pg }); return; }
    const cur = page(); const pg = t.build();
    if (pg.w !== cur.w || pg.h !== cur.h) M.resizePage(pg, cur.w, cur.h);
    if (!cur.items.length) { edit('Use template', () => { cur.bg = pg.bg; cur.items = pg.items; }); cv.select([]); }
    else { addPage(pi, pg); toast(`Added “${t.name}” as page ${pi + 1}.`); }
    preloadAssets([page()]);
  }

  /* ---------------- Download ---------------- */
  function openDownload(anchor) {
    if (!doc) return; const pg = page(); const fmt = M.formatFor(pg.w, pg.h); const print = !!fmt?.print;
    let type = print ? 'pdf' : 'png', scale = print ? 300 / 96 : 1, transparent = false, which = 'all';
    const body = h('div.dz-dl'); const draw = () => {
      clear(body);
      const types = [['png', 'PNG', 'Sharp, best for most uses'], ['jpg', 'JPG', 'Smaller file, for photos'], ['pdf', 'PDF', 'For printing and sharing'], ['svg', 'SVG', 'Scales to any size']];
      body.append(h('div.lbl', 'File type'), h('div.types', types.map(([v, n, d]) => h('button', { type: 'button', class: v === type ? 'on' : '', onclick: () => { type = v; draw(); } }, h('b', n), h('small', d)))));
      if (type === 'png' || type === 'jpg') {
        const opts = [[1, '1×'], [2, '2×'], [3, '3×']]; if (print) opts.push([300 / 96, 'Print (300 DPI)']);
        body.append(h('div.lbl', 'Size'), segmented({ options: opts.map(([v, l]) => ({ value: v, label: l })), value: scale, onChange: (v) => { scale = v; draw(); } }), h('div.muted', { style: { fontSize: '12px' } }, `${Math.round(pg.w * scale)} × ${Math.round(pg.h * scale)} pixels`));
        if (type === 'png') body.append(toggle({ label: 'Transparent background', value: transparent, onChange: (v) => { transparent = v; } }));
      }
      if (type === 'pdf') body.append(h('div.muted', { style: { fontSize: '12px' } }, print ? `Pages come out at ${fmt.print}, with text and shapes kept sharp at any zoom.` : 'Each page becomes one PDF page at its own size, with sharp text.'));
      if (doc.pages.length > 1) body.append(h('div.lbl', 'Pages'), segmented({ options: [{ value: 'all', label: `All ${doc.pages.length} pages` }, { value: 'current', label: `Page ${pi + 1} only` }], value: which, onChange: (v) => { which = v; } }));
      body.append(button({ icon: 'download', label: 'Download', variant: 'primary', onClick: () => { p.close(); download({ type, scale, transparent, pages: which === 'all' ? doc.pages : [pg] }); } }));
    };
    draw(); const p = popover(anchor, body, { width: 310 });
  }
  const safeName = (s) => (s || 'Design').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Design';
  async function download({ type, scale = 1, transparent = false, pages }) {
    const name = safeName(doc.title); const busy = toast(`Preparing your ${type.toUpperCase()}…`, { ms: 0 });
    try {
      if (type === 'pdf') { const html = await X.pdfHTML(pages, exportOpts()); await platform.savePDF(html, name + '.pdf', { pageSize: { width: pages[0].w / 96, height: pages[0].h / 96 } }); return; }
      const one = async (pg) => (type === 'svg' ? new Blob([await X.standaloneSVG(pg, { ...exportOpts(), transparent })], { type: 'image/svg+xml' }) : X.pageImage(pg, { ...exportOpts(), type, scale, transparent }));
      if (pages.length === 1) { await platform.download(await one(pages[0]), `${name}.${type}`); return; }
      const files = []; for (let i = 0; i < pages.length; i++) files.push({ name: `${name}-${i + 1}.${type}`, data: await one(pages[i]), compress: type === 'svg' });
      await platform.download(await zip(files), `${name}.zip`);
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  const pagePNG = (pg = page(), scale = 1) => X.pageImage(pg, { ...exportOpts(), type: 'png', scale });

  /* ---------------- Context menu ---------------- */
  function canvasMenu(e) {
    const items = sel(); const one = items.length === 1 ? items[0] : null; const p = cv.pagePointAtCenter();
    if (!items.length) {
      return contextMenu(e, [
        { label: 'Paste', icon: 'clipboard', shortcut: 'Ctrl+V', disabled: !clip, onClick: paste },
        { label: 'Select all', icon: 'square-dashed-mouse-pointer', shortcut: 'Ctrl+A', onClick: selectAll },
        '-', { label: 'Add text', icon: 'type', onClick: () => addElement({ kind: 'text', role: 'heading' }) },
        { label: 'Add a photo…', icon: 'image-plus', onClick: async () => { const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) importPhotos(f); } },
        { label: 'Background color…', icon: 'paint-bucket', onClick: () => { cv.select([]); props.render(); } },
        '-', { label: 'Add a page', icon: 'plus', onClick: () => addPage() }, { label: 'Fit to window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => cv.fit() },
        { label: 'Check that text is easy to read', icon: 'eye', onClick: checkReadability },
      ]);
    }
    void p;
    const locked = items.every((x) => x.locked);
    contextMenu(e, [
      ...(one?.type === 'text' ? [{ label: 'Edit text', icon: 'text-cursor', shortcut: 'Enter', onClick: () => cv.startTextEdit(one.id, { selectAll: false }) }, { label: 'Headline ideas…', icon: 'lightbulb', onClick: headlineIdeas }, '-'] : []),
      ...(one?.type === 'image' ? [one.asset ? { label: 'Crop', icon: 'crop', onClick: () => cv.enterCrop(one.id) } : null, { label: one.asset ? 'Replace photo…' : 'Choose a photo…', icon: 'replace', onClick: () => replacePhoto(one) }, one.asset ? { label: 'Remove background', icon: 'eraser', onClick: () => removeBg(one) } : null, one.asset ? { label: 'Use as page background', icon: 'layout-template', onClick: () => photoAsBackground(one) } : null, '-'] : []),
      ...(one?.type === 'path' ? [{ label: 'Edit points', icon: 'spline', onClick: () => cv.enterNodes(one.id) }, '-'] : []),
      ...(one?.type === 'group' ? [{ label: 'Ungroup', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', onClick: ungroup }, '-'] : []),
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: () => copySel() }, { label: 'Paste', icon: 'clipboard', shortcut: 'Ctrl+V', disabled: !clip, onClick: paste },
      { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', onClick: duplicate }, { label: 'Delete', icon: 'trash', shortcut: 'Delete', danger: true, disabled: locked, onClick: removeSel },
      '-',
      { label: 'Arrange', icon: 'layers', submenu: [{ label: 'Bring to front', icon: 'bring-to-front', shortcut: 'Ctrl+Shift+]', onClick: () => arrange('front') }, { label: 'Bring forward', icon: 'arrow-up', shortcut: 'Ctrl+]', onClick: () => arrange('forward') }, { label: 'Send backward', icon: 'arrow-down', shortcut: 'Ctrl+[', onClick: () => arrange('backward') }, { label: 'Send to back', icon: 'send-to-back', shortcut: 'Ctrl+Shift+[', onClick: () => arrange('back') }] },
      { label: 'Align to page', icon: 'align-center-vertical', submenu: [['left', 'Left'], ['hcenter', 'Center'], ['right', 'Right'], ['top', 'Top'], ['vcenter', 'Middle'], ['bottom', 'Bottom']].map(([w, l]) => ({ label: l, onClick: () => alignToPage(w) })) },
      { label: 'Flip', icon: 'flip-horizontal-2', submenu: [{ label: 'Left to right', shortcut: 'Shift+H', onClick: () => flip('x') }, { label: 'Upside down', shortcut: 'Shift+V', onClick: () => flip('y') }] },
      items.length > 1 ? { label: 'Group', icon: 'group', shortcut: 'Ctrl+G', onClick: group } : null,
      { label: locked ? 'Unlock' : 'Lock', icon: locked ? 'lock-open' : 'lock', onClick: lock },
      '-', { label: 'Select all', icon: 'square-dashed-mouse-pointer', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection },
    ]);
  }

  /* ---------------- Keyboard ---------------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'design' || !doc || start.style.display !== 'none' || isTyping(e) || e.defaultPrevented || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop')) return;
    if (cv.mode === 'text') return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.toLowerCase();
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Escape') { if (cv.mode) cv.exitMode(); else if (cv.tool !== 'select') setTool('select'); else if (cv.scope) { const s = cv.scope; cv.scope = null; cv.select([s]); } else cv.select([]); return done(); }
    if ((k === 'Delete' || k === 'Backspace') && !ctrl) { if (cv.mode === 'nodes') cv.deleteNode(); else removeSel(); return done(); }
    if (k === 'Enter' && cv.mode === 'pen') { cv.finishPen(false); return done(); }
    if (k === 'Enter' && !ctrl) { const one = sel().length === 1 ? sel()[0] : null; if (one?.type === 'text') cv.startTextEdit(one.id, { selectAll: true }); else if (one?.type === 'group') { cv.scope = one.id; cv.select(one.children.filter((c) => !c.locked).slice(-1).map((c) => c.id), { keepScope: true }); } else if (one?.type === 'path') cv.enterNodes(one.id); else if (one?.type === 'image' && one.asset) cv.enterCrop(one.id); return done(); }
    if (k.startsWith('Arrow') && !ctrl && sel().length) { const d = e.shiftKey ? 10 : 1; nudge(k === 'ArrowLeft' ? -d : k === 'ArrowRight' ? d : 0, k === 'ArrowUp' ? -d : k === 'ArrowDown' ? d : 0); return done(); }
    if (ctrl) {
      if (lower === 'd') { duplicate(); return done(); }
      if (lower === 'g') { if (e.shiftKey) ungroup(); else group(); return done(); }
      if (lower === 'a' && !e.shiftKey) { selectAll(); return done(); }
      if (k === ']' || e.code === 'BracketRight') { arrange(e.shiftKey ? 'front' : 'forward'); return done(); }
      if (k === '[' || e.code === 'BracketLeft') { arrange(e.shiftKey ? 'back' : 'backward'); return done(); }
      if (k === '0') { cv.fit(); return done(); }
      if (k === '1') { cv.zoomAt(1); return done(); }
      if (k === '=' || k === '+') { cv.zoomAt(cv.zoom * 1.25); return done(); }
      if (k === '-') { cv.zoomAt(cv.zoom / 1.25); return done(); }
      if (['b', 'i', 'u'].includes(lower) && !e.shiftKey && sel().some((x) => x.type === 'text')) { textShortcut(lower); return done(); }
      if (lower === 'l' && e.shiftKey) { lock(); return done(); }
      return;
    }
    if (e.altKey) return;
    if (e.shiftKey && lower === 'h') { flip('x'); return done(); }
    if (e.shiftKey && lower === 'v') { flip('y'); return done(); }
    const t = { v: 'select', h: 'hand', t: 'text', r: 'shape:rect', o: 'shape:ellipse', l: 'line', a: 'arrow', p: 'pen', b: 'pencil' }[lower];
    if (t && !e.shiftKey) { setTool(t); return done(); }
  });

  /* ---------------- AI tools ---------------- */
  const findIcon = (name) => { const n = String(name || '').toLowerCase().trim().replace(/\s+/g, '-'); return ICONS[n] ? n : searchIcons(ICONS, n.replace(/-/g, ' '))[0] || null; };
  const colorArg = (c, fb) => (typeof c === 'string' && /^#?[0-9a-f]{6}$/i.test(c.trim()) ? '#' + c.trim().replace('#', '').toLowerCase() : fb);
  const needDoc = () => { if (!doc) newDesign({ w: 1080, h: 1080, title: 'Untitled design' }); };
  const itemOut = (it) => ({ id: it.id, type: it.type, x: Math.round(it.x), y: Math.round(it.y), width: Math.round(it.w), height: Math.round(it.h) });
  const T = (name, title, description, properties, run, required) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => a.text || a.shape || a.icon || a.format || a.template || a.id || '' });
  const aiTools = () => [
    T('new_design', 'Start a new design', 'Start a new, empty design of a standard size. Formats: ' + M.FORMATS.map((f) => `${f.id} (${f.name}, ${f.w}×${f.h})`).join(', ') + '. Or give width and height in pixels.', { format: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' }, title: { type: 'string' } }, async (a) => { const f = M.formatById(a.format); const w = f?.w || Math.round(a.width) || 1080, hh = f?.h || Math.round(a.height) || 1080; newDesign({ w, h: hh, title: a.title || f?.name || 'Untitled design' }); return { ok: true, width: w, height: hh }; }),
    T('use_template', 'Use a template', 'Put a ready-made template on the current page (or a new page if this one has content). Templates: ' + TEMPLATES.map((t) => `${t.id} (${t.name}: ${t.tags.split(' ').slice(0, 4).join(', ')})`).join('; '), { template: { type: 'string' } }, async (a) => { const t = TEMPLATES.find((x) => x.id === a.template); if (!t) return { error: 'Unknown template. Use one of: ' + TEMPLATES.map((x) => x.id).join(', ') }; applyTemplate(t); return { ok: true, items: page().items.map(itemOut) }; }, ['template']),
    T('add_text', 'Add text', 'Add text to the current page. role: heading (big), subheading or body. x and y are the CENTER of the text in page pixels (default: page center). width wraps the text (default fits the text). Colors are hex like #1a1a1a.', { text: { type: 'string' }, role: { type: 'string', enum: ['heading', 'subheading', 'body'] }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, size: { type: 'number', description: 'font size in px' }, color: { type: 'string' }, font: { type: 'string' }, weight: { type: 'number' }, align: { type: 'string', enum: ['left', 'center', 'right'] } }, async (a) => {
      needDoc(); const o = {}; if (a.size) o.size = Math.max(6, a.size); if (a.font) o.font = a.font; if (a.weight) o.weight = a.weight; if (a.align) o.align = a.align; if (a.color) o.fill = M.solid(colorArg(a.color, ink()));
      const it = textItem(a.role || 'body', String(a.text || 'Text'), o); if (a.width) { it.autoW = false; it.w = Math.max(20, a.width); R.fitText(it); }
      placeAt(it, a.x != null && a.y != null ? { x: a.x, y: a.y } : null); addItems([it], 'AI text'); return { ok: true, ...itemOut(it) };
    }, ['text']),
    T('add_shape', 'Add a shape', 'Add a shape. Shapes: ' + R.SHAPE_LIST.join(', ') + '. x, y = top-left corner in page pixels. Use big rectangles as color bands or backgrounds, circles and blobs for decoration.', { shape: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, color: { type: 'string' }, corner_radius: { type: 'number' }, opacity: { type: 'number', description: '0 to 1' } }, async (a) => {
      needDoc(); const shape = R.SHAPE_LIST.includes(a.shape) ? a.shape : 'rect'; const pg = page(); const s = Math.min(pg.w, pg.h) * 0.3;
      const it = makeItem('shape', { shape, x: a.x ?? pg.w / 2 - s / 2, y: a.y ?? pg.h / 2 - s / 2, w: Math.max(2, a.width || s), h: Math.max(2, a.height || s), fill: M.solid(colorArg(a.color, accent())), radius: a.corner_radius || 0, opacity: a.opacity != null ? clamp(a.opacity, 0, 1) : 1 });
      addItems([it], 'AI shape'); return { ok: true, ...itemOut(it) };
    }, ['shape']),
    T('add_icon', 'Add an icon', 'Add a line icon (2,000+ Lucide icons, e.g. star, heart, coffee, calendar, map-pin, phone, mail, gift, leaf, rocket). x, y = top-left corner.', { icon: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, size: { type: 'number' }, color: { type: 'string' } }, async (a) => {
      needDoc(); const name = findIcon(a.icon); if (!name) return { error: `No icon called “${a.icon}”. Try a simpler word.` };
      const pg = page(); const s = Math.max(8, a.size || Math.min(pg.w, pg.h) * 0.15); const it = M.newItem('icon', { icon: name, x: a.x ?? pg.w / 2 - s / 2, y: a.y ?? pg.h / 2 - s / 2, w: s, h: s, color: colorArg(a.color, ink()), sw: 2 });
      addItems([it], 'AI icon'); return { ok: true, icon: name, ...itemOut(it) };
    }, ['icon']),
    T('add_photo_frame', 'Add a photo frame', 'Add an empty photo frame the user can drop a photo into. shape: none (rectangle), ellipse, rect (rounded), star, heart, blob, polygon, diamond, triangle.', { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, shape: { type: 'string' } }, async (a) => {
      needDoc(); const pg = page(); const s = Math.min(pg.w, pg.h) * 0.4; const mask = ['ellipse', 'rect', 'star', 'heart', 'blob', 'polygon', 'diamond', 'triangle'].includes(a.shape) ? a.shape : null;
      const it = M.newItem('image', { x: a.x ?? pg.w / 2 - s / 2, y: a.y ?? pg.h / 2 - s / 2, w: a.width || s, h: a.height || s, mask, radius: mask === 'rect' ? Math.round(s * 0.1) : 0, ...shapeDefaults(mask) });
      addItems([it], 'AI frame'); return { ok: true, ...itemOut(it) };
    }),
    T('update_item', 'Change an item', 'Change something on the current page by id (ids are in the context). Only the given fields change. x, y = top-left.', { id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, rotation: { type: 'number' }, color: { type: 'string' }, text: { type: 'string' }, size: { type: 'number' }, font: { type: 'string' }, weight: { type: 'number' }, opacity: { type: 'number' }, align: { type: 'string', enum: ['left', 'center', 'right'] } }, async (a) => {
      const it = page() && M.findItem(page(), a.id)?.item; if (!it) return { error: 'No item with that id on this page.' };
      edit('AI change', () => {
        if (a.text != null && it.type === 'text') it.text = String(a.text); if (a.size && it.type === 'text') it.size = Math.max(4, a.size); if (a.font && it.type === 'text') { it.font = a.font; it.weight = nearestWeight(a.font, it.weight); }
        if (a.weight && it.type === 'text') it.weight = nearestWeight(it.font, a.weight); if (a.align && it.type === 'text') it.align = a.align;
        if (a.color) { const c = colorArg(a.color, null); if (c) { if (it.type === 'icon') it.color = c; else if (it.type === 'line') it.stroke = { ...(it.stroke || {}), color: c }; else if ('fill' in it) it.fill = M.solid(c); } }
        if (a.width && it.type !== 'line') { if (it.type === 'text') { it.autoW = false; it.w = Math.max(10, a.width); } else { const c = M.center(it); M.scaleItem(it, c.x, c.y, a.width / it.w, 1); } }
        if (a.height && !['line', 'text'].includes(it.type)) { const c = M.center(it); M.scaleItem(it, c.x, c.y, 1, a.height / it.h); }
        if (it.type === 'text') R.fitText(it);
        if (a.x != null || a.y != null) { const b = M.aabb(it); M.moveItem(it, a.x != null ? a.x - b.x : 0, a.y != null ? a.y - b.y : 0); }
        if (a.rotation != null && it.type !== 'group') it.rot = M.normDeg(a.rotation); if (a.opacity != null) it.opacity = clamp(a.opacity, 0, 1);
        if (it.type === 'image') M.fitCrop(it, true);
      });
      return { ok: true, ...itemOut(it) };
    }, ['id']),
    T('delete_item', 'Delete an item', 'Delete something on the current page by id.', { id: { type: 'string' } }, async (a) => { const f = page() && M.findItem(page(), a.id); if (!f) return { error: 'No item with that id.' }; edit('AI delete', () => { f.list.splice(f.index, 1); cleanGroups(); }); cv.select([]); return { ok: true }; }, ['id']),
    T('set_background', 'Set the background', 'Set the page background to one color, or a gradient of 2-3 colors (angle 90 = top to bottom, 0 = left to right).', { color: { type: 'string' }, gradient: { type: 'array', items: { type: 'string' } }, angle: { type: 'number' } }, async (a) => {
      needDoc(); const g = (a.gradient || []).map((c) => colorArg(c, null)).filter(Boolean);
      edit('AI background', () => { page().bg = g.length >= 2 ? M.linear(a.angle ?? 90, ...g.slice(0, 3)) : M.solid(colorArg(a.color, '#ffffff')); M.fixTextContrast([page()]); });
      cv.render(); return { ok: true };
    }),
    T('apply_palette', 'Recolor with a palette', 'Recolor the whole design with 3-6 hex colors (dark to light works best). Text stays readable.', { colors: { type: 'array', items: { type: 'string' } } }, async (a) => { const cs = (a.colors || []).map((c) => colorArg(c, null)).filter(Boolean); if (cs.length < 2) return { error: 'Give at least two hex colors.' }; applyPalette(cs); return { ok: true }; }, ['colors']),
    T('resize_design', 'Resize the design', 'Change the size of every page and fit the content to it (magic resize). Use a format id or width and height.', { format: { type: 'string' }, width: { type: 'number' }, height: { type: 'number' } }, async (a) => { if (!doc) return { error: 'No design is open.' }; const f = M.formatById(a.format); const w = f?.w || a.width, hh = f?.h || a.height; if (!w || !hh) return { error: 'Give a format or a width and height.' }; setPageSize(w, hh); return { ok: true, width: page().w, height: page().h }; }),
    T('add_page', 'Add a page', 'Add a new page after the current one (copy=true duplicates the current page).', { copy: { type: 'boolean' } }, async (a) => { needDoc(); if (a.copy) duplicatePage(pi); else addPage(); return { ok: true, page: pi + 1, pages: doc.pages.length }; }),
  ];
  function contextText() {
    if (!doc) return 'Enterprise Design is open with no design yet (the start screen). new_design or use_template starts one.';
    const pg = page(); const f = M.formatFor(pg.w, pg.h); const bg = pg.bg?.type === 'image' ? 'a photo' : pg.bg?.type === 'solid' ? pg.bg.color : pg.bg?.type === 'none' ? 'transparent' : 'a gradient ' + (pg.bg?.stops || []).map((s) => s.color).join('→');
    const desc = (it) => {
      const b = M.aabb(it); let s = `${it.id} ${it.type}`;
      if (it.type === 'text') s += ` "${it.text.replace(/\s+/g, ' ').slice(0, 60)}" ${it.font} ${Math.round(it.size)}px ${solidOf(it.fill)}`;
      else if (it.type === 'shape') s += ` ${it.shape} ${solidOf(it.fill)}`; else if (it.type === 'icon') s += ` ${it.icon} ${it.color}`; else if (it.type === 'image') s += it.asset ? ' photo' : ' empty photo frame';
      else if (it.type === 'group') s += ` of ${it.children.length}`;
      return s + ` at ${Math.round(b.x)},${Math.round(b.y)} size ${Math.round(b.w)}×${Math.round(b.h)}${it.locked ? ' locked' : ''}${it.hidden ? ' hidden' : ''}`;
    };
    return `Design “${doc.title}”: page ${pi + 1} of ${doc.pages.length}, ${pg.w}×${pg.h} px${f ? ` (${f.name})` : ''}, background ${bg}. Selected: ${cv.selection.join(', ') || 'nothing'}. Brand fonts: ${st.brand.heading || 'none'} / ${st.brand.body || 'none'}. Items back to front: ${pg.items.map(desc).join('; ').slice(0, 3500) || 'none (empty page)'}.`;
  }

  /* ---------------- Start ---------------- */
  extractedHook = (colors) => { /* the Colors panel shows them */ void colors; };
  function boot() {
    st = project.data('design', blank); if (!st.brand) st.brand = blank().brand;
    doc = null; const d = st.designs.find((x) => x.id === st.active) || null;
    if (d) openDesign(d.id); else { showStart(true); }
  }
  boot();
  props.render();

  return {
    el,
    onShow: () => { if (doc && start.style.display === 'none') { cv.resetFit(); renderPages(); } else if (start.style.display !== 'none') drawStart(); },
    onProject: () => { X.forgetAsset(); boot(); },
    undo: () => history.undo(), redo: () => history.redo(), invertSelection,
    acceptFiles: async (files) => { const imgs = files.filter((f) => f.type.startsWith('image/')); if (!imgs.length) return false; if (!doc) newDesign({ w: 1080, h: 1080 }); await importPhotos(imgs); return true; },
    receive: async (p) => {
      if (p.kind === 'image' || p.kind === 'asset') {
        const rec = p.kind === 'asset' ? { id: p.assetId } : await project.assets.add(p.blob, { name: (p.name || 'Image') + '.png', type: 'image' });
        if (!doc) { const s = await imageSize(rec.id); const k = s ? Math.min(1, 2000 / Math.max(s.iw, s.ih)) : 1; newDesign({ w: s ? Math.round(s.iw * k) : 1080, h: s ? Math.round(s.ih * k) : 1080, title: p.name || 'Design' }); await new Promise((r) => setTimeout(r, 30)); const it = await addPhoto(rec.id); if (it) edit('Fit photo', () => { Object.assign(it, { x: 0, y: 0, w: page().w, h: page().h }); M.fitCrop(it); }); }
        else await addPhoto(rec.id);
      } else if (p.kind === 'template') { const t = TEMPLATES.find((x) => x.id === p.template); if (t) applyTemplate(t); }
      else if (p.kind === 'new') showStart(true);
    },
    sendTargets: () => doc ? [
      { app: 'photo', label: 'Edit this page as a picture in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await pagePNG(page(), 1), name: doc.title }) },
      { app: 'presents', label: 'Put this page on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await pagePNG(page(), 1) }) },
      { app: 'video', label: 'Use this page in a video', run: async () => { const rec = await project.assets.add(await pagePNG(page(), 1), { name: doc.title + '.png', type: 'image' }); shell.send('video', { kind: 'asset', assetId: rec.id }); } },
      { app: 'writings', label: 'Put this page in a document', run: async () => shell.send('writings', { kind: 'image', blob: await pagePNG(page(), 1) }) },
    ] : [],
    menus: () => [
      { label: 'File', items: [{ label: 'New design…', icon: 'plus', onClick: () => showStart(true) }, { label: 'All designs', icon: 'layout-grid', onClick: () => showStart(true) }, '-',
        { label: 'Make a copy', icon: 'copy', disabled: !doc, onClick: () => { const c = copyDesign(doc); st.designs.unshift(c); touch(); openDesign(c.id); } },
        { label: 'Resize for another use…', icon: 'scaling', disabled: !doc, onClick: () => openResize(resizeBtn) }, '-',
        { label: 'Download PNG', icon: 'file-image', disabled: !doc, onClick: () => download({ type: 'png', pages: [page()] }) }, { label: 'Download JPG', icon: 'file-image', disabled: !doc, onClick: () => download({ type: 'jpg', pages: [page()] }) },
        { label: 'Download PDF', icon: 'file-text', disabled: !doc, onClick: () => download({ type: 'pdf', pages: doc.pages }) }, { label: 'Download SVG', icon: 'file-code', disabled: !doc, onClick: () => download({ type: 'svg', pages: [page()] }) },
        { label: 'More download options…', icon: 'download', disabled: !doc, onClick: () => openDownload(downloadBtn) }, '-',
        { label: 'Delete this design', icon: 'trash', danger: true, disabled: !doc, onClick: () => deleteDesign(doc) }] },
      { label: 'Add', items: [{ label: 'Heading', icon: 'heading-1', onClick: () => addElement({ kind: 'text', role: 'heading' }) }, { label: 'Text', icon: 'type', onClick: () => addElement({ kind: 'text', role: 'body' }) },
        { label: 'Shape', icon: 'shapes', submenu: SHAPE_TOOLS.map(([k, ic, n]) => ({ label: n, icon: ic, onClick: () => addElement({ kind: 'shape', shape: k }) })) },
        { label: 'Line', icon: 'minus', onClick: () => addElement({ kind: 'line' }) }, { label: 'Arrow', icon: 'move-right', onClick: () => addElement({ kind: 'line', end: 'arrow' }) },
        { label: 'Photo…', icon: 'image-plus', onClick: async () => { const f = await pickFiles({ accept: 'image/*', multiple: true }); if (f?.length) importPhotos(f); } }, { label: 'Photo frame', icon: 'frame', onClick: () => addElement({ kind: 'frame', mask: 'rect' }) },
        { label: 'Icon…', icon: 'face-slightly-smiling', onClick: () => panels.show('elements') }, '-', { label: 'Page', icon: 'file-plus', onClick: () => addPage() }] },
      { label: 'Arrange', items: [{ label: 'Bring to front', icon: 'bring-to-front', shortcut: 'Ctrl+Shift+]', onClick: () => arrange('front') }, { label: 'Bring forward', icon: 'arrow-up', shortcut: 'Ctrl+]', onClick: () => arrange('forward') }, { label: 'Send backward', icon: 'arrow-down', shortcut: 'Ctrl+[', onClick: () => arrange('backward') }, { label: 'Send to back', icon: 'send-to-back', shortcut: 'Ctrl+Shift+[', onClick: () => arrange('back') }, '-',
        { label: 'Group', icon: 'group', shortcut: 'Ctrl+G', onClick: group }, { label: 'Ungroup', icon: 'ungroup', shortcut: 'Ctrl+Shift+G', onClick: ungroup }, { label: 'Lock or unlock', icon: 'lock', shortcut: 'Ctrl+Shift+L', onClick: lock }, '-',
        { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', onClick: duplicate }, { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }] },
      { label: 'View', items: [{ label: 'Fit to window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => cv.fit() }, { label: 'Actual size (100%)', shortcut: 'Ctrl+1', onClick: () => cv.zoomAt(1) }, { label: 'Zoom in', icon: 'zoom-in', shortcut: 'Ctrl+=', onClick: () => cv.zoomAt(cv.zoom * 1.25) }, { label: 'Zoom out', icon: 'zoom-out', shortcut: 'Ctrl+-', onClick: () => cv.zoomAt(cv.zoom / 1.25) }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'design.new', title: 'New design', icon: 'plus', keywords: ['poster', 'flyer', 'logo', 'instagram', 'social post', 'thumbnail', 'card', 'graphic'], run: () => { shell.open?.('design'); showStart(true); } },
      { id: 'design.download', title: 'Download this design', icon: 'download', keywords: ['export', 'png', 'pdf', 'jpg', 'save image'], run: () => doc && openDownload(downloadBtn), when: () => !!doc },
      { id: 'design.resize', title: 'Resize design for another use', icon: 'scaling', keywords: ['magic resize', 'change size', 'story', 'format'], run: () => doc && openResize(resizeBtn), when: () => !!doc },
      { id: 'design.text', title: 'Add text to the design', icon: 'type', takesText: true, run: (a) => doc && addElement({ kind: 'text', role: 'heading', text: a?.text || undefined }), when: () => !!doc },
      { id: 'design.readability', title: 'Check that text is easy to read', icon: 'eye', keywords: ['contrast', 'accessibility', 'legible'], run: checkReadability, when: () => !!doc },
    ],
    aiPlaceholder: 'Ask AI to add, change or lay out your design…',
    aiSuggestions: ['Lay out this page for a summer sale', 'Make the headline stand out more', 'Suggest a color palette for a calm, natural look', 'Add three icons that fit this design'],
    aiGuide: 'You can change the design with tools. Coordinates are page pixels from the top-left. Use the item ids from the context to change things (update_item). Keep text short and big enough to read, keep strong contrast with the background, and leave empty space around things. Prefer a template (use_template) when starting from nothing.',
    getContext: contextText,
    aiTools,
  };
}
