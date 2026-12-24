// AI helpers for Enterprise Video/Effects. They do the tedious analysis; you stay in control of every edit.
import { makeCanvas, canvasToBlob, fmtTime } from '../../core/dom.js';
import { progress, toast } from '../../core/ui.js';
import { waveform, splitClip, clipEnd, rippleRemoveRange, makeClip, findGap, realDuration } from './sequence.js';
import { selectObject } from '../../vision/segment.js';
import { runAISelect, currentEngine, smartPick } from '../../vision/aiselect.js';
import { SmartImage, smartQuickEnough, smartReady } from '../../vision/smartselect.js';
import { autoEnhance, smartCrop } from '../../vision/adjust.js';
import { imageDataFrom, resizeMask } from '../../vision/core.js';
import { SubjectFollower } from '../../vision/follow.js';

export async function seekVideo(v, t) { if (Math.abs(v.currentTime - t) < 0.01) return; v.currentTime = t; await new Promise((r) => { const d = () => { v.removeEventListener('seeked', d); r(); }; v.addEventListener('seeked', d); setTimeout(d, 1500); }); }
/** Seeks a paused video; resolves with the timestamp of the frame it then shows (null if the browser can't tell). */
export async function seekFrame(v, t) {
  if (!('requestVideoFrameCallback' in v)) { await seekVideo(v, t); return null; }
  let pts = null; const shown = new Promise((r) => { v.requestVideoFrameCallback((now, md) => { pts = md.mediaTime; r(); }); setTimeout(r, 300); });
  v.currentTime = t; await new Promise((r) => { const d = () => { v.removeEventListener('seeked', d); r(); }; v.addEventListener('seeked', d); setTimeout(d, 1500); });
  await shown; return pts;
}
export async function videoFor(project, assetId) {
  const v = document.createElement('video'); v.src = await project.assets.url(assetId); v.muted = true; v.preload = 'auto';
  await new Promise((r) => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 8000); }); await realDuration(v); return v;
}

/** Scene detection: compares color histograms of sampled frames and splits the clip at hard cuts. */
export async function detectScenes(E, clip) {
  if (clip?.type !== 'video') { toast('Select a video clip first.', { kind: 'warn' }); return; }
  const p = progress({ title: 'Finding scene changes…' });
  try {
    const v = await videoFor(E.ctx.project, clip.assetId); const c = makeCanvas(96, 54); const x = c.getContext('2d', { willReadFrequently: true });
    const step = 1 / 6; const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
    let prev = null; const diffs = []; const times = [];
    for (let t = srcStart; t < srcEnd; t += step) {
      if (p.cancelled) return; await seekVideo(v, t); x.drawImage(v, 0, 0, 96, 54);
      const d = x.getImageData(0, 0, 96, 54).data; const hist = new Float32Array(48);
      for (let i = 0; i < d.length; i += 4) { hist[d[i] >> 4]++; hist[16 + (d[i + 1] >> 4)]++; hist[32 + (d[i + 2] >> 4)]++; }
      if (prev) { let s = 0; for (let i = 0; i < 48; i++) s += Math.abs(hist[i] - prev[i]); diffs.push(s / (96 * 54 * 3)); times.push(t); }
      prev = hist; p.set((t - srcStart) / (srcEnd - srcStart), 'Analyzing ' + fmtTime(t - srcStart));
    }
    const sorted = [...diffs].sort((a, b) => a - b); const median = sorted[Math.floor(sorted.length / 2)] || 0;
    const thr = Math.max(0.35, median * 6);
    const cuts = []; for (let i = 0; i < diffs.length; i++) if (diffs[i] > thr && (!cuts.length || times[i] - cuts[cuts.length - 1] > 0.6)) cuts.push(times[i]);
    if (!cuts.length) { toast('No hard cuts found in this clip.'); return; }
    E.edit('Split at scenes', (sq) => { let cur = sq.clips.find((c) => c.id === clip.id); for (const st of cuts) { const tt = cur.start + (st - (cur.in || 0)) / (cur.speed || 1); const r = splitClip(sq, cur, tt); if (r) cur = r; } });
    toast(`Split into ${cuts.length + 1} scenes`, { kind: 'ok' });
  } finally { p.close(); }
}

