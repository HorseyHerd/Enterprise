// Inspector sections shared by Enterprise Video and Enterprise Effects.
import { h, clear, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, slider, select, toggle, segmented, colorInput, section, field, textArea, num, toast } from '../../core/ui.js';
import { ADJ, PRESETS, presetParams, defaultAdjust } from '../../vision/adjust.js';
import { TEXT_STYLES, TEXT_ANIMATORS } from './engine.js';
import { evalProp, setKeyframe, removeKeyframe, hasKeyframes, DUCK, duckName, probeMedia } from './sequence.js';
import { evenOutLoudness } from './mixer.js';
import { RATES, rateLabel, canDropFrame, dropFrame, seqTimecode, sameRate } from './rates.js';
import { followVideo } from './sound-sync.js';

const TYPE_ICON = { video: 'film', image: 'image', audio: 'music', text: 'type', color: 'square', particles: 'sparkles', adjustment: 'sliders-horizontal', shape: 'shapes' };

export function inspectorHeader(E, c) {
  const name = c.name || (c.type === 'text' ? 'Text' : c.type);
  return h('div.ed-insp-head', icon(TYPE_ICON[c.type] || 'film', 16), h('span.grow', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, name), h('span.small.muted', { title: 'Length (timecode)' }, seqTimecode(E.seq, c.dur)), iconBtn('trash-2', 'Delete clip', () => E.deleteSelected(false), { size: 'sm' }));
}

/** A slider bound to a clip property, with optional keyframe toggle (Effects). */
export function propSlider(E, c, path, label, { min, max, step = 1, base, set, unit = '', keyframes = false, format, reset }) {
  const local = () => clamp(E.engine.time - c.start, 0, c.dur);
  const cur = () => evalProp(c, path, local(), base());
  const s = slider({ label, min, max, step, value: cur(), unit, format, reset: reset ?? (path.endsWith('scale') || path.endsWith('opacity') ? 1 : 0),
    onInput: (v) => {
      E.edit('Change ' + label, () => { if (hasKeyframes(c, path)) setKeyframe(c, path, local(), v); else set(v); }, { merge: true });
    } });
  if (!keyframes) return s.el;
  const kfOn = () => (c.keyframes?.[path] || []).some((k) => Math.abs(k.t - local()) < 1 / 60);
  const btn = h('button', { type: 'button', class: 'ed-kf-btn' + (hasKeyframes(c, path) ? (kfOn() ? ' on' : '') : ''), dataset: { tip: hasKeyframes(c, path) ? 'Add/remove keyframe at playhead' : 'Animate: add a keyframe at the playhead' }, onclick: () => {
    E.edit('Keyframe', () => { if (kfOn()) removeKeyframe(c, path, local()); else setKeyframe(c, path, local(), cur()); });
  } }, icon('key-frame', 13));
  if (hasKeyframes(c, path)) btn.style.color = kfOn() ? '#ffd84d' : '#c9a227';
  return h('div.ed-kf-row', h('div.grow', s.el), btn);
}

