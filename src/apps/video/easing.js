// Keyframe easing for Enterprise Video and Effects: named curves (smooth, ease in/out, overshoot, bounce, elastic,
// hold) and free bezier curves drawn in the graph editor, plus interpolation of numbers, lists of numbers and colors.

const bounceOut = (t) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
export const EASES = {
  linear: (t) => t,
  ease: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  hold: () => 0,
  back: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; }, // overshoots, then settles
  anticipate: (t) => { const c1 = 1.70158, c3 = c1 + 1; return c3 * t ** 3 - c1 * t ** 2; }, // pulls back first
  bounce: bounceOut,
  elastic: (t) => (t <= 0 || t >= 1 ? t : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
};
/** The choices shown in the keyframe editor, in order. bz: the bezier handles that draw (about) the same curve. */
export const EASE_PRESETS = [
  { id: 'linear', label: 'Linear', tip: 'Constant speed', bz: [0.333, 0.333, 0.667, 0.667] },
  { id: 'ease', label: 'Smooth', tip: 'Starts slowly, speeds up, slows down at the end (the most natural motion)', bz: [0.45, 0, 0.55, 1] },
  { id: 'in', label: 'Ease in', tip: 'Starts slowly and speeds up', bz: [0.55, 0.055, 0.675, 0.19] },
  { id: 'out', label: 'Ease out', tip: 'Starts fast and slows down to a stop', bz: [0.215, 0.61, 0.355, 1] },
  { id: 'back', label: 'Overshoot', tip: 'Goes a little past the next value, then settles back' },
  { id: 'anticipate', label: 'Anticipate', tip: 'Pulls back a little before it moves' },
  { id: 'bounce', label: 'Bounce', tip: 'Bounces like a ball when it arrives' },
  { id: 'elastic', label: 'Elastic', tip: 'Springs past the value and wobbles into place' },
  { id: 'hold', label: 'Hold', tip: 'Stays still, then jumps to the next value' },
];

/** A CSS-style cubic-bezier(x1, y1, x2, y2) as a function of progress 0..1 (Newton steps with a bisection fallback). */
const bzCache = new Map();
export function cubicBezier(x1, y1, x2, y2) {
  const key = x1 + ',' + y1 + ',' + x2 + ',' + y2; let f = bzCache.get(key); if (f) return f;
  x1 = Math.min(1, Math.max(0, x1)); x2 = Math.min(1, Math.max(0, x2));
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx; const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = (s) => ((ax * s + bx) * s + cx) * s, Y = (s) => ((ay * s + by) * s + cy) * s, dX = (s) => (3 * ax * s + 2 * bx) * s + cx;
  f = (t) => {
    if (t <= 0) return 0; if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) { const e = X(s) - t; if (Math.abs(e) < 1e-6) return Y(s); const d = dX(s); if (Math.abs(d) < 1e-6) break; s -= e / d; }
    let lo = 0, hi = 1; s = t;
    for (let i = 0; i < 40; i++) { const v = X(s); if (Math.abs(v - t) < 1e-6) break; if (v < t) lo = s; else hi = s; s = (lo + hi) / 2; }
    return Y(s);
  };
  if (bzCache.size > 500) bzCache.clear(); bzCache.set(key, f); return f;
}
/** The easing of the segment that starts at keyframe k. */
export function easeOf(k) {
  if (k?.ease === 'bezier' && Array.isArray(k.bz)) return cubicBezier(...k.bz);
  return EASES[k?.ease || 'ease'] || EASES.ease;
}
/** Bezier handles for a segment, for drawing and dragging (named curves that have no bezier form return null). */
export function handlesOf(k) {
  if (k?.ease === 'bezier' && Array.isArray(k.bz)) return k.bz;
  return EASE_PRESETS.find((p) => p.id === (k?.ease || 'ease'))?.bz || null;
}

const HEX = /^#([0-9a-f]{6})$/i;
const hexRgb = (s) => { const n = parseInt(s.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
/** Between a and b at eased progress e: numbers, lists of numbers (paths, points) and #rrggbb colors blend; anything else switches halfway. */
export function lerpValue(a, b, e) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * e;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((v, i) => lerpValue(v, b[i], e));
  if (typeof a === 'string' && typeof b === 'string' && HEX.test(a) && HEX.test(b)) {
    const A = hexRgb(a), B = hexRgb(b); const c = A.map((v, i) => Math.round(Math.min(255, Math.max(0, v + (B[i] - v) * e))));
    return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) { const o = { ...a }; for (const k of Object.keys(a)) if (k in b) o[k] = lerpValue(a[k], b[k], e); return o; }
  return e < 0.5 ? a : b;
}
