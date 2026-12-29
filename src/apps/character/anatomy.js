// Enterprise Character: the human body below the head. The torso, arms and legs are lofts (measured
// cross-sections swept along the body: smooth like skin, with no seams between shapes), and on top of them
// sit the forms that show under the skin: chest muscles or breasts, shoulder caps, shoulder blades, the
// groove of the spine, buttocks, kneecaps and the bones at the ankles.
// Measurements are fractions of standing height, from adult anthropometry (body breadths, depths and
// girths of men and women), then scaled by sex, age, weight, muscle and the proportion sliders.
import { add, sub, mul, norm, cross, lerp, clamp, smoothstep, axesFrom } from './rigmath.js';

// Torso: [height, half width, front, back] for an average man and woman. Heights are those of a standard adult
// (hip joints at 0.527, shoulder joints at 0.818 of the height) and are fitted onto the skeleton; front and back
// are measured from the line through the hip joints. Below the first row the torso closes with a rounded end
// about as deep as the crotch is below it (0.472 of the height in men, 0.457 in women). Above the shoulder joints
// it narrows into the neck, so the shoulders slope down from the neck the way the trapezius makes them.
const TORSO_M = [
  [0.495, 0.075, 0.052, 0.068], [0.511, 0.083, 0.056, 0.072], [0.527, 0.090, 0.058, 0.073],
  [0.555, 0.092, 0.062, 0.068], [0.585, 0.089, 0.066, 0.058], [0.615, 0.087, 0.069, 0.055], [0.645, 0.089, 0.070, 0.059],
  [0.68, 0.092, 0.069, 0.066], [0.72, 0.094, 0.069, 0.070], [0.755, 0.097, 0.069, 0.072], [0.785, 0.099, 0.060, 0.070], [0.81, 0.092, 0.046, 0.062],
  [0.83, 0.068, 0.032, 0.054], [0.845, 0.044, 0.022, 0.044]];
const TORSO_F = [
  [0.48, 0.075, 0.050, 0.068], [0.505, 0.090, 0.056, 0.079], [0.527, 0.100, 0.058, 0.080],
  [0.555, 0.103, 0.060, 0.072], [0.585, 0.093, 0.062, 0.058], [0.62, 0.080, 0.063, 0.053], [0.65, 0.081, 0.064, 0.057],
  [0.68, 0.083, 0.065, 0.062], [0.71, 0.087, 0.066, 0.064], [0.745, 0.089, 0.064, 0.066], [0.78, 0.090, 0.057, 0.064], [0.805, 0.085, 0.045, 0.056],
  [0.825, 0.062, 0.030, 0.048], [0.84, 0.040, 0.020, 0.040]];
// Arm: [place (0 shoulder joint, 1 elbow, 2 wrist), outer, inner, front, back] for a man, with the hand hanging
// thumb forward (so the wrist is wider front to back than side to side).
const ARM_M = [
  [-0.12, 0.025, 0.024, 0.028, 0.028], [0.1, 0.0285, 0.027, 0.030, 0.030], [0.35, 0.0272, 0.025, 0.031, 0.030], [0.55, 0.0255, 0.0255, 0.033, 0.031],
  [0.8, 0.023, 0.024, 0.027, 0.026], [1.0, 0.0225, 0.025, 0.024, 0.023], [1.2, 0.026, 0.025, 0.026, 0.023], [1.45, 0.022, 0.021, 0.023, 0.020],
  [1.7, 0.017, 0.016, 0.020, 0.017], [1.97, 0.0135, 0.0135, 0.0175, 0.0175], [2.08, 0.012, 0.012, 0.018, 0.018]];