/** Remove silent parts (jump cuts) from a clip with speech. */
export async function removeSilences(E, clip, { threshold = 0.025, minSilence = 0.6, pad = 0.12 } = {}) {
  if (!clip || !(clip.type === 'video' || clip.type === 'audio')) { toast('Select a clip with speech first.', { kind: 'warn' }); return; }
  const p = progress({ title: 'Listening for silences…', cancellable: false }); p.set(0.2);
  try {
    const wf = await waveform(E.ctx.project, clip.assetId); if (!wf) { toast('Could not read audio from this clip.', { kind: 'error' }); return; }
    const ch = wf.buffer.getChannelData(0); const sr = wf.buffer.sampleRate; const win = Math.floor(sr * 0.05);
    const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1); const ranges = []; let silStart = null;
    // adaptive threshold from the clip's loudness
    let sum = 0, n = 0; for (let i = Math.floor(srcStart * sr); i < Math.floor(srcEnd * sr); i += 64) { sum += ch[i] * ch[i]; n++; }
    const rmsAll = Math.sqrt(sum / Math.max(1, n)); const thr = Math.max(threshold * 0.4, rmsAll * 0.22);
    for (let t = srcStart; t < srcEnd; t += 0.05) {
      const s0 = Math.floor(t * sr); let acc = 0; for (let i = 0; i < win; i++) { const v = ch[s0 + i] || 0; acc += v * v; } const rms = Math.sqrt(acc / win);
      if (rms < thr) { if (silStart === null) silStart = t; } else if (silStart !== null) { if (t - silStart >= minSilence) ranges.push([silStart + pad, t - pad]); silStart = null; }
    }
    if (silStart !== null && srcEnd - silStart >= minSilence) ranges.push([silStart + pad, srcEnd]);
    if (!ranges.length) { toast('No long silences found.'); return; }
    let removed = 0;
    E.edit('Remove silences', (sq) => {
      const c0 = sq.clips.find((c) => c.id === clip.id); const tracks = [c0.track];
      for (const [a, b] of ranges.reverse()) { const ta = c0.start + (a - srcStart) / (c0.speed || 1), tb = c0.start + (b - srcStart) / (c0.speed || 1); if (tb - ta > 0.05) { rippleRemoveRange(sq, tracks, ta, tb); removed += tb - ta; } }
    });
    toast(`Removed ${ranges.length} silent parts (${removed.toFixed(1)}s). Undo if you want them back.`, { kind: 'ok', ms: 6000 });
  } finally { p.close(); }
}

/** Beat detection on a music clip: adds timeline markers on beats. */
export async function markBeats(E, clip) {
  if (!clip || !(clip.type === 'audio' || clip.type === 'video')) { toast('Select a music clip first.', { kind: 'warn' }); return; }
  const wf = await waveform(E.ctx.project, clip.assetId); if (!wf) return;
  const ch = wf.buffer.getChannelData(0); const sr = wf.buffer.sampleRate; const hop = Math.floor(sr * 0.01); const n = Math.floor(ch.length / hop);
  const energy = new Float32Array(n); for (let i = 0; i < n; i++) { let a = 0; for (let j = 0; j < hop; j++) { const v = ch[i * hop + j] || 0; a += v * v; } energy[i] = a; }
  const flux = new Float32Array(n); for (let i = 1; i < n; i++) flux[i] = Math.max(0, energy[i] - energy[i - 1]);
  const beats = []; const W = 40;
  for (let i = W; i < n - W; i++) { let mean = 0; for (let j = i - W; j < i + W; j++) mean += flux[j]; mean /= 2 * W; if (flux[i] > mean * 1.8 && flux[i] === Math.max(...flux.slice(i - 6, i + 7)) && (!beats.length || i - beats[beats.length - 1] > 25)) beats.push(i); }
  const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
  const times = beats.map((i) => i * 0.01).filter((t) => t >= srcStart && t <= srcEnd).map((t) => clip.start + (t - srcStart) / (clip.speed || 1));
  E.edit('Mark beats', (sq) => { sq.markers = [...(sq.markers || []).filter((m) => m.label !== 'Beat'), ...times.map((t) => ({ t, label: 'Beat' }))]; });
  toast(`Added ${times.length} beat markers. Clips snap to them when you drag.`, { kind: 'ok' });
}

