// Follows a selected subject through the frames of a video, one frame at a time:
//  - the fast tracker (track.js) carries the shape from frame to frame;
//  - when the detector's boxes for a frame come (every few frames), identity.js matches the selected people and
//    animals to them, so the shape stays on the same ones and off everyone else;
//  - now and then, or as soon as something looks wrong, a fresh cut-out re-anchors the shape: Smart Select on the
//    page when it is fast enough (ask), else the built-in segmenter, both told who to leave out.
// Used by the tracking worker (track-worker.js) and, without workers, on the page itself (ai-video.js).
import { MaskTracker, maskIoU } from './track.js';
import { Identity } from './identity.js';
import { selectObject } from './segment.js';
import { luminance } from './core.js';

export class SubjectFollower {
  /**
   * w, h: frame size; img: the first frame (ImageData); mask: its shape (0..1); dets: what the detector found on it
   * (tracker pixels) or null; smart: re-check shapes with Smart Select through ask(img, box, negativePoints) → mask | null;
   * refined: the first shape was exact (picked with Smart Select), so a rough re-check must agree more to replace it.
   */
  constructor({ w, h, fps = 10, img, mask, dets = null, smart = false, refined = false, ask = null }) {
    Object.assign(this, { w, h, fps, smart, refined, ask, since: 0 });
    this.tracker = new MaskTracker(w, h); this.tracker.init(img, mask);
    this.id = null;
    if (dets) { const id = new Identity(w, h); if (id.start(img, mask, dets)) this.id = id; }
    this.near = !!this.id?.near;
    this.lum = this.id ? luminance(img.data, w * h) : null;
  }

  /** The next frame (dets: the detector's boxes on it, or null between detections). Resolves with its 0..1 mask. */
  async step(img, dets = null) {
    const id = this.id; let g = null;
    // How the subject moved since the frame before (the tracker follows it): its boxes move along with it, also when
    // the camera swings around faster than they could be followed on their own.
    const lum = luminance(img.data, this.w * this.h), move = this.tracker.motion(this.tracker.lum, lum, this.tracker.mask);
    if (id) {
      id.advance();
      id.drift(this.lum, lum, this.tracker.mask, move); this.lum = lum;
      g = dets ? id.observe(img, this.tracker.mask, dets) : id.guide();
    }
    let { mask, confidence, lost } = this.tracker.step(img, g, move, lum);
    let chk = null;
    if (g) {
      chk = id.check(mask, g);
      if (chk.bleed > 0.03) { mask = id.gate(mask, g); this.tracker.setMask(mask); } // whatever spread onto someone else goes
    }
    // Re-anchor every second or two, or at once when the shape looks wrong. A fix for something that looked wrong
    // doesn't put off the regular one: a shape that slowly lost a part (the head) can look right and be taken.
    const wrong = lost || confidence < 0.55 || (chk && dets && (chk.bleed > 0.08 || chk.missing));
    const due = ++this.since >= (this.smart ? this.fps : this.fps * 2);
    if (due || wrong) {
      if (due) this.since = 0;
      const r = await this.recut(img, mask, g);
      const ok = r && this.accept(r, mask, lost, chk, g);
      if (ok) { this.tracker.reset(img, r.mask); mask = r.mask; }
    }
    this.near = !!g?.near;
    return mask;
  }

  /** A fresh cut-out of the subject on this frame: per member box when the guide knows them, else around the tracked shape. */
  async recut(img, mask, g) {
    const parts = (g && this.id.anchors(g)) || [{ box: boundsOf(mask, this.w, this.h), points: [] }];
    let out = null, fromSmart = false;
    for (const a of parts) {
      if (!a.box) continue;
      let m = this.smart && this.ask ? await this.ask(img, a.box, a.points) : null;
      if (m) fromSmart = true;
      else {
        const center = { x: a.box.x + a.box.w / 2, y: a.box.y + a.box.h / 2, positive: true };
        m = (await selectObject(img, { box: a.box, points: [center, ...a.points.map((p) => ({ x: p.x, y: p.y, positive: false }))], work: 320 })).mask;
      }
      // Several members: only keep cut-outs where the tracker also has the subject (a box can hold someone who
      // only now stepped out from behind the subject).
      if (parts.length > 1 && agreeIn(m, mask, a.box, this.w, this.h) < 0.25) continue;
      if (!out) out = Float32Array.from(m); else for (let i = 0; i < out.length; i++) if (m[i] > out[i]) out[i] = m[i];
    }
    if (!out) return null;
    return { mask: g ? this.id.gate(out, g) : out, fromSmart };
  }

  /** Take the fresh cut-out over the tracked shape? */
  accept(r, mask, lost, chk, g) {
    if (lost || !mask.some((v) => v > 0.5)) return true; // lost, or nothing is left of the shape
    if (chk && g) {
      const c2 = this.id.check(r.mask, g);
      // The tracker lost one of them; the cut-out has it back (and doesn't take in anyone else).
      if (chk.missing && !c2.missing) return c2.bleed <= chk.bleed + 0.03 && maskIoU(r.mask, mask) > 0.2;
      if (chk.bleed - c2.bleed > 0.05) return maskIoU(r.mask, this.id.gate(mask, g)) > 0.15;
    }
    // A shape picked with Smart Select is only replaced by a rough re-check when they mostly agree.
    return maskIoU(r.mask, mask) > (r.fromSmart ? 0.3 : this.refined ? 0.6 : 0.45);
  }
}

/** The box around a mask's selected part, 12% bigger on each side (null when empty). */
export function boundsOf(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0, bh = y1 - y0;
  return { x: Math.max(0, x0 - bw * 0.12), y: Math.max(0, y0 - bh * 0.12), w: Math.min(w, bw * 1.24), h: Math.min(h, bh * 1.24) };
}
/** Overlap (IoU) of two masks inside a box. */
function agreeIn(a, b, box, w, h) {
  const x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y)), x1 = Math.min(w, Math.ceil(box.x + box.w)), y1 = Math.min(h, Math.ceil(box.y + box.h));
  let i = 0, u = 0;
  for (let y = y0; y < y1; y++) for (let x = x0, k = y * w + x0; x < x1; x++, k++) { const p = a[k] > 0.5, q = b[k] > 0.5; if (p && q) i++; if (p || q) u++; }
  return u ? i / u : 0;
}
