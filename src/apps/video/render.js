// Fast export for Enterprise Video. Every frame of every clip is decoded exactly (the computer's own video
// decoder, through Mediabunny), drawn by the same GPU compositor as the preview at full quality, and encoded
// with the computer's video encoder; the sound is mixed by audio-mix.js. Frame-exact, and usually much faster
// than real time. Sound and picture are written to the file together, a second at a time, so memory stays
// flat however long the video is.
import { makeCanvas } from '../../core/dom.js';
import { mediabunny, Mixer, wavBlob } from './audio-mix.js';
import { seekFrame } from './ai-video.js';

export const fastExportAvailable = () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined' && typeof AudioData !== 'undefined';

/** The frames of one video clip, decoded in order (or, for files the decoder cannot read, by seeking the player). */
class ClipFrames {
  static async open(project, c) {
    const f = new ClipFrames(); f.c = c;
    try {
      const M = await mediabunny(); const blob = await project.assets.blob(c.assetId); if (!blob) return null;
      f.input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS });
      const tr = await f.input.getPrimaryVideoTrack(); if (!tr) throw new Error('no video track');
      if (!(await tr.canDecode())) throw new Error('no decoder for ' + tr.codec);
      f.sink = new M.VideoSampleSink(tr); f.canvas = makeCanvas(tr.displayWidth, tr.displayHeight);
    } catch {
      f.input?.dispose?.(); f.input = null;
      const url = await project.assets.url(c.assetId); if (!url) return null;
      const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = url;
      await new Promise((r) => { v.onloadeddata = r; v.onerror = r; setTimeout(r, 10000); });
      if (!v.videoWidth) return null;
      f.el = v; f.canvas = makeCanvas(v.videoWidth, v.videoHeight);
    }
    f.x = f.canvas.getContext('2d'); return f;
  }
  /** Draw the frame on screen at source time t (seconds in the file) into this.canvas; returns its timestamp. */
  async at(t) {
    if (this.el) { const pts = await seekFrame(this.el, t); this.x.drawImage(this.el, 0, 0, this.canvas.width, this.canvas.height); this.bump(); return pts ?? t; }
    // going back, or far ahead (a later part of a long clip): start decoding from there
    if (!this.it || (this.cur && (t < this.cur.timestamp - 1e-3 || t > this.cur.timestamp + 4))) this.restart(t);
    for (;;) { // a frame counts as shown from 1 ms before its time: WebM stores times in whole milliseconds
      if (!this.peek) { const r = await this.it.next(); if (r.done) break; this.peek = r.value; }
      if (!this.cur || this.peek.timestamp <= t + 1e-3) { if (this.cur !== this.drawn) this.cur?.close(); else this.old = this.cur; this.cur = this.peek; this.peek = null; } else break;
    }
    if (this.cur && this.cur !== this.drawn) { this.cur.draw(this.x, 0, 0, this.canvas.width, this.canvas.height); this.old?.close(); this.old = null; this.drawn = this.cur; this.bump(); }
    return this.cur?.timestamp ?? t;
  }
  bump() { this.canvas._version = (this.canvas._version || 0) + 1; }
  restart(t) { this.it?.return?.(); for (const s of new Set([this.cur, this.peek, this.old])) s?.close(); this.cur = this.peek = this.old = this.drawn = null; this.it = this.sink.samples(Math.max(0, t - 0.25)); }
  close() { this.it?.return?.(); for (const s of new Set([this.cur, this.peek, this.old])) s?.close(); this.cur = this.peek = this.old = null; this.input?.dispose?.(); if (this.el) { this.el.removeAttribute('src'); this.el.load(); } }
}

