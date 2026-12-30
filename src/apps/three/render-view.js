// Render view: Enterprise 3D's render window. It floats over the workspace (drag it by its title bar, resize it from its
// corner) and keeps working while you edit. Photoreal follows light the way it really travels: soft shadows from area
// lights and the sky, glass and water that bend light, light bouncing from surface to surface and a real lens's blur. It
// keeps refining the picture until it has the number of samples asked for. Fast gives the editor's own look in a moment.
// Snapshots keep earlier renders; Compare shows one beside the current render, with a divider to drag.
import * as THREE from 'three';
import { h, injectCSS, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, toggle, slider, toast, dropdown, segmented, contextMenu } from '../../core/ui.js';
import { bus } from '../../core/bus.js';
import { encodePNG } from '../../core/png.js';
import { zip } from '../../core/zip.js';
import { traceEnvironment } from './build.js';
import { expandInstances } from './scatter.js';

export const RENDER_SIZES = [
  ['1280x720', 'HD 720p', '1280 × 720'], ['1920x1080', 'Full HD 1080p', '1920 × 1080'], ['2560x1440', 'QHD 1440p', '2560 × 1440'], ['3840x2160', '4K UHD', '3840 × 2160'],
  ['2048x1080', 'Cinema 2K', '2048 × 1080'], ['4096x2160', 'Cinema 4K', '4096 × 2160'], ['1998x1080', 'Flat 1.85 : 1', '1998 × 1080'], ['2048x858', 'Scope 2.39 : 1', '2048 × 858'],
  ['1080x1080', 'Square', '1080 × 1080'], ['1080x1350', 'Portrait 4 : 5', '1080 × 1350'], ['1080x1920', 'Vertical (phone)', '1080 × 1920'],
];
const SAMPLES = [[32, 'Draft: 32 samples'], [128, 'Preview: 128 samples'], [512, 'Good: 512 samples'], [1024, 'Final: 1024 samples'], [4096, 'Very clean: 4096 samples'], [0, 'Keep going until I stop it']];
const TEXTURES = [[1024, 'Normal (1K)'], [2048, 'High (2K)'], [4096, 'Very high (4K, needs much graphics memory)']];
const SCALES = [[1, 'Full size'], [0.5, 'Half size (quicker tests)'], [0.25, 'Quarter size']];
export const RENDER_DEFAULTS = { engine: 'photoreal', camera: '', size: '1920x1080', scale: 1, samples: 512, bounces: 6, glass: 10, denoise: true, sparkles: true, transparent: false, textures: 2048, live: true };
/** The scene's render settings with the defaults filled in. */
export const renderSettings = (doc) => ({ ...RENDER_DEFAULTS, ...(doc?.settings?.render || {}) });
/** Pixel size of a render: the size preset times the scale; a 360° panorama is twice as wide as it is tall. */
export function renderDims(R) {
  let [w, hh] = String(R.size || '1920x1080').split('x').map(Number); if (!(w > 0 && hh > 0)) [w, hh] = [1920, 1080];
  if (R.camera === '360') hh = Math.round(w / 2);
  const k = R.scale || 1; return [Math.max(16, Math.round(w * k)), Math.max(16, Math.round(hh * k))];
}

const CSS = `
.rv { position: absolute; z-index: 60; display: flex; flex-direction: column; background: var(--bg-1); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: 0 18px 48px rgba(0,0,0,.45); overflow: hidden; color: var(--text); min-width: 440px; min-height: 320px; }
.rv[hidden] { display: none; }
.rv-head { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 12px; cursor: move; user-select: none; border-bottom: 1px solid var(--line); background: var(--bg-2); }
.rv-title { font-weight: 600; font-size: 13px; }
.rv-status { font-size: 12px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.rv-head .grow { flex: 1; }
.rv-bar { display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex-wrap: wrap; border-bottom: 1px solid var(--line); }
.rv-bar select { max-width: 190px; }
.rv-main { flex: 1; display: flex; min-height: 0; }
.rv-stage { flex: 1; position: relative; background: #0b0c0f; display: grid; place-items: center; overflow: hidden; min-width: 0; }
.rv-frame { position: relative; }
.rv-frame > canvas, .rv-frame > img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.rv-frame > img[hidden], .rv-frame > canvas[hidden] { display: none; }
.rv-stage.checker .rv-frame { background: repeating-conic-gradient(#9aa0a8 0 25%, #c9ced4 0 50%) 50%/16px 16px; }
.rv-cmp { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.rv-cmp img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.rv-split { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; cursor: ew-resize; box-shadow: 0 0 0 1px rgba(0,0,0,.35); touch-action: none; }
.rv-split::after { content: ''; position: absolute; top: 50%; left: -10px; width: 22px; height: 22px; margin-top: -11px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.5); }
.rv-split[hidden], .rv-cmp[hidden] { display: none; }
.rv-tag { position: absolute; top: 8px; padding: 2px 7px; border-radius: 5px; background: rgba(0,0,0,.6); color: #fff; font-size: 11px; pointer-events: none; }
.rv-msg { position: absolute; left: 0; right: 0; bottom: 14px; text-align: center; font-size: 12px; color: #e8eaee; pointer-events: none; text-shadow: 0 1px 3px #000; padding: 0 12px; }
.rv-side { width: 236px; flex: none; border-left: 1px solid var(--line); overflow: auto; padding: 10px; display: flex; flex-direction: column; gap: 10px; }
.rv-side[hidden] { display: none; }
.rv-side h4 { margin: 2px 0 0; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); font-weight: 600; }
.rv-side .rv-row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.rv-side .rv-note { font-size: 11px; color: var(--text-3); line-height: 1.4; }
.rv-foot { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-top: 1px solid var(--line); }
.rv-prog { flex: 1; min-width: 110px; }
.rv-prog-bar { height: 4px; background: var(--bg-3); border-radius: 2px; overflow: hidden; }
.rv-prog-bar > div { height: 100%; width: 0; background: var(--accent); transition: width .25s; }
.rv-prog-text { font-size: 11px; color: var(--text-3); margin-top: 3px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rv-snaps { display: flex; gap: 6px; padding: 6px 8px; overflow-x: auto; border-top: 1px solid var(--line); }
.rv-snaps[hidden] { display: none; }
.rv-snap { flex: none; width: 104px; cursor: pointer; border-radius: 6px; overflow: hidden; border: 2px solid transparent; background: #000; position: relative; }
.rv-snap.on { border-color: var(--accent); }
.rv-snap img, .rv-snap .rv-live { width: 100%; height: 58px; object-fit: cover; display: grid; place-items: center; color: #cfd3da; font-size: 11px; }
.rv-snap span { position: absolute; left: 0; right: 0; bottom: 0; font-size: 10px; padding: 1px 5px; background: rgba(0,0,0,.65); color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rv-snap button { position: absolute; top: 3px; right: 3px; width: 20px; height: 20px; border-radius: 5px; border: 0; background: rgba(0,0,0,.6); color: #fff; display: grid; place-items: center; cursor: pointer; padding: 0; }
.rv-snap button.on { background: var(--accent); }
.rv-resize { position: absolute; right: 0; bottom: 0; width: 16px; height: 16px; cursor: nwse-resize; touch-action: none; }
.rv-resize::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 7px; height: 7px; border-right: 2px solid var(--text-3); border-bottom: 2px solid var(--text-3); }
`;

