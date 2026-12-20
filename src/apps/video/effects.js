// Enterprise Effects: green screen, AI effects, particles, stylized looks and keyframe animation.
// Opens the same timeline as Enterprise Video.
import { h, clear, uid, fmtTime, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, tabs, textInput, toggle, select, colorInput, section, emptyState, toast, sep, slider } from '../../core/ui.js';
import { createEditor } from './editor.js';
import { EFFECTS, EFFECT_CATEGORIES, EFFECT_PRESETS, effectById, defaultParams } from './effects-lib.js';
import { inspectorHeader, transformSection, propSlider, colorSection, elementSection } from './panels.js';
import { trackSubject, autoColor } from './ai-video.js';
import { placeMatrix } from './compositor.js';
import { exportDialog } from './export.js';
import { engineMenu, engineLabel } from '../../vision/aiselect.js';
import { clipEnd, hasKeyframes, evalProp } from './sequence.js';

export default async function create(ctx) {
  const ed = await createEditor(ctx, 'effects');
  const { E } = ed; const { shell } = ctx;
  let search = '';

  /* ---------- Toolbar ---------- */
  const aiSelBtn = button({ icon: 'ai-select', label: 'AI Select', size: 'sm', title: 'Click a person or object in the preview to track it. Right-click to choose the AI.', onClick: () => startAISelect() });
  aiSelBtn.addEventListener('contextmenu', (e) => contextMenu(e, engineMenu(() => toast('AI Select will use ' + engineLabel()))));
  ed.toolbar.append(
    iconBtn('undo-2', 'Undo (Ctrl+Z)', () => ed.undo()), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => ed.redo()), sep(),
    button({ icon: 'mouse-pointer-2', label: 'Select', size: 'sm', onClick: () => E.setTool('select') }), aiSelBtn,
    button({ icon: 'droplet', label: 'Green screen', size: 'sm', title: 'Detect the screen color and remove it', onClick: () => greenScreen() }),
    button({ icon: 'palette', label: 'Presets', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, EFFECT_PRESETS.map((p) => ({ label: p.name, icon: 'wand-sparkles', onClick: () => applyPreset(p) }))) }),
    button({ icon: 'sparkles', label: 'Particles', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, ['snow', 'rain', 'sparks', 'confetti', 'dust', 'embers', 'bubbles', 'hearts'].map((k) => ({ label: k[0].toUpperCase() + k.slice(1), onClick: () => E.addGenerated('particles', { particles: { kind: k, amount: 60, speed: 50, size: 50, color: '#ffffff' } }) }))) }),
    h('div.spacer'),
    button({ icon: 'clapperboard', label: 'Video', size: 'sm', title: 'Cut and add titles in Enterprise Video', onClick: () => shell.open('video') }),
    button({ icon: 'download', label: 'Export', variant: 'primary', size: 'sm', onClick: () => exportDialog(E) }));
  aiSelBtn.classList.add('ai-tool-btn');

  /* ---------- Effects browser (left) ---------- */
  let leftTab = 'effects';
  const leftBody = h('div.ed-left-body');
  ed.left.append(tabs({ items: [{ value: 'effects', label: 'Effects' }, { value: 'presets', label: 'Presets' }, { value: 'media', label: 'Media' }], value: leftTab, onChange: (v) => { leftTab = v; renderLeft(); }, cls: 'ed-left-tabs' }), leftBody);
  function renderLeft() {
    clear(leftBody);
    if (leftTab === 'media') { leftBody.append(ed.mediaHost); ed.renderMedia(); return; }
    if (leftTab === 'presets') { leftBody.append(h('div.pad.small.muted', 'One click stacks several effects and a color look on the selected clip.'), h('div.ed-cards', EFFECT_PRESETS.map((p) => h('button.ed-card', { type: 'button', onclick: () => applyPreset(p) }, h('div.ed-card-thumb', { style: { background: presetBg(p.id) } }, icon('wand-sparkles', 20)), h('span', p.name))))); return; }
    const box = h('div.ed-fx-browser');
    const inp = textInput({ placeholder: 'Search effects…', value: search, onInput: (v) => { search = v; fill(); } });
    leftBody.append(h('div.pad', inp), box);
    const fill = () => {
      clear(box); const q = search.toLowerCase();
      for (const cat of EFFECT_CATEGORIES) {
        const list = EFFECTS.filter((f) => f.cat === cat && (!q || f.name.toLowerCase().includes(q))); if (!list.length) continue;
        box.append(h('div.ed-fx-cat', cat === 'AI' ? 'AI (uses AI Select tracking)' : cat));
        for (const f of list) box.append(h('div.list-row', { onclick: () => addEffect(f.id), dataset: { tip: 'Add to the selected clip' } }, icon(f.icon || 'sparkle', 14), h('span.grow', f.name), f.needsMask ? h('span.badge.accent', 'AI') : null));
      }
    };
    fill();
  }
  const presetBg = (id) => ({ cyberpunk: 'linear-gradient(135deg,#3b0764,#ff4fd8 60%,#22d3ee)', dreamy: 'linear-gradient(135deg,#fbcfe8,#fde68a)', 'retro-vhs': 'repeating-linear-gradient(0deg,#1e293b 0 3px,#334155 3px 5px)', horror: 'linear-gradient(135deg,#000,#3f0d12)', 'music-glitch': 'linear-gradient(90deg,#f43f5e,#3b82f6)', 'silent-film': 'linear-gradient(135deg,#d6c7a1,#5c5240)', comic: 'linear-gradient(135deg,#fde047,#ef4444)', 'neon-glow': 'radial-gradient(#7cf7ff,#0f172a 70%)' }[id] || '#222');

  function target() {
    const c = E.primary() || E.seq.clips.find((x) => x.type !== 'audio' && E.engine.time >= x.start && E.engine.time < clipEnd(x));
    if (!c || c.type === 'audio') { toast('Select a video, image or text clip first.', { kind: 'warn' }); return null; }
    return c;
  }
  function addEffect(id) {
    const c = target(); if (!c) return; const fx = effectById(id);
    if (fx.needsMask && !c.mask?.assetId) { toast('AI effects need the subject tracked first. Click AI Select, then click the person in the preview.', { kind: 'warn', ms: 6000 }); }
    E.edit('Add ' + fx.name, () => { (c.effects ||= []).push({ id: uid('fx'), type: id, params: defaultParams(fx), enabled: true }); });
    E.select([c.id]);
  }
  function applyPreset(p) {
    const c = target(); if (!c) return;
    E.edit('Preset: ' + p.name, () => { c.effects = (c.effects || []).concat(p.stack.map(([id, params]) => ({ id: uid('fx'), type: id, params: { ...defaultParams(effectById(id)), ...params }, enabled: true }))); c.color = { ...(c.color || {}), ...(p.grade || {}) }; });
    E.select([c.id]); toast(p.name + ' applied. Tweak any effect on the right.', { kind: 'ok' });
  }

  /* ---------- Green screen helper ---------- */
  async function greenScreen() {
    const c = target(); if (!c) return; if (c.type !== 'video' && c.type !== 'image') return toast('Pick a video or image clip filmed in front of a green or blue screen.');
    // Sample the frame's borders to find the screen color.
    const frame = await E.frameBlob(); const bmp = await createImageBitmap(frame); const cv = new OffscreenCanvas(160, 90); const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, 160, 90);
    const d = x.getImageData(0, 0, 160, 90).data; let r = 0, g = 0, b = 0, n = 0;
    for (let yy = 0; yy < 90; yy++) for (let xx = 0; xx < 160; xx++) { if (xx > 12 && xx < 148 && yy > 8) continue; const i = (yy * 160 + xx) * 4; const R = d[i], G = d[i + 1], B = d[i + 2]; if (G > R * 1.15 && G > B * 1.1 || B > R * 1.2 && B > G * 1.05) { r += R; g += G; b += B; n++; } }
    const key = n ? '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') : '#22c34a';
    E.edit('Green screen', () => { c.effects = (c.effects || []).filter((e) => e.type !== 'chromakey'); c.effects.unshift({ id: uid('fx'), type: 'chromakey', params: { ...defaultParams(effectById('chromakey')), key }, enabled: true }); });
    E.select([c.id]); toast(n ? 'Screen color detected and removed. Put a background on the track below.' : 'Chroma key added. Pick the screen color in the effect.', { kind: 'ok', ms: 5000 });
  }

  /* ---------- AI Select on the preview ---------- */
  function startAISelect() { E.setTool('aiselect'); toast('AI Select: click the person or object in the preview. (' + engineLabel() + ')', { ms: 4000 }); }
  E.onTool = (t) => aiSelBtn.classList.toggle('active', t === 'aiselect');
  E.drawToolOverlay = (x, cv) => { x.fillStyle = 'rgba(79,209,255,.08)'; x.fillRect(0, 0, cv.width, cv.height); x.fillStyle = '#4fd1ff'; x.font = `${14 * devicePixelRatio}px Inter`; x.fillText('Click a person or object to track it', 12 * devicePixelRatio, 24 * devicePixelRatio); };
  E.onPreviewContext = (e) => { if (E.tool === 'aiselect') contextMenu(e, engineMenu(() => toast('AI Select will use ' + engineLabel()))); else { const c = E.primary(); if (c) contextMenu(e, ed.clipMenu(c)); } };
  E.onPreviewPointer = async (e, p) => {
    if (E.tool !== 'aiselect') return;
    const s = E.seq; const t = E.engine.time;
    const c = [...E.seq.clips].reverse().find((x) => x.type === 'video' && t >= x.start && t < clipEnd(x) && hitsClip(x, p));
    if (!c) { toast('Click on a video clip under the playhead.', { kind: 'warn' }); return; }
    const m = E.engine.media.get(c.id); const vw = m?.el.videoWidth || s.w, vh = m?.el.videoHeight || s.h;
    const { inv } = placeMatrix({ sw: vw, sh: vh, transform: c.transform, fit: c.fit || 'contain', crop: c.crop }, s.w, s.h);
    const fu = p.x / s.w, fv = 1 - p.y / s.h; const su = inv[0] * fu + inv[3] * fv + inv[6], sv = inv[1] * fu + inv[4] * fv + inv[7];
    const point = { x: su * vw, y: (1 - sv) * vh };
    E.setTool('select');
    const mask = await trackSubject(E, c, point, { fps: 10 });
    if (mask && !(c.effects || []).some((x) => effectById(x.type)?.needsMask)) { E.select([c.id]); }
  };
  function hitsClip(c, p) { const s = E.seq; const m = E.engine.media.get(c.id); const { rect } = placeMatrix({ sw: m?.el.videoWidth || s.w, sh: m?.el.videoHeight || s.h, transform: c.transform, fit: c.fit || 'contain', crop: c.crop }, s.w, s.h); const cy = s.h - rect.cy; return Math.abs(p.x - rect.cx) <= rect.w / 2 && Math.abs(p.y - cy) <= rect.h / 2; }

  /* ---------- Inspector: effect stack with keyframes ---------- */
  E.renderInspector = (host) => {
    const c = E.primary();
    if (!c) { host.append(h('div.ed-insp-head', icon('wand-sparkles', 16), 'Effects'), h('div.ed-insp-empty', 'Select a clip on the timeline, then click an effect on the left to add it.', h('br'), h('br'), 'Use AI Select to track a person for AI effects like background blur.')); return; }
    host.append(inspectorHeader(E, c));
    if (c.type === 'audio') { host.append(h('div.ed-insp-empty', 'Audio clips have no visual effects. Try Enterprise Audio to clean them up.')); return; }
    // AI mask status
    host.append(section('AI Select', [
      c.mask?.assetId ? h('div.row', icon('circle-check', 14), h('span.grow', `Subject tracked (${c.mask.count} frames)`), button({ label: 'Re-track', size: 'sm', onClick: startAISelect }), iconBtn('trash-2', 'Remove tracking', () => { E.engine.forgetMask(c.mask.assetId); ctx.project.assets.remove(c.mask.assetId); E.edit('Remove tracking', () => { delete c.mask; }); }, { size: 'sm' }))
        : h('div.stack', h('div.small.muted', 'Track a person or object to use AI effects (background blur, remove background, color pop, glow, spotlight).'), h('div.row', button({ label: 'AI Select subject', icon: 'ai-select', size: 'sm', variant: 'primary', onClick: startAISelect }), button({ label: engineLabel(), size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, engineMenu(() => E.refresh()), { minWidth: 330 }) }))),
    ], { open: true }));
    // Effect stack
    const stack = h('div.pad');
    (c.effects || []).forEach((fxi, idx) => {
      const fx = effectById(fxi.type); if (!fx) return;
      const body = h('div.ed-fx-body');
      for (const p of fx.params) {
        const path = `fx.${fxi.id}.${p.id}`;
        if (p.type === 'color') body.append(h('div.row', h('span.field-label.grow', p.label), colorInput({ value: fxi.params[p.id], onInput: (v) => E.edit(fx.name, () => { fxi.params[p.id] = v; }, { merge: true }) })));
        else if (p.type === 'bool') body.append(toggle({ label: p.label, value: !!fxi.params[p.id], onChange: (v) => E.edit(fx.name, () => { fxi.params[p.id] = v; }) }));
        else if (p.type === 'select') body.append(h('div.row', h('span.field-label.grow', p.label), select({ options: p.options.map(([value, label]) => ({ value, label })), value: String(fxi.params[p.id]), onChange: (v) => E.edit(fx.name, () => { fxi.params[p.id] = +v; }) })));
        else body.append(propSlider(E, c, path, p.label, { min: p.min, max: p.max, step: p.step || 1, keyframes: true, base: () => fxi.params[p.id], set: (v) => { fxi.params[p.id] = v; } }));
      }
      if (fx.needsMask && !c.mask?.assetId) body.prepend(h('div.ed-ai-hint', { style: 'margin:0' }, icon('info', 14), 'Track the subject with AI Select to see this effect.'));
      stack.append(h('div.ed-fx-item', h('div.ed-fx-head',
        toggle({ value: fxi.enabled !== false, onChange: (v) => E.edit('Toggle effect', () => { fxi.enabled = v; }) }), h('span.grow', fx.name),
        iconBtn('arrow-up', 'Move up', () => E.edit('Reorder effects', () => { if (idx > 0) [c.effects[idx - 1], c.effects[idx]] = [c.effects[idx], c.effects[idx - 1]]; }), { size: 'sm' }),
        iconBtn('arrow-down', 'Move down', () => E.edit('Reorder effects', () => { if (idx < c.effects.length - 1) [c.effects[idx + 1], c.effects[idx]] = [c.effects[idx], c.effects[idx + 1]]; }), { size: 'sm' }),
        iconBtn('trash-2', 'Remove effect', () => E.edit('Remove effect', () => { c.effects.splice(idx, 1); for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('fx.' + fxi.id)) delete c.keyframes[k]; }), { size: 'sm' })), body));
    });
    if (!(c.effects || []).length) stack.append(h('div.small.muted', 'No effects yet. Click one on the left, or try a preset.'));
    host.append(section('Effects', [stack], { open: true }));
    host.append(transformSection(E, c, { keyframes: true }));
    const el = elementSection(E, c); if (el) host.append(el);
    host.append(section('Blend', [select({ options: ['normal', 'add', 'screen', 'multiply', 'overlay', 'lighten', 'darken', 'difference'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })), value: c.blend || 'normal', onChange: (v) => E.edit('Blend mode', () => { c.blend = v; }) }), h('div.small.muted', 'Screen or Add make particles and light leaks glow over the clip below.')], { open: false }));
    if (c.type === 'video' || c.type === 'image') host.append(colorSection(E, c, { onAuto: () => autoColor(E, c) }));
    host.append(h('div.pad.small.muted', 'Keyframes: click the diamond next to a value to animate it from the playhead position.'));
  };

  ed.empty.append(emptyState({ icon: 'wand-sparkles', title: 'Add effects to your video', text: 'Effects works on the same timeline as Enterprise Video. Add clips there (or import here), then select a clip and add green screen, AI effects, glows, glitches and particles.', actions: [button({ label: 'Open Enterprise Video', icon: 'clapperboard', variant: 'primary', onClick: () => shell.open('video') }), button({ label: 'Import media', icon: 'upload', onClick: ed.importMedia })] }));

  renderLeft();
  return {
    el: ed.el,
    onShow: () => { ed.show(); renderLeft(); },
    onHide: () => ed.hide(),
    onProject: () => ed.onProject(),
    undo: () => ed.undo(), redo: () => ed.redo(),
    startAISelect,
    receive: async (p) => { if (p.kind === 'asset') await E.addAsset(p.assetId); },
    sendTargets: () => [{ app: 'video', label: 'Back to cutting in Video', run: () => shell.open('video') }, { app: 'photo', label: 'Edit the current frame in Photo', run: () => ed.editFrameInPhoto() }],
    menus: () => [
      { label: 'File', items: [{ label: 'Import media…', icon: 'upload', onClick: ed.importMedia }, { label: 'Export video…', icon: 'download', onClick: () => exportDialog(E) }] },
      { label: 'Effect', items: EFFECT_CATEGORIES.map((cat) => ({ label: cat, submenu: EFFECTS.filter((f) => f.cat === cat).map((f) => ({ label: f.name, onClick: () => addEffect(f.id) })) })) },
      { label: 'Presets', items: EFFECT_PRESETS.map((p) => ({ label: p.name, onClick: () => applyPreset(p) })) },
      { label: 'AI', items: [{ label: 'AI Select & track subject', icon: 'ai-select', onClick: startAISelect }, { label: 'Choose the AI', icon: 'brain', submenu: () => engineMenu(), subWidth: 330 }, '-', ...EFFECTS.filter((f) => f.cat === 'AI').map((f) => ({ label: f.name, onClick: () => addEffect(f.id) })), '-', { label: 'Green screen (auto)', icon: 'droplet', onClick: greenScreen }] },
    ],
    commands: [
      { id: 'fx.greenscreen', title: 'Remove green screen', icon: 'droplet', keywords: ['chroma key', 'green screen', 'blue screen', 'background'], run: greenScreen },
      { id: 'fx.aiselect', title: 'AI Select: track a person', icon: 'ai-select', keywords: ['subject', 'mask', 'person', 'rotoscope'], run: startAISelect },
      { id: 'fx.blurbg', title: 'Blur video background (AI)', icon: 'focus', keywords: ['background blur', 'portrait', 'bokeh'], run: () => addEffect('ai_bgblur') },
      { id: 'fx.glitch', title: 'Add glitch effect', keywords: ['glitch', 'distortion'], run: () => addEffect('glitch') },
      { id: 'fx.glow', title: 'Add glow', keywords: ['bloom', 'glow'], run: () => addEffect('glow') },
    ],
    aiPlaceholder: 'Describe an effect, e.g. “make it look like an old film”…',
    aiSuggestions: ['Make this clip look like a 90s VHS tape', 'Blur the background behind the person', 'Add snow falling', 'How do I animate the zoom?'],
    aiGuide: 'You can add effects to clips with tools. Effects ids: ' + EFFECTS.map((f) => f.id).join(', ') + '.',
    getContext: () => { const c = E.primary(); return c ? `Selected clip ${c.id} (${c.type}) with effects: ${(c.effects || []).map((e) => e.type).join(', ') || 'none'}; subject tracked: ${!!c.mask?.assetId}.` : 'No clip selected.'; },
    aiTools: () => [
      { name: 'add_effect', title: 'Add an effect', description: 'Add an effect to the selected clip (or the clip under the playhead). Optional params override defaults.', parameters: { type: 'object', properties: { effect: { type: 'string', enum: EFFECTS.map((f) => f.id) }, params: { type: 'object' } }, required: ['effect'] }, mutates: true, summarize: (a) => effectById(a.effect)?.name || a.effect, run: async (a) => { const c = target(); if (!c) return { error: 'No clip' }; const fx = effectById(a.effect); if (!fx) return { error: 'Unknown effect' }; E.edit('AI effect', () => { (c.effects ||= []).push({ id: uid('fx'), type: fx.id, params: { ...defaultParams(fx), ...(a.params || {}) }, enabled: true }); }); return { ok: true, needsTracking: fx.needsMask && !c.mask?.assetId }; } },
      { name: 'apply_preset', title: 'Apply an effects preset', description: 'Presets: ' + EFFECT_PRESETS.map((p) => p.id).join(', '), parameters: { type: 'object', properties: { preset: { type: 'string' } }, required: ['preset'] }, mutates: true, run: async (a) => { const p = EFFECT_PRESETS.find((x) => x.id === a.preset); if (!p) return { error: 'Unknown preset' }; applyPreset(p); return { ok: true }; } },
    ],
  };
}
