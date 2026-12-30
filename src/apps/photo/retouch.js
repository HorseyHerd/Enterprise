// Retouching maths for Enterprise Photo, all on this computer:
//  - fixRedEye: finds the red pupil around a point (or in a box) and makes it dark, keeping the catch light.
//  - seamlessPaste: copies pixels into an area so its edges melt into what is around it (gradient-domain
//    blending: the copied texture is kept, while its color and light are shifted to match the surroundings).
//    The Patch tool and Content-aware move use it.
//  - maskDistance: how far each pixel inside a mask is from its edge (for softening and blending).
//  - blendFill: makes an image AI's fill meet the picture around it (its colors and light, along the whole edge).

/* ------------------------------------------------------------------ */
/* Red eye                                                             */
/* ------------------------------------------------------------------ */
const redness = (r, g, b) => (r - Math.max(g, b)) / (r + 1); // 0 for gray, close to 1 for pure red
/**
 * Fix a red pupil in img (ImageData, changed in place). The search area is the box {x, y, w, h}. pupil: 0..1
 * (how much of the red area is treated, growing or shrinking it a little), darken: 0..1.
 * Returns {n: pixels changed (0 when no red pupil was found), edge: the red area reached the side of the box,
 * so the pupil may be bigger than the box}.
 */
export function fixRedEye(img, box, { pupil = 0.5, darken = 0.5 } = {}) {
  const W = img.width, H = img.height, d = img.data;
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(W - 1, Math.ceil(box.x + box.w)), y1 = Math.min(H - 1, Math.ceil(box.y + box.h));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (bw < 2 || bh < 2) return { n: 0, edge: false };
  const red = new Float32Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const i = ((y + y0) * W + x + x0) * 4; const r = d[i], g = d[i + 1], b = d[i + 2]; red[y * bw + x] = r > 60 ? redness(r, g, b) : 0; }
  // Seed: the reddest pixel, weighted toward the middle of the box.
  const cx = bw / 2, cy = bh / 2, R = Math.max(bw, bh) / 2; let seed = -1, best = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const k = red[y * bw + x] * (1 - 0.5 * Math.min(1, Math.hypot(x - cx, y - cy) / R)); if (k > best) { best = k; seed = y * bw + x; } }
  // A red pupil is strongly red; skin, lips and wood are much less so.
  if (seed < 0 || best < 0.4) return { n: 0, edge: false };
  // Grow the red area from the seed (4-connected), with a threshold set from the seed's own redness.
  const thr = Math.max(0.14, red[seed] * (0.55 - 0.25 * (pupil - 0.5)));
  const inside = new Uint8Array(bw * bh); const stack = [seed]; inside[seed] = 1; let n = 0, edge = false;
  let minX = bw, minY = bh, maxX = 0, maxY = 0;
  while (stack.length) {
    const p = stack.pop(); n++; const px = p % bw, py = (p - px) / bw; if (px === 0 || py === 0 || px === bw - 1 || py === bh - 1) edge = true;
    if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const qx = px + dx, qy = py + dy; if (qx < 0 || qy < 0 || qx >= bw || qy >= bh) continue; const q = qy * bw + qx; if (!inside[q] && red[q] >= thr) { inside[q] = 1; stack.push(q); } }
  }
  if (n < 3) return { n: 0, edge: false };
  // A pupil is round (an eyelid may cover part of it) and fills most of its box; lips and red cloth do not.
  const ew = maxX - minX + 1, eh = maxY - minY + 1;
  if (!edge && (Math.max(ew, eh) / Math.min(ew, eh) > 2.6 || n < 0.45 * ew * eh)) return { n: 0, edge: false, notRound: true };
  // Soft edge: pixels next to the area count partly, by how red they are.
  const grow = pupil > 0.5 ? 2 : 1; let changed = 0;
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const p = y * bw + x; let w = inside[p] ? 1 : 0;
    if (!w) { let near = false; for (let dy = -grow; dy <= grow && !near; dy++) for (let dx = -grow; dx <= grow; dx++) { const qx = x + dx, qy = y + dy; if (qx >= 0 && qy >= 0 && qx < bw && qy < bh && inside[qy * bw + qx]) { near = true; break; } } if (near) w = Math.min(1, Math.max(0, (red[p] - thr * 0.4) / (thr * 0.6))); }
    if (w <= 0) continue;
    const i = ((y + y0) * W + x + x0) * 4; const r = d[i], g = d[i + 1], b = d[i + 2];
    // A dark, neutral pupil: red takes the level of green and blue; the catch light (bright, already pale) stays.
    const base = (g + b) / 2; const k = 1 - darken * 0.65;
    const nr = base * k, ng = g * k, nb = b * k;
    d[i] = r + (nr - r) * w; d[i + 1] = g + (ng - g) * w; d[i + 2] = b + (nb - b) * w; changed++;
  }
  return { n: changed, edge };
}

