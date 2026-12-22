// Enterprise boot sequence.
import { settings } from './core/settings.js';
import { bus } from './core/bus.js';
import { project, typeFromMime } from './core/project.js';
import { shell } from './core/shell.js';
import { platform } from './core/platform.js';
import { toast } from './core/ui.js';
import { APPS, appById } from './apps/registry.js';
import { initAI } from './ai/ai.js';

function applyTheme() {
  let t = settings.get('theme');
  if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
  document.documentElement.style.fontSize = '';
  document.body.style.zoom = settings.get('uiScale') !== 1 ? settings.get('uiScale') : '';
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
}

/* Drop files anywhere: the current app gets first pick, otherwise they go to the shared media library. */
function setupDragAndDrop() {
  let depth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; document.body.classList.add('dragging-files'); } });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging-files'); } });
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  window.addEventListener('drop', async (e) => {
    depth = 0; document.body.classList.remove('dragging-files');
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
