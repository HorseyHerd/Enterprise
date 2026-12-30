// Real camera lenses for Enterprise 3D: a focal length in millimetres on a chosen sensor (film back), an f-stop and a
// focus distance, the way lenses are chosen on a film set.
//
// A camera keeps its field of view (camera.fov, vertical, in degrees): that is the value that animates and that games
// use. The focal length is worked out from it, the sensor and the shape of the picture, and typing a focal length sets
// the field of view. camera.focal keeps the lens that was picked, so a new picture shape or sensor keeps the same lens.

export const SENSORS = {
  ff: { label: 'Full frame 35 mm', w: 36, h: 24 },
  s35: { label: 'Super 35', w: 24.89, h: 18.66 },
  lf: { label: 'Large format digital', w: 36.7, h: 25.54 },
  f65: { label: '65 mm film', w: 52.48, h: 23.01 },
  apsc: { label: 'APS-C', w: 23.6, h: 15.6 },
  t43: { label: '4/3-inch type', w: 17.3, h: 13 },
  s16: { label: 'Super 16', w: 12.52, h: 7.41 },
  phone: { label: 'Phone camera', w: 6.17, h: 4.55 },
};
/** Prime lenses people reach for, in millimetres. */
export const LENSES = [12, 14, 16, 18, 21, 24, 25, 28, 32, 35, 40, 50, 65, 75, 85, 100, 135, 150, 200, 300];
export const FSTOPS = [1.2, 1.4, 2, 2.8, 4, 5.6, 8, 11, 16, 22];
/** Shapes a picture is often cut to (width ÷ height), for the guide that masks the rest. */
export const MASKS = { '': 'No mask', 2.39: '2.39 : 1 (widescreen)', 2: '2 : 1', 1.85: '1.85 : 1 (cinema)', 1.78: '16 : 9', 1.33: '4 : 3', 1: '1 : 1 (square)', 0.5625: '9 : 16 (phone, upright)' };

const D = Math.PI / 180;
export const sensorOf = (cam) => SENSORS[cam?.sensor] || SENSORS.ff;
export const sensorLabel = (key) => { const s = SENSORS[key] || SENSORS.ff; return `${s.label} (${+s.w.toFixed(1)} × ${+s.h.toFixed(1)} mm)`; };

/** The part of the sensor the picture uses (mm): the largest rectangle of the picture's shape that fits on it. */
export function pictureArea(sensor, aspect) {
  const a = aspect > 0 ? aspect : 16 / 9; return a >= sensor.w / sensor.h ? { w: sensor.w, h: sensor.w / a } : { w: sensor.h * a, h: sensor.h };
}
/** Vertical field of view (degrees) of a lens. */
export const fovFromFocal = (focal, sensor, aspect) => (2 * Math.atan(pictureArea(sensor, aspect).h / (2 * Math.max(0.5, focal)))) / D;
/** Focal length (mm) that gives a vertical field of view. */
export const focalFromFov = (fov, sensor, aspect) => pictureArea(sensor, aspect).h / (2 * Math.tan(Math.min(179, Math.max(0.1, fov)) * D / 2));
/** Horizontal field of view (degrees) from the vertical one. */
export const hfovOf = (fov, aspect) => (2 * Math.atan(Math.tan((fov * D) / 2) * aspect)) / D;

/** A blur this small (mm on the sensor) still looks sharp: the usual diagonal ÷ 1500. */
export const sharpLimit = (sensor) => Math.hypot(sensor.w, sensor.h) / 1500;
/** What stays sharp for a lens focused at `focus` metres: { near, far, hyperfocal } in metres (far is Infinity past the hyperfocal distance). */
export function sharpRange({ focal, fstop, focus, sensor }) {
  const f = focal / 1000, c = sharpLimit(sensor) / 1000, H = (f * f) / (Math.max(0.5, fstop) * c) + f, s = Math.max(focus, f * 1.01);
  return { near: (s * (H - f)) / (H + s - 2 * f), far: s >= H ? Infinity : (s * (H - f)) / (H - s), hyperfocal: H };
}
/**
 * How much the lens blurs, from the thin-lens blur circle c = f² · S1 · |1/S1 − 1/S2| / (N · (S1 − f)):
 * the blur radius, as a share of the picture's width, is blurScale × |1/focus − 1/distance| (distances in metres).
 */
export function blurScale({ focal, fstop, focus, sensor, aspect }) {
  const f = focal / 1000, s = Math.max(focus, f * 1.05);
  const c = (f * f * s) / (Math.max(0.5, fstop) * (s - f)); // metres on the sensor, per unit of |1/S1 − 1/S2|
  return (c * 1000) / 2 / pictureArea(sensor, aspect).w;
}
/** A distance for people: 85 cm, 3.2 m, 40 m, ∞. */
export function metres(v) {
  if (!Number.isFinite(v)) return '∞';
  if (v < 1) return Math.round(v * 100) + ' cm';
  return (v < 10 ? +v.toFixed(2) : v < 100 ? +v.toFixed(1) : Math.round(v)) + ' m';
}
/** One line about a lens: "35 mm · f/2.8 · Super 35". */
export function lensLine(cam, aspect) {
  const C = cam || {}; const s = sensorOf(C); const focal = focalFromFov(C.fov || 60, s, aspect);
  return [`${Math.round(focal)} mm`, C.dof ? `f/${C.fstop || 2.8}` : null, s.label].filter(Boolean).join(' · ');
}
/** When the picture's shape or the sensor changes, keep each lens (the field of view and its keys follow). */
export function keepLens(rec, from, to) {
  const C = rec.camera; if (!C) return;
  const conv = (fov) => Math.round(fovFromFocal(focalFromFov(fov, from.sensor, from.aspect), to.sensor, to.aspect) * 1000) / 1000;
  C.fov = conv(C.fov || 60);
  for (const k of rec.keys?.fov || []) k.v = conv(k.v);
}