/* ------------------------------------------------------------------ */
/* Distance to a mask's edge                                           */
/* ------------------------------------------------------------------ */
/** For each pixel inside mask (values > 0.5), its distance in pixels to the nearest pixel outside (chamfer 3-4). */
export function maskDistance(mask, w, h) {
  const INF = 1e9; const D = new Float32Array(w * h);
  for (let i = 0; i < D.length; i++) D[i] = mask[i] > 0.5 ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; D[i] = Math.min(D[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!D[i]) continue; D[i] = Math.min(D[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4); }
  for (let i = 0; i < D.length; i++) D[i] /= 3;
  return D;
}

/* ------------------------------------------------------------------ */
/* Seamless pasting                                                    */
/* ------------------------------------------------------------------ */
/**
 * Solve Laplace's equation for the 3 interleaved channels of V (w x h) inside `inside`, keeping V fixed outside:
 * the smoothest fill that meets the values around it. Coarse to fine, so big areas settle quickly.
 */
function membrane(V, inside, w, h, fine = 60) {
  const n = w * h;
  if (n > 48 * 48) {
    const cw = Math.ceil(w / 2), ch = Math.ceil(h / 2); const cV = new Float32Array(cw * ch * 3), cIn = new Uint8Array(cw * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      let nIn = 0, nAll = 0; const so = [0, 0, 0], si = [0, 0, 0];
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const fx = 2 * x + dx, fy = 2 * y + dy; if (fx >= w || fy >= h) continue; const p = fy * w + fx; nAll++;
        if (inside[p]) { nIn++; for (let c = 0; c < 3; c++) si[c] += V[p * 3 + c]; } else for (let c = 0; c < 3; c++) so[c] += V[p * 3 + c];
      }
      const q = y * cw + x; const nOut = nAll - nIn;
      if (nOut === 0) { cIn[q] = 1; for (let c = 0; c < 3; c++) cV[q * 3 + c] = si[c] / Math.max(1, nIn); } else for (let c = 0; c < 3; c++) cV[q * 3 + c] = so[c] / nOut;
    }
    membrane(cV, cIn, cw, ch, Math.min(120, fine * 1.4));
    // The coarse answer is the starting guess (bilinear).
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = y * w + x; if (!inside[p]) continue;
      const gx = Math.min(cw - 1, Math.max(0, (x + 0.5) / 2 - 0.5)), gy = Math.min(ch - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
      const ax = Math.floor(gx), ay = Math.floor(gy), bx = Math.min(cw - 1, ax + 1), by = Math.min(ch - 1, ay + 1), fx = gx - ax, fy = gy - ay;
      for (let c = 0; c < 3; c++) V[p * 3 + c] = (cV[(ay * cw + ax) * 3 + c] * (1 - fx) + cV[(ay * cw + bx) * 3 + c] * fx) * (1 - fy) + (cV[(by * cw + ax) * 3 + c] * (1 - fx) + cV[(by * cw + bx) * 3 + c] * fx) * fy;
    }
  } else {
    // Small: start from the average of the fixed values.
    const s = [0, 0, 0]; let k = 0; for (let p = 0; p < n; p++) if (!inside[p]) { k++; for (let c = 0; c < 3; c++) s[c] += V[p * 3 + c]; }
    for (let p = 0; p < n; p++) if (inside[p]) for (let c = 0; c < 3; c++) V[p * 3 + c] = k ? s[c] / k : 0;
    fine = Math.max(fine, 400);
  }
  // Over-relaxed Gauss-Seidel; neighbors past the edge of the area count as the pixel itself.
  const list = []; for (let p = 0; p < n; p++) if (inside[p]) list.push(p);
  const om = 1.85;
  for (let it = 0; it < fine; it++) {
    for (const p of list) {
      const x = p % w, y = (p - x) / w;
      const l = x > 0 ? p - 1 : p, r = x < w - 1 ? p + 1 : p, u = y > 0 ? p - w : p, dn = y < h - 1 ? p + w : p;
      for (let c = 0; c < 3; c++) { const avg = (V[l * 3 + c] + V[r * 3 + c] + V[u * 3 + c] + V[dn * 3 + c]) / 4; V[p * 3 + c] += om * (avg - V[p * 3 + c]); }
    }
  }
}
/**
 * Paste src into dst inside mask so the seam disappears. dst and src are ImageData of the same size (src is the
 * picture to copy, already lined up with dst); mask is a Float32Array of the same size, 1 where src goes in.
 * adapt (0..1): 1 shifts the whole pasted area to match its new surroundings (best for texture, like skin or
 * grass); lower values keep the pasted thing's own colors away from its edge (best for moving objects).
 * open: {left, top, right, bottom}: sides of these pictures that are the edge of the whole picture (pixels there
 * can be pasted too; elsewhere the outermost row is what the paste blends to).
 * Changes dst in place and returns it.
 */
