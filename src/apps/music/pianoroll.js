// Piano roll for Enterprise Music: draw, move and stretch notes, build chords from the song's key, play with
// the computer keyboard or a MIDI keyboard, and record what you play.
import { h, clear, clamp, mod, isTyping, injectCSS, drag } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, showMenu, ask } from '../../core/ui.js';
import { INSTRUMENTS, INSTRUMENT_GROUPS, instrumentById, homeNote } from './instruments.js';
import { midiName, isBlack, inScale, snapToScale, keyName, diatonicChords, PROGRESSIONS, progressionChords, voiceChord, pc } from './theory.js';

const CSS = `
.proll { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; }
.proll-head { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); flex: none; }
.proll-tools { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; flex: 1; min-width: 0; }
.proll-head .select { width: auto; height: 28px; font-size: 12.5px; }
.proll-title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; max-width: 200px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: text; }
.proll-hint { font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; text-align: right; }
.proll-body { flex: 1; min-height: 0; position: relative; }
.proll-canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; -webkit-user-select: none; user-select: none; }
.proll .btn.rec-on { background: #e5484d; color: #fff; border-color: transparent; }
.proll-oct { font: 600 11.5px var(--mono); color: var(--text-2); padding: 0 4px; white-space: nowrap; }
.proll-touch { display: none !important; }
.is-touch .proll-hint { display: none; }
.is-touch .proll-touch { display: inline-flex !important; }
.is-touch .proll-keys { display: none !important; }
/* Phones and phones on their side: one row of tools that scrolls sideways; close stays in reach. */
@media (max-width: 760px), (max-height: 500px) {
  .proll-head { padding: 4px 6px; gap: 4px; }
  .proll-tools { flex-wrap: nowrap; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
  .proll-tools::-webkit-scrollbar { display: none; }
  .proll-tools > * { flex-shrink: 0; }
  .proll-hint { display: none; }
  .proll-title { max-width: 130px; }
  /* What a phone needs most comes first: record and play, then chords and note tools, then the settings. */
  .proll-tools > * { order: 5; } .proll-tools > .proll-title { order: 0; } .proll-tools > .proll-o1 { order: 1; } .proll-tools > .proll-o3 { order: 3; }
}
`;
const KEYMAP = { a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, ';': 16, "'": 17 };
const LOW = 21, HIGH = 108, KW = 64, RH = 22, VH = 46;
const GRIDS = [{ v: 1, label: 'Grid 1/4' }, { v: 0.5, label: 'Grid 1/8' }, { v: 0.25, label: 'Grid 1/16' }, { v: 1 / 3, label: 'Grid 1/8 triplets' }, { v: 0.125, label: 'Grid 1/32' }, { v: 0, label: 'Grid off' }];
export const RHYTHMS = [{ id: 'block', name: 'Whole bar' }, { id: 'half', name: 'Two per bar' }, { id: 'pulse', name: 'Eighth-note pulse' }, { id: 'arp', name: 'Arpeggio up' }, { id: 'arpud', name: 'Arpeggio up and down' }, { id: 'strum', name: 'Guitar strum' }];

/** Notes ({p, t, d, v}) for one chord voicing over `beats`, in a rhythm. */
export function chordPattern(notes, t0, beats, rhythm = 'block') {
  const out = []; const add = (p, t, d, v) => out.push({ p, t: Math.round((t0 + t) * 1000) / 1000, d, v });
  const up = [...notes].sort((a, b) => a - b);
  if (rhythm === 'half') for (let b = 0; b < beats; b += 2) for (const p of up) add(p, b, Math.min(2, beats - b) * 0.96, b % 4 ? 0.62 : 0.72);
  else if (rhythm === 'pulse') for (let b = 0; b < beats; b += 0.5) for (const p of up) add(p, b, 0.42, b % 1 ? 0.55 : 0.7);
  else if (rhythm === 'arp' || rhythm === 'arpud') {
    const seq = [...up, up[0] + 12]; const pat = rhythm === 'arp' ? seq : [...seq, ...seq.slice(1, -1).reverse()];
    for (let i = 0, b = 0; b < beats - 1e-6; i++, b += 0.5) add(pat[i % pat.length], b, 0.48, i % 2 ? 0.58 : 0.7);
  } else if (rhythm === 'strum') {
    for (let b = 0; b < beats; b += 2) { const down = (b / 2) % 2 === 0; const order = down ? up : [...up].reverse(); order.forEach((p, i) => add(p, b + i * 0.035, Math.min(2, beats - b) * 0.95 - i * 0.035, down ? 0.75 - i * 0.03 : 0.55)); }
  } else for (const p of up) add(p, 0, beats * 0.98, 0.72);
  return out;
}

