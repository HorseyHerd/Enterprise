// The pause menu every Enterprise Engine game gets (Esc, the Start / Options / + button, or the on-screen pause
// button): resume, restart, controls with a picture of the player's own controller, graphics and sound, and a
// step-by-step setup for controllers the browser doesn't know. It works with a controller, the keyboard, the mouse
// and touch. Games can turn it off (Controls ▸ Pause menu) and make their own.
import { controllerSVG, buttonLabel, keyName, listPads, PAD_BUTTONS, FAMILIES, confirmButton, backButton, glyphSVG } from './gamepad.js';
import { QUALITY, QUALITY_ORDER } from './gfx.js';

const CSS = `
.eg-menu { position: absolute; inset: 0; z-index: 20; display: grid; place-items: center; background: rgba(6,8,12,.58); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); font: 500 15px Inter, system-ui, sans-serif; color: #f2f4f8; pointer-events: auto; animation: eg-menu-in .16s ease-out; user-select: none; -webkit-user-select: none; }
@keyframes eg-menu-in { from { opacity: 0; } }
.eg-menu-card { width: min(540px, 94vw); max-height: min(88vh, 760px); overflow-y: auto; scrollbar-width: thin; background: rgba(22,25,32,.94); border: 1px solid rgba(255,255,255,.08); border-radius: 18px; box-shadow: 0 24px 80px rgba(0,0,0,.55); padding: 22px 22px 16px; box-sizing: border-box; }
.eg-menu h2 { margin: 0 0 4px; font-size: 24px; font-weight: 800; letter-spacing: -.01em; }
.eg-menu .eg-sub { margin: 0 0 14px; color: rgba(242,244,248,.6); font-size: 13.5px; }
.eg-mi { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 46px; box-sizing: border-box; padding: 8px 14px; margin: 3px 0; border: 2px solid transparent; border-radius: 12px; background: rgba(255,255,255,.045); color: inherit; font: inherit; text-align: left; cursor: pointer; touch-action: manipulation; }
.eg-mi:hover { background: rgba(255,255,255,.08); }
.eg-mi.focus { border-color: #4f86ff; background: rgba(79,134,255,.16); }
.eg-mi .eg-ml { flex: 1; min-width: 0; }
.eg-mi .eg-mv { color: #9fc0ff; font-weight: 700; display: flex; align-items: center; gap: 8px; white-space: nowrap; }
.eg-mi .eg-arrow { opacity: .55; font-weight: 700; }
.eg-mi.danger .eg-ml { color: #ff8a8a; }
.eg-mi input[type=range] { width: 150px; accent-color: #4f86ff; }
.eg-sw { width: 40px; height: 24px; border-radius: 12px; background: rgba(255,255,255,.18); position: relative; transition: background .15s; flex: none; }
.eg-sw::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: transform .15s; }
.eg-sw.on { background: #4f86ff; } .eg-sw.on::after { transform: translateX(16px); }
.eg-pic { display: grid; place-items: center; margin: 4px 0 8px; color: #e6e9ef; --eg-pad-body: #2a2f3a; --eg-glyph-bg: #14171e; --eg-accent: #4f86ff; }
.eg-pic svg { max-width: 100%; height: auto; }
.eg-binds { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 6px 12px; align-items: center; margin: 2px 0 12px; font-size: 14px; color: rgba(242,244,248,.85); --eg-glyph-bg: #14171e; }
.eg-binds .eg-g { display: flex; gap: 4px; align-items: center; justify-content: flex-end; color: #f2f4f8; }
.eg-cap { display: inline-block; min-width: 22px; padding: 2px 7px; border-radius: 6px; background: #f2f4f8; color: #14171e; font: 700 12px Inter, system-ui, sans-serif; text-align: center; box-shadow: 0 2px 0 rgba(0,0,0,.35); }
@media (max-width: 520px) { .eg-binds { grid-template-columns: auto 1fr; } }
@media (max-height: 520px) { .eg-pic svg { max-height: 120px; width: auto; } .eg-menu-card { padding: 16px 18px 12px; } .eg-menu h2 { font-size: 20px; } .eg-mi { min-height: 40px; padding: 6px 12px; } }
.eg-foot { display: flex; gap: 16px; justify-content: flex-end; flex-wrap: wrap; margin-top: 12px; font-size: 13px; color: rgba(242,244,248,.6); --eg-glyph-bg: #14171e; }
.eg-foot span { display: inline-flex; align-items: center; gap: 6px; }
.eg-big { font-size: 19px; font-weight: 700; text-align: center; margin: 6px 0 2px; min-height: 52px; }
.eg-progress { height: 6px; border-radius: 3px; background: rgba(255,255,255,.1); overflow: hidden; margin: 10px 0 4px; } .eg-progress i { display: block; height: 100%; background: #4f86ff; transition: width .2s; }
.eg-fps { position: absolute; top: 8px; left: 50%; transform: translateX(-50%); z-index: 6; font: 700 12px ui-monospace, monospace; color: #fff; background: rgba(0,0,0,.45); padding: 2px 8px; border-radius: 6px; pointer-events: none; }
`;

