// Signatures and initials: draw one, type your name in a handwriting font, or use a photo of your signature
// (its paper background is removed). Saved signatures stay on this computer only.
import { h, clamp, uid, pickFiles, loadImage } from '../../core/dom.js';
import { modal, segmented, textInput, toggle, toast } from '../../core/ui.js';
import { settings } from '../../core/settings.js';
import { registerFonts, ensureFonts } from '../../core/fonts.js';

const KEY = 'pdf.signatures';
export const savedSignatures = (kind) => (settings.get(KEY) || []).filter((s) => !kind || s.kind === kind);
export function removeSignature(id) { settings.set(KEY, (settings.get(KEY) || []).filter((s) => s.id !== id)); }
function saveSignature(sig) { const all = (settings.get(KEY) || []).filter((s) => s.url !== sig.url); all.unshift(sig); settings.set(KEY, all.slice(0, 8)); }
const SCRIPTS = ['Great Vibes', 'Dancing Script', 'Caveat', 'Pacifico'];
const INKS = [['#111111', 'Black'], ['#1a3d8f', 'Blue'], ['#0b5d3b', 'Green']];

/** Crops a canvas to its ink (with a little margin) and returns {url, w, h}. */
function trimmed(c) {
  const x = c.getContext('2d'); const { width: W, height: H } = c; const d = x.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let k = 0; k < W; k++) if (d[(y * W + k) * 4 + 3] > 12) { if (k < x0) x0 = k; if (k > x1) x1 = k; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const m = Math.round(Math.max(W, H) * 0.02); x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W - 1, x1 + m); y1 = Math.min(H - 1, y1 + m);
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return { url: o.toDataURL('image/png'), w: o.width, h: o.height };
}

