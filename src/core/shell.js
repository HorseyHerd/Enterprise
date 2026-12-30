// The Enterprise workstation: dock, app bar, instant app switching and hand-off between apps.
import { h, clear, debounce, kbd, fmtDate, injectCSS } from './dom.js';
import { icon } from './icons.js';
import { button, iconBtn, dropdown, toast, modal, ask, confirmDialog, loadingBlock, tabs, spinner, closeMenus } from './ui.js';
import { bus } from './bus.js';
import { project } from './project.js';
import { commands } from './commands.js';
import { settings } from './settings.js';
import { platform } from './platform.js';
import { device } from './device.js';
import { native } from './native.js';
import { APPS, appById } from '../apps/registry.js';
import './learn.js'; // quick questions: starts its quiet period when Enterprise starts

const instances = new Map();   // appId -> instance
const loading = new Map();     // appId -> promise
let current = null;
let els = {};

export const shell = {
  get current() { return current; },
  instance: (id) => instances.get(id),
  apps: APPS,

  mount(root) {
    els.dock = h('nav.dock', { 'aria-label': 'Apps' });
    els.appIcon = h('span.app-badge-icon');
    els.appName = h('span.app-badge-name');
    els.menubar = h('nav.menubar');
    els.center = h('div.appbar-center');
    els.sendBtn = button({ icon: 'share-2', label: 'Send to', variant: 'subtle', size: 'sm', title: 'Carry this work into another app', cls: 'appbar-send', onClick: (e) => openSendMenu(e.currentTarget) });
    els.projectBtn = h('button.project-chip', { type: 'button', onclick: (e) => openProjectMenu(e.currentTarget), dataset: { tip: 'Project' } }, icon('folder', 15), h('span.project-name'), h('span.save-dot'));
    els.aiBtn = button({ icon: 'sparkles', label: 'AI', variant: 'subtle', size: 'sm', title: 'AI assistant', kbd: 'Ctrl+J', cls: 'appbar-ai', onClick: () => shell.toggleAI() });
    // Narrow screens: the app's menus, search, Send to and the project live behind ⋯; touch screens get undo and redo buttons.
    els.undoBtn = iconBtn('undo-2', 'Undo', () => instances.get(current)?.undo?.(), { size: 'sm', cls: 'appbar-undo' });
    els.redoBtn = iconBtn('redo-2', 'Redo', () => instances.get(current)?.redo?.(), { size: 'sm', cls: 'appbar-undo' });
    els.moreBtn = iconBtn('ellipsis', 'Menu', (e) => openMoreMenu(e.currentTarget), { size: 'sm', cls: 'appbar-more' });
    els.drawerBtns = h('div.appbar-drawers'); // phones: one button per side panel of the app
    els.searchBtn = h('button.search-chip', { type: 'button', onclick: () => commands.openPalette() }, icon('search', 14), h('span', 'Search or ask…'), h('kbd', kbd('Ctrl+K')));
    els.appbar = h('header.appbar',
      h('div.appbar-left', h('div.app-badge', { onclick: () => { if (device.compact) openAppSwitcher(); } }, els.appIcon, els.appName), els.menubar),
      els.center,
      h('div.appbar-right', els.searchBtn, els.sendBtn, els.projectBtn, els.drawerBtns, els.undoBtn, els.redoBtn, els.moreBtn, els.aiBtn));
    els.host = h('div.host');
    els.statusLeft = h('div.status-left');
    els.statusApp = h('span.status-app');
    els.saveState = h('span.status-item');
    els.aiState = h('button.status-item.status-btn', { type: 'button', onclick: () => shell.openSettings('ai') });
    els.platformState = h('span.status-item', { dataset: { tip: platform.describe() } });
    els.status = h('footer.statusbar', els.statusLeft, h('div.status-right', els.saveState, els.aiState, els.platformState));
    els.main = h('div.main', els.appbar, els.host, els.status);
    els.aiPanel = h('aside.aipanel', { 'aria-label': 'AI assistant' });
    els.root = h('div.ws', els.dock, els.main, els.aiPanel);
    root.appendChild(els.root);

    renderDock();
    updateProjectChip();
    setTimeout(() => { if (softwareRendering()) document.documentElement.classList.add('soft-gpu'); }, 0);
    els.platformState.append(icon(platform.kind === 'desktop' ? 'monitor' : platform.kind === 'browser' ? 'server' : 'globe', 13), h('span', { desktop: 'Desktop', browser: 'Local service', web: 'Limited mode' }[platform.kind]));
    bus.on('project:dirty', () => setSave('dirty'));
    bus.on('project:saving', () => setSave('saving'));
    bus.on('project:saved', () => setSave('saved'));
    bus.on('project:open', () => { updateProjectChip(); for (const [id, inst] of instances) inst.onProject?.(project.current); });
    bus.on('project:renamed', updateProjectChip);
    bus.on('toast', (t) => toast(t.message, t));
    bus.on('ai:status', (s) => setAIState(s));
    setSave('saved');
    if (settings.get('ai.panelOpen') && innerWidth > 1100) shell.toggleAI(true);
    registerGlobalCommands();
    commands.setContext(() => current);
    device.onChange(() => { renderDock(); scanDrawers(); if (device.phone && els.root.classList.contains('ai-open')) trackAIBack(true); });
    // The Android app's back button: close what is on top, then the assistant, then go Home, then leave.
    if (native.has('App')) native.listen('App', 'backButton', () => {
      if (device.back()) return;
      if (els.root.classList.contains('ai-open') && (device.phone || innerWidth <= 1100)) { shell.toggleAI(false); return; }
      if (current !== 'home') { shell.open('home'); return; }
      native.call('App', 'minimizeApp').catch(() => native.call('App', 'exitApp').catch(() => { }));
    });
    window.addEventListener('hashchange', () => { const id = appById(location.hash.slice(1))?.id; if (id && id !== current) shell.open(id); });
  },

  /** Open (and lazily create) an app. payload is passed to instance.receive(). */
  async open(id, payload) {
    const def = appById(id); if (!def) return; id = def.id; // names like #music resolve to the app's id
    closeMenus();
    let inst = instances.get(id);
    if (!inst) {
      const view = h('section.app-view', { dataset: { app: id } }, loadingBlock('Opening ' + def.name + '…'));
      els.host.appendChild(view);
      showView(id, def);
      if (!loading.has(id)) loading.set(id, createApp(def, view));
      try { inst = await loading.get(id); }
      catch (e) {
        console.error(e); loading.delete(id); const gl = /WebGL/i.test(String(e?.message || e)); clear(view).append(h('div.app-error', icon('circle-alert', 28), h('h3', 'Could not open ' + def.name), gl ? h('p', { style: 'max-width:520px;line-height:1.5' }, def.name + ' needs 3D graphics (WebGL), and this computer did not allow it right now. Updating your graphics driver usually fixes this. If you use a virtual machine or remote desktop, turn on 3D acceleration there, then try again.') : null, h('pre', String(e?.stack || e)), button({ label: 'Try again', variant: 'primary', onClick: () => { view.remove(); shell.open(id, payload); } })));
        return;
      }
      if (current !== id) { if (payload) inst.receive?.(payload); return inst; }
    } else showView(id, def);
    renderMenus(inst, def);
    els.root.classList.toggle('has-undo', !!inst.undo);
    els.center.replaceChildren(...(inst.headerCenter ? [inst.headerCenter] : []));
    els.sendBtn.style.display = inst.sendTargets ? '' : 'none';
    inst.onShow?.();
    if (payload) await inst.receive?.(payload);
    updateStatusText(inst);
    scanDrawers();
    bus.emit('app:shown', id);
    return inst;
  },

  /** Hand work to another app ("everything carries over"). */
  async send(toId, payload) {
    toId = appById(toId)?.id || toId;
    const inst = await shell.open(toId);
    if (inst && current === toId && payload) await inst.receive?.(payload);
    return inst;
  },

  setStatus(appId, text) { const inst = instances.get(appId); if (inst) inst._status = text; if (appId === current) els.statusApp.textContent = text || ''; },

  refreshMenus() { const inst = instances.get(current); if (inst) renderMenus(inst, appById(current)); scanDrawers(); },
  /** Apps call this after adding or removing a side panel, so phones get the right drawer buttons. */
  refreshPanels: () => scanDrawers(),

  async toggleAI(force) {
    const open = force ?? !els.root.classList.contains('ai-open');
    els.root.classList.toggle('ai-open', open);
    trackAIBack(open && (device.phone || innerWidth <= 1100));
    if (!device.compact) settings.set('ai.panelOpen', open);
    els.aiBtn.classList.toggle('active', open);
    if (open && !els.aiPanel.dataset.ready) {
      els.aiPanel.dataset.ready = '1'; els.aiPanel.append(loadingBlock('Starting assistant…'));
      const { mountPanel } = await import('../ai/panel.js');
      clear(els.aiPanel); mountPanel(els.aiPanel, shell);
    }
    bus.emit('ai:panel', open);
    setTimeout(() => window.dispatchEvent(new Event('resize')), 220);
  },

  async openSettings(tab = 'general') { const { openSettings } = await import('./settings-ui.js'); openSettings(tab); },
  openProjects: () => openProjectsDialog(),
  context() { const inst = instances.get(current); const def = appById(current); return { app: current, appName: def?.name, text: inst?.getContext?.() || '' }; },
};

