// Phones and tablets. Marks <html> with the kind of screen and input Enterprise runs on, so the shell and the apps
// can adapt:
//   is-touch       a finger is the main pointer (phones, tablets)
//   is-compact     a narrow screen or window: app menus and the project move into the ⋯ button
//   is-phone       an upright phone (or a narrow, tall window): one app fills the screen, apps switch from a bar at the bottom
//   is-short       a phone on its side: no status bar
//   is-medium      a tablet or a mid-size window (761 to 1100 pixels wide): apps with panels on both sides slide the
//                  left one in from the app bar, so the work in the middle keeps its room
//   is-native      the Android app;  is-standalone  installed from the browser as a web app
//   is-ios, is-android
// The same conditions are media queries in base.css, so the layout never waits for this script.
// Also here: a long press opens context menus on iPhone and iPad (Safari sends no contextmenu event; Android does on
// its own), and the back button of the Android app closes the topmost sheet, menu or dialog first.
const root = document.documentElement;
const mq = {
  coarse: matchMedia('(pointer: coarse)'),
  compact: matchMedia('(max-width: 760px)'),
  phone: matchMedia('(max-width: 760px) and (min-height: 501px)'),
  short: matchMedia('(max-height: 500px)'),
  medium: matchMedia('(min-width: 761px) and (max-width: 1100px)'),
  standalone: matchMedia('(display-mode: standalone)'),
};
const ua = navigator.userAgent;

export const device = {
  get touch() { return mq.coarse.matches; },
  get compact() { return mq.compact.matches; },
  get phone() { return mq.phone.matches; },
  get short() { return mq.short.matches; },
  get medium() { return mq.medium.matches; },
  get tablet() { return mq.coarse.matches && !mq.compact.matches; },
  native: !!window.Capacitor?.isNativePlatform?.(),
  ios: /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1),
  android: /Android/.test(ua),
  get standalone() { return mq.standalone.matches || navigator.standalone === true; },
  /** Calls fn(device) whenever the screen changes kind (rotating a phone, resizing a window across a breakpoint). */
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  /** Something the back button should close (a sheet, menu or dialog). Call the returned function once it has closed. */
  overlay(close) { const o = { close }; overlays.push(o); return () => { const i = overlays.indexOf(o); if (i >= 0) overlays.splice(i, 1); }; },
  /** Closes the topmost overlay. Returns false when there was none. */
  back() { const o = overlays.pop(); if (!o) return false; o.close(); return true; },
};

const listeners = new Set();
const overlays = [];

function mark() {
  const on = { 'is-touch': device.touch, 'is-compact': device.compact, 'is-phone': device.phone, 'is-short': device.short, 'is-medium': device.medium, 'is-native': device.native, 'is-standalone': device.standalone, 'is-ios': device.ios, 'is-android': device.android };
  for (const [cls, v] of Object.entries(on)) root.classList.toggle(cls, !!v);
}
mark();
for (const m of Object.values(mq)) m.addEventListener('change', () => { mark(); for (const fn of listeners) { try { fn(device); } catch (e) { console.error(e); } } });

/* A long press opens the context menu on iPhone and iPad. A press that moves (a drag or a scroll) does not. */
if (device.ios) {
  let lp = null, swallow = false;
  const cancel = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
  document.addEventListener('pointerdown', (e) => {
    cancel();
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    if (e.target.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], .cm-editor')) return;
    const { clientX: x, clientY: y, screenX, screenY } = e, target = e.target;
    lp = {
      x, y, timer: setTimeout(() => {
        lp = null;
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, screenX, screenY, button: 2 });
        // When something showed a menu, the tap that ends the press must not also click what is under the finger.
        if (!target.dispatchEvent(ev)) { swallow = true; setTimeout(() => { swallow = false; }, 700); }
      }, 520),
    };
  }, true);
  document.addEventListener('pointermove', (e) => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) cancel(); }, true);
  document.addEventListener('pointerup', cancel, true);
  document.addEventListener('pointercancel', cancel, true);
  document.addEventListener('scroll', cancel, true);
  document.addEventListener('click', (e) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); } }, true);
}
