// The Commands panel in Enterprise Code: a readable list of each language's everyday commands,
// with search, and buttons to insert an example at the cursor, copy it, or put a command in the Terminal.
import * as CM from 'codemirror';
import { h, clear, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { iconBtn, select, textInput, toast, dropdown, button } from '../../core/ui.js';
import { REF_LANGS, refLangFor, loadReference, searchReference, tokenize } from './reference/index.js';

/** Fill an element with highlighted code. */
export function highlightInto(el, code, lang) {
  for (const [kind, text] of tokenize(code, lang)) el.append(kind ? h('span.cr-' + kind, text) : document.createTextNode(text));
  return el;
}

/* ---------- Inserting an example into the editor ---------- */
// Lines at the start of an example that belong at the top of the file (includes, imports, using…).
const IMPORT_RE = {
  cpp: /^#include\s*[<"]/, c: /^#include\s*[<"]/,
  python: /^(import\s+[\w.]+(\s+as\s+\w+)?\s*$|from\s+[\w.]+\s+import\s)/,
  java: /^import\s+(static\s+)?[\w.*]+;/, kotlin: /^import\s+[\w.*]+$/,
  csharp: /^using\s+(static\s+)?[\w.]+(\s*=\s*[\w.<>]+)?;/, rust: /^use\s+[\w:{}, *]+;/,
  javascript: /^import\s.+\sfrom\s+['"]|^import\s+['"]/, typescript: /^import\s.+\sfrom\s+['"]|^import\s+['"]/,
  swift: /^import\s+\w+\s*$/, ruby: /^require(_relative)?\s+['"]/, go: /^import\s+"[^"]+"\s*$/, php: /^use\s+[\w\\]+;/,
};

/** Split an example into its import lines and the rest. */
export function splitImports(code, lang) {
  const re = IMPORT_RE[lang]; const lines = code.split('\n');
  if (!re) return { imports: [], body: code };
  let i = 0; const imports = [];
  if (lang === 'go' && /^import\s*\(\s*$/.test(lines[0]?.trim() || '')) { // import ( "a" "b" ) → one line each
    const close = lines.findIndex((l) => l.trim() === ')');
    if (close > 0) { for (const l of lines.slice(1, close)) { const m = l.trim().match(/^"[^"]+"$/); if (m) imports.push('import ' + m[0]); } i = close + 1; }
  }
  while (i < lines.length && (re.test(lines[i].trim()) || (!lines[i].trim() && imports.length))) { if (lines[i].trim()) imports.push(lines[i].trim()); i++; }
  return { imports, body: lines.slice(i).join('\n') };
}

/** Where to add import lines in a file (skipping those already there): { at, text } or null. */
export function placeImports(src, imports, lang) {
  const re = IMPORT_RE[lang]; const lines = src.split('\n');
  const have = new Set(lines.map((l) => l.trim()));
  let need = imports.filter((l) => !have.has(l));
  if (lang === 'go') need = need.filter((l) => { const pkg = l.match(/"[^"]+"/)[0]; return !lines.some((x) => x.trim() === pkg || x.trim() === 'import ' + pkg); });
  if (!need.length) return null;
  const offsetOfLine = (n) => { let o = 0; for (let k = 0; k < n && k < lines.length; k++) o += lines[k].length + 1; return Math.min(o, src.length); };
  const scan = Math.min(lines.length, 400);
  if (lang === 'go') {
    const open = lines.findIndex((l, k) => k < scan && /^import\s*\(\s*$/.test(l.trim()));
    if (open >= 0) { const close = lines.findIndex((l, k) => k > open && l.trim() === ')'); if (close > 0) return { at: offsetOfLine(close), text: need.map((l) => '\t' + l.match(/"[^"]+"/)[0] + '\n').join('') }; }
  }
  let last = -1; for (let k = 0; k < scan; k++) if (re.test(lines[k].trim())) last = k;
  if (last >= 0) {
    if (last === lines.length - 1) return { at: src.length, text: '\n' + need.join('\n') };
    return { at: offsetOfLine(last + 1), text: need.join('\n') + '\n' };
  }
  // No imports yet: after a package/namespace line, a PHP opening tag or a script's first comment lines.
  let after = -1;
  const headRe = { java: /^package\s/, kotlin: /^package\s/, go: /^package\s/, php: /^<\?php/, python: /^#(!|.*coding[:=])/, ruby: /^#!/ }[lang];
  if (headRe) for (let k = 0; k < Math.min(scan, 5); k++) if (headRe.test(lines[k].trim())) after = k;
  if (after >= 0) return { at: offsetOfLine(after + 1), text: '\n' + need.join('\n') + '\n' + (lines[after + 1]?.trim() ? '\n' : '') };
  return { at: 0, text: need.join('\n') + (src.trim() ? '\n\n' : '\n') };
}

const leadOf = (l) => l.match(/^[ \t]*/)[0];
/** The indent step a text uses: '\t' or a number of spaces (null when nothing is indented). */
function indentUnit(text) {
  let tabs = 0, spaces = 0, min = 99;
  for (const l of text.split('\n')) { if (!l.trim()) continue; const lead = leadOf(l); if (!lead) continue; if (lead[0] === '\t') tabs++; else { spaces++; min = Math.min(min, lead.length); } }
  if (!tabs && !spaces) return null;
  return tabs > spaces ? '\t' : ' '.repeat(Math.max(2, Math.min(min, 8)));
}
/** Re-indent an example from its own indent step to the file's. */
export function reindent(body, docText, lang) {
  const lines = body.split('\n');
  const minLead = Math.min(...lines.filter((l) => l.trim()).map((l) => leadOf(l).replace(/\t/g, '    ').length), 99);
  const own = indentUnit(body) || '    '; const ownWidth = own === '\t' ? 4 : own.length;
  const target = indentUnit(docText) || (lang === 'go' ? '\t' : own);
  return lines.map((l) => {
    if (!l.trim()) return '';
    const width = leadOf(l).replace(/\t/g, ' '.repeat(ownWidth)).length - (minLead === 99 ? 0 : minLead);
    const levels = Math.floor(width / ownWidth), extra = width % ownWidth;
    return target.repeat(levels) + ' '.repeat(extra) + l.trimStart();
  }).join('\n');
}

/** Insert an example at the cursor: imports go to the top, the rest on the cursor's line (or below it). Returns the added import lines. */
export function insertSnippet(view, code, lang) {
  const { state } = view; const docText = state.doc.toString();
  if (!docText.trim()) { // an empty file: the example exactly as written
    view.dispatch({ changes: { from: 0, to: state.doc.length, insert: code + '\n' }, selection: CM.EditorSelection.single(0, code.length), scrollIntoView: true, userEvent: 'input.paste' }); view.focus();
    return { added: [], inserted: true };
  }
  const { imports, body } = splitImports(code, lang);
  const imp = imports.length ? placeImports(docText, imports, lang) : null;
  const added = imp ? imp.text.split('\n').map((l) => l.trim()).filter(Boolean) : [];
  const specs = []; let range = null;
  if (body.trim()) {
    const line = state.doc.lineAt(state.selection.main.head); let indent = leadOf(line.text);
    if (line.text.trim() && /[{:([]\s*$/.test(line.text)) indent += indentUnit(docText) || (lang === 'go' ? '\t' : '    '); // inside the block this line opens
    const lines = reindent(body.replace(/^\n+|\s+$/g, ''), docText, lang).split('\n').map((l) => (l ? indent + l : l));
    let at = line.to, to = line.to, text = '\n' + lines.join('\n');
    if (!line.text.trim()) { at = line.from; text = lines.join('\n'); }
    if (imp && imp.at >= at && imp.at <= to) { text = imp.text + text; specs.push({ from: at, to, insert: text }); }
    else { if (imp) specs.push({ from: imp.at, insert: imp.text }); specs.push({ from: at, to, insert: text }); }
    range = { at, to, lead: text.startsWith('\n') ? 1 : 0 };
  } else if (imp) specs.push({ from: imp.at, insert: imp.text });
  if (!specs.length) return { added, inserted: false };
  const changes = state.changes(specs);
  const tr = { changes, scrollIntoView: true, userEvent: 'input.paste' };
  if (range) { const from = changes.mapPos(range.at, -1) + range.lead, end = changes.mapPos(range.to, 1); tr.selection = CM.EditorSelection.single(from, end); }
  view.dispatch(tr); view.focus();
  return { added, inserted: !!range };
}

/* ---------- The panel ---------- */
export function createCommandsPanel({ getView, getFile, toTerminal, askAI, onClose }) {
  let lang = null, ref = null, query = '', loading = null, lastFile = null;
  const collapsed = new Set();
  const langSel = select({ options: [{ value: '', label: 'Choose a language…' }, ...REF_LANGS.map((l) => ({ value: l.id, label: l.name }))], value: '', onChange: (v) => setLang(v || null), cls: 'code-cmds-lang', title: 'Language' });
  const search = textInput({ placeholder: 'Search, e.g. “read a file” or “sort”', onInput: debounce((v) => { query = v; render(); }, 110) });
  search.classList.add('code-cmds-q');
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) { search.value = ''; query = ''; render(); } });
  const count = h('span.code-cmds-count');
  const body = h('div.code-cmds-body');
  const jump = iconBtn('list-tree', 'Jump to a section', (e) => { if (!ref) return; dropdown(e.currentTarget, ref.sections.map((s) => ({ label: s.title, onClick: () => { query = ''; search.value = ''; collapsed.delete(s.title); render(); body.querySelector(`[data-sec="${CSS.escape(s.title)}"]`)?.scrollIntoView({ block: 'start' }); } })), { alignRight: true, minWidth: 220 }); }, { size: 'sm' });
  const el = h('div.code-cmds',
    h('div.code-cmds-head', icon('book-open', 14), h('span.code-cmds-title', 'Commands'), langSel, h('div.spacer'), iconBtn('x', 'Close the command list', () => onClose?.(), { size: 'sm' })),
    h('div.code-cmds-search', icon('search', 13), search, count, jump),
    body);

  async function setLang(id) {
    lang = id; langSel.value = id || ''; ref = null; collapsed.clear();
    if (!id) { render(); return; }
    const want = id; loading = want; render();
    try { const r = await loadReference(id); if (lang === want) { ref = r; loading = null; render(); } }
    catch (e) { if (lang === want) { loading = null; clear(body).append(h('div.code-cmds-empty', e.message)); } }
  }

  function entry(it) {
    const pre = highlightInto(h('pre.code-cmd-code.selectable'), it.code, lang);
    const copy = () => { navigator.clipboard?.writeText(it.code).then(() => toast('Copied', { ms: 1200 }), () => toast('Could not copy', { kind: 'warn' })); };
    const insert = () => {
      const view = getView(); const file = getFile();
      if (!view || !file) { toast('Open a file first, then click where the code should go.'); return; }
      const fileLang = refLangFor(file);
      if (fileLang && fileLang !== lang && !(fileLang === 'c' && lang === 'cpp') && !(fileLang === 'javascript' && lang === 'typescript') && !(fileLang === 'typescript' && lang === 'javascript')) toast(`Heads up: this is ${REF_LANGS.find((l) => l.id === lang)?.name || lang} code and ${file} is ${REF_LANGS.find((l) => l.id === fileLang)?.name || 'another language'}.`, { kind: 'warn', ms: 4000 });
      const r = insertSnippet(view, it.code, lang);
      toast(r.added.length ? `Inserted. Added at the top: ${r.added.join(', ')}` : r.inserted ? 'Inserted at the cursor. Press Ctrl+Z to undo.' : 'Already in the file.', { kind: 'ok', ms: 2600 });
    };
    const actions = it.terminal
      ? [iconBtn('terminal', 'Put this command in the Terminal (press Enter there to run it)', () => toTerminal(it.code), { size: 'sm' }), iconBtn('copy', 'Copy', copy, { size: 'sm' })]
      : [iconBtn('corner-down-left', 'Insert at the cursor', insert, { size: 'sm' }), iconBtn('copy', 'Copy', copy, { size: 'sm' })];
    return h('div.code-cmd', { dataset: { title: it.title } },
      h('div.code-cmd-head', h('span.code-cmd-title', it.title), it.terminal ? h('span.code-cmd-tag', icon('terminal', 10), 'Terminal') : null, h('div.code-cmd-actions', ...actions)),
      pre, it.desc ? h('div.code-cmd-desc', it.desc) : null);
  }

  function render() {
    clear(body); count.textContent = '';
    if (!lang) {
      const file = getFile();
      body.append(h('div.code-cmds-empty', h('div.code-cmds-empty-title', 'Pick a language'),
        h('div.muted', file ? `There is no command list for ${file.split('/').pop()} yet. Pick a language to read its commands.` : 'Open a file to see its language’s commands here, or pick one:'),
        h('div.code-cmds-langs', ...REF_LANGS.map((l) => button({ label: l.name, size: 'sm', onClick: () => setLang(l.id) })))));
      return;
    }
    if (loading || !ref) { body.append(h('div.code-cmds-empty.muted', 'Loading…')); return; }
    const secs = searchReference(ref, query); const n = secs.reduce((a, s) => a + s.items.length, 0);
    if (query.trim()) count.textContent = `${n} found`;
    if (!n) {
      body.append(h('div.code-cmds-empty', h('div', `No ${ref.name} commands match “${query.trim()}”.`), h('div.muted', 'Try fewer or other words, or ask the AI.'),
        askAI ? button({ label: `Ask the AI how in ${ref.name}`, icon: 'sparkles', size: 'sm', variant: 'subtle', onClick: () => askAI(`How do I ${query.trim()} in ${ref.name}? Show a short example and explain it simply.`) }) : null));
      return;
    }
    for (const s of secs) {
      const shut = !query.trim() && collapsed.has(s.title);
      body.append(h('div.code-cmds-sec', { dataset: { sec: s.title } },
        h('button.code-cmds-sec-head', { type: 'button', onclick: () => { if (query.trim()) return; shut ? collapsed.delete(s.title) : collapsed.add(s.title); render(); } }, icon(shut ? 'chevron-right' : 'chevron-down', 13), h('span', s.title), h('span.code-cmds-sec-n', String(s.items.length))),
        shut ? null : h('div', ...s.items.map(entry))));
    }
  }

  return {
    el,
    /** Switch to the language of a newly opened file (a language picked by hand stays while that file stays open). */
    followFile(path) { if (path === lastFile) return; lastFile = path; const id = refLangFor(path); if (id && id !== lang) setLang(id); },
    /** Show the list for a language (or the open file's), optionally searching for something. */
    show({ language, find } = {}) {
      const id = language || refLangFor(getFile()) || lang;
      if (id && id !== lang) setLang(id); else if (!id) render();
      if (find != null) { search.value = find; query = find; render(); }
      requestAnimationFrame(() => search.focus());
    },
    get lang() { return lang; },
    refresh: render,
  };
}
