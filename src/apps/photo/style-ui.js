// Editors for Enterprise Photo's layer styles and fill layers: the Layer style dialog (effects listed on the left,
// settings on the right, ready-made styles on top, live preview) and the fill layer settings shown in Layers.
import { h, clear, clamp, rafThrottle } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, select, toggle, colorInput, segmented, modal, field } from '../../core/ui.js';
import { FX_LIST, FX_BLENDS, FX_PRESETS, fxDefaults, presetFx, hasFx } from './styles.js';
import { FILL_KINDS, GRADIENT_STYLES, GRADIENT_PRESETS, PATTERNS, defaultFill, normStops, fillCSS, patternTile } from './fills.js';

const copy = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
const blendSel = (value, onChange) => select({ options: FX_BLENDS.map(([v, label]) => ({ value: v, label })), value, onChange });
const pct = (label, value, onInput, max = 100) => slider({ label, min: 0, max, value: Math.round(value * 100), unit: '%', onInput: (v) => onInput(v / 100) }).el;
const px = (label, value, onInput, max = 250, min = 0) => slider({ label, min, max, value, unit: ' px', onInput }).el;
const deg = (label, value, onInput, min = -180, max = 180) => slider({ label, min, max, value, unit: '°', onInput }).el;

/* ---------- Gradient editor (stops you can drag, add and remove) ---------- */
export function gradientEditor(g, { onInput, fg = '#000000', bg = '#ffffff' } = {}) {
  g.stops = normStops(g.stops); let sel = 0;
  const bar = h('div.photo-grad-bar'); const handles = h('div.photo-grad-stops');
  const colorEl = colorInput({ value: g.stops[0][1], title: 'Color of the chosen stop', onInput: (v) => { g.stops[sel][1] = v; paint(); onInput?.(); } });
  const alphaS = slider({ label: 'Opacity', min: 0, max: 100, value: 100, unit: '%', onInput: (v) => { g.stops[sel][2] = v / 100; paint(); onInput?.(); } });
  const posS = slider({ label: 'Location', min: 0, max: 100, value: 0, unit: '%', onInput: (v) => { g.stops[sel][0] = v / 100; paint(); onInput?.(); } });
  const del = iconBtn('trash-2', 'Remove this stop (or double-click it)', () => removeStop(sel), { size: 'sm' });
  const removeStop = (i) => { if (g.stops.length <= 2) return; g.stops.splice(i, 1); sel = Math.max(0, Math.min(sel, g.stops.length - 1)); paint(); onInput?.(); };
  const paint = () => {
    bar.style.background = `${fillCSS({ kind: 'gradient', stops: g.stops })}, repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0 / 10px 10px`;
    clear(handles);
    g.stops.forEach(([p, c], i) => {
      const k = h('div', { class: 'photo-grad-stop' + (i === sel ? ' on' : ''), style: { left: p * 100 + '%', background: c }, title: 'Drag to move, double-click to remove',
        onpointerdown: (e) => {
          e.preventDefault(); sel = i; paint(); const r = bar.getBoundingClientRect(); const el = e.currentTarget; el.setPointerCapture?.(e.pointerId);
          const mv = (ev) => { g.stops[i][0] = clamp((ev.clientX - r.left) / r.width, 0, 1); el.style.left = g.stops[i][0] * 100 + '%'; posS.set(Math.round(g.stops[i][0] * 100)); bar.style.background = `${fillCSS({ kind: 'gradient', stops: g.stops })}, repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0 / 10px 10px`; onInput?.(); };
          const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        }, ondblclick: () => removeStop(i) });
      handles.append(k);
    });
    const s = g.stops[sel]; colorEl.set(s[1]); alphaS.set(Math.round((s[2] ?? 1) * 100)); posS.set(Math.round(s[0] * 100));
  };
  bar.addEventListener('click', (e) => {
    const r = bar.getBoundingClientRect(); const p = clamp((e.clientX - r.left) / r.width, 0, 1);
    const near = g.stops.findIndex(([q]) => Math.abs(q - p) < 0.03); if (near >= 0) { sel = near; paint(); return; }
    const sorted = normStops(g.stops); let j = 0; while (j < sorted.length - 1 && sorted[j + 1][0] < p) j++;
    g.stops.push([p, sorted[j][1], sorted[j][2] ?? 1]); sel = g.stops.length - 1; paint(); onInput?.();
  });
  const presets = h('div.photo-grad-presets', GRADIENT_PRESETS.map((pr) => {
    const stops = pr.stops || [[0, fg, 1], [1, bg, 1]];
    return h('button', { type: 'button', class: 'photo-grad-preset', title: pr.name, style: { background: `${fillCSS({ kind: 'gradient', stops })}, repeating-conic-gradient(#999 0 25%, #ddd 0 50%) 0 0 / 8px 8px` }, onclick: () => { g.stops = copy(stops); sel = 0; paint(); onInput?.(); } });
  }));
  paint();
  return h('div.stack.photo-grad', presets, h('div.photo-grad-wrap', bar, handles), h('div.small.muted', 'Click the bar to add a color stop. Drag stops to move them.'), h('div.row', colorEl, h('div', { style: { flex: 1 } }, alphaS.el), del), posS.el);
}

