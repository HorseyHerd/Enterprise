// Enterprise Design: the panel on the right. It shows what you can change about whatever is selected
// (or the page, when nothing is), in plain words, with the most used things first.
import { h, clear, injectCSS } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, section, slider, num, select, toggle, colorInput, segmented, popover, textInput } from '../../core/ui.js';
import { fontPicker, fontInfo, nearestWeight } from '../../core/fonts.js';
import * as M from './model.js';
import * as R from './render.js';

const CSS = `
.dz-props { display: flex; flex-direction: column; min-height: 0; }
.dz-props .panel-body { padding-bottom: 24px; }
.dz-props-head { display: flex; align-items: center; gap: 8px; padding: 10px 10px 10px 12px; border-bottom: 1px solid var(--line); }
.dz-props-head .t { flex: 1; min-width: 0; font-weight: 600; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dz-props-head .k { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: .06em; }
.dz-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dz-row > .grow { flex: 1; min-width: 0; }
.dz-lbl { font-size: 12px; color: var(--text-2); min-width: 64px; }
.dz-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 8px; }
.dz-grid2 label { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--text-3); }
.dz-grid2 .num { width: 100% !important; }
.dz-paint { width: 34px; height: 28px; border-radius: 7px; border: 1px solid var(--line-2); padding: 3px; background: var(--bg-3); flex: none; cursor: pointer; }
.dz-paint:hover { border-color: var(--accent); }
.dz-sw { display: block; width: 100%; height: 100%; border-radius: 4px; box-shadow: inset 0 0 0 1px rgba(0,0,0,.15); }
.dz-sw.none { background: linear-gradient(135deg, transparent 45%, #ef4444 45% 55%, transparent 55%), #fff !important; }
.dz-pp { display: flex; flex-direction: column; gap: 10px; }
.dz-pp .sw-title { font-size: 11px; color: var(--text-3); text-transform: uppercase; letter-spacing: .05em; margin-bottom: -4px; }
.dz-pp .swatch-row { gap: 5px; }
.dz-pp .swatch-btn { width: 20px; height: 20px; }
.dz-grads { display: grid; grid-template-columns: repeat(8, 1fr); gap: 5px; }
.dz-grads button { aspect-ratio: 1; border-radius: 6px; border: 1px solid rgba(255,255,255,.12); padding: 0; }
.dz-grads button:hover { outline: 2px solid var(--accent); outline-offset: 1px; }
.dz-stops { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.dz-tbtn { height: 28px; min-width: 30px; padding: 0 7px; border-radius: 7px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text-2); display: inline-flex; align-items: center; justify-content: center; gap: 5px; font-size: 12px; }
.dz-tbtn:hover { color: var(--text); border-color: var(--line-3, var(--line-2)); background: var(--bg-4); }
.dz-tbtn.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.dz-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.dz-chip { height: 30px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text-2); font-size: 12px; }
.dz-chip:hover { color: var(--text); border-color: var(--accent); }
.dz-chip.on { border-color: var(--accent); color: var(--text); box-shadow: inset 0 0 0 1px var(--accent); }
.dz-filters { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.dz-filter { display: flex; flex-direction: column; align-items: center; gap: 3px; font-size: 10px; color: var(--text-3); background: none; border: 0; padding: 0; }
.dz-filter span.p { width: 100%; aspect-ratio: 1; border-radius: 7px; background-size: cover; background-position: center; border: 2px solid transparent; }
.dz-filter.on span.p { border-color: var(--accent); }
.dz-filter:hover span.p { border-color: var(--line-2); }
.dz-hint { font-size: 12px; color: var(--text-3); line-height: 1.45; }
.dz-doc-colors { display: flex; flex-wrap: wrap; gap: 6px; }
.dz-doc-colors button { width: 26px; height: 26px; border-radius: 7px; border: 1px solid rgba(255,255,255,.15); padding: 0; position: relative; }
.dz-doc-colors button:hover { outline: 2px solid var(--accent); outline-offset: 1px; }
.dz-props .select { min-width: 0; }
.dz-props .slider { flex: 1; min-width: 0; }
.dz-props .field.inline .field-label { min-width: 64px; }
`;

