// Editor layouts for Enterprise Engine. People who learned another engine can make the editor feel familiar:
// the usual Enterprise layout, or one arranged like Unity, Unreal or Godot (panel places and names, toolbars,
// camera controls and shortcuts, and a color tint in the dark theme). The names of those engines are only used
// to say what each layout is like; the looks and code here are Enterprise's own.
// Phones keep the usual layout with its side drawers.
import { h, clear, injectCSS, clamp } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, segmented, dropdown, modal, tabs as tabsUI, sep } from '../../core/ui.js';
import { device } from '../../core/device.js';
import { NAV_SCHEMES, NAV_SPEEDS } from './nav.js';

export const LAYOUTS = {
  enterprise: { label: 'Enterprise', nav: 'enterprise', blurb: 'The usual layout: the scene list on the left, properties on the right, the console, code and assets below.' },
  unity: { label: 'Unity-style', nav: 'unity', blurb: 'Hierarchy on the left, Inspector on the right, Project and Console below, and Play, Pause and Step in the middle of the top bar.' },
  unreal: { label: 'Unreal-style', nav: 'unreal', blurb: 'A big viewport with the Outliner and Details on the right, and a Content Drawer and Output Log that slide up from the bottom bar.' },
  godot: { label: 'Godot-style', nav: 'godot', blurb: 'Scene and FileSystem docks on the left, the Inspector on the right, and 3D, Script and Blocks workspaces at the top.' },
};
export const LAYOUT_IDS = Object.keys(LAYOUTS);
// The bottom panel's tabs in each layout: [tab, name, icon]
const TABS = {
  enterprise: [['console', 'Console', 'terminal'], ['script', 'Script', 'code'], ['blocks', 'Blocks', 'blocks'], ['timeline', 'Timeline', 'film'], ['assets', 'Assets', 'folder-open']],
  unity: [['assets', 'Project', 'folder-open'], ['console', 'Console', 'terminal'], ['script', 'Script', 'code'], ['blocks', 'Blocks', 'blocks'], ['timeline', 'Animation', 'film']],
  unreal: [['assets', 'Content Drawer', 'folder-open'], ['console', 'Output Log', 'terminal'], ['script', 'Script', 'code'], ['blocks', 'Blocks', 'blocks'], ['timeline', 'Sequencer', 'film']],
  godot: [['console', 'Output', 'terminal'], ['timeline', 'Animation', 'film']],
};
const SLIDING = { unreal: true, godot: true }; // the bottom panel opens from a bar of buttons
const KEYS = {
  enterprise: [['W  E  R', 'Move, rotate, scale'], ['F', 'Frame the selection'], ['G', 'Grid on or off'], ['Tab', 'Edit the shape or pose the character'], ['Ctrl+D', 'Duplicate'], ['Delete', 'Delete'], ['F5 or Ctrl+Enter', 'Play or stop']],
  unity: [['Q', 'View tool (drag to pan)'], ['W  E  R', 'Move, rotate, scale'], ['F', 'Frame the selection'], ['Ctrl+D', 'Duplicate'], ['Ctrl+P', 'Play or stop'], ['Ctrl+Shift+P', 'Pause'], ['Ctrl+Alt+P', 'Step one frame'], ['F5', 'Play or stop']],
  unreal: [['Q', 'Select (no gizmo)'], ['W  E  R', 'Move, rotate, scale'], ['Space', 'Next transform tool'], ['F', 'Focus the selection'], ['End', 'Drop to the floor'], ['H  /  Ctrl+H', 'Hide the selection  /  show everything'], ['G', 'Grid on or off'], ['Ctrl+D or Ctrl+W', 'Duplicate'], ['Alt+P or F5', 'Play or stop'], ['Pause', 'Pause the game'], ['Ctrl+Space', 'Content Drawer'], ['Alt+G  H  J  K', 'Perspective, front, top, side view']],
  godot: [['Q', 'Select (no gizmo)'], ['W  E  R', 'Move, rotate, scale'], ['T', 'Local axes on or off'], ['Y', 'Snap on or off'], ['F', 'Focus the selection'], ['Ctrl+A', 'Add an object'], ['Ctrl+D', 'Duplicate'], ['F5  /  F6', 'Play'], ['F7', 'Pause'], ['F8', 'Stop'], ['Ctrl+F2  F3  F4', '3D, Script, Blocks workspace'], ['Numpad 1  3  7', 'Front, right, top view (with Ctrl: the other side)']],
};
// Little drawings of each layout for the picker: [left, top, width, height, kind] in percent
const MINI = {
  enterprise: [[0, 0, 22, 100, 'p'], [22, 0, 56, 10, 't'], [22, 10, 56, 60, 'v'], [22, 70, 56, 30, 'b'], [78, 0, 22, 100, 'p']],
  unity: [[0, 0, 100, 10, 't'], [0, 10, 22, 62, 'p'], [22, 10, 54, 62, 'v'], [76, 10, 24, 90, 'p'], [0, 72, 76, 28, 'b']],
  unreal: [[0, 0, 100, 10, 't'], [0, 10, 74, 82, 'v'], [74, 10, 26, 34, 'p'], [74, 44, 26, 48, 'p'], [0, 92, 100, 8, 's']],
  godot: [[0, 0, 100, 10, 't'], [0, 10, 22, 45, 'p'], [0, 55, 22, 45, 'p'], [22, 10, 54, 8, 's'], [22, 18, 54, 56, 'v'], [22, 74, 54, 26, 'b'], [76, 10, 24, 90, 'p']],
};

