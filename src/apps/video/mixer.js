// The sound mixer of Enterprise Video: a strip per track (level meter, volume fader, pan, mute, solo) and the
// master (meter, volume, limiter, loudness). Changes are heard at once while the video plays.
import { h, clear, clamp, fmtTime } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, toast, progress } from '../../core/ui.js';
import { masterOf, gainToDb, Mixer, LoudnessMeter, clipLoudness, anySolo } from './audio-mix.js';

/* Fader position (0 bottom … 1 top) ↔ gain: +6 dB at the top, 0 dB at 87%, silence at the bottom (like the timeline's volume lines). */
const fPos = (g) => (g <= 0.0001 ? 0 : clamp((20 * Math.log10(g) + 40) / 46, 0, 1));
const fGain = (p) => (p <= 0.004 ? 0 : Math.pow(10, (p * 46 - 40) / 20));
const dbLabel = (g) => (g <= 0.0001 ? '−∞' : (g >= 0.9995 ? '+' : '') + (20 * Math.log10(g)).toFixed(1));
/** Tracks that carry sound: audio tracks and video tracks (not the Titles track). */
export const soundTracks = (seq) => seq.tracks.filter((t) => t.kind === 'audio' || (t.kind === 'video' && !t.id.startsWith('t')));

export function createMixer(E) {
  const el = h('div.mx');
  let raf = 0; const meters = []; // { draw(levels) , node }
  const buf = new Float32Array(2048);
  const level = (an) => { if (!an) return { peak: 0, rms: 0 }; an.getFloatTimeDomainData(buf); let p = 0, s = 0; for (let i = 0; i < buf.length; i++) { const v = buf[i]; const a = v < 0 ? -v : v; if (a > p) p = a; s += v * v; } return { peak: p, rms: Math.sqrt(s / buf.length) }; };

  // one undo step per drag; the change is saved when the drag ends
  let open = false;
  const live = (label, fn) => { if (!open) { E.seqCtx.history.checkpoint(label, { merge: false }); open = true; } fn(E.seq); E.engine.updateMix(); };
  const done = (label) => { open = false; E.seqCtx.changed(label, { soft: true }); };

  function meter() {
    const cv = h('canvas.mx-meter', { width: 10, height: 160 }); let hold = 0, holdT = 0, cur = 0;
    return { el: cv, draw(lv) {
      const x = cv.getContext('2d'); const H = cv.height, W = cv.width; x.clearRect(0, 0, W, H);
      const pos = (v) => clamp((gainToDb(v) + 60) / 66, 0, 1); // −60 … +6 dB
      cur = Math.max(pos(lv.rms * 1.414), cur - 0.025); if (pos(lv.peak) >= hold || performance.now() - holdT > 1200) { hold = pos(lv.peak); holdT = performance.now(); }
      const g = x.createLinearGradient(0, H, 0, 0); g.addColorStop(0, '#2fbf71'); g.addColorStop(0.75, '#2fbf71'); g.addColorStop(0.87, '#f5c542'); g.addColorStop(0.94, '#ef4444');
      x.fillStyle = 'rgba(255,255,255,.06)'; x.fillRect(0, 0, W, H); x.fillStyle = g; x.fillRect(0, H * (1 - cur), W, H * cur);
      x.fillStyle = hold > 0.909 ? '#ef4444' : '#e5e7eb'; x.fillRect(0, Math.round(H * (1 - hold)), W, 2);
    } };
  }
  function fader(value, onInput, onChange) {
    const input = h('input.mx-fader', { type: 'range', min: 0, max: 1000, value: Math.round(fPos(value) * 1000), orient: 'vertical', title: 'Volume (double-click for 0 dB)' });
    const out = h('div.mx-db', dbLabel(value));
    input.addEventListener('input', () => { const g = fGain(+input.value / 1000); out.textContent = dbLabel(g); onInput(g); });
    input.addEventListener('change', () => onChange());
    input.addEventListener('dblclick', () => { input.value = Math.round(fPos(1) * 1000); out.textContent = dbLabel(1); onInput(1); onChange(); });
    return { input, out };
  }
  function panKnob(value, onInput, onChange) {
    const input = h('input.mx-pan', { type: 'range', min: -100, max: 100, value: Math.round((value || 0) * 100), title: 'Pan: left or right (double-click to center)' });
    const out = h('div.mx-pan-val'); const lab = (v) => (v === 0 ? 'C' : v < 0 ? 'L' + -v : 'R' + v); out.textContent = lab(+input.value);
    input.addEventListener('input', () => { out.textContent = lab(+input.value); onInput(+input.value / 100); });
    input.addEventListener('change', () => onChange());
    input.addEventListener('dblclick', () => { input.value = 0; out.textContent = 'C'; onInput(0); onChange(); });
    return h('div.mx-pan-box', input, out);
  }
  function strip(tr) {
    const m = meter(); const solo = anySolo(E.seq);
    const f = fader(tr.volume ?? 1, (g) => live('Track volume', (s) => { s.tracks.find((t) => t.id === tr.id).volume = g; }), () => done('Track volume'));
    const ms = (on, label, title, cls, fn) => h('button', { type: 'button', class: 'mx-btn ' + cls + (on ? ' on' : ''), title, onclick: fn }, label);
    const strip = h('div', { class: 'mx-strip' + (tr.muted || (solo && !tr.solo) ? ' quiet' : '') },
      h('div.mx-name', { title: tr.name }, h('span', tr.name)),
      panKnob(tr.pan || 0, (v) => live('Pan', (s) => { s.tracks.find((t) => t.id === tr.id).pan = v; }), () => done('Pan')),
      h('div.mx-body', f.input, m.el), f.out,
      h('div.mx-btns', ms(tr.muted, 'M', 'Mute this track', 'mute', () => E.edit(tr.muted ? 'Unmute track' : 'Mute track', (s) => { const t = s.tracks.find((x) => x.id === tr.id); t.muted = !t.muted; })),
        ms(tr.solo, 'S', 'Solo: hear only this track (and other soloed tracks)', 'solo', () => E.edit(tr.solo ? 'Unsolo track' : 'Solo track', (s) => { const t = s.tracks.find((x) => x.id === tr.id); t.solo = !t.solo; }))));
    meters.push({ m, node: () => E.engine.audio?.buses.get(tr.id)?.meter });
    return strip;
  }
  function masterStrip() {
    const mst = masterOf(E.seq); const L = meter(), R = meter();
    const f = fader(mst.volume ?? 1, (g) => live('Master volume', (s) => { s.master = { ...masterOf(s), volume: g }; }), () => done('Master volume'));
    const lim = h('button', { type: 'button', class: 'mx-btn lim' + (mst.limiter !== false ? ' on' : ''), title: 'Limiter: keeps the mix from getting too loud and distorting (recommended)', onclick: () => E.edit('Limiter', (s) => { s.master = { ...masterOf(s), limiter: masterOf(s).limiter === false }; }) }, 'Limit');
    // the master meter needs the two channels apart
    const a = E.engine.ensureAudio();
    if (!a.split) { a.split = a.ctx.createChannelSplitter(2); a.metL = a.ctx.createAnalyser(); a.metR = a.ctx.createAnalyser(); a.metL.fftSize = a.metR.fftSize = 2048; a.master.connect(a.split); a.split.connect(a.metL, 0); a.split.connect(a.metR, 1); }
    meters.push({ m: L, node: () => a.metL }, { m: R, node: () => a.metR });
    return h('div.mx-strip.master', h('div.mx-name', icon('volume-2', 12), h('span', 'Master')), h('div.mx-pan-box.mx-spacer'), h('div.mx-body', f.input, L.el, R.el), f.out, h('div.mx-btns', lim));
  }

  async function measure() {
    const s = E.seq; const total = E.engine.duration(); if (!total) { toast('Add something with sound first.'); return; }
    const io = s.inPoint != null && s.outPoint != null ? [s.inPoint, s.outPoint] : [0, total];
    const mx = new Mixer(E.ctx.project, s, { from: io[0], to: io[1], sampleRate: 48000, seconds: 2 }); if (!mx.hasSound) { toast('No sound on the timeline.'); return; }
    const p = progress({ title: 'Measuring loudness…' }); const lm = new LoudnessMeter(48000); let n = 0;
    try { for await (const [l, r] of mx.chunks()) { if (p.cancelled) return; lm.push(l, r); n += l.length; p.set(n / mx.total, `${fmtTime(n / 48000)} of ${fmtTime(mx.total / 48000)}`); } } finally { p.close(); }
    lastLoud = lm.result(); render();
  }
  let lastLoud = null;
  function loudnessBox() {
    const r = lastLoud;
    const box = h('div.mx-loud', h('div.mx-loud-head', icon('circle-gauge', 14), h('span', 'Loudness'), h('div.spacer'), button({ label: r ? 'Measure again' : 'Measure', size: 'sm', onClick: measure })));
    if (!r) { box.append(h('div.small.muted', 'Measures how loud the finished video sounds (LUFS), the way YouTube, Spotify and TV do.')); return box; }
    if (r.lufs == null) { box.append(h('div.small.muted', 'Silent.')); return box; }
    box.append(h('div.mx-loud-val', h('b', r.lufs.toFixed(1) + ' LUFS'), h('span', ` · peak ${r.peakDb.toFixed(1)} dB`)));
    const target = (t, name) => button({ label: `Make it ${t} LUFS (${name})`, size: 'sm', variant: 'subtle', onClick: () => {
      const gain = Math.pow(10, (t - r.lufs) / 20);
      E.edit('Match loudness', (s) => { const m = masterOf(s); s.master = { ...m, volume: clamp((m.volume ?? 1) * gain, 0, 4), limiter: true }; });
      lastLoud = null; toast(`Master volume set for about ${t} LUFS. Measure again to check.`, { kind: 'ok' });
    } });
    box.append(h('div.mx-loud-btns', target(-14, 'online video'), target(-16, 'podcasts'), target(-23, 'TV')));
    return box;
  }

  function render() {
    meters.length = 0; clear(el);
    const tracks = soundTracks(E.seq);
    el.append(h('div.mx-strips', h('div.mx-tracks', ...tracks.map(strip)), masterStrip()), loudnessBox(),
      h('div.small.muted.mx-hint', 'Drag a clip’s yellow line on the timeline to change one clip, or use these faders for a whole track. Press play to see the meters.'));
  }
  function tick() {
    raf = requestAnimationFrame(tick); if (!el.isConnected) return;
    const playing = E.engine.playing;
    for (const mm of meters) mm.m.draw(playing ? level(mm.node()) : { peak: 0, rms: 0 });
  }
  return { el, render, start() { cancelAnimationFrame(raf); render(); tick(); }, stop() { cancelAnimationFrame(raf); } };
}