export function textSection(E, c) {
  const t = c.text || (c.text = {});
  const upd = (fn, label = 'Edit text') => E.edit(label, () => fn(t), { merge: true });
  const ta = textArea({ value: t.content || '', rows: 3, cls: 'ed-text-input', placeholder: 'Type your text', onInput: (v) => upd((x) => { x.content = v; }) });
  const fonts = ['Inter', 'Georgia', 'Times New Roman', 'Impact', 'Arial Black', 'Courier New', 'Trebuchet MS', 'Verdana', 'Comic Sans MS'];
  return section('Text', [
    ta,
    h('div.ed-cards', { style: 'padding:0' }, TEXT_STYLES.map((st) => h('button.ed-card', { type: 'button', onclick: () => upd((x) => { const content = x.content; Object.keys(x).forEach((k) => delete x[k]); Object.assign(x, st.text, { content }); }, 'Text style') }, h('div.ed-card-thumb', { style: { color: st.text.color, fontFamily: st.text.font, fontWeight: st.text.weight, background: st.text.bg ? st.text.bgColor : '#0b0d12', fontStyle: st.text.italic ? 'italic' : 'normal' } }, 'Aa'), h('span', st.name)))),
    field('Font', select({ options: fonts, value: t.font || 'Inter', onChange: (v) => upd((x) => { x.font = v; }) })),
    h('div.row', field('Size', num({ value: t.size || 96, min: 8, max: 600, onChange: (v) => upd((x) => { x.size = v; }) })), colorInput({ value: t.color || '#ffffff', onInput: (v) => upd((x) => { x.color = v; }) })),
    field('Weight', segmented({ options: [{ value: '400', label: 'Regular' }, { value: '700', label: 'Bold' }, { value: '900', label: 'Black' }], value: String(t.weight || 700), onChange: (v) => upd((x) => { x.weight = +v; }) })),
    field('Align', segmented({ options: [{ value: 'left', icon: 'align-left' }, { value: 'center', icon: 'align-center' }, { value: 'right', icon: 'align-right' }], value: t.align || 'center', onChange: (v) => upd((x) => { x.align = v; x.x = v === 'center' ? 0.5 : v === 'right' ? 0.93 : 0.07; }) })),
    slider({ label: 'Vertical position', min: 0, max: 100, value: Math.round((t.y ?? 0.5) * 100), unit: '%', onInput: (v) => upd((x) => { x.y = v / 100; }) }).el,
    h('div.row.wrap', toggle({ label: 'Shadow', value: !!t.shadow, onChange: (v) => upd((x) => { x.shadow = v; }) }), toggle({ label: 'Outline', value: !!t.stroke, onChange: (v) => upd((x) => { x.stroke = v; }) }), toggle({ label: 'Glow', value: !!t.glow, onChange: (v) => upd((x) => { x.glow = v; x.glowColor = x.color; }) }), toggle({ label: 'Box', value: !!t.bg, onChange: (v) => upd((x) => { x.bg = v; x.bgColor ||= '#111827'; x.bgOpacity ??= 0.85; }) }), toggle({ label: 'UPPERCASE', value: !!t.upper, onChange: (v) => upd((x) => { x.upper = v; }) })),
    t.bg ? field('Box color', colorInput({ value: t.bgColor || '#111827', onInput: (v) => upd((x) => { x.bgColor = v; }) })) : null,
    field('Animate in', select({ options: [['none', 'None'], ['fade', 'Fade'], ['pop', 'Pop'], ['slide-up', 'Slide up'], ['slide-left', 'Slide in'], ['zoom', 'Zoom'], ['spin', 'Spin'], ['typewriter', 'Typewriter']].map(([value, label]) => ({ value, label })), value: t.anim === 'typewriter' ? 'typewriter' : c.anim?.in || 'none', onChange: (v) => E.edit('Animation', () => { if (v === 'typewriter') { t.anim = 'typewriter'; c.anim = { ...(c.anim || {}), in: 'none' }; } else { t.anim = null; c.anim = { ...(c.anim || {}), in: v }; } }) })),
    field('Animate out', select({ options: [['none', 'None'], ['fade', 'Fade'], ['zoom', 'Zoom'], ['slide-up', 'Slide']].map(([value, label]) => ({ value, label })), value: c.anim?.out || 'none', onChange: (v) => E.edit('Animation', () => { c.anim = { ...(c.anim || {}), out: v }; }) })),
    lettersControls(E, c, t),
  ]);
}
/** Letter-by-letter animation: each letter, word or line moves in one after another. */
function lettersControls(E, c, t) {
  const a = t.animator || { type: 'none' }; const on = a.type && a.type !== 'none';
  const set = (fn, label = 'Letter animation') => E.edit(label, () => { t.animator = { by: 'char', speed: 0.5, stagger: 0.05, order: 'forward', ...(t.animator || {}) }; fn(t.animator); }, { merge: true });
  const loops = a.type === 'wave' || a.type === 'jitter';
  return h('div.stack', { style: 'gap:6px;margin-top:4px' },
    field('Animate letters', select({ options: TEXT_ANIMATORS.map(([value, label]) => ({ value, label })), value: a.type || 'none', title: 'Letters, words or lines appear one after another', onChange: (v) => E.edit('Letter animation', () => { t.animator = v === 'none' ? null : { by: 'char', speed: 0.5, stagger: 0.05, order: 'forward', ...(t.animator || {}), type: v }; }) })),
    on ? field('One by one', segmented({ options: [{ value: 'char', label: 'Letter' }, { value: 'word', label: 'Word' }, { value: 'line', label: 'Line' }], value: a.by || 'char', onChange: (v) => set((x) => { x.by = v; }) })) : null,
    on && !loops ? slider({ label: 'Each takes', min: 0.05, max: 2, step: 0.05, value: a.speed ?? 0.5, unit: ' s', onInput: (v) => set((x) => { x.speed = v; }) }).el : null,
    on ? slider({ label: loops ? 'Offset between' : 'Delay between', min: 0, max: 0.4, step: 0.01, value: a.stagger ?? 0.05, unit: ' s', onInput: (v) => set((x) => { x.stagger = v; }) }).el : null,
    on && !loops ? field('Order', select({ options: [['forward', 'First to last'], ['backward', 'Last to first'], ['center', 'From the middle'], ['random', 'Random']].map(([value, label]) => ({ value, label })), value: a.order || 'forward', onChange: (v) => set((x) => { x.order = v; }) })) : null,
    on && !loops ? toggle({ label: 'Animate out at the end too', value: !!a.out, onChange: (v) => set((x) => { x.out = v; }) }) : null,
  );
}

