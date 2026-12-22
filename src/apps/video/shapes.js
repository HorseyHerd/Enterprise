// Shape layers and shape masks for Enterprise Video and Effects.
// Shapes are drawn as vector outlines (flattened to fine polylines), so "trim paths" can draw them on and off
// exactly like a pen tracing them. Masks are bezier paths in a clip's own source space, rasterized with feather.

export const SHAPE_KINDS = [
  { id: 'rect', label: 'Rectangle', icon: 'square' },
  { id: 'ellipse', label: 'Ellipse', icon: 'circle' },
  { id: 'polygon', label: 'Polygon', icon: 'pentagon' },
  { id: 'star', label: 'Star', icon: 'star' },
  { id: 'line', label: 'Line', icon: 'minus' },
  { id: 'arrow', label: 'Arrow', icon: 'arrow-right' },
  { id: 'heart', label: 'Heart', icon: 'heart' },
];
/** A new shape's settings (sizes in the sequence's pixels). */
export function defaultShape(kind = 'rect', seq = { w: 1920, h: 1080 }) {
  const u = seq.h / 1080; const line = kind === 'line';
  const base = {
    kind, w: Math.round((kind === 'line' || kind === 'arrow' ? 640 : kind === 'rect' ? 560 : 420) * u), h: Math.round((kind === 'line' ? 0 : kind === 'arrow' ? 240 : kind === 'rect' ? 320 : 420) * u),
    radius: kind === 'rect' ? Math.round(24 * u) : 0, sides: kind === 'star' ? 5 : 6, inner: 45,
    fillOn: !line, fill: '#3b82f6', fillType: 'solid', fill2: '#a855f7', gradAngle: 90,
    strokeOn: line, stroke: '#ffffff', strokeWidth: Math.round((line ? 14 : 10) * u), cap: 'round', join: 'round', dash: 0, gap: 0,
    trimStart: 0, trimEnd: 100, trimOffset: 0, closed: !line,
  };
  return base;
}
/** Paths of shape settings that can be keyframed, with their slider ranges. */
export const SHAPE_PROPS = [
  { id: 'w', label: 'Width', min: 0, max: 4000, unit: 'px' }, { id: 'h', label: 'Height', min: 0, max: 4000, unit: 'px' },
  { id: 'radius', label: 'Roundness', min: 0, max: 600, unit: 'px' }, { id: 'inner', label: 'Inner size', min: 1, max: 100, unit: '%', kinds: ['star'] },
  { id: 'strokeWidth', label: 'Outline width', min: 0, max: 200, unit: 'px' },
  { id: 'trimStart', label: 'Trim start', min: 0, max: 100, unit: '%' }, { id: 'trimEnd', label: 'Trim end', min: 0, max: 100, unit: '%' }, { id: 'trimOffset', label: 'Trim offset', min: -100, max: 100, unit: '%' },
];

