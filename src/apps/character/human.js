// Enterprise Character: the human body plan. Sliders (height, age, gender, weight, muscle, proportions and
// every face feature) become a skeleton and a set of smooth shapes on its bones. Proportions follow ordinary
// anthropometry (head height against body height by age, limb lengths, widths by sex), so the sliders move
// between believable people; the far ends of each slider allow stylized ones.
// The body is shaped arms out (an A pose) so arms and legs never melt into the body; the skeleton's rest
// (all angles zero) is standing with arms down, the same as the poses and walk cycles of Enterprise 3D.
import { Rig, add, sub, mul, lerp3, norm, cross, dot, len, lerp, clamp, smoothstep, table, axesFrom, rotEuler, mulV } from './rigmath.js';
import { torsoShapes, armShapes, legShapes, footShapes, shoeShapes } from './anatomy.js';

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
  // The shoulder joint is the middle of the ball at the top of the upper arm bone, about a tenth of the upper arm
  // below the top of the shoulder (the bony point there is at about 0.818 of the height, and the elbow 0.186 below
  // it). Set at the top of the shoulder, the arm's own thickness lifted the shoulder line about 4 cm too high:
  // a padded, coat-hanger look that showed most with the arms down.
  const armTop = H * table([[2, 0.165], [8, 0.178], [18, 0.186]], age) * armMul, ghDrop = 0.1 * armTop, upperArm = armTop - ghDrop;
  const forearm = H * table([[2, 0.13], [8, 0.14], [18, 0.146]], age) * armMul;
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
    R.add('upperArm' + L, 'shoulder' + L, [s * (shW - 0.03 * H), 0.002 * H - ghDrop, -0.03 * H], [0, 0, s * armOut]);
    R.add('lowerArm' + L, 'upperArm' + L, [0, -upperArm, 0]);
    R.add('hand' + L, 'lowerArm' + L, [0, -forearm, 0], [0, s * 0, 0]);
    // fingers: the hand points down (-y), the palm faces the body, the thumb is in front (+z)
    const fl = handL; const spread = 4;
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
    R.add('toes' + L, 'foot' + L, [0, -ankleY + 0.012 * H, 0.08 * H * S('footSize')]);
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
  // the torso: measured cross-sections from the crotch to the shoulders, with the chest, back and seat on it
  // the bony point at the top of the shoulder (it stays where it is when the joint below it is set lower)
  const acro = (L) => add(R.at('upperArm' + L, [0, W(0.012), 0]), sub(R.at('shoulder' + L, [0, ghDrop, 0]), R.pos('shoulder' + L)));
  const ctx = { p, H, W, R, B, sx, fem, fat, mus, child, old, puberty, fatK, musK, S, Q, hipY, kneeY, ankleY, shoulderY, P0, prims, ell, cone, sph, upperArm, forearm, acro };
  const trunk = torsoShapes(ctx);
  const { chestHW, chestHD, waistHW, waistHD, hipHW, hipHD } = trunk;
  // the slope of the neck into the shoulders (trapezius)
  const acroL = acro('L'), acroR = acro('R');
  const trapK = musK(0.9, 1.25) * fatK(0.95, 1.15);
  // (it starts low on the neck and thin: set high or thick, it fills the neck from behind and the neck looks short,
  // thick and the shoulders hunched)
  cone(add(neckB, [0, W(0.001), -W(0.016)]), add(acroL, [-W(0.03), -W(0.006), -W(0.012)]), W(0.0195) * trapK, W(0.015), { part: P0, bone: B('chest'), bone2: B('shoulderL'), k: W(0.017) });
  cone(add(neckB, [0, W(0.001), -W(0.016)]), add(acroR, [W(0.03), -W(0.006), -W(0.012)]), W(0.0195) * trapK, W(0.015), { part: P0, bone: B('chest'), bone2: B('shoulderR'), k: W(0.017) });

  /* ---- neck and head ---- */
  // (a neck is nearly as wide just under the jaw as at its base: about 10-11 cm across in women, 12-13 cm in men;
  // narrowing toward the head, it read as a stalk under an overhanging jaw)
  const neckW = W(lerp(0.0283, 0.0322, sx)) * S('neckWidth') * fatK(0.95, 1.25) * musK(0.97, 1.12) * lerp(1, 0.94, child);
  part('neck', 'torso', W(0.016));
  const hj = R.pos('head');
  cone(add(neckB, [0, -W(0.01), W(0.002)]), add(hj, [0, -W(0.004), -W(0.006)]), neckW * 1.08, neckW * 0.98, { part: partIx.neck, bone: B('neck'), bone2: B('head'), k: W(0.01) });
  // the muscles from behind the ears (their rounded ends tucked behind the ear lobes) to the top of the breastbone
  for (const s of [1, -1]) cone(R.at('head', [s * 0.2 * h, -0.025 * h, -0.085 * h]), R.at('chest', [s * W(0.012), shoulderY - chestY - W(0.005), chestHD * 0.6]), W(0.0065) * musK(0.85, 1.2) * (1 - 0.4 * child), W(0.0065) * (1 - 0.4 * child), { part: partIx.neck, bone: B('neck'), k: W(0.012), w: 0.6 });
  if (sx > 0.55 && puberty > 0.5) ell(add(lerp3(neckB, hj, 0.42), [0, 0, neckW * 0.82]), [W(0.009), W(0.012), W(0.008)], null, { part: partIx.neck, bone: B('neck'), k: W(0.012) });

  const head = buildHead({ p, h, H, R, sx, fem, age, puberty, old, child, fat, musK, cone, ell, sph, box, prims, part, partIx, B, S, Q, chains: 0 });

  /* ---- arms and hands ---- */
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const ap = part('arm' + L, 'torso', W(0.018));
    const wr = R.pos('hand' + L);
    armShapes(ctx, s, L, ap);
    // hand: palm, the heel of the thumb, fingers
    const hp = part('hand' + L, 'arm' + L, W(0.012));
    const HA = R.axes('hand' + L), fl = handL, hthick = fl * 0.13 * lerp(1, 1.1, fat);
    box(R.at('hand' + L, [s * fl * 0.0, -fl * 0.25, -fl * 0.01]), [hthick * 0.5, fl * 0.19, fl * 0.2], HA, fl * 0.06, { part: hp, bone: B('hand' + L), k: fl * 0.05 });
    ell(R.at('hand' + L, [-s * fl * 0.06, -fl * 0.22, fl * 0.12]), [fl * 0.07, fl * 0.14, fl * 0.07], HA, { part: hp, bone: B('hand' + L), k: fl * 0.06 });
    ell(R.at('hand' + L, [-s * fl * 0.04, -fl * 0.3, -fl * 0.13]), [fl * 0.055, fl * 0.12, fl * 0.06], HA, { part: hp, bone: B('hand' + L), k: fl * 0.05 });
    // finger widths as a share of the hand's length (an adult's index finger is about 1.8 cm across)
    for (const [fname, , lens, rad] of [['thumb', 0, [0.22, 0.18, 0.15], 0.104], ['index', 0, [0.24, 0.15, 0.115], 0.09], ['middle', 0, [0.26, 0.17, 0.12], 0.092], ['ring', 0, [0.24, 0.16, 0.115], 0.086], ['pinky', 0, [0.19, 0.12, 0.105], 0.075]]) {
      const fp = part(fname + L, 'hand' + L, fl * (fname === 'thumb' ? 0.07 : 0.05));
      const r0 = fl * rad * 0.5 * lerp(1, 1.12, fat) * lerp(1, 0.92, fem);
      const j1 = R.pos(fname + '1' + L), j2 = R.pos(fname + '2' + L), j3 = R.pos(fname + '3' + L), tip = R.at(fname + '3' + L, [0, -lens[2] * fl + r0 * 0.75, 0]);
      const isT = fname === 'thumb';
      if (isT) ell(lerp3(j1, j2, 0.45), [r0 * 1.55, len(sub(j2, j1)) * 0.6, r0 * 1.35], R.axes(fname + '1' + L), { part: fp, bone: B(fname + '1' + L), k: fl * 0.05 });
      else cone(R.at('hand' + L, [0, -fl * 0.36, (j1[2] - wr[2]) * 0 + dot(sub(j1, wr), HA.w)]), j1, r0 * 1.15, r0 * 1.1, { part: fp, bone: B('hand' + L), k: fl * 0.04, w: 0.5 });
      // The segments meet with the same width at each joint and join without blending: blended, two tubes that
      // run together swell into a ring there, and the finger looks like a string of beads.
      cone(j1, j2, r0 * 1.06, r0 * 0.96, { part: fp, bone: B(fname + '1' + L), k: 0 });
      cone(j2, j3, r0 * 0.96, r0 * 0.88, { part: fp, bone: B(fname + '2' + L), k: 0 });
      cone(j3, tip, r0 * 0.88, r0 * 0.76, { part: fp, bone: B(fname + '3' + L), k: 0 });
      // the middle joint a touch fuller on the back of the finger, and the nail
      prims.push({ t: 'bump', c: add(j2, mul(R.axes(fname + '2' + L).u, s * r0 * 0.7)), r: [r0 * 0.7, r0 * 0.9, r0 * 0.8], axes: R.axes(fname + '2' + L), h: r0 * 0.06, part: fp, bone: B(fname + '2' + L) });
      const FA = R.axes(fname + '3' + L), nailN = isT ? norm(add(mul(FA.u, s), mul(FA.w, 0.35))) : mul(FA.u, s); // back of the finger
      ell(add(R.at(fname + '3' + L, [0, -lens[2] * fl * 0.6, 0]), mul(nailN, r0 * 0.52)), [r0 * 0.7, lens[2] * fl * 0.34, r0 * 0.3], axesFrom(nailN, FA.v), { part: fp, bone: B(fname + '3' + L), k: fl * 0.006, tag: 1, w: 0.2 });
    }
  }

  /* ---- legs and feet ---- */
  const legFat = fatK(0.88, 1.4);
  const shoes = p.shoes && p.shoes !== 'barefoot';
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const lp = part('leg' + L, 'torso', W(0.018));
    const an = R.pos('foot' + L);
    legShapes(ctx, s, L, lp);
    // (a shoe meets the leg at its collar, a fairly crisp edge; a bare foot runs into the ankle)
    const fp = part('foot' + L, 'leg' + L, shoes ? W(0.003) : W(0.014));
    const fs = S('footSize'), toesP = R.pos('toes' + L);
    if (shoes) {
      shoeShapes(ctx, s, L, fp, fs, p.shoes);
      // a boot's shaft up the shin
      if (p.shoes === 'boots') cone([an[0], W(0.04), an[2] - W(0.004)], add(an, [0, W(0.11), -W(0.006)]), W(0.042) * fs ** 0.3, W(0.04) * lerp(legFat, 1, 0.4), { part: fp, bone: B('foot' + L), bone2: B('lowerLeg' + L), k: W(0.012), tag: 3 });
    } else {
      footShapes(ctx, s, L, fp, fs);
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
  // Detail: the body's cells are about 1/178 of the height (1 cm for an adult); the head 2 times, the hands 4 times
  // finer, the mouth, nose and ears 8 times, the eyes 16 times (the lids are thin).
  const cell = H / 178;
  const regions = [
    { c: R.at('head', [0, 0.25 * h, 0.05 * h]), r: 0.75 * h, size: cell / 2 },
    { c: head.eyeL, r: 0.068 * h, size: cell / 16 }, { c: head.eyeR, r: 0.068 * h, size: cell / 16 },
    { c: head.mouth, r: 0.14 * h, size: cell / 8 }, { c: head.noseTip, r: 0.12 * h, size: cell / 8 },
    { c: head.earL, r: 0.16 * h, size: cell / 8 }, { c: head.earR, r: 0.16 * h, size: cell / 8 },
  ];
  for (const L of ['L', 'R']) {
    // the hands 4 times finer: the fingers lie close together, and coarser cells run the gaps between them shut
    regions.push({ c: R.at('hand' + L, [0, -handL * 0.5, 0]), r: handL * 0.62, size: cell / 4 });
    // feet are finer (toes; a shoe's sole edge and collar)
    regions.push({ c: add(R.pos('foot' + L), [0, -W(0.02), W(shoes ? 0.04 : 0.05)]), r: W(shoes ? 0.11 : 0.1), size: cell / 2 });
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
    wristL: R.pos('handL'), wristR: R.pos('handR'), elbowL: R.pos('lowerArmL'), elbowR: R.pos('lowerArmR'), ankleL: R.pos('footL'), ankleR: R.pos('footR'), kneeL: R.pos('lowerLegL'), kneeR: R.pos('lowerLegR'), hipL: R.pos('upperLegL'), hipR: R.pos('upperLegR'),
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
  faceLength: [0.03, -0.045, -0.13], faceWidth: [0.01, -0.01, 0.02], headWidth: [0, 0, 0.04], jawWidth: [0.03, -0.06, -0.14],
  chinWidth: [0.1, -0.16, -0.12], cheekbones: [-0.05, 0.06, 0], cheeks: [-0.04, 0.08, 0.1], noseLength: [0.07, -0.08, -0.22],
  noseWidth: [0.03, -0.04, -0.12], noseBridgeWidth: [0.06, -0.1, -0.08], noseTip: [0.06, -0.08, -0.15], mouthWidth: [0.02, -0.04, -0.15],
  lipUpper: [-0.15, 0.12, -0.05], lipLower: [-0.12, 0.12, 0], cupidsBow: [0, 0.1, 0], eyeSize: [-0.03, 0.07, 0], earSize: [0.06, -0.04, 0],
  eyeSpacing: [0, 0, 0.03],
};
const FACE_Q = {
  browRidge: [0.75, -0.55, -0.8], foreheadSlope: [0.5, -0.4, -0.8], forehead: [0, 0.1, 0.45], jawShape: [0.5, -0.4, -0.5], jawHeight: [0.2, -0.4, 0],
  chinLength: [0.15, -0.3, -0.5], chinForward: [0.25, 0, -0.3], noseBridge: [0.3, -0.2, -0.9], noseTipAngle: [-0.1, 0.25, 0.6],
  noseProjection: [0.2, -0.1, -0.7], browHeight: [-0.35, 0.35, 0], browArch: [-0.35, 0.55, 0], eyeOpen: [0, 0.28, 0.15], cheekboneHeight: [0, 0.2, 0],
};
function buildHead(ctx) {
  const { p, h, R, sx, fem, puberty, old, child, fat, musK, cone, ell, sph, part, partIx, B, S: S0, Q: Q0 } = ctx;
  const g = (sx - 0.5) * 2 * puberty, fm = Math.max(0, g), ff = Math.max(0, -g);
  const base = (t) => t[0] * fm + t[1] * ff + t[2] * child;
  const S = (k) => S0(k) * (FACE_S[k] ? 1 + base(FACE_S[k]) : 1), Q = (k) => Q0(k) + (FACE_Q[k] ? base(FACE_Q[k]) : 0);
  // (a tighter blend into the neck keeps the line of the jaw: a wide one fills the corner under it, and the neck
  // then runs straight up into the face)
  const hp = part('head', 'neck', 0.038 * h);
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
  Hell(F(0, 0.12 + 0.05 * child + fh * 0.02, -0.337), [0.335 * cw * kid, (0.4 + fh * 0.02) * kid, 0.425 * kid], A(-8), o({ k: 0.05 * h }));
  Hell(F(0, 0.26 + fh * 0.03, -0.13 - fs * 0.05), [0.25 * cw, 0.18, 0.2], A(-12), o({ k: 0.07 * h }));
  Hell(F(0, 0.02, -0.52), [0.27 * cw, 0.3, 0.22], A(), o({ k: 0.06 * h }));
  // face: the main mass under the eyes, the upper jaw under the nose
  Hell(F(0, -0.17 * fl, -0.08), [0.245 * fw, 0.22 * fl, 0.165], A(), o({ k: 0.07 * h }));
  Hell(F(0, -0.27 * fl, 0.0), [0.15 * fw, 0.1 * fl, 0.125 + 0.008 * babyFace], A(8), o({ k: 0.06 * h }));
  // jaw: its angle sits under the ear, a little in front of it; its lower edge runs forward and down to the chin.
  // The floor under the mouth fills the curve between the two sides, so from the side the underside of the jaw runs
  // back from the chin to the throat in one line, and from below the jaw is a U, not a chin hanging on its own.
  // (measured against adult averages: mouth to chin is about 0.2 of the head's height, a little more in men)
  const jy = -0.36 * fl - 0.025 * Q('jawHeight');
  // (measured on the skin, not the bone: muscle and skin add about a centimetre a side over the jaw's angle; women's
  // jaws are only a little narrower than men's for the size of the head)
  const gw = 0.198 * jw * lerp(0.99, 1.03, masc) * lerp(1, 1.12, fatF - 0.85);
  const chinL = Q('chinLength'), chinF = Q('chinForward'), chinW = S('chinWidth');
  const chinY = -0.445 * fl - chinL * 0.035, chinZ = 0.07 + chinF * 0.04 - 0.012 * babyFace;
  const gz = -0.245 - 0.015 * jaw;
  const gon = (s) => F(s * gw, jy, gz);
  const chinSide = (s) => F(s * 0.075 * chinW * lerp(1, 1.15, masc), chinY - 0.012, chinZ - 0.022);
  for (const s of [1, -1]) {
    // the back edge of the jaw, from under the cheekbone's arch in front of the ear down to the angle
    Hcone(F(s * 0.225 * cw * lerp(1, 0.96, babyFace), -0.13, -0.265), gon(s), 0.044, 0.04 + 0.006 * jaw, o({ k: 0.06 * h }));
    // the lower edge of the jaw
    Hcone(gon(s), chinSide(s), 0.04 + 0.008 * jaw, 0.036, o({ bone: hb, bone2: jb, k: 0.05 * h * (1 - 0.25 * jaw) }));
  }
  // the mouth's broad rounded front, over the teeth from under the nose down to the chin (the lips sit on it),
  // so the mouth, the chin and the cheeks run into each other instead of standing out as separate blocks
  // (it ends at the chin: reaching lower, it set the chin's lowest point and made the lower face too long)
  const mfTop = -0.15 * fl, mfBot = chinY - 0.045;
  Hell(F(0, (mfTop + mfBot) / 2, 0.0), [0.2 * lerp(fw, jw, 0.3), (mfTop - mfBot) / 2, 0.106], A(-4), o({ bone: jb, k: 0.05 * h }));
  // the chin: a soft pad on the front of the jaw
  Hell(F(0, chinY, chinZ), [0.085 * chinW * lerp(1, 1.12, masc), 0.052, 0.045], A(-12), o({ bone: jb, k: 0.05 * h }));
  // under the ear, behind the jaw's back edge, soft tissue (the parotid gland) fills the corner between the jaw and the
  // neck, so the jaw's angle reads as a soft corner, not a hook with a slot behind it
  for (const s of [1, -1]) Hell(F(s * (gw - 0.01), jy + 0.01, gz - 0.065), [0.04, 0.06, 0.06], A(-10), o({ k: 0.05 * h }));
  // between the two sides of the jaw, under its lower edge, the glands and the floor of the mouth fill the space
  // back to the neck: without them a slot runs under each side of the jaw
  Hell(F(0, jy - 0.06, lerp(chinZ, gz, 0.62)), [gw * 0.85, 0.05, (chinZ - gz) * 0.5], A(-18), o({ bone: jb, k: 0.05 * h }));
  // the floor under the mouth: fuller with weight and in children, tight to the jaw on a lean man
  const under = clamp(0.6 - 0.3 * masc + 0.8 * (fatF - 1) + 0.25 * child, 0.15, 1.4);
  Hell(F(0, chinY - 0.024 - 0.01 * under, lerp(chinZ, gz, 0.58)), [lerp(0.075 * chinW, gw, 0.62), 0.032 + 0.014 * under, (chinZ - gz) * 0.58], A(-18), o({ bone: jb, k: (0.04 + 0.02 * under) * h }));
  // cheekbones, cheeks (fullness), the brow ridge, the temples
  const cbH = Q('cheekboneHeight') * 0.03, cbP = S('cheekbones');
  for (const s of [1, -1]) {
    prims_push(ctx, { t: 'bump', c: F(s * 0.2 * fw, -0.1 + cbH, 0.0), r: [0.09 * h, 0.06 * h, 0.08 * h], axes: A(0, s * 35, s * -15), h: 0.008 * h * cbP, part: hp, bone: hb });
    // children's cheeks are fuller but blend in smoothly, not as separate balls
    const ck = S('cheeks') * fatF * lerp(1, 1.08, babyFace);
    Hell(F(s * 0.125 * fw, -0.2 * fl, -0.02 + 0.015 * (ck - 1)), [0.088 * ck, 0.095 * fl, 0.085 * ck], A(0, s * 20), o({ k: (0.06 + 0.02 * babyFace) * h }));
    if (ck < 0.95) Hell(F(s * 0.19 * fw, -0.22 * fl, 0.09 - (0.95 - ck) * 0.05), [0.06, 0.07, 0.04], A(), o({ op: 'sub', k: 0.04 * h, w: 0 })); // hollow cheeks
    Hell(F(s * 0.12, 0.072, 0.018 + 0.012 * masc + Q('browRidge') * 0.02), [0.1, 0.035 + 0.006 * masc, 0.05], A(0, s * 14, s * -6), o({ k: 0.05 * h })); // brow ridge
    Hell(F(s * 0.33 * cw, 0.08, -0.1), [0.05, 0.08, 0.09], A(), o({ op: 'sub', k: 0.08 * h, w: 0 })); // temple
    // the side of the face: the cheekbone's arch back to the ear and the jaw muscle under it
    Hcone(F(s * 0.242 * fw, -0.085 + cbH, -0.07), F(s * 0.276 * cw, -0.075, -0.24), 0.022 * cbP, 0.02, o({ k: 0.075 * h }));
  }
  // the sides of the face below the cheekbones (jaw muscles), one broad shape so the side stays smooth
  Hell(F(0, -0.2 * fl, -0.17), [0.278 * lerp(fw, jw, 0.5) * lerp(1, 1.06, fatF - 0.85), 0.235 * fl, 0.24], A(), o({ k: 0.07 * h }));
  // the chewing muscle over the jaw's back edge, from under the cheekbone's arch to the angle: it gives the lower face
  // its width (broader in men and the muscular)
  const mass = lerp(0.85, 1.12, masc) * musK(0.92, 1.12);
  for (const s of [1, -1]) Hcone(F(s * 0.232 * fw, -0.13, -0.17), F(s * (gw + 0.012), jy + 0.025, gz + 0.025), 0.03 * mass, 0.036 * mass, o({ bone: hb, bone2: jb, k: 0.06 * h }));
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
    // the socket: just room for the eyeball, carved with a tight edge so the lids grow out of the skin around it
    // (a soft-edged socket leaves a groove around the lids, and they look like rings set into the face)
    ell(c, [eyeR * 1.06 * 1.14 * h, eyeR * 1.06 * h, eyeR * 1.06 * h], A(0, 0, s * tilt * 0.5), o({ op: 'sub', k: 0.005 * h, tag: 2, w: 0 }));
    // the inner corner: the side of the nose and the cheek stop short of the eye there, so the eye opens across its
    // whole width (otherwise the nose side covers the inner part of the eyeball and the eyes look turned in)
    prims_push(ctx, { t: 'bump', c: add(c, [-s * 0.05 * h, 0, 0.055 * h]), r: [0.04 * h, 0.034 * h, 0.05 * h], axes: A(0, s * -20, 0), h: -0.03 * h, part: hp, bone: hb });
    // the soft fullness under the eye, more with age (a swelling of the skin, so it leaves no crease)
    const bag = 0.35 + 0.8 * old;
    prims_push(ctx, { t: 'bump', c: add(c, [s * 0.006 * h, -0.068 * h, 0.03 * h]), r: [0.075 * h, 0.04 * h, 0.05 * h], axes: A(0, 0, s * 8), h: 0.005 * h * bag, part: hp, bone: hb });
    const lp = part('lid' + (s > 0 ? 'L' : 'R'), 'head', 0.016 * h);
    const rm = (eyeR + 0.009) * h;
    ell(add(c, [0, 0, 0.002 * h]), [rm * 1.17, rm * 1.02, rm], A(0, 0, s * tilt * 0.5), { part: lp, bone: hb, k: 0.004 * h, shell: 0.007 * h });
    // the opening: two planes through a line across the eye
    const tz = (s * tilt * Math.PI) / 180;
    const up = [-Math.sin(tz) * Math.cos(thU), Math.cos(tz) * Math.cos(thU), -Math.sin(thU)];
    const dn = [Math.sin(tz) * Math.cos(thL), -Math.cos(tz) * Math.cos(thL), -Math.sin(thL)];
    prims_push(ctx, { t: 'wedge', c: add(c, [0, 0, -0.004 * h]), up, down: dn, reach: rm * 1.6, part: lp, bone: hb, op: 'sub', k: 0.006 * h, w: 0 });
    // upper lid fold: fuller lids cover the crease (a soft swelling over the top of the lid)
    if (fold > 0.05) prims_push(ctx, { t: 'bump', c: add(c, [s * 0.004 * h, rm * 0.7, rm * 0.62]), r: [rm * 1.05, rm * 0.42, rm * 0.5], axes: A(-20, 0, s * tilt * 0.6), h: 0.004 * h * fold, part: lp, bone: hb });
    // brow: the soft fullness under the eyebrow, most toward the outer end
    const browY = (0.088 + Q('browHeight') * 0.025 + Q('browsUp') * 0.02 - Q('browsDown') * 0.012) * h;
    prims_push(ctx, { t: 'bump', c: add(c, [s * 0.014 * h, browY, 0.052 * h]), r: [0.085 * h, 0.04 * h, 0.05 * h], axes: A(0, s * 12, s * (-6 - Q('browsDown') * 10 + Q('browsUp') * 4)), h: (0.007 + 0.0025 * masc) * h, part: hp, bone: hb });
  }
  // ---- nose
  const nl = S('noseLength'), nw = S('noseWidth'), nbH = Q('noseBridge'), nbW = S('noseBridgeWidth'), tip = S('noseTip'), tipA = Q('noseTipAngle'), proj = Q('noseProjection');
  // (the tip stands about 1.2-1.5 cm in front of the upper lip, a little less in women; further out and hanging
  // lower, it read as a beak in profile)
  const nTip = F(0, -0.158 * nl + tipA * 0.018, 0.152 + proj * 0.025 + 0.006 * masc - 0.012 * babyFace);
  Hcone(F(0, 0.012, 0.05 + nbH * 0.012), add(nTip, [0, 0.03 * h, -0.016 * h]), 0.026 * nbW, 0.032 * lerp(nbW, 1, 0.5), o({ k: 0.03 * h }));
  if (p.noseHump > 3) Hell(F(0, -0.06 * nl, 0.115 + nbH * 0.01), [0.026 * nbW, 0.04, 0.022 + 0.01 * (p.noseHump / 100)], A(-20), o({ k: 0.02 * h }));
  // the tip, and the nostril wings running into it and into the cheeks (blended wide, so the bottom of the nose
  // reads as one form, not a ball with a ball on each side)
  Hell(add(nTip, [0, 0.003 * h, 0]), [0.031 * tip * lerp(1, 1.1, nw - 1 + 1), 0.028 * tip, 0.033 * tip], A(-20 + tipA * 20), o({ k: 0.028 * h }));
  // nostril wings: long and flat, running from where they meet the cheek forward and in to the tip (across them the
  // nose is about as wide as the gap between the eyes: about 3.1 cm in women, 3.5 cm in men)
  for (const s of [1, -1]) ell(add(nTip, [s * 0.05 * nw * h, -0.031 * h - tipA * 0.008 * h, -0.058 * h]), [0.022 * nw ** 0.8 * h, 0.021 * h, 0.04 * h], A(4, s * -30, s * -8), o({ k: 0.024 * h }));
  cone(add(nTip, [0, -0.024 * h, -0.01 * h]), F(0, -0.205 * nl, 0.118), 0.011 * h, 0.012 * h, o({ k: 0.016 * h })); // between the nostrils
  // nostrils open downward, so from the front only a little of them shows
  for (const s of [1, -1]) ell(add(nTip, [s * 0.026 * nw * h, -0.041 * h - tipA * 0.006 * h, -0.052 * h]), [0.0105 * nw * h * (0.85 + Q('nostrils') * 0.3), 0.0058 * h, 0.019 * h], A(30, s * 18, 0), o({ op: 'sub', k: 0.005 * h, tag: 2, w: 0 }));
  // ---- mouth: lips in three pieces each, so a smile can lift the corners
  const mw = S('mouthWidth'), ul = S('lipUpper'), ll = S('lipLower'), my = -0.3 * fl + Q('mouthHeight') * 0.03, smile = Q('smile'), mOpen = clamp(p.mouthOpen / 100, 0, 1);
  const cup = S('cupidsBow'), cornerUp = Q('mouthCorners') * 0.012 + smile * 0.028;
  const mz = 0.112 + 0.006 * babyFace - 0.006 * old;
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
  // (it ends where the lips do: run on past them, it read as a cut drawn across the face)
  for (const s of [1, -1]) Hell(F(s * 0.03 * mw, my + cornerUp * 0.35 - mOpen * 0.022, mz - 0.03), [0.062 * mw, 0.0038 + mOpen * 0.03, 0.07], A(0, s * 10, s * cornerUp * 230), o({ op: 'sub', k: 0.005 * h, tag: 2, w: 0 }));
  // the groove from the nose to the lip and the soft ridges beside it
  const phTop = F(0, -0.214 * nl, 0.124), phBot = F(0, my + 0.04 * ul, mz + 0.02), phAx = axesFrom([0, 0, 1], norm(sub(phTop, phBot))), phL = len(sub(phTop, phBot));
  for (const s of [1, -1]) prims_push(ctx, { t: 'bump', c: add(lerp3(phTop, phBot, 0.5), [s * 0.016 * h, 0, 0]), r: [0.009 * h, phL * 0.62, 0.018 * h], axes: phAx, h: 0.0022 * h, part: hp, bone: hb });
  prims_push(ctx, { t: 'bump', c: lerp3(phTop, phBot, 0.5), r: [0.008 * h, phL * 0.55, 0.018 * h], axes: phAx, h: -0.002 * h, part: hp, bone: hb });
  for (const s of [1, -1]) Hsph(F(s * 0.1 * mw, my + cornerUp * 0.8, mz - 0.03), 0.01 + 0.006 * Math.abs(smile), o({ op: 'sub', k: 0.016 * h, w: 0 })); // mouth corners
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
    // a smooth tube along a curve through ear-space points [u, v, w, radius] (sampled from a Catmull-Rom curve)
    const tube = (pts, steps, extra) => {
      const at = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
      let prev = pts[0]; const chain = ++ctx.chains;
      for (let i = 0; i + 1 < pts.length; i++) for (let j = 1; j <= steps; j++) {
        const t = j / steps, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
        const q = [0, 1, 2, 3].map((k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t * t * t));
        cone(E(prev[0], prev[1], prev[2]), E(q[0], q[1], q[2]), prev[3] * h * es, q[3] * h * es, eo({ ...extra, chain }));
        prev = q;
      }
    };
    // the rolled rim: it rises out of the bowl in front, runs over the top and down the back to the lobe
    tube([[0.012, 0.012, 0.01, 0.008], [0.036, 0.05, 0.013, 0.011], [0.04, 0.092, 0.015, 0.012], [0.02, 0.124, 0.016, 0.0135], [-0.01, 0.134, 0.016, 0.014],
      [-0.042, 0.118, 0.016, 0.014], [-0.064, 0.082, 0.016, 0.014], [-0.073, 0.035, 0.016, 0.0135], [-0.07, -0.015, 0.015, 0.0125], [-0.058, -0.06, 0.013, 0.011], [-0.04, -0.09, 0.01, 0.009], [-0.026, -0.104, 0.007, 0.006]], 3, { k: 0 });
    // the ear's thin body (after the rim, so it blends into the whole rim at once)
    ell(E(-0.012, 0.005, 0.004), [0.064, 0.122, 0.012].map((x) => x * h * es), EA, eo({ k: 0.006 * h }));
    // the inner ridge that runs inside the rim and forks at the top
    tube([[-0.03, -0.068, 0.012, 0.009], [-0.045, -0.035, 0.014, 0.01], [-0.047, 0.01, 0.015, 0.01], [-0.036, 0.055, 0.015, 0.009], [-0.012, 0.09, 0.014, 0.008], [0.012, 0.108, 0.012, 0.007]], 2, { k: 0.008 * h });
    tube([[-0.036, 0.055, 0.015, 0.008], [-0.008, 0.062, 0.014, 0.008], [0.022, 0.056, 0.012, 0.007]], 2, { k: 0.008 * h });
    // the bowl in front of the ridge leading into the ear, the hollow above it, and the small one between the forks
    ell(E(-0.006, -0.026, 0.03), [0.034, 0.042, 0.03].map((x) => x * h * es), EA, eo({ op: 'sub', k: 0.01 * h, w: 0 }));
    ell(E(-0.012, 0.026, 0.026), [0.028, 0.02, 0.016].map((x) => x * h * es), EA, eo({ op: 'sub', k: 0.008 * h, w: 0 }));
    ell(E(0.004, 0.084, 0.024), [0.018, 0.013, 0.01].map((x) => x * h * es), EA, eo({ op: 'sub', k: 0.006 * h, w: 0 }));
    // the lobe, the flap in front of the opening and the small bump behind it
    ell(E(-0.014, -0.11, 0.004), [0.034 * eLobe, 0.034 * eLobe, 0.01].map((x) => x * h * es), EA, eo({ k: 0.016 * h }));
    ell(E(0.036, -0.028, 0.012), [0.011, 0.017, 0.009].map((x) => x * h * es), EA, eo({ k: 0.012 * h }));
    ell(E(-0.028, -0.07, 0.016), [0.014, 0.011, 0.008].map((x) => x * h * es), EA, eo({ k: 0.01 * h }));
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
