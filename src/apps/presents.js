// Enterprise Presents: beautiful slide decks, presenting, and an AI that drafts decks you can edit.
import { h, clear, injectCSS, uid, clamp, escapeHtml, drag as dragHelper, isTyping, mod, blobToDataURL, debounce, sanitizeHtml } from '../core/dom.js';
import { icon, iconSvg } from '../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, colorInput, slider, segmented, field, textArea, section, sep, num, tabs } from '../core/ui.js';
import { JsonHistory, restoreInto } from '../core/history.js';
import { ai } from '../ai/ai.js';
import { learn } from '../core/learn.js';

const W = 1920, H = 1080;
export const THEMES = [
  { id: 'graphite', name: 'Graphite', bg: '#14161b', text: '#f1f3f6', muted: '#a7adb8', accent: '#4f86ff', title: 'Inter', body: 'Inter' },
  { id: 'paper', name: 'Paper', bg: '#ffffff', text: '#16181d', muted: '#5b6270', accent: '#f0533c', title: 'Inter', body: 'Inter' },
  { id: 'ocean', name: 'Ocean', bg: 'linear-gradient(135deg,#0b2447,#19376d 60%,#2a6f97)', text: '#ffffff', muted: '#c9d8ef', accent: '#5ce1e6', title: 'Inter', body: 'Inter' },
  { id: 'sunset', name: 'Sunset', bg: 'linear-gradient(135deg,#ff7a45,#e8467c 70%)', text: '#ffffff', muted: '#ffe1d6', accent: '#fff3b0', title: 'Inter', body: 'Inter' },
  { id: 'forest', name: 'Forest', bg: '#0f2a1d', text: '#f2efe4', muted: '#b9c4b2', accent: '#a3e635', title: 'Georgia', body: 'Inter' },
  { id: 'minimal', name: 'Minimal', bg: '#f6f3ee', text: '#22201c', muted: '#6d6860', accent: '#22201c', title: 'Georgia', body: 'Georgia' },
  { id: 'neon', name: 'Neon', bg: '#07070c', text: '#f5f5ff', muted: '#9ca3c7', accent: '#ff3cac', title: 'Inter', body: 'Inter' },
  { id: 'corporate', name: 'Corporate', bg: '#ffffff', text: '#1b2a41', muted: '#5f6b7a', accent: '#1f5fbf', title: 'Inter', body: 'Inter', band: true },
  { id: 'pastel', name: 'Pastel', bg: 'linear-gradient(135deg,#ede9fe,#fce7f3)', text: '#2e2549', muted: '#6b5f8a', accent: '#8b5cf6', title: 'Inter', body: 'Inter' },
  { id: 'bold', name: 'Bold', bg: '#ffd84d', text: '#111111', muted: '#3d3b33', accent: '#111111', title: 'Inter', body: 'Inter' },
];
const themeOf = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
const FONTS = ['Inter', 'Georgia', 'Times New Roman', 'Arial', 'Impact', 'Courier New', 'Trebuchet MS', 'Verdana'];

const CSS = `
.pr { display: grid; grid-template-columns: 220px minmax(0, 1fr) 300px; height: 100%; }
.pr-side { background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.pr-thumbs { flex: 1; overflow-y: auto; padding: 10px 12px 14px 8px; display: flex; flex-direction: column; gap: 10px; }
.pr-thumb { display: flex; gap: 8px; align-items: flex-start; cursor: pointer; }
.pr-thumb-num { width: 16px; font-size: 11px; color: var(--text-3); text-align: right; padding-top: 2px; }
.pr-thumb-box { flex: 1; aspect-ratio: 16/9; border-radius: 6px; overflow: hidden; position: relative; border: 2px solid transparent; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.pr-thumb.on .pr-thumb-box { border-color: var(--accent); }
.pr-thumb-box > .pr-slide { position: absolute; left: 0; top: 0; transform-origin: 0 0; pointer-events: none; }
.pr-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.pr-toolbar { display: flex; flex-wrap: nowrap; overflow: hidden; gap: 4px; align-items: center; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.pr-toolbar > * { flex-shrink: 0; } .pr-toolbar > .chip { flex-shrink: 1; min-width: 60px; overflow: hidden; } .pr-toolbar > .chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 1360px) { .pr-toolbar .btn:not(.btn-primary) > span { display: none; } }
.pr-stage-wrap { flex: 1; position: relative; overflow: hidden; background: var(--bg); display: grid; place-items: center; }
.pr-stage { position: relative; box-shadow: 0 10px 40px rgba(0,0,0,.35); }
.pr-slide { position: relative; width: ${W}px; height: ${H}px; overflow: hidden; }
.pr-el { position: absolute; box-sizing: border-box; }
.pr-el.text { white-space: pre-wrap; word-wrap: break-word; outline: none; line-height: 1.2; }
.pr-el.text ul { margin: 0; padding-left: 1.1em; } .pr-el.text li { margin: .25em 0; }
.pr-el img { width: 100%; height: 100%; display: block; }
.pr-el svg.shape { width: 100%; height: 100%; display: block; overflow: visible; }
.pr-stage .pr-el:hover { outline: 2px dashed rgba(79,134,255,.6); outline-offset: 2px; }
.pr-sel { position: absolute; border: 2px solid #4f86ff; pointer-events: none; z-index: 50; } .pr-sel.extra { border: 2px dashed #7fa6ff; }
.pr-handle { position: absolute; width: 14px; height: 14px; background: #fff; border: 2px solid #4f86ff; border-radius: 3px; pointer-events: auto; }
.pr-handle.rot { border-radius: 50%; cursor: grab; }
.pr-notes { height: 110px; border-top: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; flex: none; }
.pr-notes textarea { flex: 1; border: 0; background: transparent; resize: none; padding: 8px 14px; outline: none; font-size: 13px; }
.pr-right { background: var(--bg-1); border-left: 1px solid var(--line); overflow-y: auto; }
.pr-themes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.pr-theme { border-radius: 8px; aspect-ratio: 16/9; border: 2px solid var(--line-2); cursor: pointer; display: flex; flex-direction: column; justify-content: center; padding: 10px; gap: 4px; overflow: hidden; }
.pr-theme.on { border-color: var(--accent); }
.pr-theme b { font-size: 13px; } .pr-theme span { font-size: 10px; opacity: .8; }
.pr-layouts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.pr-layout { border: 1px solid var(--line-2); border-radius: 8px; padding: 8px; background: var(--bg-3); color: var(--text-2); font-size: 11.5px; cursor: pointer; text-align: center; }
.pr-layout:hover { border-color: var(--accent); color: var(--text); }
.pr-show { position: fixed; inset: 0; z-index: 3000; background: #000; display: grid; place-items: center; cursor: none; }
.pr-show.cursor { cursor: default; }
.pr-show-stage { position: relative; }
.pr-show-bar { position: fixed; left: 0; right: 0; bottom: 0; display: flex; gap: 14px; align-items: flex-end; padding: 14px 20px; background: linear-gradient(transparent, rgba(0,0,0,.85)); color: #fff; font-size: 15px; }
.pr-show-notes { flex: 1; max-height: 160px; overflow: auto; white-space: pre-wrap; line-height: 1.5; color: #e5e7eb; }
@keyframes prFade { from { opacity: 0; } } @keyframes prSlide { from { transform: translateX(8%); opacity: 0; } } @keyframes prZoom { from { transform: scale(.92); opacity: 0; } }
@media (max-width: 1200px) { .pr { grid-template-columns: 170px minmax(0, 1fr); } .pr-right { display: none; } }
/* Phones: the slide list and the format panel slide in from the sides (buttons in the app bar). */
@media (max-width: 760px) and (min-height: 501px) { .pr { grid-template-columns: minmax(0, 1fr); } .pr-right { display: block; } .pr-notes { height: 76px; } .pr-toolbar { overflow-x: auto; } }
`;