export function transformSection(E, c, { keyframes = false } = {}) {
  c.transform ||= { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
  const T = c.transform; const S = E.seq;
  const P = (path, label, opts) => propSlider(E, c, path, label, { ...opts, keyframes, base: () => T[path.split('.')[1]] ?? (path.endsWith('scale') || path.endsWith('opacity') ? 1 : 0), set: (v) => { T[path.split('.')[1]] = v; } });
  return section('Transform', [
    P('transform.x', 'Position X', { min: -S.w, max: S.w, unit: 'px' }),
    P('transform.y', 'Position Y', { min: -S.h, max: S.h, unit: 'px' }),
    P('transform.scale', 'Scale', { min: 0.05, max: 4, step: 0.01, format: (v) => Math.round(v * 100) + '%' }),
    P('transform.rotation', 'Rotation', { min: -180, max: 180, unit: '°' }),
    P('transform.opacity', 'Opacity', { min: 0, max: 1, step: 0.01, format: (v) => Math.round(v * 100) + '%' }),
    c.type !== 'text' && c.type !== 'shape' ? field('Fit', segmented({ options: [{ value: 'contain', label: 'Fit' }, { value: 'cover', label: 'Fill' }, { value: 'fill', label: 'Stretch' }], value: c.fit || 'contain', onChange: (v) => E.edit('Fit', () => { c.fit = v; }) })) : null,
    c.type === 'video' || c.type === 'image' ? h('div.row.wrap', button({ label: 'Flip', icon: 'flip-horizontal-2', size: 'sm', onClick: () => E.edit('Flip', () => { T.flipH = !T.flipH; }) }), button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => E.edit('Reset transform', () => { c.transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }; for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('transform.')) delete c.keyframes[k]; }) })) : null,
    h('div.small.muted', 'Tip: on the preview, drag the clip to move it, drag a corner to resize it, and drag the round handle to rotate it (hold Shift to snap).'),
  ], { open: c.type !== 'audio' });
}

export function cropSection(E, c) {
  c.crop ||= { l: 0, r: 0, t: 0, b: 0 };
  return section('Crop', ['l', 'r', 't', 'b'].map((k) => slider({ label: { l: 'Left', r: 'Right', t: 'Top', b: 'Bottom' }[k], min: 0, max: 45, value: c.crop[k] || 0, unit: '%', onInput: (v) => E.edit('Crop', () => { c.crop[k] = v; }, { merge: true }) }).el), { open: false });
}

