// Enterprise Subject / Enterprise Precise: on-device object selection written for Enterprise.
// Pipeline: SLIC superpixels -> geodesic saliency + click seeds -> GrabCut-style iterative graph cut
// with color mixture models -> (precise) pixel-level graph cut in a boundary band -> guided-filter edges.
import { toLab, downscale, resizeMask, guidedFilterColor, cleanMask, gradient, luminance, boxBlur } from './core.js';

/* ---------------- SLIC superpixels ---------------- */
export function slic(lab, w, h, K = 700, m = 12, iters = 6) {
  const n = w * h; const S = Math.max(4, Math.sqrt(n / K));
  const centers = [];
  for (let y = S / 2; y < h; y += S) for (let x = S / 2; x < w; x += S) {
    let bx = Math.round(x), by = Math.round(y), best = Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.min(w - 2, Math.max(1, bx + dx)), yy = Math.min(h - 2, Math.max(1, by + dy)), i = yy * w + xx;
      const g = Math.abs(lab[(i + 1) * 3] - lab[(i - 1) * 3]) + Math.abs(lab[(i + w) * 3] - lab[(i - w) * 3]);
      if (g < best) { best = g; bx = xx; by = yy; }
    }
    const i = by * w + bx; centers.push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2], bx, by]);
  }
  const labels = new Int32Array(n).fill(-1); const dist = new Float32Array(n);
  const inv = (m * m) / (S * S); const R = Math.ceil(S);
  for (let it = 0; it < iters; it++) {
    dist.fill(Infinity);
    for (let k = 0; k < centers.length; k++) {
      const [L, A, B, cx, cy] = centers[k];
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R)), y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * w + x, j = i * 3;
        const dl = lab[j] - L, da = lab[j + 1] - A, db = lab[j + 2] - B, dx = x - cx, dy = y - cy;
        const d = dl * dl + da * da + db * db + (dx * dx + dy * dy) * inv;
        if (d < dist[i]) { dist[i] = d; labels[i] = k; }
      }
    }
    const acc = centers.map(() => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const k = labels[i]; if (k < 0) continue; const a = acc[k], j = i * 3; a[0] += lab[j]; a[1] += lab[j + 1]; a[2] += lab[j + 2]; a[3] += i % w; a[4] += (i / w) | 0; a[5]++; }
    for (let k = 0; k < centers.length; k++) { const a = acc[k]; if (a[5]) centers[k] = [a[0] / a[5], a[1] / a[5], a[2] / a[5], a[3] / a[5], a[4] / a[5]]; }
  }
  // Enforce connectivity: relabel fragments smaller than S*S/4 into a neighbor.
  const out = new Int32Array(n).fill(-1); const q = new Int32Array(n); let next = 0; const minSize = (S * S) / 4;
  for (let s = 0; s < n; s++) {
    if (out[s] >= 0) continue;
    const lbl = labels[s]; let head = 0, tail = 0; q[tail++] = s; out[s] = next; let adj = -1;
    while (head < tail) {
      const p = q[head++]; const x = p % w, y = (p / w) | 0;
      for (const nb of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (nb < 0) continue;
        if (out[nb] < 0 && labels[nb] === lbl) { out[nb] = next; q[tail++] = nb; }
        else if (out[nb] >= 0 && out[nb] !== next) adj = out[nb];
      }
    }
    if (tail < minSize && adj >= 0) { for (let i = 0; i < tail; i++) out[q[i]] = adj; } else next++;
  }
  return { labels: out, count: next };
}

/* ---------------- Superpixel graph ---------------- */
function spGraph(labels, count, lab, w, h) {
  const sp = Array.from({ length: count }, () => ({ L: 0, A: 0, B: 0, x: 0, y: 0, n: 0, border: 0, nb: new Map() }));
  for (let i = 0; i < w * h; i++) {
    const k = labels[i]; const s = sp[k]; const j = i * 3; const x = i % w, y = (i / w) | 0;
    s.L += lab[j]; s.A += lab[j + 1]; s.B += lab[j + 2]; s.x += x; s.y += y; s.n++;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) s.border++;
    if (x < w - 1) { const r = labels[i + 1]; if (r !== k) { s.nb.set(r, (s.nb.get(r) || 0) + 1); sp[r].nb.set(k, (sp[r].nb.get(k) || 0) + 1); } }
    if (y < h - 1) { const d = labels[i + w]; if (d !== k) { s.nb.set(d, (s.nb.get(d) || 0) + 1); sp[d].nb.set(k, (sp[d].nb.get(k) || 0) + 1); } }
  }
  for (const s of sp) { if (s.n) { s.L /= s.n; s.A /= s.n; s.B /= s.n; s.x /= s.n; s.y /= s.n; } }
  return sp;
}
const cdist2 = (a, b) => (a.L - b.L) ** 2 + (a.A - b.A) ** 2 + (a.B - b.B) ** 2;

