// Enterprise Engine controllers: every controller plays the same game. Buttons are matched by where they sit on the
// controller, so a game set up with one controller (say an Xbox one) plays the same on PlayStation, Nintendo and
// other controllers, and the hints a game shows use the symbols printed on the player's own controller.
// No DOM and no three.js here: the game runtime and the editor both use it.

/** Controller buttons by position, in the standard layout's order. The names follow the Xbox layout. */
export const PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'ls', 'rs', 'up', 'down', 'left', 'right', 'home'];
const INDEX = Object.fromEntries(PAD_BUTTONS.map((b, i) => [b, i]));
// Other names for the same buttons (PlayStation, Nintendo and position names), so scripts can use any of them.
const ALIASES = {
  south: 'a', bottom: 'a', cross: 'a', east: 'b', circle: 'b', west: 'x', square: 'x', north: 'y', top: 'y', triangle: 'y',
  l1: 'lb', r1: 'rb', l2: 'lt', r2: 'rt', zl: 'lt', zr: 'rt', l3: 'ls', r3: 'rs', lstick: 'ls', rstick: 'rs',
  back: 'select', view: 'select', share: 'select', create: 'select', minus: 'select', menu: 'start', options: 'start', plus: 'start',
  dup: 'up', ddown: 'down', dleft: 'left', dright: 'right', guide: 'home', ps: 'home',
};
/** A button's standard name from any of its names ('cross', 'l1', 'zr', 'pad:a' …), or null. */
export function padButton(name) {
  const k = String(name ?? '').toLowerCase().replace(/^pad[:.]/, '').replace(/[\s_-]+/g, '');
  return INDEX[k] != null ? k : ALIASES[k] || null;
}
export const FACE = ['a', 'b', 'x', 'y'];
export const DPAD = ['up', 'down', 'left', 'right'];

