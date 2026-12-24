// Enterprise Design: the panels on the left. Templates, elements (shapes, lines, photo frames, icons),
// text, photos, colors and layers. Click anything to add it to the middle of the page, or drag it where you want it.
import { h, clear, injectCSS, debounce, pickFiles } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, colorInput, popover, contextMenu, toast, textInput } from '../../core/ui.js';
import { device } from '../../core/device.js';
import { fontPicker, fontStack, FONT_PAIRS, ensureFonts } from '../../core/fonts.js';
import * as M from './model.js';
import * as R from './render.js';
import { TEMPLATES, TEMPLATE_CATEGORIES, templateFonts } from './templates.js';

const CSS = `
.dz-rail { width: 68px; flex: none; background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; align-items: stretch; padding: 6px 0; gap: 2px; }
.dz-rail button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 9px 2px 8px; border: 0; background: none; color: var(--text-3); font-size: 10.5px; border-radius: 0; position: relative; }
.dz-rail button:hover { color: var(--text); background: var(--bg-2); }
.dz-rail button.on { color: var(--text); background: var(--bg-2); }
.dz-rail button.on::before { content: ''; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 0 3px 3px 0; background: var(--accent); }
.dz-panel { width: 300px; flex: none; background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.dz-panel.hidden { display: none; }
/* Phones, tablets and mid-size windows: the panel opens over the page from the rail, and closes again once something is
   added or a template is used, so the page keeps its room. */
@media (max-width: 760px) and (min-height: 501px) { .dz-rail { width: 56px; } .dz-rail button { font-size: 9.5px; } .dz-panel { position: absolute; left: 56px; top: 0; bottom: 0; z-index: 30; width: min(320px, calc(100vw - 72px)); box-shadow: var(--shadow); } }
@media (min-width: 761px) and (max-width: 1100px) { .dz-panel { position: absolute; left: 68px; top: 0; bottom: 0; z-index: 30; width: 320px; box-shadow: var(--shadow); } }
.dz-panel-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 14px; }
.dz-h { font-size: 11.5px; font-weight: 600; color: var(--text-2); text-transform: uppercase; letter-spacing: .05em; display: flex; align-items: center; gap: 6px; }
.dz-h .grow { flex: 1; }
.dz-h button { text-transform: none; letter-spacing: 0; }
.dz-search { position: relative; }
.dz-search .input { width: 100%; padding-left: 30px; }
.dz-search .ico { position: absolute; left: 9px; top: 50%; transform: translateY(-50%); color: var(--text-3); pointer-events: none; }
.dz-tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.dz-tile { aspect-ratio: 1; border-radius: 10px; background: var(--bg-3); border: 1px solid var(--line); display: grid; place-items: center; padding: 8px; cursor: grab; color: #9aa3b2; }
.dz-tile:hover { border-color: var(--accent); background: var(--bg-4); color: #c3cad6; }
.dz-tile svg { width: 100%; height: 100%; overflow: visible; }
.dz-icons { display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px; }
.dz-icons button { aspect-ratio: 1; border-radius: 8px; border: 0; background: none; color: var(--text-2); display: grid; place-items: center; padding: 6px; cursor: grab; }
.dz-icons button:hover { background: var(--bg-3); color: var(--text); }
.dz-icons svg { width: 100%; height: 100%; }
.dz-tpl-cats { display: flex; gap: 6px; flex-wrap: wrap; }
.dz-tpl-cats button { height: 26px; padding: 0 10px; border-radius: 13px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text-2); font-size: 12px; }
.dz-tpl-cats button.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.dz-tpls { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: start; }
.dz-tpl { display: flex; flex-direction: column; gap: 5px; cursor: pointer; background: none; border: 0; padding: 0; text-align: left; color: var(--text-2); font-size: 11.5px; }
.dz-tpl .pv { border-radius: 8px; overflow: hidden; background: var(--bg-3); box-shadow: 0 0 0 1px var(--line); display: grid; place-items: center; }
.dz-tpl .pv svg { display: block; width: 100%; height: auto; }
.dz-tpl:hover .pv { box-shadow: 0 0 0 2px var(--accent); }
.dz-tpl .nm { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dz-tpl .nm span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-tpl .nm span:first-child { color: var(--text); font-weight: 500; }
.dz-tpl .nm span:last-child { color: var(--text-3); font-size: 11px; }
.dz-addtext { display: flex; flex-direction: column; gap: 8px; }
.dz-addtext button { text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--bg-3); color: var(--text); cursor: grab; }
.dz-addtext button:hover { border-color: var(--accent); }
.dz-pairs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dz-pair { padding: 12px 10px; border-radius: 10px; border: 1px solid var(--line); background: #fff; color: #16181d; text-align: center; cursor: grab; display: flex; flex-direction: column; gap: 4px; min-height: 82px; justify-content: center; overflow: hidden; }
.dz-pair:hover { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.dz-pair .a { font-size: 21px; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-pair .b { font-size: 11px; color: #4b5563; }
.dz-styles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dz-style { height: 58px; border-radius: 10px; border: 1px solid var(--line); background: #f3f4f6; display: grid; place-items: center; font-size: 22px; cursor: pointer; overflow: hidden; }
.dz-style:hover { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.dz-photos { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.dz-photo { aspect-ratio: 1; border-radius: 8px; overflow: hidden; background: var(--bg-3); border: 1px solid var(--line); padding: 0; cursor: grab; position: relative; }
.dz-photo img { width: 100%; height: 100%; object-fit: cover; display: block; pointer-events: none; }
.dz-photo:hover { border-color: var(--accent); }
.dz-drop { border: 1.5px dashed var(--line-2); border-radius: 10px; padding: 16px; text-align: center; color: var(--text-3); font-size: 12px; line-height: 1.5; }
.dz-drop.over { border-color: var(--accent); color: var(--text); background: rgba(79,134,255,.08); }
.dz-pal { display: flex; border-radius: 8px; overflow: hidden; height: 30px; cursor: pointer; border: 1px solid var(--line); }
.dz-pal span { flex: 1; }
.dz-pal:hover { outline: 2px solid var(--accent); outline-offset: 1px; }
.dz-palrow { display: flex; flex-direction: column; gap: 4px; }
.dz-palrow .n { font-size: 11.5px; color: var(--text-3); display: flex; justify-content: space-between; }
.dz-brand-colors { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dz-brand-colors > button.c { width: 30px; height: 30px; border-radius: 8px; border: 1px solid rgba(255,255,255,.15); padding: 0; }
.dz-layers { display: flex; flex-direction: column; gap: 2px; }
.dz-layer { display: flex; align-items: center; gap: 8px; height: 34px; padding: 0 6px 0 8px; border-radius: 7px; cursor: pointer; color: var(--text-2); font-size: 12.5px; border: 1px solid transparent; }
.dz-layer:hover { background: var(--bg-3); }
.dz-layer.on { background: rgba(79,134,255,.14); border-color: rgba(79,134,255,.45); color: var(--text); }
.dz-layer.dragover { border-top-color: var(--accent); }
.dz-layer .nm { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-layer .tg { opacity: 0; display: flex; gap: 2px; }
.dz-layer:hover .tg, .dz-layer .tg.keep { opacity: 1; }
.dz-layer .tg button { width: 24px; height: 24px; border: 0; background: none; color: var(--text-3); border-radius: 5px; display: grid; place-items: center; padding: 0; }
.dz-layer .tg button:hover { background: var(--bg-4); color: var(--text); }
.dz-layer.hid .nm { opacity: .45; }
.dz-layer .th { width: 22px; height: 22px; flex: none; border-radius: 4px; background: var(--bg-4); display: grid; place-items: center; overflow: hidden; color: var(--text-3); }
.dz-muted { font-size: 12px; color: var(--text-3); line-height: 1.5; }
`;