export function seamlessPaste(dst, src, mask, { adapt = 1, open = {} } = {}) {
  const w = dst.width, h = dst.height, D = dst.data, S = src.data; const n = w * h;
  const inside = new Uint8Array(n); let any = false, fixed = false;
  for (let p = 0; p < n; p++) {
    const x = p % w, y = (p - x) / w;
    if (mask[p] > 0.02 && (x > 0 || open.left) && (y > 0 || open.top) && (x < w - 1 || open.right) && (y < h - 1 || open.bottom)) { inside[p] = 1; any = true; } else fixed = true;
  }
  if (!fixed) return dst; // nothing around it to blend to
  if (!any) return dst;
  // The correction is fixed to (dst - src) outside the area and solved smooth inside.
  const V = new Float32Array(n * 3);
  for (let p = 0; p < n; p++) for (let c = 0; c < 3; c++) V[p * 3 + c] = D[p * 4 + c] - S[p * 4 + c];
  membrane(V, inside, w, h);
  let fall = null;
  if (adapt < 0.999) {
    const dist = maskDistance(inside, w, h); let maxd = 0; for (let p = 0; p < n; p++) if (dist[p] > maxd) maxd = dist[p];
    const reach = Math.max(2, maxd * (0.08 + 0.9 * adapt)); fall = new Float32Array(n);
    for (let p = 0; p < n; p++) fall[p] = Math.exp(-Math.max(0, dist[p] - 1) / reach);
  }
  for (let p = 0; p < n; p++) {
    if (!inside[p]) continue; const m = Math.min(1, mask[p]); const f = fall ? fall[p] : 1;
    for (let c = 0; c < 3; c++) { const v = S[p * 4 + c] + V[p * 3 + c] * f; D[p * 4 + c] = D[p * 4 + c] * (1 - m) + Math.max(0, Math.min(255, v)) * m; }
    D[p * 4 + 3] = D[p * 4 + 3] * (1 - m) + S[p * 4 + 3] * m;
  }
  return dst;
}