export function colorSection(E, c, { onAuto } = {}) {
  c.color ||= defaultAdjust();
  const g = c.color;
  const presets = h('div.preset-grid', { style: 'grid-template-columns:repeat(3,minmax(0,1fr))' }, PRESETS.filter((p) => !p.auto).map((p) => h('button.preset', { type: 'button', onclick: () => E.edit('Look: ' + p.name, () => { c.color = presetParams(p); c.colorPreset = p.id; }) }, h('div.preset-thumb', { style: { background: presetSwatch(p) } }), h('span', p.name))));
  const keys = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation', 'hue', 'fade', 'vignette', 'grain', 'clarity', 'sharpen'];
  const sliders = keys.map((k) => { const a = ADJ.find((x) => x.id === k); return slider({ label: a.label, min: a.min, max: a.max, step: a.step || 1, value: g[k] || 0, onInput: (v) => E.edit('Color: ' + a.label, () => { c.color[k] = v; c.colorPreset = null; }, { merge: true }) }).el; });
  return section('Color', [
    h('div.row', button({ label: 'Auto color', icon: 'sparkles', size: 'sm', onClick: onAuto }), h('div.spacer'), button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => E.edit('Reset color', () => { c.color = defaultAdjust(); c.colorPreset = null; }) })),
    presets, ...sliders,
    section('Split toning', [
      slider({ label: 'Shadow tint hue', min: 0, max: 360, value: g.shadowTint ?? 210, onInput: (v) => E.edit('Split tone', () => { c.color.shadowTint = v; }, { merge: true }) }).el,
      slider({ label: 'Shadow tint', min: 0, max: 100, value: g.shadowAmt || 0, onInput: (v) => E.edit('Split tone', () => { c.color.shadowAmt = v; }, { merge: true }) }).el,
      slider({ label: 'Highlight tint hue', min: 0, max: 360, value: g.highlightTint ?? 35, onInput: (v) => E.edit('Split tone', () => { c.color.highlightTint = v; }, { merge: true }) }).el,
      slider({ label: 'Highlight tint', min: 0, max: 100, value: g.highlightAmt || 0, onInput: (v) => E.edit('Split tone', () => { c.color.highlightAmt = v; }, { merge: true }) }).el,
    ], { open: false }),
  ], { open: true });
}
function presetSwatch(p) {
  const q = presetParams(p); const t = q.temperature || 0; const sat = (q.saturation || 0) + (q.vibrance || 0);
  const base = sat <= -90 ? 'linear-gradient(135deg,#222,#bbb)' : `linear-gradient(135deg, hsl(${200 - t},${Math.max(5, 45 + sat / 2)}%,${30 + (q.exposure || 0) * 10}%), hsl(${30 + t / 2},${Math.max(5, 60 + sat / 2)}%,${55 + (q.exposure || 0) * 10}%))`;
  return base;
}

export function audioSection(E, c) {
  return section('Audio', [
    slider({ label: 'Volume', min: 0, max: 200, value: Math.round((c.volume ?? 1) * 100), unit: '%', onInput: (v) => E.edit('Volume', () => { c.volume = v / 100; }, { merge: true }) }).el,
    slider({ label: 'Fade in', min: 0, max: 5, step: 0.1, value: c.fadeIn || 0, unit: 's', onInput: (v) => E.edit('Fade in', () => { c.fadeIn = v; }, { merge: true }) }).el,
    slider({ label: 'Fade out', min: 0, max: 5, step: 0.1, value: c.fadeOut || 0, unit: 's', onInput: (v) => E.edit('Fade out', () => { c.fadeOut = v; }, { merge: true }) }).el,
    toggle({ label: 'Mute this clip', value: !!c.muted, onChange: (v) => E.edit('Mute', () => { c.muted = v; }) }),
    h('div.row', button({ label: 'Normalize loudness', icon: 'circle-gauge', size: 'sm', onClick: () => evenOutLoudness(E, [c]) }), h('div.small.muted', '−16 LUFS')),
    c.type === 'audio' ? field('Video’s sound while this plays', segmented({ options: [{ value: 'keep', label: 'Keep' }, { value: 'lower', label: 'Quieter' }, { value: 'mute', label: 'Mute' }], value: duckName(c.duck), onChange: (v) => E.edit('Video sound under this clip', () => { if (DUCK[v] == null) delete c.duck; else c.duck = DUCK[v]; }) }), { inline: false, hint: 'For voiceovers: turns the video’s own sound down only while this clip plays.' }) : null,
  ], { open: c.type === 'audio' });
}