/* ---------- Settings of one effect ---------- */
function fxSettings(id, e, live) {
  const set = (k) => (v) => { e[k] = v; live(); };
  const rows = [];
  const colorRow = (k = 'color', label = 'Color') => field(label, colorInput({ value: e[k], onInput: set(k), onChange: set(k) }));
  const common = () => { rows.push(field('Blend', blendSel(e.blend, set('blend'))), pct('Opacity', e.opacity ?? 1, set('opacity'))); };
  switch (id) {
    case 'shadow': rows.push(colorRow()); common(); rows.push(deg('Angle (where the light comes from)', e.angle, set('angle')), px('Distance', e.distance, set('distance'), 300), slider({ label: 'Spread', min: 0, max: 100, value: e.spread, unit: '%', onInput: set('spread') }).el, px('Size (softness)', e.size, set('size')), toggle({ label: 'The layer hides the shadow behind it', value: e.knockout !== false, onChange: set('knockout') })); break;
    case 'innerShadow': rows.push(colorRow()); common(); rows.push(deg('Angle', e.angle, set('angle')), px('Distance', e.distance, set('distance'), 300), slider({ label: 'Choke', min: 0, max: 100, value: e.choke, unit: '%', onInput: set('choke') }).el, px('Size', e.size, set('size'))); break;
    case 'outerGlow': rows.push(colorRow()); common(); rows.push(slider({ label: 'Spread', min: 0, max: 100, value: e.spread, unit: '%', onInput: set('spread') }).el, px('Size', e.size, set('size'))); break;
    case 'innerGlow': rows.push(colorRow()); common(); rows.push(field('Source', segmented({ options: [{ value: 'edge', label: 'Edge' }, { value: 'center', label: 'Center' }], value: e.source || 'edge', onChange: set('source') })), slider({ label: 'Choke', min: 0, max: 100, value: e.choke, unit: '%', onInput: set('choke') }).el, px('Size', e.size, set('size'))); break;
    case 'bevel':
      rows.push(field('Style', select({ options: [{ value: 'inner', label: 'Inner bevel' }, { value: 'outer', label: 'Outer bevel' }, { value: 'emboss', label: 'Emboss' }], value: e.style, onChange: set('style') })),
        field('Direction', segmented({ options: [{ value: 'up', label: 'Up' }, { value: 'down', label: 'Down' }], value: e.direction || 'up', onChange: set('direction') })),
        slider({ label: 'Depth', min: 1, max: 500, value: e.depth, unit: '%', onInput: set('depth') }).el, px('Size', e.size, set('size'), 150), px('Soften', e.soften, set('soften'), 16),
        deg('Light angle', e.angle, set('angle')), deg('Light height', e.altitude, set('altitude'), 0, 90),
        h('div.photo-fx-sub', 'Highlight'), h('div.row', colorInput({ value: e.highlight, onInput: set('highlight') }), blendSel(e.highlightBlend, set('highlightBlend'))), pct('Highlight opacity', e.highlightOpacity ?? 0.75, set('highlightOpacity')),
        h('div.photo-fx-sub', 'Shadow'), h('div.row', colorInput({ value: e.shadowColor, onInput: set('shadowColor') }), blendSel(e.shadowBlend, set('shadowBlend'))), pct('Shadow opacity', e.shadowOpacity ?? 0.75, set('shadowOpacity')));
      break;
    case 'satin': rows.push(colorRow()); common(); rows.push(deg('Angle', e.angle, set('angle')), px('Distance', e.distance, set('distance'), 150), px('Size', e.size, set('size'), 150), toggle({ label: 'Invert', value: !!e.invert, onChange: set('invert') })); break;
    case 'colorOverlay': rows.push(colorRow()); common(); break;
    case 'gradientOverlay':
      rows.push(gradientEditor(e, { onInput: live }), field('Style', select({ options: GRADIENT_STYLES.map(([v, label]) => ({ value: v, label })), value: e.style || 'linear', onChange: set('style') })), deg('Angle', e.angle ?? 90, set('angle')), slider({ label: 'Scale', min: 10, max: 150, value: e.scale ?? 100, unit: '%', onInput: set('scale') }).el, toggle({ label: 'Reverse', value: !!e.reverse, onChange: set('reverse') }));
      common(); break;
    case 'patternOverlay': rows.push(patternPicker(e, live), h('div.row', field('Colors', colorInput({ value: e.color, onInput: set('color') })), colorInput({ value: e.color2, onInput: set('color2') })), slider({ label: 'Scale', min: 10, max: 400, value: e.scale ?? 100, unit: '%', onInput: set('scale') }).el, deg('Angle', e.angle ?? 0, set('angle'))); common(); break;
    case 'stroke': rows.push(px('Size', e.size, set('size'), 100, 1), field('Position', segmented({ options: [{ value: 'outside', label: 'Outside' }, { value: 'center', label: 'Center' }, { value: 'inside', label: 'Inside' }], value: e.position || 'outside', onChange: set('position') })), colorRow()); common(); break;
    default: break;
  }
  return h('div.stack', rows);
}
function patternPicker(e, live) {
  const wrap = h('div.photo-patterns');
  const paint = () => { clear(wrap); for (const p of PATTERNS) wrap.append(h('button', { type: 'button', class: 'photo-pattern' + (e.pattern === p.id ? ' on' : ''), title: p.name, style: { backgroundImage: `url(${patternTile(p.id, e.color || '#222222', e.color2 || '#ffffff').toDataURL()})` }, onclick: () => { e.pattern = p.id; paint(); live(); } })); };
  paint(); return wrap;
}

