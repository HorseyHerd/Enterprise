// Enterprise Music: record and arrange sound, play more than 80 built-in instruments in a piano roll, write chords
// from the song's key, make beats with seven drum kits, tune vocals, mix with effects, export audio and print each
// part as sheet music or tabs. Everything runs on this
// computer: the instruments are synthesized here, and pitch tracking and tuning run in a background worker.
import { h, clear, injectCSS, uid, clamp, fmtTime, isTyping, mod } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, showMenu, modal, ask, confirmDialog, toast, slider, toggle, sep, progress, popover } from '../../core/ui.js';
import { JsonHistory, restoreInto } from '../../core/history.js';
import { device } from '../../core/device.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';
import { INSTRUMENTS, INSTRUMENT_GROUPS, instrumentById, homeNote, playNote, prepareNotes, needsRender, noteTail, KITS, kitById, playDrum, click, loadLimiter, masterLimit } from './instruments.js';
import { NOTE_NAMES, SCALES, DEFAULT_KEY, keyName, scaleSteps, progressionChords, voiceChord, bassNote, parseChord, PROGRESSIONS, midiName, pc, identifyChord, parseKey, detectKey } from './theory.js';
import { createPianoRoll, chordPattern, RHYTHMS } from './pianoroll.js';
import { openAutotune, autotuneDirect, pitchJob } from './autotune.js';
import { openPrintPart } from './printpart.js';

const CSS = `
.au { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.au-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; }
.au-time { display: flex; align-items: baseline; justify-content: center; gap: 8px; font: 600 15px var(--mono); padding: 4px 10px; border-radius: 8px; background: var(--bg-3); min-width: 150px; }
.au-time .bb { font-size: 11px; color: var(--text-3); }
.au-rec { color: #e5484d !important; } .au-rec.on { background: #e5484d !important; color: #fff !important; animation: auPulse 1s infinite; }
@keyframes auPulse { 50% { opacity: .65; } }
.au-body { --au-heads: 200px; position: relative; flex: 1; display: grid; grid-template-columns: var(--au-heads) minmax(0, 1fr) 270px; min-height: 0; }
/* Tablets and phones on their side: the track settings slide in from the app bar (see scanDrawers in shell.js). */
.au-body:has(> .au-side.as-drawer) { grid-template-columns: var(--au-heads) minmax(0, 1fr); }
@media (max-width: 760px) and (min-height: 501px) { .au-body { --au-heads: 124px; grid-template-columns: var(--au-heads) minmax(0, 1fr); } .au-head { padding: 6px 8px; } }
@media (min-width: 600px) and (max-width: 760px) and (min-height: 501px) { .au-body { --au-heads: 170px; } }
@media (max-height: 500px) {
  .au-body { --au-heads: 150px; } .au-head { padding: 6px 8px; }
  .au-toolbar { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; padding: 4px 8px; }
  .au-toolbar > * { flex-shrink: 0; } .au-toolbar::-webkit-scrollbar { display: none; }
}
/* Touch screens: buttons for the selected clip, under the tracks. */
.au-clipbar { display: none; position: absolute; left: 50%; bottom: 10px; transform: translateX(-50%); z-index: 8; gap: 2px; padding: 4px; border-radius: 12px; background: var(--bg-2); border: 1px solid var(--line-2); box-shadow: var(--shadow); max-width: calc(100% - 16px); overflow-x: auto; scrollbar-width: none; }
.au-clipbar.on { display: flex; } .au-clipbar > * { flex-shrink: 0; } .au-clipbar::-webkit-scrollbar { display: none; }
@media (max-width: 760px) { .au-clipbar { gap: 0; padding: 3px; } .au-clipbar .btn { flex-direction: column; gap: 2px; height: 50px; min-width: 56px; padding: 3px 6px; font-size: 11px; font-weight: 500; } }
/* Notices rise above the clip buttons while they show. */
html:has(.app-view.active .au-clipbar.on) .toasts { transform: translateY(-58px); transition: transform .15s; }
.is-touch .au-scroll { touch-action: pan-x pan-y; }
.is-touch .au-undo { display: none; }
.is-touch .au-ms button { width: 30px; height: 28px; font-size: 11px; border-radius: 7px; }
/* Phones: the track colour becomes a bar down the left edge and M and S stay small to look at (but not to tap), so the name has room. */
@media (max-width: 599px) {
  .au-head { position: relative; padding-left: 11px !important; }
  .au-head-top > span:first-child { position: absolute; left: 0; top: 0; bottom: 0; width: 4px !important; height: auto !important; border-radius: 0 !important; }
  .is-touch .au-ms button { width: 24px; height: 24px; position: relative; }
  .is-touch .au-ms button::after { content: ""; position: absolute; inset: -8px -2px; }
}
/* A clip moves only once it is selected (or picked up with a long press), so a swipe across it scrolls. */
.is-touch .au-clip .edge, .is-touch .au-clip .fade { display: none; }
.is-touch .au-clip.sel { touch-action: none; }
.is-touch .au-clip.sel .edge { display: block; width: 26px; touch-action: none; }
.is-touch .au-clip.sel.narrow .edge { width: 14px; }
.is-touch .au-clip.sel .edge::after { content: ""; position: absolute; top: 50%; width: 5px; height: 24px; margin-top: -12px; border-radius: 3px; background: rgba(255,255,255,.95); box-shadow: 0 0 0 1px rgba(0,0,0,.3); }
.is-touch .au-clip.sel .edge.l::after { left: 5px; } .is-touch .au-clip.sel .edge.r::after { right: 5px; }
.is-touch .au-clip.sel .fade { display: block; width: 22px; height: 22px; margin-left: -6px; top: auto; bottom: 3px; touch-action: none; }
.is-touch .au-clip.au-lifted { box-shadow: 0 10px 24px rgba(0,0,0,.45); transform: translateY(-3px); z-index: 5; }
@media (max-width: 760px) {
  .au-toolbar .au-song, .au-toolbar .au-song + .sep { display: none; }
  .au-toolbar .au-rec span { display: none; }
  .au-time { min-width: 0; padding: 4px 8px; font-size: 14px; gap: 6px; }
}
.au-heads { background: var(--bg-1); border-right: 1px solid var(--line); overflow: hidden; }
.au-head { height: 84px; border-bottom: 1px solid var(--line); padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; cursor: pointer; }
.au-head.on { background: rgba(var(--accent-rgb), .1); }
.au-head-top { display: flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 600; }
.au-head-top .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.au-head-sub { display: flex; align-items: center; gap: 5px; font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 16px; }
.au-head-sub.inst { color: var(--text-2); } .au-head-sub.inst:hover { color: var(--text); }
.au-ms { display: flex; gap: 3px; } .au-ms button { width: 22px; height: 20px; border-radius: 5px; border: 1px solid var(--line-2); background: var(--bg-3); color: var(--text-2); font: 700 10px var(--mono); cursor: pointer; }
.au-ms button.on.m { background: #f5a524; color: #111; } .au-ms button.on.s { background: #30a46c; color: #fff; }
.au-ruler { height: 26px; position: sticky; top: 0; z-index: 3; background: var(--bg-1); border-bottom: 1px solid var(--line); }
.au-head-spacer { height: 26px; border-bottom: 1px solid var(--line); position: sticky; top: 0; z-index: 2; background: var(--bg-1); display: flex; align-items: center; justify-content: flex-end; gap: 2px; padding: 0 6px; }
.au-head-spacer .btn { height: 22px; min-width: 22px; padding: 0 3px; }
.au-scroll { overflow: auto; position: relative; min-height: 0; background: var(--bg); }
.au-lanes { position: relative; }
.au-lane { height: 84px; border-bottom: 1px solid var(--line); position: relative; }
.au-lane-hint { position: absolute; left: 12px; top: 33px; font-size: 11.5px; color: var(--text-3); pointer-events: none; white-space: nowrap; }
.au-clip { position: absolute; top: 6px; height: 72px; border-radius: 8px; overflow: hidden; cursor: grab; border: 1px solid rgba(0,0,0,.25); box-shadow: 0 1px 2px rgba(0,0,0,.2); }
.au-clip.notes { background-image: linear-gradient(rgba(0,0,0,.2), rgba(0,0,0,.2)); }
.au-clip.sel { outline: 2px solid #fff; outline-offset: -1px; box-shadow: 0 0 0 3px var(--accent); }
.au-clip canvas { position: absolute; left: 0; top: 16px; width: 100%; height: 56px; }
.au-clip .cn { position: absolute; left: 6px; top: 2px; font-size: 11px; font-weight: 600; color: rgba(255,255,255,.95); white-space: nowrap; text-shadow: 0 1px 2px rgba(0,0,0,.4); }
.au-clip .edge { position: absolute; top: 0; bottom: 0; width: 8px; cursor: ew-resize; z-index: 1; } .au-clip .edge.l { left: 0; } .au-clip .edge.r { right: 0; }
.au-clip .fade { position: absolute; top: 14px; width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 2px solid rgba(0,0,0,.4); cursor: ew-resize; z-index: 2; }
.au-playhead { position: absolute; top: 0; bottom: 0; width: 2px; background: #ff4d5e; z-index: 4; pointer-events: none; }
.au-side { background: var(--bg-1); border-left: 1px solid var(--line); overflow-y: auto; }
.au-sec { padding: 12px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.au-sec-h { font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--text-3); }
.au-presets { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.au-presets button { padding: 7px 8px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 12px; cursor: pointer; }
.au-presets button.on { border-color: var(--accent); color: var(--text); background: rgba(var(--accent-rgb), .12); }
.au-inst-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; }
.au-inst-group { width: 100%; margin-bottom: 7px; }
.au-inst-grid button { display: flex; align-items: center; gap: 6px; padding: 6px 7px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text-2); font: inherit; font-size: 11.5px; cursor: pointer; text-align: left; min-width: 0; }
.au-inst-grid button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.au-inst-grid button.on { border-color: var(--accent); color: var(--text); background: rgba(var(--accent-rgb), .12); }
.au-dock { flex: none; position: relative; display: flex; flex-direction: column; min-height: 0; border-top: 1px solid var(--line); background: var(--bg-1); }
.au-grip { position: absolute; left: 0; right: 0; top: -4px; height: 8px; cursor: ns-resize; z-index: 6; touch-action: none; }
.au-grip-bar { display: none; }
/* Touch screens: a handle you can see and get a finger on. Drag it up or down, tap it for full screen and back,
   pull it down to close the panel. */
.is-touch .au-grip { position: relative; top: 0; height: 24px; flex: none; display: flex; align-items: center; justify-content: center; cursor: grab; border-bottom: 1px solid var(--line); background: var(--bg-1); }
.is-touch .au-grip-bar { display: block; width: 46px; height: 5px; border-radius: 3px; background: var(--text-3); opacity: .75; pointer-events: none; }
.is-touch .au-resizing .au-grip-bar { background: var(--accent); opacity: 1; }
.au-beat { display: flex; flex-direction: column; gap: 8px; padding: 8px 12px 10px; min-height: 0; flex: 1; }
.au-beat-head { display: flex; align-items: center; gap: 8px; }
.au-beat-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1; min-width: 0; }
.au-beat-head .select { width: auto; height: 28px; font-size: 12.5px; }
.au-beat-scroll { overflow-y: auto; min-height: 0; flex: 1; }
/* Phones: the beat maker's controls make one row that scrolls sideways, Preview and Add to song first. */
@media (max-width: 760px), (max-height: 500px) {
  .au-beat { padding: 6px 8px 8px; gap: 6px; }
  .au-beat-head { gap: 4px; }
  .au-beat-tools { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; gap: 6px; }
  .au-beat-tools::-webkit-scrollbar { display: none; }
  .au-beat-tools > * { flex-shrink: 0; order: 5; } .au-beat-tools > .spacer { display: none; }
  .au-beat-tools > b { order: 0; } .au-beat-tools > .au-o1 { order: 1; }
}
/* Touch screens: steps a fingertip can hit. */
.is-touch .au-grid { gap: 3px; }
.is-touch .au-step { height: 34px; border-radius: 5px; }
@media (max-width: 760px) { .au-grid { grid-template-columns: 58px repeat(16, minmax(0, 1fr)); gap: 2px; } .au-grid .lbl { font-size: 10.5px; } .is-touch .au-step { border-radius: 4px; } }
.au-grid { display: grid; grid-template-columns: 96px repeat(16, minmax(0, 1fr)); gap: 3px; align-items: center; }
.au-grid .lbl.sepr { margin-top: 6px; }
.au-grid .lbl { font-size: 11.5px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.au-step { height: 15px; border-radius: 3px; background: var(--bg-3); border: 1px solid var(--line); cursor: pointer; }
.au-step.beat4 { background: color-mix(in srgb, var(--bg-3) 70%, var(--text-3)); }
.au-step.on { background: var(--accent); border-color: transparent; } .au-step.now { box-shadow: 0 0 0 2px #fff inset; }
.au-pop { display: flex; flex-direction: column; gap: 10px; padding: 4px; }
.au-pop .row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.au-pop .row .select { width: auto; flex: 1; }
.au-empty { position: absolute; inset: 40px 0 0 0; display: flex; flex-direction: column; gap: 12px; align-items: center; justify-content: center; color: var(--text-3); text-align: center; pointer-events: none; padding: 0 20px; }
.au-empty .row { pointer-events: auto; display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.au-starter { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.au-starter button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 12px; border-radius: 12px; border: 1px solid var(--line-2); background: var(--bg-2); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.au-starter button.on { border-color: var(--accent); background: rgba(var(--accent-rgb), .12); }
.au-starter b { font-size: 14px; display: flex; align-items: center; gap: 6px; } .au-starter .d { font-size: 12px; color: var(--text-2); line-height: 1.4; } .au-starter .k { font-size: 11px; color: var(--text-3); }
`;

const COLORS = ['#ec4899', '#3e7bfa', '#30a46c', '#f5a524', '#8e4ec6', '#12a594', '#e5484d', '#ff7a45'];
export const FX_PRESETS = {
  none: { label: 'Clean (no effect)' },
  voice: { label: 'Clear voice', low: -4, mid: 2, high: 3, comp: 0.6, hp: 90 },
  shine: { label: 'Vocal shine', low: -3, mid: 1, high: 5, comp: 0.7, hp: 100, reverb: 0.18 },
  podcast: { label: 'Podcast', low: -2, mid: 1.5, high: 2.5, comp: 0.85, hp: 80 },
  radio: { label: 'Old radio', low: -12, mid: 6, high: -6, comp: 0.9, hp: 400, lp: 3500 },
  phone: { label: 'Telephone', mid: 4, hp: 600, lp: 2800, comp: 0.5 },
  room: { label: 'Small room', reverb: 0.2 },
  hall: { label: 'Big hall', reverb: 0.55 },
  echo: { label: 'Echo', echo: 0.35, echoTime: 0.32 },
  space: { label: 'Space', reverb: 0.7, echo: 0.3, echoTime: 0.42, chorus: 0.4, hp: 120 },
  chorus: { label: 'Chorus', chorus: 0.6, reverb: 0.12 },
  amp: { label: 'Guitar amp', drive: 0.6, low: 2, mid: 4, high: -3, comp: 0.3, lp: 6500 },
  tape: { label: 'Warm tape', drive: 0.2, low: 2, high: -3, comp: 0.35, lp: 9000 },
  bass: { label: 'Bass boost', low: 8 },
  lofi: { label: 'Lo-fi', lp: 3800, low: 3, reverb: 0.15, comp: 0.4 },
};
/** Drum patterns (16 steps per bar) for the beat maker's styles; rows follow the kit's row order. */
const BEAT_STYLES = {
  pop: { name: 'Pop', kit: 'acoustic', bpm: 104, rows: [[0, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [14], [], [], [], []] },
  rock: { name: 'Rock', kit: 'acoustic', bpm: 124, rows: [[0, 6, 8], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [], [], [], [], []] },
  ballad: { name: 'Ballad', kit: 'acoustic', bpm: 72, rows: [[0, 10], [8], [], [], [], [], [], [0, 2, 4, 6, 8, 10, 12, 14]] },
  hiphop: { name: 'Hip-hop', kit: 'acoustic', bpm: 90, swing: 0.12, rows: [[0, 3, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [15], [], [], [7], []] },
  trap: { name: 'Trap', kit: 'trap', bpm: 140, rows: [[0, 7, 10], [8], [0, 2, 4, 6, 8, 10, 11, 12, 14, 15], [6], [8], [], [], []] },
  house: { name: 'House', kit: 'house', bpm: 124, rows: [[0, 4, 8, 12], [], [], [2, 6, 10, 14], [4, 12], [], [], [1, 3, 5, 7, 9, 11, 13, 15]] },
  lofi: { name: 'Lo-fi', kit: 'lofi', bpm: 80, swing: 0.28, rows: [[0, 7, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [], [], [], [15], []] },
  reggaeton: { name: 'Reggaeton', kit: 'house', bpm: 95, rows: [[0, 4, 8, 12], [3, 6, 11, 14], [0, 2, 4, 6, 8, 10, 12, 14], [], [], [], [], []] },
};
/** Song starter ideas: key, tempo, chords, instrument and beat to build on. */
const SONG_STYLES = [
  { id: 'pop', name: 'Pop', icon: 'star', desc: 'Bright piano chords over a steady beat.', key: 'C major', bpm: 104, prog: 'pop', inst: 'piano', rhythm: 'pulse', beat: 'pop', bass: 'bass' },
  { id: 'ballad', name: 'Ballad', icon: 'heart', desc: 'Slow and emotional, with flowing piano.', key: 'D major', bpm: 72, prog: 'emotional', inst: 'piano', rhythm: 'arp', beat: 'ballad', bass: 'bass' },
  { id: 'lofi', name: 'Lo-fi', icon: 'moon', desc: 'Jazzy electric piano and a lazy, swung beat.', key: 'F major', bpm: 80, prog: 'lofi', inst: 'epiano', rhythm: 'block', beat: 'lofi', bass: 'bass' },
  { id: 'rock', name: 'Rock', icon: 'flame', desc: 'Driving guitar chords and live drums.', key: 'G major', bpm: 124, prog: 'rock', inst: 'rockguitar', rhythm: 'pulse', beat: 'rock', bass: 'bass' },
  { id: 'trap', name: 'Trap', icon: 'crown', desc: 'Dark bells, 808 bass and fast hi-hats.', key: 'A minor', bpm: 140, prog: 'epic', inst: 'bells', rhythm: 'arp', beat: 'trap', bass: 'bass808' },
  { id: 'house', name: 'House', icon: 'zap', desc: 'Four-on-the-floor drums with a warm pad.', key: 'A minor', bpm: 124, prog: 'emotional', inst: 'pad', rhythm: 'pulse', beat: 'house', bass: 'synthbass' },
];
const MINORISH = ['minor', 'dorian', 'harmonic', 'minorpent', 'blues'];

/* ---------------- DSP helpers ---------------- */
function impulse(ctx, seconds = 2.4, decay = 3) { const len = Math.floor(ctx.sampleRate * seconds); const b = ctx.createBuffer(2, len, ctx.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); } return b; }
const IMPULSES = new Map();
const impulseFor = (ac) => { let b = IMPULSES.get(ac.sampleRate); if (!b) { b = impulse(ac); IMPULSES.set(ac.sampleRate, b); } return b; };
const CURVES = new Map();
function driveCurve(k) { const key = Math.round(k * 100); let c = CURVES.get(key); if (c) return c; const n = 2048, a = 1 + key / 100 * 14; c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(a * x) / Math.tanh(a); } CURVES.set(key, c); return c; }
function setDrive(ws, out, k) { if (k > 0.005) { ws.curve = driveCurve(k); ws.oversample = '2x'; } else { ws.curve = null; ws.oversample = 'none'; } out.gain.value = 1 / (1 + k * 4); }
export function encodeWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate; const out = new DataView(new ArrayBuffer(44 + len * ch * 2)); const w = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true); out.setUint32(24, sr, true); out.setUint32(28, sr * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); w(36, 'data'); out.setUint32(40, len * ch * 2, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c)); let o = 44;
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([out.buffer], { type: 'audio/wav' });
}

