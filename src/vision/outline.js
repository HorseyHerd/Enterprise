// Selection outlines and previews shared by Photo, Video and Effects:
//  - maskOutline: the edges of a mask as closed, connected polylines (not loose pixel segments),
//    so a dashed "marching ants" line runs smoothly along them.
//  - drawAnts: the classic moving black-and-white dashed outline of a selection.
//  - maskTint: a low-opacity colored overlay of a mask (the blue "this is what you'll select" preview).

/**
 * Trace the boundary of a mask (values >= thr are inside) with marching squares and link the pieces
 * into closed polylines. Coordinates are in mask pixels (pixel centers at x + 0.5).
 * mask: any array-like of numbers (0..1 floats, or 0..255 with thr 128). Returns [Float32Array [x0,y0,x1,y1,...]].
 */
export function maskOutline(mask, w, h, { thr = 0.5, simplify = 0.45 } = {}) {
  const inside = (x, y) => (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] >= thr ? 1 : 0);
  // Edge midpoints get integer ids: horizontal edge (x, y)-(x+1, y) and vertical edge (x, y)-(x, y+1) on the
  // (w+2) x (h+2) lattice of pixel centers (shifted by one so the border is outside the image).
  const W2 = w + 2;
  const hEdge = (x, y) => ((y + 1) * W2 + (x + 1)) * 2;
  const vEdge = (x, y) => ((y + 1) * W2 + (x + 1)) * 2 + 1;
  const next = new Map(); // edge id -> edge id (segments are oriented so the inside is on the left)
  const link = (a, b) => next.set(a, b);
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = inside(x, y), tr = inside(x + 1, y), br = inside(x + 1, y + 1), bl = inside(x, y + 1);
      const c = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (c === 0 || c === 15) continue;
      const T = hEdge(x, y), B = hEdge(x, y + 1), L = vEdge(x, y), R = vEdge(x + 1, y);
      switch (c) {
        case 1: link(L, T); break;
        case 2: link(T, R); break;
        case 3: link(L, R); break;
        case 4: link(R, B); break;
        case 5: link(L, T); link(R, B); break; // saddle: keep the two corners apart
        case 6: link(T, B); break;
        case 7: link(L, B); break;
        case 8: link(B, L); break;
        case 9: link(B, T); break;
        case 10: link(T, R); link(B, L); break;
        case 11: link(B, R); break;
        case 12: link(R, L); break;
        case 13: link(R, T); break;
        case 14: link(T, L); break;
      }
    }
  }
  const pos = (id) => {
    const e = id >> 1, ex = (e % W2) - 1, ey = Math.floor(e / W2) - 1;
    return id & 1 ? [ex + 0.5, ey + 1] : [ex + 1, ey + 0.5]; // vertical edge midpoint / horizontal edge midpoint
  };
  const polys = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const pts = []; let id = start, guard = 0;
    while (next.has(id) && guard++ < 1e7) { const [px, py] = pos(id); pts.push(px, py); const n = next.get(id); next.delete(id); id = n; }
    if (pts.length >= 6) polys.push(simplify > 0 ? simplifyClosed(pts, simplify) : Float32Array.from(pts));
  }
  return polys;
}

/** Ramer-Douglas-Peucker on a closed polyline given as [x0,y0,x1,y1,...]. */
function simplifyClosed(pts, eps) {
  const n = pts.length / 2; if (n < 8) return Float32Array.from(pts);
  // Split the ring at its first point and the point farthest from it, then simplify both halves.
  let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = (pts[i * 2] - pts[0]) ** 2 + (pts[i * 2 + 1] - pts[1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = keep[far] = 1;
  const stack = [[0, far], [far, n]]; const e2 = eps * eps;
  while (stack.length) {
    const [a, b] = stack.pop(); const bi = b % n;
    const ax = pts[a * 2], ay = pts[a * 2 + 1], bx = pts[bi * 2], by = pts[bi * 2 + 1];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy || 1e-9;
    let idx = -1, md = e2;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i * 2] - ax, py = pts[i * 2 + 1] - ay; const cr = px * dy - py * dx; const d = (cr * cr) / len2;
      if (d > md) { md = d; idx = i; }
    }
    if (idx >= 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  const out = []; for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return Float32Array.from(out);
}

/** A Path2D of the outline, scaled from mask pixels (e.g. scale = image width / mask width). */
export function outlinePath(polys, sx = 1, sy = sx, ox = 0, oy = 0) {
  const p = new Path2D();
  for (const q of polys) {
    p.moveTo(q[0] * sx + ox, q[1] * sy + oy);
    for (let i = 2; i < q.length; i += 2) p.lineTo(q[i] * sx + ox, q[i + 1] * sy + oy);
    p.closePath();
  }
  return p;
}

/** Moving black-and-white dashes ("marching ants") along a path given in screen pixels. */
export function drawAnts(ctx, path, time = performance.now(), { width = 1, dash = 4 } = {}) {
  ctx.save();
  ctx.lineWidth = width; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
  ctx.setLineDash([]); ctx.strokeStyle = '#ffffff'; ctx.stroke(path);
  ctx.setLineDash([dash, dash]); ctx.lineDashOffset = -((time / 45) % (dash * 2)); ctx.strokeStyle = '#000000'; ctx.stroke(path);
  ctx.restore();
}

export const PREVIEW_BLUE = [40, 125, 255];

/** A canvas (mask size) tinted where the mask is on: the low-opacity blue preview. data: 0..255 or 0..1 values. */
export function maskTint(data, w, h, { color = PREVIEW_BLUE, alpha = 0.36, scale = data instanceof Uint8Array || data instanceof Uint8ClampedArray ? 1 / 255 : 1 } = {}) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d'); const img = x.createImageData(w, h); const d = img.data; const a = 255 * alpha;
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    const v = data[i] * scale; if (v <= 0.02) continue;
    d[j] = color[0]; d[j + 1] = color[1]; d[j + 2] = color[2]; d[j + 3] = Math.min(1, v) * a;
  }
  x.putImageData(img, 0, 0); return c;
}

/** Bounding box of mask values >= thr, in mask pixels, or null. */
export function maskBounds(mask, w, h, thr = 0.5) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const r = y * w; for (let x = 0; x < w; x++) if (mask[r + x] >= thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
