// Keeps a tracked selection on the same people or animals from frame to frame.
// Every few frames Smart Select's detector reports the people, animals and objects it sees (boxes). The ones the
// selection covered on the first frame are the subject. Each of them is followed by where it was heading, its size
// and its colors (top and bottom half for people, so a white shirt and a black dress stay apart), and everyone else
// found is somewhere the selection must not spread to. The tracker (track.js) takes the result as a guide, and a
// fresh cut-out (re-anchoring) uses it to cut out only the subject.
// All boxes are {x, y, w, h} in tracker pixels (the small frames the tracker works on).

const NB = 8, NB3 = NB * NB * NB; // color bins (8 per channel) for how each one looks
const living = (k) => k === 'person' || k === 'animal';
const area = (b) => Math.max(0, b.w) * Math.max(0, b.h);
const midX = (b) => b.x + b.w / 2, midY = (b) => b.y + b.h / 2;
function inter(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const iou = (a, b) => { const i = inter(a, b); return i ? i / (area(a) + area(b) - i) : 0; };
const grow = (b, fx, fy = fx) => ({ x: b.x - b.w * fx, y: b.y - b.h * fy, w: b.w * (1 + 2 * fx), h: b.h * (1 + 2 * fy) });
const inner = (b, fx, fy) => ({ x: b.x + (b.w * (1 - fx)) / 2, y: b.y + (b.h * (1 - fy)) / 2, w: b.w * fx, h: b.h * fy });
const gap = (a, b) => Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w), a.y - (b.y + b.h), b.y - (a.y + a.h));
const inside = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
/** Could be the same one: living things stay living (the detector sometimes calls a person seen from above a dog); objects keep their name. */
const compatible = (m, d) => (m.kind === 'object' ? d.kind === 'object' && d.label === m.label : living(d.kind));

/** The part of a box inside the frame (null when too small). */
function onFrame(b, w, h) {
  const x0 = Math.max(0, b.x), y0 = Math.max(0, b.y), x1 = Math.min(w, b.x + b.w), y1 = Math.min(h, b.y + b.h);
  return x1 - x0 >= 2 && y1 - y0 >= 2 ? { ...b, x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
/** How much of a box the mask covers: {sum, n, mean}. */
function massIn(mask, w, h, b) {
  const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y)), x1 = Math.min(w, Math.ceil(b.x + b.w)), y1 = Math.min(h, Math.ceil(b.y + b.h));
  let sum = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0, i = y * w + x0; x < x1; x++, i++) { sum += mask[i]; n++; }
  return { sum, n, mean: n ? sum / n : 0 };
}
/**
 * How something looks: color histograms of the pixels in its box, weighted by the mask when there is one (exactly the
 * subject), else by an ellipse in the middle of the box (mostly the person, little background). parts: 2 = top and bottom half.
 */
