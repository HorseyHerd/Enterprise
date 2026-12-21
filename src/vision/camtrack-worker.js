// Camera tracking off the main thread. The page sends frames while the video plays (and afterwards any frames
// playback skipped); this follows the image features through them and returns every frame's points.
// Messages in:  {type:'init', w, h, count, maxPoints}
//               {type:'frame', i, img}         frames in playback order (gaps allowed)
//               {type:'patch-start', i, img}   a frame that was tracked, then {type:'patch', i, img} for the
//               {type:'patch', i, img}          skipped frames after it, in order
//               {type:'end', times}             times: each frame's timestamp (relative to the clip's in-point)
// Messages out: {type:'progress', n} after each frame, then {type:'done', buffer, points} or {type:'error', message}
import { CamTracker, encodeTrack, fillGaps } from './camtrack.js';

let T = null, P = null, w = 0, h = 0, frames = [], n = 0;

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') { w = m.w; h = m.h; T = new CamTracker(w, h, { maxPoints: m.maxPoints || 260 }); frames = new Array(m.count).fill(null); n = 0; return; }
    if (m.type === 'frame') { frames[m.i] = T.push(new Uint8ClampedArray(m.img)); self.postMessage({ type: 'progress', n: ++n }); return; }
    if (m.type === 'patch-start') { P = new CamTracker(w, h); if (frames[m.i]) P.seed(new Uint8ClampedArray(m.img), frames[m.i]); else P = null; self.postMessage({ type: 'progress', n }); return; }
    if (m.type === 'patch') { if (P && !frames[m.i]) frames[m.i] = P.push(new Uint8ClampedArray(m.img), { detect: false }); self.postMessage({ type: 'progress', n: ++n }); return; }
    if (m.type === 'end') {
      fillGaps(frames);
      const buffer = encodeTrack(frames, w, h, m.times || null);
      self.postMessage({ type: 'done', buffer, points: T?.nextId || 0 }, [buffer]);
    }
  } catch (err) { self.postMessage({ type: 'error', message: err?.message || String(err) }); }
};
