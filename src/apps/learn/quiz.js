// Enterprise Learn: the quiz engine. Question types, fair answer checking, what a correct answer looks like, and
// what is wrong with a question. No imports and no DOM: this same file runs in the app, inside exported web pages
// (it is copied into them) and in the live-class host on this computer.
//
// Checking is meant to be fair, not picky: capitals, spaces and punctuation never matter; missing accents and small
// typos count as right with a note ("Check the spelling"); numbers can be written as 1,5 or 1.5 or 3/2. A question can
// ask for exact spelling, exact capitals or exact accents when that is the point (a spelling test, chemical symbols).

export const TYPES = {
  choice: { label: 'Multiple choice', short: 'Choice', icon: 'circle-dot', ask: 'Choose the right answer.', desc: 'One right answer out of several.' },
  multi: { label: 'Choose all that apply', short: 'Choose all', icon: 'square-check-big', ask: 'Choose every right answer.', desc: 'Several answers can be right.' },
  truefalse: { label: 'True or false', short: 'True/false', icon: 'toggle-left', ask: 'True or false?', desc: 'Is the sentence true?' },
  match: { label: 'Match the pairs', short: 'Match', icon: 'link', ask: 'Match each one with its partner.', desc: 'Words and meanings, countries and capitals…' },
  type: { label: 'Type the answer', short: 'Type', icon: 'text-cursor-input', ask: 'Type your answer.', desc: 'A short typed answer. Small typos are forgiven.' },
  blanks: { label: 'Fill in the blanks', short: 'Blanks', icon: 'text-cursor', ask: 'Fill in the missing words.', desc: 'A sentence with missing words.' },
  order: { label: 'Put in order', short: 'Order', icon: 'list-ordered', ask: 'Put these in the right order.', desc: 'Steps, dates, sizes, events…' },
  words: { label: 'Build the sentence', short: 'Sentence', icon: 'blocks', ask: 'Build the answer from the words.', desc: 'Tap word tiles to build a sentence.' },
  number: { label: 'Number answer', short: 'Number', icon: 'hash', ask: 'Type a number.', desc: 'A number, with an optional margin and unit.' },
  sort: { label: 'Sort into groups', short: 'Sort', icon: 'layout-list', ask: 'Put each one in its group.', desc: 'Nouns and verbs, living and not living…' },
  hotspot: { label: 'Find on the picture', short: 'Picture', icon: 'crosshair', ask: 'Click the right place on the picture.', desc: 'Click a place on a map or diagram.' },
  flashcard: { label: 'Flashcard', short: 'Card', icon: 'square-stack', ask: 'Think of the answer, then turn the card over.', desc: 'Front and back. You say if you knew it.' },
  open: { label: 'Written answer', short: 'Written', icon: 'pen-line', ask: 'Write your answer.', desc: 'A few sentences, checked by a person.' },
  speak: { label: 'Say it', short: 'Say it', icon: 'mic', ask: 'Say it out loud.', desc: 'Practise saying a word or sentence.' },
};
export const TYPE_ORDER = ['choice', 'multi', 'truefalse', 'match', 'type', 'blanks', 'order', 'words', 'number', 'sort', 'hotspot', 'flashcard', 'open', 'speak'];
/** Types a person checks themselves (or a teacher checks later): they never count against a test score. */
export const SELF_CHECKED = new Set(['flashcard', 'open', 'speak']);

/* ============================== Small helpers ============================== */
let idN = 0;
export const rid = (p = 'q') => p + Date.now().toString(36).slice(-4) + (++idN).toString(36) + Math.random().toString(36).slice(2, 6);
/** A small seeded random number generator (the same seed gives the same shuffles). */
export function rng(seed = Date.now()) {
  let a = (typeof seed === 'string' ? [...seed].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) : seed) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffle(list, rand = Math.random) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/** Shuffle, but never leave the list in its original order when it has 2 or more different items. */
