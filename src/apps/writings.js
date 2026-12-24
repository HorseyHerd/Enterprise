// Enterprise Writings: documents with an AI writing coach that suggests (you decide), plus an offline proofreader.
import { h, clear, injectCSS, debounce, uid, fmtDate, escapeHtml, isTyping, mod, copyText, sanitizeHtml } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, iconBtn, select, dropdown, contextMenu, modal, ask, confirmDialog, toast, popover, closePopovers, colorInput, textInput, emptyState, sep, spinner, tabs } from '../core/ui.js';
import { zip, unzip, zipText } from '../core/zip.js';
import { ai } from '../ai/ai.js';
import { learn } from '../core/learn.js';

const CSS = `
.wr { display: grid; grid-template-columns: 240px minmax(0, 1fr) 300px; height: 100%; }
.wr-side { background: var(--bg-1); border-right: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.wr-docs { flex: 1; overflow-y: auto; padding: 4px 8px 12px; }
.wr-doc { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.wr-doc:hover { background: var(--bg-3); }
.wr-doc.on { background: rgba(var(--accent-rgb), .14); }
.wr-doc-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wr-center { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.wr-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; padding: 6px 10px; background: var(--bg-1); border-bottom: 1px solid var(--line); flex: none; }
.wr-toolbar .select { width: auto; height: 28px; font-size: 12.5px; }
.wr-scroll { flex: 1; overflow-y: auto; background: var(--bg); padding: 28px 20px 80px; }
.wr-page { max-width: 816px; min-height: 1056px; margin: 0 auto; background: #fff; color: #1d1f23; padding: 84px 92px; box-shadow: 0 4px 24px rgba(0,0,0,.25); border-radius: 4px; outline: none; font: 16px/1.65 Georgia, 'Times New Roman', serif; user-select: text; word-wrap: break-word; }
:root[data-theme="light"] .wr-page { box-shadow: 0 2px 16px rgba(0,0,0,.08); border: 1px solid var(--line); }
.wr-page.sans { font-family: Inter, system-ui, sans-serif; }
.wr-page h1.title { font-size: 34px; margin: 0 0 18px; font-family: Inter, system-ui, sans-serif; letter-spacing: -.015em; }
.wr-page h1 { font-size: 28px; margin: 28px 0 10px; font-family: Inter, system-ui, sans-serif; line-height: 1.25; }
.wr-page h2 { font-size: 22px; margin: 24px 0 8px; font-family: Inter, system-ui, sans-serif; }
.wr-page h3 { font-size: 18px; margin: 20px 0 6px; font-family: Inter, system-ui, sans-serif; }
.wr-page p { margin: 0 0 12px; }
.wr-page blockquote { margin: 14px 0; padding: 4px 18px; border-left: 4px solid #c7cbd3; color: #4b5260; font-style: italic; }
.wr-page pre { background: #f4f5f7; padding: 12px 14px; border-radius: 6px; font: 13.5px/1.5 var(--mono); white-space: pre-wrap; }
.wr-page img { max-width: 100%; border-radius: 4px; }
.wr-page table { border-collapse: collapse; width: 100%; margin: 12px 0; }
.wr-page td, .wr-page th { border: 1px solid #cfd4dc; padding: 6px 10px; min-width: 40px; }
.wr-page ul.checklist { list-style: none; padding-left: 4px; }
.wr-page ul.checklist li::before { content: '☐ '; cursor: pointer; }
.wr-page ul.checklist li.done { color: #8a909c; text-decoration: line-through; }
.wr-page ul.checklist li.done::before { content: '☑ '; }
.wr-page a { color: #2f6df6; }
.wr-page hr { border: 0; border-top: 1px solid #dfe2e8; margin: 22px 0; }
.wr-page .wr-ghost { color: #9aa1ad; }
.wr-page mark.wr-issue { background: transparent; border-bottom: 2px wavy #f59e0b; }
.wr-right { background: var(--bg-1); border-left: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
.wr-right-body { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; }
.wr-stat { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.wr-stat div { background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 8px; text-align: center; }
.wr-stat b { display: block; font-size: 18px; }
.wr-stat span { font-size: 11px; color: var(--text-3); }
.wr-issue-row { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-2); cursor: pointer; font-size: 12.5px; }
.wr-issue-row:hover { border-color: var(--accent); }
.wr-issue-kind { font-weight: 600; font-size: 11.5px; color: var(--warn); }
.wr-outline a { display: block; padding: 3px 6px; color: var(--text-2); text-decoration: none; border-radius: 4px; font-size: 12.5px; cursor: pointer; }
.wr-outline a:hover { background: var(--bg-3); color: var(--text); }
.wr-sugg { display: flex; flex-direction: column; gap: 8px; max-width: 520px; }
.wr-sugg-text { max-height: 280px; overflow: auto; padding: 10px 12px; background: var(--bg-3); border-radius: 8px; white-space: pre-wrap; line-height: 1.55; user-select: text; }
.wr-float { position: fixed; z-index: 500; display: flex; gap: 2px; padding: 3px; background: var(--bg-2); border: 1px solid var(--line-2); border-radius: 10px; box-shadow: var(--shadow); }
.wr-templates { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; }
.wr-tpl { border: 1px solid var(--line-2); background: var(--bg-3); border-radius: 10px; padding: 12px; text-align: left; color: var(--text); display: flex; flex-direction: column; gap: 6px; }
.wr-tpl:hover { border-color: var(--accent); }
@media (max-width: 1200px) { .wr { grid-template-columns: 200px minmax(0, 1fr); } .wr-right { display: none; } }
@media (max-width: 760px) { .wr { grid-template-columns: 1fr; } .wr-side { display: none; } .wr-page { padding: 32px 22px; } }
/* Phones: the document list and the coach slide in from the sides (buttons in the app bar). */
@media (max-width: 760px) and (min-height: 501px) { .wr-side, .wr-right { display: flex; } .wr-page { padding: 22px 16px; } }
`;

const TEMPLATES = [
  { id: 'blank', name: 'Blank document', icon: 'file', html: '<h1 class="title">Untitled document</h1><p><br></p>' },
  { id: 'letter', name: 'Letter', icon: 'mail', html: `<p>${new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}</p><p>Dear [Name],</p><p>I am writing to…</p><p>Thank you for your time.</p><p>Sincerely,<br>[Your name]</p>` },
  { id: 'report', name: 'Report', icon: 'file-text', html: '<h1 class="title">Report title</h1><p><em>Prepared by [Name] · ' + new Date().toLocaleDateString() + '</em></p><h1>Summary</h1><p>The main finding in two sentences.</p><h1>Background</h1><p>Why this matters.</p><h1>Findings</h1><ul><li>First finding</li><li>Second finding</li></ul><h1>Recommendations</h1><ol><li>What to do next</li></ol>' },
  { id: 'resume', name: 'Résumé', icon: 'user', html: '<h1 class="title">Your Name</h1><p>email@example.com · City · portfolio.example</p><h2>Experience</h2><h3>Job title — Company</h3><p><em>2022 – present</em></p><ul><li>Achievement with a number</li></ul><h2>Education</h2><p>Degree — School, Year</p><h2>Skills</h2><p>Skill, skill, skill</p>' },
  { id: 'essay', name: 'Essay', icon: 'feather', html: '<h1 class="title">Essay title</h1><p>Hook the reader with an interesting first sentence. State your thesis.</p><h2>First point</h2><p>Evidence and explanation.</p><h2>Second point</h2><p>Evidence and explanation.</p><h2>Conclusion</h2><p>Bring it together.</p>' },
  { id: 'meeting', name: 'Meeting notes', icon: 'users', html: '<h1 class="title">Meeting notes</h1><p><strong>Date:</strong> ' + new Date().toLocaleDateString() + '<br><strong>Attendees:</strong> </p><h2>Agenda</h2><ol><li></li></ol><h2>Decisions</h2><ul><li></li></ul><h2>Action items</h2><ul class="checklist"><li>Owner — task — due date</li></ul>' },
  { id: 'blog', name: 'Blog post', icon: 'globe', html: '<h1 class="title">A headline people want to click</h1><p><em>A one-line summary that makes the promise of the post.</em></p><p>Open with a story or a surprising fact.</p><h2>The main idea</h2><p></p><h2>How to do it</h2><ol><li></li></ol><h2>Wrapping up</h2><p></p>' },
  { id: 'story', name: 'Short story', icon: 'book-open', html: '<h1 class="title">Story title</h1><p>It began on an ordinary Tuesday…</p>' },
];

