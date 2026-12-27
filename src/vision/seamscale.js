// Content-aware resizing: makes a picture narrower or wider (and shorter or taller) by taking out, or adding, the
// paths of pixels ("seams") that show least, so people and important shapes keep their proportions while plain
// areas (sky, walls, water, grass) give way. Seams are chosen by the edges their removal would create ("forward
// energy"), which keeps straight lines straight. They are found on a small copy of the picture; the result is a
// smooth map from each new column (and row) to the original, used on every layer at full size so that all layers
// stay lined up, and so that nothing loses sharpness.

const PROTECT = 1e5; // the cost of a seam through a protected pixel
const STANDOUT = 420; // the most a pixel that stands out from its surroundings adds (a strong edge costs about as much)

/** A soft blur (three box blurs) of one channel. */
function blur3(a, w, h, r) {
  const k = 1 / (2 * r + 1); const cur = Float32Array.from(a); const tmp = new Float32Array(w * h);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) { const o = y * w; let acc = 0; for (let x = -r; x <= r; x++) acc += cur[o + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { tmp[o + x] = acc * k; acc += cur[o + Math.min(w - 1, x + r + 1)] - cur[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { cur[y * w + x] = acc * k; acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
  }
  return cur;
}
function transpose(a, w, h) { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) o[x * h + y] = a[y * w + x]; return o; }

/** Take k seams out of a w × h picture, one after another. p0: the extra cost of each pixel. Returns where each
 * remaining pixel came from, and (when asked) the original column of each seam in each row. */
function carve(r0, g0, b0, p0, w, h, k, record) {
  const n = w * h; const r = Float32Array.from(r0), g = Float32Array.from(g0), b = Float32Array.from(b0); const p = p0 ? Float32Array.from(p0) : new Float32Array(n);
  const idx = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) idx[y * w + x] = x;
  const removed = record ? new Uint16Array(k * h) : null;
  const M = new Float64Array(n); const dir = new Int8Array(n); let cw = w;
  const diff = (i, j) => Math.abs(r[i] - r[j]) + Math.abs(g[i] - g[j]) + Math.abs(b[i] - b[j]);
  for (let s = 0; s < k && cw > 1; s++) {
    for (let y = 0; y < h; y++) {
      const o = y * w, up = o - w;
      for (let x = 0; x < cw; x++) {
        const i = o + x; const L = x > 0 ? i - 1 : i, R = x < cw - 1 ? i + 1 : i;
        const cU = diff(L, R); const pen = p[i];
        if (y === 0) { M[i] = cU + pen; dir[i] = 0; continue; }
        const U = up + x; let best = M[U] + cU, d = 0;
        if (x > 0) { const v = M[U - 1] + cU + diff(U, L); if (v < best) { best = v; d = -1; } }
        if (x < cw - 1) { const v = M[U + 1] + cU + diff(U, R); if (v < best) { best = v; d = 1; } }
        M[i] = best + pen; dir[i] = d;
      }
    }
    let bx = 0, bv = Infinity; const last = (h - 1) * w;
    for (let x = 0; x < cw; x++) if (M[last + x] < bv) { bv = M[last + x]; bx = x; }
    for (let y = h - 1; y >= 0; y--) {
      const o = y * w, i = o + bx, nx = bx + dir[i];
      if (record) removed[s * h + y] = idx[i];
      if (bx < cw - 1) { r.copyWithin(i, i + 1, o + cw); g.copyWithin(i, i + 1, o + cw); b.copyWithin(i, i + 1, o + cw); p.copyWithin(i, i + 1, o + cw); idx.copyWithin(i, i + 1, o + cw); }
      bx = nx;
    }
    cw--;
  }
  return { idx, removed, cw };
}

/** For each of the h rows of a w × h picture, the w2 source columns of a content-aware resize to width w2
 * (fractional where pixels are added). prot: the extra cost of each pixel (see planContentAware). */
export function seamMap(r, g, b, prot, w, h, w2) {
  const out = new Float32Array(h * w2);
  if (w2 === w) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w2 + x] = x; return out; }
  const stretch = (row, n, y) => {
    if (n === w2) { out.set(row.subarray(0, n), y * w2); return; }
    for (let x = 0; x < w2; x++) { const t = Math.max(0, Math.min(n - 1, ((x + 0.5) * n) / w2 - 0.5)); const i = Math.floor(t), j = Math.min(n - 1, i + 1); out[y * w2 + x] = row[i] + (row[j] - row[i]) * (t - i); }
  };
  if (w2 < w) {
    // Narrower: up to 80% of the width comes out as seams; any more is plain scaling.
    const k = Math.min(w - w2, Math.floor(w * 0.8)); const st = carve(r, g, b, prot, w, h, k, false); const row = new Float32Array(w - k);
    for (let y = 0; y < h; y++) { for (let x = 0; x < w - k; x++) row[x] = st.idx[y * w + x]; stretch(row, w - k, y); }
    return out;
  }
  // Wider: find the seams that would come out first, and double them (up to 60% more width; the rest is scaling).
  const k = Math.min(w2 - w, Math.floor(w * 0.6)); const st = k ? carve(r, g, b, prot, w, h, k, true) : null;
  const row = new Float32Array(w + k); const extra = new Uint8Array(w);
  for (let y = 0; y < h; y++) {
    extra.fill(0); for (let s = 0; s < k; s++) extra[st.removed[s * h + y]] = 1;
    let n = 0; for (let x = 0; x < w; x++) { row[n++] = x; if (extra[x]) row[n++] = Math.min(w - 1, x + 0.5); }
    stretch(row, n, y);
  }
  return out;
}

