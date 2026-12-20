// Safe Markdown renderer for AI responses. All text is escaped; only https links are kept.
import { escapeHtml, h, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';

function inline(s) {
  let t = escapeHtml(s);
  const codes = [];
  t = t.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>').replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  t = t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  return t;
}

/**
 * Render markdown into an element. opts.onCode(lang, code) adds an "Open in Code" button; opts.codeActions: [{label, icon, run(lang, code)}]
 */
export function renderMarkdown(md, opts = {}) {
  const root = h('div.md');
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  let i = 0, html = '';
  const blocks = [];
  const flush = () => { if (html) { root.insertAdjacentHTML('beforeend', html); html = ''; } };
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^\s*```\s*([\w+#.-]*)\s*(.*)$/);
    if (fence) {
      const lang = fence[1] || ''; const meta = fence[2] || ''; const buf = []; i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++; flush();
      root.appendChild(codeBlock(lang, buf.join('\n'), meta, opts));
      continue;
    }
    if (/^\s*$/.test(line)) { i++; continue; }
    const hd = line.match(/^(#{1,6})\s+(.*)$/);
    if (hd) { html += `<h${Math.min(6, hd[1].length + 1)}>${inline(hd[2])}</h${Math.min(6, hd[1].length + 1)}>`; i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { html += '<hr>'; i++; continue; }
    if (/^\s*>/.test(line)) { const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, '')); html += `<blockquote>${buf.map(inline).join('<br>')}</blockquote>`; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(line); i += 2; const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
      html += `<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    const li = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (li) {
      const ordered = /\d/.test(li[2]); const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (!m) { if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1] += ' ' + lines[i].trim(); i++; continue; } break; }
        items.push(m[3]); i++;
      }
      const tag = ordered ? 'ol' : 'ul';
      html += `<${tag}>${items.map((t) => { const task = t.match(/^\[([ xX])\]\s+(.*)$/); return task ? `<li class="task"><span class="tick ${task[1] !== ' ' ? 'on' : ''}"></span>${inline(task[2])}</li>` : `<li>${inline(t)}</li>`; }).join('')}</${tag}>`;
      continue;
    }
    const para = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*>|\s*([-*+]|\d+[.)])\s|\s*\|)/.test(lines[i])) para.push(lines[i++]);
    html += `<p>${para.map(inline).join('<br>')}</p>`;
  }
  flush();
  return root;
}

function codeBlock(lang, code, meta, opts) {
  const file = (meta.match(/(?:file|title)=["']?([^"'\s]+)/) || [])[1];
  const copyBtn = h('button.md-code-btn', { type: 'button', onclick: async () => { await copyText(code); copyBtn.lastChild.textContent = 'Copied'; setTimeout(() => (copyBtn.lastChild.textContent = 'Copy'), 1200); } }, icon('copy', 13), h('span', 'Copy'));
  const actions = (opts.codeActions || []).map((a) => h('button.md-code-btn', { type: 'button', onclick: () => a.run(lang, code, file) }, icon(a.icon, 13), h('span', a.label)));
  return h('div.md-code', h('div.md-code-head', h('span.md-code-lang', file || lang || 'text'), h('div.row', ...actions, copyBtn)), h('pre', h('code', code)));
}