export function createPianoRoll(api) {
  injectCSS('music-roll', CSS);
  // Fingers need taller rows than a mouse does.
  const coarse = matchMedia('(pointer: coarse)');
  const st = { rowH: coarse.matches ? 20 : 13, beatW: 44, sx: 0, sy: 0, grid: 0.25, len: 1, cursor: 0, rhythm: 'block', sevenths: false, typing: true, base: 60, lock: false, recording: false, selectMode: false };
  let clipId = null, band = null, dpr = 1, cw = 0, ch = 0, playBeat = null, clipboard = [];
  const sel = new Set(), held = new Map();
  const S = () => api.session();
  const clip = () => S()?.clips.find((c) => c.id === clipId) || null;
  const trackOf = (c) => S()?.tracks.find((t) => t.id === c?.track) || null;

  const cv = h('canvas.proll-canvas'); const body = h('div.proll-body', cv); const head = h('div.proll-head');
  const root = h('div.proll', { tabindex: 0 }, head, body);
  new ResizeObserver(() => draw()).observe(body);

  /* ---------- Geometry ---------- */
  const toX = (b) => KW + b * st.beatW - st.sx, toY = (m) => RH + (HIGH - m) * st.rowH - st.sy;
  const fromX = (x) => (x - KW + st.sx) / st.beatW, fromY = (y) => HIGH - Math.floor((y - RH + st.sy) / st.rowH);
  const snapB = (b) => (st.grid ? Math.round(b / st.grid) * st.grid : b), floorB = (b) => (st.grid ? Math.floor(b / st.grid + 1e-6) * st.grid : b);
  const local = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const notes = () => clip()?.notes || [];
  const pruneSel = () => { const all = new Set(notes()); for (const n of [...sel]) if (!all.has(n)) sel.delete(n); };
  const targets = () => (sel.size ? [...sel] : notes());

  /** The note under a point. tol (pixels) also finds a note a fingertip almost covered. */
  function noteAt(x, y, tol = 0) {
    const ns = notes();
    const hit = (yy, tx) => { const b = fromX(x), m = fromY(yy); for (let i = ns.length - 1; i >= 0; i--) { const n = ns[i]; if (n.p === m && b >= n.t - tx / st.beatW && b <= n.t + n.d + (4 + tx) / st.beatW) return n; } return null; };
    return hit(y, 0) || (tol ? hit(y, tol) || hit(y - tol, tol) || hit(y + tol, tol) : null);
  }
  /** Where dragging stretches a note instead of moving it: its last few pixels, more of it for a finger. */
  const stretchZone = (n, touch) => { const w = n.d * st.beatW; if (w <= (touch ? 24 : 10)) return Infinity; return toX(n.t + n.d) - (touch ? clamp(w * 0.34, 8, 22) : 7); };
  const edit = (label, fn) => { api.checkpoint(label); fn(); pruneSel(); api.changed(); draw(); };
  const ensureLength = (beats) => { const c = clip(); if (!c || beats <= c.beats) return; const nb = Math.ceil(beats / 4) * 4; api.setLength(c, nb); };

  /* ---------- Header ---------- */
  function renderHead() {
    const c = clip(), t = trackOf(c); clear(head); if (!c || !t) return;
    const inst = instrumentById(t.instrument);
    const title = h('div.proll-title', { title: 'Double-click to rename', ondblclick: async () => { const n = await ask({ title: 'Rename clip', value: c.name }); if (n?.trim()) { api.checkpoint('Rename clip'); c.name = n.trim(); api.changed(); renderHead(); } } }, icon(inst.icon, 15), h('span', c.name || 'Melody'));
    const instSel = select({ title: 'Instrument for this track', value: inst.id, options: INSTRUMENT_GROUPS.map((g) => ({ group: g, options: INSTRUMENTS.filter((i) => i.group === g).map((i) => ({ value: i.id, label: i.name })) })), onChange: (v) => { api.setInstrument(t, v); renderHead(); root.focus({ preventScroll: true }); } });
    const lenSel = select({ title: 'How long this clip’s pattern is (it repeats if you stretch the clip)', value: String(c.beats / 4), options: [1, 2, 4, 8, 16, 32].map((b) => ({ value: String(b), label: `${b} bar${b > 1 ? 's' : ''}` })), onChange: (v) => { api.checkpoint('Clip length'); api.setLength(c, +v * 4, true); api.changed(); draw(); root.focus({ preventScroll: true }); } });
    const gridSel = select({ title: 'Notes snap to this grid', value: String(st.grid), options: GRIDS.map((g) => ({ value: String(g.v), label: g.label })), onChange: (v) => { st.grid = +v; draw(); root.focus({ preventScroll: true }); } });
    const recBtn = button({ icon: 'circle-dot', label: st.recording ? 'Stop recording' : 'Record notes', size: 'sm', cls: st.recording ? 'rec-on' : '', title: 'Record what you play on the computer keys or a MIDI keyboard (R)', onClick: () => toggleRecord() });
    const keysBtn = button({ icon: 'keyboard-music', size: 'sm', cls: 'proll-keys', variant: st.typing ? 'subtle' : 'ghost', active: st.typing, title: 'Play with your computer keys: A S D F G H J K are white keys, W E T Y U O P are black keys, Z and X change octave', onClick: () => { st.typing = !st.typing; renderHead(); root.focus({ preventScroll: true }); } });
    // On a touch screen one finger scrolls; this turns a drag on empty space into a selection box instead.
    const selBtn = button({ icon: 'square-dashed-mouse-pointer', label: 'Select', size: 'sm', cls: 'proll-touch proll-o3', variant: st.selectMode ? 'subtle' : 'ghost', active: st.selectMode, title: 'Drag across notes to select them (tap it again to go back to adding notes)', onClick: () => { st.selectMode = !st.selectMode; renderHead(); } });
    recBtn.classList.add('proll-o1');
    const tools = h('div.proll-tools', title, instSel, lenSel, gridSel,
      button({ icon: 'piano', label: 'Chords', size: 'sm', iconRight: 'chevron-down', cls: 'proll-o3', title: 'Add chords from the song’s key', onClick: (e) => dropdown(e.currentTarget, chordMenu(), { minWidth: 270 }) }),
      button({ icon: 'wand-sparkles', label: 'Notes', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', cls: 'proll-o3', onClick: (e) => dropdown(e.currentTarget, notesMenu(), { minWidth: 260 }) }),
      selBtn, keysBtn, h('span.proll-oct.proll-keys', { title: 'Octave played by the computer keys (Z and X change it)' }, midiName(st.base)),
      recBtn, button({ icon: api.isPlaying() ? 'square' : 'play', size: 'sm', variant: 'ghost', cls: 'proll-o1', title: 'Play this clip (Space plays the whole song)', onClick: () => { if (api.isPlaying()) api.stopPlay(); else api.playClip(c); setTimeout(renderHead, 50); } }),
      h('div.proll-hint', coarse.matches ? 'Tap to add a note · drag a note to move it · drag its end to stretch · swipe to scroll · pinch to zoom · hold for more'
        : 'Click to add a note · drag to move · drag its end to stretch · double-click to delete · Shift-drag to select'));
    head.append(tools);
    if (api.toggleSize) head.append(iconBtn(api.isBig?.() ? 'minimize-2' : 'maximize-2', api.isBig?.() ? 'Make the piano roll smaller' : 'Make the piano roll fill the screen', () => { api.toggleSize(); renderHead(); }, { size: 'sm' }));
    head.append(iconBtn('x', 'Close the piano roll', () => close(), { size: 'sm' }));
  }

  /* ---------- Chords ---------- */
  function insertChords(chords, at = st.cursor) {
    const c = clip(); if (!c) return; const t0 = Math.max(0, floorB(at)); let prev = null;
    edit(chords.length > 1 ? 'Add chord progression' : 'Add chord', () => {
      let t = t0; for (const chd of chords) { const v = voiceChord(chd.root, chd.type, prev); prev = v; const ns = chordPattern(v, t, 4, st.rhythm); c.notes.push(...ns); t += 4; }
      st.cursor = t; ensureLength(t);
    });
  }
  function chordMenu() {
    const k = api.key(); const dia = diatonicChords(k, st.sevenths);
    return [{ header: `Chords in ${keyName(k)}: click them in order` },
      ...dia.map((d) => ({ label: d.name, hint: d.roman, onClick: () => insertChords([d]) })), '-',
      { label: 'Chord progressions', icon: 'list', subWidth: 300, submenu: PROGRESSIONS.map((p) => ({ label: p.name, hint: p.hint, onClick: () => insertChords(progressionChords(p.id, k)) })) },
      { label: 'Rhythm for new chords', icon: 'drum', submenu: RHYTHMS.map((r) => ({ label: r.name, checked: st.rhythm === r.id, onClick: () => { st.rhythm = r.id; } })) },
      { label: 'Use 7th chords (jazzier)', checked: st.sevenths, onClick: () => { st.sevenths = !st.sevenths; } }, '-',
      { label: 'Add a bass line that follows these chords', icon: 'guitar', disabled: !notes().length, onClick: () => api.addBass(clip()) },
      { label: 'Change the song key…', icon: 'music', onClick: () => api.editKey(head) }];
  }

  /* ---------- Note tools ---------- */
  function notesMenu() {
    const any = notes().length > 0; const scope = sel.size ? 'selected notes' : 'all notes';
    return [{ header: `These work on the ${scope}` },
      { label: 'Fix timing (snap to the grid)', icon: 'grid-3x3', shortcut: 'Q', disabled: !any, onClick: quantize },
      { label: 'Fix wrong notes (move into the key)', icon: 'wand-sparkles', disabled: !any, onClick: () => edit('Fix wrong notes', () => { const k = api.key(); for (const n of targets()) n.p = snapToScale(n.p, k); }) },
      { label: 'Transpose', icon: 'arrow-up-down', disabled: !any, submenu: [[1, 'Up a half step'], [-1, 'Down a half step'], [12, 'Up an octave'], [-12, 'Down an octave']].map(([d, l]) => ({ label: l, onClick: () => transpose(d) })) },
      { label: 'Twice as fast', icon: 'gauge', disabled: !any, onClick: () => scaleTime(0.5) }, { label: 'Twice as slow', icon: 'gauge', disabled: !any, onClick: () => scaleTime(2) },
      { label: 'Humanize (natural timing and touch)', icon: 'hand', disabled: !any, onClick: () => edit('Humanize', () => { for (const n of targets()) { n.t = Math.max(0, n.t + (Math.random() - 0.5) * 0.04); n.v = clamp(n.v + (Math.random() - 0.5) * 0.18, 0.2, 1); } }) },
      { label: 'Join notes (legato)', icon: 'spline', disabled: !any, onClick: legato }, '-',
      { label: 'Keep new notes in the key', checked: st.lock, onClick: () => { st.lock = !st.lock; } },
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => { for (const n of notes()) sel.add(n); draw(); } },
      { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !any, onClick: invertSel },
      { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', disabled: !sel.size, onClick: deleteSel }];
  }
  const quantize = () => { if (!st.grid) return; edit('Fix timing', () => { for (const n of targets()) { const e = snapB(n.t + n.d); n.t = snapB(n.t); n.d = Math.max(st.grid, e - n.t); } }); };
  const transpose = (d) => edit('Transpose', () => { for (const n of targets()) n.p = clamp(n.p + d, LOW, HIGH); });
  const scaleTime = (k) => edit(k < 1 ? 'Twice as fast' : 'Twice as slow', () => { const ns = targets(); const t0 = Math.min(...ns.map((n) => n.t)); for (const n of ns) { n.t = t0 + (n.t - t0) * k; n.d *= k; } ensureLength(Math.max(...ns.map((n) => n.t + n.d))); });
  const legato = () => edit('Join notes', () => { const ns = [...targets()].sort((a, b) => a.t - b.t); for (const n of ns) { const next = ns.find((o) => o.t > n.t + 1e-6); if (next) n.d = next.t - n.t; } });
  /** Invert selection: every note in the pattern that was not selected. */
  function invertSel() { const all = notes(); const next = all.filter((n) => !sel.has(n)); sel.clear(); for (const n of next) sel.add(n); draw(); renderHead?.(); return next.length; }
  const deleteSel = () => { if (!sel.size) return; const kill = new Set(sel); edit('Delete notes', () => { const c = clip(); c.notes = c.notes.filter((n) => !kill.has(n)); }); sel.clear(); draw(); };
  const copySel = () => { const ns = [...sel]; if (!ns.length) return; const t0 = Math.min(...ns.map((n) => n.t)); clipboard = ns.map((n) => ({ ...n, t: n.t - t0 })); };
  function paste(at = st.cursor) { if (!clipboard.length) return; const c = clip(); const t0 = floorB(at); sel.clear(); edit('Paste notes', () => { for (const n of clipboard) { const m = { ...n, t: t0 + n.t }; c.notes.push(m); sel.add(m); } const end = t0 + Math.max(...clipboard.map((n) => n.t + n.d)); st.cursor = end; ensureLength(end); }); }
  function duplicateSel() { const ns = [...sel]; if (!ns.length) return; const t0 = Math.min(...ns.map((n) => n.t)), t1 = Math.max(...ns.map((n) => n.t + n.d)); const span = Math.ceil((t1 - t0) / (st.grid || 0.25) - 1e-6) * (st.grid || 0.25); const c = clip(); sel.clear(); edit('Duplicate notes', () => { for (const n of ns) { const m = { ...n, t: n.t + span }; c.notes.push(m); sel.add(m); } ensureLength(t1 + span); }); }

  /* ---------- Playing and recording ---------- */
  function noteOn(id, m, vel = 0.8) {
    const c = clip(); const t = trackOf(c); if (!t || held.has(id)) return; m = clamp(m, LOW, HIGH);
    const handle = api.preview(t.id, m, vel); const start = st.recording ? api.beatNow(c) : null;
    held.set(id, { m, handle, start, vel }); draw();
  }
  function noteOff(id) {
    const hd = held.get(id); if (!hd) return; held.delete(id); hd.handle?.stop?.(api.now());
    const c = clip();
    if (hd.start != null && c && st.recording) { const end = api.beatNow(c); if (end != null) { const n = { p: hd.m, t: Math.max(0, hd.start), d: Math.max(0.0625, end - hd.start), v: Math.round(hd.vel * 100) / 100 }; c.notes.push(n); ensureLength(n.t + n.d); api.changed(); } }
    draw();
  }
  function toggleRecord() {
    const c = clip(); if (!c) return;
    if (st.recording) { st.recording = false; api.stopPlay(); for (const id of [...held.keys()]) noteOff(id); renderHead(); return; }
    api.checkpoint('Record notes'); st.recording = true; api.playClip(c, { countIn: true, onStop: () => { if (st.recording) { st.recording = false; renderHead(); } } }); renderHead(); root.focus({ preventScroll: true });
  }

  /* ---------- Pointer ---------- */
  // Mouse and pen: click adds a note, drag moves it (or stretches it from its end), double-click deletes,
  // Shift-drag selects, the wheel scrolls and Ctrl + wheel zooms. Fingers are handled further down.
  let lastType = 'mouse', menuAt = 0;
  const previewNote = (c, p, v, ms) => { const t = trackOf(c); if (!t) return () => { }; const pv = api.preview(t.id, p, v); let done = false; const stop = () => { if (!done) { done = true; pv?.stop?.(api.now()); } }; setTimeout(stop, ms); return stop; };
  /** Adds a note under the pointer, as long as the note added or stretched last. */
  function addNote(x, y) {
    const c = clip(); if (!c) return null;
    let m = fromY(y); if (st.lock) m = snapToScale(m, api.key());
    const t = Math.max(0, floorB(fromX(x))); const nn = { p: clamp(m, LOW, HIGH), t, d: st.len, v: 0.8 };
    api.checkpoint('Add note'); c.notes.push(nn); sel.clear(); sel.add(nn); st.cursor = t + st.len;
    return { n: nn, stop: previewNote(c, nn.p, 0.8, 400) };
  }
  /** Moves a note and the others selected with it (or stretches them when `resize`). */
  function noteDrag(c, n, x, y, resize, copy) {
    const group = [...sel].map((s) => ({ s, t: s.t, p: s.p, d: s.d })), g0 = group.find((o) => o.s === n);
    let moved = false, lastP = n.p; const b0 = fromX(x), m0 = fromY(y);
    return {
      move(px, py) {
        if (!moved) { api.checkpoint(resize ? 'Stretch notes' : 'Move notes'); moved = true; if (copy && !resize) for (const o of group) c.notes.push({ ...o.s }); }
        const db = fromX(px) - b0;
        if (resize) { const end = Math.max(g0.t + (st.grid || 0.0625), snapB(g0.t + g0.d + db)); const dd = end - (g0.t + g0.d); for (const o of group) o.s.d = Math.max(st.grid || 0.0625, o.d + dd); st.len = n.d; }
        else {
          const dt = Math.max(-Math.min(...group.map((o) => o.t)), snapB(g0.t + db) - g0.t), dm = fromY(py) - m0;
          for (const o of group) { o.s.t = o.t + dt; o.s.p = clamp(o.p + dm, LOW, HIGH); if (st.lock) o.s.p = snapToScale(o.s.p, api.key()); }
          if (n.p !== lastP) { lastP = n.p; previewNote(c, n.p, n.v, 180); }
        }
        draw();
      },
      end() { if (moved) { ensureLength(Math.max(...group.map((o) => o.s.t + o.s.d))); api.changed(); } draw(); },
    };
  }
  function startBand(x, y) { band = { x0: x, y0: y, x1: x, y1: y }; draw(); }
  function endBand() {
    if (!band) return;
    const bx0 = fromX(Math.min(band.x0, band.x1)), bx1 = fromX(Math.max(band.x0, band.x1)), m1 = fromY(Math.min(band.y0, band.y1)), m0 = fromY(Math.max(band.y0, band.y1));
    for (const nn of notes()) if (nn.p >= m0 && nn.p <= m1 && nn.t + nn.d >= bx0 && nn.t <= bx1) sel.add(nn);
    band = null; draw();
  }
  cv.addEventListener('pointerdown', (e) => {
    lastType = e.pointerType;
    if (e.pointerType === 'touch') { touchDown(e); return; }
    if (e.button !== 0) return; root.focus({ preventScroll: true });
    const c = clip(); if (!c) return; const { x, y } = local(e);
    if (x < KW && y > RH && y < ch - VH) { // on-screen keyboard
      let m = fromY(y); noteOn('mouse', m, clamp(0.45 + ((x / KW) * 0.55), 0.3, 1));
      cv.setPointerCapture(e.pointerId);
      const mv = (ev) => { const p = local(ev); const m2 = clamp(fromY(p.y), LOW, HIGH); if (m2 !== m) { noteOff('mouse'); m = m2; noteOn('mouse', m); } };
      const up = () => { noteOff('mouse'); cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); };
      cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); return;
    }
    if (y < RH) { st.cursor = Math.max(0, floorB(fromX(x))); api.seekBeat(c, st.cursor); draw(); return; }
    if (y > ch - VH) { velocityDrag(e, x); return; }
    const n = noteAt(x, y);
    if (n) {
      if (e.shiftKey) { sel.has(n) ? sel.delete(n) : sel.add(n); draw(); return; }
      if (!sel.has(n)) { sel.clear(); sel.add(n); }
      previewNote(c, n.p, n.v, 220);
      const d = noteDrag(c, n, x, y, x > stretchZone(n, false), e.altKey); let started = false;
      drag(e, (dx, dy, ev) => { if (!started && Math.abs(dx) < 3 && Math.abs(dy) < 3) return; started = true; const p = local(ev); d.move(p.x, p.y); }, () => d.end());
      return;
    }
    if (e.shiftKey) { startBand(x, y); drag(e, (dx, dy) => { band.x1 = x + dx; band.y1 = y + dy; draw(); }, () => endBand()); return; } // rubber-band selection
    // Draw a new note; dragging sets its length.
    const made = addNote(x, y); if (!made) return; const nn = made.n, t = nn.t;
    drag(e, (dx, dy, ev) => { const p = local(ev); const end = Math.max(t + (st.grid || 0.0625), snapB(fromX(p.x))); if (Math.abs(dx) > 3) { nn.d = end - t; st.len = nn.d; } draw(); }, () => { made.stop(); st.cursor = nn.t + nn.d; ensureLength(nn.t + nn.d); api.changed(); draw(); });
    draw();
  });
  cv.addEventListener('dblclick', (e) => { if (lastType === 'touch') return; const { x, y } = local(e); const n = noteAt(x, y); if (!n) return; sel.delete(n); edit('Delete note', () => { const c = clip(); c.notes = c.notes.filter((o) => o !== n); }); });
  /** The menu for a note (or the selected notes), or for an empty spot. */
  function openMenu(cx, cy, x, y, n) {
    const at = Math.max(0, floorB(fromX(x))); const touch = lastType === 'touch';
    if (n) {
      if (!sel.has(n)) { sel.clear(); sel.add(n); draw(); }
      showMenu(cx, cy, [
        { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: duplicateSel }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: copySel },
        touch && { label: st.selectMode ? 'Stop selecting' : 'Select more notes', icon: 'square-dashed-mouse-pointer', onClick: () => { st.selectMode = !st.selectMode; renderHead(); } },
        { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSel },
        { label: 'Loudness', icon: 'volume-2', submenu: [['Soft', 0.45], ['Medium', 0.7], ['Loud', 0.95]].map(([l, v]) => ({ label: l, onClick: () => edit('Note loudness', () => { for (const s of sel) s.v = v; }) })) },
        { label: 'Transpose', icon: 'arrow-up-down', submenu: [[1, 'Up a half step'], [-1, 'Down a half step'], [12, 'Up an octave'], [-12, 'Down an octave']].map(([d, l]) => ({ label: l, onClick: () => transpose(d) })) },
        '-', { label: sel.size > 1 ? `Delete ${sel.size} notes` : 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: deleteSel }]);
      return;
    }
    const k = api.key();
    showMenu(cx, cy, [{ label: 'Paste here', icon: 'clipboard', disabled: !clipboard.length, onClick: () => paste(at) },
      { label: 'Add a chord here', icon: 'piano', submenu: diatonicChords(k, st.sevenths).map((d) => ({ label: d.name, hint: d.roman, onClick: () => insertChords([d], at) })) },
      touch && { label: st.selectMode ? 'Stop selecting' : 'Select notes (drag a box)', icon: 'square-dashed-mouse-pointer', onClick: () => { st.selectMode = !st.selectMode; renderHead(); } },
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => { for (const nn of notes()) sel.add(nn); draw(); } },
      { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !notes().length, onClick: invertSel },
      touch && sel.size > 0 && { label: `Delete ${sel.size} selected note${sel.size > 1 ? 's' : ''}`, icon: 'trash-2', danger: true, onClick: deleteSel }]);
  }
  cv.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (lastType === 'touch' || performance.now() - menuAt < 1500) return; // a finger's long press opens the menu itself
    const { x, y } = local(e); openMenu(e.clientX, e.clientY, x, y, noteAt(x, y));
  });
  /** Sets the loudness of the notes under the pointer in the loudness lane. */
  function velocityEditor() {
    let started = false; const top = ch - VH + 8, hgt = VH - 12;
    return {
      apply(x, y) { const b = fromX(x); const v = clamp(1 - (y - top) / hgt, 0.05, 1); const pool = sel.size ? [...sel] : notes(); let hit = pool.filter((n) => b >= n.t && b <= n.t + Math.max(n.d, 6 / st.beatW)); if (!hit.length) hit = notes().filter((n) => b >= n.t && b <= n.t + Math.max(n.d, 6 / st.beatW)); if (!hit.length) return; if (!started) { api.checkpoint('Note loudness'); started = true; } for (const n of hit) n.v = Math.round(v * 100) / 100; draw(); },
      end() { if (started) api.changed(); },
    };
  }
  function velocityDrag(e, x0) { const v = velocityEditor(); v.apply(x0, local(e).y); drag(e, (dx, dy, ev) => { const p = local(ev); v.apply(p.x, p.y); }, () => v.end()); }
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const { x } = local(e); const b = fromX(x); st.beatW = clamp(st.beatW * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 8, 260); st.sx = Math.max(0, KW + b * st.beatW - x); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) st.sx = Math.max(0, st.sx + (e.shiftKey ? e.deltaY : e.deltaX));
    else st.sy += e.deltaY;
    draw();
  }, { passive: false });
  cv.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') { touchMove(e); return; }
    if (e.buttons) return; const { x, y } = local(e); let cur = 'default';
    if (x < KW && y > RH) cur = 'pointer'; else if (y < RH) cur = 'col-resize'; else if (y > ch - VH) cur = 'ns-resize';
    else { const n = noteAt(x, y); cur = n ? (x > stretchZone(n, false) ? 'ew-resize' : 'grab') : 'crosshair'; }
    cv.style.cursor = cur;
  });

  /* ---------- Touch ---------- */
  // Tap adds a note; drag a note to move it, or its end to stretch it; tap a note twice to delete it.
  // Swipe empty space to scroll, pinch to zoom (sideways for time, up and down for pitch), hold for a menu.
  // Each finger on the keyboard plays its own key, so chords work. "Select" turns swipes into a selection box.
  const SLOP = 9, HOLD = 450;
  const fingers = new Map(); // pointerId → what that finger is doing
  let pinch = null, fling = 0, lastTap = { n: null, t: 0 };
  cv.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') touchUp(e); });
  cv.addEventListener('pointercancel', (e) => { if (e.pointerType === 'touch') touchUp(e); });
  function touchDown(e) {
    const c = clip(); if (!c) return; root.focus({ preventScroll: true });
    cancelAnimationFrame(fling); fling = 0;
    try { cv.setPointerCapture(e.pointerId); } catch { }
    const { x, y } = local(e), now = performance.now();
    if (x < KW && y > RH && y < ch - VH) {
      const g = { kind: 'keys', id: 't' + e.pointerId, m: clamp(fromY(y), LOW, HIGH) }; fingers.set(e.pointerId, g);
      noteOn(g.id, g.m, clamp(0.45 + (x / KW) * 0.55, 0.3, 1)); return;
    }
    const grid = [...fingers.entries()].filter(([, g]) => g.kind !== 'keys' && g.kind !== 'ignore');
    if (grid.length >= 2 || grid.some(([, g]) => g.kind === 'move' || g.kind === 'band' || g.kind === 'velocity')) { fingers.set(e.pointerId, { kind: 'ignore' }); return; }
    if (grid.length === 1) { // a second finger: pinch to zoom, move both to scroll
      const [oid, og] = grid[0]; clearTimeout(og.timer); og.kind = 'pinch';
      fingers.set(e.pointerId, { kind: 'pinch', x, y }); startPinch(oid, e.pointerId); return;
    }
    const g = { kind: 'pending', x0: x, y0: y, x, y, sx0: st.sx, sy0: st.sy, hist: [{ x, y, t: now }], zone: y < RH ? 'ruler' : y > ch - VH ? 'velocity' : 'grid' };
    fingers.set(e.pointerId, g);
    if (g.zone === 'velocity') { g.kind = 'velocity'; g.vel = velocityEditor(); g.vel.apply(x, y); return; }
    if (g.zone === 'grid') {
      const n = noteAt(x, y, 6);
      if (n) { g.n = n; g.resize = x > stretchZone(n, true); if (!st.selectMode && !sel.has(n)) { sel.clear(); sel.add(n); } previewNote(c, n.p, n.v, 220); draw(); }
    }
    g.timer = setTimeout(() => holdMenu(e.pointerId), HOLD);
  }
  function touchMove(e) {
    const g = fingers.get(e.pointerId); if (!g) return;
    const { x, y } = local(e); g.x = x; g.y = y;
    if (g.kind === 'keys') { const m2 = clamp(fromY(y), LOW, HIGH); if (x < KW + 24 && m2 !== g.m) { noteOff(g.id); g.m = m2; noteOn(g.id, m2); } return; }
    if (g.kind === 'pinch') { doPinch(); return; }
    if (g.kind === 'velocity') { g.vel.apply(x, y); return; }
    if (g.kind === 'ignore' || g.menu) return;
    g.hist.push({ x, y, t: performance.now() }); if (g.hist.length > 8) g.hist.shift();
    if (g.kind === 'pending') {
      if (Math.hypot(x - g.x0, y - g.y0) < SLOP) return;
      clearTimeout(g.timer);
      if (g.n) { if (!sel.has(g.n)) { sel.clear(); sel.add(g.n); } g.kind = 'move'; g.drag = noteDrag(clip(), g.n, g.x0, g.y0, g.resize, false); }
      else if (g.zone === 'grid' && st.selectMode) { g.kind = 'band'; startBand(g.x0, g.y0); }
      else g.kind = 'pan';
    }
    if (g.kind === 'pan') { st.sx = Math.max(0, g.sx0 - (x - g.x0)); if (g.zone !== 'ruler') st.sy = g.sy0 - (y - g.y0); draw(); }
    else if (g.kind === 'move') g.drag.move(x, y);
    else if (g.kind === 'band') { band.x1 = x; band.y1 = y; draw(); }
  }
  function touchUp(e) {
    const g = fingers.get(e.pointerId); if (!g) return; fingers.delete(e.pointerId); clearTimeout(g.timer);
    const cancelled = e.type === 'pointercancel';
    if (g.kind === 'keys') { noteOff(g.id); return; }
    if (g.kind === 'pinch') { // the finger still down scrolls on from where it is
      pinch = null; const now = performance.now();
      for (const o of fingers.values()) if (o.kind === 'pinch') Object.assign(o, { kind: 'pan', zone: 'grid', x0: o.x, y0: o.y, sx0: st.sx, sy0: st.sy, hist: [{ x: o.x, y: o.y, t: now }] });
      return;
    }
    if (g.kind === 'velocity') { g.vel.end(); return; }
    if (g.kind === 'move') { g.drag.end(); return; }
    if (g.kind === 'band') { endBand(); return; }
    if (g.kind === 'pan') { if (!cancelled) startFling(g); return; }
    if (g.kind !== 'pending' || g.menu || cancelled) return;
    const c = clip(); if (!c) return; const now = performance.now(); // a tap
    if (g.zone === 'ruler') { st.cursor = Math.max(0, floorB(fromX(g.x0))); api.seekBeat(c, st.cursor); draw(); return; }
    if (g.n) {
      if (st.selectMode) { sel.has(g.n) ? sel.delete(g.n) : sel.add(g.n); draw(); return; }
      if (lastTap.n === g.n && now - lastTap.t < 400) { const n = g.n; lastTap = { n: null, t: 0 }; sel.delete(n); edit('Delete note', () => { c.notes = c.notes.filter((o) => o !== n); }); return; }
      lastTap = { n: g.n, t: now }; return;
    }
    if (st.selectMode) { sel.clear(); draw(); return; }
    const made = addNote(g.x0, g.y0); if (!made) return;
    lastTap = { n: made.n, t: now }; ensureLength(made.n.t + made.n.d); api.changed(); draw();
  }
  function holdMenu(pid) {
    const g = fingers.get(pid); if (!g || g.kind !== 'pending') return;
    g.menu = true; menuAt = performance.now(); if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(10);
    const r = cv.getBoundingClientRect(); openMenu(r.left + g.x0, r.top + g.y0, g.x0, g.y0, g.n);
  }
  function startPinch(a, b) {
    const A = fingers.get(a), B = fingers.get(b); const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    pinch = { a, b, dx0: Math.abs(A.x - B.x), dy0: Math.abs(A.y - B.y), bw0: st.beatW, rh0: st.rowH, beat: fromX(mx), row: (my - RH + st.sy) / st.rowH };
  }
  function doPinch() {
    const A = fingers.get(pinch?.a), B = fingers.get(pinch?.b); if (!A || !B) return;
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    if (pinch.dx0 > 40) st.beatW = clamp(pinch.bw0 * Math.abs(A.x - B.x) / pinch.dx0, 8, 260);
    if (pinch.dy0 > 40) st.rowH = clamp(pinch.rh0 * Math.abs(A.y - B.y) / pinch.dy0, 9, 44);
    st.sx = Math.max(0, KW + pinch.beat * st.beatW - mx); st.sy = RH + pinch.row * st.rowH - my; draw();
  }
  function startFling(g) {
    const now = performance.now(); const pts = g.hist.filter((p) => now - p.t < 110); if (pts.length < 2) return;
    const a = pts[0], b = pts[pts.length - 1], dt = b.t - a.t; if (dt <= 0) return;
    let vx = (b.x - a.x) / dt, vy = g.zone === 'ruler' ? 0 : (b.y - a.y) / dt; if (Math.hypot(vx, vy) < 0.3) return;
    let last = now;
    const step = (t) => {
      const d = Math.min(40, t - last); last = t; st.sx = Math.max(0, st.sx - vx * d); st.sy -= vy * d; const k = Math.pow(0.995, d); vx *= k; vy *= k; draw();
      fling = Math.hypot(vx, vy) > 0.02 && root.isConnected ? requestAnimationFrame(step) : 0;
    };
    fling = requestAnimationFrame(step);
  }

  /* ---------- Keys ---------- */
  root.addEventListener('keydown', (e) => {
    if (isTyping(e) || !clip()) return; const k = e.key.toLowerCase();
    if (mod(e)) {
      if (k === 'a') { e.preventDefault(); e.stopPropagation(); for (const n of notes()) sel.add(n); draw(); }
      else if (k === 'c') { e.preventDefault(); e.stopPropagation(); copySel(); }
      else if (k === 'v') { e.preventDefault(); e.stopPropagation(); paste(); }
      else if (k === 'd') { e.preventDefault(); e.stopPropagation(); duplicateSel(); }
      return; // Ctrl+Z and friends reach the app
    }
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Delete' || e.key === 'Backspace') { stop(); deleteSel(); return; }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { stop(); if (sel.size) transpose((e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 12 : 1)); else { st.sy += (e.key === 'ArrowUp' ? -1 : 1) * st.rowH * 3; draw(); } return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { stop(); if (sel.size) { const g = st.grid || 0.25, d = e.key === 'ArrowRight' ? g : -g; edit('Move notes', () => { for (const n of sel) n.t = Math.max(0, n.t + d); }); } return; }
    if (e.key === 'Escape') { stop(); if (sel.size) { sel.clear(); draw(); } else close(); return; }
    if (e.key === ' ') return; // play / pause belongs to the app
    if (k === 'r' && !e.repeat) { stop(); toggleRecord(); return; }
    if (k === 'q') { stop(); quantize(); return; }
    if (st.typing && k in KEYMAP) { stop(); if (!e.repeat) noteOn('k' + k, st.base + KEYMAP[k], e.shiftKey ? 1 : 0.8); return; }
    if (st.typing && (k === 'z' || k === 'x')) { stop(); st.base = clamp(st.base + (k === 'x' ? 12 : -12), 24, 96); renderHead(); scrollTo(st.base + 6); return; }
    if (e.key.length === 1) stop(); // keep stray letters from triggering app shortcuts while the roll has focus
  });
  root.addEventListener('keyup', (e) => { const id = 'k' + e.key.toLowerCase(); if (held.has(id)) noteOff(id); });
  root.addEventListener('blur', () => { for (const id of [...held.keys()]) if (id.startsWith('k')) noteOff(id); });

  /* ---------- Drawing ---------- */
  const css = {}; const readCss = () => { const s = getComputedStyle(root); for (const k of ['--bg', '--bg-1', '--bg-2', '--bg-3', '--line', '--line-2', '--text', '--text-2', '--text-3', '--accent']) css[k] = s.getPropertyValue(k).trim() || '#888'; };
  function scrollTo(m) { const gh = ch - RH - VH; st.sy = (HIGH - m) * st.rowH - gh / 2; draw(); }
  function draw() {
    const c = clip(); if (!c || !root.isConnected) return;
    const W = body.clientWidth, H = body.clientHeight; if (!W || !H) return;
    const d = Math.min(2, devicePixelRatio || 1); if (W !== cw || H !== ch || d !== dpr) { cw = W; ch = H; dpr = d; cv.width = W * d; cv.height = H * d; }
    readCss(); const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    const gw = W - KW, gh = H - RH - VH; const key = api.key(); const t = trackOf(c); const color = t?.color || '#ec4899'; const touch = coarse.matches;
    st.sy = clamp(st.sy, 0, Math.max(0, (HIGH - LOW + 1) * st.rowH - gh)); st.sx = Math.max(0, st.sx);
    // rows
    x.save(); x.beginPath(); x.rect(KW, RH, gw, gh); x.clip();
    x.fillStyle = css['--bg']; x.fillRect(KW, RH, gw, gh);
    const mTop = fromY(RH), mBot = fromY(RH + gh - 1);
    for (let m = mTop; m >= mBot; m--) {
      const y = toY(m); if (!inScale(m, key)) { x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(KW, y, gw, st.rowH); } else if (isBlack(m)) { x.fillStyle = 'rgba(0,0,0,.08)'; x.fillRect(KW, y, gw, st.rowH); }
      if (pc(m) === key.tonic) { x.fillStyle = 'rgba(255,255,255,.035)'; x.fillRect(KW, y, gw, st.rowH); }
      if (pc(m) === 0) { x.fillStyle = css['--line-2']; x.fillRect(KW, y + st.rowH - 1, gw, 1); }
    }
    // pattern end
    const endX = toX(c.beats); if (endX < W) { x.fillStyle = 'rgba(0,0,0,.32)'; x.fillRect(Math.max(KW, endX), RH, W - Math.max(KW, endX), gh); }
    // vertical lines
    const b0 = Math.floor(fromX(KW)), b1 = Math.ceil(fromX(W)); const sub = st.grid && st.grid * st.beatW >= 9 ? st.grid : 0;
    if (sub) { x.fillStyle = 'rgba(128,128,128,.08)'; for (let b = Math.ceil(b0 / sub) * sub; b <= b1; b += sub) x.fillRect(Math.round(toX(b)), RH, 1, gh); }
    for (let b = b0; b <= b1; b++) { x.fillStyle = b % 4 === 0 ? 'rgba(128,128,128,.42)' : 'rgba(128,128,128,.2)'; x.fillRect(Math.round(toX(b)), RH, 1, gh); }
    if (endX > KW && endX < W) { x.fillStyle = css['--accent']; x.fillRect(Math.round(endX), RH, 2, gh); }
    // notes
    x.font = '600 9.5px Inter, sans-serif'; x.textBaseline = 'middle';
    for (const n of notes()) {
      const nx = toX(n.t), ny = toY(n.p), nw = Math.max(3, n.d * st.beatW - 1); if (nx > W || nx + nw < KW || ny > RH + gh || ny + st.rowH < RH) continue;
      x.globalAlpha = 0.5 + 0.5 * n.v; x.fillStyle = color; roundRect(x, nx, ny + 1, nw, st.rowH - 2, 3); x.fill(); x.globalAlpha = 1;
      if (sel.has(n)) {
        x.strokeStyle = '#fff'; x.lineWidth = 1.5; roundRect(x, nx + 0.5, ny + 1.5, nw - 1, st.rowH - 3, 3); x.stroke();
        if (touch && nw > 24) { x.fillStyle = 'rgba(255,255,255,.9)'; const gy = ny + st.rowH * 0.28, gh2 = st.rowH * 0.44; x.fillRect(nx + nw - 8, gy, 1.5, gh2); x.fillRect(nx + nw - 5, gy, 1.5, gh2); } // grip: drag here to stretch
      }
      if (nw > 30 && st.rowH >= 11) { x.fillStyle = 'rgba(255,255,255,.92)'; x.fillText(midiName(n.p), nx + 4, ny + st.rowH / 2); }
    }
    if (touch && !notes().length) { // the gestures, while the clip is empty (the header has no room for them on a touch screen)
      x.fillStyle = css['--text-3']; x.font = '500 12.5px Inter, sans-serif'; x.textAlign = 'center'; const cy = RH + gh / 2;
      const lines = gw > 560 ? ['Tap to add a note · swipe to scroll · pinch to zoom', 'Drag a note to move it · drag its end to make it longer · hold for more'] : ['Tap to add a note · hold for more', 'Drag a note to move it, or its end to stretch it', 'Swipe to scroll · pinch to zoom'];
      lines.forEach((t, i) => x.fillText(t, KW + gw / 2, cy + (i - (lines.length - 1) / 2) * 19));
      x.textAlign = 'left'; x.font = '600 9.5px Inter, sans-serif';
    }
    if (band) { x.fillStyle = css['--accent']; x.strokeStyle = css['--accent']; x.lineWidth = 1; const bx = Math.min(band.x0, band.x1), by = Math.min(band.y0, band.y1); x.globalAlpha = 0.15; x.fillRect(bx, by, Math.abs(band.x1 - band.x0), Math.abs(band.y1 - band.y0)); x.globalAlpha = 1; x.strokeRect(bx + 0.5, by + 0.5, Math.abs(band.x1 - band.x0), Math.abs(band.y1 - band.y0)); }
    if (playBeat != null) { const px = toX(playBeat); if (px >= KW) { x.fillStyle = '#ff4d5e'; x.fillRect(Math.round(px), RH, 2, gh); } }
    x.restore();
    // ruler
    x.fillStyle = css['--bg-1']; x.fillRect(0, 0, W, RH); x.fillStyle = css['--line']; x.fillRect(0, RH - 1, W, 1);
    x.font = '600 10px Inter, sans-serif'; x.textBaseline = 'middle';
    for (let b = Math.max(0, b0 - (b0 % 4)); b <= b1; b += 4) { const bx = toX(b); if (bx < KW - 1) continue; x.fillStyle = css['--text-3']; x.fillRect(Math.round(bx), 12, 1, RH - 12); x.fillText(String(b / 4 + 1), bx + 4, 9); }
    const cx = toX(st.cursor); if (cx >= KW) { x.fillStyle = css['--accent']; x.beginPath(); x.moveTo(cx - 5, RH - 9); x.lineTo(cx + 5, RH - 9); x.lineTo(cx, RH - 2); x.closePath(); x.fill(); }
    if (playBeat != null && toX(playBeat) >= KW) { x.fillStyle = '#ff4d5e'; x.fillRect(Math.round(toX(playBeat)), 0, 2, RH); }
    // keyboard
    x.save(); x.beginPath(); x.rect(0, RH, KW, gh); x.clip();
    const lit = new Set([...held.values()].map((v) => v.m));
    for (let m = mTop; m >= mBot; m--) {
      const y = toY(m); const black = isBlack(m);
      x.fillStyle = lit.has(m) ? css['--accent'] : black ? '#26262c' : '#e9e9ee'; x.fillRect(0, y, black ? KW * 0.62 : KW, st.rowH);
      if (black) { x.fillStyle = lit.has(m) ? css['--accent'] : '#e9e9ee'; x.fillRect(KW * 0.62, y, KW * 0.38, st.rowH); }
      x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(0, y + st.rowH - 1, KW, black ? 0 : 1);
      if (pc(m) === 0 || (st.rowH >= 13 && !black && inScale(m, key) && pc(m) === key.tonic)) { x.fillStyle = '#555'; x.font = '600 9px Inter, sans-serif'; x.fillText(midiName(m), KW - 26, y + st.rowH / 2); }
    }
    x.restore(); x.fillStyle = css['--line']; x.fillRect(KW - 1, RH, 1, gh);
    // velocity lane
    const vy = H - VH; x.fillStyle = css['--bg-1']; x.fillRect(0, vy, W, VH); x.fillStyle = css['--line']; x.fillRect(0, vy, W, 1);
    x.fillStyle = css['--text-3']; x.font = '600 9.5px Inter, sans-serif'; x.fillText('Loudness', 8, vy + VH / 2);
    x.save(); x.beginPath(); x.rect(KW, vy, gw, VH); x.clip();
    for (const n of notes()) { const nx = toX(n.t); if (nx < KW - 4 || nx > W) continue; const hh = (VH - 12) * n.v; x.fillStyle = sel.has(n) ? '#fff' : color; x.fillRect(nx, vy + 8 + (VH - 12) - hh, 3, hh); x.beginPath(); x.arc(nx + 1.5, vy + 8 + (VH - 12) - hh, 3, 0, Math.PI * 2); x.fill(); }
    x.restore();
  }
  function roundRect(x, X, Y, w, hh, r) { r = Math.min(r, w / 2, hh / 2); x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + hh, r); x.arcTo(X + w, Y + hh, X, Y + hh, r); x.arcTo(X, Y + hh, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

  /* ---------- Open / close ---------- */
  function open(id) {
    const changing = id !== clipId; clipId = id; const c = clip(); if (!c) return;
    if (changing) {
      sel.clear(); st.recording = false; st.sx = 0;
      const ns = c.notes; st.cursor = ns.length ? Math.ceil(Math.max(...ns.map((n) => n.t + n.d)) / 4 - 1e-6) * 4 : 0; if (st.cursor >= c.beats) st.cursor = 0;
      const t = trackOf(c); st.base = homeNote(instrumentById(t?.instrument));
      requestAnimationFrame(() => scrollTo(ns.length ? Math.round(ns.reduce((s, n) => s + n.p, 0) / ns.length) : st.base + 7));
    }
    renderHead(); draw(); setTimeout(() => root.focus({ preventScroll: true }), 0);
  }
  function close() { for (const id of [...held.keys()]) noteOff(id); if (st.recording) { st.recording = false; api.stopPlay(); } clipId = null; api.close(); }
  return {
    el: root, open, close, draw, renderHead,
    get clipId() { return clipId; }, get recording() { return st.recording; },
    isOpen: () => !!clipId && !!clip(),
    invertSelection: invertSel, get selectedCount() { return sel.size; },
    /** Called while the song plays: song time → playhead inside the pattern. */
    tick(beat) { playBeat = beat; draw(); },
    stopped() { playBeat = null; if (st.recording) { st.recording = false; for (const id of [...held.keys()]) noteOff(id); } renderHead(); draw(); },
    /** Notes from a MIDI keyboard. */
    midi(m, vel, on) { if (!clip()) return false; if (on) noteOn('midi' + m, m, vel); else noteOff('midi' + m); return true; },
    refresh() { if (!clip()) { if (clipId) close(); return; } pruneSel(); renderHead(); draw(); },
  };
}
