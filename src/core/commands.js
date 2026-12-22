// Command registry, keyboard shortcuts, and the command palette (Ctrl/Cmd+K).
import { h, clear, isMac, kbd, isTyping, escapeHtml } from './dom.js';
import { icon } from './icons.js';
import { bus } from './bus.js';

const cmds = new Map();
const resolvers = new Set(); // natural-language resolvers (offline assistant) -> [{title, run, icon, score}]
let contextApp = () => null;

export const commands = {
  /** cmd: {id, title, app (appId|null for global), icon, keywords, shortcut, run(arg), when(), category, hidden} */
  register(cmd) { cmds.set(cmd.id, cmd); return () => cmds.delete(cmd.id); },
  registerMany(list) { const offs = list.map((c) => commands.register(c)); return () => offs.forEach((f) => f()); },
  get(id) { return cmds.get(id); },
  run(id, arg) { const c = cmds.get(id); if (c && (!c.when || c.when())) return c.run(arg); },
  available() { const app = contextApp(); return [...cmds.values()].filter((c) => (!c.app || c.app === app) && (!c.when || c.when())); },
  setContext(fn) { contextApp = fn; },
  /** The app you are working in (its id), or null. */
  currentApp: () => contextApp(),
  addResolver(fn) { resolvers.add(fn); return () => resolvers.delete(fn); },
  openPalette: (q) => openPalette(q),
};

/* ---------- Shortcuts ---------- */
function normShortcut(s) {
  return s.split('+').map((p) => p.trim().toLowerCase()).map((p) => (p === 'cmd' || p === 'meta' ? 'ctrl' : p === 'option' ? 'alt' : p)).sort().join('+');
}
function eventCombo(e) {
  const parts = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  let k = e.key.toLowerCase();
  if (k === ' ') k = 'space'; if (k === 'escape') k = 'esc';
  if (e.code?.startsWith('Digit')) k = e.code.slice(5);
  if (e.code?.startsWith('Key') && (e.altKey || e.ctrlKey || e.metaKey)) k = e.code.slice(3).toLowerCase();
  if (!['control', 'shift', 'alt', 'meta'].includes(k)) parts.push(k);
  return parts.sort().join('+');
}
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  if (document.querySelector('.modal-backdrop:not(.closing), .palette-backdrop')) return;
  const combo = eventCombo(e);
  const typing = isTyping(e);
  const list = commands.available();
  const app = contextApp();
  // App commands win over global ones.
  list.sort((a, b) => (b.app === app) - (a.app === app));
  for (const c of list) {
    if (!c.shortcut) continue;
    const shortcuts = Array.isArray(c.shortcut) ? c.shortcut : [c.shortcut];
    if (!shortcuts.some((s) => normShortcut(s) === combo)) continue;
    const hasMod = combo.includes('ctrl') || combo.includes('alt');
    if (typing && !hasMod && !c.allowWhileTyping) continue;
    if (typing && c.noWhileTyping) continue;
    e.preventDefault(); e.stopPropagation();
    c.run(); return;
  }
});

/* ---------- Fuzzy matching ---------- */
export function fuzzyScore(query, text) {
  if (!query) return 1;
  query = query.toLowerCase(); text = text.toLowerCase();
  if (text === query) return 1000;
  if (text.startsWith(query)) return 600 - text.length;
  const idx = text.indexOf(query);
  if (idx >= 0) return 400 - idx - text.length * 0.5 + (text[idx - 1] === ' ' ? 100 : 0);
  // word-initial and subsequence match
  let ti = 0, score = 0, streak = 0;
  for (const ch of query) {
    const found = text.indexOf(ch, ti);
    if (found < 0) return 0;
    streak = found === ti ? streak + 1 : 0;
    score += 10 + streak * 5 + (found === 0 || text[found - 1] === ' ' ? 15 : 0);
    ti = found + 1;
  }
  return score - text.length * 0.3;
}

/* ---------- Palette ---------- */
let paletteOpen = false;
function openPalette(initial = '') {
  if (paletteOpen) return; paletteOpen = true;
  const input = h('input.palette-input', { placeholder: 'Search apps and commands, or ask AI anything…', value: initial, spellcheck: false });
  const list = h('div.palette-list', { role: 'listbox' });
  const box = h('div.palette', h('div.palette-search', icon('search', 18), input, h('kbd', 'Esc')), list,
    h('div.palette-foot', h('span', h('kbd', '↑↓'), ' navigate'), h('span', h('kbd', '↵'), ' run'), h('span', h('kbd', kbd('Ctrl+J')), ' AI panel')));
  const back = h('div.palette-backdrop', { onpointerdown: (e) => { if (e.target === back) close(); } }, box);
  document.body.appendChild(back);
  let items = [], sel = 0;
  const close = () => { paletteOpen = false; back.remove(); };

  const render = async () => {
    const q = input.value.trim(); const app = contextApp();
    let scored = commands.available().filter((c) => !c.hidden).map((c) => {
      const text = c.title + ' ' + (c.keywords || []).join(' ') + ' ' + (c.category || '');
      let s = Math.max(fuzzyScore(q, c.title) * 1.2, fuzzyScore(q, text));
      if (c.app && c.app === app) s += q ? 25 : 50;
      if (c.category === 'Apps') s += q ? 0 : 30;
      return { c, s };
    }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 40);
    items = scored.map(({ c }) => ({ title: c.title, icon: c.icon || 'circle-dot', hint: c.category || '', shortcut: c.shortcut, run: () => c.run() }));
    // Offline natural-language understanding
    if (q.length > 2) {
      for (const r of resolvers) {
        try { const extra = await r(q, app); if (extra?.length) items.unshift(...extra.slice(0, 3).map((x) => ({ ...x, hint: x.hint || 'Assistant', nl: true }))); } catch (e) { console.warn(e); }
      }
      items.push({ title: `Ask AI: “${q}”`, icon: 'sparkles', hint: 'AI', run: () => bus.emit('ai:ask', q), ask: true });
    }
    // de-dup
    const seen = new Set(); items = items.filter((i) => { const k = i.title; if (seen.has(k)) return false; seen.add(k); return true; });
    sel = 0; paint();
  };
  const paint = () => {
    clear(list);
    if (!items.length) list.appendChild(h('div.palette-empty', 'No matches. Press Enter to ask AI.'));
    items.forEach((it, i) => {
      const row = h('div', { class: 'palette-item' + (i === sel ? ' sel' : '') + (it.ask ? ' ask' : ''), role: 'option', onmouseenter: () => { sel = i; for (const r of list.children) r.classList.remove('sel'); row.classList.add('sel'); }, onclick: () => { close(); it.run(); } },
        icon(it.icon, 16), h('span.palette-title', it.title), h('span.palette-hint', it.hint), it.shortcut ? h('kbd', kbd(Array.isArray(it.shortcut) ? it.shortcut[0] : it.shortcut)) : null);
      list.appendChild(row);
    });
    list.children[sel]?.scrollIntoView?.({ block: 'nearest' });
  };
  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = items[sel]; close(); if (it) it.run(); else if (input.value.trim()) bus.emit('ai:ask', input.value.trim()); }
  });
  render(); setTimeout(() => { input.focus(); input.select(); }, 10);
}
