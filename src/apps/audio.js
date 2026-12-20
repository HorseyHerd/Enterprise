// Enterprise Audio: record, arrange and polish sound. Multitrack editing, voice/music effects,
// a beat maker, one-click cleanup (silence removal, loudness, noise reduction) and WAV export.
import { h, clear, injectCSS, uid, clamp, fmtTime, isTyping, mod } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, slider, toggle, sep, progress } from '../core/ui.js';
import { JsonHistory } from '../core/history.js';
import { bus } from '../core/bus.js';
import { ai } from '../ai/ai.js';

const CSS = `
.au { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.au-toolbar { display: flex; align-items: center; gap: 4px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; }
.au-time { font: 600 15px var(--mono); padding: 4px 10px; border-radius: 8px; background: var(--bg-3); min-width: 108px; text-align: center; }
.au-rec { color: #e5484d !important; } .au-rec.on { background: #e5484d !important; color: #fff !important; animation: auPulse 1s infinite; }
@keyframes auPulse { 50% { opacity: .65; } }
.au-body { flex: 1; display: grid; grid-template-columns: 200px minmax(0, 1fr) 270px; min-height: 0; }
.au-heads { background: var(--bg-1); border-right: 1px solid var(--line); overflow: hidden; }
.au-head { height: 84px; border-bottom: 1px solid var(--line); padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; cursor: pointer; }
.au-head.on { background: rgba(var(--accent-rgb), .1); }
.au-head-top { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; }
.au-head-top .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.au-ms { display: flex; gap: 3px; } .au-ms button { width: 22px; height: 20px; border-radius: 5px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text-2); font: 700 10px var(--mono); cursor: pointer; }
.au-ms button.on.m { background: #f5a524; color: #111; } .au-ms button.on.s { background: #30a46c; color: #fff; }
.au-ruler { height: 26px; position: sticky; top: 0; z-index: 3; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.au-head-spacer { height: 26px; border-bottom: 1px solid var(--line); }
.au-scroll { overflow: auto; position: relative; min-height: 0; background: var(--bg); }
.au-lanes { position: relative; }
.au-lane { height: 84px; border-bottom: 1px solid var(--line); position: relative; }
.au-clip { position: absolute; top: 6px; height: 72px; border-radius: 8px; overflow: hidden; cursor: grab; border: 1px solid rgba(0,0,0,.25); box-shadow: 0 1px 2px rgba(0,0,0,.2); }
.au-clip.sel { outline: 2px solid #fff; outline-offset: -1px; box-shadow: 0 0 0 3px var(--accent); }
.au-clip canvas { position: absolute; left: 0; top: 16px; width: 100%; height: 56px; }
.au-clip .cn { position: absolute; left: 6px; top: 2px; font-size: 11px; font-weight: 600; color: rgba(255,255,255,.95); white-space: nowrap; text-shadow: 0 1px 2px rgba(0,0,0,.4); }
.au-clip .edge { position: absolute; top: 0; bottom: 0; width: 8px; cursor: ew-resize; } .au-clip .edge.l { left: 0; } .au-clip .edge.r { right: 0; }
.au-clip .fade { position: absolute; top: 14px; width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 2px solid rgba(0,0,0,.4); cursor: ew-resize; }
.au-playhead { position: absolute; top: 0; bottom: 0; width: 2px; background: #ff4d5e; z-index: 4; pointer-events: none; }
.au-side { background: var(--bg-1); border-left: 1px solid var(--line); overflow-y: auto; }
.au-sec { padding: 12px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.au-sec-h { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
.au-presets { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.au-presets button { padding: 7px 8px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 12px; cursor: pointer; }
.au-presets button.on { border-color: var(--accent); color: var(--text); background: rgba(var(--accent-rgb), .12); }
.au-beat { border-top: 1px solid var(--line); background: var(--bg-1); padding: 8px 12px 10px; flex: none; display: flex; flex-direction: column; gap: 8px; max-height: 46%; }
.au-beat-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.au-beat-head .select { width: auto; }
.au-beat-scroll { overflow-y: auto; min-height: 0; }
.au-grid { display: grid; grid-template-columns: 84px repeat(16, minmax(0, 1fr)); gap: 3px; align-items: center; }
.au-grid .lbl.sepr { margin-top: 6px; }
.au-grid .lbl { font-size: 11.5px; color: var(--text-2); }
.au-step { height: 15px; border-radius: 3px; background: var(--bg-3); border: 1px solid var(--line); cursor: pointer; }
.au-step.beat4 { background: color-mix(in srgb, var(--bg-3) 70%, var(--text-3)); }
.au-step.on { background: var(--accent); border-color: transparent; } .au-step.now { box-shadow: 0 0 0 2px #fff inset; }
.au-empty { position: absolute; inset: 40px 0 0 0; display: grid; place-items: center; color: var(--text-3); text-align: center; pointer-events: none; }
`;

const COLORS = ['#ec4899', '#3e7bfa', '#30a46c', '#f5a524', '#8e4ec6', '#12a594', '#e5484d', '#ff7a45'];
export const FX_PRESETS = {
  none: { label: 'Clean (no effect)' },
  voice: { label: 'Clear voice', low: -4, mid: 2, high: 3, comp: 0.6, hp: 90 },
  podcast: { label: 'Podcast', low: -2, mid: 1.5, high: 2.5, comp: 0.85, hp: 80 },
  radio: { label: 'Old radio', low: -12, mid: 6, high: -6, comp: 0.9, hp: 400, lp: 3500 },
  phone: { label: 'Telephone', mid: 4, hp: 600, lp: 2800, comp: 0.5 },
  room: { label: 'Small room', reverb: 0.2 },
  hall: { label: 'Big hall', reverb: 0.55 },
  echo: { label: 'Echo', echo: 0.35, echoTime: 0.32 },
  bass: { label: 'Bass boost', low: 8 },
  lofi: { label: 'Lo-fi', lp: 3800, low: 3, reverb: 0.15, comp: 0.4 },
};
const DRUMS = ['Kick', 'Snare', 'Closed hat', 'Open hat', 'Clap', 'Tom', 'Rim', 'Shaker'];
const NOTES = [['C5', 523.25], ['A4', 440], ['G4', 392], ['E4', 329.63], ['D4', 293.66], ['C4', 261.63], ['A3', 220], ['G3', 196]];

/* ---------------- DSP helpers ---------------- */
function impulse(ctx, seconds = 2.4, decay = 3) { const len = Math.floor(ctx.sampleRate * seconds); const b = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); } return b; }
function noiseBuffer(ctx, seconds) { const len = Math.ceil(ctx.sampleRate * seconds); const b = ctx.createBuffer(1, len, ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; return b; }
function drum(ctx, out, kind, t, vel = 1) {
  const g = ctx.createGain(); g.connect(out); const env = (a, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * vel, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + d); };
  const osc = (type, f0, f1, d) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + d); o.connect(g); o.start(t); o.stop(t + d + 0.05); };
  const noise = (type, f, d, q = 1) => { const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, d + 0.05); const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; s.connect(fl).connect(g); s.start(t); s.stop(t + d + 0.05); };
  switch (kind) {
    case 0: env(1, 0.45); osc('sine', 150, 42, 0.16); break;
    case 1: env(0.7, 0.2); noise('highpass', 1200, 0.2); osc('triangle', 190, 120, 0.1); break;
    case 2: env(0.35, 0.05); noise('highpass', 7500, 0.05); break;
    case 3: env(0.3, 0.32); noise('highpass', 7000, 0.32); break;
    case 4: env(0.6, 0.18); noise('bandpass', 1500, 0.18, 0.8); break;
    case 5: env(0.8, 0.35); osc('sine', 220, 100, 0.3); break;
    case 6: env(0.4, 0.05); osc('square', 1700, null, 0.03); noise('bandpass', 2500, 0.04); break;
    case 7: env(0.25, 0.08); noise('bandpass', 6000, 0.08, 2); break;
  }
}
function pluck(ctx, out, freq, t, d = 0.45) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq; const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = freq * 1.005; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(400, t + d); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d); const m = ctx.createGain(); m.gain.value = 0.3; o2.connect(m).connect(f); o.connect(f).connect(g).connect(out); o.start(t); o2.start(t); o.stop(t + d + 0.05); o2.stop(t + d + 0.05); }
export function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate; const out = new DataView(new ArrayBuffer(44 + len * ch * 2)); const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

