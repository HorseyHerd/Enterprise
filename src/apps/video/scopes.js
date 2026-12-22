// Video scopes for Enterprise Video and Effects: waveform, RGB parade, vectorscope and histogram of the frame
// in the preview, the tools colorists use to judge brightness and color by numbers instead of by eye.
import { h, clamp, makeCanvas } from '../../core/dom.js';
import { segmented, iconBtn } from '../../core/ui.js';

export const SCOPE_MODES = [
  { value: 'waveform', label: 'Waveform', tip: 'Brightness across the picture, left to right as in the frame. Bottom is black (0), top is white (100).' },
  { value: 'parade', label: 'Parade', tip: 'Red, green and blue side by side. In grey or white areas the three should line up at the same height.' },
  { value: 'vector', label: 'Vector', tip: 'Color: the angle is the hue, the distance from the middle is how strong it is. The dashed line is skin tone.' },
  { value: 'histogram', label: 'Histogram', tip: 'How many pixels have each brightness, from black on the left to white on the right.' },
];

const SW = 256, SH = 144; // the frame is measured at this size: plenty for scopes and fast enough to run while playing
const yuv = (r, g, b) => [-0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b]; // Cb, Cr (−0.5 … 0.5) from 0…1 RGB

export function createScopes(E) {
  let mode = localStorage.getItem('enterprise.scopes.mode') || 'waveform';
  const mid = makeCanvas(SW, SH); const mx = mid.getContext('2d'); // scales the frame down on the GPU
  const small = makeCanvas(SW, SH); const sx = small.getContext('2d', { willReadFrequently: true }); // then only this little copy is read back
  const off = makeCanvas(SW * 3, 256); const ox = off.getContext('2d');
  const cv = h('canvas.sc-canvas');
  const tip = h('div.sc-tip');
  const setTip = () => { tip.textContent = SCOPE_MODES.find((m) => m.value === mode)?.tip || ''; };
  const modeSel = segmented({ options: SCOPE_MODES.map((m) => ({ value: m.value, label: m.label, title: m.tip })), value: mode, onChange: (v) => { mode = v; localStorage.setItem('enterprise.scopes.mode', v); setTip(); draw(); } });
  const el = h('div.sc', h('div.sc-head', modeSel, h('div.spacer'), iconBtn('x', 'Hide scopes', () => api.hide(), { size: 'sm' })), h('div.sc-box', cv), tip);
  setTip();
  let last = 0, timer = 0;

  function pixels() {
    const src = E.engine.comp.canvas; if (!src.width) return null;
    mx.clearRect(0, 0, SW, SH); mx.drawImage(src, 0, 0, SW, SH);
    sx.clearRect(0, 0, SW, SH); sx.drawImage(mid, 0, 0); return sx.getImageData(0, 0, SW, SH).data;
  }
  function fit() {
    const dpr = Math.min(2, devicePixelRatio || 1); const r = cv.getBoundingClientRect();
    const W = Math.max(50, Math.round(r.width * dpr)), H = Math.max(50, Math.round(r.height * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    return { W, H, dpr };
  }
  function draw() {
    if (!el.isConnected || el.offsetParent === null) return;
    const d = pixels(); if (!d) return;
    const { W, H, dpr } = fit(); const x = cv.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#07080b'; x.fillRect(0, 0, W, H);
    x.font = `${Math.round(10 * dpr)}px Inter, system-ui, sans-serif`;
    if (mode === 'histogram') histogram(x, d, W, H, dpr);
    else if (mode === 'vector') vectorscope(x, d, W, H, dpr);
    else waveform(x, d, W, H, dpr, mode === 'parade');
  }

  // Waveform and parade: count how many pixels of each column land on each level, then light the counts up.
  function waveform(x, d, W, H, dpr, parade) {
    const cols = parade ? 3 : 1; const ow = SW * cols; const acc = new Uint16Array(ow * 256);
    for (let py = 0; py < SH; py++) for (let px = 0; px < SW; px++) {
      const i = (py * SW + px) * 4;
      if (!parade) { const v = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]); acc[(255 - v) * ow + px]++; }
      else for (let c = 0; c < 3; c++) acc[(255 - d[i + c]) * ow + c * SW + px]++;
    }
    const img = ox.createImageData(ow, 256); const o = img.data;
    const tint = parade ? [[255, 70, 70], [70, 235, 110], [80, 140, 255]] : [[200, 255, 215]];
    for (let y = 0; y < 256; y++) for (let X = 0; X < ow; X++) {
      const n = acc[y * ow + X]; if (!n) continue; const j = (y * ow + X) * 4;
      const k = 1 - Math.exp(-n * 0.45); const t = tint[parade ? Math.floor(X / SW) : 0];
      o[j] = t[0]; o[j + 1] = t[1]; o[j + 2] = t[2]; o[j + 3] = Math.round(40 + 215 * k);
    }
    ox.clearRect(0, 0, off.width, off.height); ox.putImageData(img, 0, 0);
    const pad = { l: Math.round(26 * dpr), r: Math.round(6 * dpr), t: Math.round(8 * dpr), b: Math.round(8 * dpr) };
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b; const gap = parade ? Math.round(6 * dpr) : 0; const cw = (pw - gap * (cols - 1)) / cols;
    // graticule first, the trace on top
    x.strokeStyle = 'rgba(255,255,255,.10)'; x.fillStyle = 'rgba(255,255,255,.38)'; x.lineWidth = 1; x.textAlign = 'right'; x.textBaseline = 'middle';
    for (const p of [0, 25, 50, 75, 100]) { const Y = Math.round(pad.t + (1 - p / 100) * ph) + 0.5; x.beginPath(); x.moveTo(pad.l, Y); x.lineTo(W - pad.r, Y); x.stroke(); x.fillText(String(p), pad.l - 5 * dpr, Y); }
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    for (let c = 0; c < cols; c++) x.drawImage(off, c * SW, 0, SW, 256, pad.l + c * (cw + gap), pad.t, cw, ph);
    if (parade) { x.textAlign = 'center'; x.textBaseline = 'top'; ['R', 'G', 'B'].forEach((l, c) => { x.fillStyle = ['#f87171', '#4ade80', '#60a5fa'][c]; x.fillText(l, pad.l + c * (cw + gap) + cw / 2, pad.t + 2 * dpr); }); }
  }

  function histogram(x, d, W, H, dpr) {
    const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < d.length; i += 4) { bins[0][d[i]]++; bins[1][d[i + 1]]++; bins[2][d[i + 2]]++; bins[3][Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++; }
    let top = 1; for (const b of bins) for (let i = 1; i < 255; i++) top = Math.max(top, b[i]);
    const pad = Math.round(8 * dpr), pw = W - 2 * pad, ph = H - 2 * pad - Math.round(12 * dpr), base = pad + ph;
    x.strokeStyle = 'rgba(255,255,255,.10)'; x.lineWidth = 1;
    for (const p of [0, 0.25, 0.5, 0.75, 1]) { const X = Math.round(pad + p * pw) + 0.5; x.beginPath(); x.moveTo(X, pad); x.lineTo(X, base); x.stroke(); }
    x.globalCompositeOperation = 'lighter';
    const colors = ['rgba(239,68,68,.55)', 'rgba(34,197,94,.55)', 'rgba(59,130,246,.62)', 'rgba(225,225,235,.28)'];
    bins.forEach((b, ci) => {
      x.fillStyle = colors[ci]; x.beginPath(); x.moveTo(pad, base);
      for (let i = 0; i < 256; i++) x.lineTo(pad + (i / 255) * pw, base - Math.min(1, Math.sqrt(b[i] / top)) * ph);
      x.lineTo(pad + pw, base); x.closePath(); x.fill();
    });
    x.globalCompositeOperation = 'source-over';
    const n = d.length / 4; const lo = bins[3][0] / n, hi = bins[3][255] / n;
    x.fillStyle = 'rgba(255,255,255,.4)'; x.textBaseline = 'bottom'; x.textAlign = 'left'; x.fillText('Black', pad, H - 2 * dpr); x.textAlign = 'right'; x.fillText('White', W - pad, H - 2 * dpr);
    x.fillStyle = '#f5b84a'; x.textBaseline = 'top';
    if (lo > 0.01) { x.textAlign = 'left'; x.fillText(`${Math.round(lo * 100)}% pure black`, pad + 2 * dpr, pad); }
    if (hi > 0.01) { x.textAlign = 'right'; x.fillText(`${Math.round(hi * 100)}% pure white`, W - pad - 2 * dpr, pad); }
  }

  function vectorscope(x, d, W, H, dpr) {
    const N = 256, LIM = 0.55; const acc = new Uint16Array(N * N);
    for (let i = 0; i < d.length; i += 4) {
      const [U, V] = yuv(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
      const gx = Math.round((U / (2 * LIM) + 0.5) * (N - 1)), gy = Math.round((0.5 - V / (2 * LIM)) * (N - 1)); acc[gy * N + gx]++;
    }
    const img = ox.createImageData(N, N); const o = img.data;
    for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
      const n = acc[gy * N + gx]; if (!n) continue; const j = (gy * N + gx) * 4;
      const U = (gx / (N - 1) - 0.5) * 2 * LIM, V = (0.5 - gy / (N - 1)) * 2 * LIM; // each dot in its own hue, brightened
      const r = 0.62 + 1.6 * V, g = 0.62 - 0.39 * U - 0.81 * V, b = 0.62 + 2.0 * U;
      const k = 1 - Math.exp(-n * 0.5);
      o[j] = clamp(r * 255, 60, 255); o[j + 1] = clamp(g * 255, 60, 255); o[j + 2] = clamp(b * 255, 60, 255); o[j + 3] = Math.round(70 + 185 * k);
    }
    ox.clearRect(0, 0, off.width, off.height); ox.putImageData(img, 0, 0);
    const R = (Math.min(W, H) / 2) - 8 * dpr; const cx = W / 2, cy = H / 2; const s = R / LIM; // UV → pixels
    x.strokeStyle = 'rgba(255,255,255,.14)'; x.lineWidth = 1;
    x.beginPath(); x.arc(cx, cy, 0.5 * s, 0, Math.PI * 2); x.stroke(); x.beginPath(); x.arc(cx, cy, 0.25 * s, 0, Math.PI * 2); x.stroke();
    x.beginPath(); x.moveTo(cx - R, cy); x.lineTo(cx + R, cy); x.moveTo(cx, cy - R); x.lineTo(cx, cy + R); x.stroke();
    // the skin tone line: every skin color, light or dark, falls close to it
    const [su, sv] = yuv(0.85, 0.62, 0.48); const L = Math.hypot(su, sv);
    x.strokeStyle = 'rgba(255,190,140,.6)'; x.setLineDash([5 * dpr, 4 * dpr]); x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (su / L) * 0.5 * s, cy - (sv / L) * 0.5 * s); x.stroke(); x.setLineDash([]);
    x.imageSmoothingEnabled = true; x.drawImage(off, 0, 0, N, N, cx - R, cy - R, 2 * R, 2 * R);
    // where the 75% color bars land
    x.textAlign = 'left'; x.textBaseline = 'middle';
    for (const [rgb, label, col] of [[[0.75, 0, 0], 'R', '#ef4444'], [[0.75, 0.75, 0], 'Yl', '#eab308'], [[0, 0.75, 0], 'G', '#22c55e'], [[0, 0.75, 0.75], 'Cy', '#06b6d4'], [[0, 0, 0.75], 'B', '#3b82f6'], [[0.75, 0, 0.75], 'Mg', '#d946ef']]) {
      const [U, V] = yuv(...rgb); const X = cx + U * s, Y = cy - V * s; const q = 4 * dpr;
      x.strokeStyle = col; x.strokeRect(X - q, Y - q, 2 * q, 2 * q); x.fillStyle = col; x.fillText(label, X + q + 3 * dpr, Y);
    }
  }

  /** Redraw after a frame is drawn: right away when paused, at most 8 times a second while playing. */
  function onFrame() {
    if (el.offsetParent === null) return;
    const now = performance.now(); const gap = E.engine.playing ? 125 : 0;
    if (now - last >= gap) { last = now; draw(); } else if (!timer) timer = setTimeout(() => { timer = 0; last = performance.now(); draw(); }, gap - (now - last));
  }
  new ResizeObserver(() => { if (api.visible) draw(); }).observe(cv);
  const api = {
    el, draw, onFrame,
    get visible() { return el.classList.contains('on'); },
    show() { el.classList.add('on'); localStorage.setItem('enterprise.scopes.on', '1'); api.onToggle?.(true); requestAnimationFrame(draw); },
    hide() { el.classList.remove('on'); localStorage.setItem('enterprise.scopes.on', '0'); api.onToggle?.(false); },
    toggle() { api.visible ? api.hide() : api.show(); },
  };
  return api;
}

export const SCOPES_CSS = `
.ed-preview-row { flex: 1; display: flex; min-height: 0; }
.ed-preview-row > .ed-preview { flex: 1; min-width: 0; }
.sc { display: none; width: 320px; flex: none; flex-direction: column; background: #0b0c10; border-left: 1px solid var(--line); min-height: 0; }
.sc.on { display: flex; }
.sc-head { display: flex; align-items: center; gap: 4px; padding: 6px; border-bottom: 1px solid rgba(255,255,255,.06); }
.sc-head .segmented button { padding: 0 7px; font-size: 11.5px; }
.sc-box { flex: 1; min-height: 120px; padding: 6px; display: flex; }
.sc-canvas { flex: 1; min-width: 0; width: 100%; height: 100%; display: block; border-radius: 4px; }
.sc-tip { padding: 6px 10px 8px; font-size: 11.5px; line-height: 1.35; color: rgba(255,255,255,.5); }
`;
