// Fast subject tracking for video: carries a selection mask from one frame to the next.
// The full segmentation (segment.js) runs on the first frame and now and then to re-anchor;
// in between, each frame costs a few milliseconds:
//   1. find how the subject moved (block matching on brightness, weighted by the mask),
//   2. shift the previous mask by that motion as a prior,
//   3. score every pixel with a color model of subject vs background learned from earlier frames,
//   4. combine, keep the part connected to the subject, and snap the edges to the image (guided filter).
import { boxBlur, guidedFilterColor, cleanMask, luminance } from './core.js';

const BINS = 16, B3 = BINS * BINS * BINS;
const binOf = (d, j) => ((d[j] >> 4) << 8) | ((d[j + 1] >> 4) << 4) | (d[j + 2] >> 4);

export class MaskTracker {
  /** w, h: size of the frames and masks (small, e.g. 320 px wide). */
  constructor(w, h) {
    this.w = w; this.h = h; this.n = w * h;
    this.fg = new Float32Array(B3); this.bg = new Float32Array(B3);
    this.mask = null; this.lum = null; this.area = 0;
  }

  /** Start from a known mask (0..1) on the first frame (ImageData w×h). */
  init(img, mask) {
    this.mask = Float32Array.from(mask); this.lum = luminance(img.data, this.n);
    this.fg.fill(0); this.bg.fill(0); this.learn(img, this.mask, 1);
    this.area = areaOf(this.mask); this.startArea = this.area;
  }

  /** Re-anchor on a fresh full segmentation: trust it, and refresh the color model. */
  reset(img, mask) { this.mask = Float32Array.from(mask); this.lum = luminance(img.data, this.n); this.learn(img, this.mask, 0.5); this.area = areaOf(this.mask); }

  /** Replace the current shape without relearning colors (e.g. after taking out what spread onto someone else). */
  setMask(mask) { this.mask = mask; this.area = areaOf(mask); }

  /** Color histograms of subject and background; rate 1 replaces, less blends with what was learned. */
  learn(img, mask, rate) {
    const d = img.data, { w, h } = this;
    // Background is learned mostly near the subject: the people and things right next to it are what it can be
    // mistaken for (a black dress beside dark jeans), not the far-off floor or sky.
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const pad = x1 < 0 ? 1e9 : Math.max(x1 - x0, y1 - y0) * 0.6 + 4;
    const lx0 = x0 - pad, ly0 = y0 - pad, lx1 = x1 + pad, ly1 = y1 + pad;
    const f = new Float32Array(B3), b = new Float32Array(B3); let nf = 0, nb = 0;
    for (let y = 0, i = 0; y < h; y++) {
      const nearY = y >= ly0 && y <= ly1;
      for (let x = 0; x < w; x++, i++) {
        const m = mask[i]; const k = binOf(d, i * 4);
        if (m > 0.85) { f[k]++; nf++; } else if (m < 0.15) { const wt = nearY && x >= lx0 && x <= lx1 ? 1 : 0.15; b[k] += wt; nb += wt; }
      }
    }
    if (nf < 20 || nb < 20) return;
    smooth3(f); smooth3(b);
    for (let k = 0; k < B3; k++) { this.fg[k] = this.fg[k] * (1 - rate) + (f[k] / nf) * rate; this.bg[k] = this.bg[k] * (1 - rate) + (b[k] / nb) * rate; }
  }

