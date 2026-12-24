// Selection brush: paint to add to a selection or take away from it (after AI Select, or any selection), with edges
// that snap to the picture, and an edge mode that works out soft edges for hair and fur.
// Shared by Enterprise Photo (a picture's selection) and Effects (a tracked subject on one video frame).
//
// Snapping: each stretch of the stroke is worked out in a small window around it, scaled so the brush is about
// twenty pixels across. The line the middle of the brush follows is surely in (or surely out, when removing); what
// the stroke can't reach keeps what it was. Everything in between goes to whichever side reaches it more cheaply, where
// crossing a change of color costs a lot (an edge-aware geodesic split). So the selection fills out to the edges of
// what you paint over and stops there, even when the brush overlaps the background. When the stroke ends, the edges
// it touched are fitted to the picture at full size (guided filter).
//
// Edge mode (hair, fur, fuzzy outlines): under the brush, each pixel's color is compared with the subject's color and
// the background's color right next to it; how far it sits between the two is how much of it is selected.
import { boxBlur, guidedFilterColor } from './core.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class SelectionBrush {
  /**
   * img: ImageData-like {data: RGBA bytes, width, height}. mask: Float32Array (width × height, 0..1), changed in place.
   * mode: 'add' | 'remove' | 'edges'. radius: brush radius in picture pixels. snap: follow edges (add/remove).
   * hardness: 0..1, for the plain brush (snap off).
   */
  constructor(img, mask, { mode = 'add', radius = 20, snap = true, hardness = 0.75 } = {}) {
    this.img = img; this.mask = mask; this.W = img.width; this.H = img.height;
    this.mode = mode; this.r = Math.max(1, radius); this.snap = snap; this.hardness = hardness;
    this.pending = []; this.dabs = []; this.last = null;
    this.box = null; // everything the stroke touched (picture pixels)
  }
  /** Paint at (x, y) in picture pixels; fills in dabs along the way from the last point. */
  add(x, y) {
    const step = Math.max(0.75, this.r * (this.mode === 'edges' ? 0.25 : 0.35));
    const l = this.last;
    if (!l) { this.dab(x, y); return; }
    const dx = x - l.x, dy = y - l.y, d = Math.hypot(dx, dy); if (d < step) return;
    const n = Math.floor(d / step); for (let k = 1; k <= n; k++) this.dab(l.x + (dx * k) / n, l.y + (dy * k) / n);
  }
  dab(x, y) { const p = { x, y }; this.pending.push(p); this.dabs.push(p); this.last = p; }
  /** Work out what was painted since the last call. Returns the changed area {x, y, w, h} or null. */
  apply() {
    if (!this.pending.length) return null;
    const dabs = this.pending; this.pending = [];
    const rect = this.mode === 'edges' ? this.edges(dabs) : this.snap ? this.snapPaint(dabs) : this.paint(dabs);
    if (rect) this.box = this.box ? union(this.box, rect) : rect;
    return rect;
  }
  /** Finish the stroke: fit the edges it changed to the picture. Returns the whole changed area or null. */
  end() {
    this.apply();
    if (this.box && this.snap && this.mode !== 'edges') this.fitEdges();
    return this.box;
  }

  /** Plain round brush (snap off): soft edge set by hardness. */
  paint(dabs) {
    const { W, H, r, mask } = this; const add = this.mode === 'add'; const hard = clamp(this.hardness, 0, 0.98);
    const rect = dabRect(dabs, r, W, H); if (!rect) return null;
    for (const p of dabs) {
      const x0 = Math.max(0, Math.floor(p.x - r)), x1 = Math.min(W - 1, Math.ceil(p.x + r)), y0 = Math.max(0, Math.floor(p.y - r)), y1 = Math.min(H - 1, Math.ceil(p.y + r));
      for (let y = y0; y <= y1; y++) for (let x = x0, i = y * W + x0; x <= x1; x++, i++) {
        const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) / r; if (d >= 1) continue;
        const a = d <= hard ? 1 : 1 - (d - hard) / (1 - hard);
        mask[i] = add ? Math.max(mask[i], a) : Math.min(mask[i], 1 - a);
      }
    }
    return rect;
  }

  /** Edge-aware add/remove (see the top of the file). */
  snapPaint(dabs) {
    const { W, H, r, mask, img } = this; const add = this.mode === 'add';
    const reach = r * 2; // how far past the stroke the selection may grow (or shrink) to meet an edge
    const rect = dabRect(dabs, reach + 2, W, H); if (!rect) return null;
    const k = Math.min(1, 10 / r); // work scale: the brush is about 20 work pixels across
    const w = Math.max(1, Math.ceil(rect.w * k)), h = Math.max(1, Math.ceil(rect.h * k)), n = w * h;
    // Average color (Lab) and selection of each work pixel.
    const { lab, sel } = sample(img, mask, rect, w, h);
    // Distance from each work pixel's center to the stroke, in picture pixels.
    const dist = new Float32Array(n).fill(1e9);
    for (const p of dabs) {
      const cx = (p.x - rect.x) * k, cy = (p.y - rect.y) * k, R = reach * k + 1;
      for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / k; const i = y * w + x; if (d < dist[i]) dist[i] = d;
      }
    }
    // Seeds: 1 = selected after this stroke, 0 = not; -1 = to work out.
    const seed = new Int8Array(n); const core = Math.max(1 / k, r * 0.15); // the line the brush's middle follows
    // Only what is clearly in (or out) counts as already decided: a soft fringe (from the last stretch of this
    // stroke, or hair) is worked out again, so a stroke can't creep across an edge a little at a time.
    const side = add ? 1 : 0;
    for (let i = 0; i < n; i++) {
      if (dist[i] <= core || (add ? sel[i] >= 0.98 : sel[i] <= 0.02)) seed[i] = side; // adding never takes away, removing never adds
      else if (dist[i] >= reach) seed[i] = sel[i] >= 0.5 ? 1 : 0; // out of reach: stays as it was
      else seed[i] = -1;
    }
    const label = geodesicSplit(w, h, lab, seed);
    // What changes: the brush's middle line, and the undecided work pixels that went the stroke's way.
    const want = new Float32Array(n);
    for (let i = 0; i < n; i++) if (dist[i] <= core || (seed[i] < 0 && label[i] === side)) want[i] = 1;
    // Back to picture pixels, fading out at the edge of the stroke's reach.
    const fade = Math.max(1, r * 0.25);
    for (let y = 0; y < rect.h; y++) {
      const py = rect.y + y, wy = (y + 0.5) * k - 0.5;
      for (let x = 0; x < rect.w; x++) {
        const i = py * W + rect.x + x; const wx = (x + 0.5) * k - 0.5;
        const dm = bilinear(dist, w, h, wx, wy); if (dm >= reach) continue;
        const v = bilinear(want, w, h, wx, wy) * clamp((reach - dm) / fade, 0, 1);
        if (v <= 0) continue;
        mask[i] = add ? Math.max(mask[i], v) : Math.min(mask[i], 1 - v);
      }
    }
    return rect;
  }

  /** Fit the edges the stroke changed to the picture (guided filter), at full size or close to it. */
  fitEdges() {
    const { W, H, mask, img } = this; const b = grow(this.box, Math.ceil(this.r * 0.5), W, H);
    const s = Math.min(1, 900 / Math.max(b.w, b.h)); const w = Math.max(1, Math.round(b.w * s)), h = Math.max(1, Math.round(b.h * s));
    // Only where this stroke could have changed something: edges elsewhere (an AI Select's hair, say) stay as they are.
    const near = new Uint8Array(w * h); const R = this.r * 2 * s + 1;
    for (const p of this.dabs) {
      const cx = (p.x - b.x) * s, cy = (p.y - b.y) * s;
      for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(h - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= R * R) near[y * w + x] = 1;
    }
    const { rgba, sel } = sampleRGBA(img, mask, b, w, h);
    const rad = Math.max(2, Math.round(Math.min(6, this.r * s * 0.2)));
    const q = guidedFilterColor(rgba, w, h, sel, rad, 4e-4);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      if (!near[Math.min(h - 1, Math.floor(y * s)) * w + Math.min(w - 1, Math.floor(x * s))]) continue;
      const i = (b.y + y) * W + b.x + x; const m = mask[i];
      if (m <= 0.002 || m >= 0.998) { // keep what's surely in or out, unless it borders the other side here
        const sx = (x + 0.5) * s - 0.5, sy = (y + 0.5) * s - 0.5; const sm = bilinear(sel, w, h, sx, sy); if (sm <= 0.03 || sm >= 0.97) continue;
      }
      const v = bilinear(q, w, h, (x + 0.5) * s - 0.5, (y + 0.5) * s - 0.5);
      mask[i] = clamp((v - 0.5) * 1.5 + 0.5, 0, 1);
    }
  }

  /** Edge mode: soft edges for hair and fur under the brush (see the top of the file). */
  edges(dabs) {
    const { W, H, r, mask, img } = this; const d = img.data;
    const rect = dabRect(dabs, r * 2.6, W, H); if (!rect) return null;
    const w = rect.w, h = rect.h, n = w * h;
    const dist = new Float32Array(n).fill(1e9);
    for (const p of dabs) {
      const x0 = Math.max(0, Math.floor(p.x - r - rect.x)), x1 = Math.min(w - 1, Math.ceil(p.x + r - rect.x)), y0 = Math.max(0, Math.floor(p.y - r - rect.y)), y1 = Math.min(h - 1, Math.ceil(p.y + r - rect.y));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dd = Math.hypot(rect.x + x + 0.5 - p.x, rect.y + y + 0.5 - p.y); const i = y * w + x; if (dd < dist[i]) dist[i] = dd; }
    }
    // Known subject and background next to the brush: what is surely in or out, outside the painted band.
    const kf = new Float32Array(n), kb = new Float32Array(n); const cf = [new Float32Array(n), new Float32Array(n), new Float32Array(n)], cb = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (dist[i] < r) continue; const j = (rect.y + y) * W + rect.x + x; const m = mask[j]; const o = j * 4;
      if (m >= 0.9) { kf[i] = 1; cf[0][i] = d[o]; cf[1][i] = d[o + 1]; cf[2][i] = d[o + 2]; } else if (m <= 0.1) { kb[i] = 1; cb[0][i] = d[o]; cb[1][i] = d[o + 1]; cb[2][i] = d[o + 2]; }
    }
    const R = Math.max(2, Math.round(r * 1.3));
    const nf = boxBlur(boxBlur(kf, w, h, R), w, h, R), nb = boxBlur(boxBlur(kb, w, h, R), w, h, R);
    const F = cf.map((c) => boxBlur(boxBlur(c, w, h, R), w, h, R)), B = cb.map((c) => boxBlur(boxBlur(c, w, h, R), w, h, R));
    // How much of each pixel under the brush is subject: where its color sits between the two.
    const { rgba, sel: P } = sampleRGBA(img, mask, rect, w, h); let any = false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (dist[i] >= r || nf[i] < 1e-4 || nb[i] < 1e-4) continue;
      const o = i * 4;
      const f0 = F[0][i] / nf[i], f1 = F[1][i] / nf[i], f2 = F[2][i] / nf[i], b0 = B[0][i] / nb[i], b1 = B[1][i] / nb[i], b2 = B[2][i] / nb[i];
      const e0 = f0 - b0, e1 = f1 - b1, e2 = f2 - b2; const den = e0 * e0 + e1 * e1 + e2 * e2;
      // Where subject and background look alike, color can't tell them apart: leave those pixels as they were.
      const contrast = clamp((den - 400) / 1600, 0, 1); if (!contrast) continue;
      const a = clamp(((rgba[o] - b0) * e0 + (rgba[o + 1] - b1) * e1 + (rgba[o + 2] - b2) * e2) / den, 0, 1);
      // A color that is no mix of the two (a spot on the wall, a stripe in the fur) says nothing either.
      const q0 = rgba[o] - b0 - a * e0, q1 = rgba[o + 1] - b1 - a * e1, q2 = rgba[o + 2] - b2 - a * e2;
      const sure = contrast * clamp(1.5 - (q0 * q0 + q1 * q1 + q2 * q2) / (den * 0.2 + 300), 0, 1); if (!sure) continue;
      P[i] = P[i] * (1 - sure) + a * sure; any = true;
    }
    if (!any) return null;
    // Smooth out speckles without blurring strands: a guided filter keeps the result lined up with the picture.
    const Q = guidedFilterColor(rgba, w, h, P, Math.max(1, Math.round(r * 0.08)), 1.5e-3);
    const hard = 0.6;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; const dd = dist[i] / r; if (dd >= 1) continue;
      const j = (rect.y + y) * W + rect.x + x; const sAlpha = dd <= hard ? 1 : 1 - (dd - hard) / (1 - hard);
      mask[j] = mask[j] * (1 - sAlpha) + clamp(Q[i], 0, 1) * sAlpha;
    }
    return rect;
  }
}

