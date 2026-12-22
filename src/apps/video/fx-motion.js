// Enterprise Effects: motion blur, wiggle, blend modes, shape layers, shape masks, animation presets, and the
// tools that draw shapes and masks right on the preview (box tools and a bezier pen).
import { h, uid, clamp, drag as dragHelper } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, select, toggle, segmented, colorInput, section, field, num, toast, contextMenu } from '../../core/ui.js';
import { BLEND_MODES } from './compositor.js';
import { SHAPE_KINDS, MASK_MODES, defaultShape, maskShape } from './shapes.js';
import { propSlider } from './panels.js';
import { makeClip, evalProp, setKeyframe, removeKeyframe, hasKeyframes, clipEnd } from './sequence.js';
import { inv3 } from '../../vision/camtrack.js';

export const MASK_COLORS = ['#ffd84d', '#4fd1ff', '#ff5ccd', '#5cff8f'];
const localOf = (E, c) => clamp(E.engine.time - c.start, 0, c.dur);
const r5 = (v) => Math.round(v * 1e5) / 1e5;

/* ---------- Keyframe button for any value (colors, mask paths) ---------- */
export function kfButton(E, c, path, cur, { tip } = {}) {
  const local = localOf(E, c); const has = hasKeyframes(c, path);
  const on = (c.keyframes?.[path] || []).some((k) => Math.abs(k.t - local) < 1 / 60);
  const b = h('button', { type: 'button', class: 'ed-kf-btn' + (on ? ' on' : ''), dataset: { tip: tip || (has ? 'Add/remove keyframe at playhead' : 'Animate: add a keyframe at the playhead') },
    onclick: () => E.edit('Keyframe', () => { const lt = localOf(E, c); if (on) removeKeyframe(c, path, lt); else setKeyframe(c, path, lt, JSON.parse(JSON.stringify(cur()))); }, { merge: false }) }, icon('key-frame', 13));
  if (has) b.style.color = on ? '#ffd84d' : '#c9a227';
  return b;
}
function colorProp(E, c, path, base, set) {
  const cur = () => evalProp(c, path, localOf(E, c), base());
  return h('div.row', { style: 'gap:4px;flex:none' }, colorInput({ value: cur() || '#ffffff', onInput: (v) => E.edit('Color', () => { if (hasKeyframes(c, path)) setKeyframe(c, path, localOf(E, c), v); else set(v); }, { merge: true }) }), kfButton(E, c, path, cur));
}

/* ---------- Motion: motion blur and wiggle ---------- */
export const WIGGLE_PRESETS = [
  { id: 'handheld', label: 'Handheld camera', w: { freq: 1.4, pos: 10, rot: 0.6, scale: 0.8 } },
  { id: 'shake', label: 'Impact shake', w: { freq: 14, pos: 34, rot: 1.8, scale: 1.5 } },
  { id: 'float', label: 'Floating', w: { freq: 0.35, pos: 28, rot: 2.5, scale: 1.5 } },
  { id: 'nervous', label: 'Jittery', w: { freq: 9, pos: 5, rot: 1.2, scale: 0 } },
];
export function motionSection(E, c) {
  const mb = c.motionBlur || {}; const w = c.wiggle || {};
  const P = (k, label, o) => propSlider(E, c, 'wiggle.' + k, label, { keyframes: true, base: () => c.wiggle[k] ?? 0, set: (v) => { c.wiggle[k] = v; }, ...o });
  return section('Motion', [
    toggle({ label: 'Motion blur', title: 'Blur the layer while it moves, like a real camera does', value: !!mb.on, onChange: (v) => E.edit('Motion blur', () => { c.motionBlur = { shutter: 180, ...(c.motionBlur || {}), on: v }; }) }),
    mb.on ? slider({ label: 'Shutter angle', min: 15, max: 720, step: 15, value: mb.shutter ?? 180, unit: '°', reset: 180, onInput: (v) => E.edit('Motion blur', () => { c.motionBlur.shutter = v; }, { merge: true }) }).el : null,
    mb.on ? h('div.small.muted', '180° looks like film. Higher values blur more. The blur shows only while the layer moves.') : null,
    h('div', { style: 'border-top:1px solid var(--line);margin:8px 0 4px' }),
    toggle({ label: 'Wiggle', title: 'Smooth random motion: a handheld camera, a shake, floating', value: !!w.on, onChange: (v) => E.edit('Wiggle', () => { c.wiggle = { freq: 1.4, pos: 10, rot: 0.6, scale: 0.8, seed: 1, ...(c.wiggle || {}), on: v }; }) }),
    w.on ? h('div.row.wrap', { style: 'gap:4px' }, WIGGLE_PRESETS.map((p) => button({ label: p.label, size: 'sm', onClick: () => E.edit('Wiggle preset', () => { Object.assign(c.wiggle, p.w); for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('wiggle.')) delete c.keyframes[k]; }, { merge: false }) }))) : null,
    w.on ? P('freq', 'Speed', { min: 0.1, max: 20, step: 0.1, unit: '/s', reset: 1.4 }) : null,
    w.on ? P('pos', 'Move', { min: 0, max: 300, unit: 'px', reset: 10 }) : null,
    w.on ? P('rot', 'Turn', { min: 0, max: 45, step: 0.1, unit: '°', reset: 0 }) : null,
    w.on ? P('scale', 'Zoom', { min: 0, max: 50, step: 0.1, unit: '%', reset: 0 }) : null,
    w.on ? button({ label: 'New random pattern', icon: 'shuffle', size: 'sm', onClick: () => E.edit('Wiggle pattern', () => { c.wiggle.seed = (c.wiggle.seed || 1) + 1; }, { merge: false }) }) : null,
  ], { open: !!(mb.on || w.on) });
}

