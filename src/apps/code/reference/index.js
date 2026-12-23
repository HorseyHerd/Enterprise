// The command reference in Enterprise Code: for each language, the everyday commands, syntax and library calls
// with a plain explanation, ready to read, copy or insert. Each language lives in a text file next to this one:
//   § Section title
//   ¶ Entry title | search words [terminal]
//   code lines…
//   » Explanation (one or more lines)
// "[terminal]" marks commands for the terminal (copied or put in the Terminal) instead of code for the file.
// No DOM here, so tests can use it in Node.

export const REF_LANGS = [
  { id: 'cpp', name: 'C++' }, { id: 'c', name: 'C' }, { id: 'csharp', name: 'C#' }, { id: 'rust', name: 'Rust' },
  { id: 'python', name: 'Python' }, { id: 'java', name: 'Java' }, { id: 'go', name: 'Go' }, { id: 'javascript', name: 'JavaScript' },
  { id: 'typescript', name: 'TypeScript' }, { id: 'kotlin', name: 'Kotlin' }, { id: 'swift', name: 'Swift' }, { id: 'php', name: 'PHP' },
  { id: 'ruby', name: 'Ruby' }, { id: 'lua', name: 'Lua' }, { id: 'bash', name: 'Bash (shell)' }, { id: 'sql', name: 'SQL' },
];
const EXT = { cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', ino: 'cpp', c: 'c', h: 'c', cs: 'csharp', csx: 'csharp', rs: 'rust', py: 'python', pyw: 'python', java: 'java', go: 'go', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript', kt: 'kotlin', kts: 'kotlin', swift: 'swift', php: 'php', rb: 'ruby', lua: 'lua', sh: 'bash', bash: 'bash', zsh: 'bash', sql: 'sql' };
/** The reference language for a file path (null when there is none). */
export const refLangFor = (path) => (path ? EXT[(String(path).split('.').pop() || '').toLowerCase()] || null : null);

/** Parse one language's text file into { name, sections: [{ title, items: [{ title, keys, code, desc, terminal }] }] }. */
export function parseReference(text, id = '') {
  const out = { id, name: REF_LANGS.find((l) => l.id === id)?.name || id, sections: [] };
  let sec = null, item = null, inDesc = false;
  const finish = () => { if (!item) return; item.code = item.code.join('\n').replace(/\s+$/, ''); item.desc = item.desc.join(' ').trim(); item = null; };
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    if (raw.startsWith('§')) { finish(); sec = { title: raw.slice(1).trim(), items: [] }; out.sections.push(sec); continue; }
    if (raw.startsWith('¶')) {
      finish(); if (!sec) { sec = { title: 'Commands', items: [] }; out.sections.push(sec); }
      let head = raw.slice(1).trim(); const terminal = /\[terminal\]\s*$/.test(head); head = head.replace(/\s*\[terminal\]\s*$/, '');
      const [title, keys = ''] = head.split('|').map((s) => s.trim());
      item = { title, keys, code: [], desc: [], terminal }; sec.items.push(item); inDesc = false; continue;
    }
    if (!item) continue;
    if (raw.startsWith('»')) { inDesc = true; item.desc.push(raw.slice(1).trim()); continue; }
    if (inDesc) { if (raw.trim()) item.desc.push(raw.trim()); continue; }
    if (!item.code.length && !raw.trim()) continue; // blank lines before the code
    item.code.push(raw);
  }
  finish();
  return out;
}

