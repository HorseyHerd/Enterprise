// The shared timeline ("sequence") used by both Enterprise Video and Enterprise Effects.
// One sequence per project, one undo history shared by both apps, so work carries over instantly.
import { uid } from '../../core/dom.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { easeOf, lerpValue } from './easing.js';
import { bus } from '../../core/bus.js';
import { footageRate } from './rates.js';

export function newSequence() {
  return {
    w: 1920, h: 1080, fps: 30, background: '#000000',
    tracks: [
      { id: 'v1', kind: 'video', name: 'Video 1' }, { id: 'v2', kind: 'video', name: 'Video 2' }, { id: 't1', kind: 'video', name: 'Titles' },
      { id: 'a1', kind: 'audio', name: 'Audio 1' }, { id: 'a2', kind: 'audio', name: 'Music' },
    ],
    clips: [], markers: [], playhead: 0, selection: [],
  };
}

const contexts = new Map();
/** Shared {seq, history, emit, on} for the current project. */
export function sequenceContext(project) {
  const pid = project.current.id;
  if (contexts.has(pid) && contexts.get(pid).seq === project.current.data.sequence) return contexts.get(pid);
  const seq = project.data('sequence', newSequence);
  const listeners = new Set();
  const c = {
    seq,
    history: new JsonHistory(() => ({ ...c.seq, selection: undefined }), (s) => { restoreInto(c.seq, s, ['selection', 'playhead']); c.seq.selection = (c.seq.selection || []).filter((id) => c.seq.clips.some((x) => x.id === id)); c.changed('undo'); }, { onChange: () => bus.emit('seq:history') }),
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    changed(reason, opts) { project.touch('sequence'); for (const f of listeners) f(reason, opts); },
    // opts.soft: the change comes from a control the user is still using (typing, dragging a slider),
    // so editors must not rebuild that control.
    edit(label, fn, opts) { c.history.checkpoint(label, opts); fn(c.seq); c.changed(label, opts); },
  };
  contexts.set(pid, c);
  return c;
}

/* ---------- Clip helpers ---------- */
export const clipEnd = (c) => c.start + c.dur;
export function trackClips(seq, trackId) { return seq.clips.filter((c) => c.track === trackId).sort((a, b) => a.start - b.start); }
export function findGap(seq, trackId, start, dur) {
  // Return the first start >= `start` where [start, start+dur) is free on the track.
  const clips = trackClips(seq, trackId); let s = start;
  for (const c of clips) { if (s + dur <= c.start + 1e-6) break; if (s < clipEnd(c)) s = clipEnd(c); }
  return s;
}
export function makeClip(type, props = {}) {
  return { id: uid('clip'), type, start: 0, dur: 5, in: 0, speed: 1, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, effects: [], keyframes: {}, ...props };
}
export function splitClip(seq, clip, t) {
  if (t <= clip.start + 0.03 || t >= clipEnd(clip) - 0.03) return null;
  const left = clip.dur; const cut = t - clip.start;
  const right = JSON.parse(JSON.stringify(clip)); right.id = uid('clip');
  right.start = t; right.dur = left - cut; right.in = (clip.in || 0) + cut * (clip.speed || 1); right.transitionIn = null;
  // keyframes: shift times for the right part
  for (const k of Object.keys(right.keyframes || {})) right.keyframes[k] = right.keyframes[k].map((kf) => ({ ...kf, t: kf.t - cut })).filter((kf) => kf.t >= -0.001);
  for (const k of Object.keys(clip.keyframes || {})) clip.keyframes[k] = clip.keyframes[k].filter((kf) => kf.t <= cut + 0.001);
  clip.dur = cut; if (clip.anim) clip.anim = { ...clip.anim, out: 'none' }; if (right.anim) right.anim = { ...right.anim, in: 'none' };
  // linked clips cut at the same time stay linked piece by piece: the right-hand pieces share a new link
  if (clip.link) right.link = clip.link.replace(/@.*$/, '') + '@' + Math.round(t * 1e4);
  seq.clips.push(right);
  if (right.link) { // a synced sound and its video cut together: the right-hand sound belongs to the right-hand video
    const v = seq.clips.find((x) => x.type === 'video' && x.link === right.link);
    for (const x of seq.clips) if (x.sync && x.link === right.link) { if (v) x.sync = { ...x.sync, clip: v.id }; else if (x === right) x.sync = { ...x.sync, clip: null }; }
  }
  return right;
}
/** The clips linked with c (c first), e.g. a video clip and the sound synced to it. */
export function linkGroup(seq, c) { return !c ? [] : c.link ? [c, ...seq.clips.filter((x) => x !== c && x.link === c.link)] : [c]; }
/** After copying clips: give each copied group its own link, point copied synced sound at the copied video, and
 * turn a synced sound copied without its video into a plain sound clip. idMap: old clip id -> new clip id. */
