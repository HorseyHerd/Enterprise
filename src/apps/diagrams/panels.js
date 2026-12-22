// Enterprise Diagrams: the side panels. Left: the shape library (drag a shape onto the page, or click to add it
// in the middle). Right: how the selection looks (colors, text, lines, arrowheads, size) or, with nothing
// selected, the page (theme, layout direction, grid).
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, segmented, toggle, num, colorInput, popover, dropdown, select as selectBox } from '../../core/ui.js';
import { fontPicker } from '../../core/fonts.js';
import * as M from './model.js';
import { SHAPES, LIBRARY, libraryItem, shapeOf, isContainer } from './shapes.js';
import { THEMES, TONES, toneColor, themeById, styleOf, connStyleOf, BRANCH_TONES, isHex } from './themes.js';
import { swatchSVG, headSVG } from './render.js';

const put = (node, ...kids) => { clear(node).append(...kids.flat().filter((k) => k != null && k !== false)); return node; };
const svgEl = (markup, cls = '') => { const s = h('span' + (cls ? '.' + cls : '')); s.innerHTML = markup; return s; };
const row = (label, ...ctl) => h('div.dgf-row', h('span.dgf-lbl', label), h('div.dgf-ctl', ...ctl.filter(Boolean)));
const sec = (title, ...kids) => h('div.dgf-sec', title ? h('div.dgf-h', title) : null, ...kids.filter(Boolean));
const HEADS = [['none', 'None'], ['arrow', 'Arrow'], ['open', 'Open arrow'], ['triangle', 'Hollow triangle'], ['diamond', 'Diamond'], ['diamond-o', 'Hollow diamond'], ['circle', 'Dot'], ['circle-o', 'Ring'], ['bar', 'Bar'], ['cross', 'Cross'], ['one', 'One'], ['only-one', 'Exactly one'], ['many', 'Many'], ['one-many', 'One or more'], ['zero-many', 'Zero or more'], ['zero-one', 'Zero or one']];
const DASHES = [['solid', 'Solid'], ['dash', 'Dashed'], ['dot', 'Dotted'], ['long', 'Long dashes']];
const SWAP_SHAPES = ['rect', 'rounded', 'ellipse', 'diamond', 'terminator', 'parallelogram', 'hexagon', 'triangle', 'cylinder', 'document', 'predefined', 'cloud', 'note', 'sticky', 'person', 'octagon', 'star', 'trapezoid', 'manual', 'delay', 'display', 'callout', 'chevron', 'text'];
const OPEN_KEY = 'enterprise.diagrams.libOpen';

