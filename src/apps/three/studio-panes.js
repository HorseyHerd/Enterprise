// Split views for Enterprise 3D's Studio workspace: up to four views of the scene side by side (perspective, top,
// front, side…), each with its own camera, shading, lighting and filters, or an editor (the dope sheet…) in place of
// a view. One WebGL canvas draws every view (see Viewport.setPanes); this file makes the panels around them.
import { h, clear, injectCSS, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dropdown, toast } from '../../core/ui.js';

export const CAMERAS = { persp: 'Perspective', top: 'Top', front: 'Front', right: 'Side', left: 'Left side', back: 'Back', bottom: 'Bottom' };
export const SHADING = {
  smooth: { label: 'Shaded', icon: 'box', key: '5' },
  wireOnShaded: { label: 'Shaded with wireframe', icon: 'cuboid', key: '6' },
  wire: { label: 'Wireframe', icon: 'vector-square', key: '4' },
  xray: { label: 'See-through', icon: 'scan-eye' },
  uvcheck: { label: 'Test grid (texture layout)', icon: 'grid-3x3' },
};
export const SHOW = { grid: 'Grid', lights: 'Lights', cameras: 'Cameras', effects: 'Effects (particles)', gizmo: 'Move handles', selection: 'Selection highlight', axis: 'Axes in the corner', hud: 'Polygon counts' };
// Layouts: CSS grid tracks (var(--sx) and var(--sy) are the splitter positions), where each view goes, and the splitters
// (axis x: a vertical line at --sx; span: the part of the other axis it covers, 'sx'/'sy' meaning from that splitter on).
export const PANE_LAYOUTS = {
  single: { label: 'Single view', icon: 'square', cols: '1fr', rows: '1fr', cells: ['1 / 1 / 2 / 2'], splits: [], panes: [{ kind: 'persp' }] },
  four: { label: 'Four views', icon: 'grid-2x2', cols: 'var(--sx) 1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 2', '1 / 2 / 2 / 3', '2 / 1 / 3 / 2', '2 / 2 / 3 / 3'], splits: [{ axis: 'x' }, { axis: 'y' }], panes: [{ kind: 'top', shading: 'wire' }, { kind: 'persp' }, { kind: 'front', shading: 'wire' }, { kind: 'right', shading: 'wire' }] },
  twoH: { label: 'Two side by side', icon: 'columns-2', cols: 'var(--sx) 1fr', rows: '1fr', cells: ['1 / 1 / 2 / 2', '1 / 2 / 2 / 3'], splits: [{ axis: 'x' }], panes: [{ kind: 'persp' }, { kind: 'front', shading: 'wire' }] },
  twoV: { label: 'Two stacked', icon: 'rows-2', cols: '1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 2', '2 / 1 / 3 / 2'], splits: [{ axis: 'y' }], panes: [{ kind: 'persp' }, { kind: 'top', shading: 'wire' }] },
  threeL: { label: 'Three: big view on the left', icon: 'layout-template', cols: 'var(--sx) 1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 3 / 2', '1 / 2 / 2 / 3', '2 / 2 / 3 / 3'], splits: [{ axis: 'x' }, { axis: 'y', from: 'sx' }], panes: [{ kind: 'persp' }, { kind: 'top', shading: 'wire' }, { kind: 'front', shading: 'wire' }] },
  threeT: { label: 'Three: big view on top', icon: 'panels-top-left', cols: 'var(--sx) 1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 3', '2 / 1 / 3 / 2', '2 / 2 / 3 / 3'], splits: [{ axis: 'y' }, { axis: 'x', from: 'sy' }], panes: [{ kind: 'persp' }, { kind: 'top', shading: 'wire' }, { kind: 'front', shading: 'wire' }] },
  viewUV: { label: 'View and UV editor', icon: 'layout-grid', cols: 'var(--sx) 1fr', rows: '1fr', cells: ['1 / 1 / 2 / 2', '1 / 2 / 2 / 3'], splits: [{ axis: 'x' }], panes: [{ kind: 'persp' }, { editor: 'uv' }] },
  viewDope: { label: 'View and dope sheet', icon: 'list-video', cols: '1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 2', '2 / 1 / 3 / 2'], splits: [{ axis: 'y' }], sy: 64, panes: [{ kind: 'persp' }, { editor: 'dope' }] },
  viewGraph: { label: 'View and graph editor', icon: 'spline', cols: '1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 2', '2 / 1 / 3 / 2'], splits: [{ axis: 'y' }], sy: 50, panes: [{ kind: 'persp' }, { editor: 'graph' }] },
  viewScript: { label: 'View and script editor', icon: 'square-terminal', cols: 'var(--sx) 1fr', rows: '1fr', cells: ['1 / 1 / 2 / 2', '1 / 2 / 2 / 3'], splits: [{ axis: 'x' }], sx: 55, panes: [{ kind: 'persp' }, { editor: 'script' }] },
  viewGraphDope: { label: 'View, graph editor and dope sheet', icon: 'panel-bottom', cols: 'var(--sx) 1fr', rows: 'var(--sy) 1fr', cells: ['1 / 1 / 2 / 3', '2 / 1 / 3 / 2', '2 / 2 / 3 / 3'], splits: [{ axis: 'y' }, { axis: 'x', from: 'sy' }], sy: 50, sx: 58, panes: [{ kind: 'persp' }, { editor: 'graph' }, { editor: 'dope' }] },
};

