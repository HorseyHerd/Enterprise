// Enterprise AI: ask anything. Chats are kept on this computer. The assistant can also create
// documents, spreadsheets, slides, images and code projects in the other Enterprise apps.
import { h, clear, uid, fmtDate, injectCSS, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, ask, confirmDialog, contextMenu, toast } from '../core/ui.js';
import { store } from '../core/store.js';
import { createConversation, DEFAULT_SYSTEM } from '../ai/conversation.js';
import { CONV_CSS } from '../ai/conv-css.js';
import { codeActions } from '../ai/panel.js';
import { ai } from '../ai/ai.js';

const CSS = `
.chat { display: grid; grid-template-columns: 260px minmax(0, 1fr); height: 100%; }
.chat-side { background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.chat-side-head { padding: 10px; display: flex; gap: 6px; }
.chat-side-head .btn { flex: 1; }
.chat-list { flex: 1; overflow-y: auto; padding: 4px 8px 12px; display: flex; flex-direction: column; gap: 1px; }
.chat-item { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; color: var(--text-2); cursor: pointer; }
.chat-item:hover { background: var(--bg-3); color: var(--text); }
.chat-item.on { background: rgba(var(--accent-rgb), .15); color: var(--text); }
.chat-item-title { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.chat-group { font-size: 11px; color: var(--text-3); padding: 10px 10px 4px; font-weight: 600; }
.chat-main { display: flex; flex-direction: column; min-height: 0; }
.chat-main .conv-log, .chat-main .conv-foot { width: 100%; max-width: 860px; margin: 0 auto; }
.chat-hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 12px; margin: auto 0; padding: 30px 10px; }
.chat-hero-mark { width: 64px; height: 64px; border-radius: 20px; display: grid; place-items: center; background: rgba(var(--accent-rgb), .14); color: var(--accent); }
.chat-hero h2 { margin: 6px 0 0; font-size: 24px; letter-spacing: -.01em; }
.chat-hero p { margin: 0; color: var(--text-2); max-width: 520px; }
.chat-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; width: 100%; max-width: 720px; margin-top: 14px; }
.chat-card { text-align: left; border: 1px solid var(--line-2); background: var(--bg-2); border-radius: 12px; padding: 12px 14px; color: var(--text-2); display: flex; flex-direction: column; gap: 6px; }
.chat-card:hover { border-color: var(--accent); color: var(--text); }
.chat-card .ico { color: var(--accent); }
.chat-card b { color: var(--text); font-weight: 600; }
.chat-modes { display: flex; gap: 6px; justify-content: center; margin-top: 4px; }
@media (max-width: 760px) { .chat { grid-template-columns: 1fr; } .chat-side { display: none; } }
@media (max-width: 760px) and (min-height: 501px) { .chat-side { display: flex; } } /* phones: the chat list is a drawer */
`;

const STARTERS = [
  { icon: 'lightbulb', title: 'Brainstorm', text: 'Give me 10 creative YouTube video ideas about cooking on a budget.' },
  { icon: 'code', title: 'Build something', text: 'Make me a simple to-do list web app with HTML, CSS and JavaScript.' },
  { icon: 'feather', title: 'Write', text: 'Write a friendly email inviting my team to a project kickoff on Friday.' },
  { icon: 'presentation', title: 'Make slides', text: 'Create a 6-slide presentation about the history of video games.' },
  { icon: 'sheet', title: 'Plan with numbers', text: 'Create a monthly budget spreadsheet for a student with rent, food and transport.' },
  { icon: 'graduation-cap', title: 'Learn', text: 'Explain how neural networks learn, like I am 15.' },
];