// Leg: [height of a standard adult (knee 0.285, ankle 0.048), outer, inner, front, back, center offset forward] for a man.
// Above the hip joint the leg stays well inside the torso (more than the blend between them), so the skin there
// is the torso's alone and the blend doesn't swell it into a ridge where the leg ends.
const LEG_M = [
  [0.56, 0.026, 0.024, 0.029, 0.033, -0.005], [0.527, 0.047, 0.036, 0.046, 0.052, -0.004], [0.50, 0.049, 0.042, 0.053, 0.058, -0.002],
  [0.47, 0.049, 0.046, 0.058, 0.064, 0], [0.43, 0.047, 0.043, 0.057, 0.057, 0.002], [0.39, 0.045, 0.039, 0.054, 0.050, 0.003],
  [0.35, 0.041, 0.035, 0.048, 0.043, 0.002], [0.315, 0.036, 0.036, 0.040, 0.037, 0], [0.285, 0.034, 0.032, 0.036, 0.033, 0],
  [0.255, 0.031, 0.031, 0.031, 0.036, 0], [0.21, 0.033, 0.036, 0.027, 0.046, 0], [0.17, 0.028, 0.031, 0.024, 0.037, 0],
  [0.13, 0.023, 0.024, 0.022, 0.027, 0], [0.085, 0.020, 0.021, 0.021, 0.021, 0], [0.05, 0.022, 0.021, 0.021, 0.022, 0], [0.035, 0.020, 0.020, 0.025, 0.024, 0]];

// Foot: [place from the back of the heel, outer half width, inner half width, height of the middle, reach above the
// middle, reach below it] for a foot of standard size (0.147 of the height, heel to big toe). The heel is narrow
// and round, flat underneath where it meets the ground, the instep high, and the foot widest and flattest across
// the ball, where the toes take over.
const FOOT = [
  [0.016, 0.0165, 0.0165, 0.017, 0.022, 0.0155], [0.032, 0.0185, 0.018, 0.019, 0.036, 0.0175], [0.055, 0.023, 0.022, 0.016, 0.036, 0.014],
  [0.08, 0.026, 0.025, 0.013, 0.028, 0.011], [0.105, 0.027, 0.028, 0.010, 0.015, 0.008], [0.118, 0.024, 0.027, 0.009, 0.011, 0.007]];

/** Turn a vector around an axis by an angle (radians). */
function turn(v, axis, a) {
  const k = norm(axis), c = Math.cos(a), s = Math.sin(a);
  const kv = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]], kd = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
}
const band = (x, a, b) => smoothstep(a[0], a[1], x) * (1 - smoothstep(b[0], b[1], x)); // 0 outside, 1 between

/**
 * The torso: one loft from the crotch to the top of the shoulders, then the forms on it.
 * c: what buildHuman knows (sizes, sliders, the rig and the shape helpers). Returns the measurements clothes use.
 */