/* Phones: an app's side panels (.app-side, or any element marked data-drawer="left|right|bottom") slide in over the
   app from a button in the app bar. data-drawer-label and data-drawer-icon name the button; data-drawer="off" keeps a
   panel where it is. The list follows the app as it changes (a start screen turning into an editor, say).
   Tablets and mid-size windows: when an app shows panels on both sides, the left ones slide in the same way (marked
   .as-drawer) and the right ones stay; a panel marked data-drawer-medium slides in there too, whichever side it is on. */
let drawer = null; // { panel, scrim, btn, backDone }
let drawerPanels = [], drawerWatch = null, drawerTimer = 0;
function scanDrawers() {
  const view = els.host.querySelector('.app-view.active');
  const mode = !view ? null : device.phone ? 'phone' : device.medium ? 'medium' : null;
  const sideOf = (p) => p.dataset.drawer || (p.classList.contains('right') ? 'right' : 'left');
  let panels = !mode ? [] : [...view.querySelectorAll('.app-side, [data-drawer]')]
    .filter((p) => p.dataset.drawer !== 'off' && !p.parentElement.closest('.app-side, [data-drawer]:not([data-drawer="off"])') && getComputedStyle(p).display !== 'none');
  // Medium: the left panel of an app with panels on both sides, and any panel marked data-drawer-medium.
  if (mode === 'medium') { const both = panels.some((p) => sideOf(p) === 'right'); panels = panels.filter((p) => p.dataset.drawerMedium != null || (both && sideOf(p) === 'left')); }
  for (const p of els.host.querySelectorAll('.as-drawer')) if (mode !== 'medium' || !panels.includes(p)) p.classList.remove('as-drawer', 'as-drawer-right');
  if (mode === 'medium') for (const p of panels) { p.classList.add('as-drawer'); p.classList.toggle('as-drawer-right', sideOf(p) === 'right'); }
  if (drawer && !panels.includes(drawer.panel)) closeDrawer();
  if (panels.length !== drawerPanels.length || panels.some((p, i) => p !== drawerPanels[i])) {
    drawerPanels = panels;
    clear(els.drawerBtns);
    for (const p of panels) {
      const side = sideOf(p);
      const label = p.dataset.drawerLabel || (side === 'left' ? 'Panel' : side === 'bottom' ? 'More' : 'Properties');
      const b = iconBtn(p.dataset.drawerIcon || 'panel-' + side, label, () => toggleDrawer(p, b), { size: 'sm', cls: 'appbar-drawer' + (drawer?.panel === p ? ' active' : '') });
      if (drawer?.panel === p) drawer.btn = b;
      els.drawerBtns.append(b);
    }
  }
  drawerWatch?.disconnect(); drawerWatch = null;
  if (view && mode) {
    drawerWatch = new MutationObserver(() => { clearTimeout(drawerTimer); drawerTimer = setTimeout(scanDrawers, 200); });
    drawerWatch.observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'data-drawer'] });
  }
}
function toggleDrawer(panel, btn) {
  if (drawer?.panel === panel) { closeDrawer(); return; }
  closeDrawer();
  const scrim = h('div.drawer-scrim', { onclick: () => closeDrawer() });
  panel.before(scrim); panel.classList.add('drawer-open'); btn?.classList.add('active');
  const d = { panel, scrim, btn, backDone: null };
  d.backDone = device.overlay(() => { d.backDone = null; if (drawer === d) closeDrawer(); });
  drawer = d;
}
function closeDrawer() {
  if (!drawer) return;
  const d = drawer; drawer = null;
  d.panel.classList.remove('drawer-open'); d.scrim.remove(); d.btn?.classList.remove('active'); d.backDone?.();
}