/* ---------- Geometry ---------- */
const TAU = Math.PI * 2;
/** Round the corners of a closed polygon with true circular arcs. r is clamped so neighbouring arcs never overlap. */
function roundCorners(pts, r) {
  const n = pts.length; if (r <= 0.01 || n < 3) return pts;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
    const v1 = [a[0] - p[0], a[1] - p[1]], v2 = [b[0] - p[0], b[1] - p[1]];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2); if (l1 < 1e-6 || l2 < 1e-6) { out.push(p); continue; }
    const u1 = [v1[0] / l1, v1[1] / l1], u2 = [v2[0] / l2, v2[1] / l2];
    const cos = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])); const ang = Math.acos(cos); // interior angle
    if (ang < 1e-3 || Math.PI - ang < 1e-3) { out.push(p); continue; }
    const tanH = Math.tan(ang / 2); let d = r / tanH; const dMax = Math.min(l1, l2) / 2; let rr = r; if (d > dMax) { d = dMax; rr = d * tanH; }
    const t1 = [p[0] + u1[0] * d, p[1] + u1[1] * d], t2 = [p[0] + u2[0] * d, p[1] + u2[1] * d];
    const bis = [u1[0] + u2[0], u1[1] + u2[1]]; const bl = Math.hypot(...bis); const cd = rr / Math.sin(ang / 2);
    const c = [p[0] + (bis[0] / bl) * cd, p[1] + (bis[1] / bl) * cd];
    let a0 = Math.atan2(t1[1] - c[1], t1[0] - c[0]), a1 = Math.atan2(t2[1] - c[1], t2[0] - c[0]);
    let da = a1 - a0; while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
    const steps = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 24)));
    for (let k = 0; k <= steps; k++) { const t = a0 + (da * k) / steps; out.push([c[0] + Math.cos(t) * rr, c[1] + Math.sin(t) * rr]); }
  }
  return out;
}
function cubicPts(p0, c0, c1, p1, out, steps = 24) {
  const flat = Math.abs(c0[0] - p0[0]) + Math.abs(c0[1] - p0[1]) + Math.abs(c1[0] - p1[0]) + Math.abs(c1[1] - p1[1]) < 1e-6;
  if (flat) { out.push(p1); return; }
  for (let k = 1; k <= steps; k++) {
    const t = k / steps, m = 1 - t;
    out.push([m * m * m * p0[0] + 3 * m * m * t * c0[0] + 3 * m * t * t * c1[0] + t * t * t * p1[0], m * m * m * p0[1] + 3 * m * m * t * c0[1] + 3 * m * t * t * c1[1] + t * t * t * p1[1]]);
  }
}
/** Bezier points [{x, y, ix, iy, ox, oy}] (handles relative to their point) → polyline, scaled by sx, sy. */
export function bezierPolyline(points, closed, sx = 1, sy = 1, steps = 24) {
  const P = (p) => [p.x * sx, p.y * sy], I = (p) => [(p.x + (p.ix || 0)) * sx, (p.y + (p.iy || 0)) * sy], O = (p) => [(p.x + (p.ox || 0)) * sx, (p.y + (p.oy || 0)) * sy];
  if (!points?.length) return [];
  const out = [P(points[0])];
  for (let i = 1; i < points.length; i++) cubicPts(P(points[i - 1]), O(points[i - 1]), I(points[i]), P(points[i]), out, steps);
  if (closed && points.length > 2) cubicPts(P(points[points.length - 1]), O(points[points.length - 1]), I(points[0]), P(points[0]), out, steps);
  if (closed && out.length > 1) { const a = out[0], b = out[out.length - 1]; if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) out.pop(); }
  return out;
}
/** The outline of a shape as a polyline around its center (0, 0), y down. */
export function shapeOutline(s) {
  const w = Math.max(0, s.w || 0), h = Math.max(0, s.h || 0), rx = w / 2, ry = h / 2, r = Math.max(0, s.radius || 0);
  switch (s.kind) {
    case 'ellipse': {
      const per = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))); const n = Math.max(48, Math.min(360, Math.ceil(per / 5)));
      return { pts: Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i / n) * TAU; return [Math.cos(a) * rx, Math.sin(a) * ry]; }), closed: true };
    }
    case 'polygon': case 'star': {
      const n = Math.max(3, Math.round(s.sides || 5)); const star = s.kind === 'star'; const k = star ? 2 * n : n; const inner = Math.max(0.01, (s.inner ?? 45) / 100);
      const pts = Array.from({ length: k }, (_, i) => { const a = -Math.PI / 2 + (i / k) * TAU; const f = star && i % 2 ? inner : 1; return [Math.cos(a) * rx * f, Math.sin(a) * ry * f]; });
      return { pts: roundCorners(pts, r), closed: true };
    }
    case 'line': return { pts: [[-rx, 0], [rx, 0]], closed: false };
    case 'arrow': {
      const head = Math.min(w * 0.42, h * 1.1), shaft = h * 0.36;
      const pts = [[-rx, -shaft / 2], [rx - head, -shaft / 2], [rx - head, -ry], [rx, 0], [rx - head, ry], [rx - head, shaft / 2], [-rx, shaft / 2]];
      return { pts: roundCorners(pts, Math.min(r, shaft / 2)), closed: true };
    }
    case 'heart': {
      const P = (x, y) => ({ x: x * rx, y: y * ry });
      const pts = [
        { ...P(0, -0.42), ix: 0.24 * rx, iy: -0.62 * ry, ox: -0.24 * rx, oy: -0.62 * ry },
        { ...P(-1, -0.28), ix: 0, iy: -0.5 * ry, ox: 0, oy: 0.42 * ry },
        { ...P(0, 1), ix: -0.32 * rx, iy: -0.42 * ry, ox: 0.32 * rx, oy: -0.42 * ry },
        { ...P(1, -0.28), ix: 0, iy: 0.42 * ry, ox: 0, oy: -0.5 * ry },
      ];
      return { pts: bezierPolyline(pts, true), closed: true };
    }
    case 'path': return { pts: bezierPolyline(s.points || [], s.closed !== false), closed: s.closed !== false && (s.points?.length || 0) > 2 };
    default: { // rect, starting at the top middle so trim paths draw it evenly from there
      const corners = roundCorners([[rx, -ry], [rx, ry], [-rx, ry], [-rx, -ry]], Math.min(r, rx, ry));
      return { pts: [[0, -ry], ...corners], closed: true };
    }
  }
}
/** Split the outline to its trimmed part(s): start/end/offset in percent of the length. */
export function trimOutline(pts, closed, start = 0, end = 100, offset = 0) {
  let a = Math.min(start, end) / 100, b = Math.max(start, end) / 100;
  if (b - a >= 0.99999 && closed) return [{ pts, closed: true }];
  if (b - a <= 1e-5 || pts.length < 2) return [];
  const P = closed ? pts.concat([pts[0]]) : pts; const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const L = cum[cum.length - 1]; if (L < 1e-6) return [];
  const at = (d) => { // point at distance d
    let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const seg = cum[hi] - cum[lo] || 1; const f = (d - cum[lo]) / seg; return { i: lo, p: [P[lo][0] + (P[hi][0] - P[lo][0]) * f, P[lo][1] + (P[hi][1] - P[lo][1]) * f] };
  };
  const sub = (d0, d1) => { const s = at(d0), e = at(d1); const out = [s.p]; for (let i = s.i + 1; i <= e.i; i++) out.push(P[i]); out.push(e.p); return out; };
  const off = offset / 100; a += off; b += off;
  const sh = Math.floor(a); a -= sh; b -= sh; // a in [0, 1)
  if (b <= 1) return [{ pts: sub(a * L, b * L), closed: false }];
  if (closed) { const first = sub(a * L, L), second = sub(0, (b - 1) * L); return [{ pts: first.concat(second.slice(1)), closed: false }]; }
  return [{ pts: sub(a * L, L), closed: false }, { pts: sub(0, Math.min(1, b - 1) * L), closed: false }];
}
/** The canvas size a shape needs (centered on its anchor, with room for the outline). */
export function shapeSize(s) {
  const { pts } = shapeOutline(s); let mx = 1, my = 1;
  for (const p of pts) { mx = Math.max(mx, Math.abs(p[0])); my = Math.max(my, Math.abs(p[1])); }
  const pad = (s.strokeOn ? (s.strokeWidth || 0) : 0) + 4;
  return [Math.min(4096, Math.ceil(2 * (mx + pad))), Math.min(4096, Math.ceil(2 * (my + pad)))];
}
/** Draw a shape centered in canvas cv (k: pixels per sequence pixel, for sharp scaled-up shapes). */
export function drawShape(cv, s, k = 1) {
  const x = cv.getContext('2d'); x.clearRect(0, 0, cv.width, cv.height);
  const { pts, closed } = shapeOutline(s); const parts = trimOutline(pts, closed, s.trimStart ?? 0, s.trimEnd ?? 100, s.trimOffset ?? 0);
  if (!parts.length) return;
  const cx = cv.width / 2, cy = cv.height / 2;
  x.save(); x.translate(cx, cy); x.scale(k, k); x.beginPath();
  for (const part of parts) { part.pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); if (part.closed) x.closePath(); }
  if (s.fillOn !== false && s.kind !== 'line') {
    if (s.fillType === 'linear' || s.fillType === 'radial') {
      const w = (s.w || 1) / 2, hh = (s.h || 1) / 2; let g;
      if (s.fillType === 'radial') g = x.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, hh));
      else { const a = ((s.gradAngle ?? 90) * Math.PI) / 180; const dx = Math.sin(a) * w, dy = -Math.cos(a) * hh; g = x.createLinearGradient(-dx, -dy, dx, dy); }
      g.addColorStop(0, s.fill || '#3b82f6'); g.addColorStop(1, s.fill2 || '#a855f7'); x.fillStyle = g;
    } else x.fillStyle = s.fill || '#3b82f6';
    x.fill();
  }
  if (s.strokeOn && (s.strokeWidth || 0) > 0) {
    x.lineWidth = s.strokeWidth; x.strokeStyle = s.stroke || '#ffffff'; x.lineCap = s.cap || 'round'; x.lineJoin = s.join || 'round'; x.miterLimit = 6;
    if (s.dash > 0) x.setLineDash([s.dash, s.gap > 0 ? s.gap : s.dash]);
    x.stroke();
  }
  x.restore();
}

