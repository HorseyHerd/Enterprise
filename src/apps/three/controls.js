// The on-screen controller for phones and tablets: a stick (or a d-pad) to move, action buttons laid out like a real
// controller's (the button that is A on a controller sits at the bottom), a pause button, and dragging the rest of
// the screen to look around. It presses the same keys and actions a keyboard or controller does, so every behavior
// and script works with it. It hides while a real controller is in use, and players can move and resize it.
import { FACE } from './gamepad.js';

const CSS = `
.eg-touch { --eg-safe-l: env(safe-area-inset-left, 0px); --eg-safe-r: env(safe-area-inset-right, 0px); --eg-safe-t: env(safe-area-inset-top, 0px); --eg-safe-b: env(safe-area-inset-bottom, 0px); position: absolute; inset: 0; pointer-events: none; z-index: 5; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; --eg-s: 1; --eg-o: .85; font-family: Inter, system-ui, sans-serif; }
.eg-touch.off { display: none; }
.eg-touch > * { opacity: var(--eg-o); }
.eg-stick-zone { position: absolute; left: 0; bottom: 0; width: 46%; height: 72%; pointer-events: auto; touch-action: none; }
.eg-stick { position: absolute; width: calc(136px * var(--eg-s)); height: calc(136px * var(--eg-s)); margin: calc(-68px * var(--eg-s)) 0 0 calc(-68px * var(--eg-s)); border-radius: 50%; background: rgba(16,20,28,.34); border: 2px solid rgba(255,255,255,.5); touch-action: none; transition: opacity .2s; box-sizing: border-box; }
.eg-stick.rest { opacity: .55; }
.eg-stick i { position: absolute; left: 50%; top: 50%; width: 44%; height: 44%; margin: -22% 0 0 -22%; border-radius: 50%; background: rgba(255,255,255,.78); box-shadow: 0 2px 10px rgba(0,0,0,.35); pointer-events: none; }
.eg-dpad { position: absolute; width: calc(150px * var(--eg-s)); height: calc(150px * var(--eg-s)); margin: calc(-75px * var(--eg-s)) 0 0 calc(-75px * var(--eg-s)); pointer-events: auto; touch-action: none; }
.eg-dpad b { position: absolute; width: 34%; height: 34%; background: rgba(16,20,28,.42); border: 2px solid rgba(255,255,255,.5); box-sizing: border-box; display: grid; place-items: center; color: rgba(255,255,255,.85); font-size: calc(16px * var(--eg-s)); }
.eg-dpad b.on { background: rgba(255,255,255,.85); color: #111; }
.eg-dpad .u { left: 33%; top: 0; border-radius: 10px 10px 4px 4px; } .eg-dpad .d { left: 33%; bottom: 0; border-radius: 4px 4px 10px 10px; }
.eg-dpad .l { left: 0; top: 33%; border-radius: 10px 4px 4px 10px; } .eg-dpad .r { right: 0; top: 33%; border-radius: 4px 10px 10px 4px; }
.eg-tbtns { position: absolute; display: grid; grid-template-columns: repeat(3, calc(70px * var(--eg-s))); grid-template-rows: repeat(3, calc(70px * var(--eg-s))); gap: calc(4px * var(--eg-s)); transform: translate(-50%, -50%); pointer-events: none; }
.eg-tbtn { pointer-events: auto; touch-action: none; width: calc(78px * var(--eg-s)); height: calc(78px * var(--eg-s)); border-radius: 50%; border: 2px solid rgba(255,255,255,.55); background: rgba(16,20,28,.42); color: #fff; font: 700 calc(14px * var(--eg-s)) Inter, system-ui, sans-serif; text-shadow: 0 1px 3px rgba(0,0,0,.6); padding: 0; align-self: center; justify-self: center; -webkit-tap-highlight-color: transparent; }
.eg-tbtn.small { width: calc(58px * var(--eg-s)); height: calc(58px * var(--eg-s)); font-size: calc(12px * var(--eg-s)); }
.eg-tbtn.on { background: rgba(255,255,255,.85); color: #111; text-shadow: none; }
.eg-tbtn.pos-y { grid-area: 1 / 2; } .eg-tbtn.pos-x { grid-area: 2 / 1; } .eg-tbtn.pos-b { grid-area: 2 / 3; } .eg-tbtn.pos-a { grid-area: 3 / 2; }
.eg-textra { position: absolute; left: 50%; bottom: 100%; transform: translateX(-50%); display: flex; gap: calc(8px * var(--eg-s)); margin-bottom: calc(8px * var(--eg-s)); pointer-events: none; }
.eg-tpause { position: absolute; top: calc(10px + env(safe-area-inset-top, 0px)); right: calc(10px + env(safe-area-inset-right, 0px)); width: 44px; height: 44px; border-radius: 12px; border: 2px solid rgba(255,255,255,.45); background: rgba(16,20,28,.42); pointer-events: auto; touch-action: none; padding: 0; display: grid; place-items: center; }
.eg-tpause::before { content: ''; width: 14px; height: 16px; border-left: 4px solid #fff; border-right: 4px solid #fff; box-sizing: border-box; }
.eg-tedit-bar { position: absolute; left: 50%; top: calc(12px + env(safe-area-inset-top, 0px)); transform: translateX(-50%); z-index: 21; display: flex; flex-wrap: wrap; gap: 10px 14px; align-items: center; justify-content: center; max-width: 94vw; padding: 10px 14px; border-radius: 14px; background: rgba(22,25,32,.94); color: #fff; font: 600 13px Inter, system-ui, sans-serif; pointer-events: auto; box-shadow: 0 10px 40px rgba(0,0,0,.5); }
.eg-tedit-bar label { display: flex; align-items: center; gap: 6px; } .eg-tedit-bar input[type=range] { width: 110px; accent-color: #4f86ff; }
.eg-tedit-bar button { font: 700 13px Inter, system-ui, sans-serif; padding: 8px 14px; border-radius: 10px; border: 0; background: rgba(255,255,255,.12); color: #fff; }
.eg-tedit-bar button.primary { background: #4f86ff; }
.eg-touch.editing > * { opacity: 1; } .eg-touch.editing .eg-drag { outline: 2px dashed rgba(79,134,255,.95); outline-offset: 8px; pointer-events: auto; cursor: move; }
.eg-touch.editing .eg-tbtns.eg-drag { outline-offset: 2px; border-radius: 18px; }
.eg-touch.editing .eg-stick-zone { pointer-events: none; }
`;

