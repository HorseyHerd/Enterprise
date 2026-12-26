// Timeline UI shared by Enterprise Video and Enterprise Effects.
import { h, clear, clamp, drag as dragHelper, uid } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { iconBtn, contextMenu } from '../../core/ui.js';
import { seqTimecode } from './rates.js';
import { clipEnd, trackClips, videoThumbs, waveform, makeClip, findGap, probeMedia, splitClip, linkGroup, evalProp, setKeyframe, removeKeyframe, rippleRemoveRange } from './sequence.js';

const HEAD_W = 158;
/** Timeline tools. Each has a one-letter key, like other video editors. */
export const TRIM_TOOLS = [
  { id: 'select', key: 'V', icon: 'mouse-pointer-2', name: 'Select', tip: 'Move clips, and drag their edges to trim them' },
  { id: 'ripple', key: 'B', icon: 'arrow-left-to-line', name: 'Ripple trim', tip: 'Drag an edge to trim it; everything after it on the track moves too, so no gap is left' },
  { id: 'roll', key: 'N', icon: 'separator-vertical', name: 'Roll', tip: 'Drag the cut between two clips: one gets longer and the other shorter, the total stays the same' },
  { id: 'slip', key: 'Y', icon: 'chevrons-left-right', name: 'Slip', tip: 'Drag inside a clip to choose which part of the video it shows; its place and length stay the same' },
  { id: 'slide', key: 'U', icon: 'move-horizontal', name: 'Slide', tip: 'Move a clip between its neighbors; they get longer or shorter to fill the space' },
  { id: 'blade', key: 'C', icon: 'scissors-line-dashed', name: 'Blade', tip: 'Click a clip to cut it in two at that point' },
];
/* Volume lines: position in the clip (0 bottom … 1 top) ↔ gain. +6 dB at the top, 0 dB near the top, silence at the bottom. */
const volPos = (g) => (g <= 0.0001 ? 0 : clamp((20 * Math.log10(g) + 40) / 46, 0, 1));
const posVol = (p) => (p <= 0.004 ? 0 : Math.pow(10, (p * 46 - 40) / 20));
const dbText = (g) => (g <= 0.0001 ? '−∞ dB' : (g >= 1 ? '+' : '') + (20 * Math.log10(g)).toFixed(1) + ' dB');
const TYPE_COLOR = { video: '#3b6fd8', image: '#2e9e7a', audio: '#2f8f5b', text: '#a855f7', color: '#64748b', particles: '#d97706', adjustment: '#e11d48', shape: '#0891b2' };