/** Suggest a color grade for a clip from one of its frames. */
export async function autoColor(E, clip) {
  if (!clip || !(clip.type === 'video' || clip.type === 'image')) { toast('Select a video or image clip.', { kind: 'warn' }); return; }
  let img;
  if (clip.type === 'video') { const v = await videoFor(E.ctx.project, clip.assetId); await seekVideo(v, (clip.in || 0) + clip.dur * 0.4 * (clip.speed || 1)); img = imageDataFrom(v, 400); }
  else { const b = await E.ctx.project.assets.blob(clip.assetId); const bmp = await createImageBitmap(b); img = imageDataFrom(bmp, 400); }
  const g = autoEnhance(img); delete g.clarity;
  E.edit('Auto color', () => { clip.color = { ...(clip.color || {}), ...g }; });
  toast('Color balanced. Fine-tune it in the Color tab.', { kind: 'ok' });
}

/**
 * AI Select on the current frame for a video clip, then track the subject through the clip.
 * Produces a mask atlas (one cell per analyzed frame) stored as a hidden image asset.
 */
/**
 * Track a person, animal or object through a video clip. It starts on the frame you clicked (at: source
 * seconds; default the clip's first frame), then follows the subject forward to the end of the clip and back
 * to its start. mask: the exact shape already picked on that frame (Smart Select: {data 0..255, w, h} covering
 * the whole frame); otherwise point/box (source pixels) are traced with the AI you chose.
 */