const CSS = `
.se[data-layout] { grid-template-rows: auto minmax(0, 1fr); }
.se[data-layout="unity"] { grid-template-columns: var(--lay-l, 240px) minmax(0, 1fr) var(--lay-r, 320px); grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: "tb tb tb" "left center right" "bottom bottom right"; }
.se[data-layout="unreal"] { grid-template-columns: minmax(0, 1fr) var(--lay-r, 340px); grid-template-rows: auto minmax(0, 1fr) auto; grid-template-areas: "tb tb" "center right" "status status"; }
.se[data-layout="godot"] { grid-template-columns: var(--lay-l, 250px) minmax(0, 1fr) var(--lay-r, 310px); grid-template-areas: "tb tb tb" "left center right"; }
@media (max-width: 1250px) {
  .se[data-layout="unity"] { grid-template-columns: var(--lay-l, 200px) minmax(0, 1fr) var(--lay-r, 280px); }
  .se[data-layout="unreal"] { grid-template-columns: minmax(0, 1fr) var(--lay-r, 290px); }
  .se[data-layout="godot"] { grid-template-columns: var(--lay-l, 210px) minmax(0, 1fr) var(--lay-r, 270px); }
}
@media (min-width: 761px) and (max-width: 1100px) {
  .se[data-layout="unity"]:has(> .as-drawer) { grid-template-columns: 0 minmax(0, 1fr) var(--lay-r, 280px); }
  .se[data-layout="godot"]:has(> .as-drawer) { grid-template-columns: 0 minmax(0, 1fr) var(--lay-r, 270px); }
}
.lay-tb { grid-area: tb; } .lay-left { grid-area: left; } .lay-center { grid-area: center; } .lay-right { grid-area: right; } .lay-bottom { grid-area: bottom; } .se > .lay-status { grid-area: status; }
.lay-tb { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; padding: 4px 8px; background: var(--bg-1); border-bottom: 1px solid var(--line); min-width: 0; }
.lay-tb.flow { display: flex; }
.lay-grp { display: flex; align-items: center; gap: 4px; min-width: 0; }
.lay-tb > .lay-end { justify-content: flex-end; }
.lay-tb .chip { flex: 0 1 auto; max-width: 200px; overflow: hidden; } .lay-tb .chip > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.lay-tb .grow { flex: 1; } .lay-gap { width: 10px; flex: none; }
@container (max-width: 900px) { .lay-tb .btn:not(.btn-primary) > span { display: none; } }
.lay-tb { container-type: inline-size; }
@container (max-width: 780px) { .lay-tb .btn:not(.btn-primary) > span { display: none; } .lay-tb .btn:not(.btn-primary) { padding-left: 7px; padding-right: 7px; } }
.lay-play { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--bg-2); border: 1px solid var(--line); }
.lay-play .btn { min-width: 30px; justify-content: center; }
.lay-play .btn.on { background: var(--accent); color: #0b0c0f; border-color: var(--accent); }
.se[data-layout="unreal"] .lay-play .lay-run:not(.on) { color: #4cc35b; }
.se[data-layout="unreal"] .lay-play .lay-stop:not(:disabled), .se[data-layout="godot"] .lay-play .lay-stop:not(:disabled) { color: #ef5b5b; }
.se[data-layout="unity"].lay-playing .lay-tb { background: color-mix(in srgb, var(--accent) 16%, var(--bg-1)); }
.lay-col { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: var(--bg-1); position: relative; }
.lay-col.lay-left { border-right: 1px solid var(--line); } .lay-col.lay-right { border-left: 1px solid var(--line); }
.lay-col > .se-left, .lay-col > .se-right { border: 0; flex: 1 1 0; min-height: 60px; }
.lay-col > .eas { flex: 1 1 0; min-height: 60px; }
.se[data-layout] .se-left .panel-head > .grow { display: none; }
.lay-filter { flex: 1; min-width: 40px; height: 24px; font-size: 12px; }
.lay-head { display: flex; align-items: stretch; height: 28px; flex: none; background: var(--bg); border-bottom: 1px solid var(--line); font-size: 12px; }
.lay-tab { display: flex; align-items: center; gap: 6px; padding: 0 12px; background: var(--bg-1); color: var(--text); font-weight: 600; border-right: 1px solid var(--line); white-space: nowrap; }
.lay-head > .grow { flex: 1; }
.lay-head > .btn { align-self: center; margin-right: 4px; }
.se[data-layout="unity"] .lay-tab { border-radius: 5px 5px 0 0; margin-top: 3px; }
.se[data-layout="godot"] .lay-tab { box-shadow: inset 0 2px 0 var(--accent); }
.se[data-layout="unreal"] .lay-tab { box-shadow: inset 0 -2px 0 var(--accent); }
.lay-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.lay-center > .se-view { flex: 1; }
.lay-bottom { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.lay-closed { display: none !important; }
.lay-status { display: flex; align-items: center; gap: 2px; height: 30px; padding: 0 6px; background: var(--bg); border-top: 1px solid var(--line); flex: none; overflow-x: auto; }
.lay-sbtn { display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 10px; border-radius: 5px; font-size: 12px; color: var(--text-2); background: transparent; border: 0; cursor: pointer; white-space: nowrap; font-family: inherit; }
.lay-sbtn:hover { background: var(--bg-3); color: var(--text); } .lay-sbtn.on { background: var(--bg-3); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.lay-sbtn .dot { width: 7px; height: 7px; border-radius: 50%; background: #ef5b5b; display: none; } .lay-sbtn.alert .dot { display: inline-block; }
.lay-status .grow { flex: 1; } .lay-status .lay-note { font-size: 11px; color: var(--text-3); padding: 0 6px; white-space: nowrap; }
.lay-vtools { position: absolute; top: 8px; left: 8px; z-index: 3; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 3px; border-radius: 9px; background: rgba(20,22,27,.74); backdrop-filter: blur(6px); border: 1px solid rgba(255,255,255,.08); }
.lay-vtools.row { flex-direction: row; left: auto; right: 8px; }
.lay-vtools .segmented { background: transparent; border: 0; }
.lay-vtools.col .segmented { flex-direction: column; }
.lay-vtools .btn > span, .lay-vtools .btn > svg + svg { display: none; }
.lay-vtools .btn, .lay-vtools .segmented button { color: #e7e9ee; }
.lay-vtools .segmented button.on { background: var(--accent); color: #0b0c0f; }
.lay-vtools .btn.active, .lay-vtools .btn.active:not(.btn-ghost):not(.btn-subtle) { background: var(--accent); color: #0b0c0f; }
.lay-vtools .lay-vsep { width: 70%; height: 1px; background: rgba(255,255,255,.14); }
.lay-vtools.row .lay-vsep { width: 1px; height: 18px; }
.lay-vtools .lay-speed > span { display: inline !important; font: 600 11px var(--mono); }
.se-overlay.lay-ovr-right { left: auto; right: 8px; }
.lay-vtb { display: flex; align-items: center; gap: 4px; padding: 4px 8px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; flex-wrap: wrap; container-type: inline-size; }
@container (max-width: 560px) { .lay-vtb .btn > span { display: none; } }
.lay-ws { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--bg-1); }
.lay-ws-head { display: flex; align-items: center; gap: 8px; height: 26px; padding: 0 10px; font-size: 12px; color: var(--text-2); border-bottom: 1px solid var(--line); flex: none; }
.lay-ws .en-pane { flex: 1; min-height: 0; }
.lay-wsseg button { padding-left: 12px; padding-right: 12px; }
.se[data-layout="godot"] .lay-wsseg { background: transparent; border: 0; }
.se[data-layout="godot"] .lay-wsseg button.on { background: transparent; color: var(--accent); box-shadow: inset 0 -2px 0 var(--accent); border-radius: 0; }
.lay-hres { position: absolute; top: 0; bottom: 0; width: 6px; cursor: col-resize; z-index: 6; }
.lay-left > .lay-hres { right: -3px; } .lay-right > .lay-hres { left: -3px; }
.lay-hres:hover, .lay-hres.drag, .lay-vres:hover, .lay-vres.drag { background: color-mix(in srgb, var(--accent) 45%, transparent); }
.lay-vres { height: 5px; cursor: row-resize; flex: none; background: var(--line); }
.en-tabs-slot { display: flex; align-items: center; min-width: 0; overflow-x: auto; }
.lay-panel-name { font-size: 12px; font-weight: 600; color: var(--text); padding: 0 6px; white-space: nowrap; }
.se[data-layout] .se-hint { white-space: normal; max-width: calc(100% - 40px); text-align: center; }
.se[data-layout] .se-row { height: 24px; font-size: 12px; }
.lay-banner { position: absolute; left: 50%; bottom: 46px; transform: translateX(-50%); z-index: 4; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center; width: max-content; max-width: calc(100% - 24px); padding: 7px 8px 7px 14px; border-radius: 12px; background: var(--bg-2); border: 1px solid var(--line-2, var(--line)); box-shadow: var(--shadow); font-size: 12.5px; color: var(--text); }
.lay-banner > span { margin-right: 4px; }
.lay-pick { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
@media (max-width: 640px) { .lay-pick { grid-template-columns: 1fr; } }
.lay-card { display: flex; gap: 12px; align-items: flex-start; text-align: left; padding: 12px; border-radius: 12px; border: 1px solid var(--line-2, var(--line)); background: var(--bg-2); cursor: pointer; color: var(--text); font-family: inherit; }
.lay-card:hover { border-color: var(--accent); } .lay-card.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.lay-card b { font-size: 13.5px; } .lay-card p { margin: 4px 0 0; font-size: 12px; color: var(--text-2); line-height: 1.45; }
.lay-mini { position: relative; width: 92px; height: 60px; flex: none; border-radius: 6px; overflow: hidden; background: var(--bg); border: 1px solid var(--line); }
.lay-mini > i { position: absolute; box-sizing: border-box; border: 1px solid var(--bg); }
.lay-mini > i.p { background: var(--bg-4); } .lay-mini > i.t, .lay-mini > i.s { background: var(--bg-5); } .lay-mini > i.v { background: color-mix(in srgb, var(--accent) 30%, var(--bg-2)); } .lay-mini > i.b { background: var(--bg-3); }
.lay-keys { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 12.5px; align-items: baseline; }
.lay-keys kbd { font: 600 11.5px var(--mono); background: var(--bg-3); border: 1px solid var(--line); border-radius: 5px; padding: 2px 6px; white-space: nowrap; }
.lay-keys h4 { grid-column: 1 / -1; margin: 8px 0 0; font-size: 11px; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
/* The colors of each style, in the dark theme only */
:root:not([data-theme="light"]) .se.lay-tint[data-layout="unity"] { --bg: #191919; --bg-1: #383838; --bg-2: #2e2e2e; --bg-3: #464646; --bg-4: #505050; --bg-5: #5c5c5c; --line: #232323; --line-2: #4c4c4c; --text: #d6d6d6; --text-2: #b9b9b9; --text-3: #8d8d8d; --accent: #4f8fdd; }
:root:not([data-theme="light"]) .se.lay-tint[data-layout="unreal"] { --bg: #0e0e0e; --bg-1: #1a1a1a; --bg-2: #242424; --bg-3: #2f2f2f; --bg-4: #393939; --bg-5: #464646; --line: #080808; --line-2: #3a3a3a; --text: #e2e2e2; --text-2: #b4b4b4; --text-3: #7e7e7e; --accent: #2e8ef0; }
:root:not([data-theme="light"]) .se.lay-tint[data-layout="godot"] { --bg: #1d2129; --bg-1: #262c36; --bg-2: #2c323d; --bg-3: #363d4a; --bg-4: #414958; --bg-5: #4d5667; --line: #191c22; --line-2: #4a5262; --text: #e0e5ee; --text-2: #b7bfce; --text-3: #8992a3; --accent: #6db6f7; }
`;

