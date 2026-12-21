// Camera tracking: follows a few hundred small image features (corners) from frame to frame with pyramidal
// Lucas–Kanade optical flow, then fits how a flat surface moves (a homography, so things pinned to it keep the
// right perspective) or how the whole shot moves (for stabilizing) with RANSAC, which ignores points that do
// not agree, such as people walking through the shot. Plain math on grayscale frames, so it runs in a worker.
//
// This is a 2D / planar tracker: it pins flat things (text, images, video) to flat surfaces such as walls,
// floors, signs and screens. It does not reconstruct a 3D scene.

/* ---------- 3×3 matrices, column-major like WebGL: element (row r, column c) is m[c * 3 + r] ---------- */
export const I3 = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];
export function mul3(a, b) {
  const o = new Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  return o;
}
export function inv3(m) {
  const A = m[0], B = m[3], C = m[6], D = m[1], E = m[4], F = m[7], G = m[2], H = m[5], I = m[8];
  const c0 = E * I - F * H, c1 = F * G - D * I, c2 = D * H - E * G;
  const det = A * c0 + B * c1 + C * c2; if (!det || !isFinite(det)) return null;
  const k = 1 / det;
  return [c0 * k, c1 * k, c2 * k, (C * H - B * I) * k, (A * I - C * G) * k, (B * G - A * H) * k, (B * F - C * E) * k, (C * D - A * F) * k, (A * E - B * D) * k];
}
export function apply3(m, x, y) { const w = m[2] * x + m[5] * y + m[8]; return [(m[0] * x + m[3] * y + m[6]) / w, (m[1] * x + m[4] * y + m[7]) / w]; }
/** Change of coordinates: the same transform expressed after scaling x by sx and y by sy. */
export function rescale3(m, sx, sy) { return mul3(mul3([sx, 0, 0, 0, sy, 0, 0, 0, 1], m), [1 / sx, 0, 0, 0, 1 / sy, 0, 0, 0, 1]); }

/* ---------- Image pyramid ---------- */
export function toGray(rgba, n) {
  const g = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}
function blur121(src, w, h) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) { const l = src[r + (x ? x - 1 : 0)], c = src[r + x], rr = src[r + (x < w - 1 ? x + 1 : x)]; tmp[r + x] = (l + 2 * c + rr) * 0.25; } }
  for (let y = 0; y < h; y++) { const u = (y ? y - 1 : 0) * w, c = y * w, d = (y < h - 1 ? y + 1 : y) * w; for (let x = 0; x < w; x++) out[c + x] = (tmp[u + x] + 2 * tmp[c + x] + tmp[d + x]) * 0.25; }
  return out;
}
function downsample(src, w, h) {
  const w2 = (w + 1) >> 1, h2 = (h + 1) >> 1; const tmp = new Float32Array(w2 * h), out = new Float32Array(w2 * h2);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x2 = 0; x2 < w2; x2++) { const x = x2 * 2; const a = src[r + Math.max(0, x - 2)], b = src[r + Math.max(0, x - 1)], c = src[r + x], d = src[r + Math.min(w - 1, x + 1)], e = src[r + Math.min(w - 1, x + 2)]; tmp[y * w2 + x2] = (a + 4 * b + 6 * c + 4 * d + e) * 0.0625; }
  }
  for (let y2 = 0; y2 < h2; y2++) {
    const y = y2 * 2; const ra = Math.max(0, y - 2) * w2, rb = Math.max(0, y - 1) * w2, rc = y * w2, rd = Math.min(h - 1, y + 1) * w2, re = Math.min(h - 1, y + 2) * w2;
    for (let x = 0; x < w2; x++) out[y2 * w2 + x] = (tmp[ra + x] + 4 * tmp[rb + x] + 6 * tmp[rc + x] + 4 * tmp[rd + x] + tmp[re + x]) * 0.0625;
  }
  return { img: out, w: w2, h: h2 };
}
function gradients(img, w, h) {
  // Scharr operator: less noisy than plain differences, which keeps sub-pixel tracking steady.
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const u = (y - 1) * w, c = y * w, d = (y + 1) * w;
    for (let x = 1; x < w - 1; x++) {
      gx[c + x] = (3 * (img[u + x + 1] - img[u + x - 1]) + 10 * (img[c + x + 1] - img[c + x - 1]) + 3 * (img[d + x + 1] - img[d + x - 1])) / 32;
      gy[c + x] = (3 * (img[d + x - 1] - img[u + x - 1]) + 10 * (img[d + x] - img[u + x]) + 3 * (img[d + x + 1] - img[u + x + 1])) / 32;
    }
  }
  return { gx, gy };
}
export function buildPyramid(gray, w, h, levels) {
  const out = []; let img = blur121(gray, w, h), cw = w, ch = h;
  for (let L = 0; L < levels; L++) {
    out.push({ img, w: cw, h: ch, ...gradients(img, cw, ch) });
    if (L < levels - 1) { const d = downsample(img, cw, ch); img = d.img; cw = d.w; ch = d.h; }
  }
  return out;
}