/* ---------- Shape masks ---------- */
export const MASK_MODES = [['add', 'Add'], ['subtract', 'Subtract'], ['intersect', 'Intersect'], ['difference', 'Difference']];
/** A new mask path in normalized source coordinates (0..1, y down). */
export function maskShape(kind, box = { x0: 0.25, y0: 0.2, x1: 0.75, y1: 0.8 }) {
  const { x0, y0, x1, y1 } = box;
  if (kind === 'ellipse') { // four-point bezier circle
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2, ry = Math.abs(y1 - y0) / 2, k = 0.5523;
    return [
      { x: cx, y: cy - ry, ix: -rx * k, iy: 0, ox: rx * k, oy: 0 }, { x: cx + rx, y: cy, ix: 0, iy: -ry * k, ox: 0, oy: ry * k },
      { x: cx, y: cy + ry, ix: rx * k, iy: 0, ox: -rx * k, oy: 0 }, { x: cx - rx, y: cy, ix: 0, iy: ry * k, ox: 0, oy: -ry * k },
    ];
  }
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map((p) => ({ ...p, ix: 0, iy: 0, ox: 0, oy: 0 }));
}
function tracePath(x, points, closed, W, H) {
  const P = (p) => [p.x * W, p.y * H];
  x.beginPath(); const [sx, sy] = P(points[0]); x.moveTo(sx, sy);
  const seg = (a, b) => x.bezierCurveTo((a.x + (a.ox || 0)) * W, (a.y + (a.oy || 0)) * H, (b.x + (b.ix || 0)) * W, (b.y + (b.iy || 0)) * H, b.x * W, b.y * H);
  for (let i = 1; i < points.length; i++) seg(points[i - 1], points[i]);
  if (closed !== false) { seg(points[points.length - 1], points[0]); x.closePath(); }
}
/**
 * Rasterize masks (already evaluated at this moment) into canvas cv (alpha = how much of the layer shows).
 * W, H: the layer's source size in pixels, so feather and expansion are in the clip's own pixels.
 */