const SYMBOLS = [{ value: 'auto', label: 'Automatic' }, { value: 'xbox', label: 'Xbox (A B X Y)' }, { value: 'playstation', label: 'PlayStation (✕ ○ □ △)' }, { value: 'nintendo', label: 'Nintendo (B A Y X)' }];
// The setup steps for a controller the browser doesn't know: press each button in turn, then move each stick.
const STEPS = [
  ['a', 'Press the BOTTOM button of the four on the right'], ['b', 'Press the RIGHT button of the four'], ['x', 'Press the LEFT button of the four'], ['y', 'Press the TOP button of the four'],
  ['lb', 'Press the left shoulder button (top left, at the front)'], ['rb', 'Press the right shoulder button'], ['lt', 'Squeeze the left trigger (behind the left shoulder)'], ['rt', 'Squeeze the right trigger'],
  ['select', 'Press the small button left of the middle'], ['start', 'Press the small button right of the middle'], ['ls', 'Press the left stick down until it clicks'], ['rs', 'Press the right stick down until it clicks'],
  ['up', 'Press UP on the cross-shaped pad (d-pad)'], ['down', 'Press DOWN on the d-pad'], ['left', 'Press LEFT on the d-pad'], ['right', 'Press RIGHT on the d-pad'],
  ['lx', 'Push the left stick all the way RIGHT'], ['ly', 'Push the left stick all the way DOWN'], ['rx', 'Push the right stick all the way RIGHT'], ['ry', 'Push the right stick all the way DOWN'],
];

