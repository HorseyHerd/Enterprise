// Enterprise Code: write and run programs in any language, with an AI pair programmer.
import * as CM from 'codemirror';
import { h, clear, injectCSS, debounce, uid, fmtBytes, isTyping, mod, escapeHtml } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, emptyState, tabs, splitter, textInput, segmented } from '../../core/ui.js';
import { zip } from '../../core/zip.js';
import { LANGS, langFromPath } from '../../core/runners.js';
import { TEMPLATES } from './templates.js';
import { lineDiff, renderDiff } from './diff.js';
import { CODE_CSS } from './code-css.js';
import { createCommandsPanel } from './commands-panel.js';
import { createBuild, buildEditorExt, diagsEffect, problemPos } from './build-panel.js';
import { REF_LANGS, refLangFor, loadReference, searchReference } from './reference/index.js';
import { newApp, serializeApp, parseApp, describeApp } from './blocks/app-model.js';
import { BLOCK_TEMPLATES } from './blocks/templates-blocks.js';
import { LESSONS, lessonById } from './blocks/coach.js';

const LANG_EXT = {
  js: () => CM.javascript(), mjs: () => CM.javascript(), cjs: () => CM.javascript(), jsx: () => CM.javascript({ jsx: true }), ts: () => CM.javascript({ typescript: true }), tsx: () => CM.javascript({ jsx: true, typescript: true }),
  py: () => CM.python(), html: () => CM.html(), htm: () => CM.html(), css: () => CM.css(), json: () => CM.json(), md: () => CM.markdown(), markdown: () => CM.markdown(),
  c: () => CM.cpp(), h: () => CM.cpp(), cpp: () => CM.cpp(), cc: () => CM.cpp(), hpp: () => CM.cpp(), java: () => CM.java(), rs: () => CM.rust(), sql: () => CM.sql(), php: () => CM.php(),
  xml: () => CM.xml(), svg: () => CM.xml(), go: () => CM.go(), yaml: () => CM.yaml(), yml: () => CM.yaml(),
  sh: () => CM.StreamLanguage.define(CM.shell), bash: () => CM.StreamLanguage.define(CM.shell), rb: () => CM.StreamLanguage.define(CM.ruby), lua: () => CM.StreamLanguage.define(CM.lua), swift: () => CM.StreamLanguage.define(CM.swift),
  cs: () => CM.StreamLanguage.define(CM.csharp), kt: () => CM.StreamLanguage.define(CM.kotlin), scala: () => CM.StreamLanguage.define(CM.scala), dart: () => CM.StreamLanguage.define(CM.dart), hs: () => CM.StreamLanguage.define(CM.haskell),
  pl: () => CM.StreamLanguage.define(CM.perl), r: () => CM.StreamLanguage.define(CM.r), ps1: () => CM.StreamLanguage.define(CM.powerShell), toml: () => CM.StreamLanguage.define(CM.toml), jl: () => CM.StreamLanguage.define(CM.julia),
  dockerfile: () => CM.StreamLanguage.define(CM.dockerFile), fs: () => CM.StreamLanguage.define(CM.fSharp), ml: () => CM.StreamLanguage.define(CM.oCaml), d: () => CM.StreamLanguage.define(CM.d), elm: () => CM.StreamLanguage.define(CM.elm),
  clj: () => CM.StreamLanguage.define(CM.clojure), erl: () => CM.StreamLanguage.define(CM.erlang), f90: () => CM.StreamLanguage.define(CM.fortran), pas: () => CM.StreamLanguage.define(CM.pascal), groovy: () => CM.StreamLanguage.define(CM.groovy),
  vb: () => CM.StreamLanguage.define(CM.vb), lisp: () => CM.StreamLanguage.define(CM.commonLisp), scm: () => CM.StreamLanguage.define(CM.scheme), cmake: () => CM.StreamLanguage.define(CM.cmake), v: () => CM.StreamLanguage.define(CM.verilog), vhd: () => CM.StreamLanguage.define(CM.vhdl), m: () => CM.StreamLanguage.define(CM.octave), glsl: () => CM.StreamLanguage.define(CM.shader), diff: () => CM.StreamLanguage.define(CM.diff),
};
const extOf = (p) => (p.toLowerCase().endsWith('dockerfile') ? 'dockerfile' : (p.split('.').pop() || '').toLowerCase());
const langFor = (p) => (LANG_EXT[extOf(p)] || (() => []))();
const isBlockFile = (p) => !!p && /\.eapp$/i.test(p);
const CODE_GUIDE = 'You are a senior engineer pair-programming. Read files before changing them, make focused changes (prefer edit_file for small edits), then run the code to verify. For compiled languages (C, C++, C#, Rust, Go, Java, Kotlin, Swift, Zig), build_project compiles the project into an app and lists errors by file and line: use it to check your changes. Keep explanations short. Never claim code works unless you ran or built it.';
const BLOCK_GUIDE = 'The open file is a block app (.eapp): an app made with blocks, probably by someone learning to code, maybe a child. Help first, do second: explain simply, give one hint at a time, and name the blocks to use as they appear in the toolbox (for example: Blocks → Screen1 → Button1 → “when Button1 is clicked”). Encourage them to try it themselves. Only build or change the app with the app_* tools when they clearly ask you to; then call app_describe first, app_block_reference before app_add_blocks, and app_check plus app_run afterwards. Keep blocks small and readable, give things clear names, and never claim the app works unless app_run showed it.';