function look(img, w, h, b, mask, parts) {
  const d = img.data; const out = [];
  const x0 = Math.max(0, Math.floor(b.x)), x1 = Math.min(w, Math.ceil(b.x + b.w));
  const ex = b.w * 0.42, ey = b.h * 0.47, mx = midX(b), my = midY(b);
  for (let p = 0; p < parts; p++) {
    const y0 = Math.max(0, Math.floor(b.y + (b.h * p) / parts)), y1 = Math.min(h, Math.ceil(b.y + (b.h * (p + 1)) / parts));
    const hst = new Float32Array(NB3); let tot = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x; let wt;
      if (mask) wt = mask[i]; else { const u = (x + 0.5 - mx) / ex, v = (y + 0.5 - my) / ey; wt = u * u + v * v <= 1 ? 1 : 0; }
      if (wt < 0.5) continue;
      const j = i * 4; hst[((d[j] >> 5) << 6) | ((d[j + 1] >> 5) << 3) | (d[j + 2] >> 5)] += wt; tot += wt;
    }
    if (tot >= 6) { for (let k = 0; k < NB3; k++) hst[k] /= tot; out.push(hst); } else out.push(null);
  }
  return out;
}
/** 0..1: how alike two looks are (Bhattacharyya coefficient, averaged over the parts both have). */
function likeness(a, b) {
  let s = 0, n = 0;
  for (let p = 0; p < Math.min(a.length, b.length); p++) {
    const A = a[p], B = b[p]; if (!A || !B) continue;
    let bc = 0; for (let k = 0; k < NB3; k++) if (A[k] && B[k]) bc += Math.sqrt(A[k] * B[k]);
    s += bc; n++;
  }
  return n ? s / n : 0.5;
}
/** How much of a box's width the mask reaches across (columns with some of it). */
function spanIn(mask, w, h, b) {
  const x0 = Math.max(0, Math.floor(b.x)), x1 = Math.min(w - 1, Math.ceil(b.x + b.w) - 1), y0 = Math.max(0, Math.floor(b.y)), y1 = Math.min(h - 1, Math.ceil(b.y + b.h) - 1);
  if (x1 < x0 || y1 < y0) return 0; let on = 0;
  for (let x = x0; x <= x1; x++) { let s = 0; for (let y = y0; y <= y1; y++) s += mask[y * w + x]; if (s / (y1 - y0 + 1) >= 0.08) on++; }
  return on / (x1 - x0 + 1);
}
const insideFrac = (a, b) => inter(a, b) / Math.max(1e-6, a.w * a.h);
/**
 * How the middle of a box moved between two frames (brightness a → b), searched near the move expected (px, py).
 * Returns {dx, dy} or null when the box is too small or off the picture.
 */
function shiftOf(a, b, w, h, box, px, py) {
  const q = inner(box, 0.7, 0.8);
  const x0 = Math.max(0, Math.floor(q.x)), y0 = Math.max(0, Math.floor(q.y)), x1 = Math.min(w - 1, Math.ceil(q.x + q.w)), y1 = Math.min(h - 1, Math.ceil(q.y + q.h));
  if (x1 - x0 < 3 || y1 - y0 < 3) return null;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 300)));
  const pts = []; for (let y = y0; y <= y1; y += step) for (let x = x0; x <= x1; x += step) pts.push(x, y);
  const R = Math.max(3, Math.min(14, Math.round(0.08 * Math.max(box.w, box.h)))), ix = Math.round(px), iy = Math.round(py);
  let best = null;
  for (let dy = iy - R; dy <= iy + R; dy++) for (let dx = ix - R; dx <= ix + R; dx++) {
    let s = 0, n = 0;
    for (let k = 0; k < pts.length; k += 2) {
      const x = pts[k] + dx, y = pts[k + 1] + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue;
      s += Math.abs(b[y * w + x] - a[pts[k + 1] * w + pts[k]]); n++;
    }
    if (n * 2 < pts.length * 0.5) continue;
    const c = s / n + (Math.abs(dx - px) + Math.abs(dy - py)) * 0.004; // brightness is 0..1: a small pull toward the expected move
    if (!best || c < best.c) best = { dx, dy, c };
  }
  return best;
}
/**
 * How the whole picture moved between two frames (brightness a → b): the camera turning, or a phone swung around.
 * Only places with some texture count (a plain wall or a green screen matches anywhere), and not the subject (mask),
 * which moves on its own. Returns {dx, dy, c} or null when too little of the picture has texture.
 */