  /**
   * Track into the next frame. Returns {mask, confidence (0..1), dx, dy, lost}.
   * guide (identity.js, optional): keep = boxes the subject is in (null: anywhere), avoid = boxes of everyone else,
   * members = the subject's own boxes (own: also those not confirmed lately), crossing = someone else overlaps it.
   * move, lum (optional): the subject's motion (motion()) and this frame's brightness, when the caller found them already.
   */
  step(img, guide = null, move = null, lum0 = null) {
    const { w, h, n } = this; const d = img.data;
    const lum = lum0 || luminance(d, n);
    const prev = this.mask;
    // 1. Motion of the subject between frames.
    const { dx, dy } = move || this.motion(this.lum, lum, prev);
    // Work only in the region the subject can reach (much faster when it is a fraction of the frame).
    const reach = Math.max(3, Math.round(Math.max(w, h) * 0.035));
    const r = Math.max(2, Math.round(Math.min(w, h) * 0.02));
    let bx0 = w, by0 = h, bx1 = -1, by1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (prev[y * w + x] > 0.02) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < 0) { bx0 = 0; by0 = 0; bx1 = w - 1; by1 = h - 1; }
    const margin = reach * 2 + r * 2 + 2;
    const rx0 = Math.max(0, bx0 + dx - margin), ry0 = Math.max(0, by0 + dy - margin);
    const rx1 = Math.min(w - 1, bx1 + dx + margin), ry1 = Math.min(h - 1, by1 + dy + margin);
    const rw = rx1 - rx0 + 1, rh = ry1 - ry0 + 1, rn = rw * rh;
    // 2. Previous mask moved by that motion, softened to allow for shape changes.
    const shifted = new Float32Array(rn);
    for (let y = 0; y < rh; y++) {
      const sy = ry0 + y - dy; if (sy < 0 || sy >= h) continue;
      for (let x = 0; x < rw; x++) { const sx = rx0 + x - dx; if (sx >= 0 && sx < w) shifted[y * rw + x] = prev[sy * w + sx]; }
    }
    const prior = boxBlur(boxBlur(shifted, rw, rh, Math.max(1, reach >> 1)), rw, rh, Math.max(1, reach >> 1));
    const band = boxBlur(shifted, rw, rh, reach * 2); // where the subject can be this frame
    const dR = new Uint8ClampedArray(rn * 4);
    for (let y = 0; y < rh; y++) dR.set(d.subarray(((ry0 + y) * w + rx0) * 4, ((ry0 + y) * w + rx0 + rw) * 4), y * rw * 4);
    // 3 + 4. Color evidence and prior combined in log-odds (plus the guide: where the subject can be, and who it isn't).
    const G = guide ? guideOdds(guide, rx0, ry0, rw, rh) : null;
    const fg = this.fg, bg = this.bg;
    const score = new Float32Array(rn); let agree = 0, counted = 0;
    for (let i = 0, j = 0; i < rn; i++, j += 4) {
      if (band[i] < 0.01) continue;
      const k = binOf(dR, j); const pf = fg[k] + 1e-5, pb = bg[k] + 1e-5;
      const pp = Math.min(0.98, Math.max(0.02, prior[i]));
      let odds = Math.pow(pf / pb, 1.1) * Math.pow(pp / (1 - pp), 1.6);
      if (G && G[i]) odds *= Math.exp(G[i]);
      score[i] = odds / (1 + odds);
      if (band[i] > 0.05 && band[i] < 0.95) { counted++; if ((pf > pb) === (pp > 0.5)) agree++; }
    }
    // Keep the region connected to where the subject was (each selected person or animal, when the guide knows them),
    // fill holes, then snap edges to the frame.
    const seeds = [];
    const parts = guide?.members?.length ? guide.members.map((b) => ({ x0: b.x - rx0, y0: b.y - ry0, x1: b.x + b.w - rx0, y1: b.y + b.h - ry0 })) : [{ x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 }];
    for (const b of parts) {
      let sx = 0, sy = 0, cnt = 0, best = -1, bs = 0.5;
      const x0 = Math.max(0, Math.floor(b.x0)), y0 = Math.max(0, Math.floor(b.y0)), x1 = Math.min(rw, Math.ceil(b.x1)), y1 = Math.min(rh, Math.ceil(b.y1));
      for (let y = y0; y < y1; y++) for (let x = x0, i = y * rw + x0; x < x1; x++, i++) if (shifted[i] > 0.5) { sx += x; sy += y; cnt++; if (score[i] > bs) { bs = score[i]; best = i; } }
      if (!cnt) continue;
      const c = Math.round(sy / cnt) * rw + Math.round(sx / cnt);
      if (score[c] > 0.5) seeds.push(c); else if (best >= 0) seeds.push(best);
    }
    const binary = cleanMask(score, rw, rh, seeds);
    const soft = guidedFilterColor(dR, rw, rh, binary, r, 4e-4);
    const out = new Float32Array(n);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const v = (soft[y * rw + x] - 0.5) * 1.6 + 0.5; out[(ry0 + y) * w + rx0 + x] = v < 0 ? 0 : v > 1 ? 1 : v; }

    const area = areaOf(out);
    // Guard against losing the subject (or flooding the background): fall back to the moved mask.
    const lost = area < this.area * 0.35 || area > Math.max(this.area * 2.2, n * 0.02) + n * 0.02;
    let result = out;
    if (lost) { result = new Float32Array(n); for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) result[(ry0 + y) * w + rx0 + x] = shifted[y * rw + x]; }
    const confidence = (counted ? agree / counted : 0.5) * (lost ? 0.4 : 1);
    this.mask = result; this.lum = lum; this.area = lost ? this.area : area;
    if (!lost && confidence > 0.6 && !guide?.crossing) this.learn(img, result, 0.12); // adapt slowly to lighting and pose changes (not while someone overlaps it)
    return { mask: result, confidence, dx, dy, lost };
  }

  /** Mask-weighted block matching on brightness, coarse to fine. */
  motion(a, b, mask) {
    const { w, h } = this;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return { dx: 0, dy: 0 };
    const pad = 4; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    const area = (x1 - x0 + 1) * (y1 - y0 + 1); const step = Math.max(1, Math.floor(Math.sqrt(area / 900)));
    const pts = [], wts = [];
    for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) { pts.push(y * w + x); wts.push(mask[y * w + x] > 0.5 ? 1 : 0.25); }
    const R = Math.max(4, Math.round(Math.max(w, h) * 0.06));
    const cost = (dx, dy) => {
      let s = 0, ws = 0;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[k]; const x = (p % w) + dx, y = ((p / w) | 0) + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        s += Math.abs(b[y * w + x] - a[p]) * wts[k]; ws += wts[k];
      }
      return ws ? s / ws + (dx * dx + dy * dy) * 1e-5 : 1e9; // tiny bias toward small moves
    };
    let best = { dx: 0, dy: 0, c: cost(0, 0) };
    for (let dy = -R; dy <= R; dy += 3) for (let dx = -R; dx <= R; dx += 3) { const c = cost(dx, dy); if (c < best.c) best = { dx, dy, c }; }
    const c0 = best;
    for (let dy = c0.dy - 2; dy <= c0.dy + 2; dy++) for (let dx = c0.dx - 2; dx <= c0.dx + 2; dx++) { const c = cost(dx, dy); if (c < best.c) best = { dx, dy, c }; }
    return { dx: best.dx, dy: best.dy };
  }
}

