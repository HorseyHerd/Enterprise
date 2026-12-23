// Enterprise Code: build a project into a real app (an .exe on Windows) with the compilers on this computer,
// show what went wrong right in the code, run the finished app, and install missing compilers.
import * as CM from 'codemirror';
import { h, clear, fmtBytes } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { button, iconBtn, select, segmented, modal, toast, dropdown, textInput } from '../../core/ui.js';
import { TARGETS } from '../../core/toolchains.js';

/* ---------- Problems in the editor: red and yellow underlines from the last build ---------- */
const setBuildDiags = CM.StateEffect.define();
const diagField = CM.StateField.define({
  create: () => [],
  update(list, tr) {
    for (const e of tr.effects) if (e.is(setBuildDiags)) return e.value;
    if (!tr.docChanged || !list.length) return list;
    // Keep each problem on its code while the person edits.
    return list.map((d) => { const from = tr.changes.mapPos(d.from, 1); return { ...d, from, to: Math.max(from, tr.changes.mapPos(d.to, -1)) }; });
  },
});
/** Editor extension: shows the last build's problems in the code and in the gutter. */
export const buildEditorExt = [
  diagField,
  CM.linter((view) => view.state.field(diagField, false) || [], { delay: 100, needsRefresh: (u) => u.transactions.some((tr) => tr.effects.some((e) => e.is(setBuildDiags))) }),
  CM.lintGutter(),
];
const BYTE_COLS = /\.(c|h|cc|cpp|cxx|hpp|hh|hxx|go|zig|m|mm)$/i;
const enc = new TextEncoder();
function colIndex(text, col, bytes) {
  if (!(col > 1)) return 0;
  if (!bytes || /^[\x00-\x7f]*$/.test(text)) return Math.min(col - 1, text.length);
  let b = 0, i = 0;
  for (const ch of text) { if (b >= col - 1) break; b += enc.encode(ch).length; i += ch.length; }
  return i;
}
function diagsFor(state, file, list) {
  const out = [];
  list.forEach((d, i) => {
    if (d.file !== file || !(d.line >= 1)) return;
    const ln = state.doc.line(Math.min(d.line, state.doc.lines)); let from, to;
    if (d.col >= 1) {
      from = ln.from + colIndex(ln.text, d.col, BYTE_COLS.test(file));
      const w = state.wordAt(from); to = w && w.from === from ? w.to : Math.min(ln.to, from + 1);
      if (to <= from && ln.length) { from = Math.max(ln.from, Math.min(from, ln.to) - 1); to = from + 1; }
    } else { from = ln.from + (ln.text.length - ln.text.trimStart().length); to = ln.to; }
    out.push({ from, to, severity: d.severity === 'error' ? 'error' : d.severity === 'warning' ? 'warning' : 'info', message: d.message + (d.code ? ` (${d.code})` : ''), source: 'Build', bid: i });
  });
  return out;
}
/** A transaction spec that puts a build's problems for `file` into an editor state. */
export const diagsEffect = (state, file, list) => ({ effects: setBuildDiags.of(diagsFor(state, file, list)) });
/** Where a problem from the problem list is now, after any edits (or null). */
export function problemPos(state, bid) { const d = (state.field(diagField, false) || []).find((x) => x.bid === bid); return d ? d.from : null; }

