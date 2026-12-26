// Enterprise Video: cutting, titles, transitions, color and audio. Effects live in Enterprise Effects,
// which opens the very same timeline.
import { h, clear, fmtTime, injectCSS } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, dropdown, tabs, emptyState, toast, ask, sep, modal, textArea, segmented, field } from '../../core/ui.js';
import { createEditor } from './editor.js';
import { TEXT_STYLES } from './engine.js';
import { RATES, rateLabel, canDropFrame, dropFrame } from './rates.js';
import { inspectorHeader, textSection, transformSection, cropSection, colorSection, audioSection, speedSection, transitionSection, elementSection, projectSettings, clipRateNote } from './panels.js';
import { detectScenes, removeSilences, markBeats, autoColor, autoCaptions, smartReframe } from './ai-video.js';
import { stabilizeSection, stabilizeClip, cameraSection } from './camera.js';
import { exportDialog } from './export.js';
import { proColorSection } from './color-pro.js';
import { createMixer, evenOutLoudness, MIXER_CSS } from './mixer.js';
import { detachAudio } from './audio-tools.js';
import { openSyncDialog, syncSection, syncAiTool, listenBoth, syncedSound } from './sound-sync.js';
import { proxyAiTool } from './proxies.js';
import { clipEnd, makeClip, findGap, splitClip, DUCK, linkGroup } from './sequence.js';
import { ai } from '../../ai/ai.js';
import { learn } from '../../core/learn.js';

const TRANSITIONS = [['fade', 'Fade'], ['dissolve', 'Dissolve'], ['dip', 'Dip to black'], ['wipe-right', 'Wipe'], ['slide-left', 'Slide'], ['zoom', 'Zoom'], ['circle', 'Circle'], ['pixel', 'Pixelate']];