/** Plan a content-aware resize from W × H to W2 × H2, using `img` (ImageData: the picture at a small working
 * size) and, if given, `protect` (Float32Array at the working size: 1 where nothing should change). */
export function planContentAware(img, W, H, W2, H2, { protect = null } = {}) {
  const sw = img.width, sh = img.height, n = sw * sh, d = img.data;
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  // Transparent areas count as one flat color, so seams run through them freely.
  for (let i = 0, j = 0; i < n; i++, j += 4) { const a = d[j + 3] / 255; r[i] = d[j] * a; g[i] = d[j + 1] * a; b[i] = d[j + 2] * a; }
  // What stands out from its surroundings (a yellow sign on a blue sky) matters even where it is one flat color.
  const rad = Math.max(2, Math.round(Math.max(sw, sh) / 10)); const br = blur3(r, sw, sh, rad), bg = blur3(g, sw, sh, rad), bb = blur3(b, sw, sh, rad);
  const cost = new Float32Array(n);
  for (let i = 0; i < n; i++) { const dist = (Math.abs(r[i] - br[i]) + Math.abs(g[i] - bg[i]) + Math.abs(b[i] - bb[i])) / 255; cost[i] = Math.min(1, Math.max(0, dist - 0.08) * 1.6) * STANDOUT + (protect ? protect[i] * PROTECT : 0); }
  protect = cost;
  const sw2 = Math.max(1, Math.round((W2 * sw) / W)), sh2 = Math.max(1, Math.round((H2 * sh) / H));
  const mx = seamMap(r, g, b, protect, sw, sh, sw2);
  // The picture at its new width, for the second direction.
  const r2 = new Float32Array(sw2 * sh), g2 = new Float32Array(sw2 * sh), b2 = new Float32Array(sw2 * sh), p2 = protect ? new Float32Array(sw2 * sh) : null;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw2; x++) {
    const sx = mx[y * sw2 + x]; const x0 = Math.floor(sx), x1 = Math.min(sw - 1, x0 + 1), f = sx - x0; const i0 = y * sw + x0, i1 = y * sw + x1, o = y * sw2 + x;
    r2[o] = r[i0] + (r[i1] - r[i0]) * f; g2[o] = g[i0] + (g[i1] - g[i0]) * f; b2[o] = b[i0] + (b[i1] - b[i0]) * f; if (p2) p2[o] = Math.max(protect[i0], protect[i1]);
  }
  const my = seamMap(transpose(r2, sw2, sh), transpose(g2, sw2, sh), transpose(b2, sw2, sh), p2 ? transpose(p2, sw2, sh) : null, sh, sw2, sh2);
  return { W, H, W2, H2, sw, sh, sw2, sh2, mx, my };
}

/** Resample a canvas with a plan. amount (0–1): how much of the change is content-aware; the rest is plain
 * scaling, which can look more natural on busy pictures. Returns a new W2 × H2 canvas. */