/* ---------------- MIDI files ---------------- */
/** Standard MIDI file → { bpm, tracks: [{ name, notes: [{p, t, d, v}] (beats), program, drums }] } */
export function parseMidi(buf) {
  const d = new DataView(buf); let p = 0;
  const str = (n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p++)); return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; }, u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
  if (str(4) !== 'MThd') throw new Error('This is not a MIDI file');
  const hl = u32(); u16(); const ntr = u16(), div = u16(); p += hl - 6;
  if (div & 0x8000) throw new Error('This MIDI file uses film timing (SMPTE), which is not supported');
  let tempo = null; const tracks = [];
  for (let k = 0; k < ntr && p + 8 <= d.byteLength; k++) {
    const id = str(4), len = u32(), end = Math.min(d.byteLength, p + len); if (id !== 'MTrk') { p = end; continue; }
    let tick = 0, run = 0, name = '', program = null, chan = null; const on = new Map(), notes = [];
    while (p < end) {
      tick += vlq(); let st = d.getUint8(p);
      if (st & 0x80) p++; else st = run;
      if (st === 0xff) { const type = d.getUint8(p++); const l = vlq(); if (type === 0x51 && tempo == null && l >= 3) tempo = (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2); if (type === 0x03 && !name) name = new TextDecoder().decode(new Uint8Array(buf, p, l)).trim(); p += l; continue; }
      if (st === 0xf0 || st === 0xf7) { p += vlq(); continue; }
      run = st; const type = st & 0xf0, ch = st & 15; const a = d.getUint8(p++); const b = type === 0xc0 || type === 0xd0 ? 0 : d.getUint8(p++);
      if (type === 0xc0) { program ??= a; continue; }
      const key = ch * 128 + a;
      if (type === 0x90 && b > 0) { if (!on.has(key)) on.set(key, []); on.get(key).push({ t: tick, v: b / 127 }); chan ??= ch; }
      else if (type === 0x80 || (type === 0x90 && b === 0)) { const s = on.get(key)?.shift(); if (s) notes.push({ p: a, t: s.t / div, d: Math.max(1 / 32, (tick - s.t) / div), v: Math.round(s.v * 100) / 100 }); }
    }
    p = end; if (notes.length) tracks.push({ name, notes, program, drums: chan === 9 });
  }
  return { bpm: tempo ? 60000000 / tempo : null, tracks };
}
/** General MIDI program (0-127) → the closest built-in instrument. */
const GM = [
  'piano', 'piano', 'honkytonk', 'honkytonk', 'epiano', 'epiano', 'harpsichord', 'clavinet', // pianos
  'celesta', 'glockenspiel', 'musicbox', 'vibes', 'marimba', 'xylophone', 'tubularbells', 'koto', // chromatic percussion
  'organ', 'organ', 'organ', 'churchorgan', 'accordion', 'accordion', 'harmonica', 'accordion', // organs
  'nylonguitar', 'guitar', 'jazzguitar', 'eguitar', 'mutedguitar', 'crunchguitar', 'rockguitar', 'eguitar', // guitars
  'uprightbass', 'bass', 'bass', 'fretlessbass', 'slapbass', 'slapbass', 'synthbass', 'acidbass', // basses
  'violin', 'viola', 'cello', 'contrabass', 'strings', 'pizzicato', 'harp', 'timpani', // strings
  'strings', 'strings', 'strings', 'strings', 'choir', 'oohchoir', 'voice', 'brass', // ensembles
  'trumpet', 'trombone', 'tuba', 'mutedtrumpet', 'horn', 'brass', 'brass', 'brass', // brass
  'sopranosax', 'altosax', 'tenorsax', 'barisax', 'oboe', 'englishhorn', 'bassoon', 'clarinet', // reeds
  'piccolo', 'flute', 'recorder', 'panflute', 'panflute', 'bambooflute', 'tinwhistle', 'ocarina', // pipes
  'squarelead', 'lead', 'ocarina', 'flute', 'rockguitar', 'voice', 'supersaw', 'lead', // synth leads
  'pad', 'pad', 'supersaw', 'choir', 'strings', 'bells', 'pad', 'pad', // synth pads
  'pad', 'pad', 'bells', 'pad', 'pad', 'pad', 'choir', 'pad', // synth effects
  'sitar', 'banjo', 'koto', 'koto', 'kalimba', 'accordion', 'violin', 'oboe', // world
  'bells', 'marimba', 'steeldrum', 'marimba', 'timpani', 'timpani', 'timpani', 'pad', // percussive
  'guitar', 'pad', 'pad', 'pad', 'pad', 'pad', 'pad', 'pad', // sound effects
];
const gmInstrument = (g) => (g == null ? 'piano' : GM[g] || 'piano');
/** "C4", "F#3", "Bb5" or a MIDI number → MIDI number. */
function parsePitch(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return clamp(Math.round(v), 21, 108);
  if (/^\d+$/.test(String(v).trim())) return clamp(+v, 21, 108);
  const m = String(v).trim().replace(/♯/g, '#').replace(/♭/g, 'b').match(/^([A-Ga-g])([#b]?)(-?\d)$/); if (!m) return null;
  return clamp(12 * (+m[3] + 1) + { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0), 21, 108);
}
const relativeKey = (k) => (MINORISH.includes(k.scale) ? { tonic: (k.tonic + 3) % 12, scale: 'major' } : { tonic: (k.tonic + 9) % 12, scale: 'minor' });
/** Move a pitch from one key to another, keeping its step in the scale (C major's E becomes C minor's E♭). */
function mapToKey(p, from, to) {
  let d = (((to.tonic - from.tonic) % 12) + 12) % 12; if (d > 6) d -= 12;
  const fs = scaleSteps(from), ts = scaleSteps(to); const rel = (((p - from.tonic) % 12) + 12) % 12; const i = fs.indexOf(rel);
  if (i < 0 || fs.length !== ts.length) return p + d;
  return p - rel + d + ts[i];
}

export default async function create(ctx) {
  injectCSS('music-app', CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('audio', () => ({ sessions: [], active: null }));
  let instGroup = { track: null, group: null };
  let S = null, pps = 60, playhead = 0, playing = null, starting = false, ticking = false, selClip = null, selTrack = null, recording = null, dock = null, beatPlay = null, live = null, playToken = 0;
  let dockH = clamp(+localStorage.getItem('music.dockH') || 300, 160, 900), dockBig = false, dockBack = null;
  // Touch: when a finger last came down, when a long press last opened a menu, and when two fingers last touched.
  let lastTouchDown = -1e9, heldAt = -1e9, multiTouchAt = -1e9, lastClipTap = { id: null, t: 0 }, lastLaneTap = { lane: null, t: 0, x: 0 };
  const HOLD = 420;
  const buzz = () => { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(10); };
  /** A contextmenu event from a finger: Music opens its own menu on a long press, so this one is ignored. */
  const fromTouch = (e) => e.pointerType === 'touch' || (!e.pointerType && performance.now() - lastTouchDown < 2000) || performance.now() - heldAt < 1500;
  const buffers = new Map(), decoded = new Map(), peaks = new Map(); let actx = null;
  const AC = () => { if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); loadLimiter(actx); } return actx; };
  const spb = () => 60 / (S?.bpm || 100);
  const trackOf = (c) => S?.tracks.find((t) => t.id === c?.track) || null;
  const clipById = (id) => S?.clips.find((c) => c.id === id) || null;
  const isNotes = (c) => c?.type === 'notes';
  const history = new JsonHistory(() => S, (s) => { restoreInto(S, s); render(); restart(); }, {});
  const edit = (label, fn, opts) => { history.checkpoint(label, opts); fn(); project.touch('audio'); render(); };

  learn.busyWhen(() => !!playing || !!recording); // no quick question while music plays or records

  /* ---------- Layout ---------- */
  const timeText = h('span', '0:00.0'), barText = h('span.bb', '1.1'); const timeEl = h('div.au-time', { title: 'Time, and bar.beat' }, barText, timeText);
  const recBtn = button({ icon: 'mic', label: 'Record', size: 'sm', cls: 'au-rec', title: 'Record from the microphone (R)', onClick: () => (recording ? stopRecording() : startRecording()) });
  const playBtn = button({ icon: 'play', title: 'Play (Space)', size: 'sm', variant: 'primary', onClick: () => (playing || starting ? pause() : play()) });
  const sessionBtn = h('button.chip.au-song', { type: 'button', onclick: (e) => dropdown(e.currentTarget, sessionMenu(), { minWidth: 240 }) });
  const tempoBtn = h('button.chip', { type: 'button', dataset: { tip: 'Tempo: how fast the song is' }, onclick: (e) => tempoPopover(e.currentTarget) });
  const keyBtn = h('button.chip', { type: 'button', dataset: { tip: 'Key: chords, scales and autotune follow it' }, onclick: (e) => keyPopover(e.currentTarget) });
  const metroBtn = iconBtn('timer', 'Metronome: a click on every beat', () => toggleMetronome(), { size: 'sm' });
  const undoSep = sep(); undoSep.classList.add('au-undo'); // touch screens have undo and redo in the app bar
  const toolbar = h('div.au-toolbar', sessionBtn, sep(), iconBtn('undo-2', 'Undo', () => history.undo(), { size: 'sm', cls: 'au-undo' }), iconBtn('redo-2', 'Redo', () => history.redo(), { size: 'sm', cls: 'au-undo' }), undoSep,
    recBtn, playBtn, iconBtn('square', 'Stop', () => stop(), { size: 'sm' }), iconBtn('skip-back', 'Back to start (Home)', () => seek(0), { size: 'sm' }), timeEl, tempoBtn, keyBtn, metroBtn, sep(),
    button({ icon: 'plus', label: 'Track', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', title: 'Add an instrument or an audio track', onClick: (e) => dropdown(e.currentTarget, addMenu(), { minWidth: 250 }) }),
    button({ icon: 'upload', label: 'Import', size: 'sm', variant: 'ghost', title: 'Import audio or MIDI files', onClick: () => importFiles() }),
    button({ icon: 'drum', label: 'Beat maker', size: 'sm', variant: 'ghost', onClick: () => toggleBeat() }),
    button({ icon: 'sparkles', label: 'Smart tools', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, smartMenu(), { minWidth: 290 }) }),
    h('div.spacer'), button({ icon: 'download', label: 'Export', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true, minWidth: 250 }) }));
  const zoomBtns = [iconBtn('zoom-out', 'Zoom out (Ctrl + scroll)', () => zoom(1 / 1.5), { size: 'sm' }), iconBtn('zoom-in', 'Zoom in (Ctrl + scroll)', () => zoom(1.5), { size: 'sm' })];
  const heads = h('div.au-heads'); const lanes = h('div.au-lanes'); const ruler = h('canvas.au-ruler'); const playheadEl = h('div.au-playhead');
  const scroll = h('div.au-scroll', ruler, lanes, playheadEl); const side = h('aside.au-side', { dataset: { drawer: 'right', drawerMedium: '1', drawerLabel: 'Track settings', drawerIcon: 'sliders-horizontal' } });
  const empty = h('div.au-empty', h('div', 'Press Record, import a file, add an instrument, or make a beat.'),
    h('div.row', button({ icon: 'wand-sparkles', label: 'Song starter', variant: 'primary', onClick: () => songStarter() }), button({ icon: 'piano', label: 'Add an instrument', onClick: (e) => dropdown(e.currentTarget, addMenu(), { minWidth: 250 }) })));
  scroll.append(empty);
  const grip = h('div.au-grip', { title: 'Drag to resize', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': 'Drag to make the panel taller or shorter' }, h('span.au-grip-bar'));
  const dockEl = h('div.au-dock', { style: 'display:none' }); const beatEl = h('div.au-beat');
  const clipBar = h('div.au-clipbar', { role: 'toolbar', 'aria-label': 'Selected clip' });
  const el = h('div.au', toolbar, h('div.au-body', heads, scroll, side, clipBar), dockEl);
  el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') lastTouchDown = performance.now(); }, true);
  scroll.addEventListener('scroll', () => { heads.scrollTop = scroll.scrollTop; drawRuler(); });
  scroll.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') { if (e.target === scroll || e.target === lanes || e.target.classList.contains('au-lane') || e.target === ruler) laneTouch(e); return; } if (e.button !== 0) return; if (e.target === scroll || e.target === lanes || e.target.classList.contains('au-lane') || e.target === ruler) { const r = lanes.getBoundingClientRect(); seek(Math.max(0, (e.clientX - r.left) / pps)); if (e.target.classList.contains('au-lane')) { selTrack = e.target.dataset.track; selClip = null; renderSide(); renderHeads(); markSel(); } } });
  scroll.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2); } }, { passive: false });
  const timeAt = (clientX) => Math.max(0, (clientX - lanes.getBoundingClientRect().left) / pps);
  /* Touch on the tracks: tap to move the red line (and pick the track), double-tap an instrument track to start a
     melody there, hold for the track's menu. A swipe scrolls; two fingers pinch to zoom. */
  function laneTouch(e) {
    const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, t0 = performance.now(); let gone = false;
    const lane = e.target.classList.contains('au-lane') ? e.target : null;
    const done = () => { clearTimeout(timer); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cc); };
    const timer = setTimeout(() => {
      if (gone || !lane || multiTouchAt > t0) return; gone = true; heldAt = performance.now(); buzz();
      const t = S.tracks.find((x) => x.id === lane.dataset.track); if (t) showMenu(x0, y0, laneMenu(t, timeAt(x0)));
    }, HOLD);
    const mv = (ev) => { if (ev.pointerId === pid && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) { gone = true; done(); } };
    const cc = (ev) => { if (ev.pointerId === pid) { gone = true; done(); } };
    const up = (ev) => {
      if (ev.pointerId !== pid) return; done(); if (gone || multiTouchAt > t0) return;
      const at = timeAt(x0); seek(at); if (!lane) return;
      selTrack = lane.dataset.track; selClip = null; renderSide(); renderHeads(); markSel();
      const t = S.tracks.find((x) => x.id === lane.dataset.track); const now = performance.now();
      if (t?.kind === 'instrument' && lastLaneTap.lane === t.id && now - lastLaneTap.t < 400 && Math.abs(lastLaneTap.x - x0) < 40) { lastLaneTap = { lane: null, t: 0, x: 0 }; newClipOn(t, barFloor(at)); }
      else lastLaneTap = { lane: t?.id, t: now, x: x0 };
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cc);
  }
  function laneMenu(t, at) {
    const items = trackMenu(t);
    return t.kind === 'instrument' ? [{ label: 'New melody clip here', icon: 'plus', onClick: () => newClipOn(t, barFloor(at)) }, '-', ...items.filter((i) => i?.label !== 'New melody clip')] : items;
  }
  /* Two fingers on the tracks zoom in time. The tracks are redrawn as the zoom changes, which takes the element
     under each finger out of the page; its touch events keep going to it, so the listeners go on those elements. */
  let lanePinch = null, pinchRaf = 0;
  scroll.addEventListener('touchstart', (e) => {
    if (e.touches.length < 2 || lanePinch) return; multiTouchAt = performance.now();
    const [a, b] = e.touches; const mid = (a.clientX + b.clientX) / 2;
    lanePinch = { d0: Math.max(30, Math.abs(a.clientX - b.clientX)), pps0: pps, t: timeAt(mid), next: pps, off: mid - scroll.getBoundingClientRect().left, targets: [...new Set([...e.touches].map((x) => x.target))] };
    for (const t of lanePinch.targets) { t.addEventListener('touchmove', pinchMove, { passive: false }); t.addEventListener('touchend', pinchEnd); t.addEventListener('touchcancel', pinchEnd); }
  }, { passive: true });
  function pinchMove(e) {
    const p = lanePinch; if (!p || e.touches.length < 2) return; if (e.cancelable) e.preventDefault(); if (p.last === e) return; p.last = e;
    const [a, b] = e.touches; const mid = (a.clientX + b.clientX) / 2;
    p.next = clamp(p.pps0 * Math.max(30, Math.abs(a.clientX - b.clientX)) / p.d0, 5, 600); p.off = mid - scroll.getBoundingClientRect().left;
    if (!pinchRaf) pinchRaf = requestAnimationFrame(() => { pinchRaf = 0; const q = lanePinch; if (!q || Math.abs(q.next - pps) < 0.01) return; pps = q.next; renderLanes(); scroll.scrollLeft = q.t * pps - q.off; });
  }
  function pinchEnd(e) {
    const p = lanePinch; if (!p || (e.type === 'touchend' && e.touches.length >= 2)) return; lanePinch = null;
    for (const t of p.targets) { t.removeEventListener('touchmove', pinchMove); t.removeEventListener('touchend', pinchEnd); t.removeEventListener('touchcancel', pinchEnd); }
  }
  /* The panel at the bottom (piano roll or beat maker). With a mouse it keeps the height it was dragged to. On touch
     screens its height is a share of the room below the toolbar (a phone on its side gives it all of it), it fills
     the screen with a tap on its handle or the expand button, and pulling it down closes it. */
  const touchUI = () => device.touch || device.phone || device.short;
  const dockRoom = () => Math.max(120, el.clientHeight - toolbar.offsetHeight);
  const fracKey = () => (device.short ? 'music.dockFracShort' : 'music.dockFrac');
  const dockFrac = () => { const v = +localStorage.getItem(fracKey()); return v > 0 && v <= 1 ? v : device.short ? 1 : device.phone ? 0.62 : 0.5; };
  function dockHeight() {
    if (!el.clientHeight) return dockH;
    if (dockBig) return dockRoom();
    if (!touchUI()) return clamp(dockH, 160, Math.max(200, el.clientHeight - 180));
    const room = dockRoom(); return clamp(Math.round(room * dockFrac()), Math.min(150, room), room);
  }
  const dockIsBig = () => !!dock && dockEl.offsetHeight >= dockRoom() - 4;
  function toggleDockSize() {
    if (!dock) return;
    if (dockIsBig()) { dockBig = false; if (touchUI() && dockFrac() > 0.85) localStorage.setItem(fracKey(), '0.6'); else if (!touchUI() && dockH > el.clientHeight - 200) dockH = 300; }
    else dockBig = true;
    renderDock(); if (dock === 'roll') roll.renderHead(); requestAnimationFrame(drawRuler);
  }
  function closeDock() { if (dock === 'roll') roll.close(); else if (dock === 'beat') toggleBeat(false); }
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; e.preventDefault();
    const pid = e.pointerId, y0 = e.clientY, h0 = dockEl.offsetHeight, touch = touchUI(), room = dockRoom(); let moved = false;
    try { grip.setPointerCapture(pid); } catch { }
    dockEl.classList.add('au-resizing');
    const mv = (ev) => {
      if (ev.pointerId !== pid) return; const dy = ev.clientY - y0; if (!moved && Math.abs(dy) < 5) return; moved = true;
      dockEl.style.height = (touch ? clamp(h0 - dy, 64, room) : clamp(h0 - dy, 160, Math.max(200, el.clientHeight - 180))) + 'px';
      if (dock === 'roll') roll.draw();
    };
    const up = (ev) => {
      if (ev.pointerId !== pid) return;
      grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); dockEl.classList.remove('au-resizing');
      const hh = dockEl.offsetHeight;
      if (!touch) { if (moved) { dockH = hh; dockBig = false; localStorage.setItem('music.dockH', String(Math.round(dockH))); drawRuler(); if (dock === 'roll') roll.renderHead(); } return; }
      if (!moved) { if (ev.type === 'pointerup') toggleDockSize(); return; } // a tap on the handle
      if (hh < 130 && h0 - hh > 40) { closeDock(); return; } // pulled down: close
      dockBig = hh >= room - 40; if (!dockBig) localStorage.setItem(fracKey(), (hh / room).toFixed(3));
      renderDock(); if (dock === 'roll') roll.renderHead(); requestAnimationFrame(drawRuler);
    };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
  });
  grip.addEventListener('dblclick', () => { if (!touchUI()) toggleDockSize(); });
  // Turning a phone or tablet, or resizing the window, keeps the panel's share of the screen.
  new ResizeObserver(() => {
    if (!dock || dockEl.style.display === 'none' || dockEl.classList.contains('au-resizing')) return;
    const hh = dockHeight() + 'px'; if (dockEl.style.height !== hh) { dockEl.style.height = hh; if (dock === 'roll') requestAnimationFrame(() => roll.draw()); requestAnimationFrame(drawRuler); }
  }).observe(el);

  /* ---------- Sessions ---------- */
  const emptyRows = () => Array.from({ length: 8 }, () => Array(16).fill(false));
  const newBeat = (kit = 'acoustic') => ({ kit, inst: 'pluck', swing: 0, steps: emptyRows(), notes: emptyRows(), bars: 4 });
  function normalize(s) {
    s.key ||= { ...DEFAULT_KEY }; s.bpm ||= 100; s.metronome ??= false; s.tracks ||= []; s.clips ||= [];
    s.beat ||= newBeat('classic'); s.beat.kit ||= 'classic'; s.beat.inst ||= 'pluck'; s.beat.swing ??= 0; s.beat.bars ||= 4; s.beat.steps ||= emptyRows(); s.beat.notes ||= emptyRows();
    for (const t of s.tracks) { t.kind ||= 'audio'; t.fx ||= { preset: 'none' }; if (t.kind === 'instrument') t.instrument ||= 'piano'; }
    for (const c of s.clips) if (isNotes(c)) { c.notes ||= []; c.beats ||= 16; c.offset ||= 0; }
    return s;
  }
  function newSession(name = 'My song', { voice = true } = {}) { const s = normalize({ id: uid('ses'), name, bpm: 100, key: { ...DEFAULT_KEY }, metronome: false, tracks: [], clips: [], beat: newBeat(), created: Date.now() }); st.sessions.unshift(s); openSession(s.id); if (voice) addTrack('Voice', true); project.touch('audio'); return s; }
  function openSession(id) {
    stop(); stopBeat(); dropLive(); if (dock === 'roll') roll.close();
    S = st.sessions.find((s) => s.id === id) || null; if (S) normalize(S); st.active = S?.id || null; history.clear(); selClip = null; selTrack = S?.tracks[0]?.id || null; playhead = 0;
    render(); preload(); warmSoon();
  }
  function sessionMenu() {
    return [{ header: 'Songs' }, ...st.sessions.map((s) => ({ label: s.name, icon: 'music', checked: s === S, onClick: () => openSession(s.id) })), '-',
      { label: 'New song', icon: 'plus', onClick: () => newSession('Untitled song') }, { label: 'Song starter…', icon: 'wand-sparkles', onClick: () => songStarter() },
      { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename song', value: S.name }); if (n?.trim()) edit('Rename', () => { S.name = n.trim(); }); } },
      { label: 'Delete song', icon: 'trash-2', danger: true, disabled: st.sessions.length < 2, onClick: async () => { if (await confirmDialog({ title: `Delete “${S.name}”?`, okLabel: 'Delete', danger: true })) { st.sessions = st.sessions.filter((x) => x !== S); openSession(st.sessions[0]?.id); project.touch('audio'); } } }];
  }
  const makeTrack = (name, extra = {}) => ({ id: uid('trk'), name: name || `Track ${S.tracks.length + 1}`, color: COLORS[S.tracks.length % COLORS.length], volume: 1, pan: 0, mute: false, solo: false, fx: { preset: 'none' }, kind: 'audio', ...extra });
  function addTrack(name, quiet) { const t = makeTrack(name); const fn = () => S.tracks.push(t); if (quiet) fn(); else edit('Add track', fn); selTrack = t.id; render(); return t; }
  const barFloor = (t) => { const bar = 4 * spb(); return Math.max(0, Math.floor(t / bar + 0.02) * bar); };
  const newNoteClip = (t, start, beats, name) => ({ id: uid('clp'), track: t.id, type: 'notes', name: name || instrumentById(t.instrument).name, start, offset: 0, duration: beats * spb(), beats, notes: [], gain: 1 });
  function addInstrumentTrack(instId, { quiet, open = true, name, beats = 16, at } = {}) {
    const inst = instrumentById(instId); let t, c;
    const fn = () => { t = makeTrack(name || inst.name, { kind: 'instrument', instrument: inst.id }); S.tracks.push(t); c = newNoteClip(t, at ?? barFloor(Math.max(0, playhead)), beats); S.clips.push(c); };
    if (quiet) { fn(); project.touch('audio'); } else edit('Add ' + inst.name, fn);
    selTrack = t.id; selClip = c.id; render(); if (open) openRoll(c.id); warmInstrument(inst.id); return { track: t, clip: c };
  }
  function addMenu() {
    return [{ header: 'Play an instrument' },
      ...INSTRUMENT_GROUPS.map((g) => { const list = INSTRUMENTS.filter((i) => i.group === g); return { label: g, icon: list[0].icon, submenu: list.map((i) => ({ label: i.name, icon: i.icon, onClick: () => addInstrumentTrack(i.id) })) }; }),
      '-', { label: 'Audio track (record or import)', icon: 'mic', onClick: () => addTrack() },
      { label: 'Song starter…', icon: 'wand-sparkles', hint: 'chords, bass and drums', onClick: () => songStarter() }];
  }

  /* ---------- Buffers and instrument warm-up ---------- */
  async function bufferFor(assetId) {
    if (buffers.has(assetId)) return buffers.get(assetId);
    const p = (async () => { const blob = await project.assets.blob(assetId); if (!blob) return null; const ab = await blob.arrayBuffer(); const buf = await AC().decodeAudioData(ab); peaks.set(assetId, computePeaks(buf)); decoded.set(assetId, buf); return buf; })().catch((e) => { console.warn('decode failed', e); return null; });
    buffers.set(assetId, p); return p;
  }
  function computePeaks(buf) { const step = Math.max(1, Math.floor(buf.sampleRate / 200)); const n = Math.ceil(buf.length / step); const out = new Float32Array(n); const chs = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c)); for (let i = 0; i < n; i++) { let m = 0; const end = Math.min(buf.length, (i + 1) * step); for (let j = i * step; j < end; j += 4) for (const d of chs) { const v = Math.abs(d[j]); if (v > m) m = v; } out[i] = m; } return { data: out, rate: buf.sampleRate / step }; }
  async function preload() { if (!S) return; await Promise.all(S.clips.filter((c) => !isNotes(c)).map((c) => bufferFor(c.assetId))); renderLanes(); }
  function neededNotes() {
    const set = new Set(); if (!S) return [];
    for (const c of S.clips) if (isNotes(c)) { const t = trackOf(c); if (t) for (const n of c.notes) if (needsRender(t.instrument, n.p)) set.add(t.instrument + '|' + n.p); }
    return [...set].map((k) => { const [id, m] = k.split('|'); return [id, +m]; });
  }
  /** Render the sampled notes the song needs (piano, guitars, bells…), yielding so the window stays responsive. */
  async function prepareAll() {
    const list = neededNotes(); if (!list.length) return; let note = null, t0 = performance.now(); const start = t0;
    for (let i = 0; i < list.length; i++) {
      prepareNotes([list[i]]);
      if (performance.now() - t0 > 40) { if (!note && performance.now() - start > 250) note = toast('Getting the instruments ready…', { ms: 0 }); await new Promise((r) => setTimeout(r, 0)); t0 = performance.now(); }
    }
    note?.();
  }
  const warmQueue = []; let warmTimer = 0, warmSoonTimer = 0;
  function warmStep() { warmTimer = 0; const t0 = performance.now(); while (warmQueue.length && performance.now() - t0 < 12) { const [id, m] = warmQueue.shift(); if (needsRender(id, m)) prepareNotes([[id, m]]); } if (warmQueue.length) warmTimer = setTimeout(warmStep, 30); }
  const idleRender = (list) => { warmQueue.push(...list); if (!warmTimer) warmTimer = setTimeout(warmStep, 60); };
  const warmSoon = () => { clearTimeout(warmSoonTimer); warmSoonTimer = setTimeout(() => idleRender(neededNotes()), 500); };
  function warmInstrument(id, center) { const inst = instrumentById(id); center ??= homeNote(inst) + 4; const list = []; for (let m = center - 12; m <= center + 12; m++) if (m >= inst.range[0] - 12 && needsRender(inst.id, m)) list.push([inst.id, m]); idleRender(list); }

  /* ---------- Rendering ---------- */
  const dur = () => Math.max(30, ...((S?.clips || []).map((c) => c.start + c.duration + 5)));
  let lanesRaf = 0; const lanesSoon = () => { if (!lanesRaf) lanesRaf = requestAnimationFrame(() => { lanesRaf = 0; if (S) renderLanes(); }); };
  function render() {
    if (!S) return;
    clear(sessionBtn).append(icon('music', 14), h('span', S.name), icon('chevron-down', 12));
    clear(tempoBtn).append(icon('gauge', 14), h('span', `${S.bpm} BPM`)); clear(keyBtn).append(icon('music-2', 14), h('span', keyName(S.key)));
    metroBtn.classList.toggle('active', !!S.metronome);
    renderHeads(); renderLanes(); renderSide(); renderDock(); renderClipBar(); updateTime();
    if (dock === 'roll') roll.refresh();
    ctx.setStatus(`${S.name} · ${keyName(S.key)} · ${S.bpm} BPM · ${S.tracks.length} tracks · ${S.clips.length} clips`);
  }
  function renderHeads() {
    clear(heads).append(h('div.au-head-spacer', ...zoomBtns));
    for (const t of S.tracks) {
      const vol = h('input', { type: 'range', min: 0, max: 1.5, step: 0.01, value: t.volume, style: 'width:100%', title: 'Volume', oninput: (e) => { history.checkpoint('Volume'); t.volume = +e.target.value; project.touch('audio'); applyLive(); }, onpointerdown: (e) => e.stopPropagation(), onclick: (e) => e.stopPropagation() });
      const inst = t.kind === 'instrument' ? instrumentById(t.instrument) : null;
      const sub = inst ? h('div.au-head-sub.inst', { title: 'Change the instrument', onclick: (e) => { e.stopPropagation(); dropdown(e.currentTarget, instrumentMenu(t), { minWidth: 200 }); } }, icon(inst.icon, 13), h('span', inst.name), icon('chevron-down', 11))
        : h('div.au-head-sub', icon('audio-waveform', 13), h('span', FX_PRESETS[t.fx?.preset]?.label || 'Custom effect'));
      heads.append(h('div', { class: 'au-head' + (t.id === selTrack ? ' on' : ''), dataset: { track: t.id }, onclick: () => { selTrack = t.id; selClip = null; for (const x of heads.querySelectorAll('.au-head')) x.classList.toggle('on', x.dataset.track === t.id); renderSide(); markSel(); }, oncontextmenu: (e) => { if (fromTouch(e)) { e.preventDefault(); return; } contextMenu(e, trackMenu(t)); }, onpointerdown: (e) => holdForMenu(e, () => trackMenu(t)), ondblclick: async (e) => { if (e.target.closest('.au-ms,input,.au-head-sub')) return; const n = await ask({ title: 'Rename track', value: t.name }); if (n?.trim()) edit('Rename track', () => { t.name = n.trim(); }); } },
        h('div.au-head-top', h('span', { style: `width:10px;height:10px;border-radius:3px;flex:none;background:${t.color}` }), h('span.nm', t.name), h('div.au-ms', h('button', { class: 'm' + (t.mute ? ' on' : ''), title: 'Mute', onclick: (e) => { e.stopPropagation(); edit('Mute', () => { t.mute = !t.mute; }); applyLive(); } }, 'M'), h('button', { class: 's' + (t.solo ? ' on' : ''), title: 'Solo', onclick: (e) => { e.stopPropagation(); edit('Solo', () => { t.solo = !t.solo; }); applyLive(); } }, 'S'))),
        sub, vol));
    }
    heads.scrollTop = scroll.scrollTop;
  }
  /** Touch: holding a finger still on something opens its menu (what a right-click opens with a mouse). */
  function holdForMenu(e, items) {
    if (e.pointerType !== 'touch') return;
    const pid = e.pointerId, x0 = e.clientX, y0 = e.clientY, t0 = performance.now();
    const done = () => { clearTimeout(timer); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', done); window.removeEventListener('pointercancel', done); };
    const mv = (ev) => { if (ev.pointerId === pid && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) done(); };
    const timer = setTimeout(() => { done(); if (multiTouchAt > t0) return; heldAt = performance.now(); buzz(); showMenu(x0, y0, items()); }, HOLD);
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', done); window.addEventListener('pointercancel', done);
  }
  const instrumentMenu = (t) => INSTRUMENT_GROUPS.map((g) => { const list = INSTRUMENTS.filter((i) => i.group === g); return { label: g, icon: list[0].icon, checked: list.some((i) => i.id === t.instrument), subWidth: 210, submenu: list.map((i) => ({ label: i.name, icon: i.icon, checked: t.instrument === i.id, onClick: () => { setInstrument(t, i.id); demo(t.id, i); } })) }; });
  function trackMenu(t) {
    const items = [{ label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename track', value: t.name }); if (n?.trim()) edit('Rename track', () => { t.name = n.trim(); }); } }];
    if (t.kind === 'instrument') items.push({ label: 'Change instrument', icon: instrumentById(t.instrument).icon, subWidth: 230, submenu: () => instrumentMenu(t) }, { label: 'New melody clip', icon: 'plus', onClick: () => newClipOn(t) });
    else items.push({ label: 'Record into this track', icon: 'mic', onClick: () => { selTrack = t.id; startRecording(); } });
    if (t.kind === 'instrument' || S.clips.some((c) => c.track === t.id && c.pattern)) items.push({ label: 'Print sheet music or tabs…', icon: 'file-music', onClick: () => printPart(t.id) });
    items.push('-', { label: 'Delete track', icon: 'trash-2', danger: true, onClick: () => edit('Delete track', () => { S.tracks = S.tracks.filter((x) => x.id !== t.id); S.clips = S.clips.filter((c) => c.track !== t.id); }) });
    return items;
  }
  function newClipOn(t, at) {
    const start = at ?? barFloor(Math.max(0, playhead)); const tt = S.tracks.find((x) => x.id === t.id) || t; let c;
    edit('New melody clip', () => { c = newNoteClip(tt, start, 16); S.clips.push(c); }); selClip = c.id; selTrack = tt.id; openRoll(c.id); return c;
  }
  function renderLanes() {
    clear(lanes); const W = dur() * pps; lanes.style.width = W + 'px'; lanes.style.height = S.tracks.length * 84 + 'px';
    const beatPx = spb() * pps, barPx = beatPx * 4;
    lanes.style.backgroundImage = `repeating-linear-gradient(90deg, rgba(128,128,128,.2) 0 1px, transparent 1px ${barPx}px)` + (beatPx >= 9 ? `, repeating-linear-gradient(90deg, rgba(128,128,128,.07) 0 1px, transparent 1px ${beatPx}px)` : '');
    for (const t of S.tracks) {
      const lane = h('div.au-lane', { dataset: { track: t.id } });
      lane.addEventListener('dragover', (e) => e.preventDefault());
      lane.addEventListener('drop', async (e) => { e.preventDefault(); const r = lanes.getBoundingClientRect(); const at = Math.max(0, (e.clientX - r.left) / pps); for (const f of [...e.dataTransfer.files]) { if (/\.midi?$/i.test(f.name)) await importMidi(f); else if (f.type.startsWith('audio/') || f.type.startsWith('video/')) await addFile(f, t.id, at); } });
      if (t.kind === 'instrument') lane.addEventListener('dblclick', (e) => { if (e.target !== lane || performance.now() - lastTouchDown < 1000) return; const r = lanes.getBoundingClientRect(); newClipOn(t, barFloor((e.clientX - r.left) / pps)); });
      const clips = S.clips.filter((x) => x.track === t.id);
      if (t.kind === 'instrument' && !clips.length) lane.append(h('div.au-lane-hint', device.touch ? 'Double-tap here to write a melody or chords' : 'Double-click here to write a melody or chords'));
      for (const c of clips) lane.append(clipEl(c, t));
      lanes.append(lane);
    }
    empty.style.display = S.clips.length || S.tracks.some((t) => t.kind === 'instrument') ? 'none' : ''; drawRuler(); placePlayhead();
  }
  function clipEl(c, t) {
    const w = Math.max(6, c.duration * pps); const cv = h('canvas'); const notes = isNotes(c);
    const kids = [h('div.cn', (notes ? '♪ ' : '') + (c.name || 'Clip')), cv, h('div.edge.l'), h('div.edge.r')];
    if (!notes) kids.push(h('div.fade', { style: { left: (c.fadeIn || 0) * pps - 5 + 'px' }, dataset: { f: 'in' } }), h('div.fade', { style: { left: w - (c.fadeOut || 0) * pps - 5 + 'px' }, dataset: { f: 'out' } }));
    const el2 = h('div', { class: 'au-clip' + (notes ? ' notes' : '') + (c.id === selClip ? ' sel' : '') + (w < 90 ? ' narrow' : ''), dataset: { clip: c.id, tip: notes ? 'Double-click to edit the notes' : '' }, style: { left: c.start * pps + 'px', width: w + 'px', background: t.color } }, ...kids);
    requestAnimationFrame(() => (notes ? drawNotes(cv, c, w) : drawWave(cv, c, w)));
    el2.addEventListener('pointerdown', (e) => clipPointer(e, c, el2));
    el2.addEventListener('contextmenu', (e) => { if (fromTouch(e)) { e.preventDefault(); e.stopPropagation(); return; } selClip = c.id; selTrack = c.track; markSel(); renderSide(); contextMenu(e, clipMenu(c)); });
    el2.addEventListener('dblclick', (e) => { e.stopPropagation(); if (performance.now() - lastTouchDown < 1000) return; if (notes) openRoll(c.id); else seek(c.start); });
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
  function drawNotes(cv, c, w) {
    const dpr = Math.min(2, devicePixelRatio); cv.width = Math.min(16000, Math.ceil(w * dpr)); cv.height = 56 * dpr; const x = cv.getContext('2d'); x.scale(dpr, dpr);
    const sp = spb(), L = c.beats * sp; if (L <= 0) return;
    x.fillStyle = 'rgba(255,255,255,.35)'; for (let k = 1; k < 999; k++) { const px = (k * L - c.offset) * pps; if (px >= w) break; if (px > 1) x.fillRect(Math.round(px), 0, 1, 56); }
    const ns = c.notes.filter((n) => n.t < c.beats);
    if (!ns.length) { x.fillStyle = 'rgba(255,255,255,.7)'; x.font = '11px Inter, sans-serif'; x.fillText(w > 150 ? (device.touch ? 'Double-tap to add notes' : 'Double-click to add notes') : '', 6, 30); return; }
    let lo = Math.min(...ns.map((n) => n.p)), hi = Math.max(...ns.map((n) => n.p)); if (hi - lo < 12) { const m = (hi + lo) / 2; lo = Math.floor(m - 6); hi = Math.ceil(m + 6); }
    const rowH = 50 / (hi - lo + 1); x.fillStyle = 'rgba(255,255,255,.92)';
    for (let k = Math.max(0, Math.floor(c.offset / L)); k * L - c.offset < c.duration; k++) for (const n of ns) {
      const t0 = k * L + n.t * sp - c.offset; if (t0 >= c.duration) continue; const t1 = Math.min(c.duration, t0 + Math.min(n.d, c.beats - n.t) * sp); if (t1 <= 0) continue;
      const a = Math.max(0, t0); x.fillRect(a * pps, 3 + (hi - n.p) * rowH, Math.max(1.5, (t1 - a) * pps - 0.5), Math.max(1.5, rowH - 0.4));
    }
  }
  function drawRuler() {
    if (!S) return; const w = scroll.clientWidth, dpr = Math.min(2, devicePixelRatio); ruler.width = w * dpr; ruler.height = 26 * dpr; ruler.style.width = w + 'px'; ruler.style.left = scroll.scrollLeft + 'px'; ruler.style.position = 'sticky';
    const x = ruler.getContext('2d'); x.scale(dpr, dpr); x.clearRect(0, 0, w, 26); const cs = getComputedStyle(el); const c2 = cs.getPropertyValue('--text-2') || '#aaa', c3 = cs.getPropertyValue('--text-3') || '#888';
    const bar = spb() * 4; let every = 1; while (every * bar * pps < 30) every *= 2;
    x.font = '600 10px Inter, sans-serif'; x.fillStyle = c2;
    for (let b = Math.floor(scroll.scrollLeft / pps / bar / every) * every; b * bar * pps < scroll.scrollLeft + w; b += every) { const px = b * bar * pps - scroll.scrollLeft; x.fillRect(px, 0, 1, 13); x.fillText(String(b + 1), px + 3, 10); }
    const step = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 64) || 120; x.font = '9px Inter, sans-serif'; x.fillStyle = c3;
    for (let t = Math.floor(scroll.scrollLeft / pps / step) * step; t * pps < scroll.scrollLeft + w; t += step) { const px = t * pps - scroll.scrollLeft; x.fillRect(px, 20, 1, 6); x.fillText(fmtTime(t), px + 3, 23); }
  }
  function placePlayhead() { playheadEl.style.left = Math.max(0, playhead) * pps + 'px'; playheadEl.style.height = Math.max(scroll.scrollHeight, 26 + S.tracks.length * 84) + 'px'; }
  function updateTime() {
    const t = Math.max(0, playhead); timeText.textContent = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;
    if (playhead < -0.01) { barText.textContent = 'count-in'; return; } const b = t / spb() + 1e-6; barText.textContent = `${Math.floor(b / 4) + 1}.${Math.floor(b % 4) + 1}`;
  }
  function markSel() { for (const n of lanes.querySelectorAll('.au-clip')) n.classList.toggle('sel', n.dataset.clip === selClip); renderClipBar(); }
  /** Touch screens: buttons for the selected clip under the tracks (a mouse has right-click and the keyboard). */
  function renderClipBar() {
    const c = touchUI() && S && !dock ? clipById(selClip) : null; clipBar.classList.toggle('on', !!c); clear(clipBar); if (!c) return; // hidden while the piano roll or beat maker is open
    const b = (ic, label, fn, variant = 'ghost') => button({ icon: ic, label, size: 'sm', variant, onClick: fn });
    clipBar.append(isNotes(c) ? b('piano', 'Edit notes', () => openRoll(c.id), 'subtle') : b('audio-lines', 'Autotune', () => autotuneClip(c), 'subtle'),
      b('scissors', 'Split', () => { if (playhead > c.start + 0.01 && playhead < c.start + c.duration - 0.01) split(c); else toast('Tap the ruler above the clip to put the red line where it should be split.', { ms: 3500 }); }),
      b('copy', 'Duplicate', () => { let d; edit('Duplicate clip', () => { d = copyClip(c, { start: c.start + c.duration }); S.clips.push(d); }); selClip = d.id; markSel(); }),
      b('trash-2', 'Delete', () => deleteClip(c)),
      b('ellipsis', 'More', (e) => dropdown(e.currentTarget, clipMenu(c), { minWidth: 250 })),
      b('check', 'Done', () => { selClip = null; markSel(); renderSide(); }));
  }
  function zoom(f) { const center = (scroll.scrollLeft + scroll.clientWidth / 2) / pps; pps = clamp(pps * f, 5, 600); renderLanes(); scroll.scrollLeft = center * pps - scroll.clientWidth / 2; }

  /* ---------- Clip editing ---------- */
  const copyClip = (c, patch = {}) => ({ ...JSON.parse(JSON.stringify(c)), id: uid('clp'), ...patch });
  const clipKind = (target) => target.classList.contains('edge') ? (target.classList.contains('l') ? 'left' : 'right') : target.classList.contains('fade') ? 'fade-' + target.dataset.f : 'move';
  function selectClip(c) { selClip = c.id; selTrack = c.track; markSel(); renderSide(); renderHeads(); }
  /** Moving, trimming or fading a clip as the pointer moves from (sx, sy). */
  function clipDragger(c, node, kind, sx, sy, { copy = false, free = () => false } = {}) {
    const notes = isNotes(c); const sp = spb();
    const o = { ...c }; let moved = false;
    let srcDur = notes ? Infinity : o.offset + o.duration; if (!notes) bufferFor(c.assetId).then((b) => { if (b) srcDur = b.duration; });
    const others = S.clips.filter((x) => x.id !== c.id).flatMap((x) => [x.start, x.start + x.duration]).concat([Math.max(0, playhead), 0]);
    const snap = (t) => {
      if (free()) return t; if (notes) return Math.round(t / sp) * sp; // instrument clips sit on the beat grid (hold Shift for free moves)
      for (const v of others) if (Math.abs(v - t) * pps < 8) return v; const g = Math.round(t / sp) * sp; return Math.abs(g - t) * pps < 6 ? g : t;
    };
    const refind = () => { node = lanes.querySelector(`.au-clip[data-clip="${c.id}"]`) || node; };
    return {
      get moved() { return moved; },
      move(ev) {
        const dt = (ev.clientX - sx) / pps; if (!moved && Math.abs(ev.clientX - sx) < 3 && Math.abs(ev.clientY - sy) < 3) return;
        if (!moved) { history.checkpoint('Edit clip', { merge: false }); moved = true; if (copy && kind === 'move') { S.clips.push(copyClip(c)); renderLanes(); refind(); } }
        if (kind === 'move') {
          c.start = Math.max(0, snap(o.start + dt)); if (!notes) { const snapEnd = snap(c.start + c.duration); if (snapEnd !== c.start + c.duration) c.start = Math.max(0, snapEnd - c.duration); }
          const laneEl = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.classList?.contains('au-lane')); if (laneEl && laneEl.dataset.track !== c.track) { c.track = laneEl.dataset.track; renderLanes(); refind(); node.classList.add('au-lifted'); return; }
          node.style.left = c.start * pps + 'px';
        } else if (kind === 'left') { const d = clamp(snap(o.start + dt) - o.start, -o.offset, o.duration - 0.05); c.start = o.start + d; c.offset = o.offset + d; c.duration = o.duration - d; node.style.left = c.start * pps + 'px'; node.style.width = c.duration * pps + 'px'; }
        else if (kind === 'right') { c.duration = clamp(snap(o.start + o.duration + dt) - o.start, notes ? sp : 0.05, srcDur - o.offset); node.style.width = c.duration * pps + 'px'; }
        else if (kind === 'fade-in') { c.fadeIn = clamp((o.fadeIn || 0) + dt, 0, c.duration / 2); renderLanes(); refind(); }
        else if (kind === 'fade-out') { c.fadeOut = clamp((o.fadeOut || 0) - dt, 0, c.duration / 2); renderLanes(); refind(); }
      },
      end() { if (moved) { project.touch('audio'); renderLanes(); if (dock === 'roll') roll.draw(); restart(); } },
    };
  }
  function clipPointer(e, c, node) {
    if (e.pointerType === 'touch') { clipTouch(e, c, node); return; }
    if (e.button !== 0) return; e.stopPropagation(); selectClip(c);
    const d = clipDragger(c, node, clipKind(e.target), e.clientX, e.clientY, { copy: e.altKey, free: () => e.shiftKey });
    const mv = (ev) => d.move(ev);
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); d.end(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  }
  /* A finger on a clip. A swipe across a clip scrolls the tracks and never moves the clip. A tap selects it (its
     handles and the buttons under the tracks appear); a selected clip moves, trims or fades as soon as the finger
     moves. Holding a clip picks it up: move the finger to move it, or let go for its menu. Tap it twice to open it. */
  function clipTouch(e, c, node) {
    e.stopPropagation();
    const pid = e.pointerId, sx = e.clientX, sy = e.clientY, t0 = performance.now(), wasSel = selClip === c.id;
    const kind = wasSel ? clipKind(e.target) : 'move';
    let armed = wasSel, held = false, gone = false, d = null;
    const live = () => lanes.querySelector(`.au-clip[data-clip="${c.id}"]`) || node;
    // Once the clip is picked up, the finger moves the clip, not the page.
    const block = (ev) => { if (armed && !gone && ev.cancelable) ev.preventDefault(); };
    node.addEventListener('touchmove', block, { passive: false });
    const timer = setTimeout(() => { if (gone || multiTouchAt > t0 || d?.moved) return; armed = true; held = true; heldAt = performance.now(); buzz(); if (selClip !== c.id) selectClip(c); live().classList.add('au-lifted'); }, HOLD);
    const finish = () => { clearTimeout(timer); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', cancel); node.removeEventListener('touchmove', block); live().classList.remove('au-lifted'); };
    const mv = (ev) => {
      if (ev.pointerId !== pid || gone) return;
      if (multiTouchAt > t0) { gone = true; finish(); d?.end(); return; } // a second finger: that is a pinch
      const far = Math.hypot(ev.clientX - sx, ev.clientY - sy) > 8;
      if (!armed) { if (far) { gone = true; finish(); } return; } // a swipe: the page scrolls, the clip stays put
      if (!d) { if (!far) return; clearTimeout(timer); d = clipDragger(c, live(), kind, sx, sy); }
      d.move(ev);
    };
    const up = (ev) => {
      if (ev.pointerId !== pid) return; finish(); if (gone) return;
      if (d?.moved) { d.end(); return; }
      if (held) { showMenu(sx, sy, clipMenu(c)); return; } // held still, then let go: the clip's menu
      const now = performance.now();
      if (wasSel && lastClipTap.id === c.id && now - lastClipTap.t < 400) { lastClipTap = { id: null, t: 0 }; if (isNotes(c)) openRoll(c.id); else seek(c.start); return; }
      lastClipTap = { id: c.id, t: now }; if (!wasSel) selectClip(c);
    };
    const cancel = (ev) => { if (ev.pointerId !== pid) return; finish(); d?.end(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', cancel);
  }
  function clipMenu(c) {
    const inside = playhead > c.start && playhead < c.start + c.duration;
    if (isNotes(c)) {
      const t = trackOf(c);
      return [{ label: 'Edit notes', icon: 'piano', onClick: () => openRoll(c.id) }, { label: 'Split at playhead', icon: 'scissors', shortcut: 'S', disabled: !inside, onClick: () => split(c) },
        { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate clip', () => { S.clips.push(copyClip(c, { start: c.start + c.duration })); }) },
        { label: 'Change instrument', icon: instrumentById(t?.instrument).icon, subWidth: 230, disabled: !t, submenu: () => instrumentMenu(t) },
        { label: 'Add a bass line that follows the chords', icon: 'guitar', disabled: !c.notes.length, onClick: () => addBass(c) }, '-',
        { label: 'Turn into audio (bounce)', icon: 'audio-waveform', disabled: !c.notes.length, onClick: () => bounceNotes(c) },
        { label: 'Send to Video timeline', icon: 'clapperboard', disabled: !c.notes.length, onClick: () => sendClipToVideo(c) }, { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: () => deleteClip(c) }];
    }
    return [{ label: 'Split at playhead', icon: 'scissors', shortcut: 'S', disabled: !inside, onClick: () => split(c) }, { label: 'Duplicate', icon: 'copy', onClick: () => edit('Duplicate clip', () => { S.clips.push(copyClip(c, { start: c.start + c.duration })); }) },
      '-', { label: 'Autotune…', icon: 'audio-lines', onClick: () => autotuneClip(c) }, { label: 'Change pitch…', icon: 'arrow-up-down', onClick: () => autotuneClip(c, 'shift') }, { label: 'Find key and tempo', icon: 'gauge', onClick: () => findKeyTempo(c) },
      '-', { label: 'Make it louder (normalize)', icon: 'volume-2', onClick: () => normalizeClips([c]) }, { label: 'Remove silences', icon: 'scissors', onClick: () => removeSilences(c) }, { label: 'Reduce background noise', icon: 'wand-sparkles', onClick: () => denoise(c) }, { label: 'Transcribe to text', icon: 'captions', onClick: () => transcribe(c) },
      '-', { label: 'Send to Video timeline', icon: 'clapperboard', onClick: () => sendClipToVideo(c) }, { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: () => deleteClip(c) }];
  }
  function split(c) {
    if (!(playhead > c.start && playhead < c.start + c.duration)) return;
    edit('Split', () => { const cut = playhead - c.start; const right = copyClip(c, { start: playhead, offset: c.offset + cut, duration: c.duration - cut, fadeIn: 0 }); c.duration = cut; c.fadeOut = 0; S.clips.push(right); selClip = right.id; });
  }
  function deleteClip(c) { edit('Delete clip', () => { S.clips = S.clips.filter((x) => x.id !== c.id); }); selClip = null; renderSide(); }

  /* ---------- Side panel ---------- */
  function renderSide() {
    clear(side); if (!S) return;
    const t = S.tracks.find((x) => x.id === selTrack); const c = clipById(selClip);
    if (c && isNotes(c)) side.append(h('div.au-sec', h('div.au-sec-h', 'Melody clip'), h('div.small', `${c.name || 'Clip'} · ${c.notes.length} notes · ${c.beats / 4} bar${c.beats === 4 ? '' : 's'}`),
      slider({ label: 'Clip volume', min: 0, max: 2, step: 0.01, value: c.gain ?? 1, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { history.checkpoint('Clip volume'); c.gain = v; project.touch('audio'); applyLive(); } }).el,
      h('div.row.wrap', button({ icon: 'piano', label: 'Edit notes', size: 'sm', variant: 'primary', onClick: () => openRoll(c.id) }), button({ label: 'Add bass line', size: 'sm', disabled: !c.notes.length, onClick: () => addBass(c) }), button({ label: 'Turn into audio', size: 'sm', disabled: !c.notes.length, onClick: () => bounceNotes(c) }))));
    else if (c) side.append(h('div.au-sec', h('div.au-sec-h', 'Clip'), h('div.small', c.name || 'Clip'),
      slider({ label: 'Clip volume', min: 0, max: 3, step: 0.01, value: c.gain ?? 1, format: (v) => Math.round(v * 100) + '%', onInput: (v) => { history.checkpoint('Clip volume'); c.gain = v; project.touch('audio'); }, onChange: () => { renderLanes(); restart(); } }).el,
      h('div.row.wrap', button({ icon: 'audio-lines', label: 'Autotune', size: 'sm', variant: 'primary', onClick: () => autotuneClip(c) }), button({ label: 'Change pitch', size: 'sm', onClick: () => autotuneClip(c, 'shift') }), button({ label: 'Key and tempo', size: 'sm', onClick: () => findKeyTempo(c) })),
      h('div.row.wrap', button({ label: 'Normalize', size: 'sm', onClick: () => normalizeClips([c]) }), button({ label: 'Remove silences', size: 'sm', onClick: () => removeSilences(c) }), button({ label: 'Clean noise', size: 'sm', onClick: () => denoise(c) }), button({ label: 'Transcribe', size: 'sm', onClick: () => transcribe(c) }))));
    if (t?.kind === 'instrument') {
      if (instGroup.track !== t.id) instGroup = { track: t.id, group: instrumentById(t.instrument).group };
      const grid = h('div.au-inst-grid');
      const fill = () => { clear(grid); for (const i of INSTRUMENTS.filter((x) => x.group === instGroup.group)) grid.append(h('button', { type: 'button', class: t.instrument === i.id ? 'on' : '', onclick: () => { setInstrument(t, i.id); demo(t.id, i); } }, icon(i.icon, 14), h('span', { title: i.name }, i.name))); };
      fill();
      side.append(h('div.au-sec', h('div.au-sec-h', `Instrument — ${t.name}`),
      select({ title: 'Kind of instrument', value: instGroup.group, cls: 'au-inst-group', options: INSTRUMENT_GROUPS.map((g) => ({ value: g, label: `${g} (${INSTRUMENTS.filter((i) => i.group === g).length})` })), onChange: (v) => { instGroup.group = v; fill(); } }),
      grid,
      h('div.row.wrap', button({ icon: 'plus', label: 'New melody clip', size: 'sm', onClick: () => newClipOn(t) }), button({ icon: 'file-music', label: 'Sheet music / tabs', size: 'sm', variant: 'ghost', title: 'Print this part as sheet music, tabs or fingering charts (PDF)', onClick: () => printPart(t.id) }))));
    }
    if (t) {
      const fx = t.fx ||= { preset: 'none' };
      const setFx = (patch) => { history.checkpoint('Effect', { merge: true }); Object.assign(fx, patch); project.touch('audio'); applyLive(); };
      const pct = (v) => Math.round(v * 100) + '%';
      side.append(h('div.au-sec', h('div.au-sec-h', `Effects — ${t.name}`), h('div.au-presets', Object.entries(FX_PRESETS).map(([k, p]) => h('button', { type: 'button', class: fx.preset === k ? 'on' : '', onclick: () => { history.checkpoint('Effect preset'); t.fx = { preset: k, ...p }; delete t.fx.label; project.touch('audio'); applyLive(); renderSide(); renderHeads(); } }, p.label))),
        slider({ label: 'Bass', min: -12, max: 12, step: 0.5, value: fx.low || 0, unit: ' dB', onInput: (v) => setFx({ low: v }) }).el,
        slider({ label: 'Middle', min: -12, max: 12, step: 0.5, value: fx.mid || 0, unit: ' dB', onInput: (v) => setFx({ mid: v }) }).el,
        slider({ label: 'Treble', min: -12, max: 12, step: 0.5, value: fx.high || 0, unit: ' dB', onInput: (v) => setFx({ high: v }) }).el,
        slider({ label: 'Leveling (compressor)', min: 0, max: 1, step: 0.05, value: fx.comp || 0, format: pct, onInput: (v) => setFx({ comp: v }) }).el,
        slider({ label: 'Drive (distortion)', min: 0, max: 1, step: 0.05, value: fx.drive || 0, format: pct, onInput: (v) => setFx({ drive: v }) }).el,
        slider({ label: 'Chorus (wider, shimmering)', min: 0, max: 1, step: 0.05, value: fx.chorus || 0, format: pct, onInput: (v) => setFx({ chorus: v }) }).el,
        slider({ label: 'Reverb', min: 0, max: 1, step: 0.05, value: fx.reverb || 0, format: pct, onInput: (v) => setFx({ reverb: v }) }).el,
        slider({ label: 'Echo', min: 0, max: 0.8, step: 0.05, value: fx.echo || 0, format: pct, onInput: (v) => setFx({ echo: v, echoTime: fx.echoTime || 0.3 }) }).el,
        slider({ label: 'Left / right', min: -1, max: 1, step: 0.05, value: t.pan || 0, onInput: (v) => { history.checkpoint('Pan', { merge: true }); t.pan = v; project.touch('audio'); applyLive(); } }).el));
    }
    side.append(h('div.au-sec', h('div.au-sec-h', 'Tips'), h('div.small.muted', device.touch
      ? 'Tap a clip to select it: drag it to move it, drag its white handles to trim (instrument clips repeat when you stretch them), and use the buttons under the tracks to edit, split, copy or delete it. Double-tap an instrument clip to write notes, and tap the piano keys to try them. Hold a clip or a track for more. Tap the ruler to move the red line; pinch to zoom. Drag the bar above the piano roll to make it taller.'
      : 'Space plays and pauses. Double-click an instrument clip to write notes; play them with your computer keys or a MIDI keyboard. S splits the selected clip at the red line. Drag clip edges to trim (instrument clips repeat when you stretch them), the white dots to fade, Alt-drag to copy. Ctrl + scroll zooms.')));
  }
  function setInstrument(t, id) {
    const inst = instrumentById(id); const tid = t.id; const cur = S.tracks.find((x) => x.id === tid); if (!cur || cur.instrument === inst.id) return;
    const old = instrumentById(cur.instrument);
    instGroup = { track: tid, group: inst.group };
    edit('Change instrument', () => { const tt = S.tracks.find((x) => x.id === tid); tt.instrument = inst.id; if (!tt.name || tt.name === old.name) tt.name = inst.name; for (const c of S.clips) if (c.track === tid && isNotes(c) && c.name === old.name) c.name = inst.name; });
    warmInstrument(inst.id);
  }
  function demo(trackId, inst) { const ac = AC(); if (ac.state === 'suspended') ac.resume(); const base = homeNote(inst); [0, 4, 7, 12].forEach((d, k) => { const hd = preview(trackId, base + d, 0.72, ac.currentTime + 0.03 + k * 0.13); setTimeout(() => hd?.stop(AC().currentTime), 450 + k * 130); }); }

  /* ---------- The mix: one Web Audio graph per playback (shared with export) ---------- */
  function buildGraph(ac, dest, { preview = false } = {}) {
    const anySolo = !preview && S.tracks.some((t) => t.solo); const nodes = new Map();
    const master = ac.createGain(); const limiter = masterLimit(ac, dest); master.connect(limiter); const rev = ac.createConvolver(); rev.buffer = impulseFor(ac); rev.connect(master);
    for (const t of S.tracks) {
      const fx = t.fx || {}; const input = ac.createGain(); let last = input;
      const chain = (n) => { last.connect(n); last = n; };
      if (fx.hp) { const f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = fx.hp; chain(f); }
      if (fx.lp) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = fx.lp; chain(f); }
      const drive = ac.createWaveShaper(), driveOut = ac.createGain(); setDrive(drive, driveOut, fx.drive || 0); chain(drive); chain(driveOut);
      const low = ac.createBiquadFilter(); low.type = 'lowshelf'; low.frequency.value = 200; low.gain.value = fx.low || 0; chain(low);
      const mid = ac.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1500; mid.Q.value = 0.9; mid.gain.value = fx.mid || 0; chain(mid);
      const high = ac.createBiquadFilter(); high.type = 'highshelf'; high.frequency.value = 5000; high.gain.value = fx.high || 0; chain(high);
      const comp = ac.createDynamicsCompressor(); const k = fx.comp || 0; comp.threshold.value = -6 - 30 * k; comp.ratio.value = 1 + 7 * k; comp.attack.value = 0.005; comp.release.value = 0.2; chain(comp);
      const makeup = ac.createGain(); makeup.gain.value = 1 + k * 1.2; chain(makeup);
      const chIn = ac.createGain(), chOut = ac.createGain(), chDelay = ac.createDelay(0.05), chWet = ac.createGain(), lfo = ac.createOscillator(), lfoGain = ac.createGain();
      chDelay.delayTime.value = 0.018; lfo.frequency.value = 0.9; lfoGain.gain.value = 0.0035; lfo.connect(lfoGain).connect(chDelay.delayTime); lfo.start(); chWet.gain.value = (fx.chorus || 0) * 0.8;
      chain(chIn); chIn.connect(chOut); chIn.connect(chDelay).connect(chWet).connect(chOut); last = chOut;
      const pan = ac.createStereoPanner(); pan.pan.value = t.pan || 0; chain(pan);
      const vol = ac.createGain(); vol.gain.value = !preview && (t.mute || (anySolo && !t.solo)) ? 0 : t.volume ?? 1; chain(vol); vol.connect(master);
      const rs = ac.createGain(); rs.gain.value = fx.reverb || 0; vol.connect(rs).connect(rev);
      const echoGain = ac.createGain(); echoGain.gain.value = fx.echo || 0; const delay = ac.createDelay(2); delay.delayTime.value = fx.echoTime || 0.3; const fb = ac.createGain(); fb.gain.value = Math.min(0.7, (fx.echo || 0) * 1.4); vol.connect(echoGain).connect(delay); delay.connect(fb).connect(delay); delay.connect(master);
      nodes.set(t.id, { input, vol, low, mid, high, comp, makeup, pan, rs, echoGain, delay, fb, drive, driveOut, chWet, lfo });
    }
    nodes.master = master; nodes.limiter = limiter; nodes.rev = rev; nodes.preview = preview; return nodes;
  }
  function teardown(nodes, fade = 0.012) {
    if (!nodes?.master) return; const m = nodes.master, ac = m.context;
    try { m.gain.setTargetAtTime(0, ac.currentTime, fade / 3); } catch { /* closed */ }
    setTimeout(() => { try { m.disconnect(); nodes.limiter.disconnect(); nodes.rev.disconnect(); for (const n of nodes.values()) { n.lfo.stop(); n.vol.disconnect(); n.delay.disconnect(); } } catch { /* gone */ } }, fade * 1000 + 80);
  }
  function applyTo(nodes) {
    if (!nodes) return; const anySolo = !nodes.preview && S.tracks.some((t) => t.solo);
    for (const t of S.tracks) {
      const n = nodes.get(t.id); if (!n) continue; const fx = t.fx || {}; const k = fx.comp || 0;
      n.vol.gain.value = !nodes.preview && (t.mute || (anySolo && !t.solo)) ? 0 : t.volume ?? 1; n.low.gain.value = fx.low || 0; n.mid.gain.value = fx.mid || 0; n.high.gain.value = fx.high || 0;
      n.comp.threshold.value = -6 - 30 * k; n.comp.ratio.value = 1 + 7 * k; n.makeup.gain.value = 1 + k * 1.2; n.pan.pan.value = t.pan || 0; n.rs.gain.value = fx.reverb || 0; n.echoGain.gain.value = fx.echo || 0; n.fb.gain.value = Math.min(0.7, (fx.echo || 0) * 1.4);
      if (fx.echoTime) n.delay.delayTime.value = fx.echoTime; setDrive(n.drive, n.driveOut, fx.drive || 0); n.chWet.gain.value = (fx.chorus || 0) * 0.8;
    }
  }
  function applyLive() {
    applyTo(playing?.nodes); applyTo(live?.nodes);
    if (playing) for (const [id, g] of playing.sink.gains) { const c = clipById(id); if (c && isNotes(c)) g.gain.value = c.gain ?? 1; }
    if (playing && S.tracks.some((t) => !playing.nodes.has(t.id))) restart(); // a new track needs its own effects chain
  }
  /** Effects chain for live notes (piano roll, keys, MIDI): mute and solo are ignored so you always hear what you play. */
  function liveNodes() {
    if (playing) return playing.nodes; const ac = AC();
    if (!live || live.sid !== S.id || S.tracks.some((t) => !live.nodes.has(t.id))) { dropLive(); live = { nodes: buildGraph(ac, ac.destination, { preview: true }), sid: S.id, timer: 0 }; }
    clearTimeout(live.timer); live.timer = setTimeout(dropLive, 20000); return live.nodes;
  }
  function dropLive() { if (!live) return; clearTimeout(live.timer); const n = live.nodes; live = null; setTimeout(() => teardown(n, 0.05), 6000); }
  function preview(trackId, midi, vel = 0.8, when) {
    if (!S) return null; const t = S.tracks.find((x) => x.id === trackId); if (!t) return null; const ac = AC(); if (ac.state === 'suspended') ac.resume();
    const n = liveNodes().get(trackId); return playNote(ac, n?.input || ac.destination, t.instrument || 'piano', midi, when ?? ac.currentTime + 0.005, null, vel);
  }

  /* ---------- Scheduling (song time in seconds; instrument clips repeat their pattern) ---------- */
  function noteEvents(c, from, to) {
    const out = []; const sp = spb(), L = c.beats * sp; const cs = c.start, ce = c.start + c.duration, off = c.offset || 0;
    const a = Math.max(from, cs), b = Math.min(to, ce); if (b <= a || L <= 0 || !c.notes.length) return out;
    const u0 = a - cs + off, u1 = b - cs + off;
    for (let k = Math.floor(u0 / L); k * L < u1; k++) for (const n of c.notes) {
      if (n.t >= c.beats) continue; const u = k * L + n.t * sp; if (u < u0 || u >= u1) continue;
      const time = cs + u - off; out.push({ time, p: n.p, v: n.v ?? 0.8, d: Math.max(0.02, Math.min(n.d * sp, (k + 1) * L - u, ce - time)) });
    }
    return out;
  }
  function clipGain(ac, c, n, sink) { let g = sink.gains.get(c.id); if (!g) { g = ac.createGain(); g.gain.value = c.gain ?? 1; g.connect(n.input); sink.gains.set(c.id, g); } return g; }
  /** Schedule everything that starts in song time [a, b). AudioContext time = song time + off. */
  function scheduleRange(ac, nodes, a, b, off, o) {
    const now = o.now ?? 0;
    for (const c of S.clips) {
      const n = nodes.get(c.track); if (!n) continue;
      if (isNotes(c)) {
        const t = trackOf(c); if (!t) continue; const dest = clipGain(ac, c, n, o.sink);
        for (const ev of noteEvents(c, a, b)) {
          let d = ev.d; if (o.loopEnd != null) d = Math.min(d, o.loopEnd - ev.time); const when = Math.max(ev.time + off, now);
          o.sink.handles.push({ hd: playNote(ac, dest, t.instrument, ev.p, when, Math.max(0.02, d), ev.v), end: when + d + 6 });
        }
        continue;
      }
      const buf = decoded.get(c.assetId); if (!buf) continue; const end = c.start + c.duration; let s;
      if (o.fresh && c.start < a && end > a) s = a; else if (c.start >= a && c.start < b) s = c.start; else continue;
      const stopSong = o.loopEnd != null ? Math.min(end, o.loopEnd) : end; const length = stopSong - s; if (length <= 0.002) continue;
      const into = s - c.start, when = s + off, startAt = Math.max(when, now), skip = startAt - when;
      const src = ac.createBufferSource(); src.buffer = buf; const g = ac.createGain(); src.connect(g).connect(n.input);
      const base = c.gain ?? 1, tIn = c.fadeIn || 0, tOut = c.fadeOut || 0;
      g.gain.setValueAtTime(base * (tIn && into < tIn ? into / tIn : 1), startAt);
      if (tIn && into < tIn) g.gain.linearRampToValueAtTime(base, when + (tIn - into));
      if (tOut) { const fs = Math.max(0, c.duration - tOut - into); g.gain.setValueAtTime(base, when + fs); g.gain.linearRampToValueAtTime(0.0001, when + (c.duration - into)); }
      src.start(startAt, c.offset + into + skip, Math.max(0.001, length - skip)); o.sink.sources.push(src);
    }
    if (o.clicks || o.countInTo != null) {
      const sp = spb();
      for (let k = Math.ceil(a / sp - 1e-9); k * sp < b; k++) { const tb = k * sp; if (o.clicks || tb < o.countInTo - 1e-6) click(ac, ac.destination, Math.max(tb + off, now), ((k % 4) + 4) % 4 === 0); }
    }
  }
  const lookahead = () => (document.hidden ? 1.5 : 0.3);
  function pump() {
    const p = playing; if (!p) return; const ac = p.ac; const horizon = ac.currentTime + lookahead(); let guard = 0;
    while (p.acCursor < horizon - 1e-6 && guard++ < 32) {
      let end = p.cursor + (horizon - p.acCursor); if (p.loop && end > p.loop.b) end = p.loop.b;
      if (end > p.cursor) scheduleRange(ac, p.nodes, p.cursor, end, p.acCursor - p.cursor, { fresh: p.fresh, loopEnd: p.loop?.b, clicks: !!S.metronome || roll.recording, countInTo: p.opts.countInTo, sink: p.sink, now: ac.currentTime });
      p.fresh = false; p.acCursor += end - p.cursor; p.cursor = end;
      if (p.loop && p.cursor >= p.loop.b - 1e-9) { p.cursor = p.loop.a; p.fresh = true; }
    }
    if (p.sink.handles.length > 400) p.sink.handles = p.sink.handles.filter((x) => x.end > ac.currentTime);
  }
  async function play(from = playhead, opts = {}) {
    if (!S) return; const token = ++playToken; starting = true; const ac = AC(); if (ac.state === 'suspended') await ac.resume();
    stopBeat(); if (playing && playing.opts !== opts) { const old = playing.opts; stopSources(); old.onStop?.(); } else stopSources();
    await Promise.all(S.clips.filter((c) => !isNotes(c)).map((c) => bufferFor(c.assetId))); await prepareAll(); await loadLimiter(ac);
    if (token !== playToken) return; stopSources();
    const t0 = ac.currentTime + 0.06; const nodes = buildGraph(ac, ac.destination);
    playing = { ac, nodes, t0, from, bpm: S.bpm, cursor: from, acCursor: t0, fresh: true, loop: opts.loop || null, opts, sink: { sources: [], handles: [], gains: new Map() }, timer: 0 }; starting = false;
    pump(); playing.timer = setInterval(pump, 25); setPlayIcon(true); if (dock === 'roll') roll.renderHead(); if (!ticking) { ticking = true; requestAnimationFrame(tick); }
  }
  function playClip(c, o = {}) {
    const sp = spb(); const a = c.start, b = c.start + c.duration;
    play(o.countIn ? a - 4 * sp : a, { loop: { a, b }, countInTo: o.countIn ? a : null, onStop: o.onStop, clipId: c.id });
  }
  const currentTime = () => {
    if (!playing) return playhead; let t = playing.from + (playing.ac.currentTime - playing.t0);
    const L = playing.loop; if (L && t >= L.b) t = L.a + ((t - L.b) % Math.max(0.01, L.b - L.a)); return t;
  };
  function beatAt(c, t) { if (t < c.start || t > c.start + c.duration) return null; return ((t - c.start + (c.offset || 0)) / spb()) % c.beats; }
  /** Where in a clip's pattern the listener is right now (for recording notes), corrected for output latency. */
  function beatNow(c) {
    if (!playing) return null; const lat = playing.ac.outputLatency || playing.ac.baseLatency || 0; const t = currentTime() - lat; const sp = spb();
    if (t < c.start - 0.3 * sp || t > c.start + c.duration) return null; return ((Math.max(c.start, t) - c.start + (c.offset || 0)) / sp) % c.beats;
  }
  function tick() {
    if (!playing) { ticking = false; return; } playhead = currentTime(); updateTime(); placePlayhead();
    const px = Math.max(0, playhead) * pps; if (px > scroll.scrollLeft + scroll.clientWidth - 40 || px < scroll.scrollLeft) scroll.scrollLeft = Math.max(0, px - 80);
    if (dock === 'roll' && roll.isOpen()) { const c = clipById(roll.clipId); roll.tick(c ? beatAt(c, playhead) : null); }
    if (!playing.loop && playhead > dur()) { ticking = false; stop(); return; }
    requestAnimationFrame(tick);
  }
  function setPlayIcon(on) { playBtn.querySelector('svg')?.replaceWith(icon(on ? 'pause' : 'play', 16)); }
  function stopSources() {
    const p = playing; if (!p) return; playing = null; clearInterval(p.timer); const now = p.ac.currentTime;
    for (const s of p.sink.sources) try { s.stop(now + 0.03); } catch { /* not started */ }
    for (const { hd } of p.sink.handles) try { hd.stop(now); } catch { /* ended */ }
    teardown(p.nodes);
  }
  function ended(opts) { setPlayIcon(false); if (dock === 'roll') roll.stopped(); opts?.onStop?.(); }
  function pause() { playToken++; starting = false; const o = playing?.opts; if (playing) playhead = Math.max(0, currentTime()); stopSources(); ended(o); updateTime(); placePlayhead(); }
  function stop() { playToken++; starting = false; const o = playing?.opts; stopSources(); ended(o); }
  function seek(t) {
    const o = playing?.opts; if (playing) stopSources(); playhead = Math.max(0, t); updateTime(); placePlayhead();
    if (o) { const inLoop = o.loop && playhead >= o.loop.a && playhead < o.loop.b; play(playhead, inLoop ? o : {}); if (!inLoop) o.onStop?.(); }
  }
  let restartTimer = 0;
  /** Pick up edits while playing: start again from the same musical position (tempo changes move instrument clips). */
  function restart() {
    if (!playing) return; clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (!playing) return; const o = playing.opts; let t = currentTime() * (playing.bpm / S.bpm);
      if (o.clipId) { const c = clipById(o.clipId); if (!c) { stop(); return; } o.loop = { a: c.start, b: c.start + c.duration }; if (o.countInTo != null) o.countInTo = c.start; t = clamp(t, c.start - (o.countInTo != null ? 4 * spb() : 0), c.start + c.duration - 0.01); }
      play(t, o);
    }, 60);
  }

  /* ---------- Tempo, key and metronome ---------- */
  function setTempo(bpm) {
    bpm = clamp(Math.round(bpm), 40, 220); if (!S || bpm === S.bpm) return; const k = S.bpm / bpm;
    history.checkpoint('Tempo'); for (const c of S.clips) if (isNotes(c)) { c.start *= k; c.duration *= k; c.offset = (c.offset || 0) * k; }
    S.bpm = bpm; project.touch('audio'); render(); restart();
  }
  function setKey(k, { move = false } = {}) {
    if (!S) return; const from = { ...S.key }; const to = { tonic: ((k.tonic % 12) + 12) % 12, scale: SCALES[k.scale] ? k.scale : 'major' };
    if (from.tonic === to.tonic && from.scale === to.scale) return;
    edit('Change key', () => { S.key = to; if (move) for (const c of S.clips) if (isNotes(c)) for (const n of c.notes) n.p = clamp(mapToKey(n.p, from, to), 21, 108); });
    warmSoon();
  }
  function toggleMetronome() { if (!S) return; S.metronome = !S.metronome; project.touch('audio'); metroBtn.classList.toggle('active', S.metronome); toast(S.metronome ? 'Metronome on' : 'Metronome off', { ms: 900 }); }
  function tempoPopover(anchor) {
    let taps = [];
    const sl = slider({ label: 'Tempo', min: 40, max: 220, step: 1, value: S.bpm, unit: ' BPM', onInput: (v) => setTempo(v) });
    const tap = button({ icon: 'hand', label: 'Tap tempo', size: 'sm', title: 'Click in time with the music, at least 4 times', onClick: () => { const now = performance.now(); taps = taps.filter((x) => now - x < 2500); taps.push(now); if (taps.length >= 3) { const bpm = 60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1)); setTempo(bpm); sl.set(S.bpm); } } });
    const c = clipById(selClip); const canFind = c && !isNotes(c);
    const find = button({ icon: 'gauge', label: 'Find from clip', size: 'sm', disabled: !canFind, title: canFind ? 'Listen to the selected clip and use its tempo' : 'Select a recorded or imported clip first', onClick: async () => { const r = await findKeyTempo(c, { quiet: true }); if (r?.bpm) { setTempo(r.bpm); sl.set(S.bpm); toast(`Tempo set to ${S.bpm} BPM`, { kind: 'ok' }); } else if (r) toast('No steady beat found in that clip'); } });
    popover(anchor, h('div.au-pop', sl.el, h('div.row', tap, find), h('div.small.muted', 'Instrument clips follow the tempo. Recordings keep their own speed.')), { width: 300 });
  }
  function keyPopover(anchor) {
    let move = false;
    const info = h('div.small.muted'); const setInfo = () => { info.textContent = `Uses the same notes as ${keyName(relativeKey(S.key))}.`; };
    const tonic = select({ value: String(S.key.tonic), options: NOTE_NAMES.map((n, i) => ({ value: String(i), label: n })), onChange: (v) => { setKey({ ...S.key, tonic: +v }, { move }); setInfo(); } });
    const scale = select({ value: S.key.scale, options: Object.entries(SCALES).map(([id, s]) => ({ value: id, label: s.name })), onChange: (v) => { setKey({ ...S.key, scale: v }, { move }); setInfo(); } });
    const c = clipById(selClip);
    const find = button({ icon: 'gauge', label: c ? 'Find from the selected clip' : 'Find from a clip (select one first)', size: 'sm', disabled: !c, onClick: async () => { const r = isNotes(c) ? notesKey(c) : await findKeyTempo(c, { quiet: true }); if (r?.key) { setKey(r.key, { move }); tonic.value = String(S.key.tonic); scale.value = S.key.scale; setInfo(); toast(`Key set to ${keyName(S.key)}`, { kind: 'ok' }); } } });
    setInfo();
    popover(anchor, h('div.au-pop', h('div.row', tonic, scale), toggle({ value: false, label: 'Also move my instrument notes', onChange: (v) => { move = v; } }), find, info,
      h('div.small.muted', 'The key decides which chords the Chords menu offers, the shaded rows in the piano roll, the beat maker melody and what autotune snaps to.')), { width: 320 });
  }
  function notesKey(c) { const hist = Array(12).fill(0); for (const n of c.notes) hist[pc(n.p)] += n.d; if (!hist.some((v) => v > 0)) return null; const k = detectKey(hist); return { key: { tonic: k.tonic, scale: k.scale }, name: k.name }; }

  /* ---------- Piano roll ---------- */
  const roll = createPianoRoll({
    session: () => S, key: () => S?.key || DEFAULT_KEY,
    checkpoint: (label) => history.checkpoint(label, { merge: false }),
    changed: () => { project.touch('audio'); lanesSoon(); warmSoon(); },
    setLength: (c, beats, explicit) => { const sp = spb(), off = c.offset || 0; c.beats = beats; if (explicit) c.duration = Math.max(sp, beats * sp - off); else if (c.duration < beats * sp - off) c.duration = beats * sp - off; lanesSoon(); },
    setInstrument: (t, id) => setInstrument(t, id),
    preview: (trackId, midi, vel) => preview(trackId, midi, vel),
    now: () => AC().currentTime, isPlaying: () => !!playing,
    playClip: (c, o) => playClip(c, o), stopPlay: () => stop(),
    beatNow: (c) => beatNow(c),
    seekBeat: (c, beat) => seek(clamp(c.start + beat * spb() - (c.offset || 0), c.start, c.start + c.duration)),
    addBass: (c) => addBass(c), editKey: (anchor) => keyPopover(anchor),
    toggleSize: () => toggleDockSize(), isBig: () => dockIsBig(),
    close: () => { if (dock === 'roll') { dock = null; renderDock(); } },
  });
  function openRoll(id) {
    const c = clipById(id); if (!c || !isNotes(c)) return; if (dock === 'beat') stopBeat();
    selClip = id; selTrack = c.track; dock = 'roll'; renderDock(); roll.open(id); markSel(); renderHeads(); renderSide();
    const t = trackOf(c); if (t) warmInstrument(t.instrument);
  }
  function renderDock() {
    renderClipBar();
    if (!S || !dock) { dockBack?.(); dockBack = null; dockBig = false; if (dockEl.style.display !== 'none') { dockEl.style.display = 'none'; clear(dockEl); requestAnimationFrame(drawRuler); } return; }
    dockEl.style.display = ''; dockEl.style.height = dockHeight() + 'px';
    if (!dockBack && shell.current === 'audio') dockBack = device.overlay(() => { dockBack = null; closeDock(); }); // the Android back button closes the panel
    const want = dock === 'roll' ? roll.el : beatEl; if (dockEl.lastChild !== want) { clear(dockEl).append(grip, want); requestAnimationFrame(drawRuler); }
    if (dock === 'beat') renderBeat(); else requestAnimationFrame(() => roll.draw());
  }
  function toggleBeat(force) { const open = force ?? dock !== 'beat'; if (open) { if (dock === 'roll') roll.close(); dock = 'beat'; } else { stopBeat(); dock = null; } renderDock(); }

  /* ---------- Bass lines ---------- */
  function chordRoots(c) {
    const out = []; const bars = Math.max(1, Math.ceil(c.beats / 4));
    const rootIn = (t0, t1) => { const w = new Map(); for (const n of c.notes) { const ov = Math.min(n.t + n.d, t1) - Math.max(n.t, t0); if (ov > 0.05) w.set(pc(n.p), (w.get(pc(n.p)) || 0) + ov * (n.p < 52 ? 2 : 1)); } if (!w.size) return null; const ch = identifyChord([...w.keys()]); return ch ? { root: ch.root, type: ch.type, size: w.size } : null; };
    for (let b = 0; b < bars; b++) {
      const whole = rootIn(b * 4, b * 4 + 4), first = rootIn(b * 4, b * 4 + 2), second = rootIn(b * 4 + 2, b * 4 + 4);
      if (first && second && first.root !== second.root && first.size >= 3 && second.size >= 3) out.push({ t: b * 4, d: 2, root: first.root }, { t: b * 4 + 2, d: 2, root: second.root });
      else if (whole) out.push({ t: b * 4, d: 4, root: whole.root });
    }
    return out;
  }
  function addBass(c, { inst, quiet } = {}) {
    c = clipById(c?.id) || c; if (!c?.notes.length) { toast('Add some chords first, then a bass line can follow them.'); return null; }
    const roots = chordRoots(c); if (!roots.length) return null;
    const notes = [];
    for (const r of roots) {
      const p = bassNote(r.root); const fifth = p + 7 <= 55 ? p + 7 : p - 5;
      if (r.d >= 4) notes.push({ p, t: r.t, d: 1.9, v: 0.85 }, { p, t: r.t + 2, d: 1.4, v: 0.75 }, { p: fifth, t: r.t + 3.5, d: 0.45, v: 0.65 });
      else notes.push({ p, t: r.t, d: r.d * 0.95, v: 0.82 });
    }
    let made = null;
    const fn = () => {
      let t = S.tracks.find((x) => x.kind === 'instrument' && x.name === 'Bass');
      if (!t) { t = makeTrack('Bass', { kind: 'instrument', instrument: inst || 'bass' }); const i = S.tracks.findIndex((x) => x.id === c.track); S.tracks.splice(i + 1, 0, t); } else if (inst) t.instrument = inst;
      S.clips = S.clips.filter((x) => !(x.track === t.id && x.start < c.start + c.duration - 0.01 && x.start + x.duration > c.start + 0.01));
      made = { ...newNoteClip(t, c.start, c.beats, 'Bass line'), duration: c.duration, offset: c.offset || 0, notes }; S.clips.push(made);
    };
    if (quiet) { fn(); project.touch('audio'); render(); } else { edit('Add bass line', fn); toast('Bass line added. Double-click it to change the notes.', { kind: 'ok' }); }
    warmSoon(); return made;
  }

  /* ---------- Recording ---------- */
  async function startRecording() {
    if (!S) newSession();
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } }); } catch (e) { toast('Could not use the microphone: ' + e.message, { kind: 'error' }); return; }
    let track = S.tracks.find((t) => t.id === selTrack && t.kind !== 'instrument') || S.tracks.find((t) => t.kind !== 'instrument'); if (!track) track = addTrack('Voice', true);
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)); const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined); const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const startAt = Math.max(0, playhead); recording = { rec, stream, track: track.id, startAt, t0: performance.now() };
    rec.onstop = async () => {
      stream.getTracks().forEach((x) => x.stop()); const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      const n = S.clips.filter((c) => (c.name || '').startsWith('Recording')).length + 1;
      const a = await project.assets.add(blob, { name: `Recording ${n}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`, type: 'audio' }); const buf = await bufferFor(a.id);
      edit('Record', () => { S.clips.push({ id: uid('clp'), track: recording.track, assetId: a.id, name: `Recording ${n}`, start: startAt, offset: 0, duration: buf?.duration || (performance.now() - recording.t0) / 1000, gain: 1 }); });
      recording = null; recBtn.classList.remove('on'); recBtn.querySelector('span').textContent = 'Record'; toast('Recording added. Try Autotune or Smart tools to polish it.', { kind: 'ok' });
    };
    rec.start(250); recBtn.classList.add('on'); recBtn.querySelector('span').textContent = 'Stop recording';
    if (S.clips.length || S.metronome) play(startAt); // play along with what is already there
  }
  function stopRecording() { if (!recording) return; recording.rec.stop(); stop(); }

  /* ---------- Import ---------- */
  async function addFile(f, trackId, at) {
    const a = await project.assets.add(f, { type: 'audio' }); const buf = await bufferFor(a.id); if (!buf) { toast(`Could not read “${f.name}”`, { kind: 'error' }); return; }
    const t = S.tracks.find((x) => x.id === trackId) || S.tracks.find((x) => x.kind !== 'instrument') || addTrack(undefined, true);
    edit('Import', () => { S.clips.push({ id: uid('clp'), track: t.id, assetId: a.id, name: f.name.replace(/\.\w+$/, ''), start: at ?? Math.max(0, playhead), offset: 0, duration: buf.duration, gain: 1 }); });
  }
  async function importMidi(f) {
    let m; try { m = parseMidi(await f.arrayBuffer()); } catch (e) { toast(`Could not read “${f.name}”: ${e.message}`, { kind: 'error' }); return; }
    const parts = m.tracks.filter((t) => !t.drums); if (!parts.length) { toast('No melody or chord parts found in that MIDI file (drum parts are skipped).', { kind: 'warn' }); return; }
    if (!S) newSession(f.name.replace(/\.\w+$/, ''));
    const adopt = m.bpm && !S.clips.length; const at = barFloor(Math.max(0, playhead));
    edit('Import MIDI', () => {
      if (adopt) S.bpm = clamp(Math.round(m.bpm), 40, 220);
      for (const part of parts.slice(0, 16)) {
        const inst = gmInstrument(part.program); const t = makeTrack(part.name || instrumentById(inst).name, { kind: 'instrument', instrument: inst }); S.tracks.push(t);
        const beats = Math.max(4, Math.ceil(Math.max(...part.notes.map((n) => n.t + n.d)) / 4 - 1e-6) * 4);
        S.clips.push({ ...newNoteClip(t, at, beats, part.name || f.name.replace(/\.\w+$/, '')), notes: part.notes.map((n) => ({ ...n, t: Math.round(n.t * 1000) / 1000, d: Math.round(n.d * 1000) / 1000 })) });
      }
    });
    warmSoon(); toast(`Imported ${parts.length} part${parts.length > 1 ? 's' : ''} from ${f.name}${m.tracks.length > parts.length ? ' (drums skipped)' : ''}${adopt ? ` at ${S.bpm} BPM` : ''}.`, { kind: 'ok' });
  }
  async function importFiles() { if (!S) newSession(); const files = await platform.openFiles({ accept: 'audio/*,video/*,.mid,.midi', multiple: true }); for (const f of files) { if (/\.midi?$/i.test(f.name)) await importMidi(f); else await addFile(f, selTrack); } }
  async function addAsset(assetId, opts = {}) { if (!S) newSession(); const a = project.assets.get(assetId); const buf = await bufferFor(assetId); if (!buf) { toast('That file has no sound I can read', { kind: 'warn' }); return; } const t = S.tracks.find((x) => x.id === (opts.track || selTrack) && x.kind !== 'instrument') || S.tracks.find((x) => x.kind !== 'instrument') || addTrack(undefined, true); edit('Add sound', () => { S.clips.push({ id: uid('clp'), track: t.id, assetId, name: (a?.name || 'Sound').replace(/\.\w+$/, ''), start: opts.at ?? Math.max(0, playhead), offset: 0, duration: buf.duration, gain: 1 }); }); }

  /* ---------- Smart tools (all offline) ---------- */
  const selectedAudio = () => { const c = clipById(selClip); return c && !isNotes(c) ? c : null; };
  function smartMenu() {
    const c = selectedAudio(); const audioClips = S?.clips.filter((x) => !isNotes(x)) || [];
    return [{ header: c ? `Selected clip: ${c.name}` : 'Select a recorded clip for these tools' },
      { label: 'Autotune…', icon: 'audio-lines', disabled: !c, onClick: () => autotuneClip(c) },
      { label: 'Change pitch…', icon: 'arrow-up-down', disabled: !c, onClick: () => autotuneClip(c, 'shift') },
      { label: 'Find key and tempo', icon: 'gauge', disabled: !c, onClick: () => findKeyTempo(c) },
      { label: 'Remove silences and pauses', icon: 'scissors', disabled: !c, onClick: () => removeSilences(c) },
      { label: 'Reduce background noise', icon: 'wand-sparkles', disabled: !c, onClick: () => denoise(c) },
      { label: 'Make everything evenly loud', icon: 'volume-2', disabled: !audioClips.length, onClick: () => normalizeClips(audioClips) },
      { label: 'Transcribe speech to text', icon: 'captions', disabled: !c, onClick: () => transcribe(c) }, '-',
      { label: 'Song starter…', icon: 'wand-sparkles', hint: 'chords, bass and drums', onClick: () => songStarter() },
      { label: 'Voice-over from text…', icon: 'message-square', disabled: !ai.ready('openai'), hint: ai.ready('openai') ? '' : 'needs an OpenAI key', onClick: voiceOver },
      { label: 'Beat maker', icon: 'drum', onClick: () => toggleBeat(true) }];
  }
  async function clipSamples(c) { const buf = await bufferFor(c.assetId); if (!buf) return null; const sr = buf.sampleRate; const s0 = Math.floor(c.offset * sr), s1 = Math.min(buf.length, Math.floor((c.offset + c.duration) * sr)); const mono = new Float32Array(Math.max(0, s1 - s0)); for (let ch = 0; ch < buf.numberOfChannels; ch++) { const d = buf.getChannelData(ch); for (let i = s0; i < s1; i++) mono[i - s0] += d[i] / buf.numberOfChannels; } return { buf, sr, mono, s0 }; }
  async function clipChannels(c) { const buf = await bufferFor(c.assetId); if (!buf) return null; const sr = buf.sampleRate; const s0 = Math.floor(c.offset * sr), s1 = Math.min(buf.length, Math.floor((c.offset + c.duration) * sr)); const channels = []; for (let ch = 0; ch < Math.min(2, buf.numberOfChannels); ch++) channels.push(buf.getChannelData(ch).slice(s0, s1)); return { channels, sr }; }
  async function normalizeClips(list) {
    list = list.filter((c) => !isNotes(c)); if (!list.length) return; history.checkpoint('Normalize');
    for (const c of list) { const s = await clipSamples(c); if (!s) continue; let peak = 0, sum = 0; for (const v of s.mono) { const a = Math.abs(v); if (a > peak) peak = a; sum += v * v; } const rms = Math.sqrt(sum / Math.max(1, s.mono.length)); if (!peak) continue; const cc = clipById(c.id); if (cc) cc.gain = Math.min(0.89 / peak, 0.2 / Math.max(1e-4, rms)); }
    project.touch('audio'); render(); restart(); toast('Levels evened out', { kind: 'ok' });
  }
  async function removeSilences(c) {
    const s = await clipSamples(c); if (!s) return; const win = Math.floor(s.sr * 0.03); const n = Math.floor(s.mono.length / win); const rms = new Float32Array(n);
    for (let i = 0; i < n; i++) { let sum = 0; for (let j = i * win; j < (i + 1) * win; j++) sum += s.mono[j] * s.mono[j]; rms[i] = Math.sqrt(sum / win); }
    const sorted = [...rms].sort((a, b) => a - b); const floor = sorted[Math.floor(n * 0.1)] || 0, peak = sorted[Math.floor(n * 0.98)] || 0; const thr = Math.max(floor * 2.5, peak * 0.06);
    // Keep the loud parts with a little padding; drop pauses longer than 0.45 s.
    const keep = []; let on = null; const pad = 0.12, minGap = 0.45;
    for (let i = 0; i < n; i++) { const loud = rms[i] > thr; const t = i * 0.03; if (loud && on == null) on = t; if (!loud && on != null) { keep.push([on, t]); on = null; } }
    if (on != null) keep.push([on, n * 0.03]);
    const merged = []; for (const k of keep) { const last = merged[merged.length - 1]; if (last && k[0] - last[1] < minGap) last[1] = k[1]; else merged.push([...k]); }
    if (!merged.length || (merged.length <= 1 && merged[0][0] < 0.5 && c.duration - merged[0][1] < 0.5)) { toast('No long pauses found in this clip'); return; }
    const before = c.duration; let cursor = c.start; const parts = merged.map(([a, b]) => { a = Math.max(0, a - pad); b = Math.min(c.duration, b + pad); const part = copyClip(c, { start: cursor, offset: c.offset + a, duration: b - a, fadeIn: 0.01, fadeOut: 0.02 }); cursor += b - a; return part; });
    const saved = before - parts.reduce((s2, p) => s2 + p.duration, 0);
    edit('Remove silences', () => { S.clips = S.clips.filter((x) => x.id !== c.id); for (const other of S.clips) if (other.track === c.track && other.start >= c.start + before - 1e-6) other.start -= saved; S.clips.push(...parts); selClip = parts[0]?.id; });
    toast(`Removed ${saved.toFixed(1)} s of pauses (${parts.length} pieces kept)`, { kind: 'ok' });
  }
  async function replaceClipAudio(c, channels, sr, suffix, label) {
    const out = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: sr }); channels.forEach((d, i) => out.copyToChannel(d, i));
    const base = (c.name || 'Clip').replace(/ \((tuned|cleaned|pitch [^)]*)\)$/, ''); const asset = await project.assets.add(encodeWav(out), { name: `${base} (${suffix}).wav`, type: 'audio' }); await bufferFor(asset.id);
    edit(label, () => { const cc = clipById(c.id); if (!cc) return; cc.assetId = asset.id; cc.offset = 0; cc.name = `${base} (${suffix})`; });
  }
  async function denoise(c) {
    const s = await clipSamples(c); if (!s) return; const p = progress({ title: 'Reducing background noise…', cancellable: false });
    await new Promise((r) => setTimeout(r, 30));
    const { buf, sr } = s; const s0 = Math.floor(c.offset * sr), s1 = Math.min(buf.length, Math.floor((c.offset + c.duration) * sr)); const len = s1 - s0; const chans = [];
    // Noise floor from the quietest frames, then a smooth downward expander plus a gentle high-pass (removes rumble and hiss between words).
    const win = Math.floor(sr * 0.02); const frames = Math.max(1, Math.floor(len / win)); const env = new Float32Array(frames);
    for (let i = 0; i < frames; i++) { let sum = 0; for (let j = 0; j < win; j++) { const v = s.mono[i * win + j] || 0; sum += v * v; } env[i] = Math.sqrt(sum / win); }
    const floor = [...env].sort((a, b) => a - b)[Math.floor(frames * 0.15)] || 1e-4; const open = floor * 3.2;
    const gains = new Float32Array(frames); let g = 1; for (let i = 0; i < frames; i++) { const target = env[i] >= open ? 1 : Math.max(0.08, Math.pow(env[i] / open, 2)); g += (target - g) * (target > g ? 0.6 : 0.12); gains[i] = g; }
    const a = Math.exp((-2 * Math.PI * 80) / sr);
    for (let ch = 0; ch < Math.min(2, buf.numberOfChannels); ch++) { const d = buf.getChannelData(ch), o = new Float32Array(len); let prevIn = 0, prevOut = 0; for (let i = 0; i < len; i++) { const x = d[s0 + i]; const y = a * (prevOut + x - prevIn); prevIn = x; prevOut = y; const fi = Math.min(frames - 1, Math.floor(i / win)); const fn = Math.min(frames - 1, fi + 1); const t = (i % win) / win; o[i] = y * (gains[fi] * (1 - t) + gains[fn] * t); } chans.push(o); p.set((ch + 1) / Math.min(2, buf.numberOfChannels)); }
    await replaceClipAudio(c, chans, sr, 'cleaned', 'Reduce noise'); p.close();
    toast('Background noise reduced. Undo to compare.', { kind: 'ok' });
  }
  async function autotuneClip(c, mode = 'tune') {
    if (!c || isNotes(c)) return; const data = await clipChannels(c); if (!data) { toast('This clip has no sound I can read', { kind: 'warn' }); return; }
    if (data.channels[0].length / data.sr > 600) { toast('Autotune works on clips up to 10 minutes. Split the clip first.', { kind: 'warn' }); return; }
    stop();
    // The window starts on the sound the user said they usually want (they pick and preview it there).
    await openAutotune({ name: c.name || 'Clip', channels: data.channels, sr: data.sr, key: S.key, ac: AC(), mode, preset: learn.pref('music.tuneStyle', 'pop'),
      onApply: async (channels, set) => {
        const suffix = set.amount > 0 ? 'tuned' : `pitch ${set.shift > 0 ? '+' : ''}${set.shift}`;
        await replaceClipAudio(c, channels, data.sr, suffix, mode === 'shift' ? 'Change pitch' : 'Autotune');
        toast(mode === 'shift' ? 'Pitch changed. Undo to compare.' : `Tuned to ${keyName(set.key)}. Undo to compare.`, { kind: 'ok' });
        if (mode !== 'shift' && set.amount > 0) learn.signal('music.autotune');
      } });
  }
  async function findKeyTempo(c, { quiet } = {}) {
    if (!c || isNotes(c)) return null; const data = await clipChannels(c); if (!data) return null; const busy = toast('Listening for the key and tempo…', { ms: 0 });
    let r; try { r = await pitchJob('analyze', { channels: data.channels, sr: data.sr }); } catch (e) { busy(); toast('Could not analyze the clip: ' + e.message, { kind: 'error' }); return null; }
    busy(); const key = { tonic: r.key.tonic, scale: r.key.scale }; const bpm = r.tempoConfidence > 0.3 ? Math.round(r.bpm) : null;
    const res = { key, keyName: keyName(key), relative: keyName(relativeKey(key)), bpm, tempoConfidence: Math.round(r.tempoConfidence * 100) / 100 };
    if (!quiet) modal({ title: 'Key and tempo', icon: 'gauge', width: 440,
      body: h('div.stack', { style: 'gap:8px;line-height:1.5' }, h('div', 'This sounds like ', h('b', res.keyName), ` (it uses the same notes as ${res.relative}, so it may be that one).`), h('div', bpm ? ['The tempo is about ', h('b', `${bpm} BPM`), '.'] : 'The tempo is unclear (there is no steady beat).')),
      actions: [{ label: 'Close' }, { label: bpm ? 'Use this key and tempo' : 'Use this key', primary: true, onClick: () => { setKey(key); if (bpm) setTempo(bpm); } }] });
    return res;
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
  /** The 8 melody rows (high to low): the key's pentatonic notes, so anything you click sounds good together. */
  function beatRows() {
    const k = S.key; const pent = MINORISH.includes(k.scale) ? [0, 3, 5, 7, 10] : [0, 2, 4, 7, 9];
    let top = 60 + k.tonic; if (top < 66) top += 12; const rows = [];
    for (let m = top; rows.length < 8; m--) if (pent.includes((((m - k.tonic) % 12) + 12) % 12)) rows.push(m);
    return rows;
  }
  const beatNoteDur = (b) => (b.inst === 'pluck' ? null : Math.max(0.12, spb() / 2));
  const stepTime = (b, s) => (s + (s % 2 ? b.swing || 0 : 0)) * (spb() / 4);
  function renderBeat() {
    clear(beatEl); if (!S || dock !== 'beat') return;
    const b = S.beat; const kit = kitById(b.kit); const rows = beatRows(); const grid = h('div.au-grid');
    const row = (label, arr, kind, idx) => { grid.append(h('span.lbl', { title: label }, label)); arr.forEach((on, i) => grid.append(h('div', { class: 'au-step' + (on ? ' on' : '') + (i % 4 === 0 ? ' beat4' : ''), dataset: { col: i }, onclick: (e) => { arr[i] = !arr[i]; e.currentTarget.classList.toggle('on', arr[i]); project.touch('audio'); if (arr[i]) { const ac = AC(); if (ac.state === 'suspended') ac.resume(); if (kind === 'drum') playDrum(ac, ac.destination, b.kit, idx, ac.currentTime + 0.01); else playNote(ac, ac.destination, b.inst, rows[idx], ac.currentTime + 0.01, beatNoteDur(b), 0.8); } } }))); };
    kit.rows.forEach((d, i) => row(d, b.steps[i], 'drum', i)); rows.forEach((m, i) => row('♪ ' + midiName(m), b.notes[i], 'note', i));
    grid.children[kit.rows.length * 17]?.classList.add('sepr');
    const swingLbl = h('span.small', { style: 'width:30px' }, Math.round((b.swing || 0) * 200) + '%');
    beatEl.append(h('div.au-beat-head', h('div.au-beat-tools', h('b', { style: 'white-space:nowrap' }, 'Beat maker'),
      button({ icon: 'wand-sparkles', label: 'Style', size: 'sm', variant: 'subtle', iconRight: 'chevron-down', title: 'Start from a ready-made beat', onClick: (e) => dropdown(e.currentTarget, Object.entries(BEAT_STYLES).map(([id, s]) => ({ label: s.name, hint: `${s.bpm} BPM`, onClick: () => { applyBeatStyle(id, { tempo: !S.clips.length }); renderBeat(); } })), { minWidth: 200 }) }),
      select({ title: 'Drum kit', value: b.kit, options: KITS.map((k) => ({ value: k.id, label: k.name })), onChange: (v) => { b.kit = v; project.touch('audio'); renderBeat(); } }),
      select({ title: 'Sound of the ♪ rows', value: b.inst, options: INSTRUMENT_GROUPS.map((g) => ({ group: g, options: INSTRUMENTS.filter((i) => i.group === g).map((i) => ({ value: i.id, label: i.name })) })), onChange: (v) => { b.inst = v; project.touch('audio'); idleRender(rows.map((m) => [v, m])); } }),
      h('div.spacer'),
      h('button.chip', { type: 'button', dataset: { tip: 'Tempo of the whole song' }, onclick: (e) => tempoPopover(e.currentTarget) }, icon('gauge', 14), h('span', S.bpm + ' BPM')),
      h('span.small', { title: 'Delays every second 16th note for a bouncy, human feel' }, 'Swing'), h('input', { type: 'range', min: 0, max: 0.5, step: 0.02, value: b.swing || 0, style: 'width:70px', oninput: (e) => { b.swing = +e.target.value; swingLbl.textContent = Math.round(b.swing * 200) + '%'; project.touch('audio'); } }), swingLbl,
      button({ icon: beatPlay ? 'square' : 'play', label: beatPlay ? 'Stop' : 'Preview', size: 'sm', cls: 'au-o1', onClick: () => (beatPlay ? stopBeat() : startBeat()) }),
      button({ label: 'Random', icon: 'dices', size: 'sm', variant: 'ghost', title: 'Random groove', onClick: () => { randomGroove(b); renderBeat(); } }), button({ label: 'Clear', size: 'sm', variant: 'ghost', onClick: () => { b.steps.forEach((r) => r.fill(false)); b.notes.forEach((r) => r.fill(false)); project.touch('audio'); renderBeat(); } }),
      select({ title: 'How many bars to add', options: [1, 2, 4, 8].map((n) => ({ value: String(n), label: `${n} bar${n > 1 ? 's' : ''}` })), value: String(b.bars || 4), onChange: (v) => { b.bars = +v; project.touch('audio'); } }),
      button({ label: 'Add to song', icon: 'plus', size: 'sm', variant: 'primary', cls: 'au-o1', onClick: () => bounceBeat() })),
      iconBtn(dockIsBig() ? 'minimize-2' : 'maximize-2', dockIsBig() ? 'Make the beat maker smaller' : 'Make the beat maker fill the screen', () => toggleDockSize(), { size: 'sm' }),
      iconBtn('x', 'Close', () => toggleBeat(false), { size: 'sm' })), h('div.au-beat-scroll', grid));
  }
  function applyBeatStyle(id, { tempo } = {}) {
    const s = BEAT_STYLES[id]; if (!s) return; const b = S.beat;
    b.kit = s.kit; b.swing = s.swing || 0; b.steps = s.rows.map((r) => { const a = Array(16).fill(false); for (const i of r) a[i] = true; return a; }); b.notes = emptyRows();
    if (tempo) setTempo(s.bpm); project.touch('audio');
  }
  function randomGroove(b) { const pat = [[0, 8, 10], [4, 12], [0, 2, 4, 6, 8, 10, 12, 14], [7, 15], [12], [], [3, 11], [1, 5, 9, 13]]; b.steps.forEach((r, i) => { r.fill(false); for (const s of pat[i]) if (Math.random() < 0.85) r[s] = true; if (i >= 4 && Math.random() < 0.3) r[Math.floor(Math.random() * 16)] = true; }); b.notes.forEach((r) => r.fill(false)); for (let s = 0; s < 16; s += 2) if (Math.random() < 0.55) b.notes[Math.floor(Math.random() * b.notes.length)][s] = true; project.touch('audio'); }
  function startBeat() {
    stop(); const ac = AC(); ac.resume(); let next = ac.currentTime + 0.05, step = 0; const rows = beatRows(); prepareNotes(rows.map((m) => [S.beat.inst, m])); const out = masterLimit(ac, ac.destination);
    const timer = setInterval(() => {
      const b = S.beat; while (next < ac.currentTime + 0.15) {
        const t = next + (step % 2 ? (b.swing || 0) * (spb() / 4) : 0);
        b.steps.forEach((r, i) => r[step] && playDrum(ac, out, b.kit, i, t)); b.notes.forEach((r, i) => r[step] && playNote(ac, out, b.inst, rows[i], t, beatNoteDur(b), 0.8));
        const col = step; setTimeout(() => beatEl.querySelectorAll('.au-step').forEach((x) => x.classList.toggle('now', +x.dataset.col === col)), Math.max(0, (t - ac.currentTime) * 1000));
        next += spb() / 4; step = (step + 1) % 16;
      }
    }, 25);
    beatPlay = { timer, out }; renderBeat();
  }
  function stopBeat() { if (!beatPlay) return; clearInterval(beatPlay.timer); const o = beatPlay.out; setTimeout(() => o.disconnect(), 3000); beatPlay = null; beatEl.querySelectorAll('.au-step.now').forEach((x) => x.classList.remove('now')); if (dock === 'beat') renderBeat(); }
  async function bounceBeat({ at, quiet } = {}) {
    const b = S.beat; const bars = b.bars || 4; const stepDur = spb() / 4; const length = bars * 16 * stepDur + 1.2; const off = new OfflineAudioContext(2, Math.ceil(44100 * length), 44100); const rows = beatRows();
    if (!b.steps.some((r) => r.some(Boolean)) && !b.notes.some((r) => r.some(Boolean))) { toast('Click some squares first, or pick a Style.'); return null; }
    prepareNotes(rows.map((m) => [b.inst, m])); await loadLimiter(off); const out = masterLimit(off, off.destination);
    for (let bar = 0; bar < bars; bar++) for (let s = 0; s < 16; s++) { const t = bar * 16 * stepDur + stepTime(b, s) + 0.001; b.steps.forEach((r, i) => r[s] && playDrum(off, out, b.kit, i, t)); b.notes.forEach((r, i) => r[s] && playNote(off, out, b.inst, rows[i], t, beatNoteDur(b), 0.8)); }
    const rendered = await off.startRendering(); const a = await project.assets.add(encodeWav(rendered), { name: `Beat ${S.bpm} BPM.wav`, type: 'audio' }); await bufferFor(a.id);
    let made = null; const fn = () => { let t = S.tracks.find((x) => x.name === 'Beat' && x.kind !== 'instrument'); if (!t) { t = makeTrack('Beat'); S.tracks.push(t); } made = { id: uid('clp'), track: t.id, assetId: a.id, name: `Beat (${bars} bar${bars > 1 ? 's' : ''})`, start: at ?? Math.max(0, playhead), offset: 0, duration: bars * 16 * stepDur, gain: 0.9, pattern: { kit: b.kit, bars, swing: b.swing || 0, steps: b.steps.map((r) => r.slice()) } }; S.clips.push(made); };
    if (quiet) { fn(); project.touch('audio'); render(); } else { edit('Add beat', fn); toast('Beat added to the song', { kind: 'ok' }); }
    return made;
  }

  /* ---------- Song starter ---------- */
  function songStarter() {
    let pick = SONG_STYLES[0].id;
    const cards = h('div.au-starter', SONG_STYLES.map((s) => h('button', { type: 'button', class: s.id === pick ? 'on' : '', onclick: (e) => { pick = s.id; for (const b of cards.children) b.classList.toggle('on', b === e.currentTarget); }, ondblclick: () => { m.close(); startSong(s.id); } },
      h('b', icon(s.icon, 15), s.name), h('span.d', s.desc), h('span.k', `${s.key} · ${s.bpm} BPM · ${instrumentById(s.inst).name}`))));
    const m = modal({ title: 'Song starter', icon: 'wand-sparkles', width: 640, body: h('div.stack', { style: 'gap:12px' }, h('div.small.muted', 'Pick a style. You get chords, a bass line and a beat in a new song, ready for your melody and vocals. Everything stays editable: change chords in the piano roll, swap instruments, or re-record.'), cards),
      actions: [{ label: 'Cancel' }, { label: 'Create song', primary: true, onClick: () => { startSong(pick); } }] });
  }
  async function startSong(id) {
    const sty = SONG_STYLES.find((s) => s.id === id) || SONG_STYLES[0];
    const reuse = S && !S.clips.length && !S.tracks.some((t) => t.kind === 'instrument');
    if (reuse) { history.checkpoint('Song starter', { merge: false }); if (/^(My song|Untitled song|My recording)$/.test(S.name)) S.name = `${sty.name} song`; } else newSession(`${sty.name} song`);
    S.key = parseKey(sty.key) || { ...DEFAULT_KEY }; const k = S.bpm / sty.bpm; for (const c of S.clips) if (isNotes(c)) { c.start *= k; c.duration *= k; c.offset *= k; } S.bpm = sty.bpm;
    const chordsT = makeTrack('Chords', { kind: 'instrument', instrument: sty.inst }); S.tracks.unshift(chordsT);
    const prog = progressionChords(sty.prog, S.key); const beats = prog.length * 4; const c = { ...newNoteClip(chordsT, 0, beats, `${PROGRESSIONS.find((p) => p.id === sty.prog)?.name || ''} chords`.trim()), duration: Math.max(beats, 32) * spb() };
    let prev = null, t = 0; for (const ch of prog) { const v = voiceChord(ch.root, ch.type, prev); prev = v; c.notes.push(...chordPattern(v, t, 4, sty.rhythm)); t += 4; }
    S.clips.push(c); addBass(c, { inst: sty.bass, quiet: true });
    applyBeatStyle(sty.beat); S.beat.bars = 8; S.beat.inst = 'pluck';
    // On touch screens nothing starts selected, so the first swipe across the new song scrolls it.
    selTrack = chordsT.id; selClip = device.touch ? null : c.id; playhead = 0; project.touch('audio'); render();
    await bounceBeat({ at: 0, quiet: true });
    const voice = S.tracks.find((x) => x.name === 'Voice'); if (voice) { S.tracks = S.tracks.filter((x) => x !== voice).concat(voice); render(); }
    warmSoon(); toast(`${sty.name} song ready: ${prog.map((p) => p.name).join(' – ')} in ${keyName(S.key)}. ${device.touch ? 'Tap play to listen.' : 'Press Space to listen.'}`, { kind: 'ok', ms: 6000 });
    return { chords: prog.map((p) => p.name), key: keyName(S.key), bpm: S.bpm };
  }

  /* ---------- Export ---------- */
  async function renderNoteClip(c) {
    const t = trackOf(c); if (!t) return null; await prepareAll(); const length = c.duration + noteTail(t.instrument) + 0.2;
    const off = new OfflineAudioContext(2, Math.ceil(44100 * length), 44100); await loadLimiter(off); const g = off.createGain(); g.gain.value = c.gain ?? 1; g.connect(masterLimit(off, off.destination));
    for (const ev of noteEvents(c, c.start, c.start + c.duration)) playNote(off, g, t.instrument, ev.p, ev.time - c.start, ev.d, ev.v);
    return off.startRendering();
  }
  async function bounceNotes(c) {
    const busy = toast('Turning the notes into audio…', { ms: 0 }); let buf; try { buf = await renderNoteClip(c); } finally { busy(); } if (!buf) return;
    const a = await project.assets.add(encodeWav(buf), { name: `${c.name || 'Melody'}.wav`, type: 'audio' }); await bufferFor(a.id);
    edit('Turn into audio', () => { S.clips = S.clips.filter((x) => x.id !== c.id); const n = { id: uid('clp'), track: c.track, assetId: a.id, name: `${c.name || 'Melody'} (audio)`, start: c.start, offset: 0, duration: buf.duration, gain: 1 }; S.clips.push(n); selClip = n.id; });
    if (dock === 'roll' && roll.clipId === c.id) roll.close();
    toast('Done. You can now autotune, cut or clean it like a recording.', { kind: 'ok' });
  }
  async function mixdown() {
    await Promise.all(S.clips.filter((c) => !isNotes(c)).map((c) => bufferFor(c.assetId))); await prepareAll();
    const end = Math.max(1, ...S.clips.map((c) => c.start + c.duration + (isNotes(c) ? noteTail(trackOf(c)?.instrument) : 0)));
    const length = end + 1.5; const off = new OfflineAudioContext(2, Math.ceil(44100 * length), 44100); await loadLimiter(off);
    const nodes = buildGraph(off, off.destination); scheduleRange(off, nodes, 0, length, 0, { fresh: true, sink: { sources: [], handles: [], gains: new Map() } }); return off.startRendering();
  }
  function exportMenu() {
    const has = !!S?.clips.length;
    return [{ label: 'Export mix as WAV', icon: 'download', disabled: !has, onClick: async () => { const busy = toast('Mixing…', { ms: 0 }); try { const buf = await mixdown(); busy(); await platform.download(encodeWav(buf), S.name + '.wav'); } catch (e) { busy(); toast(e.message, { kind: 'error' }); } } },
      { label: 'Send mix to Video', icon: 'clapperboard', disabled: !has, onClick: async () => { const busy = toast('Mixing…', { ms: 0 }); try { const buf = await mixdown(); busy(); shell.send('video', { kind: 'audio', blob: encodeWav(buf), name: S.name + '.wav' }); } catch (e) { busy(); toast(e.message, { kind: 'error' }); } } },
      { label: 'Save mix to media library', icon: 'folder-plus', disabled: !has, onClick: async () => { const buf = await mixdown(); await project.assets.add(encodeWav(buf), { name: S.name + ' mix.wav', type: 'audio' }); toast('Saved to the media library', { kind: 'ok' }); } },
      { label: 'Use as a game sound in Engine', icon: 'gamepad-2', disabled: !has, onClick: async () => { const buf = await mixdown(); const a = await project.assets.add(encodeWav(buf), { name: S.name.replace(/[^\w ]+/g, '') + '.wav', type: 'audio' }); toast(`Saved. In Engine scripts: audio.play("${a.name.replace(/\.\w+$/, '')}")`, { kind: 'ok', ms: 5000 }); } },
      '-', { label: 'Print a part as sheet music or tabs…', icon: 'file-music', disabled: !S || !printableParts().length, onClick: () => printPart() }];
  }
  async function sendClipToVideo(c) {
    if (isNotes(c)) { const buf = await renderNoteClip(c); if (buf) shell.send('video', { kind: 'audio', blob: encodeWav(buf), name: (c.name || 'Melody') + '.wav' }); return; }
    const s = await clipSamples(c); if (!s) return; const b = new AudioBuffer({ length: s.mono.length, numberOfChannels: 1, sampleRate: s.sr }); b.copyToChannel(s.mono.map((v) => v * (c.gain ?? 1)), 0); shell.send('video', { kind: 'audio', blob: encodeWav(b), name: (c.name || 'Clip') + '.wav' });
  }

  /* ---------- Sheet music and tabs ---------- */
  /** Tracks that can be printed: instrument tracks with notes, and tracks with beats made in the beat maker. */
  function printableParts() {
    const parts = [];
    for (const t of S?.tracks || []) {
      const clips = S.clips.filter((c) => c.track === t.id);
      if (t.kind === 'instrument') { if (clips.some((c) => isNotes(c) && c.notes.length)) parts.push({ id: t.id, name: t.name, inst: instrumentById(t.instrument), events: () => trackEvents(t) }); }
      else if (clips.some((c) => c.pattern)) parts.push({ id: t.id, name: t.name, drums: true, hits: () => drumHits(t), swing: Math.max(0, ...clips.map((c) => c.pattern?.swing || 0)) });
    }
    return parts;
  }
  /** Every note a track plays, in beats from the song start (repeats expanded, trims respected). */
  function trackEvents(t) {
    const sp = spb(), out = [];
    for (const c of S.clips) if (c.track === t.id && isNotes(c)) for (const ev of noteEvents(c, c.start, c.start + c.duration)) out.push({ t: ev.time / sp, d: ev.d / sp, p: ev.p, v: ev.v });
    return out.sort((a, b) => a.t - b.t || a.p - b.p);
  }
  /** Drum hits of a track's beat clips, in sixteenth-note steps from the song start. */
  function drumHits(t) {
    const step = spb() / 4, hits = [];
    for (const c of S.clips) {
      if (c.track !== t.id || !c.pattern) continue;
      const kit = kitById(c.pattern.kit), n = (c.pattern.bars || 1) * 16, off = c.offset || 0;
      for (let k = 0; k < n; k++) {
        const local = k * step; if (local < off - 1e-6 || local >= off + c.duration - 1e-6) continue;
        const s = Math.round((c.start + local - off) / step);
        c.pattern.steps.forEach((row, i) => { if (row?.[k % 16] && kit.rows[i]) hits.push({ s, row: kit.rows[i] }); });
      }
    }
    return hits;
  }
  function printPart(trackId) {
    if (!S) { toast('Open or start a song first.'); return; }
    openPrintPart({ song: { name: S.name, bpm: S.bpm, key: S.key }, parts: printableParts(), selected: trackId ?? selTrack, platform });
  }

  /* ---------- MIDI keyboards ---------- */
  const midiHeld = new Map(); let midiTried = false;
  async function setupMidi() {
    if (midiTried || !navigator.requestMIDIAccess) return; midiTried = true;
    try { const access = await navigator.requestMIDIAccess(); const hook = () => { for (const inp of access.inputs.values()) inp.onmidimessage = onMidi; }; hook(); access.onstatechange = hook; } catch { /* no permission or no MIDI */ }
  }
  function onMidi(e) {
    if (shell.current !== 'audio' || !S) return; const [s0, d1, d2] = e.data; const cmd = s0 & 0xf0;
    if (cmd === 0x90 && d2 > 0) noteIn(d1, d2 / 127, true); else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) noteIn(d1, 0, false);
  }
  function noteIn(m, vel, on) {
    if (dock === 'roll' && roll.isOpen() && roll.midi(m, vel, on)) return;
    const t = S.tracks.find((x) => x.id === selTrack && x.kind === 'instrument') || S.tracks.find((x) => x.kind === 'instrument'); if (!t) return;
    midiHeld.get(m)?.stop(AC().currentTime); midiHeld.delete(m); if (on) midiHeld.set(m, preview(t.id, m, vel));
  }

  /* ---------- Keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== 'audio' || isTyping(e) || document.querySelector('.modal-backdrop:not(.closing)') || !S) return;
    const c = clipById(selClip);
    if (e.key === ' ') { e.preventDefault(); playing || starting ? pause() : play(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && c) { e.preventDefault(); deleteClip(c); }
    else if (e.key.toLowerCase() === 's' && !mod(e) && c) split(c);
    else if (e.key.toLowerCase() === 'r' && !mod(e)) recording ? stopRecording() : startRecording();
    else if (e.key === 'Home') seek(0);
    else if (e.key === 'Enter' && c && isNotes(c) && !mod(e)) { e.preventDefault(); openRoll(c.id); }
  });

  /* ---------- AI tools ---------- */
  const findTrack = (name) => S.tracks.find((x) => x.name.toLowerCase() === String(name || '').toLowerCase());
  const findClip = (name) => S.clips.find((x) => (x.name || '').toLowerCase() === String(name || '').toLowerCase()) || S.clips.find((x) => (x.name || '').toLowerCase().includes(String(name || '').toLowerCase()) && name);
  const INST_ALIAS = { sax: 'altosax', saxophone: 'altosax', 'electric bass': 'bass', 'double bass': 'uprightbass', 'acoustic bass': 'uprightbass', synth: 'lead', distortion: 'rockguitar', 'distorted guitar': 'rockguitar', 'metal guitar': 'heavyguitar', 'steel guitar': 'guitar', 'classical guitar': 'nylonguitar', 'spanish guitar': 'nylonguitar', fiddle: 'violin', whistle: 'tinwhistle', 'penny whistle': 'tinwhistle', vocals: 'voice', singer: 'voice', drums: null, 'steel pan': 'steeldrum', 'thumb piano': 'kalimba', mbira: 'kalimba', shakuhachi: 'bambooflute', bansuri: 'bambooflute', dizi: 'bambooflute', chimes: 'tubularbells', glock: 'glockenspiel', uke: 'ukulele', keys: 'piano', 'pipe organ': 'churchorgan', 'string section': 'strings', 'horn section': 'brass' };
  const instFrom = (v) => { if (!v) return null; const s = String(v).toLowerCase().trim(); if (INST_ALIAS[s]) return instrumentById(INST_ALIAS[s]); return INSTRUMENTS.find((i) => i.id === s) || INSTRUMENTS.find((i) => i.name.toLowerCase() === s) || INSTRUMENTS.find((i) => i.name.toLowerCase().includes(s) || s.includes(i.id)) || null; };
  const T = (name, title, description, properties, run, required = [], mutates = true) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates, summarize: (a) => a.preset || a.track || a.style || a.progression || a.instrument || a.key || '' });
  function writeChords(a) {
    const key = a.key ? parseKey(a.key) : null; if (key) setKey(key);
    let chords = [];
    if (a.chords) chords = String(a.chords).split(/[\s,|–-]+/).filter(Boolean).map(parseChord).filter(Boolean).map((c) => ({ ...c }));
    else chords = progressionChords(a.progression || 'pop', S.key);
    if (!chords.length) return { error: 'No chords I could read. Use names like "C G Am F" or a progression id.' };
    const per = clamp(Math.round(a.beats_per_chord || 4), 1, 16); const rhythm = RHYTHMS.some((r) => r.id === a.rhythm) ? a.rhythm : 'block';
    const inst = instFrom(a.instrument)?.id || 'piano'; const startBeat = Math.max(0, ((a.start_bar || 1) - 1) * 4); let made;
    edit('AI: chords', () => {
      const t = makeTrack(a.track_name || 'Chords', { kind: 'instrument', instrument: inst }); S.tracks.push(t);
      const beats = Math.ceil((chords.length * per) / 4) * 4; made = { ...newNoteClip(t, startBeat * spb(), beats, 'Chords') };
      let prev = null; chords.forEach((ch, i) => { const v = voiceChord(ch.root, ch.type, prev); prev = v; made.notes.push(...chordPattern(v, i * per, per, rhythm)); }); S.clips.push(made);
    });
    if (a.bass) addBass(made, { quiet: true });
    warmSoon(); return { ok: true, chords: chords.map((c) => NOTE_NAMES[c.root] + (c.type || '')), instrument: inst, bars: made.beats / 4, bass: !!a.bass };
  }
  function writeMelody(a) {
    const notes = (a.notes || []).map((n) => ({ p: parsePitch(n.pitch ?? n.p), t: Math.max(0, +n.start || +n.t || 0), d: clamp(+n.length || +n.d || 1, 1 / 16, 64), v: clamp(n.velocity ?? n.v ?? 0.8, 0.05, 1) })).filter((n) => n.p != null);
    if (!notes.length) return { error: 'No notes I could read. Give pitch like "C4" or a MIDI number, start and length in beats.' };
    let t = a.track ? findTrack(a.track) : null; if (t && t.kind !== 'instrument') t = null;
    const inst = instFrom(a.instrument)?.id || t?.instrument || 'piano'; const startBeat = Math.max(0, ((a.start_bar || 1) - 1) * 4); let made;
    edit('AI: melody', () => {
      if (!t) { t = makeTrack(a.track || 'Melody', { kind: 'instrument', instrument: inst }); S.tracks.push(t); }
      const beats = Math.max(4, Math.ceil(Math.max(...notes.map((n) => n.t + n.d)) / 4 - 1e-6) * 4);
      made = { ...newNoteClip(t, startBeat * spb(), beats, a.name || 'Melody'), notes }; S.clips.push(made);
    });
    warmSoon(); return { ok: true, track: t.name, notes: notes.length, bars: made.beats / 4 };
  }

  if (!st.sessions.length) newSession(); else openSession(st.active || st.sessions[0].id);
  return {
    el,
    onShow: () => { render(); setupMidi(); },
    onHide: () => { stop(); stopBeat(); if (recording) stopRecording(); for (const m of [...midiHeld.keys()]) noteIn(m, 0, false); dockBack?.(); dockBack = null; },
    onProject: () => { stop(); stopBeat(); dropLive(); if (dock === 'roll') roll.close(); dock = null; st = project.data('audio', () => ({ sessions: [], active: null })); buffers.clear(); decoded.clear(); peaks.clear(); if (!st.sessions.length) newSession(); else openSession(st.active || st.sessions[0].id); },
    undo: () => history.undo(), redo: () => history.redo(),
    invertSelection: () => {
      if (!roll.isOpen()) { toast('Invert selection works on notes: double-click a melody clip to open its notes, select some, then press Ctrl+Shift+I to select all the others.', { ms: 5000 }); return; }
      const n = roll.invertSelection(); toast(n ? `Selected the other ${n} note${n === 1 ? '' : 's'}` : 'Every note was selected, so nothing is selected now.', { ms: 2000 });
    },
    acceptFiles: async (files) => { const au = files.filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac|aac|opus|mid|midi)$/i.test(f.name)); if (!au.length) return false; if (!S) newSession(); for (const f of au) { if (/\.midi?$/i.test(f.name)) await importMidi(f); else await addFile(f, selTrack); } return true; },
    receive: async (p) => { if (p.kind === 'asset' && p.assetId) await addAsset(p.assetId); else if (p.kind === 'audio' && p.blob) { const a = await project.assets.add(p.blob, { name: p.name || 'Audio', type: 'audio' }); await addAsset(a.id); } else if (p.kind === 'starter') songStarter(); else if (p.kind === 'beat') toggleBeat(true); },
    sendTargets: () => S?.clips.length ? [{ app: 'video', label: 'Send the mix to the Video timeline', run: () => exportMenu()[1].onClick() }] : [],
    menus: () => [{ label: 'File', items: [{ label: 'Songs', icon: 'music', subWidth: 240, submenu: () => sessionMenu() }, { label: 'New song', icon: 'plus', onClick: () => newSession('Untitled song') }, { label: 'Song starter…', icon: 'wand-sparkles', onClick: () => songStarter() }, { label: 'Import audio or MIDI…', icon: 'upload', onClick: importFiles }, '-', ...exportMenu()] }, { label: 'Add', items: [...addMenu(), { label: 'Beat maker', icon: 'drum', onClick: () => toggleBeat(true) }] }, { label: 'Tools', items: smartMenu() }],
    commands: [
      { id: 'audio.record', title: 'Start or stop recording', icon: 'mic', run: () => (recording ? stopRecording() : startRecording()) },
      { id: 'audio.beat', title: 'Open the beat maker', icon: 'drum', run: () => toggleBeat(true) },
      { id: 'audio.instrument', title: 'Add an instrument (piano)', icon: 'piano', run: () => addInstrumentTrack('piano') },
      { id: 'audio.starter', title: 'Song starter: chords, bass and drums', icon: 'wand-sparkles', run: () => songStarter() },
      { id: 'audio.autotune', title: 'Autotune the selected clip', icon: 'audio-lines', run: () => { const c = selectedAudio(); if (c) autotuneClip(c); else toast('Select a recorded clip first'); } },
      { id: 'audio.metronome', title: 'Turn the metronome on or off', icon: 'timer', run: () => toggleMetronome() },
      { id: 'audio.keytempo', title: 'Change the song key', icon: 'music-2', run: () => keyPopover(keyBtn) },
      { id: 'audio.export', title: 'Export the mix as WAV', icon: 'download', run: () => exportMenu()[0].onClick() },
      { id: 'audio.print', title: 'Print a part as sheet music or tabs (PDF)', icon: 'file-music', run: () => printPart() },
    ],
    aiPlaceholder: 'Ask for chords, a beat, or how to make it sound better…',
    aiSuggestions: ['Write a chord progression for a sad song', 'Make a lo-fi beat at 85 BPM', 'Autotune my vocal in A minor', 'Make my voice sound like a podcast'],
    aiGuide: 'You help people make music and edit audio in Enterprise Music. Use the tools to set the tempo and key, add instruments, write chords, bass lines, melodies and beats, tune vocals and apply effects. Help the person make their own song: make a starting point, then tell them what you added and how to change it themselves (double-click an instrument clip to edit notes in the piano roll; the Chords menu offers chords that fit the key). Each part can be printed as sheet music, guitar or bass tabs, or with fingering charts (ocarina, recorder, flute, tin whistle), valve numbers or harmonica holes: print_part opens that dialog. Explain in plain words.',
    getContext: () => {
      if (!S) return 'No song open.';
      const bar = (t) => Math.floor(t / (4 * spb()) + 1e-6) + 1;
      return `Song "${S.name}" in ${keyName(S.key)} at ${S.bpm} BPM${S.metronome ? ', metronome on' : ''}. Tracks: ${S.tracks.map((t) => `${t.name} (${t.kind === 'instrument' ? 'instrument ' + instrumentById(t.instrument).name + ', ' : ''}effect ${t.fx?.preset || 'none'}, volume ${Math.round((t.volume ?? 1) * 100)}%${t.mute ? ', muted' : ''})`).join('; ')}. Clips: ${S.clips.map((c) => `${c.name} on ${trackOf(c)?.name} from bar ${bar(c.start)}, ${(c.duration / (4 * spb())).toFixed(1)} bars${isNotes(c) ? `, ${c.notes.length} notes` : ' (audio)'}`).join('; ') || 'none'}. Instruments available: ${INSTRUMENTS.map((i) => i.id).join(', ')}.`;
    },
    aiTools: () => [
      T('set_tempo_key', 'Set tempo or key', 'Set the song tempo (BPM 40-220) and/or key, like "A minor", "F# major", "D dorian". move_notes also moves existing instrument notes into the new key.', { bpm: { type: 'number', minimum: 40, maximum: 220 }, key: { type: 'string' }, move_notes: { type: 'boolean' } },
        async (a) => { if (a.bpm) setTempo(+a.bpm); if (a.key) { const k = parseKey(a.key); if (!k) return { error: 'Unknown key' }; setKey(k, { move: !!a.move_notes }); } return { ok: true, bpm: S.bpm, key: keyName(S.key) }; }),
      T('add_instrument', 'Add an instrument', `Add an instrument track with an empty clip, ready for notes. instrument: ${INSTRUMENTS.map((i) => i.id).join(', ')}.`, { instrument: { type: 'string' }, name: { type: 'string' }, bars: { type: 'number' } },
        async (a) => { const i = instFrom(a.instrument); if (!i) return { error: 'Unknown instrument' }; const r = addInstrumentTrack(i.id, { name: a.name, beats: clamp(Math.round(a.bars || 4), 1, 32) * 4, open: false }); return { ok: true, track: r.track.name }; }, ['instrument']),
      T('write_chords', 'Write chords', `Add a chord track. Either progression (${PROGRESSIONS.map((p) => p.id).join(', ')}) in the song key, or chords like "Am F C G". rhythm: ${RHYTHMS.map((r) => r.id).join(', ')}. beats_per_chord defaults to 4 (one bar). bass: also add a bass line that follows.`, { progression: { type: 'string' }, chords: { type: 'string' }, key: { type: 'string' }, rhythm: { type: 'string' }, instrument: { type: 'string' }, beats_per_chord: { type: 'number' }, start_bar: { type: 'number' }, bass: { type: 'boolean' }, track_name: { type: 'string' } },
        async (a) => writeChords(a)),
      T('write_melody', 'Write a melody', 'Add a melody clip. notes: [{ pitch: "E4" or MIDI number, start: beat (0 = clip start, 4 beats per bar), length: beats, velocity: 0-1 }]. Keep melodies in the song key. track: an existing instrument track name, or a new one is made.', { notes: { type: 'array', items: { type: 'object', properties: { pitch: { type: 'string' }, start: { type: 'number' }, length: { type: 'number' }, velocity: { type: 'number' } } } }, instrument: { type: 'string' }, track: { type: 'string' }, start_bar: { type: 'number' }, name: { type: 'string' } },
        async (a) => writeMelody(a), ['notes']),
      T('make_beat', 'Make a beat', `Make a drum beat and add it to the song. style: ${Object.keys(BEAT_STYLES).join(', ')}. bars: 1, 2, 4 or 8. Sets the tempo too when the song is empty or set_tempo is true.`, { style: { type: 'string' }, bars: { type: 'number' }, set_tempo: { type: 'boolean' }, start_bar: { type: 'number' } },
        async (a) => { if (!BEAT_STYLES[a.style]) return { error: 'Unknown style' }; applyBeatStyle(a.style, { tempo: a.set_tempo || !S.clips.length }); S.beat.bars = [1, 2, 4, 8].includes(+a.bars) ? +a.bars : 4; const c = await bounceBeat({ at: Math.max(0, ((a.start_bar || 1) - 1) * 4 * spb()) }); return c ? { ok: true, bpm: S.bpm, clip: c.name } : { error: 'Empty beat' }; }, ['style']),
      T('autotune_clip', 'Autotune a clip', 'Tune a recorded clip to the song key (or key). preset: natural, pop or robot. amount 0-1.', { clip: { type: 'string' }, preset: { type: 'string', enum: ['natural', 'pop', 'robot'] }, key: { type: 'string' }, amount: { type: 'number', minimum: 0, maximum: 1 } },
        async (a) => { const c = (a.clip && findClip(a.clip)) || selectedAudio() || S.clips.find((x) => !isNotes(x)); if (!c || isNotes(c)) return { error: 'No recorded clip found' }; const key = (a.key && parseKey(a.key)) || S.key; const data = await clipChannels(c); if (!data) return { error: 'Could not read the clip' }; const out = await autotuneDirect({ channels: data.channels, sr: data.sr, key, preset: a.preset || learn.pref('music.tuneStyle', 'pop'), amount: a.amount }); await replaceClipAudio(c, out, data.sr, 'tuned', 'AI: autotune'); return { ok: true, clip: c.name, key: keyName(key) }; }),
      T('find_key_tempo', 'Find key and tempo', 'Listen to a recorded clip and report its key and tempo (does not change anything).', { clip: { type: 'string' } },
        async (a) => { const c = (a.clip && findClip(a.clip)) || selectedAudio() || S.clips.find((x) => !isNotes(x)); if (!c || isNotes(c)) return { error: 'No recorded clip found' }; const r = await findKeyTempo(c, { quiet: true }); return r ? { key: r.keyName, relative: r.relative, bpm: r.bpm, tempo_confidence: r.tempoConfidence } : { error: 'Could not analyze' }; }, [], false),
      T('start_song_idea', 'Start a song idea', `Make a new song with chords, bass and drums. style: ${SONG_STYLES.map((s) => s.id).join(', ')}.`, { style: { type: 'string' } }, async (a) => startSong(a.style), ['style']),
      T('set_track_effect', 'Change a track effect', `Apply an effect preset to a track by name. preset: ${Object.keys(FX_PRESETS).join(', ')}. Optional fine tuning: low, mid, high (dB -12..12), reverb (0-1), echo (0-0.8), comp (0-1), drive (0-1), chorus (0-1).`, { track: { type: 'string' }, preset: { type: 'string' }, low: { type: 'number', minimum: -12, maximum: 12 }, mid: { type: 'number', minimum: -12, maximum: 12 }, high: { type: 'number', minimum: -12, maximum: 12 }, reverb: { type: 'number', minimum: 0, maximum: 1 }, echo: { type: 'number', minimum: 0, maximum: 0.8 }, comp: { type: 'number', minimum: 0, maximum: 1 }, drive: { type: 'number', minimum: 0, maximum: 1 }, chorus: { type: 'number', minimum: 0, maximum: 1 } },
        async (a) => { const t = findTrack(a.track) || S.tracks[0]; if (!t) return { error: 'No tracks' }; edit('AI: effect', () => { if (FX_PRESETS[a.preset]) { t.fx = { preset: a.preset, ...FX_PRESETS[a.preset] }; delete t.fx.label; } for (const k of ['low', 'mid', 'high', 'reverb', 'echo', 'comp', 'drive', 'chorus']) if (a[k] != null) t.fx[k] = +a[k]; }); applyLive(); return { ok: true, track: t.name }; }, ['track']),
      T('print_part', 'Print sheet music or tabs', 'Open the print dialog for one track, where the person can save its part as sheet music, guitar or bass tabs, or with fingering charts (PDF). track: track name; default is the selected track.', { track: { type: 'string' } },
        async (a) => { const parts = printableParts(); if (!parts.length) return { error: 'No track has notes or a bounced beat to print yet' }; const t = a.track ? findTrack(a.track) : null; printPart(t?.id); return { ok: true, opened: 'print dialog', printable_parts: parts.map((p) => p.name) }; }, [], false),
      T('set_track_volume', 'Change a track volume', 'Set track volume (0-1.5) and/or mute.', { track: { type: 'string' }, volume: { type: 'number', minimum: 0, maximum: 1.5 }, mute: { type: 'boolean' } }, async (a) => { const t = findTrack(a.track); if (!t) return { error: 'No such track' }; edit('AI: volume', () => { if (a.volume != null) t.volume = clamp(+a.volume, 0, 1.5); if (a.mute != null) t.mute = !!a.mute; }); applyLive(); return { ok: true }; }, ['track']),
      T('clean_up_clip', 'Tidy up a clip', 'Run a cleanup tool on a recorded clip by name: action is remove_silences, reduce_noise or normalize.', { clip: { type: 'string' }, action: { type: 'string', enum: ['remove_silences', 'reduce_noise', 'normalize'] } }, async ({ clip, action }) => { const c = (clip && findClip(clip)) || selectedAudio(); if (!c || isNotes(c)) return { error: 'No such recorded clip' }; if (action === 'remove_silences') await removeSilences(c); else if (action === 'reduce_noise') await denoise(c); else await normalizeClips([c]); return { ok: true }; }, ['action']),
    ],
  };
}
