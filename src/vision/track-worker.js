// Subject tracking off the main thread: the page only grabs frames while the video plays and sends them
// here, so playback, the progress bar and the rest of Enterprise stay smooth while this does the math.
// Messages in:  {type:'init', w, h, fps, img: ArrayBuffer (RGBA), mask: ArrayBuffer (Float32), smart, refined}
//               {type:'frame', i, img: ArrayBuffer (RGBA)}    frames must arrive in order
//               {type:'end'}
//               {type:'anchor-mask', i, mask: ArrayBuffer (Float32) | null}   the answer to an 'anchor' request
// Messages out: {type:'mask', i, mask: ArrayBuffer (Uint8 alpha 0..255), pending}  then {type:'done'}
//               {type:'anchor', i, box, img}   (smart: true) asks the page to re-check the shape with Smart Select
import { MaskTracker, maskIoU } from './track.js';
import { selectObject } from './segment.js';

let tracker = null, w = 0, h = 0, fps = 10, sinceAnchor = 0, smart = false, refined = false;
const queue = []; let running = false, ending = false; let anchorWait = null;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    w = m.w; h = m.h; fps = m.fps || 10; sinceAnchor = 0; smart = !!m.smart; refined = !!m.refined;
    tracker = new MaskTracker(w, h); tracker.init(new ImageData(new Uint8ClampedArray(m.img), w, h), new Float32Array(m.mask));
  } else if (m.type === 'frame') { queue.push(m); pump(); }
  else if (m.type === 'anchor-mask') { const r = anchorWait; anchorWait = null; r?.(m.mask ? new Float32Array(m.mask) : null); }
  else if (m.type === 'end') { ending = true; pump(); }
};
/** Smart Select runs on the page (it has the models): send it this frame and a box, wait for the shape. */
function askSmart(i, frame, box) {
  return new Promise((resolve) => { anchorWait = resolve; const img = frame.data.slice().buffer; self.postMessage({ type: 'anchor', i, box, img }, [img]); });
}

async function pump() {
  if (running) return; running = true;
  try {
    while (queue.length) {
      const { i, img } = queue.shift();
      const frame = new ImageData(new Uint8ClampedArray(img), w, h);
      let { mask, confidence, lost } = tracker.step(frame);
      // Re-anchor with the full segmentation every ~2 s, or as soon as the tracker is unsure.
      if (++sinceAnchor >= (smart ? fps : fps * 2) || lost || confidence < 0.55) {
        const box = boundsOf(mask);
        if (box) {
          let fresh = smart ? await askSmart(i, frame, box) : null; const fromSmart = !!fresh;
          fresh ||= (await selectObject(frame, { box, points: [{ x: box.x + box.w / 2, y: box.y + box.h / 2, positive: true }], work: 320 })).mask;
          // A shape picked with Smart Select is only replaced by the quick re-check when they mostly agree.
          if (lost || maskIoU(fresh, mask) > (fromSmart ? 0.3 : refined ? 0.6 : 0.45)) { tracker.reset(frame, fresh); mask = fresh; }
        }
        sinceAnchor = 0;
      }
      const out = new Uint8Array(mask.length);
      for (let k = 0; k < mask.length; k++) out[k] = mask[k] * 255 + 0.5;
      self.postMessage({ type: 'mask', i, mask: out.buffer, pending: queue.length }, [out.buffer]);
    }
  } catch (err) { self.postMessage({ type: 'error', message: err?.message || String(err) }); }
  running = false;
  if (ending && !queue.length) self.postMessage({ type: 'done' });
}

function boundsOf(mask) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0, bh = y1 - y0;
  return { x: Math.max(0, x0 - bw * 0.12), y: Math.max(0, y0 - bh * 0.12), w: Math.min(w, bw * 1.24), h: Math.min(h, bh * 1.24) };
}