// Matches how three.js tone-maps the editor's view, so a render looks like the scene you built.
const TONE_FN = { [THREE.LinearToneMapping]: 'LinearToneMapping', [THREE.ReinhardToneMapping]: 'ReinhardToneMapping', [THREE.CineonToneMapping]: 'CineonToneMapping', [THREE.ACESFilmicToneMapping]: 'ACESFilmicToneMapping', [THREE.AgXToneMapping]: 'AgXToneMapping', [THREE.NeutralToneMapping]: 'NeutralToneMapping' };
function displayMaterial(toneMapping) {
  const fn = TONE_FN[toneMapping];
  return new THREE.ShaderMaterial({
    defines: fn ? { TONE_FN: fn } : {},
    uniforms: { map: { value: null }, fogMap: { value: null }, useFog: { value: 0 }, fogColor: { value: new THREE.Color() }, exposure: { value: 1 }, toneMappingExposure: { value: 1 }, premul: { value: 1 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D map; uniform sampler2D fogMap; uniform float useFog; uniform vec3 fogColor; uniform float exposure; uniform float premul;
      varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      void main() {
        vec4 c = texelFetch(map, ivec2(gl_FragCoord.xy), 0);
        vec3 col = max(c.rgb, vec3(0.0));
        if (useFog > 0.5) col = mix(col, fogColor, texture2D(fogMap, vUv).r);
        col *= exposure;
        #ifdef TONE_FN
          col = TONE_FN(col);
        #else
          col = clamp(col, 0.0, 1.0);
        #endif
        col = sRGBTransferOETF(vec4(col, 1.0)).rgb;
        float a = clamp(c.a, 0.0, 1.0);
        gl_FragColor = vec4(premul > 0.5 ? col * a : col, a);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
  });
}

// The editor's haze, worked out per pixel from how far things are (the same formula the editor uses).
const FOG_VERT = `
#include <common>
#include <batching_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
varying float vDepth; varying vec2 vUv2;
void main() {
  vUv2 = uv;
  #include <batching_vertex>
  #include <skinbase_vertex>
  #include <morphinstance_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vDepth = -mvPosition.z;
}`;
const FOG_FRAG = `
uniform float density; uniform float fogNear; uniform float fogFar; uniform float exp2; uniform sampler2D alphaTex; uniform float alphaCut; uniform float alphaChan;
varying float vDepth; varying vec2 vUv2;
void main() {
  if (alphaCut > 0.0) { vec4 t = texture2D(alphaTex, vUv2); if ((alphaChan > 0.5 ? t.g : t.a) < alphaCut) discard; }
  float f = exp2 > 0.5 ? 1.0 - exp(-density * density * vDepth * vDepth) : smoothstep(fogNear, fogFar, vDepth);
  gl_FragColor = vec4(clamp(f, 0.0, 1.0), 0.0, 0.0, 1.0);
}`;

const fmtTime = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; };

/**
 * The render window for an editor. env: { E (scene editor), ctx, platform, project, shell, onRendered() }.
 * Returns { open(), close(), toggle(), render() (open and start again), get isOpen, destroy() }.
 */
export function createRenderView(env) {
  injectCSS('render-view', CSS);
  const { E, ctx, platform, project, shell } = env;
  const vp = () => E.vp;
  const S = () => renderSettings(E.doc);
  const store = () => ({ x: null, y: null, w: 760, h: 540, side: true, ...(ctx.settings?.get('3d.renderView', {}) || {}) });
  let win = null, isOpen = false, raf = 0, lastT = 0, lastPaint = 0, selfEdit = false;
  // Photoreal state
  let THREEPT = null, renderer = null, pt = null, ptCamera = null, tearing = false, camKey = '', pcam = null, ocam = null, panoCam = null, disp = null, den = null, mid = null, fogRT = null, quad = null, quadCam = null;
  let envT = null, envKey = '', fogInfo = null, fogMats = new Map(), toneKey = null, sceneExposure = 1;
  let lastDropped = 0;
  let state = 'idle', errMsg = '', needRebuild = true, rebuilding = false, lastCamSig = '', activeMs = 0, restartTimer = 0, fastTimer = 0, viewEV = 0;
  // Fast state
  let fastBlob = null, fastURL = '', fastBusy = false, fastMs = 0;
  // Snapshots
  const snaps = []; let viewing = null, comparing = null, splitAt = 0.5;
  let els = null;

  /* ---------- Settings ---------- */
  function setOpt(k, v) {
    selfEdit = true;
    try { E.edit('Render settings', () => { E.doc.settings = { ...(E.doc.settings || {}), render: { ...S(), [k]: v } }; }, { noUndo: true, soft: true }); } finally { selfEdit = false; }
    rKey = renderKey();
    applyOpt(k);
  }
  function applyOpt(k) {
    const R = S();
    if (k === 'engine') { paintAll(); go(); return; }
    if (['camera', 'size', 'scale'].includes(k)) { resizeCanvas(); lastCamSig = ''; if (R.engine === 'fast') renderFast(); else if (state === 'done' || state === 'paused') state = 'rendering'; paintAll(); return; }
    if (k === 'samples') { if (state === 'done' && (!R.samples || (pt && pt.samples < R.samples))) state = 'rendering'; paintProgress(); return; }
    if (['bounces', 'glass', 'sparkles'].includes(k)) { if (pt) { pt.bounces = R.bounces; pt.transmissiveBounces = R.glass; pt.filterGlossyFactor = R.sparkles ? 0.5 : 0; pt.reset(); activeMs = 0; if (state === 'done') state = 'rendering'; } paintProgress(); return; }
    if (k === 'denoise') { redraw(); return; }
    if (k === 'transparent' || k === 'textures') { els.stage.classList.toggle('checker', !!R.transparent); if (R.engine === 'fast') renderFast(); else { needRebuild = true; if (state === 'done' || state === 'paused') state = 'rendering'; } return; }
  }
  const dims = () => renderDims(S());

  /* ---------- The window ---------- */
  function build() {
    const canvas = h('canvas'); const img = h('img', { alt: 'Render', hidden: true }); const cmpImg = h('img', { alt: 'Snapshot to compare' });
    const cmp = h('div.rv-cmp', { hidden: true }, cmpImg); const split = h('div.rv-split', { hidden: true, title: 'Drag to compare' });
    const tagA = h('div.rv-tag', { style: { left: '8px' }, hidden: true }, 'Now'); const tagB = h('div.rv-tag', { style: { right: '8px' }, hidden: true }, 'Snapshot');
    const frame = h('div.rv-frame', canvas, img, cmp, split, tagA, tagB); const msg = h('div.rv-msg'); const stage = h('div.rv-stage', frame, msg);
    const status = h('span.rv-status');
    const head = h('div.rv-head', icon('aperture', 15), h('span.rv-title', 'Render'), status, h('span.grow'),
      iconBtn('sliders-horizontal', 'Render settings', () => { const st = store(); st.side = !st.side; ctx.settings?.set('3d.renderView', st); els.side.hidden = !st.side; fit(); }, { size: 'sm' }),
      iconBtn('x', 'Close the render window (it stops rendering)', () => close(), { size: 'sm' }));
    const engine = segmented({ options: [{ value: 'photoreal', label: 'Photoreal', icon: 'sun', title: 'Follows light as it really travels: soft shadows, glass, bounce light. Gets cleaner the longer it runs.' }, { value: 'fast', label: 'Fast', icon: 'zap', title: 'The editor’s look, in a moment' }], value: S().engine, onChange: (v) => setOpt('engine', v) });
    const camSel = h('span'); const sizeSel = h('span');
    const runBtn = button({ icon: 'pause', label: 'Pause', size: 'sm', onClick: () => toggleRun() });
    const againBtn = iconBtn('rotate-ccw', 'Start the render again', () => restart(), { size: 'sm' });
    const bar = h('div.rv-bar', engine, camSel, sizeSel, h('span', { style: { flex: '1' } }), runBtn, againBtn);
    const side = h('div.rv-side', { hidden: !store().side });
    const progBar = h('div'); const progText = h('div.rv-prog-text');
    const snapBtn = button({ icon: 'camera', label: 'Snapshot', size: 'sm', title: 'Keep this render to compare with later ones', onClick: () => snapshot() });
    const foot = h('div.rv-foot', h('div.rv-prog', h('div.rv-prog-bar', progBar), progText), snapBtn,
      button({ icon: 'download', label: 'Save', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, saveMenu(), { alignRight: true, minWidth: 280 }) }),
      iconBtn('folder-plus', 'Add to the media library', () => toLibrary(), { size: 'sm' }), iconBtn('image', 'Edit in Photo', () => toPhoto(), { size: 'sm' }));
    const snapsEl = h('div.rv-snaps', { hidden: true });
    const resize = h('div.rv-resize', { title: 'Drag to resize' });
    const root = h('div.rv', { hidden: true }, head, bar, h('div.rv-main', stage, side), foot, snapsEl, resize);
    els = { root, canvas, img, cmp, cmpImg, split, tagA, tagB, frame, msg, stage, status, engine, camSel, sizeSel, runBtn, againBtn, side, progBar, progText, snapsEl };
    // Moving and resizing
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button,select,input')) return; e.preventDefault();
      const host = E.el.getBoundingClientRect(); const r = root.getBoundingClientRect(); const dx = e.clientX - r.left, dy = e.clientY - r.top;
      const mv = (ev) => { root.style.left = clamp(ev.clientX - host.left - dx, -r.width + 120, host.width - 120) + 'px'; root.style.top = clamp(ev.clientY - host.top - dy, 0, host.height - 40) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    resize.addEventListener('pointerdown', (e) => {
      e.preventDefault(); const r = root.getBoundingClientRect(); const sx = e.clientX, sy = e.clientY;
      const mv = (ev) => { root.style.width = Math.max(440, r.width + ev.clientX - sx) + 'px'; root.style.height = Math.max(320, r.height + ev.clientY - sy) + 'px'; };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); remember(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    split.addEventListener('pointerdown', (e) => {
      e.preventDefault(); split.setPointerCapture(e.pointerId);
      const mv = (ev) => { const r = frame.getBoundingClientRect(); splitAt = clamp((ev.clientX - r.left) / r.width, 0, 1); paintCompare(); };
      const up = () => { split.removeEventListener('pointermove', mv); split.removeEventListener('pointerup', up); };
      split.addEventListener('pointermove', mv); split.addEventListener('pointerup', up);
    });
    new ResizeObserver(() => fit()).observe(stage);
    canvas.addEventListener('webglcontextlost', onLost);
    if (getComputedStyle(E.el).position === 'static') E.el.style.position = 'relative';
    E.el.append(root); win = root;
  }
  function remember() { const st = store(); const r = win.getBoundingClientRect(), host = E.el.getBoundingClientRect(); Object.assign(st, { x: Math.round(r.left - host.left), y: Math.round(r.top - host.top), w: Math.round(r.width), h: Math.round(r.height) }); ctx.settings?.set('3d.renderView', st); }
  function place() {
    const st = store(); const host = E.el.getBoundingClientRect();
    const w = clamp(st.w, 440, Math.max(440, host.width - 16)), hh = clamp(st.h, 320, Math.max(320, host.height - 16));
    const x = st.x == null ? host.width - w - 24 : clamp(st.x, -w + 120, host.width - 120); const y = st.y == null ? 64 : clamp(st.y, 0, Math.max(0, host.height - 40));
    Object.assign(win.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' });
  }
  /** Sizes the picture to fit the window, keeping its shape. */
  function fit() {
    if (!els) return; const sw = els.stage.clientWidth - 16, sh = els.stage.clientHeight - 16; if (sw <= 0 || sh <= 0) return;
    const shown = viewing || null; const [w, hh] = shown ? [shown.w, shown.h] : dims(); const k = Math.min(sw / w, sh / hh);
    els.frame.style.width = Math.max(1, Math.floor(w * k)) + 'px'; els.frame.style.height = Math.max(1, Math.floor(hh * k)) + 'px';
  }

  function paintBar() {
    const R = S(); els.engine.set(R.engine);
    const cams = E.doc.objects.filter((o) => o.type === 'camera');
    const camOpts = [{ value: '', label: vp().lookThrough ? 'The view (through its camera)' : 'The view' }, ...cams.map((c) => ({ value: c.id, label: c.name || 'Camera' })), { value: '360', label: '360° panorama from the view' }];
    const camValue = R.camera === '360' || cams.some((c) => c.id === R.camera) ? R.camera : '';
    els.camSel.replaceChildren(select({ options: camOpts, value: camValue, title: 'Which camera renders', onChange: (v) => setOpt('camera', v) }));
    const sizes = RENDER_SIZES.some(([v]) => v === R.size) ? RENDER_SIZES : [[R.size, R.size, ''], ...RENDER_SIZES];
    els.sizeSel.replaceChildren(select({ options: sizes.map(([value, label, d]) => ({ value, label: d ? `${label} (${d})` : label })), value: R.size, title: R.camera === '360' ? 'Width of the panorama (it is half as tall)' : 'Picture size', onChange: (v) => setOpt('size', v) }));
    els.stage.classList.toggle('checker', !!R.transparent);
    const photo = R.engine === 'photoreal'; els.runBtn.hidden = !photo;
    els.canvas.hidden = !photo || !!viewing; els.img.hidden = !viewing && photo;
    if (!viewing && !photo) { if (fastURL) els.img.src = fastURL; else els.img.removeAttribute('src'); }
  }
  function paintSide() {
    const R = S(); const photo = R.engine === 'photoreal';
    const row = (ctl, label, title) => h('label.rv-row', { title }, ctl, label);
    const sampleOpts = SAMPLES.some(([n]) => n === R.samples) ? SAMPLES : [...SAMPLES, [R.samples, `${R.samples} samples`]];
    els.side.replaceChildren(...[
      h('h4', 'Quality'),
      photo ? h('div', select({ options: sampleOpts.map(([value, label]) => ({ value: String(value), label })), value: String(R.samples), title: 'How long Photoreal keeps refining. More samples mean less grain.', onChange: (v) => setOpt('samples', +v) })) : null,
      h('div', select({ options: SCALES.map(([value, label]) => ({ value: String(value), label })), value: String(R.scale), title: 'Render smaller for quick tests', onChange: (v) => setOpt('scale', +v) })),
      photo ? slider({ label: 'Light bounces', min: 2, max: 16, step: 1, value: R.bounces, reset: 6, onChange: (v) => setOpt('bounces', v) }).el : null,
      photo ? slider({ label: 'Glass and water bounces', min: 2, max: 24, step: 1, value: R.glass, reset: 10, onChange: (v) => setOpt('glass', v) }).el : null,
      photo ? row(toggle({ value: R.denoise, onChange: (v) => setOpt('denoise', v) }), 'Clean up grain', 'Smooths the grain while the render is young, keeping edges sharp. It does less as the render gets cleaner.') : null,
      photo ? row(toggle({ value: R.sparkles, onChange: (v) => setOpt('sparkles', v) }), 'Reduce sparkles', 'Calms the bright single-pixel sparkles shiny surfaces can cause') : null,
      photo ? h('div', select({ options: TEXTURES.map(([value, label]) => ({ value: String(value), label })), value: String(R.textures), title: 'Texture detail in Photoreal', onChange: (v) => setOpt('textures', +v) })) : null,
      h('h4', 'Picture'),
      slider({ label: 'View exposure', min: -3, max: 3, step: 0.1, value: viewEV, reset: 0, format: (v) => (v > 0 ? '+' : '') + v.toFixed(1) + ' EV', onInput: (v) => { viewEV = v; redraw(); } }).el,
      row(toggle({ value: R.transparent, onChange: (v) => setOpt('transparent', v) }), 'Transparent background', 'Leaves the sky or background out, for compositing'),
      h('h4', 'While you work'),
      row(toggle({ value: R.live, onChange: (v) => setOpt('live', v) }), 'Update as I edit', 'Starts the render again when the scene or the view changes'),
      h('div.rv-note', photo ? 'Particle effects (fire, smoke, sparks) show in Fast renders only. Lights added from an HDRI picture are left out here: the picture already lights the scene.' : 'Fast uses the editor’s lighting with soft contact shadows, glow and depth of field from Render settings.'),
    ].filter(Boolean));
  }
  function paintAll() { if (!els) return; paintBar(); paintSide(); paintSnaps(); paintProgress(); paintCompare(); fit(); }

  function paintProgress() {
    if (!els) return; const R = S(); let pct = 0, text = '', head = '';
    if (R.engine === 'fast') {
      pct = fastBusy ? 0.5 : fastBlob ? 1 : 0; text = fastBusy ? 'Rendering…' : fastBlob ? `Done in ${(fastMs / 1000).toFixed(1)} s` : 'Ready';
      head = fastBusy ? 'Rendering' : '';
    } else {
      const n = pt ? Math.floor(pt.samples) : 0; const target = R.samples;
      if (state === 'error') { text = errMsg; head = 'Stopped'; }
      else if (state === 'preparing' || rebuilding) { text = 'Preparing the scene…'; head = 'Preparing'; }
      else if (state === 'compiling' || pt?.isCompiling) { text = 'Getting the renderer ready (the first time takes a little longer)…'; head = 'Preparing'; }
      else if (state === 'done') { pct = 1; text = `Done: ${n} samples in ${fmtTime(activeMs)}`; head = 'Done'; }
      else if (state === 'paused') { pct = target ? n / target : 0; text = `Paused at ${n} samples`; head = 'Paused'; }
      else if (state === 'rendering') {
        pct = target ? n / target : 0; const rate = activeMs > 500 && n > 1 ? n / activeMs : 0;
        const left = target && rate ? ` · about ${fmtTime((target - n) / rate)} left` : '';
        text = target ? `${n} of ${target} samples · ${fmtTime(activeMs)}${left}` : `${n} samples · ${fmtTime(activeMs)}`; head = 'Rendering';
      } else text = 'Ready';
      els.runBtn.replaceChildren(icon(state === 'rendering' || state === 'compiling' || state === 'preparing' ? 'pause' : 'play', 15), h('span', state === 'rendering' || state === 'compiling' || state === 'preparing' ? 'Pause' : state === 'done' ? 'More' : 'Go on'));
      els.runBtn.title = state === 'done' ? 'Keep refining past the target' : '';
    }
    els.progBar.style.width = Math.round(clamp(pct, 0, 1) * 100) + '%'; els.progText.textContent = text;
    els.status.textContent = head ? `· ${head}` : ''; els.msg.textContent = state === 'error' && R.engine === 'photoreal' ? errMsg : '';
  }

  /* ---------- Photoreal ---------- */
  async function ensureTracer() {
    if (pt) return;
    THREEPT ||= await import('../../../vendor/three/pathtracer.js');
    const { WebGLPathTracer, PhysicalCamera, DenoiseMaterial } = THREEPT;
    renderer = new THREE.WebGLRenderer({ canvas: els.canvas, antialias: false, alpha: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = false;
    pt = new WebGLPathTracer(renderer);
    Object.assign(pt, { renderToCanvas: true, rasterizeScene: false, minSamples: 1, renderDelay: 0, fadeDuration: 0, dynamicLowRes: false, synchronizeRenderSize: true, renderScale: 1 });
    pt.renderToCanvasCallback = (target) => present(target);
    pcam = new PhysicalCamera(); ocam = new THREE.OrthographicCamera(); panoCam = new THREE.PerspectiveCamera(); panoCam.isEquirectCamera = true;
    den = new DenoiseMaterial({ blending: THREE.NoBlending, premultipliedAlpha: false }); den.toneMapped = false;
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); quad.position.z = -0.5; quad.frustumCulled = false; quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    resizeCanvas(); needRebuild = true; envKey = '';
  }
  function onLost(e) {
    e.preventDefault(); if (tearing) return;
    state = 'error'; errMsg = 'The graphics card stopped the render (it may have run out of memory). Try a smaller size or lower texture detail, then start again.';
    teardownTracer(true); paintAll();
  }
  /** A canvas can hold only one drawing context in its life, so each new photoreal session gets a fresh one. */
  function freshCanvas() {
    const c = h('canvas', { width: els.canvas.width, height: els.canvas.height }); c.hidden = els.canvas.hidden; c.addEventListener('webglcontextlost', onLost);
    els.canvas.removeEventListener('webglcontextlost', onLost); els.canvas.replaceWith(c); els.canvas = c;
  }
  function teardownTracer(lost = false) {
    const had = !!renderer; tearing = true;
    try { pt?.dispose(); } catch { /* this version's dispose misses a part; the renderer below frees the rest */ }
    envT?.dispose(); envT = null; envKey = ''; mid?.dispose(); mid = null; fogRT?.dispose(); fogRT = null; disp?.dispose(); disp = null; toneKey = null; den?.dispose(); den = null;
    fogMats.forEach((m) => m.dispose()); fogMats.clear(); quad?.geometry.dispose(); quad = null;
    if (renderer) { renderer.dispose(); if (!lost) renderer.forceContextLoss?.(); }
    renderer = null; pt = null; ptCamera = null; needRebuild = true; tearing = false;
    if (had && els) freshCanvas();
  }
  function resizeCanvas() {
    const [w, hh] = dims();
    if (renderer) { const cur = renderer.getSize(new THREE.Vector2()); if (cur.x !== w || cur.y !== hh) renderer.setSize(w, hh, false); }
    else { els.canvas.width = w; els.canvas.height = hh; }
    if (mid && (mid.width !== w || mid.height !== hh)) mid.setSize(w, hh);
    if (fogRT && (fogRT.width !== w || fogRT.height !== hh)) fogRT.setSize(w, hh);
    fit();
  }
  /** The camera a render uses, sized for it: the view, a scene camera, or the view's position for a 360° panorama. */
  function camFor(w, hh) {
    const R = S(); const v = vp(); const id = R.camera;
    if (id === '360') { const c = v.renderCam(w, hh); c.userData.pano = true; return c; }
    const live = id && E.doc.objects.some((o) => o.id === id && o.type === 'camera') ? v.objects.get(id) : null;
    if (!live?.isCamera) return v.renderCam(w, hh);
    live.updateWorldMatrix(true, false);
    const c = live.isOrthographicCamera ? new THREE.OrthographicCamera(live.left, live.right, live.top, live.bottom, live.near, live.far) : new THREE.PerspectiveCamera(live.fov, w / hh, live.near, live.far);
    live.matrixWorld.decompose(c.position, c.quaternion, new THREE.Vector3()); c.zoom = live.zoom ?? 1;
    if (c.isPerspectiveCamera) { c.filmGauge = live.filmGauge; c.filmOffset = live.filmOffset; }
    c.userData.lensOf = id; c.updateProjectionMatrix(); c.updateMatrixWorld(true); return c;
  }
  const camSig = (c, w, hh) => { const e = c.matrixWorld.elements; let s = `${w}x${hh}|${c.isOrthographicCamera ? 'o' : c.userData.pano ? 'p' : 'c'}|${c.fov}|${c.zoom}|`; for (let i = 0; i < 16; i++) s += e[i].toFixed(4) + ','; return s; };
  function syncCamera(rc, w, hh) {
    let use;
    if (rc.userData.pano) { // level, and centered on where the view looks (the panorama's middle is its +X)
      use = panoCam; panoCam.position.copy(rc.position); panoCam.quaternion.setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(rc.quaternion, 'YXZ').y + Math.PI / 2, 0, 'YXZ')); panoCam.near = rc.near; panoCam.far = rc.far; panoCam.updateProjectionMatrix();
    }
    else if (rc.isOrthographicCamera) { use = ocam; ocam.copy(rc, false); const a = w / hh, hv = (rc.top - rc.bottom) / 2, cx = (rc.left + rc.right) / 2; ocam.left = cx - hv * a; ocam.right = cx + hv * a; ocam.updateProjectionMatrix(); }
    else {
      use = pcam; pcam.position.copy(rc.position); pcam.quaternion.copy(rc.quaternion);
      Object.assign(pcam, { fov: rc.fov, aspect: w / hh, near: rc.near, far: rc.far, zoom: rc.zoom ?? 1, filmGauge: rc.filmGauge ?? 35, filmOffset: rc.filmOffset ?? 0 });
      pcam.updateProjectionMatrix();
      const lens = vp().lensOf(rc, w, hh); pcam.bokehSize = lens ? lens.aperture : 0; pcam.focusDistance = lens ? Math.max(0.01, lens.focus) : 25; pcam.apertureBlades = 0;
    }
    use.updateMatrixWorld(true);
    if (ptCamera !== use) { ptCamera = use; pt.setCamera(use); } else pt.updateCamera();
    if (fogInfo) renderFog(use, w, hh);
    activeMs = 0;
  }
  /** Hemisphere and ambient lights, as the light they add from all around (the photoreal renderer has no such lights). */
  function fillFromScene() {
    const f = { ambient: new THREE.Color(0, 0, 0), sky: new THREE.Color(0, 0, 0), ground: new THREE.Color(0, 0, 0) }; let any = false;
    vp().content.traverseVisible((o) => {
      if (o.isHemisphereLight) { f.sky.add(o.color.clone().multiplyScalar(o.intensity / Math.PI)); f.ground.add(o.groundColor.clone().multiplyScalar(o.intensity / Math.PI)); any = true; }
      else if (o.isAmbientLight) { f.ambient.add(o.color.clone().multiplyScalar(o.intensity / Math.PI)); any = true; }
    });
    return any ? f : null;
  }
  const recOf = (o) => { while (o) { if (o.userData?.rec) return o.userData.rec; o = o.parent; } return null; };
  async function rebuild() {
    rebuilding = true; needRebuild = false; const was = state; state = 'preparing'; paintProgress();
    try {
      const v = vp(); await v.envReady(); await new Promise((r) => requestAnimationFrame(() => r())); if (!pt) return;
      v.finishSims?.(); // cloth worked out exactly for this frame before it is traced
      const s = E.doc.settings || {}; const R = S(); const fill = fillFromScene();
      const { render: _r, ...look } = s; const key = JSON.stringify({ look, fill: fill && [fill.ambient, fill.sky, fill.ground].map((c) => c.getHexString()) });
      if (key !== envKey) { envT?.dispose(); envT = await traceEnvironment(renderer, s, v.envCtx(), fill); envKey = key; if (!pt) return; }
      // Tone mapping and exposure as the editor shows them
      const tk = v.renderer.toneMapping; if (tk !== toneKey) { disp?.dispose(); disp = displayMaterial(tk); toneKey = tk; }
      sceneExposure = v.renderer.toneMappingExposure;
      const sc = v.scene; const fog = sc.fog;
      fogInfo = fog ? { color: fog.color.clone(), exp2: !!fog.isFogExp2, density: fog.density || 0, near: fog.near || 0, far: fog.far || 1 } : null;
      // Hand the scene over with the photoreal surroundings, and without what only the editor shows.
      const saved = { bg: sc.background, env: sc.environment, ei: sc.environmentIntensity, bi: sc.backgroundIntensity, bb: sc.backgroundBlurriness, er: sc.environmentRotation.clone(), br: sc.backgroundRotation.clone() };
      const back = []; const hide = (o) => { if (o.visible) { o.visible = false; back.push(o); } };
      for (const c of sc.children) if (c.userData?.envHelper || (c.isPoints && c.material?.sizeAttenuation === false)) hide(c);
      if (s.env === 'hdri') v.content.traverse((o) => { if (o.isLight && recOf(o)?.light?.fromPicture) hide(o); });
      Object.assign(sc, { environment: envT.environment, environmentIntensity: 1, background: R.transparent ? null : envT.background, backgroundIntensity: envT.backgroundIntensity, backgroundBlurriness: envT.backgroundBlurriness });
      sc.environmentRotation.set(0, envT.rotation, 0); sc.backgroundRotation.set(0, envT.rotation, 0);
      try {
        pt.textureSize.set(R.textures, R.textures); pt.bounces = R.bounces; pt.transmissiveBounces = R.glass; pt.filterGlossyFactor = R.sparkles ? 0.5 : 0;
        const [w, hh] = dims(); pt.tiles.setScalar(w * hh > 4.5e6 ? 3 : w * hh > 2.2e6 ? 2 : 1);
        ptCamera ||= pcam;
        // scattered copies are instances, which the photoreal renderer cannot draw: it gets them as plain shapes (the nearest first, while they fit)
        const cam = camFor(...dims()); const ex = expandInstances(v.content, { near: cam?.getWorldPosition?.(new THREE.Vector3()) || null });
        try { v.withHelpersHidden(() => pt.setScene(sc, ptCamera)); } finally { ex.restore(); }
        if (ex.dropped && ex.dropped !== lastDropped) toast(`${ex.dropped} scattered copies far from the camera are left out of Photoreal: there are too many to fit. Fast shows them all.`, { kind: 'warn', ms: 6000 });
        lastDropped = ex.dropped;
      } finally {
        Object.assign(sc, { background: saved.bg, environment: saved.env, environmentIntensity: saved.ei, backgroundIntensity: saved.bi, backgroundBlurriness: saved.bb });
        sc.environmentRotation.copy(saved.er); sc.backgroundRotation.copy(saved.br); back.forEach((o) => { o.visible = true; });
      }
      lastCamSig = ''; activeMs = 0; state = was === 'paused' ? 'paused' : 'rendering';
    } catch (e) {
      console.error(e); state = 'error'; errMsg = 'This scene could not be prepared for Photoreal: ' + (e?.message || e) + '. Fast still works.';
    } finally { rebuilding = false; paintProgress(); }
  }
  function fogMatFor(m) {
    const tex = m && m.alphaTest > 0 ? m.alphaMap || m.map : null; const key = tex ? tex.uuid + ':' + m.alphaTest + ':' + (m.alphaMap ? 'g' : 'a') + ':' + m.side : 'solid:' + (m?.side ?? 0);
    let f = fogMats.get(key);
    if (!f) {
      f = new THREE.ShaderMaterial({ vertexShader: FOG_VERT, fragmentShader: FOG_FRAG, side: m?.side ?? THREE.FrontSide,
        uniforms: { density: { value: 0 }, fogNear: { value: 0 }, fogFar: { value: 1 }, exp2: { value: 1 }, alphaTex: { value: tex }, alphaCut: { value: tex ? m.alphaTest : 0 }, alphaChan: { value: m?.alphaMap ? 1 : 0 } } });
      fogMats.set(key, f);
    }
    Object.assign(f.uniforms.density, { value: fogInfo.density }); f.uniforms.fogNear.value = fogInfo.near; f.uniforms.fogFar.value = fogInfo.far; f.uniforms.exp2.value = fogInfo.exp2 ? 1 : 0;
    return f;
  }
  /** Draws how much haze each pixel gets (smoothed at edges), from the render camera. */
  function renderFog(cam, w, hh) {
    if (!fogInfo || cam === panoCam) return;
    fogRT ||= new THREE.WebGLRenderTarget(w, hh, { samples: 4 }); if (fogRT.width !== w || fogRT.height !== hh) fogRT.setSize(w, hh);
    const v = vp(); const sc = v.scene; const swapped = []; const hidden = [];
    const saved = { bg: sc.background, fog: sc.fog, env: sc.environment }; Object.assign(sc, { background: null, fog: null, environment: null });
    for (const c of sc.children) if (c !== v.content && c.visible) { c.visible = false; hidden.push(c); }
    v.content.traverse((o) => {
      if (!o.visible) return;
      if (o.isPoints || o.isLine || o.isSprite) { o.visible = false; hidden.push(o); return; }
      if (!o.isMesh || !o.material) return;
      const one = (m) => (m && (m.transmission > 0 || (m.transparent && m.opacity < 0.9)) ? null : fogMatFor(m));
      const nm = Array.isArray(o.material) ? o.material.map((m) => one(m) || fogMatFor(null)) : one(o.material);
      if (!nm) { o.visible = false; hidden.push(o); return; }
      swapped.push([o, o.material]); o.material = nm;
    });
    try { v.withHelpersHidden(() => { renderer.setRenderTarget(fogRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam); }); }
    finally { renderer.setRenderTarget(null); for (const [o, m] of swapped) o.material = m; hidden.forEach((o) => { o.visible = true; }); Object.assign(sc, { background: saved.bg, fog: saved.fog, environment: saved.env }); }
  }
  function drawQuad(mat, target) { quad.material = mat; const prev = renderer.getRenderTarget(); renderer.setRenderTarget(target); renderer.render(quad, quadCam); renderer.setRenderTarget(prev); }
  /** Shows the samples so far: haze, exposure, tone mapping, then (while the render is young) grain clean-up. */
  function present(target, out = null) {
    if (!disp || !target) return; const R = S(); const [w, hh] = dims(); const u = disp.uniforms;
    u.map.value = target.texture; u.exposure.value = Math.pow(2, viewEV); u.toneMappingExposure.value = sceneExposure;
    u.useFog.value = fogInfo && fogRT && ptCamera !== panoCam ? 1 : 0; u.fogMap.value = fogRT?.texture || null; if (fogInfo) u.fogColor.value.copy(fogInfo.color);
    const n = pt?.samples ?? 0;
    if (R.denoise && den && n >= 1) {
      if (!mid) mid = new THREE.WebGLRenderTarget(w, hh, { type: THREE.HalfFloatType }); else if (mid.width !== w || mid.height !== hh) mid.setSize(w, hh);
      u.premul.value = 0; drawQuad(disp, mid);
      const k = clamp(Math.sqrt(48 / Math.max(1, n)), 0.2, 1); den.uniforms.sigma.value = 1.5 + 3.5 * k; den.uniforms.threshold.value = 0.035 * k; den.uniforms.kSigma.value = 1; den.uniforms.map.value = mid.texture;
      drawQuad(den, out);
    } else { u.premul.value = out ? 0 : 1; drawQuad(disp, out); }
  }
  function redraw() { if (S().engine === 'photoreal' && pt && pt.samples > 0) present(pt.target); }

  function loop() {
    raf = requestAnimationFrame(loop);
    const now = performance.now(); const dt = lastT ? Math.min(250, now - lastT) : 0; lastT = now;
    if (!isOpen || !pt || S().engine !== 'photoreal' || !E.doc) return;
    if (!E.el.isConnected || E.el.offsetParent === null || document.hidden) { lastT = 0; return; } // the 3D app is not on screen
    if (rebuilding) return;
    if (needRebuild) { rebuild(); return; }
    if (state === 'error') return;
    const R = S(); const [w, hh] = dims(); const rc = camFor(w, hh); const sig = camSig(rc, w, hh);
    if (sig !== lastCamSig) {
      const first = !lastCamSig; lastCamSig = sig; syncCamera(rc, w, hh);
      if (!first && R.live && (state === 'done' || state === 'paused')) state = 'rendering';
    }
    if (state !== 'rendering' && state !== 'compiling') return;
    if (pt.isCompiling) { state = 'compiling'; if (now - lastPaint > 300) { lastPaint = now; paintProgress(); } return; }
    state = 'rendering';
    if (R.samples && pt.samples >= R.samples) { state = 'done'; env.onRendered?.(); paintProgress(); return; }
    pt.renderSample(); activeMs += dt;
    if (now - lastPaint > 250) { lastPaint = now; paintProgress(); }
  }

  /* ---------- Fast ---------- */
  async function renderFast() {
    if (fastBusy) { clearTimeout(fastTimer); fastTimer = setTimeout(renderFast, 300); return; }
    fastBusy = true; paintProgress(); const t0 = performance.now();
    try {
      const [w, hh] = dims(); const cam = camFor(w, hh);
      if (cam.userData.pano) throw Object.assign(new Error('pano'), { code: 'PANO' });
      const blob = await vp().renderImage({ width: w, height: hh, transparent: S().transparent, cam });
      fastBlob = blob; if (fastURL) URL.revokeObjectURL(fastURL); fastURL = URL.createObjectURL(blob); fastMs = performance.now() - t0; env.onRendered?.();
    } catch (e) {
      if (e?.code === 'PANO') toast('360° panoramas are made by Photoreal. Switch to Photoreal to render one.', { ms: 5000 });
      else { console.error(e); toast('The render did not work: ' + (e?.message || e), { kind: 'error' }); }
    } finally { fastBusy = false; if (isOpen) { paintBar(); paintProgress(); } }
  }

  /* ---------- Running ---------- */
  async function go() {
    const R = S();
    if (R.engine === 'fast') { if (pt) teardownTracer(); state = 'idle'; renderFast(); return; }
    try { await ensureTracer(); } catch (e) { console.error(e); state = 'error'; errMsg = 'Photoreal could not start on this computer’s graphics: ' + (e?.message || e) + '. Fast still works.'; paintProgress(); return; }
    resizeCanvas(); state = 'rendering'; needRebuild = true; paintAll();
  }
  function restart() {
    if (S().engine === 'fast') { renderFast(); return; }
    if (!pt) { go(); return; }
    state = 'rendering'; needRebuild = true; paintProgress();
  }
  function toggleRun() {
    if (!pt) { go(); return; }
    if (state === 'rendering' || state === 'compiling' || state === 'preparing') state = 'paused';
    else if (state === 'done') { const R = S(); if (R.samples) setOpt('samples', SAMPLES.map(([n]) => n).find((n) => n > R.samples) || 0); state = 'rendering'; }
    else if (state === 'error') restart();
    else state = 'rendering';
    paintProgress();
  }
  let rKey = '';
  const renderKey = () => { const R = S(); return [R.engine, R.size, R.scale, R.camera, R.transparent, R.textures].join('|'); };
  function onSceneChanged() {
    if (!isOpen || selfEdit || !E.doc) return;
    const key = E.doc.objects.filter((o) => o.type === 'camera').map((o) => o.id + ':' + o.name).join('|'); if (key !== camKey) { camKey = key; paintBar(); }
    const rk = renderKey(); if (rk !== rKey) { const [e0] = rKey.split('|'); rKey = rk; paintAll(); if (e0 !== S().engine) { go(); return; } resizeCanvas(); lastCamSig = ''; } // changed from the Render panel
    if (!S().live) return;
    if (S().engine === 'fast') { clearTimeout(fastTimer); fastTimer = setTimeout(renderFast, 700); return; }
    clearTimeout(restartTimer); restartTimer = setTimeout(() => { if (!pt) return; needRebuild = true; if (state === 'done' || state === 'paused') state = 'rendering'; }, 350);
  }

  /* ---------- Saving and snapshots ---------- */
  const fileBase = () => `${E.doc.name || 'Scene'} render`;
  async function currentBlob() {
    const R = S();
    if (viewing) return viewing.blob;
    if (R.engine === 'fast') { if (!fastBlob) await renderFast(); return fastBlob; }
    if (!pt || pt.samples < 1) { toast('The render has not started yet.', { kind: 'warn' }); return null; }
    present(pt.target); return await new Promise((res) => els.canvas.toBlob(res, 'image/png'));
  }
  /** 16 bits per color: smooth gradients that hold up to strong grading. */
  async function blob16() {
    if (S().engine !== 'photoreal' || !pt || pt.samples < 1) { toast('16-bit pictures come from Photoreal renders.', { kind: 'warn' }); return null; }
    const [w, hh] = dims(); const rt = new THREE.WebGLRenderTarget(w, hh, { type: THREE.FloatType }); const px = new Float32Array(w * hh * 4);
    try { present(pt.target, rt); renderer.readRenderTargetPixels(rt, 0, 0, w, hh, px); } finally { rt.dispose(); }
    const premul = S().denoise; const opaque = !S().transparent; const ch = opaque ? 3 : 4; const out = new Uint16Array(w * hh * ch);
    for (let y = 0; y < hh; y++) for (let x = 0, i = (hh - 1 - y) * w * 4; x < w; x++, i += 4) {
      const a = clamp(px[i + 3], 0, 1); const k = premul && a > 1e-4 ? 1 / a : 1; const o = (y * w + x) * ch;
      out[o] = Math.round(clamp(px[i] * k, 0, 1) * 65535); out[o + 1] = Math.round(clamp(px[i + 1] * k, 0, 1) * 65535); out[o + 2] = Math.round(clamp(px[i + 2] * k, 0, 1) * 65535); if (ch === 4) out[o + 3] = Math.round(a * 65535);
    }
    return encodePNG({ width: w, height: hh, data: out, channels: ch, bitDepth: 16, text: { Software: 'Enterprise 3D', Description: `Photoreal render, ${Math.floor(pt.samples)} samples` } });
  }
  async function savePNG() { const b = await currentBlob(); if (b) platform.download(b, fileBase() + '.png'); }
  async function save16() { const b = await blob16(); if (b) platform.download(b, fileBase() + ' 16-bit.png'); }
  async function passFor(kind) { const [w, hh] = dims(); const cam = camFor(w, hh); if (cam.userData.pano) { toast('Passes are made from a regular camera, not a 360° panorama.', { kind: 'warn' }); return null; } return vp().renderPass(kind, { width: w, height: hh, cam }); }
  async function savePass(kind, label) { const done = toast(`Making the ${label}…`, { ms: 0 }); try { const b = await passFor(kind); if (b) platform.download(b, `${fileBase()} ${label}.png`); } finally { done(); } }
  async function saveAll() {
    const done = toast('Making the passes…', { ms: 0 });
    try {
      const files = []; const add = async (name, b) => { if (b) files.push({ name, data: new Uint8Array(await b.arrayBuffer()), compress: false }); };
      await add('beauty.png', await currentBlob());
      if (S().engine === 'photoreal' && !viewing) await add('beauty-16bit.png', await blob16());
      for (const [k, n] of [['matte', 'matte'], ['depth', 'depth-16bit'], ['normal', 'normals'], ['id', 'object-id']]) await add(n + '.png', await passFor(k));
      if (!files.length) return;
      platform.download(await zip(files, { compress: false }), fileBase() + ' passes.zip');
    } catch (e) { console.error(e); toast('Could not make the passes: ' + (e?.message || e), { kind: 'error' }); } finally { done(); }
  }
  function saveMenu() {
    const photo = S().engine === 'photoreal' && !viewing;
    return [{ label: 'Save picture (PNG)', icon: 'download', onClick: savePNG },
      { label: 'Save 16-bit picture (for color grading)', icon: 'image-down', disabled: !photo, hint: photo ? '' : 'Photoreal only', onClick: save16 }, '-',
      { header: 'Passes for compositing' },
      { label: 'All passes (ZIP)', icon: 'layers', onClick: saveAll },
      { label: 'Matte (white where things are)', icon: 'square', onClick: () => savePass('matte', 'matte') },
      { label: 'Depth (16-bit, near is white)', icon: 'square', onClick: () => savePass('depth', 'depth') },
      { label: 'Surface directions (normals)', icon: 'square', onClick: () => savePass('normal', 'normals') },
      { label: 'Object colors (ID mask)', icon: 'square', onClick: () => savePass('id', 'object ID') }];
  }
  async function toLibrary() { const b = await currentBlob(); if (!b) return; await project.assets.add(b, { name: fileBase() + '.png' }); toast('Added to the media library', { kind: 'ok' }); }
  async function toPhoto() { const b = await currentBlob(); if (b) shell.send('photo', { kind: 'image', blob: b, name: fileBase() }); }
  async function snapshot() {
    if (viewing) { toast('That is already a snapshot.', { kind: 'warn' }); return; }
    const b = await currentBlob(); if (!b) return; const R = S(); const [w, hh] = dims();
    const label = R.engine === 'fast' ? 'Fast' : `${Math.floor(pt?.samples || 0)} samples`;
    snaps.unshift({ id: Math.random().toString(36).slice(2), blob: b, url: URL.createObjectURL(b), w, h: hh, label, at: new Date() });
    while (snaps.length > 16) { const s = snaps.pop(); if (comparing === s) comparing = null; URL.revokeObjectURL(s.url); }
    paintSnaps(); toast('Snapshot kept. Compare it with later renders from the strip below.', { ms: 2600 });
  }
  function removeSnap(s) { const i = snaps.indexOf(s); if (i < 0) return; snaps.splice(i, 1); if (viewing === s) viewing = null; if (comparing === s) comparing = null; URL.revokeObjectURL(s.url); paintAll(); }
  function paintSnaps() {
    if (!els) return; els.snapsEl.hidden = !snaps.length; if (!snaps.length) { els.snapsEl.replaceChildren(); return; }
    const live = h('div.rv-snap' + (!viewing ? '.on' : ''), { title: 'The current render', onclick: () => { viewing = null; paintAll(); } }, h('div.rv-live', icon('aperture', 18)), h('span', 'Now'));
    els.snapsEl.replaceChildren(live, ...snaps.map((s) => {
      const cmpB = h('button' + (comparing === s ? '.on' : ''), { type: 'button', title: 'Compare with the current render', 'aria-label': 'Compare with the current render', onclick: (e) => { e.stopPropagation(); comparing = comparing === s ? null : s; viewing = null; splitAt = 0.5; paintAll(); } }, icon('columns-2', 13));
      const t = h('div.rv-snap' + (viewing === s ? '.on' : ''), { title: `${s.label} · ${s.at.toLocaleTimeString()}`, onclick: () => { viewing = viewing === s ? null : s; if (viewing) els.img.src = s.url; paintAll(); },
        oncontextmenu: (e) => contextMenu(e, [{ label: 'Save this snapshot', icon: 'download', onClick: () => platform.download(s.blob, `${fileBase()} snapshot.png`) }, { label: 'Compare with now', icon: 'columns-2', onClick: () => { comparing = s; viewing = null; paintAll(); } }, '-', { label: 'Remove', icon: 'trash', danger: true, onClick: () => removeSnap(s) }]) },
      h('img', { src: s.url, alt: '' }), h('span', s.label), cmpB);
      return t;
    }));
  }
  function paintCompare() {
    if (!els) return; const on = !!comparing && !viewing;
    els.cmp.hidden = els.split.hidden = els.tagA.hidden = els.tagB.hidden = !on; if (!on) return;
    if (els.cmpImg.src !== comparing.url) els.cmpImg.src = comparing.url;
    els.cmp.style.clipPath = `inset(0 0 0 ${(splitAt * 100).toFixed(2)}%)`; els.split.style.left = (splitAt * 100).toFixed(2) + '%';
    els.tagB.textContent = 'Snapshot: ' + comparing.label;
  }

  /* ---------- Opening and closing ---------- */
  const unsub = bus.on('scene:changed', onSceneChanged);
  function open() {
    if (!E.doc) return;
    if (!win) build();
    if (!isOpen) { isOpen = true; win.hidden = false; rKey = renderKey(); place(); paintAll(); if (!raf) raf = requestAnimationFrame(loop); go(); }
    else restart();
  }
  function close() {
    isOpen = false; if (win) win.hidden = true; cancelAnimationFrame(raf); raf = 0; clearTimeout(restartTimer); clearTimeout(fastTimer);
    teardownTracer(); state = 'idle';
  }
  return {
    open, close, toggle: () => (isOpen ? close() : open()), render: () => open(),
    get isOpen() { return isOpen; },
    /** For tests and the AI helper: what the window is doing. */
    status: () => ({ open: isOpen, engine: S().engine, state: S().engine === 'fast' ? (fastBusy ? 'rendering' : fastBlob ? 'done' : 'idle') : state, samples: pt ? pt.samples : 0, target: S().samples, size: dims(), snapshots: snaps.length, error: errMsg || null }),
    snapshot, currentBlob, blob16,
    destroy() { close(); unsub?.(); snaps.forEach((s) => URL.revokeObjectURL(s.url)); if (fastURL) URL.revokeObjectURL(fastURL); win?.remove(); win = null; els = null; },
  };
}