const AGREE = 40; // how far apart (RGB) blendFill's two background guesses may be and still count
const PLAIN = 20; // how much a low-resolution cell's colors may vary (RGB) for it to be read as plain background
const FADE = 80; // the most (RGB) a model's fade near the edge is taken to be: bigger differences are things it drew
/**
 * Blend a generated fill into the picture around it. orig is the picture and gen an image AI's result lined up with
 * it (ImageData of the same size); mask (Float32Array) is 1 inside the filled area. ref (optional, same size) is the
 * picture with the area's contents taken out (content-aware fill): a guess at the background inside the area that
 * keeps its structure (a wall stays a wall, the sky stays sky). Image models rarely meet the old colors exactly at
 * the edge, and fade into their own colors over the first few pixels, so the area would show as a patch. This adds
 * the smoothest change of color and light (gradient-domain blending) that:
 *  - makes the inside meet the picture along the edge, except where the two plainly differ in what they show (the
 *    fill meeting a wall, say), which would otherwise bleed in;
 *  - near the edge, also brings the fill's background toward the background guess (first made to meet the picture
 *    along the edge in the same way), where that guess agrees with a smooth one, so the change fades in instead of
 *    starting at the edge. The band is `band` of the way to the middle, and at least `edge` pixels and a bit (edge
 *    should cover the model's fade);
 *  - with keep (for a fill with words), holds the old colors wherever the fill is still within keep of what was
 *    there (the model kept the background), so a change needed at one side does not spread into parts that were
 *    already right.
 * Things the model drew that differ clearly from the background are not pulled toward it. The change is smooth, so it
 * is worked out at a lower resolution (at most maxSide across) and drawn in: everything the model drew keeps its
 * shape and detail. Changes gen inside the mask and returns it. With outside, it also changes gen for a few pixels
 * outside the mask (fading out), for a fill that will be shown a little past its edge.
 */