let aiBackDone = null;
function trackAIBack(on) { aiBackDone?.(); aiBackDone = on ? device.overlay(() => { aiBackDone = null; shell.toggleAI(false); }) : null; }

async function createApp(def, view) {
  const mod = await def.load();
  const ctx = {
    id: def.id, def, shell, project, bus, commands, settings, platform,
    setStatus: (t) => shell.setStatus(def.id, t),
    refreshMenus: () => { if (current === def.id) shell.refreshMenus(); },
    toast,
  };
  const inst = (await mod.default(ctx)) || {};
  clear(view);
  if (inst.el) view.appendChild(inst.el);
  instances.set(def.id, inst);
  if (inst.commands) commands.registerMany(inst.commands.map((c) => ({ ...c, app: def.id, category: c.category || def.short })));
  renderDock();
  return inst;
}

function showView(id, def) {
  const prev = current;
  if (prev && prev !== id) instances.get(prev)?.onHide?.();
  current = id;
  closeDrawer();
  if (id !== 'home') { const r = [id, ...recentApps().filter((x) => x !== id)].slice(0, 8); settings.set('shell.recentApps', r); }
  if (device.phone) renderDock();
  for (const v of els.host.children) v.classList.toggle('active', v.dataset.app === id);
  document.documentElement.style.setProperty('--accent', def.color);
  document.documentElement.style.setProperty('--accent-rgb', hexRgb(def.color));
  clear(els.appIcon).append(icon(def.icon, 16)); els.appName.textContent = def.name;
  els.root.dataset.app = id;
  for (const b of els.dock.querySelectorAll('.dock-item')) b.classList.toggle('active', b.dataset.app === id);
  if (location.hash.slice(1) !== id) history.replaceState(null, '', '#' + id);
  platform.setTitle(def.name + ' · ' + (project.current?.name || 'Enterprise'));
  if (!instances.get(id)) { clear(els.menubar); els.center.replaceChildren(); }
}

