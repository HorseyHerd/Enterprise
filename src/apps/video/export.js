// Export the timeline to a video file (rendered in real time with the GPU compositor).
import { h, fmtTime, fmtBytes } from '../../core/dom.js';
import { modal, segmented, field, button, toast, select } from '../../core/ui.js';

export const EXPORT_PRESETS = [
  { id: 'hd', name: 'HD 1080p', scale: 1, bitrate: 12e6 },
  { id: 'uhd', name: '4K (if project is 1080p)', scale: 2, bitrate: 40e6 },
  { id: '720', name: '720p (smaller file)', scale: 2 / 3, bitrate: 6e6 },
  { id: 'web', name: 'Web / email (small)', scale: 0.5, bitrate: 2.5e6 },
];
function pickMime(prefer) {
  const opts = prefer === 'webm' ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return opts.find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
}

export function exportDialog(E) {
  const seq = E.seq; const dur = E.engine.duration();
  if (!dur) { toast('Add something to the timeline first.', { kind: 'warn' }); return; }
  let preset = EXPORT_PRESETS[0], fmt = pickMime('mp4').startsWith('video/mp4') ? 'mp4' : 'webm';
  const info = h('div.small.muted');
  const upd = () => { info.textContent = `${Math.round(seq.w * preset.scale / 2) * 2} × ${Math.round(seq.h * preset.scale / 2) * 2} · ${seq.fps} fps · ${fmtTime(dur)} · about ${fmtBytes((preset.bitrate / 8) * dur)}. Rendering takes about as long as the video.`; };
  upd();
  modal({ title: 'Export video', icon: 'download', width: 480, body: h('div.stack',
    field('Quality', select({ options: EXPORT_PRESETS.map((p) => ({ value: p.id, label: p.name })), value: preset.id, onChange: (v) => { preset = EXPORT_PRESETS.find((p) => p.id === v); upd(); } })),
    field('Format', segmented({ options: [{ value: 'mp4', label: 'MP4' }, { value: 'webm', label: 'WebM' }], value: fmt, onChange: (v) => (fmt = v) })),
    info),
    actions: [{ label: 'Cancel' }, { label: 'Export', primary: true, onClick: () => runExport(E, preset, fmt) }] });
}

export async function runExport(E, preset, fmt) {
  const engine = E.engine; const seq = E.seq; const dur = engine.duration();
  const mime = pickMime(fmt);
  if (!mime) { toast('Video recording is not supported on this system.', { kind: 'error' }); return; }
  const oldQ = engine.quality; engine.pause(); engine.applySize(preset.scale);
  const audio = engine.ensureAudio(); if (audio.ctx.state === 'suspended') await audio.ctx.resume();
  const dest = audio.ctx.createMediaStreamDestination(); audio.master.connect(dest);
  const stream = new MediaStream([...engine.comp.canvas.captureStream(seq.fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: preset.bitrate, audioBitsPerSecond: 192000 });
  const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  let cancelled = false;
  const bar = h('div.progress-fill'); const label = h('div.progress-label', 'Preparing…');
  const m = modal({ title: 'Rendering video…', width: 420, closable: false, body: h('div.stack', h('div.progress', bar), label, h('div.small.muted', 'Keep Enterprise open while it renders. The preview plays along.')), actions: [{ label: 'Cancel', onClick: () => { cancelled = true; engine.pause(); return true; } }] });
  const off = engine.on((ev) => { if (ev.type === 'time') { bar.style.width = (ev.t / dur) * 100 + '%'; label.textContent = `${fmtTime(ev.t)} of ${fmtTime(dur)}`; } });
  const done = new Promise((res) => { rec.onstop = res; });
  await engine.seek(0); await new Promise((r) => setTimeout(r, 250));
  engine.loop = false; engine.playEnd = dur; rec.start(500); await engine.play();
  await new Promise((res) => { const o = engine.on((ev) => { if (ev.type === 'ended' || (ev.type === 'pause' && (cancelled || engine.time >= dur - 0.05))) { o(); res(); } }); });
  await new Promise((r) => setTimeout(r, 200)); rec.stop(); await done;
  off(); audio.master.disconnect(dest); engine.playEnd = null; engine.applySize(oldQ); engine.requestRender(); m.close();
  if (cancelled) { toast('Export cancelled.'); return; }
  const blob = new Blob(chunks, { type: mime.split(';')[0] });
  const name = (E.ctx.project.current.name || 'Video').replace(/[^\w\- ]+/g, '') + (mime.startsWith('video/mp4') ? '.mp4' : '.webm');
  await E.ctx.platform.download(blob, name);
}