/** "Even out loudness" for selected clips: sets each clip's volume so they all sound about as loud (target in LUFS). */
export async function evenOutLoudness(E, clips, target = -16) {
  clips = clips.filter((c) => (c.type === 'video' || c.type === 'audio') && c.assetId); if (!clips.length) { toast('Select clips with sound.'); return; }
  const p = progress({ title: 'Measuring clips…' }); const found = [];
  try {
    for (let i = 0; i < clips.length; i++) { if (p.cancelled) return; p.set(i / clips.length, clips.length > 1 ? `Clip ${i + 1} of ${clips.length}` : ''); const r = await clipLoudness(E.ctx.project, clips[i]); if (r?.lufs != null) found.push([clips[i].id, r.lufs]); }
  } finally { p.close(); }
  if (!found.length) { toast('These clips are silent.'); return; }
  E.edit('Even out loudness', (s) => { for (const [id, l] of found) { const c = s.clips.find((x) => x.id === id); if (c) { c.volume = clamp(Math.pow(10, (target - l) / 20), 0, 4); if (c.keyframes?.volume) delete c.keyframes.volume; } } });
  toast(found.length > 1 ? `${found.length} clips now sound about equally loud (${target} LUFS).` : `Clip volume set for ${target} LUFS.`, { kind: 'ok' });
}

