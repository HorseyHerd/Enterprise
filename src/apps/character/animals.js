// Enterprise Character: four-legged animals (dogs, cats, horses, cattle, deer, bears and more) from sliders.
// They are made of the same smooth shapes as people: a torso swept along the spine from cross-sections, a neck
// swept the same way, a head swept from the back of the skull to the nose with its lower jaw on its own bone,
// legs that leave the body at the elbow and the stifle and end in paws or hooves, ears, eyes and a tail. Every
// species is this one body plan with different settings, so any animal can be pushed toward another.
// Body sizes are worked out in shoulder heights (the height at the withers, the way animals are measured) and
// head sizes in skull lengths, then scaled to metres. Pure math, no DOM: the mesh worker runs it.
import { Rig, add, sub, mul, norm, cross, dot, lerp, lerp3, clamp, smoothstep, len, axesOf } from './rigmath.js';

export const ANIMAL_SLOTS = ['nose', 'keratin', 'inner', 'earskin']; // material slots 0..3 for the painter
const D2R = Math.PI / 180;

/** Axes for a shape: w along `fwd`, v as close to `up` as allows, u across. */
function AX(fwd, up = [0, 1, 0]) {
  const w = norm(fwd); let u = cross(up, w); if (len(u) < 1e-6) u = cross([1, 0, 0], w); u = norm(u); const v = cross(w, u);
  return { u, v, w };
}
/** A profile's columns at z (rows of [z, a, b, ...], straight lines between rows). */
function rowAt(rows, z) {
  if (z <= rows[0][0]) return rows[0].slice(1);
  for (let i = 1; i < rows.length; i++) if (z <= rows[i][0]) { const a = rows[i - 1], b = rows[i], t = (z - a[0]) / (b[0] - a[0] || 1); return a.slice(1).map((v, k) => v + (b[k + 1] - v) * t); }
  return rows[rows.length - 1].slice(1);
}

