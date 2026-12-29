// Enterprise Character: hair grown from the scalp. Each strand is a thin flat card (a lock of many fibers in
// its texture). The style decides where hair grows, how long it is and which way it is combed; then every
// strand is bent by gravity, curled and kept just outside the head and body (the same shape the body mesh
// is made from), so long hair falls over the shoulders and down the back. Beards and eyelashes are cards too.
// Plain math with no page or three.js: it runs in the mesh worker.
import { add, sub, mul, dot, len, norm, cross, lerp, clamp, smoothstep } from './rigmath.js';

/* ---------- where hair grows on the head ---------- */
// The lowest elevation (degrees, seen from the middle of the head) hair grows at, going round from the front
// (0°) to the back (180°): the forehead line, the temples, sideburns, above the ear, behind it, the nape.
const HL_AZ = [0, 30, 55, 70, 80, 90, 100, 115, 140, 165, 180];
const HL_EL = [30, 28, 18, -20, -25, -8, -10, -32, -50, -54, -54];
/** The lowest elevation hair grows at for a direction around the head (az in degrees, 0 = front). */
export function hairlineAt(az, front, recede = 0) {
  const a = Math.min(180, Math.abs(az));
  let i = 1; while (i < HL_AZ.length - 1 && HL_AZ[i] < a) i++;
  const t = (a - HL_AZ[i - 1]) / (HL_AZ[i] - HL_AZ[i - 1]);
  let el = HL_EL[i - 1] + (HL_EL[i] - HL_EL[i - 1]) * t;
  // the front of the line follows the face's own hairline height; temples go back more when it recedes
  const shift = front - 30; const wFront = 1 - smoothstep(55, 75, a);
  el += shift * wFront + Math.max(0, recede) * 14 * Math.exp(-(((a - 45) / 18) ** 2));
  return el;
}

/** Strand styles: base length (m), comb direction, stiffness (0 = falls, 1 = stands), lift off the scalp. */
const STYLES = {
  bald: null,
  buzz: null, // painted on the scalp
  crop: { len: 0.04, comb: 'back', stiff: 0.85, lift: 0.004, sides: 0.55, back: 0.6, messy: 0.5 },
  side: { len: 0.07, comb: 'side', stiff: 0.6, lift: 0.005, sides: 0.5, back: 0.55 },
  slick: { len: 0.1, comb: 'back', stiff: 0.7, lift: 0.0015, sides: 0.75, back: 0.7, flat: true },
  quiff: { len: 0.085, comb: 'quiff', stiff: 0.85, lift: 0.01, sides: 0.4, back: 0.45 },
  spiky: { len: 0.055, comb: 'up', stiff: 1, lift: 0.003, sides: 0.5, back: 0.6, spikes: true },
  curlytop: { len: 0.07, comb: 'up', stiff: 0.75, lift: 0.008, sides: 0.25, back: 0.3, curl: 0.65 },
  mohawk: { len: 0.1, comb: 'up', stiff: 1, lift: 0.003, strip: 0.13, spikes: true },
  bob: { len: 0.2, comb: 'down', stiff: 0.25, lift: 0.006, cut: 'chin' },
  shoulder: { len: 0.27, comb: 'down', stiff: 0.15, lift: 0.006 },
  long: { len: 0.46, comb: 'down', stiff: 0.1, lift: 0.006 },
  ponytail: { len: 0.32, comb: 'gather', stiff: 0.2, lift: 0.002, gather: 'pony' },
  bun: { len: 0.12, comb: 'gather', stiff: 0.2, lift: 0.002, gather: 'bun' },
  pigtails: { len: 0.26, comb: 'gather', stiff: 0.2, lift: 0.002, gather: 'pig' },
  braid: { len: 0.42, comb: 'gather', stiff: 0.2, lift: 0.002, gather: 'braid' },
  afro: { len: 0.11, comb: 'out', stiff: 0.9, lift: 0.004, curl: 1, afro: true },
  locs: { len: 0.34, comb: 'down', stiff: 0.12, lift: 0.006, locs: true },
  undercut: { len: 0.1, comb: 'back', stiff: 0.75, lift: 0.006, top: 32 },
};

