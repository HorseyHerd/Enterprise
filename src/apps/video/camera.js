// Camera tracking for Enterprise Effects (and Stabilize in Enterprise Video). Follows the shot's motion so text,
// images and video can be pinned to a flat surface in the scene, keeping its perspective as the camera moves,
// and so shaky footage can be steadied. The point tracking runs in a background worker (vision/camtrack-worker.js).
import { h, uid, clamp, makeCanvas } from '../../core/dom.js';
import { button, iconBtn, toggle, section, toast, progress, slider } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { videoFor, seekFrame, captureByPlayback } from './ai-video.js';
import { decodeTrack, solvePlane, solveStabilize, rescale3, apply3, inv3 } from '../../vision/camtrack.js';
import { packRows, frameIndex } from './motion.js';
import { clipEnd, makeClip, findGap, probeMedia } from './sequence.js';
import { TEXT_STYLES } from './engine.js';

/* ---------- Track data (all points of every frame), decoded once per asset ---------- */
const cache = new Map();
export async function loadTrack(project, assetId) {
  const hit = cache.get(assetId); if (hit) return hit;
  const p = (async () => { const b = await project.assets.blob(assetId); return b ? decodeTrack(await b.arrayBuffer()) : null; })().catch(() => null);
  cache.set(assetId, p); const t = await p; if (t) cache.set(assetId, t); else cache.delete(assetId); return t;
}
const trackNow = (assetId) => { const t = cache.get(assetId); return t && !(t instanceof Promise) ? t : null; };
const srcTimeAt = (c, t) => (c.in || 0) + clamp(t - c.start, 0, c.dur - 1e-3) * (c.speed || 1);
/** Each analyzed frame's timestamp, relative to the clip's in-point (older tracks: the analysis grid). */
const timesOf = (track, cam) => track.times || Float64Array.from({ length: track.count }, (_, i) => i / cam.fps);