export function createTimeline({ seqCtx, engine, project, mode = 'video', onSelect, onContext, onDropAsset, onChange, onTool }) {
  let pps = 60; // pixels per second
  let tool = 'select', volLines = localStorage.getItem('enterprise.tl.vol') !== '0';
  const ruler = h('canvas.tl-ruler');
  const rulerRow = h('div.tl-ruler-row', h('div.tl-corner', h('span.tl-time')), h('div.tl-ruler-wrap', ruler));
  const lanes = h('div.tl-lanes');
  const playhead = h('div.tl-playhead', h('div.tl-playhead-cap'));
  const rangeEl = h('div.tl-range');
  const inner = h('div.tl-inner', rulerRow, lanes, rangeEl, playhead);
  const scroll = h('div.tl-scroll', inner);
  const toolBtns = TRIM_TOOLS.map((t) => { const b = iconBtn(t.icon, `${t.name} (${t.key}): ${t.tip}`, () => setTool(t.id), { size: 'sm' }); b.dataset.tool = t.id; return b; });
  const volBtn = iconBtn('volume-1', 'Volume lines: drag a clip\'s line up or down to change its volume. Double-click the line to add a point, double-click a point to remove it.', () => { volLines = !volLines; localStorage.setItem('enterprise.tl.vol', volLines ? '1' : '0'); volBtn.classList.toggle('active', volLines); render(); }, { size: 'sm' });
  volBtn.classList.toggle('active', volLines);
  const tip = h('div.tl-tip');
  const el = h('div', { class: 'tl tl-' + mode, dataset: { tool } }, h('div.tl-tools', ...toolBtns, h('div.tl-tools-sep'), volBtn), scroll, tip);
  function setTool(t) { tool = t; el.dataset.tool = t; for (const b of toolBtns) b.classList.toggle('active', b.dataset.tool === t); onTool?.(t); }
  setTool('select');
  const showTip = (text, x, y) => { if (!text) { tip.style.display = 'none'; return; } const r = el.getBoundingClientRect(); tip.textContent = text; tip.style.display = 'block'; tip.style.left = clamp(x - r.left + 14, 0, r.width - 160) + 'px'; tip.style.top = Math.max(0, y - r.top - 30) + 'px'; };
  const timeLabel = rulerRow.querySelector('.tl-time');
  const seq = () => seqCtx.seq;
  const thumbs = new Map();

  const xOf = (t) => HEAD_W + t * pps;
  const tOf = (x) => Math.max(0, (x - HEAD_W) / pps);
  const totalW = () => xOf(Math.max(engine.duration() + 30, (scroll.clientWidth - HEAD_W) / pps + 5));

  function render() {
    const s = seq(); clear(lanes);
    inner.style.width = totalW() + 'px';
    const order = [...s.tracks.filter((t) => t.kind !== 'audio').reverse(), ...s.tracks.filter((t) => t.kind === 'audio')];
    for (const tr of order) {
      const lane = h('div.tl-lane', { dataset: { track: tr.id } });
      const headEl = h('div.tl-track-head', { class: tr.kind },
        h('div.tl-track-name', { title: tr.name }, icon(tr.kind === 'audio' ? 'music' : tr.id.startsWith('t') ? 'type' : 'film', 13), h('span', tr.name)),
        h('div.tl-track-btns',
          tr.kind === 'audio' ? null : iconBtn(tr.hidden ? 'eye-off' : 'eye', tr.hidden ? 'Show track' : 'Hide track', () => seqCtx.edit('Toggle track', () => { tr.hidden = !tr.hidden; })),
          iconBtn(tr.muted ? 'volume-x' : 'volume-2', tr.muted ? 'Unmute' : 'Mute', () => seqCtx.edit('Mute track', () => { tr.muted = !tr.muted; }), { size: 'sm' }),
          iconBtn(tr.locked ? 'lock' : 'lock-open', tr.locked ? 'Unlock' : 'Lock', () => seqCtx.edit('Lock track', () => { tr.locked = !tr.locked; }), { size: 'sm' })));
      const row = h('div', { class: 'tl-row ' + tr.kind + (tr.locked ? ' locked' : ''), dataset: { track: tr.id } }, headEl, lane);
      for (const c of trackClips(s, tr.id)) lane.append(clipEl(c, tr));
      lanes.append(row);
      // drop target
      row.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-enterprise-asset')) { e.preventDefault(); row.classList.add('drop'); } });
      row.addEventListener('dragleave', () => row.classList.remove('drop'));
      row.addEventListener('drop', (e) => { row.classList.remove('drop'); const id = e.dataTransfer.getData('application/x-enterprise-asset'); if (!id) return; e.preventDefault(); const r = lane.getBoundingClientRect(); onDropAsset?.(id, tr.id, Math.max(0, (e.clientX - r.left) / pps)); });
    }
    lanes.append(h('div.tl-add-row', h('button.tl-add', { type: 'button', onclick: () => addTrack('video') }, icon('plus', 13), 'Video track'), h('button.tl-add', { type: 'button', onclick: () => addTrack('audio') }, icon('plus', 13), 'Audio track')));
    drawRuler(); setTime(engine.time, false);
  }

  function addTrack(kind) {
    seqCtx.edit('Add track', (s) => {
      const n = s.tracks.filter((t) => t.kind === kind).length + 1; const t = { id: (kind === 'audio' ? 'a' : 'v') + uid('').slice(1, 8), kind, name: (kind === 'audio' ? 'Audio ' : 'Video ') + n };
      if (kind === 'audio') s.tracks.push(t); else { const i = s.tracks.findIndex((x) => x.kind === 'audio'); s.tracks.splice(i < 0 ? s.tracks.length : i, 0, t); }
    });
  }

  function clipEl(c, tr) {
    const s = seq(); const sel = (s.selection || []).includes(c.id);
    const label = c.name || (c.type === 'text' ? (c.text?.content || 'Text').split('\n')[0] : c.type === 'color' ? 'Color' : c.type === 'particles' ? 'Particles: ' + (c.particles?.kind || '') : c.type === 'adjustment' ? 'Adjustment' : c.type === 'shape' ? 'Shape' : project.assets.get(c.assetId)?.name || c.type);
    const fxCount = (c.effects || []).length + (c.color && Object.entries(c.color).some(([k, v]) => v && !k.endsWith('Tint')) ? 1 : 0);
    const e = h('div', { class: 'tl-clip ' + c.type + (sel ? ' sel' : '') + (c.muted ? ' muted' : ''), dataset: { id: c.id }, style: { left: c.start * pps + 'px', width: Math.max(4, c.dur * pps) + 'px', '--c': TYPE_COLOR[c.type] || '#555' } },
      h('div.tl-clip-media'),
      h('div.tl-clip-label', c.type === 'text' ? icon('type', 11) : null, c.link ? h('span.tl-link', { title: c.sync ? 'Synced sound, linked to its video clip (Alt+click to pick it on its own)' : 'Linked: moves with its partner (Alt+click to pick it on its own)' }, icon('link-2', 10)) : null, h('span', label), c.speed && Math.abs(c.speed - 1) >= 0.0005 ? h('em', +c.speed.toFixed(3) + '×') : null, c.sync ? h('span.tl-fx', { title: 'Lined up by Sync sound' }, 'sync') : null, fxCount ? h('span.tl-fx', 'fx') : null, c.mask?.assetId ? h('span.tl-fx', 'AI') : null),
      c.transitionIn && c.transitionIn.type !== 'none' ? h('div.tl-trans', { style: { width: c.transitionIn.dur * pps + 'px' }, title: 'Transition: ' + c.transitionIn.type }) : null,
      h('div.tl-handle.l'), h('div.tl-handle.r'));
    if (mode === 'effects') {
      const kfs = Object.entries(c.keyframes || {}).filter(([k]) => k !== 'volume' || !volLines).flatMap(([, v]) => v);
      for (const k of kfs) e.append(h('div.tl-kf', { style: { left: k.t * pps + 'px' } }));
    }
    if (volLines && (c.type === 'audio' || c.type === 'video')) e.append(volumeLine(c));
    paintMedia(c, e.querySelector('.tl-clip-media'));
    e.addEventListener('pointerdown', (ev) => clipPointer(ev, c, tr, e));
    e.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (!(s.selection || []).includes(c.id)) select(ev.altKey ? [c.id] : linkGroup(s, c).map((x) => x.id)); onContext?.(c, ev); });
    e.addEventListener('dblclick', () => onSelect?.([c.id], { focus: true }));
    return e;
  }

  async function paintMedia(c, host) {
    if (c.type === 'video' && c.assetId) {
      const th = await videoThumbs(project, c.assetId); if (!host.isConnected) return;
      const w = c.dur * pps; const cv = h('canvas', { width: Math.min(4000, Math.max(1, Math.round(w))), height: 40 }); const x = cv.getContext('2d');
      const fw = th.w * (40 / th.h); for (let px = 0; px < w; px += fw) { const srcT = (c.in || 0) + (px / pps) * (c.speed || 1); const idx = clamp(Math.floor((srcT / th.duration) * th.frames.length), 0, th.frames.length - 1); x.drawImage(th.frames[idx], px, 0, fw, 40); }
      host.append(cv);
      waveInto(c, host, 18);
    } else if (c.type === 'image' && c.assetId) {
      const url = await project.assets.url(c.assetId); if (url && host.isConnected) host.style.backgroundImage = `url(${url})`;
    } else if (c.type === 'audio' && c.assetId) waveInto(c, host, 38);
  }
  async function waveInto(c, host, hgt) {
    const wf = await waveform(project, c.assetId); if (!wf || !host.isConnected) return;
    const w = Math.min(4000, Math.max(1, Math.round(c.dur * pps))); const cv = h('canvas.tl-wave', { width: w, height: hgt }); const x = cv.getContext('2d'); x.fillStyle = 'rgba(255,255,255,.75)';
    for (let px = 0; px < w; px++) { const srcT = (c.in || 0) + (px / pps) * (c.speed || 1); const i = Math.floor((srcT / wf.duration) * wf.peaks.length); const v = wf.peaks[i] || 0; const hh = Math.max(1, v * hgt * 0.95); x.fillRect(px, (hgt - hh) / 2, 1, hh); }
    host.append(cv);
  }

  /* ---------- Clip drag / trim ---------- */
  function snapPoints(excludeIds) {
    const s = seq(); const pts = [0, engine.time, ...(s.markers || []).map((m) => m.t)];
    for (const c of s.clips) if (!excludeIds.includes(c.id)) pts.push(c.start, clipEnd(c));
    return pts;
  }
  function snap(t, pts) { const thr = 8 / pps; let best = t, d = thr; for (const p of pts) { const dd = Math.abs(p - t); if (dd < d) { d = dd; best = p; } } return best; }

  /** Source length in seconds of a video or audio clip's file (Infinity for pictures, titles…), filled in once probed. */
  const srcLens = new Map();
  function srcLen(cl) {
    if (cl.type !== 'video' && cl.type !== 'audio') return Infinity;
    if (!srcLens.has(cl.assetId)) { srcLens.set(cl.assetId, Infinity); const a = project.assets.get(cl.assetId); probeMedia(project, a || { id: cl.assetId, type: cl.type }).then((m) => { if (m?.duration) srcLens.set(cl.assetId, m.duration); }).catch(() => { }); }
    return srcLens.get(cl.assetId);
  }
  /** How far (in timeline seconds) a clip's end can grow before its file runs out. */
  const roomAfter = (cl) => (srcLen(cl) - (cl.in || 0)) / (cl.speed || 1) - cl.dur;
  const neighbors = (cl) => { const list = trackClips(seq(), cl.track); return { prev: list.find((x) => x !== cl && Math.abs(clipEnd(x) - cl.start) < 0.05), next: list.find((x) => x !== cl && Math.abs(x.start - clipEnd(cl)) < 0.05) }; };
  const snapshot = (cl) => ({ start: cl.start, dur: cl.dur, in: cl.in || 0, track: cl.track });

  function clipPointer(ev, c, tr, e) {
    if (ev.button !== 0) return; ev.stopPropagation();
    const s = seq(); if (tr.locked) { select([c.id]); return; }
    const handle = ev.target.classList.contains('tl-handle') ? (ev.target.classList.contains('l') ? 'l' : 'r') : null;
    if (tool === 'blade') { const r = e.getBoundingClientRect(); const t = snap(c.start + (ev.clientX - r.left) / pps, snapPoints([c.id])); seqCtx.edit('Cut clip', (sq) => { const cl = sq.clips.find((x) => x.id === c.id); if (!cl) return; for (const p of ev.altKey ? [cl] : linkGroup(sq, cl)) if (t > p.start + 0.03 && t < clipEnd(p) - 0.03) splitClip(sq, p, t); }); return; }
    const grp = ev.altKey ? [c.id] : linkGroup(s, c).map((x) => x.id); // linked clips are picked together; Alt picks one
    if (ev.shiftKey) { const cur = new Set(s.selection || []); const on = !cur.has(c.id); for (const id of grp) on ? cur.add(id) : cur.delete(id); select([...cur]); return; }
    if (ev.altKey ? (s.selection || []).join() !== c.id : !(s.selection || []).includes(c.id)) select(grp);
    srcLen(c); const nb = neighbors(c); if (nb.prev) srcLen(nb.prev); if (nb.next) srcLen(nb.next);
    // what this drag does
    let op = handle ? 'trim' : 'move';
    if (handle && tool === 'ripple') op = 'ripple';
    else if (handle && tool === 'roll' && (handle === 'l' ? nb.prev : nb.next)) op = 'roll';
    else if (!handle && tool === 'slip' && (c.type === 'video' || c.type === 'audio')) op = 'slip';
    else if (!handle && tool === 'slide') op = 'slide';
    const labels = { trim: 'Trim clip', move: 'Move clip', ripple: 'Ripple trim', roll: 'Roll edit', slip: 'Slip clip', slide: 'Slide clip' };
    const ids = handle || op !== 'move' ? [c.id] : [...(s.selection || [c.id])];
    const orig = new Map(ids.map((id) => { const x = s.clips.find((cc) => cc.id === id); return [id, snapshot(x)]; }));
    // a plain trim also trims linked clips whose edge lines up with this one (within a frame), e.g. synced sound
    const edgeOf = (x) => (handle === 'l' ? x.start : clipEnd(x));
    // a slip moves linked clips' sources the same way, so a synced pair stays in sync (Alt: just this clip)
    const slips = op === 'slip' && !ev.altKey ? linkGroup(s, c).slice(1).map((x) => [x, { in: x.in || 0, cam: x.sync?.cam ? [...x.sync.cam] : null }]) : [];
    const slip0 = { in: c.in || 0, cam: c.sync?.cam ? [...c.sync.cam] : null };
    const partners = op === 'trim' && !ev.altKey ? linkGroup(s, c).slice(1).filter((x) => Math.abs(edgeOf(x) - edgeOf(c)) <= 1 / (s.fps || 30) + 1e-6).map((x) => (srcLen(x), [x, snapshot(x)])) : [];
    const sameGroup = ids.length > 1 && ids.every((id) => linkGroup(s, c).some((x) => x.id === id));
    const later = op === 'ripple' ? trackClips(s, c.track).filter((x) => x !== c && x.start >= clipEnd(c) - 0.001).map((x) => [x, x.start]) : [];
    const oc = snapshot(c), op_ = nb.prev && snapshot(nb.prev), on = nb.next && snapshot(nb.next);
    const pts = snapPoints(ids.concat(op === 'roll' || op === 'slide' ? [nb.prev?.id, nb.next?.id].filter(Boolean) : [])); let moved = false; const maxDur = () => srcLen(c);
    const lanesRect = () => [...lanes.querySelectorAll('.tl-row')].map((r) => ({ id: r.dataset.track, rect: r.getBoundingClientRect(), kind: s.tracks.find((t) => t.id === r.dataset.track)?.kind }));
    const rows = lanesRect(); const sp = c.speed || 1;
    dragHelper(ev, (dx, dy, mev) => {
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      if (!moved) { seqCtx.history.checkpoint(labels[op], { merge: false }); moved = true; }
      const dt = dx / pps;
      if (op === 'ripple' && handle === 'r') {
        const nd = clamp(snap(oc.start + oc.dur + dt, pts) - oc.start, 0.1, (srcLen(c) - oc.in) / sp); const d = nd - oc.dur;
        c.dur = nd; for (const [x, st] of later) x.start = st + d;
        showTip(`Ripple ${d >= 0 ? '+' : '−'}${seqTimecode(seq(), Math.abs(d))}`, mev.clientX, mev.clientY);
      } else if (op === 'ripple') { // head: the clip keeps its place, its start in the file moves, later clips follow
        const d = clamp(dt, -oc.in / sp, oc.dur - 0.1);
        c.in = oc.in + d * sp; c.dur = oc.dur - d; c.start = oc.start; for (const [x, st] of later) x.start = st - d;
        showTip(`Ripple ${d <= 0 ? '+' : '−'}${seqTimecode(seq(), Math.abs(d))}`, mev.clientX, mev.clientY);
      } else if (op === 'roll') {
        const left = handle === 'r' ? c : nb.prev, right = handle === 'r' ? nb.next : c; const ol = handle === 'r' ? oc : op_, or = handle === 'r' ? on : oc;
        const cut = ol.start + ol.dur; const rs = right.speed || 1, ls = left.speed || 1;
        const lo = Math.max(0.1 - ol.dur, -or.in / rs), hi = Math.min(or.dur - 0.1, (srcLen(left) - ol.in) / ls - ol.dur);
        const d = clamp(snap(cut + dt, pts) - cut, lo, Math.max(lo, hi));
        left.dur = ol.dur + d; right.start = or.start + d; right.in = or.in + d * rs; right.dur = or.dur - d;
        showTip(`Roll ${d >= 0 ? '+' : '−'}${seqTimecode(seq(), Math.abs(d))}`, mev.clientX, mev.clientY);
      } else if (op === 'slip') {
        c.in = clamp(oc.in - dt * sp, 0, Math.max(0, srcLen(c) - oc.dur * sp));
        const d = c.in - oc.in;
        for (const [x, ox] of slips) x.in = Math.max(0, ox.in + d * ((x.speed || 1) / sp));
        for (const [x, ox] of [[c, slip0], ...slips]) {
          if (!ox.cam) continue; const v = s.clips.find((y) => y.id === x.sync.clip), o = v === c ? slip0 : slips.find(([y]) => y === v)?.[1];
          if (v && o) x.sync = { ...x.sync, cam: [ox.cam[0] + (v.in - o.in), ox.cam[1] + (v.in - o.in)] };
        }
        showTip(`Starts at ${seqTimecode(seq(), c.in)} in the file`, mev.clientX, mev.clientY);
      } else if (op === 'slide') {
        const list = trackClips(s, c.track); const before = list.filter((x) => x !== c && x !== nb.prev && clipEnd(x) <= oc.start + 0.05), after = list.filter((x) => x !== c && x !== nb.next && x.start >= oc.start + oc.dur - 0.05);
        let lo = nb.prev ? Math.max(0.1 - op_.dur, -oc.start) : -(oc.start - Math.max(0, ...before.map(clipEnd)));
        let hi = nb.next ? on.dur - 0.1 : Math.min(...after.map((x) => x.start), Infinity) - (oc.start + oc.dur);
        if (nb.prev) hi = Math.min(hi, roomAfter({ ...nb.prev, dur: op_.dur, in: op_.in }));
        if (nb.next) lo = Math.max(lo, -on.in / (nb.next.speed || 1));
        let d = dt; const sn = snap(oc.start + d, pts) - oc.start, sne = snap(oc.start + oc.dur + d, pts) - oc.start - oc.dur; d = Math.abs(sn - d) <= Math.abs(sne - d) ? sn : sne;
        d = clamp(d, lo, Math.max(lo, hi));
        c.start = oc.start + d; if (nb.prev) nb.prev.dur = op_.dur + d;
        if (nb.next) { const ns = nb.next.speed || 1; nb.next.start = on.start + d; nb.next.in = on.in + d * ns; nb.next.dur = on.dur - d; }
        showTip(`Slide ${d >= 0 ? '+' : '−'}${seqTimecode(seq(), Math.abs(d))}`, mev.clientX, mev.clientY);
      } else if (handle === 'l') {
        const o = orig.get(c.id); let ns = snap(o.start + dt, pts); ns = clamp(ns, Math.max(0, o.start - o.in / (c.speed || 1)), o.start + o.dur - 0.1);
        c.in = o.in + (ns - o.start) * (c.speed || 1); c.dur = o.dur - (ns - o.start); c.start = ns;
        for (const [x, ox] of partners) { const sp2 = x.speed || 1; const d = clamp(ns - o.start, -ox.in / sp2, ox.dur - 0.1); x.start = ox.start + d; x.in = ox.in + d * sp2; x.dur = ox.dur - d; }
      } else if (handle === 'r') {
        const o = orig.get(c.id); let ne = snap(o.start + o.dur + dt, pts); let nd = Math.max(0.1, ne - o.start);
        if (isFinite(maxDur())) nd = Math.min(nd, (maxDur() - o.in) / (c.speed || 1)); c.dur = nd;
        for (const [x, ox] of partners) { let xd = Math.max(0.1, ox.dur + (nd - o.dur)); const L = srcLen(x); if (isFinite(L)) xd = Math.min(xd, (L - ox.in) / (x.speed || 1)); x.dur = xd; }
      } else {
        const o0 = orig.get(c.id); let ns = o0.start + dt; const sn = snap(ns, pts); const sne = snap(ns + o0.dur, pts) - o0.dur;
        ns = Math.abs(sn - ns) <= Math.abs(sne - ns) ? sn : sne; const shift = Math.max(-Math.min(...[...orig.values()].map((o) => o.start)), ns - o0.start);
        // vertical: move to the row under the pointer if compatible
        const hit = rows.find((r) => mev.clientY >= r.rect.top && mev.clientY < r.rect.bottom);
        const kindOf = (cl) => (cl.type === 'audio' ? 'audio' : 'video');
        for (const id of ids) { const cl = s.clips.find((x) => x.id === id); const o = orig.get(id); cl.start = Math.max(0, o.start + shift); if ((ids.length === 1 || (sameGroup && cl === c)) && hit && hit.kind === kindOf(cl) && !s.tracks.find((t) => t.id === hit.id)?.locked) cl.track = hit.id; }
      }
      render(); onChange?.('drag');
    }, () => { showTip(null); if (moved) seqCtx.changed('move'); else onSelect?.(seq().selection || []); });
  }

  /* ---------- Volume lines ---------- */
  function volumeLine(c) {
    const W = Math.max(4, c.dur * pps); const host = h('div.tl-vol');
    const kfs = c.keyframes?.volume || [];
    const pts = []; for (let x = 0; x <= W + 3; x += 3) { const xx = Math.min(W, x); pts.push(`${xx.toFixed(1)},${((1 - volPos(evalProp(c, 'volume', xx / pps, c.volume ?? 1))) * 100).toFixed(2)}`); }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', `0 0 ${W} 100`); svg.setAttribute('preserveAspectRatio', 'none'); svg.classList.add('tl-vol-svg');
    for (const cls of ['tl-vol-hit', 'tl-vol-line']) { const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); pl.setAttribute('points', pts.join(' ')); pl.setAttribute('class', cls); pl.setAttribute('vector-effect', 'non-scaling-stroke'); svg.append(pl); }
    host.append(svg);
    kfs.forEach((k, i) => host.append(h('div.tl-vol-kf', { dataset: { i }, style: { left: k.t * pps + 'px', top: (1 - volPos(k.v)) * 100 + '%' } })));
    host.addEventListener('pointerdown', (ev) => volPointer(ev, c, host));
    host.addEventListener('dblclick', (ev) => {
      ev.stopPropagation(); const r = host.getBoundingClientRect(); const kf = ev.target.closest('.tl-vol-kf');
      if (kf) { const k = (c.keyframes?.volume || [])[+kf.dataset.i]; if (k) seqCtx.edit('Remove volume point', (sq) => { const cl = sq.clips.find((x) => x.id === c.id); removeKeyframe(cl, 'volume', k.t); }); return; }
      const t = clamp((ev.clientX - r.left) / pps, 0, c.dur);
      seqCtx.edit('Add volume point', (sq) => { const cl = sq.clips.find((x) => x.id === c.id); setKeyframe(cl, 'volume', t, evalProp(cl, 'volume', t, cl.volume ?? 1), 'linear'); });
    });
    return host;
  }
  function volPointer(ev, c, host) {
    if (ev.button !== 0) return;
    const onLine = ev.target.closest('.tl-vol-kf, .tl-vol-hit'); if (!onLine) return; // the rest of the clip still moves it
    ev.stopPropagation(); ev.preventDefault();
    const r = host.getBoundingClientRect(); const kfEl = ev.target.closest('.tl-vol-kf'); const list = c.keyframes?.volume || []; // measure before select() redraws the timeline
    if (!(seq().selection || []).includes(c.id)) select(ev.altKey ? [c.id] : linkGroup(seq(), c).map((x) => x.id));
    const k = kfEl ? list[+kfEl.dataset.i] : null; const i = kfEl ? +kfEl.dataset.i : -1;
    const startPos = (y) => 1 - (y - r.top) / r.height;
    const o = { vol: c.volume ?? 1, kfs: list.map((x) => ({ ...x })) }; let moved = false;
    const p0 = startPos(ev.clientY);
    dragHelper(ev, (dx, dy, mev) => {
      if (!moved && Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      if (!moved) { seqCtx.history.checkpoint(k ? 'Move volume point' : 'Change volume', { merge: false }); moved = true; }
      const fine = mev.shiftKey ? 0.25 : 1; const dp = (startPos(mev.clientY) - p0) * fine;
      if (k) { // a point: time between its neighbors, value up and down
        const kk = c.keyframes.volume[i]; const lo = i > 0 ? o.kfs[i - 1].t + 1 / 30 : 0, hi = i < o.kfs.length - 1 ? o.kfs[i + 1].t - 1 / 30 : c.dur;
        kk.t = clamp(o.kfs[i].t + dx / pps, lo, Math.max(lo, hi)); kk.v = posVol(clamp(volPos(o.kfs[i].v) + dp, 0, 1)); showTip(dbText(kk.v), mev.clientX, mev.clientY);
      } else if (o.kfs.length) { // the line with points: move all points together
        c.keyframes.volume.forEach((kk, j) => { kk.v = posVol(clamp(volPos(o.kfs[j].v) + dp, 0, 1)); }); showTip(dbText(evalProp(c, 'volume', (mev.clientX - r.left) / pps, 1)), mev.clientX, mev.clientY);
      } else { c.volume = posVol(clamp(volPos(o.vol) + dp, 0, 1)); showTip(dbText(c.volume), mev.clientX, mev.clientY); }
      render(); onChange?.('volume');
    }, () => { showTip(null); if (moved) seqCtx.changed('volume'); });
  }

  /* ---------- Edits at the playhead and In / Out points ---------- */
  /** Clips the Q / W keys act on: the selected clips under the playhead, or else every clip under it on unlocked tracks. */
  function targetsAt(t) {
    const s = seq(); const under = s.clips.filter((c) => c.start < t - 0.01 && clipEnd(c) > t + 0.01 && !s.tracks.find((x) => x.id === c.track)?.locked);
    const sel = under.filter((c) => (s.selection || []).includes(c.id)); return sel.length ? sel : under;
  }
  /** Q: cut from each clip's start to the playhead; W: from the playhead to its end. Later clips on the track move up. */
  function rippleToPlayhead(which) {
    const t = engine.time; const ids = targetsAt(t).map((c) => c.id); if (!ids.length) return false;
    let newT = t;
    seqCtx.edit(which === 'head' ? 'Ripple trim start' : 'Ripple trim end', (sq) => {
      for (const id of ids) {
        const c = sq.clips.find((x) => x.id === id); const end = clipEnd(c);
        const cut = which === 'head' ? t - c.start : end - t;
        const later = sq.clips.filter((x) => x.track === c.track && x !== c && x.start >= end - 0.001);
        if (which === 'head') {
          c.in = (c.in || 0) + cut * (c.speed || 1); c.dur -= cut; newT = Math.min(newT, c.start);
          for (const k of Object.keys(c.keyframes || {})) c.keyframes[k] = c.keyframes[k].map((kf) => ({ ...kf, t: kf.t - cut })).filter((kf) => kf.t >= -0.001);
          c.transitionIn = null;
        } else { c.dur -= cut; for (const k of Object.keys(c.keyframes || {})) c.keyframes[k] = c.keyframes[k].filter((kf) => kf.t <= c.dur + 0.001); }
        for (const x of later) x.start = Math.max(0, x.start - cut);
      }
    });
    if (which === 'head') engine.seek(newT);
    return true;
  }
  function setInOut(which, t = engine.time) {
    seqCtx.edit(which === 'in' ? 'Set In point' : which === 'out' ? 'Set Out point' : 'Clear In and Out', (sq) => {
      if (which === 'clear') { delete sq.inPoint; delete sq.outPoint; return; }
      if (which === 'in') { sq.inPoint = t; if (sq.outPoint != null && sq.outPoint <= t) delete sq.outPoint; }
      else { sq.outPoint = t; if (sq.inPoint != null && sq.inPoint >= t) delete sq.inPoint; }
    });
  }
  /** Remove the In–Out range from every unlocked track and close the gap. */
  function liftRange() {
    const s = seq(); if (s.inPoint == null || s.outPoint == null) return false;
    const a = s.inPoint, b = s.outPoint;
    seqCtx.edit('Remove In to Out', (sq) => { rippleRemoveRange(sq, sq.tracks.filter((t) => !t.locked).map((t) => t.id), a, b); delete sq.outPoint; });
    engine.seek(a); return true;
  }
  function rulerMenu(e) {
    const t = (() => { const r = scroll.getBoundingClientRect(); return tOf(e.clientX - r.left + scroll.scrollLeft); })(); const s = seq(); const io = s.inPoint != null && s.outPoint != null;
    contextMenu(e, [
      { label: 'Set In point here', icon: 'arrow-right-from-line', shortcut: 'I', onClick: () => setInOut('in', t) },
      { label: 'Set Out point here', icon: 'arrow-left-to-line', shortcut: 'O', onClick: () => setInOut('out', t) },
      { label: 'Clear In and Out', shortcut: 'X', disabled: s.inPoint == null && s.outPoint == null, onClick: () => setInOut('clear') },
      '-',
      { label: 'Remove In to Out and close the gap', icon: 'scissors', disabled: !io, onClick: liftRange },
      { label: 'Add marker here', icon: 'flag', onClick: () => seqCtx.edit('Add marker', (sq) => { (sq.markers ||= []).push({ t, label: 'Marker' }); }) },
    ]);
  }

  function select(ids) { seq().selection = ids; render(); onSelect?.(ids); }

  /* ---------- Ruler & playhead ---------- */
  function drawRuler() {
    const w = Math.max(scroll.clientWidth, 200); const dpr = devicePixelRatio || 1; const hgt = 26;
    ruler.width = w * dpr; ruler.height = hgt * dpr; ruler.style.width = w + 'px'; ruler.style.height = hgt + 'px';
    const x = ruler.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hgt);
    const css = getComputedStyle(el); x.fillStyle = css.getPropertyValue('--text-3') || '#888'; x.strokeStyle = css.getPropertyValue('--line-2') || '#444';
    // Ticks fall on frames and read in timecode, so they agree with the playhead at any frame rate (at 23.976 a
    // timecode second is 1.001 real seconds).
    const left = scroll.scrollLeft, fps = seq().fps || 30, base = Math.round(fps);
    const cands = [1, 2, 5, 10, Math.round(base / 2), base, 2 * base, 5 * base, 10 * base, 15 * base, 30 * base, 60 * base, 120 * base, 300 * base, 600 * base];
    const major = cands.find((f) => (f / fps) * pps >= 80) || 1200 * base;
    const minor = [5, 4, 3, 2].map((d) => major / d).find((m) => Number.isInteger(m)) || 1, per = Math.round(major / minor);
    x.font = '10.5px Inter, sans-serif';
    for (let k = Math.max(0, Math.floor((tOf(left + HEAD_W) * fps) / minor)); ; k++) {
      const t = (k * minor) / fps, px = xOf(t) - left - HEAD_W; if (px >= w) break; if (px < 0) continue;
      const isMajor = k % per === 0;
      x.beginPath(); x.moveTo(px + 0.5, isMajor ? 10 : 18); x.lineTo(px + 0.5, hgt); x.stroke();
      if (isMajor) { const tc = seqTimecode(seq(), t); x.fillText(major % base === 0 ? tc.replace(/[:;]\d+$/, '') : tc, px + 4, 10); }
    }
    for (const m of seq().markers || []) { const px = xOf(m.t) - left - HEAD_W; x.fillStyle = '#f7b93e'; x.beginPath(); x.moveTo(px - 5, 0); x.lineTo(px + 5, 0); x.lineTo(px, 8); x.fill(); }
    // In and Out points: a band with brackets
    const s = seq(); const ip = s.inPoint, op = s.outPoint;
    if (ip != null || op != null) {
      const a = xOf(ip ?? 0) - left - HEAD_W, b = op != null ? xOf(op) - left - HEAD_W : w;
      x.fillStyle = 'rgba(77,163,255,.22)'; x.fillRect(a, 16, b - a, hgt - 16); x.fillStyle = '#4da3ff';
      if (ip != null) { x.fillRect(a, 12, 2, hgt - 12); x.fillRect(a, hgt - 2, 6, 2); x.fillRect(a, 12, 6, 2); }
      if (op != null) { x.fillRect(b - 2, 12, 2, hgt - 12); x.fillRect(b - 6, hgt - 2, 6, 2); x.fillRect(b - 6, 12, 6, 2); }
    }
    rangeEl.style.display = ip != null && op != null ? '' : 'none';
    if (ip != null && op != null) { rangeEl.style.left = xOf(ip) + 'px'; rangeEl.style.width = (op - ip) * pps + 'px'; }
  }
  function setTime(t, autoscroll = true) {
    playhead.style.transform = `translateX(${xOf(t)}px)`; timeLabel.textContent = seqTimecode(seq(), t);
    if (autoscroll) { const x = xOf(t); if (x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = x - HEAD_W - 40; else if (x < scroll.scrollLeft + HEAD_W) scroll.scrollLeft = Math.max(0, x - HEAD_W - 40); }
  }
  const seekAt = (clientX) => { const r = scroll.getBoundingClientRect(); const t = tOf(clientX - r.left + scroll.scrollLeft); engine.seek(Math.min(t, engine.duration() || t), { exact: false }); };
  rulerRow.addEventListener('pointerdown', (e) => { if (e.button !== 0 || e.target.closest('.tl-corner')) return; seekAt(e.clientX); dragHelper(e, (dx, dy, mev) => seekAt(mev.clientX)); });
  rulerRow.addEventListener('contextmenu', (e) => { if (e.target.closest('.tl-corner')) return; e.preventDefault(); rulerMenu(e); });
  lanes.addEventListener('pointerdown', (e) => { if (e.target.closest('.tl-clip, .tl-track-head, .tl-add-row')) return; select([]); seekAt(e.clientX); });
  scroll.addEventListener('scroll', () => drawRuler());
  scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = scroll.getBoundingClientRect(); const tAt = tOf(e.clientX - r.left + scroll.scrollLeft); pps = clamp(pps * Math.exp(-e.deltaY * 0.003), 4, 800); render(); scroll.scrollLeft = xOf(tAt) - (e.clientX - r.left); }
  }, { passive: false });
  const ro = new ResizeObserver(() => { inner.style.width = totalW() + 'px'; drawRuler(); }); ro.observe(scroll);

  return {
    el, render, setTime, select, setTool, rippleToPlayhead, setInOut, liftRange,
    get tool() { return tool; },
    get pps() { return pps; },
    zoom(f) { pps = clamp(pps * f, 4, 800); render(); setTime(engine.time); },
    fit() { const d = Math.max(5, engine.duration()); pps = clamp((scroll.clientWidth - HEAD_W - 40) / d, 4, 800); render(); },
  };
}