/* ---------- Good features to track (Shi–Tomasi corners) ---------- */
function boxSum(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w; let s = 0;
    for (let x = -r; x <= r; x++) s += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { tmp[row + x] = s; s += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}
/**
 * Corners (points that can be followed in every direction), strongest first, spread over the frame and at least
 * minDist apart from each other and from the points already tracked (ex: [xs, ys]).
 */
export function detectCorners(level, { max = 200, minDist = 10, quality = 0.01, border = 8, ex = null } = {}) {
  const { w, h, gx, gy } = level; const n = w * h;
  const xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = gx[i], b = gy[i]; xx[i] = a * a; xy[i] = a * b; yy[i] = b * b; }
  const Sxx = boxSum(xx, w, h, 2), Sxy = boxSum(xy, w, h, 2), Syy = boxSum(yy, w, h, 2);
  const lam = new Float32Array(n); let top = 0;
  for (let i = 0; i < n; i++) { const a = Sxx[i], b = Sxy[i], c = Syy[i]; const v = (a + c) * 0.5 - Math.sqrt((a - c) * (a - c) * 0.25 + b * b); lam[i] = v; if (v > top) top = v; }
  const th = Math.max(top * quality, 25 * 25); // also ignore flat areas, whatever the strongest corner is
  const cand = [];
  for (let y = border; y < h - border; y++) for (let x = border; x < w - border; x++) {
    const i = y * w + x, v = lam[i]; if (v < th) continue;
    if (v < lam[i - 1] || v < lam[i + 1] || v < lam[i - w] || v < lam[i + w] || v < lam[i - w - 1] || v < lam[i - w + 1] || v < lam[i + w - 1] || v < lam[i + w + 1]) continue;
    cand.push(i);
  }
  cand.sort((a, b) => lam[b] - lam[a]);
  // Occupancy grid for the minimum distance, pre-filled with existing tracks.
  const cs = minDist, gw = Math.ceil(w / cs), gh = Math.ceil(h / cs); const grid = new Map();
  const put = (x, y) => { const k = Math.floor(y / cs) * gw + Math.floor(x / cs); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(x, y); };
  const free = (x, y) => {
    const cx = Math.floor(x / cs), cy = Math.floor(y / cs);
    for (let j = cy - 1; j <= cy + 1; j++) for (let i = cx - 1; i <= cx + 1; i++) {
      if (i < 0 || j < 0 || i >= gw || j >= gh) continue; const a = grid.get(j * gw + i); if (!a) continue;
      for (let k = 0; k < a.length; k += 2) { const dx = a[k] - x, dy = a[k + 1] - y; if (dx * dx + dy * dy < minDist * minDist) return false; }
    }
    return true;
  };
  if (ex) for (let k = 0; k < ex[0].length; k++) put(ex[0][k], ex[1][k]);
  // Two passes: first with a quota per region so points cover the whole frame, then fill up with the strongest.
  const BX = 8, BY = 6, quota = Math.ceil((max / (BX * BY)) * 1.6); const used = new Uint16Array(BX * BY);
  const out = [];
  for (let pass = 0; pass < 2 && out.length < max; pass++) {
    for (const i of cand) {
      if (out.length >= max) break; if (lam[i] < 0) continue;
      const x = i % w, y = (i / w) | 0; const b = Math.min(BY - 1, (y * BY / h) | 0) * BX + Math.min(BX - 1, (x * BX / w) | 0);
      if (pass === 0 && used[b] >= quota) continue;
      if (!free(x, y)) continue;
      put(x, y); out.push(x, y); used[b]++; lam[i] = -1;
    }
  }
  return out; // flat [x0, y0, x1, y1, …]
}

/* ---------- Pyramidal Lucas–Kanade ---------- */
/**
 * Follows points (xs, ys, level-0 pixels) from pyramid P to pyramid Q. Writes new positions to ox/oy and 1/0 to
 * ok. The window is (2·half+1)² pixels; motion up to about half·2^levels pixels per frame is found.
 */