/* ---------- Analysis ---------- */
/** Tracks the camera motion of a video clip. Stores every frame's points in a hidden asset; returns clip.camera. */
export async function trackCamera(E, clip) {
  if (clip?.type !== 'video') { toast('Camera tracking works on video clips.', { kind: 'warn' }); return null; }
  const project = E.ctx.project; const p = progress({ title: 'Tracking the camera…' });
  const started = performance.now(); let worker = null;
  try {
    const v = await videoFor(project, clip.assetId); const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw) throw new Error('This video could not be decoded for tracking.');
    const s = Math.min(1, 640 / Math.max(vw, vh)); const w = Math.max(16, Math.round(vw * s)), hh = Math.max(16, Math.round(vh * s));
    const fps = clamp(Math.round(E.seq.fps || 30), 10, 30);
    const start = clip.in || 0, end = start + clip.dur * (clip.speed || 1);
    const count = Math.max(2, Math.ceil((end - start) * fps));
    const at = (i) => Math.min(end - 0.25 / fps, start + (i + 0.3) / fps);
    const cv = makeCanvas(w, hh); const cx = cv.getContext('2d', { willReadFrequently: true });
    const grab = () => { cx.drawImage(v, 0, 0, w, hh); return cx.getImageData(0, 0, w, hh); };

    worker = new Worker(new URL('../../vision/camtrack-worker.js', import.meta.url), { type: 'module' });
    let done = 0, sent = 0, failed = null, finish = null, drain = null, shown = 0;
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') {
        done = m.n; const t = performance.now();
        if (t - shown > 250) { shown = t; p.set(Math.min(0.99, done / count), `Frame ${Math.min(done, count)} of ${count}`); }
        if (drain && sent - done < 6) { const d = drain; drain = null; d(); }
      } else if (m.type === 'done') finish?.(m);
      else if (m.type === 'error') { failed = new Error(m.message); finish?.(null); drain?.(); }
    };
    worker.onerror = (e) => { failed = new Error(e.message || 'The tracking worker stopped.'); e.preventDefault?.(); finish?.(null); drain?.(); };
    worker.postMessage({ type: 'init', w, h: hh, count, maxPoints: 260 });
    const post = async (type, i, img, pauseWhile = (fn) => fn()) => {
      if (failed) throw failed;
      worker.postMessage({ type, i, img: img.data.buffer }, [img.data.buffer]); sent++;
      if (sent - done > 24) await pauseWhile(() => new Promise((r) => { drain = r; })); // the worker is behind: wait
    };

    // Each analyzed frame's timestamp (which frame of the video it really is), so motion matches frames exactly.
    const times = new Float64Array(count).fill(NaN); let step = Infinity, prevT = null;
    const onTime = (t) => { if (prevT != null && t - prevT > 0.002) step = Math.min(step, t - prevT); prevT = t; };
    const shownAt = async (t) => (await seekFrame(v, t)) ?? NaN;
    // 1) Play the clip and hand frames over as they are shown (fast: no seeking).
    const have = new Uint8Array(count); let last = 0;
    times[0] = await shownAt(at(0)); await post('frame', 0, grab()); have[0] = 1;
    await captureByPlayback(v, { start, end, fps, count, grab, rate: 1.5, maxRate: 4, onTime, cancelled: () => p.cancelled, onFrame: async (img, i, pauseWhile, t) => { have[i] = 1; last = i; times[i] = t; await post('frame', i, img, pauseWhile); } });
    if (p.cancelled) return null;
    // 2) If playback stopped early, read the rest by seeking.
    for (let i = last + 1; i < count; i++) { if (p.cancelled) return null; times[i] = await shownAt(at(i)); await post('frame', i, grab()); have[i] = 1; }
    // 3) Frames playback skipped: fetch them exactly and track on from the frame before, so shake is not lost.
    for (let i = 1; i < count; i++) {
      if (have[i]) continue; let j = i; while (j < count && !have[j]) j++;
      if (p.cancelled) return null;
      const pf = times[i - 1]; const again = await shownAt(Number.isFinite(pf) ? pf + 0.002 : at(i - 1));
      if (Number.isFinite(pf) && Number.isFinite(again) && Math.abs(again - pf) > 1e-3) { i = j; continue; } // can't show that frame again: interpolate the gap
      await post('patch-start', i - 1, grab());
      for (let k = i; k < j; k++) { times[k] = await shownAt(at(k)); await post('patch', k, grab()); }
      i = j;
    }
    // Timestamps the browser did not report: the middle of the frame the analysis asked for.
    for (let i = 0; i < count; i++) if (!Number.isFinite(times[i])) times[i] = at(i) - 0.5 / fps;
    for (let i = 1; i < count; i++) { if (times[i] < times[i - 1]) times[i] = times[i - 1]; else if (times[i] - times[i - 1] > 0.002) step = Math.min(step, times[i] - times[i - 1]); }
    const frameDur = Number.isFinite(step) ? Math.round(step * 1e5) / 1e5 : Math.round(1e5 / fps) / 1e5; // the video's own frame length
    const rel = Float64Array.from(times, (t) => t - start);
    const res = await new Promise((r) => { finish = r; worker.postMessage({ type: 'end', times: rel }); });
    if (failed || !res) throw failed || new Error('Camera tracking failed.');

    const rec = await project.assets.add(new Blob([res.buffer], { type: 'application/octet-stream' }), { name: 'Camera track', type: 'data', internal: true });
    cache.set(rec.id, decodeTrack(res.buffer));
    E.edit('Track camera', () => { clip.camera = { assetId: rec.id, fps, start, count, frameDur, w, h: hh, vw, vh, points: res.points, show: true }; });
    const secs = (performance.now() - started) / 1000;
    toast(`Camera tracked in ${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s. Pin text or an image to a surface, or stabilize the shot (right panel).`, { kind: 'ok', ms: 6500 });
    return clip.camera;
  } catch (e) { toast(e.message, { kind: 'error' }); return null; }
  finally { worker?.terminate(); p.close(); }
}