// Icons people look for first, and other words for them (the library has 2,000+ more: search finds them).
const POPULAR = 'star heart sparkles sun moon cloud flame zap leaf flower-2 trees mountain coffee pizza cake gift party-popper trophy award crown gem rocket camera eighth-notes headphones phone mail map-pin globe calendar clock check circle-check arrow-right arrow-up-right thumbs-up face-slightly-smiling shopping-bag tag percent house briefcase graduation-cap book-open lightbulb palette paintbrush dumbbell car plane'.split(' ');
const SYNONYMS = { music: 'eighth-notes eighth-note headphones mic disc-3 guitar piano', song: 'eighth-notes mic', note: 'eighth-note sticky-note notebook', love: 'heart heart-handshake', like: 'thumbs-up heart', food: 'pizza utensils cake sandwich salad apple', drink: 'coffee wine beer cup-soda', money: 'banknote dollar-sign coins wallet piggy-bank', shop: 'shopping-bag shopping-cart store tag', sale: 'tag percent badge-percent', location: 'map-pin map navigation', time: 'clock timer hourglass calendar', email: 'mail send inbox', call: 'phone smartphone', web: 'globe link', fire: 'flame', light: 'lightbulb sun', idea: 'lightbulb brain', school: 'graduation-cap book-open school pencil', sport: 'dumbbell trophy medal', travel: 'plane map luggage compass', nature: 'leaf trees mountain flower-2 sprout', weather: 'sun cloud cloud-rain snowflake wind', party: 'party-popper cake gift balloon', person: 'user users face-slightly-smiling', smile: 'face-slightly-smiling face-grinning', happy: 'face-slightly-smiling face-grinning', people: 'users user-round', check: 'check circle-check badge-check', arrow: 'arrow-right arrow-up-right move-right chevron-right', social: 'share-2 message-circle at-sign', chat: 'message-circle messages-square', camera: 'camera aperture', photo: 'image camera', video: 'video film clapperboard', game: 'gamepad-2 dice-5 joystick', pet: 'dog cat paw-print', animal: 'dog cat bird fish rabbit', car: 'car bus truck', home: 'house home', heart: 'heart', star: 'star sparkles' };
const LINES = [
  { id: 'line', name: 'Line', spec: { kind: 'line' } }, { id: 'arrow', name: 'Arrow', spec: { kind: 'line', end: 'arrow' } }, { id: 'double', name: 'Double arrow', spec: { kind: 'line', start: 'arrow', end: 'arrow' } },
  { id: 'dash', name: 'Dashed line', spec: { kind: 'line', dash: 'dash' } }, { id: 'dot', name: 'Dotted line', spec: { kind: 'line', dash: 'dot' } }, { id: 'dots', name: 'Line with dots', spec: { kind: 'line', start: 'circle', end: 'circle' } },
  { id: 'open', name: 'Open arrow', spec: { kind: 'line', end: 'open' } }, { id: 'curve', name: 'Curved line', spec: { kind: 'curve' } },
];
const FRAMES = [['', 'Rectangle'], ['rect', 'Rounded'], ['ellipse', 'Circle'], ['semicircle', 'Arch'], ['triangle', 'Triangle'], ['diamond', 'Diamond'], ['polygon', 'Hexagon'], ['star', 'Star'], ['heart', 'Heart'], ['blob', 'Blob'], ['badge', 'Badge'], ['cloud', 'Cloud']];
export const PALETTES = [
  ['Sunset', ['#2d1e2f', '#e8467c', '#ff7a45', '#ffd166', '#fff4e6']], ['Ocean', ['#0b2447', '#19376d', '#2a6f97', '#5ce1e6', '#e8f7ff']], ['Forest', ['#1b2d1f', '#2f5233', '#6b9e5c', '#c5d86d', '#f4f1de']],
  ['Pastel', ['#4a4e69', '#b392f0', '#ffafcc', '#bde0fe', '#fdfcdc']], ['Bold', ['#111111', '#ff3d3d', '#ffd43b', '#3b82f6', '#ffffff']], ['Earth', ['#3d2616', '#7a4b2a', '#c08552', '#e8c39e', '#fff8ef']],
  ['Neon', ['#07070c', '#ff3cac', '#784ba0', '#2b86c5', '#f5f5ff']], ['Corporate', ['#0f172a', '#1e3a8a', '#2563eb', '#93c5fd', '#f8fafc']], ['Retro', ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51']],
  ['Mono', ['#111111', '#444444', '#888888', '#d4d4d4', '#ffffff']], ['Berry', ['#2b0f2e', '#7b2d6b', '#c2185b', '#f48fb1', '#fce4ec']], ['Mint', ['#14342b', '#2d6a4f', '#52b788', '#b7e4c7', '#f1faee']],
];
const SHAPE_DEFAULTS = { star: { points: 5, inner: 0.5 }, burst: { points: 16, inner: 0.78 }, badge: { points: 18 }, polygon: { sides: 6 }, ring: { inner: 0.6 } };
export const shapeDefaults = (kind) => SHAPE_DEFAULTS[kind] || {};

export function createPanels(D) {
  injectCSS('design-panels', CSS);
  const TABS = [['templates', 'layout-template', 'Templates'], ['elements', 'shapes', 'Elements'], ['text', 'type', 'Text'], ['photos', 'image', 'Photos'], ['colors', 'palette', 'Colors'], ['layers', 'layers', 'Layers']];
  const overlay = () => device.phone || device.medium; // the panel covers the page instead of sitting beside it
  let tab = 'templates', open = !overlay();
  const rail = h('nav.dz-rail', TABS.map(([id, ic, label]) => h('button', { type: 'button', dataset: { tab: id }, onclick: () => show(id, true) }, icon(ic, 20), label)));
  const body = h('div.dz-panel-body');
  const panel = h('div.dz-panel' + (open ? '' : '.hidden'), body);
  const closeOnPhone = () => { if (overlay() && open) show(tab, true); };
  const draggable = (node, spec) => { node.draggable = true; node.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-enterprise-design', JSON.stringify(spec)); e.dataTransfer.effectAllowed = 'copy'; }); return node; };
  const add = (spec) => { D.addElement(spec); closeOnPhone(); };

  function show(id, fromRail) {
    if (fromRail && id === tab && open) { open = false; panel.classList.add('hidden'); syncRail(); D.panelToggled?.(); return; }
    tab = id; open = true; panel.classList.remove('hidden'); syncRail(); draw(); D.panelToggled?.();
  }
  const syncRail = () => { for (const b of rail.children) b.classList.toggle('on', open && b.dataset.tab === tab); };
  function draw() {
    clear(body); body.scrollTop = 0;
    ({ templates: templatesPanel, elements: elementsPanel, text: textPanel, photos: photosPanel, colors: colorsPanel, layers: layersPanel })[tab]();
  }
  function refresh(what) { if (!open) return; if (tab === 'layers' || (tab === 'colors' && what !== 'select') || (tab === 'photos' && what === 'assets')) draw(); }

  /* ---------- Templates ---------- */
  let tplCat = 'all', tplQuery = '', fontsLoaded = false; const tplCache = new Map();
  function templatePreview(t, width) {
    let pg = tplCache.get(t.id); if (!pg) { pg = t.build(); tplCache.set(t.id, pg); }
    const hgt = Math.round(width * pg.h / pg.w);
    return h('div.pv', { innerHTML: R.pageSVG(pg, { idp: 'tp' + t.id + '_', icons: D.icons }, { width, height: hgt }) });
  }
  function templatesPanel() {
    const list = h('div.dz-tpls');
    const search = searchBox('Search templates', tplQuery, (v) => { tplQuery = v; fill(); });
    const cats = h('div.dz-tpl-cats', TEMPLATE_CATEGORIES.map(([id, name]) => h('button', { type: 'button', class: id === tplCat ? 'on' : '', onclick: (e) => { tplCat = id; for (const b of cats.children) b.classList.toggle('on', b === e.currentTarget); fill(); } }, name)));
    const fill = () => {
      clear(list); const q = tplQuery.trim().toLowerCase(); const pg = D.page(); const here = pg && M.formatFor(pg.w, pg.h)?.id;
      const ts = TEMPLATES.filter((t) => (tplCat === 'all' || t.cat === tplCat) && (!q || (t.name + ' ' + t.tags + ' ' + (M.formatById(t.format)?.name || '')).toLowerCase().includes(q)))
        .sort((a, b) => (b.format === here) - (a.format === here));
      for (const t of ts) {
        const f = M.formatById(t.format);
        list.append(h('button', { type: 'button', class: 'dz-tpl', title: `${t.name} (${f?.name || ''}). Click to use it.`, onclick: () => { D.applyTemplate(t); closeOnPhone(); } }, templatePreview(t, 132), h('div.nm', h('span', t.name), h('span', f?.name.replace(/ \(.+\)/, '') || ''))));
      }
      if (!ts.length) list.append(h('div.dz-muted', 'No template matches. Try another word.'));
    };
    body.append(search, cats, h('div.dz-muted', 'Click one to use it. If this page already has things on it, the template goes on a new page.'), list);
    fill();
    if (!fontsLoaded) ensureFonts(templateFonts()).then(() => { fontsLoaded = true; R.clearTextCache(); tplCache.clear(); if (tab === 'templates') fill(); });
  }

  /* ---------- Elements ---------- */
  let elQuery = '';
  const shapeTile = (kind, o = {}) => draggable(h('button', { type: 'button', class: 'dz-tile', title: M.SHAPE_NAMES[kind] || kind, onclick: () => add({ kind: 'shape', shape: kind, ...o }),
    innerHTML: `<svg viewBox="-2 -2 44 44"><path d="${R.shapePath(kind, 40, kind === 'semicircle' ? 22 : kind === 'arrow' ? 26 : kind === 'parallelogram' ? 28 : 40, { radius: o.radius ? 8 : 0, ...shapeDefaults(kind), seed: 'tile' })}" transform="translate(0 ${kind === 'semicircle' ? 9 : kind === 'arrow' ? 7 : kind === 'parallelogram' ? 6 : 0})" fill="currentColor"${kind === 'ring' ? ' fill-rule="evenodd"' : ''}/></svg>` }), { kind: 'shape', shape: kind, ...o });
  const lineTile = (l) => draggable(h('button', { type: 'button', class: 'dz-tile', title: l.name, onclick: () => add(l.spec), innerHTML: lineIcon(l.id) }), l.spec);
  const frameTile = ([mask, name]) => draggable(h('button', { type: 'button', class: 'dz-tile', title: name + ' photo frame', onclick: () => add({ kind: 'frame', mask }),
    innerHTML: `<svg viewBox="-2 -2 44 44"><path d="${R.shapePath(mask || 'rect', 40, mask === 'semicircle' ? 40 : 40, { radius: mask === 'rect' ? 8 : 0, ...shapeDefaults(mask), seed: 'tile' })}" fill="#3a4250" stroke="currentColor" stroke-width="1.5"/><g transform="translate(12 12) scale(.67)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></g></svg>` }), { kind: 'frame', mask });
  const iconTile = (name) => draggable(h('button', { type: 'button', title: name.replace(/-/g, ' '), onclick: () => add({ kind: 'icon', icon: name }), innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${D.icons[name] || ''}</svg>` }), { kind: 'icon', icon: name });
  function elementsPanel() {
    const results = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } });
    const search = searchBox('Search shapes and 2,000+ icons', elQuery, (v) => { elQuery = v; fill(); });
    const fill = () => {
      clear(results); const q = elQuery.trim().toLowerCase();
      if (!q) {
        results.append(h('div.dz-h', 'Shapes'), h('div.dz-tiles', shapeTile('rect'), shapeTile('rect', { radius: 0.18 }), ...R.SHAPE_LIST.filter((k) => k !== 'rect').map((k) => shapeTile(k))));
        results.append(h('div.dz-h', 'Lines and arrows'), h('div.dz-tiles', LINES.map(lineTile)));
        results.append(h('div.dz-h', 'Photo frames'), h('div.dz-muted', 'Add a frame, then drop a photo on it. The photo fills the shape.'), h('div.dz-tiles', FRAMES.map(frameTile)));
        results.append(h('div.dz-h', 'Draw'), h('div.dz-row', button({ icon: 'pen-tool', label: 'Pen', size: 'sm', title: 'P: click for corners, drag for curves', onClick: () => D.setTool('pen') }), button({ icon: 'pencil', label: 'Pencil', size: 'sm', title: 'Draw freehand', onClick: () => D.setTool('pencil') }),
          colorInput({ value: D.pencil.color, title: 'Pencil color', onInput: (v) => { D.pencil.color = v; } }),
          h('select.select', { title: 'Pencil size', style: { width: '74px' }, onchange: (e) => { D.pencil.width = +e.target.value; } }, [2, 4, 6, 10, 16, 24, 40].map((w) => h('option', { value: w, selected: w === D.pencil.width }, w + ' px')))));
        results.append(h('div.dz-h', 'Icons', h('span.grow'), h('span.dz-muted', { style: { textTransform: 'none', letterSpacing: 0 } }, 'Search for more')), h('div.dz-icons', POPULAR.filter((n) => D.icons[n]).map(iconTile)));
        return;
      }
      const words = q.split(/\s+/);
      const shapes = R.SHAPE_LIST.filter((k) => words.every((w) => (k + ' ' + (M.SHAPE_NAMES[k] || '')).toLowerCase().includes(w)));
      const lines = LINES.filter((l) => words.every((w) => l.name.toLowerCase().includes(w) || 'line arrow'.includes(w)));
      const frames = FRAMES.filter(([m, n]) => words.every((w) => (n + ' frame photo picture image').toLowerCase().includes(w)));
      const icons = searchIcons(D.icons, q);
      if (shapes.length) results.append(h('div.dz-h', 'Shapes'), h('div.dz-tiles', shapes.map((k) => shapeTile(k))));
      if (lines.length) results.append(h('div.dz-h', 'Lines'), h('div.dz-tiles', lines.map(lineTile)));
      if (frames.length) results.append(h('div.dz-h', 'Photo frames'), h('div.dz-tiles', frames.map(frameTile)));
      results.append(h('div.dz-h', `Icons (${icons.length})`), icons.length ? h('div.dz-icons', icons.slice(0, 240).map(iconTile)) : h('div.dz-muted', 'No icon matches “' + elQuery + '”. Try a simpler word.'));
    };
    body.append(search, results); fill();
  }

  /* ---------- Text ---------- */
  function textPanel() {
    const t = (role, label, style) => draggable(h('button', { type: 'button', style, onclick: () => add({ kind: 'text', role }) }, label), { kind: 'text', role });
    body.append(h('div.dz-addtext', t('heading', 'Add a heading', { fontSize: '22px', fontWeight: '800' }), t('subheading', 'Add a subheading', { fontSize: '16px', fontWeight: '600' }), t('body', 'Add a little body text', { fontSize: '13px' })));
    body.append(h('div.dz-h', 'Font pairs'), h('div.dz-muted', 'A heading and text font that look good together.'),
      h('div.dz-pairs', FONT_PAIRS.map((p) => draggable(h('button', { type: 'button', class: 'dz-pair', title: `${p.head} with ${p.body}`, onclick: () => add({ kind: 'pair', pair: p.name }) }, h('span.a', { style: { fontFamily: fontStack(p.head), fontWeight: p.headW } }, p.name), h('span.b', { style: { fontFamily: fontStack(p.body), fontWeight: p.bodyW } }, `${p.head} + ${p.body}`)), { kind: 'pair', pair: p.name }))));
    ensureFonts(FONT_PAIRS.flatMap((p) => [{ family: p.head, weight: p.headW }, { family: p.body, weight: p.bodyW }]));
    body.append(h('div.dz-h', 'Text styles'), h('div.dz-muted', 'Click to style the selected text, or to add new text in that style.'),
      h('div.dz-styles', D.TEXT_STYLES.map((s) => h('button', { type: 'button', class: 'dz-style', title: s.name, style: s.tile, onclick: () => D.applyTextStyle(s.id) }, s.name))));
  }

  /* ---------- Photos ---------- */
  function photosPanel() {
    const drop = h('div.dz-drop', icon('upload', 20), h('div', 'Drop photos here, or onto a photo frame on the page.'));
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', async (e) => { e.preventDefault(); drop.classList.remove('over'); const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')); if (files.length) { await D.importPhotos(files); draw(); } });
    body.append(h('div.dz-row', button({ icon: 'upload', label: 'Upload photos', variant: 'primary', size: 'sm', onClick: async () => { const files = await pickFiles({ accept: 'image/*', multiple: true }); if (files?.length) { await D.importPhotos(files); draw(); } } }),
      button({ icon: 'sparkles', label: 'Create with AI', size: 'sm', title: 'Describe a picture and an image AI makes it (needs an image AI in Settings → AI models & keys)', onClick: () => D.genImage() })), drop);
    const imgs = D.project.assets.list('image').slice().reverse();
    if (!imgs.length) { body.append(h('div.dz-muted', 'Photos you add to this project (in any Enterprise app) show up here.')); return; }
    const grid = h('div.dz-photos');
    for (const a of imgs) {
      const img = h('img', { alt: a.name, loading: 'lazy' }); D.project.assets.url(a.id).then((u) => { if (u) img.src = u; });
      const b = draggable(h('button', { type: 'button', class: 'dz-photo', title: a.name + ' (click to add, or drag onto a frame)', onclick: () => add({ kind: 'photo', asset: a.id }) }, img), { kind: 'photo', asset: a.id });
      b.addEventListener('contextmenu', (e) => contextMenu(e, [{ label: 'Add to the page', icon: 'plus', onClick: () => add({ kind: 'photo', asset: a.id }) }, { label: 'Use as the page background', icon: 'layout-template', onClick: () => D.setBackgroundPhoto(a.id) }, { label: 'Colors from this photo', icon: 'palette', onClick: () => { show('colors'); D.paletteFromAsset(a.id).then(showExtracted); } }]));
      grid.append(b);
    }
    body.append(h('div.dz-h', 'In this project'), grid);
  }

  /* ---------- Colors ---------- */
  let baseColor = null, extracted = null;
  const palRow = (name, colors, extra) => h('div.dz-palrow', h('div.n', h('span', name), extra || h('span', 'Click to apply')), h('div.dz-pal', { dataset: { tip: 'Recolor the whole design with these colors' }, onclick: () => D.applyPalette(colors) }, colors.map((c) => h('span', { style: { background: c } }))));
  function showExtracted(colors) { extracted = colors; if (tab === 'colors') draw(); }
  function colorsPanel() {
    const used = D.docColors();
    if (used.length) {
      body.append(h('div.dz-h', 'Colors in this design'), h('div.dz-muted', 'Click a color to change it everywhere.'),
        h('div.dz-brand-colors', used.slice(0, 20).map((c) => { const b = h('button.c', { type: 'button', style: { background: c }, dataset: { tip: c } }); b.onclick = () => recolorPopover(b, c); return b; })));
    }
    const base = baseColor || used.find((c) => M.hexToRgb(c) && M.rgbToHsl(...Object.values(M.hexToRgb(c)).slice(0, 3)).s > 0.25) || '#4f86ff';
    body.append(h('div.dz-h', 'Palette ideas', h('span.grow'), colorInput({ value: base, title: 'Start from this color', onChange: (v) => { baseColor = v; draw(); } })),
      ...M.harmonies(base).map((p) => palRow(p.name, p.colors)));
    body.append(h('div.dz-h', 'From a photo'), h('div.dz-row', button({ icon: 'image', label: 'Pick colors from a photo…', size: 'sm', onClick: async () => { const c = await D.paletteFromPhoto(); if (c) showExtracted(c); } })));
    if (extracted?.length) body.append(palRow('From your photo', extracted));
    body.append(h('div.dz-h', 'Ready-made palettes'), ...PALETTES.map(([n, c]) => palRow(n, c)));
    // Brand kit
    const brand = D.brand();
    const colorsRow = h('div.dz-brand-colors', brand.colors.map((c, i) => h('button.c', { type: 'button', style: { background: c }, dataset: { tip: c + ' (right-click to remove)' }, onclick: () => D.useBrandColor(c), oncontextmenu: (e) => contextMenu(e, [{ label: 'Remove from brand colors', icon: 'trash', onClick: () => { brand.colors.splice(i, 1); D.saveBrand(); draw(); } }]) })),
      colorInput({ value: '#4f86ff', title: 'Add a brand color', onChange: (v) => { if (!brand.colors.includes(v)) { brand.colors.push(v); D.saveBrand(); draw(); } } }));
    body.append(h('div.dz-h', 'Brand kit'), h('div.dz-muted', 'Your colors and fonts, kept with this project. New text uses your fonts.'), colorsRow,
      h('div.dz-row', h('span.dz-muted', { style: { width: '58px' } }, 'Headings'), fontPicker({ value: brand.heading || 'Montserrat', width: 190, onChange: (f) => { brand.heading = f; D.saveBrand(); }, ui: { h, popover, icon } })),
      h('div.dz-row', h('span.dz-muted', { style: { width: '58px' } }, 'Text'), fontPicker({ value: brand.body || 'Inter', width: 190, onChange: (f) => { brand.body = f; D.saveBrand(); }, ui: { h, popover, icon } })),
      h('div.dz-row', button({ icon: 'type', label: 'Use brand fonts here', size: 'sm', onClick: () => D.applyBrandFonts() }), brand.colors.length >= 2 ? button({ icon: 'palette', label: 'Use brand colors here', size: 'sm', onClick: () => D.applyPalette(brand.colors) }) : null));
  }
  function recolorPopover(anchor, color) {
    let cur = color;
    const ci = colorInput({ value: color, onInput: (v) => { D.edit('Change color', () => D.recolor(cur, v), { soft: true }); cur = v; anchor.style.background = v; } });
    popover(anchor, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } }, h('div.dz-muted', 'Pick a new color. Everything in this color changes with it.'), ci,
      h('div.swatch-row', [...D.brand().colors, '#ffffff', '#16181d', '#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899'].map((c) => h('button.swatch-btn', { type: 'button', style: { background: c }, onclick: () => { D.edit('Change color', () => D.recolor(cur, c)); cur = c; anchor.style.background = c; ci.set(c); } })))), { width: 240, onClose: () => draw() });
  }

  /* ---------- Layers ---------- */
  function layersPanel() {
    const pg = D.page(); if (!pg) return;
    const sel = new Set(D.cv.selection);
    body.append(h('div.dz-muted', 'The top of the list is in front. Drag to change the order.'));
    const list = h('div.dz-layers');
    const row = (it, depth, parentList) => {
      const thumb = h('span.th', it.type === 'icon' ? { innerHTML: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">${D.icons[it.icon] || ''}</svg>` } : {}, it.type === 'icon' ? null : icon({ text: 'type', shape: 'square', image: 'image', line: 'minus', path: 'spline', group: 'group' }[it.type] || 'square', 14));
      if (it.type === 'shape' || it.type === 'text') thumb.style.color = R.paintCSS(it.fill).startsWith('#') ? R.paintCSS(it.fill).slice(0, 7) : '';
      const nm = h('span.nm', M.itemName(it));
      const r = h('div', { class: 'dz-layer' + (sel.has(it.id) ? ' on' : '') + (it.hidden ? ' hid' : ''), style: { paddingLeft: 8 + depth * 16 + 'px' }, draggable: true },
        thumb, nm,
        h('span', { class: 'tg' + (it.hidden || it.locked ? ' keep' : '') },
          h('button', { type: 'button', dataset: { tip: it.hidden ? 'Show' : 'Hide' }, onclick: (e) => { e.stopPropagation(); D.edit(it.hidden ? 'Show' : 'Hide', () => { it.hidden = !it.hidden; }); } }, icon(it.hidden ? 'eye-off' : 'eye', 14)),
          h('button', { type: 'button', dataset: { tip: it.locked ? 'Unlock' : 'Lock' }, onclick: (e) => { e.stopPropagation(); D.edit(it.locked ? 'Unlock' : 'Lock', () => { it.locked = !it.locked; }); } }, icon(it.locked ? 'lock' : 'lock-open', 14))));
      r.onclick = (e) => { const ids = e.shiftKey || e.ctrlKey || e.metaKey ? (sel.has(it.id) ? [...sel].filter((x) => x !== it.id) : [...sel, it.id]) : [it.id]; if (depth > 0) D.cv.scope = M.findItem(pg, it.id)?.parent?.id || null; D.cv.select(ids, { keepScope: depth > 0 }); };
      r.ondblclick = (e) => { e.stopPropagation(); const inp = h('input.input', { value: it.name || M.itemName(it), style: { height: '24px', flex: '1' } }); nm.replaceWith(inp); inp.focus(); inp.select(); const done = (save) => { if (save && inp.value.trim()) D.edit('Rename', () => { it.name = inp.value.trim(); }); else draw(); }; inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); }; inp.onblur = () => done(true); };
      r.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-dz-layer', it.id); e.dataTransfer.effectAllowed = 'move'; });
      r.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('text/x-dz-layer')) { e.preventDefault(); r.classList.add('dragover'); } });
      r.addEventListener('dragleave', () => r.classList.remove('dragover'));
      r.addEventListener('drop', (e) => { e.preventDefault(); r.classList.remove('dragover'); const id = e.dataTransfer.getData('text/x-dz-layer'); if (id && id !== it.id) D.moveLayer(id, it.id); });
      list.append(r);
      if (it.type === 'group') for (const c of [...it.children].reverse()) row(c, depth + 1, it.children);
      void parentList;
    };
    for (const it of [...pg.items].reverse()) row(it, 0, pg.items);
    if (!pg.items.length) list.append(h('div.dz-muted', 'This page is empty. Add something from the other tabs.'));
    body.append(list);
  }

  function searchBox(placeholder, value, onInput) {
    const inp = textInput({ value, placeholder, onInput: debounce(onInput, 120) });
    return h('div.dz-search', icon('search', 15), inp);
  }

  syncRail(); if (open) draw();
  return { rail, panel, show, refresh, get tab() { return tab; }, get open() { return open; } };
}