export function lkTrack(P, Q, xs, ys, ox, oy, ok, { half = 6, iters = 10, eps = 0.02, minEig = 2, maxErr = 22 } = {}) {
  const levels = P.length, win = 2 * half + 1, N = win * win;
  const tI = new Float32Array(N), tX = new Float32Array(N), tY = new Float32Array(N);
  for (let k = 0; k < xs.length; k++) {
    let gX = 0, gY = 0, good = true, err = 0;
    for (let L = levels - 1; L >= 0 && good; L--) {
      const lp = P[L], lq = Q[L], w = lp.w, h = lp.h, sc = 1 / (1 << L);
      const ux = xs[k] * sc, uy = ys[k] * sc;
      // Template window around the point in P (bilinear weights are the same for the whole window).
      const x0 = ux - half, y0 = uy - half;
      if (x0 < 0 || y0 < 0 || x0 + win >= w - 1 || y0 + win >= h - 1) { if (L === 0) good = false; else { gX *= 2; gY *= 2; } continue; }
      const ix = Math.floor(x0), iy = Math.floor(y0), fx = x0 - ix, fy = y0 - iy;
      const a00 = (1 - fx) * (1 - fy), a10 = fx * (1 - fy), a01 = (1 - fx) * fy, a11 = fx * fy;
      let Gxx = 0, Gxy = 0, Gyy = 0, j = 0; const im = lp.img, GX = lp.gx, GY = lp.gy;
      for (let yy = 0; yy < win; yy++) {
        let i = (iy + yy) * w + ix;
        for (let xx = 0; xx < win; xx++, i++, j++) {
          tI[j] = im[i] * a00 + im[i + 1] * a10 + im[i + w] * a01 + im[i + w + 1] * a11;
          const gx = GX[i] * a00 + GX[i + 1] * a10 + GX[i + w] * a01 + GX[i + w + 1] * a11;
          const gy = GY[i] * a00 + GY[i + 1] * a10 + GY[i + w] * a01 + GY[i + w + 1] * a11;
          tX[j] = gx; tY[j] = gy; Gxx += gx * gx; Gxy += gx * gy; Gyy += gy * gy;
        }
      }
      const det = Gxx * Gyy - Gxy * Gxy;
      const lmin = ((Gxx + Gyy) * 0.5 - Math.sqrt((Gxx - Gyy) * (Gxx - Gyy) * 0.25 + Gxy * Gxy)) / N;
      if (lmin < minEig || det < 1e-9) { if (L === 0) good = false; else { gX *= 2; gY *= 2; } continue; }
      let vx = 0, vy = 0; const jm = lq.img;
      for (let it = 0; it < iters; it++) {
        const px = ux + gX + vx - half, py = uy + gY + vy - half;
        if (px < 0 || py < 0 || px + win >= w - 1 || py + win >= h - 1) { good = false; break; }
        const jx = Math.floor(px), jy = Math.floor(py), gx2 = px - jx, gy2 = py - jy;
        const b00 = (1 - gx2) * (1 - gy2), b10 = gx2 * (1 - gy2), b01 = (1 - gx2) * gy2, b11 = gx2 * gy2;
        let bx = 0, by = 0; j = 0; err = 0;
        for (let yy = 0; yy < win; yy++) {
          let i = (jy + yy) * w + jx;
          for (let xx = 0; xx < win; xx++, i++, j++) {
            const d = tI[j] - (jm[i] * b00 + jm[i + 1] * b10 + jm[i + w] * b01 + jm[i + w + 1] * b11);
            bx += d * tX[j]; by += d * tY[j]; err += d < 0 ? -d : d;
          }
        }
        const ex = (Gyy * bx - Gxy * by) / det, ey = (Gxx * by - Gxy * bx) / det;
        vx += ex; vy += ey;
        if (ex * ex + ey * ey < eps * eps) break;
      }
      if (!good) break;
      if (L > 0) { gX = 2 * (gX + vx); gY = 2 * (gY + vy); }
      else { ox[k] = ux + gX + vx; oy[k] = uy + gY + vy; if (err / N > maxErr) good = false; }
    }
    ok[k] = good ? 1 : 0;
  }
}

/* ---------- The tracker: keeps a set of numbered tracks alive across frames ---------- */
export class CamTracker {
  constructor(w, h, { maxPoints = 260 } = {}) {
    this.w = w; this.h = h; this.max = maxPoints;
    this.levels = Math.max(w, h) >= 480 ? 4 : 3;
    this.minDist = Math.max(6, Math.round(Math.max(w, h) / 48));
    this.half = Math.max(5, Math.round(Math.max(w, h) / 100));
    this.prev = null; this.ids = []; this.xs = []; this.ys = []; this.nextId = 0; this.frame = 0;
  }
  /** Starts from tracks already known on this frame (used to fill in frames that playback skipped). */
  seed(rgba, tracks) {
    const { w, h } = this; this.prev = buildPyramid(toGray(rgba, w * h), w, h, this.levels);
    this.ids = []; this.xs = []; this.ys = [];
    for (let k = 0; k < tracks.length; k += 3) { this.ids.push(tracks[k]); this.xs.push(tracks[k + 1]); this.ys.push(tracks[k + 2]); }
  }
  /** Adds the next frame (RGBA pixels). Returns this frame's tracks as a flat Float32Array [id, x, y, …]. */
  push(rgba, { detect = true } = {}) {
    const { w, h } = this; const pyr = buildPyramid(toGray(rgba, w * h), w, h, this.levels);
    let ids = [], xs = [], ys = [];
    const n = this.ids.length;
    if (this.prev && n) {
      const X = Float32Array.from(this.xs), Y = Float32Array.from(this.ys);
      const fx = new Float32Array(n), fy = new Float32Array(n), ok = new Uint8Array(n);
      const opts = { half: this.half };
      lkTrack(this.prev, pyr, X, Y, fx, fy, ok, opts);
      // Forward–backward check: follow each point back; if it does not land where it started, drop it.
      const bx = new Float32Array(n), by = new Float32Array(n), ok2 = new Uint8Array(n);
      lkTrack(pyr, this.prev, fx, fy, bx, by, ok2, opts);
      const m = this.half + 2;
      for (let k = 0; k < n; k++) {
        if (!ok[k] || !ok2[k]) continue;
        const dx = bx[k] - X[k], dy = by[k] - Y[k]; if (dx * dx + dy * dy > 1) continue;
        if (fx[k] < m || fy[k] < m || fx[k] > w - m || fy[k] > h - m) continue;
        ids.push(this.ids[k]); xs.push(fx[k]); ys.push(fy[k]);
      }
      // Two tracks that slid onto the same spot: keep the older one.
      const keep = dedupe(xs, ys, this.minDist * 0.5);
      ids = ids.filter((_, k) => keep[k]); xs = xs.filter((_, k) => keep[k]); ys = ys.filter((_, k) => keep[k]);
    }
    if (detect && (ids.length < this.max * 0.85 || (this.frame % 6 === 0 && ids.length < this.max))) {
      const add = detectCorners(pyr[0], { max: this.max - ids.length, minDist: this.minDist, border: this.half + 3, ex: [xs, ys] });
      for (let k = 0; k < add.length; k += 2) { ids.push(this.nextId++); xs.push(add[k]); ys.push(add[k + 1]); }
    }
    this.prev = pyr; this.ids = ids; this.xs = xs; this.ys = ys; this.frame++;
    const out = new Float32Array(ids.length * 3);
    for (let k = 0; k < ids.length; k++) { out[k * 3] = ids[k]; out[k * 3 + 1] = xs[k]; out[k * 3 + 2] = ys[k]; }
    return out;
  }
}
function dedupe(xs, ys, d) {
  const keep = new Uint8Array(xs.length).fill(1); const cs = Math.max(1, d); const grid = new Map(); const d2 = d * d;
  for (let k = 0; k < xs.length; k++) {
    const cx = Math.floor(xs[k] / cs), cy = Math.floor(ys[k] / cs); let clash = false;
    for (let j = cy - 1; j <= cy + 1 && !clash; j++) for (let i = cx - 1; i <= cx + 1 && !clash; i++) {
      const a = grid.get(j * 100003 + i); if (!a) continue;
      for (const o of a) { const dx = xs[o] - xs[k], dy = ys[o] - ys[k]; if (dx * dx + dy * dy < d2) { clash = true; break; } }
    }
    if (clash) { keep[k] = 0; continue; }
    const key = cy * 100003 + cx; let a = grid.get(key); if (!a) grid.set(key, (a = [])); a.push(k);
  }
  return keep;
}