export default async function create(ctx) {
  injectCSS('code', CODE_CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('code', () => ({ files: {}, open: [], active: null, folder: null, runTarget: 'auto' }));
  const states = new Map(); // path -> EditorState (keeps undo history per file)
  const dirty = new Set(); // disk-backed files with unsaved changes
  let tools = null; if (platform.service) platform.exec.tools().then((t) => { tools = t; renderStatus(); }).catch(() => { });

  /* ---------- Editor ---------- */
  const themeC = new CM.Compartment(), langC = new CM.Compartment();
  const isDark = () => document.documentElement.dataset.theme !== 'light';
  const themeExt = () => isDark() ? [CM.oneDark] : [CM.syntaxHighlighting(CM.defaultHighlightStyle, { fallback: true }), CM.EditorView.theme({ '&': { backgroundColor: '#ffffff' }, '.cm-gutters': { backgroundColor: '#f6f7f9', borderRight: '1px solid #e3e6eb' } })];
  const baseExt = () => [
    CM.lineNumbers(), CM.highlightActiveLineGutter(), CM.highlightSpecialChars(), CM.history(), CM.foldGutter(), CM.drawSelection(), CM.dropCursor(), CM.EditorState.allowMultipleSelections.of(true),
    CM.indentOnInput(), CM.bracketMatching(), CM.closeBrackets(), CM.autocompletion(), CM.rectangularSelection(), CM.crosshairCursor(), CM.highlightActiveLine(), CM.highlightSelectionMatches(),
    CM.keymap.of([...CM.closeBracketsKeymap, ...CM.defaultKeymap, ...CM.searchKeymap, ...CM.historyKeymap, ...CM.foldKeymap, ...CM.completionKeymap, CM.indentWithTab,
      { key: 'Mod-Enter', run: () => { run(); return true; } }, { key: 'Mod-s', run: () => { saveActive(); return true; } }, { key: 'F1', run: () => { lookUp(); return true; } },
      { key: 'Mod-Shift-b', run: () => { if (!build) return false; build.build(); return true; } }, { key: 'F5', run: () => { if (!build) return false; build.build({ run: true }); return true; } }]),
    buildEditorExt,
    CM.EditorView.updateListener.of((u) => { if (u.docChanged && current) { st.files[current] = u.state.doc.toString(); if (st.folder) dirty.add(current); else project.touch('code'); renderTabs(); livePreview(); } }),
    CM.EditorView.theme({ '&': { height: '100%', fontSize: '13.5px' }, '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.6' } }),
  ];
  const editorHost = h('div.code-editor');
  const view = new CM.EditorView({ parent: editorHost, state: CM.EditorState.create({ doc: '', extensions: [baseExt(), themeC.of(themeExt()), langC.of([])] }) });
  ctx.bus.on('theme', () => { for (const [p, s] of states) states.set(p, s); view.dispatch({ effects: themeC.reconfigure(themeExt()) }); });
  let current = null;

  function stateFor(path) {
    if (!states.has(path)) {
      let s = CM.EditorState.create({ doc: st.files[path] ?? '', extensions: [baseExt(), themeC.of(themeExt()), langC.of(langFor(path))] });
      const list = build?.problems() || []; if (list.some((d) => d.file === path)) s = s.update(diagsEffect(s, path, list)).state;
      states.set(path, s);
    }
    return states.get(path);
  }
  function openFile(path) {
    if (!(path in st.files)) return;
    if (current && current !== path && !isBlockFile(current)) states.set(current, view.state);
    current = path; st.active = path; if (!st.open.includes(path)) st.open.push(path);
    if (isBlockFile(path)) { showBlockFile(path); renderTabs(); renderTree(); renderStatus(); emptyEd.style.display = 'none'; return; }
    hideBlockFiles();
    const s = stateFor(path);
    if (s.doc.toString() !== (st.files[path] ?? '')) states.set(path, s.update({ changes: { from: 0, to: s.doc.length, insert: st.files[path] ?? '' } }).state);
    view.setState(states.get(path)); view.dispatch({ effects: themeC.reconfigure(themeExt()) });
    renderTabs(); renderTree(); renderStatus(); view.focus(); emptyEd.style.display = 'none';
    cmds.followFile(path);
  }
  function closeFile(path) {
    dropBlockApp(path);
    st.open = st.open.filter((p) => p !== path); if (current === path) { current = null; const next = st.open[st.open.length - 1]; if (next) openFile(next); else { hideBlockFiles(); view.setState(CM.EditorState.create({ doc: '' })); emptyEd.style.display = ''; renderTabs(); } } else renderTabs();
  }

  /* ---------- Block apps (.eapp): build apps with blocks ---------- */
  const blockApps = new Map(); // path -> block app editor
  const blockHost = h('div.code-block-host', { style: { display: 'none' } });
  let blockModule = null;
  async function showBlockFile(path) {
    center.classList.add('code-blocks-mode'); blockHost.style.display = '';
    for (const [p, b] of blockApps) b.el.style.display = p === path ? '' : 'none';
    let b = blockApps.get(path);
    if (!b) {
      const wait = h('div.code-block-loading', icon('puzzle', 20), 'Getting the blocks ready…'); blockHost.append(wait);
      try { blockModule ||= await import('./blocks/block-app.js'); } catch (e) { wait.remove(); toast('Block coding could not start: ' + e.message, { kind: 'error' }); return; }
      wait.remove();
      if (current !== path || !(path in st.files)) return;
      b = blockApps.get(path);
      if (!b) {
        const appStore = () => ((st.appStore ||= {})[path] ||= {});
        b = blockModule.createBlockApp(ctx, {
          text: st.files[path], path,
          onChange: (t) => { if (!(path in st.files)) return; st.files[path] = t; if (st.folder) { dirty.add(path); renderTabs(); } else project.touch('code'); },
          store: () => ({ ...appStore() }),
          onStore: (k, v) => { const o = appStore(); if (v === undefined) delete o[k]; else o[k] = v; project.touch('code'); },
          onCodeFiles: (files, open) => { for (const [k, v] of Object.entries(files)) setFile(k, v); if (open) openFile(open); },
          onNewLesson: (id) => newLessonApp(id),
        });
        blockApps.set(path, b); blockHost.append(b.el); blockAppReady(b);
      }
    }
    b.el.style.display = ''; b.onShow();
  }
  function hideBlockFiles() { center.classList.remove('code-blocks-mode'); blockHost.style.display = 'none'; }
  function dropBlockApp(path) { const b = blockApps.get(path); if (!b) return; try { b.flush(); } catch { /* closed */ } b.dispose(); b.el.remove(); blockApps.delete(path); }
  const activeBlockApp = () => (isBlockFile(current) ? blockApps.get(current) : null);
  function blockAppReady(b) { blockAppHooks.forEach((fn) => fn(b)); }
  const blockAppHooks = [];
  function newLessonApp(id) {
    const L = lessonById(id); if (!L) return;
    const app = newApp({ name: L.title }); app.lesson = { id, step: 0 };
    let file = `Lesson - ${L.title}.eapp`, i = 2; while (file in st.files) file = `Lesson - ${L.title} ${i++}.eapp`;
    setFile(file, serializeApp(app), { open: true }); return file;
  }
  async function newBlockApp(template) {
    const t = typeof template === 'string' ? BLOCK_TEMPLATES.find((x) => x.id === template) : template;
    const base = (t && t.id !== 'blank' ? t.name : await ask({ title: 'New block app', label: 'What is your app called?', value: 'My app', okLabel: 'Create' }))?.trim();
    if (!base) return;
    let name = base.replace(/[\\/:*?"<>|]+/g, '').trim() || 'My app', file = name + '.eapp', i = 2;
    while (file in st.files) file = `${name} ${i++}.eapp`;
    const app = t?.make ? t.make() : newApp({ name }); if (app.blocks) app.fresh = true;
    app.name = t && t.id !== 'blank' ? t.name : name;
    setFile(file, serializeApp(app), { open: true });
    return file;
  }
  function setFile(path, content, { open = false } = {}) {
    st.files[path] = content; const ba = blockApps.get(path); if (ba) ba.load(content);
    if (states.has(path)) { const s = states.get(path); states.set(path, s.update({ changes: { from: 0, to: s.doc.length, insert: content } }).state); }
    if (current === path) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } });
    if (st.folder) dirty.add(path); project.touch('code'); if (open) openFile(path); renderTree(); renderTabs();
  }

  /* ---------- Layout ---------- */
  const tree = h('div.code-tree');
  const tabsBar = h('div.code-tabs');
  const emptyEd = h('div.code-empty');
  const outTabs = h('div.code-out-tabs');
  const output = h('pre.code-output.selectable');
  const termOut = h('pre.code-output.selectable');
  const termIn = h('input.code-term-in', { placeholder: 'Type a command and press Enter (runs on this computer)', spellcheck: false });
  const termBox = h('div.code-term', termOut, h('div.code-term-row', h('span.code-term-cwd'), termIn));
  const previewFrame = h('iframe.code-preview-frame', { sandbox: 'allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-same-origin', title: 'Preview' });
  const previewBar = h('div.code-preview-bar', icon('globe', 13), h('span.code-preview-url', 'Preview'), h('div.spacer'), iconBtn('refresh-cw', 'Reload', () => run(), { size: 'sm' }), iconBtn('external-link', 'Open in a new window', () => previewUrl && window.open(previewUrl), { size: 'sm' }), iconBtn('x', 'Close preview', () => showPreview(false), { size: 'sm' }));
  const previewPane = h('div.code-preview', previewBar, previewFrame);
  const runIn = h('input.code-term-in', { placeholder: 'Type input for your app, then press Enter', spellcheck: false });
  const runRow = h('div.code-term-row.code-run-row', { style: { display: 'none' } }, icon('corner-down-left', 13), runIn);
  const outBox = h('div.code-term.code-outbox', output, runRow);
  const buildHost = h('div.code-build-host', { style: { display: 'none' } });
  const buildSlot = h('div.code-build-slot', { style: { display: 'contents' } });
  let build = null, runInput = null;
  runIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key !== 'Enter') return; const v = runIn.value; runIn.value = ''; runInput?.(v); });
  const outPanel = h('div.code-bottom', outTabs, h('div.code-out-body', outBox, buildHost, termBox));
  // Node.js and the Terminal come with the desktop app's local service; the web and Android apps run code in the page.
  const runTarget = select({ options: [{ value: 'auto', label: 'Run: automatic' }, { value: 'browser', label: 'Run JS in sandbox' }, ...(platform.service ? [{ value: 'node', label: 'Run JS with Node.js' }] : [])], value: !platform.service && st.runTarget === 'node' ? 'auto' : st.runTarget, onChange: (v) => (st.runTarget = v), cls: 'code-target' });
  const statusEl = h('div.code-status');
  const cmdsBtn = button({ icon: 'book-open', label: 'Commands', size: 'sm', title: 'Commands for this language: read, search and insert them (F1)', onClick: () => showCommands(cmds.el.style.display === 'none') });
  const side = h('aside.app-side.code-side',
    h('div.panel-head', h('span.grow', 'Files'), iconBtn('file-plus', 'New file', () => newFile()), iconBtn('folder-plus', 'New folder', () => newFolder()), iconBtn('ellipsis', 'More', (e) => dropdown(e.currentTarget, projectMenu()))),
    tree);
  const editorCol = h('div.code-editor-col', tabsBar, h('div.code-editor-wrap', editorHost, emptyEd, blockHost));
  const cmds = createCommandsPanel({
    getView: () => (current && !isBlockFile(current) ? view : null), getFile: () => current,
    toTerminal: (cmd) => putInTerminal(cmd), askAI: (q) => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', q); }, onClose: () => showCommands(false),
  });
  const cmdsResizer = h('div.resizer');
  const mainRow = h('div.code-main-row', editorCol, h('div.resizer'), previewPane, cmdsResizer, cmds.el);
  const bottomResizer = h('div.resizer.y');
  const center = h('div.app-center', h('div.app-toolbar',
    button({ icon: 'play', label: 'Run', variant: 'primary', size: 'sm', title: 'Run (Ctrl+Enter)', onClick: () => run() }), runTarget,
    button({ icon: 'square', label: 'Stop', size: 'sm', onClick: () => stopRun() }), h('div.sep'),
    platform.build?.available ? buildSlot : null, platform.build?.available ? h('div.sep') : null,
    button({ icon: 'sparkles', label: 'Ask AI', size: 'sm', variant: 'subtle', onClick: () => { shell.toggleAI(true); } }),
    button({ icon: 'bug', label: 'Fix error', size: 'sm', onClick: () => fixError() }),
    button({ icon: 'lightbulb', label: 'Explain', size: 'sm', title: 'Explain the selected code', onClick: () => explainSelection() }), h('div.sep'),
    cmdsBtn,
    h('div.spacer'), statusEl), mainRow, bottomResizer, outPanel);
  const el = h('div.code', h('div.app-layout', side, h('div.resizer'), center));
  splitter(el.querySelector('.app-layout > .resizer'), side, { side: 'right', min: 160, max: 420, storeKey: 'code-side' });
  splitter(mainRow.children[1], previewPane, { side: 'left', min: 240, max: 1200, storeKey: 'code-preview' });
  splitter(bottomResizer, outPanel, { side: 'top', min: 80, max: 600, storeKey: 'code-bottom' });
  splitter(cmdsResizer, cmds.el, { side: 'left', min: 260, max: 760, storeKey: 'code-cmds' });
  const CMDS_KEY = 'enterprise.code.commands';
  /** Show or hide the Commands panel (remembered between sessions). */
  function showCommands(on, opts) {
    cmds.el.style.display = on ? '' : 'none'; cmdsResizer.style.display = on ? '' : 'none'; cmdsBtn.classList.toggle('active', !!on);
    try { localStorage.setItem(CMDS_KEY, on ? '1' : '0'); } catch { }
    if (on) cmds.show(opts); else if (current && !isBlockFile(current)) view.focus();
  }
  /** Look up the selected text, or the word at a position (default: the cursor), in the Commands panel. */
  function lookUp(pos) {
    if (!current || isBlockFile(current)) { showCommands(true); return; }
    const { state } = view; const sel = state.selection.main;
    let text = !sel.empty && (pos == null || (pos >= sel.from && pos <= sel.to)) ? state.sliceDoc(sel.from, sel.to) : '';
    if (!text) { const w = state.wordAt(pos ?? sel.head); if (w) text = state.sliceDoc(w.from, w.to); }
    text = text.trim(); if (text.length > 40 || text.includes('\n')) text = '';
    showCommands(true, { find: text });
  }
  /** Put a command into the Terminal's input line, ready to run with Enter. */
  function putInTerminal(cmd) {
    const lines = cmd.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    if (!platform.service) { navigator.clipboard?.writeText(lines.join('\n')).catch(() => { }); toast('Copied the command. The Terminal is in the Enterprise desktop app for Windows, macOS and Linux.', { ms: 4000 }); return; }
    showOut('terminal'); renderOutTabs();
    termIn.value = lines.join(' && '); termIn.focus(); termIn.setSelectionRange(termIn.value.length, termIn.value.length);
    toast('Check the command, then press Enter in the Terminal to run it.', { ms: 3000 });
  }
  /* Right-click in the editor */
  editorHost.addEventListener('contextmenu', (e) => {
    if (!current || isBlockFile(current)) return;
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }); const { state } = view; const sel = state.selection.main;
    const inSel = !sel.empty && pos != null && pos >= sel.from && pos <= sel.to;
    if (!inSel && pos != null) view.dispatch({ selection: { anchor: pos } });
    const w = !inSel && pos != null ? state.wordAt(pos) : null; const word = inSel ? state.sliceDoc(sel.from, sel.to).trim() : w ? state.sliceDoc(w.from, w.to) : '';
    const short = word && word.length <= 40 && !word.includes('\n') ? word : '';
    const selected = () => { const m = view.state.selection.main; return view.state.sliceDoc(m.from, m.to); };
    contextMenu(e, [
      { label: 'Cut', icon: 'scissors', shortcut: 'Ctrl+X', disabled: !inSel, onClick: () => { navigator.clipboard?.writeText(selected()); view.dispatch(view.state.replaceSelection('')); view.focus(); } },
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !inSel, onClick: () => { navigator.clipboard?.writeText(selected()); view.focus(); } },
      { label: 'Paste', icon: 'clipboard-paste', shortcut: 'Ctrl+V', onClick: async () => { try { const t = await navigator.clipboard.readText(); view.dispatch(view.state.replaceSelection(t)); } catch { toast('Use Ctrl+V to paste here.'); } view.focus(); } },
      { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => { view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } }); view.focus(); } }, '-',
      { label: short ? `Look up “${short.length > 24 ? short.slice(0, 24) + '…' : short}” in Commands` : 'Show the command list', icon: 'book-open', shortcut: 'F1', onClick: () => lookUp(pos ?? undefined) },
      { label: inSel ? 'Explain the selected code' : 'Explain this file', icon: 'lightbulb', onClick: () => explainSelection() },
      { label: 'Fix the last error', icon: 'bug', disabled: !lastError, onClick: () => fixError() },
    ]);
  });

  let outTab = 'output';
  function showOut(v) {
    outTab = v; outBox.style.display = v === 'output' ? '' : 'none'; buildHost.style.display = v === 'build' ? '' : 'none'; termBox.style.display = v === 'terminal' ? '' : 'none';
    if (v === 'terminal') termIn.focus(); if (v === 'build') build?.refreshIdle();
  }
  const renderOutTabs = () => {
    const items = [{ value: 'output', label: 'Output', icon: 'terminal' }, ...(platform.build?.available ? [{ value: 'build', label: 'Build', icon: 'hammer' }] : []), ...(platform.service ? [{ value: 'terminal', label: 'Terminal', icon: 'command' }] : [])];
    const t = tabs({ items, value: outTab, onChange: (v) => showOut(v) });
    const c = build?.counts();
    if (c && (c.errors || c.warnings || c.running)) [...t.children].find((b) => b._v === 'build')?.append(h('span', { class: 'code-tab-badge' + (c.running ? ' busy' : c.errors ? ' err' : ' warn') }, c.running ? '…' : String(c.errors || c.warnings)));
    clear(outTabs).append(t, h('div.spacer'));
    if (outTab !== 'build') outTabs.append(iconBtn('trash-2', 'Clear', () => { if (outTab === 'output') clear(output); else clear(termOut); }, { size: 'sm' }));
  };
  renderOutTabs(); showOut('output');
  /* ---------- Build: compile the project into an app ---------- */
  const PROJECT_FILE = /(^|\/)(Cargo\.toml|CMakeLists\.txt|go\.mod|pom\.xml|(build|settings)\.gradle(\.kts)?|build\.zig|(GNU)?[Mm]akefile|package\.json|[^/]+\.(csproj|fsproj|vbproj|sln|slnx))$/;
  const BUILD_SRC = /\.(c|h|cc|cpp|cxx|hpp|hh|hxx|rs|go|cs|java|kt|swift|zig|py|pyw)$/i;
  function buildSource() {
    if (current && !isBlockFile(current)) st.files[current] = view.state.doc.toString();
    const keys = Object.keys(st.files).filter((k) => typeof st.files[k] === 'string' && !k.endsWith('.keep') && !isBlockFile(k));
    let entry = current && !isBlockFile(current) && (BUILD_SRC.test(current) || PROJECT_FILE.test(current)) ? current : null;
    entry ||= keys.find((k) => PROJECT_FILE.test(k) && !k.includes('/')) || keys.find((k) => /(^|\/)main\.\w+$/i.test(k) && BUILD_SRC.test(k)) || keys.find((k) => BUILD_SRC.test(k)) || current || null;
    if (st.folder) return { dir: st.folder, entry };
    return { key: project.current?.id || 'code', name: project.current?.name || 'My app', files: Object.fromEntries(keys.map((k) => [k, st.files[k]])), entry };
  }
  function refreshBuildDiags() {
    const list = build?.problems() || [];
    for (const [p, s] of states) if (p !== current) states.set(p, s.update(diagsEffect(s, p, list)).state);
    if (current && !isBlockFile(current)) view.dispatch(diagsEffect(view.state, current, list));
    renderOutTabs();
  }
  function openAt(d, bid) {
    if (!(d.file in st.files)) { toast(`${d.file} is not part of this project.`, { ms: 2500 }); return; }
    openFile(d.file); if (isBlockFile(d.file)) return;
    let pos = problemPos(view.state, bid);
    if (pos == null) { const ln = view.state.doc.line(Math.max(1, Math.min(d.line || 1, view.state.doc.lines))); pos = ln.from + Math.max(0, Math.min((d.col || 1) - 1, ln.length)); }
    view.dispatch({ selection: { anchor: pos }, effects: CM.EditorView.scrollIntoView(pos, { y: 'center' }) }); view.focus();
  }
  if (platform.build?.available) {
    build = createBuild(ctx, {
      source: buildSource,
      prepare: async (quiet) => { if (current && !isBlockFile(current)) st.files[current] = view.state.doc.toString(); if (!quiet && st.folder && dirty.size) await saveAll(); },
      settings: () => (st.build ||= {}), saveSettings: () => project.touch('code'),
      showTab: () => { showOut('build'); renderOutTabs(); },
      onDiags: refreshBuildDiags, openAt, openPath: (p) => { if (!(p in st.files)) return false; openFile(p); return true; },
      setLastError: (t) => { lastError = t; },
      startOutput: (title) => { showOut('output'); renderOutTabs(); clear(output); log(title, 'dim'); },
      log: (t, cls) => log(t, cls),
      setInput: (fn) => { runInput = fn; runRow.style.display = fn ? '' : 'none'; if (fn && outTab === 'output') runIn.focus(); },
      toTerminal: (cmd) => putInTerminal(cmd), askAI: (q) => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', q); },
      onToolsChanged: () => platform.exec.tools().then((t) => { tools = t; renderStatus(); }).catch(() => { }),
      renderTabs: () => renderOutTabs(),
    });
    buildHost.append(build.el); buildSlot.append(build.toolbar);
  }
  { let on = false; try { on = localStorage.getItem(CMDS_KEY) === '1'; } catch { } cmds.el.style.display = on ? '' : 'none'; cmdsResizer.style.display = on ? '' : 'none'; cmdsBtn.classList.toggle('active', on); cmds.refresh(); }

  /* ---------- Tree ---------- */
  const collapsed = new Set();
  function renderTree() {
    clear(tree);
    const paths = Object.keys(st.files).sort((a, b) => { const da = a.split('/').length, db = b.split('/').length; return a.localeCompare(b, undefined, { numeric: true }); });
    if (!paths.length) { tree.append(h('div.code-tree-empty', 'No files yet.', h('br'), button({ label: 'Start a project', icon: 'plus', size: 'sm', variant: 'primary', onClick: () => templateDialog('code') }), h('br'), button({ label: 'Make an app with blocks', icon: 'puzzle', size: 'sm', onClick: () => templateDialog() }))); return; }
    const root = { children: new Map(), files: [] };
    for (const p of paths) { const parts = p.split('/'); let node = root; for (let i = 0; i < parts.length - 1; i++) { if (!node.children.has(parts[i])) node.children.set(parts[i], { children: new Map(), files: [], path: parts.slice(0, i + 1).join('/') }); node = node.children.get(parts[i]); } if (parts[parts.length - 1] !== '.keep') node.files.push(p); }
    const walk = (node, depth) => {
      for (const [name, child] of [...node.children].sort()) {
        const open = !collapsed.has(child.path);
        tree.append(h('div.code-node.dir', { style: { paddingLeft: 8 + depth * 14 + 'px' }, onclick: () => { open ? collapsed.add(child.path) : collapsed.delete(child.path); renderTree(); }, oncontextmenu: (e) => contextMenu(e, folderMenu(child.path)) }, icon(open ? 'chevron-down' : 'chevron-right', 13), icon(open ? 'folder-open' : 'folder', 14), h('span', name)));
        if (open) walk(child, depth + 1);
      }
      for (const p of node.files.sort()) {
        tree.append(h('div', { class: 'code-node file' + (p === current ? ' sel' : ''), style: { paddingLeft: 22 + depth * 14 + 'px' }, onclick: () => openFile(p), oncontextmenu: (e) => contextMenu(e, fileMenu(p)), title: p }, fileIcon(p), h('span', p.split('/').pop()), dirty.has(p) ? h('span.code-dirty', '●') : null));
      }
    };
    walk(root, 0);
  }
  const fileIcon = (p) => { const e = extOf(p); if (e === 'eapp') { const b = icon('puzzle', 14); b.style.color = '#4f6bff'; return b; } const c = { js: '#f7df1e', ts: '#3178c6', py: '#3776ab', html: '#e34f26', css: '#1572b6', json: '#999', md: '#888', rs: '#dea584', go: '#00add8', java: '#b07219', c: '#5c6bc0', cpp: '#f34b7d', cs: '#178600', rb: '#cc342d', php: '#777bb4' }[e]; const i = icon(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp'].includes(e) ? 'image' : 'file-code', 14); if (c) i.style.color = c; return i; };
  function fileMenu(p) { return [{ label: 'Open', onClick: () => openFile(p) }, { label: 'Rename…', icon: 'pencil', onClick: () => renamePath(p) }, { label: 'Duplicate', icon: 'copy', onClick: () => { const n = p.replace(/(\.\w+)?$/, ' copy$1'); setFile(n, st.files[p]); } }, '-', { label: 'Run this file', icon: 'play', onClick: () => { openFile(p); run(); } }, { label: 'Ask AI about this file', icon: 'sparkles', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Explain what ${p} does and suggest improvements.`); } }, '-', { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => deletePath(p) }]; }
  function folderMenu(dir) { return [{ label: 'New file here…', icon: 'file-plus', onClick: () => newFile(dir + '/') }, { label: 'Rename folder…', icon: 'pencil', onClick: () => renamePath(dir, true) }, { label: 'Delete folder', icon: 'trash-2', danger: true, onClick: () => deletePath(dir, true) }]; }
  async function newFile(prefix = '') { const n = await ask({ title: 'New file', value: prefix, placeholder: 'e.g. src/utils.js', okLabel: 'Create' }); if (!n?.trim()) return; const p = n.trim().replace(/^\/+/, ''); if (p in st.files) return openFile(p); setFile(p, starterFor(p), { open: true }); }
  async function newFolder() { const n = await ask({ title: 'New folder', placeholder: 'e.g. src', okLabel: 'Create' }); if (!n?.trim()) return; st.files[n.trim().replace(/\/+$/, '') + '/.keep'] = ''; project.touch('code'); renderTree(); }
  async function renamePath(p, isDir) {
    const n = await ask({ title: 'Rename', value: p }); if (!n?.trim() || n.trim() === p) return; const np = n.trim();
    for (const k of Object.keys(st.files)) if (k === p || (isDir && k.startsWith(p + '/'))) { const nk = np + k.slice(p.length); dropBlockApp(k); st.files[nk] = st.files[k]; delete st.files[k]; states.delete(k); st.open = st.open.map((o) => (o === k ? nk : o)); if (current === k) current = nk; }
    project.touch('code'); renderTree(); renderTabs(); if (current) openFile(current);
  }
  async function deletePath(p, isDir) {
    if (!(await confirmDialog({ title: `Delete ${p}?`, message: st.folder ? 'This also deletes it from the folder on your computer.' : '', okLabel: 'Delete', danger: true }))) return;
    for (const k of Object.keys(st.files)) if (k === p || (isDir && k.startsWith(p + '/'))) { dropBlockApp(k); delete st.files[k]; states.delete(k); if (st.open.includes(k)) closeFile(k); if (st.folder) platform.api('/api/fs/delete', { path: st.folder + '/' + k }).catch(() => { }); }
    project.touch('code'); renderTree();
  }
  const starterFor = (p) => extOf(p) === 'eapp' ? serializeApp(newApp({ name: p.split('/').pop().replace(/\.eapp$/i, '') || 'My app' })) : ({ html: '<!DOCTYPE html>\n<html>\n<head>\n  <meta charset="utf-8">\n  <title>New page</title>\n</head>\n<body>\n  \n</body>\n</html>\n', py: '# New Python file\n', js: '// New JavaScript file\n', md: '# Title\n' }[extOf(p)] || '');

  /* ---------- Tabs & status ---------- */
  function renderTabs() {
    clear(tabsBar);
    for (const p of st.open) tabsBar.append(h('div', { class: 'code-tab' + (p === current ? ' on' : ''), onclick: () => openFile(p), onauxclick: (e) => e.button === 1 && closeFile(p), title: p }, fileIcon(p), h('span', p.split('/').pop()), dirty.has(p) ? h('span.code-dirty', '●') : null, iconBtn('x', 'Close', (e) => { e.stopPropagation(); closeFile(p); }, { size: 'sm' })));
  }
  function renderStatus() {
    clear(statusEl);
    if (st.folder) statusEl.append(h('span.chip', { dataset: { tip: st.folder } }, icon('hard-drive', 12), st.folder.split(/[\\/]/).pop()));
    if (isBlockFile(current)) { statusEl.append(h('span.chip', icon('puzzle', 12), 'Block app')); return; }
    if (current) { const L = langFromPath(current); const ok = !L || ['javascript', 'html'].includes(L) || tools?.[L]?.available; statusEl.append(h('span.chip', icon(ok ? 'circle-check' : 'circle-alert', 12), LANGS[L]?.name || extOf(current).toUpperCase() || 'Text', !ok && tools ? ' (not installed)' : '')); }
  }

  /* ---------- Running ---------- */
  let running = null, previewUrl = null, workerRun = null;
  const isWeb = () => 'index.html' in st.files || (current && /\.(html?|css)$/.test(current));
  function log(text, cls = '') { output.append(h('span', { class: cls }, text)); output.scrollTop = output.scrollHeight; }
  function showPreview(on) { previewPane.style.display = on ? '' : 'none'; mainRow.children[1].style.display = on ? '' : 'none'; }
  showPreview(false);
  async function run() {
    if (isBlockFile(current)) { const b = activeBlockApp(); if (b) b.run(); return; }
    if (current) st.files[current] = view.state.doc.toString();
    if (st.folder && dirty.size) await saveAll();
    showOut('output'); renderOutTabs();
    const target = !platform.service && st.runTarget === 'node' ? 'auto' : st.runTarget; const file = current;
    if ((isWeb() && (!file || /\.(html?|css|js|mjs)$/.test(file)) && target !== 'node') || (file && /\.html?$/.test(file))) return runWeb();
    if (!file) { toast('Open a file to run.'); return; }
    const L = langFromPath(file);
    clear(output); log(`▶ ${file}\n`, 'dim');
    if (L === 'javascript' && (target === 'browser' || (target === 'auto' && !/require\(|from ['"](node:|fs|http|path)/.test(st.files[file] || '') ))) return runJSWorker(st.files[file]);
    if (L === 'python' && (!platform.service || (tools && !tools.python?.available))) return runPyodide(st.files[file]);
    if (!L) { log('Enterprise does not know how to run this file type yet.\n', 'err'); return; }
    if (!platform.service) { log(`Running ${LANGS[L].name} needs the Enterprise desktop app.\n`, 'err'); return; }
    if (tools && !tools[L]?.available) { log(`${LANGS[L].name} is not installed on this computer (looked for "${LANGS[L].tool}"). Install it, then restart Enterprise.\n`, 'err'); return; }
    const ctrl = new AbortController(); running = ctrl; const t0 = performance.now();
    try {
      const files = Object.fromEntries(Object.entries(st.files).filter(([k, v]) => v != null && !k.endsWith('.keep')));
      const r = await platform.exec.run({ lang: L, files, entry: file, stdin: stdinVal, signal: ctrl.signal, timeout: 120000 });
      if (r.stdout) log(r.stdout); if (r.stderr) log(r.stderr, 'err');
      log(`\n${r.code === 0 ? '✓' : '✗'} exited with code ${r.code} · ${(r.ms / 1000).toFixed(2)}s\n`, r.code === 0 ? 'ok' : 'err');
      lastError = r.code !== 0 ? (r.stderr || r.stdout).slice(-4000) : null;
    } catch (e) { if (e.name !== 'AbortError') log(e.message + '\n', 'err'); }
    finally { running = null; void t0; }
  }
  let stdinVal = ''; let lastError = null;
  function runJSWorker(code) {
    const src = `const send=(level,args)=>postMessage({level,args:args.map(a=>{try{return typeof a==='string'?a:JSON.stringify(a,null,2)}catch{return String(a)}})});
      for (const l of ['log','info','warn','error','debug']) console[l]=(...a)=>send(l,a);
      self.onerror=(m,s,line,col,e)=>{send('error',[String(e&&e.stack||m)]);};
      (async()=>{try{${code}\n}catch(e){send('error',[String(e&&e.stack||e)])} postMessage({done:true});})();`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); workerRun = w; const t0 = performance.now(); let errored = false;
    const timer = setTimeout(() => { w.terminate(); log('\n✗ Stopped after 20 seconds (infinite loop?)\n', 'err'); }, 20000);
    w.onmessage = (e) => { if (e.data.done) { clearTimeout(timer); log(`\n${errored ? '✗' : '✓'} finished in ${((performance.now() - t0) / 1000).toFixed(2)}s\n`, errored ? 'err' : 'ok'); w.terminate(); return; } const isErr = e.data.level === 'error'; if (isErr) { errored = true; lastError = e.data.args.join(' '); } log(e.data.args.join(' ') + '\n', isErr ? 'err' : e.data.level === 'warn' ? 'warn' : ''); };
  }
  let pyodide = null;
  async function runPyodide(code) {
    log('Using Python in the app (Pyodide). Install Python for full speed and packages.\n', 'dim');
    try {
      if (!pyodide) { log('Loading Python… (first time needs internet)\n', 'dim'); await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/pyodide/v0.28.0/full/pyodide.js'; s.onload = res; s.onerror = () => rej(new Error('Could not load Pyodide')); document.head.append(s); }); pyodide = await window.loadPyodide(); }
      pyodide.setStdout({ batched: (s) => log(s + '\n') }); pyodide.setStderr({ batched: (s) => log(s + '\n', 'err') });
      await pyodide.loadPackagesFromImports(code); await pyodide.runPythonAsync(code); log('\n✓ done\n', 'ok');
    } catch (e) { lastError = String(e.message || e); log(String(e.message || e) + '\n', 'err'); }
  }
  const CONSOLE_HOOK = `<script>(function(){var send=function(l,a){try{parent.postMessage({__ent:1,level:l,args:[].map.call(a,function(x){try{return typeof x==='string'?x:JSON.stringify(x)}catch(e){return String(x)}})},'*')}catch(e){}};['log','info','warn','error'].forEach(function(l){var o=console[l];console[l]=function(){send(l,arguments);o.apply(console,arguments)}});window.addEventListener('error',function(e){send('error',[e.message+' ('+(e.filename||'').split('/').pop()+':'+e.lineno+')'])});window.addEventListener('unhandledrejection',function(e){send('error',['Unhandled: '+(e.reason&&e.reason.message||e.reason)])});})();</script>`;
  async function runWeb() {
    clear(output); log('▶ Web preview\n', 'dim'); showPreview(true);
    const files = { ...st.files }; for (const k of Object.keys(files)) if (k.endsWith('.keep') || files[k] == null) delete files[k];
    let entry = current && /\.html?$/.test(current) ? current : 'index.html';
    if (!(entry in files)) { const html = Object.keys(files).find((k) => /\.html?$/.test(k)); if (!html) { files['index.html'] = `<!DOCTYPE html><html><body><script src="${current}"></script></body></html>`; entry = 'index.html'; } else entry = html; }
    files[entry] = files[entry].replace(/<head(\s[^>]*)?>/i, (m) => m + CONSOLE_HOOK); if (!/__ent/.test(files[entry])) files[entry] = CONSOLE_HOOK + files[entry];
    if (platform.service) { const r = await platform.api('/api/preview', { files, entry }); previewUrl = r.url; previewFrame.src = r.url; }
    else { let html = files[entry]; html = html.replace(/<link[^>]+href=["']([^"']+\.css)["'][^>]*>/gi, (m, href) => files[href] != null ? `<style>${files[href]}</style>` : m).replace(/<script([^>]*)src=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => files[src] != null ? `<script${a}${b}>${files[src]}</script>` : m); previewUrl = null; previewFrame.srcdoc = html; }
    previewBar.querySelector('.code-preview-url').textContent = entry;
  }
  window.addEventListener('message', (e) => { if (e.source !== previewFrame.contentWindow || !e.data?.__ent) return; const err = e.data.level === 'error'; if (err) lastError = e.data.args.join(' '); log(e.data.args.join(' ') + '\n', err ? 'err' : e.data.level === 'warn' ? 'warn' : ''); });
  const livePreview = debounce(() => { if (previewPane.style.display !== 'none' && isWeb()) runWeb(); }, 900);
  function stopRun() { if (build?.isAppRunning()) { build.stopApp(); return; } running?.abort(); workerRun?.terminate(); previewFrame.src = 'about:blank'; log('\n■ Stopped\n', 'warn'); }

  /* ---------- Terminal ---------- */
  let cwd = null;
  const updateCwd = () => (termBox.querySelector('.code-term-cwd').textContent = (cwd || st.folder || '~').split(/[\\/]/).slice(-2).join('/') + ' $');
  termIn.addEventListener('keydown', async (e) => {
    e.stopPropagation(); if (e.key !== 'Enter') return; const cmd = termIn.value.trim(); if (!cmd) return; termIn.value = '';
    if (!platform.service) { termOut.append(h('span.err', 'The terminal needs the Enterprise desktop app.\n')); return; }
    termOut.append(h('span.dim', `$ ${cmd}\n`));
    const cdm = cmd.match(/^cd\s+(.+)$/);
    const full = cdm ? `cd ${cdm[1]} && ${platform.os === 'win32' ? 'cd' : 'pwd'}` : cmd;
    const r = await platform.api('/api/exec', { cmd: full, cwd: cwd || st.folder || undefined });
    if (cdm && r.code === 0) { cwd = r.output.trim().split(/\r?\n/).pop(); updateCwd(); } else termOut.append(h('span', { class: r.code ? 'err' : '' }, r.output || (r.code ? `exit ${r.code}\n` : '')));
    termOut.scrollTop = termOut.scrollHeight;
  });
  updateCwd();

  /* ---------- Files on disk, export, templates ---------- */
  async function openFolder() {
    if (!platform.desktop) { toast('Opening folders needs the Enterprise desktop app.', { kind: 'warn' }); return; }
    const dir = await platform.pickFolder(); if (!dir) return;
    const r = await platform.api('/api/fs/readdir', { dir }); const files = {}; for (const [k, v] of Object.entries(r.files)) if (v != null) files[k] = v;
    for (const bp of [...blockApps.keys()]) dropBlockApp(bp); hideBlockFiles();
    st.files = files; st.folder = dir; st.open = []; st.active = null; states.clear(); dirty.clear(); current = null; cwd = dir; updateCwd(); project.touch('code');
    renderTree(); renderTabs(); renderStatus(); const first = ['index.html', 'main.py', 'README.md', 'package.json'].find((f) => f in files) || Object.keys(files)[0]; if (first) openFile(first);
    toast(`Opened ${Object.keys(files).length} files from ${dir.split(/[\\/]/).pop()}`, { kind: 'ok' });
  }
  async function saveActive() { if (!current) return; if (isBlockFile(current)) activeBlockApp()?.flush(); else st.files[current] = view.state.doc.toString(); if (st.folder) { await platform.api('/api/fs/writefile', { path: st.folder + '/' + current, content: st.files[current] }); dirty.delete(current); renderTabs(); renderTree(); toast('Saved ' + current, { ms: 1000 }); } else { project.save(); toast('Saved', { ms: 800 }); } }
  async function saveAll() { for (const p of [...dirty]) { await platform.api('/api/fs/writefile', { path: st.folder + '/' + p, content: st.files[p] }); dirty.delete(p); } renderTabs(); renderTree(); }
  async function saveToFolder() { const dir = await platform.pickFolder(); if (!dir) return; for (const [k, v] of Object.entries(st.files)) if (v != null && !k.endsWith('.keep')) await platform.api('/api/fs/writefile', { path: dir + '/' + k, content: v }); st.folder = dir; dirty.clear(); renderStatus(); toast('Project saved to ' + dir, { kind: 'ok' }); }
  async function downloadZip() { const z = await zip(Object.entries(st.files).filter(([k, v]) => v != null && !k.endsWith('.keep')).map(([name, data]) => ({ name, data }))); platform.download(z, (project.current.name || 'code') + '.zip'); }
  async function importFiles() { const files = await platform.openFiles({ multiple: true }); for (const f of files) setFile(f.name, await f.text()); if (files[0]) openFile(files[0].name); }
  function projectMenu() {
    return [{ label: 'New project from template…', icon: 'layout-template', onClick: () => templateDialog('code') }, { label: 'New block app…', icon: 'puzzle', onClick: () => templateDialog() }, '-',
      platform.desktop ? { label: 'Open folder…', icon: 'folder-open', onClick: openFolder } : null,
      platform.desktop ? { label: 'Save project to folder…', icon: 'hard-drive', onClick: saveToFolder } : null,
      st.folder ? { label: 'Save all to disk', icon: 'save', shortcut: 'Ctrl+Shift+S', onClick: saveAll } : null,
      { label: 'Import files…', icon: 'upload', onClick: importFiles }, { label: 'Download as .zip', icon: 'download', onClick: downloadZip }, '-',
      { label: 'Host as a website', icon: 'server', onClick: () => shell.send('server', { kind: 'host', files: st.files, name: project.current.name }) },
      { label: 'Program input (stdin)…', icon: 'keyboard', onClick: async () => { const v = await ask({ title: 'Program input', label: 'Text sent to your program’s standard input when it runs.', value: stdinVal, multiline: true }); if (v !== null) stdinVal = v; } }];
  }
  function templateDialog(focus) {
    const blocksGrid = h('div.code-templates');
    for (const t of BLOCK_TEMPLATES) blocksGrid.append(h('button.code-template', { type: 'button', onclick: () => { m.close(); newBlockApp(t); } },
      h('div.code-template-icon', { style: { color: t.color } }, icon(t.icon, 22)), h('div.code-template-name', t.name, t.level ? h('span.code-template-level', t.level) : null), h('div.small.muted', t.desc)));
    const grid = h('div.code-templates');
    for (const t of TEMPLATES) grid.append(h('button.code-template', { type: 'button', onclick: async () => {
      if (Object.keys(st.files).length && !(await confirmDialog({ title: 'Start a new project?', message: 'This replaces the files in this code workspace. Download a .zip first if you want to keep them.', okLabel: 'Replace' }))) return;
      for (const bp of [...blockApps.keys()]) dropBlockApp(bp); hideBlockFiles();
      st.files = { ...t.files }; st.folder = null; st.open = []; states.clear(); dirty.clear(); current = null; project.touch('code'); m.close(); renderTree(); renderStatus(); openFile(t.open || Object.keys(t.files)[0]); if (t.run) run();
    } }, h('div.code-template-icon', { style: { color: t.color } }, icon(t.icon, 22)), h('div.code-template-name', t.name), h('div.small.muted', t.desc)));
    const lessonsGrid = h('div.code-templates.code-lessons');
    for (const l of LESSONS) lessonsGrid.append(h('button.code-template', { type: 'button', onclick: () => { m.close(); newLessonApp(l.id); } },
      h('div.code-template-icon', { style: { color: l.color } }, icon(l.icon, 22)), h('div.code-template-name', l.title, h('span.code-template-level', `${l.steps.length} steps`)), h('div.small.muted', l.desc)));
    const body = h('div.code-template-sections',
      h('div.code-template-head', icon('graduation-cap', 15), h('span', 'Learn step by step'), h('span.muted', ' · each lesson checks your work as you go')), lessonsGrid,
      h('div.code-template-head', icon('puzzle', 15), h('span', 'Make an app with blocks'), h('span.muted', ' · no typing needed, great for learning')), blocksGrid,
      h('div.code-template-head', icon('code', 15), h('span', 'Code projects'), h('span.muted', ' · write code in any language')), grid);
    const m = modal({ title: 'Start a project', icon: 'layout-template', width: 800, body, actions: [{ label: 'Cancel' }] });
    if (focus === 'code') requestAnimationFrame(() => grid.scrollIntoView({ block: 'start' }));
  }

  /* ---------- AI helpers ---------- */
  function fixError() {
    if (!lastError) { toast('Run your code first. If it fails, I can help fix it.'); return; }
    shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Running ${current || 'the project'} failed with this error. Find the cause, fix it with the file tools, then run it again to check.\n\n\`\`\`\n${lastError.slice(-3000)}\n\`\`\``);
  }
  function explainSelection() {
    const sel = view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to) || '';
    shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', sel ? `Explain this code from ${current} step by step:\n\`\`\`\n${sel.slice(0, 6000)}\n\`\`\`` : `Explain what ${current} does, in simple terms.`);
  }

  emptyEd.append(emptyState({ icon: 'code', title: 'Write code in any language', text: 'Start from a template, open a folder from your computer, or ask the AI to build something for you.', actions: [button({ label: 'Start a project', icon: 'layout-template', variant: 'primary', onClick: () => templateDialog('code') }), button({ label: 'Make an app with blocks', icon: 'puzzle', onClick: () => templateDialog() }), platform.desktop ? button({ label: 'Open folder', icon: 'folder-open', onClick: openFolder }) : null, button({ label: 'Ask AI to build it', icon: 'sparkles', onClick: () => { shell.toggleAI(true); } })].filter(Boolean) }));
  renderTree(); renderTabs();
  if (st.active && st.active in st.files) openFile(st.active); else emptyEd.style.display = '';

  /* ---------- AI tools for the pair programmer ---------- */
  const T = (name, title, description, properties, run, extra = {}) => ({ name, title, description, parameters: { type: 'object', properties, required: extra.required || Object.keys(properties) }, run, mutates: !!extra.mutates, summarize: extra.summarize, preview: extra.preview });
  const B = (name, title, description, properties, action, extra = {}) => T(name, title, description, properties, async (args) => { const b = activeBlockApp(); if (!b) return { error: 'No block app is open. Open a .eapp file first.' }; return b.aiCall(action, args); }, extra);
  const blockTools = () => [
    B('app_describe', 'Look at the block app', 'Describe the open block app: its screens, the things on them (names and settings), the ids of its top blocks, and its blocks written as JavaScript.', {}, 'describe', { required: [] }),
    B('app_block_reference', 'List the blocks', 'List every block type with its fields and inputs, and show how to write blocks as JSON for app_add_blocks. Call this before adding blocks.', {}, 'reference', { required: [] }),
    B('app_check', 'Check the block app', 'Look for mistakes: names that point at nothing, empty events, loose blocks, unused buttons and more. Same as the Check my app button.', {}, 'check', { required: [] }),
    B('app_run', 'Run the block app', 'Run the app in the preview and return what it printed and any errors.', { seconds: { type: 'number', description: 'how long to watch, default 2' } }, 'run', { required: [] }),
    B('app_add_thing', 'Add to the screen', `Add a thing to a screen of the block app. Types: ${['button', 'label (Text)', 'textbox', 'image (Picture)', 'canvas (Drawing area)', 'list', 'checkbox', 'slider', 'dropdown', 'progress', 'row', 'space'].join(', ')}.`, { type: { type: 'string' }, name: { type: 'string', description: 'optional name, letters/numbers/_ (blocks use it)' }, screen: { type: 'string', description: 'screen name, default the current one' }, inside: { type: 'string', description: 'optional Row to put it in' }, props: { type: 'object', description: 'settings, e.g. {"text":"Play","background":"#22c55e"}' } }, 'add_thing', { mutates: true, required: ['type'], summarize: (a) => a.type + (a.name ? ' ' + a.name : '') }),
    B('app_set_property', 'Change a setting', 'Change a setting of a thing or a screen in the Design view, e.g. text, color, background, fontSize, visible.', { name: { type: 'string' }, prop: { type: 'string' }, value: {} }, 'set_property', { mutates: true, summarize: (a) => `${a.name}.${a.prop}` }),
    B('app_rename_thing', 'Rename a thing', 'Rename a thing on a screen. Blocks that use it are updated.', { name: { type: 'string' }, new_name: { type: 'string' } }, 'rename_thing', { mutates: true, summarize: (a) => `${a.name} → ${a.new_name}` }),
    B('app_remove_thing', 'Remove a thing', 'Delete a thing from its screen.', { name: { type: 'string' } }, 'remove_thing', { mutates: true, summarize: (a) => a.name }),
    B('app_add_screen', 'Add a screen', 'Add a new screen to the block app.', { name: { type: 'string' }, title: { type: 'string' } }, 'add_screen', { mutates: true, required: ['name'], summarize: (a) => a.name }),
    B('app_add_blocks', 'Add blocks', 'Add one stack of blocks, written as Blockly JSON: one top block (usually an event like ea_on_event or ea_on_start) with nested blocks. Call app_block_reference first.', { blocks: { type: 'object', description: 'one top block as Blockly JSON' } }, 'add_blocks', { mutates: true, summarize: (a) => a.blocks?.type || 'blocks' }),
    B('app_remove_blocks', 'Remove blocks', 'Delete a top block (and everything inside it) by its id from app_describe.', { id: { type: 'string' } }, 'remove_blocks', { mutates: true, summarize: (a) => a.id }),
  ];
  const aiTools = () => [...(activeBlockApp() ? blockTools() : []),
    T('list_files', 'List files', 'List every file in the project with its size.', {}, async () => Object.entries(st.files).filter(([k]) => !k.endsWith('.keep')).map(([k, v]) => `${k} (${v == null ? 'binary' : fmtBytes(v.length)})`).join('\n') || '(no files)', { required: [] }),
    T('read_file', 'Read a file', 'Read a file. Returns its content with line numbers.', { path: { type: 'string' } }, async ({ path }) => { const c = st.files[path]; if (c == null) return { error: 'No such file: ' + path }; return c.split('\n').map((l, i) => `${String(i + 1).padStart(4)}| ${l}`).join('\n'); }, { summarize: (a) => a.path }),
    T('write_file', 'Write a file', 'Create or overwrite a file with the complete new content.', { path: { type: 'string' }, content: { type: 'string' } }, async ({ path, content }) => { setFile(path, content, { open: true }); return { ok: true, path, lines: content.split('\n').length }; }, { mutates: true, summarize: (a) => a.path, preview: (a) => renderDiff(lineDiff(st.files[a.path] ?? '', a.content ?? ''), a.path) }),
    T('edit_file', 'Edit a file', 'Replace an exact snippet in a file. old_text must match exactly once.', { path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, async ({ path, old_text, new_text }) => { const c = st.files[path]; if (c == null) return { error: 'No such file' }; const n = c.split(old_text).length - 1; if (n !== 1) return { error: n ? 'old_text matches more than once; include more context' : 'old_text not found' }; setFile(path, c.replace(old_text, new_text), { open: true }); return { ok: true }; }, { mutates: true, summarize: (a) => a.path, preview: (a) => { const c = st.files[a.path] ?? ''; return renderDiff(lineDiff(c, c.includes(a.old_text) ? c.replace(a.old_text, a.new_text) : c), a.path); } }),
    T('delete_file', 'Delete a file', 'Delete a file from the project.', { path: { type: 'string' } }, async ({ path }) => { delete st.files[path]; states.delete(path); if (st.open.includes(path)) closeFile(path); renderTree(); project.touch('code'); return { ok: true }; }, { mutates: true, summarize: (a) => a.path }),
    T('run_project', 'Run the code', 'Run a file (or the web project) and return its output so you can check your work.', { path: { type: 'string', description: 'file to run; omit for the open file or the web project' } }, async ({ path }) => { if (path && path in st.files) openFile(path); lastError = null; await run(); await new Promise((r) => setTimeout(r, 2500)); return { output: output.textContent.slice(-6000), error: lastError }; }, { required: [], summarize: (a) => a.path || current || 'project' }),
    T('lookup_commands', 'Look up commands', `Search Enterprise's built-in command list for a programming language (correct syntax and library calls with short explanations). Languages: ${REF_LANGS.map((l) => l.id).join(', ')}.`, { language: { type: 'string', description: 'language id, e.g. cpp, rust, python' }, query: { type: 'string', description: 'what to find, e.g. "read file", "sort", "thread"' } }, async ({ language, query }) => {
      const id = REF_LANGS.find((l) => l.id === String(language).toLowerCase() || l.name.toLowerCase() === String(language).toLowerCase())?.id || refLangFor('x.' + language);
      if (!id) return { error: 'No command list for ' + language };
      const ref = await loadReference(id); const hits = searchReference(ref, query).flatMap((sec) => sec.items).slice(0, 6);
      return hits.length ? hits.map((it) => `### ${it.title}${it.terminal ? ' (terminal)' : ''}\n${it.code}\n${it.desc}`).join('\n\n') : `Nothing found for "${query}" in ${ref.name}.`;
    }, { summarize: (a) => `${a.language}: ${a.query}` }),
    ...(build ? [T('build_project', 'Build the app', 'Compile the project into a real app file (an .exe on Windows) with the compilers on this computer, and wait for the result: errors and warnings as file:line:column, the command used, and where the app file is. Use it to check that compiled code (C, C++, C#, Rust, Go, Java, Kotlin, Swift, Zig, or a Cargo, CMake, .NET, Go module, Maven, Gradle, Zig or Makefile project) builds, after fixing build errors, or when the user wants an app file. It does not run the app.', { path: { type: 'string', description: 'file to build (its project is found by itself); omit for the open file' }, mode: { type: 'string', enum: ['release', 'debug'], description: 'release (default, fast app to share) or debug' }, target: { type: 'string', description: 'native (default, this computer), windows-x64, windows-arm64, macos-arm64, macos-x64, linux-x64 or linux-arm64' } }, async (a) => build.aiBuild(a), { required: [], summarize: (a) => [a.path || current || 'project', a.mode, a.target].filter(Boolean).join(' · ') })] : []),
    T('search_files', 'Search code', 'Find lines containing text (case-insensitive) across all files.', { query: { type: 'string' } }, async ({ query }) => { const q = query.toLowerCase(); const out = []; for (const [k, v] of Object.entries(st.files)) { if (v == null) continue; v.split('\n').forEach((l, i) => { if (l.toLowerCase().includes(q) && out.length < 200) out.push(`${k}:${i + 1}: ${l.trim()}`); }); } return out.join('\n') || 'No matches'; }, { summarize: (a) => a.query }),
  ];

  /** Invert selection: select all the text outside the current selection (as several selections). */
  function invertSelection() {
    if (!view) return;
    const { state } = view; const len = state.doc.length;
    const rs = state.selection.ranges.filter((r) => !r.empty).map((r) => [r.from, r.to]).sort((a, b) => a[0] - b[0]);
    if (!rs.length) { view.dispatch({ selection: CM.EditorSelection.single(0, len) }); view.focus(); toast('Nothing was selected, so everything is selected now.', { ms: 2000 }); return; }
    const out = []; let at = 0;
    for (const [a, b] of rs) { if (a > at) out.push(CM.EditorSelection.range(at, a)); at = Math.max(at, b); }
    if (at < len) out.push(CM.EditorSelection.range(at, len));
    if (!out.length) { view.dispatch({ selection: CM.EditorSelection.cursor(state.selection.main.head) }); view.focus(); toast('Everything was selected, so nothing is selected now.', { ms: 2000 }); return; }
    view.dispatch({ selection: CM.EditorSelection.create(out, 0), scrollIntoView: true }); view.focus();
    toast(`Selected everything else (${out.length} part${out.length === 1 ? '' : 's'}). Typing or deleting now changes all of them.`, { ms: 3000 });
  }
  return {
    el, invertSelection, get blockApp() { return activeBlockApp(); }, newBlockApp,
    onShow: () => { view.requestMeasure(); activeBlockApp()?.onShow(); },
    onProject: () => { build?.stopApp(); build?.reset(); for (const bp of [...blockApps.keys()]) dropBlockApp(bp); hideBlockFiles(); st = project.data('code', () => ({ files: {}, open: [], active: null, folder: null, runTarget: 'auto' })); states.clear(); current = null; renderTree(); renderTabs(); if (st.active) openFile(st.active); else emptyEd.style.display = ''; },
    undo: () => { const b = activeBlockApp(); if (b) return b.undo(); CM.undo(view); }, redo: () => { const b = activeBlockApp(); if (b) return b.redo(); CM.redo(view); },
    acceptFiles: async (files) => { for (const f of files) { if (f.size > 2e6) continue; setFile(f.name, await f.text()); } if (files[0]) openFile(files[0].name); return true; },
    receive(p) {
      if (p.kind === 'code') { const ext = { javascript: 'js', js: 'js', python: 'py', py: 'py', html: 'html', css: 'css', typescript: 'ts', ts: 'ts', rust: 'rs', go: 'go', java: 'java', c: 'c', cpp: 'cpp', 'c++': 'cpp', csharp: 'cs', ruby: 'rb', php: 'php', bash: 'sh', sh: 'sh', json: 'json', sql: 'sql', lua: 'lua', swift: 'swift', kotlin: 'kt' }[String(p.lang || '').toLowerCase()] || 'txt'; const name = p.file || ('snippet-' + Object.keys(st.files).length + '.' + ext); setFile(name, p.code, { open: true }); }
      else if (p.kind === 'files') { for (const [k, v] of Object.entries(p.files || {})) setFile(k, v); openFile(p.open && p.open in st.files ? p.open : Object.keys(p.files)[0]); if ('index.html' in p.files) run(); }
      else if (p.kind === 'template') { const t = TEMPLATES.find((x) => x.id === p.template); if (t && !Object.keys(st.files).length) { st.files = { ...t.files }; project.touch('code'); renderTree(); openFile(t.open || Object.keys(t.files)[0]); run(); } else templateDialog(); }
    },
    sendTargets: () => [{ app: 'server', label: 'Host this project as a website', run: () => shell.send('server', { kind: 'host', files: st.files, name: project.current.name }) }, { app: 'engine', label: 'Use this script in Enterprise Engine', run: () => current && shell.send('engine', { kind: 'script', name: current, code: st.files[current] }) }],
    menus: () => [
      { label: 'File', items: [{ label: 'New file…', icon: 'file-plus', onClick: () => newFile() }, { label: 'New block app…', icon: 'puzzle', onClick: () => templateDialog() }, { label: 'New project from template…', icon: 'layout-template', onClick: templateDialog }, platform.desktop ? { label: 'Open folder…', icon: 'folder-open', onClick: openFolder } : null, '-', { label: 'Save', icon: 'save', shortcut: 'Ctrl+S', onClick: saveActive }, st.folder ? { label: 'Save all', shortcut: 'Ctrl+Shift+S', onClick: saveAll } : null, platform.desktop ? { label: 'Save project to folder…', onClick: saveToFolder } : null, { label: 'Download as .zip', icon: 'download', onClick: downloadZip }] },
      { label: 'Run', items: [{ label: 'Run', icon: 'play', shortcut: 'Ctrl+Enter', onClick: () => run() }, { label: 'Stop', icon: 'square', onClick: stopRun }, { label: 'Program input (stdin)…', onClick: projectMenu().find((x) => x?.label?.startsWith('Program'))?.onClick }, '-', { label: 'Host as a website', icon: 'server', onClick: () => shell.send('server', { kind: 'host', files: st.files, name: project.current.name }) }] },
      ...(build ? [{ label: 'Build', items: build.menuItems() }] : []),
      { label: 'AI', items: [{ label: 'Fix the last error', icon: 'bug', onClick: fixError }, { label: 'Explain selection', icon: 'lightbulb', onClick: explainSelection }, { label: 'Write tests for this file', icon: 'circle-check', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Write tests for ${current}, add them as a new file, and run them.`); } }, { label: 'Add comments', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Add helpful comments to ${current} without changing behavior.`); } }] },
      { label: 'Help', items: [{ label: 'Command list for this language', icon: 'book-open', shortcut: 'F1', onClick: () => showCommands(true) }, { label: 'Look up the word at the cursor', icon: 'search', onClick: () => lookUp() }, build ? { label: 'Compilers and tools…', icon: 'package', onClick: () => build.compilersDialog() } : null] },
    ],
    commands: [
      { id: 'code.run', title: 'Run code', icon: 'play', shortcut: 'Ctrl+Enter', allowWhileTyping: true, run: () => run() },
      { id: 'code.newfile', title: 'New file', icon: 'file-plus', run: () => newFile() },
      { id: 'code.blockapp', title: 'New block app (make an app with blocks)', icon: 'puzzle', keywords: ['blocks', 'block coding', 'visual', 'kids', 'scratch', 'app inventor', 'beginner', 'learn to code'], run: () => templateDialog() },
      { id: 'code.template', title: 'New code project from template', icon: 'layout-template', keywords: ['website', 'python', 'game', 'server'], run: templateDialog },
      { id: 'code.saveall', title: 'Save all files', shortcut: 'Ctrl+Shift+S', allowWhileTyping: true, run: () => (st.folder ? saveAll() : project.save()) },
      { id: 'code.folder', title: 'Open folder', icon: 'folder-open', run: openFolder },
      ...(build ? [
        { id: 'code.build', title: 'Build app (compile it into a program file)', icon: 'hammer', shortcut: 'Ctrl+Shift+B', allowWhileTyping: true, keywords: ['compile', 'exe', 'executable', 'binary', 'make', 'cmake', 'cargo', 'gcc', 'release', 'publish', 'package', 'export app'], run: () => build.build() },
        { id: 'code.buildrun', title: 'Build and run the app', icon: 'play', shortcut: 'F5', allowWhileTyping: true, keywords: ['compile and run', 'debug', 'start'], run: () => build.build({ run: true }) },
        { id: 'code.compilers', title: 'Compilers and tools (install a compiler)', icon: 'package', keywords: ['install compiler', 'gcc', 'clang', 'zig', 'rust', 'go', 'java', 'jdk', '.net', 'dotnet', 'msvc', 'visual studio', 'cmake', 'ninja', 'pyinstaller', 'toolchain', 'sdk'], run: () => build.compilersDialog() },
      ] : []),
      { id: 'code.commands', title: 'Command list for this language', icon: 'book-open', shortcut: 'F1', allowWhileTyping: true, keywords: ['reference', 'cheat sheet', 'syntax', 'docs', 'documentation', 'functions', 'how do i', 'c++', 'c#', 'rust', 'python', 'java', 'go'], run: () => showCommands(true) },
    ],
    aiPlaceholder: 'Ask me to build, fix or explain code…',
    aiSuggestions: ['Build a snake game in index.html', 'Explain this file', 'Find and fix bugs in my code', 'Add a dark mode toggle'],
    get aiGuide() { return activeBlockApp() ? BLOCK_GUIDE : CODE_GUIDE; },
    getContext: () => (activeBlockApp() ? `The open file ${current} is a block app (made with blocks in the Blocks tab, not typed code).\n${describeApp(activeBlockApp().app)}\nIts blocks as JavaScript:\n${(activeBlockApp().code('read') || '(no blocks yet)').slice(0, 3000)}` : '') + `\nFiles: ${Object.keys(st.files).filter((k) => !k.endsWith('.keep')).slice(0, 80).join(', ') || 'none'}. Open file: ${current || 'none'}.${current ? `\nFirst 60 lines of ${current}:\n${(st.files[current] || '').split('\n').slice(0, 60).join('\n')}` : ''}${lastError ? `\nLast error:\n${lastError.slice(-1200)}` : ''}${build?.context() ? `\n${build.context()}` : ''}`,
    aiTools,
  };
}