const setIcon = (btn, name) => { const old = btn.querySelector('svg'); const n = icon(name, 16); if (old) old.replaceWith(n); else btn.prepend(n); };

/**
 * env: { E, settings, tabsSlot, bottomHead, assets, getTab(), setTab(tab), renderBottom(), play(o), stop(), togglePlay(), togglePause(), step(), isPlaying(), isPaused(), exportMenu() }
 */
export function createLayouts(env) {
  injectCSS('engine-layouts', CSS);
  const { E, settings } = env; const P = E.parts, T = E.tb, vp = E.vp;
  const savedLayout = settings.get('engine.layout', 'enterprise');
  let chosen = LAYOUTS[savedLayout] ? savedLayout : 'enterprise';
  let navSetting = settings.get('engine.nav', 'match'); if (navSetting !== 'match' && !NAV_SCHEMES[navSetting]) navSetting = 'match';
  let colors = settings.get('engine.layoutColors', true) !== false;
  let current = 'enterprise', workspace = 'view', tabsEl = null, banner = null;
  const sliding = { unreal: false, godot: true }; // is the bottom panel open in the layouts where it slides up
  const sizes = { ...(settings.get('engine.layoutSizes', {}) || {}) };
  const orig = { tb: [...P.toolbar.children], tbRight: [...P.toolbarRight.children] };
  const built = {}; const toolSegs = [], snapBtns = [], spaceBtns = [], playUIs = [], speedBtns = [], sceneTabs = [], barBtns = [];
  const wsBody = h('div.en-pane'), wsTitle = h('span');

  /* ---------- Shared pieces ---------- */
  const filter = h('input.input.lay-filter', { type: 'search', placeholder: 'Search', 'aria-label': 'Search the scene', oninput: () => filterTree() });
  filter.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { filter.value = ''; filterTree(); filter.blur(); } });
  function filterTree() { const q = filter.value.trim().toLowerCase(); for (const r of P.tree.querySelectorAll('.se-row')) r.style.display = !q || (r.querySelector('.nm')?.textContent || '').toLowerCase().includes(q) ? '' : 'none'; }
  new MutationObserver(() => { if (filter.value) filterTree(); }).observe(P.tree, { childList: true });
  const collapseBtn = iconBtn('chevron-down', 'Close this panel', () => { sliding[current] = false; applyBottom(); env.renderBottom(); }, { size: 'sm' }); collapseBtn.style.display = 'none';
  env.bottomHead.append(collapseBtn);
  const layoutIconBtn = iconBtn('layout-dashboard', 'Editor layout: Enterprise, Unity-style, Unreal-style or Godot-style', (e) => dropdown(e.currentTarget, layoutMenu(), { alignRight: true, minWidth: 240 }), { size: 'sm' });

  function toolSeg(first, cls = '') {
    const opts = [first === 'hand' ? { value: 'hand', icon: 'hand', title: 'View tool: drag to pan the view (Q)' } : { value: 'select', icon: 'mouse-pointer-2', title: 'Select without the gizmo (Q)' },
      { value: 'translate', icon: 'move', title: 'Move (W)' }, { value: 'rotate', icon: 'rotate-3d', title: 'Rotate (E)' }, { value: 'scale', icon: 'scaling', title: 'Scale (R)' }];
    const s = segmented({ options: opts, value: 'translate', onChange: (v) => setTool(v), cls }); toolSegs.push(s); return s;
  }
  function setTool(v) { if (v === 'hand' || v === 'select') { vp.navTool = v; vp.request(); syncTools(); } else E.setMode(v); }
  function syncTools() { const v = vp.navTool || T.modeSeg.get(); for (const s of toolSegs) s.set(v); }
  function snapBtn() { const b = button({ icon: 'magnet', label: 'Snap', title: 'Snap to the grid and 15° steps', variant: 'ghost', size: 'sm', onClick: () => E.setSnap(!vp.snap) }); snapBtns.push(b); return b; }
  function syncSnap() { for (const b of snapBtns) b.classList.toggle('active', !!vp.snap); }
  function spaceBtn() { const b = button({ icon: 'globe', label: 'World', title: 'Gizmo axes: the world’s or the object’s own (local)', variant: 'ghost', size: 'sm', onClick: () => E.setLocal(!E.localSpace) }); spaceBtns.push(b); return b; }
  function syncSpace() { for (const b of spaceBtns) { setIcon(b, E.localSpace ? 'box' : 'globe'); const s = b.querySelector('span'); if (s) s.textContent = E.localSpace ? 'Local' : 'World'; b.classList.toggle('active', E.localSpace); } }
  function speedBtn() {
    const b = button({ icon: 'video', label: String(E.nav.speed), title: 'Camera speed for flying (scroll while holding the right mouse button)', variant: 'ghost', size: 'sm', cls: 'lay-speed',
      onClick: (e) => dropdown(e.currentTarget, [{ header: 'Camera speed' }, ...NAV_SPEEDS.map((v, i) => ({ label: `${i + 1}   ·   ${v} m/s`, checked: E.nav.speed === i + 1, onClick: () => { E.nav.setSpeed(i + 1); } }))], { alignRight: true }) });
    speedBtns.push(b); return b;
  }
  function syncSpeed() { for (const b of speedBtns) { const s = b.querySelector('span'); if (s) s.textContent = String(E.nav.speed); } }
  function playGroup(kind) {
    const u = { kind };
    u.run = button({ icon: 'play', title: kind === 'unity' ? 'Play or stop (Ctrl+P)' : kind === 'unreal' ? 'Play (Alt+P)' : 'Play (F5)', size: 'sm', variant: 'ghost', cls: 'lay-run', onClick: () => env.togglePlay() });
    u.two = button({ icon: 'users', title: 'Play with 2 players (split screen)', size: 'sm', variant: 'ghost', onClick: () => env.play({ players: 2 }) });
    u.pause = button({ icon: 'pause', title: kind === 'unity' ? 'Pause (Ctrl+Shift+P)' : kind === 'godot' ? 'Pause (F7)' : 'Pause', size: 'sm', variant: 'ghost', onClick: () => env.togglePause() });
    u.step = button({ icon: 'skip-forward', title: kind === 'unity' ? 'Step one frame (Ctrl+Alt+P)' : 'Step one frame', size: 'sm', variant: 'ghost', onClick: () => env.step() });
    u.stop = button({ icon: 'square', title: kind === 'godot' ? 'Stop (F8)' : 'Stop (Esc)', size: 'sm', variant: 'ghost', cls: 'lay-stop', onClick: () => env.stop() });
    playUIs.push(u);
    return h('div.lay-play', kind === 'unity' ? [u.run, u.pause, u.step] : kind === 'unreal' ? [u.run, u.two, u.pause, u.step, u.stop] : [u.run, u.pause, u.stop, u.two]);
  }
  function syncPlay() {
    const playing = env.isPlaying(), paused = env.isPaused();
    for (const u of playUIs) {
      u.run.classList.toggle('on', playing); if (u.kind === 'unity') setIcon(u.run, 'play');
      u.pause.disabled = u.step.disabled = u.stop.disabled = !playing; u.pause.classList.toggle('on', playing && paused); u.two.disabled = playing;
    }
    for (const t of sceneTabs) { t.label.textContent = playing ? 'Game' : 'Scene'; setIcon(t.el, playing ? 'gamepad-2' : 'grid-3x3'); }
    P.el.classList.toggle('lay-playing', playing);
  }
  const templatesBtn = () => button({ icon: 'layout-template', label: 'Templates', title: 'Start from a game template', size: 'sm', variant: 'ghost', onClick: () => E.templatePicker() });
  const exportBtn = (label) => button({ icon: 'download', label: label || null, title: 'Export or share the game', size: 'sm', variant: 'ghost', iconRight: label ? 'chevron-down' : null, onClick: (e) => dropdown(e.currentTarget, env.exportMenu(), { alignRight: true, minWidth: 270 }) });
  const layoutBtn = () => button({ icon: 'layout-dashboard', label: 'Layout', iconRight: 'chevron-down', title: 'Editor layout', size: 'sm', variant: 'ghost', onClick: (e) => dropdown(e.currentTarget, layoutMenu(), { alignRight: true, minWidth: 240 }) });
  const undoBtns = () => [iconBtn('undo-2', 'Undo (Ctrl+Z)', () => E.undo(), { size: 'sm' }), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => E.redo(), { size: 'sm' })];
  const head = (title, ic, ...trail) => h('div.lay-head', h('div.lay-tab', icon(ic, 13), h('span', title)), h('div.grow'), ...trail);
  function sceneTab() { const label = h('span', 'Scene'); const el = h('div.lay-tab', icon('grid-3x3', 13), label); sceneTabs.push({ el, label }); return el; }
  function barButton(tab, label, ic) { const b = h('button.lay-sbtn', { type: 'button', onclick: () => toggleBottom(tab), dataset: { tab } }, icon(ic, 14), h('span', label), h('span.dot')); barBtns.push({ b, tab }); return b; }
  function col(side, label, ic) {
    const el = h('div', { class: 'lay-col lay-' + side, dataset: { drawer: side, drawerLabel: label, drawerIcon: ic } });
    const res = h('div.lay-hres', { title: 'Drag to resize' }); colResize(res, side); return { el, res };
  }
  function colResize(handle, side) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); const colEl = handle.parentElement; const w0 = colEl.getBoundingClientRect().width, x0 = e.clientX;
      handle.setPointerCapture(e.pointerId); handle.classList.add('drag');
      const mv = (ev) => { const w = clamp(w0 + (side === 'left' ? ev.clientX - x0 : x0 - ev.clientX), 160, Math.min(620, innerWidth * 0.45)); P.el.style.setProperty(side === 'left' ? '--lay-l' : '--lay-r', Math.round(w) + 'px'); };
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.classList.remove('drag'); const s = (sizes[current] ||= {}); s[side === 'left' ? 'l' : 'r'] = parseInt(P.el.style.getPropertyValue(side === 'left' ? '--lay-l' : '--lay-r')) || undefined; saveSizes(); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  function dockResize(handle) { // between the top and bottom dock of a column
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return; e.preventDefault(); const h0 = P.left.getBoundingClientRect().height, y0 = e.clientY, colH = handle.parentElement.getBoundingClientRect().height;
      handle.setPointerCapture(e.pointerId); handle.classList.add('drag');
      const mv = (ev) => { P.left.style.flex = '0 0 ' + Math.round(clamp(h0 + ev.clientY - y0, 90, colH - 150)) + 'px'; };
      const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.classList.remove('drag'); (sizes[current] ||= {}).dock = Math.round(P.left.getBoundingClientRect().height); saveSizes(); };
      handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up);
    });
  }
  const saveSizes = () => settings.set('engine.layoutSizes', sizes);

  /* ---------- Building each layout (once) and putting the editor's pieces in it ---------- */
  const BUILD = {
    unity() {
      const b = { slot: h('div.lay-grp') };
      b.tb = h('div.lay-tb', b.slot, h('div.lay-grp.lay-mid', playGroup('unity')), h('div.lay-grp.lay-end', ...undoBtns(), sep(), templatesBtn(), exportBtn(), layoutBtn()));
      b.left = col('left', 'Hierarchy', 'list-tree'); b.leftHead = head('Hierarchy', 'list-tree');
      b.right = col('right', 'Inspector', 'sliders-horizontal'); b.rightHead = head('Inspector', 'info');
      b.centerHead = h('div.lay-head', sceneTab(), h('div.grow'));
      b.center = h('div.lay-center');
      b.vslot = h('div', { style: 'display:contents' });
      b.vtools = h('div.lay-vtools.col', toolSeg('hand'), h('div.lay-vsep'), b.vslot);
      b.bottom = h('div.lay-bottom');
      return b;
    },
    unreal() {
      const b = { slot: h('div.lay-grp'), addSlot: h('div', { style: 'display:contents' }) };
      b.tb = h('div.lay-tb.flow', b.slot, b.addSlot, templatesBtn(), h('div.lay-gap'), playGroup('unreal'), h('div.grow'), ...undoBtns(), sep(), exportBtn('Platforms'), layoutBtn());
      b.right = col('right', 'Outliner and Details', 'list-tree'); b.outHead = head('Outliner', 'list-tree'); b.detHead = head('Details', 'info');
      b.vres = h('div.lay-vres', { title: 'Drag to resize' }); dockResize(b.vres);
      b.center = h('div.lay-center');
      b.vtools = h('div.lay-vtools.row', toolSeg('select'), h('div.lay-vsep'), spaceBtn(), snapBtn(), h('div.lay-vsep'), speedBtn());
      b.bottom = h('div.lay-bottom');
      b.status = h('div.lay-status', ...TABS.unreal.map(([t, n, ic]) => barButton(t, n, ic)), h('div.grow'), h('span.lay-note', 'Right-drag to look · W A S D to fly'));
      return b;
    },
    godot() {
      const b = { slot: h('div.lay-grp') };
      b.wsSeg = segmented({ options: [{ value: 'view', icon: 'box', label: '3D' }, { value: 'script', icon: 'code', label: 'Script' }, { value: 'blocks', icon: 'blocks', label: 'Blocks' }], value: 'view', onChange: (v) => setWorkspace(v), cls: 'lay-wsseg' });
      b.tb = h('div.lay-tb', h('div.lay-grp', b.slot, ...undoBtns(), templatesBtn()), h('div.lay-grp.lay-mid', b.wsSeg), h('div.lay-grp.lay-end', playGroup('godot'), sep(), exportBtn(), layoutBtn()));
      b.vslot = h('div', { style: 'display:contents' });
      b.vtb = h('div.lay-vtb', toolSeg('select'), sep(), spaceBtn(), snapBtn(), sep(), b.vslot);
      b.ws = h('div.lay-ws', h('div.lay-ws-head', icon('file-code', 14), wsTitle), wsBody); b.ws.style.display = 'none';
      b.left = col('left', 'Scene and FileSystem', 'list-tree'); b.sceneHead = head('Scene', 'list-tree'); b.fsHead = head('FileSystem', 'folder');
      b.vres = h('div.lay-vres', { title: 'Drag to resize' }); dockResize(b.vres);
      b.right = col('right', 'Inspector', 'sliders-horizontal'); b.rightHead = head('Inspector', 'info');
      b.center = h('div.lay-center'); b.bottom = h('div.lay-bottom');
      b.gbar = h('div.lay-status', ...TABS.godot.map(([t, n, ic]) => barButton(t, n, ic)));
      return b;
    },
  };
  const MOUNT = {
    enterprise() { P.toolbarRight.prepend(layoutIconBtn); },
    unity(b) {
      b.slot.replaceChildren(T.sceneBtn);
      P.leftHead.replaceChildren(P.leftTitle, P.leftAdd, filter);
      b.left.el.replaceChildren(b.leftHead, P.left, b.left.res);
      b.vslot.replaceChildren(T.editBtn, T.sculptBtn, T.poseBtn); P.view.append(b.vtools); P.overlay.classList.add('lay-ovr-right');
      b.center.replaceChildren(b.centerHead, P.view);
      b.right.el.replaceChildren(b.rightHead, P.right, b.right.res);
      b.bottom.replaceChildren(P.split, P.bottom);
      P.el.replaceChildren(b.tb, b.left.el, b.center, b.right.el, b.bottom);
    },
    unreal(b) {
      b.slot.replaceChildren(T.sceneBtn); b.addSlot.replaceChildren(T.addBtn);
      P.leftHead.replaceChildren(P.leftTitle, P.leftAdd, filter);
      b.right.el.replaceChildren(b.outHead, P.left, b.vres, b.detHead, P.right, b.right.res);
      P.view.append(b.vtools);
      b.bottom.replaceChildren(P.split, P.bottom);
      b.center.replaceChildren(P.view, b.bottom);
      P.el.replaceChildren(b.tb, b.center, b.right.el, b.status);
    },
    godot(b) {
      b.slot.replaceChildren(T.sceneBtn);
      P.leftHead.replaceChildren(P.leftTitle, P.leftAdd, filter);
      b.left.el.replaceChildren(b.sceneHead, P.left, b.vres, b.fsHead, env.assets.el, b.left.res);
      b.vslot.replaceChildren(T.editBtn, T.sculptBtn, T.poseBtn);
      b.right.el.replaceChildren(b.rightHead, P.right, b.right.res);
      b.bottom.replaceChildren(P.split, P.bottom);
      b.center.replaceChildren(b.vtb, P.view, b.ws, b.bottom, b.gbar);
      P.el.replaceChildren(b.tb, b.left.el, b.center, b.right.el);
    },
  };
  const NAMES = {
    enterprise: { left: 'Scene', right: 'Properties' }, unity: { left: 'Hierarchy', right: 'Inspector' },
    unreal: { left: 'Outliner', right: 'Details' }, godot: { left: 'Scene', right: 'Inspector' },
  };

  function reset() {
    P.el.replaceChildren(P.left, P.center, P.right);
    P.leftHead.replaceChildren(P.leftTitle, P.leftAdd); P.left.replaceChildren(P.leftHead, P.tree); P.left.style.flex = '';
    P.center.replaceChildren(P.toolbar, P.view, P.split, P.bottom);
    P.toolbar.replaceChildren(...orig.tb); P.toolbarRight.replaceChildren(...orig.tbRight);
    P.overlay.classList.remove('lay-ovr-right');
    for (const n of P.view.querySelectorAll(':scope > .lay-vtools')) n.remove();
    P.view.style.display = ''; workspace = 'view'; clear(wsBody);
    P.el.style.removeProperty('--lay-l'); P.el.style.removeProperty('--lay-r');
    if (vp.navTool) { vp.navTool = null; vp.request(); }
    if (filter.value) { filter.value = ''; filterTree(); }
  }
  const effective = () => (device.phone || device.short ? 'enterprise' : chosen);
  function apply() {
    const id = effective(); const was = current;
    reset(); current = id;
    if (id !== 'enterprise') { const b = (built[id] ||= BUILD[id]()); MOUNT[id](b); } else MOUNT.enterprise();
    if (id === 'enterprise') delete P.el.dataset.layout; else P.el.dataset.layout = id;
    P.el.classList.toggle('lay-tint', id !== 'enterprise' && colors);
    const s = sizes[id] || {};
    if (s.l) P.el.style.setProperty('--lay-l', s.l + 'px'); if (s.r) P.el.style.setProperty('--lay-r', s.r + 'px');
    if (id === 'unreal' || id === 'godot') P.left.style.flex = '0 0 ' + (s.dock ? s.dock + 'px' : '44%');
    P.leftTitle.textContent = NAMES[id].left; P.left.dataset.drawerLabel = NAMES[id].left; P.right.dataset.drawerLabel = NAMES[id].right;
    env.assets.setMode(id === 'godot' ? 'list' : 'grid');
    renderTabs(); applyBottom(); syncTools(); syncSnap(); syncSpace(); syncPlay(); syncSpeed(); setNav();
    if (built.godot) { built.godot.wsSeg.set('view'); built.godot.vtb.style.display = ''; built.godot.ws.style.display = 'none'; }
    env.renderBottom();
    if (was !== id) requestAnimationFrame(() => vp.resize());
  }
  function set(id, { quiet } = {}) {
    if (!LAYOUTS[id]) return; chosen = id; settings.set('engine.layout', id); settings.set('engine.layoutChosen', true); banner?.remove();
    apply();
    if (!quiet && (device.phone || device.short)) env.toast?.('Saved. On phones the panels stay in the side drawers; the layout shows on bigger screens.');
  }
  const scheme = () => (navSetting === 'match' ? LAYOUTS[current].nav : navSetting);
  function setNav() { const s = scheme(); E.nav.setScheme(s); E.setDefaultHint(NAV_SCHEMES[s].hint); }

  /* ---------- The bottom panel ---------- */
  const tabs = () => TABS[current].map(([value, label, ic]) => ({ value, label, icon: ic }));
  const bottomOpen = () => !SLIDING[current] || sliding[current];
  function renderTabs() {
    if (SLIDING[current]) { tabsEl = null; const t = TABS[current].find(([v]) => v === env.getTab()) || TABS[current][0]; env.tabsSlot.replaceChildren(h('span.lay-panel-name', t[1])); }
    else { tabsEl = tabsUI({ items: tabs(), value: env.getTab(), onChange: (v) => { env.setTab(v); env.renderBottom(); } }); env.tabsSlot.replaceChildren(tabsEl); }
    collapseBtn.style.display = SLIDING[current] ? '' : 'none';
  }
  function applyBottom() {
    const b = built[current]; if (b?.bottom) b.bottom.classList.toggle('lay-closed', !bottomOpen());
    for (const x of barBtns) x.b.classList.toggle('on', bottomOpen() && x.tab === env.getTab());
  }
  function syncTab(v) {
    tabsEl?.set(v);
    if (SLIDING[current]) { const t = TABS[current].find(([x]) => x === v); const n = env.tabsSlot.querySelector('.lay-panel-name'); if (t && n) n.textContent = t[1]; }
    for (const x of barBtns) { x.b.classList.toggle('on', bottomOpen() && x.tab === v); if (x.tab === v && bottomOpen()) x.b.classList.remove('alert'); }
  }
  function toggleBottom(tab) {
    if (!SLIDING[current]) { env.setTab(tab); env.renderBottom(); return; }
    if (sliding[current] && env.getTab() === tab) sliding[current] = false; else { sliding[current] = true; env.setTab(tab); }
    applyBottom(); env.renderBottom();
  }
  function openBottom() { if (SLIDING[current] && !sliding[current]) { sliding[current] = true; applyBottom(); } }
  /** A tab wants attention (an error in the console while its panel is closed). */
  function alert(tab) { if (bottomOpen() && env.getTab() === tab) return; for (const x of barBtns) if (x.tab === tab) x.b.classList.add('alert'); }

  /* ---------- Godot-style workspaces ---------- */
  const wantsWorkspace = (tab) => current === 'godot' && (tab === 'script' || tab === 'blocks');
  function setWorkspace(ws) {
    if (current !== 'godot') ws = 'view';
    workspace = ws; const b = built.godot;
    if (b) { const v = ws === 'view'; P.view.style.display = v ? '' : 'none'; b.vtb.style.display = v ? '' : 'none'; b.ws.style.display = v ? 'none' : ''; b.wsSeg.set(ws); if (v) clear(wsBody); }
    env.renderBottom(); if (ws === 'view') requestAnimationFrame(() => vp.resize());
  }

  /* ---------- Keys ---------- */
  function playKey(e) {
    const s = scheme(), mod = e.ctrlKey || e.metaKey, k = e.key;
    const go = (fn) => { e.preventDefault?.(); fn(); return true; };
    if (s === 'unity' && mod && e.code === 'KeyP') return go(() => (e.shiftKey ? env.togglePause() : e.altKey ? env.step() : env.togglePlay()));
    if (s === 'unreal' && e.altKey && !mod && e.code === 'KeyP') return go(() => env.togglePlay());
    if (s === 'unreal' && k === 'Pause') return go(() => env.togglePause());
    if (s === 'godot' && k === 'F6') return go(() => env.togglePlay());
    if (s === 'godot' && k === 'F7') return go(() => env.togglePause());
    if (s === 'godot' && k === 'F8') return go(() => env.stop());
    return false;
  }
  function key(e) {
    if (playKey(e)) return true;
    const s = scheme(); if (s === 'enterprise' || env.isPlaying() || E.tool) return false;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, alt = e.altKey, plain = !mod && !alt && !e.shiftKey;
    const done = () => { e.preventDefault(); return true; };
    if (plain && k === 'q') { setTool(s === 'unity' ? 'hand' : 'select'); return done(); }
    if (s === 'unreal') {
      if (plain && e.key === ' ' && !E.timeline?.active) { const o = ['translate', 'rotate', 'scale']; const m = vp.navTool ? 'scale' : T.modeSeg.get(); E.setMode(o[(o.indexOf(m) + 1) % 3]); return done(); }
      if (mod && !alt && k === 'w' && E.selectedId) { E.duplicate(E.topSelected()); return done(); }
      if (plain && e.key === 'End' && E.selectedId) { for (const id of E.selectedIds) E.dropToGround(id); return done(); }
      if (plain && k === 'h' && E.selectedId) { const ids = E.selectedIds; E.edit('Hide', () => { for (const id of ids) { const r = E.rec(id); if (r) r.visible = false; } }); E.select(null); return done(); }
      if (mod && !alt && k === 'h') { E.edit('Show all', () => { for (const r of E.doc?.objects || []) if (r.visible === false) r.visible = true; }); return done(); }
      if (mod && !alt && e.code === 'Space') { toggleBottom('assets'); if (sliding.unreal) env.assets.focusSearch(); return done(); }
      if (alt && !mod) { const v = { g: 'perspective', h: 'front', j: 'top', k: 'left' }[k]; if (v) { vp.view(v); return done(); } }
    }
    if (s === 'godot') {
      if (plain && k === 't') { E.setLocal(!E.localSpace); return done(); }
      if (plain && k === 'y') { E.setSnap(!vp.snap); return done(); }
      if (mod && !alt && !e.shiftKey && k === 'a') { const a = P.leftAdd.isConnected ? P.leftAdd : P.view; dropdown(a, E.addMenu(), { minWidth: 220 }); return done(); }
      if (mod && !alt && /^F[234]$/.test(e.key) && current === 'godot') { setWorkspace({ F2: 'view', F3: 'script', F4: 'blocks' }[e.key]); return done(); }
      if (/^Numpad[1357]$/.test(e.code)) { const n = e.code.slice(6); vp.view(n === '1' ? (mod ? 'back' : 'front') : n === '3' ? (mod ? 'left' : 'right') : n === '7' ? 'top' : 'perspective'); return done(); }
    }
    return false;
  }

  /* ---------- Choosing ---------- */
  function layoutMenu() {
    const phone = device.phone || device.short;
    return [{ header: 'Editor layout' },
      ...LAYOUT_IDS.map((id) => ({ label: LAYOUTS[id].label, checked: chosen === id, onClick: () => set(id) })),
      { label: 'Compare layouts…', icon: 'layout-dashboard', onClick: () => openPicker() },
      phone ? { header: 'On phones the panels stay in drawers' } : null,
      '-',
      { label: 'Camera controls', icon: 'mouse-pointer-2', subWidth: 220, submenu: () => [{ label: 'Same as the layout', checked: navSetting === 'match', onClick: () => setNavSetting('match') }, '-', ...Object.entries(NAV_SCHEMES).map(([k, n]) => ({ label: n.label, checked: navSetting === k, onClick: () => setNavSetting(k) }))] },
      { label: 'Use the layout’s colors', icon: 'palette', checked: colors, disabled: chosen === 'enterprise', hint: 'dark theme', onClick: () => { colors = !colors; settings.set('engine.layoutColors', colors); P.el.classList.toggle('lay-tint', current !== 'enterprise' && colors); } },
      { label: 'Camera and shortcut help', icon: 'keyboard', onClick: () => showHelp() },
      chosen === 'godot' ? '-' : null,
      ...(chosen === 'godot' ? [{ label: '3D workspace', icon: 'box', shortcut: 'Ctrl+F2', onClick: () => setWorkspace('view') }, { label: 'Script workspace', icon: 'code', shortcut: 'Ctrl+F3', onClick: () => setWorkspace('script') }, { label: 'Blocks workspace', icon: 'blocks', shortcut: 'Ctrl+F4', onClick: () => setWorkspace('blocks') }] : []),
      chosen === 'unreal' ? '-' : null,
      ...(chosen === 'unreal' ? [{ label: 'Content Drawer', icon: 'folder-open', shortcut: 'Ctrl+Space', onClick: () => toggleBottom('assets') }, { label: 'Output Log', icon: 'terminal', onClick: () => toggleBottom('console') }] : []),
      chosen !== 'enterprise' ? '-' : null,
      chosen !== 'enterprise' ? { label: 'Reset panel sizes', icon: 'rotate-ccw', onClick: () => { delete sizes[current]; saveSizes(); apply(); } } : null,
    ].filter(Boolean);
  }
  function setNavSetting(v) { navSetting = v; settings.set('engine.nav', v); setNav(); }
  function mini(id) { return h('div.lay-mini', { 'aria-hidden': 'true' }, MINI[id].map(([x, y, w, hh, k]) => h('i', { class: k, style: { left: x + '%', top: y + '%', width: w + '%', height: hh + '%' } }))); }
  function openPicker() {
    let m = null;
    const cards = LAYOUT_IDS.map((id) => h('button', { type: 'button', class: 'lay-card' + (chosen === id ? ' on' : ''), onclick: () => { set(id); m?.close(); } },
      mini(id), h('div', h('b', LAYOUTS[id].label), h('p', LAYOUTS[id].blurb), h('p', NAV_SCHEMES[LAYOUTS[id].nav].hint))));
    m = modal({ title: 'Editor layout', icon: 'layout-dashboard', width: 760, body: h('div.stack', h('div.muted.small', 'Pick the layout that feels familiar. Your scenes, scripts and settings stay the same in every layout, and you can switch any time from View ▸ Layout.'), h('div.lay-pick', cards)), actions: [{ label: 'Close' }] });
  }
  function showHelp() {
    const s = scheme(); const n = NAV_SCHEMES[s];
    const rows = (list) => list.flatMap(([k, d]) => [h('kbd', k), h('span', d)]);
    modal({ title: `Camera and shortcuts: ${n.label}`, icon: 'keyboard', width: 560, body: h('div.stack', h('div.lay-keys', h('h4', 'Camera (mouse)'), ...rows(n.help), h('h4', 'Keys'), ...rows(KEYS[s]), h('h4', 'Touch screens'), ...rows([['One finger', 'Orbit'], ['Two fingers', 'Pan and zoom'], ['Tap', 'Select']]))), actions: [{ label: 'Close' }] });
  }
  function onShow() {
    if (banner?.isConnected || settings.get('engine.layoutChosen', false) || device.phone || device.short) return;
    banner = h('div.lay-banner', { role: 'region', 'aria-label': 'Editor layout' }, h('span', 'Used another game engine? Make the editor feel familiar:'),
      ...LAYOUT_IDS.map((id) => button({ label: LAYOUTS[id].label, size: 'sm', variant: id === chosen ? 'primary' : 'subtle', onClick: () => set(id) })),
      iconBtn('x', 'Not now (View ▸ Layout has it later)', () => { settings.set('engine.layoutChosen', true); banner.remove(); }, { size: 'sm' }));
    P.view.append(banner);
  }
  device.onChange(() => { if (effective() !== current) apply(); });

  return {
    get id() { return current; }, get chosen() { return chosen; }, set, apply, onShow,
    tabs, bottomOpen, openBottom, syncTab, toggleBottom, alert,
    get workspace() { return workspace; }, setWorkspace, wantsWorkspace, wsBody, wsTitle,
    key, playKey, syncPlay, syncTools, syncSnap, syncSpace, syncSpeed,
    menuItems: layoutMenu, openPicker, showHelp,
    commands: () => [
      ...LAYOUT_IDS.map((id) => ({ id: 'engine.layout.' + id, title: `Engine layout: ${LAYOUTS[id].label}`, icon: 'layout-dashboard', run: () => set(id) })),
      { id: 'engine.layout.pick', title: 'Compare Engine layouts…', icon: 'layout-dashboard', run: () => openPicker() },
      { id: 'engine.layout.help', title: 'Engine camera controls and shortcuts', icon: 'keyboard', run: () => showHelp() },
    ],
  };
}