/** Which on-screen controls a game needs, from the behaviors in its scene and the game's own actions. */
export function touchPlan(doc, actions = null) {
  const types = new Set((doc.objects || []).flatMap((o) => (o.behaviors || []).map((b) => b.type)));
  const act = (id) => actions?.find((a) => a.id === id);
  const posOf = (id, fallback) => { const p = act(id)?.pad?.find((b) => FACE.includes(b)); return p || fallback; };
  const mk = (id, label, o = {}) => ({ ...o, id, keys: act(id)?.keys || o.keys || [], label: (act(id) && (!act(id).builtIn || act(id).renamed) ? act(id).label : null) || label, pos: posOf(id, o.pos) });
  const buttons = []; const flat = doc.settings?.game2d?.on, top = flat && doc.settings.game2d.view === 'top';
  if (flat && (types.has('player') || types.has('topdown'))) types.add('player2d'); // a 3D player in a 2D game plays as a 2D one
  if (types.has('player') && !flat) buttons.push(mk('jump', 'Jump', { keys: ['space'], pos: 'a' }));
  if (types.has('player2d') && !top) buttons.push(mk('jump', 'Jump', { keys: ['space'], pos: 'a' }));
  if (types.has('car')) buttons.push(mk('jump', 'Brake', { keys: ['space'], pos: 'a' }));
  if (types.has('shooter')) buttons.push(mk('shoot', 'Shoot', { keys: ['f'], pos: 'x' }));
  if (types.has('player') || types.has('player2d')) buttons.push(mk('run', 'Run', { keys: ['shift'], small: true, toggle: true, pos: 'b' }));
  if (types.has('car')) buttons.push(mk('reset', 'Flip', { keys: ['r'], small: true, pos: 'y' }));
  for (const a of actions || []) { // actions a game turned on for touch, and its own actions
    if (a.hidden || a.id === 'menu') continue;
    const want = a.touch ?? (!a.builtIn ? true : null);
    if (want === false) { const i = buttons.findIndex((b) => b.id === a.id); if (i >= 0) buttons.splice(i, 1); continue; }
    if (want && !buttons.some((b) => b.id === a.id)) buttons.push({ id: a.id, keys: a.keys || [], label: a.label, pos: a.pad?.find((b) => FACE.includes(b)) || null, toggle: !!a.toggle });
  }
  const seen = new Set(); const out = buttons.filter((b) => !seen.has(b.id) && seen.add(b.id));
  const taken = new Set(); for (const b of out) { if (b.pos && taken.has(b.pos)) b.pos = null; if (b.pos) taken.add(b.pos); }
  for (const b of out) if (!b.pos) { const free = ['a', 'x', 'b', 'y'].find((p) => !taken.has(p)); if (free && !b.small) { b.pos = free; taken.add(free); } }
  return { move: types.has('player') || types.has('topdown') || types.has('player2d') || types.has('car'), buttons: out };
}