/* ---------------- Geodesic distances (Dijkstra on the superpixel graph) ---------------- */
function geodesic(sp, sources, weightFn) {
  const n = sp.length; const d = new Float64Array(n).fill(Infinity); const heap = [];
  const push = (i, v) => { heap.push([v, i]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0]; const last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (; ;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
  for (const s of sources) { d[s] = 0; push(s, 0); }
  while (heap.length) {
    const [dv, i] = pop(); if (dv > d[i]) continue;
    for (const [j] of sp[i].nb) { const nd = dv + weightFn(i, j); if (nd < d[j]) { d[j] = nd; push(j, nd); } }
  }
  return d;
}

/** Saliency per superpixel: geodesic color distance to the image border, with a center prior. */
function saliency(sp, w, h) {
  const border = []; sp.forEach((s, i) => { if (s.border) border.push(i); });
  const g = geodesic(sp, border, (i, j) => Math.max(0, Math.sqrt(cdist2(sp[i], sp[j])) - 3));
  let max = 1e-6; for (const v of g) if (v > max && isFinite(v)) max = v;
  return sp.map((s, i) => {
    const cx = (s.x / w - 0.5) / 0.45, cy = (s.y / h - 0.5) / 0.5;
    const center = Math.exp(-(cx * cx + cy * cy) * 0.9);
    return (g[i] / max) * (0.55 + 0.45 * center);
  });
}
function otsu(values) {
  const bins = 64, hist = new Array(bins).fill(0); for (const v of values) hist[Math.min(bins - 1, Math.floor(v * bins))]++;
  const total = values.length; let sum = 0; for (let i = 0; i < bins; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, th = 0.5;
  for (let i = 0; i < bins; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sumB += i * hist[i]; const mB = sumB / wB, mF = (sum - sumB) / wF; const v = wB * wF * (mB - mF) ** 2; if (v > best) { best = v; th = (i + 0.5) / bins; } }
  return th;
}

/* ---------------- Gaussian mixture model (diagonal covariance) ---------------- */
function fitGMM(samples, weights, K = 4) {
  const n = samples.length; if (!n) return null;
  K = Math.min(K, n);
  // farthest-point init
  const cent = [samples[0].slice()];
  while (cent.length < K) { let bi = 0, bd = -1; for (let i = 0; i < n; i++) { let md = Infinity; for (const c of cent) md = Math.min(md, (samples[i][0] - c[0]) ** 2 + (samples[i][1] - c[1]) ** 2 + (samples[i][2] - c[2]) ** 2); if (md > bd) { bd = md; bi = i; } } cent.push(samples[bi].slice()); }
  const assign = new Int32Array(n);
  for (let it = 0; it < 8; it++) {
    for (let i = 0; i < n; i++) { let b = 0, bd = Infinity; for (let k = 0; k < K; k++) { const d = (samples[i][0] - cent[k][0]) ** 2 + (samples[i][1] - cent[k][1]) ** 2 + (samples[i][2] - cent[k][2]) ** 2; if (d < bd) { bd = d; b = k; } } assign[i] = b; }
    const acc = cent.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) { const a = acc[assign[i]], wt = weights[i]; a[0] += samples[i][0] * wt; a[1] += samples[i][1] * wt; a[2] += samples[i][2] * wt; a[3] += wt; }
    for (let k = 0; k < K; k++) if (acc[k][3]) cent[k] = [acc[k][0] / acc[k][3], acc[k][1] / acc[k][3], acc[k][2] / acc[k][3]];
  }
  const comps = cent.map((mu) => ({ mu, v: [0, 0, 0], w: 0 }));
  for (let i = 0; i < n; i++) { const c = comps[assign[i]], wt = weights[i]; for (let d = 0; d < 3; d++) c.v[d] += wt * (samples[i][d] - c.mu[d]) ** 2; c.w += wt; }
  const totalW = comps.reduce((s, c) => s + c.w, 0) || 1;
  for (const c of comps) { for (let d = 0; d < 3; d++) c.v[d] = Math.max(c.w ? c.v[d] / c.w : 1, 9); c.w = c.w / totalW || 1e-6; c.logNorm = Math.log(c.w) - 0.5 * Math.log((2 * Math.PI) ** 3 * c.v[0] * c.v[1] * c.v[2]); }
  return { comps: comps.filter((c) => c.w > 0), nll(x) { let s = 0; for (const c of this.comps) s += Math.exp(c.logNorm - 0.5 * ((x[0] - c.mu[0]) ** 2 / c.v[0] + (x[1] - c.mu[1]) ** 2 / c.v[1] + (x[2] - c.mu[2]) ** 2 / c.v[2])); return -Math.log(s + 1e-30); } };
}

/* ---------------- Max-flow / min-cut (Dinic) ---------------- */
export class MaxFlow {
  constructor(n, edgeHint = 16) { this.n = n; this.head = new Int32Array(n).fill(-1); this.to = []; this.cap = []; this.next = []; }
  addEdge(u, v, c, rc = 0) {
    this.to.push(v); this.cap.push(c); this.next.push(this.head[u]); this.head[u] = this.to.length - 1;
    this.to.push(u); this.cap.push(rc); this.next.push(this.head[v]); this.head[v] = this.to.length - 1;
  }
  run(s, t) {
    const n = this.n, to = Int32Array.from(this.to), next = Int32Array.from(this.next), cap = Float64Array.from(this.cap), head = this.head;
    const level = new Int32Array(n), it = new Int32Array(n), q = new Int32Array(n);
    let flow = 0;
    const bfs = () => { level.fill(-1); let h0 = 0, t0 = 0; q[t0++] = s; level[s] = 0; while (h0 < t0) { const u = q[h0++]; for (let e = head[u]; e >= 0; e = next[e]) if (cap[e] > 1e-9 && level[to[e]] < 0) { level[to[e]] = level[u] + 1; q[t0++] = to[e]; } } return level[t] >= 0; };
    const stack = new Int32Array(n), estack = new Int32Array(n);
    const dfs = () => {
      // iterative augmenting path search on the level graph
      let total = 0;
      for (; ;) {
        let sp = 0; stack[0] = s; let u = s;
        while (u !== t) {
          let e = it[u];
          while (e >= 0 && !(cap[e] > 1e-9 && level[to[e]] === level[u] + 1)) e = next[e];
          it[u] = e;
          if (e < 0) { if (u === s) return total; level[u] = -1; sp--; u = stack[sp]; it[u] = next[it[u]]; continue; }
          estack[sp] = e; stack[++sp] = to[e]; u = to[e];
        }
        let f = Infinity; for (let i = 0; i < sp; i++) f = Math.min(f, cap[estack[i]]);
        for (let i = 0; i < sp; i++) { cap[estack[i]] -= f; cap[estack[i] ^ 1] += f; }
        total += f;
        if (!isFinite(f) || f > 1e15) return total;
      }
    };
    let guard = 0;
    while (bfs() && guard++ < 1000) { for (let i = 0; i < n; i++) it[i] = head[i]; flow += dfs(); }
    // source side of the min cut
    const side = new Uint8Array(n); let h0 = 0, t0 = 0; q[t0++] = s; side[s] = 1;
    while (h0 < t0) { const u = q[h0++]; for (let e = head[u]; e >= 0; e = next[e]) if (cap[e] > 1e-9 && !side[to[e]]) { side[to[e]] = 1; q[t0++] = to[e]; } }
    this.side = side; return flow;
  }
}

/* ---------------- GrabCut on superpixels ---------------- */
function grabcutSP(sp, init, hardFg, hardBg, { iters = 5, gamma = 1.6, prior = null } = {}) {
  const n = sp.length; let label = Uint8Array.from(init);
  const meanN = sp.reduce((s, x) => s + x.n, 0) / n;
  let edgeSum = 0, edgeCount = 0, boundarySum = 0;
  for (let i = 0; i < n; i++) for (const [j, len] of sp[i].nb) if (j > i) { edgeSum += cdist2(sp[i], sp[j]); edgeCount++; boundarySum += len; }
  const beta = 1 / (2 * (edgeSum / Math.max(1, edgeCount)) + 1e-6); const meanB = boundarySum / Math.max(1, edgeCount);
  const INF = 1e12;
  for (let it = 0; it < iters; it++) {
    const fgS = [], fgW = [], bgS = [], bgW = [];
    for (let i = 0; i < n; i++) { const s = sp[i]; (label[i] ? fgS : bgS).push([s.L, s.A, s.B]); (label[i] ? fgW : bgW).push(s.n); }
    if (!fgS.length || !bgS.length) break;
    const fg = fitGMM(fgS, fgW, 5), bg = fitGMM(bgS, bgW, 6);
    const g = new MaxFlow(n + 2); const S = n, T = n + 1;
    for (let i = 0; i < n; i++) {
      const s = sp[i]; const x = [s.L, s.A, s.B]; const scale = Math.sqrt(s.n / meanN);
      let dFg = fg.nll(x) * scale, dBg = bg.nll(x) * scale;
      if (prior) { dFg += prior[i].fg; dBg += prior[i].bg; }
      const m = Math.min(dFg, dBg); dFg -= m; dBg -= m;
      if (hardFg.has(i)) g.addEdge(S, i, INF); else if (hardBg.has(i)) g.addEdge(i, T, INF);
      else { g.addEdge(S, i, dBg); g.addEdge(i, T, dFg); }
    }
    for (let i = 0; i < n; i++) for (const [j, len] of sp[i].nb) if (j > i) { const wgt = gamma * Math.exp(-beta * cdist2(sp[i], sp[j])) * (len / meanB) * 4; g.addEdge(i, j, wgt, wgt); }
    g.run(S, T);
    let changed = 0; const nl = new Uint8Array(n); for (let i = 0; i < n; i++) { nl[i] = g.side[i]; if (nl[i] !== label[i]) changed++; }
    label = nl; if (!changed) break;
  }
  return label;
}

/* ---------------- Pixel-level refinement in a band (Enterprise Precise) ---------------- */
function bandCut(img, w, h, coarse, band = 6) {
  const n = w * h; const lab = toLab(img.data, n);
  const near = boxBlur(coarse, w, h, band);
  const inBand = new Uint8Array(n); const idx = new Int32Array(n).fill(-1); let m = 0;
  for (let i = 0; i < n; i++) if (near[i] > 0.01 && near[i] < 0.99) { inBand[i] = 1; idx[i] = m++; }
  if (!m) return coarse;
  // Color models from confident pixels (sampled for speed).
  const fgS = [], bgS = []; const step = Math.max(1, Math.floor(n / 6000));
  for (let i = 0; i < n; i += step) { if (inBand[i]) continue; (coarse[i] > 0.5 ? fgS : bgS).push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]); }
  if (fgS.length < 10 || bgS.length < 10) return coarse;
  const fg = fitGMM(fgS, fgS.map(() => 1), 5), bg = fitGMM(bgS, bgS.map(() => 1), 5);
  let es = 0, ec = 0;
  for (let i = 0; i < n; i++) if (inBand[i]) { const x = i % w; if (x < w - 1) { es += (lab[i * 3] - lab[i * 3 + 3]) ** 2 + (lab[i * 3 + 1] - lab[i * 3 + 4]) ** 2 + (lab[i * 3 + 2] - lab[i * 3 + 5]) ** 2; ec++; } }
  const beta = 1 / (2 * (es / Math.max(1, ec)) + 1e-6);
  const g = new MaxFlow(m + 2); const S = m, T = m + 1; const INF = 1e12; const gamma = 22;
  for (let i = 0; i < n; i++) {
    if (!inBand[i]) continue; const k = idx[i]; const x = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]];
    let dF = fg.nll(x), dB = bg.nll(x); const mn = Math.min(dF, dB); dF -= mn; dB -= mn;
    g.addEdge(S, k, dB); g.addEdge(k, T, dF);
    const px = i % w, py = (i / w) | 0;
    for (const [dx, dy, dl] of [[1, 0, 1], [0, 1, 1], [1, 1, Math.SQRT2], [-1, 1, Math.SQRT2]]) {
      const qx = px + dx, qy = py + dy; if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue; const j = qy * w + qx;
      const d2 = (lab[i * 3] - lab[j * 3]) ** 2 + (lab[i * 3 + 1] - lab[j * 3 + 1]) ** 2 + (lab[i * 3 + 2] - lab[j * 3 + 2]) ** 2;
      const wgt = (gamma / dl) * Math.exp(-beta * d2);
      if (inBand[j]) g.addEdge(k, idx[j], wgt, wgt);
      else if (coarse[j] > 0.5) g.addEdge(S, k, wgt); else g.addEdge(k, T, wgt);
    }
  }
  g.run(S, T);
  const out = Float32Array.from(coarse, (v) => (v > 0.5 ? 1 : 0));
  for (let i = 0; i < n; i++) if (inBand[i]) out[i] = g.side[idx[i]] ? 1 : 0;
  void INF; return out;
}

