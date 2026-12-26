// Enterprise updates for the desktop app (main process).
// Home shows a small icon when the public GitHub releases have a newer version. One click downloads the file made for
// this install, checks it against the SHA-256 checksum and size GitHub lists for it, installs it and opens the new
// version. Requests carry only a fixed User-Agent: nothing about the person or the computer is sent. Files are fetched
// only from github.com/HorseyHerd/Enterprise/releases/download, and nothing is installed without that click.
//
//   Windows installer   runs the new setup.exe silently (--updated /S --force-run): it waits for Enterprise to close,
//                       installs over it and opens the new version.
//   Windows portable    renames the running .exe out of the way (Windows allows that), puts the new one in its place
//                       and starts it; the new version deletes the old file once it is free.
//   macOS               unpacks the .zip with ditto next to Enterprise.app; after Enterprise closes, a small script swaps
//                       the two apps and opens the new one (the app is not signed, so the system updater cannot be used).
//   Linux AppImage      replaces the AppImage file (the running copy stays mounted until it closes) and starts the new one.
//   Linux .deb          installs the package with the system's password prompt (pkexec), then opens the new version.
// A copy that cannot update itself (no permission to write where it is, started from the source code...) opens the
// download page instead.
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { spawn as nodeSpawn } from 'node:child_process';
import { pickUpdate, RELEASES_API, RELEASE_PAGE, UPDATE_HEADERS, DOWNLOAD_PREFIX, DOWNLOAD_HOSTS } from '../src/core/update-logic.js';

export const WAIT_ENV = 'ENTERPRISE_UPDATE_WAIT_PID';
export const REMOVE_ENV = 'ENTERPRISE_UPDATE_REMOVE';
const DAMAGED = 'The download was damaged or changed on the way (its checksum did not match), so nothing was installed. Try again.';

/** How this copy of Enterprise was installed: nsis, portable, mac, appimage, deb, or null (it cannot update itself). */
export function installKind({ platform = process.platform, env = process.env, isPackaged = true, execPath = process.execPath, exists = fs.existsSync } = {}) {
  if (!isPackaged) return null;
  if (platform === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'portable' : 'nsis';
  if (platform === 'darwin') return 'mac';
  if (platform === 'linux') {
    if (env.APPIMAGE) return 'appimage';
    if (execPath.startsWith('/opt/') && exists('/usr/bin/dpkg')) return 'deb';
  }
  return null;
}

/* The macOS swap, run by /bin/sh after Enterprise has closed (values come in as environment variables). */
const MAC_SWAP = `i=0
while kill -0 "$EP_PID" 2>/dev/null && [ "$i" -lt 600 ]; do sleep 0.1; i=$((i+1)); done
ok=
if mv "$EP_APP" "$EP_STAGE/old.app"; then
  if mv "$EP_NEW" "$EP_APP"; then ok=1; else mv "$EP_STAGE/old.app" "$EP_APP"; fi
fi
"$EP_OPEN" "$EP_APP"
if [ -n "$ok" ]; then rm -rf "$EP_STAGE"; fi
`;

async function* readBody(body) {
  const reader = body.getReader(); let done = false;
  try { for (;;) { const r = await reader.read(); if (r.done) { done = true; return; } yield r.value; } }
  finally { if (!done) reader.cancel().catch(() => { }); }
}
const spawned = (child) => new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); });
const exited = (child) => new Promise((resolve, reject) => { child.once('error', reject); child.once('close', (code) => resolve(code)); });
// Set inside a running Electron app for its own child processes; a newly started version must not inherit them.
const INTERNAL_ENV = /^(CHROME_CRASHPAD_PIPE_NAME|ELECTRON_RUN_AS_NODE|ELECTRON_NO_ASAR|ELECTRON_NO_ATTACH_CONSOLE)$/;

function friendly(e) {
  const m = String(e?.message || e || '');
  if (e?.name === 'TimeoutError' || /timeout/i.test(m)) return 'GitHub did not answer in time. Check your internet connection and try again.';
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK/i.test(m)) return 'Enterprise could not reach GitHub. Check your internet connection and try again.';
  if (/ENOSPC/.test(m)) return 'There is not enough free disk space for the update.';
  return m || 'Something went wrong.';
}

