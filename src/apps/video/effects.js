// Enterprise Effects: green screen, AI effects, particles, stylized looks and keyframe animation.
// Opens the same timeline as Enterprise Video.
import { h, clear, uid, fmtTime, clamp, drag as dragHelper } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, tabs, textInput, toggle, select, colorInput, section, emptyState, toast, sep, slider } from '../../core/ui.js';
import { createEditor } from './editor.js';
import { EFFECTS, EFFECT_CATEGORIES, EFFECT_PRESETS, AI_LOOKS, effectById, defaultParams } from './effects-lib.js';
import { learn } from '../../core/learn.js';
import { inspectorHeader, textSection, transformSection, propSlider, colorSection, elementSection } from './panels.js';
import { autoColor } from './ai-video.js';
import { trackCamera, stabilizeClip, pinToSurface, drawTrackPoints, cameraSection } from './camera.js';
import { exportDialog } from './export.js';
import { proColorSection } from './color-pro.js';
import { engineMenu, engineLabel, currentEngine } from '../../vision/aiselect.js';
import { createSmartPreview } from './smart-preview.js';
import { clipEnd, hasKeyframes, evalProp } from './sequence.js';

export default async function create(ctx) {
  const ed = await createEditor(ctx, 'effects');
  const { E } = ed; const { shell } = ctx;
  let search = '';

  /* ---------- Toolbar ---------- */
  const aiSelBtn = button({ icon: 'ai-select', label: 'AI Select', size: 'sm', title: 'Point at a person, animal or object in the preview and click to track it. Right-click to choose the AI.', onClick: () => startAISelect() });
  aiSelBtn.addEventListener('contextmenu', (e) => contextMenu(e, engineMenu(() => toast('AI Select will use ' + engineLabel()))));
  ed.toolbar.append(
    iconBtn('undo-2', 'Undo (Ctrl+Z)', () => ed.undo()), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => ed.redo()), sep(),
    button({ icon: 'mouse-pointer-2', label: 'Select', size: 'sm', onClick: () => E.setTool('select') }), aiSelBtn,
    button({ icon: 'move-3d', label: 'Camera', size: 'sm', iconRight: 'chevron-down', title: 'Camera tracking: pin text or images to surfaces in the shot, or stabilize it', onClick: (e) => dropdown(e.currentTarget, cameraMenu()) }),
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
  const smart = createSmartPreview(E, ed);
  function startAISelect() { E.setTool('aiselect'); toast((currentEngine() === 'smart' ? 'AI Select: point at a person, animal or object in the preview to see it in blue, then click to track it (or drag a box around it).' : 'AI Select: click the person or object in the preview.') + ' (' + engineLabel() + ')', { ms: 5000 }); }
  E.onTool = (t) => { aiSelBtn.classList.toggle('active', t === 'aiselect'); if (t !== 'surface') pinBox = null; if (t !== 'aiselect') smart.reset(); };
  E.onPreviewHover = (p) => { if (E.tool === 'aiselect') smart.hover(p); };
  // Animate the ants and the preview's moving dashes while they show.
  let animating = false;
  const animate = () => { if (!animating) { animating = true; requestAnimationFrame(function tick() { if (shell.current !== 'effects' || document.hidden || !needsAnim()) { animating = false; return; } ed.overlayDraw(); requestAnimationFrame(tick); }); } };
  let wantAnim = false; const needsAnim = () => wantAnim;
  const hint = (x, text) => { const d = devicePixelRatio; x.font = `600 ${13 * d}px Inter, sans-serif`; const w = x.measureText(text).width; x.fillStyle = 'rgba(8,12,18,.72)'; x.fillRect(8 * d, 8 * d, w + 16 * d, 26 * d); x.fillStyle = '#4fd1ff'; x.fillText(text, 16 * d, 26 * d); };
  E.drawToolOverlay = (x, cv) => {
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
  };
  E.onPreviewContext = (e) => { if (E.tool === 'aiselect') contextMenu(e, engineMenu(() => toast('AI Select will use ' + engineLabel()))); else if (E.tool === 'surface') E.setTool('select'); else { const c = E.primary(); if (c) contextMenu(e, ed.clipMenu(c)); } };
  E.onPreviewPointer = async (e, p) => {
    if (E.tool === 'surface') return surfacePointer(e, p);
    if (E.tool === 'aiselect') smart.pointer(e, p);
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
    if (!c) { host.append(h('div.ed-insp-head', icon('wand-sparkles', 16), 'Effects'), h('div.ed-insp-empty', 'Select a clip on the timeline, then click an effect on the left to add it.', h('br'), h('br'), 'Use AI Select to track a person for AI effects like background blur.')); return; }
    host.append(inspectorHeader(E, c));
    if (c.type === 'audio') { host.append(h('div.ed-insp-empty', 'Audio clips have no visual effects. Try Enterprise Music to clean them up.')); return; }
    if (c.type === 'text') host.append(textSection(E, c)); // type here (pinned text too)
    // AI mask status (video clips)
    if (c.type === 'video') host.append(section('AI Select', [
      c.mask?.assetId ? h('div.row', icon('circle-check', 14), h('span.grow', `Subject tracked (${c.mask.count} frames)`), button({ label: 'Re-track', size: 'sm', onClick: startAISelect }), iconBtn('trash-2', 'Remove tracking', () => E.edit('Remove tracking', () => { delete c.mask; }), { size: 'sm' }))
        : h('div.stack', h('div.small.muted', 'Track a person, animal or object to use AI effects (background blur, remove background, color pop, glow, spotlight).'), h('div.row', button({ label: 'AI Select subject', icon: 'ai-select', size: 'sm', variant: 'primary', onClick: startAISelect }), button({ label: engineLabel(), size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, engineMenu(() => E.refresh()), { minWidth: 330 }) }))),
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
    const cam = cameraSection(E, c, { onPin: () => startPin(c) }); if (cam) host.append(cam);
    host.append(transformSection(E, c, { keyframes: true }));
    const el = elementSection(E, c); if (el) host.append(el);
    host.append(section('Blend', [select({ options: ['normal', 'add', 'screen', 'multiply', 'overlay', 'lighten', 'darken', 'difference'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })), value: c.blend || 'normal', onChange: (v) => E.edit('Blend mode', () => { c.blend = v; }) }), h('div.small.muted', 'Screen or Add make particles and light leaks glow over the clip below.')], { open: false }));
    if (c.type === 'video' || c.type === 'image' || c.type === 'adjustment') host.append(colorSection(E, c, { onAuto: () => autoColor(E, c) }), proColorSection(E, c));
    host.append(h('div.pad.small.muted', 'Keyframes: click the diamond next to a value to animate it from the playhead position.'));
  };

  E.extraClipMenu = (c) => c.type === 'video' ? ['-', { label: c.camera ? 'Re-track camera' : 'Track camera', icon: 'move-3d', onClick: () => trackCamera(E, c) }, { label: 'Pin text or an image to a surface…', icon: 'land-plot', onClick: () => startPin(c) }, { label: 'Stabilize', icon: 'focus', onClick: async () => { await stabilizeClip(E, c); E.refresh(); } }] : c.follow ? ['-', { label: 'Unpin from surface', icon: 'locate-fixed', onClick: () => E.edit('Unpin', () => { delete c.follow; }) }] : [];

  ed.empty.append(emptyState({ icon: 'wand-sparkles', title: 'Add effects to your video', text: 'Effects works on the same timeline as Enterprise Video. Add clips there (or import here), then select a clip and add green screen, AI effects, glows, glitches and particles.', actions: [button({ label: 'Open Enterprise Video', icon: 'clapperboard', variant: 'primary', onClick: () => shell.open('video') }), button({ label: 'Import media', icon: 'upload', onClick: ed.importMedia })] }));

  renderLeft();
  return {
    el: ed.el,
    editor: E, // the shared editor API (timeline, engine, selection)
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
      { label: 'Camera', items: () => cameraMenu() },
      { label: 'AI', items: [{ label: 'AI Select & track subject', icon: 'ai-select', onClick: startAISelect }, { label: 'Choose the AI', icon: 'brain', submenu: () => engineMenu(), subWidth: 330 }, '-', ...EFFECTS.filter((f) => f.cat === 'AI').map((f) => ({ label: f.name, onClick: () => addEffect(f.id) })), '-', { label: 'Green screen (auto)', icon: 'droplet', onClick: greenScreen }] },
    ],
    commands: [
      { id: 'fx.greenscreen', title: 'Remove green screen', icon: 'droplet', keywords: ['chroma key', 'green screen', 'blue screen', 'background'], run: greenScreen },
      { id: 'fx.aiselect', title: 'AI Select: track a person', icon: 'ai-select', keywords: ['subject', 'mask', 'person', 'rotoscope'], run: startAISelect },
      { id: 'fx.trackcam', title: 'Track camera motion', icon: 'move-3d', keywords: ['camera tracker', 'match move', 'motion tracking', 'planar tracking'], run: () => { const c = cameraTarget(); if (c) trackCamera(E, c); else toast('Put a video clip under the playhead first.', { kind: 'warn' }); } },
      { id: 'fx.pin', title: 'Pin text or an image to a surface in the video', icon: 'land-plot', keywords: ['corner pin', 'planar tracking', 'attach', 'stick', 'wall', 'sign'], run: () => startPin() },
      { id: 'fx.stabilize', title: 'Stabilize shaky video', icon: 'focus', keywords: ['steady', 'shake', 'warp stabilizer', 'handheld'], run: async () => { const c = cameraTarget(); if (c) { await stabilizeClip(E, c); E.refresh(); } else toast('Put a video clip under the playhead first.', { kind: 'warn' }); } },
      { id: 'fx.blurbg', title: 'Blur video background (AI)', icon: 'focus', keywords: ['background blur', 'portrait', 'bokeh'], run: () => addEffect('ai_bgblur') },
      { id: 'fx.glitch', title: 'Add glitch effect', keywords: ['glitch', 'distortion'], run: () => addEffect('glitch') },
      { id: 'fx.glow', title: 'Add glow', keywords: ['bloom', 'glow'], run: () => addEffect('glow') },
    ],
    aiPlaceholder: 'Describe an effect, e.g. “make it look like an old film”…',
    aiSuggestions: ['Make this clip look like a 90s VHS tape', 'Blur the background behind the person', 'Add snow falling', 'How do I animate the zoom?'],
    aiGuide: 'You can add effects to clips with tools. Effects ids: ' + EFFECTS.map((f) => f.id).join(', ') + '.',
    getContext: () => { const c = E.primary(); return c ? `Selected clip ${c.id} (${c.type}) with effects: ${(c.effects || []).map((e) => e.type).join(', ') || 'none'}; subject tracked: ${!!c.mask?.assetId}; camera tracked: ${!!c.camera?.assetId}; stabilized: ${!!c.stab && c.stab.on !== false}; pinned to a surface: ${!!c.follow}.` : 'No clip selected.'; },
    aiTools: () => [
      { name: 'add_effect', title: 'Add an effect', description: 'Add an effect to the selected clip (or the clip under the playhead). Optional params override defaults.', parameters: { type: 'object', properties: { effect: { type: 'string', enum: EFFECTS.map((f) => f.id) }, params: { type: 'object' } }, required: ['effect'] }, mutates: true, summarize: (a) => effectById(a.effect)?.name || a.effect, run: async (a) => { const c = target(); if (!c) return { error: 'No clip' }; const fx = effectById(a.effect); if (!fx) return { error: 'Unknown effect' }; E.edit('AI effect', () => { (c.effects ||= []).push({ id: uid('fx'), type: fx.id, params: { ...defaultParams(fx), ...(a.params || {}) }, enabled: true }); }); return { ok: true, needsTracking: fx.needsMask && !c.mask?.assetId }; } },
      { name: 'track_camera', title: 'Track the camera', description: 'Analyze the camera motion of the selected video clip (or the one under the playhead), so things can be pinned to surfaces in it or it can be stabilized.', parameters: { type: 'object', properties: {} }, mutates: true, run: async () => { const c = cameraTarget(); if (!c) return { error: 'No video clip selected or under the playhead' }; const r = await trackCamera(E, c); return r ? { ok: true, frames: r.count } : { error: 'Tracking failed or was cancelled' }; } },
      { name: 'stabilize', title: 'Stabilize a shaky clip', description: 'Steady the selected video clip. smoothness: seconds of motion smoothing, 0.1 to 3 (default 0.6).', parameters: { type: 'object', properties: { smoothness: { type: 'number' } } }, mutates: true, run: async (a) => { const c = cameraTarget(); if (!c) return { error: 'No video clip selected or under the playhead' }; const r = await stabilizeClip(E, c, { smooth: a.smoothness ? clamp(+a.smoothness, 0.1, 3) : undefined }); E.refresh(); return r ? { ok: true, zoom: r.zoom } : { error: 'Stabilizing failed or was cancelled' }; } },
      { name: 'apply_preset', title: 'Apply an effects preset', description: 'Presets: ' + EFFECT_PRESETS.map((p) => p.id).join(', '), parameters: { type: 'object', properties: { preset: { type: 'string' } }, required: ['preset'] }, mutates: true, run: async (a) => { const p = EFFECT_PRESETS.find((x) => x.id === a.preset); if (!p) return { error: 'Unknown preset' }; applyPreset(p); return { ok: true }; } },
    ],
  };
}
