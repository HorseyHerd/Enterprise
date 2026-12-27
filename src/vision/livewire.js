// Live wire for the magnetic lasso: the cheapest path between two points over a cost map where strong edges in
// the picture are cheap, so the path clings to the outline of things (the "intelligent scissors" idea).
// Plain JavaScript on this device: a few milliseconds per path.

/** Small binary heap of (node, key) pairs; old entries are skipped when popped (lazy deletion). */
class Heap {
  constructor(cap = 1024) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(v, k) {
    if (this.n === this.k.length) { const k2 = new Float64Array(this.n * 2); k2.set(this.k); this.k = k2; const v2 = new Int32Array(this.n * 2); v2.set(this.v); this.v = v2; }
    let i = this.n++; const K = this.k, V = this.v;
    while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = k; V[i] = v;
  }
  pop() {
    const K = this.k, V = this.v; const top = V[0]; this.topKey = K[0]; const n = --this.n; if (n <= 0) return top;
    const k = K[n], v = V[n]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
    K[i] = k; V[i] = v; return top;
  }
}

export class LiveWire {
  /** img: ImageData of the picture as it looks (RGBA). Big pictures are measured at most maxSide pixels across. */
  constructor(img, { maxSide = 2048 } = {}) {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height)); this.s = s; this.iw = img.width; this.ih = img.height;
    const W = (this.w = Math.max(2, Math.round(img.width * s))), H = (this.h = Math.max(2, Math.round(img.height * s)));
    const src = img.data, sw = img.width, sh = img.height;
    // Brightness at the working size (average of the source pixels each working pixel covers, up to 3x3 samples).
    const lum = new Float32Array(W * H); const step = 1 / s;
    for (let y = 0; y < H; y++) {
      const y0 = y * step, y1 = Math.min(sh - 1, Math.floor((y + 1) * step - 1e-6));
      for (let x = 0; x < W; x++) {
        const x0 = x * step, x1 = Math.min(sw - 1, Math.floor((x + 1) * step - 1e-6)); let sum = 0, n = 0;
        const ys = Math.max(1, Math.ceil((y1 - y0 + 1) / 3)), xs = Math.max(1, Math.ceil((x1 - x0 + 1) / 3));
        for (let yy = Math.floor(y0); yy <= y1; yy += ys) for (let xx = Math.floor(x0); xx <= x1; xx += xs) { const o = (yy * sw + xx) * 4; const a = src[o + 3] / 255; sum += (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2]) * a + 255 * (1 - a) * 0.5; n++; }
        lum[y * W + x] = sum / Math.max(1, n) / 255;
      }
    }
    // A light blur so noise and grain do not look like edges.
    const b = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let sum = 0, n = 0; for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= H) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= W) continue; const wgt = dx && dy ? 1 : dx || dy ? 2 : 4; sum += lum[yy * W + xx] * wgt; n += wgt; } } b[y * W + x] = sum / n; }
    // Edge strength (Sobel), then the cost of stepping on each pixel: low on strong edges.
    const g = new Float32Array(W * H); const hist = new Uint32Array(512); let gmax = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = (dx) => Math.min(W - 1, Math.max(0, x + dx)), Y = (dy) => Math.min(H - 1, Math.max(0, y + dy)) * W;
      const gx = b[Y(-1) + X(1)] + 2 * b[Y(0) + X(1)] + b[Y(1) + X(1)] - b[Y(-1) + X(-1)] - 2 * b[Y(0) + X(-1)] - b[Y(1) + X(-1)];
      const gy = b[Y(1) + X(-1)] + 2 * b[Y(1) + X(0)] + b[Y(1) + X(1)] - b[Y(-1) + X(-1)] - 2 * b[Y(-1) + X(0)] - b[Y(-1) + X(1)];
      const m = Math.hypot(gx, gy); g[y * W + x] = m; if (m > gmax) gmax = m;
    }
    if (gmax > 0) for (let i = 0; i < g.length; i++) hist[Math.min(511, Math.floor((g[i] / gmax) * 511))]++;
    // Normalize by a high percentile rather than the single strongest edge, so ordinary edges count too.
    let acc = 0, p98 = gmax; const want = g.length * 0.98; for (let i = 0; i < 512; i++) { acc += hist[i]; if (acc >= want) { p98 = Math.max(1e-6, ((i + 1) / 512) * gmax); break; } }
    const cost = (this.cost = new Float32Array(W * H));
    for (let i = 0; i < g.length; i++) { const e = Math.min(1, g[i] / p98); cost[i] = 0.015 + Math.pow(1 - e, 1.6); }
  }
  /** The edge-hugging path from a to b (picture pixels), as a list of points from a to b. */
  path(a, b, { margin = 40, maxSide = 700 } = {}) {
    const s = this.s, W = this.w, H = this.h;
    const ax = Math.min(W - 1, Math.max(0, Math.round(a.x * s))), ay = Math.min(H - 1, Math.max(0, Math.round(a.y * s)));
    const bx = Math.min(W - 1, Math.max(0, Math.round(b.x * s))), by = Math.min(H - 1, Math.max(0, Math.round(b.y * s)));
    if (ax === bx && ay === by) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    const x0 = Math.max(0, Math.min(ax, bx) - margin), y0 = Math.max(0, Math.min(ay, by) - margin), x1 = Math.min(W - 1, Math.max(ax, bx) + margin), y1 = Math.min(H - 1, Math.max(ay, by) + margin);
    const ww = x1 - x0 + 1, hh = y1 - y0 + 1;
    if (ww > maxSide || hh > maxSide) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }]; // too far apart: a straight line
    const n = ww * hh; const dist = new Float32Array(n).fill(Infinity); const prev = new Int32Array(n).fill(-1); const done = new Uint8Array(n);
    const start = (ay - y0) * ww + (ax - x0), goal = (by - y0) * ww + (bx - x0);
    const heap = new Heap(Math.min(1 << 20, n * 2)); dist[start] = 0; heap.push(start, 0);
    const cost = this.cost; const D = Math.SQRT2;
    while (heap.n) {
      const u = heap.pop(); if (done[u]) continue; done[u] = 1; if (u === goal) break;
      const ux = u % ww, uy = (u - ux) / ww; const du = dist[u];
      for (let dy = -1; dy <= 1; dy++) {
        const vy = uy + dy; if (vy < 0 || vy >= hh) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue; const vx = ux + dx; if (vx < 0 || vx >= ww) continue;
          const v = vy * ww + vx; if (done[v]) continue;
          const nd = du + cost[(y0 + vy) * W + (x0 + vx)] * (dx && dy ? D : 1);
          if (nd < dist[v]) { dist[v] = nd; prev[v] = u; heap.push(v, nd); }
        }
      }
    }
    if (prev[goal] < 0) return [{ x: a.x, y: a.y }, { x: b.x, y: b.y }];
    const out = []; for (let v = goal; v >= 0; v = v === start ? -1 : prev[v]) { const vx = v % ww, vy = (v - vx) / ww; out.push({ x: (x0 + vx + 0.5) / s - 0.5, y: (y0 + vy + 0.5) / s - 0.5 }); }
    out.reverse(); out[0] = { x: a.x, y: a.y }; out[out.length - 1] = { x: b.x, y: b.y };
    return out;
  }
}

/** Length of a polyline. */
export function polyLength(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); return L; }