const LAYOUTS = {
  title: (t, s) => [txt(s.title || 'Presentation title', 160, 330, 1600, 220, { size: 108, weight: 800, font: t.title, color: t.text }), txt(s.subtitle || 'Subtitle or presenter name', 160, 590, 1600, 90, { size: 44, color: t.muted, font: t.body }), shape('rect', 160, 300, 140, 12, { fill: t.accent })],
  content: (t, s) => [txt(s.title || 'Slide title', 140, 110, 1640, 140, { size: 72, weight: 750, font: t.title, color: t.text }), txt(bullets(s.bullets || ['First point', 'Second point', 'Third point']), 140, 300, 1640, 660, { size: 44, color: t.text, font: t.body, list: true })],
  two: (t, s) => [txt(s.title || 'Comparison', 140, 110, 1640, 140, { size: 72, weight: 750, font: t.title, color: t.text }), txt(bullets(s.left || s.bullets?.slice(0, 3) || ['Left point']), 140, 320, 780, 620, { size: 40, color: t.text, font: t.body, list: true }), txt(bullets(s.right || s.bullets?.slice(3) || ['Right point']), 1000, 320, 780, 620, { size: 40, color: t.text, font: t.body, list: true })],
  section: (t, s) => [txt(s.title || 'Section', 160, 420, 1600, 200, { size: 120, weight: 800, font: t.title, color: t.accent }), txt(s.subtitle || '', 160, 640, 1600, 80, { size: 40, color: t.muted, font: t.body })],
  imageText: (t, s) => [shape('rect', 0, 0, 900, 1080, { fill: t.accent, opacity: 0.25, radius: 0 }), txt(s.title || 'Image and text', 1000, 200, 800, 200, { size: 64, weight: 750, font: t.title, color: t.text }), txt(bullets(s.bullets || ['Describe the image']), 1000, 430, 800, 520, { size: 38, color: t.text, font: t.body, list: true })],
  number: (t, s) => [txt(s.title || '87%', 160, 250, 1600, 360, { size: 300, weight: 850, font: t.title, color: t.accent, align: 'center' }), txt(s.subtitle || 'of people loved this slide', 160, 650, 1600, 120, { size: 54, color: t.text, font: t.body, align: 'center' })],
  quote: (t, s) => [txt('“' + (s.title || 'The best way to predict the future is to create it.') + '”', 200, 300, 1520, 360, { size: 72, italic: true, font: 'Georgia', color: t.text, align: 'center' }), txt('— ' + (s.subtitle || 'Peter Drucker'), 200, 700, 1520, 80, { size: 40, color: t.muted, font: t.body, align: 'center' })],
  blank: () => [],
};
const LAYOUT_NAMES = { title: 'Title', content: 'Title & bullets', two: 'Two columns', section: 'Section header', imageText: 'Image & text', number: 'Big number', quote: 'Quote', blank: 'Blank' };
function txt(html, x, y, w, hh, style) { return { id: uid('el'), type: 'text', x, y, w, h: hh, rot: 0, html: escapeHtmlKeep(html), style: { size: 40, color: '#fff', font: 'Inter', weight: 400, align: 'left', ...style } }; }
function shape(kind, x, y, w, hh, style) { return { id: uid('el'), type: 'shape', shape: kind, x, y, w, h: hh, rot: 0, style: { fill: '#4f86ff', stroke: 'none', strokeW: 0, radius: 12, opacity: 1, ...style } }; }
const bullets = (arr) => '<ul>' + arr.map((b) => `<li>${escapeHtml(b)}</li>`).join('') + '</ul>';
// Slide text as words (for the AI): tags out, entities such as &#39; and &amp; read back as characters.
const plainText = (html) => String(html).replace(/<[^>]+>/g, ' ').replace(/&(#\d+|#x[\da-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[e.toLowerCase()]).replace(/\s+/g, ' ').trim();
const escapeHtmlKeep = (s) => (/^<ul>/.test(s) ? s : escapeHtml(s));

export default async function create(ctx) {
  injectCSS('presents', CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('presents', () => ({ decks: [], active: null }));
  let deck = null, slideIdx = 0, selId = null;
  const extra = new Set(); // other selected elements on this slide (Shift or Ctrl+click); selId has the handles
  const history = new JsonHistory(() => deck, (d) => { restoreInto(deck, d); slideIdx = clamp(slideIdx, 0, deck.slides.length - 1); renderAll(); }, {});
  // Edits made while someone drags a slider or picks a color in the right panel are "soft": the slide updates,
  // but the panel is not rebuilt until they let go (rebuilding would drop the drag or close the color picker).
  let rightInput = false, softDirty = false;
  const edit = (label, fn, opts) => {
    const soft = rightInput || opts?.soft; history.checkpoint(label, soft ? { merge: true, ...opts } : opts); fn(); project.touch('presents');
    if (soft) { softDirty = true; renderStage(); thumbsSoon(); } else renderAll();
  };
  const thumbsSoon = debounce(() => renderThumbs(), 250);
  const slide = () => deck?.slides[slideIdx];

  /* ---------- Layout ---------- */
  const thumbs = h('div.pr-thumbs');
  const stage = h('div.pr-stage'); const stageWrap = h('div.pr-stage-wrap', stage);
  const notes = h('textarea', { placeholder: 'Speaker notes… (only you see these when presenting)' });
  const right = h('aside.pr-right', { dataset: { drawer: 'right', drawerLabel: 'Format', drawerIcon: 'paintbrush' } });
  right.addEventListener('input', () => { rightInput = true; }, true);
  right.addEventListener('input', () => { rightInput = false; });
  right.addEventListener('change', (e) => { if (softDirty && (e.target.type === 'range' || e.target.type === 'color')) setTimeout(() => { softDirty = false; renderRight(); }, 0); });
  right.addEventListener('focusout', (e) => { if (softDirty && !right.contains(e.relatedTarget)) setTimeout(() => { if (softDirty && !right.contains(document.activeElement)) { softDirty = false; renderRight(); } }, 0); });
  const deckBtn = h('button.chip', { type: 'button', onclick: (e) => dropdown(e.currentTarget, deckMenu(), { minWidth: 240 }) });
  const toolbar = h('div.pr-toolbar', deckBtn, sep(),
    iconBtn('undo-2', 'Undo', () => history.undo()), iconBtn('redo-2', 'Redo', () => history.redo()), sep(),
    button({ icon: 'type', label: 'Text', title: 'Add a text box', size: 'sm', variant: 'ghost', onClick: () => addEl(txt('Double-click to edit', 660, 460, 600, 120, { size: 48, color: themeOf(deck.theme).text, font: themeOf(deck.theme).body })) }),
    button({ icon: 'image-plus', label: 'Image', title: 'Add an image', size: 'sm', variant: 'ghost', onClick: () => addImage() }),
    button({ icon: 'shapes', label: 'Shape', title: 'Add a shape', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, ['rect', 'ellipse', 'triangle', 'star', 'arrow', 'line'].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), icon: { rect: 'square', ellipse: 'circle', triangle: 'triangle', star: 'star', arrow: 'arrow-right', line: 'minus' }[k], onClick: () => addEl(shape(k, 760, 340, 400, k === 'line' ? 8 : 400, { fill: themeOf(deck.theme).accent })) }))) }),
    button({ icon: 'sparkle', label: 'Icon', title: 'Add an icon', size: 'sm', variant: 'ghost', onClick: () => iconPicker() }), sep(),
    button({ icon: 'sparkles', label: 'AI', title: 'AI helpers', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 260 }) }),
    h('div.spacer'),
    button({ icon: 'download', title: 'Export (PDF, web page, image)', size: 'sm', variant: 'ghost', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true, minWidth: 250 }) }),
    button({ icon: 'play', label: 'Present', size: 'sm', variant: 'primary', onClick: () => present(slideIdx) }));
  const el = h('div.pr',
    h('aside.pr-side', { dataset: { drawer: 'left', drawerLabel: 'Slides', drawerIcon: 'layout-list' } }, h('div.panel-head', h('span.grow', 'Slides'), iconBtn('plus', 'New slide', (e) => dropdown(e.currentTarget, Object.entries(LAYOUT_NAMES).map(([k, n]) => ({ label: n, onClick: () => addSlide(k) }))))), thumbs),
    h('div.pr-center', toolbar, stageWrap, h('div.pr-notes', notes)), right);
  notes.addEventListener('input', debounce(() => { if (slide()) { history.checkpoint('Notes'); slide().notes = notes.value; project.touch('presents'); } }, 400));
  notes.addEventListener('keydown', (e) => e.stopPropagation());

  /* ---------- Decks ---------- */
  function newDeck(title = 'Untitled presentation', theme = 'graphite', outline) {
    const d = { id: uid('deck'), title, theme, slides: [], created: Date.now() };
    const t = themeOf(theme);
    if (outline?.length) outline.forEach((s, i) => d.slides.push(makeSlide(i === 0 && !s.bullets?.length ? 'title' : s.layout || (s.bullets?.length ? 'content' : 'section'), t, s)));
    else d.slides.push(makeSlide('title', t, { title }));
    st.decks.unshift(d); openDeck(d.id); project.touch('presents'); return d;
  }
  function makeSlide(layout, t, s = {}) { return { id: uid('sl'), layout, elements: (LAYOUTS[layout] || LAYOUTS.blank)(t, s), notes: s.notes || '', transition: 'fade' }; }
  function openDeck(id) { deck = st.decks.find((d) => d.id === id) || null; st.active = deck?.id || null; slideIdx = 0; selId = null; extra.clear(); history.clear(); renderAll(); }
  function deckMenu() {
    return [{ header: 'Presentations in this project' }, ...st.decks.map((d) => ({ label: d.title, icon: 'presentation', checked: d === deck, onClick: () => openDeck(d.id) })), '-',
      { label: 'New presentation', icon: 'plus', onClick: () => newDeck() }, { label: 'Draft a deck with AI…', icon: 'sparkles', onClick: aiDeck },
      deck ? { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename presentation', value: deck.title }); if (n?.trim()) edit('Rename', () => { deck.title = n.trim(); }); } } : null,
      deck ? { label: 'Delete presentation', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmDialog({ title: 'Delete “' + deck.title + '”?', okLabel: 'Delete', danger: true })) { st.decks = st.decks.filter((d) => d !== deck); project.touch('presents'); openDeck(st.decks[0]?.id); if (!deck) newDeck(); } } } : null];
  }

  /* ---------- Rendering ---------- */
  function slideBg(sl) { const t = themeOf(deck.theme); return sl.bg || t.bg; }
  function renderSlide(sl, { interactive = false } = {}) {
    const t = themeOf(deck.theme);
    const root = h('div.pr-slide', { style: { background: slideBg(sl), color: t.text } });
    if (t.band) root.append(h('div', { style: `position:absolute;left:0;top:0;right:0;height:18px;background:${t.accent}` }));
    for (const e of sl.elements) root.append(renderEl(e, interactive));
    return root;
  }
  function renderEl(e, interactive) {
    const s = e.style || {};
    const node = h('div', { class: 'pr-el ' + e.type, dataset: { id: e.id }, style: { left: e.x + 'px', top: e.y + 'px', width: e.w + 'px', height: e.h + 'px', transform: e.rot ? `rotate(${e.rot}deg)` : '', opacity: s.opacity ?? 1, zIndex: e.z || 1 } });
    if (e.type === 'text') { Object.assign(node.style, { fontSize: s.size + 'px', color: s.color, fontFamily: `${s.font || 'Inter'}, system-ui, sans-serif`, fontWeight: s.weight || 400, fontStyle: s.italic ? 'italic' : '', textAlign: s.align || 'left', textShadow: s.shadow ? '0 4px 16px rgba(0,0,0,.4)' : '', background: s.bg || '', padding: s.bg ? '0.3em 0.5em' : '', borderRadius: s.bg ? '14px' : '' }); node.innerHTML = sanitizeHtml(e.html); }
    else if (e.type === 'image') { const img = h('img', { alt: '', style: { objectFit: s.fit || 'cover', borderRadius: (s.radius || 0) + 'px' } }); node.append(img); project.assets.url(e.assetId).then((u) => u && (img.src = u)); }
    else if (e.type === 'shape') node.innerHTML = shapeSVG(e);
    else if (e.type === 'icon') { node.innerHTML = iconSvg(e.icon, 24).replace('width="24" height="24"', 'width="100%" height="100%"').replace('stroke-width="2"', `stroke-width="${s.strokeW || 1.6}"`); node.style.color = s.color || '#fff'; }
    if (interactive) {
      node.addEventListener('pointerdown', (ev) => elPointer(ev, e, node));
      node.addEventListener('dblclick', () => { if (e.type === 'text') editText(e, node); });
      node.addEventListener('contextmenu', (ev) => { if (!selIds().includes(e.id)) { selId = e.id; extra.clear(); } drawSel(); contextMenu(ev, elMenu(e)); });
    }
    return node;
  }
  function shapeSVG(e) {
    const s = e.style; const fill = s.fill || 'none', stroke = s.stroke && s.stroke !== 'none' ? s.stroke : 'none', sw = s.strokeW || 0;
    const common = `fill="${fill}" stroke="${stroke}" stroke-width="${sw}" vector-effect="non-scaling-stroke"`;
    const k = e.shape; let body;
    if (k === 'rect') body = `<rect x="0" y="0" width="100" height="100" rx="${Math.min(50, (s.radius || 0) / e.w * 100)}" ry="${Math.min(50, (s.radius || 0) / e.h * 100)}" ${common}/>`;
    else if (k === 'ellipse') body = `<ellipse cx="50" cy="50" rx="50" ry="50" ${common}/>`;
    else if (k === 'triangle') body = `<polygon points="50,0 100,100 0,100" ${common}/>`;
    else if (k === 'star') { const p = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 21 : 50, a = -Math.PI / 2 + (i * Math.PI) / 5; p.push(`${50 + Math.cos(a) * r},${50 + Math.sin(a) * r}`); } body = `<polygon points="${p.join(' ')}" ${common}/>`; }
    else if (k === 'arrow') body = `<polygon points="0,35 65,35 65,10 100,50 65,90 65,65 0,65" ${common}/>`;
    else body = `<rect x="0" y="0" width="100" height="100" fill="${fill}"/>`;
    return `<svg class="shape" viewBox="0 0 100 100" preserveAspectRatio="none">${body}</svg>`;
  }
  let scale = 0.5;
  function fitStage() { const r = stageWrap.getBoundingClientRect(); if (!r.width) return; scale = Math.min((r.width - 60) / W, (r.height - 60) / H); stage.style.width = W * scale + 'px'; stage.style.height = H * scale + 'px'; const s0 = stage.firstChild; if (s0) { s0.style.transform = `scale(${scale})`; s0.style.transformOrigin = '0 0'; } drawSel(); }
  new ResizeObserver(fitStage).observe(stageWrap);
  function renderStage() { clear(stage); if (!slide()) return; const s0 = renderSlide(slide(), { interactive: true }); stage.append(s0); s0.addEventListener('pointerdown', (e) => { if (e.target === s0) { selId = null; extra.clear(); drawSel(); renderRight(); } }); fitStage(); notes.value = slide().notes || ''; }
  function renderThumbs() {
    clear(thumbs); if (!deck) return;
    deck.slides.forEach((sl, i) => {
      const box = h('div.pr-thumb-box'); const s0 = renderSlide(sl); box.append(s0);
      const th = h('div', { class: 'pr-thumb' + (i === slideIdx ? ' on' : ''), draggable: true, onclick: () => { slideIdx = i; selId = null; extra.clear(); renderAll(); }, oncontextmenu: (e) => contextMenu(e, slideMenu(i)), ondragstart: (e) => e.dataTransfer.setData('text/slide', String(i)), ondragover: (e) => e.preventDefault(), ondrop: (e) => { const from = +e.dataTransfer.getData('text/slide'); if (isNaN(from) || from === i) return; edit('Reorder slides', () => { const [s] = deck.slides.splice(from, 1); deck.slides.splice(i, 0, s); slideIdx = i; }); } }, h('div.pr-thumb-num', i + 1), box);
      thumbs.append(th); requestAnimationFrame(() => { const w = box.clientWidth; s0.style.transform = `scale(${w / W})`; });
    });
  }
  function renderAll() { if (!deck) return; clear(deckBtn).append(icon('presentation', 14), h('span', deck.title), icon('chevron-down', 12)); renderThumbs(); renderStage(); renderRight(); ctx.setStatus(`${deck.title} · slide ${slideIdx + 1} of ${deck.slides.length}`); }

  /* ---------- Selection, move, resize, rotate ---------- */
  let selBox = null; const extraBoxes = [];
  const els = () => slide()?.elements || [];
  const selIds = () => [selId, ...extra].filter((id) => id && els().some((x) => x.id === id));
  function setSel(ids, primary) { const ok = [...new Set(ids)].filter((id) => els().some((x) => x.id === id)); selId = primary && ok.includes(primary) ? primary : ok[ok.length - 1] || null; extra.clear(); for (const id of ok) if (id !== selId) extra.add(id); drawSel(); renderRight(); }
  function toggleSel(id) { const ids = selIds(); if (ids.includes(id)) setSel(ids.filter((x) => x !== id)); else setSel([...ids, id], id); }
  function selectAll() { setSel(els().map((x) => x.id), selId); }
  /** Invert selection: every element on this slide that is not selected. */
  function invertSelection() {
    if (!slide()) return; const cur = new Set(selIds()); const ids = els().filter((x) => !cur.has(x.id)).map((x) => x.id); setSel(ids);
    toast(ids.length ? `Selected the other ${ids.length} element${ids.length === 1 ? '' : 's'} on this slide` : 'Nothing else on this slide to select', { ms: 2200 });
  }
  function drawSel() {
    selBox?.remove(); selBox = null; for (const b of extraBoxes.splice(0)) b.remove();
    for (const id of [...extra]) if (id === selId || !els().some((x) => x.id === id)) extra.delete(id);
    for (const id of extra) { const x = els().find((y) => y.id === id); const b = h('div.pr-sel.extra', { style: { left: x.x * scale + 'px', top: x.y * scale + 'px', width: x.w * scale + 'px', height: x.h * scale + 'px', transform: x.rot ? `rotate(${x.rot}deg)` : '' } }); stage.append(b); extraBoxes.push(b); }
    const e = slide()?.elements.find((x) => x.id === selId); if (!e) return;
    selBox = h('div.pr-sel', { style: { left: e.x * scale + 'px', top: e.y * scale + 'px', width: e.w * scale + 'px', height: e.h * scale + 'px', transform: e.rot ? `rotate(${e.rot}deg)` : '' } });
    for (const [hx, hy, cur] of [[0, 0, 'nwse-resize'], [1, 0, 'nesw-resize'], [0, 1, 'nesw-resize'], [1, 1, 'nwse-resize'], [0.5, 0, 'ns-resize'], [0.5, 1, 'ns-resize'], [0, 0.5, 'ew-resize'], [1, 0.5, 'ew-resize']]) {
      const hd = h('div.pr-handle', { style: { left: `calc(${hx * 100}% - 7px)`, top: `calc(${hy * 100}% - 7px)`, cursor: cur } });
      hd.addEventListener('pointerdown', (ev) => resizeStart(ev, e, hx, hy)); selBox.append(hd);
    }
    const rot = h('div.pr-handle.rot', { style: { left: 'calc(50% - 7px)', top: '-36px' } }); rot.addEventListener('pointerdown', (ev) => rotateStart(ev, e)); selBox.append(rot);
    stage.append(selBox);
  }
  function elPointer(ev, e, node) {
    if (node.isContentEditable) return; ev.stopPropagation();
    if (ev.shiftKey || mod(ev)) { toggleSel(e.id); return; }
    const ids = selIds(); const group = ids.length > 1 && ids.includes(e.id) ? ids : [e.id];
    setSel(group, e.id);
    const items = group.map((id) => els().find((x) => x.id === id)).filter(Boolean).map((x) => ({ x, ox: x.x, oy: x.y, node: x === e ? node : stage.querySelector(`.pr-el[data-id="${x.id}"]`) }));
    let moved = false;
    dragHelper(ev, (dx, dy, mev) => {
      if (!moved && Math.hypot(dx, dy) < 3) return; if (!moved) { history.checkpoint('Move', { merge: false }); moved = true; }
      let mx = dx / scale, my = dy / scale;
      if (items.length === 1 && !mev.altKey) { const nx = items[0].ox + mx, ny = items[0].oy + my; if (Math.abs(nx + e.w / 2 - W / 2) < 12) mx = W / 2 - e.w / 2 - items[0].ox; if (Math.abs(ny + e.h / 2 - H / 2) < 12) my = H / 2 - e.h / 2 - items[0].oy; } // snap to the middle (Alt: no snapping)
      for (const it of items) { it.x.x = Math.round(it.ox + mx); it.x.y = Math.round(it.oy + my); if (it.node) { it.node.style.left = it.x.x + 'px'; it.node.style.top = it.x.y + 'px'; } }
      drawSel();
    }, () => { if (moved) { project.touch('presents'); renderThumbs(); renderRight(); } });
  }
  function resizeStart(ev, e, hx, hy) {
    ev.stopPropagation(); history.checkpoint('Resize', { merge: false }); const o = { x: e.x, y: e.y, w: e.w, h: e.h }; const ratio = o.w / o.h;
    dragHelper(ev, (dx, dy, mev) => {
      dx /= scale; dy /= scale; let { x, y, w, h: hh } = o;
      if (hx === 0) { x = o.x + dx; w = o.w - dx; } else if (hx === 1) w = o.w + dx;
      if (hy === 0) { y = o.y + dy; hh = o.h - dy; } else if (hy === 1) hh = o.h + dy;
      if ((mev.shiftKey || e.type === 'image' || e.type === 'icon') && hx !== 0.5 && hy !== 0.5) { hh = w / ratio; if (hy === 0) y = o.y + o.h - hh; }
      e.x = Math.round(x); e.y = Math.round(y); e.w = Math.max(20, Math.round(w)); e.h = Math.max(8, Math.round(hh)); renderStage(); selId = e.id; drawSel();
    }, () => { project.touch('presents'); renderThumbs(); renderRight(); });
  }
  function rotateStart(ev, e) {
    ev.stopPropagation(); history.checkpoint('Rotate', { merge: false }); const r = stage.getBoundingClientRect(); const cx = r.left + (e.x + e.w / 2) * scale, cy = r.top + (e.y + e.h / 2) * scale;
    dragHelper(ev, (dx, dy, mev) => { let a = (Math.atan2(mev.clientY - cy, mev.clientX - cx) * 180) / Math.PI + 90; if (!mev.altKey) a = Math.round(a / 15) * 15; e.rot = ((a % 360) + 360) % 360; renderStage(); selId = e.id; drawSel(); }, () => { project.touch('presents'); renderThumbs(); });
  }
  function editText(e, node) {
    selBox?.remove(); node.contentEditable = 'true'; node.focus(); const r = document.createRange(); r.selectNodeContents(node); getSelection().removeAllRanges(); getSelection().addRange(r);
    const done = () => { node.contentEditable = 'false'; const clean = sanitizeHtml(node.innerHTML); if (clean !== e.html) { history.checkpoint('Edit text', { merge: false }); e.html = clean; project.touch('presents'); renderThumbs(); } drawSel(); };
    node.addEventListener('blur', done, { once: true });
    node.addEventListener('keydown', (k) => { k.stopPropagation(); if (k.key === 'Escape') node.blur(); });
  }
  function addEl(e) { edit('Add element', () => { slide().elements.push(e); selId = e.id; extra.clear(); }); }
  async function addImage(blob) {
    if (!blob) { const [f] = await platform.openFiles({ accept: 'image/*' }); if (!f) return; blob = f; }
    const a = await project.assets.add(blob, { name: blob.name || 'Slide image.png', type: 'image' });
    const bmp = await createImageBitmap(blob); const s = Math.min(1100 / bmp.width, 700 / bmp.height, 1.5); const w = Math.round(bmp.width * s), hh = Math.round(bmp.height * s);
    addEl({ id: uid('el'), type: 'image', assetId: a.id, x: Math.round((W - w) / 2), y: Math.round((H - hh) / 2), w, h: hh, rot: 0, style: { fit: 'cover', radius: 16 } });
  }
  function iconPicker() {
    const names = ['star', 'heart', 'rocket', 'lightbulb', 'trophy', 'target', 'users', 'globe', 'chart-line', 'chart-pie', 'shield', 'zap', 'flame', 'sparkles', 'clock', 'calendar', 'check', 'circle-check', 'mail', 'code', 'cpu', 'cloud', 'leaf' , 'mountain', 'music', 'camera', 'gamepad-2', 'book-open', 'coins', 'dollar-sign', 'smartphone', 'laptop', 'map', 'compass', 'crown', 'puzzle'];
    const grid = h('div', { style: 'display:grid;grid-template-columns:repeat(9,1fr);gap:6px' }, names.map((n) => h('button.btn.btn-ghost', { type: 'button', style: 'height:44px', onclick: () => { m.close(); addEl({ id: uid('el'), type: 'icon', icon: n, x: 860, y: 440, w: 200, h: 200, rot: 0, style: { color: themeOf(deck.theme).accent, strokeW: 1.6 } }); } }, icon(n, 22))));
    const m = modal({ title: 'Insert icon', width: 520, body: grid, actions: [{ label: 'Cancel' }] });
  }

  /* ---------- Menus ---------- */
  function addSlide(layout = 'content', s = {}, at = null) { edit('New slide', () => { const i = at == null ? slideIdx + 1 : clamp(at, 0, deck.slides.length); deck.slides.splice(i, 0, makeSlide(layout, themeOf(deck.theme), s)); slideIdx = i; selId = null; extra.clear(); }); }
  function slideMenu(i) { return [{ label: 'New slide after', icon: 'plus', onClick: () => { slideIdx = i; addSlide(); } }, { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate slide', () => { const c = JSON.parse(JSON.stringify(deck.slides[i])); c.id = uid('sl'); c.elements.forEach((e) => (e.id = uid('el'))); deck.slides.splice(i + 1, 0, c); slideIdx = i + 1; }) }, { label: 'Present from here', icon: 'play', onClick: () => present(i) }, '-', { label: 'Delete slide', icon: 'trash-2', danger: true, disabled: deck.slides.length < 2, onClick: () => edit('Delete slide', () => { deck.slides.splice(i, 1); slideIdx = clamp(slideIdx, 0, deck.slides.length - 1); }) }]; }
  function elMenu(e) {
    const arr = slide().elements; const ids = selIds();
    if (ids.length > 1 && ids.includes(e.id)) {
      const set = new Set(ids); const n = ids.length;
      return [{ header: `${n} elements selected` },
        { label: 'Bring to front', onClick: () => edit('Arrange', () => { const keep = arr.filter((x) => !set.has(x.id)), sel = arr.filter((x) => set.has(x.id)); arr.splice(0, arr.length, ...keep, ...sel); }) },
        { label: 'Send to back', onClick: () => edit('Arrange', () => { const keep = arr.filter((x) => !set.has(x.id)), sel = arr.filter((x) => set.has(x.id)); arr.splice(0, arr.length, ...sel, ...keep); }) },
        { label: `Duplicate all ${n}`, icon: 'copy', onClick: () => { const made = []; edit('Duplicate', () => { for (const x of arr.filter((y) => set.has(y.id))) { const c = JSON.parse(JSON.stringify(x)); c.id = uid('el'); c.x += 40; c.y += 40; arr.push(c); made.push(c.id); } }); setSel(made); } },
        '-', { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection },
        '-', { label: `Delete all ${n}`, icon: 'trash-2', danger: true, onClick: () => deleteSel() }];
    }
    return [{ label: 'Bring to front', onClick: () => edit('Arrange', () => { arr.splice(arr.indexOf(e), 1); arr.push(e); }) }, { label: 'Send to back', onClick: () => edit('Arrange', () => { arr.splice(arr.indexOf(e), 1); arr.unshift(e); }) },
      { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate', () => { const c = JSON.parse(JSON.stringify(e)); c.id = uid('el'); c.x += 40; c.y += 40; arr.push(c); selId = c.id; extra.clear(); }) },
      e.type === 'text' ? { label: 'Improve this text with AI', icon: 'sparkles', onClick: () => aiImproveText(e) } : null,
      '-', { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', title: 'Select everything else on this slide', onClick: invertSelection },
      '-', { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => deleteSel() }];
  }
  function deleteSel() { const ids = new Set(selIds()); if (!ids.size) return; edit(ids.size > 1 ? `Delete ${ids.size} elements` : 'Delete', () => { slide().elements = slide().elements.filter((x) => !ids.has(x.id)); selId = null; extra.clear(); }); }

  /* ---------- Inspector ---------- */
  let rightTab = 'design';
  function renderRight() {
    clear(right); if (!deck) return;
    const e = slide()?.elements.find((x) => x.id === selId);
    if (e) { right.append(elementInspector(e)); return; }
    right.append(tabs({ items: [{ value: 'design', label: 'Design' }, { value: 'slide', label: 'Slide' }], value: rightTab, onChange: (v) => { rightTab = v; renderRight(); } }));
    const body = h('div.pad.stack'); right.append(body);
    if (rightTab === 'design') {
      body.append(h('div.small.muted', 'Theme for the whole presentation'), h('div.pr-themes', THEMES.map((t) => h('div', { class: 'pr-theme' + (deck.theme === t.id ? ' on' : ''), style: { background: t.bg, color: t.text }, onclick: () => applyTheme(t.id) }, h('b', { style: { fontFamily: t.title } }, t.name), h('span', { style: { color: t.accent } }, '● Accent')))));
    } else {
      const sl = slide();
      body.append(h('div.small.muted', 'Layout (replaces this slide’s content)'), h('div.pr-layouts', Object.entries(LAYOUT_NAMES).map(([k, n]) => h('div.pr-layout', { onclick: () => edit('Layout', () => { const textEls = sl.elements.filter((x) => x.type === 'text'); const title = textEls[0] ? textEls[0].html.replace(/<[^>]+>/g, '') : ''; const bl = textEls[1] ? [...textEls[1].html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')) : []; sl.layout = k; sl.elements = LAYOUTS[k](themeOf(deck.theme), { title, bullets: bl.length ? bl : undefined }).concat(sl.elements.filter((x) => x.type === 'image')); }) }, n))),
        field('Background', h('div.row', colorInput({ value: /^#/.test(sl.bg || '') ? sl.bg : '#14161b', onInput: (v) => edit('Background', () => { sl.bg = v; }, { merge: true }) }), button({ label: 'Theme default', size: 'sm', variant: 'ghost', onClick: () => edit('Background', () => { delete sl.bg; }) }))),
        field('Transition', select({ options: [['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide'], ['zoom', 'Zoom']].map(([value, label]) => ({ value, label })), value: sl.transition || 'fade', onChange: (v) => edit('Transition', () => { sl.transition = v; }) })));
    }
  }
  function elementInspector(e) {
    const s = e.style ||= {}; const set = (k, v, label = 'Style') => edit(label, () => { s[k] = v; }, { merge: true });
    const g = (k, v) => edit('Position', () => { e[k] = v; }, { merge: true });
    const box = h('div.stack');
    box.append(h('div.panel-head', icon({ text: 'type', image: 'image', shape: 'shapes', icon: 'sparkle' }[e.type] || 'square', 16), h('span.grow', { style: 'font-weight:600' }, e.type[0].toUpperCase() + e.type.slice(1)), iconBtn('trash-2', 'Delete', () => deleteSel(), { size: 'sm' })));
    const body = h('div.pad.stack');
    if (e.type === 'text') body.append(
      field('Font', select({ options: FONTS, value: s.font || 'Inter', onChange: (v) => set('font', v) })),
      h('div.row', field('Size', num({ value: s.size || 40, min: 8, max: 400, onChange: (v) => set('size', v) })), colorInput({ value: s.color || '#ffffff', onInput: (v) => set('color', v) })),
      field('Weight', segmented({ options: [{ value: '400', label: 'Regular' }, { value: '700', label: 'Bold' }, { value: '850', label: 'Heavy' }], value: String(s.weight || 400), onChange: (v) => set('weight', +v) })),
      field('Align', segmented({ options: [{ value: 'left', icon: 'align-left' }, { value: 'center', icon: 'align-center' }, { value: 'right', icon: 'align-right' }], value: s.align || 'left', onChange: (v) => set('align', v) })),
      h('div.row.wrap', button({ label: s.italic ? 'Italic on' : 'Italic', size: 'sm', onClick: () => set('italic', !s.italic) }), button({ label: s.shadow ? 'Shadow on' : 'Shadow', size: 'sm', onClick: () => set('shadow', !s.shadow) }), button({ label: s.bg ? 'Remove box' : 'Add box', size: 'sm', onClick: () => set('bg', s.bg ? '' : 'rgba(0,0,0,.35)') })),
      button({ label: 'Improve text with AI', icon: 'sparkles', size: 'sm', onClick: () => aiImproveText(e) }));
    if (e.type === 'shape') body.append(field('Fill', colorInput({ value: /^#/.test(s.fill) ? s.fill : '#4f86ff', onInput: (v) => set('fill', v) })), field('Outline', h('div.row', colorInput({ value: /^#/.test(s.stroke) ? s.stroke : '#ffffff', onInput: (v) => set('stroke', v) }), num({ value: s.strokeW || 0, min: 0, max: 40, onChange: (v) => set('strokeW', v) }))), e.shape === 'rect' ? slider({ label: 'Corner radius', min: 0, max: 200, value: s.radius || 0, onInput: (v) => set('radius', v) }).el : null);
    if (e.type === 'image') body.append(field('Fit', segmented({ options: [{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }], value: s.fit || 'cover', onChange: (v) => set('fit', v) })), slider({ label: 'Corner radius', min: 0, max: 200, value: s.radius || 0, onInput: (v) => set('radius', v) }).el, button({ label: 'Edit in Photo', icon: 'image', size: 'sm', onClick: () => shell.send('photo', { kind: 'asset', assetId: e.assetId }) }));
    if (e.type === 'icon') body.append(field('Color', colorInput({ value: s.color || '#ffffff', onInput: (v) => set('color', v) })), slider({ label: 'Line weight', min: 0.5, max: 4, step: 0.1, value: s.strokeW || 1.6, onInput: (v) => set('strokeW', v) }).el);
    body.append(slider({ label: 'Opacity', min: 0, max: 100, value: Math.round((s.opacity ?? 1) * 100), unit: '%', onInput: (v) => set('opacity', v / 100) }).el,
      h('div.row', field('X', num({ value: e.x, onChange: (v) => g('x', v) })), field('Y', num({ value: e.y, onChange: (v) => g('y', v) }))), h('div.row', field('W', num({ value: e.w, min: 10, onChange: (v) => g('w', v) })), field('H', num({ value: e.h, min: 5, onChange: (v) => g('h', v) }))),
      h('div.row', button({ label: 'Center', size: 'sm', onClick: () => edit('Center', () => { e.x = Math.round((W - e.w) / 2); e.y = Math.round((H - e.h) / 2); }) }), button({ label: 'Front', size: 'sm', onClick: () => edit('Arrange', () => { const a = slide().elements; a.splice(a.indexOf(e), 1); a.push(e); }) }), button({ label: 'Back', size: 'sm', onClick: () => edit('Arrange', () => { const a = slide().elements; a.splice(a.indexOf(e), 1); a.unshift(e); }) })));
    box.append(body); return box;
  }
  function applyTheme(id) {
    const old = themeOf(deck.theme), t = themeOf(id);
    edit('Theme', () => {
      deck.theme = id;
      for (const sl of deck.slides) for (const e of sl.elements) {
        const s = e.style || {};
        if (e.type === 'text') { if (s.color === old.text) s.color = t.text; else if (s.color === old.muted) s.color = t.muted; else if (s.color === old.accent) s.color = t.accent; if (s.font === old.title) s.font = t.title; else if (s.font === old.body) s.font = t.body; }
        if ((e.type === 'shape' && s.fill === old.accent)) s.fill = t.accent; if (e.type === 'icon' && s.color === old.accent) s.color = t.accent;
      }
    });
  }

  /* ---------- Presenting ---------- */
  function present(start = 0) {
    let i = start; const t0 = Date.now(); let showNotes = false;
    const stageS = h('div.pr-show-stage'); const notesEl = h('div.pr-show-notes'); const timer = h('div', { style: 'font:600 16px var(--mono)' }); const counter = h('div');
    const bar = h('div.pr-show-bar', h('div', counter, timer), notesEl); bar.style.display = 'none';
    const show = h('div.pr-show', stageS, bar);
    const draw = () => {
      const sl = deck.slides[i]; clear(stageS); const s0 = renderSlide(sl); const sc = Math.min(innerWidth / W, innerHeight / H); s0.style.transform = `scale(${sc})`; s0.style.transformOrigin = '0 0';
      stageS.style.width = W * sc + 'px'; stageS.style.height = H * sc + 'px'; s0.style.animation = { fade: 'prFade .45s ease', slide: 'prSlide .5s ease', zoom: 'prZoom .45s ease' }[sl.transition || 'fade'] || '';
      stageS.append(s0); counter.textContent = `Slide ${i + 1} / ${deck.slides.length}`; notesEl.textContent = sl.notes || '(no notes)';
    };
    const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 500);
    const go = (d) => { i = clamp(i + d, 0, deck.slides.length - 1); draw(); };
    const close = () => { clearInterval(tick); window.removeEventListener('keydown', key, true); show.remove(); if (document.fullscreenElement) document.exitFullscreen?.(); slideIdx = i; renderAll(); };
    const key = (e) => { e.stopPropagation(); e.preventDefault(); if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(e.key)) go(1); else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) go(-1); else if (e.key === 'Escape') close(); else if (e.key === 'n' || e.key === 'N') { showNotes = !showNotes; bar.style.display = showNotes ? '' : 'none'; } else if (e.key === 'Home') { i = 0; draw(); } else if (e.key === 'End') { i = deck.slides.length - 1; draw(); } };
    show.addEventListener('click', (e) => { if (e.target.closest('.pr-show-bar')) return; go(e.clientX < innerWidth / 3 ? -1 : 1); });
    show.addEventListener('pointermove', () => { show.classList.add('cursor'); clearTimeout(show._t); show._t = setTimeout(() => show.classList.remove('cursor'), 1500); });
    window.addEventListener('keydown', key, true); document.body.append(show); show.requestFullscreen?.().catch(() => { }); draw();
    window.addEventListener('resize', draw); toast('Presenting. Arrow keys to move, N for notes, Esc to stop.', { ms: 3000 });
  }

  /* ---------- AI ---------- */
  function aiMenu() {
    return [{ label: 'Draft a deck from a topic…', icon: 'presentation', onClick: aiDeck }, { label: 'Write speaker notes for all slides', icon: 'message-square', onClick: aiNotes },
      { label: 'Improve the selected text', icon: 'wand-sparkles', disabled: !selId, onClick: () => { const e = slide().elements.find((x) => x.id === selId); if (e?.type === 'text') aiImproveText(e); } },
      { label: 'Suggest a better layout (offline)', icon: 'layout-template', onClick: autoDesign }];
  }
  async function aiDeck() {
    const topic = await ask({ title: 'Draft a deck with AI', label: 'What is the presentation about? Include the audience and length if you like.', placeholder: 'The history of video games, 8 slides, for a class', okLabel: 'Draft it' }); if (!topic?.trim()) return;
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings first.', { kind: 'warn' }); return; }
    const busy = toast('Drafting your deck…', { ms: 0 });
    try {
      const tx = slideText();
      const res = await ai.json(`Create a slide deck outline for: ${topic}\nReturn JSON: {"title": "...", "theme": one of ${THEMES.map((t) => t.id).join('|')}, "slides": [{"layout": one of title|content|two|section|number|quote, "title": "...", "subtitle": "optional", "bullets": ["${tx.bullets}"], "notes": "speaker notes, 2-3 sentences"}]}. ${tx.rule} First slide uses the title layout.`, { purpose: 'chat' });
      newDeck(res.title || topic, THEMES.some((t) => t.id === res.theme) ? res.theme : 'graphite', res.slides || []);
      toast('Deck drafted. Everything is editable.', { kind: 'ok' });
      learn.signal('presents.ai-deck');
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  // How much text the user said they like on a slide (a quick question after their first AI draft).
  function slideText() {
    const v = learn.pref('presents.slideText', 'points');
    if (v === 'few') return { bullets: '0-3 bullets of 1-4 words', rule: 'Keep slides minimal: a short title and at most 3 bullets of a few words each.', max: 'max 4 words each' };
    if (v === 'full') return { bullets: '2-4 complete sentences', rule: 'Write bullets as clear, complete sentences of up to 20 words.', max: 'complete sentences, max 20 words each' };
    return { bullets: '3-5 short bullets', rule: 'Keep bullets under 10 words.', max: 'max 8 words each' };
  }
  async function aiNotes() {
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings first.', { kind: 'warn' }); return; }
    const busy = toast('Writing speaker notes…', { ms: 0 });
    try {
      const outline = deck.slides.map((sl, i) => `${i + 1}. ${sl.elements.filter((e) => e.type === 'text').map((e) => e.html.replace(/<[^>]+>/g, ' ')).join(' / ')}`).join('\n');
      const res = await ai.json(`Write natural speaker notes (2-4 sentences each) for this deck "${deck.title}". Return JSON {"notes": ["...", ...]} with one entry per slide.\n${outline}`);
      edit('AI notes', () => { (res.notes || []).forEach((n, i) => { if (deck.slides[i]) deck.slides[i].notes = n; }); }); toast('Speaker notes added', { kind: 'ok' });
    } catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }
  async function aiImproveText(e) {
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings first.', { kind: 'warn' }); return; }
    const plain = e.html.replace(/<li>/g, '\n• ').replace(/<[^>]+>/g, '').trim();
    try { const out = await ai.complete(`Rewrite this slide text to be punchier and clearer for a presentation. Keep the same format (bullets stay bullets, ${slideText().max}). Return only the text.\n\n${plain}`, { purpose: 'fast', effort: 'low' }); const lines = out.trim().split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean); edit('AI text', () => { e.html = /<ul>/.test(e.html) ? bullets(lines) : escapeHtml(lines.join(' ')); }); }
    catch (err) { toast(err.message, { kind: 'error' }); }
  }
  function autoDesign() {
    const sl = slide(); const texts = sl.elements.filter((e) => e.type === 'text'); const imgs = sl.elements.filter((e) => e.type === 'image');
    const title = texts[0]?.html.replace(/<[^>]+>/g, '') || ''; const bl = texts[1] ? [...texts[1].html.matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')) : [];
    const next = imgs.length ? 'imageText' : /^\d+%?$/.test(title.trim()) ? 'number' : bl.length > 4 ? 'two' : bl.length ? 'content' : 'section';
    edit('Auto layout', () => { sl.layout = next; sl.elements = LAYOUTS[next](themeOf(deck.theme), { title, bullets: bl.length ? bl : undefined }); imgs.forEach((im) => { if (next === 'imageText') Object.assign(im, { x: 0, y: 0, w: 900, h: 1080 }); sl.elements.unshift(im); }); });
    toast('Applied the “' + LAYOUT_NAMES[next] + '” layout');
  }

  /* ---------- Export ---------- */
  function deckHTML(forPdf) {
    const slidesHtml = deck.slides.map((sl) => { const n = renderSlide(sl); return n.outerHTML; }).join('');
    const css = `body{margin:0;background:#000}.pr-slide{position:relative;width:${W}px;height:${H}px;overflow:hidden;page-break-after:always}.pr-el{position:absolute;box-sizing:border-box}.pr-el.text{white-space:pre-wrap;line-height:1.2}.pr-el.text ul{margin:0;padding-left:1.1em}.pr-el img{width:100%;height:100%;display:block}.pr-el svg{width:100%;height:100%}`;
    if (forPdf) return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${css}@page{size:${W}px ${H}px;margin:0}html,body{width:${W}px}</style></head><body>${slidesHtml}</body></html>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(deck.title)}</title><style>${css}body{display:grid;place-items:center;height:100vh;overflow:hidden}.pr-slide{display:none;transform-origin:center}.pr-slide.on{display:block}</style></head><body>${slidesHtml}<script>let i=0;const s=[...document.querySelectorAll('.pr-slide')];const fit=()=>{const k=Math.min(innerWidth/${W},innerHeight/${H});s.forEach(x=>x.style.transform='scale('+k+')')};const show=()=>s.forEach((x,j)=>x.classList.toggle('on',j===i));addEventListener('keydown',e=>{if(['ArrowRight',' ','PageDown'].includes(e.key))i=Math.min(s.length-1,i+1);if(['ArrowLeft','PageUp'].includes(e.key))i=Math.max(0,i-1);show()});addEventListener('click',()=>{i=Math.min(s.length-1,i+1);show()});addEventListener('resize',fit);fit();show();</script></body></html>`;
  }
  async function inlineImages(html) { for (const sl of deck.slides) for (const e of sl.elements) if (e.type === 'image') { const b = await project.assets.blob(e.assetId); const u = await project.assets.url(e.assetId); if (b && u) html = html.split(u).join(await blobToDataURL(b)); } return html; }
  function exportMenu() {
    return [{ label: 'PDF', icon: 'file', onClick: async () => platform.savePDF(await inlineImages(deckHTML(true)), deck.title + '.pdf', { landscape: true }) },
      { label: 'Web presentation (.html)', icon: 'globe', onClick: async () => platform.download(new Blob([await inlineImages(deckHTML(false))], { type: 'text/html' }), deck.title + '.html') },
      { label: 'Current slide as image (.png)', icon: 'image', onClick: async () => platform.download(await slidePNG(slide()), `${deck.title} - slide ${slideIdx + 1}.png`) },
      { label: 'Send current slide to Photo', icon: 'image', onClick: async () => shell.send('photo', { kind: 'image', blob: await slidePNG(slide()), name: deck.title + ' slide ' + (slideIdx + 1) }) }];
  }
  async function slidePNG(sl) {
    let html = renderSlide(sl).outerHTML; for (const e of sl.elements) if (e.type === 'image') { const b = await project.assets.blob(e.assetId); const u = await project.assets.url(e.assetId); if (b && u) html = html.split(u).join(await blobToDataURL(b)); }
    const css = `.pr-slide{position:relative;width:${W}px;height:${H}px;overflow:hidden;font-family:Inter,system-ui,sans-serif}.pr-el{position:absolute;box-sizing:border-box}.pr-el.text{white-space:pre-wrap;line-height:1.2}.pr-el.text ul{margin:0;padding-left:1.1em}.pr-el img{width:100%;height:100%;display:block}.pr-el svg{width:100%;height:100%}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>${css}</style>${html.replace(/<br>/g, '<br/>').replace(/<img([^>]*?)>/g, '<img$1/>')}</div></foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); await img.decode();
    const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(img, 0, 0); return new Promise((r) => c.toBlob(r, 'image/png'));
  }

  /* ---------- Keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'presents' || isTyping(e) || document.querySelector('.modal-backdrop:not(.closing), .pr-show')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { e.preventDefault(); deleteSel(); }
    else if (e.key === 'F5' || (mod(e) && e.key === 'Enter')) { e.preventDefault(); present(e.shiftKey ? slideIdx : 0); }
    else if (selId && e.key.startsWith('Arrow')) { e.preventDefault(); const list = selIds().map((id) => els().find((x) => x.id === id)); const d = e.shiftKey ? 10 : 1; edit('Nudge', () => { for (const el2 of list) { if (e.key === 'ArrowLeft') el2.x -= d; if (e.key === 'ArrowRight') el2.x += d; if (e.key === 'ArrowUp') el2.y -= d; if (e.key === 'ArrowDown') el2.y += d; } }, { merge: true }); }
    else if (mod(e) && !e.shiftKey && e.key.toLowerCase() === 'a' && slide()) { e.preventDefault(); selectAll(); }
    else if (!selId && (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'PageDown')) { slideIdx = Math.min(deck.slides.length - 1, slideIdx + 1); renderAll(); }
    else if (!selId && (e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'PageUp')) { slideIdx = Math.max(0, slideIdx - 1); renderAll(); }
    else if (e.key === 'Escape') { selId = null; extra.clear(); drawSel(); renderRight(); }
  });

  if (!st.decks.length) newDeck('My presentation'); else openDeck(st.active || st.decks[0].id);

  const T = (name, title, description, properties, run, required) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => a.title || a.theme || '' });
  // The deck's words, slide by slide: titles, bullets, other text boxes and speaker notes. DOMParser documents run no
  // scripts and load no pictures, so this is safe for any text a deck holds.
  function deckText() {
    const plain = (html) => new DOMParser().parseFromString(String(html || '').replace(/<\/(p|li|div|h[1-6])>|<br\s*\/?>/gi, '\n'), 'text/html').body.textContent.replace(/\n{2,}/g, '\n').trim();
    return deck.slides.map((sl) => [...sl.elements.filter((e) => e.type === 'text').map((e) => plain(e.html)), String(sl.notes || '').trim()].filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
  }
  return {
    el,
    onShow: () => { fitStage(); renderThumbs(); },
    onProject: () => { st = project.data('presents', () => ({ decks: [], active: null })); if (!st.decks.length) newDeck('My presentation'); else openDeck(st.active || st.decks[0].id); },
    undo: () => history.undo(), redo: () => history.redo(), invertSelection,
    acceptFiles: async (files) => { const imgs = files.filter((f) => f.type.startsWith('image/')); if (!imgs.length) return false; for (const f of imgs) await addImage(f); return true; },
    receive: async (p) => {
      if (p.kind === 'outline') newDeck(p.title || 'Presentation', 'graphite', p.slides || []);
      else if (p.kind === 'image') { if (!deck) newDeck(); await addImage(p.blob); }
    },
    sendTargets: () => deck ? [{ app: 'writings', label: 'Turn this deck into a document', run: () => shell.send('writings', { kind: 'markdown', title: deck.title, markdown: deck.slides.map((sl) => { const t = sl.elements.filter((e) => e.type === 'text'); return `## ${(t[0]?.html || '').replace(/<[^>]+>/g, '')}\n` + [...(t[1]?.html || '').matchAll(/<li>(.*?)<\/li>/g)].map((m) => `- ${m[1].replace(/<[^>]+>/g, '')}`).join('\n') + (sl.notes ? `\n\n${sl.notes}` : ''); }).join('\n\n') }) }, { app: 'learn', label: 'Make practice questions from these slides', run: () => { const text = deckText(); if (!text) { toast('Add some text to the slides first. Its key words become the questions.'); return; } shell.send('learn', { kind: 'text', title: deck.title, text }); } }, { app: 'photo', label: 'Edit this slide as an image in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await slidePNG(slide()), name: deck.title }) }] : [],
    menus: () => [
      { label: 'File', items: [{ label: 'New presentation', icon: 'plus', onClick: () => newDeck() }, { label: 'Draft a deck with AI…', icon: 'sparkles', onClick: aiDeck }, '-', ...exportMenu()] },
      { label: 'Slide', items: [...Object.entries(LAYOUT_NAMES).map(([k, n]) => ({ label: 'New: ' + n, onClick: () => addSlide(k) })), '-', { label: 'Duplicate slide', icon: 'copy', onClick: () => slideMenu(slideIdx)[1].onClick() }, { label: 'Delete slide', icon: 'trash-2', onClick: () => slideMenu(slideIdx)[4].onClick() }] },
      { label: 'Present', items: [{ label: 'From beginning', icon: 'play', shortcut: 'F5', onClick: () => present(0) }, { label: 'From this slide', shortcut: 'Shift+F5', onClick: () => present(slideIdx) }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'presents.present', title: 'Start presenting', icon: 'play', keywords: ['slideshow', 'fullscreen'], run: () => present(0) },
      { id: 'presents.new', title: 'New slide', icon: 'plus', takesText: true, run: (a) => addSlide('content', a?.text ? { title: a.text } : {}) },
      { id: 'presents.aideck', title: 'Draft a presentation with AI', icon: 'sparkles', run: aiDeck },
      { id: 'presents.pdf', title: 'Export slides as PDF', icon: 'file', run: async () => platform.savePDF(await inlineImages(deckHTML(true)), deck.title + '.pdf', { landscape: true }) },
    ],
    aiPlaceholder: 'Ask for slide ideas or edits…',
    aiSuggestions: ['Add a slide summarizing the key points', 'Make the titles punchier', 'Suggest a theme for this topic', 'Write a strong closing slide'],
    aiGuide: 'You can add slides, change the theme and write speaker notes with tools. Keep slide text short.',
    getContext: () => deck ? `Deck "${deck.title}" (theme ${deck.theme}), current slide ${slideIdx + 1} of ${deck.slides.length}. Slides: ${deck.slides.map((sl, i) => `${i + 1}) ${sl.elements.filter((e) => e.type === 'text').map((e) => plainText(e.html)).join(' | ').slice(0, 160)}`).join('; ')}` : 'No deck open.',
    aiTools: () => [
      T('add_slide', 'Add a slide', 'Add a slide at the end of the deck (or right after the current slide with after_current=true). Layouts: content = a title with bullet points (the usual choice), title = an opening title slide with a subtitle, two = two columns of bullets, section = a section header, number = one big number, quote, imageText, blank.', { layout: { type: 'string', enum: Object.keys(LAYOUTS) }, title: { type: 'string' }, subtitle: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' }, description: 'the bullet points, each a short phrase' }, notes: { type: 'string' }, after_current: { type: 'boolean' } }, async (a) => {
        // Bullet points need a layout that shows them: a title or section slide would drop them without a word.
        const layout = a.bullets?.length && !['content', 'two', 'imageText'].includes(a.layout) ? 'content' : LAYOUTS[a.layout] ? a.layout : 'content';
        addSlide(layout, a, a.after_current ? null : deck.slides.length); return { ok: true, slide: slideIdx + 1, layout, bullets: a.bullets?.length || 0 };
      }, ['title']),
      T('set_theme', 'Change the theme', 'Themes: ' + THEMES.map((t) => t.id).join(', '), { theme: { type: 'string' } }, async ({ theme }) => { if (!THEMES.some((t) => t.id === theme)) return { error: 'Unknown theme' }; applyTheme(theme); return { ok: true }; }, ['theme']),
      T('set_notes', 'Write speaker notes', 'Set speaker notes for a slide (1-based number).', { slide: { type: 'number' }, notes: { type: 'string' } }, async ({ slide: n, notes: nt }) => { const sl = deck.slides[n - 1]; if (!sl) return { error: 'No such slide' }; edit('AI notes', () => { sl.notes = nt; }); return { ok: true }; }, ['slide', 'notes']),
    ],
  };
}