/** Controller families and what their buttons are called. Nintendo controllers are named by position here. */
export const FAMILIES = {
  xbox: { label: 'Xbox', names: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', select: 'View', start: 'Menu', ls: 'LS', rs: 'RS', home: 'Guide' } },
  playstation: { label: 'PlayStation', names: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', select: 'Create', start: 'Options', ls: 'L3', rs: 'R3', home: 'PS' }, words: { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle' } },
  nintendo: { label: 'Nintendo', names: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', select: '−', start: '+', ls: 'L stick', rs: 'R stick', home: 'Home' }, words: { select: 'Minus', start: 'Plus' } },
  generic: { label: 'Controller', names: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', select: 'Select', start: 'Start', ls: 'LS', rs: 'RS', home: 'Home' } },
};
const DPAD_NAMES = { up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right' };
const LETTERS = { a: 'A', b: 'B', x: 'X', y: 'Y' };

/** What a button is called on a controller family. letters: Nintendo buttons go by their printed letter. */
export function buttonLabel(family, button, { letters = false, words = false } = {}) {
  const b = padButton(button); if (!b) return String(button ?? '');
  if (DPAD_NAMES[b]) return DPAD_NAMES[b];
  const f = FAMILIES[family] || FAMILIES.generic;
  if (family === 'nintendo' && letters && LETTERS[b]) return LETTERS[b];
  return (words && f.words?.[b]) || f.names[b] || b.toUpperCase();
}

/** Which family a controller belongs to, from its id (the browser adds the maker's USB vendor number). */
export function padFamily(id = '') {
  const s = String(id).toLowerCase();
  const v = (/vendor:\s*([0-9a-f]{1,4})/.exec(s) || /^([0-9a-f]{1,4})-[0-9a-f]{1,4}-/.exec(s) || [])[1];
  const vendor = v ? v.padStart(4, '0') : '';
  if (/xbox|xinput|x-box/.test(s) || vendor === '045e') return 'xbox';
  if (/dualsense|dualshock|playstation|\bps[345]\b|sony/.test(s) || vendor === '054c') return 'playstation';
  if (/nintendo|pro controller|joy-?con|\bswitch\b/.test(s) || vendor === '057e') return 'nintendo';
  if (/^wireless controller\b/.test(s.replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/, ''))) return 'playstation'; // what a DualShock 4 calls itself
  return 'generic';
}
/** A controller's name without the numbers browsers add ("Xbox Wireless Controller"). */
export function padName(id = '') {
  const s = String(id).replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').replace(/\s*\((?:[^)]*(?:STANDARD GAMEPAD|Vendor|XInput)[^)]*)\)\s*/gi, ' ').replace(/\s+/g, ' ').trim();
  return s || 'Controller';
}
/** The button that means OK in menus: A on Xbox and PlayStation (the bottom button), and Nintendo's A (the right one). */
export function confirmButton(family, letters = false) { return family === 'nintendo' && !letters ? 'b' : 'a'; }
export function backButton(family, letters = false) { return confirmButton(family, letters) === 'a' ? 'b' : 'a'; }

/* ------------------------------------------------------------------ Reading controllers */
const HAT = [[-1, 'up'], [-0.714, 'up right'], [-0.428, 'right'], [-0.142, 'down right'], [0.142, 'down'], [0.428, 'down left'], [0.714, 'left'], [1, 'up left']];
/** Sticks have a small dead zone in the middle (worn sticks never quite rest at zero), measured round, then rescaled. */
export function deadzone(x, y, dz = 0.16) {
  const m = Math.hypot(x, y); if (m < dz || !isFinite(m)) return [0, 0];
  const k = Math.min(1, (m - dz) / (1 - dz)) / m; return [x * k, y * k];
}
const value = (raw, i) => { const x = raw?.[i]; if (x == null) return 0; if (typeof x === 'object') return Math.max(+x.value || 0, x.pressed ? 1 : 0); return Math.max(0, +x || 0); };

/**
 * Reads a controller as named buttons (0..1 each) and sticks (-1..1, down is +y):
 * { id, index, name, family, letters, mapped, buttons: { a, b, … }, lx, ly, rx, ry }.
 * opts: remaps (fixes made in "Set up a controller", by controller id), families (the player's own choice of
 * symbols, by id), nintendo: 'position' | 'letters', deadzone. mem: a small object kept between calls.
 */
export function readPad(gp, opts = {}, mem = {}) {
  const id = String(gp?.id || ''); const fix = opts.remaps?.[id] || null; const raw = gp?.buttons || []; const ax = gp?.axes || [];
  const family = FAMILIES[opts.families?.[id]] ? opts.families[id] : fix?.family && FAMILIES[fix.family] ? fix.family : padFamily(id);
  const letters = family === 'nintendo' && opts.nintendo === 'letters';
  const b = {}; for (const n of PAD_BUTTONS) b[n] = 0;
  const standard = gp?.mapping === 'standard';
  if (fix?.buttons) for (const [n, i] of Object.entries(fix.buttons)) { if (n in b && i != null) b[n] = value(raw, i); }
  else for (let i = 0; i < Math.min(raw.length, PAD_BUTTONS.length); i++) b[PAD_BUTTONS[i]] = value(raw, i);
  if (fix?.axisButtons) for (const [n, m] of Object.entries(fix.axisButtons)) { const span = (m.full ?? 1) - (m.rest ?? -1); if (n in b && span) b[n] = Math.max(0, Math.min(1, ((+ax[m.i] || 0) - (m.rest ?? -1)) / span)); } // triggers that are sticks inside
  let lx = +ax[0] || 0, ly = +ax[1] || 0, rx = +ax[2] || 0, ry = +ax[3] || 0;
  if (fix?.axes) { const a = (k, d) => (fix.axes[k] ? (+ax[fix.axes[k].i] || 0) * (fix.axes[k].s || 1) : d); lx = a('lx', lx); ly = a('ly', ly); rx = a('rx', rx); ry = a('ry', ry); }
  // The d-pad: set up by the player, or on many older controllers a "hat" that sits on axis 9 (it rests above 1).
  if (fix?.dpad) { for (const d of DPAD) { const m = fix.dpad[d]; if (m?.button != null) b[d] = value(raw, m.button); } for (const d of hatDirs(fix.dpad, ax)) b[d] = 1; }
  else if (!standard && ax.length > 9) {
    const h = +ax[9]; const seen = mem.hat ||= new Set(); if (h > 1.05) seen.add(id);
    if (seen.has(id) && h <= 1.01) { const near = HAT.reduce((best, x) => (Math.abs(x[0] - h) < Math.abs(best[0] - h) ? x : best)); for (const d of DPAD) if (near[1].includes(d)) b[d] = 1; }
  }
  if (letters && !fix) { [b.a, b.b] = [b.b, b.a]; [b.x, b.y] = [b.y, b.x]; } // the button printed A does what A does on Xbox
  const dz = opts.deadzone ?? 0.16; [lx, ly] = deadzone(lx, ly, dz); [rx, ry] = deadzone(rx, ry, dz);
  return { id, index: gp?.index ?? 0, name: padName(id), family, letters, mapped: standard || !!fix, buttons: b, lx, ly, rx, ry, gamepad: gp };
}

/**
 * The d-pad directions held on a "hat" set up in "Set up a controller" (one axis whose value says the direction).
 * When the four directions sit evenly on one axis, the in-between values are the diagonals (up and right together).
 */
function hatDirs(map, ax) {
  const ent = DPAD.map((d) => [d, map[d]]).filter(([, m]) => m && m.axis != null); if (!ent.length) return [];
  const axis = ent[0][1].axis; const v = +ax[axis] || 0;
  const U = map.up?.value, R = map.right?.value, D = map.down?.value, L = map.left?.value;
  if (ent.length === 4 && ent.every(([, m]) => m.axis === axis)) {
    const step = (R - U) / 2, tol = Math.abs(step) * 0.35;
    if (Math.abs(step) > 0.05 && Math.abs(U + 4 * step - D) < tol && Math.abs(U + 6 * step - L) < tol) {
      const k = Math.round((v - U) / step);
      if (k >= 0 && k <= 7 && Math.abs(v - (U + k * step)) < tol) return [['up'], ['up', 'right'], ['right'], ['right', 'down'], ['down'], ['down', 'left'], ['left'], ['left', 'up']][k];
      return [];
    }
  }
  const vals = ent.map(([, m]) => m.value); let gap = 0.4; for (let i = 0; i < vals.length; i++) for (let j = i + 1; j < vals.length; j++) gap = Math.min(gap, Math.abs(vals[i] - vals[j]));
  return ent.filter(([, m]) => Math.abs((+ax[m.axis] || 0) - m.value) < Math.min(0.2, gap * 0.45)).map(([d]) => d);
}

/** Connected controllers in the order they were connected. */
export function listPads(nav = globalThis.navigator) {
  try { return [...(nav?.getGamepads?.() || [])].filter((p) => p && p.connected !== false).sort((a, b) => a.index - b.index); } catch { return []; }
}

/** Rumbles a controller (both motors). strength 0..1. Returns false when the controller can't. */
export function rumble(gp, strength = 0.6, seconds = 0.25) {
  const s = Math.max(0, Math.min(1, +strength || 0)); const ms = Math.round(Math.max(10, Math.min(5000, (+seconds || 0.25) * 1000)));
  try {
    const act = gp?.vibrationActuator;
    if (act?.playEffect) { const p = act.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: s, weakMagnitude: Math.min(1, s * 0.75 + 0.15) }); p?.catch?.(() => {}); return true; }
    const h = gp?.hapticActuators?.[0]; if (h?.pulse) { h.pulse(s, ms)?.catch?.(() => {}); return true; }
  } catch { /* the controller went away */ }
  return false;
}

