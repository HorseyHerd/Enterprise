// Content-aware fill: multi-scale PatchMatch inpainting (in the spirit of Wexler et al. / Barnes et al.).
// Fills masked pixels with texture borrowed from the rest of the image. Runs on this computer.

/**
 * img: ImageData; mask: Float32Array (1 = fill). Returns a new ImageData.
 * Works on a crop around the hole (with context) at a capped resolution, then blends back.
 */
export async function inpaint(img, mask, { patch = 7, maxWork = 640, onProgress } = {}) {
  const W = img.width, H = img.height;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return img;
  const hw = x1 - x0 + 1, hh = y1 - y0 + 1; const margin = Math.max(24, Math.round(Math.max(hw, hh) * 1.2));
  const cx0 = Math.max(0, x0 - margin), cy0 = Math.max(0, y0 - margin), cx1 = Math.min(W, x1 + margin + 1), cy1 = Math.min(H, y1 + margin + 1);
  const cw = cx1 - cx0, ch = cy1 - cy0;
  const scale = Math.min(1, maxWork / Math.max(cw, ch));
  const ww = Math.max(8, Math.round(cw * scale)), wh = Math.max(8, Math.round(ch * scale));
  // Crop + scale image and mask.
  const cropC = new OffscreenCanvas(cw, ch); const cx = cropC.getContext('2d', { willReadFrequently: true });
  cx.putImageData(img, -cx0, -cy0);
  const workC = new OffscreenCanvas(ww, wh); const wx = workC.getContext('2d', { willReadFrequently: true }); wx.imageSmoothingQuality = 'high'; wx.drawImage(cropC, 0, 0, ww, wh);
  const work = wx.getImageData(0, 0, ww, wh);
  const wm = new Uint8Array(ww * wh);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) {
    // dilate slightly when downscaling so no unknown pixels leak in
    const sx = Math.floor(x / scale) + cx0, sy = Math.floor(y / scale) + cy0; let v = 0;
    const r = Math.ceil(1 / scale);
    for (let dy = 0; dy < r && !v; dy++) for (let dx = 0; dx < r && !v; dx++) { const xx = Math.min(W - 1, sx + dx), yy = Math.min(H - 1, sy + dy); if (mask[yy * W + xx] > 0.5) v = 1; }
    wm[y * ww + x] = v;
  }
  const filled = await patchMatchFill(work, wm, ww, wh, patch, onProgress);
  // Scale result back to crop size and composite only into the masked area (feathered).
  const fc = new OffscreenCanvas(ww, wh); fc.getContext('2d').putImageData(filled, 0, 0);
  const up = new OffscreenCanvas(cw, ch); const ux = up.getContext('2d', { willReadFrequently: true }); ux.imageSmoothingQuality = 'high'; ux.drawImage(fc, 0, 0, cw, ch);
  const upd = ux.getImageData(0, 0, cw, ch).data;
  const out = new ImageData(new Uint8ClampedArray(img.data), W, H);
  // soft blend weights: blur the mask a little
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const gx = x + cx0, gy = y + cy0; let m = 0, cnt = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = gx + dx, yy = gy + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H) { m += mask[yy * W + xx] > 0.5 ? 1 : 0; cnt++; } }
    m /= cnt; if (mask[gy * W + gx] > 0.5) m = 1; if (m <= 0) continue;
    const o = (gy * W + gx) * 4, s = (y * cw + x) * 4;
    for (let c = 0; c < 3; c++) out.data[o + c] = out.data[o + c] * (1 - m) + upd[s + c] * m;
    out.data[o + 3] = Math.max(out.data[o + 3], upd[s + 3]);
  }
  return out;
}

