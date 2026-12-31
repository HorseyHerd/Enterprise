// Scene editor core shared by Enterprise 3D and Enterprise Engine. Both apps edit the same scenes,
// so switching between them carries everything over (with one shared undo history).
import * as THREE from 'three';
import { GLTFExporter, OBJExporter, STLExporter } from 'three/addons';
import { h, clear, injectCSS, clamp, isTyping, mod, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, colorInput, slider, segmented, field, num, textInput, toggle, tabs, sep, emptyState, progress, select as selectInput } from '../../core/ui.js';
import { JsonHistory } from '../../core/history.js';
import { timecode } from '../video/rates.js';
import { bus } from '../../core/bus.js';
import { ai } from '../../ai/ai.js';
import { Viewport } from './viewport.js';
import { attachNav, NAV_CSS, NAV_SCHEMES } from './nav.js';
import { materialMaps, forgetTexture } from './build.js';
import { kelvinColor, KELVIN_PRESETS } from './kelvin.js';
import { PRIMITIVES, PARAM_LABELS, MATERIAL_PRESETS, ENV_PRESETS, ANIMATIONS, TONE_MAPPINGS, AUTO_HAZE, newRecord, newScene, recordMatrix, DEG, bakedGeometry, baseMesh, meshGeometry, finalMesh, poseAt } from './build.js';
import { MODIFIERS, MOD_PARAM_LABELS, applyModifiers, stats as meshStats, bounds as meshBounds, cloneMesh, hasUV } from './mesh.js';
import { combineMeshes, looseParts } from './mesh-tools.js';
import { createEditMode } from './edit-mode.js';
import { createCurveMode } from './curve-mode.js';
import { createUVEditor } from './uv-editor.js';
import { createGraphEditor } from './graph-editor.js';
import { createScriptEditor } from './script-editor.js';
import { VIZ_DEFAULTS } from './motion-viz.js';
import * as UV from './uv.js';
import { SURFACE_OPS, SURFACE_LABELS, planeOf, surfaceMesh } from './curves.js';
import { createSculptMode } from './sculpt-mode.js';
import { createPoseMode } from './pose-mode.js';
import { createRigTools } from './rig-ui.js';
import { createWeightPaint } from './weight-paint.js';
import { createDeformers } from './deform-ui.js';
import { createEffects } from './effects-ui.js';
import { rigTools } from './rig-ai.js';
import { fxTools } from './fx-ai.js';
import { expandInstances } from './scatter.js';
import { characterSections } from './character-ui.js';
import { STYLES as CHAR_STYLES, BODIES as CHAR_BODIES, POSES, OUTFIT, JOINTS, newCharacter, presetPose, poseName, motionName, mirrorPose, cleanPose, clonePose } from './character.js';
import * as A from './anim.js';
import { createTimeline } from './timeline.js';
import { BEHAVIORS } from './runtime.js';
import { importModelFile as importModelAsset, isModelFile, MODEL_PICK_ACCEPT, ANIM_ACCEPT, animationFiles, gatherModelFiles } from './model-import.js';
import { fitClips, guessClip, startClip, fileTitle } from './clips.js';
import { writeSceneFile, readSceneFile, addSceneAssets, sceneFromFile, objectsFromFile, countScripts, isSceneFile } from './scene-file.js';
import { clipFile } from './build.js';
import { PARTICLE_PRESETS, LOOPING_EFFECTS, BURST_EFFECTS } from './fx.js';
import { rigidDrag } from './rigid-sim.js';
import { LOOKS } from './gfx.js';
import { spriteSections, importSprites, starterItems } from './sprite-editor.js';
import { createTileMode, tilemapSections, tilesetFromFile } from './tile-mode.js';
import { cameraSections } from './camera-ui.js';
import { materialExtraSections, loadTextureSet, classifyTextureFiles, hdriFields, chooseHdri, materialLibrary, saveMine, MATERIAL_UI_CSS } from './material-ui.js';
import { keepLens, sensorOf } from './lens.js';
import { SCENE_TEMPLATES, GAME_TEMPLATES, GENERATORS } from './templates.js';

const CSS = `
.se { display: grid; grid-template-columns: 230px minmax(0, 1fr) 300px; height: 100%; min-height: 0; }
.is-phone .se { grid-template-columns: minmax(0, 1fr); } /* phones: the scene list and the properties are drawers */
.se-left, .se-right { background: var(--bg-1); min-height: 0; display: flex; flex-direction: column; }
.se-left { border-right: 1px solid var(--line); } .se-right { border-left: 1px solid var(--line); overflow-y: auto; }
.se-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.se-toolbar { display: flex; gap: 4px; row-gap: 4px; align-items: center; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex-wrap: wrap; flex: none; container-type: inline-size; }
.se-toolbar > .chip { flex: none; max-width: 220px; overflow: hidden; }
.se-toolbar > .chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
@container (max-width: 620px) { .se-toolbar > .sep { display: none; } }
.se-toolbar > * { flex-shrink: 0; }
@container (max-width: 940px) { .se-toolbar .se-tb-minor > span { display: none; } .se-toolbar .se-tb-minor { padding-left: 7px; padding-right: 7px; } }
@container (max-width: 740px) { .se-toolbar .btn:not(.btn-primary) > span { display: none; } .se-toolbar .btn:not(.btn-primary) { padding-left: 7px; padding-right: 7px; } }
.se-view { flex: 1; position: relative; min-height: 120px; background: #15171b; container: se-view / inline-size; }
.se-view > canvas { position: absolute; inset: 0; }
.se-overlay { position: absolute; top: 8px; left: 8px; display: flex; gap: 4px; z-index: 2; }
.se-overlay .btn { background: rgba(20,22,27,.72); color: #e7e9ee; border-color: rgba(255,255,255,.08); backdrop-filter: blur(6px); }
.se-overlay .btn.active, .se-overlay .btn.active:not(.btn-ghost):not(.btn-subtle) { background: var(--accent); color: #0b0c0f; }
.se-hint { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); background: rgba(20,22,27,.75); color: #d5d8de; font-size: 12px; padding: 6px 12px; border-radius: 8px; pointer-events: none; z-index: 2; white-space: nowrap; }
.se-tree { flex: 1; overflow-y: auto; padding: 4px 6px 30px; }
.se-row { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px; border-radius: 6px; cursor: pointer; font-size: 12.5px; color: var(--text-2); user-select: none; }
.se-row:hover { background: var(--bg-3); } .se-row.on { background: color-mix(in srgb, var(--accent) 22%, transparent); color: var(--text); } .se-row.on2 { background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--text); }
.se-row .nm { flex: 1; min-width: 48px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .se-row.off .nm { opacity: .45; }
.se-row .eye { opacity: 0; } .se-row:hover .eye, .se-row.off .eye { opacity: .8; }
.se-row.drop { outline: 2px dashed var(--accent); }
.se-row .tagpill { font-size: 10px; padding: 1px 5px; border-radius: 4px; background: var(--bg-3); color: var(--text-3); min-width: 0; max-width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.se-sec { border-bottom: 1px solid var(--line); padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.se-sec-h { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
.se-sec-h .grow { flex: 1; }
.se-xyz { display: grid; grid-template-columns: 72px repeat(3, minmax(0, 1fr)); gap: 4px; align-items: center; font-size: 12px; color: var(--text-2); }
.se-xyz input.num { width: 100% !important; min-width: 0; padding-left: 5px; padding-right: 2px; }
.se-xyz > span:first-child { display: flex; align-items: center; gap: 3px; white-space: nowrap; min-width: 0; }
.se-key { width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; border-radius: 4px; color: var(--text-3); opacity: .5; cursor: pointer; flex: none; vertical-align: middle; }
.se-key:hover { opacity: 1; background: var(--bg-3); color: var(--text); }
.se-key.anim { color: var(--accent); opacity: .95; }
.se-key.on { color: var(--accent); opacity: 1; }
:root[data-theme="light"] .se-key.anim, :root[data-theme="light"] .se-key.on { color: #b07d00; }
.se-key.on svg { fill: currentColor; }
.field-label .se-key { margin-right: 4px; }
.slider-head .se-key { margin-right: 2px; }
.slider-head:has(.se-key) > .se-key + span { flex: 1; }
.se-anim-sum { font-size: 12px; color: var(--text-2); line-height: 1.45; }
.se-clips { display: flex; flex-direction: column; gap: 2px; max-height: 260px; overflow-y: auto; }
.se-clip { display: flex; align-items: center; gap: 6px; min-height: 30px; padding: 0 2px 0 0; border-radius: 6px; font-size: 12.5px; }
.se-clip:hover { background: var(--bg-2); }
.se-clip-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.se-clip-tag { font-size: 10.5px; font-weight: 600; color: var(--accent); border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 999px; padding: 0 6px; line-height: 16px; }
.se-clip-play.active { color: var(--accent); background: color-mix(in srgb, var(--accent) 14%, transparent); }
.se-clip-file { color: var(--text-2); padding-left: 6px; }

.se-presets { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.se-preset { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 10.5px; color: var(--text-2); cursor: pointer; padding: 4px 2px; border-radius: 8px; border: 1px solid transparent; text-align: center; }
.se-preset:hover { background: var(--bg-3); } .se-preset.on { border-color: var(--accent); }
.se-kelvin { height: 6px; border-radius: 3px; margin: -2px 0 6px; }
.se-ball { width: 34px; height: 34px; border-radius: 50%; box-shadow: inset -6px -8px 14px rgba(0,0,0,.45), inset 5px 6px 10px rgba(255,255,255,.35); }
.se-envs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.se-env { height: 58px; border-radius: 10px; border: 2px solid transparent; cursor: pointer; display: flex; align-items: flex-end; padding: 6px 8px; font-size: 12px; font-weight: 600; color: #fff; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
.se-env.on { border-color: var(--accent); }
.se-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 8px; background: var(--bg-3); font-size: 12px; }
.se-item { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 8px; background: var(--bg-2); border: 1px solid var(--line); }
.se-item-h { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; }
.se-item-h .grow { flex: 1; }
.se-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.se-tpl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.se-tpl-card { border: 1px solid var(--line-2); border-radius: 12px; padding: 12px; cursor: pointer; display: flex; flex-direction: column; gap: 6px; background: var(--bg-2); }
.se-tpl-card:hover { border-color: var(--accent); } .se-tpl-card b { font-size: 13px; } .se-tpl-card span { font-size: 12px; color: var(--text-2); }
.se-tpl-ico { width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center; color: #fff; }
.se-bottom { border-top: 1px solid var(--line); background: var(--bg-1); display: flex; flex-direction: column; min-height: 0; height: 260px; flex: none; }
.se-split { height: 5px; cursor: row-resize; background: transparent; margin-top: -3px; position: relative; z-index: 3; flex: none; }
@media (max-width: 1250px) { .se { grid-template-columns: 190px minmax(0, 1fr) 270px; } }
`;

/* ---------- One scene store and undo history per project, shared by 3D and Engine ---------- */
const SH = { pid: null, history: null, doc: null };
function shared(project) {
  if (SH.pid !== project.current?.id) {
    SH.pid = project.current?.id; SH.doc = null;
    // The scene's scripts are text the person is writing, not part of what Undo takes back (undoing a script's run must
    // not also undo the edits made to the script since).
    SH.history = new JsonHistory(() => SH.doc, (s) => { if (!SH.doc) return; const scripts = SH.doc.editorScripts; for (const k of Object.keys(SH.doc)) delete SH.doc[k]; Object.assign(SH.doc, s); if (scripts) SH.doc.editorScripts = scripts; else delete SH.doc.editorScripts; project.touch('scenes'); bus.emit('scene:changed', { source: 'history' }); });
  }
  return SH;
}

const COLOR_WORDS = { red: '#e5484d', crimson: '#c0213b', orange: '#ff7a1a', yellow: '#f5c518', gold: '#ffc95c', green: '#30a46c', lime: '#a3e635', teal: '#12a594', cyan: '#22c3ee', blue: '#3e7bfa', navy: '#1e3a8a', purple: '#8e4ec6', violet: '#7c5cff', pink: '#ff5fa2', magenta: '#d946ef', brown: '#8b5a2b', white: '#f4f4f5', black: '#18181b', gray: '#8b8f98', grey: '#8b8f98', silver: '#c0c4cc', beige: '#e8d9b5', tan: '#d2b48c' };
/** Offline material guess from a description ("shiny red plastic", "rusty metal", "glowing blue"). */
export function guessMaterial(text) {
  const t = String(text).toLowerCase(); const m = {};
  for (const [k, p] of Object.entries(MATERIAL_PRESETS)) if (t.includes(k) || t.includes(p.label.toLowerCase())) { Object.assign(m, p, { preset: k }); delete m.label; }
  if (/metal|metallic|steel|iron|alumin/.test(t) && !m.preset) Object.assign(m, MATERIAL_PRESETS.steel, { preset: 'steel' });
  if (/rust/.test(t)) Object.assign(m, { color: '#8a4b2a', metalness: 0.6, roughness: 0.85, preset: 'steel' });
  for (const [w, c] of Object.entries(COLOR_WORDS)) if (new RegExp('\\b' + w + '\\b').test(t)) { m.color = c; if (m.emissive) m.emissive = c; }
  if (/shiny|glossy|polished/.test(t)) m.roughness = Math.min(m.roughness ?? 0.3, 0.15);
  if (/matte|rough|dull/.test(t)) m.roughness = 0.9;
  if (/glow|neon|light up|emissive/.test(t)) { m.emissive = m.color || '#ff3cac'; m.emissiveIntensity = 2.5; }
  if (/transparent|see.through|clear/.test(t)) { m.opacity = 0.5; }
  delete m.label; return Object.keys(m).length ? m : null;
}

/** 16.5 → "4:30 pm". */
export function clockText(v) { const hh = Math.floor(v) % 24, mm = Math.round((v - Math.floor(v)) * 60) % 60; return `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`; }

