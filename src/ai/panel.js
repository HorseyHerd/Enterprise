// The AI assistant panel docked on the right of every app. It knows which app you are in,
// can see what you're working on (when the app shares context) and can act with app tools.
import { h, clear, injectCSS } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { iconBtn, button } from '../core/ui.js';
import { bus } from '../core/bus.js';
import { createConversation, DEFAULT_SYSTEM } from './conversation.js';
import { appById } from '../apps/registry.js';
import { CONV_CSS } from './conv-css.js';

export function mountPanel(root, shell) {
  injectCSS('conv', CONV_CSS);
  const convs = new Map(); // one conversation per app, kept while the app is open
  const ctxChip = h('div.aip-ctx');
  const body = h('div.aip-body');
  const head = h('div.aip-head', icon('sparkles', 16), h('div.aip-title', 'Assistant'), ctxChip, h('div.spacer'),
    iconBtn('trash-2', 'New conversation', () => current()?.clear(), { size: 'sm' }),
    iconBtn('maximize-2', 'Open in Enterprise AI', () => { const c = current(); shell.send('ai', { kind: 'conversation', messages: c?.messages || [] }); }, { size: 'sm' }),
    iconBtn('x', 'Close', () => shell.toggleAI(false), { size: 'sm' }));
  root.append(head, body);
  let active = null;

  function current() { return convs.get(active); }
  function show(appId) {
    active = appId; const def = appById(appId);
    clear(ctxChip).append(icon(def?.icon || 'house', 12), h('span', def?.short || 'Home'));
    ctxChip.style.color = def?.color || '';
    if (!convs.has(appId)) {
      const inst = shell.instance(appId);
      const conv = createConversation({
        compact: true, purpose: appId === 'code' ? 'code' : 'chat',
        placeholder: inst?.aiPlaceholder || `Ask about ${def?.short || 'anything'}…`,
        getSystem: () => systemFor(appId),
        getTools: () => (shell.instance(appId)?.aiTools?.() || []),
        codeActions: codeActions(shell),
        empty: () => emptyFor(appId, (t) => conv.ask(t)),
      });
      convs.set(appId, conv); conv.render();
    }
    clear(body).append(convs.get(appId).el);
    setTimeout(() => convs.get(appId)?.focus(), 50);
  }
  function systemFor(appId) {
    const def = appById(appId); const inst = shell.instance(appId);
    let ctx = '';
    try { ctx = inst?.getContext?.() || ''; } catch { }
    return DEFAULT_SYSTEM + `\n\nThe user is currently in ${def?.name || 'Enterprise'}. ${def?.desc || ''}` +
      (inst?.aiGuide ? '\n' + inst.aiGuide : '') +
      (ctx ? `\n\nWhat the user is working on right now:\n${ctx}` : '') +
      `\n\nWhen tools are available, use them to make changes the user asks for, in small steps, then briefly say what you changed. Make only the changes the user asked for: no extra edits, looks or effects they did not request. If a request is unclear, ask a short question instead of guessing. Changes may be shown to the user for approval first.`;
  }
  function emptyFor(appId, ask) {
    const def = appById(appId); const inst = shell.instance(appId);
    const sugg = inst?.aiSuggestions || ['What can I do in this app?', 'Give me an idea to start with'];
    return h('div.aip-empty', h('div.aip-empty-icon', icon(def?.icon || 'sparkles', 22)), h('div.aip-empty-title', 'How can I help with ' + (def?.short || 'your work') + '?'),
      h('div.aip-sugg', sugg.map((s) => h('button.aip-chip', { type: 'button', onclick: () => ask(s) }, s))));
  }
  bus.on('app:shown', (id) => show(id));
  bus.on('ai:panel-ask', (text) => { shell.toggleAI(true); current()?.ask(text); });
  show(shell.current || 'home');
}

export function codeActions(shell) {
  return [
    { label: 'Open in Code', icon: 'code', run: (lang, code, file) => shell.send('code', { kind: 'code', lang, code, file }) },
  ];
}