export async function trackSubject(E, clip, point, { fps = 10, at = null, mask = null, box = null, carry = null } = {}) {
  if (clip?.type !== 'video') { toast('AI subject tracking works on video clips.', { kind: 'warn' }); return null; }
  // carry {from, to}: a frame touched up with the Selection brush; only the frames after it (up to `to`) are tracked
  // again, from that shape, and every other frame keeps the shape it had.
  const prev = carry && clip.mask?.assetId ? clip.mask : null; if (prev) fps = prev.fps;
  const project = E.ctx.project; const p = progress({ title: prev ? 'Selection brush: carrying your fix forward…' : 'AI Select: tracking the subject…' });
  const started = performance.now(); const trackers = [];
  try {
    const v = await videoFor(project, clip.assetId); const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(1, 320 / Math.max(vw, vh)); const fw = Math.max(2, Math.round(vw * s)), fh = Math.max(2, Math.round(vh * s));
    const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
    let count = Math.max(1, Math.ceil((srcEnd - srcStart) * fps)); const maxCells = Math.floor(8192 / fw) * Math.floor(8192 / fh);
    if (count > maxCells) { fps = Math.max(1, Math.floor(maxCells / (srcEnd - srcStart))); count = Math.ceil((srcEnd - srcStart) * fps); }
    const frame = makeCanvas(fw, fh); const fx = frame.getContext('2d', { willReadFrequently: true });
    const grab = () => { fx.drawImage(v, 0, 0, fw, fh); return fx.getImageData(0, 0, fw, fh); };
    const tAt = (i) => Math.min(srcStart + i / fps, Math.max(srcStart, srcEnd - 0.01));
    if (prev && (prev.fw !== fw || prev.fh !== fh || prev.count !== count || Math.abs(prev.start - srcStart) > 1e-6)) throw new Error('The clip changed since its subject was tracked. Use Re-track to track it again.');
    const anchor = prev ? carry.from : at == null ? 0 : Math.max(0, Math.min(count - 1, Math.round((at - srcStart) * fps)));
    const lastI = prev ? Math.min(count - 1, carry.to) : count - 1; // the last frame tracked forward

    // The frame you clicked: the exact shape you picked, or the AI you chose traces it from your click.
    await seekVideo(v, tAt(anchor)); const img0 = grab();
    const mask0 = mask ? maskToSize(mask, fw, fh) : await firstMask(v, img0, frame, { point, box, s });
    if (!mask0 || !mask0.some((a) => a > 0.5)) throw new Error('Nothing was selected there. Click right on the person, animal or object.');
    const masks = new Array(count); masks[anchor] = toAlpha(mask0);
    // Smart Select also re-checks the shape every second or so as the subject moves (it stops if that is slow here).
    const smart = (mask || currentEngine() === 'smart') && smartQuickEnough() ? { slow: 0 } : null;
    // With Smart Select, its detector also looks at every few frames, so the shape stays on the same people and
    // animals (and off everyone else) when they walk close together or cross.
    const useDet = (!!mask || currentEngine() === 'smart') && await smartReady().then(() => true, () => false);
    const dets0 = useDet ? await detectFrame(v, fw, fh) : null;
    const detect = useDet ? () => detectFrame(v, fw, fh) : null;

    let doneF = 0, doneB = 0, shown = 0; const total = Math.max(1, prev ? lastI - anchor : count - 1);
    const report = () => { const t = performance.now(); const n = doneF + doneB; if (t - shown > 250 || n >= total) { shown = t; p.set(n / total, `Frame ${Math.min(total + 1, n + 1)} of ${total + 1}`); } };
    const opts = { fw, fh, fps, img0, mask0, masks, smart, refined: !!mask || currentEngine() === 'smart', dets: dets0 };

    // Forward, from the clicked frame to the end (frames come from playing the video: much faster than seeking).
    if (anchor < lastI) {
      const fwd = startTracker({ ...opts, onProgress: (n) => { doneF = n - 1; report(); } }); trackers.push(fwd);
      let last = anchor;
      const ok = await captureByPlayback(v, { start: tAt(anchor), end: lastI < count - 1 ? Math.min(srcEnd, tAt(lastI) + 0.5 / fps) : srcEnd, fps, count: lastI - anchor + 1, grab, cancelled: () => p.cancelled, onFrame: async (img, j, pauseWhile) => { last = anchor + j; await fwd.push(img, anchor + j, pauseWhile, fwd.wants(anchor + j) ? detect() : null); } });
      if (p.cancelled) return null;
      for (let i = last + 1; i <= lastI && (!ok || last < lastI); i++) { // playback stopped early (unusual codec): seek the rest
        if (p.cancelled) return null;
        await seekVideo(v, tAt(i)); await fwd.push(grab(), i, (fn) => fn(), fwd.wants(i) ? detect() : null);
      }
    }
    // Backward, from the clicked frame to the start: play a short stretch, then hand it over newest first.
    if (anchor > 0 && !prev) {
      const back = startTracker({ ...opts, onProgress: (n) => { doneB = n - 1; report(); } }); trackers.push(back);
      for (let e = anchor; e > 0;) {
        const b = Math.max(0, e - 30); const part = new Array(e - b), dets = new Array(e - b);
        const take = (j, img) => { part[j] = img; if (back.wants(b + j)) dets[j] = detect(); }; // boxes from the frame shown now
        await seekVideo(v, tAt(b)); take(0, grab());
        if (e - b > 1) await captureByPlayback(v, { start: tAt(b), end: tAt(e), fps, count: e - b, grab, cancelled: () => p.cancelled, onFrame: (img, j) => take(j, img) });
        if (p.cancelled) return null;
        for (let j = 1; j < part.length; j++) if (!part[j]) { await seekVideo(v, tAt(b + j)); take(j, grab()); }
        for (let i = e - 1; i >= b; i--) { if (p.cancelled) return null; await back.push(part[i - b], i, (fn) => fn(), dets[i - b] || null); part[i - b] = null; dets[i - b] = null; }
        e = b;
      }
    }
    await Promise.all(trackers.map((t) => t.finish()));
    if (p.cancelled) return null;
    // Frames playback skipped reuse their neighbor toward the clicked frame.
    for (let i = anchor + 1; i <= lastI; i++) if (!masks[i]) masks[i] = masks[i - 1];
    if (!prev) for (let i = anchor - 1; i >= 0; i--) if (!masks[i]) masks[i] = masks[i + 1];

    const cols = Math.min(count, Math.floor(8192 / fw)); const rows = Math.ceil(count / cols);
    if (prev && prev.cols !== cols) throw new Error('The clip changed since its subject was tracked. Use Re-track to track it again.');
    const atlas = makeCanvas(cols * fw, rows * fh); const ax = atlas.getContext('2d');
    if (prev) { // the frames not tracked again keep their shapes
      const b = await project.assets.blob(prev.assetId); const bmp = b ? await createImageBitmap(b, { imageOrientation: 'none', premultiplyAlpha: 'none' }) : null;
      if (!bmp) throw new Error('The tracked shapes could not be read. Use Re-track to track the subject again.');
      ax.drawImage(bmp, 0, 0); bmp.close?.();
    }
    const md = ax.createImageData(fw, fh);
    for (let k = 0; k < fw * fh; k++) md.data[k * 4] = md.data[k * 4 + 1] = md.data[k * 4 + 2] = 255;
    for (let i = 0; i < count; i++) {
      const a = masks[i]; if (!a) continue; for (let k = 0; k < a.length; k++) md.data[k * 4 + 3] = a[k];
      ax.putImageData(md, (i % cols) * fw, Math.floor(i / cols) * fh);
    }
    const blob = await canvasToBlob(atlas, 'image/png');
    const rec = await project.assets.add(blob, { name: 'Subject mask', type: 'image', internal: true });
    if (clip.mask?.assetId) E.engine.forgetMask(clip.mask.assetId); // the old mask's data stays until the project is reopened, for Undo
    if (prev) E.edit('Carry the fix forward', () => { clip.mask = { ...clip.mask, assetId: rec.id, fps, start: srcStart, count, cols, fw, fh }; }, { merge: false });
    else E.edit('Track subject', () => { clip.mask = { assetId: rec.id, fps, start: srcStart, count, cols, fw, fh }; });
    const secs = (performance.now() - started) / 1000;
    if (prev) toast(`Your fix was carried through ${lastI - anchor} more frame${lastI - anchor === 1 ? '' : 's'}.`, { kind: 'ok', ms: 5000 });
    else toast(`Subject tracked in ${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s. Add an AI effect (background blur, remove background, color pop…) to this clip.`, { kind: 'ok', ms: 6000 });
    return clip.mask;
  } catch (e) { toast(e.message, { kind: 'error' }); return null; }
  finally { for (const t of trackers) t.worker?.terminate(); p.close(); }
}

