// Enterprise Engine input: the keyboard, the mouse, controllers of any brand and the on-screen controls, as one set
// of actions. A controller button presses the keys of the actions it belongs to, so every behavior and script that
// reads keys works with a controller, and input.pressed('jump') works whatever the player is holding.
import { PAD_BUTTONS, readPad, listPads, rumble as padRumble, resolveActions, padKeyMap, normKey, padButton, buttonLabel, keyName, confirmButton, backButton, glyphSVG } from './gamepad.js';

const curve = (v) => Math.sign(v) * Math.pow(Math.abs(v), 1.6); // fine aiming near the middle, full speed at the edge

/**
 * Creates the input for a game canvas. controls: the scene's control settings (actions, pauseMenu …).
 * prefs: the player's own choices (lookSpeed, invertY, vibration, symbols, nintendo, remaps, families), read live.
 */
export function createInput(el, { controls = {}, prefs = {} } = {}) {
  const held = new Set(), pressed = new Set(), released = new Set();
  const mouse = { x: 0, y: 0, dx: 0, dy: 0, left: false, right: false, middle: false, wheel: 0, clicked: false, locked: false, stick: false };
  // keys held by controllers and the on-screen controls (counted, so two of them can hold the same key)
  const vcount = new Map(); const stick = { x: 0, y: 0 };
  const vdown = (k) => { const n = vcount.get(k) || 0; vcount.set(k, n + 1); if (!n && !held.has(k)) pressed.add(k); };
  const vup = (k) => { const n = vcount.get(k) || 0; if (!n) return; if (n === 1) { vcount.delete(k); if (!held.has(k)) released.add(k); } else vcount.set(k, n - 1); };
  const isHeld = (k) => held.has(k) || vcount.has(k);
  let actions = [], byId = new Map(), padMap = {};
  const setControls = (c) => { actions = resolveActions(c || {}); byId = new Map(actions.map((a) => [a.id, a])); padMap = padKeyMap(actions); for (const a of actions) for (const p of a.pad || []) padMap[p]?.add('@' + a.id); };
  setControls(controls);

  /* ---- which device the player is using (hints and the on-screen controls follow it) ---- */
  let device = 'keyboard'; const deviceFns = new Set();
  const setDevice = (d) => { if (d === device) return; device = d; for (const fn of deviceFns) try { fn(d); } catch { /* a hint went away */ } };

  /* ---- keyboard and mouse ---- */
  const touches = new Map(); // finger -> last position (touch moves have no movementX everywhere)
  const look = () => +prefs.lookSpeed || 1, inv = () => (prefs.invertY ? -1 : 1);
  const down = (e) => {
    if (/^gamepad/i.test(e.key || '') || /^gamepad/i.test(e.code || '')) { e.preventDefault(); return; } // some phones also send controller buttons as keys
    const k = normKey(e.key); if (!held.has(k)) pressed.add(k); held.add(k); setDevice('keyboard');
    if (['space', 'up', 'down', 'left', 'right', 'tab'].includes(k)) e.preventDefault();
  };
  const up = (e) => { const k = normKey(e.key); held.delete(k); released.add(k); };
  addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', () => { for (const k of held) released.add(k); held.clear(); });
  el.style.touchAction = 'none'; // dragging a finger looks around instead of scrolling or zooming the page
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect(); mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1; mouse.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    if (e.pointerType === 'touch') { const t = touches.get(e.pointerId); if (t) { mouse.dx += (e.clientX - t.x) * 1.4 * look(); mouse.dy += (e.clientY - t.y) * 1.4 * look() * inv(); t.x = e.clientX; t.y = e.clientY; } }
    else { mouse.dx += (e.movementX || 0) * look(); mouse.dy += (e.movementY || 0) * look() * inv(); if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) setDevice('keyboard'); }
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') { setDevice('touch'); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (api.touch) { mouse.left = true; mouse.clicked = true; return; } } // with on-screen controls, a finger on the screen looks around; Shoot has its own button
    else setDevice('keyboard');
    const b = ['left', 'middle', 'right'][e.button]; if (b) { mouse[b] = true; pressed.add('mouse' + e.button); held.add('mouse' + e.button); } mouse.clicked = e.button === 0;
  });
  const lift = (e) => { touches.delete(e.pointerId); if (e.pointerType === 'touch' && touches.size) return; const b = ['left', 'middle', 'right'][e.button]; if (b) { mouse[b] = false; if (held.delete('mouse' + e.button)) released.add('mouse' + e.button); } };
  addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
  el.addEventListener('wheel', (e) => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => { mouse.locked = document.pointerLockElement === el; });

  /* ---- controllers ---- */
  const mem = {}; let slot = { player: 0, players: 1 }; let blocked = false;
  let pads = []; // this window's controllers, one per player: { info (readPad), held: Set, was: Set }
  const padHeld = new Map(); // gamepad index -> buttons held last frame
  let p1Keys = new Set(); // keys player 1's controller holds down right now
  let lastFamily = null;
  const readOpts = () => ({ remaps: prefs.remaps, families: prefs.families, nintendo: prefs.nintendo });
  /** Split screen gives each window its own controller; one window gets all of them (player 1 first). */
  const pickPads = (all) => {
    if (slot.players <= 1) return all;
    const i = slot.player - (slot.players - all.length); // with fewer controllers than players, the first window keeps the keyboard
    return i >= 0 && all[i] ? [all[i]] : [];
  };
  const navRepeat = { dir: null, t: 0 }; let nav = {};

  const padApi = (i) => {
    const p = () => pads[i];
    const val = (n) => { const b = padButton(n); return b ? p()?.info.buttons[b] || 0 : 0; };
    return {
      get connected() { return !!p(); }, get type() { return p()?.info.family || null; }, get name() { return p()?.info.name || ''; }, get index() { return p()?.info.index ?? -1; },
      button: (n) => val(n), held: (n) => val(n) > 0.5,
      pressed: (n) => { const b = padButton(n); return !!b && !!p()?.held.has(b) && !p()?.was.has(b); },
      released: (n) => { const b = padButton(n); return !!b && !p()?.held.has(b) && !!p()?.was.has(b); },
      trigger: (n) => val(padButton(n) === 'lt' || /^l/i.test(String(n)) ? 'lt' : 'rt'),
      stick: (n) => { const s = p()?.info; if (!s) return { x: 0, y: 0 }; return /^r/i.test(String(n)) ? { x: s.rx, y: -s.ry } : { x: s.lx, y: -s.ly }; },
      rumble: (strength, seconds) => (prefs.vibration === false ? false : padRumble(p()?.info.gamepad, strength, seconds)),
      get raw() { return p()?.info.gamepad || null; },
    };
  };
  const padApis = [0, 1, 2, 3].map(padApi);
  /** One player's controls (local multiplayer). Player 1 also has the keyboard, the mouse and the on-screen controls. */
  const playerApi = (n) => {
    const i = Math.max(0, Math.min(3, (n | 0) - 1)); const pad = padApis[i];
    if (i === 0) return Object.assign(Object.create(api), { pad, get connected() { return true; } });
    const act = (id, fn) => { const a = byId.get(id); if (a) return (a.pad || []).some(fn); const b = padButton(id); return b ? fn(b) : false; };
    return {
      pad, get connected() { return pad.connected; }, get type() { return pad.type; }, get name() { return pad.name; },
      axis(name) {
        const s = pads[i]?.info; if (!s) return 0; const b = s.buttons;
        if (name === 'horizontal') return Math.max(-1, Math.min(1, s.lx + (b.right > 0.5) - (b.left > 0.5)));
        if (name === 'vertical') return Math.max(-1, Math.min(1, -s.ly + (b.up > 0.5) - (b.down > 0.5)));
        if (name === 'lookX') return s.rx; if (name === 'lookY') return s.ry * inv();
        return 0;
      },
      key: (id) => act(id, (b) => pad.held(b)), action: (id) => act(id, (b) => pad.held(b)),
      pressed: (id) => act(id, (b) => pad.pressed(b)), released: (id) => act(id, (b) => pad.released(b)),
      rumble: (s, t) => pad.rumble(s, t),
    };
  };
  const family = () => (prefs.symbols && prefs.symbols !== 'auto' ? prefs.symbols : pads[0]?.info.family || lastFamily || 'xbox');
  const letters = () => family() === 'nintendo' && prefs.nintendo === 'letters';
  const actionHeld = (a) => isHeld('@' + a.id) || (a.keys || []).some(isHeld);
  const actionPressed = (a) => pressed.has('@' + a.id) || (a.keys || []).some((k) => pressed.has(k));
  const actionReleased = (a) => (released.has('@' + a.id) || (a.keys || []).some((k) => released.has(k))) && !actionHeld(a);

  const api = {
    key: (k) => { const a = byId.get(k); return a ? actionHeld(a) : isHeld(normKey(k)); },
    pressed: (k) => { const a = byId.get(k); return a ? actionPressed(a) : pressed.has(normKey(k)); },
    released: (k) => { const a = byId.get(k); return a ? actionReleased(a) : released.has(normKey(k)); },
    /** Is an action held (by any key, button or on-screen button it has)? */
    action: (id) => { const a = byId.get(id); return a ? actionHeld(a) : false; },
    axis(name) {
      const s = pads[0]?.info;
      if (name === 'horizontal') return Math.max(-1, Math.min(1, (isHeld('d') || isHeld('right') ? 1 : 0) - (isHeld('a') || isHeld('left') ? 1 : 0) + (s?.lx || 0) + stick.x));
      if (name === 'vertical') return Math.max(-1, Math.min(1, (isHeld('w') || isHeld('up') ? 1 : 0) - (isHeld('s') || isHeld('down') ? 1 : 0) - (s?.ly || 0) + stick.y));
      if (name === 'lookX') return s?.rx || 0; if (name === 'lookY') return (s?.ry || 0) * inv();
      if (name === 'mouseX') return mouse.dx; if (name === 'mouseY') return mouse.dy;
      return 0;
    },
    mouse, touch: false,
    /** The first controller as the browser reports it (older scripts). */
    get gamepad() { return pads[0]?.info.gamepad || null; },
    /** Player 1's controller: type ('xbox', 'playstation', 'nintendo', 'generic'), name, button(n), pressed(n), trigger(n), stick(n), rumble(). */
    pad: padApis[0],
    /** Every controller this game can use, one per player. */
    get pads() { return pads.map((p, i) => ({ player: i + 1, type: p.info.family, name: p.info.name, index: p.info.index })); },
    player: (n = 1) => players[Math.max(0, Math.min(3, (n | 0) - 1))],
    get device() { return device; }, onDevice(fn) { deviceFns.add(fn); return () => deviceFns.delete(fn); },
    get family() { return family(); }, get letters() { return letters(); },
    get actions() { return actions.filter((a) => !a.hidden); },
    actionInfo: (id) => byId.get(id) || null,
    /** Rumbles player 1's controller (or the phone, with on-screen controls). strength 0..1. */
    rumble(strength = 0.6, seconds = 0.25, { player = 1 } = {}) {
      if (prefs.vibration === false) return false;
      if (padApis[player - 1]?.connected) return padApis[player - 1].rumble(strength, seconds);
      if (player === 1 && api.touch && device === 'touch' && navigator.vibrate && navigator.userActivation?.hasBeenActive !== false) { try { return navigator.vibrate(Math.round(Math.min(400, seconds * 1000 * Math.max(0.3, strength)))); } catch { return false; } }
      return false;
    },
    /**
     * What to press for an action (or a controller button) on the device in use: { kind: 'key' | 'button' | 'touch',
     * text, svg (controller buttons) }. Hints use it, so they show ✕ on PlayStation and Space on a keyboard.
     */
    glyph(what, { size = 26, device: dev = device } = {}) {
      const a = byId.get(what); const n = normKey(what);
      const btn = a ? a.pad?.[0] : padButton(what);
      const padOnly = !a && btn && !/^.$/.test(n) && !KEYISH[n]; // 'lb', 'cross', 'start': only a controller has those
      if (btn && (dev === 'controller' || padOnly)) {
        const fam = family();
        return { kind: 'button', button: btn, family: fam, text: buttonLabel(fam, btn, { letters: letters() }), svg: glyphSVG(fam, btn, { letters: letters(), size }) };
      }
      if (dev === 'touch' && a) return { kind: 'touch', text: a.label };
      const k = a ? a.keys?.[0] : n;
      return { kind: 'key', text: k ? keyName(k) : a?.label || String(what) };
    },
    lockPointer: () => el.requestPointerLock?.(), unlockPointer: () => document.exitPointerLock?.(),
    touchButton() { }, // replaced once the on-screen controls are set up
    _virtual: { down: (k) => vdown(k.startsWith?.('@') ? k : normKey(k)), up: (k) => vup(k.startsWith?.('@') ? k : normKey(k)), stick },
    _setControls: setControls,
    _setSlot(player, players) { slot = { player: Math.max(0, player | 0), players: Math.max(1, players | 0) }; },
    /** While a menu is open the game gets no input; the menu reads nav() instead. */
    _block(on) { blocked = !!on; if (blocked) { for (const k of p1Keys) vup(k); p1Keys = new Set(); } },
    get blocked() { return blocked; },
    /** Menu moves this frame: { up, down, left, right, ok, back } from arrows, the d-pad, the left stick, Enter and Esc. */
    nav: () => nav,
    confirmLabel() { const f = family(); return device === 'controller' ? buttonLabel(f, confirmButton(f, letters()), { letters: letters() }) : 'Enter'; },
    /** Reads the controllers once a frame: buttons press keys, the right stick looks around. */
    _poll(dt) {
      const all = listPads(); const mine = pickPads(all); const opts = readOpts();
      pads = mine.map((gp) => {
        const info = readPad(gp, opts, mem); const was = padHeld.get(gp.index) || new Set(); const h = new Set();
        for (const b of PAD_BUTTONS) if (info.buttons[b] > 0.5) h.add(b);
        padHeld.set(gp.index, h); return { info, held: h, was };
      });
      for (const idx of [...padHeld.keys()]) if (!mine.some((g) => g.index === idx)) padHeld.delete(idx);
      const p1 = pads[0]; const now = new Set();
      if (p1) {
        lastFamily = p1.info.family;
        if ([...p1.held].some((b) => !p1.was.has(b)) || Math.hypot(p1.info.lx, p1.info.ly) > 0.5 || Math.hypot(p1.info.rx, p1.info.ry) > 0.5) setDevice('controller');
        if (!blocked) {
          for (const b of p1.held) for (const k of padMap[b] || []) now.add(k);
          const rx = p1.info.rx, ry = p1.info.ry;
          if (rx || ry) { mouse.dx += curve(rx) * 900 * look() * dt; mouse.dy += curve(ry) * 650 * look() * inv() * dt; mouse.stick = true; }
        }
      }
      for (const k of now) if (!p1Keys.has(k)) vdown(k);
      for (const k of p1Keys) if (!now.has(k)) vup(k);
      p1Keys = now;
      // menu moves: one step per press, repeating while a direction is held
      const f = family(), lt = letters(); const ok = confirmButton(f, lt), back = backButton(f, lt);
      const dirHeld = { up: held.has('up') || held.has('w') || !!p1?.held.has('up') || (p1?.info.ly ?? 0) < -0.6, down: held.has('down') || held.has('s') || !!p1?.held.has('down') || (p1?.info.ly ?? 0) > 0.6, left: held.has('left') || held.has('a') || !!p1?.held.has('left') || (p1?.info.lx ?? 0) < -0.6, right: held.has('right') || held.has('d') || !!p1?.held.has('right') || (p1?.info.lx ?? 0) > 0.6 };
      const dir = ['up', 'down', 'left', 'right'].find((d) => dirHeld[d]) || null; nav = {};
      if (dir && dir !== navRepeat.dir) { nav[dir] = true; navRepeat.dir = dir; navRepeat.t = 0.42; }
      else if (dir) { navRepeat.t -= dt; if (navRepeat.t <= 0) { nav[dir] = true; navRepeat.t = 0.11; } }
      else navRepeat.dir = null;
      if (pressed.has('enter') || pressed.has('space') || (p1 && p1.held.has(ok) && !p1.was.has(ok))) nav.ok = true;
      if (pressed.has('esc') || pressed.has('backspace') || (p1 && p1.held.has(back) && !p1.was.has(back))) nav.back = true;
      if (p1 && p1.held.has('start') && !p1.was.has('start')) nav.start = true;
      if (pressed.has('esc')) nav.esc = true;
    },
    _endFrame() { pressed.clear(); released.clear(); mouse.dx = 0; mouse.dy = 0; mouse.wheel = 0; mouse.clicked = false; mouse.stick = false; },
  };
  const players = [1, 2, 3, 4].map(playerApi);
  return api;
}
// keyboard names that are also controller names: 'left' and 'right' are arrow keys unless the device is a controller
const KEYISH = { left: 1, right: 1, up: 1, down: 1, home: 1 };
