// Subject tracking off the main thread: the page only grabs frames while the video plays and sends them
// here, so playback, the progress bar and the rest of Enterprise stay smooth while this does the math (follow.js).
// Messages in:  {type:'init', w, h, fps, img: ArrayBuffer (RGBA), mask: ArrayBuffer (Float32), smart, refined, dets}
//               {type:'frame', i, img: ArrayBuffer (RGBA), det}   frames must arrive in order; det: boxes will come for it
//               {type:'boxes', i, dets: [{x, y, w, h, kind, label, score}] | null}   what the detector found on frame i
//               {type:'end'}
//               {type:'anchor-mask', i, mask: ArrayBuffer (Float32) | null}   the answer to an 'anchor' request
// Messages out: {type:'mask', i, mask: ArrayBuffer (Uint8 alpha 0..255), pending, near}  then {type:'done'}
//               {type:'anchor', i, box, points, img}   (smart: true) asks the page to re-check the shape with Smart Select
import { SubjectFollower } from './follow.js';

let follower = null, w = 0, h = 0, cur = -1;
const queue = []; let running = false, ending = false; let anchorWait = null;
const boxes = new Map(); // frame -> its boxes, or the resolver of whoever waits for them

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    w = m.w; h = m.h;
    follower = new SubjectFollower({ w, h, fps: m.fps || 10, img: new ImageData(new Uint8ClampedArray(m.img), w, h), mask: new Float32Array(m.mask), dets: m.dets || null, smart: !!m.smart, refined: !!m.refined, ask: askSmart });
  } else if (m.type === 'frame') { queue.push(m); pump(); }
  else if (m.type === 'boxes') { const r = boxes.get(m.i); if (typeof r === 'function') { boxes.delete(m.i); r(m.dets); } else boxes.set(m.i, m.dets); }
  else if (m.type === 'anchor-mask') { const r = anchorWait; anchorWait = null; r?.(m.mask ? new Float32Array(m.mask) : null); }
  else if (m.type === 'end') { ending = true; pump(); }
};
const boxesFor = (i) => new Promise((resolve) => { if (boxes.has(i)) { const d = boxes.get(i); boxes.delete(i); resolve(d); } else boxes.set(i, resolve); });
/** Smart Select runs on the page (it has the models): send it this frame, a box and who to leave out, wait for the shape. */
function askSmart(frame, box, points) {
  return new Promise((resolve) => { anchorWait = resolve; const img = frame.data.slice().buffer; self.postMessage({ type: 'anchor', i: cur, box, points, img }, [img]); });
}

async function pump() {
  if (running) return; running = true;
  try {
    while (queue.length) {
      const { i, img, det } = queue.shift(); cur = i;
      const frame = new ImageData(new Uint8ClampedArray(img), w, h);
      const dets = det ? await boxesFor(i) : null;
      const mask = await follower.step(frame, dets);
      const out = new Uint8Array(mask.length);
      for (let k = 0; k < mask.length; k++) out[k] = mask[k] * 255 + 0.5;
      self.postMessage({ type: 'mask', i, mask: out.buffer, pending: queue.length, near: follower.near }, [out.buffer]);
    }
  } catch (err) { self.postMessage({ type: 'error', message: err?.message || String(err) }); }
  running = false;
  if (ending && !queue.length) self.postMessage({ type: 'done' });
}