/** A small fast random number source; the same seed gives the same hair every time. */
function rng(seed) { let a = seed >>> 0 || 1; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * Build the hair, beard and lashes for a human.
 * p: settings, marks: places on the face (from human.js), ev: the body's distance field, bones: [{name}],
 * opts.quality 0..2. Returns { position, normal, uv, tangent, strand, skinIndex, skinWeight, index, count }.
 */
export function buildHair(p, marks, ev, bones, opts = {}) {
  const q = opts.quality ?? 1; const h = marks.h;
  const out = new Cards(bones, marks);
  const style = STYLES[p.hairStyle];
  const rand = rng(1234 + (opts.seed || 0));
  const scale = q === 0 ? 0.45 : q === 2 ? 1.35 : 1;
  if (style) growScalp(p, style, marks, ev, out, rand, scale);
  if (p.beard && p.beard !== 'none' && p.beard !== 'stubble') growBeard(p, marks, ev, out, rand, scale);
  if (p.lashLength > 2) growLashes(p, marks, out);
  if (p.browThick > 3) growBrows(p, marks, ev, out, rand, scale);
  return out.finish();
}

/* ---------- distance field helpers ---------- */
const G = [0, 0, 0];
function gradAt(ev, P, e = 0.0015) { ev.grad(P[0], P[1], P[2], e, G); const l = Math.hypot(G[0], G[1], G[2]) || 1; return [G[0] / l, G[1] / l, G[2] / l]; }
/** Move a point onto the surface (a few Newton steps along the field). */
function toSurface(ev, P) {
  let x = P.slice();
  for (let i = 0; i < 8; i++) { const d = ev.dist(x[0], x[1], x[2]); if (Math.abs(d) < 1e-5) break; const g = gradAt(ev, x); x = sub(x, mul(g, d)); }
  return x;
}
const tangentTo = (v, n) => { const t = sub(v, mul(n, dot(v, n))); const l = len(t); return l > 1e-6 ? mul(t, 1 / l) : null; };

/* ---------- the scalp ---------- */
function growScalp(p, st, marks, ev, out, rand, scale) {
  const h = marks.h; const Hc = marks.headCenter; const O = marks.O;
  const frontEl = Math.atan2(O[1] + marks.hairline * h - Hc[1], O[2] + 0.04 * h - Hc[2]) * 180 / Math.PI;
  const recede = (p.hairlineHeight || 0) / 100;
  const L0 = st.len * (0.35 + 1.65 * Math.pow((p.hairLength ?? 25) / 100, 0.8));
  const curl = Math.max(st.curl || 0, (p.hairCurl || 0) / 100);
  const vol = (p.hairVolume ?? 40) / 100; const frizz = (p.hairFrizz ?? 15) / 100;
  const density = (p.hairDensity ?? 80) / 100;
  const bangs = (p.bangs || 0) / 100; const partX = -((p.hairPart ?? -40) / 100) * 0.1 * h;
  let n = Math.round((st.locs ? 260 : st.afro ? 3600 : 3000) * density * scale);
  if (st.gather) n = Math.round(n * 0.7); else if (L0 > 0.25) n = Math.round(n * 0.85);
  const width = (st.locs ? 0.011 : st.afro ? 0.011 : 0.0078) * (0.75 + 0.5 * density) * h / 0.23;
  const offBase = 0.0015 + st.lift; const volOff = st.flat ? 0.0015 : 0.0025 + vol * (st.afro ? 0.05 : 0.008);
  const gathers = gatherPoints(st, marks, ev);
  const face = faceZone(marks, ev); const earZ = (marks.earL[2] + marks.earR[2]) / 2;
  // long hair from a part falls beside the forehead (see guardForehead)
  if (st.comb === 'down') face.fh = { x: Hc[0] + partX, y: O[1] + (marks.hairline + recede * 0.08) * h, w: 0.012 * h / 0.23 };
  // where the part runs (from the front hairline back): strands that start next to it start right at it
  const partFrom = st.comb === 'down' ? Hc[2] + 0.15 * marks.headRadius : st.comb === 'side' ? Hc[2] + 0.005 * h / 0.23 : null;
  const partSnap = 0.0055 * h / 0.23, partGap = 0.0011 * h / 0.23;
  const chinY = marks.chin[1], browY = (marks.browL[1] + marks.browR[1]) / 2;
  const golden = Math.PI * (3 - Math.sqrt(5));
  // directions spread evenly over the upper part of a sphere round the middle of the head; keep those where
  // hair grows, then take n of them spread evenly over the whole area (crown to nape)
  const cand = []; const N = n * 3;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i + 0.5) / N * 1.85; const r = Math.sqrt(Math.max(0, 1 - y * y)); const a = i * golden;
    const d = [Math.sin(a) * r, y, Math.cos(a) * r];
    const az = Math.atan2(d[0], d[2]) * 180 / Math.PI, el = Math.asin(y) * 180 / Math.PI;
    const elMin = hairlineAt(az, frontEl, recede);
    if (el < elMin) continue;
    if (st.strip && Math.abs(d[0]) > st.strip) continue;
    if (st.top && el < st.top + Math.abs(az) * 0.02 && Math.abs(az) > 25) continue;
    if (st.top && Math.abs(az) > 120 && el < st.top + 20) continue;
    cand.push([d, az, el, elMin]);
  }
  const take = Math.min(n, cand.length);
  for (let k = 0; k < take; k++) {
    const [d, az, el, elMin] = cand[Math.floor((k + 0.5) * cand.length / take)];
    let root = toSurface(ev, add(Hc, mul(d, marks.headRadius * 1.25)));
    if (!isFinite(root[0]) || len(sub(root, Hc)) > marks.headRadius * 1.9) continue;
    // a part is a thin straight line of scalp, not a zigzag of gaps between strands
    if (partFrom != null && root[2] > partFrom && root[1] > Hc[1] && Math.abs(root[0] - Hc[0] - partX) < partSnap) {
      const s = Math.sign(root[0] - Hc[0] - partX) || 1;
      const R2 = toSurface(ev, [Hc[0] + partX + s * partGap, root[1], root[2]]); if (isFinite(R2[0])) root = R2;
    }
    const nrm = gradAt(ev, root);
    // how far from the edge of the hair: strands at the hairline are shorter and finer
    const edge = clamp((el - elMin) / 14, 0, 1);
    const side = smoothstep(35, 80, Math.abs(az)) * (1 - smoothstep(110, 160, Math.abs(az)));
    const back = smoothstep(110, 165, Math.abs(az)) * (1 - smoothstep(-5, 25, el));
    let L = L0 * (0.86 + 0.28 * rand());
    if (st.sides != null) L *= lerp(1, st.sides, side) * lerp(1, st.back ?? 1, back);
    L *= lerp(0.55, 1, edge);
    const rnd = rand();
    const sideX = Math.sign(root[0] - Hc[0] - partX) || (rand() < 0.5 ? -1 : 1);
    const ctx = { p, st, marks, ev, root, nrm, d, az, el, L, curl, frizz, vol, rand, partX, chinY, browY, gathers, h, off: offBase + volOff * rand(), face, sideX, sideZ: root[2] > earZ - 0.02 * h ? 1 : -1 };
    const isBang = bangs > 0.02 && Math.abs(az) < 15 + 50 * bangs && el < frontEl + 6 + 22 * bangs && !st.gather;
    const pts = isBang ? growBang(ctx, bangs) : st.gather ? growGathered(ctx) : st.afro ? growAfro(ctx) : growFree(ctx);
    if (!pts || pts.length < 2) continue;
    if (curl > 0.02 && !st.afro) curlStrand(pts, curl, rand, h, Math.min(1, ctx.L / 0.08));
    if (st.locs) { out.strand(pts, width * 1.6, rnd, ev, { cross: true, taper: 0.8 }); }
    // long strands stay fuller to their ends (thin tips on long hair read as wet, stringy locks)
    else { const lng = smoothstep(0.12, 0.4, ctx.L); out.strand(pts, width * lerp(0.7, 1, edge) * (0.8 + 0.4 * rand()) * lerp(1, 1.25, lng), rnd, ev, { taper: st.spikes ? 0.05 : lerp(0.35, 0.62, lng) }); }
  }
  if (st.gather) for (const g of gathers) if (g.tie) out.ring(g.tie, g.tieN, g.tieR, 0.008 * h / 0.23, -1);
}

