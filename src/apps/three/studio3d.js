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
import { createRenderView, renderSettings, RENDER_SIZES } from './render-view.js';
import { SCRIPT_REFERENCE } from './script-editor.js';

/** The script API as one line per call, for the AI. */
const scriptApiText = () => SCRIPT_REFERENCE.flatMap(([, rows]) => rows.map(([sig, what]) => `${sig} — ${what}`)).join('; ');

export default async function create(ctx) {
  const { project, shell, platform } = ctx;
  const R = { seconds: 6, video: '1280x720' };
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
  E.showDock = (id) => { if (studio?.active) studio.showDock(id); }; // a panel a tool or deformer wants open (Studio only)
  studio.apply();
  const rview = createRenderView({ E, ctx, platform, project, shell, onRendered: () => learn.signal('3d.render') });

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
      sec('Render window', (() => { const RS = renderSettings(E.doc); const setR = (k, v) => E.edit('Render settings', () => { E.doc.settings = { ...E.doc.settings, render: { ...renderSettings(E.doc), [k]: v } }; }, { noUndo: true, soft: true });
        return h('div.col', { style: { gap: '8px', display: 'flex', flexDirection: 'column' } },
          select({ options: [{ value: 'photoreal', label: 'Photoreal (real light, refines over time)' }, { value: 'fast', label: 'Fast (the editor look, in a moment)' }], value: RS.engine, onChange: (v) => setR('engine', v) }),
          select({ options: RENDER_SIZES.map(([value, label, d]) => ({ value, label: `${label} (${d})` })), value: RENDER_SIZES.some(([v]) => v === RS.size) ? RS.size : '1920x1080', onChange: (v) => setR('size', v) }),
          h('label.row.small', toggle({ value: !!RS.transparent, onChange: (v) => setR('transparent', v) }), 'Transparent background'),
          button({ icon: 'aperture', label: 'Open the render window', title: 'F12', variant: 'primary', onClick: () => renderImage() }),
          h('div.small.muted', 'The render window floats over the workspace and keeps refining while you work. It saves pictures, 16-bit pictures and passes for compositing.')); })()),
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
  /** F12: opens the render window (or starts the render again when it is open). */
  function renderImage() { rview.open(); }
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
    renderView: rview, // the render window
    get studio() { return studio; }, // the Studio workspace (layouts, menus)
    acceptFiles: (files) => E.acceptFiles(files),
    receive: async (p) => {
      if (p.kind === 'texture' && p.assetId) await E.applyTexture(p.assetId);
      else if (p.kind === 'image' && p.blob) { const a = await project.assets.add(p.blob, { name: (p.name || 'Image') + '.png', type: 'image' }); await E.applyTexture(a.id); }
      else if (p.kind === 'asset' && p.assetId) { const a = project.assets.get(p.assetId); if (a?.type === 'model') E.addModel(a); else if (a?.type === 'image') await E.applyTexture(a.id); }
    },
    sendTargets: () => [
      { app: 'photo', label: 'Edit a render of this view in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await E.vp.renderImage({ width: 1920, height: 1080 }), name: E.doc?.name }) },
      { app: 'engine', label: 'Make this scene playable in Engine', run: () => shell.open('engine') },
      { app: 'texture', label: 'Paint textures on the selected model (Texture)', run: async () => {
        const r = await E.exportModel('glb', !!E.selectedId, { blob: true }); if (!r?.blob) { if (r?.error) toast(r.error, { kind: 'error' }); return; }
        const a = await project.assets.add(r.blob, { name: r.name + '.glb', type: 'model', meta: { source: '3d' } }); shell.send('texture', { kind: 'asset', assetId: a.id });
      } },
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
      { id: '3d.scripts', title: 'Script editor', icon: 'square-terminal', run: () => E.openScriptEditor() },
      { id: '3d.scenefile', title: 'Save scene as file (.e3d)', icon: 'file-box', run: () => E.saveSceneFile() },
      { id: '3d.studio', title: 'Studio workspace (more panels and tools)', icon: 'layout-dashboard', run: () => studio.enable() },
      { id: '3d.simple', title: 'Simple 3D layout', icon: 'layout-template', run: () => studio.setWorkspace('simple') },
    ],
    aiPlaceholder: 'Ask for objects, materials or lighting…',
    aiSuggestions: ['Add a red sports car made of blocks', 'Add a person who waves hello', 'Make the lighting feel like sunset', 'Add a camera that slowly orbits the scene'],
    aiGuide: 'You help build 3D scenes. Units are meters, y is up and the ground is y=0. Look at the scene with list_objects before changing things. Prefer a few well-placed objects over many. Rotations are in degrees. When the user describes something complex, build it from simple shapes and group-like naming (e.g. "Car body", "Car wheel 1"). To animate, use add_motion for ready-made motions (pop in, bounce, camera orbit…) or set_keyframe with times in seconds; objects move smoothly between keys. set_animation sets the length. Animate cameras the same way, and tell the user they can render the video with Render animation. For people, use add_character (a person, mannequin or robot) rather than building one from shapes: set_pose poses it (ready-made poses or joint angles, keyed at times to animate), add_motion gives it walks, waves, jumps and dances, and walk_path makes it walk or run through points with its feet planted. add_modifier rounds, mirrors, repeats or bends shapes and stays editable. set_render_quality turns on contact shadows and depth of field for renders, and render_animation renders the video. animation_curves changes how motion passes through keys (tangents: flat eases in and out, linear keeps one speed, step holds then jumps, spline and auto stay smooth), repeats animation before or after its keys (cycle; offset walks forward each time), fixes rotation flips, bakes a key every frame, simplifies dense keys, and inserts or removes time. motion_view shows the motion trail and ghosts of the selection, opens the graph editor, or makes a quick preview video to check timing. To rig a shape you made: rig_skeleton adds a ready-made skeleton fitted to it (or joints from points), bind_skin makes it follow the joints, then pose joints with update_object rotation and animate them with set_keyframe; ik_handle lets a hand or foot be placed and the limb bends to reach it; constrain makes one object follow, hold or aim at another; blend_shape adds face shapes and other morphs (key their amounts with set_keyframe shapes); driven_key lets one value drive another; rig_controls adds easy-to-grab controls. deformer bends shapes with a lattice, bend, twist, taper, flare, squash and stretch, wave, or along a curve.',
    getContext: () => E.sceneSummary(),
    aiTools: () => [...E.baseTools(),
      T('render_image', 'Render an image', 'Open the render window and render. engine: photoreal (light behaves as in real life: soft shadows, glass, light bouncing between surfaces; the picture refines over time) or fast (the editor look, in a moment). size: e.g. 1920x1080, 3840x2160, 2048x1080. samples (photoreal): 32 draft, 128 preview, 512 good, 1024 final. camera: a camera name, "view", or "360" for a 360° panorama.', { engine: { type: 'string' }, size: { type: 'string' }, samples: { type: 'number' }, camera: { type: 'string' } }, async (a) => {
        const cur = renderSettings(E.doc); const next = { ...cur };
        if (a.engine === 'photoreal' || a.engine === 'fast') next.engine = a.engine; if (a.size && /^\d+x\d+$/.test(a.size)) next.size = a.size; if (isFinite(+a.samples) && a.samples != null) next.samples = Math.max(0, Math.min(16384, Math.round(+a.samples)));
        if (a.camera === 'view') next.camera = ''; else if (a.camera === '360') next.camera = '360'; else if (a.camera) { const c = E.findRec(a.camera); if (!c || c.type !== 'camera') return { error: `No camera named "${a.camera}".` }; next.camera = c.id; }
        E.edit('AI: render settings', () => { E.doc.settings = { ...E.doc.settings, render: next }; }, { noUndo: true, soft: true }); rview.close(); rview.open();
        return { ok: true, started: true, engine: next.engine, size: next.size, samples: next.engine === 'photoreal' ? next.samples : undefined, note: 'The render window is open and rendering. The person can save the picture from it.' }; }),
      T('set_render_quality', 'Render quality', 'How renders look (images, animation videos and turntables). contact_shadows: soft shadows in creases and where things touch (on by default); contact_strength 0-2. depth_of_field: keep one thing sharp and blur what is nearer or farther; focus: the object to keep sharp (default: what the middle of the picture shows); blur: 0-100.',
        { contact_shadows: { type: 'boolean' }, contact_strength: { type: 'number' }, depth_of_field: { type: 'boolean' }, focus: { type: 'string' }, blur: { type: 'number' } },
        async (a) => {
          const target = a.focus ? E.findRec(a.focus) : null; if (a.focus && !target) return { error: `No object named "${a.focus}". Use list_objects to see names.` };
          E.edit('AI: render quality', () => { const st = { ...E.doc.settings }; if (a.contact_shadows != null) st.ao = !!a.contact_shadows; if (isFinite(+a.contact_strength) && a.contact_strength != null) st.aoStrength = Math.min(2, Math.max(0, +a.contact_strength)); if (a.depth_of_field != null) st.dof = !!a.depth_of_field; if (target) { st.dofFocus = target.id; if (a.depth_of_field == null) st.dof = true; } if (isFinite(+a.blur) && a.blur != null) st.dofBlur = Math.min(1, Math.max(0, +a.blur / 100)); E.doc.settings = st; });
          const st = E.doc.settings; return { ok: true, contact_shadows: st.ao !== false, contact_strength: st.aoStrength ?? 1, depth_of_field: !!st.dof, focus: st.dof ? (E.rec(st.dofFocus)?.name || 'middle of the picture') : undefined, blur: st.dof ? Math.round((st.dofBlur ?? 0.5) * 100) : undefined };
        }),
      T('write_script', 'Write a scene script', `Write a JavaScript scene script for the person: it is saved with the scene and shown in the script editor, where they can read it, change it and press Run. Use it when the person asks for a script, or for something repetitive that is clearer as a few lines of code (rows, grids, spirals, renaming, coloring by rule). Nothing runs until they press Run or you call run_script. The script API (every scene call needs await): ${scriptApiText()}`,
        { name: { type: 'string' }, code: { type: 'string' } },
        async (a) => {
          const code = String(a.code || ''); if (!code.trim()) return { error: 'The script is empty.' }; if (code.length > 100000) return { error: 'The script is too long.' };
          const S = E.scriptEditor; E.openScriptEditor(); const name = String(a.name || 'Script').slice(0, 80);
          const same = S.openScript(name); if (same) S.setCode(code); else S.add(name, code);
          return { ok: true, name: S.current?.name, lines: code.split('\n').length, note: 'The script editor shows it. It has not run: the person presses Run (or ask to run it).' };
        }, ['code']),
      T('run_script', 'Run a scene script', 'Run one of the scene’s scripts by name (or code given directly) in its sandbox, and get back what it printed or the error with its line. The whole run is one step to undo. Scripts can only change the scene: they cannot open files or use the network.',
        { name: { type: 'string' }, code: { type: 'string' } },
        async (a) => {
          const S = E.scriptEditor; let code = a.code, name = 'AI script';
          if (!code) { const s = a.name ? S.openScript(a.name) : S.current; if (!s) return { error: a.name ? `No script named “${a.name}”.` : 'Name a script, or give its code.' }; code = s.code; name = s.name; }
          const r = await S.run(String(code), { name }); return r.ok ? { ok: true, output: r.output } : { error: r.line ? `Line ${r.line}: ${r.error}` : r.error, output: r.output };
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