export function createSceneEditor(ctx, opts = {}) {
  injectCSS('scene-editor', CSS); injectCSS('editor-nav', NAV_CSS); injectCSS('material-ui', MATERIAL_UI_CSS);
  const { project, shell, platform } = ctx; const mode = opts.mode || '3d'; const me = mode + Math.random();
  let st = project.data('scenes', () => ({ scenes: [], active: null }));
  let doc = null, selId = null, visible = false, dirty = false, rightTab = 'object';
  const extra = new Set(); // other selected objects (Shift or Ctrl+click); selId is the one with the gizmo and the inspector
  let multi = null; // while several selected objects move together
  let rig = null, deform = null, fx = null; // the rigging tools, deformers and film effects (made once the editor exists)
  let rigidMap = null; // while dragging an object the simulation moves: from where it is dragged to where it starts
  let tl = null, dragBefore = null, keyTipShown = false; const keyBtns = []; // the timeline; animated values before a drag; the inspector's key buttons
  const S = shared(project); const history = () => shared(project).history;

  /* ---------- Layout ---------- */
  const tree = h('div.se-tree'); const right = h('aside.se-right', { dataset: { drawer: 'right', drawerLabel: 'Properties', drawerIcon: 'sliders-horizontal' } }); const view = h('div.se-view');
  const sceneBtn = h('button.chip', { type: 'button', onclick: (e) => dropdown(e.currentTarget, sceneMenu(), { minWidth: 250 }) });
  const modeSeg = segmented({ options: [{ value: 'translate', icon: 'move', title: 'Move (W)' }, { value: 'rotate', icon: 'rotate-3d', title: 'Rotate (E)' }, { value: 'scale', icon: 'scaling', title: 'Scale (R)' }], value: 'translate', onChange: (v) => setMode(v) });
  const snapBtn = button({ icon: 'magnet', title: 'Snap to grid and 15° steps', variant: 'ghost', size: 'sm', onClick: () => setSnap(!vp.snap) });
  function setSnap(on) { vp.setSnap(on); snapBtn.classList.toggle('active', on); opts.onSnap?.(on); }
  let localSpace = false;
  function setLocal(on) { localSpace = !!on; vp.setSpace(localSpace); opts.onSpace?.(localSpace); vp.request(); }
  const editBtn = button({ icon: 'pen-tool', label: 'Edit shape', title: 'Edit the selected shape point by point (Tab)', size: 'sm', variant: 'ghost', cls: 'se-tb-minor', onClick: () => (tool?.name === 'edit' ? tool.exit() : editMode.enter(selId)) });
  const sculptBtn = button({ icon: 'brush', label: 'Sculpt', title: 'Sculpt the selected shape with brushes, like clay', size: 'sm', variant: 'ghost', cls: 'se-tb-minor', onClick: () => (tool?.name === 'sculpt' ? tool.exit() : sculptMode.enter(selId)) });
  const poseBtn = button({ icon: 'person-standing', label: 'Pose', title: 'Pose the character: drag hands and feet, turn any joint (Tab)', size: 'sm', variant: 'ghost', cls: 'se-tb-minor', onClick: () => (tool?.name === 'pose' ? tool.exit() : poseMode.enter(selId)) });
  const undoBtn = iconBtn('undo-2', 'Undo', () => undo(), { size: 'sm' }), redoBtn = iconBtn('redo-2', 'Redo', () => redo(), { size: 'sm' });
  const addBtn = button({ icon: 'plus', label: 'Add', title: 'Add shapes, lights and models', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, addMenu(), { minWidth: 220 }) });
  const toolbar = h('div.se-toolbar', sceneBtn, sep(), undoBtn, redoBtn, sep(), addBtn, sep(), modeSeg, snapBtn, editBtn, sculptBtn, poseBtn);
  const toolbarRight = h('div.row', { style: 'gap:4px;margin-left:auto' });
  toolbar.append(...(opts.toolbarItems?.() || []), toolbarRight); toolbarRight.append(...(opts.toolbarRight?.() || []));
  let HINT = matchMedia('(pointer: coarse)').matches ? 'Drag to orbit · Two fingers to pan and zoom · Tap to select' : NAV_SCHEMES.enterprise.hint;
  const hint = h('div.se-hint', HINT);
  let tool = null; // Edit mode or Sculpt mode while one is on
  function setTool(t) { tool = t; editBtn.classList.toggle('active', t?.name === 'edit'); sculptBtn.classList.toggle('active', t?.name === 'sculpt'); poseBtn.classList.toggle('active', t?.name === 'pose'); renderRight(); status(); }
  let vpRef = null; // the viewport, once it exists (the hints are made before it)
  const hint2D = () => (matchMedia('(pointer: coarse)').matches ? 'Drag to pan · Pinch to zoom · Drag an object to move it · Tap to select'
    : ['unity', 'godot'].includes(vpRef?.nav?.scheme) ? 'Middle- or right-drag to pan · Scroll to zoom · Drag an object to move it · Drag on empty space to select' : 'Drag to pan · Scroll to zoom · Drag an object to move it · Click to select');
  const baseHint = () => (vpRef?.is2D ? hint2D() : HINT);
  function setHint(text) { hint.textContent = text || baseHint(); hint.dataset.custom = text ? '1' : ''; }
  /** The hint shown when no tool has its own (the camera controls of the chosen editor style, or the 2D view's). */
  function setDefaultHint(text) { if (text && !matchMedia('(pointer: coarse)').matches) HINT = text; if (!hint.dataset.custom) hint.textContent = baseHint(); }
  /** Move, rotate or scale with the gizmo (W, E, R). Also leaves the select and view tools of some editor styles. */
  function setMode(m) { modeSeg.set(m); vp.navTool = null; vp.setMode(m); opts.onMode?.(m); }
  const viewsBtn = button({ icon: 'camera', title: 'Views', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, ['perspective', 'front', 'back', 'left', 'right', 'top'].map((v) => ({ label: v[0].toUpperCase() + v.slice(1), onClick: () => vp.view(v) }))) });
  const overlay = h('div.se-overlay',
    iconBtn('focus', 'Frame selection (F)', () => vp.frame(selId), { size: 'sm' }),
    button({ icon: 'grid-3x3', title: 'Show grid (G)', size: 'sm', active: true, onClick: (e) => { vp.setGrid(!vp.showGrid); e.currentTarget.classList.toggle('active', vp.showGrid); } }),
    viewsBtn);
  view.append(overlay, hint);
  const center = h('div.se-center', toolbar, view); let split = null;
  if (opts.bottom) { split = h('div.se-split'); center.append(split, opts.bottom); dragResize(split, opts.bottom); }
  const leftTitle = h('span.grow', 'Scene'), leftAdd = iconBtn('plus', 'Add', (e) => dropdown(e.currentTarget, addMenu(), { minWidth: 220 }), { size: 'sm' });
  const leftHead = h('div.panel-head', leftTitle, leftAdd);
  const left = h('aside.se-left', { dataset: { drawer: 'left', drawerLabel: 'Scene', drawerIcon: 'list-tree' } }, leftHead, tree);
  const el = h('div.se', left, center, right);
  tree.addEventListener('dragover', (e) => e.preventDefault());
  tree.addEventListener('drop', (e) => { if (e.target !== tree) return; const id = e.dataTransfer.getData('text/scene-obj'); if (id) setParent(id, null); });
  function dragResize(handle, target) { handle.addEventListener('pointerdown', (e) => { const h0 = target.getBoundingClientRect().height; const y0 = e.clientY; handle.setPointerCapture(e.pointerId); const mv = (ev) => { target.style.height = clamp(h0 - (ev.clientY - y0), 120, innerHeight * 0.75) + 'px'; }; const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); }; handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); }); }

  /* ---------- Viewport ---------- */
  const vp = new Viewport(view, {
    getAssetURL: (id) => project.assets.url(id),
    film: mode !== 'engine', // particles worked out along the timeline (the same every time), pushed by force fields
    onModelLoaded: (id) => { if (id === selId && !tool && rightTab === 'object' && !right.contains(document.activeElement)) renderRight(); }, // its animation clips are known now
    onClipStop: (id) => { if (id === selId) renderRight(); },
    canDrag: (id) => { const r = rec(id); return !!r && !r.locked && r.visible !== false; }, // 2D: drag things straight across the view
    on2D: (on) => { setDefaultHint(); viewsBtn.style.display = on ? 'none' : ''; },
    onSelect: (id, e) => {
      if (e?.button === 2) { if (id && !selIds().includes(id)) select(id); return; } // right-click keeps a selection it is part of
      if (e && (e.shiftKey || mod(e))) { if (id) toggleSel(id); return; }
      select(id);
    },
    onTransformStart: (id) => { tl?.pause(); history().checkpoint('Move', { merge: false }); dragBefore = keyState(); startMulti(id); rigidMap = rec(id) ? rigidDrag(vp, rec(id)) : null; },
    onTransform: (id, pose) => { const r = rec(id); if (!r) return; Object.assign(r, rigidMap ? rigidMap(pose) : pose); updateTransformInputs(r); if (multi?.id === id) moveMulti(r); }, // a simulated object: the drag nudges where it starts
    onTransformEnd: () => { multi = null; rigidMap = null; afterDrag(); },
    onLookStart: () => { tl?.pause(); history().checkpoint('Move camera', { merge: false }); dragBefore = keyState(); },
    onLookMove: (id, pose) => { const r = rec(id); if (!r) return; r.position = pose.position; r.rotation = pose.rotation; vp.pose(id, r); updateTransformInputs(r); },
    onLookEnd: () => afterDrag(),
    onContext: (e, id) => { if (id) contextMenu(e, objectMenu(rec(selId) || rec(id))); else contextMenu(e, [...addMenu(), '-', { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection }]); },
  });
  vpRef = vp; vp.renderer.domElement.addEventListener('dragover', (e) => e.preventDefault());
  // Camera controls in the style of other editors (Enterprise Engine's layouts); 3D keeps the usual ones.
  const nav = attachNav(vp, {
    selectable: (id) => { const r = rec(id); return !!r && r.visible !== false && !r.locked && !['hemisphere', 'ambient'].includes(r.light?.kind) && !vp.unpickable(id) && vp.layerOf(r)?.visible !== false; }, // sky and ambient light shine everywhere: pick them in the list
    onMarquee: (ids, add) => { if (add) setSelection([...selIds(), ...ids], selId || ids[0]); else setSelection(ids, ids[0]); },
    onSpeed: (n) => opts.onNavSpeed?.(n),
  });

  /* ---------- Scenes ---------- */
  const rec = (id) => doc?.objects.find((r) => r.id === id) || null;
  const touch = () => { project.touch('scenes'); saveThumb(); };
  const saveThumb = debounce(() => { if (doc && visible) try { doc.thumb = vp.thumbnail(200); } catch { } }, 2500);
  function openScene(id, { quiet } = {}) {
    stopScripts?.(); tool?.exit();
    if (doc) doc.camera = vp.cameraState();
    doc = st.scenes.find((s) => s.id === id) || st.scenes[0] || null;
    if (!doc) { doc = newScene('My scene'); st.scenes.unshift(doc); }
    st.active = doc.id; SH.doc = doc; history().clear(); selId = null; vp.select(null);
    if (vp.lookThrough) toggleLookThrough(false); vp.time = 0; vp.playing = false; tl?.reset();
    doc.settings ||= {}; vp.setCameraState(doc.camera); refresh(); if (!quiet) project.touch('scenes');
  }
  function addScene(tpl) {
    const s = tpl ? tpl.make() : newScene('Untitled scene'); if (tpl) s.name = tpl.name; opts.prepareScene?.(s);
    st.scenes.unshift(s); openScene(s.id); toast(`Opened “${s.name}”`, { ms: 1600 });
  }
  function sceneMenu() {
    return [{ header: 'Scenes in this project' }, ...st.scenes.map((s) => ({ label: s.name, icon: 'box', checked: s === doc, onClick: () => openScene(s.id) })), '-',
      { label: 'New scene…', icon: 'plus', onClick: templatePicker },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename scene', value: doc.name }); if (n?.trim()) edit('Rename scene', () => { doc.name = n.trim(); }); } },
      { label: 'Duplicate scene', icon: 'copy', onClick: () => { const c = JSON.parse(JSON.stringify(doc)); c.id = 'scn_' + Math.random().toString(36).slice(2, 10); c.name += ' copy'; st.scenes.unshift(c); openScene(c.id); } },
      { label: 'Delete scene', icon: 'trash-2', danger: true, disabled: st.scenes.length < 2, onClick: async () => { if (await confirmDialog({ title: `Delete “${doc.name}”?`, message: 'This removes the scene from this project.', okLabel: 'Delete', danger: true })) { const prev = st.scenes.find((s) => s !== doc && s.settings?.next === doc.id); if (prev) { if (doc.settings?.next && doc.settings.next !== prev.id) prev.settings.next = doc.settings.next; else delete prev.settings.next; } st.scenes = st.scenes.filter((s) => s !== doc); project.touch('scenes'); doc = null; openScene(st.scenes[0]?.id); } } },
      ...(mode === 'engine' ? [] : ['-', ...sceneFileMenu(), { label: 'Script editor', icon: 'square-terminal', onClick: () => E.openScriptEditor() }])];
  }
  function templatePicker() {
    const primary = mode === 'engine' ? GAME_TEMPLATES : SCENE_TEMPLATES, other = mode === 'engine' ? SCENE_TEMPLATES : GAME_TEMPLATES;
    const card = (t) => h('div.se-tpl-card', { onclick: () => { m.close(); addScene(t); } }, h('div.se-tpl-ico', { style: { background: t.color || 'var(--accent)' } }, icon(t.icon || 'box', 18)), h('b', t.name), h('span', t.desc));
    const m = modal({ title: mode === 'engine' ? 'New game' : 'New scene', width: 760, body: h('div.stack', h('div.se-tpl', primary.map(card)), h('div.small.muted', mode === 'engine' ? 'Or start from a 3D scene:' : 'Or start from a game template:'), h('div.se-tpl', other.map(card))), actions: [{ label: 'Cancel' }] });
  }

  /* ---------- Editing ---------- */
  function edit(label, fn, { merge = false, soft = false, noUndo = false, unwrap = false } = {}) {
    if (!doc) return; if (tl?.playing) tl.pause();
    if (!noUndo) history().checkpoint(label, { merge });
    const before = keyState(); fn(); if (keyChanges(before, { unwrap })) tl?.fitLength(true); bake(); syncSurfaces();
    touch(); bus.emit('scene:changed', { source: me });
    if (soft) { vp.sync(doc); renderTree(); paintKeys(); tl?.draw(); } else refresh();
    opts.onEdit?.(label);
  }
  /* ---------- Surfaces made from curves ----------
     A surface keeps copies of its curves (in world space, less its own origin) and reads them again after every change,
     so it follows them. Made editable, it becomes an ordinary shape. */
  const r4 = (v) => Math.round(v * 10000) / 10000;
  function surfaceInputs(curves, g, byId) {
    const at = g.at || [0, 0, 0]; const v = new THREE.Vector3();
    const out = curves.map((c) => { const m = recordMatrix(c, byId); return { points: c.curve.points.map((p) => v.fromArray(p).applyMatrix4(m).toArray().map((x, k) => r4(x - at[k]))), closed: !!c.curve.closed, smooth: c.curve.smooth !== false }; });
    let axis = g.axis;
    if (g.op === 'revolve' && curves[0]) { // the curve's own axis, through its pivot
      const m = recordMatrix(curves[0], byId); const o = new THREE.Vector3().setFromMatrixPosition(m); const d = new THREE.Vector3(...({ x: [1, 0, 0], z: [0, 0, 1] }[g.params?.axis] || [0, 1, 0])).transformDirection(m);
      axis = { o: [o.x - at[0], o.y - at[1], o.z - at[2]].map(r4), d: d.toArray().map(r4) };
    }
    return { curves: out, axis };
  }
  /** Read every surface's curves again. Returns [record, geometry before] for the ones that changed. */
  function syncSurfaces() {
    if (!doc) return []; const list = doc.objects.filter((r) => r.type === 'mesh' && r.geometry?.kind === 'surface' && r.geometry.src?.length); const paths = deform?.syncPaths() || []; if (!list.length) return paths;
    const byId = new Map(doc.objects.map((r) => [r.id, r])); const changed = paths;
    for (const r of list) {
      const g = r.geometry; const src = g.src.map((id) => byId.get(id)); if (src.some((c) => c?.type !== 'curve')) continue; // a curve was deleted: the shape stays as it was
      const next = surfaceInputs(src, g, byId); if (JSON.stringify(next.curves) === JSON.stringify(g.curves) && JSON.stringify(next.axis ?? null) === JSON.stringify(g.axis ?? null)) continue;
      changed.push([r, g]); r.geometry = { ...g, ...next };
    }
    return changed;
  }
  const SURFACE_NAMES = { revolve: 'Revolved shape', extrude: 'Extruded shape', fill: 'Flat fill', loft: 'Lofted shape', sweep: 'Swept shape' };
  /** Make a surface from curves: revolve, extrude or fill one curve, loft through several (in the order they were selected), sweep the first along the second. */
  function makeSurface(op, ids = selOrder()) {
    const def = SURFACE_OPS[op]; if (!def || !doc) return null; const curves = ids.map(rec).filter((r) => r?.type === 'curve');
    if (curves.length < def.curves) { toast(op === 'sweep' ? 'Select the profile curve, then Shift+click the path curve.' : op === 'loft' ? 'Select two or more curves, in order (Shift+click).' : 'Select a curve first.', { kind: 'warn' }); return null; }
    const use = op === 'loft' ? curves : curves.slice(0, def.curves);
    if (op === 'fill' && !use[0].curve.closed) { toast('Fill needs a closed curve: turn on Closed for it first.', { kind: 'warn' }); return null; }
    const byId = new Map(doc.objects.map((r) => [r.id, r]));
    const g = { kind: 'surface', op, params: { ...def.params }, src: use.map((c) => c.id), at: [0, 0, 0] };
    if (op === 'revolve') { const pl = planeOf(surfaceInputs(use, g, byId).curves[0].points); g.params.axis = pl.n && Math.abs(pl.n[1]) > 0.9 ? 'x' : 'y'; } // a flat curve on the ground turns around X
    const first = { ...g, ...surfaceInputs(use, g, byId) }; const mesh = surfaceMesh(first);
    if (!mesh.f.length) { toast('These curves cannot make that surface. Try more points, or another kind.', { kind: 'warn' }); return null; }
    const b = meshBounds(mesh); g.at = b.center.map(r4); Object.assign(g, surfaceInputs(use, g, byId)); // its pivot in the middle
    const r = newRecord('box', { name: uniqueName(SURFACE_NAMES[op]), position: g.at.slice(), ...(mode === 'engine' ? { physics: { body: 'auto' } } : {}) }); r.geometry = g;
    edit('Make ' + def.label.toLowerCase(), () => { doc.objects.push(r); }); select(r.id);
    toast(`${SURFACE_NAMES[op]} made. It follows its curve${use.length > 1 ? 's' : ''}: change ${use.length > 1 ? 'them' : 'it'} and it changes too.`, { ms: 2800 });
    return r;
  }
  const CURVE_PRESETS = {
    circle: () => ({ name: 'Circle curve', closed: true, points: Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return [r4(Math.cos(a) * 0.5), 0, r4(Math.sin(a) * 0.5)]; }) }),
    square: () => ({ name: 'Square curve', closed: true, smooth: false, points: [[-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 0, 0.5], [-0.5, 0, 0.5]] }),
    spiral: () => ({ name: 'Spiral curve', points: Array.from({ length: 33 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return [r4(Math.cos(a) * 0.4), r4(i * 0.04), r4(Math.sin(a) * 0.4)]; }) }),
    profile: () => ({ name: 'Vase profile', points: [[0, 0, 0], [0.32, 0, 0], [0.42, 0.25, 0], [0.24, 0.62, 0], [0.17, 0.82, 0], [0.25, 1.02, 0]] }),
  };
  function addCurve(kind) { const pr = CURVE_PRESETS[kind]?.(); if (!pr) return null; const r = newRecord('curve', { ...pr, name: uniqueName(pr.name) }); addObject(r, { ground: false }); return r; }
  function curveSection(r) {
    const c = r.curve; const set = (label, patch, o) => edit(label, () => { r.curve = { ...r.curve, ...patch }; }, o);
    const selCurves = selOrder().map(rec).filter((x) => x?.type === 'curve'); const users = doc.objects.filter((x) => x.geometry?.kind === 'surface' && x.geometry.src?.includes(r.id));
    const opBtn = (op, ids) => button({ icon: SURFACE_OPS[op].icon, label: SURFACE_OPS[op].label, title: SURFACE_OPS[op].desc, size: 'sm', onClick: () => makeSurface(op, ids) });
    return sec('Curve', h('div.small.muted', `${c.points.length} points${users.length ? ` · shapes ${users.map((u) => u.name).join(', ')}` : ''}`),
      h('div.row.wrap', h('label.row.small', toggle({ value: !!c.closed, onChange: (v) => set('Close curve', { closed: v && c.points.length >= 3 }) }), 'Closed'), h('label.row.small', toggle({ value: c.smooth !== false, onChange: (v) => set('Smooth curve', { smooth: v }) }), 'Smooth')),
      field('Thickness', num({ value: c.tube || 0, min: 0, max: 50, step: 0.01, title: 'A round body along the curve that shows in pictures and games, like a pipe or a cable. 0: only a line while editing', onChange: (v) => set('Curve thickness', { tube: Math.max(0, v) }, { merge: true }) })),
      c.tube > 0 ? field('Sides', num({ value: c.sides || 8, min: 3, max: 64, step: 1, title: 'How round the tube is', onChange: (v) => set('Tube sides', { sides: clamp(Math.round(v), 3, 64) }, { merge: true }) })) : null,
      h('div.row.wrap', button({ icon: 'pen-tool', label: 'Edit points', title: 'Move, add and delete the curve’s points (Tab)', size: 'sm', variant: 'subtle', onClick: () => curveMode.enter(r.id) })),
      h('div.small.dim', 'Make a surface from it'), h('div.row.wrap', ...['revolve', 'extrude', 'fill'].map((op) => opBtn(op, [r.id]))),
      selCurves.length >= 2 ? h('div.row.wrap', opBtn('loft', selCurves.map((x) => x.id)), opBtn('sweep', selCurves.map((x) => x.id))) : h('div.small.muted', 'Shift+click a second curve to loft through them, or to sweep the first along the second.'));
  }
  function surfaceSection(r) {
    const g = r.geometry; const def = SURFACE_OPS[g.op] || SURFACE_OPS.revolve; const p = { ...def.params, ...(g.params || {}) };
    const set = (k, v) => edit(def.label, () => { r.geometry = { ...r.geometry, params: { ...r.geometry.params, [k]: v } }; }, { merge: true, soft: typeof v === 'number' });
    const INT = new Set(['segments', 'detail', 'steps', 'pathDetail']);
    const rows = Object.keys(def.params).map((k) => typeof def.params[k] === 'boolean' ? h('label.row.small', toggle({ value: !!p[k], onChange: (v) => set(k, v) }), SURFACE_LABELS[k] || k)
      : field(SURFACE_LABELS[k] || k, num({ value: p[k], step: INT.has(k) ? 1 : k === 'angle' || k === 'twist' ? 5 : 0.05, min: INT.has(k) ? 1 : k === 'angle' ? 1 : k === 'twist' ? -3600 : k === 'depth' ? -100 : 0, max: k === 'angle' ? 360 : INT.has(k) ? 256 : 10000, onChange: (v) => set(k, v) })));
    if (g.op === 'revolve') rows.unshift(field('Axis', segmented({ options: ['x', 'y', 'z'].map((a) => ({ value: a, label: a.toUpperCase(), title: `Turn around the curve’s ${a.toUpperCase()} axis, through its pivot` })), value: p.axis || 'y', onChange: (v) => set('axis', v) })));
    const src = (g.src || []).map(rec).filter((x) => x?.type === 'curve');
    return sec(h('span.grow', h('span.row', icon(def.icon, 14), ` ${def.label} surface`)),
      h('div.small.muted', src.length === (g.src || []).length && src.length ? `Follows ${src.map((x) => x.name).join(' and ')}: change ${src.length > 1 ? 'them' : 'it'} and this shape changes too.` : 'Its curves are gone, so the shape stays as it is.'),
      h('div.se-grid2', ...rows),
      h('div.row.wrap', src.length ? button({ icon: 'spline', label: src.length > 1 ? 'Select the curves' : 'Select the curve', size: 'sm', variant: 'subtle', onClick: () => setSelection(src.map((x) => x.id), src[0].id) }) : null,
        button({ icon: 'pen-tool', label: 'Make editable', title: 'Turn it into a shape you edit point by point (Tab). It stops following its curves.', size: 'sm', variant: 'subtle', onClick: () => editMode.enter(r.id) }),
        button({ icon: 'brush', label: 'Sculpt', title: 'Shape it with brushes. It stops following its curves.', size: 'sm', variant: 'subtle', onClick: () => sculptMode.enter(r.id) })),
      ...smoothRows(r));
  }
  /* ---------- Keyframes ----------
     The record always holds the values shown at the playhead ("baked"). A property with keys gets a key when it changes,
     and with Auto key on, any property does. */
  const near = A.sameValue;
  function keyState() { const m = new Map(); if (doc) for (const r of doc.objects) { const o = {}; for (const ch of A.channelsFor(r)) { const v = A.CHANNELS[ch].get(r); o[ch] = Array.isArray(v) ? v.slice() : v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; } m.set(r.id, o); } return m; }
  function keyChanges(before, { unwrap = false } = {}) {
    if (!doc || !before || !tl) return 0; const t = tl.time; let n = 0;
    for (const r of doc.objects) {
      const b = before.get(r.id); if (!b) continue;
      for (const ch of A.channelsFor(r)) {
        const now = A.CHANNELS[ch].get(r); if (near(now, b[ch])) continue;
        const had = A.keysOf(r, ch).length > 0; if (!had && !tl.auto) continue;
        if (!had && t > 1e-4) A.setKey(r, ch, 0, b[ch]); // Auto key on a still property: start from where it was, so the change animates
        A.setKey(r, ch, t, ch === 'rotation' && unwrap ? A.nearAngles(b[ch], now) : now); n++;
      }
    }
    return n;
  }
  function bake(t = tl?.time || 0) { if (!doc) return; for (const r of doc.objects) if (r.keys) for (const ch of Object.keys(r.keys)) if (r.keys[ch]?.length && A.CHANNELS[ch]) A.CHANNELS[ch].set(r, A.valueAt(r, ch, t)); }
  function afterDrag() {
    if (keyChanges(dragBefore, { unwrap: true })) tl?.fitLength(true); dragBefore = null; bake();
    touch(); bus.emit('scene:changed', { source: me }); const r = rec(selId); if (r) updateTransformInputs(r); paintKeys(); tl?.draw();
  }
  /** The timeline moved: show the scene at time t. */
  const timeWatch = new Set(); // the graph editor and other views that show the playhead
  function onTime(t, playing) {
    vp.setTime(t, playing, 150); opts.onTime?.(t, playing); // cloth: a far jump shows what is worked out within 150 ms and goes on in the background for (const fn of timeWatch) try { fn(t, playing); } catch (err) { console.error(err); } if (playing) return;
    bake(t); const r = rec(selId); if (!r || tool) return;
    updateTransformInputs(r); paintKeys();
    if (r.keys && Object.keys(r.keys).some((c) => !A.TRANSFORM.includes(c))) panelSoon();
  }
  const panelSoon = debounce(() => { if (!right.contains(document.activeElement) || !document.activeElement.matches('input, textarea, select')) renderRight(); }, 160);
  function keysChanged() { bake(); touch(); bus.emit('scene:changed', { source: me }); vp.setTime(tl.time, false); const r = rec(selId); if (r) updateTransformInputs(r); paintKeys(); renderTree(); }
  function keyBtn(r, ch) {
    const b = h('span.se-key', { role: 'button', onclick: (e) => { e.preventDefault(); e.stopPropagation(); toggleKey(r, ch); } }, icon('diamond', 11));
    const k = { b, r, ch }; keyBtns.push(k); paintKey(k); return b;
  }
  function paintKey({ b, r, ch }) {
    const has = A.keysOf(r, ch).length > 0, on = has && !!A.keyAt(r, ch, tl?.time || 0), name = A.CHANNELS[ch].label.toLowerCase();
    b.classList.toggle('anim', has); b.classList.toggle('on', on);
    b.title = on ? `Remove the ${name} key at this time` : has ? `Add a ${name} key at this time (${name} is animated)` : `Animate the ${name}: add a key at this time`;
  }
  function paintKeys() { for (const k of keyBtns) if (k.b.isConnected) paintKey(k); }
  function toggleKey(r, ch) {
    const t = tl.time; const first = !A.hasKeys(r);
    if (A.keyAt(r, ch, t)) edit('Remove key', () => A.removeKey(r, ch, t), { soft: true });
    else edit('Add key', () => A.setKey(r, ch, t, A.valueAt(r, ch, t)), { soft: true });
    if (first) { tl.expand(); renderRight(); }
  }
  /** K: key the selected objects' position, rotation and size (and anything already animated) at the playhead. */
  function keySelected() {
    const ids = selIds(); if (!ids.length) { toast('Select an object first, then press K to save its position, rotation and size at this time.', { ms: 3200 }); return; }
    const t = tl.time; const first = ids.some((id) => !A.hasKeys(rec(id)));
    edit(ids.length > 1 ? 'Add keys' : 'Add key', () => { for (const id of ids) { const r = rec(id); for (const ch of new Set([...A.TRANSFORM, ...(r.type === 'character' ? ['pose'] : []), ...Object.keys(r.keys || {})])) if (A.CHANNELS[ch]) A.setKey(r, ch, t, A.valueAt(r, ch, t)); } }, { soft: true });
    if (first) { tl.expand(); renderRight(); }
    if (!keyTipShown) { keyTipShown = true; toast(`Key saved at ${t.toFixed(2)} s. Move the playhead, change something, and it animates.`, { ms: 2600 }); }
  }
  function sceneCenter(skip) {
    const box = new THREE.Box3(), b = new THREE.Box3();
    for (const r of doc.objects) { if (r.id === skip || r.type === 'camera' || r.type === 'light') continue; const o = vp.objects.get(r.id); if (!o) continue; b.setFromObject(o); if (!b.isEmpty()) box.union(b); }
    return box.isEmpty() ? [0, 0, 0] : box.getCenter(new THREE.Vector3()).toArray().map(round);
  }
  function applyMotionTo(id, name, { duration } = {}) {
    const r = rec(id); const m = A.MOTIONS[name]; if (!r || !m) return;
    const st = A.animSettings(doc); const at = m.whole ? 0 : tl.time;
    edit('Motion: ' + m.label, () => { A.applyMotion(r, name, at, { length: st.length, target: sceneCenter(r.id), duration }); tl.fitLength(true); }, { soft: true });
    tl.expand(); renderRight();
    toast(`Added “${m.label}” at ${at.toFixed(2)} s. Press Space to play it.`, { ms: 2400 });
  }
  /* ---------- Cameras ---------- */
  const cameras = () => (doc?.objects || []).filter((o) => o.type === 'camera');
  function activeCamera() { const cams = cameras(); return (cams.find((c) => c.id === doc.anim?.camera) || cams.find((c) => c.camera?.main !== false) || cams[0])?.id || null; }
  function setActiveCamera(id) { edit('Film camera', () => { doc.anim = { ...A.animSettings(doc), camera: id }; }, { soft: true }); if (vp.lookThrough) vp.setLookThrough(id); }
  function viewPose() { const c = vp.camera; const e = new THREE.Euler().setFromQuaternion(c.quaternion); return { position: c.position.toArray().map(round), rotation: [e.x, e.y, e.z].map((v) => round(v / DEG)) }; }
  /** Put a camera where the editor view is, as a key at the playhead (do it at two times and the camera moves between them). */
  function cameraToView(r) {
    const t = tl.time, pose = viewPose(), rot = A.nearAngles(A.valueAt(r, 'rotation', t), pose.rotation);
    edit('Camera to view', () => { r.position = pose.position; r.rotation = rot; A.setKey(r, 'position', t, pose.position); A.setKey(r, 'rotation', t, rot); tl.fitLength(true); }, { soft: true });
    renderRight();
  }
  function cameraFromView() {
    if (vp.lookThrough) { toast('You are looking through the camera: drag the view to move it.', { ms: 2600 }); return; }
    let r = rec(selId); if (r?.type !== 'camera') r = rec(activeCamera());
    if (!r) { const pose = viewPose(); r = newRecord('camera', { name: uniqueName('Camera'), position: pose.position, rotation: pose.rotation }); addObject(r, { ground: false, select: false }); toast('Added a camera at this view. Move the playhead, frame another view and choose this again to animate it.', { ms: 4200 }); }
    const n = A.keyTimes(r, ['position']).length; cameraToView(r); tl.expand();
    if (n) toast(`Camera key saved at ${tl.time.toFixed(2)} s.`, { ms: 1800 });
  }
  function renderAspect() { const [w, hh] = String(doc?.anim?.size || '1920x1080').split('x').map(Number); return w / hh || 16 / 9; }
  function toggleLookThrough(force) {
    const on = force ?? !vp.lookThrough; const id = on ? activeCamera() : null;
    if (on && !id) { toast('Add a camera first: Camera ▸ Add a camera at this view.', { ms: 2800 }); return; }
    vp.renderAspect = renderAspect(); vp.setLookThrough(id);
    setHint(id ? `Looking through “${rec(id).name}” · Drag to move the camera · Esc to leave` : null);
  }
  let stopScripts = null; // a running script stops before an undo, a redo or another scene (they would change the scene under it)
  function undo() { stopScripts?.(); if (history().undo()) refresh(); }
  function redo() { stopScripts?.(); if (history().redo()) refresh(); }
  function refresh() {
    if (!doc) return; dirty = false; bake();
    if (selId && !rec(selId)) selId = null;
    for (const x of [...extra]) if (!rec(x) || x === selId) extra.delete(x);
    if (!selId && extra.size) { selId = [...extra].pop(); extra.delete(selId); }
    vp.sync(doc).then(() => { if (vp.selected !== selId) vp.select(selId); vp.setExtra([...extra]); });
    clear(sceneBtn).append(icon(mode === 'engine' ? 'gamepad-2' : 'box', 14), h('span', doc.name), icon('chevron-down', 12));
    renderTree(); renderRight(); status(); tool?.refresh?.(); tl?.refresh();
    if (vp.lookThrough && !rec(vp.lookThrough)) toggleLookThrough(false);
  }
  /** Shows the scene as it is now, without setting animated values from their keys (scripts use this while they run). */
  function showNow() {
    if (!doc) return; if (selId && !rec(selId)) selId = null; for (const x of [...extra]) if (!rec(x)) extra.delete(x);
    vp.sync(doc).then(() => { if (vp.selected !== selId) vp.select(selId); vp.setExtra([...extra]); }); renderTree();
  }
  function status() { const s = rec(selId); editBtn.disabled = sculptBtn.disabled = !tool && s?.type !== 'mesh'; const posing = tool?.name === 'pose' || (!tool && s?.type === 'character'); poseBtn.style.display = posing ? '' : 'none'; editBtn.style.display = sculptBtn.style.display = posing ? 'none' : ''; ctx.setStatus(`${doc.name} · ${doc.objects.length} objects${s ? ' · ' + s.name : ''}${extra.size ? ` + ${extra.size} more selected` : ''}`);  opts.onStatus?.(); }
  function select(id) { if (tool && id !== tool.id) tool.exit(); extra.clear(); selId = id && rec(id) ? id : null; picked = selId ? [selId] : []; vp.select(selId); vp.setExtra([]); if (selId) rightTab = 'object'; renderTree(); renderRight(); status(); opts.onSelect?.(rec(selId)); }
  /* ---------- Several selected objects ---------- */
  const selIds = () => [selId, ...extra].filter((x) => x && rec(x));
  let picked = []; // the order things were selected in (lofting and sweeping use it)
  const selOrder = () => { const ids = selIds(); return [...picked.filter((x) => ids.includes(x)), ...ids.filter((x) => !picked.includes(x))]; };
  function setSelection(ids, primary) {
    if (tool) tool.exit();
    const ok = [...new Set(ids)].filter((x) => rec(x)); selId = primary && ok.includes(primary) ? primary : ok[ok.length - 1] || null;
    picked = [...picked.filter((x) => ok.includes(x)), ...ok.filter((x) => !picked.includes(x))];
    extra.clear(); for (const x of ok) if (x !== selId) extra.add(x);
    vp.select(selId); vp.setExtra([...extra]); if (selId) rightTab = 'object'; renderTree(); renderRight(); status(); opts.onSelect?.(rec(selId));
  }
  function toggleSel(id) { const ids = selIds(); if (ids.includes(id)) setSelection(ids.filter((x) => x !== id)); else setSelection([...ids, id], id); }
  function ancestors(id) { const out = []; let r = rec(id); while (r?.parent && rec(r.parent) && !out.includes(r.parent)) { out.push(r.parent); r = rec(r.parent); } return out; }
  /** The selected objects without the ones inside another selected object (those move, copy and delete with it). */
  function topSelected() { const set = new Set(selIds()); return [...set].filter((x) => !ancestors(x).some((a) => set.has(a))); }
  function selectAll() { if (!doc) return; setSelection(doc.objects.filter((o) => o.visible !== false && !(o.parent && rec(o.parent))).map((o) => o.id), selId); }
  /** Invert selection: everything you can see that is not selected (and not inside or around something selected). */
  function invertSelection() {
    if (tool?.invertSelection) return tool.invertSelection(); // in Edit mode: points, edges or faces
    if (!doc) return;
    const cur = new Set(selIds()); const near = new Set(); for (const x of cur) { for (const a of ancestors(x)) near.add(a); for (const d of descendants(x)) near.add(d); }
    let ids = doc.objects.filter((o) => !cur.has(o.id) && !near.has(o.id) && o.visible !== false).map((o) => o.id);
    const set = new Set(ids); ids = ids.filter((x) => !ancestors(x).some((a) => set.has(a))); // a group stands for what is inside it
    setSelection(ids);
    toast(ids.length ? `Selected the other ${ids.length} object${ids.length === 1 ? '' : 's'}${ids.length > 1 ? ': move, copy or delete them together' : ''}` : 'Nothing else to select', { ms: 2500 });
  }
  function startMulti(id) {
    const others = topSelected().filter((x) => x !== id && !ancestors(x).includes(id)); if (!others.length) { multi = null; return; }
    const byId = new Map(doc.objects.map((o) => [o.id, o]));
    multi = { id, start: recordMatrix(rec(id), byId), items: others.map((x) => ({ x, w: recordMatrix(rec(x), byId) })) };
  }
  function moveMulti(r) {
    const byId = new Map(doc.objects.map((o) => [o.id, o]));
    const delta = recordMatrix(r, byId).multiply(multi.start.clone().invert()); // how the object with the gizmo moved, in the world
    for (const it of multi.items) {
      const o = rec(it.x); if (!o) continue;
      const pm = o.parent && byId.get(o.parent) ? recordMatrix(byId.get(o.parent), byId) : new THREE.Matrix4();
      const local = pm.invert().multiply(delta.clone().multiply(it.w)); const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3(); local.decompose(p, q, sc); const e = new THREE.Euler().setFromQuaternion(q);
      o.position = p.toArray().map(round); o.rotation = [e.x, e.y, e.z].map((v) => round(v / DEG)); o.scale = sc.toArray().map(round); vp.pose(o.id, o);
    }
  }
  function addObject(r, { select: sel = true, at, ground = true } = {}) {
    edit('Add ' + (r.name || 'object'), () => {
      if (vp.is2D && !r.parent && r.type !== 'light') { // 2D: where it was dropped, or in the middle of the view standing on what is below
        const c = at || vp.orbit.target; let y = c.y;
        if (!at && ground) { const half = vp.restingY(r), viewHalf = (vp.camera.top - vp.camera.bottom) / 2 / vp.camera.zoom; const top = vp.surfaceBelow(c.x, c.y + viewHalf * 0.5); if (top != null && top > c.y - viewHalf) y = top + half; }
        r.position = [round(c.x), round(y), round(r.position[2] && r.type !== 'mesh' ? r.position[2] : 0)];
      }
      else if (at) r.position = [round(at.x), r.position[1], round(at.z)];
      if (ground && !vp.is2D && r.type === 'mesh' && r.position[1] === 0 && !r.parent) r.position[1] = round(vp.restingY(r));
      r.name = uniqueName(r.name || 'Object'); doc.objects.push(r);
    });
    if (sel) select(r.id); return r;
  }
  function uniqueName(base) { const names = new Set(doc.objects.map((o) => o.name)); if (!names.has(base)) return base; let i = 2; while (names.has(`${base} ${i}`)) i++; return `${base} ${i}`; }
  const round = (v) => Math.round(v * 1000) / 1000;
  function descendants(id) { const out = []; const walk = (pid) => { for (const o of doc.objects) if (o.parent === pid) { out.push(o.id); walk(o.id); } }; walk(id); return out; }
  function removeObject(id) { const r = rec(id); if (!r) return; const gone = new Set([id, ...descendants(id)]); edit('Delete ' + r.name, () => { doc.objects = doc.objects.filter((o) => !gone.has(o.id)); }); select(null); skinWarning(gone); }
  function removeSelected() {
    const ids = topSelected(); if (ids.length < 2) return ids[0] && removeObject(ids[0]);
    const gone = new Set(ids.flatMap((x) => [x, ...descendants(x)]));
    edit(`Delete ${ids.length} objects`, () => { doc.objects = doc.objects.filter((o) => !gone.has(o.id)); }); select(null); skinWarning(gone);
  }
  /** Deleting joints that shapes are bound to does not break the shapes (those parts stay where they were bound), but it
   *  is rarely meant: say so, with the way back. */
  function skinWarning(gone) {
    const hit = doc.objects.filter((o) => o.skin?.joints?.some((j) => gone.has(j))); if (!hit.length) return;
    const n = new Set(hit.flatMap((o) => o.skin.joints.filter((j) => gone.has(j)))).size;
    toast(`${n} deleted joint${n === 1 ? '' : 's'} moved ${hit.length === 1 ? hit[0].name : hit.length + ' shapes'}; those parts now stay where they were bound. Undo brings ${n === 1 ? 'it' : 'them'} back.`, { kind: 'warn', ms: 8000, action: { label: 'Undo', onClick: () => undo() } });
  }
  function duplicate(idOrIds) {
    const roots = (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).filter((x) => rec(x)); if (!roots.length) return;
    const ids = roots.flatMap((x) => [x, ...descendants(x)]); const map = new Map(ids.map((x) => [x, 'obj_' + Math.random().toString(36).slice(2, 10)]));
    const copies = [];
    edit(roots.length > 1 ? `Duplicate ${roots.length} objects` : 'Duplicate ' + rec(roots[0]).name, () => { for (const x of ids) { const c = JSON.parse(JSON.stringify(rec(x))); c.id = map.get(x); if (c.parent && map.has(c.parent)) c.parent = map.get(c.parent); if (roots.includes(x)) { c.name = uniqueName(rec(x).name); c.position = [c.position[0] + 1, c.position[1], c.position[2] + 0.5]; copies.push(c.id); } doc.objects.push(c); } rig?.ops.remapRefs(doc.objects.filter((o) => [...map.values()].includes(o.id)), map); deform?.remapRefs(doc.objects.filter((o) => [...map.values()].includes(o.id)), map); });
    if (copies.length > 1) setSelection(copies, map.get(selId) || copies[copies.length - 1]); else select(copies[0]);
  }
  function setParent(id, parentId) {
    if (id === parentId || (parentId && descendants(id).includes(parentId))) return;
    const r = rec(id); if (!r || r.parent === parentId) return;
    edit(parentId ? 'Group' : 'Ungroup', () => reparent(r, parentId, new Map(doc.objects.map((o) => [o.id, o]))));
  }
  /** Move r into parentId (or out of any group), keeping it where it is in the world. */
  function reparent(r, parentId, byId) {
    const world = recordMatrix(r, byId); const pm = parentId ? recordMatrix(byId.get(parentId), byId) : new THREE.Matrix4();
    const local = pm.invert().multiply(world); const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); local.decompose(p, q, s); const e = new THREE.Euler().setFromQuaternion(q);
    r.parent = parentId; r.position = p.toArray().map(round); r.rotation = [e.x, e.y, e.z].map((v) => round(v / DEG)); r.scale = s.toArray().map(round);
  }
  function groupSelected() {
    const ids = topSelected(); const r = rec(selId); if (!r || !ids.length) return;
    const byId = new Map(doc.objects.map((o) => [o.id, o])); const c = new THREE.Vector3(); for (const x of ids) c.add(new THREE.Vector3().setFromMatrixPosition(recordMatrix(byId.get(x), byId))); c.divideScalar(ids.length);
    const g = newRecord('empty', { name: uniqueName('Group'), position: c.toArray().map(round) });
    edit(ids.length > 1 ? `Group ${ids.length} objects` : 'Group', () => { doc.objects.push(g); const m = new Map(doc.objects.map((o) => [o.id, o])); for (const x of ids) reparent(m.get(x), g.id, m); }); select(g.id);
  }
  /* ---------- Scene files (.e3d) ---------- */
  /** Saves the open scene, with every picture, model and sound it uses, as one .e3d file. */
  async function saveSceneFile() {
    if (!doc) return { error: 'There is no scene open.' };
    doc.camera = vp.cameraState(); try { doc.thumb = vp.thumbnail(200); } catch { }
    const busy = toast('Packing the scene…', { ms: 0 });
    try {
      const { blob, assets } = await writeSceneFile(doc, project); const file = (doc.name || 'Scene').replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.e3d';
      busy(); await platform.download(blob, file, { filters: [{ name: 'Enterprise 3D scene', extensions: ['e3d'] }] });
      toast(`Saved “${file}”${assets ? ` with ${assets} file${assets === 1 ? '' : 's'} it uses` : ''}.`, { kind: 'ok' }); return { ok: true, file, assets };
    } catch (e) { busy(); toast('Could not save the scene file: ' + e.message, { kind: 'error' }); return { error: e.message }; }
  }
  const pickSceneFile = async () => (await platform.openFiles({ accept: '.e3d', multiple: false }))?.[0] || null;
  const sceneNotes = (r, scene) => {
    const n = countScripts(scene), out = [];
    if (r.newer) out.push('It was made by a newer Enterprise: anything this version does not know is left out.');
    if (n) out.push(`It holds ${n} script${n === 1 ? '' : 's'}: they run only when you press Play or Run, never on their own.`);
    return out.join(' ');
  };
  /** Opens a .e3d file as a scene of its own in this project. */
  async function openSceneFile(file) {
    file ||= await pickSceneFile(); if (!file) return null;
    try {
      const r = await readSceneFile(file); const { map, added } = await addSceneAssets(r.head, r.entries, project);
      const s = sceneFromFile(r.head, map); if (st.scenes.some((x) => x.name === s.name)) s.name += ' (imported)';
      opts.prepareScene?.(s); st.scenes.unshift(s); openScene(s.id);
      const note = sceneNotes(r, s); toast(`Opened “${s.name}”${added ? ` (${added} file${added === 1 ? '' : 's'} added to the project)` : ''}.${note ? ' ' + note : ''}`, { kind: note ? 'warn' : 'ok', ms: note ? 8000 : 3000 });
      return { ok: true, scene: s.name, objects: s.objects.length, assets: added };
    } catch (e) { toast(e.message, { kind: 'error' }); return { error: e.message }; }
  }
  /** Brings a .e3d file's objects into the open scene, in a group named after the file, as one step to undo. */
  async function importSceneFile(file) {
    file ||= await pickSceneFile(); if (!file) return null;
    if (!doc) return openSceneFile(file);
    try {
      const r = await readSceneFile(file); const { map, added } = await addSceneAssets(r.head, r.entries, project);
      const objs = objectsFromFile(r.head, map, new Set(doc.objects.map((o) => o.name)));
      if (!objs.length) { toast(`“${file.name}” has no objects.`, { kind: 'warn' }); return { error: 'The scene file has no objects.' }; }
      const g = newRecord('empty', { name: uniqueName(fileTitle(file.name) || 'Imported scene') });
      for (const o of objs) if (!o.parent) o.parent = g.id;
      const scripts = Array.isArray(r.head.scene.editorScripts) ? sceneFromFile(r.head, map).editorScripts || [] : [];
      edit(`Import ${file.name}`, () => {
        doc.objects.push(g, ...objs);
        if (scripts.length) { doc.editorScripts ||= []; const names = new Set(doc.editorScripts.map((x) => x.name)); for (const sc of scripts) { if (names.has(sc.name)) sc.name += ' (imported)'; sc.id = 'esc_' + Math.random().toString(36).slice(2, 10); doc.editorScripts.push(sc); } }
      });
      select(g.id);
      const note = sceneNotes(r, { objects: objs, editorScripts: scripts });
      toast(`Imported ${objs.length} object${objs.length === 1 ? '' : 's'} from “${file.name}” into the group “${g.name}”${added ? ` (${added} file${added === 1 ? '' : 's'} added to the project)` : ''}.${note ? ' ' + note : ''}`, { kind: note ? 'warn' : 'ok', ms: note ? 8000 : 3500 });
      return { ok: true, group: g.name, objects: objs.length, assets: added };
    } catch (e) { toast(e.message, { kind: 'error' }); return { error: e.message }; }
  }
  const sceneFileMenu = () => [{ header: 'Scene files (.e3d)' },
    { label: 'Save scene as file…', icon: 'file-box', onClick: () => saveSceneFile() },
    { label: 'Open scene file…', icon: 'folder-open', onClick: () => openSceneFile() },
    { label: 'Import scene file into this scene…', icon: 'folder-input', onClick: () => importSceneFile() }];
  function dropToGround(id) { const r = rec(id); const b = vp.bounds(id); if (!r || !b) return; edit('Drop to ground', () => { r.position[1] = round(r.position[1] - b.min.y); }); }

  /* ---------- Add menu ---------- */
  function addMenu() {
    const prim = (k) => ({ label: PRIMITIVES[k].label, icon: PRIMITIVES[k].icon, onClick: () => addObject(newRecord(k, mode === 'engine' ? { physics: { body: 'auto' } } : {})) });
    const sprites = mode === 'engine' ? [{ label: '2D sprite', icon: 'image', submenu: [{ label: 'From a picture or sprite sheet…', icon: 'upload', onClick: pickSpriteFiles }, { header: 'Starter art' }, ...starterItems((k) => addSprite(k))] },
      { label: 'Tile map', icon: 'grid-2x2', submenu: [{ label: 'Starter tiles (grass, stone, bricks…)', icon: 'grid-2x2', onClick: () => addTilemap() }, { label: 'From a tileset picture…', icon: 'upload', onClick: pickTileset }] }] : [];
    return [...(vp.is2D ? [{ header: '2D' }, ...sprites] : []), { header: 'Shapes' }, ...['box', 'sphere', 'cylinder', 'cone', 'pyramid', 'torus', 'capsule', 'roundedBox', 'icosahedron', 'torusKnot', 'teapot', 'plane'].map(prim),
      { label: 'Text & landscape', icon: 'type', submenu: [prim('text'), prim('terrain')] },
      { label: 'Curve', icon: 'spline', submenu: [{ label: 'Draw on the ground', icon: 'pen-line', onClick: () => curveMode.startDraw({ on: 'ground' }) }, { label: 'Draw upright (to revolve)', icon: 'pen-line', onClick: () => curveMode.startDraw({ on: 'view' }) }, { label: 'Draw on shapes', icon: 'magnet', onClick: () => curveMode.startDraw({ on: 'surface' }) }, '-',
        { label: 'Circle', icon: 'circle', onClick: () => addCurve('circle') }, { label: 'Square', icon: 'square', onClick: () => addCurve('square') }, { label: 'Spiral', icon: 'spline', onClick: () => addCurve('spiral') }, { label: 'Vase profile (to revolve)', icon: 'spline', onClick: () => addCurve('profile') }] },
      { label: 'Lights', icon: 'lightbulb', submenu: [{ label: 'Sun', icon: 'sun', onClick: () => addObject(newRecord('sun')) }, { label: 'Light bulb', icon: 'lightbulb', onClick: () => addObject(newRecord('point')) }, { label: 'Spotlight', icon: 'flashlight', onClick: () => addObject(newRecord('spot')) }, { label: 'Soft box (area light)', icon: 'rectangle-horizontal', onClick: () => addObject(newRecord('area'), { ground: false }) }, { label: 'Sky light', icon: 'cloud-sun', onClick: () => addObject(newRecord('hemisphere')) }] },
      { label: 'Effects & water', icon: 'sparkles', submenu: [...LOOPING_EFFECTS.map((k) => ({ label: PARTICLE_PRESETS[k].label, icon: PARTICLE_PRESETS[k].icon, onClick: () => addObject(newRecord(k), { ground: false }) })), '-',
        { label: 'Water', icon: 'waves', onClick: () => addObject(newRecord('water', { position: [0, 0.05, 0] }), { ground: false }) }, ...(fx ? ['-', ...fx.items()] : [])] },
      { label: 'Character', icon: 'person-standing', submenu: [...Object.entries(CHAR_STYLES).map(([k, st]) => ({ label: st.label, icon: st.icon, onClick: () => addCharacter(k) })), '-',
        ...['child', 'cartoon', 'tall', 'strong'].map((b) => ({ label: CHAR_BODIES[b].label, icon: b === 'child' ? 'baby' : 'user-round', onClick: () => addCharacter('person', b) }))] },
      ...(mode === 'engine' ? [] : [{ label: 'Rigging', icon: 'git-commit-horizontal', submenu: () => rig?.addItems() || [] }]),
      { label: 'Camera', icon: 'camera', onClick: () => { const c = newRecord('camera'); const cs = vp.cameraState(); c.position = cs.position; const lk = new THREE.Object3D(); lk.position.fromArray(cs.position); lk.lookAt(new THREE.Vector3().fromArray(cs.target)); c.rotation = [lk.rotation.x, lk.rotation.y, lk.rotation.z].map((v) => round(v / DEG)); addObject(c, { ground: false }); } },
      { label: 'Empty group', icon: 'boxes', onClick: () => addObject(newRecord('empty'), { ground: false }) },
      ...(vp.is2D ? [] : sprites),
      '-', { label: 'Generate', icon: 'wand-sparkles', submenu: GENERATORS.map((g) => ({ label: g.name, icon: g.icon, onClick: () => runGenerator(g) })) },
      { label: 'Import 3D model…', icon: 'upload', onClick: importModelFile },
      { label: 'From media library', icon: 'folder-open', submenu: () => { const list = project.assets.list().filter((a) => a.type === 'model' || a.type === 'image'); return list.length ? list.map((a) => ({ label: a.name, icon: a.type === 'model' ? 'box' : 'image', onClick: () => (a.type === 'model' ? addModel(a) : addImagePlane(a)) })) : [{ label: 'No models or images yet', disabled: true }]; } }];
  }
  /** A sprite of the starter art (or made from pictures: { name, sprite, anims, play }). */
  function addSprite(art, made = null) {
    const r = newRecord('sprite', made ? { name: made.name, sprite: made.sprite, anims: made.anims, play: made.play } : { art });
    return addObject(r, { ground: !r.sprite.parallax && r.sprite.parallax !== 0 });
  }
  /** A tile map on the play layer, lined up with the grid, ready to paint. */
  function addTilemap(o = {}) {
    const r = newRecord('tilemap', o); r.name = uniqueName(o.name ? o.name : 'Tiles'); r.position = [0, 0, o.z || 0];
    edit('Add tile map', () => { doc.objects.push(r); }); select(r.id); if (o.paint !== false) setTimeout(() => tileMode.enter(r.id), 0); return r;
  }
  function pickTileset() {
    const inp = h('input', { type: 'file', accept: 'image/*' });
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { const made = await tilesetFromFile(f, project); addTilemap(made); toast(`Cut into ${made.cols} × ${made.rows} tiles. The tile size can be changed on the right.`, { ms: 3800 }); } catch (err) { toast(err.message || 'That picture could not be read', { kind: 'error' }); } };
    inp.click();
  }
  function pickSpriteFiles() {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple: true });
    inp.onchange = async () => { const files = [...inp.files]; if (!files.length) return; await addSpriteFiles(files); };
    inp.click();
  }
  /** Pictures into sprites: a sheet is sliced into frames, several pictures of one size become one animated sprite, a GIF brings its frames. */
  async function addSpriteFiles(files) {
    let made = [];
    try { made = await importSprites(files, { project, ppm: doc.settings?.game2d?.ppm }); } catch (err) { toast(err.message || 'Those pictures could not be read', { kind: 'error' }); return false; }
    let last = null; for (const m of made) last = addSprite(null, m);
    if (last) { const r = rec(last.id || last); const n = r?.anims?.length; toast(n ? `Made a sprite with ${n} animation${n === 1 ? '' : 's'}${r.anims.length ? ` (${r.anims.map((a) => a.name).join(', ')})` : ''}. Slice… on the right adjusts its frames.` : 'Made a sprite. Slice… on the right splits a sprite sheet into frames.', { ms: 4200 }); }
    return made.length > 0;
  }
  function addCharacter(style = 'person', body = 'adult', o = {}) {
    const r = newRecord('character', { style, body, ...o, ...(mode === 'engine' ? { physics: { body: 'auto' } } : {}) });
    if (!o.position) { const c = sceneCenter(); const taken = doc.objects.some((x) => x.type === 'character' && Math.hypot(x.position[0] - c[0], x.position[2] - c[2]) < 0.6); r.position = [taken ? round(c[0] + 1.2 * doc.objects.filter((x) => x.type === 'character').length) : c[0], 0, c[2]]; }
    addObject(r); if (!doc.objects.some((x) => x.type === 'character' && x.id !== r.id)) toast('Pick a pose on the right, or press Tab to pose it by hand.', { ms: 3000 });
    return r;
  }
  function runGenerator(g) {
    const recs = g.make(); const group = recs[0];
    edit('Generate ' + g.name, () => { group.name = uniqueName(group.name); for (const r of recs) doc.objects.push(r); });
    select(group.id); vp.frame(group.id); toast(`Added ${g.name.toLowerCase()} — every piece is editable`, { ms: 2200 });
  }
  /** A size in the unit that reads best: 1.8 × 0.5 × 0.3 m, 42 × 18 × 6 cm or 4 × 2 × 2 mm. */
  const sizeText = (sz) => {
    const big = Math.max(...sz); const [k, unit] = big >= 1 ? [1, 'm'] : big >= 0.01 ? [100, 'cm'] : [1000, 'mm'];
    return sz.map((v) => { const x = v * k; return x >= 10 ? Math.round(x) : Math.round(x * 100) / 100; }).join(' × ') + ' ' + unit;
  };
  /**
   * A model file into the project (FBX and the other formats become GLB on the way, with the pictures and side files
   * that came with it); a file that only holds animations is offered to the selected model.
   */
  async function addModelFile(f, sides = []) {
    const dismiss = !/\.(glb|stl)$/i.test(f.name) ? toast(`Reading “${f.name}”…`, { ms: 0 }) : null;
    try {
      const a = await importModelAsset(project, f, sides);
      const sz = a?.meta?.size; const size = sz && sz.some((v) => v > 0) ? ` (${sizeText(sz)})` : '';
      const big = sz ? Math.max(...sz) : 0;
      if (a && big > 0 && (big < 0.01 || big > 2000)) (a.notes ||= []).push(big < 0.01 ? 'It is very small: if it should be bigger, raise Scale in its Model settings.' : 'It is very large: if it should be smaller, lower Scale in its Model settings.');
      if (a?.notes?.length) toast(`Imported “${f.name}”${size}. ${a.notes.join(' ')}`, { kind: 'warn', ms: 9000 });
      else if (a?.meta?.from && a.meta.from !== 'fbx') toast(`Imported “${f.name}”${size}.`, { kind: 'ok', ms: 2600 });
      return a;
    }
    catch (e) { toast(e.message || String(e), { kind: 'error', ms: 7000 }); return null; }
    finally { dismiss?.(); }
  }
  /** Picked or dropped files: models with the files that came with them (or in their zip). Returns the assets made and the files left over. */
  async function importModelFiles(files) {
    const g = await gatherModelFiles([...files]); const assets = [];
    for (const m of g.models) { const a = await addModelFile(m.file, m.sides); if (a) assets.push(a); }
    return { assets, others: g.others, found: g.models.length };
  }
  async function importModelFile() {
    const files = await platform.openFiles({ accept: MODEL_PICK_ACCEPT, multiple: true }); if (!files?.length) return;
    const r = await importModelFiles(files); for (const a of r.assets) addModel(a);
    if (!r.found) toast('No 3D model was found in what you picked.', { kind: 'warn' });
  }
  function addModel(a) {
    if (a.meta?.animationOnly) { // nothing to see: its animations go on a model instead
      const target = rec(selId);
      if (target?.type === 'model') { addClipFile(target, a); return target; }
      toast(`“${a.name}” holds only animations. Select a model with the same skeleton, then use “Add animations” in its Model section.`, { ms: 6000 });
      return null;
    }
    const fmt = (a.name.split('.').pop() || 'glb').toLowerCase();
    return addObject(newRecord('model', { name: a.name.replace(/\.\w+$/, ''), assetId: a.id, format: fmt === 'gltf' ? 'glb' : fmt, fileName: a.name }), { ground: false });
  }
  /** Lends a file's animations to a model (made for the same skeleton: parts are matched by name, and by size when made in other units). */
  async function addClipFile(r, a) {
    if (!r || r.type !== 'model' || !a) return null;
    if ((r.clips?.extra || []).some((x) => x.assetId === a.id) || r.model?.assetId === a.id) { toast(`“${r.name}” already has the animations from “${a.name}”.`); return r; }
    edit('Add animations', () => { r.clips = { ...(r.clips || {}), extra: [...(r.clips?.extra || []), { assetId: a.id, name: fileTitle(a.name) }] }; });
    // Say so when the file was made for a different skeleton
    const m = vp.objects.get(r.id)?.children.find((c) => !c.userData.id); const f = await clipFile(a.id, { getAssetURL: (id) => project.assets.url(id) });
    if (m && f) {
      const fit = fitClips(f.clips, m, { source: f.rest });
      if (!fit.clips.length) toast(`None of the animations in “${a.name}” fit “${r.name}”: they were made for a different skeleton.`, { kind: 'warn', ms: 7000 });
      else if (fit.matched < fit.total * 0.5) toast(`Only ${fit.matched} of ${fit.total} moving parts in “${a.name}” match “${r.name}”. It may have been made for a different skeleton.`, { kind: 'warn', ms: 7000 });
      else toast(`Added ${fit.clips.length === 1 ? `“${fit.clips[0].name}”` : `${fit.clips.length} animations`} to “${r.name}”.`, { kind: 'ok' });
    }
    return r;
  }
  async function addImagePlane(a) {
    let aspect = 1; try { const bmp = await createImageBitmap(await project.assets.blob(a.id)); aspect = bmp.width / bmp.height; } catch { }
    const r = newRecord('plane', { name: a.name.replace(/\.\w+$/, ''), params: { width: round(2 * aspect), depth: 2 }, rotation: [90, 0, 0], position: [0, 1.2, 0] });
    r.material = { preset: 'matte', color: '#ffffff', roughness: 0.8, map: a.id, doubleSided: true }; r.castShadow = true;
    return addObject(r, { ground: false });
  }
  async function applyTexture(assetId) {
    const r = rec(selId);
    if (r?.type === 'mesh') { edit('Apply image', () => { const mm = { ...(r.material || {}) }; const maps = { ...(mm.maps || {}) }; delete mm.map; maps.color = assetId; mm.maps = maps; if (mm.pattern) { delete mm.pattern; delete mm.preset; } r.material = mm; }); toast('Image applied to ' + r.name); }
    else await addImagePlane(project.assets.get(assetId));
  }

  /* ---------- Outliner ---------- */
  const RIG_ICON = { joint: 'git-commit-horizontal', control: 'circle-dot', ik: 'target', scatter: 'trees', field: 'wind' };
  const typeIcon = (r) => RIG_ICON[r.type] || (r.skin ? 'person-standing' : null) || (r.type === 'character' ? CHAR_STYLES[r.character?.style]?.icon || 'person-standing' : r.type === 'light' ? ({ directional: 'sun', point: 'lightbulb', spot: 'flashlight', hemisphere: 'cloud-sun', ambient: 'sun-medium' }[r.light?.kind] || 'lightbulb') : r.type === 'camera' ? 'camera' : r.type === 'particles' ? PARTICLE_PRESETS[r.particles?.preset]?.icon || 'sparkles' : r.type === 'model' ? 'package' : r.type === 'sprite' ? (r.anims?.length ? 'film' : 'image') : r.type === 'tilemap' ? 'grid-2x2' : r.type === 'group' ? 'boxes' : r.type === 'curve' ? 'spline' : r.geometry?.kind === 'surface' ? SURFACE_OPS[r.geometry.op]?.icon || 'spline' : PRIMITIVES[r.geometry?.kind]?.icon || (r.geometry?.kind === 'csg' ? 'squares-unite' : 'box'));
  function renderTree() {
    clear(tree); if (!doc) return;
    const kids = new Map(); for (const o of doc.objects) { const p = o.parent && rec(o.parent) ? o.parent : null; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(o); }
    const row = (r, depth) => {
      const badges = mode === 'engine' ? [...(r.behaviors || []).map((b) => BEHAVIORS[b.type] && (BEHAVIORS[b.type].badge || BEHAVIORS[b.type].label.split(/[:(]/)[0].trim())), (r.scripts || []).length ? 'script' : null, r.graph?.nodes?.length ? 'visual' : null, r.tags?.includes('template') ? 'template' : null].filter(Boolean).slice(0, 2) : [];
      const eye = iconBtn(r.visible === false ? 'eye-off' : 'eye', r.visible === false ? 'Show' : 'Hide', (e) => { e.stopPropagation(); edit(r.visible === false ? 'Show' : 'Hide', () => { r.visible = r.visible === false; }); }, { size: 'sm', cls: 'eye' });
      const el2 = h('div', { class: 'se-row' + (r.id === selId ? ' on' : extra.has(r.id) ? ' on2' : '') + (r.visible === false ? ' off' : ''), style: { paddingLeft: 6 + depth * 14 + 'px' }, draggable: true, dataset: { tip: 'Shift or Ctrl+click to select several' },
        onclick: (e) => (e.shiftKey || mod(e) ? toggleSel(r.id) : select(r.id)), ondblclick: () => rename(r), oncontextmenu: (e) => { if (!selIds().includes(r.id)) select(r.id); contextMenu(e, objectMenu(rec(selId) || r)); },
        ondragstart: (e) => { e.dataTransfer.setData('text/scene-obj', r.id); e.dataTransfer.effectAllowed = 'move'; },
        ondragover: (e) => { e.preventDefault(); el2.classList.add('drop'); }, ondragleave: () => el2.classList.remove('drop'),
        ondrop: (e) => { e.preventDefault(); e.stopPropagation(); el2.classList.remove('drop'); const id = e.dataTransfer.getData('text/scene-obj'); if (id && id !== r.id) setParent(id, r.id); } },
      icon(typeIcon(r), 14), h('span.nm', r.name || 'Object'), ...badges.map((b) => h('span.tagpill', b)), eye);
      tree.append(el2); for (const c of kids.get(r.id) || []) row(c, depth + 1);
    };
    for (const r of kids.get(null) || []) row(r, 0);
    if (!doc.objects.length) tree.append(h('div.small.muted', { style: 'padding:12px' }, 'Empty scene. Use Add to place shapes, lights and models.'));
  }
  async function rename(r) { const n = await ask({ title: 'Rename', value: r.name }); if (n?.trim()) edit('Rename', () => { r.name = n.trim(); }); }
  function objectMenu(r) {
    if (!r) return [];
    const meshes = doc.objects.filter((o) => o.type === 'mesh' && o.id !== r.id);
    const many = topSelected().length > 1; const n = topSelected().length;
    if (many) return [{ header: `${n} objects selected` },
      { label: `Duplicate all ${n}`, icon: 'copy', shortcut: 'Ctrl+D', onClick: () => duplicate(topSelected()) },
      { label: `Group all ${n}`, icon: 'boxes', onClick: groupSelected },
      topSelected().filter((x) => rec(x)?.type === 'mesh').length > 1 ? { label: 'Combine into one shape', icon: 'squares-unite', title: 'Join the selected shapes into one editable shape, each staying where it is', onClick: () => combineSelected() } : null,
      { label: 'Hide them', icon: 'eye-off', onClick: () => { const ids = selIds(); edit('Hide', () => { for (const x of ids) rec(x).visible = false; }); select(null); } },
      '-', { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection },
      '-', { label: `Delete all ${n}`, icon: 'trash-2', danger: true, shortcut: 'Del', onClick: removeSelected }];
    return [r.type === 'mesh' ? { label: 'Edit shape', icon: 'pen-tool', shortcut: 'Tab', onClick: () => editMode.enter(r.id) } : null,
      r.type === 'character' ? { label: 'Pose by hand', icon: 'person-standing', shortcut: 'Tab', onClick: () => poseMode.enter(r.id) } : null,
      r.type === 'character' ? { label: 'Ready-made pose', icon: 'sparkles', submenu: Object.entries(POSES).map(([k, p]) => ({ label: p.label, icon: p.icon, checked: r.posePreset === k, onClick: () => edit('Pose: ' + p.label, () => { r.pose = presetPose(r.character, k); r.posePreset = k; }) })) } : null,
      r.type === 'character' ? '-' : null,
      r.type === 'mesh' ? { label: 'Sculpt', icon: 'brush', onClick: () => sculptMode.enter(r.id) } : null,
      r.type === 'mesh' ? { label: 'Edit UVs (texture layout)', icon: 'layout-grid', onClick: () => E.openUVEditor() } : null,
      r.type === 'tilemap' ? { label: 'Paint tiles', icon: 'paintbrush', onClick: () => tileMode.enter(r.id) } : null,
      r.type === 'mesh' && r.modifiers?.length ? { label: 'Apply modifiers', icon: 'check', title: 'Make the modifiers part of the shape', onClick: () => applyMods(r, r.modifiers.length - 1) } : null,
      r.type === 'mesh' ? '-' : null,
      { label: 'Rename…', icon: 'pencil', onClick: () => rename(r) }, { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: () => duplicate(r.id) }, { label: 'Focus', icon: 'focus', shortcut: 'F', onClick: () => vp.frame(r.id) },
      r.type === 'mesh' || r.type === 'model' || r.type === 'character' ? { label: 'Drop to ground', icon: 'arrow-down', onClick: () => dropToGround(r.id) } : null,
      r.type === 'mesh' ? { label: 'Separate loose parts', icon: 'split', title: 'Each piece that does not touch the rest becomes its own shape', onClick: () => separateParts(r.id) } : null,
      r.type === 'mesh' && meshes.length ? { label: 'Combine with', icon: 'squares-unite', submenu: meshes.map((o) => ({ label: o.name, submenu: [{ label: `Merge (${r.name} + ${o.name})`, icon: 'squares-unite', onClick: () => boolean('union', r.id, o.id) }, { label: `Cut ${o.name} out of ${r.name}`, icon: 'squares-subtract', onClick: () => boolean('subtract', r.id, o.id) }, { label: 'Keep only the overlap', icon: 'squares-intersect', onClick: () => boolean('intersect', r.id, o.id) }] })) } : null,
      { label: 'Group', icon: 'boxes', onClick: groupSelected }, r.parent ? { label: 'Move out of group', icon: 'corner-up-right', onClick: () => setParent(r.id, null) } : null,
      mode === 'engine' ? { label: r.tags?.includes('template') ? 'Stop being a template' : 'Use as template (for spawning)', icon: 'boxes', onClick: () => edit('Template', () => { r.tags = r.tags || []; if (r.tags.includes('template')) r.tags = r.tags.filter((t) => t !== 'template'); else r.tags.push('template'); }) } : null,
      '-', { label: 'Select all', shortcut: 'Ctrl+A', onClick: selectAll }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', title: 'Select everything else', onClick: invertSelection },
      '-', { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: () => removeObject(r.id) }];
  }
  /* ---------- Joining shapes into one, and splitting loose parts ---------- */
  /** One editable shape from several (each keeps where it is; modifiers become part of it). Returns the new shape's id. */
  function combineSelected(ids = topSelected()) {
    const list = ids.map(rec).filter((r) => r?.type === 'mesh');
    if (list.length < 2) { toast('Select two or more shapes to combine them.', { ms: 2200 }); return null; }
    const byId = new Map(doc.objects.map((o) => [o.id, o]));
    let m; try { m = combineMeshes(list.map((r) => ({ mesh: finalMesh(r), matrix: recordMatrix(r, byId).toArray() }))); } catch (e) { toast('Could not combine: ' + e.message, { kind: 'error' }); return null; }
    const c = meshBounds(m).center; for (const p of m.v) { p[0] -= c[0]; p[1] -= c[1]; p[2] -= c[2]; }
    const first = list[0]; const out = JSON.parse(JSON.stringify(first));
    Object.assign(out, { id: 'obj_' + Math.random().toString(36).slice(2, 10), name: uniqueName(first.name.replace(/ \((combined|merged|cut|overlap)\)$/, '') + ' (combined)'), position: c.map(round), rotation: [0, 0, 0], scale: [1, 1, 1], geometry: meshGeometry(m, first.geometry?.kind === 'mesh' ? first.geometry : {}) });
    delete out.parent; delete out.modifiers; delete out.keys;
    const gone = new Set(list.map((r) => r.id)); const looks = new Set(list.map((r) => JSON.stringify(r.material || {}))).size;
    edit('Combine shapes', () => {
      for (const o of doc.objects) if (!gone.has(o.id) && gone.has(o.parent)) reparent(o, null, byId); // children stay where they are
      doc.objects = doc.objects.filter((o) => !gone.has(o.id)); doc.objects.push(out);
    });
    select(out.id); toast(looks > 1 ? `Combined ${list.length} shapes. The new shape uses the look of “${first.name}”.` : `Combined ${list.length} shapes into one. Undo brings them back.`, { ms: 2800 });
    return out.id;
  }
  /** Each piece of a shape that does not touch the rest becomes its own shape. Returns the ids. */
  function separateParts(id) {
    const r = rec(id); if (r?.type !== 'mesh') return null;
    let parts; try { parts = looseParts(finalMesh(r)); } catch (e) { toast('Could not separate: ' + e.message, { kind: 'error' }); return null; }
    if (parts.length < 2) { toast('This shape is already one piece.', { ms: 2000 }); return null; }
    if (parts.length > 500) { toast(`That would make ${parts.length} shapes. Separate a smaller shape, or delete some pieces first.`, { kind: 'warn', ms: 3200 }); return null; }
    parts.sort((a, b) => b.f.length - a.f.length); // the biggest piece stays this shape (with its animation and pivot)
    const local = new THREE.Matrix4().compose(new THREE.Vector3().fromArray(r.position || [0, 0, 0]), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(r.rotation || [0, 0, 0]).map((v) => v * DEG))), new THREE.Vector3().fromArray(r.scale || [1, 1, 1]));
    const base = r.name.replace(/ part( \d+)?$/, ''); const ids = [r.id];
    edit('Separate parts', () => {
      const from = r.geometry?.kind === 'mesh' ? r.geometry : {}; r.geometry = meshGeometry(parts[0], from); delete r.modifiers;
      for (const p of parts.slice(1)) {
        const c = meshBounds(p).center; for (const v of p.v) { v[0] -= c[0]; v[1] -= c[1]; v[2] -= c[2]; } // each new piece turns around its own middle
        const copy = JSON.parse(JSON.stringify(r)); copy.id = 'obj_' + Math.random().toString(36).slice(2, 10); copy.name = uniqueName(base + ' part'); delete copy.keys;
        copy.geometry = meshGeometry(p, from); copy.position = new THREE.Vector3().fromArray(c).applyMatrix4(local).toArray().map(round);
        doc.objects.push(copy); ids.push(copy.id);
      }
    });
    toast(`Split into ${parts.length} shapes.`, { ms: 2000 });
    return ids;
  }
  function boolean(op, aId, bId) {
    const A = rec(aId), B = rec(bId); if (!A || !B) return;
    const byId = new Map(doc.objects.map((o) => [o.id, o]));
    const wa = recordMatrix(A, byId), wb = recordMatrix(B, byId); const rel = wa.clone().invert().multiply(wb);
    const geoA = A.modifiers?.length ? bakedGeometry(A) : A.geometry, geoB = B.modifiers?.length ? bakedGeometry(B) : B.geometry; // modifiers become part of the shapes first
    edit({ union: 'Merge', subtract: 'Cut out', intersect: 'Intersect' }[op], () => {
      A.geometry = { kind: 'csg', op, a: { geometry: geoA, matrix: new THREE.Matrix4().toArray() }, b: { geometry: geoB, matrix: rel.toArray() } }; delete A.modifiers;
      A.name = A.name.replace(/ \(.*\)$/, '') + (op === 'subtract' ? ' (cut)' : op === 'union' ? ' (merged)' : ' (overlap)');
      doc.objects = doc.objects.filter((o) => o.id !== B.id);
    });
    select(A.id); toast('Done. Undo brings both shapes back.', { ms: 2200 });
  }

  /* ---------- Inspector ---------- */
  let xyzInputs = null;
  function renderRight() {
    clear(right); xyzInputs = null; keyBtns.length = 0; if (!doc) return;
    if (tool?.inspector) { right.append(...tool.inspector()); return; }
    const r = rec(selId);
    const extra = opts.rightTabs?.() || [];
    const items = [{ value: 'object', label: r ? 'Object' : 'Scene' }, ...extra.map((t) => ({ value: t.id, label: t.label }))];
    if (!items.some((i) => i.value === rightTab)) rightTab = 'object';
    if (items.length > 1) right.append(tabs({ items, value: rightTab, onChange: (v) => { rightTab = v; renderRight(); } }));
    if (rightTab !== 'object') { const t = extra.find((x) => x.id === rightTab); right.append(t.render()); return; }
    if (!r) { right.append(...sceneSections()); return; }
    right.append(...objectSections(r));
  }
  const sec = (title, ...children) => h('div.se-sec', h('div.se-sec-h', typeof title === 'string' ? h('span.grow', title) : title), ...children.filter(Boolean));
  function vecRow(label, r, key, step, decimals = 3) {
    const ins = [0, 1, 2].map((i) => num({ value: +(r[key][i] ?? 0).toFixed(decimals), step, onChange: (v) => edit('Change ' + label.toLowerCase(), () => { r[key] = [...r[key]]; r[key][i] = v; }, { merge: true, soft: true }) }));
    return { el: h('div.se-xyz', h('span', keyBtn(r, key), label), ...ins), ins };
  }
  function updateTransformInputs(r) { opts.onValues?.(r); if (!xyzInputs || r.id !== selId) return; for (const [key, ins] of Object.entries(xyzInputs)) ins.forEach((inp, i) => { if (document.activeElement !== inp) inp.value = +(+r[key][i]).toFixed(3); }); }
  function objectSections(r) {
    const out = [];
    const nameIn = textInput({ value: r.name, onChange: (v) => v.trim() && edit('Rename', () => { r.name = v.trim(); }, { soft: true }) });
    out.push(sec(h('span.grow', h('span.row', icon(typeIcon(r), 14), ' ', r.type === 'mesh' ? (r.geometry?.kind === 'mesh' ? 'Editable shape' : r.geometry?.kind === 'surface' ? 'Surface' : PRIMITIVES[r.geometry?.kind]?.label || 'Shape') : ({ tilemap: 'Tile map', field: 'Force field', particles: 'Particle effect' }[r.type] || r.type[0].toUpperCase() + r.type.slice(1)))), nameIn,
      h('div.row', iconBtn('copy', 'Duplicate', () => duplicate(r.id), { size: 'sm' }), iconBtn('focus', 'Focus', () => vp.frame(r.id), { size: 'sm' }), iconBtn('arrow-down', 'Drop to ground', () => dropToGround(r.id), { size: 'sm' }), h('div.spacer'), iconBtn('trash-2', 'Delete', () => removeObject(r.id), { size: 'sm' }))));
    const P = vecRow('Position', r, 'position', 0.1), R = vecRow('Rotation', r, 'rotation', 5, 1), Sc = vecRow('Scale', r, 'scale', 0.1);
    xyzInputs = { position: P.ins, rotation: R.ins, scale: Sc.ins };
    if (r.type !== 'scatter') out.push(sec('Transform', h('div.se-xyz', h('span'), h('span.small.dim', { style: 'text-align:center' }, 'X'), h('span.small.dim', { style: 'text-align:center' }, 'Y'), h('span.small.dim', { style: 'text-align:center' }, 'Z')), P.el, R.el, Sc.el,
      h('div.row', button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => edit('Reset transform', () => { r.rotation = [0, 0, 0]; r.scale = [1, 1, 1]; }) }), button({ label: 'Uniform scale ×2', size: 'sm', variant: 'ghost', onClick: () => edit('Scale', () => { r.scale = r.scale.map((v) => round(v * 2)); }) }), button({ label: '÷2', size: 'sm', variant: 'ghost', onClick: () => edit('Scale', () => { r.scale = r.scale.map((v) => round(v / 2)); }) }))));
    if (r.type === 'character') out.push(...characterSections(r, { edit, sec, keyBtn, poseMode, mode, uniqueName }));
    if (r.type === 'mesh' && r.geometry?.kind !== 'csg') out.push(shapeSection(r));
    if (r.type === 'mesh' && r.geometry?.kind === 'csg') out.push(sec('Shape', h('div.small.muted', 'Made by combining shapes.'), h('div.row.wrap', button({ label: 'Undo the combine', size: 'sm', onClick: () => undo() }), button({ icon: 'pen-tool', label: 'Edit shape', size: 'sm', onClick: () => editMode.enter(r.id) }))));
    if (r.type === 'mesh') out.push(modifierSection(r));
    if (r.type === 'curve') out.push(curveSection(r));
    if (r.type === 'mesh' || (r.type === 'model' && r.material) || (r.type === 'curve' && r.curve?.tube > 0)) out.push(materialSection(r));
    if (r.type === 'mesh') out.push(...materialExtraSections(r, matEnv));
    if (r.type === 'light') out.push(lightSection(r));
    if (r.type === 'particles') out.push(particlesSection(r));
    if (fx) out.push(...fx.sections(r, { sec, edit, keyBtn }));
    if (r.type === 'camera') out.push(...cameraSections(r, { edit, sec, keyBtn, vp, doc, aspect: renderAspect, objects: () => doc.objects,
      focusNow: (c) => { const o = vp.objects.get(c.id); return o?.isCamera ? vp.focusDepth(o, null) : 5; },
      setMain: (c, v) => edit('Game camera', () => { c.camera = { ...c.camera, main: v }; }),
      cameraToView: (c) => { tl.pause(); cameraToView(c); }, isLooking: (c) => vp.lookThrough === c.id,
      lookThrough: (c) => { if (vp.lookThrough === c.id) toggleLookThrough(false); else { if (activeCamera() !== c.id) setActiveCamera(c.id); toggleLookThrough(true); } renderRight(); } }));
    if (r.type === 'model') out.push(...modelSections(r));
    if (r.type === 'sprite') out.push(...spriteSections(r, { edit, sec, project, vp, scene: doc }));
    if (r.type === 'tilemap') out.push(...tilemapSections(r, { edit, sec, project, tileMode }));
    out.push(animSection(r));
    if (r.type === 'mesh' || r.type === 'model' || r.type === 'character' || (r.type === 'curve' && r.curve?.tube > 0)) out.push(h('div.se-sec', h('div.se-sec-h', h('span.grow', 'Shadows')), h('div.row', h('label.row.small', toggle({ value: r.castShadow !== false, onChange: (v) => edit('Shadows', () => { r.castShadow = v; }) }), 'Casts'), h('label.row.small', toggle({ value: r.receiveShadow !== false, onChange: (v) => edit('Shadows', () => { r.receiveShadow = v; }) }), 'Receives'))));
    if (rig) out.push(...rig.sections(r, { sec, edit, keyBtn }));
    out.push(...(opts.objectSections?.(r, { edit, sec, rec, refresh }) || []));
    return out;
  }
  function shapeSection(r) {
    const kind = r.geometry.kind; if (kind === 'surface') return surfaceSection(r);
    if (kind === 'mesh') {
      const st = meshStats(baseMesh(r.geometry));
      return sec('Shape', h('div.small.muted', `${st.verts} points · ${st.faces} faces · ${st.tris} triangles${r.modifiers?.some((m) => m.enabled !== false) ? ' (before modifiers)' : ''}`),
        h('div.row.wrap', button({ icon: 'pen-tool', label: 'Edit shape', title: 'Edit points, edges and faces (Tab)', size: 'sm', variant: 'subtle', onClick: () => editMode.enter(r.id) }),
          button({ icon: 'brush', label: 'Sculpt', title: 'Shape it with brushes, like clay', size: 'sm', variant: 'subtle', onClick: () => sculptMode.enter(r.id) }), button({ icon: 'layout-grid', label: 'UVs', title: 'Edit the texture layout: where a picture goes on this shape', size: 'sm', variant: 'subtle', onClick: () => E.openUVEditor() })),
        field('Shading', segmented({ options: [{ value: 'auto', label: 'Auto' }, { value: 'smooth', label: 'Smooth' }, { value: 'flat', label: 'Flat' }], value: r.geometry.shading || 'auto', onChange: (v) => edit('Shading', () => { r.geometry = { ...r.geometry, shading: v }; }) })),
        ...smoothRows(r));
    }
    const params = r.geometry.params ||= {}; const defs = PRIMITIVES[kind]?.params || {};
    const rows = Object.keys(defs).map((k) => {
      const v = params[k] ?? defs[k]; const set = (val) => edit('Shape', () => { r.geometry = { ...r.geometry, params: { ...params, [k]: val } }; }, { merge: true, soft: typeof val === 'number' });
      if (typeof defs[k] === 'boolean') return h('label.row.small', toggle({ value: !!v, onChange: set }), PARAM_LABELS[k] || k);
      if (typeof defs[k] === 'string') return field(PARAM_LABELS[k] || k, textInput({ value: v, onChange: set }));
      const integer = ['detail', 'segments', 'seed'].includes(k);
      return field(PARAM_LABELS[k] || k, num({ value: v, step: integer ? 1 : 0.05, min: integer ? (k === 'seed' ? 0 : 1) : 0, onChange: set }));
    });
    return sec('Shape', h('div.se-grid2', ...rows), kind === 'terrain' ? button({ label: 'New random landscape', icon: 'dices', size: 'sm', onClick: () => edit('Terrain', () => { r.geometry = { ...r.geometry, params: { ...params, seed: Math.floor(Math.random() * 10000) } }; }) }) : null,
      h('div.row.wrap', button({ icon: 'pen-tool', label: 'Edit shape', title: 'Move points, edges and faces, extrude, bevel and more (Tab). The settings above are fixed after that.', size: 'sm', variant: 'subtle', onClick: () => editMode.enter(r.id) }),
        button({ icon: 'brush', label: 'Sculpt', title: 'Shape it with brushes, like clay. The settings above are fixed after that.', size: 'sm', variant: 'subtle', onClick: () => sculptMode.enter(r.id) }), button({ icon: 'layout-grid', label: 'UVs', title: 'Edit the texture layout: where a picture goes on this shape. The settings above are fixed after that.', size: 'sm', variant: 'subtle', onClick: () => E.openUVEditor() })),
      ...(kind === 'terrain' || kind === 'text' || kind === 'plane' ? [] : smoothRows(r)));
  }
  /** Smooth preview: show a shape rounded (subdivided) while its simple cage stays what you edit. Keys 1, 2 and 3. */
  function smoothRows(r) {
    const s = r.smooth || {}; const mode = !s.on ? 'off' : s.cage ? 'cage' : 'on';
    return [field('Smooth preview', segmented({ options: [{ value: 'off', label: 'Off', title: 'The shape as it is (1)' }, { value: 'cage', label: 'With cage', title: 'Smooth, with the edges you edit drawn over it (2)' }, { value: 'on', label: 'Smooth', title: 'Rounded by splitting every face, in the view and in renders (3)' }], value: mode, onChange: (v) => setSmooth([r], v) })),
      s.on ? field('Smoothness', num({ value: s.levels || 2, min: 1, max: 3, step: 1, width: 60, title: 'How many times every face is split (each level has four times the faces)', onChange: (v) => edit('Smoothness', () => { r.smooth = { ...r.smooth, levels: Math.round(v) }; }) })) : null,
      s.on ? h('div.row.wrap', button({ label: 'Make it permanent', icon: 'check', size: 'sm', variant: 'subtle', title: 'Turn the smooth preview into the real shape (more points to edit)', onClick: () => bakeSmooth(r) })) : null].filter(Boolean);
  }
  /** mode: 'off' | 'on' | 'cage' (or 'toggle'), for the given shapes. */
  function setSmooth(recs, mode) {
    const list = recs.filter((x) => x?.type === 'mesh'); if (!list.length) return false;
    edit(mode === 'off' ? 'Smooth preview off' : 'Smooth preview', () => { for (const x of list) { if (mode === 'off') delete x.smooth; else x.smooth = { levels: 2, ...(x.smooth || {}), on: true, cage: mode === 'cage' }; } });
    return true;
  }
  function bakeSmooth(r) {
    const geo = meshGeometry(finalMesh(r, {}, { preview: true }), r.geometry?.kind === 'mesh' ? r.geometry : {});
    edit('Make smooth permanent', () => { r.geometry = geo; delete r.smooth; delete r.modifiers; });
  }
  /* ---------- Modifiers: changes on top of a shape that can be turned off, reordered or applied ---------- */
  const rid = () => 'mod_' + Math.random().toString(36).slice(2, 9);
  function applyMods(r, upTo) {
    const keep = (r.modifiers || []).slice(upTo + 1); const use = { ...r, modifiers: (r.modifiers || []).slice(0, upTo + 1) };
    let geo; try { geo = bakedGeometry(use); } catch (e) { toast('Could not apply: ' + e.message, { kind: 'error' }); return; }
    edit('Apply modifier', () => { r.geometry = geo; if (keep.length) r.modifiers = keep; else delete r.modifiers; });
    toast('Applied. The shape now includes the change.', { ms: 1800 });
  }
  function modifierSection(r) {
    const mods = r.modifiers || [];
    const change = (label, fn, soft = false) => edit(label, () => { r.modifiers = (r.modifiers || []).map((m) => ({ ...m })); fn(r.modifiers); if (!r.modifiers.length) delete r.modifiers; }, { merge: true, soft });
    const axisSeg = (m, i, k) => segmented({ options: ['x', 'y', 'z'].map((a) => ({ value: a, label: a.toUpperCase() })), value: m[k] || 'x', onChange: (v) => change('Modifier', (list) => { list[i][k] = v; }) });
    const items = mods.map((m, i) => {
      const def = MODIFIERS[m.type]; if (!def) return null;
      const ctl = Object.keys(def.params).map((k) => {
        const v = m[k] ?? def.params[k]; const label = def.labels?.[k] || MOD_PARAM_LABELS[k] || k;
        if (k === 'axis' || k === 'up') return field(label, axisSeg(m, i, k));
        if (typeof def.params[k] === 'boolean') return h('label.row.small', toggle({ value: v !== false, onChange: (x) => change('Modifier', (list) => { list[i][k] = x; }) }), label);
        const ints = ['levels', 'count', 'iterations', 'seed'].includes(k);
        const step = ints ? 1 : k === 'angle' || k === 'twist' ? 5 : k === 'offset' ? 0.01 : Math.abs(def.params[k]) < 0.01 ? 0.001 : Math.abs(def.params[k]) < 0.2 ? 0.01 : 0.1;
        return field(label, num({ value: v, step, min: k === 'levels' ? 0 : ints ? 1 : ['angle', 'amount', 'gap', 'thickness', 'strength', 'curve', 'amplitude', 'offset', 'twist'].includes(k) ? -Infinity : k === 'length' ? 0.01 : 0, max: k === 'levels' ? 5 : k === 'count' ? 200 : k === 'iterations' ? 50 : Infinity, onChange: (x) => change('Modifier', (list) => { list[i][k] = x; }) }));
      });
      return h('div.se-item', h('div.se-item-h', icon(def.icon, 14), h('span.grow', def.label),
        toggle({ value: m.enabled !== false, title: 'Show this change', onChange: (x) => change(x ? 'Turn on modifier' : 'Turn off modifier', (list) => { list[i].enabled = x; }) }),
        iconBtn('arrow-up', 'Move up (changes the order they apply in)', () => change('Reorder modifiers', (list) => { if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]]; }), { size: 'sm', disabled: i === 0 }),
        iconBtn('check', 'Apply: make it part of the shape', () => applyMods(r, i), { size: 'sm' }),
        iconBtn('x', 'Remove', () => change('Remove modifier', (list) => { list.splice(i, 1); }), { size: 'sm' })),
        h('div.small.muted', def.desc), h('div.se-grid2', ...ctl), def.custom ? deform?.modifierExtras(r, m, i, change) || null : null);
    });
    const add = (k) => change('Add ' + MODIFIERS[k].label, (list) => { list.push({ id: rid(), type: k, ...MODIFIERS[k].params }); });
    return sec(h('span.grow', 'Modifiers'), mods.length ? null : h('div.small.muted', 'Changes on top of the shape that you can turn off, reorder or apply later: smooth it, mirror it, repeat it, bend it…'), ...items,
      h('div.row.wrap', button({ icon: 'plus', label: 'Add modifier', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, Object.entries(MODIFIERS).map(([k, d]) => ({ label: d.label, icon: d.icon, title: d.desc, onClick: () => add(k) })), { minWidth: 220 }) }),
        mods.length > 1 ? button({ label: 'Apply all', icon: 'check', size: 'sm', variant: 'ghost', onClick: () => applyMods(r, mods.length - 1) }) : null));
  }
  const matEnv = { edit, sec: (...a) => sec(...a), project, platform, shell, refresh: () => refresh(), getAssetURL: (id) => project.assets.url(id) };
  function materialSection(r) {
    const m = r.material ||= { color: '#cccccc' };
    const set = (patch, label = 'Material', soft = true) => edit(label, () => { r.material = { ...r.material, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete r.material[k]; }, { merge: true, soft });
    const presetGrid = materialLibrary(r, matEnv);
    const tex = materialMaps(m).color ? project.assets.get(materialMaps(m).color) : null;
    return sec([h('span.grow', 'Material'), iconBtn('bookmark', 'Save to my materials (to use again in this project)', () => saveMine(r, matEnv).then((ok) => ok && renderRight()), { size: 'sm' })], presetGrid,
      h('div.row', field([keyBtn(r, 'color'), tex ? 'Tint' : 'Color'], colorInput({ value: m.color || '#cccccc', onInput: (v) => set({ color: v, ...(tex ? { tintMap: true } : {}) }) })), tex ? button({ label: 'Edit picture in Photo', size: 'sm', variant: 'ghost', onClick: () => shell.send('photo', { kind: 'asset', assetId: materialMaps(m).color }) }) : h('div.spacer')),
      slider({ label: 'Metal', min: 0, max: 1, step: 0.01, value: m.metalness ?? 0, onInput: (v) => set({ metalness: v }) }).el,
      slider({ label: materialMaps(m).roughness ? 'Roughness (× its picture)' : 'Roughness', min: 0, max: 1, step: 0.01, value: m.roughness ?? 0.5, onInput: (v) => set({ roughness: v }) }).el,
      withKey(slider({ label: 'Opacity', min: 0, max: 1, step: 0.01, value: m.opacity ?? 1, onInput: (v) => set({ opacity: v }) }).el, r, 'opacity'),
      h('div.row', field('Glow', colorInput({ value: m.emissive || '#000000', onInput: (v) => set({ emissive: v, emissiveIntensity: m.emissiveIntensity || 1.5 }) })), slider({ min: 0, max: 5, step: 0.1, value: m.emissiveIntensity ?? 0, onInput: (v) => set({ emissiveIntensity: v }) }).el),
      h('div.row.wrap', h('label.row.small', toggle({ value: !!m.wireframe, onChange: (v) => set({ wireframe: v }, 'Wireframe', false) }), 'Wireframe'), h('label.row.small', toggle({ value: !!m.flat, onChange: (v) => set({ flat: v }, 'Flat shading', false) }), 'Low-poly look'), h('label.row.small', toggle({ value: !!m.doubleSided, onChange: (v) => set({ doubleSided: v }, 'Two-sided', false) }), 'Two-sided')),
      button({ label: 'Describe a material…', icon: 'sparkles', size: 'sm', onClick: () => aiMaterial(r) }));
  }
  async function aiMaterial(r) {
    const text = await ask({ title: 'Describe the material', label: 'For example: “shiny gold”, “rusty metal”, “glowing blue glass”, “dark wood”.', placeholder: 'brushed copper', okLabel: 'Apply' }); if (!text?.trim()) return;
    let m = null;
    if (ai.hasAny('fast')) { try { m = await ai.json(`Pick physically based material values for: "${text}". Return JSON {"color":"#hex","metalness":0-1,"roughness":0-1,"emissive":"#hex or null","emissiveIntensity":0-5,"opacity":0-1,"transmission":0-1,"pattern":"none|wood|stone|bricks|checker|grid|noise"}.`, { purpose: 'fast', effort: 'low' }); } catch (e) { console.warn(e); } }
    m ||= guessMaterial(text);
    if (!m) { toast('I could not match that. Try words like gold, glass, wood, red plastic, neon.', { kind: 'warn' }); return; }
    const clean = { color: m.color || '#cccccc', metalness: clamp(+m.metalness || 0, 0, 1), roughness: clamp(+(m.roughness ?? 0.5), 0, 1) };
    if (m.emissive && m.emissive !== '#000000' && m.emissive !== 'null') { clean.emissive = m.emissive; clean.emissiveIntensity = +m.emissiveIntensity || 1.5; }
    if (m.opacity != null && +m.opacity < 1) clean.opacity = clamp(+m.opacity, 0.05, 1);
    if (+m.transmission > 0) { clean.transmission = clamp(+m.transmission, 0, 1); clean.thickness = 0.5; }
    if (m.pattern && m.pattern !== 'none' && MATERIAL_PRESETS[m.pattern === 'noise' ? 'stone' : m.pattern]) clean.pattern = m.pattern;
    if (m.preset) clean.preset = m.preset;
    edit('Material: ' + text, () => { r.material = clean; }); toast('Material applied. Fine-tune it with the sliders.', { ms: 2200 });
  }
  const withKey = (el, r, ch) => { el.querySelector('.slider-head')?.prepend(keyBtn(r, ch)); return el; };
  function lightSection(r) {
    const l = r.light; const set = (patch, soft = true) => edit('Light', () => { r.light = { ...r.light, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete r.light[k]; }, { merge: true, soft });
    const tgt = l.target || [0, 0, 0]; const area = l.kind === 'area'; const aims = l.kind === 'directional' || l.kind === 'spot' || (area && l.aim !== false);
    const temp = !!l.kelvin; const kc = (k) => '#' + kelvinColor(k).getHexString(THREE.SRGBColorSpace);
    const kelvinRow = temp ? [withKey(slider({ label: 'Temperature', min: 1500, max: 12000, step: 50, unit: ' K', value: l.kelvin, onInput: (v) => set({ kelvin: v }) }).el, r, 'kelvin'),
      h('div.se-kelvin', { style: { background: `linear-gradient(90deg, ${[1500, 2500, 3500, 4500, 5500, 6500, 8000, 10000, 12000].map(kc).join(', ')})` } }),
      field('Like', selectInput({ options: [{ value: '', label: 'Choose a light source…' }, ...KELVIN_PRESETS.map(([k, n]) => ({ value: String(k), label: `${n} · ${k} K` }))], value: String(KELVIN_PRESETS.find(([k]) => k === l.kelvin)?.[0] || ''), onChange: (v) => v && set({ kelvin: +v }, false) }))] : [];
    return sec('Light',
      temp ? null : field([keyBtn(r, 'lightColor'), 'Color'], colorInput({ value: l.color || '#ffffff', onInput: (v) => set({ color: v }) })),
      l.kind !== 'ambient' && l.kind !== 'hemisphere' ? h('label.row.small', { title: 'Set the color the way film crews do: warm lamps are around 3200 K, daylight around 5600 K' }, toggle({ value: temp, onChange: (v) => set({ kelvin: v ? 5600 : undefined }, false) }), 'Color by temperature (kelvin)') : null,
      ...kelvinRow,
      withKey(slider({ label: 'Brightness', min: 0, max: area ? 20 : 5, step: 0.05, value: l.intensity ?? 1, onInput: (v) => set({ intensity: v }) }).el, r, 'intensity'),
      l.kind === 'spot' ? slider({ label: 'Cone angle', min: 5, max: 80, value: l.angle ?? 35, unit: '°', onInput: (v) => set({ angle: v }) }).el : null,
      l.kind === 'spot' ? slider({ label: 'Soft edge', min: 0, max: 1, step: 0.01, value: l.penumbra ?? 0.35, onInput: (v) => set({ penumbra: v }) }).el : null,
      l.kind === 'spot' ? h('div', { title: 'How big the lamp is. Bigger lamps cast softer shadows in Photoreal renders.' }, slider({ label: 'Lamp size', min: 0, max: 0.6, step: 0.01, value: l.size ?? 0.05, format: (v) => Math.round(v * 100) + ' cm', reset: 0.05, onInput: (v) => set({ size: v }) }).el) : null,
      area ? field('Shape', segmented({ options: [{ value: 'rect', label: 'Panel' }, { value: 'round', label: 'Disc' }], value: l.round ? 'round' : 'rect', onChange: (v) => set({ round: v === 'round' || undefined }, false) })) : null,
      area ? h('div.se-grid2', field(l.round ? 'Size (m)' : 'Width (m)', num({ value: l.width ?? 1.5, min: 0.01, max: 100, step: 0.1, onChange: (v) => set({ width: v }, false) })), l.round ? null : field('Height (m)', num({ value: l.height ?? 1, min: 0.01, max: 100, step: 0.1, onChange: (v) => set({ height: v }, false) }))) : null,
      area ? h('label.row.small', { title: 'Off: turn the panel yourself with the rotate tool' }, toggle({ value: l.aim !== false, onChange: (v) => set({ aim: v ? undefined : false }, false) }), 'Face a point') : null,
      l.kind === 'hemisphere' ? field('Ground color', colorInput({ value: l.groundColor || '#3a3027', onInput: (v) => set({ groundColor: v }) })) : null,
      aims ? h('div.se-xyz', h('span', 'Aim at'), ...[0, 1, 2].map((i) => num({ value: tgt[i], step: 0.5, onChange: (v) => { const t = [...tgt]; t[i] = v; set({ target: t }, false); } }))) : null,
      aims ? field('Aim at a shape', selectInput({ options: [{ value: '', label: 'Choose…' }, ...doc.objects.filter((o) => o.id !== r.id && ['mesh', 'model', 'character', 'sprite'].includes(o.type)).map((o) => ({ value: o.id, label: o.name || o.id }))], value: '', onChange: (id) => id && aimAt(r, id) })) : null,
      area ? h('div.small.muted', 'Area lights give soft light. Their soft shadows show in the photoreal render.') : null,
      l.kind !== 'hemisphere' && l.kind !== 'ambient' && !area ? h('label.row.small', toggle({ value: l.castShadow !== false, onChange: (v) => set({ castShadow: v }, false) }), 'Casts shadows') : null);
  }
  /** Point a light at the middle of a shape. */
  function aimAt(r, id) {
    const o = vp.objects.get(id); if (!o) return; const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
    edit('Aim light', () => { r.light = { ...r.light, target: [round(c.x), round(c.y), round(c.z)] }; }); toast(`Aimed at “${rec(id)?.name || 'the shape'}”.`, { ms: 1800 });
  }
  /** Particle effect settings: a kind (fire, smoke, rain…) and everything about how it looks and moves. */
  function particlesSection(r) {
    const p = r.particles || {}; const pr = PARTICLE_PRESETS[p.preset] || PARTICLE_PRESETS.fire; const v = (k) => p[k] ?? pr[k];
    const set = (patch, soft = true) => edit('Effect', () => { r.particles = { ...r.particles, ...patch }; }, { merge: true, soft });
    const area = v('area') || [0, 0, 0];
    return sec('Effect',
      field('Kind', selectInput({ options: (mode === 'engine' ? LOOPING_EFFECTS : [...LOOPING_EFFECTS, ...BURST_EFFECTS]).map((k) => ({ value: k, label: PARTICLE_PRESETS[k].label + (PARTICLE_PRESETS[k].burst ? ' (all at once)' : '') })), value: p.preset || 'fire', onChange: (k) => edit('Effect: ' + PARTICLE_PRESETS[k].label, () => {
        const oldLabel = pr.label; r.particles = { preset: k }; if (!r.name || r.name === oldLabel || r.name.startsWith(oldLabel + ' ')) r.name = uniqueName(PARTICLE_PRESETS[k].label);
        if (PARTICLE_PRESETS[k].follow && r.position[1] < 5) r.position = [r.position[0], 12, r.position[2]];
      }) })),
      slider({ label: 'Amount', min: 0, max: Math.max(200, Math.round(pr.rate * 3)), step: 1, value: v('rate'), unit: ' a second', onInput: (x) => set({ rate: x }) }).el,
      slider({ label: 'Each one lasts', min: 0.1, max: 12, step: 0.1, value: v('life'), unit: ' s', onInput: (x) => set({ life: x }) }).el,
      slider({ label: 'Speed', min: 0, max: 25, step: 0.1, value: v('speed'), onInput: (x) => set({ speed: x }) }).el,
      slider({ label: 'Spread', min: 0, max: 1, step: 0.01, value: v('spread'), format: (x) => Math.round(x * 180) + '°', onInput: (x) => set({ spread: x }) }).el,
      slider({ label: 'Size', min: 0.02, max: 6, step: 0.01, value: v('size'), onInput: (x) => set({ size: x }) }).el,
      slider({ label: 'Size at the end', min: 0, max: 10, step: 0.01, value: v('sizeEnd') ?? v('size'), onInput: (x) => set({ sizeEnd: x }) }).el,
      h('div.row', field('Color', colorInput({ value: v('color'), onInput: (x) => set({ color: x }) })), field('Fades to', colorInput({ value: v('color2') || v('color'), onInput: (x) => set({ color2: x }) }))),
      slider({ label: 'Rises (+) or falls (−)', min: -15, max: 10, step: 0.1, value: v('gravity') || 0, onInput: (x) => set({ gravity: x }) }).el,
      slider({ label: 'Strength', min: 0.05, max: 1, step: 0.01, value: v('alpha') ?? 1, onInput: (x) => set({ alpha: x }) }).el,
      h('div.se-xyz', h('span', 'Starts in'), ...[0, 1, 2].map((i) => num({ value: area[i] || 0, min: 0, max: 200, step: 0.1, title: ['Width', 'Height', 'Depth'][i] + ' of the area new particles appear in', onChange: (x) => { const a = [...area]; a[i] = x; set({ area: a }, false); } }))),
      h('label.row.small', toggle({ value: v('blend') === 'add', onChange: (x) => set({ blend: x ? 'add' : 'normal' }, false) }), 'Glows'),
      mode === 'engine' ? h('label.row.small', toggle({ value: v('follow') === 'camera', onChange: (x) => set({ follow: x ? 'camera' : 'none' }, false) }), 'Stays over the camera (weather)') : null,
      h('div.small.muted', mode === 'engine' ? 'Select it to see it move. Scripts can switch it with self.particles.stop() and .start(), or puff out a few with .burst(20).' : 'Worked out along the timeline: move the time slider or play to see it move. A frame always looks the same, in the view and in renders.'));
  }
  /* ---------- Model files and their animation clips ---------- */
  const fmtSec = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' s';
  /** A model file, and the animations it holds or borrows: play them here, choose what games start with, rename them, add more. */
  function modelSections(r) {
    const a = project.assets.get(r.model?.assetId);
    const o = vp.objects.get(r.id); const loaded = !!o?.userData.modelLoaded; const clips = loaded ? o.userData.animations || [] : [];
    let bones = 0; if (loaded) o.traverse((x) => { if (x.isBone) bones++; });
    const out = [sec('Model', h('div.small.muted', a ? a.name + (a.meta?.from === 'fbx' ? ' (from an FBX file)' : '') : 'Missing file'),
      h('label.row.small', toggle({ value: !!r.material?.override, onChange: (v) => edit('Material override', () => { r.material = { ...(r.material || { color: '#cccccc' }), override: v }; }) }), 'Replace its materials'))];
    const c = r.clips || {}; const game = mode === 'engine';
    const setClips = (label, fn, opts) => edit(label, () => { r.clips = { ...(r.clips || {}) }; fn(r.clips); }, opts);
    const start = startClip(r); const startName = start === 0 ? clips[0]?.name ?? null : start;
    const playingName = vp.clipPrev?.id === r.id ? vp.clipPrev.name : null;
    const rows = clips.map((clip) => {
      const playing = playingName === clip.name; const isStart = game && startName === clip.name;
      return h('div.se-clip', { dataset: { clip: clip.name } },
        iconBtn(playing ? 'square' : 'play', playing ? 'Stop' : 'Play it here', () => { if (playing) vp.stopClip(false); else vp.previewClip(r.id, clip.name); renderRight(); }, { size: 'sm', cls: 'se-clip-play' + (playing ? ' active' : '') }),
        h('span.se-clip-name', { title: clip.name }, clip.name), isStart ? h('span.se-clip-tag', { title: 'Plays when the game starts' }, 'start') : null,
        h('span.small.dim', fmtSec(clip.duration)),
        iconBtn('ellipsis', 'More', (e) => dropdown(e.currentTarget, clipMenu(r, clip, isStart, setClips)), { size: 'sm' }));
    });
    const extra = (c.extra || []).map((x) => h('div.se-clip.se-clip-file', icon('footprints', 14), h('span.se-clip-name', { title: project.assets.get(x.assetId)?.name || x.name }, x.name),
      iconBtn('x', 'Stop borrowing these animations', () => setClips('Remove animations', (y) => { y.extra = (y.extra || []).filter((z) => z.assetId !== x.assetId); }), { size: 'sm' })));
    const addBtn = button({ icon: 'plus', label: 'Add animations', size: 'sm', iconRight: 'chevron-down', title: 'Walk, run, jump… from other files made for the same skeleton (GLB, glTF or FBX)', onClick: (e) => {
      const files = animationFiles(project, r.model?.assetId).filter((x) => !(c.extra || []).some((y) => y.assetId === x.id));
      dropdown(e.currentTarget, [{ label: 'From my computer…', icon: 'upload', onClick: () => pickClipFiles(r) },
        ...(files.length ? ['-', { header: 'In this project' }, ...files.map((x) => ({ label: x.name, icon: x.meta.animationOnly ? 'footprints' : 'box', hint: x.meta.clips.length === 1 ? fmtSec(x.meta.clips[0].duration) : `${x.meta.clips.length} clips`, onClick: () => addClipFile(r, x) }))] : [])]);
    } });
    const hasAnimator = (r.behaviors || []).some((b) => b.type === 'animator');
    const animBtn = game && clips.length ? button({ icon: 'footprints', label: hasAnimator ? 'Animates as it moves' : 'Animate as it moves', size: 'sm', variant: hasAnimator ? 'subtle' : 'ghost', title: 'Idle, walk, run, jump and fall play by themselves, from how it moves', onClick: () => addAnimator(r, clips) }) : null;
    const startSel = selectInput({ value: c.play == null ? (r.model?.autoplay === false ? '' : '__first') : c.play === 0 ? '__first' : String(c.play),
      options: [{ value: '__first', label: clips[0] ? `The first one (${clips[0].name})` : 'The first one' }, { value: '', label: 'Nothing' }, ...clips.map((x) => ({ value: x.name, label: x.name }))],
      onChange: (v) => setClips('Start animation', (x) => { x.play = v === '__first' ? 0 : v; }) });
    out.push(sec(h('span.grow', 'Animation clips', clips.length ? h('span.dim', ` (${clips.length})`) : null),
      !loaded ? h('div.small.muted', a ? 'Loading…' : 'The model file is missing.') : clips.length ? h('div.se-clips', ...rows)
        : h('div.small.muted', bones ? `It has a skeleton (${bones} bones) but no animations yet: add some made for the same skeleton.` : 'This model has no animations.'),
      extra.length ? h('div.se-clips', h('div.small.dim', 'Borrowed from'), ...extra) : null,
      h('div.row.wrap', addBtn, animBtn),
      game && clips.length ? field('When the game starts', startSel) : null,
      game && clips.length ? h('div.row', h('label.row.small', toggle({ value: c.loop !== false, onChange: (v) => setClips('Loop animation', (x) => { x.loop = v; }) }), 'Loop'), h('div.spacer'),
        field('Speed', num({ value: c.speed ?? 1, min: 0.05, max: 10, step: 0.1, width: 56, onChange: (v) => setClips('Animation speed', (x) => { x.speed = v; }, { merge: true }) }))) : null,
      clips.length || extra.length ? h('label.row.small', { title: 'Walk and run clips often carry the body forward. Games move characters themselves, so this keeps them over the same spot.' },
        toggle({ value: c.inPlace !== false, onChange: (v) => setClips('Stay in place', (x) => { x.inPlace = v; }) }), 'Stay in place (walks don’t drift forward)') : null));
    return out;
  }
  function clipMenu(r, clip, isStart, setClips) {
    const base = clip.baseName || clip.name;
    return [
      mode === 'engine' ? { label: 'Play when the game starts', icon: 'flag', checked: isStart, onClick: () => setClips('Start animation', (x) => { x.play = clip.name; }) } : null,
      { label: 'Rename…', icon: 'pencil', onClick: async () => {
        const n = (await ask({ title: 'Rename animation', label: 'Scripts and blocks play it by this name', value: clip.name }))?.trim(); if (!n || n === clip.name) return;
        setClips('Rename animation', (x) => {
          const names = { ...(x.names || {}) }; if (n === base) delete names[base]; else names[base] = n; x.names = names;
          if (x.play === clip.name) x.play = n;
          r.behaviors = (r.behaviors || []).map((b) => (b.type === 'animator' ? Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v === clip.name ? n : v])) : b));
        });
      } },
      mode === 'engine' ? { label: 'Copy the script line', icon: 'copy', onClick: () => { navigator.clipboard?.writeText(`self.playAnimation(${JSON.stringify(clip.name)});`); toast('Copied. Paste it into a script.'); } } : null,
    ].filter(Boolean);
  }
  async function pickClipFiles(r) { const files = await platform.openFiles({ accept: ANIM_ACCEPT + ',.zip', multiple: true }); if (!files?.length) return; const g = await importModelFiles(files); for (const a of g.assets) await addClipFile(r, a); }
  /** Idle, walk, run, jump and fall chosen by how the model moves, with clips guessed from their names. */
  function addAnimator(r, clips) {
    const had = (r.behaviors || []).find((b) => b.type === 'animator');
    if (had) { rightTab = 'object'; renderRight(); right.querySelector('[data-behavior="animator"]')?.scrollIntoView({ block: 'nearest' }); return; }
    const names = clips.map((x) => x.name); const b = { type: 'animator', ...BEHAVIORS.animator.params };
    for (const k of ['idle', 'walk', 'run', 'jump', 'fall']) b[k] = guessClip(names, k);
    if (!b.idle && names.length) b.idle = names[0];
    edit('Animate as it moves', () => { r.behaviors = [...(r.behaviors || []), b]; });
    const found = ['idle', 'walk', 'run', 'jump'].filter((k) => b[k]);
    toast(found.length > 1 ? `It plays ${found.map((k) => `“${b[k]}” to ${k === 'idle' ? 'stand' : k}`).join(', ')}. Change them under Behaviors.` : 'Choose its idle, walk and run clips under Behaviors.', { ms: 6500 });
  }
  function animSection(r) {
    const loops = r.anim || []; const times = A.keyTimes(r); const chans = Object.keys(r.keys || {}).filter((c) => r.keys[c]?.length && A.CHANNELS[c]);
    const canLoop = r.type !== 'camera' && r.type !== 'light';
    const items = loops.map((b, i) => { const def = ANIMATIONS[b.type]; return h('div.se-item', h('div.se-item-h', h('span.grow', def?.label || b.type), iconBtn('x', 'Remove', () => edit('Remove loop', () => { r.anim = loops.filter((_, j) => j !== i); }), { size: 'sm' })), paramFields(def?.params || {}, b, (k, v) => edit('Loop', () => { r.anim = loops.map((x, j) => (j === i ? { ...x, [k]: v } : x)); }, { merge: true, soft: true }), { axis: ['x', 'y', 'z'] })); });
    const sum = times.length ? `${times.length} key${times.length === 1 ? '' : 's'} from ${times[0].toFixed(2)} to ${times[times.length - 1].toFixed(2)} s · ${chans.map((c) => A.CHANNELS[c].label.toLowerCase()).join(', ')}`
      : r.type === 'camera' ? 'Frame a shot, then Camera ▸ Camera to this view. Do it again at another time and the camera glides between the shots.' : 'Pick a ready-made motion, or move the playhead, change something and press K.';
    return sec(h('span.grow', 'Animation'), h('div.se-anim-sum', sum),
      h('div.row.wrap', button({ icon: 'sparkles', label: 'Motion', size: 'sm', iconRight: 'chevron-down', title: 'Ready-made motions', onClick: (e) => dropdown(e.currentTarget, tl.motionItems(r), { minWidth: 230 }) }),
        button({ icon: 'diamond', label: 'Key', size: 'sm', variant: 'ghost', title: 'Save position, rotation and size at the playhead (K)', onClick: () => { if (!selIds().includes(r.id)) select(r.id); keySelected(); } }),
        times.length ? button({ icon: 'eraser', label: 'Clear keys', size: 'sm', variant: 'ghost', onClick: () => { edit('Clear keys', () => A.clearKeys(r, null, tl.time), { soft: true }); renderRight(); } }) : null),
      canLoop ? h('div.small.muted', { style: 'margin-top:4px' }, 'Loops repeat forever, in renders and in games:') : null, ...(canLoop ? items : []),
      canLoop ? h('div.row', button({ label: 'Add loop', icon: 'repeat', size: 'sm', variant: 'ghost', onClick: (e) => dropdown(e.currentTarget, Object.entries(ANIMATIONS).map(([k, d]) => ({ label: d.label, onClick: () => edit('Add loop', () => { r.anim = [...loops, { type: k, ...d.params }]; }) }))) }),
        loops.length ? button({ label: 'Preview', icon: 'play', size: 'sm', variant: 'ghost', title: 'Play the animation (Space)', onClick: () => tl.toggle() }) : null) : null);
  }
  /** Generic param editor for behaviors and animations. */
  function paramFields(defs, values, onSet, options = {}, labels = {}) {
    const wide = (el) => { el.style.gridColumn = '1 / -1'; return el; }; // lists and words get the whole row; numbers and switches sit two to a row
    return h('div.se-grid2', Object.keys(defs).map((k) => {
      const v = values[k] ?? defs[k]; const label = labels[k] || k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
      if (options[k]) return wide(field(label, selectInput({ options: options[k], value: v, onChange: (x) => onSet(k, x) })));
      if (typeof defs[k] === 'boolean') return h('label.row.small', toggle({ value: !!v, onChange: (x) => onSet(k, x) }), label);
      if (typeof defs[k] === 'number') return field(label, num({ value: v, step: Math.abs(defs[k]) >= 10 ? 1 : 0.1, onChange: (x) => onSet(k, x) }));
      if (/color/i.test(k)) return field(label, colorInput({ value: v, onInput: (x) => onSet(k, x) }));
      if (k === 'target') return wide(field(label, selectInput({ options: [{ value: '', label: '(choose an object)' }, ...doc.objects.filter((o) => o.name && o.id !== values.__self).map((o) => ({ value: o.name, label: o.name }))], value: v, onChange: (x) => onSet(k, x) })));
      if (k === 'object') return wide(field(label, selectInput({ options: [{ value: '', label: '(a random ball)' }, ...doc.objects.filter((o) => o.type === 'mesh' || o.type === 'model').map((o) => ({ value: o.name, label: o.name }))], value: v, onChange: (x) => onSet(k, x) })));
      if (k === 'sound') return wide(field(label, selectInput({ options: [{ value: '', label: '(none)' }, ...['coin', 'jump', 'hit', 'explosion', 'laser', 'powerup', 'win', 'lose', 'click'].map((s) => ({ value: s, label: 'Effect: ' + s })), ...project.assets.list('audio').map((a) => ({ value: a.name.replace(/\.\w+$/, ''), label: a.name }))], value: v, onChange: (x) => onSet(k, x) })));
      return wide(field(label, textInput({ value: v, onChange: (x) => onSet(k, x) })));
    }));
  }
  /** Sky scenes can follow a time of day: the sun, the sky's color, sunlight and stars move with it. */
  function timeOfDayFields(s, set) {
    if (!ENV_PRESETS[s.env || 'studio'].sky || s.background) return [];
    const on = typeof s.timeOfDay === 'number';
    return [h('label.row.small', toggle({ value: on, onChange: (v) => set({ timeOfDay: v ? 16 : undefined }, 'Time of day') }), 'Set the time of day'),
      on ? slider({ label: 'Time of day', min: 0, max: 24, step: 0.25, value: s.timeOfDay, format: clockText, onChange: (v) => set({ timeOfDay: v }, 'Time of day') }).el : null];
  }
  const setSettings = (patch, label = 'Scene settings', soft = false) => edit(label, () => { doc.settings = { ...doc.settings, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined) delete doc.settings[k]; }, { merge: true, soft });
  /** What the image-lighting fields need from the editor. */
  const hdrEnv = { project, platform, settings: () => doc.settings, setSettings,
    addSun: (sun) => { const d = sun.dir; const k = 14; const r = newRecord('sun', { name: 'Sun from the picture', color: sun.color, intensity: Math.min(4, 1.2 + Math.log10(Math.max(1, sun.strength)) * 0.9), position: [round(d[0] * k), round(d[1] * k), round(d[2] * k)] }); r.light.target = [0, 0, 0]; r.light.fromPicture = true; addObject(r, { ground: false }); toast('Added a sun where the picture is brightest. Turn it down if the scene looks too bright.', { ms: 4000 }); } };
  function sceneSections() {
    const s = doc.settings; const set = setSettings;
    const swatch = (k) => { const p = ENV_PRESETS[k]; if (p.sky) return `linear-gradient(180deg, ${p.sky.elevation < 10 ? '#3b4a7a, #e8946a' : '#3a78c7, #bcd7f2'})`; if (p.hdri) return 'linear-gradient(180deg, #5d7fae, #c9d6e4 52%, #6b6150 53%, #3c372e)'; if (p.proc === 'softbox') return 'radial-gradient(ellipse 60% 30% at 50% 18%, #f4f4f4, #2b2e34 70%)'; return `radial-gradient(circle at 50% 30%, ${p.background}, #000 140%)`; };
    const pickEnv = (k) => { if (k === 'hdri' && !s.hdri?.asset) { chooseHdri(hdrEnv); return; } set({ env: k, background: undefined }, 'Environment'); };
    const out = [sec('Environment', h('div.se-envs', Object.entries(ENV_PRESETS).map(([k, p]) => h('div', { class: 'se-env' + ((s.env || 'studio') === k ? ' on' : ''), style: { background: swatch(k) }, title: k === 'hdri' ? 'Light the scene with a 360° picture (HDR, EXR, JPEG or PNG)' : null, onclick: () => pickEnv(k) }, p.label))),
      ...(s.env === 'hdri' ? hdriFields(hdrEnv) : []),
      h('div.row', field('Background', colorInput({ value: s.background || ENV_PRESETS[s.env || 'studio'].background || '#222222', onChange: (v) => set({ background: v }, 'Background') })), s.background ? button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => set({ background: undefined }, 'Background') }) : null),
      slider({ label: 'Brightness', min: 0.2, max: 2.5, step: 0.05, value: s.exposure ?? 1, onChange: (v) => set({ exposure: v }) }).el,
      slider({ label: 'Glow (bloom)', min: 0, max: 2, step: 0.05, value: s.bloom ?? 0, onChange: (v) => set({ bloom: v }) }).el,
      ENV_PRESETS[s.env || 'studio'].sky && !s.background
        ? slider({ label: 'Haze', min: 0, max: 1, step: 0.05, value: s.fog != null ? Math.min(1, s.fog / 0.012) : s.haze ?? (ENV_PRESETS[s.env].fog != null ? Math.min(1, ENV_PRESETS[s.env].fog / 0.012) : AUTO_HAZE), onChange: (v) => set({ haze: v, fog: undefined }, 'Haze') }).el // far-off things fade into the sky
        : slider({ label: 'Fog', min: 0, max: 0.08, step: 0.002, value: s.fog ?? ENV_PRESETS[s.env || 'studio'].fog ?? 0, onChange: (v) => set({ fog: v || undefined }) }).el,
      field('Colors', selectInput({ options: Object.entries(TONE_MAPPINGS).map(([k, t]) => ({ value: k, label: t.label })), value: TONE_MAPPINGS[s.toneMapping] ? s.toneMapping : s.game2d?.on ? 'none' : 'filmic', title: 'How bright light turns into screen colors', onChange: (v) => set({ toneMapping: v === (s.game2d?.on ? 'none' : 'filmic') ? undefined : v }, 'Colors') })),
      ...timeOfDayFields(s, set),
      h('label.row.small', toggle({ value: s.shadows !== false, onChange: (v) => set({ shadows: v }) }), 'Shadows'))];
    out.push(...(opts.sceneSections?.(doc, { edit, sec, set }) || []));
    out.push(sec('Tips', h('div.small.muted', 'Click an object to edit it. W, E and R switch between move, rotate and scale. Drop images onto a shape to paint it, or drop 3D models (GLB, OBJ, STL) to import them.')));
    return out;
  }

  /* ---------- Files, export ---------- */
  async function acceptFiles(files) {
    let used = false;
    const scenes = [...files].filter(isSceneFile); // a dropped scene file comes into this scene (File ▸ Open scene file opens one by itself)
    if (scenes.length) { for (const f of scenes) used = !!(await importSceneFile(f)) || used; files = [...files].filter((f) => !scenes.includes(f)); if (!files.length) return used; }
    if ([...files].some((f) => isModelFile(f) || /\.zip$/i.test(f.name))) { // models, with the pictures and side files dropped with them
      const r = await importModelFiles(files); for (const a of r.assets) addModel(a);
      used = r.found > 0; files = r.others;
    }
    if (mode === 'engine' && vp.is2D) { const pics = [...files].filter((f) => f.type.startsWith('image/')); if (pics.length) { used = await addSpriteFiles(pics); files = [...files].filter((f) => !pics.includes(f)); } } // 2D: pictures become sprites
    const light = [...files].find((f) => /\.(hdr|exr)$/i.test(f.name)); // a lighting picture lights the whole scene
    if (light) { used = await chooseHdri(hdrEnv, light); files = [...files].filter((f) => f !== light); toast(`The scene is now lit by “${light.name}”. Turn it in the Scene panel.`, { ms: 3500 }); }
    const sel = rec(selId); const pics = [...files].filter((f) => f.type.startsWith('image/'));
    if (sel?.type === 'mesh' && pics.length > 1 && Object.keys(classifyTextureFiles(pics).maps).length > 1) { used = (await loadTextureSet(sel, matEnv, pics)) || used; files = [...files].filter((f) => !pics.includes(f)); } // a texture set onto the selected shape
    for (const f of files) {
      const type = f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') ? 'audio' : null; if (!type) continue;
      const a = await project.assets.add(f, { type }); used = true; if (!a) continue;
      if (type === 'image') await applyTexture(a.id); else toast(`Added sound “${a.name}”. Scripts can play it with audio.play("${a.name.replace(/\.\w+$/, '')}").`, { ms: 4000 });
    }
    return used;
  }
  /** glTF lights shine along their own −Z and only come as sun, point and spot: aim them at their targets and leave out sky and ambient light while exporting. */
  function lightsForExport(root) {
    const undo = [];
    root.traverse((o) => {
      if (!o.isLight) return;
      if (!o.isDirectionalLight && !o.isPointLight && !o.isSpotLight) { if (o.visible) { o.visible = false; undo.push(() => { o.visible = true; }); } return; }
      const t = o.target; if (!t || t.parent === o) return;
      const parent = t.parent, tp = t.position.clone(), q = o.quaternion.clone();
      o.updateWorldMatrix(true, false); t.updateWorldMatrix(true, false); o.lookAt(new THREE.Vector3().setFromMatrixPosition(t.matrixWorld)); // lights look along −Z
      parent?.remove(t); o.add(t); t.position.set(0, 0, -1);
      undo.push(() => { o.remove(t); parent?.add(t); t.position.copy(tp); o.quaternion.copy(q); });
    });
    return () => { for (const f of undo.reverse()) f(); };
  }
  /** A scene with a rig plays through time for real (keys, then IK, constraints and driven keys), and every joint, follower
   *  and blend shape amount is recorded: other apps and games get the motion the rig makes, not only the keys. */
  function rigClip(root, { fps = 30, length = 5, name = 'Animation' }) {
    const inRoot = new Set(); root.traverse((o) => inRoot.add(o));
    const moving = (r) => r.keys || r.anim?.length || r.cons?.length || r.drv?.length || ['joint', 'control', 'ik'].includes(r.type) || (r.rigid && vp.rigid?.has?.(r.id)); // simulated objects too
    const nodes = []; const morphs = [];
    for (const r of doc.objects) {
      const o = vp.objects.get(r.id); if (!o || !inRoot.has(o)) continue;
      if (moving(r)) nodes.push(o);
      if (r.keys?.pose && o.userData.joints) for (const j of Object.values(o.userData.joints)) nodes.push(j); // a posed character's own joints
      if (r.shapes?.length && o.morphTargetInfluences?.length) morphs.push(o);
    }
    if (!nodes.length && !morphs.length) return null;
    const n = Math.max(1, Math.round(length * fps)); const times = new Float32Array(n + 1); for (let i = 0; i <= n; i++) times[i] = i / fps;
    const T = nodes.map(() => ({ P: new Float32Array((n + 1) * 3), Q: new Float32Array((n + 1) * 4), S: new Float32Array((n + 1) * 3), qp: null }));
    const W = morphs.map((o) => new Float32Array((n + 1) * o.morphTargetInfluences.length)); const q = new THREE.Quaternion();
    for (let i = 0; i <= n; i++) {
      vp.setTime(times[i], true); // loops play too, as in a video
      nodes.forEach((o, k) => { const d = T[k]; o.position.toArray(d.P, i * 3); o.scale.toArray(d.S, i * 3); q.copy(o.quaternion); if (d.qp && d.qp.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); q.toArray(d.Q, i * 4); d.qp = (d.qp || new THREE.Quaternion()).copy(q); });
      morphs.forEach((o, k) => { const m = o.morphTargetInfluences; for (let j = 0; j < m.length; j++) W[k][i * m.length + j] = m[j]; });
    }
    const tracks = [];
    nodes.forEach((o, k) => tracks.push(new THREE.VectorKeyframeTrack(o.uuid + '.position', times, T[k].P), new THREE.QuaternionKeyframeTrack(o.uuid + '.quaternion', times, T[k].Q), new THREE.VectorKeyframeTrack(o.uuid + '.scale', times, T[k].S)));
    morphs.forEach((o, k) => tracks.push(new THREE.NumberKeyframeTrack(o.uuid + '.morphTargetInfluences', times, W[k])));
    return new THREE.AnimationClip(name, length, tracks);
  }
  /** Exports the scene (or the selected object) as a model file; with { blob: true } returns { blob, name } instead of saving it. */
  async function exportModel(fmt, onlySelected, { blob: wantBlob = false } = {}) {
    const root = vp.exportRoot(onlySelected ? selId : null); if (!root) return { error: onlySelected ? 'Select an object first.' : 'There is nothing to export.' };
    const name = (onlySelected ? rec(selId)?.name : doc.name) || 'model';
    const stash = []; root.traverse((o) => { if (o !== root && (o.userData.cage || o.userData.editorOnly || o.userData.noExport || (o.isPoints && o.parent?.isEmitter))) stash.push([o, o.parent]); }); // curve lines, smooth-preview cages and particles stay out of files
    for (const [o] of stash) o.parent.remove(o);
    try {
      if (fmt === 'glb' || fmt === 'gltf') {
        // keyframes and loops go along as one animation clip (games and other apps play it)
        const entries = doc.objects.filter((r) => (r.keys || r.anim?.length) && (!onlySelected || r.id === selId)).map((r) => ({ node: vp.objects.get(r.id), rec: r })).filter((e) => e.node);
        const st = A.animSettings(doc); const animations = vp.rigOn ? [rigClip(root, { fps: st.fps, length: st.length, name: doc.name || 'Animation' })].filter(Boolean) : entries.some((e) => A.hasKeys(e.rec) || e.rec.anim?.length) ? [A.sampleClip(entries, { fps: st.fps, length: st.length, name: doc.name || 'Animation', pose: (o, r, t) => poseAt(o, r, t, true) })] : [];
        const restore = lightsForExport(root);
        try {
          const out = await new GLTFExporter().parseAsync(root, { binary: fmt === 'glb', onlyVisible: true, animations });
          const file = fmt === 'glb' ? new Blob([out], { type: 'model/gltf-binary' }) : new Blob([JSON.stringify(out)], { type: 'model/gltf+json' });
          if (wantBlob) return { blob: file, name };
          await platform.download(file, name + '.' + fmt);
        }
        finally { restore(); vp.setTime(tl.time, false); }
      }
      else if (['obj', 'stl', 'ply', 'usdz'].includes(fmt)) { // these files have no copies-of-a-shape: scattered copies go in as shapes of their own
        const ex = expandInstances(root, { maxTriangles: Infinity, detach: true });
        try {
          if (fmt === 'obj') await platform.download(new Blob([new OBJExporter().parse(root)], { type: 'text/plain' }), name + '.obj');
          else if (fmt === 'stl') await platform.download(new Blob([new STLExporter().parse(root, { binary: true })], { type: 'model/stl' }), name + '.stl');
          else { const F = await import('./formats.js'); await platform.download(fmt === 'ply' ? await F.exportPLY(root) : await F.exportUSDZ(root), name + '.' + fmt); }
        } finally { ex.restore(); }
      }
      else throw new Error(`Enterprise cannot write “.${fmt}” files.`);
      toast('Exported ' + name + '.' + fmt, { kind: 'ok' }); return { ok: true, file: name + '.' + fmt };
    } catch (e) { toast('Export failed: ' + e.message, { kind: 'error' }); return { error: e.message }; }
    finally { for (const [o, p] of stash) p.add(o); vp.request(); }
  }
  const EXPORT_FORMATS = [['glb', 'GLB (games, the web, other 3D apps)', 'package'], ['gltf', 'glTF (text, with pictures inside)', 'file-braces'], ['usdz', 'USDZ (USD pipelines, Apple devices)', 'layers'], ['obj', 'OBJ', 'file'], ['ply', 'PLY (scans, point clouds, vertex colors)', 'scan'], ['stl', 'STL (3D printing)', 'printer']];
  const exportMenu = () => [{ header: 'Export 3D model' }, ...EXPORT_FORMATS.map(([f, label, ic]) => ({ label, icon: ic, onClick: () => exportModel(f) })),
    selId ? { label: 'Only the selected object', icon: 'box', submenu: EXPORT_FORMATS.map(([f, label, ic]) => ({ label: label.replace(/ \(.*\)$/, ''), icon: ic, onClick: () => exportModel(f, true) })) } : null,
    '-', ...sceneFileMenu()].filter(Boolean);

  /* ---------- Animation video ---------- */
  const VIDEO_SIZES = [['1280x720', '720p HD'], ['1920x1080', '1080p Full HD'], ['3840x2160', '4K Ultra HD'], ['1080x1080', 'Square 1080'], ['1080x1920', 'Vertical for phones 1080 × 1920']];
  function renderAnimationDialog() {
    if (!doc) return; tl.pause(); const st = A.animSettings(doc); const cams = cameras(); const ac = activeCamera();
    const R = { size: st.size || '1920x1080', camera: ac || '', format: st.format || 'mp4' };
    const info = h('div.small.muted');
    const paint = () => { const [w, hh] = R.size.split('x').map(Number); info.textContent = `${st.length} s at ${st.fps} frames a second (${Math.round(st.length * st.fps)} frames), ${w} × ${hh}${R.camera ? '' : ', from the view you see now'}.`; };
    const still = !A.lastKeyTime(doc) && !doc.objects.some((o) => o.anim?.length || A.hasKeys(o));
    const body = h('div.stack',
      field('Size', selectInput({ options: VIDEO_SIZES.map(([value, label]) => ({ value, label })), value: R.size, onChange: (v) => { R.size = v; paint(); } })),
      field('Camera', selectInput({ options: [...cams.map((c) => ({ value: c.id, label: c.name })), { value: '', label: 'The view you see now' }], value: R.camera, onChange: (v) => { R.camera = v; paint(); } })),
      field('Format', selectInput({ options: [{ value: 'mp4', label: 'MP4 (plays everywhere)' }, { value: 'webm', label: 'WebM' }], value: R.format, onChange: (v) => (R.format = v) })),
      info, still ? h('div.small', { style: 'color:var(--warn, #e5a50a)' }, 'Nothing is animated yet, so the video will be still. Add a motion or some keys first.') : null,
      !cams.length ? h('div.small.muted', 'Tip: add a camera (Camera ▸ Add a camera at this view) to plan and animate your shot.') : null);
    paint();
    modal({ title: 'Render animation video', width: 470, body, actions: [{ label: 'Cancel' }, { label: 'Render', icon: 'clapperboard', primary: true, onClick: () => { runAnimationRender(R); } }] });
  }
  /** Cameras with a lens picked (a focal length or a sensor) keep it when the picture's shape changes; their field of view follows. */
  function relens(from, to) {
    const cams = doc.objects.filter((c) => c.type === 'camera' && (c.camera?.focal != null || c.camera?.sensor)); if (!cams.length) return;
    history().checkpoint('Picture shape');
    for (const c of cams) { c.camera = { ...c.camera }; keepLens(c, { sensor: sensorOf(c.camera), aspect: from }, { sensor: sensorOf(c.camera), aspect: to }); }
    bake(); touch(); vp.sync(doc);
  }
  async function runAnimationRender(R) {
    const [w, hh] = R.size.split('x').map(Number);
    const aspect0 = renderAspect(); if (Math.abs(aspect0 - w / hh) > 1e-3) relens(aspect0, w / hh); // a new picture shape keeps each chosen lens
    doc.anim = { ...A.animSettings(doc), size: R.size, format: R.format, ...(R.camera ? { camera: R.camera } : {}) }; touch(); vp.renderAspect = w / hh; if (vp.lookThrough) vp.applyLookThrough();
    const p = progress({ title: 'Rendering animation…' }); const t0 = performance.now();
    try {
      const out = await vp.renderAnimation({ width: w, height: hh, cameraId: R.camera || null, format: R.format, signal: p.signal, onProgress: (f) => { const el = (performance.now() - t0) / 1000, left = f > 0.03 ? Math.round((el / f) * (1 - f)) : null; p.set(f, `${Math.round(f * 100)}%${left != null ? ` · about ${left < 60 ? left + ' s' : Math.ceil(left / 60) + ' min'} left` : ''}`); } });
      p.close(); if (!out || p.cancelled) return; opts.rendered?.('animation');
      const name = `${doc.name} animation.${out.ext}`; const url = URL.createObjectURL(out.blob);
      modal({ title: 'Your animation', width: 820, body: h('video', { src: url, controls: true, autoplay: true, loop: true, style: 'width:100%;border-radius:8px;background:#000' }), onClose: () => setTimeout(() => URL.revokeObjectURL(url), 500),
        actions: [{ label: 'Save video', icon: 'download', onClick: () => { platform.download(out.blob, name); return false; } },
          { label: 'Add to media library', icon: 'folder-plus', onClick: async () => { await project.assets.add(out.blob, { name, type: 'video' }); toast('Added to the media library', { kind: 'ok' }); return false; } },
          { label: 'Open in Video', icon: 'clapperboard', primary: true, onClick: async () => { const a = await project.assets.add(out.blob, { name, type: 'video' }); shell.send('video', { kind: 'asset', assetId: a.id }); } }] });
    } catch (e) { p.close(); toast('Render failed: ' + e.message, { kind: 'error' }); }
  }

  /* ---------- Preview video: a quick look at the motion ---------- */
  // The view as it looks in the editor (no finishing effects), over the playback range, with frame numbers burned in.
  const BLAST_KEY = '3d.preview'; const BLAST_SIZES = [['640x360', 'Small (640 × 360)'], ['960x540', 'Medium (960 × 540)'], ['1280x720', 'HD (1280 × 720)'], ['1920x1080', 'Full HD (1920 × 1080)']];
  const blastOpts = () => { let o = {}; try { o = ctx.settings?.get?.(BLAST_KEY, {}) || {}; } catch { o = {}; } return { size: '960x540', hud: true, range: 'play', ...o }; };
  function blastHud(g, t, w, hh, camName) {
    const f = A.animSettings(doc).fps, fs = Math.max(11, Math.round(hh / 28)), pad = Math.round(fs * 0.9);
    g.font = `600 ${fs}px Inter, system-ui, sans-serif`; g.textBaseline = 'alphabetic';
    const say = (txt, x, y, align) => { const tw = g.measureText(txt).width, bx = align === 'right' ? x - tw : x; g.fillStyle = 'rgba(0,0,0,.5)'; g.beginPath(); if (g.roundRect) g.roundRect(bx - fs * 0.4, y - fs * 1.05, tw + fs * 0.8, fs * 1.45, fs * 0.3); else g.rect(bx - fs * 0.4, y - fs * 1.05, tw + fs * 0.8, fs * 1.45); g.fill(); g.textAlign = align; g.fillStyle = '#fff'; g.fillText(txt, x, y); }; // a dark backing keeps it readable on bright scenes
    say(doc.name || 'Scene', pad, pad + fs, 'left'); say(camName, pad, hh - pad, 'left');
    say(`${timecode(t, f, { full: true })}   frame ${Math.round(t * f)}`, w - pad, hh - pad, 'right');
  }
  /** Make a preview video now (with the last options unless some are given) and show it. Returns the video, or null. */
  async function playblast(o = {}) {
    if (!doc) return null; tl.pause(); const P = { ...blastOpts(), ...o }; const st = A.animSettings(doc); const [a, b] = P.range === 'all' ? [0, st.length] : A.playRange(st);
    const [w, hh] = String(P.size).split('x').map(Number); const camId = vp.lookThrough || null; const camName = camId ? rec(camId)?.name || 'Camera' : 'Perspective view';
    const p = progress({ title: 'Making a preview video…' }); let out = null;
    try {
      out = await vp.renderAnimation({ width: w, height: hh, from: a, to: b, fps: st.fps, cameraId: camId, fast: true, signal: p.signal, hud: P.hud ? (g, i, t, W, H) => blastHud(g, t, W, H, camName) : null, onProgress: (f) => p.set(f, `${Math.round(f * 100)}%`) });
    } catch (e) { p.close(); toast('Preview failed: ' + e.message, { kind: 'error' }); return null; }
    p.close(); if (!out || p.cancelled) return null;
    if (o.show === false) return out;
    const name = `${doc.name} preview.${out.ext}`; const url = URL.createObjectURL(out.blob);
    modal({ title: `Preview · frames ${Math.round(a * st.fps)}–${Math.round(b * st.fps)}`, width: Math.min(980, w + 40), body: h('video', { src: url, controls: true, autoplay: true, loop: true, style: 'width:100%;border-radius:8px;background:#000' }), onClose: () => setTimeout(() => URL.revokeObjectURL(url), 500),
      actions: [{ label: 'Save video', icon: 'download', onClick: () => { platform.download(out.blob, name); return false; } },
        { label: 'Add to media library', icon: 'folder-plus', onClick: async () => { await project.assets.add(out.blob, { name, type: 'video' }); toast('Added to the media library', { kind: 'ok' }); return false; } },
        { label: 'Make it again', icon: 'refresh-cw', onClick: () => { setTimeout(() => playblast(o), 50); } }, { label: 'Close', primary: true }] });
    return out;
  }
  function playblastDialog() {
    if (!doc) return; const P = blastOpts();
    const body = h('div.stack',
      field('Size', selectInput({ options: BLAST_SIZES.map(([value, label]) => ({ value, label })), value: P.size, onChange: (v) => (P.size = v) })),
      field('Frames', selectInput({ options: [{ value: 'play', label: 'The playback range' }, { value: 'all', label: 'The whole animation' }], value: P.range, onChange: (v) => (P.range = v) })),
      h('label.row.small', toggle({ value: !!P.hud, onChange: (v) => (P.hud = v) }), 'Show the frame number and timecode on the video'),
      h('div.small.muted', 'A quick video of the view as you see it (or through the scene camera you are looking through), to check timing. For the finished look, use Render animation.'));
    modal({ title: 'Preview video', width: 460, body, actions: [{ label: 'Cancel' }, { label: 'Make preview', icon: 'film', primary: true, onClick: () => { try { ctx.settings?.set?.(BLAST_KEY, P); } catch { /* not kept */ } playblast(P); } }] });
  }

  /* ---------- Keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== ctx.id || !visible || isTyping(e) || document.querySelector('.modal-backdrop:not(.closing)')) return;
    if (opts.keyGuard?.(e)) return;
    if (e.defaultPrevented || (tool && tool.key?.(e))) return; // a suite shortcut already handled it (e.g. Ctrl+Shift+I)
    if ((!tool || tool.timelineKeys) && tl?.active && tl.key(e)) return; // Space plays, arrows step, K keys (also while posing)
    const k = e.key.toLowerCase();
    if (e.key === 'Tab' && !mod(e) && !e.altKey && !e.shiftKey) { e.preventDefault(); const t = rec(selId)?.type; if (t === 'mesh') editMode.enter(selId); else if (t === 'curve') curveMode.enter(selId); else if (t === 'character') poseMode.enter(selId); else if (t === 'tilemap') tileMode.enter(selId); else toast('Select a shape (to edit it point by point) or a character (to pose it), then press Tab.', { ms: 2400 }); return; }
    if (mod(e) && k === 'd' && selId) { e.preventDefault(); duplicate(topSelected()); }
    else if (mod(e) && k === 'a' && !e.shiftKey) { e.preventDefault(); selectAll(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selId) { e.preventDefault(); removeSelected(); }
    else if (mod(e) || e.altKey) return;
    else if (k === 'w') setMode('translate');
    else if (k === 'e') setMode('rotate');
    else if (k === 'r') setMode('scale');
    else if (k === 'f') vp.frame(selId);
    else if (k === 'g') vp.setGrid(!vp.showGrid);
    else if (['1', '2', '3'].includes(e.key) && !e.shiftKey && selId) { if (setSmooth(selIds().map(rec), { 1: 'off', 2: 'cage', 3: 'on' }[e.key])) e.preventDefault(); } // smooth preview
    else if (e.key === 'Escape') { if (vp.lookThrough) toggleLookThrough(false); else select(null); }
  });
  bus.on('scene:changed', ({ source }) => { if (source === me) return; dirty = true; if (visible) refresh(); });
  bus.on('assets:changed', (a) => { // a picture edited elsewhere (say in Photo) shows its new look here
    if (!a?.id || !doc) return; const users = doc.objects.filter((r) => Object.values(materialMaps(r.material || {})).includes(a.id)); const lit = doc.settings?.hdri?.asset === a.id;
    if (!users.length && !lit) return; forgetTexture(a.id); users.forEach((r) => vp.sigs.delete(r.id)); if (lit) vp.envSig = null; vp.sync(doc);
  });

  /* ---------- AI tools ---------- */
  const findRec = (ref) => doc?.objects.find((o) => o.id === ref) || doc?.objects.find((o) => o.name === ref) || doc?.objects.find((o) => o.name?.toLowerCase() === String(ref || '').toLowerCase()) || null;
  const T = (name, title, description, properties, run, required = []) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => [a.kind, a.name || a.object, a.preset || a.color || a.behavior || a.env].filter(Boolean).join(' · ') });
  const vec = { type: 'array', items: { type: 'number' }, description: '[x, y, z]' };
  function baseTools() {
    return [
      { name: 'list_objects', title: 'Look at the scene', description: 'List objects in the current 3D scene with positions, sizes and materials.', parameters: { type: 'object', properties: {} }, run: async () => ({ scene: doc.name, environment: doc.settings.env, objects: doc.objects.map((o) => ({ name: o.name, type: o.type, shape: o.geometry?.kind, position: o.position, rotation: o.rotation, scale: o.scale, color: o.material?.color, preset: o.material?.preset, parent: o.parent ? rec(o.parent)?.name : undefined, behaviors: o.behaviors?.map((b) => b.type), scripts: o.scripts?.map((s) => s.name), character: o.type === 'character' ? { style: o.character?.style, body: o.character?.body, height: o.character?.height, pose: o.posePreset } : undefined, keys: A.hasKeys(o) ? Object.fromEntries(Object.entries(o.keys).map(([ch, l]) => [ch, l.map((k) => k.t)])) : undefined, loops: o.anim?.length ? o.anim.map((b) => b.type) : undefined })), animation: { ...A.animSettings(doc), playhead: tl?.time || 0 } }) },
      T('add_object', 'Add an object', `Add a shape, light, camera, water or particle effect. kind: ${Object.keys(PRIMITIVES).join(', ')}, sun, point, spot, camera, empty, water (a moving water surface, params width/depth), or an effect: ${LOOPING_EFFECTS.join(', ')} (rain and snow are placed high up). Units are meters, y is up, the ground is y=0 (shapes are placed resting on the ground unless position[1] is given). preset: ${Object.keys(MATERIAL_PRESETS).join(', ')}.`,
        { kind: { type: 'string' }, name: { type: 'string' }, position: vec, rotation: { ...vec, description: 'degrees [x, y, z]' }, scale: vec, color: { type: 'string' }, preset: { type: 'string' }, params: { type: 'object', description: 'shape parameters, e.g. {"width":2,"height":1,"depth":1} or {"radius":0.5} or {"text":"Hi"}' }, parent: { type: 'string', description: 'name of a group to put it in' } },
        async (a) => {
          const kind = PRIMITIVES[a.kind] || ['sun', 'point', 'spot', 'hemisphere', 'camera', 'empty', 'water'].includes(a.kind) || LOOPING_EFFECTS.includes(a.kind) ? a.kind : 'box';
          const r = newRecord(kind, { name: a.name, params: a.params, color: a.color, position: a.position && a.position.length === 3 ? a.position.map(Number) : undefined, rotation: a.rotation?.length === 3 ? a.rotation.map(Number) : undefined, scale: a.scale?.length === 3 ? a.scale.map(Number) : undefined, physics: mode === 'engine' ? { body: 'auto' } : undefined });
          if (a.preset && MATERIAL_PRESETS[a.preset] && r.material) { r.material = { ...MATERIAL_PRESETS[a.preset], preset: a.preset, ...(a.color ? { color: a.color } : {}) }; delete r.material.label; }
          if (a.parent) { const p = findRec(a.parent); if (p) r.parent = p.id; }
          const ground = !(a.position && a.position.length === 3) && r.type === 'mesh' && kind !== 'water'; if (a.position?.length === 3) r.position = a.position.map(Number); else if (kind === 'water') r.position = [0, 0.05, 0];
          addObject(r, { ground: ground && !r.parent }); return { ok: true, name: r.name, position: r.position };
        }, ['kind']),
      T('update_object', 'Change an object', 'Change an existing object by name: position, rotation (degrees), scale, color, preset, metalness, roughness, emissive (glow color), visible, newName, params.',
        { object: { type: 'string' }, position: vec, rotation: vec, scale: vec, color: { type: 'string' }, preset: { type: 'string' }, metalness: { type: 'number' }, roughness: { type: 'number' }, emissive: { type: 'string' }, visible: { type: 'boolean' }, newName: { type: 'string' }, params: { type: 'object' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          edit('AI: change ' + r.name, () => {
            for (const k of ['position', 'rotation', 'scale']) if (Array.isArray(a[k]) && a[k].length === 3) r[k] = a[k].map(Number);
            if (r.material) { if (a.preset && MATERIAL_PRESETS[a.preset]) { r.material = { ...MATERIAL_PRESETS[a.preset], preset: a.preset }; delete r.material.label; } if (a.color) r.material.color = a.color; if (a.metalness != null) r.material.metalness = +a.metalness; if (a.roughness != null) r.material.roughness = +a.roughness; if (a.emissive) { r.material.emissive = a.emissive; r.material.emissiveIntensity = r.material.emissiveIntensity || 1.5; } }
            if (a.visible != null) r.visible = !!a.visible; if (a.newName) r.name = a.newName; if (a.params && r.geometry) r.geometry = { ...r.geometry, params: { ...r.geometry.params, ...a.params } };
          });
          return { ok: true };
        }, ['object']),
      T('delete_object', 'Delete an object', 'Delete an object (and anything grouped inside it) by name.', { object: { type: 'string' } }, async ({ object }) => { const r = findRec(object); if (!r) return { error: 'Not found' }; removeObject(r.id); return { ok: true }; }, ['object']),
      T('add_motion', 'Animate with a motion', `Add a ready-made motion to an object as keyframes on the timeline. motion: ${Object.keys(A.MOTIONS).filter((k) => !A.MOTIONS[k].char).join(', ')}. orbit, pushIn, pullOut and craneUp are camera moves (use them on a camera). Characters also have: ${Object.keys(A.MOTIONS).filter((k) => A.MOTIONS[k].char).join(', ')} (walk and run move it forward for duration seconds, default 4; walkLoop and runLoop step in place). start: when it begins, in seconds (default: the playhead). Loop motions (turntable, float, idle) fill the whole animation.`,
        { object: { type: 'string' }, motion: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number', description: 'seconds, for walk and run' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          const name = A.MOTIONS[a.motion] ? a.motion : r.type === 'character' ? motionName(a.motion) : null; const fits = A.motionsFor(r).map(([k]) => k);
          if (!name || !A.MOTIONS[name]) return { error: 'Unknown motion. Use one of: ' + fits.join(', ') };
          if (!fits.includes(name)) return { error: `${A.MOTIONS[name].label} does not suit ${r.name} (a ${r.type}). Use one of: ${fits.join(', ')}` };
          if (a.start != null) tl.setTime(Math.max(0, +a.start)); applyMotionTo(r.id, name, { duration: +a.duration > 0 ? clamp(+a.duration, 0.5, 120) : undefined }); return { ok: true, keyTimes: A.keyTimes(r), animation: A.animSettings(doc) };
        }, ['object', 'motion']),
      T('add_character', 'Add a character', `Add a person, mannequin or robot that can be posed and animated (in a game it walks, runs and jumps by itself as it moves). style: ${Object.keys(CHAR_STYLES).join(', ')}. body: ${Object.keys(CHAR_BODIES).join(', ')}. pose: ${Object.keys(POSES).join(', ')}. It stands on the ground at position [x, 0, z]; an adult is about 1.75 m tall (height: 0.4-2.6 m). rotation: degrees ([0, 90, 0] turns it to face +x; it faces +z by default). For a person: hair (${Object.keys(OUTFIT.hair).join(', ')}), sleeves (${Object.keys(OUTFIT.sleeves).join(', ')}), legwear (${Object.keys(OUTFIT.legwear).join(', ')}) and colors {skin, hair, top, bottom, shoes} as hex; a mannequin has {skin, accent}, a robot {top, bottom, accent}.`,
        { style: { type: 'string' }, body: { type: 'string' }, name: { type: 'string' }, position: vec, rotation: { ...vec, description: 'degrees [x, y, z]' }, pose: { type: 'string' }, height: { type: 'number' }, hair: { type: 'string' }, sleeves: { type: 'string' }, legwear: { type: 'string' }, colors: { type: 'object', description: 'e.g. {"top":"#2e8b57","skin":"#c98d64"}' } },
        async (a) => {
          const style = CHAR_STYLES[a.style] ? a.style : 'person', body = CHAR_BODIES[a.body] ? a.body : 'adult'; const extra = {};
          for (const k of Object.keys(OUTFIT)) if (a[k] && OUTFIT[k][a[k]]) extra[k] = a[k];
          if (+a.height > 0) extra.height = round(clamp(+a.height, 0.4, 2.6));
          if (a.colors && typeof a.colors === 'object') { const cols = {}; for (const [k, v] of Object.entries(a.colors)) if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(v))) cols[k] = String(v); if (Object.keys(cols).length) extra.colors = { ...CHAR_STYLES[style].colors, ...cols }; }
          const pose = poseName(a.pose); if (a.pose && !pose) return { error: 'Unknown pose. Use one of: ' + Object.keys(POSES).join(', ') };
          const o = { character: extra }; if (a.name) o.name = String(a.name);
          if (a.position?.length === 3 && a.position.every((x) => isFinite(+x))) o.position = a.position.map(Number);
          if (a.rotation?.length === 3 && a.rotation.every((x) => isFinite(+x))) o.rotation = a.rotation.map(Number);
          if (pose) { o.pose = presetPose(newCharacter(style, body, extra), pose); o.posePreset = pose; }
          const r = addCharacter(style, body, o);
          return { ok: true, name: r.name, position: r.position, height: r.character.height, pose: pose || 'stand' };
        }),
      T('set_pose', 'Pose a character', `Pose a character: a ready-made pose and/or joint angles. pose: ${Object.keys(POSES).join(', ')}. joints: {"jointName": [x, y, z]} in degrees from standing straight (x bends forward or back, y twists, z swings to the side); joints: ${Object.keys(JOINTS).join(', ')}. Angles you give replace that joint's angles; the others keep the pose. mirror: true swaps left and right. time (seconds): save it as a key at that time, so the character moves from its previous pose key to this one (do it at two or more times to animate).`,
        { object: { type: 'string' }, pose: { type: 'string' }, joints: { type: 'object', description: 'e.g. {"upperArmR":[-150,0,-20],"head":[10,0,0]}' }, mirror: { type: 'boolean' }, time: { type: 'number' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          if (r.type !== 'character') return { error: `${r.name} is not a character. Add one with add_character.` };
          const preset = poseName(a.pose); if (a.pose && !preset) return { error: 'Unknown pose. Use one of: ' + Object.keys(POSES).join(', ') };
          const t = a.time != null && isFinite(+a.time) ? Math.max(0, +a.time) : null;
          let p = preset ? presetPose(r.character, preset) : clonePose(t != null ? A.valueAt(r, 'pose', t) : r.pose || {}); const bad = [];
          if (a.joints && typeof a.joints === 'object') for (const [j, v] of Object.entries(a.joints)) { if (!JOINTS[j] || !Array.isArray(v) || v.length !== 3 || v.some((x) => !isFinite(+x))) { bad.push(j); continue; } p[j] = v.map((x) => clamp(+x, -180, 180)); }
          if (a.mirror) p = mirrorPose(p);
          if (!preset && !a.mirror && !(a.joints && Object.keys(a.joints).length > bad.length)) return { error: `Give a pose (${Object.keys(POSES).join(', ')}) or joints to turn.` + (bad.length ? ` Unknown joints: ${bad.join(', ')}.` : '') };
          p = cleanPose(p); const only = preset && !a.mirror && !(a.joints && Object.keys(a.joints).length);
          edit('AI: pose ' + r.name, () => {
            if (t != null) { A.setKey(r, 'pose', t, p, 'smooth'); tl.fitLength(true); }
            else { r.pose = p; if (only) r.posePreset = preset; else delete r.posePreset; }
          }, { soft: true });
          if (t != null) tl.expand(); if (poseMode.active) poseMode.refresh(); else renderRight();
          return { ok: true, pose: preset || 'custom', ...(t != null ? { keyedAt: t, poseKeys: (r.keys?.pose || []).map((k) => k.t) } : {}), ...(bad.length ? { skipped: bad } : {}) };
        }, ['object']),
      T('add_modifier', 'Add a modifier', `Add a modifier to a shape: a change on top of it that stays editable. modifier: ${Object.entries(MODIFIERS).map(([k, m]) => `${k} (${m.desc.replace(/\.$/, '')}; settings ${Object.entries(m.params).map(([p, v]) => `${p}=${v}`).join(', ')})`).join('; ')}. Give settings to change them, e.g. {"levels": 3} or {"axis": "z"}. They apply in order, so add subdivide last to round off the result.`,
        { object: { type: 'string' }, modifier: { type: 'string' }, settings: { type: 'object' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          if (r.type !== 'mesh') return { error: `${r.name} is not a shape. Modifiers work on shapes.` };
          const def = MODIFIERS[a.modifier]; if (!def) return { error: 'Unknown modifier. Use one of: ' + Object.keys(MODIFIERS).join(', ') };
          if (a.modifier === 'lattice') return deform ? deform.addLattice([r.id], { div: a.settings?.divisions, edit: false }) : { error: 'Lattices need the 3D editor.' };
          if (a.modifier === 'path') { const c = findRec(a.settings?.curve); if (c?.type !== 'curve') return { error: 'Give settings.curve: the name of the curve to follow.' }; return deform ? deform.followCurve([r.id, c.id]) : { error: 'Following a curve needs the 3D editor.' }; }
          const m = { id: Math.random().toString(36).slice(2, 9), type: a.modifier }; const skipped = [];
          for (const [k, v] of Object.entries(a.settings && typeof a.settings === 'object' ? a.settings : {})) {
            const d = def.params[k]; if (d === undefined) { skipped.push(k); continue; }
            if (typeof d === 'boolean') m[k] = !!v; else if (k === 'axis' || k === 'up') { if (['x', 'y', 'z'].includes(String(v).toLowerCase())) m[k] = String(v).toLowerCase(); else skipped.push(k); }
            else if (isFinite(+v)) m[k] = k === 'levels' ? clamp(Math.round(+v), 0, 4) : k === 'count' ? clamp(Math.round(+v), 1, 200) : k === 'iterations' ? clamp(Math.round(+v), 1, 50) : +v; else skipped.push(k);
          }
          edit('AI: ' + def.label.toLowerCase(), () => { r.modifiers = [...(r.modifiers || []).map((x) => ({ ...x })), m]; });
          return { ok: true, modifiers: r.modifiers.map((x) => x.type), ...(skipped.length ? { skipped } : {}) };
        }, ['object', 'modifier']),
      T('walk_path', 'Walk a character along a path', 'Make a character walk or run through points on the ground. It gets position keys along the path and matching steps: its feet stay planted and it turns to face where it goes. points: [[x, z], ...] in meters (it starts from where it stands). speed: walk (default), run, or meters per second. start: when it sets off, in seconds (default: the playhead).',
        { object: { type: 'string' }, points: { type: 'array', items: { type: 'array', items: { type: 'number' } }, description: '[[x, z], [x, z], ...]' }, speed: { type: 'string', description: 'walk, run, or meters per second such as "2"' }, start: { type: 'number' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          if (r.type !== 'character') return { error: `${r.name} is not a character. Add one with add_character.` };
          const pts = (Array.isArray(a.points) ? a.points : []).filter((p) => Array.isArray(p) && p.length >= 2 && p.every((x) => isFinite(+x))).map((p) => p.length >= 3 ? [+p[0], +p[2]] : [+p[0], +p[1]]).slice(0, 200);
          if (!pts.length) return { error: 'Give points as [[x, z], ...] in meters.' };
          const sp = String(a.speed ?? 'walk').toLowerCase(); const v = sp.startsWith('run') ? 4.2 : isFinite(parseFloat(sp)) && parseFloat(sp) > 0 ? clamp(parseFloat(sp), 0.3, 8) : 1.35;
          const t0 = a.start != null && isFinite(+a.start) ? Math.max(0, +a.start) : tl.time; const here = A.valueAt(r, 'position', t0);
          const path = A.pathKeys([[here[0], here[2]], ...pts], { v, t0, y: here[1], radius: v > 2.5 ? 0.9 : 0.5 });
          if (path.keys.length < 2) return { error: 'The points are where it already stands. Give points farther away.' };
          const t1 = t0 + path.duration; let steps = 0;
          edit('AI: walk ' + r.name, () => {
            if (r.keys?.position) r.keys.position = r.keys.position.filter((k) => k.t < t0 - 1e-3 || k.t > t1 + 1e-3);
            for (const k of path.keys) A.setKey(r, 'position', k.t, k.v, 'smooth');
            steps = A.walkAlongPath(r, { turn: true }); tl.fitLength(true);
          }, { soft: true });
          tl.expand(); renderRight();
          return { ok: true, start: +t0.toFixed(2), end: +t1.toFixed(2), meters: +path.length.toFixed(2), steps };
        }, ['object', 'points']),
      T('set_keyframe', 'Set a keyframe', 'Save a key for an object at a time (seconds). Between keys it moves smoothly. Give any of: position, rotation (degrees), scale, color (hex), opacity (0-1), visible, fov (cameras), intensity (lights). easing (how it moves into the next key): smooth (default), linear, in, out, inout, back, bounce, elastic, step.',
        { object: { type: 'string' }, time: { type: 'number' }, position: vec, rotation: vec, scale: vec, color: { type: 'string' }, opacity: { type: 'number' }, visible: { type: 'boolean' }, fov: { type: 'number' }, intensity: { type: 'number' }, shapes: { type: 'object', description: 'blend shape amounts 0-1, e.g. {"Smile": 1}' }, easing: { type: 'string' } },
        async (a) => {
          const r = findRec(a.object); if (!r) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          const t = Math.max(0, +a.time || 0); const done = [];
          edit('AI: key ' + r.name, () => {
            for (const ch of A.channelsFor(r)) {
              let v = a[ch]; if (v == null) continue; const type = A.CHANNELS[ch].type;
              if (type === 'vec3') { if (!Array.isArray(v) || v.length !== 3 || v.some((x) => !isFinite(+x))) continue; v = v.map(Number); } else if (type === 'number') { v = +v; if (!isFinite(v)) continue; } else if (type === 'bool') v = !!v; else v = String(v);
              A.setKey(r, ch, t, v, A.EASINGS[a.easing] ? a.easing : 'smooth'); done.push(ch);
            }
            for (const [nm, v] of Object.entries(a.shapes && typeof a.shapes === 'object' ? a.shapes : {})) { if (!r.shapes?.some((x) => x.name === nm) || !isFinite(+v)) continue; A.setKey(r, 'shape:' + nm, t, Math.max(0, Math.min(1, +v)), A.EASINGS[a.easing] ? a.easing : 'smooth'); done.push('shape:' + nm); }
            tl.fitLength(true);
          }, { soft: true });
          if (done.length) tl.expand();
          return done.length ? { ok: true, time: t, keyed: done } : { error: 'Give at least one value to key: position, rotation, scale, color, opacity, visible, fov or intensity.' };
        }, ['object', 'time']),
      T('set_animation', 'Animation length and speed', 'Set the animation length in seconds, frames per second (24, 25, 30 or 60) and whether it loops.', { length: { type: 'number' }, fps: { type: 'number' }, loop: { type: 'boolean' } },
        async (a) => { edit('AI: animation settings', () => { const s0 = A.animSettings(doc); doc.anim = { ...s0, ...(a.length > 0 ? { length: clamp(+a.length, 0.5, 600) } : {}), ...([24, 25, 30, 60].includes(+a.fps) ? { fps: +a.fps } : {}), ...(a.loop != null ? { loop: !!a.loop } : {}) }; }, { soft: true }); tl.refresh(); return { ok: true, ...A.animSettings(doc) }; }),
      T('set_environment', 'Change the environment', `Set lighting/background. env: ${Object.keys(ENV_PRESETS).join(', ')}. Optional background (hex), bloom (0-2), exposure (0.2-2.5), fog (0-0.08), timeOfDay (0-24 hours, sky environments daylight and sunset only: moves the sun, 6 sunrise, 12 noon, 18 sunset, 22 night with stars; -1 turns it off), haze (0-1, sky environments: far-off things fade into the sky color, like real air; 0 = crisp), colors (${Object.keys(TONE_MAPPINGS).join(', ')}: how bright light turns into screen colors; filmic is punchy, soft keeps bright skies from washing out, neutral keeps colors true)${mode === 'engine' ? ', dayMinutes (how many minutes a whole day takes while playing, 0 = the sun stays put), look (' + Object.keys(LOOKS).join(', ') + '), quality (auto, low, medium, high, ultra), sun_rays (light shafts when the sun is in view; on by default), background_blur (keep what the camera follows sharp and blur the rest, like a camera lens), blur_strength (0.3-3), sharpen (auto, off, light, medium, strong)' : ''}.`, { env: { type: 'string' }, background: { type: 'string' }, bloom: { type: 'number' }, exposure: { type: 'number' }, fog: { type: 'number' }, timeOfDay: { type: 'number' }, haze: { type: 'number' }, colors: { type: 'string' }, ...(mode === 'engine' ? { dayMinutes: { type: 'number' }, look: { type: 'string' }, quality: { type: 'string' }, sun_rays: { type: 'boolean' }, background_blur: { type: 'boolean' }, blur_strength: { type: 'number' }, sharpen: { type: 'string' } } : {}) },
        async (a) => { edit('AI: environment', () => { const s = { ...doc.settings }; if (ENV_PRESETS[a.env]) { s.env = a.env; delete s.background; } if (a.background) s.background = a.background; if (a.bloom != null) s.bloom = clamp(+a.bloom, 0, 2); if (a.exposure != null) s.exposure = clamp(+a.exposure, 0.2, 2.5); if (a.fog != null) s.fog = clamp(+a.fog, 0, 0.08);
          if (a.timeOfDay != null) { if (+a.timeOfDay < 0) delete s.timeOfDay; else { s.timeOfDay = clamp(+a.timeOfDay, 0, 24); if (!ENV_PRESETS[s.env]?.sky) s.env = 'daylight'; delete s.background; } }
          if (a.dayMinutes != null) s.dayMinutes = clamp(+a.dayMinutes, 0, 600) || undefined; if (LOOKS[a.look]) s.look = a.look === 'natural' ? undefined : a.look; if (a.quality) s.quality = ['low', 'medium', 'high', 'ultra'].includes(a.quality) ? a.quality : undefined;
          if (a.haze != null && isFinite(+a.haze)) { s.haze = clamp(+a.haze, 0, 1); delete s.fog; }
          if (a.colors != null) s.toneMapping = TONE_MAPPINGS[a.colors] && a.colors !== (s.game2d?.on ? 'none' : 'filmic') ? a.colors : undefined;
          if (mode === 'engine') {
            if (a.sun_rays != null) s.sunRays = a.sun_rays ? undefined : false;
            if (a.background_blur != null) s.dof = a.background_blur ? true : undefined;
            if (a.blur_strength != null && isFinite(+a.blur_strength)) { s.dofStrength = clamp(+a.blur_strength, 0.3, 3); if (a.background_blur == null) s.dof = true; }
            if (a.sharpen != null) { const v = { off: 0, light: 0.15, medium: 0.35, strong: 0.6 }[a.sharpen]; s.sharpen = v; }
          }
          for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k]; doc.settings = s; }); return { ok: true }; }),
      { ...T('texture_layout', 'Lay out a texture', 'Make or change where a picture (texture) goes on a shape: its texture layout, or UVs. action: unwrap (finds seams where the shape bends, flattens each piece and packs them; best for most shapes), automatic (projects from six sides, then packs), flat, cylinder, ball or box (projections; axis x, y, z or best), pack (fits the pieces into the square without overlapping), straighten (turns each piece upright), relax (evens out stretching), check (reports pieces, stretching, mirrored faces and texel density, changing nothing), show_editor (opens the UV editor for the person), test_grid (shows or hides a test grid on shapes in the view; on: true or false). Works on the whole shape; a ready-made shape becomes an editable mesh.',
        { object: { type: 'string', description: 'the shape (default: the selected one)' }, action: { type: 'string' }, axis: { type: 'string', description: 'x, y, z or best' }, padding: { type: 'number', description: 'texture pixels between pieces, default 4' }, size: { type: 'number', description: 'texture size in pixels, default 1024' }, on: { type: 'boolean' } },
        async (a) => {
          const act = String(a.action || '').toLowerCase().replace(/[\s-]+/g, '_');
          if (act === 'test_grid') { const on = a.on ?? !vp.uvChecker; vp.setUVChecker(!!on); return { ok: true, test_grid: !!on }; }
          const r = a.object ? findRec(a.object) : rec(selId); if (!r) return { error: a.object ? `No object named "${a.object}". Use list_objects to see names.` : 'Select a shape or name one.' };
          if (r.type !== 'mesh') return { error: `${r.name} is not a shape. Texture layouts are for shapes.` };
          if (act === 'show_editor') { if (selId !== r.id && !editMode.active) select(r.id); E.openUVEditor(); return { ok: true, note: 'The UV editor is open.' }; }
          const size = clamp(Math.round(+a.size || 1024), 64, 16384), padding = clamp(+a.padding || 4, 0, 64); const axis = ['x', 'y', 'z'].includes(a.axis) ? a.axis : 'best';
          const editing = editMode.active && editMode.id === r.id; const m = editing ? editMode.mesh : baseMesh(r.geometry);
          if (act === 'check') {
            const c = cloneMesh(m); UV.ensureUV(c); const d = UV.distortion(c); let worst = 0, sum = 0, area = 0, mirrored = 0, outside = 0;
            c.fu.forEach((fu, fi) => { const w = Math.abs(UV.faceArea(c, fi)); area += w; sum += Math.abs(d[fi]) * w; worst = Math.max(worst, Math.abs(d[fi])); if (UV.uvArea(c, fi) < 0) mirrored++; if (fu.some((j) => c.uv[j][0] < -1e-6 || c.uv[j][0] > 1 + 1e-6 || c.uv[j][1] < -1e-6 || c.uv[j][1] > 1 + 1e-6)) outside++; });
            return { object: r.name, faces: c.f.length, pieces: UV.shells(c).length, has_own_layout: hasUV(m), stretching: { average: +(area ? sum / area : 0).toFixed(3), worst: +worst.toFixed(3), note: '0 is none, 1 is a lot' }, mirrored_faces: mirrored, faces_outside_square: outside, texel_density: `${Math.round(UV.texelDensity(c, null, size))} pixels per meter at ${size} px` };
          }
          const ops = {
            unwrap: (mm) => { const res = UV.autoUnwrap(mm, null, { padding, size }); return `${res.shells} piece${res.shells === 1 ? '' : 's'}`; },
            automatic: (mm) => { UV.projectAuto(mm, null, { padding, size }); },
            flat: (mm) => { UV.projectPlanar(mm, null, { axis }); }, cylinder: (mm) => { UV.projectCylinder(mm, null, { axis }); }, ball: (mm) => { UV.projectSphere(mm, null, { axis: axis === 'best' ? 'y' : axis }); }, box: (mm) => { UV.projectBox(mm); },
            pack: (mm) => { const res = UV.layout(mm, null, { padding, size }); if (!res.shells) throw new Error('The pieces do not fit. Try less padding.'); },
            straighten: (mm) => { UV.orientShells(mm); }, relax: (mm) => { UV.optimize(mm); },
          };
          const fn = ops[act]; if (!fn) return { error: 'Unknown action. Use one of: unwrap, automatic, flat, cylinder, ball, box, pack, straighten, relax, check, show_editor, test_grid.' };
          const label = 'Texture layout: ' + act; let note = '', err = null;
          if (editing) { editMode.applyUV(label, (mm) => { try { note = fn(mm) || ''; } catch (e) { err = e.message; } }); }
          else { const was = r.geometry.kind; try { UV.ensureUV(m); note = fn(m) || ''; } catch (e) { err = e.message; } if (!err) edit(label, () => { r.geometry = meshGeometry(m, was === 'mesh' ? r.geometry : {}); }, { soft: true }); if (!err && was !== 'mesh') note += (note ? '; ' : '') + (was === 'surface' ? 'the surface is now an editable shape and no longer follows its curves' : 'the shape is now an editable mesh'); }
          if (err) return { error: err };
          E.uvEditor.refresh?.(); return { ok: true, object: r.name, action: act, note: note || undefined };
        }, ['action']), summarize: (a) => [a.action, a.object].filter(Boolean).join(' · ') },
      { ...T('animation_curves', 'Shape animation curves', `Change how keys move between each other (the animation curves) of an object, or of the selection when no object is given. action:
- tangents: how motion passes through keys. type: ${Object.entries(A.TANGENTS).filter(([k]) => k !== 'custom').map(([k, v]) => `${k} (${v.desc || v.label})`).join('; ')}.
- cycle: what happens before the first key (before) and after the last (after): ${Object.entries(A.INFINITY).map(([k, v]) => `${k} (${v.desc || v.label})`).join('; ')}.
- fix_flips: rotation keys that spin the long way round (170° to -170°) turn the short way.
- bake: one key every frame, following the curves (cycles included), over the playback range.
- simplify: remove keys the curves do not need (tolerance: how far the curve may move, in the channel's units).
- insert_time / remove_time: push later keys back, or take time out, at the playhead (or at time), by frames.
Optional: channel (position, rotation, scale, opacity, color, intensity… default: every animated one), time (only the key at that time, seconds).`,
        { action: { type: 'string' }, object: { type: 'string' }, channel: { type: 'string' }, type: { type: 'string' }, before: { type: 'string' }, after: { type: 'string' }, time: { type: 'number' }, frames: { type: 'number' }, tolerance: { type: 'number' } },
        async (a) => {
          const act = String(a.action || '').toLowerCase().replace(/[\s-]+/g, '_'); const st = A.animSettings(doc); const f = st.fps;
          const recs = a.object ? [findRec(a.object)].filter(Boolean) : selIds().map(rec).filter(Boolean);
          if (a.object && !recs.length) return { error: `No object named "${a.object}". Use list_objects to see names.` };
          if (!recs.length && !['insert_time', 'remove_time'].includes(act)) return { error: 'Select an object or give its name.' };
          const chans = (r) => Object.keys(r.keys || {}).filter((ch) => r.keys[ch]?.length && (!a.channel || ch === String(a.channel).toLowerCase()));
          const animated = recs.filter((r) => chans(r).length); if (!animated.length && !['insert_time', 'remove_time'].includes(act)) return { error: a.channel ? `Nothing has keys on ${a.channel}.` : 'The object has no keys yet. Use set_keyframe first.' };
          const atKey = (k) => a.time == null || Math.abs(k.t - +a.time) < 0.5 / f; let n = 0;
          if (act === 'tangents') {
            const type = String(a.type || '').toLowerCase(); if (!A.TANGENTS[type] || type === 'custom') return { error: 'type must be one of: ' + Object.keys(A.TANGENTS).filter((k) => k !== 'custom').join(', ') };
            edit('AI: tangents ' + type, () => { for (const r of animated) for (const ch of chans(r)) { if (type !== 'step' && !A.hasTangents(ch)) continue; r.keys[ch].forEach((k, i) => { if (atKey(k) && A.setTangent(r, ch, i, type)) n++; }); } }, { soft: true });
            return n ? { ok: true, keys: n, tangents: type } : { error: 'No keys matched.' };
          }
          if (act === 'cycle') {
            const pick = (v) => (v == null ? undefined : A.INFINITY[String(v).toLowerCase()] ? String(v).toLowerCase() : null);
            const pre = pick(a.before), post = pick(a.after); if (pre === null || post === null) return { error: 'before and after must be one of: ' + Object.keys(A.INFINITY).join(', ') };
            if (pre === undefined && post === undefined) return { error: 'Give before and/or after.' };
            edit('AI: cycles', () => { for (const r of animated) for (const ch of chans(r)) { A.setInfinity(r, ch, { ...(pre ? { pre } : {}), ...(post ? { post } : {}) }); n++; } }, { soft: true });
            return { ok: true, channels: n, before: pre, after: post };
          }
          if (act === 'fix_flips') { edit('AI: fix flips', () => { for (const r of animated) n += A.eulerFilter(r); }, { soft: true }); return { ok: true, fixed: n }; }
          if (act === 'bake') { const [t0, t1] = A.playRange(st); edit('AI: bake keys', () => { for (const r of animated) for (const ch of chans(r)) n += A.bakeChannel(r, ch, t0, t1, f); }, { soft: true }); return { ok: true, keys: n, from: t0, to: t1 }; }
          if (act === 'simplify') { edit('AI: simplify keys', () => { for (const r of animated) for (const ch of chans(r)) n += A.simplifyChannel(r, ch, +a.tolerance || undefined); }, { soft: true }); return { ok: true, removed: n }; }
          if (act === 'insert_time' || act === 'remove_time') {
            const fr = Math.round(+a.frames || 0); if (!(fr > 0)) return { error: 'Give frames (how many).' }; const at = a.time != null ? Math.max(0, +a.time) : tl.time; const dt = (act === 'insert_time' ? 1 : -1) * fr / f;
            const targets = a.object || selIds().length ? recs : doc.objects;
            edit('AI: ' + act.replace('_', ' '), () => { for (const r of targets) n += A.shiftTime(r, at, dt); if (dt > 0) doc.anim = { ...A.animSettings(doc), length: +(st.length + dt).toFixed(4) }; }, { soft: true });
            return { ok: true, keysMoved: n, at, frames: fr };
          }
          return { error: 'Unknown action. Use one of: tangents, cycle, fix_flips, bake, simplify, insert_time, remove_time.' };
        }, ['action']), summarize: (a) => [a.action, a.type || a.after || a.before, a.object].filter(Boolean).join(' · ') },
      { ...T('motion_view', 'Motion trail, ghosts and preview video', `Help see and check motion. action: trail (show or hide the path the selection takes; on true/false), ghosts (see-through copies of the selection before and after the playhead; on true/false; mode frames or keys; count before and after; step frames apart), graph_editor (open the curves), preview_video (make a quick video of the view to check timing and show it; size 640x360, 960x540, 1280x720 or 1920x1080).`,
        { action: { type: 'string' }, on: { type: 'boolean' }, mode: { type: 'string' }, count: { type: 'number' }, step: { type: 'number' }, size: { type: 'string' } },
        async (a) => {
          const act = String(a.action || '').toLowerCase().replace(/[\s-]+/g, '_');
          if (act === 'trail' || act === 'ghosts') {
            const patch = { [act]: a.on !== false }; if (act === 'ghosts') { if (['frames', 'keys'].includes(a.mode)) patch.mode = a.mode; if (+a.count > 0) patch.before = patch.after = Math.round(+a.count); if (+a.step > 0) patch.step = Math.round(+a.step); }
            E.motionViz.set(patch); return { ok: true, ...E.motionViz.options, note: selIds().length ? undefined : 'Nothing is selected: they show for the selected objects.' };
          }
          if (act === 'graph_editor') { E.openGraphEditor(); return { ok: true }; }
          if (act === 'preview_video') { const size = BLAST_SIZES.some(([v]) => v === a.size) ? a.size : undefined; const out = await playblast(size ? { size } : {}); return out ? { ok: true, shown: true, bytes: out.blob.size } : { error: 'The preview was cancelled or failed.' }; }
          return { error: 'Unknown action. Use one of: trail, ghosts, graph_editor, preview_video.' };
        }, ['action']), mutates: false, summarize: (a) => [a.action, a.on === false ? 'off' : ''].filter(Boolean).join(' · ') },
      ...rigTools(E, T, { findRec, rig, deform }),
      ...fxTools(E, T, { findRec, fx }),
    ];
  }
  function animNote() {
    const st = A.animSettings(doc); const keyed = doc.objects.filter((o) => A.hasKeys(o));
    return `\nAnimation: ${st.length} s, ${st.fps} fps, ${st.loop ? 'looping' : 'plays once'}, playhead at ${(tl?.time || 0).toFixed(2)} s.` + (keyed.length ? ` Animated: ${keyed.slice(0, 20).map((o) => `${o.name} (${Object.keys(o.keys).join(', ')})`).join('; ')}.` : ' Nothing has keys yet.');
  }
  function sceneSummary() {
    if (!doc) return 'No scene open.';
    const r = rec(selId);
    const lines = doc.objects.slice(0, 60).map((o) => `- ${o.name} (${o.type === 'mesh' ? o.geometry?.kind : o.type}) at [${o.position.map((v) => +(+v).toFixed(2)).join(', ')}]${o.material?.color ? ' color ' + o.material.color : ''}${o.behaviors?.length ? ' behaviors: ' + o.behaviors.map((b) => b.type).join(', ') : ''}${o.scripts?.length ? ' scripts: ' + o.scripts.map((s) => s.name).join(', ') : ''}`);
    const more = [...extra].map((x) => rec(x)?.name).filter(Boolean);
    return `Scene "${doc.name}" (environment ${doc.settings.env || 'studio'}). ${doc.objects.length} objects:\n${lines.join('\n')}${doc.objects.length > 60 ? '\n…' : ''}${r ? `\nSelected: ${r.name}${more.length ? ` (also selected: ${more.slice(0, 20).join(', ')})` : ''}` : ''}` + animNote();
  }

  /* ---------- Lifecycle ---------- */
  function onShow() { visible = true; st = project.data('scenes', () => ({ scenes: [], active: null })); if (!doc || !st.scenes.includes(doc)) openScene(st.active, { quiet: true }); else { SH.doc = doc; refresh(); } vp.resize(); }
  function onHide() { tool?.exit(); tl?.hide(); visible = false; if (doc) { doc.camera = vp.cameraState(); try { doc.thumb = vp.thumbnail(200); } catch { } } }
  function onProject() { tool?.exit(); st = project.data('scenes', () => ({ scenes: [], active: null })); doc = null; shared(project); if (visible) openScene(st.active, { quiet: true }); }

  const E = {
    el, vp, toolbar, toolbarRight,
    setSmooth: (mode, ids) => setSmooth((ids || selIds()).map(rec), mode),
    get doc() { return doc; }, get selected() { return rec(selId); }, get selectedId() { return selId; }, get selectedIds() { return selIds(); }, rec, findRec,
    setSelection, toggleSel, selectAll, invertSelection, removeSelected, groupSelected, setParent, combineSelected, separateParts, selOrder,
    makeSurface, syncSurfaces, addCurve, CURVE_PRESETS, get curveMode() { return curveMode; },
    select, edit, refresh, showNow, setScriptStopper: (fn) => { stopScripts = fn; }, addObject, removeObject, duplicate, undo, redo, addScene, openScene, templatePicker, sceneMenu, addMenu,
    acceptFiles, applyTexture, addImagePlane, addModel, addModelFile, importModelFiles, addClipFile, exportMenu, exportModel, saveSceneFile, openSceneFile, importSceneFile, sceneFileMenu, paramFields, uniqueName,
    baseTools, sceneSummary, onShow, onHide, onProject, isVisible: () => visible,
    get scenes() { return st.scenes; }, history,
    setTool, hint: setHint, setDefaultHint, setMode, setSnap, setLocal, topSelected, get localSpace() { return localSpace; }, dropToGround, nav, refreshPanel: () => renderRight(),
    // The pieces of the editor, so Enterprise Engine can arrange them like other editors
    parts: { el, left, leftHead, leftTitle, leftAdd, tree, center, toolbar, toolbarRight, view, overlay, hint, right, split, bottom: opts.bottom || null },
    tb: { sceneBtn, undoBtn, redoBtn, addBtn, modeSeg, snapBtn, editBtn, sculptBtn, poseBtn }, get tool() { return tool; }, showRightTab: (id) => { rightTab = id; renderRight(); }, get rightTab() { return rightTab; }, get editMode() { return editMode; }, get sculptMode() { return sculptMode; }, get poseMode() { return poseMode; }, view, addCharacter, addSprite, addSpriteFiles, addTilemap, get tileMode() { return tileMode; }, project,
    // animation
    get timeline() { return tl; }, watchTime: (fn) => { timeWatch.add(fn); return () => timeWatch.delete(fn); }, selIds, checkpoint: (label) => { tl?.pause(); history().checkpoint(label, { merge: false }); }, keysChanged, onTime, keySelected, applyMotion: applyMotionTo,
    cameraFromView, toggleLookThrough: () => toggleLookThrough(), get lookThrough() { return vp.lookThrough; }, activeCamera, setActiveCamera, frame: (id) => vp.frame(id),
    renderAnimationDialog: () => renderAnimationDialog(), playblast: (o) => playblast(o), playblastDialog: () => playblastDialog(), renderAnimation: (o = {}) => { const st = A.animSettings(doc); return runAnimationRender({ size: o.size || st.size || '1920x1080', camera: o.camera ?? activeCamera() ?? '', format: o.format || st.format || 'mp4' }); }, activeCamera: () => activeCamera(),
  };
  const editMode = createEditMode(E);
  const poseMode = createPoseMode(E);
  const sculptMode = createSculptMode(E);
  const tileMode = createTileMode(E);
  const curveMode = createCurveMode(E);
  rig = mode === 'engine' ? null : createRigTools(E, { settings: ctx.settings }); E.rig = rig || {};
  deform = createDeformers(E); E.deform = deform; if (rig) rig.deformItems = () => deform.items();
  fx = createEffects(E); E.fx = fx;
  if (rig) rig.paint = createWeightPaint(E, rig.ops);
  // The UV editor is made the first time it is wanted (Studio view or floating window).
  let uvEditor = null; const uvEd = () => (uvEditor ||= createUVEditor(E, { settings: ctx.settings }));
  Object.defineProperty(E, 'uvEditor', { get: uvEd, configurable: true });
  E.openUVEditor = () => { if (E.uvHost?.()) return; uvEd().open(); };
  // The graph editor too: the curves of the animation, in a Studio view or a floating window.
  let graphEditor = null; const grEd = () => (graphEditor ||= createGraphEditor(E, { settings: ctx.settings }));
  Object.defineProperty(E, 'graphEditor', { get: grEd, configurable: true });
  E.openGraphEditor = () => { if (E.graphHost?.()) return; grEd().open(); };
  // The script editor: scripts kept with the scene, run in a sandbox, a Studio view or a floating window.
  let scriptEditor = null; const scEd = () => (scriptEditor ||= createScriptEditor(E, { settings: ctx.settings }));
  Object.defineProperty(E, 'scriptEditor', { get: scEd, configurable: true });
  E.openScriptEditor = () => { if (E.scriptHost?.()) return; scEd().open(); };
  // Ghosts and motion trails of the selection. How they look is remembered; whether they show starts off each time.
  const VIZ_KEY = '3d.motionViz'; let vizSaved = {}; try { vizSaved = ctx.settings?.get?.(VIZ_KEY, {}) || {}; } catch { vizSaved = {}; }
  const vizOpts = () => (vp._mv ? vp.motionViz.options : { ...VIZ_DEFAULTS, ...vizSaved, trail: false, ghosts: false });
  const vizSet = (patch) => { if (!vp._mv) vp.motionViz.set({ ...vizSaved, trail: false, ghosts: false }); vp.motionViz.set(patch); const { trail, ghosts, ...keep } = vp.motionViz.options; vizSaved = keep; try { ctx.settings?.set?.(VIZ_KEY, keep); } catch { /* not saved */ } };
  bus.on('scene:changed', () => vp._mv?.refresh()); // keys moved by dragging in the view
  E.motionViz = {
    get options() { return vizOpts(); }, set: vizSet, toggle: (which) => vizSet({ [which]: !vizOpts()[which] }),
    /** Menu items to switch them on and set them up. */
    items() {
      const o = vizOpts(), f = A.animSettings(doc).fps;
      return [{ label: 'Motion trail', icon: 'route', checked: o.trail, hint: 'the path the selection takes', onClick: () => vizSet({ trail: !o.trail }) },
        { label: 'Ghosts', icon: 'ghost', checked: o.ghosts, hint: 'see-through copies over time', onClick: () => vizSet({ ghosts: !o.ghosts }) }, '-',
        { header: 'Ghosts' }, { label: 'Before and after the playhead', checked: o.mode === 'frames', onClick: () => vizSet({ mode: 'frames', ghosts: true }) }, { label: 'At every key', checked: o.mode === 'keys', onClick: () => vizSet({ mode: 'keys', ghosts: true }) },
        { label: 'How many', disabled: o.mode === 'keys', submenu: [1, 2, 3, 4, 5, 6, 8, 10].map((n) => ({ label: `${n} before and ${n} after`, checked: o.before === n && o.after === n, onClick: () => vizSet({ before: n, after: n, ghosts: true }) })) },
        { label: 'Frames apart', disabled: o.mode === 'keys', submenu: [1, 2, 3, 4, 5, 6, 8, 10, 12, 24].map((n) => ({ label: n === 1 ? 'Every frame' : `Every ${n} frames`, checked: o.step === n, onClick: () => vizSet({ step: n, ghosts: true }) })) }, '-',
        { header: 'The trail covers' }, { label: 'The playback range', checked: o.span === 'play', onClick: () => vizSet({ span: 'play', trail: true }) }, { label: 'A second either side of the playhead', checked: o.span === 'near', onClick: () => vizSet({ span: 'near', near: Math.round(f), trail: true }) }];
    },
  };
  tl = createTimeline(E, { embedded: !!opts.bottom });
  if (!opts.bottom) center.append(tl.el);
  return E;
}