/** A Smart Select shape ({data 0..255, w, h}) as a 0..1 mask at w×h. */
function maskToSize(m, w, h) { const f = new Float32Array(m.w * m.h); for (let i = 0; i < f.length; i++) f[i] = m.data[i] / 255; return m.w === w && m.h === h ? f : resizeMask(f, m.w, m.h, w, h); }
/** The first mask when nothing was picked beforehand: Smart Select on the full frame, or the AI you chose. */
async function firstMask(v, img0, frame, { point, box, s }) {
  const engine = currentEngine();
  if (engine === 'smart') {
    try { const m = await smartPick(v, { point, box }); if (m) return maskToSize(m, img0.width, img0.height); }
    catch (e) { if (!e.fallback) throw e; toast(e.message + ' Using Enterprise Subject for now.', { kind: 'warn', ms: 7000 }); }
  }
  const pts = point ? [{ x: point.x * s, y: point.y * s, positive: true }] : [];
  const bx = box ? { x: box.x * s, y: box.y * s, w: box.w * s, h: box.h * s } : null;
  if (engine === 'sam' || engine === 'portrait' || engine.startsWith('vision:')) return runAISelect({ engine, image: img0, canvas: frame, points: pts, box: bx });
  return (await selectObject(img0, { points: pts, box: bx || undefined, work: 320 })).mask;
}

/** Re-check the subject's shape on a tracked frame with Smart Select (a box where the subject is; points: who to leave out). */
async function smartAnchor(buf, w, h, box, points = []) {
  const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf), w, h), 0, 0);
  const si = new SmartImage(c);
  try {
    const m = await si.segment({ box, points: points.map((q) => ({ x: q.x, y: q.y, positive: false })), prio: 4 }); if (!m || m.area < 16) return null;
    return maskToSize(m, w, h);
  } finally { si.dispose(); }
}

const boxIoU = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); const i = w > 0 && h > 0 ? w * h : 0; return i ? i / (a.w * a.h + b.w * b.h - i) : 0; };
/**
 * The people, animals and objects on the frame the video shows now, in tracker pixels (fw × fh), or null.
 * The frame is copied at once (a sharper copy than the tracker's: small people are found better); finding them runs
 * in the background while the video plays on.
 */
async function detectFrame(v, fw, fh) {
  const dw = Math.min(640, v.videoWidth || fw), dh = Math.max(1, Math.round(((v.videoHeight || fh) * dw) / (v.videoWidth || fw)));
  let bmp;
  try { bmp = await createImageBitmap(v, { resizeWidth: dw, resizeHeight: dh, resizeQuality: 'medium' }); } catch { return null; }
  const si = new SmartImage(bmp, { maxSide: 640 }); bmp.close?.();
  try {
    await si.analyze({ quick: true }); const k = fw / si.W; const out = [];
    for (const o of [...si.objects].sort((a, b) => b.score - a.score)) {
      if (o.empty) continue;
      const d = { x: o.box.x * k, y: o.box.y * k, w: o.box.w * k, h: o.box.h * k, kind: o.kind, label: o.label, score: o.score };
      // One person or animal reported twice under different names (a person seen from above as a dog, too): keep the surer.
      if (d.kind !== 'object' && out.some((e) => e.kind !== 'object' && boxIoU(e, d) > 0.7)) continue;
      out.push(d);
    }
    return out;
  } catch { return null; } finally { si.dispose(); }
}