export default async function create(ctx) {
  const ed = await createEditor(ctx, 'video');
  const { E } = ed; const { shell, project } = ctx;

  /* ---------- Toolbar ---------- */
  const tb = ed.toolbar;
  tb.append(
    iconBtn('undo-2', 'Undo (Ctrl+Z)', () => ed.undo()), iconBtn('redo-2', 'Redo (Ctrl+Shift+Z)', () => ed.redo()), sep(),
    button({ icon: 'scissors', label: 'Split', size: 'sm', title: 'Split at playhead (S)', onClick: () => E.splitAtPlayhead() }),
    button({ icon: 'trash-2', label: 'Delete', size: 'sm', title: 'Delete selected (Del). Shift+Del closes the gap', onClick: () => E.deleteSelected(false) }),
    button({ icon: 'type', label: 'Text', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, TEXT_STYLES.map((s) => ({ label: s.name, icon: 'type', onClick: () => E.addText(s.id) }))) }),
    button({ icon: 'mic', label: 'Voiceover', size: 'sm', onClick: () => voiceover() }), sep(),
    button({ icon: 'sparkles', label: 'AI', size: 'sm', iconRight: 'chevron-down', variant: 'subtle', cls: 'ai-menu-btn', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 300 }) }),
    h('div.spacer'),
    iconBtn('zoom-out', 'Zoom out (-)', () => ed.timeline.zoom(0.8)), iconBtn('zoom-in', 'Zoom in (+)', () => ed.timeline.zoom(1.25)), iconBtn('maximize-2', 'Fit timeline', () => ed.timeline.fit()), sep(),
    button({ icon: 'wand-sparkles', label: 'Effects', size: 'sm', title: 'Green screen, AI effects, particles and keyframes', onClick: () => shell.open('effects') }),
    button({ icon: 'download', label: 'Export', variant: 'primary', size: 'sm', onClick: () => exportDialog(E) }));

  function aiMenu() {
    const c = E.primary(); const hasLLM = ai.hasAny('chat');
    return [
      { header: 'AI that does the busywork (you approve every change)' },
      { label: 'Auto captions', icon: 'captions', hint: 'Whisper', onClick: () => autoCaptions(E, c || firstOf('video', 'audio'), { ai }) },
      { label: 'Remove silences', icon: 'audio-lines', hint: 'jump cuts', onClick: () => removeSilences(E, c || firstOf('video', 'audio')) },
      { label: 'Split at scene changes', icon: 'scissors', onClick: () => detectScenes(E, c || firstOf('video')) },
      { label: 'Sync sound from a separate recorder…', icon: 'audio-waveform', hint: 'on device', onClick: () => openSyncDialog(E) },
      { label: 'Mark music beats', icon: 'drum', onClick: () => markBeats(E, c || firstOf('audio')) },
      { label: 'Auto color', icon: 'palette', onClick: () => autoColor(E, c || firstOf('video', 'image')) },
      { label: 'Smart reframe', icon: 'smartphone', submenu: [['Vertical 9:16', 9 / 16], ['Square 1:1', 1], ['Portrait 4:5', 4 / 5]].map(([l, a]) => ({ label: l, onClick: () => smartReframe(E, a) })) },
      '-',
      { label: 'AI Select a person, animal or object (Effects)', icon: 'ai-select', onClick: () => { shell.open('effects').then((inst) => inst?.startAISelect?.()); } },
      { label: 'Edit this frame in Photo', icon: 'image', onClick: () => ed.editFrameInPhoto() },
      ai.hasAny('image') ? { label: 'Generate an image clip…', icon: 'image-plus', onClick: genImage } : null,
      ai.ready('openai') ? { label: 'AI voiceover from text…', icon: 'mic', onClick: ttsVoiceover } : null,
      hasLLM ? { label: 'Suggest titles for this video', icon: 'lightbulb', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', 'Suggest 5 catchy titles and a one-line description for this video project.'); } } : null,
    ];
  }
  const firstOf = (...types) => E.seq.clips.find((c) => types.includes(c.type));

  /* ---------- Left panel ---------- */
  let leftTab = 'media';
  const leftBody = h('div.ed-left-body');
  injectCSS('video-mixer', MIXER_CSS);
  const mixer = createMixer(E);
  const leftTabs = tabs({ items: [{ value: 'media', label: 'Media' }, { value: 'text', label: 'Text' }, { value: 'transitions', label: 'Transitions' }, { value: 'elements', label: 'Elements' }, { value: 'mixer', label: 'Mixer' }], value: leftTab, onChange: (v) => { leftTab = v; renderLeft(); }, cls: 'ed-left-tabs' });
  ed.left.append(leftTabs, leftBody);
  E.showMixer = () => { leftTab = 'mixer'; leftTabs.set?.('mixer'); renderLeft(); };
  E.onSeqChange = (reason, opts) => { if (leftTab === 'mixer' && !opts?.soft) mixer.render(); };
  function renderLeft() {
    clear(leftBody); if (leftTab !== 'mixer') mixer.stop();
    if (leftTab === 'mixer') { leftBody.append(mixer.el); mixer.start(); return; }
    if (leftTab === 'media') { leftBody.append(ed.mediaHost); ed.renderMedia(); }
    else if (leftTab === 'text') leftBody.append(h('div.ed-cards', TEXT_STYLES.map((s) => h('button.ed-card', { type: 'button', onclick: () => E.addText(s.id) }, h('div.ed-card-thumb', { style: { color: s.text.color, fontFamily: s.text.font, fontWeight: s.text.weight, fontStyle: s.text.italic ? 'italic' : '', background: s.text.bg ? s.text.bgColor : '#0b0d12', textShadow: s.text.glow ? `0 0 12px ${s.text.glowColor}` : '' } }, s.text.upper ? 'TITLE' : 'Title'), h('span', s.name)))));
    else if (leftTab === 'transitions') leftBody.append(h('div.pad.small.muted', 'Select a clip, then pick how it should start.'), h('div.ed-cards', TRANSITIONS.map(([id, name]) => h('button.ed-card', { type: 'button', onclick: () => { const c = E.primary(); if (!c) return toast('Select a clip first.'); E.edit('Transition', () => { c.transitionIn = { type: id, dur: 0.6 }; }); toast(name + ' added to the start of the clip'); } }, h('div.ed-card-thumb', icon('blend', 22)), h('span', name)))));
    else if (leftTab === 'elements') leftBody.append(h('div.ed-cards',
      card('square', 'Color background', () => E.addGenerated('color', { fill: { type: 'solid', color: '#111827' }, track: 'v1' })),
      card('blend', 'Gradient', () => E.addGenerated('color', { fill: { type: 'gradient', from: '#1e3a8a', to: '#0b1020' }, track: 'v1' })),
      card('snowflake', 'Snow', () => E.addGenerated('particles', { particles: { kind: 'snow', amount: 60, speed: 50, size: 50, color: '#ffffff' } })),
      card('sparkles', 'Confetti', () => E.addGenerated('particles', { particles: { kind: 'confetti', amount: 50, speed: 50, size: 60, color: '#ffffff' } })),
      card('sliders-horizontal', 'Adjustment layer', () => E.addGenerated('adjustment', { color: {}, track: 'v2' })),
      card('mic', 'Record voice', () => voiceover())));
  }
  const card = (ic, label, fn) => h('button.ed-card', { type: 'button', onclick: fn }, h('div.ed-card-thumb', icon(ic, 22)), h('span', label));

  /* ---------- Inspector ---------- */
  E.renderInspector = (host) => {
    const sel = E.selected();
    if (!sel.length) { host.append(projectSettings(E)); return; }
    const grp = linkGroup(E.seq, E.primary()); // a video clip and its synced sound, picked together, show as the one clicked
    if (sel.length > 1 && !sel.every((c) => grp.includes(c))) { const snd = sel.filter((c) => c.type === 'video' || c.type === 'audio'); host.append(h('div.ed-insp-head', icon('layers', 16), `${sel.length} clips selected`), h('div.pad.stack', snd.length > 1 ? button({ label: 'Even out loudness', icon: 'circle-gauge', onClick: () => evenOutLoudness(E, snd) }) : null, snd.length > 1 ? h('div.small.muted', 'Sets each clip’s volume so they all sound about as loud.') : null, button({ label: 'Delete clips', icon: 'trash-2', onClick: () => E.deleteSelected() }))); return; }
    const c = sel.length > 1 ? E.primary() : sel[0]; host.append(inspectorHeader(E, c));
    const rn = clipRateNote(E, c); if (rn) host.append(rn);
    const secs = [];
    if (c.type === 'text') secs.push(textSection(E, c));
    const el = elementSection(E, c); if (el) secs.push(el);
    if (c.type !== 'audio') secs.push(transformSection(E, c));
    if (['video', 'image', 'adjustment', 'color', 'particles'].includes(c.type)) secs.push(colorSection(E, c, { onAuto: () => autoColor(E, c) }));
    if (['video', 'image', 'adjustment'].includes(c.type)) secs.push(proColorSection(E, c));
    if (c.type === 'video' || c.type === 'audio') { const ss = syncSection(E, c); if (ss) secs.push(ss); secs.push(audioSection(E, c), speedSection(E, c)); }
    if (c.type === 'video' || c.type === 'image') secs.push(cropSection(E, c));
    if (c.type === 'video') secs.push(stabilizeSection(E, c));
    else if (c.follow) secs.push(cameraSection(E, c, {}));
    if (c.type !== 'audio') secs.push(transitionSection(E, c));
    secs.push(h('div.pad', button({ label: 'Open in Effects', icon: 'wand-sparkles', size: 'sm', onClick: () => shell.open('effects') })));
    host.append(...secs.filter(Boolean));
  };

  E.extraClipMenu = (c) => c.type === 'audio' ? soundSyncItems(c) : c.type === 'video' ? ['-', ...soundSyncItems(c), { label: 'Detach audio', icon: 'audio-lines', onClick: () => detachAudio(E, c) }, { label: c.stab ? 'Stabilize again' : 'Stabilize', icon: 'focus', onClick: async () => { await stabilizeClip(E, c); E.refresh(); } },
    ...(c.mask?.assetId ? [{ label: 'Invert the AI selection', icon: 'contrast', checked: !!c.mask.invert, title: 'AI effects use everything except the subject you picked with AI Select', onClick: () => { const v = !c.mask.invert; E.edit(v ? 'Invert selection' : 'Selection back to the subject', () => { c.mask = { ...c.mask, invert: v }; }, { merge: false }); toast(v ? 'Selection inverted: AI effects now use everything except the subject.' : 'Selection is the subject again.'); } }] : [])] : [];
  /** Clip menu items for sound sync. */
  function soundSyncItems(c) {
    const synced = c.type === 'audio' ? (c.sync ? c : null) : syncedSound(E.seq, c);
    return [c.type === 'audio' ? '-' : null, { label: synced ? 'Sync sound again…' : c.type === 'audio' ? 'Sync with video…' : 'Sync sound…', icon: 'audio-waveform', title: 'Line up sound from a separate recorder by matching the camera’s own sound', onClick: () => openSyncDialog(E) },
      synced ? { label: 'Listen to both together', icon: 'headphones', onClick: () => listenBoth(E, synced) } : null].filter(Boolean);
  }
  /** Invert selection (Ctrl+Shift+I): select every clip that is not selected, and nothing that is. */
  function invertSelection() {
    const s = E.seq; const sel = new Set(s.selection || []); const ids = s.clips.filter((c) => !sel.has(c.id)).map((c) => c.id);
    E.select(ids);
    toast(ids.length ? `Selected the other ${ids.length} clip${ids.length === 1 ? '' : 's'}` : 'Every clip was selected, so nothing is selected now.', { ms: 2500 });
  }

  /* ---------- Empty state ---------- */
  ed.empty.append(emptyState({ icon: 'clapperboard', title: 'Start your video', text: 'Import or drop clips, music and photos. Click a clip in the library to add it at the playhead, then cut with S and add text.', actions: [button({ label: 'Import media', icon: 'upload', variant: 'primary', onClick: ed.importMedia }), button({ label: 'Add a title', icon: 'type', onClick: () => E.addText('title') })] }));

  learn.busyWhen(() => E.engine.playing); // no quick question while the video plays

  /* ---------- Voiceover ---------- */
  // You choose what happens to the video's own sound while the voiceover plays. The choice it starts on is the one
  // you told Enterprise you usually want (a quick question after your first voiceover); nothing changes without you.
  function soundChoice() {
    let v = learn.pref('video.voiceoverSound', 'keep');
    const el = field('Video’s own sound while the voice plays', segmented({ options: [{ value: 'keep', label: 'Keep' }, { value: 'lower', label: 'Quieter' }, { value: 'mute', label: 'Mute' }], value: v, onChange: (x) => { v = x; } }), { inline: false });
    return { el, get: () => v };
  }
  async function placeVoice(assetId, start, sound) {
    const tr = E.seq.tracks.find((t) => t.kind === 'audio');
    const c = await E.addAsset(assetId, { track: tr.id, start, props: DUCK[sound] == null ? {} : { duck: DUCK[sound] } }); if (!c) return;
    // A question about this is only relevant when there is video with its own sound under the voice.
    if (E.seq.clips.some((x) => x.type === 'video' && !x.muted && x.start < c.start + c.dur && x.start + x.dur > c.start)) learn.signal('video.voiceover');
  }
  async function voiceover() {
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { toast('Microphone access was blocked. Allow it in your system settings.', { kind: 'error' }); return; }
    const rec = new MediaRecorder(stream); const chunks = []; rec.ondataavailable = (e) => chunks.push(e.data);
    const startAt = E.engine.time; const timer = h('div', { style: 'font:600 28px var(--mono);text-align:center' }, '0:00'); let t0 = performance.now(); const iv = setInterval(() => { timer.textContent = fmtTime((performance.now() - t0) / 1000).replace(/\.\d+$/, ''); }, 200);
    const sound = soundChoice();
    rec.start(); E.engine.play();
    modal({ title: 'Recording voiceover…', icon: 'mic', width: 380, closable: false, body: h('div.stack', timer, h('div.small.muted', 'The video plays so you can speak along. Click Stop when you are done.'), sound.el), actions: [{ label: 'Stop', primary: true, onClick: async () => {
      clearInterval(iv); E.engine.pause(); rec.stop(); stream.getTracks().forEach((t) => t.stop()); await new Promise((r) => (rec.onstop = r));
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' }); const a = await project.assets.add(blob, { name: 'Voiceover ' + new Date().toLocaleTimeString() + '.webm', type: 'audio' });
      await placeVoice(a.id, startAt, sound.get());
    } }] });
  }
  function ttsVoiceover() {
    const text = textArea({ rows: 5, placeholder: 'Welcome back! Today we are making…' }); const sound = soundChoice();
    modal({ title: 'AI voiceover', icon: 'mic', width: 460, body: h('div.stack', field('Type what the voice should say.', text, { inline: false }), sound.el), actions: [{ label: 'Cancel' }, { label: 'Create voice', primary: true, onClick: async () => {
      if (!text.value.trim()) { text.focus(); return false; }
      const at = E.engine.time; const busy = toast('Creating the voice…', { ms: 0 });
      try { const blob = await ai.speak(text.value, { engine: 'openai', voice: 'alloy' }); const a = await project.assets.add(blob, { name: 'AI voice.mp3', type: 'audio' }); await placeVoice(a.id, at, sound.get()); }
      catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
    } }] });
  }
  async function genImage() {
    const prompt = await ask({ title: 'Generate an image clip', label: 'Describe the image.', placeholder: 'a cozy cabin in snowy mountains at dusk, cinematic' }); if (!prompt?.trim()) return;
    const busy = toast('Generating…', { ms: 0 });
    try { const [blob] = await ai.image({ prompt, size: E.seq.w >= E.seq.h ? '1536x1024' : '1024x1536' }); const a = await project.assets.add(blob, { name: prompt.slice(0, 40) + '.png' }); await E.addAsset(a.id); }
    catch (e) { toast(e.message, { kind: 'error' }); } finally { busy(); }
  }

  /* ---------- Receive from other apps ---------- */
  async function receive(p) {
    if (p.kind === 'asset') await E.addAsset(p.assetId);
    else if (p.kind === 'frame-return') {
      const s = E.seq; const t = p.source?.time ?? E.engine.time; const frame = 1 / s.fps;
      if (p.mode === 'freeze') {
        // Split the video at the frame and insert the edited frame as a 2-second freeze.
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
    } else if (p.kind === 'audio') { const a = await project.assets.add(p.blob, { name: p.name || 'Audio', type: 'audio' }); const tr = E.seq.tracks.find((x) => x.kind === 'audio'); await E.addAsset(a.id, { track: tr.id }); }
  }

  renderLeft();
  const tool_ = (name, title, description, properties, run, required = []) => ({ name, title, description, parameters: { type: 'object', properties, required }, run, mutates: true });
  return {
    el: ed.el,
    editor: E, // the shared editor API (timeline, engine, selection)
    onShow: () => { ed.show(); renderLeft(); },
    onHide: () => ed.hide(),
    onProject: () => ed.onProject(),
    undo: () => ed.undo(), redo: () => ed.redo(), invertSelection,
    receive,
    acceptFiles: async (files) => { const ok = files.filter((f) => /^(video|audio|image)\//.test(f.type)); if (!ok.length) return false; for (const f of ok) { const a = await project.assets.add(f); await E.addAsset(a.id); } return true; },
    sendTargets: () => [
      { app: 'photo', label: 'Edit the current frame in Photo', run: () => ed.editFrameInPhoto() },
      { app: 'effects', label: 'Add effects to these clips', run: () => shell.open('effects') },
      { app: 'audio', label: 'Clean up the selected clip’s audio', run: async () => { const c = E.primary(); if (!c?.assetId) return toast('Select a clip with audio.'); shell.send('audio', { kind: 'asset', assetId: c.assetId }); } },
    ],
    menus: () => [
      { label: 'File', items: [{ label: 'Import media…', icon: 'upload', onClick: ed.importMedia }, { label: 'Export video…', icon: 'download', shortcut: 'Ctrl+E', onClick: () => exportDialog(E) }, '-', { label: 'Save current frame', icon: 'camera', onClick: async () => { const b = await E.frameBlob(); await project.assets.add(b, { name: 'Frame.png' }); toast('Frame saved', { kind: 'ok' }); } }] },
      { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', onClick: () => ed.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', onClick: () => ed.redo() }, '-', { label: 'Split at playhead', icon: 'scissors', shortcut: 'S', onClick: () => E.splitAtPlayhead() }, { label: 'Delete', shortcut: 'Delete', onClick: () => E.deleteSelected(false) }, { label: 'Ripple delete', shortcut: 'Shift+Delete', onClick: () => E.deleteSelected(true) }, { label: 'Select all clips', onClick: () => E.select(E.seq.clips.map((c) => c.id)) }, { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: invertSelection }] },
      { label: 'Insert', items: [...TEXT_STYLES.map((s) => ({ label: 'Text: ' + s.name, icon: 'type', onClick: () => E.addText(s.id) })), '-', { label: 'Color background', icon: 'square', onClick: () => E.addGenerated('color', { fill: { type: 'solid', color: '#111827' }, track: 'v1' }) }, { label: 'Particles', icon: 'sparkles', onClick: () => E.addGenerated('particles', { particles: { kind: 'snow', amount: 60, speed: 50, size: 50, color: '#fff' } }) }, { label: 'Adjustment layer', icon: 'sliders-horizontal', onClick: () => E.addGenerated('adjustment', { color: {}, track: 'v2' }) }, { label: 'Voiceover…', icon: 'mic', onClick: voiceover }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'video.export', title: 'Export video', icon: 'download', shortcut: 'Ctrl+E', run: () => exportDialog(E) },
      { id: 'video.split', title: 'Split clip at playhead', icon: 'scissors', keywords: ['cut', 'razor'], run: () => E.splitAtPlayhead() },
      { id: 'video.addTitle', title: 'Add a title', icon: 'type', keywords: ['text', 'caption', 'heading'], takesText: true, run: (a) => E.addText('title', a?.text ? { content: a.text } : {}) },
      { id: 'video.captions', title: 'Auto captions', icon: 'captions', keywords: ['subtitles', 'transcribe'], run: () => autoCaptions(E, E.primary() || firstOf('video', 'audio'), { ai }) },
      { id: 'video.syncsound', title: 'Sync sound from a separate recorder', icon: 'audio-waveform', keywords: ['sync audio', 'audio sync', 'dual-system sound', 'external audio', 'field recorder', 'slate', 'clap', 'line up sound', 'merge clips'], run: () => openSyncDialog(E) },
      { id: 'video.silence', title: 'Remove silences', icon: 'audio-lines', keywords: ['jump cut', 'pauses'], run: () => removeSilences(E, E.primary() || firstOf('video', 'audio')) },
      { id: 'video.scenes', title: 'Split at scene changes', keywords: ['scene detect', 'cuts'], run: () => detectScenes(E, E.primary() || firstOf('video')) },
      { id: 'video.autocolor', title: 'Auto color clip', icon: 'palette', keywords: ['color correct', 'white balance', 'fix colors'], run: () => autoColor(E, E.primary() || firstOf('video', 'image')) },
      { id: 'video.warmer', title: 'Make clip warmer', keywords: ['temperature', 'warm'], run: () => { const c = E.primary() || firstOf('video', 'image'); if (c) E.edit('Warmer', () => { c.color = { ...(c.color || {}), temperature: (c.color?.temperature || 0) + 15 }; }); } },
      { id: 'video.brighter', title: 'Make clip brighter', keywords: ['brightness', 'exposure'], run: () => { const c = E.primary() || firstOf('video', 'image'); if (c) E.edit('Brighter', () => { c.color = { ...(c.color || {}), exposure: (c.color?.exposure || 0) + 0.25 }; }); } },
      { id: 'video.stabilize', title: 'Stabilize shaky video', icon: 'focus', keywords: ['steady', 'shake', 'handheld', 'smooth'], run: async () => { const p = E.primary(); const c = p?.type === 'video' ? p : firstOf('video'); if (!c) return toast('Add a video clip first.', { kind: 'warn' }); await stabilizeClip(E, c); E.refresh(); } },
      { id: 'video.vertical', title: 'Reframe to vertical (9:16)', icon: 'smartphone', keywords: ['tiktok', 'shorts', 'reels', 'portrait'], run: () => smartReframe(E, 9 / 16) },
    ],
    aiPlaceholder: 'Ask for help with your edit…',
    aiSuggestions: ['Add a title that says “Summer Trip” at the start', 'Make every clip a bit warmer', 'How do I add captions?', 'Give me ideas for an intro'],
    aiGuide: 'You can change the timeline with tools: add titles, set colors, add transitions, split clips, set the frame rate (set_frame_rate; film is usually 23.976 or 24), and line up sound from a separate recorder with sync_sound. For big camera files (4K and up) the proxies tool makes small copies for smooth editing; export always uses the originals. Times are in seconds.',
    getContext: () => { const s = E.seq; return `Timeline ${s.w}x${s.h} @${rateLabel(s.fps)}fps, length ${fmtTime(E.engine.duration())}, playhead ${fmtTime(E.engine.time)}. Clips: ${s.clips.slice(0, 40).map((c) => `[${c.id}] ${c.type} "${c.name || c.text?.content?.slice(0, 30) || ''}" ${c.start.toFixed(1)}-${(c.start + c.dur).toFixed(1)}s`).join('; ')}. Selected: ${(s.selection || []).join(', ') || 'none'}. Tracks: ${s.tracks.map((t) => `[${t.id}] ${t.name}${t.volume != null && t.volume !== 1 ? ` ${(20 * Math.log10(Math.max(1e-4, t.volume))).toFixed(1)} dB` : ''}${t.pan ? ` pan ${t.pan.toFixed(2)}` : ''}${t.muted ? ' muted' : ''}${t.solo ? ' solo' : ''}`).join('; ')}.${s.master?.volume != null && s.master.volume !== 1 ? ` Master ${(20 * Math.log10(Math.max(1e-4, s.master.volume))).toFixed(1)} dB.` : ''}`; },
    aiTools: () => [
      { ...syncAiTool(E), mutates: true },
      proxyAiTool(E),
      tool_('set_frame_rate', 'Set the frame rate', 'Set the project frame rate in frames per second: 23.976, 24, 25, 29.97, 30, 47.952, 48, 50, 59.94 or 60 (film is usually 23.976 or 24; TV 25 or 29.97). drop_frame chooses drop-frame timecode at 29.97 and 59.94.', { fps: { type: 'number' }, drop_frame: { type: 'boolean' } }, async (a) => {
        const r = RATES.find((x) => Math.abs(x.fps - Number(a.fps)) < 0.002); if (!r) return { error: 'Use one of ' + RATES.map((x) => x.label).join(', ') };
        E.edit('AI frame rate', (s) => { s.fps = r.fps; if (a.drop_frame != null && canDropFrame(r.fps)) s.dropFrame = !!a.drop_frame; });
        return { ok: true, fps: r.label, timecode: dropFrame(E.seq) ? 'drop-frame' : 'non-drop' };
      }, ['fps']),
      tool_('add_title', 'Add a title', 'Add a text clip. style: ' + TEXT_STYLES.map((s) => s.id).join(', ') + '. start/duration in seconds.', { text: { type: 'string' }, style: { type: 'string' }, start: { type: 'number' }, duration: { type: 'number' } }, async (a) => { if (a.start != null) await E.engine.seek(a.start); const c = E.addText(a.style || 'title', { content: a.text, dur: a.duration || 4, focus: false }); return { ok: true, id: c.id }; }, ['text']),
      tool_('set_clip_color', 'Change clip color', 'Set color-grade values on a clip (exposure -3..3; others -100..100). Use clip ids from the context, or "all".', { clip: { type: 'string' }, values: { type: 'object' } }, async (a) => { const targets = a.clip === 'all' ? E.seq.clips.filter((c) => c.type === 'video' || c.type === 'image') : E.seq.clips.filter((c) => c.id === a.clip); E.edit('AI color', () => { for (const c of targets) c.color = { ...(c.color || {}), ...a.values }; }); return { ok: true, changed: targets.length }; }, ['clip', 'values']),
      tool_('add_transition', 'Add a transition', 'Set the start transition of a clip. type: fade, dissolve, dip, wipe-right, slide-left, zoom, circle, pixel.', { clip: { type: 'string' }, type: { type: 'string' }, duration: { type: 'number' } }, async (a) => { const c = E.seq.clips.find((x) => x.id === a.clip); if (!c) return { error: 'No such clip' }; E.edit('AI transition', () => { c.transitionIn = { type: a.type, dur: a.duration || 0.6 }; }); return { ok: true }; }, ['clip', 'type']),
      tool_('split_at', 'Split clips', 'Split clips under the given time (seconds).', { time: { type: 'number' } }, async (a) => { await E.engine.seek(a.time); E.splitAtPlayhead(); return { ok: true }; }, ['time']),
      tool_('set_color_wheel', 'Color wheels', 'Push a color into the shadows (lift), midtones (gamma), highlights (gain) or the whole picture (offset) of a clip, like a colorist. hue in degrees: 0 red, 30 orange (warm), 60 yellow, 120 green, 180 cyan, 210 teal-blue (cool), 240 blue, 300 magenta. amount 0..1 (0.1 subtle, 0.3 strong, 0 removes the tint). brightness -1..1 makes that range darker or brighter. A classic film look: lift hue 200 amount 0.15, gain hue 35 amount 0.15.', { clip: { type: 'string' }, wheel: { type: 'string', enum: ['lift', 'gamma', 'gain', 'offset'] }, hue: { type: 'number' }, amount: { type: 'number' }, brightness: { type: 'number' } }, async (a) => {
        const targets = a.clip === 'all' ? E.seq.clips.filter((c) => c.type === 'video' || c.type === 'image') : E.seq.clips.filter((c) => c.id === a.clip); if (!targets.length) return { error: 'No such clip. Use a clip id from the context, or "all".' };
        const w = ['lift', 'gamma', 'gain', 'offset'].includes(a.wheel) ? a.wheel : 'gamma'; const r = Math.max(0, Math.min(1, a.amount ?? 0)); const hr = ((a.hue ?? 0) * Math.PI) / 180;
        E.edit('AI color wheels', () => { for (const c of targets) { const cur = (c.colorPro ||= {})[w] || {}; c.colorPro[w] = { x: Math.cos(hr) * r, y: Math.sin(hr) * r, m: a.brightness != null ? Math.max(-1, Math.min(1, a.brightness)) : cur.m || 0 }; } });
        return { ok: true, changed: targets.length };
      }, ['clip', 'wheel']),
      tool_('mix_track', 'Mix a track', 'Set a track\'s volume in dB (-40..+6, 0 = unchanged), pan (-1 left .. 1 right), mute or solo. Track ids are in the context (for example a1 for Audio 1, v1 for Video 1).', { track: { type: 'string' }, volume_db: { type: 'number' }, pan: { type: 'number' }, mute: { type: 'boolean' }, solo: { type: 'boolean' } }, async (a) => {
        const tr = E.seq.tracks.find((t) => t.id === a.track || t.name.toLowerCase() === String(a.track).toLowerCase()); if (!tr) return { error: 'No such track' };
        E.edit('AI mix', (s) => { const t = s.tracks.find((x) => x.id === tr.id); if (a.volume_db != null) t.volume = Math.pow(10, Math.max(-40, Math.min(6, a.volume_db)) / 20); if (a.pan != null) t.pan = Math.max(-1, Math.min(1, a.pan)); if (a.mute != null) t.muted = !!a.mute; if (a.solo != null) t.solo = !!a.solo; });
        return { ok: true };
      }, ['track']),
      tool_('match_loudness', 'Match loudness', 'Measure how loud the whole video sounds and set the master volume to reach a loudness target, with the limiter on. target_lufs: -14 for YouTube and online video, -16 for podcasts, -23 for TV.', { target_lufs: { type: 'number' } }, async (a) => {
        const { Mixer, LoudnessMeter } = await import('./audio-mix.js'); const s = E.seq; const total = E.engine.duration(); if (!total) return { error: 'The timeline is empty' };
        const mx = new Mixer(E.ctx.project, s, { from: 0, to: total, sampleRate: 48000, seconds: 2 }); if (!mx.hasSound) return { error: 'There is no sound on the timeline' };
        const lm = new LoudnessMeter(48000); for await (const [l, r] of mx.chunks()) lm.push(l, r); const res = lm.result(); if (res.lufs == null) return { error: 'The sound is silent' };
        const target = Math.max(-30, Math.min(-9, a.target_lufs ?? -14)); const gain = Math.pow(10, (target - res.lufs) / 20);
        E.edit('AI loudness', (q) => { const m = { volume: 1, limiter: true, ...q.master }; q.master = { ...m, volume: Math.max(0, Math.min(4, (m.volume ?? 1) * gain)), limiter: true }; });
        return { ok: true, measured_lufs: +res.lufs.toFixed(1), target_lufs: target, master_volume_change_db: +(20 * Math.log10(gain)).toFixed(1) };
      }, ['target_lufs']),
    ],
  };
}