function globalMotion(a, b, w, h, mask) {
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 2500))); const pts = [];
  for (let y = 1; y < h - 1; y += step) for (let x = 1; x < w - 1; x += step) {
    const i = y * w + x; if (mask && mask[i] > 0.3) continue;
    if (Math.abs(a[i + 1] - a[i - 1]) + Math.abs(a[i + w] - a[i - w]) >= 0.03) pts.push(i);
  }
  if (pts.length < 80) return null;
  const R = Math.max(4, Math.round(Math.max(w, h) * 0.08));
  const cost = (dx, dy) => {
    let s = 0, n = 0;
    for (const p of pts) { const x = (p % w) + dx, y = ((p / w) | 0) + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; s += Math.abs(b[y * w + x] - a[p]); n++; }
    return n * 2 < pts.length ? 1e9 : s / n + (dx * dx + dy * dy) * 1e-5;
  };
  let best = { dx: 0, dy: 0, c: cost(0, 0) };
  for (let dy = -R; dy <= R; dy += 3) for (let dx = -R; dx <= R; dx += 3) { const c = cost(dx, dy); if (c < best.c) best = { dx, dy, c }; }
  const c0 = best;
  for (let dy = c0.dy - 2; dy <= c0.dy + 2; dy++) for (let dx = c0.dx - 2; dx <= c0.dx + 2; dx++) { const c = cost(dx, dy); if (c < best.c) best = { dx, dy, c }; }
  return best;
}
/**
 * The middle of what moves around a box (brightness a → b), leaving out the subject where it should be (its mask
 * inside its own boxes). A person the detector missed is still seen moving: their edges change from frame to frame.
 */
function motionMid(a, b, w, h, box, mask, own) {
  const W = grow(box, 0.6, 0.2);
  const x0 = Math.max(0, Math.floor(W.x)), y0 = Math.max(0, Math.floor(W.y)), x1 = Math.min(w - 1, Math.ceil(W.x + W.w)), y1 = Math.min(h - 1, Math.ceil(W.y + W.h));
  let sw = 0, sx = 0, sy = 0, n = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x;
    if (mask && mask[i] > 0.3 && own.some((r) => inside(r, x, y))) continue;
    const e = Math.abs(b[i] - a[i]) - 0.04; if (e <= 0) continue;
    sw += e; sx += e * x; sy += e * y; n++;
  }
  return n < Math.max(12, 0.03 * box.w * box.h) ? null : { x: sx / sw, y: sy / sw };
}
function blendLook(into, from, rate) {
  for (let p = 0; p < into.length; p++) {
    if (!from[p]) continue; if (!into[p]) { into[p] = from[p]; continue; }
    const A = into[p], B = from[p]; for (let k = 0; k < NB3; k++) A[k] = A[k] * (1 - rate) + B[k] * rate;
  }
}

export class Identity {
  constructor(w, h) { this.w = w; this.h = h; this.t = 0; this.members = []; this.others = []; this.keepOK = false; this.count0 = 0; }

