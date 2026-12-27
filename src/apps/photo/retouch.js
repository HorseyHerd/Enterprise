// Retouching maths for Enterprise Photo, all on this computer:
//  - fixRedEye: finds the red pupil around a point (or in a box) and makes it dark, keeping the catch light.
//  - seamlessPaste: copies pixels into an area so its edges melt into what is around it (gradient-domain
//    blending: the copied texture is kept, while its color and light are shifted to match the surroundings).
//    The Patch tool and Content-aware move use it.
//  - maskDistance: how far each pixel inside a mask is from its edge (for softening and blending).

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