const toAlpha = (m) => { const a = new Uint8Array(m.length); for (let k = 0; k < m.length; k++) a[k] = m[k] * 255 + 0.5; return a; };

/**
 * The tracker behind trackSubject: a Web Worker (track-worker.js) when the browser allows it, otherwise the same
 * code (follow.js) on this thread. push() hands over frames in order, each with the detector's boxes on it when
 * detection runs for that frame (a promise); finish() resolves once every frame has a mask. wants(i) says whether
 * frame i should be checked with the detector: every 6 frames, every 3 while someone else is close to the subject.
 */
function startTracker({ fw, fh, fps, img0, mask0, masks, onProgress, smart = null, refined = false, dets = null }) {
  const ctl = { near: true, lastDet: null, wants: (i) => false };
  if (dets) ctl.wants = (i) => { if (ctl.lastDet == null) ctl.lastDet = i; if (Math.abs(i - ctl.lastDet) < (ctl.near ? 3 : 6)) return false; ctl.lastDet = i; return true; };
  const askPage = async (buf, box, points) => { // Smart Select re-checks a shape (gives up on it when it is slow here)
    if (!smart || smart.slow >= 2) return null; const t = performance.now(); let out = null;
    try { out = await smartAnchor(buf, fw, fh, box, points); } catch { out = null; }
    if (performance.now() - t > 2500) smart.slow++;
    return out;
  };
  let worker = null;
  try { worker = new Worker(new URL('../../vision/track-worker.js', import.meta.url), { type: 'module' }); } catch { worker = null; }
  if (worker) {
    let sent = 0, received = 0, failed = null, onDone = null, onDrain = null;
    worker.onmessage = async (e) => {
      const m = e.data;
      if (m.type === 'mask') { masks[m.i] = new Uint8Array(m.mask); received++; ctl.near = !!m.near; onProgress(received + 1); if (onDrain && sent - received < 8) { onDrain(); onDrain = null; } }
      else if (m.type === 'anchor') { // the worker asks Smart Select to re-check the shape on this frame
        const out = await askPage(m.img, m.box, m.points || []);
        const buf = out ? out.buffer : null; worker.postMessage({ type: 'anchor-mask', i: m.i, mask: buf }, buf ? [buf] : []);
      }
      else if (m.type === 'done') onDone?.();
      else if (m.type === 'error') { failed = new Error(m.message); onDone?.(); onDrain?.(); }
    };
    worker.onerror = (e) => { failed = new Error(e.message || 'The tracking worker stopped.'); e.preventDefault?.(); onDone?.(); onDrain?.(); };
    const buf0 = img0.data.slice().buffer, m0 = Float32Array.from(mask0).buffer;
    worker.postMessage({ type: 'init', w: fw, h: fh, fps, img: buf0, mask: m0, smart: !!smart, refined, dets }, [buf0, m0]);
    return Object.assign(ctl, {
      worker,
      async push(img, i, pauseWhile, det = null) {
        if (failed) throw failed;
        worker.postMessage({ type: 'frame', i, img: img.data.buffer, det: !!det }, [img.data.buffer]); sent++;
        if (det) det.then((d) => worker.postMessage({ type: 'boxes', i, dets: d }), () => worker.postMessage({ type: 'boxes', i, dets: null }));
        // Don't let frames pile up (memory): if the worker falls behind, pause playback until it catches up.
        if (sent - received > 40) await pauseWhile(() => new Promise((r) => { onDrain = r; }));
      },
      async finish() { await new Promise((r) => { onDone = r; worker.postMessage({ type: 'end' }); }); if (failed) throw failed; },
    });
  }
  // No worker: follow the subject on this thread (slower, and the page is busier while it runs).
  const follower = new SubjectFollower({ w: fw, h: fh, fps, img: img0, mask: mask0, dets, smart: !!smart, refined, ask: (img, box, points) => askPage(img.data.slice().buffer, box, points) });
  let done = 1;
  return Object.assign(ctl, {
    worker: null,
    async push(img, i, pauseWhile, det = null) {
      await pauseWhile(async () => {
        const d = det ? await det.catch(() => null) : null;
        masks[i] = toAlpha(await follower.step(img, d)); ctl.near = follower.near; onProgress(++done);
      });
    },
    async finish() { },
  });
}

