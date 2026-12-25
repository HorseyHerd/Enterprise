// Enterprise Engine's Controls panel: see a game's controls as they will look on an Xbox, PlayStation or Nintendo
// controller (or a keyboard), change which keys and buttons do what, add the game's own actions, and try a
// controller live. Buttons are chosen by where they sit, so one choice works on every brand of controller.
import { h, clear, injectCSS } from '../../core/dom.js';
import { button, select, toggle, field, modal, toast, ask, confirmDialog } from '../../core/ui.js';
import { resolveActions, actionsInUse, controllerSVG, glyphSVG, keyName, buttonLabel, FAMILIES, BUTTON_PLACES, listPads, readPad, rumble, normKey, actionId, DEFAULT_ACTIONS } from './gamepad.js';

const CSS = `
.en-ctl-preview { display: flex; flex-direction: column; gap: 8px; }
.en-ctl-tabs { display: grid; grid-template-columns: repeat(auto-fit, minmax(62px, 1fr)); gap: 4px; }
.en-ctl-tabs button { min-width: 0; padding: 5px 2px; border-radius: 7px; border: 1px solid var(--border); background: var(--bg-2); color: var(--text-2); font: 600 11px var(--font, inherit); cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.en-ctl-tabs button.on { background: var(--accent); border-color: var(--accent); color: #fff; }
.en-ctl-pic { display: grid; place-items: center; color: var(--text); --eg-pad-body: var(--bg-3, #2a2f3a); --eg-glyph-bg: var(--bg-1, #14171e); --eg-accent: var(--accent, #4f86ff); }
.en-ctl-pic svg { max-width: 100%; height: auto; }
.en-ctl-list { display: grid; grid-template-columns: auto 1fr; gap: 5px 10px; align-items: center; font-size: 12.5px; color: var(--text-2); --eg-glyph-bg: var(--bg-1, #14171e); }
.en-ctl-list .en-g { display: flex; gap: 3px; align-items: center; justify-content: flex-end; color: var(--text); }
.en-cap { display: inline-block; min-width: 18px; padding: 1px 6px; border-radius: 5px; background: var(--text); color: var(--bg-1, #14171e); font: 700 11px var(--font, inherit); text-align: center; }
.en-ctl-table { display: grid; grid-template-columns: minmax(110px, 1fr) minmax(140px, 1fr) minmax(220px, 1.6fr) auto auto; gap: 6px 8px; align-items: center; }
.en-ctl-table select { max-width: 100%; }
@media (max-width: 700px) { .en-ctl-table { grid-template-columns: 1fr 1fr; } .en-ctl-table .en-th { display: none; } .en-ctl-table > .en-name { grid-column: 1 / -1; font-weight: 600; margin-top: 6px; } }
.en-ctl-table .en-th { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-3); }
.en-ctl-keys { display: flex; gap: 4px; flex-wrap: wrap; }
.en-keybtn { min-width: 44px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg-2); color: var(--text); font: 600 12px var(--font, inherit); cursor: pointer; }
.en-keybtn.wait { border-color: var(--accent); color: var(--accent); animation: en-blink 1s infinite; }
.en-keybtn.empty { color: var(--text-3); border-style: dashed; }
@keyframes en-blink { 50% { opacity: .55; } }
.en-ctl-pads { display: flex; gap: 4px; flex-direction: column; }
.en-ctl-pads .row { gap: 4px; flex-wrap: nowrap; } .en-ctl-pads select { min-width: 0; flex: 1; }
.en-ctl-live { display: grid; gap: 12px; }
.en-ctl-live .en-pad { border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: grid; gap: 8px; }
.en-ctl-sticks { display: flex; gap: 18px; justify-content: center; }
.en-stickview { width: 64px; height: 64px; border-radius: 50%; border: 2px solid color-mix(in srgb, var(--text) 28%, transparent); position: relative; margin: 2px auto 6px; }
.en-ctl-sticks > div { align-items: center; text-align: center; }
.en-stickview i { position: absolute; width: 14px; height: 14px; border-radius: 50%; background: var(--accent); left: 50%; top: 50%; margin: -7px 0 0 -7px; }
.en-trig { width: 90px; height: 8px; border-radius: 4px; background: var(--bg-3, #333); overflow: hidden; } .en-trig i { display: block; height: 100%; background: var(--accent); width: 0; }
`;
const FAMS = [['keyboard', 'Keyboard'], ['xbox', 'Xbox'], ['playstation', 'PlayStation'], ['nintendo', 'Nintendo']];
const CHOOSABLE = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right'];
const padOption = (b) => { // the names first ("A / ✕ / B"), then where the button sits, so a cut-off label still says the most
  const names = ['xbox', 'playstation', 'nintendo'].map((f) => buttonLabel(f, b)).filter((x, i, a) => a.indexOf(x) === i).join(' / ');
  return names === BUTTON_PLACES[b] ? names : `${names} — ${BUTTON_PLACES[b]}`;
};
const capEl = (t) => h('span.en-cap', t);
const svgEl = (markup, tag = 'span') => { const s = document.createElement(tag); s.innerHTML = markup; return s; }; // markup made here from fixed shapes; text in it is escaped

