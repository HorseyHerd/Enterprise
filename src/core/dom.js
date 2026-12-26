// Small DOM + utility helpers shared by every Enterprise app.

/** Create an element. h('div.card#main', {onclick, style:{...}, dataset:{...}}, ...children) */
export function h(tag, props, ...children) {
  if (props == null || typeof props !== 'object' || props instanceof Node || Array.isArray(props)) {
    if (props != null) children.unshift(props);
    props = {};
  }
  let [name, ...rest] = tag.split(/(?=[.#])/);
  const el = name === 'svg' || props.svg ? document.createElementNS('http://www.w3.org/2000/svg', name || 'div') : document.createElement(name || 'div');
  for (const r of rest) {
    if (r[0] === '.') el.classList.add(r.slice(1)); else if (r[0] === '#') el.id = r.slice(1);
  }
  for (const k in props) {
    const v = props[k];
    if (v == null || v === false || k === 'svg') continue;
    if (k === 'class' || k === 'className') { for (const c of String(v).split(/\s+/)) if (c) el.classList.add(c); }
    else if (k === 'style') { if (typeof v === 'string') el.style.cssText = v; else for (const sk in v) { if (v[sk] == null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, v[sk]); else el.style[sk] = v[sk]; } }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'ref') v(el);
    else if (k in el && !(el instanceof SVGElement) && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function clear(el) { el.replaceChildren(); return el; } // removes all at once, so blur handlers fired by removed inputs cannot re-enter mid-way
export function on(el, ev, fn, opts) { el.addEventListener(ev, fn, opts); return () => el.removeEventListener(ev, fn, opts); }

export function debounce(fn, ms = 200) {
  let t; const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.flush = (...a) => { clearTimeout(t); fn(...a); }; d.cancel = () => clearTimeout(t); return d;
}
export function throttle(fn, ms = 50) {
  let last = 0, t, args;
  return (...a) => { args = a; const now = performance.now(); if (now - last >= ms) { last = now; fn(...args); } else { clearTimeout(t); t = setTimeout(() => { last = performance.now(); fn(...args); }, ms - (now - last)); } };
}
/** Run fn at most once per animation frame. */
export function rafThrottle(fn) {
  let queued = false, args;
  return (...a) => { args = a; if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fn(...args); }); } };
}

let _uid = 0;
export const uid = (p = 'id') => p + '_' + Date.now().toString(36) + (++_uid).toString(36) + Math.random().toString(36).slice(2, 6);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** 75.5 -> "1:15.50" ; with fps -> "1:15:12", timecode: frames counted at the whole-number rate (23.976 counts 0-23
 * and its timecode seconds are 1.001 real ones), so it agrees with video timecode at film and TV rates. */
export function fmtTime(sec, fps) {
  if (!isFinite(sec)) sec = 0;
  const neg = sec < 0; sec = Math.abs(sec);
  if (fps) { const base = Math.round(fps), n = Math.floor(sec * fps + 1e-6), s = Math.floor(n / base); return (neg ? '-' : '') + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ':' + String(n % base).padStart(2, '0'); }
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return (neg ? '-' : '') + m + ':' + String(s).padStart(2, '0') + '.' + String(Math.floor((sec % 1) * 100)).padStart(2, '0');
}
export function fmtBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return (n / 1024 ** i).toFixed(i ? 1 : 0) + ' ' + u[i];
}
export function fmtDate(t) {
  const d = new Date(t); const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

export function readFile(file, as = 'arrayBuffer') {
  if (as === 'arrayBuffer' && file.arrayBuffer) return file.arrayBuffer();
  if (as === 'text' && file.text) return file.text();
  return new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    if (as === 'dataURL') r.readAsDataURL(file); else if (as === 'text') r.readAsText(file); else r.readAsArrayBuffer(file);
  });
}
export const blobToDataURL = (b) => readFile(b, 'dataURL');
export async function dataURLToBlob(url) { return (await fetch(url)).blob(); }
export async function blobToBase64(b) { const u = await blobToDataURL(b); return u.slice(u.indexOf(',') + 1); }

