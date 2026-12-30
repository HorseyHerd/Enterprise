// Enterprise desktop app (Electron main process).
import { app, BrowserWindow, Menu, shell, dialog, ipcMain, nativeTheme, session, net } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startServer } from '../server/enterprise-server.js';
import { htmlToPDF } from './print.js';
import { createUpdater, finishUpdateHandoff, cleanupAfterUpdate } from './updater.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const isMac = process.platform === 'darwin';
let service = null, win = null, quitting = false;

// Apps launched from the Dock/Start menu don't inherit the user's shell PATH, so compilers
// (python, gcc, go, cargo…) installed via Homebrew, nvm, pyenv etc. would be missing.
function loadShellPath() {
  if (process.platform === 'win32') return;
  try {
    const sh = process.env.SHELL || '/bin/bash';
    const out = execFileSync(sh, ['-ilc', 'printf "__EP__%s__EP__" "$PATH"'], { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/__EP__(.*)__EP__/); if (m && m[1]) process.env.PATH = m[1];
  } catch { /* keep the default PATH */ }
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', path.join(app.getPath('home'), '.cargo/bin'), path.join(app.getPath('home'), 'go/bin')];
  process.env.PATH = [...new Set([...(process.env.PATH || '').split(':'), ...extra])].filter(Boolean).join(':');
}

// Let 3D, Video and games fall back to software graphics when the GPU or its driver cannot be used
// (virtual machines, remote desktops, very old or blocklisted graphics chips). Enterprise only loads its own pages.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
// Let the on-device AI that comes with Enterprise (Segment Anything, portrait cut-out, Whisper captions) use several
// CPU threads, which need memory shared between them: about twice as fast on a 4-core computer, more with more cores.
// Safe here because the window only ever loads Enterprise's own pages (everything else opens in the browser).
// IsolateSandboxedIframes: scripts from scene files run in sandboxed frames; in a process of their own, a script that uses up
// its memory ends only itself, never the app.
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer,IsolateSandboxedIframes');
app.commandLine.appendSwitch('site-per-process');
// Right after an update the previous version may still be closing: wait for it so the lock below goes to this one.
finishUpdateHandoff();
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.setName('Enterprise');

// The window's saved data (projects, settings, keys, downloaded AI models) belongs to the page's address,
// port included, so the app always uses the same local port. A few fixed alternatives cover a port that
// another program holds; a random port is the last resort, and the app warns that its data is elsewhere then.
const STABLE_PORTS = [43117, 43217, 43317, 43417];
// Compilers that Enterprise installs and the apps it builds can take a few GB, so they go where big local
// data belongs: Local AppData on Windows (not the roaming profile), ~/.local/share on Linux, Application Support on macOS.
function bigDataDir() {
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'Enterprise');
  if (process.platform === 'linux') return path.join(process.env.XDG_DATA_HOME || path.join(app.getPath('home'), '.local', 'share'), 'Enterprise');
  return app.getPath('userData');
}

async function startService() {
  // The image engine and the built-in image model come with the installers, outside the app archive (the engine is a program of its own).
  const res = app.isPackaged ? process.resourcesPath : null;
  const opts = { modelsDir: path.join(app.getPath('userData'), 'models'), toolchainsDir: path.join(bigDataDir(), 'toolchains'), buildsDir: path.join(bigDataDir(), 'builds'),
    imageEngineDir: res ? path.join(res, 'image-engine') : undefined, imageModelsDir: res ? path.join(res, 'image-models') : undefined,
    imageDataDir: bigDataDir(), log: (...a) => console.log(...a),
    // Model downloads go through Chromium's network stack, which follows the system's proxy and certificate settings.
    fetch: (url, init) => net.fetch(url, init) };
  for (const port of STABLE_PORTS) {
    try { return await startServer({ ...opts, port }); } catch (e) { if (e?.code !== 'EADDRINUSE' && e?.code !== 'EACCES') throw e; }
  }
  const s = await startServer({ ...opts, port: 0 });
  s.unstablePort = true; return s;
}