/** The Controls section of the scene settings. */
export function controlsSection(doc, { sec, set, previewFamily = 'xbox', onPreview }) {
  injectCSS('engine-controls', CSS);
  const c = doc.settings.controls || {};
  const setControls = (patch, label = 'Controls') => { const next = { ...(doc.settings.controls || {}), ...patch }; for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]; set({ controls: Object.keys(next).length ? next : undefined }, label); };
  const preview = h('div.en-ctl-preview');
  let fam = previewFamily;
  const draw = () => {
    clear(preview);
    const tabs = h('div.en-ctl-tabs', FAMS.map(([k, l]) => h('button', { type: 'button', class: k === fam ? 'on' : '', onclick: () => { fam = k; onPreview?.(k); draw(); } }, l)));
    const acts = actionsInUse(doc, resolveActions(c), { pauseMenu: c.pauseMenu !== false });
    preview.append(tabs);
    if (!acts.length) { preview.append(h('div.small.muted', 'Add a Player, Top-down mover or Car behavior (or your own actions) and their controls show here.')); return; }
    const letters = fam === 'nintendo' && c.nintendo === 'letters';
    if (fam !== 'keyboard') { const bound = {}; for (const a of acts) for (const b of a.pad || []) bound[b] = true; preview.append(h('div.en-ctl-pic', svgEl(controllerSVG(fam, { bound, letters, width: 260 }), 'div'))); }
    const list = h('div.en-ctl-list');
    for (const a of acts) {
      const g = h('span.en-g');
      if (a.move) g.append(fam === 'keyboard' ? capEl('W A S D') : svgEl(glyphSVG(fam, 'ls', { size: 20 })));
      else if (fam === 'keyboard') for (const k of (a.keys || []).slice(0, 2)) g.append(capEl(keyName(k)));
      else for (const b of (a.pad || []).slice(0, 2)) g.append(svgEl(glyphSVG(fam, b, { size: 20, letters })));
      if (!g.childNodes.length) g.append(h('span.small.muted', 'none'));
      list.append(g, h('span', a.label));
    }
    preview.append(list);
  };
  draw();
  return sec('Controls', preview,
    h('div.row', button({ icon: 'gamepad-2', label: 'Edit controls…', size: 'sm', onClick: () => openControlsEditor(doc, setControls) }), button({ icon: 'joystick', label: 'Test a controller…', size: 'sm', variant: 'ghost', onClick: () => openControllerTester() })),
    h('label.row.small', toggle({ value: c.pauseMenu !== false, onChange: (v) => setControls({ pauseMenu: v ? undefined : false }, 'Pause menu') }), 'Pause menu (Esc, or Start / Options / +)'),
    field('Nintendo buttons', select({ options: [{ value: 'position', label: 'By position, like Xbox' }, { value: 'letters', label: 'By letter: A is A' }], value: c.nintendo || 'position', title: 'Nintendo’s A button is on the right where Xbox has B. By position, the bottom button jumps on every controller. By letter, A jumps on Nintendo too.', onChange: (v) => setControls({ nintendo: v === 'letters' ? v : undefined }, 'Nintendo buttons') }), { inline: false }),
    h('label.row.small', toggle({ value: doc.settings.touchControls !== false, onChange: (v) => set({ touchControls: v ? undefined : false }, 'On-screen controls') }), 'On-screen controls on phones and tablets'),
    doc.settings.touchControls !== false ? field('Move with', select({ options: [{ value: 'stick', label: 'A joystick' }, { value: 'dpad', label: 'Arrow buttons' }], value: c.touchStyle || 'stick', onChange: (v) => setControls({ touchStyle: v === 'dpad' ? v : undefined }, 'On-screen controls') })) : null,
    h('div.small.muted', 'Controllers of every brand work: buttons are matched by where they sit, and each player sees their own controller’s symbols.'));
}