export function torsoShapes(c) {
  const { p, H, W, R, B, sx, fem, fat, child, old, puberty, fatK, musK, S, hipY, shoulderY, P0, prims, ell, cone, sph } = c;
  const yOf = (ys) => (ys >= 0.527 ? hipY + (ys - 0.527) * (shoulderY - hipY) / (0.818 - 0.527) : ys * hipY / 0.527);
  // the line of the spine: where the torso leans (an older person's stoop) the cross-sections follow it
  const chain = ['hips', 'spine', 'chest', 'neck'].map((n) => R.pos(n));
  const ref = [0, 0.004, 0.002, -0.010].map((dz) => chain[0][2] + dz * H);
  const lean = (y) => {
    if (y <= chain[0][1]) return 0;
    for (let i = 0; i < 3; i++) { const a = chain[i], b = chain[i + 1]; if (y <= b[1] || i === 2) { const t = clamp((y - a[1]) / Math.max(1e-6, b[1] - a[1]), 0, 1.5); return (a[2] - ref[i]) + ((b[2] - ref[i + 1]) - (a[2] - ref[i])) * t; } }
    return 0;
  };
  const shoulderK = S('shoulders') ** 0.8, chestK = S('chest'), waistK = S('waist'), hipsK = S('hips');
  const z0 = R.pos('upperLegL')[2];
  const secs = []; const sizes = [];
  for (let i = 0; i < TORSO_M.length; i++) {
    const m = TORSO_M[i], f = TORSO_F[i];
    const ys = lerp(f[0], m[0], sx); let w = lerp(f[1], m[1], sx), fr = lerp(f[2], m[2], sx), bk = lerp(f[3], m[3], sx);
    const hipZone = band(ys, [0.46, 0.49], [0.56, 0.6]), waistZone = band(ys, [0.55, 0.58], [0.66, 0.69]), chestZone = band(ys, [0.66, 0.7], [0.77, 0.8]), topZone = smoothstep(0.73, 0.78, ys);
    const bellyZone = band(ys, [0.53, 0.57], [0.64, 0.68]), buttZone = band(ys, [0.46, 0.48], [0.54, 0.57]);
    // proportion sliders
    w *= lerp(1, hipsK, hipZone) * lerp(1, waistK, waistZone) * lerp(1, chestK ** 0.7, chestZone) * lerp(1, shoulderK, topZone);
    bk *= lerp(1, hipsK ** 0.6, buttZone); fr *= lerp(1, waistK ** 0.8, bellyZone) * lerp(1, chestK ** 0.5, chestZone); bk *= lerp(1, chestK ** 0.4, chestZone);
    // weight: the belly, waist and hips take most of it (men more at the belly, women at the hips)
    w *= lerp(1, fatK(0.9, lerp(1.3, 1.45, sx)), waistZone) * lerp(1, fatK(0.93, lerp(1.32, 1.2, sx)), hipZone) * lerp(1, fatK(0.96, 1.15), chestZone);
    fr *= lerp(1, fatK(0.88, lerp(1.55, 1.85, sx)), bellyZone) * lerp(1, fatK(0.96, 1.18), chestZone);
    bk *= lerp(1, fatK(0.9, 1.32), buttZone) * lerp(1, fatK(0.95, 1.2), waistZone);
    // muscle: a broader back and chest, firmer buttocks
    w *= lerp(1, musK(0.96, 1.09), topZone); bk *= lerp(1, musK(0.95, 1.07), buttZone) * lerp(1, musK(0.97, 1.05), chestZone);
    // children: a straighter, rounder torso with a little belly; older people: a thicker waist, flatter seat
    w *= lerp(1, lerp(1, 0.9, hipZone) * lerp(1, 1.08, waistZone), child) * lerp(1, 1.04, old * waistZone);
    fr *= lerp(1, 1.12, child * bellyZone); bk *= lerp(1, 0.9, child * buttZone) * lerp(1, 0.94, old * buttZone);
    const y = yOf(ys), zc = lean(y);
    const bones = ys < 0.565 ? ['hips', 'hips', 0] : ys < 0.6 ? ['hips', 'spine', 0.3] : ys < 0.63 ? ['hips', 'spine', 0.65] : ys < 0.66 ? ['spine', 'spine', 0] : ys < 0.7 ? ['spine', 'chest', 0.35] : ys < 0.74 ? ['spine', 'chest', 0.75] : ['chest', 'chest', 0];
    secs.push({ s: y, cu: 0, cw: z0 + zc, ru: W(w), rn: W(w), rw: W(fr), rb: W(bk), b1: B(bones[0]), b2: B(bones[1]), mix: bones[2] });
    sizes.push({ ys, y, w: W(w), f: W(fr), b: W(bk), z: z0 + zc });
  }
  prims.push({ t: 'loft', o: [0, 0, 0], axes: { u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] }, secs, cap0: W(0.024), cap1: W(0.012), part: P0, bone: B('chest'), k: 0, sigma: W(0.03) });
  // the torso's outline at a standard height (for placing the forms below)
  const at = (ys) => { let i = 0; while (i < sizes.length - 2 && sizes[i + 1].ys < ys) i++; const a = sizes[i], b = sizes[i + 1]; const t = clamp((ys - a.ys) / (b.ys - a.ys), 0, 1); return { y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), f: lerp(a.f, b.f, t), b: lerp(a.b, b.b, t), z: lerp(a.z, b.z, t) }; };
  const chestB = B('chest'), hipsB = B('hips'), spineB = B('spine');
  const front = (q, x) => q.z + q.f * Math.sqrt(Math.max(0, 1 - (x / q.w) ** 2)), back = (q, x) => q.z - q.b * Math.sqrt(Math.max(0, 1 - (x / q.w) ** 2));
  const raise = (c0, r, axes, h, bone) => prims.push({ t: 'bump', c: c0, r, axes, h, part: P0, bone }); // a smooth swelling (or dent) of the skin
  const pecK = musK(0.35, 1.8) * lerp(1, 0.45, fem) * (1 - child * 0.7);
  // chest muscles: broad, flat plates from the breastbone to the armpit whose lower edge rises toward the arm
  for (const s of [1, -1]) {
    const q = at(0.737), x = W(0.05);
    const ax = axesFrom(turn([0, 0, 1], [0, 1, 0], s * 0.45), turn([s, 0, 0], [0, 0, 1], s * 0.3));
    raise([s * x, q.y, front(q, x)], [W(0.062), W(0.04), W(0.035)], ax, W(0.0025 + 0.0045 * pecK), chestB);
  }
  // breasts: a soft upper slope that melts into the chest, and a fuller lower curve that makes the fold beneath
  const bust = clamp((p.bust ?? 35) / 100, 0, 1) * smoothstep(0.4, 0.8, fem) * puberty * (0.7 + 0.6 * fat);
  if (bust > 0.02) {
    const q = at(0.712), droop = old * 0.012 + bust * 0.006;
    for (const s of [1, -1]) {
      const face = norm(turn(turn([0, 0, 1], [0, 1, 0], s * 0.32), [1, 0, 0], 0.08 + old * 0.12)); const ax = axesFrom(face, [s, 0, 0]);
      const proj = W(0.011 + 0.027 * bust), base = W(0.036 + 0.01 * bust);
      // the upper slope
      const x = W(0.054), zf = front(q, x);
      raise([s * x, q.y + W(0.008), zf], [base * 1.3, base * 1.3, base * 1.05], ax, proj * 0.55, chestB);
      // the lower curve
      ell([s * W(0.056), q.y - W(0.006) - W(droop), zf + proj * 0.08], [base * 0.82, base * 0.72, proj * 0.95], ax, { part: P0, bone: chestB, k: W(0.016), sigma: W(0.03) });
    }
  }
  // shoulder blades and the muscles over them
  for (const s of [1, -1]) {
    const q = at(0.765), ax = axesFrom(turn([0, 0, -1], [0, 1, 0], -s * 0.4), turn([s, 0, 0], [0, 0, 1], -s * 0.2));
    raise([s * W(0.05), q.y, back(q, W(0.05))], [W(0.042), W(0.058), W(0.03)], ax, W(0.003) * musK(0.8, 1.6), chestB);
  }
  // the back's long muscles beside the spine leave a groove down the middle (shallow in heavy people)
  const groove = W(0.0035) * (1 - 0.5 * smoothstep(0.4, 1, fat)) * (1 - 0.6 * child);
  for (const ys of [0.6, 0.665, 0.73, 0.785]) { const q = at(ys); raise([0, q.y, q.z - q.b], [W(0.013), W(0.05), W(0.02)], null, -groove, ys < 0.64 ? spineB : chestB); }
  // buttocks: two round masses on the back of the hips. Their tops melt into the lower back; beneath, each
  // meets the back of its thigh in a fold that rises toward the outside.
  const glute = fatK(0.88, 1.25) * musK(0.93, 1.1) * lerp(0.97, 1.06, fem) * S('hips') ** 0.5 * lerp(1, 0.9, child) * lerp(1, 0.92, old);
  for (const s of [1, -1]) {
    const q = at(lerp(0.495, 0.505, sx)), x = W(lerp(0.05, 0.046, sx));
    const ax = axesFrom(turn([0, 0, -1], [0, 1, 0], -s * 0.38), turn([s, 0, 0], [0, 0, 1], s * 0.18));
    const r = [W(0.05) * glute ** 0.5, W(0.05) * glute ** 0.4, W(0.04) * glute];
    ell([s * x, q.y + W(0.004), back(q, x) + r[2] - W(0.012) * glute], r, ax, { part: P0, bone: hipsB, k: W(0.03), sigma: W(0.03) });
    // the fold beneath, deepest toward the middle and fading out toward the side
    const f0 = at(lerp(0.468, 0.476, sx)), fx = W(0.034), dir = norm([s, 0.3, 0]);
    raise([s * fx, f0.y + W(0.004), back(f0, fx) + W(0.002)], [W(0.032), W(0.006), W(0.016)], axesFrom([0, 0, -1], dir), -W(0.0035) * (0.6 + 0.4 * glute), hipsB);
  }
  { const q = at(0.5); const q2 = at(0.545); cone([0, yOf(0.47), q.z - q.b - W(0.012)], [0, q2.y, q2.z - q2.b - W(0.004)], W(0.0065), W(0.002), { part: P0, bone: hipsB, op: 'sub', k: W(0.01) }); }
  // the navel: a small pit in a soft hollow, rounded at the rim
  { const q = at(0.6), zf = q.z + q.f; raise([0, q.y, zf], [W(0.014), W(0.016), W(0.012)], null, -W(0.0018), spineB);
    ell([0, q.y + W(0.001), zf + W(0.0015)], [W(0.0028), W(0.0042), W(0.0055)], null, { part: P0, bone: spineB, op: 'sub', k: W(0.006) }); }
  // collarbones (show on lean people)
  const clav = (1 - smoothstep(0.2, 0.6, fat)) * (0.6 + 0.4 * sx);
  const acro = c.acro;
  if (clav > 0.05) for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const q = at(0.808), a = [s * W(0.014), q.y, front(q, W(0.014))], b = add(acro(L), [-s * W(0.022), -W(0.004), W(0.01)]);
    const d = sub(b, a), len = Math.hypot(...d), ax = axesFrom(norm(cross(d, [0, 1, 0])), d);
    prims.push({ t: 'bump', c: mul(add(a, b), 0.5), r: [len * 0.6, W(0.009), W(0.012)], axes: ax, h: W(0.0035) * clav, part: P0, bone: chestB });
  }
  const chest = at(0.715), waist = at(lerp(0.62, 0.61, sx)), hips = at(0.527);
  return { at, yOf, chestHW: chest.w, chestHD: (chest.f + chest.b) / 2, waistHW: waist.w, waistHD: (waist.f + waist.b) / 2, hipHW: hips.w, hipHD: (hips.f + hips.b) / 2 };
}