/** A video clip's own frame rate. When it differs from the project's, some frames repeat or are skipped; one click
 * plays every frame instead (24 on 23.976: 99.9% speed; 120 on 24: slow motion at 20%). */
export function clipRateNote(E, c) {
  const a = c.type === 'video' && c.assetId ? E.ctx.project.assets.get(c.assetId) : null; if (!a) return null;
  const box = h('div.ed-rate-note');
  probeMedia(E.ctx.project, a).then((info) => {
    const cf = info?.fps, pf = E.seq.fps || 30; if (!cf) return;
    const every = pf / cf, sp = c.speed || 1;
    if (sameRate(cf, pf)) return; // the usual case: nothing to say
    if (Math.abs(sp / every - 1) < 1e-4) { box.append(h('div.small.muted', `Shot at ${rateLabel(cf)} fps; every frame plays at the project’s ${rateLabel(pf)} fps (${(every * 100).toFixed(every > 0.98 && every < 1.02 ? 1 : 0)}% speed).`)); return; }
    const pct = (every * 100).toFixed(every > 0.98 && every < 1.02 ? 1 : 0);
    box.append(h('div.small.muted', `Shot at ${rateLabel(cf)} fps; the project is ${rateLabel(pf)} fps, so ${cf > pf ? 'some frames are skipped' : 'some frames show twice'} at this speed.`),
      button({ label: every < 0.75 ? `Slow motion: play every frame (${pct}% speed)` : `Play every frame (${pct}% speed)`, icon: 'film', size: 'sm', onClick: () => conformClip(E, c, every) }));
  });
  return box;
}
/** Plays every frame of video clip c, one per project frame (speed = project rate / clip rate), keeping the part of
 * the file it shows; it stops short of the next clip on its track, and its synced sound follows. */
export function conformClip(E, c, sp) {
  E.edit('Play every frame', (sq) => {
    const src = c.dur * (c.speed || 1); c.speed = Math.round(sp * 1e9) / 1e9; let dur = src / c.speed;
    const next = sq.clips.filter((x) => x.track === c.track && x !== c && x.start >= c.start + 1e-6).sort((x, y) => x.start - y.start)[0];
    if (next) dur = Math.min(dur, next.start - c.start);
    c.dur = Math.max(0.05, dur); followVideo(sq, c);
  });
}

export function speedSection(E, c) {
  const set = (sp) => E.edit('Speed', (sq) => { const src = c.dur * (c.speed || 1); c.speed = sp; c.dur = src / sp; followVideo(sq, c); });
  return section('Speed', [segmented({ options: [0.25, 0.5, 1, 1.5, 2, 4].map((v) => ({ value: String(v), label: v + '×' })), value: String(c.speed || 1), onChange: (v) => set(+v) })], { open: false });
}

export function transitionSection(E, c) {
  const types = [['none', 'None'], ['fade', 'Fade'], ['dissolve', 'Dissolve'], ['dip', 'Dip to black'], ['wipe-right', 'Wipe right'], ['wipe-left', 'Wipe left'], ['wipe-up', 'Wipe up'], ['slide-left', 'Slide left'], ['slide-right', 'Slide right'], ['zoom', 'Zoom in'], ['circle', 'Circle reveal'], ['pixel', 'Pixel dissolve']];
  const tr = c.transitionIn;
  return section('Transition in', [
    field('Type', select({ options: types.map(([value, label]) => ({ value, label })), value: tr?.type || 'none', onChange: (v) => E.edit('Transition', () => { c.transitionIn = v === 'none' ? null : { type: v, dur: tr?.dur || 0.6 }; }) })),
    tr ? slider({ label: 'Duration', min: 0.1, max: 3, step: 0.05, value: tr.dur, unit: 's', onInput: (v) => E.edit('Transition length', () => { c.transitionIn.dur = v; }, { merge: true }) }).el : null,
    h('div.small.muted', 'Plays as this clip starts. Put clips next to each other on the same track for a crossover.'),
  ], { open: false });
}

