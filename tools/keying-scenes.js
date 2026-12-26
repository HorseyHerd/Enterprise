// Green-screen test shots for tools/test-keying.mjs (runs in the suite's page). Synthetic shots with a known true matte
// and true colors (a person with fine hair, a motion-blurred arm and a see-through glass panel in front of a green or
// blue screen), keyed by the app's own compositor, then scored against the truth.
import { Compositor } from '/src/apps/video/compositor.js';

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (u === 0) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

/** Premultiplied float RGBA from drawing on a canvas. */
function layer(W, H, draw) {
  const c = new OffscreenCanvas(W, H); const x = c.getContext('2d'); draw(x);
  const d = x.getImageData(0, 0, W, H).data; const o = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { const a = d[i * 4 + 3] / 255; o[i * 4] = d[i * 4] / 255 * a; o[i * 4 + 1] = d[i * 4 + 1] / 255 * a; o[i * 4 + 2] = d[i * 4 + 2] / 255 * a; o[i * 4 + 3] = a; }
  return o;
}
function over(dst, src) { for (let i = 0; i < dst.length; i += 4) { const k = 1 - src[i + 3]; dst[i] = src[i] + dst[i] * k; dst[i + 1] = src[i + 1] + dst[i + 1] * k; dst[i + 2] = src[i + 2] + dst[i + 2] * k; dst[i + 3] = src[i + 3] + dst[i + 3] * k; } }
function boxBlur1(a, W, H, r, horiz) {
  const o = new Float32Array(a.length);
  if (horiz) for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x <= r; x++) s += a[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { o[y * W + x] = s / (2 * r + 1); s += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
  else for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += a[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { o[y * W + x] = s / (2 * r + 1); s += a[Math.min(H - 1, y + r + 1) * W + x] - a[Math.max(0, y - r) * W + x]; } }
  return o;
}
const blur = (a, W, H, r) => boxBlur1(boxBlur1(boxBlur1(boxBlur1(a, W, H, r, true), W, H, r, false), W, H, r, true), W, H, r, false);

/**
 * kind: 'studio' (evenly lit green), 'home' (uneven green, shadow, wrinkles, strong spill, teal scarf), 'blue' (blue screen).
 * Returns { W, H, canvas (what the camera saw), alpha (true matte), fg (true colors, straight), kind }.
 */
export function makeScene(kind, W = 640, H = 360, seed = 7) {
  const r = rng(seed);
  const blue = kind === 'blue';
  const S0 = blue ? [0.10, 0.24, 0.80] : [0.17, 0.70, 0.26];
  const skin = '#d9a58a', shirt = '#5a6f8c', hair = '#3b2618', teal = '#26806c';
  // the subject, back to front
  const fg = new Float32Array(W * H * 4);
  over(fg, layer(W, H, (x) => { x.fillStyle = shirt; x.beginPath(); x.roundRect(W * 0.33, H * 0.6, W * 0.34, H * 0.5, 40); x.fill(); x.fillStyle = skin; x.fillRect(W * 0.465, H * 0.47, W * 0.07, H * 0.16); }));
  if (kind === 'home') over(fg, layer(W, H, (x) => { x.fillStyle = teal; x.beginPath(); x.moveTo(W * 0.4, H * 0.62); x.lineTo(W * 0.6, H * 0.62); x.lineTo(W * 0.56, H * 0.8); x.lineTo(W * 0.44, H * 0.8); x.closePath(); x.fill(); }));
  over(fg, layer(W, H, (x) => { x.fillStyle = skin; x.beginPath(); x.ellipse(W * 0.5, H * 0.38, W * 0.07, H * 0.13, 0, 0, Math.PI * 2); x.fill(); }));
  over(fg, layer(W, H, (x) => { x.fillStyle = hair; x.beginPath(); x.ellipse(W * 0.5, H * 0.31, W * 0.078, H * 0.105, 0, Math.PI, Math.PI * 2); x.fill(); x.fillRect(W * 0.422, H * 0.3, W * 0.012, H * 0.12); x.fillRect(W * 0.566, H * 0.3, W * 0.012, H * 0.12); }));
  // fine hair: thin curved strands (partly covering pixels)
  over(fg, layer(W, H, (x) => {
    x.lineCap = 'round';
    for (let i = 0; i < 70; i++) {
      const a0 = Math.PI * (1.05 + 0.9 * r()), R0x = W * 0.074, R0y = H * 0.1;
      const sx = W * 0.5 + Math.cos(a0) * R0x, sy = H * 0.31 + Math.sin(a0) * R0y; const len = 14 + 34 * r();
      const ex = sx + Math.cos(a0) * len + (r() - 0.5) * 18, ey = sy + Math.sin(a0) * len + (r() - 0.5) * 10;
      const cx = (sx + ex) / 2 + (r() - 0.5) * 24, cy = (sy + ey) / 2 + (r() - 0.5) * 16;
      x.strokeStyle = r() < 0.3 ? '#7a5638' : hair; x.lineWidth = 0.45 + r() * 0.9; x.beginPath(); x.moveTo(sx, sy); x.quadraticCurveTo(cx, cy, ex, ey); x.stroke();
    }
  }));
  // a hand moving fast: motion blur (a horizontal smear of the arm)
  {
    const arm = layer(W, H, (x) => { x.fillStyle = skin; x.beginPath(); x.roundRect(W * 0.2, H * 0.55, W * 0.14, H * 0.07, 14); x.fill(); x.beginPath(); x.ellipse(W * 0.2, H * 0.585, W * 0.028, H * 0.05, 0, 0, Math.PI * 2); x.fill(); });
    const n = 28, sm = new Float32Array(arm.length);
    for (let k = 0; k < n; k++) { const dx = Math.round(k * 1.6); for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) { const s = xx - dx; if (s < 0) continue; const i = (y * W + xx) * 4, j = (y * W + s) * 4; sm[i] += arm[j] / n; sm[i + 1] += arm[j + 1] / n; sm[i + 2] += arm[j + 2] / n; sm[i + 3] += arm[j + 3] / n; } }
    over(fg, sm);
  }
  // something see-through held up: a pale glass panel at 35%
  over(fg, layer(W, H, (x) => { x.globalAlpha = 0.35; x.fillStyle = '#cfd8e6'; x.fillRect(W * 0.7, H * 0.42, W * 0.12, H * 0.34); x.globalAlpha = 1; x.strokeStyle = '#e8eef5'; x.lineWidth = 2; x.strokeRect(W * 0.7, H * 0.42, W * 0.12, H * 0.34); }));
  const N = W * H, alpha = new Float32Array(N), F = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { const a = fg[i * 4 + 3]; alpha[i] = a; for (let c = 0; c < 3; c++) F[i * 3 + c] = a > 1e-4 ? Math.min(1, fg[i * 4 + c] / a) : 0; }
  // the light on the screen
  const L = new Float32Array(N);
  const home = kind === 'home';
  let shadow = null;
  if (home) { const sh = new Float32Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const sx = x - 38, sy = y - 12; if (sx >= 0 && sy >= 0) sh[y * W + x] = alpha[sy * W + sx]; } shadow = blur(sh, W, H, 9); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H; let l;
    if (home) {
      l = 0.62 + 0.5 * u * (0.85 + 0.15 * v); // brighter to the right
      const dx = u - 0.5, dy = v - 0.5; l *= 1 - 0.55 * (dx * dx + dy * dy) * 1.6; // darker corners
      l *= 1 + 0.06 * Math.sin(u * 23 + Math.sin(v * 7) * 2) * Math.sin(v * 5 + u * 3); // wrinkles
      l *= 1 - 0.42 * shadow[y * W + x]; // the subject's shadow on the screen
    } else l = 0.96 + 0.04 * Math.sin(u * 3.1 + v * 2.3);
    L[y * W + x] = l;
  }
  // green (or blue) light bouncing onto the subject, strongest at its edges
  const near = blur(alpha, W, H, 6);
  const spillG = home ? [0.14, 0.55] : [0.05, 0.22], sv = blue ? [-0.05, -0.02, 0.32] : [-0.07, 0.3, -0.06];
  const Fo = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const e = Math.max(0, Math.min(1, (1 - near[i]) * 2.2)); const k = (spillG[0] + spillG[1] * e) * Math.min(1.1, L[i]);
    for (let c = 0; c < 3; c++) Fo[i * 3 + c] = Math.max(0, Math.min(1, F[i * 3 + c] + k * sv[c]));
  }
  // what the camera records: subject over the lit screen, plus sensor noise
  const sigma = home ? 0.02 : 0.012;
  const cv = new OffscreenCanvas(W, H); const cx = cv.getContext('2d'); const img = cx.createImageData(W, H);
  for (let i = 0; i < N; i++) {
    const a = alpha[i];
    for (let c = 0; c < 3; c++) { const s = Math.min(1, S0[c] * L[i]); const o = a * Fo[i * 3 + c] + (1 - a) * s + gauss(r) * sigma; img.data[i * 4 + c] = Math.round(Math.max(0, Math.min(1, o)) * 255); }
    img.data[i * 4 + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  return { kind, W, H, canvas: cv, alpha, fg: F, screen: S0 };
}

/** The screen color the app's one-click Green screen picks (the frame's borders). */
export function autoKey(canvas) {
  const cv = new OffscreenCanvas(160, 90); const x = cv.getContext('2d', { willReadFrequently: true }); x.drawImage(canvas, 0, 0, 160, 90);
  const d = x.getImageData(0, 0, 160, 90).data; let r = 0, g = 0, b = 0, n = 0;
  for (let yy = 0; yy < 90; yy++) for (let xx = 0; xx < 160; xx++) { if (xx > 12 && xx < 148 && yy > 8) continue; const i = (yy * 160 + xx) * 4; const R = d[i], G = d[i + 1], B = d[i + 2]; if (G > R * 1.15 && G > B * 1.1 || B > R * 1.2 && B > G * 1.05) { r += R; g += G; b += B; n++; } }
  return n ? '#' + [r, g, b].map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') : '#22c34a';
}

let comp = null, compCanvas = null;
/** Key the shot with the app's compositor: returns its output over black and over white (RGBA bytes, top row first). */
export function keyShot(scene, effects) {
  const { W, H } = scene;
  if (!comp) { compCanvas = document.createElement('canvas'); comp = new Compositor(compCanvas, W, H); }
  if (comp.w !== W || comp.h !== H) comp.setSize(W, H);
  const L = { source: scene.canvas, sw: W, sh: H, key: 'kb:' + scene.kind, dynamic: true, transform: {}, fit: 'contain', effects };
  const grab = () => { const c = new OffscreenCanvas(W, H); const x = c.getContext('2d'); x.drawImage(compCanvas, 0, 0); return x.getImageData(0, 0, W, H).data; };
  comp.render(0, [L], { background: [0, 0, 0] }); const K = grab();
  comp.render(0, [L], { background: [1, 1, 1] }); const Wt = grab();
  return { K, Wt };
}

/** How far the result is from the truth. */
export function score(scene, out) {
  const { W, H, alpha, fg } = scene, { K, Wt } = out; const N = W * H;
  const BG = [0.92, 0.55, 0.18]; // an orange background shows green fringes and holes clearly
  const near = blur(alpha, W, H, 2);
  let sad = 0, bgRes = 0, bgN = 0, bgBad = 0, holes = 0, fgN = 0, fgBad = 0, edgeSad = 0, edgeN = 0, se = 0, seEdge = 0, seFg = 0, spill = 0;
  for (let i = 0; i < N; i++) {
    const kr = K[i * 4] / 255, kg = K[i * 4 + 1] / 255, kb = K[i * 4 + 2] / 255;
    const ap = Math.max(0, Math.min(1, 1 - ((Wt[i * 4] - K[i * 4]) + (Wt[i * 4 + 1] - K[i * 4 + 1]) + (Wt[i * 4 + 2] - K[i * 4 + 2])) / 765));
    const a = alpha[i]; const d = Math.abs(ap - a); sad += d;
    let e2 = 0; const kk = [kr, kg, kb];
    for (let c = 0; c < 3; c++) { const want = a * fg[i * 3 + c] + (1 - a) * BG[c], got = kk[c] + (1 - ap) * BG[c]; e2 += (want - got) ** 2; }
    se += e2;
    if (a === 0 && near[i] === 0) { bgN++; bgRes += ap; if (ap > 0.05) bgBad++; }
    else if (a >= 0.999 && near[i] >= 0.999) { fgN++; holes += 1 - ap; if (ap < 0.9) fgBad++; seFg += e2; if (ap > 0.5) { const fr = kr / ap, fgc = kg / ap, fb = kb / ap; spill += (fgc - (fr + fb) / 2) - (fg[i * 3 + 1] - (fg[i * 3] + fg[i * 3 + 2]) / 2); } }
    else { edgeN++; edgeSad += d; seEdge += e2; }
  }
  const rm = (s, n) => +(Math.sqrt(s / Math.max(1, n) / 3) * 255).toFixed(2);
  return {
    matte: +(sad / N * 100).toFixed(3), edge: +(edgeSad / Math.max(1, edgeN) * 100).toFixed(2),
    bgLeft: +(bgRes / Math.max(1, bgN) * 100).toFixed(2), bgBad: +(bgBad / Math.max(1, bgN) * 100).toFixed(2),
    holes: +(holes / Math.max(1, fgN) * 100).toFixed(2), fgBad: +(fgBad / Math.max(1, fgN) * 100).toFixed(2),
    rmse: rm(se, N), rmseEdge: rm(seEdge, edgeN), rmseFg: rm(seFg, fgN), spill: +(spill / Math.max(1, fgN) * 255).toFixed(2),
  };
}

/** A picture of the result over the orange background (and the source), as a PNG data URL. */
export async function picture(scene, out) {
  const { W, H } = scene, { K, Wt } = out; const c = new OffscreenCanvas(W * 2, H); const x = c.getContext('2d'); x.drawImage(scene.canvas, 0, 0);
  const img = x.createImageData(W, H); const BG = [0.92, 0.55, 0.18];
  for (let i = 0; i < W * H; i++) { const ap = Math.max(0, Math.min(1, 1 - ((Wt[i * 4] - K[i * 4]) + (Wt[i * 4 + 1] - K[i * 4 + 1]) + (Wt[i * 4 + 2] - K[i * 4 + 2])) / 765)); for (let ch = 0; ch < 3; ch++) img.data[i * 4 + ch] = Math.round(Math.min(255, K[i * 4 + ch] + (1 - ap) * BG[ch] * 255)); img.data[i * 4 + 3] = 255; }
  x.putImageData(img, W, 0);
  const b = await c.convertToBlob({ type: 'image/png' }); return await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
}

/** The mean recovered opacity where the true one is in between (hair, motion blur, glass): gamma moves this. */
export function seeThrough(scene, out) {
  const { alpha } = scene, { K, Wt } = out; let s = 0, n = 0;
  for (let i = 0; i < alpha.length; i++) { const a = alpha[i]; if (a <= 0.15 || a >= 0.85) continue; s += Math.max(0, Math.min(1, 1 - ((Wt[i * 4] - K[i * 4]) + (Wt[i * 4 + 1] - K[i * 4 + 1]) + (Wt[i * 4 + 2] - K[i * 4 + 2])) / 765)); n++; }
  return n ? s / n : 0;
}
