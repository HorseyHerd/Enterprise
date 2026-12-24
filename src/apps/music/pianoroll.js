// Piano roll for Enterprise Music: draw, move and stretch notes, build chords from the song's key, play with
// the computer keyboard or a MIDI keyboard, and record what you play.
import { h, clear, clamp, mod, isTyping, injectCSS, drag } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, ask } from '../../core/ui.js';
import { INSTRUMENTS, INSTRUMENT_GROUPS, instrumentById, homeNote } from './instruments.js';
import { midiName, isBlack, inScale, snapToScale, keyName, diatonicChords, PROGRESSIONS, progressionChords, voiceChord, pc } from './theory.js';

const CSS = `
.proll { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; }
.proll-head { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--line); flex: none; flex-wrap: wrap; }
.proll-head .select { width: auto; height: 28px; font-size: 12.5px; }
.proll-title { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; max-width: 200px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; cursor: text; }
.proll-hint { font-size: 11.5px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 1; text-align: right; }
.proll-body { flex: 1; min-height: 0; position: relative; }
.proll-canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
.proll .btn.rec-on { background: #e5484d; color: #fff; border-color: transparent; }
.proll-oct { font: 600 11.5px var(--mono); color: var(--text-2); padding: 0 4px; white-space: nowrap; }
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
  const st = { rowH: 13, beatW: 44, sx: 0, sy: 0, grid: 0.25, len: 1, cursor: 0, rhythm: 'block', sevenths: false, typing: true, base: 60, lock: false, recording: false };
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

  function noteAt(x, y) {
    const b = fromX(x), m = fromY(y); const ns = notes();
    for (let i = ns.length - 1; i >= 0; i--) { const n = ns[i]; if (n.p === m && b >= n.t && b <= n.t + n.d + 4 / st.beatW) return n; }
    return null;
  }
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
    const keysBtn = button({ icon: 'keyboard-music', size: 'sm', variant: st.typing ? 'subtle' : 'ghost', active: st.typing, title: 'Play with your computer keys: A S D F G H J K are white keys, W E T Y U O P are black keys, Z and X change octave', onClick: () => { st.typing = !st.typing; renderHead(); root.focus({ preventScroll: true }); } });
    head.append(title, instSel, lenSel, gridSel,
      button({ icon: 'piano', label: 'Chords', size: 'sm', iconRight: 'chevron-down', title: 'Add chords from the song’s key', onClick: (e) => dropdown(e.currentTarget, chordMenu(), { minWidth: 270 }) }),
      button({ icon: 'wand-sparkles', label: 'Notes', size: 'sm', variant: 'ghost', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, notesMenu(), { minWidth: 260 }) }),
      keysBtn, h('span.proll-oct', { title: 'Octave played by the computer keys (Z and X change it)' }, midiName(st.base)),
      recBtn, button({ icon: api.isPlaying() ? 'square' : 'play', size: 'sm', variant: 'ghost', title: 'Play this clip (Space plays the whole song)', onClick: () => { if (api.isPlaying()) api.stopPlay(); else api.playClip(c); setTimeout(renderHead, 50); } }),
      h('div.proll-hint', 'Click to add a note · drag to move · drag its end to stretch · double-click to delete · Shift-drag to select'),
      iconBtn('x', 'Close the piano roll', () => close(), { size: 'sm' }));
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
  cv.addEventListener('pointerdown', (e) => {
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
      const resize = x > toX(n.t + n.d) - 7 && n.d * st.beatW > 10;
      const group = [...sel].map((s) => ({ s, t: s.t, p: s.p, d: s.d })), g0 = group.find((o) => o.s === n);
      const pv = api.preview(trackOf(c).id, n.p, n.v); setTimeout(() => pv?.stop?.(api.now()), 220);
      let moved = false, lastP = n.p; const b0 = fromX(x), m0 = fromY(y);
      drag(e, (dx, dy, ev) => {
        if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
        if (!moved) { api.checkpoint(resize ? 'Stretch notes' : 'Move notes'); moved = true; if (e.altKey && !resize) for (const o of group) c.notes.push({ ...o.s }); }
        const p = local(ev); const db = fromX(p.x) - b0;
        if (resize) { const end = Math.max(g0.t + (st.grid || 0.0625), snapB(g0.t + g0.d + db)); const dd = end - (g0.t + g0.d); for (const o of group) o.s.d = Math.max(st.grid || 0.0625, o.d + dd); st.len = n.d; }
        else {
          const dt = Math.max(-Math.min(...group.map((o) => o.t)), snapB(g0.t + db) - g0.t), dm = fromY(p.y) - m0;
          for (const o of group) { o.s.t = o.t + dt; o.s.p = clamp(o.p + dm, LOW, HIGH); if (st.lock) o.s.p = snapToScale(o.s.p, api.key()); }
          if (n.p !== lastP) { lastP = n.p; const h2 = api.preview(trackOf(c).id, n.p, n.v); setTimeout(() => h2?.stop?.(api.now()), 180); }
        }
        draw();
      }, () => { if (moved) { ensureLength(Math.max(...group.map((o) => o.s.t + o.s.d))); api.changed(); } draw(); });
      return;
    }
    if (e.shiftKey) { // rubber-band selection
      const a = { x, y }; band = { x0: x, y0: y, x1: x, y1: y };
      drag(e, (dx, dy) => { band.x1 = a.x + dx; band.y1 = a.y + dy; draw(); }, () => {
        const bx0 = fromX(Math.min(band.x0, band.x1)), bx1 = fromX(Math.max(band.x0, band.x1)), m1 = fromY(Math.min(band.y0, band.y1)), m0 = fromY(Math.max(band.y0, band.y1));
        for (const nn of notes()) if (nn.p >= m0 && nn.p <= m1 && nn.t + nn.d >= bx0 && nn.t <= bx1) sel.add(nn); band = null; draw();
      });
      return;
    }
    // Draw a new note; dragging sets its length.
    let m = fromY(y); if (st.lock) m = snapToScale(m, api.key());
    const t = Math.max(0, floorB(fromX(x))); const nn = { p: clamp(m, LOW, HIGH), t, d: st.len, v: 0.8 };
    api.checkpoint('Add note'); c.notes.push(nn); sel.clear(); sel.add(nn); st.cursor = t + st.len;
    const pv = api.preview(trackOf(c).id, nn.p, 0.8); let stopped = false; const stopPv = () => { if (!stopped) { stopped = true; pv?.stop?.(api.now()); } }; setTimeout(stopPv, 400);
    drag(e, (dx, dy, ev) => { const p = local(ev); const end = Math.max(t + (st.grid || 0.0625), snapB(fromX(p.x))); if (Math.abs(dx) > 3) { nn.d = end - t; st.len = nn.d; } draw(); }, () => { stopPv(); st.cursor = nn.t + nn.d; ensureLength(nn.t + nn.d); api.changed(); draw(); });
    draw();
  });
  cv.addEventListener('dblclick', (e) => { const { x, y } = local(e); const n = noteAt(x, y); if (!n) return; sel.delete(n); edit('Delete note', () => { const c = clip(); c.notes = c.notes.filter((o) => o !== n); }); });
  cv.addEventListener('contextmenu', (e) => {
    const { x, y } = local(e); const n = noteAt(x, y); const at = Math.max(0, floorB(fromX(x)));
    if (n) { if (!sel.has(n)) { sel.clear(); sel.add(n); draw(); } contextMenu(e, [
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: duplicateSel }, { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', onClick: copySel },
      { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSel },
      { label: 'Loudness', icon: 'volume-2', submenu: [['Soft', 0.45], ['Medium', 0.7], ['Loud', 0.95]].map(([l, v]) => ({ label: l, onClick: () => edit('Note loudness', () => { for (const s of sel) s.v = v; }) })) },
      { label: 'Transpose', icon: 'arrow-up-down', submenu: [[1, 'Up a half step'], [-1, 'Down a half step'], [12, 'Up an octave'], [-12, 'Down an octave']].map(([d, l]) => ({ label: l, onClick: () => transpose(d) })) },
      '-', { label: 'Delete', icon: 'trash-2', danger: true, shortcut: 'Del', onClick: deleteSel }]); return; }
    const k = api.key();
    contextMenu(e, [{ label: 'Paste here', icon: 'clipboard', disabled: !clipboard.length, onClick: () => paste(at) },
      { label: 'Add a chord here', icon: 'piano', submenu: diatonicChords(k, st.sevenths).map((d) => ({ label: d.name, hint: d.roman, onClick: () => insertChords([d], at) })) },
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => { for (const nn of notes()) sel.add(nn); draw(); } },
      { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', disabled: !notes().length, onClick: invertSel }]);
  });
  function velocityDrag(e, x0) {
    const c = clip(); let started = false; const top = ch - VH + 8, hgt = VH - 12;
    const apply = (x, y) => { const b = fromX(x); const v = clamp(1 - (y - top) / hgt, 0.05, 1); const pool = sel.size ? [...sel] : notes(); let hit = pool.filter((n) => b >= n.t && b <= n.t + Math.max(n.d, 6 / st.beatW)); if (!hit.length) hit = notes().filter((n) => b >= n.t && b <= n.t + Math.max(n.d, 6 / st.beatW)); if (!hit.length) return; if (!started) { api.checkpoint('Note loudness'); started = true; } for (const n of hit) n.v = Math.round(v * 100) / 100; draw(); };
    const { y } = local(e); apply(x0, y);
    drag(e, (dx, dy, ev) => { const p = local(ev); apply(p.x, p.y); }, () => { if (started) api.changed(); });
  }
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) { const { x } = local(e); const b = fromX(x); st.beatW = clamp(st.beatW * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 8, 260); st.sx = Math.max(0, KW + b * st.beatW - x); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) st.sx = Math.max(0, st.sx + (e.shiftKey ? e.deltaY : e.deltaX));
    else st.sy += e.deltaY;
    draw();
  }, { passive: false });
  cv.addEventListener('pointermove', (e) => {
    if (e.buttons) return; const { x, y } = local(e); let cur = 'default';
    if (x < KW && y > RH) cur = 'pointer'; else if (y < RH) cur = 'col-resize'; else if (y > ch - VH) cur = 'ns-resize';
    else { const n = noteAt(x, y); cur = n ? (x > toX(n.t + n.d) - 7 && n.d * st.beatW > 10 ? 'ew-resize' : 'grab') : 'crosshair'; }
    cv.style.cursor = cur;
  });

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
    const gw = W - KW, gh = H - RH - VH; const key = api.key(); const t = trackOf(c); const color = t?.color || '#ec4899';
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
      if (sel.has(n)) { x.strokeStyle = '#fff'; x.lineWidth = 1.5; roundRect(x, nx + 0.5, ny + 1.5, nw - 1, st.rowH - 3, 3); x.stroke(); }
      if (nw > 30 && st.rowH >= 11) { x.fillStyle = 'rgba(255,255,255,.92)'; x.fillText(midiName(n.p), nx + 4, ny + st.rowH / 2); }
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
