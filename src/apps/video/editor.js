// Core of Enterprise Video and Enterprise Effects: preview, transport, media library, timeline and
// clip operations. Both apps open the same sequence, so switching between them carries everything over.
import { h, clear, injectCSS, fmtTime, clamp, isTyping, mod, uid, rafThrottle, drag as dragHelper } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, segmented, dropdown, contextMenu, modal, toast, emptyState, splitter, spinner, toggle } from '../../core/ui.js';
import { Engine, TEXT_STYLES } from './engine.js';
import { createTimeline, TL_CSS, TRIM_TOOLS } from './timeline.js';
const TOOL_KEYS = Object.fromEntries(TRIM_TOOLS.map((t) => [t.key.toLowerCase(), t.id]));
import { sequenceContext, makeClip, findGap, splitClip, rippleDelete, clipEnd, probeMedia, evalProp, hasKeyframes, setKeyframe, relink } from './sequence.js';
import { placeMatrix } from './compositor.js';
import { EDITOR_CSS } from './editor-css.js';
import { createScopes, SCOPES_CSS } from './scopes.js';
import { seqTimecode, parseTimecode, frameAt, frameTime, projectRateFor, rateLabel, sameRate } from './rates.js';
import { followVideo } from './sound-sync.js';
import { proxiesOn, setProxiesOn, proxyState, proxyOf, makeProxy, cancelProxy, removeProxy, onProxyChange, wantsProxy } from './proxies.js';