const CSS = `
.stp-grid { position: absolute; inset: 0; display: grid; z-index: 1; pointer-events: none; --sx: 50%; --sy: 50%; }
.stp { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; box-shadow: inset 0 0 0 1px #0b0d10; }
.stp.max-hidden { display: none; }
.stp-head { pointer-events: auto; flex: none; height: 25px; display: flex; align-items: center; gap: 1px; padding: 0 3px 0 4px; background: #1a1d23; border-bottom: 1px solid #0b0d10; color: #c9ced8; font-size: 11.5px; user-select: none; }
.stp.on > .stp-head { background: #20252e; box-shadow: inset 0 2px 0 var(--accent); }
.stp-head button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 3px; height: 21px; padding: 0 5px; border-radius: 4px; cursor: pointer; color: inherit; white-space: nowrap; }
.stp-head button:hover { background: rgba(255,255,255,.08); color: #fff; }
.stp-head button.on { background: color-mix(in srgb, var(--accent) 26%, transparent); color: #fff; }
.stp-head button:focus-visible { outline: 1px solid var(--accent); }
.stp-head .stp-cam { font-weight: 600; padding-right: 3px; }
.stp-head .stp-cam svg:last-child { opacity: .6; }
.stp-head .grow { flex: 1; min-width: 4px; }
.stp-head .stp-sep { width: 1px; height: 14px; background: rgba(255,255,255,.1); margin: 0 3px; }
.stp-body { position: relative; flex: 1; min-height: 0; pointer-events: none; }
.stp.on > .stp-body { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
.stp-body.stp-ed { pointer-events: auto; background: var(--bg-1); display: flex; flex-direction: column; overflow: hidden; }
.stp-body.stp-ed > * { flex: 1; min-height: 0; }
.stp-body.stp-ed > .atl { height: auto !important; }
.stp-body.stp-ed > .atl > .atl-grip { display: none; }
.stp-hud { position: absolute; left: 8px; top: 6px; font: 11px/1.45 var(--mono); color: #d8dde6; text-shadow: 0 1px 2px #000; pointer-events: none; white-space: pre; }
.stp-hud b { color: #fff; font-weight: 600; }
.stp-label { position: absolute; left: 50%; bottom: 6px; transform: translateX(-50%); font-size: 11px; color: rgba(230,234,240,.55); pointer-events: none; text-shadow: 0 1px 2px #000; }
.stp-split { position: absolute; pointer-events: auto; z-index: 3; }
.stp-split.x { width: 7px; margin-left: -3.5px; cursor: col-resize; }
.stp-split.y { height: 7px; margin-top: -3.5px; cursor: row-resize; }
.stp-split:hover, .stp-split.drag { background: color-mix(in srgb, var(--accent) 45%, transparent); }
.stp-grid.maxed .stp-split { display: none; }
`;

/**
 * env: { E (the scene editor), editors: { id: { label, icon, mount(body), unmount(body) } }, onChange() (save), help(text) }.
 * Returns the views' controller: el (put it over the canvas), set(layout, state), toggleMax(pane), active pane and more.
 */
