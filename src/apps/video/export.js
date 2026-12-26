// Export the timeline to a file. The fast path (render.js) decodes, draws and encodes every frame exactly and
// is usually faster than real time; computers without video encoding support record the preview instead.
import { h, fmtTime, fmtBytes } from '../../core/dom.js';
import { modal, segmented, field, toast, select, progress } from '../../core/ui.js';
import { fastExportAvailable, pickCodecs, renderVideo, renderAudio, CODEC_NAMES } from './render.js';
import { RATES, rateLabel, sameRate } from './rates.js';

const even = (v) => Math.max(2, Math.round(v / 2) * 2);
/** Output sizes for this project, by the length of its short side (never more than 8K). */
export function sizeOptions(seq) {
  const short = Math.min(seq.w, seq.h); const out = [{ value: 'project', label: `Same as project (${seq.w} × ${seq.h})`, scale: 1 }];
  for (const [p, name] of [[2160, '4K'], [1440, '1440p'], [1080, '1080p (Full HD)'], [720, '720p'], [480, '480p (small)']]) {
    if (p === short) continue; const s = p / short; if (Math.max(seq.w, seq.h) * s > 7680) continue;
    out.push({ value: String(p), label: `${name} (${even(seq.w * s)} × ${even(seq.h * s)})`, scale: s });
  }
  return out;
}
export const QUALITIES = [
  { value: 'best', label: 'Best (large file)', bpp: 0.24 },
  { value: 'high', label: 'High', bpp: 0.13 },
  { value: 'good', label: 'Good', bpp: 0.075 },
  { value: 'small', label: 'Small file (web, email)', bpp: 0.04 },
];
export const bitrateFor = (w, h, fps, q) => Math.round(Math.min(160e6, Math.max(1e6, w * h * Math.min(fps, 60) * (QUALITIES.find((x) => x.value === q) || QUALITIES[1]).bpp)));
const safeName = (E) => (E.ctx.project.current?.name || 'Video').replace(/[^\w\- ]+/g, '').trim() || 'Video';

export async function exportDialog(E) {
  const seq = E.seq; const total = E.engine.duration();
  if (!total) { toast('Add something to the timeline first.', { kind: 'warn' }); return; }
  const fast = fastExportAvailable(); const aac = fast && (await pickCodecs('m4a', {}).catch(() => ({}))).audio === 'aac'; const hasIO = seq.inPoint != null && seq.outPoint != null && seq.outPoint - seq.inPoint > 0.05;
  const st = { format: 'mp4', size: 'project', fps: seq.fps, quality: 'high', range: hasIO ? 'io' : 'all' };
  const sizes = sizeOptions(seq);
  const info = h('div.small.muted'), codecLine = h('div.small.muted');
  const range = () => (st.range === 'io' ? [Math.max(0, seq.inPoint), Math.min(total, seq.outPoint)] : [0, total]);
  const dims = () => { const s = sizes.find((x) => x.value === st.size)?.scale || 1; return [even(seq.w * s), even(seq.h * s)]; };
  const sound = () => st.format === 'wav' || st.format === 'm4a';
  let check = 0;
  const upd = async () => {
    const [a, b] = range(); const d = b - a; const [w, hh] = dims(); const br = bitrateFor(w, hh, st.fps, st.quality);
    for (const el of videoOnly) el.style.display = sound() ? 'none' : '';
    info.textContent = sound()
      ? `${fmtTime(d)} of sound · about ${fmtBytes(st.format === 'wav' ? d * 48000 * 4 : d * 32000)}`
      : `${w} × ${hh} · ${rateLabel(st.fps)} fps · ${fmtTime(d)} · about ${fmtBytes(((br + 192000) / 8) * d)}`;
    if (!fast || sound()) { codecLine.textContent = !fast && !sound() ? 'This computer records the preview as it plays, so exporting takes as long as the video.' : ''; return; }
    const id = ++check; const c = await pickCodecs(st.format, { width: w, height: hh, bitrate: br }).catch(() => ({}));
    if (id !== check) return;
    codecLine.textContent = c.video ? `${CODEC_NAMES[c.video]} video${c.audio ? ' with ' + CODEC_NAMES[c.audio] + ' sound' : ''}. Every frame is rendered exactly, usually faster than real time.`
      : `This computer cannot make ${st.format.toUpperCase()} files at this size. Try ${st.format === 'mp4' ? 'WebM' : 'MP4'} or a smaller size, or it will record the preview in real time.`;
  };
  const sizeSel = select({ options: sizes, value: st.size, onChange: (v) => { st.size = v; upd(); } });
  // The project's own rate first; film and TV rates (23.976, 29.97, 59.94…) are written with exact frame timing.
  const fpsOpts = [seq.fps, ...RATES.map((r) => r.fps).filter((f) => !sameRate(f, seq.fps))].map((f) => ({ value: rateLabel(f), label: sameRate(f, seq.fps) ? `${rateLabel(f)} fps (project)` : `${rateLabel(f)} fps` }));
  const rateOf = (label) => (sameRate(+label, seq.fps) || label === rateLabel(seq.fps) ? seq.fps : RATES.find((r) => r.label === label)?.fps ?? +label);
  const videoOnly = [
    field('Size', sizeSel),
    field('Frame rate', select({ options: fpsOpts, value: rateLabel(st.fps), onChange: (v) => { st.fps = rateOf(v); upd(); } })),
    field('Quality', select({ options: QUALITIES, value: st.quality, onChange: (v) => { st.quality = v; upd(); } })),
  ];
  const fmts = [{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }, { value: 'wav', label: 'Sound (WAV)' }];
  if (aac) fmts.push({ value: 'm4a', label: 'Sound (M4A)' });
  modal({ title: 'Export', icon: 'download', width: 500, body: h('div.stack',
    field('Format', segmented({ options: fmts, value: st.format, onChange: (v) => { st.format = v; upd(); } })),
    ...videoOnly,
    field('Range', segmented({ options: [{ value: 'all', label: 'Whole video' }, { value: 'io', label: hasIO ? `In to out (${fmtTime(seq.outPoint - seq.inPoint)})` : 'In to out (press I and O)', disabled: !hasIO }], value: st.range, onChange: (v) => { st.range = v; upd(); } })),
    info, codecLine),
    actions: [{ label: 'Cancel' }, { label: 'Export', primary: true, onClick: () => { const [from, to] = range(); const [w, hh] = dims(); runExport(E, { ...st, from, to, width: w, height: hh, bitrate: bitrateFor(w, hh, st.fps, st.quality) }); } }] });
  upd();
}