export default async function create(ctx) {
  injectCSS('writings', CSS);
  const { project, shell, platform } = ctx;
  let st = project.data('writings', () => ({ docs: [], active: null }));
  let doc = null;

  const docList = h('div.wr-docs');
  const page = h('div.wr-page', { contentEditable: 'true', spellcheck: true });
  const scroll = h('div.wr-scroll', page);
  const toolbar = h('div.wr-toolbar');
  const right = h('aside.wr-right', { dataset: { drawer: 'right', drawerLabel: 'Coach and outline', drawerIcon: 'spell-check' } });
  const el = h('div.wr',
    h('aside.wr-side', { dataset: { drawer: 'left', drawerLabel: 'Documents', drawerIcon: 'file-text' } }, h('div.panel-head', h('span.grow', 'Documents'), iconBtn('plus', 'New document', () => templatePicker())), docList),
    h('div.wr-center', toolbar, scroll), right);
  const empty = emptyState({ icon: 'feather', title: 'Write something great', text: 'Start a document from a template. Select any text to get AI help, or run the free offline proofreader.', actions: [button({ label: 'New document', icon: 'plus', variant: 'primary', onClick: () => templatePicker() })] });

  /* ---------- Documents ---------- */
  const save = debounce(() => { if (!doc) return; doc.html = cleanHTML(page.innerHTML); doc.title = titleOf(); doc.updated = Date.now(); project.touch('writings'); renderDocs(); renderRight(); }, 600);
  function titleOf() { const t = page.querySelector('h1.title, h1, h2')?.textContent.trim() || page.textContent.trim().split('\n')[0]; return (t || 'Untitled').slice(0, 80); }
  function cleanHTML(html) { return html.replace(/<span class="wr-ghost"[^>]*>.*?<\/span>/g, '').replace(/<mark class="wr-issue"[^>]*>(.*?)<\/mark>/g, '$1'); }
  function newDoc(html, title) { const d = { id: uid('doc'), title: title || 'Untitled document', html, created: Date.now(), updated: Date.now() }; st.docs.unshift(d); openDoc(d.id); project.touch('writings'); return d; }
  function openDoc(id) {
    if (doc) doc.html = cleanHTML(page.innerHTML);
    doc = st.docs.find((d) => d.id === id) || null; st.active = doc?.id || null;
    if (!doc) { scroll.replaceChildren(empty); renderDocs(); renderRight(); return; }
    scroll.replaceChildren(page); page.innerHTML = sanitizeHtml(doc.html); resolveImages(); renderDocs(); renderRight();
    setTimeout(() => page.focus(), 0);
  }
  function renderDocs() {
    clear(docList);
    if (!st.docs.length) { docList.append(h('div.small.muted', { style: 'padding:12px' }, 'No documents yet.')); return; }
    for (const d of st.docs) docList.append(h('div', { class: 'wr-doc' + (d === doc ? ' on' : ''), onclick: () => openDoc(d.id), oncontextmenu: (e) => contextMenu(e, [{ label: 'Duplicate', icon: 'copy', onClick: () => newDoc(d.html, d.title + ' copy') }, { label: 'Delete', icon: 'trash-2', danger: true, onClick: async () => { if (await confirmDialog({ title: 'Delete “' + d.title + '”?', okLabel: 'Delete', danger: true })) { st.docs = st.docs.filter((x) => x !== d); if (doc === d) { doc = null; openDoc(st.docs[0]?.id); } project.touch('writings'); renderDocs(); } } }]) },
      h('div.wr-doc-title', d.title || 'Untitled'), h('div.small.muted', fmtDate(d.updated) + ' · ' + countWords(d.html.replace(/<[^>]+>/g, ' ')) + ' words')));
  }
  function templatePicker() {
    const grid = h('div.wr-templates', TEMPLATES.map((t) => h('button.wr-tpl', { type: 'button', onclick: () => { m.close(); newDoc(t.html, t.name); } }, icon(t.icon, 20), h('b', t.name))));
    const m = modal({ title: 'New document', icon: 'feather', width: 640, body: grid, actions: [button({ label: 'Import file…', icon: 'upload', onClick: () => { m.close(); importFile(); } }), { label: 'Cancel' }] });
  }

  /* ---------- Formatting ---------- */
  const exec = (cmd, val = null) => { page.focus(); document.execCommand('styleWithCSS', false, cmd === 'hiliteColor' || cmd === 'foreColor'); document.execCommand(cmd, false, val); save(); };
  const block = select({ options: [{ value: 'P', label: 'Normal text' }, { value: 'TITLE', label: 'Title' }, { value: 'H1', label: 'Heading 1' }, { value: 'H2', label: 'Heading 2' }, { value: 'H3', label: 'Heading 3' }, { value: 'BLOCKQUOTE', label: 'Quote' }, { value: 'PRE', label: 'Code' }], value: 'P', onChange: (v) => { if (v === 'TITLE') { exec('formatBlock', 'H1'); const b = blockAtCursor(); b?.classList.add('title'); } else { exec('formatBlock', v); blockAtCursor()?.classList.remove('title'); } } });
  const fontSel = select({ options: [['Georgia, serif', 'Serif'], ['Inter, system-ui, sans-serif', 'Sans'], ['"Times New Roman", serif', 'Times'], ['Arial, sans-serif', 'Arial'], ['"Courier New", monospace', 'Mono'], ['"Comic Sans MS", cursive', 'Comic']].map(([value, label]) => ({ value, label })), value: 'Georgia, serif', onChange: (v) => exec('fontName', v) });
  const sizeSel = select({ options: [['2', 'Small'], ['3', 'Normal'], ['4', 'Large'], ['5', 'X-Large'], ['6', 'Huge']].map(([value, label]) => ({ value, label })), value: '3', onChange: (v) => exec('fontSize', v) });
  const b = (ic, tip, fn, k) => button({ icon: ic, title: tip, variant: 'ghost', size: 'sm', kbd: k, onClick: fn });
  toolbar.append(
    b('undo-2', 'Undo', () => exec('undo'), 'Ctrl+Z'), b('redo-2', 'Redo', () => exec('redo'), 'Ctrl+Y'), sep(), block, fontSel, sizeSel, sep(),
    b('bold', 'Bold', () => exec('bold'), 'Ctrl+B'), b('italic', 'Italic', () => exec('italic'), 'Ctrl+I'), b('underline', 'Underline', () => exec('underline'), 'Ctrl+U'), b('strikethrough', 'Strikethrough', () => exec('strikeThrough')),
    colorInput({ value: '#1d1f23', title: 'Text color', onChange: (v) => exec('foreColor', v) }), button({ icon: 'highlighter', title: 'Highlight', variant: 'ghost', size: 'sm', onClick: () => exec('hiliteColor', '#fff3a3') }), sep(),
    b('align-left', 'Align left', () => exec('justifyLeft')), b('align-center', 'Center', () => exec('justifyCenter')), b('align-right', 'Align right', () => exec('justifyRight')), b('align-justify', 'Justify', () => exec('justifyFull')), sep(),
    b('list', 'Bulleted list', () => exec('insertUnorderedList')), b('list-ordered', 'Numbered list', () => exec('insertOrderedList')), b('list-checks', 'Checklist', () => insertChecklist()), sep(),
    b('link', 'Link', () => addLink(), 'Ctrl+K'), b('image-plus', 'Image', () => insertImage()), b('table', 'Table', () => insertTable()), b('minus', 'Divider', () => exec('insertHorizontalRule')), b('remove-formatting', 'Clear formatting', () => exec('removeFormat')), sep(),
    button({ icon: 'sparkles', label: 'AI', variant: 'subtle', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, aiMenu(), { minWidth: 260 }) }),
    button({ icon: 'spell-check', label: 'Proofread', variant: 'ghost', size: 'sm', onClick: () => { rightTab = 'coach'; renderRight(true); } }),
    h('div.spacer'), button({ icon: 'download', label: 'Export', size: 'sm', iconRight: 'chevron-down', onClick: (e) => dropdown(e.currentTarget, exportMenu(), { alignRight: true }) }));
  function blockAtCursor() { const s = getSelection(); let n = s.anchorNode; while (n && n !== page) { if (n.nodeType === 1 && /^(P|H1|H2|H3|BLOCKQUOTE|PRE|LI|DIV)$/.test(n.tagName)) return n; n = n.parentNode; } return null; }
  function insertChecklist() { exec('insertHTML', '<ul class="checklist"><li>To do</li></ul>'); }
  async function addLink() { const sel = getSelection().toString(); const url = await ask({ title: 'Add link', label: sel ? `Link “${sel.slice(0, 40)}” to:` : 'Web address', placeholder: 'https://' }); if (url) exec('createLink', /^https?:|^mailto:/.test(url) ? url : 'https://' + url); }
  // Content arriving from another app goes at the caret if the user is typing in the page, otherwise into a fresh paragraph at the end.
  function ensureCaret(atEnd = false) {
    const s = getSelection(); if (!atEnd && document.activeElement === page && s.rangeCount && page.contains(s.anchorNode)) return;
    let last = page.lastElementChild;
    if (!last || last.tagName !== 'P' || last.textContent.trim() || last.querySelector('img')) { last = document.createElement('p'); last.innerHTML = '<br>'; page.append(last); }
    page.focus(); const r = document.createRange(); r.setStart(last, 0); r.collapse(true); s.removeAllRanges(); s.addRange(r);
  }
  async function docxToHtml(f) { const { html, images } = await fromDocx(f); let out = html; for (let i = 0; i < images.length; i++) { const a = await project.assets.add(images[i], { name: `${f.name.replace(/\.\w+$/, '')} image ${i + 1}`, type: 'image' }); out = out.replace(`data-docx-img="${i}"`, `data-asset="${a.id}"`); } return out; }
  async function insertImage(blob, atEnd = false) {
    if (!blob) { const [f] = await platform.openFiles({ accept: 'image/*' }); if (!f) return; blob = f; }
    ensureCaret(atEnd);
    const a = await project.assets.add(blob, { name: blob.name || 'Image.png', type: 'image' }); const url = await project.assets.url(a.id);
    exec('insertHTML', `<p><img data-asset="${a.id}" src="${url}" alt=""></p>`);
  }
  async function resolveImages() { for (const img of page.querySelectorAll('img[data-asset]')) { const u = await project.assets.url(img.dataset.asset); if (u) img.src = u; } }
  function insertTable() { exec('insertHTML', '<table><tbody>' + '<tr><td><br></td><td><br></td><td><br></td></tr>'.repeat(3) + '</tbody></table><p><br></p>'); }
  page.addEventListener('input', save);
  page.addEventListener('click', (e) => { const li = e.target.closest('ul.checklist li'); if (li && e.offsetX < 22) { li.classList.toggle('done'); save(); } const a = e.target.closest('a'); if (a && (e.ctrlKey || e.metaKey)) platform.openExternal(a.href); });
  page.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (ghost && (e.key === 'Tab' || e.key === 'Escape')) { e.preventDefault(); if (e.key === 'Tab') acceptGhost(); else dropGhost(); return; }
    if (ghost && e.key.length === 1) dropGhost();
    if (mod(e) && e.key === 'k') { e.preventDefault(); addLink(); }
    if (mod(e) && e.key === 'Enter') { e.preventDefault(); continueWriting(); }
    if (mod(e) && e.key === 's') { e.preventDefault(); save.flush?.(); project.save(); toast('Saved', { ms: 800 }); }
  });
  page.addEventListener('paste', async (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); insertImage(f); } });
  document.addEventListener('selectionchange', () => { if (shell.current !== 'writings') return; floatBar(); });

  /* ---------- Floating selection bar with AI ---------- */
  let floatEl = null;
  function floatBar() {
    floatEl?.remove(); floatEl = null; const s = getSelection();
    if (!s.rangeCount || s.isCollapsed || !page.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0).getBoundingClientRect(); if (!r.width) return;
    floatEl = h('div.wr-float', { onmousedown: (e) => e.preventDefault() },
      button({ icon: 'sparkles', label: 'AI', size: 'sm', variant: 'subtle', onClick: (e) => dropdown(e.currentTarget, aiMenu(true), { minWidth: 240 }) }),
      iconBtn('bold', 'Bold', () => exec('bold'), { size: 'sm' }), iconBtn('italic', 'Italic', () => exec('italic'), { size: 'sm' }), iconBtn('link', 'Link', () => addLink(), { size: 'sm' }), iconBtn('highlighter', 'Highlight', () => exec('hiliteColor', '#fff3a3'), { size: 'sm' }));
    document.body.append(floatEl); floatEl.style.left = Math.max(8, r.left + r.width / 2 - floatEl.offsetWidth / 2) + 'px'; floatEl.style.top = Math.max(8, r.top - 44) + 'px';
  }
  scroll.addEventListener('scroll', () => { floatEl?.remove(); floatEl = null; });

  /* ---------- AI coach ---------- */
  const ACTIONS = [
    ['improve', 'Improve writing', 'wand-sparkles', 'Rewrite to be clearer and more engaging while keeping the meaning and voice.'],
    ['grammar', 'Fix spelling & grammar', 'spell-check', 'Fix spelling, grammar and punctuation only. Change nothing else.'],
    ['shorten', 'Make shorter', 'shrink', 'Make it about 40% shorter without losing key information.'],
    ['expand', 'Make longer', 'expand', 'Expand with more detail and examples, keeping the same tone.'],
    ['simplify', 'Simplify', 'lightbulb', 'Rewrite in plain, simple language a 12-year-old could understand.'],
    ['formal', 'More formal', 'briefcase', 'Rewrite in a professional, formal tone.'],
    ['casual', 'More casual', 'message-square', 'Rewrite in a warm, friendly, casual tone.'],
    ['summarize', 'Summarize', 'list', 'Summarize in 2-4 sentences.'],
  ];
  function aiMenu(fromSel) {
    const has = !getSelection().isCollapsed && page.contains(getSelection().anchorNode);
    return [{ header: has ? 'Help with the selected text' : 'Select text for rewrite help' },
      ...ACTIONS.map(([id, label, ic, inst]) => ({ label, icon: ic === 'briefcase' ? 'file-text' : ic, disabled: !has, onClick: () => rewrite(label, inst) })),
      { label: 'Translate…', icon: 'languages', disabled: !has, onClick: async () => { const lang = await ask({ title: 'Translate to', value: 'Spanish' }); if (lang) rewrite('Translate', `Translate into ${lang}. Keep formatting.`); } },
      '-', { label: 'Continue writing', icon: 'feather', shortcut: 'Ctrl+Enter', onClick: continueWriting },
      { label: 'Brainstorm ideas…', icon: 'lightbulb', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', `Brainstorm 8 ideas for what to write next in my document “${titleOf()}”.`); } },
      { label: 'Give feedback on this document', icon: 'message-square', onClick: () => { shell.toggleAI(true); ctx.bus.emit('ai:panel-ask', 'Give me honest, specific feedback on this document: structure, clarity, and the three most important improvements.'); } }];
  }
  async function rewrite(label, instruction) {
    const s = getSelection(); if (!s.rangeCount) return; const range = s.getRangeAt(0).cloneRange(); const original = s.toString();
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings to use writing help. The offline Proofread works without one.', { kind: 'warn', ms: 6000 }); return; }
    const rect = range.getBoundingClientRect(); const anchor = h('div', { style: `position:fixed;left:${rect.left}px;top:${rect.bottom}px;width:${Math.max(10, rect.width)}px;height:1px` }); document.body.append(anchor);
    const out = h('div.wr-sugg-text', spinner(16)); const ctrl = new AbortController();
    const pop = popover(anchor, h('div.wr-sugg', h('div.row', icon('sparkles', 14), h('b', label), h('div.spacer'), h('span.small.muted', 'Suggestion')), out,
      h('div.row', button({ label: 'Replace', icon: 'check', variant: 'primary', size: 'sm', onClick: () => { s.removeAllRanges(); s.addRange(range); exec('insertText', out.textContent); pop.close(); learn.signal('writings.suggestion-used'); } }),
        button({ label: 'Insert below', size: 'sm', onClick: () => { range.collapse(false); s.removeAllRanges(); s.addRange(range); exec('insertHTML', '<p>' + escapeHtml(out.textContent).replace(/\n/g, '<br>') + '</p>'); pop.close(); learn.signal('writings.suggestion-used'); } }),
        button({ label: 'Copy', size: 'sm', variant: 'ghost', onClick: () => copyText(out.textContent) }), h('div.spacer'), button({ label: 'Discard', size: 'sm', variant: 'ghost', onClick: () => pop.close() }))), { width: 480, onClose: () => { ctrl.abort(); anchor.remove(); } });
    try {
      let txt = ''; await ai.chat({ purpose: 'chat', effort: 'low', signal: ctrl.signal, system: 'You are a skilled editor. Return only the rewritten text, with no preamble, quotes or explanation.' + toneNote(), messages: [{ role: 'user', content: `${instruction}\n\nText:\n${original}` }], onText: (d, full) => { txt = full; out.textContent = full; } });
      out.textContent = txt.trim().replace(/^["“](.*)["”]$/s, '$1');
    } catch (e) { if (!ctrl.signal.aborted) out.textContent = '⚠ ' + e.message; }
  }
  // How the user said AI suggestions should sound (a quick question after they first use one).
  const toneNote = () => { const n = learn.note('writings.tone'); return n ? ' Unless the request asks for a particular tone, follow this preference of the writer: ' + n : ''; };
  let ghost = null;
  async function continueWriting() {
    if (!ai.hasAny('chat')) { toast('Set up an AI model in Settings to continue writing.', { kind: 'warn' }); return; }
    const s = getSelection(); if (!s.rangeCount || !page.contains(s.anchorNode)) { const r = document.createRange(); r.selectNodeContents(page); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
    const range = s.getRangeAt(0); range.collapse(false);
    const before = page.textContent.slice(-2500);
    dropGhost(); ghost = h('span.wr-ghost', '…'); range.insertNode(ghost);
    try {
      await ai.chat({ purpose: 'chat', effort: 'low', system: 'Continue the user’s text naturally with 1-3 sentences in the same voice. Output only the continuation.' + toneNote(), messages: [{ role: 'user', content: before }], onText: (d, full) => { if (ghost) ghost.textContent = (full.startsWith(' ') ? '' : ' ') + full; } });
      if (ghost) toast('Press Tab to accept, Esc to discard', { ms: 2500 });
    } catch (e) { dropGhost(); toast(e.message, { kind: 'error' }); }
  }
  function acceptGhost() { if (!ghost) return; const t = document.createTextNode(ghost.textContent); ghost.replaceWith(t); ghost = null; const r = document.createRange(); r.setStartAfter(t); r.collapse(true); getSelection().removeAllRanges(); getSelection().addRange(r); save(); learn.signal('writings.suggestion-used'); }
  function dropGhost() { ghost?.remove(); ghost = null; }

  /* ---------- Right panel: stats, outline, offline proofreading ---------- */
  let rightTab = 'coach';
  function renderRight(runProof) {
    clear(right);
    right.append(tabs({ items: [{ value: 'coach', label: 'Coach' }, { value: 'outline', label: 'Outline' }], value: rightTab, onChange: (v) => { rightTab = v; renderRight(); } }));
    const body = h('div.wr-right-body'); right.append(body);
    if (!doc) { body.append(h('div.muted.small', 'Open a document.')); return; }
    const text = page.innerText; const words = countWords(text); const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length); const syl = text.split(/\s+/).reduce((s, w) => s + syllables(w), 0);
    const flesch = words ? Math.round(206.835 - 1.015 * (words / sentences) - 84.6 * (syl / words)) : 0;
    const level = flesch >= 80 ? 'Very easy' : flesch >= 65 ? 'Easy' : flesch >= 50 ? 'Fairly hard' : flesch >= 30 ? 'Hard' : 'Very hard';
    if (rightTab === 'outline') {
      const hs = [...page.querySelectorAll('h1, h2, h3')];
      body.append(hs.length ? h('div.wr-outline', hs.map((x) => h('a', { style: { paddingLeft: { H1: 6, H2: 18, H3: 30 }[x.tagName] + 'px' }, onclick: () => x.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, x.textContent || '(empty heading)'))) : h('div.small.muted', 'Add headings to see an outline.'));
      return;
    }
    body.append(h('div.wr-stat', h('div', h('b', words), h('span', 'words')), h('div', h('b', Math.max(1, Math.round(words / 230)) + 'm'), h('span', 'read time')), h('div', h('b', flesch), h('span', level))));
    body.append(h('div.row', button({ label: 'Check writing', icon: 'spell-check', variant: 'primary', size: 'sm', onClick: () => renderRight(true) }), h('span.small.muted', 'Free and offline')));
    if (runProof) {
      const issues = proofread(text);
      body.append(h('div.small.muted', issues.length ? `${issues.length} suggestion${issues.length > 1 ? 's' : ''}` : 'Looks good! No issues found.'));
      for (const is of issues.slice(0, 80)) body.append(h('div.wr-issue-row', { onclick: () => jumpTo(is.find) }, h('span.wr-issue-kind', is.kind), h('span', is.msg), is.fix != null ? h('div.row', button({ label: `Change to “${is.fix}”`, size: 'sm', onClick: (e) => { e.stopPropagation(); if (replaceFirst(is.find, is.fix)) { save(); renderRight(true); } } })) : null));
    }
    body.append(h('div.small.muted', 'Select text and click AI for rewrites. Ctrl+Enter continues writing for you.'));
  }
  function jumpTo(find) { const r = findRange(find); if (!r) return; const s = getSelection(); s.removeAllRanges(); s.addRange(r); r.startContainer.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  function findRange(find) {
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT); let n;
    while ((n = walker.nextNode())) { const i = n.nodeValue.indexOf(find); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + find.length); return r; } }
    return null;
  }
  function replaceFirst(find, rep) { const r = findRange(find); if (!r) return false; r.deleteContents(); r.insertNode(document.createTextNode(rep)); page.normalize(); return true; }

  /* ---------- Import / export ---------- */
  function exportMenu() {
    return [{ label: 'Word document (.docx)', icon: 'file-text', onClick: async () => platform.download(await toDocx(page, titleOf()), titleOf() + '.docx') },
      { label: 'PDF', icon: 'file', onClick: () => platform.savePDF(standalone(), titleOf() + '.pdf') },
      { label: 'Markdown (.md)', icon: 'file-code', onClick: () => platform.download(new Blob([toMarkdown(page)], { type: 'text/markdown' }), titleOf() + '.md') },
      { label: 'Web page (.html)', icon: 'globe', onClick: () => platform.download(new Blob([standalone()], { type: 'text/html' }), titleOf() + '.html') },
      { label: 'Plain text (.txt)', icon: 'file', onClick: () => platform.download(new Blob([page.innerText], { type: 'text/plain' }), titleOf() + '.txt') },
      '-', { label: 'Copy as Markdown', icon: 'copy', onClick: async () => { await copyText(toMarkdown(page)); toast('Copied', { ms: 1000 }); } }];
  }
  function standalone() { return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(titleOf())}</title><style>body{max-width:720px;margin:40px auto;padding:0 24px;font:17px/1.65 Georgia,serif;color:#1d1f23}h1,h2,h3{font-family:system-ui,sans-serif}img{max-width:100%}blockquote{border-left:4px solid #ccc;margin:0;padding-left:16px;color:#555}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:6px 10px}pre{background:#f4f5f7;padding:12px;border-radius:6px}</style></head><body>${cleanHTML(page.innerHTML).replace(/<img data-asset="[^"]*" src="blob:[^"]*"/g, (m) => m)}</body></html>`; }
  async function importFile() {
    const [f] = await platform.openFiles({ accept: '.txt,.md,.markdown,.html,.htm,.docx' }); if (!f) return;
    let html;
    if (/\.docx$/i.test(f.name)) html = await docxToHtml(f);
    else if (/\.html?$/i.test(f.name)) { const d = new DOMParser().parseFromString(await f.text(), 'text/html'); html = sanitizeHtml(d.body.innerHTML); }
    else if (/\.(md|markdown)$/i.test(f.name)) html = mdToHtml(await f.text());
    else html = (await f.text()).split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('');
    newDoc(html, f.name.replace(/\.\w+$/, ''));
  }

  renderDocs();
  if (st.active) openDoc(st.active); else if (st.docs[0]) openDoc(st.docs[0].id); else openDoc(null);

  const T = (name, title, description, properties, run, required) => ({ name, title, description, parameters: { type: 'object', properties, required: required || Object.keys(properties) }, run, mutates: true, summarize: (a) => (a.markdown || a.text || a.title || '').slice(0, 80) });
  return {
    el,
    onShow: () => { if (!doc && st.docs[0]) openDoc(st.docs[0].id); },
    onHide: () => { save.flush?.(); floatEl?.remove(); closePopovers(); },
    onProject: () => { st = project.data('writings', () => ({ docs: [], active: null })); doc = null; renderDocs(); openDoc(st.active || st.docs[0]?.id); },
    undo: () => exec('undo'), redo: () => exec('redo'),
    acceptFiles: async (files) => { const f = files.find((x) => /\.(txt|md|html?|docx)$/i.test(x.name)); if (!f) return false; let html; if (/\.docx$/i.test(f.name)) html = await docxToHtml(f); else if (/\.md$/i.test(f.name)) html = mdToHtml(await f.text()); else html = (await f.text()).split(/\n{2,}/).map((p) => `<p>${escapeHtml(p)}</p>`).join(''); newDoc(html, f.name.replace(/\.\w+$/, '')); return true; },
    receive: async (p) => {
      if (p.kind === 'markdown') newDoc(`<h1 class="title">${escapeHtml(p.title || 'Untitled')}</h1>` + mdToHtml(p.markdown.replace(/^#\s+.*\n/, '')), p.title);
      else if (p.kind === 'image') { if (!doc) newDoc('<p><br></p>', 'Untitled document'); await insertImage(p.blob, true); }
      else if (p.kind === 'html') { if (!doc) newDoc('<p><br></p>', p.title || 'Untitled'); ensureCaret(true); exec('insertHTML', sanitizeHtml(p.html)); }
    },
    sendTargets: () => doc ? [{ app: 'presents', label: 'Turn this document into slides', run: () => shell.send('presents', { kind: 'outline', title: titleOf(), slides: outlineSlides(page) }) },
      { app: 'plan', label: 'Make tasks from the lists in this document', run: () => { const items = [...page.querySelectorAll('li')].filter((li) => !li.querySelector('li')).map((li) => ({ title: li.textContent.trim().slice(0, 200), done: li.classList.contains('done') })).filter((x) => x.title); if (!items.length) { toast('Add a bulleted list or a checklist first. Each item becomes a task.'); return; } shell.send('plan', { kind: 'tasks', title: titleOf(), tasks: items }); } }, { app: 'diagrams', label: 'Make a mind map from the headings and lists', run: () => { const text = outlineText(page); if (!text) { toast('Add headings or a bulleted list first. They become the topics of the mind map.'); return; } shell.send('diagrams', { kind: 'outline', title: titleOf(), text }); } },
      { app: 'learn', label: 'Make practice questions from this document', run: () => { const text = page.innerText.trim(); if (!text) { toast('Write something first. Its key words become the questions.'); return; } shell.send('learn', { kind: 'text', title: titleOf(), text }); } },
      { app: 'ai', label: 'Discuss this document with AI', run: () => shell.send('ai', { kind: 'ask', text: 'Here is my document. Give me feedback.\n\n' + page.innerText.slice(0, 12000) }) }] : [],
    menus: () => [
      { label: 'File', items: [{ label: 'New document…', icon: 'plus', onClick: templatePicker }, { label: 'Import file…', icon: 'upload', onClick: importFile }, '-', ...exportMenu()] },
      { label: 'Insert', items: [{ label: 'Image…', icon: 'image-plus', onClick: () => insertImage() }, { label: 'Table', icon: 'table', onClick: insertTable }, { label: 'Checklist', icon: 'list-checks', onClick: insertChecklist }, { label: 'Divider', icon: 'minus', onClick: () => exec('insertHorizontalRule') }, { label: 'Link…', icon: 'link', onClick: addLink }, { label: 'Date', icon: 'calendar', onClick: () => exec('insertText', new Date().toLocaleDateString(undefined, { dateStyle: 'long' })) }] },
      { label: 'AI', items: aiMenu() },
    ],
    commands: [
      { id: 'writings.new', title: 'New document', icon: 'plus', run: templatePicker },
      { id: 'writings.proof', title: 'Proofread document', icon: 'spell-check', keywords: ['spelling', 'grammar', 'check'], run: () => { rightTab = 'coach'; renderRight(true); } },
      { id: 'writings.continue', title: 'Continue writing with AI', icon: 'feather', run: continueWriting },
      { id: 'writings.docx', title: 'Export as Word document', icon: 'file-text', run: async () => doc && platform.download(await toDocx(page, titleOf()), titleOf() + '.docx') },
    ],
    aiPlaceholder: 'Ask for writing help…',
    aiSuggestions: ['Give me feedback on this document', 'Write an introduction paragraph', 'Suggest a better title', 'Turn my notes into a polished email'],
    aiGuide: 'You can add or replace text in the open document with tools. Use Markdown for formatting in inserted text. Prefer suggesting over rewriting the whole document.',
    getContext: () => doc ? `Document "${titleOf()}" (${countWords(page.innerText)} words). Selected text: "${getSelection().toString().slice(0, 500)}". Beginning of the document:\n${page.innerText.slice(0, 3000)}` : 'No document open.',
    aiTools: () => [
      T('insert_text', 'Insert text', 'Insert Markdown text at the end of the document (or at the cursor if where="cursor").', { markdown: { type: 'string' }, where: { type: 'string', enum: ['end', 'cursor'] } }, async ({ markdown, where }) => { if (!doc) newDoc('', 'Untitled document'); if (where === 'cursor' && page.contains(getSelection().anchorNode)) exec('insertHTML', mdToHtml(markdown)); else { page.insertAdjacentHTML('beforeend', mdToHtml(markdown)); save(); } return { ok: true }; }, ['markdown']),
      T('replace_selection', 'Replace the selection', 'Replace the currently selected text with new text.', { text: { type: 'string' } }, async ({ text }) => { if (getSelection().isCollapsed) return { error: 'Nothing is selected' }; exec('insertText', text); return { ok: true }; }),
      T('new_document', 'Create a document', 'Create a new document from Markdown.', { title: { type: 'string' }, markdown: { type: 'string' } }, async ({ title, markdown }) => { newDoc(`<h1 class="title">${escapeHtml(title)}</h1>` + mdToHtml(markdown), title); return { ok: true }; }),
    ],
  };
}

/* ---------- Helpers ---------- */
export function countWords(t) { return (String(t).match(/[\p{L}\p{N}’']+/gu) || []).length; }
function syllables(w) { w = w.toLowerCase().replace(/[^a-z]/g, ''); if (!w) return 0; if (w.length <= 3) return 1; w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, ''); return Math.max(1, (w.match(/[aeiouy]{1,2}/g) || []).length); }

const MISSPELL = { teh: 'the', recieve: 'receive', seperate: 'separate', definately: 'definitely', occured: 'occurred', untill: 'until', wich: 'which', alot: 'a lot', becuase: 'because', beleive: 'believe', accomodate: 'accommodate', acheive: 'achieve', adress: 'address', begining: 'beginning', calender: 'calendar', commited: 'committed', concious: 'conscious', embarass: 'embarrass', enviroment: 'environment', existance: 'existence', foriegn: 'foreign', goverment: 'government', grammer: 'grammar', independant: 'independent', knowlege: 'knowledge', liason: 'liaison', maintainance: 'maintenance', neccessary: 'necessary', noticable: 'noticeable', occassion: 'occasion', persue: 'pursue', posession: 'possession', prefered: 'preferred', publically: 'publicly', recomend: 'recommend', refered: 'referred', relevent: 'relevant', rythm: 'rhythm', succesful: 'successful', suprise: 'surprise', tommorow: 'tomorrow', tounge: 'tongue', truely: 'truly', wierd: 'weird', thier: 'their', freind: 'friend', beautifull: 'beautiful', finaly: 'finally', realy: 'really', basicly: 'basically', completly: 'completely', differnt: 'different', experiance: 'experience', immediatly: 'immediately', interupt: 'interrupt', lenght: 'length', libary: 'library', millenium: 'millennium', mispell: 'misspell', peice: 'piece', priviledge: 'privilege', questionaire: 'questionnaire', reccomend: 'recommend', remeber: 'remember', sieze: 'seize', speach: 'speech', tecnology: 'technology', threshhold: 'threshold', usefull: 'useful', vaccum: 'vacuum', writting: 'writing', arguement: 'argument', buisness: 'business', cemetary: 'cemetery', collegue: 'colleague', comming: 'coming', dissapoint: 'disappoint', excercise: 'exercise', febuary: 'February', fourty: 'forty', guage: 'gauge', happend: 'happened', hieght: 'height', humourous: 'humorous', ignorence: 'ignorance', jewelery: 'jewelry', medecine: 'medicine', mischevious: 'mischievous', naturaly: 'naturally', ocurrence: 'occurrence', pavillion: 'pavilion', playwrite: 'playwright', reciept: 'receipt', resturant: 'restaurant', sentance: 'sentence', supercede: 'supersede', tendancy: 'tendency', thorogh: 'thorough', wether: 'whether', youself: 'yourself', occurence: 'occurrence', accross: 'across', agressive: 'aggressive', apparantly: 'apparently', aquire: 'acquire', basicaly: 'basically', carribean: 'Caribbean', definatly: 'definitely', enviorment: 'environment', familar: 'familiar', goverment_: 'government', imediately: 'immediately', persistant: 'persistent', untill_: 'until' };
const FILLERS = ['very', 'really', 'just', 'actually', 'basically', 'literally', 'totally', 'quite', 'somewhat', 'kind of', 'sort of'];

export function proofread(text) {
  const out = []; const add = (kind, msg, find, fix) => out.push({ kind, msg, find, fix });
  for (const m of text.matchAll(/\b([A-Za-z]+)\b/g)) { const w = m[1]; const fix = MISSPELL[w.toLowerCase()]; if (fix) add('Spelling', `“${w}” looks misspelled.`, w, w[0] === w[0].toUpperCase() ? fix[0].toUpperCase() + fix.slice(1) : fix); }
  for (const m of text.matchAll(/\b(\w+)\s+\1\b/gi)) if (!/^(had|that|very|bye|ha|no|so)$/i.test(m[1])) add('Repeated word', `“${m[1]} ${m[1]}” repeats a word.`, m[0], m[1]);
  for (const m of text.matchAll(/ {2,}/g)) { add('Spacing', 'Extra spaces.', m[0], ' '); break; }
  for (const m of text.matchAll(/(?:^|[.!?]\s+)([a-z][a-z]+)/g)) add('Capitalization', `Start the sentence with a capital: “${m[1]}”.`, m[1], m[1][0].toUpperCase() + m[1].slice(1));
  for (const m of text.matchAll(/(^|\s)i(\s|')/g)) { add('Capitalization', 'The word “I” is always capitalized.', m[0], m[0].replace('i', 'I')); }
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const s of sentences) { const n = countWords(s); if (n > 35) add('Readability', `Long sentence (${n} words). Consider splitting it.`, s.slice(0, 40), null); }
  for (const m of text.matchAll(/\b(am|is|are|was|were|be|been|being)\s+(\w+ed)\b/gi)) add('Style', `Possible passive voice: “${m[0]}”. Active voice is often clearer.`, m[0], null);
  for (const f of FILLERS) for (const m of text.matchAll(new RegExp(`\\b${f}\\b`, 'gi'))) { add('Style', `“${m[0]}” often adds little. Consider removing it.`, m[0], null); break; }
  return out;
}

export function mdToHtml(md) {
  const esc = (s) => escapeHtml(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  const lines = String(md).replace(/\r/g, '').split('\n'); let html = '', list = null, i = 0;
  const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) { closeList(); const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; html += `<pre>${escapeHtml(buf.join('\n'))}</pre>`; continue; }
    const hm = l.match(/^(#{1,3})\s+(.*)/); if (hm) { closeList(); html += `<h${hm[1].length}>${esc(hm[2])}</h${hm[1].length}>`; i++; continue; }
    const lm = l.match(/^\s*([-*+]|\d+\.)\s+(.*)/); if (lm) { const t = /\d/.test(lm[1]) ? 'ol' : 'ul'; if (list !== t) { closeList(); html += `<${t}>`; list = t; } html += `<li>${esc(lm[2])}</li>`; i++; continue; }
    closeList();
    if (/^>\s?/.test(l)) { html += `<blockquote>${esc(l.replace(/^>\s?/, ''))}</blockquote>`; i++; continue; }
    if (/^(-{3,}|\*{3,})$/.test(l.trim())) { html += '<hr>'; i++; continue; }
    if (!l.trim()) { i++; continue; }
    const buf = [l]; i++; while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|\s*([-*+]|\d+\.)\s|>)/.test(lines[i])) buf.push(lines[i++]);
    html += `<p>${buf.map(esc).join('<br>')}</p>`;
  }
  closeList(); return html;
}

export function toMarkdown(root) {
  const walk = (n) => {
    if (n.nodeType === 3) return n.nodeValue.replace(/\s+/g, ' ');
    if (n.nodeType !== 1) return '';
    const inner = () => [...n.childNodes].map(walk).join('');
    switch (n.tagName) {
      case 'H1': return `\n# ${inner().trim()}\n\n`; case 'H2': return `\n## ${inner().trim()}\n\n`; case 'H3': return `\n### ${inner().trim()}\n\n`;
      case 'P': case 'DIV': return `${inner().trim()}\n\n`; case 'BR': return '  \n';
      case 'STRONG': case 'B': return `**${inner()}**`; case 'EM': case 'I': return `*${inner()}*`; case 'CODE': return '`' + inner() + '`';
      case 'A': return `[${inner()}](${n.getAttribute('href')})`; case 'BLOCKQUOTE': return '> ' + inner().trim() + '\n\n';
      case 'PRE': return '```\n' + n.textContent + '\n```\n\n'; case 'HR': return '\n---\n\n';
      case 'UL': return [...n.children].map((li) => (n.classList.contains('checklist') ? `- [${li.classList.contains('done') ? 'x' : ' '}] ` : '- ') + walk(li).trim()).join('\n') + '\n\n';
      case 'OL': return [...n.children].map((li, i) => `${i + 1}. ` + walk(li).trim()).join('\n') + '\n\n';
      case 'LI': return inner(); case 'IMG': return `![${n.alt || ''}](image)`;
      case 'TABLE': { const rows = [...n.querySelectorAll('tr')].map((r) => [...r.children].map((c) => c.textContent.trim())); if (!rows.length) return ''; return '| ' + rows[0].join(' | ') + ' |\n|' + rows[0].map(() => ' --- |').join('') + '\n' + rows.slice(1).map((r) => '| ' + r.join(' | ') + ' |').join('\n') + '\n\n'; }
      default: return inner();
    }
  };
  return walk(root).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Headings and (nested) lists as a Markdown outline, for a mind map. The title is left out: it becomes the center. */
function outlineText(root) {
  const lines = [];
  const list = (el, d) => { for (const li of el.children) { if (li.tagName !== 'LI') continue; const own = [...li.childNodes].filter((n) => !(n.nodeType === 1 && /^(UL|OL)$/.test(n.tagName))).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim(); if (own) lines.push('  '.repeat(d) + '- ' + own.slice(0, 120)); for (const sub of li.children) if (/^(UL|OL)$/.test(sub.tagName)) list(sub, d + 1); } };
  for (const n of root.children) {
    if (/^H[1-3]$/.test(n.tagName) && !n.classList.contains('title')) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) lines.push('#'.repeat(+n.tagName[1]) + ' ' + t.slice(0, 120)); }
    else if (n.tagName === 'UL' || n.tagName === 'OL') list(n, 0);
  }
  return lines.join('\n');
}
function outlineSlides(root) {
  const slides = []; let cur = null;
  for (const n of root.children) {
    if (/^H[1-3]$/.test(n.tagName)) { cur = { title: n.textContent.trim(), bullets: [] }; slides.push(cur); }
    else if (cur) { if (n.tagName === 'UL' || n.tagName === 'OL') cur.bullets.push(...[...n.children].map((li) => li.textContent.trim())); else if (n.textContent.trim()) cur.bullets.push(n.textContent.trim().slice(0, 160)); }
  }
  return slides.length ? slides.map((s) => ({ ...s, bullets: s.bullets.slice(0, 6) })) : [{ title: root.textContent.slice(0, 60), bullets: [] }];
}

/* ---------- .docx export / import ---------- */
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
async function toDocx(root, title) {
  // Collect images first (async), so the XML writer below can stay synchronous.
  const images = new Map(); const media = []; let picId = 1;
  for (const img of root.querySelectorAll('img')) {
    try {
      let blob = await (await fetch(img.src)).blob(); let ext = /png/.test(blob.type) ? 'png' : /jpe?g/.test(blob.type) ? 'jpeg' : '';
      const bmp = await createImageBitmap(blob);
      if (!ext) { const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0); blob = await new Promise((r) => c.toBlob(r, 'image/png')); ext = 'png'; }
      const shown = img.width || bmp.width; const wpx = Math.min(624, shown, bmp.width); const hpx = wpx * (bmp.height / bmp.width);
      const n = media.length + 1; media.push({ name: `word/media/image${n}.${ext}`, data: blob });
      images.set(img, { rid: 'rIdImg' + n, cx: Math.round(wpx * 9525), cy: Math.round(hpx * 9525), id: picId++, file: `image${n}.${ext}` });
    } catch { /* unreadable image: skip it */ }
  }
  const drawing = (im) => `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${im.cx}" cy="${im.cy}"/><wp:docPr id="${im.id}" name="Picture ${im.id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${im.id}" name="${im.file}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${im.rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${im.cx}" cy="${im.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  const runs = (node, fmt = {}) => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (!n.nodeValue) continue; out += `<w:r><w:rPr>${fmt.b ? '<w:b/>' : ''}${fmt.i ? '<w:i/>' : ''}${fmt.u ? '<w:u w:val="single"/>' : ''}${fmt.s ? '<w:strike/>' : ''}${fmt.code ? '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>' : ''}${fmt.color ? `<w:color w:val="${fmt.color}"/>` : ''}</w:rPr><w:t xml:space="preserve">${xmlEsc(n.nodeValue)}</w:t></w:r>`; }
      else if (n.nodeType === 1) {
        if (n.tagName === 'BR') { out += '<w:r><w:br/></w:r>'; continue; }
        if (n.tagName === 'IMG') { const im = images.get(n); if (im) out += drawing(im); continue; }
        if (n.tagName === 'UL' || n.tagName === 'OL') continue; // nested lists are written as their own paragraphs
        const f = { ...fmt }; if (/^(B|STRONG)$/.test(n.tagName)) f.b = true; if (/^(I|EM)$/.test(n.tagName)) f.i = true; if (n.tagName === 'U') f.u = true; if (/^(S|STRIKE|DEL)$/.test(n.tagName)) f.s = true; if (n.tagName === 'CODE') f.code = true;
        if (n.style?.fontWeight === 'bold' || +n.style?.fontWeight >= 600) f.b = true; if (n.style?.fontStyle === 'italic') f.i = true;
        const col = n.getAttribute?.('color') || n.style?.color; if (col) { const m = col.match(/^#([0-9a-f]{6})$/i) || (col.match(/rgb\((\d+),\s*(\d+),\s*(\d+)/) && { 1: col.match(/rgb\((\d+),\s*(\d+),\s*(\d+)/).slice(1).map((v) => (+v).toString(16).padStart(2, '0')).join('') }); if (m) f.color = m[1]; }
        out += runs(n, f);
      }
    }
    return out;
  };
  const jc = (n) => { const a = n.style?.textAlign || n.getAttribute?.('align'); return a && a !== 'left' && a !== 'start' ? `<w:jc w:val="${a === 'justify' ? 'both' : a === 'right' || a === 'end' ? 'right' : 'center'}"/>` : ''; };
  const para = (inner, style, extra = '') => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${inner}</w:p>`;
  // Numbering: one bullet definition, and a fresh numbering instance per ordered list so each restarts at 1.
  const nums = ['<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>']; let nextNum = 2;
  const list = (el, lvl) => {
    let out = ''; const ordered = el.tagName === 'OL'; const check = el.classList.contains('checklist');
    let numId = 1; if (ordered) { numId = nextNum++; nums.push(`<w:num w:numId="${numId}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`); }
    for (const li of el.children) {
      if (li.tagName !== 'LI') continue;
      const mark = check ? `<w:r><w:t xml:space="preserve">${li.classList.contains('done') ? '☑' : '☐'} </w:t></w:r>` : '';
      out += para(mark + runs(li), 'ListParagraph', check ? `<w:ind w:left="${360 + lvl * 360}"/>` : `<w:numPr><w:ilvl w:val="${Math.min(lvl, 8)}"/><w:numId w:val="${numId}"/></w:numPr>`);
      for (const sub of li.children) if (sub.tagName === 'UL' || sub.tagName === 'OL') out += list(sub, lvl + 1);
    }
    return out;
  };
  let body = '';
  for (const n of root.children) {
    const t = n.tagName;
    if (t === 'H1') body += para(runs(n), n.classList.contains('title') ? 'Title' : 'Heading1', jc(n));
    else if (t === 'H2') body += para(runs(n), 'Heading2', jc(n)); else if (t === 'H3') body += para(runs(n), 'Heading3', jc(n));
    else if (t === 'BLOCKQUOTE') body += para(runs(n), 'Quote');
    else if (t === 'PRE') body += n.textContent.split('\n').map((l) => para(`<w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${xmlEsc(l)}</w:t></w:r>`, '', '<w:spacing w:after="0"/>')).join('');
    else if (t === 'UL' || t === 'OL') body += list(n, 0);
    else if (t === 'TABLE') { body += '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr>' + [...n.querySelectorAll('tr')].map((r) => '<w:tr>' + [...r.children].map((c) => `<w:tc>${para(runs(c), '', c.tagName === 'TH' ? '' : '')}</w:tc>`).join('') + '</w:tr>').join('') + '</w:tbl>' + para(''); }
    else if (t === 'HR') body += para('', '', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
    else body += para(runs(n), '', jc(n));
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${NS_W}" xmlns:r="${NS_R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body></w:document>`;
  const style = (id, name, size, extra = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/>${id === 'Heading1' ? '<w:outlineLvl w:val="0"/>' : id === 'Heading2' ? '<w:outlineLvl w:val="1"/>' : id === 'Heading3' ? '<w:outlineLvl w:val="2"/>' : ''}</w:pPr><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:b/><w:sz w:val="${size}"/>${extra}</w:rPr></w:style>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${NS_W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Title', 'Title', 56)}${style('Heading1', 'heading 1', 36)}${style('Heading2', 'heading 2', 30)}${style('Heading3', 'heading 3', 26)}<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/><w:contextualSpacing/></w:pPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:left w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:right w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="999999"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="999999"/></w:tblBorders><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
  const lvls = (fmt) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][i % 3]}"/><w:lvlText w:val="${fmt === 'bullet' ? ['•', '◦', '▪'][i % 3] : `%${i + 1}.`}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  const numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="${NS_W}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('bullet')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${lvls('decimal')}</w:abstractNum>${nums.join('')}</w:numbering>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${[...images.values()].map((im) => `<Relationship Id="${im.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${im.file}"/>`).join('')}</Relationships>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' },
    { name: 'word/_rels/document.xml.rels', data: rels },
    { name: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlEsc(title)}</dc:title><dc:creator>Enterprise Writings</dc:creator></cp:coreProperties>` },
    { name: 'word/document.xml', data: doc }, { name: 'word/styles.xml', data: styles }, { name: 'word/numbering.xml', data: numbering }, ...media,
  ]);
}

/** Read a .docx into editor HTML. Images come back as placeholders (data-docx-img="i") plus blobs, so the caller can store them as assets. */
async function fromDocx(file) {
  const files = await unzip(file); const xml = files.get('word/document.xml'); if (!xml) throw new Error('Not a Word document');
  const parse = (bytes) => new DOMParser().parseFromString(zipText(bytes), 'application/xml');
  const d = parse(xml); const W = NS_W;
  const kids = (el, name) => [...el.children].filter((c) => c.namespaceURI === W && c.localName === name);
  const attr = (el, name) => el?.getAttributeNS(W, name) ?? el?.getAttribute('w:' + name);
  // Relationships (images) and numbering formats (bullet vs numbered).
  const rels = new Map(); const relXml = files.get('word/_rels/document.xml.rels');
  if (relXml) for (const r of parse(relXml).getElementsByTagName('Relationship')) rels.set(r.getAttribute('Id'), r.getAttribute('Target'));
  const numFmt = new Map(); const numXml = files.get('word/numbering.xml');
  if (numXml) {
    const nd = parse(numXml); const abs = new Map();
    for (const a of nd.getElementsByTagNameNS(W, 'abstractNum')) { const lv = {}; for (const l of a.getElementsByTagNameNS(W, 'lvl')) lv[attr(l, 'ilvl')] = attr(l.getElementsByTagNameNS(W, 'numFmt')[0], 'val') || 'decimal'; abs.set(attr(a, 'abstractNumId'), lv); }
    for (const n of nd.getElementsByTagNameNS(W, 'num')) numFmt.set(attr(n, 'numId'), abs.get(attr(n.getElementsByTagNameNS(W, 'abstractNumId')[0], 'val')) || {});
  }
  const images = [];
  const on = (rPr, name) => { const e = rPr?.getElementsByTagNameNS(W, name)[0]; if (!e) return false; const v = attr(e, 'val'); return v !== '0' && v !== 'false' && v !== 'none'; };
  const runHtml = (r) => {
    let s = '';
    for (const c of r.children) {
      if (c.localName === 't') s += escapeHtml(c.textContent);
      else if (c.localName === 'br') s += '<br>';
      else if (c.localName === 'tab') s += '&emsp;';
      else if (c.localName === 'drawing' || c.localName === 'pict') {
        const blip = c.getElementsByTagNameNS('http://schemas.openxmlformats.org/drawingml/2006/main', 'blip')[0]; const rid = blip?.getAttributeNS(NS_R, 'embed') || blip?.getAttribute('r:embed');
        const target = rid && rels.get(rid); const bytes = target && files.get('word/' + target.replace(/^\/?word\//, '').replace(/^\.\//, ''));
        if (bytes) { const ext = target.split('.').pop().toLowerCase(); images.push(new Blob([bytes], { type: ext === 'png' ? 'image/png' : ext === 'gif' ? 'image/gif' : 'image/jpeg' })); s += `<img data-docx-img="${images.length - 1}" alt="">`; }
      }
    }
    const rPr = kids(r, 'rPr')[0];
    if (on(rPr, 'b')) s = `<strong>${s}</strong>`; if (on(rPr, 'i')) s = `<em>${s}</em>`; if (on(rPr, 'u')) s = `<u>${s}</u>`; if (on(rPr, 'strike')) s = `<s>${s}</s>`;
    return s;
  };
  const inlineHtml = (p) => { let s = ''; for (const c of p.children) { if (c.localName === 'r') s += runHtml(c); else if (c.localName === 'hyperlink' || c.localName === 'ins' || c.localName === 'smartTag' || c.localName === 'sdt') for (const r of c.getElementsByTagNameNS(W, 'r')) s += runHtml(r); } return s; };
  let html = ''; let open = []; // stack of open list tags
  const closeLists = (to = 0) => { while (open.length > to) html += `</${open.pop()}>`; };
  const body = d.getElementsByTagNameNS(W, 'body')[0]; if (!body) return { html: '', images };
  for (const el of body.children) {
    if (el.localName === 'tbl') {
      closeLists();
      html += '<table><tbody>' + kids(el, 'tr').map((tr) => '<tr>' + kids(tr, 'tc').map((tc) => `<td>${kids(tc, 'p').map(inlineHtml).join('<br>') || '<br>'}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
      continue;
    }
    if (el.localName !== 'p') continue;
    const pPr = kids(el, 'pPr')[0]; const style = attr(pPr?.getElementsByTagNameNS(W, 'pStyle')[0], 'val') || '';
    const numPr = pPr?.getElementsByTagNameNS(W, 'numPr')[0]; const inner = inlineHtml(el);
    if (numPr) {
      const lvl = +(attr(numPr.getElementsByTagNameNS(W, 'ilvl')[0], 'val') || 0); const id = attr(numPr.getElementsByTagNameNS(W, 'numId')[0], 'val');
      if (id !== '0') {
        const tag = (numFmt.get(id)?.[lvl] || 'bullet') === 'bullet' ? 'ul' : 'ol';
        closeLists(lvl + 1); while (open.length < lvl + 1) { html += `<${tag}>`; open.push(tag); }
        if (open[lvl] !== tag) { closeLists(lvl); html += `<${tag}>`; open.push(tag); }
        html += `<li>${inner || '<br>'}</li>`; continue;
      }
    }
    closeLists();
    const align = attr(pPr?.getElementsByTagNameNS(W, 'jc')[0], 'val'); const st = align && align !== 'left' && align !== 'start' ? ` style="text-align:${align === 'both' ? 'justify' : align === 'end' ? 'right' : align}"` : '';
    const tag = /^Title/i.test(style) ? 'h1' : /^(Heading1|heading 1)$/i.test(style) ? 'h1' : /^(Heading2|heading 2)$/i.test(style) ? 'h2' : /^(Heading[3-6]|heading [3-6])$/i.test(style) ? 'h3' : /Quote/i.test(style) ? 'blockquote' : 'p';
    html += `<${tag}${/^Title/i.test(style) ? ' class="title"' : ''}${st}>${inner || '<br>'}</${tag}>`;
  }
  closeLists();
  return { html, images };
}