/** One arm, shoulder to wrist (s: 1 left, -1 right; L: 'L' or 'R'), with the shoulder cap and the elbow. */
export function armShapes(c, s, L, ap) {
  const { W, R, B, fem, fatK, musK, child, prims, ell, sph, upperArm, forearm } = c;
  const A = R.axes('upperArm' + L), o = R.pos('upperArm' + L);
  const axes = { u: mul(A.u, s), v: mul(A.v, -1), w: A.w };
  const up = B('upperArm' + L), lo = B('lowerArm' + L), hand = B('hand' + L);
  const secs = ARM_M.map(([t, ru, rn, rw, rb]) => {
    const upperZ = 1 - smoothstep(0.85, 1.1, t), foreZ = band(t, [1.0, 1.15], [1.85, 1.98]), wristZ = smoothstep(1.85, 1.98, t);
    // women: slimmer arms with more of their weight at the back of the upper arm
    const sexK = lerp(1, lerp(1, 0.93, upperZ) * lerp(1, 0.9, foreZ) * lerp(1, 0.92, wristZ), fem);
    const fatAll = lerp(1, fatK(0.9, 1.35), upperZ) * lerp(1, fatK(0.94, 1.2), foreZ) * lerp(1, fatK(0.97, 1.08), wristZ);
    const musU = lerp(1, musK(0.9, 1.25), upperZ), musF = lerp(1, musK(0.92, 1.18), foreZ);
    const backFat = lerp(1, fatK(0.9, 1.5) / fatK(0.9, 1.35), upperZ) * lerp(1, 1.05, fem * upperZ);
    const k = sexK * fatAll * musF * lerp(1, 1.06, child * upperZ);
    const bones = t < 0.85 ? [up, up, 0] : t < 1.1 ? [up, lo, 0.5] : t < 1.9 ? [lo, lo, 0] : t < 2.0 ? [lo, hand, 0.35] : [hand, hand, 0];
    const sAt = t <= 1 ? t * upperArm : upperArm + (t - 1) * forearm;
    return { s: sAt, cu: 0, cw: 0, ru: W(ru) * k * lerp(1, musK(0.95, 1.12), upperZ), rn: W(rn) * k, rw: W(rw) * k * musU, rb: W(rb) * k * lerp(1, musK(0.93, 1.18), upperZ) * backFat, b1: bones[0], b2: bones[1], mix: bones[2] };
  });
  prims.push({ t: 'loft', o, axes, secs, cap0: W(0.016), cap1: W(0.012), part: ap, bone: up, k: 0, sigma: W(0.022) });
  // the shoulder cap (deltoid): fuller than the arm all round the top and most on the outside, so the shoulder's
  // outline rounds out past the bony point at its top and comes back in a third of the way down the arm
  prims.push({ t: 'bump', c: R.at('upperArm' + L, [s * W(0.028), -W(0.02), W(0.003)]), r: [W(0.032), W(0.062), W(0.046)], axes: A, h: W(0.0042) * musK(0.85, 1.6) * lerp(1, 0.75, fem) * fatK(0.95, 1.1), part: ap, bone: up });
  // the point of the elbow behind: a low, soft rise, not a knob
  prims.push({ t: 'bump', c: R.at('lowerArm' + L, [0, W(0.006), -W(0.02)]), r: [W(0.012), W(0.018), W(0.012)], axes: R.axes('lowerArm' + L), h: W(0.0022), part: ap, bone: lo });
}

