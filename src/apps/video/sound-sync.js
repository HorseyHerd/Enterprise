// Sound sync for Enterprise Effects and Enterprise Video: lines up sound from a separate recorder (or a second
// camera) with the camera's own sound and puts it under the video clips, ready for small fixes by ear.
//
// It listens to both: the camera's built-in microphone hears the same lines, claps and footsteps as the
// recorder, only thinner and with more room in it. The matching itself (sync-core.js) runs in a worker on this
// device, ships with the app and needs nothing installed. It is audio matching (signal processing), not a
// language model, so it needs the camera to have recorded some sound, even a poor one.
import { h, clear, injectCSS, uid } from '../../core/dom.js';
import { modal, button, toggle, progress, toast, section, badge } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { platform } from '../../core/platform.js';
import { makeClip, findGap, clipEnd, waveform, linkGroup } from './sequence.js';
import { RATE, Downsampler, concat } from './sync-core.js';

injectCSS('sound-sync', `
.ed-sync-list { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; padding: 2px; }
.ed-sync-file { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; background: var(--bg-3); cursor: pointer; }
.ed-sync-file input { margin: 0; }
.ed-sync-file .grow { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ed-sync-choice { display: flex; flex-direction: column; gap: 4px; }
.ed-sync-choice label { display: flex; align-items: center; gap: 8px; padding: 4px 2px; cursor: pointer; }
.ed-sync-choice label.off { opacity: .45; cursor: default; }
.ed-sync-row { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 8px 10px; border-radius: 8px; background: var(--bg-3); }
.ed-sync-row .small { grid-column: 1 / -1; }
.ed-sync-nudge { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.ed-sync-nudge .btn { padding: 0 4px; justify-content: center; }
.ed-sync-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
`);

/* ---------- The worker (decoding and matching away from the page) ---------- */
let worker = null, nextId = 0; const pending = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./sync-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => { const m = e.data, p = pending.get(m.id); if (!p) return; if (m.type === 'progress') p.onProgress?.(m.p); else { pending.delete(m.id); p.resolve(m); } };
  worker.onerror = (e) => { e.preventDefault?.(); const err = e.message || 'The sound sync worker stopped'; for (const p of pending.values()) p.resolve({ ok: false, error: err }); pending.clear(); worker?.terminate(); worker = null; recCache.clear(); };
  return worker;
}
function call(msg, { onProgress, transfer } = {}) {
  return new Promise((resolve) => { const id = ++nextId; pending.set(id, { resolve, onProgress }); getWorker().postMessage({ ...msg, id }, transfer || []); });
}
const recCache = new Map(); // assetId -> what reading the recording gave (the sound itself stays in the worker)

/** Reads an asset's sound into the worker under `key` (mono, 8 kHz, file seconds t0 to t1). Falls back to the
 * browser's own decoder for files the media reader cannot open (smaller files only: it reads the whole file). */
async function readSound(project, assetId, key, t0 = 0, t1 = null, onProgress) {
  const blob = await project.assets.blob(assetId); if (!blob) return { ok: false, reason: 'missing' };
  let r = await call({ type: 'decode', key, blob, t0, t1 }, { onProgress });
  if (r.ok || r.reason === 'cancelled') return r;
  if (blob.size > 400 * 1024 * 1024) return { ok: false, reason: 'codec' };
  const wf = await waveform(project, assetId).catch(() => null); const b = wf?.buffer;
  if (!b) return { ok: false, reason: r.reason === 'codec' ? 'codec' : 'unreadable' };
  const sr = b.sampleRate, i0 = Math.floor(t0 * sr), i1 = Math.min(b.length, t1 == null ? b.length : Math.ceil(t1 * sr));
  if (i1 <= i0) return { ok: true, hasAudio: true, seconds: 0, peak: 0 };
  const mono = new Float32Array(i1 - i0);
  for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = i0; i < i1; i++) mono[i - i0] += d[i] / b.numberOfChannels; }
  const ds = new Downsampler(sr), parts = []; for (let i = 0; i < mono.length; i += 1 << 16) parts.push(ds.push(mono.subarray(i, i + (1 << 16))));
  const samples = concat(parts);
  r = await call({ type: 'add', key, samples }, { transfer: [samples.buffer] });
  return { ...r, duration: b.duration };
}

