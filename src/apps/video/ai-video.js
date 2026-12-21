// AI helpers for Enterprise Video/Effects. They do the tedious analysis; you stay in control of every edit.
import { makeCanvas, canvasToBlob, fmtTime } from '../../core/dom.js';
import { progress, toast } from '../../core/ui.js';
import { waveform, splitClip, clipEnd, rippleRemoveRange, makeClip, findGap, realDuration } from './sequence.js';
import { selectObject } from '../../vision/segment.js';
import { runAISelect, currentEngine } from '../../vision/aiselect.js';
import { autoEnhance, smartCrop } from '../../vision/adjust.js';
import { imageDataFrom } from '../../vision/core.js';
import { MaskTracker, maskIoU } from '../../vision/track.js';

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
export async function trackSubject(E, clip, point, { fps = 10 } = {}) {
  if (clip?.type !== 'video') { toast('AI subject tracking works on video clips.', { kind: 'warn' }); return null; }
  const project = E.ctx.project; const p = progress({ title: 'AI Select: tracking the subject…' });
  const started = performance.now(); let worker = null;
  try {
    const v = await videoFor(project, clip.assetId); const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(1, 320 / Math.max(vw, vh)); const fw = Math.max(2, Math.round(vw * s)), fh = Math.max(2, Math.round(vh * s));
    const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
    let count = Math.max(1, Math.ceil((srcEnd - srcStart) * fps)); const maxCells = Math.floor(8192 / fw) * Math.floor(8192 / fh);
    if (count > maxCells) { fps = Math.max(1, Math.floor(maxCells / (srcEnd - srcStart))); count = Math.ceil((srcEnd - srcStart) * fps); }
    const frame = makeCanvas(fw, fh); const fx = frame.getContext('2d', { willReadFrequently: true });
    const grab = () => { fx.drawImage(v, 0, 0, fw, fh); return fx.getImageData(0, 0, fw, fh); };

    // First frame: the full AI Select engine you chose, from your click.
    await seekVideo(v, srcStart); const img0 = grab();
    const engine = currentEngine(); const pts = point ? [{ x: point.x * s, y: point.y * s, positive: true }] : [];
    const mask0 = engine === 'sam' || engine === 'portrait' || engine.startsWith('vision:') ? await runAISelect({ engine, image: img0, canvas: frame, points: pts }) : (await selectObject(img0, { points: pts, work: 320 })).mask;
    const masks = new Array(count); masks[0] = toAlpha(mask0);
    let last = 0; // highest frame index handed to the tracker
    const fill = () => { for (let i = 1; i < count; i++) if (!masks[i]) masks[i] = masks[i - 1]; }; // frames playback skipped reuse the previous mask

    // Every later frame goes through the fast tracker, in a background worker when possible.
    let shown = 0; // repaint the progress bar a few times a second, not per frame: on software rendering every repaint slows playback
    const tracker = startTracker({ fw, fh, fps, img0, mask0, masks, onProgress: (n) => { const t = performance.now(); if (t - shown > 250 || n >= count) { shown = t; p.set(n / count, `Frame ${n} of ${count}`); } } });
    worker = tracker.worker;
    const send = async (img, i, pauseWhile) => {
      last = i;
      await tracker.push(img, i, pauseWhile);
    };
    const ok = await captureByPlayback(v, { start: srcStart, end: srcEnd, fps, count, grab, onFrame: send, cancelled: () => p.cancelled });
    if (p.cancelled) return null;
    if (!ok || last < count - 1) {
      // Playback stopped early (unusual codec or no decoder): seek to the remaining frames one by one.
      for (let i = last + 1; i < count; i++) {
        if (p.cancelled) return null;
        await seekVideo(v, Math.min(srcStart + i / fps, srcEnd - 0.01));
        await send(grab(), i, (fn) => fn());
      }
    }
    await tracker.finish();
    if (p.cancelled) return null;
    fill();

    const cols = Math.min(count, Math.floor(8192 / fw)); const rows = Math.ceil(count / cols);
    const atlas = makeCanvas(cols * fw, rows * fh); const ax = atlas.getContext('2d');
    const md = ax.createImageData(fw, fh);
    for (let k = 0; k < fw * fh; k++) md.data[k * 4] = md.data[k * 4 + 1] = md.data[k * 4 + 2] = 255;
    for (let i = 0; i < count; i++) {
      const a = masks[i]; for (let k = 0; k < a.length; k++) md.data[k * 4 + 3] = a[k];
      ax.putImageData(md, (i % cols) * fw, Math.floor(i / cols) * fh);
    }
    const blob = await canvasToBlob(atlas, 'image/png');
    const rec = await project.assets.add(blob, { name: 'Subject mask', type: 'image', internal: true });
    if (clip.mask?.assetId) E.engine.forgetMask(clip.mask.assetId); // the old mask's data stays until the project is reopened, for Undo
    E.edit('Track subject', () => { clip.mask = { assetId: rec.id, fps, start: srcStart, count, cols, fw, fh }; });
    const secs = (performance.now() - started) / 1000;
    toast(`Subject tracked in ${secs < 10 ? secs.toFixed(1) : Math.round(secs)} s. Add an AI effect (background blur, remove background, color pop…) to this clip.`, { kind: 'ok', ms: 6000 });
    return clip.mask;
  } catch (e) { toast(e.message, { kind: 'error' }); return null; }
  finally { worker?.terminate(); p.close(); }
}