/* ------------------------------------------------------------------ Actions: one name for keys, buttons and touch */
/**
 * What a game's controls do. Each action has keyboard keys, controller buttons (by position) and maybe an
 * on-screen button. These are the built-in ones every game gets; games can rename them, change the keys and
 * buttons, and add their own in the Controls panel.
 */
export const DEFAULT_ACTIONS = [
  { id: 'jump', label: 'Jump', keys: ['space'], pad: ['a'] },
  { id: 'run', label: 'Run', keys: ['shift'], pad: ['b', 'ls'] },
  { id: 'shoot', label: 'Shoot', keys: ['f', 'mouse0'], pad: ['x', 'rt'] },
  { id: 'reset', label: 'Flip back over', keys: ['r'], pad: ['y'] },
  { id: 'turnLeft', label: 'Turn the camera left', keys: ['q'], pad: ['lb'] },
  { id: 'turnRight', label: 'Turn the camera right', keys: ['e'], pad: ['rb'] },
  { id: 'menu', label: 'Pause menu', keys: ['esc'], pad: ['start'] },
];
const KEY_ALIASES = { ' ': 'space', spacebar: 'space', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right', escape: 'esc', control: 'ctrl', return: 'enter' };
export const normKey = (k) => { k = String(k ?? '').toLowerCase(); return KEY_ALIASES[k] || k; };
const slug = (s) => String(s || '').trim().replace(/[^\w ]+/g, '').replace(/ +(\w)/g, (m, c) => c.toUpperCase()).replace(/^\w/, (c) => c.toLowerCase()).slice(0, 32);
export const actionId = (label) => slug(label) || 'action';

/**
 * The actions a game uses: the built-in ones with the game's own changes, then the game's own actions.
 * controls (scene settings): { actions: [{ id, label, keys, pad, touch, hidden }], pauseMenu, touchStyle, nintendo }.
 */
export function resolveActions(controls = {}) {
  const own = Array.isArray(controls?.actions) ? controls.actions.filter((a) => a && typeof a.id === 'string' && a.id) : [];
  const out = DEFAULT_ACTIONS.map((d) => { const o = own.find((a) => a.id === d.id); return { ...d, builtIn: true, ...(o ? clean(o) : {}), ...(o?.label && o.label !== d.label ? { renamed: true } : {}) }; });
  for (const o of own) if (!DEFAULT_ACTIONS.some((d) => d.id === o.id)) out.push({ ...clean(o), builtIn: false });
  if (controls?.pauseMenu === false) { const m = out.find((a) => a.id === 'menu'); if (m) { m.keys = []; m.pad = []; } out.push({ id: '__startEnter', label: 'Start', keys: ['enter'], pad: ['start'], hidden: true, builtIn: true }); }
  return out;
}
function clean(a) {
  const o = { id: String(a.id).slice(0, 32) };
  if (a.label != null) o.label = String(a.label).slice(0, 40);
  if (Array.isArray(a.keys)) o.keys = a.keys.map(normKey).filter(Boolean).slice(0, 4);
  if (Array.isArray(a.pad)) o.pad = a.pad.map(padButton).filter(Boolean).slice(0, 4);
  if (a.touch != null) o.touch = !!a.touch;
  if (a.toggle != null) o.toggle = !!a.toggle;
  return o;
}
/**
 * The actions a game uses, named as they are in it (a car's Jump is its brake), for hints, the pause menu, the
 * on-screen controls and the editor's controls preview. The first entry, { move: true }, stands for moving.
 */
export function actionsInUse(doc, actions, { pauseMenu = true } = {}) {
  const b = new Set((doc?.objects || []).flatMap((o) => (o.behaviors || []).map((x) => x.type)));
  const flat = !!doc?.settings?.game2d?.on, top2d = flat && doc.settings.game2d.view === 'top';
  if (flat && (b.has('player') || b.has('topdown'))) { b.delete('player'); b.delete('topdown'); b.add('player2d'); } // 2D games move their players across the screen
  const car = b.has('car') && !b.has('player'), follow = b.has('player') || b.has('car');
  const want = { jump: b.has('player') || b.has('car') || (b.has('player2d') && !top2d), run: b.has('player') || b.has('player2d'), shoot: b.has('shooter'), reset: b.has('car'), turnLeft: follow, turnRight: follow, menu: pauseMenu };
  const names = car ? { jump: 'Brake', reset: 'Flip back over' } : {};
  const out = []; if (b.has('player') || b.has('topdown') || b.has('player2d') || b.has('car')) out.push({ id: '__move', move: true, label: car ? 'Drive and steer' : 'Move' });
  for (const a of actions) if ((a.builtIn ? want[a.id] : true) && !a.hidden) out.push({ ...a, label: a.builtIn && names[a.id] && !a.renamed ? names[a.id] : a.label });
  return out;
}
/** Where each controller button sits, for people choosing one: the same spot on every brand. */
export const BUTTON_PLACES = { a: 'Bottom button', b: 'Right button', x: 'Left button', y: 'Top button', lb: 'Left shoulder', rb: 'Right shoulder', lt: 'Left trigger', rt: 'Right trigger', select: 'Small left button', start: 'Small right button', ls: 'Left stick (press)', rs: 'Right stick (press)', up: 'D-pad up', down: 'D-pad down', left: 'D-pad left', right: 'D-pad right' };

/** For each controller button, the keys it presses (so every behavior and script that reads keys works). */
export function padKeyMap(actions) {
  const map = {}; for (const b of PAD_BUTTONS) map[b] = new Set();
  for (const a of actions) for (const p of a.pad || []) for (const k of a.keys || []) map[p]?.add(k);
  map.up.add('up'); map.down.add('down'); map.left.add('left'); map.right.add('right'); // the d-pad moves like the arrow keys
  return map;
}

/** How a keyboard key or mouse button is written in a hint. */
export function keyName(k) {
  const n = normKey(k);
  const named = { space: 'Space', shift: 'Shift', enter: 'Enter', esc: 'Esc', ctrl: 'Ctrl', alt: 'Alt', tab: 'Tab', backspace: 'Backspace', up: '↑', down: '↓', left: '←', right: '→', mouse0: 'Left click', mouse1: 'Middle click', mouse2: 'Right click' };
  return named[n] || (n.length === 1 ? n.toUpperCase() : n.replace(/^\w/, (c) => c.toUpperCase()));
}

/* ------------------------------------------------------------------ Button pictures (original artwork) */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TXT = (t, size = 14, y = 16) => `<text x="16" y="${y}" dy=".36em" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-weight="700" font-size="${size}" fill="currentColor">${esc(t)}</text>`;
const RING = 'fill="var(--eg-glyph-bg,#14171e)" stroke="currentColor" stroke-opacity=".9" stroke-width="1.6"';
const SHAPES = {
  a: '<path d="M11.4 11.4l9.2 9.2M20.6 11.4l-9.2 9.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  b: '<circle cx="16" cy="16" r="5.4" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  x: '<rect x="11" y="11" width="10" height="10" rx="1" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  y: '<path d="M16 10l6 10.4H10z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
};
/**
 * An SVG picture of a button as it looks on a controller family (a string, viewBox 32×32). The colors follow the
 * surrounding text (currentColor), so it works on light and dark backgrounds.
 */
export function glyphSVG(family, button, { size = 28, letters = false, title = true } = {}) {
  const b = padButton(button) || 'a'; const label = buttonLabel(family, b, { letters, words: true });
  let inner;
  if (FACE.includes(b)) inner = `<circle cx="16" cy="16" r="13.4" ${RING}/>` + (family === 'playstation' ? SHAPES[b] : TXT(buttonLabel(family, b, { letters }), 14));
  else if (b === 'lb' || b === 'rb') inner = `<rect x="2.5" y="8.5" width="27" height="15" rx="6" ${RING}/>` + TXT(buttonLabel(family, b), family === 'nintendo' ? 11 : 9.5);
  else if (b === 'lt' || b === 'rt') inner = `<path d="M6.5 27V13a9.5 9.5 0 0 1 19 0v14z" ${RING}/>` + TXT(buttonLabel(family, b), 9.5, 18.5);
  else if (DPAD.includes(b)) {
    const arm = { up: 'M12.5 4h7v9h-7z', down: 'M12.5 19h7v9h-7z', left: 'M4 12.5h9v7H4z', right: 'M19 12.5h9v7h-9z' };
    inner = `<path d="M12 3.5h8V12h8.5v8H20v8.5h-8V20H3.5v-8H12z" ${RING} stroke-linejoin="round"/><path d="${arm[b]}" fill="currentColor"/>`;
  } else if (b === 'ls' || b === 'rs') inner = `<circle cx="16" cy="16" r="13.4" ${RING}/><circle cx="16" cy="16" r="8.4" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.4"/>` + TXT(b === 'ls' ? 'L' : 'R', 11);
  else if (b === 'start' || b === 'select') {
    if (family === 'nintendo') inner = `<circle cx="16" cy="16" r="10" ${RING}/><path d="M11 16h10${b === 'start' ? 'M16 11v10' : ''}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`;
    else if (b === 'start') inner = `<rect x="4" y="8.5" width="24" height="15" rx="7.5" ${RING}/><path d="M11.5 13h9M11.5 16h9M11.5 19h9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`;
    else inner = `<rect x="4" y="8.5" width="24" height="15" rx="7.5" ${RING}/><rect x="11.5" y="12" width="6.5" height="5.5" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="14" y="14.5" width="6.5" height="5.5" rx="1" fill="var(--eg-glyph-bg,#14171e)" stroke="currentColor" stroke-width="1.4"/>`;
  } else inner = `<circle cx="16" cy="16" r="12" ${RING}/><path d="M10.5 16.5l5.5-5 5.5 5M12.5 15v6h7v-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`;
  return `<svg class="eg-glyph" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${size}" height="${size}" role="img" aria-label="${esc(label)}">${title ? `<title>${esc(label)}</title>` : ''}${inner}</svg>`;
}

/** Where each button sits on a controller drawing (viewBox 320×200). PlayStation controllers have both sticks low. */
function layoutFor(family) {
  const ps = family === 'playstation';
  return {
    lt: [74, 14], rt: [246, 14], lb: [74, 40], rb: [246, 40],
    up: [ps ? 74 : 112, ps ? 70 : 108], down: [ps ? 74 : 112, ps ? 106 : 144], left: [ps ? 56 : 94, ps ? 88 : 126], right: [ps ? 92 : 130, ps ? 88 : 126],
    ls: ps ? [118, 134] : [74, 88], rs: ps ? [202, 134] : [208, 134],
    y: [246, 64], x: [224, 88], b: [268, 88], a: [246, 112],
    select: [134, 66], start: [186, 66], home: [160, 100],
  };
}
/**
 * A drawing of a controller with its buttons as the family prints them. bound: { button: true } lights those up;
 * pressed: { button: 0..1 } shows live presses (the controller test). Returns an SVG string.
 */
export function controllerSVG(family, { bound = null, pressed = null, letters = false, sticks = null, width = 320 } = {}) {
  const L = layoutFor(family); let out = '';
  const body = 'M78 52C46 52 28 74 21 110c-7 37-4 72 22 78 22 5 34-21 50-42h134c16 21 28 47 50 42 26-6 29-41 22-78-7-36-25-58-57-58z';
  out += `<path d="${body}" fill="var(--eg-pad-body,#20242c)" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/>`;
  for (const [b, [x, y]] of Object.entries(L)) {
    if (b === 'home') { out += `<circle cx="${x}" cy="${y}" r="7" fill="none" stroke="currentColor" stroke-opacity=".3" stroke-width="1.5"/>`; continue; }
    const on = !bound || bound[b]; const p = pressed?.[b] || 0; const big = FACE.includes(b) || b === 'ls' || b === 'rs';
    const s = big ? 26 : DPAD.includes(b) ? 22 : 26; const op = on ? 1 : 0.32;
    let g = glyphSVG(family, b, { size: s, letters, title: false }).replace('<svg ', `<svg x="${x - s / 2}" y="${y - s / 2}" opacity="${op}" `);
    if (sticks && (b === 'ls' || b === 'rs')) { const [sx, sy] = b === 'ls' ? sticks.l : sticks.r; g += `<circle cx="${x + sx * 9}" cy="${y + sy * 9}" r="4.5" fill="var(--eg-accent,#4f86ff)"/>`; }
    if (p > 0.05) g = `<circle cx="${x}" cy="${y}" r="${s / 2 + 4}" fill="var(--eg-accent,#4f86ff)" opacity="${0.35 + 0.55 * p}"/>` + g;
    else if (bound?.[b]) g = `<circle cx="${x}" cy="${y}" r="${s / 2 + 3}" fill="none" stroke="var(--eg-accent,#4f86ff)" stroke-width="2"/>` + g;
    out += g;
  }
  return `<svg class="eg-pad" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="${width}" height="${Math.round(width * 200 / 320)}" role="img" aria-label="${esc((FAMILIES[family] || FAMILIES.generic).label)} controller">${out}</svg>`;
}