/** Straight-falling or combed hair: comb along the scalp first, then gravity takes over. */
function growFree(c) {
  const { st, ev, root, nrm, L, rand, frizz, h } = c;
  const segs = clamp(Math.round(L / (L > 0.2 ? 0.016 : 0.009)), 4, 32); const seg = L / segs;
  let P = add(root, mul(nrm, c.off * 0.5)); const pts = [P];
  const up = st.comb === 'up' || st.comb === 'out';
  let D = norm(add(mul(nrm, up ? 0.5 : 0.18 + st.stiff * 0.12), mul(combAt(c, root, nrm), 1)));
  const grav = (1 - st.stiff) * 0.9;
  // combed hair stays in a layer over the head: it may lift off the scalp only as far as the volume allows
  // below the chin hair is past the head: it no longer hugs it, and what lands on the shoulders slides off them
  const offMax = c.off + 0.003 + c.vol * 0.008; const lowY = c.marks.chin[1] - 0.01 * h; let rest = 0;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs; const n = gradAt(ev, P);
    const comb = combAt(c, P, n);
    D = norm(add(add(D, mul(comb, 0.35 * (1 - t * 0.6))), [0, -grav * (0.25 + t), 0]));
    if (frizz > 0) D = norm(add(D, [(rand() - 0.5) * frizz * 0.5, (rand() - 0.5) * frizz * 0.5, (rand() - 0.5) * frizz * 0.5]));
    let Q = add(P, mul(D, seg));
    Q = keepOut(ev, Q, c.off * lerp(1, 1.6, t));
    if (!up && !st.quiffFront && Q[1] > lowY && !inFront(c.face, Q)) { const d = ev.dist(Q[0], Q[1], Q[2]); const lim = offMax * lerp(1, 1.3, t); if (d > lim) { const g = gradAt(ev, Q); Q = sub(Q, mul(g, (d - lim) * 0.8)); } }
    if (!up) {
      // hair parts round the face and hangs beside it; on the shoulders it slides off to the front or the back
      const F2 = guardForehead(c.face, guardFace(c.face, Q, c.sideX), c.sideX); if (F2 !== Q) Q = keepOut(ev, F2, c.off);
      if (Q[1] < lowY) {
        const d = ev.dist(Q[0], Q[1], Q[2]);
        if (d < c.off * 3) {
          const g = gradAt(ev, Q);
          if (g[1] > 0.3) { // resting on top of a shoulder: slide over it to the front or back, not out along it
            const out = Q[0] - P[0]; Q = keepOut(ev, [P[0] + out * 0.25, Q[1], Q[2] + c.sideZ * seg * 1.4 * g[1]], c.off);
            if (++rest > (L < 0.36 ? 3 : 12)) { D = norm(sub(Q, P)); P = Q; pts.push(P); break; }
          }
        }
      }
    }
    if (st.cut === 'chin' && Q[1] < c.chinY - 0.01 * h / 0.23) break;
    D = norm(sub(Q, P)); P = Q; pts.push(P);
  }
  if (st.spikes) spike(pts, root, nrm, c);
  return pts;
}
/** Bangs: forward and down over the forehead, cut straight above the brows. */
function growBang(c, amount) {
  const { ev, root, nrm, rand, h } = c;
  const L = Math.max(c.L, 0.07); const segs = 10; const seg = L / segs; let P = add(root, mul(nrm, c.off * 0.5)); const pts = [P];
  let D = norm(add(mul(nrm, 0.3), [0, 0.15, 0.6]));
  const stopY = c.browY + (0.012 - 0.01 * amount) * h / 0.23 + rand() * 0.004;
  for (let i = 1; i <= segs; i++) {
    D = norm(add(D, [0, -0.32, 0.05]));
    let Q = keepOut(ev, add(P, mul(D, seg)), c.off + 0.002);
    if (Q[1] < stopY) break;
    D = norm(sub(Q, P)); P = Q; pts.push(P);
  }
  return pts;
}
/** Which way hair is combed at a point (along the scalp). */
function combAt(c, P, n) {
  const { st, partX, marks } = c; let v;
  switch (st.comb) {
    case 'back': v = [0, -0.15, -1]; break;
    case 'down': {
      const Hc = marks.headCenter; const front = smoothstep(0.15, 0.75, (P[2] - Hc[2]) / marks.headRadius);
      const s = c.sideX || Math.sign(P[0] - Hc[0] - partX) || 1;
      v = add(mul([0, -1, -0.25], 1 - front), mul([s * 0.85, -0.55, -0.35], front)); break;
    }
    case 'up': v = [0, 1, 0]; return norm(add(n, [0, 0.6, 0]));
    case 'out': return n;
    case 'quiff': { const front = smoothstep(-0.05, 0.08, P[2] - marks.headCenter[2] - 0.12 * marks.h); v = add(mul([0, 0.9, -0.5], front), mul([0, -0.2, -1], 1 - front)); break; }
    case 'side': { const s = Math.sign(P[0] - partX - marks.headCenter[0]) || 1; const front = smoothstep(-0.02, 0.1, P[2] - marks.headCenter[2]); v = add(mul([s, -0.25, -0.25], front), mul([s * 0.4, -0.5, -1], 1 - front)); break; }
    default: v = [0, -1, 0];
  }
  return tangentTo(v, n) || tangentTo([0, -1, 0], n) || [0, -1, 0];
}
/* ---------- the face: long hair hangs beside it, not over it ---------- */
/** The face as a region free-falling hair keeps out of (bangs are grown on their own and stop above the brows). */
function faceZone(marks, ev) {
  const h = marks.h, O = marks.O;
  const z0 = (marks.earL[2] + marks.earR[2]) / 2 + 0.06 * h, top = (marks.browL[1] + marks.browR[1]) / 2 + 0.02 * h, bottom = marks.chin[1] - 0.05 * h;
  // measure the face's width at several heights: going in from far out, the first x where the head or face is
  // in front of the ears (so sliders like face width, jaw width and weight are all followed)
  const ys = [], ws = []; const N = 9;
  for (let i = 0; i < N; i++) {
    const y = top - (top - bottom) * (i / (N - 1)); let w = 0.08 * h;
    for (const s of [1, -1]) {
      for (let x = 0.5 * h; x > 0.08 * h; x -= 0.01 * h) {
        let hit = false;
        for (let z = z0; z < z0 + 0.45 * h && !hit; z += 0.03 * h) hit = ev.dist(O[0] + s * x, y, z) < 0.004 * h;
        if (hit) { w = Math.max(w, x); break; }
      }
    }
    ys.push(y); ws.push(w + 0.035 * h);
  }
  return { x0: O[0], z0, top, bottom, ys, ws };
}
/** Is a point in front of the face (between the brows and just under the chin)? */
function inFront(z, Q) { return !!z && Q[2] > z.z0 && Q[1] < z.top && Q[1] > z.bottom; }
/** Half the face's width at a height. */
function faceHalfWidth(z, y) {
  const { ys, ws } = z; if (y >= ys[0]) return ws[0];
  for (let i = 1; i < ys.length; i++) if (y >= ys[i]) return lerp(ws[i], ws[i - 1], (y - ys[i]) / (ys[i - 1] - ys[i]));
  return ws[ws.length - 1];
}
/** Move a point that is in front of the face out to its side (the side of the part the strand grows on). */
function guardFace(z, Q, side) {
  if (!inFront(z, Q)) return Q;
  const hw = faceHalfWidth(z, Q[1]); const dx = Q[0] - z.x0;
  if (Math.abs(dx) >= hw && Math.sign(dx) === side) return Q;
  return [z.x0 + side * hw, Q[1], Q[2]];
}
/**
 * Long hair from a part frames the forehead in an arch, from the part down to the temples, and falls beside it:
 * single strands lying across bare skin read as cracks. (Bangs are grown on their own.)
 */
