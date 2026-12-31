// Enterprise Character: make people, animals and fantasy characters with sliders. Start from a preset (or a
// description, or a random person), then shape the body and face, pick a hairstyle and its length, curl and
// color on a color wheel, paint the skin, add scars where you click, dress them, pose them, and send them
// to 3D or the game engine. Everything is built on this device; nothing is downloaded.
import { h, clear, injectCSS, debounce, isTyping, uid } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, ask, confirmDialog, toast, segmented, slider, select, toggle, tabs, section } from '../../core/ui.js';
import { JsonHistory } from '../../core/history.js';
import { platform } from '../../core/platform.js';
import { CSS } from './char-css.js';
import { HUMAN_TABS, HUMAN_DEFAULTS, fillHuman, humanShape, humanNeeds, humanParam, EXPRESSIONS } from './params.js';
import { HUMAN_PRESETS, PRESET_GROUPS, presetById, randomHuman, SCAR_SPOTS, spotLabel, FACE_KEYS } from './presets.js';
import { openColorWheel, closeColorWheel } from './colorwheel.js';
import { describeToParams, EXAMPLES } from './describe.js';
import { ANIMAL_TABS, ANIMAL_DEFAULTS, fillAnimal, animalShape, animalNeeds, animalParam, ANIMAL_PRESETS, randomAnimal, animalPresetById } from './animal-params.js';
import { describeAnimal, isAnimalText, ANIMAL_EXAMPLES } from './describe-animal.js';
import * as CAI from './char-ai.js';

const SCAR_KINDS = [['cut', 'Cut'], ['stitched', 'Stitched'], ['burn', 'Burn'], ['claw', 'Claw marks'], ['puncture', 'Puncture']];
const QUALITIES = [{ value: 0, label: 'Draft', title: 'Fastest: a lighter body for quick changes' }, { value: 1, label: 'Standard', title: 'Smooth body and face (the default)' }, { value: 2, label: 'High', title: 'Finest detail: slower to build, best for close-ups and export' }];
const safeName = (s) => String(s || 'Character').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Character';
const ftIn = (cm) => { const t = cm / 2.54; let ft = Math.floor(t / 12), inch = Math.round(t - ft * 12); if (inch === 12) { ft++; inch = 0; } return `${ft}′${inch}″`; };
const THUMBS_KEY = 'enterprise.character.thumbs.v1';
/** What differs between kinds of character: their settings, presets, how they are built and described. */
const KINDS = {
  human: { label: 'Human', icon: 'character', tabs: HUMAN_TABS, defaults: HUMAN_DEFAULTS, fill: fillHuman, shape: humanShape, needs: humanNeeds, param: humanParam, presets: HUMAN_PRESETS,
    random: (base, what) => randomHuman(base, what), describe: (t, base, o) => describeToParams(t, base, o), scarTab: 'skin', noRandom: ['top', 'bottom', 'shoes', 'horns', 'tail', 'beard'] },
  animal: { label: 'Animal', icon: 'paw-print', tabs: ANIMAL_TABS, defaults: ANIMAL_DEFAULTS, fill: fillAnimal, shape: animalShape, needs: animalNeeds, param: animalParam, presets: ANIMAL_PRESETS,
    random: (base, what) => randomAnimal(undefined, what, base), describe: (t, base, o) => ({ scars: [], ...describeAnimal(t, base, o) }), scarTab: 'coat', noRandom: ['feet', 'tail', 'horns', 'mane', 'pupil'] },
};
const kindOf = (c) => KINDS[c?.kind] || KINDS.human;
const ALL_PRESETS = [...HUMAN_PRESETS, ...ANIMAL_PRESETS];