export function applyContentAware(src, plan, amount = 1) {
  const { W, H, W2, H2, sh, sw2, sh2, mx, my } = plan; const sw = plan.sw;
  const sd = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const mid = new Uint8ClampedArray(W2 * H * 4); const pos = new Float32Array(Math.max(W2, H2));
  // 1. Width: each row of the result is taken from the same row of the original.
  const ky = sh / H, kx2 = sw2 / W2, kx = W / sw, lin = W / W2;
  for (let Y = 0; Y < H; Y++) {
    const yl = Math.max(0, Math.min(sh - 1, (Y + 0.5) * ky - 0.5)); const y0 = Math.floor(yl), y1 = Math.min(sh - 1, y0 + 1), fy = yl - y0; const a0 = y0 * sw2, a1 = y1 * sw2;
    for (let X = 0; X < W2; X++) {
      const xl = Math.max(0, Math.min(sw2 - 1, (X + 0.5) * kx2 - 0.5)); const x0 = Math.floor(xl), x1 = Math.min(sw2 - 1, x0 + 1), fx = xl - x0;
      const p = mx[a0 + x0] + (mx[a0 + x1] - mx[a0 + x0]) * fx; const q = mx[a1 + x0] + (mx[a1 + x1] - mx[a1 + x0]) * fx;
      const seam = (p + (q - p) * fy + 0.5) * kx - 0.5, plain = (X + 0.5) * lin - 0.5;
      pos[X] = Math.max(0, Math.min(W - 1, plain + (seam - plain) * amount));
    }
    sampleLine(sd, Y * W * 4, 4, W, mid, Y * W2 * 4, 4, W2, pos);
  }
  // 2. Height: each column of the result is taken from the same column of step 1.
  const out = new ImageData(W2, H2); const od = out.data;
  const ky2 = sh2 / H2, kyf = H / sh, lin2 = H / H2;
  for (let X = 0; X < W2; X++) {
    const xl = Math.max(0, Math.min(sw2 - 1, (X + 0.5) * kx2 - 0.5)); const x0 = Math.floor(xl), x1 = Math.min(sw2 - 1, x0 + 1), fx = xl - x0; const c0 = x0 * sh2, c1 = x1 * sh2;
    for (let Y = 0; Y < H2; Y++) {
      const yl = Math.max(0, Math.min(sh2 - 1, (Y + 0.5) * ky2 - 0.5)); const y0 = Math.floor(yl), y1 = Math.min(sh2 - 1, y0 + 1), fy = yl - y0;
      const p = my[c0 + y0] + (my[c0 + y1] - my[c0 + y0]) * fy; const q = my[c1 + y0] + (my[c1 + y1] - my[c1 + y0]) * fy;
      const seam = (p + (q - p) * fx + 0.5) * kyf - 0.5, plain = (Y + 0.5) * lin2 - 0.5;
      pos[Y] = Math.max(0, Math.min(H - 1, plain + (seam - plain) * amount));
    }
    sampleLine(mid, X * 4, W2 * 4, H, od, X * 4, W2 * 4, H2, pos);
  }
  const c = document.createElement('canvas'); c.width = W2; c.height = H2; c.getContext('2d').putImageData(out, 0, 0); return c;
}

/** Read n2 pixels along a line at fractional positions (blending by coverage, so edges of transparent areas stay clean). */
function sampleLine(s, so, ss, n, d, dO, ds, n2, pos) {
  for (let k = 0; k < n2; k++) {
    const t = pos[k]; const i = Math.floor(t), f = t - i, j = Math.min(n - 1, i + 1);
    const a = so + i * ss, b = so + j * ss, o = dO + k * ds;
    const wa = (1 - f) * s[a + 3], wb = f * s[b + 3]; const al = wa + wb;
    if (al <= 0) { d[o] = d[o + 1] = d[o + 2] = d[o + 3] = 0; continue; }
    d[o] = (s[a] * wa + s[b] * wb) / al; d[o + 1] = (s[a + 1] * wa + s[b + 1] * wb) / al; d[o + 2] = (s[a + 2] * wa + s[b + 2] * wb) / al; d[o + 3] = al;
  }
}