const audioBuffer = (L, R, sr) => { const b = new AudioBuffer({ length: L.length, numberOfChannels: 2, sampleRate: sr }); b.copyToChannel(L, 0); b.copyToChannel(R, 1); return b; };
export const CODEC_NAMES = { avc: 'H.264', hevc: 'H.265', vp9: 'VP9', vp8: 'VP8', av1: 'AV1', aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis' };

/** Which codecs this computer can encode for a format: { video, audio } (null when it cannot). */
export async function pickCodecs(format, { width, height, bitrate }) {
  const M = await mediabunny();
  const video = format === 'm4a' ? null : await M.getFirstEncodableVideoCodec(format === 'webm' ? ['vp9', 'vp8', 'av1'] : ['avc', 'hevc', 'vp9', 'av1'], { width, height, bitrate }).catch(() => null);
  const audio = await M.getFirstEncodableAudioCodec(format === 'webm' ? ['opus', 'vorbis'] : ['aac', 'opus'], { numberOfChannels: 2, sampleRate: 48000 }).catch(() => null);
  return { video, audio };
}

/**
 * Render the timeline from `from` to `to` (seconds) to a file.
 * opts: { width, height, fps, bitrate, format: 'mp4' | 'webm', from, to, onProgress(done, total), cancelled() }
 * Returns { blob, ext, video, audio } (the codecs used), or null when cancelled.
 */
export async function renderVideo(E, opts) {
  const M = await mediabunny(); const engine = E.engine, seq = E.seq, project = E.ctx.project;
  const { width: W, height: H, fps, from, to, bitrate } = opts; const format = opts.format === 'webm' ? 'webm' : 'mp4';
  const codecs = await pickCodecs(format, { width: W, height: H, bitrate });
  if (!codecs.video) { const e = new Error('This computer has no video encoder for ' + format.toUpperCase() + ' files.'); e.code = 'NO_ENCODER'; throw e; }
  const SR = 48000; const mixer = new Mixer(project, seq, { from, to, sampleRate: SR, seconds: 1 });
  const withSound = mixer.hasSound && !!codecs.audio;
  const output = new M.Output({ format: format === 'webm' ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });

  const oldQ = engine.quality; engine.pause(); engine.exporting = true; engine.offline = { frames: new Map() };
  const readers = new Map(); let audioIt = null;
  try {
    engine.comp.setSize(W, H, seq.w, seq.h);
    if (seq.clips.some((c) => c.colorPro?.lut?.assetId)) { const { ProGPU } = await import('./color-pro.js'); await (engine.comp.pro ||= new ProGPU(engine.comp)).preload(project, seq); }
    const vs = new M.CanvasSource(engine.comp.canvas, { codec: codecs.video, quality: new M.Quality({ bitrate, bitrateMode: 'variable' }), keyFrameInterval: 2 });
    output.addVideoTrack(vs, { frameRate: fps });
    let as = null; if (withSound) { as = new M.AudioBufferSource({ codec: codecs.audio, quality: new M.Quality({ bitrate: codecs.audio === 'opus' ? 160000 : 192000 }) }); output.addAudioTrack(as); }
    await output.start();
    audioIt = withSound ? mixer.chunks() : null; let heard = 0, audioEnded = !withSound;
    const n = Math.max(1, Math.round((to - from) * fps));
    for (let i = 0; i < n; i++) {
      if (opts.cancelled?.()) { await output.cancel(); return null; }
      const t = from + i / fps; const onScreen = new Set();
      // the exact frame of each video clip on screen at t
      for (const a of engine.activeClips(t)) {
        const c = a.clip; if (c.type !== 'video' || !c.assetId) continue; onScreen.add(c.id);
        if (!readers.has(c.id)) readers.set(c.id, ClipFrames.open(project, c).catch(() => null));
        const fr = await readers.get(c.id); if (!fr) continue;
        const pts = await fr.at((c.in || 0) + a.local * (c.speed || 1));
        engine.offline.frames.set(c.id, { canvas: fr.canvas, pts });
      }
      for (const [id, p] of readers) if (!onScreen.has(id)) { const c = seq.clips.find((x) => x.id === id); if (!c || c.start + c.dur <= t) { p.then((f) => f?.close()); readers.delete(id); engine.offline.frames.delete(id); } }
      await engine.renderFrame(t, { forExport: true });
      await vs.add(i / fps, 1 / fps);
      // keep the sound up to a second ahead of the picture
      while (!audioEnded && heard < ((i + 1) / fps + 1) * SR) { const r = await audioIt.next(); if (r.done) { audioEnded = true; break; } await as.add(audioBuffer(r.value[0], r.value[1], SR)); heard += r.value[0].length; }
      opts.onProgress?.(i + 1, n);
    }
    while (!audioEnded) { const r = await audioIt.next(); if (r.done) break; await as.add(audioBuffer(r.value[0], r.value[1], SR)); }
    await output.finalize();
    return { blob: new Blob([output.target.buffer], { type: output.format.mimeType }), ext: output.format.fileExtension, video: codecs.video, audio: withSound ? codecs.audio : null };
  } catch (e) {
    try { if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel(); } catch { }
    throw e;
  } finally {
    audioIt?.return?.();
    for (const p of readers.values()) p.then((f) => f?.close());
    engine.offline = null; engine.exporting = false; engine.applySize(oldQ); engine.requestRender();
  }
}

/** The timeline's sound only: { blob, ext } as WAV, or M4A when this computer can encode AAC. Null when cancelled. */
export async function renderAudio(E, { from, to, format = 'wav', onProgress, cancelled }) {
  const SR = 48000; const mixer = new Mixer(E.ctx.project, E.seq, { from, to, sampleRate: SR, seconds: 2 }); let done = 0;
  if (format === 'm4a') {
    const M = await mediabunny(); const { audio } = await pickCodecs('m4a', {});
    if (audio === 'aac') {
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const as = new M.AudioBufferSource({ codec: 'aac', quality: new M.Quality({ bitrate: 256000 }) }); output.addAudioTrack(as); await output.start();
      for await (const [L, R] of mixer.chunks()) { if (cancelled?.()) { await output.cancel(); return null; } await as.add(audioBuffer(L, R, SR)); done += L.length; onProgress?.(done, mixer.total); }
      await output.finalize(); return { blob: new Blob([output.target.buffer], { type: 'audio/mp4' }), ext: '.m4a' };
    }
  }
  const chunks = [];
  for await (const ch of mixer.chunks()) { if (cancelled?.()) return null; chunks.push(ch); done += ch[0].length; onProgress?.(done, mixer.total); }
  return { blob: wavBlob(chunks, SR), ext: '.wav' };
}
