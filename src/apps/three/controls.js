// On-screen controls for phones and tablets: a joystick to move, buttons to jump, run and shoot, and dragging the
// screen to look around. They press the same keys the keyboard does, so every behavior and script works with them.

const CSS = `
.eg-touch { position: absolute; inset: 0; pointer-events: none; z-index: 5; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.eg-stick { position: absolute; left: 28px; bottom: 28px; width: 136px; height: 136px; border-radius: 50%; background: rgba(16,20,28,0.32); border: 2px solid rgba(255,255,255,0.5); pointer-events: auto; touch-action: none; }
.eg-stick i { position: absolute; left: 50%; top: 50%; width: 58px; height: 58px; margin: -29px 0 0 -29px; border-radius: 50%; background: rgba(255,255,255,0.75); box-shadow: 0 2px 10px rgba(0,0,0,0.35); pointer-events: none; }
.eg-tbtns { position: absolute; right: 24px; bottom: 28px; display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 12px; pointer-events: none; }
.eg-tbtn { pointer-events: auto; touch-action: none; width: 78px; height: 78px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.55); background: rgba(16,20,28,0.42); color: #fff; font: 700 14px Inter, system-ui, sans-serif; text-shadow: 0 1px 3px rgba(0,0,0,0.6); padding: 0; }
.eg-tbtn.small { width: 60px; height: 60px; font-size: 12px; }
.eg-tbtn.on { background: rgba(255,255,255,0.85); color: #111; text-shadow: none; }
`;

/** Which on-screen controls a game needs, from the behaviors in its scene. */
export function touchPlan(doc) {
  const types = new Set((doc.objects || []).flatMap((o) => (o.behaviors || []).map((b) => b.type)));
  const buttons = [];
  if (types.has('player')) buttons.push({ key: 'space', label: 'Jump' });
  if (types.has('car')) buttons.push({ key: 'space', label: 'Brake' });
  if (types.has('shooter')) buttons.push({ key: 'f', label: 'Shoot' });
  if (types.has('player')) buttons.push({ key: 'shift', label: 'Run', small: true, toggle: true });
  if (types.has('car')) buttons.push({ key: 'r', label: 'Flip', small: true });
  const seen = new Set();
  return { move: types.has('player') || types.has('topdown') || types.has('car'), buttons: buttons.filter((b) => !seen.has(b.key) && seen.add(b.key)) };
}

const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* the finger already left */ } };

/** A phone or tablet with no mouse: show the controls straight away instead of on the first touch. */
export const touchOnly = () => { try { return matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches; } catch { return false; } };

/**
 * Sets up on-screen controls for a game. They appear on the first touch (or at once on touch-only devices),
 * unless the game's settings turn them off. Scripts can add their own with input.touchButton(key, label).
 */
export function setupTouchControls(g) {
  const vin = g.input._virtual; const plan = touchPlan(g.data.scene); const extra = [];
  let layer = null, column = null;
  const button = (b) => {
    const el = document.createElement('button'); el.type = 'button'; el.className = 'eg-tbtn' + (b.small ? ' small' : ''); el.textContent = b.label;
    let on = false, id = null;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); g.audio.unlock();
      if (b.toggle) { on = !on; el.classList.toggle('on', on); if (on) vin.down(b.key); else vin.up(b.key); return; }
      if (id != null) return; id = e.pointerId; capture(el, id); el.classList.add('on'); vin.down(b.key);
    });
    const up = (e) => { e.stopPropagation(); if (b.toggle || e.pointerId !== id) return; id = null; el.classList.remove('on'); vin.up(b.key); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    for (const t of ['click', 'pointermove']) el.addEventListener(t, (e) => e.stopPropagation());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  };
  const stick = () => {
    const base = document.createElement('div'); base.className = 'eg-stick'; const knob = document.createElement('i'); base.append(knob);
    const R = 54; let id = null, cx = 0, cy = 0;
    const set = (x, y) => {
      const len = Math.hypot(x, y); const k = len > R ? R / len : 1; x *= k; y *= k;
      knob.style.transform = `translate(${x}px, ${y}px)`;
      const dead = len < 7; vin.stick.x = dead ? 0 : x / R; vin.stick.y = dead ? 0 : -y / R;
    };
    base.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation(); g.audio.unlock(); if (id != null) return;
      id = e.pointerId; capture(base, id); const r = base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; set(e.clientX - cx, e.clientY - cy);
    });
    base.addEventListener('pointermove', (e) => { e.stopPropagation(); if (e.pointerId === id) { e.preventDefault(); set(e.clientX - cx, e.clientY - cy); } });
    const end = (e) => { e.stopPropagation(); if (e.pointerId !== id) return; id = null; set(0, 0); };
    base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
    base.addEventListener('click', (e) => e.stopPropagation());
    return base;
  };
  const show = () => {
    if (layer) return;
    if (!document.getElementById('eg-touch-style')) { const st = document.createElement('style'); st.id = 'eg-touch-style'; st.textContent = CSS; document.head.append(st); }
    layer = document.createElement('div'); layer.className = 'eg-touch';
    if (plan.move) layer.append(stick());
    column = document.createElement('div'); column.className = 'eg-tbtns'; layer.append(column);
    for (const b of [...plan.buttons, ...extra]) column.append(button(b));
    g.root.append(layer); g.input.touch = true;
  };
  g.input.touchButton = (key, label = key) => {
    const b = { key: String(key).toLowerCase(), label: String(label).slice(0, 12) };
    if (extra.some((x) => x.key === b.key) || plan.buttons.some((x) => x.key === b.key)) return;
    extra.push(b); if (column) column.append(button(b));
  };
  g.showTouchControls = show;
  if (g.settings.touchControls === false) return;
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') show(); }, true);
  if (touchOnly()) show();
}