/* ---------- Which video, which sound ---------- */
const isSound = (a) => a && (a.type === 'audio' || /^audio\//.test(a.mime || ''));
const unlocked = (s, c) => !s.tracks.find((t) => t.id === c.track)?.locked;
const nameOf = (E, c) => c.name || E.ctx.project.assets.get(c.assetId)?.name || 'Clip';

/** The video sections to sync. how: 'selection' (the selected video clips, whole), 'inout' (the part of each
 * video clip between In and Out) or 'all' (every video clip). */
export function syncTargets(E, how) {
  const s = E.seq, vids = s.clips.filter((c) => c.type === 'video' && c.assetId && unlocked(s, c));
  if (how === 'inout') {
    const a = s.inPoint, b = s.outPoint; if (a == null || b == null || b <= a) return [];
    return vids.filter((c) => c.start < b && clipEnd(c) > a).sort((x, y) => x.start - y.start).map((c) => ({ clip: c, from: Math.max(a, c.start), to: Math.min(b, clipEnd(c)) }));
  }
  const list = how === 'all' ? vids : vids.filter((c) => (s.selection || []).includes(c.id));
  return list.sort((x, y) => x.start - y.start).map((c) => ({ clip: c, from: c.start, to: clipEnd(c) }));
}
/** Sound files in the project that could hold the recording; the selected audio clips' files come first. */
function soundFiles(E) {
  const s = E.seq, used = new Set(s.clips.map((c) => c.assetId));
  const picked = new Set(E.selected().filter((c) => c.type === 'audio' && !c.fromVideo && !c.sync).map((c) => c.assetId));
  const list = E.ctx.project.assets.list().filter((a) => isSound(a) && !a.internal);
  return list.map((a) => ({ asset: a, picked: picked.size ? picked.has(a.id) : !used.has(a.id) }));
}

/* ---------- Where the sound goes ---------- */
/** rec time = cam file time * (1 + drift) + off0, with nudge (timeline seconds, + = sound later). The audio clip
 * that plays the recording under timeline time from..to of video clip v, or null when they do not overlap. */
export function placement(v, model, recSeconds, from = v.start, to = clipEnd(v)) {
  const sp = (v.speed || 1) * (1 + model.drift), nudge = model.nudge || 0;
  let start = from, dur = to - from, inA = camAt(v, from) * (1 + model.drift) + model.off0 - nudge * sp;
  if (inA < 0) { const cut = -inA / sp; start += cut; dur -= cut; inA = 0; }
  if (recSeconds != null) dur = Math.min(dur, (recSeconds - inA) / sp);
  if (!(dur > 0.05)) return null;
  return { start, dur, in: inA, speed: sp };
}
function audioTrackFor(s, start, dur, avoid) {
  const free = (t) => t.kind === 'audio' && !t.locked && !avoid.has(t.id) && findGap(s, t.id, start, dur) <= start + 1e-6;
  let tr = s.tracks.find((t) => free(t) && !/music/i.test(t.name || '')) || s.tracks.find(free);
  if (!tr) { const n = s.tracks.filter((t) => t.kind === 'audio' && /^dialogue/i.test(t.name || '')).length; tr = { id: 'a' + Math.random().toString(36).slice(2, 9), kind: 'audio', name: n ? 'Dialogue ' + (n + 1) : 'Dialogue' }; s.tracks.push(tr); }
  return tr;
}
const camAt = (v, T) => (v.in || 0) + (T - v.start) * (v.speed || 1);
/** The part of video clip v (timeline from..to) that synced sound clip a was made for, where v is now. */
function sectionOf(v, a) {
  const sp = v.speed || 1, cam = a.sync?.cam || [v.in || 0, (v.in || 0) + v.dur * sp];
  const T = (x) => v.start + (x - (v.in || 0)) / sp;
  const from = Math.max(v.start, T(cam[0])), to = Math.min(clipEnd(v), T(cam[1]));
  return to > from + 0.05 ? { from, to } : { from: v.start, to: clipEnd(v) };
}
/** Puts the sound synced to video clip v back under it after v changed speed (call inside the same edit). */
export function followVideo(s, v) {
  for (const a of s.clips) {
    if (a.type !== 'audio' || a.sync?.clip !== v.id) continue;
    const sec = sectionOf(v, a), p = placement(v, a.sync, a.sync.rec, sec.from, sec.to);
    if (p) Object.assign(a, p);
  }
}
/** The audio clip synced to video clip v (linked to it), if any. */
export function syncedSound(s, v) { return s.clips.find((c) => c.type === 'audio' && c.sync?.clip === v.id && (!v.link || c.link === v.link)) || null; }

/** Puts the matched recordings under their clips in one undoable step. Returns the new audio clips' ids. */
function placeAll(E, items, { mute = true, link = true } = {}) {
  const made = [];
  E.edit('Sync sound', (s) => {
    for (const it of items) {
      const v = s.clips.find((c) => c.id === it.target.clip.id); if (!v) continue;
      const old = syncedSound(s, v); let keepTrack = null;
      if (old) { keepTrack = old.track; s.clips = s.clips.filter((c) => c !== old); }
      const p = placement(v, it.model, it.recSeconds, it.target.from, it.target.to); if (!p) { it.outside = true; continue; }
      let tr = keepTrack && findGap(s, keepTrack, p.start, p.dur) <= p.start + 1e-6 ? s.tracks.find((t) => t.id === keepTrack) : null;
      if (!tr) tr = audioTrackFor(s, p.start, p.dur, new Set());
      const recName = (E.ctx.project.assets.get(it.recId)?.name || 'Sound').replace(/\.[^.]+$/, '');
      const lk = link ? v.link || uid('lnk') : null;
      const a = makeClip('audio', { name: recName, assetId: it.recId, track: tr.id, start: p.start, dur: p.dur, in: p.in, speed: p.speed, volume: 1,
        sync: { clip: v.id, level: it.result.level, score: +it.result.score.toFixed(3), off0: it.model.off0, drift: it.model.drift, nudge: 0, cam: [camAt(v, it.target.from), camAt(v, it.target.to)], rec: it.recSeconds ?? null } });
      if (lk) { v.link = lk; a.link = lk; }
      if (mute) v.muted = true;
      s.clips.push(a); made.push(a.id); it.placed = a.id;
    }
    if (made.length) s.selection = made;
  });
  return made;
}

/* ---------- Matching ---------- */
const RANK = { high: 3, medium: 2, low: 1 };
const better = (a, b) => !b || RANK[a.level] > RANK[b.level] || (RANK[a.level] === RANK[b.level] && a.score > b.score);
const abort = () => Object.assign(new Error('Cancelled'), { name: 'AbortError' });

/** Matches each video section against the sound files. Places nothing. */
export async function matchSound(E, targets, recIds, { onStep = () => { }, signal } = {}) {
  const project = E.ctx.project, recs = [];
  for (const [i, id] of recIds.entries()) {
    if (signal?.aborted) throw abort();
    const name = project.assets.get(id)?.name || 'sound file';
    onStep(`Reading ${name}…`, (i / recIds.length) * 0.45);
    let info = recCache.get(id);
    if (!info || !(await call({ type: 'has', key: 'rec:' + id })).has) {
      info = await readSound(project, id, 'rec:' + id, 0, null, (p) => onStep(null, ((i + p) / recIds.length) * 0.45));
      if (info.ok && info.hasAudio) recCache.set(id, info);
    }
    recs.push({ id, info });
  }
  const usable = recs.filter((r) => r.info.ok && r.info.hasAudio && r.info.peak > 1e-4);
  const out = [];
  for (const [j, t] of targets.entries()) {
    if (signal?.aborted) throw abort();
    const v = t.clip, sp = v.speed || 1, item = { target: t };
    out.push(item);
    onStep(`Matching ${nameOf(E, v)} (${j + 1} of ${targets.length})…`, 0.45 + (j / targets.length) * 0.55);
    if (!usable.length) { item.problem = recs.length ? 'no-recording-sound' : 'no-files'; continue; }
    // the section on the timeline, plus up to 30 seconds of the file on each side: claps and slates are often trimmed off
    const a = (v.in || 0) + (t.from - v.start) * sp, b = (v.in || 0) + (t.to - v.start) * sp;
    const t0 = Math.max(0, a - 30), key = 'cam:' + v.id + ':' + j;
    const info = await readSound(project, v.assetId, key, t0, b + 30);
    if (!info.ok) { item.problem = info.reason === 'cancelled' ? 'cancelled' : 'unreadable'; continue; }
    if (!info.hasAudio) { item.problem = 'no-camera-sound'; continue; }
    if (!(info.peak > 1e-4)) { item.problem = 'silent-camera'; await call({ type: 'drop', keys: [key] }); continue; }
    let cands = usable;
    if (cands.length > 2) { // a quick look first, then a full match against the two likeliest files
      const q = await call({ type: 'quick', cam: key, recs: cands.map((r) => 'rec:' + r.id) });
      const order = (q.scores || []).sort((x, y) => y.score - x.score).map((x) => x.key.slice(4));
      cands = order.slice(0, 2).map((id) => usable.find((r) => r.id === id)).filter(Boolean);
    }
    for (const r of cands) {
      if (signal?.aborted) throw abort();
      let res = await call({ type: 'pair', cam: key, rec: 'rec:' + r.id });
      if (res.missing?.length) { // the worker let go of it to make room: read it again
        if (res.missing.includes(key)) await readSound(project, v.assetId, key, t0, b + 30);
        if (res.missing.includes('rec:' + r.id)) await readSound(project, r.id, 'rec:' + r.id);
        res = await call({ type: 'pair', cam: key, rec: 'rec:' + r.id });
      }
      const m = res.result; if (!m) continue;
      if (better(m, item.result)) {
        item.result = m; item.recId = r.id; item.recSeconds = r.info.seconds;
        item.model = { off0: m.offset - t0 * (1 + m.drift), drift: m.drift, nudge: 0 }; // in the camera file's own seconds
      }
    }
    await call({ type: 'drop', keys: [key] });
    if (!item.result) item.problem = 'no-match';
  }
  return out;
}

const PROBLEMS = {
  'no-files': 'No sound file was chosen.',
  'no-recording-sound': 'The chosen sound files are silent or could not be read.',
  'no-camera-sound': 'This clip has no sound of its own to match (the camera did not record any).',
  'silent-camera': 'This clip’s own sound is silent, so there is nothing to match.',
  unreadable: 'The sound in this clip could not be read.',
  'no-match': 'No matching sound was found in the chosen files.',
  outside: 'The match lies outside the part of the clip on the timeline.',
  cancelled: 'Cancelled.',
};
const LEVEL = { high: ['Sure', 'ok'], medium: ['Probably right', 'accent'], low: ['Not sure', 'warn'] };

/* ---------- The dialog ---------- */
/** Sync sound: pick the video (selection, In to Out, or every clip) and the sound file(s), then match and place. */
export function openSyncDialog(E) {
  const s = E.seq;
  const counts = { selection: syncTargets(E, 'selection').length, inout: syncTargets(E, 'inout').length, all: syncTargets(E, 'all').length };
  if (!counts.all) { toast('Add a video clip with its own sound to the timeline first.', { kind: 'warn' }); return null; }
  let how = counts.selection ? 'selection' : counts.inout ? 'inout' : 'all';
  const files = soundFiles(E); const chosen = new Set(files.filter((f) => f.picked).map((f) => f.asset.id));
  let mute = true, link = true, m = null;

  const choice = h('div.ed-sync-choice');
  const opt = (value, label, n) => {
    const r = h('input', { type: 'radio', name: 'ed-sync-how', checked: how === value, disabled: !n, onchange: () => { how = value; } });
    return h('label', { class: n ? '' : 'off' }, r, h('span.grow', label), h('span.small.muted', n ? `${n} clip${n > 1 ? 's' : ''}` : 'none'));
  };
  choice.append(opt('selection', 'The selected video clips', counts.selection), opt('inout', 'The part between In and Out', counts.inout), opt('all', 'Every video clip on the timeline', counts.all));

  const list = h('div.ed-sync-list');
  const renderFiles = () => {
    clear(list);
    const all = E.ctx.project.assets.list().filter((a) => isSound(a) && !a.internal);
    if (!all.length) list.append(h('div.small.muted.pad', 'No sound files in this project yet. Import the recorder’s files (WAV, MP3, M4A and others).'));
    for (const a of all) {
      const cb = h('input', { type: 'checkbox', checked: chosen.has(a.id), onchange: () => { cb.checked ? chosen.add(a.id) : chosen.delete(a.id); } });
      list.append(h('label.ed-sync-file', cb, icon('file-audio', 15), h('span.grow', { title: a.name }, a.name)));
    }
  };
  renderFiles();
  const importBtn = button({ label: 'Import sound files…', icon: 'upload', size: 'sm', onClick: async () => {
    const picked = await platform.openFiles({ accept: 'audio/*,.wav,.bwf,.aif,.aiff,.mp3,.m4a,.flac,.ogg,.opus', multiple: true });
    for (const f of picked) { const a = await E.ctx.project.assets.add(f); chosen.add(a.id); }
    if (picked.length) renderFiles();
  } });

  m = modal({
    title: 'Sync sound', icon: 'audio-waveform', width: 520, cls: 'ed-sync-dialog',
    body: h('div.stack',
      h('div.small.muted', 'Lines up sound from a separate recorder with the camera’s own sound, then puts it under each clip. It runs on this device. Check the result by ear; a nudge of a frame or less may still be needed.'),
      h('div.strong', 'Video'), choice,
      h('div.row', h('div.strong.grow', 'Sound'), importBtn), list,
      toggle({ label: 'Mute the camera’s own sound (turn it back on any time to compare)', value: mute, onChange: (v) => { mute = v; } }),
      toggle({ label: 'Link each new sound clip to its video clip, so they move together', value: link, onChange: (v) => { link = v; } })),
    actions: [{ label: 'Cancel' }, { label: 'Sync', primary: true, icon: 'audio-waveform', onClick: () => {
      const targets = syncTargets(E, how);
      if (!targets.length) { toast('Choose which video to sync.', { kind: 'warn' }); return false; }
      if (!chosen.size) { toast('Tick at least one sound file, or import one.', { kind: 'warn' }); return false; }
      setTimeout(() => runAndPlace(E, targets, [...chosen], { mute, link }), 0);
    } }],
  });
  return m;
}

/** Matches, places what is sure enough, and shows what happened to each clip. */
export async function runAndPlace(E, targets, recIds, opts = {}) {
  const pr = progress({ title: 'Syncing sound…' }); let items;
  try { items = await matchSound(E, targets, recIds, { onStep: (text, p) => pr.set(p, text), signal: pr.signal }); }
  catch (e) { pr.close(); if (e.name !== 'AbortError') toast('Sound sync failed: ' + (e.message || e), { kind: 'error' }); return null; }
  pr.close();
  const sure = items.filter((it) => it.result && it.result.level !== 'low');
  const made = placeAll(E, sure, opts);
  E.refresh?.();
  if (opts.quiet) return { items, made };
  showResults(E, items, opts);
  return { items, made };
}

function showResults(E, items, opts) {
  const rows = h('div.stack');
  const draw = () => {
    clear(rows);
    for (const it of items) {
      const v = it.target.clip, r = it.result; const row = h('div.ed-sync-row');
      row.append(h('div.strong', nameOf(E, v)));
      if (it.placed) {
        const [txt, kind] = LEVEL[r.level]; row.append(badge(txt, kind));
        const rec = E.ctx.project.assets.get(it.recId)?.name || 'sound file';
        const drift = Math.abs(r.drift) * 1e6 >= 5 ? ` The two clocks run ${Math.round(Math.abs(r.drift) * 1e6)} parts per million apart; that is corrected.` : '';
        row.append(h('div.small.muted', `Lined up with ${rec}.${drift}${r.level === 'medium' ? ' Give it a listen.' : ''}`));
      } else if (r && it.outside) { row.append(badge('Not placed', 'warn')); row.append(h('div.small.muted', PROBLEMS.outside)); }
      else if (r) {
        row.append(badge(LEVEL[r.level][0], 'warn'));
        row.append(h('div.small.muted', 'The match is weak, so it was not placed. Place it anyway and check it by ear, or choose another sound file.'),
          h('div', button({ label: 'Place it anyway', size: 'sm', onClick: () => { placeAll(E, [it], opts); E.refresh?.(); draw(); } })));
      } else { row.append(badge('No match', 'danger')); row.append(h('div.small.muted', PROBLEMS[it.problem] || PROBLEMS['no-match'])); }
      rows.append(row);
    }
  };
  draw();
  const placed = () => items.filter((it) => it.placed).length;
  modal({ title: 'Sound synced', icon: 'audio-waveform', width: 520, body: h('div.stack',
    h('div.small.muted', placed() ? 'Play it back and listen. To fine-tune, select a synced sound clip: its panel has nudges of a frame or a quarter frame, and a switch to hear the camera’s own sound alongside it (an echo means it is still a little off).' : 'Nothing was placed.'),
    rows),
  actions: [{ label: 'Done', primary: true }] });
}

/* ---------- Fine-tuning (the inspector) ---------- */
/** Moves a synced sound clip by `delta` seconds on the timeline (+ = later), keeping it under its video clip. */
export function nudgeSync(E, a, delta) {
  const v = E.seq.clips.find((c) => c.id === a.sync?.clip);
  E.edit('Nudge sound', () => {
    const sync = a.sync; sync.nudge = Math.round(((sync.nudge || 0) + delta) * 1e6) / 1e6;
    if (!v) { a.in = Math.max(0, (a.in || 0) - delta * (a.speed || 1)); return; }
    const sec = sectionOf(v, a), p = placement(v, sync, sync.rec, sec.from, sec.to);
    if (p) Object.assign(a, p);
  }, { merge: true });
}

/* ---------- Listening to both at once ---------- */
let listen = null; // { ctx, src }
export function stopListening() { try { listen?.src.stop(); } catch { } listen = null; }
/** Plays a few seconds of the camera's own sound and the synced sound mixed at the same loudness, sample-exact (the
 * same mixing as the export). In sync it sounds like one voice; a little off, it sounds hollow or doubled. */
export async function listenBoth(E, a, seconds = 6) {
  const s = E.seq, v = s.clips.find((c) => c.id === a.sync?.clip); if (!v) return false;
  stopListening(); E.engine.pause?.();
  const lo = Math.max(v.start, a.start), hi = Math.min(clipEnd(v), clipEnd(a)), t = E.engine.time;
  const from = t >= lo && t < hi - 1 ? t : lo, to = Math.min(hi, from + seconds);
  if (to - from < 0.3) { toast('The sound and the video do not overlap here.', { kind: 'warn' }); return false; }
  const { Mixer } = await import('./audio-mix.js');
  const sr = 48000, n = Math.round((to - from) * sr);
  const render = async (c) => {
    const tr = { ...(s.tracks.find((x) => x.id === c.track) || { id: c.track, kind: 'audio' }), muted: false, solo: false, hidden: false, volume: 1, pan: 0 };
    const mini = { ...s, tracks: [tr], clips: [{ ...c, muted: false, volume: 1, keyframes: {}, fadeIn: 0, fadeOut: 0 }], master: { volume: 1, limiter: false } };
    const mx = new Mixer(E.ctx.project, mini, { from, to, sampleRate: sr, seconds: 2 }); const out = new Float32Array(n); let k = 0;
    for await (const [l, r] of mx.chunks()) { for (let i = 0; i < l.length && k < n; i++, k++) out[k] = 0.5 * (l[i] + r[i]); }
    let e = 0; for (let i = 0; i < n; i += 3) e += out[i] * out[i];
    return { out, rms: Math.sqrt(e / Math.max(1, n / 3)) };
  };
  const [cam, rec] = await Promise.all([render(v), render(a)]);
  if (!(cam.rms > 1e-5) || !(rec.rms > 1e-5)) { toast('One of the two is silent here.', { kind: 'warn' }); return false; }
  const gc = 0.12 / cam.rms, gr = 0.12 / rec.rms, mix = new Float32Array(n); let peak = 0;
  for (let i = 0; i < n; i++) { const x = cam.out[i] * gc + rec.out[i] * gr; mix[i] = x; const ax = Math.abs(x); if (ax > peak) peak = ax; }
  const g = peak > 0.95 ? 0.95 / peak : 1; if (g !== 1) for (let i = 0; i < n; i++) mix[i] *= g;
  const ctx = new AudioContext(); const buf = ctx.createBuffer(1, n, sr); buf.copyToChannel(mix, 0);
  const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination);
  src.onended = () => { ctx.close().catch(() => { }); if (listen?.src === src) listen = null; };
  listen = { ctx, src }; src.start(); E.engine.seek?.(from);
  return { from, to };
}