/**
 * Read frames by playing the video: decoding runs straight through instead of restarting at every seek.
 * onFrame(img, i, pauseWhile) runs for the frame closest to each 1/fps step while the video keeps playing;
 * the playback rate adapts so steps are not missed, and slow work can pause playback with pauseWhile(fn).
 * Returns false if playback delivered no frames (the caller then seeks instead).
 */
export async function captureByPlayback(v, { start, end, fps, count, grab, onFrame, onTime, cancelled, rate: rate0 = 3, maxRate = 6 }) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) return false;
  await seekVideo(v, start);
  v.muted = true; v.playsInline = true;
  let rate = rate0, next = 1, frames = 0, dups = 0, steady = 0, lastPF = null; v.playbackRate = rate;
  return new Promise((resolve) => {
    let done = false, watchdog = 0;
    const finish = (ok) => { if (done) return; done = true; clearTimeout(watchdog); v.pause(); v.onended = null; resolve(ok); };
    const arm = () => { clearTimeout(watchdog); watchdog = setTimeout(() => finish(frames > 0 && next >= count), 4000); };
    const pauseWhile = async (fn) => { clearTimeout(watchdog); v.pause(); try { await fn(); } finally { if (!done) { arm(); await v.play().catch(() => { }); } } };
    const onVF = async (now, meta) => {
      if (done) return;
      arm();
      if (cancelled()) { finish(false); return; }
      const t = meta.mediaTime; const i = Math.round((t - start) * fps); onTime?.(t);
      const missed = lastPF == null ? 0 : meta.presentedFrames - lastPF - 1; lastPF = meta.presentedFrames;
      if (i >= next && i < count) {
        // Skipped a step while frames went by unseen: play slower. Seeing the same step again and again: faster.
        if (i > next && missed > 0) { rate = Math.max(0.5, rate * 0.85); steady = 0; }
        else if (dups >= 2 || ++steady >= 24) { rate = Math.min(maxRate, rate * 1.1); steady = 0; }
        dups = 0; v.playbackRate = rate; frames++;
        await onFrame(grab(), i, pauseWhile, t);
        next = i + 1;
      } else dups++;
      if (done) return;
      if (next >= count || t >= end - 0.5 / fps) { finish(true); return; }
      v.requestVideoFrameCallback(onVF);
    };
    v.onended = () => finish(frames > 0);
    v.requestVideoFrameCallback(onVF); arm();
    v.play().catch(() => finish(false));
  });
}

/** Auto captions: transcribe a clip and add editable caption clips on a Captions track. */
export async function autoCaptions(E, clip, { ai }) {
  if (!clip || !(clip.type === 'video' || clip.type === 'audio')) { toast('Select a clip with speech first.', { kind: 'warn' }); return; }
  const p = progress({ title: 'Writing captions…' });
  try {
    const blob = await E.ctx.project.assets.blob(clip.assetId);
    const res = await ai.transcribe({ audio: blob, onProgress: (v, t) => p.set(v * 0.9, t), signal: p.signal });
    const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
    const segs = (res.segments || []).filter((s) => s.end > srcStart && s.start < srcEnd);
    if (!segs.length) { toast('No speech was recognized in this clip.', { kind: 'warn' }); return; }
    E.edit('Auto captions', (sq) => {
      let tr = sq.tracks.find((t) => t.name === 'Captions');
      if (!tr) { tr = { id: 'cap' + Date.now().toString(36), kind: 'video', name: 'Captions' }; const i = sq.tracks.findIndex((t) => t.kind === 'audio'); sq.tracks.splice(i < 0 ? sq.tracks.length : i, 0, tr); }
      for (const s of segs) {
        const st = clip.start + (Math.max(s.start, srcStart) - srcStart) / (clip.speed || 1); const en = clip.start + (Math.min(s.end, srcEnd) - srcStart) / (clip.speed || 1);
        sq.clips.push(makeClip('text', { track: tr.id, start: st, dur: Math.max(0.4, en - st), fit: 'none', name: 'Caption', text: { content: wrap(s.text), font: 'Inter', size: 52, weight: 700, color: '#ffffff', stroke: true, strokeColor: '#000000', align: 'center', y: 0.86 }, anim: { in: 'none', out: 'none' } }));
      }
    });
    toast(`Added ${segs.length} captions. Click any caption to fix a word.`, { kind: 'ok' });
  } catch (e) { if (!p.cancelled) toast(e.message, { kind: 'error', ms: 8000 }); }
  finally { p.close(); }
}
function wrap(t) { const words = t.split(/\s+/); const lines = []; let cur = ''; for (const w of words) { if ((cur + ' ' + w).trim().length > 42) { lines.push(cur.trim()); cur = w; } else cur += ' ' + w; } if (cur.trim()) lines.push(cur.trim()); return lines.slice(0, 2).join('\n'); }