/** One leg, hip to ankle, with the kneecap and the ankle bones (the foot is made by buildHuman). */
export function legShapes(c, s, L, lp) {
  const { W, R, B, fem, fatK, musK, child, prims, ell, sph, hipY, kneeY, ankleY } = c;
  const T = R.axes('upperLeg' + L), o = R.pos('upperLeg' + L);
  const axes = { u: mul(T.u, s), v: mul(T.v, -1), w: T.w };
  const upB = B('upperLeg' + L), loB = B('lowerLeg' + L), footB = B('foot' + L);
  const yOf = (ys) => (ys >= 0.285 ? kneeY + (ys - 0.285) * (hipY - kneeY) / (0.527 - 0.285) : ankleY + (ys - 0.048) * (kneeY - ankleY) / (0.285 - 0.048));
  const down = Math.max(0.5, -axes.v[1]);
  const secs = LEG_M.map(([ys, ru, rn, rw, rb, cw]) => {
    const thighZ = smoothstep(0.31, 0.36, ys), kneeZ = band(ys, [0.25, 0.27], [0.3, 0.32]), calfZ = band(ys, [0.11, 0.15], [0.24, 0.27]), ankleZ = 1 - smoothstep(0.08, 0.12, ys);
    const hipTop = smoothstep(0.4, 0.47, ys);
    // women: fuller thighs (most at the outer hip), the same knees, calves and ankles
    const sexU = lerp(1, lerp(1, 1.1, thighZ) * lerp(1, 1.04, hipTop), fem), sexN = lerp(1, lerp(1, 1.07, thighZ), fem), sexD = lerp(1, lerp(1, 1.05, thighZ), fem);
    const fatT = lerp(1, fatK(0.9, 1.35), thighZ) * lerp(1, fatK(0.95, 1.15), kneeZ) * lerp(1, fatK(0.95, 1.2), calfZ) * lerp(1, fatK(0.98, 1.1), ankleZ);
    const musFront = lerp(1, musK(0.92, 1.2), thighZ), musSide = lerp(1, musK(0.95, 1.12), thighZ), musCalf = lerp(1, musK(0.92, 1.2), calfZ);
    const kid = lerp(1, lerp(1, 1.04, thighZ), child);
    const bones = ys > 0.31 ? [upB, upB, 0] : ys > 0.27 ? [upB, loB, 0.5] : ys > 0.06 ? [loB, loB, 0] : ys > 0.04 ? [loB, footB, 0.4] : [footB, footB, 0];
    const y = yOf(ys);
    // At the top the front of the thigh is fullest toward the outside, so it comes out of the hip along a slant
    // (the groin line runs down and in), not straight across.
    const outU = W(ru) * sexU * fatT * musSide * kid, inN = W(rn) * sexN * fatT * lerp(1, musCalf, 0.8) * kid;
    const slant = Math.min(outU, inN) * 0.45 * smoothstep(0.47, 0.54, ys);
    return { s: (o[1] - y) / down, cu: slant, cw: W(cw), ru: outU - slant, rn: inN + slant * 0.5, rw: W(rw) * sexD * fatT * musFront * kid, rb: W(rb) * sexD * fatT * musCalf * kid, b1: bones[0], b2: bones[1], mix: bones[2] };
  });
  prims.push({ t: 'loft', o, axes, secs, cap0: W(0.02), cap1: W(0.012), part: lp, bone: upB, k: 0, sigma: W(0.025) });
  const kn = R.pos('lowerLeg' + L), K = R.axes('lowerLeg' + L);
  // the kneecap: a low, rounded rise over the front of the knee (soft, not a knob), and the tendon below it
  prims.push({ t: 'bump', c: add(kn, mul(K.w, W(0.024))), r: [W(0.024), W(0.026), W(0.016)], axes: K, h: W(0.0045), part: lp, bone: loB });
  prims.push({ t: 'bump', c: add(R.at('lowerLeg' + L, [0, -W(0.032), 0]), mul(K.w, W(0.024))), r: [W(0.01), W(0.022), W(0.012)], axes: K, h: W(0.002), part: lp, bone: loB });
  // ankle bones: the inner one higher and further forward than the outer
  const an = R.pos('foot' + L);
  sph(add(add(an, mul(axes.u, -W(0.017))), [0, W(0.004), W(0.002)]), W(0.0085), { part: lp, bone: footB, k: W(0.01), w: 0.4 });
  sph(add(add(an, mul(axes.u, W(0.018))), [0, -W(0.002), -W(0.004)]), W(0.0085), { part: lp, bone: footB, k: W(0.01), w: 0.4 });
}