/** The Sound sync panel for a synced sound clip (or a video clip with one). */
export function syncSection(E, c) {
  const s = E.seq;
  const a = c.type === 'audio' && c.sync ? c : c.type === 'video' ? syncedSound(s, c) : null; if (!a) return null;
  const v = s.clips.find((x) => x.id === a.sync.clip);
  const fps = s.fps || 30, fr = 1 / fps; const nudge = a.sync.nudge || 0;
  const [txt, kind] = LEVEL[a.sync.level] || ['Synced', 'ok'];
  const ms = Math.round(nudge * 1000);
  const body = h('div.stack',
    h('div.ed-sync-head', badge(txt, kind), h('span.small.muted', v ? `With ${nameOf(E, v)}` : 'Its video clip was removed')),
    h('div.small.muted', 'Nudge the sound if the lips and the sound are a little apart. Earlier moves the sound to the left.'),
    h('div.ed-sync-nudge',
      button({ label: '−1 fr', size: 'sm', title: 'Sound one frame earlier', onClick: () => nudgeSync(E, a, -fr) }),
      button({ label: '−¼', size: 'sm', title: 'Sound a quarter frame earlier', onClick: () => nudgeSync(E, a, -fr / 4) }),
      button({ label: '+¼', size: 'sm', title: 'Sound a quarter frame later', onClick: () => nudgeSync(E, a, fr / 4) }),
      button({ label: '+1 fr', size: 'sm', title: 'Sound one frame later', onClick: () => nudgeSync(E, a, fr) })),
    h('div.row', h('span.small.grow', ms ? `Nudged ${Math.abs(ms)} ms ${ms > 0 ? 'later' : 'earlier'} (${(Math.abs(nudge) * fps).toFixed(2)} frames)` : 'Not nudged: the sound is where the match put it'),
      ms ? button({ label: 'Reset', size: 'sm', variant: 'ghost', onClick: () => nudgeSync(E, a, -nudge) }) : null),
    v ? h('div.row', button({ label: 'Listen to both', icon: 'headphones', size: 'sm', title: 'Plays 6 seconds of the camera’s own sound and this sound together, at the same loudness. In sync they sound like one; off, they sound hollow or doubled.', onClick: () => listenBoth(E, a) }),
      button({ label: 'Stop', size: 'sm', variant: 'ghost', onClick: stopListening })) : null,
    v ? toggle({ label: 'Play the camera’s own sound too', value: !v.muted, onChange: (on) => E.edit(on ? 'Camera sound on' : 'Camera sound off', () => { v.muted = !on; }) }) : null,
    h('div.row',
      v ? button({ label: 'Sync again', icon: 'refresh-cw', size: 'sm', title: 'Match this clip with the same sound file again', onClick: () => runAndPlace(E, [{ clip: v, ...sectionOf(v, a) }], [a.assetId], { mute: v.muted, link: !!a.link }) }) : null,
      a.link ? button({ label: 'Unlink', icon: 'link-2', size: 'sm', variant: 'ghost', title: 'Let the sound and the video move separately', onClick: () => E.edit('Unlink clips', () => { for (const x of linkGroup(s, a)) delete x.link; }) }) : null));
  return section('Sound sync', body, { cls: 'ed-sync-sec' });
}