const BASICS = ['#ffffff', '#f1f3f6', '#9aa3b2', '#4b5563', '#16181d', '#000000', '#ef4444', '#f97316', '#f59e0b', '#facc15', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899', '#f43f5e'];
const GRADIENTS = [['#ff7a45', '#e8467c'], ['#00c6ff', '#0072ff'], ['#a18cd1', '#fbc2eb'], ['#f7971e', '#ffd200'], ['#11998e', '#38ef7d'], ['#7c3aed', '#ec4899'], ['#0f172a', '#334155'], ['#fdfbfb', '#e2e8f0'], ['#ff5f6d', '#ffc371'], ['#43cea2', '#185a9d'], ['#f953c6', '#b91d73'], ['#000000', '#434343'], ['#fceabb', '#f8b500'], ['#5ee7df', '#b490ca'], ['#c471f5', '#fa71cd'], ['#16a085', '#f4d03f']];
const WEIGHTS = [[100, 'Thin'], [200, 'Extra light'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']];
const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity'];
const CAPS = [['none', 'None'], ['arrow', 'Arrow'], ['open', 'Open arrow'], ['circle', 'Dot'], ['bar', 'Bar']];
const MASKS = [['', 'None (rectangle)'], ['ellipse', 'Circle'], ['rect', 'Rounded rectangle'], ['triangle', 'Triangle'], ['diamond', 'Diamond'], ['polygon', 'Hexagon'], ['star', 'Star'], ['heart', 'Heart'], ['blob', 'Blob'], ['badge', 'Badge'], ['burst', 'Burst'], ['cloud', 'Cloud'], ['speech', 'Speech bubble'], ['semicircle', 'Arch']];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');
const r1 = (v) => Math.round(v * 10) / 10;

/* ---------------- Color and gradient picker ---------------- */
export function paintButton(D, get, set, { allowNone = false, gradients = true, title = 'Color' } = {}) {
  const sw = h('span.dz-sw'); const btn = h('button.dz-paint', { type: 'button', dataset: { tip: title } }, sw);
  const show = () => { const p = get(); sw.classList.toggle('none', !p || p.type === 'none'); sw.style.background = p && p.type !== 'none' ? R.paintCSS(p) : ''; };
  btn.onclick = () => openPaint(D, btn, get, (p) => { set(p); show(); }, { allowNone, gradients });
  show(); return btn;
}
export function openPaint(D, anchor, get, set, { allowNone = false, gradients = true } = {}) {
  let p = JSON.parse(JSON.stringify(get() || { type: 'none' }));
  const body = h('div.dz-pp'); const commit = () => set(JSON.parse(JSON.stringify(p)));
  const firstColor = () => (p.type === 'solid' ? p.color : p.stops?.[0]?.color || '#4f86ff').slice(0, 7);
  const draw = () => {
    clear(body);
    const modes = [{ value: 'solid', label: 'Color' }]; if (gradients) modes.push({ value: 'gradient', label: 'Gradient' }); if (allowNone) modes.push({ value: 'none', label: 'None' });
    const mode = p.type === 'linear' || p.type === 'radial' ? 'gradient' : p.type;
    body.append(segmented({ options: modes, value: mode, onChange: (v) => {
      if (v === 'solid') p = { type: 'solid', color: firstColor() };
      else if (v === 'gradient') { const c = firstColor(); p = M.linear(90, c, M.hslToHex(M.rgbToHsl(...Object.values(M.hexToRgb(c)).slice(0, 3)).h + 40, 0.75, 0.55)); }
      else p = { type: 'none' };
      commit(); draw();
    } }));
    if (p.type === 'solid') {
      const hex = textInput({ value: p.color, onChange: (v) => { if (/^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v.trim())) { p.color = '#' + v.trim().replace('#', '').toLowerCase(); ci.set(p.color.slice(0, 7)); commit(); } } });
      const ci = colorInput({ value: p.color.slice(0, 7), onInput: (v) => { p.color = v + p.color.slice(7); hex.value = p.color; commit(); } });
      body.append(h('div.dz-row', ci, hex));
      const pick = (c) => { p.color = c; commit(); draw(); };
      const doc = D.docColors().slice(0, 18); if (doc.length) body.append(h('div.sw-title', 'In this design'), swatches(doc, pick, p.color));
      const brand = D.brand().colors; if (brand.length) body.append(h('div.sw-title', 'Brand colors'), swatches(brand, pick, p.color));
      body.append(h('div.sw-title', 'Basic'), swatches(BASICS, pick, p.color));
      const op = Math.round(M.hexToRgb(p.color).a * 100);
      body.append(slider({ label: 'Opacity', min: 0, max: 100, value: op, unit: '%', onInput: (v) => { p.color = p.color.slice(0, 7) + (v >= 100 ? '' : Math.round(v * 2.55).toString(16).padStart(2, '0')); hex.value = p.color; commit(); } }).el);
    } else if (p.type === 'linear' || p.type === 'radial') {
      body.append(h('div.dz-grads', GRADIENTS.map((g) => h('button', { type: 'button', style: { background: `linear-gradient(135deg, ${g[0]}, ${g[1]})` }, onclick: () => { p = { ...M.linear(p.angle ?? 90, ...g), type: p.type }; commit(); draw(); } }))));
      const stops = h('div.dz-stops');
      p.stops.forEach((s, i) => {
        stops.append(colorInput({ value: s.color.slice(0, 7), title: `Color ${i + 1}`, onInput: (v) => { s.color = v; commit(); } }));
      });
      if (p.stops.length < 4) stops.append(iconBtn('plus', 'Add a color', () => { const last = p.stops[p.stops.length - 1]; p.stops.push({ at: 1, color: last.color }); p.stops.forEach((s, i) => { s.at = i / (p.stops.length - 1); }); commit(); draw(); }, { size: 'sm' }));
      if (p.stops.length > 2) stops.append(iconBtn('minus', 'Remove the last color', () => { p.stops.pop(); p.stops.forEach((s, i) => { s.at = i / (p.stops.length - 1); }); commit(); draw(); }, { size: 'sm' }));
      stops.append(iconBtn('arrow-left-right', 'Reverse', () => { p.stops.reverse(); p.stops.forEach((s, i) => { s.at = i / (p.stops.length - 1); }); commit(); draw(); }, { size: 'sm' }));
      body.append(stops, segmented({ options: [{ value: 'linear', label: 'Straight' }, { value: 'radial', label: 'Round' }], value: p.type, onChange: (v) => { p.type = v; commit(); draw(); } }));
      if (p.type === 'linear') body.append(slider({ label: 'Direction', min: 0, max: 360, value: p.angle ?? 90, unit: '°', onInput: (v) => { p.angle = v; commit(); } }).el);
    } else body.append(h('div.dz-hint', 'No fill: only the outline shows (if it has one).'));
  };
  draw();
  return popover(anchor, body, { width: 268, placement: 'left' });
}
function swatches(colors, onPick, selected) {
  return h('div.swatch-row', colors.map((c) => h('button', { type: 'button', class: 'swatch-btn' + (c === selected ? ' on' : ''), style: { background: c }, dataset: { tip: c }, onclick: () => onPick(c) })));
}

/* ---------------- The panel ---------------- */
export function createProps(D) {
  injectCSS('design-props', CSS);
  const body = h('div.panel-body');
  const head = h('div.dz-props-head');
  const el = h('aside.app-side.right.dz-props', head, body);
  const each = (fn) => () => { for (const it of D.sel()) fn(it); };
  const tb = (ic, title, on, onClick, label) => h('button', { type: 'button', class: 'dz-tbtn' + (on ? ' on' : ''), dataset: { tip: title }, onclick: onClick }, ic ? icon(ic, 15) : null, label || null);

  function render() {
    const items = D.sel(); clear(head); clear(body);
    if (!D.doc()) return;
    if (!items.length) return pageProps();
    const it = items[0]; const multi = items.length > 1;
    head.append(h('div', { style: { flex: '1', minWidth: '0' } }, h('div.k', multi ? `${items.length} selected` : M.TYPE_NAMES[it.type]), h('div.t', multi ? 'Several items' : M.itemName(it))),
      iconBtn(items.every((x) => x.locked) ? 'lock' : 'lock-open', items.every((x) => x.locked) ? 'Unlock' : 'Lock (so it cannot be moved by accident)', () => D.lock(), { size: 'sm' }),
      iconBtn('copy', 'Duplicate (Ctrl+D)', () => D.duplicate(), { size: 'sm' }),
      iconBtn('trash', 'Delete', () => D.remove(), { size: 'sm' }));
    if (items.every((x) => x.locked)) { body.append(h('div.pad', h('div.dz-hint', 'This is locked, so it can’t be moved or changed by accident. Click the lock above to unlock it.'))); return; }
    if (multi) multiProps(items);
    else if (it.type === 'text') textProps(it);
    else if (it.type === 'shape') shapeProps(it);
    else if (it.type === 'image') imageProps(it);
    else if (it.type === 'icon') iconProps(it);
    else if (it.type === 'line') lineProps(it);
    else if (it.type === 'path') pathProps(it);
    else if (it.type === 'group') body.append(section('Group', [h('div.dz-hint', 'Double-click a group to pick one thing inside it.'), h('div.dz-row', button({ icon: 'ungroup', label: 'Ungroup', size: 'sm', onClick: () => D.ungroup() }))]));
    effectsSection(items);
    arrangeSection(items);
  }

  /* ---------- Page ---------- */
  function pageProps() {
    const pg = D.page(); const fmt = M.formatFor(pg.w, pg.h);
    head.append(h('div', { style: { flex: '1' } }, h('div.k', 'Page ' + (D.pageIndex() + 1)), h('div.t', fmt ? fmt.name : `${pg.w} × ${pg.h} px`)));
    const groups = [...new Set(M.FORMATS.map((f) => f.group))];
    const sizeSel = select({ value: fmt?.id || 'custom', options: [...groups.map((g) => ({ group: g, options: M.FORMATS.filter((f) => f.group === g).map((f) => ({ value: f.id, label: `${f.name} (${f.print || f.w + ' × ' + f.h})` })) })), { value: 'custom', label: 'Custom size' }], onChange: (v) => { const f = M.formatById(v); if (f) D.setPageSize(f.w, f.h); } });
    const w = num({ value: pg.w, min: 16, max: 8000, onChange: (v) => D.setPageSize(v, pg.h), width: 70 }), hh = num({ value: pg.h, min: 16, max: 8000, onChange: (v) => D.setPageSize(pg.w, v), width: 70 });
    body.append(section('Size', [sizeSel, h('div.dz-row', w, h('span.muted', '×'), hh, h('span.muted', 'px'), iconBtn('rotate-cw', 'Swap width and height', () => D.setPageSize(pg.h, pg.w), { size: 'sm' })),
      h('div.dz-row', button({ icon: 'scaling', label: 'Resize to another size…', size: 'sm', onClick: (e) => D.openResize(e.currentTarget) })),
      fmt?.print ? h('div.dz-hint', `Prints at ${fmt.print}. PDF and print downloads come out at that size, sharp at 300 DPI.`) : null]));
    const bg = pg.bg || { type: 'none' };
    const bgRow = h('div.dz-row', paintButton(D, () => (bg.type === 'image' ? { type: 'none' } : bg), (p) => D.edit('Background', () => { pg.bg = p; }, { soft: true }), { allowNone: true, title: 'Background color' }),
      h('span.grow.dz-hint', bg.type === 'image' ? 'Photo background' : bg.type === 'none' ? 'Transparent' : 'Background color'),
      button({ icon: 'image', label: 'Photo', size: 'sm', title: 'Use a photo as the background', onClick: () => D.pickBgPhoto() }));
    body.append(section('Background', [bgRow, bg.type === 'image' ? button({ icon: 'x', label: 'Remove the photo', size: 'sm', variant: 'ghost', onClick: () => D.edit('Background', () => { pg.bg = M.solid('#ffffff'); }) }) : null]));
    const used = D.docColors();
    if (used.length) body.append(section('Colors in this design', [h('div.dz-hint', 'Click a color to change it everywhere at once.'), h('div.dz-doc-colors', used.slice(0, 24).map((c) => { const b = h('button', { type: 'button', style: { background: c }, dataset: { tip: c } }); b.onclick = () => { let cur = c; openPaint(D, b, () => M.solid(cur), (p) => { if (p.type !== 'solid') return; const next = p.color.slice(0, 7); D.edit('Change color', () => D.recolor(cur, next), { soft: true }); cur = next; b.style.background = next; }, { gradients: false }); }; return b; }))]));
    body.append(section('Tips', [h('div.dz-hint', h('div', '• Double-click text to type. Double-click a photo to crop it.'), h('div', '• Drag photos from your computer onto a frame to fill it.'), h('div', '• Hold Shift to keep things straight, Alt to copy while dragging.'), h('div', '• Space + drag moves around; Ctrl + wheel zooms.'))], { open: false }));
  }

  /* ---------- Text ---------- */
  function textProps(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const weights = () => { const fi = fontInfo(it.font); const [a, b] = fi?.w || [400, 700]; return WEIGHTS.filter(([w]) => w >= a && w <= b && (fi?.w?.[0] !== fi?.w?.[1] || w === a)); };
    const fp = fontPicker({ value: it.font, width: 124, onChange: (f) => ed('Font', (t) => { t.font = f; t.weight = nearestWeight(f, t.weight); }), ui: { h, popover, icon } });
    const ws = weights(); const wsel = select({ value: String(nearestWeight(it.font, it.weight)), options: ws.map(([w, n]) => ({ value: String(w), label: n })), onChange: (v) => ed('Weight', (t) => { t.weight = +v; }) }); wsel.style.width = '104px'; wsel.style.flex = 'none';
    const size = num({ value: r1(it.size), min: 2, max: 2000, width: 62, onChange: (v) => ed('Text size', (t) => { t.size = v; }) });
    const step = (k) => ed('Text size', (t) => { t.size = Math.max(2, Math.round(t.size * k)); });
    const styleRow = h('div.dz-row',
      tb('bold', 'Bold (Ctrl+B)', it.weight >= 700, () => ed('Bold', (t) => { t.weight = t.weight >= 700 ? 400 : nearestWeight(t.font, 700); })),
      tb('italic', 'Italic (Ctrl+I)', it.italic, () => ed('Italic', (t) => { t.italic = !t.italic; })),
      tb('underline', 'Underline (Ctrl+U)', it.underline, () => ed('Underline', (t) => { t.underline = !t.underline; })),
      h('span', { style: { width: '6px' } }),
      ...[['left', 'align-left'], ['center', 'align-center'], ['right', 'align-right']].map(([a, ic]) => tb(ic, 'Align ' + a, it.align === a, () => ed('Align', (t) => { t.align = a; }))));
    const caseRow = segmented({ options: [{ value: 'none', label: 'Aa', title: 'As typed' }, { value: 'upper', label: 'AA', title: 'ALL CAPS' }, { value: 'title', label: 'Ab', title: 'Title Case' }, { value: 'lower', label: 'aa', title: 'lower case' }], value: it.case || 'none', onChange: (v) => ed('Letter case', (t) => { t.case = v; }) });
    body.append(section('Text', [
      h('div.dz-row', fp, h('div.grow', wsel)),
      h('div.dz-row', h('span.dz-lbl', 'Size'), iconBtn('minus', 'Smaller', () => step(1 / 1.12), { size: 'sm' }), size, iconBtn('plus', 'Bigger', () => step(1.12), { size: 'sm' }),
        paintButton(D, () => it.fill, (p) => D.edit('Text color', each((t) => { t.fill = p; }), { soft: true }), { title: 'Text color' })),
      styleRow, caseRow,
      slider({ label: 'Letter spacing', min: -10, max: 60, value: Math.round((it.spacing || 0) * 100), onInput: (v) => ed('Letter spacing', (t) => { t.spacing = v / 100; }, true) }).el,
      slider({ label: 'Line spacing', min: 70, max: 250, value: Math.round((it.lineHeight || 1.2) * 100), format: (v) => (v / 100).toFixed(2), onInput: (v) => ed('Line spacing', (t) => { t.lineHeight = v / 100; }, true) }).el,
      toggle({ label: 'Box grows with the text', value: !!it.autoW, title: 'On: one line that gets wider as you type. Off: the text wraps inside the box.', onChange: (v) => ed('Text box', (t) => { t.autoW = v; }) }),
    ]));
    const st = it.stroke;
    body.append(section('Outline and highlight', [
      h('div.dz-row', toggle({ label: 'Outline', value: !!st?.width, onChange: (v) => ed('Text outline', (t) => { t.stroke = v ? { color: M.luminance(R.paintCSS(t.fill).slice(0, 7) || '#000') > 0.5 ? '#16181d' : '#ffffff', width: Math.max(1, Math.round(t.size * 0.06)), dash: 'solid' } : null; }) }),
        st?.width ? colorInput({ value: st.color, onInput: (v) => ed('Outline color', (t) => { if (t.stroke) t.stroke.color = v; }, true) }) : null),
      st?.width ? slider({ label: 'Outline width', min: 1, max: Math.max(20, Math.round(it.size * 0.25)), value: r1(st.width), onInput: (v) => ed('Outline width', (t) => { if (t.stroke) t.stroke.width = v; }, true) }).el : null,
      h('div.dz-row', toggle({ label: 'Highlight behind the text', value: !!it.bg, onChange: (v) => ed('Highlight', (t) => { t.bg = v ? '#ffe066' : null; }) }), it.bg ? colorInput({ value: it.bg.slice(0, 7), onInput: (v) => ed('Highlight color', (t) => { t.bg = v; }, true) }) : null),
    ], { open: !!(st?.width || it.bg) }));
    body.append(section('Text styles', [h('div.dz-chips', D.TEXT_STYLES.map((s) => h('button', { type: 'button', class: 'dz-chip', style: s.preview || {}, onclick: () => D.applyTextStyle(s.id) }, s.name)))], { open: false }));
  }

  /* ---------- Shapes ---------- */
  function shapeProps(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const kinds = R.SHAPE_LIST.map((k) => ({ value: k, label: M.SHAPE_NAMES[k] || cap(k) }));
    const rows = [
      h('div.dz-row', h('div.grow', select({ value: it.shape, options: kinds, onChange: (v) => ed('Shape', (s) => { s.shape = v; if (v === 'burst' && s.points < 10) { s.points = 16; s.inner = 0.78; } if (v === 'badge' && s.points < 10) s.points = 18; }) })),
        paintButton(D, () => it.fill, (p) => D.edit('Fill', each((s) => { s.fill = p; }), { soft: true }), { allowNone: true, title: 'Fill' })),
    ];
    if (R.ROUNDABLE.has(it.shape)) rows.push(slider({ label: 'Rounded corners', min: 0, max: Math.round(Math.min(it.w, it.h) / 2), value: Math.round(it.radius || 0), onInput: (v) => ed('Corners', (s) => { s.radius = v; }, true) }).el);
    if (['star', 'burst', 'badge'].includes(it.shape)) rows.push(slider({ label: 'Points', min: 3, max: 40, value: it.points || 5, onInput: (v) => ed('Points', (s) => { s.points = v; }, true) }).el);
    if (['star', 'burst'].includes(it.shape)) rows.push(slider({ label: 'Point depth', min: 5, max: 95, value: Math.round((1 - (it.inner ?? 0.5)) * 100), unit: '%', onInput: (v) => ed('Point depth', (s) => { s.inner = 1 - v / 100; }, true) }).el);
    if (it.shape === 'ring') rows.push(slider({ label: 'Thickness', min: 5, max: 95, value: Math.round((1 - (it.inner ?? 0.6)) * 100), unit: '%', onInput: (v) => ed('Ring thickness', (s) => { s.inner = 1 - v / 100; }, true) }).el);
    if (it.shape === 'polygon') rows.push(slider({ label: 'Sides', min: 3, max: 12, value: it.sides || 6, onInput: (v) => ed('Sides', (s) => { s.sides = v; }, true) }).el);
    if (it.shape === 'blob') rows.push(button({ icon: 'shuffle', label: 'Another blob shape', size: 'sm', onClick: () => ed('Blob shape', (s) => { s.seed = M.uid(); }) }));
    rows.push(button({ icon: 'image', label: 'Turn into a photo frame', size: 'sm', variant: 'ghost', title: 'Keeps the shape; a photo dropped on it fills the shape', onClick: () => D.shapeToFrame(it) }));
    body.append(section('Shape', rows));
    body.append(strokeSection(it, true));
  }
  function strokeSection(it, allowNone) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const st = it.stroke; const kind = !st || !(st.width > 0) ? 'none' : st.dash || 'solid';
    const rows = [segmented({ options: [...(allowNone ? [{ value: 'none', label: 'None' }] : []), { value: 'solid', label: 'Line' }, { value: 'dash', label: 'Dashes' }, { value: 'dot', label: 'Dots' }], value: kind, onChange: (v) => ed('Outline', (s) => { if (v === 'none') s.stroke = null; else s.stroke = { color: s.stroke?.color || '#16181d', width: s.stroke?.width || Math.max(2, Math.round(Math.min(s.w || 100, s.h || 100) * 0.02)), dash: v }; }) })];
    if (kind !== 'none') rows.push(h('div.dz-row', colorInput({ value: st.color.slice(0, 7), onInput: (v) => ed('Outline color', (s) => { if (s.stroke) s.stroke.color = v; }, true) }), h('div.grow', slider({ min: 0.5, max: Math.max(40, Math.round(Math.min(it.w || 100, it.h || 100) / 4)), step: 0.5, value: st.width, unit: ' px', onInput: (v) => ed('Outline width', (s) => { if (s.stroke) s.stroke.width = v; }, true) }).el)));
    return section(it.type === 'line' || it.type === 'path' ? 'Line' : 'Outline', rows, { open: kind !== 'none' || it.type === 'line' || it.type === 'path' });
  }

  /* ---------- Photos ---------- */
  function imageProps(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    if (!it.asset) {
      body.append(section('Photo frame', [h('div.dz-hint', 'Drop a photo here from your computer or the Photos tab, or choose one.'), h('div.dz-row', button({ icon: 'image-plus', label: 'Choose a photo…', size: 'sm', variant: 'primary', onClick: () => D.replacePhoto(it) })), frameRows(it)]));
      body.append(strokeSection(it, true)); return;
    }
    const url = D.assetURL(it.asset);
    const flt = it.filters || {};
    const same = (a, b) => ['bright', 'contrast', 'sat', 'warm'].every((k) => (a[k] || 0) === (b[k] || 0));
    body.append(section('Photo', [
      h('div.dz-row', button({ icon: 'crop', label: 'Crop', size: 'sm', title: 'Or double-click the photo', onClick: () => D.cv.enterCrop(it.id) }), button({ icon: 'replace', label: 'Replace', size: 'sm', onClick: () => D.replacePhoto(it) }), button({ icon: 'eraser', label: 'Remove background', size: 'sm', title: 'Cuts out the main subject, on this computer', onClick: () => D.removeBg(it) })),
      h('div.dz-filters', R.PHOTO_FILTERS.map(([id, name, f]) => h('button', { type: 'button', class: 'dz-filter' + (same(flt, f) ? ' on' : ''), onclick: () => ed('Photo filter', (x) => { x.filters = { bright: 0, contrast: 0, sat: 0, warm: 0, blur: x.filters?.blur || 0, ...f }; }) }, h('span.p', { style: { backgroundImage: url ? `url("${url}")` : '', filter: cssFilter(f) } }), name))),
    ]));
    const adj = (k, label, min = -100, max = 100) => slider({ label, min, max, value: flt[k] || 0, onInput: (v) => ed('Adjust photo', (x) => { x.filters = { ...(x.filters || {}), [k]: v }; }, true) }).el;
    body.append(section('Adjust', [adj('bright', 'Brightness'), adj('contrast', 'Contrast'), adj('sat', 'Saturation'), adj('warm', 'Warmth'), adj('blur', 'Blur', 0, 30),
      button({ icon: 'rotate-ccw', label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => ed('Reset photo', (x) => { x.filters = { bright: 0, contrast: 0, sat: 0, warm: 0, blur: 0 }; }) })], { open: false }));
    body.append(section('Frame', [frameRows(it), h('div.dz-row', button({ icon: 'layout-template', label: 'Use as page background', size: 'sm', variant: 'ghost', onClick: () => D.photoAsBackground(it) }), button({ icon: 'palette', label: 'Colors from this photo', size: 'sm', variant: 'ghost', onClick: () => D.paletteFromPhoto(it) }))], { open: false }));
    body.append(strokeSection(it, true));
  }
  function frameRows(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
      h('div.dz-row', h('span.dz-lbl', 'Shape'), h('div.grow', select({ value: it.mask || '', options: MASKS.map(([v, l]) => ({ value: v, label: l })), onChange: (v) => ed('Frame shape', (x) => { x.mask = v || null; if (v === 'rect' && !x.radius) x.radius = Math.round(Math.min(x.w, x.h) * 0.12); if (v === 'burst') { x.points = 16; x.inner = 0.8; } if (v === 'star') { x.points = 5; x.inner = 0.5; } if (v === 'badge') x.points = 18; if (v === 'polygon') x.sides = 6; }) }))),
      (!it.mask || it.mask === 'rect' || R.ROUNDABLE.has(it.mask)) ? slider({ label: 'Rounded corners', min: 0, max: Math.round(Math.min(it.w, it.h) / 2), value: Math.round(it.radius || 0), onInput: (v) => ed('Corners', (x) => { x.radius = v; }, true) }).el : null);
  }

  /* ---------- Icons, lines, drawings ---------- */
  function iconProps(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const prev = h('span', { style: { width: '28px', height: '28px', display: 'inline-block' }, innerHTML: `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${D.icons[it.icon] || ''}</svg>` });
    body.append(section('Icon', [
      h('div.dz-row', prev, h('span.grow', it.icon.replace(/-/g, ' ')), button({ icon: 'replace', label: 'Change', size: 'sm', onClick: (e) => D.iconPicker(e.currentTarget, (name) => ed('Change icon', (x) => { x.icon = name; })) })),
      h('div.dz-row', h('span.dz-lbl', 'Color'), colorInput({ value: (it.color || '#000').slice(0, 7), onInput: (v) => ed('Icon color', (x) => { x.color = v; }, true) })),
      slider({ label: 'Line thickness', min: 0.5, max: 4, step: 0.25, value: it.sw || 2, onInput: (v) => ed('Icon line', (x) => { x.sw = v; }, true) }).el,
    ]));
  }
  function lineProps(it) {
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const st = it.stroke || { color: '#16181d', width: 4, dash: 'solid' };
    body.append(section('Line', [
      h('div.dz-row', colorInput({ value: st.color.slice(0, 7), onInput: (v) => ed('Line color', (l) => { l.stroke = { ...(l.stroke || st), color: v }; }, true) }), h('div.grow', slider({ min: 0.5, max: 60, step: 0.5, value: st.width, unit: ' px', onInput: (v) => ed('Line width', (l) => { l.stroke = { ...(l.stroke || st), width: v }; }, true) }).el)),
      segmented({ options: [{ value: 'solid', label: 'Line' }, { value: 'dash', label: 'Dashes' }, { value: 'dot', label: 'Dots' }], value: st.dash || 'solid', onChange: (v) => ed('Line style', (l) => { l.stroke = { ...(l.stroke || st), dash: v }; }) }),
      h('div.dz-grid2', h('label', 'Start', select({ value: it.start || 'none', options: CAPS.map(([v, l]) => ({ value: v, label: l })), onChange: (v) => ed('Line start', (l) => { l.start = v; }) })), h('label', 'End', select({ value: it.end || 'none', options: CAPS.map(([v, l]) => ({ value: v, label: l })), onChange: (v) => ed('Line end', (l) => { l.end = v; }) }))),
      h('div.dz-hint', 'Drag either end to move it. Hold Shift for straight angles.'),
    ]));
  }
  function pathProps(it) {
    const ed = (label, fn) => D.edit(label, each(fn));
    const rows = [h('div.dz-row', button({ icon: 'spline', label: 'Edit points', size: 'sm', title: 'Or double-click the drawing', onClick: () => D.cv.enterNodes(it.id) }), button({ icon: it.closed ? 'scissors' : 'circle', label: it.closed ? 'Open the shape' : 'Close the shape', size: 'sm', variant: 'ghost', onClick: () => ed(it.closed ? 'Open shape' : 'Close shape', (p) => { p.closed = !p.closed; if (p.closed && (!p.fill || p.fill.type === 'none')) p.fill = M.solid(p.stroke?.color || '#4f86ff'); M.normalizePath(p); }) }))];
    if (it.closed) rows.unshift(h('div.dz-row', h('span.dz-lbl', 'Fill'), paintButton(D, () => it.fill, (p) => D.edit('Fill', each((x) => { x.fill = p; }), { soft: true }), { allowNone: true, title: 'Fill' })));
    body.append(section('Drawing', rows));
    body.append(strokeSection(it, it.closed));
  }

  /* ---------- Several items ---------- */
  function multiProps(items) {
    const al = (ic, title, where) => tb(ic, title, false, () => D.align(where));
    const colorable = items.filter((x) => x.fill || x.type === 'icon' || x.type === 'line');
    body.append(section('Line them up', [
      h('div.dz-row', al('align-start-vertical', 'Left edges', 'left'), al('align-center-vertical', 'Centers (left to right)', 'hcenter'), al('align-end-vertical', 'Right edges', 'right'), h('span', { style: { width: '6px' } }), al('align-start-horizontal', 'Top edges', 'top'), al('align-center-horizontal', 'Middles', 'vcenter'), al('align-end-horizontal', 'Bottom edges', 'bottom')),
      items.length > 2 ? h('div.dz-row', button({ icon: 'columns-3', label: 'Space evenly across', size: 'sm', onClick: () => D.distribute('x') }), button({ icon: 'rows-3', label: 'Space evenly down', size: 'sm', onClick: () => D.distribute('y') })) : null,
      h('div.dz-row', button({ icon: 'group', label: 'Group', size: 'sm', title: 'Ctrl+G: move and resize them as one', onClick: () => D.group() })),
    ]));
    if (colorable.length) body.append(section('Color', [h('div.dz-row', h('span.dz-lbl', 'All of them'), paintButton(D, () => colorable[0].fill || M.solid(colorable[0].color || colorable[0].stroke?.color || '#4f86ff'), (p) => D.edit('Color', () => { for (const x of colorable) { if (x.type === 'icon') x.color = p.type === 'solid' ? p.color : p.stops?.[0]?.color || x.color; else if (x.type === 'line') { if (x.stroke) x.stroke.color = p.type === 'solid' ? p.color : p.stops?.[0]?.color; } else x.fill = p; } }, { soft: true }), { title: 'Color for all' }))]));
  }

  /* ---------- Effects ---------- */
  function effectsSection(items) {
    const it = items[0]; const sh = it.shadow; const mode = !sh ? 'none' : sh.kind === 'glow' ? 'glow' : 'drop';
    const ed = (label, fn, soft) => D.edit(label, each(fn), { soft });
    const size = it.type === 'text' ? it.size : Math.max(20, Math.min(it.w || 100, it.h || 100));
    const rows = [segmented({ options: [{ value: 'none', label: 'None' }, { value: 'drop', label: 'Shadow' }, { value: 'glow', label: 'Glow' }], value: mode, onChange: (v) => ed('Effect', (x) => {
      const s2 = x.type === 'text' ? x.size : Math.max(20, Math.min(x.w || 100, x.h || 100));
      if (v === 'none') x.shadow = null;
      else if (v === 'drop') x.shadow = { kind: 'drop', x: 0, y: Math.round(s2 * 0.06), blur: Math.round(s2 * 0.12), color: '#000000', opacity: 0.35 };
      else x.shadow = { kind: 'glow', x: 0, y: 0, blur: Math.round(s2 * 0.2), color: x.type === 'text' && x.fill?.type === 'solid' ? x.fill.color.slice(0, 7) : '#4f86ff', opacity: 0.8 };
    }) })];
    if (sh) {
      const dist = Math.round(Math.hypot(sh.x, sh.y)), ang = Math.round((Math.atan2(sh.y, sh.x) * 180) / Math.PI + 360) % 360;
      const setXY = (d, a) => ({ x: Math.round(Math.cos((a * Math.PI) / 180) * d * 10) / 10, y: Math.round(Math.sin((a * Math.PI) / 180) * d * 10) / 10 });
      rows.push(h('div.dz-row', h('span.dz-lbl', 'Color'), colorInput({ value: sh.color.slice(0, 7), onInput: (v) => ed('Effect color', (x) => { if (x.shadow) x.shadow.color = v; }, true) })));
      rows.push(slider({ label: 'Softness', min: 0, max: Math.max(60, Math.round(size)), value: Math.round(sh.blur), onInput: (v) => ed('Effect softness', (x) => { if (x.shadow) x.shadow.blur = v; }, true) }).el);
      if (mode === 'drop') {
        let d = dist, a = ang;
        rows.push(slider({ label: 'Distance', min: 0, max: Math.max(40, Math.round(size * 0.6)), value: d, onInput: (v) => { d = v; ed('Shadow distance', (x) => { if (x.shadow) Object.assign(x.shadow, setXY(d, a)); }, true); } }).el);
        rows.push(slider({ label: 'Direction', min: 0, max: 359, value: a, unit: '°', onInput: (v) => { a = v; ed('Shadow direction', (x) => { if (x.shadow) Object.assign(x.shadow, setXY(d, a)); }, true); } }).el);
      }
      rows.push(slider({ label: 'Strength', min: 0, max: 100, value: Math.round(sh.opacity * 100), unit: '%', onInput: (v) => ed('Effect strength', (x) => { if (x.shadow) x.shadow.opacity = v / 100; }, true) }).el);
    }
    rows.push(slider({ label: 'Blur the whole thing', min: 0, max: 40, value: it.blur || 0, onInput: (v) => ed('Blur', (x) => { x.blur = v; }, true) }).el);
    body.append(section('Effects', rows, { open: !!sh || !!it.blur }));
  }

  /* ---------- Position, size and order ---------- */
  function arrangeSection(items) {
    const it = items[0]; const multi = items.length > 1;
    const rows = [];
    if (!multi) {
      const b = M.aabb(it);
      const set = (k) => (v) => D.edit('Position', () => {
        if (k === 'x') M.moveItem(it, v - b.x, 0); else if (k === 'y') M.moveItem(it, 0, v - b.y);
        else if (k === 'w' && it.type !== 'line') { if (it.type === 'text') { it.w = Math.max(4, v); it.autoW = false; } else { const c = M.center(it); M.scaleItem(it, c.x, c.y, v / it.w, it.type === 'icon' ? v / it.w : 1); if (it.type === 'image') M.fitCrop(it, true); } }
        else if (k === 'h' && it.type !== 'line' && it.type !== 'text') { const c = M.center(it); M.scaleItem(it, c.x, c.y, it.type === 'icon' ? v / it.h : 1, v / it.h); if (it.type === 'image') M.fitCrop(it, true); }
        else if (k === 'rot' && it.type !== 'group') it.rot = M.normDeg(v);
      });
      const n = (k, v, o = {}) => num({ value: Math.round(v * 10) / 10, onChange: set(k), width: 70, ...o });
      rows.push(h('div.dz-grid2',
        h('label', 'X', n('x', b.x)), h('label', 'Y', n('y', b.y)),
        it.type !== 'line' ? h('label', 'W', n('w', it.w, { min: 1 })) : null, it.type !== 'line' && it.type !== 'text' ? h('label', 'H', n('h', it.h, { min: 1 })) : null,
        it.type !== 'group' ? h('label', '↻', n('rot', it.rot || 0, { min: -180, max: 180, title: 'Rotation in degrees' })) : null));
    }
    const pa = (ic, title, where) => tb(ic, title, false, () => D.alignToPage(where));
    rows.push(h('div.dz-lbl', { style: { marginBottom: '-4px' } }, 'On the page'), h('div.dz-row', pa('align-start-vertical', 'To the left edge', 'left'), pa('align-center-vertical', 'To the middle (left to right)', 'hcenter'), pa('align-end-vertical', 'To the right edge', 'right'), h('span', { style: { width: '6px' } }), pa('align-start-horizontal', 'To the top', 'top'), pa('align-center-horizontal', 'To the middle (top to bottom)', 'vcenter'), pa('align-end-horizontal', 'To the bottom', 'bottom')));
    rows.push(h('div.dz-row', tb('bring-to-front', 'Bring to front (Ctrl+Shift+])', false, () => D.arrange('front')), tb('arrow-up', 'Bring forward (Ctrl+])', false, () => D.arrange('forward')), tb('arrow-down', 'Send backward (Ctrl+[)', false, () => D.arrange('backward')), tb('send-to-back', 'Send to back (Ctrl+Shift+[)', false, () => D.arrange('back')),
      h('span', { style: { width: '6px' } }), tb('flip-horizontal-2', 'Flip left to right (Shift+H)', false, () => D.flip('x')), tb('flip-vertical-2', 'Flip upside down (Shift+V)', false, () => D.flip('y'))));
    rows.push(slider({ label: 'Opacity', min: 0, max: 100, value: Math.round((it.opacity ?? 1) * 100), unit: '%', onInput: (v) => D.edit('Opacity', each((x) => { x.opacity = v / 100; }), { soft: true }) }).el);
    rows.push(h('div.dz-row', h('span.dz-lbl', 'Blending'), h('div.grow', select({ value: it.blend || 'normal', options: BLENDS.map((b) => ({ value: b, label: cap(b) })), onChange: (v) => D.edit('Blending', each((x) => { x.blend = v; })) }))));
    body.append(section('Position', rows, { open: !multi }));
  }

  return { el, render };
}

function cssFilter(f) {
  const b = 1 + (f.bright || 0) / 100 * 0.35, c = 1 + (f.contrast || 0) / 100 * ((f.contrast || 0) > 0 ? 1.5 : 0.8), s = 1 + (f.sat || 0) / 100;
  return `brightness(${b.toFixed(2)}) contrast(${c.toFixed(2)}) saturate(${Math.max(0, s).toFixed(2)})${f.warm > 0 ? ` sepia(${(f.warm / 250).toFixed(2)})` : ''}${f.warm < 0 ? ` hue-rotate(${Math.round(f.warm / 6)}deg)` : ''}`;
}