/**
 * The Layer style dialog. Changes show live; Cancel puts everything back.
 * o: { layer, onLive(), onDone(changed), fg, bg, start: effect id to show first }
 */
export function layerStyleDialog(o) {
  const l = o.layer; const beforeFx = copy(l.fx); const beforeFill = l.fillOpacity ?? 1;
  l.fx = copy(l.fx) || {};
  let cur = o.start || FX_LIST.find((f) => l.fx[f.id]?.on)?.id || 'shadow';
  const live = rafThrottle(() => o.onLive?.());
  const list = h('div.photo-fx-list'); const pane = h('div.photo-fx-pane');
  const renderList = () => {
    clear(list);
    list.append(h('div', { class: 'photo-fx-item' + (cur === 'presets' ? ' on' : ''), onclick: () => { cur = 'presets'; renderAll(); } }, icon('sparkles', 14), h('span', 'Ready-made styles')),
      h('div', { class: 'photo-fx-item' + (cur === 'blending' ? ' on' : ''), onclick: () => { cur = 'blending'; renderAll(); } }, icon('blend', 14), h('span', 'Fill opacity')));
    for (const f of FX_LIST) {
      const e = l.fx[f.id]; const cb = h('input', { type: 'checkbox', checked: !!e?.on, title: 'Turn ' + f.name.toLowerCase() + ' on or off', onclick: (ev) => { ev.stopPropagation(); l.fx[f.id] = { ...(l.fx[f.id] || fxDefaults(f.id)), on: ev.target.checked }; cur = f.id; renderAll(); live(); } });
      list.append(h('div', { class: 'photo-fx-item' + (cur === f.id ? ' on' : ''), dataset: { fx: f.id }, onclick: () => { cur = f.id; if (!l.fx[f.id]) { l.fx[f.id] = fxDefaults(f.id); live(); } else if (!l.fx[f.id].on) { l.fx[f.id].on = true; live(); } renderAll(); } }, cb, h('span', f.name)));
    }
  };
  const renderPane = () => {
    clear(pane);
    if (cur === 'presets') {
      pane.append(h('div.photo-fx-title', 'Ready-made styles'), h('div.small.muted', 'Click one to use it, then change any effect on the left. Your own settings stay until you pick another.'),
        h('div.photo-fx-presets', FX_PRESETS.map((p) => h('button', { type: 'button', class: 'photo-fx-preset', dataset: { preset: p.id }, onclick: () => { l.fx = presetFx(p); renderAll(); live(); } }, h('span.photo-fx-swatch', { style: presetSwatch(p) }, 'Aa'), h('span', p.name)))),
        h('div.row', button({ label: 'Clear style', icon: 'eraser', size: 'sm', onClick: () => { l.fx = {}; renderAll(); live(); } })));
      return;
    }
    if (cur === 'blending') {
      pane.append(h('div.photo-fx-title', 'Fill opacity'), h('div.small.muted', 'Fades the layer’s own pixels but not its effects: at 0% only the style shows (a glass or outline look). Opacity in Layers fades everything.'),
        slider({ label: 'Fill opacity', min: 0, max: 100, value: Math.round((l.fillOpacity ?? 1) * 100), unit: '%', onInput: (v) => { l.fillOpacity = v / 100; live(); } }).el);
      return;
    }
    const f = FX_LIST.find((x) => x.id === cur); const e = l.fx[cur] || (l.fx[cur] = fxDefaults(cur));
    pane.append(h('div.photo-fx-title', f.name, toggle({ value: !!e.on, title: 'On or off', onChange: (v) => { e.on = v; renderList(); live(); } })),
      fxSettings(cur, e, () => { if (!e.on) { e.on = true; renderList(); } live(); }),
      h('div.row', button({ label: 'Reset', icon: 'rotate-ccw', size: 'sm', onClick: () => { l.fx[cur] = fxDefaults(cur); renderAll(); live(); } })));
  };
  const renderAll = () => { renderList(); renderPane(); };
  renderAll();
  let done = false;
  const finish = (keep) => {
    if (done) return; done = true;
    for (const k of Object.keys(l.fx || {})) if (!l.fx[k]?.on) delete l.fx[k]; // effects left off are dropped
    if (!hasFx(l.fx)) l.fx = undefined;
    if (!keep) { l.fx = copy(beforeFx); l.fillOpacity = beforeFill; o.onLive?.(); o.onDone?.(false); return; }
    o.onDone?.(true, { fx: beforeFx, fillOpacity: beforeFill });
  };
  const m = modal({ title: 'Layer style · ' + l.name, icon: 'sparkles', width: 820, cls: 'photo-fx-modal', body: h('div.photo-fx', list, pane),
    actions: [{ label: 'Cancel', onClick: () => { finish(false); } }, { label: 'OK', primary: true, onClick: () => { finish(true); } }],
    onClose: () => finish(false) });
  return m;
}
function presetSwatch(p) {
  const fx = presetFx(p); const s = {};
  const g = fx.gradientOverlay; const c = fx.colorOverlay;
  s.background = g ? fillCSS({ kind: 'gradient', stops: g.stops }) : c ? c.color : '#5b7cfa';
  const sh = [];
  if (fx.shadow) sh.push(`${Math.round(Math.cos(((fx.shadow.angle ?? 120) * Math.PI) / 180) * -4)}px ${Math.round(Math.sin(((fx.shadow.angle ?? 120) * Math.PI) / 180) * 4)}px ${Math.round((fx.shadow.size || 0) / 4)}px ${fx.shadow.color || '#000'}`);
  if (fx.outerGlow) sh.push(`0 0 10px ${fx.outerGlow.color}`);
  if (fx.stroke) sh.push(`0 0 0 ${Math.min(3, Math.max(1, Math.round(fx.stroke.size / 4)))}px ${fx.stroke.color}`);
  if (fx.innerShadow) sh.push(`inset 2px 2px 4px rgba(0,0,0,.6)`);
  if (fx.bevel) sh.push('inset 1px 1px 1px rgba(255,255,255,.7)', 'inset -1px -1px 2px rgba(0,0,0,.5)');
  if (sh.length) s.boxShadow = sh.join(', ');
  return s;
}