/* ================= Library (left) ================= */
export function createLibrary(E) {
  const el = h('div.dgl');
  const q = h('input.dgl-q', { placeholder: 'Search shapes and icons', spellcheck: false });
  const list = h('div.dgl-list');
  el.append(h('label.dgl-search', icon('search', 14), q), list);
  let open; try { open = new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || 'null') || ['basic', 'flow', 'mind', 'net']); } catch { open = new Set(['basic', 'flow', 'mind', 'net']); }
  const saveOpen = () => { try { localStorage.setItem(OPEN_KEY, JSON.stringify([...open])); } catch { /* ignore */ } };
  q.addEventListener('input', debounce(() => render(), 90));
  q.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { q.value = ''; render(); q.blur(); } if (e.key === 'Enter') { const b = list.querySelector('.dgl-item'); b?.click(); } });

  const tile = (item) => {
    const T = E.theme(); const extra = { ...item.extra, icons: E.icons() };
    const b = h('button.dgl-item', { type: 'button', title: item.name, dataset: { tip: item.name } }, svgEl(swatchSVG(item.shape, T, extra, 38)));
    b.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; e.preventDefault(); E.startPlace(item, e, swatchSVG(item.shape, T, extra, 44)); });
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); E.placeItem(item, null); } });
    return b;
  };
  const iconTile = (name) => tile({ shape: 'icon', name: name.replace(/-/g, ' '), extra: { icon: name, text: cap(name.replace(/-/g, ' ')) } });

  function render() {
    const s = q.value.trim().toLowerCase(); const T = E.theme(); void T;
    if (s) {
      const words = s.split(/\s+/);
      const hits = LIBRARY.flatMap((c) => c.items.map(libraryItem)).filter((it) => words.every((w) => it.keys.includes(w) || it.name.toLowerCase().includes(w)));
      const seen = new Set(); const uniq = hits.filter((it) => { const k = it.shape + it.name; if (seen.has(k)) return false; seen.add(k); return true; });
      const icons = E.icons(); const iconHits = icons ? Object.keys(icons).filter((n) => words.every((w) => n.includes(w))).slice(0, 48) : [];
      if (!icons) E.loadIcons().then(() => { if (q.value.trim()) render(); });
      put(list, uniq.length ? h('div.dgl-grid', ...uniq.map(tile)) : null,
        iconHits.length ? h('div.dgl-sub', 'Icons') : null, iconHits.length ? h('div.dgl-grid', ...iconHits.map(iconTile)) : null,
        !uniq.length && !iconHits.length ? h('div.dgl-none', icons ? 'Nothing matches. Try another word.' : 'Searching…') : null);
      return;
    }
    put(list, ...LIBRARY.map((c) => {
      const isOpen = open.has(c.id);
      const head = h('button.dgl-cat' + (isOpen ? '.open' : ''), { type: 'button', onclick: () => { if (open.has(c.id)) open.delete(c.id); else open.add(c.id); saveOpen(); render(); } }, icon('chevron-right', 13, 'dgl-chev'), h('span', c.title));
      const body = isOpen ? h('div.dgl-grid', ...c.items.map(libraryItem).map(tile), c.id === 'net' ? h('button.dgl-item.dgl-more', { type: 'button', title: 'More icons', dataset: { tip: 'More icons (over 2,000)' }, onclick: (e) => iconPicker(e.currentTarget, (name) => E.placeItem({ shape: 'icon', name, extra: { icon: name, text: cap(name.replace(/-/g, ' ')) } }, null)) }, icon('ellipsis', 18)) : null) : null;
      return h('div.dgl-sec', head, body);
    }));
  }
  /** A searchable picker for all icons. */
  function iconPicker(anchor, onPick) {
    const inp = h('input.dgl-q', { placeholder: 'Search icons', spellcheck: false }); const grid = h('div.dgi-grid');
    const draw = () => {
      const icons = E.icons(); if (!icons) { put(grid, h('div.dgl-none', 'Loading icons…')); return; }
      const s = inp.value.trim().toLowerCase(); const names = Object.keys(icons).filter((n) => !s || s.split(/\s+/).every((w) => n.includes(w))).slice(0, 240);
      put(grid, ...names.map((n) => { const b = h('button.dgi-ic', { type: 'button', title: n, onclick: () => { pop.close(); onPick(n); } }); b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[n]}</svg>`; return b; }), names.length ? null : h('div.dgl-none', 'No icons match.'));
    };
    inp.addEventListener('input', debounce(draw, 80)); inp.addEventListener('keydown', (e) => e.stopPropagation());
    const pop = popover(anchor, h('div.dgi', h('label.dgl-search', icon('search', 14), inp), grid), { width: 340, placement: 'right' });
    draw(); if (!E.icons()) E.loadIcons().then(draw); setTimeout(() => inp.focus(), 20);
  }
  return { el, render, focusSearch: () => { q.focus(); q.select(); }, iconPicker };
}
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/* ================= Format (right) ================= */
export function createFormat(E) {
  const el = h('div.dgf');
  const nodes = () => [...E.sel].map((id) => M.nodeById(E.page(), id)).filter(Boolean);
  const conns = () => [...E.sel].map((id) => M.connById(E.page(), id)).filter(Boolean);
  const setN = (label, fn) => E.edit(label, () => { for (const n of nodes()) fn(n); }, { soft: true, refit: true });
  const setC = (label, fn) => E.edit(label, () => { for (const c of conns()) fn(c); }, { soft: true });

  function render() {
    if (!E.page()) { clear(el); return; }
    const ns = nodes(), cs = conns();
    if (!ns.length && !cs.length) return put(el, ...pagePanel());
    put(el, ns.length ? nodePanel(ns) : null, cs.length ? connPanel(cs, !!ns.length) : null);
  }

  /* ---------- Page ---------- */
  function pagePanel() {
    const doc = E.doc(), pg = E.page();
    const themes = h('div.dgf-themes', ...THEMES.map((T) => {
      const b = h('button.dgf-theme' + (doc.theme === T.id ? '.on' : ''), { type: 'button', title: T.name, onclick: () => E.setTheme(T.id) },
        svgEl(themePreview(T), 'dgf-tprev'), h('span', T.name));
      return b;
    }));
    const name = h('input.dgf-in', { value: pg.name, spellcheck: false });
    name.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
    name.addEventListener('change', () => { const v = name.value.trim(); if (v && v !== pg.name) E.edit('Rename page', () => { pg.name = v; }); });
    const n = pg.items.length, c = pg.conns.length;
    return [
      sec('Page', row('Name', name), h('div.dgf-note', n ? `${n} ${n === 1 ? 'shape' : 'shapes'} and ${c} ${c === 1 ? 'line' : 'lines'}.` : 'Empty. Double-click anywhere to add a shape, or drag one from the left.')),
      sec('Theme', themes),
      sec('Layout',
        row('Direction', segmented({ value: E.page()?.flow || doc.flow || 'TB', onChange: (v) => E.setFlow(v), options: [{ value: 'TB', icon: 'arrow-down', title: 'Top to bottom' }, { value: 'LR', icon: 'arrow-right', title: 'Left to right' }] })),
        h('div.dgf-btns', button({ icon: 'wand-sparkles', label: 'Tidy up', size: 'sm', title: 'Line everything up neatly in the chosen direction', onClick: () => E.tidy() }), button({ icon: 'stethoscope', label: 'Check', size: 'sm', title: 'Look for loose ends and small problems', onClick: () => E.check() }))),
      sec('Lines', row('New lines', segmented({ value: doc.lineRoute || 'ortho', onChange: (v) => E.edit('Line style', () => { doc.lineRoute = v; }), options: [{ value: 'ortho', icon: 'corner-down-right', title: 'Elbow' }, { value: 'straight', icon: 'move-up-right', title: 'Straight' }, { value: 'curve', icon: 'spline', title: 'Curved' }] }))),
      sec('Grid', toggle({ value: doc.grid !== false, label: 'Show the grid', onChange: (v) => E.edit('Grid', () => { doc.grid = v; }) }), toggle({ value: doc.snap !== false, label: 'Snap to the grid', onChange: (v) => E.edit('Snap', () => { doc.snap = v; }) })),
      h('div.dgf-tips', h('b', 'Tips'), h('ul',
        h('li', 'Double-click to add a shape or type in one.'), h('li', 'Hover a shape and drag one of its arrows to draw a line. Click an arrow to add the next shape.'),
        h('li', 'In mind maps and org charts, Tab adds a topic under it and Enter adds one next to it.'), h('li', 'Hold Space and drag, or use two fingers, to move around. Ctrl + scroll zooms.'))),
    ];
  }
  function themePreview(T) {
    const a = T.tone('blue'), b = T.strong('green');
    return `<svg viewBox="0 0 72 40" width="72" height="40"><rect width="72" height="40" rx="6" fill="${T.bg}"/><rect x="7" y="9" width="24" height="16" rx="${T.sketch ? 5 : 3}" fill="${a.fill}" stroke="${a.stroke}" stroke-width="1.2"/><path d="M31 17H41" stroke="${T.line}" stroke-width="1.4"/><path d="M38 14.5L41.5 17L38 19.5" fill="none" stroke="${T.line}" stroke-width="1.4"/><rect x="42" y="9" width="23" height="16" rx="8" fill="${b.fill}" stroke="${b.stroke}" stroke-width="1"/><rect x="11" y="30" width="50" height="3" rx="1.5" fill="${T.muted}" opacity="0.5"/></svg>`;
  }

  /* ---------- Shapes ---------- */
  function nodePanel(ns) {
    const P = E.page(), T = E.theme(), n = ns[0], S = shapeOf(n), one = ns.length === 1;
    const info = M.treeInfo(P, BRANCH_TONES).get(n.id) || {}; const st = styleOf(n, T, info);
    const role = S.role; const textual = role !== 'icon' && role !== 'image' && n.shape !== 'lines' && n.shape !== 'avatar' && n.shape !== 'imgph' && n.shape !== 'dot' && n.shape !== 'bar';
    const title = one ? (M.isTree(n) ? (n.tree === 'mind' ? (n.parent ? 'Topic' : 'Main topic') : 'Person') : S.name) : `${ns.length} shapes`;
    const shapeBtn = one && !M.isTree(n) && !isContainer(n) && role !== 'table' ? h('button.dgf-swap', { type: 'button', title: 'Change the shape', dataset: { tip: 'Change the shape' }, onclick: (e) => swapShape(e.currentTarget) }, svgEl(swatchSVG(n.shape, T, { ...n, text: '', icons: E.icons() }, 26)), icon('chevron-down', 12)) : null;

    // Color
    const curTone = n.tone !== undefined ? n.tone : S.defaults?.tone ?? null;
    const tones = h('div.dgf-tones',
      h('button.dgf-tone.none' + (curTone == null && !isHex(n.fill) ? '.on' : ''), { type: 'button', title: role === 'mind' ? 'Branch color' : 'No color', onclick: () => setN('Color', (x) => { delete x.fill; x.tone = role === 'sticky' ? 'yellow' : null; if (shapeOf(x).role === 'mind') delete x.tone; }) }),
      ...TONES.map(([k, name, c]) => h('button.dgf-tone' + (curTone === k && !isHex(n.fill) ? '.on' : ''), { type: 'button', title: name, style: { background: c }, onclick: () => setN('Color', (x) => { x.tone = k; delete x.fill; }) })),
      colorInput({ value: isHex(n.fill) ? n.fill : (isHex(st.fill) ? st.fill : '#ffffff'), title: 'Any color', onChange: (v) => setN('Color', (x) => { x.fill = v; }) }));
    const strongOk = role !== 'sticky' && role !== 'container' && role !== 'text' && !(role === 'mind' && (info.depth ?? 0) >= 2);
    const colorSec = role === 'image' ? null : sec('Color', tones,
      strongOk ? toggle({ value: !!st.fill && st.fill !== 'none' && (n.strong ?? S.defaults?.strong ?? (role === 'mind' && !n.parent)), label: 'Solid fill', title: 'Fill the shape with the full color', onChange: (v) => setN('Solid fill', (x) => { x.strong = v; if (v && !x.tone && shapeOf(x).role !== 'mind') x.tone = 'blue'; }) }) : null);

    // Text
    const textSec = textual ? sec('Text',
      row('Font', fontPicker({ value: n.font || T.font, width: 150, ui: { h, popover, icon }, onChange: (v) => setN('Font', (x) => { x.font = v; }) })),
      row('Size', num({ value: Math.round(st.size), min: 6, max: 160, step: 1, width: 58, onChange: (v) => setN('Text size', (x) => { x.size = v; }) }),
        h('div.dgf-tg', tbtn('bold', 'Bold (Ctrl+B)', st.bold, () => setN('Bold', (x) => { x.bold = !st.bold; })), tbtn('italic', 'Italic (Ctrl+I)', st.italic, () => setN('Italic', (x) => { x.italic = !st.italic; })))),
      role === 'table' || role === 'person' ? null : row('Align', segmented({ value: st.align, onChange: (v) => setN('Align text', (x) => { x.align = v; }), options: [{ value: 'left', icon: 'align-left', title: 'Left' }, { value: 'center', icon: 'align-center', title: 'Center' }, { value: 'right', icon: 'align-right', title: 'Right' }] }),
        isContainer(n) || role === 'mind' ? null : segmented({ value: st.valign, onChange: (v) => setN('Align text', (x) => { x.valign = v; }), options: [{ value: 'top', icon: 'align-vertical-justify-start', title: 'Top' }, { value: 'middle', icon: 'align-vertical-justify-center', title: 'Middle' }, { value: 'bottom', icon: 'align-vertical-justify-end', title: 'Bottom' }] })),
      row('Color', colorInput({ value: isHex(n.color) ? n.color : (isHex(st.text) ? st.text : '#111111'), title: 'Text color', onChange: (v) => setN('Text color', (x) => { x.color = v; }) }), isHex(n.color) ? iconBtn('rotate-ccw', 'Back to the theme color', () => setN('Text color', (x) => { delete x.color; })) : null),
      role === 'table' ? h('div.dgf-note', 'First line: the name. Then one line per row. A line with --- starts a new section. Add PK, FK or UK at the end of a row to mark keys.') : null) : null;

    // Outline
    const roundable = ['rect', 'rounded', 'frame', 'person', 'groupbox', 'card', 'image', 'button', 'field', 'select'].includes(n.shape);
    const lineSec = role === 'sticky' || role === 'text' || role === 'image' ? (role === 'image' ? sec('Corners', row('Rounding', num({ value: n.r ?? 0, min: 0, max: 200, width: 58, onChange: (v) => setN('Corners', (x) => { x.r = v; }) }))) : null) : sec('Outline',
      row('Width', num({ value: +(st.sw).toFixed(1), min: 0, max: 20, step: 0.5, width: 58, onChange: (v) => setN('Outline width', (x) => { x.sw = v; }) }),
        selectBox({ value: st.dash, onChange: (v) => setN('Outline style', (x) => { x.dash = v; }), options: DASHES.map(([value, label]) => ({ value, label })) })),
      row('Color', colorInput({ value: isHex(n.stroke) ? n.stroke : (isHex(st.stroke) ? st.stroke : '#333333'), title: 'Outline color', onChange: (v) => setN('Outline color', (x) => { x.stroke = v; }) }),
        toggle({ value: n.stroke !== 'none', label: 'Show', onChange: (v) => setN('Outline', (x) => { if (v) delete x.stroke; else x.stroke = 'none'; }) })),
      roundable ? row('Corners', num({ value: n.r ?? (n.shape === 'rounded' ? 14 : n.shape === 'person' ? 10 : n.shape === 'frame' ? 10 : 0), min: 0, max: 200, width: 58, onChange: (v) => setN('Corners', (x) => { x.r = v; }) })) : null);

    // Effects
    const fxSec = sec('Effects',
      toggle({ value: st.shadow, label: 'Shadow', onChange: (v) => setN('Shadow', (x) => { x.shadow = v; }) }),
      row('Opacity', num({ value: Math.round((n.opacity ?? 1) * 100), min: 5, max: 100, step: 5, width: 58, suffix: '%', onChange: (v) => setN('Opacity', (x) => { x.opacity = v / 100; }) })));

    // Special things
    const special = [];
    if (role === 'icon' && one) special.push(sec('Icon', h('div.dgf-btns', button({ icon: 'shapes', label: 'Change icon', size: 'sm', onClick: (e) => E.iconPicker(e.currentTarget, (name) => E.edit('Change icon', () => { n.icon = name; })) }))));
    if (role === 'image' && one) special.push(sec('Picture', h('div.dgf-btns', button({ icon: 'image-up', label: n.img || n.src ? 'Replace picture' : 'Add picture', size: 'sm', onClick: () => E.pickImage(n) })), row('Fit', segmented({ value: n.fit === 'contain' ? 'contain' : 'cover', onChange: (v) => setN('Picture fit', (x) => { x.fit = v; }), options: [{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }] }))));
    if (role === 'person' && one) special.push(sec('Photo', h('div.dgf-btns', button({ icon: 'image-up', label: n.img ? 'Change photo' : 'Add photo', size: 'sm', onClick: () => E.pickImage(n) }), n.img ? button({ icon: 'x', label: 'Remove', size: 'sm', variant: 'ghost', onClick: () => E.edit('Remove photo', () => { delete n.img; }) }) : null), h('div.dgf-note', 'Without a photo the initials of the first line are shown.')));
    if (n.shape === 'pool' && one) special.push(lanesSec(n));
    if (M.isTree(n) && one) {
      const root = M.rootOf(P, n);
      special.push(sec(n.tree === 'mind' ? 'Mind map' : 'Org chart',
        h('div.dgf-btns', button({ icon: 'corner-down-right', label: n.tree === 'mind' ? 'Add topic' : 'Add report', size: 'sm', title: 'Tab', onClick: () => E.addChildAndEdit(n.id) }), n.parent ? button({ icon: 'plus', label: 'Add next to it', size: 'sm', title: 'Enter', onClick: () => E.addSiblingAndEdit(n.id) }) : null),
        n.tree === 'org' ? row('Direction', segmented({ value: root.dir || 'TB', onChange: (v) => E.edit('Chart direction', () => { root.dir = v; E.relayout(root); }), options: [{ value: 'TB', icon: 'arrow-down', title: 'Top to bottom' }, { value: 'LR', icon: 'arrow-right', title: 'Left to right' }] })) : null,
        n.tree === 'mind' ? h('div.dgf-btns', button({ icon: 'sparkles', label: 'Suggest topics', size: 'sm', title: 'Ideas for topics under this one', onClick: () => E.suggest(n.id) })) : null));
    } else if (one && !isContainer(n) && role === 'shape' && P.conns.length) {
      special.push(sec('Next step', h('div.dgf-btns', button({ icon: 'sparkles', label: 'Suggest what comes next', size: 'sm', onClick: () => E.suggest(n.id) }))));
    }

    // Size and position
    const lock = toggle({ value: !!n.locked, label: 'Lock (can’t be moved or changed)', onChange: (v) => E.edit(v ? 'Lock' : 'Unlock', () => { for (const x of ns) { if (v) x.locked = true; else delete x.locked; } }) });
    const geo = one ? sec('Size and position',
      h('div.dgf-geo', geoNum('X', n.x, (v) => E.edit('Move', () => { E.moveTo(n, v, n.y); }, { soft: true })), geoNum('Y', n.y, (v) => E.edit('Move', () => { E.moveTo(n, n.x, v); }, { soft: true })),
        geoNum('W', n.w, (v) => E.edit('Resize', () => { n.w = Math.max(4, v); if (role === 'text') n.fixed = true; E.afterResize(n); }, { soft: true }), role === 'mind'), geoNum('H', n.h, (v) => E.edit('Resize', () => { n.h = Math.max(4, v); E.afterResize(n); }, { soft: true }), role === 'mind')),
      lock, role !== 'mind' && role !== 'table' && role !== 'icon' && role !== 'image' && n.text ? h('div.dgf-btns', button({ icon: 'scaling', label: 'Fit to text', size: 'sm', onClick: () => E.edit('Fit to text', () => E.fitToText(n)) })) : null)
      : sec('Arrange', alignRow(ns), lock);
    return h('div.dgf-part', h('div.dgf-title', shapeBtn, h('b', title), h('span.spacer'), iconBtn('trash-2', 'Delete (Del)', () => E.removeSelection())), colorSec, textSec, lineSec, ...special, fxSec, geo);
  }
  const tbtn = (ic, title, on, fn) => button({ icon: ic, title, active: on, size: 'sm', variant: 'ghost', onClick: fn });
  const geoNum = (label, v, onChange, disabled = false) => { const w = h('label.dgf-gn', h('span', label), num({ value: Math.round(v), width: 62, onChange })); if (disabled) w.classList.add('off'); return w; };
  function alignRow(ns) {
    const A = (ic, title, how) => iconBtn(ic, title, () => E.align(how));
    return h('div.dgf-align',
      A('align-start-vertical', 'Align left edges', 'left'), A('align-center-vertical', 'Align centers (across)', 'center'), A('align-end-vertical', 'Align right edges', 'right'),
      A('align-start-horizontal', 'Align top edges', 'top'), A('align-center-horizontal', 'Align middles', 'middle'), A('align-end-horizontal', 'Align bottom edges', 'bottom'),
      ns.length > 2 ? A('align-horizontal-space-around', 'Space evenly across', 'hspace') : null, ns.length > 2 ? A('align-vertical-space-around', 'Space evenly down', 'vspace') : null,
      A('equal', 'Same size', 'size'));
  }
  function lanesSec(n) {
    const lanes = n.lanes || [];
    return sec(n.dir === 'v' ? 'Columns' : 'Lanes',
      ...lanes.map((l, i) => {
        const inp = h('input.dgf-in', { value: l.name || '', spellcheck: false });
        inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
        inp.addEventListener('change', () => E.edit('Rename lane', () => { n.lanes[i].name = inp.value.trim(); }));
        return h('div.dgf-lane', inp, iconBtn('arrow-up', 'Move up', () => E.edit('Move lane', () => { if (i > 0) [n.lanes[i - 1], n.lanes[i]] = [n.lanes[i], n.lanes[i - 1]]; }), { disabled: i === 0 }), iconBtn('x', 'Remove', () => E.removeLane(n, i), { disabled: lanes.length <= 1 }));
      }),
      h('div.dgf-btns', button({ icon: 'plus', label: n.dir === 'v' ? 'Add column' : 'Add lane', size: 'sm', onClick: () => E.addLane(n) })),
      row('Direction', segmented({ value: n.dir === 'v' ? 'v' : 'h', onChange: (v) => E.edit('Lane direction', () => { const was = n.dir === 'v' ? 'v' : 'h'; if (was !== v) { if (v === 'v') n.dir = 'v'; else delete n.dir; const w = n.w; n.w = n.h; n.h = w; } }), options: [{ value: 'h', icon: 'rows-3', title: 'Rows' }, { value: 'v', icon: 'columns-3', title: 'Columns' }] })));
  }
  function swapShape(anchor) {
    const T = E.theme();
    const grid = h('div.dgf-swapgrid', ...SWAP_SHAPES.filter((s) => SHAPES[s]).map((s) => h('button.dgl-item', { type: 'button', title: SHAPES[s].name, dataset: { tip: SHAPES[s].name }, onclick: () => { pop.close(); E.changeShape(s); } }, svgEl(swatchSVG(s, T, {}, 34)))));
    const pop = popover(anchor, grid, { width: 300 });
  }

  /* ---------- Lines ---------- */
  function connPanel(cs, alsoNodes) {
    const T = E.theme(), c = cs[0], st = connStyleOf(c, T);
    const label = h('input.dgf-in', { value: c.text || '', placeholder: 'Label (or double-click the line)', spellcheck: true });
    label.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') label.blur(); });
    label.addEventListener('change', () => setC('Line label', (x) => { x.text = label.value.trim(); }));
    const headBtn = (which) => {
      const cur = c[which] || 'none';
      const b = h('button.dgf-head', { type: 'button', title: which === 'start' ? 'Start' : 'End', onclick: () => dropdown(b, HEADS.map(([k, name]) => ({ label: name, checked: cur === k, onClick: () => setC('Arrowhead', (x) => { x[which] = k; }) })), { minWidth: 190 }) }, svgEl(headPreview(cur, which, T)), icon('chevron-down', 12));
      return b;
    };
    return h('div.dgf-part', h('div.dgf-title', h('b', cs.length === 1 ? 'Line' : `${cs.length} lines`), h('span.spacer'), alsoNodes ? null : iconBtn('trash-2', 'Delete (Del)', () => E.removeSelection())),
      sec('Style',
        row('Route', segmented({ value: c.route || 'ortho', onChange: (v) => setC('Line route', (x) => { x.route = v; delete x.pts; }), options: [{ value: 'ortho', icon: 'corner-down-right', title: 'Elbow' }, { value: 'straight', icon: 'move-up-right', title: 'Straight' }, { value: 'curve', icon: 'spline', title: 'Curved' }] })),
        row('Ends', headBtn('start'), h('span.dgf-dash', '—'), headBtn('end'), iconBtn('arrow-left-right', 'Swap the ends', () => setC('Swap ends', (x) => { const a = x.from; x.from = x.to; x.to = a; const s = x.start; x.start = x.end; x.end = s; if (x.pts) x.pts.reverse(); if (x.textAt != null) x.textAt = 1 - x.textAt; }))),
        row('Width', num({ value: +(st.sw).toFixed(1), min: 0.5, max: 16, step: 0.5, width: 58, onChange: (v) => setC('Line width', (x) => { x.sw = v; }) }), selectBox({ value: st.dash, onChange: (v) => setC('Line style', (x) => { x.dash = v; }), options: DASHES.map(([value, label2]) => ({ value, label: label2 })) })),
        h('div.dgf-tones',
          h('button.dgf-tone.none' + (!c.tone && !isHex(c.stroke) ? '.on' : ''), { type: 'button', title: 'Theme color', onclick: () => setC('Line color', (x) => { delete x.tone; delete x.stroke; }) }),
          ...TONES.map(([k, name, col]) => h('button.dgf-tone' + (c.tone === k && !isHex(c.stroke) ? '.on' : ''), { type: 'button', title: name, style: { background: col }, onclick: () => setC('Line color', (x) => { x.tone = k; delete x.stroke; }) })),
          colorInput({ value: isHex(c.stroke) ? c.stroke : (isHex(st.stroke) ? st.stroke : '#444444'), title: 'Any color', onChange: (v) => setC('Line color', (x) => { x.stroke = v; }) }))),
      sec('Label', label, c.text ? row('Size', num({ value: Math.round(st.size), min: 6, max: 72, width: 58, onChange: (v) => setC('Label size', (x) => { x.size = v; }) })) : null),
      cs.some((x) => x.pts) ? h('div.dgf-btns', button({ icon: 'rotate-ccw', label: 'Reset the route', size: 'sm', title: 'Forget the bends you made and route it automatically', onClick: () => setC('Reset route', (x) => { delete x.pts; }) })) : null,
      h('div.dgf-note', 'Drag the round ends to attach the line to another shape. Drag the small handles in the middle to move a bend.'));
  }
  function headPreview(kind, which, T) {
    const color = T.dark ? '#e5e7eb' : '#374151';
    const left = which === 'start';
    const p = left ? [8, 10] : [48, 10], d = left ? [-1, 0] : [1, 0];
    return `<svg viewBox="0 0 56 20" width="56" height="20"><path d="M${left ? 10 : 6} 10H${left ? 50 : 46}" stroke="${color}" stroke-width="1.6"/>${kind === 'none' ? '' : headSVG(kind, p, d, 1.6, color, T.dark ? '#2a2d34' : '#ffffff')}</svg>`;
  }
  return { el, render };
}
export { themeById, toneColor };