export function blendFill(orig, gen, mask, { ref = null, maxSide = 192, band = 0.15, edge = 0, outside = false, keep = 0 } = {}) {
  const W = gen.width, H = gen.height, G = gen.data, O = orig.data, R = (ref || orig).data;
  const s = Math.min(1, maxSide / Math.max(W, H));
  const lw = Math.max(2, Math.round(W * s)), lh = Math.max(2, Math.round(H * s)), n = lw * lh;
  // Per low-resolution cell: how much is inside; the fill and the background guess inside; the picture outside.
  const cov = new Float32Array(n), cnt = new Float32Array(n), gin = new Float32Array(n * 3), rin = new Float32Array(n * 3), rout = new Float32Array(n * 3), oin = new Float32Array(n * 3), g2 = new Float32Array(n);
  for (let y = 0; y < H; y++) {
    const ly = Math.min(lh - 1, Math.floor((y * lh) / H));
    for (let x = 0; x < W; x++) {
      const q = ly * lw + Math.min(lw - 1, Math.floor((x * lw) / W)), p = y * W + x, m = Math.max(0, Math.min(1, mask[p] || 0));
      cnt[q]++; cov[q] += m;
      for (let c = 0; c < 3; c++) { gin[q * 3 + c] += G[p * 4 + c] * m; rin[q * 3 + c] += R[p * 4 + c] * m; rout[q * 3 + c] += O[p * 4 + c] * (1 - m); oin[q * 3 + c] += O[p * 4 + c] * m; }
      g2[q] += (G[p * 4] ** 2 + G[p * 4 + 1] ** 2 + G[p * 4 + 2] ** 2) * m;
    }
  }
  const inside = new Uint8Array(n); let nIn = 0;
  for (let q = 0; q < n; q++) if (cnt[q] && cov[q] / cnt[q] > 0.5) { inside[q] = 1; nIn++; }
  if (!nIn || nIn === n) return gen; // nothing filled, or nothing around it to meet
  const nbrs = (q) => { const x = q % lw, y = (q - x) / lw; return [x > 0 ? q - 1 : -1, x < lw - 1 ? q + 1 : -1, y > 0 ? q - lw : -1, y < lh - 1 ? q + lw : -1]; };
  // Inside colors (sums in acc) carried outward ring by ring, so each cell outside knows the inside colors next to it.
  const carry = (acc) => {
    const ext = new Float32Array(n * 3), done = new Uint8Array(n); let front = [];
    for (let q = 0; q < n; q++) if (inside[q]) { done[q] = 1; for (let c = 0; c < 3; c++) ext[q * 3 + c] = acc[q * 3 + c] / cov[q]; front.push(q); }
    while (front.length) {
      const next = [];
      for (const q of front) for (const r of nbrs(q)) if (r >= 0 && !done[r]) { done[r] = 2; next.push(r); }
      for (const r of next) { let k = 0; const sum = [0, 0, 0]; for (const t of nbrs(r)) if (t >= 0 && done[t] === 1) { k++; for (let c = 0; c < 3; c++) sum[c] += ext[t * 3 + c]; } for (let c = 0; c < 3; c++) ext[r * 3 + c] = sum[c] / Math.max(1, k); }
      for (const r of next) done[r] = 1;
      front = next;
    }
    return ext;
  };
  // How far each inside cell is from the edge (1 = next to it).
  const dist = new Int32Array(n); let front = [];
  for (let q = 0; q < n; q++) if (!inside[q]) front.push(q);
  for (let d = 1; front.length; d++) { const next = []; for (const q of front) for (const r of nbrs(q)) if (r >= 0 && inside[r] && !dist[r]) { dist[r] = d; next.push(r); } front = next; }
  let maxDist = 1; for (let q = 0; q < n; q++) if (dist[q] > maxDist) maxDist = dist[q];
  // Robust weights: values far from the typical one (by several median deviations) count little or not at all.
  const robust = (vals, floor) => {
    const k = vals.length / 3; if (!k) return [];
    const med = [0, 1, 2].map((c) => { const a = []; for (let i = 0; i < k; i++) a.push(vals[i * 3 + c]); a.sort((u, v) => u - v); return a[a.length >> 1]; });
    const e = []; for (let i = 0; i < k; i++) e.push(Math.hypot(vals[i * 3] - med[0], vals[i * 3 + 1] - med[1], vals[i * 3 + 2] - med[2]));
    const sorted = [...e].sort((u, v) => u - v); const sc = Math.max(floor, 1.4826 * sorted[sorted.length >> 1]) * 4.685;
    return e.map((v) => (v < sc ? (1 - (v / sc) ** 2) ** 2 : 0)); // Tukey's biweight: far-off values count for nothing
  };
  // Along the edge, outside: the change some inside colors need to become the picture's, and how much to trust it.
  const ring = []; for (let q = 0; q < n; q++) if (!inside[q] && nbrs(q).some((r) => r >= 0 && inside[r])) ring.push(q);
  const edgeChange = (acc) => {
    const ext = carry(acc), T = new Float32Array(n * 3), conf = new Float32Array(n);
    for (const q of ring) { const k = Math.max(1e-6, cnt[q] - cov[q]); for (let c = 0; c < 3; c++) T[q * 3 + c] = rout[q * 3 + c] / k - ext[q * 3 + c]; }
    const v = new Float32Array(ring.length * 3); ring.forEach((q, i) => { for (let c = 0; c < 3; c++) v[i * 3 + c] = T[q * 3 + c]; });
    robust(v, 6).forEach((w, i) => { conf[ring[i]] = w; });
    return { T, conf };
  };
  const list = []; for (let q = 0; q < n; q++) if (inside[q]) list.push(q);
  // Cells of the fill with no edge in them (a cell half balloon, half sky can look like plain sky on average).
  const plain = (q) => { let v = g2[q] / cov[q]; for (let c = 0; c < 3; c++) v -= (gin[q * 3 + c] / cov[q]) ** 2; return v <= PLAIN * PLAIN; };
  const omega = 2 / (1 + Math.PI / (2 * maxDist + 2)); // over-relaxation suited to the area's size
  // Smoothest X inside that meets the fixed values F outside (as far as each is trusted) and, where dw > 0, the data DD.
  const solve = (X, F, conf, DD, dw, maxIt) => {
    for (let it = 0; it < maxIt; it++) {
      let moved = 0;
      for (const p of list) {
        let wsum = 0; const acc = [0, 0, 0]; const nb = nbrs(p);
        for (let j = 0; j < 4; j++) {
          const q = nb[j]; if (q < 0) continue; // past the side of the picture: no pull either way
          if (inside[q]) { wsum += 1; for (let c = 0; c < 3; c++) acc[c] += X[q * 3 + c]; } else if (conf[q] > 0) { const w = conf[q]; wsum += w; for (let c = 0; c < 3; c++) acc[c] += w * F[q * 3 + c]; }
        }
        const wd = dw ? dw[p] : 0; if (wd > 0) { wsum += wd; for (let c = 0; c < 3; c++) acc[c] += wd * DD[p * 3 + c]; }
        if (wsum <= 0) continue;
        for (let c = 0; c < 3; c++) { const d = acc[c] / wsum - X[p * 3 + c]; X[p * 3 + c] += omega * d; if (Math.abs(d) > moved) moved = Math.abs(d); }
      }
      if (moved < 0.02) break;
    }
  };
  const solveV = (X, D, dw) => solve(X, edge0.T, edge0.conf, D, dw, 900);
  const V = new Float32Array(n * 3), edge0 = edgeChange(gin);
  const D = new Float32Array(n * 3), dw = new Float32Array(n); let useD = false;
  const edgeCells = edge * s, bandCells = Math.max(1.5, edgeCells + 1.5, band * maxDist), inBand = [];
  for (const q of list) if ((band > 0 || edge > 0) && dist[q] - 1 < bandCells) inBand.push(q);
  if (inBand.length) {
    // The background guess, first made to meet the picture along the edge itself (in the same way).
    const ref0 = edgeChange(rin), RV = new Float32Array(n * 3); solve(RV, ref0.T, ref0.conf, null, null, 900);
    // A second, smooth guess: the colors around the area carried in. Where the two guesses differ a lot (the first
    // copied something from elsewhere, or the smooth one carries in an edge that does not belong), neither is
    // trusted there, and only the edge itself counts.
    const SM = new Float32Array(n * 3), F = new Float32Array(n * 3), one = new Float32Array(n), mean = [0, 0, 0];
    for (const q of ring) { const k = Math.max(1e-6, cnt[q] - cov[q]); for (let c = 0; c < 3; c++) { F[q * 3 + c] = rout[q * 3 + c] / k; mean[c] += F[q * 3 + c] / ring.length; } one[q] = 1; }
    for (const q of list) for (let c = 0; c < 3; c++) SM[q * 3 + c] = mean[c];
    solve(SM, F, one, null, null, 900);
    // Near the edge, the change that brings the fill's background to it. Only for plain cells that differ from the
    // background by no more than a fade: things the model drew there (unlike the background) are not pulled.
    for (const q of inBand) {
      let dis = 0, size = 0;
      for (let c = 0; c < 3; c++) { const t = rin[q * 3 + c] / cov[q] + RV[q * 3 + c]; D[q * 3 + c] = t - gin[q * 3 + c] / cov[q]; dis += (t - SM[q * 3 + c]) ** 2; size += D[q * 3 + c] ** 2; }
      if (!plain(q)) continue;
      const agree = Math.max(0, 1 - dis / (AGREE * AGREE)) ** 2, fade = Math.max(0, 1 - size / (FADE * FADE)) ** 2;
      dw[q] = 2 * Math.min(1, (bandCells - (dist[q] - 1)) / Math.max(1, bandCells - edgeCells)) * agree * fade;
    }
    const v = new Float32Array(inBand.length * 3); inBand.forEach((q, i) => { for (let c = 0; c < 3; c++) v[i * 3 + c] = D[q * 3 + c]; });
    robust(v, 6).forEach((w, i) => { dw[inBand[i]] *= w; });
    useD = true;
  }
  if (keep > 0) {
    // Where the fill is still close to what was there (within keep), the old colors are right: they hold the change
    // there (so a change needed at one side, such as the sea along the bottom, does not spread into sky that was
    // already right). Where the model drew something new, the old picture does not count, and neither do cells on or
    // next to an edge in the fill (a cell half balloon, half sky can look close to the old sky on average).
    const kw = new Float32Array(n), K = new Float32Array(n * 3);
    for (const q of list) {
      if (!plain(q)) continue;
      let e = 0; for (let c = 0; c < 3; c++) { K[q * 3 + c] = (oin[q * 3 + c] - gin[q * 3 + c]) / cov[q]; e += K[q * 3 + c] ** 2; }
      kw[q] = Math.max(0, 1 - e / (keep * keep)) ** 2;
    }
    for (const q of list) {
      if (!(kw[q] > 0) || nbrs(q).some((r) => r >= 0 && inside[r] && !(kw[r] > 0))) continue;
      const w = kw[q], tot = dw[q] + w; for (let c = 0; c < 3; c++) D[q * 3 + c] = (dw[q] * D[q * 3 + c] + w * K[q * 3 + c]) / tot; dw[q] = tot; useD = true;
    }
  }
  if (useD) solveV(V, D, dw); else solveV(V, null, null);
  // Cells outside take the change next to them inside, at least two rings and about 6 pixels out (so it is drawn in
  // smoothly, corners too, and covers what a layer shows past the area's edge).
  { const set = new Uint8Array(n); for (const q of list) set[q] = 1; let fr = list;
    for (let k2 = 0, rings = Math.max(2, Math.ceil(6 * s)); k2 < rings; k2++) {
      const next = []; for (const q of fr) for (const r of nbrs(q)) if (r >= 0 && !set[r]) { set[r] = 2; next.push(r); }
      for (const r of next) { let k = 0; const sum = [0, 0, 0]; for (const t of nbrs(r)) if (t >= 0 && set[t] === 1) { k++; for (let c = 0; c < 3; c++) sum[c] += V[t * 3 + c]; } for (let c = 0; c < 3; c++) V[r * 3 + c] = sum[c] / Math.max(1, k); }
      for (const r of next) set[r] = 1; fr = next;
    } }
  // Add it inside the mask (and the rings around it, with outside), smoothly interpolated to full size.
  for (let y = 0; y < H; y++) {
    const gy = Math.min(lh - 1, Math.max(0, ((y + 0.5) * lh) / H - 0.5)), ay = Math.floor(gy), by = Math.min(lh - 1, ay + 1), fy = gy - ay;
    for (let x = 0; x < W; x++) {
      const p = y * W + x; if (!outside && !(mask[p] > 0)) continue;
      const gx = Math.min(lw - 1, Math.max(0, ((x + 0.5) * lw) / W - 0.5)), ax = Math.floor(gx), bx = Math.min(lw - 1, ax + 1), fx = gx - ax;
      const a = (ay * lw + ax) * 3, b = (ay * lw + bx) * 3, c2 = (by * lw + ax) * 3, d = (by * lw + bx) * 3;
      for (let c = 0; c < 3; c++) {
        const v = (V[a + c] * (1 - fx) + V[b + c] * fx) * (1 - fy) + (V[c2 + c] * (1 - fx) + V[d + c] * fx) * fy;
        G[p * 4 + c] = Math.max(0, Math.min(255, Math.round(G[p * 4 + c] + v)));
      }
    }
  }
  return gen;
}