/* ---------- Track data: every frame's points, packed into one binary blob ---------- */
const MAGIC = 0x314d4143; // "CAM1"
/**
 * Packs every frame's points (and, from version 2, each analyzed frame's timestamp relative to the clip's in-point,
 * which says exactly which video frame the points belong to) into one buffer.
 */
export function encodeTrack(frames, w, h, times = null) {
  const count = frames.length; let total = 0; for (const f of frames) total += f ? f.length : 0;
  const nt = times ? count : 0;
  const buf = new ArrayBuffer((8 + count + 1 + nt + total) * 4); const u = new Uint32Array(buf), f32 = new Float32Array(buf);
  u[0] = MAGIC; u[1] = 2; u[2] = count; u[3] = w; u[4] = h; u[5] = nt ? 1 : 0;
  const tbase = 8 + count + 1; for (let i = 0; i < nt; i++) f32[tbase + i] = times[i];
  let off = 0; const base = tbase + nt;
  for (let i = 0; i < count; i++) { u[8 + i] = off; const f = frames[i]; if (f) { f32.set(f, base + off); off += f.length; } }
  u[8 + count] = off;
  return buf;
}
export function decodeTrack(buf) {
  const u = new Uint32Array(buf), f32 = new Float32Array(buf);
  if (u[0] !== MAGIC) throw new Error('This camera track is damaged. Track the camera again.');
  const count = u[2], w = u[3], h = u[4], tbase = 8 + count + 1, nt = u[1] >= 2 && u[5] ? count : 0, base = tbase + nt;
  const frames = new Array(count);
  for (let i = 0; i < count; i++) frames[i] = f32.subarray(base + u[8 + i], base + u[8 + i + 1]);
  return { count, w, h, frames, times: nt ? Float64Array.from(f32.subarray(tbase, tbase + nt)) : null };
}
/** Frames playback skipped: points that exist on both sides get in-between positions. */
export function fillGaps(frames) {
  for (let i = 0; i < frames.length; i++) {
    if (frames[i]) continue;
    let a = i - 1; while (a >= 0 && !frames[a]) a--;
    let b = i + 1; while (b < frames.length && !frames[b]) b++;
    if (a < 0 && b >= frames.length) { frames[i] = new Float32Array(0); continue; }
    if (a < 0) { frames[i] = frames[b]; continue; } if (b >= frames.length) { frames[i] = frames[a]; continue; }
    const A = frames[a], B = frames[b], t = (i - a) / (b - a); const map = new Map();
    for (let k = 0; k < A.length; k += 3) map.set(A[k], k);
    const out = [];
    for (let k = 0; k < B.length; k += 3) { const j = map.get(B[k]); if (j == null) continue; out.push(B[k], A[j + 1] + (B[k + 1] - A[j + 1]) * t, A[j + 2] + (B[k + 2] - A[j + 2]) * t); }
    frames[i] = Float32Array.from(out);
  }
  return frames;
}