/* ---------- Stabilize ---------- */
/** Steadies a clip (tracking its camera first if needed). smooth: seconds of motion smoothing. */
export async function stabilizeClip(E, clip, { smooth } = {}) {
  if (clip?.type !== 'video') { toast('Stabilizing works on video clips.', { kind: 'warn' }); return null; }
  if (!clip.camera?.assetId && !(await trackCamera(E, clip))) return null;
  const project = E.ctx.project; const track = await loadTrack(project, clip.camera.assetId);
  if (!track) { toast('The camera track is missing. Track the camera again.', { kind: 'warn' }); return null; }
  const sm = smooth ?? clip.stab?.smooth ?? 0.6;
  const res = solveStabilize(track, { smooth: sm, fps: clip.camera.fps });
  const cam = clip.camera;
  const data = packRows(res.K.map((m) => rescale3(m, 1 / track.w, 1 / track.h)), 'affine', timesOf(track, cam));
  const rec = await project.assets.add(new Blob([data.buffer], { type: 'application/octet-stream' }), { name: 'Stabilization', type: 'data', internal: true });
  E.edit('Stabilize', () => { clip.stab = { assetId: rec.id, fps: cam.fps, start: cam.start, count: track.count, frameDur: cam.frameDur, zoom: Math.round(res.zoom * 1e4) / 1e4, autoZoom: clip.stab?.autoZoom ?? true, smooth: sm, on: true }; });
  return clip.stab;
}

/* ---------- Pin to a surface ---------- */
/**
 * Pins something to the flat surface outlined by quad (4 [x, y] corners in timeline pixels, y down) in the
 * footage at the playhead. what: 'text', { assetId } (image/video from the library) or { clipId } (existing clip).
 */