export function searchIcons(icons, q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const names = Object.keys(icons); const words = q.split(/\s+/); const out = new Map();
  const score = (n) => { if (n === q) return 100; if (n.startsWith(q)) return 80 - n.length / 10; if (n.split('-').includes(q)) return 70 - n.length / 10; if (words.every((w) => n.includes(w))) return 40 - n.length / 10; return 0; };
  for (const n of names) { const s = score(n); if (s > 0) out.set(n, s); }
  for (const w of words) for (const n of (SYNONYMS[w] || '').split(' ')) if (n && icons[n] && !out.has(n)) out.set(n, 60);
  return [...out.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
}

function lineIcon(id) {
  const base = '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">';
  const arrow = (x, y, dir) => `<path d="M${x - 7 * dir} ${y - 6}L${x} ${y}L${x - 7 * dir} ${y + 6}" ${id === 'open' ? '' : 'fill="currentColor"'}/>`;
  const body = {
    line: '<path d="M4 20H36"/>', arrow: '<path d="M4 20H32"/>' + arrow(36, 20, 1), double: '<path d="M8 20H32"/>' + arrow(36, 20, 1) + arrow(4, 20, -1),
    dash: '<path d="M4 20H36" stroke-dasharray="6 5"/>', dot: '<path d="M4 20H36" stroke-dasharray="0 6"/>', dots: '<path d="M8 20H32"/><circle cx="6" cy="20" r="3" fill="currentColor"/><circle cx="34" cy="20" r="3" fill="currentColor"/>',
    open: '<path d="M4 20H35"/>' + arrow(36, 20, 1), curve: '<path d="M4 30C12 4 28 36 36 10"/>',
  }[id] || '';
  return base + body + '</svg>';
}