export function createPanes(env) {
  injectCSS('studio-panes', CSS);
  const { E } = env; const vp = E.vp;
  const grid = h('div.stp-grid');
  let layoutId = 'single', cells = [], vpPanes = null, maxed = -1, hudTimer = 0;
  let sizes = {}; // per layout: { sx, sy } in percent
  let configs = {}; // per layout: the views' settings [{ kind, shading, lighting, show, editor }]

  const conf = (i) => (configs[layoutId] ||= PANE_LAYOUTS[layoutId].panes.map((p) => clone(p)))[i];
  function clone(p) { return JSON.parse(JSON.stringify(p)); }

  /* ---------- Building the views ---------- */
  function build() {
    for (const c of cells) if (c.editor) env.editors[c.editor]?.unmount?.(c.body);
    clear(grid); cells = [];
    const L = PANE_LAYOUTS[layoutId]; const sz = sizes[layoutId] || {};
    grid.style.gridTemplateColumns = L.cols; grid.style.gridTemplateRows = L.rows;
    grid.style.setProperty('--sx', (sz.sx ?? L.sx ?? 50) + '%'); grid.style.setProperty('--sy', (sz.sy ?? L.sy ?? 50) + '%');
    L.cells.forEach((area, i) => {
      const c = conf(i) || { kind: 'persp' };
      const body = h('div.stp-body'); const head = h('div.stp-head'); const el = h('div.stp', { style: { gridArea: area }, dataset: { i: String(i) } }, head, body);
      const cell = { i, el, head, body, editor: c.editor && env.editors[c.editor] ? c.editor : null, hud: null, label: null };
      el.addEventListener('pointerdown', () => { if (!cell.editor && vpPanes?.[i]) vp.setActivePane(vpPanes[i]); }, true);
      cells.push(cell); grid.append(el);
    });
    for (const s of L.splits) grid.append(splitter(s));
    for (const c of cells) if (c.editor) { c.body.classList.add('stp-ed'); env.editors[c.editor].mount(c.body); }
    vpPanes = vp.setPanes(cells.map((c) => { const k = conf(c.i) || {}; return { el: c.body, gl: !c.editor, kind: k.kind || 'persp', shading: k.shading || 'smooth', lighting: k.lighting || 'scene', show: { ...(k.show || {}) }, isolate: k.isolate || [] }; }));
    for (const c of cells) { if (!c.editor) { c.hud = h('div.stp-hud'); c.body.append(c.hud); } paintHead(c); }
    applyMax(); markActive(vp.activePane); refreshHUD();
  }
  function splitter(s) {
    const el = h('div.stp-split.' + s.axis, { title: 'Drag to resize the views. Double-click to make them even.' });
    const place = () => {
      if (s.axis === 'x') { el.style.left = 'var(--sx)'; el.style.top = s.from === 'sy' ? 'var(--sy)' : '0'; el.style.bottom = '0'; }
      else { el.style.top = 'var(--sy)'; el.style.left = s.from === 'sx' ? 'var(--sx)' : '0'; el.style.right = '0'; }
    };
    place();
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const r = grid.getBoundingClientRect();
      const mv = (ev) => {
        const v = s.axis === 'x' ? ((ev.clientX - r.left) / r.width) * 100 : ((ev.clientY - r.top) / r.height) * 100;
        const pct = clamp(Math.round(v * 10) / 10, 8, 92); grid.style.setProperty(s.axis === 'x' ? '--sx' : '--sy', pct + '%');
        (sizes[layoutId] ||= {})[s.axis === 'x' ? 'sx' : 'sy'] = pct; vp.layoutPanes(); vp.request();
      };
      const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.classList.remove('drag'); env.onChange?.(); };
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => { grid.style.setProperty(s.axis === 'x' ? '--sx' : '--sy', '50%'); (sizes[layoutId] ||= {})[s.axis === 'x' ? 'sx' : 'sy'] = 50; vp.layoutPanes(); vp.request(); env.onChange?.(); });
    return el;
  }

  /* ---------- Each view's header: camera, shading, lighting, what shows ---------- */
  const hb = (ic, title, onClick, on = false, label = null) => h('button' + (on ? '.on' : ''), { type: 'button', title, 'aria-label': title, onclick: (e) => { e.stopPropagation(); onClick(e); } }, icon(ic, 14), label ? h('span', label) : null);
  function paintHead(c) {
    const k = conf(c.i) || {}; const p = vpPanes?.[c.i];
    if (c.editor) {
      const ed = env.editors[c.editor];
      c.head.replaceChildren(h('button.stp-cam', { type: 'button', title: 'What this panel shows', onclick: (e) => dropdown(e.currentTarget, viewMenu(c), { minWidth: 230 }) }, icon(ed.icon, 13), h('span', ed.label), icon('chevron-down', 12)),
        h('span.grow'), hb(maxed === c.i ? 'minimize-2' : 'maximize-2', maxed === c.i ? 'Show all the views (Space)' : 'Fill the panel with this view (Space)', () => toggleMax(c.i)));
      return;
    }
    const sh = SHADING[k.shading || 'smooth'] || SHADING.smooth; const show = k.show || {};
    const looking = p?.cam === vp.mainCam && vp.lookThrough ? E.rec(vp.lookThrough)?.name : null;
    c.head.replaceChildren(
      h('button.stp-cam', { type: 'button', title: 'Camera: which way this view looks', onclick: (e) => dropdown(e.currentTarget, viewMenu(c), { minWidth: 240 }) }, icon(k.kind === 'persp' ? 'camera' : 'square', 13), h('span', looking ? `Through ${looking}` : CAMERAS[k.kind || 'persp']), icon('chevron-down', 12)),
      h('span.stp-sep'),
      hb(sh.icon, `Shading: ${sh.label}`, (e) => dropdown(e.currentTarget, shadingMenu(c), { minWidth: 250 }), k.shading && k.shading !== 'smooth'),
      hb('lightbulb', k.lighting === 'default' ? 'Lighting: a light from the camera (scene lights off). Click for the scene’s lights (7)' : 'Lighting: the scene’s own lights. Click to light from the camera instead (7)', () => setLighting(c, k.lighting === 'default' ? 'scene' : 'default'), k.lighting === 'default'),
      hb('eye', 'Show or hide things in this view', (e) => dropdown(e.currentTarget, showMenu(c), { minWidth: 230 })),
      hb('focus', k.isolate?.length ? 'Show everything again in this view' : 'Isolate: show only the selection in this view', () => toggleIsolate(c), !!k.isolate?.length),
      hb('grid-3x3', 'Grid in this view', () => setShow(c, 'grid', show.grid === false), show.grid !== false),
      hb('hash', 'Polygon counts in this view', () => setShow(c, 'hud', !show.hud), !!show.hud),
      h('span.grow'),
      hb('scan', 'Frame the selection (F), or everything (A)', () => { activate(c); frameSel(); }),
      hb(maxed === c.i ? 'minimize-2' : 'maximize-2', maxed === c.i ? 'Show all the views (Space)' : 'Fill the panel with this view (Space)', () => toggleMax(c.i)));
  }
  function viewMenu(c) {
    const k = conf(c.i) || {}; const cams = (E.doc?.objects || []).filter((o) => o.type === 'camera');
    const items = [{ header: 'Camera' }, ...Object.entries(CAMERAS).map(([kind, label]) => ({ label, icon: kind === 'persp' ? 'camera' : 'square', checked: !c.editor && (k.kind || 'persp') === kind, shortcut: { persp: '', top: '', front: '', right: '' }[kind] || '', onClick: () => setKind(c, kind) }))];
    if (cams.length) items.push({ label: 'Look through a scene camera', icon: 'video', submenu: cams.map((cam) => ({ label: cam.name, checked: vp.lookThrough === cam.id, onClick: () => lookThrough(c, cam.id) })).concat(vp.lookThrough ? ['-', { label: 'Stop looking through', onClick: () => E.toggleLookThrough() }] : []) });
    items.push('-', { label: 'Frame everything', icon: 'scan', shortcut: 'A', onClick: () => { activate(c); vp.frame(null); } }, { label: 'Frame the selection', icon: 'focus', shortcut: 'F', onClick: () => { activate(c); frameSel(); } });
    const eds = Object.entries(env.editors);
    if (eds.length) items.push('-', { header: 'Show an editor here' }, ...eds.map(([id, ed]) => ({ label: ed.label, icon: ed.icon, checked: c.editor === id, onClick: () => setEditor(c, id) })));
    return items;
  }
  function shadingMenu(c) {
    const k = conf(c.i) || {};
    return [{ header: 'Shading' }, ...Object.entries(SHADING).map(([id, s]) => ({ label: s.label, icon: s.icon, shortcut: s.key || '', checked: (k.shading || 'smooth') === id, onClick: () => setShading(c, id) })), '-',
      { header: 'Lighting' }, { label: 'The scene’s lights', icon: 'sun', checked: k.lighting !== 'default', onClick: () => setLighting(c, 'scene') }, { label: 'A light from the camera', icon: 'lightbulb', shortcut: '7', hint: 'to model without setting up lights', checked: k.lighting === 'default', onClick: () => setLighting(c, 'default') }, '-',
      { header: 'Selected objects show as' }, { label: 'A bright wireframe', checked: vp.selectionStyle === 'wire', onClick: () => env.setSelectionStyle?.('wire') }, { label: 'A box around them', checked: vp.selectionStyle !== 'wire', onClick: () => env.setSelectionStyle?.('box') }];
  }
  function showMenu(c) {
    const show = (conf(c.i) || {}).show || {};
    return [{ header: 'Show in this view' }, ...Object.entries(SHOW).map(([k, label]) => ({ label, checked: k === 'hud' ? !!show.hud : show[k] !== false, onClick: () => setShow(c, k, k === 'hud' ? !show.hud : show[k] === false) })), '-',
      { label: 'Show everything', onClick: () => { const k = conf(c.i); k.show = { hud: !!k.show?.hud }; sync(c); } },
      { label: 'Only shapes', hint: 'hide lights, cameras, grid and handles', onClick: () => { const k = conf(c.i); k.show = { ...k.show, grid: false, lights: false, cameras: false, effects: false, gizmo: false }; sync(c); } }];
  }

  /* ---------- Changing a view ---------- */
  function sync(c) { // copy the settings to the viewport's pane and save
    const k = conf(c.i); const p = vpPanes?.[c.i];
    if (p) { p.shading = k.shading || 'smooth'; p.lighting = k.lighting || 'scene'; p.show = { ...(k.show || {}) }; p.isolate = k.isolate || []; vp.paneDirty(); vp.request(); }
    paintHead(c); refreshHUD(); env.onChange?.();
  }
  function setKind(c, kind) {
    if (c.editor) { conf(c.i).editor = null; conf(c.i).kind = kind; build(); env.onChange?.(); return; }
    const k = conf(c.i); k.kind = kind; if (kind !== 'persp' && !k.shading) k.shading = 'smooth';
    if (vp.lookThrough && vpPanes[c.i]?.cam === vp.mainCam && kind !== 'persp') E.toggleLookThrough();
    vp.setPaneCamera(vpPanes[c.i], kind); activate(c); paintHead(c); env.onChange?.();
  }
  function setEditor(c, id) { const k = conf(c.i); if (k.editor === id) return; for (const o of cells) if (o !== c && o.editor === id) { conf(o.i).editor = null; conf(o.i).kind ||= 'persp'; } k.editor = id; build(); env.onChange?.(); }
  function setShading(c, id) { if (c.editor) return; conf(c.i).shading = id; sync(c); }
  function setLighting(c, v) { if (c.editor) return; conf(c.i).lighting = v; sync(c); }
  function setShow(c, key, v) { const k = conf(c.i); k.show = { ...(k.show || {}), [key]: v }; if (key !== 'hud' && v) delete k.show[key]; sync(c); }
  function toggleIsolate(c) {
    const k = conf(c.i); if (k.isolate?.length) { k.isolate = []; sync(c); return; }
    const ids = E.selIds(); if (!ids.length) { toast('Select what to look at alone first, then isolate it.', { ms: 2400 }); return; }
    const all = new Set(ids); for (const id of ids) for (const r of E.doc.objects) { let p = r; while (p?.parent) { if (p.parent === id) { all.add(r.id); break; } p = E.rec(p.parent); } } // with what is inside them
    k.isolate = [...all]; sync(c);
  }
  function lookThrough(c, camId) {
    if ((conf(c.i).kind || 'persp') !== 'persp') setKind(c, 'persp');
    activate(c); E.setActiveCamera(camId); if (!vp.lookThrough) E.toggleLookThrough(); else if (vp.lookThrough !== camId) { E.toggleLookThrough(); E.toggleLookThrough(); }
    paintAll();
  }
  function activate(c) { if (!c.editor && vpPanes?.[c.i]) vp.setActivePane(vpPanes[c.i]); }
  function frameSel() { const ids = E.selIds(); vp.frame(ids.length ? (ids.length === 1 ? ids[0] : ids) : null); }

  /* ---------- Filling the panel with one view ---------- */
  function toggleMax(i) { if (i == null || i < 0) return; maxed = maxed === i ? -1 : i; applyMax(); env.onChange?.(); }
  function applyMax() {
    if (maxed >= cells.length) maxed = -1;
    grid.classList.toggle('maxed', maxed >= 0);
    const L = PANE_LAYOUTS[layoutId];
    if (maxed >= 0) { grid.style.gridTemplateColumns = '1fr'; grid.style.gridTemplateRows = '1fr'; }
    else { grid.style.gridTemplateColumns = L.cols; grid.style.gridTemplateRows = L.rows; }
    for (const c of cells) { c.el.classList.toggle('max-hidden', maxed >= 0 && c.i !== maxed); c.el.style.gridArea = maxed >= 0 ? '1 / 1 / 2 / 2' : L.cells[c.i]; }
    if (maxed >= 0 && vpPanes?.[maxed]?.gl) vp.setActivePane(vpPanes[maxed]);
    for (const c of cells) paintHead(c);
    requestAnimationFrame(() => { vp.layoutPanes(); vp.request(); });
  }

  /* ---------- Heads-up display ---------- */
  const fmt = (n) => Math.round(n).toLocaleString();
  function refreshHUD() { clearTimeout(hudTimer); hudTimer = setTimeout(paintHUD, 120); }
  function paintHUD() {
    const want = cells.filter((c) => c.hud && conf(c.i)?.show?.hud);
    for (const c of cells) if (c.hud && !want.includes(c)) c.hud.textContent = '';
    if (!want.length || !E.doc) return;
    const all = vp.polyCount(), ids = E.selIds(), sel = ids.length ? vp.polyCount(ids) : null;
    const row = (label, a, b) => `${label.padEnd(10)}${fmt(a).padStart(9)}${sel ? fmt(b).padStart(9) : ''}`;
    const text = [sel ? `${''.padEnd(10)}${'Scene'.padStart(9)}${'Selected'.padStart(9)}` : null, row('Objects', all.objects, sel?.objects), row('Points', all.verts, sel?.verts), row('Faces', all.faces, sel?.faces), row('Triangles', all.tris, sel?.tris)].filter(Boolean).join('\n');
    for (const c of want) c.hud.textContent = text;
  }

  /* ---------- Active view ---------- */
  function markActive(p) { for (const c of cells) c.el.classList.toggle('on', !!p && vpPanes?.[c.i] === p && cells.length > 1); }
  vp.opts.onPane = (p) => { markActive(p); for (const c of cells) if (vpPanes?.[c.i] === p) paintHead(c); env.onActive?.(p); };
  function paintAll() { for (const c of cells) paintHead(c); }

  return {
    el: grid,
    get layout() { return layoutId; }, get maxed() { return maxed; }, get cells() { return cells; },
    /** Show a layout of views (state: what was saved with state()). */
    set(id, state) {
      if (state) { sizes = state.sizes || {}; configs = state.configs || {}; maxed = state.maxed ?? -1; }
      if (!PANE_LAYOUTS[id]) id = 'single'; if (id !== layoutId) maxed = -1; layoutId = id; build();
    },
    rebuild: () => build(),
    state: () => ({ sizes, configs, maxed }),
    /** Detach from the viewport (back to its single view). */
    detach() { for (const c of cells) if (c.editor) env.editors[c.editor]?.unmount?.(c.body); clear(grid); cells = []; vpPanes = null; vp.setPanes(null); grid.remove(); },
    /** The view (cell) under the pointer, or the active one. */
    cellAt(x, y) { return cells.find((c) => { const r = c.el.getBoundingClientRect(); return x >= r.left && x < r.right && y >= r.top && y < r.bottom && !c.el.classList.contains('max-hidden'); }) || null; },
    get activeCell() { return cells.find((c) => vpPanes?.[c.i] && vpPanes[c.i] === vp.activePane) || cells[0] || null; },
    toggleMax, setShading, setLighting, setShow, setKind, toggleIsolate, refreshHUD, paintAll, frameSel,
    conf: (c) => conf(c.i),
    /** Editors are shown by name: open one (in the second view, or the active one in a single layout). */
    hasEditor: (id) => cells.some((c) => c.editor === id),
  };
}