export const TL_CSS = `
.tl { display: flex; flex-direction: row; height: 100%; min-height: 0; background: var(--bg-1); user-select: none; position: relative; }
.tl-scroll { flex: 1; overflow: auto; position: relative; min-height: 0; min-width: 0; }
.tl-tools { flex: none; width: 36px; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 4px 0; background: var(--bg-2); border-right: 1px solid var(--line); overflow-y: auto; }
.tl-tools .btn.active { background: rgba(var(--accent-rgb), .18); color: var(--accent); }
.tl-tools-sep { width: 20px; height: 1px; background: var(--line); margin: 4px 0; flex: none; }
.tl-tip { position: absolute; display: none; z-index: 20; pointer-events: none; background: var(--bg-5, #2a2f3a); color: var(--text); border: 1px solid var(--line-2); border-radius: 6px; padding: 3px 8px; font: 600 11.5px var(--mono); white-space: nowrap; box-shadow: var(--shadow-sm); }
.tl[data-tool="ripple"] .tl-handle, .tl[data-tool="roll"] .tl-handle { cursor: col-resize; }
.tl[data-tool="ripple"] .tl-handle { background: rgba(255,214,77,.18); }
.tl[data-tool="roll"] .tl-handle { background: rgba(77,163,255,.2); }
.tl[data-tool="slip"] .tl-clip { cursor: ew-resize; }
.tl[data-tool="slide"] .tl-clip { cursor: move; }
.tl[data-tool="blade"] .tl-clip { cursor: crosshair; }
.tl-range { position: absolute; top: 26px; bottom: 0; background: rgba(77,163,255,.06); border-left: 1px solid rgba(77,163,255,.5); border-right: 1px solid rgba(77,163,255,.5); pointer-events: none; z-index: 1; }
.tl-vol { position: absolute; inset: 2px 0; pointer-events: none; z-index: 2; }
.tl-vol-svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.tl-vol-line { fill: none; stroke: #ffd84d; stroke-width: 1.5; pointer-events: none; }
.tl-vol-hit { fill: none; stroke: transparent; stroke-width: 10; pointer-events: stroke; cursor: ns-resize; }
.tl-vol-kf { position: absolute; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%; background: #ffd84d; border: 1px solid #000; pointer-events: auto; cursor: move; }
.tl-vol-kf:hover { transform: scale(1.3); }
.tl-inner { position: relative; min-height: 100%; }
.tl-ruler-row { position: sticky; top: 0; z-index: 6; display: flex; height: 26px; background: var(--bg-2); border-bottom: 1px solid var(--line); cursor: col-resize; }
.tl-corner { position: sticky; left: 0; z-index: 7; width: ${HEAD_W}px; flex: none; background: var(--bg-2); border-right: 1px solid var(--line); display: flex; align-items: center; padding: 0 10px; font: 600 12px var(--mono); color: var(--text); cursor: default; }
.tl-ruler-wrap { position: sticky; left: ${HEAD_W}px; flex: none; }
.tl-ruler { display: block; }
.tl-lanes { position: relative; }
.tl-row { display: flex; height: 58px; border-bottom: 1px solid var(--line); position: relative; }
.tl-row.audio { height: 48px; }
.tl-row.drop { background: rgba(var(--accent-rgb), .08); }
.tl-row.locked .tl-lane { background-image: repeating-linear-gradient(45deg, transparent 0 8px, rgba(255,255,255,.02) 8px 16px); }
.tl-track-head { position: sticky; left: 0; z-index: 4; width: ${HEAD_W}px; flex: none; background: var(--bg-2); border-right: 1px solid var(--line); display: flex; flex-direction: column; justify-content: center; gap: 2px; padding: 4px 6px 4px 10px; }
.tl-track-name { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--text-2); white-space: nowrap; overflow: hidden; }
.tl-track-btns { display: flex; gap: 0; }
.tl-track-btns .btn { width: 24px; height: 22px; }
.tl-lane { position: relative; flex: 1; }
.tl-clip { position: absolute; top: 4px; bottom: 4px; border-radius: 6px; background: color-mix(in srgb, var(--c) 55%, #000 45%); border: 1px solid color-mix(in srgb, var(--c) 80%, #fff 0%); overflow: hidden; cursor: grab; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.tl-clip.sel { outline: 2px solid #fff; outline-offset: -1px; z-index: 2; }
.tl-clip.muted { opacity: .6; }
.tl-clip-media { position: absolute; inset: 0; background-size: auto 100%; background-repeat: repeat-x; opacity: .9; display: flex; flex-direction: column; }
.tl-clip-media canvas { display: block; }
.tl-clip-media .tl-wave { position: absolute; bottom: 0; left: 0; opacity: .8; }
.tl-clip.video .tl-clip-media .tl-wave { background: rgba(0,0,0,.35); }
.tl-clip-label { position: absolute; left: 6px; top: 3px; right: 6px; display: flex; gap: 5px; align-items: center; font-size: 11px; font-weight: 600; color: #fff; text-shadow: 0 1px 2px rgba(0,0,0,.8); white-space: nowrap; overflow: hidden; pointer-events: none; }
.tl-clip-label span { overflow: hidden; text-overflow: ellipsis; }
.tl-clip-label em { font-style: normal; background: rgba(0,0,0,.4); padding: 0 4px; border-radius: 4px; }
.tl-fx { background: rgba(255,255,255,.22); padding: 0 4px; border-radius: 4px; font-size: 10px; }
.tl-link { display: inline-flex; align-items: center; opacity: .85; flex: none; }
.tl-handle { position: absolute; top: 0; bottom: 0; width: 8px; cursor: ew-resize; z-index: 3; }
.tl-handle.l { left: 0; } .tl-handle.r { right: 0; }
.tl-clip:hover .tl-handle { background: rgba(255,255,255,.25); }
.tl-trans { position: absolute; left: 0; top: 0; bottom: 0; background: linear-gradient(90deg, rgba(255,255,255,.45), rgba(255,255,255,0)); pointer-events: none; }
.tl-kf { position: absolute; bottom: 4px; width: 8px; height: 8px; margin-left: -4px; background: #ffd84d; transform: rotate(45deg); border: 1px solid #000; }
.tl-playhead { position: absolute; top: 0; bottom: 0; left: 0; width: 0; z-index: 8; pointer-events: none; }
.tl-playhead::after { content: ''; position: absolute; top: 0; bottom: 0; left: -1px; width: 2px; background: #ff4d5e; }
.tl-playhead-cap { position: sticky; top: 0; width: 14px; height: 14px; margin-left: -7px; background: #ff4d5e; clip-path: polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%); }
.tl-add-row { display: flex; gap: 8px; padding: 8px 10px; position: sticky; left: 0; width: max-content; }
.tl-add { display: inline-flex; align-items: center; gap: 4px; border: 1px dashed var(--line-2); background: transparent; color: var(--text-3); border-radius: 6px; padding: 3px 8px; font-size: 11.5px; }
.tl-add:hover { color: var(--text); border-color: var(--line-3); }
`;
