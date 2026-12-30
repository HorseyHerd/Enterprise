// Enterprise Effects: green screen, AI effects, particles, stylized looks and keyframe animation.
// Opens the same timeline as Enterprise Video.
import { h, clear, uid, fmtTime, clamp, injectCSS, drag as dragHelper } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, tabs, textInput, toggle, select, colorInput, section, emptyState, toast, sep, slider, segmented } from '../../core/ui.js';
import { createEditor } from './editor.js';
import { EFFECTS, EFFECT_CATEGORIES, EFFECT_PRESETS, AI_LOOKS, KEY_PRESETS, effectById, defaultParams } from './effects-lib.js';
import { learn } from '../../core/learn.js';
import { ai } from '../../ai/ai.js';
import { inspectorHeader, textSection, transformSection, propSlider, colorSection, elementSection, clipRateNote, projectSettings } from './panels.js';
import { autoColor } from './ai-video.js';
import { trackCamera, stabilizeClip, pinToSurface, drawTrackPoints, cameraSection } from './camera.js';
import { exportDialog } from './export.js';
import { proColorSection } from './color-pro.js';
import { engineMenu, engineLabel, currentEngine } from '../../vision/aiselect.js';
import { createSmartPreview } from './smart-preview.js';
import { createFxBrush } from './fx-brush.js';
import { clipEnd, hasKeyframes, evalProp, setKeyframe } from './sequence.js';
import { motionSection, blendSection, shapeSection, trimSection, masksSection, addShape, createDrawTools, animMenu, applyAnimPreset, ANIM_PRESETS, drawOn, WIGGLE_PRESETS } from './fx-motion.js';
import { createGraphEditor, GRAPH_CSS, propName } from './graph.js';
import { SHAPE_KINDS, maskShape } from './shapes.js';
import { BLEND_MODES } from './compositor.js';
import { EASE_PRESETS } from './easing.js';
import { TEXT_ANIMATORS } from './engine.js';
import { openSyncDialog, syncSection, syncAiTool, listenBoth, syncedSound } from './sound-sync.js';
import { proxyAiTool } from './proxies.js';

