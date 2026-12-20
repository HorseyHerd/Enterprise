// Timeline UI shared by Enterprise Video and Enterprise Effects.
import { h, clear, fmtTime, clamp, drag as dragHelper, uid } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { iconBtn, contextMenu } from '../../core/ui.js';
import { clipEnd, trackClips, videoThumbs, waveform, makeClip, findGap, probeMedia } from './sequence.js';

const HEAD_W = 158;
const TYPE_COLOR = { video: '#3b6fd8', image: '#2e9e7a', audio: '#2f8f5b', text: '#a855f7', color: '#64748b', particles: '#d97706', adjustment: '#e11d48' };

export function createTimeline({ seqCtx, engine, project, mode = 'video', onSelect, onContext, onDropAsset, onChange }) {
  let pps = 60; // pixels per second
  const ruler = h('canvas.tl-ruler');
  const rulerRow = h('div.tl-ruler-row', h('div.tl-corner', h('span.tl-time')), h('div.tl-ruler-wrap', ruler));
  const lanes = h('div.tl-lanes');
  const playhead = h('div.tl-playhead', h('div.tl-playhead-cap'));
  const inner = h('div.tl-inner', rulerRow, lanes, playhead);
  const scroll = h('div.tl-scroll', inner);
  const el = h('div', { class: 'tl tl-' + mode }, scroll);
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
    const label = c.name || (c.type === 'text' ? (c.text?.content || 'Text').split('\n')[0] : c.type === 'color' ? 'Color' : c.type === 'particles' ? 'Particles: ' + (c.particles?.kind || '') : c.type === 'adjustment' ? 'Adjustment' : project.assets.get(c.assetId)?.name || c.type);
    const fxCount = (c.effects || []).length + (c.color && Object.entries(c.color).some(([k, v]) => v && !k.endsWith('Tint')) ? 1 : 0);
    const e = h('div', { class: 'tl-clip ' + c.type + (sel ? ' sel' : '') + (c.muted ? ' muted' : ''), dataset: { id: c.id }, style: { left: c.start * pps + 'px', width: Math.max(4, c.dur * pps) + 'px', '--c': TYPE_COLOR[c.type] || '#555' } },
      h('div.tl-clip-media'),
      h('div.tl-clip-label', c.type === 'text' ? icon('type', 11) : null, h('span', label), c.speed && c.speed !== 1 ? h('em', c.speed + '×') : null, fxCount ? h('span.tl-fx', 'fx') : null, c.mask?.assetId ? h('span.tl-fx', 'AI') : null),
      c.transitionIn && c.transitionIn.type !== 'none' ? h('div.tl-trans', { style: { width: c.transitionIn.dur * pps + 'px' }, title: 'Transition: ' + c.transitionIn.type }) : null,
      h('div.tl-handle.l'), h('div.tl-handle.r'));
    if (mode === 'effects') {
      const kfs = Object.values(c.keyframes || {}).flat();
      for (const k of kfs) e.append(h('div.tl-kf', { style: { left: k.t * pps + 'px' } }));
    }
    paintMedia(c, e.querySelector('.tl-clip-media'));
    e.addEventListener('pointerdown', (ev) => clipPointer(ev, c, tr, e));
    e.addEventListener('contextmenu', (ev) => { ev.preventDefault(); if (!(s.selection || []).includes(c.id)) select([c.id]); onContext?.(c, ev); });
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

  function clipPointer(ev, c, tr, e) {
    if (ev.button !== 0) return; ev.stopPropagation();
    const s = seq(); if (tr.locked) { select([c.id]); return; }
    const handle = ev.target.classList.contains('tl-handle') ? (ev.target.classList.contains('l') ? 'l' : 'r') : null;
    if (ev.shiftKey) { const cur = new Set(s.selection || []); cur.has(c.id) ? cur.delete(c.id) : cur.add(c.id); select([...cur]); return; }
    if (!(s.selection || []).includes(c.id)) select([c.id]);
    const ids = handle ? [c.id] : [...(s.selection || [c.id])];
    const orig = new Map(ids.map((id) => { const x = s.clips.find((cc) => cc.id === id); return [id, { start: x.start, dur: x.dur, in: x.in || 0, track: x.track }]; }));
    const pts = snapPoints(ids); let moved = false; let maxDur = Infinity;
    if (handle && (c.type === 'video' || c.type === 'audio')) { const a = project.assets.get(c.assetId); probeMedia(project, a || { id: c.assetId, type: c.type }).then((m) => { maxDur = m.duration; }); }
    const lanesRect = () => [...lanes.querySelectorAll('.tl-row')].map((r) => ({ id: r.dataset.track, rect: r.getBoundingClientRect(), kind: s.tracks.find((t) => t.id === r.dataset.track)?.kind }));
    const rows = lanesRect();
    dragHelper(ev, (dx, dy, mev) => {
      if (!moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
      if (!moved) { seqCtx.history.checkpoint(handle ? 'Trim clip' : 'Move clip', { merge: false }); moved = true; }
      const dt = dx / pps;
      if (handle === 'l') {
        const o = orig.get(c.id); let ns = snap(o.start + dt, pts); ns = clamp(ns, Math.max(0, o.start - o.in / (c.speed || 1)), o.start + o.dur - 0.1);
        c.in = o.in + (ns - o.start) * (c.speed || 1); c.dur = o.dur - (ns - o.start); c.start = ns;
      } else if (handle === 'r') {
        const o = orig.get(c.id); let ne = snap(o.start + o.dur + dt, pts); let nd = Math.max(0.1, ne - o.start);
        if (isFinite(maxDur)) nd = Math.min(nd, (maxDur - o.in) / (c.speed || 1)); c.dur = nd;
      } else {
        const o0 = orig.get(c.id); let ns = o0.start + dt; const sn = snap(ns, pts); const sne = snap(ns + o0.dur, pts) - o0.dur;
        ns = Math.abs(sn - ns) <= Math.abs(sne - ns) ? sn : sne; const shift = Math.max(-Math.min(...[...orig.values()].map((o) => o.start)), ns - o0.start);
        // vertical: move to the row under the pointer if compatible
        const hit = rows.find((r) => mev.clientY >= r.rect.top && mev.clientY < r.rect.bottom);
        const kindOf = (cl) => (cl.type === 'audio' ? 'audio' : 'video');
        for (const id of ids) { const cl = s.clips.find((x) => x.id === id); const o = orig.get(id); cl.start = Math.max(0, o.start + shift); if (ids.length === 1 && hit && hit.kind === kindOf(cl) && !s.tracks.find((t) => t.id === hit.id)?.locked) cl.track = hit.id; }
      }
      render(); onChange?.('drag');
    }, () => { if (moved) seqCtx.changed('move'); else onSelect?.(seq().selection || []); });
  }

  function select(ids) { seq().selection = ids; render(); onSelect?.(ids); }

  /* ---------- Ruler & playhead ---------- */
  function drawRuler() {
    const w = Math.max(scroll.clientWidth, 200); const dpr = devicePixelRatio || 1; const hgt = 26;
    ruler.width = w * dpr; ruler.height = hgt * dpr; ruler.style.width = w + 'px'; ruler.style.height = hgt + 'px';
    const x = ruler.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hgt);
    const css = getComputedStyle(el); x.fillStyle = css.getPropertyValue('--text-3') || '#888'; x.strokeStyle = css.getPropertyValue('--line-2') || '#444';
    const left = scroll.scrollLeft; const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]; const major = steps.find((s) => s * pps >= 80) || 600; const minor = major / 5;
    x.font = '10.5px Inter, sans-serif';
    const t0 = Math.floor(tOf(left + HEAD_W) / minor) * minor;
    for (let t = t0; xOf(t) - left < w + HEAD_W; t += minor) {
      const px = xOf(t) - left - HEAD_W; if (px < 0) continue; const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      x.beginPath(); x.moveTo(px + 0.5, isMajor ? 10 : 18); x.lineTo(px + 0.5, hgt); x.stroke();
      if (isMajor) x.fillText(fmtTime(t).replace(/\.\d+$/, major < 1 ? fmtTime(t).match(/\.\d+$/)?.[0] || '' : ''), px + 4, 10);
    }
    for (const m of seq().markers || []) { const px = xOf(m.t) - left - HEAD_W; x.fillStyle = '#f7b93e'; x.beginPath(); x.moveTo(px - 5, 0); x.lineTo(px + 5, 0); x.lineTo(px, 8); x.fill(); }
  }
  function setTime(t, autoscroll = true) {
    playhead.style.transform = `translateX(${xOf(t)}px)`; timeLabel.textContent = fmtTime(t, seq().fps);
    if (autoscroll) { const x = xOf(t); if (x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = x - HEAD_W - 40; else if (x < scroll.scrollLeft + HEAD_W) scroll.scrollLeft = Math.max(0, x - HEAD_W - 40); }
  }
  const seekAt = (clientX) => { const r = scroll.getBoundingClientRect(); const t = tOf(clientX - r.left + scroll.scrollLeft); engine.seek(Math.min(t, engine.duration() || t), { exact: false }); };
  rulerRow.addEventListener('pointerdown', (e) => { if (e.target.closest('.tl-corner')) return; seekAt(e.clientX); dragHelper(e, (dx, dy, mev) => seekAt(mev.clientX)); });
  lanes.addEventListener('pointerdown', (e) => { if (e.target.closest('.tl-clip, .tl-track-head, .tl-add-row')) return; select([]); seekAt(e.clientX); });
  scroll.addEventListener('scroll', () => drawRuler());
  scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = scroll.getBoundingClientRect(); const tAt = tOf(e.clientX - r.left + scroll.scrollLeft); pps = clamp(pps * Math.exp(-e.deltaY * 0.003), 4, 800); render(); scroll.scrollLeft = xOf(tAt) - (e.clientX - r.left); }
  }, { passive: false });
  const ro = new ResizeObserver(() => { inner.style.width = totalW() + 'px'; drawRuler(); }); ro.observe(scroll);

  return {
    el, render, setTime, select,
    get pps() { return pps; },
    zoom(f) { pps = clamp(pps * f, 4, 800); render(); setTime(engine.time); },
    fit() { const d = Math.max(5, engine.duration()); pps = clamp((scroll.clientWidth - HEAD_W - 40) / d, 4, 800); render(); },
  };
}

export const TL_CSS = `
.tl { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--bg-1); user-select: none; }
.tl-scroll { flex: 1; overflow: auto; position: relative; min-height: 0; }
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