/* ---------- Fill layer settings ---------- */
/** o: { onInput(), onCommit(label), fg, bg } — edits `fill` in place. */
export function fillEditor(fill, o = {}) {
  const body = h('div.stack');
  const live = () => o.onInput?.(); const commit = (label) => o.onCommit?.(label);
  const render = () => {
    clear(body);
    body.append(segmented({ options: FILL_KINDS.map((k) => ({ value: k.id, label: k.name.replace(' color', ''), icon: k.icon })), value: fill.kind, onChange: (v) => { const n = defaultFill(v, o.fg, o.bg); for (const k of Object.keys(fill)) delete fill[k]; Object.assign(fill, n); render(); live(); commit('Fill type'); } }));
    if (fill.kind === 'solid') body.append(field('Color', colorInput({ value: fill.color, onInput: (v) => { fill.color = v; live(); }, onChange: () => commit('Fill color') })));
    else if (fill.kind === 'gradient') {
      body.append(gradientEditor(fill, { onInput: live, fg: o.fg, bg: o.bg }),
        field('Style', select({ options: GRADIENT_STYLES.map(([v, label]) => ({ value: v, label })), value: fill.style || 'linear', onChange: (v) => { fill.style = v; live(); commit('Gradient style'); } })),
        slider({ label: 'Angle', min: -180, max: 180, value: fill.angle ?? 90, unit: '°', onInput: (v) => { fill.angle = v; live(); }, onChange: () => commit('Gradient angle') }).el,
        slider({ label: 'Scale', min: 10, max: 150, value: fill.scale ?? 100, unit: '%', onInput: (v) => { fill.scale = v; live(); }, onChange: () => commit('Gradient scale') }).el,
        toggle({ label: 'Reverse', value: !!fill.reverse, onChange: (v) => { fill.reverse = v; live(); commit('Reverse gradient'); } }),
        h('div.row', button({ label: 'Done changing colors', size: 'sm', icon: 'check', onClick: () => commit('Gradient colors') })));
    } else {
      body.append(patternPicker(fill, () => { live(); commit('Pattern'); }),
        h('div.row', field('Colors', colorInput({ value: fill.color, onInput: (v) => { fill.color = v; live(); }, onChange: () => commit('Pattern color') })), colorInput({ value: fill.color2, onInput: (v) => { fill.color2 = v; live(); }, onChange: () => commit('Pattern color') })),
        slider({ label: 'Scale', min: 10, max: 400, value: fill.scale ?? 100, unit: '%', onInput: (v) => { fill.scale = v; live(); }, onChange: () => commit('Pattern scale') }).el,
        slider({ label: 'Angle', min: -180, max: 180, value: fill.angle ?? 0, unit: '°', onInput: (v) => { fill.angle = v; live(); }, onChange: () => commit('Pattern angle') }).el);
    }
  };
  render(); return body;
}