/* ---------------- Public API ---------------- */
/**
 * Select an object.
 * img: ImageData (full resolution). opts: {points:[{x,y,positive}], box:{x,y,w,h}, mode:'fast'|'precise', work: 320}
 * Returns {mask: Float32Array (img.width*img.height, 0..1)}
 */
export async function selectObject(img, opts = {}) {
  const { points = [], box = null, mode = 'fast' } = opts;
  const W = img.width, H = img.height;
  const small = downscale(img, opts.work || (mode === 'precise' ? 400 : 320));
  const w = small.width, h = small.height, sx = w / W, sy = h / H;
  const lab = toLab(small.data, w * h);
  const { labels, count } = slic(lab, w, h, mode === 'precise' ? 1000 : 700, 12, 6);
  const sp = spGraph(labels, count, lab, w, h);
  const at = (p) => labels[Math.min(h - 1, Math.max(0, Math.round(p.y * sy))) * w + Math.min(w - 1, Math.max(0, Math.round(p.x * sx)))];
  const hardFg = new Set(points.filter((p) => p.positive !== false).map(at));
  const hardBg = new Set(points.filter((p) => p.positive === false).map(at));
  const sal = saliency(sp, w, h);
  let init = new Uint8Array(count); let prior = null;

  if (box) {
    const bx0 = box.x * sx, by0 = box.y * sy, bx1 = (box.x + box.w) * sx, by1 = (box.y + box.h) * sy;
    sp.forEach((s, i) => { const inside = s.x >= bx0 && s.x <= bx1 && s.y >= by0 && s.y <= by1; init[i] = inside ? 1 : 0; if (!inside) hardBg.add(i); });
    // the center of the box is very likely the object
    const c = at({ x: box.x + box.w / 2, y: box.y + box.h / 2 }); if (!hardBg.has(c)) hardFg.add(c);
  } else if (hardFg.size) {
    const th = otsu(sal);
    const clickedSalient = [...hardFg].every((i) => sal[i] >= th * 0.85);
    if (clickedSalient) {
      // The click is on a stand-out object (a person, a product…): take the whole salient object it belongs to.
      sp.forEach((s, i) => { init[i] = sal[i] > th ? 1 : 0; if (s.border && sal[i] < th * 0.5) hardBg.add(i); });
      prior = sp.map((s, i) => ({ fg: (1 - Math.min(1, sal[i] / (th * 1.5))) * 2.5, bg: Math.min(1, sal[i] / (th * 1.5)) * 2.5 }));
    } else {
      // Background or low-contrast object: grow by color similarity along the image (geodesic distance).
      const geo = geodesic(sp, [...hardFg], (i, j) => Math.sqrt(cdist2(sp[i], sp[j])) + 0.5);
      let gmax = 0; for (const v of geo) if (isFinite(v) && v > gmax) gmax = v;
      prior = sp.map((s, i) => { const gd = geo[i] / (gmax || 1); return { fg: gd * 6, bg: (1 - gd) * 2 }; });
      sp.forEach((s, i) => { init[i] = geo[i] / gmax < 0.18 ? 1 : 0; });
      const fgCols = [...hardFg].map((i) => sp[i]);
      sp.forEach((s, i) => { if (s.border && !hardFg.has(i) && Math.min(...fgCols.map((c) => cdist2(c, s))) > 400 && geo[i] / gmax > 0.3) hardBg.add(i); });
    }
    for (const i of hardFg) init[i] = 1;
  } else {
    // Automatic main subject.
    const th = otsu(sal);
    sp.forEach((s, i) => { init[i] = sal[i] > th ? 1 : 0; if (sal[i] > Math.min(0.95, th * 1.6)) hardFg.add(i); if (s.border && sal[i] < th * 0.5) hardBg.add(i); });
    if (!hardFg.size) { let best = 0; sal.forEach((v, i) => { if (v > sal[best]) best = i; }); hardFg.add(best); }
  }
  for (const i of hardBg) { init[i] = 0; hardFg.delete(i); }
  if (!init.some((v) => v)) for (const i of hardFg) init[i] = 1;

  const label = grabcutSP(sp, init, hardFg, hardBg, { prior });
  let coarse = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) coarse[i] = label[labels[i]];
  const seedIdx = [...hardFg].map((k) => { const s = sp[k]; return Math.round(s.y) * w + Math.round(s.x); });
  coarse = cleanMask(coarse, w, h, seedIdx);
  if (mode === 'precise') coarse = cleanMask(bandCut(small, w, h, coarse, 5), w, h, seedIdx);

  // Edge refinement with a guided filter at a medium resolution, then upsample.
  const mid = downscale(img, Math.min(1024, Math.max(W, H)));
  const mw = mid.width, mh = mid.height;
  const midMask = resizeMask(coarse, w, h, mw, mh);
  const r = Math.max(2, Math.round(Math.min(mw, mh) * (mode === 'precise' ? 0.008 : 0.012)));
  let refined = guidedFilterColor(mid.data, mw, mh, midMask, r, mode === 'precise' ? 2e-4 : 6e-4);
  for (let i = 0; i < refined.length; i++) { const v = (refined[i] - 0.5) * 1.6 + 0.5; refined[i] = v < 0 ? 0 : v > 1 ? 1 : v; }
  return { mask: resizeMask(refined, mw, mh, W, H), width: W, height: H };
}