export async function createEditor(ctx, mode) {
  injectCSS('timeline', TL_CSS); injectCSS('editor', EDITOR_CSS); injectCSS('scopes', SCOPES_CSS);
  const { project, shell, platform } = ctx;
  let seqCtx = sequenceContext(project);
  const preview = h('canvas.ed-canvas');
  const overlay = h('canvas.ed-overlay');
  const previewBox = h('div.ed-preview-box', preview, overlay);
  const previewArea = h('div.ed-preview', previewBox);
  let engine = new Engine(preview, seqCtx, project); engine.useProxies = proxiesOn();
  let clipboard = null; let tool = 'select';
  let inspectorInput = false, softDirty = false; // see renderInspector()

  const E = { // shared editor API used by panels
    mode, ctx, get seqCtx() { return seqCtx; }, get seq() { return seqCtx.seq; }, get engine() { return engine; },
    selected: () => seqCtx.seq.clips.filter((c) => (seqCtx.seq.selection || []).includes(c.id)),
    primary: () => { const s = seqCtx.seq; return s.clips.find((c) => c.id === (s.selection || [])[0]) || null; },
    edit: (label, fn, opts) => seqCtx.edit(label, fn, inspectorInput ? { merge: true, ...opts, soft: true } : opts),
    refresh: () => { syncSize(); timeline.render(); engine.requestRender(); renderInspector(); },
    addAsset, addText, addGenerated, splitAtPlayhead, deleteSelected, select: (ids) => timeline.select(ids),
    setTool: (t) => { tool = t; overlayDraw(); updateEmpty(); E.onTool?.(t); },
    get tool() { return tool; }, frameBlob, toast,
  };

  /* ---------- Transport ---------- */
  const playBtn = button({ icon: 'play', variant: 'primary', title: 'Play / pause (Space)', onClick: () => engine.toggle(), cls: 'ed-play' });
  // Timecode (hours:minutes:seconds:frames at the project's frame rate). Click it to type where to jump.
  const tcH = h('span.ed-tc-h.zero', '00:'), tcRest = h('span', '00:00:00');
  const timeEl = h('span.ed-time', { title: 'Timecode. Click to type one to jump to (or +12 / -12 frames from here).' }, tcH, tcRest);
  const durEl = h('span.ed-dur', '/ 00:00:00:00');
  const showTime = (t) => { const s = seqTimecode(seqCtx.seq, t, true); tcH.textContent = s.slice(0, 3); tcH.classList.toggle('zero', s.startsWith('00:')); tcRest.textContent = s.slice(3); };
  const showDur = () => { durEl.textContent = '/ ' + seqTimecode(seqCtx.seq, engine.duration(), true); };
  timeEl.addEventListener('click', () => {
    if (timeEl.querySelector('input')) return;
    const was = seqTimecode(seqCtx.seq, engine.time, true);
    const inp = h('input.ed-time-input', { value: was, spellcheck: false, 'aria-label': 'Go to timecode' });
    let done = false;
    const finish = (go) => {
      if (done) return; done = true;
      const t = go ? parseTimecode(inp.value, seqCtx.seq, engine.time) : null;
      timeEl.replaceChildren(tcH, tcRest);
      if (go && t == null && inp.value.trim() && inp.value.trim() !== was) toast('Type a timecode like 01:02:03:04, or +12 to move 12 frames.', { kind: 'warn' });
      if (t != null) { engine.pause(); engine.seek(Math.min(t, Math.max(engine.duration(), t))); }
      showTime(engine.time);
    };
    inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); });
    inp.addEventListener('blur', () => finish(true));
    timeEl.replaceChildren(inp); inp.focus(); inp.select();
  });
  const quality = select({ options: [{ value: '1', label: 'Full quality' }, { value: '0.5', label: 'Half (smooth)' }, { value: '0.25', label: 'Quarter (fastest)' }], value: '0.5', onChange: (v) => { engine.applySize(+v); fitPreview(); engine.requestRender(); }, cls: 'ed-quality', title: 'Preview quality' });
  const scopes = createScopes(E);
  const scopesBtn = iconBtn('activity', 'Scopes: waveform, RGB parade, vectorscope and histogram', () => scopes.toggle(), { size: 'sm', cls: 'ed-scopes-btn' });
  scopes.onToggle = (on) => { scopesBtn.classList.toggle('active', on); };
  const loopBtn = iconBtn('repeat', 'Loop playback (between the In and Out points when they are set)', () => { engine.loop = !engine.loop; loopBtn.classList.toggle('active', engine.loop); }, { size: 'sm' });
  const transport = h('div.ed-transport',
    iconBtn('skip-back', 'Go to start (Home)', () => engine.seek(0), { size: 'sm', cls: 'ed-skip' }),
    iconBtn('chevron-left', 'Previous frame (←)', () => step(-1), { size: 'sm' }), playBtn,
    iconBtn('chevron-right', 'Next frame (→)', () => step(1), { size: 'sm' }),
    iconBtn('skip-forward', 'Go to end (End)', () => engine.seek(engine.duration()), { size: 'sm', cls: 'ed-skip' }),
    h('div.ed-timebox', timeEl, durEl), h('div.spacer'), loopBtn, scopesBtn, quality,
    iconBtn('camera', 'Save this frame to the media library', () => saveFrame(), { size: 'sm' }),
    iconBtn('maximize', 'Full-screen preview', () => previewArea.requestFullscreen?.(), { size: 'sm' }));
  const step = (n) => { engine.pause(); const fps = seqCtx.seq.fps || 30; engine.seek(frameTime(Math.max(0, frameAt(engine.time, fps) + n), fps)); };

  /* ---------- Layout ---------- */
  const left = h('aside.app-side.ed-left');
  const right = h('aside.app-side.right.ed-right');
  const inspector = h('div.ed-inspector');
  right.append(inspector);
  const toolbar = h('div.app-toolbar.ed-toolbar');
  const tlWrap = h('div.ed-timeline');
  const tlResizer = h('div.resizer.y');
  const centerCol = h('div.ed-center', h('div.ed-preview-col', h('div.ed-preview-row', previewArea, scopes.el), transport));
  if (localStorage.getItem('enterprise.scopes.on') === '1') scopes.show();
  const upper = h('div.ed-upper', left, h('div.resizer'), centerCol, h('div.resizer'), right);
  const el = h('div', { class: 'ed ed-' + mode }, toolbar, upper, tlResizer, tlWrap);
  splitter(tlResizer, tlWrap, { side: 'top', min: 140, max: 700, storeKey: 'ed-tl-' + mode });
  splitter(upper.children[1], left, { side: 'right', min: 200, max: 480, storeKey: 'ed-left-' + mode });
  splitter(upper.children[3], right, { side: 'left', min: 240, max: 520, storeKey: 'ed-right-' + mode });

  const timeline = createTimeline({
    seqCtx, engine, project, mode,
    onSelect: (ids, o) => { renderInspector(); overlayDraw(); if (o?.focus) E.onFocusClip?.(E.primary()); },
    onContext: (c, e) => contextMenu(e, clipMenu(c)),
    onDropAsset: (id, track, t) => addAsset(id, { track, start: t }),
    onChange: () => engine.requestRender(),
  });
  tlWrap.append(timeline.el);

  /* ---------- Engine events ---------- */
  engine.on((ev) => {
    if (ev.type === 'time' || ev.type === 'frame') { showTime(engine.time); if (ev.type === 'time') timeline.setTime(engine.time, engine.playing); seqCtx.seq.playhead = engine.time; overlayDraw(); }
    if (ev.type === 'frame') scopes.onFrame();
    if (ev.type === 'time') E.onTime?.(engine.time);
    if (ev.type === 'play') { clear(playBtn).append(icon('pause', 16)); }
    if (ev.type === 'pause' || ev.type === 'ended') { clear(playBtn).append(icon('play', 16)); }
  });
  // the project size can change (settings, Smart reframe, undo): keep the engine and the preview box in step
  let sizeKey = '';
  const syncSize = () => { const s = seqCtx.seq; const k = s.w + 'x' + s.h; if (k === sizeKey) return; sizeKey = k; engine.applySize(); fitPreview(); };
  const onSeqChange = (reason, opts) => { if (shell.current !== mode) return; syncSize(); showDur(); showTime(engine.time); if (reason !== 'drag') timeline.render(); engine.requestRender(); if (opts?.soft) softDirty = true; else renderInspector(); updateEmpty(); overlayDraw(); E.onSeqChange?.(reason, opts); };
  let unsub = seqCtx.on(onSeqChange);

  /* ---------- Preview sizing & on-canvas transform ---------- */
  function fitPreview() {
    const r = previewArea.getBoundingClientRect(); const s = seqCtx.seq; if (!r.width) return;
    const sc = Math.min((r.width - 24) / s.w, (r.height - 24) / s.h); const w = Math.max(1, s.w * sc), hh = Math.max(1, s.h * sc);
    for (const c of [preview, overlay]) { c.style.width = w + 'px'; c.style.height = hh + 'px'; }
    previewBox.style.width = w + 'px'; previewBox.style.height = hh + 'px';
    const ow = Math.round(w * devicePixelRatio), oh = Math.round(hh * devicePixelRatio);
    if (overlay.width !== ow || overlay.height !== oh) { overlay.width = ow; overlay.height = oh; } // resizing clears it
    overlayDraw();
  }
  new ResizeObserver(fitPreview).observe(previewArea);
  const overlayDraw = rafThrottle(() => {
    const x = overlay.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, overlay.width, overlay.height);
    if (tool !== 'select' && tool !== 'move') { E.drawToolOverlay?.(x, overlay); return; }
    E.drawUnder?.(x, overlay); // e.g. camera track points in Effects
    const c = E.primary(); const s = seqCtx.seq; if (!c || c.type === 'audio' || engine.time < c.start || engine.time >= clipEnd(c)) return;
    const L = layerGeom(c); if (!L) return;
    const k = overlay.width / s.w;
    const post = c.follow ? engine.followPost(c, engine.time) : null;
    if (post) {
      // Pinned to a tracked surface: outline where it really is (in perspective). Drag to move it on the surface.
      const r = (L.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r), cyd = s.h - L.cy;
      x.save(); x.strokeStyle = '#4fd1ff'; x.lineWidth = 2; x.setLineDash([8, 6]); x.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => {
        const lx = (a * L.w) / 2, ly = (b * L.h) / 2; const X = L.cx + lx * cos - ly * sin, Y = cyd + lx * sin + ly * cos;
        const w = post[2] * X + post[5] * (s.h - Y) + post[8]; const px = (post[0] * X + post[3] * (s.h - Y) + post[6]) / w, py = s.h - (post[1] * X + post[4] * (s.h - Y) + post[7]) / w;
        if (i) x.lineTo(px * k, py * k); else x.moveTo(px * k, py * k);
      });
      x.closePath(); x.stroke(); x.restore(); return;
    }
    x.save(); x.scale(k, k); x.translate(L.cx, s.h - L.cy); x.rotate((L.rot * Math.PI) / 180);
    x.strokeStyle = '#4fd1ff'; x.lineWidth = 2 / k; x.setLineDash([8 / k, 6 / k]); x.strokeRect(-L.w / 2, -L.h / 2, L.w, L.h); x.setLineDash([]);
    const perCss = s.w / (overlay.width / devicePixelRatio); const hs = 5 * perCss, ry = rotHandleY(L, perCss);
    x.strokeStyle = '#4fd1ff'; x.lineWidth = 1.5 * perCss; x.beginPath(); x.moveTo(0, -L.h / 2); x.lineTo(0, ry); x.stroke();
    x.fillStyle = '#fff'; x.strokeStyle = '#1b6fa8';
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { x.fillRect(a * L.w / 2 - hs, b * L.h / 2 - hs, hs * 2, hs * 2); x.strokeRect(a * L.w / 2 - hs, b * L.h / 2 - hs, hs * 2, hs * 2); }
    x.beginPath(); x.arc(0, ry, hs * 1.2, 0, Math.PI * 2); x.fill(); x.stroke();
    x.restore();
  });
  /** Local y of the rotate handle: above the box, or just inside it when above would be off the preview. */
  function rotHandleY(L, perCss) {
    const s = seqCtx.seq; const r = (L.rot * Math.PI) / 180; const out = -L.h / 2 - 28 * perCss;
    const wx = L.cx - out * Math.sin(r), wy = s.h - L.cy + out * Math.cos(r);
    return wx < 0 || wx > s.w || wy < 0 || wy > s.h ? -L.h / 2 + 28 * perCss : out;
  }
  /** Which on-preview handle is under a point (sequence pixels): 'scale', 'rotate' or null. */
  function handleAt(c, p) {
    const L = layerGeom(c); if (!L) return null; const s = seqCtx.seq; const perCss = s.w / overlay.getBoundingClientRect().width;
    const cx = L.cx, cy = s.h - L.cy, r = (L.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    const at = (lx, ly) => ({ x: cx + lx * cos - ly * sin, y: cy + lx * sin + ly * cos });
    const near = (q) => Math.hypot(p.x - q.x, p.y - q.y) < 12 * perCss;
    if (near(at(0, rotHandleY(L, perCss)))) return 'rotate';
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) if (near(at((a * L.w) / 2, (b * L.h) / 2))) return 'scale';
    return null;
  }
  /** The clip's box on the preview as it looks now (keyframes, animations and wiggle included). */
  function layerGeom(c) {
    const s = seqCtx.seq; const lt = localNow(c); const tr = engine.clipTransform(c, lt);
    if (c.type === 'text') { return textBox(c, tr); }
    const z = engine.layerSize(c, lt);
    const { rect } = placeMatrix({ sw: z.sw, sh: z.sh, transform: tr, fit: z.fit, crop: c.crop }, s.w, s.h); return rect;
  }
  const localNow = (c) => clamp(engine.time - c.start, 0, c.dur);
  /** Position, size and turn before animations, at the playhead (keyframed values where there are keyframes). */
  const baseTransform = (c) => { const lt = localNow(c), b = c.transform || {}; return { x: evalProp(c, 'transform.x', lt, b.x || 0), y: evalProp(c, 'transform.y', lt, b.y || 0), scale: evalProp(c, 'transform.scale', lt, b.scale ?? 1), rotation: evalProp(c, 'transform.rotation', lt, b.rotation || 0) }; };
  /** Change a transform value: sets a keyframe at the playhead when that value is animated. */
  const putTransform = (c, k, v) => { c.transform ||= { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }; if (hasKeyframes(c, 'transform.' + k)) setKeyframe(c, 'transform.' + k, localNow(c), v); else c.transform[k] = v; };
  E.putTransform = putTransform; E.layerGeom = (c) => layerGeom(c);
  function textBox(c, tr = c.transform || {}) {
    const s = seqCtx.seq; const t = c.text || {}; const cx0 = document.createElement('canvas').getContext('2d'); const size = (t.size || 96) * (s.h / 1080);
    cx0.font = `${t.weight || 700} ${size}px Inter, sans-serif`; const lines = String(t.content || '').split('\n'); const w = Math.max(...lines.map((l) => cx0.measureText(t.upper ? l.toUpperCase() : l).width), 40) + size * 0.6; const hh = lines.length * size * 1.18 + size * 0.4;
    const align = t.align || 'center'; const px = (t.x ?? (align === 'center' ? 0.5 : align === 'right' ? 0.93 : 0.07)) * s.w; const py = (t.y ?? 0.5) * s.h;
    const cx = (align === 'center' ? px : align === 'right' ? px - w / 2 : px + w / 2) + (tr.x || 0); const cyDown = py + (tr.y || 0);
    return { cx, cy: s.h - cyDown, w: w * (tr.scale ?? 1), h: hh * (tr.scale ?? 1), rot: tr.rotation || 0 };
  }
  overlay.addEventListener('pointerdown', (e) => {
    if (tool !== 'select' && tool !== 'move') { E.onPreviewPointer?.(e, toSeq(e)); return; }
    if (E.onPreviewPointerSelect?.(e, toSeq(e))) return; // e.g. dragging a mask point in Effects
    const c = E.primary(); if (!c || c.type === 'audio') return;
    const s = seqCtx.seq; const k = s.w / overlay.getBoundingClientRect().width; const t0 = baseTransform(c);
    const p0 = toSeq(e); const handle = c.follow ? null : handleAt(c, p0); const L = layerGeom(c); const center = L ? { x: L.cx, y: s.h - L.cy } : p0;
    let started = false;
    dragHelper(e, (dx, dy, ev) => {
      if (!started) { seqCtx.history.checkpoint(handle === 'scale' ? 'Resize on preview' : handle === 'rotate' ? 'Rotate on preview' : 'Move on preview', { merge: false }); started = true; }
      c.transform ||= { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
      const p = toSeq(ev);
      if (handle === 'scale') { const d0 = Math.hypot(p0.x - center.x, p0.y - center.y) || 1; putTransform(c, 'scale', clamp(Math.round(t0.scale * (Math.hypot(p.x - center.x, p.y - center.y) / d0) * 1000) / 1000, 0.05, 20)); }
      else if (handle === 'rotate') { let r = (t0.rotation || 0) + ((Math.atan2(p.y - center.y, p.x - center.x) - Math.atan2(p0.y - center.y, p0.x - center.x)) * 180) / Math.PI; r = ((r + 540) % 360) - 180; if (ev.shiftKey) r = Math.round(r / 15) * 15; putTransform(c, 'rotation', Math.round(r * 10) / 10); }
      else if (ev.shiftKey) putTransform(c, 'scale', clamp(t0.scale * Math.exp(-dy * 0.005), 0.05, 20));
      else { putTransform(c, 'x', Math.round(t0.x + dx * k)); putTransform(c, 'y', Math.round(t0.y + dy * k)); }
      engine.requestRender(); overlayDraw();
    }, () => { if (started) { seqCtx.changed('transform'); } });
  });
  overlay.addEventListener('pointermove', (e) => {
    if (tool !== 'select' && tool !== 'move') { overlay.style.cursor = E.toolCursor?.(tool) || 'crosshair'; if (!e.buttons) E.onPreviewHover?.(toSeq(e), e); return; }
    if (e.buttons) return; const hov = E.onPreviewHoverSelect?.(toSeq(e)); if (hov) { overlay.style.cursor = hov; return; }
    const c = E.primary(); const hnd = c && c.type !== 'audio' && !c.follow ? handleAt(c, toSeq(e)) : null;
    overlay.style.cursor = hnd === 'scale' ? 'nwse-resize' : hnd === 'rotate' ? 'grab' : c && c.type !== 'audio' ? 'move' : '';
  });
  overlay.addEventListener('pointerleave', () => E.onPreviewHover?.(null));
  overlay.addEventListener('dblclick', () => { const c = E.primary(); if (c?.type === 'text') focusTextEditor(); });
  overlay.addEventListener('contextmenu', (e) => { e.preventDefault(); if (E.onPreviewContext) return E.onPreviewContext(e); const c = E.primary(); if (c) contextMenu(e, clipMenu(c)); });
  overlay.addEventListener('wheel', (e) => { const c = E.primary(); if (!c || !e.altKey) return; e.preventDefault(); seqCtx.edit('Scale', () => { putTransform(c, 'scale', clamp(baseTransform(c).scale * Math.exp(-e.deltaY * 0.002), 0.05, 20)); }, { merge: true }); }, { passive: false });
  const toSeq = (e) => { const r = overlay.getBoundingClientRect(); const s = seqCtx.seq; return { x: ((e.clientX - r.left) / r.width) * s.w, y: ((e.clientY - r.top) / r.height) * s.h }; };
  E.toSeq = toSeq; E.redrawOverlay = () => overlayDraw();

  /* ---------- Clip operations ---------- */
  async function addAsset(assetId, { track, start, props = {} } = {}) {
    const a = project.assets.get(assetId); if (!a) return;
    const s = seqCtx.seq; const info = await probeMedia(project, a);
    const type = a.type === 'audio' ? 'audio' : a.type === 'video' ? 'video' : a.type === 'image' ? 'image' : null; if (!type) { toast('That file type cannot go on the timeline.', { kind: 'warn' }); return; }
    const kind = type === 'audio' ? 'audio' : 'video';
    let tr = s.tracks.find((t) => t.id === track && t.kind === kind) || s.tracks.find((t) => t.kind === kind && !t.locked && t.id !== 't1');
    const dur = type === 'image' ? 5 : info.duration;
    let st = start ?? (s.clips.length ? engine.time : 0);
    st = findGap(s, tr.id, st, dur);
    const c = makeClip(type, { track: tr.id, start: st, dur, assetId, name: a.name.replace(/\.\w+$/, ''), fit: 'contain', ...props });
    // The first video on an empty timeline sets the project's size and frame rate, so the edit matches the footage.
    const match = !s.clips.length && type === 'video' && info.w && info.h ? { w: Math.round(info.w / 2) * 2, h: Math.round(info.h / 2) * 2, fps: projectRateFor(info.fps) || s.fps } : null;
    const changed = match && (match.w !== s.w || match.h !== s.h || !sameRate(match.fps, s.fps));
    seqCtx.edit('Add clip', (sq) => { if (match) Object.assign(sq, match); sq.clips.push(c); sq.selection = [c.id]; });
    if (changed) toast(`The project now matches this clip: ${match.w} × ${match.h} at ${rateLabel(match.fps)} frames per second. You can change that in Project settings, shown when no clip is selected.`, { kind: 'info', ms: 6000 });
    if (!engine.playing) engine.seek(st + 0.001);
    return c;
  }
  function addText(styleId = 'title', props = {}) {
    const st = TEXT_STYLES.find((x) => x.id === styleId) || TEXT_STYLES[0]; const s = seqCtx.seq;
    const tr = s.tracks.find((t) => t.id === 't1') || s.tracks.find((t) => t.kind === 'video');
    const start = findGap(s, tr.id, engine.time, 4);
    const c = makeClip('text', { track: tr.id, start, dur: props.dur || 4, text: { content: props.content || (styleId === 'lower' ? 'Your Name' : 'Your title'), ...st.text, ...(props.text || {}) }, anim: { in: styleId === 'caption' ? 'none' : 'fade', out: styleId === 'caption' ? 'none' : 'fade', inDur: 0.5, outDur: 0.4 }, fit: 'none' });
    seqCtx.edit('Add text', (sq) => { sq.clips.push(c); sq.selection = [c.id]; });
    engine.seek(start + 0.6);
    if (props.focus !== false) focusTextEditor(true);
    return c;
  }
  /** Put the cursor in the selected title's text box (selectAll: replace the placeholder as you type). */
  function focusTextEditor(selectAll = false) {
    requestAnimationFrame(() => { const ta = inspector.querySelector('textarea.ed-text-input'); if (!ta) return; ta.focus({ preventScroll: false }); ta.scrollIntoView({ block: 'nearest' }); if (selectAll) ta.select(); else ta.setSelectionRange(ta.value.length, ta.value.length); });
  }
  function addGenerated(type, props = {}) {
    const s = seqCtx.seq; const tr = props.track ? s.tracks.find((t) => t.id === props.track) : s.tracks.find((t) => t.kind === 'video' && t.id === 'v2') || s.tracks.find((t) => t.kind === 'video');
    const start = findGap(s, tr.id, props.start ?? engine.time, props.dur || 5);
    const c = makeClip(type, { track: tr.id, start, dur: 5, fit: 'fill', ...props });
    seqCtx.edit('Add ' + type, (sq) => { sq.clips.push(c); sq.selection = [c.id]; }); engine.seek(start + 0.05); return c;
  }
  function splitAtPlayhead() {
    const t = engine.time; const s = seqCtx.seq; let targets = E.selected().filter((c) => t > c.start && t < clipEnd(c));
    if (!targets.length) targets = s.clips.filter((c) => t > c.start && t < clipEnd(c) && !s.tracks.find((tr) => tr.id === c.track)?.locked);
    if (!targets.length) { toast('Move the playhead over a clip to split it.'); return; }
    seqCtx.edit('Split', (sq) => { const news = targets.map((c) => splitClip(sq, c, t)).filter(Boolean); sq.selection = news.map((c) => c.id); });
  }
  function deleteSelected(ripple = false) {
    const ids = [...(seqCtx.seq.selection || [])]; if (!ids.length) return;
    seqCtx.edit(ripple ? 'Ripple delete' : 'Delete', (sq) => { if (ripple) rippleDelete(sq, ids); else sq.clips = sq.clips.filter((c) => !ids.includes(c.id)); sq.selection = []; });
  }
  function duplicateSelected() {
    const sel = E.selected(); if (!sel.length) return;
    seqCtx.edit('Duplicate', (sq) => {
      // linked clips (video + synced sound) are copied together and keep the same distance, so they stay in sync
      const ids = new Map(), shift = new Map();
      const news = sel.map((c) => { const n = JSON.parse(JSON.stringify(c)); n.id = uid('clip'); ids.set(c.id, n.id); const k = c.link || c.id; if (!shift.has(k)) shift.set(k, findGap(sq, c.track, clipEnd(c), c.dur) - c.start); n.start = c.start + shift.get(k); return n; });
      relink(news, ids);
      for (const n of news) n.start = findGap(sq, n.track, n.start, n.dur);
      sq.clips.push(...news); sq.selection = news.map((n) => n.id);
    });
  }
  function copySel() { clipboard = JSON.parse(JSON.stringify(E.selected())); if (clipboard.length) toast(`Copied ${clipboard.length} clip${clipboard.length > 1 ? 's' : ''}`, { ms: 1200 }); }
  function pasteClips() {
    if (!clipboard?.length) return; const base = Math.min(...clipboard.map((c) => c.start));
    seqCtx.edit('Paste', (sq) => { const ids = new Map(); const news = clipboard.map((c) => { const n = JSON.parse(JSON.stringify(c)); n.id = uid('clip'); ids.set(c.id, n.id); n.start = findGap(sq, n.track, engine.time + (c.start - base), n.dur); return n; }); relink(news, ids); sq.clips.push(...news); sq.selection = news.map((n) => n.id); });
  }
  function setSpeed(c, sp) { seqCtx.edit('Speed', (sq) => { const srcLen = c.dur * (c.speed || 1); c.speed = sp; c.dur = srcLen / sp; followVideo(sq, c); }); }
  async function frameBlob(t = engine.time) {
    const was = engine.quality; if (was !== 1) { engine.applySize(1); }
    await engine.seek(t); const b = await engine.comp.snapshot('image/png');
    if (was !== 1) { engine.applySize(was); engine.requestRender(); }
    return b;
  }
  async function saveFrame() { const b = await frameBlob(); await project.assets.add(b, { name: `Frame ${fmtTime(engine.time).replace(/[:.]/g, '-')}.png` }); toast('Frame saved to the media library', { kind: 'ok' }); renderMedia(); }
  async function editFrameInPhoto() { const t = engine.time; const b = await frameBlob(t); const c = E.primary(); shell.send('photo', { kind: 'video-frame', blob: b, name: 'Frame at ' + fmtTime(t), source: { app: mode === 'effects' ? 'effects' : 'video', time: t, clipId: c?.id || null } }); }
  /** A frame edited in Photo comes back, in whichever app sent it: as a 2-second freeze (the video splits at the frame)
   *  or as an overlay on that frame. */
  function receiveFrame(p) {
    const s = E.seq; const t = p.source?.time ?? E.engine.time; const frame = 1 / s.fps;
    if (p.mode === 'freeze') {
      const base = s.clips.find((c) => c.id === p.source?.clipId) || s.clips.find((c) => c.type === 'video' && t >= c.start && t < clipEnd(c));
      E.edit('Insert edited frame', (sq) => {
        const tr = base ? base.track : sq.tracks.find((x) => x.kind === 'video').id; const dur = 2;
        if (base) { const right = splitClip(sq, base, t); for (const c of sq.clips) if (c.track === tr && c.start >= t - 1e-6 && c !== base) c.start += dur; void right; }
        const c = makeClip('image', { track: tr, start: t, dur, assetId: p.assetId, name: 'Edited frame', fit: 'contain' }); sq.clips.push(c); sq.selection = [c.id];
      });
    } else {
      E.edit('Overlay edited frame', (sq) => { const tr = sq.tracks.find((x) => x.id === 'v2') || sq.tracks.find((x) => x.kind === 'video'); const c = makeClip('image', { track: tr.id, start: findGap(sq, tr.id, t, frame), dur: Math.max(frame, 1 / 30), assetId: p.assetId, name: 'Edited frame', fit: 'contain' }); sq.clips.push(c); sq.selection = [c.id]; });
    }
    toast('Edited frame added to the timeline', { kind: 'ok' }); E.engine.seek(t + 0.001);
  }

  function clipMenu(c) {
    const items = [
      { label: 'Split at playhead', icon: 'scissors', shortcut: 'S', onClick: splitAtPlayhead },
      { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', onClick: duplicateSelected },
      { label: 'Copy', shortcut: 'Ctrl+C', onClick: copySel }, { label: 'Paste at playhead', shortcut: 'Ctrl+V', disabled: !clipboard, onClick: pasteClips },
      { label: 'Select the other clips', icon: 'contrast', shortcut: mode === 'video' ? 'Ctrl+Shift+I' : undefined, title: 'Invert the clip selection', disabled: seqCtx.seq.clips.length < 2, onClick: () => { const sel = new Set(seqCtx.seq.selection || []); timeline.select(seqCtx.seq.clips.filter((x) => !sel.has(x.id)).map((x) => x.id)); } },
      '-',
      c.type === 'video' || c.type === 'audio' ? { label: 'Speed', icon: 'gauge', submenu: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((sp) => ({ label: sp + '×', checked: (c.speed || 1) === sp, onClick: () => setSpeed(c, sp) })) } : null,
      c.type === 'video' || c.type === 'audio' ? { label: c.muted ? 'Unmute clip' : 'Mute clip audio', icon: c.muted ? 'volume-2' : 'volume-x', onClick: () => E.edit('Mute clip', () => { c.muted = !c.muted; }) } : null,
      { label: 'Transition in', icon: 'blend', submenu: ['none', 'fade', 'dissolve', 'dip', 'wipe-right', 'wipe-left', 'wipe-up', 'slide-left', 'slide-right', 'zoom', 'circle', 'pixel'].map((t) => ({ label: t === 'none' ? 'None' : t.replace('-', ' '), checked: (c.transitionIn?.type || 'none') === t, onClick: () => E.edit('Transition', () => { c.transitionIn = t === 'none' ? null : { type: t, dur: c.transitionIn?.dur || 0.6 }; }) })) },
      '-',
      c.type !== 'audio' ? { label: 'Edit this frame in Photo', icon: 'image', onClick: editFrameInPhoto } : null,
      mode === 'video' ? { label: 'Add effects in Effects', icon: 'wand-sparkles', onClick: () => shell.open('effects') } : { label: 'Cut and title in Video', icon: 'clapperboard', onClick: () => shell.open('video') },
      ...(E.extraClipMenu?.(c) || []),
      '-', { label: 'Delete', icon: 'trash-2', shortcut: 'Delete', danger: true, onClick: () => deleteSelected(false) },
      { label: 'Ripple delete', shortcut: 'Shift+Delete', danger: true, onClick: () => deleteSelected(true) },
    ];
    return items;
  }

  /* ---------- Media library (left panel, shared) ---------- */
  const mediaHost = h('div.ed-media');
  function renderMedia() {
    clear(mediaHost);
    const assets = project.assets.list().filter((a) => ['video', 'audio', 'image'].includes(a.type)).reverse(); tiles.clear();
    const proxySwitch = assets.some((a) => a.type === 'video' && (proxyOf(project, a.id) || proxyState(project, a.id)))
      ? toggle({ value: proxiesOn(), label: 'Proxies', title: 'Play the small copies of big videos while editing, for smooth playback. Export always uses the original files.', onChange: (v) => { setProxiesOn(v); toast(v ? 'The preview plays proxies where a video has one. Export still uses the originals.' : 'The preview plays the original files.', { ms: 3500 }); } }) : null;
    mediaHost.append(h('div.row', button({ label: 'Import media', icon: 'upload', variant: 'primary', size: 'sm', onClick: importMedia }), h('div.spacer'), proxySwitch, h('span.small.muted', assets.length + ' items')));
    if (!assets.length) { mediaHost.append(h('div.ed-media-empty', icon('film', 26), h('div', 'Drag videos, music and photos here, or click Import.'))); return; }
    const grid = h('div.ed-media-grid');
    for (const a of assets) {
      const tile = h('div.ed-tile', { draggable: true, dataset: { tip: a.name + ' · click to add at the playhead', asset: a.id }, onclick: () => addAsset(a.id), ondragstart: (e) => { e.dataTransfer.setData('application/x-enterprise-asset', a.id); e.dataTransfer.effectAllowed = 'copy'; }, oncontextmenu: (e) => contextMenu(e, [{ label: 'Add to timeline', icon: 'plus', onClick: () => addAsset(a.id) }, a.type === 'image' ? { label: 'Open in Photo', icon: 'image', onClick: () => shell.send('photo', { kind: 'asset', assetId: a.id }) } : null, ...(a.type === 'video' ? proxyMenu(a) : []), '-', { label: 'Remove from project', icon: 'trash-2', danger: true, onClick: () => project.assets.remove(a.id) }]) },
        h('div.ed-tile-thumb', icon(a.type === 'audio' ? 'music' : a.type === 'video' ? 'film' : 'image', 20)), h('div.ed-tile-name', a.name));
      if (a.type === 'video') { tile.append(h('div.ed-proxy-bar', h('i')), h('span.ed-proxy-badge', 'Proxy')); tiles.set(a.id, { tile, name: a.name }); paintProxy(a.id); }
      grid.append(tile);
      const thumb = tile.firstChild;
      if (a.type === 'image') project.assets.url(a.id).then((u) => { if (u) thumb.style.backgroundImage = `url(${u})`; thumb.textContent = ''; });
      if (a.type === 'video') import('./sequence.js').then(({ videoThumbs }) => videoThumbs(project, a.id, 1).then((t) => { if (!t.frames[0]) return; const c = document.createElement('canvas'); c.width = t.w; c.height = t.h; c.getContext('2d').drawImage(t.frames[0], 0, 0); thumb.style.backgroundImage = `url(${c.toDataURL('image/jpeg', 0.7)})`; thumb.textContent = ''; }).catch(() => { }));
    }
    mediaHost.append(grid);
  }
  /* ---------- Proxies (small copies of big videos for a smooth preview; export uses the originals) ---------- */
  const tiles = new Map(); // assetId -> { tile, name } of the media library's video tiles
  function paintProxy(id) {
    const t = tiles.get(id); if (!t) return; const st = proxyState(project, id); const pct = Math.round((st?.p || 0) * 100);
    t.tile.classList.toggle('has-proxy', st?.state === 'ready'); t.tile.classList.toggle('making-proxy', !!st && st.state !== 'ready');
    t.tile.querySelector('.ed-proxy-bar i').style.width = pct + '%';
    t.tile.dataset.tip = t.name + ' · click to add at the playhead' + (st?.state === 'ready' ? ' · has a proxy: the preview plays a small copy, export uses this original' : st?.state === 'making' ? ` · making a proxy (${pct}%)` : st ? ' · waiting to make its proxy' : '');
  }
  function proxyMenu(a) {
    const st = proxyState(project, a.id);
    return ['-',
      !st ? { label: 'Make proxy (smooth editing)', icon: 'zap', title: 'A small copy for smooth playback while editing; export always uses the original', onClick: () => startProxies([a.id]) } : null,
      st && st.state !== 'ready' ? { label: st.state === 'making' ? `Stop making the proxy (${Math.round(st.p * 100)}%)` : 'Stop: don’t make its proxy', icon: 'x', onClick: () => cancelProxy(a.id) } : null,
      st?.state === 'ready' ? { label: 'Remove proxy', icon: 'trash-2', onClick: () => removeProxy(project, a.id).then(() => toast('The proxy is removed; the preview plays the original.', { kind: 'ok' })) } : null,
      { label: 'Make proxies for all big videos', icon: 'zap', onClick: () => startProxies(null) }];
  }
  /** Make proxies for these assets (null: every video bigger than 1080p without one), telling how it went at the end. */
  async function startProxies(ids) {
    let list = ids;
    if (!list) { list = []; for (const a of project.assets.list('video')) if (await wantsProxy(project, a)) list.push(a.id); }
    list = list.filter((id) => !proxyState(project, id));
    if (!list.length) { toast(ids ? 'That video already has a proxy.' : 'Every video bigger than 1080p already has a proxy.', { kind: 'ok' }); return; }
    toast(`Making ${list.length === 1 ? 'a proxy' : list.length + ' proxies'} in the background. You can keep editing; the preview switches to each proxy when it is ready.`, { ms: 5000 });
    const res = await Promise.all(list.map((id) => makeProxy(project, id)));
    const ok = res.filter((r) => r.ok).length, bad = res.filter((r) => !r.ok && r.reason !== 'cancelled');
    if (ok) toast(`${ok === 1 ? 'The proxy is' : ok + ' proxies are'} ready. The preview plays ${ok === 1 ? 'it' : 'them'}; export still uses the original files.` + (res.some((r) => r.ok && r.hadAudio && !r.audio) ? ' One has no sound (this computer could not copy it), so that preview is silent.' : ''), { kind: 'ok', ms: 6000 });
    if (bad.length) toast(bad[0].reason, { kind: 'warn', ms: 9000 });
  }
  onProxyChange((id) => {
    engine.useProxies = proxiesOn(); engine.refreshProxies();
    const needSwitch = !mediaHost.querySelector('label.toggle') && [...tiles.keys()].some((k) => proxyState(project, k)); // the Proxies switch appears with the first proxy
    if (id == null || !tiles.has(id) || needSwitch) { if (shell.current === mode) renderMedia(); return; }
    paintProxy(id);
  });
  // offer proxies when big camera files come in (once per batch, in the editor that is open)
  const freshVideos = new Set(); let offerTimer = 0;
  ctx.bus.on('assets:changed', (rec) => {
    if (rec?.type !== 'video' || rec.internal || rec.removed || rec.meta?.proxy || Date.now() - (rec.created || 0) > 5000) return;
    freshVideos.add(rec.id); clearTimeout(offerTimer); offerTimer = setTimeout(offerProxies, 700);
  });
  async function offerProxies() {
    const ids = [...freshVideos]; freshVideos.clear(); if (shell.current !== mode) return;
    const big = []; for (const id of ids) { const a = project.assets.get(id); if (a && (await wantsProxy(project, a))) big.push(a); }
    if (!big.length) return;
    toast(`${big.length === 1 ? '“' + big[0].name + '” is' : big.length + ' videos are'} bigger than 1080p. Make proxies (small copies) so playback stays smooth while editing? Export always uses the originals.`, { ms: 15000, action: { label: 'Make proxies', onClick: () => startProxies(big.map((a) => a.id)) } });
  }
  async function importMedia() { const files = await platform.openFiles({ accept: 'video/*,audio/*,image/*', multiple: true }); for (const f of files) await project.assets.add(f); if (files.length) toast(`Imported ${files.length} file${files.length > 1 ? 's' : ''}`, { kind: 'ok' }); }
  ctx.bus.on('assets:changed', () => { if (shell.current === mode) renderMedia(); });

  /* ---------- Inspector hook ---------- */
  function renderInspector() { softDirty = false; clear(inspector); E.renderInspector?.(inspector); }
  // While someone types in a text box or drags a slider in the inspector, edits are "soft": the video updates
  // but the inspector is not rebuilt (rebuilding would take away the text cursor or the slider being dragged).
  // When they finish (the control fires "change": slider released, text box left), it is rebuilt once.
  inspector.addEventListener('input', () => { inspectorInput = true; }, true);
  inspector.addEventListener('input', () => { inspectorInput = false; });
  inspector.addEventListener('change', (e) => { if (softDirty && (e.target.type === 'range' || e.target.type === 'color')) setTimeout(renderInspector, 0); });
  inspector.addEventListener('focusout', (e) => { if (softDirty && !inspector.contains(e.relatedTarget)) setTimeout(() => { if (softDirty && !inspector.contains(document.activeElement)) renderInspector(); }, 0); });

  /* ---------- Empty state ---------- */
  const empty = h('div.ed-empty');
  function updateEmpty() {
    const has = seqCtx.seq.clips.length > 0 || tool === 'draw'; empty.style.display = has ? 'none' : ''; // drawing a shape needs the preview
  }
  previewArea.append(empty);

  /* ---------- Keyboard ---------- */
  window.addEventListener('keydown', (e) => {
    if (shell.current !== mode || isTyping(e) || document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop')) return;
    if (E.onKeyFirst?.(e)) { e.preventDefault(); return; } // e.g. the pen tool in Effects (Enter, Esc, Backspace)
    const k = e.key;
    if (k === ' ') { e.preventDefault(); engine.toggle(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); e.shiftKey ? engine.seek(engine.time - 1) : step(-1); }
    else if (k === 'ArrowRight') { e.preventDefault(); e.shiftKey ? engine.seek(engine.time + 1) : step(1); }
    else if (k === 'Home') engine.seek(0);
    else if (k === 'End') engine.seek(engine.duration());
    else if ((k === 'Delete' || k === 'Backspace') && !mod(e)) { e.preventDefault(); deleteSelected(e.shiftKey); }
    else if (mod(e) && k.toLowerCase() === 'c') { e.preventDefault(); copySel(); }
    else if (mod(e) && k.toLowerCase() === 'v') { e.preventDefault(); pasteClips(); }
    else if (mod(e) && k.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
    else if (mod(e) || e.altKey) return;
    else if (k === 's') splitAtPlayhead();
    else if (k === 'm') E.edit('Add marker', (sq) => { (sq.markers ||= []).push({ t: engine.time, label: 'Marker' }); });
    else if (k === 'k') engine.pause();
    else if (k === 'l') { engine.rate = engine.playing ? Math.min(4, engine.rate * 2) : 1; engine.play(); }
    else if (k === 'j') { engine.seek(engine.time - 2); }
    else if (k === '=' || k === '+') timeline.zoom(1.25);
    else if (k === '-') timeline.zoom(0.8);
    else if (TOOL_KEYS[k.toLowerCase()] && !e.shiftKey) timeline.setTool(TOOL_KEYS[k.toLowerCase()]);
    else if (k === 'q' || k === 'w') { if (!timeline.rippleToPlayhead(k === 'q' ? 'head' : 'tail')) toast('Put the playhead over a clip first.'); }
    else if (k === 'i') timeline.setInOut('in');
    else if (k === 'o') timeline.setInOut('out');
    else if (k === 'x') timeline.setInOut('clear');
    else if (k === 'I') { if (seqCtx.seq.inPoint != null) engine.seek(seqCtx.seq.inPoint); }
    else if (k === 'O') { if (seqCtx.seq.outPoint != null) engine.seek(seqCtx.seq.outPoint); }
    else E.onKey?.(e);
  });

  /* ---------- Project switching ---------- */
  function rebind() {
    unsub(); engine.dispose(); seqCtx = sequenceContext(project);
    const fresh = h('canvas.ed-canvas'); preview.replaceWith(fresh); Object.assign(E, {});
    engine = new Engine(fresh, seqCtx, project); engine.useProxies = proxiesOn(); unsub = seqCtx.on(onSeqChange);
    location.reload(); // simplest robust reset of media elements and GPU state
  }

  const api = {
    E, el, toolbar, left, right, previewArea, timeline, tlWrap, mediaHost, empty, renderMedia, renderInspector, fitPreview, overlayDraw, clipMenu, importMedia, editFrameInPhoto, receiveFrame,
    show() { seqCtx = sequenceContext(project); fitPreview(); timeline.render(); renderMedia(); renderInspector(); updateEmpty(); showDur(); engine.seek(seqCtx.seq.playhead || 0); },
    hide() { engine.pause(); },
    undo() { const l = seqCtx.history.undo(); if (l) toast('Undid ' + l, { ms: 1200 }); },
    redo() { const l = seqCtx.history.redo(); if (l) toast('Redid ' + l, { ms: 1200 }); },
    onProject() { if (project.current.data.sequence !== seqCtx.seq) rebind(); },
  };
  return api;
}