/** Open the system file picker. Resolves File[] (empty if cancelled). */
export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, style: 'position:fixed;left:-9999px' });
    let done = false;
    input.onchange = () => { done = true; resolve([...input.files]); input.remove(); };
    // Detect cancel: focus returns to the window without change.
    window.addEventListener('focus', () => setTimeout(() => { if (!done) { resolve([]); input.remove(); } }, 800), { once: true });
    document.body.appendChild(input); input.click();
  });
}

export function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image(); img.decoding = 'async';
    img.onload = () => res(img); img.onerror = () => rej(new Error('Could not load image'));
    img.src = src instanceof Blob ? URL.createObjectURL(src) : src;
  });
}
export function makeCanvas(w, hgt) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hgt)); return c; }
export function canvasToBlob(c, type = 'image/png', q = 0.92) { return new Promise((r) => c.toBlob(r, type, q)); }
export function ctx2d(c, opts) { return c.getContext('2d', { willReadFrequently: true, ...opts }); }

/** Copy text to clipboard; resolves true on success. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = h('textarea', { value: text, style: 'position:fixed;left:-9999px' }); document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { } ta.remove(); return ok;
  }
}

/** Inject a stylesheet once per id. */
const _css = new Set();
export function injectCSS(id, css) {
  if (_css.has(id)) return; _css.add(id);
  document.head.appendChild(h('style', { dataset: { css: id } }, css));
}

/** Drag helper: calls move(dx, dy, e) and end(e) with pointer capture. */
export function drag(e, move, end) {
  const sx = e.clientX, sy = e.clientY; const target = e.currentTarget || e.target;
  try { target.setPointerCapture?.(e.pointerId); } catch { }
  const mv = (ev) => move(ev.clientX - sx, ev.clientY - sy, ev);
  const up = (ev) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); end?.(ev); };
  window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const mod = (e) => (isMac ? e.metaKey : e.ctrlKey);
export const kbd = (s) => isMac ? s.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : s;
export const isTyping = (e) => { const t = e.target; return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) && !t.readOnly; };

/** Simple string hash for cache keys. */
export function hash(str) { let h1 = 2166136261; for (let i = 0; i < str.length; i++) { h1 ^= str.charCodeAt(i); h1 = Math.imul(h1, 16777619); } return (h1 >>> 0).toString(36); }

export function downloadBlobLocal(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, style: 'display:none' });
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

export function hexToRgb(hex) {
  hex = hex.replace('#', ''); if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const n = parseInt(hex.slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r, g, b) { return '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join(''); }
export function cssColor(el, prop = 'color') { return getComputedStyle(el)[prop]; }

/**
 * Strip anything that can run code from an HTML fragment (scripts, frames, event handlers, javascript: URLs).
 * Used for user documents and slides, which may come from imported files or shared projects.
 */
const UNSAFE_TAGS = /^(script|style|iframe|frame|frameset|object|embed|applet|link|meta|base|form|input|button|textarea|select|option|noscript|template|svg|math|portal)$/i;
const URL_ATTRS = new Set(['href', 'src', 'xlink:href', 'action', 'formaction', 'poster', 'background', 'srcset', 'data']);
export function sanitizeHtml(html) {
  const t = document.createElement('template'); t.innerHTML = String(html ?? '');
  const walk = (node) => {
    for (const el of [...node.children]) {
      if (UNSAFE_TAGS.test(el.tagName)) { el.remove(); continue; }
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase(); const v = a.value.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
        if (n.startsWith('on') || n === 'srcdoc' || n === 'is' || (URL_ATTRS.has(n) && /^(javascript|vbscript|data:(?!image\/(png|jpe?g|gif|webp|avif)))/.test(v) && !(n === 'src' && v.startsWith('blob:')))) el.removeAttribute(a.name);
      }
      walk(el);
    }
  };
  walk(t.content); return t.innerHTML;
}