/** Smart reframe: switch to a vertical/square format and keep the subject in frame with keyframes. */
export async function smartReframe(E, aspect = 9 / 16) {
  const seq = E.seq; const project = E.ctx.project;
  const p = progress({ title: 'Reframing…' });
  try {
    const oldW = seq.w, oldH = seq.h; const nh = oldH; const nw = Math.round((nh * aspect) / 2) * 2;
    const vids = seq.clips.filter((c) => c.type === 'video' || c.type === 'image');
    const plans = [];
    let i = 0; let smart = currentEngine() === 'smart'; // follow the people and animals Smart Select finds
    for (const c of vids) {
      const kfs = [];
      if (c.type === 'video') {
        const v = await videoFor(project, c.assetId); const samples = Math.max(2, Math.min(12, Math.ceil(c.dur / 1.5)));
        for (let k = 0; k < samples; k++) {
          if (p.cancelled) return; const local = (c.dur * k) / (samples - 1); await seekVideo(v, (c.in || 0) + local * (c.speed || 1));
          const scale = Math.max(nw / v.videoWidth, nh / v.videoHeight); const dispW = v.videoWidth * scale;
          let cx = null; // 0..1 center of what to keep in frame
          if (smart) { try { cx = await subjectCenter(v, nw / scale); } catch { smart = false; } }
          if (cx == null) { const img = imageDataFrom(v, 320); const crop = smartCrop(img, aspect); cx = (crop.x + crop.w / 2) / img.width; }
          const x = (0.5 - cx) * dispW;
          kfs.push({ t: local, v: Math.max(-(dispW - nw) / 2, Math.min((dispW - nw) / 2, x)) });
        }
      }
      plans.push({ c, kfs }); p.set(++i / vids.length);
    }
    E.edit('Smart reframe', (sq) => {
      sq.w = nw; sq.h = nh;
      for (const { c, kfs } of plans) { c.fit = 'cover'; c.transform = { ...(c.transform || {}), x: 0 }; if (kfs.length) { c.keyframes ||= {}; c.keyframes['transform.x'] = smoothKfs(kfs); } }
      for (const c of sq.clips) if (c.type === 'text' && c.text) c.text.size = Math.round((c.text.size || 96) * Math.min(1, nw / oldW * 1.6));
    });
    E.engine.applySize(); E.refresh();
    toast(`Reframed to ${nw}×${nh}. The camera follows the subject; adjust any keyframe in Effects.`, { kind: 'ok', ms: 6000 });
  } finally { p.close(); }
}
/**
 * Where the subject is (0..1 across the frame): the most prominent person or animal, plus any others that still fit
 * in a frame visW source pixels wide. null when Smart Select finds no one.
 */
async function subjectCenter(v, visW) {
  const si = new SmartImage(v);
  try {
    await si.analyze(); const subs = si.subjects().sort((a, b) => b.box.w * b.box.h * b.score - a.box.w * a.box.h * a.score);
    if (!subs.length) return null;
    let x0 = subs[0].box.x, x1 = subs[0].box.x + subs[0].box.w;
    for (const o of subs.slice(1)) { const nx0 = Math.min(x0, o.box.x), nx1 = Math.max(x1, o.box.x + o.box.w); if (nx1 - nx0 <= visW * 0.92) { x0 = nx0; x1 = nx1; } }
    return (x0 + x1) / 2 / si.W;
  } finally { si.dispose(); }
}
function smoothKfs(k) { return k.map((kf, i) => ({ ...kf, v: (((k[i - 1]?.v ?? kf.v) + kf.v * 2 + (k[i + 1]?.v ?? kf.v)) / 4), ease: 'ease' })); }
