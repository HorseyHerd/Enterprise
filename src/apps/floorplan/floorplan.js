// Enterprise Floor Plan: draw homes, flats, offices and shops to scale. Walls and rooms, doors and windows,
// furniture and fittings, measurements, several floors, floor finishes, and a 3D view you can walk through.
// The AI helps: it lays out a first plan from a description, suggests furniture for a room (you keep it or try
// another), and checks for doors that hit furniture, rooms with no window and more. You decide what stays.
import { h, clear, injectCSS, debounce, isTyping, pickFiles, fmtDate, blobToDataURL } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, contextMenu, modal, ask, confirmDialog, toast, segmented, progress, toggle } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import * as G from './geom.js';
import * as M from './model.js';
import { ITEMS, itemName, newItem } from './catalog.js';
import { fmtLen, fmtArea, parseLen, defaultUnits } from './units.js';
import { scene as makeScene, planSVGDocument, FLOORS, safeColor } from './render2d.js';
import { createEditor } from './editor.js';
import { createLibrary, createProps } from './panels.js';
import { TEMPLATES, buildTemplate } from './templates.js';
import * as AI from './fp-ai.js';
import { CSS } from './floorplan-css.js';

const safeName = (s) => String(s || 'Floor plan').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Floor plan';
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const put = (node, ...kids) => { clear(node).append(...kids.flat().filter((k) => k != null && k !== false)); return node; };
const mkId = () => M.uid('w');
const EXAMPLES = ['2 bedroom apartment', '3 bedroom house with an office and a double garage', 'Studio apartment', 'Office for 12 people', 'Café for 30 guests', 'Small shop'];
const FILE_ACCEPT = '.fplan,.json,.png,.jpg,.jpeg,.webp';
const DOOR_KINDS = ['door', 'double', 'sliding', 'french', 'opening', 'garage'], WINDOW_KINDS = ['window', 'wide', 'tall'];
const prefUnits = () => { const u = localStorage.getItem('enterprise.floorplan.units'); return u === 'metric' || u === 'imperial' ? u : defaultUnits(); };
const svgText = (svg) => new XMLSerializer().serializeToString(svg);
const svgURL = (text) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
const SLAB = 20; // floor thickness between storeys, in cm