export function shuffleNew(list, rand = Math.random) {
  if (list.length < 2) return [...list];
  for (let i = 0; i < 8; i++) { const s = shuffle(list, rand); if (s.some((x, k) => x !== list[k])) return s; }
  return [...list.slice(1), list[0]];
}
const str = (v) => (v == null ? '' : String(v));
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

/* ============================== Comparing typed text ============================== */
/** Lower case, no punctuation, single spaces. Apostrophes vanish (don't = dont); hyphens become spaces. Accents stay. */
export function norm(s, { keepCase = false } = {}) {
  let t = str(s).normalize('NFKC'); if (!keepCase) t = t.toLowerCase();
  t = t.replace(/[’‘`´'ʼ]/g, '').replace(/\p{P}+/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}
/** Without accents (é → e, ß → ss). Only Latin, Greek and Cyrillic accent marks: marks other scripts need stay. */
export const fold = (t) => str(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe');
const digitsOf = (t) => (t.match(/\d+/g) || []).join(' ');
const NUM_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100 };
const enNumbers = (t) => t.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)\b/g, (m, a, b) => String(NUM_WORDS[a] + NUM_WORDS[b])).replace(/\b[a-z]+\b/g, (w) => (w in NUM_WORDS ? String(NUM_WORDS[w]) : w));
const enArticle = (t) => t.replace(/^(the|a|an) /, '');

/** Edit distance with swaps of two neighbouring letters counted as one change (optimal string alignment). */
export function editDistance(a, b, max = 3) {
  if (a === b) return 0; if (Math.abs(a.length - b.length) > max) return max + 1;
  const A = [...a], B = [...b]; const n = A.length, m = B.length;
  let prev2 = null, prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i]; let best = i;
    for (let j = 1; j <= m; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (A[i - 1] === B[j - 1] ? 0 : 1));
      if (prev2 && i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v; if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[m];
}
const typoLimit = (len) => (len >= 9 ? 2 : len >= 4 ? 1 : 0);

/**
 * Does a typed answer match one of the accepted answers?
 * opts: exact (no typo allowance), keepCase (capitals must match), accents (accents must match), lang ('en'… for articles and number words).
 * Returns {ok, note: null | 'typo' | 'accents' | 'case', match} — match is the accepted answer it matched (or was closest to).
 */
export function matchText(given, accepted, opts = {}) {
  const list = arr(accepted).map(str).filter((a) => a.trim());
  const g = norm(given, opts); if (!g || !list.length) return { ok: false, note: null, match: list[0] || '' };
  const A = list.map((a) => norm(a, opts));
  let i = A.indexOf(g); if (i >= 0) return { ok: true, note: null, match: list[i] };
  if (opts.keepCase) { // right apart from capitals
    i = list.findIndex((a) => norm(a) === norm(given)); if (i >= 0) return { ok: false, note: 'case', match: list[i] };
  }
  const gf = fold(g), AF = A.map(fold);
  i = AF.indexOf(gf); if (i >= 0) return { ok: !opts.accents, note: 'accents', match: list[i] };
  if (/^en/i.test(opts.lang || 'en')) { // English: "the Pacific" = "Pacific", "seven" = "7"
    const e = (t) => enNumbers(enArticle(t)); const ge = e(gf);
    i = AF.findIndex((a) => e(a) === ge); if (i >= 0) return { ok: true, note: null, match: list[i] };
  }
  if (!opts.exact) {
    let best = null;
    AF.forEach((a, k) => {
      if (digitsOf(a) !== digitsOf(gf)) return; // 1984 is not a typo of 1985
      const d = editDistance(a, gf, 2); if (d <= typoLimit([...a].length) && (!best || d < best.d)) best = { d, k };
    });
    if (best) return { ok: true, note: 'typo', match: list[best.k] };
  }
  return { ok: false, note: null, match: list[0] };
}

/* ============================== Numbers ============================== */
/** Read a number the way people write it: -3, −3, 1,234.5, 1.234,5, 1 234, 12,5, 3/4, 1 1/2, 50%, 4.2e3, "42 cm". NaN if none. */
export function parseNumber(input) {
  let t = str(input).trim().replace(/[\u00a0\u202f\u2009]/g, ' ').replace(/[−–]/g, '-').replace(/^[$€£¥₹]\s*/, '').replace(/^\+/, '');
  if (!t) return NaN;
  let m = t.match(/^(-)?\s*(\d+)\s+(\d+)\s*\/\s*(\d+)/); // mixed number: 1 1/2
  if (m) { const v = +m[2] + +m[3] / +m[4]; return +m[4] ? (m[1] ? -v : v) : NaN; }
  m = t.match(/^(-?\s*\d+(?:[.,]\d+)?)\s*\/\s*(\d+(?:[.,]\d+)?)/); // fraction: 3/4
  if (m) { const a = parseNumber(m[1]), b = parseNumber(m[2]); return b ? a / b : NaN; }
  m = t.match(/^-?\s*(?:\d[\d\s.,']*\d|\d)(?:[eE][+-]?\d+)?|^-?\s*[.,]\d+/); if (!m) return NaN;
  let s = m[0].replace(/\s+/g, '').replace(/'/g, ''); const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  let exp = ''; const e = s.match(/[eE][+-]?\d+$/); if (e) { exp = e[0]; s = s.slice(0, -exp.length); }
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) { const dec = lastDot > lastComma ? '.' : ','; const th = dec === '.' ? ',' : '.'; s = s.split(th).join('').replace(dec, '.'); }
  else if (lastComma >= 0) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.split(',').length === 2 ? s.replace(',', '.') : s.replace(/,/g, '');
  else if (lastDot >= 0 && /^\d{1,3}(\.\d{3}){2,}$/.test(s)) s = s.replace(/\./g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return NaN;
  const v = parseFloat(s + exp); return neg ? -v : v;
}
/** A number written for people: no float noise (0.1 + 0.2 shows as 0.3). */
export function fmtNumber(v) { if (!Number.isFinite(v)) return ''; const r = Math.round(v * 1e9) / 1e9; return String(Math.abs(r) >= 1e15 ? r : +r.toPrecision(12)); }

/* ============================== Fill in the blanks ============================== */
/** "The [cat|kitty] sat on the [mat]." → [{text:'The '}, {answers:['cat','kitty']}, {text:' sat on the '}, {answers:['mat']}, {text:'.'}] */
export function parseBlanks(text) {
  const parts = []; const re = /\[([^\]\n]*)\]/g; let last = 0, m;
  const s = str(text);
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push({ text: s.slice(last, m.index) });
    const answers = m[1].split('|').map((a) => a.trim()).filter(Boolean);
    parts.push(answers.length ? { answers } : { text: m[0] });
    last = re.lastIndex;
  }
  if (last < s.length) parts.push({ text: s.slice(last) });
  return parts;
}
export const blanksOf = (text) => parseBlanks(text).filter((p) => p.answers);

/* ============================== Words (build the sentence) ============================== */
/** The tiles of a sentence: words with their punctuation kept on them ("Hello," "world!"). */
export const tilesOf = (sentence) => str(sentence).trim().split(/\s+/).filter(Boolean);

/* ============================== Checking an answer ============================== */
/**
 * Check one answer. Returns {correct: true|false|null, score: 0..1|null, note, expected, parts?}.
 * correct is null for answers a person checks (written answers). note explains a forgiven slip:
 * 'typo' | 'accents' | 'case' | 'close' | 'partly'. Responses by type:
 *  choice: choice id · multi: [ids] · truefalse: true/false · match: {leftId: rightText} · type/speak: text · blanks: [text per blank]
 *  order: [item ids] · words: [tiles] or text · number: text or number · sort: {itemId: groupId} · hotspot: {x, y} (0..1)
 *  flashcard: 'knew' | 'again' · open: text, or {text, self: true|false} once the learner has compared with the sample answer.
 */
export function check(q, response, opts = {}) {
  const expected = expectedText(q, opts);
  const out = (correct, score, extra = {}) => ({ correct, score, note: null, expected, ...extra });
  const tOpts = { exact: !!q.exact, keepCase: !!q.case, accents: !!q.accents, lang: opts.lang };
  switch (q.type) {
    case 'choice': { const ids = new Set(arr(q.answer)); const r = arr(response)[0]; return out(ids.has(r), ids.has(r) ? 1 : 0, { reveal: { answer: [...ids] } }); }
    case 'multi': {
      const right = new Set(arr(q.answer)); const got = new Set(arr(response));
      let hit = 0, wrong = 0; for (const id of got) (right.has(id) ? hit++ : wrong++);
      const exact = hit === right.size && wrong === 0; const score = right.size ? Math.max(0, (hit - wrong) / right.size) : 0;
      return out(exact, exact ? 1 : score, { reveal: { answer: [...right] }, ...(!exact && score > 0 ? { note: 'partly' } : {}) });
    }
    case 'truefalse': { const ok = response === !!q.answer || response === String(!!q.answer); return out(ok, ok ? 1 : 0, { reveal: { answer: !!q.answer } }); }
    case 'match': {
      const pairs = arr(q.pairs); const r = response || {}; let hit = 0; const parts = [];
      for (const p of pairs) { const ok = norm(r[p.id]) === norm(p.right) && r[p.id] != null; if (ok) hit++; parts.push({ id: p.id, ok }); }
      const score = pairs.length ? hit / pairs.length : 0;
      return out(hit === pairs.length && pairs.length > 0, score, { parts, reveal: { pairs: Object.fromEntries(pairs.map((p) => [p.id, p.right])) }, ...(hit && hit < pairs.length ? { note: 'partly' } : {}) });
    }
    case 'type': case 'speak': {
      const accepted = q.type === 'speak' ? [q.answer, ...arr(q.alts)] : arr(q.answers);
      if (q.type === 'speak' && response && typeof response === 'object') return out(!!response.self, response.self ? 1 : 0); // checked by the learner
      const m = matchText(response, accepted, q.type === 'speak' ? { ...tOpts, exact: false } : tOpts);
      if (m.ok) return out(true, 1, { note: m.note, match: m.match });
      if (q.type === 'speak') { const r = wordOverlap(response, m.match); if (r >= 0.75) return out(true, 1, { note: 'close', match: m.match }); }
      return out(false, 0, m.note ? { note: m.note, match: m.match } : {});
    }
    case 'blanks': {
      const bl = blanksOf(q.text); const r = arr(response); let hit = 0; const parts = []; let note = null;
      bl.forEach((b, i) => {
        const m = q.bank ? { ok: b.answers.some((a) => norm(a) === norm(r[i])), note: null } : matchText(r[i], b.answers, tOpts);
        if (m.ok) { hit++; if (m.note && !note) note = m.note; } parts.push({ ok: m.ok, note: m.note });
      });
      const score = bl.length ? hit / bl.length : 0; const all = hit === bl.length && bl.length > 0;
      return out(all, score, { parts, reveal: { answers: bl.map((b) => b.answers[0]) }, note: all ? note : hit ? 'partly' : null });
    }
    case 'order': {
      const ids = arr(q.items).map((x) => x.id); const r = arr(response); let hit = 0;
      const parts = r.map((id, i) => { const ok = ids[i] === id; if (ok) hit++; return { id, ok }; });
      const all = ids.length > 0 && hit === ids.length && r.length === ids.length;
      return out(all, ids.length ? hit / ids.length : 0, { parts, reveal: { order: ids }, ...(!all && hit ? { note: 'partly' } : {}) });
    }
    case 'words': {
      const given = Array.isArray(response) ? response.join(' ') : str(response);
      const m = matchText(given, [q.answer, ...arr(q.alts)], { exact: true, lang: opts.lang });
      return out(m.ok, m.ok ? 1 : 0, m.ok && m.note === 'accents' ? { note: 'accents' } : {});
    }
    case 'number': {
      const v = parseNumber(response); const a = +q.answer; const tol = Math.abs(+q.tolerance || 0);
      const ok = Number.isFinite(v) && Number.isFinite(a) && Math.abs(v - a) <= tol + Math.max(1e-9, Math.abs(a) * 1e-12);
      return out(ok, ok ? 1 : 0);
    }
    case 'sort': {
      const items = arr(q.groups).flatMap((g) => arr(g.items).map((it) => ({ id: it.id, g: g.id }))); const r = response || {}; let hit = 0;
      const parts = items.map((it) => { const ok = r[it.id] === it.g; if (ok) hit++; return { id: it.id, ok }; });
      const all = items.length > 0 && hit === items.length;
      return out(all, items.length ? hit / items.length : 0, { parts, reveal: { groups: Object.fromEntries(items.map((it) => [it.id, it.g])) }, ...(!all && hit ? { note: 'partly' } : {}) });
    }
    case 'hotspot': {
      const p = response || {}; const pad = 0.015;
      const ok = Number.isFinite(p.x) && Number.isFinite(p.y) && arr(q.targets).some((t) => p.x >= t.x - pad && p.x <= t.x + t.w + pad && p.y >= t.y - pad && p.y <= t.y + t.h + pad);
      return out(ok, ok ? 1 : 0, { reveal: { targets: arr(q.targets) } });
    }
    case 'flashcard': { const ok = response === 'knew'; return out(ok, ok ? 1 : 0); }
    case 'open': {
      if (response && typeof response === 'object' && typeof response.self === 'boolean') return out(response.self, response.self ? 1 : 0);
      return out(null, null, { pending: true });
    }
  }
  return out(false, 0);
}
/** How much of the expected sentence was said, in order (0..1). */
export function wordOverlap(said, expected) {
  const a = fold(norm(said)).split(' ').filter(Boolean), b = fold(norm(expected)).split(' ').filter(Boolean);
  if (!b.length) return 0; const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i][j] = a[i - 1] === b[j - 1] || editDistance(a[i - 1], b[j - 1], 1) <= typoLimit(b[j - 1].length) ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length] / b.length;
}

/** The right answer, written out for feedback, answer keys and exports. */
export function expectedText(q, { yes = 'True', no = 'False' } = {}) {
  switch (q.type) {
    case 'choice': case 'multi': { const ids = new Set(arr(q.answer)); return arr(q.choices).filter((c) => ids.has(c.id)).map((c) => c.text || '(picture)').join(', '); }
    case 'truefalse': return q.answer ? yes : no;
    case 'match': return arr(q.pairs).map((p) => `${p.left || '(picture)'} → ${p.right}`).join('\n');
    case 'type': return str(arr(q.answers)[0]);
    case 'speak': return str(q.answer);
    case 'blanks': return parseBlanks(q.text).map((p) => (p.answers ? p.answers[0] : p.text)).join('');
    case 'order': return arr(q.items).map((x) => x.text).join(' → ');
    case 'words': return str(q.answer);
    case 'number': return (q.text || fmtNumber(+q.answer)) + (+q.tolerance ? ` (± ${fmtNumber(+q.tolerance)})` : '') + (q.unit ? ` ${q.unit}` : '');
    case 'sort': return arr(q.groups).map((g) => `${g.name}: ${arr(g.items).map((x) => x.text).join(', ')}`).join('\n');
    case 'hotspot': return 'The marked place on the picture';
    case 'flashcard': return str(q.back);
    case 'open': return str(q.sample);
  }
  return '';
}

/* ============================== Is a question ready? ============================== */
/** Problems with a question: [{level: 'error' | 'warn', text}]. Errors stop it from being asked. */
export function problems(q) {
  const P = []; const err = (text) => P.push({ level: 'error', text }); const warn = (text) => P.push({ level: 'warn', text });
  if (!TYPES[q?.type]) { err('Unknown question type.'); return P; }
  const hasPrompt = str(q.prompt).trim() || q.image || q.audio || q.say;
  if (!hasPrompt && !['blanks', 'hotspot', 'flashcard'].includes(q.type)) err('The question has no text.');
  const dupes = (list) => { const seen = new Set(); return list.some((t) => { const k = norm(t); if (!k) return false; if (seen.has(k)) return true; seen.add(k); return false; }); };
  switch (q.type) {
    case 'choice': case 'multi': {
      const ch = arr(q.choices); const filled = ch.filter((c) => str(c.text).trim() || c.image);
      if (filled.length < 2) err('Add at least two answers to choose from.');
      const right = arr(q.answer).filter((id) => ch.some((c) => c.id === id && (str(c.text).trim() || c.image)));
      if (!right.length) err('Mark the right answer.');
      if (q.type === 'choice' && right.length > 1) err('Only one answer can be right. Use “Choose all that apply” for more.');
      if (q.type === 'multi' && right.length === filled.length && filled.length) warn('Every answer is marked right.');
      if (dupes(filled.map((c) => c.text))) warn('Two answers are the same.');
      if (ch.length > filled.length) warn('There is an empty answer; it will be left out.');
      break;
    }
    case 'truefalse': if (typeof q.answer !== 'boolean') err('Choose whether the sentence is true or false.'); break;
    case 'match': {
      const pairs = arr(q.pairs).filter((p) => (str(p.left).trim() || p.image) && str(p.right).trim());
      if (pairs.length < 2) err('Add at least two pairs.');
      if (arr(q.pairs).length > pairs.length) warn('A pair is missing one side; it will be left out.');
      if (dupes(pairs.map((p) => p.left))) warn('Two pairs start with the same thing.');
      if (pairs.length > 8) warn('More than 8 pairs is hard to fit on a screen; split them into two questions.');
      break;
    }
    case 'type': if (!arr(q.answers).some((a) => str(a).trim())) err('Add the right answer.'); break;
    case 'speak': if (!str(q.answer).trim()) err('Add what should be said.'); break;
    case 'blanks': {
      const bl = blanksOf(q.text); if (!str(q.text).trim()) err('Write the sentence.'); else if (!bl.length) err('Put the missing words in [square brackets].');
      break;
    }
    case 'order': { const it = arr(q.items).filter((x) => str(x.text).trim()); if (it.length < 2) err('Add at least two items to put in order.'); if (dupes(it.map((x) => x.text))) warn('Two items are the same, so either order is right.'); break; }
    case 'words': { const t = tilesOf(q.answer); if (t.length < 2) err('Write a sentence of at least two words.'); else if (t.length > 14) warn('Long sentences are hard to build; 14 words at most works best.'); break; }
    case 'number': if (!Number.isFinite(+q.answer) || q.answer === '' || q.answer == null) err('Add the right number.'); break;
    case 'sort': {
      const gs = arr(q.groups).filter((g) => str(g.name).trim()); const items = gs.flatMap((g) => arr(g.items).filter((x) => str(x.text).trim()));
      if (gs.length < 2) err('Add at least two groups.'); if (items.length < 2) err('Add items to the groups.');
      if (gs.some((g) => !arr(g.items).some((x) => str(x.text).trim()))) warn('A group has nothing in it.');
      break;
    }
    case 'hotspot': if (!q.image) err('Add a picture.'); else if (!arr(q.targets).length) err('Draw the right place on the picture.'); break;
    case 'flashcard': if (!str(q.prompt).trim() && !q.image) err('Write the front of the card.'); if (!str(q.back).trim() && !q.backImage) err('Write the back of the card.'); break;
    case 'open': if (!str(q.sample).trim()) warn('Add a sample answer, so learners can compare theirs.'); break;
  }
  return P;
}
export const playable = (q) => !problems(q).some((p) => p.level === 'error');

/* ============================== The version a learner's device gets in a live class ============================== */
/** Everything needed to show and answer the question, but not the answer. Shuffles what must not give the answer away. */
export function publicQuestion(q, rand = Math.random) {
  const base = { id: q.id, type: q.type, prompt: q.prompt || '', image: q.image || null, audio: q.audio || null, say: q.say || null, listen: !!q.listen, hint: q.hint || '', points: q.points ?? 1, time: q.time || 0 };
  switch (q.type) {
    case 'choice': case 'multi': return { ...base, choices: arr(q.choices).filter((c) => str(c.text).trim() || c.image).map((c) => ({ id: c.id, text: c.text || '', image: c.image || null })), many: q.type === 'multi' };
    case 'truefalse': return base;
    case 'match': { const ps = arr(q.pairs).filter((p) => (str(p.left).trim() || p.image) && str(p.right).trim()); return { ...base, pairs: ps.map((p) => ({ id: p.id, left: p.left || '', image: p.image || null })), rights: shuffle(ps.map((p) => p.right), rand) }; }
    case 'type': case 'number': return { ...base, unit: q.unit || '' };
    case 'speak': return { ...base, answer: q.answer || '' }; // the learner needs to see what to say
    case 'blanks': { const parts = parseBlanks(q.text).map((p) => (p.answers ? { blank: true } : p)); return { ...base, parts, bank: q.bank ? shuffle([...blanksOf(q.text).map((b) => b.answers[0]), ...arr(q.extra)], rand) : null }; }
    case 'order': return { ...base, items: shuffleNew(arr(q.items).filter((x) => str(x.text).trim()).map((x) => ({ id: x.id, text: x.text })), rand) };
    case 'words': return { ...base, tiles: shuffleNew([...tilesOf(q.answer), ...arr(q.extra).filter((w) => str(w).trim())], rand) };
    case 'sort': return { ...base, groups: arr(q.groups).filter((g) => str(g.name).trim()).map((g) => ({ id: g.id, name: g.name })), items: shuffle(arr(q.groups).flatMap((g) => arr(g.items).filter((x) => str(x.text).trim()).map((x) => ({ id: x.id, text: x.text }))), rand) };
    case 'hotspot': return base;
    case 'flashcard': return { ...base, back: q.back || '', backImage: q.backImage || null };
    case 'open': return { ...base, sample: '' };
  }
  return base;
}

/** The question as plain text (for the AI, worksheets and question banks). */
export function questionText(q, { answers = true } = {}) {
  const lines = [`[${TYPES[q.type]?.label || q.type}] ${str(q.prompt).trim() || (q.type === 'blanks' ? '' : '(picture)')}`];
  if (q.type === 'blanks') lines.push(answers ? str(q.text) : parseBlanks(q.text).map((p) => (p.answers ? '_____' : p.text)).join(''));
  if (q.type === 'choice' || q.type === 'multi') { const right = new Set(arr(q.answer)); arr(q.choices).forEach((c, i) => lines.push(`  ${String.fromCharCode(65 + i)}) ${c.text || '(picture)'}${answers && right.has(c.id) ? '  ✓' : ''}`)); }
  if (q.type === 'match') arr(q.pairs).forEach((p) => lines.push(`  ${p.left || '(picture)'}${answers ? ' → ' + p.right : ''}`));
  if (q.type === 'order' && !answers) shuffleNew(arr(q.items), rng(q.id)).forEach((x) => lines.push(`  • ${x.text}`));
  if (q.type === 'sort') lines.push('  Groups: ' + arr(q.groups).map((g) => g.name).join(', '));
  if (answers && !['choice', 'multi', 'match', 'blanks'].includes(q.type)) lines.push('  Answer: ' + expectedText(q).replace(/\n/g, '; '));
  return lines.join('\n');
}