function guardForehead(z, Q, side) {
  const f = z && z.fh; if (!f || Q[2] < z.z0 || Q[1] <= z.top || Q[1] >= f.y) return Q;
  const t = (Q[1] - z.top) / (f.y - z.top); const hw = Math.max(f.w, z.ws[0] * Math.sqrt(1 - t)); const cx = lerp(z.x0, f.x, t);
  const dx = Q[0] - cx; if (Math.abs(dx) >= hw && Math.sign(dx) === side) return Q;
  return [cx + side * hw, Q[1], Q[2]];
}
/** Keep a point at least `off` outside the body. */
function keepOut(ev, Q, off) {
  for (let k = 0; k < 3; k++) { const d = ev.dist(Q[0], Q[1], Q[2]); if (d >= off) break; const g = gradAt(ev, Q); Q = add(Q, mul(g, off - d + 1e-4)); }
  return Q;
}
/** Spikes: the strands of a clump meet at a shared tip. */
function spike(pts, root, nrm, c) {
  const n = pts.length; if (n < 3) return;
  const cellSize = 0.012 * c.h / 0.23; const key = [Math.round(root[0] / cellSize), Math.round(root[1] / cellSize), Math.round(root[2] / cellSize)];
  const jitter = (((key[0] * 73856093) ^ (key[1] * 19349663) ^ (key[2] * 83492791)) >>> 0) / 4294967296;
  const tip = add(key.map((k) => k * cellSize), mul(nrm, c.L * (0.85 + 0.3 * jitter)));
  for (let i = 1; i < n; i++) { const t = i / (n - 1); pts[i] = lerp3v(pts[i], tip, t * t * 0.85); }
}
const lerp3v = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* ---------- gathered styles: ponytail, bun, two ponytails, braid ---------- */
function gatherPoints(st, marks, ev) {
  if (!st.gather) return [];
  const h = marks.h, Hc = marks.headCenter; const list = [];
  const onHead = (dir, out) => { const P = toSurface(ev, add(Hc, mul(norm(dir), marks.headRadius * 1.3))); const n = gradAt(ev, P); return { P: add(P, mul(n, out)), n }; };
  if (st.gather === 'pony') list.push(onHead([0, 0.35, -1], 0.006));
  else if (st.gather === 'bun') list.push(onHead([0, 0.75, -0.65], 0.004));
  else if (st.gather === 'braid') list.push(onHead([0, -0.45, -1], 0.004));
  else if (st.gather === 'pig') { list.push(onHead([0.85, -0.05, -0.55], 0.004)); list.push(onHead([-0.85, -0.05, -0.55], 0.004)); }
  for (const g of list) { g.tie = g.P; g.tieN = g.n; g.tieR = 0.012 * h / 0.23; }
  return list;
}
function growGathered(c) {
  const { st, ev, root, nrm, rand, gathers, h } = c;
  const g = gathers.length > 1 ? gathers[root[0] >= c.marks.headCenter[0] ? 0 : 1] : gathers[0];
  // 1: along the scalp to the tie
  let P = add(root, mul(nrm, 0.0012)); const pts = [P]; const step = 0.014 * h / 0.23;
  for (let i = 0; i < 40; i++) {
    const to = sub(g.P, P); const dist = len(to); if (dist < step * 1.2) break;
    const n = gradAt(ev, P); const dir = tangentTo(to, n) || norm(to);
    let Q = add(P, mul(dir, Math.min(step, dist)));
    Q = keepOut(ev, Q, 0.0012 + 0.002 * (1 - dist / 0.2));
    P = Q; pts.push(P);
  }
  // pull the strand in towards the tie at the end
  const R = g.tieR * Math.sqrt(rand()); const ang = rand() * Math.PI * 2;
  const u = norm(cross(g.n, Math.abs(g.n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(g.n, u);
  const off0 = add(mul(u, Math.cos(ang) * R), mul(v, Math.sin(ang) * R));
  pts.push(add(g.P, off0));
  const L = Math.max(0.05, c.L * (0.85 + 0.3 * rand()));
  if (st.gather === 'bun') return bunPath(pts, g, L, rand, h, off0);
  // 2: the tail falls from the tie
  const braid = st.gather === 'braid';
  const segs = clamp(Math.round(L / 0.022), 4, 22); const seg = L / segs;
  let D = norm(add(mul(g.n, braid ? 0.2 : 0.8), [0, braid ? -1 : -0.3, 0])); let C = g.P;
  const band = Math.floor(rand() * 3);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    D = norm(add(D, [0, -0.55 - t, 0]));
    C = keepOut(ev, add(C, mul(D, seg)), braid ? 0.012 * h / 0.23 : 0.02 * h / 0.23 * (1 - t * 0.4));
    const spread = braid ? 0.4 * (1 - t * 0.5) : lerp(1, 1.9, smoothstep(0, 0.4, t)) * (1 - 0.6 * smoothstep(0.6, 1, t));
    let o = mul(off0, spread);
    if (braid) { // three locks crossing over each other
      const ph = (t * L) / (0.05 * h / 0.23) * Math.PI * 2 + (band * Math.PI * 2) / 3;
      const side = norm(cross(D, [0, 0, 1])); const depth = norm(cross(side, D));
      o = add(o, add(mul(side, Math.sin(ph) * g.tieR * 0.9 * (1 - t * 0.4)), mul(depth, Math.sin(2 * ph) * g.tieR * 0.35)));
    }
    pts.push(keepOut(ev, add(C, o), 0.003));
  }
  return pts;
}
function bunPath(pts, g, L, rand, h, off0) {
  const rb = clamp(0.02 + L * 0.18, 0.025, 0.055) * h / 0.23; const C = add(g.P, mul(g.n, rb * 0.85));
  const u = norm(cross(g.n, [1, 0, 0])), v = cross(g.n, u);
  const turns = 1.2 + rand() * 0.8; const a0 = Math.atan2(dot(off0, v), dot(off0, u)); const rr = rb * (0.45 + 0.55 * Math.sqrt(rand()));
  for (let i = 1; i <= 18; i++) {
    const t = i / 18; const a = a0 + t * turns * Math.PI * 2; const lift = Math.sin(t * Math.PI) * rb * 0.7 * (rand() * 0.4 + 0.8);
    pts.push(add(C, add(add(mul(u, Math.cos(a) * rr), mul(v, Math.sin(a) * rr)), mul(g.n, lift - rb * 0.45))));
  }
  return pts;
}
/** An afro: strands go out to a rounded outline and coil tightly. */
function growAfro(c) {
  const { ev, root, nrm, rand, vol, h } = c; const Hc = c.marks.headCenter;
  const R = c.marks.headRadius * (1.1 + 0.25 * (c.L / 0.11) + 0.45 * vol); const dir0 = norm(sub(root, Hc));
  const pts = [add(root, mul(nrm, 0.001))];
  const target = add(Hc, add(mul(dir0, R), [0, R * 0.12 * Math.max(0, dir0[1]), 0]));
  const L = len(sub(target, root)) * (0.75 + 0.3 * rand()); const segs = clamp(Math.round(L / 0.004), 6, 34); const coilR = (0.003 + 0.002 * rand()) * h / 0.23;
  const T = norm(sub(target, root)); const u = norm(cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(T, u);
  const ph = rand() * 6.28;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs; const a = ph + i * 1.6; const r = coilR * smoothstep(0, 0.2, t);
    pts.push(keepOut(ev, add(add(root, mul(T, L * t)), add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))), 0.002));
  }
  return pts;
}
/** Curl a strand: a helix round its own line that grows from the root; longer hair shrinks up as it curls. */
function curlStrand(pts, curl, rand, h, lenK) {
  const n = pts.length; if (n < 3) return;
  const period = lerp(0.09, 0.016, curl) * h / 0.23; const R = lerp(0.002, 0.011, curl) * h / 0.23 * (0.6 + 0.4 * lenK);
  const ph = rand() * Math.PI * 2; let s = 0;
  // shrink the strand towards its root (curls take up length)
  const shrink = 1 / (1 + curl * 0.9); const root = pts[0];
  const orig = pts.map((p) => p.slice());
  for (let i = 1; i < n; i++) pts[i] = add(root, mul(sub(orig[i], root), lerp(1, shrink, i / (n - 1))));
  for (let i = 1; i < n; i++) {
    s += len(sub(orig[i], orig[i - 1]));
    const T = norm(sub(pts[Math.min(n - 1, i + 1)], pts[i - 1]));
    const u = norm(cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(T, u);
    const a = ph + (s / period) * Math.PI * 2; const r = R * smoothstep(0, 0.25, i / (n - 1));
    pts[i] = add(pts[i], add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r)));
  }
}

