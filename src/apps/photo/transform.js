// Free transform, mesh warp and liquify for Enterprise Photo.
// Everything here works on plain canvases so it can be reused (and tested) outside the app.
import { makeCanvas } from '../../core/dom.js';

/** Bounding box of the visible (non-transparent) pixels of a canvas. Falls back to the whole canvas. */
export function contentBounds(canvas) {
  const { width: w, height: h } = canvas; const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) { const row = y * w * 4; for (let x = 0; x < w; x++) if (d[row + x * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? { x: 0, y: 0, w, h, empty: true } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Copy a region of a canvas into its own canvas. */
export function cropCanvas(src, r) { const c = makeCanvas(Math.max(1, r.w), Math.max(1, r.h)); c.getContext('2d').drawImage(src, -r.x, -r.y); return c; }

/* ------------------------------------------------------------------ */
/* Free transform: center (cx, cy), size (w, h) in document pixels,   */
/* rotation in radians, flips. Drawn from the original pixels each     */
/* time so repeated changes never lose quality.                        */
/* ------------------------------------------------------------------ */
export function drawTransformed(ctx, img, t) {
  ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.translate(t.cx, t.cy); ctx.rotate(t.rot || 0); ctx.scale(t.flipX ? -1 : 1, t.flipY ? -1 : 1);
  ctx.drawImage(img, -t.w / 2, -t.h / 2, t.w, t.h); ctx.restore();
}
/** Corners of a transform box in document space, clockwise from top-left. */
export function boxCorners(t) {
  const c = Math.cos(t.rot || 0), s = Math.sin(t.rot || 0);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const lx = (a * t.w) / 2, ly = (b * t.h) / 2; return { x: t.cx + lx * c - ly * s, y: t.cy + lx * s + ly * c }; });
}
/** Point in the box's own (unrotated, centered) frame. */
export function toLocal(t, p) { const c = Math.cos(-(t.rot || 0)), s = Math.sin(-(t.rot || 0)); const dx = p.x - t.cx, dy = p.y - t.cy; return { x: dx * c - dy * s, y: dx * s + dy * c }; }
export function toWorld(t, l) { const c = Math.cos(t.rot || 0), s = Math.sin(t.rot || 0); return { x: t.cx + l.x * c - l.y * s, y: t.cy + l.x * s + l.y * c }; }

/**
 * Resize by dragging a handle. hx, hy in {-1, 0, 1} say which handle; the opposite side stays put.
 * keep: keep proportions. fromCenter: resize around the middle (Alt).
 */
export function resizeFromHandle(t0, hx, hy, p, { keep = false, fromCenter = false } = {}) {
  const L = toLocal(t0, p); const t = { ...t0 };
  const ax = fromCenter ? 0 : (-hx * t0.w) / 2, ay = fromCenter ? 0 : (-hy * t0.h) / 2; // anchor (local)
  let w = t0.w, h = t0.h;
  if (hx) w = Math.max(1, fromCenter ? Math.abs(L.x) * 2 : (L.x - ax) * hx);
  if (hy) h = Math.max(1, fromCenter ? Math.abs(L.y) * 2 : (L.y - ay) * hy);
  if (keep) {
    const s = hx && hy ? Math.max(w / t0.w, h / t0.h) : hx ? w / t0.w : h / t0.h;
    w = Math.max(1, t0.w * s); h = Math.max(1, t0.h * s);
  }
  const cxL = fromCenter ? 0 : hx ? ax + (hx * w) / 2 : 0, cyL = fromCenter ? 0 : hy ? ay + (hy * h) / 2 : 0;
  const c = toWorld(t0, { x: cxL, y: cyL }); t.cx = c.x; t.cy = c.y; t.w = w; t.h = h;
  return t;
}

/* ------------------------------------------------------------------ */
/* Mesh warp: a grid of control points over the image. The surface     */
/* passes through every point (Catmull-Rom), so what you drag is what  */
/* moves. Rendered as many small textured triangles.                   */
/* ------------------------------------------------------------------ */
export function newWarpGrid(r, n = 4) {
  const pts = []; for (let j = 0; j < n; j++) { const row = []; for (let i = 0; i < n; i++) row.push({ x: r.x + (i / (n - 1)) * r.w, y: r.y + (j / (n - 1)) * r.h }); pts.push(row); }
  return { n, rect: { ...r }, pts };
}
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };
/** Surface point for (u, v) in [0, 1]². Edges are extended linearly so borders stay straight unless bent. */
export function warpPoint(g, u, v) {
  const n = g.n, P = (i, j) => {
    // Reflect beyond the edges (linear extrapolation) so the border spans behave naturally.
    const ci = Math.min(n - 1, Math.max(0, i)), cj = Math.min(n - 1, Math.max(0, j));
    let p = g.pts[cj][ci];
    if (i !== ci || j !== cj) { const qi = Math.min(n - 1, Math.max(0, ci + (i < 0 ? 1 : i > n - 1 ? -1 : 0))), qj = Math.min(n - 1, Math.max(0, cj + (j < 0 ? 1 : j > n - 1 ? -1 : 0))); const q = g.pts[qj][qi]; p = { x: 2 * p.x - q.x, y: 2 * p.y - q.y }; }
    return p;
  };
  const fu = u * (n - 1), fv = v * (n - 1); const i = Math.min(n - 2, Math.floor(fu)), j = Math.min(n - 2, Math.floor(fv)); const tu = fu - i, tv = fv - j;
  const row = (jj) => { const a = P(i - 1, jj), b = P(i, jj), c = P(i + 1, jj), d = P(i + 2, jj); return { x: cr(a.x, b.x, c.x, d.x, tu), y: cr(a.y, b.y, c.y, d.y, tu) }; };
  const r0 = row(j - 1), r1 = row(j), r2 = row(j + 1), r3 = row(j + 2);
  return { x: cr(r0.x, r1.x, r2.x, r3.x, tv), y: cr(r0.y, r1.y, r2.y, r3.y, tv) };
}
/** Affine map sending source triangle (u,v) to destination triangle (x,y), as canvas transform(a,b,c,d,e,f). */
export function triangleAffine(u0, v0, u1, v1, u2, v2, x0, y0, x1, y1, x2, y2) {
  const D = u0 * (v1 - v2) - v0 * (u1 - u2) + (u1 * v2 - u2 * v1); if (Math.abs(D) < 1e-9) return null;
  const solve = (a0, a1, a2) => [(a0 * (v1 - v2) - v0 * (a1 - a2) + (a1 * v2 - a2 * v1)) / D, (u0 * (a1 - a2) - a0 * (u1 - u2) + (u1 * a2 - u2 * a1)) / D, (u0 * (v1 * a2 - v2 * a1) - v0 * (u1 * a2 - u2 * a1) + a0 * (u1 * v2 - u2 * v1)) / D];
  const [a, c, e] = solve(x0, x1, x2), [b, d, f] = solve(y0, y1, y2);
  return [a, b, c, d, e, f];
}
function drawTri(ctx, img, s, d) {
  const m = triangleAffine(s[0].x, s[0].y, s[1].x, s[1].y, s[2].x, s[2].y, d[0].x, d[0].y, d[1].x, d[1].y, d[2].x, d[2].y); if (!m) return;
  // Grow the clip triangle by ~0.7px so neighbouring triangles overlap and no hairline seams show.
  const cx = (d[0].x + d[1].x + d[2].x) / 3, cy = (d[0].y + d[1].y + d[2].y) / 3;
  ctx.save(); ctx.beginPath();
  d.forEach((q, i) => { const dx = q.x - cx, dy = q.y - cy, len = Math.hypot(dx, dy) || 1, k = (len + 0.7) / len; const X = cx + dx * k, Y = cy + dy * k; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
  ctx.closePath(); ctx.clip(); ctx.transform(...m);
  const x0 = Math.max(0, Math.floor(Math.min(s[0].x, s[1].x, s[2].x)) - 1), y0 = Math.max(0, Math.floor(Math.min(s[0].y, s[1].y, s[2].y)) - 1);
  const x1 = Math.min(img.width, Math.ceil(Math.max(s[0].x, s[1].x, s[2].x)) + 1), y1 = Math.min(img.height, Math.ceil(Math.max(s[0].y, s[1].y, s[2].y)) + 1);
  if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}
/** Draw `img` (the original pixels, same size as the document) onto ctx, with the grid's rectangle warped by grid g. */
export function drawWarped(ctx, img, g, steps = 32) {
  const r = g.rect; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const S = []; for (let j = 0; j <= steps; j++) { const row = []; for (let i = 0; i <= steps; i++) row.push(warpPoint(g, i / steps, j / steps)); S.push(row); }
  const src = (i, j) => ({ x: r.x + (i / steps) * r.w, y: r.y + (j / steps) * r.h });
  for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
    const a = src(i, j), b = src(i + 1, j), c = src(i + 1, j + 1), d = src(i, j + 1);
    drawTri(ctx, img, [a, b, c], [S[j][i], S[j][i + 1], S[j + 1][i + 1]]);
    drawTri(ctx, img, [a, c, d], [S[j][i], S[j + 1][i + 1], S[j + 1][i]]);
  }
}
/* ------------------------------------------------------------------ */
/* Perspective: four corners that move on their own. A projective map  */
/* (homography) from the unit square to the four corners, drawn as a   */
/* fine mesh of textured triangles.                                    */
/* ------------------------------------------------------------------ */
/** The projective map sending the unit square (0,0) (1,0) (1,1) (0,1) to quad q (four {x, y}, in that order). Returns (u, v) => {x, y}, plus its matrix. */
export function squareToQuad(q) {
  const [p0, p1, p2, p3] = q;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let a, b, c, d, e, f, g, hh;
  const den = dx1 * dy2 - dx2 * dy1;
  if ((Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) || Math.abs(den) < 1e-12) { a = p1.x - p0.x; b = p3.x - p0.x; c = p0.x; d = p1.y - p0.y; e = p3.y - p0.y; f = p0.y; g = 0; hh = 0; }
  else {
    g = (dx3 * dy2 - dx2 * dy3) / den; hh = (dx1 * dy3 - dx3 * dy1) / den;
    a = p1.x - p0.x + g * p1.x; b = p3.x - p0.x + hh * p3.x; c = p0.x;
    d = p1.y - p0.y + g * p1.y; e = p3.y - p0.y + hh * p3.y; f = p0.y;
  }
  const map = (u, v) => { const w = g * u + hh * v + 1; return { x: (a * u + b * v + c) / w, y: (d * u + e * v + f) / w }; };
  map.m = [a, b, c, d, e, f, g, hh, 1]; return map;
}
/** The inverse of squareToQuad: a point inside quad q to its (u, v) in the unit square. */
export function quadToSquare(q) {
  const [a, b, c, d, e, f, g, hh, i] = squareToQuad(q).m;
  // Inverse of the 3x3 matrix [[a b c] [d e f] [g h i]] (adjugate; the scale does not matter).
  const A = e * i - f * hh, B = c * hh - b * i, C = b * f - c * e, D = f * g - d * i, E = a * i - c * g, F = c * d - a * f, G = d * hh - e * g, H = b * g - a * hh, I = a * e - b * d;
  return (x, y) => { const w = G * x + H * y + I; return { u: (A * x + B * y + C) / w, v: (D * x + E * y + F) / w }; };
}
/** Is a quad convex and not folded over (corners in order, all turning the same way)? */
export function quadOK(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4]; const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(z) < 1e-6) return false; const s = Math.sign(z); if (sign && s !== sign) return false; sign = s; }
  return true;
}
/** Draw img (or the part src = {x, y, w, h} of it) with its corners at quad q (top-left, top-right, bottom-right, bottom-left). */
export function drawPerspective(ctx, img, q, steps = 32, src = { x: 0, y: 0, w: img.width, h: img.height }) {
  const H = squareToQuad(q); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const S = []; for (let j = 0; j <= steps; j++) { const row = []; for (let i = 0; i <= steps; i++) row.push(H(i / steps, j / steps)); S.push(row); }
  const sp = (i, j) => ({ x: src.x + (i / steps) * src.w, y: src.y + (j / steps) * src.h });
  for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
    const a = sp(i, j), b = sp(i + 1, j), c = sp(i + 1, j + 1), d = sp(i, j + 1);
    drawTri(ctx, img, [a, b, c], [S[j][i], S[j][i + 1], S[j + 1][i + 1]]);
    drawTri(ctx, img, [a, c, d], [S[j][i], S[j + 1][i + 1], S[j + 1][i]]);
  }
}
/** The size a perspective crop of quad q comes out at: its longest top/bottom and left/right sides. */
export function quadSize(q) {
  const d = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  return { w: Math.max(1, Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2])))), h: Math.max(1, Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])))) };
}
/** Straighten what is inside quad q of img into a w x h rectangle (a perspective crop). */
export function perspectiveCrop(img, q, w, h, steps = 48) {
  const out = makeCanvas(w, h); const x = out.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  const H = squareToQuad(q);
  const S = []; for (let j = 0; j <= steps; j++) { const row = []; for (let i = 0; i <= steps; i++) row.push(H(i / steps, j / steps)); S.push(row); }
  const dp = (i, j) => ({ x: (i / steps) * w, y: (j / steps) * h });
  for (let j = 0; j < steps; j++) for (let i = 0; i < steps; i++) {
    const a = dp(i, j), b = dp(i + 1, j), c = dp(i + 1, j + 1), d = dp(i, j + 1);
    drawTri(x, img, [S[j][i], S[j][i + 1], S[j + 1][i + 1]], [a, b, c]);
    drawTri(x, img, [S[j][i], S[j + 1][i + 1], S[j + 1][i]], [a, c, d]);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Turning the whole picture by any angle.                              */
/* ------------------------------------------------------------------ */
/**
 * New canvas size for turning a w x h picture by `deg` degrees. mode 'grow': everything stays in view (the
 * corners get empty space); 'crop': the biggest rectangle of the same shape with no empty corners; 'same': the size
 * does not change.
 */
export function rotatedSize(w, h, deg, mode = 'grow') {
  const r = (deg * Math.PI) / 180; const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  if (mode === 'same') return { w, h };
  if (mode === 'crop') { const k = Math.min(w / (w * c + h * s), h / (w * s + h * c)); return { w: Math.max(1, Math.floor(w * k + 1e-6)), h: Math.max(1, Math.floor(h * k + 1e-6)) }; }
  return { w: Math.max(1, Math.ceil(w * c + h * s - 1e-6)), h: Math.max(1, Math.ceil(w * s + h * c - 1e-6)) };
}
/** Turn a canvas by `deg` degrees around its middle onto a new nw x nh canvas (masks get white in the new space). */
export function rotateCanvasBy(src, deg, nw, nh, { fill = null } = {}) {
  const c = makeCanvas(nw, nh); const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  if (fill) { x.fillStyle = fill; x.fillRect(0, 0, nw, nh); x.globalCompositeOperation = 'destination-out'; x.translate(nw / 2, nh / 2); x.rotate((deg * Math.PI) / 180); x.fillRect(-src.width / 2, -src.height / 2, src.width, src.height); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; }
  x.translate(nw / 2, nh / 2); x.rotate((deg * Math.PI) / 180); x.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}
/** Where a point of the old picture lands after rotateCanvasBy. */
export function rotatePoint(p, w, h, deg, nw, nh) {
  const r = (deg * Math.PI) / 180; const c = Math.cos(r), s = Math.sin(r); const dx = p.x - w / 2, dy = p.y - h / 2;
  return { x: nw / 2 + dx * c - dy * s, y: nh / 2 + dx * s + dy * c };
}

/** Ready-made warps (amount -1..1). They move the grid points of a fresh grid. */
export const WARP_PRESETS = {
  arc: { label: 'Arc', fn: (u, v, a, r) => ({ dx: 0, dy: -a * r.h * 0.35 * (1 - (2 * u - 1) ** 2) }) },
  bulge: { label: 'Bulge', fn: (u, v, a, r) => { const x = 2 * u - 1, y = 2 * v - 1; const k = a * 0.25 * (1 - Math.min(1, x * x + y * y)); return { dx: x * r.w * k, dy: y * r.h * k }; } },
  pinch: { label: 'Squeeze', fn: (u, v, a, r) => { const x = 2 * u - 1, y = 2 * v - 1; const k = -a * 0.22 * (1 - Math.min(1, x * x + y * y)); return { dx: x * r.w * k, dy: y * r.h * k }; } },
  wave: { label: 'Wave', fn: (u, v, a, r) => ({ dx: 0, dy: a * r.h * 0.12 * Math.sin(u * Math.PI * 2) }) },
  flag: { label: 'Flag', fn: (u, v, a, r) => ({ dx: 0, dy: a * r.h * 0.1 * Math.sin(u * Math.PI * 2) * u }) },
  rise: { label: 'Rise', fn: (u, v, a, r) => ({ dx: 0, dy: -a * r.h * 0.25 * (u - 0.5) }) },
  fisheye: { label: 'Fish-eye', fn: (u, v, a, r) => { const x = 2 * u - 1, y = 2 * v - 1; const d = Math.min(1, Math.hypot(x, y) / Math.SQRT2); const k = a * 0.3 * (1 - d); return { dx: x * r.w * k * 0.5, dy: y * r.h * k * 0.5 }; } },
  twist: { label: 'Twist', fn: (u, v, a, r) => { const x = (u - 0.5) * r.w, y = (v - 0.5) * r.h; const d = 1 - Math.min(1, Math.hypot(x / (r.w / 2), y / (r.h / 2))); const ang = a * 1.2 * d; const c = Math.cos(ang), s = Math.sin(ang); return { dx: x * c - y * s - x, dy: x * s + y * c - y }; } },
};
export function presetGrid(r, n, preset, amount) {
  const g = newWarpGrid(r, n); const f = WARP_PRESETS[preset]?.fn; if (!f) return g;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const d = f(i / (n - 1), j / (n - 1), amount, r); g.pts[j][i].x += d.dx; g.pts[j][i].y += d.dy; }
  return g;
}

/* ------------------------------------------------------------------ */
/* Liquify: push, enlarge, shrink and twirl pixels with a brush.        */
/* A displacement field (at most ~4 million cells) says where each      */
/* pixel samples the original image from.                               */
/* ------------------------------------------------------------------ */
export class Liquify {
  constructor(canvas) {
    this.canvas = canvas; const { width: w, height: h } = canvas; this.w = w; this.h = h;
    this.src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
    this.step = Math.max(1, Math.ceil(Math.sqrt((w * h) / 4e6))); this.fw = Math.ceil(w / this.step) + 1; this.fh = Math.ceil(h / this.step) + 1;
    this.fx = new Float32Array(this.fw * this.fh); this.fy = new Float32Array(this.fw * this.fh);
  }
  /** Change the field around (cx, cy). mode: push | bloat | pinch | twirl | twirlLeft. */
  apply(mode, cx, cy, radius, strength, dx = 0, dy = 0) {
    const st = this.step, r2 = radius * radius; const x0 = Math.max(0, Math.floor((cx - radius) / st)), x1 = Math.min(this.fw - 1, Math.ceil((cx + radius) / st));
    const y0 = Math.max(0, Math.floor((cy - radius) / st)), y1 = Math.min(this.fh - 1, Math.ceil((cy + radius) / st));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      const px = i * st, py = j * st, ex = px - cx, ey = py - cy, d2 = ex * ex + ey * ey; if (d2 >= r2) continue;
      const f = (1 - d2 / r2) ** 2 * strength; const k = j * this.fw + i;
      if (mode === 'push') { this.fx[k] += dx * f; this.fy[k] += dy * f; }
      else if (mode === 'bloat' || mode === 'pinch') { const a = (mode === 'bloat' ? 0.06 : -0.06) * f; this.fx[k] += ex * a; this.fy[k] += ey * a; }
      else { const ang = (mode === 'twirl' ? 0.07 : -0.07) * f; const c = Math.cos(-ang), s = Math.sin(-ang); this.fx[k] += ex - (ex * c - ey * s); this.fy[k] += ey - (ex * s + ey * c); }
    }
    this.render(cx - radius - 2, cy - radius - 2, radius * 2 + 4, radius * 2 + 4);
  }
  /** Re-draw a region of the canvas: each pixel samples the original at (p - displacement), with bilinear filtering. */
  render(rx, ry, rw, rh) {
    const W = this.w, H = this.h; const x0 = Math.max(0, Math.floor(rx)), y0 = Math.max(0, Math.floor(ry)), x1 = Math.min(W, Math.ceil(rx + rw)), y1 = Math.min(H, Math.ceil(ry + rh)); if (x1 <= x0 || y1 <= y0) return;
    const out = new ImageData(x1 - x0, y1 - y0); const o = out.data, s = this.src.data, st = this.step, fw = this.fw;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const gx = x / st, gy = y / st, gi = Math.min(fw - 2, gx | 0), gj = Math.min(this.fh - 2, gy | 0), tx = gx - gi, ty = gy - gj, k = gj * fw + gi;
      const dx = (this.fx[k] * (1 - tx) + this.fx[k + 1] * tx) * (1 - ty) + (this.fx[k + fw] * (1 - tx) + this.fx[k + fw + 1] * tx) * ty;
      const dy = (this.fy[k] * (1 - tx) + this.fy[k + 1] * tx) * (1 - ty) + (this.fy[k + fw] * (1 - tx) + this.fy[k + fw + 1] * tx) * ty;
      let sx = x - dx, sy = y - dy; sx = Math.min(W - 1.001, Math.max(0, sx)); sy = Math.min(H - 1.001, Math.max(0, sy));
      const ix = sx | 0, iy = sy | 0, ax = sx - ix, ay = sy - iy; const p00 = (iy * W + ix) * 4, p10 = p00 + 4, p01 = p00 + W * 4, p11 = p01 + 4; const oi = ((y - y0) * (x1 - x0) + (x - x0)) * 4;
      for (let c = 0; c < 4; c++) o[oi + c] = (s[p00 + c] * (1 - ax) + s[p10 + c] * ax) * (1 - ay) + (s[p01 + c] * (1 - ax) + s[p11 + c] * ax) * ay;
    }
    this.canvas.getContext('2d').putImageData(out, x0, y0);
  }
}