/* ---------- Blend modes ---------- */
const BLEND_GROUPS = [['Normal', ['normal']], ['Darken', ['darken', 'multiply', 'colorburn', 'linearburn']], ['Lighten', ['lighten', 'screen', 'colordodge', 'add']], ['Contrast', ['overlay', 'softlight', 'hardlight', 'vividlight', 'linearlight', 'pinlight']], ['Compare', ['difference', 'exclusion', 'subtract', 'divide']], ['Color', ['hue', 'saturation', 'color', 'luminosity']]];
export function blendSection(E, c) {
  const label = Object.fromEntries(BLEND_MODES);
  return section('Blend mode', [
    select({ options: BLEND_GROUPS.map(([group, ids]) => ({ group, options: ids.map((v) => ({ value: v, label: label[v] })) })), value: c.blend || 'normal', onChange: (v) => E.edit('Blend mode', () => { c.blend = v; }) }),
    h('div.small.muted', 'How this layer mixes with the layers below it. Screen and Add brighten, Multiply darkens, Overlay and Soft light add contrast.'),
  ], { open: !!c.blend && c.blend !== 'normal' });
}

/* ---------- Shape layers ---------- */
export function addShape(E, kind = 'rect', o = {}) {
  const s = E.seq; const t = o.start ?? E.engine.time; const dur = o.dur || 5;
  const free = (tr) => !s.clips.some((x) => x.track === tr.id && x.start < t + dur - 1e-3 && clipEnd(x) > t + 1e-3);
  let track = [...s.tracks.filter((tr) => tr.kind === 'video' && !tr.locked)].reverse().find(free);
  const shape = { ...defaultShape(kind, s), ...(o.shape || {}) };
  const c = makeClip('shape', { name: o.name || SHAPE_KINDS.find((k) => k.id === kind)?.label || 'Shape', start: t, dur, shape, transform: { x: Math.round(o.x || 0), y: Math.round(o.y || 0), scale: 1, rotation: o.rotation || 0, opacity: 1 } });
  E.edit('Add shape', (sq) => {
    if (!track) { track = { id: 'v' + uid('').slice(1, 8), kind: 'video', name: 'Shapes' }; const ai = sq.tracks.findIndex((tr) => tr.kind === 'audio'); sq.tracks.splice(ai < 0 ? sq.tracks.length : ai, 0, track); }
    c.track = track.id; sq.clips.push(c); sq.selection = [c.id];
  }, { merge: false });
  E.select([c.id]); E.engine.requestRender(); return c;
}
export function shapeSection(E, c) {
  const S = c.shape ||= defaultShape('rect', E.seq); const kind = S.kind;
  const P = (id, label, o) => propSlider(E, c, 'shape.' + id, label, { keyframes: true, base: () => S[id] ?? 0, set: (v) => { S[id] = v; }, ...o });
  const upd = (label, fn) => E.edit(label, () => fn(S));
  const grad = S.fillType === 'linear' || S.fillType === 'radial';
  return section('Shape', [
    field('Shape', select({ options: SHAPE_KINDS.map((k) => ({ value: k.id, label: k.label })).concat(kind === 'path' ? [{ value: 'path', label: 'Drawn with the pen' }] : []), value: kind, onChange: (v) => upd('Shape kind', (s) => { s.kind = v; if (v === 'line') { s.strokeOn = true; s.h = 0; } else if (!s.h) s.h = s.w; }) })),
    kind !== 'path' ? P('w', kind === 'line' ? 'Length' : 'Width', { min: 1, max: 4000, unit: 'px' }) : null,
    kind !== 'path' && kind !== 'line' ? P('h', 'Height', { min: 1, max: 4000, unit: 'px' }) : null,
    ['rect', 'polygon', 'star', 'arrow'].includes(kind) ? P('radius', 'Roundness', { min: 0, max: 400, unit: 'px' }) : null,
    kind === 'polygon' || kind === 'star' ? field(kind === 'star' ? 'Points' : 'Sides', num({ value: S.sides || 5, min: 3, max: 40, onChange: (v) => upd('Sides', (s) => { s.sides = Math.round(v); }) })) : null,
    kind === 'star' ? P('inner', 'Inner size', { min: 1, max: 100, unit: '%', reset: 45 }) : null,
    kind !== 'line' ? h('div.row', toggle({ label: 'Fill', value: S.fillOn !== false, onChange: (v) => upd('Fill', (s) => { s.fillOn = v; }) }), h('div.grow'), colorProp(E, c, 'shape.fill', () => S.fill || '#3b82f6', (v) => { S.fill = v; })) : null,
    kind !== 'line' && S.fillOn !== false ? field('Fill', segmented({ options: [{ value: 'solid', label: 'Solid' }, { value: 'linear', label: 'Gradient' }, { value: 'radial', label: 'Radial' }], value: S.fillType || 'solid', onChange: (v) => upd('Fill type', (s) => { s.fillType = v; }) })) : null,
    kind !== 'line' && S.fillOn !== false && grad ? h('div.row', h('span.field-label.grow', 'Second color'), colorProp(E, c, 'shape.fill2', () => S.fill2 || '#a855f7', (v) => { S.fill2 = v; })) : null,
    kind !== 'line' && S.fillOn !== false && S.fillType === 'linear' ? P('gradAngle', 'Gradient angle', { min: 0, max: 360, unit: '°', reset: 90 }) : null,
    h('div.row', toggle({ label: 'Outline', value: !!S.strokeOn, onChange: (v) => upd('Outline', (s) => { s.strokeOn = v; if (v && !s.strokeWidth) s.strokeWidth = 10; }) }), h('div.grow'), colorProp(E, c, 'shape.stroke', () => S.stroke || '#ffffff', (v) => { S.stroke = v; })),
    S.strokeOn ? P('strokeWidth', 'Outline width', { min: 0, max: 200, unit: 'px', reset: 10 }) : null,
    S.strokeOn ? field('Line', segmented({ options: [{ value: '0', label: 'Solid' }, { value: '1', label: 'Dashed' }, { value: '2', label: 'Dotted' }], value: !S.dash ? '0' : S.dash < 1 ? '2' : '1',
      onChange: (v) => upd('Dashes', (s) => { const w = s.strokeWidth || 10; if (v === '0') { s.dash = 0; s.gap = 0; } else if (v === '1') { s.dash = Math.round(Math.max(8, w * 2.5)); s.gap = Math.round(Math.max(6, w * 1.6)); s.cap = 'butt'; } else { s.dash = 0.01; s.gap = Math.round(Math.max(4, w * 2)); s.cap = 'round'; } }) })) : null,
  ], { open: true });
}
/** Trim paths: show part of the outline, so a shape can be drawn on like a pen tracing it. */
export function trimSection(E, c) {
  const S = c.shape; if (!S) return null;
  const P = (id, label, o) => propSlider(E, c, 'shape.' + id, label, { keyframes: true, base: () => S[id] ?? (id === 'trimEnd' ? 100 : 0), set: (v) => { S[id] = v; }, ...o });
  const animated = ['trimStart', 'trimEnd', 'trimOffset'].some((k) => hasKeyframes(c, 'shape.' + k)) || (S.trimStart || 0) > 0 || (S.trimEnd ?? 100) < 100;
  return section('Draw on (trim paths)', [
    h('div.small.muted', 'Shows only part of the outline, so the shape draws itself on like a pen.'),
    h('div.row.wrap', { style: 'gap:4px' }, button({ label: 'Draw on', icon: 'pen-line', size: 'sm', onClick: () => drawOn(E, c, 'on') }), button({ label: 'Draw off', size: 'sm', onClick: () => drawOn(E, c, 'off') }), button({ label: 'On and off', size: 'sm', onClick: () => drawOn(E, c, 'both') }), button({ label: 'Clear', size: 'sm', variant: 'ghost', onClick: () => drawOn(E, c, 'clear') })),
    P('trimStart', 'Start', { min: 0, max: 100, unit: '%' }), P('trimEnd', 'End', { min: 0, max: 100, unit: '%', reset: 100 }), P('trimOffset', 'Offset', { min: -100, max: 100, unit: '%' }),
  ], { open: animated });
}
export function drawOn(E, c, how = 'on', seconds) {
  E.edit(how === 'clear' ? 'Clear draw on' : 'Draw on', () => {
    const S = c.shape; for (const k of ['shape.trimStart', 'shape.trimEnd', 'shape.trimOffset']) if (c.keyframes) delete c.keyframes[k];
    S.trimStart = 0; S.trimEnd = 100; S.trimOffset = 0;
    if (how === 'clear') return;
    const len = Math.min(seconds || 1.2, c.dur / (how === 'both' ? 2.5 : 1.5));
    if (how === 'on' || how === 'both') { setKeyframe(c, 'shape.trimEnd', 0, 0, 'ease'); setKeyframe(c, 'shape.trimEnd', len, 100); }
    if (how === 'off' || how === 'both') { setKeyframe(c, 'shape.trimStart', Math.max(0, c.dur - len), 0, 'ease'); setKeyframe(c, 'shape.trimStart', c.dur - 1 / 60, 100); }
  }, { merge: false });
  if (how !== 'clear' && !c.shape.strokeOn) toast('Tip: turn on Outline for the look of a pen drawing the shape.', { ms: 4000 });
}