export default async function create(ctx) {
  injectCSS('audio-app', CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('audio', () => ({ sessions: [], active: null }));
  let S = null, pps = 60, playhead = 0, playing = null, selClip = null, selTrack = null, recording = null, beatOpen = false;
  const buffers = new Map(); const peaks = new Map(); let actx = null;
  const AC = () => (actx ||= new (window.AudioContext || window.webkitAudioContext)());
  const history = new JsonHistory(() => S, (s) => { Object.assign(S, s); render(); }, {});
  const edit = (label, fn, opts) => { history.checkpoint(label, opts); fn(); project.touch('audio'); render(); };

  /* ---------- Layout ---------- */
  const timeEl = h('div.au-time', '0:00.0');
  const recBtn = button({ icon: 'mic', label: 'Record', size: 'sm', cls: 'au-rec', onClick: () => (recording ? stopRecording() : startRecording()) });
  const playBtn = button({ icon: 'play', title: 'Play (Space)', size: 'sm', variant: 'primary', onClick: () => (playing ? pause() : play()) });
  const sessionBtn = h('button.chip', { type: 'button', onclick: (e) => dropdown(e.currentTarget, sessionMenu(), { minWidth: 240 }) });
  const toolbar = h('div.au-toolbar', sessionBtn, sep(), iconBtn('undo-2', 'Undo', () => history.undo(), { size: 'sm' }), iconBtn('redo-2', 'Redo', () => history.redo(), { size: 'sm' }), sep(),
    recBtn, playBtn, iconBtn('square', 'Stop', () => stop(), { size: 'sm' }), iconBtn('skip-back', 'Back to start', () => seek(0), { size: 'sm' }), timeEl, sep(),
    iconBtn('zoom-out', 'Zoom out', () => zoom(1 / 1.5), { size: 'sm' }), iconBtn('zoom-in', 'Zoom in', () => zoom(1.5), { size: 'sm' }), sep(),
    button({ icon: 'plus', label: 'Track', size: 'sm', variant: 'ghost', onClick: () => addTrack() }), button({ icon: 'upload', label: 'Import', size: 'sm', variant: 'ghost', onClick: () => importFiles() }),
    button({ icon: 'drum', label: 'Beat maker', size: 'sm', variant: 'ghost', onClick: () => { beatOpen = !beatOpen; renderBeat(); } }),
    button({ icon: 'sparkles', label: 'Smart tools', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, smartMenu(), { minWidth: 280 }) }),
    h('div.spacer'), button({ icon: 'download', label: 'Export', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true, minWidth: 250 }) }));
  const heads = h('div.au-heads'); const lanes = h('div.au-lanes'); const ruler = h('canvas.au-ruler'); const playheadEl = h('div.au-playhead');
  const scroll = h('div.au-scroll', ruler, lanes, playheadEl); const side = h('aside.au-side'); const beatEl = h('div.au-beat'); const empty = h('div.au-empty', 'Press Record, import a file, or drop audio here.\nYou can also make a beat with the Beat maker.');
  scroll.append(empty);
  const el = h('div.au', toolbar, h('div.au-body', heads, scroll, side), beatEl);
  scroll.addEventListener('scroll', () => { heads.scrollTop = scroll.scrollTop; drawRuler(); });
  scroll.addEventListener('pointerdown', (e) => { if (e.target === scroll || e.target === lanes || e.target.classList.contains('au-lane') || e.target === ruler) { const r = lanes.getBoundingClientRect(); seek(Math.max(0, (e.clientX - r.left) / pps)); if (e.target.classList.contains('au-lane')) { selTrack = e.target.dataset.track; selClip = null; renderSide(); renderHeads(); markSel(); } } });
  scroll.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); } }, { passive: false });

  /* ---------- Sessions ---------- */
  function newSession(name = 'My recording') { const s = { id: uid('ses'), name, bpm: 100, tracks: [], clips: [], beat: { steps: DRUMS.map(() => Array(16).fill(false)), notes: NOTES.map(() => Array(16).fill(false)), bars: 4 }, created: Date.now() }; st.sessions.unshift(s); openSession(s.id); addTrack('Voice', true); project.touch('audio'); return s; }
  function openSession(id) { stop(); S = st.sessions.find((s) => s.id === id) || null; st.active = S?.id || null; history.clear(); selClip = null; selTrack = S?.tracks[0]?.id || null; playhead = 0; render(); preload(); }
  function sessionMenu() { return [{ header: 'Audio sessions' }, ...st.sessions.map((s) => ({ label: s.name, icon: 'audio-waveform', checked: s === S, onClick: () => openSession(s.id) })), '-', { label: 'New session', icon: 'plus', onClick: () => newSession('Untitled session') }, { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename session', value: S.name }); if (n?.trim()) edit('Rename', () => { S.name = n.trim(); }); } }, { label: 'Delete session', icon: 'trash-2', danger: true, disabled: st.sessions.length < 2, onClick: async () => { if (await confirmDialog({ title: `Delete “${S.name}”?`, okLabel: 'Delete', danger: true })) { st.sessions = st.sessions.filter((x) => x !== S); openSession(st.sessions[0]?.id); project.touch('audio'); } } }]; }
  function addTrack(name, quiet) { const t = { id: uid('trk'), name: name || `Track ${S.tracks.length + 1}`, color: COLORS[S.tracks.length % COLORS.length], volume: 1, pan: 0, mute: false, solo: false, fx: { preset: 'none' } }; const fn = () => S.tracks.push(t); if (quiet) fn(); else edit('Add track', fn); selTrack = t.id; render(); return t; }

  /* ---------- Buffers ---------- */
  async function bufferFor(assetId) {
    if (buffers.has(assetId)) return buffers.get(assetId);
    const p = (async () => { const blob = await project.assets.blob(assetId); if (!blob) return null; const ab = await blob.arrayBuffer(); const buf = await AC().decodeAudioData(ab); peaks.set(assetId, computePeaks(buf)); return buf; })().catch((e) => { console.warn('decode failed', e); return null; });
    buffers.set(assetId, p); return p;
  }
  function computePeaks(buf) { const step = Math.max(1, Math.floor(buf.sampleRate / 200)); const n = Math.ceil(buf.length / step); const out = new Float32Array(n); const chs = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c)); for (let i = 0; i < n; i++) { let m = 0; const end = Math.min(buf.length, (i + 1) * step); for (let j = i * step; j < end; j += 4) for (const d of chs) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; } return { data: out, rate: buf.sampleRate / step }; }
  async function preload() { if (!S) return; await Promise.all(S.clips.map((c) => bufferFor(c.assetId))); renderLanes(); }

  /* ---------- Rendering ---------- */
  const dur = () => Math.max(30, ...((S?.clips || []).map((c) => c.start + c.duration + 5)));
  function render() { if (!S) return; clear(sessionBtn).append(icon('audio-waveform', 14), h('span', S.name), icon('chevron-down', 12)); renderHeads(); renderLanes(); renderSide(); renderBeat(); updateTime(); ctx.setStatus(`${S.name} · ${S.tracks.length} tracks · ${S.clips.length} clips`); }
  function renderHeads() {
    clear(heads).append(h('div.au-head-spacer'));
    for (const t of S.tracks) {
      const vol = h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: t.volume, style: 'width:100%', title: 'Volume', oninput: (e) => { history.checkpoint('Volume'); t.volume = +e.target.value; project.touch('audio'); applyLive(); }, onpointerdown: (e) => e.stopPropagation() });
      heads.append(h('div', { class: 'au-head' + (t.id === selTrack ? ' on' : ''), onclick: () => { selTrack = t.id; selClip = null; renderHeads(); renderSide(); markSel(); }, oncontextmenu: (e) => contextMenu(e, trackMenu(t)) },
        h('div.au-head-top', h('span', { style: `width:10px;height:10px;border-radius:3px;background:${t.color}` }), h('span.nm', t.name), h('div.au-ms', h('button', { class: 'm' + (t.mute ? ' on' : ''), title: 'Mute', onclick: (e) => { e.stopPropagation(); edit('Mute', () => { t.mute = !t.mute; }); applyLive(); } }, 'M'), h('button', { class: 's' + (t.solo ? ' on' : ''), title: 'Solo', onclick: (e) => { e.stopPropagation(); edit('Solo', () => { t.solo = !t.solo; }); applyLive(); } }, 'S'))),
        h('div.small.dim', FX_PRESETS[t.fx?.preset]?.label || 'Custom effect'), vol));
    }
    heads.scrollTop = scroll.scrollTop;
  }
  function trackMenu(t) { return [{ label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename track', value: t.name }); if (n?.trim()) edit('Rename track', () => { t.name = n.trim(); }); } }, { label: 'Record into this track', icon: 'mic', onClick: () => { selTrack = t.id; startRecording(); } }, '-', { label: 'Delete track', icon: 'trash-2', danger: true, onClick: () => edit('Delete track', () => { S.tracks = S.tracks.filter((x) => x !== t); S.clips = S.clips.filter((c) => c.track !== t.id); }) }]; }
  function renderLanes() {
    clear(lanes); const W = dur() * pps; lanes.style.width = W + 'px'; lanes.style.height = S.tracks.length * 84 + 'px';
    for (const t of S.tracks) {
      const lane = h('div.au-lane', { dataset: { track: t.id } });
      lane.addEventListener('dragover', (e) => e.preventDefault());
      lane.addEventListener('drop', async (e) => { e.preventDefault(); const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('audio/') || f.type.startsWith('video/')); const r = lanes.getBoundingClientRect(); for (const f of files) await addFile(f, t.id, Math.max(0, (e.clientX - r.left) / pps)); });
      for (const c of S.clips.filter((x) => x.track === t.id)) lane.append(clipEl(c, t));
      lanes.append(lane);
    }
    empty.style.display = S.clips.length ? 'none' : ''; drawRuler(); placePlayhead();
  }
  function clipEl(c, t) {
    const w = Math.max(6, c.duration * pps); const cv = h('canvas');
    const el2 = h('div', { class: 'au-clip' + (c.id === selClip ? ' sel' : ''), dataset: { clip: c.id }, style: { left: c.start * pps + 'px', width: w + 'px', background: t.color } }, h('div.cn', c.name || 'Clip'), cv, h('div.edge.l'), h('div.edge.r'), h('div.fade', { style: { left: (c.fadeIn || 0) * pps - 5 + 'px' }, dataset: { f: 'in' } }), h('div.fade', { style: { left: w - (c.fadeOut || 0) * pps - 5 + 'px' }, dataset: { f: 'out' } }));
    requestAnimationFrame(() => drawWave(cv, c, w));
    el2.addEventListener('pointerdown', (e) => clipPointer(e, c, el2));
    el2.addEventListener('contextmenu', (e) => { selClip = c.id; markSel(); renderSide(); contextMenu(e, clipMenu(c)); });
    el2.addEventListener('dblclick', () => { seek(c.start); });
    return el2;
  }
  function drawWave(cv, c, w) {
    const p = peaks.get(c.assetId); const dpr = Math.min(2, devicePixelRatio); cv.width = Math.min(16000, Math.ceil(w * dpr)); cv.height = 56 * dpr; const x = cv.getContext('2d'); x.scale(dpr, dpr);
    if (!p) { x.fillStyle = 'rgba(255,255,255,.4)'; x.fillRect(0, 27, w, 2); return; }
    x.fillStyle = 'rgba(255,255,255,.85)'; const g = c.gain ?? 1;
    for (let px = 0; px < w; px++) {
      const t0 = c.offset + px / pps, t1 = c.offset + (px + 1) / pps; let m = 0;
      for (let i = Math.floor(t0 * p.rate), e = Math.ceil(t1 * p.rate); i < e && i < p.data.length; i++) if (p.data[i] > m) m = p.data[i];
      let fade = 1; const tl = px / pps; if (c.fadeIn && tl < c.fadeIn) fade = tl / c.fadeIn; if (c.fadeOut && tl > c.duration - c.fadeOut) fade = Math.min(fade, (c.duration - tl) / c.fadeOut);
      const hgt = Math.min(1, m * g * fade) * 26; x.fillRect(px, 28 - hgt, 1, Math.max(1, hgt * 2));
    }
  }
  function drawRuler() {
    const w = scroll.clientWidth, dpr = Math.min(2, devicePixelRatio); ruler.width = w * dpr; ruler.height = 26 * dpr; ruler.style.width = w + 'px'; ruler.style.left = scroll.scrollLeft + 'px'; ruler.style.position = 'sticky';
    const x = ruler.getContext('2d'); x.scale(dpr, dpr); x.clearRect(0, 0, w, 26); x.fillStyle = getComputedStyle(el).getPropertyValue('--text-3') || '#888'; x.font = '10px Inter, sans-serif';
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 60) || 120; const start = Math.floor(scroll.scrollLeft / pps / step) * step;
    for (let t = start; t * pps < scroll.scrollLeft + w; t += step) { const px = t * pps - scroll.scrollLeft; x.fillRect(px, 16, 1, 10); x.fillText(fmtTime(t), px + 3, 12); }
  }
  function placePlayhead() { playheadEl.style.left = playhead * pps + 'px'; playheadEl.style.height = Math.max(scroll.scrollHeight, 26 + S.tracks.length * 84) + 'px'; }
  function updateTime() { const t = Math.max(0, playhead); timeEl.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`; }
  function markSel() { for (const n of lanes.querySelectorAll('.au-clip')) n.classList.toggle('sel', n.dataset.clip === selClip); }
  function zoom(f) { const center = (scroll.scrollLeft + scroll.clientWidth / 2) / pps; pps = clamp(pps * f, 5, 600); renderLanes(); scroll.scrollLeft = center * pps - scroll.clientWidth / 2; }

  /* ---------- Clip editing ---------- */
  function clipPointer(e, c, node) {
    e.stopPropagation(); selClip = c.id; selTrack = c.track; markSel(); renderSide(); renderHeads();
    const kind = e.target.classList.contains('edge') ? (e.target.classList.contains('l') ? 'left' : 'right') : e.target.classList.contains('fade') ? 'fade-' + e.target.dataset.f : 'move';
    const o = { ...c }; const sx = e.clientX, sy = e.clientY; let moved = false; node.setPointerCapture(e.pointerId);
    const max = (async () => (await bufferFor(c.assetId))?.duration || o.offset + o.duration)();
    let srcDur = o.offset + o.duration; max.then((v) => (srcDur = v));
    const snap = (t) => { if (e.shiftKey) return t; const others = S.clips.filter((x) => x.id !== c.id).flatMap((x) => [x.start, x.start + x.duration]).concat([playhead, 0]); for (const v of others) if (Math.abs(v - t) * pps < 8) return v; return t; };
    const mv = (ev) => {
      const dt = (ev.clientX - sx) / pps; if (!moved && Math.abs(ev.clientX - sx) < 3 && Math.abs(ev.clientY - sy) < 3) return; if (!moved) { history.checkpoint('Edit clip', { merge: false }); moved = true; }
      if (kind === 'move') {
        c.start = Math.max(0, snap(o.start + dt)); const snapEnd = snap(c.start + c.duration); if (snapEnd !== c.start + c.duration) c.start = Math.max(0, snapEnd - c.duration);
        const laneEl = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList?.contains('au-lane')); if (laneEl && laneEl.dataset.track !== c.track) { c.track = laneEl.dataset.track; renderLanes(); return; }
        node.style.left = c.start * pps + 'px';
      } else if (kind === 'left') { const d = clamp(dt, -o.offset, o.duration - 0.05); c.start = o.start + d; c.offset = o.offset + d; c.duration = o.duration - d; node.style.left = c.start * pps + 'px'; node.style.width = c.duration * pps + 'px'; }
      else if (kind === 'right') { c.duration = clamp(o.duration + dt, 0.05, srcDur - o.offset); node.style.width = c.duration * pps + 'px'; }
      else if (kind === 'fade-in') { c.fadeIn = clamp((o.fadeIn || 0) + dt, 0, c.duration / 2); renderLanes(); }
      else if (kind === 'fade-out') { c.fadeOut = clamp((o.fadeOut || 0) - dt, 0, c.duration / 2); renderLanes(); }
    };
    const up = () => { node.removeEventListener('pointermove', mv); node.removeEventListener('pointerup', up); if (moved) { project.touch('audio'); renderLanes(); if (playing) { const t = currentTime(); stopSources(); play(t); } } };
    node.addEventListener('pointermove', mv); node.addEventListener('pointerup', up);
  }
  function clipMenu(c) {
    return [{ label: 'Split at playhead', icon: 'scissors', shortcut: 'S', disabled: !(playhead > c.start && playhead < c.start + c.duration), onClick: () => split(c) }, { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate clip', () => { S.clips.push({ ...c, id: uid('clp'), start: c.start + c.duration }); }) },
      '-', { label: 'Make it louder (normalize)', icon: 'volume-2', onClick: () => normalize([c]) }, { label: 'Remove silences', icon: 'scissors', onClick: () => removeSilences(c) }, { label: 'Reduce background noise', icon: 'wand-sparkles', onClick: () => denoise(c) }, { label: 'Transcribe to text', icon: 'captions', onClick: () => transcribe(c) },
      '-', { label: 'Send to Video timeline', icon: 'clapperboard', onClick: () => sendClipToVideo(c) }, { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: () => deleteClip(c) }];
  }
  function split(c) { if (!(playhead > c.start && playhead < c.start + c.duration)) return; edit('Split', () => { const cut = playhead - c.start; const right = { ...c, id: uid('clp'), start: playhead, offset: c.offset + cut, duration: c.duration - cut, fadeIn: 0 }; c.duration = cut; c.fadeOut = 0; S.clips.push(right); selClip = right.id; }); }
  function deleteClip(c) { edit('Delete clip', () => { S.clips = S.clips.filter((x) => x !== c); }); selClip = null; renderSide(); }

  /* ---------- Side panel: effects and clip settings ---------- */
  function renderSide() {
    clear(side); if (!S) return;
    const t = S.tracks.find((x) => x.id === selTrack); const c = S.clips.find((x) => x.id === selClip);
    if (c) side.append(h('div.au-sec', h('div.au-sec-h', 'Clip'), h('div.small', c.name || 'Clip'), slider({ label: 'Clip volume', min: 0, max: 3, step: 0.01, value: c.gain ?? 1, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { history.checkpoint('Clip volume'); c.gain = v; project.touch('audio'); applyLive(); }, onChange: () => renderLanes() }).el,
      h('div.row.wrap', button({ label: 'Normalize', size: 'sm', onClick: () => normalize([c]) }), button({ label: 'Remove silences', size: 'sm', onClick: () => removeSilences(c) }), button({ label: 'Clean noise', size: 'sm', onClick: () => denoise(c) }), button({ label: 'Transcribe', size: 'sm', onClick: () => transcribe(c) }))));
    if (t) {
      const fx = t.fx ||= { preset: 'none' };
      const setFx = (patch) => { history.checkpoint('Effect', { merge: true }); Object.assign(fx, patch); project.touch('audio'); applyLive(); };
      side.append(h('div.au-sec', h('div.au-sec-h', `Effects — ${t.name}`), h('div.au-presets', Object.entries(FX_PRESETS).map(([k, p]) => h('button', { type: 'button', class: fx.preset === k ? 'on' : '', onclick: () => { history.checkpoint('Effect preset'); t.fx = { preset: k, ...p }; delete t.fx.label; project.touch('audio'); applyLive(); renderSide(); renderHeads(); } }, p.label))),
        slider({ label: 'Bass', min: -12, max: 12, step: 0.5, value: fx.low || 0, unit: ' dB', onInput: (v) => setFx({ low: v }) }).el,
        slider({ label: 'Middle', min: -12, max: 12, step: 0.5, value: fx.mid || 0, unit: ' dB', onInput: (v) => setFx({ mid: v }) }).el,
        slider({ label: 'Treble', min: -12, max: 12, step: 0.5, value: fx.high || 0, unit: ' dB', onInput: (v) => setFx({ high: v }) }).el,
        slider({ label: 'Leveling (compressor)', min: 0, max: 1, step: 0.05, value: fx.comp || 0, format: (v) => Math.round(v * 100) + '%', onInput: (v) => setFx({ comp: v }) }).el,
        slider({ label: 'Reverb', min: 0, max: 1, step: 0.05, value: fx.reverb || 0, format: (v) => Math.round(v * 100) + '%', onInput: (v) => setFx({ reverb: v }) }).el,
        slider({ label: 'Echo', min: 0, max: 0.8, step: 0.05, value: fx.echo || 0, format: (v) => Math.round(v * 100) + '%', onInput: (v) => setFx({ echo: v, echoTime: fx.echoTime || 0.3 }) }).el,
        slider({ label: 'Left / right', min: -1, max: 1, step: 0.05, value: t.pan || 0, onInput: (v) => { history.checkpoint('Pan', { merge: true }); t.pan = v; project.touch('audio'); applyLive(); } }).el));
    }
    side.append(h('div.au-sec', h('div.au-sec-h', 'Tips'), h('div.small.muted', 'Space plays and pauses. S splits the selected clip at the red line. Drag clip edges to trim, the white dots to fade, and clips between tracks to move them. Ctrl + scroll zooms.')));
  }

  /* ---------- Playback (Web Audio graph shared with export) ---------- */
  function buildGraph(ac, dest) {
    const anySolo = S.tracks.some((t) => t.solo); const nodes = new Map(); const rev = ac.createConvolver(); rev.buffer = impulse(ac); rev.connect(dest);
    for (const t of S.tracks) {
      const fx = t.fx || {}; const input = ac.createGain(); let last = input;
      const chain = (n) => { last.connect(n); last = n; };
      if (fx.hp) { const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = fx.hp; chain(f); }
      if (fx.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = fx.lp; chain(f); }
      const low = ac.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 200; low.gain.value = fx.low || 0; chain(low);
      const mid = ac.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1500; mid.Q.value = 0.9; mid.gain.value = fx.mid || 0; chain(mid);
      const high = ac.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 5000; high.gain.value = fx.high || 0; chain(high);
      const comp = ac.createDynamicsCompressor(); const k = fx.comp || 0; comp.threshold.value = -6 - 30 * k; comp.ratio.value = 1 + 7 * k; comp.attack.value = 0.005; comp.release.value = 0.2; chain(comp);
      const makeup = ac.createGain(); makeup.gain.value = 1 + k * 1.2; chain(makeup);
      const pan = ac.createStereoPanner(); pan.pan.value = t.pan || 0; chain(pan);
      const vol = ac.createGain(); vol.gain.value = (t.mute || (anySolo && !t.solo)) ? 0 : t.volume ?? 1; chain(vol); vol.connect(dest);
      const rs = ac.createGain(); rs.gain.value = fx.reverb || 0; vol.connect(rs).connect(rev);
      const echoGain = ac.createGain(); echoGain.gain.value = fx.echo || 0; const delay = ac.createDelay(2); delay.delayTime.value = fx.echoTime || 0.3; const fb = ac.createGain(); fb.gain.value = Math.min(0.7, (fx.echo || 0) * 1.4); vol.connect(echoGain).connect(delay); delay.connect(fb).connect(delay); delay.connect(dest);
      nodes.set(t.id, { input, vol, low, mid, high, comp, makeup, pan, rs, echoGain, delay, fb });
    }
    return nodes;
  }
  async function scheduleClips(ac, nodes, from, t0, active) {
    for (const c of S.clips) {
      const end = c.start + c.duration; if (end <= from) continue; const n = nodes.get(c.track); if (!n) continue;
      const buf = await bufferFor(c.assetId); if (!buf) continue;
      const src = ac.createBufferSource(); src.buffer = buf; const g = ac.createGain(); src.connect(g).connect(n.input);
      const startAt = Math.max(0, c.start - from); const into = Math.max(0, from - c.start); const when = t0 + startAt; const length = c.duration - into; const base = c.gain ?? 1;
      // Fades
      const tIn = c.fadeIn || 0, tOut = c.fadeOut || 0; g.gain.setValueAtTime(base * (tIn && into < tIn ? into / tIn : 1), when);
      if (tIn && into < tIn) g.gain.linearRampToValueAtTime(base, when + (tIn - into));
      if (tOut) { const fs = Math.max(0, c.duration - tOut - into); g.gain.setValueAtTime(base, when + fs); g.gain.linearRampToValueAtTime(0.0001, when + length); }
      src.start(when, c.offset + into, Math.max(0.001, length)); active?.push(src);
    }
  }
  async function play(from = playhead) {
    if (!S) return; const ac = AC(); if (ac.state === 'suspended') await ac.resume(); stopSources();
    const nodes = buildGraph(ac, ac.destination); const t0 = ac.currentTime + 0.06; const active = [];
    playing = { nodes, t0, from, active }; await scheduleClips(ac, nodes, from, t0, active);
    playBtn.querySelector('svg')?.replaceWith(icon('pause', 16)); tick();
  }
  const currentTime = () => (playing ? playing.from + Math.max(0, AC().currentTime - playing.t0) : playhead);
  function tick() { if (!playing) return; playhead = currentTime(); updateTime(); placePlayhead(); const px = playhead * pps; if (px > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = px - 80; if (playhead > dur()) { stop(); return; } requestAnimationFrame(tick); }
  function stopSources() { if (!playing) return; for (const s of playing.active) try { s.stop(); } catch { } for (const n of playing.nodes.values()) try { n.vol.disconnect(); n.delay.disconnect(); } catch { } playing = null; }
  function pause() { playhead = currentTime(); stopSources(); playBtn.querySelector('svg')?.replaceWith(icon('play', 16)); updateTime(); placePlayhead(); }
  function stop() { stopSources(); playBtn.querySelector('svg')?.replaceWith(icon('play', 16)); }
  function seek(t) { const was = !!playing; if (was) stopSources(); playhead = Math.max(0, t); updateTime(); placePlayhead(); if (was) play(playhead); }
  function applyLive() { if (!playing) return; const anySolo = S.tracks.some((t) => t.solo); for (const t of S.tracks) { const n = playing.nodes.get(t.id); if (!n) continue; const fx = t.fx || {}; const k = fx.comp || 0; n.vol.gain.value = (t.mute || (anySolo && !t.solo)) ? 0 : t.volume ?? 1; n.low.gain.value = fx.low || 0; n.mid.gain.value = fx.mid || 0; n.high.gain.value = fx.high || 0; n.comp.threshold.value = -6 - 30 * k; n.comp.ratio.value = 1 + 7 * k; n.makeup.gain.value = 1 + k * 1.2; n.pan.pan.value = t.pan || 0; n.rs.gain.value = fx.reverb || 0; n.echoGain.gain.value = fx.echo || 0; n.fb.gain.value = Math.min(0.7, (fx.echo || 0) * 1.4); } }

  /* ---------- Recording ---------- */
  async function startRecording() {
    if (!S) newSession();
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } }); } catch (e) { toast('Could not use the microphone: ' + e.message, { kind: 'error' }); return; }
    const track = S.tracks.find((t) => t.id === selTrack) || S.tracks[0] || addTrack('Voice', true);
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)); const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const startAt = playhead; recording = { rec, stream, track: track.id, startAt, t0: performance.now() };
    rec.onstop = async () => {
      stream.getTracks().forEach((x) => x.stop()); const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      const n = S.clips.filter((c) => (c.name || '').startsWith('Recording')).length + 1;
      const a = await project.assets.add(blob, { name: `Recording ${n}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`, type: 'audio' }); const buf = await bufferFor(a.id);
      edit('Record', () => { S.clips.push({ id: uid('clp'), track: recording.track, assetId: a.id, name: `Recording ${n}`, start: startAt, offset: 0, duration: buf?.duration || (performance.now() - recording.t0) / 1000, gain: 1 }); });
      recording = null; recBtn.classList.remove('on'); recBtn.querySelector('span').textContent = 'Record'; toast('Recording added. Try Smart tools to tidy it up.', { kind: 'ok' });
    };
    rec.start(250); recBtn.classList.add('on'); recBtn.querySelector('span').textContent = 'Stop recording';
    if (S.clips.length) play(playhead); // play along with what is already there
  }
  function stopRecording() { if (!recording) return; recording.rec.stop(); stop(); }

  /* ---------- Import ---------- */
  async function addFile(f, trackId, at) {
    const a = await project.assets.add(f, { type: 'audio' }); const buf = await bufferFor(a.id); if (!buf) { toast(`Could not read “${f.name}”`, { kind: 'error' }); return; }
    const t = S.tracks.find((x) => x.id === trackId) || S.tracks[0] || addTrack(undefined, true);
    edit('Import', () => { S.clips.push({ id: uid('clp'), track: t.id, assetId: a.id, name: f.name.replace(/\.\w+$/, ''), start: at ?? playhead, offset: 0, duration: buf.duration, gain: 1 }); });
  }
  async function importFiles() { if (!S) newSession(); const files = await platform.openFiles({ accept: 'audio/*,video/*', multiple: true }); for (const f of files) await addFile(f, selTrack); }
  async function addAsset(assetId, opts = {}) { if (!S) newSession(); const a = project.assets.get(assetId); const buf = await bufferFor(assetId); if (!buf) { toast('That file has no sound I can read', { kind: 'warn' }); return; } const t = S.tracks.find((x) => x.id === (opts.track || selTrack)) || S.tracks[0]; edit('Add sound', () => { S.clips.push({ id: uid('clp'), track: t.id, assetId, name: (a?.name || 'Sound').replace(/\.\w+$/, ''), start: opts.at ?? playhead, offset: 0, duration: buf.duration, gain: 1 }); }); }

  /* ---------- Smart tools (all offline) ---------- */
  function smartMenu() {
    const c = S?.clips.find((x) => x.id === selClip);
    return [{ header: c ? `Selected clip: ${c.name}` : 'Select a clip first for clip tools' },
      { label: 'Remove silences and pauses', icon: 'scissors', disabled: !c, onClick: () => removeSilences(c) },
      { label: 'Reduce background noise', icon: 'wand-sparkles', disabled: !c, onClick: () => denoise(c) },
      { label: 'Make everything evenly loud', icon: 'volume-2', disabled: !S?.clips.length, onClick: () => normalize(S.clips) },
      { label: 'Transcribe speech to text', icon: 'captions', disabled: !c, onClick: () => transcribe(c) }, '-',
      { label: 'Voice-over from text…', icon: 'message-square', disabled: !ai.ready('openai'), hint: ai.ready('openai') ? '' : 'needs an OpenAI key', onClick: voiceOver },
      { label: 'Beat maker', icon: 'drum', onClick: () => { beatOpen = true; renderBeat(); } }];
  }
  async function clipSamples(c) { const buf = await bufferFor(c.assetId); if (!buf) return null; const sr = buf.sampleRate; const s0 = Math.floor(c.offset * sr), s1 = Math.min(buf.length, Math.floor((c.offset + c.duration) * sr)); const mono = new Float32Array(s1 - s0); for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = s0; i < s1; i++) mono[i - s0] += d[i] / buf.numberOfChannels; } return { buf, sr, mono, s0 }; }
  async function normalize(list) {
    history.checkpoint('Normalize');
    for (const c of list) { const s = await clipSamples(c); if (!s) continue; let peak = 0, sum = 0; for (const v of s.mono) { const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; } const rms = Math.sqrt(sum / Math.max(1, s.mono.length)); if (!peak) continue; c.gain = Math.min(0.89 / peak, 0.2 / Math.max(1e-4, rms)); }
    project.touch('audio'); render(); toast('Levels evened out', { kind: 'ok' });
  }
  async function removeSilences(c) {
    const s = await clipSamples(c); if (!s) return; const win = Math.floor(s.sr * 0.03); const n = Math.floor(s.mono.length / win); const rms = new Float32Array(n);
    for (let i = 0; i < n; i++) { let sum = 0; for (let j = i * win; j < (i + 1) * win; j++) sum += s.mono[j] * s.mono[j]; rms[i] = Math.sqrt(sum / win); }
    const sorted = [...rms].sort((a, b) => a - b); const floor = sorted[Math.floor(n * 0.1)] || 0, peak = sorted[Math.floor(n * 0.98)] || 0; const thr = Math.max(floor * 2.5, peak * 0.06);
    // Keep spoken parts, with a little padding; drop pauses longer than 0.45 s.
    const keep = []; let on = null; const pad = 0.12, minGap = 0.45;
    for (let i = 0; i < n; i++) { const loud = rms[i] > thr; const t = i * 0.03; if (loud && on == null) on = t; if (!loud && on != null) { keep.push([on, t]); on = null; } }
    if (on != null) keep.push([on, n * 0.03]);
    const merged = []; for (const k of keep) { const last = merged[merged.length - 1]; if (last && k[0] - last[1] < minGap) last[1] = k[1]; else merged.push([...k]); }
    if (merged.length <= 1 && merged[0] && merged[0][0] < 0.5 && c.duration - merged[0][1] < 0.5) { toast('No long pauses found in this clip'); return; }
    const before = c.duration; let cursor = c.start; const parts = merged.map(([a, b]) => { a = Math.max(0, a - pad); b = Math.min(c.duration, b + pad); const part = { ...c, id: uid('clp'), start: cursor, offset: c.offset + a, duration: b - a, fadeIn: 0.01, fadeOut: 0.02 }; cursor += b - a; return part; });
    const saved = before - parts.reduce((s2, p) => s2 + p.duration, 0); const shift = saved;
    edit('Remove silences', () => { S.clips = S.clips.filter((x) => x !== c); for (const other of S.clips) if (other.track === c.track && other.start >= c.start + before - 1e-6) other.start -= shift; S.clips.push(...parts); selClip = parts[0]?.id; });
    toast(`Removed ${saved.toFixed(1)} s of pauses (${parts.length} pieces kept)`, { kind: 'ok' });
  }
  async function denoise(c) {
    const s = await clipSamples(c); if (!s) return; const p = progress({ title: 'Reducing background noise…', cancellable: false });
    await new Promise((r) => setTimeout(r, 30));
    const { buf, sr } = s; const s0 = Math.floor(c.offset * sr), s1 = Math.min(buf.length, Math.floor((c.offset + c.duration) * sr)); const len = s1 - s0;
    const out = new AudioBuffer({ length: len, numberOfChannels: buf.numberOfChannels, sampleRate: sr });
    // Noise floor from the quietest frames, then a smooth downward expander plus a gentle high-pass (removes rumble and hiss between words).
    const win = Math.floor(sr * 0.02); const frames = Math.floor(len / win); const env = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { let sum = 0; for (let j = 0; j < win; j++) { const v = s.mono[i * win + j]; sum += v * v; } env[i] = Math.sqrt(sum / win); }
    const floor = [...env].sort((a, b) => a - b)[Math.floor(frames * 0.15)] || 1e-4; const open = floor * 3.2;
    const gains = new Float32Array(frames); let g = 1; for (let i = 0; i < frames; i++) { const target = env[i] >= open ? 1 : Math.max(0.08, Math.pow(env[i] / open, 2)); g += (target - g) * (target > g ? 0.6 : 0.12); gains[i] = g; }
    const a = Math.exp((-2 * Math.PI * 80) / sr);
    for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch), o = out.getChannelData(ch); let prevIn = 0, prevOut = 0; for (let i = 0; i < len; i++) { const x = d[s0 + i]; const y = a * (prevOut + x - prevIn); prevIn = x; prevOut = y; const fi = Math.min(frames - 1, Math.floor(i / win)); const fn = Math.min(frames - 1, fi + 1); const t = (i % win) / win; o[i] = y * (gains[fi] * (1 - t) + gains[fn] * t); } p.set((ch + 1) / buf.numberOfChannels); }
    const blob = encodeWav(out); const asset = await project.assets.add(blob, { name: `${c.name || 'Clip'} (cleaned).wav`, type: 'audio' }); await bufferFor(asset.id); p.close();
    edit('Reduce noise', () => { c.assetId = asset.id; c.offset = 0; c.name = (c.name || 'Clip').replace(/( \(cleaned\))?$/, ' (cleaned)'); });
    toast('Background noise reduced. Undo to compare.', { kind: 'ok' });
  }
  async function transcribe(c) {
    const s = await clipSamples(c); if (!s) return; const mono = new AudioBuffer({ length: s.mono.length, numberOfChannels: 1, sampleRate: s.sr }); mono.copyToChannel(s.mono, 0);
    const p = progress({ title: 'Listening…', cancellable: false });
    try {
      const r = await ai.transcribe({ audio: encodeWav(mono), onProgress: (x, text) => p.set(x, text) }); p.close();
      modal({ title: 'Transcript', width: 640, body: h('div', { style: 'max-height:50vh;overflow:auto;white-space:pre-wrap;line-height:1.6' }, r.text || '(no speech found)'), actions: [{ label: 'Copy', onClick: () => { navigator.clipboard?.writeText(r.text); toast('Copied', { ms: 900 }); return false; } }, { label: 'Open in Writings', primary: true, onClick: () => shell.send('writings', { kind: 'markdown', title: (c.name || 'Transcript') + ' transcript', markdown: r.text }) }] });
    } catch (e) { p.close(); toast('Transcription failed: ' + e.message, { kind: 'error' }); }
  }
  async function voiceOver() {
    const text = await ask({ title: 'Voice-over from text', label: 'Type what the voice should say.', multiline: true, okLabel: 'Create voice' }); if (!text?.trim()) return;
    const busy = toast('Creating the voice…', { ms: 0 });
    try { const blob = await ai.speak(text, { engine: 'openai' }); busy(); const a = await project.assets.add(blob, { name: 'Voice-over.mp3', type: 'audio' }); await addAsset(a.id); } catch (e) { busy(); toast(e.message, { kind: 'error' }); }
  }

  /* ---------- Beat maker ---------- */
  let beatPlay = null;
  function renderBeat() {
    clear(beatEl); beatEl.style.display = beatOpen && S ? '' : 'none'; if (!beatOpen || !S) return;
    const b = S.beat ||= { steps: DRUMS.map(() => Array(16).fill(false)), notes: NOTES.map(() => Array(16).fill(false)), bars: 4 };
    const grid = h('div.au-grid');
    const row = (label, arr, kind, idx) => { grid.append(h('span.lbl', label)); arr.forEach((on, i) => grid.append(h('div', { class: 'au-step' + (on ? ' on' : '') + (i % 4 === 0 ? ' beat4' : ''), dataset: { col: i }, onclick: (e) => { arr[i] = !arr[i]; e.currentTarget.classList.toggle('on', arr[i]); project.touch('audio'); if (arr[i]) { const ac = AC(); kind === 'drum' ? drum(ac, ac.destination, idx, ac.currentTime + 0.01) : pluck(ac, ac.destination, NOTES[idx][1], ac.currentTime + 0.01); } } }))); };
    DRUMS.forEach((d, i) => row(d, b.steps[i], 'drum', i)); NOTES.forEach(([n], i) => row('♪ ' + n, b.notes[i], 'note', i));
    grid.children[DRUMS.length * 17]?.classList.add('sepr');
    beatEl.append(h('div.au-beat-head', h('b', { style: 'white-space:nowrap' }, 'Beat maker'), h('span.small.muted', 'Click squares to add drums and notes.'), h('div.spacer'),
      h('span.small', 'Tempo'), h('input', { type: 'range', min: 60, max: 180, value: S.bpm, style: 'width:110px', oninput: (e) => { S.bpm = +e.target.value; tempoLbl.textContent = S.bpm + ' BPM'; project.touch('audio'); } }), (tempoLbl = h('span.small', { style: 'width:56px;white-space:nowrap' }, S.bpm + ' BPM')),
      button({ icon: beatPlay ? 'square' : 'play', label: beatPlay ? 'Stop' : 'Preview', size: 'sm', onClick: () => (beatPlay ? stopBeat() : startBeat()) }),
      button({ label: 'Random groove', icon: 'dices', size: 'sm', variant: 'ghost', onClick: () => { randomGroove(b); renderBeat(); } }), button({ label: 'Clear', size: 'sm', variant: 'ghost', onClick: () => { b.steps.forEach((r) => r.fill(false)); b.notes.forEach((r) => r.fill(false)); renderBeat(); } }),
      select({ options: [1, 2, 4, 8].map((n) => ({ value: String(n), label: `${n} bar${n > 1 ? 's' : ''}` })), value: String(b.bars || 4), onChange: (v) => { b.bars = +v; project.touch('audio'); } }),
      button({ label: 'Add to timeline', icon: 'plus', size: 'sm', variant: 'primary', onClick: () => bounceBeat() }), iconBtn('x', 'Close', () => { beatOpen = false; stopBeat(); renderBeat(); }, { size: 'sm' })), h('div.au-beat-scroll', grid));
  }
  let tempoLbl;
  function randomGroove(b) { const pat = [[0, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [7, 15], [12], [], [3, 11], [1, 5, 9, 13]]; b.steps.forEach((r, i) => { r.fill(false); for (const s of pat[i]) if (Math.random() < 0.85) r[s] = true; if (i >= 4 && Math.random() < 0.3) r[Math.floor(Math.random() * 16)] = true; }); b.notes.forEach((r) => r.fill(false)); for (let s = 0; s < 16; s += 2) if (Math.random() < 0.55) b.notes[Math.floor(Math.random() * NOTES.length)][s] = true; project.touch('audio'); }
  function startBeat() {
    const ac = AC(); ac.resume(); const stepDur = 60 / S.bpm / 4; let next = ac.currentTime + 0.05, step = 0;
    const timer = setInterval(() => { while (next < ac.currentTime + 0.15) { const b = S.beat; b.steps.forEach((r, i) => r[step] && drum(ac, ac.destination, i, next)); b.notes.forEach((r, i) => r[step] && pluck(ac, ac.destination, NOTES[i][1], next)); const col = step; setTimeout(() => beatEl.querySelectorAll('.au-step').forEach((x) => x.classList.toggle('now', +x.dataset.col === col)), Math.max(0, (next - ac.currentTime) * 1000)); next += stepDur; step = (step + 1) % 16; } }, 25);
    beatPlay = { timer }; renderBeat();
  }
  function stopBeat() { if (!beatPlay) return; clearInterval(beatPlay.timer); beatPlay = null; renderBeat(); }
  async function bounceBeat() {
    const b = S.beat; const bars = b.bars || 4; const stepDur = 60 / S.bpm / 4; const length = bars * 16 * stepDur + 0.6; const off = new OfflineAudioContext(2, Math.ceil(44100 * length), 44100);
    for (let bar = 0; bar < bars; bar++) for (let s = 0; s < 16; s++) { const t = (bar * 16 + s) * stepDur; b.steps.forEach((r, i) => r[s] && drum(off, off.destination, i, t + 0.001)); b.notes.forEach((r, i) => r[s] && pluck(off, off.destination, NOTES[i][1], t + 0.001)); }
    const rendered = await off.startRendering(); const a = await project.assets.add(encodeWav(rendered), { name: `Beat ${S.bpm} BPM.wav`, type: 'audio' }); await bufferFor(a.id);
    let t = S.tracks.find((x) => x.name === 'Beat'); if (!t) t = addTrack('Beat', true);
    edit('Add beat', () => { S.clips.push({ id: uid('clp'), track: t.id, assetId: a.id, name: `Beat (${bars} bars)`, start: playhead, offset: 0, duration: bars * 16 * stepDur, gain: 0.9 }); });
    toast('Beat added to the timeline', { kind: 'ok' });
  }

  /* ---------- Export ---------- */
  async function mixdown() {
    const length = Math.max(1, ...S.clips.map((c) => c.start + c.duration)) + 1.5; const off = new OfflineAudioContext(2, Math.ceil(44100 * length), 44100);
    const nodes = buildGraph(off, off.destination); await scheduleClips(off, nodes, 0, 0); return off.startRendering();
  }
  function exportMenu() {
    return [{ label: 'Export mix as WAV', icon: 'download', disabled: !S?.clips.length, onClick: async () => { const busy = toast('Mixing…', { ms: 0 }); try { const buf = await mixdown(); busy(); await platform.download(encodeWav(buf), S.name + '.wav'); } catch (e) { busy(); toast(e.message, { kind: 'error' }); } } },
      { label: 'Send mix to Video', icon: 'clapperboard', disabled: !S?.clips.length, onClick: async () => { const buf = await mixdown(); shell.send('video', { kind: 'audio', blob: encodeWav(buf), name: S.name + '.wav' }); } },
      { label: 'Save mix to media library', icon: 'folder-plus', disabled: !S?.clips.length, onClick: async () => { const buf = await mixdown(); await project.assets.add(encodeWav(buf), { name: S.name + ' mix.wav', type: 'audio' }); toast('Saved to the media library', { kind: 'ok' }); } },
      { label: 'Use as a game sound in Engine', icon: 'gamepad-2', disabled: !S?.clips.length, onClick: async () => { const buf = await mixdown(); const a = await project.assets.add(encodeWav(buf), { name: S.name.replace(/[^\w ]+/g, '') + '.wav', type: 'audio' }); toast(`Saved. In Engine scripts: audio.play("${a.name.replace(/\.\w+$/, '')}")`, { kind: 'ok', ms: 5000 }); } }];
  }
  async function sendClipToVideo(c) { const s = await clipSamples(c); if (!s) return; const b = new AudioBuffer({ length: s.mono.length, numberOfChannels: 1, sampleRate: s.sr }); b.copyToChannel(s.mono.map((v) => v * (c.gain ?? 1)), 0); shell.send('video', { kind: 'audio', blob: encodeWav(b), name: (c.name || 'Clip') + '.wav' }); }

  /* ---------- Keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'audio' || isTyping(e) || document.querySelector('.modal-backdrop')) return;
    const c = S?.clips.find((x) => x.id === selClip);
    if (e.key === ' ') { e.preventDefault(); playing ? pause() : play(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && c) { e.preventDefault(); deleteClip(c); }
    else if (e.key.toLowerCase() === 's' && !mod(e) && c) split(c);
    else if (e.key.toLowerCase() === 'r' && !mod(e)) recording ? stopRecording() : startRecording();
    else if (e.key === 'Home') seek(0);
  });

  if (!st.sessions.length) newSession(); else openSession(st.active || st.sessions[0].id);
  const T = (name, title, description, properties, run, required = []) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true, summarize: (a) => a.preset || a.track || '' });
  return {
    el,
    onShow: () => { render(); }, onHide: () => { stop(); stopBeat(); if (recording) stopRecording(); },
    onProject: () => { stop(); st = project.data('audio', () => ({ sessions: [], active: null })); buffers.clear(); peaks.clear(); if (!st.sessions.length) newSession(); else openSession(st.active || st.sessions[0].id); },
    undo: () => history.undo(), redo: () => history.redo(),
    acceptFiles: async (files) => { const au = files.filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(f.name)); if (!au.length) return false; if (!S) newSession(); for (const f of au) await addFile(f, selTrack); return true; },
    receive: async (p) => { if (p.kind === 'asset' && p.assetId) await addAsset(p.assetId); else if (p.kind === 'audio' && p.blob) { const a = await project.assets.add(p.blob, { name: p.name || 'Audio', type: 'audio' }); await addAsset(a.id); } },
    sendTargets: () => S?.clips.length ? [{ app: 'video', label: 'Send the mix to the Video timeline', run: () => exportMenu()[1].onClick() }] : [],
    menus: () => [{ label: 'File', items: [{ label: 'New session', icon: 'plus', onClick: () => newSession('Untitled session') }, { label: 'Import audio…', icon: 'upload', onClick: importFiles }, '-', ...exportMenu()] }, { label: 'Tools', items: smartMenu() }],
    commands: [
      { id: 'audio.record', title: 'Start or stop recording', icon: 'mic', run: () => (recording ? stopRecording() : startRecording()) },
      { id: 'audio.beat', title: 'Open the beat maker', icon: 'drum', run: () => { beatOpen = true; renderBeat(); } },
      { id: 'audio.export', title: 'Export the mix as WAV', icon: 'download', run: () => exportMenu()[0].onClick() },
    ],
    aiPlaceholder: 'Ask how to make it sound better…',
    aiSuggestions: ['Make my voice sound like a podcast', 'Add some reverb to the music track', 'How do I remove the pauses?'],
    aiGuide: 'You help people edit audio. Prefer the built-in effect presets and smart tools. Explain in plain words.',
    getContext: () => S ? `Session "${S.name}" at ${S.bpm} BPM. Tracks: ${S.tracks.map((t) => `${t.name} (effect ${t.fx?.preset || 'none'}, volume ${Math.round((t.volume ?? 1) * 100)}%${t.mute ? ', muted' : ''})`).join('; ')}. Clips: ${S.clips.map((c) => `${c.name} on ${S.tracks.find((t) => t.id === c.track)?.name} at ${c.start.toFixed(1)}s for ${c.duration.toFixed(1)}s`).join('; ') || 'none'}.` : 'No session.',
    aiTools: () => [
      T('set_track_effect', 'Change a track effect', `Apply an effect preset to a track by name. preset: ${Object.keys(FX_PRESETS).join(', ')}. Optional fine tuning: low, mid, high (dB -12..12), reverb (0-1), echo (0-0.8), comp (0-1).`, { track: { type: 'string' }, preset: { type: 'string' }, low: { type: 'number' }, mid: { type: 'number' }, high: { type: 'number' }, reverb: { type: 'number' }, echo: { type: 'number' }, comp: { type: 'number' } },
        async (a) => { const t = S.tracks.find((x) => x.name.toLowerCase() === String(a.track).toLowerCase()) || S.tracks[0]; if (!t) return { error: 'No tracks' }; edit('AI: effect', () => { if (FX_PRESETS[a.preset]) { t.fx = { preset: a.preset, ...FX_PRESETS[a.preset] }; delete t.fx.label; } for (const k of ['low', 'mid', 'high', 'reverb', 'echo', 'comp']) if (a[k] != null) t.fx[k] = +a[k]; }); applyLive(); return { ok: true, track: t.name }; }, ['track']),
      T('set_track_volume', 'Change a track volume', 'Set track volume (0-1.5) and/or mute.', { track: { type: 'string' }, volume: { type: 'number' }, mute: { type: 'boolean' } }, async (a) => { const t = S.tracks.find((x) => x.name.toLowerCase() === String(a.track).toLowerCase()); if (!t) return { error: 'No such track' }; edit('AI: volume', () => { if (a.volume != null) t.volume = clamp(+a.volume, 0, 1.5); if (a.mute != null) t.mute = !!a.mute; }); applyLive(); return { ok: true }; }, ['track']),
      T('clean_up_clip', 'Tidy up a clip', 'Run a cleanup tool on a clip by name: action is remove_silences, reduce_noise or normalize.', { clip: { type: 'string' }, action: { type: 'string', enum: ['remove_silences', 'reduce_noise', 'normalize'] } }, async ({ clip, action }) => { const c = S.clips.find((x) => (x.name || '').toLowerCase() === String(clip).toLowerCase()) || S.clips.find((x) => x.id === selClip); if (!c) return { error: 'No such clip' }; if (action === 'remove_silences') await removeSilences(c); else if (action === 'reduce_noise') await denoise(c); else await normalize([c]); return { ok: true }; }, ['action']),
    ],
  };
}
