// Enterprise Character: a classic color wheel. Hue goes round the circle and color strength grows from the
// middle out; a brightness slider sits under it, with ready-made swatches and a hex box. It opens as a small
// pop-up next to the color you clicked and changes the character live as you drag.
import { h } from '../../core/dom.js';

export function hsvToHex(hh, s, v) {
  const f = (n) => { const k = (n + hh / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
}
export function hexToHsv(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); const n = m ? parseInt(m[1], 16) : 0;
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let hh = 0; if (d) hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hh * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
const okHex = (v) => /^#[0-9a-f]{6}$/i.test(v || '');

/**
 * A color wheel control. opts: value (hex), swatches ([[hex, name]] or [hex]), onInput(hex) while dragging,
 * onChange(hex) when let go. Returns { el, set(hex) }.
 */
export function colorWheel({ value = '#888888', swatches = [], onInput, onChange, size = 188 } = {}) {
  let [hue, sat, val] = hexToHsv(okHex(value) ? value : '#888888');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const disc = h('canvas.charcw-disc', { width: size * dpr, height: size * dpr, style: { width: size + 'px', height: size + 'px' } });
  const knob = h('div.charcw-knob');
  const wheel = h('div.charcw-wheel', { style: { width: size + 'px', height: size + 'px' } }, disc, knob);
  const bright = h('input.charcw-bright', { type: 'range', min: 0, max: 100, step: 1, value: Math.round(val * 100), 'aria-label': 'Brightness' });
  const hex = h('input.charcw-hex', { value: hsvToHex(hue, sat, val), spellcheck: false, maxLength: 7, 'aria-label': 'Hex color' });
  const preview = h('span.charcw-prev');
  const sw = h('div.charcw-swatches');
  const el = h('div.charcw', wheel, h('div.charcw-row', h('span.charcw-lbl', 'Brightness'), bright), h('div.charcw-row', preview, hex), sw);

  // the disc is drawn once per brightness, pixel by pixel
  let drawnV = -1;
  function drawDisc() {
    if (Math.abs(drawnV - val) < 0.004) return; drawnV = val;
    const W = disc.width, x = disc.getContext('2d'); const img = x.createImageData(W, W); const R = W / 2;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const dx = i + 0.5 - R, dy = j + 0.5 - R; const r = Math.hypot(dx, dy) / R; const o = (j * W + i) * 4;
      if (r > 1.0) { img.data[o + 3] = 0; continue; }
      const a = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360; const c = hsvToHex(a, Math.min(1, r), val); const n = parseInt(c.slice(1), 16);
      img.data[o] = (n >> 16) & 255; img.data[o + 1] = (n >> 8) & 255; img.data[o + 2] = n & 255; img.data[o + 3] = r > 0.985 ? Math.round(255 * (1 - (r - 0.985) / 0.015)) : 255;
    }
    x.putImageData(img, 0, 0);
  }
  function paint() {
    drawDisc(); const c = hsvToHex(hue, sat, val);
    const a = (hue * Math.PI) / 180, R = size / 2; knob.style.left = R + Math.cos(a) * sat * R + 'px'; knob.style.top = R - Math.sin(a) * sat * R + 'px'; knob.style.background = c;
    bright.style.setProperty('--full', hsvToHex(hue, sat, 1)); preview.style.background = c;
    if (document.activeElement !== hex) hex.value = c;
    for (const b of sw.children) b.classList.toggle('on', b._hex === c);
    return c;
  }
  const fromPointer = (e) => {
    const r = disc.getBoundingClientRect(); const dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    hue = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360; sat = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    if (val < 0.08) { val = 0.6; bright.value = 60; }
  };
  wheel.addEventListener('pointerdown', (e) => {
    e.preventDefault(); wheel.setPointerCapture(e.pointerId); fromPointer(e); onInput?.(paint());
    const move = (ev) => { fromPointer(ev); onInput?.(paint()); };
    const up = () => { wheel.removeEventListener('pointermove', move); wheel.removeEventListener('pointerup', up); wheel.removeEventListener('pointercancel', up); onChange?.(paint()); };
    wheel.addEventListener('pointermove', move); wheel.addEventListener('pointerup', up); wheel.addEventListener('pointercancel', up);
  });
  bright.addEventListener('input', () => { val = +bright.value / 100; onInput?.(paint()); });
  bright.addEventListener('change', () => onChange?.(paint()));
  hex.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') hex.blur(); });
  hex.addEventListener('input', () => { let v = hex.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (okHex(v)) { [hue, sat, val] = hexToHsv(v); bright.value = Math.round(val * 100); paint(); onInput?.(v.toLowerCase()); } });
  hex.addEventListener('change', () => { let v = hex.value.trim(); if (!v.startsWith('#')) v = '#' + v; if (okHex(v)) onChange?.(v.toLowerCase()); else hex.value = hsvToHex(hue, sat, val); });
  for (const s of swatches) {
    const c = Array.isArray(s) ? s[0] : s; const name = Array.isArray(s) ? s[1] : c;
    const b = h('button.charcw-sw', { type: 'button', title: name, 'aria-label': name, style: { background: c }, onclick: () => { [hue, sat, val] = hexToHsv(c); bright.value = Math.round(val * 100); const v = paint(); onInput?.(v); onChange?.(v); } });
    b._hex = c.toLowerCase(); sw.appendChild(b);
  }
  if (!swatches.length) sw.remove();
  paint();
  return { el, set: (v) => { if (!okHex(v)) return; [hue, sat, val] = hexToHsv(v); bright.value = Math.round(val * 100); paint(); } };
}

let openPop = null;
/** Opens the color wheel beside an element. extra: { label, empty: { label, active } } offers "same as hair" or "automatic". */
export function openColorWheel(anchor, { value, swatches, title, onInput, onChange, empty } = {}) {
  closeColorWheel();
  const cw = colorWheel({ value: okHex(value) ? value : '#888888', swatches, onInput, onChange });
  const head = h('div.charcw-head', h('b', title || 'Color'), h('button.charcw-x', { type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => closeColorWheel() }, '×'));
  const pop = h('div.charcw-pop', { role: 'dialog', 'aria-label': title || 'Color' }, head, cw.el);
  if (empty) pop.appendChild(h('button.btn.btn-sm.charcw-empty', { type: 'button', class: empty.active ? 'on' : '', onclick: () => { empty.onPick?.(); closeColorWheel(); } }, empty.label));
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect(); const pw = pop.offsetWidth, ph = pop.offsetHeight;
  let x = r.right + 8, y = r.top - 20;
  if (x + pw > window.innerWidth - 8) x = Math.max(8, r.left - pw - 8);
  if (x < 8) x = 8; if (y + ph > window.innerHeight - 8) y = window.innerHeight - ph - 8; if (y < 8) y = 8;
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
  const away = (e) => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closeColorWheel(); };
  const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeColorWheel(); } };
  setTimeout(() => { document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', key, true); }, 0);
  openPop = { pop, off: () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key, true); } };
  return cw;
}
export function closeColorWheel() { if (!openPop) return; openPop.off(); openPop.pop.remove(); openPop = null; }
export const colorWheelOpen = () => !!openPop;