/* ---------- Shape masks ---------- */
export function masksSection(E, c, { onPen, onBox } = {}) {
  const masks = c.masks || [];
  const rows = masks.map((m, i) => {
    const key = (p) => `mask.${m.id}.${p}`;
    const P = (p, label, o) => propSlider(E, c, key(p), label, { keyframes: true, base: () => m[p] ?? (p === 'opacity' ? 1 : 0), set: (v) => { m[p] = v; }, ...o });
    const cur = () => evalProp(c, key('points'), localOf(E, c), m.points);
    return h('div.ed-fx-item',
      h('div.ed-fx-head', toggle({ value: m.on !== false, onChange: (v) => E.edit('Mask on/off', () => { m.on = v; }) }), h('span.ed-mask-dot', { style: { background: MASK_COLORS[i % MASK_COLORS.length] } }), h('span.grow', m.name || 'Mask ' + (i + 1)),
        iconBtn('trash-2', 'Delete mask', () => E.edit('Delete mask', () => { c.masks.splice(i, 1); for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('mask.' + m.id + '.')) delete c.keyframes[k]; }, { merge: false }), { size: 'sm' })),
      h('div.ed-fx-body',
        h('div.row', select({ options: MASK_MODES.map(([value, label]) => ({ value, label })), value: m.mode || 'add', onChange: (v) => E.edit('Mask mode', () => { m.mode = v; }) }), toggle({ label: 'Invert', value: !!m.invert, onChange: (v) => E.edit('Invert mask', () => { m.invert = v; }) })),
        P('feather', 'Feather', { min: 0, max: 300, unit: 'px' }), P('expand', 'Expansion', { min: -300, max: 300, unit: 'px' }),
        P('opacity', 'Opacity', { min: 0, max: 1, step: 0.01, reset: 1, format: (v) => Math.round(v * 100) + '%' }),
        h('div.row', h('span.field-label.grow', hasKeyframes(c, key('points')) ? 'Shape is animated (drag points to key it)' : 'Animate the shape'), kfButton(E, c, key('points'), cur, { tip: 'Keyframe the mask shape at the playhead. Then move the playhead and drag its points.' }))));
  });
  return section('Masks', [
    ...rows,
    masks.length ? toggle({ label: 'Invert all masks (show everything outside them)', value: !!c.maskInvert, title: 'Shortcut: Ctrl+Shift+I', onChange: (v) => E.edit('Invert masks', () => { c.maskInvert = v; }, { merge: false }) }) : null,
    !masks.length ? h('div.small.muted', 'Show only part of this layer. Draw a box, an ellipse or any shape with the pen right on the preview, then soften the edge with Feather.') : null,
    h('div.row.wrap', { style: 'gap:4px' }, button({ label: 'Rectangle', icon: 'square', size: 'sm', onClick: () => onBox?.('rect') }), button({ label: 'Ellipse', icon: 'circle', size: 'sm', onClick: () => onBox?.('ellipse') }), button({ label: 'Pen', icon: 'pen-tool', size: 'sm', onClick: () => onPen?.() })),
    masks.length ? h('div.small.muted', 'Drag the points on the preview to reshape a mask. Double-click a point to round or sharpen it. Drag its handles for curves (hold Alt to move one side).') : null,
  ], { open: masks.length > 0 });
}