export default async function create(ctx) {
  injectCSS('character', CSS);
  const { project, shell } = ctx;
  const blank = () => ({ v: 1, chars: [], current: null });
  let st = project.data('character', blank);
  let ch = null; // the open character
  let viewer = null, viewerMod = null, viewerFailed = false;
  let tab = 'body', search = '', selScar = null, placing = null;
  const controls = new Map(); // setting -> { set(value) } so undo and presets update the panel
  const dragging = new Set();

  const saveSoon = debounce(() => project.touch('character'), 1200);
  const touch = () => { if (ch) ch.updated = Date.now(); saveSoon(); };
  const history = new JsonHistory(() => (ch ? { name: ch.name, params: ch.params, scars: ch.scars } : null), (d) => restore(d), { limit: 200, onChange: () => updateUndo() });

  /* ---------------- building the body in a worker ---------------- */
  let worker = null, busy = false, pending = null, reqId = 0, shownKey = '', shownQ = -1, shownH = 0, body = null; const waiters = [];
  function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(new URL('./mesh-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = (e) => { busy = false; setStatus(''); toast('Couldn’t build the character: ' + (e.message || 'the builder stopped'), { kind: 'error' }); };
    return worker;
  }
  const fullQ = () => (ch?.quality ?? 1);
  /** Ask for a new body, hair or clothes. Requests made while one is running are merged into one. */
  function request(n) {
    if (!ch) return;
    const p = pending || { shape: false, hair: false, clothes: false, quality: shownQ >= 0 ? shownQ : fullQ(), hairQ: 1 };
    if (n.shape) { p.shape = true; p.quality = n.quality ?? fullQ(); }
    if (n.hair) { p.hair = true; p.hairQ = n.hairQ ?? 1; }
    if (n.clothes) p.clothes = true;
    pending = p; pump();
  }
  function pump() {
    if (busy || !pending || !ch) return;
    const job = pending; pending = null;
    const shape = kindOf(ch).shape(ch.params);
    const quality = job.shape ? job.quality : (shownQ >= 0 ? shownQ : fullQ());
    const key = JSON.stringify([ch.kind, quality, shape]);
    const mesh = job.shape || key !== shownKey;
    const want = { mesh, hair: mesh || job.hair, clothes: mesh || job.clothes };
    busy = true; const id = ++reqId; const charId = ch.id;
    setStatus(mesh ? (quality === 0 ? 'Shaping…' : quality === 2 ? 'Building fine detail…' : 'Refining…') : want.hair ? 'Growing hair…' : 'Dressing…');
    const w = ensureWorker();
    const onMsg = (e) => {
      if (e.data?.id !== id) return; w.removeEventListener('message', onMsg); busy = false;
      if (e.data.error) { setStatus(''); console.warn(e.data.error); toast('Couldn’t build the character. Try other settings.', { kind: 'error' }); }
      else if (ch && ch.id === charId) applyBuild(e.data, want, key, quality, job.hairQ);
      if (!pending) { setStatus(''); while (waiters.length) waiters.shift()(); }
      pump();
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ id, kind: ch.kind, params: ch.params, shape, quality, hairQuality: Math.min(quality, job.hairQ ?? 2), want });
  }
  /** Resolves true once the open character's body is on screen and nothing is still building (false after a wait). */
  async function ready(timeout = 90000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { if (ch && viewer?.hasBody && viewer.state.charId === ch.id && !busy && !pending && !ch.pendingScars) return true; if (viewerFailed) return false; await new Promise((r) => setTimeout(r, 150)); }
    return false;
  }
  /** Resolves when the character on screen is up to date. */
  const settled = () => new Promise((res) => { if (!busy && !pending) res(); else waiters.push(res); });
  function applyBuild(msg, want, key, quality, hairQ) {
    if (!ensureViewer()) return;
    const first = !viewer.hasBody || viewer.state.charId !== ch.id;
    if (want.mesh) {
      viewer.setQuality(quality); viewer.setBody(msg); viewer.state.charId = ch.id;
      shownKey = key; shownQ = quality; body = { marks: msg.marks, bones: msg.bones };
      viewer.paintSkin(ch.params, ch.scars); viewer.paintClothes(ch.params); viewer.colorHair(ch.params); viewer.setEyes(ch.params);
      const H = msg.marks.H; if (first || Math.abs(H - shownH) / Math.max(0.1, shownH) > 0.12) viewer.frame(view === 'face' ? 'face' : 'body'); shownH = H;
      if (ch.pendingScars?.length) placePresetScars();
      viewer.setPose(ch.pose || 'stand');
      if (quality >= 1) thumbSoon();
    } else {
      if (msg.marks) body.marks = msg.marks;
      if (want.hair && msg.fur) viewer.setFur(msg.fur);
      else if (want.hair) viewer.setHair(msg.hair);
      if (want.clothes && ch.kind === 'human') viewer.setClothes(msg.clothes);
      if (want.hair && msg.marks) viewer.paintSkin(ch.params, ch.scars); // the hairline may have moved
      if (hairQ >= 1 && quality >= 1) thumbSoon();
    }
  }
  /** Redraws the painted parts right away (no new body needed). */
  const paintQueue = new Set(); let paintRaf = 0;
  function paintSoon(what) {
    paintQueue.add(what); if (paintRaf) return;
    paintRaf = requestAnimationFrame(() => {
      paintRaf = 0; if (!viewer?.hasBody || !ch) { paintQueue.clear(); return; }
      if (paintQueue.has('skin')) viewer.paintSkin(ch.params, ch.scars);
      if (paintQueue.has('cloth')) viewer.paintClothes(ch.params);
      if (paintQueue.has('hair')) viewer.colorHair(ch.params);
      if (paintQueue.has('eyes')) viewer.setEyes(ch.params);
      paintQueue.clear();
    });
  }
  /** After settings change: rebuild what they need. drag: still dragging a slider (a quick draft is enough). */
  function changed(keys, drag = false) {
    if (!ch || !keys.length) return;
    const n = kindOf(ch).needs(keys);
    if (n.shape) request({ shape: true, quality: drag ? 0 : fullQ() });
    else {
      if (n.hair || n.clothes) request({ hair: n.hair, hairQ: drag ? 0 : 1, clothes: n.clothes });
      if (n.skin) paintSoon('skin'); if (n.cloth) paintSoon('cloth'); if (n.hairColor) paintSoon('hair'); if (n.eyes) paintSoon('eyes');
    }
    touch();
  }

  /* ---------------- the 3D view ---------------- */
  const statusEl = h('div.char-status', h('span.char-spin'), h('span'));
  function setStatus(text) { statusEl.lastChild.textContent = text; statusEl.classList.toggle('on', !!text); }
  const host = h('div.char-host');
  const failEl = h('div.char-fail', h('div', icon('box', 30), h('p', 'This device couldn’t start 3D drawing (WebGL), so the character can’t be shown here.'), h('p', { style: { opacity: 0.7 } }, 'Your settings are still saved.')));
  const hint = h('div.char-hint', h('span', 'Click on the body to place the scar.'), button({ label: 'Cancel', size: 'sm', onClick: () => stopPlacing() }));
  let view = 'body';
  const viewBtns = h('div.char-views',
    h('button', { type: 'button', title: 'Whole body', 'aria-label': 'Whole body', onclick: () => setView('body') }, icon('person-standing', 18)),
    h('button', { type: 'button', title: 'Face close-up', 'aria-label': 'Face close-up', onclick: () => setView('face') }, icon('scan-face', 18)),
    h('button', { type: 'button', title: 'Turn around slowly', 'aria-label': 'Turn around slowly', onclick: () => { if (!viewer) return; viewer.state.turntable = !viewer.state.turntable; viewer.setTurntable(viewer.state.turntable); updateViewBtns(); } }, icon('rotate-3d', 18)));
  function updateViewBtns() { const [b, f, t] = viewBtns.children; b.classList.toggle('on', view === 'body'); f.classList.toggle('on', view === 'face'); t.classList.toggle('on', !!viewer?.state.turntable); }
  function setView(v) { view = v; viewer?.frame(v); updateViewBtns(); }
  const center = h('div.char-center', host, statusEl, hint, viewBtns, failEl);
  async function loadViewer() { viewerMod ||= await import('./viewer.js'); return viewerMod; }
  function ensureViewer() {
    if (viewer) return viewer; if (viewerFailed || !viewerMod) return null;
    try {
      viewer = viewerMod.createViewer(host, { onContextLost: () => toast('3D drawing was interrupted. Switch apps and back to restart it.', { kind: 'error' }) });
      viewer.setLighting(ch?.light || 'studio');
      host.addEventListener('pointerdown', onPointerDown); host.addEventListener('pointerup', onPointerUp);
      updateViewBtns();
    } catch (err) { console.warn(err); viewerFailed = true; failEl.classList.add('on'); return null; }
    return viewer;
  }

  /* ---------------- layout ---------------- */
  const el = h('div.char');
  const start = h('div.chars'); const work = h('div.char-work', { style: { display: 'none' } });
  const bar = h('div.char-bar'); const main = h('div.char-main');
  const panel = h('div.char-panel');
  const searchIn = h('input', { placeholder: 'Find a slider (nose, height, hair…)', spellcheck: false, 'aria-label': 'Find a slider' });
  searchIn.addEventListener('input', () => { search = searchIn.value.trim().toLowerCase(); renderPanel(); });
  searchIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { searchIn.value = ''; search = ''; renderPanel(); searchIn.blur(); } });
  const tabsEl = h('div.char-tabs');
  const left = h('div.char-left', { dataset: { drawer: 'left', drawerLabel: 'Sliders', drawerIcon: 'sliders-horizontal' } }, tabsEl, h('label.char-search', icon('search', 14), searchIn), panel);
  const right = h('div.char-right', { dataset: { drawer: 'right', drawerLabel: 'Characters', drawerIcon: 'users' } });
  main.append(left, center, right); work.append(bar, main); el.append(start, work);

  const titleIn = h('input.char-title', { spellcheck: false, title: 'Character name (click to rename)', 'aria-label': 'Character name' });
  titleIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleIn.value = ch?.name || ''; titleIn.blur(); } });
  titleIn.addEventListener('change', () => { const v = titleIn.value.trim().slice(0, 80); if (ch && v && v !== ch.name) { history.checkpoint('Rename'); ch.name = v; touch(); renderRight(); } else titleIn.value = ch?.name || ''; });
  const kindChip = h('span.char-kind');
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => history.undo()), redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo());
  const randBtn = button({ icon: 'dices', label: 'Random', size: 'sm', title: 'Make a random person, face or colors', onClick: () => dropdown(randBtn, randomMenu(), { minWidth: 230 }) });
  const picBtn = iconBtn('camera', 'Save a picture of the character', () => savePicture());
  const aiBtn = button({ icon: 'sparkles', label: 'AI', size: 'sm', onClick: () => dropdown(aiBtn, aiMenu(), { minWidth: 280 }) });
  const exportBtn = button({ icon: 'download', label: 'Export', size: 'sm', onClick: () => dropdown(exportBtn, exportMenu(), { minWidth: 270, alignRight: true }) });
  const leftBtn = iconBtn('panel-left', 'Sliders panel', () => togglePanel('left')), rightBtn = iconBtn('panel-right', 'Characters and pose panel', () => togglePanel('right'));
  bar.append(iconBtn('layout-grid', 'All characters and presets', () => showStart()), titleIn, kindChip, undoBtn, redoBtn, randBtn, h('span.spacer'), picBtn, aiBtn, exportBtn, leftBtn, rightBtn);
  function togglePanel(which) { const k = `enterprise.character.${which}`; localStorage.setItem(k, localStorage.getItem(k) === 'off' ? 'on' : 'off'); applyPanels(); }
  function applyPanels() {
    left.classList.toggle('off', localStorage.getItem('enterprise.character.left') === 'off'); right.classList.toggle('off', localStorage.getItem('enterprise.character.right') === 'off');
    leftBtn.classList.toggle('active', !left.classList.contains('off')); rightBtn.classList.toggle('active', !right.classList.contains('off'));
  }
  applyPanels();
  function updateUndo() { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; }

  /* ---------------- the sliders panel ---------------- */
  const tabList = () => kindOf(ch).tabs;
  function renderTabs() {
    clear(tabsEl).appendChild(tabs({ cls: 'char-tabs-in', value: tab, items: tabList().map((t) => ({ value: t.id, label: t.label, icon: t.icon })), onChange: (v) => { tab = v; search = ''; searchIn.value = ''; renderPanel(); panel.scrollTop = 0; } }));
  }
  function renderPanel() {
    controls.clear(); clear(panel); if (!ch) return;
    if (search) {
      let any = false;
      for (const t of tabList()) for (const s of t.sections) {
        const ps = s.params.filter((q) => q.label.toLowerCase().includes(search) || s.label.toLowerCase().includes(search) || t.label.toLowerCase().includes(search) || q.k.toLowerCase().includes(search));
        if (!ps.length) continue; any = true;
        panel.appendChild(section(`${t.label}: ${s.label}`, ps.map(control)));
      }
      if (!any) panel.appendChild(h('div.char-none', { style: { padding: '14px' } }, 'No slider matches that.'));
      return;
    }
    const t = tabList().find((x) => x.id === tab) || tabList()[0]; tab = t.id;
    for (const s of t.sections) {
      const body = [];
      if (s.expression) body.push(expressionRow());
      body.push(...s.params.map(control));
      const acts = [iconBtn('dices', `Random ${s.label.toLowerCase()}`, () => randomSection(s)), iconBtn('rotate-ccw', `Reset ${s.label.toLowerCase()}`, () => resetSection(s))];
      panel.appendChild(section(s.label, body, { actions: h('div.char-sec-act', acts) }));
    }
    if (t.id === kindOf(ch).scarTab) panel.appendChild(scarSection());
  }
  /** One control for one setting: a slider, a color, or a set of choices. */
  function control(q) {
    const v = ch.params[q.k];
    if (q.type === 'num') {
      const fmt = q.height ? (x) => `${x} cm · ${ftIn(x)}` : (x) => `${x}${q.unit || ''}`;
      const s = slider({ label: q.label, min: q.min, max: q.max, step: q.step || 1, value: v, reset: q.def, format: fmt, onInput: (x) => setParam(q.k, x, true), onChange: (x) => setParam(q.k, x, false) });
      controls.set(q.k, { set: (x) => s.set(x) });
      return h('div.char-row', s.el, q.ends ? h('div.char-ends', h('span', q.ends[0]), h('span', q.ends[1])) : null);
    }
    if (q.type === 'color') {
      const sw = h('button.char-sw', { type: 'button', title: `${q.label}: click for the color wheel`, 'aria-label': `${q.label} color` });
      const quick = h('div.char-quick');
      const paintSw = (x) => {
        const empty = !x; sw.classList.toggle('empty', empty); sw.style.background = empty ? '' : x;
        sw.title = empty ? `${q.label}: ${q.matchHair ? 'same as the hair' : q.auto || 'automatic'} (click to choose)` : `${q.label}: ${x}`;
        for (const b of quick.children) b.classList.toggle('on', b._hex === x);
      };
      for (const s of (q.swatches || []).slice(0, q.skin ? 12 : 7)) { const c = Array.isArray(s) ? s[0] : s; const b = h('button', { type: 'button', title: Array.isArray(s) ? s[1] : c, 'aria-label': Array.isArray(s) ? s[1] : c, style: { background: c }, onclick: () => setParam(q.k, c, false) }); b._hex = c; quick.appendChild(b); }
      sw.addEventListener('click', () => {
        const cur = ch.params[q.k] || (q.matchHair ? ch.params.hairColor : '#9a4a4a');
        openColorWheel(sw, { value: cur, swatches: q.swatches || [], title: q.label, onInput: (x) => setParam(q.k, x, true), onChange: (x) => setParam(q.k, x, false),
          empty: q.matchHair ? { label: 'Same as the hair', active: !ch.params[q.k], onPick: () => setParam(q.k, '', false) } : q.auto ? { label: q.auto, active: !ch.params[q.k], onPick: () => setParam(q.k, '', false) } : null });
      });
      paintSw(v); controls.set(q.k, { set: paintSw });
      return h('div.char-color', h('span', q.label), quick, sw);
    }
    // choices
    const chips = h('div.char-chips', { role: 'radiogroup', 'aria-label': q.label });
    for (const [id, label] of q.options) chips.appendChild(Object.assign(h('button.char-chip', { type: 'button', role: 'radio', onclick: () => setParam(q.k, id, false) }, label), { _v: id }));
    const mark = (x) => { for (const b of chips.children) { const on = b._v === x; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); } };
    mark(v); controls.set(q.k, { set: mark });
    return h('div.char-row', h('span.char-lbl', q.label), chips);
  }
  function expressionRow() {
    const row = h('div.char-chips');
    for (const [id, ex] of Object.entries(EXPRESSIONS)) row.appendChild(h('button.char-chip', { type: 'button', onclick: () => setMany({ smile: ex.smile, browsUp: ex.browsUp, browsDown: ex.browsDown, squint: ex.squint, mouthOpen: ex.mouthOpen, eyeOpen: ex.eyeOpen }, `Expression: ${ex.label}`) }, ex.label));
    return row;
  }
  function refreshControls() { for (const [k, c] of controls) c.set(ch.params[k]); }

  /* ---------------- changing settings ---------------- */
  function setParam(k, v, drag) {
    if (!ch) return; const q = kindOf(ch).param(k); if (!q) return;
    if (q.type === 'num') v = Math.max(q.min, Math.min(q.max, Math.round(+v / (q.step || 1)) * (q.step || 1)));
    if (!dragging.has(k)) { history.checkpoint(q.label); if (drag) dragging.add(k); }
    if (!drag) dragging.delete(k);
    const was = ch.params[k]; ch.params[k] = v;
    if (q.type !== 'num') controls.get(k)?.set(v);
    if (was !== v || !drag) changed([k], drag);
  }
  /** Several settings at once, as one undo step. */
  function setMany(obj, label = 'Change') {
    if (!ch) return; history.checkpoint(label, { merge: false });
    const next = kindOf(ch).fill({ ...ch.params, ...obj }); const keys = Object.keys(next).filter((k) => next[k] !== ch.params[k]);
    ch.params = next; refreshControls(); changed(keys); return keys.length;
  }
  function resetSection(s) { const o = {}; for (const q of s.params) o[q.k] = q.def; setMany(o, `Reset ${s.label.toLowerCase()}`); }
  function randomSection(s) {
    const o = {};
    for (const q of s.params) {
      if (q.type === 'num') { const span = q.max - q.min; const c = q.min < 0 ? 0 : q.def; o[q.k] = Math.round(Math.max(q.min, Math.min(q.max, c + (Math.random() + Math.random() - 1) * span * 0.35))); }
      else if (q.type === 'enum' && !kindOf(ch).noRandom.includes(q.k)) o[q.k] = q.options[Math.floor(Math.random() * q.options.length)][0];
      else if (q.type === 'color' && q.swatches?.length) { const s2 = q.swatches[Math.floor(Math.random() * q.swatches.length)]; o[q.k] = Array.isArray(s2) ? s2[0] : s2; }
    }
    setMany(o, `Random ${s.label.toLowerCase()}`);
  }
  function restore(d) {
    if (!ch || !d) return;
    const prev = ch.params; ch.name = d.name; ch.params = kindOf(ch).fill(d.params); ch.scars = Array.isArray(d.scars) ? d.scars : [];
    titleIn.value = ch.name; refreshControls(); renderPanelIfScars();
    const keys = Object.keys(ch.params).filter((k) => prev[k] !== ch.params[k]);
    changed(keys); paintSoon('skin'); touch(); renderRight();
  }
  const renderPanelIfScars = () => { if (tab === kindOf(ch).scarTab && !search) renderPanel(); };

  /* ---------------- scars ---------------- */
  function scarSection() {
    const list = h('div.char-scars');
    const placeBtn = button({ icon: 'plus', label: 'Click to place', size: 'sm', title: 'Then click anywhere on the body', onClick: () => startPlacing() });
    const spotBtn = button({ icon: 'map-pin', label: 'Add on…', size: 'sm', onClick: () => dropdown(spotBtn, SCAR_SPOTS.map(([id, label]) => ({ label, onClick: () => addScarAt(id) })), { minWidth: 240 }) });
    if (!ch.scars.length) list.appendChild(h('div.char-none', ch.kind === 'human' ? 'No scars yet. Click to place one on the body, or pick a spot.' : 'No scars yet. Click to place one on the body (the fur parts over it).'));
    ch.scars.forEach((s, i) => list.appendChild(scarRow(s, i)));
    return section('Scars', [h('div.char-chips', placeBtn, ch.kind === 'human' ? spotBtn : null), list], { actions: ch.scars.length ? h('div.char-sec-act', iconBtn('trash-2', 'Remove all scars', () => { history.checkpoint('Remove scars', { merge: false }); ch.scars = []; selScar = null; paintSoon('skin'); touch(); renderPanel(); })) : null });
  }
  function scarRow(s, i) {
    const on = selScar === s.id;
    const headEl = h('div.char-scar-head', { onclick: () => { selScar = on ? null : s.id; renderPanel(); } },
      icon('scar', 15), h('b', `${SCAR_KINDS.find((k) => k[0] === s.type)?.[1] || 'Scar'} `, h('small', s.spot ? spotLabel(s.spot) : `#${i + 1}`)),
      iconBtn('crosshair', 'Move it: click a new spot', () => startPlacing(s.id)), iconBtn('trash-2', 'Remove this scar', () => { history.checkpoint('Remove a scar', { merge: false }); ch.scars = ch.scars.filter((x) => x.id !== s.id); paintSoon('skin'); touch(); renderPanel(); }));
    const row = h('div.char-scar', { class: on ? 'on' : '' }, headEl);
    if (on) {
      const sl = (k, label, min, max, unit = '', ends) => {
        const c = slider({ label, min, max, value: s[k], unit, onInput: (x) => editScar(s, k, x, true), onChange: (x) => editScar(s, k, x, false) });
        return h('div.char-row', c.el, ends ? h('div.char-ends', h('span', ends[0]), h('span', ends[1])) : null);
      };
      const kinds = h('div.char-chips'); for (const [id, label] of SCAR_KINDS) kinds.appendChild(h('button.char-chip', { type: 'button', class: s.type === id ? 'on' : '', onclick: () => { editScar(s, 'type', id, false); renderPanel(); } }, label));
      row.appendChild(h('div.char-scar-body', kinds, sl('length', 'Length', 1, 30, ' cm'), sl('width', 'Width', 10, 100), sl('angle', 'Angle', -90, 90, '°'), sl('age', 'Age', 0, 100, '', ['Fresh', 'Old, faded']), sl('depth', 'Raised', 0, 100, '', ['Flat', 'Raised'])));
    }
    return row;
  }
  function editScar(s, k, v, drag) { const key = 'scar:' + s.id + k; if (!dragging.has(key)) { history.checkpoint('Change a scar'); if (drag) dragging.add(key); } if (!drag) dragging.delete(key); s[k] = v; paintSoon('skin'); touch(); }
  const newScar = (hit, extra = {}) => ({ id: uid('sc'), type: 'cut', p: hit.p, n: hit.n, t: hit.t, length: 6, width: 40, angle: 0, age: 60, depth: 40, ...extra });
  function startPlacing(moveId = null) {
    if (!viewer?.hasBody) { toast('Wait a moment for the character to appear.'); return; }
    placing = { moveId }; center.classList.add('placing'); hint.firstChild.textContent = moveId ? 'Click a new spot for the scar.' : 'Click on the body to place the scar.';
  }
  function stopPlacing() { placing = null; center.classList.remove('placing'); }
  let downAt = null;
  function onPointerDown(e) { downAt = placing ? [e.clientX, e.clientY] : null; }
  function onPointerUp(e) {
    if (!placing || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const hit = viewer.pick(e.clientX, e.clientY); if (!hit) { toast('That missed the body. Click on the skin.'); return; }
    if (placing.moveId) { const s = ch.scars.find((x) => x.id === placing.moveId); if (s) { history.checkpoint('Move a scar', { merge: false }); Object.assign(s, { p: hit.p, n: hit.n, t: hit.t, spot: '' }); } }
    else { if (ch.scars.length >= 16) { toast('A character can have up to 16 scars.'); stopPlacing(); return; } history.checkpoint('Add a scar', { merge: false }); const s = newScar(hit); ch.scars.push(s); selScar = s.id; }
    stopPlacing(); paintSoon('skin'); touch(); tab = kindOf(ch).scarTab; renderTabs(); renderPanel();
  }
  /** Finds the skin at a named spot (forehead, left cheek…) on the body as built. */
  function spotHit(id) {
    if (!viewer?.hasBody || !body || ch?.kind !== 'human') return null;
    const spec = SCAR_SPOTS.find((s) => s[0] === id); if (!spec) return null;
    const J = (name) => body.bones.find((b) => b.name === name)?.pos || [0, 0, 0];
    const s = spec[2](body.marks, J); return viewer.surfaceAt(s.at, s.n, s.dir) && { ...viewer.surfaceAt(s.at, s.n, s.dir), length: s.length };
  }
  function addScarAt(id, extra = {}, lengthScale = 1) {
    const hit = spotHit(id); if (!hit) { toast('Wait a moment for the character to appear.'); return null; }
    if (ch.scars.length >= 16) { toast('A character can have up to 16 scars.'); return null; }
    history.checkpoint('Add a scar', { merge: false });
    const length = Math.max(1, Math.min(30, Math.round((extra.length ?? hit.length ?? 6) * lengthScale)));
    const s = newScar(hit, { spot: id, ...extra, length }); ch.scars.push(s); selScar = s.id;
    paintSoon('skin'); touch(); if (tab !== kindOf(ch).scarTab) { tab = kindOf(ch).scarTab; renderTabs(); } renderPanel(); return s;
  }
  function placePresetScars() {
    const list = ch.pendingScars || []; delete ch.pendingScars;
    for (const ps of list) {
      if (ch.scars.length >= 16) break; const hit = spotHit(ps.at); if (!hit) continue;
      const length = Math.max(1, Math.min(30, Math.round((ps.length ?? hit.length ?? 6) * (ps.lengthScale ?? 1))));
      ch.scars.push(newScar(hit, { spot: ps.at, type: ps.type || 'cut', length, age: ps.age ?? 60, depth: ps.depth ?? 40, angle: ps.angle ?? 0 }));
    }
    paintSoon('skin'); touch(); renderPanelIfScars();
  }

  /* ---------------- the right panel: look and characters ---------------- */
  function renderRight() {
    clear(right); if (!ch) return;
    const poseList = posesFor(ch);
    if (!poseList.some(([v]) => v === ch.pose)) ch.pose = 'stand';
    const poseSel = select({ value: ch.pose || 'stand', options: poseList.map(([value, label]) => ({ value, label })), onChange: (v) => { ch.pose = v; viewer?.setPose(v); touch(); } });
    const lightSel = select({ value: ch.light || 'studio', options: (viewerMod?.LIGHTS || [['studio', 'Studio']]).map(([value, label]) => ({ value, label })), onChange: (v) => { ch.light = v; viewer?.setLighting(v); touch(); } });
    const qual = segmented({ value: fullQ(), options: QUALITIES, onChange: (v) => { ch.quality = v; touch(); request({ shape: true, quality: v }); } });
    right.append(section('Pose and look', [h('label.char-field', h('span', 'Pose'), poseSel), h('label.char-field', h('span', 'Lighting'), lightSel), h('div.char-field', h('span', 'Detail'), qual)]));
    const list = h('div.char-list');
    for (const c of st.chars) {
      const b = h('button.char-item', { type: 'button', class: c.id === ch.id ? 'on' : '', onclick: () => { if (c.id !== ch.id) openChar(c.id); } },
        c.thumb ? h('img', { src: c.thumb, alt: '' }) : h('span.char-ph', icon(kindOf(c).icon, 18)), h('span', c.name));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); dropdown(b, charMenu(c), { minWidth: 200 }); });
      list.appendChild(b);
    }
    right.append(section('Characters', [list, button({ icon: 'plus', label: 'New character', size: 'sm', onClick: () => showStart() })], {
      actions: h('div.char-sec-act', iconBtn('copy', 'Duplicate this character', () => duplicate(ch)), iconBtn('trash-2', 'Delete this character', () => deleteChar(ch))) }));
  }
  function posesFor(c) { return (c?.kind === 'animal' ? viewerMod?.ANIMAL_POSES : viewerMod?.VIEW_POSES) || [['stand', 'Stand']]; }
  const charMenu = (c) => [{ label: 'Open', icon: 'pencil', onClick: () => openChar(c.id) }, { label: 'Rename…', icon: 'type', onClick: () => renameChar(c) }, { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(c) }, '-', { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deleteChar(c) }];

  /* ---------------- characters: make, open, copy, delete ---------------- */
  function newChar({ name, params = {}, scars = null, pendingScars = null, kind = 'human' } = {}) {
    if (!KINDS[kind]) kind = 'human';
    const c = { id: uid('chr'), name: name || (kind === 'animal' ? 'Animal' : 'Character'), kind, params: KINDS[kind].fill(params), scars: scars || [], pose: 'stand', light: 'studio', quality: 1, thumb: '', created: Date.now(), updated: Date.now() };
    if (pendingScars?.length) c.pendingScars = pendingScars;
    st.chars.unshift(c); project.touch('character'); return c;
  }
  function fromPreset(p, name) { const c = newChar({ name: name || p.label, params: p.params, pendingScars: p.scars, kind: p.kind || 'human' }); openChar(c.id); return c; }
  async function openChar(id) {
    const c = st.chars.find((x) => x.id === id); if (!c) return;
    if (!KINDS[c.kind]) c.kind = 'human'; c.params = KINDS[c.kind].fill(c.params); c.scars ||= [];
    ch = c; st.current = c.id; history.clear(); selScar = null; stopPlacing(); closeColorWheel();
    start.style.display = 'none'; work.style.display = ''; titleIn.value = c.name; kindChip.textContent = kindOf(c).label;
    if (!kindOf(c).tabs.some((t) => t.id === tab)) tab = kindOf(c).tabs[0].id;
    renderTabs(); renderPanel(); updateUndo();
    try { await loadViewer(); } catch (err) { console.warn(err); viewerFailed = true; failEl.classList.add('on'); }
    renderRight();
    if (ensureViewer()) { viewer.setLighting(c.light || 'studio'); shownKey = ''; shownQ = -1; request({ shape: true, quality: 0 }); request({ shape: true, quality: fullQ() }); }
    saveSoon();
  }
  async function renameChar(c) { const v = await ask({ title: 'Rename the character', value: c.name, okLabel: 'Rename' }); if (!v?.trim()) return; c.name = v.trim().slice(0, 80); if (c === ch) titleIn.value = c.name; touch(); renderRight(); }
  function duplicate(c) {
    const d = JSON.parse(JSON.stringify(c)); d.id = uid('chr'); d.name = `${c.name} (copy)`; d.created = d.updated = Date.now();
    st.chars.splice(st.chars.indexOf(c) + 1, 0, d); project.touch('character'); openChar(d.id); toast('Made a copy.');
  }
  async function deleteChar(c) {
    if (!await confirmDialog({ title: `Delete “${c.name}”?`, message: 'The character is removed from this project.', okLabel: 'Delete', danger: true })) return;
    st.chars = st.chars.filter((x) => x.id !== c.id); project.touch('character');
    if (ch?.id === c.id) { ch = null; if (st.chars[0]) openChar(st.chars[0].id); else showStart(); } else if (start.style.display !== 'none') drawStart(); else renderRight();
  }
  const thumbSoon = debounce(async () => {
    if (!viewer?.hasBody || !ch || busy || pending) return;
    try { ch.thumb = viewer.thumbnail(120, 150); saveSoon(); if (right.isConnected) renderRight(); } catch { /* a picture is a nicety */ }
  }, 1500);

  /* ---------------- start screen ---------------- */
  function showStart() { closeColorWheel(); stopPlacing(); work.style.display = 'none'; start.style.display = ''; drawStart(); }
  function drawStart() {
    const askIn = h('input', { placeholder: 'Describe a character: “old fisherman with a gray beard”, “fluffy orange cat with green eyes”…', spellcheck: false, 'aria-label': 'Describe a character' });
    const go = () => { const t = askIn.value.trim(); if (t) fromText(t); };
    askIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    const card = (label, sub, thumb, onClick, extra, kind) => h('button.chars-card', { type: 'button', onclick: onClick, title: label },
      h('div.chars-thumb', thumb ? h('img', { src: thumb, alt: '' }) : icon(KINDS[kind]?.icon || 'character', 34)), h('div.chars-name', label, sub ? h('small', sub) : null), extra || null);
    const thumbs = readThumbs();
    const inner = h('div.chars-in',
      h('div.chars-hero', h('div.chars-logo', icon('character', 28)), h('div', h('h1', 'Enterprise Character'), h('p', 'Make people, animals and fantasy characters with sliders. Everything stays adjustable.'))),
      h('label.chars-ask', icon('wand-sparkles', 18), askIn, button({ label: 'Make', variant: 'primary', size: 'sm', onClick: go })),
      h('div.chars-chips', [...EXAMPLES.slice(0, 4), ...ANIMAL_EXAMPLES.slice(0, 2)].map((x) => h('button.chars-chip', { type: 'button', onclick: () => fromText(x) }, x))));
    if (st.chars.length) {
      const grid = h('div.chars-grid');
      for (const c of st.chars) grid.appendChild(card(c.name, new Date(c.updated || c.created).toLocaleDateString(), c.thumb, () => openChar(c.id),
        h('span.chars-del', { onclick: (e) => { e.stopPropagation(); deleteChar(c); } }, iconBtn('trash-2', 'Delete', () => {})), c.kind));
      inner.appendChild(h('div.chars-sec', h('h2', icon('users', 16), 'Your characters'), grid));
    }
    const quick = h('div.chars-grid',
      card('Start from scratch', 'An average adult', null, () => fromPreset({ label: 'Character', params: {} })),
      card('Random person', 'Roll the dice', null, () => { const c = newChar({ name: 'Random person', params: randomHuman(HUMAN_DEFAULTS, 'all') }); openChar(c.id); }),
      card('Random animal', 'A dog, a cat, a horse…', null, () => { const c = newChar({ name: 'Random animal', params: randomAnimal(undefined, 'all'), kind: 'animal' }); openChar(c.id); }));
    quick.children[1].querySelector('.chars-thumb').replaceChildren(icon('dices', 34)); quick.children[2].querySelector('.chars-thumb').replaceChildren(icon('paw-print', 34));
    inner.appendChild(h('div.chars-sec', h('h2', icon('plus', 16), 'New character'), quick));
    for (const [gid, glabel] of PRESET_GROUPS) {
      const list = ALL_PRESETS.filter((p) => p.group === gid); if (!list.length) continue;
      const grid = h('div.chars-grid'); for (const p of list) grid.appendChild(card(p.label, null, thumbs[p.id], () => fromPreset(p), null, p.kind));
      inner.appendChild(h('div.chars-sec', h('h2', glabel), grid));
    }
    clear(start).appendChild(inner);
    makeThumbs();
  }
  /** A new character from words (and optionally a preset to start from). */
  function fromText(text, presetId = null, name = null) {
    const apr = presetId ? animalPresetById(presetId) : null;
    if (apr || (!presetId && isAnimalText(text))) {
      const r = apr ? describeAnimal(text, fillAnimal(apr.params), { edit: true }) : describeAnimal(text, ANIMAL_DEFAULTS);
      const c = newChar({ name: name || (apr ? apr.label : r.name) || 'Animal', params: r.params, kind: 'animal' }); openChar(c.id);
      if (r.unknown?.length) toast(`Made “${c.name}”. Not understood: ${r.unknown.slice(0, 4).join(', ')}`, { ms: 5000 });
      return { name: c.name, understood: r.understood, unknown: r.unknown };
    }
    const pr = presetId ? presetById(presetId) : null;
    const r = pr ? describeToParams(text, fillHuman(pr.params), { edit: true }) : describeToParams(text, HUMAN_DEFAULTS);
    const c = newChar({ name: name || (pr ? pr.label : r.name) || 'Character', params: r.params, pendingScars: [...(pr?.scars || []), ...r.scars] }); openChar(c.id);
    if (r.unknown?.length) toast(`Made “${c.name}”. Not understood: ${r.unknown.slice(0, 4).join(', ')}`, { ms: 5000 });
    return { name: c.name, understood: r.understood, unknown: r.unknown };
  }
  function readThumbs() { try { return JSON.parse(localStorage.getItem(THUMBS_KEY) || '{}') || {}; } catch { return {}; } }
  /** Pictures for the presets: made once on this device in the background and kept. */
  let thumbRun = null;
  async function makeThumbs() {
    if (thumbRun) return; const have = readThumbs(); const todo = ALL_PRESETS.filter((p) => !have[p.id]); if (!todo.length) return;
    thumbRun = (async () => {
      let tv = null, tw = null, hostT = null;
      try {
        await loadViewer();
        hostT = h('div', { style: { position: 'fixed', left: '-10000px', top: '0', width: '240px', height: '300px' } }); document.body.appendChild(hostT);
        tv = viewerMod.createViewer(hostT, { small: true }); tw = new Worker(new URL('./mesh-worker.js', import.meta.url), { type: 'module' });
        for (const p of todo) {
          if (start.style.display === 'none' || !el.isConnected) break;
          const K = KINDS[p.kind] || KINDS.human; const params = K.fill(p.params);
          const msg = await new Promise((res) => { tw.onmessage = (e) => res(e.data); tw.postMessage({ id: 1, kind: p.kind || 'human', params, shape: K.shape(params), quality: 0, hairQuality: 0, want: { mesh: true, hair: true, clothes: true } }); });
          if (msg.error) continue;
          tv.setQuality(0); tv.setBody(msg); tv.paintSkin(params, []); tv.paintClothes(params); tv.colorHair(params); tv.setEyes(params); tv.setPose('stand'); tv.frame('body', true);
          const url = tv.thumbnail(192, 240); const all = readThumbs(); all[p.id] = url;
          try { localStorage.setItem(THUMBS_KEY, JSON.stringify(all)); } catch { break; }
          const img = [...start.querySelectorAll('.chars-card')].find((b) => b.title === p.label)?.querySelector('.chars-thumb');
          if (img) img.replaceChildren(h('img', { src: url, alt: '' }));
          await new Promise((r) => setTimeout(r, 30));
        }
      } catch (err) { console.warn('preset pictures', err); }
      finally { tw?.terminate(); tv?.dispose(); hostT?.remove(); thumbRun = null; }
    })();
  }

  /* ---------------- random, pictures, export ---------------- */
  function randomMenu() {
    if (ch?.kind === 'animal') return [
      { label: 'Random animal', icon: 'dices', onClick: () => { setMany(randomAnimal(undefined, 'all'), 'Random animal'); ch.scars = []; renderPanelIfScars(); } },
      { label: 'Random face', icon: 'smile', onClick: () => setMany(randomAnimal(undefined, 'face', ch.params), 'Random face') },
      { label: 'Random coat colors', icon: 'palette', onClick: () => setMany(randomAnimal(undefined, 'colors', ch.params), 'Random colors') },
      '-', { label: 'Reset every slider', icon: 'rotate-ccw', onClick: () => setMany(ANIMAL_DEFAULTS, 'Reset everything') },
    ];
    return [
      { label: 'Random person', icon: 'dices', onClick: () => { setMany(randomHuman(ch.params, 'all'), 'Random person'); ch.scars = []; renderPanelIfScars(); } },
      { label: 'Random face', icon: 'smile', onClick: () => setMany(randomHuman(ch.params, 'face'), 'Random face') },
      { label: 'Random colors', icon: 'palette', onClick: () => setMany(randomHuman(ch.params, 'colors'), 'Random colors') },
      '-', { label: 'Reset every slider', icon: 'rotate-ccw', onClick: () => setMany(HUMAN_DEFAULTS, 'Reset everything') },
    ];
  }
  async function picture(w = 1600, hh = 2000) { if (!viewer?.hasBody) throw new Error('The character isn’t ready yet.'); await settled(); return viewer.snapshot(w, hh, null); }
  async function savePicture() {
    try { await platform.download(await picture(), `${safeName(ch.name)}.png`); }
    catch (err) { toast(err.message, { kind: 'error' }); }
  }
  async function glb(opts = {}) {
    if (!viewer?.hasBody) throw new Error('The character isn’t ready yet.');
    await settled(); const { exportCharacterGLB } = await import('./export.js');
    return exportCharacterGLB(viewer, { name: ch.name, ...opts });
  }
  async function saveGLB() {
    setStatus('Preparing the model…');
    try { await platform.download(await glb(), `${safeName(ch.name)}.glb`, { filters: [{ name: '3D model', extensions: ['glb'] }] }); }
    catch (err) { console.warn(err); toast('Couldn’t save the model: ' + err.message, { kind: 'error' }); }
    finally { setStatus(''); }
  }
  async function sendModel(app) {
    setStatus('Preparing the model…');
    try { const blob = await glb(); const rec = await project.assets.add(blob, { name: `${safeName(ch.name)}.glb`, type: 'model' }); shell.send(app, { kind: 'asset', assetId: rec.id }); }
    catch (err) { console.warn(err); toast('Couldn’t send the model: ' + err.message, { kind: 'error' }); }
    finally { setStatus(''); }
  }
  async function sendPicture(app) { try { shell.send(app, { kind: 'image', blob: await picture(), name: ch.name }); } catch (err) { toast(err.message, { kind: 'error' }); } }
  const sendTargets = () => (ch ? [
    { app: '3d', label: 'Open this character in 3D', run: () => sendModel('3d') },
    { app: 'engine', label: 'Use this character in a game (Engine)', run: () => sendModel('engine') },
    { app: 'texture', label: 'Paint its textures by hand (Texture)', run: () => sendModel('texture') },
    { app: 'photo', label: 'Edit a picture of this character in Photo', run: () => sendPicture('photo') },
    { app: 'design', label: 'Use a picture of this character in a design', run: () => sendPicture('design') },
  ] : []);
  function exportMenu() {
    return [{ label: 'Save the model (.glb)', icon: 'box', hint: 'Skeleton, textures and motions', onClick: () => saveGLB() }, { label: 'Save a picture (.png)', icon: 'camera', onClick: () => savePicture() },
      { header: 'Send to' }, ...sendTargets().map((s) => ({ label: s.label, icon: 'send', onClick: s.run }))];
  }
  function aiMenu() {
    return [{ label: 'Describe changes…', icon: 'wand-sparkles', onClick: async () => { const t = await ask({ title: 'Describe what to change', label: 'For example: “make her older with curly red hair and a scar on the left cheek”', okLabel: 'Change' }); if (t?.trim()) applyText(t.trim()); } },
      { label: 'New character from a description…', icon: 'plus', onClick: async () => { const t = await ask({ title: 'Describe a character', okLabel: 'Make' }); if (t?.trim()) fromText(t.trim()); } },
      '-', { label: 'Random face', icon: 'smile', onClick: () => setMany(kindOf(ch).random(ch.params, 'face'), 'Random face') }];
  }
  /** Changes from a few words, worked out on this device. */
  function applyText(text) {
    const r = kindOf(ch).describe(text, ch.params, { edit: true }); const n = setMany(r.params, 'Describe changes');
    for (const s of r.scars || []) addScarAt(s.at, { type: s.type || 'cut', ...(s.length ? { length: s.length } : {}), ...(s.age != null ? { age: s.age } : {}) }, s.lengthScale ?? 1);
    toast(n || r.scars?.length ? 'Done. Undo (Ctrl+Z) takes it back.' : ch.kind === 'animal' ? 'Nothing to change was understood. Try words like bigger, fluffy, spotted, white paws, floppy ears, bushy tail.' : 'Nothing to change was understood. Try words like taller, older, curly red hair, beard, scar on the cheek.', { ms: 4200 });
    return r;
  }

  /* ---------------- keys ---------------- */
  el.tabIndex = -1;
  el.addEventListener('keydown', (e) => {
    if (isTyping(e) || work.style.display === 'none') return;
    if (e.key === 'Escape' && placing) { stopPlacing(); e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'f') { setView(view === 'face' ? 'body' : 'face'); e.preventDefault(); }
    else if (k === 'b') { setView('body'); e.preventDefault(); }
    else if (k === 's' && viewer) { viewer.state.turntable = !viewer.state.turntable; viewer.setTurntable(viewer.state.turntable); updateViewBtns(); e.preventDefault(); }
  });

  /* ---------------- start up ---------------- */
  function boot() {
    st = project.data('character', blank); if (!Array.isArray(st.chars)) st.chars = [];
    ch = null; const c = st.chars.find((x) => x.id === st.current);
    if (c) openChar(c.id); else showStart();
  }
  boot();

  const api = {
    char: () => ch, params: () => ch?.params, setMany, setParam: (k, v) => setParam(k, v, false), fromPreset, presets: () => ALL_PRESETS, newChar, openChar,
    addScarAt, scars: () => ch?.scars || [], removeScars: () => { if (!ch) return; history.checkpoint('Remove scars', { merge: false }); ch.scars = []; paintSoon('skin'); touch(); renderPanelIfScars(); },
    setPose: (v) => { if (!ch) return; ch.pose = v; viewer?.setPose(v); touch(); renderRight(); }, setLight: (v) => { if (!ch) return; ch.light = v; viewer?.setLighting(v); touch(); renderRight(); },
    applyText, fromText, picture, sendModel, sendPicture, settled, ready, poses: () => (ch ? posesFor(ch) : viewerMod?.VIEW_POSES || []), lights: () => viewerMod?.LIGHTS || [], randomize: (what) => setMany(kindOf(ch).random(ch.params, what), 'Random'),
    param: (k) => kindOf(ch).param(k),
    viewer: () => viewer, // for tests and the export
  };
  return {
    el,
    onShow: () => { if (ch) { viewer?.request(); renderRight(); } else drawStart(); },
    onProject: () => boot(),
    undo: () => (ch ? history.undo() : false), redo: () => (ch ? history.redo() : false),
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'preset') { const pr = presetById(p.preset) || animalPresetById(p.preset); if (pr) fromPreset(pr); return; }
      if ((p.kind === 'describe' || p.kind === 'goal') && p.text) { fromText(p.text); return; }
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [{ label: 'New character…', icon: 'plus', onClick: showStart }, { label: 'All characters', icon: 'layout-grid', onClick: showStart }, '-',
        { label: 'Save the model (.glb)', icon: 'box', disabled: !ch, onClick: () => saveGLB() }, { label: 'Save a picture (.png)', icon: 'camera', disabled: !ch, onClick: () => savePicture() },
        { label: 'Send to', icon: 'send', disabled: !ch, submenu: () => sendTargets().map((s) => ({ label: s.label, onClick: s.run })) }, '-',
        { label: 'Duplicate', icon: 'copy', disabled: !ch, onClick: () => duplicate(ch) }, { label: 'Rename…', icon: 'type', disabled: !ch, onClick: () => renameChar(ch) }, { label: 'Delete…', icon: 'trash-2', danger: true, disabled: !ch, onClick: () => deleteChar(ch) }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: !history.canUndo, onClick: () => history.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', disabled: !history.canRedo, onClick: () => history.redo() }, '-',
        ...(ch ? randomMenu() : [])] },
      { label: 'View', items: [{ label: 'Whole body', icon: 'person-standing', shortcut: 'B', disabled: !ch, onClick: () => setView('body') }, { label: 'Face close-up', icon: 'scan-face', shortcut: 'F', disabled: !ch, onClick: () => setView('face') },
        { label: 'Turn around slowly', icon: 'rotate-3d', shortcut: 'S', disabled: !ch, checked: !!viewer?.state.turntable, onClick: () => { if (!viewer) return; viewer.state.turntable = !viewer.state.turntable; viewer.setTurntable(viewer.state.turntable); updateViewBtns(); } }, '-',
        { label: 'Pose', disabled: !ch, submenu: () => posesFor(ch).map(([v, label]) => ({ label, checked: ch?.pose === v, onClick: () => api.setPose(v) })) },
        { label: 'Lighting', disabled: !ch, submenu: () => (viewerMod?.LIGHTS || []).map(([v, label]) => ({ label, checked: ch?.light === v, onClick: () => api.setLight(v) })) }, '-',
        { label: 'Sliders panel', checked: !left.classList.contains('off'), onClick: () => togglePanel('left') }, { label: 'Characters panel', checked: !right.classList.contains('off'), onClick: () => togglePanel('right') }] },
      { label: 'AI', items: ch ? aiMenu() : [] }],
    commands: [
      { id: 'character.new', title: 'New character', icon: 'character', keywords: ['character creator', 'character', 'avatar', 'make a person', 'human', 'people', 'face', 'body', '3d character', 'animal', 'creature', 'fantasy', 'elf', 'orc', 'hair', 'scars', 'dog', 'cat', 'horse', 'fur', 'pet'], run: () => { shell.open?.('character'); showStart(); } },
      { id: 'character.describe', title: 'Make a character from a description', icon: 'wand-sparkles', takesText: true, keywords: ['describe a character', 'ai character'], run: (a) => { shell.open?.('character'); if (a?.text) fromText(a.text); else showStart(); } },
      { id: 'character.random', title: 'Random character', icon: 'dices', keywords: ['random person', 'random face', 'randomize'], run: () => { shell.open?.('character'); const c = newChar({ name: 'Random person', params: randomHuman(HUMAN_DEFAULTS, 'all') }); openChar(c.id); } },
      { id: 'character.randomAnimal', title: 'Random animal', icon: 'paw-print', keywords: ['random animal', 'random pet', 'random dog', 'random cat'], run: () => { shell.open?.('character'); const c = newChar({ name: 'Random animal', params: randomAnimal(undefined, 'all'), kind: 'animal' }); openChar(c.id); } },
      { id: 'character.export', title: 'Save the character as a 3D model', icon: 'download', keywords: ['glb', 'gltf', 'export character', 'rig', 'skeleton'], run: () => saveGLB(), when: () => !!ch },
    ],
    aiPlaceholder: 'Ask AI to make or change a character…',
    aiSuggestions: ['Make an old fisherman with a gray beard', 'Give her long curly red hair', 'Add a scar across the left eyebrow', 'Make a fluffy orange cat with green eyes'],
    aiGuide: CAI.GUIDE,
    getContext: () => CAI.contextOf(ch),
    aiTools: () => CAI.tools(api),
    characterApi: api,
  };
}