export default async function create(ctx) {
  injectCSS('conv', CONV_CSS); injectCSS('chat', CSS);
  let chats = (await store.get('kv', 'chats')) || [];
  let currentId = null;
  const saveChats = debounce(() => store.put('kv', 'chats', chats), 600);

  const list = h('div.chat-list');
  const main = h('div.chat-main');
  const el = h('div.chat', h('div.chat-side', { dataset: { drawer: 'left', drawerLabel: 'Chats', drawerIcon: 'message-square' } }, h('div.chat-side-head', button({ label: 'New chat', icon: 'plus', variant: 'primary', onClick: () => newChat() })), list), main);

  const agentTools = () => [
    { name: 'create_document', title: 'Create a document in Writings', mutates: true, description: 'Create a new Enterprise Writings document from Markdown. Use for essays, letters, reports, stories.', parameters: { type: 'object', properties: { title: { type: 'string' }, markdown: { type: 'string' } }, required: ['title', 'markdown'] }, summarize: (a) => a.title, run: async (a) => { await ctx.shell.send('writings', { kind: 'markdown', title: a.title, markdown: a.markdown }); ctx.shell.open('ai'); return { ok: true, note: 'Document created in Enterprise Writings.' }; } },
    { name: 'create_spreadsheet', title: 'Create a spreadsheet', mutates: true, description: 'Create an Enterprise Spreadsheets sheet. rows is a 2D array; strings starting with = are formulas (e.g. "=SUM(B2:B9)").', parameters: { type: 'object', properties: { name: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: {} } } }, required: ['name', 'rows'] }, summarize: (a) => `${a.name} (${a.rows?.length || 0} rows)`, run: async (a) => { await ctx.shell.send('sheets', { kind: 'table', name: a.name, rows: a.rows }); ctx.shell.open('ai'); return { ok: true }; } },
    { name: 'create_slides', title: 'Create a slide deck', mutates: true, description: 'Create an Enterprise Presents deck. Each slide has a title, optional bullets and optional speaker notes.', parameters: { type: 'object', properties: { title: { type: 'string' }, slides: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, bullets: { type: 'array', items: { type: 'string' } }, notes: { type: 'string' } }, required: ['title'] } } }, required: ['title', 'slides'] }, summarize: (a) => `${a.title} (${a.slides?.length || 0} slides)`, run: async (a) => { await ctx.shell.send('presents', { kind: 'outline', title: a.title, slides: a.slides }); ctx.shell.open('ai'); return { ok: true }; } },
    { name: 'create_code_project', title: 'Create a code project', mutates: true, description: 'Create files in Enterprise Code. files maps relative paths to full file contents. For web apps include index.html.', parameters: { type: 'object', properties: { files: { type: 'object', additionalProperties: { type: 'string' } }, open: { type: 'string', description: 'file to open first' } }, required: ['files'] }, summarize: (a) => Object.keys(a.files || {}).join(', '), run: async (a) => { await ctx.shell.send('code', { kind: 'files', files: a.files, open: a.open }); ctx.shell.open('ai'); return { ok: true, files: Object.keys(a.files || {}) }; } },
    ...(ai.hasAny('image') ? [{ name: 'generate_image', title: 'Generate an image', mutates: true, description: 'Generate an image from a detailed prompt and open it in Enterprise Photo.', parameters: { type: 'object', properties: { prompt: { type: 'string' }, size: { type: 'string', enum: ['1024x1024', '1536x1024', '1024x1536'] } }, required: ['prompt'] }, summarize: (a) => a.prompt, run: async (a) => { const [blob] = await ai.image({ prompt: a.prompt, size: a.size || '1024x1024' }); await ctx.shell.send('photo', { kind: 'image', blob, name: a.prompt.slice(0, 40) }); ctx.shell.open('ai'); return { ok: true, note: 'Image opened in Enterprise Photo.' }; } }] : []),
  ];

  const conv = createConversation({
    purpose: 'chat',
    placeholder: 'Ask anything, or ask me to make something…',
    getSystem: () => DEFAULT_SYSTEM + `\n\nYou are in the Enterprise AI app. When the user asks you to make a document, spreadsheet, slide deck, image or code project, use the matching tool so it opens in the right Enterprise app; otherwise just answer. Today is ${new Date().toDateString()}.`,
    getTools: agentTools,
    codeActions: codeActions(ctx.shell),
    empty: () => hero(),
    onChange: (messages) => {
      let c = chats.find((x) => x.id === currentId);
      if (!c && messages.length) { c = { id: currentId = uid('chat'), title: '', created: Date.now(), messages: [] }; chats.unshift(c); }
      if (!c) return;
      c.messages = messages.filter((m) => !m.uiOnly).map(({ role, content, display, tool_calls, tool_call_id, name, _raw, _toolResults, hidden, thinking, tools, engine }) => ({ role, content, display, tool_calls, tool_call_id, name, _raw, _toolResults, hidden, thinking, tools, engine }));
      c.updated = Date.now();
      if (!c.title) { const first = messages.find((m) => m.role === 'user'); const t = typeof first?.content === 'string' ? first.content : first?.content?.find?.((p) => p.type === 'text')?.text || 'Image chat'; c.title = t.slice(0, 60); }
      saveChats(); renderList();
    },
  });
  main.append(conv.el);

  function hero() {
    return h('div.chat-hero', h('div.chat-hero-mark', icon('sparkles', 30)), h('h2', 'What can I help you make?'),
      h('p', 'Ask questions, write, plan and code. I can also create documents, spreadsheets, slides and projects in the other Enterprise apps for you.'),
      h('div.chat-cards', STARTERS.map((s) => h('button.chat-card', { type: 'button', onclick: () => conv.ask(s.text) }, icon(s.icon === 'graduation-cap' ? 'book-open' : s.icon, 18), h('b', s.title), h('span', s.text)))));
  }

  function renderList() {
    clear(list);
    if (!chats.length) { list.append(h('div.chat-group', 'No chats yet')); return; }
    const groups = { Today: [], 'This week': [], Older: [] }; const now = Date.now();
    for (const c of chats) { const age = now - (c.updated || c.created); (age < 864e5 ? groups.Today : age < 6048e5 ? groups['This week'] : groups.Older).push(c); }
    for (const [g, items] of Object.entries(groups)) {
      if (!items.length) continue; list.append(h('div.chat-group', g));
      for (const c of items) list.append(h('div', { class: 'chat-item' + (c.id === currentId ? ' on' : ''), onclick: () => openChat(c.id), oncontextmenu: (e) => contextMenu(e, [
        { label: 'Rename', icon: 'pencil', onClick: async () => { const n = await ask({ title: 'Rename chat', value: c.title }); if (n?.trim()) { c.title = n.trim(); saveChats(); renderList(); } } },
        { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => delChat(c.id) },
      ]) }, icon('message-square', 14), h('span.chat-item-title', c.title || 'New chat'), iconBtn('trash-2', 'Delete', (e) => { e.stopPropagation(); delChat(c.id); }, { size: 'sm' })));
    }
  }
  async function delChat(id) { if (!(await confirmDialog({ title: 'Delete this chat?', okLabel: 'Delete', danger: true }))) return; chats = chats.filter((c) => c.id !== id); saveChats(); if (id === currentId) newChat(); else renderList(); }
  function newChat() { currentId = null; conv.clear(); renderList(); conv.focus(); }
  function openChat(id) { const c = chats.find((x) => x.id === id); if (!c) return; currentId = id; conv.setMessages(c.messages || []); renderList(); }

  renderList(); conv.render();
  return {
    el,
    aiSuggestions: ['Summarize this chat'],
    onShow: () => setTimeout(() => conv.focus(), 30),
    receive(p) {
      if (p.kind === 'ask') { newChat(); conv.ask(p.text); }
      else if (p.kind === 'help') { newChat(); conv.setMessages([{ role: 'user', content: p.text }, { role: 'assistant', content: p.answer, uiOnly: true }]); }
      else if (p.kind === 'conversation') { currentId = null; conv.setMessages(p.messages || []); }
      else if (p.kind === 'draft') { conv.setDraft(p.text); }
    },
    commands: [
      { id: 'chat.new', title: 'New chat', icon: 'plus', shortcut: 'Ctrl+N', run: () => newChat() },
    ],
  };
}