const toAlpha = (m) => { const a = new Uint8Array(m.length); for (let k = 0; k < m.length; k++) a[k] = m[k] * 255 + 0.5; return a; };

/**
 * The tracker behind trackSubject: a Web Worker (track-worker.js) when the browser allows it, otherwise the same
 * code on this thread. push() hands over frames in order; finish() resolves once every frame has a mask.
 */
function startTracker({ fw, fh, fps, img0, mask0, masks, onProgress }) {
  let worker = null;
  try { worker = new Worker(new URL('../../vision/track-worker.js', import.meta.url), { type: 'module' }); } catch { worker = null; }
  if (worker) {
    let sent = 0, received = 0, failed = null, onDone = null, onDrain = null;
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'mask') { masks[m.i] = new Uint8Array(m.mask); received++; onProgress(received + 1); if (onDrain && sent - received < 8) { onDrain(); onDrain = null; } }
      else if (m.type === 'done') onDone?.();
      else if (m.type === 'error') { failed = new Error(m.message); onDone?.(); onDrain?.(); }
    };
    worker.onerror = (e) => { failed = new Error(e.message || 'The tracking worker stopped.'); e.preventDefault?.(); onDone?.(); onDrain?.(); };
    const buf0 = img0.data.slice().buffer, m0 = Float32Array.from(mask0).buffer;
    worker.postMessage({ type: 'init', w: fw, h: fh, fps, img: buf0, mask: m0 }, [buf0, m0]);
    return {
      worker,
      async push(img, i, pauseWhile) {
        if (failed) throw failed;
        worker.postMessage({ type: 'frame', i, img: img.data.buffer }, [img.data.buffer]); sent++;
        // Don't let frames pile up (memory): if the worker falls behind, pause playback until it catches up.
        if (sent - received > 40) await pauseWhile(() => new Promise((r) => { onDrain = r; }));
      },
      async finish() { await new Promise((r) => { onDone = r; worker.postMessage({ type: 'end' }); }); if (failed) throw failed; },
    };
  }
  // No worker: track on this thread (slower, and the page is busier while it runs).
  const tracker = new MaskTracker(fw, fh); tracker.init(img0, mask0);
  let sinceAnchor = 0, done = 1;
  return {
    worker: null,
    async push(img, i, pauseWhile) {
      let { mask, confidence, lost } = tracker.step(img);
      if (++sinceAnchor >= fps * 2 || lost || confidence < 0.55) {
        const box = boundsOf(mask, fw, fh);
        if (box) await pauseWhile(async () => {
          const fresh = (await selectObject(img, { box, points: [{ x: box.x + box.w / 2, y: box.y + box.h / 2, positive: true }], work: 320 })).mask;
          if (lost || maskIoU(fresh, mask) > 0.45) { tracker.reset(img, fresh); mask = fresh; }
        });
        sinceAnchor = 0;
      }
      masks[i] = toAlpha(mask); onProgress(++done);
    },
    async finish() { },
  };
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

function boundsOf(mask, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const bw = x1 - x0, bh = y1 - y0;
  return { x: Math.max(0, x0 - bw * 0.12), y: Math.max(0, y0 - bh * 0.12), w: Math.min(w, bw * 1.24), h: Math.min(h, bh * 1.24) };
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
    let i = 0;
    for (const c of vids) {
      const kfs = [];
      if (c.type === 'video') {
        const v = await videoFor(project, c.assetId); const samples = Math.max(2, Math.min(12, Math.ceil(c.dur / 1.5)));
        for (let k = 0; k < samples; k++) {
          if (p.cancelled) return; const local = (c.dur * k) / (samples - 1); await seekVideo(v, (c.in || 0) + local * (c.speed || 1));
          const img = imageDataFrom(v, 320); const crop = smartCrop(img, aspect); const cx = (crop.x + crop.w / 2) / img.width; // 0..1 center
          const scale = Math.max(nw / v.videoWidth, nh / v.videoHeight); const dispW = v.videoWidth * scale; const x = (0.5 - cx) * dispW;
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
function smoothKfs(k) { return k.map((kf, i) => ({ ...kf, v: (((k[i - 1]?.v ?? kf.v) + kf.v * 2 + (k[i + 1]?.v ?? kf.v)) / 4), ease: 'ease' })); }