/* ---------- Robust model fitting ---------- */
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function solveLinear(A, b, n) {
  // Gaussian elimination with partial pivoting on an n×n system (A row-major, modified in place).
  for (let c = 0; c < n; c++) {
    let p = c, best = Math.abs(A[c * n + c]);
    for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > best) { best = v; p = r; } }
    if (best < 1e-12) return null;
    if (p !== c) { for (let k = 0; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[p * n + k]; A[p * n + k] = t; } const t = b[c]; b[c] = b[p]; b[p] = t; }
    for (let r = c + 1; r < n; r++) { const f = A[r * n + c] / A[c * n + c]; if (!f) continue; for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]; b[r] -= f * b[c]; }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k]; x[r] = s / A[r * n + r]; }
  return x;
}
function normalizer(pts, idx) {
  let cx = 0, cy = 0; for (const i of idx) { cx += pts[2 * i]; cy += pts[2 * i + 1]; } cx /= idx.length; cy /= idx.length;
  let d = 0; for (const i of idx) d += Math.hypot(pts[2 * i] - cx, pts[2 * i + 1] - cy); d /= idx.length;
  const s = d > 1e-9 ? Math.SQRT2 / d : 1; return { s, cx, cy };
}
/** Homography (least squares, Hartley-normalized DLT) mapping src[idx] → dst[idx]; src/dst are flat [x, y, …]. */
export function fitHomography(src, dst, idx) {
  if (idx.length < 4) return null;
  const a = normalizer(src, idx), b = normalizer(dst, idx);
  const M = new Float64Array(64), v = new Float64Array(8); const r = new Float64Array(8);
  for (const i of idx) {
    const x = (src[2 * i] - a.cx) * a.s, y = (src[2 * i + 1] - a.cy) * a.s, u = (dst[2 * i] - b.cx) * b.s, w = (dst[2 * i + 1] - b.cy) * b.s;
    for (const [row, rhs] of [[[x, y, 1, 0, 0, 0, -x * u, -y * u], u], [[0, 0, 0, x, y, 1, -x * w, -y * w], w]]) {
      for (let p = 0; p < 8; p++) { r[p] = row[p]; v[p] += row[p] * rhs; }
      for (let p = 0; p < 8; p++) { const rp = r[p]; if (!rp) continue; for (let q = 0; q < 8; q++) M[p * 8 + q] += rp * r[q]; }
    }
  }
  const h = solveLinear(M, v, 8); if (!h) return null;
  const Hn = [h[0], h[3], h[6], h[1], h[4], h[7], h[2], h[5], 1]; // column-major
  const Ta = [a.s, 0, 0, 0, a.s, 0, -a.s * a.cx, -a.s * a.cy, 1];
  const Tb = inv3([b.s, 0, 0, 0, b.s, 0, -b.s * b.cx, -b.s * b.cy, 1]);
  const H = mul3(mul3(Tb, Hn), Ta); if (!H[8]) return null;
  for (let k = 0; k < 9; k++) H[k] /= H[8];
  return H.every(isFinite) ? H : null;
}
/** Affine transform (least squares) mapping src[idx] → dst[idx]. */
export function fitAffine(src, dst, idx) {
  if (idx.length < 3) return null;
  const M = new Float64Array(9), bx = new Float64Array(3), by = new Float64Array(3);
  for (const i of idx) { const r = [src[2 * i], src[2 * i + 1], 1]; for (let p = 0; p < 3; p++) { bx[p] += r[p] * dst[2 * i]; by[p] += r[p] * dst[2 * i + 1]; for (let q = 0; q < 3; q++) M[p * 3 + q] += r[p] * r[q]; } }
  const px = solveLinear(Float64Array.from(M), bx, 3), py = solveLinear(Float64Array.from(M), by, 3); if (!px || !py) return null;
  return [px[0], py[0], 0, px[1], py[1], 0, px[2], py[2], 1];
}
/** Similarity (move, turn, uniform scale; least squares) mapping src[idx] → dst[idx]. */
export function fitSimilarity(src, dst, idx) {
  if (idx.length < 2) return null;
  let pcx = 0, pcy = 0, qcx = 0, qcy = 0; for (const i of idx) { pcx += src[2 * i]; pcy += src[2 * i + 1]; qcx += dst[2 * i]; qcy += dst[2 * i + 1]; }
  const n = idx.length; pcx /= n; pcy /= n; qcx /= n; qcy /= n;
  let sxx = 0, sab = 0, sba = 0;
  for (const i of idx) { const px = src[2 * i] - pcx, py = src[2 * i + 1] - pcy, qx = dst[2 * i] - qcx, qy = dst[2 * i + 1] - qcy; sxx += px * px + py * py; sab += px * qx + py * qy; sba += px * qy - py * qx; }
  if (sxx < 1e-9) return [1, 0, 0, 0, 1, 0, qcx - pcx, qcy - pcy, 1];
  const a = sab / sxx, b = sba / sxx;
  return [a, b, 0, -b, a, 0, qcx - (a * pcx - b * pcy), qcy - (b * pcx + a * pcy), 1];
}
const FITS = { homography: [4, fitHomography], affine: [3, fitAffine], similarity: [2, fitSimilarity] };
function collinear(pts, idx) {
  for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length; b++) for (let c = b + 1; c < idx.length; c++) {
    const i = idx[a], j = idx[b], k = idx[c];
    const area = Math.abs((pts[2 * j] - pts[2 * i]) * (pts[2 * k + 1] - pts[2 * i + 1]) - (pts[2 * k] - pts[2 * i]) * (pts[2 * j + 1] - pts[2 * i + 1]));
    if (area < 4) return true;
  }
  return false;
}
/**
 * RANSAC: tries models from random minimal samples, keeps the one most points agree with (within thresh pixels),
 * then refits it to all of them. Returns { H, inliers: Uint8Array, count } or null.
 */