// Shoes: an upper and, a little wider, a sole, each a loft from the back of the heel to the toe. Rows: [t along the
// foot from the back of the heel, outer half-width, inner half-width, height of the widest point, height above it,
// depth below it], in heights of the person. A sneaker is about 10 cm wide at the ball with a low toe box, rising
// over the laces and round the heel; its collar dips under the ankle bones, and its toe lifts off the ground a
// little. A dress shoe is lower and narrower, with a longer, finer toe and a thin sole. (A box with a blob on it
// read as a slipper on a plank.) sole: the height of the sole's top edge (where the bake paints the sole).
const SHOES = {
  sneakers: { back: 0.052, sole: 0.018, rim: 0.0026, cap: [0.012, 0.011], spring: 0.004, rows: [
    [0.012, 0.0185, 0.018, 0.012, 0.038, 0.03], [0.04, 0.021, 0.02, 0.012, 0.028, 0.03], [0.073, 0.0255, 0.0245, 0.012, 0.039, 0.03],
    [0.106, 0.0285, 0.028, 0.011, 0.026, 0.03], [0.135, 0.026, 0.0265, 0.011, 0.018, 0.03], [0.152, 0.0185, 0.0195, 0.015, 0.011, 0.011]] },
  boots: { back: 0.054, sole: 0.02, rim: 0.003, cap: [0.012, 0.011], spring: 0.003, rows: [
    [0.012, 0.019, 0.0185, 0.013, 0.04, 0.03], [0.04, 0.0215, 0.0205, 0.013, 0.036, 0.03], [0.073, 0.026, 0.025, 0.013, 0.038, 0.03],
    [0.106, 0.029, 0.0285, 0.012, 0.027, 0.03], [0.135, 0.0265, 0.027, 0.012, 0.019, 0.03], [0.152, 0.019, 0.02, 0.015, 0.012, 0.012]] },
  dress: { back: 0.05, sole: 0.012, rim: 0.0016, cap: [0.011, 0.012], spring: 0.003, rows: [
    [0.012, 0.017, 0.0165, 0.01, 0.034, 0.03], [0.04, 0.0195, 0.019, 0.01, 0.025, 0.03], [0.073, 0.023, 0.0225, 0.01, 0.033, 0.03],
    [0.106, 0.026, 0.0255, 0.009, 0.022, 0.03], [0.137, 0.022, 0.023, 0.009, 0.015, 0.03], [0.157, 0.0115, 0.0125, 0.011, 0.009, 0.008]] },
};
/** A shoe on one foot (s: 1 left, -1 right; fp: the foot's part; fs: the foot size slider; kind: a SHOES key). */
export function shoeShapes(c, s, L, fp, fs, kind) {
  const { W, R, B, prims } = c; const S = SHOES[kind] || SHOES.sneakers;
  const an = R.pos('foot' + L), footB = B('foot' + L), toeB = B('toes' + L);
  const o = [an[0], 0, an[2] - W(S.back - S.cap[0]) * fs], axes = { u: [s, 0, 0], v: [0, 0, 1], w: [0, 1, 0] };
  const n = S.rows.length;
  const bones = (t) => (t < 0.09 ? [footB, footB, 0] : t < 0.12 ? [footB, toeB, 0.3] : [footB, toeB, 0.7]);
  // the upper (the last row is the toe, lifted off the ground by the toe spring)
  const upper = S.rows.map(([t, ru, rn, cw, rw, rb], i) => { const b = bones(t); return { s: W(t) * fs, cu: 0, cw: W(cw), ru: W(ru) * fs, rn: W(rn) * fs, rw: W(rw), rb: W(i === n - 1 ? cw - S.spring : rb), b1: b[0], b2: b[1], mix: b[2] }; });
  prims.push({ t: 'loft', o, axes, secs: upper, cap0: W(S.cap[0]) * fs, cap1: W(S.cap[1]) * fs, part: fp, bone: footB, k: 0, sigma: W(0.02), tag: 3 });
  // the sole: the same outline a few millimetres wider, its side wall upright up to its top edge
  const sole = S.rows.map(([t, ru, rn], i) => {
    const b = bones(t); const toe = i === n - 1; const th = toe ? S.sole * 0.8 : S.sole; const bot = toe ? S.spring : 0;
    return { s: W(t) * fs, cu: 0, cw: W(bot + th * 0.45), ru: W(ru) * fs + W(S.rim), rn: W(rn) * fs + W(S.rim), rw: W(th * 0.55), rb: W(toe ? th * 0.45 : 0.03), b1: b[0], b2: b[1], mix: b[2] };
  });
  prims.push({ t: 'loft', o, axes, secs: sole, cap0: W(S.cap[0]) * fs + W(S.rim), cap1: W(S.cap[1]) * fs + W(S.rim), part: fp, bone: footB, k: W(0.002), sigma: W(0.02), tag: 3 });
  // flat underneath: everything below the ground is cut away (a slightly rounded edge)
  prims.push({ t: 'box', c: [an[0], -W(0.05), an[2] + W(0.04) * fs], h: [W(0.06) * fs, W(0.05), W(0.14) * fs], axes: null, rr: 0, part: fp, bone: footB, op: 'sub', k: W(0.0015), w: 0 });
}

