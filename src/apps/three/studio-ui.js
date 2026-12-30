// Studio: Enterprise 3D's full workspace for 3D artists. A status line with the task, selection modes, snapping and
// render buttons; a tabbed shelf of tools; a tool box; the Outliner; up to four views (perspective, top, front, side);
// Channels, Attributes and Tool settings on the right; a time bar, a range bar and a command line along the bottom.
// Tasks (Modeling, Rigging, Animation, Effects, Rendering) change the menus; workspaces arrange the panels.
// People who know other 3D programs feel at home (Alt+drag to tumble, Space for the quick menu, radial menus on
// the right button), but the layout, looks and code are Enterprise's own. Phones, tablets and small windows keep the
// simple layout, which is also one click away for anyone who prefers it.
import { h, injectCSS, clamp, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { dropdown, toast, num, select, modal, ask } from '../../core/ui.js';
import { device } from '../../core/device.js';
import * as A from './anim.js';
import { newRecord, PRIMITIVES } from './build.js';
import { OPS } from './edit-mode.js';
import { SURFACE_OPS } from './curves.js';
import { BRUSHES } from './sculpt-mode.js';
import { NAV_SCHEMES } from './nav.js';
import { createPanes, PANE_LAYOUTS, SHADING } from './studio-panes.js';
import { createChannels } from './studio-channels.js';
import { createCommands } from './studio-cmd.js';
import { radialMenu, quickMenu } from './studio-radial.js';

export const TASKS = {
  model: { label: 'Modeling', icon: 'box', key: 'F2' },
  rig: { label: 'Rigging', icon: 'person-standing', key: 'F3' },
  animate: { label: 'Animation', icon: 'film', key: 'F4' },
  effects: { label: 'Effects', icon: 'sparkles', key: 'F5' },
  render: { label: 'Rendering', icon: 'aperture', key: 'F6' },
};
export const WORKSPACES = {
  general: { label: 'General', icon: 'layout-dashboard', task: 'model', layout: 'single', out: true, dock: 'channels', shelf: 'shapes' },
  modeling: { label: 'Modeling', icon: 'box', task: 'model', layout: 'four', out: true, dock: 'attributes', shelf: 'model' },
  sculpting: { label: 'Sculpting', icon: 'brush', task: 'model', layout: 'single', out: false, dock: 'attributes', shelf: 'sculpt' },
  animation: { label: 'Animation', icon: 'film', task: 'animate', layout: 'viewGraphDope', out: true, dock: 'channels', shelf: 'anim' },
  uv: { label: 'UV editing', icon: 'layout-grid', task: 'model', layout: 'viewUV', out: true, dock: 'attributes', shelf: 'uv' },
  rigging: { label: 'Rigging', icon: 'person-standing', task: 'rig', layout: 'twoH', out: true, dock: 'channels', shelf: 'rig' },
  rendering: { label: 'Rendering', icon: 'aperture', task: 'render', layout: 'single', out: true, dock: 'attributes', shelf: 'render', rightTab: 'render' },
};
const EDIT_OPS = ['extrude', 'inset', 'bevel', 'loopcut', 'knife', 'bridge', 'poke', 'wedge', 'subdivide', 'connect', 'slice', 'chamfer', 'merge', 'weld', 'collapse', 'fill', 'delete', 'dissolve', 'duplicate', 'detach', 'mirror', 'symmetrize', 'reduce', 'crease', 'harden', 'soften', 'flip', 'recalc', 'smooth', 'separate'];
const OP_ICON = { extrude: 'arrow-up-from-line', inset: 'square-dashed', bevel: 'squircle', loopcut: 'scissors-line-dashed', subdivide: 'grid-2x2', merge: 'merge', fill: 'paint-bucket', delete: 'trash-2', dissolve: 'eraser', duplicate: 'copy-plus', flip: 'arrow-left-right', recalc: 'refresh-cw', smooth: 'waves', separate: 'split', knife: 'scissors', bridge: 'git-merge', poke: 'pyramid', wedge: 'rotate-3d', connect: 'link', slice: 'slice', chamfer: 'hexagon', weld: 'target', collapse: 'shrink', detach: 'unlink', mirror: 'flip-horizontal-2', symmetrize: 'columns-2', reduce: 'minimize-2', crease: 'gem', harden: 'square', soften: 'circle' };
const KEYS = [
  ['Alt + drag', 'Tumble the view'], ['Alt + middle-drag  /  middle-drag', 'Track (pan) the view'], ['Alt + right-drag  /  scroll', 'Dolly (zoom) the view'],
  ['Right-press in a view', 'Radial menu: let go over a choice'], ['Space (tap)', 'The view under the pointer fills the panel, or goes back'], ['Space (hold)', 'Quick menu: every menu around the pointer'],
  ['Q  W  E  R', 'Select, move, turn, size'], ['A  /  F', 'Frame everything  /  the selection'], ['4  5  6', 'Wireframe, shaded, shaded with wireframe (the view under the pointer)'], ['7', 'Light the view from the camera, or with the scene’s lights'],
  ['1  2  3', 'The selected shapes as they are, smooth with their cage, or smooth'],
  ['F8', 'Object mode'], ['F9  F10  F11', 'Points, edges, faces'], ['F2 … F6', 'Modeling, Rigging, Animation, Effects, Rendering menus'],
  ['S', 'Key the selection'], ['Shift + W / E / R', 'Key only where it is, how it is turned, or its size'], ['Alt + V', 'Play or stop'], ['Esc', 'Stop playing'], [',  /  .', 'Previous / next key'], ['Alt + ,  /  Alt + .', 'Previous / next frame'], ['Home  /  End', 'First / last frame'],
  ['K  /  J  /  Shift + M', 'Multi-cut, connect, weld to a target (while editing a shape)'],
  ['In the UV editor', '1 2 3 4: points, edges, faces, whole pieces · Q W E R: select, move, turn, scale (Ctrl snaps) · F / A: frame · arrows nudge a pixel (Shift: ten) · Alt+drag or middle-drag pans · wheel zooms'],
  ['In the graph editor', 'Click or box-drag keys (Shift adds, Ctrl takes away) · drag to move (Shift keeps it to time or value, Alt skips snapping) · drag a handle to shape the curve · double-click a curve to add a key · A / F: frame all / the selection · wheel zooms (Ctrl: time only, Shift: values only) · middle-drag or Alt+drag pans · Delete removes · Ctrl+C / Ctrl+V copy and paste at the playhead'],
  ['Trail and ghosts', 'Visualize menu, the shelf or the timeline’s Trail button: the path the selection takes, and see-through copies before (blue) and after (orange) the playhead'],
  ['Placing joints', 'Click on or in a shape to place a joint (it goes inside the shape) · click a joint to branch from it · Backspace takes one back · Enter, double-click or right-click to finish'],
  ['Painting skin weights', 'Drag to paint the chosen joint’s pull · Ctrl takes it away · Shift smooths · 1 2 3 4: add, remove, set, smooth · up / down arrows: the next joint · [ ]: brush size · Tab when done'],
  ['Editing a lattice', 'Click or box-drag points (Shift adds, Shift + Ctrl takes away) · move, turn or size them with W E R · Ctrl + A selects all · Delete puts them back · Tab when done'],
  ['Drawing a curve', 'Click to place points · click the first point to close · Enter, double-click or right-click to finish · Backspace takes one back · C closes'],
  ['Tab on a curve', 'Move its points · double-click the line to add one · Delete removes · A selects all'],
  ['Ctrl + G', 'Group the selection'], ['Ctrl + D', 'Duplicate'], ['Tab', 'Edit the shape or curve (or pose the character)'], ['Ctrl + Space', 'Views only (hide the panels)'], ['F12', 'Render the view'],
];

const CSS = `
.se[data-layout=studio] { grid-template-rows: auto auto minmax(0, 1fr) auto auto auto; grid-template-areas: "status status status status" "shelf shelf shelf shelf" "tools out view dock" "time time time time" "range range range range" "cmd cmd cmd cmd"; }
.se[data-layout=studio] > .se-view { grid-area: view; min-height: 0; }
.se[data-layout=studio] .se-overlay, .se[data-layout=studio] .se-hint { display: none; }
.se[data-layout=studio] .em-bar { top: calc(var(--ap-y, 0px) + 34px); left: var(--bar-cx, calc(var(--ap-x, 0px) + var(--ap-w, 100%) / 2)); max-width: calc(var(--ap-w, 100%) - 16px); flex-wrap: wrap; justify-content: center; }
.se[data-layout=studio] .em-adjust { left: calc(var(--ap-x, 0px) + 10px); bottom: calc(100% - var(--ap-y, 0px) - var(--ap-h, 100%) + 40px); }
.se[data-layout=studio].st-full > :not(.se-view):not(.st-status) { display: none; }
.st-status { grid-area: status; display: flex; align-items: center; gap: 2px; height: 34px; padding: 0 6px; background: var(--bg-1); border-bottom: 1px solid var(--line); overflow: hidden; min-width: 0; }
.st-grp { display: flex; align-items: center; gap: 1px; flex: none; }
.st-div { width: 1px; height: 18px; background: var(--line-2); margin: 0 5px; flex: none; }
.st-b { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 26px; min-width: 26px; padding: 0 6px; border-radius: 6px; color: var(--text-2); font-size: 12px; cursor: pointer; white-space: nowrap; flex: none; }
.st-b:hover { background: var(--bg-3); color: var(--text); }
.st-b.on { background: color-mix(in srgb, var(--accent) 24%, transparent); color: var(--text); }
.st-b:disabled, .st-b.off { opacity: .4; cursor: default; background: none; }
.st-b:focus-visible { outline: 2px solid var(--accent); }
.st-b.prim { background: var(--accent); color: #0b0c0f; font-weight: 600; padding: 0 10px; }
.st-b.prim:hover { filter: brightness(1.08); }
.st-b.big { font-weight: 600; color: var(--text); padding: 0 8px; }
.st-status .grow { flex: 1; min-width: 6px; }
.st-status .chip { height: 26px; max-width: 200px; }
.st-seg { display: flex; background: var(--bg-2); border-radius: 7px; padding: 1px; }
.st-seg .st-b { height: 24px; min-width: 28px; }
@media (max-width: 1360px) { .st-status .st-lbl-opt { display: none; } }
.st-shelf { grid-area: shelf; display: flex; flex-direction: column; background: var(--bg-1); border-bottom: 1px solid var(--line); min-width: 0; }
.st-shtabs { display: flex; align-items: flex-end; gap: 1px; padding: 3px 8px 0; overflow-x: auto; scrollbar-width: none; }
.st-shtabs button { all: unset; cursor: pointer; font-size: 11.5px; padding: 3px 10px 4px; border-radius: 6px 6px 0 0; color: var(--text-3); white-space: nowrap; }
.st-shtabs button:hover { color: var(--text); background: var(--bg-2); }
.st-shtabs button.on { color: var(--text); background: var(--bg-3); font-weight: 600; }
.st-shrow { display: flex; align-items: center; gap: 2px; padding: 4px 8px; background: var(--bg-3); min-height: 40px; overflow-x: auto; scrollbar-width: thin; }
.st-shrow .st-b { width: 34px; height: 32px; padding: 0; border-radius: 7px; color: var(--text); }
.st-shrow .st-b:hover { background: var(--bg-4); }
.st-shrow .st-div { height: 24px; background: var(--line-3, var(--line-2)); }
.st-shrow .st-empty { font-size: 12px; color: var(--text-3); padding: 0 6px; }
.st-tools { grid-area: tools; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 6px 0; background: var(--bg-1); border-right: 1px solid var(--line); min-height: 0; overflow-y: auto; scrollbar-width: none; }
.st-tools .st-b { width: 30px; height: 30px; padding: 0; }
.st-tools .st-hdiv { width: 22px; height: 1px; background: var(--line-2); margin: 5px 0; flex: none; }
.st-tools .grow { flex: 1; }
.st-out { grid-area: out; position: relative; display: flex; min-width: 0; min-height: 0; background: var(--bg-1); border-right: 1px solid var(--line); }
.st-out > .se-left { flex: 1; min-width: 0; border-right: 0; }
.st-fwrap { padding: 0 8px 6px; flex: none; }
.st-filter { height: 26px; font-size: 12px; width: 100%; }
.st-out > .se-left { display: flex; flex-direction: column; }
.st-out > .se-left > .se-tree { flex: 1; min-height: 0; overflow-y: auto; }
.st-dock { grid-area: dock; position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; background: var(--bg-1); border-left: 1px solid var(--line); }
.st-dtabs { display: flex; gap: 1px; padding: 5px 6px 0; border-bottom: 1px solid var(--line); flex: none; }
.st-dtabs button { all: unset; cursor: pointer; font-size: 12px; padding: 5px 10px 6px; border-radius: 6px 6px 0 0; color: var(--text-3); white-space: nowrap; display: inline-flex; gap: 5px; align-items: center; }
.st-dtabs button:hover { color: var(--text); }
.st-dtabs button.on { color: var(--text); background: var(--bg-2); box-shadow: inset 0 -2px 0 var(--accent); }
.st-dbody { flex: 1; min-height: 0; position: relative; overflow: hidden; display: flex; flex-direction: column; }
.st-dbody > .se-right { flex: 1; border-left: 0; min-height: 0; }
.st-ts { overflow-y: auto; flex: 1; }
.st-res { position: absolute; top: 0; bottom: 0; width: 6px; cursor: col-resize; z-index: 3; }
.st-out > .st-res { right: -3px; } .st-dock > .st-res { left: -3px; }
.st-res:hover, .st-res.drag { background: color-mix(in srgb, var(--accent) 40%, transparent); }
.st-time { grid-area: time; display: flex; align-items: stretch; gap: 6px; height: 34px; padding: 0 6px 0 8px; background: var(--bg-1); border-top: 1px solid var(--line); }
.st-tbox { flex: 1; position: relative; min-width: 0; cursor: pointer; }
.st-tbox canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.st-tctl { display: flex; align-items: center; gap: 1px; flex: none; }
.st-tctl .st-b { min-width: 24px; height: 24px; padding: 0 4px; }
.st-tctl input.num { width: 58px !important; height: 24px; font-variant-numeric: tabular-nums; }
.st-range { grid-area: range; display: flex; align-items: center; gap: 6px; height: 30px; padding: 0 8px; background: var(--bg-1); border-top: 1px solid var(--line); font-size: 12px; color: var(--text-3); }
.st-range input.num { width: 58px !important; height: 22px; font-variant-numeric: tabular-nums; }
.st-rtrack { flex: 1; position: relative; height: 18px; background: var(--bg-3); border-radius: 9px; min-width: 60px; }
.st-rthumb { position: absolute; top: 2px; bottom: 2px; background: var(--bg-5, var(--bg-4)); box-shadow: inset 0 0 0 1px var(--line-2); border-radius: 7px; cursor: grab; display: flex; align-items: center; justify-content: space-between; }
.st-rthumb:hover { background: color-mix(in srgb, var(--accent) 22%, var(--bg-4)); }
.st-rthumb span { width: 9px; height: 100%; cursor: ew-resize; border-radius: 9px; }
.st-rthumb span:hover { background: rgba(255,255,255,.18); }
.st-range select { height: 22px; font-size: 12px; width: auto; padding: 0 20px 0 6px; }
.st-range .st-b { height: 24px; }
.st-range .st-b.rec.on { background: #e5484d; color: #fff; }
.st-cmd { grid-area: cmd; display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 6px; background: var(--bg-2); border-top: 1px solid var(--line); font-size: 12px; }
.st-cmode { all: unset; cursor: pointer; font: 600 11px var(--mono); padding: 3px 7px; border-radius: 5px; background: var(--bg-4); color: var(--text); flex: none; }
.st-cin { flex: 0 1 420px; min-width: 120px; height: 22px; border: 0; border-radius: 5px; background: var(--bg); color: var(--text); font: 12px var(--mono); padding: 0 8px; outline: none; }
.st-cin:focus { box-shadow: 0 0 0 1px var(--accent); }
.st-cres { flex: 0 1 300px; min-width: 60px; font: 12px var(--mono); color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 6px; border-radius: 5px; background: var(--bg-1); }
.st-cres.err { color: #ff8b8b; }
.st-cres:empty { display: none; }
.st-help { flex: 1; min-width: 0; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; }
.st-sec { border-bottom: 1px solid var(--line); padding: 10px 12px 12px; display: flex; flex-direction: column; gap: 8px; }
.st-sec-h { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
.st-row { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); }
.st-row > span:first-child { flex: 1; }
.st-brushes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.st-brushes .st-b { flex-direction: column; height: 46px; font-size: 11px; gap: 3px; }
.st-keys { display: grid; grid-template-columns: auto 1fr; gap: 6px 18px; font-size: 13px; }
.st-keys kbd { font: 12px var(--mono); background: var(--bg-3); border-radius: 5px; padding: 2px 7px; white-space: nowrap; justify-self: start; }
`;

/**
 * env: { E (the scene editor), ctx (the app context), settings, renderImage(), turntable(), aiMenu(), simpleMenus() }.
 * Returns { active, apply(), menus(), keyGuard(e), onTime(t, playing), onStatus(), onEdit(), onValues(r), setWorkspace(id), setLayout(id), setTask(id) }.
 */
export function createStudio(env) {
  injectCSS('studio-ui', CSS);
  const { E, settings, ctx } = env; const P = E.parts, T = E.tb, vp = E.vp;
  const S = { on: true, workspace: 'general', task: 'model', ws: {}, nav: 'studio', selStyle: 'wire', custom: [], cmdMode: 'cmd', ...(settings.get('3d.studio', {}) || {}) };
  if (!WORKSPACES[S.workspace]) S.workspace = 'general'; if (!TASKS[S.task]) S.task = 'model';
  let active = false, mounted = false, full = false;
  const save = debounceSave();
  const orig = { tb: [...P.toolbar.children] };
  const wsState = (id = S.workspace) => (S.ws[id] ||= { ...WORKSPACES[id], panes: null });
  let lastX = innerWidth / 2, lastY = innerHeight / 2;

  /* ---------- Shared little pieces ---------- */
  const sb = (ic, title, onClick, { label = null, cls = '', on = false, help = null } = {}) => {
    const b = h('button.st-b' + (cls ? '.' + cls.split(' ').join('.') : '') + (on ? '.on' : ''), { type: 'button', title, 'aria-label': title, dataset: { help: help || title }, onclick: (e) => onClick(e, b) }, ic ? icon(ic, 15) : null, label ? h('span', label) : null);
    return b;
  };
  const div = () => h('div.st-div');

  /* ---------- Status line ---------- */
  const taskBtn = sb(TASKS[S.task].icon, 'Task: changes the menus to the tools for it (F2 to F6)', (e) => dropdown(e.currentTarget, Object.entries(TASKS).map(([id, t]) => ({ label: t.label, icon: t.icon, shortcut: t.key, checked: S.task === id, onClick: () => setTask(id) })), { minWidth: 210 }), { label: TASKS[S.task].label, cls: 'big' });
  taskBtn.append(icon('chevron-down', 12));
  const compSeg = h('div.st-seg');
  const COMP = [['object', 'box', 'Objects (F8)'], ['vert', 'dot', 'Points (F9)'], ['edge', 'slash', 'Edges (F10)'], ['face', 'square', 'Faces (F11)']];
  const compBtns = COMP.map(([m, ic, t]) => { const b = sb(ic, t, () => setComponent(m)); compSeg.append(b); return [m, b]; });
  const snapB = sb('magnet', 'Snap to the grid and 15° steps', () => { E.setSnap(!vp.snap); paintStatus(); });
  const symB = sb('flip-horizontal-2', 'Symmetry: edit both sides of a shape at once (in Points, Edges or Faces)', () => editOpt('mirror'));
  const softB = sb('circle-dashed', 'Soft selection: nearby points follow with a falloff (O)', () => editOpt('prop'));
  const localB = sb('globe', 'Handles follow the world’s axes. Click for the object’s own axes.', () => { E.setLocal(!E.localSpace); paintStatus(); });
  const renderB = sb('aperture', 'Render the view (F12)', () => env.renderImage(), { label: 'Render', cls: 'prim' });
  const outB = sb('list-tree', 'Outliner: the list of objects', () => togglePanel('out'));
  const dockB = sb('panel-right', 'Channels, Attributes and Tool settings', () => togglePanel('dock'));
  const shelfB = sb('panels-top-left', 'Shelf of tools', () => togglePanel('shelf'));
  const timeB = sb('film', 'Time bar and range bar', () => togglePanel('time'));
  const cmdB = sb('terminal', 'Command line', () => togglePanel('cmd'));
  const wsBtn = sb(WORKSPACES[S.workspace].icon, 'Workspace: how the panels are arranged', (e) => dropdown(e.currentTarget, workspaceMenu(), { alignRight: true, minWidth: 240 }), { label: WORKSPACES[S.workspace].label, cls: 'big' });
  wsBtn.append(icon('chevron-down', 12));
  const sceneSlot = h('div.st-grp'), undoSlot = h('div.st-grp');
  const statusEl = h('div.st-status',
    taskBtn, div(), sceneSlot,
    sb('plus', 'Create: shapes, lights, cameras, characters…', (e) => dropdown(e.currentTarget, E.addMenu(), { minWidth: 230 })),
    sb('upload', 'Import a 3D model', () => E.addMenu().find((x) => x?.label === 'Import 3D model…')?.onClick()),
    div(), compSeg, div(), h('div.st-grp', snapB, localB, symB, softB), div(), undoSlot, div(),
    h('div.st-grp', renderB, sb('clapperboard', 'Render the animation (Ctrl+F12)', () => E.renderAnimationDialog()), sb('video', 'Record a turntable video', () => env.turntable()), sb('sliders-horizontal', 'Render settings', () => showRenderSettings())),
    h('div.grow'),
    sb('sparkles', 'AI helpers', (e) => dropdown(e.currentTarget, env.aiMenu(), { alignRight: true, minWidth: 260 }), { label: 'AI', cls: 'st-lbl-opt' }),
    sb('download', 'Export the scene or the selection', (e) => dropdown(e.currentTarget, E.exportMenu(), { alignRight: true, minWidth: 250 })),
    div(), h('div.st-grp', outB, shelfB, dockB, timeB, cmdB), div(), wsBtn);

  /* ---------- Shelf ---------- */
  const SHELVES = {
    shapes: { label: 'Shapes', items: () => [...['box', 'sphere', 'cylinder', 'cone', 'pyramid', 'torus', 'capsule', 'roundedBox', 'plane', 'icosahedron', 'torusKnot', 'teapot'].map((k) => item('shape.' + k, PRIMITIVES[k].icon, `Add a ${PRIMITIVES[k].label.toLowerCase()}`, () => E.addObject(newRecord(k)))), '-',
      item('shape.text', 'type', 'Add 3D text', () => E.addObject(newRecord('text'))), item('shape.terrain', 'mountain', 'Add a landscape', () => E.addObject(newRecord('terrain'))), item('shape.empty', 'boxes', 'Add an empty group', () => E.addObject(newRecord('empty'), { ground: false }))] },
    model: { label: 'Modeling', items: () => [item('edit.enter', 'pen-tool', 'Edit the selected shape point by point (Tab)', () => enterEdit()), item('sculpt.enter', 'brush', 'Sculpt the selected shape', () => enterSculpt()), '-',
      ...EDIT_OPS.map((k) => item('op.' + k, OP_ICON[k] || 'settings', `${OPS[k]?.label || k}${OPS[k]?.desc ? ': ' + OPS[k].desc : ''} (in Points, Edges or Faces)`, () => runOp(k))), '-',
      item('mod.group', 'boxes', 'Group the selection (Ctrl+G)', () => E.groupSelected()), item('mod.dup', 'copy', 'Duplicate (Ctrl+D)', () => E.duplicate(E.topSelected())), item('mod.ground', 'arrow-down-to-line', 'Drop to the ground', () => { for (const id of E.selIds()) E.dropToGround(id); })] },
    curves: { label: 'Curves', items: () => [item('curve.draw', 'pen-line', 'Draw a curve on the ground', () => E.curveMode.startDraw({ on: 'ground' })), item('curve.up', 'pencil', 'Draw an upright curve, facing the view (a profile to revolve)', () => E.curveMode.startDraw({ on: 'view' })), item('curve.on', 'magnet', 'Draw a curve on shapes', () => E.curveMode.startDraw({ on: 'surface' })), '-',
      item('curve.circle', 'circle', 'Add a circle curve', () => E.addCurve('circle')), item('curve.square', 'square', 'Add a square curve', () => E.addCurve('square')), item('curve.spiral', 'spline', 'Add a spiral curve (give it a thickness for a spring)', () => E.addCurve('spiral')), '-',
      ...Object.entries(SURFACE_OPS).map(([k, o]) => item('surf.' + k, o.icon, `${o.label}: ${o.desc}`, () => E.makeSurface(k))), '-',
      item('curve.edit', 'pen-tool', 'Edit the selected curve’s points (Tab)', () => { const r = E.selected; if (r?.type === 'curve') E.curveMode.enter(r.id); else toast('Select a curve first.'); })] },
    uv: { label: 'UVs', items: () => [item('uv.editor', 'layout-grid', 'Open the UV editor beside the view', () => E.openUVEditor()), item('uv.check', 'grid-3x3', 'Test grid on shapes: shows how the texture layout stretches', () => E.vp.setUVChecker(!E.vp.uvChecker)), '-',
      item('uv.unwrap', 'scan', 'Unwrap: find seams, unfold and pack (the selected faces, or the whole shape)', () => uvAct('unwrap')), item('uv.auto', 'box', 'Automatic projection from six sides', () => uvAct('auto')), item('uv.planar', 'square', 'Flat projection (best fit)', () => uvAct('planar', 'best')), item('uv.cyl', 'cylinder', 'Cylinder projection', () => uvAct('cylinder', 'best')), item('uv.ball', 'globe', 'Ball projection', () => uvAct('sphere', 'y')), item('uv.box', 'package', 'Box projection', () => uvAct('box')), '-',
      item('uv.cut', 'scissors', 'Cut the texture layout along the selected edges', () => uvAct('cut')), item('uv.sew', 'link-2', 'Sew the selected edges together', () => uvAct('sew', false)), item('uv.unfold', 'expand', 'Unfold with the least stretching', () => uvAct('unfold')), item('uv.pack', 'layout-dashboard', 'Pack the pieces into the square', () => uvAct('layout'))] },
    sculpt: { label: 'Sculpt', items: () => Object.entries(BRUSHES).map(([k, b]) => item('brush.' + k, b.icon, `${b.label}: ${b.desc}`, () => enterSculpt(k))) },
    rig: { label: 'Rigging', items: () => [item('rig.person', 'person-standing', 'Add a person', () => clickAdd('Character', 0)), item('rig.pose', 'hand', 'Pose the selected character (Tab)', () => { const r = E.selected; if (r?.type === 'character') E.poseMode.enter(r.id); else toast('Select a character to pose it.'); }), '-',
      item('rig.group', 'boxes', 'Group: parts move with their group', () => E.groupSelected()), item('rig.unparent', 'corner-up-right', 'Take the selection out of its group', () => { for (const id of E.selIds()) E.setParent(id, null); }), '-',
      ...(E.rig?.shelf ? E.rig.shelf(item) : []), ...(E.deform?.shelf ? ['-', ...E.deform.shelf(item)] : [])] },
    anim: { label: 'Animation', items: () => [item('anim.key', 'diamond', 'Key the selection at the playhead (S)', () => E.keySelected()), item('anim.auto', 'circle-dot', 'Auto key: every change becomes a key', () => { E.timeline.auto = !E.timeline.auto; paintRange(); }), '-',
      item('anim.motion', 'sparkles', 'Ready-made motions for the selection', (e) => { const r = E.selected; if (!r) { toast('Select an object first.'); return; } dropdown(e.currentTarget, E.timeline.motionItems(r), { minWidth: 230 }); }),
      item('anim.cam', 'camera', 'Put the camera where your view is (a key at the playhead)', () => E.cameraFromView()), item('anim.look', 'scan-eye', 'Look through the scene camera', () => E.toggleLookThrough()), '-',
      item('anim.play', 'play', 'Play or stop (Alt+V)', () => E.timeline.toggle()), item('anim.dope', 'list-video', 'Show the dope sheet in a view', () => setLayout('viewDope')), item('anim.graph', 'spline', 'Show the graph editor: the motion as curves', () => E.openGraphEditor()), '-',
      item('anim.flat', 'minus', 'Flat tangents on the selected keys: ease out of and into them', () => E.graphEditor.setTangents('flat')), item('anim.linear', 'trending-up', 'Linear tangents on the selected keys', () => E.graphEditor.setTangents('linear')), item('anim.step', 'baseline', 'Stepped keys: hold, then jump (for blocking out)', () => E.graphEditor.setTangents('step')), item('anim.auto', 'activity', 'Auto tangents: smooth, never swinging past a key', () => E.graphEditor.setTangents('auto')),
      item('anim.cycle', 'repeat', 'Cycle: the selection’s animation repeats before and after its keys', () => E.graphEditor.setCycles({ pre: 'cycle', post: 'cycle' })), '-',
      item('anim.trail', 'route', 'Motion trail: the path the selection takes', () => E.motionViz.toggle('trail')), item('anim.ghost', 'ghost', 'Ghosts: see-through copies of the selection before and after the playhead', () => E.motionViz.toggle('ghosts')), '-',
      item('anim.preview', 'film', 'Preview video: a quick video of the view to check timing (right-click for options)', () => E.playblast(), { menu: () => [{ label: 'Preview video options…', onClick: () => E.playblastDialog() }] }), item('anim.render', 'clapperboard', 'Render the animation', () => E.renderAnimationDialog())] },
    render: { label: 'Rendering', items: () => [item('light.sun', 'sun', 'Add a sun', () => E.addObject(newRecord('sun'))), item('light.point', 'lightbulb', 'Add a light bulb', () => E.addObject(newRecord('point'))), item('light.spot', 'flashlight', 'Add a spotlight', () => E.addObject(newRecord('spot'))), item('light.sky', 'cloud-sun', 'Add a sky light', () => E.addObject(newRecord('hemisphere'))), item('cam.add', 'camera', 'Add a camera where you are looking from', () => E.cameraFromView()), '-',
      item('render.image', 'aperture', 'Render the view (F12)', () => env.renderImage()), item('render.anim', 'clapperboard', 'Render the animation', () => E.renderAnimationDialog()), item('render.turn', 'video', 'Record a turntable', () => env.turntable()), item('render.settings', 'sliders-horizontal', 'Render settings', () => showRenderSettings())] },
    fx: { label: 'Effects', items: () => { const fx = E.addMenu().find((x) => x?.label === 'Effects & water')?.submenu || []; return [...fx.filter((x) => x && x !== '-' && !x.header && !x.fx).map((x, i) => item('fx.' + i, x.icon || 'sparkles', 'Add ' + x.label.toLowerCase(), () => x.onClick())), ...(E.fx?.shelf ? ['-', ...E.fx.shelf(item)] : [])]; } },
    custom: { label: 'Custom', items: () => [...S.custom.map((c, i) => item('custom.' + i, c.icon || 'terminal', c.label + (c.cmd ? ` (${c.cmd})` : ''), () => runCustom(c), { custom: i })), item('custom.add', 'plus', 'New button from a command…', () => newCustom())] },
  };
  function uvAct(name, ...args) { const r = E.selected; if (!E.editMode?.active && r?.type !== 'mesh') { toast('Select a shape first.'); return; } E.uvEditor.actions[name](...args); }
  const ALL_ITEMS = new Map();
  function item(id, ic, title, run, extra = {}) { const it = { id, icon: ic, title, run, ...extra }; ALL_ITEMS.set(id, it); return it; }
  let shelfTab = wsState().shelf || 'shapes';
  const shTabs = h('div.st-shtabs'), shRow = h('div.st-shrow');
  const shelfEl = h('div.st-shelf', shTabs, shRow);
  function renderShelf() {
    if (!SHELVES[shelfTab]) shelfTab = 'shapes';
    shTabs.replaceChildren(...Object.entries(SHELVES).map(([id, s]) => h('button' + (id === shelfTab ? '.on' : ''), { type: 'button', onclick: () => { shelfTab = id; wsState().shelf = id; save(); renderShelf(); } }, s.label)));
    const its = SHELVES[shelfTab].items();
    shRow.replaceChildren(...its.map((it) => {
      if (it === '-') return div();
      const b = sb(it.icon, it.title, (e) => it.run(e));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); dropdown(b, it.custom != null ? [{ label: 'Remove from the Custom shelf', icon: 'trash-2', onClick: () => { S.custom.splice(it.custom, 1); save(); renderShelf(); } }] : it.id === 'custom.add' ? [] : [...(it.menu ? [...it.menu(), '-'] : []), { label: 'Add to the Custom shelf', icon: 'plus', onClick: () => { S.custom.push({ ref: it.id, label: it.title.split(' (')[0].split(':')[0], icon: it.icon }); save(); toast('Added to the Custom shelf', { ms: 1400 }); } }], { minWidth: 220 }); });
      return b;
    }));
  }
  function runCustom(c) { if (c.ref) { if (!ALL_ITEMS.has(c.ref)) for (const s of Object.values(SHELVES)) s.items(); const it = ALL_ITEMS.get(c.ref); if (it) it.run({ currentTarget: shRow }); else toast('That tool is not there any more.'); } else if (c.cmd) runLine(c.cmd, c.mode || 'cmd'); }
  async function newCustom() {
    const cmd = await ask({ title: 'New shelf button', label: 'A command to run, e.g. “cube 2 0.2 2” or “select -type light”. Type help in the command line for the list.', placeholder: 'sphere 0.5' }); if (!cmd?.trim()) return;
    const label = await ask({ title: 'Name the button', label: 'Shown when the pointer rests on it.', value: cmd.trim().split(' ')[0] }); if (label == null) return;
    S.custom.push({ cmd: cmd.trim(), label: label.trim() || cmd.trim(), icon: 'terminal' }); save(); renderShelf();
  }

  /* ---------- Tool box ---------- */
  const toolBtns = [['select', 'mouse-pointer-2', 'Select (Q): pick objects without the handles'], ['translate', 'move', 'Move (W)'], ['rotate', 'rotate-3d', 'Turn (E)'], ['scale', 'scaling', 'Size (R)']].map(([v, ic, t]) => [v, sb(ic, t, () => setTool(v))]);
  const layoutBtns = ['single', 'four', 'twoH', 'viewDope', 'viewGraph'].map((id) => [id, sb(PANE_LAYOUTS[id].icon, PANE_LAYOUTS[id].label, () => setLayout(id))]);
  const toolsEl = h('div.st-tools', ...toolBtns.map(([, b]) => b), h('div.st-hdiv'), sb('scan', 'Frame everything (A)', () => vp.frame(null)), sb('focus', 'Frame the selection (F)', () => panes.frameSel()), h('div.st-hdiv'), ...layoutBtns.map(([, b]) => b),
    sb('layout-grid', 'More layouts', (e) => dropdown(e.currentTarget, layoutMenu(), { minWidth: 230 })), h('div.grow'), sb('keyboard', 'Keyboard shortcuts', () => showKeys()));
  function setTool(v) { if (v === 'select') { vp.navTool = 'select'; vp.request(); } else E.setMode(v); paintTools(); }
  function paintTools() { const v = vp.navTool === 'select' ? 'select' : T.modeSeg.get?.() || 'translate'; for (const [k, b] of toolBtns) b.classList.toggle('on', k === v); for (const [k, b] of layoutBtns) b.classList.toggle('on', panes.layout === k); }

  /* ---------- Outliner ---------- */
  const filter = h('input.input.st-filter', { type: 'search', placeholder: 'Search the scene', 'aria-label': 'Search the scene', oninput: () => filterTree() }); const fwrap = h('div.st-fwrap', filter);
  function filterTree() { const q = filter.value.trim().toLowerCase(); for (const r of P.tree.querySelectorAll('.se-row')) r.style.display = !q || (r.querySelector('.nm')?.textContent || '').toLowerCase().includes(q) ? '' : 'none'; }
  new MutationObserver(() => { if (filter.value) filterTree(); }).observe(P.tree, { childList: true }); // the list is rebuilt after changes
  const outRes = h('div.st-res', { title: 'Drag to resize' }); const outCol = h('div.st-out', outRes); colResize(outRes, 'out');

  /* ---------- Right dock ---------- */
  const channels = createChannels({ E });
  const toolSet = h('div.st-ts');
  const DOCK = { channels: ['Channels', 'sliders-vertical', () => channels.el], attributes: ['Attributes', 'sliders-horizontal', () => P.right], tools: ['Tool settings', 'settings', () => { renderToolSettings(); return toolSet; }] };
  const dTabs = h('div.st-dtabs'), dBody = h('div.st-dbody'); const dockRes = h('div.st-res', { title: 'Drag to resize' });
  const dockCol = h('div.st-dock', dockRes, dTabs, dBody); colResize(dockRes, 'dock');
  let dockTab = wsState().dock || 'channels';
  function renderDock() {
    if (!DOCK[dockTab]) dockTab = 'channels';
    dTabs.replaceChildren(...Object.entries(DOCK).map(([id, [label, ic]]) => h('button' + (id === dockTab ? '.on' : ''), { type: 'button', onclick: () => showDock(id) }, icon(ic, 13), label)));
    const c = DOCK[dockTab][2](); if (dBody.firstChild !== c || dBody.children.length !== 1) dBody.replaceChildren(c);
    if (dockTab === 'channels') channels.refresh();
  }
  function showDock(id) { dockTab = id; wsState().dock = id; if (!wsState().dockOn && wsState().dockOn !== undefined) wsState().dockOn = true; save(); applyPanels(); renderDock(); }
  function showRenderSettings() { E.showRightTab('render'); showDock('attributes'); }
  function renderToolSettings() {
    const out = [];
    const sec = (title, ...kids) => h('div.st-sec', h('div.st-sec-h', title), ...kids.filter(Boolean));
    const row = (label, control) => h('div.st-row', h('span', label), control);
    const chk = (v, on) => { const c = h('input', { type: 'checkbox', checked: !!v, onchange: () => on(c.checked) }); return c; };
    out.push(sec('Move, turn and size', row('Handles follow the object’s own axes', chk(E.localSpace, (v) => { E.setLocal(v); paintStatus(); })), row('Snap to the grid and 15° steps', chk(vp.snap, (v) => { E.setSnap(v); paintStatus(); }))));
    if (E.tool?.name === 'edit') {
      const o = E.editMode.options;
      out.push(sec('Points, edges and faces', row('Soft selection', chk(o.prop, (v) => E.editMode.setOption('prop', v))),
        row('Soft selection size', num({ value: o.propR ?? 1, min: 0.05, max: 50, step: 0.05, width: 70, onChange: (v) => E.editMode.setOption('propR', v) })),
        row('Symmetry (mirror across X)', chk(o.mirror, (v) => E.editMode.setOption('mirror', v))), row('See through the shape', chk(o.xray, (v) => E.editMode.setOption('xray', v)))));
    }
    if (E.tool?.name === 'sculpt') {
      const o = E.sculptMode.options;
      out.push(sec('Brush', h('div.st-brushes', ...Object.entries(BRUSHES).map(([k, b]) => { const x = sb(b.icon, b.desc, () => { E.sculptMode.setBrush(k); renderToolSettings(); }, { label: b.label, on: o.brush === k }); return x; })), h('div.small.muted', 'Size, strength and more are in Attributes.')));
    }
    const navSel = select({ options: [{ value: 'studio', label: 'Studio (Alt + drag)' }, ...Object.entries(NAV_SCHEMES).filter(([k]) => k !== 'studio').map(([k, s]) => ({ value: k, label: s.label }))], value: S.nav, onChange: (v) => { S.nav = v; save(); setNav(); } });
    const selSel = select({ options: [{ value: 'wire', label: 'A bright wireframe' }, { value: 'box', label: 'A box around them' }], value: S.selStyle, onChange: (v) => setSelectionStyle(v) });
    out.push(sec('Views', row('Camera controls', navSel), row('Selected objects show as', selSel), h('div.small.muted', NAV_SCHEMES[S.nav]?.hint || '')));
    toolSet.replaceChildren(...out);
  }

  /* ---------- Views ---------- */
  let dopeWas = null;
  const panes = createPanes({
    E, onChange: () => { wsState().panes = panes.state(); wsState().layout = panes.layout; save(); paintTools(); placeBars(); },
    onActive: () => placeBars(),
    setSelectionStyle: (v) => setSelectionStyle(v),
    editors: {
      dope: { label: 'Dope sheet', icon: 'list-video',
        mount(body) { const tl = E.timeline; dopeWas = tl.collapsed; body.append(tl.el); tl.setCollapsed(false); tl.active = true; requestAnimationFrame(() => tl.draw()); },
        unmount() { const tl = E.timeline; if (dopeWas != null) tl.setCollapsed(dopeWas); dopeWas = null; tl.el.remove(); } },
      uv: { label: 'UV editor', icon: 'layout-grid', mount(body) { E.uvEditor.mount(body); }, unmount() { E.uvEditor.unmount(); } },
      graph: { label: 'Graph editor', icon: 'spline', mount(body) { E.graphEditor.mount(body); }, unmount() { E.graphEditor.unmount(); } },
      script: { label: 'Script editor', icon: 'square-terminal', mount(body) { E.scriptEditor.mount(body); }, unmount() { E.scriptEditor.unmount(); } },
    },
  });
  // In Studio the UV editor opens in a view beside the 3D view (elsewhere it floats).
  E.uvHost = () => { if (!active) return false; if (!panes.hasEditor('uv')) setLayout('viewUV'); return true; };
  E.graphHost = () => { if (!active) return false; if (!panes.hasEditor('graph')) setLayout('viewGraph'); return true; };
  E.scriptHost = () => { if (!active) return false; if (!panes.hasEditor('script')) setLayout('viewScript'); return true; };
  /** Tool bars (Edit shape, Sculpt, Pose) sit at the top of the active view, below its header. */
  function placeBars() {
    if (!mounted) return; const c = panes.activeCell; const vr = P.view.getBoundingClientRect(); const r = c && !c.editor ? c.el.getBoundingClientRect() : vr;
    const set = (k, v) => P.view.style.setProperty(k, Math.round(v) + 'px'); set('--ap-x', r.left - vr.left); set('--ap-y', r.top - vr.top); set('--ap-w', r.width); set('--ap-h', r.height);
    // a mode bar (Edit shape, Sculpt, Posing) is centred over the active view but never runs out of the views
    const bar = P.view.querySelector(':scope > .em-bar'); if (bar) { const half = Math.min(bar.offsetWidth, vr.width - 16) / 2; set('--bar-cx', Math.max(8 + half, Math.min(vr.width - 8 - half, r.left - vr.left + r.width / 2))); }
  }
  new ResizeObserver(() => placeBars()).observe(P.view);
  new MutationObserver(() => placeBars()).observe(P.view, { childList: true }); // a mode bar appeared or changed
  function setSelectionStyle(v) { S.selStyle = v === 'box' ? 'box' : 'wire'; vp.selectionStyle = S.selStyle; vp.select(vp.selected); vp.setExtra(vp.extraIds || []); vp.paneDirty(); vp.request(); save(); panes.paintAll(); }
  function layoutMenu() { return [{ header: 'Views' }, ...Object.entries(PANE_LAYOUTS).map(([id, l]) => ({ label: l.label, icon: l.icon, checked: panes.layout === id, onClick: () => setLayout(id) }))]; }
  function setLayout(id) { if (!PANE_LAYOUTS[id]) { toast('Layouts: ' + Object.keys(PANE_LAYOUTS).join(', ')); return; } panes.set(id); wsState().layout = id; wsState().panes = panes.state(); save(); paintTools(); }

  /* ---------- Time bar ---------- */
  const tcan = h('canvas'); const tbox = h('div.st-tbox', { title: 'Drag to move through time. Red marks are the selection’s keys.', dataset: { help: 'Time bar: drag to scrub. Red marks are keys of the selected objects. Alt+V plays.' } }, tcan);
  const frameIn = num({ value: 0, min: -100000, step: 1, width: 58, title: 'Current frame', onChange: (v) => E.timeline.setTime(v / fps()) });
  const playB = sb('play', 'Play (Alt+V)', () => E.timeline.toggle()); const backB = sb('play', 'Play backwards', () => E.timeline.backwards ? E.timeline.pause() : E.timeline.play(-1)); backB.firstChild.style.transform = 'scaleX(-1)';
  const timeEl = h('div.st-time', tbox, h('div.st-tctl', frameIn,
    sb('skip-back', 'First frame of the range (Home)', () => E.timeline.setTime(range()[0])), sb('step-back', 'Previous key (,)', () => E.timeline.jumpKey(-1)), sb('chevron-left', 'Previous frame (Alt+,)', () => stepFrame(-1)),
    backB, playB, sb('chevron-right', 'Next frame (Alt+.)', () => stepFrame(1)), sb('step-forward', 'Next key (.)', () => E.timeline.jumpKey(1)), sb('skip-forward', 'Last frame of the range (End)', () => E.timeline.setTime(range()[1]))));
  const fps = () => A.animSettings(E.doc).fps;
  const range = () => A.playRange(A.animSettings(E.doc));
  function stepFrame(d) { E.timeline.pause(); E.timeline.setTime(A.snapTime(E.timeline.time, fps()) + d / fps()); }
  let tW = 0, tH = 0, tDpr = 1, colors = null;
  new ResizeObserver(() => { const r = tbox.getBoundingClientRect(); tDpr = Math.min(2, devicePixelRatio || 1); tW = Math.round(r.width); tH = Math.round(r.height); tcan.width = Math.max(1, tW * tDpr); tcan.height = Math.max(1, tH * tDpr); drawTime(); }).observe(tbox);
  function readColors() { const cs = getComputedStyle(P.el); return { text: cs.getPropertyValue('--text-2').trim() || '#ccc', dim: cs.getPropertyValue('--text-3').trim() || '#888', line: cs.getPropertyValue('--line-2').trim() || '#444', bg: cs.getPropertyValue('--bg-2').trim() || '#222', accent: cs.getPropertyValue('--accent').trim() || '#3fe0a5' }; }
  function drawTime() {
    if (!tW || !E.doc || !mounted) return; colors ||= readColors();
    const g = tcan.getContext('2d'); g.setTransform(tDpr, 0, 0, tDpr, 0, 0); g.clearRect(0, 0, tW, tH);
    const f = fps(), [a, b] = range(); const fa = Math.round(a * f), fb = Math.max(fa + 1, Math.round(b * f)); const px = (fr) => 8 + ((fr - fa) / (fb - fa)) * (tW - 16);
    g.fillStyle = colors.bg; g.fillRect(0, 6, tW, tH - 12);
    const ppf = (tW - 16) / (fb - fa); const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000]; const lab = steps.find((s) => s * ppf >= 46) || 10000;
    g.font = '10.5px system-ui, sans-serif'; g.textBaseline = 'middle';
    for (let fr = Math.ceil(fa); fr <= fb; fr++) {
      const x = Math.round(px(fr)) + 0.5; const major = fr % lab === 0;
      if (!major && ppf < 4) continue;
      g.strokeStyle = colors.line; g.globalAlpha = major ? 0.9 : 0.45; g.beginPath(); g.moveTo(x, tH - 7); g.lineTo(x, tH - (major ? 15 : 10)); g.stroke(); g.globalAlpha = 1;
      if (major) { const s = String(fr), w = g.measureText(s).width; g.fillStyle = colors.dim; g.fillText(s, x + 3 + w > tW - 2 ? x - 3 - w : x + 3, 13); }
    }
    const keyFrames = new Set(); for (const id of E.selIds()) for (const t of A.keyTimes(E.rec(id))) keyFrames.add(Math.round(t * f));
    g.fillStyle = '#e5484d'; for (const fr of keyFrames) if (fr >= fa && fr <= fb) g.fillRect(Math.round(px(fr)) - 1, 8, 2.5, tH - 16);
    const cur = A.snapTime(E.timeline.time, f) * f; const cx = px(cur);
    g.fillStyle = colors.accent; g.globalAlpha = 0.28; g.fillRect(cx - Math.max(2, ppf / 2), 6, Math.max(4, ppf), tH - 12); g.globalAlpha = 1;
    g.fillRect(Math.round(cx) - 1, 4, 2, tH - 8);
    const label = String(Math.round(cur)); const w = g.measureText(label).width + 8; const lx = clamp(cx + 4, 0, tW - w);
    g.fillStyle = colors.accent; g.fillRect(lx, tH - 18, w, 13); g.fillStyle = '#0b0c0f'; g.fillText(label, lx + 4, tH - 11.5);
  }
  tbox.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !E.doc) return; e.preventDefault(); tbox.setPointerCapture(e.pointerId); E.timeline.pause();
    const go = (ev) => { const r = tbox.getBoundingClientRect(); const f = fps(), [a, b] = range(); const fa = Math.round(a * f), fb = Math.max(fa + 1, Math.round(b * f)); const fr = Math.round(fa + clamp((ev.clientX - r.left - 8) / (r.width - 16), 0, 1) * (fb - fa)); E.timeline.setTime(fr / f); };
    go(e); const up = () => { tbox.removeEventListener('pointermove', go); tbox.removeEventListener('pointerup', up); }; tbox.addEventListener('pointermove', go); tbox.addEventListener('pointerup', up);
  });

  /* ---------- Range bar ---------- */
  const startIn = num({ value: 0, min: 0, step: 1, width: 58, title: 'First frame that plays', onChange: (v) => setRange(v, null) });
  const endIn = num({ value: 0, min: 1, step: 1, width: 58, title: 'Last frame that plays', onChange: (v) => setRange(null, v) });
  const lenIn = num({ value: 0, min: 1, step: 1, width: 58, title: 'Last frame of the animation', onChange: (v) => E.timeline.setSetting({ length: Math.max(1, v) / fps() }, 'Animation length') });
  const thumb = h('div.st-rthumb', h('span.l'), h('span.r')); const track = h('div.st-rtrack', { title: 'The part that plays and loops: drag it, or drag its ends. Double-click for everything.', dataset: { help: 'Range: drag to choose the part that plays and loops. Double-click for the whole animation.' } }, thumb);
  const fpsSel = select({ options: A.FRAME_RATES.map(([v, l]) => ({ value: String(v), label: l.replace(/ \(.*\)/, '') + ' fps' })), value: '30', title: 'Frame rate', onChange: (v) => E.timeline.setSetting({ fps: +v }, 'Frame rate') });
  const loopB = sb('repeat', 'Loop: play the range again and again', () => E.timeline.setSetting({ loop: !A.animSettings(E.doc).loop }, 'Loop'));
  const autoB = sb('circle-dot', 'Auto key: every change becomes a key at the playhead', () => { E.timeline.auto = !E.timeline.auto; paintRange(); }, { label: 'Auto key', cls: 'rec' });
  const rangeEl = h('div.st-range', startIn, track, endIn, lenIn, div(), fpsSel, loopB, autoB, sb('diamond', 'Key the selection at the playhead (S)', () => E.keySelected(), { label: 'Key' }));
  function setRange(sf, ef) {
    const st = A.animSettings(E.doc), f = st.fps, [a, b] = A.playRange(st); let s = sf == null ? a * f : sf, e = ef == null ? b * f : ef; if (e < s) [s, e] = [e, s]; if (e - s < 1) e = s + 1;
    E.timeline.setSetting({ playStart: s / f, playEnd: e / f, length: Math.max(st.length, e / f) }, 'Playback range');
  }
  track.addEventListener('dblclick', () => E.timeline.setSetting({ playStart: undefined, playEnd: undefined }, 'Playback range'));
  thumb.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); thumb.setPointerCapture(e.pointerId);
    const st = A.animSettings(E.doc), f = st.fps, total = Math.round(st.length * f), [a, b] = A.playRange(st); const fa0 = Math.round(a * f), fb0 = Math.round(b * f);
    const part = e.target.classList.contains('l') ? 'l' : e.target.classList.contains('r') ? 'r' : 'm'; const x0 = e.clientX, W = track.getBoundingClientRect().width; let first = true;
    const mv = (ev) => {
      const d = Math.round(((ev.clientX - x0) / W) * total); let s = fa0, en = fb0;
      if (part === 'l') s = clamp(fa0 + d, 0, fb0 - 1); else if (part === 'r') en = clamp(fb0 + d, fa0 + 1, total); else { const w = fb0 - fa0; s = clamp(fa0 + d, 0, total - w); en = s + w; }
      if (first) { E.checkpoint('Playback range'); first = false; }
      E.doc.anim = { ...A.animSettings(E.doc), playStart: s / f, playEnd: en / f }; paintRange(); drawTime();
    };
    const up = () => { thumb.removeEventListener('pointermove', mv); thumb.removeEventListener('pointerup', up); E.keysChanged(); };
    thumb.addEventListener('pointermove', mv); thumb.addEventListener('pointerup', up);
  });
  function paintRange() {
    if (!E.doc) return; const st = A.animSettings(E.doc), f = st.fps, total = Math.max(1, Math.round(st.length * f)), [a, b] = A.playRange(st);
    const set = (inp, v) => { if (document.activeElement !== inp) inp.value = v; };
    set(startIn, Math.round(a * f)); set(endIn, Math.round(b * f)); set(lenIn, total);
    thumb.style.left = (a * f / total) * 100 + '%'; thumb.style.width = Math.max(1.5, ((b - a) * f / total) * 100) + '%';
    if (fpsSel.value !== String(st.fps)) fpsSel.value = String(st.fps);
    loopB.classList.toggle('on', !!st.loop); autoB.classList.toggle('on', !!E.timeline.auto);
  }
  function paintPlay() {
    const tl = E.timeline; playB.replaceChildren(icon(tl.playing && !tl.backwards ? 'pause' : 'play', 15)); playB.classList.toggle('on', tl.playing && !tl.backwards);
    backB.replaceChildren(icon(tl.backwards ? 'pause' : 'play', 15)); backB.firstChild.style.transform = tl.backwards ? '' : 'scaleX(-1)'; backB.classList.toggle('on', !!tl.backwards);
    if (document.activeElement !== frameIn) frameIn.value = Math.round(A.snapTime(tl.time, fps()) * fps());
  }

  /* ---------- Command line and help line ---------- */
  const cmdEnv = { E, studio: null, render: () => env.renderImage() }; const commands = createCommands(cmdEnv);
  const MODES = { cmd: ['CMD', 'Commands: type help for the list'], js: ['JS', 'JavaScript with the editor: E, vp, doc, sel, THREE'], ai: ['AI', 'Ask the AI assistant to do it'] };
  if (!MODES[S.cmdMode]) S.cmdMode = 'cmd';
  const modeB = h('button.st-cmode', { type: 'button', title: 'Switch between commands, JavaScript and asking the AI', onclick: () => { const ks = Object.keys(MODES); S.cmdMode = ks[(ks.indexOf(S.cmdMode) + 1) % ks.length]; save(); paintMode(); } });
  const cin = h('input.st-cin', { type: 'text', spellcheck: false, autocomplete: 'off', 'aria-label': 'Command line' });
  const cres = h('div.st-cres', { title: 'The result of the last command' }); const helpEl = h('div.st-help');
  const cmdEl = h('div.st-cmd', modeB, cin, cres, helpEl);
  const hist = []; let hi = -1;
  function paintMode() { modeB.textContent = MODES[S.cmdMode][0]; cin.placeholder = MODES[S.cmdMode][1]; }
  cin.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); const line = cin.value; if (!line.trim()) return; hist.push(line); hi = hist.length; cin.value = ''; runLine(line, S.cmdMode); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (hist.length) { hi = Math.max(0, hi - 1); cin.value = hist[hi]; } }
    else if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(hist.length, hi + 1); cin.value = hist[hi] || ''; }
    else if (e.key === 'Escape') { cin.value = ''; cin.blur(); }
    else if (e.key === 'Tab') { e.preventDefault(); const w = cin.value.trim(); if (S.cmdMode === 'cmd' && w && !w.includes(' ')) { const m = commands.list.filter((c) => c.startsWith(w)); if (m.length === 1) cin.value = m[0] + ' '; else if (m.length) showResult(m.join('  ')); } }
  });
  async function runLine(line, mode) {
    if (mode === 'ai') { ctx.bus?.emit('ai:ask', line); showResult('Sent to the AI assistant'); return; }
    const r = mode === 'js' ? await commands.runJS(line) : await commands.run(line);
    showResult(r.error ? r.error : r.result || 'Done', !!r.error);
  }
  function showResult(text, err = false) { cres.textContent = text; cres.title = text; cres.classList.toggle('err', err); }
  let helpTarget = null;
  P.el.addEventListener('pointerover', (e) => { if (!active) return; const t = e.target.closest?.('[data-help], [title], [aria-label]'); if (t === helpTarget) return; helpTarget = t; paintHelp(); });
  P.el.addEventListener('pointerleave', () => { helpTarget = null; paintHelp(); });
  function paintHelp() { const t = helpTarget; helpEl.textContent = t ? t.dataset.help || t.getAttribute('title') || t.getAttribute('aria-label') || '' : P.hint.textContent || ''; }
  new MutationObserver(() => { if (!helpTarget) paintHelp(); }).observe(P.hint, { childList: true, characterData: true, subtree: true });

  /* ---------- Panels ---------- */
  function colResize(handle, which) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); handle.setPointerCapture(e.pointerId); handle.classList.add('drag');
      const w0 = handle.parentElement.getBoundingClientRect().width, x0 = e.clientX;
      const mv = (ev) => { const w = clamp(w0 + (which === 'out' ? ev.clientX - x0 : x0 - ev.clientX), 150, Math.min(640, innerWidth * 0.42)); wsState()[which === 'out' ? 'outW' : 'dockW'] = Math.round(w); applyPanels(); };
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.classList.remove('drag'); save(); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  const on = (k) => { const w = wsState(); return k === 'out' ? w.out !== false : k === 'dock' ? w.dockOn !== false : w[k + 'On'] !== false; };
  function togglePanel(k) { const w = wsState(); if (k === 'out') w.out = !on('out'); else w[k + 'On'] = !on(k); save(); applyPanels(); }
  function applyPanels() {
    if (!mounted) return; const w = wsState();
    P.el.style.gridTemplateColumns = `40px ${on('out') ? (w.outW || 220) + 'px' : '0'} minmax(0, 1fr) ${on('dock') ? (w.dockW || 300) + 'px' : '0'}`;
    outCol.style.display = on('out') ? '' : 'none'; dockCol.style.display = on('dock') ? '' : 'none';
    shelfEl.style.display = on('shelf') ? '' : 'none'; timeEl.style.display = rangeEl.style.display = on('time') ? '' : 'none'; cmdEl.style.display = on('cmd') ? '' : 'none';
    outB.classList.toggle('on', on('out')); dockB.classList.toggle('on', on('dock')); shelfB.classList.toggle('on', on('shelf')); timeB.classList.toggle('on', on('time')); cmdB.classList.toggle('on', on('cmd'));
    requestAnimationFrame(() => vp.resize());
  }

  /* ---------- Status ---------- */
  function paintStatus() {
    const tool = E.tool, ed = tool?.name === 'edit';
    const m = ed ? E.editMode.mode : 'object'; for (const [k, b] of compBtns) b.classList.toggle('on', k === m);
    snapB.classList.toggle('on', !!vp.snap); localB.classList.toggle('on', !!E.localSpace); localB.replaceChildren(icon(E.localSpace ? 'box' : 'globe', 15)); localB.title = E.localSpace ? 'Handles follow the object’s own axes. Click for the world’s.' : 'Handles follow the world’s axes. Click for the object’s own.';
    const o = ed ? E.editMode.options : {}; symB.classList.toggle('on', !!o.mirror); softB.classList.toggle('on', !!o.prop); symB.classList.toggle('off', !ed); softB.classList.toggle('off', !ed);
    taskBtn.replaceChildren(icon(TASKS[S.task].icon, 15), h('span', TASKS[S.task].label), icon('chevron-down', 12));
    wsBtn.replaceChildren(icon(WORKSPACES[S.workspace].icon, 15), h('span', WORKSPACES[S.workspace].label), icon('chevron-down', 12));
    paintTools();
  }
  function setComponent(m) {
    if (m === 'object') { if (E.tool) E.tool.exit(); paintStatus(); return; }
    if (E.tool?.name === 'edit') { E.editMode.setMode(m); paintStatus(); return; }
    const r = E.selected; if (!r || r.type !== 'mesh') { toast('Select a shape first, then pick its points, edges or faces.', { ms: 2400 }); return; }
    if (E.tool) E.tool.exit(); E.editMode.enter(r.id); if (E.tool?.name === 'edit') E.editMode.setMode(m); paintStatus();
  }
  function editOpt(k) { if (E.tool?.name !== 'edit') { toast('Symmetry and soft selection work on points, edges and faces. Press F9, F10 or F11 with a shape selected.', { ms: 3000 }); return; } E.editMode.setOption(k, !E.editMode.options[k]); paintStatus(); }
  function enterEdit() { const r = E.selected; if (r?.type !== 'mesh') { toast('Select a shape to edit it.'); return; } if (E.tool?.name === 'edit') return; E.tool?.exit(); E.editMode.enter(r.id); }
  function enterSculpt(brush) { const r = E.selected; if (r?.type !== 'mesh' && E.tool?.name !== 'sculpt') { toast('Select a shape to sculpt it.'); return; } if (E.tool?.name !== 'sculpt') { E.tool?.exit(); E.sculptMode.enter(r.id); } if (brush) E.sculptMode.setBrush(brush); if (dockTab === 'tools') renderToolSettings(); }
  function runOp(k) {
    if (E.tool?.name !== 'edit') { const r = E.selected; if (r?.type !== 'mesh') { toast('Select a shape, pick its faces, edges or points (F9 to F11), then use this.', { ms: 2800 }); return; } enterEdit(); toast('Now pick the part to change, then click the tool again.', { ms: 2400 }); return; }
    if (k === 'loopcut') E.editMode.startLoopCut(); else if (k === 'knife') E.editMode.startKnife(); else if (k === 'weld') E.editMode.startWeld(); else E.editMode.run(k);
  }
  function clickAdd(label, i) { const m = E.addMenu().find((x) => x?.label === label); const s = m?.submenu; const it = Array.isArray(s) ? s.filter((x) => x && x !== '-')[i] : null; it?.onClick?.(); }

  /* ---------- Tasks and workspaces ---------- */
  function setTask(id) { if (!TASKS[id]) { toast('Tasks: ' + Object.keys(TASKS).join(', ')); return; } S.task = id; save(); paintStatus(); ctx.refreshMenus?.(); }
  function workspaceMenu() {
    return [{ header: 'Workspaces' }, ...Object.entries(WORKSPACES).map(([id, w]) => ({ label: w.label, icon: w.icon, checked: active && S.workspace === id, onClick: () => setWorkspace(id) })), '-',
      { label: 'Reset this workspace', icon: 'rotate-ccw', onClick: () => { S.ws[S.workspace] = null; applyWorkspace(); } },
      { label: 'Simple layout (fewer panels)', icon: 'layout-template', hint: 'the earlier 3D layout', onClick: () => setWorkspace('simple') }];
  }
  function setWorkspace(id) {
    if (id === 'simple') { S.on = false; save(); apply(); toast('Simple layout. To go back: the View menu ▸ Studio workspace.', { ms: 3200 }); return; }
    if (!WORKSPACES[id]) { toast('Workspaces: ' + Object.keys(WORKSPACES).join(', ') + ', simple'); return; }
    wsState().panes = panes.state(); S.workspace = id; S.on = true; save();
    if (!active) { apply(); return; } applyWorkspace();
  }
  function applyWorkspace() {
    const w = wsState(); S.task = w.task || WORKSPACES[S.workspace].task; shelfTab = w.shelf || 'shapes'; dockTab = w.dock || 'channels';
    panes.set(w.layout || 'single', w.panes || { sizes: {}, configs: {}, maxed: -1 });
    if (w.rightTab) E.showRightTab(w.rightTab);
    renderShelf(); renderDock(); applyPanels(); paintStatus(); ctx.refreshMenus?.(); save();
  }

  /* ---------- Mounting ---------- */
  const effective = () => S.on && !(device.phone || device.short || device.medium || device.touch);
  function mount() {
    mounted = true; active = true; P.el.dataset.layout = 'studio';
    sceneSlot.replaceChildren(T.sceneBtn); undoSlot.replaceChildren(T.undoBtn, T.redoBtn);
    P.leftTitle.textContent = 'Outliner'; P.left.dataset.drawerLabel = 'Outliner'; P.left.replaceChildren(P.leftHead, fwrap, P.tree);
    outCol.replaceChildren(P.left, outRes);
    P.el.replaceChildren(statusEl, shelfEl, toolsEl, outCol, P.view, dockCol, timeEl, rangeEl, cmdEl);
    P.view.append(panes.el);
    vp.selectionStyle = S.selStyle; setNav();
    applyWorkspace(); paintMode(); paintRange(); paintPlay(); paintHelp();
    if (!settings.get('3d.studioWelcomed')) { settings.set('3d.studioWelcomed', true); setTimeout(() => toast('This is the Studio workspace: Alt+drag to tumble, right-press for the radial menu, Space for the quick menu. Workspace (top right) ▸ Simple layout brings back the earlier look.', { ms: 7000 }), 700); }
  }
  function unmount() {
    mounted = false; active = false; panes.detach(); full = false; P.el.classList.remove('st-full');
    if (dockTab === 'attributes' || P.right.parentElement === dBody) dBody.replaceChildren();
    P.el.style.gridTemplateColumns = ''; delete P.el.dataset.layout;
    P.left.replaceChildren(P.leftHead, P.tree); P.leftTitle.textContent = 'Scene'; P.left.dataset.drawerLabel = 'Scene';
    P.toolbar.replaceChildren(...orig.tb);
    P.center.replaceChildren(P.toolbar, P.view, ...(P.split ? [P.split, P.bottom] : []), ...(E.timeline && !P.bottom ? [E.timeline.el] : []));
    P.el.replaceChildren(P.left, P.center, P.right);
    vp.selectionStyle = 'box'; vp.navTool = null; E.nav.setScheme('enterprise'); E.setDefaultHint(NAV_SCHEMES.enterprise.hint);
    for (const k of ['--ap-x', '--ap-y', '--ap-w', '--ap-h', '--bar-cx']) P.view.style.removeProperty(k);
    if (filter.value) { filter.value = ''; filterTree(); }
    requestAnimationFrame(() => vp.resize());
  }
  function apply() { const want = effective(); if (want === active) { if (want) applyPanels(); return; } if (want) mount(); else unmount(); ctx.refreshMenus?.(); }
  function setNav() { const s = NAV_SCHEMES[S.nav] ? S.nav : 'studio'; E.nav.setScheme(s); E.setDefaultHint(NAV_SCHEMES[s].hint); }
  device.onChange(() => apply());

  /* ---------- Radial menus (right-press in a view) ---------- */
  let radial = null;
  E.nav.setRadial?.(onRadial);
  function onRadial(e, hitId) {
    if (!active) return null;
    const tool = E.tool;
    if (hitId && !E.selIds().includes(hitId)) E.select(hitId);
    const r = tool ? E.selected : hitId ? E.selected : null; // over empty space: the Create ring
    let ring, list;
    const surf = (k) => ({ label: SURFACE_OPS[k].label, icon: SURFACE_OPS[k].icon, run: () => E.makeSurface(k) });
    if (tool?.name === 'curve') {
      if (tool.drawing) return null; // a right-click finishes the curve
      ring = [{ label: 'Done', icon: 'check', key: 'Tab', run: () => tool.exit() }, null, { label: 'Select all points', icon: 'scan', key: 'A', run: () => tool.setSelection(tool.points.map((_, i) => i)) }, null, { label: 'Delete points', icon: 'trash-2', key: 'Del', run: () => tool.deleteSelected() }, null, null, null];
      list = [{ header: 'Curve points' }, { label: 'Done', icon: 'check', shortcut: 'Tab', run: () => tool.exit() }];
    } else if (r && r.type === 'curve' && !tool) {
      ring = [{ label: 'Edit points', icon: 'pen-tool', key: 'Tab', run: () => E.curveMode.enter(r.id) }, surf('revolve'), surf('extrude'), { label: 'Frame', icon: 'focus', key: 'F', run: () => panes.frameSel() }, { label: 'Delete', icon: 'trash-2', run: () => E.removeSelected() }, surf('fill'), { label: 'Duplicate', icon: 'copy', run: () => E.duplicate(E.topSelected()) }, E.selIds().length > 1 ? surf('loft') : null];
      list = [{ header: 'Make a surface' }, ...Object.keys(SURFACE_OPS).map(surf), '-', ...objectList()];
    } else if (tool?.name === 'edit') {
      ring = [{ label: 'Object mode', icon: 'box', key: 'F8', run: () => setComponent('object') }, { label: 'Extrude', icon: OP_ICON.extrude, run: () => runOp('extrude') }, { label: 'Edges', icon: 'slash', key: 'F10', run: () => setComponent('edge') }, { label: 'Bevel', icon: OP_ICON.bevel, run: () => runOp('bevel') },
        { label: 'Faces', icon: 'square', key: 'F11', run: () => setComponent('face') }, { label: 'Inset', icon: OP_ICON.inset, run: () => runOp('inset') }, { label: 'Points', icon: 'dot', key: 'F9', run: () => setComponent('vert') }, { label: 'Loop cut', icon: OP_ICON.loopcut, run: () => runOp('loopcut') }];
      list = [{ header: 'Edit' }, ...['knife', 'bridge', 'connect', 'merge', 'weld', 'collapse', 'fill', 'subdivide', 'smooth', 'crease', 'dissolve', 'delete', 'separate'].map((k) => ({ label: OPS[k]?.label || k, icon: OP_ICON[k], run: () => runOp(k) })), '-', { label: 'Select all', icon: 'square-dashed-mouse-pointer', run: () => E.editMode.selectAll() }, { label: 'Grow the selection', icon: 'expand', run: () => E.editMode.grow() }];
    } else if (r && r.type === 'mesh') {
      ring = [{ label: 'Object mode', icon: 'box', key: 'F8', run: () => setComponent('object') }, { label: 'Sculpt', icon: 'brush', run: () => enterSculpt() }, { label: 'Edges', icon: 'slash', key: 'F10', run: () => setComponent('edge') }, { label: 'Duplicate', icon: 'copy', run: () => E.duplicate(E.topSelected()) },
        { label: 'Faces', icon: 'square', key: 'F11', run: () => setComponent('face') }, { label: 'Hide', icon: 'eye-off', run: () => E.edit('Hide', () => { for (const id of E.selIds()) E.rec(id).visible = false; }) }, { label: 'Points', icon: 'dot', key: 'F9', run: () => setComponent('vert') }, { label: 'Frame', icon: 'focus', key: 'F', run: () => panes.frameSel() }];
      list = objectList();
    } else if (r) {
      ring = [{ label: 'Frame', icon: 'focus', key: 'F', run: () => panes.frameSel() }, { label: 'Duplicate', icon: 'copy', run: () => E.duplicate(E.topSelected()) }, null, { label: 'Group', icon: 'boxes', run: () => E.groupSelected() }, { label: 'Delete', icon: 'trash-2', run: () => E.removeSelected() }, null, { label: r.type === 'character' ? 'Pose' : 'Key', icon: r.type === 'character' ? 'hand' : 'diamond', run: () => (r.type === 'character' ? E.poseMode.enter(r.id) : E.keySelected()) }, null];
      list = objectList();
    } else {
      ring = [{ label: 'Cube', icon: 'box', run: () => E.addObject(newRecord('box')) }, { label: 'Sphere', icon: 'circle', run: () => E.addObject(newRecord('sphere')) }, { label: 'Light', icon: 'lightbulb', run: () => E.addObject(newRecord('point')) }, { label: 'Cylinder', icon: 'cylinder', run: () => E.addObject(newRecord('cylinder')) },
        { label: 'Frame everything', icon: 'scan', key: 'A', run: () => vp.frame(null) }, { label: 'Plane', icon: 'square', run: () => E.addObject(newRecord('plane')) }, { label: 'Camera', icon: 'camera', run: () => E.cameraFromView() }, { label: 'Select all', icon: 'square-dashed-mouse-pointer', run: () => E.selectAll() }];
      list = [{ header: 'Create' }, ...E.addMenu().filter((x) => x && x !== '-' && !x.header && !x.submenu).slice(0, 6).map((x) => ({ label: x.label, icon: x.icon, run: x.onClick })), '-', { label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', run: () => E.undo() }, { label: 'Show everything', icon: 'eye', run: () => E.edit('Show all', () => { for (const o of E.doc.objects) o.visible = true; }) }];
    }
    radial = radialMenu({ x: e.clientX, y: e.clientY, ring, list, onClose: () => { radial = null; } });
    return radial;
  }
  function objectList() {
    return [{ header: E.selIds().length > 1 ? `${E.selIds().length} selected` : E.selected?.name || 'Object' }, { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', run: () => E.duplicate(E.topSelected()) }, { label: 'Group', icon: 'boxes', shortcut: 'Ctrl+G', run: () => E.groupSelected() }, { label: 'Key it', icon: 'diamond', shortcut: 'S', run: () => E.keySelected() },
      { label: 'Isolate in this view', icon: 'focus', run: () => { const c = panes.activeCell; if (c) panes.toggleIsolate(c); } }, { label: 'Drop to the ground', icon: 'arrow-down-to-line', run: () => { for (const id of E.selIds()) E.dropToGround(id); } }, '-', { label: 'Delete', icon: 'trash-2', shortcut: 'Del', run: () => E.removeSelected() }];
  }

  /* ---------- Keys ---------- */
  let spaceT = 0, spaceAt = 0, quick = null, spaceHeld = false;
  addEventListener('pointermove', (e) => { lastX = e.clientX; lastY = e.clientY; }, { passive: true, capture: true });
  addEventListener('keyup', (e) => {
    if (e.key !== ' ' || !spaceHeld) return; spaceHeld = false; clearTimeout(spaceT);
    if (quick) { const q = quick; quick = null; if (!q.busy) { q.close(); return; } const t = setInterval(() => { if (!q.busy) { clearInterval(t); q.close(); } }, 120); return; } // a menu from it stays open until it is used
    if (performance.now() - spaceAt < 300) { const c = panes.cellAt(lastX, lastY) || panes.activeCell; if (c) panes.toggleMax(c.i); }
  }, true);
  function keyGuard(e) {
    if (!active) return false;
    const k = e.key, lk = k.length === 1 ? k.toLowerCase() : k, plain = !mod(e) && !e.altKey;
    const go = (fn) => { e.preventDefault(); fn(); return true; };
    if (k === ' ' && plain && !e.shiftKey) { e.preventDefault(); if (!e.repeat && !spaceHeld) { spaceHeld = true; spaceAt = performance.now(); spaceT = setTimeout(() => { if (spaceHeld) quick = quickMenu({ x: lastX, y: lastY, menus: menus().map((m) => ({ label: m.label, items: m.items })), rows: quickRows() }); }, 260); } return true; }
    if (k === ' ' && mod(e)) return go(() => { full = !full; P.el.classList.toggle('st-full', full); requestAnimationFrame(() => vp.resize()); });
    if (k === 'F8' && plain) return go(() => setComponent(E.tool?.name === 'edit' ? 'object' : 'face'));
    if ((k === 'F9' || k === 'F10' || k === 'F11') && plain) return go(() => setComponent({ F9: 'vert', F10: 'edge', F11: 'face' }[k]));
    if (/^F[2-6]$/.test(k) && plain) return go(() => setTask(Object.keys(TASKS)[+k[1] - 2]));
    if (e.altKey && !mod(e) && lk === 'v') return go(() => (e.shiftKey ? E.timeline.setTime(range()[0]) : E.timeline.toggle()));
    if (k === 'Escape' && E.timeline.playing) return go(() => E.timeline.pause());
    if (e.altKey && !mod(e) && (k === '.' || k === ',')) return go(() => stepFrame(k === '.' ? 1 : -1));
    if (plain && (k === '.' || k === ',')) return go(() => E.timeline.jumpKey(k === '.' ? 1 : -1));
    if (plain && (k === 'Home' || k === 'End')) return go(() => E.timeline.setTime(range()[k === 'Home' ? 0 : 1]));
    if (E.tool) { if (plain && E.tool.name === 'edit' && ['4', '5', '6'].includes(k)) return go(() => shadeKey(k)); return false; }
    if (plain && !e.shiftKey) {
      if (lk === 'q') return go(() => setTool('select'));
      if (['w', 'e', 'r'].includes(lk)) { vp.navTool = null; setTimeout(paintTools, 0); return false; } // the editor switches the handles
      if (lk === 'a') return go(() => vp.frame(null));
      if (lk === 'f') return go(() => panes.frameSel());
      if (lk === 's') return go(() => E.keySelected());
      if (['4', '5', '6', '7'].includes(k)) return go(() => shadeKey(k));
    }
    if (e.shiftKey && !mod(e) && !e.altKey && ['w', 'e', 'r'].includes(lk)) return go(() => keyOnly({ w: 'position', e: 'rotation', r: 'scale' }[lk]));
    if (mod(e) && !e.altKey && !e.shiftKey && lk === 'g') return go(() => E.groupSelected());
    return false;
  }
  function shadeKey(k) {
    const c = panes.cellAt(lastX, lastY) || panes.activeCell; if (!c || c.editor) return;
    if (k === '7') { panes.setLighting(c, panes.conf(c).lighting === 'default' ? 'scene' : 'default'); return; }
    panes.setShading(c, { 4: 'wire', 5: 'smooth', 6: panes.conf(c).shading === 'wireOnShaded' ? 'smooth' : 'wireOnShaded' }[k]);
  }
  function keyOnly(ch) { const ids = E.selIds(); if (!ids.length) { toast('Select something to key first.'); return; } const t = E.timeline.time; E.edit('Add key', () => { for (const id of ids) { const r = E.rec(id); A.setKey(r, ch, t, A.valueAt(r, ch, t)); } }, { soft: true }); E.timeline.expand(); onEdit(); }
  function quickRows() {
    return [{ label: 'Views', buttons: Object.entries(PANE_LAYOUTS).map(([id, l]) => ({ icon: l.icon, title: l.label, on: panes.layout === id, run: () => setLayout(id) })) },
      { label: 'Workspace', buttons: Object.entries(WORKSPACES).map(([id, w]) => ({ label: w.label, on: S.workspace === id, run: () => setWorkspace(id) })) },
      { label: 'Task', buttons: Object.entries(TASKS).map(([id, t]) => ({ label: t.label, icon: t.icon, on: S.task === id, run: () => setTask(id) })) }];
  }
  function showKeys() { modal({ title: 'Studio keyboard and mouse', width: 620, body: h('div.st-keys', ...KEYS.flatMap(([k, d]) => [h('kbd', k), h('span', d)])) }); }

  /* ---------- Menus ---------- */
  function menus() {
    const sel = E.selIds(); const r = E.selected;
    const byType = (label, test, ic) => ({ label, icon: ic, onClick: () => { const ids = E.doc.objects.filter(test).map((o) => o.id); if (ids.length) E.setSelection(ids, ids[0]); else toast('There are none in this scene.'); } });
    const common = [
      { label: 'File', items: () => [{ label: 'New scene…', icon: 'plus', onClick: () => E.templatePicker() }, { label: 'Scenes', icon: 'box', submenu: () => E.sceneMenu() }, '-', { label: 'Open scene file…', icon: 'folder-open', onClick: () => E.openSceneFile() }, { label: 'Save scene as file…', icon: 'file-box', onClick: () => E.saveSceneFile() }, { label: 'Import scene file…', icon: 'folder-input', onClick: () => E.importSceneFile() }, '-',
        { label: 'Import 3D model…', icon: 'upload', onClick: () => E.addMenu().find((x) => x?.label === 'Import 3D model…')?.onClick() }, { label: 'Export', icon: 'download', submenu: () => E.exportMenu() }, '-',
        { label: 'Render image', icon: 'aperture', shortcut: 'F12', onClick: () => env.renderImage() }, { label: 'Render animation…', icon: 'clapperboard', shortcut: 'Ctrl+F12', onClick: () => E.renderAnimationDialog() }, { label: 'Record turntable', icon: 'video', onClick: () => env.turntable() }] },
      { label: 'Edit', items: () => [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', onClick: () => E.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', onClick: () => E.redo() }, '-',
        { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', disabled: !sel.length, onClick: () => E.duplicate(E.topSelected()) }, { label: 'Delete', icon: 'trash-2', shortcut: 'Del', disabled: !sel.length, onClick: () => E.removeSelected() }, '-',
        { label: 'Group', icon: 'boxes', shortcut: 'Ctrl+G', disabled: !sel.length, onClick: () => E.groupSelected() }, { label: 'Take out of the group', icon: 'corner-up-right', disabled: !r?.parent, onClick: () => { for (const id of sel) E.setParent(id, null); } }, '-',
        { label: 'Key the selection', icon: 'diamond', shortcut: 'S', disabled: !sel.length, onClick: () => E.keySelected() }] },
      { label: 'Create', items: () => E.addMenu() },
      { label: 'Select', items: () => [{ label: 'All', shortcut: 'Ctrl+A', onClick: () => E.selectAll() }, { label: 'None', onClick: () => E.select(null) }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: () => E.invertSelection() }, '-',
        { header: 'By kind' }, byType('Shapes', (o) => o.type === 'mesh', 'box'), byType('Lights', (o) => o.type === 'light', 'lightbulb'), byType('Cameras', (o) => o.type === 'camera', 'camera'), byType('Characters', (o) => o.type === 'character', 'person-standing'), byType('Effects', (o) => o.type === 'particles', 'sparkles'), byType('Models', (o) => o.type === 'model', 'package'), '-',
        { header: 'Parts of a shape' }, { label: 'Objects', icon: 'box', shortcut: 'F8', onClick: () => setComponent('object') }, { label: 'Points', icon: 'dot', shortcut: 'F9', onClick: () => setComponent('vert') }, { label: 'Edges', icon: 'slash', shortcut: 'F10', onClick: () => setComponent('edge') }, { label: 'Faces', icon: 'square', shortcut: 'F11', onClick: () => setComponent('face') }] },
      { label: 'Modify', items: () => [{ label: 'Reset where it is, its turn and size', icon: 'rotate-ccw', disabled: !sel.length, onClick: () => E.edit('Reset transform', () => { for (const id of sel) { const x = E.rec(id); x.position = [0, x.position[1], 0]; x.rotation = [0, 0, 0]; x.scale = [1, 1, 1]; } }) },
        { label: 'Drop to the ground', icon: 'arrow-down-to-line', disabled: !sel.length, onClick: () => { for (const id of sel) E.dropToGround(id); } }, '-',
        { label: 'Edit the shape', icon: 'pen-tool', shortcut: 'Tab', disabled: r?.type !== 'mesh', onClick: () => enterEdit() }, { label: 'Sculpt', icon: 'brush', disabled: r?.type !== 'mesh', onClick: () => enterSculpt() }, { label: 'Pose the character', icon: 'hand', disabled: r?.type !== 'character', onClick: () => E.poseMode.enter(r.id) }, '-',
        { label: 'Snap to the grid', checked: !!vp.snap, onClick: () => { E.setSnap(!vp.snap); paintStatus(); } }, { label: 'Handles follow the object’s axes', checked: !!E.localSpace, onClick: () => { E.setLocal(!E.localSpace); paintStatus(); } }] },
      { label: 'Display', items: () => { const c = panes.activeCell; const k = c && !c.editor ? panes.conf(c) : null; return [{ label: 'Grid', shortcut: 'G', checked: vp.showGrid, onClick: () => vp.setGrid(!vp.showGrid) }, '-',
        { header: 'The active view' }, ...Object.entries(SHADING).map(([id, s]) => ({ label: s.label, icon: s.icon, shortcut: s.key || '', disabled: !k, checked: k && (k.shading || 'smooth') === id, onClick: () => panes.setShading(c, id) })),
        { label: 'Light from the camera', icon: 'lightbulb', shortcut: '7', disabled: !k, checked: k?.lighting === 'default', onClick: () => panes.setLighting(c, k.lighting === 'default' ? 'scene' : 'default') }, { label: 'Isolate the selection', icon: 'focus', disabled: !k, checked: !!k?.isolate?.length, onClick: () => panes.toggleIsolate(c) }, '-',
        { header: 'The selected shapes' }, ...(() => { const m = sel.map((id) => E.rec(id)).find((r) => r?.type === 'mesh'); const cur = !m?.smooth?.on ? 'off' : m.smooth.cage ? 'cage' : 'on';
          return [['off', 'Shape as it is', 'box', '1'], ['cage', 'Smooth preview with cage', 'box-select', '2'], ['on', 'Smooth preview', 'circle', '3']].map(([v, label, ic, key]) => ({ label, icon: ic, shortcut: key, disabled: !m, checked: !!m && cur === v, onClick: () => E.setSmooth(v) })); })(), '-',
        { label: 'Frame everything', icon: 'scan', shortcut: 'A', onClick: () => vp.frame(null) }, { label: 'Frame the selection', icon: 'focus', shortcut: 'F', onClick: () => panes.frameSel() }, '-',
        { label: 'Hide the selection', icon: 'eye-off', disabled: !sel.length, onClick: () => E.edit('Hide', () => { for (const id of sel) E.rec(id).visible = false; }) }, { label: 'Show everything', icon: 'eye', onClick: () => E.edit('Show all', () => { for (const o of E.doc.objects) o.visible = true; }) }, '-',
        { label: 'Views only (hide the panels)', icon: 'maximize', shortcut: 'Ctrl+Space', checked: full, onClick: () => { full = !full; P.el.classList.toggle('st-full', full); requestAnimationFrame(() => vp.resize()); } }]; } },
      { label: 'Windows', items: () => [{ label: 'Workspace', icon: 'layout-dashboard', submenu: workspaceMenu() }, { label: 'Views', icon: 'layout-grid', submenu: layoutMenu() }, '-',
        { label: 'Outliner', icon: 'list-tree', checked: on('out'), onClick: () => togglePanel('out') }, { label: 'Channels', icon: 'sliders-vertical', onClick: () => showDock('channels') }, { label: 'Attributes', icon: 'sliders-horizontal', onClick: () => showDock('attributes') }, { label: 'Tool settings', icon: 'settings', onClick: () => showDock('tools') },
        { label: 'Shelf', icon: 'panels-top-left', checked: on('shelf'), onClick: () => togglePanel('shelf') }, { label: 'Time and range bars', icon: 'film', checked: on('time'), onClick: () => togglePanel('time') }, { label: 'Command line', icon: 'terminal', checked: on('cmd'), onClick: () => togglePanel('cmd') }, '-',
        { label: 'Dope sheet', icon: 'list-video', onClick: () => setLayout('viewDope') }, { label: 'Graph editor', icon: 'spline', onClick: () => E.openGraphEditor() }, { label: 'Script editor', icon: 'square-terminal', onClick: () => E.openScriptEditor() }, '-', { label: 'Keyboard shortcuts', icon: 'keyboard', onClick: () => showKeys() }] },
    ];
    const TASK_MENUS = {
      model: [{ label: 'Shape', items: () => [{ label: 'Edit points, edges and faces', icon: 'pen-tool', shortcut: 'Tab', onClick: () => enterEdit() }, { label: 'Sculpt', icon: 'brush', onClick: () => enterSculpt() }, '-',
        { label: 'Combine into one shape', icon: 'squares-unite', hint: 'two or more shapes', onClick: () => E.combineSelected() }, { label: 'Separate loose parts', icon: 'split', onClick: () => (E.selected?.type === 'mesh' ? E.separateParts(E.selected.id) : toast('Select a shape first.')) }, '-', ...Object.entries(BRUSHES).map(([k, b]) => ({ label: 'Sculpt: ' + b.label, icon: b.icon, onClick: () => enterSculpt(k) }))] },
        { label: 'Edit shape', items: () => EDIT_OPS.map((k) => ({ label: OPS[k]?.label || k, icon: OP_ICON[k], hint: E.tool?.name === 'edit' ? '' : 'in Points, Edges or Faces', onClick: () => runOp(k) })) },
        { label: 'Curves', items: () => [{ label: 'Draw on the ground', icon: 'pen-line', onClick: () => E.curveMode.startDraw({ on: 'ground' }) }, { label: 'Draw upright (to revolve)', icon: 'pencil', onClick: () => E.curveMode.startDraw({ on: 'view' }) }, { label: 'Draw on shapes', icon: 'magnet', onClick: () => E.curveMode.startDraw({ on: 'surface' }) },
          { label: 'Ready-made curves', icon: 'spline', submenu: [{ label: 'Circle', icon: 'circle', onClick: () => E.addCurve('circle') }, { label: 'Square', icon: 'square', onClick: () => E.addCurve('square') }, { label: 'Spiral', icon: 'spline', onClick: () => E.addCurve('spiral') }, { label: 'Vase profile', icon: 'spline', onClick: () => E.addCurve('profile') }] }, '-',
          { header: 'Make a surface' }, ...Object.entries(SURFACE_OPS).map(([k, o]) => ({ label: o.label, icon: o.icon, hint: k === 'loft' ? 'two or more curves' : k === 'sweep' ? 'profile, then path' : 'a curve', onClick: () => E.makeSurface(k) })), '-',
          { label: 'Edit points', icon: 'pen-tool', shortcut: 'Tab', disabled: E.selected?.type !== 'curve', onClick: () => E.curveMode.enter(E.selected.id) }] },
        { label: 'UV', items: () => [{ label: 'UV editor', icon: 'layout-grid', onClick: () => E.openUVEditor() }, { label: 'UV editing workspace', icon: 'layout-dashboard', onClick: () => setWorkspace('uv') }, '-',
          { header: 'Make a texture layout' }, { label: 'Unwrap', icon: 'scan', hint: 'seams, unfold and pack', onClick: () => uvAct('unwrap') }, { label: 'Automatic', icon: 'box', hint: 'from six sides', onClick: () => uvAct('auto') }, { label: 'Flat', icon: 'square', onClick: () => uvAct('planar', 'best') }, { label: 'Cylinder', icon: 'cylinder', onClick: () => uvAct('cylinder', 'best') }, { label: 'Ball', icon: 'globe', onClick: () => uvAct('sphere', 'y') }, { label: 'Box', icon: 'package', onClick: () => uvAct('box') }, '-',
          { label: 'Cut along the selected edges', icon: 'scissors', onClick: () => uvAct('cut') }, { label: 'Sew the selected edges', icon: 'link-2', onClick: () => uvAct('sew', false) }, { label: 'Unfold', icon: 'expand', onClick: () => uvAct('unfold') }, { label: 'Pack pieces into the square', icon: 'layout-dashboard', onClick: () => uvAct('layout') }, '-',
          { label: 'Test grid on shapes', icon: 'grid-3x3', checked: !!E.vp.uvChecker, onClick: () => E.vp.setUVChecker(!E.vp.uvChecker) }, ...(E.editMode?.active ? [{ label: 'Show UV seams', checked: E.editMode.options.seams !== false, onClick: () => E.editMode.setOption('seams', E.editMode.options.seams === false) }] : [])] }],
      rig: [{ label: 'Character', items: () => [...(E.addMenu().find((x) => x?.label === 'Character')?.submenu || []), '-', { label: 'Pose the selected character', icon: 'hand', shortcut: 'Tab', disabled: r?.type !== 'character', onClick: () => E.poseMode.enter(r.id) }] }, ...(E.rig?.menus ? E.rig.menus() : [])],
      animate: [{ label: 'Key', items: () => [{ label: 'Key the selection', icon: 'diamond', shortcut: 'S', onClick: () => E.keySelected() }, { label: 'Key only where it is', shortcut: 'Shift+W', onClick: () => keyOnly('position') }, { label: 'Key only how it is turned', shortcut: 'Shift+E', onClick: () => keyOnly('rotation') }, { label: 'Key only its size', shortcut: 'Shift+R', onClick: () => keyOnly('scale') }, '-',
        { label: 'Auto key', icon: 'circle-dot', checked: !!E.timeline.auto, onClick: () => { E.timeline.auto = !E.timeline.auto; paintRange(); } }, { label: 'Ready-made motions', icon: 'sparkles', disabled: !r, submenu: () => (r ? E.timeline.motionItems(r) : []) }, '-',
        { label: 'Remove the selection’s keys', icon: 'trash-2', disabled: !sel.length, onClick: () => E.edit('Remove keys', () => { for (const id of sel) A.clearKeys(E.rec(id), null, E.timeline.time); }) }, '-',
        { label: 'Insert time at the playhead', icon: 'arrow-left-right', onClick: () => E.timeline.insertTime(1, sel.length > 0) }, { label: 'Remove time at the playhead', icon: 'scissors', onClick: () => E.timeline.insertTime(-1, sel.length > 0) }] },
        { label: 'Graph', items: () => { const G = E.graphEditor, n = E.timeline.selectedKeys.length; const cyc = (side) => Object.entries(A.INFINITY).map(([k, d]) => ({ label: d.label, hint: d.desc, onClick: () => G.setCycles({ [side]: k }) }));
          return [{ label: 'Graph editor', icon: 'spline', onClick: () => E.openGraphEditor() }, { label: 'View, graph editor and dope sheet', icon: 'panel-bottom', onClick: () => setLayout('viewGraphDope') }, '-',
            { header: n ? `Tangents of the ${n === 1 ? 'selected key' : n + ' selected keys'}` : 'Tangents (select keys first)' }, ...['auto', 'spline', 'flat', 'linear', 'step'].map((k) => ({ label: A.TANGENTS[k].label, hint: A.TANGENTS[k].desc, disabled: !n, onClick: () => G.setTangents(k) })),
            { label: 'Break tangents', icon: 'unlink', disabled: !n, onClick: () => G.breakTangents(true) }, { label: 'Unify tangents', icon: 'link', disabled: !n, onClick: () => G.breakTangents(false) }, '-',
            { header: n ? 'Before and after the keys (the selected keys’ properties)' : 'Before and after the keys (the selection)' }, { label: 'Before the first key', icon: 'chevrons-left', submenu: cyc('pre'), subWidth: 280 }, { label: 'After the last key', icon: 'chevrons-right', submenu: cyc('post'), subWidth: 280 }, { label: 'Cycle both ways', icon: 'repeat', onClick: () => G.setCycles({ pre: 'cycle', post: 'cycle' }) }, '-',
            { label: 'Fix rotation flips', icon: 'rotate-3d', onClick: () => G.fixFlips() }, { label: 'Bake to a key every frame', icon: 'stairs', onClick: () => G.bake() }, { label: 'Simplify curves', icon: 'scissors', hint: 'remove keys they do not need', onClick: () => G.simplify() }]; } },
        { label: 'Visualize', items: () => [...E.motionViz.items(), '-', { label: 'Preview video', icon: 'film', hint: 'a quick video of the view', onClick: () => E.playblast() }, { label: 'Preview video options…', onClick: () => E.playblastDialog() }] },
        { label: 'Playback', items: () => [{ label: E.timeline.playing ? 'Stop' : 'Play', icon: E.timeline.playing ? 'pause' : 'play', shortcut: 'Alt+V', onClick: () => E.timeline.toggle() }, { label: 'Play backwards', icon: 'rewind', onClick: () => E.timeline.play(-1) }, { label: 'First frame', icon: 'skip-back', shortcut: 'Home', onClick: () => E.timeline.setTime(range()[0]) }, { label: 'Last frame', icon: 'skip-forward', shortcut: 'End', onClick: () => E.timeline.setTime(range()[1]) }, '-',
          { header: 'Frame rate' }, ...A.FRAME_RATES.map(([v, l]) => ({ label: l, checked: fps() === v, onClick: () => E.timeline.setSetting({ fps: v }, 'Frame rate') })), '-', { label: 'Loop', checked: !!A.animSettings(E.doc).loop, onClick: () => E.timeline.setSetting({ loop: !A.animSettings(E.doc).loop }, 'Loop') }, { label: 'Play the whole animation', onClick: () => E.timeline.setSetting({ playStart: undefined, playEnd: undefined }, 'Playback range') }, '-',
          { header: 'Show time as' }, { label: 'Seconds', checked: E.timeline.timeShow !== 'timecode', onClick: () => { E.timeline.setTimeShow('seconds'); drawTime(); } }, { label: 'Timecode (hh:mm:ss:ff)', checked: E.timeline.timeShow === 'timecode', onClick: () => { E.timeline.setTimeShow('timecode'); drawTime(); } }] }],
      effects: [{ label: 'Effects', items: () => E.addMenu().find((x) => x?.label === 'Effects & water')?.submenu || [] }],
      render: [{ label: 'Lighting', items: () => E.addMenu().find((x) => x?.label === 'Lights')?.submenu || [] }, { label: 'Render', items: () => [{ label: 'Render image', icon: 'aperture', shortcut: 'F12', onClick: () => env.renderImage() }, { label: 'Render animation…', icon: 'clapperboard', shortcut: 'Ctrl+F12', onClick: () => E.renderAnimationDialog() }, { label: 'Record turntable', icon: 'video', onClick: () => env.turntable() }, '-', { label: 'Render settings', icon: 'sliders-horizontal', onClick: () => showRenderSettings() }, { label: 'Look through the scene camera', icon: 'scan-eye', onClick: () => E.toggleLookThrough() }] }],
    };
    return [...common, ...TASK_MENUS[S.task], { label: 'AI', items: () => env.aiMenu() }, { label: 'Help', items: () => [{ label: 'Keyboard and mouse', icon: 'keyboard', onClick: () => showKeys() }, { label: 'Commands', icon: 'terminal', onClick: () => { wsState().cmdOn = true; applyPanels(); runLine('help', 'cmd'); cin.focus(); } }, '-', { label: 'Simple layout', icon: 'layout-template', onClick: () => setWorkspace('simple') }] }];
  }

  /* ---------- Keeping everything up to date ---------- */
  let chTimer = 0;
  function onTime(t, playing) {
    if (!mounted) return; drawTime(); paintPlay();
    if (playing) { if (!chTimer) chTimer = setTimeout(() => { chTimer = 0; channels.values(); }, 120); } else channels.values();
  }
  let toolDock = null; // the side panel shown before a rigging tool needed the attributes (its settings and joint list)
  function followTool() {
    const t = E.tool; const wants = !!(t?.inspector && ['weights', 'joints', 'lattice'].includes(t.name));
    if (wants && dockTab !== 'attributes') { toolDock = dockTab; showDock('attributes'); }
    else if (!wants && toolDock) { const d = toolDock; toolDock = null; if (dockTab === 'attributes') showDock(d); }
  }
  function onStatus() { if (!mounted) return; followTool(); paintStatus(); if (dockTab === 'channels') channels.refresh(); if (dockTab === 'tools') renderToolSettings(); drawTime(); panes.refreshHUD(); paintRange(); paintPlay(); }
  function onEdit() { if (!mounted) return; if (dockTab === 'channels') channels.values(); drawTime(); paintRange(); panes.refreshHUD(); panes.paintAll(); }
  function onValues() { if (mounted && dockTab === 'channels') channels.values(); }

  const api = {
    get active() { return active; }, get layout() { return panes.layout; }, get workspace() { return active ? S.workspace : 'simple'; }, get task() { return S.task; },
    apply, menus, keyGuard, onTime, onStatus, onEdit, onValues, onRadial, setWorkspace, setLayout, setTask, runLine, commands, panes, showDock,
    enable() { S.on = true; save(); apply(); },
  };
  cmdEnv.studio = api;
  renderShelf(); paintMode();
  return api;

  function debounceSave() { let t = 0; return () => { clearTimeout(t); t = setTimeout(() => settings.set('3d.studio', S), 300); }; }
}