export async function pinToSurface(E, footage, quad, what) {
  const project = E.ctx.project; const cam = footage?.camera;
  if (!cam?.assetId) { toast('Track the camera of that clip first.', { kind: 'warn' }); return null; }
  const track = await loadTrack(project, cam.assetId); if (!track) { toast('The camera track is missing. Track the camera again.', { kind: 'warn' }); return null; }
  const s = E.seq, t = E.engine.time, srcT = srcTimeAt(footage, t);
  const times = timesOf(track, cam);
  const ref = clamp(frameIndex(track.times, cam.start, cam.fps, srcT, E.engine.shownFrame(footage)), 0, track.count - 1), refT = cam.start + times[ref];
  // Where the footage sits in the frame right now (the user drew the box on this). Kept with the pin, so the pin
  // stays on the surface if the footage is later moved, scaled or stabilized.
  const lref = clamp((refT - (footage.in || 0)) / (footage.speed || 1), 0, footage.dur - 1e-3);
  const P0 = E.engine.sourcePixels(footage, lref, refT, null); const Pi = inv3(P0); if (!Pi) return null;
  const place = P0.map((v, i) => (i % 3 === 0 ? v / s.w : i % 3 === 1 ? v / s.h : v));
  const q = []; for (const [x, y] of quad) { const [u, v] = apply3(Pi, x, s.h - y); q.push(u * track.w, v * track.h); }
  const sol = solvePlane(track, ref, q);
  const data = packRows(sol.H.map((m) => rescale3(m, 1 / track.w, 1 / track.h)), 'homography', times);
  const rec = await project.assets.add(new Blob([data.buffer], { type: 'application/octet-stream' }), { name: 'Surface track', type: 'data', internal: true });
  const follow = { clipId: footage.id, assetId: rec.id, fps: cam.fps, start: cam.start, count: track.count, frameDur: cam.frameDur, ref: refT, place };
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  let target = null;
  if (what?.clipId) {
    target = s.clips.find((c) => c.id === what.clipId); if (!target) return null;
    E.edit('Pin to surface', () => { target.follow = follow; });
  } else {
    let clip;
    if (what === 'text') {
      const size = Math.round(clamp(Math.min(box.h * 0.5, (box.w / 5.5) * 1.6) * (1080 / s.h), 18, 400));
      const st = TEXT_STYLES[0];
      clip = makeClip('text', { name: 'Pinned text', text: { ...st.text, content: 'Your text', size, x: (box.x + box.w / 2) / s.w, y: (box.y + box.h / 2) / s.h, align: 'center' }, anim: { in: 'fade', out: 'fade', inDur: 0.4, outDur: 0.4 }, fit: 'none' });
    } else if (what?.assetId) {
      const a = project.assets.get(what.assetId); if (!a) return null; const info = await probeMedia(project, a);
      const fit = Math.min(s.w / (info.w || s.w), s.h / (info.h || s.h)); const fw = (info.w || s.w) * fit, fh = (info.h || s.h) * fit;
      clip = makeClip(a.type === 'video' ? 'video' : 'image', { assetId: a.id, name: a.name.replace(/\.\w+$/, ''), fit: 'contain', transform: { x: Math.round(box.x + box.w / 2 - s.w / 2), y: Math.round(box.y + box.h / 2 - s.h / 2), scale: Math.round(Math.min(box.w / fw, box.h / fh) * 1000) / 1000, rotation: 0, opacity: 1 } });
      if (a.type === 'video') clip.dur = Math.min(footage.dur, info.duration || footage.dur);
    } else return null;
    clip.start = footage.start; if (clip.type !== 'video') clip.dur = footage.dur; clip.follow = follow;
    E.edit('Pin to surface', (sq) => {
      const i = sq.tracks.findIndex((tr) => tr.id === footage.track); let tr = null;
      for (let k = i + 1; k < sq.tracks.length && !tr; k++) { const c = sq.tracks[k]; if (c.kind === 'video' && !c.locked && findGap(sq, c.id, clip.start, clip.dur) === clip.start) tr = c; }
      if (!tr) { tr = { id: uid('v'), kind: 'video', name: 'Pinned' }; sq.tracks.splice(i + 1, 0, tr); }
      clip.track = tr.id; sq.clips.push(clip); sq.selection = [clip.id];
    });
    target = clip;
  }
  if (sol.points < 6) toast('That surface has little detail to follow, so the pinned element may slide. A larger box, or a surface with more texture, tracks better.', { kind: 'warn', ms: 7000 });
  else toast(what === 'text' ? 'Text pinned to the surface. Type your text on the right; it keeps its place as the camera moves.' : 'Pinned to the surface. It keeps its place and perspective as the camera moves.', { kind: 'ok', ms: 5500 });
  E.engine.requestRender();
  return target;
}