/** A bare foot, heel to the base of the toes (s: 1 left, -1 right; fp: the foot's part; fs: the foot size slider). */
export function footShapes(c, s, L, fp, fs) {
  const { W, R, B, fatK, prims } = c;
  const an = R.pos('foot' + L), footB = B('foot' + L), toeB = B('toes' + L);
  const wide = fs * fatK(0.95, 1.1), tall = fs ** 0.6 * fatK(0.96, 1.08);
  const o = [an[0], 0, an[2] - W(0.032) * fs], axes = { u: [s, 0, 0], v: [0, 0, 1], w: [0, 1, 0] };
  const secs = FOOT.map(([t, ru, rn, cw, rw, rb]) => {
    const bones = t < 0.09 ? [footB, footB, 0] : t < 0.11 ? [footB, toeB, 0.35] : [footB, toeB, 0.75];
    // the sole stays on the ground: the middle rises with the foot's height only as far as the bottom does
    return { s: W(t) * fs, cu: 0, cw: W(cw - rb) + W(rb) * tall, ru: W(ru) * wide, rn: W(rn) * wide, rw: W(rw) * tall, rb: W(rb) * tall, b1: bones[0], b2: bones[1], mix: bones[2] };
  });
  prims.push({ t: 'loft', o, axes, secs, cap0: W(0.016) * fs, cap1: W(0.008) * fs, part: fp, bone: footB, k: 0, sigma: W(0.02) });
  // the arch under the inner side of the foot
  prims.push({ t: 'bump', c: [an[0] - s * W(0.013) * fs, W(0.002), o[2] + W(0.068) * fs], r: [W(0.016) * fs, W(0.013), W(0.032) * fs], axes: null, h: -W(0.006) * tall, part: fp, bone: footB });
}