export default async function create(ctx) {
  const ed = await createEditor(ctx, 'effects');
  const { E } = ed; const { shell } = ctx;
  let search = '';

  /* ---------- Toolbar ---------- */
  injectCSS('graph', GRAPH_CSS + '.ed-timeline { position: relative; } .ed-mask-dot { width: 9px; height: 9px; border-radius: 3px; flex: none; }');
  const graphBtn = button({ icon: 'spline', label: 'Graph', size: 'sm', title: 'Keyframe graph editor: see and shape how values change between keyframes', onClick: () => toggleGraph() });
  const aiSelBtn = button({ icon: 'ai-select', label: 'AI Select', size: 'sm', title: 'Point at a person, animal or object in the preview and click to track it. Right-click to choose the AI.', onClick: () => startAISelect() });
  aiSelBtn.addEventListener('contextmenu', (e) => contextMenu(e, engineMenu(() => toast('AI Select will use ' + engineLabel()))));
  ed.toolbar.append(
    iconBtn('undo-2', 'Undo (Ctrl+Z)', () => ed.undo()), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => ed.redo()), sep(),
    button({ icon: 'mouse-pointer-2', label: 'Select', size: 'sm', onClick: () => E.setTool('select') }), aiSelBtn,
    button({ icon: 'move-3d', label: 'Camera', size: 'sm', iconRight: 'chevron-down', title: 'Camera tracking: pin text or images to surfaces in the shot, or stabilize it', onClick: (e) => dropdown(e.currentTarget, cameraMenu()) }),
    button({ icon: 'droplet', label: 'Green screen', size: 'sm', title: 'Detect the screen color and remove it', onClick: () => greenScreen() }),
    button({ icon: 'audio-waveform', label: 'Sync sound', size: 'sm', title: 'Line up sound from a separate recorder with the selected video clips: it matches the camera’s own sound, on this device', onClick: () => openSyncDialog(E), cls: 'ed-sync-btn' }), sep(),
    button({ icon: 'shapes', label: 'Shapes', size: 'sm', iconRight: 'chevron-down', title: 'Draw shapes: rectangles, ellipses, stars, arrows, lines, or anything with the pen', onClick: (e) => dropdown(e.currentTarget, shapeMenu()) }),
    button({ icon: 'squircle', label: 'Mask', size: 'sm', iconRight: 'chevron-down', title: 'Show only part of the selected clip: draw a box, an ellipse or any shape with the pen', onClick: (e) => dropdown(e.currentTarget, maskMenu()) }),
    button({ icon: 'move', label: 'Animate', size: 'sm', iconRight: 'chevron-down', title: 'One-click animations for the selected clip (added as keyframes you can fine-tune)', onClick: (e) => dropdown(e.currentTarget, animMenu(E, () => target()), { minWidth: 230 }) }),
    graphBtn,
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
  learn.busyWhen(() => E.engine.playing); // no quick question while the video plays
  function addEffect(id) {
    const c = target(); if (!c) return; const fx = effectById(id);
    const tracked = !!c.mask?.assetId;
    if (fx.needsMask && !tracked) { toast('AI effects need the subject tracked first. Click AI Select, then click the person in the preview.', { kind: 'warn', ms: 6000 }); }
    // New AI effects start at the strength the user said they usually like (they can change it right away).
    const look = fx.needsMask ? learn.pref('effects.aiLook') : null; const tuned = AI_LOOKS[id]?.[look];
    E.edit('Add ' + fx.name, () => { (c.effects ||= []).push({ id: uid('fx'), type: id, params: { ...defaultParams(fx), ...(tuned || {}) }, enabled: true }); });
    E.select([c.id]);
    if (tuned && tracked) toast(`Added with your usual ${look} look. Adjust it on the right.`, { ms: 3500 });
    if (fx.needsMask && tracked) learn.signal('effects.ai-effect');
  }
  function applyPreset(p) {
    const c = target(); if (!c) return;
    E.edit('Preset: ' + p.name, () => { c.effects = (c.effects || []).concat(p.stack.map(([id, params]) => ({ id: uid('fx'), type: id, params: { ...defaultParams(effectById(id)), ...params }, enabled: true }))); c.color = { ...(c.color || {}), ...(p.grade || {}) }; });
    E.select([c.id]); toast(p.name + ' applied. Tweak any effect on the right.', { kind: 'ok' });
  }

  /* ---------- Green screen helper ---------- */
  /** The screen color of a clip, from the borders of its own picture (not the finished frame: a key that is already on
      would show what is behind it). { key, found }. */
  async function detectScreen(c) {
    let src = null;
    if (c.type === 'video') { const m = await E.engine.mediaFor(c); if (m?.el?.videoWidth) src = m.el; }
    else if (c.assetId) src = await E.engine.imageFor(c.assetId);
    if (!src) src = await createImageBitmap(await E.frameBlob());
    const cv = new OffscreenCanvas(160, 90); const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, 160, 90);
    const d = x.getImageData(0, 0, 160, 90).data; let r = 0, g = 0, b = 0, n = 0;
    for (let yy = 0; yy < 90; yy++) for (let xx = 0; xx < 160; xx++) { if (xx > 12 && xx < 148 && yy > 8) continue; const i = (yy * 160 + xx) * 4; const R = d[i], G = d[i + 1], B = d[i + 2]; if (G > R * 1.15 && G > B * 1.1 || B > R * 1.2 && B > G * 1.05) { r += R; g += G; b += B; n++; } }
    return { key: n ? '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') : '#22c34a', found: n > 0 };
  }
  /** A still picture for behind a keyed shot (or any shot), made at the project's shape and put on the track below. */
  async function backgroundPlate() {
    const { imageDialog } = await import('../../ai/imagegen-ui.js');
    const r = await imageDialog({ title: 'Make a background plate', aspect: { w: E.seq.w, h: E.seq.h }, style: 'film', useLabel: 'Add to the timeline',
      note: 'Describe the place behind your actors, e.g. “a rainy neon street at night, shallow depth of field”. It lands on the timeline like any image; put it under a green-screen shot.' });
    if (!r) return;
    try { const a = await ctx.project.assets.add(r.chosen, { name: (r.prompt || 'Background plate').slice(0, 40) + '.png' }); await E.addAsset(a.id); toast('Added the plate. Drag it under your keyed shot if it is not there already.', { kind: 'ok', ms: 3500 }); }
    catch (e) { toast(e.message, { kind: 'error' }); }
  }
  async function greenScreen() {
    const c = target(); if (!c) return; if (c.type !== 'video' && c.type !== 'image') return toast('Pick a video or image clip filmed in front of a green or blue screen.');
    const { key, found: n } = await detectScreen(c);
    E.edit('Green screen', () => {
      const old = (c.effects || []).find((e) => e.type === 'chromakey')?.params || {}; const keepProtect = { protect: !!old.protect, protectEdge: old.protectEdge ?? 4, protectSpill: !!old.protectSpill };
      c.effects = (c.effects || []).filter((e) => e.type !== 'chromakey'); c.effects.unshift({ id: uid('fx'), type: 'chromakey', params: { ...defaultParams(effectById('chromakey')), ...keepProtect, key }, enabled: true });
    }, { merge: false });
    E.select([c.id]); toast((n ? 'Screen color detected and removed. Put a background on the track below.' : 'Chroma key added. Pick the screen color in the effect.') + ' Fine-tune it with Gamma, Presets and Show: Status in the effect. Green reflected on a person removed too? Right-click them in the preview → Exclude from green screen.', { kind: 'ok', ms: 8000 });
  }

  /** Green screen tools at the top of its effect: find the screen color again, presets, and what the preview shows. */
  const moreOpen = new Set(); // effects whose More settings are open
  function keyTools(c, fxi) {
    const views = (E.engine.fxView ||= new Map()); const view = views.get(fxi.id) || 0;
    const setView = (v) => { if (+v) views.set(fxi.id, +v); else views.delete(fxi.id); E.engine.requestRender(); E.refresh(); };
    const hints = { 1: 'White is kept, black is removed, gray is see-through.', 2: 'White: kept. Black: removed. Gray: see-through. Gray inside the subject means holes (raise Solid subject); gray in the background means leftovers (raise Clean up the background).', 3: 'The screen as Enterprise sees it everywhere, behind the subject too. It should be smooth.' };
    return [
      h('div.row.ed-key-tools',
        button({ label: 'Auto', icon: 'pipette', size: 'sm', title: 'Find the screen color again from the clip', onClick: async () => { const r = await detectScreen(c); if (!r.found) return toast('No green or blue screen found at the edges of the picture. Pick the screen color below.'); E.edit('Screen color', () => { fxi.params.key = r.key; }, { merge: false }); toast('Screen color found.', { kind: 'ok' }); } }),
        button({ label: 'Presets', icon: 'sliders-horizontal', iconRight: 'chevron-down', size: 'sm', title: 'Starting points for different screens and subjects', onClick: (e) => dropdown(e.currentTarget, KEY_PRESETS.map((pr) => ({ label: pr.name, title: pr.tip, onClick: () => E.edit('Green screen: ' + pr.name, () => { Object.assign(fxi.params, pr.params); }, { merge: false }) })), { minWidth: 250 }) }),
        h('span.grow')),
      h('div.row', h('span.field-label', 'Show'), segmented({ cls: 'ed-key-view', value: view, onChange: setView, options: [
        { value: 0, label: 'Result' }, { value: 1, label: 'Matte', title: 'Black and white: what is kept and what is removed (preview only)' },
        { value: 2, label: 'Status', title: 'Kept, removed and see-through areas in three tones, to find holes and leftovers (preview only)' }, { value: 3, label: 'Screen', title: 'The screen Enterprise found, filled in behind the subject (preview only)' }] })),
      view ? h('div.small.muted', hints[view] + ' Exports always show the result.') : null,
    ].filter(Boolean);
  }

  /* ---------- AI Select on the preview ---------- */
  const smart = createSmartPreview(E, ed);
  const brush = createFxBrush(E, ed, smart);
  /** The Selection brush: touch up the tracked subject on the frame shown now (Shift+A). */
  function startBrush() {
    const c = E.primary();
    if (c?.type !== 'video' || !c.mask?.assetId) { toast(c?.type === 'video' ? 'Track the subject with AI Select first, then touch up its selection with the brush.' : 'Select a video clip with a tracked subject (AI Select) first.', { ms: 4500 }); return; }
    E.setTool('selbrush');
    toast('Selection brush: paint on the preview to add to the selection, hold Alt to take away. [ and ] change the size.', { ms: 5000 });
  }
  const draw = createDrawTools(E);

  /* ---------- Keyframe graph editor (over the timeline) ---------- */
  const graph = createGraphEditor(E, { onClose: () => toggleGraph(false) });
  let graphOn = false;
  function toggleGraph(on = !graphOn) { graphOn = on; graphBtn.classList.toggle('active', on); if (on) { ed.tlWrap.append(graph.el); graph.render(); } else graph.el.remove(); }
  E.onSeqChange = () => { if (graphOn) graph.render(); };
  E.onTime = () => { if (graphOn) graph.draw(); };
  function shapeMenu() { return [...SHAPE_KINDS.map((k) => ({ label: k.label, icon: k.icon, onClick: () => draw.start({ kind: 'shape', shape: k.id }) })), '-', { label: 'Draw with the pen', icon: 'pen-tool', onClick: () => draw.start({ kind: 'pen', target: 'shape' }) }]; }
  function maskMenu() {
    const c = E.primary(); const ok = !!c && c.type !== 'audio';
    return [{ label: 'Rectangle mask', icon: 'square', disabled: !ok, onClick: () => draw.start({ kind: 'maskbox', shape: 'rect' }) }, { label: 'Ellipse mask', icon: 'circle', disabled: !ok, onClick: () => draw.start({ kind: 'maskbox', shape: 'ellipse' }) }, { label: 'Draw a mask with the pen', icon: 'pen-tool', disabled: !ok, onClick: () => draw.start({ kind: 'pen', target: 'mask' }) }, ...(ok ? [] : ['-', { label: 'Select a clip on the timeline first', disabled: true }])];
  }
  function toggleMotionBlur(on) { const c = target(); if (!c) return; const v = on ?? !c.motionBlur?.on; E.edit('Motion blur', () => { c.motionBlur = { shutter: 180, ...(c.motionBlur || {}), on: v }; }); toast(v ? 'Motion blur is on: it shows while the clip moves.' : 'Motion blur is off.', { ms: 2500 }); }
  function setWiggle(w) { const c = target(); if (!c) return; E.edit('Wiggle: ' + w.label, () => { c.wiggle = { seed: 1, ...(c.wiggle || {}), ...w.w, on: true }; for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('wiggle.')) delete c.keyframes[k]; }, { merge: false }); }
  function setBlend(v) { const c = target(); if (!c) return; E.edit('Blend mode', () => { c.blend = v; }); }
  /** Invert selection (Ctrl+Shift+I): the AI-selected subject if the clip has one, else its masks, else the clips in the timeline. */
  const maskActive = (c) => (c?.masks || []).some((m) => m.on !== false && m.points?.length > 2);
  function invertSelection() {
    const c = E.primary();
    if (c?.type === 'video' && c.mask?.assetId) return invertSubject(c);
    if (c && maskActive(c)) {
      const v = !c.maskInvert; E.edit('Invert masks', () => { c.maskInvert = v; }, { merge: false });
      toast(v ? 'Masks inverted: the clip now shows everything outside them.' : 'Masks back to normal: the clip shows what is inside them.', { ms: 3500 }); return;
    }
    const s = E.seq; const sel = new Set(s.selection || []); const ids = s.clips.filter((x) => !sel.has(x.id)).map((x) => x.id);
    E.select(ids);
    toast(ids.length ? `Selected the other ${ids.length} clip${ids.length === 1 ? '' : 's'}. To invert an area, select a clip, use AI Select or draw a mask, then press Ctrl+Shift+I.` : 'Every clip was selected, so nothing is selected now.', { ms: 4500 });
  }
  function invertSubject(c, on) {
    if (!c?.mask?.assetId) return;
    const v = on ?? !c.mask.invert; if (!!c.mask.invert === v) return;
    E.edit(v ? 'Invert selection' : 'Selection back to the subject', () => { c.mask = { ...c.mask, invert: v }; }, { merge: false });
    toast(v ? 'Selection inverted: everything except the subject is selected now. AI effects and the green screen use this area.' : 'Selection is the subject again.', { ms: 4000 });
  }
  /** Keep the AI-selected subject whole in the green screen (adds a key if there is none). Asks to pick the subject first if needed. */
  function excludeFromKey(c, on = true) {
    if (!c) return;
    if (on && !c.mask?.assetId) {
      E.select([c.id]); E.setTool('aiselect'); smart.afterTrack((cc) => excludeFromKey(cc, true)); E.refresh(); // the switch stays off until the subject is picked
      toast('Click the person, animal or object to keep (or drag a box around it). Nothing on them will be removed by the green screen.', { ms: 6000 }); return;
    }
    E.edit(on ? 'Exclude from green screen' : 'Include in green screen', () => {
      c.effects ||= []; let fx = c.effects.find((e) => e.type === 'chromakey');
      if (!fx && on) { fx = { id: uid('fx'), type: 'chromakey', params: defaultParams(effectById('chromakey')), enabled: true }; c.effects.unshift(fx); }
      if (fx) { fx.params.protect = on; fx.params.protectEdge ??= 4; }
    }, { merge: false });
    E.select([c.id]);
    toast(on ? 'Kept whole: the green screen no longer removes anything on the selected subject. Fine-tune the edge in the Chroma key effect.' : 'The green screen applies to the whole clip again.', { kind: 'ok', ms: 5000 });
  }
  const keyProtected = (c) => !!c?.mask?.assetId && !!c.effects?.find((e) => e.type === 'chromakey' && e.enabled !== false && e.params?.protect);
  function startAISelect() { E.setTool('aiselect'); toast((currentEngine() === 'smart' ? 'AI Select: point at a person, animal or object in the preview to see it in blue, then click to track it (or drag a box around it).' : 'AI Select: click the person or object in the preview.') + ' (' + engineLabel() + ')', { ms: 5000 }); }
  let lastTool = null;
  E.onTool = (t) => {
    aiSelBtn.classList.toggle('active', t === 'aiselect'); if (t !== 'surface') pinBox = null; if (t !== 'aiselect') smart.reset(); if (t !== 'draw') draw.reset();
    if (t !== 'selbrush') brush.leave();
    if ((t === 'selbrush') !== (lastTool === 'selbrush')) E.refresh(); // the brush's options show in the AI Select section
    lastTool = t;
  };
  E.toolCursor = (t) => (t === 'selbrush' ? 'none' : null);
  E.onPreviewHover = (p, e) => { if (E.tool === 'aiselect') smart.hover(p); else if (E.tool === 'draw') draw.hover(p); else if (E.tool === 'selbrush') brush.hover(p, e); };
  // Animate the ants and the preview's moving dashes while they show.
  let animating = false;
  const animate = () => { if (!animating) { animating = true; requestAnimationFrame(function tick() { if (shell.current !== 'effects' || document.hidden || !needsAnim()) { animating = false; return; } ed.overlayDraw(); requestAnimationFrame(tick); }); } };
  let wantAnim = false; const needsAnim = () => wantAnim;
  const hint = (x, text) => { const d = devicePixelRatio; x.font = `600 ${13 * d}px Inter, sans-serif`; const w = x.measureText(text).width; x.fillStyle = 'rgba(8,12,18,.72)'; x.fillRect(8 * d, 8 * d, w + 16 * d, 26 * d); x.fillStyle = '#4fd1ff'; x.fillText(text, 16 * d, 26 * d); };
  E.drawToolOverlay = (x, cv) => {
    if (E.tool === 'draw') { draw.drawTool(x, cv); return; }
    if (E.tool === 'selbrush') {
      brush.drawTint(x, cv);
      wantAnim = smart.drawTracked(x, cv) && !E.engine.playing; if (wantAnim) animate();
      brush.drawCursor(x, cv); hint(x, brush.hintText()); return;
    }
    if (E.tool === 'surface') {
      const fc = surfaceClip(); const k = cv.width / E.seq.w;
      const quad = pinBox ? boxQuad(pinBox) : null;
      const n = fc ? drawTrackPoints(E, x, cv, fc, { quad, redraw: ed.overlayDraw }) : 0;
      if (quad) { x.save(); x.strokeStyle = '#ffffff'; x.lineWidth = 2; x.setLineDash([7, 5]); x.strokeRect(quad[0][0] * k, quad[0][1] * k, (quad[2][0] - quad[0][0]) * k, (quad[2][1] - quad[0][1]) * k); x.restore(); }
      hint(x, quad ? `${n} point${n === 1 ? '' : 's'} on this surface` : 'Drag a box over a flat surface: a wall, the floor, a sign or a screen');
      return;
    }
    wantAnim = smart.draw(x, cv); if (wantAnim) animate();
    hint(x, currentEngine() === 'smart' ? 'Point at a person, animal or object · click to track it · or drag a box around it' : 'Click a person or object to track it');
  };
  E.drawUnder = (x, cv) => {
    const c = E.primary(); if (c?.camera?.assetId && c.camera.show !== false) drawTrackPoints(E, x, cv, c, { redraw: ed.overlayDraw });
    wantAnim = smart.drawTracked(x, cv) && !E.engine.playing; if (wantAnim) animate();
    draw.drawUnder(x, cv); // mask outlines and points of the selected clip
  };
  E.onPreviewContext = (e) => { if (E.tool === 'draw') return draw.context(e); if (E.tool === 'selbrush') { brush.cancel(); return contextMenu(e, brush.contextItems()); } if (E.tool === 'aiselect') { const p = E.toSeq(e); const c = E.primary()?.type === 'video' ? E.primary() : null; const hov = smart.hovering;
      contextMenu(e, [
        ...(hov ? [{ label: 'Select this and exclude it from green screen', icon: 'shield', onClick: () => { smart.afterTrack((cc) => excludeFromKey(cc, true)); smart.pick(p, null); } }, '-'] : []),
        ...(c?.mask?.assetId ? [{ label: 'Touch up with the Selection brush', icon: 'selection-brush', shortcut: 'Shift+A', title: 'Paint to add to the selection or take some away on this frame', onClick: () => { E.select([c.id]); startBrush(); } }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', checked: !!c.mask.invert, title: 'Select everything except the subject', onClick: () => invertSubject(c) }, { label: 'Exclude the selected subject from green screen', icon: 'shield', checked: keyProtected(c), onClick: () => excludeFromKey(c, !keyProtected(c)) }, '-'] : []),
        ...engineMenu(() => toast('AI Select will use ' + engineLabel()))]); return; } else if (E.tool === 'surface') E.setTool('select'); else { const c = E.primary(); if (c) contextMenu(e, ed.clipMenu(c)); } };
  E.onPreviewPointerSelect = (e, p) => draw.pointerSelect(e, p);
  E.onPreviewHoverSelect = (p) => draw.hoverSelect(p);
  E.onKeyFirst = (e) => draw.key(e) || graph.key(e) || brush.key(e) || (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'a' ? (E.tool === 'selbrush' ? E.setTool('select') : startBrush(), true) : false);
  E.onPreviewPointer = async (e, p) => {
    if (E.tool === 'draw') return draw.pointer(e, p);
    if (E.tool === 'surface') return surfacePointer(e, p);
    if (E.tool === 'aiselect') smart.pointer(e, p);
    if (E.tool === 'selbrush') brush.pointer(e, p);
  };

  /* ---------- Camera tracking ---------- */
  let pinBox = null, pinClipId = null; // the box being dragged (timeline pixels) and the tracked clip it is on
  const videoAtPlayhead = () => { const t = E.engine.time; return [...E.seq.clips].reverse().find((x) => x.type === 'video' && t >= x.start && t < clipEnd(x)) || null; };
  const cameraTarget = () => { // the selected video, the video a selected pin follows, the video under the playhead, or the only video
    const c = E.primary(); if (c?.type === 'video') return c;
    const followed = c?.follow ? E.seq.clips.find((x) => x.id === c.follow.clipId) : null; if (followed) return followed;
    const vids = E.seq.clips.filter((x) => x.type === 'video'); return videoAtPlayhead() || (vids.length === 1 ? vids[0] : null);
  };
  const surfaceClip = () => E.seq.clips.find((c) => c.id === pinClipId && c.camera?.assetId) || null;
  const boxQuad = (b) => { const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1); return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; };
  function cameraMenu() {
    const c = cameraTarget();
    return [
      { label: c?.camera ? 'Re-track camera' : 'Track camera', icon: 'move-3d', disabled: !c, onClick: () => trackCamera(E, c) },
      { label: 'Pin text or an image to a surface…', icon: 'land-plot', disabled: !c, onClick: () => startPin() },
      { label: c?.stab?.on !== false && c?.stab ? 'Stabilize again' : 'Stabilize shot', icon: 'focus', disabled: !c, onClick: async () => { await stabilizeClip(E, c); E.refresh(); } },
      '-', { label: 'Show track points', checked: !!c?.camera && c.camera.show !== false, disabled: !c?.camera, onClick: () => E.edit('Show track points', () => { c.camera.show = c.camera.show === false; }) },
    ];
  }
  async function startPin(clip) {
    let c = clip || cameraTarget();
    if (!c) { toast('Put a video clip under the playhead first.', { kind: 'warn' }); return; }
    if (!c.camera?.assetId) { toast('Tracking the camera first…', { ms: 2500 }); if (!(await trackCamera(E, c))) return; }
    pinClipId = c.id; pinBox = null; E.select([c.id]); E.setTool('surface');
  }
  function surfacePointer(e, p) {
    const fc = surfaceClip(); if (!fc) { E.setTool('select'); return; }
    pinBox = { x0: p.x, y0: p.y, x1: p.x, y1: p.y }; ed.overlayDraw();
    dragHelper(e, (dx, dy, ev) => { const q = E.toSeq(ev); pinBox.x1 = q.x; pinBox.y1 = q.y; ed.overlayDraw(); }, (ev) => {
      if (!pinBox) return;
      if (Math.abs(pinBox.x1 - pinBox.x0) < 12 && Math.abs(pinBox.y1 - pinBox.y0) < 12) { const bw = E.seq.w * 0.2, bh = E.seq.h * 0.2; pinBox = { x0: p.x - bw / 2, y0: p.y - bh / 2, x1: p.x + bw / 2, y1: p.y + bh / 2 }; ed.overlayDraw(); }
      const quad = boxQuad(pinBox);
      const pin = async (what) => { const r = await pinToSurface(E, fc, quad, what); pinBox = null; E.setTool('select'); if (r) { E.select([r.id]); E.refresh(); } };
      const media = [...ctx.project.assets.list('image'), ...ctx.project.assets.list('video').filter((a) => a.id !== fc.assetId)];
      const others = E.seq.clips.filter((c) => c.id !== fc.id && c.type !== 'audio' && c.type !== 'adjustment' && E.engine.time >= c.start && E.engine.time < clipEnd(c));
      contextMenu(ev, [
        { label: 'Pin new text here', icon: 'type', onClick: () => pin('text') },
        { label: 'Pin an image or video here', icon: 'image', submenu: media.length ? media.map((a) => ({ label: a.name, icon: a.type === 'video' ? 'film' : 'image', onClick: () => pin({ assetId: a.id }) })) : [{ label: 'Import media first (File → Import media)', disabled: true }] },
        ...others.map((c) => ({ label: `Pin “${c.name || (c.type === 'text' ? c.text?.content : c.type)}” here`, icon: 'locate-fixed', onClick: () => pin({ clipId: c.id }) })),
        '-', { label: 'Draw the box again', onClick: () => { pinBox = null; ed.overlayDraw(); } }, { label: 'Cancel', onClick: () => E.setTool('select') },
      ]);
    });
  }

  /* ---------- Inspector: effect stack with keyframes ---------- */
  E.renderInspector = (host) => {
    const c = E.primary();
    if (!c) { host.append(h('div.ed-insp-head', icon('wand-sparkles', 16), 'Effects'), h('div.ed-insp-empty', 'Select a clip on the timeline, then click an effect on the left to add it.', h('br'), h('br'), 'Use AI Select to track a person for AI effects like background blur.'), projectSettings(E)); return; }
    host.append(inspectorHeader(E, c));
    const rn = clipRateNote(E, c); if (rn) host.append(rn);
    if (graphOn) graph.render();
    const ss = syncSection(E, c); if (ss) host.append(ss);
    if (c.type === 'audio') {
      if (!ss) host.append(h('div.pad', button({ label: 'Sync with video…', icon: 'audio-waveform', size: 'sm', title: 'Line this sound up with video clips by matching the camera’s own sound', onClick: () => openSyncDialog(E) })));
      host.append(h('div.ed-insp-empty', 'Audio clips have no visual effects. Try Enterprise Music to clean them up.')); return;
    }
    if (c.type === 'text') host.append(textSection(E, c)); // type here (pinned text too)
    if (c.type === 'shape') { host.append(shapeSection(E, c)); const tr = trimSection(E, c); if (tr) host.append(tr); }
    // AI mask status (video clips)
    if (c.type === 'video') host.append(section('AI Select', [
      c.mask?.assetId ? h('div.stack', h('div.row', icon('circle-check', 14), h('span.grow', `Subject tracked (${c.mask.count} frames)`), button({ label: 'Re-track', size: 'sm', onClick: startAISelect }), iconBtn('trash-2', 'Remove tracking', () => E.edit('Remove tracking', () => { delete c.mask; }), { size: 'sm' })),
        E.tool === 'selbrush' ? brush.panel() : h('div.row', button({ label: 'Touch up', icon: 'selection-brush', size: 'sm', title: 'Selection brush (Shift+A): paint on the preview to add to the selection or take some away on the frame you are looking at', onClick: startBrush }), h('span.small.muted.grow', Object.keys(c.mask.fixes || {}).length ? `${Object.keys(c.mask.fixes).length} frame${Object.keys(c.mask.fixes).length === 1 ? '' : 's'} touched up` : 'Fix any frame with the brush')),
        toggle({ label: 'Invert selection (everything except the subject)', value: !!c.mask.invert, title: 'AI effects and the green screen use everything except the subject. Shortcut: Ctrl+Shift+I', onChange: (v) => invertSubject(c, v) }))
        : h('div.stack', h('div.small.muted', 'Track a person, animal or object to use AI effects (background blur, remove background, color pop, glow, spotlight).'), h('div.row', button({ label: 'AI Select subject', icon: 'ai-select', size: 'sm', variant: 'primary', onClick: startAISelect }), button({ label: engineLabel(), size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, engineMenu(() => E.refresh()), { minWidth: 330 }) }))),
    ], { open: true }));
    // Effect stack
    const stack = h('div.pad');
    const views = E.engine.fxView; if (views) for (const id of [...views.keys()]) if (!(c.effects || []).some((e) => e.id === id)) { views.delete(id); E.engine.requestRender(); } // a Matte view ends with another clip
    (c.effects || []).forEach((fxi, idx) => {
      const fx = effectById(fxi.type); if (!fx) return;
      const body = h('div.ed-fx-body'); const more = [];
      fxi.params ||= {}; for (const p of fx.params) if (fxi.params[p.id] === undefined) fxi.params[p.id] = p.value; // settings an older project does not have yet
      if (fxi.type === 'chromakey') body.append(...keyTools(c, fxi));
      for (const p of fx.params) {
        if (p.hidden || (p.showIf && !p.showIf(fxi.params))) continue;
        const path = `fx.${fxi.id}.${p.id}`; let row;
        if (p.type === 'color') row = h('div.row', h('span.field-label.grow', p.label), colorInput({ value: fxi.params[p.id], onInput: (v) => E.edit(fx.name, () => { fxi.params[p.id] = v; }, { merge: true }) }));
        else if (p.type === 'bool') row = toggle({ label: p.label, value: !!fxi.params[p.id], title: p.tip, onChange: (v) => { if (fxi.type === 'chromakey' && p.id === 'protect' && v && !c.mask?.assetId) return excludeFromKey(c, true); E.edit(fx.name, () => { fxi.params[p.id] = v; }); } });
        else if (p.type === 'select') row = h('div.row', h('span.field-label.grow', p.label), select({ options: p.options.map(([value, label]) => ({ value, label })), value: String(fxi.params[p.id]), onChange: (v) => E.edit(fx.name, () => { fxi.params[p.id] = +v; }) }));
        else row = propSlider(E, c, path, p.label, { min: p.min, max: p.max, step: p.step || 1, keyframes: true, base: () => fxi.params[p.id], set: (v) => { fxi.params[p.id] = v; } });
        if (p.tip && p.type !== 'bool' && !row.dataset.tip) row.dataset.tip = p.tip;
        if (p.more) more.push(row); else body.append(row);
      }
      if (more.length) {
        const box = h('div.ed-fx-more', more); const open = moreOpen.has(fxi.id); box.classList.toggle('open', open);
        const head = h('button.ed-fx-more-head', { type: 'button', 'aria-expanded': String(open), onclick: () => { const o = !moreOpen.has(fxi.id); if (o) moreOpen.add(fxi.id); else moreOpen.delete(fxi.id); box.classList.toggle('open', o); head.classList.toggle('open', o); head.setAttribute('aria-expanded', String(o)); } }, icon('chevron-right', 14), h('span', 'More settings'));
        head.classList.toggle('open', open); body.append(head, box);
      }
      if (fxi.type === 'chromakey' && fxi.params?.protect && !c.mask?.assetId) body.append(h('div.ed-ai-hint', { style: 'margin:0' }, icon('info', 14), h('span.grow', 'Pick the subject to keep with AI Select.'), button({ label: 'Pick', icon: 'ai-select', size: 'sm', onClick: () => excludeFromKey(c, true) })));
      if (fx.needsMask && !c.mask?.assetId) body.prepend(h('div.ed-ai-hint', { style: 'margin:0' }, icon('info', 14), 'Track the subject with AI Select to see this effect.'));
      stack.append(h('div.ed-fx-item', h('div.ed-fx-head',
        toggle({ value: fxi.enabled !== false, onChange: (v) => E.edit('Toggle effect', () => { fxi.enabled = v; }) }), h('span.grow', fx.name),
        iconBtn('arrow-up', 'Move up', () => E.edit('Reorder effects', () => { if (idx > 0) [c.effects[idx - 1], c.effects[idx]] = [c.effects[idx], c.effects[idx - 1]]; }), { size: 'sm' }),
        iconBtn('arrow-down', 'Move down', () => E.edit('Reorder effects', () => { if (idx < c.effects.length - 1) [c.effects[idx + 1], c.effects[idx]] = [c.effects[idx], c.effects[idx + 1]]; }), { size: 'sm' }),
        iconBtn('trash-2', 'Remove effect', () => E.edit('Remove effect', () => { c.effects.splice(idx, 1); for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('fx.' + fxi.id)) delete c.keyframes[k]; }), { size: 'sm' })), body));
    });
    if (!(c.effects || []).length) stack.append(h('div.small.muted', 'No effects yet. Click one on the left, or try a preset.'));
    host.append(section('Effects', [stack], { open: true }));
    const cam = cameraSection(E, c, { onPin: () => startPin(c) }); if (cam) host.append(cam);
    host.append(transformSection(E, c, { keyframes: true }));
    host.append(motionSection(E, c), masksSection(E, c, { onPen: () => draw.start({ kind: 'pen', target: 'mask' }), onBox: (k) => draw.start({ kind: 'maskbox', shape: k }) }));
    const el = elementSection(E, c); if (el) host.append(el);
    host.append(blendSection(E, c));
    if (c.type === 'video' || c.type === 'image' || c.type === 'adjustment') host.append(colorSection(E, c, { onAuto: () => autoColor(E, c) }), proColorSection(E, c));
    host.append(h('div.pad.small.muted', 'Keyframes: click the diamond next to a value to animate it from the playhead position.'));
  };

  E.extraClipMenu = (c) => c.type === 'video' ? ['-', ...(c.mask?.assetId ? [{ label: 'Touch up the selection (brush)', icon: 'selection-brush', shortcut: 'Shift+A', onClick: () => { E.select([c.id]); startBrush(); } }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', checked: !!c.mask.invert, title: 'Select everything except the AI-selected subject', onClick: () => invertSubject(c) }] : maskActive(c) ? [{ label: 'Invert masks', icon: 'contrast', shortcut: 'Ctrl+Shift+I', checked: !!c.maskInvert, onClick: () => invertSelection() }] : []), { label: 'Exclude from green screen', icon: 'shield', checked: keyProtected(c), title: 'Keep the AI-selected person whole: green light reflected on them is not removed', onClick: () => excludeFromKey(c, !keyProtected(c)) }, { label: c.camera ? 'Re-track camera' : 'Track camera', icon: 'move-3d', onClick: () => trackCamera(E, c) }, { label: 'Pin text or an image to a surface…', icon: 'land-plot', onClick: () => startPin(c) }, { label: 'Stabilize', icon: 'focus', onClick: async () => { await stabilizeClip(E, c); E.refresh(); } }, ...soundSyncItems(c)] : c.follow ? ['-', { label: 'Unpin from surface', icon: 'locate-fixed', onClick: () => E.edit('Unpin', () => { delete c.follow; }) }] : c.type === 'audio' ? ['-', ...soundSyncItems(c)] : [];
  /** Clip menu items for sound sync (video clips and sound clips). */
  function soundSyncItems(c) {
    const synced = c.type === 'audio' ? (c.sync ? c : null) : syncedSound(E.seq, c);
    return [{ label: synced ? 'Sync sound again…' : 'Sync sound…', icon: 'audio-waveform', title: 'Line up sound from a separate recorder by matching the camera’s own sound', onClick: () => openSyncDialog(E) },
      synced ? { label: 'Listen to both together', icon: 'headphones', onClick: () => listenBoth(E, synced) } : null].filter(Boolean);
  }

  ed.empty.append(emptyState({ icon: 'wand-sparkles', title: 'Add effects to your video', text: 'Effects works on the same timeline as Enterprise Video. Add clips there (or import here), then select a clip and add green screen, AI effects, glows, glitches and particles. Or start motion graphics from nothing with shapes.', actions: [button({ label: 'Open Enterprise Video', icon: 'clapperboard', variant: 'primary', onClick: () => shell.open('video') }), button({ label: 'Import media', icon: 'upload', onClick: ed.importMedia }), button({ label: 'Draw a shape', icon: 'shapes', onClick: () => draw.start({ kind: 'shape', shape: 'rect' }) })] }));

  renderLeft();
  return {
    el: ed.el,
    editor: E, // the shared editor API (timeline, engine, selection)
    graph, // the keyframe graph editor
    onShow: () => { ed.show(); renderLeft(); },
    onHide: () => ed.hide(),
    onProject: () => ed.onProject(),
    undo: () => ed.undo(), redo: () => ed.redo(), invertSelection,
    startAISelect,
    receive: async (p) => { if (p.kind === 'asset') await E.addAsset(p.assetId); else if (p.kind === 'frame-return') ed.receiveFrame(p); },
    sendTargets: () => [{ app: 'video', label: 'Back to cutting in Video', run: () => shell.open('video') }, { app: 'photo', label: 'Edit the current frame in Photo', run: () => ed.editFrameInPhoto() }],
    menus: () => [
      { label: 'File', items: [{ label: 'Import media…', icon: 'upload', onClick: ed.importMedia }, { label: 'Export video…', icon: 'download', onClick: () => exportDialog(E) }] },
      { label: 'Effect', items: EFFECT_CATEGORIES.map((cat) => ({ label: cat, submenu: EFFECTS.filter((f) => f.cat === cat).map((f) => ({ label: f.name, onClick: () => addEffect(f.id) })) })) },
      { label: 'Presets', items: EFFECT_PRESETS.map((p) => ({ label: p.name, onClick: () => applyPreset(p) })) },
      { label: 'Camera', items: () => cameraMenu() },
      { label: 'Layer', items: () => [
        { label: 'New shape', icon: 'shapes', submenu: shapeMenu() }, { label: 'Mask', icon: 'squircle', submenu: maskMenu() }, '-',
        { label: 'Motion blur', checked: !!E.primary()?.motionBlur?.on, disabled: !E.primary(), onClick: () => toggleMotionBlur() },
        { label: 'Wiggle', submenu: [...WIGGLE_PRESETS.map((w) => ({ label: w.label, onClick: () => setWiggle(w) })), '-', { label: 'Turn wiggle off', disabled: !E.primary()?.wiggle?.on, onClick: () => { const c = E.primary(); if (c) E.edit('Wiggle', () => { c.wiggle.on = false; }); } }] },
        { label: 'Blend mode', submenu: BLEND_MODES.map(([v, l]) => ({ label: l, checked: (E.primary()?.blend || 'normal') === v, onClick: () => setBlend(v) })) },
        '-', { label: graphOn ? 'Hide the graph editor' : 'Graph editor', icon: 'spline', onClick: () => toggleGraph() },
      ] },
      { label: 'Animate', items: () => animMenu(E, () => target()) },
      { label: 'AI', items: () => [{ label: 'AI Select & track subject', icon: 'ai-select', onClick: startAISelect }, { label: 'Sync sound from a separate recorder…', icon: 'audio-waveform', onClick: () => openSyncDialog(E) },
        { label: 'Make a background plate with AI…', icon: 'image-plus', hint: ai.resolve('image')?.provider === 'localimage' ? 'on device' : '', disabled: !ai.canMakeImages(), onClick: backgroundPlate },
        { label: 'Fill or change this frame with AI (in Photo)', icon: 'sparkles', onClick: () => ed.editFrameInPhoto() }, { label: 'Choose the AI', icon: 'brain', submenu: () => engineMenu(), subWidth: 330 }, '-', ...EFFECTS.filter((f) => f.cat === 'AI').map((f) => ({ label: f.name, onClick: () => addEffect(f.id) })), '-', { label: 'Green screen (auto)', icon: 'droplet', onClick: greenScreen }] },
    ],
    commands: [
      { id: 'fx.greenscreen', title: 'Remove green screen', icon: 'droplet', keywords: ['chroma key', 'green screen', 'blue screen', 'background'], run: greenScreen },
      { id: 'fx.syncsound', title: 'Sync sound from a separate recorder', icon: 'audio-waveform', keywords: ['sync audio', 'audio sync', 'dual-system sound', 'external audio', 'field recorder', 'boom', 'lav', 'slate', 'clapper', 'clap', 'line up sound', 'merge clips'], run: () => openSyncDialog(E) },
      { id: 'fx.aiselect', title: 'AI Select: track a person', icon: 'ai-select', keywords: ['subject', 'mask', 'person', 'rotoscope'], run: startAISelect },
      { id: 'fx.selbrush', title: 'Selection brush: touch up the tracked subject', icon: 'selection-brush', keywords: ['refine edge', 'refine mask', 'add to selection', 'subtract', 'roto brush', 'fix mask'], run: startBrush },
      { id: 'fx.trackcam', title: 'Track camera motion', icon: 'move-3d', keywords: ['camera tracker', 'match move', 'motion tracking', 'planar tracking'], run: () => { const c = cameraTarget(); if (c) trackCamera(E, c); else toast('Put a video clip under the playhead first.', { kind: 'warn' }); } },
      { id: 'fx.pin', title: 'Pin text or an image to a surface in the video', icon: 'land-plot', keywords: ['corner pin', 'planar tracking', 'attach', 'stick', 'wall', 'sign'], run: () => startPin() },
      { id: 'fx.stabilize', title: 'Stabilize shaky video', icon: 'focus', keywords: ['steady', 'shake', 'warp stabilizer', 'handheld'], run: async () => { const c = cameraTarget(); if (c) { await stabilizeClip(E, c); E.refresh(); } else toast('Put a video clip under the playhead first.', { kind: 'warn' }); } },
      { id: 'fx.blurbg', title: 'Blur video background (AI)', icon: 'focus', keywords: ['background blur', 'portrait', 'bokeh'], run: () => addEffect('ai_bgblur') },
      { id: 'fx.glitch', title: 'Add glitch effect', keywords: ['glitch', 'distortion'], run: () => addEffect('glitch') },
      { id: 'fx.shape', title: 'Draw a shape (rectangle, ellipse, star, arrow…)', icon: 'shapes', keywords: ['shape layer', 'rectangle', 'circle', 'star', 'arrow', 'line', 'motion graphics'], run: () => draw.start({ kind: 'shape', shape: 'rect' }) },
      { id: 'fx.pen', title: 'Draw a shape with the pen', icon: 'pen-tool', keywords: ['bezier', 'path', 'pen tool', 'vector'], run: () => draw.start({ kind: 'pen', target: 'shape' }) },
      { id: 'fx.mask', title: 'Mask the selected clip', icon: 'squircle', keywords: ['mask', 'feather', 'rotoscope', 'vignette', 'cut out'], run: () => draw.start({ kind: 'maskbox', shape: 'ellipse' }) },
      { id: 'fx.graph', title: 'Open the keyframe graph editor', icon: 'spline', keywords: ['graph editor', 'curves', 'easing', 'bezier', 'keyframes', 'speed'], run: () => toggleGraph(true) },
      { id: 'fx.motionblur', title: 'Turn on motion blur', icon: 'wind', keywords: ['motion blur', 'shutter angle', 'blur movement'], run: () => toggleMotionBlur(true) },
      { id: 'fx.wiggle', title: 'Add a handheld camera wiggle', icon: 'move', keywords: ['wiggle', 'shake', 'camera shake', 'handheld'], run: () => { const c = target(); if (c) applyAnimPreset(E, c, 'handheld'); } },
      { id: 'fx.popin', title: 'Animate: pop in', icon: 'move', keywords: ['animation preset', 'pop', 'bounce', 'appear'], run: () => { const c = target(); if (c) applyAnimPreset(E, c, 'pop-in'); } },
      { id: 'fx.glow', title: 'Add glow', keywords: ['bloom', 'glow'], run: () => addEffect('glow') },
    ],
    aiPlaceholder: 'Describe an effect, e.g. “make it look like an old film”…',
    aiSuggestions: ['Make this clip look like a 90s VHS tape', 'Blur the background behind the person', 'Add snow falling', 'How do I animate the zoom?'],
    aiGuide: 'You can add effects to clips with tools. To line up sound from a separate recorder with video clips, use sync_sound (it matches the camera’s own sound on this device). For big camera files (4K and up), the proxies tool makes small copies for smooth editing; export always uses the originals. Effects ids: ' + EFFECTS.map((f) => f.id).join(', ') + '. You can also add shape layers (add_shape), masks (add_mask), one-click animations (animate), keyframes with easing (set_keyframe), motion blur and wiggle (set_motion), blend modes (set_blend_mode) and letter-by-letter text animation (animate_letters). Help the person: make what they ask for, then tell them how to fine-tune it themselves.',
    getContext: () => { const c = E.primary(); return c ? `Selected clip ${c.id} (${c.type}) with effects: ${(c.effects || []).map((e) => e.type).join(', ') || 'none'}; subject tracked: ${!!c.mask?.assetId}${c.mask?.invert ? ' (selection inverted: everything except the subject)' : ''}; camera tracked: ${!!c.camera?.assetId}; stabilized: ${!!c.stab && c.stab.on !== false}; pinned to a surface: ${!!c.follow}${c.type === 'shape' ? `; shape: ${c.shape?.kind} ${Math.round(c.shape?.w || 0)}×${Math.round(c.shape?.h || 0)} fill ${c.shape?.fillOn === false ? 'off' : c.shape?.fill} outline ${c.shape?.strokeOn ? c.shape.stroke : 'off'}` : ''}; green screen: ${(() => { const k = (c.effects || []).find((e) => e.type === 'chromakey'); return k ? 'on' + (k.params?.protect ? ', the AI-selected subject is kept whole' : '') : 'off'; })()}; masks: ${(c.masks || []).length}; motion blur: ${!!c.motionBlur?.on}; wiggle: ${c.wiggle?.on ? 'on' : 'off'}; blend: ${c.blend || 'normal'}; clip length ${c.dur.toFixed(2)} s; animated values: ${Object.keys(c.keyframes || {}).filter((k) => c.keyframes[k]?.length).map((k) => propName(c, k) + ' (' + k + ')').join(', ') || 'none'}.` : 'No clip selected.'; },
    aiTools: () => [
      { ...syncAiTool(E), mutates: true },
      proxyAiTool(E),
      { name: 'add_effect', title: 'Add an effect', description: 'Add an effect to the selected clip (or the clip under the playhead). Optional params override defaults.', parameters: { type: 'object', properties: { effect: { type: 'string', enum: EFFECTS.map((f) => f.id) }, params: { type: 'object' } }, required: ['effect'] }, mutates: true, summarize: (a) => effectById(a.effect)?.name || a.effect, run: async (a) => { const c = target(); if (!c) return { error: 'No clip' }; const fx = effectById(a.effect); if (!fx) return { error: 'Unknown effect' }; E.edit('AI effect', () => { (c.effects ||= []).push({ id: uid('fx'), type: fx.id, params: { ...defaultParams(fx), ...(a.params || {}) }, enabled: true }); }); return { ok: true, needsTracking: fx.needsMask && !c.mask?.assetId }; } },
      { name: 'track_camera', title: 'Track the camera', description: 'Analyze the camera motion of the selected video clip (or the one under the playhead), so things can be pinned to surfaces in it or it can be stabilized.', parameters: { type: 'object', properties: {} }, mutates: true, run: async () => { const c = cameraTarget(); if (!c) return { error: 'No video clip selected or under the playhead' }; const r = await trackCamera(E, c); return r ? { ok: true, frames: r.count } : { error: 'Tracking failed or was cancelled' }; } },
      { name: 'stabilize', title: 'Stabilize a shaky clip', description: 'Steady the selected video clip. smoothness: seconds of motion smoothing, 0.1 to 3 (default 0.6).', parameters: { type: 'object', properties: { smoothness: { type: 'number' } } }, mutates: true, run: async (a) => { const c = cameraTarget(); if (!c) return { error: 'No video clip selected or under the playhead' }; const r = await stabilizeClip(E, c, { smooth: a.smoothness ? clamp(+a.smoothness, 0.1, 3) : undefined }); E.refresh(); return r ? { ok: true, zoom: r.zoom } : { error: 'Stabilizing failed or was cancelled' }; } },
      { name: 'apply_preset', title: 'Apply an effects preset', description: 'Presets: ' + EFFECT_PRESETS.map((p) => p.id).join(', '), parameters: { type: 'object', properties: { preset: { type: 'string' } }, required: ['preset'] }, mutates: true, run: async (a) => { const p = EFFECT_PRESETS.find((x) => x.id === a.preset); if (!p) return { error: 'Unknown preset' }; applyPreset(p); return { ok: true }; } },
      { name: 'invert_selection', title: 'Invert the selection', description: 'Invert what is selected in the selected clip: with a subject picked by AI Select, everything except the subject becomes the selection (AI effects such as background blur or remove background then work on the other part); otherwise the clip\'s masks are inverted. inverted: true or false sets it, leave it out to switch.',
        parameters: { type: 'object', properties: { inverted: { type: 'boolean' } } }, mutates: true,
        run: async (a) => {
          const c = target(); if (!c) return { error: 'Select a clip first' };
          if (c.mask?.assetId) { invertSubject(c, a.inverted ?? !c.mask.invert); return { ok: true, what: 'AI-selected subject', inverted: !!c.mask.invert }; }
          if (maskActive(c)) { const v = a.inverted ?? !c.maskInvert; if (!!c.maskInvert !== v) E.edit('Invert masks', () => { c.maskInvert = v; }, { merge: false }); return { ok: true, what: 'masks', inverted: !!c.maskInvert }; }
          return { error: 'Nothing is selected in this clip. Use AI Select on a person, animal or object, or add a mask (add_mask), then invert it.' };
        } },
      { name: 'green_screen', title: 'Remove the green screen', description: 'Detect the screen color of the selected video or image clip (or the one under the playhead) and remove it. keep_subject: true keeps the subject picked with AI Select whole, so green light reflected on a person is not removed or tinted; false applies the key to everything again. Fine-tuning, each 0-100 and optional: gamma (50 leaves the matte as measured; higher removes more of the see-through haze the screen leaves, lower keeps hair, motion blur and glass more solid), clean_background (clears faint leftovers such as specks and wrinkles), solid_subject (fills see-through spots in the subject), spill (removes green or blue light that bounced onto the subject). preset: ' + KEY_PRESETS.map((pr) => `${pr.id} (${pr.name.toLowerCase()})`).join(', ') + '. Change only what the person asked for.',
        parameters: { type: 'object', properties: { keep_subject: { type: 'boolean' }, preset: { type: 'string', enum: KEY_PRESETS.map((pr) => pr.id) }, gamma: { type: 'number' }, clean_background: { type: 'number' }, solid_subject: { type: 'number' }, spill: { type: 'number' } } }, mutates: true,
        run: async (a) => {
          const c = target(); if (!c || (c.type !== 'video' && c.type !== 'image')) return { error: 'Select a video or image clip filmed in front of a green or blue screen' };
          if (!c.effects?.some((e) => e.type === 'chromakey')) await greenScreen();
          let note;
          if (a.keep_subject === true && !c.mask?.assetId) note = 'The subject has not been picked yet. Tell the person to right-click them in the preview and choose Exclude from green screen (it asks them to click the subject), or use AI Select first.';
          else if (a.keep_subject != null) excludeFromKey(c, !!a.keep_subject);
          const fx = c.effects?.find((e) => e.type === 'chromakey');
          const pr = KEY_PRESETS.find((q) => q.id === a.preset); const num = (v) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.max(0, Math.min(100, +v)) : undefined);
          const set = { ...(pr?.params || {}), ...Object.fromEntries([['gamma', a.gamma], ['clean', a.clean_background], ['solid', a.solid_subject], ['spill', a.spill]].map(([k, v]) => [k, num(v)]).filter(([, v]) => v !== undefined)) };
          if (fx && Object.keys(set).length) E.edit('Green screen settings', () => { Object.assign(fx.params, set); }, { merge: false });
          return { ok: !!fx, key: fx?.params.key, keep_subject: !!fx?.params.protect, gamma: fx?.params.gamma, clean_background: fx?.params.clean, solid_subject: fx?.params.solid, spill: fx?.params.spill, ...(pr ? { preset: pr.name } : {}), ...(note ? { note } : {}) };
        } },
      { name: 'add_shape', title: 'Add a shape', description: 'Add a shape layer at the playhead. kind: ' + SHAPE_KINDS.map((k) => k.id).join(', ') + '. x, y: center in pixels from the frame center (y down). width, height in pixels. fill and outline: #rrggbb (giving outline turns the outline on). roundness: corner radius px. draw_on: animate it drawing itself on. duration: seconds (default 5).',
        parameters: { type: 'object', properties: { kind: { type: 'string', enum: SHAPE_KINDS.map((k) => k.id) }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, fill: { type: 'string' }, outline: { type: 'string' }, outline_width: { type: 'number' }, roundness: { type: 'number' }, draw_on: { type: 'boolean' }, duration: { type: 'number' } }, required: ['kind'] }, mutates: true,
        run: async (a) => {
          if (!SHAPE_KINDS.some((k) => k.id === a.kind)) return { error: 'Unknown shape kind' };
          const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
          const shape = {}; if (a.width > 0) shape.w = Math.min(4000, a.width); if (a.height > 0) shape.h = Math.min(4000, a.height);
          if (hex(a.fill)) { shape.fill = hex(a.fill); shape.fillOn = true; } if (hex(a.outline)) { shape.stroke = hex(a.outline); shape.strokeOn = true; } if (a.outline_width > 0) { shape.strokeWidth = Math.min(200, a.outline_width); shape.strokeOn = true; }
          if (a.roundness >= 0) shape.radius = Math.min(600, a.roundness);
          const c = addShape(E, a.kind, { x: a.x || 0, y: a.y || 0, shape, dur: a.duration > 0 ? Math.min(600, a.duration) : 5 });
          if (a.draw_on) drawOn(E, c, 'on');
          return { ok: true, clip: c.id, kind: a.kind, size: [c.shape.w, c.shape.h] };
        } },
      { name: 'add_mask', title: 'Mask the selected clip', description: 'Show only part of the selected clip (or the clip under the playhead). shape: rect or ellipse. x, y, width, height: the area as fractions 0..1 of the clip\'s own picture (default: centered, 60% wide and high). feather: soft edge in pixels. invert: show everything outside instead. mode: add, subtract, intersect, difference.',
        parameters: { type: 'object', properties: { shape: { type: 'string', enum: ['rect', 'ellipse'] }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, feather: { type: 'number' }, invert: { type: 'boolean' }, mode: { type: 'string', enum: ['add', 'subtract', 'intersect', 'difference'] } } }, mutates: true,
        run: async (a) => {
          const c = target(); if (!c) return { error: 'No clip selected or under the playhead' };
          const w = clamp(a.width ?? 0.6, 0.01, 1), hh = clamp(a.height ?? 0.6, 0.01, 1); const x0 = clamp(a.x ?? (1 - w) / 2, -1, 2), y0 = clamp(a.y ?? (1 - hh) / 2, -1, 2);
          const pts = maskShape(a.shape === 'rect' ? 'rect' : 'ellipse', { x0, y0, x1: x0 + w, y1: y0 + hh });
          E.edit('Add mask', () => { c.masks ||= []; c.masks.push({ id: uid('mk'), name: 'Mask ' + (c.masks.length + 1), mode: a.mode || 'add', points: pts, feather: clamp(a.feather || 0, 0, 1000), expand: 0, opacity: 1, invert: !!a.invert, on: true }); }, { merge: false });
          E.select([c.id]); return { ok: true, clip: c.id, masks: c.masks.length };
        } },
      { name: 'animate', title: 'Animate the clip', description: 'One-click animation for the selected clip, added as keyframes. Presets: ' + ANIM_PRESETS.map((p) => `${p.id} (${p.label})`).join(', ') + '.',
        parameters: { type: 'object', properties: { preset: { type: 'string', enum: ANIM_PRESETS.map((p) => p.id) } }, required: ['preset'] }, mutates: true,
        run: async (a) => { const c = target(); if (!c) return { error: 'No clip selected or under the playhead' }; if (!applyAnimPreset(E, c, a.preset)) return { error: 'Unknown preset' }; E.select([c.id]); return { ok: true, clip: c.id, animated: Object.keys(c.keyframes || {}) }; } },
      { name: 'set_keyframe', title: 'Set a keyframe', description: 'Animate a value of the selected clip. property: transform.x / transform.y (pixels from the frame center, y down), transform.scale (1 = 100%), transform.rotation (degrees), transform.opacity (0..1), shape.w, shape.h, shape.radius, shape.strokeWidth, shape.trimStart / shape.trimEnd / shape.trimOffset (percent), shape.fill / shape.stroke (#rrggbb), wiggle.pos, or fx.<effect id on the clip>.<param>. time: seconds from the clip start. ease: how it moves from this keyframe to the next: ' + EASE_PRESETS.map((p) => p.id).join(', ') + '.',
        parameters: { type: 'object', properties: { property: { type: 'string' }, time: { type: 'number' }, value: {}, ease: { type: 'string', enum: EASE_PRESETS.map((p) => p.id) } }, required: ['property', 'time', 'value'] }, mutates: true,
        run: async (a) => {
          const c = target(); if (!c) return { error: 'No clip selected or under the playhead' };
          if (!/^(transform\.(x|y|scale|rotation|opacity)|shape\.[a-zA-Z0-9]+|wiggle\.(freq|pos|rot|scale)|fx\.[^.]+\.[^.]+|mask\.[^.]+\.(feather|expand|opacity))$/.test(a.property || '')) return { error: 'Unknown property' };
          let v = a.value; if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) v = +v;
          if (typeof v !== 'number' && !(typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) return { error: 'value must be a number or a #rrggbb color' };
          const t = clamp(+a.time || 0, 0, c.dur);
          E.edit('Keyframe', () => { setKeyframe(c, a.property, t, v, a.ease || 'ease'); if (a.ease) { const k = c.keyframes[a.property].find((q) => Math.abs(q.t - t) < 1 / 60); if (k) { k.ease = a.ease; delete k.bz; } } }, { merge: false });
          E.select([c.id]); return { ok: true, property: a.property, keyframes: c.keyframes[a.property].map((k) => ({ t: +k.t.toFixed(3), v: k.v, ease: k.ease })) };
        } },
      { name: 'set_motion', title: 'Motion blur and wiggle', description: 'For the selected clip. motion_blur: true or false; shutter: angle in degrees (180 looks like film, up to 720). wiggle: off, ' + WIGGLE_PRESETS.map((w) => w.id).join(', ') + ' or custom; wiggle_speed (per second), wiggle_move (pixels), wiggle_turn (degrees), wiggle_zoom (percent).',
        parameters: { type: 'object', properties: { motion_blur: { type: 'boolean' }, shutter: { type: 'number' }, wiggle: { type: 'string', enum: ['off', 'custom', ...WIGGLE_PRESETS.map((w) => w.id)] }, wiggle_speed: { type: 'number' }, wiggle_move: { type: 'number' }, wiggle_turn: { type: 'number' }, wiggle_zoom: { type: 'number' } } }, mutates: true,
        run: async (a) => {
          const c = target(); if (!c) return { error: 'No clip selected or under the playhead' };
          E.edit('Motion', () => {
            if (a.motion_blur != null || a.shutter != null) c.motionBlur = { shutter: 180, ...(c.motionBlur || {}), on: a.motion_blur ?? true, ...(a.shutter ? { shutter: clamp(a.shutter, 15, 720) } : {}) };
            if (a.wiggle === 'off') { if (c.wiggle) c.wiggle.on = false; }
            else if (a.wiggle || a.wiggle_speed != null || a.wiggle_move != null || a.wiggle_turn != null || a.wiggle_zoom != null) {
              const pre = WIGGLE_PRESETS.find((w) => w.id === a.wiggle)?.w || {};
              c.wiggle = { freq: 1.4, pos: 10, rot: 0.6, scale: 0.8, seed: 1, ...(c.wiggle || {}), ...pre, on: true };
              if (a.wiggle_speed != null) c.wiggle.freq = clamp(a.wiggle_speed, 0.05, 30); if (a.wiggle_move != null) c.wiggle.pos = clamp(a.wiggle_move, 0, 1000); if (a.wiggle_turn != null) c.wiggle.rot = clamp(a.wiggle_turn, 0, 180); if (a.wiggle_zoom != null) c.wiggle.scale = clamp(a.wiggle_zoom, 0, 100);
            }
          });
          E.select([c.id]); return { ok: true, motion_blur: !!c.motionBlur?.on, shutter: c.motionBlur?.shutter, wiggle: c.wiggle?.on ? { speed: c.wiggle.freq, move: c.wiggle.pos, turn: c.wiggle.rot, zoom: c.wiggle.scale } : 'off' };
        } },
      { name: 'set_blend_mode', title: 'Set the blend mode', description: 'How the selected clip mixes with the layers below it.', parameters: { type: 'object', properties: { mode: { type: 'string', enum: BLEND_MODES.map(([v]) => v) } }, required: ['mode'] }, mutates: true,
        run: async (a) => { const c = target(); if (!c) return { error: 'No clip selected or under the playhead' }; if (!BLEND_MODES.some(([v]) => v === a.mode)) return { error: 'Unknown blend mode' }; E.edit('Blend mode', () => { c.blend = a.mode; }); return { ok: true, blend: a.mode }; } },
      { name: 'animate_letters', title: 'Animate text letter by letter', description: 'For the selected text clip: letters, words or lines appear one after another. style: ' + TEXT_ANIMATORS.map(([v]) => v).join(', ') + '. by: char, word or line. speed: seconds each one takes (default 0.5). delay: seconds between them (default 0.05). order: forward, backward, center, random. out: also animate out at the end.',
        parameters: { type: 'object', properties: { style: { type: 'string', enum: TEXT_ANIMATORS.map(([v]) => v) }, by: { type: 'string', enum: ['char', 'word', 'line'] }, speed: { type: 'number' }, delay: { type: 'number' }, order: { type: 'string', enum: ['forward', 'backward', 'center', 'random'] }, out: { type: 'boolean' } }, required: ['style'] }, mutates: true,
        run: async (a) => {
          const c = E.primary()?.type === 'text' ? E.primary() : E.seq.clips.find((x) => x.type === 'text' && E.engine.time >= x.start && E.engine.time < clipEnd(x));
          if (!c) return { error: 'Select a text clip first' };
          E.edit('Letter animation', () => { const t = c.text ||= {}; t.animator = a.style === 'none' ? null : { by: a.by || 'char', speed: clamp(a.speed ?? 0.5, 0.02, 5), stagger: clamp(a.delay ?? 0.05, 0, 2), order: a.order || 'forward', out: !!a.out, type: a.style }; }, { merge: false });
          E.select([c.id]); return { ok: true, clip: c.id, animator: c.text.animator };
        } },
    ],
  };
}
