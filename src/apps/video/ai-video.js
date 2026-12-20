// AI helpers for Enterprise Video/Effects. They do the tedious analysis; you stay in control of every edit.
import { makeCanvas, canvasToBlob, fmtTime } from '../../core/dom.js';
import { progress, toast } from '../../core/ui.js';
import { waveform, splitClip, clipEnd, rippleRemoveRange, makeClip, findGap, realDuration } from './sequence.js';
import { selectObject } from '../../vision/segment.js';
import { runAISelect, currentEngine } from '../../vision/aiselect.js';
import { autoEnhance, smartCrop } from '../../vision/adjust.js';
import { imageDataFrom } from '../../vision/core.js';

async function seekVideo(v, t) { if (Math.abs(v.currentTime - t) < 0.01) return; v.currentTime = t; await new Promise((r) => { const d = () => { v.removeEventListener('seeked', d); r(); }; v.addEventListener('seeked', d); setTimeout(d, 1500); }); }
async function videoFor(project, assetId) {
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
  try {
    const v = await videoFor(project, clip.assetId); const vw = v.videoWidth, vh = v.videoHeight;
    const s = Math.min(1, 320 / Math.max(vw, vh)); const fw = Math.max(2, Math.round(vw * s)), fh = Math.max(2, Math.round(vh * s));
    const srcStart = clip.in || 0, srcEnd = srcStart + clip.dur * (clip.speed || 1);
    let count = Math.max(1, Math.ceil((srcEnd - srcStart) * fps)); const maxCells = Math.floor(8192 / fw) * Math.floor(8192 / fh);
    if (count > maxCells) { fps = Math.max(1, Math.floor(maxCells / (srcEnd - srcStart))); count = Math.ceil((srcEnd - srcStart) * fps); }
    const cols = Math.min(count, Math.floor(8192 / fw)); const rows = Math.ceil(count / cols);
    const atlas = makeCanvas(cols * fw, rows * fh); const ax = atlas.getContext('2d');
    const frame = makeCanvas(fw, fh); const fx = frame.getContext('2d', { willReadFrequently: true });
    // first frame: user's click (or auto subject), using the chosen AI Select engine
    const engine = currentEngine();
    let box = null; let pts = point ? [{ x: point.x * s, y: point.y * s, positive: true }] : [];
    for (let i = 0; i < count; i++) {
      if (p.cancelled) return null;
      const t = srcStart + i / fps; await seekVideo(v, Math.min(t, srcEnd - 0.01)); fx.drawImage(v, 0, 0, fw, fh);
      const img = fx.getImageData(0, 0, fw, fh);
      let mask;
      if (i === 0 && (engine === 'sam' || engine === 'portrait' || engine.startsWith('vision:'))) mask = await runAISelect({ engine, image: img, canvas: frame, points: pts });
      else mask = (await selectObject(img, box ? { box, points: pts } : { points: pts }, { work: 320 })).mask;
      // follow the subject: next frame searches around this frame's mask
      let x0 = fw, y0 = fh, x1 = 0, y1 = 0, sx = 0, sy = 0, n = 0;
      for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) if (mask[y * fw + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; sx += x; sy += y; n++; }
      if (n > 20) { const bw = x1 - x0, bh = y1 - y0; box = { x: Math.max(0, x0 - bw * 0.12), y: Math.max(0, y0 - bh * 0.12), w: Math.min(fw, bw * 1.24), h: Math.min(fh, bh * 1.24) }; pts = [{ x: sx / n, y: sy / n, positive: true }]; }
      const md = ax.createImageData(fw, fh); for (let k = 0; k < mask.length; k++) { md.data[k * 4] = md.data[k * 4 + 1] = md.data[k * 4 + 2] = 255; md.data[k * 4 + 3] = mask[k] * 255; }
      ax.putImageData(md, (i % cols) * fw, Math.floor(i / cols) * fh);
      p.set((i + 1) / count, `Frame ${i + 1} of ${count}`);
    }
    const blob = await canvasToBlob(atlas, 'image/png');
    const rec = await project.assets.add(blob, { name: 'Subject mask', type: 'image', internal: true });
    if (clip.mask?.assetId) { E.engine.forgetMask(clip.mask.assetId); project.assets.remove(clip.mask.assetId); }
    E.edit('Track subject', () => { clip.mask = { assetId: rec.id, fps, start: srcStart, count, cols, fw, fh }; });
    toast('Subject tracked. Add an AI effect (background blur, remove background, color pop…) to this clip.', { kind: 'ok', ms: 6000 });
    return clip.mask;
  } catch (e) { toast(e.message, { kind: 'error' }); return null; }
  finally { p.close(); }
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