async function createWindow() {
  loadShellPath();
  service = await startService();
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 880, minHeight: 560, show: false,
    title: 'Enterprise', backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d0e11' : '#eceef2',
    icon: path.join(here, '..', 'assets', 'icon.png'),
    autoHideMenuBar: false,
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, backgroundThrottling: false },
  });
  win.once('ready-to-show', () => { win.show(); if (process.env.ENTERPRISE_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' }); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(service.url) || url.startsWith(`http://localhost:${service.port}/preview/`)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true } } };
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(service.url)) { e.preventDefault(); if (/^https?:\/\//.test(url)) shell.openExternal(url); } });
  // Ask the app to save before the window closes.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.webContents.send('enterprise:menu', 'before-quit');
    setTimeout(() => { quitting = true; win?.close(); }, 2500);
  });
  win.on('closed', () => { win = null; });
  await win.loadURL(service.url);
}

/* ---------- Updates from the GitHub releases (desktop/updater.js; the icon is on Home) ---------- */
const updater = createUpdater({
  version: app.getVersion(), isPackaged: app.isPackaged, arch: app.runningUnderARM64Translation ? 'arm64' : process.arch,
  tmpDir: app.getPath('temp'), fetch: (url, opts) => net.fetch(url, opts),
  onState: (s) => win?.webContents.send('enterprise:update', s),
  quit: () => { quitting = true; app.quit(); },
  openPath: (p) => shell.openPath(p), openExternal: (u) => shell.openExternal(u), showItem: (p) => shell.showItemInFolder(p),
});
ipcMain.handle('enterprise:update-state', () => updater.state());
ipcMain.handle('enterprise:update-check', () => updater.check());
ipcMain.handle('enterprise:update-download', () => updater.download());
ipcMain.handle('enterprise:update-cancel', () => updater.cancel());
ipcMain.handle('enterprise:update-install', () => updater.install());
ipcMain.handle('enterprise:update-page', () => updater.openPage());

/* ---------- IPC bridge (used by desktop/preload.cjs) ---------- */
ipcMain.on('enterprise:config', (e) => { e.returnValue = { token: service?.token, version: app.getVersion(), platform: process.platform, port: service?.port, unstablePort: !!service?.unstablePort }; });
ipcMain.on('enterprise:quit-ready', () => { quitting = true; win?.close(); });
ipcMain.handle('enterprise:save-file', async (_e, { defaultPath, data, filters }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), defaultPath || 'Untitled'), filters: filters || autoFilters(defaultPath) });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});
ipcMain.handle('enterprise:pick-file', async (_e, { filters, directory } = {}) => {
  const r = await dialog.showOpenDialog(win, { properties: [directory ? 'openDirectory' : 'openFile'], filters });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('enterprise:print-pdf', async (_e, { html, defaultPath, landscape, pageSize }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), defaultPath || 'Document.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  // A custom page size (inches: Design, sheet music) prints edge to edge at exactly that size.
  const pdf = await htmlToPDF(html, { landscape, pageSize });
  await fs.writeFile(r.filePath, pdf); return r.filePath;
});
ipcMain.handle('enterprise:open-external', (_e, url) => { if (/^https?:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('enterprise:show-item', (_e, p) => shell.showItemInFolder(p));
// "Save a copy" of an app built in Enterprise Code: the person picks where it goes.
ipcMain.handle('enterprise:save-copy', async (_e, { from, defaultName } = {}) => {
  const st = typeof from === 'string' ? await fs.stat(from).catch(() => null) : null;
  if (!st?.isFile()) return null;
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('downloads'), path.basename(defaultName || from)) });
  if (r.canceled || !r.filePath) return null;
  await fs.copyFile(from, r.filePath);
  if (process.platform !== 'win32') await fs.chmod(r.filePath, st.mode & 0o777).catch(() => { });
  return r.filePath;
});

function autoFilters(name = '') {
  const ext = path.extname(name).slice(1);
  return ext ? [{ name: ext.toUpperCase() + ' file', extensions: [ext] }, { name: 'All files', extensions: ['*'] }] : undefined;
}

/* ---------- Native menu ---------- */
const send = (action) => () => win?.webContents.send('enterprise:menu', action);
const APPS = [['ai', 'Enterprise AI'], ['video', 'Enterprise Video'], ['effects', 'Enterprise Effects'], ['photo', 'Enterprise Photo'], ['design', 'Enterprise Design'], ['3d', 'Enterprise 3D'], ['audio', 'Enterprise Music'], ['code', 'Enterprise Code'], ['engine', 'Enterprise Engine'], ['server', 'Enterprise Server'], ['writings', 'Enterprise Writings'], ['sheets', 'Enterprise Spreadsheets'], ['presents', 'Enterprise Presents'], ['pdf', 'Enterprise PDF'], ['plan', 'Enterprise Plan'], ['diagrams', 'Enterprise Diagrams']];
function buildMenu() {
  const template = [
    ...(isMac ? [{ label: 'Enterprise', submenu: [{ role: 'about' }, { type: 'separator' }, { label: 'Settings…', accelerator: 'Cmd+,', click: send('settings') }, { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] }] : []),
    { label: 'File', submenu: [
      { label: 'New Project', click: send('new-project') },
      { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: send('open-project') },
      { label: 'Save', accelerator: 'CmdOrCtrl+S', click: send('save') },
      { type: 'separator' },
      { label: 'Export Project File…', click: send('export-project') },
      { label: 'Import Project File…', click: send('import-project') },
      ...(isMac ? [] : [{ type: 'separator' }, { label: 'Settings…', accelerator: 'Ctrl+,', click: send('settings') }, { type: 'separator' }, { role: 'quit' }]),
    ] },
    { label: 'Edit', submenu: [
      { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: send('undo-smart') },
      { label: 'Redo', accelerator: isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y', registerAccelerator: false, click: send('redo-smart') },
      { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [
      { label: 'Command Palette', accelerator: 'CmdOrCtrl+K', click: send('palette') },
      { label: 'AI Assistant', accelerator: 'CmdOrCtrl+J', click: send('toggle-ai') },
      { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
      { type: 'separator' }, { role: 'reload', accelerator: 'CmdOrCtrl+Shift+R' }, { role: 'toggleDevTools', accelerator: isMac ? 'Alt+Cmd+I' : 'F12' }, // keeps Ctrl+Shift+I free for Invert selection
    ] },
    { label: 'Apps', submenu: [{ label: 'Home', click: send('open:home') }, { type: 'separator' }, ...APPS.map(([id, label], i) => ({ label, accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined, click: send('open:' + id) }))] },
    { role: 'windowMenu' },
    { role: 'help', submenu: [{ label: 'Keyboard Shortcuts', accelerator: 'CmdOrCtrl+/', click: send('shortcuts') }, { label: 'Set Up AI Models and Keys', click: send('settings.ai') }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Permissions: the app itself may use the microphone/camera (recording in Music and Video), MIDI keyboards in Music, clipboard and fullscreen.
// Games running in the sandboxed Play window only get pointer lock and fullscreen. Everything else is refused.
function setupPermissions() {
  const appOrigin = () => service?.url || '';
  const allowed = (permission, url, isMainFrame) => {
    const fromApp = url.startsWith(appOrigin());
    if (['pointerLock', 'fullscreen'].includes(permission)) return true;
    if (!fromApp || isMainFrame === false) return false;
    return ['media', 'midi', 'clipboard-sanitized-write', 'clipboard-read', 'notifications', 'speaker-selection'].includes(permission);
  };
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => callback(allowed(permission, details?.requestingUrl || wc.getURL(), details?.isMainFrame)));
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allowed(permission, origin || wc?.getURL() || '', true));
}

app.whenReady().then(async () => {
  setupPermissions();
  buildMenu();
  cleanupAfterUpdate({ tmpDir: app.getPath('temp') }).catch(() => { });
  try { await createWindow(); }
  catch (e) { dialog.showErrorBox('Enterprise could not start', String(e?.stack || e)); app.quit(); }
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
});
app.on('window-all-closed', () => { if (!isMac) app.quit(); });
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', async () => { await service?.close(); });