/** Multi-scale PatchMatch EM fill on a small image. mask: Uint8 (1 = hole). */
async function patchMatchFill(img, mask, w, h, P, onProgress) {
  // Build pyramid.
  const levels = [{ data: Float32Array.from(img.data), mask, w, h }];
  while (Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) > 72 && levels.length < 7) {
    const L = levels[levels.length - 1]; const nw = Math.max(4, L.w >> 1), nh = Math.max(4, L.h >> 1);
    const d = new Float32Array(nw * nh * 4), m = new Uint8Array(nw * nh);
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      let acc = [0, 0, 0, 0], cnt = 0, hole = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const xx = Math.min(L.w - 1, x * 2 + dx), yy = Math.min(L.h - 1, y * 2 + dy), i = yy * L.w + xx; if (L.mask[i]) { hole = 1; continue; } for (let c = 0; c < 4; c++) acc[c] += L.data[i * 4 + c]; cnt++; }
      m[y * nw + x] = hole; for (let c = 0; c < 4; c++) d[(y * nw + x) * 4 + c] = cnt ? acc[c] / cnt : 0;
    }
    levels.push({ data: d, mask: m, w: nw, h: nh });
  }
  const half = P >> 1; let nnf = null;
  for (let li = levels.length - 1; li >= 0; li--) {
    const L = levels[li]; const { w: lw, h: lh, data, mask: lm } = L;
    // valid source patch centers: patch fully inside image and fully known
    const valid = new Uint8Array(lw * lh); const validList = [];
    for (let y = half; y < lh - half; y++) for (let x = half; x < lw - half; x++) {
      let ok = 1; for (let dy = -half; dy <= half && ok; dy++) for (let dx = -half; dx <= half; dx++) if (lm[(y + dy) * lw + x + dx]) { ok = 0; break; }
      if (ok) { valid[y * lw + x] = 1; validList.push(y * lw + x); }
    }
    if (!validList.length) continue;
    const holes = []; for (let i = 0; i < lw * lh; i++) if (lm[i]) holes.push(i);
    if (li === levels.length - 1) {
      // init hole by onion-peel diffusion
      const known = Uint8Array.from(lm, (v) => (v ? 0 : 1)); let remaining = holes.length;
      while (remaining > 0) {
        const next = [];
        for (const i of holes) { if (known[i]) continue; const x = i % lw, y = (i / lw) | 0; let acc = [0, 0, 0, 0], cnt = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= lw || yy >= lh) continue; const j = yy * lw + xx; if (known[j]) { for (let c = 0; c < 4; c++) acc[c] += data[j * 4 + c]; cnt++; } } if (cnt) { for (let c = 0; c < 4; c++) data[i * 4 + c] = acc[c] / cnt; next.push(i); } }
        if (!next.length) break; for (const i of next) known[i] = 1; remaining -= next.length;
      }
      nnf = new Int32Array(lw * lh).fill(-1);
      for (const i of holes) nnf[i] = validList[(Math.random() * validList.length) | 0];
    } else {
      // upsample previous NNF
      const prev = levels[li + 1]; const old = nnf; nnf = new Int32Array(lw * lh).fill(-1);
      for (const i of holes) {
        const x = i % lw, y = (i / lw) | 0; const px = Math.min(prev.w - 1, x >> 1), py = Math.min(prev.h - 1, y >> 1); const t = old[py * prev.w + px];
        let cand = -1; if (t >= 0) { const tx = Math.min(lw - half - 1, Math.max(half, (t % prev.w) * 2 + (x & 1))), ty = Math.min(lh - half - 1, Math.max(half, ((t / prev.w) | 0) * 2 + (y & 1))); cand = ty * lw + tx; }
        nnf[i] = cand >= 0 && valid[cand] ? cand : validList[(Math.random() * validList.length) | 0];
      }
      // initialize hole colors from the upsampled NNF
      for (const i of holes) for (let c = 0; c < 4; c++) data[i * 4 + c] = data[nnf[i] * 4 + c];
    }
    const coarsest = li === levels.length - 1;
    // At the coarsest level, trust known pixels much more than the rough initial fill.
    const holeW = coarsest ? 0.12 : 1;
    const dist = (a, b) => {
      const ax = a % lw, ay = (a / lw) | 0, bx = b % lw, by = (b / lw) | 0; let d = 0, cnt = 0;
      for (let dy = -half; dy <= half; dy++) { const ya = ay + dy, yb = by + dy; if (ya < 0 || ya >= lh) continue; for (let dx = -half; dx <= half; dx++) { const xa = ax + dx; if (xa < 0 || xa >= lw) continue; const pa = ya * lw + xa; const ia = pa * 4, ib = (yb * lw + bx + dx) * 4; const wt = lm[pa] ? holeW : 1; const e0 = data[ia] - data[ib], e1 = data[ia + 1] - data[ib + 1], e2 = data[ia + 2] - data[ib + 2]; d += (e0 * e0 + e1 * e1 + e2 * e2) * wt; cnt += wt; } }
      return d / (cnt || 1);
    };
    if (coarsest) {
      // Exhaustive search on the small coarsest level gives a globally consistent start.
      const stride = validList.length > 6000 ? 2 : 1;
      for (const i of holes) { let best = Infinity, bi = nnf[i]; for (let k = 0; k < validList.length; k += stride) { const d = dist(i, validList[k]); if (d < best) { best = d; bi = validList[k]; } } nnf[i] = bi; }
      for (const i of holes) for (let c = 0; c < 4; c++) data[i * 4 + c] = data[nnf[i] * 4 + c];
    }
    const iters = li === 0 ? 4 : 6;
    const cost = new Float32Array(lw * lh);
    for (const i of holes) cost[i] = dist(i, nnf[i]);
    for (let it = 0; it < iters; it++) {
      // PatchMatch: propagation + random search, alternating scan order
      const order = it % 2 ? holes.slice().reverse() : holes; const step = it % 2 ? -1 : 1;
      for (const i of order) {
        const x = i % lw, y = (i / lw) | 0;
        for (const [dx, dy] of [[-step, 0], [0, -step]]) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= lw || ny >= lh) continue; const j = ny * lw + nx; if (!lm[j]) continue;
          const t = nnf[j]; const cxp = (t % lw) - dx, cyp = ((t / lw) | 0) - dy; if (cxp < half || cyp < half || cxp >= lw - half || cyp >= lh - half) continue;
          const cand = cyp * lw + cxp; if (!valid[cand]) continue; const d = dist(i, cand); if (d < cost[i]) { cost[i] = d; nnf[i] = cand; }
        }
        let radius = Math.max(lw, lh); const t0 = nnf[i]; const tx = t0 % lw, ty = (t0 / lw) | 0;
        while (radius >= 1) {
          const rx = Math.round(tx + (Math.random() * 2 - 1) * radius), ry = Math.round(ty + (Math.random() * 2 - 1) * radius);
          if (rx >= half && ry >= half && rx < lw - half && ry < lh - half) { const cand = ry * lw + rx; if (valid[cand]) { const d = dist(i, cand); if (d < cost[i]) { cost[i] = d; nnf[i] = cand; } } }
          radius >>= 1;
        }
      }
      // Voting: each hole pixel = weighted average of the pixels predicted by overlapping patches.
      const acc = new Float32Array(holes.length * 4), wsum = new Float32Array(holes.length);
      const holeIndex = new Int32Array(lw * lh).fill(-1); holes.forEach((p, k) => (holeIndex[p] = k));
      for (const i of holes) {
        const x = i % lw, y = (i / lw) | 0; const t = nnf[i]; const tx = t % lw, ty = (t / lw) | 0; const wgt = Math.exp(-cost[i] / (2 * (li === 0 && it === iters - 1 ? 150 : 900)));
        for (let dy = -half; dy <= half; dy++) for (let dx = -half; dx <= half; dx++) {
          const px = x + dx, py = y + dy; if (px < 0 || py < 0 || px >= lw || py >= lh) continue; const k = holeIndex[py * lw + px]; if (k < 0) continue;
          const s = ((ty + dy) * lw + tx + dx) * 4; for (let c = 0; c < 4; c++) acc[k * 4 + c] += data[s + c] * wgt; wsum[k] += wgt;
        }
      }
      holes.forEach((p, k) => { if (wsum[k] > 0) for (let c = 0; c < 4; c++) data[p * 4 + c] = acc[k * 4 + c] / wsum[k]; });
      for (const i of holes) cost[i] = dist(i, nnf[i]);
      onProgress?.(1 - (li + 1 - (it + 1) / iters) / levels.length);
      await new Promise((r) => setTimeout(r, 0));
    }
    // propagate filled colors to next finer level is done by NNF upsampling
  }
  const out = new ImageData(w, h); const d0 = levels[0].data;
  for (let i = 0; i < w * h * 4; i++) out.data[i] = d0[i];
  return out;
}

/** Quick diffusion fill (for tiny spots or previews). */
export function diffuseFill(img, mask) {
  const { width: w, height: h } = img; const data = new Float32Array(img.data); const n = w * h;
  const hole = []; for (let i = 0; i < n; i++) if (mask[i] > 0.5) hole.push(i);
  for (let it = 0; it < 80; it++) for (const i of hole) { const x = i % w, y = (i / w) | 0; let acc = [0, 0, 0], c = 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const j = (yy * w + xx) * 4; acc[0] += data[j]; acc[1] += data[j + 1]; acc[2] += data[j + 2]; c++; } for (let k = 0; k < 3; k++) data[i * 4 + k] = acc[k] / c; }
  return new ImageData(Uint8ClampedArray.from(data), w, h);
}
