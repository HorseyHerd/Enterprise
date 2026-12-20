// Image-processing primitives used by Enterprise's on-device vision tools.

export function toLab(data, n) {
  // sRGB (0..255) -> CIE Lab (D65). Returns Float32Array [L,a,b,...]
  const out = new Float32Array(n * 3);
  const lin = LIN_TABLE || (LIN_TABLE = buildLin());
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = lin[data[j]], g = lin[data[j + 1]], b = lin[data[j + 2]];
    let x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
    let y = r * 0.2126729 + g * 0.7151522 + b * 0.072175;
    let z = (r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883;
    x = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
    y = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
    z = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;
    out[i * 3] = 116 * y - 16; out[i * 3 + 1] = 500 * (x - y); out[i * 3 + 2] = 200 * (y - z);
  }
  return out;
}
let LIN_TABLE = null;
function buildLin() { const t = new Float32Array(256); for (let i = 0; i < 256; i++) { const c = i / 255; t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; } return t; }

/** Downscale ImageData-like {data,width,height} so the long side <= max. Returns ImageData. */
export function downscale(src, max) {
  const s = Math.min(1, max / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * s)), h = Math.max(1, Math.round(src.height * s));
  const c1 = new OffscreenCanvas(src.width, src.height); c1.getContext('2d').putImageData(src instanceof ImageData ? src : new ImageData(src.data, src.width, src.height), 0, 0);
  const c2 = new OffscreenCanvas(w, h); const x = c2.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(c1, 0, 0, w, h);
  return x.getImageData(0, 0, w, h);
}
export function imageDataFrom(source, max) {
  const w0 = source.naturalWidth || source.videoWidth || source.width, h0 = source.naturalHeight || source.videoHeight || source.height;
  const s = max ? Math.min(1, max / Math.max(w0, h0)) : 1;
  const w = Math.max(1, Math.round(w0 * s)), h = Math.max(1, Math.round(h0 * s));
  const c = new OffscreenCanvas(w, h); const x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(source, 0, 0, w, h); return x.getImageData(0, 0, w, h);
}

/** Resample a float mask (w,h) to (W,H) with bilinear filtering. */
export function resizeMask(mask, w, h, W, H) {
  if (w === W && h === H) return Float32Array.from(mask);
  const out = new Float32Array(W * H); const sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5)); const y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5)); const x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const a = mask[y0 * w + x0], b = mask[y0 * w + x1], c = mask[y1 * w + x0], d = mask[y1 * w + x1];
      out[y * W + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

/** Box filter (mean over (2r+1)^2 window) on a float array, O(n). */
export function boxBlur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w; let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = acc / (2 * r + 1);
      acc += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / (2 * r + 1);
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}
export function gaussBlurF(src, w, h, sigma) { const r = Math.max(1, Math.round(sigma * 0.9)); return boxBlur(boxBlur(boxBlur(src, w, h, r), w, h, r), w, h, r); }

export function luminance(data, n) { const out = new Float32Array(n); for (let i = 0, j = 0; i < n; i++, j += 4) out[i] = (data[j] * 0.299 + data[j + 1] * 0.587 + data[j + 2] * 0.114) / 255; return out; }

/**
 * Guided filter (He et al.) with a color guide: refines a coarse mask p so its edges follow the image.
 * data: RGBA Uint8 at (w,h); p: Float32 mask (w,h). r: radius, eps: regularization.
 */
export function guidedFilterColor(data, w, h, p, r = 8, eps = 1e-3) {
  const n = w * h;
  const I = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let i = 0, j = 0; i < n; i++, j += 4) { I[0][i] = data[j] / 255; I[1][i] = data[j + 1] / 255; I[2][i] = data[j + 2] / 255; }
  const mean = (a) => boxBlur(a, w, h, r);
  const mul = (a, b) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[i] * b[i]; return o; };
  const mI = I.map(mean); const mp = mean(p);
  const mIp = I.map((c) => mean(mul(c, p)));
  const covIp = mIp.map((m, k) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = m[i] - mI[k][i] * mp[i]; return o; });
  const vv = (a, b) => { const m = mean(mul(I[a], I[b])); for (let i = 0; i < n; i++) m[i] -= mI[a][i] * mI[b][i]; return m; };
  const rr = vv(0, 0), rg = vv(0, 1), rb = vv(0, 2), gg = vv(1, 1), gb = vv(1, 2), bb = vv(2, 2);
  const a0 = new Float32Array(n), a1 = new Float32Array(n), a2 = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s00 = rr[i] + eps, s01 = rg[i], s02 = rb[i], s11 = gg[i] + eps, s12 = gb[i], s22 = bb[i] + eps;
    const i00 = s11 * s22 - s12 * s12, i01 = s02 * s12 - s01 * s22, i02 = s01 * s12 - s02 * s11;
    const i11 = s00 * s22 - s02 * s02, i12 = s02 * s01 - s00 * s12, i22 = s00 * s11 - s01 * s01;
    const det = s00 * i00 + s01 * i01 + s02 * i02;
    const c0 = covIp[0][i], c1 = covIp[1][i], c2 = covIp[2][i];
    const A0 = (c0 * i00 + c1 * i01 + c2 * i02) / det, A1 = (c0 * i01 + c1 * i11 + c2 * i12) / det, A2 = (c0 * i02 + c1 * i12 + c2 * i22) / det;
    a0[i] = A0; a1[i] = A1; a2[i] = A2; b[i] = mp[i] - A0 * mI[0][i] - A1 * mI[1][i] - A2 * mI[2][i];
  }
  const ma0 = mean(a0), ma1 = mean(a1), ma2 = mean(a2), mb = mean(b);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = Math.min(1, Math.max(0, ma0[i] * I[0][i] + ma1[i] * I[1][i] + ma2[i] * I[2][i] + mb[i]));
  return q;
}