/** mask (w x h) moved by (dx, dy); what moves past the sides is dropped. */
export function shiftMask(mask, w, h, dx, dy) {
  const out = new Float32Array(w * h);
  for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) { const sy = y - dy; for (let x = Math.max(0, dx); x < Math.min(w, w + dx); x++) out[y * w + x] = mask[sy * w + x - dx]; }
  return out;
}
/** The part of box b that is inside a w x h picture, or null. */
export function clipBox(b, w, h) {
  const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y)), x1 = Math.min(w, Math.ceil(b.x + b.w)), y1 = Math.min(h, Math.ceil(b.y + b.h));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** The box around the pixels of a mask above 0.02, grown by pad and kept inside w x h, or null. */
export function maskBox(mask, w, h, pad = 0) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) if (mask[o + x] > 0.02) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Part of a full-size mask (w wide) as its own array, for the box b. */
export function cropMask(mask, w, b, dx = 0, dy = 0, h = Infinity) {
  const out = new Float32Array(b.w * b.h);
  for (let y = 0; y < b.h; y++) { const sy = b.y + y - dy; if (sy < 0 || sy >= h) continue; for (let x = 0; x < b.w; x++) { const sx = b.x + x - dx; if (sx < 0 || sx >= w) continue; out[y * b.w + x] = mask[sy * w + sx]; } }
  return out;
}