/** Change what each key and button does, and add the game's own actions (Use, Dash, Open the map…). */
export function openControlsEditor(doc, setControls) {
  injectCSS('engine-controls', CSS);
  const c = doc.settings.controls || {};
  // With the pause menu off the menu action has no keys; show (and keep) its own ones so turning the menu back on works.
  let rows = resolveActions({ ...c, pauseMenu: undefined }).filter((a) => !a.hidden).map((a) => ({ ...a, keys: [...(a.keys || [])], pad: [...(a.pad || [])] }));
  const table = h('div.en-ctl-table'); let waiting = null;
  const stopWaiting = () => { if (!waiting) return; removeEventListener('keydown', waiting.key, true); removeEventListener('mousedown', waiting.mouse, true); waiting.el.classList.remove('wait'); waiting.el.textContent = waiting.label; waiting = null; };
  const keyBtn = (row, i) => {
    const k = row.keys[i]; const label = k ? keyName(k) : 'add key';
    const el = h('button', { type: 'button', class: 'en-keybtn' + (k ? '' : ' empty'), title: 'Click, then press a key, or click it again with a mouse button. Backspace clears it.', oncontextmenu: (e) => e.preventDefault() }, label);
    el.onclick = (e) => {
      if (waiting?.el === el) return; // the click that chose a mouse button
      e.stopPropagation(); stopWaiting(); el.classList.add('wait'); el.textContent = 'press a key…';
      const done = (v) => { stopWaiting(); if (v === null) row.keys.splice(i, 1); else if (v) row.keys[i] = v; render(); };
      const key = (ev) => { ev.preventDefault(); ev.stopPropagation(); if (ev.key === 'Escape' && row.id !== 'menu') return done(undefined); if (ev.key === 'Backspace' || ev.key === 'Delete') return done(null); done(normKey(ev.key.length === 1 ? ev.key.toLowerCase() : ev.key)); };
      // A mouse button counts only when pressed on this key's own button; a click anywhere else just stops waiting.
      const mouse = (ev) => { if (ev.target !== el) return stopWaiting(); ev.preventDefault(); ev.stopPropagation(); done('mouse' + ev.button); };
      waiting = { el, key, mouse, label }; addEventListener('keydown', key, true); setTimeout(() => waiting?.mouse === mouse && addEventListener('mousedown', mouse, true), 0);
    };
    return el;
  };
  const padSel = (row, i) => select({ options: [{ value: '', label: i ? 'No second button' : 'No button' }, ...CHOOSABLE.map((b) => ({ value: b, label: padOption(b) }))], value: row.pad[i] || '', title: 'Buttons go by where they sit, so this works on every brand of controller', onChange: (v) => { if (v) row.pad[i] = v; else row.pad.splice(i, 1); render(); } });
  function render() {
    clear(table);
    table.append(h('div.en-th', 'Action'), h('div.en-th', 'Keys'), h('div.en-th', 'Controller'), h('div.en-th', { title: 'Show a button for it on phones and tablets' }, 'Phones'), h('div'));
    for (const row of rows) {
      const name = row.builtIn ? h('div.en-name', h('div', row.label), h('div.small.muted', 'built in'))
        : h('div.en-name', h('input.input', { value: row.label, maxLength: 40, 'aria-label': 'Action name', oninput: (e) => { row.label = e.target.value; } }));
      const keys = h('div.en-ctl-keys', row.keys.map((_, i) => keyBtn(row, i)), row.keys.length < 2 ? keyBtn(row, row.keys.length) : null);
      const second = row.pad.length > 1 ? padSel(row, 1) : row.pad.length ? button({ icon: 'plus', size: 'sm', variant: 'ghost', title: 'Add a second button', onClick: () => { row.pad.push(row.pad[0] === 'a' ? 'up' : 'a'); render(); } }) : null;
      const pads = h('div.en-ctl-pads', h('div.row', padSel(row, 0), row.pad.length === 1 ? second : null), row.pad.length > 1 ? second : null);
      const touch = row.id === 'menu' ? h('span.small.muted', 'pause button')
        : select({ options: row.builtIn ? [{ value: 'auto', label: 'When used' }, { value: 'show', label: 'Always' }, { value: 'hide', label: 'Never' }] : [{ value: 'show', label: 'Show' }, { value: 'hide', label: 'Hide' }], value: row.touch == null ? (row.builtIn ? 'auto' : 'show') : row.touch ? 'show' : 'hide', title: 'A button for it on phones and tablets. When used: if the game needs it (Jump with a Player behavior, for example).', onChange: (v) => { row.touch = v === 'auto' ? null : v === 'show'; } });
      const del = row.builtIn ? h('span') : button({ icon: 'trash-2', size: 'sm', variant: 'ghost', title: 'Remove this action', onClick: () => { rows = rows.filter((r) => r !== row); render(); } });
      table.append(name, keys, pads, touch, del);
    }
  }
  render();
  const add = async () => {
    const label = await ask({ title: 'A new action', label: 'What does it do? (for example Use, Dash or Open the map)', placeholder: 'Use' });
    if (!label?.trim()) return; let id = actionId(label.trim()); while (rows.some((r) => r.id === id)) id += '2';
    rows.push({ id, label: label.trim().slice(0, 40), keys: [], pad: [], builtIn: false, touch: true }); render();
  };
  const save = () => {
    stopWaiting();
    const defaults = Object.fromEntries(DEFAULT_ACTIONS.map((d) => [d.id, d]));
    const same = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
    const out = [];
    for (const r of rows) {
      const d = defaults[r.id]; const o = { id: r.id };
      if (!d || r.label !== d.label) o.label = r.label.trim() || d?.label || 'Action';
      if (!d || !same(r.keys, d.keys)) o.keys = r.keys;
      if (!d || !same(r.pad, d.pad)) o.pad = r.pad;
      if (d ? r.touch != null : r.touch === false) o.touch = r.touch;
      if (Object.keys(o).length > 1) out.push(o);
    }
    setControls({ actions: out.length ? out : undefined }, 'Edit controls'); toast('Controls saved');
  };
  const m = modal({
    title: 'Controls', icon: 'gamepad-2', width: 860, onClose: stopWaiting,
    body: h('div.stack', h('div.small.muted', 'Choose controller buttons by where they sit: the bottom button is A on Xbox, ✕ on PlayStation and B on Nintendo, so one choice works on all of them. Scripts can ask for an action by name: input.action("jump").'), table,
      h('div.row', button({ icon: 'plus', label: 'Add an action', size: 'sm', onClick: add }), h('span', { style: 'flex:1' }), button({ icon: 'rotate-ccw', label: 'Back to the usual controls', size: 'sm', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Back to the usual controls?', message: 'Your own actions are removed too.', okLabel: 'Reset' })) { rows = resolveActions({}).filter((a) => !a.hidden).map((a) => ({ ...a, keys: [...a.keys], pad: [...a.pad] })); render(); } } }))),
    actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: save }],
  });
  return m;
}

/** Shows each connected controller live: what kind it is, the buttons being pressed, the sticks, and a rumble test. */
export function openControllerTester() {
  injectCSS('engine-controls', CSS);
  const body = h('div.en-ctl-live'); let raf = 0; const views = new Map();
  const empty = h('div.stack', h('div', 'No controller yet.'), h('div.small.muted', 'Connect one with a cable or Bluetooth, then press any button on it: browsers only show a controller after a button is pressed.'));
  const tick = () => {
    const pads = listPads(); const seen = new Set();
    if (!pads.length && !empty.isConnected) { clear(body); views.clear(); body.append(empty); }
    if (pads.length && empty.isConnected) empty.remove();
    for (const gp of pads) {
      seen.add(gp.index); const p = readPad(gp, {}, {});
      let v = views.get(gp.index);
      if (!v || v.id !== gp.id) {
        const pic = h('div.en-ctl-pic'); const ls = h('div.en-stickview', h('i')), rs = h('div.en-stickview', h('i')); const lt = h('div.en-trig', h('i')), rt = h('div.en-trig', h('i'));
        const el = h('div.en-pad', h('div.row', h('b', p.name), h('span.small.muted', { style: 'flex:1' }, `${FAMILIES[p.family].label === 'Controller' ? 'Other controller' : FAMILIES[p.family].label + ' controller'}${p.mapped ? '' : ' · buttons not known: use Set up a controller in a game’s pause menu'}`),
          button({ icon: 'vibrate', label: 'Vibrate', size: 'sm', onClick: () => { if (!rumble(gp, 0.8, 0.5)) toast('This controller can’t vibrate in this browser'); } })),
          pic, h('div.en-ctl-sticks', h('div.stack.small', 'Left stick', ls, 'Left trigger', lt), h('div.stack.small', 'Right stick', rs, 'Right trigger', rt)));
        v = { id: gp.id, el, pic, ls, rs, lt, rt, sig: '' }; views.get(gp.index)?.el.remove(); views.set(gp.index, v); body.append(el);
      }
      const pressed = {}; for (const [k, val] of Object.entries(p.buttons)) if (val > 0.5) pressed[k] = 1;
      const sig = Object.keys(pressed).join();
      if (sig !== v.sig || !v.pic.firstChild) { v.sig = sig; v.pic.replaceChildren(svgEl(controllerSVG(p.family, { pressed, width: 300 }), 'div')); }
      v.ls.firstChild.style.transform = `translate(${p.lx * 25}px, ${p.ly * 25}px)`; v.rs.firstChild.style.transform = `translate(${p.rx * 25}px, ${p.ry * 25}px)`;
      v.lt.firstChild.style.width = (p.buttons.lt * 100) + '%'; v.rt.firstChild.style.width = (p.buttons.rt * 100) + '%';
    }
    for (const [i, v] of views) if (!seen.has(i)) { v.el.remove(); views.delete(i); }
    raf = requestAnimationFrame(tick);
  };
  body.append(empty); raf = requestAnimationFrame(tick);
  return modal({ title: 'Test a controller', icon: 'gamepad-2', width: 560, body, onClose: () => cancelAnimationFrame(raf), actions: [{ label: 'Done', primary: true }] });
}