/* ---------- Drawing the track points on the preview ---------- */
function inQuad(q, x, y) { let inside = false; for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = q[i], [xj, yj] = q[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; }
/** Track points of a camera-tracked clip at the playhead. quad (timeline pixels) highlights the points inside. */
export function drawTrackPoints(E, x, overlay, clip, { quad = null, redraw } = {}) {
  const cam = clip?.camera; if (!cam?.assetId) return 0;
  const track = trackNow(cam.assetId); if (!track) { loadTrack(E.ctx.project, cam.assetId).then((t) => t && redraw?.()); return 0; }
  const t = E.engine.time; if (t < clip.start || t >= clipEnd(clip)) return 0;
  const srcT = srcTimeAt(clip, t); const idx = frameIndex(track.times, cam.start, cam.fps, srcT, E.engine.shownFrame(clip)); if (idx < 0 || idx >= track.count) return 0;
  const s = E.seq, k = overlay.width / s.w, P = E.engine.sourcePixels(clip, t - clip.start, srcT), fr = track.frames[idx];
  const r = 3.2 * devicePixelRatio; let inside = 0;
  x.save(); x.lineWidth = 1.3 * devicePixelRatio;
  for (let i = 0; i < fr.length; i += 3) {
    const [gx, gy] = apply3(P, fr[i + 1] / track.w, fr[i + 2] / track.h); const yd = s.h - gy;
    const hit = quad && inQuad(quad, gx, yd); if (hit) inside++;
    x.strokeStyle = hit ? '#ffffff' : `hsl(${(fr[i] * 47) % 360} 85% 62%)`;
    const px = gx * k, py = yd * k; x.beginPath(); x.moveTo(px - r, py - r); x.lineTo(px + r, py + r); x.moveTo(px + r, py - r); x.lineTo(px - r, py + r); x.stroke();
  }
  x.restore();
  return inside;
}

/* ---------- Inspector ---------- */
export function cameraSection(E, c, { onPin }) {
  const body = [];
  if (c.follow) {
    const fc = E.seq.clips.find((x) => x.id === c.follow.clipId);
    body.push(h('div.row', icon('locate-fixed', 14), h('span.grow', fc ? `Pinned to a surface in “${fc.name || 'video'}”` : 'Pinned (the tracked clip was removed)'),
      button({ label: 'Unpin', size: 'sm', onClick: () => E.edit('Unpin', () => { delete c.follow; }) })));
    body.push(h('div.small.muted', 'Move, scale or rotate it as usual; it stays on the surface as the camera moves.'));
  }
  if (c.type === 'video') {
    if (!c.camera?.assetId) {
      body.push(h('div.small.muted', 'Follow the shot’s motion to pin text, images or video to a wall, floor, sign or screen, or to steady a shaky shot.'),
        h('div.row', button({ label: 'Track camera', icon: 'move-3d', size: 'sm', variant: 'primary', onClick: () => trackCamera(E, c) }), button({ label: 'Stabilize', icon: 'focus', size: 'sm', onClick: () => stabilizeClip(E, c) })));
    } else {
      body.push(h('div.row', icon('circle-check', 14), h('span.grow', `Camera tracked (${c.camera.count} frames)`),
        button({ label: 'Re-track', size: 'sm', onClick: () => trackCamera(E, c) }),
        iconBtn('trash-2', 'Remove camera tracking', () => E.edit('Remove camera tracking', () => { delete c.camera; }), { size: 'sm' })));
      body.push(h('div.row', button({ label: 'Pin to a surface…', icon: 'land-plot', size: 'sm', variant: 'primary', onClick: onPin }), h('div.spacer'),
        toggle({ label: 'Show points', value: c.camera.show !== false, onChange: (v) => E.edit('Show track points', () => { c.camera.show = v; }) })));
      body.push(...stabControls(E, c));
    }
  }
  if (!body.length) return null;
  return section(c.follow && c.type !== 'video' ? 'Pinned to a surface' : 'Camera tracking', body, { open: true });
}
function stabControls(E, c) {
  const st = c.stab; const out = [];
  out.push(toggle({ label: 'Stabilize', value: !!st && st.on !== false, onChange: async (v) => { if (v && !st) await stabilizeClip(E, c); else if (st) E.edit('Stabilize', () => { st.on = v; }); E.refresh(); } }));
  if (st && st.on !== false) {
    out.push(slider({ label: 'Smoothness', min: 0.1, max: 3, step: 0.1, value: st.smooth ?? 0.6, unit: ' s', onChange: async (v) => { await stabilizeClip(E, c, { smooth: v }); E.refresh(); } }).el);
    out.push(toggle({ label: `Zoom to hide edges${st.zoom > 1.005 ? ` (${Math.round((st.zoom - 1) * 100)}%)` : ''}`, value: st.autoZoom !== false, onChange: (v) => E.edit('Stabilize zoom', () => { st.autoZoom = v; }) }));
  }
  return out;
}
/** Stabilize controls on their own (Enterprise Video). */
export function stabilizeSection(E, c) {
  if (c.type !== 'video') return null;
  return section('Stabilize', [h('div.small.muted', 'Smooths out shaky handheld footage. The first time, the camera motion is analyzed (about as long as the clip).'), ...stabControls(E, c)], { open: !!c.stab });
}