export function relink(news, idMap) {
  const links = new Map();
  for (const n of news) if (n.link) { if (!links.has(n.link)) links.set(n.link, uid('lnk')); n.link = links.get(n.link); }
  for (const n of news) {
    if (n.sync) { const v = idMap.get(n.sync.clip); if (v) n.sync = { ...n.sync, clip: v }; else { delete n.sync; delete n.link; } }
  }
  for (const n of news) if (n.link && news.filter((x) => x.link === n.link).length < 2) delete n.link;
}
export function rippleDelete(seq, ids) {
  const removed = seq.clips.filter((c) => ids.includes(c.id));
  seq.clips = seq.clips.filter((c) => !ids.includes(c.id));
  for (const r of removed) for (const c of seq.clips) if (c.track === r.track && c.start >= clipEnd(r) - 0.001) c.start = Math.max(0, c.start - r.dur);
}
/** Remove time range [a,b) from tracks, splitting clips and closing the gap (used by silence removal). */
export function rippleRemoveRange(seq, trackIds, a, b) {
  const len = b - a; const out = [];
  const shiftKf = (c, cut) => { for (const k of Object.keys(c.keyframes || {})) c.keyframes[k] = c.keyframes[k].map((kf) => ({ ...kf, t: kf.t - cut })).filter((kf) => kf.t >= -0.001); };
  for (const c of seq.clips) {
    if (!trackIds.includes(c.track)) { out.push(c); continue; }
    const s = c.start, e = clipEnd(c);
    if (e <= a + 1e-6) { out.push(c); continue; }
    if (s >= b - 1e-6) { c.start -= len; out.push(c); continue; }
    if (s < a && e > b) {
      const right = JSON.parse(JSON.stringify(c)); right.id = uid('clip'); const cut = b - s;
      right.in = (c.in || 0) + cut * (c.speed || 1); right.dur = e - b; right.start = a; right.transitionIn = null; shiftKf(right, cut);
      c.dur = a - s; out.push(c, right); continue;
    }
    if (s < a) { c.dur = a - s; out.push(c); continue; }
    if (e > b) { const cut = b - s; c.in = (c.in || 0) + cut * (c.speed || 1); c.dur = e - b; c.start = a; shiftKf(c, cut); out.push(c); continue; }
  }
  seq.clips = out;
}

/* ---------- Voiceover ducking ---------- */
// An audio clip with duck set (0..1) turns the video clips' own sound down to that level while it plays.
export const DUCK = { keep: null, lower: 0.3, mute: 0 };
export const duckName = (d) => (d == null ? 'keep' : d <= 0.001 ? 'mute' : 'lower');
const DUCK_RAMP = 0.25; // seconds to fade down before and back up after
/** How much of the video's own sound plays at time t (1 = all of it). */
export function duckAt(seq, t) {
  let f = 1;
  for (const x of seq.clips) {
    if (x.duck == null || x.type !== 'audio' || x.muted) continue;
    const a = x.start, b = x.start + x.dur; if (t < a - DUCK_RAMP || t > b + DUCK_RAMP) continue;
    if (seq.tracks.find((r) => r.id === x.track)?.muted) continue;
    const k = t < a ? (a - t) / DUCK_RAMP : t > b ? (t - b) / DUCK_RAMP : 0;
    f = Math.min(f, x.duck + (1 - x.duck) * k);
  }
  return f;
}

/* ---------- Keyframes ---------- */
export function evalProp(clip, path, local, base) {
  const kfs = clip.keyframes?.[path]; if (!kfs || !kfs.length) return base;
  if (local <= kfs[0].t) return kfs[0].v;
  const last = kfs[kfs.length - 1]; if (local >= last.t) return last.v;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (local >= a.t && local <= b.t) {
      if (a.ease === 'hold') return local >= b.t ? b.v : a.v;
      const p = (local - a.t) / Math.max(1e-6, b.t - a.t);
      return lerpValue(a.v, b.v, easeOf(a)(p));
    }
  }
  return base;
}
export function setKeyframe(clip, path, t, v, ease = 'ease') {
  clip.keyframes ||= {}; const list = clip.keyframes[path] ||= [];
  const i = list.findIndex((k) => Math.abs(k.t - t) < 1 / 60);
  if (i >= 0) list[i] = { ...list[i], v }; else list.push({ t, v, ease });
  list.sort((a, b) => a.t - b.t);
}
export function removeKeyframe(clip, path, t) { const list = clip.keyframes?.[path]; if (!list) return; clip.keyframes[path] = list.filter((k) => Math.abs(k.t - t) > 1 / 60); if (!clip.keyframes[path].length) delete clip.keyframes[path]; }
export const hasKeyframes = (clip, path) => !!clip.keyframes?.[path]?.length;