/** Magic wand: flood fill by color similarity. tolerance 0..100. */
export function magicWand(img, x, y, { tolerance = 32, contiguous = true } = {}) {
  const { width: w, height: h, data } = img; const n = w * h;
  const out = new Float32Array(n); x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return out;
  const s = (y * w + x) * 4; const r0 = data[s], g0 = data[s + 1], b0 = data[s + 2], a0 = data[s + 3];
  const tol = (tolerance / 100) ** 1.2 * 442;
  const near = (i) => { const j = i * 4; const d = Math.sqrt((data[j] - r0) ** 2 + (data[j + 1] - g0) ** 2 + (data[j + 2] - b0) ** 2 + ((data[j + 3] - a0) * 0.5) ** 2); return d <= tol ? 1 - (d / (tol + 1e-6)) * 0.15 : 0; };
  if (!contiguous) { for (let i = 0; i < n; i++) out[i] = near(i) ? 1 : 0; return out; }
  const seen = new Uint8Array(n); const q = new Int32Array(n); let head = 0, tail = 0; q[tail++] = y * w + x; seen[y * w + x] = 1;
  while (head < tail) {
    const p = q[head++]; out[p] = 1; const px = p % w, py = (p / w) | 0;
    if (px > 0 && !seen[p - 1]) { seen[p - 1] = 1; if (near(p - 1)) q[tail++] = p - 1; }
    if (px < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; if (near(p + 1)) q[tail++] = p + 1; }
    if (py > 0 && !seen[p - w]) { seen[p - w] = 1; if (near(p - w)) q[tail++] = p - w; }
    if (py < h - 1 && !seen[p + w]) { seen[p + w] = 1; if (near(p + w)) q[tail++] = p + w; }
  }
  return out;
}

