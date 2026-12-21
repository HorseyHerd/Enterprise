// Autotune for Enterprise Music: shows the sung pitch against the notes of the key, lets you choose how hard
// to correct it (natural, pop or robotic), previews the result and applies it. The heavy work runs in a worker.
import { h, clamp } from '../../core/dom.js';
import { button, select, slider, modal, segmented, toast } from '../../core/ui.js';
import { NOTE_NAMES, SCALES, keyName, inScale, midiName, freqMidi, detectKey } from './theory.js';
import { tuneCurve, trackPitch, psola, toMono, pitchHistogram, analyzeMusic } from './pitch.js';

let worker = null, seq = 0; const jobs = new Map();
function inline(type, data) { // fallback when workers are unavailable
  if (type === 'track') { const track = trackPitch(toMono(data.channels), data.sr); return { track, key: detectKey(pitchHistogram(track)) }; }
  if (type === 'tune') return { channels: psola(data.channels, data.sr, data.track, data.corr) };
  const r = analyzeMusic(toMono(data.channels), data.sr); return { key: detectKey(r.chroma), bpm: r.bpm, tempoConfidence: r.tempoConfidence };
}
/** Run a pitch job ('track' | 'tune' | 'analyze') in the worker. */
export function pitchJob(type, data, onProgress) {
  if (!worker) {
    try {
      worker = new Worker(new URL('./pitch-worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => { const m = e.data; const j = jobs.get(m.id); if (!j) return; if (m.type === 'progress') { j.onProgress?.(m.p); return; } jobs.delete(m.id); if (m.type === 'error') j.reject(new Error(m.message)); else j.resolve(m); };
      worker.onerror = (e) => { const err = new Error(e.message || 'The pitch worker stopped'); for (const j of jobs.values()) j.reject(err); jobs.clear(); worker = null; };
    } catch { worker = null; }
  }
  if (!worker) return new Promise((r) => setTimeout(() => r(inline(type, data)), 0));
  const id = ++seq; return new Promise((resolve, reject) => { jobs.set(id, { resolve, reject, onProgress }); worker.postMessage({ type, id, ...data }); });
}

export const TUNE_PRESETS = {
  natural: { label: 'Natural', speed: 0.12, amount: 0.75 },
  pop: { label: 'Pop', speed: 0.035, amount: 1 },
  robot: { label: 'Hard tune (robot)', speed: 0, amount: 1 },
};

/**
 * Open the autotune dialog. channels/sr: the clip's audio. key: the song key. onApply(channels, settings).
 * mode 'shift' starts as a pure pitch change (no tuning).
 */
export async function openAutotune({ name, channels, sr, key, ac, onApply, mode = 'tune', preset = 'pop' }) {
  if (!TUNE_PRESETS[preset]) preset = 'pop';
  const wait = toast('Listening to the pitch…', { ms: 0 });
  let track, detected;
  try { const r = await pitchJob('track', { channels, sr }); track = r.track; detected = r.key; } catch (e) { wait(); toast('Could not read the pitch: ' + e.message, { kind: 'error' }); return; }
  wait();
  const voicedCount = track.voiced.reduce((s, v) => s + v, 0);
  if (voicedCount < 10) { toast('No singing or other clear pitch found in this clip.', { kind: 'warn' }); return; }
  const set = { key: { ...key }, ...(mode === 'shift' ? { speed: 0.05, amount: 0, shift: 0 } : { ...TUNE_PRESETS[preset], shift: 0 }) }; delete set.label;
  let curve = tuneCurve(track, set), tuned = null, tunedFor = '', src = null, playT0 = 0, playFrom = 0, raf = 0, startAt = 0;
  const dur = channels[0].length / sr;

  const cv = h('canvas', { style: 'width:100%;height:260px;display:block;border-radius:10px;background:var(--bg);cursor:pointer' });
  const keySel = select({ value: String(set.key.tonic), options: NOTE_NAMES.map((n, i) => ({ value: String(i), label: n })), onChange: (v) => { set.key.tonic = +v; update(); } });
  const scaleSel = select({ value: set.key.scale, options: Object.entries(SCALES).map(([id, s]) => ({ value: id, label: s.name })), onChange: (v) => { set.key.scale = v; update(); } });
  const useDetected = button({ label: `Sounds like ${detected.name}`, size: 'sm', variant: 'ghost', title: 'Use the key found in the singing', onClick: () => { set.key = { tonic: detected.tonic, scale: detected.scale }; keySel.value = String(detected.tonic); scaleSel.value = detected.scale; update(); } });
  const speed = slider({ label: 'Speed', min: 0, max: 0.25, step: 0.005, value: set.speed, format: (v) => (v === 0 ? 'Instant (robot)' : v < 0.06 ? `${Math.round(v * 1000)} ms (tight)` : `${Math.round(v * 1000)} ms (natural)`), onInput: (v) => { set.speed = v; update(); } });
  const amount = slider({ label: 'Amount', min: 0, max: 1, step: 0.01, value: set.amount, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { set.amount = v; update(); } });
  const shift = slider({ label: 'Change pitch', min: -12, max: 12, step: 1, value: set.shift, format: (v) => (v ? (v > 0 ? '+' : '') + v + ' semitones' : 'Same'), onInput: (v) => { set.shift = v; update(); } });
  const presets = segmented({ value: mode === 'shift' ? '' : preset, options: Object.entries(TUNE_PRESETS).map(([id, p]) => ({ value: id, label: p.label })), onChange: (id) => { const p = TUNE_PRESETS[id]; set.speed = p.speed; set.amount = p.amount; speed.set(p.speed); amount.set(p.amount); update(); } });
  const playOrig = button({ icon: 'play', label: 'Original', size: 'sm', onClick: () => play(false) });
  const playTuned = button({ icon: 'play', label: 'Tuned', size: 'sm', variant: 'primary', onClick: () => play(true) });
  const info = h('div.small.muted', { style: 'min-height:18px' });

  function update() { curve = tuneCurve(track, set); draw(); const fixes = curve.corr.reduce((s, c, k) => s + (track.voiced[k] && Math.abs(c - set.shift) > 0.15 ? 1 : 0), 0); info.textContent = `${keyName(set.key)} · ${Math.round((fixes / Math.max(1, voicedCount)) * 100)}% of the sung notes get corrected`; }
  function draw() {
    const W = cv.clientWidth || 860, H = 260, d = Math.min(2, devicePixelRatio || 1); cv.width = W * d; cv.height = H * d; const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0);
    const cs = getComputedStyle(cv); const acc = cs.getPropertyValue('--accent').trim() || '#7c8cff', txt = cs.getPropertyValue('--text-3').trim() || '#888';
    const ms = []; for (let k = 0; k < track.f0.length; k++) if (track.voiced[k]) ms.push(freqMidi(track.f0[k]));
    ms.sort((a, b) => a - b); let lo = Math.floor((ms[Math.floor(ms.length * 0.02)] ?? 55) + Math.min(0, set.shift)) - 2, hi = Math.ceil((ms[Math.floor(ms.length * 0.98)] ?? 67) + Math.max(0, set.shift)) + 2; if (hi - lo < 12) { const c = (hi + lo) / 2; lo = Math.floor(c - 6); hi = Math.ceil(c + 6); }
    const L = 44, rowH = (H - 16) / (hi - lo + 1); const X = (t) => L + (t / dur) * (W - L - 8), Y = (m) => 8 + (hi - m + 0.5) * rowH;
    x.font = '600 10px Inter, sans-serif'; x.textBaseline = 'middle';
    for (let m = lo; m <= hi; m++) { const y = Y(m); if (inScale(m, set.key)) { x.fillStyle = 'rgba(128,128,128,.12)'; x.fillRect(L, y - rowH / 2, W - L, rowH); x.fillStyle = txt; x.fillText(midiName(m), 6, y); } x.fillStyle = 'rgba(128,128,128,.12)'; x.fillRect(L, y + rowH / 2, W - L, 1); }
    const line = (fn, color, w) => { x.strokeStyle = color; x.lineWidth = w; x.lineJoin = 'round'; x.beginPath(); let on = false; for (let k = 0; k < track.f0.length; k++) { if (!track.voiced[k]) { on = false; continue; } const t = track.t0 + k * track.hop, m = fn(k); if (!on) { x.moveTo(X(t), Y(m)); on = true; } else x.lineTo(X(t), Y(m)); } x.stroke(); };
    line((k) => freqMidi(track.f0[k]), 'rgba(160,160,170,.75)', 1.5);
    line((k) => freqMidi(track.f0[k]) + curve.corr[k], acc, 2.2);
    if (src) { const t = playFrom + (ac.currentTime - playT0); x.fillStyle = '#ff4d5e'; x.fillRect(X(t), 0, 2, H); } else if (startAt > 0) { x.fillStyle = 'rgba(255,77,94,.6)'; x.fillRect(X(startAt), 0, 1, H); }
  }
  cv.addEventListener('pointerdown', (e) => { const r = cv.getBoundingClientRect(); startAt = clamp(((e.clientX - r.left - 44) / (r.width - 52)) * dur, 0, dur - 0.05); if (src) play(src._tuned); else draw(); });
  async function render() {
    const sig = JSON.stringify(set); if (tuned && tunedFor === sig) return tuned;
    const r = await pitchJob('tune', { channels: channels.map((c) => Float32Array.from(c)), sr, track, corr: curve.corr });
    tuned = r.channels; tunedFor = sig; return tuned;
  }
  function stopPlay() { if (src) { try { src.stop(); } catch { /* ended */ } src = null; } cancelAnimationFrame(raf); playOrig.querySelector('span').textContent = 'Original'; playTuned.querySelector('span').textContent = 'Tuned'; draw(); }
  async function play(useTuned) {
    const same = src && src._tuned === useTuned && playFrom === startAt; stopPlay(); if (same) return; // the same button again stops
    if (ac.state === 'suspended') await ac.resume();
    const data = useTuned ? await render() : channels; const b = new AudioBuffer({ length: data[0].length, numberOfChannels: data.length, sampleRate: sr }); data.forEach((c, i) => b.copyToChannel(c, i));
    src = ac.createBufferSource(); src.buffer = b; src._tuned = useTuned; src.connect(ac.destination); playFrom = startAt; playT0 = ac.currentTime + 0.03; src.start(playT0, playFrom);
    src.onended = () => { if (src?.buffer === b) stopPlay(); };
    (useTuned ? playTuned : playOrig).querySelector('span').textContent = 'Playing…';
    const loop = () => { draw(); if (src) raf = requestAnimationFrame(loop); }; loop();
  }
  const body = h('div.stack', { style: 'gap:12px' },
    h('div.row.wrap', { style: 'gap:8px;align-items:center' }, h('b', 'Key'), keySel, scaleSel, useDetected, h('div.spacer'), presets),
    cv, info,
    h('div', { style: 'display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px' }, speed.el, amount.el, shift.el),
    h('div.row', { style: 'gap:8px' }, h('span.small.muted', 'Listen:'), playOrig, playTuned, h('span.small.muted', 'Click the graph to play from that point. Gray is what was sung, color is the tuned result.')));
  [keySel, scaleSel].forEach((s) => (s.style.width = 'auto'));
  modal({
    title: mode === 'shift' ? `Change pitch — ${name}` : `Autotune — ${name}`, icon: 'audio-lines', width: 920, body,
    onClose: () => stopPlay(),
    actions: [{ label: 'Cancel' }, { label: 'Apply', primary: true, onClick: async () => { stopPlay(); const busy = toast('Tuning…', { ms: 0 }); try { const out = await render(); busy(); await onApply(out, { ...set }); } catch (e) { busy(); toast('Autotune failed: ' + e.message, { kind: 'error' }); return false; } } }],
  });
  requestAnimationFrame(() => { update(); });
}

/** Apply a preset straight away (used by the AI tools). */
export async function autotuneDirect({ channels, sr, key, preset = 'pop', amount, speed, shift = 0 }) {
  const { track } = await pitchJob('track', { channels, sr });
  const p = TUNE_PRESETS[preset] || TUNE_PRESETS.pop;
  const set = { key, speed: speed ?? p.speed, amount: amount ?? p.amount, shift };
  const { corr } = tuneCurve(track, set); const voiced = track.voiced.reduce((s, v) => s + v, 0);
  if (voiced < 10) throw new Error('No singing or other clear pitch found in this clip');
  const r = await pitchJob('tune', { channels, sr, track, corr }); return r.channels;
}