/** opts: { format, from, to, width, height, fps, bitrate } */
/** Exports with the given options; anything left out uses the project's size, frame rate and whole length, MP4, high quality. */
export async function runExport(E, opts = {}) {
  const seq = E.seq; const o0 = { format: 'mp4', from: 0, to: E.engine.duration(), fps: seq.fps || 30, width: even(seq.w), height: even(seq.h), ...opts };
  opts = { ...o0, bitrate: o0.bitrate || bitrateFor(o0.width, o0.height, o0.fps, o0.quality || 'high') };
  const sound = opts.format === 'wav' || opts.format === 'm4a';
  if (!sound && !fastExportAvailable()) return recordExport(E, opts);
  const p = progress({ title: sound ? 'Exporting sound…' : 'Exporting video…' }); const t0 = performance.now(); const len = opts.to - opts.from;
  const report = (done, n) => {
    const s = (performance.now() - t0) / 1000; const f = done / n; const speed = (f * len) / Math.max(0.001, s); const left = f > 0.02 ? (s / f) * (1 - f) : null;
    p.set(f, sound ? `${Math.round(f * 100)}%` : `Frame ${done} of ${n}` + (s > 1 ? ` · ${speed.toFixed(1)}× real time` : '') + (left != null && s > 2 ? ` · about ${fmtTime(left)} left` : ''));
  };
  try {
    const r = sound ? await renderAudio(E, { ...opts, onProgress: report, cancelled: () => p.cancelled })
      : await renderVideo(E, { ...opts, onProgress: report, cancelled: () => p.cancelled });
    p.close(); if (!r) { toast('Export cancelled.'); return; }
    await E.ctx.platform.download(r.blob, safeName(E) + r.ext);
    toast(`Exported ${fmtBytes(r.blob.size)} in ${fmtTime((performance.now() - t0) / 1000)}`, { kind: 'ok' });
  } catch (e) {
    p.close();
    if (e?.code === 'NO_ENCODER' && !sound) { toast(e.message + ' Recording the preview instead.', { kind: 'warn', ms: 5000 }); return recordExport(E, opts); }
    console.error(e); toast('Export failed: ' + (e?.message || e), { kind: 'error', ms: 6000 });
  }
}

/* ---------- Fallback: record the preview in real time ---------- */
function pickMime(prefer) {
  const opts = prefer === 'webm' ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return opts.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}
export async function recordExport(E, opts) {
  const engine = E.engine; const seq = E.seq; const { from, to } = opts; const len = to - from;
  const mime = pickMime(opts.format);
  if (!mime) { toast('Video export is not supported on this computer.', { kind: 'error' }); return; }
  const oldQ = engine.quality; engine.pause(); engine.applySize(opts.width / seq.w);
  const audio = engine.ensureAudio(); if (audio.ctx.state === 'suspended') await audio.ctx.resume();
  const dest = audio.ctx.createMediaStreamDestination(); audio.master.connect(dest);
  const stream = new MediaStream([...engine.comp.canvas.captureStream(opts.fps || seq.fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: opts.bitrate, audioBitsPerSecond: 192000 });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  let cancelled = false;
  const bar = h('div.progress-fill'); const label = h('div.progress-label', 'Preparing…');
  const m = modal({ title: 'Recording video…', width: 420, closable: false, body: h('div.stack', h('div.progress', bar), label, h('div.small.muted', 'Keep Enterprise open while it records. The preview plays along.')), actions: [{ label: 'Cancel', onClick: () => { cancelled = true; engine.pause(); return true; } }] });
  const off = engine.on((ev) => { if (ev.type === 'time') { bar.style.width = ((ev.t - from) / len) * 100 + '%'; label.textContent = `${fmtTime(ev.t - from)} of ${fmtTime(len)}`; } });
  const done = new Promise((res) => { rec.onstop = res; });
  await engine.seek(from); await new Promise((r) => setTimeout(r, 250));
  engine.loop = false; engine.playEnd = to; rec.start(500); await engine.play();
  await new Promise((res) => { const o = engine.on((ev) => { if (ev.type === 'ended' || (ev.type === 'pause' && (cancelled || engine.time >= to - 0.05))) { o(); res(); } }); });
  await new Promise((r) => setTimeout(r, 200)); rec.stop(); await done;
  off(); audio.master.disconnect(dest); engine.playEnd = null; engine.applySize(oldQ); engine.requestRender(); m.close();
  if (cancelled) { toast('Export cancelled.'); return; }
  const blob = new Blob(chunks, { type: mime.split(';')[0] });
  await E.ctx.platform.download(blob, safeName(E) + (mime.startsWith('video/mp4') ? '.mp4' : '.webm'));
}