/* ---------- beards ---------- */
function growBeard(p, marks, ev, out, rand, scale) {
  const h = marks.h; const O = marks.O; const style = p.beard;
  const Lb = (0.006 + 0.075 * Math.pow((p.beardLength ?? 30) / 100, 1.4)) * h / 0.23;
  const n = Math.round(1700 * ((p.beardDensity ?? 75) / 100) * scale);
  const mY = (marks.mouth[1] - O[1]) / h, mW = marks.mouthW / h, noseY = (marks.noseTip[1] - O[1]) / h;
  const chinY = (marks.chin[1] - O[1]) / h, jawY = ((marks.jawL[1] + marks.jawR[1]) / 2 - O[1]) / h;
  const earZ = (marks.earL[2] - O[2]) / h;
  const C = add(O, [0, -0.2 * h, -0.25 * h]);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const width = 0.0045 * h / 0.23;
  // find every spot where this beard grows, then take n of them spread evenly (so a full beard reaches the neck)
  const spots = [];
  for (let i = 0; i < n * 6; i++) {
    const y = 1 - ((i + 0.5) / (n * 6)) * 2; const r = Math.sqrt(1 - y * y); const a = i * golden;
    const d = [Math.sin(a) * r, y, Math.cos(a) * r];
    if (d[2] < -0.1 || d[1] > 0.35) continue;
    const P = toSurface(ev, add(C, mul(d, 0.45 * h)));
    const X = (P[0] - O[0]) / h, Y = (P[1] - O[1]) / h, Z = (P[2] - O[2]) / h;
    if (!isFinite(X)) continue;
    const ax = Math.abs(X);
    const lips = Math.abs(Y - mY) < 0.034 && ax < mW * 0.55;
    const mustache = Y > mY + 0.018 && Y < noseY - 0.022 && ax < mW * 0.62 + 0.01 && Z > -0.02;
    const chin = Y < mY - 0.035 && Y > chinY - 0.075 && ax < 0.11 && Z > -0.08;
    const cheekLine = -0.2 - 0.05 * (1 - Math.min(1, ax / 0.2));
    const jaw = Y < cheekLine && Z > earZ + 0.04 && Y > jawY - 0.08 + 0.12 * (1 - Math.min(1, ax / 0.22)) * 0 - 0.02;
    const neck = Y < jawY && Y > chinY - 0.2 && Z > earZ + 0.06 && ax < 0.17;
    const strap = Math.abs(Y - lerp(jawY - 0.02, chinY - 0.03, 1 - Math.min(1, ax / 0.22))) < 0.03 && Z > earZ + 0.03;
    let ok = false;
    if (style === 'mustache') ok = mustache;
    else if (style === 'goatee') ok = mustache || (chin && ax < 0.075) || (ax > mW * 0.45 && ax < mW * 0.62 && Y < mY + 0.02 && Y > mY - 0.06);
    else if (style === 'short') ok = mustache || chin || jaw;
    else if (style === 'full') ok = mustache || chin || jaw || neck;
    else if (style === 'chinstrap') ok = strap || (chin && Y < chinY + 0.01);
    if (!ok || lips) continue;
    spots.push([P, X, mustache]);
  }
  const take = Math.min(n, spots.length);
  for (let k = 0; k < take; k++) {
    const [P, X, mustache] = spots[Math.floor((k + 0.5) * spots.length / take)];
    const nrm = gradAt(ev, P);
    const L = Lb * (mustache ? 0.6 : 1) * (0.75 + 0.5 * rand());
    const segs = clamp(Math.round(L / 0.004), 2, 14); const seg = L / segs;
    // beard hair grows down along the face and only a little out from it (more as it gets longer)
    const along = (Q, n, out) => { const dn = [mustache ? Math.sign(X) * 0.35 : 0, -1, 0]; const T = sub(dn, mul(n, dot(dn, n))); return norm(add(norm(T), mul(n, out))); };
    let D = along(P, nrm, 0.45); let Q = add(P, mul(nrm, 0.0008)); const pts = [Q];
    for (let k = 1; k <= segs; k++) {
      const n = gradAt(ev, Q); D = norm(add(mul(D, 0.55), mul(along(Q, n, 0.12 + 0.2 * (k / segs)), 0.45)));
      const R2 = keepOut(ev, add(Q, mul(D, seg)), 0.0012 + 0.0025 * (k / segs)); D = norm(sub(R2, Q)); Q = R2; pts.push(Q);
    }
    if ((p.hairCurl || 0) > 30) curlStrand(pts, (p.hairCurl / 100) * 0.6, rand, h, 0.4);
    out.strand(pts, width * (0.8 + 0.4 * rand()), rand(), ev, { taper: 0.3, kind: 1 });
  }
}