export function buildAnimal(p) {
  const S = (k) => clamp((p[k] ?? 100) / 100, 0.05, 4); // a percent slider as a factor
  const Q = (k) => clamp((p[k] ?? 0) / 100, -1.5, 1.5); // a -100..100 slider as -1..1
  const P01 = (k) => clamp((p[k] ?? 0) / 100, 0, 1); // a 0..100 slider as 0..1
  const age = P01('age');
  const baby = 1 - smoothstep(0.04, 0.36, age);
  const fat = P01('weight'), mus = P01('muscle') * (1 - 0.6 * baby);
  const fatK = (thin, heavy) => (fat < 0.35 ? lerp(thin, 1, fat / 0.35) : lerp(1, heavy, (fat - 0.35) / 0.65));
  const musK = (lo, hi) => (mus < 0.45 ? lerp(lo, 1, mus / 0.45) : lerp(1, hi, (mus - 0.45) / 0.55));
  const hoof = p.feet === 'hooves' || p.feet === 'cloven', cloven = p.feet === 'cloven', big = p.feet === 'bigpaws';
  const Hs = clamp(p.height ?? 55, 5, 400) / 100;
  const U = (x) => x * Hs; // shoulder heights to metres
  const V = (x, y, z) => [U(x), U(y), U(z)];

  /* ---------- body proportions (shoulder heights) ---------- */
  const legF = clamp(0.5 * S('legLength') ** 0.9 * lerp(1, 0.88, baby), 0.15, 0.8); // the elbows' height
  const sternumY = clamp(legF - 0.02 - (S('chest') - 1) * 0.35 * (1 - legF), 0.06, legF + 0.1);
  const chestD = 1 - sternumY;
  const BL = 1.12 * S('length') * lerp(1, 0.84, baby); // the point of the shoulder to the point of the buttock
  const zF = BL / 2, zB = -BL / 2;
  const chestHW = 0.4 * chestD * S('chestWidth') * fatK(0.9, 1.3) * musK(0.95, 1.1) * lerp(1, 1.12, baby);
  const hipHW = chestHW * lerp(0.82, 0.98, fat) * (hoof ? 1.04 : 0.94) * musK(0.97, 1.06);
  const hindK = 1 + 0.22 * Q('hindLegs');
  const croupY = clamp(1 - 0.1 * Q('back') + (hindK - 1) * legF * 0.9, 0.55, 1.45);
  const loinTop = lerp(croupY, 1, 0.5) - 0.015;
  const tuckD = chestD * lerp(0.44, 1.02, (Q('belly') + 1) / 2) * fatK(0.92, 1.2);
  const tuckY = loinTop - tuckD;
  const hipJY = lerp(tuckY, croupY, 0.32), hipJZ = zB + 0.15;
  const shJY = lerp(sternumY, 1, 0.38), shJZ = zF - 0.03;
  const waistHW = chestHW * 0.76 * fatK(0.86, 1.32), ribHW = chestHW * 0.97;
  const hump = P01('hump');
  // the legs' joints: the elbow at the bottom of the chest, the stifle forward in the flank, the hock behind
  const elbowY = legF, elbowZ = shJZ - 0.14 * Math.sqrt(chestD / 0.5);
  const carpY = elbowY * (hoof ? 0.46 : 0.33), carpZ = elbowZ + 0.012;
  const pawK = S('pawSize') * lerp(1, 1.28, baby) * (big ? 1.45 : 1);
  const pawJY = hoof ? 0.13 * Math.sqrt(legF / 0.58) : 0.04 * pawK, pawJZ = carpZ + (hoof ? 0.012 : 0.035 * pawK);
  const stifleY = hipJY * 0.6, stifleZ = hipJZ + 0.13 * hindK;
  const hockY = (hoof ? 0.33 : 0.25) * hindK * Math.pow(legF / 0.5, 0.8), hockZ = hipJZ - 0.08 * hindK;
  const hPawJY = pawJY, hPawJZ = hockZ + (hoof ? 0.015 : 0.035 * pawK);
  const legT = S('legThickness') * musK(0.94, 1.12) * fatK(0.95, 1.12) * lerp(1, 1.15, baby);

  /* ---------- neck and head placement ---------- */
  const neckAng = lerp(4, 82, P01('neckAngle')) * D2R;
  const neckLen = 0.4 * S('neckLength') * lerp(1, 0.72, baby);
  const nb = [0, lerp(shJY, 1, 0.5), zF - 0.07]; // where the neck leaves the chest (its middle)
  const dirN = [0, Math.sin(neckAng), Math.cos(neckAng)];
  const hj = add(nb, mul(dirN, neckLen)); // the head joint, behind the skull
  const headDown = clamp(4 + (neckAng / D2R - 25) * 0.9, 0, 60) + (hoof ? 12 : 0);
  // the head is about 0.38 shoulder heights long in most species; the muzzle setting shares that length between
  // the braincase and the face (a long muzzle makes a horse's or a deer's head, a short one a cat's or a pug's)
  const Lm = clamp(S('muzzleLength'), 0.15, 2.6) * lerp(1, 0.62, baby);
  const ml = 0.85 * Lm; // the muzzle's length in skull lengths
  const headLen = 0.38 * S('headSize') * lerp(1, 1.35, baby);
  const hs = headLen / (1 + ml); // the braincase's length (back of the skull to the stop), in shoulder heights
  const tailBase = [0, croupY - 0.07, zB - 0.02];

  /* ---------- skeleton (the rest pose is standing; it is also the shaping pose) ---------- */
  const R = new Rig();
  const addW = (name, parent, P, bind = [0, 0, 0]) => {
    if (parent == null) return R.add(name, null, P, bind);
    R.solve(); const pb = R.bones[R.idx(parent)]; const d = sub(P, pb.p); const ax = axesOf(pb.M);
    return R.add(name, parent, [dot(ax.u, d), dot(ax.v, d), dot(ax.w, d)], bind);
  };
  addW('hips', null, V(0, hipJY + 0.05, hipJZ));
  addW('spine', 'hips', V(0, lerp(hipJY, shJY, 0.5) + 0.08, lerp(zB, zF, 0.42)));
  addW('chest', 'spine', V(0, shJY + 0.06, lerp(zB, zF, 0.74)));
  addW('neck', 'chest', V(...nb));
  addW('neck2', 'neck', V(...add(nb, mul(dirN, neckLen * 0.5))));
  addW('head', 'neck2', V(...hj), [headDown, 0, 0]);
  R.solve();
  const HU = (x) => U(x * hs); // skull lengths to metres
  const Fh = (x, y, z) => R.at('head', [HU(x), HU(y), HU(z)]); // a point in the head's frame (x left, y up, z to the nose)
  const Dh = (x, y, z) => R.dir('head', [x, y, z]);
  const toW = (ax) => ({ u: Dh(...ax.u), v: Dh(...ax.v), w: Dh(...ax.w) });
  const headAx = R.axes('head');

  /* ---------- the head's profile (skull lengths) ---------- */
  const sw = S('skullWidth') * lerp(1, 1.1, baby), dome = 1 + 0.16 * Q('forehead') + 0.2 * baby;
  const stop = P01('stop'), cheekK = P01('cheeks'), jowl = P01('jowls'), mwK = S('muzzleWidth'), mdK = S('muzzleDepth');
  const longFace = smoothstep(1.0, 2.0, ml); // horses, cattle and deer: deep jaws, the mouth's corners well forward
  const topF = 0.42 * dome, topE = topF - 0.05 - 0.04 * stop;
  const topS = topE - lerp(0.03, 0.2, stop), topN = topS - 0.035 * ml - 0.015;
  const dM0 = 0.48 * mdK * lerp(1, 1.1, longFace), dM1 = dM0 * lerp(0.82, 0.66, clamp(ml / 2.2, 0, 1));
  const yL0 = topS - dM0, yL1 = topN - dM1; // the line of the lips under the stop and at the nose
  const wS = 0.36 * mwK * lerp(1, 1.08, baby), wN = wS * lerp(0.9, 0.78, clamp(ml / 2.2, 0, 1));
  const zN = 1 + ml;
  const mouthA = P01('mouthOpen') * 32; // degrees the jaw drops
  const ov = 0.1 * (1 - mouthA / 32); // how far the skull's sweep reaches down over the closed jaw
  const lipRows = [[0.8, lerp(-0.22, yL0, 0.6)], [1.0, yL0], [zN, yL1]]; // the lip line
  const headRows = [ // [z, top, bottom, half width]
    [-0.06, 0.2 * dome, -0.15, 0.26 * sw],
    [0.15, topF - 0.035, -0.22, 0.4 * sw],
    [0.45, topF, -0.24 - ov, 0.48 * sw * (1 + 0.16 * cheekK) * lerp(1, 1.06, longFace)],
    [0.8, topE, lerp(-0.22, yL0, 0.6) - ov, 0.42 * sw * (1 + 0.08 * cheekK)],
    [1.0, topS, yL0 - ov, Math.min(0.42 * sw, wS * 1.05)],
    ...(ml > 0.3 ? [[1 + 0.55 * ml, lerp(topS, topN, 0.55), lerp(yL0, yL1, 0.55) - ov * 0.8, lerp(wS, wN, 0.6)]] : []),
    [zN, topN, yL1 - ov * 0.6, wN],
  ];
  // the lower jaw (closed), from under the ear to the chin
  const jd1 = (0.15 + 0.05 * longFace) * mdK + 0.03, jdB = lerp(0.28, 0.78, longFace) * mdK;
  const zChin = zN - 0.05 * ml - 0.03, jo = 0.06 * (1 - mouthA / 32);
  const jawRows = [
    [0.3, -0.08, -0.1 - jdB * lerp(1, 0.8, longFace), 0.38 * sw * lerp(1, 1.25, longFace)],
    [0.65, lerp(-0.1, yL0, 0.6), -0.12 - jdB * lerp(0.85, 1, longFace), 0.36 * sw * lerp(1, 1.12, longFace)],
    [1.0, yL0 + jo, yL0 - jd1 * 1.15 - 0.04 * (1 - longFace) - 0.12 * longFace, wS * 0.92],
    [zChin, yL1 + jo * 0.6, yL1 - jd1, wN * 0.82],
  ];
  const jawHinge = [0, -0.1, 0.32];
  addW('jaw', 'head', Fh(...jawHinge), [mouthA, 0, 0]);
  // eyes: their axis turns out from straight ahead (prey animals look to the sides, hunters forward)
  const front = (Q('eyeFront') + 1) / 2, eyeOut = lerp(70, 16, front);
  const er = 0.085 * S('eyeSize') * lerp(1, 1.3, baby); // eyeball radius
  const zE = lerp(0.8, 0.93, front), yE = lerp(topS, yL0, 0.2) + 0.03 + 0.02 * baby;
  const eyeAt = (s) => {
    const d = norm([s * Math.sin(eyeOut * D2R), 0.06, Math.cos(eyeOut * D2R)]);
    const [top, bot, hw] = rowAt(headRows, zE); const c = (top + bot) / 2, rv = (top - bot) / 2;
    const xs = hw * Math.sqrt(Math.max(0.05, 1 - ((yE - c) / rv) ** 2));
    const anchor = [s * xs * lerp(1, 0.8, front), yE, zE + 0.06 * front];
    return { c: sub(anchor, mul(d, er * 0.86)), d };
  };
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) addW('eye' + L, 'head', Fh(...eyeAt(s).c));
  // ears: upright cups at the top of the skull, or flaps hanging down its sides
  const droop = P01('earDroop'), tipK = (Q('earTip') + 1) / 2, earOut = Q('earAngle');
  const earL = 0.8 * S('earSize') * lerp(1, 0.82, baby), earWd = 0.55 * earL * S('earWidth') * lerp(1, 1.1, baby);
  const floppy = droop >= 0.5;
  // the ear's thickness behind its hollow (skull lengths); long ears (a rabbit's) a little thicker, which fur hides
  // anyway and which keeps them from needing very fine detail
  const earWall = (0.022 + 0.006 * baby) * Math.max(1, Math.sqrt(S('earSize')));
  const earBase = (s) => (floppy ? [s * 0.38 * sw, topF * 0.86, 0.32] : [s * 0.27 * sw, topF * 0.86, 0.3]);
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) addW('ear' + L, 'head', Fh(...earBase(s)));

  // legs
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    addW('scapula' + L, 'chest', V(s * chestHW * 0.55, 0.95, shJZ - 0.17));
    addW('frontUpper' + L, 'scapula' + L, V(s * chestHW * 0.76, shJY, shJZ));
    addW('frontLower' + L, 'frontUpper' + L, V(s * chestHW * 0.72, elbowY, elbowZ));
    addW('frontFoot' + L, 'frontLower' + L, V(s * chestHW * 0.64, carpY, carpZ));
    addW('frontToes' + L, 'frontFoot' + L, V(s * chestHW * 0.64, pawJY, pawJZ));
    addW('thigh' + L, 'hips', V(s * hipHW * 0.72, hipJY, hipJZ));
    addW('shin' + L, 'thigh' + L, V(s * hipHW * 0.78, stifleY, stifleZ));
    addW('hindFoot' + L, 'shin' + L, V(s * hipHW * 0.64, hockY, hockZ));
    addW('hindToes' + L, 'hindFoot' + L, V(s * hipHW * 0.64, hPawJY, hPawJZ));
  }
  // tail: a curve from its root, hanging, carried up, or curled over the back
  const tailType = p.tail || 'thin';
  const tailF = { none: 0, thin: 1, bushy: 0.92, horse: 0.38, tuft: 1, stub: 0.16, curled: 0.7 }[tailType] ?? 1;
  const TL = 0.78 * BL * S('tailLength') * tailF * lerp(1, 0.7, baby);
  const carriage = Q('tailCarriage'), curl = P01('tailCurl') + (tailType === 'curled' ? 0.5 : 0);
  const tailPts = [tailBase];
  if (TL > 0.01) {
    const n = 8; let pt = tailBase;
    for (let i = 1; i <= n; i++) {
      const t = (i - 0.5) / n;
      const th = (-38 + 62 * carriage + (tailType === 'horse' ? -30 : 0) - 26 * t * (1 - Math.max(0, carriage)) + curl * 300 * t) * D2R;
      pt = add(pt, mul([0, Math.sin(th), -Math.cos(th)], TL / n));
      if (curl > 0.3) pt = add(pt, [0.012 * curl * t * TL, 0, 0]); // a curled tail lies a little to one side
      tailPts.push(pt);
    }
    let prev = 'hips';
    for (let i = 0; i < 6; i++) { const k = Math.round((i / 6) * 8); addW('tail' + (i + 1), prev, V(...tailPts[k])); prev = 'tail' + (i + 1); }
  }
  R.solve();

  /* ---------- shapes ---------- */
  const prims = [], parts = [], partIx = {};
  const part = (name, parent, k) => { partIx[name] = parts.length; parts.push({ name, parent: parent == null ? 0 : partIx[parent], k }); return partIx[name]; };
  const B = (name) => R.idx(name);
  const cone = (a, b, r1, r2, o) => prims.push({ t: 'cone', a, b, r1, r2, ...o });
  const ell = (c, r, axes, o) => prims.push({ t: 'ell', c, r, axes, ...o });
  const bump = (c, r, axes, h, o) => prims.push({ t: 'bump', c, r, axes, h, ...o });
  const P0 = part('body', null, 0);
  let chainId = 0;

  // the torso: one sweep from the buttocks to the chest, its cross-sections a little fuller above the middle
  const rows = [
    // place (0 rear .. 1 front), top, bottom, half width
    [0.0, croupY - 0.1, hipJY - 0.06, hipHW * 0.62],
    [0.08, croupY - 0.02, tuckY - 0.03, hipHW * 0.92],
    [0.2, croupY, tuckY - 0.02, hipHW],
    [0.36, loinTop, tuckY, waistHW],
    [0.52, lerp(loinTop, 1, 0.6), lerp(tuckY, sternumY, 0.62), ribHW],
    [0.68, 0.99 + 0.02 * hump, sternumY, chestHW],
    [0.82, 1.0 + 0.06 * hump, sternumY + 0.012, chestHW * 0.97],
    [0.93, 0.95 + 0.03 * hump, sternumY + 0.05, chestHW * 0.86],
    [1.0, 0.86, shJY - 0.13, chestHW * 0.62],
  ];
  const boneAt = (t) => (t < 0.2 ? ['hips', 'hips', 0] : t < 0.3 ? ['hips', 'spine', 0.4] : t < 0.45 ? ['hips', 'spine', 0.8] : t < 0.58 ? ['spine', 'spine', 0] : t < 0.66 ? ['spine', 'chest', 0.4] : t < 0.75 ? ['spine', 'chest', 0.8] : ['chest', 'chest', 0]);
  prims.push({
    t: 'loft', o: [0, 0, 0], axes: { u: [1, 0, 0], v: [0, 0, 1], w: [0, 1, 0] }, cap0: U(0.07), cap1: U(0.06), part: P0, bone: B('spine'), k: 0, sigma: U(0.06),
    secs: rows.map(([t, top, bot, w]) => { const c = bot + (top - bot) * 0.56; const bn = boneAt(t); return { s: U(lerp(zB, zF, t)), cu: 0, cw: U(c), ru: U(w), rn: U(w), rw: U(top - c), rb: U(c - bot), b1: B(bn[0]), b2: B(bn[1]), mix: bn[2] }; }),
  });
  if (hump > 0.02) bump(V(0, 1.0, zF - 0.16), [U(chestHW * 0.75), U(0.13), U(0.2)], null, U(0.07 * hump), { part: P0, bone: B('chest') });

  // the neck: a sweep along its own line, deep (crest to throat) and narrower side to side; long necks and the
  // necks of hoofed animals are thinner for their length
  const nk = S('neckWidth') * musK(0.95, 1.16) * fatK(0.94, 1.18) * lerp(1, 1.1, baby);
  const nkW = nk * (hoof ? 0.74 : 1) / Math.sqrt(Math.max(0.6, neckLen / 0.4)), nkD = nk / Math.pow(Math.max(0.6, neckLen / 0.4), 0.3);
  const nU = [1, 0, 0], nW = cross(dirN, nU); // nW: toward the crest
  const crest = 1 + 0.25 * mus * (hoof ? 1 : 0.4);
  const endW = Math.min(0.085 * nkW, 0.36 * hs * sw), endUp = Math.min(0.09 * nkD, 0.3 * hs * dome), endDn = Math.min(0.1 * nkD, 0.4 * hs);
  const nsec = [[-0.18, chestHW * 0.72, 0.2, 0.24], [0.0, 0.135 * nkW, 0.13 * nkD * crest, 0.16 * nkD], [0.5, lerp(0.135 * nkW, endW, 0.55), lerp(0.13 * nkD, endUp, 0.5) * crest, lerp(0.16 * nkD, endDn, 0.55)], [1.0, endW, endUp, endDn]];
  const NP = part('neck', 'body', U(0.03));
  prims.push({
    t: 'loft', o: V(...nb), axes: { u: nU, v: dirN, w: nW }, cap0: 0, cap1: U(0.03), part: NP, bone: B('neck'), k: 0, sigma: U(0.05),
    secs: nsec.map(([f, hw, up, dn], i) => { const bn = f < 0.25 ? ['chest', 'neck', 0.5] : f < 0.6 ? ['neck', 'neck2', 0.5] : ['neck2', 'head', 0.35]; return { s: U(f * neckLen), cu: 0, cw: 0, ru: U(hw), rn: U(hw), rw: U(up), rb: U(dn), b1: B(bn[0]), b2: B(bn[1]), mix: i === 0 ? 0 : bn[2] }; }),
  });

  /* ---------- the head ---------- */
  const HP = part('head', 'neck', HU(0.12));
  const hb = B('head'), jb = B('jaw');
  const oh = { part: HP, bone: hb };
  const Hell = (c, r, ax, o = {}) => ell(Fh(...c), r.map(HU), ax ? toW(ax) : headAx, { ...oh, ...o, k: HU(o.k ?? 0.08) });
  const Hcone = (a, b, r1, r2, o = {}) => cone(Fh(...a), Fh(...b), HU(r1), HU(r2), { ...oh, ...o, k: HU(o.k ?? 0.06) });
  const Hbump = (c, r, h, o = {}) => bump(Fh(...c), r.map(HU), headAx, HU(h), { ...oh, ...o });
  const headLoft = (rowsH, origin, axes, bone, o = {}) => prims.push({
    t: 'loft', o: origin, axes, part: HP, bone, k: HU(0.06), sigma: HU(0.2), cap0: HU(o.cap0 ?? 0.08), cap1: HU(o.cap1 ?? 0.08), stage: o.stage || 0,
    secs: rowsH.map(([z, top, bot, w]) => { const c = (top + bot) / 2; return { s: HU(z - (o.z0 || 0)), cu: 0, cw: HU(c - (o.y0 || 0)), ru: HU(w), rn: HU(w), rw: HU((top - bot) / 2), rb: HU((top - bot) / 2), b1: bone, b2: bone, mix: 0 }; }),
  });
  // the skull and the upper jaw in one sweep, the lower jaw in another on its own bone
  headLoft(headRows, Fh(0, 0, 0), { u: Dh(1, 0, 0), v: Dh(0, 0, 1), w: Dh(0, 1, 0) }, hb, { cap0: 0.12, cap1: Math.min(0.12, 0.35 * (topN - yL1)) });
  headLoft(jawRows, R.pos('jaw'), { u: R.dir('jaw', [1, 0, 0]), v: R.dir('jaw', [0, 0, 1]), w: R.dir('jaw', [0, 1, 0]) }, jb, { z0: jawHinge[2], y0: jawHinge[1], cap0: 0.1, cap1: 0.06 });
  // the brows over the eyes, the cheekbones, the forehead's dome
  for (const s of [1, -1]) {
    Hbump([s * 0.3 * sw, topE - 0.05, zE - 0.02], [0.14, 0.08, 0.12], 0.025 + 0.03 * stop);
    Hbump([s * 0.4 * sw, -0.02, 0.6], [0.14, 0.12, 0.22], 0.03 + 0.05 * cheekK);
  }
  Hbump([0, 0.24 * dome, 0.04], [0.16 * sw, 0.12, 0.14], 0.035);
  if (dome > 1.04) Hbump([0, topF - 0.05, 0.55], [0.3 * sw, 0.15, 0.3], 0.08 * (dome - 1));
  // the nose: bare leather at the tip with its two nostrils (big, wide-set openings on hoofed animals)
  const ns = S('noseSize'), dN = topN - yL1;
  const noseC = [0, topN - dN * (hoof ? 0.45 : 0.3), zN + 0.03];
  if (hoof) {
    Hell(noseC, [wN * 0.9 * ns, dN * 0.36 * ns, 0.09], null, { k: 0.06, tag: 0, w: 0.4 });
    for (const s of [1, -1]) Hell([s * wN * 0.55, noseC[1] + dN * 0.04, zN + 0.02], [0.07 * ns, dN * 0.24 * ns, 0.08], AX([s * 0.6, 0.1, 1]), { op: 'sub', k: 0.02, tag: 2, w: 0 });
  } else {
    Hell(noseC, [wN * 0.72 * ns, dN * 0.34 * ns, 0.11 * ns], null, { k: 0.03, tag: 0 });
    for (const s of [1, -1]) Hell([s * wN * 0.34 * ns, noseC[1] - dN * 0.06 * ns, zN + 0.12 * ns], [0.065 * ns, 0.04 * ns, 0.07 * ns], AX([s * 0.5, -0.2, 1]), { op: 'sub', k: 0.012, tag: 2, w: 0 });
    // the groove from the nose down the upper lip
    Hell([0, yL1 + dN * 0.3, zN + 0.06], [0.012, dN * 0.32, 0.06], null, { op: 'sub', k: 0.01, tag: 2, w: 0 });
  }
  // the mouth's line, from its corner (below the eye on dogs and cats, well forward on long faces) to the front
  const zc = lerp(0.86, 1 + 0.62 * ml, longFace);
  {
    const yc = rowAt(lipRows, zc)[0], a = [0, yc - 0.004, zc], b = [0, yL1 - 0.006, zN + 0.02];
    const d = sub(b, a), L2 = len(d) / 2;
    Hell(lerp3(a, b, 0.5), [rowAt(headRows, zc)[2] * 1.05, 0.007 + 0.07 * (mouthA / 32), L2 + 0.03], AX(d), { op: 'sub', k: 0.012, tag: 2, w: 0 });
  }
  // the upper lips hang over the lower jaw at the sides (loose, droopy jowls on some dogs); whisker pads
  for (const s of [1, -1]) {
    const z = lerp(zc, zN, 0.5), y = lerp(rowAt(lipRows, zc)[0], yL1, 0.5);
    if (!hoof) Hell([s * lerp(wS, wN, 0.5) * 0.74, y - 0.02 - 0.08 * jowl, z], [lerp(wS, wN, 0.5) * 0.36, 0.05 + 0.12 * jowl, (zN - zc) * 0.46], null, { k: 0.05, stage: 1 });
    if (!hoof) Hbump([s * wN * 0.72, yL1 + dN * 0.45, zN - 0.12 - 0.05 * ml], [0.12, 0.09, 0.14], 0.025 + 0.02 * P01('whiskers'));
  }
  if (mouthA > 2) {
    // inside the open mouth: the tongue on the jaw's floor; long canine teeth on meat eaters
    const jawP = (x, y, z) => R.at('jaw', [HU(x - jawHinge[0]), HU(y - jawHinge[1]), HU(z - jawHinge[2])]);
    ell(jawP(0, yL1 - jd1 * 0.35, lerp(1, zN, 0.5)), [HU(wN * 0.62), HU(0.045), HU(ml * 0.42 + 0.1)], R.axes('jaw'), { part: HP, bone: jb, k: HU(0.02), tag: 2 });
    if (!hoof) for (const s of [1, -1]) {
      Hcone([s * wN * 0.55, yL1 + 0.03, zN - 0.09], [s * wN * 0.5, yL1 - 0.08, zN - 0.07], 0.03, 0.006, { k: 0.008, tag: 1 });
      cone(jawP(s * wN * 0.5, yL1 - 0.03, zChin - 0.02), jawP(s * wN * 0.46, yL1 + 0.05, zChin - 0.01), HU(0.026), HU(0.005), { part: HP, bone: jb, k: HU(0.008), tag: 1 });
    }
  }

  // eyes: sockets carved into the head; the lids are their own parts so the carving leaves them whole
  const eyes = {};
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const { c, d } = eyeAt(s);
    const up = norm(sub([0, 1, 0], mul(d, d[1])));
    Hell(c, [er * 1.08, er * 1.04, er * 1.04], AX(d, up), { op: 'sub', k: 0.012, tag: 2, w: 0 });
    const lp = part('lid' + L, 'head', HU(0.02));
    const rm = er + 0.016;
    ell(Fh(...add(c, mul(d, 0.004))), [HU(rm * 1.12), HU(rm * 1.02), HU(rm)], toW(AX(d, up)), { part: lp, bone: hb, k: HU(0.01), shell: HU(0.013) });
    const thU = (34 - 6 * baby) * D2R, thL = 30 * D2R;
    const upN = sub(mul(up, Math.cos(thU)), mul(d, Math.sin(thU))), dnN = sub(mul(up, -Math.cos(thL)), mul(d, Math.sin(thL)));
    prims.push({ t: 'wedge', c: Fh(...sub(c, mul(d, 0.01))), up: Dh(...upN), down: Dh(...dnN), reach: HU(rm * 1.7), part: lp, bone: hb, op: 'sub', k: HU(0.012), w: 0 });
    eyes[L] = { c: Fh(...c), dir: Dh(...d), up: Dh(...up) };
  }

  // ears: an upright ear is a tapering sweep with its front hollowed into a cup; a floppy one folds over the top of
  // the skull and hangs as a flat flap down its side
  const earInfo = {};
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    const ep = part('ear' + L, 'head', HU(0.05)), eb = B('ear' + L), oE = { part: ep, bone: eb };
    const base = earBase(s);
    let axis, fr, root;
    if (!floppy) {
      const out = (10 + 34 * Math.max(0, earOut) + 90 * droop) * D2R, fwd = (-14 + 24 * Math.max(0, -earOut)) * D2R;
      axis = norm([s * Math.sin(out), Math.cos(out) * Math.cos(fwd), Math.sin(fwd)]);
      const th = (12 + 45 * earOut) * D2R; fr = [s * Math.sin(th), 0, Math.cos(th)];
      root = base;
    } else {
      const out = lerp(22, -2, (droop - 0.5) / 0.5) * D2R;
      axis = norm([s * Math.sin(out), -Math.cos(out), 0.12]);
      fr = [s, 0.1, 0];
      root = [s * (rowAt(headRows, 0.36)[2] * 0.96 + 0.035), topF * 0.62, 0.36];
      // the fold over the top of the skull
      Hell(lerp3(base, root, 0.5), [earWd * 0.2, 0.07, earWd * 0.42], null, { ...oE, k: 0.05 });
    }
    fr = norm(sub(fr, mul(axis, dot(fr, axis))));
    const across = norm(cross(axis, fr));
    const AXE = { u: Dh(...across), v: Dh(...axis), w: Dh(...fr) };
    const at = (t) => add(root, mul(axis, t * earL));
    const loftE = (secs, o) => prims.push({ t: 'loft', o: Fh(...root), axes: AXE, part: ep, bone: eb, k: HU(o.k ?? 0.02), sigma: HU(0.2), cap0: HU(o.cap0 ?? 0), cap1: HU(o.cap1 ?? 0.04), op: o.op, tag: o.tag, w: o.w,
      secs: secs.map(([t, hw, f, bk, cw = 0]) => ({ s: HU(t * earL), cu: 0, cw: HU(cw * earWd), ru: HU(hw * earWd), rn: HU(hw * earWd), rw: HU(f * earWd), rb: HU(bk * earWd), b1: eb, b2: eb, mix: 0 })) });
    if (!floppy) {
      const tipW = lerp(0.3, 0.07, tipK), thick = earWall / Math.max(0.05, earWd);
      const outer = [[0, 0.5, 0.22, 0.26, 0], [0.35, 0.46, 0.15, 0.19, -0.03], [0.7, lerp(0.38, 0.22, tipK), 0.1, 0.13, -0.06], [0.92, tipW, 0.06, 0.08, -0.08]];
      loftE(outer, { cap1: lerp(0.1, 0.04, tipK) * earL, k: 0.03 });
      // the hollow of the ear, open to the front: its back keeps a wall of even thickness behind it
      const cup = [[0.1, 0.38, 0.4, 0.12], [0.4, 0.36, 0.32, 0.09], [0.72, lerp(0.29, 0.15, tipK), 0.24, 0.04], [0.86, tipW * 0.6, 0.16, 0.0]].map(([t, hw, f, cw]) => {
        const [, , bO, cwO] = rowAt(outer, t); return [t, hw, f, Math.max(0.02, cw - cwO + bO - thick * 1.25), cw];
      });
      loftE(cup, { op: 'sub', tag: 3, w: 0, k: 0.012, cap0: 0.04, cap1: 0.03 });
    } else {
      loftE([[0, 0.36, 0.1, 0.1], [0.22, 0.5, 0.065, 0.065], [0.7, 0.52, 0.06, 0.06], [0.94, 0.4, 0.06, 0.06]], { cap1: 0.14 * earL, k: 0.03 });
    }
    earInfo[L] = { base: Fh(...root), tip: Fh(...at(1)), front: Dh(...fr), axis: Dh(...axis) };
  }

  // horns and antlers
  const hornType = p.horns || 'none';
  if (hornType !== 'none') {
    const hl = clamp(S('hornLength'), 0.1, 2.2);
    const chainH = (pts, r0, r1, name) => {
      const hp = part(name, 'head', HU(0.02)); const ch = ++chainId;
      for (let i = 0; i + 1 < pts.length; i++) { const t0 = i / (pts.length - 1), t1 = (i + 1) / (pts.length - 1); Hcone(pts[i], pts[i + 1], lerp(r0, r1, t0), lerp(r0, r1, t1), { part: hp, k: 0.015, chain: ch, tag: 1 }); }
    };
    const hy = topF - 0.04, hz = 0.32;
    for (const [s, L] of (hornType === 'unicorn' ? [[0, '']] : [[1, 'L'], [-1, 'R']])) {
      if (hornType === 'horns') chainH([[s * 0.24, hy, hz], [s * 0.44, hy + 0.06, hz], [s * (0.56 + 0.1 * hl), hy + 0.18 + 0.12 * hl, hz + 0.08], [s * (0.6 + 0.12 * hl), hy + 0.35 + 0.25 * hl, hz + 0.18]], 0.075, 0.012, 'horn' + L);
      else if (hornType === 'ram') chainH([[s * 0.2, hy, hz - 0.02], [s * 0.36, hy + 0.14, hz - 0.22], [s * 0.48, hy - 0.04, hz - 0.36], [s * 0.54, hy - 0.34, hz - 0.22], [s * 0.5, hy - 0.4, hz], [s * 0.44, hy - 0.24, hz + 0.1]].map((q, i) => (i ? [q[0] * (0.7 + 0.3 * hl), hy + (q[1] - hy) * (0.7 + 0.3 * hl), hz + (q[2] - hz) * (0.7 + 0.3 * hl)] : q)), 0.11, 0.025, 'horn' + L);
      else if (hornType === 'straight') chainH([[s * 0.16, hy, hz + 0.06], [s * 0.2, hy + 0.14 + 0.2 * hl, hz - 0.12 - 0.1 * hl], [s * 0.23, hy + 0.24 + 0.45 * hl, hz - 0.32 - 0.25 * hl]], 0.06, 0.01, 'horn' + L);
      else if (hornType === 'unicorn') chainH([[0, topE - 0.02, zE - 0.05], [0, topE + 0.25 + 0.3 * hl, zE + 0.12 + 0.2 * hl], [0, topE + 0.5 + 0.65 * hl, zE + 0.3 + 0.45 * hl]], 0.055, 0.006, 'horn');
      else if (hornType === 'antlers') {
        const k = hl; const beam = [[s * 0.2, hy, hz - 0.06], [s * 0.36, hy + 0.28 + 0.3 * k, hz - 0.2], [s * 0.5, hy + 0.6 * k + 0.3, hz - 0.35], [s * 0.56, hy + 0.9 * k + 0.3, hz - 0.25], [s * 0.5, hy + 1.15 * k + 0.3, hz - 0.1]];
        chainH(beam, 0.05, 0.012, 'horn' + L);
        for (const [i, f] of [[1, 0.5], [2, 0.42], [3, 0.36]]) { const a = beam[i]; chainH([a, [a[0] + s * 0.02, a[1] + 0.28 * k * f, a[2] + 0.35 * k * f]], 0.03, 0.008, `tine${i}${L}`); }
      }
    }
  }

  /* ---------- legs ---------- */
  for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
    // the shoulder blade and the upper arm lie under the skin of the chest; the leg leaves the body at the elbow
    const scT = R.pos('scapula' + L), sj = R.pos('frontUpper' + L), el = R.pos('frontLower' + L), ca = R.pos('frontFoot' + L), pj = R.pos('frontToes' + L);
    ell(lerp3(scT, sj, 0.55), [U(chestHW * 0.2 * musK(0.9, 1.15)), U(0.1), len(sub(sj, scT)) * 0.62], AX(sub(sj, scT), [0, 0, 1]), { part: P0, bone: B('scapula' + L), k: U(0.07) });
    ell(add(lerp3(sj, el, 0.45), V(0, 0, -0.03)), [U(chestHW * 0.28 * musK(0.92, 1.15) * fatK(0.95, 1.1)), U(0.1 * legT), len(sub(el, sj)) * 0.62], AX(sub(el, sj), [0, 0, 1]), { part: P0, bone: B('frontUpper' + L), k: U(0.07) });
    const lp = part('legF' + L, 'body', U(0.045));
    cone(add(el, V(0, 0.06, 0.01)), ca, U(0.054 * legT), U(0.031 * legT), { part: lp, bone: B('frontLower' + L), k: U(0.02), chain: ++chainId });
    ell(add(el, V(0, 0, -0.03)), V(0.028 * legT, 0.045, 0.03 * legT), null, { part: lp, bone: B('frontLower' + L), k: U(0.03) }); // the point of the elbow
    bump(add(lerp3(el, ca, 0.28), V(s * 0.008, 0, 0.012)), V(0.045 * legT, 0.13, 0.04 * legT), null, U(0.008 * legT * musK(0.6, 1.5)), { part: lp, bone: B('frontLower' + L) }); // forearm muscles
    foot(lp, s, L, ca, pj, 'frontFoot' + L, 'frontToes' + L, true);
    // the thigh: the big muscle mass of the haunch is part of the body down to the stifle, the hamstrings behind it
    const hjp = R.pos('thigh' + L), st = R.pos('shin' + L), hk = R.pos('hindFoot' + L), hpj = R.pos('hindToes' + L);
    ell(add(lerp3(hjp, st, 0.34), V(s * 0.01, 0.02, -0.05)), [U(hipHW * 0.4 * musK(0.9, 1.15) * fatK(0.92, 1.18)), U(0.15 * Math.sqrt(legT)), len(sub(st, hjp)) * 0.6], AX(sub(st, hjp), [0, 0, 1]), { part: P0, bone: B('thigh' + L), k: U(0.07) });
    ell(add(lerp3(hjp, st, 0.45), V(0, -0.01, -0.1)), [U(hipHW * 0.3), U(0.085), U(0.15)], AX(sub(hk, hjp), [0, 0, 1]), { part: P0, bone: B('thigh' + L), k: U(0.06) });
    const lpH = part('legH' + L, 'body', U(0.045));
    cone(add(st, V(0, 0.05, -0.02)), hk, U(0.058 * legT), U(0.028 * legT), { part: lpH, bone: B('shin' + L), k: U(0.02), chain: ++chainId });
    ell(add(lerp3(st, hk, 0.32), V(0, 0, -0.03)), V(0.04 * legT, 0.1, 0.045 * legT), AX(sub(hk, st), [0, 0, -1]), { part: lpH, bone: B('shin' + L), k: U(0.03) }); // the calf
    ell(add(hk, V(0, 0.015, -0.028)), V(0.022 * legT, 0.035, 0.025 * legT), null, { part: lpH, bone: B('hindFoot' + L), k: U(0.02) }); // the point of the hock
    foot(lpH, s, L, hk, hpj, 'hindFoot' + L, 'hindToes' + L, false);
  }
  /** The leg below the wrist or hock: a hoof, or a paw of toes over soft pads, each toe with a claw. */
  function foot(lp, s, L, top, joint, footBone, toeBone, frontLeg) {
    const r = 0.03 * legT * (hoof ? 0.85 : 1), tb = B(toeBone), fb = B(footBone);
    if (hoof) {
      cone(top, joint, U(r), U(r * 0.95), { part: lp, bone: fb, bone2: tb, k: U(0.015), chain: ++chainId }); // the cannon
      ell(joint, V(r * 1.15, r * 1.3, r * 1.25), null, { part: lp, bone: tb, k: U(0.02) }); // the fetlock
      const cor = add(joint, V(0, -0.085, 0.045)); // the coronet, where the hoof starts
      cone(joint, cor, U(r * 1.0), U(r * 1.12), { part: lp, bone: tb, k: U(0.015) }); // the pastern
      const hw = r * 1.6;
      if (cloven) {
        for (const q of [1, -1]) {
          const cp = part(`claw${frontLeg ? 'F' : 'H'}${L}${q > 0 ? 'a' : 'b'}`, null, U(0.008)); parts[cp].parent = lp;
          cone(add(cor, V(q * hw * 0.42, 0.012, 0)), add(cor, V(q * hw * 0.46, -0.06, 0.03)), U(hw * 0.5), U(hw * 0.62), { part: cp, bone: tb, k: U(0.006), tag: 1 });
        }
      } else {
        const cp = part(`hoof${frontLeg ? 'F' : 'H'}${L}`, null, U(0.01)); parts[cp].parent = lp;
        cone(add(cor, V(0, 0.012, -0.004)), add(cor, V(0, -0.058, 0.018)), U(hw * 0.84), U(hw * 1.02), { part: cp, bone: tb, k: U(0.008), tag: 1 });
      }
      return;
    }
    const pk = pawK;
    cone(top, joint, U(r), U(r * 0.95), { part: lp, bone: fb, bone2: tb, k: U(0.02), chain: ++chainId }); // the pastern
    const pc = add(joint, V(0, -0.006 * pk, 0.03 * pk));
    ell(pc, V(0.048 * pk, 0.032 * pk, 0.058 * pk), null, { part: lp, bone: tb, k: U(0.025) });
    ell(add(pc, V(0, -0.025 * pk, -0.008 * pk)), V(0.032 * pk, 0.012 * pk, 0.03 * pk), null, { part: lp, bone: tb, k: U(0.01), tag: 0 }); // the big pad
    const nT = big ? 5 : 4;
    for (let t = 0; t < nT; t++) {
      const f = nT === 4 ? [-1.5, -0.5, 0.5, 1.5][t] : [-2, -1, 0, 1, 2][t];
      const tp = part(`toe${frontLeg ? 'F' : 'H'}${L}${t}`, null, U(0.006 * pk)); parts[tp].parent = lp;
      const c = add(pc, V(s * f * 0.024 * pk, -0.008 * pk, 0.058 * pk - Math.abs(f) * 0.011 * pk));
      ell(c, V(0.016 * pk, 0.019 * pk, 0.022 * pk), null, { part: tp, bone: tb, k: U(0.008 * pk) });
      ell(add(c, V(0, -0.016 * pk, 0.002 * pk)), V(0.011 * pk, 0.006 * pk, 0.012 * pk), null, { part: tp, bone: tb, k: U(0.004 * pk), tag: 0 }); // the toe's pad
      const cl = (big ? 0.03 : 0.016) * pk;
      cone(add(c, V(0, 0.002 * pk, 0.014 * pk)), add(c, V(0, -0.012 * pk, 0.014 * pk + cl)), U(0.006 * pk), U(0.0015 * pk), { part: tp, bone: tb, k: U(0.003 * pk), tag: 1 });
    }
  }

  /* ---------- tail ---------- */
  const tailR = [];
  if (TL > 0.01) {
    const tp = part('tail', 'body', U(0.03));
    const r0 = 0.04 * S('tailThickness') * (tailType === 'horse' ? 1.3 : tailType === 'bushy' ? 1.1 : tailType === 'stub' ? 1.4 : 1) * lerp(1, 1.2, baby);
    const n = tailPts.length - 1, tch = ++chainId;
    const rr = (t) => r0 * lerp(1, tailType === 'stub' ? 0.6 : 0.28, Math.pow(t, 0.8));
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const bi = Math.min(6, 1 + Math.floor(t0 * 6)), bj = Math.min(6, 1 + Math.floor(t1 * 6));
      cone(V(...tailPts[i]), V(...tailPts[i + 1]), U(rr(t0)), U(rr(t1)), { part: tp, bone: B('tail' + bi), bone2: bi !== bj ? B('tail' + bj) : undefined, k: U(0.012), chain: tch });
      tailR.push(rr(t0));
    }
    if (tailType === 'tuft') ell(V(...tailPts[n]), V(r0 * 0.6, r0 * 0.6, r0 * 0.6), null, { part: tp, bone: B('tail6'), k: U(0.012) });
  }

  /* ---------- detail regions, chains for patterns, marks ---------- */
  // Detail: the body's cells are about 1/140 of the animal's biggest size (fur covers the rest); the head 2 times
  // finer, the nose, the paws, a thin tail and the thin ears 4 times, the eyes 8 times (the lids are thin).
  const noseW = Fh(...noseC);
  const ext = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (const q of [...R.bones.map((b) => b.p), noseW, earInfo.L.tip, earInfo.R.tip, V(0, 1.05, zF), V(0, croupY, zB - 0.08)]) for (let k = 0; k < 3; k++) { ext[2 * k] = Math.min(ext[2 * k], q[k]); ext[2 * k + 1] = Math.max(ext[2 * k + 1], q[k]); }
  const size = Math.max(ext[1] - ext[0], ext[3] - ext[2], ext[5] - ext[4]);
  const cell = size / 140;
  // a region's cells halve until they are about as small as the detail needs (and at most 8 times finer), so a
  // big-headed animal (a pug, a kitten) is not refined far past what its eyes and ears need
  const fine = (need, most = 8) => { let c = cell; while (c > need * 1.4 && c > cell / most * 1.01) c /= 2; return c; };
  const regions = [
    { c: Fh(0, 0.05, zN * 0.45), r: HU(0.2 + zN * 0.62), size: cell / 2 },
    { c: noseW, r: HU(0.24 * ns + 0.06), size: fine(HU(0.02 * ns + 0.008), 4) },
    { c: eyes.L.c, r: HU(er * 1.6), size: fine(HU(0.026) / 3) }, { c: eyes.R.c, r: HU(er * 1.6), size: fine(HU(0.026) / 3) },
  ];
  // the ears: a few small spheres along each ear rather than one big one that would also refine the skull
  for (const L of ['L', 'R']) {
    const need = HU(floppy ? 0.12 * earWd : earWall) / 2.2, rr = HU(Math.max(0.3 * earL, 0.55 * earWd));
    for (const t of [0.15, 0.5, 0.85]) regions.push({ c: lerp3(earInfo[L].base, earInfo[L].tip, t), r: rr, size: fine(need, 4) });
  }
  if (!hoof) for (const L of ['L', 'R']) for (const b of ['frontToes', 'hindToes']) regions.push({ c: add(R.pos(b + L), V(0, -0.01, 0.03 * pawK)), r: U(0.075 * pawK), size: fine(U(0.011 * pawK), 4) });
  if (mouthA > 2) regions.push({ c: Fh(0, yL1, lerp(1, zN, 0.6)), r: HU(ml * 0.6 + 0.2), size: cell / 4 });
  for (let i = 1; i < tailR.length; i += 2) if (U(tailR[i]) < cell * 3) regions.push({ c: V(...tailPts[i]), r: U(tailR[i]) * 3 + cell, size: cell / 2 });
  const tipW = Fh(0, topN, zN + 0.1);
  const spineLine = [V(...tailPts[0]), R.pos('hips'), R.pos('spine'), R.pos('chest'), R.pos('neck'), R.pos('head'), tipW];
  const legFP = (L) => [R.pos('scapula' + L), R.pos('frontUpper' + L), R.pos('frontLower' + L), R.pos('frontFoot' + L), R.pos('frontToes' + L), add(R.pos('frontToes' + L), V(0, -0.03, 0.08 * pawK))];
  const legHP = (L) => [add(R.pos('thigh' + L), V(0, 0.06, 0)), R.pos('thigh' + L), R.pos('shin' + L), R.pos('hindFoot' + L), R.pos('hindToes' + L), add(R.pos('hindToes' + L), V(0, -0.03, 0.08 * pawK))];
  const partsOf = (prefix) => parts.map((q, i) => (q.name.startsWith(prefix) ? i : -1)).filter((i) => i >= 0);
  const legPartsOf = (fh, L) => { const root = partIx['leg' + fh + L]; return [root, ...parts.map((q, i) => (i !== root && q.parent === root ? i : -1)).filter((i) => i >= 0)]; };
  const chains = [
    { ch: 0, parts: legPartsOf('F', 'L'), pts: legFP('L') }, { ch: 0, parts: legPartsOf('F', 'R'), pts: legFP('R') },
    { ch: 1, parts: legPartsOf('H', 'L'), pts: legHP('L') }, { ch: 1, parts: legPartsOf('H', 'R'), pts: legHP('R') },
    { ch: 3, parts: [HP, ...partsOf('lid')], pts: [R.pos('neck'), R.pos('head'), lerp3(eyes.L.c, eyes.R.c, 0.5), tipW] },
    { ch: 4, all: true, parts: [], pts: spineLine },
    { ch: 5, all: true, side: true, up: [0, 1, 0], parts: [], pts: spineLine },
  ];
  // the tail and the ears share one number: along the tail from its root, or up an ear from its base
  if (partIx.tail != null) chains.push({ ch: 2, parts: [partIx.tail], pts: tailPts.map((q) => V(...q)) });
  for (const L of ['L', 'R']) chains.push({ ch: 2, parts: [partIx['ear' + L]], pts: [lerp3(earInfo[L].base, Fh(0, 0.1, 0.25), 0.4), earInfo[L].tip] });

  const top = Math.max(U(1 + 0.08 * hump), ext[3]);
  const marks = {
    kind: 'animal', H: top, Hs, h: U(headLen), hs: U(hs), O: lerp3(eyes.L.c, eyes.R.c, 0.5), headCenter: Fh(0, 0.05, zN * 0.45), headJoint: R.pos('head'), neckBase: R.pos('neck'),
    eyeL: eyes.L.c, eyeR: eyes.R.c, eyeDirL: eyes.L.dir, eyeDirR: eyes.R.dir, eyeUpL: eyes.L.up, eyeUpR: eyes.R.up, eyeRadius: HU(er), limbus: lerp(44, 58, front),
    noseTip: noseW, mouth: Fh(0, yL1, zN - 0.1), earL: earInfo.L.base, earR: earInfo.R.base, earTipL: earInfo.L.tip, earTipR: earInfo.R.tip, earFrontL: earInfo.L.front, earFrontR: earInfo.R.front,
    tail: tailPts.map((q) => V(...q)), tailType, withersY: U(1), chestY: U(sternumY), hipY: U(hipJY), bellyY: U(tuckY), length: U(BL), zFront: U(zF), zBack: U(zB),
    chestHW: U(chestHW), hipHW: U(hipHW), pawK, hoof, feet: p.feet, crestPts: [R.pos('chest'), R.pos('neck'), R.pos('neck2'), R.pos('head')], neckDir: dirN, floppyEars: floppy,
    shoulderY: U(1), ankleY: U(pawJY), kneeY: U(stifleY), extent: ext,
  };
  return { scene: { prims, parts, bones: R.toJSON(), regions, chains, size, cell, slots: ANIMAL_SLOTS }, rig: R, marks };
}

