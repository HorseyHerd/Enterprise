// Enterprise Character: the human body plan. Sliders (height, age, gender, weight, muscle, proportions and
// every face feature) become a skeleton and a set of smooth shapes on its bones. Proportions follow ordinary
// anthropometry (head height against body height by age, limb lengths, widths by sex), so the sliders move
// between believable people; the far ends of each slider allow stylized ones.
// The body is shaped arms out (an A pose) so arms and legs never melt into the body; the skeleton's rest
// (all angles zero) is standing with arms down, the same as the poses and walk cycles of Enterprise 3D.
import { Rig, add, sub, mul, lerp3, norm, cross, dot, len, lerp, clamp, smoothstep, table, axesFrom, rotEuler, mulV } from './rigmath.js';

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
export const HUMAN_SLOTS = ['lips', 'nail', 'inner', 'shoe']; // material slots 0..3 for the bake

/** Typical height (cm) for an age, between girls/women (sex 0) and boys/men (sex 1). */
export function typicalHeight(age, sex) {
  const f = table([[2, 86], [3, 95], [4, 102], [5, 109], [6, 115], [8, 127], [10, 138], [12, 151], [14, 160], [16, 162], [18, 163], [40, 163], [70, 160], [90, 156]], age);
  const m = table([[2, 88], [3, 96], [4, 103], [5, 110], [6, 116], [8, 128], [10, 138], [12, 149], [14, 163], [16, 172], [18, 176], [40, 176], [70, 173], [90, 169]], age);
  return lerp(f, m, clamp(sex, 0, 1));
}

/**
 * Build a human. p: the filled settings (see params.js). Returns { scene, rig, marks } where scene is what the
 * mesher needs, rig the skeleton and marks the places other parts need (eyes, mouth, scalp, hems...).
 */
/** How high the front of the hairline sits, in head units above the eyes (the hair and the painted scalp use it). */
export const hairlineOf = (p) => 0.3 + 0.05 * (1 - smoothstep(3, 16, clamp(p.age ?? 30, 1, 110))) + clamp((p.hairlineHeight ?? 0) / 100, -1.5, 1.5) * 0.05;

