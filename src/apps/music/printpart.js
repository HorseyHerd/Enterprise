// Enterprise Music: print one part as sheet music, tabs or fingering charts. Pick a track, choose how it should read,
// look over the pages and save them as a PDF. The pages are drawn on this computer (VexFlow, see notation.js).
import { h, clear, injectCSS } from '../../core/dom.js';
import { select, toggle, segmented, modal, textInput, field, toast } from '../../core/ui.js';
import { buildPart, buildDrumPart, engrave, partHTML, pageInches, transposedName } from './notation.js';

const CSS = `
.au-pp { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 16px; min-height: 0; }
.au-pp-opts { display: flex; flex-direction: column; gap: 11px; min-width: 0; }
.au-pp-opts .field { margin: 0; }
.au-pp-opts .select, .au-pp-opts .input { width: 100%; }
.au-pp-opts .segmented { width: 100%; } .au-pp-opts .segmented button { flex: 1; }
.au-pp-row { display: flex; flex-direction: column; gap: 6px; }
.au-pp-info { font-size: 12px; color: var(--text-2); line-height: 1.5; }
.au-pp-warn { font-size: 12px; line-height: 1.45; color: #c9372c; background: rgba(229, 72, 77, .1); border-radius: 8px; padding: 7px 9px; }
.au-pp-view { background: #707078; border-radius: 10px; padding: 14px; height: min(70vh, 780px); overflow: auto; display: flex; flex-direction: column; align-items: center; gap: 14px; }
.au-pp-view > svg { width: 100%; max-width: 660px; height: auto; background: #fff; box-shadow: 0 2px 12px rgba(0, 0, 0, .35); flex: none; }
.au-pp-empty { margin: auto; color: #f2f2f5; font-size: 13px; text-align: center; max-width: 340px; line-height: 1.5; }
@media (max-width: 760px) { .au-pp { grid-template-columns: 1fr; } .au-pp-view { height: 55vh; } }
`;

const GRIDS = [{ value: '12', label: 'Eighth notes' }, { value: '6', label: 'Sixteenth notes' }, { value: '3', label: '32nd notes' }];
const MARKS = { fingers: 'Notes + fingering charts', harmonica: 'Notes + harmonica holes', valves: 'Notes + valve numbers', slide: 'Notes + slide positions' };

/** What a transposing part sounds like, for the corner of the first page. */
export function soundsNote(written) {
  const w = written || 0; if (!w) return '';
  const names = { 2: 'a major 2nd', 7: 'a perfect 5th', 9: 'a major 6th', 12: 'an octave', 14: 'a major 9th', 21: 'an octave and a major 6th', 24: 'two octaves' };
  const n = names[Math.abs(w)]; return n ? `Sounds ${n} ${w > 0 ? 'lower' : 'higher'} than written` : '';
}
const defaultPaper = () => (/^en-(US|CA)|^es-(MX|US)|^fr-CA/.test(navigator.language || '') ? 'letter' : 'a4');
const safeName = (s) => String(s || 'Part').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Part';

/**
 * Opens the print dialog.
 * song: { name, bpm, key }; parts: [{ id, name, inst, events: () => [{t, d, p, v}] } | { id, name, drums: true, hits: () => [...], swing }];
 * selected: the part to show first; platform: for savePDF.
 */