/** Keep the connected component (mask > 0.5) that contains any seed index; fill small holes. */
export function cleanMask(mask, w, h, seeds = [], { minHole = 0.002 } = {}) {
  const n = w * h; const lab = new Int32Array(n).fill(-1); const sizes = []; const q = new Int32Array(n);
  let id = 0;
  for (let s = 0; s < n; s++) {
    if (mask[s] < 0.5 || lab[s] >= 0) continue;
    let head = 0, tail = 0; q[tail++] = s; lab[s] = id; let size = 0;
    while (head < tail) {
      const p = q[head++]; size++; const x = p % w, y = (p / w) | 0;
      if (x > 0 && lab[p - 1] < 0 && mask[p - 1] >= 0.5) { lab[p - 1] = id; q[tail++] = p - 1; }
      if (x < w - 1 && lab[p + 1] < 0 && mask[p + 1] >= 0.5) { lab[p + 1] = id; q[tail++] = p + 1; }
      if (y > 0 && lab[p - w] < 0 && mask[p - w] >= 0.5) { lab[p - w] = id; q[tail++] = p - w; }
      if (y < h - 1 && lab[p + w] < 0 && mask[p + w] >= 0.5) { lab[p + w] = id; q[tail++] = p + w; }
    }
    sizes.push(size); id++;
  }
  if (!id) return mask;
  const keep = new Set(seeds.map((s) => lab[s]).filter((v) => v >= 0));
  if (!keep.size) { let best = 0; for (let i = 1; i < id; i++) if (sizes[i] > sizes[best]) best = i; keep.add(best); }
  // Also keep components that are large relative to the kept one (multi-part subjects).
  const maxKept = Math.max(...[...keep].map((k) => sizes[k]));
  for (let i = 0; i < id; i++) if (sizes[i] > maxKept * 0.25) keep.add(i);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = lab[i] >= 0 && keep.has(lab[i]) ? 1 : 0;
  // Fill holes: background regions not connected to the border and smaller than minHole*n.
  const bl = new Int32Array(n).fill(-1); let bid = 0; const holeLimit = Math.max(16, minHole * n);
  for (let s = 0; s < n; s++) {
    if (out[s] >= 0.5 || bl[s] >= 0) continue;
    let head = 0, tail = 0; q[tail++] = s; bl[s] = bid; let touches = false; const members = [];
    while (head < tail) {
      const p = q[head++]; members.push(p); const x = p % w, y = (p / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      for (const nb of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) if (nb >= 0 && bl[nb] < 0 && out[nb] < 0.5) { bl[nb] = bid; q[tail++] = nb; }
    }
    if (!touches && members.length < holeLimit) for (const p of members) out[p] = 1;
    bid++;
  }
  return out;
}

/** Grow (positive px) or shrink (negative px) a mask using a fast distance approximation. */
export function morph(mask, w, h, px) {
  if (!px) return mask;
  const blurred = boxBlur(mask, w, h, Math.max(1, Math.round(Math.abs(px))));
  const out = new Float32Array(w * h); const t = px > 0 ? 0.02 : 0.98;
  for (let i = 0; i < out.length; i++) out[i] = blurred[i] > t ? (px > 0 ? 1 : (blurred[i] >= t ? 1 : 0)) : 0;
  if (px < 0) for (let i = 0; i < out.length; i++) out[i] = blurred[i] >= t ? 1 : 0;
  return out;
}
export function feather(mask, w, h, px) { return px > 0 ? gaussBlurF(mask, w, h, px) : mask; }

/** Marching squares outline of a mask (threshold 0.5) -> array of polylines in mask coords. */
export function maskContours(mask, w, h) {
  const segs = [];
  const v = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x] >= 0.5 ? 1 : 0);
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const c = v(x, y) | (v(x + 1, y) << 1) | (v(x + 1, y + 1) << 2) | (v(x, y + 1) << 3);
    if (c === 0 || c === 15) continue;
    const T = [x + 1, y + 0.5], R = [x + 1.5, y + 1], B = [x + 1, y + 1.5], L = [x + 0.5, y + 1];
    const T2 = [x + 1, y + 0.5];
    switch (c) {
      case 1: case 14: segs.push([L, [x + 1, y + 0.5]]); break;
      case 2: case 13: segs.push([[x + 1, y + 0.5], R]); break;
      case 3: case 12: segs.push([L, R]); break;
      case 4: case 11: segs.push([R, B]); break;
      case 5: segs.push([L, T2], [R, B]); break;
      case 6: case 9: segs.push([T, B]); break;
      case 7: case 8: segs.push([L, B]); break;
      case 10: segs.push([T, R], [L, B]); break;
    }
  }
  return segs;
}

/** Sobel gradient magnitude of luminance, normalized 0..1 */
export function gradient(lum, w, h) {
  const g = new Float32Array(w * h); let max = 1e-6;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = -lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1] + lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1];
    const gy = -lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1] + lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1];
    const m = Math.hypot(gx, gy); g[i] = m; if (m > max) max = m;
  }
  for (let i = 0; i < g.length; i++) g[i] /= max;
  return g;
}

export function maskToImageData(mask, w, h, color = [255, 255, 255]) {
  const d = new ImageData(w, h);
  for (let i = 0, j = 0; i < mask.length; i++, j += 4) { d.data[j] = color[0]; d.data[j + 1] = color[1]; d.data[j + 2] = color[2]; d.data[j + 3] = Math.round(mask[i] * 255); }
  return d;
}
export function maskToCanvas(mask, w, h) { const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(maskToImageData(mask, w, h), 0, 0); return c; }
