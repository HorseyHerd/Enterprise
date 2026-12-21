// Motion data on clips: stabilizing (clip.stab) and pinning to a surface tracked in another clip (clip.follow).
// Per-frame matrices are stored in hidden project assets as Float32 rows; these helpers turn a row into the
// extra transforms the compositor applies (L.pre in the layer's own quad space, L.post in frame pixels).
import { mul3, inv3 } from '../../vision/camtrack.js';

/**
 * The row for the video frame on screen. Rows end with their frame's timestamp (relative to meta.start), so
 * motion always matches the exact frame shown, whatever the video's frame rate.
 * srcT: the clip's source time. shown: {pts, trust} from Engine.shownFrame (the browser's own report of the
 * frame on screen) or null. Frames between analyzed ones are interpolated.
 */
export function sampleFrame(data, stride, meta, srcT, shown = null) {
  const n = Math.min(meta.count, Math.floor(data.length / stride)); if (!n) return null;
  const last = stride - 1, T = (i) => data[i * stride + last], tol = 1e-3;
  const lastAtOrBefore = (q) => { let lo = 0, hi = n - 1, j = -1; while (lo <= hi) { const mid = (lo + hi) >> 1; if (T(mid) <= q + tol) { j = mid; lo = mid + 1; } else hi = mid - 1; } return j; };
  const q = srcT - meta.start; let j = lastAtOrBefore(q), fq = q;
  const s = shown?.pts != null ? shown.pts - meta.start : null;
  if (s != null && (shown.trust || (s <= q + tol && (j < 0 || s >= T(j) - tol)))) { fq = s; j = lastAtOrBefore(s); } // the frame on screen
  else if (j >= 0) { // no report: the frame that contains srcT (one between analyzed frames when the video has more)
    const fd = meta.frameDur || 1 / meta.fps; const k = Math.floor((q - T(j)) / fd + 1e-3); fq = k >= 1 ? T(j) + k * fd : T(j);
  }
  const row = (i) => Array.from(data.subarray(i * stride, i * stride + last));
  if (j < 0) return row(0); if (j >= n - 1 || fq - T(j) <= tol) return row(j);
  const t0 = T(j), t1 = T(j + 1); if (t1 - t0 <= tol) return row(j + 1);
  const f = Math.min(1, (fq - t0) / (t1 - t0)), a = row(j), b = row(j + 1);
  for (let k = 0; k < last; k++) a[k] += (b[k] - a[k]) * f;
  return a;
}
/** Index of the analyzed frame on screen (for drawing that frame's track points). */
export function frameIndex(times, start, fps, srcT, shown = null) {
  if (!times) return Math.round((srcT - start) * fps);
  const at = (q) => { let lo = 0, hi = times.length - 1, j = 0; while (lo <= hi) { const mid = (lo + hi) >> 1; if (times[mid] <= q + 1e-3) { j = mid; lo = mid + 1; } else hi = mid - 1; } return j; };
  const q = srcT - start, j = at(q), s = shown?.pts != null ? shown.pts - start : null;
  return s != null && (shown.trust || (s <= q + 1e-3 && s >= times[j] - 1e-3)) ? at(s) : j;
}
/** Normalized source coordinates (0..1, y down) → the layer's quad coordinates (v up), honoring crop and flip. */
export function sourceToQuad(L) {
  const cr = L.crop || {}; const cl = (cr.l || 0) / 100, crr = (cr.r || 0) / 100, ct = (cr.t || 0) / 100, cb = (cr.b || 0) / 100;
  const flip = !!L.transform?.flipH; const ox = flip ? 1 - cl : cl, sx = (1 - cl - crr) * (flip ? -1 : 1), sy = 1 - ct - cb;
  return inv3([sx, 0, 0, 0, -sy, 0, ox, 1 - cb, 1]) || [1, 0, 0, 0, -1, 0, 0, 1, 1];
}
/** Stabilizing correction (6 values: normalized affine, frame → steadied frame) as L.pre, zoomed about the center. */
export function stabPre(L, row, zoom = 1) {
  if (!row) return null;
  const K = [row[0], row[1], 0, row[2], row[3], 0, row[4], row[5], 1];
  const Z = [zoom, 0, 0, 0, zoom, 0, 0.5 - 0.5 * zoom, 0.5 - 0.5 * zoom, 1];
  const S2Q = sourceToQuad(L), Q2S = inv3(S2Q);
  return mul3(mul3(S2Q, mul3(Z, K)), Q2S);
}
/** Homography (normalized source coords, reference frame → this frame) from its 8 stored values. */
export const hom8 = (r) => (r ? [r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], 1] : null);
/** 3×3 matrices → rows of 8 (homography) or 6 (affine) floats for storage, each followed by its frame's timestamp. */
export function packRows(mats, kind, times) {
  const n = kind === 'affine' ? 6 : 8, stride = n + 1; const out = new Float32Array(mats.length * stride);
  mats.forEach((m, i) => { const k = m[8] || 1; const v = kind === 'affine' ? [m[0], m[1], m[3], m[4], m[6], m[7]] : [m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7]]; for (let j = 0; j < n; j++) out[i * stride + j] = v[j] / k; out[i * stride + n] = times ? times[i] : i / 30; });
  return out;
}