/* ---------- For the AI assistant ---------- */
export function syncAiTool(E) {
  return {
    name: 'sync_sound', title: 'Sync sound from a separate recorder',
    description: 'Line up sound recorded on a separate recorder with video clips by matching it to the camera’s own sound, and put it under them (camera sound muted, clips linked). video: "selection" (default), "inout" (between In and Out) or "all". files: names of sound files in the project to use (default: the selected audio clips’ files, else the sound files not yet on the timeline). Weak matches are not placed.',
    parameters: { type: 'object', properties: { video: { type: 'string', enum: ['selection', 'inout', 'all'] }, files: { type: 'array', items: { type: 'string' } } } },
    run: async (args = {}) => {
      let how = args.video || 'selection'; let targets = syncTargets(E, how);
      if (!targets.length && !args.video) { how = 'all'; targets = syncTargets(E, how); }
      if (!targets.length) return { error: 'No video clips to sync. Select video clips, set In and Out, or use video: "all".' };
      const assets = E.ctx.project.assets.list().filter((a) => isSound(a) && !a.internal);
      let ids = args.files?.length ? assets.filter((a) => args.files.some((n) => a.name.toLowerCase().includes(String(n).toLowerCase()))).map((a) => a.id) : soundFiles(E).filter((f) => f.picked).map((f) => f.asset.id);
      if (!ids.length) return { error: 'No sound files to use. Import the recorder’s files first.', sound_files: assets.map((a) => a.name) };
      const r = await runAndPlace(E, targets, ids, { mute: true, link: true, quiet: true }); if (!r) return { error: 'Cancelled' };
      return { clips: r.items.map((it) => ({ clip: it.target.clip.id, placed: !!it.placed, confidence: it.result?.level || null, file: E.ctx.project.assets.get(it.recId)?.name || null, problem: it.placed ? undefined : it.outside ? 'outside' : it.result ? 'weak match (not placed)' : it.problem })), tip: 'Ask the user to listen back; synced sound clips have nudge buttons in the inspector.' };
    },
  };
}