export default async function create(ctx) {
  injectCSS('floorplan', CSS);
  const { project, shell, platform } = ctx;
  const blank = () => ({ plans: [], active: null, views: {} });
  let st = project.data('floorplan', blank);
  let plan = null; const sel = new Set(); let tool = 'select'; let placing = null; let dragType = null; let mode = '2d';
  let shapesC = null, sceneC = null, belowC = null; let issues = null; let sug = null; let clip = null; let pasteN = 0;
  let v3 = null; let v3mod = null;
  let wallKind = localStorage.getItem('enterprise.floorplan.wallkind') === 'int' ? 'int' : 'ext';
  const pick = (key, list, fb) => { const v = localStorage.getItem(key); return list.includes(v) ? v : fb; };
  let doorKind = pick('enterprise.floorplan.door', DOOR_KINDS, 'door'), winKind = pick('enterprise.floorplan.window', WINDOW_KINDS, 'window');

  const level = () => (plan ? M.levelOf(plan) : null);
  const units = () => plan?.units || prefUnits();
  const viewKey = () => `${plan?.id}:${level()?.id}`;
  const touch = () => { if (plan) plan.updated = Date.now(); project.touch('floorplan'); };
  const saveSoon = debounce(() => project.touch('floorplan'), 1500);
  const persistActive = (id) => { st.active = id; saveSoon(); };
  const history = new JsonHistory(() => plan, (d) => { restoreInto(plan, d); M.normalizePlan(plan); invalidate(true); shapesC = M.roomShapes(level()); prune(); renderAll(); }, { limit: 200, onChange: () => updateUndo() });

  /* ---------------- Caches the canvas uses (rooms found from walls, wall outlines) ---------------- */
  function invalidate(all = false) { shapesC = null; sceneC = null; if (all) belowC = null; }
  const shapes = () => { const L = level(); if (!L) return new Map(); return (shapesC ||= M.roomShapes(L)); };
  const sceneOf = () => (sceneC ||= makeScene(level(), shapes()));
  function below() {
    if (!plan || plan.li < 1 || plan.show?.below === false) return null;
    if (!belowC) { const lv = plan.levels[plan.li - 1]; belowC = makeScene(lv, M.roomShapes(lv)); }
    return belowC;
  }

  const E = {
    plan: () => plan, level, sel, shapes, scene: sceneOf, below, issues: () => issues, suggest: () => sug?.items || null,
    select, tool: () => tool, setTool, edit, begin, dirty, finish,
    wallT: () => (wallKind === 'ext' ? plan?.extT : plan?.wallT) || 12, wallExt: () => wallKind === 'ext',
    openingKind: (t) => (t === 'window' ? winKind : doorKind),
    placing: () => placing, setPlacing, dragType: () => dragType, setDragType: (t) => { dragType = t; },
    menu: canvasMenu, storeView: (v) => { if (!plan) return; st.views ||= {}; st.views[viewKey()] = v; saveSoon(); }, onView: () => zoomLabel(),
    status: (text) => toast(text, { ms: 2800 }), learnSignal: (k) => learn.signal?.(k), undo: () => history.undo(),
    assetUrl: (id) => project.assets.urlSync(id), calibrated,
    setUnits, traceImage: () => traceImage(), redraw: () => editor.render(), furnish: (id) => furnish(id), renameRoom: (r) => editor.renameRoom(r),
    setWallLength, addOpeningTo, splitWall, removeSelection, rotateSelection, duplicate, saveShot: () => saveShot(),
  };

  /* ---------------- Layout ---------------- */
  const el = h('div.fp');
  const start = h('div.fps'); const work = h('div.fpw', { style: { display: 'none' } });
  const bar = h('div.fpw-bar'); const main = h('div.fpw-main'); const levelsBar = h('div.fpw-levels');
  const editor = createEditor(E); const library = createLibrary(E); const props = createProps(E);
  const left = h('div.fpw-left', { dataset: { drawer: 'left', drawerLabel: 'Furniture', drawerIcon: 'armchair' } }, library.el), right = h('div.fpw-right', { dataset: { drawer: 'right', drawerLabel: 'Properties', drawerIcon: 'sliders-horizontal' } }, props.el);
  const emptyHint = h('div.fpe-empty', { style: { display: 'none' } }, h('div', icon('wall-draw', 28), h('b', 'Draw your first walls'),
    h('span', 'Pick the wall tool (W) and click from corner to corner, or the room tool (R) and drag a box. Type a length while you draw for exact sizes.')));
  editor.el.appendChild(emptyHint);
  const sugBar = h('div.fpw-sug', { style: { display: 'none' } }); const checkBox = h('div.fpw-check', { style: { display: 'none' } });
  const center = h('div.fpw-center', editor.el, sugBar, checkBox);
  main.append(left, center, right);
  work.append(bar, main, levelsBar); el.append(start, work);

  const titleInput = h('input.fpw-title', { spellcheck: false, title: 'Plan name (click to rename)' });
  titleInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') titleInput.value = plan?.title || ''; titleInput.blur(); } });
  titleInput.addEventListener('change', () => { const v = titleInput.value.trim(); if (plan && v && v !== plan.title) edit('Rename the plan', () => { plan.title = v.slice(0, 120); }); else titleInput.value = plan?.title || ''; });
  const toolSeg = segmented({ cls: 'fpw-tools', value: 'select', onChange: (v) => setTool(v), options: [
    { value: 'select', icon: 'mouse-pointer-2', title: 'Select and move (V)' }, { value: 'hand', icon: 'hand', title: 'Move around the plan (H, or hold Space)' },
    { value: 'wall', icon: 'wall-draw', title: 'Draw walls (W): click from corner to corner. Type a length while drawing.' },
    { value: 'room', icon: 'room-draw', title: 'Draw a room (R): drag a box, or type its inside size like 4 x 3.' },
    { value: 'door', icon: 'door-open', title: 'Add a door (D): click on a wall' }, { value: 'window', icon: 'window-frame', title: 'Add a window (N): click on a wall' },
    { value: 'measure', icon: 'ruler', title: 'Measure (M): the measurement stays on the plan' }, { value: 'text', icon: 'type', title: 'Text (T)' }] });
  const optBtn = h('button.btn.btn-sm.fpw-opt', { type: 'button', onclick: () => optMenu() });
  const undoBtn = iconBtn('undo-2', 'Undo (Ctrl+Z)', () => history.undo()), redoBtn = iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => history.redo());
  const modeSeg = segmented({ cls: 'fpw-mode', value: '2d', onChange: (v) => setMode(v), options: [{ value: '2d', icon: 'floor-plan', label: 'Plan', title: 'The plan from above (P)' }, { value: '3d', icon: 'box', label: '3D', title: 'Look around and walk through in 3D (3)' }] });
  const zoomBtn = h('button.btn.btn-sm.fpw-zoom', { type: 'button', title: 'Zoom', onclick: () => dropdown(zoomBtn, [
    { label: 'Fit the plan to the window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => editor.fit() }, { label: 'Fit the selection', icon: 'scan-search', disabled: !sel.size, onClick: () => editor.fit([...sel]) }, '-',
    ...[0.25, 0.5, 1, 2].map((z) => ({ label: `${z * 100}%`, checked: Math.abs(editor.zoom() - z) < 0.005, onClick: () => editor.setZoom(z) }))], { minWidth: 210 }) });
  const furnishBtn = button({ icon: 'sofa', label: 'Furnish', size: 'sm', cls: 'fpw-lbl', title: 'Suggest furniture for the selected room (or the biggest empty one). You choose what stays.', onClick: () => furnish() });
  const checkBtn = button({ icon: 'stethoscope', label: 'Check', size: 'sm', cls: 'fpw-lbl', title: 'Look for doors that hit furniture, rooms without a window and more', onClick: () => toggleCheck() });
  const aiBtn = button({ icon: 'sparkles', label: 'AI', size: 'sm', cls: 'fpw-lbl', onClick: () => dropdown(aiBtn, aiMenu(), { minWidth: 290 }) });
  const exportBtn = button({ icon: 'download', label: 'Export', size: 'sm', cls: 'fpw-lbl', onClick: () => dropdown(exportBtn, exportMenu(), { minWidth: 260, alignRight: true }) });
  const leftBtn = iconBtn('panel-left', 'Furniture panel', () => togglePanel('left')), rightBtn = iconBtn('panel-right', 'Details panel', () => togglePanel('right'));
  bar.append(iconBtn('layout-grid', 'All plans', () => showStart()), titleInput, toolSeg, optBtn, undoBtn, redoBtn, h('span.spacer'), modeSeg, zoomBtn, furnishBtn, checkBtn, aiBtn, exportBtn, leftBtn, rightBtn);
  function togglePanel(which) { const k = `enterprise.floorplan.${which}`; localStorage.setItem(k, localStorage.getItem(k) === 'off' ? 'on' : 'off'); applyPanels(); }
  function applyPanels() {
    left.classList.toggle('off', localStorage.getItem('enterprise.floorplan.left') === 'off'); right.classList.toggle('off', localStorage.getItem('enterprise.floorplan.right') === 'off');
    leftBtn.classList.toggle('active', !left.classList.contains('off')); rightBtn.classList.toggle('active', !right.classList.contains('off'));
  }
  applyPanels();

  /* ---------------- The tool's options (wall kind, door kind, window kind) ---------------- */
  function renderOpt() {
    const t = tool; const show = ['wall', 'room', 'door', 'window'].includes(t) && mode === '2d'; optBtn.style.display = show ? '' : 'none'; if (!show) return;
    if (t === 'wall' || t === 'room') put(optBtn, icon(wallKind === 'ext' ? 'house' : 'wall-draw', 14), h('span', wallKind === 'ext' ? 'Outside wall' : 'Inside wall'), icon('chevron-down', 12));
    else { const k = t === 'door' ? doorKind : winKind; put(optBtn, icon(M.OPENINGS[k].icon, 14), h('span', M.OPENINGS[k].name), icon('chevron-down', 12)); }
    optBtn.title = t === 'wall' || t === 'room' ? 'Which kind of wall to draw' : `Which kind of ${t} to add`;
  }
  function setWallKind(k) { wallKind = k; localStorage.setItem('enterprise.floorplan.wallkind', k); renderOpt(); }
  function optMenu() {
    if (!plan) return; const u = units();
    if (tool === 'wall' || tool === 'room') dropdown(optBtn, [
      { label: `Outside wall (${fmtLen(plan.extT, u, { precise: true })} thick)`, icon: 'house', checked: wallKind === 'ext', onClick: () => setWallKind('ext') },
      { label: `Inside wall (${fmtLen(plan.wallT, u, { precise: true })} thick)`, icon: 'wall-draw', checked: wallKind === 'int', onClick: () => setWallKind('int') }, '-',
      { label: 'Wall thickness…', icon: 'ruler', onClick: () => wallThicknessDialog() }], { minWidth: 250 });
    else if (tool === 'door') dropdown(optBtn, DOOR_KINDS.map((k) => ({ label: M.OPENINGS[k].name, icon: M.OPENINGS[k].icon, checked: doorKind === k, onClick: () => { doorKind = k; localStorage.setItem('enterprise.floorplan.door', k); renderOpt(); } })), { minWidth: 210 });
    else if (tool === 'window') dropdown(optBtn, WINDOW_KINDS.map((k) => ({ label: M.OPENINGS[k].name, icon: M.OPENINGS[k].icon, checked: winKind === k, onClick: () => { winKind = k; localStorage.setItem('enterprise.floorplan.window', k); renderOpt(); } })), { minWidth: 210 });
  }
  function lengthInput(value, { big = false } = {}) {
    const u = units(); const inp = h('input.input', { value: fmtLen(value, u, { precise: true }), spellcheck: false, style: { width: '120px' } });
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    inp.read = () => parseLen(inp.value, u, { plain: big ? (u === 'imperial' ? 'ft' : 'm') : u === 'imperial' ? 'in' : 'cm' });
    return inp;
  }
  function wallThicknessDialog() {
    const inner = lengthInput(plan.wallT), outer = lengthInput(plan.extT); let all = false;
    const m = modal({ title: 'Wall thickness', icon: 'ruler', width: 420, body: h('div',
      h('div.fpd-row', h('span', { style: { width: '110px' } }, 'Inside walls'), inner), h('div.fpd-row', h('span', { style: { width: '110px' } }, 'Outside walls'), outer),
      h('div.fpd-row', toggle({ value: false, label: 'Change the walls already drawn too', onChange: (v) => { all = v; } })),
      h('div.fpd-note', 'New walls get these thicknesses. You can change one wall on its own in the panel on the right.')),
    actions: [{ label: 'Cancel' }, { label: 'Change', primary: true, onClick: () => {
      const a = inner.read(), b = outer.read(); if (!(a >= 2 && a <= 100) || !(b >= 2 && b <= 150)) { toast('Type thicknesses between 2 cm and 1 m.', { kind: 'warn' }); return false; }
      edit('Wall thickness', () => { plan.wallT = G.round2(a); plan.extT = G.round2(b); if (all) for (const w of level().walls) w.t = w.ext ? plan.extT : plan.wallT; }, { tidy: all });
      return true;
    } }] });
    void m;
  }

  /* ---------------- Editing ---------------- */
  /** Every change goes through here: one undo step, then rooms are found again, and the plan is saved and redrawn. */
  function edit(label, fn, { tidy = false, merge = false } = {}) {
    if (!plan) return undefined;
    history.checkpoint(label, { merge });
    const r = fn();
    afterChange({ tidy });
    return r;
  }
  function afterChange({ tidy = false } = {}) {
    const L = level(); if (!L) return;
    if (tidy) G.normalize(L, { mkId });
    G.clampOpenings(L);
    shapesC = M.syncRooms(L); sceneC = null; belowC = null;
    touch(); prune(); editor.render(); props.render(); renderLevels(); updateUndo(); thumbs.delete(plan.id);
    if (issues) refreshIssues(); if (sug && sug.roomId && !shapes().has(sug.roomId)) { sug = null; renderSug(); }
    v3?.changed(); emptyHint.style.display = L.walls.length || L.items.length || L.trace ? 'none' : '';
  }
  // Dragging on the canvas: one undo step for the whole drag, quick redraws while it moves.
  function begin(label) { history.checkpoint(label, { merge: false }); }
  function dirty() { shapesC = null; sceneC = null; }
  function finish({ tidy = false, cancelled = false } = {}) {
    if (cancelled) { const top = history.undoStack[history.undoStack.length - 1]; if (top && top.snap === JSON.stringify(plan)) { history.undoStack.pop(); updateUndo(); } invalidate(); editor.render(); return; }
    afterChange({ tidy });
  }
  function prune() { const L = level(); if (!L) { sel.clear(); return; } for (const id of [...sel]) if (!M.findAny(L, id)) sel.delete(id); }
  function updateUndo() { undoBtn.disabled = !history.canUndo; redoBtn.disabled = !history.canRedo; }
  function renderAll() { if (!plan) return; renderBar(); renderLevels(); editor.render(); props.render(); library.render(); renderSug(); updateUndo(); v3?.changed(); const L = level(); emptyHint.style.display = L.walls.length || L.items.length || L.trace ? 'none' : ''; }
  function renderBar() {
    if (document.activeElement !== titleInput) titleInput.value = plan.title; toolSeg.set(tool); renderOpt(); zoomLabel(); modeSeg.set(mode);
    const is3 = mode === '3d'; toolSeg.style.display = is3 ? 'none' : ''; zoomBtn.style.display = is3 ? 'none' : '';
  }
  function zoomLabel() { zoomBtn.textContent = `${Math.round(editor.zoom() * 100)}%`; }
  function setTool(t) {
    if (placing) { placing = null; library.render(); }
    tool = t; toolSeg.set(t); editor.toolChanged(); renderOpt();
    if (mode === '3d' && t !== 'select') setMode('2d');
  }
  function setPlacing(type) {
    placing = type || null; if (placing && tool !== 'select') { tool = 'select'; toolSeg.set('select'); editor.toolChanged(); renderOpt(); }
    if (placing && mode === '3d') setMode('2d');
    library.render(); editor.renderOverlay();
  }
  function select(ids) { sel.clear(); for (const id of ids) if (id) sel.add(id); editor.render(); props.render(); renderLevels(); }
  const allIds = () => { const L = level(); return [...L.items, ...L.walls, ...L.openings, ...L.labels, ...L.dims].map((x) => x.id); };
  function invertSelection() { if (!plan) return; select(allIds().filter((id) => !sel.has(id))); }
  const selOf = (kind) => [...sel].map((id) => M.findAny(level(), id)).filter((f) => f && (!kind || f.kind === kind));

  /* ---------------- Rooms, walls and selections ---------------- */
  /** The walls around a room, each marked shared when another room is on its other side. */
  function roomWalls(roomId) {
    const L = level(); const S = shapes(); const s = S.get(roomId); if (!s) return [];
    const inRoom = (p, sh) => G.inPoly(p, sh.inner) && !sh.holes.some((hh) => G.inPoly(p, hh));
    const out = [];
    for (const w of L.walls) {
      const d = G.wallDir(w), n = G.perp(d); const len = G.wallLen(w); let mine = false, shared = false;
      for (let k = 1; k <= 7; k++) {
        const m = G.add(w.a, G.mul(d, (len * k) / 8));
        for (const sgn of [1, -1]) {
          const p = G.add(m, G.mul(n, sgn * (w.t / 2 + 4))), q = G.add(m, G.mul(n, -sgn * (w.t / 2 + 4)));
          if (inRoom(p, s)) { mine = true; for (const [id, o] of S) if (id !== roomId && inRoom(q, o)) shared = true; }
        }
      }
      if (mine) out.push({ w, shared });
    }
    return out;
  }
  const itemsIn = (roomId) => { const s = shapes().get(roomId); return s ? level().items.filter((it) => G.inPoly([it.x, it.y], s.inner)) : []; };
  function removeSelection() {
    if (!plan || !sel.size) return; const L = level(); const picked = selOf(); if (!picked.length) return;
    const rooms = picked.filter((f) => f.kind === 'room').map((f) => f.obj);
    const label = picked.length === 1 ? `Delete ${picked[0].kind === 'item' ? itemName(picked[0].obj).toLowerCase() : picked[0].kind === 'opening' ? M.OPENINGS[picked[0].obj.kind].name.toLowerCase() : picked[0].kind === 'dim' ? 'measurement' : picked[0].kind === 'label' ? 'text' : picked[0].kind}` : `Delete ${picked.length} things`;
    // walls and items of selected rooms (walls shared with another room stay, unless every wall is shared)
    const roomWallIds = new Set(), roomItemIds = new Set();
    for (const r of rooms) { const ws = roomWalls(r.id); const own = ws.filter((x) => !x.shared); for (const x of own.length ? own : ws) roomWallIds.add(x.w.id); for (const it of itemsIn(r.id)) roomItemIds.add(it.id); }
    edit(label, () => {
      const kill = new Set([...sel, ...roomItemIds]);
      for (const w of [...L.walls]) if (kill.has(w.id) || roomWallIds.has(w.id)) G.removeWall(L, w);
      L.openings = L.openings.filter((o) => !kill.has(o.id)); L.items = L.items.filter((x) => !kill.has(x.id));
      L.labels = L.labels.filter((x) => !kill.has(x.id)); L.dims = L.dims.filter((x) => !kill.has(x.id));
    }, { tidy: roomWallIds.size > 0 || picked.some((f) => f.kind === 'wall') });
    sel.clear(); editor.render(); props.render();
  }
  function moveSelection(dx, dy, label = 'Move') {
    const L = level(); const picked = selOf(); if (!picked.length) return;
    edit(label, () => {
      const nodes = new Map(); const addNode = (p) => nodes.set(`${G.round2(p[0])},${G.round2(p[1])}`, p.slice());
      for (const { kind, obj } of picked) {
        if (kind === 'item' && !obj.locked) { obj.x = G.round2(obj.x + dx); obj.y = G.round2(obj.y + dy); }
        else if (kind === 'label') { obj.x = G.round2(obj.x + dx); obj.y = G.round2(obj.y + dy); }
        else if (kind === 'dim') { obj.a = G.rp(G.add(obj.a, [dx, dy])); obj.b = G.rp(G.add(obj.b, [dx, dy])); }
        else if (kind === 'wall') { addNode(obj.a); addNode(obj.b); }
        else if (kind === 'opening' && picked.length === 1) { const w = M.wallById(L, obj.wall); if (w) obj.at = G.round2(obj.at + G.dot([dx, dy], G.wallDir(w))); }
        else if (kind === 'room') { for (const x of roomWalls(obj.id)) { addNode(x.w.a); addNode(x.w.b); } for (const it of itemsIn(obj.id)) if (!sel.has(it.id)) { it.x = G.round2(it.x + dx); it.y = G.round2(it.y + dy); } obj.at = G.rp(G.add(obj.at, [dx, dy])); }
      }
      for (const p of nodes.values()) G.moveNode(L, p, G.add(p, [dx, dy]));
    }, { merge: true, tidy: false });
  }
  /** Turns the selection: one item turns on the spot; several things turn around their middle. */
  function rotateSelection(deg) {
    const L = level(); const picked = selOf().filter((f) => f.kind !== 'opening' && f.kind !== 'room'); if (!picked.length) return;
    const items = picked.filter((f) => f.kind === 'item');
    if (picked.length === 1 && items.length === 1) { const it = items[0].obj; edit('Turn', () => { it.rot = ((((it.rot || 0) + deg) % 360) + 540) % 360 - 180; }); return; }
    const bb = M.bboxOf(L, picked.map((f) => f.obj.id)); if (!bb) return; const c = [bb.x0 + bb.w / 2, bb.y0 + bb.h / 2];
    const turn = (p) => G.rp(G.add(c, G.rot(G.sub(p, c), deg)));
    edit('Turn', () => {
      const nodes = new Map();
      for (const { kind, obj } of picked) {
        if (kind === 'item') { const p = turn([obj.x, obj.y]); obj.x = p[0]; obj.y = p[1]; obj.rot = ((((obj.rot || 0) + deg) % 360) + 540) % 360 - 180; }
        else if (kind === 'label') { const p = turn([obj.x, obj.y]); obj.x = p[0]; obj.y = p[1]; }
        else if (kind === 'dim') { obj.a = turn(obj.a); obj.b = turn(obj.b); }
        else if (kind === 'wall') { for (const end of ['a', 'b']) nodes.set(`${obj[end][0]},${obj[end][1]}`, obj[end].slice()); }
      }
      for (const p of nodes.values()) G.moveNode(L, p, turn(p));
    }, { tidy: picked.some((f) => f.kind === 'wall') });
  }
  function flipSelection() {
    const items = selOf('item').map((f) => f.obj); if (!items.length) return;
    edit('Flip', () => { for (const it of items) it.flip = !it.flip; });
  }
  /** Copies the selection (walls bring their doors and windows along). */
  function copySel(cut = false) {
    if (!plan) return false; const L = level(); const picked = selOf(); if (!picked.length) return false;
    const ids = new Set(picked.map((f) => f.obj.id)); for (const f of picked) if (f.kind === 'room') { for (const x of roomWalls(f.obj.id)) ids.add(x.w.id); for (const it of itemsIn(f.obj.id)) ids.add(it.id); }
    const walls = L.walls.filter((w) => ids.has(w.id)); const wallIds = new Set(walls.map((w) => w.id));
    clip = structuredClone({ walls, openings: L.openings.filter((o) => wallIds.has(o.wall) || ids.has(o.id)), items: L.items.filter((x) => ids.has(x.id)), labels: L.labels.filter((x) => ids.has(x.id)), dims: L.dims.filter((x) => ids.has(x.id)), from: L.id });
    pasteN = 0;
    if (cut) removeSelection();
    return true;
  }
  function paste({ offset = true } = {}) {
    if (!plan || !clip) return; const L = level(); pasteN++;
    const off = offset && clip.from === L.id ? 50 * pasteN : 0; const mv = (p) => G.rp(G.add(p, [off, off]));
    const made = [];
    edit('Paste', () => {
      const wmap = new Map();
      for (const w of clip.walls) { const n = { ...structuredClone(w), id: mkId(), a: mv(w.a), b: mv(w.b) }; wmap.set(w.id, n.id); L.walls.push(n); made.push(n.id); }
      for (const o of clip.openings) { const wall = wmap.get(o.wall) || (L.walls.some((w) => w.id === o.wall) && !off ? o.wall : null); if (!wall) continue; const n = { ...structuredClone(o), id: M.uid('op'), wall }; L.openings.push(n); made.push(n.id); }
      for (const x of clip.items) { const n = { ...structuredClone(x), id: M.uid('it'), x: G.round2(x.x + off), y: G.round2(x.y + off) }; L.items.push(n); made.push(n.id); }
      for (const x of clip.labels) { const n = { ...structuredClone(x), id: M.uid('lb'), x: x.x + off, y: x.y + off }; L.labels.push(n); made.push(n.id); }
      for (const x of clip.dims) { const n = { ...structuredClone(x), id: M.uid('dm'), a: mv(x.a), b: mv(x.b) }; L.dims.push(n); made.push(n.id); }
    }, { tidy: clip.walls.length > 0 });
    select(made.filter((id) => M.findAny(L, id))); editor.reveal([...sel]);
  }
  function duplicate() { if (copySel()) paste(); }
  function setWallLength(w, v) {
    const L = level(); if (!w || !(v > 5)) return;
    edit('Wall length', () => { const nb = G.rp(G.add(w.a, G.mul(G.wallDir(w), v))); G.moveNode(L, w.b.slice(), nb); }, { tidy: true });
  }
  function addOpeningTo(w, kind, at = null) {
    const L = level(); const len = G.wallLen(w); const o = M.newOpening(kind, w.id, 0, units()); o.w = Math.min(o.w, Math.max(20, len - 8));
    const free = (x) => x - o.w / 2 >= 2 && x + o.w / 2 <= len - 2 && !L.openings.some((p) => p.wall === w.id && Math.abs(p.at - x) < (p.w + o.w) / 2 + 2);
    const want = at ?? len / 2; let best = null;
    for (let d = 0; d <= len; d += 5) { for (const x of [want - d, want + d]) if (free(x)) { best = x; break; } if (best != null) break; }
    if (best == null) { toast(`There is no room for a ${M.OPENINGS[kind].name.toLowerCase()} on this wall.`, { kind: 'warn' }); return null; }
    o.at = G.round2(best);
    edit(`Add ${M.OPENINGS[kind].name.toLowerCase()}`, () => { L.openings.push(o); });
    select([o.id]); learn.signal?.(M.isDoor(o) ? 'floorplan.door' : 'floorplan.window'); return o;
  }
  function splitWall(w, p = null) {
    const L = level(); const at = p ? G.wallAt(w, G.project(p, w.a, w.b).t * G.wallLen(w)) : G.wallAt(w, G.wallLen(w) / 2);
    let ok = false; edit('Split the wall', () => { ok = !!G.splitWall(L, w, at, mkId); });
    if (!ok) toast('This wall is too short to split there.', { kind: 'warn' }); else select([w.id]);
  }
  function setUnits(u) {
    if (!plan || (u !== 'metric' && u !== 'imperial') || plan.units === u) return;
    edit('Units', () => { plan.units = u; }); localStorage.setItem('enterprise.floorplan.units', u); renderOpt();
  }
  function setFloor(r, key, color) { edit('Floor', () => { if (key) { r.floor = key; delete r.floorColor; } if (color) r.floorColor = safeColor(color); }); }

  /* ---------------- Floors (levels) ---------------- */
  const LEVEL_NAMES = ['Ground floor', 'Upper floor', 'Top floor'];
  function setLevel(i) {
    if (!plan || i === plan.li || !plan.levels[i]) return;
    if (editor.editing) editor.commitInline();
    plan.li = i; sel.clear(); sug = null; invalidate(true); shapesC = M.syncRooms(level()); touch();
    renderAll(); if (issues) refreshIssues();
    requestAnimationFrame(() => { const v = st.views?.[viewKey()]; if (v) editor.setView(v); else editor.fit(); });
  }
  function addLevel({ copyWalls = true, under = false } = {}) {
    if (!plan) return; const base = level(); const d = M.defaults(plan.units);
    const at = under ? plan.li : plan.li + 1;
    const name = under && at === 0 ? 'Basement' : plan.levels.length < LEVEL_NAMES.length && !under ? LEVEL_NAMES[plan.levels.length] : `Floor ${plan.levels.length + 1}`;
    edit(under ? 'Add a floor below' : 'Add a floor above', () => {
      const lv = M.newLevel(name, { h: base?.h || d.wallH });
      lv.elev = under ? (base.elev || 0) - (base.h || d.wallH) - SLAB : (base.elev || 0) + (base.h || d.wallH) + SLAB;
      if (copyWalls && base) {
        const outside = base.walls.filter((w) => w.ext); const list = outside.length ? outside : base.walls;
        lv.walls = list.map((w) => ({ ...structuredClone(w), id: mkId() }));
      }
      plan.levels.splice(at, 0, lv); plan.li = at;
    });
    sel.clear(); invalidate(true); renderAll();
    requestAnimationFrame(() => { const v = st.views?.[`${plan.id}:${base.id}`]; if (v) editor.setView(v); else editor.fit(); });
    toast(copyWalls && base.walls.length ? `Added “${name}” with the same outside walls. Draw its rooms inside.` : `Added “${name}”.`, { ms: 3800 });
  }
  async function renameLevel(i) {
    const lv = plan.levels[i]; const v = await ask({ title: 'Rename floor', value: lv.name }); if (v?.trim()) edit('Rename floor', () => { lv.name = v.trim().slice(0, 40); });
  }
  async function deleteLevel(i) {
    if (!plan || plan.levels.length < 2) return; const lv = plan.levels[i];
    const ok = await confirmDialog({ title: `Delete “${lv.name}”?`, message: 'Its walls, rooms and furniture are deleted. You can undo this.', okLabel: 'Delete floor', danger: true }); if (!ok) return;
    edit('Delete floor', () => { plan.levels.splice(i, 1); plan.li = Math.max(0, Math.min(plan.li, plan.levels.length - 1)); });
    sel.clear(); invalidate(true); renderAll(); requestAnimationFrame(() => editor.fit());
  }
  function renderLevels() {
    if (!plan) return; const L = level(); const a = M.areas(L, shapes()); const u = units();
    const btns = plan.levels.map((lv, i) => h('button.fpw-level' + (i === plan.li ? '.on' : ''), { type: 'button', title: `${lv.name} (right-click for more)`, onclick: () => setLevel(i), oncontextmenu: (e) => contextMenu(e, levelMenu(i)) }, icon('layers', 13), h('span', lv.name)));
    const addBtn = h('button.fpw-level', { type: 'button', title: 'Add a floor above this one', onclick: () => addLevel() }, icon('plus', 13), h('span', 'Floor'));
    const n = sel.size; const stat = n ? `${n} selected` : `${plural(a.rooms.length, 'room')} · ${fmtArea(a.total, u)}${plan.levels.length > 1 ? ' on this floor' : ''}`;
    put(levelsBar, ...btns, addBtn, h('span.spacer'), h('span.fpw-stat', stat));
  }
  const levelMenu = (i) => [
    { label: 'Rename…', icon: 'pencil', onClick: () => renameLevel(i) },
    { label: 'Add a floor above (same outside walls)', icon: 'plus', onClick: () => { setLevel(i); addLevel(); } },
    { label: 'Add an empty floor above', icon: 'plus', onClick: () => { setLevel(i); addLevel({ copyWalls: false }); } },
    { label: 'Add a floor below', icon: 'plus', onClick: () => { setLevel(i); addLevel({ under: true }); } }, '-',
    { label: 'Show the floor below faintly', checked: plan.show?.below !== false, onClick: () => edit('Show the floor below', () => { plan.show = { ...(plan.show || {}), below: plan.show?.below === false }; }) }, '-',
    { label: 'Delete this floor…', icon: 'trash-2', danger: true, disabled: plan.levels.length < 2, onClick: () => deleteLevel(i) }];

  /* ---------------- Plan / 3D ---------------- */
  async function ensure3D() {
    if (v3) return v3;
    v3mod ||= await import('./view3d.js');
    v3 = v3mod.createView3D(E); v3.el.style.display = 'none'; center.insertBefore(v3.el, sugBar); return v3;
  }
  async function setMode(m) {
    if (!plan || m === mode) { modeSeg.set(mode); return; }
    if (m === '3d') {
      try { await ensure3D(); } catch (e) { toast(`The 3D view couldn’t start: ${e.message || e}`, { kind: 'error', ms: 6000 }); modeSeg.set('2d'); return; }
      if (editor.editing) editor.commitInline(); if (placing) setPlacing(null);
      mode = '3d'; editor.el.style.display = 'none'; v3.el.style.display = ''; v3.show(); checkBox.style.display = 'none'; learn.signal?.('floorplan.3d');
    } else {
      mode = '2d'; v3?.hide(); if (v3) v3.el.style.display = 'none'; editor.el.style.display = ''; if (issues) checkBox.style.display = ''; editor.render();
      setTimeout(() => editor.el.focus({ preventScroll: true }), 20);
    }
    renderBar(); renderSug();
  }
  async function saveShot() {
    if (!plan) return;
    try { await ensure3D(); if (mode !== '3d') await setMode('3d'); const b = await v3.shot(2); await platform.download(b, `${safeName(plan.title)} 3D.png`); learn.signal?.('floorplan.export'); }
    catch (e) { toast(`Couldn’t save the picture: ${e.message || e}`, { kind: 'error' }); }
  }

  /* ---------------- Furniture suggestions ---------------- */
  function biggestEmptyRoom() {
    const L = level(); const S = shapes(); let best = null;
    for (const r of L.rooms) { const s = S.get(r.id); if (!s) continue; const n = itemsIn(r.id).filter((it) => !ITEMS[it.type]?.above).length; const score = s.area / (1 + n * 3); if (!best || score > best.score) best = { r, score }; }
    return best?.r || null;
  }
  function furnish(roomId, { kind, seed = 1, all = false } = {}) {
    if (!plan) return; const L = level();
    if (mode === '3d') setMode('2d');
    if (all) {
      const rooms = L.rooms.filter((r) => shapes().get(r.id) && !itemsIn(r.id).some((it) => !ITEMS[it.type]?.above)); if (!rooms.length) { toast('Every room already has furniture. Select a room to suggest more for it.'); return; }
      const amount = learn.pref('floorplan.amount', 'balanced'); const items = rooms.flatMap((r) => AI.furnishRoom(L, r.id, shapes(), { seed, amount }));
      sug = { roomId: null, rooms: rooms.map((r) => r.id), seed, items };
    } else {
      // the room asked for, the selected room, the room around a selected piece, or else the biggest empty room
      const around = () => { const it = selOf('item')[0]?.obj; const S = shapes(); return it ? L.rooms.find((x) => { const sh = S.get(x.id); return sh && G.inPoly([it.x, it.y], sh.inner); }) : null; };
      const r = (roomId && M.roomById(L, roomId)) || selOf('room')[0]?.obj || around() || biggestEmptyRoom();
      if (!r) { toast('Draw a room first (walls that close around an area), then furnish it.'); return; }
      const k = kind || AI.roomKind(L, r, shapes().get(r.id));
      const items = AI.furnishRoom(L, r.id, shapes(), { kind: k, seed, amount: learn.pref('floorplan.amount', 'balanced') });
      sug = { roomId: r.id, kind: k, seed, items };
      if (!items.length) toast('Nothing more fits in this room. Make it bigger, or move what is there.', { kind: 'warn' });
    }
    renderSug(); editor.renderOverlay();
    const ids = sug.roomId ? [sug.roomId] : sug.rooms; if (ids?.length) editor.reveal(ids);
  }
  function renderSug() {
    if (!sug || !plan || mode !== '2d') { sugBar.style.display = 'none'; return; }
    const L = level(); const r = sug.roomId ? M.roomById(L, sug.roomId) : null; const n = sug.items.length;
    const kindBtn = r ? h('button.btn.btn-sm', { type: 'button', title: 'What is this room for?', onclick: () => dropdown(kindBtn, Object.entries(AI.KINDS).filter(([k]) => k !== 'hall' || true).map(([k, v]) => ({ label: v.name, icon: v.icon, checked: sug.kind === k, onClick: () => furnish(sug.roomId, { kind: k, seed: 1 }) })), { minWidth: 200 }) }, icon(AI.KINDS[sug.kind]?.icon || 'house', 14), h('span', AI.KINDS[sug.kind]?.name || 'Room'), icon('chevron-down', 12)) : null;
    put(sugBar, icon('sparkles', 16), h('b', n ? `${plural(n, 'piece')} suggested` : 'Nothing fits'), h('span.dim', r ? (r.name ? `for ${r.name}` : 'for this room') : `for ${plural(sug.rooms?.length || 0, 'room')}`), kindBtn,
      button({ label: 'Keep', icon: 'check', size: 'sm', variant: 'primary', disabled: !n, onClick: () => acceptSug() }),
      button({ label: 'Try another', icon: 'shuffle', size: 'sm', onClick: () => furnish(sug.roomId, { kind: sug.kind, seed: sug.seed + 1, all: !sug.roomId }) }),
      iconBtn('x', 'Discard (Esc)', () => { sug = null; renderSug(); editor.renderOverlay(); }));
    sugBar.style.display = '';
  }
  function acceptSug() {
    if (!sug?.items.length) return; const L = level(); const r = sug.roomId ? M.roomById(L, sug.roomId) : null; const made = [];
    edit('Furnish', () => {
      for (const s of sug.items) { const it = { id: M.uid('it'), ...structuredClone(s) }; L.items.push(it); made.push(it.id); }
      if (r && !r.name && AI.KINDS[sug.kind]) r.name = AI.KINDS[sug.kind].name;
    });
    sug = null; renderSug(); select(made); learn.signal?.('floorplan.furnish');
  }

  /* ---------------- Checking the plan ---------------- */
  function refreshIssues() { issues = plan ? AI.checkPlan(plan, level(), shapes()) : null; renderCheck(); editor.render(); }
  function toggleCheck() { if (!plan) return; if (issues) closeCheck(); else { if (mode === '3d') setMode('2d'); refreshIssues(); learn.signal?.('floorplan.check'); } }
  function closeCheck() { issues = null; checkBox.style.display = 'none'; editor.render(); }
  function renderCheck() {
    if (!issues) { checkBox.style.display = 'none'; return; }
    const warns = issues.filter((i) => i.kind === 'warn').length;
    const row = (i) => h('button.fpw-issue' + (i.kind === 'tip' ? '.tip' : ''), { type: 'button', onclick: () => { if (i.ids?.length) select(i.ids.filter((id) => M.findAny(level(), id))); editor.reveal(i.ids?.length ? i.ids : []); } }, icon(i.kind === 'tip' ? 'lightbulb' : 'triangle-alert', 15), h('span', i.text));
    put(checkBox, h('div.fpw-check-h', icon('stethoscope', 15), h('b', issues.length ? (warns ? plural(warns, 'thing') + ' to look at' : 'A few ideas') : 'All good'), h('span.spacer'), iconBtn('refresh-cw', 'Check again', () => refreshIssues()), iconBtn('x', 'Close', () => closeCheck())),
      h('div.fpw-check-list', ...(issues.length ? issues.map(row) : [h('div.fpw-issue.ok', icon('circle-check', 15), h('span', 'No doors hitting furniture, every room has a way in, and the main rooms have windows.'))])));
    checkBox.style.display = mode === '2d' ? '' : 'none';
  }

  /* ---------------- Tracing a picture of a plan ---------------- */
  async function traceImage(file) {
    if (!plan) return;
    if (!file) { const files = await pickFiles({ accept: 'image/*' }); file = files?.[0]; } if (!file) return;
    const rec = await project.assets.add(file, { name: file.name || 'Plan picture', type: 'image' }); const url = await project.assets.url(rec.id);
    const img = new Image(); img.src = url; try { await img.decode(); } catch { toast('That picture couldn’t be opened.', { kind: 'error' }); return; }
    const L = level(); const bb = M.levelBounds(L); const w = img.naturalWidth, hh = img.naturalHeight; const scale = 1500 / Math.max(w, hh); // about 15 m across until it is calibrated
    const c = bb ? [bb.x0 + bb.w / 2, bb.y0 + bb.h / 2] : editor.center();
    edit('Add a picture to trace', () => { L.trace = { asset: rec.id, x: G.round2(c[0] - (w * scale) / 2), y: G.round2(c[1] - (hh * scale) / 2), w, h: hh, scale, opacity: 0.5 }; });
    editor.fit(); setTool('calibrate');
    toast('Now set the scale: click the two ends of a wall (or anything) whose real length you know.', { ms: 7000 });
  }
  async function calibrated(a, b) {
    const L = level(); const d = G.dist(a, b); const u = units();
    if (!L.trace) { toast(`That is ${fmtLen(d, u, { precise: true })}.`); setTool('select'); return; }
    const v = await ask({ title: 'How long is that in real life?', label: 'Real length', placeholder: u === 'imperial' ? 'like 12 ft 6 in' : 'like 4.2 m', value: '' });
    setTool('select'); if (!v?.trim()) return;
    const real = parseLen(v, u, { plain: u === 'imperial' ? 'ft' : 'm' }); if (!(real > 1)) { toast('Type a length like 4.2 m or 12 ft 6 in.', { kind: 'warn' }); return; }
    const k = real / d; const t = L.trace;
    edit('Set the picture’s scale', () => { t.x = G.round2(a[0] + (t.x - a[0]) * k); t.y = G.round2(a[1] + (t.y - a[1]) * k); t.scale *= k; t.scaled = true; });
    editor.fit(); toast('The picture is to scale. Trace its walls with the wall tool (W).', { kind: 'ok', ms: 4500 });
  }
  async function warmTrace() {
    if (!plan) return; let fresh = false;
    for (const lv of plan.levels) if (lv.trace?.asset && !project.assets.urlSync(lv.trace.asset)) { try { await project.assets.url(lv.trace.asset); fresh = true; } catch { /* the picture is gone */ } }
    if (fresh) editor.render();
  }

  /* ---------------- The canvas menu ---------------- */
  function canvasMenu(e, hit, p) {
    if (!plan) return; const L = level(); const o = hit?.obj; const items = [];
    if (hit?.kind === 'room') {
      items.push({ label: 'Name the room…', icon: 'pencil', onClick: () => editor.renameRoom(o) },
        { label: 'Furnish this room', icon: 'sofa', onClick: () => furnish(o.id) },
        { label: 'Floor', icon: 'layers', submenu: Object.entries(FLOORS).map(([k, f]) => ({ label: f.name, checked: o.floor === k, onClick: () => setFloor(o, k) })) },
        { label: 'Add furniture here', icon: 'armchair', submenu: ['sofa', 'bed-double', 'dining-set-4', 'desk', 'wardrobe', 'bookshelf', 'plant', 'rug'].map((t) => ({ label: ITEMS[t].name, onClick: () => addItemAt(t, p) })) }, '-',
        { label: 'Select its walls', icon: 'wall-draw', onClick: () => select(roomWalls(o.id).map((x) => x.w.id)) },
        { label: 'Select its furniture', icon: 'armchair', disabled: !itemsIn(o.id).length, onClick: () => select(itemsIn(o.id).map((x) => x.id)) });
    } else if (hit?.kind === 'wall') {
      items.push({ label: 'Add a door here', icon: 'door-open', onClick: () => addOpeningTo(o, doorKind, G.project(p, o.a, o.b).t * G.wallLen(o)) },
        { label: 'Add a window here', icon: 'window-frame', onClick: () => addOpeningTo(o, winKind, G.project(p, o.a, o.b).t * G.wallLen(o)) },
        { label: 'Split the wall here', icon: 'scissors', onClick: () => splitWall(o, p) },
        { label: o.ext ? 'Make it an inside wall' : 'Make it an outside wall', icon: o.ext ? 'wall-draw' : 'house', onClick: () => edit('Wall kind', () => { if (o.ext) { delete o.ext; o.t = plan.wallT; } else { o.ext = true; o.t = plan.extT; } }, { tidy: true }) });
    } else if (hit?.kind === 'opening') {
      if (M.isDoor(o) && o.kind !== 'opening') items.push({ label: 'Open the other way', icon: 'flip-vertical-2', onClick: () => edit('Flip the door', () => { o.flip = !o.flip; }) }, { label: 'Hinge on the other side', icon: 'flip-horizontal-2', onClick: () => edit('Swap the hinge', () => { o.hinge = o.hinge === 'end' ? 'start' : 'end'; }) });
      items.push({ label: 'Change to', icon: 'replace', submenu: (M.isDoor(o) ? DOOR_KINDS : WINDOW_KINDS).map((k) => ({ label: M.OPENINGS[k].name, checked: o.kind === k, onClick: () => edit('Change', () => { const d = M.newOpening(k, o.wall, o.at, units()); o.kind = k; o.h = d.h; o.sill = d.sill; }) })) });
    } else if (hit?.kind === 'item') {
      items.push({ label: 'Turn left 90°', icon: 'rotate-ccw', shortcut: '[', onClick: () => rotateSelection(-90) }, { label: 'Turn right 90°', icon: 'rotate-cw', shortcut: ']', onClick: () => rotateSelection(90) },
        { label: 'Flip', icon: 'flip-horizontal-2', shortcut: 'F', onClick: () => flipSelection() },
        { label: o.locked ? 'Unlock' : 'Lock in place', icon: o.locked ? 'lock-open' : 'lock', onClick: () => edit(o.locked ? 'Unlock' : 'Lock', () => { if (o.locked) delete o.locked; else o.locked = true; }) });
    } else if (hit?.kind === 'label') items.push({ label: 'Edit text', icon: 'pencil', onClick: () => editor.editLabel(o) });
    if (sel.size) items.push('-', { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', onClick: () => copySel(true) }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: () => copySel() },
      { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', disabled: [...sel].every((id) => M.findAny(L, id)?.kind === 'opening'), onClick: duplicate }, { label: 'Delete', icon: 'trash-2', shortcut: 'Del', danger: true, onClick: removeSelection });
    else items.push({ label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip, onClick: () => paste() }, { label: 'Add text here', icon: 'type', onClick: () => addTextAt(p) },
      { label: 'Furnish every empty room', icon: 'sofa', disabled: !L.rooms.length, onClick: () => furnish(null, { all: true }) }, '-',
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => select(allIds()) }, { label: 'Fit the plan to the window', icon: 'scan', shortcut: 'Ctrl+0', onClick: () => editor.fit() });
    if (sel.size) items.push({ label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection });
    contextMenu(e, items.filter((x, i, a) => x !== '-' || (i > 0 && a[i - 1] !== '-')));
  }
  function addItemAt(type, p) {
    const L = level(); const it = newItem(type, p[0], p[1], units()); it.id ||= M.uid('it');
    const hit = L.rooms.find((r) => { const s = shapes().get(r.id); return s && G.inPoly(p, s.inner); });
    const spot = hit ? AI.spotFor(L, hit.id, shapes(), type) : null; if (spot && G.dist([spot.x, spot.y], p) < 250) Object.assign(it, spot, { id: it.id, type });
    edit(`Add ${itemName(it).toLowerCase()}`, () => { L.items.push(it); }); select([it.id]); learn.signal?.('floorplan.item');
  }
  function addTextAt(p) {
    const lb = { id: M.uid('lb'), x: G.round2(p[0]), y: G.round2(p[1]), text: 'Text' };
    edit('Add text', () => { level().labels.push(lb); }); select([lb.id]); editor.editLabel(lb);
  }

  /* ---------------- Start screen ---------------- */
  const thumbs = new Map(); const tplThumbs = new Map();
  function planThumb(p, lv = p.levels[0]) {
    if (!lv || (!lv.walls.length && !lv.items.length)) return '';
    try { const { svg } = planSVGDocument(p, lv, M.roomShapes(lv), { scale: 0.45, pad: 30, show: { dims: false, labels: false, area: false } }); return svgURL(svgText(svg)); } catch (e) { console.warn('floor plan thumbnail', e); return ''; }
  }
  function thumbOf(p) { const c = thumbs.get(p.id); if (c && c.u === p.updated) return c.url; const url = planThumb(p, p.levels.find((l) => l.walls.length) || p.levels[0]); thumbs.set(p.id, { u: p.updated, url }); return url; }
  function tplThumb(t) { if (!tplThumbs.has(t.id)) { let url = ''; try { url = t.id === 'blank' ? '' : planThumb(buildTemplate(t, { units: 'metric' })); } catch (e) { console.warn('template', t.id, e); } tplThumbs.set(t.id, url); } return tplThumbs.get(t.id); }
  const thumbBox = (url, fallback) => h('div.fps-thumb', url ? h('img', { src: url, alt: '', draggable: false }) : fallback || h('div.fps-blank', icon('plus', 26)));
  function planMeta(p) { const lv = p.levels[0]; const S = M.roomShapes(lv); const a = M.areas(lv, S); return `${plural(a.rooms.length, 'room')}${a.total ? ` · ${fmtArea(a.total, p.units)}` : ''}${p.levels.length > 1 ? ` · ${plural(p.levels.length, 'floor')}` : ''} · ${fmtDate(p.updated)}`; }
  function drawStart() {
    const inp = h('input.fps-ask-in', { placeholder: 'Describe a place, like “3 bedroom house with an office and a garage”', spellcheck: true });
    const go = () => { const v = inp.value.trim(); if (v) planFromText(v); else inp.focus(); };
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') go(); });
    const unitSeg = segmented({ cls: 'fps-units', value: prefUnits(), onChange: (v) => localStorage.setItem('enterprise.floorplan.units', v), options: [{ value: 'metric', label: 'Metres' }, { value: 'imperial', label: 'Feet and inches' }] });
    const card = (p) => h('button.fps-doc', { type: 'button', onclick: () => openPlan(p.id), oncontextmenu: (e) => contextMenu(e, [
      { label: 'Open', icon: 'floor-plan', onClick: () => openPlan(p.id) },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const v = await ask({ title: 'Rename plan', value: p.title }); if (v?.trim()) { p.title = v.trim().slice(0, 120); p.updated = Date.now(); project.touch('floorplan'); drawStart(); } } },
      { label: 'Make a copy', icon: 'copy', onClick: () => { st.plans.unshift(M.clonePlan(p)); project.touch('floorplan'); drawStart(); } },
      { label: 'Save as a file', icon: 'file-down', onClick: () => saveFile(p) }, '-',
      { label: 'Delete…', icon: 'trash-2', danger: true, onClick: () => deletePlan(p) }]) },
    thumbBox(thumbOf(p), h('div.fps-blank', icon('floor-plan', 26))), h('div.fps-meta', h('b', p.title), h('span.dim', planMeta(p))));
    const tpl = (t) => h('button.fps-tpl', { type: 'button', onclick: () => newFromTemplate(t), title: t.desc }, thumbBox(tplThumb(t)), h('div.fps-meta', h('b', t.name), h('span.dim', t.desc)));
    put(start, h('div.fps-in',
      h('div.fps-hero', h('div.fps-logo', icon('floor-plan', 28)), h('div', h('h1', 'Enterprise Floor Plan'), h('p', 'Draw homes, flats and offices to scale. Furnish them, check them, and walk through them in 3D.'))),
      h('div.fps-ask', icon('wand-sparkles', 18), inp, button({ label: 'Plan it', icon: 'sparkles', variant: 'primary', onClick: go })),
      h('div.fps-chips', ...EXAMPLES.map((x) => h('button.fps-chip', { type: 'button', onclick: () => planFromText(x) }, x))),
      h('div.fps-hint', ai.hasAny('chat') ? 'Your AI model lists the rooms; Enterprise lays them out, adds doors, windows and furniture. You change anything you like.' : 'Enterprise lays out the rooms, doors, windows and furniture on this device (no AI model needed). You change anything you like.'),
      st.plans.length ? h('div.fps-sec', h('div.fps-sech', h('h2', 'Your plans')), h('div.fps-docs', ...st.plans.map(card))) : null,
      h('div.fps-sec', h('div.fps-sech', h('h2', 'Start from a template'), unitSeg, h('span.spacer'),
        button({ label: 'Open a file', icon: 'folder-open', size: 'sm', variant: 'ghost', title: 'An Enterprise floor plan file (.fplan), or a picture of a plan to trace', onClick: () => importFile() }),
        button({ label: 'Trace a picture', icon: 'image-plus', size: 'sm', variant: 'ghost', title: 'Put a picture of a plan under a new drawing and trace its walls', onClick: () => traceNew() })),
      h('div.fps-tpls', ...TEMPLATES.map(tpl)))));
  }
  function openPlan(id) {
    const i = st.plans.findIndex((x) => x.id === id); if (i < 0) { showStart(); return; }
    if (editor.editing) editor.commitInline();
    plan = st.plans[i] = M.normalizePlan(st.plans[i]); persistActive(plan.id);
    sel.clear(); history.clear(); tool = 'select'; placing = null; sug = null; issues = null; invalidate(true); shapesC = M.syncRooms(level());
    start.style.display = 'none'; work.style.display = ''; checkBox.style.display = 'none';
    if (mode === '3d') { mode = '2d'; v3?.hide(); if (v3) v3.el.style.display = 'none'; editor.el.style.display = ''; }
    editor.toolChanged(); renderAll(); warmTrace();
    requestAnimationFrame(() => { const v = st.views?.[viewKey()]; if (v) editor.setView(v); else editor.fit(); });
    setTimeout(() => editor.el.focus({ preventScroll: true }), 30);
  }
  function showStart() {
    if (editor.editing) editor.commitInline();
    if (mode === '3d') { mode = '2d'; v3?.hide(); if (v3) v3.el.style.display = 'none'; editor.el.style.display = ''; }
    plan = null; sel.clear(); history.clear(); persistActive(null); sug = null; issues = null; placing = null;
    work.style.display = 'none'; start.style.display = ''; drawStart();
  }
  function addPlan(p) { st.plans.unshift(p); project.touch('floorplan'); openPlan(p.id); return p; }
  function newFromTemplate(t, { title } = {}) {
    const p = buildTemplate(t, { units: prefUnits(), title }); addPlan(p);
    if (t.id !== 'blank') toast(`“${t.name}” is ready. Drag walls and furniture to change it, or add more from the panel on the left.`, { ms: 5000 });
    learn.signal?.('floorplan.template'); return p;
  }
  async function deletePlan(p) {
    if (!p) return; const ok = await confirmDialog({ title: `Delete “${p.title}”?`, message: 'The plan and all its floors are deleted.', okLabel: 'Delete plan', danger: true }); if (!ok) return;
    const i = st.plans.indexOf(p); st.plans.splice(i, 1); project.touch('floorplan'); if (plan === p) showStart(); else drawStart();
    toast(`Deleted “${p.title}”.`, { action: { label: 'Undo', onClick: () => { st.plans.splice(i, 0, p); project.touch('floorplan'); openPlan(p.id); } } });
  }
  async function traceNew(file) { const p = M.newPlan('Traced plan', { units: prefUnits() }); addPlan(p); await traceImage(file); }

  /* ---------------- Plans from a description ---------------- */
  async function planFromText(text, { asNew = true } = {}) {
    let prog = null; const u = plan?.units || prefUnits();
    if (ai.hasAny('chat')) {
      const pr = progress({ title: 'Planning the rooms…' });
      try { prog = AI.readProgram(await ai.complete(AI.programPrompt(text), { temperature: 0.3, maxTokens: 1400, signal: pr.signal })); }
      catch (e) { if (pr.cancelled) { pr.close(); return null; } console.warn('floor plan AI', e); }
      pr.close();
    }
    if (!prog) prog = AI.parseDescription(text);
    if (!prog) { toast('Describe a home or a workplace, like “2 bedroom apartment” or “office for 10 people”.', { kind: 'warn', ms: 5000 }); return null; }
    if (prog.template) { const t = TEMPLATES.find((x) => x.id === prog.template); return t ? newFromTemplate(t) : null; }
    const p = AI.layoutProgram(prog, { units: u, amount: learn.pref('floorplan.amount', 'balanced') }); if (!p) { toast('That couldn’t be planned. Try naming the rooms, like “kitchen, two bedrooms and a bathroom”.', { kind: 'warn' }); return null; }
    void asNew; addPlan(p);
    toast(`Planned “${p.title}”. It is a first idea: drag walls to change room sizes, and swap any furniture.`, { kind: 'ok', ms: 6000 });
    learn.signal?.('floorplan.describe'); return p;
  }
  function describeDialog() {
    const ta = h('textarea.fpd-in', { placeholder: 'Like “a 3 bedroom house with 2 bathrooms, an open kitchen and a garage, about 150 m²”', spellcheck: true });
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    const m = modal({ title: 'Plan from a description', icon: 'wand-sparkles', width: 520, body: h('div', ta, h('div.fpd-note', 'You get a new plan with walls, doors, windows and furniture. It is a starting point: change anything you like.')),
      actions: [{ label: 'Cancel' }, { label: 'Plan it', primary: true, onClick: () => { const v = ta.value.trim(); if (!v) return false; planFromText(v); return true; } }] });
    void m; setTimeout(() => ta.focus(), 40);
  }
  const aiMenu = () => [
    { label: 'Furnish the selected room', icon: 'sofa', disabled: !plan || !level()?.rooms.length, onClick: () => furnish() },
    { label: 'Furnish every empty room', icon: 'sofa', disabled: !plan || !level()?.rooms.length, onClick: () => furnish(null, { all: true }) },
    { label: 'Check the plan', icon: 'stethoscope', disabled: !plan, onClick: () => { if (!issues) toggleCheck(); else refreshIssues(); } },
    { label: 'Name the unnamed rooms', icon: 'tag', disabled: !plan || !level()?.rooms.some((r) => !r.name), onClick: () => nameRooms() }, '-',
    { label: 'New plan from a description…', icon: 'wand-sparkles', onClick: () => describeDialog() },
    { label: 'Describe this plan in words', icon: 'file-text', disabled: !plan, onClick: () => { const text = AI.describePlan(plan, level(), shapes()); shell.send?.('writings', { kind: 'text', text, title: plan.title }); } },
    { label: 'Ask the AI about this plan', icon: 'message-square', disabled: !plan, onClick: () => shell.toggleAI?.(true) }];
  function nameRooms() {
    const L = level(); const S = shapes(); const named = [];
    edit('Name rooms', () => { for (const r of L.rooms) if (!r.name && S.get(r.id)) { r.name = M.guessRoomName(L, S.get(r.id), ITEMS); named.push(r.name); } });
    toast(named.length ? `Named ${plural(named.length, 'room')} from what is in them. Double-click a name to change it.` : 'Every room has a name.');
  }

  /* ---------------- Exporting ---------------- */
  const exportMenu = () => [
    { header: 'Picture' }, { label: 'PNG image', icon: 'file-image', onClick: () => exportAs('png') }, { label: 'SVG (sharp at any size)', icon: 'file-code', onClick: () => exportAs('svg') },
    { label: 'PDF to print (every floor)', icon: 'file-text', onClick: () => exportAs('pdf') },
    { header: '3D' }, { label: 'Picture of the 3D view', icon: 'camera', onClick: () => saveShot() }, { label: '3D model (.glb)', icon: 'box', onClick: () => exportAs('glb') }, { label: '3D model (.obj)', icon: 'box', onClick: () => exportAs('obj') },
    { header: 'Plan file' }, { label: 'Floor plan file (.fplan)', icon: 'file-down', onClick: () => saveFile(plan) },
    { header: 'Send to' }, ...sendTargets().map((s) => ({ label: s.label, icon: 'send', onClick: s.run }))];
  function levelSVG(lv = level(), { scale = 1.2 } = {}) {
    const S = lv === level() ? shapes() : M.roomShapes(lv);
    return planSVGDocument(plan, lv, S, { scale, title: plan.levels.length > 1 ? `${plan.title}: ${lv.name}` : plan.title });
  }
  async function planPNG({ scale = 2, lv = level() } = {}) {
    const { svg, width, height } = levelSVG(lv, { scale: 1.2 }); const url = URL.createObjectURL(new Blob([svgText(svg)], { type: 'image/svg+xml' }));
    try {
      const img = new Image(); img.src = url; await img.decode();
      const k = Math.min(scale, Math.sqrt(48e6 / Math.max(1, width * height))); const W = Math.round(width * k), H = Math.round(height * k);
      const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H); x.drawImage(img, 0, 0, W, H);
      return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the picture.'))), 'image/png'));
    } finally { URL.revokeObjectURL(url); }
  }
  async function exportAs(kind) {
    if (!plan) return; const L = level(); const name = safeName(plan.title) + (plan.levels.length > 1 && kind !== 'pdf' && kind !== 'glb' && kind !== 'obj' ? ` - ${safeName(L.name)}` : '');
    if (!L.walls.length && !L.items.length && kind !== 'glb' && kind !== 'obj') { toast('This floor is empty.', { kind: 'warn' }); return; }
    try {
      if (kind === 'png') await platform.download(await planPNG(), `${name}.png`);
      else if (kind === 'svg') await platform.download(new Blob([svgText(levelSVG().svg)], { type: 'image/svg+xml' }), `${name}.svg`);
      else if (kind === 'pdf') {
        const imperial = plan.units === 'imperial'; const page = imperial ? { width: 11, height: 8.5 } : { width: 11.69, height: 8.27 };
        const pages = plan.levels.filter((lv) => lv.walls.length || lv.items.length).map((lv) => `<div class="pg"><img src="${svgURL(svgText(levelSVG(lv).svg))}"></div>`).join('');
        const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page { size: ${page.width}in ${page.height}in; margin: 0; } html, body { margin: 0; padding: 0; background: #fff; } .pg { width: ${page.width}in; height: ${page.height}in; box-sizing: border-box; padding: 0.45in; display: flex; align-items: center; justify-content: center; break-after: page; overflow: hidden; } .pg img { max-width: 100%; max-height: 100%; }</style></head><body>${pages}</body></html>`;
        await platform.savePDF(html, `${safeName(plan.title)}.pdf`, { pageSize: page });
      } else if (kind === 'glb' || kind === 'obj') {
        await ensure3D(); const b = kind === 'glb' ? await v3.exportGLB() : v3.exportOBJ(); await platform.download(b, `${safeName(plan.title)}.${kind}`);
      }
      learn.signal?.('floorplan.export');
    } catch (e) { toast(`Couldn’t export: ${e.message || e}`, { kind: 'error', ms: 6000 }); }
  }
  /** The plan as a file anyone with Enterprise can open (pictures being traced travel inside it). */
  async function saveFile(p) {
    if (!p) return; const copy = structuredClone(p);
    for (const lv of copy.levels) if (lv.trace?.asset) { try { const b = await project.assets.blob(lv.trace.asset); if (b) lv.trace.data = await blobToDataURL(b); } catch { /* picture is gone */ } delete lv.trace.asset; }
    await platform.download(new Blob([JSON.stringify({ type: 'enterprise-floorplan', v: M.VERSION, plan: copy })], { type: 'application/json' }), `${safeName(p.title)}.fplan`);
  }
  async function readPlanFile(file) {
    let j; try { j = JSON.parse(await file.text()); } catch { throw new Error('This file isn’t a floor plan.'); }
    const raw = j?.type === 'enterprise-floorplan' ? j.plan : j; if (!raw || !Array.isArray(raw.levels)) throw new Error('This file isn’t an Enterprise floor plan.');
    const p = M.normalizePlan(structuredClone(raw)); p.id = M.uid('fp'); p.created = p.updated = Date.now();
    for (const lv of p.levels) {
      lv.id = M.uid('lv'); const t = lv.trace;
      if (t?.data && /^data:image\/(png|jpeg|webp|gif);base64,/.test(t.data)) { try { const blob = await (await fetch(t.data)).blob(); const rec = await project.assets.add(blob, { name: 'Plan picture', type: 'image' }); t.asset = rec.id; } catch { delete lv.trace; } delete t.data; }
      else if (t) delete lv.trace;
    }
    return p;
  }
  async function importFile(list) {
    const files = list || (await pickFiles({ accept: FILE_ACCEPT })); const f = files?.[0]; if (!f) return false;
    try {
      if (f.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name)) { if (plan && work.style.display !== 'none') await traceImage(f); else await traceNew(f); return true; }
      const p = await readPlanFile(f); addPlan(p); toast(`Opened “${p.title}”.`, { kind: 'ok' }); return true;
    } catch (e) { toast(e.message || String(e), { kind: 'error', ms: 6000 }); return false; }
  }
  const sendTargets = () => (plan && level()?.walls.length ? [
    { app: 'presents', label: 'Put this plan on a slide', run: async () => shell.send('presents', { kind: 'image', blob: await planPNG(), name: plan.title }) },
    { app: 'writings', label: 'Put this plan in a document', run: async () => shell.send('writings', { kind: 'image', blob: await planPNG(), name: plan.title }) },
    { app: 'design', label: 'Use this plan in a design', run: async () => shell.send('design', { kind: 'image', blob: await planPNG(), name: plan.title }) },
    { app: 'photo', label: 'Edit this plan as a picture in Photo', run: async () => shell.send('photo', { kind: 'image', blob: await planPNG(), name: plan.title }) },
    { app: '3d', label: 'Open this plan as a model in 3D', run: async () => { await ensure3D(); const blob = await v3.exportGLB(); const rec = await project.assets.add(blob, { name: `${safeName(plan.title)}.glb`, type: 'model' }); shell.send('3d', { kind: 'asset', assetId: rec.id }); } },
  ] : []);

  /* ---------------- Tools for the AI assistant ---------------- */
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.name || a.title || a.type || a.room || a.kind || (Array.isArray(a.rooms) ? plural(a.rooms.length, 'room') : '') });
  const num = (v) => (Number.isFinite(+v) ? +v : null);
  const needPlan = (title) => { if (!plan) addPlan(M.newPlan(title || 'Untitled plan', { units: prefUnits() })); return level(); };
  function findRoom(ref) {
    const L = level(); if (!L || ref == null) return null; const s = String(ref).trim().toLowerCase();
    return M.roomById(L, String(ref).trim()) || L.rooms.find((r) => (r.name || '').toLowerCase() === s) || L.rooms.find((r) => (r.name || '').toLowerCase().includes(s)) || null;
  }
  const roomOut = (r) => { const s = shapes().get(r.id); const b = s ? G.bounds(s.inner) : null; return { id: r.id, name: r.name || '', area_m2: s ? Math.round(s.area / 1e3) / 10 : 0, x: b && Math.round(b.x0), y: b && Math.round(b.y0), w: b && Math.round(b.w), d: b && Math.round(b.h), floor: r.floor || null }; };
  const itemOut = (it) => ({ id: it.id, type: it.type, name: itemName(it), x: Math.round(it.x), y: Math.round(it.y), w: Math.round(it.w), d: Math.round(it.d), rot: Math.round(it.rot || 0) });
  const aiTools = () => [
    T('floorplan_read', 'Read the floor plan', 'Read the open floor plan: rooms (with ids, sizes in cm and positions), walls, doors and windows, and furniture. Lengths are centimetres; x grows to the right and y grows down.', {}, async () => {
      if (!plan) return { error: 'No floor plan is open. Use floorplan_from_rooms to make one.' }; const L = level();
      return { title: plan.title, units: plan.units, floor: L.name, floors: plan.levels.map((l) => l.name), rooms: L.rooms.map(roomOut), walls: L.walls.length, openings: L.openings.slice(0, 120).map((o) => ({ id: o.id, kind: o.kind, wall: o.wall, at: Math.round(o.at), w: Math.round(o.w) })), furniture: L.items.slice(0, 200).map(itemOut) };
    }, [], false),
    T('floorplan_from_rooms', 'Plan a home or workplace', 'Make a new floor plan from a list of rooms. The planner lays them out with a hall, doors, windows and furniture. kind is one of: ' + Object.keys(AI.KINDS).filter((k) => k !== 'hall').join(', ') + '. area is in square metres.', {
      title: { type: 'string' }, rooms: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, kind: { type: 'string' }, area: { type: 'number' } }, required: ['name'] } } }, async (a) => {
      const p = AI.layoutProgram({ title: a.title || 'New plan', rooms: Array.isArray(a.rooms) ? a.rooms : [] }, { units: plan?.units || prefUnits(), amount: learn.pref('floorplan.amount', 'balanced') }); if (!p) return { error: 'Give at least one room with a name.' };
      if (a.title) p.title = String(a.title).slice(0, 80); addPlan(p); return { ok: true, rooms: level().rooms.map(roomOut) };
    }, ['rooms']),
    T('floorplan_add_room', 'Add a room', 'Draw a rectangular room. x and y are the top-left inside corner in cm; w and d are the inside width and depth in cm. outside: true makes its walls outside walls.', {
      name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, d: { type: 'number' }, outside: { type: 'boolean' } }, async (a) => {
      const L = needPlan(); const w = num(a.w), d = num(a.d); if (!(w >= 50 && d >= 50)) return { error: 'w and d must be at least 50 cm.' };
      const ext = a.outside ?? !L.walls.length; const t = ext ? plan.extT : plan.wallT; const bb = M.levelBounds(L);
      const x = num(a.x) ?? (bb ? bb.x1 + t : 0), y = num(a.y) ?? (bb ? bb.y0 + t : 0);
      const pts = [[x - t / 2, y - t / 2], [x + w + t / 2, y - t / 2], [x + w + t / 2, y + d + t / 2], [x - t / 2, y + d + t / 2]].map(G.rp);
      edit('AI added a room', () => { G.addLoop(L, pts, { t, ...(ext ? { ext: true } : {}) }, { mkId }); });
      const c = [x + w / 2, y + d / 2]; const r = level().rooms.find((rr) => { const s = shapes().get(rr.id); return s && G.inPoly(c, s.inner); });
      if (r && a.name) edit('AI named a room', () => { r.name = String(a.name).slice(0, 40); });
      if (r) { select([r.id]); editor.reveal([r.id]); } return r ? { ok: true, room: roomOut(r) } : { ok: true, note: 'The walls were drawn, but they do not close a room.' };
    }, ['w', 'd']),
    T('floorplan_add_opening', 'Add a door or window', 'Add a door or window. Give a room and a side (top, bottom, left, right), or a point x, y on a wall in cm. kind: ' + Object.keys(M.OPENINGS).join(', ') + '.', {
      kind: { type: 'string' }, room: { type: 'string' }, side: { type: 'string', enum: ['top', 'bottom', 'left', 'right'] }, x: { type: 'number' }, y: { type: 'number' } }, async (a) => {
      if (!plan) return { error: 'No floor plan is open.' }; const L = level(); const kind = M.OPENINGS[a.kind] ? a.kind : 'door';
      let wall = null, at = null;
      if (num(a.x) != null && num(a.y) != null) { const p = [+a.x, +a.y]; let best = null; for (const w of L.walls) { const pr = G.project(p, w.a, w.b); if (!best || pr.d < best.d) best = { w, d: pr.d, t: pr.t }; } if (best && best.d < 60) { wall = best.w; at = best.t * G.wallLen(best.w); } }
      else { const r = findRoom(a.room); if (!r) return { error: 'Name a room, or give x and y on a wall.' }; const s = shapes().get(r.id); const b = G.bounds(s.inner); const side = a.side || 'top';
        const target = { top: [b.x0 + b.w / 2, b.y0], bottom: [b.x0 + b.w / 2, b.y1], left: [b.x0, b.y0 + b.h / 2], right: [b.x1, b.y0 + b.h / 2] }[side] || [b.x0 + b.w / 2, b.y0];
        let best = null; for (const x of roomWalls(r.id)) { const pr = G.project(target, x.w.a, x.w.b); if (!best || pr.d < best.d) best = { w: x.w, d: pr.d, t: pr.t }; } if (best) { wall = best.w; at = best.t * G.wallLen(best.w); } }
      if (!wall) return { error: 'No wall is there.' }; const o = addOpeningTo(wall, kind, at); return o ? { ok: true, id: o.id } : { error: 'There is no room on that wall.' };
    }, ['kind']),
    T('floorplan_add_furniture', 'Add furniture', 'Add a piece of furniture or a fitting. Give a room to find a good spot for it, or x, y (its middle, in cm) and rot (degrees). type is one of: ' + Object.keys(ITEMS).join(', ') + '.', {
      type: { type: 'string' }, room: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rot: { type: 'number' } }, async (a) => {
      if (!plan) return { error: 'No floor plan is open.' }; const L = level(); if (!ITEMS[a.type]) return { error: `Unknown type “${a.type}”.` };
      let it = null;
      if (num(a.x) != null && num(a.y) != null) it = newItem(a.type, +a.x, +a.y, units(), num(a.rot) != null ? { rot: +a.rot } : {});
      else { const r = findRoom(a.room) || selOf('room')[0]?.obj; if (!r) return { error: 'Name a room or give x and y.' }; const s = AI.spotFor(L, r.id, shapes(), a.type, { seed: L.items.length + 1 }); if (!s) return { error: `A ${ITEMS[a.type].name.toLowerCase()} doesn’t fit in ${r.name || 'that room'} any more.` }; it = { ...newItem(a.type, s.x, s.y, units()), ...s }; }
      it.id = M.uid('it'); edit(`AI added ${itemName(it).toLowerCase()}`, () => { L.items.push(it); }); select([it.id]); editor.reveal([it.id]); return { ok: true, item: itemOut(it) };
    }, ['type']),
    T('floorplan_move', 'Move or resize something', 'Move, turn or resize furniture or text by id: x, y (new middle, cm), rot (degrees), w, d (cm). For walls give dx, dy to slide the wall.', {
      id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rot: { type: 'number' }, w: { type: 'number' }, d: { type: 'number' }, dx: { type: 'number' }, dy: { type: 'number' } }, async (a) => {
      if (!plan) return { error: 'No floor plan is open.' }; const L = level(); const f = M.findAny(L, String(a.id || '')); if (!f) return { error: 'Nothing has that id. Use floorplan_read for ids.' };
      const o = f.obj;
      if (f.kind === 'wall') { const dx = num(a.dx) || 0, dy = num(a.dy) || 0; edit('AI moved a wall', () => G.moveWall(L, o, dx, dy), { tidy: true }); return { ok: true }; }
      if (f.kind !== 'item' && f.kind !== 'label') return { error: 'Only furniture, text and walls can be moved this way.' };
      edit('AI moved', () => { if (num(a.x) != null) o.x = +a.x; if (num(a.y) != null) o.y = +a.y; if (num(a.dx) != null) o.x += +a.dx; if (num(a.dy) != null) o.y += +a.dy; if (f.kind === 'item') { if (num(a.rot) != null) o.rot = +a.rot; if (num(a.w) > 0) o.w = +a.w; if (num(a.d) > 0) o.d = +a.d; } });
      return { ok: true, item: f.kind === 'item' ? itemOut(o) : { id: o.id } };
    }, ['id']),
    T('floorplan_delete', 'Delete things', 'Delete furniture, doors, windows, walls, text or rooms by id.', { ids: { type: 'array', items: { type: 'string' } } }, async (a) => {
      if (!plan) return { error: 'No floor plan is open.' }; const L = level(); const ids = (a.ids || []).map(String).filter((id) => M.findAny(L, id)); if (!ids.length) return { error: 'None of those ids are on this floor.' };
      select(ids); removeSelection(); return { ok: true, deleted: ids.length };
    }, ['ids']),
    T('floorplan_rename_room', 'Name a room', 'Give a room a name.', { room: { type: 'string' }, name: { type: 'string' } }, async (a) => {
      const r = findRoom(a.room); if (!r) return { error: 'No room like that. Use floorplan_read for room ids.' }; edit('AI named a room', () => { r.name = String(a.name || '').slice(0, 40); }); return { ok: true };
    }, ['room', 'name']),
    T('floorplan_set_floor', 'Change a room’s floor', 'Change the floor finish of a room. floor is one of: ' + Object.keys(FLOORS).join(', ') + '. Or give color as #rrggbb.', { room: { type: 'string' }, floor: { type: 'string' }, color: { type: 'string' } }, async (a) => {
      const r = findRoom(a.room); if (!r) return { error: 'No room like that.' }; if (!FLOORS[a.floor] && !/^#[0-9a-f]{6}$/i.test(a.color || '')) return { error: 'Give a floor from the list or a #rrggbb color.' };
      setFloor(r, FLOORS[a.floor] ? a.floor : null, a.color); return { ok: true };
    }, ['room']),
    T('floorplan_furnish', 'Suggest furniture', 'Show furniture suggestions for a room. The person sees them on the plan and chooses Keep or Try another; nothing is added until they keep it. kind (optional) is what the room is for: ' + Object.keys(AI.KINDS).join(', ') + '.', { room: { type: 'string' }, kind: { type: 'string' } }, async (a) => {
      if (!plan) return { error: 'No floor plan is open.' }; const r = findRoom(a.room) || selOf('room')[0]?.obj || biggestEmptyRoom(); if (!r) return { error: 'There are no rooms yet.' };
      furnish(r.id, { kind: AI.KINDS[a.kind] ? a.kind : undefined }); return { ok: true, suggested: sug?.items.length || 0, room: r.name || r.id, note: 'Shown as a suggestion. The person keeps it or asks for another.' };
    }, [], false),
    T('floorplan_check', 'Check the plan', 'List problems worth a look: doors that hit furniture, narrow doors, rooms with no door or no window, small bedrooms, furniture in walls or overlapping.', {}, async () => {
      if (!plan) return { error: 'No floor plan is open.' }; if (!issues) toggleCheck(); else refreshIssues(); return { issues: (issues || []).map((i) => ({ kind: i.kind, text: i.text })) };
    }, [], false),
    T('floorplan_set_units', 'Metres or feet', 'Show lengths in metres (metric) or feet and inches (imperial). Lengths are stored in cm either way.', { units: { type: 'string', enum: ['metric', 'imperial'] } }, async (a) => { if (!plan) return { error: 'No floor plan is open.' }; setUnits(a.units); return { ok: true }; }, ['units']),
  ];

  /* ---------------- Keyboard ---------------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'floorplan' || !plan || work.style.display === 'none' || isTyping(e) || e.defaultPrevented || editor.editing || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop, .menu, .popover')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lower = k.length === 1 ? k.toLowerCase() : k; const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (mode === '3d') { if (!ctrl && !e.altKey && (lower === 'p' || (k === 'Escape' && !v3?.walking))) { setMode('2d'); return done(); } return; }
    if (editor.key(e)) return done();
    if (ctrl) {
      if (lower === 'a' && !e.shiftKey) { select(allIds()); return done(); }
      if (lower === 'i' && e.shiftKey) { invertSelection(); return done(); }
      if (lower === 'd') { duplicate(); return done(); }
      if (k === '0') { editor.fit(); return done(); }
      if (k === '1') { editor.setZoom(1); return done(); }
      if (k === '=' || k === '+') { editor.zoomBy(1.2); return done(); }
      if (k === '-') { editor.zoomBy(1 / 1.2); return done(); }
      return;
    }
    if (k === ' ' && !e.repeat) { editor.onSpace(true); return done(); }
    if (k === ' ') return done();
    if (k === 'Escape') { if (sug) { sug = null; renderSug(); editor.renderOverlay(); return done(); } if (issues) { closeCheck(); return done(); } return; }
    if ((k === 'Delete' || k === 'Backspace') && sel.size) { removeSelection(); return done(); }
    if (k.startsWith('Arrow') && sel.size) {
      const im = units() === 'imperial'; const step = e.shiftKey ? (im ? 30.48 : 25) : im ? 2.54 : 5;
      const d = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[k]; moveSelection(d[0], d[1], 'Nudge'); return done();
    }
    if ((k === '[' || k === ']' || k === '{' || k === '}') && sel.size) { const sign = k === '[' || k === '{' ? -1 : 1; rotateSelection(sign * (e.shiftKey ? 15 : 90)); return done(); }
    if (e.altKey) return;
    if (k === 'Enter' && sel.size === 1) { const f = selOf()[0]; if (f?.kind === 'room') { editor.renameRoom(f.obj); return done(); } if (f?.kind === 'label') { editor.editLabel(f.obj); return done(); } }
    if (lower === 'f' && selOf('item').length) { flipSelection(); return done(); }
    const tools = { v: 'select', h: 'hand', w: 'wall', r: 'room', d: 'door', n: 'window', m: 'measure', t: 'text' };
    if (tools[lower] && !e.shiftKey) { setTool(tools[lower]); return done(); }
    if (k === '3' || lower === 'p') { setMode(k === '3' ? '3d' : '2d'); return done(); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ' && plan) editor.onSpace(false); });
  el.addEventListener('copy', (e) => { if (isTyping(e) || !plan || editor.editing || mode !== '2d') return; if (copySel()) { e.preventDefault(); e.clipboardData?.setData('text/plain', [...sel].map((id) => { const f = M.findAny(level(), id); return f?.kind === 'item' ? itemName(f.obj) : f?.kind === 'room' ? f.obj.name || 'Room' : f?.kind || ''; }).filter(Boolean).join(', ')); } });
  el.addEventListener('cut', (e) => { if (isTyping(e) || !plan || editor.editing || mode !== '2d') return; if (copySel(true)) e.preventDefault(); });
  el.addEventListener('paste', async (e) => {
    if (isTyping(e) || !plan || editor.editing || work.style.display === 'none') return;
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length) { e.preventDefault(); traceImage(files[0]); return; }
    if (clip) { e.preventDefault(); paste(); }
  });

  /* ---------------- Start ---------------- */
  function boot() {
    st = project.data('floorplan', blank); if (!Array.isArray(st.plans)) st.plans = []; st.views ||= {};
    plan = null; thumbs.clear(); const p = st.plans.find((x) => x.id === st.active);
    if (p) openPlan(p.id); else showStart();
  }
  boot();

  return {
    el,
    onShow: () => { if (plan) { renderAll(); if (mode === '3d') v3?.show(); } else drawStart(); },
    onProject: () => boot(),
    undo: () => { if (editor.editing || editor.drawing) return false; return history.undo(); }, redo: () => { if (editor.editing || editor.drawing) return false; return history.redo(); }, invertSelection,
    acceptFiles: async (files) => { const f = files.find((x) => /\.(fplan|json)$/i.test(x.name)) || files.find((x) => x.type.startsWith('image/')); return f ? importFile([f]) : false; },
    receive: async (p) => {
      if (p.kind === 'new') { showStart(); return; }
      if (p.kind === 'describe' || p.kind === 'goal') { if (p.text) planFromText(p.text); else describeDialog(); return; }
      if (p.kind === 'template') { const t = TEMPLATES.find((x) => x.id === p.template); if (t) newFromTemplate(t); return; }
      if (p.kind === 'image' && p.blob) { const f = new File([p.blob], `${p.name || 'Plan picture'}.png`, { type: p.blob.type || 'image/png' }); if (plan) await traceImage(f); else await traceNew(f); return; }
      if (p.kind === 'file' && p.file) importFile([p.file]);
    },
    sendTargets,
    menus: () => [
      { label: 'File', items: [{ label: 'New plan…', icon: 'plus', onClick: showStart }, { label: 'All plans', icon: 'layout-grid', onClick: showStart }, '-',
        { label: 'Open a file…', icon: 'folder-open', onClick: () => importFile() }, { label: 'Trace a picture of a plan…', icon: 'image-plus', onClick: () => (plan ? traceImage() : traceNew()) },
        { label: 'New plan from a description…', icon: 'wand-sparkles', onClick: describeDialog }, '-',
        { label: 'Export', icon: 'download', disabled: !plan, submenu: () => exportMenu() }, { label: 'Save as a file (.fplan)', icon: 'file-down', disabled: !plan, onClick: () => saveFile(plan) }, '-',
        { label: 'Make a copy', icon: 'copy', disabled: !plan, onClick: () => { const c = M.clonePlan(plan); st.plans.unshift(c); project.touch('floorplan'); openPlan(c.id); } },
        { label: 'Delete this plan…', icon: 'trash-2', danger: true, disabled: !plan, onClick: () => deletePlan(plan) }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', disabled: !history.canUndo, onClick: () => history.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', disabled: !history.canRedo, onClick: () => history.redo() }, '-',
        { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', disabled: !sel.size, onClick: () => copySel(true) }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !sel.size, onClick: () => copySel() }, { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', disabled: !clip || !plan, onClick: () => paste() },
        { label: 'Duplicate', icon: 'copy-plus', shortcut: 'Ctrl+D', disabled: !sel.size, onClick: duplicate }, { label: 'Delete', icon: 'trash-2', shortcut: 'Del', disabled: !sel.size, onClick: removeSelection }, '-',
        { label: 'Select all', shortcut: 'Ctrl+A', disabled: !plan, onClick: () => select(allIds()) }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !plan, onClick: invertSelection }] },
      { label: 'Draw', items: [{ label: 'Walls', icon: 'wall-draw', shortcut: 'W', disabled: !plan, onClick: () => setTool('wall') }, { label: 'Room', icon: 'room-draw', shortcut: 'R', disabled: !plan, onClick: () => setTool('room') },
        { label: 'Door', icon: 'door-open', shortcut: 'D', disabled: !plan, submenu: DOOR_KINDS.map((k) => ({ label: M.OPENINGS[k].name, checked: doorKind === k, onClick: () => { doorKind = k; localStorage.setItem('enterprise.floorplan.door', k); setTool('door'); } })) },
        { label: 'Window', icon: 'window-frame', shortcut: 'N', disabled: !plan, submenu: WINDOW_KINDS.map((k) => ({ label: M.OPENINGS[k].name, checked: winKind === k, onClick: () => { winKind = k; localStorage.setItem('enterprise.floorplan.window', k); setTool('window'); } })) },
        { label: 'Measurement', icon: 'ruler', shortcut: 'M', disabled: !plan, onClick: () => setTool('measure') }, { label: 'Text', icon: 'type', shortcut: 'T', disabled: !plan, onClick: () => setTool('text') },
        { label: 'Furniture…', icon: 'armchair', disabled: !plan, onClick: () => { if (left.classList.contains('off')) togglePanel('left'); library.focus(); } }, '-',
        { label: 'Wall thickness…', icon: 'ruler', disabled: !plan, onClick: wallThicknessDialog },
        { label: 'Floor', icon: 'layers', disabled: !plan, submenu: [{ label: 'Add a floor above (same outside walls)', onClick: () => addLevel() }, { label: 'Add an empty floor above', onClick: () => addLevel({ copyWalls: false }) }, { label: 'Add a floor below', onClick: () => addLevel({ under: true }) }] }] },
      { label: 'Arrange', items: [{ label: 'Turn left 90°', icon: 'rotate-ccw', shortcut: '[', disabled: !sel.size, onClick: () => rotateSelection(-90) }, { label: 'Turn right 90°', icon: 'rotate-cw', shortcut: ']', disabled: !sel.size, onClick: () => rotateSelection(90) },
        { label: 'Turn a little (15°)', shortcut: 'Shift+]', disabled: !sel.size, onClick: () => rotateSelection(15) }, { label: 'Flip', icon: 'flip-horizontal-2', shortcut: 'F', disabled: !selOf('item').length, onClick: flipSelection }] },
      { label: 'View', items: [{ label: 'Plan', icon: 'floor-plan', shortcut: 'P', checked: mode === '2d', disabled: !plan, onClick: () => setMode('2d') }, { label: '3D', icon: 'box', shortcut: '3', checked: mode === '3d', disabled: !plan, onClick: () => setMode('3d') }, '-',
        { label: 'Fit the plan to the window', icon: 'scan', shortcut: 'Ctrl+0', disabled: !plan, onClick: () => editor.fit() }, { label: 'Zoom in', icon: 'zoom-in', shortcut: 'Ctrl+=', disabled: !plan, onClick: () => editor.zoomBy(1.2) }, { label: 'Zoom out', icon: 'zoom-out', shortcut: 'Ctrl+-', disabled: !plan, onClick: () => editor.zoomBy(1 / 1.2) }, '-',
        ...[['dims', 'Measurements'], ['area', 'Room areas'], ['size', 'Room sizes'], ['items', 'Furniture'], ['grid', 'Grid']].map(([key, label]) => ({ label, disabled: !plan, checked: !!plan && (key === 'size' ? !!plan.show?.size : plan.show?.[key] !== false), onClick: () => edit('Show or hide', () => { plan.show = { ...(plan.show || {}), [key]: key === 'size' ? !plan.show?.size : plan.show?.[key] === false }; }) })),
        { label: 'Units', disabled: !plan, submenu: [{ label: 'Metres', checked: plan?.units === 'metric', onClick: () => setUnits('metric') }, { label: 'Feet and inches', checked: plan?.units === 'imperial', onClick: () => setUnits('imperial') }] }, '-',
        { label: 'Furniture panel', checked: !left.classList.contains('off'), onClick: () => togglePanel('left') }, { label: 'Details panel', checked: !right.classList.contains('off'), onClick: () => togglePanel('right') }] },
      { label: 'AI', items: aiMenu() }],
    commands: [
      { id: 'floorplan.new', title: 'New floor plan', icon: 'floor-plan', keywords: ['floor plan', 'floorplan', 'house plan', 'home design', 'room planner', 'interior design', 'apartment layout', 'office layout', 'blueprint', 'architecture', 'sweet home', 'roomsketcher', 'planner 5d'], run: () => { shell.open?.('floorplan'); showStart(); } },
      { id: 'floorplan.describe', title: 'Plan a home from a description', icon: 'wand-sparkles', takesText: true, keywords: ['ai floor plan', 'design my house', 'layout', 'bedrooms'], run: (a) => { shell.open?.('floorplan'); if (a?.text) planFromText(a.text); else describeDialog(); } },
      { id: 'floorplan.furnish', title: 'Furnish the room', icon: 'sofa', keywords: ['furniture', 'interior', 'decorate', 'arrange furniture'], run: () => furnish(), when: () => !!plan },
      { id: 'floorplan.check', title: 'Check the floor plan', icon: 'stethoscope', keywords: ['problems', 'doors', 'windows', 'clearance'], run: () => toggleCheck(), when: () => !!plan },
      { id: 'floorplan.3d', title: 'See the floor plan in 3D', icon: 'box', keywords: ['3d view', 'walk through', 'walkthrough', 'render'], run: () => setMode('3d'), when: () => !!plan },
      { id: 'floorplan.export', title: 'Export the floor plan', icon: 'download', keywords: ['png', 'svg', 'pdf', 'print', 'glb', 'obj'], run: () => dropdown(exportBtn, exportMenu(), { minWidth: 260, alignRight: true }), when: () => !!plan },
    ],
    aiPlaceholder: 'Ask AI to plan, furnish or change the floor plan…',
    aiSuggestions: ['Plan a two-bedroom apartment with an open kitchen', 'Suggest furniture for the living room', 'Check this plan for problems', 'Add a window to the kitchen'],
    aiGuide: 'You can read and change the open floor plan with tools. Lengths are centimetres (1 ft = 30.48 cm); x grows to the right and y grows down. Call floorplan_read first to get ids. To make a whole new plan, list its rooms with floorplan_from_rooms (the planner lays them out with a hall, doors, windows and furniture). For changes use floorplan_add_room, floorplan_add_opening, floorplan_add_furniture, floorplan_move, floorplan_delete, floorplan_rename_room and floorplan_set_floor. floorplan_furnish shows furniture as a suggestion the person keeps or rejects; prefer it to adding many pieces yourself.',
    getContext: () => AI.contextOf(plan, level(), sel, shapes()),
    aiTools,
  };
}