export function setupMenu(g) {
  if (!document.getElementById('eg-menu-style')) { const st = document.createElement('style'); st.id = 'eg-menu-style'; st.textContent = CSS; document.head.append(st); }
  const enabled = g.settings.controls?.pauseMenu !== false;
  let root = null, card = null, page = 'main', focus = 0, items = [], wasPaused = false, wizard = null, fpsEl = null, fpsAcc = { t: 0, n: 0 };
  const P = g.prefs; const input = g.input;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const glyph = (what) => {
    const gl = input.glyph(what); const s = el('span', 'eg-g');
    if (gl.svg) s.innerHTML = gl.svg; else s.append(el('span', 'eg-cap', gl.text)); // svg: made here from fixed shapes, no game text in it
    return s;
  };

  function open(p = 'main') {
    if (root) { page = p; focus = 0; render(); return; }
    wasPaused = g.paused; g.paused = true; input._block(true); input.unlockPointer();
    root = el('div', 'eg-menu'); root.addEventListener('pointerdown', (e) => { e.stopPropagation(); if (e.target === root) close(); });
    for (const t of ['click', 'pointermove', 'pointerup', 'wheel']) root.addEventListener(t, (e) => e.stopPropagation());
    card = el('div', 'eg-menu-card'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); root.append(card);
    g.root.append(root); page = p; focus = 0; render(); g.audio.sfx?.('click', { volume: 0.4 });
    g.touchUI?.hide(true);
  }
  function close() {
    if (!root) return; root.remove(); root = null; card = null; wizard = null; input._block(false);
    g.paused = wasPaused; g._last = performance.now(); g.touchUI?.hide(false); g.canvas.focus();
  }

  /* ---- building pages ---- */
  const btn = (label, run, o = {}) => ({ kind: 'button', label, run, ...o });
  const choice = (label, options, get, set) => ({ kind: 'choice', label, options, get, set });
  const toggle = (label, get, set) => ({ kind: 'toggle', label, get, set });
  const slider = (label, min, max, step, get, set, fmt) => ({ kind: 'slider', label, min, max, step, get, set, fmt });
  const save = () => g.savePrefs();

  function render() {
    if (!card) return; card.replaceChildren(); items = [];
    const head = (title, sub) => { card.append(el('h2', null, title)); if (sub) card.append(el('p', 'eg-sub', sub)); };
    const list = [];
    if (page === 'main') {
      head(g.data.scene?.name || 'Paused', 'Paused');
      list.push(btn('Resume', close), btn('Start again', () => { close(); g.restart(); }), btn('Controls', () => go('controls')), btn('Graphics and sound', () => go('graphics')));
      if (g.host) list.push(btn('Stop testing', () => { close(); g.host.send({ type: 'stop' }); }, { danger: true }));
    } else if (page === 'controls') {
      const dev = input.pads.length ? 'controller' : input.device;
      head('Controls', dev === 'controller' ? `${input.pads[0]?.name || 'Controller'} · ${FAMILIES[input.family]?.label || 'Controller'} buttons` : dev === 'touch' ? 'On-screen controls' : 'Keyboard and mouse');
      const acts = g.usedActions();
      if (dev === 'controller') {
        const bound = {}; for (const a of acts) for (const b of a.pad || []) bound[b] = true;
        const pic = el('div', 'eg-pic'); pic.innerHTML = controllerSVG(input.family, { bound, letters: input.letters, width: 340 }); card.append(pic);
      }
      const binds = el('div', 'eg-binds');
      const moveRow = el('span', 'eg-g'); moveRow.append(dev === 'controller' ? glyph('ls') : el('span', 'eg-cap', dev === 'touch' ? (g.settings.controls?.touchStyle === 'dpad' ? 'Arrows' : 'Joystick') : 'W A S D'));
      if (acts.some((a) => a.move)) binds.append(moveRow, el('span', null, acts.find((a) => a.move).label));
      if (dev === 'touch') { // what is on the screen: the buttons by their own names, dragging to look, the pause button
        const shown = [...document.querySelectorAll('.eg-touch .eg-tbtn')].map((b) => b.textContent);
        if (shown.length) { const caps = el('span', 'eg-g'); caps.style.flexWrap = 'wrap'; for (const t of shown) caps.append(el('span', 'eg-cap', t)); binds.append(caps, el('span', null, 'Buttons on the right')); }
        if (g.camCtl || acts.some((a) => a.id === 'turnLeft')) { const s1 = el('span', 'eg-g'); s1.append(el('span', 'eg-cap', 'Drag')); binds.append(s1, el('span', null, 'Look around')); }
        if (g.menu?.enabled) { const s2 = el('span', 'eg-g'); s2.append(el('span', 'eg-cap', '❚❚')); binds.append(s2, el('span', null, 'Pause (top right)')); }
      }
      for (const a of dev === 'touch' ? [] : acts) {
        if (a.move) continue;
        const gl = el('span', 'eg-g');
        if (dev === 'controller') for (const b of (a.pad || []).slice(0, 2)) { const s = el('span'); s.innerHTML = glyphSVG(input.family, b, { letters: input.letters, size: 24 }); gl.append(s); }
        else if (dev === 'touch') gl.append(el('span', 'eg-cap', a.label));
        else for (const k of (a.keys || []).slice(0, 2)) gl.append(el('span', 'eg-cap', keyName(k)));
        if (!gl.childNodes.length) continue;
        binds.append(gl, el('span', null, a.label));
      }
      if (binds.childNodes.length) card.append(binds);
      if (input.pads.length || P.symbols !== 'auto') list.push(choice('Button symbols', SYMBOLS, () => P.symbols || 'auto', (v) => { P.symbols = v; save(); }));
      if (input.family === 'nintendo') list.push(choice('Nintendo buttons', [{ value: 'position', label: 'By position (A on the right)' }, { value: 'letters', label: 'By letter (A does A)' }], () => P.nintendo || 'position', (v) => { P.nintendo = v; save(); }));
      list.push(slider('Look speed', 0.3, 3, 0.1, () => P.lookSpeed ?? 1, (v) => { P.lookSpeed = v; save(); }, (v) => v.toFixed(1) + '×'));
      list.push(toggle('Invert looking up and down', () => !!P.invertY, (v) => { P.invertY = v; save(); }));
      list.push(toggle('Vibration', () => P.vibration !== false, (v) => { P.vibration = v; save(); if (v) input.rumble(0.5, 0.2); }));
      if (g.touchUI) {
        list.push(choice('On-screen controls', [{ value: 'auto', label: 'Automatic' }, { value: 'on', label: 'Always' }, { value: 'off', label: 'Off' }], () => P.touch || 'auto', (v) => { P.touch = v; save(); g.touchUI.applyPref(); }));
        list.push(btn('Move and resize on-screen controls', () => { close(); g.touchUI.editLayout(); }));
      }
      if (input.pads.length) list.push(btn('Set up a controller', () => startWizard()));
      const id = input.pads[0] && input.pad.raw?.id;
      if (id && (P.remaps?.[id] || P.families?.[id])) list.push(btn('Forget this controller’s setup', () => { delete P.remaps[id]; delete P.families?.[id]; save(); render(); }));
      list.push(btn('Back', () => go('main')));
    } else if (page === 'graphics') {
      head('Graphics and sound');
      list.push(choice('Graphics quality', [{ value: 'auto', label: 'Automatic' }, ...QUALITY_ORDER.map((k) => ({ value: k, label: QUALITY[k].label }))], () => P.quality || 'auto', (v) => { P.quality = v === 'auto' ? null : v; save(); g.setQuality(v); }));
      list.push(slider('Volume', 0, 1, 0.05, () => g.audio.volume ?? 1, (v) => { g.audio.volume = v; P.volume = v; save(); }, (v) => Math.round(v * 100) + '%'));
      list.push(toggle('Show frames per second', () => !!P.showFps, (v) => { P.showFps = v; save(); showFps(v); }));
      list.push(btn('Back', () => go('main')));
    } else if (page === 'wizard') return renderWizard();
    const wrap = el('div', 'eg-menu-list'); wrap.setAttribute('role', 'menu');
    list.forEach((it, i) => { const row = makeRow(it, i); wrap.append(row); items.push({ ...it, row }); });
    card.append(wrap, footer()); card.scrollTop = 0; setFocus(Math.min(focus, items.length - 1), focus > 0);
  }
  function makeRow(it, i) {
    const row = el('button', 'eg-mi' + (it.danger ? ' danger' : '')); row.type = 'button'; row.setAttribute('role', 'menuitem');
    const label = el('span', 'eg-ml', it.label); row.append(label);
    row.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') setFocus(i); });
    if (it.kind === 'choice') { const v = el('span', 'eg-mv'); row.append(v); it.show = () => { v.textContent = ''; v.append(el('span', 'eg-arrow', '‹'), document.createTextNode((it.options.find((o) => o.value === it.get()) || it.options[0]).label), el('span', 'eg-arrow', '›')); }; it.show(); row.onclick = () => { setFocus(i); step(it, 1); }; }
    else if (it.kind === 'toggle') { const sw = el('span', 'eg-sw'); row.append(sw); it.show = () => sw.classList.toggle('on', !!it.get()); it.show(); row.onclick = () => { setFocus(i); it.set(!it.get()); it.show(); }; }
    else if (it.kind === 'slider') {
      const v = el('span', 'eg-mv'); const r = el('input'); r.type = 'range'; r.min = it.min; r.max = it.max; r.step = it.step; r.tabIndex = -1;
      const out = el('span'); v.append(r, out); row.append(v);
      it.show = () => { r.value = it.get(); out.textContent = it.fmt ? it.fmt(+r.value) : r.value; }; it.show();
      r.addEventListener('input', () => { it.set(+r.value); it.show(); }); row.onclick = (e) => { if (e.target !== r) setFocus(i); };
    } else row.onclick = () => { setFocus(i); it.run(); };
    return row;
  }
  function footer() {
    const f = el('div', 'eg-foot');
    if (input.device === 'controller' && input.pads.length) {
      const fam = input.family, lt = input.letters; const ok = el('span'), back = el('span');
      ok.innerHTML = glyphSVG(fam, confirmButton(fam, lt), { letters: lt, size: 22 }); ok.append(' Choose');
      back.innerHTML = glyphSVG(fam, backButton(fam, lt), { letters: lt, size: 22 }); back.append(' Back');
      f.append(ok, back);
    } else if (input.device !== 'touch') { const a = el('span'); a.append(el('span', 'eg-cap', 'Enter'), ' Choose'); const b = el('span'); b.append(el('span', 'eg-cap', 'Esc'), ' Back'); f.append(a, b); }
    return f;
  }
  const go = (p) => { page = p; focus = 0; render(); };
  function setFocus(i, scroll = true) { focus = Math.max(0, Math.min(items.length - 1, i)); items.forEach((it, j) => it.row.classList.toggle('focus', j === focus)); if (scroll) items[focus]?.row.scrollIntoView?.({ block: 'nearest' }); }
  function step(it, d) {
    if (it.kind === 'choice') { const i = it.options.findIndex((o) => o.value === it.get()); it.set(it.options[(i + d + it.options.length) % it.options.length].value); it.show(); if (/symbols|Nintendo/.test(it.label)) render(); }
    else if (it.kind === 'slider') { it.set(+Math.max(it.min, Math.min(it.max, it.get() + d * it.step)).toFixed(3)); it.show(); }
    else if (it.kind === 'toggle') { it.set(!it.get()); it.show(); }
  }

  /* ---- controller setup ---- */
  function startWizard() {
    const gp = input.pad.raw; if (!gp) return;
    wizard = { id: gp.id, index: gp.index, step: 0, fix: { buttons: {}, axes: {}, dpad: {}, axisButtons: {} }, rest: null, wait: true, used: new Set() };
    page = 'wizard'; render();
  }
  const rawPad = () => listPads().find((p) => p.index === wizard.index);
  const snap = (gp) => ({ b: [...gp.buttons].map((b) => (typeof b === 'object' ? Math.max(b.value || 0, b.pressed ? 1 : 0) : +b || 0)), a: [...gp.axes].map((v) => +v || 0) });
  function renderWizard() {
    const w = wizard; const [key, text] = STEPS[w.step] || [];
    card.append(el('h2', null, 'Set up a controller'), el('p', 'eg-sub', `Step ${w.step + 1} of ${STEPS.length} · press a button you already set to skip one`));
    const pic = el('div', 'eg-pic'); const target = ['lx', 'ly'].includes(key) ? 'ls' : ['rx', 'ry'].includes(key) ? 'rs' : key;
    pic.innerHTML = controllerSVG('generic', { pressed: { [target]: 1 }, width: 300 }); card.append(pic, el('div', 'eg-big', text));
    const bar = el('div', 'eg-progress'); const fill = el('i'); fill.style.width = (100 * w.step / STEPS.length) + '%'; bar.append(fill); card.append(bar);
    const wrap = el('div', 'eg-menu-list'); items = [];
    [btn('Skip this one', () => nextStep()), btn('Cancel', () => { wizard = null; go('controls'); })].forEach((it, i) => { const row = makeRow(it, i); wrap.append(row); items.push({ ...it, row }); });
    card.append(wrap); setFocus(focus);
  }
  function nextStep() { wizard.step++; wizard.wait = true; if (wizard.step >= STEPS.length) return finishWizard(); render(); }
  function finishWizard() {
    const w = wizard; const fix = w.fix;
    if (!Object.keys(fix.axes).length) delete fix.axes; if (!Object.keys(fix.dpad).length) delete fix.dpad; if (!Object.keys(fix.axisButtons).length) delete fix.axisButtons;
    page = 'wizard-done'; card.replaceChildren(); items = [];
    card.append(el('h2', null, 'Which symbols are on it?'), el('p', 'eg-sub', 'So hints show the buttons as they look on this controller.'));
    const wrap = el('div', 'eg-menu-list');
    [['xbox', 'Letters: A at the bottom'], ['playstation', 'Shapes: ✕ ○ □ △'], ['nintendo', 'Letters: B at the bottom, A on the right'], ['generic', 'Something else']].forEach(([fam, label], i) => {
      const it = btn(label, () => { P.remaps ||= {}; P.remaps[w.id] = { ...fix, family: fam }; save(); wizard = null; go('controls'); g.ui.message('Controller set up', 1.4); });
      const row = makeRow(it, i); wrap.append(row); items.push({ ...it, row });
    });
    card.append(wrap); setFocus(0);
  }
  function tickWizard() {
    const w = wizard; const gp = rawPad(); if (!gp || page !== 'wizard') return;
    const s = snap(gp); const [key] = STEPS[w.step] || [];
    // The resting position, taken once no button is held: sticks centred, triggers out, a hat switch at its rest value.
    if (!w.rest) { if (s.b.every((v) => v < 0.3)) w.rest = s; return; }
    const R = w.rest;
    const hat = (i) => Math.abs(R.a[i] ?? 0) > 1.05; // a hat switch rests above 1, and its directions are close together
    const atRest = s.b.every((v, i) => v < 0.3 || (R.b[i] ?? 0) > 0.3) && s.a.every((v, i) => Math.abs(v - (R.a[i] ?? 0)) < (hat(i) ? 0.1 : 0.35));
    if (w.wait) { if (atRest) w.wait = false; return; } // let go of the last one first
    const bi = s.b.findIndex((v, i) => v > 0.6 && (R.b[i] ?? 0) < 0.3);
    const ai = s.a.findIndex((v, i) => Math.abs(v - (R.a[i] ?? 0)) > (hat(i) ? 0.2 : 0.6));
    if (bi >= 0 && w.used.has('b' + bi)) return nextStep(); // a button already set: skip this step
    if (['lx', 'ly', 'rx', 'ry'].includes(key)) { if (ai >= 0 && !w.used.has('a' + ai)) { w.fix.axes[key] = { i: ai, s: Math.sign(s.a[ai] - R.a[ai]) || 1 }; w.used.add('a' + ai); nextStep(); } return; }
    if (bi >= 0) { if (['up', 'down', 'left', 'right'].includes(key)) w.fix.dpad[key] = { button: bi }; else w.fix.buttons[key] = bi; w.used.add('b' + bi); return nextStep(); }
    if (ai >= 0) {
      if (['up', 'down', 'left', 'right'].includes(key)) w.fix.dpad[key] = { axis: ai, value: +s.a[ai].toFixed(3) };
      else if (key === 'lt' || key === 'rt') { w.fix.axisButtons[key] = { i: ai, rest: R.a[ai], full: s.a[ai] }; w.used.add('a' + ai); }
      else return;
      nextStep();
    }
  }

  function showFps(on) {
    if (on && !fpsEl) { fpsEl = el('div', 'eg-fps', '…'); g.root.append(fpsEl); } else if (!on && fpsEl) { fpsEl.remove(); fpsEl = null; }
  }
  if (P.showFps) showFps(true);

  /** Runs every frame. Returns true while the menu is open (the game is paused and gets no input). */
  function tick(dt) {
    if (fpsEl) { fpsAcc.t += dt; fpsAcc.n++; if (fpsAcc.t >= 0.5) { fpsEl.textContent = Math.round(fpsAcc.n / fpsAcc.t) + ' fps'; fpsAcc.t = 0; fpsAcc.n = 0; } }
    if (!enabled) return false;
    const nav = input.nav();
    if (!root) { if (input.pressed('menu') && !g.ended && !g.endPanel) open(); return !!root; }
    if (page === 'wizard') { tickWizard(); if (nav.esc) { wizard = null; go('controls'); } return true; }
    if (nav.up) setFocus(focus - 1); if (nav.down) setFocus(focus + 1);
    const it = items[focus];
    if (it && (nav.left || nav.right) && it.kind !== 'button') step(it, nav.left ? -1 : 1);
    if (nav.ok && it) { if (it.kind === 'button') it.run(); else step(it, 1); }
    else if (nav.back || nav.esc) { if (page === 'main') close(); else if (page !== 'wizard-done') go(page === 'controls' || page === 'graphics' ? 'main' : 'controls'); }
    else if (nav.start && page === 'main') close();
    return !!root;
  }
  return { open: (p) => enabled && open(p), close, tick, get isOpen() { return !!root; }, enabled, showFps };
}