export const STYLE_CSS = `
.photo-fx-modal .modal-body { padding: 0; }
.photo-fx { display: grid; grid-template-columns: 210px 1fr; min-height: 440px; max-height: min(70vh, 640px); }
.photo-fx-list { border-right: 1px solid var(--line); padding: 8px; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
.photo-fx-item { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 7px; cursor: pointer; font-size: 13px; }
.photo-fx-item:hover { background: var(--bg-3); }
.photo-fx-item.on { background: rgba(var(--accent-rgb), .16); }
.photo-fx-item input { margin: 0; }
.photo-fx-pane { padding: 14px 16px; overflow: auto; display: flex; flex-direction: column; gap: 10px; }
.photo-fx-title { font-weight: 600; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.photo-fx-sub { font-size: 12px; color: var(--text-2); margin-top: 4px; }
.photo-fx-presets { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; }
.photo-fx-preset { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 6px; border-radius: 9px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); cursor: pointer; font-size: 12px; }
.photo-fx-preset:hover { border-color: rgba(var(--accent-rgb), .6); }
.photo-fx-swatch { width: 54px; height: 34px; border-radius: 7px; display: grid; place-items: center; font-weight: 800; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.45); }
.photo-grad-wrap { position: relative; padding-bottom: 14px; }
.photo-grad-bar { height: 22px; border-radius: 5px; border: 1px solid var(--line-2); cursor: copy; }
.photo-grad-stops { position: absolute; left: 0; right: 0; top: 18px; height: 14px; pointer-events: none; }
.photo-grad-stop { position: absolute; width: 12px; height: 12px; margin-left: -6px; border-radius: 3px; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.6); cursor: ew-resize; pointer-events: auto; touch-action: none; }
.photo-grad-stop.on { border-color: var(--accent); transform: scale(1.2); }
.photo-grad-presets { display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px; }
.photo-grad-preset { height: 20px; border-radius: 4px; border: 1px solid var(--line-2); cursor: pointer; }
.photo-grad-preset:hover { outline: 2px solid rgba(var(--accent-rgb), .6); }
.photo-patterns { display: grid; grid-template-columns: repeat(6, 1fr); gap: 5px; }
.photo-pattern { height: 34px; border-radius: 5px; border: 1px solid var(--line-2); cursor: pointer; background-size: 24px 24px; }
.photo-pattern.on { outline: 2px solid var(--accent); outline-offset: 1px; }
@media (max-width: 720px) { .photo-fx { grid-template-columns: 1fr; max-height: none; } .photo-fx-list { flex-direction: row; flex-wrap: wrap; border-right: 0; border-bottom: 1px solid var(--line); } }
`;