/**
 * The updater. Everything that touches the system can be swapped (tests run it under plain Node).
 * onState(state) is called whenever the state changes; quit() closes Enterprise once an update is being installed.
 */
export function createUpdater(o = {}) {
  const version = o.version || '0.0.0';
  const platform = o.platform || process.platform;
  const env = o.env || process.env;
  const execPath = o.execPath || process.execPath;
  const pid = o.pid || process.pid;
  const arch = o.arch || process.arch;
  const tmpDir = o.tmpDir || os.tmpdir();
  const fetchImpl = o.fetch || globalThis.fetch;
  const spawn = o.spawn || nodeSpawn;
  const exists = o.exists || fs.existsSync;
  const onState = o.onState || (() => { });
  const quit = o.quit || (() => { });
  const openPath = o.openPath || (async () => '');
  const openExternal = o.openExternal || (() => { });
  const showItem = o.showItem || (() => { });
  const bin = { sh: '/bin/sh', ditto: '/usr/bin/ditto', xattr: '/usr/bin/xattr', open: '/usr/bin/open', pkexec: ['/usr/bin/pkexec', '/bin/pkexec'], aptGet: '/usr/bin/apt-get', dpkg: '/usr/bin/dpkg', xdgOpen: '/usr/bin/xdg-open', ...(o.bin || {}) };
  const kind = o.kind !== undefined ? o.kind : installKind({ platform, env, isPackaged: o.isPackaged !== false, execPath, exists });

  let st = { status: 'idle', kind, current: version, info: null, received: 0, total: 0, error: null, note: null, checkedAt: 0, latest: null };
  let cache = null, etag = null, ctrl = null, file = null;

  function view() {
    const i = st.info;
    return {
      status: st.status, kind, current: version, received: st.received, total: st.total, error: st.error, note: st.note, checkedAt: st.checkedAt, latest: st.latest,
      update: i ? { version: i.version, prerelease: i.prerelease, notes: i.notes, page: i.page, published: i.published, canInstall: i.canInstall && !!kind, size: i.asset?.size || 0, file: i.asset?.name || null } : null,
    };
  }
  const set = (patch) => { st = { ...st, ...patch }; try { onState(view()); } catch { } };
  const busy = () => st.status === 'downloading' || st.status === 'installing';

  async function check() {
    if (busy() || st.status === 'checking') return view();
    set({ status: 'checking', error: null, note: null });
    try {
      const headers = { ...UPDATE_HEADERS }; if (etag && cache) headers['If-None-Match'] = etag;
      const res = await fetchImpl(RELEASES_API, { headers, credentials: 'omit', signal: AbortSignal.timeout(20000) });
      let releases;
      if (res.status === 304 && cache) releases = cache;
      else if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting update checks from this network right now. Try again in an hour.');
      else if (!res.ok) throw new Error(`GitHub answered ${res.status} to the update check. Try again later.`);
      else { releases = await res.json(); cache = releases; etag = res.headers.get('etag'); }
      const info = pickUpdate(releases, { current: version, kind, arch });
      // A file downloaded for a different version is no longer the one to install.
      if (file && (!info.available || !info.asset || path.basename(file) !== info.asset.name)) file = null;
      set({ status: info.available ? (file ? 'ready' : 'available') : 'none', info: info.available ? info : null, latest: info.available ? info.version : (info.latest || version), checkedAt: Date.now() });
    } catch (e) {
      set({ status: 'error', error: friendly(e), checkedAt: Date.now(), info: st.info });
    }
    return view();
  }

  /* Where the download goes: next to the app when it replaces a file there (same disk, and it proves Enterprise may write
     there), otherwise the temporary folder. */
  async function downloadDir() {
    const local = kind === 'portable' ? path.dirname(env.PORTABLE_EXECUTABLE_FILE) : kind === 'appimage' ? path.dirname(env.APPIMAGE) : null;
    if (local) {
      // A real test write: on Windows, access() does not look at folder permissions.
      const probe = path.join(local, `.enterprise-write-test-${pid}`);
      try { await fsp.writeFile(probe, ''); await fsp.rm(probe, { force: true }); return local; } catch { }
    }
    return path.join(tmpDir, 'enterprise-update');
  }

  async function download() {
    const info = st.info;
    if (busy()) return view();
    if (!info?.canInstall || !kind) { set({ error: 'This copy of Enterprise cannot update itself. Open the download page to get the new version.' }); return view(); }
    if (file && exists(file)) { set({ status: 'ready', error: null }); return view(); }
    const a = info.asset;
    const dir = await downloadDir();
    const dest = path.join(dir, a.name), part = dest + '.part';
    ctrl = new AbortController();
    set({ status: 'downloading', received: 0, total: a.size, error: null, note: null });
    try {
      if (!a.url.startsWith(DOWNLOAD_PREFIX)) throw new Error('The update is not on the Enterprise download page, so it was not downloaded.');
      const res = await fetchImpl(a.url, { headers: { 'User-Agent': UPDATE_HEADERS['User-Agent'], Accept: 'application/octet-stream' }, credentials: 'omit', redirect: 'follow', signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(`The download failed (GitHub answered ${res.status}). Try again.`);
      const final = (() => { try { return new URL(res.url || a.url); } catch { return null; } })();
      if (!final || final.protocol !== 'https:' || !DOWNLOAD_HOSTS.includes(final.hostname)) throw new Error('The download was sent from an unexpected address, so it was stopped.');
      await fsp.mkdir(dir, { recursive: true });
      const hash = crypto.createHash('sha256');
      let received = 0, last = 0;
      await pipeline(readBody(res.body), async function* (src) {
        for await (const chunk of src) {
          received += chunk.length;
          if (received > a.size) throw new Error(DAMAGED);
          hash.update(chunk);
          const now = Date.now(); if (now - last > 200) { last = now; set({ received }); }
          yield chunk;
        }
      }, fs.createWriteStream(part, { mode: 0o644 }), { signal: ctrl.signal });
      if (received !== a.size || hash.digest('hex') !== a.sha256) throw new Error(DAMAGED);
      await fsp.rename(part, dest);
      file = dest;
      set({ status: 'ready', received });
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => { });
      const cancelled = !!ctrl?.signal.aborted;
      set({ status: cancelled ? 'available' : 'error', error: cancelled ? null : friendly(e), received: 0 });
    } finally { ctrl = null; }
    return view();
  }

  function cancel() { if (ctrl) ctrl.abort(); return view(); }

  /* ---------- installing ---------- */
  const childEnv = (extra = {}) => {
    const e = { ...env, ...extra };
    for (const k of Object.keys(e)) if (e[k] === undefined || INTERNAL_ENV.test(k) || (!(k in extra) && (k === WAIT_ENV || k === REMOVE_ENV))) delete e[k];
    return e;
  };
  async function startNew(target, extra = {}) {
    const child = spawn(target, [], { detached: true, stdio: 'ignore', env: childEnv({ [WAIT_ENV]: String(pid), ...extra }) });
    await spawned(child); child.unref?.();
  }
  const manual = (message) => ({ manual: true, message });

  const installers = {
    async nsis(f) {
      try {
        const child = spawn(f, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore', env: childEnv() });
        await spawned(child); child.unref?.();
      } catch {
        // For example when the install folder needs administrator rights: run the installer the normal way (it asks).
        const err = await openPath(f);
        if (err) throw new Error('The installer could not be started: ' + err);
      }
      return { quit: true };
    },
    async portable(f) {
      const exe = env.PORTABLE_EXECUTABLE_FILE, dir = path.dirname(exe);
      if (path.dirname(f) !== dir) { showItem(f); return manual(`Enterprise may not change files in ${dir}, so the new version was saved here. Close Enterprise and use the new file instead of the old one.`); }
      let target = f, remove = exe;
      if (!path.basename(exe).includes(version)) {
        // A file the person renamed (Enterprise.exe) keeps its name: the running one moves aside.
        const old = exe + '.old';
        await fsp.rm(old, { force: true }).catch(() => { });
        await fsp.rename(exe, old);
        try { await fsp.rename(f, exe); } catch (e) { await fsp.rename(old, exe).catch(() => { }); throw e; }
        target = exe; remove = old;
      }
      const extra = { [REMOVE_ENV]: remove };
      for (const k of ['PORTABLE_EXECUTABLE_FILE', 'PORTABLE_EXECUTABLE_DIR', 'PORTABLE_EXECUTABLE_APP_FILENAME']) extra[k] = undefined;
      await startNew(target, extra);
      return { quit: true };
    },
    async appimage(f) {
      const cur = env.APPIMAGE, dir = path.dirname(cur);
      if (path.dirname(f) !== dir) { showItem(f); return manual(`Enterprise may not change files in ${dir}, so the new version was saved here. Close Enterprise and use the new AppImage instead of the old one.`); }
      await fsp.chmod(f, 0o755);
      let target = f;
      // A file named after its version gets the new version's name; a file the person renamed keeps its name.
      if (path.basename(cur).includes(version)) await fsp.rm(cur, { force: true });
      else { await fsp.rename(f, cur); target = cur; }
      const mount = env.APPDIR || '';
      const extra = { APPIMAGE: undefined, APPDIR: undefined, OWD: undefined, ARGV0: undefined };
      if (mount) for (const k of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR', 'PYTHONPATH', 'PERLLIB', 'QT_PLUGIN_PATH']) {
        if (env[k]?.includes(mount)) extra[k] = env[k].split(':').filter((p) => p && !p.startsWith(mount)).join(':') || undefined;
      }
      await startNew(target, extra);
      return { quit: true };
    },
    async deb(f) {
      const pk = [].concat(bin.pkexec).find((p) => exists(p));
      const cmd = exists(bin.aptGet) ? [bin.aptGet, 'install', '-y', f] : [bin.dpkg, '-i', f];
      if (!pk) { await openPath(f); return manual('Your software center opened the update. Install it there, then open Enterprise again.'); }
      set({ note: 'Enter your password when your computer asks for it, to install the update.' });
      const code = await exited(spawn(pk, cmd, { stdio: 'ignore' }));
      if (code === 126 || code === 127) { await openPath(f); return manual('Installing needs your password. Your software center opened the update instead: install it there, then open Enterprise again.'); }
      if (code !== 0) throw new Error(`The package installer stopped with an error (code ${code}). The update was saved in ${f}.`);
      await startNew(execPath);
      return { quit: true };
    },
    async mac(f) {
      const bundle = path.resolve(execPath, '..', '..', '..');
      if (!bundle.endsWith('.app')) return manual('This copy of Enterprise is not an app bundle, so it cannot update itself.');
      if (bundle.includes('/AppTranslocation/')) return manual('Move Enterprise to your Applications folder, open it from there, then update. (macOS runs apps opened from Downloads in a locked copy.)');
      const stage = path.join(path.dirname(bundle), '.enterprise-update');
      try { await fsp.rm(stage, { recursive: true, force: true }); await fsp.mkdir(path.join(stage, 'new'), { recursive: true }); }
      catch { return manual(`Enterprise may not change ${path.dirname(bundle)} (you may need an administrator account). Download the new version and drag it into Applications.`); }
      const code = await exited(spawn(bin.ditto, ['-x', '-k', f, path.join(stage, 'new')], { stdio: 'ignore' }));
      if (code !== 0) throw new Error('The update could not be unpacked.');
      const name = (await fsp.readdir(path.join(stage, 'new'))).find((n) => n.endsWith('.app'));
      const neu = name && path.join(stage, 'new', name);
      const plist = neu ? await fsp.readFile(path.join(neu, 'Contents', 'Info.plist'), 'utf8').catch(() => '') : '';
      if (!plist.includes('app.enterprise.suite')) throw new Error('The downloaded file does not contain Enterprise.');
      await exited(spawn(bin.xattr, ['-dr', 'com.apple.quarantine', neu], { stdio: 'ignore' })).catch(() => { });
      const child = spawn(bin.sh, ['-c', MAC_SWAP], { detached: true, stdio: 'ignore', env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', EP_PID: String(pid), EP_APP: bundle, EP_NEW: neu, EP_STAGE: stage, EP_OPEN: bin.open } });
      await spawned(child); child.unref?.();
      return { quit: true };
    },
  };

  async function install() {
    if (!kind || !installers[kind]) { set({ error: 'This copy of Enterprise cannot update itself. Open the download page to get the new version.' }); return view(); }
    if (st.status !== 'ready' || !file || !exists(file)) { set({ status: st.info ? 'available' : st.status, error: 'Download the update first.' }); return view(); }
    set({ status: 'installing', error: null, note: null });
    try {
      const r = await installers[kind](file, st.info);
      if (r.manual) { set({ status: 'ready', note: r.message }); return view(); }
      set({ note: 'Enterprise is closing to finish the update and opens again by itself.' });
      setTimeout(quit, 300);
    } catch (e) {
      set({ status: 'ready', error: friendly(e) });
    }
    return view();
  }

  function openPage() { openExternal(st.info?.page || RELEASE_PAGE); return view(); }

  return { check, download, cancel, install, openPage, state: view, kind, downloadedFile: () => file };
}

/* ---------- when the new version starts ---------- */
function sleepSync(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

/**
 * Call first thing at start-up. After an update the new version can start while the old one is still closing: wait for
 * it (at most 30 s) so the single-instance lock goes to the new version, then delete the file the update replaced (the
 * old portable .exe, which Windows frees once the old version has closed).
 */
export function finishUpdateHandoff({ env = process.env, timeoutMs = 30000 } = {}) {
  const waitPid = Number(env[WAIT_ENV]) || 0, remove = env[REMOVE_ENV] || '';
  delete env[WAIT_ENV]; delete env[REMOVE_ENV];
  let waited = 0;
  if (waitPid > 0 && waitPid !== process.pid) {
    const t0 = Date.now();
    while (alive(waitPid) && Date.now() - t0 < timeoutMs) sleepSync(100);
    waited = Date.now() - t0;
  }
  let removing = false;
  const exe = env.PORTABLE_EXECUTABLE_FILE;
  if (remove && exe && path.resolve(remove) !== path.resolve(exe) && path.dirname(path.resolve(remove)) === path.dirname(path.resolve(exe)) && /^Enterprise.*(\.exe|\.old)$/i.test(path.basename(remove))) {
    removing = true;
    let tries = 0;
    const attempt = () => { try { fs.rmSync(remove, { force: true }); } catch { if (++tries < 20) setTimeout(attempt, 1500).unref?.(); } };
    attempt();
  }
  return { waited, removing };
}

/** Clear what an update left behind: unfinished downloads, the unpacked macOS update, an old portable .exe. */
export async function cleanupAfterUpdate({ env = process.env, execPath = process.execPath, platform = process.platform, tmpDir = os.tmpdir() } = {}) {
  await fsp.rm(path.join(tmpDir, 'enterprise-update'), { recursive: true, force: true }).catch(() => { });
  const dirs = [];
  if (env.PORTABLE_EXECUTABLE_FILE) dirs.push(path.dirname(env.PORTABLE_EXECUTABLE_FILE));
  if (env.APPIMAGE) dirs.push(path.dirname(env.APPIMAGE));
  for (const d of dirs) {
    for (const n of await fsp.readdir(d).catch(() => [])) if (/^Enterprise-.*\.part$/.test(n)) await fsp.rm(path.join(d, n), { force: true }).catch(() => { });
  }
  if (env.PORTABLE_EXECUTABLE_FILE) await fsp.rm(env.PORTABLE_EXECUTABLE_FILE + '.old', { force: true }).catch(() => { });
  if (platform === 'darwin') {
    const bundle = path.resolve(execPath, '..', '..', '..');
    if (bundle.endsWith('.app')) await fsp.rm(path.join(path.dirname(bundle), '.enterprise-update'), { recursive: true, force: true }).catch(() => { });
  }
}