export const MIXER_CSS = `
.mx { display: flex; flex-direction: column; gap: 10px; padding: 10px; min-height: 0; }
.mx-strips { display: flex; gap: 6px; align-items: flex-start; }
.mx-tracks { display: flex; gap: 6px; overflow-x: auto; flex: 1; min-width: 0; padding-bottom: 4px; }
.mx-strip { flex: none; width: 58px; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 4px; border-radius: 8px; background: var(--bg-3); border: 1px solid var(--line); }
.mx-strip.master { background: color-mix(in srgb, var(--bg-3) 85%, var(--accent) 15%); }
.mx-strip.quiet { opacity: .55; }
.mx-name { display: flex; align-items: center; justify-content: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--text-2); max-width: 100%; }
.mx-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mx-body { display: flex; gap: 4px; align-items: stretch; height: 160px; }
.mx-fader { writing-mode: vertical-lr; direction: rtl; width: 22px; height: 160px; margin: 0; accent-color: var(--accent); }
.mx-meter { width: 8px; height: 160px; border-radius: 2px; display: block; }
.mx-db { font: 600 11px var(--mono); color: var(--text); }
.mx-pan-box { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; min-height: 30px; }
.mx-pan { width: 100%; margin: 0; accent-color: var(--text-3); }
.mx-pan-val { font: 10.5px var(--mono); color: var(--text-3); }
.mx-btns { display: flex; gap: 4px; }
.mx-btn { min-width: 24px; height: 22px; padding: 0 5px; border-radius: 5px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font: 700 11px var(--font, inherit); cursor: pointer; }
.mx-btn.mute.on { background: #3b82f6; border-color: #3b82f6; color: #fff; }
.mx-btn.solo.on { background: #eab308; border-color: #eab308; color: #111; }
.mx-btn.lim.on { background: #2fbf71; border-color: #2fbf71; color: #062; }
.mx-loud { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; background: var(--bg-2); }
.mx-loud-head { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; }
.mx-loud-val b { font-size: 15px; }
.mx-loud-val span { color: var(--text-3); font-size: 12px; }
.mx-loud-btns { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.mx-hint { padding: 0 2px; }
`;