export function buildHuman(p) {
  const masc0 = clamp(p.sex / 100, 0, 1), age = clamp(p.age, 1, 110);
  const puberty = smoothstep(9.5, 17, age), old = smoothstep(50, 92, age), child = 1 - smoothstep(3, 16, age);
  const sx = 0.5 + (masc0 - 0.5) * (0.25 + 0.75 * puberty); // how masculine the build is (children differ less)
  const fem = 1 - sx;
  const H = clamp(p.height, 40, 260) / 100;
  const fat = clamp(p.weight / 100, 0, 1), mus = clamp(p.muscle / 100, 0, 1) * (0.35 + 0.65 * puberty);
  const fatK = (thin, heavy) => (fat < 0.35 ? lerp(thin, 1, fat / 0.35) : lerp(1, heavy, (fat - 0.35) / 0.65));
  const musK = (lo, hi) => (mus < 0.4 ? lerp(lo, 1, mus / 0.4) : lerp(1, hi, (mus - 0.4) / 0.6));
  const S = (k) => clamp((p[k] ?? 100) / 100, 0.3, 3); // a percent slider as a factor
  const Q = (k) => clamp((p[k] ?? 0) / 100, -1.5, 1.5); // a -100..100 slider as -1..1

  /* ---------- proportions (fractions of height) ---------- */
  const hR = table([[1, 0.235], [2, 0.205], [4, 0.185], [6, 0.17], [9, 0.155], [12, 0.145], [15, 0.137], [18, 0.132], [25, 0.13]], age) * S('headSize') ** 0.9;
  const h = hR * H; // head height, crown to chin
  const legMul = S('legLength'), armMul = S('armLength'), torsoMul = S('torsoLength'), neckMul = S('neckLength');
  let hipR = table([[1, 0.37], [2, 0.405], [4, 0.44], [6, 0.465], [9, 0.488], [12, 0.505], [15, 0.52], [18, 0.527]], age) + 0.008 * (sx - 0.5);
  hipR = clamp(hipR * (1 + (legMul - 1) * 0.9) / (1 + (torsoMul - 1) * 0.35), 0.25, 0.7);
  const ankleR = 0.045 * clamp(S('footSize'), 0.7, 1.4) ** 0.3;
  const neckR = table([[1, 0.035], [3, 0.045], [8, 0.06], [16, 0.074], [30, 0.076]], age) * neckMul;
  const headJointY = H - 0.72 * h;
  const neckBaseY = headJointY - neckR * H;
  const shoulderY = neckBaseY - 0.012 * H;
  const hipY = hipR * H, ankleY = ankleR * H;
  const kneeY = ankleY + (hipY - ankleY) * 0.5;
  const torso = shoulderY - hipY;
  const spineY = hipY + torso * 0.27, chestY = hipY + torso * 0.6;
  const stoop = old * 0.6 + Q('posture') * 0.5; // older people stoop a little

  // widths (meters)
  const shW = H * lerp(0.108, 0.118, sx) * lerp(1, 0.97, child) * S('shoulders') * musK(0.97, 1.08);
  const hipJ = H * lerp(0.053, 0.048, sx) * S('hips') ** 0.5 * lerp(1, 0.92, child);
  const upperArm = H * table([[2, 0.165], [8, 0.178], [18, 0.186]], age) * armMul, forearm = H * table([[2, 0.13], [8, 0.14], [18, 0.146]], age) * armMul;
  const handL = H * table([[2, 0.1], [18, 0.108]], age) * S('handSize') * armMul ** 0.5;

  /* ---------- skeleton (rest: standing, arms down; bind: arms out) ---------- */
  const R = new Rig();
  const armOut = 47, legOut = 3.2;
  R.add('hips', null, [0, hipY, -0.004 * H]);
  R.add('spine', 'hips', [0, spineY - hipY, 0.004 * H], [stoop * 3, 0, 0]);
  R.add('chest', 'spine', [0, chestY - spineY, -0.002 * H], [stoop * 9, 0, 0]);
  R.add('neck', 'chest', [0, neckBaseY - chestY, -0.012 * H], [-stoop * 6, 0, 0]);
  R.add('head', 'neck', [0, headJointY - neckBaseY, 0.008 * H], [-stoop * 8, 0, 0]);
  const eyeLocal = [0, 0.22 * h, 0.32 * h]; // eye midpoint from the head joint
  R.add('jaw', 'head', [0, 0.05 * h, 0.1 * h]);
  const eyeSp = 0.14 * h * S('eyeSpacing'), eyeUp = Q('eyeHeight') * 0.03 * h;
  R.add('eyeL', 'head', add(eyeLocal, [eyeSp, eyeUp, 0]));
  R.add('eyeR', 'head', add(eyeLocal, [-eyeSp, eyeUp, 0]));
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    R.add('shoulder' + L, 'chest', [s * 0.018 * H, shoulderY - 0.006 * H - chestY, 0.024 * H], [0, 0, 0]);
    R.add('upperArm' + L, 'shoulder' + L, [s * (shW - 0.03 * H), 0.002 * H, -0.03 * H], [0, 0, s * armOut]);
    R.add('lowerArm' + L, 'upperArm' + L, [0, -upperArm, 0]);
    R.add('hand' + L, 'lowerArm' + L, [0, -forearm, 0], [0, s * 0, 0]);
    // fingers: the hand points down (-y), the palm faces the body, the thumb is in front (+z)
    const fl = handL; const spread = 4.5;
    const fing = [
      // name, base offset (x: back of hand +, y: down -, z: front +), lengths (3 parts), radius, spread
      ['thumb', [-0.1 * fl, -0.2 * fl, 0.17 * fl], [0.22, 0.18, 0.15], 0.093, 0],
      ['index', [-0.01 * fl, -0.47 * fl, 0.15 * fl], [0.24, 0.15, 0.115], 0.082, -spread],
      ['middle', [0.0, -0.49 * fl, 0.045 * fl], [0.26, 0.17, 0.12], 0.084, 0],
      ['ring', [-0.005 * fl, -0.47 * fl, -0.06 * fl], [0.24, 0.16, 0.115], 0.078, spread * 0.9],
      ['pinky', [-0.02 * fl, -0.43 * fl, -0.155 * fl], [0.19, 0.12, 0.105], 0.07, spread * 2.2],
    ];
    for (const [name, base, ls, , spr] of fing) {
      const isT = name === 'thumb';
      // thumb: angled forward and down, turned so its nail faces out; fingers: spread a little, slightly curled
      const bind = isT ? [-30, s * -22, s * -8] : [-spr, 0, s * -6];
      R.add(name + '1' + L, 'hand' + L, [s * base[0], base[1], base[2]], bind);
      R.add(name + '2' + L, name + '1' + L, [0, -ls[0] * fl, 0], isT ? [0, 0, s * -4] : [0, 0, s * -5]);
      R.add(name + '3' + L, name + '2' + L, [0, -ls[1] * fl, 0], isT ? [0, 0, s * -4] : [0, 0, s * -4]);
    }
  }
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    R.add('upperLeg' + L, 'hips', [s * hipJ, -0.012 * H, 0.004 * H], [0, 0, s * legOut]);
    R.add('lowerLeg' + L, 'upperLeg' + L, [0, -(hipY - 0.012 * H - kneeY), 0.003 * H]);
    R.add('foot' + L, 'lowerLeg' + L, [0, -(kneeY - ankleY), -0.008 * H], [0, 0, -s * legOut]);
    R.add('toes' + L, 'foot' + L, [0, -ankleY + 0.012 * H, 0.098 * H * S('footSize')]);
  }
  R.solve();

  /* ---------- shapes ---------- */
  const prims = [], parts = [], partIx = {};
  const part = (name, parent, k) => { partIx[name] = parts.length; parts.push({ name, parent: parent == null ? 0 : partIx[parent], k }); return partIx[name]; };
  const B = (name) => R.idx(name);
  const cone = (a, b, r1, r2, o) => prims.push({ t: 'cone', a, b, r1, r2, ...o });
  const ell = (c, r, axes, o) => prims.push({ t: 'ell', c, r, axes, ...o });
  const sph = (c, r, o) => prims.push({ t: 'sph', c, r, ...o });
  const box = (c, hs, axes, rr, o) => prims.push({ t: 'box', c, h: hs, axes, rr, ...o });
  const W = (x) => x * H; // fraction of height to meters

  part('torso', null, 0.01);
  const P0 = partIx.torso;
  const hips = R.pos('hips'), spine = R.pos('spine'), chest = R.pos('chest'), neckB = R.pos('neck');
  const chestA = R.axes('chest'), spineA = R.axes('spine'), hipA = R.axes('hips');
  // body measurements (half widths and half depths, meters)
  const chestHW = W(lerp(0.083, 0.092, sx)) * S('chest') ** 0.7 * fatK(0.92, 1.3) * musK(0.97, 1.1) * lerp(1, 1.04, child);
  const chestHD = W(lerp(0.06, 0.066, sx)) * S('chest') ** 0.5 * fatK(0.9, 1.35) * musK(0.97, 1.08) * lerp(1, 1.06, child);
  const waistHW = W(lerp(0.072, 0.082, sx)) * S('waist') * fatK(0.86, 1.6) * musK(1.02, 0.97) * lerp(1, 1.1, child);
  const waistHD = W(lerp(0.053, 0.056, sx)) * S('waist') ** 0.7 * fatK(0.85, 1.75) * lerp(1, 1.08, child);
  const hipHW = W(lerp(0.102, 0.088, sx)) * S('hips') * fatK(0.9, 1.35) * lerp(1, 0.92, child);
  const hipHD = W(lerp(0.066, 0.062, sx)) * S('hips') ** 0.6 * fatK(0.9, 1.4);
  const k0 = W(0.025);
  // pelvis, belly, ribcage, upper chest
  ell(add(hips, [0, W(0.006), -W(0.002)]), [hipHW * 0.92, W(0.075), hipHD], hipA, { part: P0, bone: B('hips'), k: k0 });
  ell(add(spine, [0, W(-0.004), W(0.002)]), [waistHW, W(0.085), waistHD], spineA, { part: P0, bone: B('spine'), k: k0 });
  ell(R.at('chest', [0, W(0.022), -W(0.006)]), [chestHW, W(0.115), chestHD], chestA, { part: P0, bone: B('chest'), k: k0 });
  // shoulder girdle: a soft bar from shoulder to shoulder, and the slope of the neck (trapezius)
  const acroL = R.at('upperArmL', [0, W(0.012), 0]), acroR = R.at('upperArmR', [0, W(0.012), 0]);
  cone(R.at('chest', [0, shoulderY - chestY - W(0.004), -W(0.02)]), add(acroL, [-W(0.01), -W(0.012), 0]), W(0.042) * musK(0.95, 1.1), W(0.03), { part: P0, bone: B('chest'), bone2: B('shoulderL'), k: W(0.02) });
  cone(R.at('chest', [0, shoulderY - chestY - W(0.004), -W(0.02)]), add(acroR, [W(0.01), -W(0.012), 0]), W(0.042) * musK(0.95, 1.1), W(0.03), { part: P0, bone: B('chest'), bone2: B('shoulderR'), k: W(0.02) });
  const trapK = musK(0.9, 1.25) * fatK(0.95, 1.15);
  // (it starts low on the neck: set high, the neck looks short and the shoulders hunched)
  cone(add(neckB, [0, W(0.006), -W(0.014)]), add(acroL, [-W(0.03), -W(0.006), -W(0.012)]), W(0.026) * trapK, W(0.015), { part: P0, bone: B('chest'), bone2: B('shoulderL'), k: W(0.02) });
  cone(add(neckB, [0, W(0.006), -W(0.014)]), add(acroR, [W(0.03), -W(0.006), -W(0.012)]), W(0.026) * trapK, W(0.015), { part: P0, bone: B('chest'), bone2: B('shoulderR'), k: W(0.02) });
  // upper back and shoulder blades
  for (const s of [1, -1]) ell(R.at('chest', [s * W(0.05), W(0.045), -chestHD * 0.55]), [W(0.055), W(0.075), W(0.035)], chestA, { part: P0, bone: B('chest'), k: W(0.02) });
  // chest muscles and chest shape
  const pecK = musK(0.3, 1.7) * lerp(1, 0.6, fem) * (1 - child * 0.6);
  for (const s of [1, -1]) { // chest muscles: broad, flat plates whose lower edge rises toward the armpit
    const pa = axesFrom(rotate2(chestA.w, chestA.v, s * 0.32), rotate2(chestA.u, chestA.w, s * 0.22));
    const pd = (W(0.005) + W(0.006) * pecK) * (1 - child * 0.8);
    ell(R.at('chest', [s * W(0.05), W(0.026), chestHD * 0.82 - pd * 0.8]), [W(0.058), W(0.042), pd], pa, { part: P0, bone: B('chest'), k: W(0.022) });
  }
  const bust = clamp(p.bust / 100, 0, 1) * smoothstep(0.4, 0.8, fem) * puberty * (0.7 + 0.6 * fat);
  if (bust > 0.02) {
    const br = W(0.03 + 0.026 * bust), bz = chestHD * 0.62;
    for (const s of [1, -1]) {
      const c = R.at('chest', [s * W(0.047), -W(0.004) - W(0.012) * bust, bz + br * 0.35]);
      const bw = rotate2(rotate2(chestA.w, chestA.v, s * 0.3), chestA.u, 0.12); // facing a little outward and down
      ell(c, [br * 1.05, br * 0.92, br * (0.62 + 0.25 * bust)], axesFrom(bw, chestA.u), { part: P0, bone: B('chest'), k: W(0.022) });
    }
  }
  // belly and sides (weight), waist muscles
  const belly = smoothstep(0.3, 1, fat) * lerp(1.2, 0.85, fem);
  if (belly > 0.05) ell(R.at('spine', [0, -W(0.01), waistHD * (0.2 + 0.25 * belly)]), [waistHW * 0.86, W(0.07) * (0.8 + 0.4 * belly), W(0.03) + W(0.04) * belly], spineA, { part: P0, bone: B('spine'), k: W(0.03) });
  const sides = smoothstep(0.35, 1, fat);
  if (sides > 0.01) for (const s of [1, -1]) ell(R.at('hips', [s * hipHW * 0.6, W(0.05), -W(0.005)]), [W(0.04) * (0.6 + sides), W(0.04), W(0.045)], hipA, { part: P0, bone: B('hips'), bone2: B('spine'), k: W(0.025) });
  const lat = musK(0.4, 1.4) * (0.5 + 0.5 * sx);
  for (const s of [1, -1]) ell(R.at('chest', [s * chestHW * 0.72, -W(0.04), -chestHD * 0.15]), [W(0.028) * lat, W(0.08), W(0.05)], chestA, { part: P0, bone: B('chest'), k: W(0.02) });
  // buttocks
  const glute = fatK(0.85, 1.3) * musK(0.92, 1.12) * lerp(0.96, 1.08, fem);
  for (const s of [1, -1]) ell(R.at('hips', [s * W(0.046), -W(0.03), -hipHD * 0.48]), [W(0.056) * glute, W(0.062) * glute, W(0.047) * glute], hipA, { part: P0, bone: B('hips'), k: W(0.02) });
  // lower belly / groin fill so the hips read as one smooth shape (no anatomy)
  ell(R.at('hips', [0, -W(0.045), hipHD * 0.25]), [hipHW * 0.6, W(0.04), hipHD * 0.55], hipA, { part: P0, bone: B('hips'), k: W(0.025) });
  // collarbones (show on lean people)
  const clav = (1 - smoothstep(0.2, 0.6, fat)) * (0.6 + 0.4 * sx);
  if (clav > 0.05) for (const s of [1, -1]) cone(R.at('chest', [s * W(0.012), shoulderY - chestY - W(0.006), chestHD * 0.6 + W(0.018)]), add(s > 0 ? acroL : acroR, [-s * W(0.02), -W(0.006), W(0.012)]), W(0.0065), W(0.0055), { part: P0, bone: B('chest'), bone2: B('shoulder' + (s > 0 ? 'L' : 'R')), k: W(0.012) * (2 - clav) });

  /* ---- neck and head ---- */
  const neckW = W(lerp(0.031, 0.037, sx)) * S('neckWidth') * fatK(0.95, 1.25) * musK(0.97, 1.12) * lerp(1, 0.94, child);
  part('neck', 'torso', W(0.02));
  const hj = R.pos('head');
  cone(add(neckB, [0, -W(0.01), W(0.004)]), add(hj, [0, -W(0.004), -W(0.016)]), neckW * 1.16, neckW * 0.84, { part: partIx.neck, bone: B('neck'), bone2: B('head'), k: W(0.015) });
  // the muscles from behind the ears to the top of the breastbone
  for (const s of [1, -1]) cone(R.at('head', [s * 0.2 * h, -0.05 * h, -0.07 * h]), R.at('chest', [s * W(0.012), shoulderY - chestY - W(0.005), chestHD * 0.6]), W(0.008) * musK(0.85, 1.2) * (1 - 0.4 * child), W(0.0075) * (1 - 0.4 * child), { part: partIx.neck, bone: B('neck'), k: W(0.016), w: 0.6 });
  if (sx > 0.55 && puberty > 0.5) ell(add(lerp3(neckB, hj, 0.42), [0, 0, neckW * 0.82]), [W(0.009), W(0.012), W(0.008)], null, { part: partIx.neck, bone: B('neck'), k: W(0.012) });

  const head = buildHead({ p, h, H, R, sx, fem, age, puberty, old, child, fat, cone, ell, sph, box, prims, part, partIx, B, S, Q });

  /* ---- arms and hands ---- */
  const armFat = fatK(0.88, 1.45), armMus = musK(0.9, 1.3);
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const ap = part('arm' + L, 'torso', W(0.018));
    const sj = R.pos('upperArm' + L), el = R.pos('lowerArm' + L), wr = R.pos('hand' + L), A = R.axes('upperArm' + L), F = R.axes('lowerArm' + L);
    const rU = W(0.03) * armFat * lerp(1, 0.9, fem) * lerp(1, 1.08, child), rE = W(0.022) * lerp(armFat, 1, 0.5), rW = W(0.0175) * lerp(1, 0.9, fem);
    // shoulder muscle
    ell(R.at('upperArm' + L, [-s * W(0.004), -W(0.022), 0]), [W(0.037) * armMus * lerp(armFat, 1, 0.4), W(0.05), W(0.04) * armMus], A, { part: ap, bone: B('upperArm' + L), k: W(0.012) });
    cone(sj, el, rU, rE, { part: ap, bone: B('upperArm' + L), k: W(0.012) });
    ell(R.at('upperArm' + L, [0, -upperArm * 0.52, W(0.012)]), [W(0.022) * armMus, upperArm * 0.28, W(0.02) * armMus * lerp(1, 1.2, mus)], A, { part: ap, bone: B('upperArm' + L), k: W(0.012) }); // biceps
    ell(R.at('upperArm' + L, [0, -upperArm * 0.45, -W(0.012)]), [W(0.024) * armMus, upperArm * 0.3, W(0.02) * armMus * lerp(armFat, 1, 0.3)], A, { part: ap, bone: B('upperArm' + L), k: W(0.012) }); // triceps
    sph(el, rE * 1.02, { part: ap, bone: B('lowerArm' + L), k: W(0.012) });
    ell(R.at('lowerArm' + L, [0, -forearm * 0.24, W(0.002)]), [W(0.023) * lerp(armMus, 1, 0.3) * lerp(armFat, 1, 0.5), forearm * 0.3, W(0.02) * lerp(armFat, 1, 0.5)], F, { part: ap, bone: B('lowerArm' + L), k: W(0.012) });
    cone(el, wr, rE * 0.95, rW, { part: ap, bone: B('lowerArm' + L), k: W(0.01) });
    ell(R.at('lowerArm' + L, [0, -forearm * 0.95, 0]), [rW * 0.72, W(0.014), rW * 1.15], F, { part: ap, bone: B('lowerArm' + L), bone2: B('hand' + L), k: W(0.01) });
    // hand: palm, the heel of the thumb, fingers
    const hp = part('hand' + L, 'arm' + L, W(0.012));
    const HA = R.axes('hand' + L), fl = handL, hthick = fl * 0.13 * lerp(1, 1.1, fat);
    box(R.at('hand' + L, [s * fl * 0.0, -fl * 0.25, -fl * 0.01]), [hthick * 0.5, fl * 0.19, fl * 0.2], HA, fl * 0.06, { part: hp, bone: B('hand' + L), k: fl * 0.05 });
    ell(R.at('hand' + L, [-s * fl * 0.06, -fl * 0.22, fl * 0.12]), [fl * 0.07, fl * 0.14, fl * 0.07], HA, { part: hp, bone: B('hand' + L), k: fl * 0.06 });
    ell(R.at('hand' + L, [-s * fl * 0.04, -fl * 0.3, -fl * 0.13]), [fl * 0.055, fl * 0.12, fl * 0.06], HA, { part: hp, bone: B('hand' + L), k: fl * 0.05 });
    for (const [fname, , lens, rad] of [['thumb', 0, [0.22, 0.18, 0.15], 0.093], ['index', 0, [0.24, 0.15, 0.115], 0.08], ['middle', 0, [0.26, 0.17, 0.12], 0.082], ['ring', 0, [0.24, 0.16, 0.115], 0.077], ['pinky', 0, [0.19, 0.12, 0.105], 0.068]]) {
      const fp = part(fname + L, 'hand' + L, fl * (fname === 'thumb' ? 0.07 : 0.05));
      const r0 = fl * rad * 0.5 * lerp(1, 1.12, fat) * lerp(1, 0.92, fem);
      const j1 = R.pos(fname + '1' + L), j2 = R.pos(fname + '2' + L), j3 = R.pos(fname + '3' + L), tip = R.at(fname + '3' + L, [0, -lens[2] * fl + r0 * 0.75, 0]);
      const isT = fname === 'thumb';
      if (isT) ell(lerp3(j1, j2, 0.45), [r0 * 1.55, len(sub(j2, j1)) * 0.6, r0 * 1.35], R.axes(fname + '1' + L), { part: fp, bone: B(fname + '1' + L), k: fl * 0.05 });
      else cone(R.at('hand' + L, [0, -fl * 0.36, (j1[2] - wr[2]) * 0 + dot(sub(j1, wr), HA.w)]), j1, r0 * 1.15, r0 * 1.1, { part: fp, bone: B('hand' + L), k: fl * 0.04, w: 0.5 });
      cone(j1, j2, r0 * 1.1, r0 * 0.98, { part: fp, bone: B(fname + '1' + L), k: fl * 0.02 });
      cone(j2, j3, r0 * 0.98, r0 * 0.9, { part: fp, bone: B(fname + '2' + L), k: fl * 0.02 });
      cone(j3, tip, r0 * 0.88, r0 * 0.78, { part: fp, bone: B(fname + '3' + L), k: fl * 0.02 });
      // knuckle bumps and the nail
      sph(j2, r0 * 0.92, { part: fp, bone: B(fname + '2' + L), k: fl * 0.03 });
      const FA = R.axes(fname + '3' + L), nailN = isT ? norm(add(mul(FA.u, s), mul(FA.w, 0.35))) : mul(FA.u, s); // back of the finger
      ell(add(R.at(fname + '3' + L, [0, -lens[2] * fl * 0.62, 0]), mul(nailN, r0 * 0.62)), [r0 * 0.72, lens[2] * fl * 0.34, r0 * 0.3], axesFrom(nailN, FA.v), { part: fp, bone: B(fname + '3' + L), k: fl * 0.008, tag: 1, w: 0.2 });
    }
  }

  /* ---- legs and feet ---- */
  const legFat = fatK(0.88, 1.4), legMus = musK(0.92, 1.22);
  const shoes = p.shoes && p.shoes !== 'barefoot';
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const lp = part('leg' + L, 'torso', W(0.025));
    const hpj = R.pos('upperLeg' + L), kn = R.pos('lowerLeg' + L), an = R.pos('foot' + L), T = R.axes('upperLeg' + L), K = R.axes('lowerLeg' + L);
    const thighR = W(0.058) * legFat * lerp(1, 1.06, fem) * legMus ** 0.5, kneeR = W(0.033) * lerp(legFat, 1, 0.6), calfR = W(0.031) * lerp(legFat, 1, 0.4) * legMus ** 0.6, ankleRr = W(0.02);
    cone(add(hpj, [s * W(0.004), W(0.01), 0]), kn, thighR, kneeR, { part: lp, bone: B('upperLeg' + L), k: W(0.015) });
    ell(R.at('upperLeg' + L, [0, -(hipY - kneeY) * 0.45, W(0.022)]), [W(0.042) * legMus, (hipY - kneeY) * 0.33, W(0.03) * legMus], T, { part: lp, bone: B('upperLeg' + L), k: W(0.015) }); // front of thigh
    ell(R.at('upperLeg' + L, [-s * W(0.022), -(hipY - kneeY) * 0.3, -W(0.004)]), [W(0.03) * legFat, (hipY - kneeY) * 0.3, W(0.034) * legFat], T, { part: lp, bone: B('upperLeg' + L), k: W(0.015) }); // inner thigh
    ell(R.at('upperLeg' + L, [s * W(0.014), -(hipY - kneeY) * 0.25, -W(0.01)]), [W(0.038) * lerp(legFat, 1, 0.3), (hipY - kneeY) * 0.3, W(0.04) * legFat ** 0.6], T, { part: lp, bone: B('upperLeg' + L), k: W(0.015) }); // outer thigh
    sph(kn, kneeR * 0.94, { part: lp, bone: B('lowerLeg' + L), k: W(0.016) });
    ell(add(kn, mul(K.w, kneeR * 0.82)), [W(0.019), W(0.022), W(0.012)], K, { part: lp, bone: B('lowerLeg' + L), k: W(0.012) }); // kneecap
    ell(R.at('lowerLeg' + L, [s * W(0.002), -(kneeY - ankleY) * 0.3, -W(0.014)]), [calfR * 1.08, (kneeY - ankleY) * 0.26, calfR], K, { part: lp, bone: B('lowerLeg' + L), k: W(0.014) }); // calf
    cone(kn, an, kneeR * 0.9, ankleRr, { part: lp, bone: B('lowerLeg' + L), k: W(0.012) });
    for (const ss of [1, -1]) sph(add(an, [ss * W(0.012), W(0.002), -W(0.002)]), W(0.009), { part: lp, bone: B('foot' + L), k: W(0.01), w: 0.4 });
    const fp = part('foot' + L, 'leg' + L, W(0.014));
    const fs = S('footSize'), FL = W(0.152) * fs, toesP = R.pos('toes' + L);
    if (shoes) {
      const sh = p.shoes, boot = sh === 'boots', dress = sh === 'dress';
      const sole = W(0.012) * (boot ? 1.4 : 1), hw = W(0.036) * fs * (dress ? 0.92 : 1);
      // sole and upper
      box([an[0], sole * 0.5, an[2] + FL * 0.3], [hw, sole * 0.5, FL * 0.56], null, sole * 0.45, { part: fp, bone: B('foot' + L), k: W(0.004), tag: 3 });
      ell([an[0], sole + W(0.024), an[2] + FL * 0.36], [hw * 0.92, W(0.03), FL * 0.5], null, { part: fp, bone: B('foot' + L), bone2: B('toes' + L), k: W(0.02), tag: 3 });
      ell([an[0], sole + W(0.028), an[2] - FL * 0.06], [hw * 0.85, W(0.038), W(0.05)], null, { part: fp, bone: B('foot' + L), k: W(0.02), tag: 3 });
      if (boot) cone([an[0], sole + W(0.03), an[2]], add(an, [0, W(0.11), -W(0.006)]), W(0.044) * fs ** 0.3, W(0.04) * lerp(legFat, 1, 0.4), { part: fp, bone: B('foot' + L), bone2: B('lowerLeg' + L), k: W(0.02), tag: 3 });
      else cone([an[0], sole + W(0.034), an[2] - W(0.01)], add(an, [0, W(0.012), 0]), W(0.038), W(0.026), { part: fp, bone: B('foot' + L), k: W(0.02), tag: 3 });
    } else {
      sph([an[0], W(0.026), an[2] - W(0.026)], W(0.026), { part: fp, bone: B('foot' + L), k: W(0.02) }); // heel
      ell([an[0] + s * W(0.004), W(0.024), an[2] + FL * 0.28], [W(0.031) * fs, W(0.021), FL * 0.43], null, { part: fp, bone: B('foot' + L), k: W(0.03) });
      cone(add(an, [0, -W(0.006), 0]), [an[0], W(0.03), an[2] + FL * 0.15], W(0.022), W(0.024), { part: fp, bone: B('foot' + L), k: W(0.02) });
      // toes (one shape per toe, big toe on the inside)
      for (let t = 0; t < 5; t++) {
        const tx = an[0] + s * (-W(0.022) + t * W(0.0115)) * fs, tz = toesP[2] - t * W(0.0055) * fs - (t === 0 ? 0 : W(0.004)), tr = W(t === 0 ? 0.0105 : 0.0068 - t * 0.0006) * fs;
        const tl = (t === 0 ? W(0.03) : W(0.022 - t * 0.0022)) * fs;
        const tp = part('toe' + t + L, 'foot' + L, W(0.006));
        cone([tx, tr + W(0.002), tz - W(0.012)], [tx + s * t * W(0.0012), tr * 0.95, tz + tl], tr * 1.05, tr * 0.92, { part: tp, bone: B('toes' + L), k: W(0.004) });
        ell([tx + s * t * W(0.0012), tr * 1.6, tz + tl * 0.95], [tr * 0.8, tr * 0.3, tr * 0.7], null, { part: tp, bone: B('toes' + L), k: W(0.003), tag: 1, w: 0.2 });
      }
    }
  }

  /* ---- extras: horns, a tail, tusks ---- */
  extras({ p, h, H, R, cone, ell, sph, part, partIx, B, head });

  /* ---------- detail regions, body chains, marks ---------- */
  // Detail: the body's cells are about 1/178 of the height (1 cm for an adult); the head and hands 2 times
  // finer, the mouth, nose and ears 4 times, the eyes 8 times.
  const cell = H / 178;
  const regions = [
    { c: R.at('head', [0, 0.25 * h, 0.05 * h]), r: 0.75 * h, size: cell / 2 },
    { c: head.eyeL, r: 0.095 * h, size: cell / 8 }, { c: head.eyeR, r: 0.095 * h, size: cell / 8 },
    { c: head.mouth, r: 0.14 * h, size: cell / 8 }, { c: head.noseTip, r: 0.12 * h, size: cell / 8 },
    { c: head.earL, r: 0.17 * h, size: cell / 4 }, { c: head.earR, r: 0.17 * h, size: cell / 4 },
  ];
  for (const L of ['L', 'R']) {
    regions.push({ c: R.at('hand' + L, [0, -handL * 0.5, 0]), r: handL * 0.75, size: cell / 2 });
    if (!shoes) regions.push({ c: add(R.pos('foot' + L), [0, -W(0.02), W(0.05)]), r: W(0.1), size: cell / 2 });
  }
  const chainArm = (L) => ({ ch: 0, parts: ['arm' + L, 'hand' + L, ...FINGERS.map((f) => f + L)].map((n) => partIx[n]), pts: [R.pos('upperArm' + L), R.pos('lowerArm' + L), R.pos('hand' + L), R.at('middle3' + L, [0, -handL * 0.12, 0])] });
  const chainLeg = (L) => ({ ch: 1, parts: ['leg' + L, 'foot' + L, ...[0, 1, 2, 3, 4].map((t) => 'toe' + t + L)].map((n) => partIx[n]).filter((x) => x != null), pts: [R.pos('upperLeg' + L), R.pos('lowerLeg' + L), R.pos('foot' + L), add(R.pos('toes' + L), [0, 0, W(0.03)])] });
  const crown = [hj[0], H, hj[2]];
  const chains = [chainArm('L'), chainArm('R'), chainLeg('L'), chainLeg('R'),
    { ch: 3, parts: [partIx.neck, partIx.head], pts: [neckB, hj, crown] },
    { ch: 4, all: true, parts: [], pts: [[hips[0], 0, hips[2]], hips, spine, chest, neckB, hj, crown] },
    { ch: 5, all: true, side: true, up: [0, 0, 1], parts: [], pts: [[hips[0], 0, hips[2]], hips, spine, chest, neckB, hj, crown] },
  ];
  if (partIx.tail != null) chains.push({ ch: 2, parts: [partIx.tail], pts: head.tailPts });

  const marks = {
    kind: 'human', H, h, sx, fem, age, fat, mus, ...head,
    neckBase: neckB, headJoint: hj, shoulderY, chestY, waistY: spineY, hipY, kneeY, ankleY,
    crotchY: hipY - W(0.055), nippleY: R.at('chest', [0, -W(0.004), 0])[1],
    wristL: R.pos('handL'), wristR: R.pos('handR'), elbowL: R.pos('lowerArmL'), elbowR: R.pos('lowerArmR'),
    chestHD, waistHD, hipHD, chestHW, waistHW, hipHW, neckW, handL, shoes,
  };
  return { scene: { prims, parts, bones: R.toJSON(), regions, chains, size: H, cell, slots: HUMAN_SLOTS }, rig: R, marks };
}

