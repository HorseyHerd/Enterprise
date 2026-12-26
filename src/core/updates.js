// Enterprise updates. On the desktop the app's main process checks the public GitHub releases, downloads the update,
// verifies its checksum and installs it (desktop/updater.js). On Android the page checks GitHub itself and the browser
// downloads the new APK. Only the Home page shows the update icon (src/core/update-ui.js); Settings → About has the
// on/off switch and "Check now".
import { platform } from './platform.js';
import { settings } from './settings.js';
import { bus } from './bus.js';
import { native } from './native.js';
import { pickUpdate, compareVersions, RELEASES_API, RELEASE_PAGE } from './update-logic.js';

const B = platform.desktop?.updates || null;
const ANDROID = !B && native.available && native.platform === 'android';
const FIRST_CHECK_MS = 12000, EVERY_MS = 6 * 3600 * 1000;

let state = { status: 'idle', kind: ANDROID ? 'android' : null, current: platform.version, update: null, received: 0, total: 0, error: null, note: null, checkedAt: 0, latest: null };
let started = false, timer = null;
const emit = () => bus.emit('updates:changed', state);
const take = (s) => { if (s) { state = { ...state, ...s }; emit(); } return state; };

/* Android: the page asks GitHub (its API allows that from any page) and the browser downloads the APK. */
async function androidCheck() {
  take({ status: 'checking', error: null });
  try {
    const res = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit' });
    if (res.status === 403 || res.status === 429) throw new Error('GitHub is limiting update checks from this network right now. Try again in an hour.');
    if (!res.ok) throw new Error(`GitHub answered ${res.status} to the update check. Try again later.`);
    const releases = await res.json();
    const u = pickUpdate(releases, { current: state.current, kind: 'android' });
    // Builds signed with a key made for that build alone cannot be installed over: their release notes say so.
    const mine = releases.find((r) => String(r.tag_name || '').replace(/^v/, '') === state.current);
    const reinstall = /signed with a key made for it alone/i.test(mine?.body || '');
    return take({
      status: u.available ? 'available' : 'none', checkedAt: Date.now(), latest: u.available ? u.version : (u.latest || state.current),
      update: u.available ? { version: u.version, prerelease: u.prerelease, notes: u.notes, page: u.page, published: u.published, canInstall: !!u.asset, size: u.asset?.size || 0, url: u.asset?.url || null, reinstall } : null,
    });
  } catch (e) {
    return take({ status: 'error', checkedAt: Date.now(), error: /fetch|network/i.test(e?.message || '') ? 'Enterprise could not reach GitHub. Check your internet connection and try again.' : (e?.message || String(e)) });
  }
}

export const updates = {
  /** Whether this copy of Enterprise can check for updates (the desktop app and the Android app). */
  get supported() { return !!B || ANDROID; },
  get state() { return state; },
  /** Check automatically (at start and every few hours). */
  auto: () => settings.get('updates.auto', true) !== false,
  setAuto(on) {
    settings.set('updates.auto', !!on);
    if (on) this.check();
    else if (!['downloading', 'installing'].includes(state.status)) take({ update: null, status: 'idle' });
    else emit();
  },
  skipped: () => settings.get('updates.skip', ''),
  skip(version) { settings.set('updates.skip', version || ''); emit(); },
  /** Whether Home shows the update icon. */
  showIcon() {
    const u = state.update; if (!u) return false;
    if (['downloading', 'ready', 'installing'].includes(state.status)) return true;
    return u.version !== this.skipped();
  },
  async check({ manual = false } = {}) {
    if (!this.supported || (!manual && !this.auto())) return state;
    if (['checking', 'downloading', 'installing'].includes(state.status)) return state;
    if (manual && state.update?.version === this.skipped()) this.skip('');
    if (ANDROID) return androidCheck();
    try { return take(await B.check()); } catch (e) { return take({ status: 'error', error: e?.message || String(e) }); }
  },
  /** Download, verify and install (desktop), or download the APK (Android). */
  async update() {
    const u = state.update; if (!u) return state;
    if (ANDROID) { platform.openExternal(u.url || u.page || RELEASE_PAGE); return state; }
    if (!u.canInstall) { B.openPage(); return state; }
    let s = take(await B.download());
    if (s.status !== 'ready') return s;
    try { const { project } = await import('./project.js'); await project.save(); } catch { }
    s = take(await B.install());
    return s;
  },
  cancel() { if (B) B.cancel().then(take).catch(() => { }); },
  openPage() { if (B) B.openPage(); else platform.openExternal(state.update?.page || RELEASE_PAGE); },
  /** Start checking: called once at start-up. */
  start() {
    if (started || !this.supported) return; started = true;
    if (B) {
      B.onState?.((s) => take(s));
      B.state?.().then((s) => { if (s && s.status !== 'idle') take(s); }).catch(() => { });
    }
    if (ANDROID && native.has('App')) {
      native.call('App', 'getInfo').then((i) => { if (i?.version) { platform.version = i.version; take({ current: i.version }); } }).catch(() => { });
    }
    const tick = () => { if (this.auto() && platform.online) this.check(); };
    setTimeout(tick, FIRST_CHECK_MS);
    timer = setInterval(tick, EVERY_MS);
  },
  stop() { clearInterval(timer); timer = null; },
};

/** After an update: say once that Enterprise was updated, with a link to what's new. */
export function updatedSince() {
  const now = platform.version, last = settings.get('app.lastVersion', '');
  if (!/^\d/.test(now || '')) return null;
  if (last !== now) settings.set('app.lastVersion', now);
  return last && compareVersions(now, last) > 0 ? { from: last, to: now, page: RELEASE_PAGE + 'tag/v' + now } : null;
}
