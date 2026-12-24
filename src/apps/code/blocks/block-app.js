// The block app editor in Enterprise Code: Design, Blocks and Code views, a live preview and a console.
import * as CM from 'codemirror';
import { h, clear, injectCSS, debounce, isTyping } from '../../../core/dom.js';
import { icon } from '../../../core/icons.js';
import { button, iconBtn, segmented, dropdown, toast, toggle, splitter } from '../../../core/ui.js';
import { parseApp, serializeApp, DEVICES, allComponents, findByName, describeApp, COMPONENTS, COMPONENT_ORDER, SCREEN_PROPS, newComponent, cleanName, nameTaken } from './app-model.js';
import { Blockly, defineBlocks, theme, toolbox, generate, headless, renameInWorkspace, usedNames, setCurrentApp, blockReference, BLOCKS_CSS } from './blocks-defs.js';
import { appPage, EnterpriseAppRuntime, APP_CSS } from './app-runtime.js';
import { createDesigner } from './designer.js';
import { BLOCK_APP_CSS } from './block-app-css.js';
import { checkApp, LESSONS, lessonById, lessonContext } from './coach.js';

const isDark = () => document.documentElement.dataset.theme !== 'light';

/**
 * text: the .eapp file. onChange(text) saves it. store()/onStore(key, value) keep what apps remember between runs.
 * onCodeFiles(files, open) adds files to the Code project.
 */