/** A vector turned around an axis by an angle (radians). */
function rotate2(v, axis, a) {
  const k = norm(axis), c = Math.cos(a), s = Math.sin(a); const kv = cross(k, v), kd = dot(k, v);
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
}

/* ============================== The head and face ============================== */
// Measurements in units of head height (h), from the point between the eyeballs' centers: x to the
// character's left, y up, z forward. Each face slider moves or scales the shapes it names.
// The face each person starts from, by sex and age: men have a heavier brow, a wider squarer jaw and chin and a
// bigger nose; women finer noses, fuller lips and higher arched brows; children short faces under big
// foreheads, small upturned noses, small mouths and chins and round cheeks. The face sliders move from there.
// S: factors on the percent sliders; Q: offsets on the -100..100 sliders (as -1..1). m, f: how masculine or
// feminine the grown face is (0..1, 0 for both at the middle of the gender slider); c: how childlike.
const FACE_S = {
  faceLength: [0.03, -0.02, -0.13], faceWidth: [0.02, -0.03, 0.02], headWidth: [0, 0, 0.04], jawWidth: [0.08, -0.08, -0.14],
  chinWidth: [0.1, -0.12, -0.12], cheekbones: [-0.05, 0.06, 0], cheeks: [-0.04, 0.08, 0.1], noseLength: [0.07, -0.05, -0.22],
  noseWidth: [0.08, -0.1, -0.12], noseBridgeWidth: [0.06, -0.1, -0.08], noseTip: [0.06, -0.08, -0.15], mouthWidth: [0.02, -0.04, -0.15],
  lipUpper: [-0.15, 0.12, -0.05], lipLower: [-0.12, 0.12, 0], cupidsBow: [0, 0.1, 0], eyeSize: [-0.03, 0.04, 0], earSize: [0.06, -0.04, 0],
  eyeSpacing: [0, 0, 0.03],
};
const FACE_Q = {
  browRidge: [0.75, -0.55, -0.8], foreheadSlope: [0.5, -0.4, -0.8], forehead: [0, 0.1, 0.45], jawShape: [0.5, -0.4, -0.5], jawHeight: [0.2, 0, 0],
  chinLength: [0.3, -0.15, -0.5], chinForward: [0.25, 0, -0.3], noseBridge: [0.3, -0.2, -0.9], noseTipAngle: [-0.1, 0.25, 0.6],
  noseProjection: [0.2, -0.1, -0.7], browHeight: [-0.35, 0.35, 0], browArch: [-0.35, 0.55, 0], eyeOpen: [0, 0.15, 0.15], cheekboneHeight: [0, 0.2, 0],
};
function buildHead(ctx) {
  const { p, h, R, sx, fem, puberty, old, child, fat, cone, ell, sph, part, partIx, B, S: S0, Q: Q0 } = ctx;
  const g = (sx - 0.5) * 2 * puberty, fm = Math.max(0, g), ff = Math.max(0, -g);
  const base = (t) => t[0] * fm + t[1] * ff + t[2] * child;
  const S = (k) => S0(k) * (FACE_S[k] ? 1 + base(FACE_S[k]) : 1), Q = (k) => Q0(k) + (FACE_Q[k] ? base(FACE_Q[k]) : 0);
  const hp = part('head', 'neck', 0.06 * h);
  // a child's face sits lower under a bigger skull
  const O = R.at('head', [0, (0.22 - 0.05 * child) * h, 0.32 * h]);
  const F = (x, y, z) => [O[0] + x * h, O[1] + y * h, O[2] + z * h];
  const hb = B('head'), jb = B('jaw');
  const A = (rx = 0, ry = 0, rz = 0) => { const M = rotEuler(rx, ry, rz); return { u: [M[0], M[3], M[6]], v: [M[1], M[4], M[7]], w: [M[2], M[5], M[8]] }; };
  const fw = S('faceWidth'), fl = S('faceLength'), cw = S('headWidth'), jw = S('jawWidth'), jaw = Q('jawShape');
  const fatF = fat < 0.35 ? lerp(0.85, 1, fat / 0.35) : lerp(1, 1.45, (fat - 0.35) / 0.65);
  const babyFace = child * 0.9 + (1 - puberty) * 0.1;
  const masc = sx * puberty; // adult masculine face features grow with age
  const o = (extra) => ({ part: hp, bone: hb, ...extra });
  // shapes measured in head heights (positions through F, sizes scaled here)
  const Hell = (cc, r, ax, oo) => ell(cc, r.map((x) => x * h), ax, oo), Hcone = (a1, b1, r1, r2, oo) => cone(a1, b1, r1 * h, r2 * h, oo), Hsph = (cc, r, oo) => sph(cc, r * h, oo);

  // cranium (its front is the forehead), a fuller upper forehead, the back of the head
  const fh = Q('forehead'), fs = Q('foreheadSlope');
  const kid = 1 + 0.06 * child;
  Hell(F(0, 0.12 + 0.05 * child + fh * 0.02, -0.33), [0.335 * cw * kid, (0.4 + fh * 0.02) * kid, 0.44 * kid], A(-8), o({ k: 0.05 * h }));
  Hell(F(0, 0.26 + fh * 0.03, -0.13 - fs * 0.05), [0.25 * cw, 0.18, 0.2], A(-12), o({ k: 0.07 * h }));
  Hell(F(0, 0.02, -0.52), [0.27 * cw, 0.3, 0.22], A(), o({ k: 0.06 * h }));
  // face: the main mass under the eyes, the upper jaw under the nose
  Hell(F(0, -0.17 * fl, -0.08), [0.235 * fw, 0.22 * fl, 0.165], A(), o({ k: 0.07 * h }));
  Hell(F(0, -0.27 * fl, -0.03), [0.15 * fw, 0.1 * fl, 0.125 + 0.008 * babyFace], A(8), o({ k: 0.06 * h }));
  // jaw: from below the ears to the chin
  const jy = -0.33 * fl - 0.02 * Q('jawHeight'), gw = 0.18 * jw * lerp(0.95, 1.07, masc) * lerp(1, 1.1, fatF - 0.85);
  const chinL = Q('chinLength'), chinF = Q('chinForward'), chinW = S('chinWidth');
  const chinY = -0.445 * fl - chinL * 0.035, chinZ = 0.025 + chinF * 0.04;
  const gon = (s) => F(s * gw, jy, -0.15 - 0.02 * jaw), chinSide = (s) => F(s * 0.06 * chinW * lerp(1, 1.2, masc), chinY - 0.005, chinZ - 0.01);
  for (const s of [1, -1]) {
    Hcone(F(s * 0.2 * cw * lerp(1, 0.96, babyFace), -0.12, -0.25), gon(s), 0.05, 0.045 + 0.008 * jaw, o({ k: 0.06 * h }));
    Hcone(gon(s), chinSide(s), 0.045 + 0.01 * jaw, 0.042, o({ bone: hb, bone2: jb, k: 0.06 * h * (1 - 0.25 * jaw) }));
  }
  Hell(F(0, chinY, chinZ), [0.085 * chinW * lerp(1, 1.15, masc), 0.062, 0.052], A(-10), o({ bone: jb, k: 0.05 * h }));
  // soft tissue under the jaw, so the jaw runs into the neck instead of ending in a ledge (less of it on a lean man)
  // (it sits well back from the chin: the angle between the chin and the throat is what makes a face look lean)
  const under = clamp(0.6 - 0.3 * masc + 0.8 * (fatF - 1) + 0.25 * child, 0.15, 1.4);
  Hell(F(0, jy - 0.06 - 0.03 * under, -0.16 + 0.04 * under), [0.14 * jw * (0.6 + 0.4 * under), 0.055 * (0.6 + 0.4 * under), 0.11], A(-22), o({ bone: jb, k: (0.03 + 0.025 * under) * h }));
  // cheekbones, cheeks (fullness), the brow ridge, the temples
  const cbH = Q('cheekboneHeight') * 0.03, cbP = S('cheekbones');
  for (const s of [1, -1]) {
    Hell(F(s * 0.205 * fw, -0.1 + cbH, -0.06), [0.064 * cbP, 0.034, 0.048 * cbP], A(0, s * 30, s * -15), o({ k: 0.055 * h }));
    // children's cheeks are fuller but blend in smoothly, not as separate balls
    const ck = S('cheeks') * fatF * lerp(1, 1.08, babyFace);
    Hell(F(s * 0.125 * fw, -0.2 * fl, -0.02 + 0.015 * (ck - 1)), [0.088 * ck, 0.095 * fl, 0.085 * ck], A(0, s * 20), o({ k: (0.06 + 0.02 * babyFace) * h }));
    if (ck < 0.95) Hell(F(s * 0.19 * fw, -0.22 * fl, 0.09 - (0.95 - ck) * 0.05), [0.06, 0.07, 0.04], A(), o({ op: 'sub', k: 0.04 * h, w: 0 })); // hollow cheeks
    Hell(F(s * 0.12, 0.072, 0.018 + 0.012 * masc + Q('browRidge') * 0.02), [0.1, 0.035 + 0.006 * masc, 0.05], A(0, s * 14, s * -6), o({ k: 0.05 * h })); // brow ridge
    Hell(F(s * 0.33 * cw, 0.08, -0.1), [0.05, 0.08, 0.09], A(), o({ op: 'sub', k: 0.08 * h, w: 0 })); // temple
    // the side of the face: the cheekbone's arch back to the ear and the jaw muscle under it
    Hcone(F(s * 0.225 * fw, -0.085 + cbH, -0.07), F(s * 0.255 * cw, -0.075, -0.24), 0.024 * cbP, 0.02, o({ k: 0.05 * h }));
  }
  // the sides of the face below the cheekbones (jaw muscles), one broad shape so the side stays smooth
  Hell(F(0, -0.19 * fl, -0.17), [0.255 * lerp(fw, jw, 0.5) * lerp(1, 1.06, fatF - 0.85), 0.21 * fl, 0.24], A(), o({ k: 0.07 * h }));
  // ---- eyes: sockets carved in the head; lids are their own parts so the carving leaves them whole
  const eyeR = 0.053 * clamp(S('eyeSize'), 0.6, 1.6) * lerp(1, 1.12, child); // eyeballs barely grow, so children's look bigger
  // the eyes sit a little behind the bridge of the nose and under the brow
  const eyeSp = 0.14 * S('eyeSpacing'), eyeY = Q('eyeHeight') * 0.03, eyeZ = -0.018 - Q('eyeDepth') * 0.02;
  const eyeC = (s) => F(s * eyeSp, eyeY, eyeZ);
  // the eyeball joints go exactly where the sockets are
  { const hp0 = R.pos('head'), ax = R.axes('head'); for (const s of [1, -1]) { const d = sub(eyeC(s), hp0); R.bones[R.idx(s > 0 ? 'eyeL' : 'eyeR')].offset = [dot(ax.u, d), dot(ax.v, d), dot(ax.w, d)]; } R.dirty = true; }
  const tilt = Q('eyeTilt') * 12 + 3;
  const open = clamp(1 + Q('eyeOpen') * 0.45 - Q('squint') * 0.35, 0.15, 1.7);
  // the upper lid rests over the top of the iris and the lower one at its bottom edge
  const thU = (22.5 * open + Q('browsUp') * 3) * Math.PI / 180, thL = (21 * lerp(1, open, 0.6) - Q('squint') * 4) * Math.PI / 180;
  const fold = clamp(p.lidFold / 100, 0, 1);
  for (const s of [1, -1]) {
    const c = eyeC(s);
    ell(c, [eyeR * 1.09 * 1.16 * h, eyeR * 1.09 * h, eyeR * 1.09 * h], A(0, 0, s * tilt * 0.5), o({ op: 'sub', k: 0.012 * h, tag: 2, w: 0 }));
    const bag = 0.45 + 0.6 * old; // the fullness under the eye shows more with age
    ell(add(c, [s * 0.004 * h, -0.075 * h, 0.014 * h]), [0.064 * h, 0.022 * h * bag, 0.024 * h * bag], A(0, 0, s * 8), o({ k: 0.036 * h })); // under the eye
    const lp = part('lid' + (s > 0 ? 'L' : 'R'), 'head', 0.012 * h);
    const rm = (eyeR + 0.009) * h;
    ell(add(c, [0, 0, 0.002 * h]), [rm * 1.17, rm * 1.02, rm], A(0, 0, s * tilt * 0.5), { part: lp, bone: hb, k: 0.004 * h, shell: 0.0058 * h });
    // the opening: two planes through a line across the eye
    const tz = (s * tilt * Math.PI) / 180;
    const up = [-Math.sin(tz) * Math.cos(thU), Math.cos(tz) * Math.cos(thU), -Math.sin(thU)];
    const dn = [Math.sin(tz) * Math.cos(thL), -Math.cos(tz) * Math.cos(thL), -Math.sin(thL)];
    prims_push(ctx, { t: 'wedge', c: add(c, [0, 0, -0.004 * h]), up, down: dn, reach: rm * 1.6, part: lp, bone: hb, op: 'sub', k: 0.0045 * h, w: 0 });
    // upper lid fold: fuller lids cover the crease
    if (fold > 0.05) ell(add(c, [s * 0.004 * h, rm * 0.62 + 0.004 * h, rm * 0.55]), [rm * 0.95, rm * 0.28 * fold, rm * 0.34], A(-20, 0, s * tilt * 0.6), { part: lp, bone: hb, k: 0.012 * h });
    // brow
    ell(add(c, [s * 0.01 * h, (0.088 + Q('browHeight') * 0.025 + Q('browsUp') * 0.02 - Q('browsDown') * 0.012) * h, 0.063 * h]), [0.075 * h, 0.022 * h, 0.03 * h], A(0, s * 12, s * (-6 - Q('browsDown') * 10 + Q('browsUp') * 4)), o({ k: 0.03 * h }));
  }
  // ---- nose
  const nl = S('noseLength'), nw = S('noseWidth'), nbH = Q('noseBridge'), nbW = S('noseBridgeWidth'), tip = S('noseTip'), tipA = Q('noseTipAngle'), proj = Q('noseProjection');
  const nTip = F(0, -0.165 * nl + tipA * 0.018, 0.148 + proj * 0.025 + 0.006 * masc - 0.012 * babyFace);
  Hcone(F(0, 0.03, 0.072 + nbH * 0.012), add(nTip, [0, 0.03 * h, -0.016 * h]), 0.03 * nbW, 0.032 * lerp(nbW, 1, 0.5), o({ k: 0.03 * h }));
  if (p.noseHump > 3) Hell(F(0, -0.06 * nl, 0.115 + nbH * 0.01), [0.026 * nbW, 0.04, 0.022 + 0.01 * (p.noseHump / 100)], A(-20), o({ k: 0.02 * h }));
  Hell(nTip, [0.034 * tip * lerp(1, 1.1, nw - 1 + 1), 0.031 * tip, 0.035 * tip], A(-15 + tipA * 20), o({ k: 0.022 * h }));
  for (const s of [1, -1]) ell(add(nTip, [s * 0.046 * nw * h, -0.028 * h - tipA * 0.008 * h, -0.05 * h]), [0.03 * nw ** 0.8 * h, 0.026 * h, 0.036 * h], A(0, s * 20, s * -10), o({ k: 0.024 * h })); // nostril wings
  cone(add(nTip, [0, -0.02 * h, -0.004 * h]), F(0, -0.216 * nl, 0.106), 0.013 * h, 0.012 * h, o({ k: 0.012 * h })); // between the nostrils
  // nostrils open downward, so from the front only a little of them shows
  for (const s of [1, -1]) ell(add(nTip, [s * 0.025 * nw * h, -0.041 * h - tipA * 0.006 * h, -0.046 * h]), [0.011 * nw * h * (0.85 + Q('nostrils') * 0.3), 0.007 * h, 0.019 * h], A(22, s * 22, 0), o({ op: 'sub', k: 0.006 * h, tag: 2, w: 0 }));
  // ---- mouth: lips in three pieces each, so a smile can lift the corners
  const mw = S('mouthWidth'), ul = S('lipUpper'), ll = S('lipLower'), my = -0.3 * fl + Q('mouthHeight') * 0.03, smile = Q('smile'), mOpen = clamp(p.mouthOpen / 100, 0, 1);
  const cup = S('cupidsBow'), cornerUp = Q('mouthCorners') * 0.012 + smile * 0.028;
  const mz = 0.085 + 0.008 * babyFace - 0.004 * old;
  const lipK = 0.012 * h;
  Hell(F(0, my + 0.03 * ul, mz + 0.012), [0.03 * cup, 0.015 * ul, 0.02], A(-12), o({ k: lipK, tag: 0 }));
  for (const s of [1, -1]) {
    const cy = my + 0.022 * ul + cornerUp * 0.4;
    Hell(F(s * 0.05 * mw, cy, mz + 0.002 - smile * 0.004), [0.044 * mw, 0.013 * ul, 0.018], A(-10, s * 16 + s * smile * 8, s * (-13 + cornerUp * 260)), o({ k: lipK, tag: 0 }));
  }
  const ly = my - 0.029 * ll - mOpen * 0.05;
  Hell(F(0, ly, mz + 0.004 - mOpen * 0.01), [0.05 * mw, 0.019 * ll, 0.022], A(8), o({ bone: jb, k: lipK, tag: 0 }));
  for (const s of [1, -1]) Hell(F(s * 0.058 * mw, ly + 0.008 + cornerUp * 0.4, mz - 0.008 - smile * 0.004), [0.036 * mw, 0.013 * ll, 0.018], A(6, s * 18, s * (8 + cornerUp * 220)), o({ bone: jb, k: lipK, tag: 0 }));
  // the line between the lips (and the inside of the mouth when open)
  for (const s of [1, -1]) Hell(F(s * 0.052 * mw, my + cornerUp * 0.35 - mOpen * 0.022, mz - 0.03), [0.062 * mw, 0.0055 + mOpen * 0.028, 0.07], A(0, s * 10, s * cornerUp * 230), o({ op: 'sub', k: 0.006 * h, tag: 2, w: 0 }));
  for (const s of [1, -1]) Hcone(F(s * 0.013, -0.222 * nl, 0.108), F(s * 0.016, my + 0.04 * ul, mz + 0.016), 0.0065, 0.006, o({ k: 0.012 * h })); // ridges above the lip
  Hsph(F(0, (-0.222 * nl + my + 0.04) / 2, 0.122), 0.007, o({ op: 'sub', k: 0.012 * h, w: 0 }));
  for (const s of [1, -1]) Hsph(F(s * 0.108 * mw, my + cornerUp * 0.8, mz - 0.03), 0.01 + 0.006 * Math.abs(smile), o({ op: 'sub', k: 0.016 * h, w: 0 })); // mouth corners
  if (smile > 0.15) for (const s of [1, -1]) Hell(F(s * 0.14 * fw, -0.16, 0.06), [0.05, 0.035 * smile, 0.03 * smile], A(0, s * 25), o({ k: 0.05 * h })); // cheeks lift in a smile
  // ---- ears
  const es = S('earSize') * lerp(1, 1.06, old), eAng = 14 + Q('earAngle') * 22, ePt = clamp(p.earPoint / 100, 0, 1), eLobe = S('earLobe'), eH = Q('earHeight') * 0.03;
  const ears = {};
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R'; const ep = part('ear' + L, 'head', 0.016 * h);
    const ec = F(s * 0.295 * cw, -0.085 + eH, -0.3);
    // ear space: u forward along the ear, v up along the ear, w out of the ear (the ear leans back a little)
    const ea = (eAng * Math.PI) / 180, lean = (16 * Math.PI) / 180;
    const w = [s * Math.cos(ea), 0, Math.sin(ea)], u0 = [-s * Math.sin(ea), 0, Math.cos(ea)];
    const u = add(mul(u0, Math.cos(lean)), [0, Math.sin(lean), 0]), v = add(mul([0, 1, 0], Math.cos(lean)), mul(u0, -Math.sin(lean)));
    const E = (a, b, c) => add(ec, add(add(mul(u, a * h * es), mul(v, b * h * es)), mul(w, c * h * es)));
    const EA = { u, v, w };
    const eo = (extra) => ({ part: ep, bone: hb, ...extra });
    ell(E(-0.01, 0.0, 0.01), [0.068, 0.125, 0.018].map((x) => x * h * es), EA, eo({ k: 0.012 * h }));
    // the rim around the top and back
    const rim = [[0.045, 0.1], [0.0, 0.135], [-0.05, 0.11], [-0.072, 0.04], [-0.064, -0.04], [-0.038, -0.095]];
    for (let i = 0; i + 1 < rim.length; i++) cone(E(rim[i][0], rim[i][1], 0.022), E(rim[i + 1][0], rim[i + 1][1], 0.022), 0.017 * h * es, 0.017 * h * es, eo({ k: 0.008 * h }));
    cone(E(0.045, 0.1, 0.022), E(0.05, 0.0, 0.01), 0.014 * h * es, 0.012 * h * es, eo({ k: 0.01 * h }));
    ell(E(-0.012, -0.028, 0.036), [0.04, 0.052, 0.03].map((x) => x * h * es), EA, eo({ op: 'sub', k: 0.012 * h, w: 0 })); // the bowl
    ell(E(-0.02, 0.05, 0.03), [0.035, 0.04, 0.012].map((x) => x * h * es), EA, eo({ op: 'sub', k: 0.01 * h, w: 0 }));
    ell(E(-0.004, -0.112, 0.008), [0.04 * eLobe, 0.038 * eLobe, 0.017].map((x) => x * h * es), EA, eo({ k: 0.012 * h })); // lobe
    ell(E(0.058, -0.03, 0.016), [0.018, 0.024, 0.014].map((x) => x * h * es), EA, eo({ k: 0.008 * h })); // the flap in front
    if (ePt > 0.03) cone(E(-0.03, 0.12, 0.018), E(-0.05 - 0.07 * ePt, 0.13 + 0.2 * ePt, 0.0), 0.02 * h * es, 0.004 * h * es, eo({ k: 0.02 * h }));
    ears['ear' + L] = E(0, 0, 0); ears['earN' + L] = w;
  }
  // ---- marks other parts need
  const mouth = F(0, my, mz + 0.01);
  return {
    O, eyeL: eyeC(1), eyeR: eyeC(-1), eyeRadius: eyeR * h, tilt, thU, thL, lidR: (eyeR + 0.009) * h,
    noseTip: nTip, mouth, mouthW: 0.11 * mw * h, mouthCornerL: F(0.105 * mw, my + cornerUp, mz - 0.02), mouthCornerR: F(-0.105 * mw, my + cornerUp, mz - 0.02),
    chin: F(0, chinY, chinZ), browL: add(eyeC(1), [0.01 * h, 0.1 * h, 0.05 * h]), browR: add(eyeC(-1), [-0.01 * h, 0.1 * h, 0.05 * h]),
    cheekL: F(0.16 * fw, -0.16, 0.08), cheekR: F(-0.16 * fw, -0.16, 0.08), forehead: F(0, 0.28, 0.06), crownTop: F(0, 0.5 + 0.08 * child, -0.2),
    headCenter: F(0, 0.1 + 0.05 * child, -0.3), headRadius: 0.42 * h * (1 + 0.06 * child), jawL: gon(1), jawR: gon(-1), mouthOpen: mOpen, smile,
    hairline: hairlineOf(p), ...ears,
  };
}
function prims_push(ctx, pr) { ctx.prims.push(pr); }