/* ---------- eyebrows: short hairs over the painted brow ---------- */
function growBrows(p, marks, ev, out, rand, scale) {
  // many fine hairs lying close along the skin (the painted brow underneath gives the shape). A brow starts above
  // the inner corner of the eye and ends past the outer one, about 4 cm long; it is fullest in its body, sparse
  // at the inner end (whose hairs point up) and thins out along the tail, which points out and a little down
  const h = marks.h; const thick = (p.browThick ?? 50) / 100; const n = Math.round(250 * scale * (0.5 + thick));
  const arch = (p.browArch || 0) / 100;
  for (const s of [1, -1]) {
    const B = s > 0 ? marks.browL : marks.browR; const E = s > 0 ? marks.eyeL : marks.eyeR;
    for (let i = 0; i < n; i++) {
      const t = rand() < 0.35 ? rand() : (rand() + rand()) / 2; const spread = (0.5 + thick) * (1.15 - 0.75 * t);
      const x = E[0] + s * (BROW_T0 + BROW_TL * t) * h;
      const yy = B[1] + (browArchY(t, arch) + (rand() - 0.5) * 0.024 * spread) * h;
      const P = toSurface(ev, [x, yy, B[2] + 0.04 * h]);
      if (!isFinite(P[0])) continue;
      const nrm = gradAt(ev, P);
      const up = lerp(0.6, 0.1, smoothstep(0.04, 0.3, t)) - 0.22 * smoothstep(0.6, 1, t);
      const dir = norm(add(mul(nrm, 0.06), [s * (0.35 + 0.65 * smoothstep(0, 0.3, t)), up, 0]));
      const L = (0.0042 + 0.0032 * rand()) * (t < 0.15 ? 0.8 : 1) * h / 0.23; const pts = [add(P, mul(nrm, 0.0002))];
      for (let k = 1; k <= 3; k++) pts.push(keepOut(ev, add(pts[k - 1], mul(norm(add(dir, [0, -0.1 * k, 0])), L / 3)), 0.00035));
      out.strand(pts, 0.0003 * h / 0.23, rand(), ev, { taper: 0.5, kind: 2 });
    }
  }
}
/** Where a brow runs: from BROW_T0 to BROW_T0 + BROW_TL head heights out from the eye's centre (t from 0 to 1). */
export const BROW_T0 = -0.065, BROW_TL = 0.175;
/** The brow's height above its mark at t (head heights): rising to its arch two thirds of the way out, then down. */
export function browArchY(t, arch) { const u = Math.min(1, Math.max(0, t)); return Math.sin(Math.PI * Math.pow(u, 1.5)) * (0.012 + 0.01 * arch) - 0.013 * u - 0.004; }