  /** The first frame: which found things the selection covers (the subject) and who else is there. False when nothing useful was found. */
  start(img, mask, dets) {
    const { w, h } = this; let total = 0; for (let i = 0; i < mask.length; i++) total += mask[i];
    if (total < 4) return false;
    const cand = [];
    for (const d0 of dets) {
      const d = onFrame(d0, w, h); if (!d) continue;
      const all = massIn(mask, w, h, d), core = massIn(mask, w, h, inner(d, 0.4, 0.5));
      const share = all.sum / total, span = spanIn(mask, w, h, d);
      // The selection fills the box and reaches across it: a box around two people holds the subject too, but half of it is empty.
      if ((all.mean >= 0.3 && core.mean >= 0.45 && span >= 0.6) || (share >= 0.5 && all.mean >= 0.1 && span >= 0.5)) cand.push({ d, fill: all.mean, core: core.mean });
      // Someone else: not a box that holds half the selection or more (one around nearly the whole picture, say).
      else if (living(d.kind) && core.mean < 0.3 && all.mean < 0.3 && share < 0.5) this.others.push(this.follow(d));
    }
    // Boxes inside boxes: one around two or more of them (a group) gives way to theirs; of a box and one inside it,
    // the inside one is a part (an upper body) unless the outer box is much emptier (loose around the subject and
    // someone else). Then one found twice keeps the fuller box.
    const drop = new Set();
    for (const c of cand) {
      const ins = cand.filter((o) => o !== c && insideFrac(o.d, c.d) > 0.8);
      if (ins.length >= 2) drop.add(c);
      else if (ins.length === 1) drop.add(c.fill >= 0.75 * ins[0].fill ? ins[0] : c);
    }
    const kept = cand.filter((c) => !drop.has(c)).sort((a, b) => b.fill - a.fill);
    for (const c of kept) if (!this.members.some((m) => iou(m.box, c.d) > 0.5)) this.members.push(this.follow(c.d, img, mask, c.core));
    this.count0 = this.members.length;
    // The members' boxes may only limit the selection when they hold (nearly) all of it: someone holding a long
    // pole, or a person and a bike the detector missed, is selected beyond them.
    this.keepOK = this.fits(mask);
    return this.members.length > 0 || this.others.length > 0;
  }
  /** True when the members' boxes (with a margin) hold nearly all of the mask. */
  fits(mask) {
    const { w, h } = this; if (!this.members.length) return false;
    const boxes = this.members.map((m) => grow(m.box, 0.15, 0.1)); let total = 0, inBoxes = 0;
    for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) { const v = mask[i]; if (v <= 0.02) continue; total += v; if (boxes.some((b) => inside(b, x + 0.5, y + 0.5))) inBoxes += v; }
    return total > 0 && inBoxes / total >= 0.88;
  }
  follow(d, img = null, mask = null, core0 = 0) {
    return { box: { x: d.x, y: d.y, w: d.w, h: d.h }, bt: this.t, db: { x: d.x, y: d.y, w: d.w, h: d.h }, dt: this.t, vx: 0, vy: 0, moved: false, kind: d.kind, label: d.label, miss: 0, core0,
      look: img ? look(img, this.w, this.h, d, mask, d.kind === 'person' ? 2 : 1) : null, fresh: true, app: 1 };
  }
  /** Where one is expected at frame t (default now): its last box moved along at its speed. */
  at(o, t = this.t) { const dt = Math.min(15, t - o.bt); return { x: o.box.x + o.vx * dt, y: o.box.y + o.vy * dt, w: o.box.w, h: o.box.h }; }
  /** One frame later. */
  advance() { this.t++; for (const m of this.members) m.fresh = false; }
  /**
   * Between detections, move the subject's boxes and those of everyone near it along with the picture (brightness of
   * the frame before → this frame), so a person the detector missed for a while is still known to be where they walked.
   * move: how the subject moved (the tracker's motion), or null.
   */
  drift(a, b, mask = null, move = null) {
    const { w, h } = this; const ref = this.members.map((m) => this.at(m, this.t - 1));
    let whole; // how the whole picture moved, found when first needed
    for (const o of [...this.members, ...this.others]) {
      const B = this.at(o, this.t - 1), member = this.members.includes(o);
      if (ref.length && !member && !ref.some((r) => gap(r, B) < 1.5 * Math.max(r.w, r.h))) continue; // far away: predicted is enough
      let r = shiftOf(a, b, w, h, B, o.vx, o.vy);
      // A quick camera move (a phone swung around) is more than a box's own speed explains: also look where the subject
      // went for its own boxes, and where the whole picture went for everyone else, and keep the better match.
      if (!member && whole === undefined) whole = globalMotion(a, b, w, h, mask);
      const alt = member ? move : whole;
      if (alt && Math.abs(alt.dx - o.vx) + Math.abs(alt.dy - o.vy) > 2) { const r2 = shiftOf(a, b, w, h, B, alt.dx, alt.dy); if (r2 && (!r || r2.c < r.c)) r = r2; }
      let nb = r ? { ...B, x: B.x + r.dx, y: B.y + r.dy } : B;
      if (!member) {
        // A plain patch match sticks to the floor behind a person: pull the box toward what is moving there.
        const c = motionMid(a, b, w, h, nb, mask, ref);
        if (c) {
          const R = Math.max(2, 0.08 * Math.max(nb.w, nb.h)), cl = (v) => Math.max(-R, Math.min(R, v));
          nb = { ...nb, x: nb.x + cl((c.x - midX(nb)) * 0.5), y: nb.y + cl((c.y - midY(nb)) * 0.25) };
        }
      }
      o.box = nb; o.bt = this.t;
    }
  }

  /** A frame with what the detector found on it (mask: the selection on the frame before). Returns the guide for this frame. */
  observe(img, mask, dets) {
    const { w, h } = this;
    const cands = []; for (const d0 of dets) { const d = onFrame(d0, w, h); if (d) cands.push({ d, used: false, look: null }); }
    // 0. A box around two or more of them (the detector frames a group now and then) is neither the subject nor
    //    someone else: as someone else, it would keep the selection off the subject too. (People far behind someone
    //    close to the camera are inside their box too, but much smaller: they don't count.)
    const units = [...this.members.filter((m) => m.miss <= 4).map((m) => this.at(m)), ...this.others.filter((o) => o.miss <= 2).map((o) => this.at(o))];
    for (const c of cands) if (living(c.d.kind)) units.push(c.d);
    for (const c of cands) {
      if (!living(c.d.kind)) continue;
      const A = area(c.d), held = [];
      for (const u of units) if (u !== c.d && area(u) <= 0.75 * A && area(u) >= 0.08 * A && insideFrac(u, c.d) >= 0.7 && !held.some((v) => iou(u, v) > 0.4)) held.push(u);
      if (held.length >= 2) c.used = c.group = true;
    }
    const lookOf = (c, parts) => (c.look && c.look.length === parts ? c.look : (c.look = look(img, w, h, c.d, null, parts)));
    // A box that takes in most of someone else's box is around them too (or only them): never a bigger box for the subject.
    const aroundOther = (c) => this.others.some((o) => o.miss <= 2 && insideFrac(this.at(o), c.d) >= 0.6);
    // 1. The subject: each member goes to the detection that best continues it (place, size, colors, the selection).
    const pairs = [];
    for (const m of this.members) {
      const P = this.at(m); const s = Math.max(P.w, P.h, 6);
      for (const c of cands) {
        if (c.group || !compatible(m, c.d)) continue;
        const ov = iou(P, c.d), dist = Math.hypot(midX(P) - midX(c.d), midY(P) - midY(c.d)) / s, ratio = c.d.h / Math.max(1, P.h), rw = c.d.w / Math.max(1, P.w);
        // About as big as before, or bigger around where it was expected (only the head was found before, head and
        // shoulders now that they came closer). Boxes around two of them were left out above. (A much smaller box
        // inside is usually part of them, such as the upper body, and would cut the rest off.)
        const sized = ratio >= 0.5 && ratio <= 2 && rw >= 0.55 && rw <= 1.8;
        const grown = ratio >= 0.5 && rw >= 0.55 && ratio <= 2.8 && rw <= 3.2 && insideFrac(P, c.d) >= 0.75 && !(ratio * rw > 1.6 && aroundOther(c));
        if ((ov < 0.05 && dist > 0.9) || !(sized || grown)) continue;
        const app = m.look ? likeness(m.look, lookOf(c, m.look.length)) : 0.5;
        const fill = massIn(mask, w, h, inner(c.d, 0.5, 0.6)).mean;
        const score = 0.45 * ov + 0.3 * app + 0.25 * Math.min(1, fill / Math.max(0.3, m.core0)) - 0.35 * Math.max(0, dist - 0.3) - (c.d.kind !== m.kind ? 0.05 : 0);
        if (score > 0.2) pairs.push({ m, c, score, app });
      }
    }
    pairs.sort((a, b) => b.score - a.score);
    const matched = new Set();
    for (const p of pairs) { if (matched.has(p.m) || p.c.used) continue; matched.add(p.m); p.c.used = true; this.update(p.m, p.c.d); p.m.fresh = true; p.m.app = p.app; }
    for (const m of this.members) if (!matched.has(m)) m.miss++;
    // 1b. One the detector keeps finding under another name or size (a face called a surfboard on the first frame, the
    //     head before and head and shoulders now): after two rounds without a match, the box of a person or animal
    //     around where it was expected takes over when it holds most of the selection and the selection fills a fair
    //     part of it. A thing someone holds fills little of their box; someone known as someone else is not taken.
    let total = 0; for (let i = 0; i < mask.length; i++) total += mask[i];
    let renamed = false;
    if (total >= 4) for (const m of this.members) {
      if (matched.has(m) || m.miss < 2) continue;
      const P = this.at(m); let best = null;
      for (const c of cands) {
        if (c.used || c.group || !living(c.d.kind) || (insideFrac(P, c.d) < 0.6 && iou(P, c.d) < 0.4)) continue;
        const held = massIn(mask, w, h, c.d);
        if (held.sum < 0.6 * total || held.mean < 0.2) continue;
        if (aroundOther(c) || this.others.some((o) => o.miss <= 2 && iou(this.at(o), c.d) > 0.4) || this.members.some((o) => o !== m && iou(this.at(o), c.d) > 0.3)) continue;
        if (!best || held.mean > best.fill) best = { c, fill: held.mean };
      }
      if (!best) continue;
      best.c.used = true; matched.add(m); renamed = true;
      Object.assign(m, this.follow(best.c.d, img, mask, massIn(mask, w, h, inner(best.c.d, 0.4, 0.5)).mean));
    }
    if (renamed) this.keepOK = this.fits(mask);
    this.members = this.members.filter((m) => m.miss <= 12); // gone for a while (left the picture): may be found again below
    // 2. Something the selection holds that no member explains, just after the start (the detector missed it on the
    //    first frame): it is part of the subject. With no members at all yet, everything held on the first sighting
    //    counts. Later on, the selection may have spread onto a neighbor: that never makes them part of the subject.
    for (const c of cands) c.cover = massIn(mask, w, h, inner(c.d, 0.4, 0.5)).mean;
    const first = this.count0 === 0; let active = this.members.filter((m) => m.miss <= 4).length;
    for (const c of cands) {
      if (c.used || !(first || (this.t <= 5 && active < this.count0))) continue;
      if (c.cover >= 0.6 && massIn(mask, w, h, c.d).mean >= 0.3 && !this.members.some((m) => iou(this.at(m), c.d) > 0.3)) { c.used = true; this.members.push(this.follow(c.d, img, mask, c.cover)); active++; }
    }
    if (first && this.members.length) { this.count0 = this.members.length; this.keepOK = this.fits(mask); } // found late
    // 3. Everyone else: followed too, so their boxes move along between detections. While a member went unmatched, a
    //    box the selection holds (or that holds half the selection) may be that member (the detector and the tracker
    //    disagree): it is not called someone else.
    const allMatched = this.members.length > 0 && this.members.every((m) => m.miss === 0);
    const holds = (c) => total >= 4 && massIn(mask, w, h, c.d).sum >= 0.5 * total;
    const rest = cands.filter((c) => !c.used && (living(c.d.kind) || this.members.some((m) => m.kind === 'object' && m.label === c.d.label)) && (allMatched || (c.cover < 0.3 && !holds(c))));
    const op = [];
    for (const o of this.others) { const P = this.at(o); for (const c of rest) { const v = iou(P, c.d); if (v > 0.15) op.push({ o, c, v }); } }
    op.sort((a, b) => b.v - a.v); const om = new Set();
    for (const p of op) { if (om.has(p.o) || p.c.used) continue; om.add(p.o); p.c.used = true; this.update(p.o, p.c.d); }
    for (const o of this.others) if (!om.has(o)) o.miss++;
    // The detector misses people now and then (from above, half hidden): keep moving them along for a while.
    this.others = this.others.filter((o) => o.miss <= 5);
    for (const c of rest) if (!c.used) this.others.push(this.follow(c.d));
    const g = this.guide();
    // 4. Keep learning how the subject looks (lighting, turning around), but not while someone else overlaps it.
    if (!g.crossing) for (const m of this.members) if (m.fresh && m.app > 0.45 && m.look) blendLook(m.look, look(img, w, h, m.box, mask, m.look.length), 0.15);
    return g;
  }
  update(o, d) {
    const dt = Math.max(1, this.t - o.dt); // speed from detection to detection
    let vx = (midX(d) - midX(o.db)) / dt, vy = (midY(d) - midY(o.db)) / dt;
    const lim = Math.max(1, 0.2 * Math.max(d.w, d.h)); vx = Math.max(-lim, Math.min(lim, vx)); vy = Math.max(-lim, Math.min(lim, vy));
    const k = o.moved && dt <= 8 ? 0.5 : 1; // detector boxes wobble a little: average the speed
    o.vx = o.vx * (1 - k) + vx * k; o.vy = o.vy * (1 - k) + vy * k; o.moved = true;
    o.box = { x: d.x, y: d.y, w: d.w, h: d.h }; o.bt = this.t; o.db = o.box; o.dt = this.t; o.miss = 0;
  }

  /**
   * Where the subject may be and where it must not spread to, this frame:
   * keep: the members' boxes with a margin (null when they can't limit it), avoid: everyone else's boxes,
   * members: the members' boxes, own: those and the ones the detector hasn't confirmed for a while (they move
   * along with the subject: what lies in them is never taken away as someone else's), crossing: someone else
   * overlaps the subject, near: someone else is close by.
   */
  guide() {
    const mem = this.members.filter((m) => m.miss <= 4), oth = this.others.filter((o) => o.miss <= 5);
    const mb = mem.map((m) => this.at(m)), ob = oth.map((o) => this.at(o));
    // A tight margin right after the detector saw it; wider the longer it has only been predicted.
    const keep = this.keepOK && mb.length ? mem.map((m, k) => { const dt = Math.min(10, this.t - m.dt); return grow(mb[k], 0.06 + 0.015 * dt + 0.05 * m.miss, 0.05 + 0.01 * dt + 0.04 * m.miss); }) : null;
    let crossing = false, near = false;
    for (const a of mb) for (const b of ob) {
      if (inter(a, b) > 0.08 * Math.min(area(a), area(b))) crossing = true;
      if (gap(a, b) < 0.6 * Math.max(a.w, b.w)) near = true;
    }
    return { keep, avoid: ob.map((b) => grow(b, -0.06)), members: mb, own: this.members.map((m) => this.at(m)), crossing, near: near || crossing };
  }

  /** How a mask fits the guide: bleed = share of it on someone else; missing = a member found on this frame has almost none of it. */
  check(mask, g) {
    const { w, h } = this; let total = 0; for (let i = 0; i < mask.length; i++) total += mask[i];
    if (total < 1) return { bleed: 0, missing: this.members.some((m) => m.fresh) };
    const mem = (g.own || g.members).map((b) => grow(b, 0.04)); let out = 0;
    for (const a of g.avoid) {
      const x0 = Math.max(0, Math.floor(a.x)), y0 = Math.max(0, Math.floor(a.y)), x1 = Math.min(w, Math.ceil(a.x + a.w)), y1 = Math.min(h, Math.ceil(a.y + a.h));
      for (let y = y0; y < y1; y++) for (let x = x0, i = y * w + x0; x < x1; x++, i++) if (mask[i] > 0.02 && !mem.some((b) => inside(b, x + 0.5, y + 0.5))) out += mask[i];
    }
    const missing = this.members.some((m) => m.fresh && massIn(mask, w, h, inner(m.box, 0.4, 0.5)).mean < 0.35 * Math.max(0.3, m.core0));
    return { bleed: Math.min(1, out / total), missing };
  }

  /**
   * The mask with everything on someone else, or far outside the subject's boxes, taken out. Without the subject's
   * own boxes to go by, someone else's box never takes away (nearly) all of the shape: then the guess of where they
   * are is what went wrong (their box was moved along onto the subject between detections).
   */
  gate(mask, g) {
    const { w, h } = this; const out = Float32Array.from(mask);
    const mem = (g.own || g.members).map((b) => grow(b, 0.04));
    if (g.keep) {
      const far = g.keep.map((b) => grow(b, 0.08));
      for (let y = 0; y < h; y++) for (let x = 0, i = y * w; x < w; x++, i++) if (out[i] > 0 && !far.some((b) => inside(b, x + 0.5, y + 0.5))) out[i] = 0;
    }
    let total = 0, gone = 0; for (let i = 0; i < out.length; i++) total += out[i];
    for (const a of g.avoid) {
      const x0 = Math.max(0, Math.floor(a.x)), y0 = Math.max(0, Math.floor(a.y)), x1 = Math.min(w, Math.ceil(a.x + a.w)), y1 = Math.min(h, Math.ceil(a.y + a.h));
      for (let y = y0; y < y1; y++) for (let x = x0, i = y * w + x0; x < x1; x++, i++) if (out[i] > 0 && !mem.some((b) => inside(b, x + 0.5, y + 0.5))) { gone += out[i]; out[i] = 0; }
    }
    if (!g.keep && total > 0 && gone > 0.9 * total) return Float32Array.from(mask);
    return out;
  }

  /**
   * What to cut out afresh: one box per member (overlapping members together), each with points on anyone else
   * inside it that the cut-out must leave out. null when the members can't say (then the tracked shape's own bounds are used).
   */
  anchors(g) {
    const boxes = g.members.length ? g.members : g.own || []; // none confirmed lately (the shape was lost): the unconfirmed ones
    if (!this.keepOK || !boxes.length) return null;
    const { w, h } = this; const groups = [];
    for (const b of boxes.map((m) => grow(m, 0.08, 0.06))) {
      const hit = groups.find((x) => inter(x, b) > 0.15 * Math.min(area(x), area(b)));
      if (hit) { const x0 = Math.min(hit.x, b.x), y0 = Math.min(hit.y, b.y), x1 = Math.max(hit.x + hit.w, b.x + b.w), y1 = Math.max(hit.y + hit.h, b.y + b.h); Object.assign(hit, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); }
      else groups.push({ ...b });
    }
    const mem = boxes.map((b) => grow(b, 0.05));
    return groups.map((b0) => {
      const box = onFrame(b0, w, h); if (!box) return null;
      const points = [];
      for (const a of g.avoid) {
        if (!inter(a, box)) continue;
        // The point of the other one inside this box that is farthest from the subject.
        const q = inner(a, 0.6, 0.7); let best = null, bd = 0;
        for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 5; gx++) {
          const x = q.x + (q.w * (gx + 0.5)) / 5, y = q.y + (q.h * (gy + 0.5)) / 5;
          if (!inside(box, x, y) || mem.some((m) => inside(m, x, y))) continue;
          const d = Math.min(...mem.map((m) => Math.hypot(Math.max(m.x - x, 0, x - m.x - m.w), Math.max(m.y - y, 0, y - m.y - m.h))));
          if (d > bd) { bd = d; best = { x, y }; }
        }
        if (best) points.push(best);
      }
      return { box, points: points.slice(0, 4) };
    }).filter(Boolean);
  }
  get near() { return this.guide().near; }
}