export function ransac(kind, src, dst, { thresh = 2, iters = 200, seed = 7 } = {}) {
  const [need, fit] = FITS[kind]; const n = src.length / 2; if (n < need) return null;
  const all = Array.from({ length: n }, (_, i) => i); const rand = rng(seed + n);
  const t2 = thresh * thresh; let best = null, bestCount = 0, bestIn = null;
  const count = (H, mark) => { let c = 0; for (let i = 0; i < n; i++) { const [x, y] = apply3(H, src[2 * i], src[2 * i + 1]); const dx = x - dst[2 * i], dy = y - dst[2 * i + 1]; const ok = dx * dx + dy * dy < t2; if (mark) mark[i] = ok ? 1 : 0; if (ok) c++; } return c; };
  if (n === need) { const H = fit(src, dst, all); if (!H) return null; const m = new Uint8Array(n); const c = count(H, m); return c === n ? { H, inliers: m, count: c } : null; }
  let maxIt = iters;
  for (let it = 0; it < maxIt; it++) {
    const s = []; while (s.length < need) { const i = (rand() * n) | 0; if (!s.includes(i)) s.push(i); }
    if (need >= 3 && (collinear(src, s) || collinear(dst, s))) continue;
    const H = fit(src, dst, s); if (!H) continue;
    const c = count(H);
    if (c > bestCount) {
      bestCount = c; best = H;
      const wr = c / n; const est = Math.log(1 - 0.995) / Math.log(Math.max(1e-9, 1 - wr ** need));
      maxIt = Math.min(iters, Math.max(12, Math.ceil(est)));
    }
  }
  if (!best || bestCount < need) return null;
  // Refit to everything that agrees, twice (the set can grow once the model is better).
  for (let r = 0; r < 2; r++) {
    bestIn = new Uint8Array(n); count(best, bestIn); const idx = all.filter((i) => bestIn[i]);
    const H = idx.length >= need ? fit(src, dst, idx) : null; if (!H) break; best = H;
  }
  bestIn = new Uint8Array(n); bestCount = count(best, bestIn);
  return bestCount >= need ? { H: best, inliers: bestIn, count: bestCount } : null;
}

/** Robust shift (median of the moves, refined on the points that agree), as a ransac()-style result. */
function shiftOnly(a, b, thresh) {
  const n = a.length / 2; const dx = [], dy = []; for (let i = 0; i < n; i++) { dx.push(b[2 * i] - a[2 * i]); dy.push(b[2 * i + 1] - a[2 * i + 1]); }
  const med = (v) => { const s = v.slice().sort((p, q) => p - q); return s[s.length >> 1]; };
  const mx = med(dx), my = med(dy); const inliers = new Uint8Array(n); let sx = 0, sy = 0, c = 0;
  for (let i = 0; i < n; i++) if (Math.hypot(dx[i] - mx, dy[i] - my) < thresh) { inliers[i] = 1; sx += dx[i]; sy += dy[i]; c++; }
  if (!c) return null;
  return { H: [1, 0, 0, 0, 1, 0, sx / c, sy / c, 1], inliers, count: c };
}

/* ---------- Pin to a surface ---------- */
function inPoly(q, x, y) {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) { const xi = q[2 * i], yi = q[2 * i + 1], xj = q[2 * j], yj = q[2 * j + 1]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
  return inside;
}
const mapQuad = (H, q) => { const o = []; for (let i = 0; i < 4; i++) o.push(...apply3(H, q[2 * i], q[2 * i + 1])); return o; };
const shrinkQuad = (q, k) => { let cx = 0, cy = 0; for (let i = 0; i < 4; i++) { cx += q[2 * i] / 4; cy += q[2 * i + 1] / 4; } return q.map((v, i) => (i % 2 ? cy : cx) + (v - (i % 2 ? cy : cx)) * k); };
/** Exact homography taking the unit square's corners… to quad q (used to rebuild smoothed transforms). */
function quadToQuad(a, b) { return fitHomography(a, b, [0, 1, 2, 3]); }

/**
 * How a flat surface moves through the shot. quad: the surface's outline at frame ref (4 corners, track pixels).
 * Returns per-frame homographies (frame ref → frame f, track pixels), how many points supported each frame,
 * and how many points the surface had to start with.
 */