/** Opens the signature dialog. Resolves {url, w, h} or null. */
export function signatureDialog({ kind = 'signature', name = '' } = {}) {
  registerFonts(); ensureFonts(SCRIPTS);
  return new Promise((resolve) => {
    let done = false, mode = 'draw', ink = INKS[0][0], keep = true;
    // Draw
    const pad = h('canvas.sg-pad'); const ctx = pad.getContext('2d'); let strokes = [], cur = null;
    const sizePad = () => { const r = pad.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1; pad.width = Math.max(10, r.width * dpr); pad.height = Math.max(10, r.height * dpr); redraw(); };
    const redraw = () => {
      const dpr = window.devicePixelRatio || 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, pad.width, pad.height);
      ctx.strokeStyle = ink; ctx.fillStyle = ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const s of strokes) { // width follows speed, like a real pen
        if (s.length === 1) { ctx.beginPath(); ctx.arc(s[0][0], s[0][1], 1.4, 0, 7); ctx.fill(); continue; }
        for (let i = 1; i < s.length; i++) { const [ax, ay, at] = s[i - 1], [bx, by, bt] = s[i]; const v = Math.hypot(bx - ax, by - ay) / Math.max(1, bt - at); ctx.lineWidth = clamp(3.2 - v * 1.1, 1.1, 3.2); ctx.beginPath(); const mx0 = i > 1 ? (s[i - 2][0] + ax) / 2 : ax, my0 = i > 1 ? (s[i - 2][1] + ay) / 2 : ay; ctx.moveTo(mx0, my0); ctx.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2); ctx.stroke(); }
      }
      hint.style.display = strokes.length ? 'none' : '';
    };
    pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); const r = pad.getBoundingClientRect(); cur = [[e.clientX - r.left, e.clientY - r.top, e.timeStamp]]; strokes.push(cur); redraw(); });
    pad.addEventListener('pointermove', (e) => { if (!cur) return; const r = pad.getBoundingClientRect(); for (const ev of e.getCoalescedEvents?.() || [e]) cur.push([ev.clientX - r.left, ev.clientY - r.top, ev.timeStamp]); redraw(); });
    pad.addEventListener('pointerup', () => { cur = null; });
    const hint = h('div.sg-hint', kind === 'initials' ? 'Draw your initials here' : 'Sign here with your mouse, trackpad or pen');
    const drawPane = h('div.sg-pane', h('div.sg-padwrap', pad, hint, h('div.sg-line')), h('div.sg-row', h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { strokes = []; redraw(); } }, 'Clear'), h('button.btn.btn-ghost.btn-sm', { type: 'button', onclick: () => { strokes.pop(); redraw(); } }, 'Undo stroke')));
    // Type
    const nameIn = textInput({ value: kind === 'initials' ? (name.match(/\b\w/g) || []).join('').toUpperCase() : name, placeholder: kind === 'initials' ? 'Your initials' : 'Your full name' });
    let font = SCRIPTS[0]; const cards = h('div.sg-fonts');
    const drawCards = () => cards.replaceChildren(...SCRIPTS.map((f) => h('button', { type: 'button', class: 'sg-font' + (f === font ? ' on' : ''), style: { fontFamily: `"${f}", cursive`, color: ink }, onclick: () => { font = f; drawCards(); } }, nameIn.value || (kind === 'initials' ? 'AB' : 'Your Name'))));
    nameIn.addEventListener('input', drawCards); drawCards();
    const typePane = h('div.sg-pane', nameIn, cards);
    // Upload
    let upload = null; const upPrev = h('div.sg-up', 'Choose a photo or scan of your signature on white paper. Enterprise removes the paper so only the ink is left.');
    const pickUp = async () => {
      const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return;
      const img = await loadImage(URL.createObjectURL(f)); const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height); const px = d.data;
      // Paper is the bright part: estimate its brightness, then fade everything near it to transparent and tint the ink.
      const lum = []; for (let i = 0; i < px.length; i += 16) lum.push(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]); lum.sort((a, b) => a - b);
      const paper = lum[Math.floor(lum.length * 0.6)], inkL = lum[Math.floor(lum.length * 0.02)]; const lo = inkL + (paper - inkL) * 0.25, hi = inkL + (paper - inkL) * 0.75;
      for (let i = 0; i < px.length; i += 4) { const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; const a = l <= lo ? 1 : l >= hi ? 0 : 1 - (l - lo) / (hi - lo); px[i + 3] = Math.round(a * 255); }
      x.putImageData(d, 0, 0); upload = trimmed(c);
      upPrev.replaceChildren(upload ? h('img', { src: upload.url, style: { maxWidth: '100%', maxHeight: '150px' } }) : 'No ink was found in that picture.');
    };
    const upPane = h('div.sg-pane', upPrev, h('button.btn.btn-sm', { type: 'button', onclick: pickUp }, 'Choose a picture…'));
    // Layout
    const panes = { draw: drawPane, type: typePane, upload: upPane }; const body = h('div.sg-body');
    const inkRow = h('div.sg-inks', INKS.map(([c, n]) => h('button', { type: 'button', class: 'sg-ink' + (c === ink ? ' on' : ''), title: n, style: { background: c }, onclick: (e) => { ink = c; inkRow.querySelectorAll('.sg-ink').forEach((b) => b.classList.toggle('on', b === e.currentTarget)); redraw(); drawCards(); } })));
    const show = (m) => { mode = m; body.replaceChildren(panes[m]); if (m === 'draw') requestAnimationFrame(sizePad); };
    const tabs = segmented({ options: [{ value: 'draw', label: 'Draw' }, { value: 'type', label: 'Type' }, { value: 'upload', label: 'Upload' }], value: 'draw', onChange: show });
    const finish = async () => {
      let out = null;
      if (mode === 'draw') { if (!strokes.length) { toast('Draw your ' + (kind === 'initials' ? 'initials' : 'signature') + ' first.', { kind: 'warn' }); return false; } out = trimmed(pad); }
      else if (mode === 'type') {
        const t = nameIn.value.trim(); if (!t) { toast('Type your name first.', { kind: 'warn' }); return false; }
        await ensureFonts([font]); const c = document.createElement('canvas'); const x = c.getContext('2d'); const size = 120; x.font = `${size}px "${font}"`;
        const w = Math.ceil(x.measureText(t).width + size); c.width = w; c.height = Math.ceil(size * 1.9); x.font = `${size}px "${font}"`; x.fillStyle = ink; x.textBaseline = 'middle'; x.fillText(t, size / 2, c.height / 2); out = trimmed(c);
      } else { if (!upload) { toast('Choose a picture of your signature first.', { kind: 'warn' }); return false; } out = upload; }
      if (!out) return false;
      if (keep) saveSignature({ id: uid('sig'), kind, ...out, created: Date.now() });
      done = true; resolve(out);
    };
    const m = modal({
      title: kind === 'initials' ? 'Add your initials' : 'Add your signature', icon: 'signature', width: 560, cls: 'sg-modal',
      body: h('div.stack', h('div.sg-top', tabs, inkRow), body, h('label.sg-keep', toggle({ value: true, onChange: (v) => { keep = v; } }), h('span', 'Save it on this computer for next time'))),
      actions: [{ label: 'Cancel', onClick: () => { done = true; resolve(null); } }, { label: 'Use it', primary: true, onClick: finish }],
      onClose: () => { if (!done) resolve(null); },
    });
    show('draw'); new ResizeObserver(() => { if (mode === 'draw') sizePad(); }).observe(pad);
    void m;
  });
}

export const SIGN_CSS = `
.sg-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.sg-inks { display: flex; gap: 6px; }
.sg-ink { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--bg-2); box-shadow: 0 0 0 1px var(--line-2); }
.sg-ink.on { box-shadow: 0 0 0 2px var(--accent); }
.sg-body { min-height: 230px; }
.sg-pane { display: flex; flex-direction: column; gap: 10px; }
.sg-padwrap { position: relative; height: 190px; border-radius: 10px; background: #fff; border: 1px solid var(--line-2); overflow: hidden; }
.sg-pad { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; cursor: crosshair; }
.sg-hint { position: absolute; left: 0; right: 0; top: 44%; text-align: center; color: #9aa0aa; font-size: 13px; pointer-events: none; }
.sg-line { position: absolute; left: 8%; right: 8%; bottom: 46px; border-bottom: 1.5px dashed #c8ccd4; pointer-events: none; }
.sg-row { display: flex; gap: 6px; justify-content: flex-end; }
.sg-fonts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sg-font { height: 78px; border-radius: 10px; background: #fff; border: 1px solid var(--line-2); font-size: 32px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 12px; }
.sg-font.on { box-shadow: 0 0 0 2px var(--accent); border-color: transparent; }
.sg-up { min-height: 150px; border-radius: 10px; border: 1.5px dashed var(--line-2); display: grid; place-items: center; text-align: center; padding: 16px; color: var(--text-3); background: #fff; }
.sg-keep { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text-2); }
`;