/* ---------- Helpers ---------- */
const MANAGED = ['zig', 'rust', 'go', 'jdk', 'cmake', 'ninja', 'pyinstaller'];
const SIZES = { zig: 'about 100 MB', rust: 'about 150 MB', go: 'about 75 MB', jdk: 'about 200 MB', cmake: 'about 30 MB', ninja: 'under 1 MB', pyinstaller: 'about 10 MB' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const secs = (ms) => (ms < 10000 ? (ms / 1000).toFixed(1) : Math.round(ms / 1000)) + ' s';
const where = (d) => d.file ? `${d.file}${d.line ? ':' + d.line + (d.col ? ':' + d.col : '') : ''}` : '';
const fmtDiag = (d) => `${where(d) || '(no file)'}: ${d.severity}: ${d.message}${d.code ? ` [${d.code}]` : ''}`;

/**
 * The build feature of Enterprise Code.
 * hooks: source(), prepare(), settings(), saveSettings(), showTab(), onDiags(), openAt(d, bid), openPath(p),
 *        setLastError(t), startOutput(title), log(text, cls), setInput(fn|null), toTerminal(cmd), askAI(text), onToolsChanged(), renderTabs()
 */
export function createBuild(ctx, hooks) {
  const { platform } = ctx;
  const PB = platform.build;
  let job = null;       // the build that is running, or the last one: { id, plan, running, runAfter, fromAI }
  let res = null;       // the last finished build (poll result)
  let diags = [];       // its problems
  let since = 0, timer = null, waiters = [], lines = [];
  let info = null, infoP = null;
  let app = null;       // the built app while it runs inside Enterprise
  let phase = 'idle', phaseData = {};

  const S = () => { const s = hooks.settings(); s.mode ||= 'release'; s.target ||= 'native'; s.compiler ||= 'auto'; s.flags ??= ''; s.appName ??= ''; return s; };
  const loadInfo = (refresh) => { if (refresh || !infoP) infoP = PB.compilers({ refresh: !!refresh }).then((r) => (info = r)).catch((e) => { infoP = null; throw e; }); return infoP; };
  const targetName = (id) => (id === 'native' || id === info?.host ? `This computer${info ? ` (${TARGETS.find((t) => t.id === info.host)?.name || info.host})` : ''}` : TARGETS.find((t) => t.id === id)?.name || id);

  /* ----- Layout of the Build tab ----- */
  const head = h('div.code-build-head');
  const probs = h('div.code-build-problems');
  const logEl = h('div.code-build-log.selectable');
  const el = h('div.code-build', head, probs, logEl);
  const mainBtn = button({ icon: 'hammer', label: 'Build', size: 'sm', title: 'Build your app: turn the code into a program file you can share (Ctrl+Shift+B)', onClick: () => build() });
  const moreBtn = iconBtn('chevron-down', 'Build options', (e) => dropdown(e.currentTarget, menuItems(), { minWidth: 270 }), { size: 'sm' });
  const toolbar = h('div.code-build-btn', mainBtn, moreBtn);

  function setPhase(p, data = {}) { phase = p; phaseData = data; renderHead(); hooks.renderTabs?.(); }
  function renderHead() {
    clear(head); const r = phaseData.r || res; const plan = job?.plan || r?.plan;
    const line = (ic, cls, title, sub, ...btns) => head.append(h('div', { class: 'code-build-state ' + cls }, ic, h('div.code-build-text', h('div.code-build-title', title), sub ? h('div.code-build-sub', sub) : null), h('div.code-build-actions', ...btns.filter(Boolean))));
    if (phase === 'idle') {
      line(icon('hammer', 18), 'idle', 'Build turns your code into an app', phaseData.plan ? `Ready: ${phaseData.plan.title} · ${phaseData.plan.mode === 'debug' ? 'Debug' : 'Release'} · for ${targetName(phaseData.plan.target)}` : phaseData.note || 'A program file that runs without Enterprise, to keep or share.',
        button({ icon: 'hammer', label: 'Build', size: 'sm', variant: 'primary', onClick: () => build() }), button({ icon: 'package', label: 'Compilers and tools', size: 'sm', onClick: () => compilersDialog() }));
    } else if (phase === 'starting' || phase === 'building') {
      const pr = phaseData.r?.progress; const elapsed = job ? Date.now() - job.started : 0;
      line(h('span.code-spin'), 'busy', plan ? `Building ${plan.title}` : 'Getting ready to build…', plan ? `${plan.mode === 'debug' ? 'Debug' : 'Release'} · for ${plan.targetName || targetName(plan.target)} · ${secs(elapsed)}` : '',
        job ? button({ icon: 'square', label: 'Stop', size: 'sm', onClick: () => stop() }) : null);
      if (pr) head.append(progressBar(pr));
    } else if (phase === 'done') {
      const a = r.artifact; const w = diags.filter((d) => d.severity === 'warning').length;
      const sub = [a ? fmtBytes(a.size) : null, plan?.targetName ? 'for ' + plan.targetName : null, plan?.mode === 'debug' ? 'Debug' : 'Release', secs(r.ms || 0), w ? plural(w, 'warning') : null].filter(Boolean).join(' · ');
      line(icon('circle-check', 18), 'ok', a ? `${a.name} is ready` : 'Build finished', sub,
        r.run ? button({ icon: 'play', label: 'Run', size: 'sm', variant: 'primary', title: 'Run the app here, with its output below (F5 builds and runs)', onClick: () => runApp() }) : null,
        r.run ? iconBtn('terminal', 'Run in a terminal window (for apps that ask you to type something)', () => runInTerminal(), { size: 'sm' }) : null,
        a && platform.desktop ? iconBtn('folder-open', 'Show the app in its folder', () => showInFolder(), { size: 'sm' }) : null,
        a && a.type !== 'dir' ? button({ icon: 'download', label: 'Save a copy…', size: 'sm', title: 'Copy the app to a place you choose, to keep or share', onClick: () => saveCopy() }) : null);
      if (a && !plan?.native) head.append(h('div.code-build-note', icon('info', 13), `This app is made for ${plan.targetName}. Copy it to that kind of computer to run it.`));
      for (const n of plan?.notes || []) head.append(h('div.code-build-note', icon('info', 13), n));
      if (plan?.portable) head.append(h('div.code-build-note', icon('info', 13), plan.portable));
    } else if (phase === 'failed') {
      const e = diags.filter((d) => d.severity === 'error').length;
      line(icon('circle-alert', 18), 'bad', r?.stopped ? 'Build stopped' : 'The build failed', r?.stopped ? '' : e ? `${plural(e, 'error')} to fix. Click one to go to it.` : 'See the build output below.',
        !r?.stopped ? button({ icon: 'sparkles', label: 'Fix with AI', size: 'sm', title: 'Ask the AI to explain and fix the errors', onClick: () => fixWithAI() }) : null,
        button({ icon: 'refresh-cw', label: 'Build again', size: 'sm', onClick: () => build() }));
    } else if (phase === 'missing') {
      const easy = phaseData.missing.every((m) => MANAGED.includes(m.recommended));
      line(icon('triangle-alert', 18), 'warn', `Enterprise needs ${phaseData.missing.map((m) => m.what).join(' and ')} to build this`, easy ? 'Enterprise can install it for you with one click.' : 'See what to install and how.',
        button({ icon: 'download', label: 'Get it…', size: 'sm', variant: 'primary', onClick: () => missingDialog(phaseData.missing, phaseData.retry) }));
    } else if (phase === 'error') {
      line(icon('circle-alert', 18), 'bad', phaseData.message || 'The build could not start.', '', button({ icon: 'package', label: 'Compilers and tools', size: 'sm', onClick: () => compilersDialog() }));
    }
  }
  function progressBar(pr) {
    const pct = pr.total ? Math.min(100, Math.round((pr.received / pr.total) * 100)) : null;
    const txt = pr.unit === 'files' ? `${pr.label || 'Unpacking'} ${pr.received} of ${pr.total} files` : pr.total ? `${pr.label || 'Downloading'} ${fmtBytes(pr.received)} of ${fmtBytes(pr.total)}` : pr.received ? `${pr.label || 'Downloading'} ${fmtBytes(pr.received)}` : `${pr.label || 'Working'}…`;
    return h('div.code-progress', h('div', { class: 'code-progress-bar' + (pct == null ? ' indeterminate' : '') }, h('div', { style: { width: (pct ?? 30) + '%' } })), h('div.code-progress-text', txt));
  }
  function renderProblems() {
    clear(probs); if (!diags.length) { probs.style.display = 'none'; return; }
    probs.style.display = '';
    const order = { error: 0, warning: 1 };
    const sorted = diags.map((d, i) => [d, i]).sort((a, b) => (order[a[0].severity] ?? 2) - (order[b[0].severity] ?? 2));
    for (const [d, i] of sorted.slice(0, 300)) {
      const ic = icon(d.severity === 'error' ? 'circle-alert' : d.severity === 'warning' ? 'triangle-alert' : 'info', 14);
      probs.append(h('div', { class: `code-problem ${d.severity}` + (d.inProject && d.file ? '' : ' outside'), title: d.inProject ? 'Go to this line' : 'This is outside your project', onclick: () => d.file && hooks.openAt(d, i) },
        ic, h('span.code-problem-msg', d.message, d.code ? h('span.code-problem-code', d.code) : null), where(d) ? h('span.code-problem-loc', where(d)) : null));
    }
  }
  function appendLines(ls) {
    if (!ls?.length) return;
    const stick = logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 30;
    const frag = document.createDocumentFragment();
    for (const l of ls) { frag.append(h('div', { class: 'bl bl-' + l.s }, l.t || ' ')); lines.push(l); }
    logEl.append(frag); if (lines.length > 800) lines.splice(0, lines.length - 800);
    while (logEl.childElementCount > 4000) logEl.firstElementChild.remove();
    if (stick) logEl.scrollTop = logEl.scrollHeight;
  }

  /* ----- Building ----- */
  function waitFor() { return new Promise((r) => waiters.push(r)); }
  async function build({ run = false, mode, target, fromAI = false } = {}) {
    if (!PB.available) { toast('Building apps needs the Enterprise desktop app.', { kind: 'warn' }); return null; }
    if (job?.running) { hooks.showTab(); if (!fromAI) toast('A build is already running.'); return waitFor(); }
    const s = S();
    await hooks.prepare();
    const src = hooks.source();
    await stopApp(true); // a running app keeps its file locked on Windows
    hooks.showTab(); clear(logEl); lines = []; job = null; setPhase('starting');
    const body = { ...src, mode: mode || s.mode, target: target || s.target, compiler: s.compiler !== 'auto' ? s.compiler : undefined, flags: s.flags || undefined, appName: s.appName || undefined };
    let r; try { r = await PB.start(body); } catch (e) { r = { error: e.message }; }
    if (r.missing) {
      const retry = () => build({ run, mode, target });
      setPhase('missing', { missing: r.missing, retry }); if (!fromAI) missingDialog(r.missing, retry);
      diags = []; renderProblems(); hooks.onDiags(); return { ok: false, missing: r.missing };
    }
    if (r.error || !r.id) { setPhase('error', { message: r.error }); return { ok: false, error: r.error }; }
    job = { id: r.id, plan: r.plan, running: true, started: Date.now(), runAfter: run, fromAI };
    since = 0; setPhase('building', {}); const p = waitFor(); poll(); return p;
  }
  async function poll() {
    clearTimeout(timer); const j = job; if (!j?.running) return;
    let r = null; try { r = await PB.poll({ id: j.id, since }); } catch { /* the service may be busy */ }
    if (j !== job) return;
    if (!r || r.error) { if (!r && Date.now() - j.started < 600000) { timer = setTimeout(poll, 1000); return; } j.running = false; finish({ ok: false, lines: [], error: r?.error || 'Lost contact with the build.' }); return; }
    appendLines(r.lines); since = r.seq;
    if (r.running) { phaseData = { r }; renderHead(); timer = setTimeout(poll, 250); return; }
    j.running = false; finish(r);
  }
  function finish(r) {
    res = { ...r, id: job.id }; diags = r.diagnostics || [];
    setPhase(r.ok ? 'done' : 'failed', { r: res }); renderProblems(); hooks.onDiags();
    hooks.setLastError(r.ok ? null : failureText(r));
    if (r.ok && job.runAfter && r.run) runApp();
    else if (r.ok && !job.fromAI && r.artifact) toast(`${r.artifact.name} is ready (${fmtBytes(r.artifact.size)}).`, { kind: 'ok', ms: 2500 });
    waiters.splice(0).forEach((w) => w(res));
  }
  function failureText(r) {
    const errs = (r.diagnostics || []).filter((d) => d.severity === 'error');
    const tail = lines.filter((l) => l.s === 'err' || l.s === 'out').slice(-25).map((l) => l.t).join('\n');
    return `Building ${r.plan?.title || 'the app'} failed.${r.plan?.steps?.length ? `\nCommand: ${r.plan.steps.join(' && ')}` : ''}\n${errs.length ? errs.slice(0, 20).map(fmtDiag).join('\n') : tail}`;
  }
  async function stop() { if (job?.running) await PB.stop({ id: job.id }).catch(() => { }); }
  function fixWithAI() {
    const t = res && !res.ok ? failureText(res) : null; if (!t) return;
    hooks.askAI(`${t}\n\nExplain the cause in a sentence or two, fix it with the file tools, then call build_project to check that it builds.`);
  }

  /* ----- The finished app ----- */
  async function runApp() {
    const r = res?.run; if (!r) { toast('Build the app first.'); return; }
    await stopApp(true);
    hooks.startOutput(`▶ ${res.artifact.name}\n`);
    let p; try { p = await platform.api('/api/proc/start', { name: `${res.artifact.name} (built in Enterprise Code)`, cmd: r.liveCmd || r.cmd, cwd: r.cwd }); } catch (e) { hooks.log(e.message + '\n', 'err'); return; }
    app = { id: p.id, since: 0, t0: performance.now(), errs: [] };
    hooks.setInput((text) => { if (!app) return; hooks.log(text + '\n', 'dim'); platform.api('/api/proc/input', { id: app.id, text: text + '\n' }).catch(() => { }); });
    pollApp();
  }
  async function pollApp() {
    const a = app; if (!a) return;
    const r = await platform.api(`/api/proc/logs?id=${a.id}&since=${a.since}`).catch(() => null);
    if (a !== app) return;
    if (!r) { endApp(); return; }
    for (const l of r.lines || []) { a.since = l.n; if (l.s === 'sys') continue; hooks.log(l.t + '\n', l.s === 'err' ? 'err' : ''); if (l.s === 'err') { a.errs.push(l.t); if (a.errs.length > 60) a.errs.shift(); } }
    if (r.running) { a.timer = setTimeout(pollApp, 150); return; }
    const ms = performance.now() - a.t0;
    hooks.log(`\n${r.code === 0 ? '✓' : '✗'} ${res?.artifact?.name || 'The app'} finished with code ${r.code} · ${secs(ms)}\n`, r.code === 0 ? 'ok' : 'err');
    if (r.code !== 0) hooks.setLastError(`The built app ${res?.artifact?.name || ''} stopped with exit code ${r.code}.${a.errs.length ? '\n' + a.errs.join('\n') : ''}`);
    endApp();
  }
  function endApp() { const a = app; app = null; hooks.setInput(null); if (a) { clearTimeout(a.timer); platform.api('/api/proc/remove', { id: a.id }).catch(() => { }); } }
  async function stopApp(silent) {
    const a = app; if (!a) return false;
    await platform.api('/api/proc/stop', { id: a.id }).catch(() => { });
    for (let i = 0; i < 20; i++) { const r = await platform.api(`/api/proc/logs?id=${a.id}&since=${a.since}`).catch(() => null); if (!r || !r.running) break; await sleep(100); }
    if (!silent) hooks.log('\n■ Stopped the app\n', 'warn');
    if (app === a) endApp();
    return true;
  }
  async function runInTerminal() {
    if (!res?.run) { toast('Build the app first.'); return; }
    const r = await PB.terminal({ id: res.id }).catch((e) => ({ error: e.message }));
    if (r.error) toast(r.error, { kind: 'warn', ms: 5000 });
  }
  function showInFolder() { if (res?.artifact && platform.desktop?.showItemInFolder) platform.desktop.showItemInFolder(res.artifact.path); }
  async function saveCopy() {
    const a = res?.artifact; if (!a) return;
    try {
      const to = await PB.saveCopy({ id: res.id, path: a.path, name: a.name });
      if (to) toast(`Saved a copy of ${a.name}`, { kind: 'ok', action: platform.desktop?.showItemInFolder ? { label: 'Show', onClick: () => platform.desktop.showItemInFolder(to) } : undefined });
    } catch (e) { toast('Could not save a copy: ' + e.message, { kind: 'error' }); }
  }
  async function clean() {
    if (!PB.available) return;
    await hooks.prepare();
    const r = await PB.clean(hooks.source()).catch((e) => ({ error: e.message }));
    if (r.error) { toast(r.error, { kind: 'warn' }); return; }
    res = null; diags = []; renderProblems(); hooks.onDiags(); clear(logEl); setPhase('idle');
    toast(r.removed?.length ? `Deleted the built files (${r.removed.join(', ')}).` : 'There were no built files to delete.', { ms: 3500 });
  }

  /* ----- Menu and settings ----- */
  function setSetting(k, v) { const s = S(); s[k] = v; hooks.saveSettings(); if (phase === 'idle') refreshIdle(); }
  function targetItems() {
    const s = S(); const host = info?.host;
    return TARGETS.filter((t) => t.id !== host).map((t) => ({ label: t.id === 'native' ? targetName('native') : t.name, checked: s.target === t.id || (t.id === 'native' && s.target === host), onClick: () => setSetting('target', t.id) }));
  }
  function menuItems() {
    if (!info) loadInfo().catch(() => { });
    const s = S(); const busy = !!job?.running; const canRun = !!res?.run; const a = res?.artifact;
    return [
      { label: 'Build app', icon: 'hammer', shortcut: 'Ctrl+Shift+B', disabled: busy, onClick: () => build() },
      { label: 'Build and run', icon: 'play', shortcut: 'F5', disabled: busy, onClick: () => build({ run: true }) },
      { label: 'Run the built app', icon: 'circle-play', disabled: !canRun, onClick: () => runApp() },
      { label: 'Run in a terminal window', icon: 'terminal', disabled: !canRun, hint: 'for typed input', onClick: () => runInTerminal() },
      busy ? { label: 'Stop the build', icon: 'square', onClick: () => stop() } : null,
      '-', { header: 'Build type' },
      { label: 'Release: fast, to share', checked: s.mode === 'release', onClick: () => setSetting('mode', 'release') },
      { label: 'Debug: for finding bugs', checked: s.mode === 'debug', onClick: () => setSetting('mode', 'debug') },
      { label: 'Build for', icon: 'monitor', hint: s.target === 'native' ? 'this computer' : TARGETS.find((t) => t.id === s.target)?.name, submenu: () => targetItems(), subWidth: 280 },
      '-',
      { label: 'Show the app in its folder', icon: 'folder-open', disabled: !a || !platform.desktop, onClick: () => showInFolder() },
      { label: 'Save a copy of the app…', icon: 'download', disabled: !a || a.type === 'dir', onClick: () => saveCopy() },
      { label: 'Clean (delete built files)', icon: 'trash-2', disabled: busy, onClick: () => clean() },
      '-',
      { label: 'Build settings…', icon: 'settings', onClick: () => settingsDialog() },
      { label: 'Compilers and tools…', icon: 'package', onClick: () => compilersDialog() },
    ];
  }
  const field = (label, control, help) => h('div.code-build-field', h('div.code-build-label', label), control, help ? h('div.small.muted', help) : null);
  async function settingsDialog() {
    const s = S(); try { await loadInfo(); } catch { /* show what we can */ }
    const modeSeg = segmented({ options: [{ value: 'release', label: 'Release' }, { value: 'debug', label: 'Debug' }], value: s.mode });
    const targetSel = select({ options: TARGETS.filter((t) => t.id !== info?.host).map((t) => ({ value: t.id, label: t.id === 'native' ? targetName('native') : t.name })), value: s.target === info?.host ? 'native' : s.target });
    const cc = (info?.tools || []).filter((t) => t.langs?.includes('cpp'));
    const ccSel = select({ options: [{ value: 'auto', label: 'Automatic (the best one installed)' }, ...cc.map((t) => ({ value: t.id, label: t.name + (t.available ? (t.version ? ` ${t.version}` : '') : ' (not installed)') }))], value: s.compiler });
    const nameIn = textInput({ value: s.appName, placeholder: 'Automatic: from the file or project name' });
    const flagsIn = textInput({ value: s.flags, placeholder: 'For example: -lSDL2 -DUSE_SOUND' });
    modal({
      title: 'Build settings', icon: 'settings', width: 560,
      body: h('div.code-build-settings',
        field('Build type', modeSeg, 'Release makes a fast, small app to share. Debug keeps extra information for finding bugs.'),
        field('Build for', targetSel, 'Make the app for another kind of computer. Works for Go, C#, Zig, and C or C++ (with Zig, which Enterprise can install for you).'),
        field('App name', nameIn, 'The name of the app file. Project files (like Cargo.toml or CMakeLists.txt) choose their own names.'),
        field('C and C++ compiler', ccSel, null),
        field('Extra compiler options', flagsIn, 'Added to the compile command for single-file builds, for example libraries to link.')),
      actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, onClick: () => { s.mode = modeSeg.get(); s.target = targetSel.value; s.compiler = ccSel.value; s.appName = nameIn.value.trim(); s.flags = flagsIn.value.trim(); hooks.saveSettings(); if (phase === 'idle') refreshIdle(); } }],
    });
  }

  /* ----- Compilers: what is installed, one-click installs, how to install ----- */
  async function installTool(t, { onLine, onProgress } = {}) {
    const r = await PB.install({ id: t.id }); if (r.error || !r.id) throw new Error(r.error || 'Could not start the install.');
    let n = 0, lastFail = '';
    for (;;) {
      await sleep(300);
      let j; try { j = await PB.poll({ id: r.id, since: n }); } catch { continue; }
      if (j.error) throw new Error(j.error);
      n = j.seq; for (const l of j.lines) { if (l.s === 'fail') lastFail = l.t; onLine?.(l); }
      onProgress?.(j.progress);
      if (!j.running) { if (!j.ok) throw new Error(lastFail || 'The install did not finish.'); break; }
    }
    info = null; infoP = null; hooks.onToolsChanged?.(); return true;
  }
  const isSudo = (c) => /(^|\s)sudo\s/.test(c);
  function cmdBox(cmd, close) {
    return h('div.code-cmdbox', h('code.selectable', cmd), h('div.code-cmdbox-actions',
      iconBtn('copy', 'Copy', async () => { try { await navigator.clipboard.writeText(cmd); toast('Copied', { ms: 1200 }); } catch { toast('Select the command and press Ctrl+C.'); } }, { size: 'sm' }),
      isSudo(cmd) ? null : button({ icon: 'terminal', label: 'Put in Terminal', size: 'sm', title: 'Put this command in the Terminal tab, ready to run', onClick: () => { close?.(); hooks.toTerminal(cmd); } })));
  }
  function howToDialog(t) {
    const ins = t.install || {}; let m;
    const body = h('div.code-howto', h('p', t.about),
      ins.cmd ? h('div.code-build-label', 'Run this command:') : null, ins.cmd ? cmdBox(ins.cmd, () => m.close()) : null,
      ins.alt ? h('div.code-build-label', 'Or:') : null, ins.alt ? cmdBox(ins.alt, () => m.close()) : null,
      ins.note ? h('p.small.muted', ins.note) : null,
      [ins.cmd, ins.alt].some((c) => c && isSudo(c)) ? h('p.small.muted', 'Commands with sudo ask for your password, so run them in your computer’s terminal app.') : null,
      h('p.small.muted', 'When it is installed, press Refresh in Compilers and tools. If Enterprise still does not find it, restart Enterprise.'));
    m = modal({ title: `Install ${t.name}`, icon: 'package', width: 600, body, actions: [ins.url ? { label: 'Open the website', icon: 'external-link', onClick: () => { platform.openExternal(ins.url); return false; } } : null, { label: 'Close', primary: true }].filter(Boolean) });
  }
  function installUI(t, host, { onDone } = {}) {
    clear(host); const status = h('div.code-progress-text', 'Starting…'); const barBox = h('div'); host.append(barBox, status);
    return installTool(t, {
      onLine: (l) => { if (l.s === 'sys' || l.s === 'ok' || l.s === 'fail' || l.s === 'note') status.textContent = l.t; },
      onProgress: (pr) => { clear(barBox); if (pr) barBox.append(progressBar(pr)); },
    }).then(() => { toast(`${t.name} is installed.`, { kind: 'ok' }); onDone?.(true); return true; })
      .catch((e) => { clear(barBox); status.textContent = ''; host.append(h('div.code-build-err', icon('circle-alert', 13), e.message)); onDone?.(false); return false; });
  }
  async function compilersDialog() {
    if (!PB.available) { toast('Building apps needs the Enterprise desktop app.', { kind: 'warn' }); return; }
    const list = h('div.code-tools');
    const refresh = button({ icon: 'refresh-cw', label: 'Refresh', size: 'sm', onClick: () => load(true) });
    const m = modal({
      title: 'Compilers and tools', icon: 'package', width: 760,
      body: h('div', h('div.code-tools-intro', h('p.small.muted', 'Enterprise builds apps with the compilers on this computer. Missing one? Enterprise can install the ones marked “Install for me”, with no admin rights needed, or show you how to install it yourself.'), refresh), list),
      actions: [{ label: 'Close', primary: true }],
    });
    async function load(force) {
      clear(list).append(h('div.code-tools-loading', h('span.code-spin'), 'Looking for compilers…'));
      try { await loadInfo(force); } catch (e) { clear(list).append(h('div.code-build-err', icon('circle-alert', 13), e.message)); return; }
      render();
    }
    function render() {
      clear(list); const groups = new Map();
      for (const t of info.tools) { if (!groups.has(t.group)) groups.set(t.group, []); groups.get(t.group).push(t); }
      for (const [g, ts] of groups) {
        list.append(h('div.code-tools-group', g));
        for (const t of ts) list.append(toolRow(t));
      }
      list.append(h('p.small.muted.code-tools-foot', `Compilers that Enterprise installs live in ${info.toolchainsDir}. Apps built from projects kept in Enterprise go to ${info.buildsDir}; apps from folders go into the folder’s own build folder.`));
    }
    function toolRow(t) {
      const prog = h('div.code-tool-progress');
      const acts = h('div.code-tool-actions');
      if (!t.available && t.canInstall) acts.append(button({ icon: 'download', label: 'Install for me', size: 'sm', variant: 'primary', title: `Download ${t.name} (${SIZES[t.id] || 'a download'}) from its official source and keep it inside Enterprise`, onClick: (e) => { e.currentTarget.disabled = true; installUI(t, prog, { onDone: (ok) => (ok ? load(true) : (e.currentTarget.disabled = false)) }); } }));
      if (!t.available) acts.append(button({ label: 'How to install', size: 'sm', onClick: () => howToDialog(t) }));
      if (t.available && t.managed) acts.append(button({ icon: 'trash-2', label: 'Remove', size: 'sm', title: 'Delete the copy that Enterprise installed', onClick: async () => { const r = await PB.uninstall({ id: t.id }).catch((e) => ({ error: e.message })); if (r.error) toast(r.error, { kind: 'error' }); else { toast(`Removed ${t.name}.`); info = null; infoP = null; hooks.onToolsChanged?.(); load(true); } } }));
      return h('div', { class: 'code-tool' + (t.available ? ' on' : '') },
        h('div.code-tool-main',
          h('div.code-tool-name', icon(t.available ? 'circle-check' : 'circle-alert', 14), t.name, t.available && t.version ? h('span.code-tool-ver', t.version) : null, t.managed ? h('span.chip', 'Installed by Enterprise') : null, !t.available ? h('span.code-tool-missing', 'Not installed') : null),
          h('div.small.muted', t.about, t.langs?.length ? ` For ${t.langs.map((l) => ({ c: 'C', cpp: 'C++', csharp: 'C#', javascript: 'JavaScript', typescript: 'TypeScript' }[l] || l[0].toUpperCase() + l.slice(1))).join(', ')}.` : ''),
          t.available && t.path ? h('div.code-tool-path', t.path) : null, prog),
        acts);
    }
    void m; load(false);
  }
  async function missingDialog(missing, retry) {
    try { await loadInfo(); } catch { /* still show the list */ }
    const tool = (id) => info?.tools.find((t) => t.id === id) || { id, name: id, about: '', install: {} };
    let m; const body = h('div.code-missing');
    for (const need of missing) {
      const rec = need.recommended ? tool(need.recommended) : null;
      body.append(h('div.code-need-title', `To build this, Enterprise needs ${need.what}.`));
      if (rec?.canInstall && !rec.available) {
        const prog = h('div.code-tool-progress');
        const btn = button({ icon: 'download', label: `Install ${rec.name} for me`, variant: 'primary', onClick: () => {
          btn.disabled = true;
          installUI(rec, prog, { onDone: (ok) => { if (ok) { m.close(); toast('Building now…', { ms: 1500 }); retry?.(); } else btn.disabled = false; } });
        } });
        body.append(h('div.code-need-rec', h('div.code-need-rec-text', h('b', `Recommended: ${rec.name}`), h('div.small.muted', `${rec.about} Downloads ${SIZES[rec.id] || 'a few files'} from the official source and keeps it inside Enterprise. No admin rights needed.`)), btn, prog));
      }
      const others = need.tools.filter((id) => !(rec?.canInstall && id === rec.id));
      if (others.length) {
        body.append(h('div.small.muted.code-need-or', rec?.canInstall ? 'Or install one of these yourself:' : 'Install one of these:'));
        for (const id of others) { const t = tool(id); body.append(h('div.code-need-opt', h('div', h('b', t.name), h('div.small.muted', t.about)), button({ label: 'How to install', size: 'sm', onClick: () => howToDialog(t) }))); }
      }
    }
    m = modal({ title: 'A compiler is needed', icon: 'package', width: 620, body, actions: [{ label: 'Compilers and tools…', onClick: () => { compilersDialog(); } }, { label: 'Close' }] });
  }

  /* ----- The Build tab before any build: what would be built ----- */
  let idleTimer = null;
  function refreshIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => {
      if (phase !== 'idle' || !PB.available) return;
      try { await hooks.prepare(true); const p = await PB.plan({ ...hooks.source(), mode: S().mode, target: S().target, compiler: S().compiler !== 'auto' ? S().compiler : undefined, appName: S().appName || undefined }); if (phase === 'idle') setPhase('idle', p.error ? { note: p.error } : p.missing ? { note: `Needs ${p.missing.map((x) => x.what).join(' and ')}. Press Build to get it.` } : { plan: p }); } catch { /* keep the generic text */ }
    }, 250);
  }

  /* ----- For the AI pair programmer ----- */
  async function aiBuild({ path, mode, target } = {}) {
    if (!PB.available) return { error: 'Building apps needs the Enterprise desktop app.' };
    if (path && !hooks.openPath(path)) return { error: 'No such file: ' + path };
    const r = await build({ mode, target, fromAI: true });
    if (!r) return { error: 'The build did not start.' };
    if (r.missing) return { ok: false, missing: r.missing.map((x) => x.what), note: 'Tell the user what is missing. They can press “Get it…” in the Build tab (some compilers install with one click) or open Build → Compilers and tools.' };
    if (r.error && r.ok !== true && !r.plan) return { ok: false, error: r.error };
    const errs = (r.diagnostics || []).filter((d) => d.severity === 'error'), warns = (r.diagnostics || []).filter((d) => d.severity === 'warning');
    return {
      ok: !!r.ok, built: r.plan?.title, command: r.plan?.steps,
      errors: errs.slice(0, 30).map(fmtDiag), warnings: warns.slice(0, 15).map(fmtDiag),
      app: r.artifact ? { file: r.artifact.rel, size: fmtBytes(r.artifact.size), for: r.plan?.targetName, runs_here: !!r.run } : null,
      output_tail: lines.filter((l) => l.s !== 'sys').slice(-40).map((l) => l.t).join('\n'),
    };
  }

  setPhase('idle');
  return {
    el, toolbar, build, stop, runApp, runInTerminal, stopApp: () => stopApp(false), isAppRunning: () => !!app, showInFolder, saveCopy, clean, settingsDialog, compilersDialog, menuItems, aiBuild, refreshIdle,
    problems: () => diags,
    counts: () => ({ errors: diags.filter((d) => d.severity === 'error').length, warnings: diags.filter((d) => d.severity === 'warning').length, running: !!job?.running }),
    context: () => {
      if (job?.running) return `A build is running: ${job.plan?.title || ''}.`;
      if (!res) return '';
      if (res.ok) return `Last build: succeeded, ${res.artifact ? `${res.artifact.rel} (${fmtBytes(res.artifact.size)}, for ${res.plan?.targetName})` : 'no app file found'}.`;
      return `Last build failed:\n${failureText(res).slice(0, 1500)}`;
    },
    reset: () => { res = null; diags = []; job = null; clear(logEl); renderProblems(); setPhase('idle'); hooks.onDiags(); },
  };
}