/* ---------- Media probing, thumbnails and waveforms (cached per asset) ---------- */
/** Browser-recorded WebM files report an infinite duration until you seek to the end. */
export async function realDuration(el) {
  if (isFinite(el.duration) && el.duration > 0) return el.duration;
  await new Promise((r) => { const done = () => { el.removeEventListener('durationchange', check); r(); }; const check = () => { if (isFinite(el.duration)) done(); }; el.addEventListener('durationchange', check); el.currentTime = 1e7; setTimeout(done, 2500); });
  const d = el.duration; el.currentTime = 0;
  return isFinite(d) && d > 0 ? d : 10;
}
const probeCache = new Map();
export async function probeMedia(project, asset) {
  if (probeCache.has(asset.id)) return probeCache.get(asset.id);
  const p = (async () => {
    const url = await project.assets.url(asset.id);
    if (asset.type === 'image') { const img = new Image(); img.src = url; await img.decode().catch(() => { }); return { w: img.naturalWidth, h: img.naturalHeight, duration: 5 }; }
    const el = document.createElement(asset.type === 'audio' ? 'audio' : 'video'); el.preload = 'metadata'; el.src = url;
    await new Promise((r) => { el.onloadedmetadata = r; el.onerror = r; setTimeout(r, 8000); });
    const d = await realDuration(el);
    const fps = asset.type === 'video' ? footageRate(await fileRate(project, asset)) : null;
    return { w: el.videoWidth || 0, h: el.videoHeight || 0, duration: d, hasAudio: true, fps };
  })();
  probeCache.set(asset.id, p); return p;
}
/** A video file's own frame rate, from the timing of its frames in the file (nothing is decoded, so it works for any
 * camera's codec). null when the file cannot be read. */
async function fileRate(project, asset) {
  try {
    const M = await import('mediabunny'); const blob = await project.assets.blob(asset.id); if (!blob) return null;
    const input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
    try {
      const v = await input.getPrimaryVideoTrack(); if (!v) return null;
      if (v.computeFrameRateMetrics) { const m = await v.computeFrameRateMetrics({ targetPacketCount: 240 }); return m.bestGuessFrameRate || m.averageFrameRate || null; }
      return (await v.computePacketStats(240)).averagePacketRate || null;
    } finally { input.dispose?.(); }
  } catch { return null; }
}

const thumbCache = new Map();
/** Returns an array of small frame images (dataURL-free ImageBitmaps) for a video asset. */
export function videoThumbs(project, assetId, count = 12) {
  // read from the video's proxy when it has one: a small copy is much quicker to pull pictures from
  const px = project.assets.get(assetId)?.meta?.proxy?.id; const src = px && project.assets.get(px) ? px : assetId;
  const key = src + ':' + count; if (thumbCache.has(key)) return thumbCache.get(key);
  const p = (async () => {
    const url = await project.assets.url(src); const v = document.createElement('video'); v.src = url; v.muted = true; v.preload = 'auto';
    await new Promise((r) => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 8000); });
    const out = []; const d = await realDuration(v); const c = document.createElement('canvas'); c.height = 54; c.width = Math.round(54 * ((v.videoWidth || 16) / (v.videoHeight || 9)));
    const x = c.getContext('2d');
    for (let i = 0; i < count; i++) {
      v.currentTime = Math.min(d - 0.05, (d * (i + 0.5)) / count);
      await new Promise((r) => { const done = () => { v.removeEventListener('seeked', done); r(); }; v.addEventListener('seeked', done); setTimeout(done, 1500); });
      x.drawImage(v, 0, 0, c.width, c.height); out.push(await createImageBitmap(c));
    }
    v.removeAttribute('src'); v.load();
    return { frames: out, duration: d, w: c.width, h: c.height };
  })();
  thumbCache.set(key, p); return p;
}

const waveCache = new Map();
/** Peak data for an audio/video asset: Float32Array of max abs values per bucket, plus raw decode for analysis. */
export function waveform(project, assetId, buckets = 2000) {
  const key = assetId; if (waveCache.has(key)) return waveCache.get(key);
  const p = (async () => {
    const blob = await project.assets.blob(assetId); if (!blob) return null;
    const ctx = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 2, 44100);
    let buf; try { buf = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return null; }
    const ch = buf.getChannelData(0); const n = ch.length; const peaks = new Float32Array(buckets); const step = n / buckets;
    for (let i = 0; i < buckets; i++) { let m = 0; const s = Math.floor(i * step), e = Math.min(n, Math.floor((i + 1) * step)); for (let j = s; j < e; j += 4) { const v = Math.abs(ch[j]); if (v > m) m = v; } peaks[i] = m; }
    return { peaks, duration: buf.duration, buffer: buf };
  })();
  waveCache.set(key, p); return p;
}