const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* the finger already left */ } };

/** A phone or tablet with no mouse: show the controls straight away instead of on the first touch. */
export const touchOnly = () => { try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch { return false; } };

/**
 * Sets up the on-screen controls for a game. They appear on the first touch (or at once on touch-only devices),
 * unless the game's settings or the player turn them off. Scripts can add buttons with input.touchButton(key, label).
 */
export function setupTouchControls(g) {
  const vin = g.input._virtual; const P = g.prefs; const style = g.settings.controls?.touchStyle || 'stick';
  const plan = touchPlan(g.data.scene, g.input.actions); const extra = [];
  let layer = null, grid = null, extras = null, stickEl = null, padEl = null, zone = null, editing = false, hiddenFor = false;
  const buzz = () => { if (P.vibration !== false) try { navigator.vibrate?.(8); } catch { /* not allowed yet */ } };
  const press = (b) => { if (b.id) vin.down('@' + b.id); for (const k of b.keys || []) vin.down(k); };
  const releaseB = (b) => { if (b.id) vin.up('@' + b.id); for (const k of b.keys || []) vin.up(k); };
  const button = (b) => {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'eg-tbtn' + (b.small ? ' small' : '') + (b.pos && !b.extra ? ' pos-' + b.pos : ''); el.textContent = b.label;
    el.setAttribute('aria-label', b.label);
    let on = false, id = null;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); if (editing) return; g.audio.unlock(); buzz();
      if (b.toggle) { on = !on; el.classList.toggle('on', on); if (on) press(b); else releaseB(b); return; }
      if (id != null) return; id = e.pointerId; capture(el, id); el.classList.add('on'); press(b);
    });
    const up = (e) => { e.stopPropagation(); if (b.toggle || e.pointerId !== id) return; id = null; el.classList.remove('on'); releaseB(b); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    for (const t of ['click', 'pointermove']) el.addEventListener(t, (e) => e.stopPropagation());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  };
  const scale = () => +(P.touchLayout?.size || 1);
  // The stick: it rests where the player put it and jumps to the thumb when it touches the left side of the screen.
  const makeStick = () => {
    zone = document.createElement('div'); zone.className = 'eg-stick-zone';
    stickEl = document.createElement('div'); stickEl.className = 'eg-stick rest'; const knob = document.createElement('i'); stickEl.append(knob); zone.append(stickEl);
    let id = null, cx = 0, cy = 0;
    const set = (x, y) => {
      const R = 54 * scale(); const len = Math.hypot(x, y); const k = len > R ? R / len : 1; x *= k; y *= k;
      knob.style.transform = `translate(${x}px, ${y}px)`;
      const dead = len < 7; vin.stick.x = dead ? 0 : x / R; vin.stick.y = dead ? 0 : -y / R;
    };
    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); if (editing) return; g.audio.unlock(); if (id != null) return;
      id = e.pointerId; capture(zone, id); stickEl.classList.remove('rest');
      const floating = P.touchLayout?.floating !== false; const zr = zone.getBoundingClientRect();
      if (floating && e.target === zone) { const half = 68 * scale(); const x = Math.max(zr.left + half, Math.min(zr.right - half, e.clientX)), y = Math.max(zr.top + half, Math.min(zr.bottom - half, e.clientY)); stickEl.style.left = (x - zr.left) + 'px'; stickEl.style.top = (y - zr.top) + 'px'; }
      const r = stickEl.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; set(e.clientX - cx, e.clientY - cy);
    });
    zone.addEventListener('pointermove', (e) => { e.stopPropagation(); if (e.pointerId === id) { e.preventDefault(); set(e.clientX - cx, e.clientY - cy); } });
    const end = (e) => { e.stopPropagation(); if (e.pointerId !== id) return; id = null; set(0, 0); stickEl.classList.add('rest'); placeStick(); };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
    zone.addEventListener('click', (e) => e.stopPropagation());
    return zone;
  };
  // The d-pad (for 2D-style games): one thumb presses one or two arrow keys, by where it is.
  const makeDpad = () => {
    padEl = document.createElement('div'); padEl.className = 'eg-dpad';
    const arms = { up: 'u', down: 'd', left: 'l', right: 'r' }; const els = {};
    for (const [k, c] of Object.entries(arms)) { const b = document.createElement('b'); b.className = c; b.textContent = { up: '▲', down: '▼', left: '◀', right: '▶' }[k]; padEl.append(b); els[k] = b; }
    let id = null; let on = new Set();
    const set = (e) => {
      const r = padEl.getBoundingClientRect(); const x = e.clientX - (r.left + r.width / 2), y = e.clientY - (r.top + r.height / 2); const now = new Set();
      if (Math.hypot(x, y) > r.width * 0.12) { const a = Math.atan2(y, x) * 180 / Math.PI; if (a > -157.5 && a < -22.5) now.add('up'); if (a > 22.5 && a < 157.5) now.add('down'); if (a > 112.5 || a < -112.5) now.add('left'); if (a > -67.5 && a < 67.5) now.add('right'); }
      for (const k of now) if (!on.has(k)) { vin.down(k); els[k].classList.add('on'); }
      for (const k of on) if (!now.has(k)) { vin.up(k); els[k].classList.remove('on'); }
      on = now;
    };
    padEl.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (editing || id != null) return; g.audio.unlock(); buzz(); id = e.pointerId; capture(padEl, id); set(e); });
    padEl.addEventListener('pointermove', (e) => { e.stopPropagation(); if (e.pointerId === id) set(e); });
    const end = (e) => { e.stopPropagation(); if (e.pointerId !== id) return; id = null; for (const k of on) { vin.up(k); els[k].classList.remove('on'); } on = new Set(); };
    padEl.addEventListener('pointerup', end); padEl.addEventListener('pointercancel', end); padEl.addEventListener('click', (e) => e.stopPropagation());
    return padEl;
  };
  const defaults = () => ({ stick: [0.17, 0.74], buttons: [0.83, 0.72] });
  const at = (k) => { const L = P.touchLayout || {}; const d = defaults()[k]; return Array.isArray(L[k]) ? L[k] : d; };
  function placeStick() {
    const [fx, fy] = at('stick');
    if (stickEl && zone) { const [x, y] = clampTo(stickEl, fx, fy); const zr = zone.getBoundingClientRect(), rr = g.root.getBoundingClientRect(); stickEl.style.left = (x - (zr.left - rr.left)) + 'px'; stickEl.style.top = (y - (zr.top - rr.top)) + 'px'; }
    if (padEl) { const [x, y] = clampTo(padEl, fx, fy); padEl.style.left = x + 'px'; padEl.style.top = y + 'px'; }
  }
  // Keeps a control whole on screen, clear of rounded corners and notches.
  const inset = (side) => { const v = parseFloat(getComputedStyle(layer).getPropertyValue('--eg-safe-' + side)); return Number.isFinite(v) ? v : 0; };
  const clampTo = (el, fx, fy) => {
    const rr = g.root.getBoundingClientRect(); const w = el.offsetWidth, h = el.offsetHeight; const m = 10;
    const x = Math.max(w / 2 + m + inset('l'), Math.min(rr.width - w / 2 - m - inset('r'), fx * rr.width));
    const y = Math.max(h / 2 + m + inset('t'), Math.min(rr.height - h / 2 - m - inset('b'), fy * rr.height));
    return [x, y];
  };
  function place() {
    if (!layer) return; const L = P.touchLayout || {};
    layer.style.setProperty('--eg-s', String(scale())); layer.style.setProperty('--eg-o', String(L.opacity ?? 0.85));
    const [bx, by] = at('buttons'); const [gx, gy] = clampTo(grid, bx, by); grid.style.left = gx + 'px'; grid.style.top = gy + 'px';
    placeStick();
  }
  const show = () => {
    if (layer) { layer.classList.remove('off'); g.input.touch = true; return; }
    if (!document.getElementById('eg-touch-style')) { const st = document.createElement('style'); st.id = 'eg-touch-style'; st.textContent = CSS; document.head.append(st); }
    layer = document.createElement('div'); layer.className = 'eg-touch';
    if (plan.move) layer.append(style === 'dpad' ? makeDpad() : makeStick());
    grid = document.createElement('div'); grid.className = 'eg-tbtns'; extras = document.createElement('div'); extras.className = 'eg-textra'; grid.append(extras); layer.append(grid);
    for (const b of [...plan.buttons, ...extra]) (b.pos && !b.extra ? grid : extras).append(button(b));
    if (g.menu?.enabled) { const pb = document.createElement('button'); pb.type = 'button'; pb.className = 'eg-tpause'; pb.setAttribute('aria-label', 'Pause'); pb.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!editing) { buzz(); g.menu.open(); } }); for (const t of ['click', 'pointerup']) pb.addEventListener(t, (e) => e.stopPropagation()); layer.append(pb); }
    g.root.append(layer); g.input.touch = true; place();
    new ResizeObserver(() => place()).observe(g.root);
  };
  const hide = () => { if (layer) layer.classList.add('off'); g.input.touch = false; vin.stick.x = 0; vin.stick.y = 0; };
  g.input.touchButton = (key, label = key) => {
    const k = String(key).toLowerCase(); const b = { id: null, keys: [k], label: String(label).slice(0, 12), extra: true };
    if (extra.some((x) => x.keys[0] === k) || plan.buttons.some((x) => x.keys.includes(k))) return;
    extra.push(b); if (extras) extras.append(button(b));
  };
  g.showTouchControls = show;
  const off = () => g.settings.touchControls === false || P.touch === 'off';
  const api = {
    get visible() { return !!layer && !layer.classList.contains('off'); },
    show, hide: (temp) => { hiddenFor = temp; if (!layer) return; layer.classList.toggle('off', !!temp || off()); },
    applyPref() { if (off()) hide(); else if (P.touch === 'on' || g.input.device === 'touch' || touchOnly()) show(); },
    /** Lets the player drag the controls where their thumbs are, and change their size and how see-through they are. */
    editLayout() {
      show(); if (editing) return; editing = true; const wasPaused = g.paused; g.paused = true; g.input._block(true);
      layer.classList.add('editing'); const L = (P.touchLayout ||= {});
      const drag = (el, key) => {
        el.classList.add('eg-drag');
        const onDown = (e) => {
          if (!editing) return; e.preventDefault(); e.stopPropagation(); capture(el, e.pointerId); const rr = g.root.getBoundingClientRect(); const id = e.pointerId;
          const move = (ev) => { if (ev.pointerId !== id) return; L[key] = [Math.max(0.08, Math.min(0.92, (ev.clientX - rr.left) / rr.width)), Math.max(0.15, Math.min(0.92, (ev.clientY - rr.top) / rr.height))]; place(); };
          const up = (ev) => { if (ev.pointerId !== id) return; el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); };
          el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
        };
        el.addEventListener('pointerdown', onDown, true); return () => { el.classList.remove('eg-drag'); el.removeEventListener('pointerdown', onDown, true); };
      };
      const undo = [drag(grid, 'buttons')]; if (stickEl) undo.push(drag(stickEl, 'stick')); if (padEl) undo.push(drag(padEl, 'stick'));
      const bar = document.createElement('div'); bar.className = 'eg-tedit-bar';
      const range = (label, min, max, step, get, set) => { const l = document.createElement('label'); l.append(label); const r = document.createElement('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = get(); r.oninput = () => { set(+r.value); place(); }; l.append(r); return l; };
      const tog = document.createElement('label'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = L.floating !== false; cb.onchange = () => { L.floating = cb.checked; }; tog.append(cb, 'Stick follows my thumb');
      const mkBtn = (t, fn, primary) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (primary) b.className = 'primary'; b.onclick = fn; return b; };
      const done = () => { editing = false; undo.forEach((f) => f()); bar.remove(); layer.classList.remove('editing'); g.input._block(false); g.paused = wasPaused; g._last = performance.now(); g.savePrefs(); };
      bar.append(document.createTextNode('Drag the controls to move them'), range('Size', 0.7, 1.5, 0.05, () => L.size || 1, (v) => { L.size = v; }), range('See-through', 0.3, 1, 0.05, () => L.opacity ?? 0.85, (v) => { L.opacity = v; }));
      if (stickEl) bar.append(tog);
      bar.append(mkBtn('Reset', () => { delete L.stick; delete L.buttons; L.size = 1; L.opacity = 0.85; L.floating = true; cb.checked = true; bar.querySelectorAll('input[type=range]').forEach((r, i) => { r.value = i ? 0.85 : 1; }); place(); }), mkBtn('Done', done, true));
      for (const t of ['pointerdown', 'click', 'pointermove']) bar.addEventListener(t, (e) => e.stopPropagation());
      g.root.append(bar); api._done = done;
    },
    get editing() { return editing; },
  };
  g.touchUI = api;
  g.input.onDevice((d) => {
    if (!layer || editing || hiddenFor) return;
    if (d === 'controller' && P.touch !== 'on') { layer.classList.add('off'); g.input.touch = false; vin.stick.x = 0; vin.stick.y = 0; }
    else if (d === 'touch' && !off()) show();
  });
  if (off()) return;
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch' && !off()) show(); }, true);
  if (touchOnly() || P.touch === 'on') show();
}