/**
 * Log-odds to add per pixel of a region from a guide: strongly against far outside the subject's boxes (falling off
 * with distance), strongly against someone else's box, mildly where the subject and someone else overlap.
 */
function guideOdds(g, rx0, ry0, rw, rh) {
  const G = new Float32Array(rw * rh); let any = false;
  if (g.keep?.length) {
    any = true;
    const ks = g.keep.map((b) => ({ ...b, f: Math.max(3, 0.2 * Math.max(b.w, b.h)) }));
    for (let y = 0; y < rh; y++) {
      const Y = ry0 + y + 0.5;
      for (let x = 0; x < rw; x++) {
        const X = rx0 + x + 0.5; let t = Infinity;
        for (const b of ks) { const dx = Math.max(b.x - X, 0, X - b.x - b.w), dy = Math.max(b.y - Y, 0, Y - b.y - b.h); const v = (dx || dy ? Math.hypot(dx, dy) : 0) / b.f; if (v < t) t = v; }
        if (t > 0) G[y * rw + x] = -Math.min(9, t * 20);
      }
    }
  }
  for (const a of g.avoid || []) {
    const x0 = Math.max(0, Math.floor(a.x - rx0)), y0 = Math.max(0, Math.floor(a.y - ry0)), x1 = Math.min(rw, Math.ceil(a.x + a.w - rx0)), y1 = Math.min(rh, Math.ceil(a.y + a.h - ry0));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const X = rx0 + x + 0.5, Y = ry0 + y + 0.5;
      const mine = (g.own || g.members || []).some((b) => X >= b.x && X <= b.x + b.w && Y >= b.y && Y <= b.y + b.h);
      G[y * rw + x] += mine ? -1.2 : -7; any = true;
    }
  }
  return any ? G : null;
}

function areaOf(m) { let a = 0; for (let i = 0; i < m.length; i++) a += m[i]; return a; }

/** Blur a 16³ color histogram a little so nearby colors share evidence. */
function smooth3(hst) {
  const t = new Float32Array(B3);
  for (let axis = 0; axis < 3; axis++) {
    const stride = axis === 0 ? 1 : axis === 1 ? BINS : BINS * BINS;
    for (let k = 0; k < B3; k++) {
      const c = (k / stride | 0) % BINS; let s = hst[k] * 2, ws = 2;
      if (c > 0) { s += hst[k - stride]; ws++; } if (c < BINS - 1) { s += hst[k + stride]; ws++; }
      t[k] = s / ws;
    }
    hst.set(t);
  }
}

/** Overlap of two masks (intersection over union of the parts above 0.5). */
export function maskIoU(a, b) {
  let i = 0, u = 0;
  for (let k = 0; k < a.length; k++) { const x = a[k] > 0.5, y = b[k] > 0.5; if (x && y) i++; if (x || y) u++; }
  return u ? i / u : 0;
}