export function openPrintPart({ song, parts, selected, platform }) {
  injectCSS('au-printpart', CSS);
  if (!parts.length) { toast('Nothing to print yet: write notes in an instrument track (or bounce a beat) first.', { ms: 4500 }); return null; }
  const st = { id: parts.some((p) => p.id === selected) ? selected : parts[0].id, layout: {}, grid: '6', triplets: true, concert: false, paper: defaultPaper(), title: song.name || 'Untitled song', composer: '' };
  const view = h('div.au-pp-view'), info = h('div.au-pp-info'), warn = h('div.au-pp-warn', { hidden: true });
  const layoutBox = h('div.au-pp-row'), concertBox = h('div.au-pp-row'), gridBox = h('div.au-pp-row');
  let last = null, token = 0, timer = 0;
  const cur = () => parts.find((p) => p.id === st.id) || parts[0];
  const layoutChoices = (p) => {
    if (p.drums) return [];
    const k = p.inst.tab?.kind;
    if (k === 'frets') return [{ value: 'notes+tab', label: 'Notes + tab' }, { value: 'tab', label: 'Tab only' }, { value: 'notes', label: 'Notes only' }];
    if (k === 'fingers' || MARKS[k]) return [{ value: 'marks', label: MARKS[k === 'fingers' ? 'fingers' : k] }, { value: 'notes', label: 'Notes only' }];
    return [];
  };
  function fillControls() {
    const p = cur(), choices = layoutChoices(p);
    clear(layoutBox); clear(concertBox); clear(gridBox);
    if (choices.length) {
      st.layout[p.id] ??= choices[0].value;
      layoutBox.append(field('Show', select({ value: st.layout[p.id], options: choices, onChange: (v) => { st.layout[p.id] = v; schedule(); } }), { inline: false }));
    }
    if (!p.drums) {
      gridBox.append(field('Shortest note', select({ value: st.grid, options: GRIDS, onChange: (v) => { st.grid = v; schedule(); }, title: 'Notes are lined up to this value; pick a longer one if a played-in part looks too busy' }), { inline: false }),
        toggle({ value: st.triplets, label: 'Find triplets', onChange: (v) => { st.triplets = v; schedule(); } }));
      if (transposedName(p.inst.written)) concertBox.append(toggle({ value: st.concert, label: 'Concert pitch (as it sounds)', title: `Off: written for a ${transposedName(p.inst.written).replace('in ', '')} instrument, as players read it`, onChange: (v) => { st.concert = v; schedule(); } }));
    }
  }
  // Concert pitch only applies to parts that show its switch (B♭, E♭, F... instruments). Guitars, basses and piccolos
  // also sound an octave away from where they are written, but nobody reads those at sounding pitch.
  const concertFor = (p) => !p.drums && st.concert && !!transposedName(p.inst.written);
  // "Sounds a major 2nd lower than written", unless the clef already says it (the small 8 on a guitar's clef) or
  // there is no staff (tab only).
  const soundsLine = (p, part) => concertFor(p) || !part.staves?.length || part.staves[0].clefAnno ? '' : soundsNote(part.written);
  function partOf(p) {
    if (p.drums) return buildDrumPart(p.hits(), { name: p.name });
    const lay = st.layout[p.id] ?? layoutChoices(p)[0]?.value ?? 'notes';
    return buildPart(p.events(), p.inst, { key: song.key, grid: +st.grid, triplets: st.triplets, concert: concertFor(p), layout: lay === 'marks' ? 'notes' : lay, marks: lay !== 'notes' });
  }
  const partName = (p) => p.drums ? p.name : concertFor(p) ? `${p.name} (concert pitch)` : `${p.name}${transposedName(p.inst.written) && !p.name.includes(' in ') ? ' in ' + transposedName(p.inst.written).slice(3) : ''}`;
  async function refresh() {
    const my = ++token, p = cur();
    try {
      const part = partOf(p);
      if (!part.count) { last = null; clear(view); view.append(h('div.au-pp-empty', p.drums ? 'This beat has no hits to print.' : 'This track has no notes yet. Write some in the piano roll (double-click the track), then print it.')); info.textContent = ''; warn.hidden = true; return; }
      const r = await engrave(part, { title: st.title, composer: st.composer, partName: partName(p), tempo: song.bpm, paper: st.paper, swing: p.drums ? p.swing : 0, note: soundsLine(p, part) });
      if (my !== token) return;
      last = { pages: r.pages, part, name: partName(p) };
      clear(view); view.append(...r.pages);
      info.textContent = `${part.count} note${part.count === 1 ? '' : 's'} · ${part.nBars} bar${part.nBars === 1 ? '' : 's'} · ${r.pages.length} page${r.pages.length === 1 ? '' : 's'}${part.drums ? '' : ` · key of ${part.key.vf.replace('#', '♯').replace(/b$/, '♭')}${transposedName(part.written) && !concertFor(p) ? ' (written)' : ''}`}`;
      warn.hidden = !part.outside;
      if (part.outside) warn.textContent = `${part.outside} note${part.outside === 1 ? ' is' : 's are'} outside the usual range of this instrument. ${part.outside === 1 ? 'It is' : 'They are'} printed anyway; a player may not reach ${part.outside === 1 ? 'it' : 'them'}${p.inst?.tab?.kind === 'fingers' ? ' (no fingering chart is drawn for those)' : ''}.`;
    } catch (e) {
      if (my !== token) return; last = null; clear(view); view.append(h('div.au-pp-empty', 'Could not draw this part: ' + (e?.message || e))); console.error(e);
    }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(refresh, 150); };
  async function save() {
    clearTimeout(timer); await refresh();
    if (!last) { toast('There is nothing to save for this part yet.'); return; }
    const [w, hh] = pageInches(st.paper);
    const html = partHTML(last.pages, { title: `${st.title} - ${last.name}`, paper: st.paper });
    await platform.savePDF(html, `${safeName(st.title)} - ${safeName(last.name)}.pdf`, { pageSize: { width: w, height: hh } });
  }
  // "Guitar · Acoustic guitar", or just "Ocarina (alto C)" when the track is named after its instrument.
  function partLabel(p) {
    if (p.drums) return `${p.name} (drums)`;
    const t = p.name.trim().toLowerCase(), i = p.inst.name.toLowerCase();
    return i === t || i.startsWith(t + ' ') ? p.inst.name : `${p.name} · ${p.inst.name}`;
  }
  const opts = h('div.au-pp-opts',
    field('Part', select({ value: st.id, options: parts.map((p) => ({ value: p.id, label: partLabel(p) })), onChange: (v) => { st.id = v; fillControls(); schedule(); } }), { inline: false }),
    layoutBox, gridBox, concertBox,
    field('Title', textInput({ value: st.title, onInput: (v) => { st.title = v; schedule(); } }), { inline: false }),
    field('Composer or arranger', textInput({ value: st.composer, placeholder: 'Optional', onInput: (v) => { st.composer = v; schedule(); } }), { inline: false }),
    field('Paper', segmented({ value: st.paper, options: [{ value: 'letter', label: 'Letter' }, { value: 'a4', label: 'A4' }], onChange: (v) => { st.paper = v; schedule(); } }), { inline: false }),
    info, warn);
  fillControls();
  const m = modal({
    title: 'Print sheet music or tabs', icon: 'file-music', width: 1020, body: h('div.au-pp', opts, view),
    onClose: () => { token++; clearTimeout(timer); },
    actions: [{ label: 'Close' }, { label: 'Save PDF', icon: 'download', primary: true, onClick: async () => { await save(); return false; } }],
  });
  refresh();
  return m;
}