export function createBlockApp(ctx, { text, path, onChange, store = () => ({}), onStore = () => {}, onCodeFiles = () => {}, onEvent = () => {}, onNewLesson = null }) {
  injectCSS('block-app', APP_CSS + BLOCK_APP_CSS + BLOCKS_CSS);
  defineBlocks();
  const { platform, shell } = ctx;
  let app = parseApp(text);
  setCurrentApp(app);
  let ws = null, view = null, disposed = false;
  const listeners = new Set();

  /* ---------- saving ---------- */
  const save = debounce(() => { if (!disposed) onChange(serializeApp(app)); }, 350);
  const refreshToolbox = debounce(() => { if (ws && !disposed) ws.updateToolbox(toolbox(app)); }, 250);
  const restartSoon = debounce(() => { if (live && running && !disposed) run(); }, 700);
  function changed(kind) {
    save(); emit('change', kind);
    if (kind !== 'blocks') refreshToolbox();
    restartSoon();
    if (view === 'code') showCode();
    lessonSoon(); if (panelKind === 'check') checksSoon();
  }
  const emit = (type, data) => { for (const fn of listeners) fn(type, data); };

  /* ---------- views ---------- */
  const viewSeg = segmented({ options: [{ value: 'design', label: 'Design', icon: 'layout-template' }, { value: 'blocks', label: 'Blocks', icon: 'puzzle' }, { value: 'code', label: 'Code', icon: 'code' }], value: 'design', onChange: (v) => show(v) });
  const previewShown = { design: false, blocks: true, code: true };
  const previewBtn = button({ icon: 'smartphone', label: 'Preview', size: 'sm', title: 'Show or hide the preview of your app', onClick: () => setPreview(!previewShown[view]) });
  const runBtn = button({ icon: 'play', label: 'Run', variant: 'primary', size: 'sm', title: 'Run the app (Ctrl+Enter)', onClick: () => run() });
  const stopBtn = button({ icon: 'square', label: 'Stop', size: 'sm', onClick: () => stop() });
  const bar = h('div.ba-bar', viewSeg, h('div.sep'),
    button({ icon: 'circle-check', label: 'Check my app', size: 'sm', title: 'Look for mistakes and things that might not work', onClick: () => (panelKind === 'check' ? closePanel() : showChecks()) }),
    button({ icon: 'graduation-cap', label: 'Lessons', size: 'sm', title: 'Learn step by step', onClick: () => (panelKind === 'lessons' ? closePanel() : showLessons()) }),
    button({ icon: 'sparkles', label: 'Help me', size: 'sm', variant: 'subtle', title: 'Ask the AI for a hint', onClick: () => askForHelp() }),
    h('div.spacer'),
    button({ icon: 'share', label: 'Share', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, shareMenu()) }),
    previewBtn, h('div.sep'), runBtn, stopBtn);
  const designHost = h('div.ba-view.ba-design'), blocksHost = h('div.ba-view.blk-host'), codeHost = h('div.ba-view.ba-code');
  const codeNote = h('div.ba-code-note', icon('lightbulb', 14), h('span', 'This is your app written as JavaScript. Change it with blocks, or turn it into code files to keep going in code.'), h('div.spacer'),
    button({ icon: 'copy', label: 'Copy', size: 'sm', onClick: () => { navigator.clipboard?.writeText(readCode()); toast('Copied', { ms: 900 }); } }),
    button({ icon: 'file-code', label: 'Turn into code files', size: 'sm', onClick: () => toCodeFiles() }));
  const cmHost = h('div.ba-cm');
  codeHost.append(codeNote, cmHost);
  const panelHost = h('div.ba-panel', { style: { display: 'none' } });
  const main = h('div.ba-main', designHost, blocksHost, codeHost);

  /* preview */
  const frameBox = h('div.ba-frame-box');
  const device = h('div.ba-device', frameBox);
  const stageEl = h('div.ba-preview-stage', device);
  const idle = h('div.ba-idle', h('button.ba-idle-play', { type: 'button', onclick: () => run(), 'aria-label': 'Run' }, icon('play', 30)), h('div', 'Press Run to try your app'));
  stageEl.append(idle);
  const consoleList = h('div.ba-console-list.selectable');
  const errBadge = h('span.ba-err-badge');
  let live = true;
  const preview = h('aside.ba-preview', { dataset: { drawer: 'right', drawerLabel: 'Preview', drawerIcon: 'smartphone' } },
    h('div.ba-preview-head', icon('smartphone', 14), h('span.grow', 'Preview'),
      toggle({ value: live, label: 'Live', title: 'Start again by itself after every change', onChange: (v) => { live = v; } }),
      iconBtn('rotate-ccw', 'Start again', () => run(), { size: 'sm' })),
    stageEl,
    h('div.ba-console', h('div.ba-console-head', icon('terminal', 13), h('span.grow', 'Console'), errBadge, iconBtn('trash-2', 'Clear', () => { clear(consoleList); errBadge.textContent = ''; }, { size: 'sm' })), consoleList));
  const resizer = h('div.resizer');
  const el = h('div.ba', { tabindex: -1 }, bar, h('div.ba-body', main, panelHost, resizer, preview));
  splitter(resizer, preview, { side: 'left', min: 260, max: 720, storeKey: 'block-app-preview' });

  /* ---------- Design ---------- */
  const designer = createDesigner({
    app: () => app, platform,
    changed: () => changed('design'),
    renamed: (oldName, newName) => renameEverywhere(oldName, newName),
    removed: (names) => { const used = blocksUsing(names); if (used) toast(`${used} block${used === 1 ? '' : 's'} used ${names.length === 1 ? names[0] : 'what you deleted'}. They now show it as missing.`, { kind: 'warn', ms: 4200 }); },
    openBlocks: (name) => { show('blocks'); openCategory(name); },
  });
  designHost.append(designer.el);
  designHost.addEventListener('pointerdown', (e) => { if (!e.target.closest('input, textarea, select, [contenteditable]')) el.focus({ preventScroll: true }); });
  el.addEventListener('keydown', (e) => {
    if (isTyping(e)) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); return; }
    if (view === 'design' && designer.onKey(e)) { e.preventDefault(); e.stopPropagation(); }
  });

  /* ---------- Blocks ---------- */
  function ensureWorkspace() {
    if (ws) return ws;
    ws = Blockly.inject(blocksHost, {
      toolbox: toolbox(app), theme: theme(isDark()), renderer: 'thrasos', media: './vendor/blockly-media/', trashcan: true, sounds: true, oneBasedIndex: true,
      grid: { spacing: 24, length: 2, colour: isDark() ? '#262a32' : '#dfe3ea', snap: true },
      zoom: { controls: true, wheel: false, startScale: 0.95, maxScale: 2.2, minScale: 0.35, scaleSpeed: 1.15, pinch: true },
      move: { scrollbars: true, drag: true, wheel: true },
    });
    ws.eapp = app;
    if (app.blocks) { try { Blockly.serialization.workspaces.load(app.blocks, ws, { recordUndo: false }); } catch (e) { toast('Some blocks could not be loaded: ' + e.message, { kind: 'warn' }); } }
    if (app.fresh) { delete app.fresh; requestAnimationFrame(() => { arrange(); save(); }); }
    ws.addChangeListener(Blockly.Events.disableOrphans);
    let loading = !!app.blocks; // loading fires create events later; they are not edits
    ws.addChangeListener((e) => {
      if (e.type === Blockly.Events.FINISHED_LOADING) { loading = false; return; }
      if (loading || e.isUiEvent || disposed) return;
      saveBlocks();
    });
    new ResizeObserver(() => { if (view === 'blocks' && ws) Blockly.svgResize(ws); }).observe(blocksHost);
    if (!ws.getTopBlocks().length) ws.scrollCenter();
    return ws;
  }
  /** Lay out top blocks in one or two tidy columns, using their real sizes (for apps made from templates). */
  function arrange() {
    if (!ws || disposed) return;
    const tops = ws.getTopBlocks(true); if (!tops.length) return;
    const sizes = tops.map((b) => b.getHeightWidth()); const total = sizes.reduce((t, s) => t + s.height + 40, 0);
    const twoCols = tops.length > 2 && total > 900; let col = 0, y = 24, x = 24, colW = 0, split = total / 2;
    Blockly.Events.disable();
    try {
      tops.forEach((b, i) => {
        if (twoCols && col === 0 && y > 24 && y + sizes[i].height / 2 > split) { col = 1; x = 24 + colW + 70; y = 24; }
        const at = b.getRelativeToSurfaceXY(); b.moveBy(x - at.x, y - at.y); y += sizes[i].height + 40; if (col === 0) colW = Math.max(colW, sizes[i].width);
      });
    } finally { Blockly.Events.enable(); }
    app.blocks = Blockly.serialization.workspaces.save(ws);
  }
  const saveBlocks = debounce(() => { if (!ws || disposed) return; app.blocks = Blockly.serialization.workspaces.save(ws); changed('blocks'); }, 300);
  function renameEverywhere(oldName, newName) {
    if (ws) { renameInWorkspace(ws, oldName, newName); return; }
    if (!app.blocks) return;
    const hw = headless(app); renameInWorkspace(hw, oldName, newName); app.blocks = Blockly.serialization.workspaces.save(hw); hw.dispose();
  }
  function blocksUsing(names) {
    const set = new Set(names); const w = ws || (app.blocks ? headless(app) : null); if (!w) return 0;
    const n = new Set(usedNames(w).filter((u) => set.has(u.value) && (u.source.startsWith('comp:') || u.source === 'screen')).map((u) => u.block.id)).size;
    if (w !== ws) w.dispose(); return n;
  }
  function openCategory(name) {
    const tb = ws?.getToolbox(); if (!tb) return;
    const items = tb.getToolboxItems(); const item = items.find((i) => i.getName?.() === name); if (!item) return;
    let p = item.getParent?.(); while (p) { p.setExpanded?.(true); p = p.getParent?.(); }
    tb.setSelectedItem(item);
  }
  ctx.bus.on('theme', () => { if (ws && !disposed) { ws.setTheme(theme(isDark())); } if (codeView) codeView.dispatch({ effects: cmTheme.reconfigure(cmThemeExt()) }); });

  /* ---------- Code ---------- */
  const cmTheme = new CM.Compartment();
  const cmThemeExt = () => isDark() ? [CM.oneDark] : [CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }), CM.EditorView.theme({ '&': { backgroundColor: '#ffffff' }, '.cm-gutters': { backgroundColor: '#f6f7f9', borderRight: '1px solid #e3e6eb' } })];
  let codeView = null;
  const readCode = () => code('read') || '// Your app has no blocks yet. Add some in the Blocks tab.\n';
  function code(mode) {
    if (ws) return generate(ws, mode);
    const hw = headless(app); try { return generate(hw, mode); } finally { hw.dispose(); }
  }
  function showCode() {
    const doc = readCode();
    if (!codeView) codeView = new CM.EditorView({ parent: cmHost, state: CM.EditorState.create({ doc, extensions: [CM.lineNumbers(), CM.foldGutter(), CM.javascript(), CM.EditorState.readOnly.of(true), CM.EditorView.editable.of(false), CM.EditorView.theme({ '&': { height: '100%', fontSize: '13.5px' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' } }), cmTheme.of(cmThemeExt())] }) });
    else codeView.dispatch({ changes: { from: 0, to: codeView.state.doc.length, insert: doc } });
  }

  function setPreview(on) {
    previewShown[view] = on; preview.style.display = on ? '' : 'none'; resizer.style.display = on ? '' : 'none'; previewBtn.classList.toggle('active', on);
    if (on) requestAnimationFrame(() => fitPreview());
    requestAnimationFrame(() => { if (view === 'blocks' && ws) Blockly.svgResize(ws); if (view === 'design') designer.fit(); });
  }
  function show(v) {
    view = v; viewSeg.set(v); setPreview(previewShown[v] || running);
    designHost.style.display = v === 'design' ? '' : 'none'; blocksHost.style.display = v === 'blocks' ? '' : 'none'; codeHost.style.display = v === 'code' ? '' : 'none';
    if (v === 'design') designer.render();
    if (v === 'blocks') { ensureWorkspace(); requestAnimationFrame(() => { if (ws) { Blockly.svgResize(ws); } }); }
    if (v === 'code') showCode();
    emit('view', v);
  }

  /* ---------- running ---------- */
  let frame = null, running = false; const glowing = new Map();
  function run() {
    stop(true); lessonSince.runs++; lessonSince.events = []; lessonSoon();
    clearWarnings();
    const src = code('run');
    frame = h('iframe.ba-frame', { sandbox: 'allow-scripts', title: 'App preview' });
    const dv = DEVICES[app.device] || DEVICES.phone;
    frame.style.width = dv.w + 'px'; frame.style.height = dv.h + 'px';
    frame.srcdoc = appPage(app, src, { store: store(), trace: true, quiet: true });
    frameBox.append(frame); idle.style.display = 'none'; device.style.display = '';
    running = true; stopBtn.disabled = false; runBtn.querySelector('span').textContent = 'Run again'; if (!previewShown[view]) setPreview(true); fitPreview();
    log('info', `▶ Started ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`);
    emit('run');
  }
  function stop(quiet) {
    if (frame) { try { frame.contentWindow?.postMessage({ __eapp: true, type: 'stop' }, '*'); } catch { /* gone */ } frame.remove(); frame = null; }
    if (running && !quiet) { log('info', '■ Stopped'); idle.style.display = ''; device.style.display = 'none'; runBtn.querySelector('span').textContent = 'Run'; }
    if (!quiet) { running = false; stopBtn.disabled = true; }
    for (const t of glowing.values()) clearTimeout(t); glowing.clear(); ws?.highlightBlock(null);
  }
  function fitPreview() {
    const dv = DEVICES[app.device] || DEVICES.phone; const w = stageEl.clientWidth - 24, hh = stageEl.clientHeight - 24;
    const k = Math.max(0.2, Math.min(1, w / dv.w, hh / dv.h)) || 1;
    device.style.width = dv.w * k + 'px'; device.style.height = dv.h * k + 'px'; frameBox.style.transform = `scale(${k})`;
  }
  new ResizeObserver(() => fitPreview()).observe(stageEl);
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow || !e.data?.__eapp) return;
    const m = e.data;
    if (m.type === 'print') log('print', m.text);
    else if (m.type === 'error') { log('error', m.message, m.blockId); markError(m.blockId, m.message); }
    else if (m.type === 'store') onStore(m.key, m.value);
    else if (m.type === 'trace') glow(m.ids);
    else if (m.type === 'event') { onEvent(m); emit('event', m); lessonSince.events.push(m); lessonSoon(); }
  }
  window.addEventListener('message', onMessage);
  function log(kind, text, blockId) {
    const row = h('div', { class: 'ba-log ba-log-' + kind }, kind === 'error' ? icon('circle-alert', 13) : kind === 'info' ? null : icon('chevron-right', 12), h('span.grow', String(text)));
    if (kind === 'error' && blockId) row.append(button({ label: 'Show block', size: 'sm', variant: 'subtle', onClick: () => showBlock(blockId) }));
    consoleList.append(row); while (consoleList.children.length > 400) consoleList.firstChild.remove();
    consoleList.scrollTop = consoleList.scrollHeight;
    if (kind === 'error') errBadge.textContent = String((parseInt(errBadge.textContent) || 0) + 1);
    emit('log', { kind, text, blockId });
  }
  function showBlock(id) {
    show('blocks'); const b = ws?.getBlockById(id); if (!b) return;
    ws.centerOnBlock(id); b.select?.(); setTimeout(() => b.select?.(), 50);
  }
  function markError(id, msg) { const b = id && ws?.getBlockById(id); if (b) b.setWarningText('Something went wrong here:\n' + msg); }
  function clearWarnings() { if (!ws) return; for (const b of ws.getAllBlocks(false)) if (b.warning) b.setWarningText(null); }
  function glow(ids) {
    if (!ws || view !== 'blocks') return;
    for (const id of ids) {
      if (!ws.getBlockById(id)) continue;
      ws.highlightBlock(id, true); clearTimeout(glowing.get(id));
      glowing.set(id, setTimeout(() => { glowing.delete(id); try { ws?.highlightBlock(id, false); } catch { /* removed */ } }, 450));
    }
  }

  /* ---------- sharing ---------- */
  const safe = () => (app.name || 'My app').replace(/[^\w\- ]+/g, '').trim() || 'My app';
  const pageFor = () => appPage(app, code('export'), { title: app.name });
  function shareMenu() {
    return [
      { label: 'Save as a web page (.html)', icon: 'download', onClick: () => platform.download(new Blob([pageFor()], { type: 'text/html' }), safe() + '.html', { filters: [{ name: 'Web page', extensions: ['html'] }] }) },
      { label: 'Host as a website', icon: 'server', onClick: () => shell.send('server', { kind: 'host', files: { 'index.html': pageFor() }, name: app.name }) },
      '-', { label: 'Turn into code files', icon: 'file-code', onClick: () => toCodeFiles() },
    ];
  }
  function toCodeFiles() {
    const dir = safe().replace(/\s+/g, '-').toLowerCase() + '-code';
    const comps = [...app.screens.map((s) => s.name), ...allComponents(app).map((x) => x.c.name)];
    const body = code('export').split('\n').map((l) => (l ? '  ' + l : l)).join('\n');
    const appJs = `// ${app.name}: made with blocks in Enterprise Code, now in JavaScript.\n// "await tick()" in loops lets the screen update. "num()" turns text like "5" into the number 5.\n\nfunction myApp({ app, pen, sound, storage, sprite, ask, wait, tick, num, ${comps.join(', ')} }) {\n${body}}\n`;
    const screens = JSON.stringify({ ...app, blocks: undefined }, null, 1);
    const files = {
      [dir + '/index.html']: `<!DOCTYPE html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${app.name.replace(/[<&]/g, '')}</title>\n  <link rel="stylesheet" href="app.css">\n</head>\n<body>\n  <div id="app" class="ea-app"></div>\n  <script src="runtime.js"></script>\n  <script src="screens.js"></script>\n  <script src="app.js"></script>\n  <script>EnterpriseAppRuntime(SCREENS, myApp);</script>\n</body>\n</html>\n`,
      [dir + '/app.js']: appJs,
      [dir + '/screens.js']: `// The screens and everything on them. Change them here, or keep using the Design tab on the .eapp file.\nconst SCREENS = ${screens};\n`,
      [dir + '/runtime.js']: `// Runs apps made in Enterprise Code: buttons, text, drawing, sprites, sounds and more.\n${EnterpriseAppRuntime.toString()}\n`,
      [dir + '/app.css']: `html, body { margin: 0; height: 100%; }\n${APP_CSS.trim()}\n`,
    };
    onCodeFiles(files, dir + '/app.js');
    toast('Made code files in ' + dir + '. Run index.html to try them.', { kind: 'ok', ms: 4200 });
  }

  /* ---------- coach: Check my app, lessons and AI hints ---------- */
  let panelKind = null;
  const withBlocks = (fn) => { if (ws) return fn(ws); const hw = headless(app); try { return fn(hw); } finally { hw.dispose(); } };
  const md = (text) => text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? h('b', part) : part));
  const relayout = () => requestAnimationFrame(() => { if (disposed) return; if (ws && view === 'blocks') Blockly.svgResize(ws); if (view === 'design') designer.fit(); fitPreview(); });
  function closePanel() { const was = panelKind; panelHost.style.display = 'none'; panelKind = null; clear(panelHost); if (was) relayout(); }
  function openPanel(kind, title, ic, body, extra = []) {
    const was = panelKind; panelKind = kind; clear(panelHost); panelHost.style.display = ''; if (!was) relayout();
    panelHost.append(h('div.ba-panel-head', icon(ic, 16), h('span.grow', title), ...extra, iconBtn('x', 'Close', () => closePanel(), { size: 'sm' })), h('div.ba-panel-body', body));
  }
  const LEVEL_ICON = { error: 'circle-alert', warn: 'triangle-alert', tip: 'lightbulb', ok: 'circle-check' };
  function showChecks() {
    const issues = withBlocks((w) => checkApp(app, w));
    const body = h('div.ba-checks', issues.map((x) => h('div', { class: 'ba-check ' + x.level }, icon(LEVEL_ICON[x.level], 15), h('div.grow', h('div', x.text),
      x.blockId ? button({ label: 'Show block', icon: 'puzzle', size: 'sm', onClick: () => showBlock(x.blockId) }) : null,
      x.compId ? button({ label: 'Show it', icon: 'mouse-pointer-click', size: 'sm', onClick: () => { show('design'); designer.select(x.compId); } }) : null))));
    const n = issues.filter((x) => x.level === 'error' || x.level === 'warn').length;
    openPanel('check', n ? `Check my app · ${n} to fix` : 'Check my app', 'circle-check', body, [iconBtn('refresh-cw', 'Check again', () => showChecks(), { size: 'sm' })]);
    emit('check', issues); return issues;
  }
  const checksSoon = debounce(() => { if (panelKind === 'check' && !disposed) showChecks(); }, 600);

  // Lessons: steps tick themselves off as the app changes and runs.
  const lessonSince = { runs: 0, events: [] };
  let lessonDone = false;
  function showLessons() {
    const L = app.lesson && lessonById(app.lesson.id);
    if (L) return renderLesson(L);
    const body = h('div.ba-lessons', h('div.small.muted', 'Short lessons that check your work as you go. Each one makes a real app.'),
      LESSONS.map((l) => h('button.ba-lesson', { type: 'button', onclick: () => startLesson(l.id) },
        h('span.ba-lesson-ic', { style: { background: l.color } }, icon(l.icon, 17)),
        h('div.grow', h('div', h('b', l.title)), h('div.small', l.desc)), h('span.small.muted', `${l.steps.length} steps`))));
    openPanel('lessons', 'Lessons', 'graduation-cap', body);
  }
  function startLesson(id) {
    const empty = !allComponents(app).length && !withBlocks((w) => w.getAllBlocks(false).length);
    if (!empty && onNewLesson) { onNewLesson(id); return; }
    app.lesson = { id, step: 0 }; lessonSince.runs = 0; lessonSince.events = []; lessonDone = false; save(); showLessons(); evalLesson();
  }
  function leaveLesson() { delete app.lesson; save(); showLessons(); }
  function evalLesson() {
    const L = app.lesson && lessonById(app.lesson.id); if (!L || disposed) return;
    let moved = false;
    withBlocks((w) => {
      while (app.lesson.step < L.steps.length) {
        let ok = false; try { ok = !!L.steps[app.lesson.step].done(lessonContext(app, w, lessonSince)); } catch { ok = false; }
        if (!ok) break;
        app.lesson.step++; moved = true; lessonSince.runs = 0; lessonSince.events = [];
      }
    });
    if (moved) { save(); if (app.lesson.step >= L.steps.length && !lessonDone) { lessonDone = true; showLessons(); } }
    if (panelKind === 'lessons' || moved) renderLesson(L, moved);
  }
  const lessonSoon = debounce(evalLesson, 250);
  function renderLesson(L, moved) {
    const at = app.lesson.step, finished = at >= L.steps.length;
    const steps = h('div.ba-steps', L.steps.map((st, i) => {
      const state = i < at ? 'done' : i === at ? 'now' : '';
      const row = h('div', { class: 'ba-step ' + state }, h('span.ba-step-dot', i < at ? icon('check', 12) : String(i + 1)), h('div.grow', h('div', md(st.text))));
      if (i === at) {
        const hint = h('div.ba-hint', { style: { display: 'none' } }, md(st.hint || ''));
        const extra = h('div.ba-step-actions');
        if (st.hint) extra.append(button({ label: 'Show me how', icon: 'lightbulb', size: 'sm', variant: 'subtle', onClick: () => { hint.style.display = ''; } }));
        if (st.view && view !== st.view) extra.append(button({ label: 'Open ' + st.view[0].toUpperCase() + st.view.slice(1), icon: st.view === 'blocks' ? 'puzzle' : 'layout-template', size: 'sm', onClick: () => show(st.view) }));
        row.lastChild.append(extra, hint);
      }
      return row;
    }));
    const body = h('div', h('div.ba-lesson-top', h('span.ba-lesson-ic', { style: { background: L.color } }, icon(L.icon, 17)), h('div.grow', h('b', L.title), h('div.small.muted', finished ? 'Finished!' : `Step ${at + 1} of ${L.steps.length}`))),
      h('div.ba-progress', h('div', { style: { width: (100 * Math.min(at, L.steps.length) / L.steps.length) + '%', background: L.color } })));
    if (finished) {
      const nextL = LESSONS[LESSONS.indexOf(L) + 1];
      body.append(h('div.ba-celebrate', h('div.big', '🎉'), h('div', 'You did it!'), h('div.small.muted', 'Your app is saved in this file. Keep changing it, or start the next lesson.')),
        L.next ? h('div.ba-hint', h('b', 'Try this next: '), L.next) : null,
        h('div.ba-step-actions', nextL ? button({ label: 'Next: ' + nextL.title, icon: 'arrow-right', variant: 'primary', size: 'sm', onClick: () => startLessonFresh(nextL.id) }) : null, button({ label: 'All lessons', size: 'sm', onClick: () => leaveLesson() })));
    } else body.append(steps, h('div.ba-step-actions', button({ label: 'Leave lesson', icon: 'log-out', size: 'sm', variant: 'ghost', onClick: () => leaveLesson() })));
    openPanel('lessons', 'Lesson', 'graduation-cap', body);
    if (moved) { panelHost.classList.remove('ba-flash'); void panelHost.offsetWidth; panelHost.classList.add('ba-flash'); }
  }
  function startLessonFresh(id) { if (onNewLesson) onNewLesson(id); else { delete app.lesson; startLesson(id); } }

  function askForHelp() {
    const L = app.lesson && lessonById(app.lesson.id); const st = L && L.steps[app.lesson.step];
    const issues = withBlocks((w) => checkApp(app, w)).filter((x) => x.level === 'error' || x.level === 'warn').slice(0, 5).map((x) => '- ' + x.text).join('\n');
    const q = st ? `I'm doing the lesson “${L.title}” in my block app, on this step: “${st.text.replace(/\*\*/g, '')}”. Give me a short, friendly hint for what to do next. Don't do it for me.`
      : `Look at my block app and give me one friendly hint: what could I fix or try next? Explain it simply, using the names of the blocks I can drag. Don't change my app unless I ask.${issues ? '\nThe checker found:\n' + issues : ''}`;
    ctx.bus.emit('ai:panel-ask', q);
  }

  /* ---------- for the AI: look at the app and, when asked, change it ---------- */
  const STD_BLOCKS = `Standard blocks: controls_if (inputs IF0, IF1…; statements DO0, DO1…, ELSE; extraState {"elseIfCount":1,"hasElse":true}), controls_repeat_ext (input TIMES; statement DO), controls_whileUntil (field MODE "WHILE"|"UNTIL"; input BOOL; statement DO), controls_for (field VAR {"name":"i"}; inputs FROM, TO, BY; statement DO), controls_forEach (field VAR; input LIST; statement DO), controls_flow_statements (field FLOW "BREAK"|"CONTINUE"), logic_compare (field OP "EQ"|"NEQ"|"LT"|"LTE"|"GT"|"GTE"; inputs A, B), logic_operation (field OP "AND"|"OR"; inputs A, B), logic_negate (input BOOL), logic_boolean (field BOOL "TRUE"|"FALSE"), math_number (field NUM), math_arithmetic (field OP "ADD"|"MINUS"|"MULTIPLY"|"DIVIDE"|"POWER"; inputs A, B), math_single (field OP "NEG"|"ABS"|"ROOT"; input NUM), math_random_int (inputs FROM, TO), math_round (field OP "ROUND"|"ROUNDUP"|"ROUNDDOWN"; input NUM), math_modulo (inputs DIVIDEND, DIVISOR), text (field TEXT), text_join (inputs ADD0, ADD1…; extraState {"itemCount":2}), text_length (input VALUE), text_isEmpty (input VALUE), text_changeCase (field CASE "UPPERCASE"|"LOWERCASE"|"TITLECASE"; input TEXT), variables_set (field VAR {"name":"score"}; input VALUE), variables_get (field VAR {"name":"score"}), math_change (field VAR {"name":"score"}; input DELTA), lists_create_with (inputs ADD0…; extraState {"itemCount":3}), lists_getIndex (fields MODE "GET", WHERE "FROM_START"|"LAST"|"RANDOM"; inputs VALUE (the list), AT), lists_length (input VALUE), procedures_defnoreturn (field NAME; statement STACK; top block), procedures_callnoreturn (extraState {"name":"my function"}).`;
  const EXAMPLE = `Example for app_add_blocks (one top block; nested blocks go in "inputs" as {"block": …}, the next statement in "next"):
{"type":"ea_on_event","fields":{"COMP":"Button1","EVENT":"click"},"inputs":{"DO":{"block":{"type":"ea_set","fields":{"COMP":"Text1","PROP":"text"},"inputs":{"VALUE":{"block":{"type":"text","fields":{"TEXT":"Hello!"}}}},"next":{"block":{"type":"ea_sound_play","fields":{"SOUND":"pop"}}}}}}}
Numbers and colors: {"block":{"type":"math_number","fields":{"NUM":5}}}, {"block":{"type":"ea_color","fields":{"COLOR":"#ef4444"}}}. Property keys (PROP) are the keys from app_describe, like text, color, background, value, visible.`;
  function coerce(spec, v) {
    if (!spec) return v;
    if (spec.kind === 'number') { const n = Number(v); return Number.isFinite(n) ? n : spec.default; }
    if (spec.kind === 'bool') return v === true || v === 'true' || v === 1;
    if (spec.kind === 'size') return v === 'auto' || v === 'fill' ? v : (Number.isFinite(Number(v)) ? Number(v) : 'auto');
    if (spec.kind === 'select') return spec.options.some(([k]) => k === v) ? v : spec.default;
    return v == null ? '' : String(v);
  }
  function cleanProps(type, props) {
    const out = {}, bad = [];
    for (const [k, v] of Object.entries(props || {})) { const spec = COMPONENTS[type].props[k]; if (!spec) { bad.push(k); continue; } out[k] = coerce(spec, v); }
    return { props: out, bad };
  }
  function topLabel(b) { try { return b.toString(60).replace(/\s+/g, ' '); } catch { return b.type; } }
  /** Friendly problems with blocks written as JSON: unknown types, fields and inputs, with what is allowed instead. */
  function checkBlockJson(json) {
    const hw = new Blockly.Workspace(); hw.eapp = app; const problems = [];
    const names = (blk, kind) => (kind === 'field' ? blk.inputList.flatMap((i) => i.fieldRow.map((f) => f.name).filter(Boolean)) : blk.inputList.map((i) => i.name).filter(Boolean)).join(', ') || 'none';
    const walk = (b) => {
      if (!b || typeof b !== 'object') return;
      if (!Blockly.Blocks[b.type]) { problems.push(`unknown block type "${b.type}"`); return; }
      let blk; try { blk = hw.newBlock(b.type); } catch (e) { problems.push(`${b.type}: ${e.message}`); return; }
      if (b.extraState && blk.loadExtraState) { try { blk.loadExtraState(b.extraState); } catch { /* checked when built */ } }
      for (const k of Object.keys(b.fields || {})) if (!blk.getField(k)) problems.push(`${b.type} has no field ${k} (its fields: ${names(blk, 'field')})`);
      for (const [k, v] of Object.entries(b.inputs || {})) { if (!blk.getInput(k)) problems.push(`${b.type} has no input ${k} (its inputs: ${names(blk, 'input')})`); walk(v?.block); walk(v?.shadow); }
      if (b.next) { if (!blk.nextConnection) problems.push(`nothing can go after ${b.type}`); walk(b.next.block); }
    };
    try { walk(json); } finally { hw.dispose(); }
    return problems;
  }
  async function aiCall(name, a = {}) {
    switch (name) {
      case 'describe': {
        const tops = withBlocks((w) => w.getTopBlocks(true).map((b) => `- id ${b.id}: ${topLabel(b)}${b.isEnabled() ? '' : ' (not inside an event, never runs)'}`));
        const props = [...new Set(allComponents(app).map((x) => x.c.type))].map((t) => `${t}: ${Object.entries(COMPONENTS[t].props).map(([k, p]) => k + (p.kind === 'select' ? ' (' + p.options.map((o) => o[0]).join('|') + ')' : ' (' + p.kind + ')')).join(', ')}`);
        const pics = Object.entries(app.images || {}).map(([id, im]) => `${id} ("${im.name}")`).join(', ');
        return `${describeApp(app)}\nPictures (use the id in Picture things and ea_picture blocks): ${pics || 'none'}\n\nSettings each kind of thing has:\n${props.join('\n') || '(nothing on the screens yet)'}\nScreens: ${Object.keys(SCREEN_PROPS).join(', ')}\n\nTop blocks:\n${tops.join('\n') || '(none)'}\n\nThe blocks as JavaScript:\n${code('read') || '(no blocks yet)'}`;
      }
      case 'reference': return `Block types made for these apps:\n${blockReference()}\n\n${STD_BLOCKS}\n\n${EXAMPLE}`;
      case 'check': return withBlocks((w) => checkApp(app, w)).map((x) => `${x.level}: ${x.text}${x.blockId ? ' (block ' + x.blockId + ')' : ''}`).join('\n');
      case 'add_thing': {
        const type = String(a.type || '').toLowerCase(); if (!COMPONENTS[type]) return { error: `Unknown type "${a.type}". Use one of: ${COMPONENT_ORDER.join(', ')}` };
        const { props, bad } = cleanProps(type, a.props);
        let made = null;
        if (a.inside) {
          const row = findByName(app, a.inside); if (!row || row.c.type !== 'row') return { error: `"${a.inside}" is not a Row. Add a row first, then put things inside it.` };
          if (type === 'row') return { error: 'Rows cannot go inside rows.' };
          designer.edit('Add ' + COMPONENTS[type].label, () => { made = newComponent(app, type, props); const n = cleanName(a.name || ''); if (n && !nameTaken(app, n)) made.name = n; row.c.children.push(made); });
        } else made = designer.addComponent(type, props, { screen: a.screen, name: a.name });
        return { ok: true, name: made.name, ignored_settings: bad.length ? bad : undefined };
      }
      case 'set_property': {
        const scr = app.screens.find((x) => x.name === a.name);
        if (scr) { if (!(a.prop in SCREEN_PROPS)) return { error: `Screens have: ${Object.keys(SCREEN_PROPS).join(', ')}` }; designer.edit('Change ' + scr.name, () => { scr[a.prop] = coerce(SCREEN_PROPS[a.prop], a.value); }); return { ok: true }; }
        const f = findByName(app, a.name); if (!f) return { error: `Nothing is called "${a.name}".` };
        const spec = COMPONENTS[f.c.type].props[a.prop]; if (!spec) return { error: `${f.c.name} has no "${a.prop}". It has: ${Object.keys(COMPONENTS[f.c.type].props).join(', ')}` };
        designer.edit('Change ' + f.c.name, () => { f.c.props[a.prop] = coerce(spec, a.value); }); return { ok: true, value: f.c.props[a.prop] };
      }
      case 'rename_thing': { const f = findByName(app, a.name); if (!f) return { error: `Nothing is called "${a.name}".` }; const ok = designer.rename(f.c.id, a.new_name); return ok ? { ok: true, name: f.c.name } : { error: 'That name is taken or not allowed (letters, numbers and _ only).' }; }
      case 'remove_thing': { const f = findByName(app, a.name); if (!f) return { error: `Nothing is called "${a.name}".` }; designer.remove(f.c.id); return { ok: true }; }
      case 'add_screen': { const s = designer.addScreenNamed(a.name, a.title); return { ok: true, name: s.name }; }
      case 'add_blocks': {
        let json = a.blocks; if (typeof json === 'string') { try { json = JSON.parse(json); } catch (e) { return { error: 'blocks is not valid JSON: ' + e.message }; } }
        if (!json || typeof json !== 'object' || !json.type) return { error: 'Give one top block as an object with a "type".' };
        const unknown = new Set(); const walk = (b) => { if (!b || typeof b !== 'object') return; if (b.type && !Blockly.Blocks[b.type]) unknown.add(b.type); for (const v of Object.values(b.inputs || {})) { walk(v.block); walk(v.shadow); } if (b.next) walk(b.next.block); }; walk(json);
        if (unknown.size) return { error: `Unknown block type(s): ${[...unknown].join(', ')}. Call app_block_reference for the list.` };
        const problems = checkBlockJson(json); if (problems.length) return { error: 'Those blocks need fixing: ' + problems.slice(0, 6).join('; ') };
        const test = headless(app); try { Blockly.serialization.blocks.append(json, test); } catch (e) { test.dispose(); return { error: 'Those blocks could not be built: ' + e.message }; } test.dispose();
        const w = ws || headless(app); const before = w.getTopBlocks(false).length;
        const box = before && w.rendered ? w.getBlocksBoundingBox() : null;
        const lowest = before ? Math.max(...w.getTopBlocks(false).map((b) => b.getRelativeToSurfaceXY().y)) : 0;
        const placed = { ...json, x: Number.isFinite(a.x) ? a.x : 30, y: Number.isFinite(a.y) ? a.y : (box ? box.bottom + 40 : before ? lowest + 260 : 30) };
        let made, runs; Blockly.Events.setGroup(true); try { made = Blockly.serialization.blocks.append(placed, w, { recordUndo: true }); } finally { Blockly.Events.setGroup(false); }
        runs = !made.previousConnection && !made.outputConnection; const madeId = made.id;
        app.blocks = Blockly.serialization.workspaces.save(w); if (w !== ws) w.dispose(); changed('blocks');
        const js = withBlocks((ww) => generate(ww, 'read'));
        return { ok: true, id: madeId, runs, note: runs ? undefined : 'This block is not an event, so it will not run until it is inside one.', code: js.slice(0, 1500) };
      }
      case 'remove_blocks': { const w = ws || headless(app); const b = w.getBlockById(a.id); if (!b) { if (w !== ws) w.dispose(); return { error: 'No block with that id. Call app_describe to see the ids.' }; } b.dispose(true); app.blocks = Blockly.serialization.workspaces.save(w); if (w !== ws) w.dispose(); changed('blocks'); return { ok: true }; }
      case 'run': {
        const mark = consoleList.children.length; run(); await new Promise((r) => setTimeout(r, Math.min(8000, Math.max(800, (a.seconds || 2) * 1000))));
        const lines = [...consoleList.children].slice(mark).map((r) => (r.classList.contains('ba-log-error') ? 'ERROR: ' : '') + r.querySelector('.grow')?.textContent).filter(Boolean);
        return { ran: true, console: lines.join('\n') || '(nothing printed)', screen: frame ? 'running in the preview' : 'stopped' };
      }
      default: return { error: 'Unknown action ' + name };
    }
  }

  /* ---------- start ---------- */
  const firstView = app.blocks?.blocks?.blocks?.length ? 'blocks' : 'design';
  requestAnimationFrame(() => { if (!disposed) { show(firstView); if (app.lesson && lessonById(app.lesson.id)) { lessonDone = app.lesson.step >= lessonById(app.lesson.id).steps.length; showLessons(); } } });
  device.style.display = 'none'; stopBtn.disabled = true;

  return {
    el,
    get app() { return app; }, get workspace() { return ensureWorkspace(); }, get view() { return view; }, designer,
    show, run, stop, code, log, showBlock, ensureWorkspace, showChecks, showLessons, startLesson, closePanel, withBlocks,
    check: () => withBlocks((w) => checkApp(app, w)), aiCall,
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    changed, refreshToolbox: () => refreshToolbox(),
    /** Replace the whole app (AI tools, templates). */
    load(textOrApp) {
      app = parseApp(textOrApp); setCurrentApp(app);
      if (ws) { ws.eapp = app; ws.clear(); if (app.blocks) Blockly.serialization.workspaces.load(app.blocks, ws, { recordUndo: false }); ws.updateToolbox(toolbox(app)); }
      designer.screenId = app.screens[0].id; save(); if (view === 'code') showCode(); if (running) run();
    },
    undo() { if (view === 'blocks' && ws) ws.undo(false); else if (view === 'design') designer.undo(); },
    redo() { if (view === 'blocks' && ws) ws.undo(true); else if (view === 'design') designer.redo(); },
    onShow() { setCurrentApp(app); if (view === 'blocks' && ws) requestAnimationFrame(() => Blockly.svgResize(ws)); if (view === 'design') designer.fit(); fitPreview(); },
    flush() { save.cancel(); saveBlocks.cancel(); if (ws && !disposed) app.blocks = Blockly.serialization.workspaces.save(ws); onChange(serializeApp(app)); },
    dispose() { disposed = true; stop(true); window.removeEventListener('message', onMessage); try { ws?.dispose(); } catch { /* already gone */ } ws = null; codeView?.destroy(); listeners.clear(); },
    path,
  };
}