/** Which kind of body part each part is (for the fur painter): its number in REGIONS. */
export const REGIONS = ['body', 'neck', 'head', 'ear', 'lid', 'legF', 'legH', 'toe', 'claw', 'tail', 'horn'];
function regionOf(name) {
  if (name === 'body') return 0; if (name === 'neck') return 1; if (name === 'head') return 2;
  if (name.startsWith('ear')) return 3; if (name.startsWith('lid')) return 4; if (name.startsWith('legF')) return 5; if (name.startsWith('legH')) return 6;
  if (name.startsWith('toe')) return 7; if (name.startsWith('claw') || name.startsWith('hoof')) return 8; if (name === 'tail') return 9;
  if (name.startsWith('horn') || name.startsWith('antler')) return 10;
  return 0;
}
// the direction of a chain at the point nearest (x, y, z), from its first point toward its last
function chainDir(pts, x, y, z, out) {
  let best = Infinity, bi = 0;
  for (let s = 0; s + 1 < pts.length; s++) {
    const a = pts[s], b = pts[s + 1]; const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2]; const l2 = ux * ux + uy * uy + uz * uz || 1;
    let t = ((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = (x - a[0] - ux * t) ** 2 + (y - a[1] - uy * t) ** 2 + (z - a[2] - uz * t) ** 2;
    if (d < best) { best = d; bi = s; }
  }
  const a = pts[bi], b = pts[bi + 1]; const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  out[0] = (b[0] - a[0]) / l; out[1] = (b[1] - a[1]) / l; out[2] = (b[2] - a[2]) / l; return out;
}
/**
 * The coat: for every point of the body, how long its fur is (metres, 0 on bare skin), which way the fur lies
 * (along the surface: back along the body, down the legs, out along the tail and the ears, back from the nose,
 * with a little droop on the sides) and which kind of part it is on (REGIONS).
 */
export function furField(mesh, scene, marks, p) {
  const n = mesh.position.length / 3; const len = new Float32Array(n), dir = new Float32Array(n * 3), region = new Uint8Array(n);
  const base = lerp(0.0018, 0.11, Math.pow(clamp((p.furLength ?? 25) / 100, 0, 1), 1.55)) * (0.7 + 0.6 * clamp((p.furFluff ?? 30) / 100, 0, 1));
  const L = Math.min(base, 0.4 * marks.Hs);
  const names = scene.parts.map((q) => q.name); const regs = names.map(regionOf);
  const bushy = marks.tailType === 'bushy' ? 1.9 : marks.tailType === 'thin' ? 0.75 : marks.tailType === 'curled' ? 1.5 : 0.8;
  const mane = p.mane || 'none', maneK = clamp((p.maneLength ?? 50) / 100, 0, 1);
  const chains = scene.chains || []; const byPart = new Map();
  for (const c of chains) for (const q of c.parts) { if (!byPart.has(q)) byPart.set(q, []); byPart.get(q).push(c); }
  const spine = chains.find((c) => c.ch === 4)?.pts || [[0, 0, -1], [0, 0, 1]];
  const d = [0, 0, 0], P = mesh.position, Nn = mesh.normal, c = mesh.coords;
  for (let i = 0; i < n; i++) {
    const pi = mesh.part[i], nm = names[pi] || 'body', rg = regs[pi] ?? 0; region[i] = rg;
    const s0 = mesh.slots[i * 4], s1 = mesh.slots[i * 4 + 1], s2 = mesh.slots[i * 4 + 2], s3 = mesh.slots[i * 4 + 3];
    const bare = clamp(1 - Math.max(s0, s1, s2) * 2.2, 0, 1) * (1 - 0.75 * clamp(s3 * 2, 0, 1));
    const legF = c[i * 6], legH = c[i * 6 + 1], tl = c[i * 6 + 2], hd = c[i * 6 + 3], along = c[i * 6 + 4], side = c[i * 6 + 5];
    let k = 1;
    if (rg === 5 || rg === 6 || rg === 7 || rg === 8) {
      const t = Math.max(legF, legH); k = lerp(0.9, 0.4, smoothstep(1.4, 3.6, t));
      if (rg === 7) k = 0.35; if (rg === 8) k = 0;
    } else if (rg === 9) k = lerp(0.9, bushy, smoothstep(0.3, 2.5, tl));
    else if (rg === 3) k = 0.32;
    else if (rg === 4) k = 0.12;
    else if (rg === 10) k = 0;
    else if (rg === 2) { k = lerp(0.6, 0.22, smoothstep(1.7, 2.6, hd)); if (mane === 'lion') k = lerp(k, 3.2 * maneK + 0.6, smoothstep(1.55, 1.05, hd) * 0.9); }
    else if (rg === 1) { k = 1.05; if (mane === 'lion') k = 1 + 3.4 * maneK; else if (mane === 'ruff') k = 1 + 1.4 * maneK * smoothstep(-0.1, 0.6, side); else if (mane === 'horse') k = 1 + 2.2 * maneK * smoothstep(0.55, 0.85, side); }
    else { k = lerp(0.85, 1.05, smoothstep(-0.6, 0.4, side)); if (mane === 'lion') k *= 1 + 2.6 * maneK * smoothstep(3.6, 4.2, along); }
    len[i] = L * k * bare;
    // which way it lies
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let droop = 0.35;
    const own = byPart.get(pi);
    if (rg === 0 || rg === 1) { chainDir(spine, x, y, z, d); d[0] = -d[0]; d[1] = -d[1]; d[2] = -d[2]; droop = rg === 1 ? 0.6 : 0.45; }
    else if (rg === 2 || rg === 4) { chainDir(own?.[0]?.pts || spine, x, y, z, d); d[0] = -d[0]; d[1] = -d[1]; d[2] = -d[2]; droop = 0.15; }
    else if (own && own.length) { chainDir(own[0].pts, x, y, z, d); droop = rg === 9 ? 0.05 : 0.1; }
    else { d[0] = 0; d[1] = -1; d[2] = 0; }
    let dx = d[0], dy = d[1] - droop, dz = d[2];
    const nx = Nn[i * 3], ny = Nn[i * 3 + 1], nz = Nn[i * 3 + 2]; const dn = dx * nx + dy * ny + dz * nz;
    dx -= dn * nx; dy -= dn * ny; dz -= dn * nz; let l = Math.hypot(dx, dy, dz);
    if (l < 1e-4) { dx = ny; dy = -nx; dz = 0; l = Math.hypot(dx, dy) || 1; }
    dir[i * 3] = dx / l; dir[i * 3 + 1] = dy / l; dir[i * 3 + 2] = dz / l;
  }
  return { len, dir, region };
}
