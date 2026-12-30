// Enterprise 3D: model, sculpt and animate scenes, then render images, animation videos and turntables.
// On a desktop-size screen it opens in the Studio workspace (studio-ui.js); phones, tablets and small windows keep the
// simple layout, which anyone can also choose from the workspace menu.
import { h } from '../../core/dom.js';
import { button, iconBtn, select, dropdown, modal, ask, toast, slider, toggle, sep, progress, field } from '../../core/ui.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { createSceneEditor } from './scene-editor.js';
import { newRecord, PRIMITIVES, MATERIAL_PRESETS } from './build.js';
import { GENERATORS } from './templates.js';
import { createStudio } from './studio-ui.js';

const SIZES = [['1920x1080', 'HD 1920 × 1080'], ['3840x2160', '4K 3840 × 2160'], ['1280x720', '1280 × 720'], ['1080x1080', 'Square 1080'], ['1080x1920', 'Vertical 1080 × 1920']];

export default async function create(ctx) {
  const { project, shell, platform } = ctx;
  const R = { size: '1920x1080', transparent: false, seconds: 6, video: '1280x720' };
  let studio = null; // the Studio workspace, made once the editor exists
  const E = createSceneEditor(ctx, {
    mode: '3d',
    keyGuard: (e) => !!studio?.keyGuard(e),
    onTime: (t, playing) => studio?.onTime(t, playing),
    onStatus: () => studio?.onStatus(),
    onValues: (r) => studio?.onValues(r),
    onEdit: (label) => studio?.onEdit(label),
    toolbarItems: () => [sep(),
      button({ icon: 'sparkles', label: 'AI', title: 'AI helpers', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 260 }) })],
    toolbarRight: () => [iconBtn('download', 'Export 3D model', (e) => dropdown(e.currentTarget, E.exportMenu(), { alignRight: true, minWidth: 250 }), { size: 'sm' }), button({ icon: 'aperture', label: 'Render', size: 'sm', variant: 'primary', onClick: () => renderImage() })],
    rightTabs: () => [{ id: 'render', label: 'Render', render: renderPanel }],
    prepareScene: (s) => { // the look you told the AI you like (Settings → General shows what it learned)
      const look = learn.pref('3d.renderLook', 'natural'); s.settings = { ...s.settings };
      if (look === 'clean') s.settings.ao = false; else if (look === 'cinematic') { s.settings.dof = true; s.settings.dofBlur ??= 0.4; }
    },
    rendered: () => learn.signal('3d.render'),
  });

  studio = createStudio({ E, ctx, settings: ctx.settings, renderImage: () => renderImage(), turntable: () => turntable(), aiMenu: () => aiMenu() });
  studio.apply();

  /* ---------- Rendering ---------- */
  function renderPanel() {
    const box = h('div');
    const sec = (title, ...kids) => h('div.se-sec', h('div.se-sec-h', h('span.grow', title)), ...kids);
    const S = E.doc.settings || {}; const set = (label, fn, o = {}) => E.edit(label, () => { E.doc.settings = { ...E.doc.settings }; fn(E.doc.settings); }, o);
    const focusable = E.doc.objects.filter((o) => ['mesh', 'character', 'model'].includes(o.type));
    box.append(
      sec('Picture quality',
        h('label.row.small', { title: 'Darkens creases and the places where objects meet, like real light does' }, toggle({ value: S.ao !== false, onChange: (v) => set(v ? 'Contact shadows on' : 'Contact shadows off', (st) => { st.ao = v; }) }), 'Soft contact shadows'),
        S.ao !== false ? slider({ label: 'Strength', min: 0, max: 2, step: 0.05, value: S.aoStrength ?? 1, format: (v) => Math.round(v * 100) + '%', reset: 1, onInput: (v) => set('Contact shadow strength', (st) => { st.aoStrength = v; }, { merge: true, soft: true }) }).el : null,
        h('label.row.small', { title: 'Keeps one thing sharp and softly blurs what is nearer or farther, like a camera lens' }, toggle({ value: !!S.dof, onChange: (v) => set(v ? 'Depth of field on' : 'Depth of field off', (st) => { st.dof = v; }) }), 'Depth of field'),
        S.dof ? field('Focus on', select({ options: [{ value: '', label: 'The middle of the picture' }, ...focusable.map((o) => ({ value: o.id, label: o.name }))], value: focusable.some((o) => o.id === S.dofFocus) ? S.dofFocus : '', onChange: (v) => set('Focus', (st) => { if (v) st.dofFocus = v; else delete st.dofFocus; }) })) : null,
        S.dof ? slider({ label: 'Blur', min: 0, max: 100, step: 1, value: Math.round((S.dofBlur ?? 0.5) * 100), unit: '%', reset: 50, onInput: (v) => set('Blur amount', (st) => { st.dofBlur = v / 100; }, { merge: true, soft: true }) }).el : null,
        h('div.small.muted', 'Used by Render image, Render animation and turntables.')),
      sec('Still image', select({ options: SIZES.map(([value, label]) => ({ value, label })), value: R.size, onChange: (v) => (R.size = v) }),
        h('label.row.small', toggle({ value: R.transparent, onChange: (v) => (R.transparent = v) }), 'Transparent background'),
        button({ icon: 'aperture', label: 'Render image', variant: 'primary', onClick: () => renderImage() }),
        h('div.small.muted', 'Renders from the current view with soft shadows, glow and smooth edges.')),
      sec('Animation video', h('div.small.muted', 'Films the animation on the timeline below, through a camera or from the view you see.'),
        button({ icon: 'clapperboard', label: 'Render animation…', variant: 'primary', onClick: () => E.renderAnimationDialog() }),
        h('div.row.wrap', button({ icon: 'camera', label: 'Camera to this view', size: 'sm', title: 'Puts the camera where your view is (a key at the playhead)', onClick: () => E.cameraFromView() }), button({ icon: 'scan-eye', label: 'Look through', size: 'sm', variant: 'ghost', onClick: () => E.toggleLookThrough() }))),
      sec('Turntable video', slider({ label: 'Length', min: 3, max: 20, value: R.seconds, unit: ' s', onInput: (v) => (R.seconds = v) }).el,
        select({ options: [{ value: '1280x720', label: '720p' }, { value: '1920x1080', label: '1080p' }, { value: '1080x1080', label: 'Square' }, { value: '1080x1920', label: 'Vertical (phone)' }], value: R.video, onChange: (v) => (R.video = v) }),
        button({ icon: 'video', label: 'Record turntable', onClick: () => turntable() }),
        h('div.small.muted', 'The camera circles the scene while animations play. Great for showing models off in Enterprise Video.')),
      sec('Quick send', button({ icon: 'image', label: 'Edit this view in Photo', size: 'sm', onClick: async () => shell.send('photo', { kind: 'image', blob: await E.vp.renderImage({ width: 1920, height: 1080 }), name: E.doc.name }) }),
        button({ icon: 'presentation', label: 'Put this view on a slide', size: 'sm', onClick: async () => shell.send('presents', { kind: 'image', blob: await E.vp.renderImage({ width: 1920, height: 1080 }), name: E.doc.name }) })));
    return box;
  }
  async function renderImage() {
    const [w, hh] = R.size.split('x').map(Number); const done = toast('Rendering…', { ms: 0 });
    try {
      const blob = await E.vp.renderImage({ width: w, height: hh, transparent: R.transparent }); done(); learn.signal('3d.render');
      const url = URL.createObjectURL(blob); const name = `${E.doc.name} render.png`;
      modal({ title: 'Your render', width: 860, body: h('img', { src: url, style: `width:100%;border-radius:8px;${R.transparent ? 'background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 50%/20px 20px' : ''}` }), onClose: () => setTimeout(() => URL.revokeObjectURL(url), 500),
        actions: [{ label: 'Save PNG', icon: 'download', onClick: () => { platform.download(blob, name); return false; } }, { label: 'Add to media library', icon: 'folder-plus', onClick: async () => { await project.assets.add(blob, { name }); toast('Added to the media library', { kind: 'ok' }); return false; } }, { label: 'Edit in Photo', icon: 'image', primary: true, onClick: () => shell.send('photo', { kind: 'image', blob, name }) }] });
    } catch (e) { done(); toast('Render failed: ' + e.message, { kind: 'error' }); }
  }
  async function turntable() {
    const [w, hh] = R.video.split('x').map(Number); const p = progress({ title: 'Recording turntable…' });
    try {
      const blob = await E.vp.recordTurntable({ seconds: R.seconds, width: w, height: hh, onProgress: (f) => p.set(f, `${Math.round(f * 100)}%`), signal: p.signal }); p.close();
      if (p.cancelled) return; learn.signal('3d.render');
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'; const name = `${E.doc.name} turntable.${ext}`; const url = URL.createObjectURL(blob);
      modal({ title: 'Turntable video', width: 820, body: h('video', { src: url, controls: true, autoplay: true, loop: true, style: 'width:100%;border-radius:8px' }), onClose: () => setTimeout(() => URL.revokeObjectURL(url), 500),
        actions: [{ label: 'Save video', icon: 'download', onClick: () => { platform.download(blob, name); return false; } }, { label: 'Open in Video', icon: 'clapperboard', primary: true, onClick: async () => { const a = await project.assets.add(blob, { name, type: 'video' }); shell.send('video', { kind: 'asset', assetId: a.id }); } }] });
    } catch (e) { p.close(); toast('Recording failed: ' + e.message, { kind: 'error' }); }
  }

  /* ---------- AI helpers ---------- */
  function aiMenu() {
    return [{ label: 'Build a scene from a description…', icon: 'wand-sparkles', onClick: aiScene }, { label: 'Make a texture with AI…', icon: 'image', disabled: !ai.canMakeImages(), hint: ai.canMakeImages() ? '' : 'needs an image model', onClick: aiTexture },
      { label: 'Describe a material for the selection…', icon: 'palette', disabled: !E.selected || E.selected.type !== 'mesh', onClick: () => E.select(E.selectedId) }, '-',
      { header: 'Smart generators (offline)' }, ...GENERATORS.map((g) => ({ label: g.name, icon: g.icon, onClick: () => E.addMenu().find((x) => x?.label === 'Generate')?.submenu.find((s) => s.label === g.name)?.onClick() }))];
  }
  async function aiScene() {
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings to build scenes from descriptions. Meanwhile, try the generators in Add → Generate.', { kind: 'warn', ms: 4500 }); return; }
    const text = await ask({ title: 'Describe what to build', label: 'The AI places editable shapes. Example: “a small campfire with logs and rocks around it”, “a snowman”, “a red car made of blocks”.', placeholder: 'a cozy campfire scene', okLabel: 'Build it', multiline: true }); if (!text?.trim()) return;
    const busy = toast('Building…', { ms: 0 });
    try {
      const res = await ai.json(`Design a 3D scene made of simple shapes for: "${text}".
Units are meters, y is up, ground at y=0. Keep it under 40 objects. Shapes: ${Object.keys(PRIMITIVES).filter((k) => k !== 'terrain').join(', ')}. Material presets: ${Object.keys(MATERIAL_PRESETS).join(', ')}.
Return JSON {"name": "...", "objects": [{"name": "...", "kind": "box|sphere|...|point", "position": [x,y,z], "rotation": [deg,deg,deg], "scale": [x,y,z], "params": {...shape params like width/height/depth/radius...}, "color": "#hex", "preset": "optional preset"}]}. Position is the object's center.`, { purpose: 'chat' });
      const objs = Array.isArray(res?.objects) ? res.objects.slice(0, 60) : []; if (!objs.length) throw new Error('The AI did not return any objects. Try describing it differently.');
      const g = newRecord('empty', { name: E.uniqueName(String(res.name || text).slice(0, 40)) });
      const recs = [g];
      for (const o of objs) {
        const kind = PRIMITIVES[o.kind] ? o.kind : o.kind === 'point' || o.kind === 'light' ? 'point' : 'box';
        const r = newRecord(kind, { name: String(o.name || kind).slice(0, 40), params: o.params && typeof o.params === 'object' ? o.params : undefined, color: /^#[0-9a-f]{3,6}$/i.test(o.color || '') ? o.color : undefined, position: vec(o.position, [0, 0.5, 0]), rotation: vec(o.rotation, [0, 0, 0]), scale: vec(o.scale, [1, 1, 1]) });
        if (o.preset && MATERIAL_PRESETS[o.preset] && r.material) { const p = { ...MATERIAL_PRESETS[o.preset], preset: o.preset }; delete p.label; r.material = { ...p, ...(r.material.color && o.color ? { color: o.color } : {}) }; }
        r.parent = g.id; recs.push(r);
      }
      E.edit('AI: ' + text.slice(0, 30), () => { for (const r of recs) E.doc.objects.push(r); });
      E.select(g.id); E.vp.frame(g.id); busy(); toast(`Built ${recs.length - 1} objects. Everything is editable — click any part to change it.`, { kind: 'ok', ms: 3500 });
    } catch (e) { busy(); toast(e.message, { kind: 'error' }); }
  }
  const vec = (v, d) => (Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(+x)) ? v.map(Number) : d);
  async function aiTexture() {
    const { imageDialog } = await import('../../ai/imagegen-ui.js');
    const r = await imageDialog({ title: 'Make a texture', aspect: '1:1', lockAspect: true, style: 'none', styleHint: 'seamless tileable texture, top-down view, flat even lighting, no shadows, no perspective',
      note: 'Describe a surface, e.g. “mossy cobblestone”, “old wooden planks” or “sci-fi metal panels”. It is made to repeat without seams.', useLabel: 'Use as texture' });
    if (!r) return;
    try { const a = await project.assets.add(r.chosen, { name: `${(r.prompt || 'AI').slice(0, 30)} texture.png`, type: 'image' }); await E.applyTexture(a.id); }
    catch (e) { toast(e.message, { kind: 'error' }); }
  }

  const T = (name, title, description, properties, run, required = []) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => a.size || a.description || '' });
  return {
    el: E.el,
    onShow: () => E.onShow(), onHide: () => E.onHide(), onProject: () => E.onProject(),
    undo: () => E.undo(), redo: () => E.redo(), invertSelection: () => E.invertSelection(),
    editor: E, // the scene editor (selection, objects)
    acceptFiles: (files) => E.acceptFiles(files),
    receive: async (p) => {
      if (p.kind === 'texture' && p.assetId) await E.applyTexture(p.assetId);
      else if (p.kind === 'image' && p.blob) { const a = await project.assets.add(p.blob, { name: (p.name || 'Image') + '.png', type: 'image' }); await E.applyTexture(a.id); }
      else if (p.kind === 'asset' && p.assetId) { const a = project.assets.get(p.assetId); if (a?.type === 'model') E.addModel(a); else if (a?.type === 'image') await E.applyTexture(a.id); }
    },
    sendTargets: () => [
      { app: 'photo', label: 'Edit a render of this view in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await E.vp.renderImage({ width: 1920, height: 1080 }), name: E.doc?.name }) },
      { app: 'engine', label: 'Make this scene playable in Engine', run: () => shell.open('engine') },
      { app: 'presents', label: 'Put a render on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await E.vp.renderImage({ width: 1920, height: 1080 }), name: E.doc?.name }) },
    ],
    menus: () => (studio?.active ? studio.menus() : [
      { label: 'File', items: [{ label: 'New scene…', icon: 'plus', onClick: () => E.templatePicker() }, { label: 'Import 3D model…', icon: 'upload', onClick: () => E.addMenu().find((x) => x?.label === 'Import 3D model…').onClick() }, '-', ...E.exportMenu().filter((x) => !x?.header), '-', { label: 'Render image', icon: 'aperture', shortcut: 'F12', onClick: () => renderImage() }, { label: 'Record turntable video', icon: 'video', onClick: () => turntable() }] },
      { label: 'Add', items: E.addMenu() },
      { label: 'View', items: ['perspective', 'front', 'back', 'left', 'right', 'top'].map((v) => ({ label: v[0].toUpperCase() + v.slice(1) + ' view', onClick: () => E.vp.view(v) })).concat(['-', { label: 'Frame selection', shortcut: 'F', onClick: () => E.vp.frame(E.selectedId) }, { label: 'Toggle grid', shortcut: 'G', onClick: () => E.vp.setGrid(!E.vp.showGrid) }, { label: 'Play the animation', shortcut: 'Space', onClick: () => E.timeline?.toggle() }, '-', { label: 'Studio workspace', icon: 'layout-dashboard', hint: 'more panels and tools', onClick: () => studio.enable() }]) },
      { label: 'AI', items: aiMenu() },
    ]),
    commands: [
      ...['box', 'sphere', 'cylinder', 'cone', 'torus', 'plane', 'text'].map((k) => ({ id: '3d.add.' + k, title: 'Add ' + PRIMITIVES[k].label.toLowerCase(), icon: PRIMITIVES[k].icon, run: () => E.addObject(newRecord(k)) })),
      { id: '3d.render', title: 'Render image', icon: 'aperture', shortcut: 'F12', run: () => renderImage() },
      { id: '3d.turntable', title: 'Record turntable video', icon: 'video', run: () => turntable() },
      { id: '3d.animation', title: 'Render animation video', icon: 'clapperboard', shortcut: 'Ctrl+F12', run: () => E.renderAnimationDialog() },
      { id: '3d.play', title: 'Play or pause the animation', icon: 'play', run: () => E.timeline?.toggle() },
      { id: '3d.key', title: 'Add a key for the selection (K)', icon: 'diamond', run: () => E.keySelected() },
      { id: '3d.camera', title: 'Move the camera to this view', icon: 'camera', run: () => E.cameraFromView() },
      { id: '3d.ai', title: 'Build a 3D scene from a description', icon: 'wand-sparkles', run: aiScene },
      { id: '3d.glb', title: 'Export scene as GLB', icon: 'package', run: () => E.exportModel('glb') },
      { id: '3d.studio', title: 'Studio workspace (more panels and tools)', icon: 'layout-dashboard', run: () => studio.enable() },
      { id: '3d.simple', title: 'Simple 3D layout', icon: 'layout-template', run: () => studio.setWorkspace('simple') },
    ],
    aiPlaceholder: 'Ask for objects, materials or lighting…',
    aiSuggestions: ['Add a red sports car made of blocks', 'Add a person who waves hello', 'Make the lighting feel like sunset', 'Add a camera that slowly orbits the scene'],
    aiGuide: 'You help build 3D scenes. Units are meters, y is up and the ground is y=0. Look at the scene with list_objects before changing things. Prefer a few well-placed objects over many. Rotations are in degrees. When the user describes something complex, build it from simple shapes and group-like naming (e.g. "Car body", "Car wheel 1"). To animate, use add_motion for ready-made motions (pop in, bounce, camera orbit…) or set_keyframe with times in seconds; objects move smoothly between keys. set_animation sets the length. Animate cameras the same way, and tell the user they can render the video with Render animation. For people, use add_character (a person, mannequin or robot) rather than building one from shapes: set_pose poses it (ready-made poses or joint angles, keyed at times to animate), add_motion gives it walks, waves, jumps and dances, and walk_path makes it walk or run through points with its feet planted. add_modifier rounds, mirrors, repeats or bends shapes and stays editable. set_render_quality turns on contact shadows and depth of field for renders, and render_animation renders the video.',
    getContext: () => E.sceneSummary(),
    aiTools: () => [...E.baseTools(),
      T('render_image', 'Render an image', 'Render the current view and open it in Photo. size: e.g. 1920x1080.', { size: { type: 'string' } }, async ({ size }) => { if (size && /^\d+x\d+$/.test(size)) R.size = size; await renderImage(); return { ok: true }; }),
      T('set_render_quality', 'Render quality', 'How renders look (images, animation videos and turntables). contact_shadows: soft shadows in creases and where things touch (on by default); contact_strength 0-2. depth_of_field: keep one thing sharp and blur what is nearer or farther; focus: the object to keep sharp (default: what the middle of the picture shows); blur: 0-100.',
        { contact_shadows: { type: 'boolean' }, contact_strength: { type: 'number' }, depth_of_field: { type: 'boolean' }, focus: { type: 'string' }, blur: { type: 'number' } },
        async (a) => {
          const target = a.focus ? E.findRec(a.focus) : null; if (a.focus && !target) return { error: `No object named "${a.focus}". Use list_objects to see names.` };
          E.edit('AI: render quality', () => { const st = { ...E.doc.settings }; if (a.contact_shadows != null) st.ao = !!a.contact_shadows; if (isFinite(+a.contact_strength) && a.contact_strength != null) st.aoStrength = Math.min(2, Math.max(0, +a.contact_strength)); if (a.depth_of_field != null) st.dof = !!a.depth_of_field; if (target) { st.dofFocus = target.id; if (a.depth_of_field == null) st.dof = true; } if (isFinite(+a.blur) && a.blur != null) st.dofBlur = Math.min(1, Math.max(0, +a.blur / 100)); E.doc.settings = st; });
          const st = E.doc.settings; return { ok: true, contact_shadows: st.ao !== false, contact_strength: st.aoStrength ?? 1, depth_of_field: !!st.dof, focus: st.dof ? (E.rec(st.dofFocus)?.name || 'middle of the picture') : undefined, blur: st.dof ? Math.round((st.dofBlur ?? 0.5) * 100) : undefined };
        }),
      T('render_animation', 'Render the animation', 'Render the timeline animation to a video, through the scene camera (or camera: a camera name; "view" for the current view). size: 1920x1080, 1280x720, 1080x1080 or 1080x1920. format: mp4 or webm. The video opens when it is done; this returns right away.',
        { size: { type: 'string' }, camera: { type: 'string' }, format: { type: 'string' } },
        async (a) => {
          let cam; if (a.camera === 'view') cam = ''; else if (a.camera) { const c = E.findRec(a.camera); if (!c || c.type !== 'camera') return { error: `No camera named "${a.camera}".` }; cam = c.id; }
          const size = /^\d+x\d+$/.test(a.size || '') ? a.size : undefined; E.renderAnimation({ size, camera: cam, format: a.format === 'webm' ? 'webm' : undefined });
          return { ok: true, started: true, note: 'Rendering has started. A progress window shows how long is left, and the video opens when it is done.' };
        })],
  };
}