/* ============================== Extras ============================== */
function extras(ctx) {
  const { p, h, H, R, cone, ell, sph, part, partIx, B, head } = ctx;
  const O = head.O; const F = (x, y, z) => [O[0] + x * h, O[1] + y * h, O[2] + z * h];
  const hb = B('head');
  // horns
  if (p.horns && p.horns !== 'none') {
    const hl = clamp(p.hornLength / 100, 0.1, 2);
    for (const s of [1, -1]) {
      const hp = part('horn' + (s > 0 ? 'L' : 'R'), 'head', 0.01 * h);
      let pts;
      if (p.horns === 'small') pts = [F(s * 0.14, 0.36, -0.02), F(s * 0.17, 0.44 + 0.1 * hl, -0.04)];
      else if (p.horns === 'ram') pts = [F(s * 0.16, 0.32, -0.1), F(s * 0.3, 0.38, -0.22), F(s * 0.4, 0.24, -0.2), F(s * 0.38, 0.06, -0.06), F(s * 0.3, 0.0, 0.04)];
      else if (p.horns === 'long') pts = [F(s * 0.15, 0.33, -0.06), F(s * 0.26, 0.5 + 0.1 * hl, -0.16), F(s * 0.34, 0.66 + 0.25 * hl, -0.34)];
      else pts = [F(s * 0.15, 0.34, -0.04), F(s * 0.28, 0.46, -0.08), F(s * 0.36 + 0.06 * hl * s, 0.6 + 0.15 * hl, -0.04)]; // curved
      const n = pts.length - 1; const r0 = (p.horns === 'ram' ? 0.07 : 0.05) * h;
      for (let i = 0; i < n; i++) cone(pts[i], pts[i + 1], r0 * (1 - i / (n + 0.6)), r0 * (1 - (i + 1) / (n + 0.6)) + 0.003 * h, { part: hp, bone: hb, k: 0.008 * h, tag: 3 });
    }
  }
  // tusks (from the lower jaw)
  if (p.tusks > 3) {
    const tl = (p.tusks / 100) * 0.12;
    for (const s of [1, -1]) {
      const tp = part('tusk' + (s > 0 ? 'L' : 'R'), 'head', 0.006 * h);
      const base = add(head.mouth, [s * 0.06 * h, -0.02 * h, -0.01 * h]);
      cone(base, add(base, [s * 0.015 * h, tl * h, 0.02 * h]), 0.016 * h, 0.004 * h, { part: tp, bone: B('jaw'), k: 0.004 * h, tag: 1 });
    }
  }
  // tail
  if (p.tail && p.tail !== 'none') {
    const tl = (p.tailLength / 100) * H * 0.6; const tp = part('tail', 'torso', H * 0.02);
    const hips = R.pos('hips'); const base = add(hips, [0, -H * 0.03, -H * 0.06]);
    const n = 6; let prev = base; const pts = [base];
    const r0 = (p.tail === 'thick' ? 0.045 : 0.018) * H;
    for (let i = 1; i <= n; i++) {
      const t = i / n; const pt = add(base, [Math.sin(t * 2.2) * tl * 0.12, -Math.sin(t * Math.PI * 0.8) * tl * 0.35 + t * tl * 0.1, -t * tl * 0.9]);
      cone(prev, pt, r0 * (1 - (i - 1) / (n + 1)), r0 * (1 - i / (n + 1)) + 0.002 * H, { part: tp, bone: B('hips'), k: H * 0.006 });
      pts.push(pt); prev = pt;
    }
    if (p.tail === 'tuft') sph(prev, r0 * 2.2, { part: tp, bone: B('hips'), k: H * 0.01 });
    head.tailPts = pts;
  }
}