/** Select all pixels close to a color (soft edges). */
export function colorRange(img, [r0, g0, b0], tolerance = 30) {
  const { data } = img; const n = img.width * img.height; const out = new Float32Array(n); const tol = (tolerance / 100) * 300;
  for (let i = 0, j = 0; i < n; i++, j += 4) { const d = Math.sqrt((data[j] - r0) ** 2 + (data[j + 1] - g0) ** 2 + (data[j + 2] - b0) ** 2); out[i] = d < tol ? 1 : d < tol * 1.4 ? 1 - (d - tol) / (tol * 0.4) : 0; }
  return out;
}

/** Sky detection heuristic: bright, blue-ish or overcast regions connected to the top edge. */
export function selectSky(img) {
  const { width: w, height: h, data } = img; const n = w * h; const cand = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = data[j], g = data[j + 1], b = data[j + 2]; const y = (i / w) | 0;
    const bright = (r + g + b) / 3; const blue = b - Math.max(r, g * 0.95);
    cand[i] = y < h * 0.75 && ((blue > 8 && bright > 90) || (bright > 185 && Math.max(r, g, b) - Math.min(r, g, b) < 40)) ? 1 : 0;
  }
  const seeds = []; for (let x = 0; x < w; x += 4) if (cand[x]) seeds.push(x);
  return cleanMask(cand, w, h, seeds);
}

export { gradient, luminance };