export function elementSection(E, c) {
  if (c.type === 'color') {
    c.fill ||= { type: 'solid', color: '#111827' };
    return section('Background', [segmented({ options: [{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }], value: c.fill.type, onChange: (v) => E.edit('Fill', () => { c.fill.type = v; }) }),
      h('div.row', colorInput({ value: c.fill.color || c.fill.from || '#111827', onInput: (v) => E.edit('Fill', () => { c.fill.color = v; c.fill.from = v; }, { merge: true }) }), c.fill.type === 'gradient' ? colorInput({ value: c.fill.to || '#000000', onInput: (v) => E.edit('Fill', () => { c.fill.to = v; }, { merge: true }) }) : null)]);
  }
  if (c.type === 'particles') {
    const p = c.particles ||= { kind: 'snow', amount: 60, speed: 50, size: 50, color: '#ffffff' };
    return section('Particles', [
      field('Kind', select({ options: ['snow', 'rain', 'sparks', 'confetti', 'dust', 'embers', 'bubbles', 'hearts'], value: p.kind, onChange: (v) => E.edit('Particles', () => { p.kind = v; }) })),
      ...['amount', 'speed', 'size'].map((k) => slider({ label: k[0].toUpperCase() + k.slice(1), min: 1, max: 100, value: p[k], onInput: (v) => E.edit('Particles', () => { p[k] = v; }, { merge: true }) }).el),
      field('Color', colorInput({ value: p.color, onInput: (v) => E.edit('Particles', () => { p.color = v; }, { merge: true }) })),
    ]);
  }
  return null;
}

export function projectSettings(E) {
  const s = E.seq;
  const sizes = [['1920x1080', 'Landscape HD 1920×1080'], ['3840x2160', 'Landscape 4K (UHD) 3840×2160'], ['4096x2160', 'Cinema 4K (DCI) 4096×2160'], ['2048x1080', 'Cinema 2K (DCI) 2048×1080'], ['1280x720', 'Landscape 720p'], ['1080x1920', 'Vertical 9:16 (Shorts, Reels, TikTok)'], ['1080x1080', 'Square 1:1'], ['1080x1350', 'Portrait 4:5']];
  return h('div', h('div.ed-insp-head', icon('settings', 16), 'Project settings'),
    h('div.pad.stack',
      field('Size', select({ options: sizes.map(([v, l]) => ({ value: v, label: l })).concat(sizes.some(([v]) => v === `${s.w}x${s.h}`) ? [] : [{ value: `${s.w}x${s.h}`, label: `Custom ${s.w}×${s.h}` }]), value: `${s.w}x${s.h}`, onChange: (v) => { const [w, hh] = v.split('x').map(Number); E.edit('Project size', () => { s.w = w; s.h = hh; }); E.engine.applySize(); E.refresh(); } }), { inline: false }),
      field('Frame rate', select({ options: RATES.map((r) => ({ value: r.label, label: `${r.label} fps · ${r.hint}` })).concat(RATES.some((r) => r.label === rateLabel(s.fps)) ? [] : [{ value: rateLabel(s.fps), label: `${rateLabel(s.fps)} fps` }]),
        value: rateLabel(s.fps), onChange: (v) => E.edit('Frame rate', () => { s.fps = RATES.find((r) => r.label === v)?.fps ?? s.fps; }) })),
      canDropFrame(s.fps) ? field('Timecode', segmented({ options: [{ value: 'df', label: 'Drop-frame' }, { value: 'ndf', label: 'Non-drop' }], value: dropFrame(s) ? 'df' : 'ndf', onChange: (v) => E.edit('Timecode', () => { s.dropFrame = v === 'df'; }) }),
        { hint: 'Drop-frame timecode skips frame numbers (never frames) so it keeps pace with the clock. Shown with ; before the frames.' }) : null,
      field('Background', colorInput({ value: s.background || '#000000', onInput: (v) => E.edit('Background', () => { s.background = v; }, { merge: true }) })),
      h('div.small.muted', E.engine?.comp?.depth === 16 ? 'Color: worked in 16-bit floating point, so grades and effects do not band, then dithered for the 8-bit screen and video file.' : 'Color: worked in 8 bits (this device’s graphics cannot do 16-bit).'),
      h('div.small.muted', 'Select a clip on the timeline to edit it.')));
}
