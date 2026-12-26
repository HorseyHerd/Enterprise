// Enterprise boot sequence.
import { settings } from './core/settings.js';
import { bus } from './core/bus.js';
import { project, typeFromMime } from './core/project.js';
import { shell } from './core/shell.js';
import { platform } from './core/platform.js';
import { toast } from './core/ui.js';
import { APPS, appById } from './apps/registry.js';
import { initAI } from './ai/ai.js';
import { native } from './core/native.js';
import { updates, updatedSince } from './core/updates.js';

function applyTheme() {
  let t = settings.get('theme');
  if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  document.documentElement.style.fontSize = '';
  document.body.style.zoom = settings.get('uiScale') !== 1 ? settings.get('uiScale') : '';
  // The phone's own bars follow the theme: the browser's colour for the web app, the status bar's icons in the Android app.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f4f5f8' : '#0f1117');
  if (native.has('SystemBars')) native.call('SystemBars', 'setStyle', { style: t === 'light' ? 'LIGHT' : 'DARK' }).catch(() => { });
  bus.emit('theme', t);
}

async function boot() {
  applyTheme();
  bus.on('settings:theme', applyTheme);
  bus.on('settings:uiScale', applyTheme);
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => settings.get('theme') === 'system' && applyTheme());

  await project.init();
  shell.mount(document.getElementById('root'));
  initAI();

  const start = location.hash.slice(1);
  await shell.open(appById(start)?.id || 'home'); // old names like #audio still work
  const boot = document.getElementById('boot'); boot.classList.add('done'); setTimeout(() => boot.remove(), 300);

  setupDragAndDrop();
  setupDesktopBridge();
  setupUpdates();
  setupPhoneApp();
}

/* Phones and tablets: save when Enterprise goes to the background (the phone may close it there), and keep the web
   app's offline copy up to date. */
function setupPhoneApp() {
  if (platform.desktop) return;
  const saveNow = () => { project.save().catch(() => { }); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
  if (native.has('App')) native.listen('App', 'appStateChange', (s) => { if (s && s.isActive === false) saveNow(); });
  if (platform.kind !== 'web' || native.available || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  // The first visit has no offline copy in charge yet; when it takes over there is nothing to reload for.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (worker) => toast('A new version of Enterprise is ready.', {
      kind: 'info', ms: 0,
      action: { label: 'Update', onClick: async () => { try { await project.save(); } catch { } worker.postMessage('update'); } },
    });
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloading) { reloading = true; location.reload(); } });
    setInterval(() => reg.update().catch(() => { }), 60 * 60 * 1000);
  }).catch((e) => console.warn('offline copy', e));
}

/* Drop files anywhere: the current app gets first pick, otherwise they go to the shared media library. */
function setupDragAndDrop() {
  let depth = 0, idle = 0;
  const hasFiles = (e) => !!e.dataTransfer?.types?.includes('Files');
  const hide = () => { depth = 0; clearTimeout(idle); document.body.classList.remove('dragging-files'); };
  // The "Drop to add" outline shows only while files are being dragged over the window. It goes away however the
  // drag ends: dropped anywhere (also where an app takes the drop for itself and stops it there), cancelled with
  // Esc, or carried out of the window. Browsers send dragover every few hundred ms while a drag is over the page,
  // so when they stop coming the drag is over.
  const alive = () => { document.body.classList.add('dragging-files'); clearTimeout(idle); idle = setTimeout(hide, 1200); };
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { depth++; alive(); } }, true);
  window.addEventListener('dragleave', (e) => { if (hasFiles(e) && --depth <= 0) hide(); }, true);
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) alive(); }, true);
  window.addEventListener('drop', hide, true);
  window.addEventListener('dragend', hide, true);
  window.addEventListener('blur', hide);
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    const files = [...(e.dataTransfer?.files || [])]; if (!files.length) return;
    e.preventDefault();
    const inst = shell.instance(shell.current);
    if (inst?.acceptFiles && (await inst.acceptFiles(files, e)) !== false) return;
    for (const f of files) {
      if (/\.enterprise$/i.test(f.name)) { try { await project.importZip(f); toast('Imported project “' + project.current.name + '”', { kind: 'ok' }); } catch (err) { toast(err.message, { kind: 'error' }); } continue; }
      const rec = await project.assets.add(f);
      const target = { image: 'photo', video: 'video', audio: 'audio', model: '3d', doc: 'writings', table: 'sheets', pdf: 'pdf' }[typeFromMime(f.type, f.name)];
      toast(`Added “${f.name}” to the media library`, { kind: 'ok', action: target ? { label: 'Open', onClick: () => shell.send(target, { kind: 'asset', assetId: rec.id }) } : null });
    }
  });
}

/* Updates from the GitHub releases: checks run in the background, the icon shows on Home only (core/update-ui.js). */
function setupUpdates() {
  const done = updatedSince();
  if (done) setTimeout(() => toast(`Enterprise is updated to ${done.to}.`, { kind: 'ok', ms: 9000, action: { label: 'What’s new', onClick: () => platform.openExternal(done.page) } }), 1500);
  updates.start();
}

/* Native menu items from the desktop app. */
function setupDesktopBridge() {
  const D = platform.desktop; if (!D?.onMenu) return;
  if (D.unstablePort) setTimeout(() => toast('Another program is using the local port Enterprise keeps your work under, so your saved projects and settings are not shown this time. Close that program and restart Enterprise to see them again.', { kind: 'warn', ms: 0 }), 1500);
  D.onMenu(async (action) => {
    if (action === 'before-quit') { try { await project.save(); } catch { } D.quitReady(); return; }
    if (action.startsWith('open:')) return shell.open(action.slice(5));
    if (action === 'undo-smart' || action === 'redo-smart') {
      const el = document.activeElement;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)) && !el.closest('.cm-editor')) { document.execCommand(action === 'undo-smart' ? 'undo' : 'redo'); return; }
      const inst = shell.instance(shell.current); return action === 'undo-smart' ? inst?.undo?.() : inst?.redo?.();
    }
    const map = { 'new-project': 'project.new', 'open-project': 'project.open', save: 'project.save', 'export-project': 'project.export', 'import-project': 'project.import', settings: 'settings', 'settings.ai': 'settings.ai', palette: 'palette', 'toggle-ai': 'ai.toggle', shortcuts: 'help.shortcuts' };
    const { commands } = await import('./core/commands.js'); commands.run(map[action] || action);
  });
}

window.addEventListener('unhandledrejection', (e) => {
  const msg = e.reason?.message || String(e.reason || '');
  if (!msg || /abort/i.test(msg)) return;
  console.error(e.reason);
  toast(msg.slice(0, 240), { kind: 'error', ms: 6000 });
});

boot().catch((e) => {
  console.error(e);
  const m = document.getElementById('boot-msg'); if (m) m.textContent = 'Could not start Enterprise: ' + (e.message || e);
});