function hexRgb(hex) { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`; }

/** Most recently used apps first (Home not counted); a few useful ones until there is a history. */
function recentApps() {
  const known = (settings.get('shell.recentApps') || []).filter((id) => appById(id) && id !== 'home');
  for (const id of ['ai', 'photo', 'writings', 'video']) if (!known.includes(id)) known.push(id);
  return known;
}

/** Phones: Home, the three most recent apps and every app in a sheet. */
function renderTabbar() {
  els.dock.classList.add('tabbar');
  const item = (a, label = a.short) => h('button.dock-item.tab-item', {
    type: 'button', dataset: { app: a.id }, style: { '--c': a.color }, class: a.id === current ? 'active' : '',
    onclick: () => shell.open(a.id),
  }, icon(a.icon, 21), h('span.dock-label', label));
  const recent = recentApps().filter((id) => id !== current).slice(0, current && current !== 'home' ? 2 : 3);
  const shown = [appById('home'), ...(current && current !== 'home' ? [appById(current)] : []), ...recent.map(appById)];
  els.dock.append(...shown.map((a) => item(a)), h('button.dock-item.tab-item', { type: 'button', onclick: () => openAppSwitcher() }, icon('layout-grid', 21), h('span.dock-label', 'Apps')));
}

/** Every app as a grid of tiles, plus Projects and Settings (phones, and the app name on narrow screens). */
function openAppSwitcher() {
  let m = null;
  const go = (fn) => { m?.close(); fn(); };
  const tile = (a) => h('button.switch-tile', { type: 'button', class: a.id === current ? 'on' : '', style: { '--c': a.color }, onclick: () => go(() => shell.open(a.id)) },
    h('span.switch-icon', icon(a.icon, 24)), h('span.switch-name', a.short));
  const body = h('div.switcher',
    h('div.switch-grid', APPS.map(tile)),
    h('div.switch-foot',
      button({ icon: 'folder', label: 'Projects', onClick: () => go(() => openProjectsDialog()) }),
      button({ icon: 'settings', label: 'Settings', onClick: () => go(() => shell.openSettings()) })));
  m = modal({ title: 'Apps', body, cls: 'switcher-modal', width: 560 });
}

function renderDock() {
  clear(els.dock); els.dock.classList.remove('tabbar');
  if (device.phone) return renderTabbar();
  els.dock.append(h('button.dock-logo', { type: 'button', onclick: () => shell.open('home'), dataset: { tip: 'Enterprise' } }, icon('enterprise', 22)));
  const list = h('div.dock-apps');
  let lastGroup = 'top';
  for (const a of APPS) {
    if (a.id === 'home') continue;
    if (a.group !== lastGroup) { list.append(h('div.dock-sep')); lastGroup = a.group; }
    list.append(h('button.dock-item', {
      type: 'button', dataset: { app: a.id, tip: a.name }, style: { '--c': a.color }, class: (a.id === current ? 'active ' : '') + (instances.has(a.id) ? 'running' : ''),
      onclick: () => shell.open(a.id), oncontextmenu: (e) => { e.preventDefault(); },
    }, icon(a.icon, 20), h('span.dock-label', a.short)));
  }
  els.dock.append(list, h('div.dock-bottom',
    h('button.dock-item', { type: 'button', dataset: { tip: 'Projects' }, onclick: () => openProjectsDialog() }, icon('folder', 19), h('span.dock-label', 'Projects')),
    h('button.dock-item', { type: 'button', dataset: { tip: 'Settings  ' + kbd('Ctrl+,') }, onclick: () => shell.openSettings() }, icon('settings', 19), h('span.dock-label', 'Settings'))));
  requestAnimationFrame(fitDock);
}
/** When the window is too short for every app, the dock gets tighter, then shows icons only (names stay in the tooltips). */
function fitDock() {
  const d = els.dock, list = d?.querySelector('.dock-apps'); if (!list || getComputedStyle(d).flexDirection === 'row') return;
  d.classList.remove('compact', 'icons');
  if (list.scrollHeight > list.clientHeight + 1) d.classList.add('compact');
  if (list.scrollHeight > list.clientHeight + 1) d.classList.add('icons');
}
window.addEventListener('resize', () => requestAnimationFrame(fitDock));

function renderMenus(inst, def) {
  clear(els.menubar);
  const items = (m) => (typeof m.items === 'function' ? m.items() : m.items);
  const btns = menusFor(inst).map((m) => { const b = h('button.menubar-item', { type: 'button', onclick: (e) => dropdown(e.currentTarget, items(m), { minWidth: 230 }) }, m.label); b._menu = m; return b; });
  // Menus that do not fit move into a "more" menu at the end instead of crowding together.
  const more = h('button.menubar-item.menubar-more', { type: 'button', hidden: true, 'aria-label': 'More menus', dataset: { tip: 'More menus' },
    onclick: (e) => dropdown(e.currentTarget, btns.filter((b) => b.hidden).map((b) => ({ label: b._menu.label, submenu: () => items(b._menu) })), { minWidth: 200 }) }, icon('chevrons-right', 15));
  els.menubar.append(...btns, more);
  fitMenus();
}
function fitMenus() {
  const bar = els.menubar; const more = bar?.querySelector('.menubar-more'); if (!more) return;
  if (!fitMenus.ro && bar.parentElement) { fitMenus.ro = new ResizeObserver(() => requestAnimationFrame(fitMenus)); fitMenus.ro.observe(bar.parentElement); } // the space beside the app name, not the menus themselves
  const btns = [...bar.children].filter((b) => b !== more); btns.forEach((b) => { b.hidden = false; }); more.hidden = true; bar.classList.remove('tight');
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  if (!bar.clientWidth || !over()) return;
  bar.classList.add('tight'); if (!over()) return; // closer together first
  more.hidden = false;
  for (let i = btns.length - 1; i > 0 && over(); i--) btns[i].hidden = true;
}


/** The app's menus, with the standard Edit items added. */
function menusFor(inst) {
  const menus = [...(typeof inst.menus === 'function' ? inst.menus() : inst.menus || [])];
  // Standard Edit menu items if the app supports undo.
  if (inst.undo && !menus.some((m) => m.label === 'Edit')) menus.splice(1, 0, { label: 'Edit', items: [{ label: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', onClick: () => inst.undo() }, { label: 'Redo', icon: 'redo-2', shortcut: 'Ctrl+Shift+Z', onClick: () => inst.redo?.() }] });
  // Invert selection: every app that selects things offers it in the same place, with the same key.
  if (inst.invertSelection) {
    const at = Math.max(menus.findIndex((m) => m.label === 'Select'), menus.findIndex((m) => m.label === 'Edit'));
    const item = { label: 'Invert selection', icon: 'contrast', shortcut: 'Ctrl+Shift+I', onClick: () => inst.invertSelection() };
    const listed = (its) => its.some((it) => it && typeof it === 'object' && /invert|inverse/i.test(it.label || ''));
    if (at >= 0) { const base = menus[at].items; menus[at] = { ...menus[at], items: () => { const its = typeof base === 'function' ? base() : base; return listed(its) ? its : [...its, '-', item]; } }; }
    else menus.splice(1, 0, { label: 'Edit', items: [item] });
  }
  return menus;
}

/** ⋯ on narrow screens: search, Send to, the project, the app's menus and settings. */
function openMoreMenu(anchor) {
  const inst = instances.get(current); const def = appById(current);
  const targets = inst?.sendTargets?.() || [];
  const MENU_ICONS = { File: 'file', Edit: 'pencil', View: 'eye', Insert: 'plus', Select: 'square-dashed-mouse-pointer', Layer: 'layers', Image: 'image', Format: 'type', Tools: 'hammer', Export: 'download', Help: 'circle-help', AI: 'sparkles' };
  dropdown(anchor, [
    { label: 'Search or ask…', icon: 'search', onClick: () => commands.openPalette() },
    targets.length ? { label: 'Send to', icon: 'share-2', submenu: () => sendItems() } : null,
    { label: project.current?.name || 'Project', hint: 'Project', icon: 'folder', submenu: () => projectItems() },
    '-',
    ...(inst ? menusFor(inst) : []).map((m) => ({ label: m.label, icon: MENU_ICONS[m.label] || 'list', submenu: m.items })),
    '-',
    { label: 'Settings', icon: 'settings', onClick: () => shell.openSettings() },
  ], { minWidth: 260, alignRight: true, title: def?.name });
}

function updateStatusText(inst) { els.statusApp.textContent = inst?._status || ''; clear(els.statusLeft).append(els.statusApp); }

function setSave(state) {
  clear(els.saveState);
  if (state === 'saving') els.saveState.append(spinner(11), h('span', 'Saving…'));
  else if (state === 'dirty') els.saveState.append(icon('circle-dot', 12), h('span', 'Edited'));
  else els.saveState.append(icon('check', 12), h('span', 'Saved'));
  els.projectBtn.classList.toggle('dirty', state !== 'saved');
}
function setAIState(s) {
  clear(els.aiState).append(icon(s?.local ? 'cpu' : s?.ready ? 'sparkles' : 'circle-dashed', 12), h('span', s?.label || 'AI: not set up'));
  els.aiState.dataset.tip = s?.tip || 'Click to set up AI';
}

function updateProjectChip() { els.projectBtn.querySelector('.project-name').textContent = project.current?.name || 'Project'; if (current) platform.setTitle(appById(current).name + ' · ' + project.current?.name); }

/* ---------- Send to (hand-off) ---------- */
function sendItems() {
  const inst = instances.get(current); const targets = inst?.sendTargets?.() || [];
  return [{ header: 'Carry your work into…' }, ...targets.map((t) => {
    const d = appById(t.app);
    return { label: t.label, icon: d?.icon || 'share-2', hint: d?.short, onClick: () => t.run() };
  })];
}
function openSendMenu(anchor) {
  const inst = instances.get(current);
  if (!inst?.sendTargets?.()?.length) { toast('Nothing to send from here yet.'); return; }
  dropdown(anchor, sendItems(), { minWidth: 300, alignRight: true });
}

/* ---------- Projects ---------- */
function openProjectMenu(anchor) { dropdown(anchor, projectItems(), { minWidth: 250, alignRight: true }); }
function projectItems() {
  return [
    { header: project.current.name },
    { label: 'Rename project…', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename project', value: project.current.name }); if (n?.trim()) project.rename(n.trim()); } },
    { label: 'Save now', icon: 'save', shortcut: 'Ctrl+S', onClick: () => project.save().then(() => toast('Project saved', { kind: 'ok' })) },
    '-',
    { label: 'New project', icon: 'folder-plus', onClick: () => newProject() },
    { label: 'All projects…', icon: 'folder-open', shortcut: 'Ctrl+O', onClick: () => openProjectsDialog() },
    '-',
    { label: 'Export project file…', icon: 'download', onClick: () => exportProject() },
    { label: 'Import project file…', icon: 'upload', onClick: () => importProject() },
  ];
}
async function newProject() { const n = await ask({ title: 'New project', value: 'Untitled Project', okLabel: 'Create' }); if (n?.trim()) { await project.create(n.trim()); toast('Created “' + n.trim() + '”', { kind: 'ok' }); } }
/** True when the page is drawn without GPU acceleration, where blur and other costly effects should be off. */
function softwareRendering() {
  try {
    const gl = document.createElement('canvas').getContext('webgl'); if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|lavapipe|software|basic render/i.test(name);
  } catch { return false; }
}
async function exportProject() { const blob = await project.exportZip(); await platform.download(blob, project.current.name.replace(/[^\w\- ]+/g, '') + '.enterprise', { filters: [{ name: 'Enterprise project', extensions: ['enterprise'] }] }); }
async function importProject() {
  const [f] = await platform.openFiles({ accept: '.enterprise,.zip' }); if (!f) return;
  try { await project.importZip(f); toast('Imported “' + project.current.name + '”', { kind: 'ok' }); } catch (e) { toast(e.message, { kind: 'error' }); }
}
async function openProjectsDialog() {
  const list = h('div.project-grid');
  const render = async () => {
    clear(list);
    const items = await project.list();
    list.append(h('button.project-card.new', { type: 'button', onclick: () => { m.close(); newProject(); } }, icon('plus', 22), h('span', 'New project')));
    for (const p of items) {
      list.append(h('div', { class: 'project-card' + (p.id === project.current.id ? ' current' : ''), onclick: async (e) => { if (e.target.closest('button')) return; m.close(); await project.open(p.id); toast('Opened “' + p.name + '”'); } },
        h('div.project-thumb', p.thumb ? h('img', { src: p.thumb, alt: '' }) : icon('folder', 26)),
        h('div.project-meta', h('div.project-title', p.name), h('div.muted.small', fmtDate(p.modified) + ' · ' + p.assets + ' media')),
        h('div.project-actions',
          iconBtn('pencil', 'Rename', async () => { const n = await ask({ title: 'Rename project', value: p.name }); if (n?.trim()) { if (p.id === project.current.id) project.rename(n.trim()); else { const { store } = await import('./store.js'); const full = await store.get('projects', p.id); full.name = n.trim(); await store.put('projects', p.id, full); } render(); } }, { size: 'sm' }),
          iconBtn('trash-2', 'Delete', async () => { if (await confirmDialog({ title: 'Delete “' + p.name + '”?', message: 'The project and all of its media will be removed from this computer.', okLabel: 'Delete', danger: true })) { await project.remove(p.id); render(); } }, { size: 'sm' }))));
    }
  };
  const m = modal({ title: 'Projects', width: 760, icon: 'folder', body: h('div.stack', list), actions: [button({ label: 'Import project file…', icon: 'upload', onClick: () => { m.close(); importProject(); } }), { label: 'Done', primary: true }] });
  render();
}

/* ---------- Global commands ---------- */
function registerGlobalCommands() {
  const list = [
    { id: 'palette', title: 'Command palette', icon: 'command', shortcut: 'Ctrl+K', run: () => commands.openPalette(), category: 'General', allowWhileTyping: true },
    { id: 'edit.invert', title: 'Invert selection', icon: 'contrast', keywords: ['select inverse', 'inverse', 'reverse selection', 'everything else', 'select the rest'], shortcut: 'Ctrl+Shift+I', run: () => instances.get(current)?.invertSelection?.(), when: () => !!instances.get(current)?.invertSelection, category: 'Edit' },
    { id: 'ai.toggle', title: 'Toggle AI assistant', icon: 'sparkles', shortcut: 'Ctrl+J', run: () => shell.toggleAI(), category: 'AI', allowWhileTyping: true },
    { id: 'settings', title: 'Settings', icon: 'settings', shortcut: 'Ctrl+,', run: () => shell.openSettings(), category: 'General' },
    { id: 'settings.ai', title: 'Set up AI models and keys', icon: 'key-round', keywords: ['api key', 'openai', 'anthropic', 'claude', 'gemini', 'ollama', 'local model', 'llama'], run: () => shell.openSettings('ai'), category: 'AI' },
    { id: 'project.save', title: 'Save project', icon: 'save', shortcut: 'Ctrl+S', run: () => project.save().then(() => toast('Project saved', { kind: 'ok', ms: 1500 })), category: 'Project', allowWhileTyping: true },
    { id: 'project.open', title: 'Open project…', icon: 'folder-open', shortcut: 'Ctrl+O', run: () => openProjectsDialog(), category: 'Project' },
    { id: 'project.new', title: 'New project', icon: 'folder-plus', run: () => newProject(), category: 'Project' },
    { id: 'project.export', title: 'Export project file', icon: 'download', run: () => exportProject(), category: 'Project' },
    { id: 'project.import', title: 'Import project file', icon: 'upload', run: () => importProject(), category: 'Project' },
    { id: 'theme.toggle', title: 'Toggle light / dark theme', icon: 'sun-moon', run: () => { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; settings.set('theme', t); }, category: 'General' },
    { id: 'undo', title: 'Undo', icon: 'undo-2', shortcut: 'Ctrl+Z', run: () => instances.get(current)?.undo?.(), when: () => !!instances.get(current)?.undo, category: 'Edit', noWhileTyping: true },
    { id: 'redo', title: 'Redo', icon: 'redo-2', shortcut: ['Ctrl+Shift+Z', 'Ctrl+Y'], run: () => instances.get(current)?.redo?.(), when: () => !!instances.get(current)?.redo, category: 'Edit', noWhileTyping: true },
    { id: 'help.shortcuts', title: 'Keyboard shortcuts', icon: 'keyboard', shortcut: 'Ctrl+/', run: () => shell.openSettings('shortcuts'), category: 'Help' },
  ];
  APPS.forEach((a, i) => list.push({ id: 'open.' + a.id, title: 'Open ' + a.name, icon: a.icon, keywords: [a.short, a.desc], shortcut: i >= 1 && i <= 9 ? 'Ctrl+' + i : undefined, run: () => shell.open(a.id), category: 'Apps' }));
  commands.registerMany(list);
}