/* ------------------------------ helpers ------------------------------ */
function dabRect(dabs, pad, W, H) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of dabs) { if (p.x < x0) x0 = p.x; if (p.y < y0) y0 = p.y; if (p.x > x1) x1 = p.x; if (p.y > y1) y1 = p.y; }
  const X0 = Math.max(0, Math.floor(x0 - pad)), Y0 = Math.max(0, Math.floor(y0 - pad)), X1 = Math.min(W, Math.ceil(x1 + pad)), Y1 = Math.min(H, Math.ceil(y1 + pad));
  return X1 > X0 && Y1 > Y0 ? { x: X0, y: Y0, w: X1 - X0, h: Y1 - Y0 } : null;
}
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
function grow(b, m, W, H) { const x = Math.max(0, b.x - m), y = Math.max(0, b.y - m); return { x, y, w: Math.min(W, b.x + b.w + m) - x, h: Math.min(H, b.y + b.h + m) - y }; }
function bilinear(a, w, h, x, y) {
  x = clamp(x, 0, w - 1); y = clamp(y, 0, h - 1); const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1); const fx = x - x0, fy = y - y0;
  return (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy;
}
// sRGB byte -> linear, then Lab (D65), for perceptual color differences.
const LIN = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
const fLab = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
/** Average color (Lab) and selection over each cell of a w × h grid laid over rect. */
function sample(img, mask, rect, w, h) {
  const W = img.width, d = img.data; const n = w * h;
  const acc = new Float32Array(n * 4); const cnt = new Float32Array(n); const sel = new Float32Array(n);
  const kx = w / rect.w, ky = h / rect.h;
  for (let y = 0; y < rect.h; y++) {
    const cy = Math.min(h - 1, Math.floor(y * ky)); const row = (rect.y + y) * W + rect.x;
    for (let x = 0; x < rect.w; x++) {
      const c = cy * w + Math.min(w - 1, Math.floor(x * kx)); const j = row + x, o = j * 4;
      acc[c * 4] += LIN[d[o]]; acc[c * 4 + 1] += LIN[d[o + 1]]; acc[c * 4 + 2] += LIN[d[o + 2]]; sel[c] += mask[j]; cnt[c]++;
    }
  }
  const lab = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const m = cnt[i] || 1; const r = acc[i * 4] / m, g = acc[i * 4 + 1] / m, b = acc[i * 4 + 2] / m; sel[i] /= m;
    const X = fLab((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047), Y = fLab(r * 0.2126729 + g * 0.7151522 + b * 0.072175), Z = fLab((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
    lab[i * 3] = 116 * Y - 16; lab[i * 3 + 1] = 500 * (X - Y); lab[i * 3 + 2] = 200 * (Y - Z);
  }
  return { lab, sel };
}
/** The picture (RGBA bytes) and selection over rect, resampled to w × h (box average when smaller). */
function sampleRGBA(img, mask, rect, w, h) {
  const W = img.width, d = img.data; const n = w * h;
  if (w === rect.w && h === rect.h) {
    const rgba = new Uint8ClampedArray(n * 4), sel = new Float32Array(n);
    for (let y = 0; y < h; y++) { const j = (rect.y + y) * W + rect.x; rgba.set(d.subarray(j * 4, (j + w) * 4), y * w * 4); sel.set(mask.subarray(j, j + w), y * w); }
    return { rgba, sel };
  }
  const acc = new Float32Array(n * 3), cnt = new Float32Array(n), sel = new Float32Array(n); const kx = w / rect.w, ky = h / rect.h;
  for (let y = 0; y < rect.h; y++) {
    const cy = Math.min(h - 1, Math.floor(y * ky)); const row = (rect.y + y) * W + rect.x;
    for (let x = 0; x < rect.w; x++) { const c = cy * w + Math.min(w - 1, Math.floor(x * kx)); const j = row + x, o = j * 4; acc[c * 3] += d[o]; acc[c * 3 + 1] += d[o + 1]; acc[c * 3 + 2] += d[o + 2]; sel[c] += mask[j]; cnt[c]++; }
  }
  const rgba = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) { const m = cnt[i] || 1; rgba[i * 4] = acc[i * 3] / m; rgba[i * 4 + 1] = acc[i * 3 + 1] / m; rgba[i * 4 + 2] = acc[i * 3 + 2] / m; rgba[i * 4 + 3] = 255; sel[i] /= m; }
  return { rgba, sel };
}

/**
 * Edge-aware split: every pixel with seed -1 takes the label (0 or 1) of the seed it reaches most cheaply, where a
 * step costs 1 plus the color difference (Lab) it crosses. Dijkstra from all seeds at once.
 */
export function geodesicSplit(w, h, lab, seed) {
  const n = w * h; const dist = new Float32Array(n).fill(Infinity); const label = Int8Array.from(seed);
  const heap = new MinHeap(n * 2);
  for (let i = 0; i < n; i++) {
    if (seed[i] < 0) continue;
    // Only seeds next to an undecided pixel matter; the rest can't be on a cheapest path.
    const x = i % w, y = (i / w) | 0;
    if ((x > 0 && seed[i - 1] < 0) || (x < w - 1 && seed[i + 1] < 0) || (y > 0 && seed[i - w] < 0) || (y < h - 1 && seed[i + w] < 0)) { dist[i] = 0; heap.push(i, 0); }
  }
  const step = (i, j) => { const a = i * 3, b = j * 3; const dl = lab[a] - lab[b], da = lab[a + 1] - lab[b + 1], db = lab[a + 2] - lab[b + 2]; return 1 + Math.sqrt(dl * dl + da * da + db * db) * 1.2; };
  while (heap.size) {
    const i = heap.pop(); const di = heap.lastKey; if (di > dist[i]) continue;
    const x = i % w, y = (i / w) | 0;
    for (let k = 0; k < 4; k++) {
      const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < w - 1 ? i + 1 : -1) : k === 2 ? (y > 0 ? i - w : -1) : (y < h - 1 ? i + w : -1);
      if (j < 0 || seed[j] >= 0) continue;
      const nd = di + step(i, j); if (nd < dist[j]) { dist[j] = nd; label[j] = label[i]; heap.push(j, nd); }
    }
  }
  for (let i = 0; i < n; i++) if (label[i] < 0) label[i] = 0;
  return label;
}
class MinHeap {
  constructor(cap) { this.ids = new Int32Array(cap); this.keys = new Float32Array(cap); this.size = 0; this.lastKey = 0; }
  push(id, key) {
    if (this.size >= this.ids.length) { const ids = new Int32Array(this.ids.length * 2), keys = new Float32Array(this.ids.length * 2); ids.set(this.ids); keys.set(this.keys); this.ids = ids; this.keys = keys; }
    let i = this.size++; const { ids, keys } = this;
    while (i > 0) { const p = (i - 1) >> 1; if (keys[p] <= key) break; ids[i] = ids[p]; keys[i] = keys[p]; i = p; }
    ids[i] = id; keys[i] = key;
  }
  pop() {
    const { ids, keys } = this; const top = ids[0]; this.lastKey = keys[0]; const n = --this.size;
    if (n > 0) {
      const id = ids[n], key = keys[n]; let i = 0;
      for (;;) { let c = i * 2 + 1; if (c >= n) break; if (c + 1 < n && keys[c + 1] < keys[c]) c++; if (keys[c] >= key) break; ids[i] = ids[c]; keys[i] = keys[c]; i = c; }
      ids[i] = id; keys[i] = key;
    }
    return top;
  }
}