/* ---------- eyelashes ---------- */
function growLashes(p, marks, out) {
  const h = marks.h; const k = (p.lashLength ?? 45) / 100;
  for (const s of [1, -1]) {
    const c = add(s > 0 ? marks.eyeL : marks.eyeR, [0, 0, 0.002 * h]);
    const tz = (s * marks.tilt * Math.PI) / 180;
    for (const lower of [false, true]) {
      const th = lower ? marks.thL : marks.thU;
      const up = lower ? [Math.sin(tz) * Math.cos(th), -Math.cos(tz) * Math.cos(th), -Math.sin(th)] : [-Math.sin(tz) * Math.cos(th), Math.cos(tz) * Math.cos(th), -Math.sin(th)];
      const X = [Math.cos(tz), Math.sin(tz), 0]; let F = norm(cross(X, up)); if (F[2] < 0) F = mul(F, -1);
      const rx = marks.lidR * 1.17 + 0.006 * h, rz = marks.lidR + 0.006 * h;
      // a fringe of fine lashes: long and full above, short, fine and sparse below; they grow in small clumps,
      // and the upper ones point forward more than up, so from the front they read as a dark fringe on the lid's
      // edge, not as single ticks across the lid
      const n = lower ? 17 : 64; const L = (lower ? 0.017 : 0.048) * h * (0.4 + 0.9 * k);
      let seed = (s > 0 ? 7 : 11) + (lower ? 3 : 0); const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        const clump = Math.floor(i / 3) * 3 + 1.5; const t = (lerp(i, clump, 0.45) + 0.2 + 0.6 * rnd()) / n; const psi = lerp(lower ? 0.2 : 0.1, lower ? 0.82 : 0.9, t) * Math.PI;
        const E = add(c, add(mul(X, Math.cos(psi) * rx), mul(F, Math.sin(psi) * rz)));
        const outward = norm(sub(E, c)); const upish = mul(up, -1);
        const len0 = L * (0.5 + 0.5 * Math.sin(t * Math.PI)) * (s > 0 ? (t > 0.5 ? 1.12 : 0.88) : (t < 0.5 ? 1.12 : 0.88)) * (0.8 + 0.4 * rnd());
        const pts = [E]; let D = norm(add(add(mul(outward, lower ? 0.6 : 0.55), mul(F, lower ? 0.35 : 0.75)), mul(upish, lower ? 0.6 : 0.42)));
        for (let j = 1; j <= 4; j++) { D = norm(add(D, mul(upish, lower ? 0.08 : 0.28))); pts.push(add(pts[j - 1], mul(D, len0 / 4))); }
        out.strand(pts, (lower ? 0.00045 : 0.0013) * h, 0.5, null, { taper: 0.7, kind: 3, nrm: F });
      }
    }
  }
}

