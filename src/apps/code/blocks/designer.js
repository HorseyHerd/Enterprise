// The Design view of a block app: drag things onto a screen, then change how they look in the inspector.
import { h, clear } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { button, iconBtn, select as uiSelect, toggle, num, textInput, textArea, colorInput, segmented, contextMenu, popover, ask, confirmDialog, toast } from '../../../core/ui.js';
import { DEVICES, PALETTE, COLOR_NAMES, EMOJI, COMPONENTS, COMPONENT_ORDER, SCREEN_PROPS, newComponent, newScreen, findComponent, allComponents, cleanName, nameTaken, uid } from './app-model.js';
import { EnterpriseAppRuntime } from './app-runtime.js';

export function createDesigner({ app: getApp, changed, renamed, removed, openBlocks, platform }) {
  let selId = null, screenId = getApp().screens[0]?.id;
  const app = () => getApp();
  const screen = () => app().screens.find((s) => s.id === screenId) || app().screens[0];

  /* ---------- undo ---------- */
  const past = [], future = []; let mergeKey = null, mergeAt = 0;
  const snap = () => { const a = app(); return JSON.stringify({ name: a.name, device: a.device, accent: a.accent, screens: a.screens, images: a.images }); };
  function edit(label, fn, { merge } = {}) {
    const now = performance.now();
    if (!(merge && merge === mergeKey && now - mergeAt < 1500)) { past.push({ label, s: snap(), sel: selId, scr: screenId }); if (past.length > 200) past.shift(); future.length = 0; }
    mergeKey = merge || null; mergeAt = now;
    fn(); render(); changed();
  }
  function restore(from, to) {
    const stack = from.pop(); if (!stack) return false;
    to.push({ label: stack.label, s: snap(), sel: selId, scr: screenId });
    const before = new Map(allComponents(app()).map((x) => [x.c.id, x.c.name])); const beforeScreens = new Map(app().screens.map((s) => [s.id, s.name]));
    Object.assign(app(), JSON.parse(stack.s));
    for (const x of allComponents(app())) { const old = before.get(x.c.id); if (old && old !== x.c.name) renamed(old, x.c.name); }
    for (const s of app().screens) { const old = beforeScreens.get(s.id); if (old && old !== s.name) renamed(old, s.name); }
    selId = stack.sel; screenId = app().screens.some((s) => s.id === stack.scr) ? stack.scr : app().screens[0].id; mergeKey = null;
    render(); changed(); return true;
  }

  /* ---------- layout ---------- */
  const palette = h('div.bd-palette');
  const tabsEl = h('div.bd-screens');
  const stageWrap = h('div.bd-stage-wrap');
  const stage = h('div.bd-stage');
  const indicator = h('div.bd-drop-line');
  const inspector = h('div.bd-inspector');
  stageWrap.append(stage, indicator);
  const el = h('div.bd', h('div.bd-left', h('div.bd-head', 'Add to the screen'), palette, h('div.bd-tip', icon('mouse-pointer-click', 13), h('span', 'Drag onto the screen, or click to add at the bottom.'))),
    h('div.bd-center', tabsEl, stageWrap), h('div.bd-right', inspector));

  for (const type of COMPONENT_ORDER) {
    const d = COMPONENTS[type];
    const tile = h('button.bd-tile', { type: 'button', dataset: { tip: d.desc }, onpointerdown: (e) => startDrag(e, { type }), onclick: () => { if (dragMoved) return; addAt(type); } }, icon(d.icon, 18), h('span', d.label));
    palette.append(tile);
  }

  /* ---------- stage ---------- */
  let device = null, frame = null;
  function render() {
    const a = app(); const s = screen(); if (!s) return; screenId = s.id;
    renderTabs();
    clear(stage);
    const dv = DEVICES[a.device] || DEVICES.phone;
    frame = h('div.bd-device', { class: 'bd-device bd-' + a.device });
    const root = h('div.ea-app.ea-design');
    root.style.width = dv.w + 'px'; root.style.height = dv.h + 'px';
    frame.append(root); stage.append(frame);
    const rt = EnterpriseAppRuntime(a, '', { design: true, document, root });
    const scr = rt.render(s.id); root.append(scr);
    device = { root, dv };
    root.addEventListener('pointerdown', onStageDown);
    // Things on the screen are only pictures while designing: no typing, ticking, sliding or opening lists.
    for (const t of ['mousedown', 'click', 'dblclick', 'focusin']) root.addEventListener(t, (e) => { if (e.target.closest?.('.ea-app')) { e.preventDefault(); if (t === 'focusin') e.target.blur?.(); } }, true);
    root.addEventListener('dblclick', (e) => { const c = e.target.closest('[data-id]'); if (!c) return; const f = inspector.querySelector('[data-prop="text"] input, [data-prop="text"] textarea, [data-prop="items"] textarea, [data-prop="emoji"] button'); if (f) { f.focus(); f.select?.(); } });
    root.addEventListener('contextmenu', (e) => { const c = e.target.closest('[data-id]'); if (c) { select(c.dataset.id); contextMenu(e, compMenu(c.dataset.id)); } });
    fit(); markSel(); renderInspector();
  }
  function fit() {
    if (!device) return; const { dv } = device; const w = stageWrap.clientWidth - 48, hgt = stageWrap.clientHeight - 48;
    const k = Math.max(0.25, Math.min(1, w / dv.w, hgt / dv.h)) || 1;
    frame.style.width = dv.w * k + 'px'; frame.style.height = dv.h * k + 'px';
    device.root.style.transform = `scale(${k})`; device.k = k;
  }
  new ResizeObserver(() => fit()).observe(stageWrap);
  function markSel() {
    if (!device) return;
    for (const n of device.root.querySelectorAll('.ea-sel')) n.classList.remove('ea-sel');
    if (selId) { const n = device.root.querySelector(`[data-id="${CSS.escape(selId)}"]`); if (n) n.classList.add('ea-sel'); else selId = null; }
  }
  function select(id) { selId = id; markSel(); renderInspector(); }
  function onStageDown(e) {
    if (e.button !== 0) return;
    const c = e.target.closest('[data-id]');
    if (!c) { select(null); return; }
    e.preventDefault(); select(c.dataset.id); startDrag(e, { id: c.dataset.id });
  }

  /* ---------- drag and drop ---------- */
  let dragMoved = false;
  function startDrag(e, payload) {
    if (e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY; dragMoved = false; let ghost = null, target = null;
    const label = payload.type ? COMPONENTS[payload.type].label : findComponent(app(), payload.id)?.c.name;
    const move = (ev) => {
      if (!dragMoved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      if (!dragMoved) { dragMoved = true; ghost = h('div.bd-ghost', icon(COMPONENTS[payload.type || findComponent(app(), payload.id)?.c.type]?.icon || 'square', 14), label); document.body.append(ghost); el.classList.add('bd-dragging'); }
      ghost.style.transform = `translate(${ev.clientX + 10}px, ${ev.clientY + 10}px)`;
      target = dropTarget(ev.clientX, ev.clientY, payload); showLine(target);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      ghost?.remove(); indicator.style.display = 'none'; el.classList.remove('bd-dragging');
      if (dragMoved && target) drop(payload, target);
      setTimeout(() => { dragMoved = false; }, 0);
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  }
  function dropTarget(x, y, payload) {
    if (!device) return null;
    const r = device.root.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
    const draggingType = payload.type || findComponent(app(), payload.id)?.c.type;
    let node = document.elementFromPoint(x, y); let box = null;
    while (node && node !== device.root) {
      if (node.dataset?.container && draggingType !== 'row' && node.dataset.id !== payload.id) { box = node; break; }
      if (node.classList?.contains('ea-body')) { box = node; break; }
      node = node.parentElement;
    }
    if (!box) box = device.root.querySelector('.ea-screen:not([style*="none"]) .ea-body') || device.root.querySelector('.ea-body');
    if (!box) return null;
    const horizontal = !!box.dataset.container;
    const kids = [...box.children].filter((k) => k.classList.contains('ea-c') && k.dataset.id !== payload.id);
    let index = kids.length;
    for (let i = 0; i < kids.length; i++) { const b = kids[i].getBoundingClientRect(); if (horizontal ? x < b.left + b.width / 2 : y < b.top + b.height / 2) { index = i; break; } }
    return { box, horizontal, kids, index, rowId: horizontal ? box.dataset.id : null };
  }
  function showLine(t) {
    if (!t) { indicator.style.display = 'none'; return; }
    const wr = stageWrap.getBoundingClientRect(); const bb = t.box.getBoundingClientRect();
    let x, y, w, hh;
    if (t.horizontal) {
      const ref = t.kids[t.index], prev = t.kids[t.index - 1];
      x = ref ? ref.getBoundingClientRect().left - 4 : prev ? prev.getBoundingClientRect().right + 2 : bb.left + 6; y = bb.top + 4; w = 3; hh = bb.height - 8;
    } else {
      const ref = t.kids[t.index], prev = t.kids[t.index - 1];
      y = ref ? ref.getBoundingClientRect().top - 5 : prev ? prev.getBoundingClientRect().bottom + 3 : bb.top + 10; x = bb.left + 10; w = bb.width - 20; hh = 3;
    }
    Object.assign(indicator.style, { display: 'block', left: x - wr.left + 'px', top: y - wr.top + 'px', width: w + 'px', height: hh + 'px' });
  }
  function listFor(t) { if (t.rowId) return findComponent(app(), t.rowId)?.c.children; return screen().components; }
  function drop(payload, t) {
    const list = listFor(t); if (!list) return;
    const refId = t.kids[t.index]?.dataset.id || null;
    if (payload.type) {
      edit('Add ' + COMPONENTS[payload.type].label, () => { const c = newComponent(app(), payload.type, starterProps(payload.type)); const at = refId ? list.findIndex((x) => x.id === refId) : list.length; list.splice(at < 0 ? list.length : at, 0, c); selId = c.id; });
    } else {
      const found = findComponent(app(), payload.id); if (!found) return;
      edit('Move ' + found.c.name, () => { found.list.splice(found.list.indexOf(found.c), 1); const at = refId ? list.findIndex((x) => x.id === refId) : list.length; list.splice(at < 0 ? list.length : at, 0, found.c); });
    }
  }
  function starterProps(type) { return type === 'image' ? { emoji: EMOJI[Math.floor(Math.random() * 12)] } : type === 'label' && !allComponents(app()).some((x) => x.c.type === 'label') ? { text: 'Hello!', fontSize: 26, bold: true } : {}; }
  function addAt(type) {
    const sel = selId && findComponent(app(), selId);
    edit('Add ' + COMPONENTS[type].label, () => {
      const c = newComponent(app(), type, starterProps(type));
      if (sel && sel.c.type === 'row' && type !== 'row') sel.c.children.push(c);
      else if (sel) sel.list.splice(sel.list.indexOf(sel.c) + 1, 0, c);
      else screen().components.push(c);
      selId = c.id;
    });
  }

  /* ---------- components ---------- */
  function compMenu(id) {
    const f = findComponent(app(), id); if (!f) return [];
    return [
      { label: 'Blocks for ' + f.c.name, icon: 'puzzle', onClick: () => openBlocks(f.c.name) },
      { label: 'Rename…', icon: 'pencil', onClick: () => renameDialog(id) },
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: () => duplicate(id) },
      '-', { label: 'Move up', icon: 'arrow-up', onClick: () => nudge(id, -1) }, { label: 'Move down', icon: 'arrow-down', onClick: () => nudge(id, 1) },
      '-', { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Delete', onClick: () => remove(id) },
    ];
  }
  function remove(id) {
    const f = findComponent(app(), id); if (!f) return;
    const names = [f.c, ...(f.c.children || [])].map((c) => c.name);
    edit('Delete ' + f.c.name, () => { f.list.splice(f.list.indexOf(f.c), 1); if (selId === id) selId = null; });
    removed(names);
  }
  function duplicate(id) {
    const f = findComponent(app(), id); if (!f) return;
    edit('Duplicate ' + f.c.name, () => {
      const copy = (c) => { const n = newComponent(app(), c.type, JSON.parse(JSON.stringify(c.props))); if (c.children) n.children = c.children.map(copy); return n; };
      const n = copy(f.c); f.list.splice(f.list.indexOf(f.c) + 1, 0, n); selId = n.id;
    });
  }
  function nudge(id, d) {
    const f = findComponent(app(), id); if (!f) return; const i = f.list.indexOf(f.c), j = i + d; if (j < 0 || j >= f.list.length) return;
    edit('Move ' + f.c.name, () => { f.list.splice(i, 1); f.list.splice(j, 0, f.c); });
  }
  async function renameDialog(id) {
    const f = findComponent(app(), id); if (!f) return;
    const v = await ask({ title: 'Rename ' + f.c.name, label: 'Blocks use this name. Letters, numbers and _ only.', value: f.c.name, okLabel: 'Rename' });
    if (v != null) rename(id, v);
  }
  function rename(id, v) {
    const f = findComponent(app(), id); if (!f) return false;
    const n = cleanName(v); if (!n || n === f.c.name) return false;
    if (nameTaken(app(), n, id)) { toast(`Something else is already called ${n}.`, { kind: 'warn' }); return false; }
    const old = f.c.name; edit('Rename ' + old, () => { f.c.name = n; }); renamed(old, n); return true;
  }
  function setProp(id, key, value, merge) {
    const f = findComponent(app(), id); if (!f) return;
    edit('Change ' + f.c.name, () => { f.c.props[key] = value; }, { merge: merge ? id + key : null });
  }

  /* ---------- screens ---------- */
  function renderTabs() {
    clear(tabsEl);
    for (const s of app().screens) tabsEl.append(h('button', { type: 'button', class: 'bd-screen-tab' + (s.id === screenId ? ' on' : ''), onclick: () => { screenId = s.id; selId = null; render(); }, oncontextmenu: (e) => contextMenu(e, screenMenu(s.id)), ondblclick: () => renameScreen(s.id) }, icon(DEVICES[app().device]?.icon || 'smartphone', 13), h('span', s.name)));
    tabsEl.append(iconBtn('plus', 'Add a screen', () => addScreen(), { size: 'sm' }), h('div.spacer'),
      h('span.bd-made-for', 'Made for'), uiSelect({ options: Object.entries(DEVICES).map(([v, d]) => ({ value: v, label: d.label })), value: app().device, onChange: (v) => edit('Change device', () => { app().device = v; }), title: 'What the app is made for: the screen size' }));
  }
  function addScreen() { edit('Add screen', () => { const s = newScreen(app()); s.title = s.name.replace(/(\d+)$/, ' $1'); app().screens.push(s); screenId = s.id; selId = null; }); }
  function screenMenu(id) {
    const i = app().screens.findIndex((s) => s.id === id);
    return [{ label: 'Rename…', icon: 'pencil', onClick: () => renameScreen(id) }, { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate screen', () => { const s = app().screens[i]; const copy = (c) => { const n = newComponent(app(), c.type, JSON.parse(JSON.stringify(c.props))); if (c.children) n.children = c.children.map(copy); return n; }; const n = { ...newScreen(app()), title: s.title, background: s.background, align: s.align, gap: s.gap, padding: s.padding }; n.components = s.components.map(copy); app().screens.splice(i + 1, 0, n); screenId = n.id; }) },
      { label: 'Move left', icon: 'arrow-left', disabled: i === 0, onClick: () => edit('Move screen', () => { const [s] = app().screens.splice(i, 1); app().screens.splice(i - 1, 0, s); }) },
      { label: 'Move right', icon: 'arrow-right', disabled: i === app().screens.length - 1, onClick: () => edit('Move screen', () => { const [s] = app().screens.splice(i, 1); app().screens.splice(i + 1, 0, s); }) },
      '-', { label: 'Delete screen', icon: 'trash-2', danger: true, disabled: app().screens.length < 2, onClick: async () => { const s = app().screens[i]; if (!(await confirmDialog({ title: `Delete ${s.name}?`, message: 'Everything on it is deleted too. Blocks that use it stop working.', okLabel: 'Delete', danger: true }))) return; const names = [s.name, ...allComponents({ screens: [s] }).map((x) => x.c.name)]; edit('Delete screen', () => { app().screens.splice(i, 1); screenId = app().screens[0].id; selId = null; }); removed(names); } }];
  }
  async function renameScreen(id) {
    const s = app().screens.find((x) => x.id === id); if (!s) return;
    const v = await ask({ title: 'Rename ' + s.name, label: 'Blocks use this name. Letters, numbers and _ only.', value: s.name, okLabel: 'Rename' }); if (v == null) return;
    const n = cleanName(v); if (!n || n === s.name) return;
    if (nameTaken(app(), n, id)) { toast(`Something else is already called ${n}.`, { kind: 'warn' }); return; }
    const old = s.name; edit('Rename screen', () => { s.name = n; }); renamed(old, n);
  }

  /* ---------- inspector ---------- */
  function renderInspector() {
    clear(inspector);
    const f = selId && findComponent(app(), selId);
    if (!f) return renderScreenInspector();
    const d = COMPONENTS[f.c.type];
    const nameIn = textInput({ value: f.c.name, onChange: (v) => { if (!rename(f.c.id, v)) nameIn.value = findComponent(app(), f.c.id)?.c.name || v; }, onEnter: (v, e) => e.target.blur() });
    inspector.append(
      h('div.bd-insp-head', h('span.bd-insp-icon', icon(d.icon, 16)), h('div.grow', h('div.bd-insp-type', d.label), nameIn),
        iconBtn('copy', 'Duplicate (Ctrl+D)', () => duplicate(f.c.id), { size: 'sm' }), iconBtn('trash-2', 'Delete', () => remove(f.c.id), { size: 'sm' })),
      h('div.bd-insp-desc', d.desc));
    for (const [key, p] of Object.entries(d.props)) {
      if (p.hidden) continue;
      inspector.append(h('div.bd-prop', { dataset: { prop: key } }, h('div.bd-prop-label', p.label), editor(p, f.c.props[key], (v, merge) => setProp(f.c.id, key, v, merge))));
    }
    if (d.events.length || Object.values(d.props).some((p) => p.block)) inspector.append(h('div.bd-insp-foot', button({ icon: 'puzzle', label: `Blocks for ${f.c.name}`, size: 'sm', variant: 'primary', onClick: () => openBlocks(f.c.name) })));
  }
  function renderScreenInspector() {
    const s = screen(); const a = app();
    inspector.append(h('div.bd-insp-head', h('span.bd-insp-icon', icon('smartphone', 16)), h('div.grow', h('div.bd-insp-type', 'Screen'), h('div.bd-insp-name', s.name)), iconBtn('pencil', 'Rename screen', () => renameScreen(s.id), { size: 'sm' })),
      h('div.bd-insp-desc', 'Click something on the screen to change it. Nothing is selected, so these settings are for the whole screen.'));
    for (const [key, p] of Object.entries(SCREEN_PROPS)) inspector.append(h('div.bd-prop', h('div.bd-prop-label', p.label), editor(p, s[key], (v, merge) => edit('Change screen', () => { s[key] = v; }, { merge: merge ? s.id + key : null }))));
    inspector.append(h('div.bd-insp-sep'), h('div.bd-insp-type', 'App'),
      h('div.bd-prop', h('div.bd-prop-label', 'App name'), editor({ kind: 'text' }, a.name, (v, merge) => edit('Rename app', () => { a.name = v || 'My app'; }, { merge: merge ? 'appname' : null }))),
      h('div.bd-prop', h('div.bd-prop-label', 'Main color'), editor({ kind: 'color', noDefault: true }, a.accent, (v) => edit('Change color', () => { a.accent = v || '#4f6bff'; }))));
    const imgs = Object.entries(a.images || {});
    inspector.append(h('div.bd-insp-sep'), h('div.bd-insp-type', 'Pictures'), h('div.bd-insp-desc', imgs.length ? 'Pictures and sprites can use these.' : 'Add your own pictures to use in Picture things and as sprites.'),
      h('div.bd-pics', imgs.map(([id, im]) => h('div.bd-pic', { dataset: { tip: im.name } }, h('img', { src: im.data, alt: im.name }), iconBtn('x', 'Remove picture', () => edit('Remove picture', () => { delete a.images[id]; for (const x of allComponents(a)) if (x.c.props.image === id) x.c.props.image = ''; }), { size: 'sm' })))),
      button({ icon: 'image-plus', label: 'Add a picture…', size: 'sm', onClick: async () => { const id = await addPicture(); if (id) toast('Picture added. Pick it in a Picture thing, or use it as a sprite look.', { kind: 'ok' }); } }));
  }
  async function addPicture() {
    const files = await platform.openFiles({ accept: 'image/*' }); const file = files?.[0]; if (!file) return null;
    const data = await shrink(file); if (!data) { toast('That picture could not be opened.', { kind: 'warn' }); return null; }
    const id = uid('img'); edit('Add picture', () => { app().images[id] = { name: file.name.replace(/\.[^.]+$/, ''), ...data }; });
    return id;
  }
  function editor(p, value, set) {
    switch (p.kind) {
      case 'longtext': { const t = textArea({ value: value ?? '', rows: Math.min(6, Math.max(2, String(value ?? '').split('\n').length + 1)), onInput: (v) => set(v, true) }); return t; }
      case 'number': return num({ value: Number(value) || 0, min: p.min ?? -1e9, max: p.max ?? 1e9, step: p.step || 1, width: 90, onChange: (v) => set(v) });
      case 'bool': return toggle({ value: value !== false && value !== 'false', onChange: (v) => set(v) });
      case 'select': return segmented({ options: p.options.map(([v, l]) => ({ value: v, label: l })), value, onChange: (v) => set(v) });
      case 'color': return colorPicker(value, set, p.noDefault);
      case 'emoji': return emojiPicker(value, set);
      case 'image': return imagePicker(value, set);
      case 'size': {
        const mode = value === 'fill' ? 'fill' : value === 'auto' || value === '' || value == null ? 'auto' : 'fixed';
        const wrap = h('div.bd-size');
        const n = num({ value: mode === 'fixed' ? Number(value) || 120 : 160, min: 20, max: 1600, width: 76, onChange: (v) => set(v) });
        n.style.display = mode === 'fixed' ? '' : 'none';
        wrap.append(segmented({ options: [{ value: 'auto', label: 'Fit' }, { value: 'fill', label: 'Fill' }, { value: 'fixed', label: 'Set' }], value: mode, onChange: (m) => set(m === 'fixed' ? 160 : m) }), n);
        return wrap;
      }
      default: return textInput({ value: value ?? '', onInput: (v) => set(v, true) });
    }
  }
  function colorPicker(value, set, noDefault) {
    const wrap = h('div.bd-colors');
    if (!noDefault) wrap.append(h('button', { type: 'button', class: 'bd-sw bd-sw-none' + (!value ? ' on' : ''), dataset: { tip: 'Default' }, onclick: () => set('') }));
    for (const c of PALETTE) wrap.append(h('button', { type: 'button', class: 'bd-sw' + (value === c ? ' on' : ''), style: { background: c }, dataset: { tip: COLOR_NAMES[c] }, onclick: () => set(c) }));
    wrap.append(colorInput({ value: value || '#4f6bff', title: 'Any color', onChange: (v) => set(v) }));
    return wrap;
  }
  function emojiPicker(value, set) {
    const b = h('button.bd-emoji-btn', { type: 'button', onclick: () => {
      const grid = h('div.bd-emoji-grid', EMOJI.map((e) => h('button', { type: 'button', onclick: () => { set(e); pop.close(); } }, e)));
      const own = textInput({ placeholder: 'Or type any emoji', onEnter: (v) => { if (v.trim()) { set(v.trim()); pop.close(); } } });
      const pop = popover(b, h('div.bd-emoji-pop', grid, own), { width: 330 });
    } }, h('span', value || '🙂'), icon('chevron-down', 13));
    return b;
  }
  function imagePicker(value, set) {
    const imgs = Object.entries(app().images || {});
    const wrap = h('div.bd-img-pick');
    wrap.append(h('button', { type: 'button', class: 'bd-img-opt' + (!value ? ' on' : ''), onclick: () => set('') }, 'Emoji'));
    for (const [id, im] of imgs) wrap.append(h('button', { type: 'button', class: 'bd-img-opt' + (value === id ? ' on' : ''), dataset: { tip: im.name }, onclick: () => set(id) }, h('img', { src: im.data, alt: im.name })));
    wrap.append(iconBtn('image-plus', 'Add a picture…', async () => { const id = await addPicture(); if (id) set(id); }, { size: 'sm' }));
    return wrap;
  }

  /* ---------- keys ---------- */
  function onKey(e) {
    if (!selId) return false;
    if (e.key === 'Delete' || e.key === 'Backspace') { remove(selId); return true; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { duplicate(selId); return true; }
    if (e.altKey && e.key === 'ArrowUp') { nudge(selId, -1); return true; }
    if (e.altKey && e.key === 'ArrowDown') { nudge(selId, 1); return true; }
    if (e.key === 'Escape') { select(null); return true; }
    return false;
  }

  return {
    el, render, fit, onKey, select,
    undo: () => restore(past, future), redo: () => restore(future, past),
    canUndo: () => past.length > 0,
    get screenId() { return screenId; }, set screenId(v) { screenId = v; render(); },
    get selected() { return selId; },
    addComponent: (type, props, { screen: sName, name } = {}) => {
      let made = null; const s = (sName && app().screens.find((x) => x.name === sName)) || screen();
      edit('Add ' + COMPONENTS[type].label, () => { const c = newComponent(app(), type, props); if (name && cleanName(name) && !nameTaken(app(), cleanName(name))) c.name = cleanName(name); s.components.push(c); made = c; selId = c.id; screenId = s.id; });
      return made;
    },
    edit, rename, remove, addScreenNamed: (name, title) => { let made = null; edit('Add screen', () => { const s = newScreen(app(), name && cleanName(name) && !nameTaken(app(), cleanName(name)) ? cleanName(name) : undefined); s.title = title || ''; app().screens.push(s); made = s; screenId = s.id; selId = null; }); return made; },
  };
}

/** Make a picture small enough to keep inside the app file. */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file); const k = Math.min(1, 720 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const png = c.toDataURL('image/png'); const data = png.length > 400000 ? c.toDataURL('image/jpeg', 0.86) : png;
    return { data, w: c.width, h: c.height };
  } catch { return null; }
}