export function drawMasks(cv, masks, W, H, { invert = false } = {}) {
  const x = cv.getContext('2d'); const cw = cv.width, ch = cv.height; const k = cw / W;
  x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.filter = 'none'; x.clearRect(0, 0, cw, ch);
  const on = masks.filter((m) => m.on !== false && m.points?.length > 2);
  if (!on.length) { x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch); x.restore(); return; } // every mask turned off: show it all
  if (on.length && on[0].mode && on[0].mode !== 'add' && on[0].mode !== 'difference') { x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch); }
  for (const m of on) {
    const feather = Math.max(0, (m.feather || 0) * k), expand = (m.expand || 0) * k;
    const mg = Math.ceil(feather * 1.5 + 2); // room so a feathered edge never fades at the canvas border
    const tmp = new OffscreenCanvas(cw + mg * 2, ch + mg * 2); const t = tmp.getContext('2d');
    t.translate(mg, mg); t.fillStyle = '#fff'; t.strokeStyle = '#fff'; t.lineJoin = 'round';
    if (m.invert) { t.fillRect(-mg, -mg, cw + mg * 2, ch + mg * 2); t.globalCompositeOperation = 'destination-out'; } // everything outside the shape
    tracePath(t, m.points, m.closed, cw, ch); t.fill();
    if (expand > 0) { t.lineWidth = expand * 2; t.stroke(); } // grow the shape
    else if (expand < 0) { t.globalCompositeOperation = m.invert ? 'source-over' : 'destination-out'; t.lineWidth = -expand * 2; t.stroke(); } // shrink it
    x.globalAlpha = Math.max(0, Math.min(1, m.opacity ?? 1));
    x.globalCompositeOperation = { add: 'source-over', subtract: 'destination-out', intersect: 'destination-in', difference: 'xor' }[m.mode || 'add'] || 'source-over';
    x.filter = feather > 0.3 ? `blur(${(feather / 2).toFixed(2)}px)` : 'none';
    x.drawImage(tmp, -mg, -mg); x.filter = 'none';
  }
  if (invert) { x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = 'xor'; x.fillStyle = '#fff'; x.fillRect(0, 0, cw, ch); } // alpha becomes 1 - alpha, soft edges too
  x.restore();
}