/* ---------- Animation presets ---------- */
export const ANIM_PRESETS = [
  { id: 'fade-in', label: 'Fade in', group: 'Come in' }, { id: 'slide-in-left', label: 'Slide in from the left', group: 'Come in' }, { id: 'slide-in-right', label: 'Slide in from the right', group: 'Come in' },
  { id: 'slide-in-up', label: 'Rise up', group: 'Come in' }, { id: 'pop-in', label: 'Pop in', group: 'Come in' }, { id: 'zoom-in', label: 'Zoom in', group: 'Come in' },
  { id: 'spin-in', label: 'Spin in', group: 'Come in' }, { id: 'drop-in', label: 'Drop and bounce', group: 'Come in' }, { id: 'elastic-in', label: 'Spring in', group: 'Come in' },
  { id: 'fade-out', label: 'Fade out', group: 'Go out' }, { id: 'slide-out-left', label: 'Slide out to the left', group: 'Go out' }, { id: 'slide-out-right', label: 'Slide out to the right', group: 'Go out' },
  { id: 'zoom-out', label: 'Shrink away', group: 'Go out' }, { id: 'spin-out', label: 'Spin out', group: 'Go out' },
  { id: 'pulse', label: 'Pulse', group: 'Keep moving' }, { id: 'spin', label: 'Spin around', group: 'Keep moving' }, { id: 'ken-burns', label: 'Slow zoom (Ken Burns)', group: 'Keep moving' },
  { id: 'float', label: 'Float', group: 'Keep moving' }, { id: 'shake', label: 'Shake', group: 'Keep moving' }, { id: 'handheld', label: 'Handheld camera', group: 'Keep moving' },
];
/** Apply an animation preset to a clip as ordinary keyframes (so it can be fine-tuned in the graph editor). */
export function applyAnimPreset(E, c, id) {
  const p = ANIM_PRESETS.find((x) => x.id === id); if (!p) return false;
  const W = E.seq.w, Hh = E.seq.h, d = c.dur;
  E.edit('Animate: ' + p.label, () => {
    c.transform ||= { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const base = (k, t) => evalProp(c, 'transform.' + k, t, c.transform[k] ?? (k === 'scale' || k === 'opacity' ? 1 : 0));
    const clearRange = (k, t0, t1) => { const path = 'transform.' + k; if (!c.keyframes?.[path]) return; c.keyframes[path] = c.keyframes[path].filter((q) => q.t < t0 - 1e-3 || q.t > t1 + 1e-3); if (!c.keyframes[path].length) delete c.keyframes[path]; };
    const keys = (k, list) => { // list: [[t, value, ease]]
      const t0 = Math.min(...list.map((q) => q[0])), t1 = Math.max(...list.map((q) => q[0]));
      const vals = list.map((q) => [q[0], typeof q[1] === 'function' ? q[1]() : q[1], q[2] || 'ease']);
      clearRange(k, t0, t1); for (const [t, v, e] of vals) { removeKeyframe(c, 'transform.' + k, t); setKeyframe(c, 'transform.' + k, t, v, e); }
    };
    const inLen = Math.min(p.id === 'drop-in' || p.id === 'elastic-in' ? 1 : 0.6, d / 2), outLen = Math.min(0.6, d / 2);
    const tin = inLen, tout = d - outLen;
    if (p.group === 'Come in') c.anim = { ...(c.anim || {}), in: 'none' };
    if (p.group === 'Go out') c.anim = { ...(c.anim || {}), out: 'none' };
    const B = (k) => base(k, p.group === 'Go out' ? tout : tin);
    switch (p.id) {
      case 'fade-in': { const o = B('opacity'); keys('opacity', [[0, 0, 'out'], [tin, o]]); break; }
      case 'slide-in-left': case 'slide-in-right': { const x = B('x'), o = B('opacity'), dir = p.id.endsWith('left') ? -1 : 1; keys('x', [[0, x + dir * W * 0.6, 'out'], [tin, x]]); keys('opacity', [[0, 0, 'out'], [tin * 0.5, o]]); break; }
      case 'slide-in-up': { const y = B('y'), o = B('opacity'); keys('y', [[0, y + Hh * 0.25, 'out'], [tin, y]]); keys('opacity', [[0, 0, 'out'], [tin * 0.6, o]]); break; }
      case 'pop-in': { const s = B('scale'), o = B('opacity'); keys('scale', [[0, 0, 'back'], [tin, s]]); keys('opacity', [[0, 0, 'out'], [tin * 0.3, o]]); break; }
      case 'zoom-in': { const s = B('scale'), o = B('opacity'); keys('scale', [[0, s * 0.3, 'out'], [tin, s]]); keys('opacity', [[0, 0, 'out'], [tin * 0.5, o]]); break; }
      case 'spin-in': { const r = B('rotation'), s = B('scale'), o = B('opacity'); keys('rotation', [[0, r - 180, 'out'], [tin, r]]); keys('scale', [[0, 0, 'back'], [tin, s]]); keys('opacity', [[0, 0, 'out'], [tin * 0.4, o]]); break; }
      case 'drop-in': { const y = B('y'), o = B('opacity'); keys('y', [[0, y - Hh * 0.75, 'bounce'], [tin, y]]); keys('opacity', [[0, 0, 'out'], [tin * 0.2, o]]); break; }
      case 'elastic-in': { const s = B('scale'), o = B('opacity'); keys('scale', [[0, 0, 'elastic'], [tin, s]]); keys('opacity', [[0, 0, 'out'], [tin * 0.2, o]]); break; }
      case 'fade-out': { const o = B('opacity'); keys('opacity', [[tout, o, 'in'], [d, 0]]); break; }
      case 'slide-out-left': case 'slide-out-right': { const x = B('x'), o = B('opacity'), dir = p.id.endsWith('left') ? -1 : 1; keys('x', [[tout, x, 'in'], [d, x + dir * W * 0.6]]); keys('opacity', [[tout + outLen * 0.5, o, 'in'], [d, 0]]); break; }
      case 'zoom-out': { const s = B('scale'), o = B('opacity'); keys('scale', [[tout, s, 'anticipate'], [d, 0]]); keys('opacity', [[tout + outLen * 0.6, o, 'in'], [d, 0]]); break; }
      case 'spin-out': { const r = B('rotation'), s = B('scale'), o = B('opacity'); keys('rotation', [[tout, r, 'in'], [d, r + 180]]); keys('scale', [[tout, s, 'in'], [d, 0]]); keys('opacity', [[tout + outLen * 0.5, o, 'in'], [d, 0]]); break; }
      case 'pulse': { const s = base('scale', 0); const n = Math.min(60, Math.floor(d / 0.5)); delete c.keyframes?.['transform.scale']; for (let i = 0; i <= n; i++) setKeyframe(c, 'transform.scale', Math.min(d, i * 0.5), i % 2 ? s * 1.08 : s, 'ease'); break; }
      case 'spin': { const r = base('rotation', 0); delete c.keyframes?.['transform.rotation']; setKeyframe(c, 'transform.rotation', 0, r, 'linear'); setKeyframe(c, 'transform.rotation', d, r + 360 * Math.max(1, Math.round(d / 4)), 'linear'); break; }
      case 'ken-burns': { const s = base('scale', 0); delete c.keyframes?.['transform.scale']; setKeyframe(c, 'transform.scale', 0, s, 'linear'); setKeyframe(c, 'transform.scale', d, s * 1.15, 'linear'); break; }
      case 'float': case 'shake': case 'handheld': {
        const w = { float: { freq: 0.35, pos: 28, rot: 2.5, scale: 1.5 }, shake: { freq: 14, pos: 34, rot: 1.8, scale: 1.5 }, handheld: { freq: 1.4, pos: 10, rot: 0.6, scale: 0.8 } }[p.id];
        c.wiggle = { seed: 1, ...(c.wiggle || {}), ...w, on: true }; for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('wiggle.')) delete c.keyframes[k];
        break;
      }
    }
  }, { merge: false });
  return true;
}
export function animMenu(E, getClip) {
  const groups = [...new Set(ANIM_PRESETS.map((p) => p.group))];
  return groups.flatMap((g, gi) => [...(gi ? ['-'] : []), { label: g, disabled: true }, ...ANIM_PRESETS.filter((p) => p.group === g).map((p) => ({ label: p.label, onClick: () => { const c = getClip(); if (!c) return; applyAnimPreset(E, c, p.id); toast(p.label + ' added as keyframes. Fine-tune them in the graph editor.', { ms: 3500 }); } }))]);
}