export function solvePlane(track, ref, quad, { smooth = 0 } = {}) {
  const { frames, count, w, h } = track; const thresh = Math.max(1, (1.6 * Math.max(w, h)) / 640);
  const Hs = new Array(count), support = new Uint16Array(count); Hs[ref] = I3();
  const base = new Map(); let used = quad;
  const pick = (q) => { base.clear(); const f = frames[ref]; for (let k = 0; k < f.length; k += 3) if (inPoly(q, f[k + 1], f[k + 2])) base.set(f[k], [f[k + 1], f[k + 2]]); };
  pick(quad);
  if (base.size < 8) { used = shrinkQuad(quad, 1.6); pick(used); } // few details on the surface: use its surroundings too
  support[ref] = base.size;
  // The whole shot's motion between two frames: used while the surface is out of view.
  const globalStep = (fa, fb) => {
    const a = frames[fa], b = frames[fb], at = new Map(), src = [], dst = [];
    for (let k = 0; k < a.length; k += 3) at.set(a[k], k);
    for (let k = 0; k < b.length; k += 3) { const j = at.get(b[k]); if (j != null) { src.push(a[j + 1], a[j + 2]); dst.push(b[k + 1], b[k + 2]); } }
    const r = (src.length >= 16 && ransac('homography', src, dst, { thresh: thresh * 1.5, seed: fb })) || (src.length >= 4 && ransac('similarity', src, dst, { thresh: thresh * 2, seed: fb }));
    return r && r.count >= 4 ? r : null;
  };
  for (const dir of [1, -1]) {
    const plane = new Map(base), strikes = new Map(), trial = new Map(); let Hprev = I3();
    // New points get surface coordinates from the current fit, but only count once they have moved with the
    // surface for a few frames: a busy object passing in front cannot take over the fit.
    const recruit = (H, fr, q) => {
      const Hi = inv3(H); if (!Hi) return;
      for (let k = 0; k < fr.length; k += 3) { const id = fr[k]; if (!plane.has(id) && !trial.has(id) && !strikes.has(id) && inPoly(q, fr[k + 1], fr[k + 2])) trial.set(id, { pc: apply3(Hi, fr[k + 1], fr[k + 2]), n: 0 }); }
    };
    const review = (H, fr, tol) => {
      const seen = new Set();
      for (let k = 0; k < fr.length; k += 3) {
        const t = trial.get(fr[k]); if (!t) continue; seen.add(fr[k]);
        const [x, y] = apply3(H, t.pc[0], t.pc[1]); const dx = x - fr[k + 1], dy = y - fr[k + 2];
        if (dx * dx + dy * dy > tol * tol) { trial.delete(fr[k]); strikes.set(fr[k], 9); continue; }
        if (++t.n >= 4) { plane.set(fr[k], t.pc); trial.delete(fr[k]); }
      }
      for (const id of trial.keys()) if (!seen.has(id)) trial.delete(id); // lost before proving itself
    };
    for (let f = ref + dir; f >= 0 && f < count; f += dir) {
      const fr = frames[f], src = [], dst = [], ids = [];
      for (let k = 0; k < fr.length; k += 3) { const pc = plane.get(fr[k]); if (pc) { src.push(pc[0], pc[1]); dst.push(fr[k + 1], fr[k + 2]); ids.push(fr[k]); } }
      let H = null, r = null, used2 = ids;
      // 1) Enough of the surface in view: fit its full perspective directly (no drift).
      if (ids.length >= 12) { r = ransac('homography', src, dst, { thresh, seed: f }); if (r && r.count < 10) r = null; if (r) H = r.H; }
      // 2) Only a few of its points: update the last fit with a simpler motion between the two frames, which
      //    keeps the perspective instead of jumping to a flat fit.
      if (!H) {
        const pf = frames[f - dir], at = new Map(), a = [], b = [], ids2 = [];
        for (let k = 0; k < pf.length; k += 3) at.set(pf[k], k);
        for (let k = 0; k < fr.length; k += 3) { if (!plane.has(fr[k])) continue; const j = at.get(fr[k]); if (j == null) continue; a.push(pf[j + 1], pf[j + 2]); b.push(fr[k + 1], fr[k + 2]); ids2.push(fr[k]); }
        // The model depends on how much of the surface the points cover: a small cluster cannot tell turning or
        // tilting apart from noise, so it only moves the surface.
        let spread = 0;
        if (a.length) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < b.length; i += 2) { x0 = Math.min(x0, b[i]); x1 = Math.max(x1, b[i]); y0 = Math.min(y0, b[i + 1]); y1 = Math.max(y1, b[i + 1]); } const qb = mapQuad(Hprev, used); const qw = Math.max(qb[0], qb[2], qb[4], qb[6]) - Math.min(qb[0], qb[2], qb[4], qb[6]), qh = Math.max(qb[1], qb[3], qb[5], qb[7]) - Math.min(qb[1], qb[3], qb[5], qb[7]); spread = Math.min((x1 - x0) / (qw || 1), (y1 - y0) / (qh || 1)); }
        let m = a.length >= 8 && spread > 0.4 ? ransac('affine', a, b, { thresh: thresh * 1.5, seed: f }) : null; if (m && m.count < 6) m = null;
        if (!m && a.length >= 3 && spread > 0.2) { m = ransac('similarity', a, b, { thresh: thresh * 2, seed: f }); if (m && m.count < 3) m = null; }
        if (!m && a.length >= 1) m = shiftOnly(a, b, thresh * 2);
        if (m) { H = mul3(m.H, Hprev); r = m; used2 = ids2; }
      }
      if (H) { // a sudden jump of the outline means a bad fit: keep the last good one
        const a = mapQuad(H, used), b = mapQuad(Hprev, used); let jump = 0; for (let i = 0; i < 8; i++) jump = Math.max(jump, Math.abs(a[i] - b[i]));
        if (!a.every(isFinite) || jump > 0.25 * Math.max(w, h)) { H = null; r = null; }
      }
      support[f] = r ? r.count : 0;
      // 3) Surface out of view: carry it along with the whole shot's motion.
      let carried = false;
      if (!H) { const g = globalStep(f - dir, f); H = g ? mul3(g.H, Hprev) : Hprev; carried = !!g && g.count >= 12; }
      const q = shrinkQuad(mapQuad(H, used), 0.92);
      if (r) {
        // Points that keep disagreeing are not on the surface (people, reflections): stop using them.
        for (let i = 0; i < used2.length; i++) { const id = used2[i]; if (r.inliers[i]) { strikes.delete(id); continue; } const s = (strikes.get(id) || 0) + 1; if (s >= 2) plane.delete(id); strikes.set(id, s); }
        review(H, fr, thresh * 1.5); recruit(H, fr, q); // new points keep it tracking after the first ones leave
      } else if (carried) { review(H, fr, thresh * 3); recruit(H, fr, q); } // may re-lock when the surface returns
      Hs[f] = H; Hprev = H;
    }
  }
  // Optional smoothing of the outline over time. Off by default: a pinned element must follow camera shake exactly.
  if (smooth > 0 && count > 2) {
    const corners = Hs.map((H) => mapQuad(H, quad)); const K = [1, 4, 6, 4, 1];
    for (let f = 0; f < count; f++) {
      if (f === ref) continue;
      const sm = new Array(8).fill(0); let ws = 0;
      for (let d = -2; d <= 2; d++) {
        // Past either end of the shot, reflect through the end point so steady motion is not pulled back.
        const g = f + d, wgt = K[d + 2]; ws += wgt;
        for (let i = 0; i < 8; i++) sm[i] += wgt * (g < 0 ? 2 * corners[0][i] - corners[Math.min(count - 1, -g)][i] : g >= count ? 2 * corners[count - 1][i] - corners[Math.max(0, 2 * (count - 1) - g)][i] : corners[g][i]);
      }
      const H = quadToQuad(quad, sm.map((v) => v / ws)); if (H) Hs[f] = H;
    }
  }
  return { H: Hs, support, points: base.size, w, h };
}