const cache = new Map();
/** Load (once) and parse a language's reference. */
export function loadReference(id) {
  if (!REF_LANGS.some((l) => l.id === id)) return Promise.resolve(null);
  if (!cache.has(id)) cache.set(id, fetch(new URL(`./${id}.txt`, import.meta.url)).then((r) => { if (!r.ok) throw new Error(`No command list for ${id}`); return r.text(); }).then((t) => parseReference(t, id)).catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}

/** Entries matching a search (every word must appear in the title, search words, code or explanation). */
export function searchReference(ref, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const sections = [];
  for (const s of ref?.sections || []) {
    const items = !words.length ? s.items : s.items.map((it) => {
      const title = it.title.toLowerCase(), hay = `${title} ${it.keys.toLowerCase()} ${s.title.toLowerCase()} ${it.code.toLowerCase()} ${it.desc.toLowerCase()}`;
      if (!words.every((w) => hay.includes(w))) return null;
      return { it, score: words.reduce((n, w) => n + (title.includes(w) ? 3 : 0) + (it.keys.toLowerCase().includes(w) ? 2 : 0), 0) };
    }).filter(Boolean).sort((a, b) => b.score - a.score).map((x) => x.it);
    if (items.length) sections.push({ title: s.title, items });
  }
  return sections;
}

/* ---------- A small, fast highlighter for the examples ---------- */
const KW = {
  cpp: 'alignas alignof auto bool break case catch char class concept const consteval constexpr continue co_await co_return co_yield decltype default delete do double else enum explicit export extern false float for friend if inline int long mutable namespace new noexcept nullptr operator override private protected public requires return short signed sizeof static static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while final size_t',
  c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL size_t',
  csharp: 'abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach get if implicit in init int interface internal is lock long namespace new null object operator out override params private protected public readonly record ref required return sealed set short sizeof static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile when where while with yield',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Some None Result Ok Err Box',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield match case self print len range int str float list dict set tuple bool',
  java: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new null package private protected public record return short static super switch synchronized this throw throws transient true false try var void volatile while yield String',
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil int int64 float64 string bool byte rune error any make new len append',
  javascript: 'async await break case catch class const continue debugger default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield',
  typescript: 'abstract any as async await boolean break case catch class const continue declare default delete do else enum export extends false finally for from function if implements import in infer instanceof interface keyof let namespace never new null number of private protected public readonly return satisfies static string super switch this throw true try type typeof undefined unknown var void while yield',
  kotlin: 'as break class companion continue data do else enum false for fun if in interface is lateinit null object open override package private protected public return sealed super this throw true try typealias val var when while suspend import internal by init Int Long Double String Boolean List Map',
  swift: 'as associatedtype async await break case catch class continue default defer do else enum extension fallthrough false for func guard if import in init inout internal is let nil override private protocol public repeat rethrows return self Self static struct subscript super switch throw throws true try var where while Int Double String Bool Array',
  php: 'abstract and array as break case catch class clone const continue declare default do echo else elseif empty enum extends false final finally fn for foreach function global if implements include instanceof interface isset list match namespace new null or print private protected public readonly require return static switch throw trait true try unset use var while yield',
  ruby: 'alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield puts attr_accessor require',
  lua: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while',
  bash: 'if then else elif fi case esac for while until do done in function return local export readonly echo printf read exit shift set source',
  sql: 'select from where insert into values update set delete create table alter drop index view join inner left right outer full on group by order having limit offset distinct as and or not null is in between like exists union all primary key foreign references default unique check case when then else end count sum avg min max begin commit rollback transaction with integer text real varchar int date',
};
const LINE_COMMENT = { python: '#', ruby: '#', bash: '#', php: '//', lua: '--', sql: '--' };
const kwSets = new Map();
const kwFor = (id) => { if (!kwSets.has(id)) kwSets.set(id, new Set((KW[id] || '').split(' ').filter(Boolean).map((w) => (id === 'sql' ? w.toLowerCase() : w)))); return kwSets.get(id); };
/** Splits code into [kind, text] tokens: kw, str, num, com or plain text (''). */
export function tokenize(code, id) {
  const lc = LINE_COMMENT[id] || '//', kw = kwFor(id), out = []; const s = String(code); let i = 0, plain = '';
  const flush = () => { if (plain) { out.push(['', plain]); plain = ''; } };
  const blockComments = !['python', 'ruby', 'bash', 'lua'].includes(id);
  const lineStart = (at) => { let k = at - 1; while (k >= 0 && (s[k] === ' ' || s[k] === '\t')) k--; return k < 0 || s[k] === '\n'; };
  const hashComment = (at) => at === 0 || /\s/.test(s[at - 1]); // "# note", not $# or ${#list[@]}
  const toEol = (at) => { const j = s.indexOf('\n', at); return j < 0 ? s.length : j; };
  const TRIPLE = ['"'.repeat(3), "'".repeat(3)];
  while (i < s.length) {
    const ch = s[i];
    if ((lc !== '#' && s.startsWith(lc, i)) || (ch === '#' && (lc === '#' || id === 'php') && hashComment(i))) { const end = toEol(i); flush(); out.push(['com', s.slice(i, end)]); i = end; continue; }
    if (id === 'lua' && s.startsWith('--[[', i)) { const j = s.indexOf(']]', i); const end = j < 0 ? s.length : j + 2; flush(); out.push(['com', s.slice(i, end)]); i = end; continue; }
    if (blockComments && s.startsWith('/*', i)) { const j = s.indexOf('*/', i + 2); const end = j < 0 ? s.length : j + 2; flush(); out.push(['com', s.slice(i, end)]); i = end; continue; }
    if (ch === '#' && (id === 'c' || id === 'cpp' || id === 'csharp') && lineStart(i)) { const m = s.slice(i).match(/^#\s*\w+/); if (m) { flush(); out.push(['kw', m[0]]); i += m[0].length; continue; } }
    if (id === 'python' && TRIPLE.some((q) => s.startsWith(q, i))) { const q = s.slice(i, i + 3); const j = s.indexOf(q, i + 3); const end = j < 0 ? s.length : j + 3; flush(); out.push(['str', s.slice(i, end)]); i = end; continue; }
    if (ch === '"' || ch === "'" || (ch === '`' && id !== 'sql')) {
      if (ch === "'" && id === 'rust' && /^'[a-z_]\w*\b(?!')/i.test(s.slice(i, i + 40))) { plain += ch; i++; continue; } // a lifetime like 'a, not a character
      let j = i + 1; while (j < s.length && s[j] !== ch && !(s[j] === '\n' && ch !== '`')) { if (s[j] === '\\' && id !== 'sql') j++; j++; }
      flush(); out.push(['str', s.slice(i, j + 1)]); i = j + 1; continue;
    }
    if (/[0-9]/.test(ch) && !/[\w$]/.test(s[i - 1] || '')) { const m = s.slice(i).match(/^(0x[0-9a-f'_]+|0b[01'_]+|[0-9][0-9_']*(\.[0-9_]+)?(e[+-]?[0-9]+)?)[a-z]*/i); flush(); out.push(['num', m[0]]); i += m[0].length; continue; }
    if (/[A-Za-z_$@]/.test(ch)) {
      let w = s.slice(i).match(/^[A-Za-z_$@][\w$]*[?!]?/)[0]; if (/[?!]$/.test(w) && !(id === 'ruby' && kw.has(w))) w = w.slice(0, -1);
      if (kw.has(id === 'sql' ? w.toLowerCase() : w)) { flush(); out.push(['kw', w]); } else plain += w;
      i += w.length; continue;
    }
    plain += ch; i++;
  }
  flush();
  return out;
}