/* ---------- Drawing on the preview: shape boxes, mask boxes, the pen, and editing mask points ---------- */
export function createDrawTools(E) {
  let mode = null, box = null, pen = null, sel = null, lastDown = 0;
  const visible = (c) => c && c.type !== 'audio' && E.engine.time >= c.start && E.engine.time < clipEnd(c);
  /** Source space (normalized, y down) ↔ sequence pixels (y down) for clip c at the playhead. */
  function mapper(c) {
    const lt = localOf(E, c); const M = E.engine.sourceToFrame(c, lt); const Mi = inv3(M); if (!Mi) return null; const H = E.seq.h;
    return {
      lt,
      to: (u, v) => { const X = M[0] * u + M[3] * v + M[6], Y = M[1] * u + M[4] * v + M[7], Wd = M[2] * u + M[5] * v + M[8]; return [X / Wd, H - Y / Wd]; },
      from: (x, y) => { const yu = H - y; const X = Mi[0] * x + Mi[3] * yu + Mi[6], Y = Mi[1] * x + Mi[4] * yu + Mi[7], Wd = Mi[2] * x + Mi[5] * yu + Mi[8]; return [X / Wd, Y / Wd]; },
    };
  }
  /** The editable paths of the selected clip: its masks, and its own outline when it is a pen-drawn shape. */
  function paths(c) {
    if (!visible(c)) return []; const mp = mapper(c); if (!mp) return [];
    const out = [];
    (c.masks || []).forEach((m, i) => {
      const key = `mask.${m.id}.points`;
      out.push({ id: m.id, key, color: MASK_COLORS[i % MASK_COLORS.length], closed: true, on: m.on !== false, pts: evalProp(c, key, mp.lt, m.points) || [],
        to: (p) => mp.to(p.x, p.y), from: (x, y) => { const [u, v] = mp.from(x, y); return { x: r5(u), y: r5(v) }; }, setBase: (v) => { m.points = v; } });
    });
    if (c.type === 'shape' && c.shape?.kind === 'path') {
      const z = E.engine.layerSize(c, mp.lt); const key = 'shape.points';
      out.push({ id: 'shape', key, color: '#4fd1ff', closed: c.shape.closed !== false, on: true, pts: evalProp(c, key, mp.lt, c.shape.points) || [],
        to: (p) => mp.to(p.x / z.sw + 0.5, p.y / z.sh + 0.5), from: (x, y) => { const [u, v] = mp.from(x, y); return { x: Math.round((u - 0.5) * z.sw * 10) / 10, y: Math.round((v - 0.5) * z.sh * 10) / 10 }; }, setBase: (v) => { c.shape.points = v; } });
    }
    return out;
  }
  const writePts = (c, P, pts) => { if (hasKeyframes(c, P.key)) setKeyframe(c, P.key, localOf(E, c), pts); else P.setBase(pts); };
  const tolerance = () => { const a = E.toSeq({ clientX: 0, clientY: 0 }), b = E.toSeq({ clientX: 10, clientY: 0 }); return Math.abs(b.x - a.x); };
  function hit(c, p) {
    const tol = tolerance();
    for (const P of paths(c)) {
      if (sel?.id === P.id) { const q = P.pts[sel.i]; if (q) for (const hd of ['i', 'o']) { if (!(q[hd + 'x'] || q[hd + 'y'])) continue; const [sx, sy] = P.to({ x: q.x + q[hd + 'x'], y: q.y + q[hd + 'y'] }); if (Math.hypot(sx - p.x, sy - p.y) < tol) return { P, i: sel.i, part: hd }; } }
      for (let i = 0; i < P.pts.length; i++) { const [sx, sy] = P.to(P.pts[i]); if (Math.hypot(sx - p.x, sy - p.y) < tol) return { P, i, part: 'p' }; }
    }
    return null;
  }
  function toggleSmooth(c, P, i) {
    const pts = JSON.parse(JSON.stringify(P.pts)); const q = pts[i]; const n = pts.length;
    if (q.ix || q.iy || q.ox || q.oy) Object.assign(q, { ix: 0, iy: 0, ox: 0, oy: 0 });
    else {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n]; const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
      const la = Math.hypot(q.x - a.x, q.y - a.y) / 3, lb = Math.hypot(b.x - q.x, b.y - q.y) / 3;
      Object.assign(q, { ix: r5((-dx / L) * la), iy: r5((-dy / L) * la), ox: r5((dx / L) * lb), oy: r5((dy / L) * lb) });
    }
    E.edit(q.ix || q.ox ? 'Round point' : 'Sharpen point', () => writePts(c, P, pts));
  }
  /** Select mode: drag mask points and handles (returns true when the press was on one). */
  function pointerSelect(e, p) {
    const c = E.primary(); if (!c || !(c.masks?.length || c.shape?.kind === 'path')) { sel = null; return false; }
    const hh = hit(c, p);
    if (!hh) { if (sel) { sel = null; E.redrawOverlay(); } return false; }
    const t = performance.now(); const dbl = t - lastDown < 350 && sel?.id === hh.P.id && sel.i === hh.i && hh.part === 'p'; lastDown = t;
    sel = { id: hh.P.id, i: hh.i };
    if (dbl) { toggleSmooth(c, hh.P, hh.i); return true; }
    const start = JSON.parse(JSON.stringify(hh.P.pts)); let started = false;
    dragHelper(e, (dx, dy, ev) => {
      const P = paths(c).find((x) => x.id === hh.P.id); if (!P) return;
      if (!started) { E.seqCtx.history.checkpoint(hh.P.id === 'shape' ? 'Reshape' : 'Reshape mask', { merge: false }); started = true; }
      const q = E.toSeq(ev); const pts = JSON.parse(JSON.stringify(start)); const pt = pts[hh.i]; const loc = P.from(q.x, q.y);
      if (hh.part === 'p') { pt.x = loc.x; pt.y = loc.y; }
      else { const k = hh.part, o = k === 'i' ? 'o' : 'i'; pt[k + 'x'] = r5(loc.x - pt.x); pt[k + 'y'] = r5(loc.y - pt.y); if (!ev.altKey) { pt[o + 'x'] = -pt[k + 'x']; pt[o + 'y'] = -pt[k + 'y']; } }
      writePts(c, P, pts); E.engine.requestRender(); E.redrawOverlay();
    }, () => { if (started) E.seqCtx.changed('mask'); });
    E.redrawOverlay(); return true;
  }
  function hoverSelect(p) { const c = E.primary(); if (!c || !(c.masks?.length || c.shape?.kind === 'path')) return null; return hit(c, p) ? 'pointer' : null; }
  function deleteSelectedPoint() {
    const c = E.primary(); if (!c || !sel) return false; const P = paths(c).find((x) => x.id === sel.id); if (!P || P.pts.length <= 3) return false;
    const pts = P.pts.filter((_, i) => i !== sel.i); sel = null; E.edit('Delete point', () => writePts(c, P, pts), { merge: false }); return true;
  }

  /* drawing */
  function drawPaths(x, cv) {
    const c = E.primary(); if (!c) return; const k = cv.width / E.seq.w, d = devicePixelRatio;
    for (const P of paths(c)) {
      if (P.pts.length < 2) continue;
      x.save(); x.strokeStyle = P.color; x.lineWidth = 1.5 * d; x.globalAlpha = P.on ? 1 : 0.45; x.setLineDash([]);
      const S = (q) => { const [a, b] = P.to(q); return [a * k, b * k]; };
      const seg = (a, b) => { const c1 = S({ x: a.x + (a.ox || 0), y: a.y + (a.oy || 0) }), c2 = S({ x: b.x + (b.ix || 0), y: b.y + (b.iy || 0) }), e = S(b); x.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], e[0], e[1]); };
      x.beginPath(); const s0 = S(P.pts[0]); x.moveTo(s0[0], s0[1]);
      for (let i = 1; i < P.pts.length; i++) seg(P.pts[i - 1], P.pts[i]);
      if (P.closed) seg(P.pts[P.pts.length - 1], P.pts[0]);
      x.stroke();
      P.pts.forEach((q, i) => {
        const [sx, sy] = S(q); const isSel = sel?.id === P.id && sel.i === i; const r = (isSel ? 4.5 : 3.5) * d;
        if (isSel) for (const hd of ['i', 'o']) { if (!(q[hd + 'x'] || q[hd + 'y'])) continue; const [hx, hy] = S({ x: q.x + q[hd + 'x'], y: q.y + q[hd + 'y'] }); x.beginPath(); x.moveTo(sx, sy); x.lineTo(hx, hy); x.stroke(); x.beginPath(); x.arc(hx, hy, 3.5 * d, 0, Math.PI * 2); x.fillStyle = '#0b1020'; x.fill(); x.stroke(); }
        x.fillStyle = isSel ? P.color : '#0b1020'; x.fillRect(sx - r, sy - r, r * 2, r * 2); x.strokeRect(sx - r, sy - r, r * 2, r * 2);
      });
      x.restore();
    }
  }
  function hint(x, text) { const d = devicePixelRatio; x.save(); x.font = `600 ${13 * d}px Inter, sans-serif`; const w = x.measureText(text).width; x.fillStyle = 'rgba(8,12,18,.78)'; x.fillRect(8 * d, 8 * d, w + 16 * d, 26 * d); x.fillStyle = '#4fd1ff'; x.textBaseline = 'middle'; x.fillText(text, 16 * d, 21 * d); x.restore(); }
  function drawTool(x, cv) {
    if (!mode) return; const k = cv.width / E.seq.w, d = devicePixelRatio;
    drawPaths(x, cv);
    if (box) {
      const x0 = Math.min(box.x0, box.x1) * k, y0 = Math.min(box.y0, box.y1) * k, w = Math.abs(box.x1 - box.x0) * k, hh = Math.abs(box.y1 - box.y0) * k;
      x.save(); x.strokeStyle = '#4fd1ff'; x.lineWidth = 1.5 * d; x.setLineDash([6 * d, 4 * d]); x.beginPath();
      if (mode.shape === 'ellipse') x.ellipse(x0 + w / 2, y0 + hh / 2, w / 2, hh / 2, 0, 0, Math.PI * 2);
      else if (mode.shape === 'line') { x.moveTo(box.x0 * k, box.y0 * k); x.lineTo(box.x1 * k, box.y1 * k); }
      else x.rect(x0, y0, w, hh);
      x.stroke(); x.restore();
    }
    if (pen) {
      const pts = pen.pts; const S = (q) => [q.x * k, q.y * k];
      x.save(); x.strokeStyle = '#4fd1ff'; x.lineWidth = 1.5 * d;
      if (pts.length) {
        x.beginPath(); x.moveTo(...S(pts[0]));
        for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i]; x.bezierCurveTo(...S({ x: a.x + a.ox, y: a.y + a.oy }), ...S({ x: b.x + b.ix, y: b.y + b.iy }), ...S(b)); }
        if (pen.hover) { const a = pts[pts.length - 1]; x.setLineDash([5 * d, 4 * d]); x.bezierCurveTo(...S({ x: a.x + a.ox, y: a.y + a.oy }), ...S(pen.hover), ...S(pen.hover)); }
        x.stroke(); x.setLineDash([]);
        pts.forEach((q, i) => {
          const [sx, sy] = S(q); const closable = i === 0 && pts.length >= 3 && pen.hover && Math.hypot(pen.hover.x - q.x, pen.hover.y - q.y) < tolerance();
          if (q.ox || q.oy) { const [hx, hy] = S({ x: q.x + q.ox, y: q.y + q.oy }), [ix, iy] = S({ x: q.x + q.ix, y: q.y + q.iy }); x.beginPath(); x.moveTo(ix, iy); x.lineTo(hx, hy); x.stroke(); for (const [a, b] of [[hx, hy], [ix, iy]]) { x.beginPath(); x.arc(a, b, 3 * d, 0, Math.PI * 2); x.fillStyle = '#0b1020'; x.fill(); x.stroke(); } }
          const r = (closable ? 6 : 3.5) * d; x.fillStyle = closable ? '#4fd1ff' : '#0b1020'; x.fillRect(sx - r, sy - r, r * 2, r * 2); x.strokeRect(sx - r, sy - r, r * 2, r * 2);
        });
      }
      x.restore();
    }
    const what = mode.kind === 'pen' ? (mode.target === 'mask' ? 'mask' : 'shape') : null;
    hint(x, mode.kind === 'pen' ? `Pen (${what}): click to add points · drag for curves · click the first point to close · Enter to finish · Esc to cancel`
      : mode.kind === 'maskbox' ? 'Drag over the part of the layer to show (an ellipse or box mask) · Esc to cancel'
        : `Drag to draw a ${(SHAPE_KINDS.find((s) => s.id === mode.shape)?.label || 'shape').toLowerCase()} · hold Shift for even sides · click for the usual size · Esc to cancel`);
  }

  /* tools */
  function start(m) {
    if ((m.kind === 'maskbox' || (m.kind === 'pen' && m.target === 'mask'))) { const c = E.primary(); if (!visible(c)) { toast('Select a clip under the playhead first, then draw its mask.', { kind: 'warn' }); return; } }
    mode = m; box = null; sel = null; pen = m.kind === 'pen' ? { pts: [], hover: null } : null; E.setTool('draw');
  }
  function finish() { mode = null; box = null; pen = null; if (E.tool === 'draw') E.setTool('select'); else E.redrawOverlay(); }
  function addMask(c, ptsSeq) {
    const mp = mapper(c); if (!mp) return;
    const f = (x, y) => mp.from(x, y);
    const pts = ptsSeq.map((q) => { const [ax, ay] = f(q.x, q.y), [ix, iy] = f(q.x + (q.ix || 0), q.y + (q.iy || 0)), [ox, oy] = f(q.x + (q.ox || 0), q.y + (q.oy || 0)); return { x: r5(ax), y: r5(ay), ix: r5(ix - ax), iy: r5(iy - ay), ox: r5(ox - ax), oy: r5(oy - ay) }; });
    E.edit('Add mask', () => { c.masks ||= []; c.masks.push({ id: uid('mk'), name: 'Mask ' + (c.masks.length + 1), mode: 'add', points: pts, feather: 0, expand: 0, opacity: 1, on: true }); }, { merge: false });
  }
  function finishBox(ev) {
    const b = box; box = null; if (!b) return finish();
    const small = Math.abs(b.x1 - b.x0) < 8 && Math.abs(b.y1 - b.y0) < 8; const W = E.seq.w, H = E.seq.h;
    if (mode.kind === 'shape') {
      const cx = small ? b.x0 : (b.x0 + b.x1) / 2, cy = small ? b.y0 : (b.y0 + b.y1) / 2; const props = { x: cx - W / 2, y: cy - H / 2 };
      if (!small) {
        if (mode.shape === 'line') { props.shape = { w: Math.round(Math.hypot(b.x1 - b.x0, b.y1 - b.y0)) }; props.rotation = Math.round((Math.atan2(b.y1 - b.y0, b.x1 - b.x0) * 1800) / Math.PI) / 10; }
        else props.shape = { w: Math.max(4, Math.round(Math.abs(b.x1 - b.x0))), h: Math.max(4, Math.round(Math.abs(b.y1 - b.y0))) };
      }
      addShape(E, mode.shape, props);
    } else if (mode.kind === 'maskbox') {
      const c = E.primary(); if (!visible(c)) return finish();
      let bb = b; if (small) { const L = E.layerGeom?.(c); const s = L ? Math.min(L.w, L.h) * 0.3 : H * 0.3; bb = { x0: b.x0 - s, y0: b.y0 - s, x1: b.x0 + s, y1: b.y0 + s }; }
      const pts = maskShape(mode.shape, { x0: Math.min(bb.x0, bb.x1), y0: Math.min(bb.y0, bb.y1), x1: Math.max(bb.x0, bb.x1), y1: Math.max(bb.y0, bb.y1) });
      addMask(c, pts);
    }
    finish();
  }
  function finishPen(closed) {
    const pts = pen?.pts || [];
    if (mode.target === 'mask') {
      if (pts.length < 3) { toast('A mask needs at least 3 points.'); return; }
      addMask(E.primary(), pts);
    } else {
      if (pts.length < 2) { toast('Add at least 2 points.'); return; }
      const close = closed && pts.length > 2;
      const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const rel = pts.map((q) => ({ x: Math.round((q.x - cx) * 10) / 10, y: Math.round((q.y - cy) * 10) / 10, ix: Math.round(q.ix * 10) / 10, iy: Math.round(q.iy * 10) / 10, ox: Math.round(q.ox * 10) / 10, oy: Math.round(q.oy * 10) / 10 }));
      addShape(E, 'path', { name: 'Drawn shape', x: cx - E.seq.w / 2, y: cy - E.seq.h / 2, shape: { points: rel, closed: close, fillOn: close, strokeOn: !close, strokeWidth: Math.round(10 * E.seq.h / 1080) } });
    }
    finish();
  }
  function pointer(e, p) {
    if (!mode) return;
    if (mode.kind === 'pen') {
      const pts = pen.pts;
      if (pts.length >= 3 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) < tolerance()) { finishPen(true); return; }
      const q = { x: p.x, y: p.y, ix: 0, iy: 0, ox: 0, oy: 0 }; pts.push(q); E.redrawOverlay();
      dragHelper(e, (dx, dy, ev) => { const m = E.toSeq(ev); q.ox = m.x - q.x; q.oy = m.y - q.y; q.ix = -q.ox; q.iy = -q.oy; E.redrawOverlay(); }, () => E.redrawOverlay());
      return;
    }
    box = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
    dragHelper(e, (dx, dy, ev) => {
      const q = E.toSeq(ev); box.x1 = q.x; box.y1 = q.y;
      if (ev.shiftKey && mode.shape !== 'line') { const s = Math.max(Math.abs(q.x - box.x0), Math.abs(q.y - box.y0)); box.x1 = box.x0 + Math.sign(q.x - box.x0 || 1) * s; box.y1 = box.y0 + Math.sign(q.y - box.y0 || 1) * s; }
      E.redrawOverlay();
    }, (ev) => finishBox(ev));
  }
  function hover(p) { if (pen) { pen.hover = p; E.redrawOverlay(); } }
  function context(e) {
    if (mode?.kind === 'pen') contextMenu(e, [
      { label: mode.target === 'mask' ? 'Finish the mask' : 'Finish as a closed shape', disabled: (pen?.pts.length || 0) < 3, onClick: () => finishPen(true) },
      mode.target === 'shape' ? { label: 'Finish as an open line', disabled: (pen?.pts.length || 0) < 2, onClick: () => finishPen(false) } : null,
      { label: 'Remove the last point', disabled: !pen?.pts.length, onClick: () => { pen.pts.pop(); E.redrawOverlay(); } },
      '-', { label: 'Cancel', onClick: finish },
    ].filter(Boolean));
    else finish();
  }
  function key(e) {
    if (E.tool === 'draw' && mode) {
      if (e.key === 'Escape') { finish(); return true; }
      if (e.key === 'Enter' && mode.kind === 'pen') { finishPen(mode.target === 'mask'); return true; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && pen) { pen.pts.pop(); E.redrawOverlay(); return true; }
      return false;
    }
    if ((e.key === 'Backspace' || e.key === 'Delete') && sel) return deleteSelectedPoint();
    if (e.key === 'Escape' && sel) { sel = null; E.redrawOverlay(); return true; }
    return false;
  }
  return {
    start, finish, pointer, pointerSelect, hoverSelect, hover, context, key, drawTool, drawUnder: drawPaths,
    get active() { return !!mode; }, reset: () => { mode = null; box = null; pen = null; },
  };
}