/* ---------- cards ---------- */
class Cards {
  constructor(bones, marks) {
    this.pos = []; this.nrm = []; this.uv = []; this.tan = []; this.str = []; this.si = []; this.sw = []; this.idx = []; this.count = 0;
    const bi = (n) => Math.max(0, bones.findIndex((b) => b.name === n));
    this.head = bi('head'); this.neck = bi('neck'); this.chest = bi('chest'); this.spine = bi('spine');
    this.yHead = marks.headJoint[1]; this.yNeck = marks.neckBase[1]; this.yChest = marks.chestY;
  }
  weights(P) {
    const y = P[1];
    if (y >= this.yHead) return [[this.head, 1]];
    if (y >= this.yNeck) { const t = (y - this.yNeck) / (this.yHead - this.yNeck); return [[this.head, 0.35 + 0.65 * t], [this.neck, 0.65 - 0.65 * t]]; }
    if (y >= this.yChest) { const t = (y - this.yChest) / (this.yNeck - this.yChest); return [[this.neck, 0.35 * t], [this.chest, 1 - 0.35 * t]]; }
    return [[this.chest, 0.6], [this.spine, 0.4]];
  }
  /** One strand: a ribbon along the points, lying flat over the body (its face turned out from the body). */
  strand(pts, width, rnd, ev, o = {}) {
    const n = pts.length; if (n < 2) return; const base = this.pos.length / 3;
    let along = 0; const total = pts.reduce((s, p, i) => (i ? s + len(sub(p, pts[i - 1])) : 0), 0) || 1e-6;
    const widths = []; const frames = [];
    for (let i = 0; i < n; i++) {
      const T = norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
      let N = o.nrm || (ev ? gradAt(ev, pts[i], 0.004) : [0, 0, 1]);
      let W = cross(T, N); let wl = len(W); if (wl < 1e-4) { W = cross(T, [0, 0, 1]); wl = len(W) || 1; }
      W = mul(W, 1 / wl); N = norm(cross(W, T));
      frames.push([T, N, W]); widths.push(width * lerp(1, o.taper ?? 0.35, Math.pow(i / (n - 1), 1.5)));
    }
    const sides = o.cross ? 2 : 1;
    for (let sdx = 0; sdx < sides; sdx++) {
      const b0 = this.pos.length / 3; along = 0;
      for (let i = 0; i < n; i++) {
        if (i) along += len(sub(pts[i], pts[i - 1]));
        const [T, N, W0] = frames[i]; const W = sdx ? N : W0; const Nn = sdx ? mul(W0, -1) : N;
        const v = along / total; const hw = widths[i] / 2;
        for (const side of [-1, 1]) {
          const P = add(pts[i], mul(W, side * hw));
          this.pos.push(P[0], P[1], P[2]); this.nrm.push(Nn[0], Nn[1], Nn[2]); this.uv.push(side < 0 ? 0 : 1, v);
          this.tan.push(T[0], T[1], T[2], 1); this.str.push(v, rnd, o.kind || 0);
          const w = this.weights(pts[i]); for (let k = 0; k < 4; k++) { this.si.push(w[k] ? w[k][0] : 0); this.sw.push(w[k] ? w[k][1] : 0); }
        }
        if (i) { const a = b0 + (i - 1) * 2; this.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
    }
    this.count++;
  }
  /** A band (hair tie) round a point. */
  ring(C, n, r, w, rnd) {
    const u = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), v = cross(n, u); const pts = [];
    for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2; pts.push(add(C, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r)))); }
    this.strand(pts, w, rnd, null, { taper: 1, kind: 4, nrm: n });
  }
  finish() {
    return {
      position: Float32Array.from(this.pos), normal: Float32Array.from(this.nrm), uv: Float32Array.from(this.uv), tangent: Float32Array.from(this.tan),
      strand: Float32Array.from(this.str), skinIndex: Uint16Array.from(this.si), skinWeight: Float32Array.from(this.sw), index: Uint32Array.from(this.idx), count: this.count,
    };
  }
}