/* ---------- Stabilize ---------- */
function gaussSmooth(a, sigma) {
  const n = a.length; if (sigma < 0.5 || n < 3) return Float64Array.from(a);
  const r = Math.min(n - 1, Math.ceil(sigma * 3)); const k = []; for (let d = -r; d <= r; d++) k.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, ws = 0;
    for (let d = -r; d <= r; d++) {
      let j = i + d; if (j < 0) j = -j; if (j >= n) j = 2 * (n - 1) - j; j = Math.max(0, Math.min(n - 1, j)); // mirror at the ends
      s += a[j] * k[d + r]; ws += k[d + r];
    }
    out[i] = s / ws;
  }
  return out;
}
/**
 * Smooths the camera's path. smooth: seconds (about how long a wobble must last to be kept as intended motion).
 * Returns per-frame corrections (track pixels, frame f → steadied frame) and the zoom that hides the moving edges.
 */
export function solveStabilize(track, { smooth = 1, fps = 30, maxZoom = 1.4 } = {}) {
  const { frames, count, w, h } = track; const thresh = Math.max(1, (2 * Math.max(w, h)) / 640);
  const X = new Float64Array(count), Y = new Float64Array(count), A = new Float64Array(count), S = new Float64Array(count);
  let C = I3();
  for (let f = 1; f < count; f++) {
    const prev = new Map(); const p = frames[f - 1], q = frames[f];
    for (let k = 0; k < p.length; k += 3) prev.set(p[k], k);
    const src = [], dst = [];
    for (let k = 0; k < q.length; k += 3) { const j = prev.get(q[k]); if (j != null) { src.push(p[j + 1], p[j + 2]); dst.push(q[k + 1], q[k + 2]); } }
    const r = src.length >= 6 ? ransac('similarity', src, dst, { thresh, seed: f }) : null;
    const M = r && r.count >= 4 ? r.H : I3();
    C = mul3(M, C);
    const ang = Math.atan2(C[1], C[0]); let a = ang; while (a - A[f - 1] > Math.PI) a -= 2 * Math.PI; while (a - A[f - 1] < -Math.PI) a += 2 * Math.PI;
    X[f] = C[6]; Y[f] = C[7]; A[f] = a; S[f] = Math.log(Math.hypot(C[0], C[1]) || 1);
  }
  const sig = Math.max(0, smooth * fps);
  const sX = gaussSmooth(X, sig), sY = gaussSmooth(Y, sig), sA = gaussSmooth(A, sig), sS = gaussSmooth(S, sig);
  const sim = (x, y, a, s) => { const k = Math.exp(s); return [k * Math.cos(a), k * Math.sin(a), 0, -k * Math.sin(a), k * Math.cos(a), 0, x, y, 1]; };
  const K = new Array(count); let zoom = 1;
  const cx = w / 2, cy = h / 2;
  for (let f = 0; f < count; f++) {
    const Ci = inv3(sim(X[f], Y[f], A[f], S[f])) || I3();
    K[f] = mul3(sim(sX[f], sY[f], sA[f], sS[f]), Ci);
    // Zoom (about the center) needed so the steadied frame still covers the picture.
    const Ki = inv3(K[f]); if (!Ki) continue;
    let lo = zoom, hi = maxZoom;
    const covers = (z) => { for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) { const [u, v] = apply3(Ki, cx + (x - cx) / z, cy + (y - cy) / z); if (u < -0.5 || v < -0.5 || u > w + 0.5 || v > h + 0.5) return false; } return true; };
    if (covers(lo)) continue; if (!covers(hi)) { zoom = maxZoom; continue; }
    for (let it = 0; it < 18; it++) { const m = (lo + hi) / 2; if (covers(m)) hi = m; else lo = m; }
    zoom = hi;
  }
  return { K, zoom, w, h };
}
